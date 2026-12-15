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
              <DialogPanel className="bg-gray-200 p-4 rounded-lg max-w-3xl w-full shadow-xl">
                <div className="flex items-center justify-between gap-3 pb-3 border-b border-gray-300">
                  <div className="min-w-0">
                    <DialogTitle className="truncate text-sm font-bold">
                      {file?.name}
                    </DialogTitle>
                    {file && (
                      <p className="text-xs text-gray-600">
                        {formatFileSize(file.size)}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    {file?.direction === "down" && file.status === "completed" && (
                      <button
                        type="button"
                        onClick={() => onSave(file.id)}
                        className="inline-flex items-center gap-1.5 bg-blue-800 hover:bg-blue-900 px-3 py-1.5 rounded-lg text-xs text-white transition"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Save
                      </button>
                    )}
                    <button
                      type="button"
                      aria-label="Close preview"
                      onClick={onClose}
                      className="p-1.5 rounded-lg hover:bg-gray-300 transition"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {file?.previewUrl && (
                  <div className="mt-3 flex items-center justify-center rounded-lg bg-black p-2 max-h-[75vh] overflow-hidden">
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
