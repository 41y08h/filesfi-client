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
    // Not a full URL; try matching ?peer=XXXXXX in partial string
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

    // readEntries returns at most 100 entries per batch in Chromium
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

export function isPreviewableImage(mimeType: string, filename: string): boolean {
  if (mimeType && mimeType.startsWith("image/")) {
    return !mimeType.includes("svg");
  }
  return /\.(png|jpe?g|gif|webp|avif|bmp)$/i.test(filename);
}
