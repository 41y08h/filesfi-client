import React, { DragEventHandler, FC, useMemo, useState } from "react";
import { Eye, PackageCheck, Send, Trash2, X } from "lucide-react";
import { SelectedFileEntry } from "../interfaces/call";
import formatFileSize from "../utils/formatFileSize";
import { getPreviewKind, INTERNAL_FILE_MIME } from "../utils/fileUtils";
import FileTypeIcon from "./FileTypeIcon";

interface Props {
  stagedFiles: SelectedFileEntry[];
  isBusy: boolean;
  isConnected: boolean;
  peerLabel?: string;
  keepAfterSend: boolean;
  onToggleKeepAfterSend: (enabled: boolean) => void;
  onRemove: (id: string) => void;
  onClear: () => void;
  onSend: () => void;
  onDropInternalFile?: (fileId: string) => void;
  onPreviewStaged?: (entry: SelectedFileEntry) => void;
}

const StagedFilesTray: FC<Props> = ({
  stagedFiles,
  isBusy,
  isConnected,
  peerLabel,
  keepAfterSend,
  onToggleKeepAfterSend,
  onRemove,
  onClear,
  onSend,
  onDropInternalFile,
  onPreviewStaged,
}) => {
  const [isDragOver, setIsDragOver] = useState(false);
  const totalBytes = useMemo(
    () => stagedFiles.reduce((sum, entry) => sum + entry.file.size, 0),
    [stagedFiles]
  );

  if (stagedFiles.length === 0) return null;

  const handleDragOver: DragEventHandler<HTMLDivElement> = (event) => {
    if (!event.dataTransfer.types.includes(INTERNAL_FILE_MIME)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    setIsDragOver(true);
  };

  const handleDragLeave: DragEventHandler<HTMLDivElement> = (event) => {
    if (
      event.relatedTarget &&
      event.currentTarget.contains(event.relatedTarget as Node)
    ) {
      return;
    }
    setIsDragOver(false);
  };

  const handleDrop: DragEventHandler<HTMLDivElement> = (event) => {
    const internalId = event.dataTransfer.getData(INTERNAL_FILE_MIME);
    setIsDragOver(false);
    if (!internalId || !onDropInternalFile) return;
    event.preventDefault();
    event.stopPropagation();
    onDropInternalFile(internalId);
  };

  return (
    <div
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className="relative z-20"
    >
      <div
        className={`animate-fade-slide-up bg-white/70 dark:bg-gray-900/70 backdrop-blur-md border rounded-xl overflow-hidden shadow-[0_6px_24px_rgba(0,0,0,0.08)] transition-all ${
          isDragOver
            ? "border-blue-600 dark:border-blue-400 ring-2 ring-blue-500/40"
            : "border-white/65 dark:border-white/10"
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 bg-gray-900/90 dark:bg-gray-950/90 text-white border-b border-white/10">
          <div className="flex items-center gap-2 min-w-0">
            <PackageCheck className="w-4 h-4 flex-shrink-0" />
            <span className="text-xs sm:text-sm font-light tabular-nums truncate">
              Selected · {stagedFiles.length}{" "}
              {stagedFiles.length === 1 ? "file" : "files"} (
              {formatFileSize(totalBytes)})
            </span>
          </div>

          <div className="flex items-center gap-2 flex-shrink-0">
            <button
              type="button"
              onClick={onClear}
              className="pressable text-xs text-gray-300 hover:text-white inline-flex items-center gap-1 rounded px-1.5 py-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Clear
            </button>

            {isConnected && (
              <button
                type="button"
                disabled={isBusy}
                onClick={onSend}
                className="pressable inline-flex items-center gap-1.5 bg-blue-700 hover:bg-blue-600 dark:bg-blue-600 dark:hover:bg-blue-500 disabled:opacity-60 text-white px-3 py-1 rounded text-xs font-medium"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Send{peerLabel ? ` to ${peerLabel}` : ""}</span>
              </button>
            )}
          </div>
        </div>

        <ul className="max-h-48 overflow-y-auto divide-y divide-black/5 dark:divide-white/10 px-3">
          {stagedFiles.map((entry, idx) => {
            const kind = getPreviewKind(
              entry.file.type,
              entry.file.name,
              entry.file.size
            );
            const canPreview = Boolean(
              kind && entry.previewUrl && onPreviewStaged
            );

            return (
              <li
                key={entry.id}
                style={{ animationDelay: `${Math.min(idx * 25, 200)}ms` }}
                className="animate-fade-slide-up flex items-center justify-between gap-2 py-2 rounded transition-colors hover:bg-white/50 dark:hover:bg-gray-900/35"
              >
                <div className="flex items-center min-w-0 flex-1">
                  {kind === "image" && entry.previewUrl ? (
                    <button
                      type="button"
                      onClick={() => onPreviewStaged?.(entry)}
                      title={`Preview ${entry.file.name}`}
                      aria-label={`Preview ${entry.file.name}`}
                      className="w-9 h-9 rounded-md overflow-hidden border border-gray-300 dark:border-gray-600 flex-shrink-0 bg-black hover:scale-105 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={entry.previewUrl}
                        alt={entry.file.name}
                        className="w-full h-full object-cover"
                      />
                    </button>
                  ) : canPreview ? (
                    <button
                      type="button"
                      onClick={() => onPreviewStaged?.(entry)}
                      title={`Preview ${entry.file.name}`}
                      aria-label={`Preview ${entry.file.name}`}
                      className="rounded p-1 -m-1 hover:bg-gray-200 dark:hover:bg-gray-700 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 flex-shrink-0"
                    >
                      <FileTypeIcon
                        mimeType={entry.file.type}
                        filename={entry.file.name}
                      />
                    </button>
                  ) : (
                    <FileTypeIcon
                      mimeType={entry.file.type}
                      filename={entry.file.name}
                    />
                  )}

                  <div className="ml-2.5 min-w-0">
                    {canPreview ? (
                      <button
                        type="button"
                        onClick={() => onPreviewStaged?.(entry)}
                        title={entry.relativePath}
                        className="text-xs sm:text-sm text-left text-gray-900 dark:text-gray-100 hover:text-blue-800 dark:hover:text-blue-400 hover:underline truncate block max-w-full rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                      >
                        {entry.file.name}
                      </button>
                    ) : (
                      <p
                        title={entry.relativePath}
                        className="text-xs sm:text-sm text-gray-900 dark:text-gray-100 truncate"
                      >
                        {entry.file.name}
                      </p>
                    )}
                    {entry.relativePath !== entry.file.name && (
                      <p className="text-[11px] text-gray-500 dark:text-gray-400 truncate">
                        {entry.relativePath}
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-1.5 flex-shrink-0">
                  <span className="text-[11px] text-gray-600 dark:text-gray-400 tabular-nums whitespace-nowrap">
                    {formatFileSize(entry.file.size)}
                  </span>
                  {canPreview && (
                    <button
                      type="button"
                      onClick={() => onPreviewStaged?.(entry)}
                      aria-label={`Preview ${entry.file.name}`}
                      title="Preview"
                      className="text-gray-500 hover:text-blue-800 dark:text-gray-400 dark:hover:text-blue-400 p-1 rounded transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                    >
                      <Eye className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onRemove(entry.id)}
                    aria-label={`Remove ${entry.file.name}`}
                    className="text-gray-400 hover:text-red-600 dark:hover:text-red-400 p-1 rounded transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-600"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>

        <div className="px-3 py-1.5 bg-white/35 dark:bg-gray-950/40 border-t border-black/5 dark:border-white/10 flex items-center justify-between gap-2 text-[11px] text-gray-700 dark:text-gray-300">
          <label
            title="Keep selected files ready so you can send the same batch to more recipients"
            className="inline-flex items-center gap-1.5 cursor-pointer select-none hover:text-gray-900 dark:hover:text-gray-100"
          >
            <input
              type="checkbox"
              checked={keepAfterSend}
              onChange={(e) => onToggleKeepAfterSend(e.target.checked)}
              className="rounded accent-blue-800 dark:accent-blue-500 cursor-pointer"
            />
            <span>Keep files after sending</span>
          </label>
        </div>
      </div>
    </div>
  );
};

export default StagedFilesTray;
