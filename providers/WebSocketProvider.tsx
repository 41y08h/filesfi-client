import React, {
  createContext,
  FC,
  ReactNode,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";
import useEventSubscription from "../hooks/useEventSubscription";
import socket, { API_HOST, isApiHostConfigured } from "../RTCs/socket";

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
  retryConnection: () => void;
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

  useEventSubscription("connect", () => {
    setErrorMessage(null);
    socket.emit("join");
  });

  useEventSubscription("join/callback", (assignedId: number) => {
    setId(assignedId);
    setIsSocketConnected(true);
    setSocketStatus("connected");
    setErrorMessage(null);
  });

  useEventSubscription("disconnect", () => {
    setIsSocketConnected(false);
    setId(null);
    setSocketStatus(isApiHostConfigured ? "connecting" : "unconfigured");
  });

  useEventSubscription("connect_error", (err: Error) => {
    setIsSocketConnected(false);
    setId(null);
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
      socket.emit("join");
    } else {
      setSocketStatus("connecting");
      socket.connect();
    }

    return () => {
      socket.disconnect();
    };
  }, []);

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
    retryConnection,
  };

  return (
    <WebSocketContext.Provider value={value}>
      {children}
    </WebSocketContext.Provider>
  );
};
