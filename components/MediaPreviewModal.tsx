import React, {
  FC,
  Fragment,
  TouchEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Dialog,
  DialogPanel,
  DialogTitle,
  Transition,
  TransitionChild,
} from "@headlessui/react";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Share2,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { TimelineFile } from "../interfaces/call";
import formatFileSize from "../utils/formatFileSize";
import { getPreviewKind } from "../utils/fileUtils";
import FileTypeIcon from "./FileTypeIcon";

export interface PreviewableItem {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  previewUrl?: string;
  canSave?: boolean;
  canShare?: boolean;
}

interface Props {
  file: PreviewableItem | null;
  items?: PreviewableItem[];
  onSelectFile?: (item: PreviewableItem) => void;
  onClose: () => void;
  onSave?: (fileId: string) => void;
  onShare?: (fileId: string) => void;
}

export function timelineToPreviewItem(
  file: TimelineFile,
  canShareFiles = false
): PreviewableItem {
  return {
    id: file.id,
    name: file.name,
    mimeType: file.mimeType,
    size: file.size,
    previewUrl: file.previewUrl,
    canSave:
      file.direction === "down" &&
      file.status === "completed" &&
      !file.savedToDisk,
    canShare:
      canShareFiles &&
      file.direction === "down" &&
      file.status === "completed",
  };
}

const MediaPreviewModal: FC<Props> = ({
  file,
  items,
  onSelectFile,
  onClose,
  onSave,
  onShare,
}) => {
  const [textContent, setTextContent] = useState<string | null>(null);
  const [slideDir, setSlideDir] = useState<"next" | "prev" | null>(null);
  const [isZoomed, setIsZoomed] = useState(false);
  const [dragOffsetX, setDragOffsetX] = useState(0);

  const touchStartXRef = useRef<number | null>(null);
  const touchStartYRef = useRef<number | null>(null);
  const isHorizontalSwipeRef = useRef(false);
  const activeThumbRef = useRef<HTMLButtonElement | null>(null);

  const previewKind = file
    ? getPreviewKind(file.mimeType, file.name, file.size)
    : null;
  const isOpen = Boolean(file && file.previewUrl && previewKind);

  const navigableItems = useMemo(() => {
    const source = items && items.length > 0 ? items : file ? [file] : [];
    return source.filter((entry) =>
      Boolean(
        entry.previewUrl &&
          getPreviewKind(entry.mimeType, entry.name, entry.size)
      )
    );
  }, [items, file]);

  const currentIndex = useMemo(() => {
    if (!file) return -1;
    return navigableItems.findIndex((entry) => entry.id === file.id);
  }, [file, navigableItems]);

  const hasMultiple = navigableItems.length > 1 && Boolean(onSelectFile);
  const hasPrev = hasMultiple && currentIndex > 0;
  const hasNext =
    hasMultiple &&
    currentIndex >= 0 &&
    currentIndex < navigableItems.length - 1;

  const goPrev = useCallback(() => {
    if (!onSelectFile || navigableItems.length <= 1 || currentIndex < 0) return;
    const prevIdx =
      currentIndex > 0 ? currentIndex - 1 : navigableItems.length - 1;
    setSlideDir("prev");
    setIsZoomed(false);
    setDragOffsetX(0);
    onSelectFile(navigableItems[prevIdx]);
  }, [currentIndex, navigableItems, onSelectFile]);

  const goNext = useCallback(() => {
    if (!onSelectFile || navigableItems.length <= 1 || currentIndex < 0) return;
    const nextIdx =
      currentIndex < navigableItems.length - 1 ? currentIndex + 1 : 0;
    setSlideDir("next");
    setIsZoomed(false);
    setDragOffsetX(0);
    onSelectFile(navigableItems[nextIdx]);
  }, [currentIndex, navigableItems, onSelectFile]);

  const selectDirect = useCallback(
    (target: PreviewableItem, idx: number) => {
      if (!onSelectFile || target.id === file?.id) return;
      setSlideDir(idx >= currentIndex ? "next" : "prev");
      setIsZoomed(false);
      setDragOffsetX(0);
      onSelectFile(target);
    },
    [currentIndex, file?.id, onSelectFile]
  );

  // Keyboard navigation (Left/Right arrows, + / - zoom)
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft" && hasMultiple) {
        e.preventDefault();
        goPrev();
      } else if (e.key === "ArrowRight" && hasMultiple) {
        e.preventDefault();
        goNext();
      } else if (
        (e.key === "+" || e.key === "=") &&
        previewKind === "image"
      ) {
        setIsZoomed(true);
      } else if (e.key === "-" && previewKind === "image") {
        setIsZoomed(false);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [goNext, goPrev, hasMultiple, isOpen, previewKind]);

  // Keep active filmstrip thumbnail scrolled into view
  useEffect(() => {
    if (isOpen && activeThumbRef.current) {
      activeThumbRef.current.scrollIntoView({
        behavior: "smooth",
        block: "nearest",
        inline: "center",
      });
    }
  }, [isOpen, currentIndex]);

  useEffect(() => {
    if (!isOpen || previewKind !== "text" || !file?.previewUrl) {
      return;
    }

    let cancelled = false;
    void fetch(file.previewUrl)
      .then((res) => res.text())
      .then((txt) => {
        if (!cancelled) setTextContent(txt);
      })
      .catch(() => {
        if (!cancelled) setTextContent("Unable to preview text content.");
      });

    return () => {
      cancelled = true;
      setTextContent(null);
    };
  }, [isOpen, previewKind, file?.previewUrl]);

  const handleTouchStart = (e: TouchEvent<HTMLDivElement>) => {
    if (!hasMultiple || isZoomed || e.touches.length !== 1) return;
    touchStartXRef.current = e.touches[0].clientX;
    touchStartYRef.current = e.touches[0].clientY;
    isHorizontalSwipeRef.current = false;
  };

  const handleTouchMove = (e: TouchEvent<HTMLDivElement>) => {
    if (
      touchStartXRef.current === null ||
      touchStartYRef.current === null ||
      !hasMultiple ||
      isZoomed ||
      e.touches.length !== 1
    ) {
      return;
    }

    const dx = e.touches[0].clientX - touchStartXRef.current;
    const dy = e.touches[0].clientY - touchStartYRef.current;

    if (!isHorizontalSwipeRef.current) {
      if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.2) {
        isHorizontalSwipeRef.current = true;
      } else if (Math.abs(dy) > 12) {
        touchStartXRef.current = null;
        touchStartYRef.current = null;
        return;
      }
    }

    if (isHorizontalSwipeRef.current) {
      setDragOffsetX(Math.max(-140, Math.min(140, dx)));
    }
  };

  const handleTouchEnd = () => {
    if (touchStartXRef.current === null) return;
    const dx = dragOffsetX;
    touchStartXRef.current = null;
    touchStartYRef.current = null;
    isHorizontalSwipeRef.current = false;
    setDragOffsetX(0);

    if (dx <= -48) {
      goNext();
    } else if (dx >= 48) {
      goPrev();
    }
  };

  const slideAnimClass =
    slideDir === "next"
      ? "animate-slide-next"
      : slideDir === "prev"
      ? "animate-slide-prev"
      : "";

  const handleClose = () => {
    setSlideDir(null);
    setIsZoomed(false);
    setDragOffsetX(0);
    onClose();
  };

  return (
    <Transition appear show={isOpen} as={Fragment}>
      <Dialog
        as="div"
        className="relative z-50"
        autoFocus
        onClose={handleClose}
      >
        <TransitionChild
          as={Fragment}
          enter="ease-out duration-200 transition-opacity"
          enterFrom="opacity-0"
          enterTo="opacity-100"
          leave="ease-in duration-150 transition-opacity"
          leaveFrom="opacity-100"
          leaveTo="opacity-0"
        >
          <div
            className="fixed inset-0 bg-black/85 backdrop-blur-[2px]"
            aria-hidden="true"
          />
        </TransitionChild>

        <div className="fixed inset-0 overflow-y-auto">
          <div className="flex min-h-full items-center justify-center p-2 sm:p-4">
            <TransitionChild
              as={Fragment}
              enter="transition-all duration-200 ease-out"
              enterFrom="opacity-0 scale-95"
              enterTo="opacity-100 scale-100"
              leave="transition-all duration-150 ease-in"
              leaveFrom="opacity-100 scale-100"
              leaveTo="opacity-0 scale-95"
            >
              <DialogPanel className="bg-gray-200 dark:bg-gray-900 dark:text-gray-100 dark:border dark:border-gray-700 p-3 sm:p-4 rounded-xl max-w-4xl w-full shadow-2xl">
                <div className="flex items-center justify-between gap-3 pb-2.5 border-b border-gray-300 dark:border-gray-700">
                  <div className="min-w-0">
                    <DialogTitle className="truncate text-sm font-bold">
                      {file?.name}
                    </DialogTitle>
                    {file && (
                      <p className="text-xs text-gray-600 dark:text-gray-400 tabular-nums">
                        {formatFileSize(file.size)}
                        {navigableItems.length > 1 && currentIndex >= 0 && (
                          <span>
                            {" "}
                            · {currentIndex + 1} / {navigableItems.length}
                          </span>
                        )}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 flex-shrink-0">
                    {previewKind === "image" && (
                      <button
                        type="button"
                        onClick={() => setIsZoomed((z) => !z)}
                        title={isZoomed ? "Reset zoom (-)" : "Zoom image (+)"}
                        aria-label={isZoomed ? "Zoom out" : "Zoom in"}
                        className="p-1.5 rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-800 dark:text-gray-200 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                      >
                        {isZoomed ? (
                          <ZoomOut className="w-4 h-4" />
                        ) : (
                          <ZoomIn className="w-4 h-4" />
                        )}
                      </button>
                    )}

                    {file?.canShare && onShare && (
                      <button
                        type="button"
                        onClick={() => onShare(file.id)}
                        title="Share file"
                        aria-label={`Share ${file.name}`}
                        className="p-1.5 rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-800 dark:text-gray-200 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                      >
                        <Share2 className="w-4 h-4" />
                      </button>
                    )}

                    {file?.canSave && onSave && (
                      <button
                        type="button"
                        autoFocus
                        data-autofocus
                        onClick={() => onSave(file.id)}
                        className="inline-flex items-center gap-1.5 bg-blue-800 hover:bg-blue-900 dark:bg-blue-600 dark:hover:bg-blue-700 px-3 py-1.5 rounded-lg text-xs text-white transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Save
                      </button>
                    )}

                    <button
                      type="button"
                      aria-label="Close preview"
                      autoFocus={!file?.canSave}
                      data-autofocus={!file?.canSave ? true : undefined}
                      onClick={handleClose}
                      className="p-1.5 rounded-lg hover:bg-gray-300 dark:hover:bg-gray-800 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Live announcement for screen readers */}
                <div className="sr-only" aria-live="polite">
                  {file &&
                    `${file.name}${
                      navigableItems.length > 1 && currentIndex >= 0
                        ? `, item ${currentIndex + 1} of ${navigableItems.length}`
                        : ""
                    }`}
                </div>

                {file?.previewUrl && (
                  <div
                    onTouchStart={handleTouchStart}
                    onTouchMove={handleTouchMove}
                    onTouchEnd={handleTouchEnd}
                    className="relative mt-3 flex items-center justify-center rounded-lg bg-black/95 p-2 min-h-[260px] max-h-[70vh] overflow-auto select-none"
                  >
                    {hasMultiple && (
                      <button
                        type="button"
                        onClick={goPrev}
                        aria-label="Previous file"
                        title={
                          hasPrev
                            ? "Previous (Left arrow)"
                            : "Wrap to last (Left arrow)"
                        }
                        className="hidden sm:inline-flex absolute left-3 top-1/2 -translate-y-1/2 z-20 h-10 w-10 items-center justify-center rounded-full bg-black/65 hover:bg-black/85 text-white border border-white/20 shadow-lg backdrop-blur-sm transition hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                      >
                        <ChevronLeft className="w-5 h-5" />
                      </button>
                    )}

                    <div
                      key={file.id}
                      style={
                        dragOffsetX !== 0
                          ? { transform: `translateX(${dragOffsetX}px)` }
                          : undefined
                      }
                      className={`w-full flex items-center justify-center ${slideAnimClass}`}
                    >
                      {previewKind === "image" && (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img
                          src={file.previewUrl}
                          alt={file.name}
                          onClick={() => setIsZoomed((z) => !z)}
                          className={`rounded object-contain transition-transform duration-200 ${
                            isZoomed
                              ? "max-h-none max-w-none cursor-zoom-out scale-150 sm:scale-[1.75]"
                              : "max-h-[66vh] w-auto cursor-zoom-in"
                          }`}
                        />
                      )}
                      {previewKind === "video" && (
                        <video
                          src={file.previewUrl}
                          controls
                          playsInline
                          className="max-h-[66vh] w-full rounded"
                        />
                      )}
                      {previewKind === "audio" && (
                        <div className="w-full max-w-lg p-6 bg-gray-900 rounded-lg border border-gray-800">
                          <audio
                            src={file.previewUrl}
                            controls
                            className="w-full"
                          />
                        </div>
                      )}
                      {previewKind === "pdf" && (
                        <iframe
                          src={file.previewUrl}
                          title={file.name}
                          className="w-full h-[66vh] bg-white rounded"
                        />
                      )}
                      {previewKind === "text" && (
                        <pre className="w-full max-h-[66vh] overflow-auto bg-white text-gray-900 dark:bg-gray-950 dark:text-gray-100 dark:border dark:border-gray-800 p-4 rounded text-xs font-mono whitespace-pre-wrap break-words select-text">
                          {textContent ?? "Loading preview..."}
                        </pre>
                      )}
                    </div>

                    {hasMultiple && (
                      <button
                        type="button"
                        onClick={goNext}
                        aria-label="Next file"
                        title={
                          hasNext
                            ? "Next (Right arrow)"
                            : "Wrap to first (Right arrow)"
                        }
                        className="hidden sm:inline-flex absolute right-3 top-1/2 -translate-y-1/2 z-20 h-10 w-10 items-center justify-center rounded-full bg-black/65 hover:bg-black/85 text-white border border-white/20 shadow-lg backdrop-blur-sm transition hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                      >
                        <ChevronRight className="w-5 h-5" />
                      </button>
                    )}
                  </div>
                )}

                {/* Mobile prev/next buttons + Thumbnail Filmstrip */}
                {hasMultiple && (
                  <div className="mt-2.5 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={goPrev}
                      aria-label="Previous item"
                      className="sm:hidden p-2 rounded-lg bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-700 text-gray-800 dark:text-gray-100 flex-shrink-0"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>

                    <div
                      role="listbox"
                      aria-label="Preview gallery items"
                      className="flex-1 flex items-center gap-1.5 overflow-x-auto py-1 px-0.5"
                    >
                      {navigableItems.map((entry, idx) => {
                        const isActive = entry.id === file?.id;
                        const kind = getPreviewKind(
                          entry.mimeType,
                          entry.name,
                          entry.size
                        );
                        return (
                          <button
                            key={entry.id}
                            ref={isActive ? activeThumbRef : undefined}
                            type="button"
                            role="option"
                            aria-selected={isActive}
                            aria-label={`Preview ${entry.name} (${idx + 1} of ${navigableItems.length})`}
                            onClick={() => selectDirect(entry, idx)}
                            className={`relative h-12 w-12 rounded-md overflow-hidden flex-shrink-0 border-2 flex items-center justify-center transition ${
                              isActive
                                ? "border-blue-700 dark:border-blue-400 scale-105 shadow-md"
                                : "border-transparent bg-gray-300 dark:bg-gray-800 opacity-70 hover:opacity-100"
                            }`}
                          >
                            {kind === "image" && entry.previewUrl ? (
                              /* eslint-disable-next-line @next/next/no-img-element */
                              <img
                                src={entry.previewUrl}
                                alt=""
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <FileTypeIcon
                                mimeType={entry.mimeType}
                                filename={entry.name}
                              />
                            )}
                          </button>
                        );
                      })}
                    </div>

                    <button
                      type="button"
                      onClick={goNext}
                      aria-label="Next item"
                      className="sm:hidden p-2 rounded-lg bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-700 text-gray-800 dark:text-gray-100 flex-shrink-0"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </DialogPanel>
            </TransitionChild>
          </div>
        </div>
      </Dialog>
    </Transition>
  );
};

export default MediaPreviewModal;
