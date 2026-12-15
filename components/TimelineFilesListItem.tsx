import React, { FC } from "react";
import { Download, X } from "lucide-react";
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
  const roundedProgress = Math.min(100, Math.max(0, Math.round(file.progress)));

  let statusText = isUp ? "Sent" : "Received";
  if (file.status === "cancelled") statusText = "Cancelled";
  else if (file.status === "error") statusText = "Interrupted";
  else if (file.status === "transferring") {
    statusText = `${isUp ? "Sending" : "Receiving"} ${roundedProgress}%`;
  }

  return (
    <div className="rounded-lg border border-[#DDD8CD] dark:border-[#2E2D29] bg-[#EFECE5]/75 dark:bg-[#171715] px-3.5 py-3">
      <div className="flex items-center gap-3">
        {file.previewUrl ? (
          <button
            type="button"
            onClick={() => onPreview(file)}
            title="Preview image"
            className="h-10 w-10 rounded-lg overflow-hidden border border-[#CFCAC0] dark:border-[#34332E] flex-shrink-0 bg-[#1D1C1A] hover:opacity-85 transition"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={file.previewUrl}
              alt={file.name}
              className="h-full w-full object-cover"
            />
          </button>
        ) : (
          <FileTypeIcon mimeType={file.mimeType} filename={file.name} />
        )}

        <div className="flex-1 min-w-0">
          <p
            title={file.relativePath}
            className="truncate text-sm font-medium"
          >
            {file.name}
          </p>
          <p className="mt-0.5 text-xs text-[#5C5952] dark:text-[#A5A096] tabular-nums truncate">
            <span>{formatFileSize(file.size)}</span>
            <span className="mx-1.5">·</span>
            <span
              className={
                file.status === "error"
                  ? "text-rose-600 dark:text-rose-400"
                  : file.status === "completed" && !isUp
                  ? "text-[#275D48] dark:text-emerald-400 font-medium"
                  : ""
              }
            >
              {statusText}
            </span>
            {file.status === "transferring" && file.speedBps > 0 && (
              <span>
                {" "}
                · {formatSpeed(file.speedBps)}
                {file.etaSeconds ? ` · ${formatEta(file.etaSeconds)}` : ""}
              </span>
            )}
          </p>
        </div>

        {file.status === "transferring" && (
          <button
            type="button"
            onClick={() =>
              isUp ? onStopSending(file.id) : onStopReceiving(file.id)
            }
            aria-label={`Cancel ${file.name}`}
            title="Cancel"
            className="rounded-lg p-1.5 text-[#6E6A61] hover:bg-[#E2DFD5] dark:hover:bg-[#292824] hover:text-rose-600 transition flex-shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        )}

        {file.direction === "down" && file.status === "completed" && (
          <button
            type="button"
            onClick={() => onSave(file.id)}
            aria-label={`Save ${file.name}`}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#275D48] hover:bg-[#1E4B3A] px-3 py-1.5 text-xs font-medium text-white transition flex-shrink-0"
          >
            <Download className="h-3.5 w-3.5" />
            Save
          </button>
        )}
      </div>

      {file.status === "transferring" && (
        <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-[#DDD8CD] dark:bg-[#2A2925]">
          <div
            className="h-full rounded-full bg-[#275D48] dark:bg-emerald-400 transition-[width] duration-150 ease-out"
            style={{ width: `${roundedProgress}%` }}
          />
        </div>
      )}
    </div>
  );
};

export default TimelineFilesListItem;
