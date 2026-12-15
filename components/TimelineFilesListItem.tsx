import React, { FC } from "react";
import {
  AlertTriangle,
  Download,
  Eye,
  Pause,
  Play,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { TimelineFile } from "../interfaces/call";
import formatFileSize, { formatEta, formatSpeed } from "../utils/formatFileSize";
import { getPreviewKind } from "../utils/fileUtils";
import FileTypeIcon from "./FileTypeIcon";

interface Props {
  file: TimelineFile;
  onPause: (fileId: string) => void;
  onResume: (fileId: string) => void;
  onStopSending: (fileId: string) => void;
  onStopReceiving: (fileId: string) => void;
  onSave: (fileId: string) => void;
  onPreview: (file: TimelineFile) => void;
}

const TimelineFilesListItem: FC<Props> = ({
  file,
  onPause,
  onResume,
  onSave,
  onStopReceiving,
  onStopSending,
  onPreview,
}) => {
  const isUp = file.direction === "up";
  const transportStatus = isUp ? "Sent" : "Received";
  const roundedProgress = Math.min(100, Math.max(0, Math.round(file.progress)));
  const previewKind = getPreviewKind(file.mimeType, file.name, file.size);
  const canPreview = Boolean(previewKind && file.previewUrl);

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

  return (
    <div className="w-full border shadow rounded-lg bg-slate-100 mb-2.5 overflow-hidden">
      <div className="flex justify-between items-center p-4 border-b border-gray-200">
        {previewKind === "image" && file.previewUrl ? (
          <button
            type="button"
            onClick={() => onPreview(file)}
            title="Preview image"
            className="w-9 h-9 rounded-md overflow-hidden border border-gray-300 flex-shrink-0 bg-black hover:opacity-85 transition"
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

        <div className="ml-3 min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <p
              title={file.relativePath}
              className="text-sm overflow-hidden text-ellipsis whitespace-nowrap"
            >
              {file.name}
            </p>
            {file.status === "completed" && file.integrity === "verified" && (
              <span
                title="SHA-256 verified"
                className="text-green-700 flex-shrink-0"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
              </span>
            )}
            {file.status === "completed" && file.integrity === "mismatch" && (
              <span
                title="Checksum mismatch"
                className="text-amber-600 flex-shrink-0"
              >
                <AlertTriangle className="w-3.5 h-3.5" />
              </span>
            )}
          </div>

          {file.relativePath !== file.name && (
            <p className="text-xs text-gray-500 truncate">
              {file.relativePath}
            </p>
          )}
        </div>

        <small className="ml-2 flex-shrink-0">
          {formatFileSize(file.size)}
        </small>
      </div>

      {(file.status === "transferring" || file.status === "paused") && (
        <div className="w-full h-1 bg-gray-300">
          <div
            className={`h-full transition-[width] duration-150 ease-out ${
              file.status === "paused" ? "bg-amber-600" : "bg-blue-800"
            }`}
            style={{ width: `${roundedProgress}%` }}
          />
        </div>
      )}

      <div className="p-2 px-3 flex justify-between items-center bg-gray-200 min-h-[2.25rem]">
        <small className="text-gray-700">{statusText()}</small>

        <div className="flex items-center gap-2">
          {file.status === "transferring" && (
            <>
              <button
                type="button"
                onClick={() => onPause(file.id)}
                aria-label={`Pause ${file.name}`}
                title="Pause"
                className="text-gray-700 hover:text-blue-800 transition"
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
                className="text-gray-700 hover:text-red-700 transition"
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
                className="text-gray-700 hover:text-blue-800 transition"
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
                className="text-gray-700 hover:text-red-700 transition"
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
              className="text-gray-700 hover:text-blue-800 transition"
            >
              <Eye className="w-4 h-4" />
            </button>
          )}

          {file.direction === "down" &&
            file.status === "completed" &&
            !file.savedToDisk && (
              <button
                type="button"
                onClick={() => onSave(file.id)}
                aria-label={`Download ${file.name}`}
                title="Save file"
                className="text-gray-800 hover:text-blue-800 transition"
              >
                <Download className="w-4 h-4" />
              </button>
            )}
        </div>
      </div>
    </div>
  );
};

export default TimelineFilesListItem;
