import React, { FC } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import { FolderSync, Moon, Sun } from "lucide-react";
import { useTheme } from "../providers/ThemeProvider";
import { useWebSocket } from "../providers/WebSocketProvider";
import { useWebRTC } from "../providers/WebRTCProvider";
import { copyText } from "../utils/fileUtils";
import toast from "react-hot-toast";

const Navbar: FC = () => {
  const { theme, toggleTheme } = useTheme();
  const { id, isSocketConnected, socketStatus } = useWebSocket();
  const { signalingState, peerID } = useWebRTC();
  const router = useRouter();

  async function handleCopyId() {
    if (!id) return;
    if (await copyText(id.toString())) {
      toast.success(`Copied ID ${id}`);
    }
  }

  return (
    <header className="bg-[#1D1C1A] text-[#F5F2EB] border-b border-[#2F2E2A]">
      <nav className="mx-auto flex h-14 max-w-4xl items-center justify-between px-4 sm:px-6">
        <Link
          href="/"
          className="flex items-center gap-2.5 group focus:outline-none"
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#275D48] text-white transition group-hover:bg-[#347A5E]">
            <FolderSync className="h-4 w-4" />
          </span>
          <span className="text-lg font-semibold tracking-tight">
            FilesFi
          </span>
        </Link>

        <div className="flex items-center gap-2.5 sm:gap-3">
          {signalingState === "connected" && peerID ? (
            <span className="hidden sm:inline-flex items-center gap-2 rounded-md bg-[#2A2925] border border-[#3B3A35] px-2.5 py-1 text-xs text-[#E5E1D8]">
              <span className="h-2 w-2 rounded-full bg-emerald-400" />
              Connected to <span className="font-mono font-medium">{peerID}</span>
            </span>
          ) : isSocketConnected && id ? (
            <button
              type="button"
              onClick={handleCopyId}
              title="Click to copy your ID"
              className="hidden sm:inline-flex items-center gap-2 rounded-md bg-[#2A2925] hover:bg-[#34332E] border border-[#3B3A35] px-2.5 py-1 text-xs text-[#E5E1D8] transition"
            >
              <span className="h-2 w-2 rounded-full bg-emerald-400" />
              Your ID: <span className="font-mono font-medium">{id}</span>
            </button>
          ) : (
            <span className="hidden sm:inline-flex items-center gap-2 rounded-md bg-[#2A2925] border border-[#3B3A35] px-2.5 py-1 text-xs text-[#B7B2A8]">
              <span
                className={`h-2 w-2 rounded-full ${
                  socketStatus === "error" || socketStatus === "unconfigured"
                    ? "bg-rose-400"
                    : "bg-amber-400 animate-pulse"
                }`}
              />
              {socketStatus === "error" || socketStatus === "unconfigured"
                ? "Offline"
                : "Connecting"}
            </span>
          )}

          <Link
            href="/about"
            className={`rounded-md px-2.5 py-1.5 text-sm transition ${
              router.pathname === "/about"
                ? "bg-[#2F2E2A] text-white font-medium"
                : "text-[#C9C4BA] hover:text-white hover:bg-[#2A2925]"
            }`}
          >
            About
          </Link>

          <button
            type="button"
            onClick={toggleTheme}
            aria-label={
              theme === "dark" ? "Switch to light theme" : "Switch to dark theme"
            }
            className="inline-flex h-8 w-8 items-center justify-center rounded-md bg-[#2A2925] hover:bg-[#34332E] border border-[#3B3A35] text-[#E5E1D8] transition"
          >
            {theme === "dark" ? (
              <Sun className="h-4 w-4" />
            ) : (
              <Moon className="h-4 w-4" />
            )}
          </button>
        </div>
      </nav>
    </header>
  );
};

export default Navbar;
