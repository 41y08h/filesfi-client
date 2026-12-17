import React, { DragEventHandler, FC, useState } from "react";
import {
  AlertTriangle,
  Download,
  Eye,
  GripVertical,
  Pause,
  Play,
  Share2,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { TimelineFile } from "../interfaces/call";
import formatFileSize, { formatEta, formatSpeed } from "../utils/formatFileSize";
import { getPreviewKind, INTERNAL_FILE_MIME } from "../utils/fileUtils";
import FileTypeIcon from "./FileTypeIcon";

interface Props {
  file: TimelineFile;
  showSelect: boolean;
  isSelected: boolean;
  canShareFiles: boolean;
  onToggleSelect: (fileId: string) => void;
  onPause: (fileId: string) => void;
  onResume: (fileId: string) => void;
  onStopSending: (fileId: string) => void;
  onStopReceiving: (fileId: string) => void;
  onSave: (fileId: string) => void;
  onShare: (fileId: string) => void;
  onPreview: (file: TimelineFile) => void;
}

const TimelineFilesListItem: FC<Props> = ({
  file,
  showSelect,
  isSelected,
  canShareFiles,
  onToggleSelect,
  onPause,
  onResume,
  onSave,
  onShare,
  onStopReceiving,
  onStopSending,
  onPreview,
}) => {
  const [isDragging, setIsDragging] = useState(false);
  const isUp = file.direction === "up";
  const canDrag = isUp || file.status === "completed";
  const transportStatus = isUp ? "Sent" : "Received";
  const roundedProgress = Math.min(100, Math.max(0, Math.round(file.progress)));
  const previewKind = getPreviewKind(file.mimeType, file.name, file.size);
  const canPreview = Boolean(previewKind && file.previewUrl);
  const isSelectable =
    showSelect && !isUp && file.status === "completed" && !file.savedToDisk;

  const statusText = () => {
    const peerSuffix = file.peerName
      ? ` ${isUp ? "to" : "from"} ${file.peerName}`
      : "";
    if (file.status === "cancelled") return `Cancelled${peerSuffix}`;
    if (file.status === "error") return `Interrupted${peerSuffix}`;
    if (file.status === "paused") {
      return file.pausedBy === "peer"
        ? `Paused by peer (${roundedProgress}%)${peerSuffix}`
        : `Paused (${roundedProgress}%)${peerSuffix}`;
    }
    if (file.status === "transferring") {
      const speed = file.speedBps > 0 ? ` · ${formatSpeed(file.speedBps)}` : "";
      const eta = file.etaSeconds ? ` · ${formatEta(file.etaSeconds)}` : "";
      return `${roundedProgress}% ${
        isUp ? "Sending" : "Receiving"
      }${peerSuffix}${speed}${eta}`;
    }
    return file.savedToDisk
      ? `Saved to folder${peerSuffix}`
      : `${transportStatus}${peerSuffix}`;
  };

  const isActiveProgress =
    file.status === "transferring" || file.status === "paused";

  const handleDragStart: DragEventHandler<HTMLDivElement> = (event) => {
    if (!canDrag) {
      event.preventDefault();
      return;
    }
    event.dataTransfer.effectAllowed = "copy";
    event.dataTransfer.setData(INTERNAL_FILE_MIME, file.id);
    event.dataTransfer.setData("text/plain", file.name);
    setIsDragging(true);
  };

  const handleDragEnd: DragEventHandler<HTMLDivElement> = () => {
    setIsDragging(false);
  };

  return (
    <div
      draggable={canDrag}
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
      className={`animate-fade-slide-up w-full border border-white/70 dark:border-white/10 shadow-sm hover:shadow-md hover:-translate-y-[1px] transition-all duration-200 rounded-xl bg-white/85 dark:bg-gray-800/85 mb-2.5 overflow-hidden ${
        canDrag ? "cursor-grab active:cursor-grabbing" : ""
      } ${
        isDragging ? "opacity-55 scale-[0.98] ring-2 ring-blue-500/70" : ""
      }`}
    >
      <div className="flex justify-between items-center gap-2.5 p-3.5 border-b border-black/5 dark:border-white/10">
        {canDrag && (
          <span
            title="Drag onto any device or send tray to send again"
            aria-hidden="true"
            className="text-gray-400 dark:text-gray-500 -ml-1 flex-shrink-0"
          >
            <GripVertical className="w-4 h-4" />
          </span>
        )}
        {isSelectable && (
          <input
            type="checkbox"
            checked={isSelected}
            onChange={() => onToggleSelect(file.id)}
            aria-label={`Select ${file.name}`}
            className="rounded accent-blue-800 dark:accent-blue-500 cursor-pointer flex-shrink-0 w-4 h-4"
          />
        )}

        {previewKind === "image" && file.previewUrl ? (
          <button
            type="button"
            onClick={() => onPreview(file)}
            title={`Preview ${file.name}`}
            aria-label={`Preview ${file.name}`}
            className="w-10 h-10 rounded-md overflow-hidden border border-gray-300 dark:border-gray-600 flex-shrink-0 bg-black hover:opacity-90 hover:scale-105 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={file.previewUrl}
              alt={file.name}
              className="w-full h-full object-cover"
            />
          </button>
        ) : canPreview ? (
          <button
            type="button"
            onClick={() => onPreview(file)}
            title={`Preview ${file.name}`}
            aria-label={`Preview ${file.name}`}
            className="rounded-md p-1 -m-1 hover:bg-gray-200 dark:hover:bg-gray-700 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 flex-shrink-0"
          >
            <FileTypeIcon mimeType={file.mimeType} filename={file.name} />
          </button>
        ) : (
          <FileTypeIcon mimeType={file.mimeType} filename={file.name} />
        )}

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 min-w-0">
            {canPreview ? (
              <button
                type="button"
                onClick={() => onPreview(file)}
                title={file.relativePath}
                className="text-sm truncate text-left text-gray-900 dark:text-gray-100 hover:text-blue-800 dark:hover:text-blue-400 hover:underline transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded"
              >
                {file.name}
              </button>
            ) : (
              <p
                title={file.relativePath}
                className="text-sm truncate text-gray-900 dark:text-gray-100"
              >
                {file.name}
              </p>
            )}
            {file.status === "completed" && file.integrity === "verified" && (
              <span
                title="SHA-256 verified"
                className="animate-scale-pop text-green-700 dark:text-emerald-400 flex-shrink-0"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
              </span>
            )}
            {file.status === "completed" && file.integrity === "mismatch" && (
              <span
                title="Checksum mismatch"
                className="animate-scale-pop text-amber-600 dark:text-amber-400 flex-shrink-0"
              >
                <AlertTriangle className="w-3.5 h-3.5" />
              </span>
            )}
          </div>

          {file.relativePath !== file.name && (
            <p className="text-xs text-gray-500 dark:text-gray-400 truncate">
              {file.relativePath}
            </p>
          )}
        </div>

        <small className="flex-shrink-0 tabular-nums whitespace-nowrap text-gray-600 dark:text-gray-300">
          {formatFileSize(file.size)}
        </small>
      </div>

      {/* Keep a fixed 3px track so cards never jump vertically upon completion */}
      <div
        className={`w-full h-[3px] ${
          isActiveProgress
            ? "bg-gray-300 dark:bg-gray-700"
            : "bg-gray-200 dark:bg-gray-900/60"
        }`}
      >
        {isActiveProgress && (
          <div
            className={`relative h-full transition-[width] duration-150 ease-out overflow-hidden ${
              file.status === "paused"
                ? "bg-amber-600 dark:bg-amber-500"
                : "bg-blue-800 dark:bg-blue-500"
            }`}
            style={{ width: `${roundedProgress}%` }}
          >
            {file.status === "transferring" && (
              <div
                aria-hidden="true"
                className="animate-progress-shimmer absolute inset-0"
              />
            )}
          </div>
        )}
      </div>

      <div className="px-3 flex justify-between items-center gap-3 bg-black/[0.04] dark:bg-gray-950/45 h-9">
        <small className="text-gray-700 dark:text-gray-300 min-w-0 flex-1 truncate tabular-nums">
          {statusText()}
        </small>

        <div className="flex items-center gap-2 flex-shrink-0">
          {file.status === "transferring" && (
            <>
              <button
                type="button"
                onClick={() => onPause(file.id)}
                aria-label={`Pause ${file.name}`}
                title="Pause"
                className="pressable p-1.5 rounded-md text-gray-700 dark:text-gray-300 hover:bg-gray-300/60 dark:hover:bg-gray-800 hover:text-blue-800 dark:hover:text-blue-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
              >
                <Pause className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() =>
                  isUp ? onStopSending(file.id) : onStopReceiving(file.id)
                }
                aria-label={`Cancel ${file.name}`}
                title="Cancel"
                className="pressable p-1.5 rounded-md text-gray-700 dark:text-gray-300 hover:bg-gray-300/60 dark:hover:bg-gray-800 hover:text-red-700 dark:hover:text-red-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600"
              >
                <XCircle className="w-4 h-4" />
              </button>
            </>
          )}

          {file.status === "paused" && (
            <>
              <button
                type="button"
                onClick={() => onResume(file.id)}
                aria-label={`Resume ${file.name}`}
                title="Resume"
                className="pressable p-1.5 rounded-md text-gray-700 dark:text-gray-300 hover:bg-gray-300/60 dark:hover:bg-gray-800 hover:text-blue-800 dark:hover:text-blue-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
              >
                <Play className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() =>
                  isUp ? onStopSending(file.id) : onStopReceiving(file.id)
                }
                aria-label={`Cancel ${file.name}`}
                title="Cancel"
                className="pressable p-1.5 rounded-md text-gray-700 dark:text-gray-300 hover:bg-gray-300/60 dark:hover:bg-gray-800 hover:text-red-700 dark:hover:text-red-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600"
              >
                <XCircle className="w-4 h-4" />
              </button>
            </>
          )}

          {file.status === "completed" && canPreview && (
            <button
              type="button"
              onClick={() => onPreview(file)}
              aria-label={`Preview ${file.name}`}
              title="Preview"
              className="p-1.5 rounded-md text-gray-700 dark:text-gray-300 hover:bg-gray-300/60 dark:hover:bg-gray-800 hover:text-blue-800 dark:hover:text-blue-400 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
            >
              <Eye className="w-4 h-4" />
            </button>
          )}

          {file.direction === "down" && file.status === "completed" && (
            <>
              {canShareFiles && (
                <button
                  type="button"
                  onClick={() => onShare(file.id)}
                  aria-label={`Share ${file.name}`}
                  title="Share"
                  className="p-1.5 rounded-md text-gray-800 dark:text-gray-200 hover:bg-gray-300/60 dark:hover:bg-gray-800 hover:text-blue-800 dark:hover:text-blue-400 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                >
                  <Share2 className="w-4 h-4" />
                </button>
              )}

              {!file.savedToDisk && (
                <button
                  type="button"
                  onClick={() => onSave(file.id)}
                  aria-label={`Download ${file.name}`}
                  title="Save file"
                  className="p-1.5 rounded-md text-gray-800 dark:text-gray-200 hover:bg-gray-300/60 dark:hover:bg-gray-800 hover:text-blue-800 dark:hover:text-blue-400 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                >
                  <Download className="w-4 h-4" />
                </button>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export default TimelineFilesListItem;
