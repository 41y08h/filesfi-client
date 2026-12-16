import React, {
  createContext,
  FC,
  ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import Peer, { Instance as SimplePeerInstance, SignalData } from "simple-peer";
import toast from "react-hot-toast";
import {
  ConnectionMode,
  ConnectionStats,
  ICallData,
  ICallInitData,
  LastPeerInfo,
  PeerMessage,
  RecentPeer,
  SelectedFileEntry,
  SessionHistoryEntry,
  SignalingState,
  TimelineFile,
  TrustedPeer,
} from "../interfaces/call";
import useEventSubscription from "../hooks/useEventSubscription";
import {
  useLocalStorageBoolean,
  useLocalStorageString,
} from "../hooks/useLocalStorage";
import socket from "../RTCs/socket";
import { useWebSocket } from "./WebSocketProvider";
import { streamFileInChunks } from "../utils/readInChunks";
import { decodeFrame, encodeFrame } from "../utils/RTCDataTransport";
import generateId from "../utils/generateId";
import {
  copyText,
  downloadBlob,
  getPreviewKind,
  sanitizeRelativePath,
} from "../utils/fileUtils";
import { IncrementalSha256 } from "../utils/sha256";
import { playChime, sendBrowserNotification } from "../utils/alerts";
import blobToArrayBuffer from "../utils/blobToArrayBuffer";

type RTCTransportPacketHeader =
  | {
      type: "peer/hello";
      payload: { nickname: string };
    }
  | {
      type: "peer/ping";
    }
  | {
      type: "fileTransport/fileInit";
      payload: {
        id: string;
        name: string;
        relativePath: string;
        mimeType: string;
        size: number;
      };
    }
  | {
      type: "fileTransport/fileChunk";
      payload: {
        id: string;
        offset: number;
        bytesTransferred: number;
        progress: number;
      };
    }
  | {
      type: "fileTransport/fileComplete";
      payload: {
        id: string;
        sha256: string;
      };
    }
  | {
      type: "fileTransport/pause";
      payload: { fileId: string; pausedBy: "sender" | "receiver" };
    }
  | {
      type: "fileTransport/resumeRequest";
      payload: { fileId: string };
    }
  | {
      type: "fileTransport/resumeFrom";
      payload: { fileId: string; offset: number };
    }
  | {
      type: "fileTransport/resumeQuery";
      payload: {
        pendingReceives: Array<{
          id: string;
          name: string;
          relativePath: string;
          size: number;
          receivedBytes: number;
        }>;
      };
    }
  | {
      type: "fileTransport/sendingCancelled";
      payload: { fileId: string };
    }
  | {
      type: "fileTransport/receivingCancelled";
      payload: { fileId: string };
    }
  | {
      type: "chat/message";
      payload: {
        id: string;
        text: string;
        timestamp: number;
      };
    };

interface TransferMetrics {
  lastUpdateAt: number;
  lastSampleAt: number;
  lastSampleBytes: number;
  emaSpeed: number;
}

interface SendEntry {
  fileId: string;
  file: File;
  relativePath: string;
  mimeType: string;
  offset: number;
  hasher: IncrementalSha256;
  controller: AbortController;
  paused: boolean;
  cancelled: boolean;
}

interface DiskPipeline {
  writeChunk: (chunk: Uint8Array<ArrayBuffer>) => void;
  close: () => Promise<{
    savedToDisk: boolean;
    fileHandle: FileSystemFileHandle | null;
  }>;
  abort: () => Promise<void>;
}

interface ReceiveEntry {
  id: string;
  name: string;
  relativePath: string;
  mimeType: string;
  size: number;
  receivedBytes: number;
  hasher: IncrementalSha256;
  paused: boolean;
  cancelled: boolean;
  diskPipeline?: DiskPipeline;
}

interface InterruptedTransferSnapshot {
  peerId: number;
  sends: Array<{ entry: SendEntry; timeline: TimelineFile }>;
  receives: Array<{ entry: ReceiveEntry; timeline: TimelineFile }>;
}

interface WebRTCContextValue {
  signalingState: SignalingState;
  peerID?: number;
  peerNickname: string;
  myNickname: string;
  setMyNickname: (name: string) => void;
  incomingCallerId?: number;
  lastPeer: LastPeerInfo | null;
  clearLastPeer: () => void;
  recentPeers: RecentPeer[];
  removeRecentPeer: (peerId: number) => void;
  trustedPeers: TrustedPeer[];
  isPeerTrusted: (peerId?: number) => boolean;
  trustPeer: (peerId: number, nickname?: string) => void;
  untrustPeer: (peerId: number) => void;
  sessionHistory: SessionHistoryEntry[];
  clearSessionHistory: () => void;
  connectionStats: ConnectionStats;
  timelineFiles: TimelineFile[];
  queuedFiles: SelectedFileEntry[];
  addQueuedFiles: (entries: SelectedFileEntry[]) => void;
  removeQueuedFile: (entryId: string) => void;
  clearQueuedFiles: () => void;
  messages: PeerMessage[];
  isZipping: boolean;
  autoSave: boolean;
  setAutoSave: (enabled: boolean) => void;
  instantSend: boolean;
  setInstantSend: (enabled: boolean) => void;
  autoCopyMessages: boolean;
  setAutoCopyMessages: (enabled: boolean) => void;
  soundEnabled: boolean;
  setSoundEnabled: (enabled: boolean) => void;
  isDirectoryPickerSupported: boolean;
  canShareFiles: boolean;
  downloadDirName: string | null;
  pickDownloadDirectory: () => Promise<void>;
  clearDownloadDirectory: () => void;
  call: (peerID: number) => void;
  acceptIncomingCall: () => void;
  acceptAndTrustIncomingCall: () => void;
  rejectIncomingCall: () => void;
  cancelOutgoingCall: () => void;
  disconnect: () => void;
  sendFiles: (entries: SelectedFileEntry[]) => void;
  saveFile: (fileId: string) => void;
  saveFiles: (fileIds: string[]) => void;
  shareFile: (fileId: string) => Promise<void>;
  downloadFilesAsZip: (fileIds?: string[]) => Promise<void>;
  pauseTransfer: (fileId: string) => void;
  resumeTransfer: (fileId: string) => void;
  stopSendingFile: (fileId: string) => void;
  stopReceivingFile: (fileId: string) => void;
  clearCompletedFiles: () => void;
  sendMessage: (text: string) => void;
}

const MAX_CONCURRENT_SENDS = 3;
const MAX_BUFFERED_AMOUNT = 256 * 1024;
const CALL_TIMEOUT_MS = 35_000;
const MAX_RECENT_PEERS = 5;
const MAX_HISTORY_ENTRIES = 25;

const WebRTCContext = createContext<WebRTCContextValue | undefined>(undefined);

export function useWebRTC(): WebRTCContextValue {
  const ctx = useContext(WebRTCContext);
  if (!ctx) throw new Error("Expected the WebRTCContext to be initialized");
  return ctx;
}

function safeParseJson<T>(raw: string, fallback: T): T {
  try {
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function deduplicateArchivePath(path: string, usedPaths: Set<string>): string {
  if (!usedPaths.has(path)) {
    usedPaths.add(path);
    return path;
  }

  const lastSlash = path.lastIndexOf("/");
  const dir = lastSlash >= 0 ? path.slice(0, lastSlash + 1) : "";
  const filename = lastSlash >= 0 ? path.slice(lastSlash + 1) : path;
  const dotIdx = filename.lastIndexOf(".");
  const base = dotIdx > 0 ? filename.slice(0, dotIdx) : filename;
  const ext = dotIdx > 0 ? filename.slice(dotIdx) : "";

  let counter = 1;
  while (true) {
    const candidate = `${dir}${base} (${counter})${ext}`;
    if (!usedPaths.has(candidate)) {
      usedPaths.add(candidate);
      return candidate;
    }
    counter += 1;
  }
}

async function computePrefixHash(
  file: File,
  endOffset: number
): Promise<IncrementalSha256> {
  const hasher = new IncrementalSha256();
  const chunkSize = 256 * 1024;
  let pos = 0;
  while (pos < endOffset) {
    const next = Math.min(pos + chunkSize, endOffset);
    const buf = await blobToArrayBuffer(file.slice(pos, next));
    hasher.update(new Uint8Array(buf));
    pos = next;
  }
  return hasher;
}

async function createWritableInDirectory(
  rootDir: FileSystemDirectoryHandle,
  relativePath: string
): Promise<{
  fileHandle: FileSystemFileHandle;
  writable: FileSystemWritableFileStream;
}> {
  const segments = sanitizeRelativePath(relativePath, "download").split("/");
  const fileName = segments.pop() || "download";
  let dir = rootDir;

  for (const folder of segments) {
    dir = await dir.getDirectoryHandle(folder, { create: true });
  }

  const fileHandle = await dir.getFileHandle(fileName, { create: true });
  const writable = await fileHandle.createWritable();
  return { fileHandle, writable };
}

const subscribeNoop = () => () => {};

export const WebRTCProvider: FC<{ children: ReactNode }> = ({ children }) => {
  const { id: myId, isSocketConnected, announceDevice } = useWebSocket();

  const [myNickname, setMyNicknameRaw] = useLocalStorageString(
    "filesfi-nickname",
    ""
  );
  const [autoSave, setAutoSave] = useLocalStorageBoolean(
    "filesfi-auto-save",
    false
  );
  const [instantSend, setInstantSend] = useLocalStorageBoolean(
    "filesfi-instant-send",
    false
  );
  const [autoCopyMessages, setAutoCopyMessages] = useLocalStorageBoolean(
    "filesfi-auto-copy",
    false
  );
  const [soundEnabled, setSoundEnabled] = useLocalStorageBoolean(
    "filesfi-sound",
    true
  );
  const [recentPeersJson, setRecentPeersJson] = useLocalStorageString(
    "filesfi-recent-peers",
    "[]"
  );
  const [trustedPeersJson, setTrustedPeersJson] = useLocalStorageString(
    "filesfi-trusted-peers",
    "[]"
  );
  const [historyJson, setHistoryJson] = useLocalStorageString(
    "filesfi-history",
    "[]"
  );

  const recentPeers = useMemo(
    () => safeParseJson<RecentPeer[]>(recentPeersJson, []),
    [recentPeersJson]
  );
  const trustedPeers = useMemo(
    () => safeParseJson<TrustedPeer[]>(trustedPeersJson, []),
    [trustedPeersJson]
  );
  const sessionHistory = useMemo(
    () => safeParseJson<SessionHistoryEntry[]>(historyJson, []),
    [historyJson]
  );

  const isDirectoryPickerSupported = useSyncExternalStore(
    subscribeNoop,
    () => typeof window !== "undefined" && "showDirectoryPicker" in window,
    () => false
  );

  const canShareFiles = useSyncExternalStore(
    subscribeNoop,
    () =>
      typeof navigator !== "undefined" &&
      typeof navigator.share === "function" &&
      typeof navigator.canShare === "function",
    () => false
  );

  const [signalingState, setSignalingState] = useState<SignalingState>("idle");
  const [peerID, setPeerID] = useState<number | undefined>(undefined);
  const [peerNickname, setPeerNickname] = useState("");
  const [incomingCall, setIncomingCall] = useState<ICallData | undefined>(
    undefined
  );
  const [lastPeer, setLastPeer] = useState<LastPeerInfo | null>(null);
  const [connectionStats, setConnectionStats] = useState<ConnectionStats>({
    mode: "Connected",
    rttMs: null,
  });
  const [timelineFiles, setTimelineFiles] = useState<TimelineFile[]>([]);
  const [queuedFiles, setQueuedFiles] = useState<SelectedFileEntry[]>([]);
  const [messages, setMessages] = useState<PeerMessage[]>([]);
  const [isZipping, setIsZipping] = useState(false);
  const [downloadDirName, setDownloadDirName] = useState<string | null>(null);

  const signalingStateRef = useRef<SignalingState>(signalingState);
  const myIdRef = useRef<number | null>(myId);
  const myNicknameRef = useRef<string>(myNickname);
  const autoSaveRef = useRef<boolean>(autoSave);
  const autoCopyRef = useRef<boolean>(autoCopyMessages);
  const soundEnabledRef = useRef<boolean>(soundEnabled);
  const timelineFilesRef = useRef<TimelineFile[]>(timelineFiles);
  const peerNicknameRef = useRef<string>(peerNickname);
  const recentPeersRef = useRef<RecentPeer[]>(recentPeers);
  const trustedPeersRef = useRef<TrustedPeer[]>(trustedPeers);
  const historyRef = useRef<SessionHistoryEntry[]>(sessionHistory);

  useEffect(() => {
    signalingStateRef.current = signalingState;
    myIdRef.current = myId;
    myNicknameRef.current = myNickname;
    autoSaveRef.current = autoSave;
    autoCopyRef.current = autoCopyMessages;
    soundEnabledRef.current = soundEnabled;
    timelineFilesRef.current = timelineFiles;
    peerNicknameRef.current = peerNickname;
    recentPeersRef.current = recentPeers;
    trustedPeersRef.current = trustedPeers;
    historyRef.current = sessionHistory;
  });

  useEffect(() => {
    announceDevice(myNickname);
  }, [announceDevice, myNickname]);

  const pendingPeerRef = useRef<SimplePeerInstance | null>(null);
  const activePeerRef = useRef<SimplePeerInstance | null>(null);
  const callTimeoutRef = useRef<number | null>(null);
  const localCloseRef = useRef(false);
  const wasInitiatorRef = useRef(false);
  const lastConnectedMyIdRef = useRef<number | null>(null);
  const outgoingReconnectFromRef = useRef<number | undefined>(undefined);
  const reconnectPeerRef = useRef<{
    peerId: number;
    previousMyId: number | null;
    wasInitiator: boolean;
    attempts: number;
    expiresAt: number;
  } | null>(null);

  const workerRef = useRef<Worker | null>(null);
  const downloadDirHandleRef = useRef<FileSystemDirectoryHandle | null>(null);
  const completedDiskHandlesRef = useRef<Map<string, FileSystemFileHandle>>(
    new Map()
  );
  const previewUrlsRef = useRef<Map<string, string>>(new Map());
  const transferMetricsRef = useRef<Map<string, TransferMetrics>>(new Map());

  const sendEntriesRef = useRef<Map<string, SendEntry>>(new Map());
  const receiveEntriesRef = useRef<Map<string, ReceiveEntry>>(new Map());
  const sendQueueRef = useRef<Array<() => Promise<void>>>([]);
  const activeSendCountRef = useRef(0);

  const interruptedSessionRef = useRef<InterruptedTransferSnapshot | null>(
    null
  );
  const activeSessionMetaRef = useRef<{
    id: string;
    peerId: number;
    startedAt: number;
  } | null>(null);

  const zipResolversRef = useRef<
    Map<string, (items: Array<{ fileId: string; blob: Blob }>) => void>
  >(new Map());
  const shareResolversRef = useRef<
    Map<
      string,
      { resolve: (blob: Blob) => void; reject: (err: Error) => void }
    >
  >(new Map());

  const notifySound = useCallback(
    (kind: "incoming" | "connected" | "received" | "message") => {
      if (soundEnabledRef.current) {
        playChime(kind);
      }
    },
    []
  );

  const upsertRecentPeer = useCallback(
    (id: number, nickname?: string) => {
      const existing = recentPeersRef.current.filter((p) => p.id !== id);
      const prevMatch = recentPeersRef.current.find((p) => p.id === id);
      const next: RecentPeer[] = [
        {
          id,
          nickname: nickname ?? prevMatch?.nickname,
          lastConnectedAt: Date.now(),
        },
        ...existing,
      ].slice(0, MAX_RECENT_PEERS);
      setRecentPeersJson(JSON.stringify(next));
    },
    [setRecentPeersJson]
  );

  const removeRecentPeer = useCallback(
    (peerIdToRemove: number) => {
      const next = recentPeersRef.current.filter((p) => p.id !== peerIdToRemove);
      setRecentPeersJson(JSON.stringify(next));
    },
    [setRecentPeersJson]
  );

  const trustPeer = useCallback(
    (peerIdToTrust: number, nickname?: string) => {
      const filtered = trustedPeersRef.current.filter(
        (p) => p.id !== peerIdToTrust
      );
      const prevMatch = trustedPeersRef.current.find(
        (p) => p.id === peerIdToTrust
      );
      const next: TrustedPeer[] = [
        {
          id: peerIdToTrust,
          nickname: nickname ?? prevMatch?.nickname,
          trustedAt: Date.now(),
        },
        ...filtered,
      ].slice(0, 20);
      setTrustedPeersJson(JSON.stringify(next));
    },
    [setTrustedPeersJson]
  );

  const untrustPeer = useCallback(
    (peerIdToRemove: number) => {
      const next = trustedPeersRef.current.filter(
        (p) => p.id !== peerIdToRemove
      );
      setTrustedPeersJson(JSON.stringify(next));
    },
    [setTrustedPeersJson]
  );

  const isPeerTrusted = useCallback(
    (peerIdToCheck?: number) => {
      if (peerIdToCheck === undefined) return false;
      return trustedPeers.some((p) => p.id === peerIdToCheck);
    },
    [trustedPeers]
  );

  const addQueuedFiles = useCallback((entries: SelectedFileEntry[]) => {
    if (!entries.length) return;
    setQueuedFiles((prev) => [...prev, ...entries]);
  }, []);

  const removeQueuedFile = useCallback((entryId: string) => {
    setQueuedFiles((prev) => prev.filter((e) => e.id !== entryId));
  }, []);

  const clearQueuedFiles = useCallback(() => {
    setQueuedFiles([]);
  }, []);

  const clearSessionHistory = useCallback(() => {
    setHistoryJson("[]");
  }, [setHistoryJson]);

  const recordSessionSummary = useCallback(() => {
    const meta = activeSessionMetaRef.current;
    if (!meta) return;
    activeSessionMetaRef.current = null;

    const files = timelineFilesRef.current;
    const completed = files.filter((f) => f.status === "completed");
    if (completed.length === 0) return;

    const entry: SessionHistoryEntry = {
      id: meta.id,
      peerId: meta.peerId,
      peerNickname: peerNicknameRef.current || undefined,
      startedAt: meta.startedAt,
      endedAt: Date.now(),
      filesSent: completed.filter((f) => f.direction === "up").length,
      filesReceived: completed.filter((f) => f.direction === "down").length,
      totalBytes: completed.reduce((acc, f) => acc + f.size, 0),
      fileNames: completed.slice(0, 6).map((f) => f.name),
    };

    const next = [entry, ...historyRef.current].slice(0, MAX_HISTORY_ENTRIES);
    setHistoryJson(JSON.stringify(next));
  }, [setHistoryJson]);

  const clearCallTimeout = useCallback(() => {
    if (callTimeoutRef.current !== null) {
      window.clearTimeout(callTimeoutRef.current);
      callTimeoutRef.current = null;
    }
  }, []);

  const revokeAllPreviews = useCallback(() => {
    previewUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
    previewUrlsRef.current.clear();
  }, []);

  const discardInterruptedSnapshot = useCallback(() => {
    const snap = interruptedSessionRef.current;
    if (!snap) return;
    snap.receives.forEach(({ entry }) => {
      if (entry.diskPipeline) {
        void entry.diskPipeline.abort();
      }
      workerRef.current?.postMessage({
        type: "discardFile",
        payload: { fileId: entry.id },
      });
    });
    interruptedSessionRef.current = null;
  }, []);

  const abortAllTransfers = useCallback(
    (preserveForReconnectPeerId?: number) => {
      sendQueueRef.current = [];
      activeSendCountRef.current = 0;

      if (preserveForReconnectPeerId !== undefined) {
        const unfinishedSends: Array<{
          entry: SendEntry;
          timeline: TimelineFile;
        }> = [];
        const unfinishedReceives: Array<{
          entry: ReceiveEntry;
          timeline: TimelineFile;
        }> = [];

        sendEntriesRef.current.forEach((entry) => {
          entry.controller.abort();
          entry.paused = true;
          const tl = timelineFilesRef.current.find(
            (f) => f.id === entry.fileId
          );
          if (
            tl &&
            (tl.status === "transferring" || tl.status === "paused")
          ) {
            unfinishedSends.push({
              entry,
              timeline: {
                ...tl,
                status: "paused",
                speedBps: 0,
                etaSeconds: null,
              },
            });
          }
        });

        receiveEntriesRef.current.forEach((entry) => {
          const tl = timelineFilesRef.current.find((f) => f.id === entry.id);
          if (
            tl &&
            (tl.status === "transferring" || tl.status === "paused") &&
            !entry.cancelled
          ) {
            entry.paused = true;
            unfinishedReceives.push({
              entry,
              timeline: {
                ...tl,
                bytesTransferred: entry.receivedBytes,
                status: "paused",
                speedBps: 0,
                etaSeconds: null,
              },
            });
          } else {
            entry.cancelled = true;
            if (entry.diskPipeline) void entry.diskPipeline.abort();
            workerRef.current?.postMessage({
              type: "discardFile",
              payload: { fileId: entry.id },
            });
          }
        });

        sendEntriesRef.current.clear();
        receiveEntriesRef.current.clear();

        if (unfinishedSends.length > 0 || unfinishedReceives.length > 0) {
          discardInterruptedSnapshot();
          interruptedSessionRef.current = {
            peerId: preserveForReconnectPeerId,
            sends: unfinishedSends,
            receives: unfinishedReceives,
          };
          return;
        }
      }

      sendEntriesRef.current.forEach((entry) => {
        entry.cancelled = true;
        entry.controller.abort();
      });
      sendEntriesRef.current.clear();

      receiveEntriesRef.current.forEach((entry) => {
        entry.cancelled = true;
        if (entry.diskPipeline) {
          void entry.diskPipeline.abort();
        }
      });
      receiveEntriesRef.current.clear();
      completedDiskHandlesRef.current.clear();
      workerRef.current?.postMessage({ type: "clearAll" });
    },
    [discardInterruptedSnapshot]
  );

  const resetSession = useCallback(
    (
      nextState: SignalingState = "idle",
      options?: { preserveForPeerId?: number }
    ) => {
      clearCallTimeout();
      recordSessionSummary();
      abortAllTransfers(options?.preserveForPeerId);
      revokeAllPreviews();
      transferMetricsRef.current.clear();

      if (pendingPeerRef.current) {
        localCloseRef.current = true;
        pendingPeerRef.current.destroy();
        pendingPeerRef.current = null;
      }
      if (activePeerRef.current) {
        localCloseRef.current = true;
        activePeerRef.current.destroy();
        activePeerRef.current = null;
      }

      setIncomingCall(undefined);
      setPeerID(undefined);
      setPeerNickname("");
      setConnectionStats({ mode: "Connected", rttMs: null });
      setTimelineFiles([]);
      setMessages([]);
      setSignalingState(nextState);
    },
    [abortAllTransfers, clearCallTimeout, recordSessionSummary, revokeAllPreviews]
  );

  // Worker lifecycle
  useEffect(() => {
    const w = new Worker("/worker.js");
    workerRef.current = w;

    const handleWorkerMessage = (event: MessageEvent) => {
      const { type, payload } = event.data || {};

      if (type === "saveFile/callback") {
        const { fileId, blob } = payload as { fileId: string; blob: Blob };
        const file = timelineFilesRef.current.find((f) => f.id === fileId);
        if (!file) return;
        downloadBlob(blob, file.name);
      } else if (type === "saveFile/error") {
        toast.error(payload?.error || "Could not save file");
      } else if (type === "getPreview/callback") {
        const { fileId, blob } = payload as { fileId: string; blob: Blob };
        const rec = receiveEntriesRef.current.get(fileId);
        if (rec?.cancelled) return;
        const existingUrl = previewUrlsRef.current.get(fileId);
        if (existingUrl) URL.revokeObjectURL(existingUrl);
        const url = URL.createObjectURL(blob);
        previewUrlsRef.current.set(fileId, url);
        setTimelineFiles((prev) =>
          prev.map((f) => (f.id === fileId ? { ...f, previewUrl: url } : f))
        );
      } else if (type === "getShareFile/callback") {
        const { requestId, blob } = payload as {
          requestId: string;
          blob: Blob;
        };
        const resolver = shareResolversRef.current.get(requestId);
        if (resolver) {
          shareResolversRef.current.delete(requestId);
          resolver.resolve(blob);
        }
      } else if (type === "getShareFile/error") {
        const { requestId, error } = payload as {
          requestId: string;
          error: string;
        };
        const resolver = shareResolversRef.current.get(requestId);
        if (resolver) {
          shareResolversRef.current.delete(requestId);
          resolver.reject(new Error(error || "File unavailable"));
        }
      } else if (type === "getFilesForZip/callback") {
        const { requestId, items } = payload as {
          requestId: string;
          items: Array<{ fileId: string; blob: Blob }>;
        };
        const resolver = zipResolversRef.current.get(requestId);
        if (resolver) {
          zipResolversRef.current.delete(requestId);
          resolver(items);
        }
      }
    };

    w.addEventListener("message", handleWorkerMessage);
    return () => {
      w.removeEventListener("message", handleWorkerMessage);
      w.terminate();
      workerRef.current = null;
    };
  }, []);

  useEffect(() => {
    return () => {
      revokeAllPreviews();
    };
  }, [revokeAllPreviews]);

  // Poll RTCPeerConnection.getStats() for connection mode & RTT latency
  useEffect(() => {
    if (signalingState !== "connected") return;

    const readStats = async () => {
      const pc = (
        activePeerRef.current as
          | (SimplePeerInstance & { _pc?: RTCPeerConnection })
          | null
      )?._pc;
      if (!pc || typeof pc.getStats !== "function") return;

      try {
        const report = await pc.getStats();
        let activePair: {
          currentRoundTripTime?: number;
          localCandidateId?: string;
          remoteCandidateId?: string;
        } | null = null;

        report.forEach((stat) => {
          if (
            stat.type === "candidate-pair" &&
            (stat.nominated || stat.state === "succeeded")
          ) {
            activePair = stat;
          }
        });

        if (!activePair) return;

        const pair = activePair as {
          currentRoundTripTime?: number;
          localCandidateId?: string;
          remoteCandidateId?: string;
        };

        const local = pair.localCandidateId
          ? report.get(pair.localCandidateId)
          : undefined;
        const remote = pair.remoteCandidateId
          ? report.get(pair.remoteCandidateId)
          : undefined;

        const localType = local?.candidateType as string | undefined;
        const remoteType = remote?.candidateType as string | undefined;

        let mode: ConnectionMode = "Connected";
        if (localType === "relay" || remoteType === "relay") {
          mode = "Relayed";
        } else if (localType === "host" && remoteType === "host") {
          mode = "Direct LAN";
        } else if (localType || remoteType) {
          mode = "Direct";
        }

        const rttMs =
          typeof pair.currentRoundTripTime === "number"
            ? Math.max(1, Math.round(pair.currentRoundTripTime * 1000))
            : null;

        setConnectionStats({ mode, rttMs });
      } catch {
        // Ignore transient getStats failures
      }
    };

    const initial = window.setTimeout(() => void readStats(), 800);
    const interval = window.setInterval(() => void readStats(), 4000);
    return () => {
      window.clearTimeout(initial);
      window.clearInterval(interval);
    };
  }, [signalingState]);

  // If socket disconnects while negotiating, reset pending call
  useEffect(() => {
    if (
      !isSocketConnected &&
      (signalingStateRef.current === "connecting" ||
        signalingStateRef.current === "incoming")
    ) {
      const timer = window.setTimeout(() => {
        if (
          signalingStateRef.current === "connecting" ||
          signalingStateRef.current === "incoming"
        ) {
          resetSession("idle");
        }
      }, 0);
      return () => window.clearTimeout(timer);
    }
  }, [isSocketConnected, resetSession]);

  const sendPacket = useCallback(
    (header: RTCTransportPacketHeader, binary?: Uint8Array): boolean => {
      const peer = activePeerRef.current;
      if (!peer || !peer.connected) return false;
      try {
        const frame = encodeFrame(header, binary);
        peer.write(frame);
        return true;
      } catch {
        return false;
      }
    },
    []
  );

  const setMyNickname = useCallback(
    (name: string) => {
      const trimmed = name.slice(0, 32);
      setMyNicknameRaw(trimmed);
      if (activePeerRef.current?.connected) {
        sendPacket({
          type: "peer/hello",
          payload: { nickname: trimmed.trim() },
        });
      }
    },
    [sendPacket, setMyNicknameRaw]
  );

  const pickDownloadDirectory = useCallback(async () => {
    if (typeof window === "undefined" || !("showDirectoryPicker" in window)) {
      toast.error("Direct folder saving is not supported in this browser");
      return;
    }

    try {
      const picker = (
        window as unknown as {
          showDirectoryPicker: (opts?: {
            mode?: "read" | "readwrite";
          }) => Promise<FileSystemDirectoryHandle>;
        }
      ).showDirectoryPicker;
      const handle = await picker({ mode: "readwrite" });
      downloadDirHandleRef.current = handle;
      setDownloadDirName(handle.name);
      toast.success(`Incoming files will stream to "${handle.name}"`);
    } catch (err) {
      if ((err as Error)?.name !== "AbortError") {
        toast.error("Could not access selected folder");
      }
    }
  }, []);

  const clearDownloadDirectory = useCallback(() => {
    downloadDirHandleRef.current = null;
    setDownloadDirName(null);
  }, []);

  const waitForDrain = useCallback((signal: AbortSignal): Promise<void> => {
    const peer = activePeerRef.current as
      | (SimplePeerInstance & {
          _channel?: RTCDataChannel;
          writableNeedDrain?: boolean;
        })
      | null;
    const channel = peer?._channel;

    if (!peer || !peer.connected || !channel || channel.readyState !== "open") {
      return Promise.resolve();
    }

    const needsDrain =
      Boolean(peer.writableNeedDrain) ||
      channel.bufferedAmount > MAX_BUFFERED_AMOUNT;
    if (!needsDrain) {
      return Promise.resolve();
    }

    return new Promise((resolve) => {
      let settled = false;

      const cleanup = () => {
        if (settled) return;
        settled = true;
        peer.off("drain", onDrain);
        peer.off("close", onDrain);
        channel.removeEventListener("bufferedamountlow", onDrain);
        signal.removeEventListener("abort", onDrain);
        window.clearTimeout(timer);
        resolve();
      };

      const onDrain = () => cleanup();
      const timer = window.setTimeout(cleanup, 120);

      peer.once("drain", onDrain);
      peer.once("close", onDrain);
      channel.addEventListener("bufferedamountlow", onDrain, { once: true });
      signal.addEventListener("abort", onDrain, { once: true });
    });
  }, []);

  const pumpSendQueue = useCallback(() => {
    const step = () => {
      while (
        activeSendCountRef.current < MAX_CONCURRENT_SENDS &&
        sendQueueRef.current.length > 0
      ) {
        const nextTask = sendQueueRef.current.shift();
        if (!nextTask) break;
        activeSendCountRef.current += 1;
        void nextTask().finally(() => {
          activeSendCountRef.current = Math.max(
            0,
            activeSendCountRef.current - 1
          );
          step();
        });
      }
    };
    step();
  }, []);

  const computeTransferMetrics = useCallback(
    (
      fileId: string,
      bytesTransferred: number,
      totalBytes: number,
      forceEmit: boolean
    ): { speedBps: number; etaSeconds: number | null; shouldEmit: boolean } => {
      const now = performance.now();
      let metrics = transferMetricsRef.current.get(fileId);
      if (!metrics) {
        metrics = {
          lastUpdateAt: now,
          lastSampleAt: now,
          lastSampleBytes: bytesTransferred,
          emaSpeed: 0,
        };
        transferMetricsRef.current.set(fileId, metrics);
        return { speedBps: 0, etaSeconds: null, shouldEmit: true };
      }

      const sampleElapsedMs = now - metrics.lastSampleAt;
      if (sampleElapsedMs >= 250 || forceEmit) {
        const deltaBytes = Math.max(
          0,
          bytesTransferred - metrics.lastSampleBytes
        );
        const instantSpeed =
          sampleElapsedMs > 0 ? (deltaBytes / sampleElapsedMs) * 1000 : 0;
        metrics.emaSpeed =
          metrics.emaSpeed > 0
            ? 0.35 * instantSpeed + 0.65 * metrics.emaSpeed
            : instantSpeed;
        metrics.lastSampleAt = now;
        metrics.lastSampleBytes = bytesTransferred;
      }

      const shouldEmit = forceEmit || now - metrics.lastUpdateAt >= 100;
      if (shouldEmit) {
        metrics.lastUpdateAt = now;
      }

      const remaining = Math.max(0, totalBytes - bytesTransferred);
      const etaSeconds =
        !forceEmit && metrics.emaSpeed > 0 && remaining > 0
          ? remaining / metrics.emaSpeed
          : null;

      return {
        speedBps: forceEmit ? 0 : metrics.emaSpeed,
        etaSeconds,
        shouldEmit,
      };
    },
    []
  );

  const enqueueSendFromOffset = useCallback(
    (entry: SendEntry, startOffset: number) => {
      const { fileId, file } = entry;
      entry.paused = false;
      entry.controller = new AbortController();
      const signal = entry.controller.signal;

      sendQueueRef.current.push(async () => {
        if (signal.aborted || entry.cancelled || entry.paused) return;

        try {
          if (startOffset !== entry.offset) {
            entry.hasher = await computePrefixHash(file, startOffset);
            entry.offset = startOffset;
          }

          if (signal.aborted || entry.cancelled || entry.paused) return;

          const { finished } = await streamFileInChunks(file, {
            startOffset,
            signal,
            waitForDrain: () => waitForDrain(signal),
            onChunk(chunk, { offset, bytesSent, progress }) {
              if (signal.aborted || entry.cancelled || entry.paused) return;

              const ok = sendPacket(
                {
                  type: "fileTransport/fileChunk",
                  payload: {
                    id: fileId,
                    offset,
                    bytesTransferred: bytesSent,
                    progress,
                  },
                },
                chunk
              );

              if (!ok) {
                entry.controller.abort();
                return;
              }

              if (chunk.byteLength > 0) {
                entry.hasher.update(chunk);
              }
              entry.offset = bytesSent;

              const isDone = bytesSent >= file.size;
              const { speedBps, etaSeconds, shouldEmit } =
                computeTransferMetrics(fileId, bytesSent, file.size, isDone);

              if (shouldEmit) {
                setTimelineFiles((prev) =>
                  prev.map((item) => {
                    if (
                      item.id !== fileId ||
                      item.status === "cancelled" ||
                      item.status === "paused"
                    ) {
                      return item;
                    }
                    return {
                      ...item,
                      bytesTransferred: bytesSent,
                      progress: isDone ? 100 : progress,
                      speedBps,
                      etaSeconds,
                      status: isDone ? "completed" : "transferring",
                    };
                  })
                );
              }

              if (isDone) {
                transferMetricsRef.current.delete(fileId);
              }
            },
          });

          if (finished && !entry.cancelled && !entry.paused) {
            const sha256 = entry.hasher.digestHex();
            sendPacket({
              type: "fileTransport/fileComplete",
              payload: { id: fileId, sha256 },
            });
            setTimelineFiles((prev) =>
              prev.map((item) =>
                item.id === fileId
                  ? {
                      ...item,
                      progress: 100,
                      bytesTransferred: file.size,
                      speedBps: 0,
                      etaSeconds: null,
                      status: "completed",
                      integrity: "verified",
                    }
                  : item
              )
            );
            sendEntriesRef.current.delete(fileId);
          } else if (
            !finished &&
            !signal.aborted &&
            !entry.cancelled &&
            !entry.paused
          ) {
            setTimelineFiles((prev) =>
              prev.map((item) =>
                item.id === fileId
                  ? { ...item, status: "error", speedBps: 0, etaSeconds: null }
                  : item
              )
            );
          }
        } catch {
          if (!signal.aborted && !entry.cancelled && !entry.paused) {
            setTimelineFiles((prev) =>
              prev.map((item) =>
                item.id === fileId
                  ? { ...item, status: "error", speedBps: 0, etaSeconds: null }
                  : item
              )
            );
          }
        }
      });

      pumpSendQueue();
    },
    [computeTransferMetrics, pumpSendQueue, sendPacket, waitForDrain]
  );

  const handleIncomingFrame = useCallback(
    (rawChunk: unknown) => {
      const decoded = decodeFrame<RTCTransportPacketHeader>(rawChunk);
      if (!decoded) return;

      const { header, binary } = decoded;

      if (header.type === "peer/ping") {
        return;
      } else if (header.type === "peer/hello") {
        const nick = (header.payload.nickname || "").trim();
        setPeerNickname(nick);
        setLastPeer((prev) => (prev ? { ...prev, nickname: nick } : prev));
        if (activeSessionMetaRef.current) {
          upsertRecentPeer(activeSessionMetaRef.current.peerId, nick || undefined);
        }
      } else if (header.type === "fileTransport/fileInit") {
        const { id, name, relativePath, mimeType, size } = header.payload;
        const cleanPath = sanitizeRelativePath(relativePath, name);
        const safeName = cleanPath.split("/").pop() || name || "file";

        const recEntry: ReceiveEntry = {
          id,
          name: safeName,
          relativePath: cleanPath,
          mimeType: mimeType || "application/octet-stream",
          size,
          receivedBytes: 0,
          hasher: new IncrementalSha256(),
          paused: false,
          cancelled: false,
        };

        receiveEntriesRef.current.set(id, recEntry);

        const dirHandle = downloadDirHandleRef.current;
        if (dirHandle) {
          let writableRef: FileSystemWritableFileStream | null = null;
          let fileHandleRef: FileSystemFileHandle | null = null;
          let failed = false;

          let queue: Promise<void> = createWritableInDirectory(
            dirHandle,
            cleanPath
          )
            .then(({ fileHandle, writable }) => {
              if (recEntry.cancelled) {
                void writable.abort().catch(() => {});
                return;
              }
              fileHandleRef = fileHandle;
              writableRef = writable;
            })
            .catch(() => {
              failed = true;
              workerRef.current?.postMessage({
                type: "initFile",
                payload: { fileId: id, mimeType, name: safeName },
              });
            });

          recEntry.diskPipeline = {
            writeChunk(chunk: Uint8Array<ArrayBuffer>) {
              queue = queue.then(async () => {
                if (recEntry.cancelled) return;
                if (writableRef) {
                  await writableRef.write(chunk);
                } else if (failed) {
                  workerRef.current?.postMessage(
                    { type: "fileChunk", payload: { fileId: id, chunk } },
                    [chunk.buffer]
                  );
                }
              });
            },
            async close() {
              await queue;
              if (writableRef) {
                await writableRef.close();
                return { savedToDisk: true, fileHandle: fileHandleRef };
              }
              return { savedToDisk: false, fileHandle: null };
            },
            async abort() {
              await queue.catch(() => {});
              if (writableRef) {
                await writableRef.abort().catch(() => {});
              }
            },
          };
        } else {
          workerRef.current?.postMessage({
            type: "initFile",
            payload: { fileId: id, mimeType, name: safeName },
          });
        }

        const newItem: TimelineFile = {
          id,
          name: safeName,
          relativePath: cleanPath,
          mimeType: mimeType || "application/octet-stream",
          size,
          bytesTransferred: 0,
          progress: 0,
          speedBps: 0,
          etaSeconds: null,
          direction: "down",
          status: "transferring",
          integrity: "pending",
        };

        setTimelineFiles((prev) => [newItem, ...prev]);
      } else if (header.type === "fileTransport/fileChunk") {
        const { id, offset, bytesTransferred, progress } = header.payload;
        const rec = receiveEntriesRef.current.get(id);
        if (!rec || rec.cancelled || rec.paused) return;

        if (offset < rec.receivedBytes) return;

        if (binary && binary.byteLength > 0) {
          rec.hasher.update(binary);
          rec.receivedBytes = offset + binary.byteLength;

          if (rec.diskPipeline) {
            rec.diskPipeline.writeChunk(new Uint8Array(binary));
          } else {
            workerRef.current?.postMessage(
              {
                type: "fileChunk",
                payload: { fileId: id, chunk: binary },
              },
              [binary.buffer]
            );
          }
        }

        const isDone = rec.size === 0 ? true : rec.receivedBytes >= rec.size;
        const computedProgress =
          rec.size > 0
            ? Math.min(100, (rec.receivedBytes / rec.size) * 100)
            : progress;

        const { speedBps, etaSeconds, shouldEmit } = computeTransferMetrics(
          id,
          rec.receivedBytes,
          rec.size,
          isDone
        );

        if (shouldEmit) {
          setTimelineFiles((prev) =>
            prev.map((file) => {
              if (
                file.id !== id ||
                file.status === "cancelled" ||
                file.status === "paused"
              ) {
                return file;
              }
              return {
                ...file,
                bytesTransferred: Math.max(rec.receivedBytes, bytesTransferred),
                progress: isDone ? 100 : computedProgress,
                speedBps,
                etaSeconds,
              };
            })
          );
        }
      } else if (header.type === "fileTransport/fileComplete") {
        const { id, sha256 } = header.payload;
        const rec = receiveEntriesRef.current.get(id);
        if (!rec || rec.cancelled) return;

        transferMetricsRef.current.delete(id);
        const actualHash = rec.hasher.digestHex();
        const integrity =
          sha256 && actualHash === sha256 ? "verified" : "mismatch";

        const finalize = async () => {
          let savedToDisk = false;
          if (rec.diskPipeline) {
            try {
              const result = await rec.diskPipeline.close();
              savedToDisk = result.savedToDisk;

              if (result.savedToDisk && result.fileHandle) {
                completedDiskHandlesRef.current.set(id, result.fileHandle);
                if (getPreviewKind(rec.mimeType, rec.name, rec.size)) {
                  const diskFile = await result.fileHandle.getFile();
                  const url = URL.createObjectURL(diskFile);
                  previewUrlsRef.current.set(id, url);
                  setTimelineFiles((prev) =>
                    prev.map((f) =>
                      f.id === id ? { ...f, previewUrl: url } : f
                    )
                  );
                }
              } else if (!result.savedToDisk) {
                if (getPreviewKind(rec.mimeType, rec.name, rec.size)) {
                  workerRef.current?.postMessage({
                    type: "getPreview",
                    payload: { fileId: id },
                  });
                }
                if (autoSaveRef.current) {
                  workerRef.current?.postMessage({
                    type: "saveFile",
                    payload: { fileId: id },
                  });
                }
              }
            } catch {
              toast.error(`Failed writing ${rec.name} to folder`);
            }
          } else {
            if (getPreviewKind(rec.mimeType, rec.name, rec.size)) {
              workerRef.current?.postMessage({
                type: "getPreview",
                payload: { fileId: id },
              });
            }
            if (autoSaveRef.current) {
              workerRef.current?.postMessage({
                type: "saveFile",
                payload: { fileId: id },
              });
            }
          }

          setTimelineFiles((prev) =>
            prev.map((file) =>
              file.id === id
                ? {
                    ...file,
                    bytesTransferred: rec.size,
                    progress: 100,
                    speedBps: 0,
                    etaSeconds: null,
                    status: "completed",
                    integrity,
                    savedToDisk,
                  }
                : file
            )
          );

          notifySound("received");
          sendBrowserNotification("File received", `${rec.name} is ready`);
        };

        void finalize();
      } else if (header.type === "fileTransport/pause") {
        const { fileId, pausedBy } = header.payload;
        transferMetricsRef.current.delete(fileId);

        if (pausedBy === "receiver") {
          const entry = sendEntriesRef.current.get(fileId);
          if (entry) {
            entry.paused = true;
            entry.controller.abort();
          }
        } else {
          const rec = receiveEntriesRef.current.get(fileId);
          if (rec) rec.paused = true;
        }

        setTimelineFiles((prev) =>
          prev.map((file) =>
            file.id === fileId && file.status === "transferring"
              ? {
                  ...file,
                  status: "paused",
                  pausedBy: "peer",
                  speedBps: 0,
                  etaSeconds: null,
                }
              : file
          )
        );
      } else if (header.type === "fileTransport/resumeRequest") {
        const { fileId } = header.payload;
        const rec = receiveEntriesRef.current.get(fileId);
        if (!rec || rec.cancelled) return;
        rec.paused = false;
        setTimelineFiles((prev) =>
          prev.map((file) =>
            file.id === fileId
              ? { ...file, status: "transferring", pausedBy: undefined }
              : file
          )
        );
        sendPacket({
          type: "fileTransport/resumeFrom",
          payload: { fileId, offset: rec.receivedBytes },
        });
      } else if (header.type === "fileTransport/resumeFrom") {
        const { fileId, offset } = header.payload;
        const entry = sendEntriesRef.current.get(fileId);
        if (!entry || entry.cancelled) return;
        setTimelineFiles((prev) =>
          prev.map((file) =>
            file.id === fileId
              ? { ...file, status: "transferring", pausedBy: undefined }
              : file
          )
        );
        enqueueSendFromOffset(entry, offset);
      } else if (header.type === "fileTransport/resumeQuery") {
        const { pendingReceives } = header.payload;
        let resumedCount = 0;

        for (const pending of pendingReceives) {
          const match =
            sendEntriesRef.current.get(pending.id) ||
            Array.from(sendEntriesRef.current.values()).find(
              (s) =>
                s.relativePath === pending.relativePath &&
                s.file.size === pending.size
            );

          if (match && !match.cancelled) {
            resumedCount += 1;
            setTimelineFiles((prev) =>
              prev.map((f) =>
                f.id === match.fileId
                  ? { ...f, status: "transferring", pausedBy: undefined }
                  : f
              )
            );
            enqueueSendFromOffset(match, pending.receivedBytes);
          }
        }

        if (resumedCount > 0) {
          toast.success(`Resumed ${resumedCount} interrupted upload(s)`);
        }
      } else if (header.type === "fileTransport/sendingCancelled") {
        const { fileId } = header.payload;
        const rec = receiveEntriesRef.current.get(fileId);
        if (rec) {
          rec.cancelled = true;
          if (rec.diskPipeline) {
            void rec.diskPipeline.abort();
          }
        }
        transferMetricsRef.current.delete(fileId);
        workerRef.current?.postMessage({
          type: "discardFile",
          payload: { fileId },
        });
        setTimelineFiles((prev) =>
          prev.map((file) =>
            file.id === fileId
              ? { ...file, status: "cancelled", speedBps: 0, etaSeconds: null }
              : file
          )
        );
      } else if (header.type === "fileTransport/receivingCancelled") {
        const { fileId } = header.payload;
        const entry = sendEntriesRef.current.get(fileId);
        if (entry) {
          entry.cancelled = true;
          entry.controller.abort();
          sendEntriesRef.current.delete(fileId);
        }
        transferMetricsRef.current.delete(fileId);
        setTimelineFiles((prev) =>
          prev.map((file) =>
            file.id === fileId
              ? { ...file, status: "cancelled", speedBps: 0, etaSeconds: null }
              : file
          )
        );
      } else if (header.type === "chat/message") {
        const { id, text, timestamp } = header.payload;
        const incoming: PeerMessage = {
          id,
          text,
          direction: "down",
          timestamp,
        };
        setMessages((prev) => [...prev, incoming]);
        notifySound("message");
        sendBrowserNotification("New message", text.slice(0, 80));

        if (autoCopyRef.current) {
          void copyText(text).then((ok) => {
            if (ok) toast.success("Message copied to clipboard");
          });
        }
      }
    },
    [
      computeTransferMetrics,
      enqueueSendFromOffset,
      notifySound,
      sendPacket,
      upsertRecentPeer,
    ]
  );

  const attachPeerHandlers = useCallback(
    (peer: SimplePeerInstance, targetPeerId: number, isInitiator: boolean) => {
      localCloseRef.current = false;

      peer.on("signal", (signal: SignalData) => {
        if (isInitiator) {
          const payload: ICallInitData = {
            peerId: targetPeerId,
            reconnectFromId: outgoingReconnectFromRef.current,
            signal,
          };
          socket.emit("callPeer", payload);
        } else {
          const payload: ICallData = { callerId: targetPeerId, signal };
          socket.emit("answerCall", payload);
        }
      });

      peer.on("connect", () => {
        clearCallTimeout();
        reconnectPeerRef.current = null;
        outgoingReconnectFromRef.current = undefined;
        lastConnectedMyIdRef.current = myIdRef.current;
        pendingPeerRef.current = null;
        activePeerRef.current = peer;
        setIncomingCall(undefined);
        setPeerID(targetPeerId);
        setLastPeer({ id: targetPeerId });
        upsertRecentPeer(targetPeerId);
        activeSessionMetaRef.current = {
          id: generateId(),
          peerId: targetPeerId,
          startedAt: Date.now(),
        };
        setSignalingState("connected");
        notifySound("connected");
        toast.success(`Connected to #${targetPeerId}`);

        const nick = myNicknameRef.current.trim();
        if (nick) {
          try {
            peer.write(
              encodeFrame({
                type: "peer/hello",
                payload: { nickname: nick },
              })
            );
          } catch {
            // Ignore greeting error
          }
        }

        // Auto-retry unfinished transfers if reconnecting to the same peer
        const snap = interruptedSessionRef.current;
        if (snap && snap.peerId === targetPeerId) {
          interruptedSessionRef.current = null;
          const restoredFiles: TimelineFile[] = [];

          snap.sends.forEach(({ entry, timeline }) => {
            sendEntriesRef.current.set(entry.fileId, entry);
            restoredFiles.push(timeline);
          });

          const pendingReceives: Array<{
            id: string;
            name: string;
            relativePath: string;
            size: number;
            receivedBytes: number;
          }> = [];

          snap.receives.forEach(({ entry, timeline }) => {
            entry.paused = false;
            receiveEntriesRef.current.set(entry.id, entry);
            restoredFiles.push({
              ...timeline,
              status: "transferring",
              pausedBy: undefined,
            });
            pendingReceives.push({
              id: entry.id,
              name: entry.name,
              relativePath: entry.relativePath,
              size: entry.size,
              receivedBytes: entry.receivedBytes,
            });
          });

          if (restoredFiles.length > 0) {
            setTimelineFiles(restoredFiles);
          }

          if (pendingReceives.length > 0) {
            try {
              peer.write(
                encodeFrame({
                  type: "fileTransport/resumeQuery",
                  payload: { pendingReceives },
                })
              );
              toast("Resuming interrupted download(s)...");
            } catch {
              // Ignore resume query send error
            }
          }
        } else if (snap) {
          discardInterruptedSnapshot();
        }
      });

      peer.on("data", handleIncomingFrame);

      peer.on("error", (err: Error & { code?: string }) => {
        if (localCloseRef.current) return;
        const wasConnected = activePeerRef.current === peer;
        resetSession("idle", {
          preserveForPeerId: wasConnected ? targetPeerId : undefined,
        });
        if (wasConnected) {
          const existingReconnect = reconnectPeerRef.current;
          reconnectPeerRef.current = {
            peerId: targetPeerId,
            previousMyId:
              existingReconnect?.previousMyId ?? lastConnectedMyIdRef.current,
            wasInitiator: wasInitiatorRef.current,
            attempts: existingReconnect?.attempts ?? 0,
            expiresAt: Date.now() + 5 * 60_000,
          };
          toast("Connection interrupted — reconnecting...");
        } else if (!reconnectPeerRef.current) {
          toast.error(err?.message || "Failed to establish peer connection");
        }
      });

      peer.on("close", () => {
        if (localCloseRef.current) {
          localCloseRef.current = false;
          return;
        }
        const wasConnected = activePeerRef.current === peer;
        resetSession("idle", {
          preserveForPeerId: wasConnected ? targetPeerId : undefined,
        });
        if (wasConnected) {
          const existingReconnect = reconnectPeerRef.current;
          reconnectPeerRef.current = {
            peerId: targetPeerId,
            previousMyId:
              existingReconnect?.previousMyId ?? lastConnectedMyIdRef.current,
            wasInitiator: wasInitiatorRef.current,
            attempts: existingReconnect?.attempts ?? 0,
            expiresAt: Date.now() + 5 * 60_000,
          };
          toast("Connection paused — reconnecting...");
        }
      });
    },
    [
      clearCallTimeout,
      discardInterruptedSnapshot,
      handleIncomingFrame,
      notifySound,
      resetSession,
      upsertRecentPeer,
    ]
  );

  const startCalleeAnswer = useCallback(
    (callData: ICallData) => {
      if (
        interruptedSessionRef.current &&
        interruptedSessionRef.current.peerId !== callData.callerId
      ) {
        discardInterruptedSnapshot();
      }

      wasInitiatorRef.current = false;
      setIncomingCall(undefined);
      setPeerID(callData.callerId);
      setSignalingState("connecting");

      const callee = new Peer({ initiator: false, trickle: false });
      pendingPeerRef.current = callee;
      attachPeerHandlers(callee, callData.callerId, false);
      callee.signal(callData.signal);

      callTimeoutRef.current = window.setTimeout(() => {
        if (signalingStateRef.current === "connecting") {
          resetSession("idle");
          toast.error("Connection handshake timed out");
        }
      }, CALL_TIMEOUT_MS);
    },
    [attachPeerHandlers, discardInterruptedSnapshot, resetSession]
  );

  // Signaling socket events
  useEventSubscription<[error: { type?: string }]>(
    "exception/callPeer",
    (error) => {
      const pendingReconnect = reconnectPeerRef.current;
      const shouldRetrySilently =
        pendingReconnect &&
        pendingReconnect.attempts < 5 &&
        Date.now() < pendingReconnect.expiresAt &&
        error?.type !== "callingSelf";

      if (!shouldRetrySilently) {
        reconnectPeerRef.current = null;
        if (error?.type === "deviceBusy") {
          toast.error("Peer is busy or declined the request");
        } else if (error?.type === "callingSelf") {
          toast.error("You cannot connect to your own ID");
        } else if (error?.type === "deviceNotFound") {
          toast.error("Device ID not found or offline");
        } else {
          toast.error("Connection request failed");
        }
      }
      resetSession("idle");
    }
  );

  useEventSubscription<[incoming: ICallData]>("peerIsCalling", (incoming) => {
    if (signalingStateRef.current !== "idle") {
      socket.emit("exception/peerIsCalling", {
        type: "busy",
        payload: { callerId: incoming.callerId },
      });
      return;
    }

    const fromId = incoming.reconnectFromId;
    const isInterruptedReconnect =
      interruptedSessionRef.current !== null &&
      (interruptedSessionRef.current.peerId === incoming.callerId ||
        (fromId !== undefined &&
          interruptedSessionRef.current.peerId === fromId));

    const isSessionReconnect =
      reconnectPeerRef.current !== null &&
      Date.now() < reconnectPeerRef.current.expiresAt &&
      (reconnectPeerRef.current.peerId === incoming.callerId ||
        (fromId !== undefined && reconnectPeerRef.current.peerId === fromId));

    const isTrustedCaller = trustedPeersRef.current.some(
      (p) => p.id === incoming.callerId || (fromId !== undefined && p.id === fromId)
    );

    if (isInterruptedReconnect && interruptedSessionRef.current) {
      interruptedSessionRef.current.peerId = incoming.callerId;
    }

    if (isInterruptedReconnect || isSessionReconnect || isTrustedCaller) {
      reconnectPeerRef.current = null;
      toast.success(`Reconnected with #${incoming.callerId}`);
      startCalleeAnswer(incoming);
      return;
    }

    setIncomingCall(incoming);
    setSignalingState("incoming");
    notifySound("incoming");
    sendBrowserNotification(
      "Incoming FilesFi connection",
      `Device ${incoming.callerId} wants to share files`
    );
  });

  useEventSubscription<[signal: SignalData]>("callAnswered", (signal) => {
    const pendingCaller = pendingPeerRef.current;
    if (pendingCaller && signalingStateRef.current === "connecting") {
      pendingCaller.signal(signal);
    }
  });

  const initiateOutgoingCall = useCallback(
    (targetPeerId: number, options?: { isAutoReconnect?: boolean; reconnectFromId?: number }) => {
      if (
        !Number.isInteger(targetPeerId) ||
        targetPeerId < 100000 ||
        targetPeerId > 999999
      ) {
        toast.error("Enter a valid 6-digit Peer ID");
        return;
      }

      if (myIdRef.current !== null && targetPeerId === myIdRef.current) {
        if (!options?.isAutoReconnect) {
          toast.error("You cannot connect to your own ID");
        }
        return;
      }

      if (signalingStateRef.current !== "idle") {
        if (!options?.isAutoReconnect) {
          toast.error("A connection is already active or pending");
        }
        return;
      }

      if (!options?.isAutoReconnect) {
        reconnectPeerRef.current = null;
      }

      if (
        interruptedSessionRef.current &&
        interruptedSessionRef.current.peerId !== targetPeerId
      ) {
        discardInterruptedSnapshot();
      }

      outgoingReconnectFromRef.current = options?.reconnectFromId;
      wasInitiatorRef.current = true;
      resetSession("connecting");
      setPeerID(targetPeerId);

      const caller = new Peer({ initiator: true, trickle: false });
      pendingPeerRef.current = caller;
      attachPeerHandlers(caller, targetPeerId, true);

      callTimeoutRef.current = window.setTimeout(() => {
        if (signalingStateRef.current === "connecting") {
          resetSession("idle");
          if (!reconnectPeerRef.current) {
            toast.error(`No response from #${targetPeerId}`);
          }
        }
      }, CALL_TIMEOUT_MS);
    },
    [attachPeerHandlers, discardInterruptedSnapshot, resetSession]
  );

  const call = useCallback(
    (targetPeerId: number) => {
      initiateOutgoingCall(targetPeerId);
    },
    [initiateOutgoingCall]
  );

  // Lightweight DataChannel keepalive while visible to prevent idle NAT/mobile drops
  useEffect(() => {
    if (signalingState !== "connected") return;
    const pingTimer = window.setInterval(() => {
      if (!document.hidden && activePeerRef.current?.connected) {
        sendPacket({ type: "peer/ping" });
      }
    }, 10_000);
    return () => window.clearInterval(pingTimer);
  }, [sendPacket, signalingState]);

  // Auto-reconnect after transient Android gallery/background drops (works even with 0 active transfers)
  useEffect(() => {
    if (signalingState !== "idle" || !isSocketConnected || myId === null) {
      return;
    }

    let retryTimer: number | null = null;
    const scheduleReconnect = () => {
      const pending = reconnectPeerRef.current;
      if (!pending || document.hidden) return;
      if (Date.now() > pending.expiresAt || pending.attempts >= 5) {
        reconnectPeerRef.current = null;
        return;
      }
      if (signalingStateRef.current !== "idle") return;

      const delay =
        pending.attempts === 0
          ? pending.wasInitiator
            ? 700
            : 2600
          : 1500 + pending.attempts * 1000;

      if (retryTimer !== null) window.clearTimeout(retryTimer);
      retryTimer = window.setTimeout(() => {
        const current = reconnectPeerRef.current;
        if (
          !current ||
          document.hidden ||
          signalingStateRef.current !== "idle" ||
          Date.now() > current.expiresAt ||
          current.attempts >= 5
        ) {
          return;
        }
        current.attempts += 1;
        initiateOutgoingCall(current.peerId, {
          isAutoReconnect: true,
          reconnectFromId: current.previousMyId ?? undefined,
        });
      }, delay);
    };

    scheduleReconnect();
    document.addEventListener("visibilitychange", scheduleReconnect);
    window.addEventListener("focus", scheduleReconnect);
    return () => {
      if (retryTimer !== null) window.clearTimeout(retryTimer);
      document.removeEventListener("visibilitychange", scheduleReconnect);
      window.removeEventListener("focus", scheduleReconnect);
    };
  }, [initiateOutgoingCall, isSocketConnected, myId, signalingState]);

  const acceptIncomingCall = useCallback(() => {
    if (!incomingCall || signalingStateRef.current !== "incoming") return;
    startCalleeAnswer(incomingCall);
  }, [incomingCall, startCalleeAnswer]);

  const acceptAndTrustIncomingCall = useCallback(() => {
    if (!incomingCall || signalingStateRef.current !== "incoming") return;
    trustPeer(incomingCall.callerId);
    toast.success(`Device #${incomingCall.callerId} marked as trusted`);
    startCalleeAnswer(incomingCall);
  }, [incomingCall, startCalleeAnswer, trustPeer]);

  const rejectIncomingCall = useCallback(() => {
    if (!incomingCall) return;
    socket.emit("exception/peerIsCalling", {
      type: "busy",
      payload: { callerId: incomingCall.callerId },
    });
    setIncomingCall(undefined);
    setSignalingState("idle");
  }, [incomingCall]);

  const cancelOutgoingCall = useCallback(() => {
    if (signalingStateRef.current !== "connecting") return;
    reconnectPeerRef.current = null;
    outgoingReconnectFromRef.current = undefined;
    resetSession("idle");
    toast("Connection request cancelled");
  }, [resetSession]);

  const disconnect = useCallback(() => {
    reconnectPeerRef.current = null;
    outgoingReconnectFromRef.current = undefined;
    discardInterruptedSnapshot();
    resetSession("idle");
    toast.success("Disconnected");
  }, [discardInterruptedSnapshot, resetSession]);

  const clearLastPeer = useCallback(() => {
    reconnectPeerRef.current = null;
    outgoingReconnectFromRef.current = undefined;
    discardInterruptedSnapshot();
    setLastPeer(null);
  }, [discardInterruptedSnapshot]);

  const sendFiles = useCallback(
    (entries: SelectedFileEntry[]) => {
      if (!activePeerRef.current || !activePeerRef.current.connected) {
        toast.error("Not connected to a peer");
        return;
      }

      if (!entries.length) return;

      const newItems: TimelineFile[] = [];

      entries.forEach(({ file, relativePath }) => {
        const fileId = generateId();
        const cleanPath = sanitizeRelativePath(relativePath, file.name);
        const mimeType = file.type || "application/octet-stream";

        let previewUrl: string | undefined;
        if (getPreviewKind(mimeType, file.name, file.size)) {
          previewUrl = URL.createObjectURL(file);
          previewUrlsRef.current.set(fileId, previewUrl);
        }

        const sendEntry: SendEntry = {
          fileId,
          file,
          relativePath: cleanPath,
          mimeType,
          offset: 0,
          hasher: new IncrementalSha256(),
          controller: new AbortController(),
          paused: false,
          cancelled: false,
        };
        sendEntriesRef.current.set(fileId, sendEntry);

        sendPacket({
          type: "fileTransport/fileInit",
          payload: {
            id: fileId,
            name: file.name,
            relativePath: cleanPath,
            mimeType,
            size: file.size,
          },
        });

        newItems.push({
          id: fileId,
          name: file.name,
          relativePath: cleanPath,
          mimeType,
          size: file.size,
          bytesTransferred: 0,
          progress: 0,
          speedBps: 0,
          etaSeconds: null,
          direction: "up",
          status: "transferring",
          integrity: "pending",
          previewUrl,
        });

        enqueueSendFromOffset(sendEntry, 0);
      });

      setTimelineFiles((prev) => [...newItems.reverse(), ...prev]);
    },
    [enqueueSendFromOffset, sendPacket]
  );

  const pauseTransfer = useCallback(
    (fileId: string) => {
      const target = timelineFilesRef.current.find((f) => f.id === fileId);
      if (!target || target.status !== "transferring") return;

      transferMetricsRef.current.delete(fileId);

      if (target.direction === "up") {
        const entry = sendEntriesRef.current.get(fileId);
        if (entry) {
          entry.paused = true;
          entry.controller.abort();
        }
        sendPacket({
          type: "fileTransport/pause",
          payload: { fileId, pausedBy: "sender" },
        });
      } else {
        const rec = receiveEntriesRef.current.get(fileId);
        if (rec) rec.paused = true;
        sendPacket({
          type: "fileTransport/pause",
          payload: { fileId, pausedBy: "receiver" },
        });
      }

      setTimelineFiles((prev) =>
        prev.map((file) =>
          file.id === fileId
            ? {
                ...file,
                status: "paused",
                pausedBy: "local",
                speedBps: 0,
                etaSeconds: null,
              }
            : file
        )
      );
    },
    [sendPacket]
  );

  const resumeTransfer = useCallback(
    (fileId: string) => {
      const target = timelineFilesRef.current.find((f) => f.id === fileId);
      if (!target || target.status !== "paused") return;

      if (target.direction === "up") {
        setTimelineFiles((prev) =>
          prev.map((file) =>
            file.id === fileId
              ? { ...file, status: "transferring", pausedBy: undefined }
              : file
          )
        );
        sendPacket({
          type: "fileTransport/resumeRequest",
          payload: { fileId },
        });
      } else {
        const rec = receiveEntriesRef.current.get(fileId);
        if (!rec || rec.cancelled) return;
        rec.paused = false;
        setTimelineFiles((prev) =>
          prev.map((file) =>
            file.id === fileId
              ? { ...file, status: "transferring", pausedBy: undefined }
              : file
          )
        );
        sendPacket({
          type: "fileTransport/resumeFrom",
          payload: { fileId, offset: rec.receivedBytes },
        });
      }
    },
    [sendPacket]
  );

  const saveFile = useCallback((fileId: string) => {
    const target = timelineFilesRef.current.find((f) => f.id === fileId);
    if (!target || target.direction !== "down" || target.status !== "completed") {
      return;
    }
    if (target.savedToDisk) {
      toast("Already saved directly to your chosen folder");
      return;
    }
    workerRef.current?.postMessage({ type: "saveFile", payload: { fileId } });
  }, []);

  const saveFiles = useCallback(
    (fileIds: string[]) => {
      const targets = timelineFilesRef.current.filter(
        (f) =>
          fileIds.includes(f.id) &&
          f.direction === "down" &&
          f.status === "completed" &&
          !f.savedToDisk
      );
      if (!targets.length) {
        toast.error("No downloadable files selected");
        return;
      }
      targets.forEach((f) => saveFile(f.id));
      toast.success(`Saving ${targets.length} file(s)...`);
    },
    [saveFile]
  );

  const shareFile = useCallback(async (fileId: string) => {
    const target = timelineFilesRef.current.find((f) => f.id === fileId);
    if (!target || target.direction !== "down" || target.status !== "completed") {
      return;
    }

    try {
      let fileToShare: File;

      const diskHandle = completedDiskHandlesRef.current.get(fileId);
      if (target.savedToDisk && diskHandle) {
        fileToShare = await diskHandle.getFile();
      } else {
        if (!workerRef.current) return;
        const requestId = generateId();
        const blob = await new Promise<Blob>((resolve, reject) => {
          shareResolversRef.current.set(requestId, { resolve, reject });
          workerRef.current?.postMessage({
            type: "getShareFile",
            payload: { requestId, fileId },
          });
        });
        fileToShare = new File([blob], target.name, {
          type: target.mimeType || "application/octet-stream",
        });
      }

      if (navigator.canShare && !navigator.canShare({ files: [fileToShare] })) {
        toast.error("Your browser cannot share this file type");
        return;
      }

      await navigator.share({
        files: [fileToShare],
        title: target.name,
      });
    } catch (err) {
      if ((err as Error)?.name !== "AbortError") {
        toast.error("Could not open share sheet");
      }
    }
  }, []);

  const downloadFilesAsZip = useCallback(async (fileIds?: string[]) => {
    const validFiles = timelineFilesRef.current.filter(
      (f) =>
        (!fileIds || fileIds.length === 0 || fileIds.includes(f.id)) &&
        f.direction === "down" &&
        f.status === "completed" &&
        !f.savedToDisk
    );

    if (validFiles.length === 0) {
      toast.error("No in-memory received files to archive");
      return;
    }

    if (!workerRef.current) return;

    setIsZipping(true);
    try {
      const requestId = generateId();
      const items = await new Promise<Array<{ fileId: string; blob: Blob }>>(
        (resolve) => {
          zipResolversRef.current.set(requestId, resolve);
          workerRef.current?.postMessage({
            type: "getFilesForZip",
            payload: {
              requestId,
              fileIds: validFiles.map((f) => f.id),
            },
          });
        }
      );

      if (!items.length) {
        toast.error("Received file data is unavailable");
        return;
      }

      const JSZip = (await import("jszip")).default;
      const zip = new JSZip();
      const usedPaths = new Set<string>();
      const fileMap = new Map(validFiles.map((f) => [f.id, f]));

      for (const item of items) {
        const meta = fileMap.get(item.fileId);
        if (!meta) continue;
        const archivePath = deduplicateArchivePath(
          sanitizeRelativePath(meta.relativePath, meta.name),
          usedPaths
        );
        zip.file(archivePath, item.blob);
      }

      const zipBlob = await zip.generateAsync({
        type: "blob",
        compression: "DEFLATE",
        compressionOptions: { level: 1 },
      });

      const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-");
      downloadBlob(zipBlob, `filesfi-${stamp}.zip`);
      toast.success(`Downloaded ${items.length} file(s) as ZIP`);
    } catch {
      toast.error("Failed to create ZIP archive");
    } finally {
      setIsZipping(false);
    }
  }, []);

  const stopSendingFile = useCallback(
    (fileId: string) => {
      const entry = sendEntriesRef.current.get(fileId);
      if (entry) {
        entry.cancelled = true;
        entry.controller.abort();
        sendEntriesRef.current.delete(fileId);
      }
      transferMetricsRef.current.delete(fileId);
      sendPacket({
        type: "fileTransport/sendingCancelled",
        payload: { fileId },
      });
      setTimelineFiles((prev) =>
        prev.map((file) =>
          file.id === fileId
            ? { ...file, status: "cancelled", speedBps: 0, etaSeconds: null }
            : file
        )
      );
    },
    [sendPacket]
  );

  const stopReceivingFile = useCallback(
    (fileId: string) => {
      const rec = receiveEntriesRef.current.get(fileId);
      if (rec) {
        rec.cancelled = true;
        if (rec.diskPipeline) {
          void rec.diskPipeline.abort();
        }
      }
      transferMetricsRef.current.delete(fileId);
      workerRef.current?.postMessage({
        type: "discardFile",
        payload: { fileId },
      });
      sendPacket({
        type: "fileTransport/receivingCancelled",
        payload: { fileId },
      });
      setTimelineFiles((prev) =>
        prev.map((file) =>
          file.id === fileId
            ? { ...file, status: "cancelled", speedBps: 0, etaSeconds: null }
            : file
        )
      );
    },
    [sendPacket]
  );

  const clearCompletedFiles = useCallback(() => {
    setTimelineFiles((prev) => {
      const remaining: TimelineFile[] = [];
      for (const file of prev) {
        if (file.status === "transferring" || file.status === "paused") {
          remaining.push(file);
        } else {
          const preview = previewUrlsRef.current.get(file.id);
          if (preview) {
            URL.revokeObjectURL(preview);
            previewUrlsRef.current.delete(file.id);
          }
          receiveEntriesRef.current.delete(file.id);
          completedDiskHandlesRef.current.delete(file.id);
          workerRef.current?.postMessage({
            type: "discardFile",
            payload: { fileId: file.id },
          });
        }
      }
      return remaining;
    });
  }, []);

  const sendMessage = useCallback(
    (text: string) => {
      const trimmed = text.trim();
      if (!trimmed) return;

      const msgId = generateId();
      const timestamp = Date.now();
      const sent = sendPacket({
        type: "chat/message",
        payload: { id: msgId, text: trimmed, timestamp },
      });

      if (!sent) {
        toast.error("Peer is not connected");
        return;
      }

      setMessages((prev) => [
        ...prev,
        { id: msgId, text: trimmed, direction: "up", timestamp },
      ]);
    },
    [sendPacket]
  );

  const value: WebRTCContextValue = {
    signalingState,
    peerID,
    peerNickname,
    myNickname,
    setMyNickname,
    incomingCallerId: incomingCall?.callerId,
    lastPeer,
    clearLastPeer,
    recentPeers,
    removeRecentPeer,
    trustedPeers,
    isPeerTrusted,
    trustPeer,
    untrustPeer,
    sessionHistory,
    clearSessionHistory,
    connectionStats,
    timelineFiles,
    queuedFiles,
    addQueuedFiles,
    removeQueuedFile,
    clearQueuedFiles,
    messages,
    isZipping,
    autoSave,
    setAutoSave,
    instantSend,
    setInstantSend,
    autoCopyMessages,
    setAutoCopyMessages,
    soundEnabled,
    setSoundEnabled,
    isDirectoryPickerSupported,
    canShareFiles,
    downloadDirName,
    pickDownloadDirectory,
    clearDownloadDirectory,
    call,
    acceptIncomingCall,
    acceptAndTrustIncomingCall,
    rejectIncomingCall,
    cancelOutgoingCall,
    disconnect,
    sendFiles,
    saveFile,
    saveFiles,
    shareFile,
    downloadFilesAsZip,
    pauseTransfer,
    resumeTransfer,
    stopSendingFile,
    stopReceivingFile,
    clearCompletedFiles,
    sendMessage,
  };

  return (
    <WebRTCContext.Provider value={value}>{children}</WebRTCContext.Provider>
  );
};
