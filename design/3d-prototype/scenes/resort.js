// Civilight 3D prototype — biome preset "휴양지" (resort).
// A shallow rounded-square block sitting straight on a soft contact shadow (no plinth):
// back-left a stone terrace with a white flat-roofed villa and a small infinity pool whose seaward edge
// is flush with the water, a sand beach with palms, parasols and loungers, and a calm sea in the front-right.
// Both waters (sea + pool) are drawn through the engine's transparent hook with screen-space refraction,
// Beer-Lambert absorption (clear, never milky), Fresnel sky reflection, key-light glints, caustics on the
// floor (pool floor shows mosaic tile grout through the water), a lapping shore line, and clear glass sides
// with a crisp waterline. Warm late-afternoon light: low sun from the front-left, long palm shadows.
//
//   import { createResort, RESORT_DIMS } from './scenes/resort.js';
//   const resort = createResort(engine, scene, { palette: { water: '#2C8AC0', sand: '#E4CFA6' } });
//   resort.dispose();
//
// createResort wires scene.update (chained) unless opts.autoUpdate === false; then call resort.update(t, dt) yourself.
// The water and palm sway only animate while the viewport renders; make it live (engine.focus(vp)) for motion.

import * as E from '../engine.js';

const V = E.vec3;
const M4 = E.mat4;

// ───────────────────────────── layout (world units) ─────────────────────────────
export const RESORT_DIMS = {
  // same footprint as COAST_DIMS so cards match: 2.3 x 2.3 rounded square, total height ≈ 0.22 × width
  slab: { width: 2.3, depth: 2.3, radius: 0.24 },
  base: 0.012,        // world y of the block bottom (tiny lift against z-fighting with the floor)
  level: 0.34,        // still sea level above the block bottom
  seaDepth: 0.29,     // deepest sea floor below the still water
  terrace: 0.50,      // terrace (paving) top above the block bottom — the highest face of the block
  terraceX: 0.52,     // terrace spans the back-left quadrant up to this x (front edge follows the pool)
  pool: { x0: -0.62, x1: 0.20, z0: -0.47, z1: -0.215, depth: 0.07, drop: 0.002, tile: 0.034 },  // snapped to the grid
  n: 160,             // terrain / sea grid cells per side
};

export const RESORT_PALETTE = {
  water: '#2C8AC0',     // colour sea water keeps after ~1 unit (absorption): clear blue
  shallow: '#43A7BC',   // faint in-scatter tint
  pool: '#3DB3C9',      // pool water colour kept after ~1 unit
  foam: '#F4F2EC',
  sand: '#E4CFA6', wetSand: '#B39A74', seabed: '#D2BD92', deepBed: '#5F90A6',
  paving: '#DED4C4',    // terrace stone
  stucco: '#EEE8DE',    // villa + retaining wall white
  tile: '#D3ECEC', tileWall: '#BFE0E3',
  cut: '#C3A97F', cutStone: '#CDC1AD',   // clean cut on the block sides (sand / under the terrace)
  glass: '#1D2A33', frame: '#E9E4DA',
  wood: '#9A7354', cushion: '#EEE7D9',
  canopy: '#F1EBDF', stripe: '#C9694C',  // parasol panels
  trunk: '#7C6550', trunkDark: '#5B4A3A', frond: '#4E6A2D', frondRib: '#7A8C43', frondTip: '#9C9A57',
};

// late afternoon: low warm sun from the front-left, dusky warm sky
export const RESORT_ENV = {
  skyTop: '#16263F', skyHorizon: '#5D5866', ground: '#10131B',
  sunDir: [-0.62, 0.42, 0.5], sunColor: '#FFD0A0', sunIntensity: 3.8,
  ambient: 1.15, softbox: 0.8, fog: 0.025, fogColor: '#222838',
};

// placements (slab-local x, z)
const PALMS = [   // x, z, trunk height, lean, lean dir angle (rad, 0 = +x), seed
  [-0.92, 0.0, 0.50, 0.16, 0.9, 1], [-0.62, 0.30, 0.42, 0.20, 0.6, 2], [0.42, -0.92, 0.46, 0.12, 1.2, 3], [0.98, -0.97, 0.52, 0.18, 2.1, 4],
];
const PARASOLS = [[-0.38, 0.02, 0.0], [0.38, -0.62, 0.3], [0.82, -0.58, 0.7]];   // x, z, tilt seed
const LOUNGERS = [   // x, z, facing (x, z)
  [-0.47, 0.13, 0.45, 0.9], [-0.30, 0.15, 0.45, 0.9],
  [0.31, -0.42, 0, 1], [0.45, -0.42, 0, 1],
  [0.76, -0.44, 0.45, 0.9], [0.90, -0.42, 0.45, 0.9],
];

// ───────────────────────────── helpers ─────────────────────────────
const sm = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const cl = (x) => Math.max(0, Math.min(1, x));
const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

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
const box = (w, h, d, r = 0.004, seg = 3) => E.roundedBox({ width: w, height: h, depth: d, radius: r, segments: seg, inner: 1 });
const place = (mesh, p, r = [0, 0, 0], s = 1) => E.transformMesh(mesh, M4.trs(p, r, s));

// ───────────────────────────── layout + terrain shape ─────────────────────────────
function makeLayout() {
  const D = RESORT_DIMS, hw = D.slab.width / 2, hd = D.slab.depth / 2, dx = D.slab.width / D.n, dz = D.slab.depth / D.n;
  const gi = (x) => Math.round((x + hw) / dx), gj = (z) => Math.round((z + hd) / dz);
  const p = D.pool, i0 = gi(p.x0), i1 = gi(p.x1), j0 = gj(p.z0), j1 = gj(p.z1);
  const pool = { i0, i1, j0, j1, x0: -hw + i0 * dx, x1: -hw + i1 * dx, z0: -hd + j0 * dz, z1: -hd + j1 * dz };
  return { hw, hd, r: D.slab.radius, dx, dz, pool, zT: pool.z1 + 0.010 };
}

function makeShape(seed, lay) {
  const n = E.makeNoise(seed);
  const D = RESORT_DIMS, L = D.level, T = D.terrace;
  // signed distance-ish to the shoreline: < 0 land (back-left), > 0 sea (front-right)
  const coast = (x, z) => (0.45 * x + 0.9 * z) / 1.006 - 0.224 + 0.05 * n.fbm2(x * 1.3 + 3, z * 1.3, { octaves: 3 });
  // terrace = the quadrant {x < terraceX, z < zT} with a rounded inner corner
  const terraceSd = (x, z) => {
    const rc = 0.08, qx = x - (D.terraceX - rc), qz = z - (lay.zT - rc);
    return Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - rc;
  };
  const terraceMask = (x, z) => sm(0.010, -0.010, terraceSd(x, z));
  const beach = (x, z) => {
    const s = coast(x, z);
    if (s >= 0) return L - 0.012 - D.seaDepth * (1 - Math.exp(-s * 3.2)) + 0.012 * sm(0, 0.15, s) * n.fbm2(x * 3.4, z * 3.4, { octaves: 3 });
    const u = -s;
    return Math.min(L + 0.06, L - 0.012 + u * 0.13) + 0.006 * sm(0.05, 0.3, u) * n.fbm2(x * 6 + 5, z * 6, { octaves: 2 });
  };
  const height = (x, z) => { const b = beach(x, z), m = terraceMask(x, z); return m > 0 ? b + (T - b) * m : b; };
  return { coast, height, terraceMask, noise: n };
}

/**
 * Terrain vertex colour of the block (stucco on retaining-wall drops, paving with joints on the terrace, sea bed / wet
 * sand / dry sand by height). Shared by the block and the extended world (scenes/resort-extended.js).
 * H / terraceMask default to the block's; the extended world passes its own (the same inside the footprint).
 * Returns (x, z, y, detail = 1, drop?) -> linear [r, g, b]; detail (0..1) scales the fine colour noise; drop (optional)
 * is the largest height step to the four neighbours one grid cell away (computed from H when omitted).
 */
export function resortTerrainColor(shape, pal, lay, H = shape.height, terraceMask = shape.terraceMask) {
  const level = RESORT_DIMS.level, { dx, dz } = lay;
  const col = (k) => E.color(pal[k]);
  const sand = col('sand'), wetS = col('wetSand'), bedC = col('seabed'), deepC = col('deepBed'), pave = col('paving'), stucco = col('stucco');
  return (x, z, y, detail = 1, dropIn) => {
    const below = level - y, nn = shape.noise.value2(x * 22, z * 22) * detail;
    // a vertex next to the retaining-wall drop is stucco, so the whole wall face reads white
    const drop = dropIn ?? Math.max(Math.abs(H(x + dx, z) - y), Math.abs(H(x - dx, z) - y), Math.abs(H(x, z + dz) - y), Math.abs(H(x, z - dz) - y));
    const tm = terraceMask(x, z);
    let c;
    if (drop > 0.04 && (tm > 0.001 || y > level + 0.07)) c = stucco;
    else if (tm > 0.5) {
      // large pavers: a faint joint every ~0.115
      const px = Math.abs(((x + 4) / 0.115) % 1 - 0.5), pz = Math.abs(((z + 4) / 0.115) % 1 - 0.5);
      const joint = Math.max(px, pz) > 0.47 ? 0.93 : 1;
      c = pave.map((v) => v * joint * (1 + 0.025 * shape.noise.value2(Math.floor((x + 4) / 0.115) * 3.1, Math.floor((z + 4) / 0.115) * 5.3)));
    } else if (below > 0.01) c = mix3(mix3(wetS, bedC, cl((below - 0.01) / 0.05)), deepC, cl((below - 0.06) / 0.2));
    else if (below > -0.02) c = mix3(wetS, sand, cl((-below + 0.01) / 0.03));
    else c = sand;
    const v = 1 + 0.045 * nn;
    return [c[0] * v, c[1] * v, c[2] * v];
  };
}

/** Pool basin (inward-facing tiled walls + floor) for the rect {x0, x1, z0, z1}, coping-free, top at T, floor at Tf. */
export function buildBasin(rect, T, Tf, pal) {
  const tile = E.color(pal.tile), tileW = E.color(pal.tileWall);
  const BP = [], BN = [], BU = [], BC = [], BI = [];
  const quad = (a, b, c, d, n, cc) => {
    const s = BP.length / 3;
    for (const p of [a, b, c, d]) { BP.push(...p); BN.push(...n); BU.push(0, 0); BC.push(...cc); }
    BI.push(s, s + 1, s + 2, s, s + 2, s + 3);
    orient(BP, BI, () => n);
  };
  const { x0, x1, z0, z1 } = rect;
  quad([x0, Tf, z0], [x1, Tf, z0], [x1, Tf, z1], [x0, Tf, z1], [0, 1, 0], tile);
  quad([x0, Tf, z0], [x1, Tf, z0], [x1, T, z0], [x0, T, z0], [0, 0, 1], tileW);    // back wall faces +z
  quad([x0, Tf, z1], [x1, Tf, z1], [x1, T, z1], [x0, T, z1], [0, 0, -1], tileW);   // seaward wall faces -z
  quad([x0, Tf, z0], [x0, Tf, z1], [x0, T, z1], [x0, T, z0], [1, 0, 0], tileW);    // left wall faces +x
  quad([x1, Tf, z0], [x1, Tf, z1], [x1, T, z1], [x1, T, z0], [-1, 0, 0], tileW);   // right wall faces -x
  return rawMesh(BP, BN, BU, BC, BI);
}

function buildGround(shape, pal, lay, parts = {}) {
  const D = RESORT_DIMS, N = D.n, level = D.level, base = D.base;
  const { hw, hd, r, dx, dz, pool } = lay;
  const H = shape.height;
  const col = (k) => E.color(pal[k]);

  const gx = [], gz = [];
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) { const [x, z] = rrProject(-hw + i * dx, -hd + j * dz, hw, hd, r); gx.push(x); gz.push(z); }
  const ring = [];
  for (let i = 0; i <= N; i++) ring.push(i);
  for (let j = 1; j <= N; j++) ring.push(j * (N + 1) + N);
  for (let i = N - 1; i >= 0; i--) ring.push(N * (N + 1) + i);
  for (let j = N - 1; j >= 1; j--) ring.push(j * (N + 1));
  const quads = (skipPool) => {
    const I = [];
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      if (skipPool && i >= pool.i0 && i < pool.i1 && j >= pool.j0 && j < pool.j1) continue;
      const q = j * (N + 1) + i; I.push(q, q + 1, q + N + 2, q, q + N + 2, q + N + 1);
    }
    return I;
  };

  // terrain surface (slab-local, y from the slab bottom), with the pool cut out exactly on grid lines
  const color = resortTerrainColor(shape, pal, lay);
  const TP = [], TN = [], TU = [], TC = [];
  const e = dx * 0.7;
  for (let k = 0; k < gx.length; k++) {
    const x = gx[k], z = gz[k], y = H(x, z);
    const nrm = V.norm([-(H(x + e, z) - H(x - e, z)) / (2 * e), 1, -(H(x, z + e) - H(x, z - e)) / (2 * e)]);
    TP.push(x, y, z); TN.push(...nrm); TU.push((x + hw) / (2 * hw), (z + hd) / (2 * hd));
    TC.push(...color(x, z, y));
  }
  const TI = quads(true);
  orient(TP, TI, () => [0, 1, 0]);
  const terrain = rawMesh(TP, TN, TU, TC, TI);

  // block sides: a plain clean cut (no strata), stone under the terrace, sand elsewhere; bottom cap
  const cutS = col('cut'), cutT = col('cutStone');
  const SP = [], SN = [], SU = [], SC = [], SI = [];
  const R = ring.length, ROWS = 8;
  for (let k = 0; k < R; k++) {
    const q = ring[k], x = gx[q], z = gz[q], nrm = rrNormal(x, z, hw, hd, r), top = H(x, z);
    const surf = [TC[q * 3], TC[q * 3 + 1], TC[q * 3 + 2]], cc = mix3(cutS, cutT, shape.terraceMask(x, z));
    for (let j = 0; j <= ROWS; j++) {
      const y = top * (1 - j / ROWS), g = (0.9 + 0.1 * y / Math.max(top, 1e-3)) * (1 + 0.03 * shape.noise.value2(x * 40 + z * 31, y * 55));
      SP.push(x, y, z); SN.push(...nrm); SU.push(k / R, y / top);
      SC.push(...mix3(surf, [cc[0] * g, cc[1] * g, cc[2] * g], cl((top - y) / 0.02)));
    }
  }
  const RS = ROWS + 1;
  for (let k = 0; k < R; k++) { const a = k * RS, b = ((k + 1) % R) * RS; for (let j = 0; j < ROWS; j++) SI.push(a + j, a + j + 1, b + j + 1, a + j, b + j + 1, b + j); }
  orient(SP, SI, (a, b, c) => [SN[a * 3] + SN[b * 3] + SN[c * 3], 0, SN[a * 3 + 2] + SN[b * 3 + 2] + SN[c * 3 + 2]]);
  const capStart = SP.length / 3, capI = [], capC = cutS.map((v) => v * 0.6);
  SP.push(0, 0, 0); SN.push(0, -1, 0); SU.push(0.5, 0.5); SC.push(...capC);
  for (let k = 0; k < R; k++) { const q = ring[k]; SP.push(gx[q], 0, gz[q]); SN.push(0, -1, 0); SU.push(0, 0); SC.push(...capC); }
  for (let k = 0; k < R; k++) capI.push(capStart, capStart + 1 + k, capStart + 1 + ((k + 1) % R));
  orient(SP, capI, () => [0, -1, 0]);
  SI.push(...capI);
  const skirt = rawMesh(SP, SN, SU, SC, SI);

  // pool basin: inward-facing walls + floor, exactly on the cut-out grid lines
  const T = D.terrace, Tf = T - D.pool.depth;
  const basin = buildBasin(pool, T, Tf, pal);
  const { x0, x1, z0, z1 } = pool;
  if (parts.skirt === false && parts.water === false) return { terrain, skirt: null, basin, water: null };

  // water (world coordinates). colour.x = kind (0 sea top, 1 sea glass side, 2 pool top), colour.y = signed bed depth
  const wl = base + level;
  const WP = [], WN = [], WU = [], WC = [];
  for (let k = 0; k < gx.length; k++) {
    WP.push(gx[k], wl, gz[k]); WN.push(0, 1, 0); WU.push(0, 0);
    WC.push(0, Math.max(-0.05, Math.min(1, level - H(gx[k], gz[k]))), 0);
  }
  const WI = quads(false);
  orient(WP, WI, () => [0, 1, 0]);
  const wallStart = WP.length / 3, wallI = [];
  for (let k = 0; k < R; k++) {
    const q = ring[k], x = gx[q], z = gz[q], nrm = rrNormal(x, z, hw, hd, r);
    WP.push(x, wl, z, x, base + Math.min(H(x, z), level), z); WN.push(...nrm, ...nrm); WU.push(0, 0, 0, 0); WC.push(1, 0, 0, 1, 0, 0);
  }
  for (let k = 0; k < R; k++) { const a = wallStart + k * 2, b = wallStart + ((k + 1) % R) * 2; wallI.push(a, a + 1, b + 1, a, b + 1, b); }
  orient(WP, wallI, (a, b, c) => [WN[a * 3] + WN[b * 3] + WN[c * 3], 0, WN[a * 3 + 2] + WN[b * 3 + 2] + WN[c * 3 + 2]]);
  WI.push(...wallI);
  // pool surface: a fine flat grid (flush with the seaward edge: the infinity edge)
  const pl = base + T - D.pool.drop, PX = 32, PZ = 10, pStart = WP.length / 3, poolI = [];
  for (let j = 0; j <= PZ; j++) for (let i = 0; i <= PX; i++) {
    WP.push(x0 + (x1 - x0) * i / PX, pl, z0 + (z1 - z0) * j / PZ); WN.push(0, 1, 0); WU.push(0, 0); WC.push(2, 1, 0);
  }
  for (let j = 0; j < PZ; j++) for (let i = 0; i < PX; i++) { const q = pStart + j * (PX + 1) + i; poolI.push(q, q + 1, q + PX + 2, q, q + PX + 2, q + PX + 1); }
  orient(WP, poolI, () => [0, 1, 0]);
  WI.push(...poolI);
  const water = rawMesh(WP, WN, WU, WC, WI);
  return { terrain, skirt, basin, water };
}

// ───────────────────────────── props ─────────────────────────────
function buildVilla(lay) {
  const D = RESORT_DIMS, T = D.terrace, { pool } = lay;
  const walls = [], roof = [], glass = [], frames = [], wood = [];
  const mx = -0.52, mz = -0.86, mw = 0.78, mh = 0.24, md = 0.34;
  walls.push(place(box(mw, mh, md, 0.01, 3), [mx, T + mh / 2, mz]));
  roof.push(place(box(mw + 0.07, 0.022, md + 0.08, 0.004, 2), [mx, T + mh + 0.011, mz + 0.02]));
  const ux = -0.70, uz = -0.90, uw = 0.36, uh = 0.15, ud = 0.26, uy = T + mh + 0.022;
  walls.push(place(box(uw, uh, ud, 0.008, 3), [ux, uy + uh / 2, uz]));
  roof.push(place(box(uw + 0.05, 0.02, ud + 0.06, 0.004, 2), [ux, uy + uh + 0.01, uz + 0.015]));
  // ground floor: wide sliding glass on the front (faces the pool and the sea), with slim frames
  const fz = mz + md / 2, gw = 0.50, gh = 0.175, gx = mx + 0.08, gy = T + 0.012 + gh / 2;
  glass.push(place(box(gw, gh, 0.006, 0.001, 1), [gx, gy, fz + 0.001]));
  for (let k = 0; k <= 3; k++) frames.push(place(box(0.007, gh + 0.008, 0.01, 0.001, 1), [gx - gw / 2 + (gw * k) / 3, gy, fz + 0.003]));
  frames.push(place(box(gw + 0.007, 0.007, 0.01, 0.001, 1), [gx, gy + gh / 2 + 0.002, fz + 0.003]));
  // upper floor window + a tall side window on the +x face
  const ufz = uz + ud / 2, uwW = 0.22, uwH = 0.085, uwy = uy + 0.075;
  glass.push(place(box(uwW, uwH, 0.006, 0.001, 1), [ux + 0.03, uwy, ufz + 0.001]));
  frames.push(place(box(0.006, uwH + 0.006, 0.009, 0.001, 1), [ux + 0.03, uwy, ufz + 0.003]));
  const sx = mx + mw / 2;
  glass.push(place(box(0.006, 0.17, 0.11, 0.001, 1), [sx + 0.001, T + 0.012 + 0.085, mz - 0.02]));
  // timber deck between the house and the pool
  wood.push(place(box(0.64, 0.008, 0.15, 0.002, 1), [mx + 0.06, T + 0.004, fz + 0.09]));
  // pool coping on three sides (the seaward side is left open: water flush with the edge)
  const cw = 0.03, ch = 0.012, cy = T + ch / 2;
  const coping = [
    place(box(pool.x1 - pool.x0 + 2 * cw, ch, cw, 0.003, 2), [(pool.x0 + pool.x1) / 2, cy, pool.z0 - cw / 2]),
    place(box(cw, ch, pool.z1 - pool.z0, 0.003, 2), [pool.x0 - cw / 2, cy, (pool.z0 + pool.z1) / 2]),
    place(box(cw, ch, pool.z1 - pool.z0, 0.003, 2), [pool.x1 + cw / 2, cy, (pool.z0 + pool.z1) / 2]),
  ];
  return { walls: E.mergeMeshes(walls), roof: E.mergeMeshes(roof), glass: E.mergeMeshes(glass), frames: E.mergeMeshes(frames),
    wood: E.mergeMeshes(wood), coping: E.mergeMeshes(coping) };
}

// lounger in local space: length along +x (head end at -x, raised backrest), origin on the ground
function loungerParts() {
  const frame = [place(box(0.16, 0.01, 0.056, 0.003, 2), [0, 0.026, 0])];
  for (const lx of [-0.07, 0.07]) for (const lz of [-0.023, 0.023]) frame.push(place(box(0.007, 0.026, 0.007, 0.002, 1), [lx, 0.013, lz]));
  const cushion = [place(box(0.105, 0.012, 0.052, 0.005, 3), [0.026, 0.037, 0])];
  const a = -0.62, half = 0.032;
  cushion.push(place(box(2 * half, 0.012, 0.052, 0.005, 3), [-0.027 - half * Math.cos(-a), 0.039 + half * Math.sin(-a), 0], [0, 0, a]));
  frame.push(place(box(2 * half, 0.006, 0.05, 0.002, 1), [-0.027 - half * Math.cos(-a) + 0.004, 0.031 + half * Math.sin(-a), 0], [0, 0, a]));
  return { frame: E.mergeMeshes(frame), cushion: E.mergeMeshes(cushion) };
}

function parasolParts(pal) {
  const Rr = 0.13, top = 0.215, rim = 0.172;
  const pole = E.lathe([[0, -0.03], [0.0042, -0.03], [0.0042, -0.03], [0.0042, top + 0.01], [0.0042, top + 0.01], [0, top + 0.01]], { segments: 10 });
  const prof = [];
  for (let k = 0; k <= 10; k++) { const r = Rr * (1 - k / 10); prof.push([r, rim + (top - rim) * Math.pow(1 - r / Rr, 0.75)]); }
  const canopy = E.lathe(prof, { segments: 96 });
  // octagonal panels between ribs with a slight sag, alternating stripes
  const P = canopy.positions, C = canopy.colors, wedge = Math.PI / 4;
  const ca = E.color(pal.canopy), cs = E.color(pal.stripe);
  for (let i = 0; i < P.length; i += 3) {
    const x = P[i], z = P[i + 2], r = Math.hypot(x, z), a = Math.atan2(z, x) + Math.PI;
    const local = ((a % wedge) + wedge) % wedge - wedge / 2, f = Math.cos(wedge / 2) / Math.cos(local);
    P[i] = x * f; P[i + 2] = z * f;
    P[i + 1] -= 0.008 * (r / Rr) * Math.cos((local / (wedge / 2)) * Math.PI / 2);
    const c = Math.floor(a / wedge + 1e-4) % 2 ? cs : ca;
    C[i] = c[0]; C[i + 1] = c[1]; C[i + 2] = c[2];
  }
  E.computeNormals(canopy);
  const finial = place(E.icosphere({ radius: 0.007, detail: 1 }), [0, top + 0.012, 0]);
  return { pole, canopy, finial };
}

function frondMesh(L, droop, pal, rng) {
  const S = 22, A = [-1, -0.5, 0, 0.5, 1], W = L * 0.24;
  const rib = E.color(pal.frondRib), leaf = E.color(pal.frond), tip = E.color(pal.frondTip);
  const P = [], N = [], U = [], C = [], I = [];
  const ph = rng * 7;
  for (let s = 0; s <= S; s++) {
    const u = s / S, x = L * u * (1 - 0.12 * u), y = L * (0.3 * u - droop * u * u);
    const comb = 0.58 + 0.42 * Math.pow(Math.abs(Math.sin(u * Math.PI * 13 + ph)), 0.6);
    const w = W * Math.pow(Math.sin(Math.PI * Math.min(1, u * 1.04 + 0.03)), 0.8) * (u > 0.08 ? comb : 1);
    for (const a of A) {
      P.push(x, y - Math.abs(a) * w * 0.5, a * w); N.push(0, 1, 0); U.push(u, a);
      const c = mix3(mix3(rib, leaf, Math.min(1, Math.abs(a) * 1.6)), tip, Math.pow(u, 3) * 0.55);
      C.push(...c);
    }
  }
  for (let s = 0; s < S; s++) for (let k = 0; k < 4; k++) { const q = s * 5 + k; I.push(q, q + 1, q + 6, q, q + 6, q + 5); }
  const m = rawMesh(P, N, U, C, I);
  return E.computeNormals(m);
}

function buildPalm(pal, h, lean, dirA, seed) {
  const rng = E.makeNoise(seed * 17 + 5);
  const dir = [Math.cos(dirA), 0, Math.sin(dirA)];
  const pts = [];
  for (let k = 0; k <= 6; k++) { const t = k / 6, off = lean * h * Math.pow(t, 1.8); pts.push([dir[0] * off, h * t, dir[2] * off]); }
  const tr = E.color(pal.trunk), trD = E.color(pal.trunkDark);
  const trunk = E.loft(pts, {
    radius: (u) => 0.016 * (1 - 0.3 * u) + 0.012 * Math.pow(1 - u, 6), radialSegments: 12, segments: 40,
    color: (p) => mix3(tr, trD, Math.pow(0.5 + 0.5 * Math.sin(p[1] * 190), 3) * 0.8),
  });
  const topP = pts[pts.length - 1];
  const fronds = [];
  const outer = 8, inner = 4;
  for (let k = 0; k < outer + inner; k++) {
    const isIn = k >= outer, idx = isIn ? k - outer : k;
    const yaw = (idx / (isIn ? inner : outer)) * Math.PI * 2 + (isIn ? 0.4 : 0) + 0.25 * rng.value2(k * 3.1, 1.7);
    const tilt = isIn ? 0.55 + 0.15 * rng.value2(k, 9) : -0.05 + 0.2 * rng.value2(k, 4);
    const Lf = (isIn ? 0.16 : 0.25) * (1 + 0.1 * rng.value2(k, 2.2));
    const fm = frondMesh(Lf, isIn ? 0.35 : 0.85, pal, k + seed);
    fronds.push(E.transformMesh(fm, M4.multiply(M4.rotY(yaw), M4.rotZ(tilt))));
  }
  const hub = place(E.icosphere({ radius: 0.022, detail: 1, displace: (v) => 0.004 * rng.simplex3(v[0] * 4, v[1] * 4, v[2] * 4) }), [0, -0.006, 0]);
  const nuts = [];
  for (let k = 0; k < 3; k++) { const a = k * 2.1 + seed; nuts.push(place(E.icosphere({ radius: 0.011, detail: 1 }), [Math.cos(a) * 0.017, -0.022, Math.sin(a) * 0.017])); }
  return { trunk, crown: E.mergeMeshes(fronds), hub: E.mergeMeshes([hub, ...nuts]), top: topP };
}

// ───────────────────────────── water shader ─────────────────────────────
const WATER_WGSL = /* wgsl */`
struct ResortW {
  dims: vec4f,     // half width, half depth, corner radius, pool tile size
  origin: vec4f,   // centre x, block bottom y, centre z, sea level y
  pool: vec4f,     // pool rect x0, z0, x1, z1 (world)
  poolY: vec4f,    // pool water y, pool floor y, 0, 0
  deep: vec4f,     // sea colour kept after 1 unit (linear), absorption scale
  shallow: vec4f,  // in-scatter tint, refraction strength
  poolC: vec4f,    // pool colour kept after 1 unit (linear), absorption scale
  swell: vec4f,    // travel dir x, dir z, amplitude, speed
  foamC: vec4f,    // foam colour, caustic strength
};
@group(1) @binding(0) var<uniform> RW: ResortW;

fn rwHash21(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453); }
fn rwHash22(p: vec2f) -> vec2f {
  let q = vec2f(dot(p, vec2f(127.1, 311.7)), dot(p, vec2f(269.5, 183.3)));
  return fract(sin(q) * 43758.5453);
}
fn rwNoise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (vec2f(3.0) - 2.0 * f);
  let a = mix(rwHash21(i), rwHash21(i + vec2f(1.0, 0.0)), u.x);
  let b = mix(rwHash21(i + vec2f(0.0, 1.0)), rwHash21(i + vec2f(1.0, 1.0)), u.x);
  return mix(a, b, u.y);
}
// calm swell: height, d/dx, d/dz
fn rwSwell(p: vec2f, t: f32) -> vec3f {
  let dir = normalize(RW.swell.xy);
  let side = vec2f(-dir.y, dir.x);
  var dirs = array<vec2f, 3>(dir, normalize(dir + side * 0.35), normalize(dir - side * 0.5));
  var ks = array<f32, 3>(11.0, 19.0, 31.0);
  var am = array<f32, 3>(1.0, 0.45, 0.2);
  var h = 0.0;
  var gr = vec2f(0.0);
  for (var i = 0; i < 3; i++) {
    let k = ks[i];
    let d = dirs[i];
    let a = am[i] * RW.swell.z;
    let w = sqrt(k * 2.5) * RW.swell.w;
    let ph = dot(p, d) * k - t * w + f32(i) * 1.7;
    h += a * sin(ph);
    gr += a * k * cos(ph) * d;
  }
  return vec3f(h, gr);
}
fn rwFoamTex(p: vec2f, t: f32) -> f32 {
  let a = rwNoise(p * 34.0 + vec2f(t * 0.3, -t * 0.18));
  let b = rwNoise(p * 71.0 - vec2f(t * 0.22, t * 0.35));
  return a * 0.65 + b * 0.35;
}
// moving Voronoi edges (F2 - F1): thin bright network like caustics
fn rwCellEdge(p: vec2f, t: f32) -> f32 {
  let ip = floor(p);
  let fp = fract(p);
  var d1 = 8.0;
  var d2 = 8.0;
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) {
      let g = vec2f(f32(i), f32(j));
      let hh = rwHash22(ip + g);
      let o = vec2f(0.5) + 0.42 * sin(vec2f(t) * (vec2f(0.6) + 0.5 * hh.yx) + 6.2831853 * hh);
      let d = length(g + o - fp);
      if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) { d2 = d; }
    }
  }
  return d2 - d1;
}
fn rwCaustic(p: vec2f, t: f32) -> f32 {
  let a = rwCellEdge(p * 7.0, t * 0.8);
  let b = rwCellEdge(p * 9.5 + vec2f(3.1, 1.7), t * 1.1);
  return exp(-a * 9.0) * 0.6 + exp(-b * 11.0) * 0.4;
}

// 0 at the block's rounded-square rim, 1 a little inside: keeps the swelling top sealed to the glass sides
fn rwEdgeFade(pw: vec2f) -> f32 {
  let r = RW.dims.z;
  let q = abs(pw - RW.origin.xz) - (RW.dims.xy - vec2f(r));
  let sd = length(max(q, vec2f(0.0))) + min(max(q.x, q.y), 0.0) - r;
  return smoothstep(0.0, 0.06, -sd);
}

struct RVOut {
  @builtin(position) pos: vec4f,
  @location(0) wp: vec3f,
  @location(1) nrm: vec3f,
  @location(2) flags: vec2f,
};
@vertex fn vs_rwater(@location(0) p: vec3f, @location(1) n: vec3f, @location(2) uv: vec2f, @location(3) col: vec3f) -> RVOut {
  var o: RVOut;
  var w = p;
  if (col.x < 0.5) {
    let sw = rwSwell(p.xz, F.camPos.w);
    w.y = RW.origin.w + sw.x * sat(col.y * 8.0) * rwEdgeFade(p.xz);
  }
  o.wp = w;
  o.nrm = n;
  o.flags = col.xy;
  o.pos = F.viewProj * vec4f(w, 1.0);
  return o;
}

@fragment fn fs_rwater(v: RVOut) -> @location(0) vec4f {
  let t = F.camPos.w;
  let fc = v.pos.xy;
  let vpMax = F.viewport.xy - vec2f(1.0);
  let uv = fc * F.viewport.zw;
  let aspect = F.viewport.x * F.viewport.w;
  let kind = i32(v.flags.x + 0.5);
  let isWall = kind == 1;
  let isPool = kind == 2;
  let gap = v.flags.y;            // still-water depth above the bed at this point (sea)
  let swA = sat(gap * 8.0);

  // normal: swell + capillary ripples (sea), fine wind ripples (pool), outward (glass sides)
  var N = normalize(v.nrm);
  if (!isWall) {
    var g = vec2f(0.0);
    if (isPool) {
      let rp = v.wp.xz * 70.0;
      g = (vec2f(rwNoise(rp + vec2f(t * 0.6, t * 0.25)), rwNoise(rp * 1.4 + vec2f(3.1 - t * 0.3, 7.7 + t * 0.5))) - vec2f(0.5)) * 0.05;
    } else {
      let sw = rwSwell(v.wp.xz, t);
      g = sw.yz * swA * rwEdgeFade(v.wp.xz);
      let rp = v.wp.xz * 55.0;
      g += (vec2f(rwNoise(rp + vec2f(t * 0.9, t * 0.4)), rwNoise(rp * 1.3 + vec2f(5.2 - t * 0.3, 1.7 - t * 1.0))) - vec2f(0.5)) * 0.06 * swA;
    }
    N = normalize(vec3f(-g.x, 1.0, -g.y));
  }
  let Vd = normalize(F.camPos.xyz - v.wp);
  let nv = clamp(dot(N, Vd), 1e-3, 1.0);

  // thickness behind the surface (scene depth holds terrain, basin, props)
  let surfD = linDepth(v.pos.z);
  let d0 = opaqueDepthAt(fc);
  let thick0 = max(linDepth(d0) - surfD, 0.0);

  // screen-space refraction; fall back when the refracted sample is in front of the water or left the water body
  let Nv = (F.view * vec4f(N, 0.0)).xyz;
  let kref = RW.shallow.w * 0.05 * sat(thick0 * 3.0);
  var ruv = uv + vec2f(-Nv.x / aspect, Nv.y) * kref;
  var dr = opaqueDepthAt(clamp(ruv * F.viewport.xy, vec2f(0.0), vpMax));
  if (linDepth(dr) < surfD) { ruv = uv; dr = d0; }
  var hp = F.invViewProj * vec4f(vec2f(ruv.x * 2.0 - 1.0, 1.0 - ruv.y * 2.0), dr, 1.0);
  var fp = hp.xyz / hp.w;
  let wlev = select(RW.origin.w, RW.poolY.x, isPool);
  var escaped = any(abs(fp.xz - RW.origin.xz) > RW.dims.xy + vec2f(0.01)) || fp.y < RW.origin.y - 0.005;
  if (isPool) {
    escaped = escaped || any(fp.xz < RW.pool.xy - vec2f(0.004)) || any(fp.xz > RW.pool.zw + vec2f(0.004)) || fp.y > wlev;
  }
  if (escaped) {
    ruv = uv; dr = d0;
    hp = F.invViewProj * vec4f(vec2f(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0), d0, 1.0);
    fp = hp.xyz / hp.w;
  }
  var bg = sampleOpaque(ruv);

  // pool: mosaic tile grout and per-tile shade on the floor and walls seen through the water
  let inPool = all(fp.xz > RW.pool.xy - vec2f(0.004)) && all(fp.xz < RW.pool.zw + vec2f(0.004));
  if (isPool && inPool) {
    let tile = RW.dims.w;
    let q = fp - vec3f(RW.pool.x, RW.poolY.y, RW.pool.y);
    let onFloor = fp.y < RW.poolY.y + 0.003;
    let onWX = min(abs(fp.x - RW.pool.x), abs(fp.x - RW.pool.z)) < 0.003;
    let onWZ = min(abs(fp.z - RW.pool.y), abs(fp.z - RW.pool.w)) < 0.003;
    let tq = abs(fract(q / tile + vec3f(0.5)) - vec3f(0.5)) * tile;
    var dl = 1.0;
    if (!onWX) { dl = min(dl, tq.x); }
    if (!onFloor) { dl = min(dl, tq.y); }
    if (!onWZ) { dl = min(dl, tq.z); }
    let grout = 1.0 - smoothstep(0.0009, 0.0024, dl);
    let cid = floor(q / tile);
    let tv = rwHash21(cid.xz + vec2f(cid.y * 7.31, cid.y * 3.17));
    bg *= (1.0 - 0.3 * grout) * (0.965 + 0.07 * tv);
  }

  // caustics on the floor, only where the key light reaches
  let L = normalize(F.sunDir.xyz);
  let dv = wlev - fp.y;
  var lit = all(abs(fp.xz - RW.origin.xz) < RW.dims.xy) && fp.y > RW.origin.y - 0.01;
  if (isPool) { lit = inPool; }
  if (lit && dv > 0.0) {
    let cp = fp.xz + L.xz * dv * 0.6;
    var ca = rwCaustic(cp * select(1.0, 1.6, isPool), t) * smoothstep(0.0, 0.02, dv);
    if (!isPool) { ca *= exp(-dv * 3.0); }
    let shF = shadowAt(fp, vec3f(0.0, 1.0, 0.0), fc);
    bg *= 1.0 + ca * RW.foamC.w * shF * sat(L.y) * select(1.0, 1.5, isPool);
  }

  // Beer-Lambert absorption along the path, plus a small tinted in-scatter (clear, never milky)
  let pathL = min(distance(v.wp, fp), 2.5);
  let dc = select(RW.deep, RW.poolC, isPool);
  let sigma = -log(max(dc.rgb, vec3f(0.002))) * dc.w;
  let T = exp(-sigma * pathL);
  let sh = shadowAt(v.wp, N, fc);
  let scat = RW.shallow.rgb * dc.rgb * (irradiance(vec3f(0.0, 1.0, 0.0)) * 0.12 + F.sunColor.rgb * 0.02 * mix(0.4, 1.0, sh));
  let body = bg * T + scat * (vec3f(1.0) - T);

  // Fresnel sky reflection + key-light glint (warm, low sun)
  let f0 = 0.02;
  let fr = f0 + (1.0 - f0) * pow(sat(1.0 - nv), 5.0);
  let R = reflect(-Vd, N);
  let refl = envColor(R, 0.05, 1.0) * F.ambient.w;
  let H = normalize(L + Vd);
  let nl = sat(dot(N, L));
  let nh = sat(dot(N, H));
  let vh = sat(dot(Vd, H));
  let a = 0.12 * 0.12;
  let spec = min(D_GGX(nh, a) * V_Smith(nv, nl, a) * (f0 + (1.0 - f0) * pow(1.0 - vh, 5.0)) * F.sunColor.rgb * nl * sh, vec3f(40.0));
  var c = body * (1.0 - fr) + refl * fr + spec;

  if (kind == 0) {
    // calm lapping line along the beach
    let lap = 0.5 + 0.5 * sin(t * 1.1 - gap * 70.0);
    let shore = 1.0 - smoothstep(0.0, 0.010 + 0.012 * lap, gap);
    let ft = rwFoamTex(v.wp.xz, t);
    let foam = sat(shore * (0.45 + 0.55 * ft)) * 0.8;
    let foamCol = RW.foamC.rgb * (irradiance(N) * 0.9 + F.sunColor.rgb * nl * sh * 0.3);
    c = mix(c, foamCol, foam);
    c = mix(sampleOpaque(uv), c, smoothstep(0.0, 0.004, gap));
  }
  if (isWall) {
    // crisp waterline on the glass side
    let rim = 1.0 - smoothstep(0.0, 0.004, RW.origin.w - v.wp.y);
    c += rim * (envColor(vec3f(0.0, 1.0, 0.0), 0.3, 1.0) * 0.22 * F.ambient.w + F.sunColor.rgb * 0.04);
  }
  return vec4f(fogMix(c, v.wp), 1.0);
}
`;

// ───────────────────────────── palette ─────────────────────────────
const toHex = (rgb) => '#' + rgb.map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')).join('');
const mixHex = (a, b, t) => { const x = E.hexToSrgb(a), y = E.hexToSrgb(b); return toHex(x.map((v, i) => v + (y[i] - v) * t)); };
const shadeHex = (a, k) => toHex(E.hexToSrgb(a).map((v) => v * k));
/** Fill unspecified keys from `sand` and `water`, so a two-key palette retints the whole diorama. */
export function derivePalette(p = {}) {
  const out = { ...RESORT_PALETTE, ...p };
  if (p.sand) {
    if (!p.wetSand) out.wetSand = shadeHex(p.sand, 0.76);
    if (!p.cut) out.cut = shadeHex(p.sand, 0.84);
    if (!p.seabed) out.seabed = mixHex(shadeHex(p.sand, 0.9), out.water, 0.12);
  }
  if (p.water) {
    if (!p.shallow) out.shallow = mixHex(p.water, '#FFFFFF', 0.12);
    if (!p.deepBed) out.deepBed = mixHex(shadeHex(p.water, 0.7), out.seabed, 0.5);
  }
  return out;
}

// ───────────────────────────── createResort ─────────────────────────────
/**
 * Build the resort diorama into `scene`.
 * opts: palette (partial RESORT_PALETTE; sand / water alone retint the rest), seed, floor (true), environment (true),
 *       autoUpdate (true), swell (amplitude, default 0.0025), caustics (1.1), refraction (1.0), absorption (1.9),
 *       sway (palm crown sway, default 1)
 *       extended (false): the same world without the block-only parts, for scenes/resort-extended.js — no floor /
 *         contact shadow, no cut faces or bottom cap, no glass sides; the terrain surface and both waters (sea and pool
 *         surface) are left to the caller (terrain: false, water: false by default in this mode) while the pool basin,
 *         villa, loungers, parasols and palms stay. Individual switches: floor, skirt, terrain, water.
 * Returns { update(t, dt), dispose(), items, ready, dims, shape, lay, pal, geo }.
 */
export function createResort(engine, scene, opts = {}) {
  const pal = derivePalette(opts.palette || {});
  const D = RESORT_DIMS, base = D.base, T = D.terrace;
  const lay = makeLayout();
  const shape = makeShape(opts.seed ?? 11, lay);
  const ext = !!opts.extended;
  const want = (k) => (opts[k] !== undefined ? opts[k] !== false : !ext);
  const geo = buildGround(shape, pal, lay, ext ? { skirt: want('skirt'), water: want('water') } : {});
  const items = [];
  const add = (m, mat, tr) => { const it = scene.add(m, mat, tr); items.push(it); return it; };
  const at = [0, base, 0];

  if (opts.environment !== false) scene.setEnvironment(RESORT_ENV);
  if (want('floor')) add(E.plane({ width: 240, depth: 240 }), { color: '#081426', roughness: 0.92, specular: 0.15, castShadow: false });
  if (want('terrain')) add(geo.terrain, { color: '#FFFFFF', roughness: 0.86 }, { position: at });
  if (want('skirt') && geo.skirt) add(geo.skirt, { color: '#FFFFFF', roughness: 0.9 }, { position: at });
  add(geo.basin, { color: '#FFFFFF', roughness: 0.35, clearcoat: 0.3, castShadow: false }, { position: at });

  // villa, deck, coping
  const villa = buildVilla(lay);
  add(villa.walls, { color: pal.stucco, roughness: 0.88 }, { position: at });
  add(villa.roof, { color: pal.stucco, roughness: 0.8 }, { position: at });
  add(villa.glass, { color: pal.glass, roughness: 0.05, clearcoat: 1, clearcoatRoughness: 0.03, emissive: '#FFB878', emissiveStrength: 0.12 }, { position: at });
  add(villa.frames, { color: pal.frame, roughness: 0.55 }, { position: at });
  add(villa.wood, { color: pal.wood, roughness: 0.7, clearcoat: 0.15 }, { position: at });
  add(villa.coping, { color: pal.paving, roughness: 0.75 }, { position: at });

  // loungers
  const lp = loungerParts();
  const lf = [], lc = [];
  for (const [x, z, fx, fz] of LOUNGERS) {
    const y = shape.height(x, z), yaw = Math.atan2(-fz, fx);
    const m = M4.trs([x, y, z], [0, yaw, 0], 1);
    lf.push(E.transformMesh(lp.frame, m)); lc.push(E.transformMesh(lp.cushion, m));
  }
  add(E.mergeMeshes(lf), { color: pal.wood, roughness: 0.62, clearcoat: 0.2 }, { position: at });
  add(E.mergeMeshes(lc), { color: pal.cushion, roughness: 0.9 }, { position: at });

  // parasols
  const pp = parasolParts(pal);
  const poles = [], canopies = [], finials = [];
  for (const [x, z, s] of PARASOLS) {
    const y = shape.height(x, z), m = M4.trs([x, y, z], [0.04 * Math.sin(s * 5), s * 1.7, 0.04 * Math.cos(s * 3)], 1);
    poles.push(E.transformMesh(pp.pole, m)); canopies.push(E.transformMesh(pp.canopy, m)); finials.push(E.transformMesh(pp.finial, m));
  }
  add(E.mergeMeshes(poles), { color: pal.wood, roughness: 0.6 }, { position: at });
  add(E.mergeMeshes(canopies), { color: '#FFFFFF', roughness: 0.78, doubleSided: true }, { position: at });
  add(E.mergeMeshes(finials), { color: pal.wood, roughness: 0.5 }, { position: at });

  // palms (crowns sway gently around the trunk top)
  const crowns = [];
  for (const [x, z, h, lean, dirA, seed] of PALMS) {
    const p = buildPalm(pal, h, lean, dirA, seed), y = shape.height(x, z) - 0.01;
    add(p.trunk, { color: '#FFFFFF', roughness: 0.85 }, { position: [x, base + y, z] });
    const top = [x + p.top[0], base + y + p.top[1], z + p.top[2]];
    const yaw0 = seed * 0.9;
    const cr = add(p.crown, { color: '#FFFFFF', roughness: 0.62, doubleSided: true }, { position: top, rotation: [0, yaw0, 0] });
    const hub = add(p.hub, { color: '#5E5236', roughness: 0.7 }, { position: top, rotation: [0, yaw0, 0] });
    crowns.push({ items: [cr, hub], yaw0, ph: seed * 1.3 });
  }

  // ── water GPU resources ──
  const dev = engine.device;
  const ubuf = dev.createBuffer({ label: 'resort-water', size: 144, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const deep = E.color(pal.water), shal = E.color(pal.shallow), poolC = E.color(pal.pool), foamC = E.color(pal.foam);
  const sdir = V.norm([-0.45, 0, -0.9]);
  const pool = lay.pool;
  dev.queue.writeBuffer(ubuf, 0, new Float32Array([
    lay.hw, lay.hd, lay.r, D.pool.tile,
    0, base, 0, base + D.level,
    pool.x0, pool.z0, pool.x1, pool.z1,
    base + T - D.pool.drop, base + T - D.pool.depth, 0, 0,
    deep[0], deep[1], deep[2], opts.absorption ?? 1.9,
    shal[0], shal[1], shal[2], opts.refraction ?? 1.0,
    poolC[0], poolC[1], poolC[2], 0.9,
    sdir[0], sdir[2], opts.swell ?? 0.0025, 0.8,
    foamC[0], foamC[1], foamC[2], opts.caustics ?? 1.1,
  ]));
  const layout1 = dev.createBindGroupLayout({ label: 'resort-water', entries: [
    { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } }] });
  const bg1 = dev.createBindGroup({ layout: layout1, entries: [{ binding: 0, resource: { buffer: ubuf } }] });

  let pipe = null, disposed = false;
  const report = (m) => { E.gpuErrors.push('resort: ' + m); console.error('[resort] ' + m); };
  const drawWater = want('water') && !!geo.water;
  const ready = (async () => {
    if (!drawWater) return true;   // extended mode: the caller draws sea and pool
    const code = E.WGSL.frame + E.WGSL.trans + WATER_WGSL;
    const mod = dev.createShaderModule({ label: 'resort-water', code });
    const info = await mod.getCompilationInfo();
    let bad = false;
    for (const m of info.messages) { const s = `wgsl ${m.type} L${m.lineNum}:${m.linePos} ${m.message}`; if (m.type === 'error') { bad = true; report(s); } else console.warn('[resort] ' + s); }
    if (bad) return false;
    dev.pushErrorScope('validation');
    let p = null;
    try {
      p = await dev.createRenderPipelineAsync({
        label: 'resort-water',
        layout: dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.frame, layout1, engine.layouts.trans] }),
        vertex: { module: mod, entryPoint: 'vs_rwater', buffers: [E.VERTEX_LAYOUT] },
        fragment: { module: mod, entryPoint: 'fs_rwater', targets: [{ format: engine.formats.color }] },
        primitive: { cullMode: 'back' },
        depthStencil: { format: engine.formats.depth, depthWriteEnabled: false, depthCompare: 'less' },
        multisample: { count: engine.formats.sampleCount },
      });
    } catch (e) { report('pipeline ' + (e.message || e)); }
    const err = await dev.popErrorScope();
    if (err) { report('pipeline ' + err.message); return false; }
    if (!p || disposed) return false;
    pipe = p; scene.changed();
    return true;
  })();

  const prevTrans = scene.onTransparent;
  const onTransparent = (ctx) => {
    if (prevTrans) prevTrans(ctx);
    if (!pipe || !drawWater) return;
    const p = ctx.pass, g = engine.upload(geo.water);
    p.setPipeline(pipe);
    p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, bg1); p.setBindGroup(2, ctx.bindGroups.trans);
    p.setVertexBuffer(0, g.vb); p.setIndexBuffer(g.ib, 'uint32'); p.drawIndexed(g.count);
  };
  if (drawWater) scene.onTransparent = onTransparent;

  // ── per-frame: gentle palm sway (water animates from frame time on the GPU) ──
  const sway = opts.sway ?? 1;
  let lastT = null;
  const update = (t) => {
    if (disposed || t === lastT) return;
    lastT = t;
    for (const c of crowns) {
      const rx = sway * 0.035 * Math.sin(t * 0.8 + c.ph) + sway * 0.012 * Math.sin(t * 2.1 + c.ph * 2);
      const rz = sway * 0.03 * Math.sin(t * 0.63 + c.ph * 1.7);
      for (const it of c.items) it.rotation = [rx, c.yaw0 + sway * 0.02 * Math.sin(t * 0.5 + c.ph), rz];
    }
  };
  const prevUpdate = scene.update;
  if (opts.autoUpdate !== false) scene.update = (t, dt) => { if (prevUpdate) prevUpdate(t, dt); update(t, dt); };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    for (const it of items) scene.remove(it);
    if (scene.onTransparent === onTransparent) scene.onTransparent = prevTrans || null;
    if (opts.autoUpdate !== false) scene.update = prevUpdate || null;
    ubuf.destroy();
    scene.changed();
  };

  return { update, dispose, items, ready, dims: D, shape, lay, pal, geo };
}

/** Internals for offline checks (no GPU needed). */
export const _resortInternal = { makeLayout, makeShape, buildGround, buildVilla, buildPalm, parasolParts, loungerParts, WATER_WGSL, PALMS, PARASOLS, LOUNGERS, rrSdf };
