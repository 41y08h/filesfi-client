import React, {
  DragEvent,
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
  MessageSquare,
  Monitor,
  Pencil,
  Radio,
  RotateCcw,
  Search,
  Send,
  ShieldCheck,
  Smartphone,
  Square,
  Tablet,
  Waypoints,
  X,
} from "lucide-react";
import { NearbyPeer } from "../interfaces/call";
import { useWebRTC } from "../providers/WebRTCProvider";
import { useWebSocket } from "../providers/WebSocketProvider";
import { requestNotificationPermission } from "../utils/alerts";
import {
  extractFilesFromDataTransfer,
  INTERNAL_FILE_MIME,
} from "../utils/fileUtils";
import ConnectingScreen from "./ConnectingScreen";
import HistoryModal from "./HistoryModal";

interface Props {
  hasStagedFiles: boolean;
  onSendFilesToPeers: (peerIds: number[]) => void;
  onMessagePeers: (peers: NearbyPeer[]) => void;
}

interface PositionedNode {
  peer: NearbyPeer;
  x: number;
  y: number;
  curvePath: string;
  driftVariant: "a" | "b";
  delayMs: number;
}

interface MeshEdge {
  key: string;
  path: string;
}

function hashUnit(seed: number): number {
  const s = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return s - Math.floor(s);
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

function buildCurvedPath(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  bowAmount: number
): string {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  const cx = (x1 + x2) / 2 + nx * bowAmount;
  const cy = (y1 + y2) / 2 + ny * bowAmount;
  return `M ${x1.toFixed(2)},${y1.toFixed(2)} Q ${cx.toFixed(2)},${cy.toFixed(2)} ${x2.toFixed(2)},${y2.toFixed(2)}`;
}

/**
 * Places up to 12 discovered devices into an organic, non-uniform constellation
 * with curved Bezier threads so devices drift naturally rather than sitting on a rigid wheel.
 */
function layoutConstellation(peers: NearbyPeer[]): {
  nodes: PositionedNode[];
  meshEdges: MeshEdge[];
} {
  const visible = peers.slice(0, 12);
  const count = visible.length;
  if (count === 0) return { nodes: [], meshEdges: [] };

  const nodes: PositionedNode[] = visible.map((peer, idx) => {
    const hA = hashUnit(peer.id * 17 + idx + 1);
    const hB = hashUnit(peer.id * 31 + idx + 3);

    let angle: number;
    let rx: number;
    let ry: number;

    if (count === 1) {
      angle = -Math.PI / 5 + (hA - 0.5) * 0.45;
      rx = 26 + hB * 7;
      ry = 22 + hA * 6;
    } else if (count === 2) {
      angle = (idx === 0 ? -Math.PI * 0.2 : Math.PI * 0.78) + (hA - 0.5) * 0.35;
      rx = 28 + idx * 5 + hB * 4;
      ry = 24 + (1 - idx) * 4 + hA * 4;
    } else {
      const sector = (2 * Math.PI) / count;
      const jitter = (hA - 0.5) * sector * 0.48;
      angle = -Math.PI / 4 + idx * sector + jitter;

      const tier = count > 6 && idx % 2 === 1 ? 0.68 : 1;
      rx = (28 + hB * 11) * tier;
      ry = (26 + hA * 10) * tier;
    }

    const x = Math.max(12, Math.min(88, 50 + Math.cos(angle) * rx));
    const y = Math.max(14, Math.min(84, 50 + Math.sin(angle) * ry));
    const bow = (idx % 2 === 0 ? 1 : -1) * (4.5 + hB * 5.5);

    return {
      peer,
      x,
      y,
      curvePath: buildCurvedPath(50, 50, x, y, bow),
      driftVariant: idx % 2 === 0 ? "a" : "b",
      delayMs: Math.round(hA * 1800),
    };
  });

  // Add subtle cross-mesh threads between nearby peers for an interconnected constellation feel
  const meshEdges: MeshEdge[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < nodes.length; i++) {
    const a = nodes[i];
    const ranked = nodes
      .map((b, j) => ({
        j,
        dist: i === j ? Infinity : Math.hypot(a.x - b.x, a.y - b.y),
      }))
      .sort((p, q) => p.dist - q.dist);

    const neighbors = ranked.slice(0, nodes.length > 3 ? 2 : 1);
    for (const { j, dist } of neighbors) {
      if (!Number.isFinite(dist) || dist > 62) continue;
      const lo = Math.min(i, j);
      const hi = Math.max(i, j);
      const key = `${nodes[lo].peer.id}-${nodes[hi].peer.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const b = nodes[j];
      const bow = (lo % 2 === 0 ? 1 : -1) * 4;
      meshEdges.push({
        key,
        path: buildCurvedPath(a.x, a.y, b.x, b.y, bow),
      });
    }
  }

  return { nodes, meshEdges };
}

const RING_RADIUS = 28;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

const ConnectScreen: FC<Props> = ({
  hasStagedFiles,
  onSendFilesToPeers,
  onMessagePeers,
}) => {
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
    sendTimelineFileToPeer,
    sendToPeers,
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
  const [dragOverPeerId, setDragOverPeerId] = useState<number | null>(null);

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

  const { nodes: radialNodes, meshEdges } = useMemo(
    () => layoutConstellation(filteredPeers),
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
    () =>
      Object.values(peerActivities).filter(
        (a) => a.phase === "connecting" || a.phase === "active"
      ).length,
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
      if (hasStagedFiles) {
        onSendFilesToPeers([peer.id]);
        return;
      }
      onMessagePeers([peer]);
    },
    [hasStagedFiles, multiSelectMode, onMessagePeers, onSendFilesToPeers, togglePeerSelected]
  );

  const handleActionForSelected = useCallback(() => {
    if (activeSelectedIds.length === 0) {
      toast("Select at least one device first");
      return;
    }
    if (hasStagedFiles) {
      onSendFilesToPeers(activeSelectedIds);
    } else {
      const selectedPeers = nearbyPeers.filter((p) =>
        activeSelectedSet.has(p.id)
      );
      if (selectedPeers.length > 0) {
        onMessagePeers(selectedPeers);
      }
    }
    setSelectedPeerIds(new Set());
    setMultiSelectMode(false);
  }, [
    activeSelectedIds,
    activeSelectedSet,
    hasStagedFiles,
    nearbyPeers,
    onMessagePeers,
    onSendFilesToPeers,
  ]);

  const handleActionForAllOnline = useCallback(() => {
    if (nearbyPeers.length === 0) return;
    if (hasStagedFiles) {
      onSendFilesToPeers(nearbyPeers.map((p) => p.id));
    } else {
      onMessagePeers(nearbyPeers);
    }
    setSelectedPeerIds(new Set());
    setMultiSelectMode(false);
  }, [hasStagedFiles, nearbyPeers, onMessagePeers, onSendFilesToPeers]);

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

  const handlePeerDragOver = useCallback(
    (peerId: number, e: DragEvent<HTMLElement>) => {
      const types = e.dataTransfer?.types;
      if (
        !types ||
        (!types.includes(INTERNAL_FILE_MIME) && !types.includes("Files"))
      ) {
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = "copy";
      setDragOverPeerId((prev) => (prev === peerId ? prev : peerId));
    },
    []
  );

  const handlePeerDragLeave = useCallback(
    (peerId: number, e: DragEvent<HTMLElement>) => {
      if (
        e.relatedTarget &&
        e.currentTarget.contains(e.relatedTarget as Node)
      ) {
        return;
      }
      setDragOverPeerId((prev) => (prev === peerId ? null : prev));
    },
    []
  );

  const handlePeerDrop = useCallback(
    async (peerId: number, e: DragEvent<HTMLElement>) => {
      setDragOverPeerId((prev) => (prev === peerId ? null : prev));
      const internalFileId = e.dataTransfer?.getData(INTERNAL_FILE_MIME);
      if (internalFileId) {
        e.preventDefault();
        e.stopPropagation();
        await sendTimelineFileToPeer(internalFileId, peerId);
        return;
      }
      if (e.dataTransfer?.types?.includes("Files")) {
        e.preventDefault();
        e.stopPropagation();
        const entries = await extractFilesFromDataTransfer(e.dataTransfer);
        if (entries.length > 0) {
          sendToPeers([peerId], { entries });
        }
      }
    },
    [sendTimelineFileToPeer, sendToPeers]
  );

  if (!isSocketConnected) {
    return (
      <div className="relative z-20 flex-1 flex items-center justify-center rounded-xl bg-white/70 dark:bg-gray-900/70 backdrop-blur-md border border-white/65 dark:border-white/10 shadow-[0_8px_24px_rgba(0,0,0,0.08)] p-6">
        <ConnectingScreen compact />
      </div>
    );
  }

  return (
    <div className="animate-fade-slide-up flex-1 flex flex-col">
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

      {/* Floating Glass Identity & Controls Bar */}
      <div className="relative z-20 flex flex-wrap items-center justify-between gap-2 rounded-xl px-3.5 py-2.5 bg-white/70 dark:bg-gray-900/70 backdrop-blur-md border border-white/65 dark:border-white/10 shadow-[0_6px_24px_rgba(0,0,0,0.07)]">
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
          <div className="flex items-center gap-1.5 min-w-0">
            <span
              className="h-2 w-2 rounded-full bg-green-600 dark:bg-green-400 flex-shrink-0"
              aria-hidden="true"
            />
            <span className="font-semibold text-sm sm:text-base text-gray-900 dark:text-gray-100 truncate">
              {myNickname}
            </span>
            <button
              type="button"
              onClick={openNameEditor}
              title="Rename your device"
              aria-label="Rename device"
              className="pressable inline-flex items-center justify-center rounded-md p-1 text-gray-500 hover:text-gray-900 hover:bg-gray-200/70 dark:text-gray-400 dark:hover:text-gray-100 dark:hover:bg-gray-700/60 flex-shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
            >
              <Pencil className="w-3.5 h-3.5" />
            </button>
            <span className="text-xs text-gray-500 dark:text-gray-400 tabular-nums whitespace-nowrap">
              · {nearbyPeers.length} online
            </span>
            {activeSessionCount > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full bg-blue-100 dark:bg-blue-950/70 text-blue-900 dark:text-blue-300 px-2 py-0.5 text-[11px] font-medium tabular-nums whitespace-nowrap">
                <span className="h-1.5 w-1.5 rounded-full bg-blue-600 dark:bg-blue-400 animate-pulse" />
                {activeSessionCount} active
              </span>
            )}
          </div>
        )}

        <div className="flex items-center gap-1.5 flex-shrink-0 flex-wrap">
          {multiSelectMode ? (
            <>
              <button
                type="button"
                onClick={handleActionForSelected}
                disabled={activeSelectedIds.length === 0}
                className="pressable inline-flex items-center gap-1 rounded-md bg-blue-800 hover:bg-blue-900 dark:bg-blue-600 dark:hover:bg-blue-700 disabled:opacity-45 text-white px-2.5 py-1 text-xs font-medium"
              >
                {hasStagedFiles ? (
                  <Send className="w-3 h-3" />
                ) : (
                  <MessageSquare className="w-3 h-3" />
                )}
                {hasStagedFiles ? "Send" : "Msg"}{" "}
                {activeSelectedIds.length || "selected"}
              </button>
              <button
                type="button"
                onClick={handleActionForAllOnline}
                className="pressable inline-flex items-center gap-1 rounded-md border border-blue-400 dark:border-blue-700 bg-white dark:bg-gray-900 hover:bg-blue-50 dark:hover:bg-blue-950/60 text-blue-800 dark:text-blue-300 px-2 py-1 text-xs font-medium"
              >
                All ({nearbyPeers.length})
              </button>
            </>
          ) : (
            hasStagedFiles &&
            nearbyPeers.length > 1 && (
              <button
                type="button"
                onClick={handleActionForAllOnline}
                className="pressable inline-flex items-center gap-1 rounded-md bg-blue-800 hover:bg-blue-900 dark:bg-blue-600 dark:hover:bg-blue-700 text-white px-2.5 py-1 text-xs font-medium shadow-sm"
              >
                <Send className="w-3 h-3" />
                <span>Send all ({nearbyPeers.length})</span>
              </button>
            )
          )}

          {nearbyPeers.length > 1 && (
            <button
              type="button"
              onClick={() => {
                setMultiSelectMode((prev) => !prev);
                setSelectedPeerIds(new Set());
              }}
              aria-pressed={multiSelectMode}
              title="Select multiple devices"
              aria-label="Select multiple devices"
              className={`pressable inline-flex items-center justify-center rounded-md border p-1.5 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${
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
            </button>
          )}

          {sessionHistory.length > 0 && (
            <button
              type="button"
              onClick={() => setIsHistoryOpen(true)}
              title="Transfer history"
              aria-label={`History (${sessionHistory.length})`}
              className="pressable inline-flex items-center gap-1 rounded-md border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 hover:bg-gray-50 dark:hover:bg-gray-700 px-2 py-1 text-xs text-blue-800 dark:text-blue-400 font-medium whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
            >
              <History className="w-3.5 h-3.5" />
              <span className="tabular-nums">{sessionHistory.length}</span>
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
                : "Switch to constellation view"
            }
            aria-label={
              viewMode === "network"
                ? "Switch to grid view"
                : "Switch to constellation view"
            }
            className="pressable inline-flex items-center gap-1 rounded-md border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 hover:bg-gray-50 dark:hover:bg-gray-700 p-1.5 text-gray-700 dark:text-gray-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
          >
            {viewMode === "network" ? (
              <LayoutGrid className="w-3.5 h-3.5" />
            ) : (
              <Waypoints className="w-3.5 h-3.5" />
            )}
          </button>

          <button
            type="button"
            onClick={handleToggleAlerts}
            title={soundEnabled ? "Mute alerts" : "Enable sound & alerts"}
            aria-label={soundEnabled ? "Mute alerts" : "Enable sound & alerts"}
            className="pressable rounded-md border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 hover:bg-gray-50 dark:hover:bg-gray-700 p-1.5 text-gray-800 dark:text-gray-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
          >
            {soundEnabled ? (
              <Bell className="w-3.5 h-3.5" />
            ) : (
              <BellOff className="w-3.5 h-3.5 text-gray-500 dark:text-gray-400" />
            )}
          </button>
        </div>
      </div>

      {nearbyPeers.length >= 6 && (
        <div className="relative z-20 mt-2.5 flex items-center gap-2 bg-white/70 dark:bg-gray-900/70 backdrop-blur-sm border border-white/65 dark:border-white/10 rounded-xl px-3 py-1.5 shadow-sm">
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

      {/* Full-Page Organic Constellation Mesh Visual */}
      {viewMode === "network" ? (
        <div key="network-view" className="animate-fade-slide-up relative z-0 mt-3 flex-1 flex flex-col overflow-visible">
          <div className="relative w-full flex-1 min-h-[340px] sm:min-h-[420px] lg:min-h-[calc(100vh-10.5rem)] overflow-visible">
            {/* Static Pure-CSS Radial Ambient Glows (zero blur filter GPU cost) */}
            <div
              aria-hidden="true"
              style={{
                background:
                  "radial-gradient(circle, rgba(37, 99, 235, 0.14) 0%, rgba(37, 99, 235, 0) 70%)",
              }}
              className="pointer-events-none absolute left-[42%] top-[44%] -translate-x-1/2 -translate-y-1/2 w-[480px] h-[480px] sm:w-[720px] sm:h-[720px] rounded-full"
            />
            <div
              aria-hidden="true"
              style={{
                background:
                  "radial-gradient(circle, rgba(16, 185, 129, 0.1) 0%, rgba(99, 102, 241, 0) 70%)",
              }}
              className="pointer-events-none absolute left-[62%] top-[58%] -translate-x-1/2 -translate-y-1/2 w-[400px] h-[400px] sm:w-[600px] sm:h-[600px] rounded-full"
            />

            {/* Curved Bezier Constellation Threads + Peer Mesh */}
            {radialNodes.length > 0 && (
              <svg
                viewBox="0 0 100 100"
                preserveAspectRatio="none"
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 w-full h-full overflow-visible"
              >
                {/* Faint peer-to-peer mesh filaments */}
                {meshEdges.map((edge) => (
                  <path
                    key={edge.key}
                    d={edge.path}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="0.24"
                    strokeDasharray="1.2 2"
                    className={`transition-opacity duration-300 text-gray-500/35 dark:text-gray-400/25 ${
                      hoveredPeerId !== null ? "opacity-25" : "opacity-80"
                    }`}
                  />
                ))}

                {/* Interactive Curved Energy Threads from You to each device */}
                {radialNodes.map(({ peer, curvePath }) => {
                  const activity = peerActivities[peer.id];
                  const isConnecting = activity?.phase === "connecting";
                  const isActive = activity?.phase === "active";
                  const isBusy = isConnecting || isActive;
                  const isStandby = activity?.phase === "standby";
                  const isSelected = activeSelectedSet.has(peer.id);
                  const isHovered = hoveredPeerId === peer.id;
                  const isDimmed =
                    hoveredPeerId !== null && !isHovered && !isBusy && !isSelected;
                  const isEmphasized =
                    isBusy || isSelected || isHovered || hasStagedFiles;

                  return (
                    <g
                      key={peer.id}
                      className={`transition-opacity duration-300 ${
                        isDimmed ? "opacity-30" : "opacity-100"
                      }`}
                    >
                      {(isBusy || isHovered || isSelected) && (
                        <path
                          d={curvePath}
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.1"
                          strokeLinecap="round"
                          className={
                            isActive
                              ? "text-emerald-500/20 dark:text-emerald-400/20"
                              : "text-blue-600/20 dark:text-blue-400/20"
                          }
                        />
                      )}
                      <path
                        d={curvePath}
                        fill="none"
                        stroke="currentColor"
                        strokeLinecap="round"
                        strokeWidth={
                          isBusy
                            ? "0.85"
                            : isHovered || isSelected
                            ? "0.75"
                            : "0.42"
                        }
                        strokeDasharray={
                          isStandby || isHovered || isSelected
                            ? undefined
                            : isEmphasized
                            ? "2.2 1.8"
                            : "1.4 2.2"
                        }
                        className={`transition-all duration-300 ${
                          isActive
                            ? "text-emerald-600 dark:text-emerald-400 animate-dash-flow"
                            : isConnecting
                            ? "text-blue-700 dark:text-blue-400 animate-dash-flow"
                            : isSelected || isHovered
                            ? "text-blue-600 dark:text-blue-400"
                            : isStandby
                            ? "text-emerald-500/50 dark:text-emerald-400/40"
                            : hasStagedFiles
                            ? "text-blue-600/45 dark:text-blue-400/40 animate-dash-flow"
                            : "text-gray-500/55 dark:text-gray-500/55"
                        }`}
                      />
                      {isActive && (
                        <>
                          <circle
                            r="1.25"
                            fill="currentColor"
                            className="text-emerald-500 dark:text-emerald-300"
                          >
                            <animateMotion
                              dur="1s"
                              repeatCount="indefinite"
                              path={curvePath}
                            />
                          </circle>
                          <circle
                            r="0.85"
                            fill="currentColor"
                            className="text-blue-500 dark:text-emerald-200"
                          >
                            <animateMotion
                              dur="1s"
                              begin="0.45s"
                              repeatCount="indefinite"
                              path={curvePath}
                            />
                          </circle>
                        </>
                      )}
                    </g>
                  );
                })}
              </svg>
            )}

            {/* Center Anchor Orb (This Device) */}
            <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-10 flex flex-col items-center pointer-events-none">
              <div className="animate-drift-a flex flex-col items-center">
                <div className="animate-hub-glow relative h-14 w-14 sm:h-16 sm:w-16 rounded-full bg-gray-900/95 dark:bg-gray-950/95 text-white border-2 border-blue-500/80 dark:border-blue-400/75 flex items-center justify-center">
                  <Radio className="w-5 h-5 sm:w-6 sm:h-6 text-blue-300" />
                  <span className="absolute top-0 right-0 h-3 w-3 rounded-full bg-green-500 ring-2 ring-white dark:ring-gray-900">
                    {activeSessionCount > 0 && (
                      <span className="animate-ping-soft absolute inset-0 rounded-full bg-green-400" />
                    )}
                  </span>
                </div>
                <span className="mt-1.5 px-2.5 py-0.5 rounded-full bg-gray-900/90 dark:bg-gray-950/95 border border-white/15 text-white text-[11px] font-medium max-w-[130px] truncate shadow-sm">
                  {myNickname}
                </span>
              </div>
            </div>

            {nearbyPeers.length === 0 ? (
              <div className="animate-fade-slide-up pointer-events-none absolute inset-x-4 bottom-2 text-center">
                <span className="inline-block rounded-full bg-white/75 dark:bg-gray-900/75 border border-white/60 dark:border-white/10 px-3 py-1 text-xs text-gray-700 dark:text-gray-300 shadow-sm">
                  Open FilesFi on another device to connect
                </span>
              </div>
            ) : filteredPeers.length === 0 ? (
              <div className="animate-fade-slide-up pointer-events-none absolute inset-x-4 bottom-2 text-center">
                <span className="inline-block rounded-full bg-white/75 dark:bg-gray-900/75 border border-white/60 dark:border-white/10 px-3 py-1 text-xs text-gray-600 dark:text-gray-300">
                  No online devices match &ldquo;{searchQuery.trim()}&rdquo;
                </span>
              </div>
            ) : multiSelectMode ? (
              <div className="pointer-events-none absolute inset-x-4 bottom-1.5 text-center">
                <span className="inline-block rounded-full bg-white/75 dark:bg-gray-900/75 border border-white/60 dark:border-white/10 px-3 py-0.5 text-[11px] text-gray-700 dark:text-gray-300">
                  Tap devices to select, then send
                </span>
              </div>
            ) : null}

            {/* Floating Constellation Device Nodes */}
            {radialNodes.map(({ peer, x, y, driftVariant, delayMs }, idx) => {
              const trusted = isPeerTrusted(peer.id);
              const activity = peerActivities[peer.id];
              const isConnecting = activity?.phase === "connecting";
              const isActive = activity?.phase === "active";
              const isBusyTransfer = isConnecting || isActive;
              const isStandby = activity?.phase === "standby";
              const pct = peerProgressMap.get(peer.id);
              const isSelected = activeSelectedSet.has(peer.id);
              const isDropTarget = dragOverPeerId === peer.id;
              const dashOffset =
                pct !== undefined
                  ? RING_CIRCUMFERENCE * (1 - pct / 100)
                  : RING_CIRCUMFERENCE;

              return (
                <div
                  key={peer.id}
                  style={{ left: `${x}%`, top: `${y}%` }}
                  className="absolute -translate-x-1/2 -translate-y-1/2 z-20 transition-[left,top] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]"
                >
                  <div
                    style={{ animationDelay: `${Math.min(idx * 45, 320)}ms` }}
                    className="animate-scale-pop"
                  >
                    <div
                      style={{ animationDelay: `${delayMs}ms` }}
                      className={`${
                        driftVariant === "a" ? "animate-drift-a" : "animate-drift-b"
                      } relative flex flex-col items-center`}
                    >
                      <button
                        type="button"
                        onClick={() => handleTapDevice(peer)}
                        onDragOver={(e) => handlePeerDragOver(peer.id, e)}
                        onDragLeave={(e) => handlePeerDragLeave(peer.id, e)}
                        onDrop={(e) => void handlePeerDrop(peer.id, e)}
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
                        title={peer.deviceLabel || undefined}
                        aria-label={`${
                          multiSelectMode
                            ? isSelected
                              ? "Deselect"
                              : "Select"
                            : hasStagedFiles
                            ? "Send files to"
                            : "Message"
                        } ${peer.nickname}${
                          peer.deviceLabel ? ` (${peer.deviceLabel})` : ""
                        }`}
                        className="pressable group relative flex flex-col items-center focus:outline-none"
                      >
                        <div
                          className={`relative h-14 w-14 sm:h-16 sm:w-16 rounded-full flex items-center justify-center border-2 shadow-md transition-all duration-200 group-hover:scale-110 group-hover:shadow-lg group-focus-visible:ring-4 group-focus-visible:ring-blue-500/40 ${
                            isDropTarget
                              ? "border-blue-600 dark:border-blue-400 bg-blue-700 text-white scale-125 ring-4 ring-blue-500/40"
                              : isSelected
                              ? "border-blue-700 dark:border-blue-400 bg-blue-800 dark:bg-blue-600 text-white scale-105"
                              : isActive
                              ? "border-emerald-600 dark:border-emerald-400 bg-white dark:bg-gray-900 text-emerald-700 dark:text-emerald-300 scale-105"
                              : isConnecting
                              ? "border-blue-700 dark:border-blue-400 bg-blue-800 dark:bg-blue-600 text-white scale-105"
                              : hasStagedFiles
                              ? "border-blue-500 dark:border-blue-500 bg-white dark:bg-gray-900 text-blue-900 dark:text-blue-200 group-hover:bg-blue-800 group-hover:text-white dark:group-hover:bg-blue-600"
                              : "border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-gray-800 dark:text-gray-200 group-hover:border-blue-500"
                          }`}
                        >
                          {/* Sonar Halo when connecting or transferring */}
                          {isBusyTransfer && (
                            <span
                              aria-hidden="true"
                              className={`animate-ping-soft pointer-events-none absolute -inset-1 rounded-full border-2 ${
                                isActive
                                  ? "border-emerald-500/60 dark:border-emerald-400/50"
                                  : "border-blue-600/60 dark:border-blue-400/50"
                              }`}
                            />
                          )}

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
                              className="w-5 h-5 sm:w-6 sm:h-6 transition-transform duration-200 group-hover:scale-110"
                            />
                          )}

                          {!isBusyTransfer && (
                            <span
                              title={isStandby ? "Fast direct channel ready" : undefined}
                              className={`absolute -top-0.5 -right-0.5 h-3 w-3 rounded-full ring-2 ring-white dark:ring-gray-900 transition-colors ${
                                isSelected
                                  ? "bg-blue-500"
                                  : isStandby
                                  ? "bg-emerald-500"
                                  : "bg-green-500"
                              }`}
                              aria-hidden="true"
                            />
                          )}

                          {trusted && !isSelected && (
                            <span
                              title="Trusted device"
                              className="animate-scale-pop absolute -bottom-0.5 -left-0.5 h-5 w-5 rounded-full bg-green-700 text-white flex items-center justify-center ring-2 ring-white dark:ring-gray-900"
                            >
                              <ShieldCheck className="w-3 h-3" />
                            </span>
                          )}

                          {isSelected && (
                            <span className="animate-scale-pop absolute -bottom-0.5 -right-0.5 h-5 w-5 rounded-full bg-blue-700 text-white flex items-center justify-center ring-2 ring-white dark:ring-gray-900">
                              <Check className="w-3 h-3" />
                            </span>
                          )}

                          {isBusyTransfer && (
                            <span
                              className={`animate-scale-pop absolute -bottom-2 px-1.5 py-0.5 rounded-full text-white text-[9px] font-medium shadow tabular-nums ${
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

                          {isDropTarget && (
                            <span className="animate-scale-pop absolute -bottom-2 px-1.5 py-0.5 rounded-full bg-blue-800 dark:bg-blue-600 text-white text-[9px] font-medium shadow whitespace-nowrap">
                              Drop to send
                            </span>
                          )}

                          {!isBusyTransfer && !multiSelectMode && !isDropTarget && (
                            <span
                              className={`opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 group-focus-visible:opacity-100 group-focus-visible:translate-y-0 transition-all duration-150 absolute -bottom-1.5 px-1.5 py-0.5 rounded-full text-white text-[9px] font-medium shadow ${
                                hasStagedFiles
                                  ? "bg-blue-800 dark:bg-blue-600"
                                  : "bg-gray-900 dark:bg-gray-700"
                              }`}
                            >
                              {hasStagedFiles ? "Send" : "Note"}
                            </span>
                          )}
                        </div>

                        <span className="mt-2 px-2.5 py-0.5 rounded-full bg-white/90 dark:bg-gray-900/90 border border-white/70 dark:border-white/15 text-[11px] font-medium text-gray-900 dark:text-gray-100 max-w-[116px] sm:max-w-[140px] truncate shadow-sm transition-transform duration-150 group-hover:scale-105">
                          {peer.nickname}
                        </span>
                      </button>

                      {/* Sibling Cancel/Stop control when this peer has an active transfer */}
                      {isBusyTransfer && (
                        <button
                          type="button"
                          onClick={() => cancelPeerTransfer(peer.id)}
                          aria-label={`Cancel transfer with ${peer.nickname}`}
                          title="Cancel transfer"
                          className="animate-scale-pop pressable absolute -top-1 -right-1 z-30 h-5 w-5 rounded-full bg-gray-900 hover:bg-red-700 dark:bg-gray-800 dark:hover:bg-red-600 text-white flex items-center justify-center ring-2 ring-white dark:ring-gray-900 shadow"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {filteredPeers.length > 12 && (
            <div className="mt-2 flex items-center justify-between text-xs text-gray-600 dark:text-gray-400 px-1">
              <span>
                Showing 12 of {filteredPeers.length} online devices.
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
        /* Accessible Glass Grid View */
        <div key="list-view" className="animate-fade-slide-up relative z-20 mt-3">
          {nearbyPeers.length === 0 ? (
            <div className="rounded-xl border border-white/65 dark:border-white/10 bg-white/75 dark:bg-gray-900/75 backdrop-blur-md py-8 px-4 text-center shadow-sm">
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
              {filteredPeers.map((peer, idx) => {
                const trusted = isPeerTrusted(peer.id);
                const activity = peerActivities[peer.id];
                const isConnecting = activity?.phase === "connecting";
                const isActive = activity?.phase === "active";
                const isBusyTransfer = isConnecting || isActive;
                const pct = peerProgressMap.get(peer.id);
                const isSelected = activeSelectedSet.has(peer.id);
                const isDropTarget = dragOverPeerId === peer.id;

                return (
                  <div
                    key={peer.id}
                    onDragOver={(e) => handlePeerDragOver(peer.id, e)}
                    onDragLeave={(e) => handlePeerDragLeave(peer.id, e)}
                    onDrop={(e) => void handlePeerDrop(peer.id, e)}
                    style={{ animationDelay: `${Math.min(idx * 35, 280)}ms` }}
                    className={`animate-fade-slide-up relative flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md ${
                      isDropTarget
                        ? "border-blue-600 dark:border-blue-400 bg-blue-100/95 dark:bg-blue-950/90 ring-2 ring-blue-500/40 scale-[1.01] shadow-md"
                        : isSelected
                        ? "border-blue-600/80 dark:border-blue-400/80 bg-blue-100/85 dark:bg-blue-950/80 shadow-sm"
                        : isBusyTransfer
                        ? "border-emerald-500/80 dark:border-emerald-500/60 bg-white/85 dark:bg-gray-900/80 shadow-sm"
                        : hasStagedFiles
                        ? "border-blue-400/60 dark:border-blue-700/60 bg-white/85 dark:bg-gray-900/80 hover:border-blue-600 dark:hover:border-blue-500 hover:bg-blue-50/90 dark:hover:bg-blue-950/65 shadow-sm"
                        : "border-white/65 dark:border-white/10 bg-white/80 dark:bg-gray-900/75 hover:bg-white/95 dark:hover:bg-gray-900/90 shadow-sm"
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
                      {isBusyTransfer ? (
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
                            hasStagedFiles
                              ? "bg-blue-800 hover:bg-blue-900 dark:bg-blue-600 dark:hover:bg-blue-700 text-white"
                              : "border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 hover:border-blue-500 text-gray-700 dark:text-gray-200"
                          }`}
                        >
                          {hasStagedFiles ? (
                            <>
                              <Send className="w-3 h-3" />
                              <span>Send</span>
                            </>
                          ) : (
                            <>
                              <MessageSquare className="w-3 h-3" />
                              <span>Message</span>
                            </>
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
