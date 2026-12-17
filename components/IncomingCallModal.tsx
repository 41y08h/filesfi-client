import React, { FC, Fragment } from "react";
import {
  Dialog,
  DialogPanel,
  DialogTitle,
  Transition,
  TransitionChild,
} from "@headlessui/react";
import { MessageSquare, ShieldCheck, UserPlus } from "lucide-react";
import { useWebRTC } from "../providers/WebRTCProvider";
import formatFileSize from "../utils/formatFileSize";

const IncomingCallModal: FC = () => {
  const {
    signalingState,
    incomingCallMeta,
    incomingQueueCount,
    acceptIncomingCall,
    acceptAndTrustIncomingCall,
    rejectIncomingCall,
  } = useWebRTC();

  const isOpen = signalingState === "incoming" && incomingCallMeta !== null;
  const senderLabel = incomingCallMeta?.callerNickname || "Another device";
  const isMessageOnly = incomingCallMeta?.fileCount === 0;
  const hasCount =
    typeof incomingCallMeta?.fileCount === "number" &&
    incomingCallMeta.fileCount > 0;

  return (
    <Transition appear show={isOpen} as={Fragment}>
      <Dialog
        as="div"
        className="relative z-50"
        autoFocus
        onClose={rejectIncomingCall}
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
          <div className="fixed inset-0 bg-black/75 backdrop-blur-[2px]" aria-hidden="true" />
        </TransitionChild>

        <div className="fixed inset-0 overflow-y-auto">
          <div className="flex min-h-full items-center justify-center p-4">
            <TransitionChild
              as={Fragment}
              enter="transition-all duration-220 ease-[cubic-bezier(0.22,1,0.36,1)]"
              enterFrom="opacity-0 scale-95 translate-y-2"
              enterTo="opacity-100 scale-100 translate-y-0"
              leave="transition-all duration-150 ease-in"
              leaveFrom="opacity-100 scale-100 translate-y-0"
              leaveTo="opacity-0 scale-95 translate-y-2"
            >
              <DialogPanel className="bg-gray-200 dark:bg-gray-900 dark:text-gray-100 dark:border dark:border-gray-700 p-5 rounded-lg max-w-sm w-full shadow-xl text-center">
                <div className="relative mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-gray-900 dark:bg-gray-800 dark:border dark:border-gray-700 text-white">
                  <span
                    aria-hidden="true"
                    className="animate-ping-soft absolute inset-0 rounded-full border-2 border-blue-500/60"
                  />
                  {isMessageOnly ? (
                    <MessageSquare className="h-5 w-5" />
                  ) : (
                    <UserPlus className="h-5 w-5" />
                  )}
                </div>

                <DialogTitle className="font-bold text-base text-gray-900 dark:text-gray-100">
                  {isMessageOnly ? "Incoming Message" : "Incoming Files"}
                  {incomingQueueCount > 1 && (
                    <span className="ml-1.5 text-xs font-normal text-blue-800 dark:text-blue-400">
                      (1 of {incomingQueueCount})
                    </span>
                  )}
                </DialogTitle>

                <p className="mt-1.5 text-sm text-gray-700 dark:text-gray-300">
                  <span className="font-semibold">{senderLabel}</span> wants to
                  send{" "}
                  {isMessageOnly ? (
                    "a note / message"
                  ) : hasCount ? (
                    <>
                      <span className="font-semibold">
                        {incomingCallMeta?.fileCount}{" "}
                        {incomingCallMeta?.fileCount === 1 ? "file" : "files"}
                      </span>
                      {typeof incomingCallMeta?.totalBytes === "number" &&
                      incomingCallMeta.totalBytes > 0
                        ? ` (${formatFileSize(incomingCallMeta.totalBytes)})`
                        : ""}
                    </>
                  ) : (
                    "files or a message"
                  )}{" "}
                  to you.
                </p>

                <div className="flex items-center justify-between mt-5">
                  <button
                    type="button"
                    onClick={rejectIncomingCall}
                    className="pressable bg-white hover:bg-gray-100 dark:bg-gray-800 dark:hover:bg-gray-700 dark:border-gray-600 dark:text-gray-100 w-full p-2 rounded-lg text-sm border border-gray-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                  >
                    Decline
                  </button>
                  <div className="w-4" />
                  <button
                    type="button"
                    autoFocus
                    data-autofocus
                    onClick={acceptIncomingCall}
                    className="pressable w-full p-2 bg-blue-800 hover:bg-blue-900 dark:bg-blue-600 dark:hover:bg-blue-700 text-white rounded-lg text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-1 dark:focus-visible:ring-offset-gray-900"
                  >
                    Accept
                  </button>
                </div>

                <button
                  type="button"
                  onClick={acceptAndTrustIncomingCall}
                  className="mt-3 inline-flex items-center justify-center gap-1.5 text-xs text-blue-800 dark:text-blue-400 hover:underline font-medium"
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  Accept &amp; trust for auto-accept
                </button>
              </DialogPanel>
            </TransitionChild>
          </div>
        </div>
      </Dialog>
    </Transition>
  );
};

export default IncomingCallModal;
