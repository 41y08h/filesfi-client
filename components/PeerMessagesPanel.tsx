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
    <div className="mt-3 md:mt-4 bg-gray-100 border border-gray-300 rounded-lg overflow-hidden">
      {messages.length > 0 && (
        <div className="max-h-52 overflow-y-auto p-3 space-y-2 border-b border-gray-300">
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
                      ? "bg-blue-800 text-white"
                      : "bg-white border border-gray-300 text-gray-900"
                  }`}
                >
                  {renderMessageWithLinks(msg.text)}
                </div>
                <button
                  type="button"
                  onClick={() => handleCopy(msg)}
                  aria-label="Copy message"
                  title="Copy"
                  className="p-1.5 text-gray-500 hover:text-gray-900 flex-shrink-0"
                >
                  {copiedId === msg.id ? (
                    <Check className="w-3.5 h-3.5 text-green-700" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
            );
          })}
        </div>
      )}

      <form onSubmit={handleSubmit} className="flex items-center gap-2 p-2">
        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Send a message or link..."
          aria-label="Send a message or link"
          className="flex-1 min-w-0 bg-white border border-gray-300 rounded-lg px-3 py-1.5 text-sm outline-2 outline-blue-800"
        />
        <button
          type="submit"
          disabled={!draft.trim()}
          aria-label="Send message"
          className="inline-flex items-center gap-1.5 bg-blue-800 hover:bg-blue-900 disabled:opacity-45 text-white px-3.5 py-1.5 rounded-lg text-sm font-light transition"
        >
          <Send className="w-3.5 h-3.5" />
          Send
        </button>
      </form>
    </div>
  );
};

export default PeerMessagesPanel;
