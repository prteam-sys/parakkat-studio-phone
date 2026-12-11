/* keeps the app's own pages for opening when the network is slow; never stores films, notes or answers from the Studio. Shows the PC's own notifications (Web Push, sealed for this browser) */
var V = "pk-phone-6", SHELL = ["./", "./app.js", "./mailbox.js", "./style.css", "./icon-192.png"];
self.addEventListener("install", function (e) { e.waitUntil(caches.open(V).then(function (c) { return c.addAll(SHELL); }).then(function () { return self.skipWaiting(); })); });
self.addEventListener("activate", function (e) { e.waitUntil(caches.keys().then(function (ks) { return Promise.all(ks.filter(function (k) { return k !== V; }).map(function (k) { return caches.delete(k); })); }).then(function () { return self.clients.claim(); })); });
self.addEventListener("push", function (e) { var d = {}; try { d = e.data ? e.data.json() : {}; } catch (x) { d = {}; } e.waitUntil(self.registration.showNotification("Parakkat Studio", { body: String(d.text || "A film is ready").slice(0, 200), tag: "pk-ready", icon: "icon-192.png" })); });
self.addEventListener("notificationclick", function (e) { e.notification.close(); e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (cs) { return cs.length ? cs[0].focus() : self.clients.openWindow("./"); })); });
self.addEventListener("fetch", function (e) {
  var u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin || u.pathname.indexOf("/v/") !== -1 || u.pathname.indexOf("/api/") !== -1) return;
  e.respondWith(fetch(e.request, { cache: "no-cache" }).then(function (r) { if (r.ok) { var c = r.clone(); caches.open(V).then(function (x) { return x.put(e.request, c); }).catch(function () {}); } return r; }).catch(function () { return caches.match(e.request); }));
});
