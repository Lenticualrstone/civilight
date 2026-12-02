// Civilight 3D prototype — "해안" WIDE: the coast world of scenes/coast.js extended to the horizon for the full-screen
// home background (no block, no cut faces, no glass walls).
//
// Rendered into a SQUARE viewport from a low "drone" camera standing just off a white-sand beach and looking out to sea:
//   • open sea to a crisp horizon (≈ 25 % from the top), clear turquoise shallows over rippled sand turning to cold deep
//     blue (Beer–Lambert absorption + blue in-scatter, never grey or milky), caustics on the sand and rocks,
//   • a curving beach entering at the lower right, the wooden pier running out from it through the centre column,
//     granite boulders in the shallows, a boulder headland with sea stacks jutting into the sea at mid-distance right,
//     more headlands receding into the haze, a far island on the left horizon,
//   • surf lines that follow the shoreline (a baked signed-distance field), breaking with foam, swash on the beach,
//     foam wrapping every rock, whitecaps, sun glitter on choppy exp-sine waves to the horizon.
// The cover (phone) screen shows only the centred 390/844 strip: pier, surf, shallows, boulders and the headland tip
// sit in it. The lower-left stays open, calm water (title text); the top band is a quiet sky.
//
// Geometry: everything is built for the camera (use mode 'tilt'):
//   • one terrain heightfield (sea floor + beach + hills) on a frustum-shaped grid with angle-uniform rows (constant
//     pixel density from the bottom edge to the horizon),
//   • one sea surface grid (same idea, coarser) displaced in the vertex shader; the fine waves are per-pixel normals,
//   • granite boulders: smooth displaced icospheres (detail 4–6 by on-screen size) with grooves, joints and lumps,
//   • the pier: planks, stringers and posts.
// Per-pixel detail in WGSL: sand grain + wave / wind ripples + wet sand darkening and sheen + swash film, seagrass,
// granite speckle / streaks / lichen / black wet band, wood grain, foam texture, caustics, haze.
//
//   import { createCoastWide } from './scenes/coast-wide.js';
//   const w = createCoastWide(engine, scene, { seed: 7 });
//   const cam = new E.OrbitCamera({ ...w.camera, mode: 'tilt', tiltDeg: 1.5 });
//   const vp = engine.addViewport({ element, scene, camera: cam, ...w.viewport });
//   w.onPointer(pointerEvent, vp)   // press on water → ripple + splash, drag → wake (as the block)
//   w.dispose();
//
// createCoastWide chains scene.update / onOpaque / onShadow / onTransparent (restored by dispose) unless
// opts.autoUpdate === false (then call w.update(t, dt) yourself). The sea animates while the viewport renders.

import * as E from '../engine.js';
import { derivePalette, _coastInternal as CI } from './coast.js';
import { createVegetation } from './vegetation.js';

const V = E.vec3;
const cl = (x) => Math.max(0, Math.min(1, x));
const sm = (a, b, x) => { const t = cl((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;

// ───────────────────────────── layout (world units: the block's scale, 1 unit ≈ 10 m; still water at y = 0) ─────────────────────────────
/** Recommended OrbitCamera options (square viewport, horizon ≈ 25 % from the top). Use mode 'tilt'. */
export const COAST_WIDE_CAMERA = { target: [0.05, 0, -6.6], yaw: 0, pitch: 0.2, distance: 6.75, fov: 44, near: 0.25, far: 3000 };
/** Recommended viewport extras (gentle grade). */
export const COAST_WIDE_VIEWPORT = { grade: { saturation: 1.04, contrast: 1.03, vignette: 0.1, warmth: 0.02 } };

export const COAST_WIDE_PALETTE = {
  sand: '#DED1B5',       // dry coral sand
  grass: '#A4A15A',      // headland turf
  rock: '#C2B09C',       // granite (pinkish grey)
  wood: '#8E7458', post: '#5E4A38',
  absorb: [2.6, 0.52, 0.2],   // absorption per unit (≈10 m): red goes first → turquoise shallows, blue deep
  deep: '#0B3E78',       // blue in-scatter of deep water (cold deep blue)
  crest: '#2FC7B8',      // turquoise light through thin wave crests
  foam: '#F4F7F6',
};
export const COAST_WIDE_SKY = { zenith: '#2463B4', horizon: '#AFCFE6', glow: '#FFE6C2', glowStrength: 0.32, haze: 0.003, clouds: 0.8 };
export const COAST_WIDE_ENV = {
  skyTop: '#4A86C8', skyHorizon: '#BFD7E6', ground: '#E2CFA8',
  sunDir: V.norm([0.050, 0.309, -0.950]), sunColor: '#FFEBD0', sunIntensity: 5.0,
  ambient: 1.15, softbox: 0, fog: 0,
};

// shoreline x = S(z) (z decreasing away from the camera; land is x > S(z)): beach, headland nose (-13), bays, far coast
export const COAST_WIDE_SHORE = [[-0.4, 6], [0.05, 0.5], [0.3, -1.6], [0.52, -2.8], [0.95, -4.1], [1.62, -5.45], [2.4, -6.75], [2.86, -8.0],
  [2.62, -9.35], [1.95, -10.65], [1.3, -11.95], [1.06, -13.1], [1.42, -14.1], [2.6, -14.95], [3.9, -16.2], [4.6, -18.4], [5.0, -21],
  [6.3, -24.5], [6.0, -28], [7.2, -32], [9.4, -37], [9.0, -44], [10.5, -52], [13.5, -62], [13, -75], [16, -95], [19, -125], [24, -170],
  [32, -250], [45, -400], [70, -800], [120, -2000], [200, -4000]];
// hills: cx, cz, rx, rz, height
const HILLS = [[4.7, -11.7, 2.0, 2.5, 0.78], [6.6, -16.2, 2.8, 3.2, 1.2], [4.4, -6.3, 1.7, 1.4, 0.2], [9.8, -26, 3.8, 5, 1.7],
  [12.8, -40, 5.5, 7, 2.5], [17.5, -62, 8, 10, 3.3], [25, -100, 13, 16, 5], [35, -160, 22, 24, 7.5], [52, -260, 38, 40, 11], [85, -500, 60, 80, 17]];
// islands far left: cx, cz, rx, rz, height
const ISLANDS = [[-52, -185, 16, 9, 4.6], [-33, -280, 10, 6, 2.6], [-80, -330, 22, 10, 6]];
// rocks placed by hand: x, z, radius, height scale, sink (× r·sy)
const NEAR_ROCKS = [[1.22, -4.5, 0.17, 0.75, 0.3], [1.47, -4.88, 0.27, 0.82, 0.32], [1.1, -5.08, 0.1, 0.7, 0.3], [0.74, -3.86, 0.07, 0.75, 0.3],
  [1.8, -5.28, 0.15, 0.75, 0.3], [1.66, -4.55, 0.09, 0.7, 0.3], [-0.98, -7.35, 0.13, 0.62, 0.3], [-0.74, -7.62, 0.07, 0.65, 0.3],
  [0.45, -13.35, 0.27, -0.36, 0], [-0.02, -14.15, 0.19, -0.26, 0], [0.66, -12.62, 0.15, -0.2, 0], [0.12, -12.95, 0.09, -0.1, 0]];   // sy < 0: sea stack, -sy = top above water
// pier: root on the beach → end in the bay
export const COAST_WIDE_PIER = { root: [0.64, -2.32], end: [-0.52, -6.55], deck: 0.088, width: 0.24 };

// field texture (bed height, shore distance, rock distances) covering the near / middle coast
const FIELD = { x0: -14, z0: -61.5, cell: 0.08, nx: 600, nz: 800 };

// ───────────────────────────── helpers ─────────────────────────────
/** 1-D squared Euclidean distance transform (Felzenszwalb). f, d: length n; v (int), zz (n + 1) scratch. */
function edt1(f, n, d, v, zz) {
  let k = 0; v[0] = 0; zz[0] = -1e20; zz[1] = 1e20;
  for (let q = 1; q < n; q++) {
    let s;
    for (;;) { const p = v[k]; s = ((f[q] + q * q) - (f[p] + p * p)) / (2 * q - 2 * p); if (s <= zz[k]) { k--; if (k < 0) { k = 0; break; } } else break; }
    k++; v[k] = q; zz[k] = s; zz[k + 1] = 1e20;
  }
  k = 0;
  for (let q = 0; q < n; q++) { while (zz[k + 1] < q) k++; const p = v[k]; d[q] = (q - p) * (q - p) + f[p]; }
}
/** Distance (in cells) from every cell to the nearest cell where mask is 1. */
function edt2(mask, nx, nz) {
  const INF = 1e20, out = new Float32Array(nx * nz), n = Math.max(nx, nz);
  const f = new Float64Array(n), d = new Float64Array(n), v = new Int32Array(n), zz = new Float64Array(n + 1);
  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < nz; j++) f[j] = mask[j * nx + i] ? 0 : INF;
    edt1(f, nz, d, v, zz);
    for (let j = 0; j < nz; j++) out[j * nx + i] = d[j];
  }
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) f[i] = out[j * nx + i];
    edt1(f, nx, d, v, zz);
    for (let i = 0; i < nx; i++) out[j * nx + i] = Math.sqrt(d[i]);
  }
  return out;
}
const _f32 = new Float32Array(1), _u32 = new Uint32Array(_f32.buffer);
function toHalf(val) {
  _f32[0] = val; const x = _u32[0];
  const s = (x >>> 16) & 0x8000, e = ((x >>> 23) & 0xff) - 112, m = x & 0x7fffff;
  if (e <= 0) return s;
  if (e >= 31) return s | 0x7bff;
  return s | ((e << 10) + ((m + 0x1000) >> 13));
}
function catmull(pts, step) {
  const out = [], n = pts.length;
  for (let i = 0; i < n - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(n - 1, i + 2)];
    const len = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]), per = Math.max(2, Math.ceil(len / step(p1[1])));
    for (let s = 0; s < per; s++) {
      const t = s / per, t2 = t * t, t3 = t2 * t;
      out.push([0, 1].map((k) => 0.5 * (2 * p1[k] + (-p0[k] + p2[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t3)));
    }
  }
  out.push(pts[n - 1].slice());
  return out;
}

// ───────────────────────────── world shape (pure, no GPU) ─────────────────────────────
function makeWorld(seed) {
  const n = E.makeNoise(seed), n2 = E.makeNoise(seed + 101);
  // shoreline as a function x = S(z)
  const raw = catmull(COAST_WIDE_SHORE, (z) => (z > -20 ? 0.04 : z > -70 ? 0.25 : 3));
  const SZ = [], SX = [];
  for (const [x, z] of raw) if (!SZ.length || z < SZ[SZ.length - 1] - 1e-6) { SZ.push(z); SX.push(x); }
  const S = (z) => {
    if (z >= SZ[0]) return SX[0] + (z - SZ[0]) * (SX[1] - SX[0]) / (SZ[1] - SZ[0]);
    const L = SZ.length - 1;
    if (z <= SZ[L]) return SX[L];
    let lo = 0, hi = L;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (SZ[m] > z) lo = m; else hi = m; }
    const t = (z - SZ[lo]) / (SZ[hi] - SZ[lo]);
    return SX[lo] + (SX[hi] - SX[lo]) * t;
  };
  const dS = (z) => (S(z + 0.05) - S(z - 0.05)) / 0.1;
  const perp = (x, z) => (S(z) - x) / Math.sqrt(1 + dS(z) ** 2);

  // signed distance to the shoreline on the field grid (EDT), exact-ish perpendicular distance near the line
  const { x0, z0, cell, nx, nz } = FIELD;
  const N = nx * nz, land = new Uint8Array(N), sea = new Uint8Array(N);
  for (let j = 0; j < nz; j++) { const z = z0 + (j + 0.5) * cell, sx = S(z); for (let i = 0; i < nx; i++) { const x = x0 + (i + 0.5) * cell; const l = x > sx ? 1 : 0; land[j * nx + i] = l; sea[j * nx + i] = 1 - l; } }
  const dL = edt2(land, nx, nz), dW = edt2(sea, nx, nz), s0 = new Float32Array(N);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const c = j * nx + i;
    let s = land[c] ? -(dW[c] - 0.5) * cell : (dL[c] - 0.5) * cell;
    if (Math.abs(s) < 0.35) s = perp(x0 + (i + 0.5) * cell, z0 + (j + 0.5) * cell);
    s0[c] = s;
  }
  const bil = (A, x, z) => {
    const gx = (x - x0) / cell - 0.5, gz = (z - z0) / cell - 0.5;
    const i = Math.floor(gx), j = Math.floor(gz);
    if (i < 0 || j < 0 || i >= nx - 1 || j >= nz - 1) return null;
    const fx = gx - i, fz = gz - j, c = j * nx + i;
    return (A[c] * (1 - fx) + A[c + 1] * fx) * (1 - fz) + (A[c + nx] * (1 - fx) + A[c + nx + 1] * fx) * fz;
  };
  const coastDist = (x, z) => { const v = bil(s0, x, z); return v === null ? perp(x, z) : v; };
  const rocky = (z) => Math.max(sm(-7.5, -8.5, z) * (1 - sm(-15.3, -16.6, z)), z < -19 ? 0.12 * cl(0.5 + 0.9 * Math.sin(z * 0.23 + 1.3)) * sm(-19, -22, z) : 0);
  const hills = (x, z) => {
    let h = 0;
    for (const [cx, cz, rx, rz, hh] of HILLS) { const q = ((x - cx) / rx) ** 2 + ((z - cz) / rz) ** 2; if (q < 9) h += hh * Math.exp(-q); }
    return h;
  };
  const islands = (x, z) => {
    let y = -1e9;
    for (const [cx, cz, rx, rz, hh] of ISLANDS) { const q = ((x - cx) / rx) ** 2 + ((z - cz) / rz) ** 2; if (q < 6) y = Math.max(y, hh * (Math.exp(-q) - 0.3) / 0.7); }
    return y;
  };
  /** terrain height (still water = 0) and the rocky-shore weight */
  const sample = (x, z) => {
    const rk = rocky(z);
    const w1 = n.fbm2(x * 0.5 + 3.1, z * 0.5 - 1.7, { octaves: 3 });
    const far = sm(14, 30, -z);
    const s = coastDist(x, z) + 0.16 * w1 * (1 - 0.6 * rk) * (1 - 0.7 * far);
    let y;
    if (s > 0) {
      let d = s < 2 ? 0.15 * s + 0.08 * s * s : 0.62 + 4.6 * (1 - Math.exp(-(s - 2) * 0.47 / 4.6));
      d *= 1 + 1.6 * rk * Math.exp(-s / 2.5);
      const w2 = n2.fbm2(x * 0.7 - 5.3, z * 0.7 + 2.2, { octaves: 3 });
      d += 0.07 * w2 * sm(0.3, 1.6, s) - 0.025 * Math.exp(-(((s - 1.25) / 0.32) ** 2)) * (1 - rk);
      y = -d;
    } else {
      const u = -s;
      const beach = 0.045 * u + 0.09 * sm(0.35, 1.5, u) + 0.07 * sm(1.3, 2.8, u) * (0.7 + 0.5 * w1);
      const rockP = 0.5 * (1 - Math.exp(-u / 0.42)) + 0.12 * u;
      const hl = hills(x, z);
      y = lerp(beach, rockP, rk * (1 - 0.6 * far)) + hl * sm(0.25, 1.6 + 9 * far, u) * (1 + 0.18 * (1 - far) * n2.fbm2(x * 0.4, z * 0.4, { octaves: 3 }) + 0.12 * far * n2.fbm2(x * 0.07, z * 0.07, { octaves: 3 }));
    }
    if (x < -15) y = Math.max(y, islands(x, z));
    return { y, rk, s };
  };
  const height = (x, z) => sample(x, z).y;
  return { n, S, dS, coastDist, rocky, sample, height };
}

// ───────────────────────────── frustum grids ─────────────────────────────
function camBasis(cam) {
  const p = cam.pitch, y = cam.yaw, d = cam.distance, t = cam.target;
  const eye = [t[0] + d * Math.cos(p) * Math.sin(y), t[1] + d * Math.sin(p), t[2] + d * Math.cos(p) * Math.cos(y)];
  const fwd = [-Math.sin(y), 0, -Math.cos(y)], right = [Math.cos(y), 0, -Math.sin(y)];
  return { eye, fwd, right };
}
/** Ground distances of grid rows: uniform in the angle below the horizon (finer near the horizon). */
function rowDistances(cam, eyeH, step, farStep, dmax) {
  const fovH = (cam.fov * Math.PI) / 360, margin = 0.07;
  const aBot = cam.pitch + fovH + margin, aTop = Math.atan(eyeH / dmax);
  const ds = [];
  for (let a = aBot; a > aTop; a -= a > 0.07 ? step : farStep) ds.push(eyeH / Math.tan(a));
  ds.push(dmax);
  return ds;
}
function gridPositions(cam, ds, cols, fn) {
  const { eye, fwd, right } = camBasis(cam);
  const tanH = Math.tan((cam.fov * Math.PI) / 360 + 0.07);
  const rows = ds.length - 1, NV = (rows + 1) * (cols + 1), P = new Float32Array(NV * 3);
  let k = 0;
  for (let j = 0; j <= rows; j++) {
    const d = ds[j], half = d * tanH + 0.3;
    for (let i = 0; i <= cols; i++, k++) {
      const l = -half + (2 * half * i) / cols;
      const x = eye[0] + fwd[0] * d + right[0] * l, z = eye[2] + fwd[2] * d + right[2] * l;
      P[k * 3] = x; P[k * 3 + 1] = fn ? fn(x, z, k) : 0; P[k * 3 + 2] = z;
    }
  }
  return { P, rows, cols, NV };
}
function gridIndices(rows, cols, P) {
  const I = new Uint32Array(rows * cols * 6);
  let t = 0;
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const a = j * (cols + 1) + i, b = a + 1, c = a + cols + 2, d = a + cols + 1;
    if (P && Math.abs(P[b * 3 + 1] - P[d * 3 + 1]) < Math.abs(P[a * 3 + 1] - P[c * 3 + 1])) { I[t++] = a; I[t++] = b; I[t++] = d; I[t++] = b; I[t++] = c; I[t++] = d; }
    else { I[t++] = a; I[t++] = b; I[t++] = c; I[t++] = a; I[t++] = c; I[t++] = d; }
  }
  CI.orient(P, I, () => [0, 1, 0]);
  return I;
}

function buildTerrain(world, cam) {
  const { eye } = camBasis(cam);
  const ds = rowDistances(cam, eye[1], 0.00092, 0.00022, 2600);
  const RK = [];
  const g = gridPositions(cam, ds, 900, (x, z) => { const s = world.sample(x, z); RK.push(s.rk); return s.y; });
  const { P, rows, cols, NV } = g;
  const NR = new Float32Array(NV * 3);
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) {
    const k0 = j * (cols + 1) + i;
    const kl = j * (cols + 1) + Math.max(0, i - 1), kr = j * (cols + 1) + Math.min(cols, i + 1);
    const kd = Math.max(0, j - 1) * (cols + 1) + i, ku = Math.min(rows, j + 1) * (cols + 1) + i;
    const ax = P[kr * 3] - P[kl * 3], ay = P[kr * 3 + 1] - P[kl * 3 + 1], az = P[kr * 3 + 2] - P[kl * 3 + 2];
    const bx = P[ku * 3] - P[kd * 3], by = P[ku * 3 + 1] - P[kd * 3 + 1], bz = P[ku * 3 + 2] - P[kd * 3 + 2];
    let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
    if (ny < 0) { nx = -nx; ny = -ny; nz = -nz; }
    const l = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
    NR[k0 * 3] = nx / l; NR[k0 * 3 + 1] = ny / l; NR[k0 * 3 + 2] = nz / l;
  }
  const U = new Float32Array(NV * 2), C = new Float32Array(NV * 3);
  for (let k = 0; k < NV; k++) { U[k * 2] = 1; C[k * 3] = RK[k]; }
  const I = gridIndices(rows, cols, P);
  return { mesh: CI.rawMesh(P, NR, U, C, I), rows, cols };
}

function buildSea(cam) {
  const { eye } = camBasis(cam);
  const ds = rowDistances(cam, eye[1], 0.0019, 0.0006, 3000);
  const { P, rows, cols, NV } = gridPositions(cam, ds, 520, null);
  const NR = new Float32Array(NV * 3), U = new Float32Array(NV * 2), C = new Float32Array(NV * 3);
  for (let k = 0; k < NV; k++) NR[k * 3 + 1] = 1;
  // uv.x = row spacing (world) so the vertex shader can fade waves the grid cannot carry
  for (let j = 0; j <= rows; j++) { const sp = ds[Math.min(rows, j + 1)] - ds[Math.max(0, j - 1)]; for (let i = 0; i <= cols; i++) U[(j * (cols + 1) + i) * 2] = sp * 0.5; }
  const I = gridIndices(rows, cols, P);
  return { mesh: CI.rawMesh(P, NR, U, C, I), rows, cols };
}

// ───────────────────────────── granite boulders ─────────────────────────────
const _ico = new Map();
function unitIco(detail) {
  if (_ico.has(detail)) return _ico.get(detail);
  const t = (1 + Math.sqrt(5)) / 2;
  const verts = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map(V.norm);
  let faces = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
  for (let d = 0; d < detail; d++) {
    const cache = new Map(), nf = [];
    const mid = (a, b) => { const k = a < b ? a * 1e6 + b : b * 1e6 + a; let v = cache.get(k); if (v === undefined) { v = verts.length; verts.push(V.norm(V.scale(V.add(verts[a], verts[b]), 0.5))); cache.set(k, v); } return v; };
    for (const [a, b, c] of faces) { const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a); nf.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]); }
    faces = nf;
  }
  const P = new Float32Array(verts.length * 3);
  verts.forEach((v, i) => P.set(v, i * 3));
  const I = new Uint32Array(faces.length * 3);
  faces.forEach((f, i) => {
    const [a, b, c] = f, g = V.cross(V.sub(verts[b], verts[a]), V.sub(verts[c], verts[a]));
    if (V.dot(g, verts[a]) < 0) I.set([a, c, b], i * 3); else I.set([a, b, c], i * 3);
  });
  const r = { P, I };
  _ico.set(detail, r);
  return r;
}
/** Radius multiplier of a granite boulder in unit direction v (shared by the mesh and the inside test). */
function boulderShape(rn, v, k) {
  const [x, y, z] = v, e = 2.7;
  const box = Math.pow(Math.abs(x) ** e + Math.abs(y) ** e + Math.abs(z) ** e, -1 / e) * 0.9;   // blocky-rounded tor
  const o = k * 7.31;
  const lump = 0.11 * rn.fbm3(x * 1.25 + o, y * 1.25 - o, z * 1.25, { octaves: 3 });
  const fine = 0.009 * rn.fbm3(x * 4.2 - o, y * 4.2, z * 4.2 + o, { octaves: 2 });
  // vertical fluting (rain runnels) on the upper half, a horizontal joint
  const ang = Math.atan2(z, x);
  const flute = Math.pow(0.5 + 0.5 * Math.sin(ang * (7 + (k % 4)) + 1.6 * rn.simplex3(x * 1.7 + o, y * 1.2, z * 1.7)), 3) * sm(-0.15, 0.55, y);
  const jy = 0.12 * Math.sin(k * 2.3), joint = Math.exp(-(((y - jy + 0.08 * x) / 0.035) ** 2));
  const bottom = y < -0.35 ? 1 - 0.12 * sm(-0.35, -0.9, y) : 1;
  const r = box * (1 + lump + fine - 0.03 * flute - 0.035 * joint * (k % 3 === 0 ? 1 : 0.35)) * bottom;
  return { r, cav: 0.03 * flute + 0.035 * joint + Math.max(0, -fine) };
}
function rockTransform(rk) {
  const { x, y, z, r, sy, ax, rot } = rk;
  return E.mat4.trs([x, y, z], [0, rot, 0], [r * ax, r * sy, r]);
}
function buildRock(rk, detail, rn) {
  const { P: UP, I } = unitIco(detail), nv = UP.length / 3;
  const P = new Float32Array(nv * 3), Nn = new Float32Array(nv * 3), U = new Float32Array(nv * 2), C = new Float32Array(nv * 3);
  const M = rockTransform(rk), cav = new Float32Array(nv);
  for (let i = 0; i < nv; i++) {
    const v = [UP[i * 3], UP[i * 3 + 1], UP[i * 3 + 2]], b = boulderShape(rn, v, rk.k);
    const p = E.mat4.transformPoint(M, [v[0] * b.r, v[1] * b.r, v[2] * b.r]);
    P.set(p, i * 3); cav[i] = b.cav;
  }
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], wx = P[c] - P[a], wy = P[c + 1] - P[a + 1], wz = P[c + 2] - P[a + 2];
    const gx = uy * wz - uz * wy, gy = uz * wx - ux * wz, gz = ux * wy - uy * wx;
    for (const q of [a, b, c]) { Nn[q] += gx; Nn[q + 1] += gy; Nn[q + 2] += gz; }
  }
  const tint = rk.tint;
  for (let i = 0; i < nv; i++) {
    const l = Math.hypot(Nn[i * 3], Nn[i * 3 + 1], Nn[i * 3 + 2]) || 1;
    Nn[i * 3] /= l; Nn[i * 3 + 1] /= l; Nn[i * 3 + 2] /= l;
    const ao = cl(1 - cav[i] * 7) * (0.72 + 0.28 * sm(-0.9, 0.2, Nn[i * 3 + 1]));
    U[i * 2] = ao; U[i * 2 + 1] = rk.k;
    C.set(tint, i * 3);
  }
  return { positions: P, normals: Nn, uvs: U, colors: C, indices: new Uint32Array(I) };
}
function mergeRaw(list) {
  let nv = 0, ni = 0;
  for (const m of list) { nv += m.positions.length / 3; ni += m.indices.length; }
  const P = new Float32Array(nv * 3), Nn = new Float32Array(nv * 3), U = new Float32Array(nv * 2), C = new Float32Array(nv * 3), I = new Uint32Array(ni);
  let ov = 0, oi = 0;
  for (const m of list) {
    P.set(m.positions, ov * 3); Nn.set(m.normals, ov * 3); U.set(m.uvs, ov * 2); C.set(m.colors, ov * 3);
    for (let k = 0; k < m.indices.length; k++) I[oi + k] = m.indices[k] + ov;
    ov += m.positions.length / 3; oi += m.indices.length;
  }
  const m = { positions: P, normals: Nn, uvs: U, colors: C, indices: I };
  m.bounds = E.computeBounds(P);
  return m;
}

function placeRocks(world, pal, seed) {
  const rnd = E.makeNoise(seed + 77).rand;
  const base = E.color(pal.rock);
  const tintOf = () => { const a = 0.86 + 0.24 * rnd(), w = (rnd() - 0.5) * 0.08; return [base[0] * a * (1 + w), base[1] * a, base[2] * a * (1 - w)]; };
  const rocks = [];
  const add = (x, z, r, sy, sink, ax = 0.9 + 0.35 * rnd()) => {
    let y;
    if (sy < 0) { const top = -sy, fl = world.height(x, z) - 0.05; sy = (top - fl) / (2 * r * 0.92); y = (top + fl) / 2; ax = 0.85 + 0.2 * rnd(); }
    else y = world.height(x, z) - sink * r * sy;
    rocks.push({ x, y, z, r, sy, ax, rot: rnd() * 6.283, k: rocks.length, tint: tintOf() });
  };
  for (const [x, z, r, sy, sink] of NEAR_ROCKS) add(x, z, r, sy, sink);
  // headland: a boulder apron straddling the waterline, bigger tors above it
  for (let z = -8.35; z > -15.6; z -= 0.24 + 0.22 * rnd()) {
    const sx = world.S(z), d = world.dS(z), l = Math.hypot(1, d), ns = [-1 / l, d / l];
    const off = -0.42 + 0.72 * rnd(), r = 0.2 + 0.34 * rnd() ** 1.5;
    add(sx + ns[0] * off, z + ns[1] * off, r, 0.62 + 0.3 * rnd(), 0.3);
    if (rnd() < 0.75) { const o2 = -(0.6 + 1.1 * rnd()), r2 = 0.34 + 0.42 * rnd(); add(sx + ns[0] * o2, z + ns[1] * o2, r2, 0.7 + 0.25 * rnd(), 0.28); }
    if (rnd() < 0.35) { const o3 = 0.25 + 0.35 * rnd(); add(sx + ns[0] * o3, z + ns[1] * o3, 0.08 + 0.1 * rnd(), 0.7, 0.3); }
  }
  // far headlands
  for (const [zc, cnt] of [[-24.5, 7], [-37, 7], [-52, 5]]) for (let q = 0; q < cnt; q++) {
    const z = zc + (q - cnt / 2) * 0.9 + rnd() * 0.4, sx = world.S(z), d = world.dS(z), l = Math.hypot(1, d), off = -0.5 + 0.8 * rnd();
    add(sx - off / l, z + d * off / l, 0.4 + 0.5 * rnd(), 0.75, 0.3);
  }
  return rocks;
}
/** Is (x, y, z) inside rock rk? (same shape function as the mesh) */
function rockInside(rk, rn, x, y, z) {
  const c = Math.cos(rk.rot), s = Math.sin(rk.rot);
  const dx = x - rk.x, dy = y - rk.y, dz = z - rk.z;
  const lx = (c * dx - s * dz) / (rk.r * rk.ax), lz = (s * dx + c * dz) / rk.r, ly = dy / (rk.r * rk.sy);
  const L = Math.hypot(lx, ly, lz);
  if (L > 1.45) return false;
  if (L < 0.6) return true;
  return L < boulderShape(rn, [lx / L, ly / L, lz / L], rk.k).r;
}

function buildRocks(rocks, rn, eye, pxScale) {
  const parts = [];
  for (const rk of rocks) {
    const dist = Math.hypot(rk.x - eye[0], rk.y - eye[1], rk.z - eye[2]);
    const px = (rk.r * Math.max(1, rk.sy) * pxScale) / dist;
    const detail = px > 150 ? 6 : px > 30 ? 5 : 4;
    rk.detail = detail;
    parts.push(buildRock(rk, detail, rn));
  }
  return mergeRaw(parts);
}

/** Bake the field texture: bed y, shore distance (sea +), distance to rock waterlines, distance to rock footprints. */
function bakeField(world, rocks, rn) {
  const { x0, z0, cell, nx, nz } = FIELD, N = nx * nz;
  const bed = new Float32Array(N), landM = new Uint8Array(N), seaM = new Uint8Array(N), rockW = new Uint8Array(N), rockG = new Uint8Array(N);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const c = j * nx + i, y = world.height(x0 + (i + 0.5) * cell, z0 + (j + 0.5) * cell);
    bed[c] = y; landM[c] = y > 0 ? 1 : 0;
  }
  for (const rk of rocks) {
    const R = rk.r * Math.max(rk.ax, 1) * 1.45;
    const i0 = Math.max(0, Math.floor((rk.x - R - x0) / cell)), i1 = Math.min(nx - 1, Math.ceil((rk.x + R - x0) / cell));
    const j0 = Math.max(0, Math.floor((rk.z - R - z0) / cell)), j1 = Math.min(nz - 1, Math.ceil((rk.z + R - z0) / cell));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const c = j * nx + i, x = x0 + (i + 0.5) * cell, z = z0 + (j + 0.5) * cell;
      if (rockInside(rk, rn, x, 0.0, z)) { rockW[c] = 1; landM[c] = 1; }
      if (rockInside(rk, rn, x, Math.max(bed[c], rk.y - rk.r * rk.sy) + 0.02, z)) rockG[c] = 1;
    }
  }
  for (let c = 0; c < N; c++) seaM[c] = 1 - landM[c];
  const dL = edt2(landM, nx, nz), dW = edt2(seaM, nx, nz), dRW = edt2(rockW, nx, nz), dRG = edt2(rockG, nx, nz);
  const sdf = new Float32Array(N), rockDist = new Float32Array(N);
  const tex = new Uint16Array(N * 4);
  for (let c = 0; c < N; c++) {
    const s = landM[c] ? -(dW[c] - 0.5) * cell : (dL[c] - 0.5) * cell;
    sdf[c] = s; rockDist[c] = dRW[c] * cell;
    tex[c * 4] = toHalf(Math.max(-30, Math.min(30, bed[c])));
    tex[c * 4 + 1] = toHalf(Math.max(-12, Math.min(12, s)));
    tex[c * 4 + 2] = toHalf(Math.min(12, dRW[c] * cell));
    tex[c * 4 + 3] = toHalf(Math.min(12, dRG[c] * cell));
  }
  // light smoothing of the shore distance (EDT steps are one cell)
  return { tex, sdf, rockDist, nx, nz };
}

// ───────────────────────────── pier ─────────────────────────────
function buildPier(world, pal) {
  const { root, end, deck, width } = COAST_WIDE_PIER;
  const dx = end[0] - root[0], dz = end[1] - root[1], len = Math.hypot(dx, dz);
  const dir = [dx / len, 0, dz / len], side = [-dir[2], 0, dir[0]];
  const rnd = E.makeNoise(911).rand;
  const frame = (sx, sy, sz, ox, oy, oz) => {   // local (x across, y up, z along) → world
    const t = [root[0] + side[0] * ox + dir[0] * oz, oy, root[1] + side[2] * ox + dir[2] * oz];
    return new Float32Array([side[0] * sx, 0, side[2] * sx, 0, 0, sy, 0, 0, dir[0] * sz, 0, dir[2] * sz, 0, t[0], t[1], t[2], 1]);
  };
  const parts = [];
  const push = (m, part, tint) => {
    const nv = m.positions.length / 3;
    for (let i = 0; i < nv; i++) { m.uvs[i * 2] = part; m.uvs[i * 2 + 1] = rnd(); m.colors.set(tint, i * 3); }
    parts.push(m);
  };
  const wood = E.color(pal.wood), postC = E.color(pal.post);
  const plank = E.roundedBox({ width, height: 0.016, depth: 0.052, radius: 0.005, segments: 3, inner: 1 });
  for (let k = 0; k * 0.06 + 0.03 < len; k++) {
    const a = 0.82 + 0.3 * rnd();
    const m = E.transformMesh(plank, frame(1, 1, 1, (rnd() - 0.5) * 0.008, deck, 0.03 + k * 0.06));
    push(m, 0, [wood[0] * a, wood[1] * a, wood[2] * a * (0.95 + 0.1 * rnd())]);
  }
  const beam = E.roundedBox({ width: 0.026, height: 0.03, depth: len, radius: 0.006, segments: 3, inner: 1 });
  for (const sx of [-0.085, 0.085]) push(E.transformMesh(beam, frame(1, 1, 1, sx, deck - 0.023, len / 2)), 2, postC.map((v) => v * 1.05));
  const post = E.lathe([[0, 0], [0.019, 0], [0.019, 0], [0.019, 1], [0.019, 1], [0.012, 1.0], [0, 1.0]], { segments: 18 });
  for (let k = 0; ; k++) {
    const oz = 0.16 + k * 0.42; if (oz > len - 0.02) break;
    for (const sx of [-0.1, 0.1]) {
      const px = root[0] + side[0] * sx + dir[0] * oz, pz = root[1] + side[2] * sx + dir[2] * oz;
      const y0 = world.height(px, pz) - 0.06, top = deck + 0.005;
      push(E.transformMesh(post, frame(1, top - y0, 1, sx, y0, oz)), 1, postC.map((v) => v * (0.9 + 0.2 * rnd())));
    }
  }
  // cross braces under the deck between post pairs
  const brace = E.roundedBox({ width: 0.2, height: 0.018, depth: 0.014, radius: 0.004, segments: 2, inner: 1 });
  for (let k = 0; ; k++) { const oz = 0.16 + k * 0.42; if (oz > len - 0.02) break; push(E.transformMesh(brace, frame(1, 1, 1, 0, deck - 0.045, oz)), 2, postC); }
  const m = mergeRaw(parts);
  for (let i = 0; i < m.positions.length / 3; i++) { /* keep */ }
  return { mesh: m, dir, side, len };
}

// ───────────────────────────── WGSL ─────────────────────────────
const COMMON_WGSL = /* wgsl */`
struct CoastW {
  field: vec4f,   // x0, z0, 1/width, 1/depth (field uv)
  sigma: vec4f,   // absorption per unit rgb, caustic strength
  deep: vec4f,    // deep in-scatter rgb, glitter strength
  crest: vec4f,   // crest tint rgb, wave amplitude
  zen: vec4f,     // sky zenith rgb, haze density
  hor: vec4f,     // sky horizon rgb, cloud amount
  glow: vec4f,    // sun-side glow rgb, strength
  wind: vec4f,    // wave travel dir x, z, surf period (s), surf wavelength
  pier: vec4f,    // pier dir x, z, debug view, detail
  sand: vec4f,    // dry sand albedo, 0
  grass: vec4f,   // grass albedo, 0
  foam: vec4f,    // foam rgb, 0
  rip: array<vec4f, 16>,   // x, z, start time, amplitude (0 = free)
};
@group(1) @binding(0) var<uniform> CW: CoastW;
@group(1) @binding(1) var fieldTex: texture_2d<f32>;
@group(1) @binding(2) var fieldSmp: sampler;

// r: bed y, g: shore distance (sea +), b: distance to rock waterline, a: distance to rock footprint
fn fieldAt(p: vec2f) -> vec4f {
  let uv = (p - CW.field.xy) * CW.field.zw;
  let f = textureSampleLevel(fieldTex, fieldSmp, uv, 0.0);
  let inside = all(uv > vec2f(0.002)) && all(uv < vec2f(0.998));
  return select(vec4f(-4.0, 9.0, 9.0, 9.0), f, inside);
}
fn cwHash(p: vec2i) -> f32 {
  var h = (bitcast<u32>(p.x) * 0x8da6b343u) ^ (bitcast<u32>(p.y) * 0xd8163841u);
  h = (h ^ (h >> 15u)) * 0x2c1b3c6du;
  h = (h ^ (h >> 12u)) * 0x297a2d39u;
  h = h ^ (h >> 15u);
  return f32(h) * (1.0 / 4294967296.0);
}
fn cwHash3(p: vec3i) -> f32 {
  var h = (bitcast<u32>(p.x) * 0x8da6b343u) ^ (bitcast<u32>(p.y) * 0xd8163841u) ^ (bitcast<u32>(p.z) * 0xcb1ab31fu);
  h = (h ^ (h >> 15u)) * 0x2c1b3c6du;
  h = (h ^ (h >> 12u)) * 0x297a2d39u;
  h = h ^ (h >> 15u);
  return f32(h) * (1.0 / 4294967296.0);
}
fn cwHash22(p: vec2i) -> vec2f { return vec2f(cwHash(p), cwHash(p + vec2i(1013, 7919))); }
// value noise with analytic derivatives: (value 0..1, d/dx, d/dy)
fn vn2(p: vec2f) -> vec3f {
  let i = vec2i(floor(p));
  let f = fract(p);
  let u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  let du = 30.0 * f * f * (f * (f - 2.0) + 1.0);
  let a = cwHash(i);
  let b = cwHash(i + vec2i(1, 0));
  let c = cwHash(i + vec2i(0, 1));
  let d = cwHash(i + vec2i(1, 1));
  let k1 = b - a; let k2 = c - a; let k4 = a - b - c + d;
  return vec3f(a + k1 * u.x + k2 * u.y + k4 * u.x * u.y, du * (vec2f(k1, k2) + k4 * u.yx));
}
// fbm (value -0.5..0.5 summed) with gradient; octaves fade out where the pixel footprint fw is too large
fn fbm2d(p: vec2f, oct: i32, fw: f32) -> vec3f {
  var s = vec3f(0.0);
  var a = 0.5;
  var m = mat2x2f(1.0, 0.0, 0.0, 1.0);
  let r = mat2x2f(1.6, 1.2, -1.2, 1.6);
  var fr = 1.0;
  for (var i = 0; i < oct; i++) {
    let q = m * p;
    let n = vn2(q + vec2f(f32(i) * 17.3, f32(i) * -9.1));
    let fade = 1.0 - smoothstep(0.25, 0.6, fr * fw);
    s += a * fade * vec3f(n.x - 0.5, transpose(m) * n.yz);
    m = r * m;
    fr *= 2.0;
    a *= 0.5;
  }
  return s;
}
fn vn3(p: vec3f) -> vec4f {   // value 0..1, gradient
  let i = vec3i(floor(p));
  let f = fract(p);
  let u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  let du = 30.0 * f * f * (f * (f - 2.0) + 1.0);
  let a = cwHash3(i);
  let b = cwHash3(i + vec3i(1, 0, 0));
  let c = cwHash3(i + vec3i(0, 1, 0));
  let d = cwHash3(i + vec3i(1, 1, 0));
  let e = cwHash3(i + vec3i(0, 0, 1));
  let f1 = cwHash3(i + vec3i(1, 0, 1));
  let g = cwHash3(i + vec3i(0, 1, 1));
  let h = cwHash3(i + vec3i(1, 1, 1));
  let k0 = a; let k1 = b - a; let k2 = c - a; let k3 = e - a;
  let k4 = a - b - c + d; let k5 = a - c - e + g; let k6 = a - b - e + f1; let k7 = -a + b + c - d + e - f1 - g + h;
  let v = k0 + k1 * u.x + k2 * u.y + k3 * u.z + k4 * u.x * u.y + k5 * u.y * u.z + k6 * u.z * u.x + k7 * u.x * u.y * u.z;
  let gr = du * vec3f(k1 + k4 * u.y + k6 * u.z + k7 * u.y * u.z, k2 + k5 * u.z + k4 * u.x + k7 * u.z * u.x, k3 + k6 * u.x + k5 * u.y + k7 * u.x * u.y);
  return vec4f(v, gr);
}
fn fbm3d(p: vec3f, oct: i32, fw: f32) -> vec4f {
  var s = vec4f(0.0);
  var a = 0.5;
  var fr = 1.0;
  for (var i = 0; i < oct; i++) {
    let n = vn3(p * fr + vec3f(f32(i) * 7.7, f32(i) * -3.1, f32(i) * 5.3));
    let fade = 1.0 - smoothstep(0.25, 0.6, fr * fw);
    s += a * fade * vec4f(n.x - 0.5, n.yzw * fr);
    fr *= 2.03;
    a *= 0.5;
  }
  return s;
}
// animated Voronoi F2 - F1 (thin bright network)
fn cwVoro(p: vec2f, t: f32) -> f32 {
  let ip = vec2i(floor(p));
  let fp = fract(p);
  var d1 = 8.0;
  var d2 = 8.0;
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) {
      let g = vec2i(i, j);
      let hh = cwHash22(ip + g);
      let o = vec2f(0.5) + 0.4 * sin(vec2f(t) * (vec2f(0.7) + 0.6 * hh.yx) + 6.2831853 * hh);
      let d = length(vec2f(g) + o - fp);
      if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) { d2 = d; }
    }
  }
  return d2 - d1;
}
fn causticAt(p: vec2f, t: f32, fw: f32) -> f32 {
  let w = vec2f(vn2(p * 1.7 + vec2f(t * 0.15, 0.0)).x, vn2(p * 1.7 + vec2f(3.7, t * 0.12)).x) - vec2f(0.5);
  let q = p + w * 0.12;
  let a = cwVoro(q * 17.0, t * 0.9);
  let b = cwVoro(q * 25.0 + vec2f(3.1, 1.7), t * 1.15);
  let c = exp(-a * 8.0) * 0.6 + exp(-b * 10.0) * 0.45;
  // far away the network is sub-pixel: converge to its mean
  return mix(c * c * 1.3, 0.13, smoothstep(0.008, 0.025, fw));
}
// ── sky (also reflected by the sea and used for the haze) ──
fn skyCol(d: vec3f) -> vec3f {
  let h = max(d.y, 0.0);
  let t = sat(h / 0.26);
  var c = mix(CW.hor.rgb, CW.zen.rgb, pow(t, 0.55));
  let L = normalize(F.sunDir.xyz);
  let mu = dot(normalize(d), L);
  let az = sat(dot(normalize(d.xz + vec2f(1e-5, 0.0)), normalize(L.xz + vec2f(1e-5, 0.0))) * 0.5 + 0.5);
  c += CW.glow.rgb * CW.glow.w * (pow(az, 4.0) * 0.45 * (1.0 - t) + pow(sat(mu), 24.0) * 0.35 + pow(sat(mu), 400.0) * 4.0);
  c += CW.hor.rgb * 0.1 * exp(-h * 60.0);
  return c;
}
fn cloudsAt(d: vec3f) -> vec2f {   // low cumulus band just above the horizon: (cover, light)
  let h = d.y;
  if (h <= 0.0 || CW.hor.w <= 0.0) { return vec2f(0.0); }
  let p = d.xz / max(h, 0.004) * 0.06;
  let f = fbm2d(p * vec2f(1.0, 2.2) + vec2f(F.camPos.w * 0.004, 0.0), 5, 0.0);
  let band = smoothstep(0.0015, 0.012, h) * (1.0 - smoothstep(0.022, 0.05, h));
  let a = smoothstep(0.02, 0.22, f.x + 0.06) * band * CW.hor.w;
  let lit = sat(0.55 + 2.5 * dot(f.yz, normalize(F.sunDir.xz)) * 0.05);
  return vec2f(a, lit);
}
fn skyFull(d: vec3f) -> vec3f {
  var c = skyCol(d);
  let cl = cloudsAt(d);
  let cc = mix(CW.hor.rgb * 0.82, vec3f(1.0, 0.98, 0.95) * 1.15, cl.y);
  return mix(c, cc, cl.x * 0.85);
}
fn hazeMix(c: vec3f, wp: vec3f) -> vec3f {
  let dv = wp - F.camPos.xyz;
  let dist = length(dv);
  let dir = dv / max(dist, 1e-4);
  let f = 1.0 - exp(-dist * CW.zen.w);
  let hc = skyCol(normalize(vec3f(dir.x, 0.012, dir.z)));
  return mix(c, hc, f);
}
// ── ocean waves: sum of sharp-crested exp(sin) waves; (height, d/dx, d/dz) ──
fn wavesAt(p: vec2f, t: f32, n: i32, fw: f32) -> vec4f {   // w: lost slope variance (for roughness)
  let wd = normalize(CW.wind.xy);
  var h = 0.0;
  var g = vec2f(0.0);
  var lost = 0.0;
  var k = 1.15;
  var a = 1.0;
  var norm = 0.0;
  for (var i = 0; i < n; i++) {
    let ang = (cwHash(vec2i(i, 31)) - 0.5) * (1.4 + 1.6 * sat(f32(i) / 14.0));
    let ca = cos(ang); let sa = sin(ang);
    let d = vec2f(wd.x * ca - wd.y * sa, wd.x * sa + wd.y * ca);
    let w = sqrt(0.98 * k);
    let ph = dot(d, p) * k - t * w + cwHash(vec2i(i, 7)) * 6.2831853;
    let sharp = mix(1.0, 0.0, sat(f32(i) / 12.0));
    let e = mix(0.5 + 0.5 * sin(ph), exp(sin(ph) - 1.0), sharp);
    let de = mix(0.5, exp(sin(ph) - 1.0), sharp) * cos(ph);
    let fade = 1.0 - smoothstep(0.35, 1.1, k * fw);
    h += a * fade * (e - 0.47);
    g += a * fade * de * k * d;
    lost += a * a * k * k * 0.28 * (1.0 - fade);
    norm += a;
    k *= 1.19;
    a *= 0.86;
  }
  let s = CW.crest.w / 6.5;
  let gs2 = s * CW.pier.w;
  return vec4f(h * s, g * gs2, lost * gs2 * gs2);
}
// surf near the shore: crests parallel to the shoreline travelling in; (height, d/dsdf, foam)
fn surfAt(p: vec2f, sdf: f32, t: f32, rockD: f32) -> vec3f {
  let lam = CW.wind.w;
  let jit = vn2(p * 0.45).x * 1.3 + vn2(p * 1.3 + vec2f(5.0, 1.0)).x * 0.35;
  let ph = sdf / lam + t / CW.wind.z + jit;
  let u = fract(ph);
  // asymmetric crest: long gentle back (u 0..0.62), steep shoreward face (u 0.62..1)
  var hh = 0.0;
  var dh = 0.0;
  if (u < 0.62) { let x = 1.0 - u / 0.62; hh = x * x; dh = -2.0 * x / 0.62; } else { let x = (u - 0.62) / 0.38; hh = pow(x, 4.0); dh = 4.0 * pow(x, 3.0) / 0.38; }
  let grow = smoothstep(2.4, 0.9, sdf);
  let brk = smoothstep(0.95, 0.5, sdf);
  let amp = 0.017 * grow * mix(1.0, 0.35, brk) * smoothstep(-0.05, 0.25, sdf) * (0.75 + 0.5 * vn2(p * 0.3 + vec2f(9.0)).x);
  // breaking: whitewater trails seaward of the crest, a thin line on the face
  let wake = exp(-u * 4.2) * brk;
  let face = smoothstep(0.86, 0.99, u) * smoothstep(1.1, 0.75, sdf) * 0.55;
  let foam = max(wake, face) * smoothstep(-0.02, 0.06, sdf);
  return vec3f(amp * hh, amp * dh / lam, foam);
}
fn swashAt(sdf: f32, p: vec2f, t: f32) -> f32 {   // water rise near the waterline (0..1)
  let jit = vn2(p * 0.45).x * 1.3 + vn2(p * 1.3 + vec2f(5.0, 1.0)).x * 0.35;
  let u = fract(t / CW.wind.z + jit);
  return smoothstep(0.0, 0.18, u) * (1.0 - smoothstep(0.18, 0.95, u));
}
fn ripplesAt(p: vec2f, t: f32) -> vec4f {   // height, gradient, foam
  var o = vec4f(0.0);
  for (var i = 0; i < 16; i++) {
    let R = CW.rip[i];
    if (R.w <= 0.0) { continue; }
    let age = t - R.z;
    if (age < 0.0 || age > 7.0) { continue; }
    let dv = p - R.xy;
    let r = length(dv) + 1e-4;
    let dir = dv / r;
    let c = 0.3;
    let k = 42.0;
    let fr = r - c * age;
    let w = 0.03 + 0.07 * age;
    let env = exp(-fr * fr / (w * w)) * exp(-age * 0.75) / sqrt(1.0 + 6.0 * r);
    let s = sin(k * fr);
    let hr = R.w * s * env;
    let dhr = R.w * env * (k * cos(k * fr) - s * 2.0 * fr / (w * w));
    let dip = -R.w * 1.4 * exp(-r * r / 0.0016) * exp(-age * 5.0);
    let ddip = dip * (-2.0 * r / 0.0016);
    o += vec4f(hr + dip, dir * (dhr + ddip), 0.0);
    o.w += min(1.0, R.w * 90.0) * (exp(-age * 2.2) * exp(-r * r / 0.006) + 0.6 * exp(-age * 1.1) * exp(-fr * fr / 0.0012));
  }
  return o;
}
fn foamTex(p: vec2f, t: f32, fw: f32) -> f32 {
  let a = fbm2d(p * 7.0 + vec2f(t * 0.05, -t * 0.03), 5, fw * 7.0).x;
  let b = fbm2d(p * 38.0 - vec2f(t * 0.04, 0.0), 3, fw * 38.0).x;
  // lace: thin bright network between holes, only where it resolves
  let lace = 1.0 - smoothstep(0.02, 0.1, cwVoro(p * 85.0 + vec2f(a * 6.0), t * 0.2));
  let near = 1.0 - smoothstep(0.0015, 0.005, fw);
  return sat(0.5 + a * 1.4 + b * 0.5) * mix(1.0, 0.7 + 0.3 * lace, near);
}
// underwater light: attenuation of the sun / sky along the path down to y < 0
fn underLight(wp: vec3f) -> vec3f {
  let d = max(-wp.y, 0.0);
  let L = normalize(F.sunDir.xyz);
  return exp(-CW.sigma.rgb * d * (1.0 / max(L.y, 0.2) + 0.6));
}
`;

const OPAQUE_WGSL = /* wgsl */`
struct LOut {
  @builtin(position) pos: vec4f,
  @location(0) wp: vec3f,
  @location(1) nrm: vec3f,
  @location(2) uv: vec2f,
  @location(3) col: vec3f,
};
@vertex fn vs_land(@location(0) p: vec3f, @location(1) n: vec3f, @location(2) uv: vec2f, @location(3) col: vec3f) -> LOut {
  var o: LOut;
  o.wp = p; o.nrm = n; o.uv = uv; o.col = col;
  o.pos = F.viewProj * vec4f(p, 1.0);
  return o;
}
fn finish(c0: vec3f, wp: vec3f) -> vec3f {
  // above the water: aerial haze (the sea surface hazes what lies under it)
  return mix(c0, hazeMix(c0, wp), smoothstep(-0.03, 0.01, wp.y));
}
fn litUnder(P: vec3f, N: vec3f, Vd: vec3f, s0: Surf, sh: f32, fw: f32, cstr: f32) -> vec3f {
  var s = s0;
  let under = P.y < 0.0;
  let Tl = underLight(P);
  if (under) { s.base = s.base * Tl; s.rough = max(s.rough, 0.6); }
  var c = shadeLit(P, N, Vd, s, sh);
  if (under) {
    let L = normalize(F.sunDir.xyz);
    let dpt = -P.y;
    let lp = P.xz + L.xz / max(L.y, 0.2) * dpt;
    let ca = causticAt(lp, F.camPos.w, fw) * smoothstep(0.0, 0.03, dpt) * exp(-dpt * 1.1);
    c += s0.base * Tl * F.sunColor.rgb * sat(dot(N, L)) * sh * ca * CW.sigma.w * cstr * smoothstep(0.3, 0.9, N.y);
  }
  return c;
}

@fragment fn fs_terrain(v: LOut) -> @location(0) vec4f {
  let wp = v.wp;
  let t = F.camPos.w;
  let fw = max(length(fwidth(wp)), 1e-5);
  let fld = fieldAt(wp.xz);
  let fx = fieldAt(wp.xz + vec2f(0.08, 0.0)).g - fieldAt(wp.xz - vec2f(0.08, 0.0)).g;
  let fz = fieldAt(wp.xz + vec2f(0.0, 0.08)).g - fieldAt(wp.xz - vec2f(0.0, 0.08)).g;
  let gs = vec2f(fx, fz) / 0.16;
  let sdf = fld.g;
  let Ng = normalize(v.nrm);
  let depth = -wp.y;
  let under = smoothstep(-0.004, 0.006, depth);

  // ── ripples (analytic gradients) ──
  // underwater wave ripples: crests parallel to the shore, sinuous
  let warp = fbm2d(wp.xz * 2.3, 3, fw * 2.3);
  let k1 = 6.2831853 / 0.085;
  let ph1 = sdf * k1 + warp.x * 9.0;
  let rfade1 = (1.0 - smoothstep(0.25, 0.7, fw * k1 / 6.2831853 * 2.0)) * under * smoothstep(3.5, 0.6, depth + 0.0) ;
  let s1 = sin(ph1);
  let r1h = 0.0035 * (s1 * 0.5 + 0.5) * rfade1;
  let r1g = 0.0035 * 0.5 * cos(ph1) * (gs * k1 + warp.yz * 9.0) * rfade1;
  // dry-sand wind ripples (finer), bending around
  let k2 = 6.2831853 / 0.032;
  let dir2 = normalize(vec2f(1.0, 0.35));
  let warp2 = fbm2d(wp.xz * 0.9 + vec2f(7.0, 1.0), 3, fw * 0.9);
  let ph2 = dot(wp.xz, dir2) * k2 + warp.x * 22.0 + warp2.x * 40.0;
  let dry = (1.0 - under) * smoothstep(-0.2, -0.5, sdf) * smoothstep(0.24, 0.12, wp.y);
  let rfade2 = (1.0 - smoothstep(0.25, 0.7, fw * k2 / 6.2831853 * 2.0)) * dry * smoothstep(-0.12, 0.08, warp2.x + 0.05);
  let s2 = sin(ph2);
  let r2g = 0.0026 * (0.5 * cos(ph2) + 0.35 * cos(2.0 * ph2)) * (dir2 * k2 + warp.yz * 22.0 + warp2.yz * 40.0) * rfade2;
  // grain-scale roughness
  let gr = fbm2d(wp.xz * 140.0, 3, fw * 140.0);
  let lo = fbm2d(wp.xz * 0.9, 4, fw * 0.9);
  let gsum = r1g + r2g + gr.yz * 0.0016 * 140.0 * 0.35;
  var N = normalize(Ng + vec3f(-gsum.x, 0.0, -gsum.y));

  // ── cover ──
  let sand = CW.sand.rgb * (0.9 + 0.22 * lo.x) * (0.94 + 0.12 * gr.x);
  // grains: dark mineral and bright shell specks
  let gc = vec2i(floor(wp.xz * 420.0));
  let gh = cwHash(gc);
  let speckFade = 1.0 - smoothstep(0.0012, 0.004, fw);
  var albedo = sand * (1.0 - 0.35 * step(0.93, gh) * speckFade) + vec3f(0.06) * step(gh, 0.025) * speckFade;
  // wet sand above the waterline (swash zone) + underwater
  let wetBand = smoothstep(-0.3, -0.08, sdf) * (1.0 - under);
  let sw = swashAt(sdf, wp.xz, t);
  let film = wetBand * smoothstep(-0.32, -0.05, sdf + sw * 0.25);
  let wet = max(wetBand, under);
  albedo = mix(albedo, albedo * vec3f(0.6, 0.6, 0.62), wetBand);
  // high-tide wrack line: broken strands of dry seaweed and shell grit
  let wr = fbm2d(wp.xz * 3.0 + vec2f(2.0, 9.0), 4, fw * 3.0).x;
  let strand = fbm2d(wp.xz * 34.0, 3, fw * 34.0).x;
  let wrack = exp(-pow((sdf + 0.62 + 0.12 * wr) / 0.025, 2.0)) * smoothstep(0.02, 0.16, wr + 0.6 * strand) * (1.0 - under) * (1.0 - smoothstep(0.004, 0.012, fw));
  albedo = mix(albedo, vec3f(0.16, 0.13, 0.09) * (0.8 + 0.6 * gr.x), wrack * 0.8);
  // soft dune tone patches (darker damp hollows, paler crests)
  albedo *= 1.0 + 0.1 * fbm2d(wp.xz * 0.35 + vec2f(-4.0, 3.0), 3, fw * 0.35).x * dry;
  // seagrass / weed patches in mid depths
  let wn = fbm2d(wp.xz * 0.55 + vec2f(13.0, 2.0), 4, fw * 0.55);
  let weed = smoothstep(0.08, 0.2, wn.x + 0.07 * gr.x) * smoothstep(0.32, 0.6, depth) * (1.0 - smoothstep(3.0, 4.0, depth));
  let weedC = vec3f(0.07, 0.11, 0.05) * (0.7 + 0.6 * fbm2d(wp.xz * vec2f(60.0, 9.0), 2, fw * 60.0).x + 0.3);
  albedo = mix(albedo, weedC, weed * 0.85);
  // grass and rock on the land
  let ny = N.y;
  let gn = fbm2d(wp.xz * 1.6 + vec2f(4.0, -7.0), 5, fw * 1.6);
  let grassW = smoothstep(0.1, 0.2, wp.y + gn.x * 0.12) * smoothstep(0.62, 0.8, ny) * (1.0 - under);
  let tuft = fbm2d(wp.xz * 38.0, 3, fw * 38.0).x;
  let grassC = CW.grass.rgb * (0.75 + 0.5 * gn.x + 0.4 * tuft) * mix(vec3f(1.0), vec3f(1.25, 1.12, 0.7), smoothstep(0.05, 0.2, gn.x));
  albedo = mix(albedo, grassC, grassW);
  let rockW = max(1.0 - smoothstep(0.5, 0.72, ny), v.col.x * smoothstep(0.03, 0.12, wp.y) * (1.0 - grassW * 0.7)) * (1.0 - under * 0.5);
  let rn = fbm3d(wp * 7.0, 3, fw * 7.0);
  let rockC = vec3f(0.42, 0.39, 0.36) * (0.8 + 0.5 * rn.x);
  albedo = mix(albedo, rockC, rockW);
  // contact darkening around boulders
  let ao = mix(0.5, 1.0, smoothstep(0.0, 0.22, fld.a)) * v.uv.x;

  var s: Surf;
  s.base = albedo * ao;
  s.rough = mix(mix(0.92, 0.5, wetBand), 0.16, film * sw);
  s.rough = mix(s.rough, 0.85, grassW);
  s.metal = 0.0; s.cc = 0.0; s.ccr = 0.1; s.spec = mix(0.5, 0.75, wet);
  let Vd = normalize(F.camPos.xyz - wp);
  let sh = shadowAt(wp, Ng, v.pos.xy);
  var c = litUnder(wp, N, Vd, s, sh, fw, 1.0);
  // sun glints on dry grains
  let glint = step(0.996, cwHash(gc + vec2i(77, 13))) * speckFade * dry;
  let Hh = normalize(normalize(F.sunDir.xyz) + Vd);
  c += F.sunColor.rgb * glint * pow(sat(dot(Ng, Hh)), 8.0) * 1.5 * sh;
  return vec4f(finish(c, wp), 1.0);
}

@fragment fn fs_rock(v: LOut) -> @location(0) vec4f {
  let wp = v.wp;
  let t = F.camPos.w;
  let fw = max(length(fwidth(wp)), 1e-5);
  let fld = fieldAt(wp.xz);
  let Ng = normalize(v.nrm);
  let seed = v.uv.y * 3.7;
  let q = wp + vec3f(seed, seed * 0.37, -seed);
  // granite: speckle (feldspar / quartz / mica), weathering streaks, joints, lichen
  let big = fbm3d(q * 2.2, 4, fw * 2.2);
  let mid = fbm3d(q * 18.0, 3, fw * 18.0);
  let gi = vec3i(floor(q * 260.0));
  let gh = cwHash3(gi);
  let gf = 1.0 - smoothstep(0.002, 0.006, fw);
  var albedo = v.col * (0.93 + 0.16 * big.x + 0.16 * mid.x);
  albedo = mix(albedo, albedo * vec3f(1.08, 1.0, 0.94), smoothstep(0.1, 0.3, mid.x));
  albedo *= 1.0 - 0.45 * step(0.9, gh) * gf;
  albedo += vec3f(0.12) * step(gh, 0.05) * gf;
  // dark vertical streaks on steep faces
  let st = vn2(vec2f((wp.x + wp.z) * 7.0 + seed, wp.y * 0.9)).x;
  albedo *= 1.0 - 0.3 * smoothstep(0.62, 0.9, st) * (1.0 - abs(Ng.y));
  // lichen on top faces above the splash zone
  let lich = fbm3d(q * 3.5 + vec3f(3.0), 4, fw * 3.5).x;
  let lw = smoothstep(0.08, 0.16, lich) * smoothstep(0.25, 0.7, Ng.y) * smoothstep(0.3, 0.55, wp.y);
  albedo = mix(albedo, mix(vec3f(0.62, 0.5, 0.28), vec3f(0.55, 0.57, 0.45), smoothstep(0.1, 0.25, big.x)), lw * 0.75);
  // black wet band (biofilm) at the waterline, green algae below
  let bandTop = 0.035 + 0.03 * big.x + 0.025 * smoothstep(1.5, 0.2, fld.g);
  let black = smoothstep(bandTop + 0.03, bandTop - 0.01, wp.y) * smoothstep(-0.08, -0.01, wp.y);
  albedo = mix(albedo, albedo * vec3f(0.55, 0.53, 0.5), black);
  let alg = smoothstep(-0.005, -0.06, wp.y);
  albedo = mix(albedo, albedo * vec3f(0.45, 0.62, 0.4), alg * 0.8);
  // bump: lumps + grain + pits (3D gradient, projected on the surface)
  var G = big.yzw * 0.0016 + mid.yzw * 0.0005 + fbm3d(q * 70.0, 2, fw * 70.0).yzw * 0.00045;
  G = G - Ng * dot(G, Ng);
  let N = normalize(Ng - G * 1.0);
  // contact with the ground + cavities
  let gap = wp.y - fld.r;
  let ao = v.uv.x * mix(0.55, 1.0, smoothstep(0.0, 0.12, gap));
  var s: Surf;
  s.base = albedo * ao;
  let wet = max(black, smoothstep(0.02, -0.02, wp.y));
  s.rough = mix(0.72 - 0.1 * mid.x, 0.28, wet);
  s.metal = 0.0; s.cc = 0.0; s.ccr = 0.1; s.spec = 0.6;
  let Vd = normalize(F.camPos.xyz - wp);
  let sh = shadowAt(wp, Ng, v.pos.xy);
  let c = litUnder(wp, N, Vd, s, sh, fw, 1.0);
  return vec4f(finish(c, wp), 1.0);
}

@fragment fn fs_wood(v: LOut) -> @location(0) vec4f {
  let wp = v.wp;
  let fw = max(length(fwidth(wp)), 1e-5);
  let Ng = normalize(v.nrm);
  let dir = vec3f(CW.pier.x, 0.0, CW.pier.y);
  let side = vec3f(-dir.z, 0.0, dir.x);
  let post = v.uv.x > 0.5 && v.uv.x < 1.5;
  // grain coordinates: along the board / up the post
  var along = dot(wp, dir);
  var across = dot(wp, side) * 1.0 + wp.y * 0.6;
  if (post) { along = wp.y; across = atan2(dot(wp, side), dot(wp, dir)) * 0.02 + dot(wp, side) + dot(wp, dir); }
  let seed = v.uv.y * 31.0;
  let g1 = fbm2d(vec2f(along * 6.0 + seed, across * 140.0), 4, fw * 140.0);
  let g2 = vn2(vec2f(along * 1.5 + seed, across * 40.0)).x;
  var albedo = v.col * (0.78 + 0.45 * g1.x + 0.15 * g2);
  // sun-bleached silver on the deck tops, dark wet posts with algae near the water
  albedo = mix(albedo, vec3f(0.42, 0.4, 0.37) * (0.85 + 0.3 * g1.x), smoothstep(0.6, 0.95, Ng.y) * 0.45);
  let wetb = smoothstep(0.035, 0.0, wp.y);
  albedo = mix(albedo, albedo * vec3f(0.35, 0.42, 0.32), wetb);
  let barn = smoothstep(0.004, -0.04, wp.y) * step(0.75, fbm2d(vec2f(along * 60.0, across * 60.0), 2, fw * 60.0).x + 0.6);
  albedo = mix(albedo, vec3f(0.55, 0.53, 0.48), barn * 0.6);
  var G = vec3f(0.0);
  if (!post) { G = side * g1.z * 0.0004 * 140.0 * 0.3; }
  G = G - Ng * dot(G, Ng);
  let N = normalize(Ng - G);
  var s: Surf;
  s.base = albedo;
  s.rough = mix(0.78, 0.4, wetb);
  s.metal = 0.0; s.cc = 0.0; s.ccr = 0.1; s.spec = 0.5;
  let Vd = normalize(F.camPos.xyz - wp);
  let sh = shadowAt(wp, Ng, v.pos.xy);
  let c = litUnder(wp, N, Vd, s, sh, fw, 0.8);
  return vec4f(finish(c, wp), 1.0);
}
`;

const SEA_WGSL = /* wgsl */`
struct WOut {
  @builtin(position) pos: vec4f,
  @location(0) wp: vec3f,
  @location(1) still: vec2f,   // undisplaced xz
};
@vertex fn vs_sea(@location(0) p: vec3f, @location(1) n: vec3f, @location(2) uv: vec2f, @location(3) col: vec3f) -> WOut {
  var o: WOut;
  let t = F.camPos.w;
  let fld = fieldAt(p.xz);
  let depth = -fld.r;
  let spacing = max(uv.x, 1e-4);
  // big waves only where the grid can carry them (≥ 5 vertices per wavelength)
  let wv = wavesAt(p.xz, t, 9, spacing * 2.5);
  let oceanK = smoothstep(0.12, 1.1, depth);
  let sf = surfAt(p.xz, fld.g, t, fld.b);
  let sw = swashAt(fld.g, p.xz, t) * smoothstep(-0.6, -0.05, fld.g) * smoothstep(0.6, 0.0, fld.g);
  let rp = ripplesAt(p.xz, t);
  let farFade = 1.0 - smoothstep(0.08, 0.35, spacing);
  var y = (wv.x * oceanK + sf.x) * farFade + sw * 0.016 + rp.x;
  o.wp = vec3f(p.x, y, p.z);
  o.still = p.xz;
  o.pos = F.viewProj * vec4f(o.wp, 1.0);
  return o;
}

@fragment fn fs_sea(v: WOut) -> @location(0) vec4f {
  let t = F.camPos.w;
  let fc = v.pos.xy;
  let vpMax = F.viewport.xy - vec2f(1.0);
  let uv = fc * F.viewport.zw;
  let aspect = F.viewport.x * F.viewport.w;
  let wp = v.wp;
  let p = v.still;
  let fw = max(length(fwidth(p)), 1e-5);
  let fld = fieldAt(p);
  let e = 0.08;
  let gs = vec2f(fieldAt(p + vec2f(e, 0.0)).g - fieldAt(p - vec2f(e, 0.0)).g, fieldAt(p + vec2f(0.0, e)).g - fieldAt(p - vec2f(0.0, e)).g) / (2.0 * e);
  let depthS = -fld.r;
  let Vd0 = F.camPos.xyz - wp;
  let dist = length(Vd0);
  let Vd = Vd0 / dist;

  // ── normal: ocean waves (LOD by footprint) + surf + ripples ──
  let oceanK = smoothstep(0.12, 1.1, depthS);
  let wv = wavesAt(p, t, 26, fw);
  let sf = surfAt(p, fld.g, t, fld.b);
  let rp = ripplesAt(p, t);
  var g = wv.yz * oceanK + gs * sf.y + rp.yz;
  // fine capillary chop near the shore and around rocks where the swell dies
  let cap = fbm2d(p * 22.0 + vec2f(t * 0.6, -t * 0.4), 3, fw * 22.0);
  g += cap.yz * 0.0035 * (1.0 - oceanK * 0.6);
  let N = normalize(vec3f(-g.x, 1.0, -g.y));
  let nv = clamp(dot(N, Vd), 1e-3, 1.0);

  // ── what lies below: refraction, path length, absorption ──
  let surfD = linDepth(v.pos.z);
  let d0 = opaqueDepthAt(fc);
  let thick0 = max(linDepth(d0) - surfD, 0.0);
  let Nv = (F.view * vec4f(N, 0.0)).xyz;
  let kref = 0.045 * sat(thick0 * 2.0) / (1.0 + dist * 0.08);
  var off = vec2f(-Nv.x / aspect, Nv.y) * kref;
  // near the viewport edges mirror the offset back inside (a hard fallback would show a seam)
  let tgt = uv + off;
  off = select(off, -off, (tgt < vec2f(0.0)) | (tgt > vec2f(1.0)));
  var ruv = clamp(uv + off, vec2f(0.0), vec2f(1.0));
  var dr = opaqueDepthAt(clamp(ruv * F.viewport.xy, vec2f(0.0), vpMax));
  if (linDepth(dr) < surfD) { ruv = uv; dr = d0; }
  let hp = F.invViewProj * vec4f(vec2f(ruv.x * 2.0 - 1.0, 1.0 - ruv.y * 2.0), dr, 1.0);
  let fp = hp.xyz / hp.w;
  let bg = sampleOpaque(ruv);
  let h0 = F.invViewProj * vec4f(vec2f(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0), d0, 1.0);
  let fp0 = h0.xyz / h0.w;
  let localD = max(wp.y - fp0.y, 0.0);       // vertical water depth right here (for the contact line)
  let pathL = min(distance(wp, fp), 60.0);
  let T = exp(-CW.sigma.rgb * pathL);
  let L = normalize(F.sunDir.xyz);
  let sh = shadowAt(wp, vec3f(0.0, 1.0, 0.0), fc);
  // in-scatter: cold blue, brighter where lit (never grey: it is a saturated blue colour)
  let skyI = irradiance(vec3f(0.0, 1.0, 0.0));
  let scat = CW.deep.rgb * (skyI * 0.55 + F.sunColor.rgb * 0.16 * mix(0.45, 1.0, sh));
  var body = bg * T + scat * (vec3f(1.0) - T);
  // turquoise light through thin crests (sun behind the wave)
  let back = pow(sat(dot(-Vd, L) * 0.5 + 0.5), 3.0);
  let crestH = sat((wv.x * oceanK + sf.x) * 30.0 + 0.2);
  body += CW.crest.rgb * F.sunColor.rgb * 0.05 * back * crestH * sat(depthS * 2.0) * mix(0.5, 1.0, sh);

  // ── surface: Fresnel sky reflection + sun glitter ──
  let f0 = 0.02;
  let fr = f0 + (1.0 - f0) * pow(1.0 - nv, 5.0);
  var R = reflect(-Vd, N);
  R.y = abs(R.y);
  let refl = skyFull(R);
  let lostS = sqrt(wv.w * oceanK);
  let rough = sat(0.025 + lostS * 0.5);
  let a = max(rough * rough, 0.0006);
  let H = normalize(L + Vd);
  let nl = sat(dot(N, L));
  let nh = sat(dot(N, H));
  let vh = sat(dot(Vd, H));
  let fH = f0 + (1.0 - f0) * pow(1.0 - vh, 5.0);
  let spec0 = min(D_GGX(nh, a) * V_Smith(nv, nl, a) * fH * nl, 40.0) * 0.55;
  // glitter: sub-pixel wave facets catching the sun, as world-anchored sparkles (density = wide GGX lobe)
  let roughW = sat(0.07 + lostS * 1.6);
  let aW = roughW * roughW;
  let prob = sat(D_GGX(nh, aW) * aW * aW * 9.0) * sat(nl * 4.0);
  let lev = ceil(log2(max(fw * 1.6, 1e-4)));
  let cs = exp2(lev);
  let cid = vec2i(floor(p / cs));
  let hc0 = cwHash(cid + vec2i(91, 17));
  let tslot = i32(floor(t * 5.0 + hc0 * 13.0));
  let hs = cwHash(cid + vec2i(tslot * 7, tslot * 13));
  let spot = cwHash22(cid + vec2i(5, 3)) * 0.6 + vec2f(0.2);
  let inCell = 1.0 - smoothstep(0.12, 0.32, length(fract(p / cs) - spot));
  let blink = sin(fract(t * 5.0 + hc0 * 13.0) * 3.14159);
  let sparkle = step(hs, prob) * inCell * blink * 7.0 * fH / 0.02 * 0.05;
  let spec = (spec0 + sparkle) * F.sunColor.rgb * sh * CW.deep.w;
  var c = body * (1.0 - fr) + refl * fr + spec;

  // ── foam ──
  let ft = foamTex(p, t, fw);
  let shoreF = (1.0 - smoothstep(0.0, 0.0025 + 0.004 * ft, localD)) * smoothstep(0.0, 0.0008, localD);
  let rockF = exp(-fld.b / 0.09) * (0.65 + 0.35 * sin(t * 1.7 + fld.b * 30.0 + ft * 3.0)) + exp(-fld.b / 0.3) * 0.35;
  let wcap = smoothstep(0.55, 0.95, (wv.x * oceanK) / max(CW.crest.w, 1e-4) * 1.6 + ft * 0.5) * oceanK * smoothstep(0.6, 3.0, depthS) * 0.6;
  var amount = max(max(sf.z, rockF * smoothstep(-0.02, 0.05, fld.g)), max(shoreF * 0.9, wcap)) + rp.w;
  // drifting residual foam sheets inside the surf zone
  amount = max(amount, smoothstep(0.55, 0.85, fbm2d(p * 1.6 + vec2f(0.0, t * 0.03), 3, fw * 1.6).x + 0.55) * smoothstep(1.6, 0.4, fld.g) * 0.3);
  let foam = sat((amount - (1.0 - ft) * 0.85) * 2.4) * sat(amount * 1.5);
  let foamLit = CW.foam.rgb * (irradiance(N) * 0.95 + F.sunColor.rgb * (nl * 0.35 + 0.08) * mix(0.35, 1.0, sh));
  c = mix(c, foamLit, foam * 0.92);
  // soften the contact with the sand (thin water shows the wet sand straight through)
  c = mix(sampleOpaque(uv), c, smoothstep(0.0, 0.0035, localD) * smoothstep(0.0, 0.002, thick0));

  let dk = i32(CW.pier.z + 0.5);
  if (dk == 1) { return vec4f(N * 0.5 + 0.5, 1.0); }
  if (dk == 2) { return vec4f(vec3f(foam), 1.0); }
  if (dk == 3) { return vec4f(T, 1.0); }
  return vec4f(hazeMix(c, wp), 1.0);
}

struct SOut { @builtin(position) pos: vec4f, @location(0) ndc: vec2f };
@vertex fn vs_sky(@builtin(vertex_index) vi: u32) -> SOut {
  var q = array<vec2f, 3>(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0));
  var o: SOut;
  o.ndc = q[vi];
  o.pos = vec4f(q[vi], 0.999999, 1.0);
  return o;
}
@fragment fn fs_sky(v: SOut) -> @location(0) vec4f {
  let w = F.invViewProj * vec4f(v.ndc, 1.0, 1.0);
  let d = normalize(w.xyz / w.w - F.camPos.xyz);
  var c = skyFull(vec3f(d.x, max(d.y, 0.0), d.z));
  c += (ign(v.pos.xy) - 0.5) * 0.004;
  return vec4f(c, 1.0);
}
`;

const SHADOW_WGSL = /* wgsl */`
@vertex fn vs_sh(@location(0) p: vec3f) -> @builtin(position) vec4f { return F.lightViewProj * vec4f(p, 1.0); }
`;

// ───────────────────────────── vegetation (shared instanced plants: pines on the headland, dune grass) ─────────────────────────────
function plantVegetation(world, rocks, rn, seed, eye) {
  const rnd = E.makeNoise(seed + 313).rand, out = [];
  const clear = (x, y, z, pad) => !rocks.some((rk) => Math.hypot(rk.x - x, rk.z - z) < rk.r * Math.max(rk.ax, 1) * 1.2 + pad && rockInside(rk, rn, x, y + 0.04, z));
  // coastal pines on the headland crest and its back slope
  const PINES = [[3.6, -9.2, 0.55], [4.2, -10.4, 0.62], [3.9, -11.6, 0.5], [4.6, -12.6, 0.6], [3.3, -12.9, 0.42], [5.0, -9.6, 0.66],
    [5.3, -11.2, 0.7], [4.4, -8.3, 0.5], [5.6, -13.8, 0.72], [4.9, -14.6, 0.6], [6.4, -12.2, 0.8]];
  for (const [x, z, h0] of PINES) {
    const y = world.height(x, z), h = h0 * (0.9 + 0.2 * rnd());
    if (y < 0.15 || !clear(x, y, z, 0.05)) continue;
    // keep the crowns below the quiet sky band (tops stay under ~1.2° above the horizon)
    const d = Math.hypot(x - eye[0], z - eye[2]);
    if ((y + h - eye[1]) / d > 0.02) continue;
    out.push({ pos: [x, y - 0.01, z], scale: h, yaw: rnd() * 6.283, species: 'pinyon', tint: [0.86 + 0.08 * rnd(), 0.9, 0.84] });
  }
  // marram-like dune grass tufts at the back of the beach (sparse near the berm, thicker on the dune)
  for (let k = 0; k < 2200 && out.length < 420; k++) {
    const z = -1.2 - rnd() * 7.2, sx = world.S(z), u = 0.75 + rnd() * 2.6;
    const x = sx + u * 1.02;
    const dens = sm(0.75, 1.6, u) * (0.55 + 0.45 * world.n.fbm2(x * 1.4, z * 1.4, { octaves: 2 }));
    if (rnd() > dens) continue;
    const y = world.height(x, z);
    if (y < 0.05 || !clear(x, y, z, 0.02)) continue;
    out.push({ pos: [x, y - 0.003, z], scale: 0.035 + 0.03 * rnd(), yaw: rnd() * 6.283, species: 'grass', tint: [1.0, 1.02, 0.9] });
  }
  return out;
}

// ───────────────────────────── createCoastWide ─────────────────────────────
/**
 * Build the wide coast world into `scene`.
 * opts: seed (7), palette (partial COAST_WIDE_PALETTE; `sand` / `water` from the block palette also retint),
 *       sky (partial COAST_WIDE_SKY), camera (OrbitCamera options the grids are built for; default COAST_WIDE_CAMERA),
 *       waves (wave height, default 0.05), glitter (1), caustics (1.2), surfPeriod (s, 7), environment (true),
 *       vegetation (true: pines on the headland + dune grass, scenes/vegetation.js), autoUpdate (true), pxScale (on-screen size scale for the rock detail choice, 1400)
 * Returns { update(t, dt), onPointer(event, viewport) -> bool, dispose(), ready, stats, camera, viewport, items }.
 */
export function createCoastWide(engine, scene, opts = {}) {
  const t0 = performance.now();
  const blockPal = derivePalette(opts.palette || {});
  const pal = { ...COAST_WIDE_PALETTE, ...(opts.palette || {}) };
  if (opts.palette && opts.palette.rock === undefined) pal.rock = COAST_WIDE_PALETTE.rock;
  void blockPal;
  const seed = opts.seed ?? 7;
  const camOpt = { ...COAST_WIDE_CAMERA, ...(opts.camera || {}) };
  const { eye } = camBasis(camOpt);
  const world = makeWorld(seed);
  const tShape = performance.now();
  const terr = buildTerrain(world, camOpt), terrain = terr.mesh;
  const tTerr = performance.now();
  const sea = buildSea(camOpt);
  const rn = E.makeNoise(seed + 5);
  const rocks = placeRocks(world, pal, seed);
  const rockMesh = buildRocks(rocks, rn, eye, opts.pxScale ?? 1400);
  const tRocks = performance.now();
  const field = bakeField(world, rocks, rn);
  const tField = performance.now();
  const pier = buildPier(world, pal);
  const tPier = performance.now();
  const items = [];
  const plants = opts.vegetation === false ? [] : plantVegetation(world, rocks, rn, seed, eye);
  const veg = plants.length ? createVegetation(engine, scene, { instances: plants, seed: seed + 3, wind: { dir: [-0.3, 1], strength: 0.9 },
    lod: { eye, near: 0.05, far: 0.016 }, autoUpdate: opts.autoUpdate }) : null;
  const tVeg = performance.now();

  const env = { ...COAST_WIDE_ENV, ...(opts.env || {}) };
  if (opts.environment !== false) scene.setEnvironment(env);
  const prevFit = scene.shadow.fit;
  scene.shadow.fit = opts.shadowFit || { center: [0.9, 0.2, -7.2], radius: 8.2 };

  // ── GPU resources ──
  const dev = engine.device, S = GPUShaderStage, UB = GPUBufferUsage;
  const skyCfg = { ...COAST_WIDE_SKY, ...(opts.sky || {}) };
  const U = new Float32Array(48 + 64);
  const col = (h) => E.color(h);
  const abs = pal.absorb, deep = col(pal.deep), crest = col(pal.crest), zen = col(skyCfg.zenith), hor = col(skyCfg.horizon), glow = col(skyCfg.glow);
  const wind = V.norm([0.32, 0, 1]);
  U.set([FIELD.x0, FIELD.z0, 1 / (FIELD.nx * FIELD.cell), 1 / (FIELD.nz * FIELD.cell)], 0);
  U.set([abs[0], abs[1], abs[2], opts.caustics ?? 0.9], 4);
  U.set([deep[0], deep[1], deep[2], opts.glitter ?? 1], 8);
  U.set([crest[0], crest[1], crest[2], opts.waves ?? 0.09], 12);
  U.set([zen[0], zen[1], zen[2], skyCfg.haze], 16);
  U.set([hor[0], hor[1], hor[2], skyCfg.clouds], 20);
  U.set([glow[0], glow[1], glow[2], skyCfg.glowStrength], 24);
  U.set([wind[0], wind[2], opts.surfPeriod ?? 7, 0.62], 28);
  U.set([pier.dir[0], pier.dir[2], opts._debugView ?? 0, opts.chop ?? 2.6], 32);
  U.set([...col(pal.sand), 0], 36);
  U.set([...col(pal.grass), 0], 40);
  U.set([...col(pal.foam), 0], 44);
  const ubuf = dev.createBuffer({ label: 'coast-wide-u', size: U.byteLength, usage: UB.UNIFORM | UB.COPY_DST });
  let disposed = false;
  const writeU = () => { if (!disposed) dev.queue.writeBuffer(ubuf, 0, U); };
  writeU();
  const ftex = dev.createTexture({ label: 'coast-wide-field', size: [field.nx, field.nz], format: 'rgba16float', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
  dev.queue.writeTexture({ texture: ftex }, field.tex, { bytesPerRow: field.nx * 8, rowsPerImage: field.nz }, [field.nx, field.nz, 1]);
  const fsmp = dev.createSampler({ magFilter: 'linear', minFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' });
  const lay1 = dev.createBindGroupLayout({ label: 'coast-wide', entries: [
    { binding: 0, visibility: S.VERTEX | S.FRAGMENT, buffer: { type: 'uniform' } },
    { binding: 1, visibility: S.VERTEX | S.FRAGMENT, texture: { sampleType: 'float' } },
    { binding: 2, visibility: S.VERTEX | S.FRAGMENT, sampler: { type: 'filtering' } }] });
  const bg1 = dev.createBindGroup({ layout: lay1, entries: [{ binding: 0, resource: { buffer: ubuf } }, { binding: 1, resource: ftex.createView() }, { binding: 2, resource: fsmp }] });

  let pTerrain = null, pRock = null, pWood = null, pSea = null, pSky = null, pShadow = null;
  const report = (m) => { E.gpuErrors.push('coast-wide: ' + m); console.error('[coast-wide] ' + m); };
  const compile = async (label, code) => {
    const mod = dev.createShaderModule({ label, code });
    const info = await mod.getCompilationInfo();
    let bad = false;
    for (const m of info.messages) { const s = `${label} wgsl ${m.type} L${m.lineNum}:${m.linePos} ${m.message}`; if (m.type === 'error') { bad = true; report(s); } else console.warn('[coast-wide] ' + s); }
    return bad ? null : mod;
  };
  const makePipe = async (label, desc) => {
    dev.pushErrorScope('validation');
    let p = null;
    try { p = await dev.createRenderPipelineAsync({ label, ...desc }); } catch (e) { report(label + ' pipeline ' + (e.message || e)); }
    const err = await dev.popErrorScope();
    if (err) { report(label + ' pipeline ' + err.message); return null; }
    return p;
  };
  const ms = { count: engine.formats.sampleCount };
  const tDepth = { format: engine.formats.depth, depthWriteEnabled: false, depthCompare: 'less' };
  const oDepth = { format: engine.formats.depth, depthWriteEnabled: true, depthCompare: 'less' };
  const ready = (async () => {
    const [mO, mW, mSh] = await Promise.all([
      compile('coast-wide-land', E.WGSL.frame + COMMON_WGSL + OPAQUE_WGSL),
      compile('coast-wide-sea', E.WGSL.frame + E.WGSL.trans + COMMON_WGSL + SEA_WGSL),
      compile('coast-wide-shadow', E.WGSL.frameStruct + SHADOW_WGSL),
    ]);
    const oLayout = mO && dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.frame, lay1] });
    const tLayout = mW && dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.frame, lay1, engine.layouts.trans] });
    const land = (fs) => mO && makePipe('coast-wide-' + fs, {
      layout: oLayout, vertex: { module: mO, entryPoint: 'vs_land', buffers: [E.VERTEX_LAYOUT] },
      fragment: { module: mO, entryPoint: fs, targets: [{ format: engine.formats.color }] },
      primitive: { cullMode: 'back' }, depthStencil: oDepth, multisample: ms });
    const [a, b, c, d, e, f] = await Promise.all([
      land('fs_terrain'), land('fs_rock'), land('fs_wood'),
      mW && makePipe('coast-wide-sea', {
        layout: tLayout, vertex: { module: mW, entryPoint: 'vs_sea', buffers: [E.VERTEX_LAYOUT] },
        fragment: { module: mW, entryPoint: 'fs_sea', targets: [{ format: engine.formats.color }] },
        primitive: { cullMode: 'none' }, depthStencil: tDepth, multisample: ms }),
      mW && makePipe('coast-wide-sky', {
        layout: tLayout, vertex: { module: mW, entryPoint: 'vs_sky', buffers: [] },
        fragment: { module: mW, entryPoint: 'fs_sky', targets: [{ format: engine.formats.color }] },
        primitive: { cullMode: 'none' }, depthStencil: tDepth, multisample: ms }),
      mSh && makePipe('coast-wide-shadow', {
        layout: dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.shadowFrame] }),
        vertex: { module: mSh, entryPoint: 'vs_sh', buffers: [{ arrayStride: 44, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }] }] },
        primitive: { cullMode: 'none' },
        depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'less', depthBias: 2, depthBiasSlopeScale: 2.0 } }),
    ]);
    if (disposed) return false;
    pTerrain = a || null; pRock = b || null; pWood = c || null; pSea = d || null; pSky = e || null; pShadow = f || null;
    scene.changed();
    const vOk = veg ? await veg.ready : true;
    return !!(a && b && c && d && e && f && vOk);
  })();

  const drawMesh = (p, m) => { const g = engine.upload(m); p.setVertexBuffer(0, g.vb); p.setIndexBuffer(g.ib, 'uint32'); p.drawIndexed(g.count); };
  const prevO = scene.onOpaque, prevT = scene.onTransparent, prevS = scene.onShadow;
  const onOpaque = (ctx) => {
    if (prevO) prevO(ctx);
    if (disposed) return;
    const p = ctx.pass;
    const use = (pipe, m) => { if (!pipe) return; p.setPipeline(pipe); p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, bg1); drawMesh(p, m); };
    use(pTerrain, terrain); use(pRock, rockMesh); use(pWood, pier.mesh);
  };
  const onShadow = (ctx) => {
    if (prevS) prevS(ctx);
    if (!pShadow || disposed) return;
    const p = ctx.pass;
    p.setPipeline(pShadow); p.setBindGroup(0, ctx.bindGroups.shadowFrame);
    drawMesh(p, rockMesh); drawMesh(p, pier.mesh); drawMesh(p, terrain);
  };
  const onTransparent = (ctx) => {
    if (prevT) prevT(ctx);
    if (disposed) return;
    const p = ctx.pass;
    const use = (pipe) => { p.setPipeline(pipe); p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, bg1); p.setBindGroup(2, ctx.bindGroups.trans); };
    if (pSky) { use(pSky); p.draw(3); }
    if (pSea) { use(pSea); drawMesh(p, sea.mesh); }
  };
  scene.onOpaque = onOpaque; scene.onTransparent = onTransparent; scene.onShadow = onShadow;

  // ── per-frame ──
  let lastT = 0, busyUntil = -1;
  const update = (t) => {
    if (disposed) return;
    lastT = t;
    if (t < busyUntil && !engine.viewports.some((v) => v.scene === scene && v.live)) queueMicrotask(() => { if (!disposed) scene.changed(); });
  };
  const prevUpdate = scene.update;
  if (opts.autoUpdate !== false) scene.update = (t, dt) => { if (prevUpdate) prevUpdate(t, dt); update(t, dt); };

  // ── pointer: press on water = ripple + splash, drag = wake ──
  let slot = 0;
  const ripple = (x, z, amp) => {
    const o = 48 + (slot++ % 16) * 4;
    U.set([x, z, lastT, amp], o);
    writeU();
    busyUntil = Math.max(busyUntil, lastT + 6);
    scene.changed();
  };
  const isWater = (x, z) => {
    if (world.height(x, z) > -0.004) return false;
    const { x0, z0, cell, nx, nz } = FIELD, i = Math.floor((x - x0) / cell), j = Math.floor((z - z0) / cell);
    if (i >= 0 && j >= 0 && i < nx && j < nz && field.rockDist[j * nx + i] <= 0) return false;
    return true;
  };
  const hitWater = (e, vp) => {
    let r;
    const cr = engine.canvas.getBoundingClientRect();
    if (vp.element) r = vp.element.getBoundingClientRect();
    else { const q = typeof vp.rect === 'function' ? vp.rect() : vp.rect || { x: 0, y: 0, w: cr.width, h: cr.height }; r = { left: cr.left + q.x, top: cr.top + q.y, width: q.w, height: q.h }; }
    if (!r.width || !r.height) return null;
    const x = ((e.clientX - r.left) / r.width) * 2 - 1, y = 1 - ((e.clientY - r.top) / r.height) * 2;
    const aspect = vp.px && vp.px.h ? vp.px.w / vp.px.h : r.width / r.height;
    const m = vp.camera.matrices(aspect).invViewProj;
    const a = E.mat4.transformPoint(m, [x, y, 0]), b = E.mat4.transformPoint(m, [x, y, 1]);
    const dy = b[1] - a[1];
    if (dy > -1e-6) return null;
    const k = -a[1] / dy;
    const px = a[0] + (b[0] - a[0]) * k, pz = a[2] + (b[2] - a[2]) * k;
    // the pier deck sits in front of the water
    const rel = [px - COAST_WIDE_PIER.root[0], pz - COAST_WIDE_PIER.root[1]];
    const al = rel[0] * pier.dir[0] + rel[1] * pier.dir[2], ac = rel[0] * pier.side[0] + rel[1] * pier.side[2];
    if (al > -0.05 && al < pier.len + 0.05 && Math.abs(ac) < COAST_WIDE_PIER.width * 0.5 + 0.02) return null;
    if (Math.hypot(px - eye[0], pz - eye[2]) > 60 || !isWater(px, pz)) return null;
    return [px, pz];
  };
  const drags = new Map();
  const onPointer = (e, vp) => {
    if (disposed || !vp) return false;
    const type = e.type;
    if (type === 'pointerdown' || type === 'tap' || type === 'click') {
      const p = hitWater(e, vp); if (!p) return false;
      ripple(p[0], p[1], 0.012);
      if (type === 'pointerdown') drags.set(e.pointerId, { p });
      vp.invalidate?.();
      return true;
    }
    const d = drags.get(e.pointerId);
    if (type === 'pointerup' || type === 'pointercancel' || type === 'lostpointercapture') { drags.delete(e.pointerId); return !!d; }
    if (type !== 'pointermove' || !d) return false;
    const p = hitWater(e, vp);
    if (p && Math.hypot(p[0] - d.p[0], p[1] - d.p[1]) > 0.07) { ripple(p[0], p[1], 0.005); d.p = p; }
    return true;
  };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    for (const it of items) scene.remove(it);
    if (scene.onOpaque === onOpaque) scene.onOpaque = prevO || null;
    if (scene.onTransparent === onTransparent) scene.onTransparent = prevT || null;
    if (scene.onShadow === onShadow) scene.onShadow = prevS || null;
    if (opts.autoUpdate !== false && scene.update) scene.update = prevUpdate || null;
    scene.shadow.fit = prevFit;
    veg?.dispose();   // after our hooks are unwound, so the vegetation can restore what it chained
    ubuf.destroy(); ftex.destroy();
    for (const m of [terrain, sea.mesh, rockMesh, pier.mesh]) { const g = engine._gpuCache?.get?.(m); if (g) { g.vb?.destroy?.(); g.ib?.destroy?.(); } }
    scene.changed();
  };

  const vcount = (m) => m.positions.length / 3;
  const tEnd = performance.now();
  const stats = {
    buildMs: Math.round(tEnd - t0),
    phases: { shape: Math.round(tShape - t0), terrain: Math.round(tTerr - tShape), rocks: Math.round(tRocks - tTerr), field: Math.round(tField - tRocks), pier: Math.round(tPier - tField), vegetation: Math.round(tVeg - tPier) },
    vertices: vcount(terrain) + vcount(sea.mesh) + vcount(rockMesh) + vcount(pier.mesh) + (veg ? veg.stats.drawnVertices : 0),
    triangles: (terrain.indices.length + sea.mesh.indices.length + rockMesh.indices.length + pier.mesh.indices.length) / 3,
    terrain: vcount(terrain), terrainGrid: [terr.cols + 1, terr.rows + 1], sea: vcount(sea.mesh), seaGrid: [sea.cols + 1, sea.rows + 1],
    rocks: vcount(rockMesh), boulders: rocks.length, pier: vcount(pier.mesh),
    plants: veg ? veg.stats.perSpecies : {}, vegetationVertices: veg ? veg.stats.drawnVertices : 0,
  };
  const _debugView = (k) => { U[34] = k; writeU(); scene.changed(); };
  return { update, onPointer, dispose, ready, stats, camera: { ...camOpt }, viewport: COAST_WIDE_VIEWPORT, items, _debugView, _ripple: ripple, _world: world, _rocks: rocks };
}

/** Internals for offline checks (no GPU needed). */
export const _coastWideInternal = { makeWorld, buildTerrain, buildSea, placeRocks, buildRocks, bakeField, buildPier, camBasis, FIELD };
