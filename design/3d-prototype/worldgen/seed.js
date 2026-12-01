// Civilight worldgen — seeds.
// A seed is one line: `<biomeKey>-<number>` (e.g. `coast-48213`). One seed = one biome.
// Pure module (no DOM, no GPU): runs in node for tests.

import { BIOMES, BIOME_KEYS } from './biomes.js';

export const SEED_MAX = 99999;

/** 32-bit string hash (FNV-1a + murmur finaliser). */
export function hash32(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
  return h >>> 0;
}

/** mulberry32 PRNG → () => [0, 1). */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Independent stream for one aspect of the world, so changing one option never reshuffles the others. */
export function stream(seedStr, name) { return rng(hash32(seedStr + '#' + name)); }

/** Small helpers on top of a stream. */
export function rnd(r) {
  return {
    f: (a = 0, b = 1) => a + (b - a) * r(),
    i: (a, b) => a + Math.floor(r() * (b - a + 1)),
    pick: (arr) => arr[Math.floor(r() * arr.length)],
    chance: (p) => r() < p,
    weighted: (pairs) => { let s = 0; for (const [, w] of pairs) s += w; let x = r() * s; for (const [v, w] of pairs) { x -= w; if (x <= 0) return v; } return pairs[pairs.length - 1][0]; },
    raw: r,
  };
}

const lev = (a, b) => {
  const m = a.length, n = b.length, d = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)]);
  for (let j = 1; j <= n; j++) d[0][j] = j;
  for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[m][n];
};

/** Closest biome key to free text (key, Korean label, or a typo). */
export function suggestBiome(text) {
  const t = String(text || '').trim().toLowerCase();
  if (!t) return null;
  let best = null, bd = Infinity;
  for (const b of BIOMES) {
    for (const cand of [b.key.toLowerCase(), b.label]) {
      if (cand === t) return b.key;
      const d = cand.startsWith(t) || t.startsWith(cand) ? 0.5 : lev(t, cand) / Math.max(cand.length, 1);
      if (d < bd) { bd = d; best = b.key; }
    }
  }
  return bd <= 0.6 ? best : null;
}

/** Normalise user input: full-width digits, spaces, case, separators. */
export function normalizeSeedText(text) {
  return String(text ?? '')
    .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xff10 + 48))
    .replace(/[\s_·:/]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').trim();
}

const KEY_BY_LOWER = new Map(BIOME_KEYS.map((k) => [k.toLowerCase(), k]));

/**
 * Parse a seed line. Returns { ok, seed, biome, number, message, suggestion }.
 * - `coast-48213` → ok
 * - `48213`       → current biome (opts.currentBiome) with that number
 * - `coast`       → that biome with a new random number (opts.randomNumber)
 * - typo / unknown → ok:false + message + closest biome suggestion
 */
export function parseSeed(text, opts = {}) {
  const t = normalizeSeedText(text);
  if (!t) return { ok: false, message: '시드를 입력하세요' };
  const num = /^\d{1,5}$/.test(t) ? +t : null;
  if (num != null) {
    const biome = opts.currentBiome || 'coast';
    return { ok: true, biome, number: num, seed: formatSeed(biome, num) };
  }
  const m = t.match(/^([A-Za-z]+)(?:-(\d{1,5}))?$/);
  if (m) {
    const key = KEY_BY_LOWER.get(m[1].toLowerCase());
    if (key) {
      const number = m[2] != null ? +m[2] : (opts.randomNumber ?? Math.floor(Math.random() * (SEED_MAX + 1)));
      return { ok: true, biome: key, number, seed: formatSeed(key, number) };
    }
  }
  const word = t.split('-')[0];
  const sug = suggestBiome(word);
  return { ok: false, message: '형식: 영문 바이옴 키-숫자 (예: coast-48213)', suggestion: sug };
}

export function formatSeed(biome, number) { return `${biome}-${String(number).padStart(5, '0')}`; }

/** New random seed (optionally keeping the biome). */
export function randomSeed(biome = null, r = Math.random) {
  const b = biome || BIOME_KEYS[Math.floor(r() * BIOME_KEYS.length)];
  return formatSeed(b, Math.floor(r() * (SEED_MAX + 1)));
}

/** Default seed from a project / place key (never stored; the same key always gives the same seed). */
export function seedFromKey(key, biome = null) {
  const h = hash32('civilight:' + key);
  const b = biome || BIOME_KEYS[h % BIOME_KEYS.length];
  return formatSeed(b, (h >>> 8) % (SEED_MAX + 1));
}

/** "Copy with settings": seed + options packed into one short text code; and back. */
export function encodeShare(seed, settings) {
  const json = JSON.stringify(settings || {});
  const b64 = typeof btoa === 'function' ? btoa(unescape(encodeURIComponent(json))) : Buffer.from(json, 'utf8').toString('base64');
  return `${seed}~${b64.replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_')}`;
}
export function decodeShare(text) {
  const t = String(text || '').trim();
  const i = t.indexOf('~');
  if (i < 0) { const p = parseSeed(t); return p.ok ? { seed: p.seed, settings: null } : null; }
  const p = parseSeed(t.slice(0, i)); if (!p.ok) return null;
  try {
    let b = t.slice(i + 1).replace(/-/g, '+').replace(/_/g, '/'); while (b.length % 4) b += '=';
    const json = typeof atob === 'function' ? decodeURIComponent(escape(atob(b))) : Buffer.from(b, 'base64').toString('utf8');
    return { seed: p.seed, settings: JSON.parse(json) };
  } catch { return null; }
}
