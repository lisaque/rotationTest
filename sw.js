// Shows notifications while the app is closed. Nothing is cached, so the app is always the latest version.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
// GitHub Pages lets phones reuse a file for 10 minutes. Ask whether it changed every time instead,
// so an installed app never runs an old version. Other sites are left alone.
self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET" || new URL(e.request.url).origin !== self.location.origin) return;
  e.respondWith(fetch(e.request.url, { cache: "no-cache", credentials: "same-origin" }).catch(() => fetch(e.request)));
});
self.addEventListener("push", (e) => {
  let n = {};
  try { n = e.data.json(); } catch { /* still show something: phones require it */ }
  e.waitUntil(self.registration.showNotification(n.title || "The set has changed", { body: n.body || "", icon: "icons/icon-192.png", badge: "icons/badge.png", data: { day: n.day || "" }, ...(n.tag ? { tag: String(n.tag), renotify: true } : {}) }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const day = /^\d{4}-\d{2}-\d{2}$/.test(e.notification.data?.day) ? `#${e.notification.data.day}` : "";
  const target = new URL(`./${day}`, self.registration.scope).href;
  e.waitUntil((async () => {
    const [open] = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    if (!open) return self.clients.openWindow(target);
    open.postMessage({ day: day.slice(1) });
    await open.focus().catch(() => {});
  })());
});
