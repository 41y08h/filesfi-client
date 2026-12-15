const FRAME_MAGIC = [0x46, 0x46, 0x49, 0x31]; // "FFI1"
const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

export interface DecodedFrame<Header extends Record<string, unknown>> {
  header: Header;
  binary?: Uint8Array;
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
): Uint8Array {
  const headerBytes = textEncoder.encode(JSON.stringify(header));
  const payloadLen = binary ? binary.byteLength : 0;
  const frame = new Uint8Array(8 + headerBytes.length + payloadLen);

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
 * Decodes an incoming WebRTC data channel message into header + optional binary slice.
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

    // Copy binary slice so its ArrayBuffer is owned and safely transferable to a Worker
    const binary =
      headerEnd < bytes.byteLength ? bytes.slice(headerEnd) : undefined;

    return { header, binary };
  } catch {
    return null;
  }
}
