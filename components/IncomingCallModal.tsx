import React, { FC, Fragment } from "react";
import {
  Dialog,
  DialogPanel,
  DialogTitle,
  Transition,
  TransitionChild,
} from "@headlessui/react";
import { Check, UserPlus, X } from "lucide-react";
import { useWebRTC } from "../providers/WebRTCProvider";

const IncomingCallModal: FC = () => {
  const {
    signalingState,
    incomingCallerId,
    acceptIncomingCall,
    rejectIncomingCall,
  } = useWebRTC();

  const isOpen = signalingState === "incoming" && incomingCallerId !== undefined;

  return (
    <Transition appear show={isOpen} as={Fragment}>
      <Dialog
        as="div"
        className="relative z-50"
        onClose={rejectIncomingCall}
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
              <DialogPanel className="w-full max-w-sm rounded-xl border border-[#CFCAC0] dark:border-[#2E2D29] bg-[#F7F5F0] dark:bg-[#20201D] p-6 shadow-xl text-center">
                <div className="relative mx-auto mb-4 flex h-14 w-14 items-center justify-center">
                  <span className="absolute inset-0 rounded-full border border-[#275D48]/40 animate-pulse-ring" />
                  <span className="relative flex h-11 w-11 items-center justify-center rounded-xl bg-[#275D48] text-white">
                    <UserPlus className="h-5 w-5" />
                  </span>
                </div>

                <DialogTitle className="text-lg font-semibold">
                  Incoming connection
                </DialogTitle>

                <p className="mt-1.5 text-sm text-[#5C5952] dark:text-[#A5A096]">
                  Device{" "}
                  <span className="font-mono font-semibold text-[#1D1C1A] dark:text-white">
                    {incomingCallerId}
                  </span>{" "}
                  wants to share files with you.
                </p>

                <div className="mt-5 grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={rejectIncomingCall}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#CFCAC0] dark:border-[#34332E] bg-[#ECE9E1] dark:bg-[#292824] hover:bg-[#E2DFD5] px-4 py-2 text-sm font-medium transition"
                  >
                    <X className="h-4 w-4" />
                    Decline
                  </button>
                  <button
                    type="button"
                    onClick={acceptIncomingCall}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#275D48] hover:bg-[#1E4B3A] px-4 py-2 text-sm font-medium text-white transition"
                  >
                    <Check className="h-4 w-4" />
                    Accept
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

export default IncomingCallModal;
