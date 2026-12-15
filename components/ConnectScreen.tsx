import React, {
  FC,
  FormEventHandler,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useRouter } from "next/router";
import QRCode from "react-qr-code";
import toast from "react-hot-toast";
import {
  Bell,
  BellOff,
  Copy,
  Link2,
  QrCode,
  RotateCcw,
  X,
} from "lucide-react";
import { useWebRTC } from "../providers/WebRTCProvider";
import { useWebSocket } from "../providers/WebSocketProvider";
import { copyText, parsePeerIdFromInput } from "../utils/fileUtils";
import { requestNotificationPermission } from "../utils/alerts";
import QrScannerModal from "./QrScannerModal";

const ConnectScreen: FC = () => {
  const router = useRouter();
  const { id } = useWebSocket();
  const {
    signalingState,
    peerID,
    myNickname,
    setMyNickname,
    lastPeer,
    clearLastPeer,
    soundEnabled,
    setSoundEnabled,
    call,
    cancelOutgoingCall,
  } = useWebRTC();

  const [peerInput, setPeerInput] = useState("");
  const [isScannerOpen, setIsScannerOpen] = useState(false);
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

  return (
    <div className="p-8 flex-1 flex justify-center items-center">
      <QrScannerModal
        isOpen={isScannerOpen}
        onClose={() => setIsScannerOpen(false)}
        onDetected={handleQrDetected}
      />

      <div className="flex flex-col items-center md:flex-row md:justify-center">
        <div className="p-4 rounded-xl shadow-md bg-white mb-6 md:mb-0 md:mr-6">
          <QRCode
            value={inviteUrl || "https://filesfi"}
            className="w-36 h-auto"
          />
        </div>

        <div className="flex flex-col items-center md:items-start">
          <h1 className="text-2xl font-bold mb-1">Your ID</h1>
          <div className="flex items-center">
            <p className="text-2xl font-extralight mr-2">{id ?? "------"}</p>
            <button
              type="button"
              onClick={handleCopyId}
              disabled={!id}
              title="Copy ID"
              aria-label="Copy ID"
              className="rounded-lg border border-gray-400 p-2 hover:bg-gray-300/60 disabled:opacity-50 transition"
            >
              <Copy className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleCopyInviteLink}
              disabled={!inviteUrl}
              title="Copy invite link"
              aria-label="Copy invite link"
              className="rounded-lg border border-gray-400 p-2 ml-2 hover:bg-gray-300/60 disabled:opacity-50 transition"
            >
              <Link2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleToggleAlerts}
              title={soundEnabled ? "Mute alerts" : "Enable sound & alerts"}
              aria-label={soundEnabled ? "Mute alerts" : "Enable sound & alerts"}
              className="rounded-lg border border-gray-400 p-2 ml-2 hover:bg-gray-300/60 transition"
            >
              {soundEnabled ? (
                <Bell className="w-4 h-4" />
              ) : (
                <BellOff className="w-4 h-4 text-gray-500" />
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
            className="mt-2.5 w-full rounded-lg px-2.5 py-1.5 text-xs border border-gray-300 bg-white/90 outline-2 outline-blue-800"
          />

          {signalingState === "connecting" ? (
            <div className="mt-4 flex flex-col items-center md:items-start">
              <p className="text-sm text-gray-700">
                Connecting to <span className="font-semibold">{peerID}</span>...
              </p>
              <button
                type="button"
                onClick={cancelOutgoingCall}
                className="mt-2 inline-flex items-center gap-1.5 bg-white border border-gray-400 text-gray-800 px-3 py-1.5 rounded-lg text-sm hover:bg-gray-100 transition"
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
                    className="flex-1 rounded-lg p-2 outline-2 outline-blue-800 border border-gray-300 bg-white"
                  />
                  <button
                    type="button"
                    onClick={() => setIsScannerOpen(true)}
                    title="Scan QR code"
                    aria-label="Scan QR code"
                    className="rounded-lg border bg-gray-900 text-white p-2 px-3 ml-2 hover:bg-gray-800 transition"
                  >
                    <QrCode className="w-4 h-4" />
                  </button>
                </div>
                <button
                  className="bg-blue-800 hover:bg-blue-900 disabled:opacity-50 text-white p-2 py-1.5 rounded-lg font-light mt-2 transition"
                  type="submit"
                  disabled={!peerInput.trim()}
                >
                  Connect
                </button>
              </form>

              {lastPeer && (
                <div className="mt-3 w-full flex items-center justify-between gap-2 rounded-lg border border-gray-300 bg-gray-100 px-3 py-1.5 text-xs">
                  <span className="truncate text-gray-700">
                    Last:{" "}
                    <span className="font-medium">
                      {lastPeer.nickname
                        ? `${lastPeer.nickname} (${lastPeer.id})`
                        : lastPeer.id}
                    </span>
                  </span>
                  <div className="flex items-center gap-1 flex-shrink-0">
                    <button
                      type="button"
                      onClick={() => call(lastPeer.id)}
                      className="inline-flex items-center gap-1 text-blue-800 hover:underline font-medium"
                    >
                      <RotateCcw className="w-3 h-3" />
                      Reconnect
                    </button>
                    <button
                      type="button"
                      onClick={clearLastPeer}
                      aria-label="Dismiss recent peer"
                      className="text-gray-500 hover:text-gray-800 p-0.5"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export default ConnectScreen;
