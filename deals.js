// NetherStar Games — Hot Deals ("GOAT deals").
// Finds big discounts (90%+ off, under $8) on a hand-picked list of great games.
// Data comes from the CheapShark public API, called directly from the browser (or service worker).
// No API key is needed. Prices are in US dollars.

const DEAL_API = 'https://www.cheapshark.com/api/1.0';
const DEAL_MAX_PRICE = 20;
const DEAL_MIN_DISCOUNT = 75;
const DEAL_CACHE_MS = 10 * 60 * 1000;

const DEAL_STORES = {
  '1': { key: 'steam', name: 'Steam', prefer: true },
  '7': { key: 'gog', name: 'GOG', prefer: true },
  '25': { key: 'epic', name: 'Epic Games Store', prefer: true },
};

// Hand-picked GOAT games. "ids" are CheapShark game IDs (exact match).
// "aliases" are store listing titles that also count as this game.
const GOAT_GAMES = [
  { name: 'The Elder Scrolls V: Skyrim Special Edition', id: '160759', steamAppId: '489830', aliases: ['The Elder Scrolls V: Skyrim Special Edition', 'The Elder Scrolls V: Skyrim', 'Skyrim', 'Skyrim Special Edition', 'Skyrim Legendary Edition', 'The Elder Scrolls V: Skyrim Legendary Edition', 'The Elder Scrolls V: Skyrim Anniversary Edition'] },
  { name: 'The Elder Scrolls IV: Oblivion Game of the Year Edition', id: '124', aliases: ['The Elder Scrolls IV: Oblivion Game of the Year Edition', 'The Elder Scrolls IV: Oblivion Game of the Year Edition Deluxe', 'Oblivion Game of the Year Edition'] },
  { name: 'The Elder Scrolls III: Morrowind Game of the Year Edition', id: '119', steamAppId: '22320', aliases: ['The Elder Scrolls III: Morrowind Game of the Year Edition', 'Morrowind Game of the Year Edition'] },
  { name: 'The Witcher 3: Wild Hunt - Complete Edition', aliases: ['The Witcher 3: Wild Hunt - Complete Edition', 'The Witcher 3: Wild Hunt', 'The Witcher 3 Wild Hunt Complete Edition', 'The Witcher 3: Wild Hunt - Game of the Year Edition'] },
  { name: 'The Witcher 2: Assassins of Kings Enhanced Edition', id: '5572', steamAppId: '20920', aliases: ['The Witcher 2: Assassins of Kings Enhanced Edition', 'The Witcher 2'] },
  { name: 'Grand Theft Auto V Enhanced', id: '298615', steamAppId: '3240220', aliases: ['Grand Theft Auto V', 'Grand Theft Auto V Enhanced', 'Grand Theft Auto V Premium Edition', 'Grand Theft Auto V: Premium Edition', 'Grand Theft Auto V: Premium Edition & Great White Shark Card Bundle', 'GTA V', 'GTA 5'] },
  { name: 'Grand Theft Auto IV: The Complete Edition', aliases: ['Grand Theft Auto IV', 'Grand Theft Auto IV: The Complete Edition'] },
  { name: 'Red Dead Redemption 2', id: '206516', steamAppId: '1174180', aliases: ['Red Dead Redemption 2', 'Red Dead Redemption 2: Ultimate Edition'] },
  { name: 'Cyberpunk 2077', id: '202350', steamAppId: '1091500', aliases: ['Cyberpunk 2077', 'Cyberpunk 2077 Ultimate Edition'] },
  { name: 'Dark Souls III', id: '144565', steamAppId: '374320', aliases: ['Dark Souls III', 'Dark Souls III Deluxe Edition'] },
  { name: 'Dark Souls Remastered', id: '186657', steamAppId: '570940', aliases: ['Dark Souls Remastered', 'Dark Souls: Remastered'] },
  { name: 'Dark Souls II: Scholar of the First Sin', aliases: ['Dark Souls II: Scholar of the First Sin', 'Dark Souls II'] },
  { name: 'Sekiro: Shadows Die Twice - GOTY Edition', id: '222286', steamAppId: '814380', aliases: ['Sekiro: Shadows Die Twice - GOTY Edition', 'Sekiro: Shadows Die Twice', 'Sekiro Shadows Die Twice GOTY Edition'] },
  { name: 'ELDEN RING', id: '236717', steamAppId: '1245620', aliases: ['ELDEN RING', 'Elden Ring'] },
  { name: "Baldur's Gate 3", id: '202278', steamAppId: '1086940', aliases: ["Baldur's Gate 3", 'Baldurs Gate 3'] },
  { name: 'Fallout: New Vegas', id: '80', steamAppId: '22380', aliases: ['Fallout: New Vegas', 'Fallout New Vegas Ultimate Edition'] },
  { name: 'Fallout 4', id: '144222', steamAppId: '377160', aliases: ['Fallout 4', 'Fallout 4 Game of the Year Edition', 'Fallout 4 GOTY Edition'] },
  { name: 'Mass Effect Legendary Edition', id: '225750', steamAppId: '1328670', aliases: ['Mass Effect Legendary Edition'] },
  { name: 'Dragon Age: Origins - Ultimate Edition', id: '105', steamAppId: '47810', aliases: ['Dragon Age: Origins - Ultimate Edition', 'Dragon Age: Origins'] },
  { name: 'Portal 2', id: '36', steamAppId: '620', aliases: ['Portal 2'] },
  { name: 'Portal', id: '82', steamAppId: '400', aliases: ['Portal'] },
  { name: 'Half-Life 2', id: '59', steamAppId: '220', aliases: ['Half-Life 2'] },
  { name: 'Half-Life', id: '75', steamAppId: '70', aliases: ['Half-Life'] },
  { name: 'BioShock Infinite', id: '93503', aliases: ['BioShock Infinite', 'BioShock Infinite: Complete Edition'] },
  { name: 'BioShock', id: '128', aliases: ['BioShock', 'BioShock Remastered'] },
  { name: 'BioShock 2', aliases: ['BioShock 2', 'BioShock 2 Remastered'] },
  { name: 'Batman: Arkham Knight', id: '107598', steamAppId: '208650', aliases: ['Batman: Arkham Knight', 'Batman Arkham Knight', 'Batman: Arkham Knight Premium Edition'] },
  { name: 'Batman: Arkham Asylum Game of the Year Edition', id: '146', steamAppId: '35140', aliases: ['Batman: Arkham Asylum Game of the Year Edition', 'Batman Arkham Asylum Game of the Year Edition', 'Batman: Arkham Asylum'] },
  { name: 'Batman: Arkham City - Game of the Year Edition', id: '89095', steamAppId: '200260', aliases: ['Batman: Arkham City - Game of the Year Edition', 'Batman Arkham City Game of the Year Edition', 'Batman: Arkham City'] },
  { name: 'Borderlands 2', id: '88304', steamAppId: '49520', aliases: ['Borderlands 2', 'Borderlands 2 Game of the Year Edition'] },
  { name: 'Dishonored', id: '88611', steamAppId: '205100', aliases: ['Dishonored', 'Dishonored Definitive Edition'] },
  { name: 'Dishonored 2', id: '153782', steamAppId: '403640', aliases: ['Dishonored 2'] },
  { name: 'DOOM Eternal', id: '202356', steamAppId: '782330', aliases: ['DOOM Eternal', 'Doom Eternal'] },
  { name: 'DOOM', id: '144427', steamAppId: '379720', aliases: ['DOOM', 'Doom (2016)'] },
  { name: 'Titanfall 2', id: '153781', steamAppId: '1237970', aliases: ['Titanfall 2', 'Titanfall 2: Ultimate Edition'] },
  { name: 'Hollow Knight', aliases: ['Hollow Knight'] },
  { name: 'Hades', aliases: ['Hades'] },
  { name: 'Hades II', aliases: ['Hades II', 'Hades 2'] },
  { name: 'Stardew Valley', aliases: ['Stardew Valley'] },
  { name: 'Terraria', aliases: ['Terraria'] },
  { name: 'Cuphead', aliases: ['Cuphead'] },
  { name: 'Celeste', aliases: ['Celeste'] },
  { name: 'Undertale', aliases: ['Undertale'] },
  { name: 'Disco Elysium - The Final Cut', aliases: ['Disco Elysium - The Final Cut', 'Disco Elysium The Final Cut', 'Disco Elysium'] },
  { name: 'Divinity: Original Sin 2 - Definitive Edition', aliases: ['Divinity: Original Sin 2 - Definitive Edition', 'Divinity Original Sin 2 Definitive Edition', 'Divinity: Original Sin 2', 'Divinity: Original Sin - Enhanced Edition'] },
  { name: 'Resident Evil 4', aliases: ['Resident Evil 4', 'Resident Evil 4 (2023)', 'Resident Evil 4 Remake'] },
  { name: 'Resident Evil 2', aliases: ['Resident Evil 2', 'Resident Evil 2 (2019)', 'Resident Evil 2 Remake'] },
  { name: 'God of War', aliases: ['God of War'] },
  { name: 'Horizon Zero Dawn', aliases: ['Horizon Zero Dawn', 'Horizon Zero Dawn Complete Edition', 'Horizon Zero Dawn - Complete Edition'] },
  { name: 'Death Stranding', aliases: ['Death Stranding', "Death Stranding Director's Cut"] },
  { name: 'Control Ultimate Edition', aliases: ['Control Ultimate Edition', 'Control'] },
  { name: 'Metro Exodus', aliases: ['Metro Exodus', 'Metro Exodus Gold Edition', 'Metro Exodus Enhanced Edition'] },
  { name: 'Dying Light', aliases: ['Dying Light', 'Dying Light Enhanced Edition', 'Dying Light: The Following'] },
  { name: "Sid Meier's Civilization VI", aliases: ["Sid Meier's Civilization VI", 'Civilization VI', 'Civilization 6'] },
  { name: 'XCOM 2', aliases: ['XCOM 2', 'XCOM 2 Collection'] },
  { name: 'Star Wars Jedi: Fallen Order', aliases: ['Star Wars Jedi: Fallen Order', 'Star Wars Jedi Fallen Order'] },
  { name: 'Age of Empires II: Definitive Edition', aliases: ['Age of Empires II: Definitive Edition', 'Age of Empires II Definitive Edition'] },
  { name: 'Company of Heroes 2', aliases: ['Company of Heroes 2'] },
  { name: "Assassin's Creed IV Black Flag", aliases: ["Assassin's Creed IV Black Flag", "Assassin's Creed IV: Black Flag"] },
  { name: 'Far Cry 3', aliases: ['Far Cry 3'] },
  { name: 'Sleeping Dogs: Definitive Edition', aliases: ['Sleeping Dogs: Definitive Edition', 'Sleeping Dogs Definitive Edition'] },
  { name: 'Max Payne 3', aliases: ['Max Payne 3'] },
  { name: 'L.A. Noire', aliases: ['L.A. Noire', 'LA Noire'] },
  { name: 'Mafia: Definitive Edition', aliases: ['Mafia: Definitive Edition', 'Mafia Definitive Edition'] },
  { name: 'Wolfenstein: The New Order', aliases: ['Wolfenstein: The New Order', 'Wolfenstein The New Order'] },
  { name: 'Prey', aliases: ['Prey'] },
  { name: 'Alien: Isolation', aliases: ['Alien: Isolation', 'Alien Isolation'] },
  { name: 'Mad Max', aliases: ['Mad Max', 'Mad Max (2015)'] },
  { name: 'Middle-earth: Shadow of Mordor', aliases: ['Middle-earth: Shadow of Mordor', 'Middle-earth Shadow of Mordor', 'Middle-earth: Shadow of Mordor - Game of the Year Edition'] },
  { name: 'Middle-earth: Shadow of War', aliases: ['Middle-earth: Shadow of War', 'Middle-earth Shadow of War', 'Middle-earth: Shadow of War Definitive Edition'] },
  { name: 'NieR: Automata', aliases: ['NieR: Automata', 'Nier Automata', 'NieR:Automata'] },
  { name: 'Persona 5 Royal', aliases: ['Persona 5 Royal'] },
  { name: 'Yakuza 0', aliases: ['Yakuza 0'] },
  { name: 'Monster Hunter: World', aliases: ['Monster Hunter: World', 'Monster Hunter World'] },
  { name: 'Devil May Cry 5', aliases: ['Devil May Cry 5', 'Devil May Cry 5 + Vergil'] },
  { name: 'It Takes Two', aliases: ['It Takes Two'] },
  { name: 'Subnautica', aliases: ['Subnautica'] },
  { name: "No Man's Sky", aliases: ["No Man's Sky", 'No Mans Sky'] },
  { name: 'Outer Wilds', aliases: ['Outer Wilds'] },
  { name: 'Slay the Spire', aliases: ['Slay the Spire'] },
  { name: 'Dead Cells', aliases: ['Dead Cells'] },
  { name: 'Left 4 Dead 2', aliases: ['Left 4 Dead 2'] },
  { name: "Garry's Mod", aliases: ["Garry's Mod", 'Garrys Mod'] },
  { name: 'Valheim', aliases: ['Valheim'] },
  { name: 'Project Zomboid', aliases: ['Project Zomboid'] },
  { name: 'RimWorld', aliases: ['RimWorld'] },
  { name: 'Kenshi', aliases: ['Kenshi'] },
  { name: 'Mount & Blade II: Bannerlord', aliases: ['Mount & Blade II: Bannerlord', 'Mount and Blade II Bannerlord'] },
  { name: 'Total War: Warhammer II', aliases: ['Total War: Warhammer II', 'Total War Warhammer II'] },
  { name: 'Total War: Shogun 2', aliases: ['Total War: Shogun 2', 'Total War Shogun 2'] },
  { name: "Sid Meier's Civilization V", aliases: ["Sid Meier's Civilization V", 'Civilization V', 'Civilization 5', "Sid Meier's Civilization V: Complete Edition"] },
  { name: 'Halo: The Master Chief Collection', aliases: ['Halo: The Master Chief Collection', 'Halo The Master Chief Collection'] },
  { name: 'Ori and the Will of the Wisps', aliases: ['Ori and the Will of the Wisps'] },
  { name: 'Ori and the Blind Forest', aliases: ['Ori and the Blind Forest', 'Ori and the Blind Forest: Definitive Edition'] },
  { name: 'Rayman Legends', aliases: ['Rayman Legends'] },
  { name: 'South Park: The Stick of Truth', aliases: ['South Park: The Stick of Truth', 'South Park The Stick of Truth'] },
  { name: 'What Remains of Edith Finch', aliases: ['What Remains of Edith Finch'] },
  { name: 'INSIDE', aliases: ['INSIDE', 'Inside'] },
  { name: 'Limbo', aliases: ['Limbo', 'LIMBO'] },
  { name: 'Little Nightmares', aliases: ['Little Nightmares'] },
  { name: 'Outlast', aliases: ['Outlast'] },
  { name: 'SOMA', aliases: ['SOMA', 'Soma'] },
  { name: 'Star Wars: Knights of the Old Republic', aliases: ['Star Wars: Knights of the Old Republic', 'Star Wars Knights of the Old Republic'] },
  { name: 'Star Wars Battlefront II', aliases: ['Star Wars Battlefront II', 'Star Wars Battlefront II (Classic)'] },
  { name: 'Darkest Dungeon', aliases: ['Darkest Dungeon'] },
  { name: 'Enter the Gungeon', aliases: ['Enter the Gungeon'] },
  { name: 'Katana ZERO', aliases: ['Katana ZERO', 'Katana Zero'] },
  { name: 'Hotline Miami', aliases: ['Hotline Miami'] },
  { name: 'Mark of the Ninja', aliases: ['Mark of the Ninja', 'Mark of the Ninja: Remastered'] },
  { name: 'Bastion', aliases: ['Bastion'] },
  { name: 'Transistor', aliases: ['Transistor'] },
  { name: 'Furi', aliases: ['Furi'] },
];

// Load goat-more.js when the page did not include it as its own script tag.
if (typeof GOAT_MORE === 'undefined' && typeof XMLHttpRequest !== 'undefined' && typeof document !== 'undefined') {
  try {
    const xhr = new XMLHttpRequest();
    xhr.open('GET', new URL('./goat-more.js', document.baseURI).href, false);
    xhr.send();
    if ((xhr.status === 200 || xhr.status === 0) && xhr.responseText) (0, eval)(xhr.responseText);
  } catch { /* keep the base list */ }
}

// Older GOAT list plus the many extra titles in goat-more.js.
if (typeof GOAT_MORE !== 'undefined' && Array.isArray(GOAT_MORE)) {
  const known = new Set(GOAT_GAMES.map((g) => nsDealNorm(g.name)));
  for (const game of GOAT_MORE) {
    if (game && game.name && !known.has(nsDealNorm(game.name))) {
      known.add(nsDealNorm(game.name));
      GOAT_GAMES.push(game);
    }
  }
}

function nsDealNorm(s) {
  return String(s || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/['\u2019`]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[™®©]/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

// Removes common edition words from the end of a title so "Fallout 4: GOTY Edition"
// still matches "Fallout 4".
const DEAL_EDITION_RE = /(?:^|\s)(?:game of the year|goty|deluxe|ultimate|complete|definitive|gold|premium|enhanced|remastered|remaster|remake|special|legendary|collectors|anniversary|digital|standard|essential|essentials|elite|royal|champion|directors cut|final cut|the final cut)(?:\s+edition)?$/;
function nsDealBase(s) {
  let n = nsDealNorm(s);
  for (let i = 0; i < 6; i++) {
    const next = n.replace(DEAL_EDITION_RE, '').replace(/\s+edition$/, '').trim();
    if (next === n) break;
    n = next;
  }
  return n;
}

// DLC, soundtracks and add-ons are not full games.
const DEAL_ADDON_RE = /\b(soundtrack|season pass|expansion pass|expansion|dlc|add-?on|upgrade|costume|outfit|skin|starter pack|booster|currency|founder'?s pack)\b/i;

const GOAT_BY_ID = new Map();
const GOAT_BY_STEAM = new Map();
const GOAT_BY_ALIAS = new Map();
const GOAT_BY_BASE = new Map();
for (const game of GOAT_GAMES) {
  if (game.id) GOAT_BY_ID.set(String(game.id), game);
  if (game.steamAppId) GOAT_BY_STEAM.set(String(game.steamAppId), game);
  for (const title of [game.name, ...(game.aliases || [])]) {
    const key = nsDealNorm(title);
    if (!key) continue;
    if (!GOAT_BY_ALIAS.has(key)) GOAT_BY_ALIAS.set(key, game);
    const base = nsDealBase(title);
    if (base && !GOAT_BY_BASE.has(base)) GOAT_BY_BASE.set(base, game);
  }
}

function matchGoat(deal) {
  if (!deal) return null;
  const title = String(deal.title || '');
  if (DEAL_ADDON_RE.test(title)) return null;
  if (deal.gameID && GOAT_BY_ID.has(String(deal.gameID))) return GOAT_BY_ID.get(String(deal.gameID));
  if (deal.steamAppID && GOAT_BY_STEAM.has(String(deal.steamAppID))) return GOAT_BY_STEAM.get(String(deal.steamAppID));
  const norm = nsDealNorm(title);
  if (GOAT_BY_ALIAS.has(norm)) return GOAT_BY_ALIAS.get(norm);
  const base = nsDealBase(title);
  if (base && GOAT_BY_BASE.has(base)) return GOAT_BY_BASE.get(base);
  return null;
}

const nsDealSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function nsDealJson(url) {
  let lastError = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    let res;
    try {
      res = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(20000) });
    } catch {
      lastError = new Error('Could not reach the price service.');
      await nsDealSleep(700 * (attempt + 1));
      continue;
    }
    if (res.status === 429 || res.status === 503) {
      lastError = new Error('The price service is busy.');
      await nsDealSleep(1500 * (attempt + 1));
      continue;
    }
    if (!res.ok) throw new Error(`The price service returned ${res.status}.`);
    return res.json();
  }
  throw lastError || new Error('The price service did not answer.');
}

// Scans one store's deals sorted by discount, and stops when the discounts drop below the minimum.
async function nsScanStoreDeals(storeId) {
  const found = [];
  for (let page = 0; page < 14; page++) {
    const url = `${DEAL_API}/deals?storeID=${storeId}&upperPrice=${DEAL_MAX_PRICE}&lowerPrice=0&onSale=1&sortBy=Savings&pageSize=60&pageNumber=${page}`;
    let list;
    try {
      list = await nsDealJson(url);
    } catch (err) {
      // Keep the pages that worked. Only fail the whole store when the first page fails.
      if (page === 0) throw err;
      break;
    }
    if (!Array.isArray(list) || list.length === 0) break;

    let pageMin = Infinity;
    for (const d of list) {
      const savings = Number(d.savings);
      const price = Number(d.salePrice);
      const retail = Number(d.normalPrice);
      if (Number.isFinite(savings)) pageMin = Math.min(pageMin, savings);
      if (!Number.isFinite(price) || !Number.isFinite(retail) || retail <= 0) continue;
      if (savings < DEAL_MIN_DISCOUNT || price > DEAL_MAX_PRICE) continue;
      const store = DEAL_STORES[String(d.storeID)];
      const game = matchGoat(d);
      if (!store || !game) continue;

      const savingsPct = Math.round((retail - price) / retail * 100);
      const appId = game.steamAppId || d.steamAppID || null;
      const image = appId
        ? `https://cdn.cloudflare.steamstatic.com/steam/apps/${appId}/header.jpg`
        : (d.thumb || null);
      found.push({
        key: `${game.name}|${store.key}|${d.dealID || `${price}`}`,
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
      });
    }
    if (!Number.isFinite(pageMin) || pageMin < DEAL_MIN_DISCOUNT) break;
    await nsDealSleep(150);
  }
  return found;
}

// ---------- Bot data (updated every 15 minutes by GitHub Actions) ----------

const NS_LIVE_DEALS_FRESH_MS = 12 * 60 * 60 * 1000;

function nsLiveDataBase() {
  return 'https://raw.githubusercontent.com/luxwalls/netherstargames/main/data/';
}

async function nsLiveJson(name) {
  const url = `${nsLiveDataBase()}${name}?v=${Math.floor(Date.now() / 300000)}`;
  const res = await fetch(url, {
    cache: 'no-store',
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`Live data returned ${res.status}.`);
  return res.json();
}

// Adds games found by the bot to the watched list.
let nsAutoGoatPromise = null;

function nsEnsureAutoGoat() {
  if (!nsAutoGoatPromise) {
    nsAutoGoatPromise = (async () => {
      try {
        const data = await nsLiveJson('auto-goat.json');
        const list = Array.isArray(data && data.games) ? data.games : [];
        for (const game of list) {
          if (!game || !game.name) continue;
          const key = nsDealNorm(game.name);
          if (key && !GOAT_BY_ALIAS.has(key)) GOAT_BY_ALIAS.set(key, game);
          const base = nsDealBase(game.name);
          if (base && !GOAT_BY_BASE.has(base)) GOAT_BY_BASE.set(base, game);
          if (game.id && !GOAT_BY_ID.has(String(game.id))) GOAT_BY_ID.set(String(game.id), game);
          if (game.steamAppId && !GOAT_BY_STEAM.has(String(game.steamAppId))) GOAT_BY_STEAM.set(String(game.steamAppId), game);
          GOAT_GAMES.push(game);
        }
      } catch { /* keep the base list */ }
    })();
  }
  return nsAutoGoatPromise;
}

let nsLiveDealsCache = { at: 0, list: null };

// Reads the deal list that the bot writes to the GitHub repo.
async function nsFetchLiveDeals(force) {
  if (!force && nsLiveDealsCache.list && Date.now() - nsLiveDealsCache.at < DEAL_CACHE_MS) return nsLiveDealsCache.list;
  const data = await nsLiveJson('live-deals.json');
  const updatedAt = Number(data && data.updatedAt) || 0;
  if (!updatedAt || Date.now() - updatedAt > NS_LIVE_DEALS_FRESH_MS) throw new Error('Live deal data is old.');
  const list = [];
  for (const d of Array.isArray(data.deals) ? data.deals : []) {
    if (!d || !d.storeKey) continue;
    const price = Number(d.price);
    const retail = Number(d.retail);
    if (!Number.isFinite(price) || !Number.isFinite(retail) || retail <= 0 || price > DEAL_MAX_PRICE) continue;
    const savingsPct = Math.round((retail - price) / retail * 100);
    if (savingsPct < DEAL_MIN_DISCOUNT) continue;
    const store = DEAL_STORES[String(d.storeId || '')] || {};
    list.push({
      key: String(d.key || `${d.goatName || d.title}|${d.storeKey}`),
      gameId: d.gameId ? String(d.gameId) : null,
      title: String(d.title || d.goatName || ''),
      goatName: d.goatName ? String(d.goatName) : null,
      storeId: String(d.storeId || ''),
      store: String(d.store || store.name || ''),
      storeKey: String(d.storeKey || store.key || ''),
      price,
      retail,
      savingsPct,
      image: d.image || null,
      dealUrl: d.dealUrl || null,
    });
  }
  list.sort((a, b) => b.savingsPct - a.savingsPct || a.price - b.price);
  nsLiveDealsCache = { at: Date.now(), list };
  return list;
}

let nsDealsCache = { at: 0, list: [] };

// Returns every current GOAT deal at 75%+ off and a price under $20.
async function fetchGoatDeals(force) {
  await nsEnsureAutoGoat();
  try {
    return await nsFetchLiveDeals(Boolean(force));
  } catch { /* bot data is missing or old: scan CheapShark live below */ }
  if (!force && nsDealsCache.list.length && Date.now() - nsDealsCache.at < DEAL_CACHE_MS) {
    return nsDealsCache.list;
  }
  const results = await Promise.allSettled(Object.keys(DEAL_STORES).map((storeId) => nsScanStoreDeals(storeId)));
  const fulfilled = results.filter((r) => r.status === 'fulfilled');
  if (fulfilled.length === 0) {
    const reason = results[0] && results[0].reason;
    throw new Error((reason && reason.message) || 'Could not reach the price service. Check your connection and try again.');
  }

  const byKey = new Map();
  for (const result of fulfilled) {
    for (const deal of result.value) {
      const prev = byKey.get(deal.key);
      if (!prev || deal.savingsPct > prev.savingsPct || (deal.savingsPct === prev.savingsPct && deal.price < prev.price)) {
        byKey.set(deal.key, deal);
      }
    }
  }
  // One card per game and store; if two listings of the same game hit the list, keep the cheaper one.
  const best = new Map();
  for (const deal of byKey.values()) {
    const pair = `${deal.goatName}|${deal.storeId}`;
    const prev = best.get(pair);
    if (!prev || deal.price < prev.price || (deal.price === prev.price && deal.savingsPct > prev.savingsPct)) {
      best.set(pair, deal);
    }
  }

  const list = [...best.values()].sort((a, b) => b.savingsPct - a.savingsPct || a.price - b.price);
  if (list.length > 0 || force) nsDealsCache = { at: Date.now(), list };
  return list;
}
