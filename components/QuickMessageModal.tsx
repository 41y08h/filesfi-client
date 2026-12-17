import React, {
  FC,
  FormEventHandler,
  Fragment,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  Dialog,
  DialogPanel,
  DialogTitle,
  Transition,
  TransitionChild,
} from "@headlessui/react";
import { ClipboardPaste, FileText, MessageSquare, Send, X } from "lucide-react";
import toast from "react-hot-toast";
import { NearbyPeer, PeerMessage } from "../interfaces/call";

interface Props {
  targets: NearbyPeer[];
  messages: PeerMessage[];
  initialDraft?: string;
  onClose: () => void;
  onSendNote: (targetIds: number[], text: string) => void;
  onSendNoteAsFile?: (targetIds: number[], text: string) => void;
}

const QuickMessageModal: FC<Props> = ({
  targets,
  messages,
  initialDraft = "",
  onClose,
  onSendNote,
  onSendNoteAsFile,
}) => {
  const [text, setText] = useState(initialDraft);
  const threadEndRef = useRef<HTMLDivElement | null>(null);
  const isOpen = targets.length > 0;

  const targetIds = targets.map((t) => t.id);
  const titleLabel =
    targets.length === 1
      ? targets[0].nickname
      : `${targets.length} devices`;
  const subLabel =
    targets.length === 1
      ? targets[0].deviceLabel || "Online device"
      : targets.map((t) => t.nickname).join(", ");

  const targetNames = targets.map((t) => t.nickname);
  const recentThread =
    targets.length === 1
      ? messages
          .filter((m) => {
            if (!m.peerName) return true;
            return targetNames.some(
              (name) =>
                m.peerName === name ||
                m.peerName?.split(", ").includes(name)
            );
          })
          .slice(-25)
      : [];

  useEffect(() => {
    if (isOpen && recentThread.length > 0) {
      threadEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [isOpen, recentThread.length]);

  const handleSubmit: FormEventHandler = (e) => {
    e.preventDefault();
    const cleaned = text.trim();
    if (!cleaned) return;
    onSendNote(targetIds, cleaned);
    setText("");
  };

  const handlePasteAndSend = async () => {
    if (!navigator.clipboard?.readText) {
      toast("Clipboard read unavailable — paste directly in the box");
      return;
    }

    try {
      const clip = (await navigator.clipboard.readText()).trim();
      if (!clip) {
        toast("Clipboard is empty");
        return;
      }
      onSendNote(targetIds, clip);
    } catch {
      toast("Clipboard permission blocked — paste directly in the box");
    }
  };

  const isLong = text.trim().length >= 120 || text.includes("\n");

  return (
    <Transition appear show={isOpen} as={Fragment}>
      <Dialog as="div" className="relative z-50" autoFocus onClose={onClose}>
        <TransitionChild
          as={Fragment}
          enter="ease-out duration-200 transition-opacity"
          enterFrom="opacity-0"
          enterTo="opacity-100"
          leave="ease-in duration-150 transition-opacity"
          leaveFrom="opacity-100"
          leaveTo="opacity-0"
        >
          <div
            className="fixed inset-0 bg-black/75 backdrop-blur-[2px]"
            aria-hidden="true"
          />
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
              <DialogPanel className="bg-gray-200 dark:bg-gray-900 dark:text-gray-100 dark:border dark:border-gray-700 p-5 rounded-xl max-w-md w-full shadow-2xl">
                <div className="flex items-start justify-between gap-3 pb-3 border-b border-gray-300 dark:border-gray-700">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="h-9 w-9 rounded-full bg-blue-800 dark:bg-blue-600 text-white flex items-center justify-center flex-shrink-0">
                      <MessageSquare className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <DialogTitle className="font-bold text-base truncate">
                        Chat with {titleLabel}
                      </DialogTitle>
                      <p className="text-xs text-gray-600 dark:text-gray-400 truncate">
                        {subLabel}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label="Close chat"
                    onClick={onClose}
                    className="p-1.5 text-gray-700 hover:text-black dark:text-gray-300 dark:hover:text-white rounded-lg hover:bg-gray-300/60 dark:hover:bg-gray-800 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {recentThread.length > 0 && (
                  <div className="mt-3 max-h-52 overflow-y-auto space-y-1.5 rounded-lg bg-white/75 dark:bg-gray-950/60 border border-gray-300 dark:border-gray-800 p-2.5">
                    {recentThread.map((msg) => (
                      <div
                        key={msg.id}
                        className={`text-xs px-2.5 py-1.5 rounded-lg max-w-[88%] whitespace-pre-wrap break-words ${
                          msg.direction === "up"
                            ? "animate-msg-up ml-auto bg-blue-800 dark:bg-blue-600 text-white"
                            : "animate-msg-down bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-700 text-gray-900 dark:text-gray-100"
                        }`}
                      >
                        {msg.text}
                      </div>
                    ))}
                    <div ref={threadEndRef} />
                  </div>
                )}

                <form onSubmit={handleSubmit} className="mt-3 space-y-3">
                  <textarea
                    rows={2}
                    autoFocus
                    data-autofocus
                    value={text}
                    onChange={(e) => setText(e.target.value)}
                    onKeyDown={(e) => {
                      if (
                        e.key === "Enter" &&
                        (e.ctrlKey || e.metaKey || (!e.shiftKey && !isLong))
                      ) {
                        e.preventDefault();
                        if (text.trim()) {
                          onSendNote(targetIds, text.trim());
                          setText("");
                        }
                      }
                    }}
                    placeholder="Type a message, note, or link..."
                    aria-label="Message or note text"
                    className="w-full rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-950 text-gray-900 dark:text-gray-100 placeholder:text-gray-400 dark:placeholder:text-gray-500 p-2.5 text-sm resize-y outline-2 outline-blue-800 dark:outline-blue-500"
                  />

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handlePasteAndSend()}
                        className="pressable inline-flex items-center gap-1.5 bg-white dark:bg-gray-800 hover:bg-gray-100 dark:hover:bg-gray-700 border border-gray-300 dark:border-gray-600 text-gray-800 dark:text-gray-100 px-3 py-1.5 rounded-lg text-xs"
                      >
                        <ClipboardPaste className="w-3.5 h-3.5" />
                        Paste &amp; Send
                      </button>

                      {isLong && onSendNoteAsFile && (
                        <button
                          type="button"
                          onClick={() => {
                            if (!text.trim()) return;
                            onSendNoteAsFile(targetIds, text.trim());
                            setText("");
                            onClose();
                          }}
                          className="animate-scale-pop pressable inline-flex items-center gap-1 bg-gray-900 dark:bg-gray-700 hover:bg-gray-800 text-white px-2.5 py-1.5 rounded-lg text-xs"
                        >
                          <FileText className="w-3.5 h-3.5" />
                          Send as .txt
                        </button>
                      )}
                    </div>

                    <button
                      type="submit"
                      disabled={!text.trim()}
                      className="pressable inline-flex items-center gap-1.5 bg-blue-800 hover:bg-blue-900 dark:bg-blue-600 dark:hover:bg-blue-700 disabled:opacity-45 text-white px-4 py-1.5 rounded-lg text-sm font-light"
                    >
                      <Send className="w-3.5 h-3.5" />
                      Send
                    </button>
                  </div>
                </form>
              </DialogPanel>
            </TransitionChild>
          </div>
        </div>
      </Dialog>
    </Transition>
  );
};

export default QuickMessageModal;
