// Bump VERSION when this file changes; old caches are dropped on activate.
const VERSION = 'local-1';
const SHELL = `shell-${VERSION}`;
const ASSETS = `assets-${VERSION}`;
const HASHED = ['/static/', '/assets/'];
const isHashed = (p) => HASHED.some((h) => p.includes(h));

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(SHELL).then((cache) => cache.addAll(['./', './manifest.json'])));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== SHELL && k !== ASSETS).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(SHELL).then((cache) => cache.put('./', copy));
          }
          return res;
        })
        .catch(() => caches.match('./')),
    );
    return;
  }

  if (isHashed(url.pathname)) {
    event.respondWith(
      caches.match(req).then((hit) => hit || fetch(req).then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(ASSETS).then((cache) => cache.put(req, copy));
        }
        return res;
      })),
    );
    return;
  }

  event.respondWith(fetch(req).catch(() => caches.match(req)));
});

// ---- Timer alerts (Web Push) ----
const IOS = /iPad|iPhone|iPod/.test(self.navigator.userAgent);
const ACTION_TITLES = { pause: 'Pausa', resume: 'Riprendi' };

self.addEventListener('push', (event) => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch { d = { title: 'FitBeat', body: event.data && event.data.text() }; }
  event.waitUntil((async () => {
    const tag = d.tag || 'fitbeat';
    if (d.close) {
      (await self.registration.getNotifications({ tag })).forEach((n) => n.close());
      if (!IOS) return; // iOS requires a visible notification for every push
    }
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const inApp = wins.some((c) => c.visibilityState === 'visible' && c.focused);
    // app on screen: the in-app timer already beeps/speaks (iOS must still show something)
    if (inApp && !IOS) return;
    await self.registration.showNotification(d.close ? 'Timer fermato' : (d.title || 'FitBeat'), {
      body: d.close ? '' : (d.body || ''), tag, renotify: !d.silent && !d.close, silent: !!d.silent || !!d.close,
      icon: '/icons/icon-192.png', badge: '/icons/icon-192.png', vibrate: d.silent ? undefined : [200, 100, 200],
      data: { url: '/allenamento' },
      actions: (d.actions || []).map((a) => ({ action: a, title: ACTION_TITLES[a] || a })),
    });
  })());
});

self.addEventListener('notificationclick', (event) => {
  const n = event.notification;
  event.waitUntil((async () => {
    if (event.action === 'pause' || event.action === 'resume') {
      try {
        await fetch('/api/timer/action', { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: event.action }) });
      } catch { /* offline */ }
      (await self.clients.matchAll({ type: 'window' })).forEach((c) => c.postMessage({ type: 'timer-sync' }));
      return;
    }
    n.close();
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const w = wins[0];
    if (w) { await w.focus(); w.postMessage({ type: 'timer-sync' }); return; }
    await self.clients.openWindow((n.data && n.data.url) || '/allenamento');
  })());
});
