import React, {
  FC,
  Fragment,
  PointerEvent,
  TouchEvent,
  WheelEvent,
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
  Eye,
  EyeOff,
  Maximize2,
  Minimize2,
  RotateCcw,
  RotateCw,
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

const MIN_ZOOM = 1;
const MAX_ZOOM = 4;

function clampZoom(z: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Number(z.toFixed(2))));
}

function getTouchDistance(touches: React.TouchList): number {
  if (touches.length < 2) return 0;
  const dx = touches[0].clientX - touches[1].clientX;
  const dy = touches[0].clientY - touches[1].clientY;
  return Math.hypot(dx, dy);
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
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [rotation, setRotation] = useState(0);
  const [showChrome, setShowChrome] = useState(true);
  const [isNativeFullscreen, setIsNativeFullscreen] = useState(false);
  const [isPanning, setIsPanning] = useState(false);
  const [dragOffsetX, setDragOffsetX] = useState(0);
  const [dragOffsetY, setDragOffsetY] = useState(0);
  const [imgMeta, setImgMeta] = useState<{
    id: string;
    width: number;
    height: number;
  } | null>(null);
  const [failedImageId, setFailedImageId] = useState<string | null>(null);

  const panelRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const activeThumbRef = useRef<HTMLButtonElement | null>(null);
  const touchStartXRef = useRef<number | null>(null);
  const touchStartYRef = useRef<number | null>(null);
  const swipeAxisRef = useRef<"x" | "y" | null>(null);
  const pinchStartDistRef = useRef<number | null>(null);
  const pinchStartZoomRef = useRef<number>(1);
  const panStartRef = useRef<{
    clientX: number;
    clientY: number;
    panX: number;
    panY: number;
  } | null>(null);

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

  const resetTransforms = useCallback(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setRotation(0);
    setDragOffsetX(0);
    setDragOffsetY(0);
  }, []);

  const goPrev = useCallback(() => {
    if (!onSelectFile || navigableItems.length <= 1 || currentIndex < 0) return;
    const prevIdx =
      currentIndex > 0 ? currentIndex - 1 : navigableItems.length - 1;
    setSlideDir("prev");
    resetTransforms();
    onSelectFile(navigableItems[prevIdx]);
  }, [currentIndex, navigableItems, onSelectFile, resetTransforms]);

  const goNext = useCallback(() => {
    if (!onSelectFile || navigableItems.length <= 1 || currentIndex < 0) return;
    const nextIdx =
      currentIndex < navigableItems.length - 1 ? currentIndex + 1 : 0;
    setSlideDir("next");
    resetTransforms();
    onSelectFile(navigableItems[nextIdx]);
  }, [currentIndex, navigableItems, onSelectFile, resetTransforms]);

  const selectDirect = useCallback(
    (target: PreviewableItem, idx: number) => {
      if (!onSelectFile || target.id === file?.id) return;
      setSlideDir(idx >= currentIndex ? "next" : "prev");
      resetTransforms();
      onSelectFile(target);
    },
    [currentIndex, file?.id, onSelectFile, resetTransforms]
  );

  const updateZoom = useCallback((nextZoomRaw: number) => {
    const next = clampZoom(nextZoomRaw);
    setZoom(next);
    if (next <= 1) {
      setPan({ x: 0, y: 0 });
    }
  }, []);

  const handleClose = useCallback(() => {
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
    }
    setSlideDir(null);
    setShowChrome(true);
    resetTransforms();
    onClose();
  }, [onClose, resetTransforms]);

  const toggleNativeFullscreen = useCallback(async () => {
    if (typeof document === "undefined") return;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else if (panelRef.current?.requestFullscreen) {
        await panelRef.current.requestFullscreen();
      }
    } catch {
      // Ignore fullscreen denial on unsupported mobile browsers
    }
  }, []);

  useEffect(() => {
    const onFsChange = () => {
      setIsNativeFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  // Preload adjacent images for instant zero-flicker sliding
  useEffect(() => {
    if (!isOpen || navigableItems.length <= 1 || currentIndex < 0) return;
    const prevIdx =
      currentIndex > 0 ? currentIndex - 1 : navigableItems.length - 1;
    const nextIdx =
      currentIndex < navigableItems.length - 1 ? currentIndex + 1 : 0;

    [navigableItems[prevIdx], navigableItems[nextIdx]].forEach((neighbor) => {
      if (
        neighbor?.previewUrl &&
        getPreviewKind(neighbor.mimeType, neighbor.name, neighbor.size) ===
          "image"
      ) {
        const preload = new window.Image();
        preload.src = neighbor.previewUrl;
      }
    });
  }, [currentIndex, isOpen, navigableItems]);

  // Keyboard shortcuts
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        (e.key === " " || e.code === "Space") &&
        (previewKind === "video" || previewKind === "audio")
      ) {
        const mediaEl =
          previewKind === "video" ? videoRef.current : audioRef.current;
        if (mediaEl) {
          if (document.activeElement === mediaEl) return;
          e.preventDefault();
          if (mediaEl.paused) {
            void mediaEl.play().catch(() => {});
          } else {
            mediaEl.pause();
          }
          return;
        }
      }

      if (e.key === "ArrowLeft" && hasMultiple) {
        e.preventDefault();
        goPrev();
      } else if (e.key === "ArrowRight" && hasMultiple) {
        e.preventDefault();
        goNext();
      } else if (previewKind === "image" && (e.key === "+" || e.key === "=")) {
        e.preventDefault();
        updateZoom(zoom + 0.5);
      } else if (previewKind === "image" && e.key === "-") {
        e.preventDefault();
        updateZoom(zoom - 0.5);
      } else if (previewKind === "image" && e.key === "0") {
        e.preventDefault();
        resetTransforms();
      } else if (previewKind === "image" && e.key.toLowerCase() === "r") {
        e.preventDefault();
        setRotation((prev) => prev + (e.shiftKey ? -90 : 90));
      } else if (e.key.toLowerCase() === "f") {
        e.preventDefault();
        void toggleNativeFullscreen();
      } else if (e.key.toLowerCase() === "h") {
        e.preventDefault();
        setShowChrome((c) => !c);
      } else if (e.key.toLowerCase() === "s" && file?.canSave && onSave) {
        e.preventDefault();
        onSave(file.id);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    file,
    goNext,
    goPrev,
    hasMultiple,
    isOpen,
    onSave,
    previewKind,
    resetTransforms,
    toggleNativeFullscreen,
    updateZoom,
    zoom,
  ]);

  // Keep active filmstrip thumbnail scrolled into view
  useEffect(() => {
    if (isOpen && showChrome && activeThumbRef.current) {
      activeThumbRef.current.scrollIntoView({
        behavior: "smooth",
        block: "nearest",
        inline: "center",
      });
    }
  }, [isOpen, currentIndex, showChrome]);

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

  // Mouse wheel zoom on images
  const handleWheel = (e: WheelEvent<HTMLDivElement>) => {
    if (previewKind !== "image") return;
    e.preventDefault();
    const step = e.deltaY < 0 ? 0.35 : -0.35;
    updateZoom(zoom + step);
  };

  // Pointer drag-to-pan when zoomed in (mouse / stylus)
  const handlePointerDown = (e: PointerEvent<HTMLImageElement>) => {
    if (previewKind !== "image" || zoom <= 1 || e.pointerType === "touch") {
      return;
    }
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsPanning(true);
    panStartRef.current = {
      clientX: e.clientX,
      clientY: e.clientY,
      panX: pan.x,
      panY: pan.y,
    };
  };

  const handlePointerMove = (e: PointerEvent<HTMLImageElement>) => {
    if (!panStartRef.current || e.pointerType === "touch") return;
    const dx = e.clientX - panStartRef.current.clientX;
    const dy = e.clientY - panStartRef.current.clientY;
    setPan({
      x: panStartRef.current.panX + dx,
      y: panStartRef.current.panY + dy,
    });
  };

  const handlePointerUp = () => {
    panStartRef.current = null;
    setIsPanning(false);
  };

  // Touch gestures: 2-finger pinch-to-zoom, 1-finger pan (zoomed), or swipe (unzoomed)
  const handleTouchStart = (e: TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2 && previewKind === "image") {
      pinchStartDistRef.current = getTouchDistance(e.touches);
      pinchStartZoomRef.current = zoom;
      touchStartXRef.current = null;
      touchStartYRef.current = null;
      return;
    }

    if (e.touches.length !== 1) return;

    if (zoom > 1 && previewKind === "image") {
      panStartRef.current = {
        clientX: e.touches[0].clientX,
        clientY: e.touches[0].clientY,
        panX: pan.x,
        panY: pan.y,
      };
      return;
    }

    touchStartXRef.current = e.touches[0].clientX;
    touchStartYRef.current = e.touches[0].clientY;
    swipeAxisRef.current = null;
  };

  const handleTouchMove = (e: TouchEvent<HTMLDivElement>) => {
    if (
      e.touches.length === 2 &&
      pinchStartDistRef.current &&
      previewKind === "image"
    ) {
      const dist = getTouchDistance(e.touches);
      if (dist > 0) {
        updateZoom(pinchStartZoomRef.current * (dist / pinchStartDistRef.current));
      }
      return;
    }

    if (e.touches.length !== 1) return;

    if (panStartRef.current && zoom > 1) {
      const dx = e.touches[0].clientX - panStartRef.current.clientX;
      const dy = e.touches[0].clientY - panStartRef.current.clientY;
      setPan({
        x: panStartRef.current.panX + dx,
        y: panStartRef.current.panY + dy,
      });
      return;
    }

    if (touchStartXRef.current === null || touchStartYRef.current === null) {
      return;
    }

    const dx = e.touches[0].clientX - touchStartXRef.current;
    const dy = e.touches[0].clientY - touchStartYRef.current;

    if (!swipeAxisRef.current) {
      if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.2) {
        swipeAxisRef.current = hasMultiple ? "x" : null;
      } else if (dy > 14 && Math.abs(dy) > Math.abs(dx) * 1.3) {
        swipeAxisRef.current = "y";
      }
    }

    if (swipeAxisRef.current === "x") {
      setDragOffsetX(Math.max(-150, Math.min(150, dx)));
    } else if (swipeAxisRef.current === "y") {
      setDragOffsetY(Math.max(0, Math.min(180, dy)));
    }
  };

  const handleTouchEnd = () => {
    pinchStartDistRef.current = null;
    panStartRef.current = null;

    if (swipeAxisRef.current === "x") {
      const dx = dragOffsetX;
      setDragOffsetX(0);
      if (dx <= -48) goNext();
      else if (dx >= 48) goPrev();
    } else if (swipeAxisRef.current === "y") {
      const dy = dragOffsetY;
      setDragOffsetY(0);
      if (dy >= 90) handleClose();
    }

    touchStartXRef.current = null;
    touchStartYRef.current = null;
    swipeAxisRef.current = null;
  };

  const slideAnimClass =
    slideDir === "next"
      ? "animate-slide-next"
      : slideDir === "prev"
      ? "animate-slide-prev"
      : "";

  const normalizedRot = ((rotation % 360) + 360) % 360;
  const isSideways = normalizedRot === 90 || normalizedRot === 270;
  const currentDimensions =
    file && imgMeta?.id === file.id
      ? `${imgMeta.width} × ${imgMeta.height}`
      : null;
  const hasImageError = Boolean(file && failedImageId === file.id);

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
          <div className="fixed inset-0 bg-black/95" aria-hidden="true" />
        </TransitionChild>

        <div className="fixed inset-0">
          <div className="flex h-[100dvh] w-screen items-stretch justify-stretch">
            <TransitionChild
              as={Fragment}
              enter="transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]"
              enterFrom="opacity-0 scale-[0.985]"
              enterTo="opacity-100 scale-100"
              leave="transition-all duration-150 ease-in"
              leaveFrom="opacity-100 scale-100"
              leaveTo="opacity-0 scale-[0.985]"
            >
              <DialogPanel
                ref={panelRef}
                tabIndex={-1}
                data-autofocus
                className="relative flex flex-col w-full h-full bg-black text-gray-100 overflow-hidden focus:outline-none"
              >
                {/* Floating Show-Controls pill when Chrome is hidden */}
                {!showChrome && (
                  <div className="animate-chrome-top fixed top-3 right-3 z-30 flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setShowChrome(true)}
                      title="Show controls (H)"
                      aria-label="Show controls"
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-black/70 hover:bg-black/90 text-white border border-white/20 text-xs backdrop-blur-md transition"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">Controls</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleClose}
                      aria-label="Close preview"
                      className="p-2 rounded-lg bg-black/70 hover:bg-black/90 text-white border border-white/20 backdrop-blur-md transition"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                )}

                {/* Top Action Bar */}
                {showChrome && (
                  <div className="animate-chrome-top flex items-center justify-between gap-2 px-3 py-2.5 sm:px-5 bg-black/75 backdrop-blur-md border-b border-white/10 flex-shrink-0 z-20">
                    <div className="min-w-0">
                      <DialogTitle className="truncate text-sm sm:text-base font-semibold text-white">
                        {file?.name}
                      </DialogTitle>
                      {file && (
                        <p className="text-[11px] sm:text-xs text-gray-400 tabular-nums truncate">
                          {currentDimensions && `${currentDimensions} · `}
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

                    <div className="flex items-center gap-1 sm:gap-1.5 flex-shrink-0">
                      {previewKind === "image" && (
                        <>
                          <div className="hidden sm:flex items-center rounded-lg border border-white/15 bg-white/10 overflow-hidden">
                            <button
                              type="button"
                              onClick={() => updateZoom(zoom - 0.5)}
                              disabled={zoom <= MIN_ZOOM}
                              title="Zoom out (-)"
                              aria-label="Zoom out"
                              className="p-1.5 hover:bg-white/15 disabled:opacity-40 text-white transition"
                            >
                              <ZoomOut className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={resetTransforms}
                              title="Reset zoom & rotation (0)"
                              aria-label="Reset zoom"
                              className="px-2 py-1 text-xs font-medium tabular-nums text-white hover:bg-white/15 transition min-w-[3.1rem]"
                            >
                              {Math.round(zoom * 100)}%
                            </button>
                            <button
                              type="button"
                              onClick={() => updateZoom(zoom + 0.5)}
                              disabled={zoom >= MAX_ZOOM}
                              title="Zoom in (+)"
                              aria-label="Zoom in"
                              className="p-1.5 hover:bg-white/15 disabled:opacity-40 text-white transition"
                            >
                              <ZoomIn className="w-4 h-4" />
                            </button>
                          </div>

                          <button
                            type="button"
                            onClick={() => setRotation((r) => r - 90)}
                            title="Rotate left (Shift+R)"
                            aria-label="Rotate counter-clockwise"
                            className="hidden md:inline-flex p-2 rounded-lg border border-white/15 bg-white/10 hover:bg-white/20 text-white transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                          >
                            <RotateCcw className="w-4 h-4" />
                          </button>

                          <button
                            type="button"
                            onClick={() => setRotation((r) => r + 90)}
                            title="Rotate right (R)"
                            aria-label="Rotate clockwise"
                            className="p-2 rounded-lg border border-white/15 bg-white/10 hover:bg-white/20 text-white transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                          >
                            <RotateCw className="w-4 h-4" />
                          </button>
                        </>
                      )}

                      <button
                        type="button"
                        onClick={() => setShowChrome(false)}
                        title="Clean view / Hide controls (H)"
                        aria-label="Hide controls"
                        className="hidden sm:inline-flex p-2 rounded-lg border border-white/15 bg-white/10 hover:bg-white/20 text-white transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                      >
                        <EyeOff className="w-4 h-4" />
                      </button>

                      <button
                        type="button"
                        onClick={() => void toggleNativeFullscreen()}
                        title={
                          isNativeFullscreen
                            ? "Exit browser fullscreen (F)"
                            : "Browser fullscreen (F)"
                        }
                        aria-label={
                          isNativeFullscreen
                            ? "Exit fullscreen"
                            : "Enter fullscreen"
                        }
                        className="hidden sm:inline-flex p-2 rounded-lg border border-white/15 bg-white/10 hover:bg-white/20 text-white transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                      >
                        {isNativeFullscreen ? (
                          <Minimize2 className="w-4 h-4" />
                        ) : (
                          <Maximize2 className="w-4 h-4" />
                        )}
                      </button>

                      {file?.canShare && onShare && (
                        <button
                          type="button"
                          onClick={() => onShare(file.id)}
                          title="Share file"
                          aria-label={`Share ${file.name}`}
                          className="p-2 rounded-lg border border-white/15 bg-white/10 hover:bg-white/20 text-white transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                        >
                          <Share2 className="w-4 h-4" />
                        </button>
                      )}

                      {file?.canSave && onSave && (
                        <button
                          type="button"
                          onClick={() => onSave(file.id)}
                          title="Save file (S)"
                          className="inline-flex items-center gap-1.5 bg-blue-600 hover:bg-blue-700 px-3 py-1.5 rounded-lg text-xs text-white transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span className="hidden xs:inline sm:inline">Save</span>
                        </button>
                      )}

                      <button
                        type="button"
                        aria-label="Close preview"
                        onClick={handleClose}
                        title="Close (Esc)"
                        className="p-2 rounded-lg bg-white/10 hover:bg-white/20 text-white transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                )}

                {/* Live announcement for screen readers */}
                <div className="sr-only" aria-live="polite">
                  {file &&
                    `${file.name}${
                      navigableItems.length > 1 && currentIndex >= 0
                        ? `, item ${currentIndex + 1} of ${navigableItems.length}`
                        : ""
                    }`}
                </div>

                {/* Main Viewport Stage */}
                {file?.previewUrl && (
                  <div
                    onWheel={handleWheel}
                    onTouchStart={handleTouchStart}
                    onTouchMove={handleTouchMove}
                    onTouchEnd={handleTouchEnd}
                    className="relative flex-1 min-h-0 flex items-center justify-center p-2 sm:p-4 overflow-hidden select-none touch-none"
                  >
                    {hasMultiple && showChrome && (
                      <button
                        type="button"
                        onClick={goPrev}
                        aria-label="Previous file"
                        title={
                          hasPrev
                            ? "Previous (Left arrow)"
                            : "Wrap to last (Left arrow)"
                        }
                        className="hidden sm:inline-flex fixed left-4 top-1/2 -translate-y-1/2 z-20 h-11 w-11 items-center justify-center rounded-full bg-black/60 hover:bg-black/85 text-white border border-white/20 shadow-lg backdrop-blur-sm transition hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                      >
                        <ChevronLeft className="w-6 h-6" />
                      </button>
                    )}

                    <div
                      key={file.id}
                      style={{
                        transform:
                          dragOffsetX !== 0 || dragOffsetY !== 0
                            ? `translate(${dragOffsetX}px, ${dragOffsetY}px)`
                            : undefined,
                        opacity:
                          dragOffsetY > 0
                            ? Math.max(0.4, 1 - dragOffsetY / 280)
                            : undefined,
                      }}
                      className={`w-full h-full flex items-center justify-center ${slideAnimClass}`}
                    >
                      {previewKind === "image" &&
                        (hasImageError ? (
                          <div className="text-center text-gray-400 text-sm">
                            Unable to display image preview.
                          </div>
                        ) : (
                          /* eslint-disable-next-line @next/next/no-img-element */
                          <img
                            src={file.previewUrl}
                            alt={file.name}
                            draggable={false}
                            onLoad={(e) => {
                              const img = e.currentTarget;
                              if (img.naturalWidth && img.naturalHeight) {
                                setImgMeta({
                                  id: file.id,
                                  width: img.naturalWidth,
                                  height: img.naturalHeight,
                                });
                              }
                            }}
                            onError={() => setFailedImageId(file.id)}
                            onDoubleClick={() =>
                              updateZoom(zoom > 1 ? 1 : 2.2)
                            }
                            onPointerDown={handlePointerDown}
                            onPointerMove={handlePointerMove}
                            onPointerUp={handlePointerUp}
                            onPointerCancel={handlePointerUp}
                            style={{
                              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom}) rotate(${rotation}deg)`,
                              transition: isPanning
                                ? "none"
                                : "transform 160ms cubic-bezier(0.22, 1, 0.36, 1)",
                            }}
                            className={`object-contain ${
                              isSideways
                                ? "max-h-[82vw] max-w-[78vh]"
                                : "max-h-full max-w-full"
                            } ${
                              zoom > 1
                                ? isPanning
                                  ? "cursor-grabbing"
                                  : "cursor-grab"
                                : "cursor-zoom-in"
                            }`}
                          />
                        ))}
                      {previewKind === "video" && (
                        <video
                          ref={videoRef}
                          src={file.previewUrl}
                          controls
                          playsInline
                          className="max-h-full max-w-full w-auto rounded"
                        />
                      )}
                      {previewKind === "audio" && (
                        <div className="w-full max-w-lg p-6 bg-gray-900 rounded-xl border border-white/15">
                          <audio
                            ref={audioRef}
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
                          className="w-full h-full bg-white rounded"
                        />
                      )}
                      {previewKind === "text" && (
                        <pre className="w-full max-w-5xl h-full overflow-auto bg-gray-950 text-gray-100 border border-white/15 p-4 sm:p-6 rounded-lg text-xs sm:text-sm font-mono whitespace-pre-wrap break-words select-text">
                          {textContent ?? "Loading preview..."}
                        </pre>
                      )}
                    </div>

                    {hasMultiple && showChrome && (
                      <button
                        type="button"
                        onClick={goNext}
                        aria-label="Next file"
                        title={
                          hasNext
                            ? "Next (Right arrow)"
                            : "Wrap to first (Right arrow)"
                        }
                        className="hidden sm:inline-flex fixed right-4 top-1/2 -translate-y-1/2 z-20 h-11 w-11 items-center justify-center rounded-full bg-black/60 hover:bg-black/85 text-white border border-white/20 shadow-lg backdrop-blur-sm transition hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                      >
                        <ChevronRight className="w-6 h-6" />
                      </button>
                    )}

                    {/* Floating Zoom/Reset chip on mobile when zoomed */}
                    {previewKind === "image" && zoom > 1 && showChrome && (
                      <button
                        type="button"
                        onClick={resetTransforms}
                        className="sm:hidden fixed bottom-20 left-1/2 -translate-x-1/2 z-20 px-3 py-1 rounded-full bg-black/75 border border-white/20 text-xs text-white tabular-nums backdrop-blur-md"
                      >
                        {Math.round(zoom * 100)}% · Tap to reset
                      </button>
                    )}
                  </div>
                )}

                {/* Bottom Thumbnail Filmstrip + Mobile Controls */}
                {hasMultiple && showChrome && (
                  <div className="animate-chrome-bottom px-3 py-2 sm:px-6 bg-black/75 backdrop-blur-md border-t border-white/10 flex items-center gap-2 flex-shrink-0 z-20">
                    <button
                      type="button"
                      onClick={goPrev}
                      aria-label="Previous item"
                      className="sm:hidden p-2 rounded-lg bg-white/10 border border-white/15 text-white flex-shrink-0"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>

                    <div
                      role="listbox"
                      aria-label="Preview gallery items"
                      className="flex-1 flex items-center justify-start sm:justify-center gap-1.5 overflow-x-auto py-0.5 px-1"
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
                                ? "border-blue-400 scale-105 shadow-md"
                                : "border-transparent bg-white/10 opacity-65 hover:opacity-100"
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
                      className="sm:hidden p-2 rounded-lg bg-white/10 border border-white/15 text-white flex-shrink-0"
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
