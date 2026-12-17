import React, {
  DragEventHandler,
  FC,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { ClipboardPaste, FileUp, FolderUp, UploadCloud } from "lucide-react";
import toast from "react-hot-toast";
import { SelectedFileEntry } from "../interfaces/call";
import {
  extractFilesFromDataTransfer,
  INTERNAL_FILE_MIME,
  normalizeSelectedFiles,
  readClipboardPayload,
} from "../utils/fileUtils";

interface Props {
  onSelect: (entries: SelectedFileEntry[]) => void;
  onDropInternalFile?: (fileId: string) => void;
  onPasteText?: (text: string) => void;
  onPickFiles?: () => void;
  onPickFolder?: () => void;
  compact?: boolean;
  label?: string;
}

const FileInput: FC<Props> = ({
  onSelect,
  onDropInternalFile,
  onPasteText,
  onPickFiles,
  onPickFolder,
  compact = false,
  label,
}) => {
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);

  const activeInputRef = useRef<HTMLInputElement | null>(null);
  const handledListsRef = useRef<WeakSet<FileList>>(new WeakSet());

  const processInputFiles = useCallback(
    (fileList: FileList | null) => {
      if (!fileList || fileList.length === 0) return;
      if (handledListsRef.current.has(fileList)) return;
      handledListsRef.current.add(fileList);
      activeInputRef.current = null;
      onSelect(normalizeSelectedFiles(fileList));
    },
    [onSelect]
  );

  // Android fallback: some mobile browsers return from an external Camera app
  // with input.files populated without reliably firing input.onchange.
  useEffect(() => {
    let timerId: number | null = null;

    const checkPendingInput = () => {
      if (document.hidden) return;
      const input = activeInputRef.current;
      if (!input) return;

      if (timerId !== null) window.clearTimeout(timerId);
      timerId = window.setTimeout(() => {
        if (
          activeInputRef.current === input &&
          input.files &&
          input.files.length > 0
        ) {
          processInputFiles(input.files);
        }
      }, 350);
    };

    window.addEventListener("focus", checkPendingInput);
    document.addEventListener("visibilitychange", checkPendingInput);

    return () => {
      if (timerId !== null) window.clearTimeout(timerId);
      window.removeEventListener("focus", checkPendingInput);
      document.removeEventListener("visibilitychange", checkPendingInput);
    };
  }, [processInputFiles]);

  const openPicker = (input: HTMLInputElement | null) => {
    if (!input) return;
    input.value = "";
    activeInputRef.current = input;
    input.click();
  };

  const handlePasteClipboard = async () => {
    const payload = await readClipboardPayload();
    if (payload.entries.length > 0) {
      onSelect(payload.entries);
      return;
    }
    if (payload.text) {
      if (
        payload.text.length < 200 &&
        !payload.text.includes("\n") &&
        onPasteText
      ) {
        onPasteText(payload.text);
        return;
      }
      const stamp = new Date().toISOString().slice(11, 19).replace(/:/g, "");
      const txtFile = new File([payload.text], `pasted-note-${stamp}.txt`, {
        type: "text/plain",
      });
      onSelect(normalizeSelectedFiles([txtFile]));
      return;
    }
    if (payload.error === "denied") {
      toast.error("Allow clipboard permission or press Ctrl+V");
    } else if (payload.error === "unavailable") {
      toast.error("Clipboard button needs HTTPS/localhost — use Ctrl+V");
    } else {
      toast("Clipboard is empty");
    }
  };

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

    const internalFileId = event.dataTransfer.getData(INTERNAL_FILE_MIME);
    if (internalFileId && onDropInternalFile) {
      onDropInternalFile(internalFileId);
      return;
    }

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
      className={`border border-dashed text-gray-900 dark:text-gray-100 flex-1 min-w-0 ${
        compact ? "min-h-[86px]" : "min-h-[116px]"
      } overflow-hidden rounded-xl flex flex-col justify-center items-center relative backdrop-blur-md shadow-[0_6px_24px_rgba(0,0,0,0.08)] transition-all duration-200 ease-out ${
        isDragging
          ? "border-blue-600 dark:border-blue-400 bg-blue-50/85 dark:bg-blue-950/75 scale-[1.01] shadow-xl"
          : "border-gray-400/55 dark:border-white/20 bg-white/70 dark:bg-gray-900/70 hover:border-blue-500/60 dark:hover:border-blue-400/50"
      }`}
    >
      <div
        className={`relative z-10 w-full ${
          compact ? "py-3 px-3" : "py-4 px-4"
        } flex flex-col items-center justify-center text-center`}
      >
        <div className="flex items-center gap-2">
          <UploadCloud
            className={`w-4 h-4 transition-transform duration-200 ${
              isDragging
                ? "scale-110 text-blue-700 dark:text-blue-300"
                : "text-blue-800 dark:text-blue-400"
            }`}
          />
          <p
            className={`text-sm font-medium transition-transform duration-200 ${
              isDragging ? "scale-105 text-blue-800 dark:text-blue-200" : ""
            }`}
          >
            {isDragging
              ? "Release files here"
              : label || "Drop files or choose"}
          </p>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            onClick={() =>
              onPickFiles ? onPickFiles() : openPicker(fileInputRef.current)
            }
            className="pressable group inline-flex items-center gap-1.5 bg-blue-800 hover:bg-blue-900 dark:bg-blue-600 dark:hover:bg-blue-700 text-white px-3.5 py-1.5 rounded-lg text-xs font-medium shadow-sm"
          >
            <FileUp className="w-3.5 h-3.5 transition-transform duration-150 group-hover:-translate-y-0.5" />
            Files
          </button>
          <button
            type="button"
            onClick={() =>
              onPickFolder ? onPickFolder() : openPicker(folderInputRef.current)
            }
            className="pressable group inline-flex items-center gap-1.5 bg-white/80 hover:bg-white dark:bg-gray-800/80 dark:hover:bg-gray-800 border border-black/10 dark:border-white/15 text-gray-800 dark:text-gray-100 px-3 py-1.5 rounded-lg text-xs font-medium shadow-sm"
          >
            <FolderUp className="w-3.5 h-3.5 transition-transform duration-150 group-hover:-translate-y-0.5" />
            Folder
          </button>
          <button
            type="button"
            onClick={() => void handlePasteClipboard()}
            title="Paste image or text from clipboard"
            className="pressable group inline-flex items-center gap-1.5 bg-white/80 hover:bg-white dark:bg-gray-800/80 dark:hover:bg-gray-800 border border-black/10 dark:border-white/15 text-gray-800 dark:text-gray-100 px-3 py-1.5 rounded-lg text-xs font-medium shadow-sm"
          >
            <ClipboardPaste className="w-3.5 h-3.5 transition-transform duration-150 group-hover:-translate-y-0.5" />
            Paste
          </button>
        </div>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        multiple
        className="sr-only"
        onChange={(e) => processInputFiles(e.target.files)}
      />
      <input
        ref={folderInputRef}
        type="file"
        multiple
        {...({ webkitdirectory: "", directory: "" } as Record<string, string>)}
        className="sr-only"
        onChange={(e) => processInputFiles(e.target.files)}
      />
    </div>
  );
};

export default FileInput;
