// Civilight 3D prototype — "섬" EXTENDED: the island BLOCK (scenes/island.js) kept exactly as the centre of a world that
// continues outward (full-bleed square background, no block). Built on the coast pilot (scenes/coast-extended.js).
//
// What is the same as the block (built by createIsland itself, extended mode):
//   seed, island height function, palms, bushes, rocks and sea stacks (same placement and displacement), palette,
//   materials, sun and ambient, the live shallow-water sim (112 x 112 cells) with its ripples, foam and caustics.
// What is switched off: glass walls, cut faces / bottom cap, the floor.
// What is added around it:
//   • one terrain grid aligned with the block's own grid (the block's own grid points inside the footprint, hence the
//     same vertices, colours and normals), continued outward with geometrically growing cells; outside the footprint the
//     same island profile (sand ring, shelf, grassy hill) is evaluated for more islets of the same kind in the lagoon,
//     and for a large lush island behind it (beach, then forested hills and ridges) that closes the back of the view.
//     The open sea floor deepens slowly. Every extension ramps in with smoothstep(distance outside the footprint), so
//     nothing changes at the old border;
//   • the same vertex colours (islandTerrainColor), fine colour noise fading on large far cells;
//   • the block's palms (same generator), bush clusters (same generator), rocks and sea stacks (same displacement rule)
//     on the islets, the beaches and the forested hills, at the block's own density, thinning with distance;
//   • one sea surface: the block's sim inside the footprint, faded into an analytic wave field (the block's swell plus a
//     longer swell further out, shader ripples on tap) near the old border; same colours, absorption, foam, caustics.
//
//   import { createIslandExtended } from './scenes/island-extended.js';
//   const x = createIslandExtended(engine, scene, {});
//   const cam = new E.OrbitCamera({ ...x.camera, mode: 'tilt', tiltDeg: 1.5 });
//   const vp = engine.addViewport({ element, scene, camera: cam, ...x.viewport });
//   x.onPointer(pointerEvent, vp)    // press on water → ripple (sim in the centre, shader ripple outside)
//   x.setOutline(true)               // dashed outline of the original block footprint
//   x.dispose();
//
// The grids and props are culled to the camera's horizontal view wedge (+ margin): use mode 'tilt' or keep orbiting
// small. Hooks (scene.update / onOpaque / onTransparent) are chained and restored by dispose.

import * as E from '../engine.js';
import { COAST_DIMS, COAST_ENV, _coastInternal as CI } from './coast.js';
import { createIsland, islandTerrainColor, ISLAND_PALMS, _islandInternal as II } from './island.js';

const V = E.vec3;
const cl = (x) => Math.max(0, Math.min(1, x));
const sm = (a, b, x) => { const t = cl((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const smax = (a, b, k) => { const h = cl(0.5 + 0.5 * (a - b) / k); return b + (a - b) * h + k * h * (1 - h); };

// ───────────────────────────── camera ─────────────────────────────
/**
 * OrbitCamera options for a square viewport: the block's yaw, low and close; the block centre `block` (NDC) below the
 * middle, the horizon at `horizon` (NDC, > 1 = above the frame; the island behind hides it anyway).
 */
export function islandExtendedCamera({ fov = 60, yaw = 0.62, horizon = 1.1, block = 0.12, distance = 2.25 } = {}) {
  const t = Math.tan((fov * Math.PI) / 360);
  const pitch = Math.atan(horizon * t), dep = pitch + Math.atan(-block * t);
  const C = [0, COAST_DIMS.base + COAST_DIMS.level, 0];
  const eye = [C[0] + distance * Math.cos(dep) * Math.sin(yaw), C[1] + distance * Math.sin(dep), C[2] + distance * Math.cos(dep) * Math.cos(yaw)];
  const target = [eye[0] - distance * Math.cos(pitch) * Math.sin(yaw), eye[1] - distance * Math.sin(pitch), eye[2] - distance * Math.cos(pitch) * Math.cos(yaw)];
  return { target, yaw, pitch, distance, fov, near: 0.12, far: 5000, minPitch: -0.2, maxPitch: 1.4, minDistance: 2, maxDistance: 12 };
}
export const ISLAND_EXT_CAMERA = islandExtendedCamera();
export const ISLAND_EXT_VIEWPORT = { radius: 0 };
export const ISLAND_EXT_SKY = { zenith: '#4C7DAE', horizon: '#B5CAD8', haze: 0.008 };

// ───────────────────────────── extended height (pure) ─────────────────────────────
/**
 * The block's island profile for an islet of radius R and hill height scale k (k = 1: the block's own island).
 * s = signed distance-ish to its shore (> 0 sea). Returns y above the slab bottom.
 */
function isletProfile(s, R, n, x, z, k = 1) {
  const { level, seaDepth } = COAST_DIMS;
  if (s >= 0) {
    const d = 0.035 * sm(0, 0.08, s) + (seaDepth - 0.04) * (1 - Math.exp(-Math.max(0, s - 0.05) * 3.4));
    return level - 0.015 - d + 0.012 * sm(0.02, 0.2, s) * n.fbm2(x * 3.4, z * 3.4, { octaves: 3 });
  }
  const u = -s, q = Math.min(1, R / 0.55);
  const beach = 0.05 * sm(0, 0.15, u);
  const hill = 0.09 * k * q * sm(0.08 * q, 0.5 * q, u) * (0.8 + 0.2 * n.fbm2(x * 2.2 + 11, z * 2.2, { octaves: 3 }));
  return level - 0.015 + beach + hill;
}

/**
 * Same world as the block's makeShape(seed), continued past the footprint. Inside the footprint heightAt ===
 * shape.height exactly; outside, the extensions ramp in with smoothstep(distance outside).
 * Returns { heightAt(x, z), coastAt(x, z) (signed: > 0 sea, nearest shore), landAt(x, z) (which land: 0 block,
 * 1 islet, 2 the big island), sdf, islets, hw, hd, r }.
 */
export function makeIslandExtendedShape(shape, seed = 11, o = {}) {
  const { level, slab } = COAST_DIMS;
  const hw = slab.width / 2, hd = slab.depth / 2, r = slab.radius;
  const n = shape.noise, n2 = E.makeNoise(seed + 211);
  const yaw0 = 0.62, cy = Math.cos(yaw0), sy = Math.sin(yaw0);   // the block's viewing direction (fixed in the world)
  const view = (x, z) => [x * cy - z * sy, -(x * sy + z * cy)];   // [right of, away from] the block view
  const fromView = (b, a) => [b * cy - a * sy, -b * sy - a * cy];
  const sdf = (x, z) => CI.rrSdf(x, z, hw, hd, r);

  // the big island behind: its shore runs across the view `A0` units behind the block and curves forward at both
  // ends (a lagoon held by a crescent of land), with bays and points
  const A0 = o.backDistance ?? 3.6;
  const shoreA = (b) => A0 - 1.5 * sm(2.6, 6.5, Math.abs(b)) * (b < 0 ? 1.25 : 0.9) + 0.06 * b
    + 0.45 * n2.fbm2(b * 0.32 + 7.3, 1.1, { octaves: 3 });
  const bigCoast = (x, z) => { const [b, a] = view(x, z); return (shoreA(b) - a) * 0.93; };   // > 0 sea

  // islets of the block's kind in the lagoon (dart throwing in view space, deterministic)
  const islets = [];
  {
    const rnd = E.makeNoise(seed + 77).rand;
    for (let k = 0; k < 400 && islets.length < (o.islets ?? 6); k++) {
      const b = -4.2 + 8.4 * rnd(), a = -1.4 + (A0 - 0.2) * rnd();
      const R = 0.13 + 0.24 * rnd() ** 1.3;
      const [x, z] = fromView(b, a);
      if (sdf(x, z) < R + 0.55) continue;                           // keep the old border open sea
      if (bigCoast(x, z) < R + 0.6) continue;                       // not on the big island's shelf
      if (a < -0.6 && Math.abs(b) < 1.6) continue;                  // keep the foreground sea open
      if (islets.some((q) => Math.hypot(q.x - x, q.z - z) < q.R + R + 0.9)) continue;
      islets.push({ x, z, R, ph: rnd() * 6.28, k: 0.8 + 0.5 * rnd() });
    }
  }
  const isletCoast = (q, x, z) => {
    const dx = x - q.x, dz = z - q.z, d = Math.hypot(dx, dz), ang = Math.atan2(dz, dx);
    const rad = q.R * (1 + 0.07 * Math.cos(2 * ang + q.ph) + 0.12 * n2.fbm2(Math.cos(ang) * 1.3 + q.ph, Math.sin(ang) * 1.3, { octaves: 3 }));
    return d - rad;
  };

  const coastAt = (x, z, sd = sdf(x, z)) => {
    let s = shape.coast(x, z);
    if (sd <= 0) return s;
    for (const q of islets) s = Math.min(s, isletCoast(q, x, z));
    return Math.min(s, bigCoast(x, z));
  };
  const landAt = (x, z) => {
    let best = shape.coast(x, z), w = 0;
    for (const q of islets) { const s = isletCoast(q, x, z); if (s < best) { best = s; w = 1; } }
    if (bigCoast(x, z) < best) w = 2;
    return w;
  };

  const bigHeight = (x, z, s = bigCoast(x, z)) => {
    const y0 = isletProfile(s, 0.55, n, x, z, 0);   // the block's beach and shelf
    if (s >= 0) return y0;
    const u = -s;
    // forested hills behind the beach: the block's grassy hill grown into ridges and gullies, higher further back
    const ridge = 1 - Math.abs(n2.fbm2(x * 0.28 + 3.3, z * 0.28 - 1.7, { octaves: 3 }) * 1.7);
    let hills = sm(0.12, 1.6, u) * (0.3 + 0.14 * n2.fbm2(x * 0.45 - 2.1, z * 0.45 + 6.2, { octaves: 3 }) + 0.2 * sm(0.1, 0.9, ridge));
    if (u > 1.2) hills += sm(1.2, 4.5, u) * (0.55 + 0.45 * n2.fbm2(x * 0.18 + 9.1, z * 0.18 - 4.4, { octaves: 4 }));
    if (u > 4) hills += 1.4 * sm(4, 14, u) * Math.max(0, 0.45 + n2.fbm2(x * 0.06 - 1.3, z * 0.06 + 2.2, { octaves: 4 }));
    const fine = u > 0.3 ? 0.025 * sm(0.3, 1, u) * n.fbm2(x * 2.2 + 11, z * 2.2, { octaves: 3 }) : 0;
    return y0 + Math.max(0, hills + fine);
  };

  const heightAt = (x, z) => {
    const sd = sdf(x, z);
    if (sd <= 0) return shape.height(x, z);
    const W = sm(0, 0.9, sd);
    const y0 = shape.height(x, z);
    let y = y0;
    let sLand = shape.coast(x, z);
    for (const q of islets) {
      const dq = Math.hypot(x - q.x, z - q.z); if (dq > q.R * 1.4 + 1.3) { sLand = Math.min(sLand, dq - q.R * 1.3); continue; }
      const s = isletCoast(q, x, z);
      sLand = Math.min(sLand, s);
      y = smax(y, isletProfile(s, q.R, n, x, z, q.k), 0.04);
    }
    const bc = bigCoast(x, z);
    sLand = Math.min(sLand, bc);
    y = smax(y, bigHeight(x, z, bc), 0.04);
    // the open sea floor deepens slowly away from every shore (dark blue between the shelves)
    y -= 0.6 * sm(0.35, 2.6, sLand) * (0.75 + 0.25 * n2.fbm2(x * 0.3 + 1.7, z * 0.3 - 2.9, { octaves: 3 }));
    return y0 + W * (y - y0);
  };
  return { heightAt, coastAt, landAt, sdf, islets, view, fromView, hw, hd, r, level };
}

// ───────────────────────────── grids ─────────────────────────────
/** Axis coordinates: the block's own grid lines (-hw + i·dx) for |u| ≤ uFine, then cells growing by `ratio`. */
export function axisCoords(uFine, ratio, maxDist, n = COAST_DIMS.nx, width = COAST_DIMS.slab.width) {
  const dx = width / n, hw = width / 2, h = n / 2;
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
export function camFrame(cam) {
  const p = cam.pitch, y = cam.yaw, d = cam.distance, t = cam.target;
  const eye = [t[0] + d * Math.cos(p) * Math.sin(y), t[1] + d * Math.sin(p), t[2] + d * Math.cos(p) * Math.cos(y)];
  return { eye, fwd: [-Math.sin(y), -Math.cos(y)], right: [Math.cos(y), -Math.sin(y)] };
}
/** Per-quad keep test against the camera's horizontal wedge (lim radians either side) — conservative. */
export function wedge(xs, zs, cam, lim, nearR2 = 20) {
  const { eye, fwd, right } = camFrame(cam);
  const NX = xs.length, NZ = zs.length, ang = new Float32Array(NX * NZ), near = new Uint8Array(NX * NZ);
  for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) {
    const dx = xs[i] - eye[0], dz = zs[j] - eye[2], k = j * NX + i;
    ang[k] = Math.atan2(dx * right[0] + dz * right[1], dx * fwd[0] + dz * fwd[1]);
    near[k] = dx * dx + dz * dz < nearR2 ? 1 : 0;   // steep look-down: the bottom corners sit at wide horizontal angles close to the eye
  }
  return (i, j) => {
    const a = j * NX + i, b = a + 1, c = a + NX + 1, d = a + NX;
    if (near[a] | near[b] | near[c] | near[d]) return true;
    const mn = Math.min(ang[a], ang[b], ang[c], ang[d]), mx = Math.max(ang[a], ang[b], ang[c], ang[d]);
    return mx - mn < Math.PI && mx >= -lim && mn <= lim;
  };
}

function buildTerrain(shape, ext, pal, cam, lim, o) {
  const { slab, nx } = COAST_DIMS, dx = slab.width / nx;
  const xs = axisCoords(o.terrainFine ?? 200, o.terrainRatio ?? 1.03, o.terrainExtent ?? 600), zs = xs;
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
  const color = islandTerrainColor(shape, pal), H0 = shape.height, e = dx * 0.7;
  for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) {
    const k = j * NX + i, v = used[k]; if (v < 0) continue;
    const x = xs[i], z = zs[j], y = Hn[k];
    let nrm;
    if (ext.sdf(x, z) < 0.06) nrm = V.norm([-(H0(x + e, z) - H0(x - e, z)) / (2 * e), 1, -(H0(x, z + e) - H0(x, z - e)) / (2 * e)]);   // the block's own normal
    else {
      const il = Math.max(0, i - 1), ir = Math.min(NX - 1, i + 1), jd = Math.max(0, j - 1), ju = Math.min(NZ - 1, j + 1);
      const hx = (Hn[j * NX + ir] - Hn[j * NX + il]) / (xs[ir] - xs[il]), hz = (Hn[ju * NX + i] - Hn[jd * NX + i]) / (zs[ju] - zs[jd]);
      nrm = V.norm([-hx, 1, -hz]);
    }
    const cell = Math.max(xs[Math.min(NX - 1, i + 1)] - xs[i], zs[Math.min(NZ - 1, j + 1)] - zs[j]);
    const c = color(x, z, y, nrm, 1 - sm(0.022, 0.08, cell));
    P[v * 3] = x; P[v * 3 + 1] = y; P[v * 3 + 2] = z;
    Nn.set(nrm, v * 3); C.set(c, v * 3); U[v * 2] = cell;
  }
  const I = new Uint32Array(nq * 6);
  let t = 0;
  for (let j = 0; j < NZ - 1; j++) for (let i = 0; i < NX - 1; i++) if (kq[j * (NX - 1) + i]) {
    const a = used[j * NX + i], b = used[j * NX + i + 1], c = used[(j + 1) * NX + i + 1], d = used[(j + 1) * NX + i];
    I[t++] = a; I[t++] = c; I[t++] = b; I[t++] = a; I[t++] = d; I[t++] = c;
  }
  return { mesh: CI.rawMesh(P, Nn, U, C, I), grid: [NX, NZ] };
}

/** Sea surface grid (world coordinates): uv.x = cell size, uv.y = baked bed depth below the still water. */
export function buildSeaGrid(heightAt, cam, lim, o, dims = { level: COAST_DIMS.level, base: COAST_DIMS.base, n: COAST_DIMS.nx, width: COAST_DIMS.slab.width }) {
  const { level, base } = dims;
  const xs = axisCoords(o.seaFine ?? 70, o.seaRatio ?? 1.025, o.seaExtent ?? 3200, dims.n, dims.width), zs = xs;
  const NX = xs.length, NZ = zs.length, NN = NX * NZ;
  const keep = wedge(xs, zs, cam, lim);
  const kq = new Uint8Array((NX - 1) * (NZ - 1)), used = new Int32Array(NN).fill(-1);
  for (let j = 0; j < NZ - 1; j++) for (let i = 0; i < NX - 1; i++) if (keep(i, j)) {
    kq[j * (NX - 1) + i] = 1;
    const a = j * NX + i;
    used[a] = used[a + 1] = used[a + NX] = used[a + NX + 1] = 0;
  }
  const bed = new Float32Array(NN);
  for (let k = 0; k < NN; k++) if (used[k] === 0) bed[k] = level - heightAt(xs[k % NX], zs[(k / NX) | 0]);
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

/** Merge many meshes into one (typed arrays; mergeMeshes spreads arrays and is slow for thousands of parts). */
export function mergeFast(list) {
  let nv = 0, ni = 0;
  for (const m of list) { nv += m.positions.length / 3; ni += m.indices.length; }
  const P = new Float32Array(nv * 3), N = new Float32Array(nv * 3), U = new Float32Array(nv * 2), C = new Float32Array(nv * 3), I = new Uint32Array(ni);
  let v = 0, i = 0;
  for (const m of list) {
    P.set(m.positions, v * 3); N.set(m.normals, v * 3); U.set(m.uvs, v * 2); C.set(m.colors, v * 3);
    for (let k = 0; k < m.indices.length; k++) I[i + k] = m.indices[k] + v;
    v += m.positions.length / 3; i += m.indices.length;
  }
  return CI.rawMesh(P, N, U, C, I);
}

// ───────────────────────────── the block's elements, continued at the block's density ─────────────────────────────
/** Dart throwing over the visible ground (camera wedge, within `reach` of the eye). */
export function scatter(cam, lim, seed, reach, fn) {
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

/**
 * Rocks and sea stacks of the block's kind. The block holds 5 shore rocks around a ~3.5 unit shoreline (≈ 1.4 per unit
 * of shore) and 2 sea stacks in ~4 unit² of sea. Here: shore boulders along every beach, stacks offshore, a few
 * outcrops on the hills; sparser further away.
 */
function placeRocks(ext, cam, lim, seed, o = {}) {
  const { level } = COAST_DIMS;
  const rn = E.makeNoise(seed + 510);
  const { eye } = camFrame(cam);
  const rocks = [];
  const grid = new Map();
  const free = (x, z, rad) => {
    const ci = Math.floor(x / 0.4), cj = Math.floor(z / 0.4);
    for (let j = cj - 1; j <= cj + 1; j++) for (let i = ci - 1; i <= ci + 1; i++) for (const q of grid.get(i + ',' + j) || []) if (Math.hypot(q.x - x, q.z - z) < (q.rad + rad) * 1.15) return false;
    return true;
  };
  const push = (rk) => { rk.i = rocks.length; rocks.push(rk); const k = Math.floor(rk.x / 0.4) + ',' + Math.floor(rk.z / 0.4); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(rk); };
  const place = (x, z, rad, stack, rnd) => {
    if (ext.sdf(x, z) < rad * 1.4 + 0.05 || !free(x, z, rad)) return null;
    const y0 = ext.heightAt(x, z);
    let sy = 0.7 + 0.15 * rnd(), lift = 0.35;
    if (stack) { lift = 0.55; sy = Math.max(1, (level + 0.1 - y0) / (rad * (1 + lift))); if (sy > 5) return null; }   // the block's sea-stack rule
    const rk = { x, z, rad, sy, lift, y: y0 + rad * sy * lift, stack: sy > 1.5, dist: Math.hypot(x - eye[0], z - eye[2], y0 - eye[1]), tint: 0.9 + 0.2 * rnd() };
    push(rk);
    return rk;
  };
  const dens = o.rockDensity ?? 1;
  const fn = (x, z, d, rnd) => {
    const s = ext.coastAt(x, z);
    const rocky = sm(-0.2, 0.3, rn.fbm2(x * 0.6 + 1.7, z * 0.6 - 3.3, { octaves: 2 }));
    const fall = 1 / (1 + (d / 9) ** 2);
    let rate = 0, stack = false;
    if (s > -0.12 && s < 0.06) rate = 14 * (0.35 + 1.3 * rocky);                   // at the waterline of every beach
    else if (s >= 0.06 && s < 0.25) rate = 1.5 * (0.3 + rocky);                   // in the shallows
    else if (s >= 0.25 && s < 1.6) { rate = 0.4 * (0.3 + rocky) * sm(1.6, 1.0, s); stack = true; }   // stacks offshore
    else if (s <= -0.5 && ext.landAt(x, z) === 2) rate = 0.12 * rocky;          // outcrops on the hills
    if (rnd() > (rate * dens * fall) / fn.candidates) return;
    const rad = stack ? 0.06 + 0.05 * rnd() : 0.035 + 0.045 * rnd() ** 1.5;
    const rk = place(x, z, rad, stack, rnd);
    if (!rk || stack || rad < 0.06) return;
    const q = 1 + Math.floor(rnd() * 2);
    for (let k = 0; k < q; k++) {
      const ang = rnd() * 6.283, r2 = 0.02 + 0.025 * rnd(), dd = rad * 1.05 + r2 * (1.1 + rnd());
      place(x + Math.cos(ang) * dd, z + Math.sin(ang) * dd, r2, false, rnd);
    }
  };
  fn.candidates = 30;
  // every islet gets the block island's shore rocks (2–3 at its waterline, one with a satellite)
  const rr = E.makeNoise(seed + 512).rand;
  for (const q of ext.islets) {
    const n = 2 + Math.floor(rr() * 2);
    for (let k = 0; k < n; k++) {
      const ang = rr() * 6.283;
      let lo = 0, hi = q.R * 2;   // the waterline along this direction
      for (let it = 0; it < 24; it++) { const m = (lo + hi) / 2; ext.coastAt(q.x + Math.cos(ang) * m, q.z + Math.sin(ang) * m) < 0 ? lo = m : hi = m; }
      const rad = 0.035 + 0.035 * rr(), d0 = lo + rad * (rr() - 0.3);
      const rk = place(q.x + Math.cos(ang) * d0, q.z + Math.sin(ang) * d0, rad, false, rr);
      if (rk && k === 0) place(rk.x + Math.cos(ang + 1.2) * rad * 1.6, rk.z + Math.sin(ang + 1.2) * rad * 1.6, rad * 0.5, false, rr);
    }
  }
  scatter(cam, lim, seed + 509, o.reach ?? 16, fn);
  return rocks;
}
function buildRocks(rocks, seed, pxScale) {
  const { base } = COAST_DIMS;
  const rng = E.makeNoise(seed + 31 + 1000);
  const parts = [];
  for (const rk of rocks) {
    const px = (rk.rad * Math.max(1, rk.sy) * pxScale) / rk.dist;
    const detail = px > 45 ? 4 : px > 12 ? 3 : 2;
    const i = rk.i + 7;   // continue the block's rock index (the block uses 0..6): same displacement rule
    const m = E.icosphere({ radius: rk.rad, detail, displace: (v) => 0.22 * rng.simplex3(v[0] * 2.1 + i * 3, v[1] * 2.1, v[2] * 2.1) });
    const rot = rk.stack ? [0.04 * i, i * 1.3, 0.03] : [0.2 * i, i * 1.3, 0.1 * i];
    const t = E.transformMesh(m, E.mat4.trs([rk.x, base + rk.y, rk.z], rot, [1.15, rk.sy, 1]));
    for (let k = 0; k < t.colors.length; k++) t.colors[k] = rk.tint;
    parts.push(t);
  }
  return parts.length ? mergeFast(parts) : null;
}

/**
 * Palms and bush clusters of the block's kind. The block's island (~1 unit² of land) holds 3 palms and 6 bush clusters
 * on its grassy hill; the same rates apply on the islets, palms also lean out along the beaches of the big island and
 * its hills are covered thickly (a tropical forest of the same palms and bushes).
 */
function plantVegetation(ext, cam, lim, seed, rocks, o = {}) {
  const { level } = COAST_DIMS;
  const nn = E.makeNoise(seed + 17);
  const palms = [], bushes = [];
  const hitsRock = (x, z, pad) => rocks.some((q) => Math.abs(q.x - x) < 0.3 && Math.hypot(q.x - x, q.z - z) < q.rad * 1.2 + pad);
  const blockPalms = ISLAND_PALMS.map(([x, z]) => [x, z]);
  const fn = (x, z, d, rnd) => {
    const sd = ext.sdf(x, z); if (sd < 0.04) return;
    const s = ext.coastAt(x, z); if (s > -0.04) return;
    const y = ext.heightAt(x, z); if (y < level + 0.02) return;
    const u = -s, land = ext.landAt(x, z);
    const fall = 1 / (1 + (d / 7) ** 2);
    const patch = 0.5 + 0.6 * nn.fbm2(x * 0.7, z * 0.7, { octaves: 3 });
    const grassy = y > level + 0.055;
    let pr = 0, br = 0;
    if (land === 1) return;   // islets: planted below
    if (land === 2) {
      pr = u < 0.5 ? 2.5 * sm(0.04, 0.15, u) : 9 * cl(patch);
      br = grassy ? 14 * cl(0.35 + patch) : 0;
    }
    const k = fn.candidates;
    if (pr && rnd() < (pr * fall * (o.palmDensity ?? 1)) / k) {
      if (hitsRock(x, z, 0.04) || palms.some((p) => Math.abs(p.x - x) < 0.09 && Math.hypot(p.x - x, p.z - z) < 0.09)) return;
      // lean away from the land (seaward) on the beaches, randomly on the hills
      const e = 0.05, gx = ext.coastAt(x + e, z) - ext.coastAt(x - e, z), gz = ext.coastAt(x, z + e) - ext.coastAt(x, z - e);
      const sea = Math.atan2(gz, gx), la = u < 0.7 ? sea + (rnd() - 0.5) * 1.2 : rnd() * 6.283;
      const h = (u < 0.7 ? 0.27 : 0.3) + 0.12 * rnd() + (land === 2 ? 0.05 * sm(1, 4, u) : 0);
      palms.push({ x, z, y, h, la, lk: 0.18 + 0.24 * rnd() * (u < 0.7 ? 1 : 0.6), turn: rnd() * 6.283, d });
      return;
    }
    if (br && rnd() < (br * fall) / k) {
      if (hitsRock(x, z, 0.02) || blockPalms.some(([px, pz]) => Math.hypot(px - x, pz - z) < 0.04)) return;
      bushes.push({ x, z, r: 0.03 + 0.03 * rnd() + 0.03 * sm(3, 9, d), d });
    }
  };
  fn.candidates = 14;
  // every islet: palms on its hill leaning outward and bush clusters, at the block island's density (≥ 1 palm)
  const { eye } = camFrame(cam);
  const rv = E.makeNoise(seed + 314).rand;
  for (const q of ext.islets) {
    const d = Math.hypot(q.x - eye[0], q.z - eye[2]);
    const area = Math.PI * q.R * q.R;
    const np = Math.max(1, Math.round(area * 3.2 * 1.6)), nb = Math.max(2, Math.round(area * 6 * 1.6));
    for (let k = 0; k < np; k++) {
      const ang = rv() * 6.283, rr2 = q.R * 0.45 * Math.sqrt(rv());
      const x = q.x + Math.cos(ang) * rr2, z = q.z + Math.sin(ang) * rr2, y = ext.heightAt(x, z);
      if (y < level + 0.02) continue;
      palms.push({ x, z, y, h: 0.22 + 0.12 * rv(), la: ang + (rv() - 0.5) * 0.8, lk: 0.3 + 0.12 * rv(), turn: rv() * 6.283, d });
    }
    for (let k = 0; k < nb; k++) {
      const ang = rv() * 6.283, rr2 = q.R * 0.6 * Math.sqrt(rv());
      const x = q.x + Math.cos(ang) * rr2, z = q.z + Math.sin(ang) * rr2;
      if (ext.heightAt(x, z) < level + 0.045 || hitsRock(x, z, 0.02)) continue;
      bushes.push({ x, z, r: 0.035 + 0.02 * rv(), d });
    }
  }
  scatter(cam, lim, seed + 313, o.reach ?? 18, fn);
  return { palms, bushes };
}

/**
 * The block's bush clusters (scenes/island.js buildBushes: per cluster three blobs radius r, 0.62 r, 0.62 r at 0.8 r,
 * squashed to 0.68, sunk to 0.35 r, displaced 0.16 · simplex, coloured from bush to grass by the normal) — the blobs
 * come from 12 pre-displaced variants so thousands of clusters build fast.
 */
function bushesFast(heightAt, pal, seed, list, detail) {
  const rng = E.makeNoise(seed);
  const blobs = [];
  for (let v = 0; v < 12; v++) blobs.push(E.icosphere({ radius: 1, detail, displace: (p) => 0.16 * rng.simplex3(p[0] * 2.6 + v * 5, p[1] * 2.6, p[2] * 2.6) }));
  const parts = [];
  list.forEach(({ x, z, r }, i) => {
    for (let k = 0; k < 3; k++) {
      const a = i * 1.7 + k * 2.2, rr = r * (k ? 0.62 : 1);
      const px = x + (k ? Math.cos(a) * r * 0.8 : 0), pz = z + (k ? Math.sin(a) * r * 0.8 : 0);
      parts.push(E.transformMesh(blobs[(i * 3 + k) % 12], E.mat4.trs([px, heightAt(px, pz) + rr * 0.35, pz], [0, a, 0], [rr, rr * 0.68, rr])));
    }
  });
  const m = mergeFast(parts);
  const leaf = E.color(pal.bush), lite = E.color(pal.grass), P = m.positions, N = m.normals, C = m.colors;
  for (let k = 0; k < P.length; k += 3) {
    const t = cl(0.25 + 0.5 * N[k + 1] + 0.25 * rng.value2(P[k] * 40, P[k + 2] * 40));
    C[k] = leaf[0] + (lite[0] - leaf[0]) * t; C[k + 1] = leaf[1] + (lite[1] - leaf[1]) * t; C[k + 2] = leaf[2] + (lite[2] - leaf[2]) * t;
  }
  return m;
}

// ───────────────────────────── WGSL (the coast pilot's extended sea, island patches) ─────────────────────────────
export const EXT_WGSL = /* wgsl */`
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
fn footSdf(p: vec2f) -> f32 {
  let q = abs(p - XU.origin.xz) - (XU.dims.xy - vec2f(XU.dims.z));
  return length(max(q, vec2f(0.0))) + min(max(q.x, q.y), 0.0) - XU.dims.z;
}
fn simW(p: vec2f) -> f32 { return 1.0 - smoothstep(-XU.blend.x, -0.005, footSdf(p)); }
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
fn ripplesAt(p: vec2f, t: f32) -> vec4f {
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

export const SEA_WGSL = /* wgsl */`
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

  let surfD = linDepth(v.pos.z);
  let d0 = opaqueDepthAt(fc);
  let thick0 = max(linDepth(d0) - surfD, 0.0);

  // screen-space refraction from the wave slope only (the island block's rule: a flat sea does not shift, so no ghost
  // copies of the islands' and stacks' silhouettes drift over the open water)
  let Nv = (F.view * vec4f(N - vec3f(0.0, 1.0, 0.0), 0.0)).xyz;
  let kref = XU.shallow.w * 0.05 * sat(thick0 * 3.0);
  var ruv = uv + vec2f(-Nv.x / aspect, Nv.y) * kref;
  var dr = opaqueDepthAt(clamp(ruv * F.viewport.xy, vec2f(0.0), vpMax));
  if (linDepth(dr) < surfD) { ruv = uv; dr = d0; }
  let hp = F.invViewProj * vec4f(vec2f(ruv.x * 2.0 - 1.0, 1.0 - ruv.y * 2.0), dr, 1.0);
  let fp = hp.xyz / hp.w;
  var bg = sampleOpaque(ruv);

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

  let pathL = min(distance(v.wp, fp), XU.blend.z);
  let sigma = -log(max(XU.deep.rgb, vec3f(0.002))) * XU.deep.w;
  let T = exp(-sigma * pathL);
  let L = normalize(F.sunDir.xyz);
  let sh = shadowAt(v.wp, N, fc);
  let scat = XU.shallow.rgb * XU.deep.rgb * (irradiance(vec3f(0.0, 1.0, 0.0)) * 0.12 + F.sunColor.rgb * 0.02 * mix(0.4, 1.0, sh));
  let body = bg * T + scat * (vec3f(1.0) - T);

  let f0 = 0.02;
  let fr = f0 + (1.0 - f0) * pow(sat(1.0 - nv), 5.0);
  var R = reflect(-Vd, N);
  R.y = abs(R.y);
  let refl = mix(envColor(R, 0.05, 1.0) * F.ambient.w, skyCol(R), XU.blend.w * smoothstep(0.0, 3.5, footSdf(v.wp.xz)));
  let H = normalize(L + Vd);
  let nl = sat(dot(N, L));
  let nh = sat(dot(N, H));
  let vh = sat(dot(Vd, H));
  let a = 0.12 * 0.12;
  let spec = min(D_GGX(nh, a) * V_Smith(nv, nl, a) * (f0 + (1.0 - f0) * pow(1.0 - vh, 5.0)) * F.sunColor.rgb * nl * sh, vec3f(40.0));
  var c = body * (1.0 - fr) + refl * fr + spec;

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

export const SKY_WGSL = /* wgsl */`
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

/** Dashed outline ribbon of the rounded-square footprint, lying on max(ground, water). */
export function outlineMesh(heightAt, hw, r, level, base) {
  const P = [], N = [], U = [], C = [], I = [];
  const pts = [];
  const straight = 2 * (hw - r), arc = (Math.PI / 2) * r, per = 4 * (straight + arc), M = 720;
  for (let k = 0; k < M; k++) {
    let s = (k / M) * per;
    const side = Math.floor(s / (straight + arc)); s -= side * (straight + arc);
    let lx, lz, nx2, nz2;
    if (s < straight) { lx = -(hw - r) + s; lz = hw; nx2 = 0; nz2 = 1; }
    else { const a = (s - straight) / r; lx = (hw - r) + Math.sin(a) * r; lz = (hw - r) + Math.cos(a) * r; nx2 = Math.sin(a); nz2 = Math.cos(a); }
    const ca = Math.cos(-side * Math.PI / 2), sa = Math.sin(-side * Math.PI / 2);
    pts.push([lx * ca - lz * sa, lz * ca + lx * sa, nx2 * ca - nz2 * sa, nz2 * ca + nx2 * sa, (k / M) * per]);
  }
  const w = 0.009;
  for (const [x, z, nx2, nz2, s] of pts) {
    for (const o of [-1, 1]) {
      const px = x + nx2 * w * o, pz = z + nz2 * w * o;
      const y = Math.max(heightAt(px, pz), level + 0.012) + base + 0.006;
      P.push(px, y, pz); N.push(0, 1, 0); U.push(s, o); C.push(1, 1, 1);
    }
  }
  for (let k = 0; k < M; k++) { const a = k * 2, b = ((k + 1) % M) * 2; I.push(a, b, b + 1, a, b + 1, a + 1); }
  return CI.rawMesh(P, N, U, C, I);
}

/** Shared WGSL compile / pipeline helpers with error reporting into E.gpuErrors. */
export function pipeTools(dev, tag) {
  const report = (m) => { E.gpuErrors.push(tag + ': ' + m); console.error('[' + tag + '] ' + m); };
  const compile = async (label, code) => {
    const mod = dev.createShaderModule({ label, code });
    const info = await mod.getCompilationInfo();
    let bad = false;
    for (const m of info.messages) { const s = `${label} wgsl ${m.type} L${m.lineNum}:${m.linePos} ${m.message}`; if (m.type === 'error') { bad = true; report(s); } else console.warn('[' + tag + '] ' + s); }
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
  return { report, compile, makePipe };
}

/** Ray from a pointer event through the viewport → point on the plane y = wl (or null). */
export function pointerOnPlane(engine, e, vp, wl) {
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
  const k = (wl - a[1]) / dy;
  return [a[0] + (b[0] - a[0]) * k, a[2] + (b[2] - a[2]) * k];
}

// ───────────────────────────── createIslandExtended ─────────────────────────────
/**
 * opts: seed (11), palette (block palette keys), camera (partial islandExtendedCamera() args or OrbitCamera options:
 *       the grids are culled to its view wedge), sky (partial ISLAND_EXT_SKY), islets (6), backDistance (3.6),
 *       rockDensity (1), palmDensity (1), vegetation (true), outline (false), swell (0.003), outerSwell (0.005),
 *       autoUpdate (true), pxScale (1100), wedgeMargin (0.32 rad), sway (1)
 * Returns { update, onPointer, dispose, ready, stats, camera, viewport, island, setOutline(on), ext }.
 */
export function createIslandExtended(engine, scene, opts = {}) {
  const t0 = performance.now();
  const seed = opts.seed ?? 11;
  const D = COAST_DIMS, base = D.base, level = D.level;
  const camOpt = opts.camera && opts.camera.target ? { ...ISLAND_EXT_CAMERA, ...opts.camera } : islandExtendedCamera(opts.camera || {});
  const lim = (camOpt.fov * Math.PI) / 360 + (opts.wedgeMargin ?? 0.32);
  const skyCfg = { ...ISLAND_EXT_SKY, ...(opts.sky || {}) };

  // the block itself, in extended mode (no floor / skirt / walls; terrain surface and sea surface drawn here)
  const island = createIsland(engine, scene, {
    extended: true, seed, palette: opts.palette, environment: false, autoUpdate: opts.autoUpdate, swell: opts.swell, sway: opts.sway,
    rockDetail: 4, rockFlat: false, bushDetail: 3,
  });
  if (opts.environment !== false) scene.setEnvironment({ ...COAST_ENV, fog: skyCfg.haze, fogColor: skyCfg.horizon });
  const tBlock = performance.now();

  const ext = makeIslandExtendedShape(island.shape, seed, opts);
  const terr = buildTerrain(island.shape, ext, island.pal, camOpt, lim, opts);
  const tTerr = performance.now();
  const sea = buildSeaGrid(ext.heightAt, camOpt, lim, opts);
  const tSea = performance.now();
  const rocks = placeRocks(ext, camOpt, lim, seed, { rockDensity: opts.rockDensity });
  const rockMesh = buildRocks(rocks, seed, opts.pxScale ?? 1100);
  const tRocks = performance.now();

  const items = [];
  const add = (m, mat, tr) => { const it = scene.add(m, mat, tr); items.push(it); return it; };
  const pal = island.pal;
  add(terr.mesh, { color: '#FFFFFF', roughness: 0.84, castShadow: false }, { position: [0, base, 0] });   // the block terrain's material
  if (rockMesh) add(rockMesh, { color: pal.rock, roughness: 0.78, clearcoat: 0.15 });                       // the block rocks' material

  // palms and bushes (the block's generators)
  const { eye } = camFrame(camOpt);
  const veg = opts.vegetation === false ? { palms: [], bushes: [] } : plantVegetation(ext, camOpt, lim, seed, rocks, opts);
  const swayPalms = [];
  const palmMat = { trunk: { color: '#FFFFFF', roughness: 0.82 }, fronds: { color: '#FFFFFF', roughness: 0.6, specular: 0.6, clearcoat: 0.15, clearcoatRoughness: 0.3, doubleSided: true }, nuts: { color: '#FFFFFF', roughness: 0.55, clearcoat: 0.2 } };
  {
    // near palms: each built exactly (and swaying like the block's); further ones from a few variants of the same
    // generator per level of detail, turned to their lean direction and scaled to their height
    const far = { trunk: [], fronds: [], nuts: [] };
    const LODS = [null, { radial: 8, segments: 18, frondSeg: 12, nutDetail: 1 }, { radial: 6, segments: 10, frondSeg: 8, nutDetail: 0 }];
    const variants = new Map();
    const variant = (lod, vi) => {
      const key = lod * 100 + vi;
      if (!variants.has(key)) variants.set(key, II.buildPalm(0.3, [0.3 * (0.16 + 0.04 * vi), 0], vi * 1.37, E.makeNoise(seed + 700 + vi), pal, LODS[lod]));
      return variants.get(key);
    };
    veg.palms.forEach((p, k) => {
      const dist = Math.hypot(p.x - eye[0], p.z - eye[2]);
      const pos = [p.x, base + p.y - 0.006, p.z];
      if (dist < 3.5) {
        const m = II.buildPalm(p.h, [Math.cos(p.la) * p.h * p.lk, Math.sin(p.la) * p.h * p.lk], p.turn, E.makeNoise(seed + 900 + k), pal, {});
        const parts = [add(m.trunk, palmMat.trunk, { position: pos }), add(m.fronds, palmMat.fronds, { position: pos }), add(m.nuts, palmMat.nuts, { position: pos })];
        swayPalms.push({ parts, phase: p.x * 7 + p.z * 3 });
        return;
      }
      const vi = Math.min(5, Math.max(0, Math.round((p.lk - 0.16) / 0.04)));
      const m = variant(dist < 7 ? 1 : 2, vi), M = E.mat4.trs(pos, [0, -p.la, 0], p.h / 0.3);
      far.trunk.push(E.transformMesh(m.trunk, M)); far.fronds.push(E.transformMesh(m.fronds, M)); far.nuts.push(E.transformMesh(m.nuts, M));
    });
    for (const k of ['trunk', 'fronds', 'nuts']) if (far[k].length) add(mergeFast(far[k]), palmMat[k]);
    // bushes: the block's cluster rule (three displaced blobs, same sizes, offsets and squash) from a few blob variants
    const bushMat = { color: '#FFFFFF', roughness: 0.86, specular: 0.5 };
    const nearB = veg.bushes.filter((b) => b.d < 4), farB = veg.bushes.filter((b) => b.d >= 4);
    if (nearB.length) add(bushesFast(ext.heightAt, pal, seed + 5, nearB, 3), bushMat, { position: [0, base, 0] });
    if (farB.length) add(bushesFast(ext.heightAt, pal, seed + 6, farB, 2), bushMat, { position: [0, base, 0] });
  }
  const tVeg = performance.now();
  const prevFit = scene.shadow.fit;
  scene.shadow.fit = opts.shadowFit || { center: [0, 0.4, 0], radius: 3.4 };

  // ── GPU ──
  const dev = engine.device, S = GPUShaderStage, UB = GPUBufferUsage;
  const { slab, nx, nz } = D, dx = slab.width / nx, dz = slab.depth / nz;
  const U = new Float32Array(44 + 64);
  const deep = E.color(pal.water), shal = E.color(pal.shallow), foamC = E.color(pal.foam);
  const zen = E.color(skyCfg.zenith), hor = E.color(skyCfg.horizon);
  const sdir = V.norm([-0.45, 0, -0.9]);
  U.set([slab.width / 2, slab.depth / 2, slab.radius, dx], 0);
  U.set([nx, nz, 1 / dx, 1 / dz], 4);
  U.set([0, base, 0, base + level], 8);
  U.set([deep[0], deep[1], deep[2], opts.absorption ?? 0.95], 12);
  U.set([shal[0], shal[1], shal[2], opts.refraction ?? 1.0], 16);
  U.set([foamC[0], foamC[1], foamC[2], opts.caustics ?? 1.15], 20);
  U.set([sdir[0], sdir[2], opts.swell ?? 0.003, 1.0], 24);
  U.set([zen[0], zen[1], zen[2], opts._debugView ?? 0], 28);
  U.set([hor[0], hor[1], hor[2], opts.outerSwell ?? 0.005], 32);
  U.set([opts.simFade ?? 0.16, opts.outline ? 1 : 0, opts.pathCap ?? 6, opts.skyReflection ?? 1], 36);
  const ubuf = dev.createBuffer({ label: 'island-ext-u', size: U.byteLength, usage: UB.UNIFORM | UB.COPY_DST });
  let disposed = false;
  const writeU = () => { if (!disposed) dev.queue.writeBuffer(ubuf, 0, U); };
  writeU();
  const lay1 = dev.createBindGroupLayout({ label: 'island-ext', entries: [
    { binding: 0, visibility: S.VERTEX | S.FRAGMENT, texture: { sampleType: 'unfilterable-float' } },
    { binding: 1, visibility: S.VERTEX | S.FRAGMENT, buffer: { type: 'uniform' } }] });
  const bg1 = dev.createBindGroup({ layout: lay1, entries: [{ binding: 0, resource: island.simTex.createView() }, { binding: 1, resource: { buffer: ubuf } }] });
  const lineMesh = outlineMesh(ext.heightAt, slab.width / 2, slab.radius, level, base);

  let pSea = null, pSky = null, pLine = null;
  const { compile, makePipe } = pipeTools(dev, 'island-ext');
  const ms = { count: engine.formats.sampleCount };
  const tDepth = { format: engine.formats.depth, depthWriteEnabled: false, depthCompare: 'less' };
  const ready = (async () => {
    const [mT, mO] = await Promise.all([
      compile('island-ext-sea', E.WGSL.frame + E.WGSL.trans + EXT_WGSL + SEA_WGSL),
      compile('island-ext-sky', E.WGSL.frame + EXT_WGSL + SKY_WGSL),
    ]);
    const tLayout = mT && dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.frame, lay1, engine.layouts.trans] });
    const oLayout = mO && dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.frame, lay1] });
    const [a, b, c] = await Promise.all([
      mT && makePipe('island-ext-sea', {
        layout: tLayout, vertex: { module: mT, entryPoint: 'vs_sea', buffers: [E.VERTEX_LAYOUT] },
        fragment: { module: mT, entryPoint: 'fs_sea', targets: [{ format: engine.formats.color }] },
        primitive: { cullMode: 'none' }, depthStencil: tDepth, multisample: ms }),
      mO && makePipe('island-ext-sky', {
        layout: oLayout, vertex: { module: mO, entryPoint: 'vs_sky', buffers: [] },
        fragment: { module: mO, entryPoint: 'fs_sky', targets: [{ format: engine.formats.color }] },
        primitive: { cullMode: 'none' }, depthStencil: tDepth, multisample: ms }),
      mT && makePipe('island-ext-line', {
        layout: tLayout, vertex: { module: mT, entryPoint: 'vs_line', buffers: [E.VERTEX_LAYOUT] },
        fragment: { module: mT, entryPoint: 'fs_line', targets: [{ format: engine.formats.color,
          blend: { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' } } }] },
        primitive: { cullMode: 'none' }, depthStencil: tDepth, multisample: ms }),
    ]);
    if (disposed) return false;
    pSea = a || null; pSky = b || null; pLine = c || null;
    scene.changed();
    const bOk = await island.ready;
    return !!(a && b && c && bOk);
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

  // ── per frame: the outer palms near the camera sway like the block's ──
  const sway = opts.sway ?? 1;
  let lastT = 0, busyUntil = -1;
  const update = (t) => {
    if (disposed) return;
    lastT = t;
    for (const pm of swayPalms) {
      const a = sway * 0.018 * (0.6 * Math.sin(t * 0.9 + pm.phase) + 0.4 * Math.sin(t * 1.7 + pm.phase * 1.3));
      const r = [a * sdir[2], 0, -a * sdir[0]];
      for (const it of pm.parts) it.rotation = r;
    }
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
    const p = pointerOnPlane(engine, e, vp, base + level); if (!p) return null;
    if (ext.sdf(p[0], p[1]) <= 0) return null;   // inside the block the sim decides
    if (ext.heightAt(p[0], p[1]) > level - 0.004) return null;
    if (rocks.some((q) => Math.hypot(q.x - p[0], q.z - p[1]) < q.rad * 1.1 && base + q.y + q.rad * q.sy * 0.6 > base + level)) return null;
    return p;
  };
  const drags = new Map();
  const onPointer = (e, vp) => {
    if (disposed || !vp) return false;
    if (island.onPointer(e, vp)) return true;   // the block's own sim ripples / wakes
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
    island.dispose();
    ubuf.destroy();
    scene.changed();
  };

  const vc = (m) => m.positions.length / 3;
  const blockVerts = island.items.reduce((s, it) => s + vc(it.mesh), 0);
  const ownVerts = items.reduce((s, it) => s + vc(it.mesh), 0);
  const tEnd = performance.now();
  const stats = {
    buildMs: Math.round(tEnd - t0),
    phases: { block: Math.round(tBlock - t0), terrain: Math.round(tTerr - tBlock), sea: Math.round(tSea - tTerr), rocks: Math.round(tRocks - tSea), vegetation: Math.round(tVeg - tRocks) },
    vertices: ownVerts + vc(sea.mesh) + blockVerts,
    terrain: vc(terr.mesh), terrainGrid: terr.grid, sea: vc(sea.mesh), seaGrid: sea.grid, block: blockVerts,
    rocks: rocks.length, palms: veg.palms.length, bushes: veg.bushes.length, islets: ext.islets.length,
  };
  const _debugView = (k) => { U[31] = k; writeU(); scene.changed(); };
  return { update, onPointer, dispose, ready, stats, camera: { ...camOpt }, viewport: ISLAND_EXT_VIEWPORT, island, ext, items, setOutline, _debugView, _ripple: ripple, _rocks: rocks };
}

export const _islandExtInternal = { makeIslandExtendedShape, buildTerrain, placeRocks, plantVegetation, isletProfile };
