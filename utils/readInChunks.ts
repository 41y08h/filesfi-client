import blobToArrayBuffer from "./blobToArrayBuffer";

export interface StreamFileOptions {
  chunkSize?: number;
  signal: AbortSignal;
  waitForDrain?: () => Promise<void>;
  onChunk: (
    chunk: Uint8Array,
    status: { bytesSent: number; progress: number }
  ) => void;
}

const DEFAULT_CHUNK_SIZE = 32 * 1024; // 32 KB — safe under WebRTC 64 KB SCTP limits

/**
 * Streams a File sequentially in chunks while respecting cancellation and
 * WebRTC data channel backpressure.
 */
export async function streamFileInChunks(
  file: File,
  {
    chunkSize = DEFAULT_CHUNK_SIZE,
    signal,
    waitForDrain,
    onChunk,
  }: StreamFileOptions
): Promise<boolean> {
  if (signal.aborted) return false;

  if (file.size === 0) {
    onChunk(new Uint8Array(0), { bytesSent: 0, progress: 100 });
    return true;
  }

  let offset = 0;

  while (offset < file.size) {
    if (signal.aborted) return false;

    if (waitForDrain) {
      await waitForDrain();
      if (signal.aborted) return false;
    }

    const endPosition = Math.min(offset + chunkSize, file.size);
    const blob = file.slice(offset, endPosition, file.type);
    const buffer = await blobToArrayBuffer(blob);

    if (signal.aborted) return false;

    offset = endPosition;
    const progress = offset >= file.size ? 100 : (offset / file.size) * 100;

    onChunk(new Uint8Array(buffer), { bytesSent: offset, progress });
  }

  return true;
}
