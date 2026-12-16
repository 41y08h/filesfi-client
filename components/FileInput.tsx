import React, {
  DragEventHandler,
  FC,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { Camera, ClipboardPaste, FileUp, FolderUp } from "lucide-react";
import toast from "react-hot-toast";
import { SelectedFileEntry } from "../interfaces/call";
import {
  extractFilesFromDataTransfer,
  normalizeSelectedFiles,
  readClipboardPayload,
} from "../utils/fileUtils";

interface Props {
  onSelect: (entries: SelectedFileEntry[]) => void;
  onPasteText?: (text: string) => void;
  onOpenCapture?: () => void;
  onPickFiles?: () => void;
  onPickFolder?: () => void;
  compact?: boolean;
  label?: string;
}

const FileInput: FC<Props> = ({
  onSelect,
  onPasteText,
  onOpenCapture,
  onPickFiles,
  onPickFolder,
  compact = false,
  label,
}) => {
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);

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
        backgroundColor: "#cecdcd",
      }}
      className={`border border-gray-300 dark:border-gray-700 text-white flex-1 min-w-0 ${
        compact ? "min-h-[92px]" : "min-h-[126px]"
      } overflow-hidden rounded-lg flex flex-col justify-center items-center relative ${
        isDragging ? "ring-2 ring-blue-800 dark:ring-blue-500" : ""
      }`}
    >
      {/* Absolute inset-0 guarantees full height coverage even when parent uses min-height in flex-col on Android */}
      <div
        aria-hidden="true"
        className={`absolute inset-0 pointer-events-none transition-colors ${
          isDragging ? "bg-black/60" : "bg-black/40 dark:bg-black/50"
        }`}
      />

      <div
        className={`relative z-10 w-full ${
          compact ? "py-3.5 px-3" : "py-6 px-4"
        } flex flex-col items-center justify-center text-center`}
      >
        <p className="text-sm font-medium drop-shadow-sm">
          {isDragging
            ? "Release files here"
            : label || "Select or drop files here"}
        </p>

        <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            onClick={() =>
              onPickFiles ? onPickFiles() : openPicker(fileInputRef.current)
            }
            className="inline-flex items-center gap-1.5 bg-gray-900/90 hover:bg-gray-900 text-white px-3 py-1.5 rounded-md text-xs transition"
          >
            <FileUp className="w-3.5 h-3.5" />
            Files
          </button>
          <button
            type="button"
            onClick={() =>
              onPickFolder ? onPickFolder() : openPicker(folderInputRef.current)
            }
            className="inline-flex items-center gap-1.5 bg-white/90 hover:bg-white text-gray-900 px-3 py-1.5 rounded-md text-xs font-medium transition"
          >
            <FolderUp className="w-3.5 h-3.5" />
            Folder
          </button>
          <button
            type="button"
            onClick={() => void handlePasteClipboard()}
            title="Paste image or text from clipboard"
            className="inline-flex items-center gap-1.5 bg-white/90 hover:bg-white text-gray-900 px-3 py-1.5 rounded-md text-xs font-medium transition"
          >
            <ClipboardPaste className="w-3.5 h-3.5" />
            Paste
          </button>
          {onOpenCapture && (
            <button
              type="button"
              onClick={onOpenCapture}
              className="inline-flex items-center gap-1.5 bg-blue-800/95 hover:bg-blue-900 dark:bg-blue-600/95 dark:hover:bg-blue-700 text-white px-3 py-1.5 rounded-md text-xs font-medium transition"
            >
              <Camera className="w-3.5 h-3.5" />
              Camera / Voice
            </button>
          )}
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
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="sr-only"
        onChange={(e) => processInputFiles(e.target.files)}
      />
    </div>
  );
};

export default FileInput;
