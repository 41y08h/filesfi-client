import React, { DragEventHandler, FC, useRef, useState } from "react";
import { FileUp, FolderUp, UploadCloud } from "lucide-react";
import { SelectedFileEntry } from "../interfaces/call";
import {
  extractFilesFromDataTransfer,
  normalizeSelectedFiles,
} from "../utils/fileUtils";

interface Props {
  onSelect: (entries: SelectedFileEntry[]) => void;
}

const FileInput: FC<Props> = ({ onSelect }) => {
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);

  const handleDragOver: DragEventHandler<HTMLDivElement> = (event) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDragging(true);
  };

  const handleDragLeave: DragEventHandler<HTMLDivElement> = (event) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDragging(false);
  };

  const handleDrop: DragEventHandler<HTMLDivElement> = async (event) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDragging(false);
    const entries = await extractFilesFromDataTransfer(event.dataTransfer);
    if (entries.length > 0) {
      onSelect(entries);
    }
  };

  return (
    <div
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      style={{
        backgroundImage: "url(/trees.webp)",
        backgroundPosition: "center bottom",
        backgroundSize: "cover",
      }}
      className={`relative overflow-hidden rounded-xl border transition-all ${
        isDragging
          ? "border-[#347A5E] ring-2 ring-[#347A5E]/40"
          : "border-[#CFCAC0] dark:border-[#2E2D29]"
      }`}
    >
      <div
        className={`px-5 py-7 transition-colors ${
          isDragging
            ? "bg-[#192E24]/75"
            : "bg-gradient-to-r from-[#1A1C19]/75 via-[#1A1C19]/65 to-[#1A1C19]/75"
        }`}
      >
        <div className="flex flex-col sm:flex-row items-center justify-between gap-4 text-white">
          <div className="flex items-center gap-3.5 text-center sm:text-left flex-col sm:flex-row">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-white/15 border border-white/20">
              <UploadCloud className="h-5 w-5" />
            </div>
            <div>
              <p className="text-base font-semibold tracking-tight">
                {isDragging
                  ? "Drop to send"
                  : "Drop files or folders here"}
              </p>
              <p className="text-xs text-white/80">
                Sent directly from your device to theirs
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-shrink-0">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#275D48] hover:bg-[#1E4B3A] border border-white/15 px-3.5 py-2 text-xs font-medium text-white shadow-sm transition"
            >
              <FileUp className="h-3.5 w-3.5" />
              Select files
            </button>
            <button
              type="button"
              onClick={() => folderInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-white/15 hover:bg-white/25 border border-white/25 px-3.5 py-2 text-xs font-medium text-white transition"
            >
              <FolderUp className="h-3.5 w-3.5" />
              Select folder
            </button>
          </div>
        </div>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) {
            onSelect(normalizeSelectedFiles(e.target.files));
          }
          e.target.value = "";
        }}
      />
      <input
        ref={folderInputRef}
        type="file"
        multiple
        {...({ webkitdirectory: "", directory: "" } as Record<string, string>)}
        className="hidden"
        onChange={(e) => {
          if (e.target.files?.length) {
            onSelect(normalizeSelectedFiles(e.target.files));
          }
          e.target.value = "";
        }}
      />
    </div>
  );
};

export default FileInput;
