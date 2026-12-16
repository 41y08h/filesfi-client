import React, {
  FC,
  FormEventHandler,
  useCallback,
  useMemo,
  useState,
} from "react";
import toast from "react-hot-toast";
import {
  Bell,
  BellOff,
  Check,
  CheckSquare,
  History,
  LayoutGrid,
  Loader2,
  Monitor,
  MonitorSmartphone,
  Pencil,
  Radar,
  Radio,
  RotateCcw,
  Search,
  Send,
  ShieldCheck,
  Smartphone,
  Square,
  Tablet,
  X,
} from "lucide-react";
import { NearbyPeer } from "../interfaces/call";
import { useWebRTC } from "../providers/WebRTCProvider";
import { useWebSocket } from "../providers/WebSocketProvider";
import { requestNotificationPermission } from "../utils/alerts";
import ConnectingScreen from "./ConnectingScreen";
import HistoryModal from "./HistoryModal";

interface Props {
  hasPayload: boolean;
  onSendToPeers: (peerIds: number[]) => void;
}

interface PositionedNode {
  peer: NearbyPeer;
  x: number;
  y: number;
  delayMs: number;
}

function DeviceKindIcon({
  deviceLabel,
  className = "w-5 h-5",
}: {
  deviceLabel?: string;
  className?: string;
}) {
  const lower = (deviceLabel || "").toLowerCase();
  if (lower.includes("android") || lower.includes("iphone")) {
    return <Smartphone className={className} />;
  }
  if (lower.includes("ipad")) {
    return <Tablet className={className} />;
  }
  return <Monitor className={className} />;
}

/**
 * Arranges up to 12 discovered devices around the center hub in a circular
 * network topology with balanced radial coordinates (percentage-based).
 */
function layoutRadialNodes(peers: NearbyPeer[]): PositionedNode[] {
  const visible = peers.slice(0, 12);
  const count = visible.length;
  if (count === 0) return [];

  if (count <= 6) {
    const rx = count === 2 ? 32 : 34;
    const ry = count === 1 ? 30 : 33;
    return visible.map((peer, idx) => {
      const angle = -Math.PI / 2 + (idx * 2 * Math.PI) / count;
      return {
        peer,
        x: 50 + Math.cos(angle) * rx,
        y: 50 + Math.sin(angle) * ry,
        delayMs: idx * 350,
      };
    });
  }

  const innerCount = Math.min(4, Math.floor(count / 2));
  const outerCount = count - innerCount;
  const result: PositionedNode[] = [];

  for (let i = 0; i < innerCount; i++) {
    const angle = -Math.PI / 4 + (i * 2 * Math.PI) / innerCount;
    result.push({
      peer: visible[i],
      x: 50 + Math.cos(angle) * 23,
      y: 50 + Math.sin(angle) * 24,
      delayMs: i * 320,
    });
  }

  for (let i = 0; i < outerCount; i++) {
    const angle = -Math.PI / 2 + (i * 2 * Math.PI) / outerCount;
    result.push({
      peer: visible[innerCount + i],
      x: 50 + Math.cos(angle) * 38,
      y: 50 + Math.sin(angle) * 36,
      delayMs: (innerCount + i) * 280,
    });
  }

  return result;
}

const RING_RADIUS = 28;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

const ConnectScreen: FC<Props> = ({ hasPayload, onSendToPeers }) => {
  const { isSocketConnected, nearbyPeers } = useWebSocket();
  const {
    peerActivities,
    timelineFiles,
    myNickname,
    setMyNickname,
    isPeerTrusted,
    sessionHistory,
    clearSessionHistory,
    soundEnabled,
    setSoundEnabled,
    cancelPeerTransfer,
  } = useWebRTC();

  const [isEditingName, setIsEditingName] = useState(false);
  const [draftNickname, setDraftNickname] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const [viewMode, setViewMode] = useState<"network" | "list">("network");
  const [multiSelectMode, setMultiSelectMode] = useState(false);
  const [selectedPeerIds, setSelectedPeerIds] = useState<Set<number>>(
    new Set()
  );
  const [hoveredPeerId, setHoveredPeerId] = useState<number | null>(null);

  const onlinePeerIds = useMemo(
    () => new Set(nearbyPeers.map((p) => p.id)),
    [nearbyPeers]
  );

  // Drop selected IDs that go offline automatically via derived list
  const activeSelectedIds = useMemo(
    () => Array.from(selectedPeerIds).filter((pid) => onlinePeerIds.has(pid)),
    [onlinePeerIds, selectedPeerIds]
  );
  const activeSelectedSet = useMemo(
    () => new Set(activeSelectedIds),
    [activeSelectedIds]
  );

  const filteredPeers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return nearbyPeers;
    return nearbyPeers.filter(
      (p) =>
        p.nickname.toLowerCase().includes(q) ||
        (p.deviceLabel && p.deviceLabel.toLowerCase().includes(q))
    );
  }, [nearbyPeers, searchQuery]);

  const radialNodes = useMemo(
    () => layoutRadialNodes(filteredPeers),
    [filteredPeers]
  );

  // Compute live aggregate progress per peer from active/paused timeline files
  const peerProgressMap = useMemo(() => {
    const map = new Map<number, { total: number; done: number }>();
    timelineFiles.forEach((f) => {
      if (
        f.peerId === undefined ||
        (f.status !== "transferring" && f.status !== "paused")
      ) {
        return;
      }
      const acc = map.get(f.peerId) ?? { total: 0, done: 0 };
      const totalBytes = Math.max(1, f.size);
      acc.total += totalBytes;
      acc.done += Math.min(totalBytes, f.bytesTransferred);
      map.set(f.peerId, acc);
    });

    const pct = new Map<number, number>();
    map.forEach((acc, pid) => {
      pct.set(pid, Math.min(100, Math.round((acc.done / acc.total) * 100)));
    });
    return pct;
  }, [timelineFiles]);

  const activeSessionCount = useMemo(
    () => Object.keys(peerActivities).length,
    [peerActivities]
  );

  const togglePeerSelected = useCallback((peerId: number) => {
    setSelectedPeerIds((prev) => {
      const next = new Set(prev);
      if (next.has(peerId)) next.delete(peerId);
      else next.add(peerId);
      return next;
    });
  }, []);

  const handleTapDevice = useCallback(
    (peer: NearbyPeer) => {
      if (multiSelectMode) {
        togglePeerSelected(peer.id);
        return;
      }
      if (!hasPayload) {
        toast(
          `Select files or type a note above first, then tap ${peer.nickname}`
        );
        return;
      }
      onSendToPeers([peer.id]);
    },
    [hasPayload, multiSelectMode, onSendToPeers, togglePeerSelected]
  );

  const handleSendToSelected = useCallback(() => {
    if (activeSelectedIds.length === 0) {
      toast("Select at least one device first");
      return;
    }
    if (!hasPayload) {
      toast("Select files or type a note above first");
      return;
    }
    onSendToPeers(activeSelectedIds);
    setSelectedPeerIds(new Set());
    setMultiSelectMode(false);
  }, [activeSelectedIds, hasPayload, onSendToPeers]);

  const handleSendToAllOnline = useCallback(() => {
    if (nearbyPeers.length === 0) return;
    if (!hasPayload) {
      toast("Select files or type a note above first");
      return;
    }
    onSendToPeers(nearbyPeers.map((p) => p.id));
    setSelectedPeerIds(new Set());
    setMultiSelectMode(false);
  }, [hasPayload, nearbyPeers, onSendToPeers]);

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

  const openNameEditor = () => {
    setDraftNickname(myNickname);
    setIsEditingName(true);
  };

  const handleSaveNickname: FormEventHandler = (e) => {
    e.preventDefault();
    const cleaned = draftNickname.trim().slice(0, 32);
    setMyNickname(cleaned);
    setIsEditingName(false);
    toast.success(
      cleaned ? `Nickname updated to ${cleaned}` : "Restored default nickname"
    );
  };

  const handleResetNickname = () => {
    setMyNickname("");
    setIsEditingName(false);
    toast("Restored auto-assigned nickname");
  };

  if (!isSocketConnected) {
    return (
      <div className="mt-4 bg-gray-100/90 dark:bg-gray-800/80 border border-gray-300 dark:border-gray-700 rounded-lg p-4">
        <ConnectingScreen compact />
      </div>
    );
  }

  return (
    <div className="animate-fade-slide-up mt-4 bg-gray-100/90 dark:bg-gray-800/80 border border-gray-300 dark:border-gray-700 rounded-lg p-4 sm:p-5">
      <HistoryModal
        isOpen={isHistoryOpen}
        entries={sessionHistory}
        onlinePeerIds={onlinePeerIds}
        onClose={() => setIsHistoryOpen(false)}
        onClear={clearSessionHistory}
        onReconnect={(targetId) => {
          const match = nearbyPeers.find((p) => p.id === targetId);
          if (match) handleTapDevice(match);
        }}
      />

      {/* Device Identity & View Actions Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-gray-300 dark:border-gray-700">
        {isEditingName ? (
          <form
            onSubmit={handleSaveNickname}
            className="flex items-center gap-1.5 flex-1 min-w-[200px] max-w-sm"
          >
            <input
              type="text"
              autoFocus
              maxLength={32}
              value={draftNickname}
              onChange={(e) => setDraftNickname(e.target.value)}
              placeholder="Enter nickname (blank for auto)"
              aria-label="Your public nickname"
              className="flex-1 min-w-0 rounded-md px-2.5 py-1 text-sm border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-950 text-gray-900 dark:text-gray-100 outline-2 outline-blue-800 dark:outline-blue-500"
            />
            <button
              type="submit"
              title="Save nickname"
              aria-label="Save nickname"
              className="rounded-md bg-blue-800 hover:bg-blue-900 dark:bg-blue-600 dark:hover:bg-blue-700 text-white p-1.5 transition"
            >
              <Check className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handleResetNickname}
              title="Use auto-assigned nickname"
              aria-label="Reset to auto-assigned nickname"
              className="rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-200 p-1.5 transition"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setIsEditingName(false)}
              title="Cancel"
              aria-label="Cancel rename"
              className="rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-200 p-1.5 transition"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </form>
        ) : (
          <div className="flex items-center gap-2 min-w-0">
            <span
              className="h-2.5 w-2.5 rounded-full bg-green-600 dark:bg-green-400 flex-shrink-0"
              aria-hidden="true"
            />
            <span className="text-xs text-gray-600 dark:text-gray-400 whitespace-nowrap">
              You are
            </span>
            <span className="font-semibold text-sm sm:text-base text-gray-900 dark:text-gray-100 truncate">
              {myNickname}
            </span>
            <button
              type="button"
              onClick={openNameEditor}
              title="Rename device"
              aria-label="Rename device"
              className="inline-flex items-center gap-1 rounded-md border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 hover:bg-gray-50 dark:hover:bg-gray-700 px-2 py-0.5 text-[11px] text-gray-700 dark:text-gray-300 transition flex-shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
            >
              <Pencil className="w-3 h-3" />
              <span>Rename</span>
            </button>
          </div>
        )}

        <div className="flex items-center gap-1.5 flex-shrink-0 flex-wrap">
          {nearbyPeers.length > 1 && (
            <button
              type="button"
              onClick={() => {
                setMultiSelectMode((prev) => !prev);
                setSelectedPeerIds(new Set());
              }}
              aria-pressed={multiSelectMode}
              title="Select multiple devices to send to at once"
              className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs transition whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
                multiSelectMode
                  ? "border-blue-700 bg-blue-800 text-white dark:border-blue-500 dark:bg-blue-600"
                  : "border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 hover:bg-gray-50 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-200"
              }`}
            >
              {multiSelectMode ? (
                <CheckSquare className="w-3.5 h-3.5" />
              ) : (
                <Square className="w-3.5 h-3.5" />
              )}
              <span>Multi-send</span>
            </button>
          )}

          {sessionHistory.length > 0 && (
            <button
              type="button"
              onClick={() => setIsHistoryOpen(true)}
              className="inline-flex items-center gap-1 rounded-md border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 hover:bg-gray-50 dark:hover:bg-gray-700 px-2.5 py-1 text-xs text-blue-800 dark:text-blue-400 font-medium transition whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
            >
              <History className="w-3.5 h-3.5" />
              <span>History ({sessionHistory.length})</span>
            </button>
          )}

          <button
            type="button"
            onClick={() =>
              setViewMode((prev) => (prev === "network" ? "list" : "network"))
            }
            title={
              viewMode === "network"
                ? "Switch to grid view"
                : "Switch to circular network view"
            }
            aria-label={
              viewMode === "network"
                ? "Switch to grid view"
                : "Switch to circular network view"
            }
            className="inline-flex items-center gap-1 rounded-md border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 hover:bg-gray-50 dark:hover:bg-gray-700 px-2 py-1 text-xs text-gray-700 dark:text-gray-200 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
          >
            {viewMode === "network" ? (
              <LayoutGrid className="w-3.5 h-3.5" />
            ) : (
              <Radar className="w-3.5 h-3.5" />
            )}
            <span className="hidden sm:inline">
              {viewMode === "network" ? "Grid" : "Network"}
            </span>
          </button>

          <button
            type="button"
            onClick={handleToggleAlerts}
            title={soundEnabled ? "Mute alerts" : "Enable sound & alerts"}
            aria-label={soundEnabled ? "Mute alerts" : "Enable sound & alerts"}
            className="rounded-md border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 hover:bg-gray-50 dark:hover:bg-gray-700 p-1.5 text-gray-800 dark:text-gray-200 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
          >
            {soundEnabled ? (
              <Bell className="w-4 h-4" />
            ) : (
              <BellOff className="w-4 h-4 text-gray-500 dark:text-gray-400" />
            )}
          </button>
        </div>
      </div>

      {/* Sub-header + Multi-send CTA bar */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <MonitorSmartphone className="w-4 h-4 text-gray-700 dark:text-gray-300" />
          <h2 className="text-sm font-medium text-gray-900 dark:text-gray-100">
            Online devices
            <span className="ml-1.5 text-xs font-normal text-gray-600 dark:text-gray-400 tabular-nums">
              ({nearbyPeers.length})
            </span>
          </h2>
          {activeSessionCount > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full bg-blue-100 dark:bg-blue-950/70 text-blue-900 dark:text-blue-300 px-2 py-0.5 text-[11px] font-medium tabular-nums">
              <span className="h-1.5 w-1.5 rounded-full bg-blue-600 dark:bg-blue-400 animate-pulse" />
              {activeSessionCount} active
            </span>
          )}
        </div>

        {multiSelectMode ? (
          <div className="flex items-center gap-2 flex-wrap">
            {hasPayload && (
              <>
                <button
                  type="button"
                  onClick={handleSendToSelected}
                  disabled={activeSelectedIds.length === 0}
                  className="inline-flex items-center gap-1.5 rounded-md bg-blue-800 hover:bg-blue-900 dark:bg-blue-600 dark:hover:bg-blue-700 disabled:opacity-45 text-white px-3 py-1 text-xs font-medium transition"
                >
                  <Send className="w-3 h-3" />
                  Send to {activeSelectedIds.length || "selected"}
                </button>
                <button
                  type="button"
                  onClick={handleSendToAllOnline}
                  className="inline-flex items-center gap-1 rounded-md border border-blue-400 dark:border-blue-700 bg-white dark:bg-gray-900 hover:bg-blue-50 dark:hover:bg-blue-950/60 text-blue-800 dark:text-blue-300 px-2.5 py-1 text-xs font-medium transition"
                >
                  Send to all ({nearbyPeers.length})
                </button>
              </>
            )}
            {!hasPayload && (
              <span className="text-xs text-gray-600 dark:text-gray-400">
                Select devices below, then add files or a note above
              </span>
            )}
          </div>
        ) : (
          <div className="flex items-center gap-2">
            {hasPayload && nearbyPeers.length > 1 && (
              <button
                type="button"
                onClick={handleSendToAllOnline}
                className="inline-flex items-center gap-1 rounded-md border border-blue-300 dark:border-blue-800 bg-white dark:bg-gray-900 hover:bg-blue-50 dark:hover:bg-blue-950/60 text-blue-800 dark:text-blue-300 px-2.5 py-0.5 text-xs font-medium transition"
              >
                <Send className="w-3 h-3" />
                Send to all ({nearbyPeers.length})
              </button>
            )}
            <span className="text-xs text-gray-600 dark:text-gray-400">
              {hasPayload
                ? "Tap any device node to send"
                : "Add files or a note above, then tap a device"}
            </span>
          </div>
        )}
      </div>

      {nearbyPeers.length >= 6 && (
        <div className="mt-2.5 flex items-center gap-2 bg-white dark:bg-gray-950 border border-gray-300 dark:border-gray-700 rounded-lg px-3 py-1.5">
          <Search className="w-3.5 h-3.5 text-gray-500 dark:text-gray-400 flex-shrink-0" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter devices by nickname..."
            aria-label="Filter online devices"
            className="flex-1 text-xs bg-transparent text-gray-900 dark:text-gray-100 placeholder:text-gray-400 dark:placeholder:text-gray-500 focus:outline-none min-w-0"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              aria-label="Clear filter"
              className="text-gray-400 hover:text-gray-700 dark:hover:text-gray-200"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      {/* Visual Circular Network View */}
      {viewMode === "network" ? (
        <div className="mt-3">
          <div className="relative w-full h-[360px] sm:h-[420px] rounded-xl overflow-hidden border border-gray-300 dark:border-gray-700 bg-gradient-to-b from-white/85 to-slate-100/90 dark:from-gray-900/90 dark:to-gray-950/95 shadow-inner">
            {/* Concentric Radar Rings */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[48%] aspect-square rounded-full border border-dashed border-gray-300/80 dark:border-gray-700/70"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[82%] aspect-square rounded-full border border-gray-200/90 dark:border-gray-800/80"
            />
            <div
              aria-hidden="true"
              className="animate-radar-pulse pointer-events-none absolute left-1/2 top-1/2 w-36 h-36 rounded-full border border-blue-600/35 dark:border-blue-400/30"
            />
            <div
              aria-hidden="true"
              style={{ animationDelay: "1.6s" }}
              className="animate-radar-pulse pointer-events-none absolute left-1/2 top-1/2 w-36 h-36 rounded-full border border-blue-600/30 dark:border-blue-400/25"
            />

            {/* SVG Radial Links */}
            {radialNodes.length > 0 && (
              <svg
                viewBox="0 0 100 100"
                preserveAspectRatio="none"
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 w-full h-full"
              >
                {radialNodes.map(({ peer, x, y }) => {
                  const activity = peerActivities[peer.id];
                  const isTransferring = Boolean(activity);
                  const isSelected = activeSelectedSet.has(peer.id);
                  const isActiveLink =
                    isTransferring ||
                    isSelected ||
                    hoveredPeerId === peer.id ||
                    hasPayload;
                  return (
                    <line
                      key={peer.id}
                      x1="50"
                      y1="50"
                      x2={x}
                      y2={y}
                      stroke="currentColor"
                      strokeWidth={
                        isTransferring ? "0.7" : isSelected ? "0.6" : "0.38"
                      }
                      strokeDasharray={isActiveLink ? "2 1.6" : "1.5 1.8"}
                      className={
                        activity?.phase === "active"
                          ? "text-emerald-600 dark:text-emerald-400 animate-dash-flow"
                          : activity?.phase === "connecting"
                          ? "text-blue-700 dark:text-blue-400 animate-dash-flow"
                          : isSelected || hoveredPeerId === peer.id
                          ? "text-blue-600 dark:text-blue-400 animate-dash-flow"
                          : hasPayload
                          ? "text-blue-500/45 dark:text-blue-400/40 animate-dash-flow"
                          : "text-gray-400/70 dark:text-gray-600/80"
                      }
                    />
                  );
                })}
              </svg>
            )}

            {/* Center Hub Node (This Device) */}
            <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-10 flex flex-col items-center pointer-events-none">
              <div className="relative h-16 w-16 sm:h-20 sm:w-20 rounded-full bg-gray-900 dark:bg-gray-950 text-white border-2 border-blue-600 dark:border-blue-500 shadow-lg flex flex-col items-center justify-center">
                <Radio className="w-5 h-5 sm:w-6 sm:h-6 text-blue-300" />
                <span className="text-[9px] uppercase tracking-wider text-gray-300 mt-0.5">
                  You
                </span>
                <span className="absolute top-0.5 right-0.5 h-3 w-3 rounded-full bg-green-500 ring-2 ring-white dark:ring-gray-900" />
              </div>
              <span className="mt-1 px-2 py-0.5 rounded-full bg-gray-900/90 dark:bg-gray-950/95 text-white text-[10px] sm:text-[11px] font-medium max-w-[130px] truncate shadow-sm">
                {myNickname}
              </span>
            </div>

            {nearbyPeers.length === 0 && (
              <div className="pointer-events-none absolute inset-x-4 bottom-4 text-center">
                <p className="text-xs sm:text-sm text-gray-700 dark:text-gray-300 font-light">
                  Scanning for online devices...
                </p>
                <p className="text-[11px] text-gray-500 dark:text-gray-400 mt-0.5">
                  Open FilesFi on another device to join the network
                </p>
              </div>
            )}

            {nearbyPeers.length > 0 && filteredPeers.length === 0 && (
              <div className="pointer-events-none absolute inset-x-4 bottom-4 text-center text-xs text-gray-500 dark:text-gray-400">
                No online devices match &ldquo;{searchQuery.trim()}&rdquo;
              </div>
            )}

            {/* Circular Orbiting Device Nodes */}
            {radialNodes.map(({ peer, x, y, delayMs }) => {
              const trusted = isPeerTrusted(peer.id);
              const activity = peerActivities[peer.id];
              const isConnecting = activity?.phase === "connecting";
              const isActive = activity?.phase === "active";
              const pct = peerProgressMap.get(peer.id);
              const isSelected = activeSelectedSet.has(peer.id);
              const dashOffset =
                pct !== undefined
                  ? RING_CIRCUMFERENCE * (1 - pct / 100)
                  : RING_CIRCUMFERENCE;

              return (
                <div
                  key={peer.id}
                  style={{ left: `${x}%`, top: `${y}%` }}
                  className="absolute -translate-x-1/2 -translate-y-1/2 z-20"
                >
                  <div
                    style={{ animationDelay: `${delayMs}ms` }}
                    className="animate-node-float relative flex flex-col items-center"
                  >
                    <button
                      type="button"
                      onClick={() => handleTapDevice(peer)}
                      onMouseEnter={() => setHoveredPeerId(peer.id)}
                      onMouseLeave={() =>
                        setHoveredPeerId((prev) =>
                          prev === peer.id ? null : prev
                        )
                      }
                      onFocus={() => setHoveredPeerId(peer.id)}
                      onBlur={() =>
                        setHoveredPeerId((prev) =>
                          prev === peer.id ? null : prev
                        )
                      }
                      aria-label={`${
                        multiSelectMode
                          ? isSelected
                            ? "Deselect"
                            : "Select"
                          : hasPayload
                          ? "Send to"
                          : "Target"
                      } ${peer.nickname}${
                        peer.deviceLabel ? ` (${peer.deviceLabel})` : ""
                      }`}
                      className="group relative flex flex-col items-center focus:outline-none"
                    >
                      <div
                        className={`relative h-14 w-14 sm:h-16 sm:w-16 rounded-full flex items-center justify-center border-2 shadow-md transition-all duration-200 group-hover:scale-110 group-focus-visible:ring-4 group-focus-visible:ring-blue-500/40 ${
                          isSelected
                            ? "border-blue-700 dark:border-blue-400 bg-blue-800 dark:bg-blue-600 text-white scale-105"
                            : isActive
                            ? "border-emerald-600 dark:border-emerald-400 bg-white dark:bg-gray-900 text-emerald-700 dark:text-emerald-300 scale-105"
                            : isConnecting
                            ? "border-blue-700 dark:border-blue-400 bg-blue-800 dark:bg-blue-600 text-white scale-105"
                            : hasPayload
                            ? "border-blue-500 dark:border-blue-500 bg-white dark:bg-gray-900 text-blue-900 dark:text-blue-200 group-hover:bg-blue-800 group-hover:text-white dark:group-hover:bg-blue-600"
                            : "border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-gray-800 dark:text-gray-200 group-hover:border-blue-500"
                        }`}
                      >
                        {/* Live Circular Progress Arc for active transfers */}
                        {isActive && pct !== undefined && (
                          <svg
                            viewBox="0 0 64 64"
                            aria-hidden="true"
                            className="pointer-events-none absolute -inset-1 w-[calc(100%+8px)] h-[calc(100%+8px)] -rotate-90"
                          >
                            <circle
                              cx="32"
                              cy="32"
                              r={RING_RADIUS}
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="3.5"
                              strokeDasharray={RING_CIRCUMFERENCE}
                              strokeDashoffset={dashOffset}
                              strokeLinecap="round"
                              className="text-emerald-600 dark:text-emerald-400 transition-[stroke-dashoffset] duration-150"
                            />
                          </svg>
                        )}

                        {isConnecting ? (
                          <Loader2 className="w-5 h-5 animate-spin" />
                        ) : (
                          <DeviceKindIcon
                            deviceLabel={peer.deviceLabel}
                            className="w-5 h-5 sm:w-6 sm:h-6"
                          />
                        )}

                        {!activity && (
                          <span
                            className={`absolute -top-0.5 -right-0.5 h-3 w-3 rounded-full ring-2 ring-white dark:ring-gray-900 ${
                              isSelected ? "bg-blue-500" : "bg-green-500"
                            }`}
                            aria-hidden="true"
                          />
                        )}

                        {trusted && !isSelected && (
                          <span
                            title="Trusted device"
                            className="absolute -bottom-0.5 -left-0.5 h-5 w-5 rounded-full bg-green-700 text-white flex items-center justify-center ring-2 ring-white dark:ring-gray-900"
                          >
                            <ShieldCheck className="w-3 h-3" />
                          </span>
                        )}

                        {isSelected && (
                          <span className="absolute -bottom-0.5 -right-0.5 h-5 w-5 rounded-full bg-blue-700 text-white flex items-center justify-center ring-2 ring-white dark:ring-gray-900">
                            <Check className="w-3 h-3" />
                          </span>
                        )}

                        {activity && (
                          <span
                            className={`absolute -bottom-2 px-1.5 py-0.5 rounded-full text-white text-[9px] font-medium shadow tabular-nums ${
                              isActive
                                ? "bg-emerald-700 dark:bg-emerald-600"
                                : "bg-blue-800 dark:bg-blue-600"
                            }`}
                          >
                            {isConnecting
                              ? "Waiting..."
                              : pct !== undefined
                              ? `${pct}%`
                              : "Sending"}
                          </span>
                        )}

                        {!activity && !multiSelectMode && hasPayload && (
                          <span className="opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity absolute -bottom-1.5 px-1.5 py-0.5 rounded-full bg-blue-800 dark:bg-blue-600 text-white text-[9px] font-medium shadow">
                            Send
                          </span>
                        )}
                      </div>

                      <span className="mt-2 px-2 py-0.5 rounded-full bg-white/95 dark:bg-gray-900/95 border border-gray-300/80 dark:border-gray-700 text-[11px] font-medium text-gray-900 dark:text-gray-100 max-w-[116px] sm:max-w-[140px] truncate shadow-sm">
                        {peer.nickname}
                      </span>
                      {peer.deviceLabel && (
                        <span className="text-[10px] text-gray-600 dark:text-gray-400 max-w-[110px] truncate">
                          {peer.deviceLabel}
                        </span>
                      )}
                    </button>

                    {/* Sibling Cancel/Stop control when this peer has an active transfer */}
                    {activity && (
                      <button
                        type="button"
                        onClick={() => cancelPeerTransfer(peer.id)}
                        aria-label={`Cancel transfer with ${peer.nickname}`}
                        title="Cancel transfer"
                        className="absolute -top-1 -right-1 z-30 h-5 w-5 rounded-full bg-gray-900 hover:bg-red-700 dark:bg-gray-800 dark:hover:bg-red-600 text-white flex items-center justify-center ring-2 ring-white dark:ring-gray-900 shadow transition"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {filteredPeers.length > 12 && (
            <div className="mt-2 flex items-center justify-between text-xs text-gray-600 dark:text-gray-400 px-1">
              <span>
                Showing 12 of {filteredPeers.length} online devices on radar.
              </span>
              <button
                type="button"
                onClick={() => setViewMode("list")}
                className="text-blue-800 dark:text-blue-400 hover:underline font-medium"
              >
                Show all in Grid view
              </button>
            </div>
          )}
        </div>
      ) : (
        /* Accessible Grid View */
        <div className="mt-3">
          {nearbyPeers.length === 0 ? (
            <div className="rounded-lg border border-dashed border-gray-300 dark:border-gray-700 bg-white/60 dark:bg-gray-900/40 py-8 px-4 text-center">
              <p className="text-sm text-gray-700 dark:text-gray-300 font-light">
                Waiting for other devices to come online...
              </p>
              <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                Open FilesFi on another device and it will appear here
                automatically.
              </p>
            </div>
          ) : filteredPeers.length === 0 ? (
            <p className="py-6 text-center text-xs text-gray-500 dark:text-gray-400">
              No online devices match &ldquo;{searchQuery.trim()}&rdquo;
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {filteredPeers.map((peer) => {
                const trusted = isPeerTrusted(peer.id);
                const activity = peerActivities[peer.id];
                const isConnecting = activity?.phase === "connecting";
                const isActive = activity?.phase === "active";
                const pct = peerProgressMap.get(peer.id);
                const isSelected = activeSelectedSet.has(peer.id);

                return (
                  <div
                    key={peer.id}
                    className={`animate-fade-slide-up relative flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 transition ${
                      isSelected
                        ? "border-blue-700 dark:border-blue-400 bg-blue-50/90 dark:bg-blue-950/60 shadow-sm"
                        : activity
                        ? "border-emerald-500/80 dark:border-emerald-500/60 bg-white dark:bg-gray-900 shadow-sm"
                        : hasPayload
                        ? "border-blue-300 dark:border-blue-800 bg-white dark:bg-gray-900 hover:border-blue-600 dark:hover:border-blue-500 hover:bg-blue-50/70 dark:hover:bg-blue-950/40 shadow-sm"
                        : "border-gray-300 dark:border-gray-700 bg-white/85 dark:bg-gray-900/75 hover:bg-white dark:hover:bg-gray-900"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => handleTapDevice(peer)}
                      className="flex items-center gap-2.5 min-w-0 flex-1 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded-lg"
                    >
                      <div className="relative h-10 w-10 rounded-full border border-gray-300 dark:border-gray-700 bg-gray-100 dark:bg-gray-800 flex items-center justify-center text-gray-800 dark:text-gray-200 flex-shrink-0">
                        {isConnecting ? (
                          <Loader2 className="w-4 h-4 animate-spin text-blue-700 dark:text-blue-400" />
                        ) : (
                          <DeviceKindIcon
                            deviceLabel={peer.deviceLabel}
                            className="w-4 h-4"
                          />
                        )}
                        <span
                          className={`absolute -top-0.5 -right-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-white dark:ring-gray-900 ${
                            isActive ? "bg-emerald-500 animate-pulse" : "bg-green-500"
                          }`}
                        />
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="font-medium text-sm text-gray-900 dark:text-gray-100 truncate">
                            {peer.nickname}
                          </span>
                          {trusted && (
                            <ShieldCheck
                              aria-label="Trusted device"
                              className="w-3.5 h-3.5 text-green-700 dark:text-green-400 flex-shrink-0"
                            />
                          )}
                        </div>
                        <p className="mt-0.5 text-[11px] text-gray-600 dark:text-gray-400 truncate">
                          {peer.deviceLabel || "Browser"}
                          {peer.sameNetwork ? " · Same network" : ""}
                        </p>
                      </div>
                    </button>

                    <div className="flex items-center gap-1.5 flex-shrink-0">
                      {activity ? (
                        <>
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium tabular-nums ${
                              isActive
                                ? "bg-emerald-700 text-white dark:bg-emerald-600"
                                : "bg-blue-800 text-white dark:bg-blue-600"
                            }`}
                          >
                            {isConnecting
                              ? "Waiting..."
                              : pct !== undefined
                              ? `${pct}%`
                              : "Sending"}
                          </span>
                          <button
                            type="button"
                            onClick={() => cancelPeerTransfer(peer.id)}
                            aria-label={`Cancel transfer with ${peer.nickname}`}
                            title="Cancel"
                            className="p-1 rounded-full text-gray-500 hover:text-red-600 dark:text-gray-400 dark:hover:text-red-400 transition"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </>
                      ) : multiSelectMode ? (
                        <button
                          type="button"
                          onClick={() => togglePeerSelected(peer.id)}
                          aria-label={
                            isSelected
                              ? `Deselect ${peer.nickname}`
                              : `Select ${peer.nickname}`
                          }
                          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-light transition ${
                            isSelected
                              ? "bg-blue-800 dark:bg-blue-600 text-white"
                              : "border border-gray-300 dark:border-gray-700 text-gray-600 dark:text-gray-300"
                          }`}
                        >
                          {isSelected ? "Selected" : "Select"}
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleTapDevice(peer)}
                          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-light transition ${
                            hasPayload
                              ? "bg-blue-800 hover:bg-blue-900 dark:bg-blue-600 dark:hover:bg-blue-700 text-white"
                              : "border border-gray-300 dark:border-gray-700 text-gray-500 dark:text-gray-400"
                          }`}
                        >
                          {hasPayload ? (
                            <>
                              <Send className="w-3 h-3" />
                              <span>Send</span>
                            </>
                          ) : (
                            <span>Ready</span>
                          )}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default ConnectScreen;
