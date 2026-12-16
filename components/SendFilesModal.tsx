import React, { FC, Fragment, useRef } from "react";
import {
  Dialog,
  DialogPanel,
  DialogTitle,
  Transition,
  TransitionChild,
} from "@headlessui/react";
import { Send, Trash2 } from "lucide-react";
import { SelectedFileEntry } from "../interfaces/call";
import formatFileSize from "../utils/formatFileSize";
import FileTypeIcon from "./FileTypeIcon";

interface Props {
  isOpen: boolean;
  entries: SelectedFileEntry[];
  peerID?: number;
  onRemoveEntry: (id: string) => void;
  onClose: () => void;
  onConfirmSend: () => void;
}

const SendFilesModal: FC<Props> = ({
  isOpen,
  entries,
  peerID,
  onRemoveEntry,
  onClose,
  onConfirmSend,
}) => {
  const sendButtonRef = useRef<HTMLButtonElement | null>(null);
  const totalBytes = entries.reduce((sum, entry) => sum + entry.file.size, 0);

  return (
    <Transition appear show={isOpen} as={Fragment}>
      <Dialog
        as="div"
        className="relative z-50"
        autoFocus
        initialFocus={sendButtonRef}
        onClose={onClose}
      >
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
              <DialogPanel className="bg-gray-200 dark:bg-gray-900 dark:text-gray-100 dark:border dark:border-gray-700 p-5 rounded-lg max-w-lg w-full overflow-hidden shadow-xl">
                <DialogTitle className="flex items-center justify-between">
                  <span className="flex items-center font-bold">
                    <Send className="mr-2 w-4 h-4" />
                    Send {entries.length}{" "}
                    {entries.length === 1 ? "file" : "files"}
                    {peerID ? ` to ${peerID}` : ""}
                  </span>
                  <small className="text-gray-600 dark:text-gray-400 font-normal tabular-nums whitespace-nowrap ml-2">
                    {formatFileSize(totalBytes)}
                  </small>
                </DialogTitle>

                <ul className="mt-4 max-h-72 overflow-y-auto">
                  {entries.map((entry) => (
                    <li
                      key={entry.id}
                      className="flex justify-between items-center py-2 border-b border-gray-300 dark:border-gray-700"
                    >
                      <div className="flex items-center min-w-0 flex-1">
                        <FileTypeIcon
                          mimeType={entry.file.type}
                          filename={entry.file.name}
                        />
                        <div className="ml-3 min-w-0">
                          <p
                            title={entry.relativePath}
                            className="text-sm truncate"
                          >
                            {entry.file.name}
                          </p>
                          {entry.relativePath !== entry.file.name && (
                            <p className="text-xs text-gray-500 dark:text-gray-400 truncate">
                              {entry.relativePath}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center ml-2 flex-shrink-0 gap-2">
                        <small className="tabular-nums whitespace-nowrap">
                          {formatFileSize(entry.file.size)}
                        </small>
                        <button
                          type="button"
                          onClick={() => onRemoveEntry(entry.id)}
                          aria-label={`Remove ${entry.file.name}`}
                          className="text-gray-500 dark:text-gray-400 hover:text-red-600 dark:hover:text-red-400 p-1"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>

                <div className="flex items-center justify-between mt-4">
                  <button
                    type="button"
                    className="bg-white hover:bg-gray-100 dark:bg-gray-800 dark:hover:bg-gray-700 dark:border-gray-600 dark:text-gray-100 w-full p-2 rounded-lg text-sm border border-gray-400 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                    onClick={onClose}
                  >
                    Cancel
                  </button>
                  <div className="w-5" />
                  <button
                    ref={sendButtonRef}
                    type="button"
                    autoFocus
                    data-autofocus
                    disabled={entries.length === 0}
                    className="w-full p-2 bg-blue-800 hover:bg-blue-900 dark:bg-blue-600 dark:hover:bg-blue-700 disabled:opacity-50 text-white rounded-lg text-sm transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-1 dark:focus-visible:ring-offset-gray-900"
                    onClick={onConfirmSend}
                  >
                    Send
                  </button>
                </div>
              </DialogPanel>
            </TransitionChild>
          </div>
        </div>
      </Dialog>
    </Transition>
  );
};

export default SendFilesModal;
