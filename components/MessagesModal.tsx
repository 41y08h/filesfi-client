import React, {
  FC,
  FormEventHandler,
  Fragment,
  useEffect,
  useMemo,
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
import {
  Check,
  ClipboardCheck,
  Copy,
  FileText,
  MessageSquare,
  Send,
  Trash2,
  X,
} from "lucide-react";
import toast from "react-hot-toast";
import { NearbyPeer, PeerMessage } from "../interfaces/call";
import { copyText } from "../utils/fileUtils";

interface Props {
  isOpen: boolean;
  onClose: () => void;
  messages: PeerMessage[];
  onlinePeers: NearbyPeer[];
  draft: string;
  onChangeDraft: (text: string) => void;
  autoCopy: boolean;
  onToggleAutoCopy: (enabled: boolean) => void;
  onSendMessageToPeers: (targetIds: number[], text: string) => void;
  onSendTextAsFileToPeers: (targetIds: number[], text: string) => void;
  onClear?: () => void;
}

function renderMessageWithLinks(text: string) {
  const parts = text.split(/(https?:\/\/[^\s]+)/g);
  return parts.map((part, idx) =>
    /^https?:\/\/[^\s]+$/.test(part) ? (
      <a
        key={idx}
        href={part}
        target="_blank"
        rel="noopener noreferrer"
        className="underline break-all hover:opacity-80"
      >
        {part}
      </a>
    ) : (
      <React.Fragment key={idx}>{part}</React.Fragment>
    )
  );
}

const MessagesModal: FC<Props> = ({
  isOpen,
  onClose,
  messages,
  onlinePeers,
  draft,
  onChangeDraft,
  autoCopy,
  onToggleAutoCopy,
  onSendMessageToPeers,
  onSendTextAsFileToPeers,
  onClear,
}) => {
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (isOpen && messages.length > 0) {
      messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [isOpen, messages.length]);

  const onlineIdSet = useMemo(
    () => new Set(onlinePeers.map((p) => p.id)),
    [onlinePeers]
  );

  // Derive active target IDs cleanly without effects:
  // If 1 peer is online, auto-target it; otherwise keep chosen online peers.
  const effectiveTargetIds = useMemo(() => {
    const valid = selectedIds.filter((id) => onlineIdSet.has(id));
    if (valid.length > 0) return valid;
    if (onlinePeers.length === 1) return [onlinePeers[0].id];
    return [];
  }, [onlineIdSet, onlinePeers, selectedIds]);

  const effectiveTargetSet = useMemo(
    () => new Set(effectiveTargetIds),
    [effectiveTargetIds]
  );

  const togglePeer = (id: number) => {
    setSelectedIds((prev) => {
      const valid = prev.filter((pid) => onlineIdSet.has(pid));
      return valid.includes(id)
        ? valid.filter((pid) => pid !== id)
        : [...valid, id];
    });
  };

  const selectAllPeers = () => {
    if (effectiveTargetIds.length === onlinePeers.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(onlinePeers.map((p) => p.id));
    }
  };

  const resolveTargetsOrWarn = (): number[] | null => {
    if (onlinePeers.length === 0) {
      toast("Waiting for another device to come online");
      return null;
    }
    if (effectiveTargetIds.length === 0) {
      toast("Select a recipient chip above");
      return null;
    }
    return effectiveTargetIds;
  };

  const handleSubmit: FormEventHandler = (e) => {
    e.preventDefault();
    const cleaned = draft.trim();
    if (!cleaned) return;
    const targets = resolveTargetsOrWarn();
    if (!targets) return;
    onSendMessageToPeers(targets, cleaned);
    onChangeDraft("");
  };

  async function handleCopy(msg: PeerMessage) {
    if (await copyText(msg.text)) {
      setCopiedId(msg.id);
      toast.success("Copied");
      window.setTimeout(() => {
        setCopiedId((curr) => (curr === msg.id ? null : curr));
      }, 1500);
    }
  }

  function handleSendAsTxt() {
    const cleaned = draft.trim();
    if (!cleaned) return;
    const targets = resolveTargetsOrWarn();
    if (!targets) return;
    onSendTextAsFileToPeers(targets, cleaned);
    onChangeDraft("");
  }

  const isLongDraft = draft.trim().length >= 120 || draft.includes("\n");
  const targetLabel =
    onlinePeers.length === 0
      ? "No online devices right now..."
      : effectiveTargetIds.length === 0
      ? "Select a recipient..."
      : effectiveTargetIds.length === 1
      ? `Message ${
          onlinePeers.find((p) => p.id === effectiveTargetIds[0])?.nickname ||
          "device"
        }...`
      : `Message ${effectiveTargetIds.length} devices...`;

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

        <div className="fixed inset-0">
          <div className="flex h-[100dvh] w-screen items-stretch justify-stretch">
            <TransitionChild
              as={Fragment}
              enter="transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]"
              enterFrom="opacity-0 scale-[0.985]"
              enterTo="opacity-100 scale-100"
              leave="transition-all duration-150 ease-in"
              leaveFrom="opacity-100 scale-100"
              leaveTo="opacity-0 scale-[0.985]"
            >
              <DialogPanel className="bg-gray-100/95 dark:bg-gray-950/95 backdrop-blur-xl dark:text-gray-100 w-full h-full flex flex-col overflow-hidden">
                <div className="px-4 py-3 sm:px-6 bg-gray-900 dark:bg-gray-950 text-white border-b border-white/10 flex-shrink-0">
                  <div className="max-w-4xl mx-auto w-full flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <MessageSquare className="w-4 h-4 text-blue-400 flex-shrink-0" />
                    <DialogTitle className="font-semibold text-sm sm:text-base truncate">
                      Messages &amp; Notes
                      {messages.length > 0 && (
                        <span className="ml-1.5 text-xs font-normal text-gray-300 tabular-nums">
                          ({messages.length})
                        </span>
                      )}
                    </DialogTitle>
                  </div>

                  <div className="flex items-center gap-2 flex-shrink-0">
                    <button
                      type="button"
                      onClick={() => onToggleAutoCopy(!autoCopy)}
                      aria-pressed={autoCopy}
                      title={
                        autoCopy
                          ? "Auto-copy incoming messages enabled"
                          : "Enable auto-copy incoming messages"
                      }
                      className={`pressable inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] ${
                        autoCopy
                          ? "bg-blue-600 text-white"
                          : "text-gray-300 hover:text-white hover:bg-white/10"
                      }`}
                    >
                      <ClipboardCheck className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">Auto-copy</span>
                    </button>

                    {onClear && messages.length > 0 && (
                      <button
                        type="button"
                        onClick={onClear}
                        title="Clear all messages"
                        className="pressable text-xs inline-flex items-center gap-1 px-2 py-1 rounded text-gray-300 hover:text-white hover:bg-white/10 whitespace-nowrap"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Clear</span>
                      </button>
                    )}

                    <button
                      type="button"
                      aria-label="Close messages"
                      onClick={onClose}
                      className="pressable p-1 text-gray-300 hover:text-white rounded-lg hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  </div>
                </div>

                {/* Full-Screen Scrollable Thread */}
                <div className="flex-1 overflow-y-auto px-4 py-4 sm:px-6 bg-white/50 dark:bg-gray-950/60">
                  <div className="max-w-4xl mx-auto w-full min-h-full flex flex-col space-y-2.5">
                  {messages.length === 0 ? (
                    <div className="flex-1 flex flex-col items-center justify-center text-center text-gray-500 dark:text-gray-400">
                      <MessageSquare className="w-8 h-8 opacity-40 mb-2" />
                      <p className="text-sm font-medium text-gray-700 dark:text-gray-300">
                        No messages yet
                      </p>
                      <p className="text-xs mt-0.5">
                        Send a quick note or link to any online device below
                      </p>
                    </div>
                  ) : (
                    messages.map((msg) => {
                      const isUp = msg.direction === "up";
                      return (
                        <div
                          key={msg.id}
                          className={`${
                            isUp
                              ? "animate-msg-up items-end"
                              : "animate-msg-down items-start"
                          } flex flex-col gap-0.5`}
                        >
                          {msg.peerName && (
                            <span className="text-[10px] text-gray-500 dark:text-gray-400 px-1">
                              {isUp
                                ? `To ${msg.peerName}`
                                : `From ${msg.peerName}`}
                            </span>
                          )}
                          <div
                            className={`flex items-end gap-1.5 max-w-full ${
                              isUp ? "flex-row-reverse" : "flex-row"
                            }`}
                          >
                            <div
                              className={`max-w-[85%] rounded-xl px-3.5 py-2 text-sm whitespace-pre-wrap break-words shadow-sm ${
                                isUp
                                  ? "bg-blue-800 dark:bg-blue-600 text-white"
                                  : "bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-700 text-gray-900 dark:text-gray-100"
                              }`}
                            >
                              {renderMessageWithLinks(msg.text)}
                            </div>
                            <button
                              type="button"
                              onClick={() => handleCopy(msg)}
                              aria-label="Copy message"
                              title="Copy"
                              className="pressable p-1.5 text-gray-500 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-100 flex-shrink-0 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                            >
                              {copiedId === msg.id ? (
                                <Check className="animate-scale-pop w-3.5 h-3.5 text-green-700 dark:text-emerald-400" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                  <div ref={messagesEndRef} />
                  </div>
                </div>

                {/* Recipient Chips when 2+ devices are online */}
                {onlinePeers.length > 1 && (
                  <div className="px-4 sm:px-6 pt-2.5 pb-1 border-t border-gray-200 dark:border-gray-800 flex-shrink-0">
                    <div className="max-w-4xl mx-auto w-full flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] text-gray-600 dark:text-gray-400 mr-0.5">
                      To:
                    </span>
                    <button
                      type="button"
                      onClick={selectAllPeers}
                      className={`pressable rounded-full px-2.5 py-0.5 text-[11px] border ${
                        effectiveTargetIds.length === onlinePeers.length
                          ? "bg-gray-900 dark:bg-gray-100 text-white dark:text-gray-900 border-gray-900 dark:border-gray-100 font-medium"
                          : "bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-300 border-gray-300 dark:border-gray-700 hover:border-gray-500"
                      }`}
                    >
                      All ({onlinePeers.length})
                    </button>
                    {onlinePeers.map((peer) => {
                      const active = effectiveTargetSet.has(peer.id);
                      return (
                        <button
                          key={peer.id}
                          type="button"
                          onClick={() => togglePeer(peer.id)}
                          className={`pressable inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] border ${
                            active
                              ? "bg-blue-800 dark:bg-blue-600 text-white border-blue-800 dark:border-blue-600 font-medium"
                              : "bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-300 border-gray-300 dark:border-gray-700 hover:border-blue-500"
                          }`}
                        >
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${
                              active ? "bg-green-300" : "bg-green-500"
                            }`}
                          />
                          <span className="truncate max-w-[140px]">
                            {peer.nickname}
                          </span>
                        </button>
                      );
                    })}
                    </div>
                  </div>
                )}

                <form
                  onSubmit={handleSubmit}
                  className="px-4 py-3 sm:px-6 border-t border-gray-200 dark:border-gray-800 bg-gray-100/90 dark:bg-gray-900/90 flex-shrink-0"
                >
                  <div className="max-w-4xl mx-auto w-full flex items-center gap-2">
                  <input
                    type="text"
                    autoFocus
                    data-autofocus
                    value={draft}
                    onChange={(e) => onChangeDraft(e.target.value)}
                    placeholder={targetLabel}
                    aria-label="Send a message, note, or link"
                    className="flex-1 min-w-0 bg-white dark:bg-gray-950 border border-gray-300 dark:border-gray-700 text-gray-900 dark:text-gray-100 placeholder:text-gray-400 dark:placeholder:text-gray-500 rounded-lg px-3.5 py-2.5 text-sm outline-2 outline-blue-800 dark:outline-blue-500"
                  />

                  {isLongDraft && (
                    <button
                      type="button"
                      onClick={handleSendAsTxt}
                      title="Send text as a .txt file"
                      className="animate-scale-pop pressable inline-flex items-center gap-1 bg-gray-900 dark:bg-gray-700 hover:bg-gray-800 dark:hover:bg-gray-600 text-white px-2.5 py-2.5 rounded-lg text-xs whitespace-nowrap flex-shrink-0"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>.txt</span>
                    </button>
                  )}

                  <button
                    type="submit"
                    disabled={!draft.trim() || onlinePeers.length === 0}
                    aria-label="Send message"
                    className="pressable inline-flex items-center gap-1.5 bg-blue-800 hover:bg-blue-900 dark:bg-blue-600 dark:hover:bg-blue-700 disabled:opacity-45 text-white px-4 py-2.5 rounded-lg text-xs sm:text-sm font-medium whitespace-nowrap flex-shrink-0"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Send</span>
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

export default MessagesModal;
