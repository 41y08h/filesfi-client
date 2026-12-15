import React, { FC, Fragment } from "react";
import {
  Dialog,
  DialogPanel,
  DialogTitle,
  Transition,
  TransitionChild,
} from "@headlessui/react";
import { Download, X } from "lucide-react";
import { TimelineFile } from "../interfaces/call";
import formatFileSize from "../utils/formatFileSize";

interface Props {
  file: TimelineFile | null;
  onClose: () => void;
  onSave: (fileId: string) => void;
}

const ImagePreviewModal: FC<Props> = ({ file, onClose, onSave }) => {
  const isOpen = Boolean(file && file.previewUrl);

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
            className="fixed inset-0 bg-[#1D1C1A]/75"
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
              <DialogPanel className="w-full max-w-3xl rounded-xl border border-[#CFCAC0] dark:border-[#2E2D29] bg-[#F7F5F0] dark:bg-[#20201D] p-4 shadow-xl">
                <div className="flex items-center justify-between gap-3 pb-3 border-b border-[#DDD8CD] dark:border-[#2E2D29]">
                  <div className="min-w-0">
                    <DialogTitle className="truncate text-sm font-semibold">
                      {file?.name}
                    </DialogTitle>
                    {file && (
                      <p className="text-xs text-[#5C5952] dark:text-[#A5A096]">
                        {formatFileSize(file.size)}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    {file?.direction === "down" && file.status === "completed" && (
                      <button
                        type="button"
                        onClick={() => onSave(file.id)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#275D48] hover:bg-[#1E4B3A] px-3 py-1.5 text-xs font-medium text-white transition"
                      >
                        <Download className="h-3.5 w-3.5" />
                        Save
                      </button>
                    )}
                    <button
                      type="button"
                      aria-label="Close preview"
                      onClick={onClose}
                      className="rounded-lg p-1.5 text-[#5C5952] hover:bg-[#ECE9E1] dark:hover:bg-[#2A2925] transition"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {file?.previewUrl && (
                  <div className="mt-3 flex items-center justify-center rounded-lg bg-[#1D1C1A] p-2 max-h-[75vh] overflow-hidden">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={file.previewUrl}
                      alt={file.name}
                      className="max-h-[70vh] w-auto rounded object-contain"
                    />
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

export default ImagePreviewModal;
