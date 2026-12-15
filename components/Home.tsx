import React, { FC, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/router";
import {
  Archive,
  Bell,
  BellOff,
  FileX,
  Folder,
  FolderCheck,
  FolderInput,
  Link2,
  Loader2,
  PhoneOff,
  Trash2,
  UploadCloud,
  X,
} from "lucide-react";
import toast from "react-hot-toast";
import { SelectedFileEntry, TimelineFile } from "../interfaces/call";
import { useWebSocket } from "../providers/WebSocketProvider";
import { useWebRTC } from "../providers/WebRTCProvider";
import {
  extractFilesFromDataTransfer,
  normalizeClipboardFiles,
  normalizeSelectedFiles,
} from "../utils/fileUtils";
import { requestNotificationPermission } from "../utils/alerts";
import ConnectingScreen from "./ConnectingScreen";
import ConnectScreen from "./ConnectScreen";
import FileInput from "./FileInput";
import MediaPreviewModal from "./MediaPreviewModal";
import PeerMessagesPanel from "./PeerMessagesPanel";
import SendFilesModal from "./SendFilesModal";
import TimelineFilesListItem from "./TimelineFilesListItem";

const DEFAULT_TITLE = "FilesFi - Share files with ease";

const Home: FC = () => {
  const router = useRouter();
  const { id, isSocketConnected } = useWebSocket();
  const {
    signalingState,
    peerID,
    peerNickname,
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
  } = useWebRTC();

  const [pendingEntries, setPendingEntries] = useState<SelectedFileEntry[]>([]);
  const [isSendingModalOpen, setIsSendingModalOpen] = useState(false);
  const [previewFile, setPreviewFile] = useState<TimelineFile | null>(null);
  const [isWindowDragging, setIsWindowDragging] = useState(false);
  const [sharedQueue, setSharedQueue] = useState<SelectedFileEntry[]>([]);
  const dragDepthRef = useRef(0);
  const sharedCheckedRef = useRef(false);

  // Consume files/text shared from OS via PWA Share Target (/?shared=1)
  useEffect(() => {
    if (!router.isReady || sharedCheckedRef.current) return;
    if (router.query.shared !== "1") return;
    sharedCheckedRef.current = true;

    void router.replace("/", undefined, { shallow: true });

    if (typeof window === "undefined" || !("caches" in window)) return;

    void (async () => {
      try {
        const cache = await caches.open("filesfi-share-target");
        const keys = await cache.keys();
        const loadedFiles: File[] = [];
        let sharedText = "";

        for (const req of keys) {
          const res = await cache.match(req);
          if (!res) continue;
          if (req.url.endsWith("/meta.json")) {
            const meta = (await res.json()) as {
              title?: string;
              text?: string;
              url?: string;
            };
            sharedText = [meta.title, meta.text, meta.url]
              .filter(Boolean)
              .join("\n");
          } else {
            const blob = await res.blob();
            const rawName = decodeURIComponent(
              req.url.split("/").pop() || "shared-file"
            );
            loadedFiles.push(
              new File([blob], rawName, {
                type: blob.type || "application/octet-stream",
              })
            );
          }
          await cache.delete(req);
        }

        if (loadedFiles.length > 0) {
          setSharedQueue(normalizeSelectedFiles(loadedFiles));
          toast.success(
            `Ready to send ${loadedFiles.length} shared file(s) once connected`
          );
        } else if (sharedText) {
          toast("Shared text copied — connect to send it");
        }
      } catch {
        // Ignore share-target read errors
      }
    })();
  }, [router]);

  // Open Send modal automatically when connected with PWA-shared files
  useEffect(() => {
    if (signalingState !== "connected" || sharedQueue.length === 0) return;
    const timer = window.setTimeout(() => {
      setPendingEntries(sharedQueue);
      setIsSendingModalOpen(true);
      setSharedQueue([]);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [signalingState, sharedQueue]);

  // Tab title alerts when incoming call or background activity occurs
  useEffect(() => {
    if (signalingState === "incoming") {
      document.title = "(1) Incoming connection — FilesFi";
      return;
    }

    const updateTitle = () => {
      if (!document.hidden) {
        document.title = DEFAULT_TITLE;
      }
    };

    if (document.hidden && (timelineFiles.length > 0 || messages.length > 0)) {
      document.title = "New activity — FilesFi";
    } else {
      document.title = DEFAULT_TITLE;
    }

    document.addEventListener("visibilitychange", updateTitle);
    window.addEventListener("focus", updateTitle);
    return () => {
      document.removeEventListener("visibilitychange", updateTitle);
      window.removeEventListener("focus", updateTitle);
      document.title = DEFAULT_TITLE;
    };
  }, [signalingState, timelineFiles.length, messages.length]);

  // Global drag-and-drop and Ctrl+V / Cmd+V screenshot/file paste when connected
  useEffect(() => {
    if (signalingState !== "connected") {
      dragDepthRef.current = 0;
      return;
    }

    const handleDragEnter = (e: DragEvent) => {
      if (!e.dataTransfer?.types?.includes("Files")) return;
      e.preventDefault();
      dragDepthRef.current += 1;
      setIsWindowDragging(true);
    };

    const handleDragOver = (e: DragEvent) => {
      if (!e.dataTransfer?.types?.includes("Files")) return;
      e.preventDefault();
    };

    const handleDragLeave = (e: DragEvent) => {
      if (!e.dataTransfer?.types?.includes("Files")) return;
      e.preventDefault();
      dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
      if (dragDepthRef.current === 0) setIsWindowDragging(false);
    };

    const handleDropCapture = () => {
      dragDepthRef.current = 0;
      setIsWindowDragging(false);
    };

    const handleDropBubble = async (e: DragEvent) => {
      if (e.defaultPrevented || !e.dataTransfer) return;
      e.preventDefault();
      const entries = await extractFilesFromDataTransfer(e.dataTransfer);
      if (entries.length > 0) {
        setPendingEntries(entries);
        setIsSendingModalOpen(true);
      }
    };

    const handlePaste = (e: ClipboardEvent) => {
      const entries = normalizeClipboardFiles(e.clipboardData);
      if (entries.length > 0) {
        e.preventDefault();
        setPendingEntries(entries);
        setIsSendingModalOpen(true);
      }
    };

    window.addEventListener("dragenter", handleDragEnter);
    window.addEventListener("dragover", handleDragOver);
    window.addEventListener("dragleave", handleDragLeave);
    window.addEventListener("drop", handleDropCapture, true);
    window.addEventListener("drop", handleDropBubble);
    window.addEventListener("paste", handlePaste);

    return () => {
      dragDepthRef.current = 0;
      window.removeEventListener("dragenter", handleDragEnter);
      window.removeEventListener("dragover", handleDragOver);
      window.removeEventListener("dragleave", handleDragLeave);
      window.removeEventListener("drop", handleDropCapture, true);
      window.removeEventListener("drop", handleDropBubble);
      window.removeEventListener("paste", handlePaste);
    };
  }, [signalingState]);

  const downloadableCount = useMemo(
    () =>
      timelineFiles.filter(
        (f) =>
          f.direction === "down" &&
          f.status === "completed" &&
          !f.savedToDisk
      ).length,
    [timelineFiles]
  );

  const hasActiveTransfers = timelineFiles.some(
    (f) => f.status === "transferring" || f.status === "paused"
  );
  const hasFinishedItems = timelineFiles.some(
    (f) => f.status !== "transferring" && f.status !== "paused"
  );

  function handleSelectEntries(entries: SelectedFileEntry[]) {
    if (!entries.length) return;
    setPendingEntries(entries);
    setIsSendingModalOpen(true);
  }

  function handleRemovePendingEntry(entryId: string) {
    setPendingEntries((prev) => {
      const next = prev.filter((item) => item.id !== entryId);
      if (next.length === 0) setIsSendingModalOpen(false);
      return next;
    });
  }

  function handleConfirmSend() {
    if (pendingEntries.length > 0) sendFiles(pendingEntries);
    setIsSendingModalOpen(false);
    setPendingEntries([]);
  }

  function handleDisconnectClick() {
    if (hasActiveTransfers) {
      if (!window.confirm("Transfers are in progress. Disconnect anyway?")) {
        return;
      }
    }
    disconnect();
  }

  async function handleToggleAlerts() {
    const next = !soundEnabled;
    setSoundEnabled(next);
    if (next) {
      await requestNotificationPermission();
      toast.success("Sound & alerts enabled");
    } else {
      toast("Sound muted");
    }
  }

  if (!isSocketConnected) return <ConnectingScreen />;
  if (signalingState !== "connected") return <ConnectScreen />;

  return (
    <div className="px-3 py-5 md:py-14 md:px-36 flex-grow flex flex-col">
      {signalingState === "connected" && isWindowDragging && (
        <div className="fixed inset-0 z-40 pointer-events-none flex items-center justify-center bg-black/40 border-4 border-dashed border-blue-800 m-3 rounded-lg">
          <div className="rounded-lg bg-gray-900 text-white px-6 py-4 shadow-xl flex items-center gap-3">
            <UploadCloud className="w-5 h-5" />
            <span className="text-sm font-medium">
              Drop files or folders to send to {peerNickname || peerID}
            </span>
          </div>
        </div>
      )}

      <SendFilesModal
        isOpen={isSendingModalOpen}
        entries={pendingEntries}
        peerID={peerID}
        onRemoveEntry={handleRemovePendingEntry}
        onClose={() => {
          setIsSendingModalOpen(false);
          setPendingEntries([]);
        }}
        onConfirmSend={handleConfirmSend}
      />

      <MediaPreviewModal
        file={previewFile}
        onClose={() => setPreviewFile(null)}
        onSave={saveFile}
      />

      {/* Top Connection Row & Scenic Dropzone */}
      <div className="flex flex-col w-full md:flex-row">
        <div className="flex flex-col items-center md:items-start">
          <div className="flex items-center justify-between w-full mb-3 md:mb-0">
            <div className="flex items-center">
              <Link2 className="w-6 h-6 mr-2" />
              <p className="font-light">Connected</p>
            </div>
            <div className="flex items-center gap-1.5 md:ml-3">
              <button
                type="button"
                onClick={handleToggleAlerts}
                title={soundEnabled ? "Mute alerts" : "Enable sound & alerts"}
                aria-label={soundEnabled ? "Mute alerts" : "Enable sound & alerts"}
                className="rounded-md border border-gray-400 bg-white hover:bg-gray-100 p-1 text-gray-800 transition"
              >
                {soundEnabled ? (
                  <Bell className="w-3.5 h-3.5" />
                ) : (
                  <BellOff className="w-3.5 h-3.5 text-gray-500" />
                )}
              </button>
              <button
                type="button"
                onClick={handleDisconnectClick}
                title="Disconnect"
                className="inline-flex items-center gap-1 rounded-md border border-gray-400 bg-white hover:bg-gray-100 px-2.5 py-1 text-xs text-gray-800 transition"
              >
                <PhoneOff className="w-3.5 h-3.5" />
                Disconnect
              </button>
            </div>
          </div>

          <div className="flex items-center text-2xl font-light md:mt-4">
            <p className="bg-gray-900 text-white flex flex-col rounded-md p-3 pr-6 py-2 md:mr-3">
              <span className="text-xs">Your ID</span>
              <span>{id}</span>
            </p>
            <Link2 className="w-6 h-6 mx-4 md:hidden" />
            <p className="bg-gray-900 text-white flex flex-col items-end rounded-md p-3 pl-6 py-2">
              <span className="text-xs truncate max-w-[140px]">
                {peerNickname ? `${peerNickname}` : "Peer ID"}
              </span>
              <span>{peerID}</span>
            </p>
          </div>
        </div>

        <FileInput onSelect={handleSelectEntries} />
      </div>

      {/* Files List Card */}
      <div className="mt-3 md:mt-5 bg-gray-100 border border-gray-300 rounded-lg flex-1 flex flex-col">
        <div className="mb-2 font-light flex justify-center items-end border-b border-gray-300">
          <div className="flex flex-wrap items-center w-full justify-between gap-2 px-4 py-2 text-lg rounded-t-lg bg-gray-800 text-white">
            <div className="flex items-center">
              <Folder className="mr-2 w-4 h-4 text-white" />
              <span>Files</span>
            </div>

            <div className="flex flex-wrap items-center gap-3 text-xs">
              <label className="inline-flex items-center gap-1.5 cursor-pointer select-none text-gray-200 hover:text-white">
                <input
                  type="checkbox"
                  checked={autoSave}
                  onChange={(e) => setAutoSave(e.target.checked)}
                  className="rounded accent-blue-600 cursor-pointer"
                />
                <span>Auto-save</span>
              </label>

              {isDirectoryPickerSupported &&
                (downloadDirName ? (
                  <span className="inline-flex items-center gap-1 rounded bg-gray-700 px-2 py-0.5 text-gray-100">
                    <FolderCheck className="w-3.5 h-3.5 text-emerald-400" />
                    <span className="max-w-[100px] truncate">
                      {downloadDirName}
                    </span>
                    <button
                      type="button"
                      onClick={clearDownloadDirectory}
                      aria-label="Stop saving directly to folder"
                      className="hover:text-white"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={pickDownloadDirectory}
                    title="Stream large incoming files straight to a folder on disk"
                    className="inline-flex items-center gap-1 text-gray-200 hover:text-white transition"
                  >
                    <FolderInput className="w-3.5 h-3.5" />
                    <span>Save folder</span>
                  </button>
                ))}

              {downloadableCount > 0 && (
                <button
                  type="button"
                  disabled={isZipping}
                  onClick={downloadAllAsZip}
                  className="text-sm flex items-center hover:text-gray-200 disabled:opacity-60 transition"
                >
                  {isZipping ? (
                    <Loader2 className="mr-1.5 w-4 h-4 animate-spin" />
                  ) : (
                    <Archive className="mr-1.5 w-4 h-4" />
                  )}
                  <span>Download ZIP ({downloadableCount})</span>
                </button>
              )}

              {hasFinishedItems && (
                <button
                  type="button"
                  onClick={clearCompletedFiles}
                  className="text-xs flex items-center text-gray-300 hover:text-white transition"
                >
                  <Trash2 className="mr-1 w-3.5 h-3.5" />
                  <span>Clear</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {timelineFiles.length === 0 ? (
          <div className="flex flex-col items-center justify-center my-16 text-gray-600">
            <FileX className="w-7 h-7" />
            <span className="mt-2 text-sm">Empty</span>
            <span className="mt-1 text-xs text-gray-500">
              Drop files, select a folder, or press Ctrl+V to paste
            </span>
          </div>
        ) : (
          <div className="px-2">
            {timelineFiles.map((file) => (
              <TimelineFilesListItem
                key={file.id}
                file={file}
                onPause={pauseTransfer}
                onResume={resumeTransfer}
                onSave={saveFile}
                onStopReceiving={stopReceivingFile}
                onStopSending={stopSendingFile}
                onPreview={setPreviewFile}
              />
            ))}
          </div>
        )}
      </div>

      {/* P2P Message / Link Bar */}
      <PeerMessagesPanel messages={messages} onSendMessage={sendMessage} />
    </div>
  );
};

export default Home;
