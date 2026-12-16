import React, { FC, Fragment, useEffect, useState } from "react";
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
import { getPreviewKind } from "../utils/fileUtils";

interface Props {
  file: TimelineFile | null;
  onClose: () => void;
  onSave: (fileId: string) => void;
}

const MediaPreviewModal: FC<Props> = ({ file, onClose, onSave }) => {
  const [textContent, setTextContent] = useState<string | null>(null);
  const previewKind = file
    ? getPreviewKind(file.mimeType, file.name, file.size)
    : null;
  const isOpen = Boolean(file && file.previewUrl && previewKind);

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
              <DialogPanel className="bg-gray-200 dark:bg-gray-900 dark:text-gray-100 dark:border dark:border-gray-700 p-4 rounded-lg max-w-3xl w-full shadow-xl">
                <div className="flex items-center justify-between gap-3 pb-3 border-b border-gray-300 dark:border-gray-700">
                  <div className="min-w-0">
                    <DialogTitle className="truncate text-sm font-bold">
                      {file?.name}
                    </DialogTitle>
                    {file && (
                      <p className="text-xs text-gray-600 dark:text-gray-400">
                        {formatFileSize(file.size)}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    {file?.direction === "down" &&
                      file.status === "completed" &&
                      !file.savedToDisk && (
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
                      autoFocus={
                        !(
                          file?.direction === "down" &&
                          file.status === "completed" &&
                          !file.savedToDisk
                        )
                      }
                      data-autofocus={
                        !(
                          file?.direction === "down" &&
                          file.status === "completed" &&
                          !file.savedToDisk
                        )
                          ? true
                          : undefined
                      }
                      onClick={onClose}
                      className="p-1.5 rounded-lg hover:bg-gray-300 dark:hover:bg-gray-800 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {file?.previewUrl && (
                  <div className="mt-3 flex items-center justify-center rounded-lg bg-black/90 p-2 max-h-[75vh] overflow-hidden">
                    {previewKind === "image" && (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img
                        src={file.previewUrl}
                        alt={file.name}
                        className="max-h-[70vh] w-auto rounded object-contain"
                      />
                    )}
                    {previewKind === "video" && (
                      <video
                        src={file.previewUrl}
                        controls
                        playsInline
                        className="max-h-[70vh] w-full rounded"
                      />
                    )}
                    {previewKind === "audio" && (
                      <div className="w-full p-6 bg-gray-900 rounded">
                        <audio src={file.previewUrl} controls className="w-full" />
                      </div>
                    )}
                    {previewKind === "pdf" && (
                      <iframe
                        src={file.previewUrl}
                        title={file.name}
                        className="w-full h-[70vh] bg-white rounded"
                      />
                    )}
                    {previewKind === "text" && (
                      <pre className="w-full max-h-[70vh] overflow-auto bg-white text-gray-900 dark:bg-gray-950 dark:text-gray-100 dark:border dark:border-gray-800 p-4 rounded text-xs font-mono whitespace-pre-wrap break-words">
                        {textContent ?? "Loading preview..."}
                      </pre>
                    )}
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
