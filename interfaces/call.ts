import type { SignalData } from "simple-peer";

export type SignalingState = "idle" | "connecting" | "incoming" | "connected";

export interface ICallData {
  callerId: number;
  callerNickname?: string;
  fileCount?: number;
  totalBytes?: number;
  signal: SignalData;
}

export interface ICallInitData {
  peerId: number;
  callerNickname?: string;
  fileCount?: number;
  totalBytes?: number;
  signal: SignalData;
}

export interface ICallAnsweredPayload {
  responderId?: number;
  signal: SignalData;
}

export interface PeerActivity {
  peerId: number;
  nickname: string;
  phase: "connecting" | "active" | "standby";
}

export type TransferDirection = "up" | "down";

export type TransferStatus =
  | "transferring"
  | "paused"
  | "completed"
  | "cancelled"
  | "error";

export type IntegrityStatus = "pending" | "verified" | "mismatch";

export interface TimelineFile {
  id: string;
  name: string;
  relativePath: string;
  mimeType: string;
  size: number;
  bytesTransferred: number;
  progress: number;
  speedBps: number;
  etaSeconds: number | null;
  direction: TransferDirection;
  status: TransferStatus;
  pausedBy?: "local" | "peer";
  integrity?: IntegrityStatus;
  savedToDisk?: boolean;
  previewUrl?: string;
  peerId?: number;
  peerName?: string;
}

export interface PeerMessage {
  id: string;
  text: string;
  direction: TransferDirection;
  timestamp: number;
  peerName?: string;
}

export interface SelectedFileEntry {
  id: string;
  file: File;
  relativePath: string;
  previewUrl?: string;
}

export interface LastPeerInfo {
  id: number;
  nickname?: string;
}

export type ConnectionMode = "Direct LAN" | "Direct" | "Relayed" | "Connected";

export interface ConnectionStats {
  mode: ConnectionMode;
  rttMs: number | null;
}

export interface RecentPeer {
  id: number;
  nickname?: string;
  lastConnectedAt: number;
}

export interface SessionHistoryEntry {
  id: string;
  peerId: number;
  peerNickname?: string;
  startedAt: number;
  endedAt: number;
  filesSent: number;
  filesReceived: number;
  totalBytes: number;
  fileNames: string[];
}

export interface NearbyPeer {
  id: number;
  nickname: string;
  deviceLabel?: string;
  sameNetwork?: boolean;
  source?: "network" | "tab";
}

export interface TrustedPeer {
  id: number;
  nickname?: string;
  trustedAt: number;
}
