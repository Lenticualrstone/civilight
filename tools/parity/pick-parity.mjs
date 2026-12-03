#!/usr/bin/env node
// Pick parity (C6): runs the web prototype's analytic picking maths on FIXED rays against FIXED synthetic fields and
// prints the expected hits. The numbers are pasted next to the C# functions (Shared/Pick/CivPick*.cs) and are embedded in
// CivPickParity.cs (runtime self-check).
//
// The scenes cannot be imported here (they need WebGPU), so every function below is a VERBATIM copy of the closure body
// in the scene, with the source file:line next to it. Only the camera -> ray step (vp.camera.matrices().invViewProj,
// near/far points) is replaced by a ray (o, d = norm(b - a)) given directly; that step is identical in all scenes.
//
//   node tools/parity/pick-parity.mjs          human-readable table
//   node tools/parity/pick-parity.mjs --json   one JSON object (stable key order)
//
// Synthetic fields (all formulas are mirrored 1:1 in CivPickParity.cs):
//   BASE = 0.05, HW = HD = 1.2, RR = 0.15 (rounded-rect footprint), grid 24 x 24 cells of 0.1.
//   height  H(x,z)   = 0.12 + 0.08 sin(3x) cos(2z) + 0.06 (x + 1.2) / 2.4
//   Y grid  Y[j*25+i] = H(-1.2 + 0.1 i, -1.2 + 0.1 j)         (mesa / travertine terrain)

const V = {
  add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  scale: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  len: (a) => Math.hypot(a[0], a[1], a[2]),
  norm: (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },   // engine.js:41
};
const cl = (x) => Math.max(0, Math.min(1, x));   // mesa-canyon.js:100, crystal-*.js

// coast.js:166 (identical in aquarium.js:63, alien-ocean.js:105, ...)
function rrSdf(x, z, hw, hd, r) {
  const qx = Math.abs(x) - (hw - r), qz = Math.abs(z) - (hd - r);
  return Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - r;
}

// ── synthetic world ──
const BASE = 0.05, HW = 1.2, HD = 1.2, RR = 0.15, NX = 24, NZ = 24, DX = 0.1, DZ = 0.1;
const H = (x, z) => 0.12 + 0.08 * Math.sin(3 * x) * Math.cos(2 * z) + 0.06 * (x + 1.2) / 2.4;
const Ygrid = new Float64Array((NX + 1) * (NZ + 1));
for (let j = 0; j <= NZ; j++) for (let i = 0; i <= NX; i++) Ygrid[j * (NX + 1) + i] = H(-HW + i * DX, -HD + j * DZ);
const xOf = (k) => -HW + (k % (NX + 1)) * DX;

// ── rays: (origin, target) -> { o, d } as pickRay returns (o = near point, d = norm(far - near)) ──
const rayTo = (o, t) => ({ o, d: V.norm(V.sub(t, o)) });
const RAYS = {
  A: rayTo([0.3, 1.6, 1.9], [0.2, 0.18, 0.1]),
  B: rayTo([-0.8, 1.2, 1.4], [-0.4, 0.15, -0.3]),
  C: rayTo([1.0, 0.9, -1.5], [0.0, 0.2, 0.2]),
  D: { o: [0, 3, 0], d: V.norm([0.2, -1, 0.1]) },
  E: { o: [0.2, 0.5, 0.9], d: [0, 1, 0] },
  F: rayTo([0.0, 0.4, 3.0], [0.0, 0.3, -3.0]),
  G: rayTo([-1.6, 1.3, 1.1], [-0.5, 0.35, 0.3]),
  H: rayTo([0.1, 1.4, 1.7], [0.3, 0.9, 0.2]),
  I: rayTo([-1.1, 1.5, 0.3], [-1.15, 0.35, -1.15]),   // lands on a dry cell (0,0)
  J: { o: [-1.2, 0.5, 0.2], d: V.norm([1, -0.08, 0]) },   // axis-parallel (d.z = 0), runs into the alien obstacle
  K: rayTo([1.0, 0.9, 1.7], [0.9, 0.5, 0.6]),   // cave sphere pick (0.9,0.5,0.6)
  L: rayTo([-1.0, 1.2, 0.4], [-0.5, 0.8, -0.4]),   // crown / accent sphere (-0.5,0.8,-0.4)
};

// ── 1. water plane + wet-cell mask (coast.js:721-742; island.js:427-448, basalt-cliffs.js:579-598, glacier.js:943-964 identical) ──
const WET = new Uint8Array(NX * NZ);
for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) WET[j * NX + i] = ((i * 7 + j * 3) % 6) !== 0 ? 1 : 0;
const cellAt = (x, z) => {   // coast.js:118
  const i = Math.floor((x + NX * DX / 2) / DX), j = Math.floor((z + NZ * DZ / 2) / DZ);
  if (i < 0 || j < 0 || i >= NX || j >= NZ) return -1;
  return j * NX + i;
};
function hitWater(ray, wl) {   // coast.js:721 (a = near point, b = far point; here b = a + d)
  const a = ray.o, b = V.add(ray.o, ray.d);
  const dy = b[1] - a[1];
  if (Math.abs(dy) < 1e-6) return null;
  const k = (wl - a[1]) / dy; if (k < 0) return null;
  const px = a[0] + (b[0] - a[0]) * k, pz = a[2] + (b[2] - a[2]) * k;
  const c = cellAt(px, pz);
  if (c < 0 || !WET[c]) return null;
  return [px, pz, c];
}

// ── 2. rainforest.js:2036-2062: hitY + rrSdf / height gates ──
const hitY = (ray, Y) => {
  const a = ray.o, b = V.add(ray.o, ray.d), dy = b[1] - a[1];
  if (Math.abs(dy) < 1e-6) return null;
  const k = (Y - a[1]) / dy; if (k < 0) return null;
  return [a[0] + (b[0] - a[0]) * k, a[2] + (b[2] - a[2]) * k];
};
function rainforest(ray, wl, level, ground) {
  const pw = hitY(ray, wl);
  if (pw && rrSdf(pw[0], pw[1], 1.15, 1.15, RR) < -0.01 && H(pw[0], pw[1]) < level - 0.004) return { water: pw.map(f6) };
  const pg = hitY(ray, BASE + ground + 0.3) || [0, 0];
  return { gust: pg.map(f6) };
}

// ── 3. cave-lake.js:1229-1262: ray must reach the water without passing through rock ──
const CL = { top: 1.0 };
const clFloor = (x, z) => 0.05 + 0.03 * Math.sin(2 * x);
const clCeil = (x, z) => 0.9 + 0.05 * Math.cos(z);
function caveLake(ray, L) {
  const { o, d } = ray, wl = BASE + L;
  if (Math.abs(d[1]) < 1e-6) return null;
  const tw = (wl - o[1]) / d[1];
  if (tw <= 0) return null;
  const hw = HW, hd = HD;
  for (let s = 0; s < tw; s += 0.01) {
    const p = V.add(o, V.scale(d, s));
    if (rrSdf(p[0], p[2], hw, hd, RR) > 0 || p[1] < BASE || p[1] > BASE + CL.top) continue;
    const y = p[1] - BASE;
    if (y < clFloor(p[0], p[2]) || y > clCeil(p[0], p[2])) return null;
  }
  const h = V.add(o, V.scale(d, tw));
  if (rrSdf(h[0], h[2], hw, hd, RR) > -0.005) return null;
  if (clFloor(h[0], h[2]) >= L - 0.002) return null;
  return h;
}

// ── 4. mesa-canyon.js:1225-1275 / travertine.js:1049-1090 heightfield march ──
const MESA = { bed: 0.10, water: 0.05, top: 0.9 };
const dipAt = (x, z) => 0.01 * Math.sin(4 * z);
const INC = (x) => (x > 0.9 ? 0 : 1), CD = () => 0.01, FH = (x) => (x < 0.2 ? 0.02 : 0.0);
const TRAV = { high: 0.8, level: 0.20 };
const surfBilinear = (x, z) => {
  const fi = (x + HW) / DX, fj = (z + HD) / DZ;
  if (fi < 0 || fj < 0 || fi >= NX || fj >= NZ) return null;
  const i = Math.floor(fi), j = Math.floor(fj), u = fi - i, v = fj - j, k = j * (NX + 1) + i, Y = Ygrid;
  const y = (Y[k] * (1 - u) + Y[k + 1] * u) * (1 - v) + (Y[k + NX + 1] * (1 - u) + Y[k + NX + 2] * u) * v;
  const kk = v < 0.5 ? (u < 0.5 ? k : k + 1) : (u < 0.5 ? k + NX + 1 : k + NX + 2);
  return { y, kk };
};
const mesaSurf = (x, z) => {   // mesa-canyon.js:1225
  const s = surfBilinear(x, z); if (!s) return null;
  const { y, kk } = s, xk = xOf(kk);
  const wet = INC(xk) && CD() < FH(xk) + 0.004;
  const wl = MESA.bed + MESA.water + dipAt(x, z);
  return { y: wet ? Math.max(y, wl) : y, water: wet && wl >= y - 0.001, k: kk };
};
const travSurf = (x, z) => {   // travertine.js:1049
  const s = surfBilinear(x, z); if (!s) return null;
  const { y, kk } = s, xk = xOf(kk);
  const wet = (xk < 0.2 ? 1 : 0) && TRAV.level > y;
  return { y: wet ? TRAV.level : y, water: !!wet, k: kk, level: TRAV.level };
};
function marchHeightfield(ray, surfAt, top, step) {
  const { o, d } = ray;
  let t0 = 0, t1 = 1e3;
  const lo = [-HW, BASE, -HD], hi = [HW, BASE + top + 0.2, HD];
  for (let k = 0; k < 3; k++) {
    if (Math.abs(d[k]) < 1e-9) { if (o[k] < lo[k] || o[k] > hi[k]) return null; continue; }
    let a = (lo[k] - o[k]) / d[k], b = (hi[k] - o[k]) / d[k]; if (a > b) [a, b] = [b, a];
    t0 = Math.max(t0, a); t1 = Math.min(t1, b);
  }
  if (t0 > t1) return null;
  const above = (t) => { const p = V.add(o, V.scale(d, t)), s = surfAt(p[0], p[2]); return s ? p[1] - BASE - s.y : 1; };
  let prev = t0;
  for (let t = t0; t <= t1; t += step) {
    if (above(t) < 0) {
      let a = prev, b = t;
      for (let k = 0; k < 20; k++) { const m = (a + b) / 2; if (above(m) < 0) b = m; else a = m; }
      const p = V.add(o, V.scale(d, b)), s = surfAt(p[0], p[2]);
      if (!s || rrSdf(p[0], p[2], HW, HD, RR) > 0) return null;
      return { p, water: s.water, k: s.k, level: s.level };
    }
    prev = t;
  }
  return null;
}

// ── 5. spheres + capsules + block march: crystal-forest.js:1400-1428, crystal-cave.js:2118-2160 ──
const CROWNS = [{ c: [0.3, 0.9, 0.2], r: 0.3, key: 0 }, { c: [-0.5, 0.8, -0.4], r: 0.25, key: 1 }];
const SEGS = [{ a: [0.3, 0.1, 0.2], b: [0.3, 0.7, 0.2], r: 0.03 }, { a: [-0.5, 0.1, -0.4], b: [-0.45, 0.6, -0.35], r: 0.02 }];
const G_GROUND = 0.2, G_LEVEL = 0.18;
function pickForest(o, d) {   // crystal-forest.js:1400
  let best = Infinity, hit = null, tint = null;
  for (const k of CROWNS) {
    const oc = V.sub(o, k.c), b = V.dot(oc, d), c = V.dot(oc, oc) - k.r * k.r * 0.7, disc = b * b - c;
    if (disc > 0) { const s = -b - Math.sqrt(disc); if (s > 0 && s < best) { best = s; hit = V.add(o, V.scale(d, s)); tint = 'crown' + k.key; } }
  }
  for (const s of SEGS) {
    const ab = V.sub(s.b, s.a), w = V.sub(o, s.a);
    const bb = V.dot(d, ab), cc = V.dot(ab, ab), dd = V.dot(d, w), ee = V.dot(ab, w), den = Math.max(cc - bb * bb, 1e-6);
    const u0 = cl((ee - bb * dd) / den), sp = Math.max(bb * u0 - dd, 0), u = cl((ee + bb * sp) / cc);
    const q = V.sub(V.add(o, V.scale(d, sp)), V.add(s.a, V.scale(ab, u)));
    if (V.len(q) < Math.max(s.r * 1.6, 0.03) && sp < best) { best = sp; hit = V.add(o, V.scale(d, sp)); tint = 'trunk'; }
  }
  const top = BASE + G_GROUND + 0.15;
  let s0 = 0;
  if (o[1] > top) { if (d[1] >= 0) s0 = Infinity; else s0 = (top - o[1]) / d[1]; }
  for (let s = s0, n = 0; s < Math.min(best, s0 + 12) && n < 3000; s += 0.004, n++) {
    const p = V.add(o, V.scale(d, s));
    if (p[1] < BASE - 0.01) break;
    if (rrSdf(p[0], p[2], HW, HD, RR) > 0) continue;
    if (p[1] <= BASE + Math.max(H(p[0], p[2]), G_LEVEL)) { if (s < best) { best = s; hit = p; tint = null; } break; }
  }
  return hit ? { p: hit, tint } : null;
}
const ROCK = (x, y, z) => Math.hypot(x - 0.2, y - 0.6, z + 0.1) - 0.5;   // rock.G.at(x, base-relative y, z)
const CPICKS = [
  { type: 'seg', a: [0.3, 0.1, 0.2], b: [0.3, 0.7, 0.2], r: 0.04, key: 0 },
  { type: 'sphere', c: [-0.5, 0.8, -0.4], r: 0.25, key: 1 },
  { type: 'sphere', c: [0.9, 0.5, 0.6], r: 0.2, key: 0 },
];
const POOLS = [{ level: 0.25 }];
const poolDn = (pl, x, z) => Math.hypot(x, z) / 0.8, poolFloor = (x, z) => 0.1 + 0.05 * x;
function pickCave(o, d) {   // crystal-cave.js:2118
  let rockS = Infinity;
  {
    const lo = [-HW, BASE, -HW], hi = [HW, BASE + 2.3, HW];
    let t0 = 0, t1 = 60;
    for (let k = 0; k < 3; k++) {
      if (Math.abs(d[k]) < 1e-9) { if (o[k] < lo[k] || o[k] > hi[k]) t1 = -1; continue; }
      const a = (lo[k] - o[k]) / d[k], b = (hi[k] - o[k]) / d[k];
      t0 = Math.max(t0, Math.min(a, b)); t1 = Math.min(t1, Math.max(a, b));
    }
    for (let s = t0; s < t1; s += 0.008) {
      const p = V.add(o, V.scale(d, s));
      if (ROCK(p[0], p[1] - BASE, p[2]) < 0) { rockS = s; break; }
    }
  }
  let best = rockS, hit = rockS < Infinity ? V.add(o, V.scale(d, rockS)) : null, tint = null, onPool = false;
  for (const k of CPICKS) {
    if (k.type === 'sphere') {
      const oc = V.sub(o, k.c), b = V.dot(oc, d), c = V.dot(oc, oc) - k.r * k.r, disc = b * b - c;
      if (disc > 0) { const s = -b - Math.sqrt(disc); if (s > 0 && s < best + 0.05) { best = s; hit = V.add(o, V.scale(d, s)); tint = k.key === 1 ? 'accent' : 'crystal'; onPool = false; } }
    } else {
      const ab = V.sub(k.b, k.a), w = V.sub(o, k.a);
      const bb = V.dot(d, ab), cc = V.dot(ab, ab), dd = V.dot(d, w), ee = V.dot(ab, w), den = Math.max(cc - bb * bb, 1e-6);
      const u0 = cl((ee - bb * dd) / den), sp = Math.max(bb * u0 - dd, 0), u = cl((ee + bb * sp) / cc);
      const q = V.sub(V.add(o, V.scale(d, sp)), V.add(k.a, V.scale(ab, u)));
      if (V.len(q) < k.r && sp < best + 0.05) { best = sp; hit = V.add(o, V.scale(d, sp)); tint = 'crystal'; onPool = false; }
    }
  }
  for (const pl of POOLS) {
    if (Math.abs(d[1]) < 1e-6) continue;
    const s = (BASE + pl.level - o[1]) / d[1];
    if (s <= 0 || s > best + 0.02) continue;
    const p = V.add(o, V.scale(d, s));
    if (poolDn(pl, p[0], p[2]) > 0.98 || poolFloor(p[0], p[2]) > pl.level) continue;
    best = s; hit = [p[0], BASE + pl.level, p[2]]; tint = null; onPool = true;
  }
  return hit ? { p: hit, tint, onPool } : null;
}

// ── 6. coral-reef.js:1945-1966 / alien-ocean.js:2280-2300 (burst target) ──
const SLAB = { width: 2.4, depth: 2.4, radius: RR }, WLB = 0.8;
const coralGround = (x, z) => 0.1 + 0.1 * Math.sin(2 * x) * Math.cos(z);
const alienGround = (x, z) => (x > 0 ? 0.25 : 0);
const OBST = [[-0.3, 0.4, 0.2, 0.2]];
function slabCoral(o, d) {
  const lo = [-SLAB.width / 2, BASE, -SLAB.depth / 2], hi = [SLAB.width / 2, WLB, SLAB.depth / 2];
  let t0 = 0, t1 = 1e9;
  for (let c = 0; c < 3; c++) {
    const inv = 1 / (Math.abs(d[c]) < 1e-9 ? 1e-9 : d[c]);
    let ta = (lo[c] - o[c]) * inv, tb = (hi[c] - o[c]) * inv;
    if (ta > tb) [ta, tb] = [tb, ta];
    t0 = Math.max(t0, ta); t1 = Math.min(t1, tb);
  }
  return t0 >= t1 ? null : [t0, t1];
}
function coralBurst(o, d) {
  const sl = slabCoral(o, d); if (!sl) return null;
  const [t0, t1] = sl;
  let hit = null;
  for (let s = t0; s <= t1; s += 0.01) {
    const p = V.add(o, V.scale(d, s));
    if (rrSdf(p[0], p[2], SLAB.width / 2, SLAB.depth / 2, SLAB.radius) < 0 && p[1] < coralGround(p[0], p[2])) { hit = V.add(o, V.scale(d, Math.max(t0, s - 0.01))); break; }
  }
  return hit || V.add(o, V.scale(d, (t0 + t1) / 2));
}
function alienBurst(o, d, kind) {
  const sl = slabCoral(o, d); if (!sl) return null;
  const [t0, t1] = sl;
  let hit = null;
  for (let s = t0; s <= t1 && !hit; s += 0.01) {
    const p = V.add(o, V.scale(d, s));
    if (rrSdf(p[0], p[2], SLAB.width / 2, SLAB.depth / 2, SLAB.radius) > 0) continue;
    const g = alienGround(p[0], p[2]);
    if (g > 0 && p[1] < g) hit = V.add(o, V.scale(d, Math.max(t0, s - 0.015)));
    else if (kind !== 'shallow') for (const ob of OBST) if (Math.hypot(p[0] - ob[0], p[1] - ob[1], p[2] - ob[2]) < ob[3] * 0.8) { hit = V.add(o, V.scale(d, Math.max(t0, s - 0.02))); break; }
  }
  return hit || V.add(o, V.scale(d, t0 + (t1 - t0) * 0.45));
}

// ── run ──
function f6(n) { return typeof n === 'number' ? +n.toFixed(6) : n; }
const v3 = (a) => (a ? a.map(f6) : null);
const out = {};
const names = Object.keys(RAYS);
const per = (fn) => Object.fromEntries(names.map((n) => [n, fn(RAYS[n])]));
out.rays = per((r) => ({ o: v3(r.o), d: v3(r.d) }));
out.rrSdf = Object.fromEntries([[0, 0], [1.1, 0.2], [1.19, 1.19], [1.3, -0.4], [-1.15, 1.1], [0.9, -1.0]].map(([x, z]) => [x + ',' + z, f6(rrSdf(x, z, HW, HD, RR))]));
out.hitWater_wl0_35 = per((r) => { const h = hitWater(r, BASE + 0.30); return h ? { x: f6(h[0]), z: f6(h[1]), cell: h[2] } : null; });
out.rainforest = per((r) => rainforest(r, BASE + 0.30, 0.30, 0.25));
out.caveLake_L0_25 = per((r) => v3(caveLake(r, 0.25)));
const hh = (h) => (h ? { p: v3(h.p), water: h.water, k: h.k, level: h.level === undefined ? undefined : f6(h.level) } : null);
out.mesa = per((r) => hh(marchHeightfield(r, mesaSurf, MESA.top, 0.003)));
out.trav = per((r) => hh(marchHeightfield(r, travSurf, TRAV.high, 0.0025)));
out.forest = per((r) => { const h = pickForest(r.o, r.d); return h ? { p: v3(h.p), tint: h.tint } : null; });
out.cave = per((r) => { const h = pickCave(r.o, r.d); return h ? { p: v3(h.p), tint: h.tint, onPool: h.onPool } : null; });
out.coral = per((r) => v3(coralBurst(r.o, r.d)));
out.alienShallow = per((r) => v3(alienBurst(r.o, r.d, 'shallow')));
out.alienMid = per((r) => v3(alienBurst(r.o, r.d, 'mid')));
out.slab = per((r) => { const s = slabCoral(r.o, r.d); return s ? s.map(f6) : null; });

if (process.argv.includes('--json')) console.log(JSON.stringify(out));
else for (const [k, v] of Object.entries(out)) { console.log('## ' + k); for (const [n, x] of Object.entries(v)) console.log('  ' + n + ': ' + JSON.stringify(x)); }
