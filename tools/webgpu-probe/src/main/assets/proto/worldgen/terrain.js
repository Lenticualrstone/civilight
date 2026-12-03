// Civilight worldgen — terrain kinds. Pure (node-testable).
// World units: the near region is WORLD.size square around the origin, liquid level at y = 0 unless a kind says otherwise.
// Every kind returns { h(x,z), level(x,z) | null (liquid surface), ceil(x,z) | null (caves), landmark points, notes }.
// Noise layers follow the Minecraft-style split: continentalness (land / sea), erosion (smooth / rough), peaks & valleys,
// plus domain warp; each kind combines them its own way.

import { makeNoise } from '../engine.js';

export const WORLD = { size: 32, far: 520 };

const sstep = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const lerp = (a, b, t) => a + (b - a) * t;
export const T = { sstep, clamp, lerp };

/** Noise bundle for one world. */
export function layers(seed) {
  const n = makeNoise(seed), n2 = makeNoise(seed ^ 0x9e3779b9), n3 = makeNoise(seed ^ 0x51ed270b);
  const fbm = (x, z, o = 5, g = 0.5) => n.fbm2(x, z, { octaves: o, gain: g });
  const ridged = (x, z, o = 5) => {      // 0..1, sharp crests
    let a = 0.5, f = 1, s = 0, w = 1, norm = 0;
    for (let i = 0; i < o; i++) { let v = 1 - Math.abs(n2.simplex2(x * f, z * f)); v *= v; v *= w; w = clamp(v * 1.4, 0, 1); s += v * a; norm += a; a *= 0.5; f *= 2.03; }
    return s / norm;
  };
  const warp = (x, z, s = 1, k = 1) => [x + n3.fbm2(x * 0.07 * s, z * 0.07 * s, { octaves: 3 }) * 4 * k, z + n3.fbm2(x * 0.07 * s + 31.7, z * 0.07 * s - 11.3, { octaves: 3 }) * 4 * k];
  return { n, n2, n3, fbm, ridged, warp, cont: (x, z) => n.fbm2(x * 0.018, z * 0.018, { octaves: 4 }), erosion: (x, z) => n2.fbm2(x * 0.03 + 7, z * 0.03 - 3, { octaves: 3 }), pv: (x, z) => ridged(x * 0.05, z * 0.05, 4) };
}

/**
 * Build the terrain for a biome kind + type.
 * o = { kind, type, seed, r (rnd helper), height 0..1, relief 0..1, waterRatio 0..1, biome }
 */
export function makeTerrain(o) {
  const L = layers(o.seed), r = o.r;
  const H = o.height ?? 0.5, Rf = o.relief ?? 0.5, Wr = o.waterRatio ?? 0.5;
  const ang = r.f(0, Math.PI * 2), dir = [Math.cos(ang), Math.sin(ang)], perp = [-dir[1], dir[0]];
  const along = (x, z) => x * dir[0] + z * dir[1], across = (x, z) => x * perp[0] + z * perp[1];
  const res = { h: () => 0, level: null, ceil: null, marks: {}, dir, seaward: [-dir[0], -dir[1]] };
  const hills = (x, z, a = 1) => (L.fbm(x * 0.05, z * 0.05, 5) * 0.8 + L.fbm(x * 0.18, z * 0.18, 3) * 0.2) * a;
  const flat0 = () => 0;
  const K = o.kind, ty = o.type;

  if (K === 'shore' || K === 'cliffs') {
    // coastline: s > 0 land. Water ratio moves the line; bay / lagoon / cliff profiles by type.
    const off = (Wr - 0.5) * 10 + (ty === 'lagoon' ? 3 : 0);
    const bayK = ty === 'sandBay' || ty === 'cove' ? r.f(0.02, 0.045) : ty === 'glowCoast' ? 0.02 : 0;
    const cliffH = K === 'cliffs' ? lerp(2.2, 4.2, H) : ty === 'cliff' ? lerp(1.6, 3.4, H) : 0;
    const rough = ty === 'rocky' || K === 'cliffs' ? 1 : 0.35;
    const sOf = (x, z) => { const [wx, wz] = L.warp(x, z, 1, 0.45 + rough * 0.4); const a = across(wx, wz); return along(wx, wz) - off + bayK * a * a - (ty === 'rocky' ? L.fbm(x * 0.2, z * 0.2, 3) * 1.6 : 0); };
    res.coastS = sOf;
    res.h = (x, z) => {
      const s = sOf(x, z);
      let y;
      if (s < 0) {   // sea floor
        const d = -s;
        y = -Math.min(3.2, 0.05 * d + 0.018 * d * d) + L.fbm(x * 0.25, z * 0.25, 3) * 0.08 * sstep(0, 3, d);
        if (ty === 'lagoon') { const bar = Math.exp(-Math.pow((d - 6) / 1.1, 2)); y = Math.max(y, -0.45 + bar * 0.62); if (d < 6) y = Math.max(y, -0.35 - 0.02 * d); }
      } else {
        const beach = 0.045 * s + 0.012 * s * s;
        const dune = sstep(2.5, 7, s) * (0.35 + 0.5 * H) * (0.5 + 0.5 * L.fbm(x * 0.12, z * 0.12, 4));
        y = Math.min(beach, 0.6) + dune + hills(x, z, 0.8 * Rf) * sstep(5, 12, s);
        if (cliffH) {
          const cs = K === 'cliffs' ? 0.6 : 1.4;
          y = y * 0.4 + cliffH * sstep(cs, cs + 0.8, s) + hills(x, z, 0.5) * sstep(cs + 1, cs + 6, s);
          if (K === 'cliffs') {     // columnar terraces: quantise in hex cells near the cliff face
            const step = 0.55;
            const q = Math.floor(y / step) * step + step * sstep(0.85, 1, (y / step) % 1);
            y = lerp(y, q, sstep(0.2, 1.2, s) * 0.85);
          }
        }
        if (ty === 'rocky') y += Math.max(0, L.fbm(x * 0.35, z * 0.35, 3)) * 0.35 * sstep(-0.5, 2, s);
      }
      return y;
    };
    res.level = flat0;
    res.marks.shoreAt = (t) => { // a point on the shoreline (t along it)
      let p = [perp[0] * t + dir[0] * off, perp[1] * t + dir[1] * off];
      for (let i = 0; i < 12; i++) { const s = sOf(p[0], p[1]); p = [p[0] - dir[0] * s * 0.7, p[1] - dir[1] * s * 0.7]; }
      return p;
    };
  } else if (K === 'island') {
    const R0 = lerp(3.5, 8, Wr < 0.5 ? 1 - Wr : 1 - Wr) * (ty === 'lowSand' ? 0.8 : ty === 'rockIsland' || ty === 'snowRock' ? 0.7 : 1.1);
    const centers = ty === 'islets' ? [[0, 0, 1], [r.f(4, 6), r.f(-3, 3), 0.55], [r.f(-6, -4), r.f(-2, 4), 0.5]]
      : ty === 'chain' ? [-2, -1, 0, 1, 2].map((k) => [dir[0] * k * 4.2 + perp[0] * r.f(-1, 1), dir[1] * k * 4.2 + perp[1] * r.f(-1, 1), k === 0 ? 0.9 : r.f(0.45, 0.7)]) : [[0, 0, 1]];
    const peakH = { lowSand: 0.45, volcanic: lerp(3, 6, H), atoll: 0.35, islets: 0.8, chain: lerp(1.5, 3, H), rockIsland: lerp(2.2, 3.8, H),
      snowRock: lerp(1.6, 3.2, H), fjord: lerp(3, 5, H), iceShelf: 0.9, volcanicIce: lerp(2.5, 4.5, H) }[ty] ?? 1;
    res.h = (x, z) => {
      const [wx, wz] = L.warp(x, z, 1.4, 0.6);
      let best = -10;
      for (const [cx, cz, sc] of centers) {
        const d = Math.hypot(wx - cx, wz - cz) / (R0 * sc);
        let y;
        if (ty === 'atoll') { const ring = Math.exp(-Math.pow((d - 0.85) / 0.13, 2)); y = -0.55 + ring * 0.95 - (d > 1 ? 0.12 * (d - 1) * 6 : 0); if (d < 0.75) y = Math.min(y, -0.45 + 0.1 * d); }
        else {
          const prof = Math.max(0, 1 - d);
          let shape = ty === 'volcanic' || ty === 'volcanicIce' ? Math.pow(prof, 1.6) : ty === 'rockIsland' || ty === 'snowRock' || ty === 'fjord' ? Math.pow(prof, 0.7) : ty === 'iceShelf' ? sstep(0, 0.15, prof) : Math.pow(prof, 1.2);
          y = shape * peakH * sc + (d < 1.05 ? 0.05 : 0);
          if (ty === 'volcanic' || ty === 'volcanicIce') y -= Math.exp(-Math.pow(d / 0.12, 2)) * peakH * 0.35;
          if (ty === 'fjord') y -= Math.max(0, L.ridged(x * 0.09, z * 0.09, 3) - 0.55) * peakH * 2.2 * sstep(0.1, 0.5, prof);
          y += hills(x, z, 0.35 * Rf * (ty === 'lowSand' || ty === 'iceShelf' ? 0.2 : 1)) * sstep(0, 0.3, prof);
          y -= sstep(1, 2.2, d) * 2.2 + 0.1;  // sea floor falls away
        }
        best = Math.max(best, y);
      }
      return Math.max(best, -3.2) + L.fbm(x * 0.3, z * 0.3, 2) * 0.04;
    };
    res.level = flat0;
    res.marks.center = [0, 0];
  } else if (K === 'mountains') {
    const Hm = lerp(4, 11, H) * (ty === 'hills' ? 0.35 : ty === 'tableTop' ? 0.7 : 1);
    const pillars = ty === 'karst' ? Array.from({ length: 26 }, () => [r.f(-15, 15), r.f(-15, 15), r.f(0.6, 1.4), r.f(0.5, 1.1)]) : [];
    res.h = (x, z) => {
      const [wx, wz] = L.warp(x, z, 0.8, 0.7);
      let y;
      if (ty === 'hills') y = (L.fbm(wx * 0.04, wz * 0.04, 5) * 0.5 + 0.5) * Hm + hills(x, z, 0.5);
      else if (ty === 'karst') {
        y = (L.fbm(wx * 0.05, wz * 0.05, 4) * 0.5 + 0.5) * 1.2;
        for (const [px, pz, rr, hh] of pillars) { const d = Math.hypot(x - px, z - pz) / rr; if (d < 1.6) y = Math.max(y, hh * Hm * Math.pow(Math.max(0, 1 - Math.pow(d, 4)), 0.35)); }
      } else if (ty === 'tableTop') {
        const b = L.fbm(wx * 0.035, wz * 0.035, 4) * 0.5 + 0.5;
        y = sstep(0.42, 0.5, b) * Hm + sstep(0.62, 0.66, b) * Hm * 0.4 + b * 1.2;
      } else {
        const rg = L.ridged(wx * 0.045, wz * 0.045, 6);
        y = Math.pow(rg, 1.6 - 0.6 * Rf) * Hm + (L.fbm(x * 0.03, z * 0.03, 3) * 0.5 + 0.5) * 1.5;
      }
      return y;
    };
    if (o.wantLake) res.level = () => 0.3;
  } else if (K === 'river' || K === 'canyon') {
    // valley along `dir`; the river meanders across it
    const width = { meander: 0.9, gorge: 0.6, cascade: 0.8, bigFall: 1.0, braided: 2.8, delta: 2.0, creek: 0.35, lakeInlet: 0.9, paddies: 0.8, deepCanyon: 0.8, horseshoe: 0.9, slot: 0.25 }[ty] ?? 0.8;
    const amp = { meander: 4.5, horseshoe: 7, braided: 1.5, creek: 2, gorge: 1.6, slot: 1.2 }[ty] ?? 2.4;
    const freq = { meander: 0.11, horseshoe: 0.07 }[ty] ?? 0.08;
    const ph = r.f(0, 6.28);
    const centerOff = (t) => Math.sin(t * freq + ph) * amp + L.n.simplex2(t * 0.03, 3.3) * 2;
    const dRiver = (x, z) => { const t = along(x, z), a = across(x, z); return Math.abs(a - centerOff(t)); };
    const wallH = K === 'canyon' ? lerp(3, 8, H) : { gorge: lerp(3, 6, H), creek: 1.2, cascade: 2.4, bigFall: 2.8, paddies: 1.6 }[ty] ?? lerp(1, 2.5, H);
    const drop = (t) => {    // water level along the valley
      if (ty === 'cascade') return -Math.floor((t + 16) / 6) * 0.45 + 1.2;
      if (ty === 'bigFall') return t > 2 ? -1.8 : 0.6;
      return -t * 0.02;
    };
    res.river = { centerOff, dRiver, width, along, across, drop };
    res.level = (x, z) => { const t = along(x, z); if (ty === 'delta' && t < -4) return 0; return drop(t); };
    res.h = (x, z) => {
      const t = along(x, z), d = dRiver(x, z), lv = res.level(x, z);
      const bank = sstep(width * 0.8, width * 0.8 + (K === 'canyon' || ty === 'gorge' || ty === 'slot' ? 0.5 : 3.5), d);
      let land = lv + 0.15 + bank * wallH + hills(x, z, 0.7 * Rf) * bank;
      if (K === 'canyon') { const q = 0.9; const tq = Math.floor(land / q) * q + q * sstep(0.7, 1, (land / q) % 1); land = lerp(land, tq, 0.85); }
      if (ty === 'paddies') { const q = 0.18; land = Math.floor(land / q) * q + 0.02; }
      if (ty === 'braided') land += Math.max(0, L.fbm(x * 0.4, z * 0.4, 3)) * 0.22 * (1 - bank);
      const bed = lv - 0.35 - 0.25 * (1 - sstep(0, width * 0.8, d));
      let y = d < width * 0.8 ? bed + sstep(width * 0.3, width * 0.8, d) * 0.3 : land;
      if (ty === 'delta' && t < -4) y = Math.min(y, -0.4 - (-t - 4) * 0.05) + Math.max(0, L.fbm(x * 0.3, z * 0.3, 3)) * 0.5;
      if (ty === 'lakeInlet' && t < -5) y = Math.min(y, lv - 0.6 - (-t - 5) * 0.1);
      return y;
    };
    if (K === 'canyon' && (ty === 'mesaPlain' || ty === 'hoodoos' || ty === 'arches' || ty === 'glowPlain' || ty === 'glassLand' || ty === 'crystalMount')) {
      // dry tableland without a river
      res.level = null;
      res.h = (x, z) => {
        const [wx, wz] = L.warp(x, z, 0.7, 0.6);
        const b = L.fbm(wx * 0.05, wz * 0.05, 4) * 0.5 + 0.5;
        let y = sstep(0.45, 0.52, b) * wallH + b * 0.8;
        const q = 0.7; const tq = Math.floor(y / q) * q + q * sstep(0.75, 1, (y / q) % 1); y = lerp(y, tq, 0.7);
        if (ty === 'hoodoos') { const c = L.ridged(x * 0.6, z * 0.6, 2); y += Math.max(0, c - 0.75) * 10; }
        return y;
      };
    }
  } else if (K === 'plains' || K === 'wetland' || K === 'saltflat' || K === 'worldTree' || K === 'town' || K === 'craters') {
    const base = K === 'wetland' ? 0.02 : K === 'saltflat' ? 0.0 : 0.3;
    const amp = K === 'wetland' ? 0.25 : K === 'saltflat' ? 0.03 : lerp(0.6, 2.6, H) * (ty === 'hillPath' || ty === 'roundHills' || ty === 'hillTown' || ty === 'highland' ? 1.8 : 1);
    const pondR = ty === 'pond' || ty === 'waterhole' || ty === 'poolPlain' || ty === 'crystalLakeside' || ty === 'lakeTown' ? r.f(3, 5) : 0;
    const pond = [r.f(-6, 6), r.f(-6, 6)];
    const craters = K === 'craters' ? Array.from({ length: 18 }, () => [r.f(-16, 16), r.f(-16, 16), Math.pow(r.f(0.2, 1), 2) * 6 + 0.6]) : [];
    res.h = (x, z) => {
      let y = base + hills(x, z, amp) + (K === 'wetland' ? -0.1 + (Wr - 0.5) * -0.3 : 0);
      if (pondR) { const d = Math.hypot(x - pond[0], z - pond[1]) / pondR; y = lerp(-0.5, y, sstep(0.7, 1.4, d)); }
      for (const [cx, cz, cr] of craters) { const d = Math.hypot(x - cx, z - cz) / cr; if (d < 1.5) y += (d < 1 ? -(1 - d * d) * cr * 0.25 : 0) + Math.exp(-Math.pow((d - 1) / 0.18, 2)) * cr * 0.12; }
      return y;
    };
    res.level = K === 'saltflat' ? (ty === 'mirror' || ty === 'lakeEdge' ? () => 0.012 : () => -0.02) : (K === 'wetland' || pondR || ty === 'riverJungle' || ty === 'riverTown' || ty === 'canalCity' || ty === 'riverside') ? flat0 : null;
    if (ty === 'riverJungle' || ty === 'riverTown' || ty === 'canalCity' || ty === 'riverside') {
      const hh = res.h; const ph = r.f(0, 6);
      res.h = (x, z) => { const a = across(x, z) - Math.sin(along(x, z) * 0.1 + ph) * 3; const d = Math.abs(a); return d < 1.6 ? -0.5 + d * 0.05 : lerp(0.15, hh(x, z), sstep(1.6, 4, d)); };
    }
    if (ty === 'seaside' || ty === 'port' || ty === 'hillPort' || ty === 'lighthouseCape' || ty === 'fishingVillage' || ty === 'seaFort' || ty === 'canalPort') {
      const hh = res.h; res.level = flat0;
      res.h = (x, z) => { const s = along(x, z) + 2; return s < 0 ? Math.max(-2.5, s * 0.4) : Math.min(hh(x, z) * sstep(0, 6, s) + 0.25, 0.25 + hh(x, z)); };
    }
    if (pondR) res.marks.pond = pond;
  } else if (K === 'dunes') {
    const Hd = lerp(1, 4, H) * (ty === 'reg' || ty === 'saltLake' || ty === 'saltContrast' ? 0.25 : 1);
    const wind = ang;
    const ca = Math.cos(wind), sa = Math.sin(wind);
    res.h = (x, z) => {
      const u = x * ca + z * sa, v = -x * sa + z * ca;
      const [wu, wv] = L.warp(u, v, 0.6, 0.5);
      // asymmetric dune: gentle windward, steep slip face
      const ph = (wu * 0.12 + L.n.simplex2(wv * 0.04, 1) * 1.2);
      const f = ph - Math.floor(ph);
      const prof = f < 0.78 ? Math.pow(f / 0.78, 1.5) : Math.pow((1 - f) / 0.22, 0.9);
      const amp = 0.55 + 0.45 * L.fbm(wv * 0.05, wu * 0.02, 3);
      let y = prof * Hd * amp + (L.fbm(x * 0.03, z * 0.03, 3) * 0.5 + 0.5) * Hd * 0.6;
      if (ty === 'starDunes') y += L.ridged(x * 0.06, z * 0.06, 3) * Hd;
      if (ty === 'duneRock' || ty === 'canyonDesert' || ty === 'ashPlateau') y = Math.max(y, sstep(0.52, 0.56, L.fbm(x * 0.04 + 9, z * 0.04, 4) * 0.5 + 0.5) * Hd * 1.6);
      return y;
    };
    if (ty === 'oasis' || ty === 'saltLake' || ty === 'blackCoast') {
      const hh = res.h, c = [r.f(-4, 4), r.f(-4, 4)], R = ty === 'blackCoast' ? 999 : r.f(3, 5);
      res.h = ty === 'blackCoast' ? (x, z) => { const s = along(x, z) + 3; return s < 0 ? Math.max(-2.5, s * 0.35) : hh(x, z) * sstep(0, 6, s) + 0.1; }
        : (x, z) => { const d = Math.hypot(x - c[0], z - c[1]) / R; return lerp(-0.45, hh(x, z) + 0.12, sstep(0.75, 1.6, d)); };
      res.level = flat0; res.marks.pond = c;
    }
  } else if (K === 'volcano') {
    const Hv = lerp(4, 9, H), R = 14;
    const flows = Array.from({ length: 3 }, () => r.f(0, 6.28));
    res.h = (x, z) => {
      const [wx, wz] = L.warp(x, z, 1, 0.5);
      const d = Math.hypot(wx, wz) / R;
      let y = ty === 'lavaField' || ty === 'fumarole' ? (L.fbm(x * 0.08, z * 0.08, 4) * 0.5 + 0.5) * 1.2 : Math.pow(Math.max(0, 1 - d), 1.4) * Hv;
      if (ty === 'summit' || ty === 'caldera') y -= Math.exp(-Math.pow(d / (ty === 'caldera' ? 0.35 : 0.16), 2)) * Hv * (ty === 'caldera' ? 0.55 : 0.4);
      if (ty === 'lavaCoast') { const s = along(x, z) + 2; y = s < 0 ? Math.max(-2.5, s * 0.4) : y * 0.25 + 0.25 + s * 0.05; }
      y += L.fbm(x * 0.3, z * 0.3, 3) * 0.12;
      // lava channels
      const a = Math.atan2(z, x);
      for (const fa of flows) { let da = Math.abs(((a - fa + Math.PI * 3) % (Math.PI * 2)) - Math.PI) * Math.hypot(x, z); da += L.n.simplex2(x * 0.2, z * 0.2) * 0.6; if (da < 0.7 && ty !== 'caldera') y -= (0.7 - da) * 0.35; }
      return y;
    };
    res.flows = flows;
    res.level = ty === 'lavaCoast' ? flat0 : ty === 'caldera' ? (x, z) => Math.hypot(x, z) < R * 0.4 ? Hv * 0.55 : -99 : null;
    res.lava = (x, z) => { const a = Math.atan2(z, x); for (const fa of flows) { const da = Math.abs(((a - fa + Math.PI * 3) % (Math.PI * 2)) - Math.PI) * Math.hypot(x, z) + L.n.simplex2(x * 0.2, z * 0.2) * 0.6; if (da < 0.45) return 1 - da / 0.45; } return 0; };
  } else if (K === 'glacier' || K === 'snowfield') {
    const Hg = lerp(2, 6, H);
    res.h = (x, z) => {
      if (K === 'snowfield') {
        let y = (L.fbm(x * 0.04, z * 0.04, 5) * 0.5 + 0.5) * Hg * (ty === 'endless' || ty === 'sastrugi' || ty === 'iceOcean' ? 0.2 : 0.5);
        if (ty === 'spires') { const c = L.ridged(x * 0.3, z * 0.3, 2); y += Math.max(0, c - 0.7) * 14; }
        if (ty === 'frozenLake' || ty === 'iceOcean') y = Math.max(-0.3, y - (ty === 'iceOcean' ? 2 : 1.2 * sstep(6, 0, Math.hypot(x, z))));
        return y;
      }
      const a = across(x, z), t = along(x, z);
      const valley = sstep(4, 9, Math.abs(a));
      let y = 0.6 + valley * Hg * 1.6 + L.ridged(x * 0.06, z * 0.06, 4) * valley * Hg;
      if (ty === 'tongue') y = t < -3 ? Math.max(-2.5, (t + 3) * 0.6) : y;
      if (ty === 'moraineLake' && t < -2) y = lerp(-0.6, y, valley);
      return y;
    };
    res.ice = K === 'glacier' ? (x, z) => { const a = Math.abs(across(x, z)); const t = along(x, z); if (a > 7) return -99; return 1.4 + (ty === 'tongue' && t < -3 ? (t < -6 ? -99 : 0) : 0) + L.fbm(x * 0.2, z * 0.2, 3) * 0.15 - a * 0.04; } : null;
    res.level = (K === 'glacier' && (ty === 'tongue' || ty === 'moraineLake')) || ty === 'frozenLake' || ty === 'iceOcean' ? flat0 : null;
    res.frozen = ty === 'frozenLake' || ty === 'iceOcean';
  } else if (K === 'seabed' || K === 'tank') {
    const depth = K === 'tank' ? 6 : { trenchFloor: 22, trenchWall: 20, abyssPlain: 18, seamount: 18, abyssCanyon: 20 }[ty] ?? (o.biome === 'deepSea' ? 18 : o.biome === 'coralShallows' ? 3.5 : 7);
    res.surface = depth;
    res.h = (x, z) => {
      if (K === 'tank') return 0.1 + Math.max(0, L.fbm(x * 0.2, z * 0.2, 3)) * 0.4;
      let y = (L.fbm(x * 0.06, z * 0.06, 5) * 0.5 + 0.5) * lerp(0.5, 2.5, Rf);
      if (ty === 'moundsSand' || ty === 'garden' || ty === 'expanse') y += Math.max(0, L.fbm(x * 0.15, z * 0.15, 3)) * 1.4;
      if (ty === 'rippleSand' || ty === 'sandPlain') y = 0.2 + Math.sin(along(x, z) * 3.2 + L.n.simplex2(x * 0.2, z * 0.2) * 2) * 0.05 + L.fbm(x * 0.05, z * 0.05, 3) * 0.3;
      if (ty === 'rift' || ty === 'abyssCanyon' || ty === 'endlessRift' || ty === 'crystalRift') { const a = Math.abs(across(x, z) + L.n.simplex2(along(x, z) * 0.08, 0) * 2); y -= (1 - sstep(1, 3.5, a)) * 8; }
      if (ty === 'seaCliff' || ty === 'dropoff' || ty === 'trenchWall' || ty === 'coralCliff' || ty === 'kelpCliff') { const s = along(x, z); y += sstep(-1, 1.5, s) * 6; }
      if (ty === 'seamount' || ty === 'volcSlope') y += Math.max(0, 1 - Math.hypot(x, z) / 12) * 9;
      if (ty === 'coralTowers' || ty === 'rockPillars') { const c = L.ridged(x * 0.18, z * 0.18, 2); y += Math.max(0, c - 0.72) * 18; }
      return y;
    };
    res.level = () => depth;
  } else if (K === 'cave') {
    const Hc = lerp(4, 9, H);
    res.cave = true;
    res.h = (x, z) => {
      let y = (L.fbm(x * 0.07, z * 0.07, 4) * 0.5 + 0.5) * 1.4;
      if (ty === 'crystalRift' || ty === 'lavaRiverGorge' || ty === 'caveRiver' || ty === 'narrow') { const a = Math.abs(across(x, z) + Math.sin(along(x, z) * 0.15) * 2); y -= (1 - sstep(1.2, 3, a)) * 1.2; }
      if (ty === 'crystalWell' || ty === 'shaft') y -= (1 - sstep(2, 4.5, Math.hypot(x, z))) * 6;
      return y;
    };
    res.ceil = (x, z) => {
      const d = Math.hypot(x, z);
      const dome = Hc * (1 - 0.35 * sstep(6, 16, d));
      return dome + L.fbm(x * 0.09 + 5, z * 0.09, 4) * 1.6 - Math.max(0, L.fbm(x * 0.3, z * 0.3, 2)) * 0.8;
    };
    res.level = o.liquidLevel != null ? () => o.liquidLevel : null;
  } else if (K === 'floating' || K === 'asteroids' || K === 'station') {
    res.h = () => -60; res.level = null; res.void = true;
  }
  return res;
}
