import React, {
  createContext,
  FC,
  ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import Peer, { Instance as SimplePeerInstance, SignalData } from "simple-peer";
import toast from "react-hot-toast";
import {
  ICallData,
  ICallInitData,
  PeerMessage,
  SelectedFileEntry,
  SignalingState,
  TimelineFile,
} from "../interfaces/call";
import useEventSubscription from "../hooks/useEventSubscription";
import socket from "../RTCs/socket";
import { useWebSocket } from "./WebSocketProvider";
import { streamFileInChunks } from "../utils/readInChunks";
import { decodeFrame, encodeFrame } from "../utils/RTCDataTransport";
import generateId from "../utils/generateId";
import {
  downloadBlob,
  isPreviewableImage,
  sanitizeRelativePath,
} from "../utils/fileUtils";

type RTCTransportPacketHeader =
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
        bytesTransferred: number;
        progress: number;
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

interface WebRTCContextValue {
  signalingState: SignalingState;
  peerID?: number;
  incomingCallerId?: number;
  timelineFiles: TimelineFile[];
  messages: PeerMessage[];
  isZipping: boolean;
  call: (peerID: number) => void;
  acceptIncomingCall: () => void;
  rejectIncomingCall: () => void;
  cancelOutgoingCall: () => void;
  disconnect: () => void;
  sendFiles: (entries: SelectedFileEntry[]) => void;
  saveFile: (fileId: string) => void;
  downloadAllAsZip: () => Promise<void>;
  stopSendingFile: (fileId: string) => void;
  stopReceivingFile: (fileId: string) => void;
  clearCompletedFiles: () => void;
  sendMessage: (text: string) => void;
}

const MAX_CONCURRENT_SENDS = 3;
const MAX_BUFFERED_AMOUNT = 256 * 1024;
const MAX_PREVIEW_BYTES = 25 * 1024 * 1024;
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

export const WebRTCProvider: FC<{ children: ReactNode }> = ({ children }) => {
  const { id: myId, isSocketConnected } = useWebSocket();

  const [signalingState, setSignalingState] = useState<SignalingState>("idle");
  const [peerID, setPeerID] = useState<number | undefined>(undefined);
  const [incomingCall, setIncomingCall] = useState<ICallData | undefined>(
    undefined
  );
  const [timelineFiles, setTimelineFiles] = useState<TimelineFile[]>([]);
  const [messages, setMessages] = useState<PeerMessage[]>([]);
  const [isZipping, setIsZipping] = useState(false);

  const signalingStateRef = useRef<SignalingState>(signalingState);
  const myIdRef = useRef<number | null>(myId);
  const timelineFilesRef = useRef<TimelineFile[]>(timelineFiles);

  useEffect(() => {
    signalingStateRef.current = signalingState;
    myIdRef.current = myId;
    timelineFilesRef.current = timelineFiles;
  });

  const pendingPeerRef = useRef<SimplePeerInstance | null>(null);
  const activePeerRef = useRef<SimplePeerInstance | null>(null);
  const callTimeoutRef = useRef<number | null>(null);
  const localCloseRef = useRef(false);

  const workerRef = useRef<Worker | null>(null);
  const previewUrlsRef = useRef<Map<string, string>>(new Map());
  const cancelledIncomingIdsRef = useRef<Set<string>>(new Set());
  const transferMetricsRef = useRef<Map<string, TransferMetrics>>(new Map());

  const sendAbortControllersRef = useRef<Map<string, AbortController>>(
    new Map()
  );
  const sendQueueRef = useRef<Array<() => Promise<void>>>([]);
  const activeSendCountRef = useRef(0);

  const zipResolversRef = useRef<
    Map<string, (items: Array<{ fileId: string; blob: Blob }>) => void>
  >(new Map());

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

  const abortAllSends = useCallback(() => {
    sendQueueRef.current = [];
    sendAbortControllersRef.current.forEach((controller) => controller.abort());
    sendAbortControllersRef.current.clear();
    activeSendCountRef.current = 0;
  }, []);

  const resetSession = useCallback(
    (nextState: SignalingState = "idle") => {
      clearCallTimeout();
      abortAllSends();
      revokeAllPreviews();
      cancelledIncomingIdsRef.current.clear();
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
      setTimelineFiles([]);
      setMessages([]);
      setSignalingState(nextState);
    },
    [abortAllSends, clearCallTimeout, revokeAllPreviews]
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
        if (cancelledIncomingIdsRef.current.has(fileId)) return;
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

  // Cleanup previews on unmount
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
      resetSession("idle");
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
        const deltaBytes = Math.max(0, bytesTransferred - metrics.lastSampleBytes);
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

  const handleIncomingFrame = useCallback(
    (rawChunk: unknown) => {
      const decoded = decodeFrame<RTCTransportPacketHeader>(rawChunk);
      if (!decoded) return;

      const { header, binary } = decoded;

      if (header.type === "fileTransport/fileInit") {
        const { id, name, relativePath, mimeType, size } = header.payload;
        const cleanPath = sanitizeRelativePath(relativePath, name);
        const safeName = cleanPath.split("/").pop() || name || "file";

        cancelledIncomingIdsRef.current.delete(id);
        workerRef.current?.postMessage({
          type: "initFile",
          payload: { fileId: id, mimeType, name: safeName },
        });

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
        };

        setTimelineFiles((prev) => [newItem, ...prev]);
      } else if (header.type === "fileTransport/fileChunk") {
        const { id, bytesTransferred, progress } = header.payload;
        if (cancelledIncomingIdsRef.current.has(id)) return;

        if (binary && binary.byteLength > 0) {
          workerRef.current?.postMessage(
            {
              type: "fileChunk",
              payload: { fileId: id, chunk: binary },
            },
            [binary.buffer]
          );
        }

        const existing = timelineFilesRef.current.find((f) => f.id === id);
        const totalSize = existing?.size ?? bytesTransferred;
        const isDone = progress >= 100;
        const { speedBps, etaSeconds, shouldEmit } = computeTransferMetrics(
          id,
          bytesTransferred,
          totalSize,
          isDone
        );

        if (shouldEmit) {
          setTimelineFiles((prev) =>
            prev.map((file) => {
              if (file.id !== id || file.status === "cancelled") return file;
              return {
                ...file,
                bytesTransferred,
                progress: isDone ? 100 : progress,
                speedBps,
                etaSeconds,
                status: isDone ? "completed" : "transferring",
              };
            })
          );
        }

        if (isDone) {
          transferMetricsRef.current.delete(id);
          if (
            existing &&
            existing.size <= MAX_PREVIEW_BYTES &&
            isPreviewableImage(existing.mimeType, existing.name)
          ) {
            workerRef.current?.postMessage({
              type: "getPreview",
              payload: { fileId: id },
            });
          }
        }
      } else if (header.type === "fileTransport/sendingCancelled") {
        const { fileId } = header.payload;
        cancelledIncomingIdsRef.current.add(fileId);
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
        const controller = sendAbortControllersRef.current.get(fileId);
        if (controller) {
          controller.abort();
          sendAbortControllersRef.current.delete(fileId);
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
      }
    },
    [computeTransferMetrics]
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
        setSignalingState("connected");
        toast.success(`Connected to #${targetPeerId}`);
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
    [clearCallTimeout, handleIncomingFrame, resetSession]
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
  });

  useEventSubscription<[signal: SignalData]>("callAnswered", (signal) => {
    const pendingCaller = pendingPeerRef.current;
    if (pendingCaller && signalingStateRef.current === "connecting") {
      pendingCaller.signal(signal);
    }
  });

  const call = useCallback(
    (targetPeerId: number) => {
      if (!Number.isInteger(targetPeerId) || targetPeerId < 100000 || targetPeerId > 999999) {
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
        if (
          file.size <= MAX_PREVIEW_BYTES &&
          isPreviewableImage(mimeType, file.name)
        ) {
          previewUrl = URL.createObjectURL(file);
          previewUrlsRef.current.set(fileId, previewUrl);
        }

        const controller = new AbortController();
        sendAbortControllersRef.current.set(fileId, controller);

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
          previewUrl,
        });

        sendQueueRef.current.push(async () => {
          if (controller.signal.aborted) return;

          try {
            const finished = await streamFileInChunks(file, {
              signal: controller.signal,
              waitForDrain: () => waitForDrain(controller.signal),
              onChunk(chunk, { bytesSent, progress }) {
                if (controller.signal.aborted) return;

                const ok = sendPacket(
                  {
                    type: "fileTransport/fileChunk",
                    payload: {
                      id: fileId,
                      bytesTransferred: bytesSent,
                      progress,
                    },
                  },
                  chunk
                );

                if (!ok) {
                  controller.abort();
                  return;
                }

                const isDone = progress >= 100;
                const { speedBps, etaSeconds, shouldEmit } =
                  computeTransferMetrics(fileId, bytesSent, file.size, isDone);

                if (shouldEmit) {
                  setTimelineFiles((prev) =>
                    prev.map((item) => {
                      if (item.id !== fileId || item.status === "cancelled") {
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

            if (!finished && !controller.signal.aborted) {
              setTimelineFiles((prev) =>
                prev.map((item) =>
                  item.id === fileId
                    ? { ...item, status: "error", speedBps: 0, etaSeconds: null }
                    : item
                )
              );
            }
          } catch {
            if (!controller.signal.aborted) {
              setTimelineFiles((prev) =>
                prev.map((item) =>
                  item.id === fileId
                    ? { ...item, status: "error", speedBps: 0, etaSeconds: null }
                    : item
                )
              );
            }
          } finally {
            sendAbortControllersRef.current.delete(fileId);
            transferMetricsRef.current.delete(fileId);
          }
        });
      });

      setTimelineFiles((prev) => [...newItems.reverse(), ...prev]);
      pumpSendQueue();
    },
    [computeTransferMetrics, pumpSendQueue, sendPacket, waitForDrain]
  );

  const saveFile = useCallback((fileId: string) => {
    const target = timelineFilesRef.current.find((f) => f.id === fileId);
    if (!target || target.direction !== "down" || target.status !== "completed") {
      return;
    }
    workerRef.current?.postMessage({ type: "saveFile", payload: { fileId } });
  }, []);

  const downloadAllAsZip = useCallback(async () => {
    const validFiles = timelineFilesRef.current.filter(
      (f) => f.direction === "down" && f.status === "completed"
    );

    if (validFiles.length === 0) {
      toast.error("No completed received files to archive");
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
      const controller = sendAbortControllersRef.current.get(fileId);
      if (controller) {
        controller.abort();
        sendAbortControllersRef.current.delete(fileId);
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
      cancelledIncomingIdsRef.current.add(fileId);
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
        if (file.status === "transferring") {
          remaining.push(file);
        } else {
          const preview = previewUrlsRef.current.get(file.id);
          if (preview) {
            URL.revokeObjectURL(preview);
            previewUrlsRef.current.delete(file.id);
          }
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
    incomingCallerId: incomingCall?.callerId,
    timelineFiles,
    messages,
    isZipping,
    call,
    acceptIncomingCall,
    rejectIncomingCall,
    cancelOutgoingCall,
    disconnect,
    sendFiles,
    saveFile,
    downloadAllAsZip,
    stopSendingFile,
    stopReceivingFile,
    clearCompletedFiles,
    sendMessage,
  };

  return (
    <WebRTCContext.Provider value={value}>{children}</WebRTCContext.Provider>
  );
};
