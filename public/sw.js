/* Career Hub service worker: push notifications only (no offline caching). */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let data = { title: "Career Hub", body: "", url: "/notifications" };
  try {
    data = { ...data, ...event.data.json() };
  } catch {
    // Not JSON: show the default.
  }
  event.waitUntil(
    self.registration.showNotification(data.title, { body: data.body, tag: data.tag, icon: "/icon-192.png", data: { url: data.url } }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || "/notifications", self.location.origin);
  if (url.origin !== self.location.origin) return; // only ever open Career Hub itself
  event.waitUntil(
    self.clients.matchAll({ type: "window" }).then(async (wins) => {
      try {
        if (wins[0]) {
          await wins[0].navigate(url.href);
          return await wins[0].focus();
        }
      } catch {
        // That window can't be steered from here: open a new one.
      }
      return self.clients.openWindow(url.href);
    }),
  );
});
