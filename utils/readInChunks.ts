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

const DEFAULT_CHUNK_SIZE = 16 * 1024;
const READ_AHEAD_SLOTS = 8;
const YIELD_INTERVAL_CHUNKS = 256;

function createYieldScheduler(): {
  yieldToEventLoop: () => Promise<void>;
  dispose: () => void;
} {
  if (typeof MessageChannel !== "undefined") {
    const channel = new MessageChannel();
    let resolver: (() => void) | null = null;
    channel.port1.onmessage = () => {
      const fn = resolver;
      resolver = null;
      fn?.();
    };
    return {
      yieldToEventLoop: () =>
        new Promise<void>((resolve) => {
          resolver = resolve;
          channel.port2.postMessage(null);
        }),
      dispose: () => {
        channel.port1.onmessage = null;
        channel.port1.close();
        channel.port2.close();
      },
    };
  }
  return {
    yieldToEventLoop: () =>
      new Promise<void>((resolve) => {
        globalThis.setTimeout(resolve, 0);
      }),
    dispose: () => {},
  };
}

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

  const readAheadQueue: Array<{
    start: number;
    end: number;
    promise: Promise<ArrayBuffer>;
  }> = [];
  let nextPrefetchOffset = offset;

  const fillPrefetchQueue = () => {
    while (
      readAheadQueue.length < READ_AHEAD_SLOTS &&
      nextPrefetchOffset < file.size
    ) {
      const start = nextPrefetchOffset;
      const end = Math.min(start + chunkSize, file.size);
      nextPrefetchOffset = end;
      readAheadQueue.push({
        start,
        end,
        promise: blobToArrayBuffer(file.slice(start, end, file.type)),
      });
    }
  };

  const scheduler = createYieldScheduler();
  let chunksSinceYield = 0;

  try {
    fillPrefetchQueue();

    while (readAheadQueue.length > 0) {
      if (signal.aborted) return { finished: false, offset };

      const slot = readAheadQueue.shift()!;
      fillPrefetchQueue();

      const buffer = await slot.promise;
      if (signal.aborted) return { finished: false, offset };

      if (waitForDrain && (!isBackpressured || isBackpressured())) {
        await waitForDrain();
        if (signal.aborted) return { finished: false, offset };
      }

      offset = slot.end;
      const progress = offset >= file.size ? 100 : (offset / file.size) * 100;

      onChunk(new Uint8Array(buffer), {
        offset: slot.start,
        bytesSent: offset,
        progress,
      });

      chunksSinceYield += 1;
      if (chunksSinceYield >= YIELD_INTERVAL_CHUNKS && offset < file.size) {
        chunksSinceYield = 0;
        await scheduler.yieldToEventLoop();
      }
    }
  } finally {
    scheduler.dispose();
  }

  return { finished: true, offset };
}
