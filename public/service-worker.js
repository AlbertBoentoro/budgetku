// Only the static, non-personal offline page is cached. Never cache HTML
// responses from authenticated routes, API responses, or RSC payloads.
const OFFLINE_CACHE = "budgetku-offline-v1";
const OFFLINE_URL = "/offline.html";
self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(OFFLINE_CACHE).then((cache) => cache.add(
    new Request(OFFLINE_URL, { cache: "reload", credentials: "omit" })
  )));
});
self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys
    .filter((key) => key.startsWith("budgetku-offline-") && key !== OFFLINE_CACHE)
    .map((key) => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET" || request.mode !== "navigate" ||
      new URL(request.url).origin !== self.location.origin) return;
  event.respondWith(fetch(request).catch(async () => {
    const cache = await caches.open(OFFLINE_CACHE);
    return (await cache.match(OFFLINE_URL)) || new Response(
      "Budgetku: Koneksi terputus. Sambungkan internet dan coba lagi.",
      { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" } }
    );
  }));
});

self.addEventListener("push", (event) => {
  if (!event.data) return;

  const payload = event.data.json();
  const title = payload.title || "Budgetku";
  const options = {
    body: payload.body || "Jangan lupa mencatat transaksi hari ini.",
    icon: "/icons/icon-192.png",
    badge: "/icons/icon-192.png",
    data: { url: payload.url || "/transactions/new" },
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const path = event.notification.data?.url;
  const safePath =
    typeof path === "string" && path.startsWith("/") && !path.startsWith("//")
      ? path
      : "/transactions";
  let target = new URL(safePath, self.location.origin);
  if (target.origin !== self.location.origin) target = new URL("/transactions", self.location.origin);

  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((clients) => {
        const existing = clients.find((client) =>
          new URL(client.url).origin === self.location.origin,
        );
        if (existing) {
          return existing.navigate(target.href).then(() => existing.focus());
        }
        return self.clients.openWindow(target.href);
      }),
  );
});
