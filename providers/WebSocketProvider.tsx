import React, {
  createContext,
  FC,
  ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { NearbyPeer } from "../interfaces/call";
import useEventSubscription from "../hooks/useEventSubscription";
import socket, { API_HOST, isApiHostConfigured } from "../RTCs/socket";
import { getDeviceLabel } from "../utils/fileUtils";

export type SocketStatus =
  | "unconfigured"
  | "connecting"
  | "connected"
  | "error";

interface WebSocketContextValue {
  id: number | null;
  isSocketConnected: boolean;
  socketStatus: SocketStatus;
  errorMessage: string | null;
  nearbyPeers: NearbyPeer[];
  announceDevice: (nickname: string) => void;
  retryConnection: () => void;
}

const NEARBY_CHANNEL_NAME = "filesfi-nearby";
const TAB_PEER_TTL_MS = 10_000;

interface BroadcastPayload {
  type: "presence" | "ping" | "leave";
  peer?: {
    id: number;
    nickname?: string;
    deviceLabel?: string;
  };
  id?: number;
}

const WebSocketContext = createContext<WebSocketContextValue | undefined>(
  undefined
);

export function useWebSocket(): WebSocketContextValue {
  const ctx = useContext(WebSocketContext);
  if (!ctx) throw new Error("Expected the WebSocketContext to be initialized");
  return ctx;
}

export const WebSocketProvider: FC<{ children: ReactNode }> = ({
  children,
}) => {
  const [id, setId] = useState<number | null>(null);
  const [isSocketConnected, setIsSocketConnected] = useState(false);
  const [socketStatus, setSocketStatus] = useState<SocketStatus>(
    isApiHostConfigured ? "connecting" : "unconfigured"
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(
    isApiHostConfigured
      ? null
      : "NEXT_PUBLIC_API_HOST is not configured. Set it in .env.local to connect to the signaling server."
  );
  const [networkPeers, setNetworkPeers] = useState<NearbyPeer[]>([]);
  const [tabPeers, setTabPeers] = useState<NearbyPeer[]>([]);

  const nicknameRef = useRef("");
  const idRef = useRef<number | null>(null);
  const lastAssignedIdRef = useRef<number | null>(null);
  const channelRef = useRef<BroadcastChannel | null>(null);
  const tabSeenRef = useRef<Map<number, NearbyPeer & { seenAt: number }>>(
    new Map()
  );

  const emitServerAnnounce = useCallback((nickname: string) => {
    if (!socket.connected) return;
    socket.emit("nearby/announce", {
      nickname: nickname.trim().slice(0, 32),
      deviceLabel: getDeviceLabel(),
    });
  }, []);

  const broadcastTabPresence = useCallback(
    (type: "presence" | "ping" | "leave" = "presence") => {
      const channel = channelRef.current;
      const currentId = idRef.current;
      if (!channel || currentId === null) return;

      const msg: BroadcastPayload =
        type === "leave"
          ? { type: "leave", id: currentId }
          : {
              type,
              peer: {
                id: currentId,
                nickname: nicknameRef.current.trim() || undefined,
                deviceLabel: getDeviceLabel(),
              },
            };
      try {
        channel.postMessage(msg);
      } catch {
        // Ignore closed channel
      }
    },
    []
  );

  const announceDevice = useCallback(
    (nickname: string) => {
      nicknameRef.current = nickname;
      emitServerAnnounce(nickname);
      broadcastTabPresence("presence");
    },
    [broadcastTabPresence, emitServerAnnounce]
  );

  const emitJoin = useCallback(() => {
    let preferredId = lastAssignedIdRef.current;
    if (!preferredId && typeof window !== "undefined") {
      try {
        const stored = Number(window.sessionStorage.getItem("filesfi-session-id"));
        if (Number.isInteger(stored) && stored >= 100000 && stored <= 999999) {
          preferredId = stored;
        }
      } catch {
        // Ignore storage errors
      }
    }
    socket.emit("join", preferredId ? { preferredId } : undefined);
  }, []);

  useEventSubscription("connect", () => {
    setErrorMessage(null);
    emitJoin();
  });

  useEventSubscription("join/callback", (assignedId: number) => {
    idRef.current = assignedId;
    lastAssignedIdRef.current = assignedId;
    if (typeof window !== "undefined") {
      try {
        window.sessionStorage.setItem("filesfi-session-id", String(assignedId));
      } catch {
        // Ignore storage errors
      }
    }
    setId(assignedId);
    setIsSocketConnected(true);
    setSocketStatus("connected");
    setErrorMessage(null);
    emitServerAnnounce(nicknameRef.current);
    broadcastTabPresence("ping");
  });

  useEventSubscription<[peers: NearbyPeer[]]>(
    "nearby/peers",
    (peers) => {
      if (!Array.isArray(peers)) return;
      const cleaned: NearbyPeer[] = [];
      for (const p of peers) {
        if (
          p &&
          Number.isInteger(p.id) &&
          p.id >= 100000 &&
          p.id <= 999999
        ) {
          cleaned.push({
            id: p.id,
            nickname: p.nickname,
            deviceLabel: p.deviceLabel,
            source: "network",
          });
        }
      }
      setNetworkPeers(cleaned);
    }
  );

  useEventSubscription("disconnect", () => {
    broadcastTabPresence("leave");
    idRef.current = null;
    setIsSocketConnected(false);
    setId(null);
    setNetworkPeers([]);
    setSocketStatus(isApiHostConfigured ? "connecting" : "unconfigured");
  });

  useEventSubscription("connect_error", (err: Error) => {
    setIsSocketConnected(false);
    idRef.current = null;
    setId(null);
    setNetworkPeers([]);
    setSocketStatus("error");
    setErrorMessage(
      err?.message
        ? `Unable to reach signaling server (${API_HOST}): ${err.message}`
        : `Unable to reach signaling server (${API_HOST})`
    );
  });

  useEffect(() => {
    if (!isApiHostConfigured) return;

    if (socket.connected) {
      emitJoin();
    } else {
      socket.connect();
    }

    // Wake sleeping mobile connections immediately on returning from Gallery/Camera
    const wakeSocket = () => {
      if (!document.hidden && !socket.connected) {
        socket.connect();
      }
    };
    document.addEventListener("visibilitychange", wakeSocket);
    window.addEventListener("focus", wakeSocket);

    return () => {
      document.removeEventListener("visibilitychange", wakeSocket);
      window.removeEventListener("focus", wakeSocket);
      socket.disconnect();
    };
  }, [emitJoin]);

  // Same-browser tab discovery via BroadcastChannel + pruning
  useEffect(() => {
    if (typeof window === "undefined" || !("BroadcastChannel" in window)) {
      return;
    }

    const channel = new BroadcastChannel(NEARBY_CHANNEL_NAME);
    channelRef.current = channel;
    const seenMap = tabSeenRef.current;

    const syncTabPeers = () => {
      const cutoff = Date.now() - TAB_PEER_TTL_MS;
      let changed = false;
      seenMap.forEach((val, key) => {
        if (val.seenAt < cutoff) {
          seenMap.delete(key);
          changed = true;
        }
      });
      if (changed || seenMap.size > 0) {
        setTabPeers(
          Array.from(seenMap.values()).map(({ id: peerId, nickname, deviceLabel }) => ({
            id: peerId,
            nickname,
            deviceLabel,
            source: "tab",
          }))
        );
      }
    };

    channel.onmessage = (event: MessageEvent<BroadcastPayload>) => {
      const data = event.data;
      if (!data) return;

      if (data.type === "leave" && typeof data.id === "number") {
        if (seenMap.delete(data.id)) {
          setTabPeers(
            Array.from(seenMap.values()).map(({ id: peerId, nickname, deviceLabel }) => ({
              id: peerId,
              nickname,
              deviceLabel,
              source: "tab",
            }))
          );
        }
        return;
      }

      if (
        (data.type === "presence" || data.type === "ping") &&
        data.peer &&
        Number.isInteger(data.peer.id)
      ) {
        if (idRef.current !== null && data.peer.id === idRef.current) return;
        seenMap.set(data.peer.id, {
          id: data.peer.id,
          nickname: data.peer.nickname,
          deviceLabel: data.peer.deviceLabel,
          source: "tab",
          seenAt: Date.now(),
        });
        syncTabPeers();

        if (data.type === "ping") {
          broadcastTabPresence("presence");
        }
      }
    };

    const heartbeat = window.setInterval(() => {
      if (idRef.current !== null) {
        broadcastTabPresence("presence");
      }
      syncTabPeers();
    }, 4000);

    const handleBeforeUnload = () => {
      broadcastTabPresence("leave");
    };
    window.addEventListener("beforeunload", handleBeforeUnload);

    return () => {
      window.clearInterval(heartbeat);
      window.removeEventListener("beforeunload", handleBeforeUnload);
      broadcastTabPresence("leave");
      channel.close();
      channelRef.current = null;
      seenMap.clear();
    };
  }, [broadcastTabPresence]);

  const nearbyPeers = useMemo(() => {
    const merged = new Map<number, NearbyPeer>();
    for (const p of networkPeers) {
      if (id !== null && p.id === id) continue;
      merged.set(p.id, p);
    }
    for (const p of tabPeers) {
      if (id !== null && p.id === id) continue;
      const existing = merged.get(p.id);
      merged.set(p.id, {
        id: p.id,
        nickname: p.nickname || existing?.nickname,
        deviceLabel: p.deviceLabel || existing?.deviceLabel,
        source: existing ? existing.source : "tab",
      });
    }
    return Array.from(merged.values());
  }, [id, networkPeers, tabPeers]);

  const retryConnection = useCallback(() => {
    if (!isApiHostConfigured) return;
    setErrorMessage(null);
    setSocketStatus("connecting");
    if (socket.connected) {
      socket.emit("join");
    } else {
      socket.connect();
    }
  }, []);

  const value: WebSocketContextValue = {
    id,
    isSocketConnected,
    socketStatus,
    errorMessage,
    nearbyPeers,
    announceDevice,
    retryConnection,
  };

  return (
    <WebSocketContext.Provider value={value}>
      {children}
    </WebSocketContext.Provider>
  );
};
