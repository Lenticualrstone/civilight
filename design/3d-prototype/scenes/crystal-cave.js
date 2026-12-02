// Civilight 3D prototype — biome preset "크리스탈 동굴" (crystal cave).
// A full-height rounded-square CUBE (2.3 × 2.3 × 2.3, same footprint as coast.js, no plinth) cut out of a karst
// mountain. The two far sides (−x, −z) are thick, eroded limestone walls with alcoves and crystal-lined geode pockets;
// the two near sides (+x, +z) are cut open so the cavern can be seen from the default camera. Inside:
//  - Rock with real texture: bedded limestone (ledges and notches), lumpy erosion, fluted flowstone columns,
//    flowstone cascades down the walls, a mud and calcite floor, wet glistening surfaces, crystalline crust (druse).
//  - Speleothems: carrot stalactites along ceiling joints, soda-straw clusters with hanging drops, banded curtains
//    ("bacon" draperies, translucent when a light is behind them), stalagmites and candles, rimstone dams (gours)
//    holding terraced pools, cave pearls in a shallow gour, breakdown blocks.
//  - Standing water: a large clear pool held by a rimstone dam plus three terraced gours. The water is a custom
//    shader: transmission over the calcite bed, screen-space mirror reflections of the cave (stalactites, columns,
//    the ceiling), an analytic mirror of the selenite beams, caustics, and drip ripples. Drops form at stalactite tips,
//    fall and ring the still water.
//  - Crystals: giant selenite beams crossing the cavern (Naica style: flattened prismatic beams with fibrous
//    striations, chisel terminations, ends buried in rock), smaller selenite blades, quartz points, and amethyst
//    geodes in wall pockets (agate rind on the rim). Shaded as clear faceted mineral: screen-space refraction with RGB
//    dispersion, Beer-Lambert absorption, facet glints; only a restrained inner glow.
//  - Light: a skylight shaft through the ceiling (the engine sun shines down it; the rock casts real shadows so only
//    the shaft and its floor patch are sunlit), a volumetric dusty beam, warm bounce light from the sunlit patch, soft
//    crystal glows. Corners stay dark (baked sky visibility + cavity occlusion). Dust and vapour motes drift; in the
//    beam they sparkle.
//  - Tap: a chime ring of light spreads through the crystals and the rock crust; a tap on a pool also ripples it.
//
// Rendering: the rock (one surface-nets mesh of a signed distance field + all speleothems) is ONE custom opaque draw
// with procedural detail normals, wetness and druse sparkle; it is also drawn into the key-light shadow map
// (scene.onShadow). Crystals use the crystal-forest technique: front faces into depth in the opaque pass, then the
// same merged mesh is shaded in the transparent pass with depthCompare 'less-equal'. Water, the beam, drops and motes
// are transparent-pass custom draws. All GPU buffers are owned here and destroyed by dispose().
//
//   import { createCrystalCave } from './scenes/crystal-cave.js';
//   const cave = createCrystalCave(engine, scene, { palette: { crystal: '#A8D8EE', accent: '#B898FF' } });
//   vp = engine.addViewport({ ..., onTap: (e) => cave.onTap(e, vp) });   // chime + pool ripple
//   cave.setCrystalColor('#FFB86B');           // selenite / quartz (accent = geode amethyst, optional 2nd arg)
//   cave.dispose();
//
// createCrystalCave wires scene.update (chained) unless opts.autoUpdate === false; then call cave.update(t, dt) yourself.
// Drips, ripples, dust and glow breathing only animate while the viewport renders (engine.focus(vp) / live).

import * as E from '../engine.js';
import { COAST_DIMS } from './coast.js';

const V = E.vec3;

// ───────────────────────────── layout (world units, y above the cube bottom) ─────────────────────────────
export const CAVE_DIMS = {
  slab: COAST_DIMS.slab,   // same rounded-square footprint as the coast card (2.3 square)
  base: COAST_DIMS.base,   // world y of the cube bottom
  height: 2.3,             // full cube: height = width = depth
  floor: 0.34,             // mean cave floor above the cube bottom
  ceil: 1.9,               // mean ceiling (vault underside)
  top: 2.3,                // cube top
  level: 0.31,             // main pool surface above the cube bottom
  poolDepth: 0.11,         // deepest main pool bed below its surface
  pool: { x: 0.26, z: 0.34, r: 0.44 },
  n: 128,                  // distance-field cells per side
};

// fluted flowstone columns: x, z, waist radius, phase
export const CAVE_PILLARS = [
  [-0.66, 0.62, 0.1, 0.3],
  [0.72, -0.64, 0.085, 1.7],
  [-0.42, -0.68, 0.062, 2.9],
];

// gours (rimstone terraces on the floor ramp at the back): x, z, radius, lobe phase. Their levels follow the ramp.
export const CAVE_GOURS = [
  { x: -0.3, z: -0.06, r: 0.2, ph: 0.4, pearls: true },
  { x: -0.56, z: -0.4, r: 0.16, ph: 2.1 },
  { x: -0.06, z: -0.48, r: 0.15, ph: 4.0 },
];

// skylight shaft: the sun patch on the floor at (x, z); the shaft runs up toward the sun through the ceiling
export const CAVE_SHAFT = { x: 0.04, z: 0.1, sun: [-0.32, 1, -0.26], r: 0.1 };

// geode pockets. wall 'x' = the −x wall at (u = y, v = z); 'z' = the −z wall at (u = x, v = y); 'c' = ceiling at (u = x, v = z)
export const CAVE_POCKETS = [
  { wall: 'x', u: 1.1, v: 0.14, r: 0.15, count: 170, li: 0.22 },
  { wall: 'z', u: 0.1, v: 1.2, r: 0.14, count: 160, li: 0.2 },
  { wall: 'x', u: 0.68, v: -0.4, r: 0.1, count: 80, li: 0 },
  { wall: 'c', u: 0.46, v: -0.12, r: 0.11, count: 90, li: 0 },
  { wall: 'z', u: 0.64, v: 1.52, r: 0.085, count: 60, li: 0 },
];

// giant selenite beams: end a, end b (y above the cube bottom), radius, own light intensity.
// An end inside rock is buried (flat); a free end gets a chisel termination.
export const CAVE_BEAMS = [
  { a: [-1.02, 0.5, 0.26], b: [0.72, 1.48, -0.52], r: 0.1, li: 0.24 },
  { a: [-0.64, 1.86, -1.02], b: [0.36, 0.6, 0.1], r: 0.088, li: 0.26 },
  { a: [0.94, 0.28, -0.9], b: [0.26, 1.16, -0.32], r: 0.072, li: 0 },
  { a: [-0.92, 0.38, -0.82], b: [-0.3, 1.3, -0.26], r: 0.078, li: 0 },
  { a: [0.0, 0.26, 0.7], b: [0.5, 0.31, 0.08], r: 0.05, li: 0 },
];

// smaller crystal clusters: on the floor at (x, z), on the −x wall at (y, z) or hanging from the ceiling at (x, z).
// key 0 = main (selenite blades), 3 = quartz points (main colour, clearer)
export const CAVE_CLUSTERS = [
  { at: 'floor', x: 0.82, z: -0.5, count: 7, lmin: 0.12, lmax: 0.42, r: 0.026, key: 0, spread: 0.7 },
  { at: 'floor', x: -0.62, z: 0.18, count: 6, lmin: 0.08, lmax: 0.3, r: 0.02, key: 0, spread: 0.7 },
  { at: 'floor', x: 0.64, z: 0.74, count: 6, lmin: 0.04, lmax: 0.15, r: 0.014, key: 3, spread: 0.6 },
  { at: 'floor', x: -0.2, z: 0.86, count: 5, lmin: 0.04, lmax: 0.12, r: 0.012, key: 3, spread: 0.6 },
  { at: 'floor', x: 0.12, z: -0.2, count: 5, lmin: 0.06, lmax: 0.2, r: 0.016, key: 0, spread: 0.6 },
  { at: 'wall', y: 1.4, z: 0.32, count: 6, lmin: 0.08, lmax: 0.26, r: 0.018, key: 0, spread: 0.6 },
  { at: 'ceil', x: 0.78, z: 0.3, count: 6, lmin: 0.06, lmax: 0.2, r: 0.015, key: 0, spread: 0.5 },
  { at: 'ceil', x: -0.18, z: 0.5, count: 5, lmin: 0.05, lmax: 0.16, r: 0.013, key: 3, spread: 0.5 },
];

export const CAVE_PALETTE = {
  crystal: '#A8D8EE',   // selenite / quartz (pale ice)
  accent: '#B898FF',    // geode amethyst
  water: '#3A9EBE',     // colour light keeps after ~1 unit of pool water: clear, cold blue-green over white calcite
  shallow: '#4AA8C4',   // faint in-scatter tint (kept low: never milky)
  lime: '#8A8074', limeDark: '#5C544B', ceil: '#675E55',
  mud: '#4B3B2F', calcite: '#D6C9AE', flow: '#C2946A', cream: '#E0D0B2', moon: '#ECE6DA',
  bed: '#D2CCBA', agate: '#C9D2DE', agate2: '#8C98AE', agate3: '#B8A8D0', vug: '#3E3550',
  top: '#4A453E', moss: '#3D4A2B', soil: '#4E4034',
  cut: '#7A736A', cut2: '#857D72', cut3: '#6F695F', cut4: '#8C8475',
  druse: '#B8B4B0',
  sun: '#FFE4C0',       // skylight
};

export const CAVE_ENV = {
  skyTop: '#08101C', skyHorizon: '#1E2636', ground: '#06080C',
  sunDir: CAVE_SHAFT.sun, sunIntensity: 3.6, sunColor: '#FFE6C6', softbox: 0.35, fog: 0.018, fogColor: '#0E1420',
};

const MAX_SEG = 16;     // pool mirror segments (beams, blades)
const MAX_DRIP = 8;
const MOTES = 380, BEAM_MOTES = 150;
const GRAV = 2.8;       // drop acceleration (world units / s²): slow enough to read the fall
const HW = 1.15;        // half footprint

// ───────────────────────────── small helpers ─────────────────────────────
const sm = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const cl = (x) => Math.max(0, Math.min(1, x));
const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const toHex = (rgb) => '#' + rgb.map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')).join('');
const mixHex = (a, b, t) => { const x = E.hexToSrgb(a), y = E.hexToSrgb(b); return toHex(x.map((v, i) => v + (y[i] - v) * t)); };
const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
const hash1 = (n) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };

function rrSdf(x, z, hw, hd, r) {
  const qx = Math.abs(x) - (hw - r), qz = Math.abs(z) - (hd - r);
  return Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - r;
}
function rawMesh(P, N, U, C, I) {
  const m = { positions: new Float32Array(P), normals: new Float32Array(N), uvs: new Float32Array(U), colors: new Float32Array(C), indices: new Uint32Array(I) };
  m.bounds = E.computeBounds(m.positions);
  return m;
}
/** Two unit vectors perpendicular to dir. */
function basis(dir) {
  const a = V.norm(dir);
  const ref = Math.abs(a[1]) < 0.95 ? [0, 1, 0] : [1, 0, 0];
  const u = V.norm(V.cross(ref, a));
  return [u, V.cross(a, u)];
}

/** Fast 3D / 2D value noise (-1..1), used inside the distance-field loops. */
function makeVNoise(seed) {
  const rnd = E.makeNoise(seed).rand;
  const P = new Uint8Array(512), G = new Float32Array(256);
  for (let i = 0; i < 256; i++) { P[i] = i; G[i] = rnd() * 2 - 1; }
  for (let i = 255; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); const t = P[i]; P[i] = P[j]; P[j] = t; }
  for (let i = 0; i < 256; i++) P[i + 256] = P[i];
  return function n3(x, y, z) {
    const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
    let u = x - xi, v = y - yi, w = z - zi;
    u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v); w = w * w * (3 - 2 * w);
    const X = xi & 255, Y = yi & 255, Z = zi & 255;
    const A = P[X] + Y, AA = P[A] + Z, AB = P[A + 1] + Z, B = P[X + 1] + Y, BA = P[B] + Z, BB = P[B + 1] + Z;
    const g0 = G[P[AA]], g1 = G[P[BA]], g2 = G[P[AB]], g3 = G[P[BB]], g4 = G[P[AA + 1]], g5 = G[P[BA + 1]], g6 = G[P[AB + 1]], g7 = G[P[BB + 1]];
    const a = g0 + (g1 - g0) * u, b = g2 + (g3 - g2) * u, c = g4 + (g5 - g4) * u, d = g6 + (g7 - g6) * u;
    const e = a + (b - a) * v, f = c + (d - c) * v;
    return e + (f - e) * w;
  };
}

/** Rock builder: interleaved custom vertex format (pos, normal, albedo, params a, params b). */
class RB {
  constructor() { this.P = []; this.N = []; this.C = []; this.A = []; this.B = []; this.I = []; }
  get count() { return this.P.length / 3; }
  // a = [wet, druse, ambient visibility, flow (smooth calcite)], b = [translucency, glass]
  v(p, n, c, a, b = [0, 0]) {
    this.P.push(p[0], p[1], p[2]); this.N.push(n[0], n[1], n[2]); this.C.push(c[0], c[1], c[2]);
    this.A.push(a[0], a[1], a[2], a[3]); this.B.push(b[0], b[1]); return this.count - 1;
  }
  t(a, b, c) { this.I.push(a, b, c); }
  /** Flip every triangle so it faces along its vertex normals (outward). */
  orient() {
    const P = this.P, N = this.N, I = this.I;
    for (let t = 0; t < I.length; t += 3) {
      const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
      const g = V.cross([P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]]);
      const n = [N[a] + N[b] + N[c], N[a + 1] + N[b + 1] + N[c + 1], N[a + 2] + N[b + 2] + N[c + 2]];
      if (V.dot(g, n) < 0) { const tmp = I[t + 1]; I[t + 1] = I[t + 2]; I[t + 2] = tmp; }
    }
  }
  /** Interleave into a GPU-ready Float32Array (stride 15 floats) with a world-y lift. */
  pack(lift) {
    const n = this.count, out = new Float32Array(n * 15);
    for (let i = 0; i < n; i++) {
      const o = i * 15;
      out[o] = this.P[i * 3]; out[o + 1] = this.P[i * 3 + 1] + lift; out[o + 2] = this.P[i * 3 + 2];
      out[o + 3] = this.N[i * 3]; out[o + 4] = this.N[i * 3 + 1]; out[o + 5] = this.N[i * 3 + 2];
      out[o + 6] = this.C[i * 3]; out[o + 7] = this.C[i * 3 + 1]; out[o + 8] = this.C[i * 3 + 2];
      out[o + 9] = this.A[i * 4]; out[o + 10] = this.A[i * 4 + 1]; out[o + 11] = this.A[i * 4 + 2]; out[o + 12] = this.A[i * 4 + 3];
      out[o + 13] = this.B[i * 2]; out[o + 14] = this.B[i * 2 + 1];
    }
    return out;
  }
}

/** Crystal mesh builder (engine vertex layout); triangles oriented away from a given inside point. */
class MB {
  constructor() { this.P = []; this.N = []; this.U = []; this.C = []; this.I = []; }
  get count() { return this.P.length / 3; }
  v(p, n, u0, u1, c) { this.P.push(p[0], p[1], p[2]); this.N.push(n[0], n[1], n[2]); this.U.push(u0, u1); this.C.push(c[0], c[1], c[2]); return this.count - 1; }
  t(a, b, c, inside) {
    const P = this.P;
    const pa = [P[a * 3], P[a * 3 + 1], P[a * 3 + 2]], pb = [P[b * 3], P[b * 3 + 1], P[b * 3 + 2]], pc = [P[c * 3], P[c * 3 + 1], P[c * 3 + 2]];
    const g = V.cross(V.sub(pb, pa), V.sub(pc, pa));
    const cen = [(pa[0] + pb[0] + pc[0]) / 3 - inside[0], (pa[1] + pb[1] + pc[1]) / 3 - inside[1], (pa[2] + pb[2] + pc[2]) / 3 - inside[2]];
    if (V.dot(g, cen) < 0) this.I.push(a, c, b); else this.I.push(a, b, c);
  }
  mesh() { return rawMesh(this.P, this.N, this.U, this.C, this.I); }
}

// ───────────────────────────── cave shape (analytic) ─────────────────────────────
function makeShape(seed) {
  const n = E.makeNoise(seed), vn = makeVNoise(seed + 3), rng = E.makeNoise(seed + 77), rnd = () => rng.rand();
  const D = CAVE_DIMS, R = D.slab.radius;
  const sun = V.norm(CAVE_SHAFT.sun);

  // floor ramp: higher toward the back corner (where the gours terrace down), lowest at the open front
  const ramp = (x, z) => 0.27 + 0.2 * sm(0.35, -0.85, (x + z) * 0.5) + 0.03 * n.fbm2(x * 1.3 + 2, z * 1.3 - 1, { octaves: 3 }) + 0.008 * n.fbm2(x * 6, z * 6 + 3, { octaves: 2 });
  // pools: main pool + gours. Lobed (scalloped) outline like real rimstone dams.
  const pools = [{ ...D.pool, ph: 1.3, level: D.level, depth: D.poolDepth, main: true }];
  for (const g of CAVE_GOURS) pools.push({ ...g, level: ramp(g.x, g.z) + 0.016, depth: 0.05 });
  const lobeR = (p, a) => p.r * (1 + 0.09 * Math.sin(5 * a + p.ph) + 0.05 * Math.sin(11 * a + 2 * p.ph) + 0.04 * Math.sin(3 * a - p.ph));
  const poolDn = (p, x, z) => { const dx = x - p.x, dz = z - p.z; return Math.hypot(dx, dz) / lobeR(p, Math.atan2(dz, dx)); };

  // stalagmite sites (also raise small flowstone mounds in the floor)
  const mites = [];
  for (let tries = 0; mites.length < 26 && tries < 400; tries++) {
    const x = -0.82 + rnd() * 1.9, z = -0.82 + rnd() * 1.9;
    if (Math.max(Math.abs(x), Math.abs(z)) > 1.0) continue;
    if (pools.some((p) => poolDn(p, x, z) < (p.main ? 1.5 : 1.25))) continue;
    if (x + z > 1.25) continue;
    if (CAVE_PILLARS.some(([px, pz, pr]) => Math.hypot(x - px, z - pz) < pr * 2.6)) continue;
    if (Math.hypot(x - CAVE_SHAFT.x, z - CAVE_SHAFT.z) < 0.22) continue;
    if (mites.some((m) => Math.hypot(x - m.x, z - m.z) < 0.07)) continue;
    const big = rnd() < 0.3;
    mites.push({ x, z, h: big ? 0.16 + 0.26 * rnd() : 0.04 + 0.12 * rnd(), r: big ? 0.035 + 0.02 * rnd() : 0.014 + 0.014 * rnd(), ph: rnd() * 6.28 });
  }
  // a stalagmite under the shaft edge and one almost touching a stalactite (a column about to form)
  mites.push({ x: 0.5, z: -0.12, h: 0.5, r: 0.05, ph: 1.1, pair: true });

  const floor = (x, z) => {
    let f = ramp(x, z);
    for (const p of pools) {
      const dn = poolDn(p, x, z);
      if (dn > 1.3) continue;
      const bed = p.level - p.depth * (1 - 0.55 * dn * dn) - 0.004;
      const w = sm(1.14, 0.92, dn);
      f = f * (1 - w) + Math.min(f, bed) * w;
    }
    for (const m of mites) { const d2 = (x - m.x) ** 2 + (z - m.z) ** 2; f += m.r * 0.5 * Math.exp(-d2 / (m.r * m.r * 9)); }
    return f;
  };
  const shaftTopX = CAVE_SHAFT.x + sun[0] / sun[1] * 2.0, shaftTopZ = CAVE_SHAFT.z + sun[2] / sun[1] * 2.0;
  const ceil = (x, z) => {
    let c = D.ceil;
    const dome = Math.max(0, n.fbm2(x * 1.3 + 7, z * 1.3 - 3, { octaves: 3 }));
    c += 0.28 * dome * dome;
    c += 0.035 * n.fbm2(x * 3 + 1, z * 3, { octaves: 3 });
    const pend = Math.max(0, n.fbm2(x * 2.2 - 4, z * 2.2 + 6, { octaves: 2 }) - 0.1);
    c -= 0.5 * pend * pend;
    c -= 0.08 * sm(0.8, 1.15, Math.max(x, z));   // the slab lip comes down a little at the open front
    return c;
  };
  const top = (x, z) => {
    const d2 = (x - shaftTopX) ** 2 + (z - shaftTopZ) ** 2;
    return D.top - 0.016 + 0.01 * n.fbm2(x * 3.1, z * 3.1 + 7, { octaves: 3 }) + 0.005 * n.fbm2(x * 9, z * 9 + 1, { octaves: 2 }) - 0.13 * Math.exp(-d2 / 0.05);
  };
  // bedded limestone: layers ~0.13 thick, some stand out, soft beds between them are eroded into notches
  const strata = (y, w, k) => {
    const s = y * 7.5 + 0.35 * n.fbm2(w * 1.1 + k, y * 0.7, { octaves: 2 });
    const L = Math.floor(s), u = s - L;
    return 0.032 * (Math.sqrt(Math.max(0, 1 - (2 * u - 1) ** 2)) - 0.7) + 0.028 * (hash1(L * 17.3 + k) - 0.5);
  };
  // flowstone cascades (frozen waterfalls) bulging from the walls
  const cascX = (y, z) => 0.07 * Math.exp(-(((z + 0.5) / 0.13) ** 2)) * (0.65 + 0.35 * Math.abs(Math.sin(y * 13))) * sm(0.32, 0.75, y) * sm(1.75, 1.3, y);
  const cascZ = (x, y) => 0.08 * Math.exp(-(((x - 0.36) / 0.14) ** 2)) * (0.65 + 0.35 * Math.abs(Math.sin(y * 11 + 1))) * sm(0.32, 0.8, y) * sm(1.85, 1.35, y);
  // wall thickness (inward from the −x and −z cut planes)
  const tX = (y, z) => 0.31 + 0.055 * n.fbm2(y * 1.6 + 9, z * 1.6, { octaves: 3 }) + strata(y, z, 0) + cascX(y, z)
    - 0.12 * Math.exp(-((y - 0.62) ** 2 / 0.025 + (z - 0.5) ** 2 / 0.03))      // low alcove
    - 0.09 * Math.exp(-((y - 1.55) ** 2 / 0.02 + (z + 0.12) ** 2 / 0.05));     // high niche
  const tZ = (x, y) => 0.31 + 0.055 * n.fbm2(x * 1.6 - 5, y * 1.6 + 2, { octaves: 3 }) + strata(y, x, 5) + cascZ(x, y)
    - 0.11 * Math.exp(-((y - 0.7) ** 2 / 0.025 + (x + 0.25) ** 2 / 0.03))
    - 0.08 * Math.exp(-((y - 1.6) ** 2 / 0.02 + (x - 0.85) ** 2 / 0.04));

  // columns
  const cols = CAVE_PILLARS.map(([x, z, r, ph]) => ({ x, z, r, ph, f: floor(x, z), c: ceil(x, z), reach: r * 4.6 + 0.12 }));
  const colD = (cdef, x, y, z) => {
    const { r: r0, ph, f, c } = cdef;
    const u = cl((y - f) / (c - f));
    const dx = x - cdef.x - 0.035 * Math.sin(y * 3.1 + ph), dz = z - cdef.z - 0.035 * Math.cos(y * 2.7 + ph * 1.3);
    const d = Math.hypot(dx, dz);
    const rb = r0 * (1 - 0.15 * Math.sin(Math.PI * u) + 1.5 * Math.exp(-u / 0.1) + 1.9 * Math.exp(-(1 - u) / 0.1)) * (1 + 0.05 * Math.sin(y * 24 + ph));
    if (d > rb * 1.22 + 0.04) return (d - rb * 1.18) * 0.7;   // far outside the flutes: cheap bound
    const a = Math.atan2(dz, dx);
    const r = rb * (1 + 0.13 * Math.sin(a * 7 + ph + 1.5 * Math.sin(y * 4 + ph)) + 0.05 * Math.sin(a * 15 + y * 9));
    return (d - r) * 0.7;
  };

  // skylight shaft: elliptical crack, narrowest inside the slab, flared at both ends
  const shA = [CAVE_SHAFT.x, floor(CAVE_SHAFT.x, CAVE_SHAFT.z), CAVE_SHAFT.z];
  const [sE1, sE2] = basis(sun);
  const shaftAir = (x, y, z) => {
    if (y < 1.5) return -1;
    const v = [x - shA[0], y - shA[1], z - shA[2]], al = V.dot(v, sun);
    const p = [v[0] - sun[0] * al, v[1] - sun[1] * al, v[2] - sun[2] * al];
    const s = 1 + 0.9 * sm(2.02, 1.78, y) + 0.9 * sm(2.16, 2.34, y);
    const ra = 0.105 * s, rb = 0.075 * s;
    const q = Math.hypot(V.dot(p, sE1) / ra, V.dot(p, sE2) / rb);
    return (1 - q) * rb + 0.012 * vn(x * 12, y * 12, z * 12);
  };

  // geode pockets: centred just inside the wall surface
  const pockets = CAVE_POCKETS.map((k) => {
    let c;
    if (k.wall === 'x') c = [-HW + tX(k.u, k.v) - 0.035, k.u, k.v];
    else if (k.wall === 'z') c = [k.u, k.v, -HW + tZ(k.u, k.v) - 0.035];
    else c = [k.u, ceil(k.u, k.v) + 0.035, k.v];
    return { ...k, c };
  });

  const boxSd = (x, y, z, T) => Math.max(rrSdf(x, z, HW, HW, R), -y, y - T);
  // 3D lumps (solution pockets, knobs); calmer on the floor where sediment smooths the rock
  const lumps = (x, y, z, f) => {
    const w = 1 - 0.7 * sm(0.14, 0.0, y - f);
    return w * (0.024 * vn(x * 5.5, y * 7, z * 5.5) + 0.009 * vn(x * 14 + 3, y * 14, z * 14 - 2) + 0.004 * vn(x * 31, y * 31 + 5, z * 31));
  };
  /** Cave air (positive in the cavern) without the box; f, c, tx, tz may be passed precomputed. */
  const air = (x, y, z, f, c, tx, tz) => {
    let a = smin(y - f, c - y, 0.1);
    a = smin(a, x + HW - tx, 0.14);
    a = smin(a, z + HW - tz, 0.14);
    for (const cd of cols) if (Math.abs(x - cd.x) < cd.reach && Math.abs(z - cd.z) < cd.reach) a = smin(a, colD(cd, x, y, z), 0.09);
    const aa = Math.abs(a);
    if (aa < 0.11) a += lumps(x, y, z, f) * sm(0.11, 0.06, aa);
    if (y > 1.5) a = Math.max(a, shaftAir(x, y, z));
    for (const k of pockets) {
      const dx = x - k.c[0], dy = y - k.c[1], dz = z - k.c[2];
      if (Math.abs(dx) > k.r + 0.06 || Math.abs(dy) > k.r + 0.06 || Math.abs(dz) > k.r + 0.06) continue;
      a = Math.max(a, k.r - Math.hypot(dx, dy, dz) + 0.008 * vn(x * 40, y * 40, z * 40));
    }
    return a;
  };
  /** Full signed field: negative in rock, positive in air (outside the cube or in the cave). */
  const sdf = (x, y, z) => {
    const T = top(x, z), box = boxSd(x, y, z, T);
    if (box > 0.06) return box;
    return Math.max(box, air(x, y, z, floor(x, z), ceil(x, z), tX(y, z), tZ(x, y)));
  };
  return { floor, ceil, top, tX, tZ, cascX, cascZ, ramp, pools, lobeR, poolDn, mites, cols, colD, pockets, shaftAir, shA, sun, shaftTop: [shaftTopX, shaftTopZ],
    boxSd, air, sdf, noise: n, vn, R };
}

// ───────────────────────────── distance field + surface nets ─────────────────────────────
/**
 * Sample the signed field on the block grid (cell 2.3 / n, origin two cells outside the cube). `dom` (extended mode
 * only, from scenes/crystal-cave-extended.js) enlarges the same grid toward +x / +z: { nx, ny, nz } (point counts, the
 * cell size stays the block's; px / pz pad the −x / −z side by that many cells, a multiple of 4, so the block's grid
 * points and its 4-cell blocks are a subset), noBox (no cube cut: the field is the
 * cave air alone), keep(i0, k0, i1, k1) (false: a column range outside the camera's view, filled as solid rock).
 */
function buildField(shape, dom = null) {
  const D = CAVE_DIMS, h = 2.3 / D.n, M = 2, N0 = D.n + 2 * M + 1;
  const NX = dom ? dom.nx : N0, NY = dom ? dom.ny : N0, NZ = dom ? dom.nz : N0;
  const noBox = !!(dom && dom.noBox), keep = dom && dom.keep;
  const ox = -HW - (M + (dom ? dom.px || 0 : 0)) * h, oy = -M * h, oz = -HW - (M + (dom ? dom.pz || 0 : 0)) * h;
  const SY = NX, SZ = NX * NY;
  const S = new Float32Array(NX * NY * NZ);
  const F2 = new Float32Array(NX * NZ), C2 = new Float32Array(NX * NZ), T2 = new Float32Array(NX * NZ), B2 = new Float32Array(NX * NZ);
  const TX = new Float32Array(NY * NZ), TZ = new Float32Array(NX * NY);
  for (let k = 0; k < NZ; k++) for (let i = 0; i < NX; i++) {
    const x = ox + i * h, z = oz + k * h, q = i + k * NX;
    F2[q] = shape.floor(x, z); C2[q] = shape.ceil(x, z); T2[q] = shape.top(x, z); B2[q] = noBox ? -1e9 : rrSdf(x, z, HW, HW, shape.R);
  }
  for (let b = 0; b < NZ; b++) for (let a = 0; a < NY; a++) TX[a + b * NY] = shape.tX(oy + a * h, oz + b * h);    // (y index a, z index b)
  for (let b = 0; b < NY; b++) for (let a = 0; a < NX; a++) TZ[a + b * NX] = shape.tZ(ox + a * h, oy + b * h);    // (x index a, y index b)
  const done = new Uint8Array(NX * NY * NZ);
  const evalAt = (i, j, k) => {
    const idx = i + SY * j + SZ * k;
    if (done[idx]) return S[idx];
    done[idx] = 1;
    const x = ox + i * h, y = oy + j * h, z = oz + k * h, q = i + k * NX;
    if (noBox) return (S[idx] = shape.air(x, y, z, F2[q], C2[q], TX[j + k * NY], TZ[i + j * NX]));
    const box = Math.max(B2[q], -y, y - T2[q]);
    return (S[idx] = box > 0.06 ? box : Math.max(box, shape.air(x, y, z, F2[q], C2[q], TX[j + k * NY], TZ[i + j * NX])));
  };
  // coarse-to-fine: blocks whose corners are all clearly on one side of the surface are filled by interpolation.
  // Level 1: blocks of 4³ cells (margin 0.12); level 2: the remaining blocks split into 2³-cell sub-blocks (margin 0.06).
  const fillBlock = (i0, j0, k0, bs) => {
    const c = [];
    for (let q = 0; q < 8; q++) c.push(S[i0 + (q & 1) * bs + SY * (j0 + ((q >> 1) & 1) * bs) + SZ * (k0 + ((q >> 2) & 1) * bs)]);
    for (let k = 0; k <= bs; k++) for (let j = 0; j <= bs; j++) for (let i = 0; i <= bs; i++) {
      const idx = i0 + i + SY * (j0 + j) + SZ * (k0 + k);
      if (done[idx]) continue;
      const tx = i / bs, ty = j / bs, tz = k / bs;
      const a = c[0] + (c[1] - c[0]) * tx, b = c[2] + (c[3] - c[2]) * tx, d = c[4] + (c[5] - c[4]) * tx, e = c[6] + (c[7] - c[6]) * tx;
      const f = a + (b - a) * ty, g = d + (e - d) * ty;
      S[idx] = f + (g - f) * tz;
    }
  };
  const isFar = (i0, j0, k0, bs, margin) => {
    let pos = 0, neg = 0;
    for (let c = 0; c < 8; c++) {
      const v = evalAt(i0 + (c & 1) * bs, j0 + ((c >> 1) & 1) * bs, k0 + ((c >> 2) & 1) * bs);
      if (v > margin) pos++; else if (v < -margin) neg++;
    }
    return pos === 8 || neg === 8;
  };
  const BS = 2, NBX = (NX - 1) / BS, NBY = (NY - 1) / BS, NBZ = (NZ - 1) / BS, far = new Uint8Array(NBX * NBY * NBZ);
  const farLater = [];
  for (let kb = 0; kb < NBZ / 2; kb++) for (let ib = 0; ib < NBX / 2; ib++) {
    const outside = keep && !keep(ib * 4, kb * 4, ib * 4 + 4, kb * 4 + 4);
    for (let jb = 0; jb < NBY / 2; jb++) {
      const i0 = ib * 4, j0 = jb * 4, k0 = kb * 4;
      if (outside) {   // outside the view: solid rock, no surface
        for (let q = 0; q < 8; q++) far[(ib * 2 + (q & 1)) + NBX * ((jb * 2 + ((q >> 1) & 1)) + NBY * (kb * 2 + ((q >> 2) & 1)))] = 1;
        for (let k = k0; k <= k0 + 4; k++) for (let j = j0; j <= j0 + 4; j++) for (let i = i0; i <= i0 + 4; i++) { const idx = i + SY * j + SZ * k; if (!done[idx]) { done[idx] = 1; S[idx] = -0.3; } }
        continue;
      }
      if (isFar(i0, j0, k0, 4, 0.12)) {
        for (let q = 0; q < 8; q++) far[(ib * 2 + (q & 1)) + NBX * ((jb * 2 + ((q >> 1) & 1)) + NBY * (kb * 2 + ((q >> 2) & 1)))] = 1;
        farLater.push(i0, j0, k0, 4);
        continue;
      }
      for (let q = 0; q < 8; q++) {
        const si = ib * 2 + (q & 1), sj = jb * 2 + ((q >> 1) & 1), sk = kb * 2 + ((q >> 2) & 1);
        if (isFar(si * 2, sj * 2, sk * 2, 2, 0.06)) { far[si + NBX * (sj + NBY * sk)] = 1; farLater.push(si * 2, sj * 2, sk * 2, 2); continue; }
        for (let k = sk * 2; k <= sk * 2 + 2; k++) for (let j = sj * 2; j <= sj * 2 + 2; j++) for (let i = si * 2; i <= si * 2 + 2; i++) evalAt(i, j, k);
      }
    }
  }
  for (let q = 0; q < farLater.length; q += 4) fillBlock(farLater[q], farLater[q + 1], farLater[q + 2], farLater[q + 3]);
  const G = { S, NX, NY, NZ, h, ox, oy, oz, far, NB: NBX, NBX, NBY, NBZ, BS, F2, C2, T2 };
  const bil = (A, x, z) => {
    let fx = (x - ox) / h, fz = (z - oz) / h;
    fx = Math.max(0, Math.min(NX - 1.001, fx)); fz = Math.max(0, Math.min(NZ - 1.001, fz));
    const i = Math.floor(fx), k = Math.floor(fz), tx = fx - i, tz = fz - k, o = i + k * NX;
    const a = A[o] + (A[o + 1] - A[o]) * tx, b = A[o + NX] + (A[o + NX + 1] - A[o + NX]) * tx;
    return a + (b - a) * tz;
  };
  G.floorAt = (x, z) => bil(F2, x, z); G.ceilAt = (x, z) => bil(C2, x, z); G.topAt = (x, z) => bil(T2, x, z);
  G.at = (x, y, z) => {   // trilinear sample (clamped)
    let fx = (x - ox) / h, fy = (y - oy) / h, fz = (z - oz) / h;
    fx = Math.max(0, Math.min(NX - 1.001, fx)); fy = Math.max(0, Math.min(NY - 1.001, fy)); fz = Math.max(0, Math.min(NZ - 1.001, fz));
    const i = Math.floor(fx), j = Math.floor(fy), k = Math.floor(fz), tx = fx - i, ty = fy - j, tz = fz - k;
    const o = i + SY * j + SZ * k, sy = SY, sz = SZ;
    const a = S[o] + (S[o + 1] - S[o]) * tx, b = S[o + sy] + (S[o + sy + 1] - S[o + sy]) * tx;
    const c = S[o + sz] + (S[o + sz + 1] - S[o + sz]) * tx, d = S[o + sz + sy] + (S[o + sz + sy + 1] - S[o + sz + sy]) * tx;
    const e = a + (b - a) * ty, f = c + (d - c) * ty;
    return e + (f - e) * tz;
  };
  G.grad = (x, y, z) => {
    const e = h;
    return V.norm([G.at(x + e, y, z) - G.at(x - e, y, z), G.at(x, y + e, z) - G.at(x, y - e, z), G.at(x, y, z + e) - G.at(x, y, z - e)]);
  };
  return G;
}

/** Naive surface nets: one vertex per sign-changing cell, a quad per sign-changing grid edge. */
function surfaceNets(G) {
  const { S, NX, NY, NZ, h, ox, oy, oz } = G, NCX = NX - 1, NCY = NY - 1;
  const cellV = new Int32Array(NCX * NCY * (NZ - 1)).fill(-1);
  const P = [];
  const sy = NX, sz = NX * NY;
  const cOff = [0, 1, sy, sy + 1, sz, sz + 1, sz + sy, sz + sy + 1];
  const cPos = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]];
  const EDG = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  const v = new Float32Array(8);
  const { far, NBX, NBY, NBZ, BS } = G;
  const nearCells = [];
  for (let kb = 0; kb < NBZ; kb++) for (let jb = 0; jb < NBY; jb++) for (let ib = 0; ib < NBX; ib++) if (!far[ib + NBX * (jb + NBY * kb)]) nearCells.push(ib, jb, kb);
  const forNear = (fn) => {
    for (let q = 0; q < nearCells.length; q += 3) {
      const i0 = nearCells[q] * BS, j0 = nearCells[q + 1] * BS, k0 = nearCells[q + 2] * BS;
      for (let k = k0; k < k0 + BS; k++) for (let j = j0; j < j0 + BS; j++) for (let i = i0; i < i0 + BS; i++) fn(i, j, k);
    }
  };
  forNear((i, j, k) => {
    const o = i + sy * j + sz * k;
    let mask = 0;
    for (let c = 0; c < 8; c++) { v[c] = S[o + cOff[c]]; if (v[c] < 0) mask |= 1 << c; }
    if (mask === 0 || mask === 255) return;
    let sx = 0, syy = 0, szz = 0, cnt = 0;
    for (const [a, b] of EDG) {
      const ia = (mask >> a) & 1, ib = (mask >> b) & 1;
      if (ia === ib) continue;
      const t = v[a] / (v[a] - v[b]);
      sx += cPos[a][0] + (cPos[b][0] - cPos[a][0]) * t; syy += cPos[a][1] + (cPos[b][1] - cPos[a][1]) * t; szz += cPos[a][2] + (cPos[b][2] - cPos[a][2]) * t; cnt++;
    }
    cellV[i + NCX * (j + NCY * k)] = P.length / 3;
    P.push(ox + (i + sx / cnt) * h, oy + (j + syy / cnt) * h, oz + (k + szz / cnt) * h);
  });
  const I = [];
  const cv = (i, j, k) => cellV[i + NCX * (j + NCY * k)];
  forNear((i, j, k) => {
    if (i < 1 || j < 1 || k < 1) return;
    const o = i + sy * j + sz * k, s0 = S[o] < 0;
    // edge along x from (i,j,k): cells sharing it differ in j, k
    if ((S[o + 1] < 0) !== s0) { const a = cv(i, j - 1, k - 1), b = cv(i, j, k - 1), c = cv(i, j, k), d = cv(i, j - 1, k); if (a >= 0 && b >= 0 && c >= 0 && d >= 0) I.push(a, b, c, a, c, d); }
    if ((S[o + sy] < 0) !== s0) { const a = cv(i - 1, j, k - 1), b = cv(i, j, k - 1), c = cv(i, j, k), d = cv(i - 1, j, k); if (a >= 0 && b >= 0 && c >= 0 && d >= 0) I.push(a, b, c, a, c, d); }
    if ((S[o + sz] < 0) !== s0) { const a = cv(i - 1, j - 1, k), b = cv(i, j - 1, k), c = cv(i, j, k), d = cv(i - 1, j, k); if (a >= 0 && b >= 0 && c >= 0 && d >= 0) I.push(a, b, c, a, c, d); }
  });
  return { P, I };
}

/** Sky visibility on a coarse grid: fraction of rays that escape the cube through the open sides or the shaft. */
function buildVisibility(G) {
  const NV = 30, hv = 2.5 / (NV - 1), o0 = [-1.25, -0.1, -1.25];
  const vis = new Float32Array(NV * NV * NV);
  const dirs = [];
  const K = 14;
  for (let i = 0; i < K; i++) {   // Fibonacci sphere
    const y = 1 - (2 * (i + 0.5)) / K, r = Math.sqrt(1 - y * y), a = i * 2.39996;
    dirs.push([Math.cos(a) * r, y, Math.sin(a) * r]);
  }
  for (let k = 0; k < NV; k++) for (let j = 0; j < NV; j++) for (let i = 0; i < NV; i++) {
    const p = [o0[0] + i * hv, o0[1] + j * hv, o0[2] + k * hv];
    const idx = i + NV * (j + NV * k);
    const s0 = G.at(p[0], p[1], p[2]);
    if (Math.abs(p[0]) > HW || Math.abs(p[2]) > HW || p[1] > 2.3 || p[1] < 0) { vis[idx] = 1; continue; }
    if (s0 < -0.02) { vis[idx] = 0; continue; }
    let esc = 0;
    for (const d of dirs) {
      let t = 0.01, ok = false;
      for (let s = 0; s < 28; s++) {
        const q = [p[0] + d[0] * t, p[1] + d[1] * t, p[2] + d[2] * t];
        if (Math.abs(q[0]) > HW + 0.02 || Math.abs(q[2]) > HW + 0.02 || q[1] > 2.32 || q[1] < 0) { ok = true; break; }
        const sd = G.at(q[0], q[1], q[2]);
        if (sd < 0.003) break;
        t += Math.max(sd * 0.85, 0.016);
      }
      if (ok) esc += 0.6 + 0.4 * Math.max(0, d[1]);   // light from above counts a bit more
    }
    vis[idx] = Math.min(1, esc / (K * 0.75));
  }
  return (x, y, z) => {
    let fx = (x - o0[0]) / hv, fy = (y - o0[1]) / hv, fz = (z - o0[2]) / hv;
    fx = Math.max(0, Math.min(NV - 1.001, fx)); fy = Math.max(0, Math.min(NV - 1.001, fy)); fz = Math.max(0, Math.min(NV - 1.001, fz));
    const i = Math.floor(fx), j = Math.floor(fy), k = Math.floor(fz), tx = fx - i, ty = fy - j, tz = fz - k;
    const o = i + NV * (j + NV * k), sy = NV, sz = NV * NV;
    const a = vis[o] + (vis[o + 1] - vis[o]) * tx, b = vis[o + sy] + (vis[o + sy + 1] - vis[o + sy]) * tx;
    const c = vis[o + sz] + (vis[o + sz + 1] - vis[o + sz]) * tx, d = vis[o + sz + sy] + (vis[o + sz + sy + 1] - vis[o + sz + sy]) * tx;
    const e = a + (b - a) * ty, f = c + (d - c) * ty;
    return e + (f - e) * tz;
  };
}

// ───────────────────────────── rock surface colouring ─────────────────────────────
function makePaint(shape, pal, G, visAt) {
  const c = (k) => E.color(pal[k]);
  const lime = c('lime'), limeD = c('limeDark'), ceilC = c('ceil'), mud = c('mud'), calc = c('calcite'), flow = c('flow'), cream = c('cream'),
    moon = c('moon'), bed = c('bed'), ag = [c('agate'), c('agate2'), c('agate3')], vug = c('vug'), topC = c('top'), moss = c('moss'), soil = c('soil');
  const cuts = [c('cut'), c('cut2'), c('cut3'), c('cut4'), c('cut'), c('cut3')];
  const vn = shape.vn;
  const n = { fbm2: (x, z) => 0.62 * vn(x, 0.37, z) + 0.3 * vn(x * 2.03 + 5.1, 1.7, z * 2.03 - 3.3) };   // cheap 2D fbm
  const sun = shape.sun, shA = shape.shA;
  const AOD = [0.03, 0.07, 0.14, 0.26], AOW = [0.5, 0.3, 0.2, 0.12];
  const ao = (p, nr) => {
    let occ = 0;
    for (let q = 0; q < 4; q++) { const d = AOD[q]; occ += Math.max(0, d - G.at(p[0] + nr[0] * d, p[1] + nr[1] * d, p[2] + nr[2] * d)) / d * AOW[q]; }
    return cl(1 - occ * 0.9);
  };
  const amb = (p, nr) => cl(visAt(p[0] + nr[0] * 0.07, p[1] + nr[1] * 0.07, p[2] + nr[2] * 0.07));
  const shaftDist = (p) => {
    const v = V.sub(p, shA), al = V.dot(v, sun);
    return V.len(V.sub(v, V.scale(sun, al)));
  };

  /** Paint one rock vertex (local coords). Returns {c, a: [wet, druse, amb, flow]}. */
  return function paint(p, nr) {
    const [x, y, z] = p;
    const T = G.topAt(x, z), f = G.floorAt(x, z), ce = G.ceilAt(x, z);
    const box = shape.boxSd(x, y, z, T);
    const a0 = ao(p, nr), vis = amb(p, nr);
    const mott = 1 + 0.08 * vn(x * 9, y * 9, z * 9) + 0.05 * vn(x * 31, y * 31, z * 31);
    let col, wet = 0.1, druse = 0, fl = 0;
    if (box > -0.012) {
      if (y > T - 0.03 && nr[1] > 0.35) {   // ground above the cave: thin soil and moss, darker toward the doline
        const mz = cl((n.fbm2(x * 2.6 + 4, z * 2.6, { octaves: 3 }) + 0.05) * 2.2);
        col = mix3(mix3(topC, soil, 0.4 * cl(n.fbm2(x * 7, z * 7 + 3, { octaves: 2 }) + 0.5)), moss, mz * 0.8);
        wet = 0.15;
      } else if (y < 0.02) {
        col = cuts[2].map((v) => v * 0.5);
      } else {   // the cut sides: a geological section with limestone beds, sediment on the floor, soil at the top
        const along = x - z;
        const s = y * 10 + 0.45 * n.fbm2(along * 1.4 + 3, y * 1.8, { octaves: 3 });
        const L = Math.floor(s), u = s - L;
        col = cuts[Math.floor(hash1(L * 7.7) * cuts.length)].slice();
        col = col.map((v) => v * (0.93 + 0.07 * Math.sin(u * Math.PI)) * (1 - 0.12 * sm(0.06, 0.0, u)));
        if (y < f + 0.01 && y > f - 0.05) col = mix3(col, mix3(mud, calc, 0.3), sm(f - 0.05, f - 0.01, y) * 0.8);   // floor sediment
        if (y > T - 0.06) col = mix3(col, soil, sm(T - 0.06, T - 0.025, y));
        col = col.map((v) => v * mott);
        return { c: col, a: [0.05, 0, Math.max(vis, 0.55) * (0.7 + 0.3 * a0), 0] };
      }
      return { c: col.map((v) => v * mott * (0.6 + 0.4 * a0)), a: [wet, 0, vis * a0, 0] };
    }
    // ── inside the cave ──
    const sd = shaftDist(p);
    // pockets (geodes): vug lining inside, agate rind around the mouth
    for (const k of shape.pockets) {
      const dd = Math.hypot(x - k.c[0], y - k.c[1], z - k.c[2]);
      if (dd < k.r + 0.006) {
        return { c: vug.map((v) => v * mott), a: [0.1, 1, vis * a0, 0.4] };
      }
      if (dd < k.r + 0.055) {
        const bnd = Math.floor((dd - k.r) / 0.0085 + 0.4 * vn(x * 30, y * 30, z * 30));
        const cc = ag[((bnd % 3) + 3) % 3];
        return { c: mix3(cc, lime, sm(k.r + 0.035, k.r + 0.055, dd)).map((v) => v * mott), a: [0.25, 0.35, vis * a0, 0.8] };
      }
    }
    if (y > ce - 0.25 && sd < 0.36 && y > 1.6) {   // the shaft: sun-bleached rock, a little moss toward the light
      col = mix3(lime, moss, 0.55 * sm(2.05, 2.3, y) * cl(0.5 + n.fbm2(x * 9, y * 9 + z * 9, { octaves: 2 })));
      col = mix3(col, cream, 0.15);
      return { c: col.map((v) => v * mott), a: [0.08, 0.05, vis * a0, 0.1] };
    }
    // columns: banded orange / cream flowstone, wet
    for (const cd of shape.cols) {
      const d = Math.hypot(x - cd.x, z - cd.z);
      if (d < cd.r * 3.4 && y > cd.f - 0.05 && y < cd.c + 0.05) {
        const bands = 0.5 + 0.5 * Math.sin(y * 38 + 2.5 * vn(x * 8, y * 3, z * 8) + cd.ph);
        col = mix3(mix3(cream, flow, 0.35 + 0.45 * bands), calc, 0.2 * sm(0.3, 0.8, vn(x * 20, y * 4, z * 20)));
        const kk = sm(cd.r * 3.4, cd.r * 2.2, d);
        if (kk > 0.01) {
          const base = nr[1] > 0.5 ? calc : lime;
          col = mix3(base, col, kk);
          return { c: col.map((v) => v * mott), a: [0.45 + 0.35 * kk, 0.05, vis * a0, 0.85 * kk] };
        }
      }
    }
    if (nr[1] > 0.5 && y < 0.8) {
      // floor: white calcite around pools and gours (beds and dams), dark wet mud in the hollows
      let near = 0, inPool = null;
      for (const pl of shape.pools) {
        const dn = shape.poolDn(pl, x, z);
        if (dn < 1.0 && y < pl.level + 0.003) inPool = pl;
        near = Math.max(near, sm(1.75, 1.05, dn));
      }
      if (inPool) {
        const dep = inPool.level - y;
        col = mix3(bed, calc, 0.4 + 0.3 * vn(x * 12, 0, z * 12));
        col = col.map((v) => v * (1 - 0.25 * cl(dep / 0.1)));
        return { c: col, a: [1, 0.2, vis * a0, 0.95] };
      }
      const mm = sm(-0.05, 0.3, n.fbm2(x * 1.8 + 3, z * 1.8 - 2, { octaves: 3 })) * (1 - near);
      let mit = 0;
      for (const m of shape.mites) mit = Math.max(mit, Math.exp(-((x - m.x) ** 2 + (z - m.z) ** 2) / (m.r * m.r * 12)));
      col = mix3(mix3(lime, calc, 0.55), mud, mm);
      col = mix3(col, calc, Math.max(near * 0.85, mit * 0.8));
      wet = 0.3 + 0.45 * mm + 0.5 * near;
      fl = 0.55 * mm + 0.7 * Math.max(near, mit);
      druse = 0.12 * (1 - mm);
    } else if (nr[1] < -0.45 && y > 1.2) {
      // ceiling: darker bedding plane, wet seeps, patches of crystal crust
      col = mix3(ceilC, limeD, 0.4 * cl(0.5 + n.fbm2(x * 3 + 2, z * 3, { octaves: 2 })));
      const seep = sm(0.15, 0.45, n.fbm2(x * 4 - 7, z * 4 + 1, { octaves: 2 }));
      col = mix3(col, cream, seep * 0.35);
      wet = 0.25 + 0.6 * seep;
      fl = 0.4 * seep;
      druse = 0.3 * sm(0.1, 0.4, n.fbm2(x * 5 + 9, z * 5 - 4, { octaves: 2 }));
    } else {
      // walls: bedded limestone, flowstone cascades, wet streaks, moonmilk, crust
      const casc = Math.max(shape.cascX(y, z) / 0.07 * sm(-0.6, -0.9, x), shape.cascZ(x, y) / 0.08 * sm(-0.6, -0.9, z));
      const band = 0.5 + 0.5 * Math.sin(y * 70 + 3 * vn(x * 6, y * 2, z * 6));
      col = mix3(lime, limeD, 0.35 * cl(0.5 + vn(x * 3, y * 9, z * 3)));
      const streak = sm(0.25, 0.6, vn(x * 26, y * 2.2, z * 26));
      col = mix3(col, mix3(flow, cream, band * 0.6), cl(casc * 1.3));
      const mm = sm(0.35, 0.6, vn(x * 4 + 11, y * 4, z * 4 - 3)) * (1 - cl(casc * 2));
      col = mix3(col, moon, mm * 0.6);
      wet = 0.2 + 0.5 * streak + 0.6 * cl(casc * 1.4);
      fl = cl(casc * 1.4) * 0.95 + mm * 0.5;
      druse = 0.35 * sm(0.3, 0.55, vn(x * 6 - 3, y * 6, z * 6 + 8)) * (1 - cl(casc * 2));
      for (const k of shape.pockets) druse = Math.max(druse, 0.7 * sm(k.r * 2.2, k.r * 1.2, Math.hypot(x - k.c[0], y - k.c[1], z - k.c[2])));
    }
    const lit = sm(0.4, 0.15, sd) * sm(0.6, 0.9, y);   // the sun patch is drier
    wet *= 1 - 0.5 * lit;
    return { c: col.map((v) => v * mott * (0.55 + 0.45 * a0)), a: [cl(wet), cl(druse), vis * (0.35 + 0.65 * a0), cl(fl)] };
  };
}

// ───────────────────────────── speleothems ─────────────────────────────
/**
 * Sweep a tube through ring centres with per-ring radius and a pointed or open end. Normals are analytic
 * (radial, tilted by the radius slope). attr(u 0..1, p) -> {c, a, b}.
 */
function tube(rb, pts, radii, seg, attr, { tipEnd = null, rough = null } = {}) {
  const n = pts.length;
  const tan = pts.map((p, i) => V.norm(V.sub(pts[Math.min(n - 1, i + 1)], pts[Math.max(0, i - 1)])));
  let [u, w] = basis(tan[0]);
  const lens = [0];
  for (let i = 1; i < n; i++) lens.push(lens[i - 1] + V.len(V.sub(pts[i], pts[i - 1])));
  const L = lens[n - 1] || 1;
  const rings = [];
  for (let i = 0; i < n; i++) {
    if (i > 0) { const t = tan[i]; u = V.norm(V.sub(u, V.scale(t, V.dot(u, t)))); w = V.cross(t, u); }
    const dr = (radii[Math.min(n - 1, i + 1)] - radii[Math.max(0, i - 1)]) / Math.max(1e-5, lens[Math.min(n - 1, i + 1)] - lens[Math.max(0, i - 1)]);
    const ring = [];
    for (let k = 0; k < seg; k++) {
      const a = (k / seg) * 6.2831853;
      const d = V.add(V.scale(u, Math.cos(a)), V.scale(w, Math.sin(a)));
      const rr = radii[i] * (rough ? rough(i, k, a) : 1);
      const p = V.add(pts[i], V.scale(d, rr));
      const nr = V.norm(V.sub(d, V.scale(tan[i], dr)));
      const at = attr(lens[i] / L, p, nr);
      ring.push(rb.v(p, nr, at.c, at.a, at.b));
    }
    rings.push(ring);
  }
  for (let i = 0; i < n - 1; i++) for (let k = 0; k < seg; k++) {
    const k1 = (k + 1) % seg, a = rings[i][k], b = rings[i][k1], c = rings[i + 1][k1], d = rings[i + 1][k];
    rb.t(a, b, c); rb.t(a, c, d);
  }
  if (tipEnd) {
    const at = attr(1, tipEnd, tan[n - 1]);
    const tip = rb.v(tipEnd, tan[n - 1], at.c, at.a, at.b);
    for (let k = 0; k < seg; k++) rb.t(rings[n - 1][k], rings[n - 1][(k + 1) % seg], tip);
  }
  return rings;
}

/** Append an engine mesh (icosphere etc.) with constant attributes. */
function appendMesh(rb, m, attr) {
  const b0 = rb.count;
  for (let i = 0; i < m.positions.length / 3; i++) {
    const p = [m.positions[i * 3], m.positions[i * 3 + 1], m.positions[i * 3 + 2]], nr = [m.normals[i * 3], m.normals[i * 3 + 1], m.normals[i * 3 + 2]];
    const at = attr(p, nr);
    rb.v(p, nr, at.c, at.a, at.b);
  }
  for (const i of m.indices) rb.I.push(i + b0);
}

function buildSpeleothems(rb, shape, pal, G, visAt, seed, X = null) {
  let rng = E.makeNoise(seed + 501);
  const rnd = () => rng.rand();
  const vn = shape.vn;
  const col = (k) => E.color(pal[k]);
  const cream = col('cream'), flow = col('flow'), calc = col('calcite'), moon = col('moon'), lime = col('lime'), mud = col('mud');
  const rust = E.color('#7E4A2C'), tan = E.color('#B08A62');
  const vis = (p) => cl(visAt(p[0], p[1], p[2]));
  // march up / down to the rock surface
  const ceilingAt = (x, z) => { const c = G.ceilAt(x, z); for (let y = c - 0.3; y < c + 0.2; y += 0.005) if (G.at(x, y, z) < 0) return y; return null; };
  const floorAt = (x, z) => { const f = G.floorAt(x, z); for (let y = f + 0.25; y > f - 0.15; y -= 0.005) if (G.at(x, y, z) < 0) return y; return null; };
  let inBox = (x, z, m = 0.06) => rrSdf(x, z, HW, HW, shape.R) < -m;
  const drips = [];
  const tips = [];   // stalactite tips (for picking / pairing)

  // ── stalactites: carrot cones with growth rings, along ceiling joints, at the front lip and over the pools ──
  const stalactite = (x, z, L, r0, opts = {}) => {
    const y0 = ceilingAt(x, z);
    if (y0 === null) return null;
    const ph = rnd() * 6.28, bend = [(rnd() - 0.5) * 0.12 * L, 0, (rnd() - 0.5) * 0.12 * L];
    const rings = Math.max(6, Math.min(22, Math.round(L / 0.012)));
    const pts = [], radii = [];
    for (let j = 0; j <= rings; j++) {
      const u = j / rings, yy = y0 + 0.05 - (L + 0.05) * u, uu = cl((u * (L + 0.05) - 0.05) / L);
      pts.push([x + bend[0] * uu * uu, yy, z + bend[2] * uu * uu]);
      radii.push(r0 * Math.pow(1 - uu * 0.985, 0.8) * (1 + 0.7 * Math.exp(-uu / 0.08)) * (1 + 0.07 * Math.sin(uu * L * 150 + ph)) + 0.0018);
    }
    const tip = [pts[rings][0], y0 - L - 0.004, pts[rings][2]];
    const dark = rnd() * 0.5;
    tube(rb, pts, radii, r0 > 0.02 ? 12 : 8, (u, p) => {
      const bands = 0.5 + 0.5 * Math.sin(u * L * 90 + ph + 2 * vn(p[0] * 30, p[1] * 30, p[2] * 30));
      const cc = mix3(mix3(cream, tan, dark * (0.4 + 0.6 * bands)), moon, sm(0.75, 1, u) * 0.6);
      return { c: cc, a: [0.35 + 0.6 * u, 0.05, vis(p), 0.85], b: [0.25 * u, 0] };
    }, { tipEnd: tip, rough: (i, k, a) => 1 + 0.06 * Math.sin(a * 3 + i * 0.7 + ph) });
    // hanging drop at the tip
    if (opts.drop !== false && rnd() < 0.7) {
      const dm = E.icosphere({ radius: 0.0042, detail: 1 });
      appendMesh(rb, E.transformMesh(dm, E.mat4.trs([tip[0], tip[1] - 0.0025, tip[2]], [0, 0, 0], [1, 1.25, 1])), () => ({ c: [0.6, 0.66, 0.7], a: [1, 0, vis(tip), 1], b: [0, 1] }));
    }
    tips.push({ p: tip, root: [x, y0, z], L });
    return tip;
  };
  // ceiling joints: stalactites line up along fractures
  const joints = [
    { a: [-0.75, 0.9], b: [0.9, -0.25], n: 26 },
    { a: [-0.2, -0.8], b: [0.6, 0.95], n: 18 },
    { a: [-0.85, -0.2], b: [0.2, 0.6], n: 14 },
  ];
  const doJoints = (joints) => { for (const j of joints) {
    for (let i = 0; i < j.n; i++) {
      const u = (i + rnd() * 0.8) / j.n;
      const x = j.a[0] + (j.b[0] - j.a[0]) * u + (rnd() - 0.5) * 0.06, z = j.a[1] + (j.b[1] - j.a[1]) * u + (rnd() - 0.5) * 0.06;
      if (!inBox(x, z, 0.05)) continue;
      if (Math.hypot(x - shape.shA[0] + 0.4, z - shape.shA[2] + 0.32) < 0.2) continue;   // keep the shaft mouth clear
      const big = rnd() < 0.3;
      stalactite(x, z, big ? 0.16 + 0.3 * rnd() : 0.04 + 0.12 * rnd(), big ? 0.028 + 0.018 * rnd() : 0.01 + 0.012 * rnd());
    }
  } };
  doJoints(joints);
  // the front lip of the ceiling slab: a fringe seen from outside
  for (let i = 0; i < 34; i++) {
    const side = rnd() < 0.55, t = -0.95 + rnd() * 1.95, inset = 0.06 + rnd() * 0.18;
    const x = side ? t : HW - inset, z = side ? HW - inset : t;
    stalactite(x, z, 0.03 + 0.16 * rnd() * rnd() + 0.04 * rnd(), 0.008 + 0.016 * rnd());
  }
  // over the pools: the drip sources
  const dripSpots = [[0.12, 0.3], [0.42, 0.44], [0.3, 0.12], [0.2, 0.58], [-0.32, -0.02], [-0.55, -0.42], [-0.06, -0.46]];
  const doDrips = (dripSpots, i0 = 0) => { dripSpots.forEach(([x, z], ii) => {
    const i = ii + i0;
    const L = 0.12 + 0.2 * rnd(), tip = stalactite(x, z, L, 0.016 + 0.014 * rnd(), { drop: false });
    if (!tip) return;
    const pool = shape.pools.find((p) => shape.poolDn(p, x, z) < 0.95);
    if (!pool) return;
    const h = tip[1] - pool.level;
    if (h < 0.2) return;
    drips.push({ x: tip[0], z: tip[2], tip: tip[1], level: pool.level, period: 2.2 + 2.4 * hash1(i * 3.3 + seed), phase: 7 * hash1(i * 9.1), fall: Math.sqrt((2 * h) / GRAV) });
  }); };
  doDrips(dripSpots);

  // ── soda straws: clusters of thin hollow tubes, each with a drop ──
  const strawSpots = [[0.55, 0.62], [-0.45, 0.4], [0.82, -0.1], [-0.1, 0.1], [0.3, -0.62], [0.68, 0.92], [0.95, 0.55]];
  const doStraws = (strawSpots) => { for (const [cx, cz] of strawSpots) {
    const n = 10 + Math.floor(rnd() * 12);
    for (let i = 0; i < n; i++) {
      const x = cx + (rnd() - 0.5) * 0.12, z = cz + (rnd() - 0.5) * 0.12;
      if (!inBox(x, z, 0.04)) continue;
      const y0 = ceilingAt(x, z);
      if (y0 === null) continue;
      const L = 0.025 + 0.16 * rnd() * rnd(), r = 0.0032 + 0.002 * rnd();
      const pts = [[x, y0 + 0.03, z], [x, y0 - L * 0.5, z], [x + (rnd() - 0.5) * 0.004, y0 - L, z]];
      tube(rb, pts, [r * 1.6, r, r], 6, (u, p) => ({ c: mix3(cream, moon, 0.4 + 0.4 * u), a: [0.6 + 0.4 * u, 0, vis(p), 1], b: [0.7, 0.2 * u] }));
      if (rnd() < 0.75) {
        const dm = E.icosphere({ radius: r * 1.25, detail: 1 });
        appendMesh(rb, E.transformMesh(dm, E.mat4.trs([pts[2][0], y0 - L - r * 0.9, pts[2][2]], [0, 0, 0], [1, 1.3, 1])), () => ({ c: [0.6, 0.66, 0.7], a: [1, 0, vis(pts[2]), 1], b: [0, 1] }));
      }
    }
  } };
  doStraws(strawSpots);

  // ── curtains (draperies): folded banded sheets hanging along inclined ceiling lines ──
  const curtains = [
    { pts: [[-0.55, -0.74], [-0.1, -0.78], [0.3, -0.76], [0.6, -0.72]], L: 0.32, fold: 0.022 },
    { pts: [[-0.66, 0.05], [-0.48, 0.28], [-0.3, 0.46]], L: 0.26, fold: 0.02 },
    { pts: [[-0.78, 0.72], [-0.76, 0.95]], L: 0.2, fold: 0.016 },
    { pts: [[0.05, 1.02], [0.35, 1.0], [0.6, 1.03]], L: 0.14, fold: 0.014 },
    { pts: [[0.98, 0.2], [1.0, -0.15], [0.97, -0.4]], L: 0.12, fold: 0.012 },
  ];
  const doCurtains = (curtains) => { for (const cu of curtains) {
    const path = E.catmullRom ? E.catmullRom(cu.pts.map(([x, z]) => [x, 0, z]), 60) : null;
    const P0 = path && path.length > 4 ? path : (() => { const a = []; for (let i = 0; i <= 60; i++) { const t = i / 60, s = t * (cu.pts.length - 1), k = Math.min(cu.pts.length - 2, Math.floor(s)), f = s - k; a.push([cu.pts[k][0] + (cu.pts[k + 1][0] - cu.pts[k][0]) * f, 0, cu.pts[k][1] + (cu.pts[k + 1][1] - cu.pts[k][1]) * f]); } return a; })();
    const NA = P0.length, NV = 12, ph = rnd() * 6.28;
    let plen = 0;
    for (let i = 1; i < NA; i++) plen += V.len(V.sub(P0[i], P0[i - 1]));
    const folds = Math.max(3, Math.round(plen / 0.07));
    const front = [], back = [];
    const cols = [];
    for (let i = 0; i < NA; i++) {
      const u = i / (NA - 1);
      const t = V.norm(V.sub(P0[Math.min(NA - 1, i + 1)], P0[Math.max(0, i - 1)]));
      const nrm = V.norm([t[2], 0, -t[0]]);
      const fold = Math.sin(u * folds * 6.2831853 + ph);
      const base = V.add(P0[i], V.scale(nrm, cu.fold * fold));
      const yTop = ceilingAt(base[0], base[2]);
      const env = Math.pow(Math.sin(Math.PI * Math.min(1, Math.max(0, u))), 0.6);
      const Lh = (yTop === null ? 0 : cu.L * env * (0.65 + 0.35 * (0.5 + 0.5 * Math.cos(u * folds * 6.2831853 + ph))) * (0.85 + 0.3 * hash1(i * 0.37 + ph)));
      // plan normal tilted by the fold slope
      const dfold = Math.cos(u * folds * 6.2831853 + ph) * folds * 6.2831853 * cu.fold / Math.max(plen, 0.01);
      const sn = V.norm(V.sub(nrm, V.scale(t, dfold)));
      cols.push({ base, yTop: yTop === null ? 1.9 : yTop, Lh, sn, u });
    }
    for (let i = 0; i < NA; i++) {
      const { base, yTop, Lh, sn } = cols[i];
      const fr = [], bk = [];
      for (let j = 0; j <= NV; j++) {
        const v = j / NV, y = yTop + 0.04 - (Lh + 0.04) * v;
        const th = 0.003 + 0.005 * v * v;
        const fromBottom = Math.max(0, (yTop - Lh) - y + Lh) ;
        const bnd = 0.5 + 0.5 * Math.sin((Lh - (yTop - y)) * 95 + 3 * vn(base[0] * 20, y * 8, base[2] * 20) + ph);
        const dark = sm(0.55, 0.85, bnd) * (0.5 + 0.5 * hash1(Math.floor((Lh - (yTop - y)) * 15) + ph));
        const cc = mix3(mix3(cream, calc, 0.3), rust, dark * 0.85);
        const at = { c: cc, a: [0.4 + 0.5 * v, 0, vis([base[0], y, base[2]]), 0.9], b: [1, 0] };
        void fromBottom;
        fr.push(rb.v(V.add([base[0], y, base[2]], V.scale(sn, th)), sn, at.c, at.a, at.b));
        bk.push(rb.v(V.add([base[0], y, base[2]], V.scale(sn, -th)), V.scale(sn, -1), at.c, at.a, at.b));
      }
      front.push(fr); back.push(bk);
    }
    for (let i = 0; i < NA - 1; i++) for (let j = 0; j < NV; j++) {
      for (const g of [front, back]) { const a = g[i][j], b = g[i + 1][j], c = g[i + 1][j + 1], d = g[i][j + 1]; rb.t(a, b, c); rb.t(a, c, d); }
    }
    // rounded drip edge along the bottom (joins the two faces)
    for (let i = 0; i < NA - 1; i++) {
      const a = front[i][NV], b = front[i + 1][NV], c = back[i + 1][NV], d = back[i][NV];
      // give the edge its own down-facing vertices
      const mk = (q, k) => { const p = [rb.P[q * 3], rb.P[q * 3 + 1], rb.P[q * 3 + 2]]; const nn = V.norm(V.add([0, -1, 0], V.scale(cols[k].sn, 0.0))); return rb.v(p, nn, [rb.C[q * 3], rb.C[q * 3 + 1], rb.C[q * 3 + 2]], [1, 0, rb.A[q * 4 + 2], 0.9], [1, 0]); };
      const a2 = mk(a, i), b2 = mk(b, i + 1), c2 = mk(c, i + 1), d2 = mk(d, i);
      rb.t(a2, b2, c2); rb.t(a2, c2, d2);
    }
  } };
  doCurtains(curtains);

  // ── stalagmites: stacked plates, splash cups, fried-egg feet ──
  const stalagmite = (m) => {
    const y0 = floorAt(m.x, m.z);
    if (y0 === null) return;
    const H = m.h, r0 = m.r, rings = Math.max(6, Math.min(24, Math.round(H / 0.012)));
    const pts = [], radii = [];
    const lean = [(rnd() - 0.5) * 0.15 * H, 0, (rnd() - 0.5) * 0.15 * H];
    const cup = rnd() < 0.35;
    for (let j = 0; j <= rings; j++) {
      const u = j / rings;
      pts.push([m.x + lean[0] * u * u, y0 - 0.03 + (H + 0.03) * u, m.z + lean[2] * u * u]);
      let r = r0 * Math.pow(1 - Math.pow(u, 2.2), 0.55) * (1 + 1.4 * Math.exp(-u / 0.05)) * (1 + 0.09 * Math.sin(u * H * 120 + m.ph) + 0.06 * Math.sin(u * H * 47));
      if (cup && u > 0.9) r = Math.max(r, r0 * 0.45);
      radii.push(Math.max(r, 0.002));
    }
    const top = cup ? [pts[rings][0], y0 + H - r0 * 0.25, pts[rings][2]] : [pts[rings][0], y0 + H + r0 * 0.25, pts[rings][2]];
    tube(rb, pts, radii, r0 > 0.03 ? 14 : 10, (u, p) => {
      const bands = 0.5 + 0.5 * Math.sin(u * H * 70 + m.ph);
      return { c: mix3(mix3(calc, cream, 0.5), mix3(flow, tan, 0.5), 0.35 * bands * (1 - u * 0.5)), a: [0.3 + 0.5 * u, 0.06, vis(p), 0.85], b: [0, 0] };
    }, { tipEnd: top, rough: (i, k, a) => 1 + 0.07 * Math.sin(a * 4 + i * 0.5 + m.ph) });
  };
  for (const m of shape.mites) if (!m.ext) stalagmite(m);
  // a stalactite reaching down to the tall stalagmite (a column about to form)
  { const m = shape.mites.find((q) => q.pair); if (m) { const yc = ceilingAt(m.x, m.z), yf = floorAt(m.x, m.z); if (yc !== null && yf !== null) stalactite(m.x + 0.004, m.z, Math.max(0.1, yc - yf - m.h - 0.03), 0.04); } }

  // ── rimstone dams around the pools ──
  for (const pl of shape.pools) {
    const K = pl.main ? 220 : 130;
    const crest = pl.level + 0.007;
    const prof = [];   // per loop sample: ring of profile vertices
    for (let i = 0; i < K; i++) {
      const a = (i / K) * 6.2831853, rr = shape.lobeR(pl, a), ca = Math.cos(a), sa = Math.sin(a);
      const at = (d) => [pl.x + ca * (rr + d), pl.z + sa * (rr + d)];
      const [ox, oz] = at(0.05);
      const fo = shape.floor(ox, oz);
      const drop = Math.max(0, crest - fo);
      if (drop < 0.002 && !pl.main) { prof.push(null); continue; }
      const [ix, iz] = at(-0.02);
      const fi = Math.min(shape.floor(ix, iz), pl.level - 0.02);
      const wob = 1 + 0.25 * Math.sin(a * 23 + pl.ph) * 0.3;
      const P2 = [
        [-0.02, fi - 0.01], [-0.012, pl.level - 0.012], [-0.006, crest - 0.003], [0.0, crest], [0.006 * wob, crest - 0.003],
        [0.013 * wob, crest - 0.012 - drop * 0.25], [0.02 * wob + drop * 0.15, crest - drop * 0.6], [0.03 + drop * 0.3, fo - 0.012],
      ];
      prof.push(P2.map(([d, y]) => { const [x, z] = at(d); return [x, y, z]; }));
    }
    // emit runs of consecutive non-null samples
    const verts = prof.map((ring, i) => {
      if (!ring) return null;
      const a = (i / K) * 6.2831853, rho = [Math.cos(a), 0, Math.sin(a)];
      return ring.map((p, j) => {
        const q0 = ring[Math.max(0, j - 1)], q1 = ring[Math.min(ring.length - 1, j + 1)];
        const dr = V.dot(V.sub(q1, q0), rho), dy = q1[1] - q0[1];
        const n2 = V.norm([-dy, dr, 0]);
        const nr = V.norm(V.add(V.scale(rho, n2[0]), [0, n2[1], 0]));
        const wetv = j <= 3 ? 1 : 0.85;
        const bands = 0.5 + 0.5 * Math.sin(p[1] * 260 + a * 3);
        const cc = mix3(calc, mix3(cream, flow, 0.4), 0.25 + 0.35 * bands * (j > 4 ? 1 : 0.3));
        return rb.v(p, nr, cc, [wetv, 0.1, vis(p), 1], [0, 0]);
      });
    });
    for (let i = 0; i < K; i++) {
      const A = verts[i], B = verts[(i + 1) % K];
      if (!A || !B) continue;
      for (let j = 0; j < A.length - 1; j++) { rb.t(A[j], B[j], B[j + 1]); rb.t(A[j], B[j + 1], A[j + 1]); }
    }
  }

  // ── cave pearls in the shallow gour ──
  const doPearls = (pools) => { for (const pl of pools) {
    for (let i = 0; i < 14; i++) {
      const a = rnd() * 6.28, d = Math.sqrt(rnd()) * pl.r * 0.45;
      const x = pl.x + Math.cos(a) * d, z = pl.z + Math.sin(a) * d, r = 0.006 + 0.007 * rnd();
      const y = shape.floor(x, z) + r * 0.7;
      const m = E.icosphere({ radius: r, detail: 2 });
      appendMesh(rb, E.transformMesh(m, E.mat4.trs([x, y, z], [0, 0, 0], [1, 0.92, 1])), () => ({ c: mix3(moon, cream, rnd() * 0.5), a: [1, 0, vis([x, y, z]), 1], b: [0.2, 0.45] }));
    }
  } };
  doPearls(shape.pools.filter((p) => p.pearls && !p.ext));

  // ── breakdown blocks (angular limestone fallen from the roof) ──
  const blocks = [[-0.7, 0.88, 0.07], [0.88, 0.22, 0.05], [-0.15, 0.62, 0.035], [0.6, -0.3, 0.045], [-0.78, -0.62, 0.06], [0.95, 0.85, 0.04]];
  const doBlocks = (blocks, i0 = 0) => { blocks.forEach(([x, z, r], ii) => {
    const i = ii + i0;
    if (!inBox(x, z, 0.04)) return;
    const y0 = floorAt(x, z);
    if (y0 === null) return;
    const m = E.icosphere({ radius: r, detail: 1, flat: true, displace: (v) => 0.22 * vn(v[0] * 2 + i * 3, v[1] * 2, v[2] * 2) });
    const M = E.mat4.trs([x, y0 + r * 0.2, z], [0.3 * i, i * 1.1, 0.25], [1.3, 0.6, 1.0]);
    appendMesh(rb, E.transformMesh(m, M), (p, nr) => ({ c: mix3(lime, mud, 0.3 * cl(0.3 - (p[1] - y0) / r)).map((v) => v * (0.85 + 0.2 * vn(p[0] * 40, p[1] * 40, p[2] * 40))), a: [0.2, 0.15, vis(p) * 0.8, 0], b: [0, 0] }));
  }); };
  doBlocks(blocks);

  // ── extended mode (scenes/crystal-cave-extended.js): the same generators continue past the open sides, with their
  //    own random stream, after everything above (so the block's own speleothems stay exactly as they are) ──
  if (X && X.speleo) {
    rng = E.makeNoise(seed + 9501);
    inBox = X.inDomain;
    const L = X.speleo(shape, G);
    doJoints(L.joints || []);
    doDrips(L.drips || [], 40);
    doStraws(L.straws || []);
    doCurtains(L.curtains || []);
    for (const m of shape.mites) if (m.ext) stalagmite(m);
    doPearls(shape.pools.filter((p) => p.pearls && p.ext));
    doBlocks(L.blocks || [], 7);
  }

  return { drips: drips.slice(0, MAX_DRIP), tips };
}

/** Rock mesh: surface nets of the field + vertex paint, then speleothems. */
function buildRock(shape, pal, seed, X = null) {
  const t0 = performance.now();
  const G = buildField(shape, X ? X.dom : null);
  const t1 = performance.now();
  const { P, I } = surfaceNets(G);
  const t2 = performance.now();
  const visAt = X ? X.vis(buildVisibility(G), G) : buildVisibility(G);
  const t3 = performance.now();
  const paint = makePaint(shape, pal, G, visAt);
  const rb = new RB();
  for (let i = 0; i < P.length; i += 3) {
    const p = [P[i], P[i + 1], P[i + 2]];
    const nr = G.grad(p[0], p[1], p[2]);
    const pt = paint(p, nr);
    if (X && X.paintPost) X.paintPost(p, nr, pt);
    rb.v(p, nr, pt.c, pt.a, [0, 0]);
  }
  rb.I = I;
  const rockVerts = rb.count;
  const t4 = performance.now();
  const sp = buildSpeleothems(rb, shape, pal, G, visAt, seed, X);
  const t5 = performance.now();
  rb.orient();
  const t6 = performance.now();
  const ms = (v) => Math.round(v);
  return { rb, G, visAt, drips: sp.drips, tips: sp.tips, rockVerts, timing: { field: ms(t1 - t0), nets: ms(t2 - t1), vis: ms(t3 - t2), paint: ms(t4 - t3), speleothems: ms(t5 - t4), orient: ms(t6 - t5) } };
}

// ───────────────────────────── crystals ─────────────────────────────
// Crystal vertex data (world space): normal = smooth radial normal (drives the striations and the core glow; the shading
// normal is the flat facet normal from derivatives), uv.x = class (0 selenite beam, 1 selenite blade, 2 geode amethyst,
// 3 quartz) + radius (< 1), uv.y = 0 root .. 1 tip, colour = per-crystal tint multiplier (the key colour is a uniform).

/** Faceted prism along a polyline (irregular n-gon section, optional flattening), pointed / chisel / flat termination. */
function prism(mb, pts, radii, o) {
  const { sides = 6, tint, cls = 1, tip = 0, rnd, a0 = 0, a1 = 1, flat = 1, chisel = false, root = true } = o;
  const S = sides, ph = rnd() * 6.283;
  const ang = [], mul = [];
  for (let k = 0; k < S; k++) { ang.push(ph + (k / S) * 6.283 + (rnd() - 0.5) * (2.2 / S)); mul.push(0.84 + 0.28 * rnd()); }
  const n = pts.length;
  const tan = pts.map((p, i) => V.norm(V.sub(pts[Math.min(n - 1, i + 1)], pts[Math.max(0, i - 1)])));
  let [u, w] = basis(tan[0]);
  let len = 0;
  const acc = [0];
  for (let i = 1; i < n; i++) { len += V.len(V.sub(pts[i], pts[i - 1])); acc.push(len); }
  const rings = [];
  for (let i = 0; i < n; i++) {
    if (i > 0) { const t = tan[i]; u = V.norm(V.sub(u, V.scale(t, V.dot(u, t)))); w = V.cross(t, u); }
    const al = a0 + (a1 - a0) * (acc[i] / Math.max(len, 1e-6));
    const ring = [];
    for (let k = 0; k < S; k++) {
      const d = V.add(V.scale(u, Math.cos(ang[k]) * mul[k]), V.scale(w, Math.sin(ang[k]) * mul[k] * flat));
      ring.push(mb.v(V.add(pts[i], V.scale(d, radii[i])), V.norm(d), cls + Math.min(0.95, radii[i]), al, tint));
    }
    rings.push(ring);
  }
  for (let i = 0; i < n - 1; i++) {
    const mid = V.scale(V.add(pts[i], pts[i + 1]), 0.5);
    for (let k = 0; k < S; k++) {
      const k1 = (k + 1) % S, a = rings[i][k], b = rings[i][k1], c = rings[i + 1][k1], d = rings[i + 1][k];
      mb.t(a, b, c, mid); mb.t(a, c, d, mid);
    }
  }
  const last = pts[n - 1], tl = tan[n - 1], rr = radii[n - 1];
  const inner = V.sub(last, V.scale(tl, rr * 0.5 + 0.001));
  if (chisel) {
    // selenite chisel termination: two sloping faces meeting in a ridge across the wide axis
    const e1 = V.add(V.add(last, V.scale(tl, tip)), V.scale(u, rr * 0.55)), e2 = V.add(V.add(last, V.scale(tl, tip * 0.8)), V.scale(u, -rr * 0.55));
    const ia = mb.v(e1, tl, cls + Math.min(0.95, rr * 0.5), a1, tint), ib = mb.v(e2, tl, cls + Math.min(0.95, rr * 0.5), a1, tint);
    for (let k = 0; k < S; k++) {
      const k1 = (k + 1) % S;
      const dk = Math.cos(ang[k]) + Math.cos(ang[k1]);
      mb.t(rings[n - 1][k], rings[n - 1][k1], dk > 0 ? ia : ib, inner);
    }
    // close the ridge gap
    let kA = 0, kB = 0;
    for (let k = 0; k < S; k++) { const k1 = (k + 1) % S; const s0 = Math.cos(ang[k]) + Math.cos(ang[k1]) > 0, s1 = Math.cos(ang[k1]) + Math.cos(ang[(k1 + 1) % S]) > 0; if (s0 && !s1) kA = k1; if (!s0 && s1) kB = k1; }
    mb.t(rings[n - 1][kA], ia, ib, inner); mb.t(rings[n - 1][kB], ib, ia, inner);
  } else if (tip > 0) {
    const apexP = V.add(V.add(last, V.scale(tl, tip)), V.add(V.scale(u, (rnd() - 0.5) * rr * 0.5), V.scale(w, (rnd() - 0.5) * rr * 0.5)));
    const apex = mb.v(apexP, tl, cls + Math.min(0.95, rr * 0.5), a1, tint);
    for (let k = 0; k < S; k++) mb.t(rings[n - 1][k], rings[n - 1][(k + 1) % S], apex, inner);
  } else {
    const cap = mb.v(V.add(last, V.scale(tl, rr * 0.05)), tl, cls + Math.min(0.95, rr), a1, tint);
    for (let k = 0; k < S; k++) mb.t(rings[n - 1][k], rings[n - 1][(k + 1) % S], cap, inner);
  }
  if (root) {
    const t0 = tan[0], rootP = V.sub(pts[0], V.scale(t0, radii[0] * 0.4));
    const rv = mb.v(rootP, V.scale(t0, -1), cls + Math.min(0.95, radii[0]), a0, tint);
    const in0 = V.add(pts[0], V.scale(t0, radii[0] * 0.5 + 0.001));
    for (let k = 0; k < S; k++) mb.t(rings[0][k], rings[0][(k + 1) % S], rv, in0);
  }
  return { length: len };
}

function buildCrystals(shape, G, base, seed, X = null) {
  let rng = E.makeNoise(seed + 101);
  const rnd = () => rng.rand();
  const mb = new MB();
  const tv = () => { const k = 0.88 + 0.22 * rnd(); return [k * (0.97 + 0.06 * rnd()), k, k * (0.97 + 0.06 * rnd())]; };
  const W = (p) => [p[0], p[1] + base, p[2]];
  const segs = [], picks = [];
  // giant selenite beams
  const doBeams = (beams, bi0 = 0) => beams.forEach((bm, bii) => {
    const bi = bi0 + bii;
    const freeA = G.at(...bm.a) > -0.01, freeB = G.at(...bm.b) > -0.01;
    // start / end slightly inside the rock when buried
    const pts = [];
    const NP = 6;
    for (let i = 0; i <= NP; i++) {
      const u = i / NP;
      const p = V.add(bm.a, V.scale(V.sub(bm.b, bm.a), u));
      pts.push(W(V.add(p, [(rnd() - 0.5) * 0.004, (rnd() - 0.5) * 0.004, (rnd() - 0.5) * 0.004])));
    }
    let P = pts;
    if (freeA && !freeB) P = pts.slice().reverse();
    const radii = P.map((_, i) => bm.r * (1.0 - 0.1 * (i / NP)));
    prism(mb, P, radii, { sides: 6, flat: 0.55, tint: tv(), cls: 0, tip: (freeA || freeB) ? bm.r * 1.1 : -1, chisel: freeA || freeB, rnd, a0: 0, a1: 1 });
    // a few broken offshoot blades along the beam
    for (let k = 0; k < 2; k++) {
      const u = 0.25 + 0.5 * rnd(), p = V.add(V.add(bm.a, V.scale(V.sub(bm.b, bm.a), u)), [0, base, 0]);
      const ax = V.norm(V.add(V.norm(V.sub(bm.b, bm.a)), [(rnd() - 0.5) * 1.2, 0.6 + rnd() * 0.4, (rnd() - 0.5) * 1.2]));
      const L = bm.r * (1.5 + 2 * rnd()), r = bm.r * (0.25 + 0.15 * rnd());
      prism(mb, [p, V.add(p, V.scale(ax, L * 0.6)), V.add(p, V.scale(ax, L))], [r, r * 0.95, r * 0.9], { sides: 6, flat: 0.5, tint: tv(), cls: 1, tip: r * 1.2, chisel: true, rnd, a0: 0.3, a1: 0.9 });
    }
    segs.push({ a: W(bm.a), b: W(bm.b), r: bm.r, key: 0 });
    picks.push({ type: 'seg', a: W(bm.a), b: W(bm.b), r: bm.r * 1.4, key: 0, i: bi });
  });
  doBeams(CAVE_BEAMS);
  // surface root + normal for clusters
  const rootOf = (cfg) => {
    let p0, dir;
    if (cfg.at === 'floor') { p0 = [cfg.x, 1.2, cfg.z]; dir = [0, -1, 0]; }
    else if (cfg.at === 'ceil') { p0 = [cfg.x, 1.2, cfg.z]; dir = [0, 1, 0]; }
    else if (cfg.at === 'wallz') { p0 = [cfg.x, cfg.y, 0]; dir = [0, 0, -1]; }   // the −z wall at (x, y) (extended mode)
    else { p0 = [0, cfg.y, cfg.z]; dir = [-1, 0, 0]; }
    for (let t = 0; t < 1.4; t += 0.005) {
      const q = V.add(p0, V.scale(dir, t));
      if (G.at(q[0], q[1], q[2]) < 0) return { p: q, n: G.grad(q[0], q[1], q[2]) };
    }
    return null;
  };
  const doClusters = (clusters) => clusters.forEach((cfg) => {
    const rt = rootOf(cfg);
    if (!rt) return;
    const up = V.norm(V.add(rt.n, cfg.at === 'floor' ? [0, 0.6, 0] : [0, 0, 0]));
    const [t1, t2] = basis(up);
    const cls = cfg.key === 3 ? 3 : 1;
    for (let k = 0; k < cfg.count; k++) {
      const ang = rnd() * 6.283, off = k === 0 ? 0 : (0.3 + 0.7 * rnd()) * cfg.r * 3;
      const dir = V.add(V.scale(t1, Math.cos(ang)), V.scale(t2, Math.sin(ang)));
      const p = V.add(V.add(rt.p, V.scale(dir, off)), V.scale(up, -0.012));
      const axis = V.norm(V.add(V.add(up, V.scale(dir, cfg.spread * (0.3 + 0.8 * rnd()))), [(rnd() - 0.5) * 0.25, 0, (rnd() - 0.5) * 0.25]));
      const len = cfg.lmax + (cfg.lmin - cfg.lmax) * (cfg.count > 1 ? k / (cfg.count - 1) : 0) * (0.7 + 0.5 * rnd());
      const r = cfg.r * (0.6 + 0.5 * rnd()) * (0.6 + 0.5 * len / cfg.lmax);
      const pw = W(p), tipP = V.add(pw, V.scale(axis, len));
      prism(mb, [pw, V.add(pw, V.scale(axis, len * 0.5)), tipP], [r, r * 0.97, r * 0.93], { sides: 6, flat: cls === 1 ? 0.5 : 1, tint: tv(), cls, tip: cls === 1 ? r * 1.2 : r * 2.2, chisel: cls === 1, rnd, a0: 0.2, a1: 0.95 });
      if (k < 2 && len > 0.15) segs.push({ a: pw, b: tipP, r, key: cls === 3 ? 2 : 0 });
    }
    picks.push({ type: 'sphere', c: W(V.add(rt.p, V.scale(up, cfg.lmax * 0.45))), r: cfg.lmax * 0.55, key: cfg.key === 3 ? 2 : 0 });
  });
  doClusters(CAVE_CLUSTERS);
  // geode pockets: amethyst points lining the hollow, pointing at its centre
  const pocketInfo = [];
  shape.pockets.forEach((k, ki) => {
    const N = k.count * 3;
    let placed = 0;
    for (let i = 0; i < N && placed < k.count; i++) {
      const y = 1 - (2 * (i + 0.5)) / N, rr = Math.sqrt(1 - y * y), a = i * 2.39996 + ki;
      const d = [Math.cos(a) * rr, y, Math.sin(a) * rr];
      const q = V.add(k.c, V.scale(d, k.r));
      const out = V.add(q, V.scale(d, 0.02));
      if (G.at(out[0], out[1], out[2]) > -0.004) continue;   // not inside the wall: the open mouth
      if (G.at(q[0] - d[0] * 0.02, q[1] - d[1] * 0.02, q[2] - d[2] * 0.02) < 0) continue;
      placed++;
      const axis = V.norm(V.add(V.scale(d, -1), [(rnd() - 0.5) * 0.7, (rnd() - 0.5) * 0.7, (rnd() - 0.5) * 0.7]));
      const len = k.r * (0.12 + 0.3 * rnd() * rnd()), r = len * (0.28 + 0.12 * rnd());
      const p = W(V.add(q, V.scale(d, 0.006)));
      prism(mb, [p, V.add(p, V.scale(axis, len * 0.55))], [r, r * 0.96], { sides: 6, tint: tv(), cls: 2, tip: r * 1.5, rnd, a0: 0, a1: 0.8 });
    }
    pocketInfo.push({ c: W(k.c), r: k.r, li: k.li, wall: k.wall });
    picks.push({ type: 'sphere', c: W(k.c), r: k.r * 1.1, key: 1 });
  });
  // extended mode: more beams and clusters past the open sides (own random stream, after the block's crystals)
  if (X && X.crystals) {
    rng = E.makeNoise(seed + 9101);
    const L = X.crystals(shape, G);
    doBeams(L.beams || [], 20);
    doClusters(L.clusters || []);
  }
  return { mesh: mb.mesh(), segs: segs.slice(0, MAX_SEG), picks, pockets: pocketInfo };
}

// ───────────────────────────── shaders ─────────────────────────────
const COMMON_WGSL = /* wgsl */`
struct CvU {
  prm: vec4f,     // glow, pulse amp, chime strength, sparkle
  sh0: vec4f,     // shaft: sun patch on the floor (world xyz), beam radius
  sh1: vec4f,     // shaft: unit direction toward the sun, beam intensity
  sh2: vec4f,     // beam y bottom, beam y top, mote strength, drip count
  water: vec4f,   // colour kept after 1 unit of water (linear), absorption scale
  wat2: vec4f,    // caustics, ripple slope, mirror strength, refraction
  misc: vec4f,    // mirror segment count, cube base y, section fill, 0
  cols: array<vec4f, 4>,     // key colours (linear): main, accent, quartz, spare
  rip: array<vec4f, 4>,      // tap: origin xyz, start time
  ripC: array<vec4f, 4>,     // tap tint
  drip: array<vec4f, 8>,     // drip: x, tip y, z, water level (world)
  dripT: array<vec4f, 8>,    // period, phase, fall time, 0
  segA: array<vec4f, ${MAX_SEG}>,   // mirror: base xyz, radius
  segB: array<vec4f, ${MAX_SEG}>,   // mirror: tip xyz, key
};
@group(1) @binding(0) var<uniform> CV: CvU;
const GRAV: f32 = ${GRAV.toFixed(3)};

fn cvH3(p: vec3f) -> f32 {
  let q = vec3u(vec3i(p) + vec3i(8192));
  var h = (q.x * 1664525u) ^ (q.y * 1013904223u) ^ (q.z * 2654435761u);
  h = (h ^ (h >> 16u)) * 2246822519u;
  h = (h ^ (h >> 13u)) * 3266489917u;
  h = h ^ (h >> 16u);
  return f32(h) * (1.0 / 4294967295.0);
}
fn cvH33(p: vec3f) -> vec3f { return vec3f(cvH3(p), cvH3(p + vec3f(17.0, 31.0, 7.0)), cvH3(p + vec3f(41.0, 3.0, 59.0))); }
fn cvH2(p: vec2f) -> vec2f {
  let q = vec2f(dot(p, vec2f(127.1, 311.7)), dot(p, vec2f(269.5, 183.3)));
  return fract(sin(q) * 43758.5453);
}
// value noise 0..1 with its analytic gradient: (value, d/dx, d/dy, d/dz)
fn cvVnd(x: vec3f) -> vec4f {
  let i = floor(x); let f = fract(x);
  let u = f * f * (vec3f(3.0) - 2.0 * f);
  let du = 6.0 * f * (vec3f(1.0) - f);
  let a = cvH3(i); let b = cvH3(i + vec3f(1.0, 0.0, 0.0)); let c = cvH3(i + vec3f(0.0, 1.0, 0.0)); let d = cvH3(i + vec3f(1.0, 1.0, 0.0));
  let e = cvH3(i + vec3f(0.0, 0.0, 1.0)); let g = cvH3(i + vec3f(1.0, 0.0, 1.0)); let h = cvH3(i + vec3f(0.0, 1.0, 1.0)); let k = cvH3(i + vec3f(1.0, 1.0, 1.0));
  let k1 = b - a; let k2 = c - a; let k3 = e - a; let k4 = a - b - c + d; let k5 = a - c - e + h; let k6 = a - b - e + g; let k7 = -a + b + c - d + e - g - h + k;
  let v = a + k1 * u.x + k2 * u.y + k3 * u.z + k4 * u.x * u.y + k5 * u.y * u.z + k6 * u.z * u.x + k7 * u.x * u.y * u.z;
  let gr = du * vec3f(k1 + k4 * u.y + k6 * u.z + k7 * u.y * u.z, k2 + k5 * u.z + k4 * u.x + k7 * u.z * u.x, k3 + k6 * u.x + k5 * u.y + k7 * u.x * u.y);
  return vec4f(v, gr);
}
fn cvRainbow(h: f32) -> vec3f { return clamp(abs(fract(vec3f(h) + vec3f(0.0, 0.6667, 0.3333)) * 6.0 - vec3f(3.0)) - vec3f(1.0), vec3f(0.0), vec3f(1.0)); }
// chime ring: a shell of light spreading from each tap
fn cvChime(wp: vec3f) -> vec3f {
  let t = F.camPos.w;
  var acc = vec3f(0.0);
  for (var i = 0; i < 4; i++) {
    let r = CV.rip[i];
    let age = t - r.w;
    if (age < 0.0 || age > 5.0) { continue; }
    let d = distance(wp, r.xyz);
    let front = age * 0.9;
    let x = (d - front) / 0.07;
    let after = select(0.0, exp(-(front - d) * 5.0) * 0.15, d < front);
    acc += CV.ripC[i].rgb * (exp(-x * x) + after) * exp(-age * 0.7) * smoothstep(0.0, 0.05, age) / (1.0 + d);
  }
  return acc * CV.prm.z;
}
// how far inside the cavern a point is (0 at the open sides / outside .. 1 deep inside): shuts out the sky
fn cvInside(wp: vec3f) -> f32 {
  let open = min(1.15 - wp.x, 1.15 - wp.z);
  return smoothstep(0.02, 0.5, open) * smoothstep(2.34, 2.0, wp.y);
}
// signed distance to the cube (negative inside): the cut sides and the top get a soft fill so the section reads
fn cvBox(wp: vec3f) -> f32 {
  let q = abs(wp.xz) - vec2f(1.15 - 0.24);
  let rr = length(max(q, vec2f(0.0))) + min(max(q.x, q.y), 0.0) - 0.24;
  return max(rr, max(CV.misc.y - wp.y, wp.y - CV.misc.y - 2.29));
}
// drop cycle: (time since the last impact, 0 while hanging .. 1 when it lands)
fn cvDrip(i: i32, t: f32) -> vec2f {
  let T = CV.dripT[i];
  let c = fract((t + T.y) / T.x) * T.x;
  let hang = T.x - T.z;
  return vec2f(c, select(0.0, (c - hang) / T.z, c > hang));
}
`;

// rock (opaque): procedural detail normals, bedding, wetness, translucent curtains, glassy drops, druse sparkle
const ROCK_WGSL = /* wgsl */`
struct RkOut {
  @builtin(position) pos: vec4f,
  @location(0) wp: vec3f,
  @location(1) n: vec3f,
  @location(2) c: vec3f,
  @location(3) a: vec4f,
  @location(4) b: vec2f,
};
@vertex fn vs_rk(@location(0) p: vec3f, @location(1) n: vec3f, @location(2) c: vec3f, @location(3) a: vec4f, @location(4) b: vec2f) -> RkOut {
  var o: RkOut;
  o.wp = p; o.n = n; o.c = c; o.a = a; o.b = b;
  o.pos = F.viewProj * vec4f(p, 1.0);
  return o;
}
@fragment fn fs_rk(v: RkOut) -> @location(0) vec4f {
  let t = F.camPos.w;
  let Ns = normalize(v.n);
  let Vd = normalize(F.camPos.xyz - v.wp);
  let flow = v.a.w; let trans = v.b.x; let glass = v.b.y; let amb = v.a.z;
  // detail normal: lumps, grain, and bedding grooves on dry limestone (calcite flowstone is smoother)
  // rotate the noise domain so the value-noise lattice never lines up with the cube faces
  let RM = mat3x3f(vec3f(0.788, -0.348, 0.507), vec3f(0.462, 0.879, -0.117), vec3f(-0.405, 0.326, 0.854));
  let wr = RM * v.wp;
  let ext0 = smoothstep(-0.05, -0.005, cvBox(v.wp));
  let n1 = cvVnd(wr * 6.0);
  let n2 = cvVnd(wr * 17.0 + vec3f(3.1, 1.7, 5.3));
  let n3 = cvVnd(wr * 46.0 + vec3f(7.7, 2.2, 9.1));
  let rough = (1.0 - flow) * (1.0 - 0.6 * ext0);
  var g = transpose(RM) * (n1.yzw * 6.0 * 0.018 + n2.yzw * 17.0 * (0.004 + 0.005 * rough) + n3.yzw * 46.0 * 0.0022 * rough);
  let sy = v.wp.y * 15.0 + n1.x * 1.3;
  g.y += cos(sy * 6.2831853) * 6.2831853 * 15.0 * 0.0032 * rough;
  // calcite: tiny rimstone ripples (micro-gours) instead of grain
  let mg = cvVnd(vec3f(wr.x * 60.0, v.wp.y * 22.0, wr.z * 60.0));
  g += mg.yzw * vec3f(60.0, 22.0, 60.0) * 0.0009 * flow;
  g *= (1.0 - glass);
  let N = normalize(Ns - (g - Ns * dot(g, Ns)));
  // wetness: vertex wetness, patchy, with seep streaks running down the walls
  let streak = cvVnd(vec3f(wr.x * 13.0, v.wp.y * 2.2, wr.z * 13.0)).x;
  var wet = clamp(v.a.x + 0.3 * (n1.x - 0.5) * (1.0 - ext0) + 0.35 * (1.0 - abs(Ns.y)) * smoothstep(0.55, 0.8, streak) * (1.0 - ext0), 0.0, 1.0);
  wet = max(wet, glass);
  // albedo: mottling, bedding colour, darker and richer when wet
  var alb = v.c * (0.84 + 0.32 * n2.x) * (1.0 + 0.1 * sin(sy * 6.2831853 * 0.5) * rough);
  alb *= mix(1.0, 0.6, wet * (1.0 - glass));
  let sh = shadowAt(v.wp, Ns, v.pos.xy);
  let L = normalize(F.sunDir.xyz);
  let nl = sat(dot(N, L));
  var col = alb / PI * nl * F.sunColor.rgb * sh;
  var s: Surf;
  s.base = alb; s.rough = mix(0.9, 0.5, wet); s.metal = 0.0; s.cc = 0.0; s.ccr = 0.0; s.spec = 0.5;
  col += localLights(v.wp, N, Vd, s);
  col += alb * irradiance(N) * amb * 1.15;
  // section fill: a soft studio light on the cut sides and the ground above, so the cube reads as a rock section
  let ext = ext0;
  col += alb * vec3f(0.16, 0.165, 0.18) * (0.55 + 0.45 * dot(N, normalize(vec3f(0.45, 0.55, 0.7)))) * ext * CV.misc.z;
  // wet glaze: a thin water film over the big lumps, with fine ripples sliding down (glistening)
  if (wet > 0.03) {
  let film = cvVnd(vec3f(wr.x * 70.0, v.wp.y * 26.0 + t * 0.35, wr.z * 70.0));
  let gw = transpose(RM) * (n1.yzw * 6.0 * 0.018) + film.yzw * vec3f(70.0, 26.0, 70.0) * 0.0007;
  let Nw = normalize(Ns - (gw - Ns * dot(gw, Ns)));
  var gz: Surf;
  gz.base = vec3f(0.0); gz.rough = mix(0.12, 0.05, glass); gz.metal = 0.0; gz.cc = 0.0; gz.ccr = 0.0; gz.spec = 1.0 + glass;
  let nvw = max(dot(Nw, Vd), 1e-3);
  let Rw = reflect(-Vd, Nw);
  let Hs = normalize(L + Vd);
  let aw = gz.rough * gz.rough;
  let sunSpec = D_GGX(sat(dot(Nw, Hs)), aw) * V_Smith(nvw, sat(dot(Nw, L)), aw) * (0.04 + 0.96 * pow(1.0 - sat(dot(Vd, Hs)), 5.0)) * F.sunColor.rgb * sat(dot(Nw, L)) * sh;
  let fres = 0.03 + 0.97 * pow(1.0 - nvw, 5.0);
  let envK = mix(1.0, 0.1, cvInside(v.wp)) * amb;
  col += wet * (localLights(v.wp, Nw, Vd, gz) * (1.0 + 2.0 * glass) + min(sunSpec, vec3f(30.0)) + envColor(Rw, 0.08, 0.0) * F.ambient.w * envK * fres * 0.8);
  }
  // light through thin calcite (curtains, straws): back-lit glow in the body colour
  if (trans > 0.01) {
    var tb: Surf;
    tb.base = v.c * 1.5; tb.rough = 1.0; tb.metal = 0.0; tb.cc = 0.0; tb.ccr = 0.0; tb.spec = 0.0;
    col += trans * (localLights(v.wp, -Ns, Vd, tb) * 0.9 + v.c * F.sunColor.rgb * sat(dot(-Ns, L)) * sh * 0.25);
  }
  // druse: tiny crystal facets in the crust twinkle at the lights and the sun
  let druse = v.a.y;
  let q = v.wp * 160.0;
  let cell = floor(q);
  let hh = cvH33(cell);
  let fp = cell + vec3f(0.5) + (hh - vec3f(0.5)) * 0.6;
  let dotm = (1.0 - smoothstep(0.12, 0.34, length(q - fp))) * step(0.42, hh.x);
  if (druse > 0.02 && dotm > 0.0) {
    let nf = normalize(Ns + (cvH33(cell + vec3f(7.1, 3.3, 1.9)) - vec3f(0.5)) * 1.5);
    let R = reflect(-Vd, nf);
    var gl = F.sunColor.rgb * pow(sat(dot(R, L)), 80.0) * sh;
    let nlit = i32(F.lightInfo.x);
    for (var i = 0; i < 8; i++) {
      if (i >= nlit) { break; }
      let Lt = F.lights[i];
      let Lv = Lt.pr.xyz - v.wp;
      let dl = length(Lv);
      gl += Lt.col.rgb * pow(sat(dot(R, Lv / dl)), 70.0) * llWindow(dl, Lt.pr.w) / (0.05 + dl * dl);
    }
    gl += irradiance(nf) * amb * 0.4 * pow(sat(dot(R, vec3f(0.0, 1.0, 0.0))), 8.0);
    col += gl * dotm * druse * (cvRainbow(hh.y * 3.0 + hh.z) * 0.35 + vec3f(0.65)) * 1.6 * CV.prm.w;
  }
  // chime ring rides along the crust and the wet film
  col += cvChime(v.wp) * (0.12 + 0.5 * druse + 0.2 * wet) * (alb * 2.0 + vec3f(0.15));
  return vec4f(fogMix(col, v.wp), 1.0);
}
@vertex fn vs_rk_shadow(@location(0) p: vec3f) -> @builtin(position) vec4f {
  return F.lightViewProj * vec4f(p, 1.0);
}
`;

const CRYSTAL_VS_WGSL = /* wgsl */`
struct CrOut {
  @invariant @builtin(position) pos: vec4f,
  @location(0) wp: vec3f,
  @location(1) ns: vec3f,
  @location(2) uv: vec2f,
  @location(3) col: vec3f,
};
@vertex fn vs_cr(@location(0) p: vec3f, @location(1) n: vec3f, @location(2) uv: vec2f, @location(3) col: vec3f) -> CrOut {
  var o: CrOut;
  o.wp = p; o.ns = n; o.uv = uv; o.col = col;
  o.pos = F.viewProj * vec4f(p, 1.0);
  return o;
}
@fragment fn fs_cr_depth() -> @location(0) vec4f { return vec4f(0.0); }
`;

const CRYSTAL_FS_WGSL = /* wgsl */`
@fragment fn fs_cr(v: CrOut) -> @location(0) vec4f {
  // facet normal from screen derivatives (flat shading, crisp crystal faces)
  var N = normalize(cross(dpdx(v.wp), dpdy(v.wp)));
  let Vd = normalize(F.camPos.xyz - v.wp);
  if (dot(N, Vd) < 0.0) { N = -N; }
  let Ns = normalize(v.ns);
  let nv = max(dot(N, Vd), 1e-3);
  let cls = floor(v.uv.x);
  let rad = fract(v.uv.x);
  let along = v.uv.y;
  var key = CV.cols[0].rgb;
  if (cls > 1.5 && cls < 2.5) { key = CV.cols[1].rgb; } else if (cls > 2.5) { key = CV.cols[2].rgb; }
  var tint = key * v.col;
  if (cls < 1.5) { tint = mix(tint, vec3f(0.92, 0.94, 0.95), 0.4); }   // selenite is nearly colourless
  let fc = v.pos.xy;
  let uv = fc * F.viewport.zw;
  let aspect = F.viewport.x * F.viewport.w;
  let inside = cvInside(v.wp);
  let envK = mix(1.0, 0.14, inside);
  let selenite = select(0.0, 1.0, cls < 1.5);

  // selenite: fibrous striations parallel to the beam (the smooth normal is constant along the axis)
  let sc = dot(v.ns, vec3f(0.57, 0.62, 0.53)) * 60.0 + cvH3(floor(N * 19.0 + vec3f(0.5))) * 9.0;
  let stri = (0.5 + 0.5 * sin(sc)) * (0.6 + 0.4 * sin(sc * 2.7 + 1.3));
  let fineLine = pow(abs(sin(sc * 1.9)), 40.0) * selenite;

  // screen-space refraction of the opaque scene with RGB dispersion; per-facet jitter so each face bends differently
  let fh = cvH3(floor(N * 23.0 + vec3f(0.5)));
  let Nv = (F.view * vec4f(N, 0.0)).xyz;
  let k = (0.02 + 0.45 * min(rad, 0.08)) * (0.8 + 0.5 * fh) * CV.wat2.w;
  var off = vec2f(-Nv.x / aspect, Nv.y) * k;
  off += vec2f(stri - 0.5, 0.0) * 0.006 * selenite;
  let disp = 0.22;
  let tr = vec3f(sampleOpaque(uv + off * (1.0 + disp)).r, sampleOpaque(uv + off).g, sampleOpaque(uv + off * (1.0 - disp)).b);

  // Beer-Lambert absorption from the crystal radius and the view angle
  let thick = (rad * 1.6 + 0.004) / max(nv, 0.35);
  let T = pow(max(tint, vec3f(0.02)), vec3f(thick / 0.18));
  // selenite is slightly milky: part of the light is scattered inside the fibres
  let cloud = cvVnd(vec3f(along * 7.0 + rad * 40.0, cls * 3.1, dot(v.ns, vec3f(1.3, 0.7, 2.1)) * 1.5)).x;
  let milky = selenite * (0.14 + 0.1 * stri + 0.4 * smoothstep(0.45, 0.85, cloud));
  let Ri = refract(-Vd, N, 0.66);
  let inner = envColor(reflect(Ri, -Ns), 0.25, 1.0) * F.ambient.w * tint * 0.22 * envK;
  let sheen = tint * irradiance(N) * (fh * fh) * 0.35 * mix(1.0, 0.35, inside) + vec3f(0.6, 0.65, 0.7) * pow(fh, 8.0) * 0.08;

  let L = normalize(F.sunDir.xyz);
  let sh = shadowAt(v.wp, N, fc);
  let H = normalize(L + Vd);
  let nl = sat(dot(N, L)); let nh = sat(dot(N, H)); let vh = sat(dot(Vd, H));
  let f0 = 0.05;
  let Fr = f0 + (1.0 - f0) * pow(1.0 - nv, 5.0);
  let Fs = f0 + (1.0 - f0) * pow(1.0 - vh, 5.0);
  let R = reflect(-Vd, N);
  let refl = envColor(R, 0.03, 1.0) * F.ambient.w * 1.2 * envK;
  let a = 0.0049;
  let specSun = min(D_GGX(nh, a) * V_Smith(nv, nl, a) * Fs * F.sunColor.rgb * nl * sh, vec3f(30.0));
  // dispersion sparkles: tight rainbow glints on facets that mirror the sun shaft
  let g1 = pow(sat(dot(R, L)), 700.0) * sh;
  let spark = cvRainbow(fh + dot(R, vec3f(1.7, 2.3, 1.1))) * g1 * F.sunColor.rgb * 22.0 * CV.prm.w;

  // light inside the body: the sun shaft (where it reaches) and the cave lights, scattered in the crystal colour
  var ls: Surf;
  ls.base = tint * 0.12; ls.rough = 0.1; ls.metal = 0.0; ls.cc = 0.0; ls.ccr = 0.0; ls.spec = 1.0;
  let local = min(localLights(v.wp, N, Vd, ls), vec3f(6.0));
  var lsc: Surf;
  lsc.base = tint; lsc.rough = 1.0; lsc.metal = 0.0; lsc.cc = 0.0; lsc.ccr = 0.0; lsc.spec = 0.0;
  let scatL = min(localLights(v.wp, Ns, Vd, lsc) * 0.12 + localLights(v.wp, -Ns, Vd, lsc) * 0.16, vec3f(1.5));
  let scatSun = tint * F.sunColor.rgb * (sat(dot(Ns, L)) * 0.15 + pow(sat(dot(-Vd, L)), 3.0) * 0.35) * sh * (0.6 + milky * 2.0);
  let scat = tint * irradiance(N) * 0.05 * (1.0 - inside * 0.7) + scatL * (0.6 + milky) + scatSun;
  // restrained inner glow along the core
  let core = pow(sat(dot(Ns, Vd)), 4.0);
  var gk = 0.5;
  if (cls > 1.5 && cls < 2.5) { gk = 0.9; } else if (cls > 2.5) { gk = 0.35; }
  let pulse = 1.0 + CV.prm.y * sin(F.camPos.w * 0.6 + v.wp.x * 2.1 + v.wp.z * 1.4 + v.wp.y * 1.7);
  let emis = tint * CV.prm.x * gk * (0.012 + core * 0.12) * pulse * mix(0.7, 1.1, along);
  let ring = (tint * 2.4 + vec3f(0.5)) * cvChime(v.wp);

  let through = tr * T * (1.0 - milky);
  // cut edges catch the light: where the facet normal departs most from the smooth radial normal
  let edge = pow(sat((1.0 - dot(N, Ns)) * 7.0), 3.0);
  let edgeC = mix(tint, vec3f(1.0), 0.6) * edge * (irradiance(N) * 0.4 * envK + scatL * 2.0 + vec3f(0.02));
  let lines = mix(tint, vec3f(1.0), 0.5) * fineLine * (scatL * 3.0 + scatSun * 2.0 + irradiance(N) * 0.05);
  let rim = pow(1.0 - nv, 3.0) * 0.25 * (irradiance(N) * envK + vec3f(0.03)) * mix(vec3f(1.0), tint, 0.5);
  var c = (through + scat + inner + sheen) * (1.0 - Fr) + refl * Fr + rim + edgeC + lines + specSun + spark + local + emis + ring;
  return vec4f(fogMix(c, v.wp), 1.0);
}
`;

// standing water: blended over what is already drawn (dst = rock, submerged crystals) by the transmittance in alpha
const POOL_WGSL = /* wgsl */`
fn plNoise(p: vec2f) -> f32 {
  let i = floor(p); let f = fract(p);
  let u = f * f * (vec2f(3.0) - 2.0 * f);
  return mix(mix(cvH2(i).x, cvH2(i + vec2f(1.0, 0.0)).x, u.x), mix(cvH2(i + vec2f(0.0, 1.0)).x, cvH2(i + vec2f(1.0, 1.0)).x, u.x), u.y);
}
fn plRaySeg(o: vec3f, r: vec3f, a: vec3f, b: vec3f) -> vec2f {
  let ab = b - a; let w = o - a;
  let bb = dot(r, ab); let cc = max(dot(ab, ab), 1e-8); let dd = dot(r, w); let ee = dot(ab, w);
  let den = max(cc - bb * bb, 1e-6);
  let u0 = clamp((ee - bb * dd) / den, 0.0, 1.0);
  let s = max(bb * u0 - dd, 0.0);
  let u = clamp((ee + bb * s) / cc, 0.0, 1.0);
  let q = o + r * s - (a + ab * u);
  return vec2f(length(q), s);
}
// ripple ring packet around a point: slope (xz) for age seconds
fn plRing(wp: vec2f, c: vec2f, age: f32, amp: f32) -> vec2f {
  if (age < 0.0 || age > 3.2) { return vec2f(0.0); }
  let dv = wp - c;
  let d = length(dv);
  let front = age * 0.17;
  let x = d - front;
  let w = 0.03 + age * 0.012;
  let env = exp(-x * x / (w * w)) * exp(-age * 1.1) / (1.0 + d * 10.0);
  let crown = exp(-d * d / 0.00015) * exp(-age * 9.0) * 3.0;
  return normalize(dv + vec2f(1e-5)) * (sin(x * 95.0) * env + crown * sin(age * 40.0)) * amp;
}
struct PlOut { @builtin(position) pos: vec4f, @location(0) wp: vec3f };
@vertex fn vs_pl(@location(0) p: vec3f) -> PlOut {
  var o: PlOut; o.wp = p; o.pos = F.viewProj * vec4f(p, 1.0); return o;
}
fn plSSR(P: vec3f, R: vec3f, fc0: vec2f) -> vec4f {
  var s = 0.015;
  var prev = 0.0;
  let vmax = F.viewport.xy - vec2f(1.0);
  let jit = ign(fc0) * 0.5;
  for (var i = 0; i < 40; i++) {
    let q = P + R * (s * (1.0 + jit * 0.15));
    let c = F.viewProj * vec4f(q, 1.0);
    if (c.w <= 0.0) { break; }
    let ndc = c.xy / c.w;
    if (abs(ndc.x) > 1.0 || abs(ndc.y) > 1.0) { break; }
    let suv = vec2f(ndc.x * 0.5 + 0.5, 0.5 - ndc.y * 0.5);
    let sd = linDepth(opaqueDepthAt(clamp(suv * F.viewport.xy, vec2f(0.0), vmax)));
    if (c.w > sd + 0.003 && c.w - sd < 0.3) {
      // refine between the last miss and this hit
      var lo = prev; var hi = s;
      for (var k = 0; k < 5; k++) {
        let m = 0.5 * (lo + hi);
        let cm = F.viewProj * vec4f(P + R * m, 1.0);
        let um = vec2f(cm.x / cm.w * 0.5 + 0.5, 0.5 - cm.y / cm.w * 0.5);
        let dm = linDepth(opaqueDepthAt(clamp(um * F.viewport.xy, vec2f(0.0), vmax)));
        if (cm.w > dm) { hi = m; } else { lo = m; }
      }
      let ch = F.viewProj * vec4f(P + R * hi, 1.0);
      let uh = vec2f(ch.x / ch.w * 0.5 + 0.5, 0.5 - ch.y / ch.w * 0.5);
      let edge = smoothstep(0.0, 0.06, min(min(uh.x, 1.0 - uh.x), min(uh.y, 1.0 - uh.y)));
      return vec4f(sampleOpaque(uh), edge);
    }
    prev = s;
    s += 0.012 + s * 0.1;
  }
  return vec4f(0.0);
}
@fragment fn fs_pl(v: PlOut) -> @location(0) vec4f {
  let t = F.camPos.w;
  let fc = v.pos.xy;
  let uv = fc * F.viewport.zw;
  let lvl = v.wp.y;
  let d0 = opaqueDepthAt(fc);
  let h0 = F.invViewProj * vec4f(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0, d0, 1.0);
  let fp0 = h0.xyz / h0.w;
  let gap = lvl - fp0.y;
  if (gap <= 0.0) { discard; }
  // still water: the faintest capillary sheen, plus rings from falling drops and taps
  let rp = v.wp.xz * 40.0;
  var g = (vec2f(plNoise(rp + vec2f(t * 0.12, t * 0.05)), plNoise(rp * 1.37 + vec2f(4.1 - t * 0.04, 2.3 + t * 0.1))) - vec2f(0.5)) * CV.wat2.y * 0.25;
  let nd = i32(CV.sh2.w);
  for (var i = 0; i < 8; i++) {
    if (i >= nd) { break; }
    let dsrc = CV.drip[i];
    if (abs(dsrc.w - lvl) > 0.003) { continue; }
    let st = cvDrip(i, t);
    g += plRing(v.wp.xz, dsrc.xz, st.x, 0.5);
    g += plRing(v.wp.xz, dsrc.xz, st.x + CV.dripT[i].x, 0.5);   // the ring before still spreading
  }
  for (var i = 0; i < 4; i++) {
    let r = CV.rip[i];
    if (abs(r.y - lvl) > 0.004) { continue; }
    let age = t - r.w;
    g += plRing(v.wp.xz, r.xz, age * 0.8, 1.6) + plRing(v.wp.xz, r.xz, age * 0.8 - 0.35, 1.0);
  }
  let N = normalize(vec3f(-g.x, 1.0, -g.y));
  let Vd = normalize(F.camPos.xyz - v.wp);
  let nv = clamp(dot(N, Vd), 1e-3, 1.0);
  // transmission through the water body over the calcite bed (Beer-Lambert), in-scatter, caustics
  let pathL = min(distance(v.wp, fp0), 1.5);
  let sigma = -log(max(CV.water.rgb, vec3f(0.002))) * CV.water.w;
  let T = exp(-sigma * pathL);
  let Ta = (T.r + T.g + T.b) / 3.0;
  let Nv = (F.view * vec4f(N, 0.0)).xyz;
  let aspect = F.viewport.x * F.viewport.w;
  let ruv = uv + vec2f(-Nv.x / aspect, Nv.y) * 0.04 * sat(gap * 15.0) * CV.wat2.w;
  let bg = sampleOpaque(ruv);
  let bg0 = sampleOpaque(uv);
  // caustics on the bed where the shaft sun reaches it
  let cp = fp0.xz * 30.0 + vec2f(t * 0.1, -t * 0.07);
  let ca = pow(1.0 - abs(plNoise(cp) * 2.0 - 1.0), 6.0) * 0.6 + pow(1.0 - abs(plNoise(cp * 1.7 + vec2f(5.0, 2.0)) * 2.0 - 1.0), 8.0) * 0.4;
  let lit = shadowAt(fp0, vec3f(0.0, 1.0, 0.0), fc) * sat(normalize(F.sunDir.xyz).y);
  let caust = bg * (ca - 0.35) * lit * 0.5 * CV.wat2.x * sat(gap * 20.0);
  let scat = CV.water.rgb * (irradiance(vec3f(0.0, 1.0, 0.0)) * 0.02 * (1.0 - cvInside(v.wp) * 0.7) + F.sunColor.rgb * lit * 0.05);
  // reflection: screen-space mirror of the cave, an analytic mirror of the selenite beams, dark cave fallback
  let f0 = 0.02;
  let fr = f0 + (1.0 - f0) * pow(1.0 - nv, 5.0);
  let R = reflect(-Vd, N);
  var refl = envColor(R, 0.04, 0.0) * F.ambient.w * mix(0.6, 0.04, cvInside(v.wp));
  let ss = plSSR(v.wp + vec3f(0.0, 0.001, 0.0), R, fc);
  refl = mix(refl, ss.rgb, ss.a);
  let cnt = i32(CV.misc.x);
  for (var i = 0; i < ${MAX_SEG}; i++) {
    if (i >= cnt) { break; }
    let A = CV.segA[i];
    let B = CV.segB[i];
    let hit = plRaySeg(v.wp, R, A.xyz, B.xyz);
    if (hit.y <= 0.0) { continue; }
    let rr = max(A.w, 1e-3);
    let cm = 1.0 - smoothstep(rr * 0.5, rr * 1.05, hit.x);
    let kc = CV.cols[i32(B.w)].rgb;
    refl = mix(refl, kc * 0.12 + refl * 0.6, cm * CV.wat2.z * 0.8);
  }
  // glints of the sun shaft and the cave lights on the ripples
  let L = normalize(F.sunDir.xyz);
  let H = normalize(L + Vd);
  let nl = sat(dot(N, L)); let nh = sat(dot(N, H)); let vh = sat(dot(Vd, H));
  let sh = shadowAt(v.wp, N, fc);
  let a = 0.0064;
  let spec = min(D_GGX(nh, a) * V_Smith(nv, nl, a) * (f0 + (1.0 - f0) * pow(1.0 - vh, 5.0)) * F.sunColor.rgb * nl * sh, vec3f(30.0));
  var ls: Surf; ls.base = vec3f(0.0); ls.rough = 0.06; ls.metal = 0.0; ls.cc = 0.0; ls.ccr = 0.0; ls.spec = 0.5;
  let lspec = min(localLights(v.wp, N, Vd, ls), vec3f(20.0)) * 0.6;
  let k = 1.0 - fr;
  var add = (bg * T - bg0 * Ta + caust + scat * (vec3f(1.0) - T)) * k + refl * fr * CV.wat2.z + spec + lspec + cvChime(v.wp) * 0.3;
  var alpha = Ta * k;
  // soften the contact line with the shore
  let edge = smoothstep(0.0, 0.01, gap);
  add *= edge;
  alpha = mix(1.0, alpha, edge);
  return vec4f(max(add, vec3f(-10.0)), alpha);
}
`;

// dusty light shaft (additive): analytic in-scattering of a gaussian beam along the view ray, cut by the scene depth
const BEAM_WGSL = /* wgsl */`
struct BmOut { @builtin(position) pos: vec4f, @location(0) wp: vec3f };
@vertex fn vs_bm(@location(0) p: vec3f) -> BmOut {
  var o: BmOut; o.wp = p; o.pos = F.viewProj * vec4f(p, 1.0); return o;
}
fn bmErf(x: f32) -> f32 {
  let a = 0.147;
  let x2 = x * x;
  return sign(x) * sqrt(1.0 - exp(-x2 * (1.2732395 + a * x2) / (1.0 + a * x2)));
}
@fragment fn fs_bm(v: BmOut) -> @location(0) vec4f {
  let ro = F.camPos.xyz;
  let rd = normalize(v.wp - ro);
  let A = CV.sh0.xyz;
  let Dd = normalize(CV.sh1.xyz);
  let r = CV.sh0.w;
  let fwd = -vec3f(F.view[0][2], F.view[1][2], F.view[2][2]);
  let sceneS = linDepth(opaqueDepthAt(v.pos.xy)) / max(dot(rd, fwd), 1e-3);
  // part of the ray between the floor patch and the top of the shaft
  let w = ro - A;
  let rdD = dot(rd, Dd); let wD = dot(w, Dd);
  var s0 = 0.0; var s1 = sceneS;
  let hTop = (CV.sh2.y - A.y) / Dd.y;
  if (abs(rdD) > 1e-4) {
    let sa = (0.0 - wD) / rdD; let sb = (hTop - wD) / rdD;
    s0 = max(s0, min(sa, sb)); s1 = min(s1, max(sa, sb));
  }
  if (s1 <= s0) { discard; }
  let rdp = rd - Dd * rdD;
  let wp = w - Dd * wD;
  let a = max(dot(rdp, rdp), 1e-5);
  let b = dot(rdp, wp);
  let c = dot(wp, wp);
  let sc = -b / a;
  let dmin2 = max(c - b * b / a, 0.0);
  let kk = sqrt(2.0 * a) / r;
  let I = exp(-2.0 * dmin2 / (r * r)) * (r * 0.8862269 / sqrt(2.0 * a)) * (bmErf(kk * (s1 - sc)) - bmErf(kk * (s0 - sc)));
  // forward scattering toward the sun, slow dust drift in the light
  let ph = 0.35 + 2.2 * pow(sat(dot(rd, Dd)), 6.0);
  let mid = ro + rd * clamp(sc, s0, s1);
  let along = dot(mid - A, Dd);
  let dust = 0.75 + 0.25 * sin(along * 13.0 - F.camPos.w * 0.35 + 1.7 * sin(along * 5.0 + F.camPos.w * 0.2));
  // brighter toward the opening, fading out at the floor
  let hk = smoothstep(-0.02, 0.25, along) * (0.7 + 0.3 * smoothstep(0.4, 1.6, along));
  let col = F.sunColor.rgb * CV.sh1.w * I * ph * dust * hk;
  return vec4f(col, 0.0);
}
`;

// falling drops (premultiplied, a tiny lens) and dust / vapour motes (additive); generated from instance index
const LIFE_WGSL = /* wgsl */`
struct DrOut {
  @builtin(position) pos: vec4f,
  @location(0) q: vec2f,
  @location(1) @interpolate(flat) vis: f32,
};
@vertex fn vs_dr(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> DrOut {
  var cs = array<vec2f, 6>(vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, 1.0));
  let q = cs[vi];
  let i = i32(ii);
  let d = CV.drip[i];
  let T = CV.dripT[i];
  let st = cvDrip(i, F.camPos.w);
  var P = vec3f(d.x, d.y, d.z);
  var rad = 0.0045;
  var stretch = 1.0;
  if (st.y <= 0.0) {
    // swelling at the tip before it lets go
    let grow = st.x / max(T.x - T.z, 1e-3);
    rad = mix(0.002, 0.0052, grow);
    stretch = 1.0 + 0.5 * grow;
    P.y -= rad * stretch;
  } else {
    let tf = st.y * T.z;
    P.y = d.y - 0.5 * GRAV * tf * tf - 0.005;
    stretch = 1.0 + min(GRAV * tf * 1.6, 3.0);
  }
  let toCam = normalize(F.camPos.xyz - P);
  let right = normalize(cross(vec3f(0.0, 1.0, 0.0), toCam));
  let wp = P + right * q.x * rad + vec3f(0.0, 1.0, 0.0) * q.y * rad * stretch;
  var o: DrOut;
  o.pos = F.viewProj * vec4f(wp, 1.0);
  o.q = q;
  o.vis = select(1.0, 0.0, i >= i32(CV.sh2.w));
  return o;
}
@fragment fn fs_dr(v: DrOut) -> @location(0) vec4f {
  let r2 = dot(v.q, v.q);
  if (r2 > 1.0 || v.vis < 0.5) { discard; }
  let uv = v.pos.xy * F.viewport.zw;
  // a water bead: inverted, magnified view of what is behind + a hot specular dot + bright rim
  let lens = sampleOpaque(uv - v.q * 0.012) * 0.9;
  let spec = exp(-dot(v.q - vec2f(-0.35, 0.45), v.q - vec2f(-0.35, 0.45)) * 14.0) * 3.0;
  let rim = smoothstep(0.5, 1.0, r2) * 0.5;
  let c = lens * 0.8 + vec3f(spec + rim * 0.4) * vec3f(0.9, 0.95, 1.0);
  return vec4f(c * 0.85, 0.85);
}

struct MoOut {
  @builtin(position) pos: vec4f,
  @location(0) q: vec2f,
  @location(1) col: vec3f,
};
@vertex fn vs_mo(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> MoOut {
  var cs = array<vec2f, 6>(vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, 1.0));
  let q = cs[vi];
  let fi = f32(ii);
  let h1 = cvH2(vec2f(fi, 1.7));
  let h2 = cvH2(vec2f(fi * 1.3, 9.1));
  let h3 = cvH2(vec2f(fi * 0.7, 4.3));
  let t = F.camPos.w;
  let A = CV.sh0.xyz;
  let Dd = normalize(CV.sh1.xyz);
  var P: vec3f;
  if (ii < ${BEAM_MOTES}u) {
    // dust inside the light shaft: slow tumbling drift
    let along = fract(h1.x + t * (0.006 + 0.01 * h3.x) * select(-1.0, 1.0, h3.y > 0.5)) * (CV.sh2.y - A.y) / Dd.y;
    let ang = h1.y * 6.2831853 + t * (0.05 + 0.1 * h2.x);
    let rr = sqrt(h2.y) * CV.sh0.w * 1.3;
    let e1 = normalize(cross(Dd, vec3f(0.0, 0.0, 1.0)));
    let e2 = cross(Dd, e1);
    P = A + Dd * along + (e1 * cos(ang) + e2 * sin(ang)) * rr;
  } else {
    // vapour motes through the cavern air
    let cyc = fract(t * (0.004 + 0.006 * h2.x) + h2.y);
    P = vec3f(-0.75 + 1.8 * h1.x, CV.sh2.x + 0.06 + cyc * 1.35, -0.75 + 1.8 * h1.y);
    P += vec3f(sin(t * 0.21 + fi), 0.0, cos(t * 0.17 + fi * 1.3)) * 0.03;
  }
  let size = 0.0035 + 0.005 * h3.x;
  let right = vec3f(F.view[0][0], F.view[1][0], F.view[2][0]);
  let upv = vec3f(F.view[0][1], F.view[1][1], F.view[2][1]);
  var o: MoOut;
  o.pos = F.viewProj * vec4f(P + (right * q.x + upv * q.y) * size, 1.0);
  o.q = q;
  // lit by the shaft (forward scattering sparkle) and faintly by the cave lights
  let v = P - A;
  let al = dot(v, Dd);
  let dperp = length(v - Dd * al);
  let inBeam = exp(-2.0 * dperp * dperp / (CV.sh0.w * CV.sh0.w)) * smoothstep(-0.02, 0.1, al);
  let toCam = normalize(F.camPos.xyz - P);
  let fwdS = 0.4 + 2.5 * pow(sat(dot(-toCam, -Dd)), 4.0);
  var c = F.sunColor.rgb * inBeam * fwdS * 0.9;
  let nlit = i32(F.lightInfo.x);
  for (var i = 0; i < 8; i++) {
    if (i >= nlit) { break; }
    let Lt = F.lights[i];
    let dl = distance(Lt.pr.xyz, P);
    c += Lt.col.rgb * llWindow(dl, Lt.pr.w) / (0.06 + dl * dl) * 0.05;
  }
  let tw = 0.55 + 0.45 * sin(t * (1.1 + 2.0 * h1.y) + fi * 2.3);
  o.col = (c * tw + cvChime(P) * 0.8) * CV.sh2.z;
  return o;
}
@fragment fn fs_mo(v: MoOut) -> @location(0) vec4f {
  let r2 = dot(v.q, v.q);
  if (r2 > 1.0) { discard; }
  let k = exp(-r2 * 4.0) * 0.9 + exp(-r2 * 25.0) * 1.6;
  return vec4f(v.col * k, 0.0);
}
`;

// ───────────────────────────── palette ─────────────────────────────
export function derivePalette(p = {}) {
  const out = { ...CAVE_PALETTE, ...p };
  if (p.water && !p.shallow) out.shallow = mixHex(p.water, '#FFFFFF', 0.12);
  return out;
}

// ───────────────────────────── createCrystalCave ─────────────────────────────
/**
 * Build the crystal cave diorama into `scene`.
 * opts: palette (partial CAVE_PALETTE; crystal / accent recolour the crystals, their lights and reflections),
 *       seed (11), floor (true), environment (true), autoUpdate (true), glow (inner glow, 1), light (crystal light
 *       multiplier, 1), haze (0.2), pulse (0.06), caustics (1), ripple (1), mirror (1), absorption (1.6),
 *       refraction (1), beam (shaft in-scatter, 1), sparkle (1), chime (1), motes (1), depthPrepass (true), sound (false)
 * Returns { update(t, dt), setCrystalColor(main, accent?), onTap(event, viewport) -> bool, chime(point, tint?),
 *           dispose(), items, lights, ready: Promise<boolean>, dims, shape, stats }.
 */
export function createCrystalCave(engine, scene, opts = {}) {
  const pal = derivePalette(opts.palette || {});
  const D = CAVE_DIMS, base = D.base;
  const seed = opts.seed ?? 11;
  // opts.extended: hooks from scenes/crystal-cave-extended.js (the same cave continuing past the open sides). Off by
  // default; the block is then built exactly as before.
  const X = opts.extended || null;
  const shape = makeShape(seed);
  if (X && X.extendShape) X.extendShape(shape);
  const rock = buildRock(shape, pal, seed, X);
  const cr = buildCrystals(shape, rock.G, base, seed, X);
  const items = [];
  const add = (m, mat, tr) => { const it = scene.add(m, mat, tr); items.push(it); return it; };

  if (opts.environment !== false) scene.setEnvironment(X && X.env ? { ...CAVE_ENV, ...X.env } : CAVE_ENV);
  if (opts.floor !== false && !X) add(E.plane({ width: 240, depth: 240 }), { color: '#05070A', roughness: 0.95, specular: 0, castShadow: false, receiveShadow: false });
  // the rock is drawn by our own pipeline, so fit the key-light shadow map to the cube ourselves
  const prevFit = scene.shadow.fit;
  scene.shadow.fit = X && X.shadowFit ? X.shadowFit : { center: [0, base + 1.15, 0], radius: 2.05 };

  const colors = { crystal: pal.crystal, accent: pal.accent };
  const glow = opts.glow ?? 1, lightK = opts.light ?? 1, hazeK = opts.haze ?? 0.2;
  const sun = shape.sun;
  const patch = [shape.shA[0], shape.shA[1] + base, shape.shA[2]];
  const ceilY = shape.ceil(CAVE_SHAFT.x + sun[0] / sun[1] * 1.5, CAVE_SHAFT.z + sun[2] / sun[1] * 1.5) + base;

  // ── lights (shadow-less, up to 8): chime flash, skylight scatter along the shaft, warm bounce from the sun patch,
  //    soft selenite glows, geode glows ──
  const lights = [];
  const room = () => scene.lights.length < 8;
  const flash = room() ? scene.addLight({ type: 'point', position: [0, base + 1, 0], color: '#E8F4FF', intensity: 0, radius: 1.4, size: 0.05 }) : null;
  if (flash) lights.push(flash);
  const shaftTopIn = V.add(patch, V.scale(sun, (ceilY - patch[1] - 0.05) / sun[1]));
  if (room()) lights.push(scene.addLight({ type: 'line', position: V.add(patch, V.scale(sun, 0.25)), end: shaftTopIn, color: pal.sun, intensity: 0.32 * lightK, radius: 0.9, size: 0.06, haze: hazeK * 0.6, hazeRadius: 0.12 }));
  if (room()) lights.push(scene.addLight({ type: 'point', position: [patch[0] + 0.05, patch[1] + 0.16, patch[2] + 0.05], color: pal.sun, intensity: 0.5 * lightK, radius: 1.35, size: 0.22 }));
  const glowLights = [];   // { l, base, key }
  CAVE_BEAMS.forEach((bm) => {
    if (!bm.li || !room()) return;
    const freeB = rock.G.at(...bm.b) > -0.01;
    const p = V.add(V.add(bm.a, V.scale(V.sub(bm.b, bm.a), freeB ? 0.72 : 0.4)), [0, base - bm.r * 2.6, 0]);
    const l = scene.addLight({ type: 'point', position: p, color: colors.crystal, intensity: bm.li * lightK, radius: 0.85, size: 0.12, haze: hazeK, hazeRadius: 0.14 });
    lights.push(l); glowLights.push({ l, base: bm.li * lightK, key: 'crystal', p });
  });
  if (room()) {
    const cl0 = CAVE_CLUSTERS[1], y0 = rock.G.floorAt(cl0.x, cl0.z) + base + 0.22;
    const p = [cl0.x + 0.05, y0, cl0.z + 0.05];
    const l = scene.addLight({ type: 'point', position: p, color: colors.crystal, intensity: 0.16 * lightK, radius: 1.0, size: 0.12, haze: hazeK * 0.5, hazeRadius: 0.1 });
    lights.push(l); glowLights.push({ l, base: 0.16 * lightK, key: 'crystal', p });
  }
  cr.pockets.forEach((k) => {
    if (!k.li || !room()) return;
    const out = k.wall === 'x' ? [1, 0, 0] : k.wall === 'z' ? [0, 0, 1] : [0, -1, 0];
    const p = V.add(k.c, V.scale(out, k.r * 1.3));
    const l = scene.addLight({ type: 'point', position: p, color: mixHex(colors.accent, '#FFFFFF', 0.45), intensity: k.li * lightK, radius: 0.6, size: 0.08, haze: hazeK * 0.5, hazeRadius: 0.1 });
    lights.push(l); glowLights.push({ l, base: k.li * lightK, key: 'accent', p });
  });

  // ── GPU resources ──
  const dev = engine.device;
  const buffers = [];
  const gpuBuf = (data, usage) => {
    const b = dev.createBuffer({ size: Math.ceil(data.byteLength / 4) * 4, usage: usage | GPUBufferUsage.COPY_DST });
    dev.queue.writeBuffer(b, 0, data);
    buffers.push(b);
    return b;
  };
  const meshBufs = (vdata, idx) => ({ vb: gpuBuf(vdata, GPUBufferUsage.VERTEX), ib: gpuBuf(idx instanceof Uint32Array ? idx : new Uint32Array(idx), GPUBufferUsage.INDEX), count: idx.length });
  const engVerts = (m) => {   // engine layout, stride 11 floats
    const n = m.positions.length / 3, d = new Float32Array(n * 11);
    for (let i = 0; i < n; i++) {
      const o = i * 11;
      d[o] = m.positions[i * 3]; d[o + 1] = m.positions[i * 3 + 1]; d[o + 2] = m.positions[i * 3 + 2];
      d[o + 3] = m.normals[i * 3]; d[o + 4] = m.normals[i * 3 + 1]; d[o + 5] = m.normals[i * 3 + 2];
      d[o + 6] = m.uvs[i * 2]; d[o + 7] = m.uvs[i * 2 + 1];
      d[o + 8] = m.colors[i * 3]; d[o + 9] = m.colors[i * 3 + 1]; d[o + 10] = m.colors[i * 3 + 2];
    }
    return d;
  };
  const rockData = rock.rb.pack(base);
  const GB = {
    rock: meshBufs(rockData, rock.rb.I),
    crystal: meshBufs(engVerts(cr.mesh), cr.mesh.indices),
  };
  // pools: a lobed disc per pool, just inside the rim crest (world space, positions only)
  {
    const P = [], I = [];
    for (const pl of shape.pools) {
      const RN = 12, AN = 96, b0 = P.length / 3, y = base + pl.level;
      P.push(pl.x, y, pl.z);
      for (let j = 1; j <= RN; j++) for (let i = 0; i < AN; i++) {
        const a = (i / AN) * 6.2831853, rr = shape.lobeR(pl, a) * (j / RN) - (j === RN ? 0.002 : 0);
        P.push(pl.x + Math.cos(a) * rr, y, pl.z + Math.sin(a) * rr);
      }
      const at = (j, i) => (j === 0 ? b0 : b0 + 1 + (j - 1) * AN + (i % AN));
      for (let i = 0; i < AN; i++) I.push(b0, at(1, i + 1), at(1, i));
      for (let j = 1; j < RN; j++) for (let i = 0; i < AN; i++) { I.push(at(j, i), at(j, i + 1), at(j + 1, i + 1), at(j, i), at(j + 1, i + 1), at(j + 1, i)); }
    }
    GB.pool = meshBufs(new Float32Array(P), I);
  }
  // beam: an open cylinder around the shaft axis from the floor patch up through the ceiling opening
  const beamR = CAVE_SHAFT.r, beamTop = base + 2.3;
  {
    const P = [], I = [], SEG = 28, Hn = (beamTop - patch[1]) / sun[1], [e1, e2] = basis(sun);
    for (let j = 0; j <= 1; j++) for (let k = 0; k < SEG; k++) {
      const a = (k / SEG) * 6.2831853, p = V.add(V.add(patch, V.scale(sun, j * Hn - 0.05 * (1 - j))), V.add(V.scale(e1, Math.cos(a) * beamR * 2.4), V.scale(e2, Math.sin(a) * beamR * 2.4)));
      P.push(...p);
    }
    for (let k = 0; k < SEG; k++) { const k1 = (k + 1) % SEG; I.push(k, k1, SEG + k1, k, SEG + k1, SEG + k); }
    // orient outward
    for (let t = 0; t < I.length; t += 3) {
      const pa = P.slice(I[t] * 3, I[t] * 3 + 3), pb = P.slice(I[t + 1] * 3, I[t + 1] * 3 + 3), pc = P.slice(I[t + 2] * 3, I[t + 2] * 3 + 3);
      const g = V.cross(V.sub(pb, pa), V.sub(pc, pa)), cen = V.scale(V.add(V.add(pa, pb), pc), 1 / 3);
      const ax = V.add(patch, V.scale(sun, V.dot(V.sub(cen, patch), sun)));
      if (V.dot(g, V.sub(cen, ax)) < 0) { const tmp = I[t + 1]; I[t + 1] = I[t + 2]; I[t + 2] = tmp; }
    }
    GB.beam = meshBufs(new Float32Array(P), I);
  }

  // ── uniform ──
  const UF = 28 + 16 * 3 + 8 * 2 * 4 + MAX_SEG * 8;
  const U = new Float32Array(UF);
  const OFF = { cols: 28, rip: 44, ripC: 60, drip: 76, dripT: 108, segA: 140, segB: 140 + MAX_SEG * 4 };
  const ubuf = dev.createBuffer({ label: 'crystal-cave', size: U.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  buffers.push(ubuf);
  const deep = E.color(pal.water);
  const drips = rock.drips;
  const chimes = [[0, -10, 0, -100], [0, -10, 0, -100], [0, -10, 0, -100], [0, -10, 0, -100]];
  const chimeTint = [[1, 1, 1], [1, 1, 1], [1, 1, 1], [1, 1, 1]];
  let chimeSlot = 0;
  const keyCols = () => [E.color(colors.crystal), E.color(colors.accent), mix3(E.color(colors.crystal), [1, 1, 1], 0.55), [1, 1, 1]];
  const fillStatic = () => {
    U.set([glow, opts.pulse ?? 0.06, opts.chime ?? 1, opts.sparkle ?? 1], 0);
    U.set([patch[0], patch[1], patch[2], beamR], 4);
    U.set([sun[0], sun[1], sun[2], 2.2 * (opts.beam ?? 1)], 8);
    U.set([patch[1], beamTop, opts.motes ?? 1, drips.length], 12);
    U.set([deep[0], deep[1], deep[2], opts.absorption ?? 1.6], 16);
    U.set([opts.caustics ?? 1, opts.ripple ?? 1, opts.mirror ?? 1, opts.refraction ?? 1], 20);
    U.set([cr.segs.length, base, opts.sectionFill ?? 1, 0], 24);
    keyCols().forEach((c, i) => U.set([c[0], c[1], c[2], 0], OFF.cols + i * 4));
    drips.forEach((d, i) => {
      U.set([d.x, base + d.tip, d.z, base + d.level], OFF.drip + i * 4);
      U.set([d.period, d.phase, d.fall, 0], OFF.dripT + i * 4);
    });
    cr.segs.forEach((s, i) => {
      U.set([s.a[0], s.a[1], s.a[2], s.r * 1.1], OFF.segA + i * 4);
      U.set([s.b[0], s.b[1], s.b[2], s.key], OFF.segB + i * 4);
    });
  };
  const fillDynamic = () => { chimes.forEach((c, i) => { U.set(c, OFF.rip + i * 4); U.set([...chimeTint[i], 0], OFF.ripC + i * 4); }); };
  fillStatic(); fillDynamic();
  dev.queue.writeBuffer(ubuf, 0, U);

  const S = GPUShaderStage;
  const layout1 = dev.createBindGroupLayout({ label: 'crystal-cave', entries: [{ binding: 0, visibility: S.VERTEX | S.FRAGMENT, buffer: { type: 'uniform' } }] });
  const bg1 = dev.createBindGroup({ layout: layout1, entries: [{ binding: 0, resource: { buffer: ubuf } }] });

  let pipes = null, disposed = false;
  const report = (m) => { E.gpuErrors.push('crystal-cave: ' + m); console.error('[crystal-cave] ' + m); };
  const compile = async (label, code) => {
    const mod = dev.createShaderModule({ label, code });
    const info = await mod.getCompilationInfo();
    let bad = false;
    for (const m of info.messages) { const s = `${label} wgsl ${m.type} L${m.lineNum}:${m.linePos} ${m.message}`; if (m.type === 'error') { bad = true; report(s); } else console.warn('[crystal-cave] ' + s); }
    return bad ? null : mod;
  };
  const ROCK_LAYOUT = [{ arrayStride: 60, attributes: [
    { shaderLocation: 0, offset: 0, format: 'float32x3' }, { shaderLocation: 1, offset: 12, format: 'float32x3' },
    { shaderLocation: 2, offset: 24, format: 'float32x3' }, { shaderLocation: 3, offset: 36, format: 'float32x4' },
    { shaderLocation: 4, offset: 52, format: 'float32x2' }] }];
  const ROCK_POS = [{ arrayStride: 60, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }] }];
  const POS = [{ arrayStride: 12, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }] }];
  const CMN = X && X.wgsl ? X.wgsl(COMMON_WGSL) : COMMON_WGSL;
  const ready = (async () => {
    const [mOp, mTr, mSh] = await Promise.all([
      compile('crystal-cave-opaque', E.WGSL.frame + CMN + ROCK_WGSL + CRYSTAL_VS_WGSL),
      compile('crystal-cave-trans', E.WGSL.frame + E.WGSL.trans + CMN + CRYSTAL_VS_WGSL + CRYSTAL_FS_WGSL + POOL_WGSL + BEAM_WGSL + LIFE_WGSL),
      compile('crystal-cave-shadow', E.WGSL.frameStruct + /* wgsl */`
@vertex fn vs_sh(@location(0) p: vec3f) -> @builtin(position) vec4f { return F.lightViewProj * vec4f(p, 1.0); }`),
    ]);
    if (!mOp || !mTr || !mSh) return false;
    const color = engine.formats.color, ms = { count: engine.formats.sampleCount }, depth = engine.formats.depth;
    const oL = dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.frame, layout1] });
    const tL = dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.frame, layout1, engine.layouts.trans] });
    const shL = dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.shadowFrame] });
    const add1 = { color: { srcFactor: 'one', dstFactor: 'one', operation: 'add' }, alpha: { srcFactor: 'zero', dstFactor: 'one', operation: 'add' } };
    const premul = { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' }, alpha: { srcFactor: 'zero', dstFactor: 'one', operation: 'add' } };
    const waterB = { color: { srcFactor: 'one', dstFactor: 'src-alpha', operation: 'add' }, alpha: { srcFactor: 'zero', dstFactor: 'one', operation: 'add' } };
    const tDepth = { format: depth, depthWriteEnabled: false, depthCompare: 'less' };
    dev.pushErrorScope('validation');
    let out = null;
    try {
      const mk = (label, d) => dev.createRenderPipelineAsync({ label, ...d });
      const [rockP, rockSh, crDepth, crystal, pool, beam, drop, mote] = await Promise.all([
        mk('cave-rock', { layout: oL, vertex: { module: mOp, entryPoint: 'vs_rk', buffers: ROCK_LAYOUT }, multisample: ms,
          fragment: { module: mOp, entryPoint: 'fs_rk', targets: [{ format: color }] },
          primitive: { cullMode: 'back' }, depthStencil: { format: depth, depthWriteEnabled: true, depthCompare: 'less' } }),
        mk('cave-rock-shadow', { layout: shL, vertex: { module: mSh, entryPoint: 'vs_sh', buffers: ROCK_POS },
          primitive: { cullMode: 'none' }, depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'less', depthBias: 2, depthBiasSlopeScale: 2.0 } }),
        mk('cave-crystal-depth', { layout: oL, vertex: { module: mOp, entryPoint: 'vs_cr', buffers: [E.VERTEX_LAYOUT] }, multisample: ms,
          fragment: { module: mOp, entryPoint: 'fs_cr_depth', targets: [{ format: color, writeMask: 0 }] },
          primitive: { cullMode: 'back' }, depthStencil: { format: depth, depthWriteEnabled: true, depthCompare: 'less' } }),
        mk('cave-crystal', { layout: tL, vertex: { module: mTr, entryPoint: 'vs_cr', buffers: [E.VERTEX_LAYOUT] }, multisample: ms,
          fragment: { module: mTr, entryPoint: 'fs_cr', targets: [{ format: color }] },
          primitive: { cullMode: 'back' }, depthStencil: { format: depth, depthWriteEnabled: false, depthCompare: 'less-equal' } }),
        mk('cave-pool', { layout: tL, vertex: { module: mTr, entryPoint: 'vs_pl', buffers: POS }, multisample: ms,
          fragment: { module: mTr, entryPoint: 'fs_pl', targets: [{ format: color, blend: waterB }] },
          primitive: { cullMode: 'back' }, depthStencil: tDepth }),
        mk('cave-beam', { layout: tL, vertex: { module: mTr, entryPoint: 'vs_bm', buffers: POS }, multisample: ms,
          fragment: { module: mTr, entryPoint: 'fs_bm', targets: [{ format: color, blend: add1 }] },
          primitive: { cullMode: 'back' }, depthStencil: tDepth }),
        mk('cave-drop', { layout: tL, vertex: { module: mTr, entryPoint: 'vs_dr', buffers: [] }, multisample: ms,
          fragment: { module: mTr, entryPoint: 'fs_dr', targets: [{ format: color, blend: premul }] },
          primitive: { cullMode: 'none' }, depthStencil: tDepth }),
        mk('cave-mote', { layout: tL, vertex: { module: mTr, entryPoint: 'vs_mo', buffers: [] }, multisample: ms,
          fragment: { module: mTr, entryPoint: 'fs_mo', targets: [{ format: color, blend: add1 }] },
          primitive: { cullMode: 'none' }, depthStencil: tDepth }),
      ]);
      out = { rock: rockP, rockSh, crDepth, crystal, pool, beam, drop, mote };
    } catch (e) { report('pipeline ' + (e.message || e)); }
    const err = await dev.popErrorScope();
    if (err) { report('pipeline ' + err.message); return false; }
    if (!out || disposed) return false;
    pipes = out; scene.changed();
    return true;
  })();

  const draw = (p, g) => { p.setVertexBuffer(0, g.vb); p.setIndexBuffer(g.ib, 'uint32'); p.drawIndexed(g.count); };
  const prevOpaque = scene.onOpaque, prevShadow = scene.onShadow, prevTrans = scene.onTransparent;
  const onOpaque = (ctx) => {
    if (prevOpaque) prevOpaque(ctx);
    if (!pipes || disposed) return;
    const p = ctx.pass;
    p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, bg1);
    p.setPipeline(pipes.rock); draw(p, GB.rock);
    if (opts.depthPrepass !== false) { p.setPipeline(pipes.crDepth); draw(p, GB.crystal); }   // crystal front faces into depth (no colour)
  };
  const onShadow = (ctx) => {
    if (prevShadow) prevShadow(ctx);
    if (!pipes || disposed) return;
    const p = ctx.pass;
    p.setPipeline(pipes.rockSh); p.setBindGroup(0, ctx.bindGroups.shadowFrame);
    draw(p, GB.rock);
  };
  const onTransparent = (ctx) => {
    if (prevTrans) prevTrans(ctx);
    if (!pipes || disposed) return;
    const p = ctx.pass;
    p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, bg1); p.setBindGroup(2, ctx.bindGroups.trans);
    p.setPipeline(pipes.crystal); draw(p, GB.crystal);
    p.setPipeline(pipes.pool); draw(p, GB.pool);
    p.setPipeline(pipes.beam); draw(p, GB.beam);
    if (drips.length) { p.setPipeline(pipes.drop); p.draw(6, drips.length); }
    p.setPipeline(pipes.mote); p.draw(6, MOTES);
  };
  scene.onOpaque = onOpaque; scene.onShadow = onShadow; scene.onTransparent = onTransparent;

  // ── sound: a soft glassy chime (WebAudio, only when opts.sound) ──
  let actx = null;
  const tone = (freq, when, gain) => {
    if (!opts.sound) return;
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      const t0 = actx.currentTime + when;
      for (const [r, g, dec] of [[1, 1, 3.2], [2.76, 0.35, 1.6], [5.4, 0.15, 0.8]]) {
        const o = actx.createOscillator(), a = actx.createGain();
        o.type = 'sine'; o.frequency.value = freq * r;
        a.gain.setValueAtTime(0, t0); a.gain.linearRampToValueAtTime(gain * g, t0 + 0.006); a.gain.exponentialRampToValueAtTime(1e-4, t0 + dec);
        o.connect(a).connect(actx.destination); o.start(t0); o.stop(t0 + dec + 0.05);
      }
    } catch { /* audio unavailable */ }
  };
  const PENTA = [392, 440, 523.25, 587.33, 659.25, 783.99, 880, 1046.5];

  /** Send a chime ring of light from a world point (a point on a pool surface also ripples it). */
  const chime = (pt, tintHex = null) => {
    const t = engine.time;
    chimes[chimeSlot] = [pt[0], pt[1], pt[2], t];
    const tc = tintHex ? E.color(tintHex) : mix3(E.color(colors.crystal), [1, 1, 1], 0.3);
    chimeTint[chimeSlot] = mix3(tc, [1, 1, 1], 0.3);
    chimeSlot = (chimeSlot + 1) % 4;
    if (flash) { flash.position = [pt[0], pt[1] + 0.06, pt[2]]; flash.color = E.color(tintHex || colors.crystal); }
    const k = Math.floor(cl((pt[0] + 1.15) / 2.3) * 4.99);
    tone(PENTA[k + 1], 0, 0.05);
    glowLights.forEach((g, i) => { const d = V.len(V.sub(g.p, pt)); if (d < 2.2) tone(PENTA[(i * 3 + k) % PENTA.length], d / 0.9, 0.022 / (1 + d)); });
    fillDynamic(); dev.queue.writeBuffer(ubuf, 0, U);
    scene.changed();
  };

  // ── per-frame: breathing glows, the chime answer and flash ──
  const pulseAmp = opts.pulse ?? 0.06;
  let lastT = null;
  const update = (t) => {
    if (disposed || t === lastT) return;
    lastT = t;
    glowLights.forEach((g, i) => {
      let boost = 0;
      for (const ch of chimes) {
        const age = t - ch[3]; if (age < 0 || age > 5) continue;
        const x = (V.len(V.sub(g.p, ch)) - age * 0.9) / 0.25;
        boost += Math.exp(-x * x) * Math.exp(-age * 0.6) * 2.0;
      }
      g.l.intensity = g.base * (1 + pulseAmp * Math.sin(t * 0.6 + i * 1.9) + boost);
    });
    if (flash) {
      const last = chimes[(chimeSlot + 3) % 4], age = t - last[3];
      flash.intensity = age >= 0 && age < 3 ? 1.6 * Math.exp(-age * 2.4) * (opts.chime ?? 1) : 0;
    }
    fillDynamic();
    dev.queue.writeBuffer(ubuf, 0, U);
  };
  const prevUpdate = scene.update;
  if (opts.autoUpdate !== false) scene.update = (t, dt) => { if (prevUpdate) prevUpdate(t, dt); update(t, dt); };

  function setCrystalColor(main, accent) {
    if (main) colors.crystal = main;
    if (accent) colors.accent = accent;
    keyCols().forEach((c, i) => U.set([c[0], c[1], c[2], 0], OFF.cols + i * 4));
    glowLights.forEach((g) => g.l.set({ color: g.key === 'accent' ? mixHex(colors.accent, '#FFFFFF', 0.45) : colors[g.key] }));
    dev.queue.writeBuffer(ubuf, 0, U);
    scene.changed();
  }

  // ── picking: crystals (beam capsules, cluster / pocket spheres), pool surfaces, then the rock field ──
  const rayOf = (e, vp) => {
    let r;
    const cr0 = engine.canvas.getBoundingClientRect();
    if (vp.element) r = vp.element.getBoundingClientRect();
    else { const q = typeof vp.rect === 'function' ? vp.rect() : vp.rect || { x: 0, y: 0, w: cr0.width, h: cr0.height }; r = { left: cr0.left + q.x, top: cr0.top + q.y, width: q.w, height: q.h }; }
    if (!r.width || !r.height) return null;
    const x = ((e.clientX - r.left) / r.width) * 2 - 1, y = 1 - ((e.clientY - r.top) / r.height) * 2;
    const aspect = vp.px && vp.px.h ? vp.px.w / vp.px.h : r.width / r.height;
    const m = vp.camera.matrices(aspect).invViewProj;
    const a = E.mat4.transformPoint(m, [x, y, 0]), b = E.mat4.transformPoint(m, [x, y, 1]);
    return { o: a, d: V.norm(V.sub(b, a)) };
  };
  const pick = (o, d) => {
    // rock: march the field from where the ray enters the cube
    let rockS = Infinity;
    {
      const [lo, hi] = X && X.pickBox ? X.pickBox : [[-HW, base, -HW], [HW, base + 2.3, HW]];
      let t0 = 0, t1 = 60;
      for (let k = 0; k < 3; k++) {
        if (Math.abs(d[k]) < 1e-9) { if (o[k] < lo[k] || o[k] > hi[k]) t1 = -1; continue; }
        const a = (lo[k] - o[k]) / d[k], b = (hi[k] - o[k]) / d[k];
        t0 = Math.max(t0, Math.min(a, b)); t1 = Math.min(t1, Math.max(a, b));
      }
      for (let s = t0; s < t1; s += 0.008) {
        const p = V.add(o, V.scale(d, s));
        if (rock.G.at(p[0], p[1] - base, p[2]) < 0) { rockS = s; break; }
      }
    }
    let best = rockS, hit = rockS < Infinity ? V.add(o, V.scale(d, rockS)) : null, tint = null, onPool = false;
    for (const k of cr.picks) {
      if (k.type === 'sphere') {
        const oc = V.sub(o, k.c), b = V.dot(oc, d), c = V.dot(oc, oc) - k.r * k.r, disc = b * b - c;
        if (disc > 0) { const s = -b - Math.sqrt(disc); if (s > 0 && s < best + 0.05) { best = s; hit = V.add(o, V.scale(d, s)); tint = k.key === 1 ? colors.accent : colors.crystal; onPool = false; } }
      } else {
        const ab = V.sub(k.b, k.a), w = V.sub(o, k.a);
        const bb = V.dot(d, ab), cc = V.dot(ab, ab), dd = V.dot(d, w), ee = V.dot(ab, w), den = Math.max(cc - bb * bb, 1e-6);
        const u0 = cl((ee - bb * dd) / den), sp = Math.max(bb * u0 - dd, 0), u = cl((ee + bb * sp) / cc);
        const q = V.sub(V.add(o, V.scale(d, sp)), V.add(k.a, V.scale(ab, u)));
        if (V.len(q) < k.r && sp < best + 0.05) { best = sp; hit = V.add(o, V.scale(d, sp)); tint = colors.crystal; onPool = false; }
      }
    }
    for (const pl of shape.pools) {
      if (Math.abs(d[1]) < 1e-6) continue;
      const s = (base + pl.level - o[1]) / d[1];
      if (s <= 0 || s > best + 0.02) continue;
      const p = V.add(o, V.scale(d, s));
      if (shape.poolDn(pl, p[0], p[2]) > 0.98 || shape.floor(p[0], p[2]) > pl.level) continue;
      best = s; hit = [p[0], base + pl.level, p[2]]; tint = null; onPool = true;
    }
    return hit ? { p: hit, tint, onPool } : null;
  };
  /** Tap handler for engine.addViewport({ onTap }): a chime from the tapped point (a ripple when it is a pool). */
  const onTap = (e, vp) => {
    if (disposed || !vp || !e) return false;
    const ray = rayOf(e, vp); if (!ray) return false;
    const h = pick(ray.o, ray.d); if (!h) return false;
    chime(h.p, h.tint);
    vp.invalidate?.();
    return true;
  };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    for (const it of items) scene.remove(it);
    for (const l of lights) scene.removeLight(l);
    if (scene.onOpaque === onOpaque) scene.onOpaque = prevOpaque || null;
    if (scene.onShadow === onShadow) scene.onShadow = prevShadow || null;
    if (scene.onTransparent === onTransparent) scene.onTransparent = prevTrans || null;
    if (opts.autoUpdate !== false) scene.update = prevUpdate || null;
    scene.shadow.fit = prevFit;
    for (const b of buffers) b.destroy();
    try { actx?.close(); } catch { /* ignore */ }
    scene.changed();
  };

  const stats = {
    rockVerts: rock.rockVerts, speleothemVerts: rock.rb.count - rock.rockVerts, crystalVerts: cr.mesh.positions.length / 3,
    poolVerts: GB.pool.count, totalVerts: rock.rb.count + cr.mesh.positions.length / 3, triangles: (rock.rb.I.length + cr.mesh.indices.length) / 3,
    drips: drips.length, lights: lights.length, buildMs: rock.timing,
  };
  return { update, setCrystalColor, onTap, chime, dispose, items, lights, ready, dims: D, shape, stats, G: rock.G };
}

/** Internals for offline checks (no GPU needed). */
export const _caveInternal = { makeShape, buildField, surfaceNets, buildVisibility, buildRock, buildCrystals, prism, COMMON_WGSL, ROCK_WGSL, CRYSTAL_FS_WGSL, POOL_WGSL, BEAM_WGSL, LIFE_WGSL };

/** Shared building blocks for the wide (full-screen) cavern in scenes/crystal-cave-wide.js. Read-only: the block does not use this. */
export const _caveShared = {
  RB, MB, tube, appendMesh, prism, makeVNoise, basis, rawMesh, rrSdf,
  sm, cl, mix3, toHex, mixHex, smin, hash1,
  COMMON_WGSL, ROCK_WGSL, CRYSTAL_VS_WGSL, CRYSTAL_FS_WGSL, POOL_WGSL, BEAM_WGSL, LIFE_WGSL,
  MAX_SEG, MAX_DRIP, MOTES, BEAM_MOTES, GRAV,
};
