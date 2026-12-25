// Store price lookup. Runs in the browser and calls the CheapShark API directly.
// CheapShark allows browser calls (CORS is open) and blocks Cloudflare Worker traffic.
// Prices are in US dollars. No API key is needed.

const PRICE_API = 'https://www.cheapshark.com/api/1.0';
const priceStores = new Map([['25', 'Epic Games Store'], ['1', 'Steam'], ['7', 'GOG']]);
let priceStoresPromise = null;
const priceCache = new Map();

const priceSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function normTitle(s) {
  return String(s || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/&/g, ' and ')
    .replace(/™|®|©/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const EDITION_WORDS = new Set([
  'enhanced', 'remastered', 'remake', 'definitive', 'edition', 'director', 'directors', 'cut',
  'game', 'of', 'the', 'year', 'complete', 'deluxe', 'ultimate', 'standard', 'special', 'gold', 'goty',
]);

const ADDON_WORDS = [
  'credits', 'coins', 'dlc', 'upgrade', 'pack', 'bundle', 'season', 'pass', 'expansion',
  'soundtrack', 'artbook', 'shark', 'card', 'points', 'skin', 'skins', 'currency', 'vbucks',
  'v-bucks', 'addon', 'add-on', 'supporter',
];

// Accept an exact title match, or the same title with a known edition word added
// (e.g. "Grand Theft Auto V" -> "Grand Theft Auto V Enhanced"). Reject add-on and currency entries.
function scoreMatch(libNorm, candNorm) {
  if (!libNorm || !candNorm) return 0;
  if (libNorm === candNorm) return 100;

  const candTokens = candNorm.split(' ');
  for (const word of ADDON_WORDS) {
    const inCand = candTokens.includes(word) || candNorm.includes(` ${word} `) || candNorm.endsWith(` ${word}`) || candNorm.startsWith(`${word} `);
    if (inCand && !libNorm.includes(word)) return -1;
  }

  if (candNorm.startsWith(libNorm + ' ')) {
    const suffix = candNorm.slice(libNorm.length + 1).split(' ').filter(Boolean);
    if (suffix.length > 0 && suffix.length <= 6 && suffix.every((t) => EDITION_WORDS.has(t))) return 85;
  }
  return 0;
}

async function priceJson(url) {
  let lastError = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    let res;
    try {
      res = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(15000) });
    } catch {
      lastError = new Error('Could not reach the price service.');
      await priceSleep(700 * (attempt + 1));
      continue;
    }
    if (res.status === 429 || res.status === 503) {
      lastError = new Error('The price service is busy.');
      await priceSleep(1500 * (attempt + 1));
      continue;
    }
    if (!res.ok) throw new Error(`The price service returned ${res.status}.`);
    return res.json();
  }
  throw lastError || new Error('The price service did not answer.');
}

async function loadPriceStores() {
  if (!priceStoresPromise) {
    priceStoresPromise = priceJson(`${PRICE_API}/stores`)
      .then((list) => {
        if (Array.isArray(list)) {
          for (const s of list) {
            if (s && s.storeID && s.storeName) priceStores.set(String(s.storeID), s.storeName);
          }
        }
      })
      .catch(() => { priceStoresPromise = null; });
  }
  await priceStoresPromise;
}

// Finds the best CheapShark match for a title and returns every store deal for it.
async function computeInfo(title, libNorm) {
  const list = await priceJson(`${PRICE_API}/games?title=${encodeURIComponent(title)}&limit=60`);
  if (!Array.isArray(list) || list.length === 0) return null;

  let best = null;
  let bestScore = 0;
  for (const g of list) {
    if (!g || !g.external || !g.gameID) continue;
    const score = scoreMatch(libNorm, normTitle(g.external));
    if (score > bestScore) {
      best = g;
      bestScore = score;
    } else if (score === bestScore && score > 0 && best && g.external.length < best.external.length) {
      best = g;
    }
  }
  if (!best || bestScore < 85) return null;

  const detail = await priceJson(`${PRICE_API}/games?id=${encodeURIComponent(best.gameID)}`);
  const rawDeals = Array.isArray(detail && detail.deals) ? detail.deals : [];
  if (rawDeals.length === 0) return null;

  await loadPriceStores();

  const deals = [];
  for (const d of rawDeals) {
    const price = Number(d.price);
    const retail = Number(d.retailPrice);
    if (!Number.isFinite(price) || !Number.isFinite(retail)) continue;
    const storeId = String(d.storeID);
    const savingsPct = retail > 0 && price < retail ? Math.round(((retail - price) / retail) * 100) : 0;
    deals.push({
      storeId,
      store: priceStores.get(storeId) || 'Store',
      price,
      retail,
      savingsPct,
      dealUrl: d.dealID ? `https://www.cheapshark.com/redirect?dealID=${d.dealID}` : null,
    });
  }
  if (deals.length === 0) return null;

  return { matchedTitle: best.external, exactMatch: bestScore === 100, deals };
}

// Picks the price from the preferred store if CheapShark tracks it, else the cheapest store.
function pickPrice(info, prefer) {
  if (!info || !Array.isArray(info.deals) || info.deals.length === 0) return null;
  const preferred = prefer ? info.deals.find((d) => d.storeId === String(prefer)) : null;
  const cheapest = info.deals.slice().sort((a, b) => a.price - b.price)[0];
  const pick = preferred || cheapest;
  return {
    original: pick.retail,
    current: pick.price,
    savingsPct: pick.savingsPct,
    store: pick.store,
    storeId: pick.storeId,
    dealUrl: pick.dealUrl,
    matchedTitle: info.matchedTitle,
    exactMatch: info.exactMatch,
    currency: 'USD',
  };
}

// Returns a price object, or null when there is no confident match.
// fetchError is true when the lookup failed because of network or rate limits.
async function lookupPrice(title, options = {}) {
  const { force = false, prefer = null } = options;
  const key = normTitle(title);
  if (!key) return null;

  let info = priceCache.get(key);
  let fetchError = false;
  if (force || info === undefined) {
    try {
      info = await computeInfo(title, key);
    } catch {
      info = null;
      fetchError = true;
    }
    priceCache.set(key, info);
  }
  const price = pickPrice(info, prefer);
  if (price) price.fetchError = false;
  if (priceCache.size > 3000) priceCache.clear();
  return fetchError ? { error: true, fetchError: true } : price;
}
