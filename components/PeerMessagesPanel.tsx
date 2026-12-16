import React, { FC, FormEventHandler, useState } from "react";
import {
  Check,
  ClipboardPaste,
  Copy,
  FileText,
  MessageSquare,
  Send,
  Trash2,
} from "lucide-react";
import toast from "react-hot-toast";
import { PeerMessage } from "../interfaces/call";
import { copyText } from "../utils/fileUtils";

interface Props {
  messages: PeerMessage[];
  canSend?: boolean;
  autoCopy: boolean;
  onToggleAutoCopy: (enabled: boolean) => void;
  onSendMessage: (text: string) => void;
  onSendTextAsFile: (text: string) => void;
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

const PeerMessagesPanel: FC<Props> = ({
  messages,
  canSend = true,
  autoCopy,
  onToggleAutoCopy,
  onSendMessage,
  onSendTextAsFile,
  onClear,
}) => {
  const [draft, setDraft] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const handleSubmit: FormEventHandler = (e) => {
    e.preventDefault();
    if (!draft.trim()) return;
    onSendMessage(draft);
    setDraft("");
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

  async function handlePasteAndSend() {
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
      onSendMessage(clip);
    } catch {
      toast("Clipboard permission blocked — paste directly in the box");
    }
  }

  function handleSendAsTxt() {
    if (!draft.trim()) return;
    onSendTextAsFile(draft);
    setDraft("");
  }

  const isLongDraft = draft.trim().length >= 120 || draft.includes("\n");

  return (
    <div className="mt-4 bg-gray-100 dark:bg-gray-800/80 border border-gray-300 dark:border-gray-700 rounded-lg overflow-hidden">
      <div className="px-4 py-2 bg-gray-800 dark:bg-gray-950 text-white flex items-center justify-between gap-2 border-b border-transparent dark:border-gray-800">
        <div className="flex items-center gap-2 text-sm font-light">
          <MessageSquare className="w-3.5 h-3.5" />
          <span>
            Messages
            {messages.length > 0 && (
              <span className="ml-1.5 text-xs text-gray-300 tabular-nums">
                ({messages.length})
              </span>
            )}
          </span>
        </div>

        <div className="flex items-center gap-3">
          <label className="inline-flex items-center gap-1.5 text-xs text-gray-200 hover:text-white cursor-pointer select-none whitespace-nowrap">
            <input
              type="checkbox"
              checked={autoCopy}
              onChange={(e) => onToggleAutoCopy(e.target.checked)}
              className="rounded accent-blue-600 cursor-pointer"
            />
            <span>Auto-copy</span>
          </label>
          {onClear && messages.length > 0 && (
            <button
              type="button"
              onClick={onClear}
              className="text-xs inline-flex items-center text-gray-300 hover:text-white transition whitespace-nowrap"
            >
              <Trash2 className="mr-1 w-3 h-3" />
              <span>Clear</span>
            </button>
          )}
        </div>
      </div>

      {messages.length > 0 && (
        <div
          className={`max-h-52 overflow-y-auto p-3 space-y-2 ${
            canSend ? "border-b border-gray-300 dark:border-gray-700" : ""
          }`}
        >
          {messages.map((msg) => {
            const isUp = msg.direction === "up";
            return (
              <div
                key={msg.id}
                className={`flex items-end gap-2 ${
                  isUp ? "justify-end" : "justify-start"
                }`}
              >
                <div
                  className={`max-w-[82%] rounded-lg px-3 py-2 text-sm whitespace-pre-wrap break-words ${
                    isUp
                      ? "bg-blue-800 dark:bg-blue-600 text-white"
                      : "bg-white dark:bg-gray-900 border border-gray-300 dark:border-gray-700 text-gray-900 dark:text-gray-100"
                  }`}
                >
                  {renderMessageWithLinks(msg.text)}
                </div>
                <button
                  type="button"
                  onClick={() => handleCopy(msg)}
                  aria-label="Copy message"
                  title="Copy"
                  className="p-1.5 text-gray-500 hover:text-gray-900 dark:text-gray-400 dark:hover:text-gray-100 flex-shrink-0"
                >
                  {copiedId === msg.id ? (
                    <Check className="w-3.5 h-3.5 text-green-700 dark:text-emerald-400" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
            );
          })}
        </div>
      )}

      {canSend && (
        <form onSubmit={handleSubmit} className="flex items-center gap-2 p-2.5">
          <input
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Send a message or link..."
            aria-label="Send a message or link"
            className="flex-1 min-w-0 bg-white dark:bg-gray-950 border border-gray-300 dark:border-gray-700 text-gray-900 dark:text-gray-100 placeholder:text-gray-400 dark:placeholder:text-gray-500 rounded-lg px-3 py-1.5 text-sm outline-2 outline-blue-800 dark:outline-blue-500"
          />

          <button
            type="button"
            onClick={handlePasteAndSend}
            title="Paste clipboard & send"
            className="inline-flex items-center gap-1 bg-white dark:bg-gray-900 hover:bg-gray-50 dark:hover:bg-gray-700 border border-gray-300 dark:border-gray-700 text-gray-800 dark:text-gray-200 px-2.5 py-1.5 rounded-lg text-xs transition whitespace-nowrap flex-shrink-0"
          >
            <ClipboardPaste className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Paste & Send</span>
          </button>

          {isLongDraft && (
            <button
              type="button"
              onClick={handleSendAsTxt}
              title="Send text as a .txt file"
              className="inline-flex items-center gap-1 bg-gray-900 dark:bg-gray-700 hover:bg-gray-800 dark:hover:bg-gray-600 text-white px-2.5 py-1.5 rounded-lg text-xs transition whitespace-nowrap flex-shrink-0"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>As .txt</span>
            </button>
          )}

          <button
            type="submit"
            disabled={!draft.trim()}
            aria-label="Send message"
            className="inline-flex items-center gap-1.5 bg-blue-800 hover:bg-blue-900 dark:bg-blue-600 dark:hover:bg-blue-700 disabled:opacity-45 text-white px-3.5 py-1.5 rounded-lg text-sm font-light transition whitespace-nowrap flex-shrink-0"
          >
            <Send className="w-3.5 h-3.5" />
            <span>Send</span>
          </button>
        </form>
      )}
    </div>
  );
};

export default PeerMessagesPanel;
