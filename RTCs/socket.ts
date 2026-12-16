import { io, Socket } from "socket.io-client";

export const API_HOST = (process.env.NEXT_PUBLIC_API_HOST || "").trim();
export const isApiHostConfigured = API_HOST.length > 0;

const socket: Socket = io(API_HOST || undefined, {
  autoConnect: false,
  reconnectionAttempts: 10,
  reconnectionDelay: 2000,
  timeout: 120_000,
});

export default socket;
