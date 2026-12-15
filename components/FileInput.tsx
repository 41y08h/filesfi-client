import React, { DragEventHandler, FC, useRef, useState } from "react";
import { FileUp, FolderUp } from "lucide-react";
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
        backgroundColor: "#cecdcd",
      }}
      className={`border border-gray-300 text-white flex-1 overflow-hidden rounded-lg flex flex-col justify-center items-center mt-4 md:mt-0 md:ml-4 relative ${isDragging ? "ring-2 ring-blue-800" : ""
        }`}
    >
      <div
        className={`w-full h-full py-6 px-4 flex flex-col items-center justify-center text-center transition-colors ${isDragging ? "bg-black/55" : "bg-black/35"
          }`}
      >
        <p className="text-sm font-medium drop-shadow-sm">
          {isDragging ? "Release files here" : "Select or drop files here"}
        </p>

        <div className="mt-3 flex items-center gap-2">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 bg-gray-900/90 hover:bg-gray-900 text-white px-3 py-1.5 rounded-md text-xs transition"
          >
            <FileUp className="w-3.5 h-3.5" />
            Files
          </button>
          <button
            type="button"
            onClick={() => folderInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 bg-white/90 hover:bg-white text-gray-900 px-3 py-1.5 rounded-md text-xs font-medium transition"
          >
            <FolderUp className="w-3.5 h-3.5" />
            Folder
          </button>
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
