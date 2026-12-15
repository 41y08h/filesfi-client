import React, { FC, FormEventHandler, useState } from "react";
import { Check, Copy, Send } from "lucide-react";
import toast from "react-hot-toast";
import { PeerMessage } from "../interfaces/call";
import { copyText } from "../utils/fileUtils";

interface Props {
  messages: PeerMessage[];
  onSendMessage: (text: string) => void;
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

const PeerMessagesPanel: FC<Props> = ({ messages, onSendMessage }) => {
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

  return (
    <section className="rounded-xl border border-[#CFCAC0] dark:border-[#2E2D29] bg-[#F7F5F0] dark:bg-[#20201D] paper-card overflow-hidden">
      {messages.length > 0 && (
        <div className="max-h-52 overflow-y-auto subtle-scroll p-3.5 space-y-2 border-b border-[#DDD8CD] dark:border-[#2E2D29]">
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
                  className={`max-w-[82%] rounded-xl px-3.5 py-2 text-sm whitespace-pre-wrap break-words ${
                    isUp
                      ? "bg-[#1D1C1A] text-[#F5F2EB] dark:bg-[#2F2E2A]"
                      : "bg-[#E6E2D8] text-[#1D1C1A] dark:bg-[#292824] dark:text-[#F2EFE9]"
                  }`}
                >
                  {renderMessageWithLinks(msg.text)}
                </div>
                <button
                  type="button"
                  onClick={() => handleCopy(msg)}
                  aria-label="Copy message"
                  title="Copy"
                  className="rounded-lg p-1.5 text-[#6E6A61] hover:bg-[#ECE9E1] dark:hover:bg-[#2A2925] transition flex-shrink-0"
                >
                  {copiedId === msg.id ? (
                    <Check className="h-3.5 w-3.5 text-[#275D48] dark:text-emerald-400" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>
            );
          })}
        </div>
      )}

      <form onSubmit={handleSubmit} className="flex items-center gap-2 p-2.5">
        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Send a message or link..."
          aria-label="Send a message or link"
          className="flex-1 min-w-0 bg-transparent px-2.5 py-1.5 text-sm placeholder:text-[#8E897E] focus:outline-none"
        />
        <button
          type="submit"
          disabled={!draft.trim()}
          aria-label="Send message"
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D1C1A] dark:bg-[#F2EFE9] hover:opacity-90 disabled:opacity-35 px-3.5 py-1.5 text-xs font-medium text-[#F7F5F0] dark:text-[#1D1C1A] transition"
        >
          <Send className="h-3.5 w-3.5" />
          Send
        </button>
      </form>
    </section>
  );
};

export default PeerMessagesPanel;
