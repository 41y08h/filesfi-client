import React, { FC, useEffect, useMemo, useRef, useState } from "react";
import {
  Archive,
  FolderOpen,
  Inbox,
  Loader2,
  PhoneOff,
  Trash2,
  UploadCloud,
} from "lucide-react";
import { SelectedFileEntry, TimelineFile } from "../interfaces/call";
import { useWebSocket } from "../providers/WebSocketProvider";
import { useWebRTC } from "../providers/WebRTCProvider";
import { extractFilesFromDataTransfer } from "../utils/fileUtils";
import ConnectingScreen from "./ConnectingScreen";
import ConnectScreen from "./ConnectScreen";
import FileInput from "./FileInput";
import ImagePreviewModal from "./ImagePreviewModal";
import PeerMessagesPanel from "./PeerMessagesPanel";
import SendFilesModal from "./SendFilesModal";
import TimelineFilesListItem from "./TimelineFilesListItem";

const Home: FC = () => {
  const { id, isSocketConnected } = useWebSocket();
  const {
    signalingState,
    peerID,
    timelineFiles,
    messages,
    isZipping,
    disconnect,
    sendFiles,
    saveFile,
    downloadAllAsZip,
    stopSendingFile,
    stopReceivingFile,
    clearCompletedFiles,
    sendMessage,
  } = useWebRTC();

  const [pendingEntries, setPendingEntries] = useState<SelectedFileEntry[]>([]);
  const [isSendingModalOpen, setIsSendingModalOpen] = useState(false);
  const [previewFile, setPreviewFile] = useState<TimelineFile | null>(null);
  const [isWindowDragging, setIsWindowDragging] = useState(false);
  const dragDepthRef = useRef(0);

  useEffect(() => {
    if (signalingState !== "connected") {
      dragDepthRef.current = 0;
      setIsWindowDragging(false);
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

    window.addEventListener("dragenter", handleDragEnter);
    window.addEventListener("dragover", handleDragOver);
    window.addEventListener("dragleave", handleDragLeave);
    window.addEventListener("drop", handleDropCapture, true);
    window.addEventListener("drop", handleDropBubble);

    return () => {
      window.removeEventListener("dragenter", handleDragEnter);
      window.removeEventListener("dragover", handleDragOver);
      window.removeEventListener("dragleave", handleDragLeave);
      window.removeEventListener("drop", handleDropCapture, true);
      window.removeEventListener("drop", handleDropBubble);
    };
  }, [signalingState]);

  const downloadableCount = useMemo(
    () =>
      timelineFiles.filter(
        (f) => f.direction === "down" && f.status === "completed"
      ).length,
    [timelineFiles]
  );

  const hasActiveTransfers = timelineFiles.some(
    (f) => f.status === "transferring"
  );
  const hasFinishedItems = timelineFiles.some(
    (f) => f.status !== "transferring"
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

  if (!isSocketConnected) return <ConnectingScreen />;
  if (signalingState !== "connected") return <ConnectScreen />;

  return (
    <div className="flex-1 flex flex-col px-4 py-5 sm:px-6 sm:py-6 space-y-4">
      {isWindowDragging && (
        <div className="fixed inset-0 z-40 pointer-events-none flex items-center justify-center bg-[#1D1C1A]/35 backdrop-blur-sm border-2 border-dashed border-[#275D48] m-3 rounded-xl">
          <div className="rounded-xl bg-[#1D1C1A] text-[#F5F2EB] px-6 py-4 shadow-xl border border-[#34332E] flex items-center gap-3">
            <UploadCloud className="h-5 w-5 text-emerald-400" />
            <span className="text-sm font-medium">
              Drop files or folders to send to {peerID}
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

      <ImagePreviewModal
        file={previewFile}
        onClose={() => setPreviewFile(null)}
        onSave={saveFile}
      />

      {/* Paired Devices Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#CFCAC0] dark:border-[#2E2D29] bg-[#F7F5F0] dark:bg-[#20201D] px-4 py-3 paper-card">
        <div className="flex flex-wrap items-center gap-2.5 sm:gap-3">
          <div className="inline-flex items-center gap-2 rounded-lg bg-[#1D1C1A] text-[#F5F2EB] px-3 py-1.5">
            <span className="text-[11px] text-[#B7B2A8]">You</span>
            <span className="font-mono text-sm font-medium">{id}</span>
          </div>

          <span className="text-xs text-[#6D6960] dark:text-[#A5A096]">
            ⇄
          </span>

          <div className="inline-flex items-center gap-2 rounded-lg bg-[#275D48] text-white px-3 py-1.5">
            <span className="text-[11px] text-white/80">Peer</span>
            <span className="font-mono text-sm font-medium">{peerID}</span>
          </div>
        </div>

        <button
          type="button"
          onClick={handleDisconnectClick}
          className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 hover:bg-rose-100 dark:hover:bg-rose-500/20 px-3 py-1.5 text-xs font-medium text-rose-700 dark:text-rose-300 transition"
        >
          <PhoneOff className="h-3.5 w-3.5" />
          Disconnect
        </button>
      </div>

      {/* Scenic Dropzone */}
      <FileInput onSelect={handleSelectEntries} />

      {/* Files List */}
      <section className="flex-1 flex flex-col rounded-xl border border-[#CFCAC0] dark:border-[#2E2D29] bg-[#F7F5F0] dark:bg-[#20201D] paper-card overflow-hidden min-h-[250px]">
        <div className="px-4 py-2.5 bg-[#1D1C1A] text-[#F5F2EB] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <FolderOpen className="h-4 w-4 text-emerald-400" />
            <h2 className="text-sm font-medium">
              Files
              {timelineFiles.length > 0 && (
                <span className="ml-1.5 text-xs text-[#B7B2A8]">
                  ({timelineFiles.length})
                </span>
              )}
            </h2>
          </div>

          <div className="flex items-center gap-2">
            {downloadableCount > 0 && (
              <button
                type="button"
                disabled={isZipping}
                onClick={downloadAllAsZip}
                className="inline-flex items-center gap-1.5 rounded-md bg-[#275D48] hover:bg-[#347A5E] disabled:opacity-60 px-2.5 py-1 text-xs font-medium text-white transition"
              >
                {isZipping ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Archive className="h-3.5 w-3.5" />
                )}
                Download ZIP ({downloadableCount})
              </button>
            )}

            {hasFinishedItems && (
              <button
                type="button"
                onClick={clearCompletedFiles}
                className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs text-[#C9C4BA] hover:text-white transition"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Clear
              </button>
            )}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto subtle-scroll p-3.5 space-y-2.5">
          {timelineFiles.length === 0 ? (
            <div className="h-44 flex flex-col items-center justify-center text-center text-[#78746B] dark:text-[#9D988E]">
              <Inbox className="h-6 w-6 mb-2 opacity-75" />
              <p className="text-xs">No files shared yet</p>
            </div>
          ) : (
            timelineFiles.map((file) => (
              <TimelineFilesListItem
                key={file.id}
                file={file}
                onSave={saveFile}
                onStopReceiving={stopReceivingFile}
                onStopSending={stopSendingFile}
                onPreview={setPreviewFile}
              />
            ))
          )}
        </div>
      </section>

      {/* Simple Notes / Link Sharing Bar */}
      <PeerMessagesPanel messages={messages} onSendMessage={sendMessage} />
    </div>
  );
};

export default Home;
