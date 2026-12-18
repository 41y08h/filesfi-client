const SUBTLE_HASH_MAX_BYTES = 256 * 1024 * 1024;
const HAS_SUBTLE =
  typeof self.crypto !== "undefined" && Boolean(self.crypto.subtle);

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1,
  0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
  0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786,
  0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
  0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
  0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
  0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
  0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function bytesToHex(bytes) {
  let hex = "";
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, "0");
  }
  return hex;
}

class Sha256Stream {
  constructor() {
    this.state = new Uint32Array([
      0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
      0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
    ]);
    this.buffer = new Uint8Array(64);
    this.bufferLen = 0;
    this.totalBytes = 0;
    this.w = new Uint32Array(64);
  }

  update(chunk) {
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

  digestHex() {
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

  compress(block, offset) {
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
      const temp1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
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

const files = new Map();

function ensureSortedChunks(entry) {
  if (!entry || !entry.needsSort || entry.chunks.length <= 1) return;
  const count = entry.chunks.length;
  const indices = new Array(count);
  for (let i = 0; i < count; i++) indices[i] = i;
  indices.sort((a, b) => entry.offsets[a] - entry.offsets[b]);

  const nextChunks = [];
  const nextOffsets = [];
  let prevOffset = -1;
  for (let i = 0; i < count; i++) {
    const idx = indices[i];
    const off = entry.offsets[idx];
    if (off >= 0 && off === prevOffset) continue;
    prevOffset = off;
    nextChunks.push(entry.chunks[idx]);
    nextOffsets.push(off);
  }
  entry.chunks = nextChunks;
  entry.offsets = nextOffsets;
  entry.lastOffset = nextOffsets.length > 0 ? nextOffsets[nextOffsets.length - 1] : -1;
  entry.needsSort = false;
}

self.addEventListener("message", (event) => {
  const { type, payload } = event.data || {};

  if (type === "initFile") {
    const { fileId, mimeType, name, size = 0, trackHash = false } = payload;
    const useSubtle =
      Boolean(trackHash) &&
      HAS_SUBTLE &&
      typeof size === "number" &&
      size >= 0 &&
      size <= SUBTLE_HASH_MAX_BYTES;
    files.set(fileId, {
      chunks: [],
      offsets: [],
      lastOffset: -1,
      needsSort: false,
      mimeType: mimeType || "application/octet-stream",
      name: name || "download",
      trackHash: Boolean(trackHash),
      useSubtle,
      hasher: trackHash && !useSubtle ? new Sha256Stream() : null,
    });
  } else if (type === "fileChunk") {
    const { fileId, chunk, offset = -1 } = payload;
    let entry = files.get(fileId);
    if (!entry) {
      entry = {
        chunks: [],
        offsets: [],
        lastOffset: -1,
        needsSort: false,
        mimeType: "application/octet-stream",
        name: "download",
        trackHash: false,
        useSubtle: false,
        hasher: null,
      };
      files.set(fileId, entry);
    }
    if (chunk && chunk.byteLength > 0) {
      const view =
        chunk instanceof Uint8Array ? chunk : new Uint8Array(chunk);
      if (offset >= 0) {
        if (offset < entry.lastOffset) {
          entry.needsSort = true;
          entry.hasher = null;
        } else if (offset > entry.lastOffset) {
          entry.lastOffset = offset;
        }
      }
      if (entry.hasher && !entry.needsSort) {
        entry.hasher.update(view);
      }
      entry.offsets.push(offset);
      entry.chunks.push(view);
    }
  } else if (type === "truncateAbove") {
    const { fileId, offset } = payload;
    const entry = files.get(fileId);
    if (!entry) return;
    ensureSortedChunks(entry);
    const keptChunks = [];
    const keptOffsets = [];
    for (let i = 0; i < entry.chunks.length; i++) {
      const off = entry.offsets[i];
      if (off >= 0 && off < offset) {
        keptChunks.push(entry.chunks[i]);
        keptOffsets.push(off);
      }
    }
    entry.chunks = keptChunks;
    entry.offsets = keptOffsets;
    entry.lastOffset = keptOffsets.length > 0 ? keptOffsets[keptOffsets.length - 1] : -1;
    entry.needsSort = false;
    if (entry.trackHash && !entry.useSubtle) {
      const hasher = new Sha256Stream();
      for (let i = 0; i < keptChunks.length; i++) {
        hasher.update(keptChunks[i]);
      }
      entry.hasher = hasher;
    } else {
      entry.hasher = null;
    }
  } else if (type === "finalizeHash") {
    const { fileId, requestId } = payload;
    const entry = files.get(fileId);
    if (!entry) {
      self.postMessage({
        type: "finalizeHash/callback",
        payload: { fileId, requestId, sha256: "" },
      });
      return;
    }

    ensureSortedChunks(entry);

    const computeFallbackSync = () => {
      const s = new Sha256Stream();
      for (let i = 0; i < entry.chunks.length; i++) {
        const c = entry.chunks[i];
        s.update(c instanceof Uint8Array ? c : new Uint8Array(c));
      }
      return s.digestHex();
    };

    Promise.resolve()
      .then(async () => {
        if (entry.useSubtle && HAS_SUBTLE) {
          const blob = new Blob(entry.chunks, { type: entry.mimeType });
          const buffer = await blob.arrayBuffer();
          const digest = await self.crypto.subtle.digest("SHA-256", buffer);
          return bytesToHex(new Uint8Array(digest));
        }
        if (entry.hasher) {
          const hex = entry.hasher.digestHex();
          entry.hasher = null;
          return hex;
        }
        return computeFallbackSync();
      })
      .catch(() => computeFallbackSync())
      .then((sha256) => {
        self.postMessage({
          type: "finalizeHash/callback",
          payload: { fileId, requestId, sha256 },
        });
      });
  } else if (type === "discardFile") {
    const { fileId } = payload;
    files.delete(fileId);
  } else if (type === "clearAll") {
    files.clear();
  } else if (type === "saveFile" || type === "getPreview") {
    const { fileId } = payload;
    const entry = files.get(fileId);
    if (!entry) {
      self.postMessage({
        type: `${type}/error`,
        payload: { fileId, error: "File buffer is no longer available" },
      });
      return;
    }

    ensureSortedChunks(entry);
    const blob = new Blob(entry.chunks, { type: entry.mimeType });
    self.postMessage({
      type: `${type}/callback`,
      payload: {
        fileId,
        blob,
        name: entry.name,
      },
    });
  } else if (type === "getShareFile") {
    const { requestId, fileId } = payload;
    const entry = files.get(fileId);
    if (!entry) {
      self.postMessage({
        type: "getShareFile/error",
        payload: { requestId, error: "File buffer is no longer available" },
      });
      return;
    }

    ensureSortedChunks(entry);
    const blob = new Blob(entry.chunks, { type: entry.mimeType });
    self.postMessage({
      type: "getShareFile/callback",
      payload: { requestId, fileId, blob },
    });
  } else if (type === "getFilesForZip") {
    const { requestId, fileIds } = payload;
    const items = [];
    for (const fileId of fileIds) {
      const entry = files.get(fileId);
      if (entry) {
        ensureSortedChunks(entry);
        items.push({
          fileId,
          blob: new Blob(entry.chunks, { type: entry.mimeType }),
        });
      }
    }
    self.postMessage({
      type: "getFilesForZip/callback",
      payload: { requestId, items },
    });
  }
});
