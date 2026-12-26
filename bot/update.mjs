#!/usr/bin/env node
// NetherStar Games — update bot.
// Runs in GitHub Actions every 15 minutes.
// It fetches live GOAT deals and freebies, finds new great games on big sales,
// and writes data/*.json in the repo. The site reads these files.
// No API keys or tokens are needed.

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';

const ROOT = process.env.NS_BOT_ROOT ? path.resolve(process.env.NS_BOT_ROOT) : process.cwd();
const DATA_DIR = path.join(ROOT, 'data');
const UA = 'NetherStarGamesBot/1.0 (+https://github.com/luxwalls/netherstargames)';
const CHEAPSHARK = 'https://www.cheapshark.com/api/1.0';
const GAMERPOWER = 'https://www.gamerpower.com/api/giveaways?platform=pc';

const STORES = {
  '1': { key: 'steam', name: 'Steam' },
  '7': { key: 'gog', name: 'GOG' },
  '25': { key: 'epic', name: 'Epic Games Store' },
};
const MIN_DISCOUNT = 75;
const MAX_PRICE = 20;
const MAX_PAGES_PER_STORE = 12;
const PAGE_SLEEP_MS = 500;
const STORE_SLEEP_MS = 800;

// Rules for adding a new game to the watched list without a person.
const AUTO_MIN_METACRITIC = 80;
const AUTO_MIN_STEAM_RATING = 92;
const AUTO_MIN_STEAM_RATINGS = 2000;
const AUTO_MIN_RETAIL = 9.99;
const AUTO_MAX_NEW_PER_RUN = 8;
const AUTO_MAX_TOTAL = 300;
const AUTO_SKIP_RE = /\b(demo|playtest|beta|soundtrack|artbook|art book|wallpaper|dlc|expansion|season pass|upgrade|costume|outfit|skin|test server)\b/i;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function fetchJson(url, tries = 3) {
  let lastError = null;
  for (let attempt = 0; attempt < tries; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { Accept: 'application/json', 'User-Agent': UA },
        signal: AbortSignal.timeout(25000),
      });
      if (res.status === 429 || res.status >= 500) {
        lastError = new Error(`HTTP ${res.status}`);
        await sleep(5000 * (attempt + 1));
        continue;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (err) {
      lastError = err;
      if (/^HTTP 4\d\d$/.test(err.message) && !/^HTTP 429$/.test(err.message)) break;
      await sleep(3000 * (attempt + 1));
    }
  }
  throw lastError || new Error('Request failed.');
}

async function readJsonIfExists(file) {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch {
    return null;
  }
}

// Writes a data file when the content changed, and at least every 6 hours so the
// site knows the bot is still checking. This keeps the site on the fast bot data path.
const HEARTBEAT_MS = 6 * 60 * 60 * 1000;

async function saveData(name, payload) {
  const file = path.join(DATA_DIR, name);
  const prev = await readJsonIfExists(file);
  const prevBody = prev ? JSON.stringify({ ...prev, updatedAt: 0 }) : null;
  const nextBody = JSON.stringify({ ...payload, updatedAt: 0 });
  const prevAt = Number(prev && prev.updatedAt) || 0;
  if (prevBody === nextBody && prevAt && Date.now() - prevAt < HEARTBEAT_MS) {
    console.log(`${name}: no change`);
    return false;
  }
  await writeFile(file, `${JSON.stringify({ ...payload, updatedAt: Date.now() })}\n`);
  console.log(`${name}: updated`);
  return true;
}

// Loads the site's own GOAT list and matching code, so the bot and the site agree.
async function loadSiteLogic() {
  const ctx = vm.createContext({ console, fetch, AbortSignal, setTimeout, clearTimeout });
  const run = (code, filename) => vm.runInContext(code, ctx, filename ? { filename } : undefined);
  run(await readFile(path.join(ROOT, 'goat-more.js'), 'utf8'), 'goat-more.js');
  run(await readFile(path.join(ROOT, 'deals.js'), 'utf8'), 'deals.js');
  run(await readFile(path.join(ROOT, 'freebies.js'), 'utf8'), 'freebies.js');
  return {
    ctx,
    run,
    norm: run('nsDealNorm'),
    base: run('nsDealBase'),
    matchGoat: run('matchGoat'),
    normalizeFreebie: run('normalizeFreebie'),
    goatGames: run('GOAT_GAMES'),
    goatByBase: run('GOAT_BY_BASE'),
    goatByAlias: run('GOAT_BY_ALIAS'),
    goatById: run('GOAT_BY_ID'),
    goatBySteam: run('GOAT_BY_STEAM'),
  };
}

function registerAutoGames(site, list) {
  for (const game of list) {
    if (!game || !game.name) continue;
    const key = site.norm(game.name);
    if (key && !site.goatByAlias.has(key)) site.goatByAlias.set(key, game);
    const base = site.base(game.name);
    if (base && !site.goatByBase.has(base)) site.goatByBase.set(base, game);
    if (game.id && !site.goatById.has(String(game.id))) site.goatById.set(String(game.id), game);
    if (game.steamAppId && !site.goatBySteam.has(String(game.steamAppId))) site.goatBySteam.set(String(game.steamAppId), game);
    site.goatGames.push(game);
  }
}

async function updateFreebies(site) {
  try {
    const raw = await fetchJson(GAMERPOWER);
    if (!Array.isArray(raw)) throw new Error('GamerPower did not return a list.');
    const seen = new Set();
    const freebies = [];
    for (const item of raw) {
      const it = site.normalizeFreebie(item);
      if (!it) continue;
      const id = String(it.id);
      if (seen.has(id)) continue;
      seen.add(id);
      freebies.push(it);
    }
    freebies.sort((a, b) => (a.endsAt ?? Infinity) - (b.endsAt ?? Infinity) || (b.publishedAt ?? 0) - (a.publishedAt ?? 0));
    await saveData('live-freebies.json', { freebies });
    console.log(`Freebies: ${freebies.length} live`);
  } catch (err) {
    console.error(`Freebies failed, old data kept: ${err.message}`);
  }
}

async function scanStore(storeId) {
  const deals = [];
  for (let page = 0; page < MAX_PAGES_PER_STORE; page++) {
    const url = `${CHEAPSHARK}/deals?storeID=${storeId}&upperPrice=${MAX_PRICE}&lowerPrice=0&onSale=1&sortBy=Savings&pageSize=60&pageNumber=${page}`;
    let list;
    try {
      list = await fetchJson(url, 4);
    } catch (err) {
      if (page === 0) throw err;
      console.warn(`Store ${storeId} page ${page} failed (${err.message}). Keeping earlier pages.`);
      break;
    }
    if (!Array.isArray(list) || list.length === 0) break;
    deals.push(...list);
    const savings = list.map((d) => Number(d && d.savings)).filter(Number.isFinite);
    const min = savings.length ? Math.min(...savings) : 0;
    if (min < MIN_DISCOUNT) break;
    await sleep(PAGE_SLEEP_MS);
  }
  return deals;
}

function buildDeals(site, rawDeals, prevDeals, storeStatus) {
  const byKey = new Map();
  for (const d of rawDeals) {
    if (!d) continue;
    const price = Number(d.salePrice);
    const retail = Number(d.normalPrice);
    const savings = Number(d.savings);
    if (!Number.isFinite(price) || !Number.isFinite(retail) || retail <= 0) continue;
    if (savings < MIN_DISCOUNT || price > MAX_PRICE) continue;
    const store = STORES[String(d.storeID)];
    if (!store) continue;
    const game = site.matchGoat(d);
    if (!game) continue;
    const savingsPct = Math.round(((retail - price) / retail) * 100);
    const appId = game.steamAppId || d.steamAppID || null;
    const image = appId ? `https://cdn.cloudflare.steamstatic.com/steam/apps/${appId}/header.jpg` : (d.thumb || null);
    const deal = {
      key: `${game.name}|${store.key}|${d.dealID || price}`,
      gameId: d.gameID ? String(d.gameID) : null,
      title: d.title || game.name,
      goatName: game.name,
      storeId: String(d.storeID),
      store: store.name,
      storeKey: store.key,
      price,
      retail,
      savingsPct,
      image,
      dealUrl: d.dealID ? `https://www.cheapshark.com/redirect?dealID=${d.dealID}` : null,
    };
    byKey.set(deal.key, deal);
  }

  // One card per game and store; keep the cheaper listing.
  const best = new Map();
  for (const deal of byKey.values()) {
    const pair = `${deal.goatName}|${deal.storeKey}`;
    const prev = best.get(pair);
    if (!prev || deal.price < prev.price || (deal.price === prev.price && deal.savingsPct > prev.savingsPct)) {
      best.set(pair, deal);
    }
  }
  const deals = [...best.values()];

  // If one store failed, keep that store's last good deals.
  for (const [storeId, ok] of Object.entries(storeStatus)) {
    if (ok) continue;
    const key = STORES[storeId].key;
    for (const old of prevDeals) {
      if (old && old.storeKey === key && !deals.some((d) => d.key === old.key)) deals.push(old);
    }
  }
  deals.sort((a, b) => b.savingsPct - a.savingsPct || a.price - b.price);
  return deals;
}

function findNewGoatGames(site, rawDeals, autoGames) {
  if (autoGames.length >= AUTO_MAX_TOTAL) return [];
  const autoBases = new Set(autoGames.map((g) => site.base(g.name)).filter(Boolean));
  const candidates = new Map();

  for (const d of rawDeals) {
    if (!d) continue;
    if (!STORES[String(d.storeID)]) continue;
    const price = Number(d.salePrice);
    const retail = Number(d.normalPrice);
    const savings = Number(d.savings);
    if (!Number.isFinite(price) || !Number.isFinite(retail) || retail < AUTO_MIN_RETAIL) continue;
    if (savings < MIN_DISCOUNT || price > MAX_PRICE) continue;
    const title = String(d.title || '').trim();
    if (!title || title.length > 70) continue;

    const metacritic = Number(d.metacriticScore) || 0;
    const steamPct = Number(d.steamRatingPercent) || 0;
    const steamCount = Number(d.steamRatingCount) || 0;
    const good = metacritic >= AUTO_MIN_METACRITIC || (steamPct >= AUTO_MIN_STEAM_RATING && steamCount >= AUTO_MIN_STEAM_RATINGS);
    if (!good) continue;
    if (AUTO_SKIP_RE.test(title)) continue;
    if (site.matchGoat(d)) continue;

    const base = site.base(title);
    if (!base || autoBases.has(base) || site.goatByBase.has(base)) continue;

    const entry = {
      name: title,
      id: d.gameID ? String(d.gameID) : null,
      steamAppId: d.steamAppID ? String(d.steamAppID) : null,
      metacritic: metacritic || null,
      steamRating: steamPct || null,
      addedAt: new Date().toISOString(),
    };
    const prev = candidates.get(base);
    const better = !prev
      || (entry.metacritic || 0) > (prev.entry.metacritic || 0)
      || ((entry.metacritic || 0) === (prev.entry.metacritic || 0) && savings > prev.savings);
    if (better) candidates.set(base, { entry, savings });
  }

  const sorted = [...candidates.values()].sort((a, b) => (b.entry.metacritic || 0) - (a.entry.metacritic || 0) || b.savings - a.savings);
  const room = Math.min(AUTO_MAX_NEW_PER_RUN, AUTO_MAX_TOTAL - autoGames.length);
  return sorted.slice(0, room).map((c) => c.entry);
}

async function main() {
  await mkdir(DATA_DIR, { recursive: true });
  const site = await loadSiteLogic();

  const prevAuto = await readJsonIfExists(path.join(DATA_DIR, 'auto-goat.json'));
  const autoGames = Array.isArray(prevAuto && prevAuto.games) ? prevAuto.games.filter((g) => g && g.name) : [];
  registerAutoGames(site, autoGames);

  await updateFreebies(site);

  const prevDealsFile = await readJsonIfExists(path.join(DATA_DIR, 'live-deals.json'));
  const prevDeals = Array.isArray(prevDealsFile && prevDealsFile.deals) ? prevDealsFile.deals : [];

  const rawDeals = [];
  const storeStatus = {};
  for (const storeId of Object.keys(STORES)) {
    try {
      const list = await scanStore(storeId);
      storeStatus[storeId] = true;
      rawDeals.push(...list);
      console.log(`Store ${STORES[storeId].key}: scanned ${list.length} deals`);
    } catch (err) {
      storeStatus[storeId] = false;
      console.error(`Store ${STORES[storeId].key} failed: ${err.message}`);
    }
    await sleep(STORE_SLEEP_MS);
  }

  if (!Object.values(storeStatus).some(Boolean)) {
    console.error('All stores failed. Old deal data kept.');
    return;
  }

  // Add new great games found on big sales to the watched list.
  const autoNew = findNewGoatGames(site, rawDeals, autoGames);
  if (autoNew.length > 0 || !prevAuto) {
    const games = [...autoGames, ...autoNew];
    registerAutoGames(site, autoNew);
    await saveData('auto-goat.json', { games });
    if (autoNew.length > 0) {
      console.log(`Added ${autoNew.length} new GOAT games: ${autoNew.map((g) => g.name).join(' | ')}`);
    }
  }

  const deals = buildDeals(site, rawDeals, prevDeals, storeStatus);
  await saveData('live-deals.json', { deals });
  console.log(`Deals: ${deals.length} live GOAT deals`);
}

main().catch((err) => {
  console.error('Bot failed:', err && err.stack ? err.stack : err);
  process.exitCode = 1;
});
