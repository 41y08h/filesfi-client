import blobToArrayBuffer from "./blobToArrayBuffer";

export interface StreamFileOptions {
  chunkSize?: number;
  startOffset?: number;
  signal: AbortSignal;
  isBackpressured?: () => boolean;
  waitForDrain?: () => Promise<void>;
  onChunk: (
    chunk: Uint8Array,
    status: { offset: number; bytesSent: number; progress: number }
  ) => void;
}

const DEFAULT_CHUNK_SIZE = 64 * 1024;
const YIELD_INTERVAL_CHUNKS = 64;

/**
 * Streams a File sequentially starting at `startOffset` with single-chunk
 * read-ahead prefetching and WebRTC data channel backpressure awareness.
 */
export async function streamFileInChunks(
  file: File,
  {
    chunkSize = DEFAULT_CHUNK_SIZE,
    startOffset = 0,
    signal,
    isBackpressured,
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

  const readSlice = (start: number): Promise<ArrayBuffer> => {
    const end = Math.min(start + chunkSize, file.size);
    return blobToArrayBuffer(file.slice(start, end, file.type));
  };

  let nextReadPromise: Promise<ArrayBuffer> | null = readSlice(offset);
  let chunksSinceYield = 0;

  while (offset < file.size && nextReadPromise) {
    if (signal.aborted) return { finished: false, offset };

    const chunkStart = offset;
    const endPosition = Math.min(chunkStart + chunkSize, file.size);
    const currentPromise = nextReadPromise;

    // Prefetch next chunk concurrently while awaiting disk/channel
    nextReadPromise = endPosition < file.size ? readSlice(endPosition) : null;

    const buffer = await currentPromise;
    if (signal.aborted) return { finished: false, offset };

    if (waitForDrain && (!isBackpressured || isBackpressured())) {
      await waitForDrain();
      if (signal.aborted) return { finished: false, offset };
    }

    offset = endPosition;
    const progress = offset >= file.size ? 100 : (offset / file.size) * 100;

    onChunk(new Uint8Array(buffer), {
      offset: chunkStart,
      bytesSent: offset,
      progress,
    });

    chunksSinceYield += 1;
    if (chunksSinceYield >= YIELD_INTERVAL_CHUNKS && offset < file.size) {
      chunksSinceYield = 0;
      await new Promise<void>((resolve) => {
        globalThis.setTimeout(resolve, 0);
      });
    }
  }

  return { finished: true, offset };
}
