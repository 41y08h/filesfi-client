import React, { FC, Fragment, useEffect, useRef, useState } from "react";
import {
  Dialog,
  DialogPanel,
  DialogTitle,
  Transition,
  TransitionChild,
} from "@headlessui/react";
import QrScanner from "qr-scanner";
import { ImagePlus, RefreshCw, X } from "lucide-react";
import { parsePeerIdFromInput } from "../utils/fileUtils";
import toast from "react-hot-toast";

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onDetected: (peerId: number) => void;
}

const QrScannerModal: FC<Props> = ({ isOpen, onClose, onDetected }) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const scannerRef = useRef<QrScanner | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const handledRef = useRef(false);

  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameras, setCameras] = useState<QrScanner.Camera[]>([]);
  const [cameraIndex, setCameraIndex] = useState(0);

  useEffect(() => {
    if (!isOpen) return;

    handledRef.current = false;
    let cancelled = false;

    const startScanner = async () => {
      await new Promise((r) => setTimeout(r, 60));
      if (cancelled || !videoRef.current) return;
      setCameraError(null);

      try {
        const availableCameras = await QrScanner.listCameras(true);
        if (!cancelled) setCameras(availableCameras);

        const scanner = new QrScanner(
          videoRef.current,
          (result) => {
            if (handledRef.current) return;
            const parsed = parsePeerIdFromInput(result.data);
            if (parsed !== null) {
              handledRef.current = true;
              onDetected(parsed);
              onClose();
            }
          },
          {
            preferredCamera: "environment",
            highlightScanRegion: true,
            highlightCodeOutline: true,
          }
        );

        scannerRef.current = scanner;
        await scanner.start();
      } catch (err) {
        if (!cancelled) {
          setCameraError(
            err instanceof Error
              ? err.message
              : "Camera access unavailable or denied."
          );
        }
      }
    };

    void startScanner();

    return () => {
      cancelled = true;
      scannerRef.current?.destroy();
      scannerRef.current = null;
    };
  }, [isOpen, onClose, onDetected]);

  async function handleSwitchCamera() {
    if (!scannerRef.current || cameras.length < 2) return;
    const nextIdx = (cameraIndex + 1) % cameras.length;
    setCameraIndex(nextIdx);
    try {
      await scannerRef.current.setCamera(cameras[nextIdx].id);
    } catch {
      toast.error("Could not switch camera");
    }
  }

  async function handleImageUpload(file: File | undefined) {
    if (!file) return;
    try {
      const result = await QrScanner.scanImage(file, {
        returnDetailedScanResult: true,
      });
      const parsed = parsePeerIdFromInput(result.data);
      if (parsed !== null) {
        onDetected(parsed);
        onClose();
      } else {
        toast.error("QR code does not contain a valid ID");
      }
    } catch {
      toast.error("No QR code found in that image");
    }
  }

  return (
    <Transition appear show={isOpen} as={Fragment}>
      <Dialog as="div" className="relative z-50" autoFocus onClose={onClose}>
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
              <DialogPanel className="bg-gray-200 dark:bg-gray-900 dark:text-gray-100 dark:border dark:border-gray-700 p-5 rounded-lg max-w-lg w-full overflow-hidden relative shadow-xl">
                <button
                  type="button"
                  aria-label="Close scanner"
                  className="absolute top-5 right-5 text-gray-700 hover:text-black dark:text-gray-300 dark:hover:text-white"
                  onClick={onClose}
                >
                  <X className="w-5 h-5" />
                </button>

                <DialogTitle className="font-bold text-center w-full mb-4">
                  Scanner
                </DialogTitle>

                {cameraError ? (
                  <div className="bg-blue-700 text-white w-full flex flex-col rounded-lg p-4 px-6">
                    <span className="text-xl font-bold">{":("}</span>
                    <span className="mt-1 text-sm">{cameraError}</span>
                    <span className="mt-1 text-xs opacity-90">
                      You can still upload a QR image below.
                    </span>
                  </div>
                ) : (
                  <div className="relative overflow-hidden rounded-lg bg-black aspect-square w-full">
                    <video
                      ref={videoRef}
                      className="h-full w-full object-cover"
                      muted
                      playsInline
                    />
                  </div>
                )}

                <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    autoFocus
                    data-autofocus
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 bg-white border border-gray-400 hover:bg-gray-100 dark:bg-gray-800 dark:border-gray-600 dark:hover:bg-gray-700 dark:text-gray-100 px-3 py-1.5 rounded-lg text-xs font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                  >
                    <ImagePlus className="w-4 h-4" />
                    Upload QR image
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      void handleImageUpload(e.target.files?.[0]);
                      e.target.value = "";
                    }}
                  />

                  {cameras.length > 1 && !cameraError && (
                    <button
                      type="button"
                      onClick={handleSwitchCamera}
                      className="inline-flex items-center gap-1.5 bg-gray-900 text-white hover:bg-gray-800 dark:bg-blue-600 dark:hover:bg-blue-700 px-3 py-1.5 rounded-lg text-xs font-medium transition"
                    >
                      <RefreshCw className="w-4 h-4" />
                      Switch camera
                    </button>
                  )}
                </div>
              </DialogPanel>
            </TransitionChild>
          </div>
        </div>
      </Dialog>
    </Transition>
  );
};

export default QrScannerModal;
