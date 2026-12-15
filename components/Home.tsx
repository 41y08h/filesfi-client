import React, { FC, useEffect, useMemo, useRef, useState } from "react";
import {
  Archive,
  FileX,
  Folder,
  Link2,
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
      dragDepthRef.current = 0;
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
    <div className="px-3 py-5 md:py-14 md:px-36 flex-grow flex flex-col">
      {signalingState === "connected" && isWindowDragging && (
        <div className="fixed inset-0 z-40 pointer-events-none flex items-center justify-center bg-black/40 border-4 border-dashed border-blue-800 m-3 rounded-lg">
          <div className="rounded-lg bg-gray-900 text-white px-6 py-4 shadow-xl flex items-center gap-3">
            <UploadCloud className="w-5 h-5" />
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

      {/* Top Connection Row & Scenic Dropzone */}
      <div className="flex flex-col w-full md:flex-row">
        <div className="flex flex-col items-center md:items-start">
          <div className="flex items-center justify-between w-full mb-3 md:mb-0">
            <div className="flex items-center">
              <Link2 className="w-6 h-6 mr-2" />
              <p className="font-light">Connected</p>
            </div>
            <button
              type="button"
              onClick={handleDisconnectClick}
              title="Disconnect"
              className="inline-flex items-center gap-1 rounded-md border border-gray-400 bg-white hover:bg-gray-100 px-2.5 py-1 text-xs text-gray-800 transition md:ml-3"
            >
              <PhoneOff className="w-3.5 h-3.5" />
              Disconnect
            </button>
          </div>

          <div className="flex items-center text-2xl font-light md:mt-4">
            <p className="bg-gray-900 text-white flex flex-col rounded-md p-3 pr-6 py-2 md:mr-3">
              <span className="text-xs">Your ID</span>
              <span>{id}</span>
            </p>
            <Link2 className="w-6 h-6 mx-4 md:hidden" />
            <p className="bg-gray-900 text-white flex flex-col items-end rounded-md p-3 pl-6 py-2">
              <span className="text-xs">Peer ID</span>
              <span>{peerID}</span>
            </p>
          </div>
        </div>

        <FileInput onSelect={handleSelectEntries} />
      </div>

      {/* Files List Card */}
      <div className="mt-3 md:mt-5 bg-gray-100 border border-gray-300 rounded-lg flex-1 flex flex-col">
        <div className="mb-2 font-light flex justify-center items-end border-b border-gray-300">
          <div className="flex items-center w-full justify-between px-4 py-2 text-lg rounded-t-lg bg-gray-800 text-white">
            <div className="flex items-center">
              <Folder className="mr-2 w-4 h-4 text-white" />
              <span>Files</span>
            </div>

            <div className="flex items-center gap-3">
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
          </div>
        ) : (
          <div className="px-2">
            {timelineFiles.map((file) => (
              <TimelineFilesListItem
                key={file.id}
                file={file}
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
