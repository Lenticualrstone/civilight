// Civilight 3D prototype — biome preset "검은사막" (black desert).
// A shallow rounded-square block cut out of a black volcanic sand sea (no plinth, soft contact shadow only):
// sinuous transverse dunes with a gentle windward side, crisp brink and a steep slip face, wind ripples on the
// windward slopes, hexagonal basalt column outcrops (one standing, one broken with toppled segments), rough basalt
// boulders and scattered oxidised lava-rock fragments, a plain clean cut on the sides (no strata),
// under a pale sky with a cool, low, harsh key light.
// The sand is drawn with the shared granular sand shader of 황금사막 (grain speckle, filtered per-pixel wind
// ripples, stochastic mineral glints, a faint blue-violet grazing sheen) and black grit blows off the crests
// (alpha-blended, sun-lit streaks; createSandWind from desert-gold.js).
//
//   import { createBlackDesert, BLACK_DESERT_DIMS } from './scenes/desert-black.js';
//   const bd = createBlackDesert(engine, scene, { glint: 1, sheen: 1 });
//   bd.setGlint(0.6); bd.setSheen(0); bd.dispose();
//
// createBlackDesert wires scene.update (chained) unless opts.autoUpdate === false; then call bd.update(t, dt) yourself.
// Glints and blowing grit move only while their viewport renders; make it live (engine.focus(vp)) for continuous motion.
// If the sand pipeline fails, a plain lit copy of the dunes shows instead and the error is reported (console + E.gpuErrors).

import * as E from '../engine.js';
import { createSandWind, _desertGoldInternal as DG } from './desert-gold.js';

const V = E.vec3;

// ───────────────────────────── layout (world units) ─────────────────────────────
export const BLACK_DESERT_DIMS = {
  // same footprint as COAST_DIMS so cards match: shallow rounded-square block, total height ≈ 0.24 × width
  slab: { width: 2.3, depth: 2.3, radius: 0.24 },
  base: 0.012,      // world y of the block bottom (tiny lift against z-fighting with the floor)
  floor: 0.36,      // lowest dune trough above the block bottom
  top: 0.55,        // highest dune crest above the block bottom (relief 1)
  nx: 384, nz: 384, // dense terrain grid: smooth dune forms (ripples are per-pixel in the shader)
};

export const BLACK_DESERT_PALETTE = {
  sand: '#313137',      // black volcanic sand (one coherent charcoal hue)
  crest: '#393A41',     // brink: a touch lighter
  slip: '#2C2C32',      // slip face: a touch darker
  ash: '#333236',       // troughs: barely different
  grit: '#6E6F78',      // blown grit (lit dust reads a little greyer than the bed)
  basalt: '#2D2F34', basaltTop: '#41434A',
  lava: '#2B2321', lavaRust: '#4C2F25',
  cut: '#24252B',       // clean cut on the sides (no strata)
  sheen: '#8E86E0',     // grazing sheen of the glassy grains (blue-violet)
  glint: '#F4F6FF',     // sparkle tint
  floor: '#A9B0B9',     // unseen floor (close to the fog colour, so only the contact shadow reads)
};

export const BLACK_DESERT_ENV = {
  skyTop: '#8D9AAD', skyHorizon: '#CDD4DC', ground: '#7B828B',
  sunDir: V.norm([-0.62, 0.74, 0.3]),    // cool, harsh, from upwind (left of the default camera): slip faces fall into shadow; high enough that the block throws only a short shadow on the pale floor
  sunColor: '#EAF0FF', sunIntensity: 4.6, softbox: 0.6, ambient: 0.72,
  fog: 0.015, fogColor: '#C3CAD3',
};

// ───────────────────────────── shape ─────────────────────────────
const sm = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const cl = (x) => Math.max(0, Math.min(1, x));

function rrSdf(x, z, hw, hd, r) {
  const qx = Math.abs(x) - (hw - r), qz = Math.abs(z) - (hd - r);
  return Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - r;
}
function rrProject(x, z, hw, hd, r) {
  const cx = hw - r, cz = hd - r;
  if (Math.abs(x) > cx && Math.abs(z) > cz) {
    const ox = Math.sign(x) * cx, oz = Math.sign(z) * cz, dx = x - ox, dz = z - oz, L = Math.hypot(dx, dz);
    if (L > r) return [ox + dx / L * r, oz + dz / L * r];
  }
  return [x, z];
}
function rrNormal(x, z, hw, hd, r) {
  const cx = hw - r, cz = hd - r;
  if (Math.abs(x) > cx - 1e-6 && Math.abs(z) > cz - 1e-6) return V.norm([x - Math.sign(x) * cx, 0, z - Math.sign(z) * cz]);
  const ex = hw - Math.abs(x), ez = hd - Math.abs(z);
  return ex < ez ? [Math.sign(x), 0, 0] : [0, 0, Math.sign(z)];
}

const WIND = 0.34;    // wind heading (radians from +x toward +z); slip faces face downwind
const LAM = 0.6;      // dune spacing
const WW = 0.7;       // windward share of one dune period
const TOE = 0.3;      // slip-face toe easing
const RIP = 0.05;     // normal-sampling step reference (ripples are per-pixel in the sand shader)

/**
 * Height field (y above the block bottom). Domain-warped transverse dunes: per period a cosine windward ramp up to
 * a crisp brink and a steep, linear slip face that eases into the next trough; amplitude varies so crests break up
 * and link. Wind ripples ride the windward slopes. Normalised so troughs sit at `floor` and the top crest at `top`.
 */
function makeShape(seed, relief = 1) {
  const n = E.makeNoise(seed);
  const { slab, floor, top } = BLACK_DESERT_DIMS;
  const hw = slab.width / 2, hd = slab.depth / 2, r = slab.radius;
  const ca = Math.cos(WIND), sa = Math.sin(WIND);
  const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
  const WP = 1.45, SP = 1.25;
  const raw = (x, z) => {
    const wx = x + 0.16 * n.fbm2(x * 0.8 + 3.1, z * 0.8 - 1.7, { octaves: 2 });
    const wz = z + 0.16 * n.fbm2(x * 0.8 - 6.3, z * 0.8 + 4.2, { octaves: 2 });
    const s = wx * ca + wz * sa, t = -wx * sa + wz * ca;
    const ph = s / LAM + 0.22 * Math.sin(t * 2.3 + 0.8) + 0.18 * n.simplex2(t * 1.1 + 9, s * 0.3);
    const f = ph - Math.floor(ph);
    // convex windward ramp meeting a straight slip face with a concave toe; the brink is rounded by smin over a few
    // grid cells so it never aliases into a staircase
    const w = f <= WW ? Math.pow(f / WW, WP) : 1 + WP * (f - WW) / WW;
    const p = f >= WW ? Math.pow((1 - f) / (1 - WW), SP) : 1 + SP * (WW - f) / (1 - WW);
    const prof = Math.max(0, smin(w, p, 0.07));
    const slip = sm(WW - 0.004, WW + 0.02, f) * (1 - sm(0.94, 1.0, f));
    const amp = Math.max(0.15, 0.62 + 0.45 * n.fbm2(x * 0.7 + 11, z * 0.7 - 5, { octaves: 3 }));
    const swell = 0.22 * n.fbm2(x * 0.6 - 2, z * 0.6 + 8, { octaves: 2 });
    const dune = amp * prof + swell;
    const crest = Math.exp(-(((f - WW) * LAM / 0.018) ** 2)) * sm(0.3, 0.6, amp);
    return { dune, prof, u: Math.min(1, f / WW), slip, amp, crest };
  };
  let dmin = 1e9, dmax = -1e9;
  for (let j = 0; j <= 96; j++) for (let i = 0; i <= 96; i++) {
    const x = -hw + (i / 96) * 2 * hw, z = -hd + (j / 96) * 2 * hd;
    if (rrSdf(x, z, hw, hd, r) > 0) continue;
    const q = raw(x, z); dmin = Math.min(dmin, q.dune); dmax = Math.max(dmax, q.dune);
  }
  const rel = Math.max(0.3, Math.min(1.1, relief));
  const k = (top - floor) * rel / Math.max(1e-6, dmax - dmin);
  const fromRaw = (q) => floor + (q.dune - dmin) * k;
  const height = (x, z) => fromRaw(raw(x, z));
  return { height, raw, fromRaw, noise: n, top: floor + (top - floor) * rel, rrSdf };
}

// raw mesh helpers (MeshBuilder is internal to the engine)
function rawMesh(P, N, U, C, I) {
  const m = { positions: new Float32Array(P), normals: new Float32Array(N), uvs: new Float32Array(U), colors: new Float32Array(C), indices: new Uint32Array(I) };
  m.bounds = E.computeBounds(m.positions);
  return m;
}
function orient(P, I, want) {
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    const g = V.cross([P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]]);
    if (V.dot(g, want(I[t], I[t + 1], I[t + 2])) < 0) { const tmp = I[t + 1]; I[t + 1] = I[t + 2]; I[t + 2] = tmp; }
  }
}
const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

// ───────────────────────────── terrain geometry ─────────────────────────────
function buildGrid() {
  const { slab, nx, nz } = BLACK_DESERT_DIMS;
  const hw = slab.width / 2, hd = slab.depth / 2, r = slab.radius, dx = slab.width / nx, dz = slab.depth / nz;
  const gx = [], gz = [];
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
    const [x, z] = rrProject(-hw + i * dx, -hd + j * dz, hw, hd, r); gx.push(x); gz.push(z);
  }
  const ring = [];
  for (let i = 0; i <= nx; i++) ring.push(i);
  for (let j = 1; j <= nz; j++) ring.push(j * (nx + 1) + nx);
  for (let i = nx - 1; i >= 0; i--) ring.push(nz * (nx + 1) + i);
  for (let j = nz - 1; j >= 1; j--) ring.push(j * (nx + 1));
  const quadIdx = [];
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const q = j * (nx + 1) + i; quadIdx.push(q, q + 1, q + nx + 2, q, q + nx + 2, q + nx + 1);
  }
  return { gx, gz, ring, quadIdx, hw, hd, r, dx, dz };
}

/** Per-vertex height, normal (sampled at a quarter ripple so ripples keep their shading) and dune info. */
function sampleTerrain(shape, grid) {
  const H = shape.height, e = RIP * 0.12;
  const n = grid.gx.length, Y = new Float32Array(n), NRM = new Float32Array(n * 3);
  const PROF = new Float32Array(n), U = new Float32Array(n), SLIP = new Float32Array(n), CREST = new Float32Array(n);
  for (let k = 0; k < n; k++) {
    const x = grid.gx[k], z = grid.gz[k], q = shape.raw(x, z), y = shape.fromRaw(q);
    const nn = V.norm([-(H(x + e, z) - H(x - e, z)) / (2 * e), 1, -(H(x, z + e) - H(x, z - e)) / (2 * e)]);
    Y[k] = y; NRM[k * 3] = nn[0]; NRM[k * 3 + 1] = nn[1]; NRM[k * 3 + 2] = nn[2];
    PROF[k] = q.prof; U[k] = q.u; SLIP[k] = q.slip; CREST[k] = q.crest;
  }
  return { Y, NRM, PROF, U, SLIP, CREST };
}

/** Vertex colours + glint mask (0..1, how much bare glassy sand shows). */
/** Sand colour at (x, z) from the dune info (slip, u, prof, crest); shared with scenes/desert-black-extended.js. */
function makeSandColor(shape, pal) {
  const c = (k) => E.color(pal[k]);
  const sand = c('sand'), crest = c('crest'), slipC = c('slip'), ash = c('ash');
  const nz = shape.noise;
  return (x, z, slip, u, prof, crestM) => {
    const patch = nz.fbm2(x * 2.6 + 7, z * 2.6 - 2, { octaves: 3 });
    let col = mix3(sand, slipC, 0.6 * slip * sm(0.0, 0.25, prof));
    col = mix3(col, crest, 0.6 * (1 - slip) * sm(0.75, 1.0, u) + 0.3 * crestM);
    const ashW = sm(0.28, 0.04, prof) * sm(-0.15, 0.25, patch);
    col = mix3(col, ash, ashW * 0.5);
    const g = 1 + 0.03 * nz.fbm2(x * 9 + 2, z * 9, { octaves: 2 });
    return [col[0] * g, col[1] * g, col[2] * g];
  };
}
function terrainColors(shape, grid, T, pal) {
  const color = makeSandColor(shape, pal);
  const n = grid.gx.length, out = new Float32Array(n * 3), mask = new Float32Array(n);
  for (let k = 0; k < n; k++) {
    const col = color(grid.gx[k], grid.gz[k], T.SLIP[k], T.U[k], T.PROF[k], T.CREST[k]);
    out[k * 3] = col[0]; out[k * 3 + 1] = col[1]; out[k * 3 + 2] = col[2];
    mask[k] = 1;
  }
  return { colors: out, mask };
}

function buildTerrain(grid, T, colors) {
  const TP = [], TN = [], TU = [];
  const { gx, gz, hw, hd } = grid, w = hw * 2, d = hd * 2;
  for (let k = 0; k < gx.length; k++) {
    TP.push(gx[k], T.Y[k], gz[k]); TN.push(T.NRM[k * 3], T.NRM[k * 3 + 1], T.NRM[k * 3 + 2]); TU.push(T.CREST[k], T.SLIP[k]);
  }
  const TI = grid.quadIdx.slice();
  orient(TP, TI, () => [0, 1, 0]);
  const m = rawMesh(TP, TN, TU, [], TI);
  m.colors = colors;
  return m;
}

/** Same surface, lifted a hair along the normal and moved to world (base baked in), mask in colour.r. */
function buildGlintMesh(terrain, mask, base) {
  const P = new Float32Array(terrain.positions), N = terrain.normals, C = new Float32Array(P.length), lift = 0.0012;
  for (let k = 0; k < mask.length; k++) {
    P[k * 3] += N[k * 3] * lift; P[k * 3 + 1] += N[k * 3 + 1] * lift + base; P[k * 3 + 2] += N[k * 3 + 2] * lift;
    C[k * 3] = mask[k];
  }
  const m = { positions: P, normals: new Float32Array(N), uvs: new Float32Array(terrain.uvs), colors: C, indices: new Uint32Array(terrain.indices) };
  m.bounds = E.computeBounds(P);
  return m;
}

/** Side cut (plain, one colour with a faint grain, blending into the surface at the rim) + bottom cap. */
function buildSkirt(shape, grid, colors, pal) {
  const { gx, gz, ring, hw, hd, r } = grid, H = shape.height;
  const cutC = E.color(pal.cut);
  const SP = [], SN = [], SU = [], SC = [], SI = [];
  const R = ring.length, ROWS = 12;
  for (let k = 0; k < R; k++) {
    const q = ring[k], x = gx[q], z = gz[q], n = rrNormal(x, z, hw, hd, r), top = H(x, z);
    const surf = [colors[q * 3], colors[q * 3 + 1], colors[q * 3 + 2]];
    for (let j = 0; j <= ROWS; j++) {
      const y = top * (1 - j / ROWS);
      const g = (0.86 + 0.14 * y / Math.max(top, 1e-3)) * (1 + 0.03 * shape.noise.value2(x * 40 + z * 31, y * 55));
      SP.push(x, y, z); SN.push(...n); SU.push(k / R, y / top);
      SC.push(...mix3(surf, [cutC[0] * g, cutC[1] * g, cutC[2] * g], cl((top - y) / 0.03)));
    }
  }
  const RS = ROWS + 1;
  for (let k = 0; k < R; k++) {
    const a = k * RS, b = ((k + 1) % R) * RS;
    for (let j = 0; j < ROWS; j++) SI.push(a + j, a + j + 1, b + j + 1, a + j, b + j + 1, b + j);
  }
  orient(SP, SI, (a, b, c) => [SN[a * 3] + SN[b * 3] + SN[c * 3], 0, SN[a * 3 + 2] + SN[b * 3 + 2] + SN[c * 3 + 2]]);
  const capStart = SP.length / 3, capI = [], capC = cutC.map((v) => v * 0.55);
  SP.push(0, 0, 0); SN.push(0, -1, 0); SU.push(0.5, 0.5); SC.push(...capC);
  for (let k = 0; k < R; k++) { const q = ring[k]; SP.push(gx[q], 0, gz[q]); SN.push(0, -1, 0); SU.push(0, 0); SC.push(...capC); }
  for (let k = 0; k < R; k++) capI.push(capStart, capStart + 1 + k, capStart + 1 + ((k + 1) % R));
  orient(SP, capI, () => [0, -1, 0]);
  SI.push(...capI);
  return rawMesh(SP, SN, SU, SC, SI);
}

// ───────────────────────────── basalt outcrops + lava rock ─────────────────────────────
const toHex = (rgb) => '#' + rgb.map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')).join('');
const shadeHex = (a, k) => toHex(E.hexToSrgb(a).map((v) => v * k));
const hexShape = (r, rot = 0) => Array.from({ length: 6 }, (_, i) => { const a = rot + i * Math.PI / 3; return [Math.cos(a) * r, Math.sin(a) * r]; });

// clusters: x, z, column radius, tallest column above the sand, rings, keep share, lean, toppled segments
export const BLACK_DESERT_OUTCROPS = [
  [-0.5, -0.44, 0.038, 0.2, 2, 0.82, [0.05, 0.03], 0],
  [0.6, 0.32, 0.034, 0.07, 1, 0.75, [0.12, -0.08], 3],
  [0.12, -0.78, 0.03, 0.045, 1, 0.6, [-0.06, 0.1], 1],
];

function groundMin(shape, x, z, r) {
  let lo = shape.height(x, z), hi = lo;
  for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; const y = shape.height(x + Math.cos(a) * r, z + Math.sin(a) * r); lo = Math.min(lo, y); hi = Math.max(hi, y); }
  return { lo, hi };
}

function buildColumns(shape, pal, seed, list = BLACK_DESERT_OUTCROPS) {
  const rng = E.makeNoise(seed + 211), rand = rng.rand, parts = [], centres = [];
  for (const [cx, cz, cr, tall, rings, keep, lean, toppled] of list) {
    centres.push([cx, cz, (rings * 1.6 + 1) * cr]);
    for (let q = -rings; q <= rings; q++) for (let rr = Math.max(-rings, -q - rings); rr <= Math.min(rings, -q + rings); rr++) {
      const ring = Math.max(Math.abs(q), Math.abs(rr), Math.abs(-q - rr));
      if (ring > 0 && rand() > keep) continue;
      const x = cx + cr * 1.5 * q * 1.05, z = cz + cr * Math.sqrt(3) * (rr + q / 2) * 1.05;
      const g = groundMin(shape, x, z, cr);
      const above = tall * (1 - 0.3 * ring) * (0.72 + 0.4 * rand());
      const topY = g.hi + Math.max(0.012, above), botY = g.lo - 0.04, len = topY - botY;
      const tone = 0.82 + 0.32 * rand();
      const side = shadeHex(pal.basalt, tone), cap = shadeHex(pal.basaltTop, tone * (0.9 + 0.2 * rand()));
      const r = cr * (0.93 + 0.05 * rand());
      const m = E.extrude(hexShape(r, rand() * 0.12), { depth: len, bevel: Math.min(0.005, r * 0.15), bevelSegments: 2,
        color: (p, nrm) => (Math.abs(nrm[2]) > 0.8 ? cap : side) });
      // the extrude axis (Z) turned up to +Y; the top face tilts a little like a weathered break
      const M = E.mat4.trs([x, (topY + botY) / 2, z], [-Math.PI / 2 + lean[0] + (rand() - 0.5) * 0.06, 0, lean[1] + (rand() - 0.5) * 0.06]);
      parts.push(E.transformMesh(m, M));
    }
    // toppled segments lying half-buried around the base
    for (let i = 0; i < toppled; i++) {
      const a = rand() * 6.283, d = (rings + 1.4) * cr * 1.6 + rand() * 0.05;
      const x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d, len = 0.06 + 0.07 * rand(), r = cr * (0.85 + 0.1 * rand());
      const y = shape.height(x, z) + r * 0.45;
      const side = shadeHex(pal.basalt, 0.85 + 0.25 * rand()), cap = shadeHex(pal.basaltTop, 0.95);
      const m = E.extrude(hexShape(r, rand() * 1.05), { depth: len, bevel: Math.min(0.005, r * 0.15), bevelSegments: 2,
        color: (p, nrm) => (Math.abs(nrm[2]) > 0.8 ? cap : side) });
      parts.push(E.transformMesh(m, E.mat4.trs([x, y, z], [0.05 * (rand() - 0.5), rand() * 6.283, 0])));
    }
  }
  return { mesh: parts.length ? E.mergeMeshes(parts) : null, centres };
}

/**
 * o (for the extended world; defaults = the block): boulders ([[x, z, rad]]), spread(rand) → [x, z] (the sparse spread),
 * inside(x, z) → bool (where fragments may lie), tries (6000).
 */
function buildRocks(shape, grid, pal, count, centres, seed, o = {}) {
  const rng = E.makeNoise(seed + 47), rand = rng.rand;
  const { hw, hd, r } = grid, parts = [];
  // a few rough basalt boulders
  const BOULDERS = o.boulders || [[-0.86, 0.5, 0.07], [-0.2, 0.62, 0.05], [0.82, -0.42, 0.06], [-0.3, -0.24, 0.04]];
  BOULDERS.forEach(([x, z, rad], i) => {
    const m = E.icosphere({ radius: rad, detail: 2, flat: true, color: shadeHex(pal.basalt, 0.85 + 0.2 * rand()),
      displace: (v) => 0.22 * rng.simplex3(v[0] * 2.1 + i * 3.7, v[1] * 2.1, v[2] * 2.1) + 0.06 * rng.simplex3(v[0] * 7 + i, v[1] * 7, v[2] * 7) });
    const y = groundMin(shape, x, z, rad).lo;
    parts.push(E.transformMesh(m, E.mat4.trs([x, y + rad * 0.2, z], [rand() * 0.5, rand() * 6.283, rand() * 0.5], [1.15, 0.72, 1])));
  });
  // lava-rock fragments: talus around the outcrops, a sparse spread elsewhere
  for (let tries = 0, n = 0; tries < (o.tries ?? 6000) && n < count; tries++) {
    let x, z;
    if (rand() < 0.6 && centres.length) {
      const c = centres[Math.floor(rand() * centres.length)], a = rand() * 6.283, d = c[2] + Math.abs(rng.simplex2(tries * 0.37, 3.1)) * 0.32 + rand() * 0.06;
      x = c[0] + Math.cos(a) * d; z = c[1] + Math.sin(a) * d;
    } else if (o.spread) [x, z] = o.spread(rand);
    else { x = (rand() * 2 - 1) * hw; z = (rand() * 2 - 1) * hd; }
    if (o.inside ? !o.inside(x, z) : rrSdf(x, z, hw, hd, r) > -0.06) continue;
    if (centres.some((c) => Math.hypot(x - c[0], z - c[1]) < c[2] * 0.9)) continue;
    const rad = 0.006 + 0.013 * rand() ** 1.6;
    const i = n++;
    const col = toHex(mix3(E.hexToSrgb(pal.lava), E.hexToSrgb(pal.lavaRust), rand() ** 2.2).map((v) => v * (0.8 + 0.3 * rand())));
    const m = E.icosphere({ radius: rad, detail: 1, flat: true, color: col,
      displace: (v) => 0.3 * rng.simplex3(v[0] * 2.6 + i * 1.7, v[1] * 2.6, v[2] * 2.6) - 0.12 * Math.abs(rng.simplex3(v[0] * 6 - i, v[1] * 6, v[2] * 6)) });
    const y = shape.height(x, z);
    parts.push(E.transformMesh(m, E.mat4.trs([x, y + rad * 0.15, z], [rand() * 3, rand() * 6.283, rand() * 3], [1.2, 0.75, 1])));
  }
  return parts.length ? E.mergeMeshes(parts) : null;
}

// ───────────────────────────── createBlackDesert ─────────────────────────────
/**
 * Build the black-desert diorama into `scene`.
 * opts: palette (partial BLACK_DESERT_PALETTE), seed (3), relief (1; dune height, 0.3..1.1), glint (1; sparkle strength, 0 = off),
 *       sheen (1; blue-violet grazing sheen, 0 = off), haze (1; blowing grit, 0 = off), drift (1; grit speed),
 *       rocks (110; lava fragments), outcrops (true),
 *       floor (true), environment (true), autoUpdate (true)
 *       extended (false): the same world without the block-only parts, for scenes/desert-black-extended.js — no floor
 *         (and its contact shadow), no side cut / bottom cap, no proxy surface. The caller then supplies
 *         sandMesh({shape, pal, grid, T, colors}) → the (larger) world-space sand surface drawn by this block's sand
 *         shader, which this block also draws into the key-light shadow map (sunk 3 mm, as the proxy), and
 *         windArea({shape, pal}) → createSandWind overrides (cx, cz, hw, hd, r, height, crest, counts, nh, tries).
 *         Individual switches: skirt, proxy (each true unless extended).
 * Returns { update(t, dt), setGlint(v), setSheen(v), setHaze(v), dispose(), items, ready, dims, shape, pal, centres, wind, sandMesh }.
 */
export function createBlackDesert(engine, scene, opts = {}) {
  const pal = { ...BLACK_DESERT_PALETTE, ...(opts.palette || {}) };
  const D = BLACK_DESERT_DIMS, base = D.base, seed = opts.seed ?? 3;
  const shape = makeShape(seed, opts.relief ?? 1);
  const grid = buildGrid();
  const T = sampleTerrain(shape, grid);
  const { colors, mask } = terrainColors(shape, grid, T, pal);
  const terrainMesh = buildTerrain(grid, T, colors);
  const items = [];
  const add = (m, mat, tr) => { const it = scene.add(m, mat, tr); items.push(it); return it; };
  const ext = !!opts.extended;
  const want = (k) => (opts[k] !== undefined ? opts[k] !== false : !ext);

  if (opts.environment !== false) { scene.setEnvironment(BLACK_DESERT_ENV); if (scene.shadow) scene.shadow.softness = 4; }   // softer floor shadow on the pale ground
  if (opts.floor !== undefined ? opts.floor !== false : !ext) add(E.plane({ width: 240, depth: 240 }), { color: pal.floor, roughness: 0.95, castShadow: false });
  // shadow caster / fallback: the dune surface sunk and inset 3 mm, hidden under the sand shader's surface
  if (want('proxy')) {
    const proxy = buildTerrain(grid, T, colors), PP = proxy.positions, sIn = 1 - 0.003 / grid.hw;
    for (let k = 0; k < PP.length; k += 3) { PP[k] *= sIn; PP[k + 1] -= 0.003; PP[k + 2] *= sIn; }
    proxy.bounds = E.computeBounds(PP);
    add(proxy, { color: '#FFFFFF', roughness: 0.9, specular: 0.4 }, { position: [0, base, 0] });
  }
  const shadowSand = !want('proxy');   // no proxy: the sand surface itself casts the dune shadows
  if (want('skirt')) add(buildSkirt(shape, grid, colors, pal), { color: '#FFFFFF', roughness: 0.9 }, { position: [0, base, 0] });
  let centres = [];
  if (opts.outcrops !== false) {
    const cols = buildColumns(shape, pal, seed);
    centres = cols.centres;
    if (cols.mesh) add(cols.mesh, { color: '#FFFFFF', roughness: 0.62, specular: 0.9 }, { position: [0, base, 0] });
  }
  const rocks = buildRocks(shape, grid, pal, opts.rocks ?? 110, centres, seed);
  if (rocks) add(rocks, { color: '#FFFFFF', roughness: 0.84 }, { position: [0, base, 0] });

  // sand surface in world space (base baked in), drawn by the shared granular sand shader
  let sandMesh;
  if (ext && opts.sandMesh) sandMesh = opts.sandMesh({ shape, pal, grid, T, colors });
  else {
    sandMesh = buildTerrain(grid, T, colors);
    for (let k = 1; k < sandMesh.positions.length; k += 3) sandMesh.positions[k] += base;
    sandMesh.bounds = E.computeBounds(sandMesh.positions);
  }

  const dev = engine.device;
  let glint = Math.max(0, opts.glint ?? 1), sheen = Math.max(0, opts.sheen ?? 1);
  const sc = E.color(pal.sheen), tc = E.color(pal.glint);
  const ubuf = dev.createBuffer({ label: 'desert-black-sand', size: 112, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const u = new Float32Array([
    D.slab.width / 2, D.slab.depth / 2, D.slab.radius, base,
    Math.cos(WIND), Math.sin(WIND), 46, 0.085,
    tc[0], tc[1], tc[2], 1.1 * glint,
    0.5, 0.55, 0.75, 0.25,               // faint cool light through thin crests (glassy grains)
    sc[0], sc[1], sc[2], 0,
    1, 0, 1.3, 0.035 * sheen,
    0.12, 0.35, 0.62, 0,                // sparse glints; glassy grains keep a soft, broad specular
  ]);
  const writeU = () => { if (!disposed) dev.queue.writeBuffer(ubuf, 0, u); };
  const layout1 = dev.createBindGroupLayout({ label: 'desert-black-sand', entries: [
    { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } }] });
  const bg1 = dev.createBindGroup({ layout: layout1, entries: [{ binding: 0, resource: { buffer: ubuf } }] });
  let disposed = false;
  writeU();

  // blowing black grit: saltation streaks, spindrift off the crests, thin dust sheets, with glints on tumbling grains
  const wind = createSandWind(engine, {
    label: 'desert-black-wind', hw: grid.hw, hd: grid.hd, r: grid.r, base,
    height: shape.height,
    crest: (x, z) => { const q = shape.raw(x, z); return Math.min(1, q.crest * 1.3) * Math.min(1, q.prof * 1.2); },
    wind: WIND, color: E.color(pal.grit), strength: opts.haze ?? 1, speed: opts.drift ?? 1, seed: seed + 5,
    shadeFloor: 0.3, glintShare: 0.12, glint: 1.4,
    ...(ext && opts.windArea ? opts.windArea({ shape, pal }) : {}),
  });

  let pipe = null, shadowPipe = null;
  const report = (m) => { E.gpuErrors.push('desert-black: ' + m); console.error('[desert-black] ' + m); };
  const ready = (async () => {
    try {
      const mod = dev.createShaderModule({ label: 'desert-black-sand', code: E.WGSL.frame + DG.COMMON_WGSL + DG.SAND_WGSL });
      const info = await mod.getCompilationInfo();
      let bad = false;
      for (const m of info.messages) { const t = `wgsl ${m.type} L${m.lineNum}:${m.linePos} ${m.message}`; if (m.type === 'error') { bad = true; report(t); } else console.warn('[desert-black] ' + t); }
      if (bad) return false;
      dev.pushErrorScope('validation');
      let p = null;
      try {
        p = await dev.createRenderPipelineAsync({
          label: 'desert-black-sand',
          layout: dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.frame, layout1] }),
          vertex: { module: mod, entryPoint: 'vs_sand', buffers: [E.VERTEX_LAYOUT] },
          fragment: { module: mod, entryPoint: 'fs_sand', targets: [{ format: engine.formats.color }] },
          primitive: { cullMode: 'back' },
          depthStencil: { format: engine.formats.depth, depthWriteEnabled: true, depthCompare: 'less' },
          multisample: { count: engine.formats.sampleCount },
        });
      } catch (e) { report('pipeline ' + (e.message || e)); }
      const err = await dev.popErrorScope();
      if (err) { report('pipeline ' + err.message); return false; }
      if (!p || disposed) return false;
      pipe = p;
      if (shadowSand) {
        const sm2 = dev.createShaderModule({ label: 'desert-black-shadow', code: E.WGSL.frameStruct + /* wgsl */`
@vertex fn vs_sh(@location(0) p: vec3f) -> @builtin(position) vec4f { return F.lightViewProj * vec4f(p - vec3f(0.0, 0.003, 0.0), 1.0); }` });
        dev.pushErrorScope('validation');
        try {
          shadowPipe = await dev.createRenderPipelineAsync({ label: 'desert-black-shadow',
            layout: dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.shadowFrame] }),
            vertex: { module: sm2, entryPoint: 'vs_sh', buffers: [{ arrayStride: 44, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }] }] },
            primitive: { cullMode: 'none' },
            depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'less', depthBias: 2, depthBiasSlopeScale: 2.0 } });
        } catch (e) { report('shadow pipeline ' + (e.message || e)); }
        const e2 = await dev.popErrorScope();
        if (e2) { report('shadow pipeline ' + e2.message); shadowPipe = null; }
        if (disposed) return false;
      }
      const wOk = await wind.ready;
      scene.changed();
      return !!wOk && (!shadowSand || !!shadowPipe);
    } catch (e) { report(e.message || String(e)); return false; }
  })();

  const prevO = scene.onOpaque, prevT = scene.onTransparent, prevS = scene.onShadow;
  const onShadow = (ctx) => {
    if (prevS) prevS(ctx);
    if (!shadowPipe || disposed) return;
    const p = ctx.pass, g = engine.upload(sandMesh);
    p.setPipeline(shadowPipe); p.setBindGroup(0, ctx.bindGroups.shadowFrame);
    p.setVertexBuffer(0, g.vb); p.setIndexBuffer(g.ib, 'uint32'); p.drawIndexed(g.count);
  };
  const onOpaque = (ctx) => {
    if (prevO) prevO(ctx);
    if (!pipe || disposed) return;
    const p = ctx.pass, g = engine.upload(sandMesh);
    p.setPipeline(pipe);
    p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, bg1);
    p.setVertexBuffer(0, g.vb); p.setIndexBuffer(g.ib, 'uint32'); p.drawIndexed(g.count);
  };
  const onTransparent = (ctx) => {
    if (prevT) prevT(ctx);
    if (!disposed) wind.draw(ctx);
  };
  scene.onOpaque = onOpaque; scene.onTransparent = onTransparent;
  if (shadowSand) scene.onShadow = onShadow;

  // glints and grit animate from the frame time; nothing to step on the CPU
  const update = () => {};
  const prevUpdate = scene.update;
  if (opts.autoUpdate !== false) scene.update = (t, dt) => { if (prevUpdate) prevUpdate(t, dt); update(t, dt); };

  const setGlint = (v) => { glint = Math.max(0, +v || 0); u[11] = 1.1 * glint; writeU(); scene.changed(); };
  const setSheen = (v) => { sheen = Math.max(0, +v || 0); u[23] = 0.035 * sheen; writeU(); scene.changed(); };
  const setHaze = (v) => { wind.setStrength(v); scene.changed(); };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    for (const it of items) scene.remove(it);
    if (scene.onOpaque === onOpaque) scene.onOpaque = prevO || null;
    if (scene.onTransparent === onTransparent) scene.onTransparent = prevT || null;
    if (shadowSand && scene.onShadow === onShadow) scene.onShadow = prevS || null;
    if (opts.autoUpdate !== false) scene.update = prevUpdate || null;
    ubuf.destroy();
    wind.dispose();
    scene.changed();
  };

  return { update, setGlint, setSheen, setHaze, dispose, items, ready, dims: D, shape, pal, centres, wind, sandMesh };
}

/** Internals for offline checks (no GPU needed). */
export const _blackDesertInternal = { makeShape, makeSandColor, buildGrid, sampleTerrain, terrainColors, buildTerrain, buildSkirt, buildColumns, buildRocks, WIND, LAM, WW, RIP };
