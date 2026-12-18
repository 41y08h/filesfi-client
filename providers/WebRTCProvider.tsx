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
  ICallAnsweredPayload,
  ICallData,
  ICallInitData,
  LastPeerInfo,
  PeerActivity,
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
import { decodeFrame, encodeChunkFrame, encodeFrame } from "../utils/RTCDataTransport";
import generateId from "../utils/generateId";
import nicknameFromId from "../utils/nicknameFromId";
import {
  copyText,
  downloadBlob,
  getPreviewKind,
  sanitizeRelativePath,
} from "../utils/fileUtils";
import { AsyncSha256 } from "../utils/sha256";
import { playChime, sendBrowserNotification } from "../utils/alerts";
import blobToArrayBuffer from "../utils/blobToArrayBuffer";

type RTCTransportPacketHeader =
  | {
      type: "peer/hello";
      payload: {
        nickname: string;
        compactChunks?: boolean;
        unorderedBulk?: boolean;
      };
    }
  | {
      type: "peer/done";
    }
  | {
      type: "peer/bye";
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
      type: "fileTransport/fileAck";
      payload: { id: string };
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
    }
  | {
      type: "chat/ack";
      payload: { id: string };
    };

interface TransferMetrics {
  lastUpdateAt: number;
  lastSampleAt: number;
  lastSampleBytes: number;
  emaSpeed: number;
}

interface SendEntry {
  peerId: number;
  peerName: string;
  fileId: string;
  file: File;
  relativePath: string;
  mimeType: string;
  offset: number;
  hasher?: AsyncSha256;
  controller: AbortController;
  paused: boolean;
  cancelled: boolean;
}

interface DiskPipeline {
  writeChunk: (chunk: Uint8Array<ArrayBuffer>, offset?: number) => void;
  close: () => Promise<{
    savedToDisk: boolean;
    fileHandle: FileSystemFileHandle | null;
  }>;
  abort: () => Promise<void>;
}

interface ReceiveEntry {
  peerId: number;
  peerName: string;
  id: string;
  name: string;
  relativePath: string;
  mimeType: string;
  size: number;
  receivedBytes: number;
  contiguousOffset: number;
  receivedRanges: Map<number, number>;
  hasher?: AsyncSha256;
  workerHashed?: boolean;
  outOfOrderDisk?: boolean;
  lastOrderedEnd?: number;
  pendingCompleteSha256?: string;
  finalizing?: boolean;
  paused: boolean;
  cancelled: boolean;
  completed?: boolean;
  diskPipeline?: DiskPipeline;
}

export interface IncomingCallMeta {
  callerId: number;
  callerNickname?: string;
  fileCount?: number;
  totalBytes?: number;
}

interface PeerSession {
  peerId: number;
  nickname: string;
  phase: "connecting" | "active" | "standby";
  allowFiles: boolean;
  remoteFileApproved: boolean;
  lastUsedAt: number;
  supportsCompactChunks?: boolean;
  supportsUnorderedBulk?: boolean;
  peer: SimplePeerInstance;
  bulkChannel?: RTCDataChannel;
  callTimeoutId: number | null;
  autoCloseTimerId: number | null;
  localClose: boolean;
  peerSentDone: boolean;
  sessionId: string;
  startedAt: number;
  pendingDispatch: { entries: SelectedFileEntry[]; message?: string } | null;
  sendIds: Set<string>;
  unackedSends: Set<string>;
  unackedMsgs: Set<string>;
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
  peerActivities: Record<number, PeerActivity>;
  myNickname: string;
  setMyNickname: (name: string) => void;
  incomingCallMeta: IncomingCallMeta | null;
  incomingQueueCount: number;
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
  stagedFiles: SelectedFileEntry[];
  addStagedFiles: (entries: SelectedFileEntry[]) => void;
  removeStagedFile: (entryId: string) => void;
  clearStagedFiles: () => void;
  messages: PeerMessage[];
  isZipping: boolean;
  autoSave: boolean;
  setAutoSave: (enabled: boolean) => void;
  instantSend: boolean;
  setInstantSend: (enabled: boolean) => void;
  keepStagedAfterSend: boolean;
  setKeepStagedAfterSend: (enabled: boolean) => void;
  autoCopyMessages: boolean;
  setAutoCopyMessages: (enabled: boolean) => void;
  soundEnabled: boolean;
  setSoundEnabled: (enabled: boolean) => void;
  isDirectoryPickerSupported: boolean;
  canShareFiles: boolean;
  downloadDirName: string | null;
  pickDownloadDirectory: () => Promise<void>;
  clearDownloadDirectory: () => void;
  sendToPeer: (
    targetPeerId: number,
    options?: {
      entries?: SelectedFileEntry[];
      message?: string;
      clearStagedOnConnect?: boolean;
    }
  ) => void;
  sendToPeers: (
    targetPeerIds: number[],
    options?: {
      entries?: SelectedFileEntry[];
      message?: string;
      clearStagedOnConnect?: boolean;
    }
  ) => void;
  sendInstantMessages: (targetPeerIds: number[], text: string) => void;
  acceptIncomingCall: () => void;
  acceptAndTrustIncomingCall: () => void;
  rejectIncomingCall: () => void;
  cancelOutgoingCall: () => void;
  cancelPeerTransfer: (peerId: number) => void;
  disconnect: () => void;
  sendFiles: (entries: SelectedFileEntry[]) => void;
  stageTimelineFile: (fileId: string) => Promise<void>;
  sendTimelineFileToPeer: (fileId: string, targetPeerId: number) => Promise<void>;
  saveFile: (fileId: string) => void;
  saveFiles: (fileIds: string[]) => void;
  shareFile: (fileId: string) => Promise<void>;
  downloadFilesAsZip: (fileIds?: string[]) => Promise<void>;
  pauseTransfer: (fileId: string) => void;
  resumeTransfer: (fileId: string) => void;
  stopSendingFile: (fileId: string) => void;
  stopReceivingFile: (fileId: string) => void;
  clearCompletedFiles: () => void;
  clearMessages: () => void;
  sendMessage: (text: string) => void;
}

const MAX_CONCURRENT_SENDS = 2;
const CHANNEL_HIGH_WATER_MARK = 80 * 1024;
const CHANNEL_LOW_WATER_THRESHOLD = 48 * 1024;
const OPTIMAL_CHUNK_SIZE = 16 * 1024;
const SENDER_SUBTLE_MAX_BYTES = 128 * 1024 * 1024;
const CALL_TIMEOUT_MS = 35_000;
const MAX_RECENT_PEERS = 5;
const MAX_HISTORY_ENTRIES = 25;
const MAX_WARM_PEERS = 5;

function digestToHex(digest: ArrayBuffer): string {
  const bytes = new Uint8Array(digest);
  let hex = "";
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, "0");
  }
  return hex;
}

type SimplePeerWithInternals = SimplePeerInstance & {
  _channel?: RTCDataChannel;
  _pc?: RTCPeerConnection;
};

function getPeerChannel(peer?: SimplePeerInstance): RTCDataChannel | undefined {
  return (peer as SimplePeerWithInternals | undefined)?._channel;
}

function getActiveBulkChannel(session?: PeerSession): RTCDataChannel | undefined {
  if (!session) return undefined;
  if (
    session.supportsUnorderedBulk &&
    session.bulkChannel &&
    session.bulkChannel.readyState === "open"
  ) {
    return session.bulkChannel;
  }
  return getPeerChannel(session.peer);
}

function configureChannelThreshold(channel?: RTCDataChannel): void {
  if (!channel) return;
  try {
    if (typeof channel.bufferedAmountLowThreshold === "number") {
      channel.bufferedAmountLowThreshold = CHANNEL_LOW_WATER_THRESHOLD;
    }
  } catch {
    // Ignore threshold error on unsupported implementations
  }
}

function configureDataChannel(peer: SimplePeerInstance): void {
  configureChannelThreshold(getPeerChannel(peer));
}

function getOptimalChunkSize(peer?: SimplePeerInstance): number {
  const pc = (peer as SimplePeerWithInternals | undefined)?._pc;
  const sctpMax = pc?.sctp?.maxMessageSize;
  if (typeof sctpMax === "number" && Number.isFinite(sctpMax) && sctpMax > 8192) {
    return Math.max(
      8 * 1024,
      Math.min(OPTIMAL_CHUNK_SIZE, Math.floor(sctpMax - 4096))
    );
  }
  return OPTIMAL_CHUNK_SIZE;
}

function bindChannelMessageHandler(
  channel: RTCDataChannel,
  onFrame: (data: unknown) => void
): boolean {
  try {
    channel.binaryType = "arraybuffer";
    channel.onmessage = (event: MessageEvent) => {
      const data = event.data;
      if (
        data instanceof ArrayBuffer ||
        ArrayBuffer.isView(data) ||
        typeof data === "string"
      ) {
        onFrame(data);
      } else if (typeof Blob !== "undefined" && data instanceof Blob) {
        void data.arrayBuffer().then((buf) => onFrame(buf));
      }
    };
    return true;
  } catch {
    return false;
  }
}

function attachDirectDataChannelReceiver(
  peer: SimplePeerInstance,
  onFrame: (data: unknown) => void
): () => boolean {
  const channel = getPeerChannel(peer);
  const directActive = channel ? bindChannelMessageHandler(channel, onFrame) : false;
  return () => directActive;
}

function createNegotiatedBulkChannel(
  peer: SimplePeerInstance,
  onFrame: (data: unknown) => void
): RTCDataChannel | undefined {
  const pc = (peer as SimplePeerWithInternals | undefined)?._pc;
  if (!pc || typeof pc.createDataChannel !== "function") return undefined;
  try {
    const channel = pc.createDataChannel("bulk", {
      ordered: false,
      negotiated: true,
      id: 2,
    });
    configureChannelThreshold(channel);
    bindChannelMessageHandler(channel, onFrame);
    return channel;
  } catch {
    return undefined;
  }
}

async function probePeerConnectionStats(
  peer: SimplePeerInstance
): Promise<ConnectionStats | null> {
  const pc = (peer as SimplePeerWithInternals | undefined)?._pc;
  if (!pc || typeof pc.getStats !== "function") return null;
  try {
    const report = await pc.getStats();
    let selectedPair: Record<string, unknown> | null = null;
    report.forEach((rawStat) => {
      const stat = rawStat as unknown as Record<string, unknown>;
      if (
        stat.type === "transport" &&
        typeof stat.selectedCandidatePairId === "string"
      ) {
        const candidate = report.get(stat.selectedCandidatePairId);
        if (candidate) {
          selectedPair = candidate as unknown as Record<string, unknown>;
        }
      }
    });
    if (!selectedPair) {
      report.forEach((rawStat) => {
        const stat = rawStat as unknown as Record<string, unknown>;
        if (
          stat.type === "candidate-pair" &&
          stat.nominated &&
          stat.state === "succeeded"
        ) {
          selectedPair = stat;
        }
      });
    }
    if (!selectedPair) return null;

    const pair = selectedPair as Record<string, unknown>;
    const local =
      typeof pair.localCandidateId === "string"
        ? (report.get(pair.localCandidateId) as { candidateType?: string } | undefined)
        : undefined;
    const remote =
      typeof pair.remoteCandidateId === "string"
        ? (report.get(pair.remoteCandidateId) as { candidateType?: string } | undefined)
        : undefined;

    const localType = local?.candidateType;
    const remoteType = remote?.candidateType;

    let mode: ConnectionMode = "Connected";
    if (localType === "relay" || remoteType === "relay") {
      mode = "Relayed";
    } else if (localType === "host" && remoteType === "host") {
      mode = "Direct LAN";
    } else if (localType || remoteType) {
      mode = "Direct";
    }

    const rawRtt = pair.currentRoundTripTime;
    const rttMs =
      typeof rawRtt === "number" && Number.isFinite(rawRtt)
        ? Math.round(rawRtt * 1000)
        : null;

    return { mode, rttMs };
  } catch {
    return null;
  }
}

function sendRawFrame(
  peer: SimplePeerInstance,
  frame: Uint8Array<ArrayBuffer>
): void {
  const channel = getPeerChannel(peer);
  if (channel && channel.readyState === "open") {
    channel.send(frame);
    return;
  }
  peer.send(frame);
}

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
): Promise<AsyncSha256> {
  const hasher = new AsyncSha256();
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
  const {
    id: myId,
    assignedNickname,
    nearbyPeers,
    isSocketConnected,
    announceDevice,
  } = useWebSocket();

  const [myNicknameRaw, setMyNicknameRaw] = useLocalStorageString(
    "filesfi-nickname",
    ""
  );
  const myNickname =
    myNicknameRaw.trim() ||
    assignedNickname ||
    (myId !== null ? nicknameFromId(myId) : "This Device");
  const [autoSave, setAutoSave] = useLocalStorageBoolean(
    "filesfi-auto-save",
    false
  );
  const [instantSend, setInstantSend] = useLocalStorageBoolean(
    "filesfi-instant-send",
    false
  );
  const [keepStagedAfterSend, setKeepStagedAfterSend] = useLocalStorageBoolean(
    "filesfi-keep-staged",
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
  const [incomingQueue, setIncomingQueue] = useState<ICallData[]>([]);
  const [peerActivities, setPeerActivities] = useState<
    Record<number, PeerActivity>
  >({});
  const [lastPeer, setLastPeer] = useState<LastPeerInfo | null>(null);
  const [connectionStats, setConnectionStats] = useState<ConnectionStats>({
    mode: "Connected",
    rttMs: null,
  });
  const [timelineFiles, setTimelineFiles] = useState<TimelineFile[]>([]);
  const [stagedFiles, setStagedFiles] = useState<SelectedFileEntry[]>([]);
  const [messages, setMessages] = useState<PeerMessage[]>([]);
  const [isZipping, setIsZipping] = useState(false);
  const [downloadDirName, setDownloadDirName] = useState<string | null>(null);

  const signalingStateRef = useRef<SignalingState>(signalingState);
  const myIdRef = useRef<number | null>(myId);
  const assignedNicknameRef = useRef<string>(assignedNickname);
  const myNicknameRef = useRef<string>(myNickname);
  const nearbyPeersRef = useRef(nearbyPeers);
  const autoSaveRef = useRef<boolean>(autoSave);
  const keepStagedRef = useRef<boolean>(keepStagedAfterSend);
  const autoCopyRef = useRef<boolean>(autoCopyMessages);
  const soundEnabledRef = useRef<boolean>(soundEnabled);
  const incomingQueueRef = useRef<ICallData[]>(incomingQueue);
  const timelineFilesRef = useRef<TimelineFile[]>(timelineFiles);
  const peerNicknameRef = useRef<string>(peerNickname);
  const recentPeersRef = useRef<RecentPeer[]>(recentPeers);
  const trustedPeersRef = useRef<TrustedPeer[]>(trustedPeers);
  const historyRef = useRef<SessionHistoryEntry[]>(sessionHistory);

  useEffect(() => {
    signalingStateRef.current = signalingState;
    myIdRef.current = myId;
    assignedNicknameRef.current = assignedNickname;
    myNicknameRef.current = myNickname;
    nearbyPeersRef.current = nearbyPeers;
    incomingQueueRef.current = incomingQueue;
    autoSaveRef.current = autoSave;
    keepStagedRef.current = keepStagedAfterSend;
    autoCopyRef.current = autoCopyMessages;
    soundEnabledRef.current = soundEnabled;
    timelineFilesRef.current = timelineFiles;
    peerNicknameRef.current = peerNickname;
    recentPeersRef.current = recentPeers;
    trustedPeersRef.current = trustedPeers;
    historyRef.current = sessionHistory;
  });

  useEffect(() => {
    announceDevice(myNicknameRaw);
  }, [announceDevice, myNicknameRaw]);

  const sessionsRef = useRef<Map<number, PeerSession>>(new Map());
  const ignoredPeersRef = useRef<WeakSet<SimplePeerInstance>>(new WeakSet());
  const recordedHistoryFileIdsRef = useRef<Set<string>>(new Set());
  const flushSessionDispatchRef = useRef<(peerId: number) => void>(() => {});

  const workerRef = useRef<Worker | null>(null);
  const downloadDirHandleRef = useRef<FileSystemDirectoryHandle | null>(null);
  const completedDiskHandlesRef = useRef<Map<string, FileSystemFileHandle>>(
    new Map()
  );
  const completedSentFilesRef = useRef<
    Map<string, { file: File; relativePath: string }>
  >(new Map());
  const previewUrlsRef = useRef<Map<string, string>>(new Map());
  const transferMetricsRef = useRef<Map<string, TransferMetrics>>(new Map());

  const sendEntriesRef = useRef<Map<string, SendEntry>>(new Map());
  const receiveEntriesRef = useRef<Map<string, ReceiveEntry>>(new Map());
  const sendQueueRef = useRef<Array<() => Promise<void>>>([]);
  const activeSendCountRef = useRef(0);

  const interruptedSessionsRef = useRef<
    Map<number, InterruptedTransferSnapshot>
  >(new Map());

  const zipResolversRef = useRef<
    Map<string, (items: Array<{ fileId: string; blob: Blob }>) => void>
  >(new Map());
  const shareResolversRef = useRef<
    Map<
      string,
      { resolve: (blob: Blob) => void; reject: (err: Error) => void }
    >
  >(new Map());
  const hashResolversRef = useRef<Map<string, (sha256: string) => void>>(
    new Map()
  );
  const earlyChunksRef = useRef<
    Map<string, Array<{ offset: number; chunk: Uint8Array<ArrayBuffer> }>>
  >(new Map());
  const handleIncomingFrameRef = useRef<
    (peerId: number, rawChunk: unknown) => void
  >(() => {});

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

  const addStagedFiles = useCallback((entries: SelectedFileEntry[]) => {
    if (!entries.length) return;
    const enriched = entries.map((entry) => {
      if (
        !entry.previewUrl &&
        typeof window !== "undefined" &&
        getPreviewKind(entry.file.type, entry.file.name, entry.file.size)
      ) {
        return {
          ...entry,
          previewUrl: URL.createObjectURL(entry.file),
        };
      }
      return entry;
    });
    setStagedFiles((prev) => [...prev, ...enriched]);
  }, []);

  const removeStagedFile = useCallback((entryId: string) => {
    setStagedFiles((prev) => {
      const target = prev.find((e) => e.id === entryId);
      if (target?.previewUrl) {
        const urlToRevoke = target.previewUrl;
        window.setTimeout(() => URL.revokeObjectURL(urlToRevoke), 1000);
      }
      return prev.filter((e) => e.id !== entryId);
    });
  }, []);

  const clearStagedFiles = useCallback(() => {
    setStagedFiles((prev) => {
      prev.forEach((entry) => {
        if (entry.previewUrl) {
          const urlToRevoke = entry.previewUrl;
          window.setTimeout(() => URL.revokeObjectURL(urlToRevoke), 1000);
        }
      });
      return [];
    });
  }, []);

  const syncPeerState = useCallback((nextQueue?: ICallData[]) => {
    const queue = nextQueue ?? incomingQueueRef.current;
    const activities: Record<number, PeerActivity> = {};
    let firstActive: PeerSession | undefined;
    let firstConnecting: PeerSession | undefined;

    sessionsRef.current.forEach((session) => {
      activities[session.peerId] = {
        peerId: session.peerId,
        nickname: session.nickname,
        phase: session.phase,
      };
      if (session.phase === "active" && !firstActive) {
        firstActive = session;
      } else if (session.phase === "connecting" && !firstConnecting) {
        firstConnecting = session;
      }
    });

    setPeerActivities(activities);

    const primary = firstActive ?? firstConnecting;
    setPeerID(primary?.peerId);
    setPeerNickname(primary?.nickname ?? "");

    if (queue.length > 0) {
      setSignalingState("incoming");
    } else if (firstActive) {
      setSignalingState("connected");
    } else if (firstConnecting) {
      setSignalingState("connecting");
    } else {
      setSignalingState("idle");
    }
  }, []);

  const recordSessionSummaryForPeer = useCallback(
    (session: PeerSession) => {
      const files = timelineFilesRef.current.filter(
        (f) =>
          f.peerId === session.peerId &&
          f.status === "completed" &&
          !recordedHistoryFileIdsRef.current.has(f.id)
      );
      if (files.length === 0) return;

      files.forEach((f) => recordedHistoryFileIdsRef.current.add(f.id));

      const entry: SessionHistoryEntry = {
        id: session.sessionId,
        peerId: session.peerId,
        peerNickname: session.nickname || undefined,
        startedAt: session.startedAt,
        endedAt: Date.now(),
        filesSent: files.filter((f) => f.direction === "up").length,
        filesReceived: files.filter((f) => f.direction === "down").length,
        totalBytes: files.reduce((acc, f) => acc + f.size, 0),
        fileNames: files.slice(0, 6).map((f) => f.name),
      };

      const next = [entry, ...historyRef.current].slice(0, MAX_HISTORY_ENTRIES);
      setHistoryJson(JSON.stringify(next));
    },
    [setHistoryJson]
  );

  const revokeAllPreviews = useCallback(() => {
    previewUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
    previewUrlsRef.current.clear();
  }, []);

  const discardInterruptedForPeer = useCallback((peerId: number) => {
    const snap = interruptedSessionsRef.current.get(peerId);
    if (!snap) return;
    snap.sends.forEach(({ entry }) => {
      entry.hasher?.dispose();
    });
    snap.receives.forEach(({ entry }) => {
      entry.hasher?.dispose();
      if (entry.diskPipeline) {
        void entry.diskPipeline.abort();
      }
      workerRef.current?.postMessage({
        type: "discardFile",
        payload: { fileId: entry.id },
      });
    });
    interruptedSessionsRef.current.delete(peerId);
  }, []);

  const closePeerSession = useCallback(
    (
      peerId: number,
      options?: { cancelActive?: boolean; preserveInterrupted?: boolean }
    ) => {
      const session = sessionsRef.current.get(peerId);
      if (!session) return;

      if (session.callTimeoutId !== null) {
        window.clearTimeout(session.callTimeoutId);
        session.callTimeoutId = null;
      }
      if (session.autoCloseTimerId !== null) {
        window.clearTimeout(session.autoCloseTimerId);
        session.autoCloseTimerId = null;
      }

      session.pendingDispatch = null;
      recordSessionSummaryForPeer(session);

      if (options?.cancelActive) {
        const cancelledIds = new Set<string>();
        sendEntriesRef.current.forEach((entry, fid) => {
          if (entry.peerId === peerId) {
            entry.cancelled = true;
            entry.controller.abort();
            entry.hasher?.dispose();
            sendEntriesRef.current.delete(fid);
            transferMetricsRef.current.delete(fid);
            cancelledIds.add(fid);
          }
        });
        receiveEntriesRef.current.forEach((entry) => {
          if (entry.peerId === peerId && !entry.completed && !entry.cancelled) {
            entry.cancelled = true;
            entry.hasher?.dispose();
            earlyChunksRef.current.delete(entry.id);
            if (entry.diskPipeline) void entry.diskPipeline.abort();
            workerRef.current?.postMessage({
              type: "discardFile",
              payload: { fileId: entry.id },
            });
            transferMetricsRef.current.delete(entry.id);
            cancelledIds.add(entry.id);
          }
        });

        if (cancelledIds.size > 0) {
          setTimelineFiles((prev) =>
            prev.map((f) =>
              cancelledIds.has(f.id)
                ? { ...f, status: "cancelled", speedBps: 0, etaSeconds: null }
                : f
            )
          );
        }
      } else if (options?.preserveInterrupted) {
        const unfinishedSends: Array<{
          entry: SendEntry;
          timeline: TimelineFile;
        }> = [];
        const unfinishedReceives: Array<{
          entry: ReceiveEntry;
          timeline: TimelineFile;
        }> = [];
        const pausedIds = new Set<string>();

        sendEntriesRef.current.forEach((entry, fid) => {
          if (entry.peerId !== peerId) return;
          entry.controller.abort();
          entry.paused = true;
          sendEntriesRef.current.delete(fid);
          const tl = timelineFilesRef.current.find((f) => f.id === fid);
          if (
            tl &&
            (tl.status === "transferring" || tl.status === "paused")
          ) {
            pausedIds.add(fid);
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

        receiveEntriesRef.current.forEach((entry, rid) => {
          if (entry.peerId !== peerId) return;
          const tl = timelineFilesRef.current.find((f) => f.id === rid);
          if (
            tl &&
            (tl.status === "transferring" || tl.status === "paused") &&
            !entry.cancelled
          ) {
            entry.paused = true;
            receiveEntriesRef.current.delete(rid);
            pausedIds.add(rid);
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
          }
        });

        if (unfinishedSends.length > 0 || unfinishedReceives.length > 0) {
          discardInterruptedForPeer(peerId);
          interruptedSessionsRef.current.set(peerId, {
            peerId,
            sends: unfinishedSends,
            receives: unfinishedReceives,
          });
        }

        if (pausedIds.size > 0) {
          setTimelineFiles((prev) =>
            prev.map((f) =>
              pausedIds.has(f.id) && f.status === "transferring"
                ? { ...f, status: "paused", speedBps: 0, etaSeconds: null }
                : f
            )
          );
        }
      } else {
        session.sendIds.forEach((fid) => {
          sendEntriesRef.current.delete(fid);
        });
      }

      session.sendIds.clear();
      session.unackedSends.clear();
      session.unackedMsgs.clear();

      if (session.bulkChannel) {
        session.bulkChannel.onmessage = null;
        try {
          session.bulkChannel.close();
        } catch {
          // Ignore bulk channel close error
        }
        session.bulkChannel = undefined;
      }

      ignoredPeersRef.current.add(session.peer);
      session.localClose = true;
      session.peer.destroy();
      sessionsRef.current.delete(peerId);
      syncPeerState();
    },
    [discardInterruptedForPeer, recordSessionSummaryForPeer, syncPeerState]
  );

  const schedulePeerCloseCheck = useCallback(
    (peerId: number) => {
      const session = sessionsRef.current.get(peerId);
      if (!session) return;

      if (session.autoCloseTimerId !== null) {
        window.clearTimeout(session.autoCloseTimerId);
        session.autoCloseTimerId = null;
      }

      if (!session.peer.connected || session.phase === "connecting") return;
      if (session.pendingDispatch) return;
      if (session.sendIds.size > 0) return;
      if (session.unackedSends.size > 0 || session.unackedMsgs.size > 0) return;

      const hasActiveReceives = Array.from(
        receiveEntriesRef.current.values()
      ).some((r) => r.peerId === peerId && !r.cancelled && !r.completed);
      if (hasActiveReceives) return;

      session.autoCloseTimerId = window.setTimeout(() => {
        const current = sessionsRef.current.get(peerId);
        if (!current || !current.peer.connected) return;
        current.autoCloseTimerId = null;

        if (current.pendingDispatch) return;
        if (current.sendIds.size > 0) return;
        if (current.unackedSends.size > 0 || current.unackedMsgs.size > 0) {
          return;
        }
        const stillReceiving = Array.from(
          receiveEntriesRef.current.values()
        ).some((r) => r.peerId === peerId && !r.cancelled && !r.completed);
        if (stillReceiving) return;

        // Keep the WebRTC channel warm internally in standby instead of tearing it down
        recordSessionSummaryForPeer(current);
        current.phase = "standby";
        current.lastUsedAt = Date.now();
        syncPeerState();

        const standbySessions = Array.from(sessionsRef.current.values())
          .filter((s) => s.phase === "standby")
          .sort((a, b) => a.lastUsedAt - b.lastUsedAt);

        while (standbySessions.length > MAX_WARM_PEERS) {
          const oldest = standbySessions.shift();
          if (!oldest) break;
          try {
            sendRawFrame(oldest.peer, encodeFrame({ type: "peer/done" }));
          } catch {
            // Ignore done notify error
          }
          closePeerSession(oldest.peerId);
        }
      }, 600);
    },
    [closePeerSession, recordSessionSummaryForPeer, syncPeerState]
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
      } else if (type === "finalizeHash/callback") {
        const { requestId, sha256 } = payload as {
          fileId: string;
          requestId: string;
          sha256: string;
        };
        const resolver = hashResolversRef.current.get(requestId);
        if (resolver) {
          hashResolversRef.current.delete(requestId);
          resolver(sha256 || "");
        }
      }
    };

    const pendingHashes = hashResolversRef.current;
    w.addEventListener("message", handleWorkerMessage);
    return () => {
      pendingHashes.forEach((resolve) => resolve(""));
      pendingHashes.clear();
      w.removeEventListener("message", handleWorkerMessage);
      w.terminate();
      workerRef.current = null;
    };
  }, []);

  const finalizeWorkerHash = useCallback((fileId: string): Promise<string> => {
    const worker = workerRef.current;
    if (!worker) return Promise.resolve("");
    const requestId = generateId();
    return new Promise<string>((resolve) => {
      hashResolversRef.current.set(requestId, resolve);
      worker.postMessage({
        type: "finalizeHash",
        payload: { fileId, requestId },
      });
    });
  }, []);

  useEffect(() => {
    return () => {
      revokeAllPreviews();
    };
  }, [revokeAllPreviews]);

  const clearSessionHistory = useCallback(() => {
    setHistoryJson("[]");
  }, [setHistoryJson]);

  // If signaling drops while dialing, cancel only pending connecting/incoming requests
  useEffect(() => {
    if (!isSocketConnected) {
      const timer = window.setTimeout(() => {
        const connectingIds: number[] = [];
        sessionsRef.current.forEach((s, pid) => {
          if (s.phase === "connecting") connectingIds.push(pid);
        });
        connectingIds.forEach((pid) => closePeerSession(pid));
        if (incomingQueueRef.current.length > 0) {
          setIncomingQueue([]);
          syncPeerState([]);
        }
      }, 0);
      return () => window.clearTimeout(timer);
    }
  }, [closePeerSession, isSocketConnected, syncPeerState]);

  const sendPacketToPeer = useCallback(
    (
      targetPeerId: number,
      header: RTCTransportPacketHeader,
      binary?: Uint8Array
    ): boolean => {
      const session = sessionsRef.current.get(targetPeerId);
      const peer = session?.peer;
      if (!peer || !peer.connected) return false;
      try {
        const frame = encodeFrame(header, binary);
        sendRawFrame(peer, frame);
        return true;
      } catch {
        return false;
      }
    },
    []
  );

  const sendChunkToPeer = useCallback(
    (
      targetPeerId: number,
      fileId: string,
      offset: number,
      bytesSent: number,
      progress: number,
      chunk: Uint8Array
    ): boolean => {
      const session = sessionsRef.current.get(targetPeerId);
      const peer = session?.peer;
      if (!session || !peer || !peer.connected) return false;
      try {
        const frame = session.supportsCompactChunks
          ? encodeChunkFrame(fileId, offset, chunk)
          : encodeFrame(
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
        const bulk =
          offset > 0 && session.supportsUnorderedBulk
            ? session.bulkChannel
            : undefined;
        if (bulk && bulk.readyState === "open") {
          bulk.send(frame);
        } else {
          sendRawFrame(peer, frame);
        }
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
      const effective =
        trimmed.trim() || assignedNicknameRef.current || "This Device";
      sessionsRef.current.forEach((session, pid) => {
        if (
          (session.phase === "active" || session.phase === "standby") &&
          session.peer.connected
        ) {
          sendPacketToPeer(pid, {
            type: "peer/hello",
            payload: {
              nickname: effective,
              compactChunks: true,
              unorderedBulk: Boolean(session.bulkChannel),
            },
          });
        }
      });
    },
    [sendPacketToPeer, setMyNicknameRaw]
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

  const isChannelBackpressured = useCallback((targetPeerId: number): boolean => {
    const session = sessionsRef.current.get(targetPeerId);
    const peer = session?.peer;
    const channel = getActiveBulkChannel(session);
    if (!peer || !peer.connected || !channel || channel.readyState !== "open") {
      return false;
    }
    return channel.bufferedAmount >= CHANNEL_HIGH_WATER_MARK;
  }, []);

  const waitForDrainForPeer = useCallback(
    (targetPeerId: number, signal: AbortSignal): Promise<void> => {
      const session = sessionsRef.current.get(targetPeerId);
      const peer = session?.peer;
      const channel = getActiveBulkChannel(session);

      if (
        !peer ||
        !peer.connected ||
        !channel ||
        channel.readyState !== "open" ||
        channel.bufferedAmount < CHANNEL_HIGH_WATER_MARK
      ) {
        return Promise.resolve();
      }

      configureChannelThreshold(channel);

      return new Promise((resolve) => {
        let settled = false;

        const cleanup = () => {
          if (settled) return;
          settled = true;
          peer.off("close", cleanup);
          channel.removeEventListener("bufferedamountlow", onLow);
          channel.removeEventListener("close", cleanup);
          signal.removeEventListener("abort", cleanup);
          window.clearInterval(pollTimer);
          resolve();
        };

        const onLow = () => {
          if (channel.bufferedAmount < CHANNEL_HIGH_WATER_MARK) {
            cleanup();
          }
        };

        const pollTimer = window.setInterval(() => {
          if (
            signal.aborted ||
            !peer.connected ||
            channel.readyState !== "open" ||
            channel.bufferedAmount < CHANNEL_HIGH_WATER_MARK
          ) {
            cleanup();
          }
        }, 4);

        peer.once("close", cleanup);
        channel.addEventListener("bufferedamountlow", onLow);
        channel.addEventListener("close", cleanup);
        signal.addEventListener("abort", cleanup, { once: true });
      });
    },
    []
  );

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
      const { fileId, file, peerId } = entry;
      entry.paused = false;
      entry.controller = new AbortController();
      const signal = entry.controller.signal;

      sendQueueRef.current.push(async () => {
        if (signal.aborted || entry.cancelled || entry.paused) return;

        try {
          const canSubtleFastPath =
            startOffset === 0 &&
            file.size <= SENDER_SUBTLE_MAX_BYTES &&
            typeof crypto !== "undefined" &&
            Boolean(crypto.subtle);

          let subtleHashPromise: Promise<string> | null = null;
          if (canSubtleFastPath) {
            entry.hasher?.dispose();
            entry.hasher = undefined;
            entry.offset = 0;
            subtleHashPromise = file
              .arrayBuffer()
              .then((buf) => crypto.subtle.digest("SHA-256", buf))
              .then((digest) => digestToHex(digest))
              .catch(async () => {
                const fallback = await computePrefixHash(file, file.size);
                return fallback.digestHex();
              });
          } else if (!entry.hasher || startOffset !== entry.offset) {
            entry.hasher?.dispose();
            entry.hasher =
              startOffset === 0
                ? new AsyncSha256()
                : await computePrefixHash(file, startOffset);
            entry.offset = startOffset;
          }

          if (signal.aborted || entry.cancelled || entry.paused) return;

          const chunkSize = getOptimalChunkSize(sessionsRef.current.get(peerId)?.peer);
          const { finished } = await streamFileInChunks(file, {
            chunkSize,
            startOffset,
            signal,
            isBackpressured: () => isChannelBackpressured(peerId),
            waitForDrain: () => waitForDrainForPeer(peerId, signal),
            onChunk(chunk, { offset, bytesSent, progress }) {
              if (signal.aborted || entry.cancelled || entry.paused) return;

              const ok = sendChunkToPeer(
                peerId,
                fileId,
                offset,
                bytesSent,
                progress,
                chunk
              );

              if (!ok) {
                entry.controller.abort();
                return;
              }

              if (!subtleHashPromise && chunk.byteLength > 0) {
                entry.hasher?.update(chunk);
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
            const sha256 = subtleHashPromise
              ? await subtleHashPromise
              : await (entry.hasher?.digestHex() ?? Promise.resolve(""));
            sendPacketToPeer(peerId, {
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
            sessionsRef.current.get(peerId)?.sendIds.delete(fileId);
          } else if (
            !finished &&
            !signal.aborted &&
            !entry.cancelled &&
            !entry.paused
          ) {
            entry.hasher?.dispose();
            setTimelineFiles((prev) =>
              prev.map((item) =>
                item.id === fileId
                  ? { ...item, status: "error", speedBps: 0, etaSeconds: null }
                  : item
              )
            );
            sendEntriesRef.current.delete(fileId);
            const sess = sessionsRef.current.get(peerId);
            sess?.sendIds.delete(fileId);
            sess?.unackedSends.delete(fileId);
            schedulePeerCloseCheck(peerId);
          }
        } catch {
          if (!signal.aborted && !entry.cancelled && !entry.paused) {
            entry.hasher?.dispose();
            setTimelineFiles((prev) =>
              prev.map((item) =>
                item.id === fileId
                  ? { ...item, status: "error", speedBps: 0, etaSeconds: null }
                  : item
              )
            );
            sendEntriesRef.current.delete(fileId);
            const sess = sessionsRef.current.get(peerId);
            sess?.sendIds.delete(fileId);
            sess?.unackedSends.delete(fileId);
            schedulePeerCloseCheck(peerId);
          }
        }
      });

      pumpSendQueue();
    },
    [
      computeTransferMetrics,
      isChannelBackpressured,
      pumpSendQueue,
      schedulePeerCloseCheck,
      sendChunkToPeer,
      sendPacketToPeer,
      waitForDrainForPeer,
    ]
  );

  const tryFinalizeReceive = useCallback(
    (rec: ReceiveEntry) => {
      if (
        rec.finalizing ||
        rec.completed ||
        rec.cancelled ||
        rec.pendingCompleteSha256 === undefined ||
        rec.receivedBytes < rec.size
      ) {
        return;
      }

      rec.finalizing = true;
      const id = rec.id;
      const peerId = rec.peerId;
      const expectedSha256 = rec.pendingCompleteSha256;
      const session = sessionsRef.current.get(peerId);
      transferMetricsRef.current.delete(id);

      const finalize = async () => {
        let savedToDisk = false;
        let actualHash = "";

        if (rec.diskPipeline) {
          try {
            const result = await rec.diskPipeline.close();
            savedToDisk = result.savedToDisk;

            if (result.savedToDisk && result.fileHandle) {
              completedDiskHandlesRef.current.set(id, result.fileHandle);
              if (rec.hasher && !rec.outOfOrderDisk) {
                actualHash = await rec.hasher.digestHex();
              } else {
                rec.hasher?.dispose();
                const diskFile = await result.fileHandle.getFile();
                if (
                  diskFile.size <= SENDER_SUBTLE_MAX_BYTES &&
                  typeof crypto !== "undefined" &&
                  Boolean(crypto.subtle)
                ) {
                  actualHash = digestToHex(
                    await crypto.subtle.digest(
                      "SHA-256",
                      await diskFile.arrayBuffer()
                    )
                  );
                } else {
                  const h = await computePrefixHash(diskFile, diskFile.size);
                  actualHash = await h.digestHex();
                }
              }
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
              actualHash = rec.hasher
                ? await rec.hasher.digestHex()
                : await finalizeWorkerHash(id);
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
          actualHash = rec.workerHashed
            ? await finalizeWorkerHash(id)
            : await (rec.hasher?.digestHex() ?? Promise.resolve(""));
          if (rec.cancelled) return;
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

        if (rec.cancelled) return;
        const integrity =
          expectedSha256 && actualHash === expectedSha256
            ? "verified"
            : "mismatch";

        rec.completed = true;
        rec.receivedRanges.clear();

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

        sendPacketToPeer(peerId, {
          type: "fileTransport/fileAck",
          payload: { id },
        });

        notifySound("received");
        sendBrowserNotification("File received", `${rec.name} is ready`);
        if (session?.peerSentDone) {
          closePeerSession(peerId);
        } else {
          schedulePeerCloseCheck(peerId);
        }
      };

      void finalize();
    },
    [
      closePeerSession,
      finalizeWorkerHash,
      notifySound,
      schedulePeerCloseCheck,
      sendPacketToPeer,
    ]
  );

  const ingestIncomingChunk = useCallback(
    (
      rec: ReceiveEntry,
      offset: number,
      binary: Uint8Array<ArrayBuffer> | undefined,
      rawIsArrayBuffer: boolean,
      reportedProgress = 0
    ) => {
      if (rec.cancelled || rec.paused || rec.completed) return;

      if (binary && binary.byteLength > 0) {
        let chunkOffset = offset;
        let data: Uint8Array<ArrayBuffer> = binary;

        if (chunkOffset + data.byteLength <= rec.contiguousOffset) {
          return;
        }
        if (chunkOffset < rec.contiguousOffset) {
          const cut = rec.contiguousOffset - chunkOffset;
          data = data.subarray(cut) as Uint8Array<ArrayBuffer>;
          chunkOffset = rec.contiguousOffset;
        }
        if (rec.receivedRanges.has(chunkOffset)) {
          return;
        }

        rec.receivedRanges.set(chunkOffset, data.byteLength);
        rec.receivedBytes += data.byteLength;

        while (rec.receivedRanges.has(rec.contiguousOffset)) {
          const span = rec.receivedRanges.get(rec.contiguousOffset)!;
          rec.receivedRanges.delete(rec.contiguousOffset);
          rec.contiguousOffset += span;
        }

        if (rec.diskPipeline) {
          if (chunkOffset < (rec.lastOrderedEnd ?? 0)) {
            rec.outOfOrderDisk = true;
            rec.hasher?.dispose();
            rec.hasher = undefined;
          } else if (!rec.outOfOrderDisk) {
            rec.lastOrderedEnd = chunkOffset + data.byteLength;
            rec.hasher?.update(data);
          }
          rec.diskPipeline.writeChunk(data, chunkOffset);
        } else {
          const transferChunk =
            rawIsArrayBuffer && data === binary ? data : data.slice();
          workerRef.current?.postMessage(
            {
              type: "fileChunk",
              payload: {
                fileId: rec.id,
                offset: chunkOffset,
                chunk: transferChunk,
              },
            },
            [transferChunk.buffer]
          );
        }
      }

      const isDone = rec.size === 0 ? true : rec.receivedBytes >= rec.size;
      const computedProgress =
        rec.size > 0
          ? Math.min(100, (rec.receivedBytes / rec.size) * 100)
          : reportedProgress;

      const { speedBps, etaSeconds, shouldEmit } = computeTransferMetrics(
        rec.id,
        rec.receivedBytes,
        rec.size,
        isDone
      );

      if (shouldEmit) {
        setTimelineFiles((prev) =>
          prev.map((file) => {
            if (
              file.id !== rec.id ||
              file.status === "cancelled" ||
              file.status === "paused"
            ) {
              return file;
            }
            return {
              ...file,
              bytesTransferred: rec.receivedBytes,
              progress: isDone ? 100 : computedProgress,
              speedBps,
              etaSeconds,
            };
          })
        );
      }

      if (isDone) {
        tryFinalizeReceive(rec);
      }
    },
    [computeTransferMetrics, tryFinalizeReceive]
  );

  const handleIncomingFrame = useCallback(
    (peerId: number, rawChunk: unknown) => {
      const decoded = decodeFrame<RTCTransportPacketHeader>(rawChunk);
      if (!decoded) return;

      const { header, binary } = decoded;
      const session = sessionsRef.current.get(peerId);

      if (header.type === "peer/bye") {
        if (session) session.peerSentDone = true;
        const label = session?.nickname || "peer";
        closePeerSession(peerId, { cancelActive: true });
        toast(`Transfer cancelled by ${label}`);
        return;
      } else if (header.type === "peer/done") {
        if (session) {
          session.peerSentDone = true;
          const activeReceives = Array.from(
            receiveEntriesRef.current.values()
          ).some((r) => r.peerId === peerId && !r.cancelled && !r.completed);
          if (
            !session.pendingDispatch &&
            session.sendIds.size === 0 &&
            session.unackedSends.size === 0 &&
            session.unackedMsgs.size === 0 &&
            !activeReceives
          ) {
            closePeerSession(peerId);
          }
        }
        return;
      } else if (header.type === "fileTransport/fileAck") {
        session?.unackedSends.delete(header.payload.id);
        schedulePeerCloseCheck(peerId);
        return;
      } else if (header.type === "chat/ack") {
        session?.unackedMsgs.delete(header.payload.id);
        schedulePeerCloseCheck(peerId);
        return;
      } else if (header.type === "peer/hello") {
        if (session && header.payload.compactChunks) {
          session.supportsCompactChunks = true;
        }
        if (session && header.payload.unorderedBulk) {
          session.supportsUnorderedBulk = true;
        }
        const nick = (header.payload.nickname || "").trim();
        if (nick && session) {
          session.nickname = nick;
          syncPeerState();
          setLastPeer((prev) => (prev ? { ...prev, nickname: nick } : prev));
          upsertRecentPeer(peerId, nick);
          setTimelineFiles((prev) =>
            prev.map((f) => (f.peerId === peerId ? { ...f, peerName: nick } : f))
          );
        }
      } else if (header.type === "fileTransport/fileInit") {
        if (session && !session.allowFiles) {
          sendPacketToPeer(peerId, {
            type: "fileTransport/receivingCancelled",
            payload: { fileId: header.payload.id },
          });
          return;
        }
        if (session && session.phase === "standby") {
          session.phase = "active";
          session.startedAt = Date.now();
          session.sessionId = generateId();
          syncPeerState();
        }
        if (session) session.lastUsedAt = Date.now();
        const { id, name, relativePath, mimeType, size } = header.payload;
        const cleanPath = sanitizeRelativePath(relativePath, name);
        const safeName = cleanPath.split("/").pop() || name || "file";
        const senderName = session?.nickname || "Device";

        const dirHandle = downloadDirHandleRef.current;

        const recEntry: ReceiveEntry = {
          peerId,
          peerName: senderName,
          id,
          name: safeName,
          relativePath: cleanPath,
          mimeType: mimeType || "application/octet-stream",
          size,
          receivedBytes: 0,
          contiguousOffset: 0,
          receivedRanges: new Map(),
          lastOrderedEnd: 0,
          hasher: dirHandle ? new AsyncSha256() : undefined,
          workerHashed: !dirHandle,
          paused: false,
          cancelled: false,
        };

        receiveEntriesRef.current.set(id, recEntry);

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
                payload: {
                  fileId: id,
                  mimeType,
                  name: safeName,
                  size,
                  trackHash: false,
                },
              });
            });

          recEntry.diskPipeline = {
            writeChunk(chunk: Uint8Array<ArrayBuffer>, offset?: number) {
              queue = queue.then(async () => {
                if (recEntry.cancelled) return;
                if (writableRef) {
                  if (typeof offset === "number") {
                    await writableRef.write({
                      type: "write",
                      position: offset,
                      data: chunk,
                    });
                  } else {
                    await writableRef.write(chunk);
                  }
                } else if (failed) {
                  const copy = chunk.slice();
                  workerRef.current?.postMessage(
                    {
                      type: "fileChunk",
                      payload: {
                        fileId: id,
                        offset: typeof offset === "number" ? offset : -1,
                        chunk: copy,
                      },
                    },
                    [copy.buffer]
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
            payload: {
              fileId: id,
              mimeType,
              name: safeName,
              size,
              trackHash: true,
            },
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
          peerId,
          peerName: senderName,
        };

        setTimelineFiles((prev) => [newItem, ...prev]);

        const queuedEarly = earlyChunksRef.current.get(id);
        if (queuedEarly && queuedEarly.length > 0) {
          earlyChunksRef.current.delete(id);
          for (const item of queuedEarly) {
            ingestIncomingChunk(recEntry, item.offset, item.chunk, false, 0);
          }
        }
      } else if (header.type === "fileTransport/fileChunk") {
        const { id, offset, progress } = header.payload;
        const rec = receiveEntriesRef.current.get(id);
        if (!rec) {
          if (binary && binary.byteLength > 0) {
            const list = earlyChunksRef.current.get(id) || [];
            list.push({ offset, chunk: binary.slice() });
            earlyChunksRef.current.set(id, list);
          }
          return;
        }
        ingestIncomingChunk(
          rec,
          offset,
          binary,
          rawChunk instanceof ArrayBuffer,
          progress
        );
      } else if (header.type === "fileTransport/fileComplete") {
        const { id, sha256 } = header.payload;
        const rec = receiveEntriesRef.current.get(id);
        if (!rec || rec.cancelled) return;
        rec.pendingCompleteSha256 = sha256;
        tryFinalizeReceive(rec);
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
        rec.receivedBytes = rec.contiguousOffset;
        rec.receivedRanges.clear();
        if (rec.workerHashed) {
          workerRef.current?.postMessage({
            type: "truncateAbove",
            payload: { fileId, offset: rec.contiguousOffset },
          });
        }
        setTimelineFiles((prev) =>
          prev.map((file) =>
            file.id === fileId
              ? { ...file, status: "transferring", pausedBy: undefined }
              : file
          )
        );
        sendPacketToPeer(peerId, {
          type: "fileTransport/resumeFrom",
          payload: { fileId, offset: rec.contiguousOffset },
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
                s.peerId === peerId &&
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
        earlyChunksRef.current.delete(fileId);
        const rec = receiveEntriesRef.current.get(fileId);
        if (rec) {
          rec.cancelled = true;
          rec.hasher?.dispose();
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
        schedulePeerCloseCheck(peerId);
      } else if (header.type === "fileTransport/receivingCancelled") {
        const { fileId } = header.payload;
        const entry = sendEntriesRef.current.get(fileId);
        if (entry) {
          entry.cancelled = true;
          entry.controller.abort();
          entry.hasher?.dispose();
          sendEntriesRef.current.delete(fileId);
        }
        session?.sendIds.delete(fileId);
        session?.unackedSends.delete(fileId);
        transferMetricsRef.current.delete(fileId);
        setTimelineFiles((prev) =>
          prev.map((file) =>
            file.id === fileId
              ? { ...file, status: "cancelled", speedBps: 0, etaSeconds: null }
              : file
          )
        );
        schedulePeerCloseCheck(peerId);
      } else if (header.type === "chat/message") {
        const { id, text, timestamp } = header.payload;
        if (session) session.lastUsedAt = Date.now();
        const incoming: PeerMessage = {
          id,
          text,
          direction: "down",
          timestamp,
          peerName: session?.nickname,
        };
        setMessages((prev) =>
          prev.some((m) => m.id === id) ? prev : [...prev, incoming]
        );
        sendPacketToPeer(peerId, {
          type: "chat/ack",
          payload: { id },
        });
        schedulePeerCloseCheck(peerId);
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
      closePeerSession,
      enqueueSendFromOffset,
      ingestIncomingChunk,
      notifySound,
      schedulePeerCloseCheck,
      sendPacketToPeer,
      syncPeerState,
      tryFinalizeReceive,
      upsertRecentPeer,
    ]
  );

  useEffect(() => {
    handleIncomingFrameRef.current = handleIncomingFrame;
  }, [handleIncomingFrame]);

  const attachPeerHandlers = useCallback(
    (peer: SimplePeerInstance, targetPeerId: number, isInitiator: boolean) => {
      const initialSession = sessionsRef.current.get(targetPeerId);
      if (initialSession && initialSession.peer === peer && !initialSession.bulkChannel) {
        initialSession.bulkChannel = createNegotiatedBulkChannel(peer, (data) => {
          if (!ignoredPeersRef.current.has(peer)) {
            handleIncomingFrameRef.current(targetPeerId, data);
          }
        });
      }

      peer.on("signal", (signal: SignalData) => {
        if (ignoredPeersRef.current.has(peer)) return;
        const session = sessionsRef.current.get(targetPeerId);
        if (isInitiator) {
          const dispatch = session?.pendingDispatch;
          const totalBytes = dispatch
            ? dispatch.entries.reduce((sum, e) => sum + e.file.size, 0)
            : undefined;
          const payload: ICallInitData = {
            peerId: targetPeerId,
            callerNickname: myNicknameRef.current.trim() || undefined,
            fileCount: dispatch ? dispatch.entries.length : undefined,
            totalBytes,
            signal,
          };
          socket.emit("callPeer", payload);
        } else {
          const payload: ICallData = { callerId: targetPeerId, signal };
          socket.emit("answerCall", payload);
        }
      });

      let isDirectActive: () => boolean = () => false;

      peer.on("connect", () => {
        if (ignoredPeersRef.current.has(peer)) return;
        const session = sessionsRef.current.get(targetPeerId);
        if (!session || session.peer !== peer) return;

        if (session.callTimeoutId !== null) {
          window.clearTimeout(session.callTimeoutId);
          session.callTimeoutId = null;
        }
        session.phase = "active";
        session.lastUsedAt = Date.now();
        session.peerSentDone = false;
        configureDataChannel(peer);

        isDirectActive = attachDirectDataChannelReceiver(peer, (data) => {
          if (!ignoredPeersRef.current.has(peer)) {
            handleIncomingFrame(targetPeerId, data);
          }
        });

        const updateStatsFromPeer = () => {
          if (ignoredPeersRef.current.has(peer) || !peer.connected) return;
          void probePeerConnectionStats(peer).then((stats) => {
            if (stats && !ignoredPeersRef.current.has(peer)) {
              setConnectionStats(stats);
            }
          });
        };
        updateStatsFromPeer();
        window.setTimeout(updateStatsFromPeer, 1500);

        const knownNick =
          session.nickname ||
          nearbyPeersRef.current.find((p) => p.id === targetPeerId)?.nickname ||
          "Device";
        session.nickname = knownNick;
        session.startedAt = Date.now();

        setLastPeer({ id: targetPeerId, nickname: knownNick });
        upsertRecentPeer(targetPeerId, knownNick);
        syncPeerState();
        notifySound("connected");

        const nick = myNicknameRef.current.trim();
        try {
          sendRawFrame(
            peer,
            encodeFrame({
              type: "peer/hello",
              payload: {
                nickname: nick,
                compactChunks: true,
                unorderedBulk: Boolean(session.bulkChannel),
              },
            })
          );
        } catch {
          // Ignore greeting error
        }

        // Auto-retry unfinished transfers if reconnecting to the same peer
        const snap = interruptedSessionsRef.current.get(targetPeerId);
        if (snap) {
          interruptedSessionsRef.current.delete(targetPeerId);
          const restoredFiles: TimelineFile[] = [];

          snap.sends.forEach(({ entry, timeline }) => {
            sendEntriesRef.current.set(entry.fileId, entry);
            session.sendIds.add(entry.fileId);
            session.unackedSends.add(entry.fileId);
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
            entry.receivedBytes = entry.contiguousOffset;
            entry.receivedRanges.clear();
            if (entry.workerHashed) {
              workerRef.current?.postMessage({
                type: "truncateAbove",
                payload: { fileId: entry.id, offset: entry.contiguousOffset },
              });
            }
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
              receivedBytes: entry.contiguousOffset,
            });
          });

          if (restoredFiles.length > 0) {
            setTimelineFiles((prev) =>
              prev.map(
                (item) => restoredFiles.find((r) => r.id === item.id) ?? item
              )
            );
          }

          if (pendingReceives.length > 0) {
            try {
              sendRawFrame(
                peer,
                encodeFrame({
                  type: "fileTransport/resumeQuery",
                  payload: { pendingReceives },
                })
              );
              toast(`Resuming transfers with ${knownNick}...`);
            } catch {
              // Ignore resume query send error
            }
          }
        }

        window.setTimeout(() => {
          flushSessionDispatchRef.current(targetPeerId);
        }, 0);
      });

      peer.on("data", (chunk: unknown) => {
        if (!isDirectActive()) {
          handleIncomingFrame(targetPeerId, chunk);
        }
      });

      peer.on("error", (err: Error & { code?: string }) => {
        const session = sessionsRef.current.get(targetPeerId);
        if (
          !session ||
          session.peer !== peer ||
          session.localClose ||
          ignoredPeersRef.current.has(peer)
        ) {
          return;
        }
        const wasStandby = session.phase === "standby";
        const wasActive = session.phase === "active";
        const label = session.nickname || "device";
        closePeerSession(targetPeerId, { preserveInterrupted: wasActive });
        if (!wasStandby) {
          toast.error(
            wasActive
              ? `Transfer connection lost (${label})`
              : err?.message || `Could not reach ${label}`
          );
        }
      });

      peer.on("close", () => {
        const session = sessionsRef.current.get(targetPeerId);
        if (!session || session.peer !== peer || ignoredPeersRef.current.has(peer)) {
          return;
        }
        if (session.localClose) {
          session.localClose = false;
          return;
        }
        const wasStandby = session.phase === "standby";
        const wasActive = session.phase === "active";
        const unfinished =
          session.sendIds.size > 0 ||
          Array.from(receiveEntriesRef.current.values()).some(
            (r) => r.peerId === targetPeerId && !r.cancelled && !r.completed
          );
        const label = session.nickname || "device";
        closePeerSession(targetPeerId, {
          preserveInterrupted: wasActive && unfinished,
        });
        if (!wasStandby && wasActive && !session.peerSentDone && unfinished) {
          toast(`Transfer interrupted (${label})`, { icon: "🔌" });
        }
      });
    },
    [
      closePeerSession,
      handleIncomingFrame,
      notifySound,
      syncPeerState,
      upsertRecentPeer,
    ]
  );

  const startCalleeAnswer = useCallback(
    (callData: ICallData, allowFiles = true) => {
      const callerId = callData.callerId;
      if (sessionsRef.current.has(callerId)) {
        closePeerSession(callerId, { cancelActive: true });
      }

      const callee = new Peer({ initiator: false, trickle: false });
      const callerNick =
        callData.callerNickname ||
        nearbyPeersRef.current.find((p) => p.id === callerId)?.nickname ||
        "Device";

      const session: PeerSession = {
        peerId: callerId,
        nickname: callerNick,
        phase: "connecting",
        allowFiles,
        remoteFileApproved: allowFiles,
        lastUsedAt: Date.now(),
        peer: callee,
        callTimeoutId: null,
        autoCloseTimerId: null,
        localClose: false,
        peerSentDone: false,
        sessionId: generateId(),
        startedAt: Date.now(),
        pendingDispatch: null,
        sendIds: new Set(),
        unackedSends: new Set(),
        unackedMsgs: new Set(),
      };
      sessionsRef.current.set(callerId, session);
      syncPeerState();

      attachPeerHandlers(callee, callerId, false);
      callee.signal(callData.signal);

      session.callTimeoutId = window.setTimeout(() => {
        const current = sessionsRef.current.get(callerId);
        if (current && current.peer === callee && current.phase === "connecting") {
          closePeerSession(callerId, { cancelActive: true });
          toast.error(`Handshake timed out (${callerNick})`);
        }
      }, CALL_TIMEOUT_MS);
    },
    [attachPeerHandlers, closePeerSession, syncPeerState]
  );

  // Signaling socket events
  useEventSubscription<[error: { type?: string; peerId?: number }]>(
    "exception/callPeer",
    (error) => {
      const targetId = error?.peerId;
      const targetNick =
        targetId !== undefined
          ? sessionsRef.current.get(targetId)?.nickname ||
            nearbyPeersRef.current.find((p) => p.id === targetId)?.nickname ||
            "device"
          : "device";

      if (error?.type === "deviceBusy") {
        toast.error(`${targetNick} is busy or declined`);
      } else if (error?.type === "callingSelf") {
        toast.error("Cannot send to this same device");
      } else if (error?.type === "deviceNotFound") {
        toast.error(`${targetNick} is no longer online`);
      } else {
        toast.error(`Transfer request failed (${targetNick})`);
      }

      if (targetId !== undefined) {
        closePeerSession(targetId);
      } else {
        sessionsRef.current.forEach((s, pid) => {
          if (s.phase === "connecting") closePeerSession(pid);
        });
      }
    }
  );

  useEventSubscription<[incoming: ICallData]>("peerIsCalling", (incoming) => {
    const existingSession = sessionsRef.current.get(incoming.callerId);
    const alreadyQueued = incomingQueueRef.current.some(
      (q) => q.callerId === incoming.callerId
    );
    if (existingSession || alreadyQueued) {
      socket.emit("exception/peerIsCalling", {
        type: "busy",
        payload: { callerId: incoming.callerId },
      });
      return;
    }

    const senderName =
      incoming.callerNickname ||
      nearbyPeersRef.current.find((p) => p.id === incoming.callerId)?.nickname ||
      "Another device";
    const isMessageOnly = incoming.fileCount === 0;
    const isInterruptedReconnect = interruptedSessionsRef.current.has(
      incoming.callerId
    );
    const isTrustedCaller = trustedPeersRef.current.some(
      (p) => p.id === incoming.callerId
    );

    if (isInterruptedReconnect || isTrustedCaller || isMessageOnly) {
      if (isInterruptedReconnect || isTrustedCaller) {
        toast.success(
          isInterruptedReconnect
            ? `Resuming transfer from ${senderName}`
            : `Auto-accepted transfer from ${senderName}`
        );
      }
      startCalleeAnswer(
        incoming,
        isInterruptedReconnect || isTrustedCaller
      );
      return;
    }

    const nextQueue = [...incomingQueueRef.current, incoming];
    setIncomingQueue(nextQueue);
    syncPeerState(nextQueue);
    notifySound("incoming");
    sendBrowserNotification(
      incoming.fileCount === 0 ? "Incoming message" : "Incoming files",
      incoming.fileCount === 0
        ? `${senderName} wants to send you a message`
        : incoming.fileCount
        ? `${senderName} wants to send ${incoming.fileCount} file(s)`
        : `${senderName} wants to share files`
    );
  });

  useEventSubscription<
    [
      incoming: {
        id?: string;
        fromId: number;
        fromNickname?: string;
        text: string;
        timestamp?: number;
      }
    ]
  >("chat/relay", (incoming) => {
    if (!incoming || typeof incoming.text !== "string") return;
    const cleanText = incoming.text.trim();
    if (!cleanText) return;

    const msgId = incoming.id || generateId();
    const senderName =
      (incoming.fromNickname || "").trim() ||
      nearbyPeersRef.current.find((p) => p.id === incoming.fromId)?.nickname ||
      nicknameFromId(incoming.fromId);
    const timestamp =
      typeof incoming.timestamp === "number" ? incoming.timestamp : Date.now();

    setMessages((prev) => {
      if (prev.some((m) => m.id === msgId)) return prev;
      return [
        ...prev,
        {
          id: msgId,
          text: cleanText,
          direction: "down",
          timestamp,
          peerName: senderName,
        },
      ];
    });

    notifySound("message");
    sendBrowserNotification(
      `Message from ${senderName}`,
      cleanText.slice(0, 80)
    );

    if (autoCopyRef.current) {
      void copyText(cleanText).then((ok) => {
        if (ok) toast.success("Message copied to clipboard");
      });
    }
  });

  useEventSubscription<[payload: ICallAnsweredPayload | SignalData]>(
    "callAnswered",
    (payload) => {
      const responderId =
        typeof payload === "object" &&
        payload !== null &&
        "responderId" in payload
          ? payload.responderId
          : undefined;
      const sig =
        typeof payload === "object" && payload !== null && "signal" in payload
          ? (payload as ICallAnsweredPayload).signal
          : (payload as SignalData);

      if (responderId !== undefined) {
        const targetSession = sessionsRef.current.get(responderId);
        if (targetSession && targetSession.phase === "connecting") {
          targetSession.peer.signal(sig);
        }
        return;
      }

      // Single-connecting fallback
      sessionsRef.current.forEach((session) => {
        if (session.phase === "connecting") {
          session.peer.signal(sig);
        }
      });
    }
  );

  const acceptIncomingCall = useCallback(() => {
    const head = incomingQueueRef.current[0];
    if (!head) return;
    const rest = incomingQueueRef.current.slice(1);
    setIncomingQueue(rest);
    syncPeerState(rest);
    startCalleeAnswer(head);
  }, [startCalleeAnswer, syncPeerState]);

  const acceptAndTrustIncomingCall = useCallback(() => {
    const head = incomingQueueRef.current[0];
    if (!head) return;
    const senderName = head.callerNickname || "Device";
    trustPeer(head.callerId, senderName);
    toast.success(`${senderName} marked as trusted`);
    const rest = incomingQueueRef.current.slice(1);
    setIncomingQueue(rest);
    syncPeerState(rest);
    startCalleeAnswer(head);
  }, [startCalleeAnswer, syncPeerState, trustPeer]);

  const rejectIncomingCall = useCallback(() => {
    const head = incomingQueueRef.current[0];
    if (!head) return;
    socket.emit("exception/peerIsCalling", {
      type: "busy",
      payload: { callerId: head.callerId },
    });
    const rest = incomingQueueRef.current.slice(1);
    setIncomingQueue(rest);
    syncPeerState(rest);
  }, [syncPeerState]);

  const cancelOutgoingCall = useCallback(() => {
    const connectingIds: number[] = [];
    sessionsRef.current.forEach((s, pid) => {
      if (s.phase === "connecting") connectingIds.push(pid);
    });
    if (connectingIds.length === 0) return;
    connectingIds.forEach((pid) => closePeerSession(pid));
    toast("Transfer request cancelled");
  }, [closePeerSession]);

  const cancelPeerTransfer = useCallback(
    (targetPeerId: number) => {
      const session = sessionsRef.current.get(targetPeerId);
      if (!session) return;
      const label = session.nickname || "device";
      if (session.phase === "active" && session.peer.connected) {
        try {
          sendRawFrame(session.peer, encodeFrame({ type: "peer/bye" }));
        } catch {
          // Ignore bye error
        }
      }
      discardInterruptedForPeer(targetPeerId);
      closePeerSession(targetPeerId, { cancelActive: true });
      toast(`Cancelled transfer with ${label}`);
    },
    [closePeerSession, discardInterruptedForPeer]
  );

  const disconnect = useCallback(() => {
    const peerIds = Array.from(sessionsRef.current.keys());
    peerIds.forEach((pid) => {
      const session = sessionsRef.current.get(pid);
      if (session?.peer.connected) {
        try {
          sendRawFrame(session.peer, encodeFrame({ type: "peer/bye" }));
        } catch {
          // Ignore bye error
        }
      }
      discardInterruptedForPeer(pid);
      closePeerSession(pid, { cancelActive: true });
    });
    toast("Transfers cancelled");
  }, [closePeerSession, discardInterruptedForPeer]);

  const clearLastPeer = useCallback(() => {
    setLastPeer(null);
  }, []);

  const sendFilesToPeer = useCallback(
    (targetPeerId: number, entries: SelectedFileEntry[]) => {
      if (!entries.length) return;
      const session = sessionsRef.current.get(targetPeerId);
      if (!session || !session.peer.connected) {
        toast.error("Transfer connection is not ready");
        return;
      }

      if (session.autoCloseTimerId !== null) {
        window.clearTimeout(session.autoCloseTimerId);
        session.autoCloseTimerId = null;
      }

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
          peerId: targetPeerId,
          peerName: session.nickname,
          fileId,
          file,
          relativePath: cleanPath,
          mimeType,
          offset: 0,
          hasher: undefined,
          controller: new AbortController(),
          paused: false,
          cancelled: false,
        };
        sendEntriesRef.current.set(fileId, sendEntry);
        completedSentFilesRef.current.set(fileId, {
          file,
          relativePath: cleanPath,
        });
        session.sendIds.add(fileId);
        session.unackedSends.add(fileId);

        sendPacketToPeer(targetPeerId, {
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
          peerId: targetPeerId,
          peerName: session.nickname,
        });

        enqueueSendFromOffset(sendEntry, 0);
      });

      setTimelineFiles((prev) => [...newItems.reverse(), ...prev]);
    },
    [enqueueSendFromOffset, sendPacketToPeer]
  );

  const sendFiles = useCallback(
    (entries: SelectedFileEntry[]) => {
      if (!entries.length) return;
      const activeIds: number[] = [];
      sessionsRef.current.forEach((s, pid) => {
        if (s.phase === "active" && s.peer.connected) activeIds.push(pid);
      });
      if (activeIds.length === 0) {
        toast.error("Select a device to send files to");
        return;
      }
      activeIds.forEach((pid) => sendFilesToPeer(pid, entries));
    },
    [sendFilesToPeer]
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
          sendPacketToPeer(entry.peerId, {
            type: "fileTransport/pause",
            payload: { fileId, pausedBy: "sender" },
          });
        }
      } else {
        const rec = receiveEntriesRef.current.get(fileId);
        if (rec) {
          rec.paused = true;
          sendPacketToPeer(rec.peerId, {
            type: "fileTransport/pause",
            payload: { fileId, pausedBy: "receiver" },
          });
        }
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
    [sendPacketToPeer]
  );

  const resumeTransfer = useCallback(
    (fileId: string) => {
      const target = timelineFilesRef.current.find((f) => f.id === fileId);
      if (!target || target.status !== "paused") return;

      if (target.direction === "up") {
        const entry = sendEntriesRef.current.get(fileId);
        if (!entry) return;
        setTimelineFiles((prev) =>
          prev.map((file) =>
            file.id === fileId
              ? { ...file, status: "transferring", pausedBy: undefined }
              : file
          )
        );
        sendPacketToPeer(entry.peerId, {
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
        sendPacketToPeer(rec.peerId, {
          type: "fileTransport/resumeFrom",
          payload: { fileId, offset: rec.receivedBytes },
        });
      }
    },
    [sendPacketToPeer]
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
        const pid = entry.peerId;
        entry.cancelled = true;
        entry.controller.abort();
        entry.hasher?.dispose();
        sendEntriesRef.current.delete(fileId);
        const sess = sessionsRef.current.get(pid);
        sess?.sendIds.delete(fileId);
        sess?.unackedSends.delete(fileId);
        sendPacketToPeer(pid, {
          type: "fileTransport/sendingCancelled",
          payload: { fileId },
        });
        schedulePeerCloseCheck(pid);
      }
      transferMetricsRef.current.delete(fileId);
      setTimelineFiles((prev) =>
        prev.map((file) =>
          file.id === fileId
            ? { ...file, status: "cancelled", speedBps: 0, etaSeconds: null }
            : file
        )
      );
    },
    [schedulePeerCloseCheck, sendPacketToPeer]
  );

  const stopReceivingFile = useCallback(
    (fileId: string) => {
      const rec = receiveEntriesRef.current.get(fileId);
      if (rec) {
        const pid = rec.peerId;
        rec.cancelled = true;
        rec.hasher?.dispose();
        if (rec.diskPipeline) {
          void rec.diskPipeline.abort();
        }
        sendPacketToPeer(pid, {
          type: "fileTransport/receivingCancelled",
          payload: { fileId },
        });
        schedulePeerCloseCheck(pid);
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
    },
    [schedulePeerCloseCheck, sendPacketToPeer]
  );

  const clearMessages = useCallback(() => {
    setMessages([]);
  }, []);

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
          completedSentFilesRef.current.delete(file.id);
          workerRef.current?.postMessage({
            type: "discardFile",
            payload: { fileId: file.id },
          });
        }
      }
      return remaining;
    });
  }, []);

  const sendMessageToPeer = useCallback(
    (targetPeerId: number, text: string) => {
      const trimmed = text.trim();
      if (!trimmed) return;
      const session = sessionsRef.current.get(targetPeerId);
      if (!session || !session.peer.connected) {
        toast.error("Transfer connection is not ready");
        return;
      }

      const msgId = generateId();
      const timestamp = Date.now();
      session.unackedMsgs.add(msgId);
      const sent = sendPacketToPeer(targetPeerId, {
        type: "chat/message",
        payload: { id: msgId, text: trimmed, timestamp },
      });

      if (!sent) {
        session.unackedMsgs.delete(msgId);
        toast.error(`Failed to send note to ${session.nickname}`);
        return;
      }

      if (session.autoCloseTimerId !== null) {
        window.clearTimeout(session.autoCloseTimerId);
        session.autoCloseTimerId = null;
      }

      setMessages((prev) => [
        ...prev,
        {
          id: msgId,
          text: trimmed,
          direction: "up",
          timestamp,
          peerName: session.nickname,
        },
      ]);
    },
    [sendPacketToPeer]
  );

  const sendMessage = useCallback(
    (text: string) => {
      const activeIds: number[] = [];
      sessionsRef.current.forEach((s, pid) => {
        if (s.phase === "active" && s.peer.connected) activeIds.push(pid);
      });
      if (activeIds.length === 0) {
        toast.error("Select a device to send a message to");
        return;
      }
      activeIds.forEach((pid) => sendMessageToPeer(pid, text));
    },
    [sendMessageToPeer]
  );

  const sendToPeers = useCallback(
    (
      targetPeerIds: number[],
      options?: {
        entries?: SelectedFileEntry[];
        message?: string;
        clearStagedOnConnect?: boolean;
      }
    ) => {
      const entries = options?.entries ?? [];
      const message = options?.message?.trim() || undefined;
      if (entries.length === 0 && !message) {
        toast.error("Select files or type a note first");
        return;
      }

      const validTargets = Array.from(new Set(targetPeerIds)).filter(
        (pid) =>
          Number.isInteger(pid) &&
          (myIdRef.current === null || pid !== myIdRef.current)
      );

      if (validTargets.length === 0) {
        toast.error("Select at least one online device");
        return;
      }

      validTargets.forEach((targetPeerId) => {
        const targetDevice = nearbyPeersRef.current.find(
          (p) => p.id === targetPeerId
        );
        const targetLabel = targetDevice?.nickname || "Device";

        const existing = sessionsRef.current.get(targetPeerId);
        if (existing) {
          if (entries.length > 0 && !existing.remoteFileApproved) {
            closePeerSession(targetPeerId);
          } else if (
            (existing.phase === "active" || existing.phase === "standby") &&
            existing.peer.connected
          ) {
            if (existing.autoCloseTimerId !== null) {
              window.clearTimeout(existing.autoCloseTimerId);
              existing.autoCloseTimerId = null;
            }
            if (existing.phase === "standby") {
              existing.phase = "active";
              existing.startedAt = Date.now();
              existing.sessionId = generateId();
            }
            existing.lastUsedAt = Date.now();
            if (entries.length > 0) sendFilesToPeer(targetPeerId, entries);
            if (message) sendMessageToPeer(targetPeerId, message);
            schedulePeerCloseCheck(targetPeerId);
            return;
          } else {
            const prevPending = existing.pendingDispatch;
            existing.pendingDispatch = {
              entries: [...(prevPending?.entries ?? []), ...entries],
              message: message
                ? prevPending?.message
                  ? `${prevPending.message}\n${message}`
                  : message
                : prevPending?.message,
            };
            return;
          }
        }

        const caller = new Peer({ initiator: true, trickle: false });
        const session: PeerSession = {
          peerId: targetPeerId,
          nickname: targetLabel,
          phase: "connecting",
          allowFiles: true,
          remoteFileApproved: entries.length > 0,
          lastUsedAt: Date.now(),
          peer: caller,
          callTimeoutId: null,
          autoCloseTimerId: null,
          localClose: false,
          peerSentDone: false,
          sessionId: generateId(),
          startedAt: Date.now(),
          pendingDispatch: { entries, message },
          sendIds: new Set(),
          unackedSends: new Set(),
          unackedMsgs: new Set(),
        };
        sessionsRef.current.set(targetPeerId, session);
        attachPeerHandlers(caller, targetPeerId, true);

        session.callTimeoutId = window.setTimeout(() => {
          const current = sessionsRef.current.get(targetPeerId);
          if (
            current &&
            current.peer === caller &&
            current.phase === "connecting"
          ) {
            closePeerSession(targetPeerId);
            toast.error(`No response from ${targetLabel}`);
          }
        }, CALL_TIMEOUT_MS);
      });

      syncPeerState();

      if (options?.clearStagedOnConnect && !keepStagedRef.current) {
        clearStagedFiles();
      }
    },
    [
      attachPeerHandlers,
      clearStagedFiles,
      closePeerSession,
      schedulePeerCloseCheck,
      sendFilesToPeer,
      sendMessageToPeer,
      syncPeerState,
    ]
  );

  const resolveTimelineFileEntry = useCallback(
    async (fileId: string): Promise<SelectedFileEntry | null> => {
      const activeSend = sendEntriesRef.current.get(fileId);
      if (activeSend) {
        return {
          id: generateId(),
          file: activeSend.file,
          relativePath: activeSend.relativePath,
        };
      }

      const savedSent = completedSentFilesRef.current.get(fileId);
      if (savedSent) {
        return {
          id: generateId(),
          file: savedSent.file,
          relativePath: savedSent.relativePath,
        };
      }

      const target = timelineFilesRef.current.find((f) => f.id === fileId);
      if (!target || (target.direction === "down" && target.status !== "completed")) {
        return null;
      }

      const diskHandle = completedDiskHandlesRef.current.get(fileId);
      if (target.savedToDisk && diskHandle) {
        const diskFile = await diskHandle.getFile();
        return {
          id: generateId(),
          file: diskFile,
          relativePath: target.relativePath || diskFile.name,
        };
      }

      if (!workerRef.current) return null;
      const requestId = generateId();
      const blob = await new Promise<Blob>((resolve, reject) => {
        shareResolversRef.current.set(requestId, { resolve, reject });
        workerRef.current?.postMessage({
          type: "getShareFile",
          payload: { requestId, fileId },
        });
      });

      const reconstructed = new File([blob], target.name, {
        type: target.mimeType || "application/octet-stream",
      });
      return {
        id: generateId(),
        file: reconstructed,
        relativePath: target.relativePath || target.name,
      };
    },
    []
  );

  const stageTimelineFile = useCallback(
    async (fileId: string) => {
      try {
        const entry = await resolveTimelineFileEntry(fileId);
        if (!entry) {
          toast.error("File is no longer available to stage");
          return;
        }
        addStagedFiles([entry]);
        toast.success(`Added ${entry.file.name} to send tray`);
      } catch {
        toast.error("Could not prepare file for sending");
      }
    },
    [addStagedFiles, resolveTimelineFileEntry]
  );

  const sendTimelineFileToPeer = useCallback(
    async (fileId: string, targetPeerId: number) => {
      try {
        const entry = await resolveTimelineFileEntry(fileId);
        if (!entry) {
          toast.error("File is no longer available to send");
          return;
        }
        sendToPeers([targetPeerId], { entries: [entry] });
      } catch {
        toast.error("Could not prepare file for sending");
      }
    },
    [resolveTimelineFileEntry, sendToPeers]
  );

  const sendToPeer = useCallback(
    (
      targetPeerId: number,
      options?: {
        entries?: SelectedFileEntry[];
        message?: string;
        clearStagedOnConnect?: boolean;
      }
    ) => {
      sendToPeers([targetPeerId], options);
    },
    [sendToPeers]
  );

  const sendInstantMessages = useCallback(
    (targetPeerIds: number[], text: string) => {
      const cleanText = text.trim();
      if (!cleanText) return;

      const validTargets = Array.from(new Set(targetPeerIds)).filter(
        (pid) =>
          Number.isInteger(pid) &&
          (myIdRef.current === null || pid !== myIdRef.current)
      );
      if (validTargets.length === 0) {
        toast.error("Select at least one online device");
        return;
      }

      const warmTargets: number[] = [];
      const coldTargets: number[] = [];

      validTargets.forEach((pid) => {
        const sess = sessionsRef.current.get(pid);
        if (
          sess &&
          (sess.phase === "active" || sess.phase === "standby") &&
          sess.peer.connected
        ) {
          warmTargets.push(pid);
        } else {
          coldTargets.push(pid);
        }
      });

      warmTargets.forEach((pid) => {
        const sess = sessionsRef.current.get(pid);
        if (sess) sess.lastUsedAt = Date.now();
        sendMessageToPeer(pid, cleanText);
        schedulePeerCloseCheck(pid);
      });

      if (coldTargets.length === 0) return;

      if (!socket.connected) {
        sendToPeers(coldTargets, { message: cleanText });
        return;
      }

      const msgId = generateId();
      const timestamp = Date.now();
      const targetNames = coldTargets.map(
        (pid) =>
          nearbyPeersRef.current.find((p) => p.id === pid)?.nickname ||
          nicknameFromId(pid)
      );
      let settled = false;

      const fallbackTimer = window.setTimeout(() => {
        if (settled) return;
        settled = true;
        sendToPeers(coldTargets, { message: cleanText });
      }, 1500);

      socket.emit(
        "chat/relay",
        {
          peerIds: coldTargets,
          id: msgId,
          text: cleanText,
          timestamp,
        },
        (res?: { ok?: boolean }) => {
          if (settled) return;
          settled = true;
          window.clearTimeout(fallbackTimer);

          if (!res?.ok) {
            sendToPeers(coldTargets, { message: cleanText });
            return;
          }

          setMessages((prev) => [
            ...prev,
            {
              id: msgId,
              text: cleanText,
              direction: "up",
              timestamp,
              peerName: targetNames.join(", "),
            },
          ]);
        }
      );
    },
    [schedulePeerCloseCheck, sendMessageToPeer, sendToPeers]
  );

  useEffect(() => {
    flushSessionDispatchRef.current = (peerId: number) => {
      const session = sessionsRef.current.get(peerId);
      if (!session || !session.peer.connected || !session.pendingDispatch) {
        return;
      }
      const dispatch = session.pendingDispatch;
      session.pendingDispatch = null;
      if (dispatch.entries.length > 0) sendFilesToPeer(peerId, dispatch.entries);
      if (dispatch.message) sendMessageToPeer(peerId, dispatch.message);
      schedulePeerCloseCheck(peerId);
    };
  }, [schedulePeerCloseCheck, sendFilesToPeer, sendMessageToPeer]);

  const headIncoming = incomingQueue[0];
  const incomingCallMeta: IncomingCallMeta | null = useMemo(
    () =>
      headIncoming
        ? {
            callerId: headIncoming.callerId,
            callerNickname: headIncoming.callerNickname,
            fileCount: headIncoming.fileCount,
            totalBytes: headIncoming.totalBytes,
          }
        : null,
    [headIncoming]
  );

  const value: WebRTCContextValue = {
    signalingState,
    peerID,
    peerNickname,
    peerActivities,
    myNickname,
    setMyNickname,
    incomingCallMeta,
    incomingQueueCount: incomingQueue.length,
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
    stagedFiles,
    addStagedFiles,
    removeStagedFile,
    clearStagedFiles,
    messages,
    isZipping,
    autoSave,
    setAutoSave,
    instantSend,
    setInstantSend,
    keepStagedAfterSend,
    setKeepStagedAfterSend,
    autoCopyMessages,
    setAutoCopyMessages,
    soundEnabled,
    setSoundEnabled,
    isDirectoryPickerSupported,
    canShareFiles,
    downloadDirName,
    pickDownloadDirectory,
    clearDownloadDirectory,
    sendToPeer,
    sendToPeers,
    sendInstantMessages,
    acceptIncomingCall,
    acceptAndTrustIncomingCall,
    rejectIncomingCall,
    cancelOutgoingCall,
    cancelPeerTransfer,
    disconnect,
    sendFiles,
    stageTimelineFile,
    sendTimelineFileToPeer,
    saveFile,
    saveFiles,
    shareFile,
    downloadFilesAsZip,
    pauseTransfer,
    resumeTransfer,
    stopSendingFile,
    stopReceivingFile,
    clearCompletedFiles,
    clearMessages,
    sendMessage,
  };

  return (
    <WebRTCContext.Provider value={value}>{children}</WebRTCContext.Provider>
  );
};
