import React, { FC } from "react";
import { Download, XCircle } from "lucide-react";
import { TimelineFile } from "../interfaces/call";
import formatFileSize, { formatEta, formatSpeed } from "../utils/formatFileSize";
import FileTypeIcon from "./FileTypeIcon";

interface Props {
  file: TimelineFile;
  onStopSending: (fileId: string) => void;
  onStopReceiving: (fileId: string) => void;
  onSave: (fileId: string) => void;
  onPreview: (file: TimelineFile) => void;
}

const TimelineFilesListItem: FC<Props> = ({
  file,
  onSave,
  onStopReceiving,
  onStopSending,
  onPreview,
}) => {
  const isUp = file.direction === "up";
  const transportStatus = isUp ? "Sent" : "Received";
  const roundedProgress = Math.min(100, Math.max(0, Math.round(file.progress)));

  return (
    <div className="w-full border shadow rounded-lg bg-slate-100 mb-2.5 overflow-hidden">
      <div className="flex justify-between items-center p-4 border-b border-gray-200">
        {file.previewUrl ? (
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
          <p
            title={file.relativePath}
            className="text-sm overflow-hidden text-ellipsis whitespace-nowrap"
          >
            {file.name}
          </p>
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

      {file.status === "transferring" && (
        <div className="w-full h-1 bg-gray-300">
          <div
            className="h-full bg-blue-800 transition-[width] duration-150 ease-out"
            style={{ width: `${roundedProgress}%` }}
          />
        </div>
      )}

      <div className="p-2 px-3 flex justify-between items-center bg-gray-200 min-h-[2.25rem]">
        <small className="text-gray-700">
          {file.status === "cancelled"
            ? "Cancelled"
            : file.status === "error"
            ? "Interrupted"
            : file.status === "transferring"
            ? `${roundedProgress}% ${transportStatus}${
                file.speedBps > 0 ? ` · ${formatSpeed(file.speedBps)}` : ""
              }${file.etaSeconds ? ` · ${formatEta(file.etaSeconds)}` : ""}`
            : transportStatus}
        </small>

        <div>
          {file.status === "transferring" ? (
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
          ) : (
            file.direction === "down" &&
            file.status === "completed" && (
              <button
                type="button"
                onClick={() => onSave(file.id)}
                aria-label={`Download ${file.name}`}
                title="Save file"
                className="text-gray-800 hover:text-blue-800 transition"
              >
                <Download className="w-4 h-4" />
              </button>
            )
          )}
        </div>
      </div>
    </div>
  );
};

export default TimelineFilesListItem;
