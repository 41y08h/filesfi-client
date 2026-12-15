import type { SignalData } from "simple-peer";

export type SignalingState = "idle" | "connecting" | "incoming" | "connected";

export interface ICallData {
  callerId: number;
  signal: SignalData;
}

export interface ICallInitData {
  peerId: number;
  signal: SignalData;
}

export type TransferDirection = "up" | "down";

export type TransferStatus = "transferring" | "completed" | "cancelled" | "error";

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
  previewUrl?: string;
}

export interface PeerMessage {
  id: string;
  text: string;
  direction: TransferDirection;
  timestamp: number;
}

export interface SelectedFileEntry {
  id: string;
  file: File;
  relativePath: string;
}
