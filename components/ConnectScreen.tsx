import React, {
  FC,
  FormEventHandler,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useRouter } from "next/router";
import QRCode from "react-qr-code";
import toast from "react-hot-toast";
import {
  Bell,
  BellOff,
  Copy,
  History,
  Link2,
  MonitorSmartphone,
  QrCode,
  RotateCcw,
  Share2,
  ShieldCheck,
  X,
} from "lucide-react";
import { useWebRTC } from "../providers/WebRTCProvider";
import { useWebSocket } from "../providers/WebSocketProvider";
import { copyText, parsePeerIdFromInput } from "../utils/fileUtils";
import formatFileSize from "../utils/formatFileSize";
import { requestNotificationPermission } from "../utils/alerts";
import FileInput from "./FileInput";
import HistoryModal from "./HistoryModal";
import QrScannerModal from "./QrScannerModal";

const subscribeNoop = () => () => {};

interface Props {
  onPickFiles?: () => void;
  onPickFolder?: () => void;
}

const ConnectScreen: FC<Props> = ({ onPickFiles, onPickFolder }) => {
  const router = useRouter();
  const { id, nearbyPeers } = useWebSocket();
  const {
    signalingState,
    peerID,
    myNickname,
    setMyNickname,
    lastPeer,
    clearLastPeer,
    recentPeers,
    removeRecentPeer,
    isPeerTrusted,
    queuedFiles,
    addQueuedFiles,
    removeQueuedFile,
    clearQueuedFiles,
    sessionHistory,
    clearSessionHistory,
    soundEnabled,
    setSoundEnabled,
    call,
    cancelOutgoingCall,
  } = useWebRTC();

  const canShareInvite = useSyncExternalStore(
    subscribeNoop,
    () => typeof navigator !== "undefined" && typeof navigator.share === "function",
    () => false
  );

  const [peerInput, setPeerInput] = useState("");
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const autoConnectHandledRef = useRef(false);

  const inviteUrl = useMemo(() => {
    if (!id) return "";
    if (typeof window === "undefined") return id.toString();
    return `${window.location.origin}/?peer=${id}`;
  }, [id]);

  useEffect(() => {
    if (!router.isReady || id === null || autoConnectHandledRef.current) return;

    const rawPeer = router.query.peer;
    if (!rawPeer) return;

    autoConnectHandledRef.current = true;
    const rawStr = Array.isArray(rawPeer) ? rawPeer[0] : rawPeer;
    const parsed = parsePeerIdFromInput(rawStr);

    void router.replace("/", undefined, { shallow: true }).then(() => {
      if (parsed === null) {
        toast.error("Invalid Peer ID in invite link");
        return;
      }

      if (parsed === id) {
        toast("That invite link belongs to this device");
        return;
      }

      setPeerInput(parsed.toString());
      call(parsed);
    });
  }, [router, id, call]);

  const handleCopyId = useCallback(async () => {
    if (!id) return;
    if (await copyText(id.toString())) toast.success("Copied");
  }, [id]);

  const handleCopyInviteLink = useCallback(async () => {
    if (!inviteUrl) return;
    if (await copyText(inviteUrl)) toast.success("Invite link copied");
  }, [inviteUrl]);

  const handleShareInvite = useCallback(async () => {
    if (!inviteUrl || !navigator.share) return;
    try {
      await navigator.share({
        title: "FilesFi Invite",
        text: id ? `Connect to my FilesFi ID ${id}` : "Connect on FilesFi",
        url: inviteUrl,
      });
    } catch {
      // Ignore cancelled share sheet
    }
  }, [id, inviteUrl]);

  const handleToggleAlerts = useCallback(async () => {
    const next = !soundEnabled;
    setSoundEnabled(next);
    if (next) {
      await requestNotificationPermission();
      toast.success("Sound & alerts enabled");
    } else {
      toast("Sound muted");
    }
  }, [setSoundEnabled, soundEnabled]);

  const handleSubmit: FormEventHandler = (event) => {
    event.preventDefault();
    const parsed = parsePeerIdFromInput(peerInput);
    if (parsed === null) {
      toast.error("Enter a valid 6-digit ID or invite link");
      return;
    }
    call(parsed);
  };

  const handleQrDetected = useCallback(
    (detectedId: number) => {
      setPeerInput(detectedId.toString());
      call(detectedId);
    },
    [call]
  );

  const visibleRecents = useMemo(
    () => recentPeers.filter((p) => p.id !== lastPeer?.id).slice(0, 4),
    [recentPeers, lastPeer?.id]
  );

  const queuedTotalBytes = useMemo(
    () => queuedFiles.reduce((sum, entry) => sum + entry.file.size, 0),
    [queuedFiles]
  );

  return (
    <div className="p-6 sm:p-8 flex-1 flex flex-col justify-center items-center">
      <QrScannerModal
        isOpen={isScannerOpen}
        onClose={() => setIsScannerOpen(false)}
        onDetected={handleQrDetected}
      />

      <HistoryModal
        isOpen={isHistoryOpen}
        entries={sessionHistory}
        onClose={() => setIsHistoryOpen(false)}
        onClear={clearSessionHistory}
        onReconnect={call}
      />

      <div className="flex flex-col items-center md:flex-row md:items-start md:justify-center gap-6 md:gap-8 w-full max-w-2xl">
        <div className="p-4 rounded-xl shadow-md bg-white flex-shrink-0 w-44 h-44 flex items-center justify-center border border-transparent dark:border-gray-700">
          <QRCode
            value={inviteUrl || "https://filesfi"}
            size={144}
            className="w-36 h-36"
          />
        </div>

        <div className="flex flex-col items-center md:items-start w-72 sm:w-80 min-h-[220px]">
          <div className="flex items-center justify-between w-full mb-1">
            <h1 className="text-2xl font-bold">Your ID</h1>
            {sessionHistory.length > 0 && (
              <button
                type="button"
                onClick={() => setIsHistoryOpen(true)}
                className="inline-flex items-center gap-1 text-xs text-blue-800 dark:text-blue-400 hover:underline whitespace-nowrap"
              >
                <History className="w-3.5 h-3.5" />
                History ({sessionHistory.length})
              </button>
            )}
          </div>

          <div className="flex items-center w-full">
            <p className="text-2xl font-extralight tabular-nums tracking-wider min-w-[6.75rem]">
              {id ?? "------"}
            </p>
            <button
              type="button"
              onClick={handleCopyId}
              disabled={!id}
              title="Copy ID"
              aria-label="Copy ID"
              className="rounded-lg border border-gray-400 dark:border-gray-600 bg-transparent hover:bg-gray-300/60 dark:hover:bg-gray-800 p-2 disabled:opacity-50 transition"
            >
              <Copy className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleCopyInviteLink}
              disabled={!inviteUrl}
              title="Copy invite link"
              aria-label="Copy invite link"
              className="rounded-lg border border-gray-400 dark:border-gray-600 bg-transparent hover:bg-gray-300/60 dark:hover:bg-gray-800 p-2 ml-2 disabled:opacity-50 transition"
            >
              <Link2 className="w-4 h-4" />
            </button>
            {canShareInvite && (
              <button
                type="button"
                onClick={() => void handleShareInvite()}
                disabled={!inviteUrl}
                title="Share invite"
                aria-label="Share invite"
                className="rounded-lg border border-gray-400 dark:border-gray-600 bg-transparent hover:bg-gray-300/60 dark:hover:bg-gray-800 p-2 ml-2 disabled:opacity-50 transition"
              >
                <Share2 className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={handleToggleAlerts}
              title={soundEnabled ? "Mute alerts" : "Enable sound & alerts"}
              aria-label={soundEnabled ? "Mute alerts" : "Enable sound & alerts"}
              className="rounded-lg border border-gray-400 dark:border-gray-600 bg-transparent hover:bg-gray-300/60 dark:hover:bg-gray-800 p-2 ml-2 transition"
            >
              {soundEnabled ? (
                <Bell className="w-4 h-4" />
              ) : (
                <BellOff className="w-4 h-4 text-gray-500 dark:text-gray-400" />
              )}
            </button>
          </div>

          <input
            type="text"
            value={myNickname}
            maxLength={32}
            onChange={(e) => setMyNickname(e.target.value)}
            placeholder="Your device name (optional)"
            aria-label="Your device name"
            className="mt-2.5 w-full rounded-lg px-2.5 py-1.5 text-xs border border-gray-300 dark:border-gray-700 bg-white/90 dark:bg-gray-950 text-gray-900 dark:text-gray-100 placeholder:text-gray-400 dark:placeholder:text-gray-500 outline-2 outline-blue-800 dark:outline-blue-500"
          />

          {signalingState === "connecting" ? (
            <div className="mt-4 flex flex-col items-center md:items-start w-full">
              <p className="text-sm text-gray-700 dark:text-gray-300">
                Connecting to{" "}
                <span className="font-semibold tabular-nums">{peerID}</span>...
              </p>
              <button
                type="button"
                onClick={cancelOutgoingCall}
                className="mt-2 inline-flex items-center gap-1.5 bg-white dark:bg-gray-800 border border-gray-400 dark:border-gray-600 text-gray-800 dark:text-gray-100 px-3 py-1.5 rounded-lg text-sm hover:bg-gray-100 dark:hover:bg-gray-700 transition"
              >
                <X className="w-4 h-4" />
                Cancel
              </button>
            </div>
          ) : (
            <>
              <form className="flex flex-col mt-3 w-full" onSubmit={handleSubmit}>
                <div className="flex">
                  <input
                    required
                    type="text"
                    inputMode="numeric"
                    autoFocus
                    value={peerInput}
                    onChange={(e) => setPeerInput(e.target.value)}
                    placeholder="Connect to ID"
                    aria-label="Connect to ID"
                    className="flex-1 min-w-0 rounded-lg p-2 outline-2 outline-blue-800 dark:outline-blue-500 border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-950 text-gray-900 dark:text-gray-100 placeholder:text-gray-400 dark:placeholder:text-gray-500"
                  />
                  <button
                    type="button"
                    onClick={() => setIsScannerOpen(true)}
                    title="Scan QR code"
                    aria-label="Scan QR code"
                    className="rounded-lg border border-transparent dark:border-gray-700 bg-gray-900 dark:bg-gray-800 text-white p-2 px-3 ml-2 hover:bg-gray-800 dark:hover:bg-gray-700 transition"
                  >
                    <QrCode className="w-4 h-4" />
                  </button>
                </div>
                <button
                  className="bg-blue-800 hover:bg-blue-900 dark:bg-blue-600 dark:hover:bg-blue-700 disabled:opacity-50 text-white p-2 py-1.5 rounded-lg font-light mt-2 transition"
                  type="submit"
                  disabled={!peerInput.trim()}
                >
                  Connect
                </button>
              </form>

              {nearbyPeers.length > 0 && (
                <div className="mt-3 w-full">
                  <p className="text-[11px] font-medium text-gray-600 dark:text-gray-400 mb-1.5 flex items-center gap-1">
                    <MonitorSmartphone className="w-3.5 h-3.5" />
                    Nearby devices (tap to connect)
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {nearbyPeers.map((peer) => (
                      <button
                        key={peer.id}
                        type="button"
                        onClick={() => call(peer.id)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-blue-300 dark:border-blue-800 bg-blue-50/90 hover:bg-blue-100 dark:bg-blue-950/60 dark:hover:bg-blue-900/60 px-2.5 py-1 text-xs text-gray-900 dark:text-gray-100 transition"
                      >
                        <span className="h-1.5 w-1.5 rounded-full bg-green-600 dark:bg-green-400" />
                        <span className="font-medium truncate max-w-[130px]">
                          {peer.nickname || `#${peer.id}`}
                        </span>
                        {peer.deviceLabel && (
                          <span className="text-[10px] text-gray-600 dark:text-gray-400">
                            {peer.deviceLabel}
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {lastPeer && (
                <div className="mt-3 w-full flex items-center justify-between gap-2 rounded-lg border border-gray-300 dark:border-gray-700 bg-gray-100 dark:bg-gray-800 px-3 py-1.5 text-xs">
                  <span className="truncate text-gray-700 dark:text-gray-300 inline-flex items-center gap-1">
                    {isPeerTrusted(lastPeer.id) && (
                      <ShieldCheck
                        aria-label="Trusted device"
                        className="w-3.5 h-3.5 text-green-700 dark:text-green-400 flex-shrink-0"
                      />
                    )}
                    <span>
                      Last:{" "}
                      <span className="font-medium">
                        {lastPeer.nickname
                          ? `${lastPeer.nickname} (${lastPeer.id})`
                          : lastPeer.id}
                      </span>
                    </span>
                  </span>
                  <div className="flex items-center gap-1 flex-shrink-0">
                    <button
                      type="button"
                      onClick={() => call(lastPeer.id)}
                      className="inline-flex items-center gap-1 text-blue-800 dark:text-blue-400 hover:underline font-medium"
                    >
                      <RotateCcw className="w-3 h-3" />
                      Reconnect
                    </button>
                    <button
                      type="button"
                      onClick={clearLastPeer}
                      aria-label="Dismiss recent peer"
                      className="text-gray-500 hover:text-gray-800 dark:text-gray-400 dark:hover:text-gray-200 p-0.5"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              )}

              {visibleRecents.length > 0 && (
                <div className="mt-2.5 w-full flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] text-gray-600 dark:text-gray-400">
                    Recent:
                  </span>
                  {visibleRecents.map((peer) => (
                    <span
                      key={peer.id}
                      className="inline-flex items-center gap-1 rounded-md border border-gray-300 dark:border-gray-700 bg-gray-100 dark:bg-gray-800 px-2 py-0.5 text-[11px]"
                    >
                      <button
                        type="button"
                        onClick={() => call(peer.id)}
                        className="text-blue-800 dark:text-blue-400 hover:underline font-medium"
                      >
                        {peer.nickname ? `${peer.nickname} (${peer.id})` : peer.id}
                      </button>
                      <button
                        type="button"
                        onClick={() => removeRecentPeer(peer.id)}
                        aria-label={`Remove recent peer ${peer.id}`}
                        className="text-gray-400 hover:text-gray-700 dark:hover:text-gray-200"
                      >
                        <X className="w-2.5 h-2.5" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* Pick / drop / paste files ahead of pairing ("drop first, connect second") */}
      <div className="mt-6 w-full max-w-xl">
        <FileInput
          compact
          label="Select, drop, or paste files to queue before connecting"
          onPickFiles={onPickFiles}
          onPickFolder={onPickFolder}
          onSelect={(entries) => {
            addQueuedFiles(entries);
            toast.success(`Queued ${entries.length} file(s) — connect to send`);
          }}
        />
        {queuedFiles.length > 0 && (
          <div className="mt-2 rounded-lg border border-gray-300 dark:border-gray-700 bg-gray-100 dark:bg-gray-800 px-3 py-2 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium text-gray-800 dark:text-gray-200 tabular-nums">
                Queued: {queuedFiles.length}{" "}
                {queuedFiles.length === 1 ? "file" : "files"} (
                {formatFileSize(queuedTotalBytes)}) — will send when connected
              </span>
              <button
                type="button"
                onClick={clearQueuedFiles}
                className="text-gray-600 dark:text-gray-400 hover:text-red-700 dark:hover:text-red-400"
              >
                Clear
              </button>
            </div>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {queuedFiles.slice(0, 6).map((entry) => (
                <span
                  key={entry.id}
                  className="inline-flex items-center gap-1 rounded bg-white dark:bg-gray-900 border border-gray-300 dark:border-gray-700 px-2 py-0.5 text-[11px] max-w-[180px]"
                >
                  <span className="truncate">{entry.file.name}</span>
                  <button
                    type="button"
                    onClick={() => removeQueuedFile(entry.id)}
                    aria-label={`Remove ${entry.file.name}`}
                    className="text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 flex-shrink-0"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
              {queuedFiles.length > 6 && (
                <span className="text-[11px] text-gray-500 dark:text-gray-400 self-center">
                  +{queuedFiles.length - 6} more
                </span>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default ConnectScreen;
