// NetherStar Games — service worker.
// Caches the app shell for offline use, opens the right section from a notification,
// and checks for new GOAT deals and freebies when the browser allows background sync.

importScripts('./goat-more.js', './deals.js', './freebies.js');

const NS_SHELL = 'ns-shell-v5';
const NS_DATA = 'ns-data';
const scopeUrl = (path) => new URL(path, self.registration.scope).href;

const SHELL_FILES = [
  './',
  './index.html',
  './style.css',
  './app.js',
  './prices.js',
  './freebies.js',
  './goat-more.js',
  './deals.js',
  './pwa.js',
  './sfx.js',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/favicon-32.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(NS_SHELL)
      .then((cache) => cache.addAll(SHELL_FILES.map(scopeUrl)))
      .catch(() => {})
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('ns-') && k !== NS_SHELL && k !== NS_DATA).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // APIs and images go straight to the network.
  if (url.pathname.includes('/api/')) return;

  event.respondWith((async () => {
    try {
      const fresh = await fetch(req);
      if (fresh && fresh.ok) {
        const cache = await caches.open(NS_SHELL);
        cache.put(req, fresh.clone()).catch(() => {});
      }
      return fresh;
    } catch {
      const cached = await caches.match(req, { ignoreSearch: true });
      if (cached) return cached;
      if (req.mode === 'navigate') {
        const index = await caches.match(scopeUrl('index.html'));
        if (index) return index;
      }
      return new Response('You are offline. Connect to the internet and try again.', {
        status: 503,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      });
    }
  })());
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL((event.notification.data && event.notification.data.url) || './', self.registration.scope).href;
  event.waitUntil((async () => {
    const list = await clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of list) {
      if (client.url.startsWith(self.registration.scope)) {
        try { if ('navigate' in client) await client.navigate(target); } catch { /* keep current page */ }
        return client.focus();
      }
    }
    return clients.openWindow(target);
  })());
});

// ---------- Background check (periodic background sync, when the browser allows it) ----------

async function readSnapshot(name) {
  try {
    const cache = await caches.open(NS_DATA);
    const res = await cache.match(scopeUrl(`__${name}`));
    return res ? await res.json() : null;
  } catch { return null; }
}

async function writeSnapshot(name, ids) {
  try {
    const cache = await caches.open(NS_DATA);
    await cache.put(
      scopeUrl(`__${name}`),
      new Response(JSON.stringify({ ids, at: Date.now() }), { headers: { 'Content-Type': 'application/json' } }),
    );
  } catch { /* storage blocked */ }
}

function dollar(value) {
  return `$${(Number.isFinite(value) ? value : 0).toFixed(2)}`;
}

async function runBackgroundCheck() {
  const notes = [];

  try {
    const deals = await fetchGoatDeals(true);
    const ids = deals.map((d) => d.key);
    const prev = await readSnapshot('deals');
    await writeSnapshot('deals', ids);
    if (prev) {
      const seen = new Set(prev.ids);
      for (const d of deals.filter((x) => !seen.has(x.key)).slice(0, 3)) {
        notes.push({
          title: `${d.title} — ${d.savingsPct}% off`,
          body: `${d.store}: ${dollar(d.price)} (was ${dollar(d.retail)})`,
          tag: `ns-deal-${d.key}`,
          url: './?view=deals',
        });
      }
    }
  } catch { /* try freebies next */ }

  try {
    const list = await fetchFreebies(true);
    const ids = list.map((it) => String(it.id));
    const prev = await readSnapshot('freebies');
    await writeSnapshot('freebies', ids);
    if (prev) {
      const seen = new Set(prev.ids);
      for (const it of list.filter((x) => !seen.has(String(x.id))).slice(0, 3)) {
        const worth = it.worth > 0 ? ` — worth ${dollar(it.worth)}` : '';
        notes.push({
          title: `New freebie: ${it.title}`,
          body: `Free to keep${worth}. Tap to claim.`,
          tag: `ns-freebie-${it.id}`,
          url: './?view=freebies',
        });
      }
    }
  } catch { /* nothing to show */ }

  for (const note of notes.slice(0, 3)) {
    try {
      await self.registration.showNotification(note.title, {
        body: note.body,
        tag: note.tag,
        icon: scopeUrl('./icons/icon-192.png'),
        badge: scopeUrl('./icons/favicon-32.png'),
        data: { url: note.url },
      });
    } catch { /* notifications blocked */ }
  }
}

self.addEventListener('periodicsync', (event) => {
  if (event.tag === 'ns-check') event.waitUntil(runBackgroundCheck());
});
