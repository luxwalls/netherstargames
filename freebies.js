// Freebie data + edition classification shared by the library and freebie views.
// Freebie listings come from the GamerPower public API (open CORS, no key needed).
// Attribution: https://www.gamerpower.com

const FREEBIES_API = 'https://www.gamerpower.com/api/giveaways?platform=pc';

const DELUXE_RE = /\b(deluxe|ultimate|complete|goty|game of the year|definitive|collector'?s?( edition)?|gold edition|premium edition|legendary edition|enhanced|remastered|remake|director'?s? cut|special edition)\b/i;

// Classifies a title as a deluxe/ultimate-type edition, or a plain game.
function classifyTitle(title) {
  return DELUXE_RE.test(String(title || '')) ? 'deluxe' : 'game';
}

const FREEBIE_STORES = ['Epic Games Store', 'Steam', 'GOG', 'Itch.io'];
const NON_PC_RE = /playstation|xbox|nintendo|switch|android|ios/i;

function parseWorth(value) {
  const n = parseFloat(String(value || '').replace(/[^0-9.]/g, ''));
  return Number.isFinite(n) ? n : 0;
}

function parseDate(value) {
  if (!value || /^n\/a$/i.test(String(value).trim())) return null;
  const d = new Date(String(value).trim().replace(' ', 'T') + 'Z');
  return Number.isNaN(d.getTime()) ? null : d.getTime();
}

function freebieType(raw) {
  const t = String(raw.type || '').toLowerCase();
  if (t.includes('dlc') || t.includes('loot')) return 'addon';
  if (t.includes('early') || t.includes('beta')) return 'early';
  if (t.includes('game')) return classifyTitle(raw.title);
  return 'other';
}

const FREEBIE_BLOCK_RE = /alienware|arena reward points/i;

function normalizeFreebie(raw) {
  if (!raw || !raw.title) return null;
  const url = raw.open_giveaway_url || raw.open_giveaway || raw.gamerpower_url || null;
  if (!url) return null;
  // Skip Alienware Arena key giveaways. They need points and mostly give nothing.
  const hay = [raw.title, raw.description, raw.instructions, url, raw.gamerpower_url].join(' ');
  if (FREEBIE_BLOCK_RE.test(hay)) return null;
  const platforms = String(raw.platforms || '')
    .split(',')
    .map((s) => s.trim())
    .filter((p) => p && !NON_PC_RE.test(p));
  const endsAt = parseDate(raw.end_date);
  if (endsAt && endsAt <= Date.now()) return null;
  return {
    id: raw.id,
    title: String(raw.title).trim(),
    worth: parseWorth(raw.worth),
    image: raw.image || raw.thumbnail || null,
    description: String(raw.description || '').trim(),
    url,
    publishedAt: parseDate(raw.published_date),
    endsAt,
    type: freebieType(raw),
    platforms,
  };
}

let freebieCache = { at: 0, list: [] };

async function fetchFreebies(force) {
  if (!force && freebieCache.list.length && Date.now() - freebieCache.at < 5 * 60 * 1000) {
    return freebieCache.list;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  let res;
  try {
    res = await fetch(FREEBIES_API, { headers: { Accept: 'application/json' }, signal: controller.signal });
  } catch {
    throw new Error('Could not reach the freebies service. Check your connection and try again.');
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) throw new Error(`The freebies service returned ${res.status}. Try again in a minute.`);
  const raw = await res.json().catch(() => null);
  if (!Array.isArray(raw)) throw new Error('The freebies service sent an unexpected answer. Try again.');
  const list = raw.map(normalizeFreebie).filter(Boolean);
  freebieCache = { at: Date.now(), list };
  return list;
}
