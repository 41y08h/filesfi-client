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
  CheckSquare,
  Download,
  FileX,
  Folder,
  FolderCheck,
  FolderInput,
  Loader2,
  MessageSquare,
  Search,
  SlidersHorizontal,
  Square,
  Trash2,
  UploadCloud,
  X,
} from "lucide-react";
import toast from "react-hot-toast";
import { NearbyPeer, SelectedFileEntry } from "../interfaces/call";
import { useWebRTC } from "../providers/WebRTCProvider";
import { useWebSocket } from "../providers/WebSocketProvider";
import {
  extractFilesFromDataTransfer,
  normalizeClipboardFiles,
  normalizeSelectedFiles,
} from "../utils/fileUtils";
import ConnectScreen from "./ConnectScreen";
import FileInput from "./FileInput";
import MediaPreviewModal, {
  PreviewableItem,
  timelineToPreviewItem,
} from "./MediaPreviewModal";
import MessagesModal from "./MessagesModal";
import QuickMessageModal from "./QuickMessageModal";
import StagedFilesTray from "./StagedFilesTray";
import TimelineFilesListItem from "./TimelineFilesListItem";

const DEFAULT_TITLE = "FilesFi - Share files with ease";

const Home: FC = () => {
  const router = useRouter();
  const { nearbyPeers } = useWebSocket();
  const {
    signalingState,
    peerActivities,
    timelineFiles,
    stagedFiles,
    addStagedFiles,
    removeStagedFile,
    clearStagedFiles,
    messages,
    clearMessages,
    isZipping,
    autoSave,
    setAutoSave,
    instantSend,
    setInstantSend,
    keepStagedAfterSend,
    setKeepStagedAfterSend,
    autoCopyMessages,
    setAutoCopyMessages,
    isDirectoryPickerSupported,
    canShareFiles,
    downloadDirName,
    pickDownloadDirectory,
    clearDownloadDirectory,
    sendToPeers,
    sendInstantMessages,
    sendFiles,
    stageTimelineFile,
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

  const [messageDraft, setMessageDraft] = useState("");
  const [seenIncomingCount, setSeenIncomingCount] = useState(0);
  const [quickMessageTargets, setQuickMessageTargets] = useState<NearbyPeer[]>(
    []
  );
  const [previewState, setPreviewState] = useState<{
    source: "timeline" | "staged";
    id: string;
  } | null>(null);
  const [isWindowDragging, setIsWindowDragging] = useState(false);
  const [showOptions, setShowOptions] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const incomingMessageCount = useMemo(
    () => messages.filter((m) => m.direction === "down").length,
    [messages]
  );

  const dragDepthRef = useRef(0);
  const sharedCheckedRef = useRef(false);
  const openedViaPushRef = useRef<{ messages: boolean; preview: boolean }>({
    messages: false,
    preview: false,
  });
  const incomingMessageCountRef = useRef(incomingMessageCount);
  const instantSendRef = useRef(instantSend);
  const signalingStateRef = useRef(signalingState);
  const persistentFileInputRef = useRef<HTMLInputElement | null>(null);
  const persistentFolderInputRef = useRef<HTMLInputElement | null>(null);
  const activePickerInputRef = useRef<HTMLInputElement | null>(null);
  const handledPickerListsRef = useRef<WeakSet<FileList>>(new WeakSet());

  useEffect(() => {
    incomingMessageCountRef.current = incomingMessageCount;
    instantSendRef.current = instantSend;
    signalingStateRef.current = signalingState;
  });

  useEffect(() => {
    const handleRouteChange = (url: string) => {
      if (!/[?&]messages=1(?:&|$)/.test(url)) {
        openedViaPushRef.current.messages = false;
        setSeenIncomingCount(incomingMessageCountRef.current);
      }
      if (!/[?&]preview=1(?:&|$)/.test(url)) {
        openedViaPushRef.current.preview = false;
        setPreviewState(null);
      }
    };

    router.events.on("routeChangeComplete", handleRouteChange);
    return () => {
      router.events.off("routeChangeComplete", handleRouteChange);
    };
  }, [router.events]);

  const handleAddFiles = useCallback(
    (entries: SelectedFileEntry[]) => {
      if (!entries.length) return;
      if (signalingStateRef.current === "connected" && instantSendRef.current) {
        sendFiles(entries);
        toast.success(
          `Sending ${entries.length} ${entries.length === 1 ? "file" : "files"}...`
        );
        return;
      }
      addStagedFiles(entries);
    },
    [addStagedFiles, sendFiles]
  );

  const processPersistentInputFiles = useCallback(
    (fileList: FileList | null) => {
      if (!fileList || fileList.length === 0) return;
      if (handledPickerListsRef.current.has(fileList)) return;
      handledPickerListsRef.current.add(fileList);
      activePickerInputRef.current = null;
      handleAddFiles(normalizeSelectedFiles(fileList));
    },
    [handleAddFiles]
  );

  // Android fallback for persistent gallery/folder pickers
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
          addStagedFiles(normalizeSelectedFiles(loadedFiles));
          toast.success(`Added ${loadedFiles.length} shared file(s) to send tray`);
        } else if (sharedText) {
          setMessageDraft((prev) => (prev ? `${prev}\n${sharedText}` : sharedText));
          toast("Added shared text to Messages");
        }
      } catch {
        // Ignore share-target read errors
      }
    })();
  }, [addStagedFiles, router]);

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

  // Global drag-and-drop and Ctrl+V / Cmd+V screenshot/file/long-text paste (works right from landing)
  useEffect(() => {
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
      handleAddFiles(entries);
    };

    const handlePaste = (e: ClipboardEvent) => {
      const entries = normalizeClipboardFiles(e.clipboardData);
      if (entries.length > 0) {
        e.preventDefault();
        handleAddFiles(entries);
        return;
      }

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
        handleAddFiles(normalizeSelectedFiles([txtFile]));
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
  }, [handleAddFiles]);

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

  const isMessagesOpen = router.isReady && router.query.messages === "1";
  const isPreviewOpen = router.isReady && router.query.preview === "1";

  const unreadMessageCount = isMessagesOpen
    ? 0
    : Math.max(0, incomingMessageCount - seenIncomingCount);

  const pushDialogParam = (param: "messages" | "preview") => {
    if (router.query[param] === "1") return;
    openedViaPushRef.current[param] = true;
    void router.push(
      {
        pathname: router.pathname,
        query: { ...router.query, [param]: "1" },
      },
      undefined,
      { shallow: true, scroll: false }
    );
  };

  const popDialogParam = (param: "messages" | "preview") => {
    if (router.query[param] !== "1") return;
    if (openedViaPushRef.current[param]) {
      openedViaPushRef.current[param] = false;
      router.back();
      return;
    }
    const rest = { ...router.query };
    delete rest[param];
    void router.replace(
      {
        pathname: router.pathname,
        query: rest,
      },
      undefined,
      { shallow: true, scroll: false }
    );
  };

  const openMessagesDialog = () => {
    setSeenIncomingCount(incomingMessageCount);
    pushDialogParam("messages");
  };

  const closeMessagesDialog = () => {
    setSeenIncomingCount(incomingMessageCount);
    popDialogParam("messages");
  };

  const openPreviewDialog = (source: "timeline" | "staged", id: string) => {
    setPreviewState({ source, id });
    pushDialogParam("preview");
  };

  const closePreviewDialog = () => {
    setPreviewState(null);
    popDialogParam("preview");
  };

  const activeSelectedIds = useMemo(() => {
    const valid = new Set(downloadableFiles.map((f) => f.id));
    return Array.from(selectedIds).filter((fid) => valid.has(fid));
  }, [downloadableFiles, selectedIds]);

  const hasFinishedItems = timelineFiles.some(
    (f) => f.status !== "transferring" && f.status !== "paused"
  );

  const hasStagedFiles = stagedFiles.length > 0;
  const activePeerCount = useMemo(
    () =>
      Object.values(peerActivities).filter((p) => p.phase === "active").length,
    [peerActivities]
  );

  function handleSendFilesToTargets(targetPeerIds: number[]) {
    if (stagedFiles.length === 0) {
      toast("Select files first");
      return;
    }

    sendToPeers(targetPeerIds, {
      entries: stagedFiles,
      clearStagedOnConnect: true,
    });
  }

  function handleSendNoteToTargets(targetPeerIds: number[], text: string) {
    const cleaned = text.trim();
    if (!cleaned) return;
    sendInstantMessages(targetPeerIds, cleaned);
  }

  function handleSendNoteAsFileToTargets(targetPeerIds: number[], text: string) {
    const cleaned = text.trim();
    if (!cleaned) return;
    const stamp = new Date().toISOString().slice(11, 19).replace(/:/g, "");
    const txtFile = new File([cleaned], `note-${stamp}.txt`, {
      type: "text/plain",
    });
    sendToPeers(targetPeerIds, {
      entries: normalizeSelectedFiles([txtFile]),
    });
  }

  function handleSendStaged() {
    if (stagedFiles.length === 0) return;

    sendFiles(stagedFiles);
    if (!keepStagedAfterSend) {
      clearStagedFiles();
    }
    toast.success(
      `Sending ${stagedFiles.length} staged ${
        stagedFiles.length === 1 ? "file" : "files"
      }...`
    );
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
    </>
  );

  const showSelection = downloadableFiles.length > 1;
  const allSelected =
    showSelection && activeSelectedIds.length === downloadableFiles.length;

  const timelinePreviewItems = useMemo<PreviewableItem[]>(
    () => visibleFiles.map((f) => timelineToPreviewItem(f, canShareFiles)),
    [canShareFiles, visibleFiles]
  );

  const stagedPreviewItems = useMemo<PreviewableItem[]>(
    () =>
      stagedFiles.map((e) => ({
        id: e.id,
        name: e.file.name,
        mimeType: e.file.type,
        size: e.file.size,
        previewUrl: e.previewUrl,
      })),
    [stagedFiles]
  );

  const activePreviewItems =
    previewState?.source === "staged"
      ? stagedPreviewItems
      : timelinePreviewItems;
  const activePreviewFile =
    isPreviewOpen && previewState
      ? activePreviewItems.find((item) => item.id === previewState.id) ?? null
      : null;

  return (
    <div className="px-3 py-3 sm:px-6 sm:py-4 lg:px-8 lg:py-5 flex-grow flex flex-col">
      {persistentPickers}

      {isWindowDragging && (
        <div className="animate-fade-slide-up fixed inset-0 z-40 pointer-events-none flex items-center justify-center bg-black/50 border-4 border-dashed border-blue-800 dark:border-blue-500 m-3 rounded-lg">
          <div className="animate-scale-pop rounded-xl bg-gray-900 dark:bg-gray-800 dark:border dark:border-gray-700 text-white px-6 py-4 shadow-2xl flex items-center gap-3">
            <UploadCloud className="w-5 h-5 animate-node-float text-blue-400" />
            <span className="text-sm font-medium">
              {activePeerCount > 0 && instantSend
                ? "Drop files to send right away"
                : "Drop files or folders to add to send tray"}
            </span>
          </div>
        </div>
      )}

      <MediaPreviewModal
        file={activePreviewFile}
        items={activePreviewItems}
        onSelectFile={(item) =>
          setPreviewState((prev) => (prev ? { ...prev, id: item.id } : null))
        }
        onClose={closePreviewDialog}
        onSave={saveFile}
        onShare={shareFile}
      />

      <MessagesModal
        isOpen={isMessagesOpen}
        onClose={closeMessagesDialog}
        messages={messages}
        onlinePeers={nearbyPeers}
        draft={messageDraft}
        onChangeDraft={setMessageDraft}
        autoCopy={autoCopyMessages}
        onToggleAutoCopy={setAutoCopyMessages}
        onSendMessageToPeers={handleSendNoteToTargets}
        onSendTextAsFileToPeers={handleSendNoteAsFileToTargets}
        onClear={() => {
          clearMessages();
          setSeenIncomingCount(0);
        }}
      />

      <QuickMessageModal
        key={quickMessageTargets.map((t) => t.id).join(",")}
        targets={quickMessageTargets}
        messages={messages}
        initialDraft={messageDraft}
        onClose={() => {
          setQuickMessageTargets([]);
          setSeenIncomingCount(incomingMessageCount);
        }}
        onSendNote={(targetIds, text) => {
          handleSendNoteToTargets(targetIds, text);
          setMessageDraft("");
        }}
        onSendNoteAsFile={(targetIds, text) => {
          handleSendNoteAsFileToTargets(targetIds, text);
          setMessageDraft("");
        }}
      />

      <div className="flex-1 flex flex-col gap-3.5 lg:grid lg:grid-cols-12 lg:grid-rows-[auto_1fr] lg:gap-5 lg:items-start">
        {/* Top-Right Files Picker & Staged Batch (1st on mobile, top-right on desktop) */}
        <div className="order-1 relative z-20 flex flex-col gap-2.5 min-w-0 lg:col-start-8 lg:col-span-5 xl:col-start-9 xl:col-span-4 lg:row-start-1">
          <div className="w-full flex">
            <FileInput
              compact={hasStagedFiles || timelineFiles.length > 0}
              onPickFiles={handlePickFiles}
              onPickFolder={handlePickFolder}
              onSelect={handleAddFiles}
              onDropInternalFile={(fileId) => void stageTimelineFile(fileId)}
              onPasteText={(text) => {
                if (activePeerCount > 0) {
                  sendMessage(text);
                  toast.success("Sent clipboard text");
                } else {
                  setMessageDraft((prev) => (prev ? `${prev}\n${text}` : text));
                  openMessagesDialog();
                }
              }}
            />
          </div>

          {/* Quiet Transfer Preferences & Messages Dialog Trigger */}
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2 px-1 text-[11px] text-gray-600 dark:text-gray-400">
              <div className="flex items-center gap-1.5 min-w-0">
                <button
                  type="button"
                  onClick={() => setShowOptions((prev) => !prev)}
                  aria-expanded={showOptions}
                  className="pressable inline-flex items-center gap-1.5 rounded-full bg-white/75 dark:bg-gray-900/75 border border-white/60 dark:border-white/10 px-2.5 py-1 hover:text-gray-900 dark:hover:text-gray-100 shadow-sm"
                >
                  <SlidersHorizontal className="w-3 h-3" />
                  <span>Transfer options</span>
                </button>

                {instantSend && (
                  <span className="rounded-full bg-blue-600/15 text-blue-800 dark:text-blue-300 px-2 py-0.5 font-medium">
                    Instant
                  </span>
                )}
                {downloadDirName && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-green-600/15 text-green-800 dark:text-green-300 px-2 py-0.5 max-w-[110px] truncate">
                    <FolderCheck className="w-3 h-3 flex-shrink-0" />
                    <span className="truncate">{downloadDirName}</span>
                  </span>
                )}
              </div>

              {(nearbyPeers.length > 0 || messages.length > 0) && (
                <button
                  type="button"
                  onClick={openMessagesDialog}
                  className="pressable relative inline-flex items-center gap-1.5 rounded-full bg-white/80 dark:bg-gray-900/80 border border-white/65 dark:border-white/15 px-2.5 py-1 text-gray-800 dark:text-gray-200 hover:border-blue-500/60 dark:hover:border-blue-400/50 shadow-sm flex-shrink-0"
                >
                  <MessageSquare className="w-3 h-3 text-blue-700 dark:text-blue-400" />
                  <span>Messages</span>
                  {messages.length > 0 && (
                    <span className="tabular-nums text-[10px] text-gray-500 dark:text-gray-400">
                      ({messages.length})
                    </span>
                  )}
                  {unreadMessageCount > 0 && (
                    <span className="animate-scale-pop inline-flex items-center justify-center min-w-[16px] h-4 px-1 rounded-full bg-blue-700 dark:bg-blue-500 text-white text-[10px] font-semibold tabular-nums">
                      {unreadMessageCount}
                    </span>
                  )}
                </button>
              )}
            </div>

            {showOptions && (
              <div className="animate-fade-slide-up rounded-xl bg-white/75 dark:bg-gray-900/75 backdrop-blur-md border border-white/65 dark:border-white/10 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-gray-700 dark:text-gray-300 shadow-sm">
                <div className="flex items-center gap-3 flex-wrap">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={autoSave}
                      onChange={(e) => setAutoSave(e.target.checked)}
                      className="rounded accent-blue-800 dark:accent-blue-500 cursor-pointer"
                    />
                    <span>Auto-save</span>
                  </label>

                  <label
                    title="Send dropped, pasted, or picked files immediately"
                    className="inline-flex items-center gap-1.5 cursor-pointer select-none"
                  >
                    <input
                      type="checkbox"
                      checked={instantSend}
                      onChange={(e) => setInstantSend(e.target.checked)}
                      className="rounded accent-blue-800 dark:accent-blue-500 cursor-pointer"
                    />
                    <span>Instant send</span>
                  </label>
                </div>

                {isDirectoryPickerSupported &&
                  (downloadDirName ? (
                    <button
                      type="button"
                      onClick={clearDownloadDirectory}
                      className="inline-flex items-center gap-1 text-gray-600 dark:text-gray-300 hover:text-red-600 dark:hover:text-red-400"
                    >
                      <X className="w-3 h-3" />
                      <span>Clear folder</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={pickDownloadDirectory}
                      className="inline-flex items-center gap-1 hover:text-blue-700 dark:hover:text-blue-400"
                    >
                      <FolderInput className="w-3.5 h-3.5" />
                      <span>Save folder</span>
                    </button>
                  ))}
              </div>
            )}
          </div>

          <StagedFilesTray
            stagedFiles={stagedFiles}
            isBusy={false}
            isConnected={activePeerCount > 0}
            peerLabel={
              activePeerCount > 1 ? `${activePeerCount} devices` : undefined
            }
            keepAfterSend={keepStagedAfterSend}
            onToggleKeepAfterSend={setKeepStagedAfterSend}
            onRemove={removeStagedFile}
            onClear={clearStagedFiles}
            onSend={handleSendStaged}
            onDropInternalFile={(fileId) => void stageTimelineFile(fileId)}
            onPreviewStaged={(entry) => openPreviewDialog("staged", entry.id)}
          />
        </div>

        {/* Left Hero Network Space (2nd on mobile, full left column on desktop) */}
        <div className="order-2 min-w-0 flex flex-col lg:col-start-1 lg:col-span-7 xl:col-start-1 xl:col-span-8 lg:row-start-1 lg:row-span-2 lg:sticky lg:top-[4.75rem] lg:min-h-[calc(100vh-6.25rem)]">
          <ConnectScreen
            hasStagedFiles={hasStagedFiles}
            onSendFilesToPeers={handleSendFilesToTargets}
            onMessagePeers={(peers) => setQuickMessageTargets(peers)}
          />
        </div>

        {/* Bottom-Right Files & Messages (3rd on mobile, right below Picker on desktop) */}
        <div className="order-3 relative z-20 flex flex-col gap-3.5 min-w-0 lg:col-start-8 lg:col-span-5 xl:col-start-9 xl:col-span-4 lg:row-start-2">
          {/* Files List Card — only shown when transfers exist */}
          {timelineFiles.length > 0 && (
            <div className="animate-fade-slide-up relative z-20 bg-white/70 dark:bg-gray-900/70 backdrop-blur-md border border-white/65 dark:border-white/10 shadow-[0_6px_24px_rgba(0,0,0,0.08)] rounded-xl flex flex-col overflow-hidden">
              <div className="flex items-center justify-between gap-2 px-4 py-2.5 bg-gray-900/90 dark:bg-gray-950/90 border-b border-white/10 text-white">
                <div className="flex items-center min-w-0">
                  <Folder className="mr-2 w-4 h-4 text-white flex-shrink-0" />
                  <span className="text-sm font-light">
                    Files
                    <span className="ml-1.5 text-xs text-gray-300 tabular-nums">
                      ({timelineFiles.length})
                    </span>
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
                      className="text-xs inline-flex items-center hover:text-gray-200 disabled:opacity-60 transition whitespace-nowrap"
                    >
                      {isZipping ? (
                        <Loader2 className="mr-1 w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Archive className="mr-1 w-3.5 h-3.5" />
                      )}
                      <span>
                        {activeSelectedIds.length > 0
                          ? `ZIP (${activeSelectedIds.length})`
                          : `ZIP (${downloadableFiles.length})`}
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

              {showSelection && (
                <div className="px-3 py-1.5 bg-white/35 dark:bg-gray-950/40 border-b border-black/5 dark:border-white/10 flex items-center justify-between gap-2 text-xs text-gray-700 dark:text-gray-300">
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

              {timelineFiles.length >= 6 && (
                <div className="px-2.5 pt-2">
                  <div className="flex items-center gap-2 bg-white/75 dark:bg-gray-900/75 border border-black/10 dark:border-white/10 rounded-md px-2.5 py-1.5">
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

              <div className="flex-1 p-2.5 flex flex-col lg:max-h-[42vh] lg:overflow-y-auto">
                {visibleFiles.length === 0 ? (
                  <div className="flex-1 flex flex-col items-center justify-center py-8 text-gray-600 dark:text-gray-400 text-center">
                    <FileX className="w-6 h-6" />
                    <span className="mt-1.5 text-xs">No matching files</span>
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
                        onPreview={(f) => openPreviewDialog("timeline", f.id)}
                      />
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default Home;
