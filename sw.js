// Service Worker des Chef-Kalenders.
// Scope: nur dieser Ordner (/chef-kalender/). Cache-Namen beginnen mit "chefkalender-",
// damit nie Caches anderer Apps unter derselben Domain angefasst werden.
const VERSION = 'chefkalender-v1.4.0';
const CORE = [
  './', './index.html', './manifest.webmanifest', './icons/icon.svg', './icons/icon-192.png', './icons/icon-512.png',
  './css/app.css', './css/print.css',
  './css/views/dashboard.css', './css/views/planner.css', './css/views/calendar.css', './css/views/staffing.css', './css/views/staff.css',
  './css/views/accounts.css', './css/views/duties.css', './css/views/events.css', './css/views/settings.css', './css/views/tools.css', './css/views/onboarding.css', './css/views/lock.css',
  './js/app.js', './js/core/dates.js', './js/core/holidays.js', './js/core/model.js', './js/core/engine.js', './js/core/store.js', './js/core/xlsx-import.js', './js/core/zip.js', './js/core/demo.js', './js/core/crypto.js', './js/core/dutycomp.js', './js/core/duration.js',
  './js/ui/dom.js', './js/ui/common.js',
  './js/views/dashboard.js', './js/views/planner.js', './js/views/calendar.js', './js/views/staffing.js', './js/views/staff.js', './js/views/accounts.js',
  './js/views/duties.js', './js/views/events.js', './js/views/settings.js', './js/views/tools.js', './js/views/onboarding.js', './js/views/lock.js', './js/views/folder.js',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(CORE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('chefkalender-') && k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Netzwerk zuerst (immer aktuell), bei Offline aus dem Cache.
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  const scopePath = new URL(self.registration.scope).pathname;
  if (!url.pathname.startsWith(scopePath)) return; // fremde Apps nie bedienen
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(e.request, copy)); }
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match('./index.html')))
  );
});
