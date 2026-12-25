const $ = (id) => document.getElementById(id);

// When the page is not served by the Worker itself (GitHub Pages or a custom domain),
// API calls go to the hosted Worker backend.
const WORKER_ORIGIN = 'https://epic-library-viewer-9vboj0-preview.freebuff.site';
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);
const API_BASE = (location.hostname.endsWith('.freebuff.site') || LOCAL_HOSTS.has(location.hostname))
  ? ''
  : WORKER_ORIGIN;

const PLATFORMS = {
  epic: { name: 'Epic Games', short: 'EPIC', letter: 'E', preferStore: '25' },
  steam: { name: 'Steam', short: 'STEAM', letter: 'S', preferStore: '1' },
  gog: { name: 'GOG', short: 'GOG', letter: 'G', preferStore: '7' },
};

const TYPE_LABELS = {
  game: 'Base game',
  addon: 'Add-on / DLC',
  deluxe: 'Deluxe edition',
  early: 'Early access',
  other: 'Other',
};

const state = {
  view: 'login',
  provider: 'epic',
  sessions: { epic: null, steam: null, gog: null },
  items: [],
  itemMap: new Map(),
  cards: new Map(),
  prices: {},
  busy: false,
  statsSig: '',
  entering: false,
  query: '',
  platformFilter: 'all',
  typeFilter: 'all',
  sort: 'title',
  freebies: {
    list: [],
    loaded: false,
    loading: false,
    entering: false,
    sig: '',
    query: '',
    platformFilter: 'all',
    typeFilter: 'all',
    sort: 'ending',
  },
};

// ---------- Small helpers ----------

async function api(path, options = {}) {
  const headers = {};
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  if (options.token) headers['Authorization'] = `Bearer ${options.token}`;
  const res = await fetch(API_BASE + path, {
    method: options.method || (options.body !== undefined ? 'POST' : 'GET'),
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  let data = {};
  try { data = await res.json(); } catch { /* empty body */ }
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function money(value) {
  return `$${(Number.isFinite(value) ? value : 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function priceLabel(value) {
  if (!Number.isFinite(value)) return '—';
  return value <= 0 ? 'Free' : money(value);
}

function shortDate(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso).slice(0, 10);
  return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

function playSfx(name) {
  if (window.SFX) SFX.play(name);
}

function debounce(fn, wait) {
  let timer = 0;
  return function debounced(...args) {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), wait);
  };
}

function toast(message, kind = 'info') {
  const wrap = $('toasts');
  const node = el('div', `toast toast-${kind}`, message);
  wrap.appendChild(node);
  while (wrap.children.length > 3) wrap.firstElementChild.remove();
  setTimeout(() => {
    node.classList.add('out');
    setTimeout(() => node.remove(), 320);
  }, 3400);
}

function setStatus(message) {
  $('price-status').textContent = message;
}

function setProgress(show, ratio) {
  const box = $('progress');
  box.hidden = !show;
  if (show) $('progress-bar').style.width = `${Math.max(2, Math.min(100, Math.round(ratio * 100)))}%`;
}

function showError(platform, message) {
  const box = $(`${platform}-error`);
  if (!box) return;
  box.textContent = message;
  box.hidden = false;
}

function hideError(platform) {
  const box = $(`${platform}-error`);
  if (!box) return;
  box.hidden = true;
  box.textContent = '';
}

function animateValue(node, to, formatter) {
  const prev = node.dataset.v !== undefined ? Number(node.dataset.v) : null;
  node.dataset.v = String(to);
  const write = (v) => { node.textContent = formatter ? formatter(v) : String(v); };
  if (!Number.isFinite(to)) { write(to); return; }
  if (prev === to) { write(to); return; }
  const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduced) { write(to); return; }
  const from = prev === null ? 0 : prev;
  const start = performance.now();
  const dur = 600;
  function frame(now) {
    const t = Math.min(1, (now - start) / dur);
    const eased = 1 - Math.pow(1 - t, 3);
    write(from + (to - from) * eased);
    if (t < 1) requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

function syncItems() {
  state.itemMap = new Map(state.items.map((it) => [it.key, it]));
}

// ---------- Views + provider tabs ----------

function hasSessions() {
  return Object.values(state.sessions).some(Boolean);
}

function updateProviderStates() {
  for (const platform of Object.keys(PLATFORMS)) {
    const session = state.sessions[platform];
    const label = $(`state-${platform}`);
    if (label) label.textContent = session ? `Connected as ${session.account ? session.account.displayName : 'player'}` : 'Not connected';
    const btn = document.querySelector(`.provider[data-provider="${platform}"]`);
    if (btn) btn.classList.toggle('connected', Boolean(session));
  }
}

function updateAccountBar() {
  const names = [];
  for (const platform of Object.keys(PLATFORMS)) {
    const session = state.sessions[platform];
    if (session) names.push(`${PLATFORMS[platform].name}: ${session.account ? session.account.displayName : 'player'}`);
  }
  $('account-name').textContent = names.join(' · ');
}

function showLoginScreen() {
  state.view = 'login';
  $('login-view').hidden = false;
  $('library-view').hidden = true;
  $('freebies-view').hidden = true;
  $('tab-library').classList.add('active');
  $('tab-freebies').classList.remove('active');
  $('account-bar').hidden = !hasSessions();
  updateProviderStates();
  updateAccountBar();
}

function setView(view) {
  if (view === 'library' && !hasSessions()) {
    showLoginScreen();
    return;
  }
  state.view = view;
  $('login-view').hidden = true;
  $('library-view').hidden = view !== 'library';
  $('freebies-view').hidden = view !== 'freebies';
  $('tab-library').classList.toggle('active', view === 'library');
  $('tab-freebies').classList.toggle('active', view === 'freebies');
  $('account-bar').hidden = !hasSessions();
  if (view === 'library') {
    renderConnections();
    renderLibrary();
  } else {
    ensureFreebies();
    renderFreebies();
  }
  window.scrollTo(0, 0);
}

function selectProvider(platform) {
  state.provider = platform;
  document.querySelectorAll('.provider').forEach((b) => b.classList.toggle('active', b.dataset.provider === platform));
  document.querySelectorAll('.provider-panel').forEach((p) => { p.hidden = p.id !== `panel-${platform}`; });
  hideError(platform);
}

// ---------- Platform loading ----------

async function loadEpicItems(session) {
  const lib = await api('/api/library', { token: session.token });
  const records = Array.isArray(lib.records) ? lib.records : [];

  const byNamespace = new Map();
  for (const rec of records) {
    if (!byNamespace.has(rec.namespace)) byNamespace.set(rec.namespace, []);
    byNamespace.get(rec.namespace).push(rec.catalogItemId);
  }
  const groups = [];
  for (const [namespace, ids] of byNamespace) {
    const unique = [...new Set(ids)];
    for (let i = 0; i < unique.length; i += 25) {
      groups.push({ namespace, ids: unique.slice(i, i + 25) });
    }
  }

  const meta = {};
  const CATALOG_BATCH = 10;
  let done = 0;
  for (let i = 0; i < groups.length; i += CATALOG_BATCH) {
    const batch = groups.slice(i, i + CATALOG_BATCH);
    const batchIds = batch.reduce((n, g) => n + g.ids.length, 0);
    setStatus(`Found ${records.length} Epic items. Loading game details... ${Math.min(done, records.length)} of ${records.length}`);
    setProgress(true, 0.04 + 0.5 * (done / Math.max(1, records.length)));
    const data = await api('/api/catalog', { token: session.token, body: { groups: batch } });
    Object.assign(meta, data.items || {});
    done += batchIds;
  }

  return records.map((rec) => {
    const m = meta[`${rec.namespace}|${rec.catalogItemId}`] || {};
    const title = m.title || rec.appName || 'Unknown item';
    const kind = m.kind || 'game';
    return {
      key: `epic|${rec.namespace}|${rec.catalogItemId}`,
      platform: 'epic',
      title,
      developer: m.developer || null,
      releaseDate: m.releaseDate || null,
      image: m.image || null,
      kind,
      type: kind === 'add-on' ? 'addon' : classifyTitle(title),
      acquisitionDate: rec.acquisitionDate || null,
      playtime: 0,
    };
  });
}

async function loadSteamItems(session) {
  const data = await api('/api/steam/library', { body: { key: session.key, steamId: session.steamId } });
  if (data.account) {
    session.account = data.account;
    if (data.account.steamId) session.steamId = data.account.steamId;
  }
  updateAccountBar();
  updateProviderStates();
  return (Array.isArray(data.items) ? data.items : []).map((it) => ({
    ...it,
    platform: 'steam',
    kind: it.kind || 'game',
    type: it.kind === 'add-on' ? 'addon' : classifyTitle(it.title),
  }));
}

async function loadGogItems(session) {
  const data = await api('/api/gog/library', { token: session.token });
  if (data.truncated) toast('Your GOG library is very large. The first 2000 items are shown.', 'warn');
  return (Array.isArray(data.items) ? data.items : []).map((it) => ({
    ...it,
    platform: 'gog',
    kind: it.kind || 'game',
    type: it.kind === 'add-on' ? 'addon' : classifyTitle(it.title),
  }));
}

function enterLibraryView() {
  state.view = 'library';
  $('login-view').hidden = true;
  $('freebies-view').hidden = true;
  $('library-view').hidden = false;
  $('tab-library').classList.add('active');
  $('tab-freebies').classList.remove('active');
  $('account-bar').hidden = !hasSessions();
}

async function loadPlatform(platform, options = {}) {
  const session = state.sessions[platform];
  if (!session) return;
  if (state.busy) {
    toast('Wait for the current load to finish.', 'warn');
    return;
  }
  state.busy = true;
  const prevItems = state.items.filter((it) => it.platform === platform);
  const prevPrices = {};
  for (const key of Object.keys(state.prices)) if (key.startsWith(`${platform}|`)) prevPrices[key] = state.prices[key];

  state.items = state.items.filter((it) => it.platform !== platform);
  for (const key of Object.keys(state.prices)) if (key.startsWith(`${platform}|`)) delete state.prices[key];
  enterLibraryView();
  updateAccountBar();
  updateProviderStates();
  syncItems();
  renderConnections();
  setStatus(`Loading your ${PLATFORMS[platform].name} library...`);
  setProgress(true, 0.03);
  renderLibrary();

  try {
    let items;
    if (platform === 'epic') items = await loadEpicItems(session);
    else if (platform === 'steam') items = await loadSteamItems(session);
    else items = await loadGogItems(session);

    const oldKeys = new Set(state.cards.keys());
    state.items.push(...items);
    state.items.sort((a, b) => a.title.localeCompare(b.title));
    syncItems();
    state.entering = true;
    renderConnections();
    renderLibrary();
    await loadPricesFor(items, Boolean(options.force));
    if (oldKeys.size === 0) state.entering = false;
  } catch (err) {
    state.items.push(...prevItems);
    state.items.sort((a, b) => a.title.localeCompare(b.title));
    Object.assign(state.prices, prevPrices);
    syncItems();
    if (err.status === 401) {
      delete state.sessions[platform];
      playSfx('error');
      if (!hasSessions()) {
        state.items = [];
        state.prices = {};
        state.statsSig = '';
        state.cards.clear();
        syncItems();
        showLoginScreen();
        selectProvider(platform);
        showError(platform, err.message);
        toast(err.message, 'error');
        return;
      }
      hideError(platform);
      showError(platform, err.message);
      toast(err.message, 'error');
    } else {
      toast(err.message, 'error');
      playSfx('error');
    }
    renderConnections();
    renderLibrary();
  } finally {
    state.busy = false;
    setProgress(false, 0);
    if (state.view === 'library') renderLibrary();
  }
}

// Price lookups run in a small worker pool. Finished prices update their own card only,
// so the grid is not rebuilt over and over while prices load.
async function loadPricesFor(items, force) {
  if (items.length === 0) return;
  const targets = items.filter((it) => force || !(it.key in state.prices));
  if (targets.length === 0) return;

  const byNorm = new Map();
  for (const it of targets) {
    const n = normTitle(it.title);
    if (!n) { state.prices[it.key] = null; continue; }
    if (!byNorm.has(n)) byNorm.set(n, []);
    byNorm.get(n).push(it);
  }
  const groups = [...byNorm.values()];
  if (groups.length === 0) return;

  let done = 0;
  let next = 0;
  setStatus(`Matching store prices... 0 of ${groups.length}`);
  setProgress(true, 0.08);

  async function worker() {
    while (true) {
      const i = next++;
      if (i >= groups.length) return;
      const group = groups[i];
      try {
        const first = await lookupPrice(group[0].title, { force: Boolean(force), prefer: PLATFORMS[group[0].platform].preferStore });
        if (first && first.error) {
          for (const t of group) state.prices[t.key] = first;
        } else {
          state.prices[group[0].key] = first;
          for (let k = 1; k < group.length; k++) {
            const t = group[k];
            state.prices[t.key] = await lookupPrice(t.title, { prefer: PLATFORMS[t.platform].preferStore });
          }
        }
      } catch {
        for (const t of group) state.prices[t.key] = null;
      }
      done += 1;
      setProgress(true, 0.08 + 0.92 * (done / groups.length));
      setStatus(`Matching store prices... ${done} of ${groups.length}`);
      queuePriceUpdate(group.map((t) => t.key));
    }
  }

  await Promise.all(Array.from({ length: Math.min(4, groups.length) }, worker));
  setProgress(false, 1);

  const priced = state.items.filter((it) => {
    const p = state.prices[it.key];
    return p && !p.error;
  }).length;
  const failed = state.items.filter((it) => state.prices[it.key] && state.prices[it.key].error).length;
  let msg = `${state.items.length} items loaded. Found a store price for ${priced} of them. Prices are in USD.`;
  if (failed > 0) msg += ` ${failed} price lookups timed out. Tap Refresh to try again.`;
  setStatus(msg);
  state.entering = false;
  if (state.view === 'library') renderLibrary();
}

// Updates prices on visible cards in one animation frame. No full re-render.
const pendingPrices = new Set();
let priceFrame = 0;
let lastStatsAt = 0;

function queuePriceUpdate(keys) {
  for (const key of keys) pendingPrices.add(key);
  if (priceFrame) return;
  priceFrame = requestAnimationFrame(() => {
    priceFrame = 0;
    const list = [...pendingPrices];
    pendingPrices.clear();
    if (state.view !== 'library') return;
    for (const key of list) {
      const item = state.itemMap.get(key);
      if (item) updateCardPrice(item);
    }
    const now = performance.now();
    if (now - lastStatsAt > 250) {
      lastStatsAt = now;
      renderStats();
    }
  });
}

// ---------- Connections ----------

function removePlatform(platform) {
  const session = state.sessions[platform];
  if (!session) return;
  delete state.sessions[platform];
  state.items = state.items.filter((it) => it.platform !== platform);
  for (const key of Object.keys(state.prices)) if (key.startsWith(`${platform}|`)) delete state.prices[key];
  for (const key of [...state.cards.keys()]) if (key.startsWith(`${platform}|`)) state.cards.delete(key);
  state.statsSig = '';
  syncItems();
  playSfx('click');
  toast(`${PLATFORMS[platform].name} disconnected.`, 'ok');
  hideError(platform);
  if (!hasSessions()) {
    state.items = [];
    state.prices = {};
    state.cards.clear();
    syncItems();
    showLoginScreen();
    selectProvider(platform);
  } else {
    renderConnections();
    renderLibrary();
  }
}

function renderConnections() {
  const box = $('connections');
  box.replaceChildren();
  let any = false;
  for (const platform of Object.keys(PLATFORMS)) {
    const session = state.sessions[platform];
    if (!session) continue;
    any = true;
    const chip = el('div', 'conn');
    chip.appendChild(el('span', `conn-icon prov-${platform}`, PLATFORMS[platform].letter));

    const info = el('div', 'conn-info');
    info.appendChild(el('span', 'conn-name', PLATFORMS[platform].name));
    info.appendChild(el('span', 'conn-acct', session.account ? session.account.displayName : ''));
    chip.appendChild(info);

    const refresh = document.createElement('button');
    refresh.type = 'button';
    refresh.className = 'conn-btn';
    refresh.dataset.refresh = platform;
    refresh.title = `Refresh ${PLATFORMS[platform].name}`;
    refresh.setAttribute('aria-label', `Refresh ${PLATFORMS[platform].name}`);
    refresh.textContent = '↻';
    chip.appendChild(refresh);

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'conn-btn conn-remove';
    remove.dataset.disconnect = platform;
    remove.title = `Disconnect ${PLATFORMS[platform].name}`;
    remove.setAttribute('aria-label', `Disconnect ${PLATFORMS[platform].name}`);
    remove.textContent = '✕';
    chip.appendChild(remove);

    box.appendChild(chip);
  }
  box.hidden = !any;
}

// ---------- Library rendering ----------

function priceOf(item) {
  const p = state.prices[item.key];
  return p && !p.error ? p : null;
}

function libraryFiltered(step) {
  const q = state.query.trim().toLowerCase();
  return state.items.filter((it) => {
    if (q) {
      const inTitle = it.title.toLowerCase().includes(q);
      const inDev = (it.developer || '').toLowerCase().includes(q);
      if (!inTitle && !inDev) return false;
    }
    if (step > 1 && state.platformFilter !== 'all' && it.platform !== state.platformFilter) return false;
    if (step > 2 && state.typeFilter !== 'all') {
      if (state.typeFilter === 'sale') {
        const p = priceOf(it);
        if (!p || !(p.current < p.original)) return false;
      } else if (it.type !== state.typeFilter) {
        return false;
      }
    }
    return true;
  });
}

function visibleItems() {
  const list = libraryFiltered(3);
  const byTitle = (a, b) => a.title.localeCompare(b.title);
  const sorters = {
    title: byTitle,
    'original-desc': (a, b) => (priceOf(b)?.original ?? -1) - (priceOf(a)?.original ?? -1) || byTitle(a, b),
    'discount-desc': (a, b) => (priceOf(b)?.savingsPct ?? -1) - (priceOf(a)?.savingsPct ?? -1) || byTitle(a, b),
    'current-asc': (a, b) => (priceOf(a)?.current ?? Infinity) - (priceOf(b)?.current ?? Infinity) || byTitle(a, b),
    'release-desc': (a, b) => String(b.releaseDate || '').localeCompare(String(a.releaseDate || '')) || byTitle(a, b),
  };
  return list.sort(sorters[state.sort] || byTitle);
}

function buildChips(container, options, active, onSelect) {
  container.replaceChildren();
  for (const opt of options) {
    const btn = el('button', `chip${opt.value === active ? ' active' : ''}`);
    btn.type = 'button';
    btn.appendChild(el('span', '', opt.label));
    if (opt.count !== undefined) btn.appendChild(el('span', 'count', String(opt.count)));
    btn.addEventListener('click', () => onSelect(opt.value));
    container.appendChild(btn);
  }
}

function renderStats() {
  const items = state.items;
  const games = items.filter((it) => it.type === 'game').length;
  const deluxe = items.filter((it) => it.type === 'deluxe').length;
  const addons = items.filter((it) => it.type === 'addon').length;
  let originalSum = 0;
  let currentSum = 0;
  let onSale = 0;
  let priced = 0;
  for (const it of items) {
    const p = priceOf(it);
    if (!p) continue;
    priced += 1;
    if (it.type !== 'addon') {
      originalSum += p.original;
      currentSum += p.current;
    }
    if (p.current < p.original) onSale += 1;
  }
  const sig = JSON.stringify([items.length, games, deluxe, addons, priced, Math.round(originalSum * 100), Math.round(currentSum * 100), onSale]);
  if (sig === state.statsSig) return;
  state.statsSig = sig;

  const box = $('stats');
  box.replaceChildren();

  const add = (label, value, opts = {}) => {
    const card = el('div', 'stat');
    card.appendChild(el('span', 'stat-label', label));
    const val = el('span', `stat-value${opts.tone ? ` ${opts.tone}` : ''}`);
    if (opts.money) animateValue(val, value, (v) => money(v));
    else animateValue(val, value, (v) => String(Math.round(v)));
    card.appendChild(val);
    if (opts.sub) card.appendChild(el('span', 'stat-sub', opts.sub));
    box.appendChild(card);
  };

  add('Total items', items.length, { sub: hasSessions() ? Object.keys(state.sessions).filter((k) => state.sessions[k]).map((k) => PLATFORMS[k].name).join(' · ') : '' });
  add('Base games', games);
  add('Deluxe editions', deluxe, { tone: 'gold' });
  add('Add-ons & DLC', addons);
  if (priced > 0) {
    add('OG value', originalSum, { money: true, tone: 'gold', sub: 'Normal retail of priced games' });
    add('Now', currentSum, { money: true, tone: 'green', sub: `${onSale} on sale · save ${money(Math.max(0, originalSum - currentSum))}` });
  } else {
    add('OG value', 0, { money: true, tone: 'gold', sub: 'Waiting for prices' });
    add('Now', 0, { money: true, tone: 'green', sub: 'Waiting for prices' });
  }
}

function renderLibrary() {
  if (state.view !== 'library') return;
  renderStats();

  const base = libraryFiltered(1);
  const platformCounts = { all: base.length, epic: 0, steam: 0, gog: 0 };
  for (const it of base) platformCounts[it.platform] = (platformCounts[it.platform] || 0) + 1;
  const platformOptions = [{ value: 'all', label: 'All stores', count: platformCounts.all }];
  for (const platform of Object.keys(PLATFORMS)) {
    if (platformCounts[platform] > 0 || state.items.some((it) => it.platform === platform)) {
      platformOptions.push({ value: platform, label: PLATFORMS[platform].name, count: platformCounts[platform] || 0 });
    }
  }
  buildChips($('platform-chips'), platformOptions, state.platformFilter, (value) => {
    state.platformFilter = value;
    renderLibrary();
  });

  const base2 = libraryFiltered(2);
  const typeCounts = { all: base2.length, game: 0, deluxe: 0, addon: 0, sale: 0 };
  for (const it of base2) {
    if (typeCounts[it.type] !== undefined) typeCounts[it.type] += 1;
    const p = priceOf(it);
    if (p && p.current < p.original) typeCounts.sale += 1;
  }
  buildChips($('type-chips'), [
    { value: 'all', label: 'All types', count: typeCounts.all },
    { value: 'game', label: 'Base games', count: typeCounts.game },
    { value: 'deluxe', label: 'Deluxe editions', count: typeCounts.deluxe },
    { value: 'addon', label: 'Add-ons & DLC', count: typeCounts.addon },
    { value: 'sale', label: 'On sale', count: typeCounts.sale },
  ], state.typeFilter, (value) => {
    state.typeFilter = value;
    renderLibrary();
  });

  for (const key of [...state.cards.keys()]) if (!state.itemMap.has(key)) state.cards.delete(key);

  const grid = $('grid');
  const list = visibleItems();
  $('empty').hidden = list.length > 0 || state.items.length === 0;
  if (list.length === 0) {
    grid.replaceChildren();
    if (state.items.length === 0 && state.busy) {
      const frag = document.createDocumentFragment();
      for (let i = 0; i < 6; i++) frag.appendChild(el('div', 'skeleton-card'));
      grid.appendChild(frag);
    }
    return;
  }

  const animate = state.entering;
  const frag = document.createDocumentFragment();
  list.forEach((item, i) => {
    let card = state.cards.get(item.key);
    if (!card) {
      card = buildCard(item, i, animate);
      state.cards.set(item.key, card);
    } else {
      updateCardPrice(item);
    }
    frag.appendChild(card);
  });
  grid.replaceChildren(frag);
  state.entering = false;
}

function priceSig(item) {
  const p = priceOf(item);
  if (p) return `p|${p.original}|${p.current}|${p.savingsPct}|${p.storeId}|${p.store}|${p.matchedTitle || ''}|${p.exactMatch ? 1 : 0}|${p.dealUrl || ''}`;
  const stored = state.prices[item.key];
  if (stored === null) return 'none';
  if (stored && stored.error) return 'err';
  return 'wait';
}

function paintPrice(card, item) {
  const sig = priceSig(item);
  if (card._priceSig === sig) return;
  card._priceSig = sig;

  const p = priceOf(item);
  const stored = state.prices[item.key];
  const sale = Boolean(p && p.current < p.original);
  card._saleBadge.hidden = !sale;
  if (sale) card._saleBadge.textContent = `-${p.savingsPct}%`;

  const box = card._priceBox;
  const frag = document.createDocumentFragment();

  if (p) {
    const row1 = el('div', 'price-row');
    row1.appendChild(el('span', 'price-label', 'OG price'));
    row1.appendChild(el('span', `price-og${sale ? ' strike' : ''}`, priceLabel(p.original)));
    frag.appendChild(row1);

    const row2 = el('div', 'price-row');
    row2.appendChild(el('span', 'price-label', 'Now'));
    row2.appendChild(el('span', 'price-now', priceLabel(p.current)));
    frag.appendChild(row2);

    const ownStore = { epic: '25', steam: '1', gog: '7' }[item.platform];
    frag.appendChild(el('p', 'price-store', p.storeId === ownStore ? `${p.store} price` : `Lowest tracked price at ${p.store}`));

    if (p.matchedTitle && !p.exactMatch) {
      frag.appendChild(el('p', 'price-match', `Matched as: ${p.matchedTitle}`));
    }
    if (p.dealUrl) {
      const link = document.createElement('a');
      link.className = 'price-link';
      link.href = p.dealUrl;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = 'View store page';
      frag.appendChild(link);
    }
  } else if (stored === null) {
    frag.appendChild(el('p', 'price-none', 'No store price found'));
  } else if (stored && stored.error) {
    frag.appendChild(el('p', 'price-none', 'Price lookup timed out. Tap refresh to retry.'));
  } else {
    frag.appendChild(el('p', 'price-none', 'Matching store price...'));
  }

  box.replaceChildren(frag);
}

function updateCardPrice(item) {
  const card = state.cards.get(item.key);
  if (card) paintPrice(card, item);
}

function buildCard(item, index, animate) {
  const card = el('article', `card${animate ? ' enter' : ''}`);
  if (animate) card.style.setProperty('--i', String(Math.min(index, 8)));

  const media = el('div', 'card-media');
  if (item.image) {
    const img = document.createElement('img');
    img.src = item.image;
    img.alt = '';
    img.loading = 'lazy';
    img.decoding = 'async';
    img.referrerPolicy = 'no-referrer';
    img.addEventListener('error', () => { img.remove(); media.classList.add('no-img'); });
    media.appendChild(img);
  } else {
    media.classList.add('no-img');
  }
  media.appendChild(el('span', `badge badge-platform badge-${item.platform}`, PLATFORMS[item.platform].short));
  if (item.type === 'addon') media.appendChild(el('span', 'badge badge-type badge-addon', 'Add-on'));
  else if (item.type === 'deluxe') media.appendChild(el('span', 'badge badge-type', 'Deluxe'));
  const saleBadge = el('span', 'badge badge-sale');
  saleBadge.hidden = true;
  media.appendChild(saleBadge);
  card.appendChild(media);

  const body = el('div', 'card-body');
  const title = el('h3', 'card-title', item.title);
  title.title = item.title;
  body.appendChild(title);

  const metaBits = [];
  if (item.developer) metaBits.push(item.developer);
  if (item.releaseDate) metaBits.push(item.releaseDate.slice(0, 4));
  if (item.playtime > 0) {
    const hours = Math.floor(item.playtime / 60);
    metaBits.push(hours >= 1 ? `${hours}h played` : `${item.playtime}m played`);
  }
  if (metaBits.length) body.appendChild(el('p', 'card-meta', metaBits.join(' · ')));

  const priceBox = el('div', 'price-box');
  body.appendChild(priceBox);

  if (item.acquisitionDate) {
    body.appendChild(el('p', 'card-acq', `In library since ${shortDate(item.acquisitionDate)}`));
  }

  card.appendChild(body);
  card._priceBox = priceBox;
  card._saleBadge = saleBadge;
  card._priceSig = '';
  paintPrice(card, item);
  return card;
}

// ---------- Freebies ----------

const freebieState = state.freebies;
const freebieCards = new Map();

async function ensureFreebies() {
  if (freebieState.loading || freebieState.loaded) return;
  await refreshFreebies(false);
}

async function refreshFreebies(force) {
  if (freebieState.loading) return;
  freebieState.loading = true;
  $('freebies-refresh').disabled = true;
  $('freebie-status').textContent = 'Loading live giveaways...';
  renderFreebies();
  try {
    const list = await fetchFreebies(Boolean(force));
    freebieState.list = list;
    freebieState.loaded = true;
    freebieState.entering = true;
    $('freebie-status').textContent = `Found ${list.length} live PC giveaways. Updated ${new Date().toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}.`;
    playSfx('success');
    renderFreebies();
  } catch (err) {
    $('freebie-status').textContent = err.message || 'Could not load freebies.';
    playSfx('error');
    if (freebieState.loaded) renderFreebies();
  } finally {
    freebieState.loading = false;
    $('freebies-refresh').disabled = false;
  }
}

function freebiePlatformsLabel(platforms) {
  return platforms.map((p) => {
    if (p === 'Epic Games Store') return 'Epic';
    if (p === 'Itch.io') return 'itch.io';
    if (p === 'DRM-Free') return 'DRM-free';
    if (p === 'PC') return 'PC';
    return p;
  });
}

function freebieStoreBadge(platforms) {
  if (platforms.includes('Epic Games Store')) return { cls: 'epic', label: 'EPIC' };
  if (platforms.includes('Steam')) return { cls: 'steam', label: 'STEAM' };
  if (platforms.includes('GOG')) return { cls: 'gog', label: 'GOG' };
  if (platforms.includes('Itch.io')) return { cls: 'itch', label: 'ITCH.IO' };
  return { cls: 'other', label: 'PC' };
}

function freebieFiltered(step) {
  const f = freebieState;
  const q = f.query.trim().toLowerCase();
  return f.list.filter((it) => {
    if (q) {
      const inTitle = it.title.toLowerCase().includes(q);
      const inDesc = it.description.toLowerCase().includes(q);
      const inPlat = it.platforms.some((p) => p.toLowerCase().includes(q));
      if (!inTitle && !inDesc && !inPlat) return false;
    }
    if (step > 1 && f.platformFilter !== 'all') {
      if (f.platformFilter === 'other') {
        if (it.platforms.some((p) => FREEBIE_STORES.includes(p))) return false;
      } else if (!it.platforms.includes(f.platformFilter)) {
        return false;
      }
    }
    if (step > 2 && f.typeFilter !== 'all' && it.type !== f.typeFilter) return false;
    return true;
  });
}

function formatEnds(ts) {
  if (!ts) return 'No end date';
  const diff = ts - Date.now();
  if (diff <= 0) return 'Ended';
  const m = Math.floor(diff / 60000);
  if (m < 60) return `Ends in ${Math.max(1, m)}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `Ends in ${h}h ${m % 60}m`;
  const d = Math.floor(h / 24);
  return `Ends in ${d}d ${h % 24}h`;
}

function renderFreebieStats() {
  const list = freebieState.list;
  const worth = list.reduce((sum, it) => sum + (it.worth || 0), 0);
  const soon = list.filter((it) => it.endsAt && it.endsAt - Date.now() <= 48 * 3600 * 1000 && it.endsAt > Date.now()).length;
  const sig = JSON.stringify([list.length, Math.round(worth * 100), soon]);
  if (sig === freebieState.sig) return;
  freebieState.sig = sig;

  const box = $('freebie-stats');
  box.replaceChildren();
  const add = (label, value, opts = {}) => {
    const card = el('div', 'stat');
    card.appendChild(el('span', 'stat-label', label));
    const val = el('span', `stat-value${opts.tone ? ` ${opts.tone}` : ''}`);
    if (opts.money) animateValue(val, value, (v) => money(v));
    else animateValue(val, value, (v) => String(Math.round(v)));
    card.appendChild(val);
    if (opts.sub) card.appendChild(el('span', 'stat-sub', opts.sub));
    box.appendChild(card);
  };
  add('Live giveaways', list.length, { tone: 'gold', sub: 'Free to keep right now' });
  add('Total worth', worth, { money: true, tone: 'green', sub: 'If you claimed them all' });
  add('Ending within 48h', soon, { sub: 'Claim these fast' });
}

function renderFreebies() {
  if (state.view !== 'freebies') return;
  const f = freebieState;
  renderFreebieStats();

  const base = freebieFiltered(1);
  const platformCounts = { all: base.length, other: 0 };
  for (const store of FREEBIE_STORES) platformCounts[store] = 0;
  for (const it of base) {
    let matched = false;
    for (const store of FREEBIE_STORES) {
      if (it.platforms.includes(store)) { platformCounts[store] += 1; matched = true; }
    }
    if (!matched) platformCounts.other += 1;
  }
  buildChips($('freebie-platform-chips'), [
    { value: 'all', label: 'All stores', count: platformCounts.all },
    { value: 'Epic Games Store', label: 'Epic', count: platformCounts['Epic Games Store'] },
    { value: 'Steam', label: 'Steam', count: platformCounts.Steam },
    { value: 'GOG', label: 'GOG', count: platformCounts.GOG },
    { value: 'Itch.io', label: 'itch.io', count: platformCounts['Itch.io'] },
    { value: 'other', label: 'Other PC', count: platformCounts.other },
  ], f.platformFilter, (value) => {
    f.platformFilter = value;
    renderFreebies();
  });

  const base2 = freebieFiltered(2);
  const typeCounts = { all: base2.length, game: 0, deluxe: 0, addon: 0, early: 0, other: 0 };
  for (const it of base2) {
    if (typeCounts[it.type] !== undefined) typeCounts[it.type] += 1;
  }
  buildChips($('freebie-type-chips'), [
    { value: 'all', label: 'All types', count: typeCounts.all },
    { value: 'game', label: 'Base games', count: typeCounts.game },
    { value: 'deluxe', label: 'Deluxe editions', count: typeCounts.deluxe },
    { value: 'addon', label: 'Add-ons & DLC', count: typeCounts.addon },
    { value: 'early', label: 'Early access', count: typeCounts.early },
  ], f.typeFilter, (value) => {
    f.typeFilter = value;
    renderFreebies();
  });

  const grid = $('freebie-grid');
  let list = freebieFiltered(3);

  const sorters = {
    ending: (a, b) => (a.endsAt ?? Infinity) - (b.endsAt ?? Infinity) || b.worth - a.worth,
    newest: (a, b) => (b.publishedAt ?? 0) - (a.publishedAt ?? 0),
    worth: (a, b) => b.worth - a.worth || (a.endsAt ?? Infinity) - (b.endsAt ?? Infinity),
  };
  list = list.sort(sorters[f.sort] || sorters.ending);

  $('freebie-empty').hidden = list.length > 0 || f.loading || !f.loaded;
  if (list.length === 0) {
    grid.replaceChildren();
    if (f.loading || !f.loaded) {
      const frag = document.createDocumentFragment();
      for (let i = 0; i < 6; i++) frag.appendChild(el('div', 'skeleton-card'));
      grid.appendChild(frag);
    }
    return;
  }

  const ids = new Set(list.map((it) => String(it.id)));
  for (const key of [...freebieCards.keys()]) if (!ids.has(key)) freebieCards.delete(key);

  const animate = f.entering;
  const frag = document.createDocumentFragment();
  list.forEach((item, i) => {
    const key = String(item.id);
    let card = freebieCards.get(key);
    if (!card) {
      card = buildFreebieCard(item, i, animate);
      freebieCards.set(key, card);
    }
    frag.appendChild(card);
  });
  grid.replaceChildren(frag);
  f.entering = false;
}

function buildFreebieCard(item, index, animate) {
  const card = el('article', `card${animate ? ' enter' : ''}`);
  if (animate) card.style.setProperty('--i', String(Math.min(index, 8)));

  const media = el('div', 'card-media');
  if (item.image) {
    const img = document.createElement('img');
    img.src = item.image;
    img.alt = '';
    img.loading = 'lazy';
    img.decoding = 'async';
    img.referrerPolicy = 'no-referrer';
    img.addEventListener('error', () => { img.remove(); media.classList.add('no-img'); });
    media.appendChild(img);
  } else {
    media.classList.add('no-img');
  }

  const store = freebieStoreBadge(item.platforms);
  const badgeCls = store.cls === 'other' ? 'epic' : store.cls;
  media.appendChild(el('span', `badge badge-platform badge-${badgeCls}`, store.label));
  const typeClass = item.type === 'addon' ? 'badge-addon' : item.type === 'early' ? 'badge-early' : item.type === 'other' ? 'badge-other' : '';
  media.appendChild(el('span', `badge badge-type ${typeClass}`.trim(), TYPE_LABELS[item.type] || 'Freebie'));
  media.appendChild(el('span', 'badge badge-free', 'FREE'));
  card.appendChild(media);

  const body = el('div', 'card-body');
  const title = el('h3', 'card-title', item.title);
  title.title = item.title;
  body.appendChild(title);

  if (item.description) body.appendChild(el('p', 'freebie-desc', item.description));

  const platRow = el('div', 'freebie-platforms');
  for (const label of freebiePlatformsLabel(item.platforms)) platRow.appendChild(el('span', 'pf-tag', label));
  body.appendChild(platRow);

  const meta = el('div', 'freebie-meta');
  const row = el('div', 'freebie-row');
  if (item.worth > 0) {
    row.appendChild(el('span', 'freebie-worth', `Worth ${money(item.worth)}`));
  } else {
    row.appendChild(el('span', 'freebie-worth free', 'Free giveaway'));
  }
  const soon = Boolean(item.endsAt && item.endsAt - Date.now() <= 48 * 3600 * 1000);
  const ends = el('span', `freebie-ends${soon ? ' soon' : ''}`, formatEnds(item.endsAt));
  if (item.endsAt) ends.dataset.ends = String(item.endsAt);
  row.appendChild(ends);
  meta.appendChild(row);

  const claim = document.createElement('a');
  claim.className = 'btn btn-primary btn-wide claim-link';
  claim.href = item.url;
  claim.target = '_blank';
  claim.rel = 'noopener noreferrer';
  claim.dataset.sfx = 'claim';
  claim.textContent = 'Claim free →';
  meta.appendChild(claim);
  body.appendChild(meta);

  card.appendChild(body);
  return card;
}

function updateCountdowns() {
  if (document.hidden) return;
  document.querySelectorAll('#freebie-grid [data-ends]').forEach((node) => {
    const ts = Number(node.dataset.ends);
    if (!Number.isFinite(ts)) return;
    node.textContent = formatEnds(ts);
    const soon = ts > Date.now() && ts - Date.now() <= 48 * 3600 * 1000;
    node.classList.toggle('soon', soon);
    node.classList.toggle('ended', ts <= Date.now());
  });
}

// ---------- Login handlers ----------

async function withButton(btn, busyText, work) {
  const old = btn.textContent;
  btn.disabled = true;
  btn.textContent = busyText;
  try {
    await work();
  } finally {
    btn.disabled = false;
    btn.textContent = old;
  }
}

async function handleEpicLogin() {
  hideError('epic');
  const input = $('epic-code-input').value.trim();
  if (!input) {
    showError('epic', 'Paste the code or JSON from the Epic page first.');
    playSfx('error');
    return;
  }
  await withButton($('epic-login-btn'), 'Signing in...', async () => {
    try {
      const data = await api('/api/login', { body: { input } });
      state.sessions.epic = { token: data.accessToken, account: data.account };
      $('epic-code-input').value = '';
      playSfx('success');
      toast(`Epic connected as ${data.account.displayName}`, 'ok');
      updateAccountBar();
      updateProviderStates();
      await loadPlatform('epic');
    } catch (err) {
      showError('epic', err.message);
      playSfx('error');
      if (err.status === 401) { delete state.sessions.epic; }
    }
  });
}

async function handleSteamLogin() {
  hideError('steam');
  const key = $('steam-key-input').value.trim();
  const steamId = $('steam-id-input').value.trim();
  if (!key) {
    showError('steam', 'Paste your Steam Web API key first.');
    playSfx('error');
    return;
  }
  if (!steamId) {
    showError('steam', 'Enter your Steam ID, profile link, or custom URL name.');
    playSfx('error');
    return;
  }
  await withButton($('steam-login-btn'), 'Connecting...', async () => {
    try {
      const data = await api('/api/steam/library', { body: { key, steamId } });
      state.sessions.steam = {
        key,
        steamId: (data.account && data.account.steamId) || steamId,
        account: data.account || { displayName: 'Steam player' },
      };
      $('steam-key-input').value = '';
      $('steam-id-input').value = '';
      playSfx('success');
      toast(`Steam connected as ${state.sessions.steam.account.displayName}`, 'ok');
      updateAccountBar();
      updateProviderStates();
      await applyInitialItems('steam', data.items);
    } catch (err) {
      showError('steam', err.message);
      playSfx('error');
    }
  });
}

async function handleGogLogin() {
  hideError('gog');
  const input = $('gog-code-input').value.trim();
  if (!input) {
    showError('gog', 'Paste the full link or code from GOG first.');
    playSfx('error');
    return;
  }
  await withButton($('gog-login-btn'), 'Signing in...', async () => {
    try {
      const data = await api('/api/gog/login', { body: { input } });
      state.sessions.gog = { token: data.accessToken, account: data.account };
      $('gog-code-input').value = '';
      playSfx('success');
      toast(`GOG connected as ${data.account.displayName}`, 'ok');
      updateAccountBar();
      updateProviderStates();
      await loadPlatform('gog');
    } catch (err) {
      showError('gog', err.message);
      playSfx('error');
    }
  });
}

// Steam returns its items together with the sign-in response, so map and price them here.
async function applyInitialItems(platform, rawItems) {
  const items = (Array.isArray(rawItems) ? rawItems : []).map((it) => ({
    ...it,
    platform,
    kind: it.kind || 'game',
    type: it.kind === 'add-on' ? 'addon' : classifyTitle(it.title),
  }));
  state.items = state.items.filter((it) => it.platform !== platform);
  for (const key of Object.keys(state.prices)) if (key.startsWith(`${platform}|`)) delete state.prices[key];
  state.items.push(...items);
  state.items.sort((a, b) => a.title.localeCompare(b.title));
  syncItems();

  enterLibraryView();
  state.entering = true;
  setStatus(`Loaded ${items.length} Steam items. Matching store prices...`);
  renderConnections();
  renderLibrary();
  await loadPricesFor(items, false);
  setStatus(`${state.items.length} items loaded. Prices are in USD.`);
}

function handleLogout() {
  state.sessions = { epic: null, steam: null, gog: null };
  state.items = [];
  state.prices = {};
  state.statsSig = '';
  state.query = '';
  state.platformFilter = 'all';
  state.typeFilter = 'all';
  state.cards.clear();
  syncItems();
  $('search').value = '';
  for (const platform of Object.keys(PLATFORMS)) hideError(platform);
  playSfx('click');
  toast('Signed out. Your tokens were cleared from this tab.', 'ok');
  showLoginScreen();
}

// ---------- Events ----------

function bindEvents() {
  $('tab-library').addEventListener('click', () => setView('library'));
  $('tab-freebies').addEventListener('click', () => setView('freebies'));
  $('brand-link').addEventListener('click', () => setView('library'));
  $('logout-btn').addEventListener('click', handleLogout);
  $('add-platform-btn').addEventListener('click', () => {
    showLoginScreen();
    window.scrollTo(0, 0);
  });

  document.querySelectorAll('.provider').forEach((btn) => {
    btn.addEventListener('click', () => selectProvider(btn.dataset.provider));
  });

  $('epic-login-btn').addEventListener('click', handleEpicLogin);
  $('steam-login-btn').addEventListener('click', handleSteamLogin);
  $('gog-login-btn').addEventListener('click', handleGogLogin);
  $('panel-steam').addEventListener('submit', (e) => {
    e.preventDefault();
    handleSteamLogin();
  });

  $('epic-code-input').addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') handleEpicLogin();
  });
  $('gog-code-input').addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') handleGogLogin();
  });
  $('steam-key-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('steam-id-input').focus(); } });
  $('steam-id-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); handleSteamLogin(); } });

  $('sound-btn').addEventListener('click', () => {
    SFX.unlock();
    SFX.setEnabled(!SFX.enabled);
    if (SFX.enabled) SFX.play('toggle');
    updateSoundButton();
    toast(SFX.enabled ? 'Sound on.' : 'Sound off.', 'ok');
  });

  $('connections').addEventListener('click', (e) => {
    const refresh = e.target.closest('[data-refresh]');
    if (refresh) {
      loadPlatform(refresh.dataset.refresh, { force: true });
      return;
    }
    const remove = e.target.closest('[data-disconnect]');
    if (remove) removePlatform(remove.dataset.disconnect);
  });

  const runLibrarySearch = debounce((value) => {
    state.query = value;
    renderLibrary();
  }, 140);
  $('search').addEventListener('input', (e) => runLibrarySearch(e.target.value));
  $('sort').addEventListener('change', (e) => {
    state.sort = e.target.value;
    renderLibrary();
  });

  const runFreebieSearch = debounce((value) => {
    freebieState.query = value;
    renderFreebies();
  }, 140);
  $('freebie-search').addEventListener('input', (e) => runFreebieSearch(e.target.value));
  $('freebie-sort').addEventListener('change', (e) => {
    freebieState.sort = e.target.value;
    renderFreebies();
  });
  $('freebies-refresh').addEventListener('click', () => refreshFreebies(true));

  document.addEventListener('pointerdown', (e) => {
    const target = e.target.closest('button, a.btn, .chip, .claim-link, .provider, .price-link, a');
    if (!target) return;
    SFX.unlock();
    const sfxTarget = e.target.closest('[data-sfx]');
    playSfx(sfxTarget ? sfxTarget.dataset.sfx : 'click');
  }, { passive: true });

  document.addEventListener('pointerover', (e) => {
    const target = e.target.closest('.chip, .btn, .tab, .provider, .conn-btn');
    if (!target) return;
    if (e.relatedTarget && target.contains(e.relatedTarget)) return;
    playSfx('hover');
  }, { passive: true });
}

function updateSoundButton() {
  const btn = $('sound-btn');
  btn.classList.toggle('off', !SFX.enabled);
  btn.setAttribute('aria-pressed', String(SFX.enabled));
  btn.title = SFX.enabled ? 'Sound on' : 'Sound off';
}

function buildStars() {
  const box = $('stars');
  if (!box) return;
  const frag = document.createDocumentFragment();
  for (let i = 0; i < 14; i++) {
    const star = el('span', 'star');
    star.style.left = `${Math.random() * 100}%`;
    star.style.top = `${Math.random() * 100}%`;
    star.style.setProperty('--dur', `${2.8 + Math.random() * 3.5}s`);
    star.style.setProperty('--delay', `${Math.random() * 4}s`);
    frag.appendChild(star);
  }
  box.appendChild(frag);
}

async function init() {
  bindEvents();
  updateSoundButton();
  buildStars();
  showLoginScreen();

  const [epicRes, gogRes] = await Promise.allSettled([api('/api/login-url'), api('/api/gog-login-url')]);
  if (epicRes.status === 'fulfilled' && epicRes.value.url) $('epic-login-link').href = epicRes.value.url;
  if (gogRes.status === 'fulfilled' && gogRes.value.url) $('gog-login-link').href = gogRes.value.url;

  setInterval(updateCountdowns, 30000);
}

init();
