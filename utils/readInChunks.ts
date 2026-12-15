import blobToArrayBuffer from "./blobToArrayBuffer";

export interface StreamFileOptions {
  chunkSize?: number;
  startOffset?: number;
  signal: AbortSignal;
  waitForDrain?: () => Promise<void>;
  onChunk: (
    chunk: Uint8Array,
    status: { offset: number; bytesSent: number; progress: number }
  ) => void;
}

const DEFAULT_CHUNK_SIZE = 32 * 1024; // 32 KB — safe under WebRTC 64 KB SCTP limits

/**
 * Streams a File sequentially starting at `startOffset` while respecting
 * cancellation/pause and WebRTC data channel backpressure.
 */
export async function streamFileInChunks(
  file: File,
  {
    chunkSize = DEFAULT_CHUNK_SIZE,
    startOffset = 0,
    signal,
    waitForDrain,
    onChunk,
  }: StreamFileOptions
): Promise<{ finished: boolean; offset: number }> {
  let offset = Math.max(0, Math.min(startOffset, file.size));
  if (signal.aborted) return { finished: false, offset };

  if (file.size === 0) {
    onChunk(new Uint8Array(0), { offset: 0, bytesSent: 0, progress: 100 });
    return { finished: true, offset: 0 };
  }

  while (offset < file.size) {
    if (signal.aborted) return { finished: false, offset };

    if (waitForDrain) {
      await waitForDrain();
      if (signal.aborted) return { finished: false, offset };
    }

    const chunkStart = offset;
    const endPosition = Math.min(chunkStart + chunkSize, file.size);
    const blob = file.slice(chunkStart, endPosition, file.type);
    const buffer = await blobToArrayBuffer(blob);

    if (signal.aborted) return { finished: false, offset };

    offset = endPosition;
    const progress = offset >= file.size ? 100 : (offset / file.size) * 100;

    onChunk(new Uint8Array(buffer), {
      offset: chunkStart,
      bytesSent: offset,
      progress,
    });
  }

  return { finished: true, offset };
}
