const files = new Map();

self.addEventListener("message", (event) => {
  const { type, payload } = event.data || {};

  if (type === "initFile") {
    const { fileId, mimeType, name } = payload;
    files.set(fileId, {
      chunks: [],
      mimeType: mimeType || "application/octet-stream",
      name: name || "download",
    });
  } else if (type === "fileChunk") {
    const { fileId, chunk } = payload;
    let entry = files.get(fileId);
    if (!entry) {
      entry = {
        chunks: [],
        mimeType: "application/octet-stream",
        name: "download",
      };
      files.set(fileId, entry);
    }
    if (chunk && chunk.byteLength > 0) {
      entry.chunks.push(chunk);
    }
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
