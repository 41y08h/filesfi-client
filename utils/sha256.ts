const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

/**
 * Pure-JS incremental SHA-256 hasher that works on HTTP LAN origins (without crypto.subtle)
 * and hashes multi-gigabyte streams in O(1) memory.
 */
export class IncrementalSha256 {
  private state = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  private buffer = new Uint8Array(64);
  private bufferLen = 0;
  private totalBytes = 0;
  private w = new Uint32Array(64);

  update(chunk: Uint8Array): void {
    let offset = 0;
    this.totalBytes += chunk.byteLength;

    if (this.bufferLen > 0) {
      const needed = 64 - this.bufferLen;
      const take = Math.min(needed, chunk.byteLength);
      this.buffer.set(chunk.subarray(0, take), this.bufferLen);
      this.bufferLen += take;
      offset += take;

      if (this.bufferLen === 64) {
        this.compress(this.buffer, 0);
        this.bufferLen = 0;
      }
    }

    while (offset + 64 <= chunk.byteLength) {
      this.compress(chunk, offset);
      offset += 64;
    }

    if (offset < chunk.byteLength) {
      const remaining = chunk.subarray(offset);
      this.buffer.set(remaining, 0);
      this.bufferLen = remaining.byteLength;
    }
  }

  digestHex(): string {
    const padBuf = new Uint8Array(this.bufferLen < 56 ? 64 : 128);
    padBuf.set(this.buffer.subarray(0, this.bufferLen), 0);
    padBuf[this.bufferLen] = 0x80;

    const bitLen = this.totalBytes * 8;
    const highBits = Math.floor(bitLen / 0x100000000);
    const lowBits = bitLen >>> 0;

    const view = new DataView(padBuf.buffer);
    view.setUint32(padBuf.length - 8, highBits, false);
    view.setUint32(padBuf.length - 4, lowBits, false);

    this.compress(padBuf, 0);
    if (padBuf.length === 128) {
      this.compress(padBuf, 64);
    }

    let hex = "";
    for (let i = 0; i < 8; i++) {
      hex += (this.state[i] >>> 0).toString(16).padStart(8, "0");
    }
    return hex;
  }

  private compress(block: Uint8Array, offset: number): void {
    const w = this.w;
    for (let i = 0; i < 16; i++) {
      const idx = offset + i * 4;
      w[i] =
        ((block[idx] << 24) |
          (block[idx + 1] << 16) |
          (block[idx + 2] << 8) |
          block[idx + 3]) >>>
        0;
    }

    for (let i = 16; i < 64; i++) {
      const s0 =
        ((w[i - 15] >>> 7) | (w[i - 15] << 25)) ^
        ((w[i - 15] >>> 18) | (w[i - 15] << 14)) ^
        (w[i - 15] >>> 3);
      const s1 =
        ((w[i - 2] >>> 17) | (w[i - 2] << 15)) ^
        ((w[i - 2] >>> 19) | (w[i - 2] << 13)) ^
        (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = this.state[0];
    let b = this.state[1];
    let c = this.state[2];
    let d = this.state[3];
    let e = this.state[4];
    let f = this.state[5];
    let g = this.state[6];
    let h = this.state[7];

    for (let i = 0; i < 64; i++) {
      const S1 =
        ((e >>> 6) | (e << 26)) ^
        ((e >>> 11) | (e << 21)) ^
        ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[i] + w[i]) >>> 0;
      const S0 =
        ((a >>> 2) | (a << 30)) ^
        ((a >>> 13) | (a << 19)) ^
        ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    this.state[0] = (this.state[0] + a) >>> 0;
    this.state[1] = (this.state[1] + b) >>> 0;
    this.state[2] = (this.state[2] + c) >>> 0;
    this.state[3] = (this.state[3] + d) >>> 0;
    this.state[4] = (this.state[4] + e) >>> 0;
    this.state[5] = (this.state[5] + f) >>> 0;
    this.state[6] = (this.state[6] + g) >>> 0;
    this.state[7] = (this.state[7] + h) >>> 0;
  }
}

let sharedHashWorker: Worker | null = null;
let hashWorkerFailed = false;
let nextHashStreamId = 1;
const pendingDigests = new Map<
  number,
  { resolve: (hex: string) => void; reject: (err: Error) => void }
>();

function getHashWorker(): Worker | null {
  if (hashWorkerFailed || typeof Worker === "undefined") {
    return null;
  }
  if (!sharedHashWorker) {
    try {
      const worker = new Worker("/hash-worker.js");
      worker.addEventListener("message", (event: MessageEvent) => {
        const { type, id, hex } = event.data || {};
        if (type === "digest" && typeof id === "number") {
          const pending = pendingDigests.get(id);
          if (pending) {
            pendingDigests.delete(id);
            pending.resolve(hex);
          }
        }
      });
      worker.addEventListener("error", () => {
        hashWorkerFailed = true;
        sharedHashWorker = null;
        pendingDigests.forEach((p) =>
          p.reject(new Error("Hash worker failed"))
        );
        pendingDigests.clear();
      });
      sharedHashWorker = worker;
    } catch {
      hashWorkerFailed = true;
      return null;
    }
  }
  return sharedHashWorker;
}

/**
 * Worker-offloaded incremental SHA-256 hasher that keeps pure-JS hashing
 * off the main WebRTC/UI thread, with transparent synchronous fallback.
 */
export class AsyncSha256 {
  private readonly id: number | null;
  private readonly fallback: IncrementalSha256 | null;
  private digested = false;

  constructor() {
    const worker = getHashWorker();
    if (worker) {
      this.id = nextHashStreamId++;
      this.fallback = null;
      worker.postMessage({ type: "init", id: this.id });
    } else {
      this.id = null;
      this.fallback = new IncrementalSha256();
    }
  }

  update(chunk: Uint8Array): void {
    if (chunk.byteLength === 0 || this.digested) return;
    const worker = this.id !== null ? getHashWorker() : null;
    if (worker && this.id !== null) {
      const copy = new Uint8Array(chunk.byteLength);
      copy.set(chunk);
      worker.postMessage(
        { type: "update", id: this.id, chunk: copy.buffer },
        [copy.buffer]
      );
      return;
    }
    this.fallback?.update(chunk);
  }

  digestHex(): Promise<string> {
    if (this.fallback) {
      this.digested = true;
      return Promise.resolve(this.fallback.digestHex());
    }
    const worker = getHashWorker();
    if (!worker || this.id === null) {
      return Promise.resolve(new IncrementalSha256().digestHex());
    }
    const streamId = this.id;
    this.digested = true;
    return new Promise((resolve, reject) => {
      pendingDigests.set(streamId, { resolve, reject });
      worker.postMessage({ type: "digest", id: streamId });
    });
  }

  dispose(): void {
    if (this.id !== null && !this.digested) {
      this.digested = true;
      pendingDigests.delete(this.id);
      getHashWorker()?.postMessage({ type: "dispose", id: this.id });
    }
  }
}
