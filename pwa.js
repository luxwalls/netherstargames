// NetherStar Games — installable app support (PWA) and deal alerts.
// Alerts use the browser Notification API. Nothing is sent to a server.
// On Android/Chrome the installed app can also check for new deals in the background.

window.NSAlerts = (() => {
  const KEY = 'netherstar_alerts';
  const SNAP_DEALS = 'netherstar_seen_deals';
  const SNAP_FREEBIES = 'netherstar_seen_freebies';
  let enabled = false;
  try { enabled = localStorage.getItem(KEY) === 'on'; } catch { /* storage blocked */ }

  const hasNotification = typeof window !== 'undefined' && 'Notification' in window;
  const hasSw = typeof navigator !== 'undefined' && 'serviceWorker' in navigator;

  function asset(path) {
    try { return new URL(path, document.baseURI).href; } catch { return path; }
  }

  function readSnap(key) {
    try {
      const value = JSON.parse(localStorage.getItem(key) || 'null');
      return value && Array.isArray(value.ids) ? value : null;
    } catch { return null; }
  }

  function writeSnap(key, ids) {
    try { localStorage.setItem(key, JSON.stringify({ ids, at: Date.now() })); } catch { /* storage blocked */ }
  }

  function dollar(value) {
    return `$${(Number.isFinite(value) ? value : 0).toFixed(2)}`;
  }

  function canNotify() {
    return enabled && hasNotification && Notification.permission === 'granted';
  }

  function show(title, body, tag, url) {
    if (!canNotify()) return;
    const options = {
      body,
      tag,
      icon: asset('./icons/icon-192.png'),
      badge: asset('./icons/favicon-32.png'),
      data: { url },
    };
    if (hasSw) {
      navigator.serviceWorker.ready
        .then((reg) => reg.showNotification(title, options))
        .catch(() => {
          try { new Notification(title, options); } catch { /* blocked */ }
        });
    } else {
      try { new Notification(title, options); } catch { /* blocked */ }
    }
  }

  // Compares current GOAT deals with the last list. Calls show() for each new deal.
  function checkDeals(list) {
    const items = Array.isArray(list) ? list : [];
    const ids = items.map((d) => d.key);
    const prev = readSnap(SNAP_DEALS);
    writeSnap(SNAP_DEALS, ids);
    if (!prev) return [];
    const seen = new Set(prev.ids);
    const fresh = items.filter((d) => !seen.has(d.key));
    for (const d of fresh.slice(0, 3)) {
      show(
        `${d.title} — ${d.savingsPct}% off`,
        `${d.store}: ${dollar(d.price)} (was ${dollar(d.retail)})`,
        `ns-deal-${d.key}`,
        './?view=deals',
      );
    }
    return fresh;
  }

  // Compares current freebies with the last list. Calls show() for each new freebie.
  function checkFreebies(list) {
    const items = Array.isArray(list) ? list : [];
    const ids = items.map((it) => String(it.id));
    const prev = readSnap(SNAP_FREEBIES);
    writeSnap(SNAP_FREEBIES, ids);
    if (!prev) return [];
    const seen = new Set(prev.ids);
    const fresh = items.filter((it) => !seen.has(String(it.id)));
    for (const it of fresh.slice(0, 3)) {
      const worth = it.worth > 0 ? ` — worth ${dollar(it.worth)}` : '';
      show(`New freebie: ${it.title}`, `Free to keep${worth}. Tap to claim.`, `ns-freebie-${it.id}`, './?view=freebies');
    }
    return fresh;
  }

  function registerBackground() {
    if (!hasSw) return;
    navigator.serviceWorker.ready
      .then((reg) => {
        if (reg.periodicSync && reg.periodicSync.register) {
          reg.periodicSync.register('ns-check', { minInterval: 60 * 60 * 1000 }).catch(() => {});
        }
      })
      .catch(() => {});
  }

  function clearBackground() {
    if (!hasSw) return;
    navigator.serviceWorker.ready
      .then((reg) => {
        if (reg.periodicSync && reg.periodicSync.unregister) {
          reg.periodicSync.unregister('ns-check').catch(() => {});
        }
        return reg.getNotifications ? reg.getNotifications() : [];
      })
      .then((notes) => { if (Array.isArray(notes)) notes.forEach((n) => n.close()); })
      .catch(() => {});
  }

  function save() {
    try { localStorage.setItem(KEY, enabled ? 'on' : 'off'); } catch { /* storage blocked */ }
  }

  async function enable() {
    if (!hasNotification) {
      throw new Error('This browser does not support alerts. On iPhone, add this page to your Home Screen first.');
    }
    let perm = Notification.permission;
    if (perm === 'default') perm = await Notification.requestPermission();
    if (perm !== 'granted') {
      throw new Error('Alerts are blocked. Allow notifications for this site in your browser settings.');
    }
    enabled = true;
    save();
    registerBackground();
    return true;
  }

  function disable() {
    enabled = false;
    save();
    clearBackground();
  }

  async function init() {
    if (hasSw) {
      try { await navigator.serviceWorker.register('./sw.js'); } catch { /* SW blocked */ }
    }
    if (enabled && (!hasNotification || Notification.permission !== 'granted')) {
      enabled = false;
      save();
    }
    if (enabled) registerBackground();
  }

  return {
    init,
    enable,
    disable,
    checkDeals,
    checkFreebies,
    get enabled() { return enabled; },
    get canNotify() { return canNotify(); },
    get permission() { return hasNotification ? Notification.permission : 'unsupported'; },
    get supported() { return hasNotification && hasSw; },
  };
})();

// "Install app" button. The browser shows its own install prompt.
window.NSInstall = (() => {
  let promptEvent = null;

  function isStandalone() {
    return (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches)
      || window.navigator.standalone === true;
  }

  function update() {
    const btn = document.getElementById('install-btn');
    if (btn) btn.hidden = !promptEvent || isStandalone();
  }

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    promptEvent = e;
    update();
  });
  window.addEventListener('appinstalled', () => {
    promptEvent = null;
    update();
  });

  async function install() {
    if (!promptEvent) return false;
    const ev = promptEvent;
    promptEvent = null;
    ev.prompt();
    try { await ev.userChoice; } catch { /* ignore */ }
    update();
    return true;
  }

  return { install, update, canInstall: () => Boolean(promptEvent) && !isStandalone() };
})();

// Innovations section. Kept in its own file so the store code stays small.
(() => {
  if (document.querySelector('script[data-ns-innovations]')) return;
  const script = document.createElement('script');
  script.src = './innovations.js';
  script.dataset.nsInnovations = '';
  document.body.appendChild(script);
})();
