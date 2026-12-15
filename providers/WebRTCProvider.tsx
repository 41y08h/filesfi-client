import React, {
  createContext,
  FC,
  ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import Peer, { Instance as SimplePeerInstance, SignalData } from "simple-peer";
import toast from "react-hot-toast";
import {
  ICallData,
  ICallInitData,
  LastPeerInfo,
  PeerMessage,
  SelectedFileEntry,
  SignalingState,
  TimelineFile,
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

interface WebRTCContextValue {
  signalingState: SignalingState;
  peerID?: number;
  peerNickname: string;
  myNickname: string;
  setMyNickname: (name: string) => void;
  incomingCallerId?: number;
  lastPeer: LastPeerInfo | null;
  clearLastPeer: () => void;
  timelineFiles: TimelineFile[];
  messages: PeerMessage[];
  isZipping: boolean;
  autoSave: boolean;
  setAutoSave: (enabled: boolean) => void;
  soundEnabled: boolean;
  setSoundEnabled: (enabled: boolean) => void;
  isDirectoryPickerSupported: boolean;
  downloadDirName: string | null;
  pickDownloadDirectory: () => Promise<void>;
  clearDownloadDirectory: () => void;
  call: (peerID: number) => void;
  acceptIncomingCall: () => void;
  rejectIncomingCall: () => void;
  cancelOutgoingCall: () => void;
  disconnect: () => void;
  sendFiles: (entries: SelectedFileEntry[]) => void;
  saveFile: (fileId: string) => void;
  downloadAllAsZip: () => Promise<void>;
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

const WebRTCContext = createContext<WebRTCContextValue | undefined>(undefined);

export function useWebRTC(): WebRTCContextValue {
  const ctx = useContext(WebRTCContext);
  if (!ctx) throw new Error("Expected the WebRTCContext to be initialized");
  return ctx;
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
  const { id: myId, isSocketConnected } = useWebSocket();

  const [myNickname, setMyNicknameRaw] = useLocalStorageString(
    "filesfi-nickname",
    ""
  );
  const [autoSave, setAutoSave] = useLocalStorageBoolean(
    "filesfi-auto-save",
    false
  );
  const [soundEnabled, setSoundEnabled] = useLocalStorageBoolean(
    "filesfi-sound",
    true
  );

  const isDirectoryPickerSupported = useSyncExternalStore(
    subscribeNoop,
    () => typeof window !== "undefined" && "showDirectoryPicker" in window,
    () => false
  );

  const [signalingState, setSignalingState] = useState<SignalingState>("idle");
  const [peerID, setPeerID] = useState<number | undefined>(undefined);
  const [peerNickname, setPeerNickname] = useState("");
  const [incomingCall, setIncomingCall] = useState<ICallData | undefined>(
    undefined
  );
  const [lastPeer, setLastPeer] = useState<LastPeerInfo | null>(null);
  const [timelineFiles, setTimelineFiles] = useState<TimelineFile[]>([]);
  const [messages, setMessages] = useState<PeerMessage[]>([]);
  const [isZipping, setIsZipping] = useState(false);
  const [downloadDirName, setDownloadDirName] = useState<string | null>(null);

  const signalingStateRef = useRef<SignalingState>(signalingState);
  const myIdRef = useRef<number | null>(myId);
  const myNicknameRef = useRef<string>(myNickname);
  const autoSaveRef = useRef<boolean>(autoSave);
  const soundEnabledRef = useRef<boolean>(soundEnabled);
  const timelineFilesRef = useRef<TimelineFile[]>(timelineFiles);
  const peerNicknameRef = useRef<string>(peerNickname);

  useEffect(() => {
    signalingStateRef.current = signalingState;
    myIdRef.current = myId;
    myNicknameRef.current = myNickname;
    autoSaveRef.current = autoSave;
    soundEnabledRef.current = soundEnabled;
    timelineFilesRef.current = timelineFiles;
    peerNicknameRef.current = peerNickname;
  });

  const pendingPeerRef = useRef<SimplePeerInstance | null>(null);
  const activePeerRef = useRef<SimplePeerInstance | null>(null);
  const callTimeoutRef = useRef<number | null>(null);
  const localCloseRef = useRef(false);

  const workerRef = useRef<Worker | null>(null);
  const downloadDirHandleRef = useRef<FileSystemDirectoryHandle | null>(null);
  const previewUrlsRef = useRef<Map<string, string>>(new Map());
  const transferMetricsRef = useRef<Map<string, TransferMetrics>>(new Map());

  const sendEntriesRef = useRef<Map<string, SendEntry>>(new Map());
  const receiveEntriesRef = useRef<Map<string, ReceiveEntry>>(new Map());
  const sendQueueRef = useRef<Array<() => Promise<void>>>([]);
  const activeSendCountRef = useRef(0);

  const zipResolversRef = useRef<
    Map<string, (items: Array<{ fileId: string; blob: Blob }>) => void>
  >(new Map());

  const notifySound = useCallback(
    (kind: "incoming" | "connected" | "received" | "message") => {
      if (soundEnabledRef.current) {
        playChime(kind);
      }
    },
    []
  );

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

  const abortAllTransfers = useCallback(() => {
    sendQueueRef.current = [];
    sendEntriesRef.current.forEach((entry) => {
      entry.cancelled = true;
      entry.controller.abort();
    });
    sendEntriesRef.current.clear();
    activeSendCountRef.current = 0;

    receiveEntriesRef.current.forEach((entry) => {
      entry.cancelled = true;
      if (entry.diskPipeline) {
        void entry.diskPipeline.abort();
      }
    });
    receiveEntriesRef.current.clear();
  }, []);

  const resetSession = useCallback(
    (nextState: SignalingState = "idle") => {
      clearCallTimeout();
      abortAllTransfers();
      revokeAllPreviews();
      transferMetricsRef.current.clear();
      workerRef.current?.postMessage({ type: "clearAll" });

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
      setTimelineFiles([]);
      setMessages([]);
      setSignalingState(nextState);
    },
    [abortAllTransfers, clearCallTimeout, revokeAllPreviews]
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
    if (
      typeof window === "undefined" ||
      !("showDirectoryPicker" in window)
    ) {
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
          } else if (!finished && !signal.aborted && !entry.cancelled && !entry.paused) {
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

      if (header.type === "peer/hello") {
        const nick = (header.payload.nickname || "").trim();
        setPeerNickname(nick);
        setLastPeer((prev) => (prev ? { ...prev, nickname: nick } : prev));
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

        // Ignore duplicate/out-of-order chunks on resume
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

              if (
                result.savedToDisk &&
                result.fileHandle &&
                getPreviewKind(rec.mimeType, rec.name, rec.size)
              ) {
                const diskFile = await result.fileHandle.getFile();
                const url = URL.createObjectURL(diskFile);
                previewUrlsRef.current.set(id, url);
                setTimelineFiles((prev) =>
                  prev.map((f) =>
                    f.id === id ? { ...f, previewUrl: url } : f
                  )
                );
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
      }
    },
    [computeTransferMetrics, enqueueSendFromOffset, notifySound, sendPacket]
  );

  const attachPeerHandlers = useCallback(
    (peer: SimplePeerInstance, targetPeerId: number, isInitiator: boolean) => {
      localCloseRef.current = false;

      peer.on("signal", (signal: SignalData) => {
        if (isInitiator) {
          const payload: ICallInitData = { peerId: targetPeerId, signal };
          socket.emit("callPeer", payload);
        } else {
          const payload: ICallData = { callerId: targetPeerId, signal };
          socket.emit("answerCall", payload);
        }
      });

      peer.on("connect", () => {
        clearCallTimeout();
        pendingPeerRef.current = null;
        activePeerRef.current = peer;
        setIncomingCall(undefined);
        setPeerID(targetPeerId);
        setLastPeer({ id: targetPeerId });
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
      });

      peer.on("data", handleIncomingFrame);

      peer.on("error", (err: Error & { code?: string }) => {
        if (localCloseRef.current) return;
        const wasConnected = activePeerRef.current === peer;
        resetSession("idle");
        toast.error(
          wasConnected
            ? "Peer connection lost"
            : err?.message || "Failed to establish peer connection"
        );
      });

      peer.on("close", () => {
        if (localCloseRef.current) {
          localCloseRef.current = false;
          return;
        }
        const wasConnected = activePeerRef.current === peer;
        resetSession("idle");
        if (wasConnected) {
          toast("Peer disconnected", { icon: "🔌" });
        }
      });
    },
    [clearCallTimeout, handleIncomingFrame, notifySound, resetSession]
  );

  // Signaling socket events
  useEventSubscription<[error: { type?: string }]>(
    "exception/callPeer",
    (error) => {
      if (error?.type === "deviceBusy") {
        toast.error("Peer is busy or declined the request");
      } else if (error?.type === "callingSelf") {
        toast.error("You cannot connect to your own ID");
      } else if (error?.type === "deviceNotFound") {
        toast.error("Device ID not found or offline");
      } else {
        toast.error("Connection request failed");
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

  const call = useCallback(
    (targetPeerId: number) => {
      if (
        !Number.isInteger(targetPeerId) ||
        targetPeerId < 100000 ||
        targetPeerId > 999999
      ) {
        toast.error("Enter a valid 6-digit Peer ID");
        return;
      }

      if (myIdRef.current !== null && targetPeerId === myIdRef.current) {
        toast.error("You cannot connect to your own ID");
        return;
      }

      if (signalingStateRef.current !== "idle") {
        toast.error("A connection is already active or pending");
        return;
      }

      resetSession("connecting");
      setPeerID(targetPeerId);

      const caller = new Peer({ initiator: true, trickle: false });
      pendingPeerRef.current = caller;
      attachPeerHandlers(caller, targetPeerId, true);

      callTimeoutRef.current = window.setTimeout(() => {
        if (signalingStateRef.current === "connecting") {
          resetSession("idle");
          toast.error(`No response from #${targetPeerId}`);
        }
      }, CALL_TIMEOUT_MS);
    },
    [attachPeerHandlers, resetSession]
  );

  const acceptIncomingCall = useCallback(() => {
    if (!incomingCall || signalingStateRef.current !== "incoming") return;

    const callData = incomingCall;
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
  }, [attachPeerHandlers, incomingCall, resetSession]);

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
    resetSession("idle");
    toast("Connection request cancelled");
  }, [resetSession]);

  const disconnect = useCallback(() => {
    resetSession("idle");
    toast.success("Disconnected");
  }, [resetSession]);

  const clearLastPeer = useCallback(() => {
    setLastPeer(null);
  }, []);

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

  const downloadAllAsZip = useCallback(async () => {
    const validFiles = timelineFilesRef.current.filter(
      (f) =>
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
    timelineFiles,
    messages,
    isZipping,
    autoSave,
    setAutoSave,
    soundEnabled,
    setSoundEnabled,
    isDirectoryPickerSupported,
    downloadDirName,
    pickDownloadDirectory,
    clearDownloadDirectory,
    call,
    acceptIncomingCall,
    rejectIncomingCall,
    cancelOutgoingCall,
    disconnect,
    sendFiles,
    saveFile,
    downloadAllAsZip,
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
