const FRAME_MAGIC = [0x46, 0x46, 0x49, 0x31]; // "FFI1"
const CHUNK_MAGIC = [0x46, 0x46, 0x43, 0x31]; // "FFC1"
const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

export interface DecodedFrame<Header extends Record<string, unknown>> {
  header: Header;
  binary?: Uint8Array<ArrayBuffer>;
}

/**
 * Encodes a self-contained framed WebRTC packet:
 * [4B magic "FFI1"][4B uint32 BE headerLen][UTF-8 JSON header][optional binary payload]
 *
 * Because every message is self-contained in one frame, concurrent file transfers
 * and control/chat messages never interleave or corrupt each other.
 */
export function encodeFrame<Header extends Record<string, unknown>>(
  header: Header,
  binary?: Uint8Array
): Uint8Array<ArrayBuffer> {
  const headerBytes = textEncoder.encode(JSON.stringify(header));
  const payloadLen = binary ? binary.byteLength : 0;
  const frame = new Uint8Array(new ArrayBuffer(8 + headerBytes.length + payloadLen));

  frame[0] = FRAME_MAGIC[0];
  frame[1] = FRAME_MAGIC[1];
  frame[2] = FRAME_MAGIC[2];
  frame[3] = FRAME_MAGIC[3];

  const view = new DataView(frame.buffer, frame.byteOffset, frame.byteLength);
  view.setUint32(4, headerBytes.length, false);

  frame.set(headerBytes, 8);
  if (binary && payloadLen > 0) {
    frame.set(binary, 8 + headerBytes.length);
  }

  return frame;
}

/**
 * Encodes a compact binary file chunk packet without JSON serialization:
 * [4B "FFC1"][1B idLen][UTF-8 fileId][8B float64 BE offset][binary chunk]
 */
export function encodeChunkFrame(
  fileId: string,
  offset: number,
  chunk: Uint8Array
): Uint8Array<ArrayBuffer> {
  const idBytes = textEncoder.encode(fileId);
  if (idBytes.byteLength === 0 || idBytes.byteLength > 255) {
    throw new Error("Invalid fileId length for compact chunk frame");
  }
  const headerLen = 5 + idBytes.byteLength + 8;
  const frame = new Uint8Array(new ArrayBuffer(headerLen + chunk.byteLength));

  frame[0] = CHUNK_MAGIC[0];
  frame[1] = CHUNK_MAGIC[1];
  frame[2] = CHUNK_MAGIC[2];
  frame[3] = CHUNK_MAGIC[3];
  frame[4] = idBytes.byteLength;
  frame.set(idBytes, 5);

  const view = new DataView(frame.buffer, frame.byteOffset, frame.byteLength);
  view.setFloat64(5 + idBytes.byteLength, offset, false);

  if (chunk.byteLength > 0) {
    frame.set(chunk, headerLen);
  }

  return frame;
}

function toOwnedUint8View(bytes: Uint8Array, start: number): Uint8Array<ArrayBuffer> {
  if (bytes.buffer instanceof ArrayBuffer) {
    return bytes.subarray(start) as Uint8Array<ArrayBuffer>;
  }
  const slice = new Uint8Array(new ArrayBuffer(bytes.byteLength - start));
  slice.set(bytes.subarray(start));
  return slice;
}

/**
 * Decodes an incoming WebRTC data channel message into header + zero-copy binary view.
 * Returns null if the message is malformed rather than throwing into the Peer handler.
 */
export function decodeFrame<Header extends Record<string, unknown>>(
  raw: unknown
): DecodedFrame<Header> | null {
  try {
    if (typeof raw === "string") {
      const parsed = JSON.parse(raw) as Header;
      return { header: parsed };
    }

    let bytes: Uint8Array;
    if (raw instanceof Uint8Array) {
      bytes = raw;
    } else if (raw instanceof ArrayBuffer) {
      bytes = new Uint8Array(raw);
    } else if (ArrayBuffer.isView(raw)) {
      bytes = new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength);
    } else {
      return null;
    }

    if (
      bytes.byteLength >= 13 &&
      bytes[0] === CHUNK_MAGIC[0] &&
      bytes[1] === CHUNK_MAGIC[1] &&
      bytes[2] === CHUNK_MAGIC[2] &&
      bytes[3] === CHUNK_MAGIC[3]
    ) {
      const idLen = bytes[4];
      const headerEnd = 5 + idLen + 8;
      if (idLen === 0 || headerEnd > bytes.byteLength) {
        return null;
      }
      const id = textDecoder.decode(bytes.subarray(5, 5 + idLen));
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const offset = view.getFloat64(5 + idLen, false);
      const binary =
        headerEnd < bytes.byteLength ? toOwnedUint8View(bytes, headerEnd) : undefined;
      const bytesTransferred = offset + (binary ? binary.byteLength : 0);

      return {
        header: {
          type: "fileTransport/fileChunk",
          payload: {
            id,
            offset,
            bytesTransferred,
            progress: 0,
          },
        } as unknown as Header,
        binary,
      };
    }

    const hasMagic =
      bytes.byteLength >= 8 &&
      bytes[0] === FRAME_MAGIC[0] &&
      bytes[1] === FRAME_MAGIC[1] &&
      bytes[2] === FRAME_MAGIC[2] &&
      bytes[3] === FRAME_MAGIC[3];

    if (!hasMagic) {
      const parsed = JSON.parse(textDecoder.decode(bytes)) as Header;
      return { header: parsed };
    }

    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const headerLen = view.getUint32(4, false);
    const headerEnd = 8 + headerLen;

    if (headerLen === 0 || headerEnd > bytes.byteLength) {
      return null;
    }

    const headerJson = textDecoder.decode(bytes.subarray(8, headerEnd));
    const header = JSON.parse(headerJson) as Header;

    const binary =
      headerEnd < bytes.byteLength ? toOwnedUint8View(bytes, headerEnd) : undefined;

    return { header, binary };
  } catch {
    return null;
  }
}
