import generateId from "./generateId";
import { SelectedFileEntry } from "../interfaces/call";

/**
 * Copies text to clipboard using modern Clipboard API with an execCommand fallback
 * so local HTTP/LAN sessions work seamlessly.
 */
export async function copyText(text: string): Promise<boolean> {
  if (typeof window === "undefined") return false;

  if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below
    }
  }

  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

/**
 * Triggers a browser download for a Blob and cleans up its Object URL afterward.
 */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename || "download";
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);

  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 30_000);
}

/**
 * Sanitizes incoming relative paths to prevent directory traversal when saving or zipping.
 */
export function sanitizeRelativePath(rawPath: string, fallbackName: string): string {
  const normalized = (rawPath || fallbackName || "file")
    .replace(/\\/g, "/")
    .split("/")
    .filter((segment) => segment && segment !== "." && segment !== "..")
    .join("/");

  return normalized || fallbackName || "file";
}

/**
 * Extracts a 6-digit peer ID from either a raw code ("123456") or an invite URL ("https://.../?peer=123456").
 */
export function parsePeerIdFromInput(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (/^\d{6}$/.test(trimmed)) {
    return Number(trimmed);
  }

  try {
    const url = new URL(trimmed);
    const peerParam = url.searchParams.get("peer");
    if (peerParam && /^\d{6}$/.test(peerParam.trim())) {
      return Number(peerParam.trim());
    }
  } catch {
    const match = trimmed.match(/[?&]peer=(\d{6})\b/);
    if (match) return Number(match[1]);
  }

  return null;
}

export function normalizeSelectedFiles(files: FileList | File[]): SelectedFileEntry[] {
  return Array.from(files).map((file) => {
    const rel =
      (file as File & { webkitRelativePath?: string }).webkitRelativePath ||
      file.name;
    return {
      id: generateId(),
      file,
      relativePath: sanitizeRelativePath(rel, file.name),
    };
  });
}

/**
 * Converts pasted clipboard files (including unnamed screenshots) into SelectedFileEntry items.
 */
export function normalizeClipboardFiles(data: DataTransfer | null): SelectedFileEntry[] {
  if (!data) return [];
  const collected: File[] = [];

  if (data.files && data.files.length > 0) {
    collected.push(...Array.from(data.files));
  } else if (data.items) {
    for (const item of Array.from(data.items)) {
      if (item.kind === "file") {
        const f = item.getAsFile();
        if (f) collected.push(f);
      }
    }
  }

  return collected.map((file, index) => {
    let name = file.name;
    if (!name || name === "image.png") {
      const ext = file.type?.split("/")[1]?.replace(/[^a-z0-9]/gi, "") || "png";
      const stamp = new Date().toISOString().slice(11, 19).replace(/:/g, "");
      const suffix = collected.length > 1 ? `-${index + 1}` : "";
      name = `pasted-${stamp}${suffix}.${ext}`;
    }

    const renamed =
      name === file.name
        ? file
        : new File([file], name, {
            type: file.type,
            lastModified: file.lastModified,
          });

    return {
      id: generateId(),
      file: renamed,
      relativePath: name,
    };
  });
}

type WebKitEntry = {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
  fullPath: string;
  file?: (success: (file: File) => void, error?: (err: unknown) => void) => void;
  createReader?: () => {
    readEntries: (
      success: (entries: WebKitEntry[]) => void,
      error?: (err: unknown) => void
    ) => void;
  };
};

async function readEntryRecursively(entry: WebKitEntry): Promise<SelectedFileEntry[]> {
  if (entry.isFile && entry.file) {
    return new Promise((resolve) => {
      entry.file!(
        (file) => {
          const cleanPath = sanitizeRelativePath(
            entry.fullPath.replace(/^\/+/, ""),
            file.name
          );
          resolve([
            {
              id: generateId(),
              file,
              relativePath: cleanPath,
            },
          ]);
        },
        () => resolve([])
      );
    });
  }

  if (entry.isDirectory && entry.createReader) {
    const reader = entry.createReader();
    const allEntries: WebKitEntry[] = [];

    const readBatch = (): Promise<WebKitEntry[]> =>
      new Promise((resolve) => {
        reader.readEntries(
          (batch) => resolve(batch),
          () => resolve([])
        );
      });

    while (true) {
      const batch = await readBatch();
      if (!batch.length) break;
      allEntries.push(...batch);
    }

    const nested = await Promise.all(allEntries.map(readEntryRecursively));
    return nested.flat();
  }

  return [];
}

/**
 * Extracts dropped files and folders recursively from a DataTransfer object.
 */
export async function extractFilesFromDataTransfer(
  dataTransfer: DataTransfer
): Promise<SelectedFileEntry[]> {
  const items = dataTransfer.items ? Array.from(dataTransfer.items) : [];
  const entries: WebKitEntry[] = [];
  for (const item of items) {
    const entry = (item.webkitGetAsEntry?.() ?? null) as WebKitEntry | null;
    if (entry) entries.push(entry);
  }

  if (entries.length > 0) {
    const results = await Promise.all(entries.map(readEntryRecursively));
    const flattened = results.flat();
    if (flattened.length > 0) {
      return flattened;
    }
  }

  return normalizeSelectedFiles(dataTransfer.files);
}

export type PreviewKind = "image" | "video" | "audio" | "pdf" | "text" | null;

const TEXT_EXT = /\.(txt|md|markdown|json|csv|tsv|log|xml|yml|yaml|ts|tsx|js|jsx|py|go|rs|css|html|sh|env|ini|conf)$/i;

export function getPreviewKind(
  mimeType: string,
  filename: string,
  size: number
): PreviewKind {
  const lower = (mimeType || "").toLowerCase();

  if (
    (lower.startsWith("image/") && !lower.includes("svg")) ||
    /\.(png|jpe?g|gif|webp|avif|bmp)$/i.test(filename)
  ) {
    return size <= 25 * 1024 * 1024 ? "image" : null;
  }

  if (lower.startsWith("video/") || /\.(mp4|webm|mov|m4v|ogg)$/i.test(filename)) {
    return size <= 100 * 1024 * 1024 ? "video" : null;
  }

  if (lower.startsWith("audio/") || /\.(mp3|wav|aac|flac|m4a|oga)$/i.test(filename)) {
    return size <= 50 * 1024 * 1024 ? "audio" : null;
  }

  if (lower === "application/pdf" || /\.pdf$/i.test(filename)) {
    return size <= 25 * 1024 * 1024 ? "pdf" : null;
  }

  if (
    lower.startsWith("text/") ||
    lower === "application/json" ||
    TEXT_EXT.test(filename)
  ) {
    return size <= 2 * 1024 * 1024 ? "text" : null;
  }

  return null;
}

export function isPreviewableImage(mimeType: string, filename: string): boolean {
  return getPreviewKind(mimeType, filename, 1) === "image";
}

/**
 * Returns a short, human-friendly OS + browser label (e.g. "Android · Chrome")
 * for nearby device discovery cards.
 */
export function getDeviceLabel(): string {
  if (typeof navigator === "undefined") return "Browser";
  const ua = navigator.userAgent || "";

  let os = "Device";
  if (/Android/i.test(ua)) os = "Android";
  else if (/iPhone/i.test(ua)) os = "iPhone";
  else if (/iPad/i.test(ua)) os = "iPad";
  else if (/Windows/i.test(ua)) os = "Windows";
  else if (/Mac OS X|Macintosh/i.test(ua)) os = "macOS";
  else if (/Linux/i.test(ua)) os = "Linux";

  let browser = "";
  if (/Edg\//i.test(ua)) browser = "Edge";
  else if (/OPR\//i.test(ua)) browser = "Opera";
  else if (/Chrome\//i.test(ua) && !/Edg\//i.test(ua)) browser = "Chrome";
  else if (/Firefox\//i.test(ua)) browser = "Firefox";
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = "Safari";

  return browser ? `${os} · ${browser}` : os;
}

export interface ClipboardPayload {
  entries: SelectedFileEntry[];
  text: string | null;
  error?: "unavailable" | "denied" | "empty";
}

/**
 * Reads copied images/files or text from the async Clipboard API for one-tap mobile/desktop pasting.
 */
export async function readClipboardPayload(): Promise<ClipboardPayload> {
  if (typeof window === "undefined" || !navigator.clipboard) {
    return { entries: [], text: null, error: "unavailable" };
  }

  const stamp = new Date().toISOString().slice(11, 19).replace(/:/g, "");

  if (typeof navigator.clipboard.read === "function") {
    try {
      const items = await navigator.clipboard.read();
      const files: File[] = [];
      let textValue: string | null = null;

      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        const fileType = item.types.find(
          (t) =>
            t.startsWith("image/") ||
            t.startsWith("audio/") ||
            t.startsWith("video/") ||
            t === "application/pdf"
        );
        if (fileType) {
          const blob = await item.getType(fileType);
          const ext =
            fileType.split("/")[1]?.replace(/[^a-z0-9]/gi, "") || "png";
          const suffix = items.length > 1 ? `-${i + 1}` : "";
          files.push(
            new File([blob], `pasted-${stamp}${suffix}.${ext}`, {
              type: fileType,
            })
          );
          continue;
        }

        if (!textValue && item.types.includes("text/plain")) {
          const textBlob = await item.getType("text/plain");
          const rawText = (await textBlob.text()).trim();
          if (rawText) textValue = rawText;
        }
      }

      if (files.length > 0 || textValue) {
        return {
          entries: files.length > 0 ? normalizeSelectedFiles(files) : [],
          text: textValue,
        };
      }
      return { entries: [], text: null, error: "empty" };
    } catch (err) {
      // Fall back to readText() when clipboard.read() is blocked/unsupported
      if (err instanceof DOMException && err.name === "NotAllowedError") {
        // Still try readText in case only binary read was restricted
      }
    }
  }

  if (typeof navigator.clipboard.readText === "function") {
    try {
      const rawText = (await navigator.clipboard.readText()).trim();
      if (!rawText) return { entries: [], text: null, error: "empty" };
      return { entries: [], text: rawText };
    } catch (err) {
      if (err instanceof DOMException && err.name === "NotAllowedError") {
        return { entries: [], text: null, error: "denied" };
      }
      return { entries: [], text: null, error: "unavailable" };
    }
  }

  return { entries: [], text: null, error: "unavailable" };
}
