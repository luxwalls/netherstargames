// NetherStar Games - Cloudflare Worker (stateless).
// The user's store tokens and keys are sent by the browser on each request and are never stored here.
// No password ever reaches this Worker. Sign-in happens on each store's own official page.
// Store prices and freebie listings are fetched by the browser directly (see public/prices.js and public/freebies.js).

const CLIENT_ID = '34a02cf8f4414e29b15921876da36f9a';
const CLIENT_SECRET = 'daafbccc737745039dffe53d94fc76cf';
const OAUTH_TOKEN_URL = 'https://account-public-service-prod03.ol.epicgames.com/account/api/oauth/token';
const LIBRARY_URL = 'https://library-service.live.use1a.on.epicgames.com/library/api/public/items';
const CATALOG_URL = 'https://catalog-public-service-prod06.ol.epicgames.com/catalog/api/shared/namespace';
const LAUNCHER_UA = 'UELauncher/11.0.1-14907503+++Portal+Release-Live Windows/10.0.19041.1.256.64bit';

const STEAM_API = 'https://api.steampowered.com';

// Public GOG Galaxy client values (the same ones Heroic, Minigalaxy and gogdl use).
const GOG_CLIENT_ID = '46899977096215655';
const GOG_CLIENT_SECRET = '9d85c43b1482497dbbce61f6e4aa173a433796eeae2ca8c5f6129f2dc4de46d9';
const GOG_REDIRECT = 'https://embed.gog.com/on_login_success?origin=client';
const GOG_TOKEN_URL = 'https://auth.gog.com/token';
const GOG_OWNED_URL = 'https://embed.gog.com/user/data/games';
const GOG_PRODUCTS_URL = 'https://api.gog.com/products';
const GOG_USER_URL = 'https://embed.gog.com/userData.json';

const BROWSER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
const MAX_BODY = 100000;

// The GitHub Pages copy of the site (netherstargames) calls this Worker from its own origin.
const ALLOWED_ORIGINS = new Set(['https://luxwalls.github.io']);

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function corsHeaders(origin) {
  if (!origin || !ALLOWED_ORIGINS.has(origin)) return {};
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function json(status, data, corsOrigin = null) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...corsHeaders(corsOrigin),
    },
  });
}

async function timedFetch(url, options = {}, ms = 25000) {
  return fetch(url, {
    ...options,
    signal: AbortSignal.timeout(ms),
    redirect: options.redirect || 'follow',
  });
}

async function readJson(request) {
  const text = await request.text();
  if (text.length > MAX_BODY) throw new HttpError(413, 'Request is too large.');
  if (!text) return {};
  try {
    const data = JSON.parse(text);
    return data && typeof data === 'object' ? data : {};
  } catch {
    throw new HttpError(400, 'Request body is not valid JSON.');
  }
}

function requireToken(request) {
  const header = request.headers.get('Authorization') || '';
  const match = header.match(/^Bearer\s+(.+)$/i);
  if (!match || !match[1]) throw new HttpError(401, 'Sign in first.');
  return match[1].trim();
}

// ---------- Epic sign-in (OAuth on Epic's own page) ----------

function epicLoginUrl() {
  const redirect = new URL('https://www.epicgames.com/id/api/redirect');
  redirect.searchParams.set('clientId', CLIENT_ID);
  redirect.searchParams.set('responseType', 'code');
  const login = new URL('https://www.epicgames.com/id/login');
  login.searchParams.set('redirectUrl', redirect.toString());
  return login.toString();
}

function extractCode(input) {
  const text = String(input || '').trim();
  if (!text) return null;

  if (text.startsWith('{')) {
    try {
      const data = JSON.parse(text);
      if (data && typeof data === 'object') {
        if (typeof data.authorizationCode === 'string' && data.authorizationCode.trim()) return data.authorizationCode.trim();
        if (typeof data.code === 'string' && data.code.trim()) return data.code.trim();
        if (typeof data.redirectUrl === 'string') {
          try {
            const code = new URL(data.redirectUrl).searchParams.get('code');
            if (code) return code;
          } catch { /* ignore */ }
        }
      }
    } catch { /* not JSON, try other formats */ }
  }

  const fromUrl = text.match(/[?&]code=([A-Za-z0-9_%.-]+)/);
  if (fromUrl) {
    try { return decodeURIComponent(fromUrl[1]); } catch { return fromUrl[1]; }
  }

  if (/^[A-Za-z0-9_.-]{16,512}$/.test(text)) return text;
  return null;
}

async function signInWithCode(code) {
  const basic = btoa(`${CLIENT_ID}:${CLIENT_SECRET}`);
  const res = await timedFetch(OAUTH_TOKEN_URL, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${basic}`,
      'Content-Type': 'application/x-www-form-urlencoded',
      'User-Agent': LAUNCHER_UA,
      Accept: 'application/json',
    },
    body: new URLSearchParams({ grant_type: 'authorization_code', code, token_type: 'eg1' }),
  });

  if (!res.ok) {
    if (res.status === 400 || res.status === 401) {
      throw new HttpError(400, 'Epic did not accept that code. The code is wrong, used, or expired. Get a new code and try again.');
    }
    throw new HttpError(502, `Epic sign-in failed (${res.status}). Try again.`);
  }
  const data = await res.json();
  if (!data.access_token) throw new HttpError(502, 'Epic returned no access token.');

  const expiresIn = Number(data.expires_in) || 0;
  return {
    account: {
      displayName: data.displayName || 'Epic player',
      accountId: data.account_id || null,
    },
    accessToken: data.access_token,
    expiresAt: expiresIn > 0 ? Date.now() + expiresIn * 1000 : 0,
  };
}

// ---------- Epic library + catalog metadata ----------

async function fetchLibraryRecords(token) {
  const records = [];
  const seen = new Set();
  let cursor = null;
  let pages = 0;

  do {
    const url = new URL(LIBRARY_URL);
    url.searchParams.set('includeMetadata', 'true');
    if (cursor) url.searchParams.set('cursor', cursor);

    const res = await timedFetch(url, {
      headers: { Authorization: `Bearer ${token}`, 'User-Agent': LAUNCHER_UA, Accept: 'application/json' },
    });
    if (res.status === 401) throw new HttpError(401, 'Your Epic session ended. Sign in again.');
    if (!res.ok) throw new HttpError(502, `Epic library request failed (${res.status}).`);

    const page = await res.json();
    for (const rec of Array.isArray(page.records) ? page.records : []) {
      if (!rec || typeof rec.namespace !== 'string' || typeof rec.catalogItemId !== 'string') continue;
      const key = `${rec.namespace}|${rec.catalogItemId}`;
      if (seen.has(key)) continue;
      seen.add(key);
      records.push({
        namespace: rec.namespace,
        catalogItemId: rec.catalogItemId,
        appName: typeof rec.appName === 'string' ? rec.appName : null,
        acquisitionDate: typeof rec.acquisitionDate === 'string' ? rec.acquisitionDate : null,
      });
    }
    cursor = page.responseMetadata && page.responseMetadata.nextCursor ? page.responseMetadata.nextCursor : null;
    pages += 1;
  } while (cursor && pages < 40 && records.length < 5000);

  return records;
}

function pickImage(images) {
  if (!Array.isArray(images)) return null;
  const order = ['DieselStoreFrontTall', 'OfferImageTall', 'Thumbnail', 'DieselStoreFrontWide', 'OfferImageWide', 'Featured'];
  for (const type of order) {
    const img = images.find((i) => i && i.type === type && typeof i.url === 'string');
    if (img) return img.url;
  }
  const any = images.find((i) => i && typeof i.url === 'string');
  return any ? any.url : null;
}

function itemKind(cat) {
  if (cat && cat.mainGameItem) return 'add-on';
  const cats = Array.isArray(cat && cat.categories) ? cat.categories : [];
  if (cats.some((c) => c && typeof c.path === 'string' && /addon/i.test(c.path))) return 'add-on';
  if (cat && (cat.offerType === 'ADD_ON' || cat.offerType === 'DLC')) return 'add-on';
  return 'game';
}

function releaseDate(cat) {
  const list = Array.isArray(cat && cat.releaseInfo) ? cat.releaseInfo : [];
  const win = list.find((r) => r && typeof r.platform === 'string' && /windows/i.test(r.platform)) || list[0];
  const date = win && typeof win.date === 'string' ? win.date : null;
  return date ? date.slice(0, 10) : null;
}

function compactCatalogItem(cat) {
  if (!cat || typeof cat !== 'object') return null;
  return {
    title: typeof cat.title === 'string' ? cat.title.trim() : null,
    developer: typeof cat.developer === 'string' ? cat.developer : null,
    description: typeof cat.description === 'string' ? cat.description.trim().slice(0, 400) : null,
    releaseDate: releaseDate(cat),
    image: pickImage(cat.keyImages),
    kind: itemKind(cat),
  };
}

async function fetchCatalogGroups(token, groups) {
  const items = {};
  const work = groups.map(async (group) => {
    const url = new URL(`${CATALOG_URL}/${encodeURIComponent(group.namespace)}/bulk/items`);
    for (const id of group.ids) url.searchParams.append('id', id);
    url.searchParams.set('includeDLCDetails', 'true');
    url.searchParams.set('includeMainGameDetails', 'true');
    url.searchParams.set('country', 'US');
    url.searchParams.set('locale', 'en-US');

    const res = await timedFetch(url, {
      headers: { Authorization: `Bearer ${token}`, 'User-Agent': LAUNCHER_UA, Accept: 'application/json' },
    }, 20000);
    if (res.status === 401) throw new HttpError(401, 'Your Epic session ended. Sign in again.');
    if (!res.ok) return;
    const data = await res.json().catch(() => null);
    if (!data || typeof data !== 'object') return;
    for (const [id, raw] of Object.entries(data)) {
      const item = compactCatalogItem(raw);
      if (item) items[`${group.namespace}|${id}`] = item;
    }
  });

  const results = await Promise.allSettled(work);
  const authError = results.find((r) => r.status === 'rejected' && r.reason instanceof HttpError && r.reason.status === 401);
  if (authError) throw authError.reason;

  return items;
}

// ---------- Steam library (Steam Web API) ----------

async function resolveSteamId(key, rawInput) {
  const text = String(rawInput || '').trim();
  if (!text) throw new HttpError(400, 'Enter your Steam ID, profile link, or custom URL name.');

  const profileMatch = text.match(/\/profiles\/(\d{17})/);
  if (profileMatch) return profileMatch[1];
  if (/^\d{17}$/.test(text)) return text;

  let vanity = null;
  const idMatch = text.match(/\/id\/([A-Za-z0-9_-]+)/);
  if (idMatch) vanity = idMatch[1];
  else if (/^[A-Za-z0-9_-]{2,64}$/.test(text)) vanity = text;
  if (!vanity) throw new HttpError(400, 'Enter a Steam ID (17 digits), a profile link, or a custom URL name.');

  const url = `${STEAM_API}/ISteamUser/ResolveVanityURL/v1/?key=${encodeURIComponent(key)}&vanityurl=${encodeURIComponent(vanity)}`;
  const res = await timedFetch(url, { headers: { 'User-Agent': BROWSER_UA, Accept: 'application/json' } });
  if (res.status === 403 || res.status === 401) throw new HttpError(400, 'Steam did not accept that API key. Check the key and try again.');
  if (!res.ok) throw new HttpError(502, `Steam profile lookup failed (${res.status}).`);
  const data = await res.json().catch(() => null);
  const sid = data && data.response && data.response.success === 1 ? String(data.response.steamid) : null;
  if (!sid) throw new HttpError(400, 'Steam could not find that profile. Check the Steam ID or custom URL name.');
  return sid;
}

async function fetchSteamLibrary(key, rawSteamId) {
  const steamid = await resolveSteamId(key, rawSteamId);

  const ownedUrl = `${STEAM_API}/IPlayerService/GetOwnedGames/v1/?key=${encodeURIComponent(key)}&steamid=${encodeURIComponent(steamid)}&include_appinfo=1&include_played_free_games=1`;
  const summaryUrl = `${STEAM_API}/ISteamUser/GetPlayerSummaries/v2/?key=${encodeURIComponent(key)}&steamids=${encodeURIComponent(steamid)}`;

  const [ownedRes, summaryRes] = await Promise.all([
    timedFetch(ownedUrl, { headers: { 'User-Agent': BROWSER_UA, Accept: 'application/json' } }, 30000),
    timedFetch(summaryUrl, { headers: { 'User-Agent': BROWSER_UA, Accept: 'application/json' } }).catch(() => null),
  ]);

  if (ownedRes.status === 403 || ownedRes.status === 401) {
    throw new HttpError(400, 'Steam did not accept that API key. Check the key and try again.');
  }
  if (!ownedRes.ok) throw new HttpError(502, `Steam library request failed (${ownedRes.status}).`);
  const ownedData = await ownedRes.json().catch(() => null);
  const games = ownedData && ownedData.response && Array.isArray(ownedData.response.games) ? ownedData.response.games : [];
  if (games.length === 0) {
    throw new HttpError(400, 'Steam returned no games. Check the Steam ID, and set your Steam profile Game details to public.');
  }

  let displayName = 'Steam player';
  if (summaryRes && summaryRes.ok) {
    const summary = await summaryRes.json().catch(() => null);
    const player = summary && summary.response && Array.isArray(summary.response.players) ? summary.response.players[0] : null;
    if (player && typeof player.personaname === 'string' && player.personaname.trim()) displayName = player.personaname.trim();
  }

  const items = [];
  const seen = new Set();
  for (const g of games) {
    const appid = Number(g && g.appid);
    if (!Number.isFinite(appid) || appid <= 0 || seen.has(appid)) continue;
    seen.add(appid);
    const title = typeof g.name === 'string' && g.name.trim() ? g.name.trim() : `Steam app ${appid}`;
    items.push({
      key: `steam|${appid}`,
      title,
      developer: null,
      releaseDate: null,
      image: `https://cdn.cloudflare.steamstatic.com/steam/apps/${appid}/header.jpg`,
      kind: 'game',
      acquisitionDate: null,
      playtime: Number(g.playtime_forever) > 0 ? Number(g.playtime_forever) : 0,
    });
  }

  return { account: { displayName, steamId: steamid }, items };
}

// ---------- GOG sign-in (OAuth on GOG's own page) + library ----------

function gogLoginUrl() {
  const url = new URL('https://auth.gog.com/auth');
  url.searchParams.set('client_id', GOG_CLIENT_ID);
  url.searchParams.set('redirect_uri', GOG_REDIRECT);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('layout', 'client2');
  return url.toString();
}

function extractGogCode(input) {
  const text = String(input || '').trim();
  if (!text) return null;

  if (text.startsWith('{')) {
    try {
      const data = JSON.parse(text);
      if (data && typeof data === 'object') {
        if (typeof data.code === 'string' && data.code.trim()) return data.code.trim();
        if (typeof data.redirectUrl === 'string') {
          try {
            const code = new URL(data.redirectUrl).searchParams.get('code');
            if (code) return code;
          } catch { /* ignore */ }
        }
      }
    } catch { /* not JSON */ }
  }

  const fromUrl = text.match(/[?&]code=([A-Za-z0-9_%.-]+)/);
  if (fromUrl) {
    try { return decodeURIComponent(fromUrl[1]); } catch { return fromUrl[1]; }
  }

  if (/^[A-Za-z0-9_-]{20,1024}$/.test(text)) return text;
  return null;
}

async function signInGog(code) {
  const url = new URL(GOG_TOKEN_URL);
  url.searchParams.set('client_id', GOG_CLIENT_ID);
  url.searchParams.set('client_secret', GOG_CLIENT_SECRET);
  url.searchParams.set('grant_type', 'authorization_code');
  url.searchParams.set('redirect_uri', GOG_REDIRECT);
  url.searchParams.set('code', code);

  const res = await timedFetch(url, { headers: { 'User-Agent': BROWSER_UA, Accept: 'application/json' } });
  if (!res.ok) {
    if (res.status === 400 || res.status === 401 || res.status === 403) {
      throw new HttpError(400, 'GOG did not accept that code. The code is wrong, used, or expired. Copy the full link from your browser and try again.');
    }
    throw new HttpError(502, `GOG sign-in failed (${res.status}). Try again.`);
  }
  const data = await res.json().catch(() => null);
  if (!data || !data.access_token) throw new HttpError(502, 'GOG returned no access token.');

  let displayName = 'GOG player';
  try {
    const userRes = await timedFetch(GOG_USER_URL, {
      headers: { Authorization: `Bearer ${data.access_token}`, 'User-Agent': BROWSER_UA, Accept: 'application/json' },
    }, 12000);
    if (userRes.ok) {
      const user = await userRes.json().catch(() => null);
      const name = user && (user.username || user.userName || (user.user && user.user.username));
      if (typeof name === 'string' && name.trim()) displayName = name.trim();
    }
  } catch { /* keep default name */ }

  const expiresIn = Number(data.expires_in) || 0;
  return {
    account: {
      displayName,
      userId: data.user_id ? String(data.user_id) : null,
    },
    accessToken: data.access_token,
    expiresAt: expiresIn > 0 ? Date.now() + expiresIn * 1000 : 0,
  };
}

function looksLikeAddonTitle(title) {
  return /\b(dlc|expansion|season pass|soundtrack|upgrade|add-?on)\b/i.test(String(title || ''));
}

function gogImage(images) {
  if (!images || typeof images !== 'object') return null;
  const pick = images.background || images.logo2x || images.logo || images.squareIcon || images.icon;
  if (typeof pick !== 'string' || !pick) return null;
  return pick.startsWith('//') ? `https:${pick}` : pick;
}

async function fetchGogLibrary(token) {
  const ownedRes = await timedFetch(GOG_OWNED_URL, {
    headers: { Authorization: `Bearer ${token}`, 'User-Agent': BROWSER_UA, Accept: 'application/json' },
    redirect: 'manual',
  }, 20000);
  if (ownedRes.status === 401 || ownedRes.status === 403 || ownedRes.status >= 300) {
    throw new HttpError(401, 'Your GOG session ended. Sign in again.');
  }
  if (!ownedRes.ok) throw new HttpError(502, `GOG library request failed (${ownedRes.status}).`);
  const ownedData = await ownedRes.json().catch(() => null);
  const owned = [];
  const seen = new Set();
  for (const raw of Array.isArray(ownedData && ownedData.owned) ? ownedData.owned : []) {
    const id = Number(raw);
    if (!Number.isFinite(id) || id <= 0 || seen.has(id)) continue;
    seen.add(id);
    owned.push(id);
    if (owned.length >= 2000) break;
  }
  if (owned.length === 0) return { items: [], truncated: false };

  // api.gog.com/products accepts up to 50 ids per call. 2000 ids -> 40 calls (Worker limit is 50).
  const batches = [];
  for (let i = 0; i < owned.length; i += 50) batches.push(owned.slice(i, i + 50));

  const items = [];
  const results = await Promise.allSettled(batches.map(async (ids) => {
    const url = `${GOG_PRODUCTS_URL}?ids=${ids.join(',')}`;
    const res = await timedFetch(url, { headers: { 'User-Agent': BROWSER_UA, Accept: 'application/json' } }, 20000);
    if (!res.ok) return [];
    const list = await res.json().catch(() => null);
    return Array.isArray(list) ? list : [];
  }));

  for (const result of results) {
    if (result.status !== 'fulfilled') continue;
    for (const p of result.value) {
      if (!p || p.id == null) continue;
      const title = typeof p.title === 'string' && p.title.trim() ? p.title.trim() : null;
      if (!title) continue;
      const gt = String(p.game_type || '').toLowerCase();
      const kind = (gt && gt !== 'game') || looksLikeAddonTitle(title) ? 'add-on' : 'game';
      items.push({
        key: `gog|${p.id}`,
        title,
        developer: typeof p.developer === 'string' ? p.developer : null,
        releaseDate: typeof p.release_date === 'string' ? p.release_date.slice(0, 10) : null,
        image: gogImage(p.images),
        kind,
        acquisitionDate: null,
        playtime: 0,
      });
    }
  }

  return { items, truncated: owned.length >= 2000 };
}

// ---------- API ----------

async function handleApi(request, url, corsOrigin) {
  const route = `${request.method} ${url.pathname}`;

  if (route === 'GET /api/login-url') {
    return json(200, { url: epicLoginUrl() }, corsOrigin);
  }

  if (route === 'POST /api/login') {
    const body = await readJson(request);
    const code = extractCode(body.input);
    if (!code) {
      throw new HttpError(400, 'Could not find a login code in that text. Copy the full JSON block from the Epic page and try again.');
    }
    return json(200, await signInWithCode(code), corsOrigin);
  }

  if (route === 'GET /api/library') {
    const token = requireToken(request);
    const records = await fetchLibraryRecords(token);
    return json(200, { records }, corsOrigin);
  }

  if (route === 'POST /api/catalog') {
    const token = requireToken(request);
    const body = await readJson(request);
    const groups = Array.isArray(body.groups) ? body.groups : [];
    if (groups.length === 0 || groups.length > 15) throw new HttpError(400, 'Send 1 to 15 groups.');
    let totalIds = 0;
    for (const group of groups) {
      if (!group || typeof group.namespace !== 'string' || !/^[A-Za-z0-9_.-]{1,80}$/.test(group.namespace)) {
        throw new HttpError(400, 'Invalid group.');
      }
      if (!Array.isArray(group.ids) || group.ids.length === 0 || group.ids.length > 25) {
        throw new HttpError(400, 'Each group needs 1 to 25 ids.');
      }
      if (!group.ids.every((id) => typeof id === 'string' && /^[A-Za-z0-9_.-]{1,128}$/.test(id))) {
        throw new HttpError(400, 'Invalid id.');
      }
      totalIds += group.ids.length;
    }
    if (totalIds > 150) throw new HttpError(400, 'Too many ids.');
    const items = await fetchCatalogGroups(token, groups);
    return json(200, { items }, corsOrigin);
  }

  if (route === 'POST /api/steam/library') {
    const body = await readJson(request);
    const key = typeof body.key === 'string' ? body.key.trim() : '';
    if (!/^[A-Fa-f0-9]{32}$/.test(key)) {
      throw new HttpError(400, 'That Steam API key does not look right. It must be 32 letters and numbers.');
    }
    const steamId = typeof body.steamId === 'string' ? body.steamId : '';
    return json(200, await fetchSteamLibrary(key, steamId), corsOrigin);
  }

  if (route === 'GET /api/gog-login-url') {
    return json(200, { url: gogLoginUrl() }, corsOrigin);
  }

  if (route === 'POST /api/gog/login') {
    const body = await readJson(request);
    const code = extractGogCode(body.input);
    if (!code) {
      throw new HttpError(400, 'Could not find a GOG login code in that text. Copy the full link from your browser after GOG login and try again.');
    }
    return json(200, await signInGog(code), corsOrigin);
  }

  if (route === 'GET /api/gog/library') {
    const token = requireToken(request);
    const data = await fetchGogLibrary(token);
    return json(200, data, corsOrigin);
  }

  throw new HttpError(404, 'Not found.');
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname.startsWith('/api/')) {
      const origin = request.headers.get('Origin');
      const crossOrigin = Boolean(origin && origin !== url.origin);
      const allowedCross = crossOrigin && ALLOWED_ORIGINS.has(origin);
      if (crossOrigin && !allowedCross) return json(403, { error: 'Bad origin.' });

      if (request.method === 'OPTIONS') {
        if (!allowedCross) return new Response(null, { status: 204 });
        return new Response(null, { status: 204, headers: corsHeaders(origin) });
      }

      const corsOrigin = allowedCross ? origin : null;
      try {
        return await handleApi(request, url, corsOrigin);
      } catch (err) {
        if (err instanceof HttpError) return json(err.status, { error: err.message }, corsOrigin);
        return json(500, { error: 'Something went wrong on the server. Try again.' }, corsOrigin);
      }
    }

    return env.ASSETS.fetch(request);
  },
};

export { extractCode, epicLoginUrl, extractGogCode, gogLoginUrl, looksLikeAddonTitle };
