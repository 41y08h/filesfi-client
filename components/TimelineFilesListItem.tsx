import React, { FC } from "react";
import {
  AlertTriangle,
  Download,
  Eye,
  Pause,
  Play,
  Share2,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { TimelineFile } from "../interfaces/call";
import formatFileSize, { formatEta, formatSpeed } from "../utils/formatFileSize";
import { getPreviewKind } from "../utils/fileUtils";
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
  const isUp = file.direction === "up";
  const transportStatus = isUp ? "Sent" : "Received";
  const roundedProgress = Math.min(100, Math.max(0, Math.round(file.progress)));
  const previewKind = getPreviewKind(file.mimeType, file.name, file.size);
  const canPreview = Boolean(previewKind && file.previewUrl);
  const isSelectable =
    showSelect && !isUp && file.status === "completed" && !file.savedToDisk;

  const statusText = () => {
    if (file.status === "cancelled") return "Cancelled";
    if (file.status === "error") return "Interrupted";
    if (file.status === "paused") {
      return file.pausedBy === "peer"
        ? `Paused by peer (${roundedProgress}%)`
        : `Paused (${roundedProgress}%)`;
    }
    if (file.status === "transferring") {
      const speed = file.speedBps > 0 ? ` · ${formatSpeed(file.speedBps)}` : "";
      const eta = file.etaSeconds ? ` · ${formatEta(file.etaSeconds)}` : "";
      return `${roundedProgress}% ${transportStatus}${speed}${eta}`;
    }
    return file.savedToDisk ? "Saved to folder" : transportStatus;
  };

  const isActiveProgress =
    file.status === "transferring" || file.status === "paused";

  return (
    <div className="w-full border border-gray-300 dark:border-gray-700 shadow-sm rounded-lg bg-slate-100 dark:bg-gray-800 mb-2.5 overflow-hidden">
      <div className="flex justify-between items-center gap-3 p-3.5 border-b border-gray-200 dark:border-gray-700">
        {isSelectable && (
          <input
            type="checkbox"
            checked={isSelected}
            onChange={() => onToggleSelect(file.id)}
            aria-label={`Select ${file.name}`}
            className="rounded accent-blue-800 dark:accent-blue-500 cursor-pointer flex-shrink-0"
          />
        )}

        {previewKind === "image" && file.previewUrl ? (
          <button
            type="button"
            onClick={() => onPreview(file)}
            title="Preview image"
            className="w-9 h-9 rounded-md overflow-hidden border border-gray-300 dark:border-gray-600 flex-shrink-0 bg-black hover:opacity-85 transition"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={file.previewUrl}
              alt={file.name}
              className="w-full h-full object-cover"
            />
          </button>
        ) : (
          <FileTypeIcon mimeType={file.mimeType} filename={file.name} />
        )}

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 min-w-0">
            <p
              title={file.relativePath}
              className="text-sm truncate text-gray-900 dark:text-gray-100"
            >
              {file.name}
            </p>
            {file.status === "completed" && file.integrity === "verified" && (
              <span
                title="SHA-256 verified"
                className="text-green-700 dark:text-emerald-400 flex-shrink-0"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
              </span>
            )}
            {file.status === "completed" && file.integrity === "mismatch" && (
              <span
                title="Checksum mismatch"
                className="text-amber-600 dark:text-amber-400 flex-shrink-0"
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
            className={`h-full transition-[width] duration-150 ease-out ${
              file.status === "paused"
                ? "bg-amber-600 dark:bg-amber-500"
                : "bg-blue-800 dark:bg-blue-500"
            }`}
            style={{ width: `${roundedProgress}%` }}
          />
        )}
      </div>

      <div className="px-3 flex justify-between items-center gap-3 bg-gray-200 dark:bg-gray-900/70 h-9">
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
                className="text-gray-700 dark:text-gray-300 hover:text-blue-800 dark:hover:text-blue-400 transition"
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
                className="text-gray-700 dark:text-gray-300 hover:text-red-700 dark:hover:text-red-400 transition"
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
                className="text-gray-700 dark:text-gray-300 hover:text-blue-800 dark:hover:text-blue-400 transition"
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
                className="text-gray-700 dark:text-gray-300 hover:text-red-700 dark:hover:text-red-400 transition"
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
              className="text-gray-700 dark:text-gray-300 hover:text-blue-800 dark:hover:text-blue-400 transition"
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
                  className="text-gray-800 dark:text-gray-200 hover:text-blue-800 dark:hover:text-blue-400 transition"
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
                  className="text-gray-800 dark:text-gray-200 hover:text-blue-800 dark:hover:text-blue-400 transition"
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
