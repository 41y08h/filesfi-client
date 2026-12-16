import React, {
  FC,
  Fragment,
  useCallback,
  useEffect,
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
  Camera,
  Check,
  Mic,
  RefreshCw,
  RotateCcw,
  Square,
  X,
} from "lucide-react";
import toast from "react-hot-toast";
import { SelectedFileEntry } from "../interfaces/call";
import { normalizeSelectedFiles } from "../utils/fileUtils";

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onCapture: (entries: SelectedFileEntry[]) => void;
}

type CaptureTab = "photo" | "voice";

const CaptureModal: FC<Props> = ({ isOpen, onClose, onCapture }) => {
  const [tab, setTab] = useState<CaptureTab>("photo");
  const [facingMode, setFacingMode] = useState<"environment" | "user">(
    "environment"
  );
  const [mediaError, setMediaError] = useState<string | null>(null);

  const [photoBlob, setPhotoBlob] = useState<Blob | null>(null);
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | null>(null);

  const [isRecording, setIsRecording] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [audioBlob, setAudioBlob] = useState<Blob | null>(null);
  const [audioPreviewUrl, setAudioPreviewUrl] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const nativeCameraRef = useRef<HTMLInputElement | null>(null);
  const nativeAudioRef = useRef<HTMLInputElement | null>(null);
  const activeNativeInputRef = useRef<HTMLInputElement | null>(null);
  const handledNativeRef = useRef<WeakSet<FileList>>(new WeakSet());

  const stopTracks = useCallback(() => {
    if (recorderRef.current) {
      recorderRef.current.ondataavailable = null;
      recorderRef.current.onstop = null;
      if (recorderRef.current.state !== "inactive") {
        try {
          recorderRef.current.stop();
        } catch {
          // Ignore stop errors
        }
      }
      recorderRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  }, []);

  const clearCapturedMedia = useCallback(() => {
    if (photoPreviewUrl) URL.revokeObjectURL(photoPreviewUrl);
    if (audioPreviewUrl) URL.revokeObjectURL(audioPreviewUrl);
    setPhotoBlob(null);
    setPhotoPreviewUrl(null);
    setAudioBlob(null);
    setAudioPreviewUrl(null);
    setIsRecording(false);
    setElapsedSec(0);
  }, [audioPreviewUrl, photoPreviewUrl]);

  // Start camera stream when Photo tab is active and no preview is captured yet
  useEffect(() => {
    if (!isOpen || tab !== "photo" || photoPreviewUrl) {
      stopTracks();
      return;
    }

    let cancelled = false;

    const startCamera = async () => {
      await new Promise((r) => setTimeout(r, 60));
      if (cancelled) return;
      setMediaError(null);

      if (!navigator.mediaDevices?.getUserMedia) {
        setMediaError(
          "In-app camera requires HTTPS or localhost. Use your device camera button below."
        );
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
      } catch (err) {
        if (!cancelled) {
          setMediaError(
            err instanceof Error
              ? err.message
              : "Camera permission denied or unavailable."
          );
        }
      }
    };

    void startCamera();
    return () => {
      cancelled = true;
      stopTracks();
    };
  }, [isOpen, tab, facingMode, photoPreviewUrl, stopTracks]);

  // Recording elapsed timer
  useEffect(() => {
    if (!isRecording) return;
    const interval = window.setInterval(() => {
      setElapsedSec((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(interval);
  }, [isRecording]);

  const handleClose = useCallback(() => {
    stopTracks();
    clearCapturedMedia();
    setMediaError(null);
    setTab("photo");
    onClose();
  }, [clearCapturedMedia, onClose, stopTracks]);

  // Android native camera / voice recorder fallback listener
  const handleNativeFiles = useCallback(
    (fileList: FileList | null) => {
      if (!fileList || fileList.length === 0) return;
      if (handledNativeRef.current.has(fileList)) return;
      handledNativeRef.current.add(fileList);
      activeNativeInputRef.current = null;
      onCapture(normalizeSelectedFiles(fileList));
      handleClose();
    },
    [onCapture, handleClose]
  );

  useEffect(() => {
    if (!isOpen) return;
    let timerId: number | null = null;

    const onReturn = () => {
      if (document.hidden) return;
      const input = activeNativeInputRef.current;
      if (!input) return;
      if (timerId !== null) window.clearTimeout(timerId);
      timerId = window.setTimeout(() => {
        if (activeNativeInputRef.current === input && input.files?.length) {
          handleNativeFiles(input.files);
        }
      }, 350);
    };

    window.addEventListener("focus", onReturn);
    document.addEventListener("visibilitychange", onReturn);
    return () => {
      if (timerId !== null) window.clearTimeout(timerId);
      window.removeEventListener("focus", onReturn);
      document.removeEventListener("visibilitychange", onReturn);
    };
  }, [isOpen, handleNativeFiles]);

  const handleSwitchTab = (nextTab: CaptureTab) => {
    stopTracks();
    clearCapturedMedia();
    if (
      nextTab === "voice" &&
      (!navigator.mediaDevices?.getUserMedia ||
        typeof MediaRecorder === "undefined")
    ) {
      setMediaError(
        "In-app voice recording requires HTTPS or localhost. Use your device recorder button below."
      );
    } else {
      setMediaError(null);
    }
    setTab(nextTab);
  };

  const handleSnapPhoto = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;

    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          toast.error("Could not capture photo");
          return;
        }
        stopTracks();
        setPhotoBlob(blob);
        setPhotoPreviewUrl(URL.createObjectURL(blob));
      },
      "image/jpeg",
      0.92
    );
  };

  const handleStartVoice = async () => {
    setMediaError(null);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setMediaError(
        "In-app voice recording requires HTTPS or localhost. Use your device recorder button below."
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      audioChunksRef.current = [];

      const mimeType = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
        ? "audio/webm;codecs=opus"
        : MediaRecorder.isTypeSupported("audio/mp4")
        ? "audio/mp4"
        : "";

      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          audioChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        const type = recorder.mimeType || "audio/webm";
        const blob = new Blob(audioChunksRef.current, { type });
        stream.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
        recorderRef.current = null;
        setIsRecording(false);
        if (blob.size > 0) {
          setAudioBlob(blob);
          setAudioPreviewUrl(URL.createObjectURL(blob));
        }
      };

      recorderRef.current = recorder;
      setElapsedSec(0);
      setIsRecording(true);
      recorder.start(250);
    } catch (err) {
      setMediaError(
        err instanceof Error
          ? err.message
          : "Microphone permission denied or unavailable."
      );
    }
  };

  const handleStopVoice = () => {
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      recorderRef.current.stop();
    }
  };

  const handleAttachCaptured = () => {
    const stamp = new Date().toISOString().slice(11, 19).replace(/:/g, "");
    if (tab === "photo" && photoBlob) {
      const file = new File([photoBlob], `photo-${stamp}.jpg`, {
        type: "image/jpeg",
      });
      onCapture(normalizeSelectedFiles([file]));
      handleClose();
    } else if (tab === "voice" && audioBlob) {
      const ext = audioBlob.type.includes("mp4") ? "m4a" : "webm";
      const file = new File([audioBlob], `voice-${stamp}.${ext}`, {
        type: audioBlob.type || "audio/webm",
      });
      onCapture(normalizeSelectedFiles([file]));
      handleClose();
    }
  };

  const openNativeInput = (input: HTMLInputElement | null) => {
    if (!input) return;
    input.value = "";
    activeNativeInputRef.current = input;
    input.click();
  };

  const openNativeCamera = () => openNativeInput(nativeCameraRef.current);
  const openNativeAudio = () => openNativeInput(nativeAudioRef.current);

  const formattedTime = `${String(Math.floor(elapsedSec / 60)).padStart(
    2,
    "0"
  )}:${String(elapsedSec % 60).padStart(2, "0")}`;

  return (
    <Transition appear show={isOpen} as={Fragment}>
      <Dialog as="div" className="relative z-50" autoFocus onClose={handleClose}>
        <TransitionChild
          as={Fragment}
          enter="ease-in duration-200 transition-opacity"
          enterFrom="opacity-0"
          enterTo="opacity-100"
          leave="ease-out duration-150 transition-opacity"
          leaveFrom="opacity-100"
          leaveTo="opacity-0"
        >
          <div className="fixed inset-0 bg-black/80" aria-hidden="true" />
        </TransitionChild>

        <div className="fixed inset-0 overflow-y-auto">
          <div className="flex min-h-full items-center justify-center p-4">
            <TransitionChild
              as={Fragment}
              enter="transition-all duration-200 ease-in"
              enterFrom="opacity-0 scale-95"
              enterTo="opacity-100 scale-100"
              leave="transition-all duration-150 ease-out"
              leaveFrom="opacity-100 scale-100"
              leaveTo="opacity-0 scale-95"
            >
              <DialogPanel className="bg-gray-200 dark:bg-gray-900 dark:text-gray-100 dark:border dark:border-gray-700 p-5 rounded-lg max-w-md w-full shadow-xl relative">
                <button
                  type="button"
                  aria-label="Close capture modal"
                  onClick={handleClose}
                  className="absolute top-4 right-4 p-1 text-gray-700 hover:text-black dark:text-gray-300 dark:hover:text-white"
                >
                  <X className="w-5 h-5" />
                </button>

                <DialogTitle className="font-bold text-base mb-3">
                  Capture Media
                </DialogTitle>

                <div className="flex gap-2 mb-4">
                  <button
                    type="button"
                    onClick={() => handleSwitchTab("photo")}
                    className={`flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-xs font-medium border transition ${
                      tab === "photo"
                        ? "bg-gray-900 text-white border-gray-900 dark:bg-blue-600 dark:border-blue-600"
                        : "bg-white text-gray-800 border-gray-300 hover:bg-gray-100 dark:bg-gray-800 dark:text-gray-200 dark:border-gray-700 dark:hover:bg-gray-700"
                    }`}
                  >
                    <Camera className="w-3.5 h-3.5" />
                    Photo
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSwitchTab("voice")}
                    className={`flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-xs font-medium border transition ${
                      tab === "voice"
                        ? "bg-gray-900 text-white border-gray-900 dark:bg-blue-600 dark:border-blue-600"
                        : "bg-white text-gray-800 border-gray-300 hover:bg-gray-100 dark:bg-gray-800 dark:text-gray-200 dark:border-gray-700 dark:hover:bg-gray-700"
                    }`}
                  >
                    <Mic className="w-3.5 h-3.5" />
                    Voice Note
                  </button>
                </div>

                {tab === "photo" ? (
                  <div>
                    {photoPreviewUrl ? (
                      <div className="rounded-lg overflow-hidden bg-black h-60 flex items-center justify-center">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={photoPreviewUrl}
                          alt="Captured preview"
                          className="w-full h-full object-contain"
                        />
                      </div>
                    ) : mediaError ? (
                      <div className="bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-700 rounded-lg p-4 h-60 flex flex-col items-center justify-center text-center">
                        <p className="text-xs text-gray-700 dark:text-gray-300">{mediaError}</p>
                        <button
                          type="button"
                          autoFocus
                          data-autofocus
                          onClick={openNativeCamera}
                          className="mt-3 inline-flex items-center gap-1.5 bg-blue-800 hover:bg-blue-900 dark:bg-blue-600 dark:hover:bg-blue-700 text-white px-4 py-2 rounded-lg text-xs transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                        >
                          <Camera className="w-3.5 h-3.5" />
                          Open Device Camera
                        </button>
                      </div>
                    ) : (
                      <div className="rounded-lg overflow-hidden bg-black h-60">
                        <video
                          ref={videoRef}
                          muted
                          playsInline
                          className="w-full h-full object-cover"
                        />
                      </div>
                    )}

                    <div className="mt-4 flex items-center justify-between gap-2">
                      {photoPreviewUrl ? (
                        <>
                          <button
                            type="button"
                            onClick={clearCapturedMedia}
                            className="flex-1 inline-flex items-center justify-center gap-1.5 bg-white border border-gray-400 hover:bg-gray-100 dark:bg-gray-800 dark:border-gray-600 dark:hover:bg-gray-700 dark:text-gray-100 py-2 rounded-lg text-sm transition"
                          >
                            <RotateCcw className="w-4 h-4" />
                            Retake
                          </button>
                          <button
                            type="button"
                            onClick={handleAttachCaptured}
                            className="flex-1 inline-flex items-center justify-center gap-1.5 bg-blue-800 hover:bg-blue-900 dark:bg-blue-600 dark:hover:bg-blue-700 text-white py-2 rounded-lg text-sm transition"
                          >
                            <Check className="w-4 h-4" />
                            Use Photo
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              setFacingMode((m) =>
                                m === "environment" ? "user" : "environment"
                              )
                            }
                            className="inline-flex items-center gap-1.5 bg-white border border-gray-400 hover:bg-gray-100 dark:bg-gray-800 dark:border-gray-600 dark:hover:bg-gray-700 dark:text-gray-100 px-3 py-2 rounded-lg text-xs transition"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                            Flip
                          </button>
                          <button
                            type="button"
                            onClick={openNativeCamera}
                            className="inline-flex items-center gap-1.5 bg-white border border-gray-400 hover:bg-gray-100 dark:bg-gray-800 dark:border-gray-600 dark:hover:bg-gray-700 dark:text-gray-100 px-3 py-2 rounded-lg text-xs transition"
                          >
                            Device cam
                          </button>
                          <button
                            type="button"
                            autoFocus={!mediaError}
                            data-autofocus={!mediaError ? true : undefined}
                            disabled={Boolean(mediaError)}
                            onClick={handleSnapPhoto}
                            className="flex-1 inline-flex items-center justify-center gap-1.5 bg-blue-800 hover:bg-blue-900 dark:bg-blue-600 dark:hover:bg-blue-700 disabled:opacity-50 text-white py-2 rounded-lg text-sm transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                          >
                            <Camera className="w-4 h-4" />
                            Take Photo
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                ) : (
                  <div>
                    <div className="bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-700 rounded-lg p-6 h-60 flex flex-col items-center justify-center text-center">
                      {audioPreviewUrl ? (
                        <audio
                          src={audioPreviewUrl}
                          controls
                          className="w-full"
                        />
                      ) : mediaError ? (
                        <div className="flex flex-col items-center justify-center">
                          <p className="text-xs text-red-700 dark:text-red-400">
                            {mediaError}
                          </p>
                          <button
                            type="button"
                            autoFocus
                            data-autofocus
                            onClick={openNativeAudio}
                            className="mt-3 inline-flex items-center gap-1.5 bg-blue-800 hover:bg-blue-900 dark:bg-blue-600 dark:hover:bg-blue-700 text-white px-4 py-2 rounded-lg text-xs transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                          >
                            <Mic className="w-3.5 h-3.5" />
                            Open Device Recorder
                          </button>
                        </div>
                      ) : (
                        <div>
                          <div
                            className={`mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-full ${
                              isRecording
                                ? "bg-red-600 text-white animate-pulse"
                                : "bg-gray-900 dark:bg-gray-950 dark:border dark:border-gray-700 text-white"
                            }`}
                          >
                            <Mic className="w-5 h-5" />
                          </div>
                          <p className="font-mono text-lg font-medium">
                            {formattedTime}
                          </p>
                          <p className="text-xs text-gray-600 dark:text-gray-400 mt-0.5">
                            {isRecording
                              ? "Recording voice memo..."
                              : "Press record to start"}
                          </p>
                        </div>
                      )}
                    </div>

                    <div className="mt-4 flex items-center justify-between gap-2">
                      {audioPreviewUrl ? (
                        <>
                          <button
                            type="button"
                            onClick={clearCapturedMedia}
                            className="flex-1 inline-flex items-center justify-center gap-1.5 bg-white border border-gray-400 hover:bg-gray-100 dark:bg-gray-800 dark:border-gray-600 dark:hover:bg-gray-700 dark:text-gray-100 py-2 rounded-lg text-sm transition"
                          >
                            <RotateCcw className="w-4 h-4" />
                            Re-record
                          </button>
                          <button
                            type="button"
                            onClick={handleAttachCaptured}
                            className="flex-1 inline-flex items-center justify-center gap-1.5 bg-blue-800 hover:bg-blue-900 dark:bg-blue-600 dark:hover:bg-blue-700 text-white py-2 rounded-lg text-sm transition"
                          >
                            <Check className="w-4 h-4" />
                            Use Audio
                          </button>
                        </>
                      ) : isRecording ? (
                        <button
                          type="button"
                          onClick={handleStopVoice}
                          className="w-full inline-flex items-center justify-center gap-1.5 bg-red-600 hover:bg-red-700 text-white py-2 rounded-lg text-sm transition"
                        >
                          <Square className="w-4 h-4" />
                          Stop Recording
                        </button>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={openNativeAudio}
                            className="inline-flex items-center gap-1.5 bg-white border border-gray-400 hover:bg-gray-100 dark:bg-gray-800 dark:border-gray-600 dark:hover:bg-gray-700 dark:text-gray-100 px-3 py-2 rounded-lg text-xs transition"
                          >
                            Device mic
                          </button>
                          <button
                            type="button"
                            disabled={Boolean(mediaError)}
                            onClick={handleStartVoice}
                            className="flex-1 inline-flex items-center justify-center gap-1.5 bg-blue-800 hover:bg-blue-900 dark:bg-blue-600 dark:hover:bg-blue-700 disabled:opacity-50 text-white py-2 rounded-lg text-sm transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                          >
                            <Mic className="w-4 h-4" />
                            Start Recording
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                )}

                <input
                  ref={nativeCameraRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="sr-only"
                  onChange={(e) => handleNativeFiles(e.target.files)}
                />
                <input
                  ref={nativeAudioRef}
                  type="file"
                  accept="audio/*"
                  capture
                  className="sr-only"
                  onChange={(e) => handleNativeFiles(e.target.files)}
                />
              </DialogPanel>
            </TransitionChild>
          </div>
        </div>
      </Dialog>
    </Transition>
  );
};

export default CaptureModal;
