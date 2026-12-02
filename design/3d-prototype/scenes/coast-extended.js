// Civilight 3D prototype — "해안" EXTENDED: the coast BLOCK (scenes/coast.js) kept exactly as the centre of a world
// that continues outward to the horizon (full-bleed square background, no block).
//
// What is the same as the block (built by createCoast itself, extended mode):
//   seed, shore height function, rocks (same placement and displacement), pier, palette, materials, sun and ambient,
//   the live shallow-water sim (112 x 112 cells) and its ripples, foam and caustics.
// What is switched off: glass walls, cut faces / bottom cap, the floor with its contact shadow.
// What is added around it:
//   • one terrain grid aligned with the block's own grid (the same grid points, hence the same vertices, colours and
//     normals inside the footprint), continued outward with geometrically growing cells to ~900 units; outside the
//     footprint the same height function is evaluated with its block-only limits lifted (cap on the dunes, sea depth)
//     and low-frequency continuation (rolling dunes, hills, far ranges, a coast that bends away on the right so the sea
//     reaches the horizon). All extensions ramp in with smoothstep(distance outside the footprint): zero and flat at
//     the old border, so there is no seam;
//   • the same vertex-colour logic (coastTerrainColor), fine colour noise fading on large far cells;
//   • more rocks of the same kind (same displacement) along the continued shoreline and on the dunes, sparser and
//     coarser with distance; dune grass, sage and a few pines via scenes/vegetation.js;
//   • one sea surface: the block's sim inside the footprint, faded to an analytic wave field (the block's swell plus a
//     longer swell further out, shader ripples on tap) near the old border; same colours, absorption, foam, caustics;
//   • a sky and aerial haze (engine fog with the sky's horizon colour) to the horizon.
//
//   import { createCoastExtended } from './scenes/coast-extended.js';
//   const x = createCoastExtended(engine, scene, { seed: 7 });
//   const cam = new E.OrbitCamera({ ...x.camera, mode: 'tilt', tiltDeg: 1.5 });
//   const vp = engine.addViewport({ element, scene, camera: cam, ...x.viewport });
//   x.onPointer(pointerEvent, vp)    // press on water → ripple (sim in the centre, shader ripple outside)
//   x.setOutline(true)               // dashed outline of the original block footprint
//   x.dispose();
//
// The terrain / sea grids are culled to the camera's horizontal view wedge (+ margin), so use mode 'tilt' or keep
// orbiting small. Hooks (scene.update / onOpaque / onShadow / onTransparent) are chained and restored by dispose.

import * as E from '../engine.js';
import { createCoast, COAST_DIMS, COAST_ENV, coastTerrainColor, _coastInternal as CI } from './coast.js';
import { createVegetation } from './vegetation.js';

const V = E.vec3;
const cl = (x) => Math.max(0, Math.min(1, x));
const sm = (a, b, x) => { const t = cl((x - a) / (b - a)); return t * t * (3 - 2 * t); };

// ───────────────────────────── camera ─────────────────────────────
/**
 * OrbitCamera options for a square viewport: the block's yaw, the block centre a little below the middle,
 * the horizon at `horizon` (NDC, +1 = top; 0.62 ≈ 19 % from the top). The look-down angle at the block centre follows
 * from the fov: tan(pitch) = horizon · tan(fov / 2), depression = pitch + atan(-block · tan(fov / 2)).
 */
export function coastExtendedCamera({ fov = 60, yaw = 0.62, horizon = 1.02, block = 0.02, distance = 2.3 } = {}) {
  const t = Math.tan((fov * Math.PI) / 360);
  const pitch = Math.atan(horizon * t), dep = pitch + Math.atan(-block * t);
  const C = [0, COAST_DIMS.base + COAST_DIMS.level, 0];
  const eye = [C[0] + distance * Math.cos(dep) * Math.sin(yaw), C[1] + distance * Math.sin(dep), C[2] + distance * Math.cos(dep) * Math.cos(yaw)];
  const target = [eye[0] - distance * Math.cos(pitch) * Math.sin(yaw), eye[1] - distance * Math.sin(pitch), eye[2] - distance * Math.cos(pitch) * Math.cos(yaw)];
  return { target, yaw, pitch, distance, fov, near: 0.12, far: 5000, minPitch: -0.2, maxPitch: 1.4, minDistance: 2, maxDistance: 12 };
}
export const COAST_EXT_CAMERA = coastExtendedCamera();
export const COAST_EXT_VIEWPORT = { radius: 0 };
export const COAST_EXT_SKY = { zenith: '#4C7DAE', horizon: '#B5CAD8', haze: 0.006 };

// ───────────────────────────── extended height (pure) ─────────────────────────────
/**
 * Same world as the block's makeShape(seed), continued past the footprint. Inside the footprint (and on its border)
 * heightAt === shape.height exactly; outside, the extensions ramp in with smoothstep(0, ·, distance outside).
 * Returns { heightAt(x, z) (y above the slab bottom), coastAt(x, z) (signed: > 0 sea), sdf(x, z), dims }.
 */
const HEAD = { b: -3.0, w: 1.0, reach: 1.7, height: 0.4 };   // the headland: across-view position, half width, how far it comes forward, spine height
export function makeExtendedShape(shape, seed = 7) {
  const { level, seaDepth, slab } = COAST_DIMS;
  const hw = slab.width / 2, hd = slab.depth / 2, r = slab.radius;
  const n = shape.noise, n2 = E.makeNoise(seed + 211);
  const yaw0 = 0.62, cy = Math.cos(yaw0), sy = Math.sin(yaw0);   // the block's viewing direction (fixed in the world)
  const sdf = (x, z) => CI.rrSdf(x, z, hw, hd, r);
  const coastAt = (x, z, sd = sdf(x, z)) => {
    let s = shape.coast(x, z);
    if (sd <= 0) return s;
    const W = sm(0, 2.4, sd), Wf = sm(1, 16, sd);
    const b = x * cy - z * sy, a = -(x * sy + z * cy);   // right of / away from the block view
    s += W * 0.22 * n2.fbm2(x * 0.21 + 3.1, z * 0.21 - 1.7, { octaves: 3 });   // bays and points beyond the block
    // a rocky headland curving forward on the left, a few units from the block
    s -= sm(0.6, 2.2, sd) * HEAD.reach * Math.exp(-(((b - HEAD.b) / HEAD.w) ** 2)) * sm(-2.5, 1.0, a) * (1 + 0.25 * n2.fbm2(x * 0.7, z * 0.7, { octaves: 2 }));
    // the coast turns away on the right (open sea to the horizon): smooth union with a second, receding shoreline;
    // both are distance-like, so the union keeps the land profile's scale (no cliff where they meet)
    const s1 = (b - 3.5 - 0.42 * Math.max(0, a)) / 1.09 + 1.4 * n2.fbm2(x * 0.05 - 9.2, z * 0.05 + 4.4, { octaves: 3 });
    const k = 2.0, um = 0.5 * (s + s1 + Math.sqrt((s - s1) * (s - s1) + k * k));
    return s + Wf * (um - s);
  };
  const heightAt = (x, z) => {
    const sd = sdf(x, z);
    if (sd <= 0) return shape.height(x, z);
    const W = sm(0, 2.4, sd), Wf = sm(1, 16, sd);
    const s = coastAt(x, z, sd);
    if (s >= 0) {
      // the block's profile, then deeper water further out (the block bottoms out at seaDepth)
      let y = level - 0.015 - seaDepth * (1 - Math.exp(-s * 1.4)) + 0.02 * sm(0, 0.18, s) * n.fbm2(x * 3.2, z * 3.2, { octaves: 3 });
      // slowly, so the shelf does not show a step at the old border
      y -= sm(0, 6, sd) * 0.45 * (1 - Math.exp(-s * 0.25)) + Wf * 2.2 * (1 - Math.exp(-s * 0.05));
      return y;
    }
    const u = -s;
    const dune = 0.05 * sm(0.22, 0.75, u) * (0.6 + 0.4 * n.fbm2(x * 2.3 + 11, z * 2.3, { octaves: 3 }));
    const raw = level - 0.015 + u * 0.16 + dune;
    // the block caps the dunes at level + 0.13; outside the cap rolls on as the block's dunes (hummocks, ridges,
    // blowouts at the block's own scale), then hills, then far ranges
    const roll = sm(0.35, 1.3, u) * (0.035 + 0.075 * n2.fbm2(x * 0.75 + 5.3, z * 0.75 - 2.1, { octaves: 4 }));
    const rid = 1 - Math.abs(n2.fbm2(x * 0.45 - 3.3, z * 0.8 + 7.7, { octaves: 2 }) * 1.6);
    const dunes = sm(1.0, 2.6, u) * (0.1 * n2.fbm2(x * 0.33 + 8.1, z * 0.33 - 0.7, { octaves: 3 }) + 0.05 * sm(0.2, 1, rid))
      + 0.018 * sm(0.6, 1.6, u) * n.fbm2(x * 2.3 + 31, z * 2.3 - 5, { octaves: 2 });   // hummocks
    const hills = 1.1 * sm(3, 14, u) * Math.max(0, 0.3 + n2.fbm2(x * 0.1 - 7, z * 0.1 + 4, { octaves: 4 }))
      + 9 * sm(25, 150, u) * Math.max(0, 0.25 + n2.fbm2(x * 0.011 + 1.3, z * 0.011 - 3.7, { octaves: 5 }));
    // the backdrop: vegetated coastal bluffs a few units behind the beach (gullies, spurs), and the headland's
    // rocky spine running down to the sea on the left — the view's upper part is near, designed landform
    const b = x * cy - z * sy, a = -(x * sy + z * cy);
    const amp = 0.62 + 0.3 * n2.fbm2(x * 0.16 + 4.1, z * 0.16 - 2.2, { octaves: 2 });
    const prof = sm(1.7, 4.4, u) * (1 - 0.25 * sm(6, 11, u));
    const gully = 0.1 * n2.fbm2(x * 0.9 + 2.3, z * 0.9 - 6.1, { octaves: 4 }) + 0.035 * n2.fbm2(x * 2.6 - 1.1, z * 2.6 + 3.3, { octaves: 3 });
    const spine = HEAD.height * Math.exp(-(((b - HEAD.b) / (HEAD.w * 0.55)) ** 2)) * sm(0.15, 1.0, u) * sm(-2.6, 0.5, a);
    const bd = sm(0.8, 2.6, sd) * (prof * (amp + gully * sm(1.7, 3.4, u)) + spine * (1 + 0.4 * gully));
    const cap = level + 0.13 + W * (roll + dunes) + Wf * hills + bd;
    return Math.min(cap, raw + W * dunes + Wf * hills + bd);
  };
  /** Scrub cover of the bluffs and headland (0..1): the slopes read vegetated, not bare sand. */
  const coverAt = (x, z) => {
    const sd = sdf(x, z); if (sd <= 0) return 0;
    const u = -coastAt(x, z, sd), b = x * cy - z * sy;
    const head = Math.exp(-(((b - HEAD.b) / (HEAD.w * 0.7)) ** 2)) * sm(0.2, 0.8, u);
    return sm(0.8, 2.6, sd) * cl(Math.max(sm(1.5, 2.8, u), head) * (0.55 + 0.6 * n2.fbm2(x * 0.8 - 4.4, z * 0.8 + 1.9, { octaves: 3 })));
  };
  return { heightAt, coastAt, coverAt, sdf, hw, hd, r };
}

// ───────────────────────────── grids ─────────────────────────────
/** Axis coordinates: the block's own grid lines (-hw + i·dx) for |u| ≤ uFine, then cells growing by `ratio`. */
function axisCoords(uFine, ratio, maxDist) {
  const { slab, nx } = COAST_DIMS, dx = slab.width / nx, hw = slab.width / 2, h = nx / 2;
  const pos = [];
  for (let u = 0; u <= uFine; u++) pos.push(-hw + (u + h) * dx);
  let st = dx;
  while (pos[pos.length - 1] < maxDist) { st *= ratio; pos.push(pos[pos.length - 1] + st); }
  const neg = [];
  for (let u = 1; u <= uFine; u++) neg.push(-hw + (h - u) * dx);
  st = dx;
  while (neg[neg.length - 1] > -maxDist) { st *= ratio; neg.push(neg[neg.length - 1] - st); }
  return Float64Array.from([...neg.reverse(), ...pos]);
}
function camFrame(cam) {
  const p = cam.pitch, y = cam.yaw, d = cam.distance, t = cam.target;
  const eye = [t[0] + d * Math.cos(p) * Math.sin(y), t[1] + d * Math.sin(p), t[2] + d * Math.cos(p) * Math.cos(y)];
  return { eye, fwd: [-Math.sin(y), -Math.cos(y)], right: [Math.cos(y), -Math.sin(y)] };
}
/** Per-quad keep test against the camera's horizontal wedge (lim radians either side) — conservative. */
function wedge(xs, zs, cam, lim) {
  const { eye, fwd, right } = camFrame(cam);
  const NX = xs.length, NZ = zs.length, ang = new Float32Array(NX * NZ), near = new Uint8Array(NX * NZ);
  for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) {
    const dx = xs[i] - eye[0], dz = zs[j] - eye[2], k = j * NX + i;
    ang[k] = Math.atan2(dx * right[0] + dz * right[1], dx * fwd[0] + dz * fwd[1]);
    near[k] = dx * dx + dz * dz < 20 ? 1 : 0;   // steep look-down: the bottom corners sit at wide horizontal angles close to the eye
  }
  return (i, j) => {
    const a = j * NX + i, b = a + 1, c = a + NX + 1, d = a + NX;
    if (near[a] | near[b] | near[c] | near[d]) return true;
    const mn = Math.min(ang[a], ang[b], ang[c], ang[d]), mx = Math.max(ang[a], ang[b], ang[c], ang[d]);
    return mx - mn < Math.PI && mx >= -lim && mn <= lim;
  };
}

function buildTerrain(shape, ext, pal, cam, lim, o) {
  const { slab, nx, level } = COAST_DIMS, dx = slab.width / nx;
  const xs = axisCoords(o.terrainFine ?? 214, o.terrainRatio ?? 1.03, o.terrainExtent ?? 900), zs = xs;
  const NX = xs.length, NZ = zs.length, NN = NX * NZ;
  const keep = wedge(xs, zs, cam, lim);
  const kq = new Uint8Array((NX - 1) * (NZ - 1)), need = new Uint8Array(NN), used = new Int32Array(NN).fill(-1);
  let nq = 0;
  for (let j = 0; j < NZ - 1; j++) for (let i = 0; i < NX - 1; i++) if (keep(i, j)) {
    kq[j * (NX - 1) + i] = 1; nq++;
    const a = j * NX + i;
    used[a] = used[a + 1] = used[a + NX] = used[a + NX + 1] = 0;
  }
  for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) if (used[j * NX + i] === 0)
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const ii = i + a, jj = j + b; if (ii >= 0 && jj >= 0 && ii < NX && jj < NZ) need[jj * NX + ii] = 1; }
  const Hn = new Float32Array(NN);
  for (let k = 0; k < NN; k++) if (need[k]) Hn[k] = ext.heightAt(xs[k % NX], zs[(k / NX) | 0]);
  let nv = 0;
  for (let k = 0; k < NN; k++) if (used[k] === 0) used[k] = nv++;
  const P = new Float32Array(nv * 3), Nn = new Float32Array(nv * 3), U = new Float32Array(nv * 2), C = new Float32Array(nv * 3);
  const color = coastTerrainColor(shape, pal), H0 = shape.height, e = dx * 0.7;
  const g0 = E.color(pal.grass), scrub = [g0[0] * 0.62, g0[1] * 0.7, g0[2] * 0.55];
  const coastNoise = (x, z) => shape.noise.value2(x * 7 + 3, z * 7 - 1);
  for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) {
    const k = j * NX + i, v = used[k]; if (v < 0) continue;
    const x = xs[i], z = zs[j], y = Hn[k];
    let n;
    if (ext.sdf(x, z) < 0.06) n = V.norm([-(H0(x + e, z) - H0(x - e, z)) / (2 * e), 1, -(H0(x, z + e) - H0(x, z - e)) / (2 * e)]);   // the block's own normal
    else {
      const il = Math.max(0, i - 1), ir = Math.min(NX - 1, i + 1), jd = Math.max(0, j - 1), ju = Math.min(NZ - 1, j + 1);
      const hx = (Hn[j * NX + ir] - Hn[j * NX + il]) / (xs[ir] - xs[il]), hz = (Hn[ju * NX + i] - Hn[jd * NX + i]) / (zs[ju] - zs[jd]);
      n = V.norm([-hx, 1, -hz]);
    }
    const cell = Math.max(xs[Math.min(NX - 1, i + 1)] - xs[i], zs[Math.min(NZ - 1, j + 1)] - zs[j]);
    let c = color(x, z, y, n, 1 - sm(0.022, 0.08, cell));
    // bluffs: the block's grass and rock colours, darker scrub on the slopes, rock where it is steepest
    const cov = ext.coverAt(x, z);
    if (cov > 0) {
      const k = cov * (1 - sm(0.62, 0.5, n[1]));
      const sc = 0.78 + 0.22 * coastNoise(x, z);
      c = [c[0] + (scrub[0] * sc - c[0]) * k, c[1] + (scrub[1] * sc - c[1]) * k, c[2] + (scrub[2] * sc - c[2]) * k];
    }
    P[v * 3] = x; P[v * 3 + 1] = y; P[v * 3 + 2] = z;
    Nn.set(n, v * 3); C.set(c, v * 3); U[v * 2] = cell;
  }
  const I = new Uint32Array(nq * 6);
  let t = 0;
  for (let j = 0; j < NZ - 1; j++) for (let i = 0; i < NX - 1; i++) if (kq[j * (NX - 1) + i]) {
    const a = used[j * NX + i], b = used[j * NX + i + 1], c = used[(j + 1) * NX + i + 1], d = used[(j + 1) * NX + i];
    I[t++] = a; I[t++] = c; I[t++] = b; I[t++] = a; I[t++] = d; I[t++] = c;
  }
  void level;
  return { mesh: CI.rawMesh(P, Nn, U, C, I), grid: [NX, NZ] };
}

function buildSea(ext, cam, lim, o) {
  const { level, base } = COAST_DIMS;
  const xs = axisCoords(o.seaFine ?? 70, o.seaRatio ?? 1.025, o.seaExtent ?? 3200), zs = xs;
  const NX = xs.length, NZ = zs.length, NN = NX * NZ;
  const keep = wedge(xs, zs, cam, lim);
  const kq = new Uint8Array((NX - 1) * (NZ - 1)), used = new Int32Array(NN).fill(-1);
  for (let j = 0; j < NZ - 1; j++) for (let i = 0; i < NX - 1; i++) if (keep(i, j)) {
    kq[j * (NX - 1) + i] = 1;
    const a = j * NX + i;
    used[a] = used[a + 1] = used[a + NX] = used[a + NX + 1] = 0;
  }
  const bed = new Float32Array(NN);
  for (let k = 0; k < NN; k++) if (used[k] === 0) bed[k] = level - ext.heightAt(xs[k % NX], zs[(k / NX) | 0]);
  // drop quads that are dry land at all four corners (with a margin for waves)
  let nq = 0;
  for (let j = 0; j < NZ - 1; j++) for (let i = 0; i < NX - 1; i++) {
    const q = j * (NX - 1) + i; if (!kq[q]) continue;
    const a = j * NX + i;
    if (Math.max(bed[a], bed[a + 1], bed[a + NX], bed[a + NX + 1]) < -0.03) kq[q] = 0; else nq++;
  }
  used.fill(-1);
  for (let j = 0; j < NZ - 1; j++) for (let i = 0; i < NX - 1; i++) if (kq[j * (NX - 1) + i]) { const a = j * NX + i; used[a] = used[a + 1] = used[a + NX] = used[a + NX + 1] = 0; }
  let nv = 0;
  for (let k = 0; k < NN; k++) if (used[k] === 0) used[k] = nv++;
  const P = new Float32Array(nv * 3), Nn = new Float32Array(nv * 3), U = new Float32Array(nv * 2), C = new Float32Array(nv * 3);
  const wl = base + level;
  for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) {
    const k = j * NX + i, v = used[k]; if (v < 0) continue;
    P[v * 3] = xs[i]; P[v * 3 + 1] = wl; P[v * 3 + 2] = zs[j];
    Nn[v * 3 + 1] = 1; C[v * 3] = 1;
    U[v * 2] = Math.max(xs[Math.min(NX - 1, i + 1)] - xs[i], zs[Math.min(NZ - 1, j + 1)] - zs[j]);
    U[v * 2 + 1] = bed[k];
  }
  const I = new Uint32Array(nq * 6);
  let t = 0;
  for (let j = 0; j < NZ - 1; j++) for (let i = 0; i < NX - 1; i++) if (kq[j * (NX - 1) + i]) {
    const a = used[j * NX + i], b = used[j * NX + i + 1], c = used[(j + 1) * NX + i + 1], d = used[(j + 1) * NX + i];
    I[t++] = a; I[t++] = c; I[t++] = b; I[t++] = a; I[t++] = d; I[t++] = c;
  }
  return { mesh: CI.rawMesh(P, Nn, U, C, I), grid: [NX, NZ] };
}

// ───────────────────────────── the block's elements, continued at the block's density ─────────────────────────────
/**
 * Dart-throwing over the visible ground (camera wedge, within `reach` of the eye) with per-zone densities taken from the
 * block itself: the block holds 5 boulders on its ~2.3 x 1.2 shore band (≈ 1.8 / unit²) and 2 sea stacks offshore.
 * Rocky stretches alternate with open sand (low-frequency noise); bigger boulders bring smaller satellites, as the
 * block's back-left cluster does. Pebbles line the wet sand. Everything fades in from the old border.
 */
function scatter(ext, cam, lim, seed, reach, fn) {
  const rnd = E.makeNoise(seed).rand;
  const { eye, fwd, right } = camFrame(cam);
  const S = reach, N = Math.round((fn.candidates || 30) * (2 * S) * (2 * S));
  for (let k = 0; k < N; k++) {
    const x = eye[0] + (rnd() * 2 - 1) * S, z = eye[2] + (rnd() * 2 - 1) * S;
    const dxe = x - eye[0], dze = z - eye[2], d = Math.hypot(dxe, dze);
    if (d > S) continue;
    const a = Math.atan2(dxe * right[0] + dze * right[1], dxe * fwd[0] + dze * fwd[1]);
    if (Math.abs(a) > lim && d > 1.2) continue;
    fn(x, z, d, rnd);
  }
}

function placeRocks(ext, cam, lim, seed, o = {}) {
  const { level } = COAST_DIMS;
  const rn = E.makeNoise(seed + 510);
  const { eye } = camFrame(cam);
  const rocks = [], pebbles = [];
  const grid = new Map(), cellK = (x, z) => Math.floor(x / 0.4) + ',' + Math.floor(z / 0.4);
  const free = (x, z, rad) => {
    const ci = Math.floor(x / 0.4), cj = Math.floor(z / 0.4);
    for (let j = cj - 1; j <= cj + 1; j++) for (let i = ci - 1; i <= ci + 1; i++) for (const q of grid.get(i + ',' + j) || []) if (Math.hypot(q.x - x, q.z - z) < (q.rad + rad) * 1.15) return false;
    return true;
  };
  const push = (rk) => { rk.i = rocks.length; rocks.push(rk); const k = cellK(rk.x, rk.z); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(rk); };
  const place = (x, z, rad, stack, rnd) => {
    if (ext.sdf(x, z) < rad * 1.4 + 0.03 || !free(x, z, rad)) return null;
    const y0 = ext.heightAt(x, z);
    let sy = 0.6 + 0.3 * rnd(), lift = 0.45;
    if (stack) { sy = Math.max(1, (level + 0.1 - y0) / (rad * 1.45)); lift = 0.45; if (sy > 4.5) return null; }   // the block's sea-stack rule
    const rk = { x, z, rad, sy, lift, y: y0 + rad * sy * lift, stack: sy > 1.5, dist: Math.hypot(x - eye[0], z - eye[2], y0 - eye[1]), tint: 0.9 + 0.2 * rnd() };
    push(rk);
    return rk;
  };
  const dens = o.rockDensity ?? 1;
  const fn = (x, z, d, rnd) => {
    const s = ext.coastAt(x, z);
    const rocky = sm(-0.2, 0.25, rn.fbm2(x * 0.55 + 1.7, z * 0.55 - 3.3, { octaves: 2 }));
    const fall = 1 / (1 + (d / 10) ** 2);
    let rate = 0, stack = false;
    if (s > -1.1 && s < 0.12) rate = 2.2 * (0.6 + 1.3 * rocky);              // shore band: boulders on the beach and at the waterline
    else if (s >= 0.12 && s < 0.3) rate = 1.8 * (0.5 + rocky);               // boulders in the surf
    else if (s >= 0.3 && s < 1.35) { rate = 1.3 * (0.5 + rocky) * sm(1.35, 0.9, s); stack = true; }   // offshore stacks (the block: 2 in ~2 unit² of sea)
    else if (s <= -1.1 && s > -6) rate = 0.25 * rocky * rocky;               // outcrops in the dunes
    if (rnd() > (rate * dens * fall) / fn.candidates) return;
    const big = rnd();
    const rad = stack ? 0.08 + 0.08 * rnd() : 0.06 + 0.12 * big ** 1.6;
    const rk = place(x, z, rad, stack, rnd);
    if (!rk || stack || rad < 0.12) return;
    // satellites around a big boulder (the block's back-left cluster)
    const n = 1 + Math.floor(rnd() * 3);
    for (let q = 0; q < n; q++) {
      const ang = rnd() * 6.283, r2 = 0.03 + 0.05 * rnd(), dd = rad * 1.05 + r2 * (1.1 + rnd());
      place(x + Math.cos(ang) * dd, z + Math.sin(ang) * dd, r2, false, rnd);
    }
  };
  fn.candidates = 30;
  scatter(ext, cam, lim, seed + 509, o.reach ?? 18, fn);
  // pebbles on the wet sand and in the swash (only near: they are a few pixels at most further away)
  const pf = (x, z, d, rnd) => {
    const s = ext.coastAt(x, z);
    if (s < -0.22 || s > 0.1) return;
    const rocky = sm(-0.3, 0.2, rn.fbm2(x * 0.55 + 1.7, z * 0.55 - 3.3, { octaves: 2 }));
    if (rnd() > (60 * (0.3 + rocky) * sm(9, 4, d)) / pf.candidates) return;
    const rad = 0.008 + 0.016 * rnd() ** 2;
    if (ext.sdf(x, z) < 0.25 * rnd() + 0.03 || !free(x, z, rad * 0.5)) return;
    const y0 = ext.heightAt(x, z);
    pebbles.push({ x, z, rad, sy: 0.45 + 0.25 * rnd(), y: y0 + rad * 0.12, rot: rnd() * 6.283, tint: 0.85 + 0.35 * rnd(), dist: Math.hypot(x - eye[0], z - eye[2]) });
  };
  pf.candidates = 120;
  scatter(ext, cam, lim, seed + 911, 9, pf);
  return { rocks, pebbles };
}
function buildRocks(rocks, pebbles, seed, pxScale, flat, pal) {
  const { base } = COAST_DIMS;
  const rng = E.makeNoise(seed + 31 + 1000);
  const sand = E.color(pal.sand);
  const parts = [];
  const paint = (m, c) => { for (let k = 0; k < m.colors.length; k += 3) { m.colors[k] = c[0]; m.colors[k + 1] = c[1]; m.colors[k + 2] = c[2]; } return m; };
  for (const rk of rocks) {
    const px = (rk.rad * Math.max(1, rk.sy) * pxScale) / rk.dist;
    const detail = flat ? 2 : px > 45 ? 4 : px > 14 ? 3 : 2;
    const i = rk.i + 7;   // continue the block's rock index (the block uses 0..6): same displacement rule
    const m = E.icosphere({ radius: rk.rad, detail, flat, displace: (v) => 0.22 * rng.simplex3(v[0] * 2.1 + i * 3, v[1] * 2.1, v[2] * 2.1) });
    const rot = rk.stack ? [0.04 * i, i * 1.3, 0.03] : [0.2 * i, i * 1.3, 0.1 * i];
    parts.push(paint(E.transformMesh(m, E.mat4.trs([rk.x, base + rk.y, rk.z], rot, [1.15, rk.sy, 1])), [rk.tint, rk.tint, rk.tint]));
  }
  const pebbleParts = [];
  for (const pb of pebbles) {
    const m = E.icosphere({ radius: pb.rad, detail: pb.dist < 3.5 ? 2 : 1, flat, displace: (v) => 0.12 * rng.simplex3(v[0] * 1.7 + pb.x * 9, v[1] * 1.7, v[2] * 1.7 + pb.z * 9) });
    const t = pb.tint, c = [t * (0.75 + 0.25 * sand[0] / sand[2] * 0.6), t * 0.98, t * 0.95];
    pebbleParts.push(paint(E.transformMesh(m, E.mat4.trs([pb.x, base + pb.y, pb.z], [0, pb.rot, 0], [1.25, pb.sy, 1])), c));
  }
  return {
    mesh: parts.length ? E.mergeMeshes(parts) : null,
    pebbles: pebbleParts.length ? E.mergeMeshes(pebbleParts) : null,
  };
}

// ───────────────────────────── vegetation (clumps, via scenes/vegetation.js) ─────────────────────────────
function plantVegetation(ext, cam, lim, seed, budget, rocks) {
  const { level, base } = COAST_DIMS;
  const nn = E.makeNoise(seed + 17);
  const out = [];
  const hitsRock = (x, z, pad) => rocks.some((q) => Math.abs(q.x - x) < 0.4 && Math.hypot(q.x - x, q.z - z) < q.rad * 1.25 + pad);
  const ok = (x, z) => {
    const sd = ext.sdf(x, z); if (sd < 0.03) return null;
    const u = -ext.coastAt(x, z); if (u < 0.3) return null;
    const y = ext.heightAt(x, z); if (y < level + 0.035) return null;
    return { y, u, sd };
  };
  let pines = 0;
  const fn = (x, z, d, rnd) => {
    if (out.length >= budget) return;
    const g = ok(x, z); if (!g) return;
    const patch = 0.45 + 0.55 * nn.fbm2(x * 0.9, z * 0.9, { octaves: 3 });   // grass patches and open sand, like the block's grass colour patches
    const cov = ext.coverAt(x, z);
    const fall = 1 / (1 + (d / 8) ** 2);
    const rate = (6 * sm(0.3, 0.8, g.u) * cl(patch * 1.5) * (1 - cov) + 5 * cov) * sm(0.03, 0.6, g.sd) * fall;
    if (rnd() > rate / fn.candidates) return;
    const far = cl((d - 3) / 10), r = rnd();
    // a clump: dune grass tufts (most), sage, or a pine grove on the bluffs
    if (cov > 0.25 && r < 0.3 * cov && pines < 90) {
      const n = 3 + Math.floor(rnd() * 5);
      for (let q = 0; q < n; q++) {
        const px = x + (rnd() - 0.5) * 0.55, pz = z + (rnd() - 0.5) * 0.55, gg = ok(px, pz);
        if (!gg || hitsRock(px, pz, 0.05)) continue;
        pines++;
        out.push({ pos: [px, base + gg.y - 0.006, pz], yaw: rnd() * 6.283, species: 'pinyon', scale: 0.24 + 0.22 * rnd(), tint: [0.86 + 0.08 * rnd(), 0.9, 0.84] });
      }
      return;
    }
    const sage = g.u > 0.7 && r < 0.3 + 0.6 * cov;
    const n = sage ? 2 + Math.floor(rnd() * 3) : 4 + Math.floor(rnd() * 7), R = sage ? 0.08 : 0.06 + 0.07 * rnd();
    for (let q = 0; q < n; q++) {
      const ang = rnd() * 6.283, rr = R * Math.sqrt(rnd()), px = x + Math.cos(ang) * rr, pz = z + Math.sin(ang) * rr, gg = ok(px, pz);
      if (!gg || hitsRock(px, pz, 0.015)) continue;
      out.push(sage
        ? { pos: [px, base + gg.y - 0.004, pz], yaw: rnd() * 6.283, species: 'sage', scale: 0.07 + 0.06 * rnd() + 0.05 * far, tint: [0.95, 1, 0.92] }
        : { pos: [px, base + gg.y - 0.003, pz], yaw: rnd() * 6.283, species: 'grass', scale: 0.07 + 0.05 * rnd() + 0.05 * far, tint: [1.0, 1.02, 0.9] });
    }
  };
  fn.candidates = 12;
  scatter(ext, cam, lim, seed + 313, 22, fn);
  return out;
}

// ───────────────────────────── WGSL ─────────────────────────────
const EXT_WGSL = /* wgsl */`
struct ExtU {
  dims: vec4f,     // half width, half depth, corner radius, sim cell
  grid: vec4f,     // nx, nz, 1/dx, 1/dz
  origin: vec4f,   // centre x, slab bottom y, centre z, water level y
  deep: vec4f,     // colour kept after 1 unit of water (linear), absorption
  shallow: vec4f,  // in-scatter tint, refraction strength
  foamC: vec4f,    // foam rgb, caustic strength
  swell: vec4f,    // dir x, dir z, amplitude, speed
  zen: vec4f,      // sky zenith rgb, debug view
  hor: vec4f,      // sky horizon rgb, outer swell amplitude
  blend: vec4f,    // sim fade width inside the border, outline on, path cap, sky reflection
  rip: array<vec4f, 16>,   // x, z, start time, amplitude
};
@group(1) @binding(0) var simTex: texture_2d<f32>;   // r: height, g: foam, b: signed bed depth, a: inside
@group(1) @binding(1) var<uniform> XU: ExtU;

fn simTexel(i: vec2i) -> vec4f {
  let mx = vec2i(i32(XU.grid.x) - 1, i32(XU.grid.y) - 1);
  return textureLoad(simTex, clamp(i, vec2i(0, 0), mx), 0);
}
fn simAt(p: vec2f) -> vec4f {
  let g = (p - XU.origin.xz + XU.dims.xy) * XU.grid.zw - vec2f(0.5);
  let fl = floor(g);
  let f = g - fl;
  let i0 = vec2i(fl);
  let a = simTexel(i0);
  let b = simTexel(i0 + vec2i(1, 0));
  let c = simTexel(i0 + vec2i(0, 1));
  let d = simTexel(i0 + vec2i(1, 1));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
// rounded-square footprint: signed distance (> 0 outside) and the sim weight (1 inside, 0 at the border)
fn footSdf(p: vec2f) -> f32 {
  let q = abs(p - XU.origin.xz) - (XU.dims.xy - vec2f(XU.dims.z));
  return length(max(q, vec2f(0.0))) + min(max(q.x, q.y), 0.0) - XU.dims.z;
}
fn simW(p: vec2f) -> f32 { return 1.0 - smoothstep(-XU.blend.x, -0.005, footSdf(p)); }
// the block's gentle swell (height, d/dx, d/dz); fw = world size of a pixel / cell (fades waves it cannot carry)
fn swellAt(p: vec2f, t: f32, fw: f32) -> vec3f {
  let dir = normalize(XU.swell.xy);
  let side = vec2f(-dir.y, dir.x);
  var dirs = array<vec2f, 3>(dir, normalize(dir + side * 0.35), normalize(dir - side * 0.5));
  var ks = array<f32, 3>(11.0, 19.0, 31.0);
  var am = array<f32, 3>(1.0, 0.45, 0.2);
  var h = 0.0;
  var gr = vec2f(0.0);
  for (var i = 0; i < 3; i++) {
    let k = ks[i];
    let d = dirs[i];
    let a = am[i] * XU.swell.z * (1.0 - smoothstep(0.5, 1.4, k * fw));
    let w = sqrt(k * 2.5) * XU.swell.w;
    let ph = dot(p, d) * k - t * w + f32(i) * 1.7;
    h += a * sin(ph);
    gr += a * k * cos(ph) * d;
  }
  return vec3f(h, gr);
}
// longer swell further out (zero inside the block; weighted by the caller)
fn outerWaves(p: vec2f, t: f32, fw: f32) -> vec3f {
  let wd = normalize(XU.swell.xy);
  var h = 0.0;
  var g = vec2f(0.0);
  var k = 2.6;
  var a = 1.0;
  for (var i = 0; i < 7; i++) {
    let ang = (f32(i) * 0.83 - 2.4) * 0.38;
    let ca = cos(ang);
    let sa = sin(ang);
    let d = vec2f(wd.x * ca - wd.y * sa, wd.x * sa + wd.y * ca);
    let w = sqrt(2.5 * k) * XU.swell.w;
    let ph = dot(p, d) * k - t * w + f32(i) * 2.3;
    let fade = 1.0 - smoothstep(0.4, 1.2, k * fw);
    h += a * fade * sin(ph);
    g += a * fade * k * cos(ph) * d;
    k *= 1.41;
    a *= 0.66;
  }
  return vec3f(h, g) * XU.hor.w;
}
fn ripplesAt(p: vec2f, t: f32) -> vec4f {   // height, gradient, foam
  var o = vec4f(0.0);
  for (var i = 0; i < 16; i++) {
    let R = XU.rip[i];
    if (R.w <= 0.0) { continue; }
    let age = t - R.z;
    if (age < 0.0 || age > 7.0) { continue; }
    let dv = p - R.xy;
    let r = length(dv) + 1e-4;
    let dir = dv / r;
    let fr = r - 0.3 * age;
    let w = 0.03 + 0.07 * age;
    let env = exp(-fr * fr / (w * w)) * exp(-age * 0.75) / sqrt(1.0 + 6.0 * r);
    let s = sin(42.0 * fr);
    o.x += R.w * s * env;
    let dhr = R.w * env * (42.0 * cos(42.0 * fr) - s * 2.0 * fr / (w * w));
    o.y += dhr * dir.x;
    o.z += dhr * dir.y;
    o.w += R.w * 10.0 * env * exp(-age * 1.6);
  }
  return o;
}
fn hash21(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453); }
fn hash22(p: vec2f) -> vec2f {
  let q = vec2f(dot(p, vec2f(127.1, 311.7)), dot(p, vec2f(269.5, 183.3)));
  return fract(sin(q) * 43758.5453);
}
fn vnoise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (vec2f(3.0) - 2.0 * f);
  let a = mix(hash21(i), hash21(i + vec2f(1.0, 0.0)), u.x);
  let b = mix(hash21(i + vec2f(0.0, 1.0)), hash21(i + vec2f(1.0, 1.0)), u.x);
  return mix(a, b, u.y);
}
fn foamTex(p: vec2f, t: f32) -> f32 {
  let a = vnoise(p * 34.0 + vec2f(t * 0.35, -t * 0.2));
  let b = vnoise(p * 71.0 - vec2f(t * 0.25, t * 0.4));
  return a * 0.65 + b * 0.35;
}
fn cellEdge(p: vec2f, t: f32) -> f32 {
  let ip = floor(p);
  let fp = fract(p);
  var d1 = 8.0;
  var d2 = 8.0;
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) {
      let g = vec2f(f32(i), f32(j));
      let hh = hash22(ip + g);
      let o = vec2f(0.5) + 0.42 * sin(vec2f(t) * (vec2f(0.6) + 0.5 * hh.yx) + 6.2831853 * hh);
      let d = length(g + o - fp);
      if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) { d2 = d; }
    }
  }
  return d2 - d1;
}
fn caustic(p: vec2f, t: f32) -> f32 {
  let a = cellEdge(p * 7.0, t * 0.9);
  let b = cellEdge(p * 9.5 + vec2f(3.1, 1.7), t * 1.2);
  return exp(-a * 9.0) * 0.6 + exp(-b * 11.0) * 0.4;
}
fn skyCol(d: vec3f) -> vec3f {
  let h = max(d.y, 0.0);
  var c = mix(XU.hor.rgb, XU.zen.rgb, pow(sat(h / 0.55), 0.6));
  let L = normalize(F.sunDir.xyz);
  c += XU.hor.rgb * 0.18 * pow(sat(dot(normalize(d), L)), 6.0) * (1.0 - sat(h * 2.0));
  return c;
}
`;

const SEA_WGSL = /* wgsl */`
struct WOut {
  @builtin(position) pos: vec4f,
  @location(0) wp: vec3f,
  @location(1) bed: f32,
  @location(2) cell: f32,
};
@vertex fn vs_sea(@location(0) p: vec3f, @location(1) n: vec3f, @location(2) uv: vec2f, @location(3) col: vec3f) -> WOut {
  var o: WOut;
  let t = F.camPos.w;
  let ws = simW(p.xz);
  var bed = uv.y;
  var hs = 0.0;
  if (ws > 0.0) { let s = simAt(p.xz); hs = s.x; bed = mix(bed, s.z, ws); }
  let sw = swellAt(p.xz, t, uv.x);
  let wo = smoothstep(0.0, 1.5, footSdf(p.xz));
  let ow = outerWaves(p.xz, t, uv.x);
  let rp = ripplesAt(p.xz, t);
  var w = p;
  w.y = XU.origin.w + hs * ws + sw.x * sat(bed * 6.0) + ow.x * wo * sat(bed * 3.0) + rp.x * (1.0 - ws) * (1.0 - smoothstep(0.03, 0.12, uv.x));
  o.wp = w;
  o.bed = bed;
  o.cell = uv.x;
  o.pos = F.viewProj * vec4f(w, 1.0);
  return o;
}

@fragment fn fs_sea(v: WOut) -> @location(0) vec4f {
  let t = F.camPos.w;
  let fw = max(length(fwidth(v.wp.xz)), 1e-5);
  let fc = v.pos.xy;
  let vpMax = F.viewport.xy - vec2f(1.0);
  let uv = fc * F.viewport.zw;
  let aspect = F.viewport.x * F.viewport.w;
  let ws = simW(v.wp.xz);
  var s = vec4f(0.0);
  if (ws > 0.0) { s = simAt(v.wp.xz); }
  let wo = smoothstep(0.0, 1.5, footSdf(v.wp.xz));
  let bedV = mix(v.bed, s.z, ws);
  let swA = sat(bedV * 6.0);
  let rp = ripplesAt(v.wp.xz, t);

  // normal: sim slope (centre) + the block's swell + capillary detail + outer swell + tap ripples
  let e = XU.dims.w;
  var g = vec2f(0.0);
  if (ws > 0.0) {
    let hx = simAt(v.wp.xz + vec2f(e, 0.0)).x - simAt(v.wp.xz - vec2f(e, 0.0)).x;
    let hz = simAt(v.wp.xz + vec2f(0.0, e)).x - simAt(v.wp.xz - vec2f(0.0, e)).x;
    g = vec2f(hx, hz) / (2.0 * e) * ws;
  }
  let sw = swellAt(v.wp.xz, t, fw);
  g += sw.yz * swA;
  let rpp = v.wp.xz * 55.0;
  let cap = vec2f(vnoise(rpp + vec2f(t * 0.9, t * 0.4)), vnoise(rpp * 1.3 + vec2f(5.2 - t * 0.3, 1.7 - t * 1.0))) - vec2f(0.5);
  g += cap * 0.07 * swA * (1.0 - smoothstep(0.6, 1.3, fw * 55.0));
  let ow = outerWaves(v.wp.xz, t, fw);
  g += ow.yz * wo * sat(bedV * 3.0);
  g += rp.yz * (1.0 - ws);
  let N = normalize(vec3f(-g.x, 1.0, -g.y));
  let Vd = normalize(F.camPos.xyz - v.wp);
  let nv = clamp(dot(N, Vd), 1e-3, 1.0);

  // thickness behind the surface
  let surfD = linDepth(v.pos.z);
  let d0 = opaqueDepthAt(fc);
  let thick0 = max(linDepth(d0) - surfD, 0.0);

  // screen-space refraction (fall back when the refracted sample lies in front of the water)
  let Nv = (F.view * vec4f(N, 0.0)).xyz;
  let kref = XU.shallow.w * 0.05 * sat(thick0 * 3.0);
  var ruv = uv + vec2f(-Nv.x / aspect, Nv.y) * kref;
  var dr = opaqueDepthAt(clamp(ruv * F.viewport.xy, vec2f(0.0), vpMax));
  if (linDepth(dr) < surfD) { ruv = uv; dr = d0; }
  let hp = F.invViewProj * vec4f(vec2f(ruv.x * 2.0 - 1.0, 1.0 - ruv.y * 2.0), dr, 1.0);
  let fp = hp.xyz / hp.w;
  var bg = sampleOpaque(ruv);

  // caustics on the floor, bent by the live surface slope (centre), only where the key light reaches
  let wlev = XU.origin.w;
  let dv = wlev - fp.y;
  if (dv > 0.0 && dr < 1.0) {
    let ce = XU.dims.w * 2.0;
    var bend = vec2f(0.0);
    if (ws > 0.0) {
      bend = vec2f(simAt(fp.xz + vec2f(ce, 0.0)).x - simAt(fp.xz - vec2f(ce, 0.0)).x,
                   simAt(fp.xz + vec2f(0.0, ce)).x - simAt(fp.xz - vec2f(0.0, ce)).x) / (2.0 * ce) * ws;
    }
    let L0 = normalize(F.sunDir.xyz);
    let cp = fp.xz + L0.xz * dv * 0.6 + bend * dv * 2.0;
    let farC = smoothstep(0.35, 0.9, fw * 9.5);
    var ca = 0.12;
    if (farC < 1.0) { ca = mix(caustic(cp, t), 0.12, farC); }
    ca *= exp(-dv * 3.0) * smoothstep(0.0, 0.03, dv);
    let lit = shadowAt(fp, vec3f(0.0, 1.0, 0.0), fc);
    bg *= 1.0 + ca * XU.foamC.w * lit * sat(L0.y);
  }

  // Beer-Lambert absorption along the path, plus soft in-scatter in the water tint
  let pathL = min(distance(v.wp, fp), XU.blend.z);
  let sigma = -log(max(XU.deep.rgb, vec3f(0.002))) * XU.deep.w;
  let T = exp(-sigma * pathL);
  let L = normalize(F.sunDir.xyz);
  let sh = shadowAt(v.wp, N, fc);
  let scat = XU.shallow.rgb * XU.deep.rgb * (irradiance(vec3f(0.0, 1.0, 0.0)) * 0.12 + F.sunColor.rgb * 0.02 * mix(0.4, 1.0, sh));
  let body = bg * T + scat * (vec3f(1.0) - T);

  // Fresnel reflection (the visible sky) + key-light glint
  let f0 = 0.02;
  let fr = f0 + (1.0 - f0) * pow(sat(1.0 - nv), 5.0);
  var R = reflect(-Vd, N);
  R.y = abs(R.y);
  // the block reflects the environment; further out the visible sky takes over (same at the block, sky at the horizon)
  let refl = mix(envColor(R, 0.05, 1.0) * F.ambient.w, skyCol(R), XU.blend.w * smoothstep(0.0, 3.5, footSdf(v.wp.xz)));
  let H = normalize(L + Vd);
  let nl = sat(dot(N, L));
  let nh = sat(dot(N, H));
  let vh = sat(dot(Vd, H));
  let a = 0.12 * 0.12;
  let spec = min(D_GGX(nh, a) * V_Smith(nv, nl, a) * (f0 + (1.0 - f0) * pow(1.0 - vh, 5.0)) * F.sunColor.rgb * nl * sh, vec3f(40.0));
  var c = body * (1.0 - fr) + refl * fr + spec;

  // foam: crests (sim) and taps, and a lapping band along the shallows — the block's rule; outside the block the depth
  // comes from the baked bed (per vertex)
  let hNow = mix(rp.x, s.x, ws);
  let gap = mix(v.bed, s.z, ws) + hNow;
  let lap = 0.5 + 0.5 * sin(t * 1.4 - bedV * 60.0);
  let shore = 1.0 - smoothstep(0.0, 0.018 + 0.02 * lap, gap);
  var ft = foamTex(v.wp.xz, t);
  ft = mix(ft, 0.5, smoothstep(0.4, 1.0, fw * 34.0));
  let crest = sat(s.y * ws + rp.w * (1.0 - ws));
  let foam = sat(max(shore * (0.5 + 0.6 * ft), crest * smoothstep(0.3, 0.75, ft + crest * 0.4)));
  let foamCol = XU.foamC.rgb * (irradiance(N) * 0.9 + F.sunColor.rgb * nl * sh * 0.3);
  c = mix(c, foamCol, foam * 0.85);
  c = mix(sampleOpaque(uv), c, smoothstep(0.0, 0.006, gap));

  let dk = i32(XU.zen.w + 0.5);
  if (dk == 1) { return vec4f(vec3f(ws, wo, 0.0), 1.0); }
  if (dk == 2) { return vec4f(N * 0.5 + 0.5, 1.0); }
  if (dk == 3) { return vec4f(vec3f(foam), 1.0); }
  return vec4f(fogMix(c, v.wp), 1.0);
}

// dashed outline of the original footprint (a ribbon lying on the ground / water)
struct OOut { @builtin(position) pos: vec4f, @location(0) u: vec2f };
@vertex fn vs_line(@location(0) p: vec3f, @location(1) n: vec3f, @location(2) uv: vec2f, @location(3) col: vec3f) -> OOut {
  var o: OOut;
  o.pos = F.viewProj * vec4f(p, 1.0);
  o.u = uv;
  return o;
}
@fragment fn fs_line(v: OOut) -> @location(0) vec4f {
  let d = fract(v.u.x / 0.09);
  let aa = 0.06;
  let dash = smoothstep(0.0, aa, d) * (1.0 - smoothstep(0.55, 0.55 + aa, d));
  let edge = 1.0 - smoothstep(0.55, 1.0, abs(v.u.y));
  let a = dash * edge * XU.blend.y;
  return vec4f(vec3f(1.0, 0.97, 0.9) * 1.6 * a, a);
}
`;

const SKY_WGSL = /* wgsl */`
struct SOut { @builtin(position) pos: vec4f, @location(0) ndc: vec2f };
@vertex fn vs_sky(@builtin(vertex_index) vi: u32) -> SOut {
  var q = array<vec2f, 3>(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0));
  var o: SOut;
  o.ndc = q[vi];
  o.pos = vec4f(q[vi], 0.9999995, 1.0);
  return o;
}
@fragment fn fs_sky(v: SOut) -> @location(0) vec4f {
  let w = F.invViewProj * vec4f(v.ndc, 1.0, 1.0);
  let d = normalize(w.xyz / w.w - F.camPos.xyz);
  var c = skyCol(d);
  c += (ign(v.pos.xy) - 0.5) * 0.003;
  return vec4f(c, 1.0);
}
`;

function outlineMesh(ext, hw, r) {
  const { base, level } = COAST_DIMS;
  const P = [], N = [], U = [], C = [], I = [];
  const pts = [];
  const straight = 2 * (hw - r), arc = (Math.PI / 2) * r, per = 4 * (straight + arc), M = 720;
  for (let k = 0; k < M; k++) {
    let s = (k / M) * per;
    const side = Math.floor(s / (straight + arc)); s -= side * (straight + arc);
    let lx, lz, nx2, nz2;
    if (s < straight) { lx = -(hw - r) + s; lz = hw; nx2 = 0; nz2 = 1; }
    else { const a = (s - straight) / r; lx = (hw - r) + Math.sin(a) * r; lz = (hw - r) + Math.cos(a) * r; nx2 = Math.sin(a); nz2 = Math.cos(a); }
    // rotate the first side by side · 90°
    const ca = Math.cos(-side * Math.PI / 2), sa = Math.sin(-side * Math.PI / 2);
    pts.push([lx * ca - lz * sa, lz * ca + lx * sa, nx2 * ca - nz2 * sa, nz2 * ca + nx2 * sa, (k / M) * per]);
  }
  const w = 0.009;
  for (const [x, z, nx2, nz2, s] of pts) {
    for (const o of [-1, 1]) {
      const px = x + nx2 * w * o, pz = z + nz2 * w * o;
      const y = Math.max(ext.heightAt(px, pz), level + 0.012) + base + 0.006;
      P.push(px, y, pz); N.push(0, 1, 0); U.push(s, o); C.push(1, 1, 1);
    }
  }
  for (let k = 0; k < M; k++) {
    const a = k * 2, b = ((k + 1) % M) * 2;
    I.push(a, b, b + 1, a, b + 1, a + 1);
  }
  return CI.rawMesh(P, N, U, C, I);
}

// ───────────────────────────── createCoastExtended ─────────────────────────────
/**
 * opts: seed (7), palette (block palette keys), camera (partial coastExtendedCamera() args or OrbitCamera options:
 *       the grids are culled to its view wedge), sky (partial COAST_EXT_SKY), rockDensity (1 = the block's own), rockReach (18),
 *       blockRocks (false: all rocks, the block's and the new ones, smooth at detail 2–4 — same placement and
 *       displacement rule; true: every rock as the block's faceted detail-2 icospheres), vegetation (true) / plants (budget, 2600), outline (false),
 *       swell (0.0035), outerSwell (0.006), autoUpdate (true), pxScale (900), wedgeMargin (0.32 rad)
 * Returns { update, onPointer, dispose, ready, stats, camera, viewport, coast, setOutline(on), ext }.
 */
export function createCoastExtended(engine, scene, opts = {}) {
  const t0 = performance.now();
  const seed = opts.seed ?? 7;
  const D = COAST_DIMS, base = D.base, level = D.level;
  const camOpt = opts.camera && opts.camera.target ? { ...COAST_EXT_CAMERA, ...opts.camera } : coastExtendedCamera(opts.camera || {});
  const lim = (camOpt.fov * Math.PI) / 360 + (opts.wedgeMargin ?? 0.32);
  const skyCfg = { ...COAST_EXT_SKY, ...(opts.sky || {}) };

  // the block itself, in extended mode (no floor / skirt / walls; terrain surface and sea surface drawn here)
  const blockRocks = !!opts.blockRocks;
  const coast = createCoast(engine, scene, {
    extended: true, seed, palette: opts.palette, environment: false, autoUpdate: opts.autoUpdate, swell: opts.swell,
    rockDetail: blockRocks ? 2 : 4, rockFlat: blockRocks,
  });
  const env = { ...COAST_ENV, fog: skyCfg.haze, fogColor: skyCfg.horizon };
  if (opts.environment !== false) scene.setEnvironment(env);
  const tBlock = performance.now();

  const ext = makeExtendedShape(coast.shape, seed);
  const terr = buildTerrain(coast.shape, ext, coast.pal, camOpt, lim, opts);
  const tTerr = performance.now();
  const sea = buildSea(ext, camOpt, lim, opts);
  const tSea = performance.now();
  const { rocks, pebbles } = placeRocks(ext, camOpt, lim, seed, { rockDensity: opts.rockDensity, reach: opts.rockReach });
  const rockBuilt = buildRocks(rocks, pebbles, seed, opts.pxScale ?? 1100, blockRocks, coast.pal);
  const tRocks = performance.now();
  const items = [];
  const add = (m, mat, tr) => { const it = scene.add(m, mat, tr); items.push(it); return it; };
  add(terr.mesh, { color: '#FFFFFF', roughness: 0.82, castShadow: false }, { position: [0, base, 0] });   // the block terrain's material
  if (rockBuilt.mesh) add(rockBuilt.mesh, { color: coast.pal.rock, roughness: 0.78, clearcoat: 0.15 });   // the block rocks' material
  if (rockBuilt.pebbles) add(rockBuilt.pebbles, { color: coast.pal.rock, roughness: 0.6, clearcoat: 0.25 });
  const plants = opts.vegetation === false ? [] : plantVegetation(ext, camOpt, lim, seed, opts.plants ?? 2200, rocks);
  const { eye } = camFrame(camOpt);
  const veg = plants.length ? createVegetation(engine, scene, { instances: plants, seed: seed + 3, wind: { dir: [-0.45, -0.9], strength: 0.7 },
    lod: { eye, near: opts.lodNear ?? 0.085, far: 0.022 }, autoUpdate: opts.autoUpdate }) : null;
  const tVeg = performance.now();
  const prevFit = scene.shadow.fit;
  scene.shadow.fit = opts.shadowFit || { center: [0, 0.4, 0], radius: 3.2 };

  // ── GPU ──
  const dev = engine.device, S = GPUShaderStage, UB = GPUBufferUsage;
  const { slab, nx, nz } = D, dx = slab.width / nx, dz = slab.depth / nz;
  const U = new Float32Array(44 + 64);
  const deep = E.color(coast.pal.water), shal = E.color(coast.pal.shallow), foamC = E.color(coast.pal.foam);
  const zen = E.color(skyCfg.zenith), hor = E.color(skyCfg.horizon);
  const sdir = V.norm([-0.45, 0, -0.9]);
  U.set([slab.width / 2, slab.depth / 2, slab.radius, dx], 0);
  U.set([nx, nz, 1 / dx, 1 / dz], 4);
  U.set([0, base, 0, base + level], 8);
  U.set([deep[0], deep[1], deep[2], opts.absorption ?? 0.95], 12);
  U.set([shal[0], shal[1], shal[2], opts.refraction ?? 1.0], 16);
  U.set([foamC[0], foamC[1], foamC[2], opts.caustics ?? 1.1], 20);
  U.set([sdir[0], sdir[2], opts.swell ?? 0.0035, 1.0], 24);
  U.set([zen[0], zen[1], zen[2], opts._debugView ?? 0], 28);
  U.set([hor[0], hor[1], hor[2], opts.outerSwell ?? 0.006], 32);
  U.set([opts.simFade ?? 0.16, opts.outline ? 1 : 0, opts.pathCap ?? 6, opts.skyReflection ?? 1], 36);
  const ubuf = dev.createBuffer({ label: 'coast-ext-u', size: U.byteLength, usage: UB.UNIFORM | UB.COPY_DST });
  let disposed = false;
  const writeU = () => { if (!disposed) dev.queue.writeBuffer(ubuf, 0, U); };
  writeU();
  const lay1 = dev.createBindGroupLayout({ label: 'coast-ext', entries: [
    { binding: 0, visibility: S.VERTEX | S.FRAGMENT, texture: { sampleType: 'unfilterable-float' } },
    { binding: 1, visibility: S.VERTEX | S.FRAGMENT, buffer: { type: 'uniform' } }] });
  const bg1 = dev.createBindGroup({ layout: lay1, entries: [{ binding: 0, resource: coast.simTex.createView() }, { binding: 1, resource: { buffer: ubuf } }] });
  const lineMesh = outlineMesh(ext, slab.width / 2, slab.radius);

  let pSea = null, pSky = null, pLine = null;
  const report = (m) => { E.gpuErrors.push('coast-ext: ' + m); console.error('[coast-ext] ' + m); };
  const compile = async (label, code) => {
    const mod = dev.createShaderModule({ label, code });
    const info = await mod.getCompilationInfo();
    let bad = false;
    for (const m of info.messages) { const s = `${label} wgsl ${m.type} L${m.lineNum}:${m.linePos} ${m.message}`; if (m.type === 'error') { bad = true; report(s); } else console.warn('[coast-ext] ' + s); }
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
  const ready = (async () => {
    const [mT, mO] = await Promise.all([
      compile('coast-ext-sea', E.WGSL.frame + E.WGSL.trans + EXT_WGSL + SEA_WGSL),
      compile('coast-ext-sky', E.WGSL.frame + EXT_WGSL + SKY_WGSL),
    ]);
    const tLayout = mT && dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.frame, lay1, engine.layouts.trans] });
    const oLayout = mO && dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.frame, lay1] });
    const [a, b, c] = await Promise.all([
      mT && makePipe('coast-ext-sea', {
        layout: tLayout, vertex: { module: mT, entryPoint: 'vs_sea', buffers: [E.VERTEX_LAYOUT] },
        fragment: { module: mT, entryPoint: 'fs_sea', targets: [{ format: engine.formats.color }] },
        primitive: { cullMode: 'none' }, depthStencil: tDepth, multisample: ms }),
      mO && makePipe('coast-ext-sky', {
        layout: oLayout, vertex: { module: mO, entryPoint: 'vs_sky', buffers: [] },
        fragment: { module: mO, entryPoint: 'fs_sky', targets: [{ format: engine.formats.color }] },
        primitive: { cullMode: 'none' }, depthStencil: tDepth, multisample: ms }),
      mT && makePipe('coast-ext-line', {
        layout: tLayout, vertex: { module: mT, entryPoint: 'vs_line', buffers: [E.VERTEX_LAYOUT] },
        fragment: { module: mT, entryPoint: 'fs_line', targets: [{ format: engine.formats.color,
          blend: { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' } } }] },
        primitive: { cullMode: 'none' }, depthStencil: tDepth, multisample: ms }),
    ]);
    if (disposed) return false;
    pSea = a || null; pSky = b || null; pLine = c || null;
    scene.changed();
    const [cOk, vOk] = await Promise.all([coast.ready, veg ? veg.ready : true]);
    return !!(a && b && c && cOk && vOk);
  })();

  const drawMesh = (p, m) => { const g = engine.upload(m); p.setVertexBuffer(0, g.vb); p.setIndexBuffer(g.ib, 'uint32'); p.drawIndexed(g.count); };
  const prevO = scene.onOpaque, prevT = scene.onTransparent;
  const onOpaque = (ctx) => {
    if (prevO) prevO(ctx);
    if (disposed || !pSky) return;
    const p = ctx.pass;
    p.setPipeline(pSky); p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, bg1); p.draw(3);
  };
  const onTransparent = (ctx) => {
    if (prevT) prevT(ctx);
    if (disposed) return;
    const p = ctx.pass;
    const use = (pipe) => { p.setPipeline(pipe); p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, bg1); p.setBindGroup(2, ctx.bindGroups.trans); };
    if (pSea) { use(pSea); drawMesh(p, sea.mesh); }
    if (pLine && U[37] > 0) { use(pLine); drawMesh(p, lineMesh); }
  };
  scene.onOpaque = onOpaque; scene.onTransparent = onTransparent;

  // ── per frame ──
  let lastT = 0, busyUntil = -1;
  const update = (t) => {
    if (disposed) return;
    lastT = t;
    if (t < busyUntil && !engine.viewports.some((v) => v.scene === scene && v.live)) queueMicrotask(() => { if (!disposed) scene.changed(); });
  };
  const prevUpdate = scene.update;
  if (opts.autoUpdate !== false) scene.update = (t, dt) => { if (prevUpdate) prevUpdate(t, dt); update(t, dt); };

  // ── pointer: water in the block → the sim (as the block); water outside → a shader ripple ──
  let slot = 0;
  const ripple = (x, z, amp) => {
    U.set([x, z, lastT, amp], 44 + (slot++ % 16) * 4);
    writeU();
    busyUntil = Math.max(busyUntil, lastT + 6);
    scene.changed();
  };
  const hitPlane = (e, vp) => {
    let r;
    const cr = engine.canvas.getBoundingClientRect();
    if (vp.element) r = vp.element.getBoundingClientRect();
    else { const q = typeof vp.rect === 'function' ? vp.rect() : vp.rect || { x: 0, y: 0, w: cr.width, h: cr.height }; r = { left: cr.left + q.x, top: cr.top + q.y, width: q.w, height: q.h }; }
    if (!r.width || !r.height) return null;
    const x = ((e.clientX - r.left) / r.width) * 2 - 1, y = 1 - ((e.clientY - r.top) / r.height) * 2;
    const aspect = vp.px && vp.px.h ? vp.px.w / vp.px.h : r.width / r.height;
    const m = vp.camera.matrices(aspect).invViewProj;
    const a = E.mat4.transformPoint(m, [x, y, 0]), b = E.mat4.transformPoint(m, [x, y, 1]);
    const dy = b[1] - a[1], wl = base + level;
    if (dy > -1e-6) return null;
    const k = (wl - a[1]) / dy;
    const px = a[0] + (b[0] - a[0]) * k, pz = a[2] + (b[2] - a[2]) * k;
    if (ext.sdf(px, pz) <= 0) return null;   // inside the block the sim decides
    if (ext.heightAt(px, pz) > level - 0.004) return null;
    if (rocks.some((q) => Math.hypot(q.x - px, q.z - pz) < q.rad * 1.1 && base + q.y + q.rad * q.sy * 0.6 > wl)) return null;
    return [px, pz];
  };
  const drags = new Map();
  const onPointer = (e, vp) => {
    if (disposed || !vp) return false;
    if (coast.onPointer(e, vp)) return true;   // the block's own sim ripples / wakes
    const type = e.type;
    if (type === 'pointerdown' || type === 'click') {
      const p = hitPlane(e, vp); if (!p) return false;
      ripple(p[0], p[1], 0.012);
      if (type === 'pointerdown') drags.set(e.pointerId, { p });
      vp.invalidate?.();
      return true;
    }
    const d = drags.get(e.pointerId);
    if (type === 'pointerup' || type === 'pointercancel' || type === 'lostpointercapture') { drags.delete(e.pointerId); return !!d; }
    if (type !== 'pointermove' || !d) return false;
    const p = hitPlane(e, vp);
    if (p && Math.hypot(p[0] - d.p[0], p[1] - d.p[1]) > 0.06) { ripple(p[0], p[1], 0.004); d.p = p; }
    return true;
  };
  const setOutline = (on) => { U[37] = on ? 1 : 0; writeU(); scene.changed(); };

  const dispose = () => {
    if (disposed) return;
    if (scene.onOpaque === onOpaque) scene.onOpaque = prevO || null;
    if (scene.onTransparent === onTransparent) scene.onTransparent = prevT || null;
    if (opts.autoUpdate !== false && scene.update) scene.update = prevUpdate || null;
    disposed = true;
    for (const it of items) scene.remove(it);
    scene.shadow.fit = prevFit;
    veg?.dispose();
    coast.dispose();
    ubuf.destroy();
    scene.changed();
  };

  const vc = (m) => m.positions.length / 3;
  const blockVerts = coast.items.reduce((s, it) => s + vc(it.mesh), 0);
  const tEnd = performance.now();
  const stats = {
    buildMs: Math.round(tEnd - t0),
    phases: { block: Math.round(tBlock - t0), terrain: Math.round(tTerr - tBlock), sea: Math.round(tSea - tTerr), rocks: Math.round(tRocks - tSea), vegetation: Math.round(tVeg - tRocks) },
    get vertices() { return vc(terr.mesh) + vc(sea.mesh) + (rockBuilt.mesh ? vc(rockBuilt.mesh) : 0) + (rockBuilt.pebbles ? vc(rockBuilt.pebbles) : 0) + blockVerts + (veg ? veg.stats.drawnVertices : 0); },
    terrain: vc(terr.mesh), terrainGrid: terr.grid, sea: vc(sea.mesh), seaGrid: sea.grid,
    rocks: rocks.length, pebbles: pebbles.length, rockVertices: (rockBuilt.mesh ? vc(rockBuilt.mesh) : 0) + (rockBuilt.pebbles ? vc(rockBuilt.pebbles) : 0), block: blockVerts,
    plants: veg ? veg.stats.perSpecies : {}, get vegetationVertices() { return veg ? veg.stats.drawnVertices : 0; },
    triangles: (terr.mesh.indices.length + sea.mesh.indices.length) / 3,
  };
  const _debugView = (k) => { U[31] = k; writeU(); scene.changed(); };
  return { update, onPointer, dispose, ready, stats, camera: { ...camOpt }, viewport: COAST_EXT_VIEWPORT, coast, ext, items, setOutline, _debugView, _ripple: ripple, _rocks: rocks };
}

export const _coastExtInternal = { makeExtendedShape, axisCoords, buildTerrain, buildSea, placeRocks, plantVegetation, camFrame };
