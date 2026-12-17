import React, { FC, Fragment } from "react";
import {
  Dialog,
  DialogPanel,
  DialogTitle,
  Transition,
  TransitionChild,
} from "@headlessui/react";
import { History, Trash2, X } from "lucide-react";
import { SessionHistoryEntry } from "../interfaces/call";
import formatFileSize from "../utils/formatFileSize";

interface Props {
  isOpen: boolean;
  entries: SessionHistoryEntry[];
  onlinePeerIds?: Set<number>;
  onClose: () => void;
  onClear: () => void;
  onReconnect: (peerId: number) => void;
}

const HistoryModal: FC<Props> = ({
  isOpen,
  entries,
  onlinePeerIds,
  onClose,
  onClear,
  onReconnect,
}) => {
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
          <div className="fixed inset-0 bg-black/75 backdrop-blur-[2px]" aria-hidden="true" />
        </TransitionChild>

        <div className="fixed inset-0 overflow-y-auto">
          <div className="flex min-h-full items-center justify-center p-4">
            <TransitionChild
              as={Fragment}
              enter="transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]"
              enterFrom="opacity-0 scale-95 translate-y-2"
              enterTo="opacity-100 scale-100 translate-y-0"
              leave="transition-all duration-150 ease-in"
              leaveFrom="opacity-100 scale-100 translate-y-0"
              leaveTo="opacity-0 scale-95 translate-y-2"
            >
              <DialogPanel className="bg-gray-200 dark:bg-gray-900 dark:text-gray-100 dark:border dark:border-gray-700 p-5 rounded-lg max-w-lg w-full shadow-xl">
                <div className="flex items-center justify-between pb-3 border-b border-gray-300 dark:border-gray-700">
                  <DialogTitle className="flex items-center gap-2 font-bold text-base">
                    <History className="w-4 h-4" />
                    Transfer History
                  </DialogTitle>
                  <div className="flex items-center gap-2">
                    {entries.length > 0 && (
                      <button
                        type="button"
                        onClick={onClear}
                        className="inline-flex items-center gap-1 text-xs text-gray-600 dark:text-gray-400 hover:text-red-700 dark:hover:text-red-400"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Clear
                      </button>
                    )}
                    <button
                      type="button"
                      aria-label="Close history"
                      autoFocus={entries.length === 0}
                      data-autofocus={entries.length === 0 ? true : undefined}
                      onClick={onClose}
                      className="p-1 text-gray-700 hover:text-black dark:text-gray-300 dark:hover:text-white rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {entries.length === 0 ? (
                  <p className="py-10 text-center text-sm text-gray-600 dark:text-gray-400">
                    No completed transfer sessions yet.
                  </p>
                ) : (
                  <ul className="mt-3 max-h-80 overflow-y-auto space-y-2">
                    {entries.map((item, index) => {
                      const isOnline = onlinePeerIds?.has(item.peerId) ?? false;
                      return (
                        <li
                          key={item.id}
                          style={{ animationDelay: `${Math.min(index * 30, 240)}ms` }}
                          className="animate-fade-slide-up rounded-lg border border-gray-300 dark:border-gray-700 bg-slate-100 dark:bg-gray-800 p-3 text-xs transition-shadow hover:shadow-sm"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-sm text-gray-900 dark:text-gray-100">
                              {item.peerNickname || "Device"}
                            </span>
                            {isOnline ? (
                              <button
                                type="button"
                                autoFocus={index === 0}
                                data-autofocus={index === 0 ? true : undefined}
                                onClick={() => {
                                  onClose();
                                  onReconnect(item.peerId);
                                }}
                                className="text-blue-800 dark:text-blue-400 hover:underline font-medium rounded px-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                              >
                                Send
                              </button>
                            ) : (
                              <span className="text-[11px] text-gray-500 dark:text-gray-400">
                                Offline
                              </span>
                            )}
                          </div>
                          <p className="mt-1 text-gray-600 dark:text-gray-400">
                            {new Date(item.endedAt).toLocaleString()} ·{" "}
                            {item.filesSent} sent, {item.filesReceived} received (
                            {formatFileSize(item.totalBytes)})
                          </p>
                          {item.fileNames.length > 0 && (
                            <p className="mt-1 text-gray-500 dark:text-gray-400 truncate">
                              {item.fileNames.join(", ")}
                            </p>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </DialogPanel>
            </TransitionChild>
          </div>
        </div>
      </Dialog>
    </Transition>
  );
};

export default HistoryModal;
