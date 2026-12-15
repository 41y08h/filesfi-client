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
import { ArrowRight, Copy, Link2, Loader2, QrCode, X } from "lucide-react";
import { useWebRTC } from "../providers/WebRTCProvider";
import { useWebSocket } from "../providers/WebSocketProvider";
import { copyText, parsePeerIdFromInput } from "../utils/fileUtils";
import QrScannerModal from "./QrScannerModal";

const ConnectScreen: FC = () => {
  const router = useRouter();
  const { id } = useWebSocket();
  const { signalingState, peerID, call, cancelOutgoingCall } = useWebRTC();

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

    void router.replace("/", undefined, { shallow: true });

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
  }, [router, id, call]);

  const handleCopyId = useCallback(async () => {
    if (!id) return;
    if (await copyText(id.toString())) toast.success("Copied ID");
  }, [id]);

  const handleCopyInviteLink = useCallback(async () => {
    if (!inviteUrl) return;
    if (await copyText(inviteUrl)) toast.success("Copied invite link");
  }, [inviteUrl]);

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

  const formattedId = id
    ? `${id.toString().slice(0, 3)} ${id.toString().slice(3)}`
    : "--- ---";

  return (
    <div className="flex-1 flex items-center justify-center p-4 sm:p-8">
      <QrScannerModal
        isOpen={isScannerOpen}
        onClose={() => setIsScannerOpen(false)}
        onDetected={handleQrDetected}
      />

      <div className="w-full max-w-2xl rounded-xl border border-[#CFCAC0] dark:border-[#2E2D29] bg-[#F7F5F0] dark:bg-[#20201D] paper-card p-6 sm:p-8">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-8 items-center">
          {/* Left: Your QR & ID */}
          <div className="flex flex-col items-center md:items-start text-center md:text-left">
            <div className="rounded-xl border border-[#CFCAC0] bg-white p-3.5 shadow-sm">
              <QRCode
                value={inviteUrl || "https://filesfi"}
                size={136}
                bgColor="#ffffff"
                fgColor="#1D1C1A"
              />
            </div>

            <div className="mt-4">
              <p className="text-xs font-medium text-[#5C5952] dark:text-[#A5A096]">
                Your ID
              </p>
              <p className="mt-0.5 font-mono text-3xl font-semibold tracking-tight tabular-nums">
                {formattedId}
              </p>
            </div>

            <div className="mt-3 flex items-center gap-2">
              <button
                type="button"
                onClick={handleCopyId}
                disabled={!id}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#CFCAC0] dark:border-[#34332E] bg-[#ECE9E1] dark:bg-[#292824] hover:bg-[#E2DFD5] dark:hover:bg-[#32312C] disabled:opacity-50 px-3 py-1.5 text-xs font-medium transition"
              >
                <Copy className="h-3.5 w-3.5" />
                Copy ID
              </button>
              <button
                type="button"
                onClick={handleCopyInviteLink}
                disabled={!inviteUrl}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#CFCAC0] dark:border-[#34332E] bg-[#ECE9E1] dark:bg-[#292824] hover:bg-[#E2DFD5] dark:hover:bg-[#32312C] disabled:opacity-50 px-3 py-1.5 text-xs font-medium transition"
              >
                <Link2 className="h-3.5 w-3.5" />
                Copy link
              </button>
            </div>
          </div>

          {/* Right: Connect to another device */}
          <div className="md:border-l md:border-[#DDD8CD] dark:md:border-[#32312C] md:pl-8">
            {signalingState === "connecting" ? (
              <div className="flex flex-col items-center text-center py-6">
                <Loader2 className="h-7 w-7 animate-spin text-[#275D48] dark:text-emerald-400 mb-3" />
                <p className="text-base font-semibold">
                  Connecting to <span className="font-mono">{peerID}</span>...
                </p>
                <p className="mt-1 text-xs text-[#5C5952] dark:text-[#A5A096]">
                  Waiting for the other device to accept
                </p>
                <button
                  type="button"
                  onClick={cancelOutgoingCall}
                  className="mt-5 inline-flex items-center gap-1.5 rounded-lg border border-[#CFCAC0] dark:border-[#34332E] bg-[#ECE9E1] dark:bg-[#292824] hover:bg-[#E2DFD5] px-4 py-2 text-xs font-medium transition"
                >
                  <X className="h-3.5 w-3.5" />
                  Cancel
                </button>
              </div>
            ) : (
              <div>
                <h1 className="text-xl font-semibold tracking-tight">
                  Connect to a device
                </h1>
                <p className="mt-1 text-xs text-[#5C5952] dark:text-[#A5A096]">
                  Enter a 6-digit ID, paste an invite link, or scan a QR code.
                </p>

                <form onSubmit={handleSubmit} className="mt-4 space-y-2.5">
                  <div className="flex gap-2">
                    <input
                      type="text"
                      inputMode="numeric"
                      autoFocus
                      value={peerInput}
                      onChange={(e) => setPeerInput(e.target.value)}
                      placeholder="Enter ID or invite link"
                      aria-label="Enter ID or invite link"
                      className="flex-1 min-w-0 rounded-lg border border-[#C6C0B4] dark:border-[#383630] bg-white dark:bg-[#171715] px-3.5 py-2.5 text-sm font-mono placeholder:font-sans placeholder:text-[#8E897E] focus:border-[#275D48] dark:focus:border-emerald-400 focus:outline-none transition"
                    />
                    <button
                      type="button"
                      onClick={() => setIsScannerOpen(true)}
                      title="Scan QR code"
                      aria-label="Scan QR code"
                      className="inline-flex items-center justify-center rounded-lg border border-[#C6C0B4] dark:border-[#383630] bg-[#1D1C1A] hover:bg-[#2D2B28] px-3.5 text-[#F5F2EB] transition"
                    >
                      <QrCode className="h-4 w-4" />
                    </button>
                  </div>

                  <button
                    type="submit"
                    disabled={!peerInput.trim()}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#275D48] hover:bg-[#1E4B3A] disabled:opacity-45 disabled:pointer-events-none px-4 py-2.5 text-sm font-medium text-white transition"
                  >
                    Connect
                    <ArrowRight className="h-4 w-4" />
                  </button>
                </form>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default ConnectScreen;
