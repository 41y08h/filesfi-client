import React, { FC, Fragment, useEffect, useRef, useState } from "react";
import {
  Dialog,
  DialogPanel,
  DialogTitle,
  Transition,
  TransitionChild,
} from "@headlessui/react";
import QrScanner from "qr-scanner";
import { Camera, ImagePlus, RefreshCw, X } from "lucide-react";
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
    setCameraError(null);
    let cancelled = false;

    const startScanner = async () => {
      await new Promise((r) => setTimeout(r, 60));
      if (cancelled || !videoRef.current) return;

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
      <Dialog as="div" className="relative z-50" onClose={onClose}>
        <TransitionChild
          as={Fragment}
          enter="ease-out duration-200"
          enterFrom="opacity-0"
          enterTo="opacity-100"
          leave="ease-in duration-150"
          leaveFrom="opacity-100"
          leaveTo="opacity-0"
        >
          <div
            className="fixed inset-0 bg-[#1D1C1A]/65"
            aria-hidden="true"
          />
        </TransitionChild>

        <div className="fixed inset-0 overflow-y-auto">
          <div className="flex min-h-full items-center justify-center p-4">
            <TransitionChild
              as={Fragment}
              enter="ease-out duration-200"
              enterFrom="opacity-0 scale-95"
              enterTo="opacity-100 scale-100"
              leave="ease-in duration-150"
              leaveFrom="opacity-100 scale-100"
              leaveTo="opacity-0 scale-95"
            >
              <DialogPanel className="w-full max-w-md rounded-xl border border-[#CFCAC0] dark:border-[#2E2D29] bg-[#F7F5F0] dark:bg-[#20201D] p-5 shadow-xl">
                <div className="flex items-center justify-between mb-4">
                  <div className="flex items-center gap-2">
                    <Camera className="h-4 w-4 text-[#275D48] dark:text-emerald-400" />
                    <DialogTitle className="text-base font-semibold">
                      Scan QR Code
                    </DialogTitle>
                  </div>
                  <button
                    type="button"
                    aria-label="Close scanner"
                    onClick={onClose}
                    className="rounded-lg p-1.5 text-[#5C5952] hover:bg-[#ECE9E1] dark:hover:bg-[#2A2925] transition"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                {cameraError ? (
                  <div className="rounded-lg border border-amber-500/30 bg-amber-50 dark:bg-amber-500/10 p-4 text-xs text-amber-800 dark:text-amber-300">
                    <p className="font-semibold">Camera unavailable</p>
                    <p className="mt-1 opacity-90">{cameraError}</p>
                    <p className="mt-2 opacity-80">
                      You can still upload a photo or screenshot of a QR code below.
                    </p>
                  </div>
                ) : (
                  <div className="relative overflow-hidden rounded-lg border border-[#CFCAC0] dark:border-[#34332E] bg-black aspect-square w-full">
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
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#CFCAC0] dark:border-[#34332E] bg-[#ECE9E1] dark:bg-[#292824] hover:bg-[#E2DFD5] px-3 py-2 text-xs font-medium transition"
                  >
                    <ImagePlus className="h-3.5 w-3.5" />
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
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#CFCAC0] dark:border-[#34332E] bg-[#ECE9E1] dark:bg-[#292824] hover:bg-[#E2DFD5] px-3 py-2 text-xs font-medium transition"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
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
