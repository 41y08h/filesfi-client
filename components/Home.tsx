import React, {
  FC,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useRouter } from "next/router";
import {
  Archive,
  Bell,
  BellOff,
  CheckSquare,
  Download,
  FileX,
  Folder,
  FolderCheck,
  FolderInput,
  Link2,
  Loader2,
  PhoneOff,
  Search,
  Shield,
  ShieldCheck,
  Square,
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
import CaptureModal from "./CaptureModal";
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
    connectionStats,
    isPeerTrusted,
    trustPeer,
    untrustPeer,
    timelineFiles,
    queuedFiles,
    addQueuedFiles,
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
  } = useWebRTC();

  const [pendingEntries, setPendingEntries] = useState<SelectedFileEntry[]>([]);
  const [isSendingModalOpen, setIsSendingModalOpen] = useState(false);
  const [isCaptureOpen, setIsCaptureOpen] = useState(false);
  const [previewFile, setPreviewFile] = useState<TimelineFile | null>(null);
  const [isWindowDragging, setIsWindowDragging] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const dragDepthRef = useRef(0);
  const sharedCheckedRef = useRef(false);
  const instantSendRef = useRef(instantSend);
  const signalingStateRef = useRef(signalingState);
  const persistentFileInputRef = useRef<HTMLInputElement | null>(null);
  const persistentFolderInputRef = useRef<HTMLInputElement | null>(null);
  const activePickerInputRef = useRef<HTMLInputElement | null>(null);
  const handledPickerListsRef = useRef<WeakSet<FileList>>(new WeakSet());

  useEffect(() => {
    instantSendRef.current = instantSend;
    signalingStateRef.current = signalingState;
  });

  const processPersistentInputFiles = useCallback(
    (fileList: FileList | null) => {
      if (!fileList || fileList.length === 0) return;
      if (handledPickerListsRef.current.has(fileList)) return;
      handledPickerListsRef.current.add(fileList);
      activePickerInputRef.current = null;

      const entries = normalizeSelectedFiles(fileList);
      if (signalingStateRef.current === "connected") {
        if (instantSendRef.current) {
          sendFiles(entries);
          toast.success(
            `Sending ${entries.length} ${entries.length === 1 ? "file" : "files"}...`
          );
        } else {
          setPendingEntries(entries);
          setIsSendingModalOpen(true);
        }
      } else {
        addQueuedFiles(entries);
        toast.success(
          `Selected ${entries.length} file(s) — sending once connected`
        );
      }
    },
    [addQueuedFiles, sendFiles]
  );

  // Android fallback for persistent gallery/folder pickers so returning after a long selection works even during reconnect
  useEffect(() => {
    let timerId: number | null = null;

    const checkPendingPicker = () => {
      if (document.hidden) return;
      const input = activePickerInputRef.current;
      if (!input) return;

      if (timerId !== null) window.clearTimeout(timerId);
      timerId = window.setTimeout(() => {
        if (
          activePickerInputRef.current === input &&
          input.files &&
          input.files.length > 0
        ) {
          processPersistentInputFiles(input.files);
        }
      }, 350);
    };

    window.addEventListener("focus", checkPendingPicker);
    document.addEventListener("visibilitychange", checkPendingPicker);

    return () => {
      if (timerId !== null) window.clearTimeout(timerId);
      window.removeEventListener("focus", checkPendingPicker);
      document.removeEventListener("visibilitychange", checkPendingPicker);
    };
  }, [processPersistentInputFiles]);

  const openPersistentPicker = useCallback((input: HTMLInputElement | null) => {
    if (!input) return;
    input.value = "";
    activePickerInputRef.current = input;
    input.click();
  }, []);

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
          addQueuedFiles(normalizeSelectedFiles(loadedFiles));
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
  }, [addQueuedFiles, router]);

  // Send or review queued files immediately upon connecting
  useEffect(() => {
    if (signalingState !== "connected" || queuedFiles.length === 0) return;
    const filesToProcess = queuedFiles;
    const timer = window.setTimeout(() => {
      clearQueuedFiles();
      if (instantSendRef.current) {
        sendFiles(filesToProcess);
        toast.success(`Sending ${filesToProcess.length} queued file(s)...`);
      } else {
        setPendingEntries(filesToProcess);
        setIsSendingModalOpen(true);
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [clearQueuedFiles, queuedFiles, sendFiles, signalingState]);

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

  // Global drag-and-drop and Ctrl+V / Cmd+V screenshot/file/long-text paste (works both pre-connect and connected)
  useEffect(() => {
    if (!isSocketConnected) {
      dragDepthRef.current = 0;
      return;
    }

    const handleIncomingEntries = (entries: SelectedFileEntry[]) => {
      if (entries.length === 0) return;
      if (signalingStateRef.current !== "connected") {
        addQueuedFiles(entries);
        toast.success(`Queued ${entries.length} file(s) — connect to send`);
        return;
      }
      if (instantSendRef.current) {
        sendFiles(entries);
        toast.success(
          `Sending ${entries.length} ${entries.length === 1 ? "file" : "files"}...`
        );
      } else {
        setPendingEntries(entries);
        setIsSendingModalOpen(true);
      }
    };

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
      handleIncomingEntries(entries);
    };

    const handlePaste = (e: ClipboardEvent) => {
      const entries = normalizeClipboardFiles(e.clipboardData);
      if (entries.length > 0) {
        e.preventDefault();
        handleIncomingEntries(entries);
        return;
      }

      // If pasting long text outside an input/textarea, offer to send as a .txt file
      const target = e.target as HTMLElement | null;
      const isEditingField =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable);
      if (isEditingField) return;

      const text = e.clipboardData?.getData("text/plain")?.trim() || "";
      if (text.length >= 200 || text.includes("\n")) {
        e.preventDefault();
        const stamp = new Date().toISOString().slice(11, 19).replace(/:/g, "");
        const txtFile = new File([text], `pasted-note-${stamp}.txt`, {
          type: "text/plain",
        });
        handleIncomingEntries(normalizeSelectedFiles([txtFile]));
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
  }, [addQueuedFiles, isSocketConnected, sendFiles]);

  const downloadableFiles = useMemo(
    () =>
      timelineFiles.filter(
        (f) =>
          f.direction === "down" &&
          f.status === "completed" &&
          !f.savedToDisk
      ),
    [timelineFiles]
  );

  const visibleFiles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return timelineFiles;
    return timelineFiles.filter(
      (f) =>
        f.name.toLowerCase().includes(q) ||
        f.relativePath.toLowerCase().includes(q)
    );
  }, [timelineFiles, searchQuery]);

  const activeSelectedIds = useMemo(() => {
    const valid = new Set(downloadableFiles.map((f) => f.id));
    return Array.from(selectedIds).filter((fid) => valid.has(fid));
  }, [downloadableFiles, selectedIds]);

  const hasActiveTransfers = timelineFiles.some(
    (f) => f.status === "transferring" || f.status === "paused"
  );
  const hasFinishedItems = timelineFiles.some(
    (f) => f.status !== "transferring" && f.status !== "paused"
  );

  function handleSelectEntries(entries: SelectedFileEntry[]) {
    if (!entries.length) return;
    if (signalingStateRef.current !== "connected") {
      addQueuedFiles(entries);
      toast.success(
        `Queued ${entries.length} ${entries.length === 1 ? "file" : "files"} — sending once connected`
      );
      return;
    }
    if (instantSend) {
      sendFiles(entries);
      toast.success(
        `Sending ${entries.length} ${entries.length === 1 ? "file" : "files"}...`
      );
      return;
    }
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

  function handleSendTextAsFile(text: string) {
    const stamp = new Date().toISOString().slice(11, 19).replace(/:/g, "");
    const txtFile = new File([text], `note-${stamp}.txt`, {
      type: "text/plain",
    });
    handleSelectEntries(normalizeSelectedFiles([txtFile]));
  }

  function handleToggleSelect(fileId: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(fileId)) next.delete(fileId);
      else next.add(fileId);
      return next;
    });
  }

  function handleToggleSelectAll() {
    if (activeSelectedIds.length === downloadableFiles.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(downloadableFiles.map((f) => f.id)));
    }
  }

  const handlePickFiles = useCallback(
    () => openPersistentPicker(persistentFileInputRef.current),
    [openPersistentPicker]
  );
  const handlePickFolder = useCallback(
    () => openPersistentPicker(persistentFolderInputRef.current),
    [openPersistentPicker]
  );

  const persistentPickers = (
    <>
      <input
        ref={persistentFileInputRef}
        type="file"
        multiple
        className="sr-only"
        onChange={(e) => processPersistentInputFiles(e.target.files)}
      />
      <input
        ref={persistentFolderInputRef}
        type="file"
        multiple
        {...({ webkitdirectory: "", directory: "" } as Record<string, string>)}
        className="sr-only"
        onChange={(e) => processPersistentInputFiles(e.target.files)}
      />
      <CaptureModal
        isOpen={isCaptureOpen}
        onClose={() => setIsCaptureOpen(false)}
        onCapture={handleSelectEntries}
      />
    </>
  );

  if (!isSocketConnected) {
    return (
      <>
        {persistentPickers}
        <ConnectingScreen />
      </>
    );
  }
  if (signalingState !== "connected") {
    return (
      <>
        {persistentPickers}
        {isWindowDragging && (
          <div className="fixed inset-0 z-40 pointer-events-none flex items-center justify-center bg-black/40 border-4 border-dashed border-blue-800 dark:border-blue-500 m-3 rounded-lg">
            <div className="rounded-lg bg-gray-900 dark:bg-gray-800 dark:border dark:border-gray-700 text-white px-6 py-4 shadow-xl flex items-center gap-3">
              <UploadCloud className="w-5 h-5" />
              <span className="text-sm font-medium">
                Drop files to queue before connecting
              </span>
            </div>
          </div>
        )}
        <ConnectScreen
          onPickFiles={handlePickFiles}
          onPickFolder={handlePickFolder}
        />
      </>
    );
  }

  const showSelection = downloadableFiles.length > 1;
  const allSelected =
    showSelection && activeSelectedIds.length === downloadableFiles.length;
  const currentPeerTrusted = isPeerTrusted(peerID);

  function handleToggleTrust() {
    if (peerID === undefined) return;
    if (currentPeerTrusted) {
      untrustPeer(peerID);
      toast("Removed device from trusted list");
    } else {
      trustPeer(peerID, peerNickname || undefined);
      toast.success("Trusted — future requests will auto-accept");
    }
  }

  return (
    <div className="px-4 py-6 sm:px-8 lg:px-20 md:py-10 flex-grow flex flex-col">
      {persistentPickers}
      {signalingState === "connected" && isWindowDragging && (
        <div className="fixed inset-0 z-40 pointer-events-none flex items-center justify-center bg-black/40 border-4 border-dashed border-blue-800 dark:border-blue-500 m-3 rounded-lg">
          <div className="rounded-lg bg-gray-900 dark:bg-gray-800 dark:border dark:border-gray-700 text-white px-6 py-4 shadow-xl flex items-center gap-3">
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
      <div className="flex flex-col w-full md:flex-row md:items-stretch gap-4">
        <div className="w-full md:w-[300px] md:flex-shrink-0 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-2 min-h-[2.25rem]">
            <div className="flex items-center min-w-0">
              <Link2 className="w-5 h-5 mr-2 flex-shrink-0" />
              <div className="min-w-0">
                <p className="font-light leading-tight text-sm">Connected</p>
                <p className="text-[11px] text-gray-600 dark:text-gray-400 leading-tight truncate tabular-nums">
                  {connectionStats.mode}
                  {connectionStats.rttMs !== null
                    ? ` · ${connectionStats.rttMs} ms`
                    : ""}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1.5 flex-shrink-0">
              <button
                type="button"
                onClick={handleToggleTrust}
                title={
                  currentPeerTrusted
                    ? "Trusted device (auto-accept enabled) — click to remove"
                    : "Trust this device to auto-accept future connections"
                }
                aria-label={
                  currentPeerTrusted ? "Remove trusted device" : "Trust device"
                }
                className={`rounded-md border p-1.5 transition ${
                  currentPeerTrusted
                    ? "border-green-600 bg-green-50 text-green-700 hover:bg-green-100 dark:border-green-500 dark:bg-green-950/60 dark:text-green-400"
                    : "border-gray-400 bg-white hover:bg-gray-100 dark:border-gray-700 dark:bg-gray-800 dark:hover:bg-gray-700 dark:text-gray-200 text-gray-800"
                }`}
              >
                {currentPeerTrusted ? (
                  <ShieldCheck className="w-3.5 h-3.5" />
                ) : (
                  <Shield className="w-3.5 h-3.5" />
                )}
              </button>
              <button
                type="button"
                onClick={handleToggleAlerts}
                title={soundEnabled ? "Mute alerts" : "Enable sound & alerts"}
                aria-label={soundEnabled ? "Mute alerts" : "Enable sound & alerts"}
                className="rounded-md border border-gray-400 bg-white hover:bg-gray-100 dark:border-gray-700 dark:bg-gray-800 dark:hover:bg-gray-700 dark:text-gray-200 p-1.5 text-gray-800 transition"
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
                className="inline-flex items-center gap-1 rounded-md border border-gray-400 bg-white hover:bg-gray-100 dark:border-gray-700 dark:bg-gray-800 dark:hover:bg-gray-700 dark:text-gray-200 px-2.5 py-1 text-xs text-gray-800 transition whitespace-nowrap"
              >
                <PhoneOff className="w-3.5 h-3.5" />
                Disconnect
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 w-full mt-3">
            <div className="bg-gray-900 dark:bg-gray-800 dark:border dark:border-gray-700 text-white flex flex-col rounded-md px-3.5 py-2.5 min-w-0">
              <span className="text-xs text-gray-300 dark:text-gray-400 truncate">Your ID</span>
              <span className="text-xl sm:text-2xl font-light tabular-nums tracking-tight">
                {id}
              </span>
            </div>
            <div className="bg-gray-900 dark:bg-gray-800 dark:border dark:border-gray-700 text-white flex flex-col items-end rounded-md px-3.5 py-2.5 min-w-0">
              <span className="text-xs text-gray-300 dark:text-gray-400 truncate max-w-full">
                {peerNickname ? peerNickname : "Peer ID"}
              </span>
              <span className="text-xl sm:text-2xl font-light tabular-nums tracking-tight">
                {peerID}
              </span>
            </div>
          </div>
        </div>

        <FileInput
          onPickFiles={handlePickFiles}
          onPickFolder={handlePickFolder}
          onSelect={handleSelectEntries}
          onPasteText={(text) => {
            sendMessage(text);
            toast.success("Sent clipboard text");
          }}
          onOpenCapture={() => setIsCaptureOpen(true)}
        />
      </div>

      {/* Files List Card */}
      <div className="mt-4 md:mt-5 bg-gray-100 dark:bg-gray-800 border border-gray-300 dark:border-gray-700 rounded-lg flex-1 flex flex-col overflow-hidden">
        <div className="flex items-center justify-between gap-2 px-4 py-2.5 bg-gray-800 dark:bg-gray-950 dark:border-b dark:border-gray-700 text-white">
          <div className="flex items-center min-w-0">
            <Folder className="mr-2 w-4 h-4 text-white flex-shrink-0" />
            <span className="text-base font-light">
              Files
              {timelineFiles.length > 0 && (
                <span className="ml-1.5 text-xs text-gray-300 tabular-nums">
                  ({timelineFiles.length})
                </span>
              )}
            </span>
          </div>

          <div className="flex items-center gap-3 flex-shrink-0">
            {downloadableFiles.length > 0 && (
              <button
                type="button"
                disabled={isZipping}
                onClick={() =>
                  downloadFilesAsZip(
                    activeSelectedIds.length > 0
                      ? activeSelectedIds
                      : undefined
                  )
                }
                className="text-xs sm:text-sm inline-flex items-center hover:text-gray-200 disabled:opacity-60 transition whitespace-nowrap"
              >
                {isZipping ? (
                  <Loader2 className="mr-1.5 w-4 h-4 animate-spin" />
                ) : (
                  <Archive className="mr-1.5 w-4 h-4" />
                )}
                <span>
                  {activeSelectedIds.length > 0
                    ? `ZIP (${activeSelectedIds.length})`
                    : `Download ZIP (${downloadableFiles.length})`}
                </span>
              </button>
            )}

            {hasFinishedItems && (
              <button
                type="button"
                onClick={clearCompletedFiles}
                className="text-xs inline-flex items-center text-gray-300 hover:text-white transition whitespace-nowrap"
              >
                <Trash2 className="mr-1 w-3.5 h-3.5" />
                <span>Clear</span>
              </button>
            )}
          </div>
        </div>

        {/* Dedicated Secondary Toolbar (steady height, avoids header wrapping) */}
        <div className="px-3 py-1.5 bg-gray-200/80 dark:bg-gray-900/60 border-b border-gray-300 dark:border-gray-700 flex flex-wrap items-center justify-between gap-2 text-xs text-gray-700 dark:text-gray-300 min-h-[2.25rem]">
          <div className="flex items-center gap-3 flex-wrap">
            <label className="inline-flex items-center gap-1.5 cursor-pointer select-none hover:text-gray-900 dark:hover:text-gray-100">
              <input
                type="checkbox"
                checked={autoSave}
                onChange={(e) => setAutoSave(e.target.checked)}
                className="rounded accent-blue-800 dark:accent-blue-500 cursor-pointer"
              />
              <span>Auto-save</span>
            </label>

            <label
              title="Send dropped, pasted, or picked files immediately without asking for confirmation"
              className="inline-flex items-center gap-1.5 cursor-pointer select-none hover:text-gray-900 dark:hover:text-gray-100"
            >
              <input
                type="checkbox"
                checked={instantSend}
                onChange={(e) => setInstantSend(e.target.checked)}
                className="rounded accent-blue-800 dark:accent-blue-500 cursor-pointer"
              />
              <span>Instant send</span>
            </label>

            {isDirectoryPickerSupported &&
              (downloadDirName ? (
                <span className="inline-flex items-center gap-1 rounded bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 px-2 py-0.5 text-gray-800 dark:text-gray-200">
                  <FolderCheck className="w-3.5 h-3.5 text-green-700 dark:text-green-400 flex-shrink-0" />
                  <span className="max-w-[110px] truncate">
                    {downloadDirName}
                  </span>
                  <button
                    type="button"
                    onClick={clearDownloadDirectory}
                    aria-label="Stop saving directly to folder"
                    className="text-gray-500 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-100"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={pickDownloadDirectory}
                  title="Stream large incoming files straight to a folder on disk"
                  className="inline-flex items-center gap-1 hover:text-gray-900 dark:hover:text-gray-100 transition whitespace-nowrap"
                >
                  <FolderInput className="w-3.5 h-3.5" />
                  <span>Save folder</span>
                </button>
              ))}
          </div>

          {showSelection && (
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={handleToggleSelectAll}
                className="inline-flex items-center gap-1 hover:text-gray-900 dark:hover:text-gray-100 transition whitespace-nowrap"
              >
                {allSelected ? (
                  <CheckSquare className="w-3.5 h-3.5 text-blue-800 dark:text-blue-400" />
                ) : (
                  <Square className="w-3.5 h-3.5" />
                )}
                <span>
                  {activeSelectedIds.length > 0
                    ? `${activeSelectedIds.length} selected`
                    : "Select all"}
                </span>
              </button>

              {activeSelectedIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => saveFiles(activeSelectedIds)}
                  className="inline-flex items-center gap-1 text-blue-800 dark:text-blue-400 hover:underline font-medium whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Save ({activeSelectedIds.length})</span>
                </button>
              )}
            </div>
          )}
        </div>

        {timelineFiles.length >= 6 && (
          <div className="px-2.5 pt-2">
            <div className="flex items-center gap-2 bg-white dark:bg-gray-900 border border-gray-300 dark:border-gray-700 rounded-md px-2.5 py-1.5">
              <Search className="w-3.5 h-3.5 text-gray-500 dark:text-gray-400 flex-shrink-0" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search files..."
                aria-label="Search files"
                className="flex-1 text-xs bg-transparent text-gray-900 dark:text-gray-100 placeholder:text-gray-400 dark:placeholder:text-gray-500 focus:outline-none min-w-0"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  aria-label="Clear search"
                  className="text-gray-400 hover:text-gray-700 dark:hover:text-gray-200"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        )}

        <div className="flex-1 p-2.5 flex flex-col">
          {visibleFiles.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center py-12 text-gray-600 dark:text-gray-400 text-center">
              <FileX className="w-7 h-7" />
              <span className="mt-2 text-sm">
                {timelineFiles.length === 0 ? "Empty" : "No matching files"}
              </span>
              {timelineFiles.length === 0 && (
                <span className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                  Drop files, select a folder, or press Ctrl+V to paste
                </span>
              )}
            </div>
          ) : (
            <div>
              {visibleFiles.map((file) => (
                <TimelineFilesListItem
                  key={file.id}
                  file={file}
                  showSelect={showSelection}
                  isSelected={selectedIds.has(file.id)}
                  canShareFiles={canShareFiles}
                  onToggleSelect={handleToggleSelect}
                  onPause={pauseTransfer}
                  onResume={resumeTransfer}
                  onSave={saveFile}
                  onShare={shareFile}
                  onStopReceiving={stopReceivingFile}
                  onStopSending={stopSendingFile}
                  onPreview={setPreviewFile}
                />
              ))}
            </div>
          )}
        </div>
      </div>

      {/* P2P Message / Link Bar */}
      <PeerMessagesPanel
        messages={messages}
        autoCopy={autoCopyMessages}
        onToggleAutoCopy={setAutoCopyMessages}
        onSendMessage={sendMessage}
        onSendTextAsFile={handleSendTextAsFile}
      />
    </div>
  );
};

export default Home;
