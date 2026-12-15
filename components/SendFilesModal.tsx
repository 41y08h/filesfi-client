import React, { FC, Fragment, useRef } from "react";
import {
  Dialog,
  DialogPanel,
  DialogTitle,
  Transition,
  TransitionChild,
} from "@headlessui/react";
import { Send, Trash2, X } from "lucide-react";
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
        initialFocus={sendButtonRef}
        onClose={onClose}
      >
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
            className="fixed inset-0 bg-[#1D1C1A]/55"
            aria-hidden="true"
          />
        </TransitionChild>

        <div className="fixed inset-0 overflow-y-auto">
          <div className="flex min-h-full items-center justify-center p-4">
            <TransitionChild
              as={Fragment}
              enter="ease-out duration-200"
              enterFrom="opacity-0 scale-95 translate-y-2"
              enterTo="opacity-100 scale-100 translate-y-0"
              leave="ease-in duration-150"
              leaveFrom="opacity-100 scale-100 translate-y-0"
              leaveTo="opacity-0 scale-95 translate-y-2"
            >
              <DialogPanel className="w-full max-w-lg rounded-xl border border-[#CFCAC0] dark:border-[#2E2D29] bg-[#F7F5F0] dark:bg-[#20201D] p-5 shadow-xl">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <DialogTitle className="text-base font-semibold">
                      Send {entries.length}{" "}
                      {entries.length === 1 ? "file" : "files"}
                      {peerID ? (
                        <span className="font-normal text-[#5C5952] dark:text-[#A5A096]">
                          {" "}
                          to <span className="font-mono">{peerID}</span>
                        </span>
                      ) : null}
                    </DialogTitle>
                    <p className="mt-0.5 text-xs text-[#5C5952] dark:text-[#A5A096]">
                      Total size: {formatFileSize(totalBytes)}
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-label="Close"
                    onClick={onClose}
                    className="rounded-lg p-1.5 text-[#5C5952] hover:bg-[#ECE9E1] dark:hover:bg-[#2A2925] transition"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                <ul className="mt-4 max-h-72 overflow-y-auto subtle-scroll divide-y divide-[#E2DDD2] dark:divide-[#2D2C28] rounded-lg border border-[#CFCAC0] dark:border-[#2E2D29] bg-[#EFECE5] dark:bg-[#171715]">
                  {entries.map((entry) => (
                    <li
                      key={entry.id}
                      className="flex items-center justify-between gap-3 px-3 py-2.5"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <FileTypeIcon
                          mimeType={entry.file.type}
                          filename={entry.file.name}
                        />
                        <div className="min-w-0">
                          <p
                            title={entry.relativePath}
                            className="truncate text-sm font-medium"
                          >
                            {entry.file.name}
                          </p>
                          <p className="text-xs text-[#5C5952] dark:text-[#A5A096] truncate">
                            {formatFileSize(entry.file.size)}
                            {entry.relativePath !== entry.file.name
                              ? ` · ${entry.relativePath}`
                              : ""}
                          </p>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => onRemoveEntry(entry.id)}
                        aria-label={`Remove ${entry.file.name}`}
                        className="rounded-lg p-1.5 text-[#6E6A61] hover:text-rose-600 transition flex-shrink-0"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </li>
                  ))}
                </ul>

                <div className="mt-5 flex items-center justify-end gap-2.5">
                  <button
                    type="button"
                    onClick={onClose}
                    className="rounded-lg border border-[#CFCAC0] dark:border-[#34332E] bg-[#ECE9E1] dark:bg-[#292824] hover:bg-[#E2DFD5] px-4 py-2 text-sm font-medium transition"
                  >
                    Cancel
                  </button>
                  <button
                    ref={sendButtonRef}
                    type="button"
                    disabled={entries.length === 0}
                    onClick={onConfirmSend}
                    className="inline-flex items-center gap-2 rounded-lg bg-[#275D48] hover:bg-[#1E4B3A] disabled:opacity-45 px-4 py-2 text-sm font-medium text-white transition"
                  >
                    <Send className="h-3.5 w-3.5" />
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
