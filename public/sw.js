const SHARE_CACHE = "filesfi-share-target";

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);

  if (url.pathname === "/share-target" && event.request.method === "POST") {
    event.respondWith(
      (async () => {
        try {
          const formData = await event.request.formData();
          const cache = await caches.open(SHARE_CACHE);

          const existingKeys = await cache.keys();
          await Promise.all(existingKeys.map((k) => cache.delete(k)));

          const files = formData.getAll("files");
          let fileCount = 0;

          for (const item of files) {
            if (item && typeof item === "object" && "arrayBuffer" in item) {
              const name = encodeURIComponent(item.name || `shared-${fileCount}`);
              await cache.put(
                `/shared-cache/${fileCount}-${name}`,
                new Response(item, {
                  headers: {
                    "Content-Type": item.type || "application/octet-stream",
                  },
                })
              );
              fileCount += 1;
            }
          }

          const title = formData.get("title");
          const text = formData.get("text");
          const sharedUrl = formData.get("url");

          if (title || text || sharedUrl) {
            await cache.put(
              "/shared-cache/meta.json",
              new Response(
                JSON.stringify({ title, text, url: sharedUrl }),
                { headers: { "Content-Type": "application/json" } }
              )
            );
          }
        } catch {
          // Ignore malformed share target form data
        }

        return Response.redirect("/?shared=1", 303);
      })()
    );
  }
});
