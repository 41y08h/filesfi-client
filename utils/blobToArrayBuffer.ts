export default async function blobToArrayBuffer(
  blob: Blob
): Promise<ArrayBuffer> {
  if (typeof blob.arrayBuffer === "function") {
    return blob.arrayBuffer();
  }

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener("load", (event) => {
      resolve(event.target?.result as ArrayBuffer);
    });
    reader.addEventListener("error", (ev) => reject(ev.target?.error));
    reader.readAsArrayBuffer(blob);
  });
}
