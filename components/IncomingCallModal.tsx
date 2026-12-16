import React, { FC, Fragment } from "react";
import {
  Dialog,
  DialogPanel,
  DialogTitle,
  Transition,
  TransitionChild,
} from "@headlessui/react";
import { ShieldCheck, UserPlus } from "lucide-react";
import { useWebRTC } from "../providers/WebRTCProvider";

const IncomingCallModal: FC = () => {
  const {
    signalingState,
    incomingCallerId,
    acceptIncomingCall,
    acceptAndTrustIncomingCall,
    rejectIncomingCall,
  } = useWebRTC();

  const isOpen = signalingState === "incoming" && incomingCallerId !== undefined;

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
              <DialogPanel className="bg-gray-200 dark:bg-gray-900 dark:text-gray-100 dark:border dark:border-gray-700 p-5 rounded-lg max-w-sm w-full shadow-xl text-center">
                <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-gray-900 dark:bg-gray-800 dark:border dark:border-gray-700 text-white">
                  <UserPlus className="h-5 w-5" />
                </div>

                <DialogTitle className="font-bold text-base text-gray-900 dark:text-gray-100">
                  Incoming Connection
                </DialogTitle>

                <p className="mt-1.5 text-sm text-gray-700 dark:text-gray-300">
                  Device <span className="font-semibold">{incomingCallerId}</span>{" "}
                  wants to connect and share files with you.
                </p>

                <div className="flex items-center justify-between mt-5">
                  <button
                    type="button"
                    onClick={rejectIncomingCall}
                    className="bg-white hover:bg-gray-100 dark:bg-gray-800 dark:hover:bg-gray-700 dark:border-gray-600 dark:text-gray-100 w-full p-2 rounded-lg text-sm border border-gray-400 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                  >
                    Decline
                  </button>
                  <div className="w-4" />
                  <button
                    type="button"
                    autoFocus
                    data-autofocus
                    onClick={acceptIncomingCall}
                    className="w-full p-2 bg-blue-800 hover:bg-blue-900 dark:bg-blue-600 dark:hover:bg-blue-700 text-white rounded-lg text-sm transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-1 dark:focus-visible:ring-offset-gray-900"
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
