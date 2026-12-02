// Civilight 3D prototype — "휴양지" EXTENDED: the resort BLOCK (scenes/resort.js) kept exactly as the centre of a world
// that continues outward (full-bleed square background, no block). Built on the coast pilot (scenes/coast-extended.js)
// and the island extension (scenes/island-extended.js, whose grid / culling / scatter helpers it shares).
//
// What is the same as the block (built by createResort itself, extended mode):
//   seed, beach / terrace height function, the villa, pool basin, deck and coping, loungers, parasols, palms, palette,
//   materials, the warm late-afternoon light; the sea and pool water shading (the block's water shader, its swell,
//   absorption, caustics, mosaic grout and lapping line).
// What is switched off: glass sides with their waterline, cut faces / bottom cap, the floor with its contact shadow.
// What is added around it:
//   • one terrain grid aligned with the block's own grid (160 cells per side: the block's own vertices inside the
//     footprint), continued outward with growing cells. Outside the footprint the same beach and terrace functions
//     continue (the block's terrace quadrant runs on to the left), the shore bends gently, and the hillside behind rises
//     in terraces of the block's kind (paving, white retaining walls, gardens), each a step higher and further back,
//     closing the back of the view. Every extension ramps in from zero at the old border, so there is no seam;
//   • more villas with their infinity pools flush with the terrace edge (the block's villa, pool basin and coping,
//     translated by whole grid cells), palms (the block's generator), parasols and lounger pairs along the beach at the
//     block's own density, garden shrubs via scenes/vegetation.js;
//   • one sea surface (and every pool surface) drawn with the block's water shading; outside the old border a longer
//     swell joins the block's calm swell, and taps on the water make ripples.
//
//   import { createResortExtended } from './scenes/resort-extended.js';
//   const x = createResortExtended(engine, scene, {});
//   const cam = new E.OrbitCamera({ ...x.camera, mode: 'tilt', tiltDeg: 1.5 });
//   const vp = engine.addViewport({ element, scene, camera: cam, ...x.viewport });
//   x.onPointer(e, vp); x.setOutline(true); x.dispose();

import * as E from '../engine.js';
import { createResort, resortTerrainColor, buildBasin, RESORT_DIMS, RESORT_ENV, _resortInternal as RI } from './resort.js';
import { axisCoords, wedge, camFrame, scatter, mergeFast, outlineMesh, pipeTools, pointerOnPlane } from './island-extended.js';
import { createVegetation } from './vegetation.js';

const V = E.vec3;
const M4 = E.mat4;
const cl = (x) => Math.max(0, Math.min(1, x));
const sm = (a, b, x) => { const t = cl((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const D = RESORT_DIMS;
const GRID = { n: D.n, width: D.slab.width };
const DX = D.slab.width / D.n;

// ───────────────────────────── camera ─────────────────────────────
/**
 * Square-viewport OrbitCamera options: the block's yaw, low and close. The block centre (on the beach in front of the
 * villa) sits `block` (NDC) above the middle, so the sea fills the lower ~60 % and the terraces close the top.
 */
export function resortExtendedCamera({ fov = 60, yaw = 0.62, horizon = 1.12, block = 0.28, distance = 2.7, centre = [0, 0, 0] } = {}) {
  const t = Math.tan((fov * Math.PI) / 360);
  const pitch = Math.atan(horizon * t), dep = pitch + Math.atan(-block * t);
  const C = [centre[0], D.base + D.level + centre[1], centre[2]];
  const eye = [C[0] + distance * Math.cos(dep) * Math.sin(yaw), C[1] + distance * Math.sin(dep), C[2] + distance * Math.cos(dep) * Math.cos(yaw)];
  const target = [eye[0] - distance * Math.cos(pitch) * Math.sin(yaw), eye[1] - distance * Math.sin(pitch), eye[2] - distance * Math.cos(pitch) * Math.cos(yaw)];
  return { target, yaw, pitch, distance, fov, near: 0.12, far: 3000, minPitch: -0.2, maxPitch: 1.4, minDistance: 2, maxDistance: 12 };
}
export const RESORT_EXT_CAMERA = resortExtendedCamera();
export const RESORT_EXT_VIEWPORT = { radius: 0 };
export const RESORT_EXT_HAZE = { fog: 0.016, fogColor: '#6E6672' };

// ───────────────────────────── extended height (pure) ─────────────────────────────
const ROW = { dz: 80 * DX, h: 0.2, rows: 9, slot: 122 * DX, stagger: 61 * DX };   // terrace rows: depth (80 cells), rise, villa spacing (122 cells)
/**
 * Same world as the block's makeShape(seed, lay), continued past the footprint. Inside the footprint heightAt ===
 * shape.height exactly; outside, the extensions ramp in with smoothstep(distance outside the footprint).
 * Returns { heightAt, coastAt (> 0 sea), terraceMask, gardenAt, sdf, villas: [{ ox, oz, oy, row, pool }], rowOf }.
 */
export function makeResortExtendedShape(shape, lay, seed = 11) {
  const L = D.level, T = D.terrace;
  const n = shape.noise, n2 = E.makeNoise(seed + 211);
  const { hw, hd, r } = lay;
  const sdf = (x, z) => RI.rrSdf(x, z, hw, hd, r);
  const W = (sd) => sm(0, 0.15, sd);   // (row 1 starts 0.2 outside the border: full height at its wall)
  // the shore bends gently outside the block (bays and points); the block's own coast inside
  const coastAt = (x, z, sd = sdf(x, z)) => {
    const s = shape.coast(x, z);
    if (sd <= 0) return s;
    return s + sm(0, 2, sd) * 0.32 * n2.fbm2(x * 0.16 + 3.1, z * 0.16 - 1.7, { octaves: 3 });
  };
  // the block's beach profile (makeShape → beach), with the sea deepening slowly further out
  const beachAt = (x, z, s, sd) => {
    if (s >= 0) {
      let y = L - 0.012 - D.seaDepth * (1 - Math.exp(-s * 3.2)) + 0.012 * sm(0, 0.15, s) * n.fbm2(x * 3.4, z * 3.4, { octaves: 3 });
      if (sd > 0) y -= sm(0, 5, sd) * 0.4 * (1 - Math.exp(-s * 0.35));
      return y;
    }
    const u = -s;
    return Math.min(L + 0.06, L - 0.012 + u * 0.13) + 0.006 * sm(0.05, 0.3, u) * n.fbm2(x * 6 + 5, z * 6, { octaves: 2 });
  };
  // terrace rows behind the block's terrace: row k's front edge is k·dz behind the block's (zT), its top k·h higher,
  // and it keeps clear of the beach (u > uLim)
  const rowSd = (k, x, z, u) => {
    const rc = 0.08, uLim = 0.42 + 0.3 * k;
    const qa = z - (lay.zT - k * ROW.dz - rc), qb = uLim - u + rc;
    return Math.hypot(Math.max(qa, 0), Math.max(qb, 0)) + Math.min(Math.max(qa, qb), 0) - rc;
  };
  const rowMask = (k, x, z, u) => sm(0.010, -0.010, rowSd(k, x, z, u));

  // villas: the block's villa unit (villa, deck, pool, coping) translated by whole grid cells onto the rows
  const villas = [];
  {
    const rnd = E.makeNoise(seed + 41).rand;
    for (let k = 0; k <= ROW.rows; k++) {
      for (let j = -6; j <= 6; j++) {
        if (k === 0 && j >= 0) continue;   // row 0 is the block's own terrace: copies only to its left
        const ox = j * ROW.slot + (k % 2 ? ROW.stagger : 0), oz = -k * ROW.dz, oy = k * ROW.h;
        // the unit's corners must lie on its row, outside the footprint
        const xs = [-0.98 + ox, 0.56 + ox, lay.pool.x0 + lay.pool.x1 + 0.98 + ox, lay.pool.x0 + lay.pool.x1 - 0.56 + ox], zs = [-1.08 + oz, lay.zT + oz - 0.02];
        let ok = true;
        for (const x of xs) for (const z of zs) {
          if (sdf(x, z) < 0.03) ok = false;
          const u = -coastAt(x, z);
          if (k > 0 && rowSd(k, x, z, u) > 0.001) ok = false;
          if (k === 0 && u < 0.3) ok = false;
        }
        if (!ok) continue;
        const r1 = rnd(), r2 = rnd();
        if (!(k === 1 && Math.abs(ox) < 1) && r1 < 0.45) continue;   // many plots are gardens only
        // variety: mirrored plan and / or a single storey
        villas.push({ ox, oz, oy, row: k, mirror: r2 < 0.5, single: (r2 * 7.31) % 1 < 0.4 });
      }
    }
  }
  const inVilla = (x, z) => {
    for (const v of villas) {
      const lx = v.mirror ? lay.pool.x0 + lay.pool.x1 - (x - v.ox) : x - v.ox;
      if (lx > -1.0 && lx < 0.58 && z > -1.1 + v.oz && z < lay.zT + v.oz) return v;
    }
    return null;
  };

  // combined terrace mask (block quadrant + rows) and the height
  const terraceMask = (x, z) => {
    const sd = sdf(x, z);
    const m0 = shape.terraceMask(x, z);
    if (sd <= 0) return m0;
    const u = -coastAt(x, z, sd);
    let m = m0;
    for (let k = 1; k <= ROW.rows; k++) { const mk = rowMask(k, x, z, u) * W(sd); if (mk > m) m = mk; if (mk <= 0) break; }
    return m;
  };
  const heightAt = (x, z) => {
    const sd = sdf(x, z);
    if (sd <= 0) return shape.height(x, z);
    const s = coastAt(x, z, sd), b = beachAt(x, z, s, sd);
    const m0 = shape.terraceMask(x, z);
    let y = m0 > 0 ? b + (T - b) * m0 : b;
    const u = -s, w = W(sd);
    for (let k = 1; k <= ROW.rows; k++) {
      const mk = rowMask(k, x, z, u); if (mk <= 0) break;
      const Tk = T + k * ROW.h + (k === ROW.rows ? 0.6 * sm(0, 3, lay.zT - k * ROW.dz - z) * (0.6 + 0.4 * n2.fbm2(x * 0.3, z * 0.3, { octaves: 3 })) : 0);
      const yk = b + (Tk - b) * mk * w;
      if (yk > y) y = yk;
    }
    return y;
  };
  /** Garden lawn on the terraces outside the footprint, away from the villa units (0..1). */
  const gardenAt = (x, z) => {
    const sd = sdf(x, z); if (sd <= 0.02) return 0;
    if (inVilla(x, z)) return 0;
    return sm(0.02, 0.3, sd) * cl(terraceMask(x, z) * 1.2 - 0.2);
  };
  return { heightAt, coastAt, terraceMask, gardenAt, inVilla, sdf, villas, hw, hd, r };
}

// ───────────────────────────── terrain grid ─────────────────────────────
function buildTerrain(shape, lay, ext, pal, cam, lim, pools, o) {
  const H0 = shape.height, dx = DX, L = D.level;
  const uFine = o.terrainFine ?? 210;
  const xs = axisCoords(uFine, o.terrainRatio ?? 1.03, o.terrainExtent ?? 90, GRID.n, GRID.width), zs = xs;
  const NX = xs.length, NZ = zs.length, NN = NX * NZ;
  const keep = wedge(xs, zs, cam, lim);
  // pool holes (exactly on grid lines)
  const inPool = (i, j) => {
    const cx = (xs[i] + xs[i + 1]) / 2, cz = (zs[j] + zs[j + 1]) / 2;
    for (const p of pools) if (cx > p.x0 && cx < p.x1 && cz > p.z0 && cz < p.z1) return true;
    return false;
  };
  const kq = new Uint8Array((NX - 1) * (NZ - 1)), need = new Uint8Array(NN), used = new Int32Array(NN).fill(-1);
  let nq = 0;
  for (let j = 0; j < NZ - 1; j++) for (let i = 0; i < NX - 1; i++) if (keep(i, j) && !inPool(i, j)) {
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
  const color = resortTerrainColor(shape, pal, lay, ext.heightAt, ext.terraceMask);
  const lawnA = E.color(pal.frond), lawnB = E.color(pal.frondRib), soil = E.color(pal.trunkDark);
  const e = dx * 0.7;
  for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) {
    const k = j * NX + i, v = used[k]; if (v < 0) continue;
    const x = xs[i], z = zs[j], y = Hn[k];
    const il = Math.max(0, i - 1), ir = Math.min(NX - 1, i + 1), jd = Math.max(0, j - 1), ju = Math.min(NZ - 1, j + 1);
    let nrm;
    const sd = ext.sdf(x, z);
    if (sd < 0.06) nrm = V.norm([-(H0(x + e, z) - H0(x - e, z)) / (2 * e), 1, -(H0(x, z + e) - H0(x, z - e)) / (2 * e)]);   // the block's own normal
    else {
      const hx = (Hn[j * NX + ir] - Hn[j * NX + il]) / (xs[ir] - xs[il]), hz = (Hn[ju * NX + i] - Hn[jd * NX + i]) / (zs[ju] - zs[jd]);
      nrm = V.norm([-hx, 1, -hz]);
    }
    const cell = Math.max(xs[Math.min(NX - 1, i + 1)] - xs[i], zs[Math.min(NZ - 1, j + 1)] - zs[j]);
    // the wall-drop test one block cell away: from the grid neighbours where the grid is the block's own, else exact
    // (exact on the block's own grid; on larger cells the steepest neighbour step scaled to one block cell)
    let drop;
    if (sd > 0.1) {
      const st = (q, d) => Math.abs(Hn[q] - y) * Math.min(1, dx / Math.max(d, 1e-6));
      drop = Math.max(st(j * NX + ir, xs[ir] - x), st(j * NX + il, x - xs[il]), st(ju * NX + i, zs[ju] - z), st(jd * NX + i, z - zs[jd]));
    }
    let c = color(x, z, y, 1 - sm(0.03, 0.1, cell), drop);
    // gardens on the terraces outside the block: lawn and planting beds instead of paving
    const g = y > L + 0.1 ? ext.gardenAt(x, z) : 0;
    if (g > 0 && (drop ?? 0) < 0.04 && nrm[1] > 0.8) {
      const nb = shape.noise.value2(x * 9 + 3, z * 9 - 1), nf = shape.noise.value2(x * 31, z * 31) * (1 - sm(0.03, 0.1, cell));
      const lawn = mix3(mix3(lawnA, lawnB, cl(0.45 + 0.6 * nb)), soil, cl(-0.3 - nb) * 0.5);
      const k2 = g * (0.92 + 0.08 * nf);
      c = mix3(c, lawn.map((q) => q * (1 + 0.06 * nf)), k2);
    }
    P[v * 3] = x; P[v * 3 + 1] = y; P[v * 3 + 2] = z;
    Nn.set(nrm, v * 3); C.set(c, v * 3); U[v * 2] = cell;
  }
  const I = new Uint32Array(nq * 6);
  let t = 0;
  for (let j = 0; j < NZ - 1; j++) for (let i = 0; i < NX - 1; i++) if (kq[j * (NX - 1) + i]) {
    const a = used[j * NX + i], b = used[j * NX + i + 1], c = used[(j + 1) * NX + i + 1], d = used[(j + 1) * NX + i];
    I[t++] = a; I[t++] = c; I[t++] = b; I[t++] = a; I[t++] = d; I[t++] = c;
  }
  const m = { positions: P, normals: Nn, uvs: U, colors: C, indices: I };
  m.bounds = E.computeBounds(P);
  return { mesh: m, grid: [NX, NZ] };
}

/** Sea grid (colour.x = 0, colour.y = bed depth, uv.x = cell) + every pool surface (colour.x = 2, colour.y = pool index). */
function buildWater(ext, cam, lim, pools, o) {
  const L = D.level, base = D.base;
  const xs = axisCoords(o.seaFine ?? 90, o.seaRatio ?? 1.025, o.seaExtent ?? 400, GRID.n, GRID.width), zs = xs;
  const NX = xs.length, NZ = zs.length, NN = NX * NZ;
  const keep = wedge(xs, zs, cam, lim);
  const kq = new Uint8Array((NX - 1) * (NZ - 1)), used = new Int32Array(NN).fill(-1);
  for (let j = 0; j < NZ - 1; j++) for (let i = 0; i < NX - 1; i++) if (keep(i, j)) {
    kq[j * (NX - 1) + i] = 1; const a = j * NX + i; used[a] = used[a + 1] = used[a + NX] = used[a + NX + 1] = 0;
  }
  const bed = new Float32Array(NN);
  for (let k = 0; k < NN; k++) if (used[k] === 0) bed[k] = L - ext.heightAt(xs[k % NX], zs[(k / NX) | 0]);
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
  const PX = 32, PZ = 10, pv = pools.length * (PX + 1) * (PZ + 1), pi = pools.length * PX * PZ * 6;
  const P = new Float32Array((nv + pv) * 3), Nn = new Float32Array((nv + pv) * 3), U = new Float32Array((nv + pv) * 2), C = new Float32Array((nv + pv) * 3);
  const wl = base + L;
  for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) {
    const k = j * NX + i, v = used[k]; if (v < 0) continue;
    P[v * 3] = xs[i]; P[v * 3 + 1] = wl; P[v * 3 + 2] = zs[j];
    Nn[v * 3 + 1] = 1; C[v * 3] = 0; C[v * 3 + 1] = Math.max(-0.05, Math.min(1.5, bed[k]));
    U[v * 2] = Math.max(xs[Math.min(NX - 1, i + 1)] - xs[i], zs[Math.min(NZ - 1, j + 1)] - zs[j]);
  }
  const I = new Uint32Array(nq * 6 + pi);
  let t = 0;
  for (let j = 0; j < NZ - 1; j++) for (let i = 0; i < NX - 1; i++) if (kq[j * (NX - 1) + i]) {
    const a = used[j * NX + i], b = used[j * NX + i + 1], c = used[(j + 1) * NX + i + 1], d = used[(j + 1) * NX + i];
    I[t++] = a; I[t++] = c; I[t++] = b; I[t++] = a; I[t++] = d; I[t++] = c;
  }
  // pool surfaces: the block's fine flat grid, flush with the seaward edge (the infinity edge)
  let v0 = nv;
  pools.forEach((p, idx) => {
    const s0 = v0;
    for (let j = 0; j <= PZ; j++) for (let i = 0; i <= PX; i++) {
      P[v0 * 3] = p.x0 + (p.x1 - p.x0) * i / PX; P[v0 * 3 + 1] = p.y; P[v0 * 3 + 2] = p.z0 + (p.z1 - p.z0) * j / PZ;
      Nn[v0 * 3 + 1] = 1; C[v0 * 3] = 2; C[v0 * 3 + 1] = idx; v0++;
    }
    for (let j = 0; j < PZ; j++) for (let i = 0; i < PX; i++) { const q = s0 + j * (PX + 1) + i; I[t++] = q; I[t++] = q + PX + 2; I[t++] = q + 1; I[t++] = q; I[t++] = q + PX + 1; I[t++] = q + PX + 2; }
  });
  const m = { positions: P, normals: Nn, uvs: U, colors: C, indices: I };
  m.bounds = E.computeBounds(P);
  return { mesh: m, grid: [NX, NZ], seaVerts: nv };
}

// ───────────────────────────── props at the block's density ─────────────────────────────
/**
 * Beach sets (a parasol with two loungers facing the sea — the block has 3 parasols and 6 loungers on ~2 units of
 * beach), palms along the back of the beach and in the gardens (the block: 4 palms), garden shrubs.
 */
function placeProps(ext, cam, lim, seed, o = {}) {
  const L = D.level;
  const nn = E.makeNoise(seed + 17);
  const { eye } = camFrame(cam);
  const sets = [], palms = [], shrubs = [];
  const near = (list, x, z, r) => list.some((q) => Math.abs(q.x - x) < r && Math.hypot(q.x - x, q.z - z) < r);
  const blockPalms = RI.PALMS.map(([x, z]) => ({ x, z }));
  const blockSets = RI.PARASOLS.map(([x, z]) => ({ x, z }));
  const fn = (x, z, d, rnd) => {
    const sd = ext.sdf(x, z); if (sd < 0.1) return;
    const s = ext.coastAt(x, z), u = -s; if (u < 0.12) return;
    const y = ext.heightAt(x, z);
    const tm = ext.terraceMask(x, z);
    const fall = 1 / (1 + (d / 7) ** 2);
    const k = fn.candidates;
    // beach sets on the dry sand
    if (tm < 0.01 && u > 0.18 && u < 0.55 && y > L + 0.02 && rnd() < (3 * fall) / k) {
      if (near(sets, x, z, 0.38) || near(blockSets, x, z, 0.38) || near(palms, x, z, 0.12)) return;
      sets.push({ x, z, y, s: rnd(), d });
      return;
    }
    // palms: a line along the back of the beach, groups in the gardens
    const g = ext.gardenAt(x, z);
    const pr = tm < 0.01 ? (u > 0.5 ? 3.2 * sm(0.5, 0.7, u) : 0) : g > 0.5 ? 4.5 * cl(0.35 + nn.fbm2(x * 0.8, z * 0.8, { octaves: 2 })) : 0;
    if (pr && rnd() < (pr * fall) / k) {
      if (ext.inVilla(x, z) || near(palms, x, z, 0.16) || near(blockPalms, x, z, 0.16) || near(sets, x, z, 0.16)) return;
      palms.push({ x, z, y, h: 0.42 + 0.1 * rnd(), lean: 0.1 + 0.1 * rnd(), dirA: Math.atan2(0.9, 0.45) + (rnd() - 0.5) * 1.4, v: Math.floor(rnd() * 6), d });
      return;
    }
    // shrubs in the gardens (and along the foot of the terrace walls)
    if (g > 0.5 && rnd() < (30 * fall * cl(0.4 + nn.fbm2(x * 1.4 + 3, z * 1.4, { octaves: 2 }))) / k) {
      if (ext.inVilla(x, z)) return;
      shrubs.push({ x, z, y, d, r: rnd() });
    }
  };
  fn.candidates = 14;
  scatter(cam, lim, seed + 313, o.reach ?? 14, fn);
  void eye;
  return { sets, palms, shrubs };
}

// ───────────────────────────── WGSL: the block's water shading, open sea + many pools ─────────────────────────────
const MAXP = 24;
const RX_WGSL = /* wgsl */`
struct RX {
  dims: vec4f,     // half width, half depth, corner radius, pool tile size
  origin: vec4f,   // centre x, block bottom y, centre z, sea level y
  deep: vec4f,     // sea colour kept after 1 unit (linear), absorption scale
  shallow: vec4f,  // in-scatter tint, refraction strength
  poolC: vec4f,    // pool colour kept after 1 unit (linear), absorption scale
  swell: vec4f,    // travel dir x, dir z, amplitude, speed
  foamC: vec4f,    // foam colour, caustic strength
  outer: vec4f,    // outer swell amplitude, outline on, debug, 0
  rip: array<vec4f, 16>,
  pools: array<vec4f, ${MAXP * 2}>,   // per pool: rect x0, z0, x1, z1 | water y, floor y, 0, 0
};
@group(1) @binding(0) var<uniform> RW: RX;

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
// the block's calm swell: height, d/dx, d/dz (fw: world size of a pixel — fades waves it cannot carry)
fn rwSwell(p: vec2f, t: f32, fw: f32) -> vec3f {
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
    let a = am[i] * RW.swell.z * (1.0 - smoothstep(0.5, 1.4, k * fw));
    let w = sqrt(k * 2.5) * RW.swell.w;
    let ph = dot(p, d) * k - t * w + f32(i) * 1.7;
    h += a * sin(ph);
    gr += a * k * cos(ph) * d;
  }
  return vec3f(h, gr);
}
// a longer swell outside the block (weighted by the caller)
fn rwOuter(p: vec2f, t: f32, fw: f32) -> vec3f {
  let wd = normalize(RW.swell.xy);
  var h = 0.0;
  var g = vec2f(0.0);
  var k = 2.6;
  var a = 1.0;
  for (var i = 0; i < 6; i++) {
    let ang = (f32(i) * 0.83 - 2.4) * 0.38;
    let d = vec2f(wd.x * cos(ang) - wd.y * sin(ang), wd.x * sin(ang) + wd.y * cos(ang));
    let w = sqrt(2.5 * k) * RW.swell.w;
    let ph = dot(p, d) * k - t * w + f32(i) * 2.3;
    let fade = 1.0 - smoothstep(0.4, 1.2, k * fw);
    h += a * fade * sin(ph);
    g += a * fade * k * cos(ph) * d;
    k *= 1.41;
    a *= 0.66;
  }
  return vec3f(h, g) * RW.outer.x;
}
fn rwRipples(p: vec2f, t: f32) -> vec4f {
  var o = vec4f(0.0);
  for (var i = 0; i < 16; i++) {
    let R = RW.rip[i];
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
fn rwFoamTex(p: vec2f, t: f32) -> f32 {
  let a = rwNoise(p * 34.0 + vec2f(t * 0.3, -t * 0.18));
  let b = rwNoise(p * 71.0 - vec2f(t * 0.22, t * 0.35));
  return a * 0.65 + b * 0.35;
}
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
fn footSdf(pw: vec2f) -> f32 {
  let r = RW.dims.z;
  let q = abs(pw - RW.origin.xz) - (RW.dims.xy - vec2f(r));
  return length(max(q, vec2f(0.0))) + min(max(q.x, q.y), 0.0) - r;
}

struct RVOut {
  @builtin(position) pos: vec4f,
  @location(0) wp: vec3f,
  @location(1) flags: vec2f,
  @location(2) cell: f32,
};
@vertex fn vs_rx(@location(0) p: vec3f, @location(1) n: vec3f, @location(2) uv: vec2f, @location(3) col: vec3f) -> RVOut {
  var o: RVOut;
  var w = p;
  let t = F.camPos.w;
  if (col.x < 0.5) {
    let sw = rwSwell(p.xz, t, uv.x);
    let wo = smoothstep(0.0, 1.5, footSdf(p.xz));
    let ow = rwOuter(p.xz, t, uv.x);
    let rp = rwRipples(p.xz, t);
    w.y = RW.origin.w + sw.x * sat(col.y * 8.0) + ow.x * wo * sat(col.y * 3.0) + rp.x * (1.0 - smoothstep(0.03, 0.12, uv.x));
  }
  o.wp = w;
  o.flags = col.xy;
  o.cell = uv.x;
  o.pos = F.viewProj * vec4f(w, 1.0);
  return o;
}

@fragment fn fs_rx(v: RVOut) -> @location(0) vec4f {
  let t = F.camPos.w;
  let fw = max(length(fwidth(v.wp.xz)), 1e-5);
  let fc = v.pos.xy;
  let vpMax = F.viewport.xy - vec2f(1.0);
  let uv = fc * F.viewport.zw;
  let aspect = F.viewport.x * F.viewport.w;
  let isPool = v.flags.x > 1.5;
  let pi = i32(v.flags.y + 0.5);
  var prect = vec4f(0.0);
  var py = vec4f(0.0);
  if (isPool) { prect = RW.pools[pi * 2]; py = RW.pools[pi * 2 + 1]; }
  let gap = v.flags.y;            // still-water depth above the bed (sea)
  let swA = sat(gap * 8.0);
  let wo = smoothstep(0.0, 1.5, footSdf(v.wp.xz));
  var rp = vec4f(0.0);

  var g = vec2f(0.0);
  if (isPool) {
    let rq = v.wp.xz * 70.0;
    g = (vec2f(rwNoise(rq + vec2f(t * 0.6, t * 0.25)), rwNoise(rq * 1.4 + vec2f(3.1 - t * 0.3, 7.7 + t * 0.5))) - vec2f(0.5)) * 0.05;
  } else {
    let sw = rwSwell(v.wp.xz, t, fw);
    g = sw.yz * swA;
    let rq = v.wp.xz * 55.0;
    g += (vec2f(rwNoise(rq + vec2f(t * 0.9, t * 0.4)), rwNoise(rq * 1.3 + vec2f(5.2 - t * 0.3, 1.7 - t * 1.0))) - vec2f(0.5)) * 0.06 * swA * (1.0 - smoothstep(0.6, 1.3, fw * 55.0));
    g += rwOuter(v.wp.xz, t, fw).yz * wo * sat(gap * 3.0);
    rp = rwRipples(v.wp.xz, t);
    g += rp.yz;
  }
  let N = normalize(vec3f(-g.x, 1.0, -g.y));
  let Vd = normalize(F.camPos.xyz - v.wp);
  let nv = clamp(dot(N, Vd), 1e-3, 1.0);

  let surfD = linDepth(v.pos.z);
  let d0 = opaqueDepthAt(fc);
  let thick0 = max(linDepth(d0) - surfD, 0.0);

  // screen-space refraction; fall back when the refracted sample is in front of the water or left the pool
  let Nv = (F.view * vec4f(N, 0.0)).xyz;
  let kref = RW.shallow.w * 0.05 * sat(thick0 * 3.0);
  var ruv = uv + vec2f(-Nv.x / aspect, Nv.y) * kref;
  var dr = opaqueDepthAt(clamp(ruv * F.viewport.xy, vec2f(0.0), vpMax));
  if (linDepth(dr) < surfD) { ruv = uv; dr = d0; }
  var hp = F.invViewProj * vec4f(vec2f(ruv.x * 2.0 - 1.0, 1.0 - ruv.y * 2.0), dr, 1.0);
  var fp = hp.xyz / hp.w;
  let wlev = select(RW.origin.w, py.x, isPool);
  var escaped = false;
  if (isPool) {
    escaped = any(fp.xz < prect.xy - vec2f(0.004)) || any(fp.xz > prect.zw + vec2f(0.004)) || fp.y > wlev;
  }
  if (escaped) {
    ruv = uv; dr = d0;
    hp = F.invViewProj * vec4f(vec2f(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0), d0, 1.0);
    fp = hp.xyz / hp.w;
  }
  var bg = sampleOpaque(ruv);

  // pool: mosaic tile grout and per-tile shade on the floor and walls seen through the water
  let inPool = all(fp.xz > prect.xy - vec2f(0.004)) && all(fp.xz < prect.zw + vec2f(0.004));
  if (isPool && inPool) {
    let tile = RW.dims.w;
    let q = fp - vec3f(prect.x, py.y, prect.y);
    let onFloor = fp.y < py.y + 0.003;
    let onWX = min(abs(fp.x - prect.x), abs(fp.x - prect.z)) < 0.003;
    let onWZ = min(abs(fp.z - prect.y), abs(fp.z - prect.w)) < 0.003;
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
  var lit = dr < 1.0 && fp.y > RW.origin.y - 1.5;
  if (isPool) { lit = inPool; }
  if (lit && dv > 0.0) {
    let cp = fp.xz + L.xz * dv * 0.6;
    let farC = smoothstep(0.35, 0.9, fw * 9.5);
    var ca = 0.12;
    if (farC < 1.0) { ca = mix(rwCaustic(cp * select(1.0, 1.6, isPool), t), 0.12, farC); }
    ca *= smoothstep(0.0, 0.02, dv);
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

  if (!isPool) {
    // calm lapping line along the beach, foam on tap ripples
    let lap = 0.5 + 0.5 * sin(t * 1.1 - gap * 70.0);
    let shore = 1.0 - smoothstep(0.0, 0.010 + 0.012 * lap, gap + rp.x);
    var ft = rwFoamTex(v.wp.xz, t);
    ft = mix(ft, 0.5, smoothstep(0.4, 1.0, fw * 34.0));
    let foam = max(sat(shore * (0.45 + 0.55 * ft)) * 0.8, sat(rp.w) * smoothstep(0.3, 0.75, ft + rp.w * 0.4) * 0.8);
    let foamCol = RW.foamC.rgb * (irradiance(N) * 0.9 + F.sunColor.rgb * nl * sh * 0.3);
    c = mix(c, foamCol, foam);
    c = mix(sampleOpaque(uv), c, smoothstep(0.0, 0.004, gap));
  }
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
  let a = dash * edge * RW.outer.y;
  return vec4f(vec3f(1.0, 0.97, 0.9) * 1.6 * a, a);
}
`;

// ───────────────────────────── createResortExtended ─────────────────────────────
/**
 * opts: seed (11), palette (block palette keys), camera (partial resortExtendedCamera() args or OrbitCamera options),
 *       haze (partial RESORT_EXT_HAZE), outline (false), swell (0.0025), outerSwell (0.004), vegetation (true),
 *       autoUpdate (true), wedgeMargin (0.32 rad), sway (1)
 * Returns { update, onPointer, dispose, ready, stats, camera, viewport, resort, setOutline(on), ext }.
 */
export function createResortExtended(engine, scene, opts = {}) {
  const t0 = performance.now();
  const seed = opts.seed ?? 11;
  const base = D.base, L = D.level, T = D.terrace;
  const camOpt = opts.camera && opts.camera.target ? { ...RESORT_EXT_CAMERA, ...opts.camera } : resortExtendedCamera(opts.camera || {});
  const lim = (camOpt.fov * Math.PI) / 360 + (opts.wedgeMargin ?? 0.32);

  const resort = createResort(engine, scene, { extended: true, seed, palette: opts.palette, environment: false, autoUpdate: opts.autoUpdate, sway: opts.sway });
  if (opts.environment !== false) scene.setEnvironment({ ...RESORT_ENV, ...RESORT_EXT_HAZE, ...(opts.haze || {}) });
  const tBlock = performance.now();
  const { shape, lay, pal } = resort;
  const ext = makeResortExtendedShape(shape, lay, seed);
  const fineR = D.slab.width / 2 + (opts.terrainFine ?? 210) * DX - 0.05;

  // villa copies: the block's villa unit translated by whole grid cells (pools need the fine grid for their cut-out)
  const P0 = lay.pool;
  const pools = [{ x0: P0.x0, x1: P0.x1, z0: P0.z0, z1: P0.z1, y: base + T - D.pool.drop, floor: base + T - D.pool.depth }];
  const villaParts = RI.buildVilla(lay);
  // the villa unit's variants: mirrored about the pool's centre line (grid lines stay grid lines) and a single storey
  const xc = (P0.x0 + P0.x1) / 2;
  const variantOf = (m, mirror, single) => {
    let out = m;
    if (single) {   // drop the upper floor (everything above the main roof)
      const P = m.positions, I = [];
      for (let t = 0; t < m.indices.length; t += 3) {
        const a = m.indices[t], b = m.indices[t + 1], c = m.indices[t + 2];
        if (Math.min(P[a * 3 + 1], P[b * 3 + 1], P[c * 3 + 1]) > T + 0.256) continue;
        I.push(a, b, c);
      }
      out = { ...m, indices: new Uint32Array(I) };
    }
    if (mirror) {
      out = E.transformMesh(out, M4.trs([2 * xc, 0, 0], [0, 0, 0], [-1, 1, 1]));
      const I = out.indices; for (let t = 0; t < I.length; t += 3) { const q = I[t + 1]; I[t + 1] = I[t + 2]; I[t + 2] = q; }
    }
    return out;
  };
  const vcache = new Map();
  const villaVariant = (k, mirror, single) => {
    const key = k + (mirror ? 'm' : '') + (single ? 's' : '');
    if (!vcache.has(key)) vcache.set(key, variantOf(villaParts[k], mirror, single));
    return vcache.get(key);
  };
  const copies = { walls: [], roof: [], glass: [], frames: [], wood: [], coping: [], basin: [] };
  const basin0 = buildBasin(P0, T, T - D.pool.depth, pal);
  {
    // only the villas in the camera's view wedge are built
    const { eye: e0, fwd, right } = camFrame(camOpt);
    ext.villas = ext.villas.filter((v) => {
      const cx = -0.2 + v.ox - e0[0], cz = -0.65 + v.oz - e0[2], d = Math.hypot(cx, cz);
      return d < 2.5 || Math.abs(Math.atan2(cx * right[0] + cz * right[1], cx * fwd[0] + cz * fwd[1])) < lim + 0.9 / d;
    });
  }
  for (const v of ext.villas) {
    const withPool = Math.max(Math.abs(P0.x0 + v.ox), Math.abs(P0.x1 + v.ox), Math.abs(P0.z0 + v.oz)) < fineR && pools.length < MAXP;
    const M = M4.trs([v.ox, v.oy + base, v.oz], [0, 0, 0], 1);
    for (const k of ['walls', 'roof', 'glass', 'frames', 'wood']) copies[k].push(E.transformMesh(villaVariant(k, v.mirror, v.single), M));
    if (withPool) {
      copies.coping.push(E.transformMesh(villaVariant('coping', v.mirror, false), M));
      copies.basin.push(E.transformMesh(basin0, M));
      pools.push({ x0: P0.x0 + v.ox, x1: P0.x1 + v.ox, z0: P0.z0 + v.oz, z1: P0.z1 + v.oz, y: base + T + v.oy - D.pool.drop, floor: base + T + v.oy - D.pool.depth });
    }
    v.pool = withPool;
  }
  const poolsLocal = pools.map((p) => ({ x0: p.x0, x1: p.x1, z0: p.z0, z1: p.z1 }));
  const terr = buildTerrain(shape, lay, ext, pal, camOpt, lim, poolsLocal, opts);
  const tTerr = performance.now();
  const water = buildWater(ext, camOpt, lim, pools, opts);
  const tSea = performance.now();

  const items = [];
  const add = (m, mat, tr) => { const it = scene.add(m, mat, tr); items.push(it); return it; };
  add(terr.mesh, { color: '#FFFFFF', roughness: 0.86, castShadow: false }, { position: [0, base, 0] });   // the block terrain's material
  const mats = {
    walls: { color: pal.stucco, roughness: 0.88 }, roof: { color: pal.stucco, roughness: 0.8 },
    glass: { color: pal.glass, roughness: 0.05, clearcoat: 1, clearcoatRoughness: 0.03, emissive: '#FFB878', emissiveStrength: 0.12 },
    frames: { color: pal.frame, roughness: 0.55 }, wood: { color: pal.wood, roughness: 0.7, clearcoat: 0.15 }, coping: { color: pal.paving, roughness: 0.75 },
    basin: { color: '#FFFFFF', roughness: 0.35, clearcoat: 0.3, castShadow: false },
  };
  for (const k in copies) if (copies[k].length) add(mergeFast(copies[k]), mats[k]);

  // beach sets, palms, shrubs
  const props = placeProps(ext, camOpt, lim, seed, opts);
  const { eye } = camFrame(camOpt);
  {
    const lp = RI.loungerParts(), pp = RI.parasolParts(pal);
    const lf = [], lc = [], poles = [], canopies = [], finials = [];
    const nrm = V.norm([0.45, 0, 0.9]), side = [nrm[2], 0, -nrm[0]];
    for (const st of props.sets) {
      // a parasol, two loungers beside it facing the sea (the block's arrangement)
      const m = M4.trs([st.x, st.y + base, st.z], [0.04 * Math.sin(st.s * 5), st.s * 1.7, 0.04 * Math.cos(st.s * 3)], 1);
      poles.push(E.transformMesh(pp.pole, m)); canopies.push(E.transformMesh(pp.canopy, m)); finials.push(E.transformMesh(pp.finial, m));
      const fx = nrm[0] + (st.s - 0.5) * 0.4, fz = nrm[2], yaw = Math.atan2(-fz, fx);
      for (const o of [-0.075, 0.075]) {
        const x = st.x + side[0] * o - nrm[0] * 0.1, z = st.z + side[2] * o - nrm[2] * 0.1;
        const lm = M4.trs([x, ext.heightAt(x, z) + base, z], [0, yaw, 0], 1);
        lf.push(E.transformMesh(lp.frame, lm)); lc.push(E.transformMesh(lp.cushion, lm));
      }
    }
    if (lf.length) {
      add(mergeFast(lf), { color: pal.wood, roughness: 0.62, clearcoat: 0.2 });
      add(mergeFast(lc), { color: pal.cushion, roughness: 0.9 });
      add(mergeFast(poles), { color: pal.wood, roughness: 0.6 });
      add(mergeFast(canopies), { color: '#FFFFFF', roughness: 0.78, doubleSided: true });
      add(mergeFast(finials), { color: pal.wood, roughness: 0.5 });
    }
  }
  // palms: the block's generator (6 variants), near ones swaying like the block's crowns
  const crowns = [];
  {
    const vars = [];
    for (let k = 0; k < 6; k++) vars.push(RI.buildPalm(pal, 0.46, 0.15, 0, k + 1));
    const far = { trunk: [], crown: [], hub: [] };
    for (const p of props.palms) {
      const vp = vars[p.v], s = p.h / 0.46, rot = -p.dirA;
      const y = p.y - 0.01;
      const Mt = M4.trs([p.x, y + base, p.z], [0, rot, 0], s);
      const top = E.mat4.transformPoint(Mt, vp.top);
      const yaw0 = (p.v + 1) * 0.9 + rot;
      if (p.d < 3) {
        add(vp.trunk, { color: '#FFFFFF', roughness: 0.85 }, { position: [p.x, y + base, p.z], rotation: [0, rot, 0], scale: s });
        const cr = add(vp.crown, { color: '#FFFFFF', roughness: 0.62, doubleSided: true }, { position: top, rotation: [0, yaw0, 0], scale: s });
        const hub = add(vp.hub, { color: '#5E5236', roughness: 0.7 }, { position: top, rotation: [0, yaw0, 0], scale: s });
        crowns.push({ items: [cr, hub], yaw0, ph: p.x * 3.1 + p.z });
      } else {
        far.trunk.push(E.transformMesh(vp.trunk, Mt));
        const Mc = M4.trs(top, [0, yaw0, 0], s);
        far.crown.push(E.transformMesh(vp.crown, Mc)); far.hub.push(E.transformMesh(vp.hub, Mc));
      }
    }
    if (far.trunk.length) {
      add(mergeFast(far.trunk), { color: '#FFFFFF', roughness: 0.85 });
      add(mergeFast(far.crown), { color: '#FFFFFF', roughness: 0.62, doubleSided: true });
      add(mergeFast(far.hub), { color: '#5E5236', roughness: 0.7 });
    }
  }
  const veg = opts.vegetation === false || !props.shrubs.length ? null : createVegetation(engine, scene, {
    instances: props.shrubs.map((s) => ({ pos: [s.x, s.y + base - 0.004, s.z], yaw: s.r * 40, species: s.r < 0.55 ? 'blackbrush' : 'sage',
      scale: 0.06 + 0.06 * ((s.r * 7.3) % 1), tint: s.r < 0.55 ? [0.62, 0.95, 0.5] : [0.7, 0.92, 0.6] })),
    seed: seed + 3, wind: { dir: [-0.45, -0.9], strength: 0.5 }, lod: { eye, near: 0.085, far: 0.022 }, autoUpdate: opts.autoUpdate,
  });
  const tProps = performance.now();
  const prevFit = scene.shadow.fit;
  scene.shadow.fit = opts.shadowFit || { center: [-0.4, 0.5, -0.6], radius: 3.6 };

  // ── GPU ──
  const dev = engine.device, UB = GPUBufferUsage;
  const U = new Float32Array(32 + 64 + MAXP * 8);
  const deep = E.color(pal.water), shal = E.color(pal.shallow), poolC = E.color(pal.pool), foamC = E.color(pal.foam);
  const sdir = V.norm([-0.45, 0, -0.9]);
  U.set([lay.hw, lay.hd, lay.r, D.pool.tile], 0);
  U.set([0, base, 0, base + L], 4);
  U.set([deep[0], deep[1], deep[2], opts.absorption ?? 1.9], 8);
  U.set([shal[0], shal[1], shal[2], opts.refraction ?? 1.0], 12);
  U.set([poolC[0], poolC[1], poolC[2], 0.9], 16);
  U.set([sdir[0], sdir[2], opts.swell ?? 0.0025, 0.8], 20);
  U.set([foamC[0], foamC[1], foamC[2], opts.caustics ?? 1.1], 24);
  U.set([opts.outerSwell ?? 0.004, opts.outline ? 1 : 0, 0, 0], 28);
  pools.forEach((p, i) => { U.set([p.x0, p.z0, p.x1, p.z1], 96 + i * 8); U.set([p.y, p.floor, 0, 0], 100 + i * 8); });
  const ubuf = dev.createBuffer({ label: 'resort-ext-u', size: U.byteLength, usage: UB.UNIFORM | UB.COPY_DST });
  let disposed = false;
  const writeU = () => { if (!disposed) dev.queue.writeBuffer(ubuf, 0, U); };
  writeU();
  const lay1 = dev.createBindGroupLayout({ label: 'resort-ext', entries: [{ binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } }] });
  const bg1 = dev.createBindGroup({ layout: lay1, entries: [{ binding: 0, resource: { buffer: ubuf } }] });
  const lineMesh = outlineMesh(ext.heightAt, lay.hw, lay.r, L, base);
  let pWater = null, pLine = null;
  const { compile, makePipe } = pipeTools(dev, 'resort-ext');
  const ms = { count: engine.formats.sampleCount };
  const tDepth = { format: engine.formats.depth, depthWriteEnabled: false, depthCompare: 'less' };
  const ready = (async () => {
    const mod = await compile('resort-ext-water', E.WGSL.frame + E.WGSL.trans + RX_WGSL);
    const layout = mod && dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.frame, lay1, engine.layouts.trans] });
    const [a, c] = await Promise.all([
      mod && makePipe('resort-ext-water', {
        layout, vertex: { module: mod, entryPoint: 'vs_rx', buffers: [E.VERTEX_LAYOUT] },
        fragment: { module: mod, entryPoint: 'fs_rx', targets: [{ format: engine.formats.color }] },
        primitive: { cullMode: 'none' }, depthStencil: tDepth, multisample: ms }),
      mod && makePipe('resort-ext-line', {
        layout, vertex: { module: mod, entryPoint: 'vs_line', buffers: [E.VERTEX_LAYOUT] },
        fragment: { module: mod, entryPoint: 'fs_line', targets: [{ format: engine.formats.color,
          blend: { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' } } }] },
        primitive: { cullMode: 'none' }, depthStencil: tDepth, multisample: ms }),
    ]);
    if (disposed) return false;
    pWater = a || null; pLine = c || null;
    scene.changed();
    const [bOk, vOk] = await Promise.all([resort.ready, veg ? veg.ready : true]);
    return !!(a && c && bOk && vOk);
  })();

  const drawMesh = (p, m) => { const g = engine.upload(m); p.setVertexBuffer(0, g.vb); p.setIndexBuffer(g.ib, 'uint32'); p.drawIndexed(g.count); };
  const prevT = scene.onTransparent;
  const onTransparent = (ctx) => {
    if (prevT) prevT(ctx);
    if (disposed) return;
    const p = ctx.pass;
    const use = (pipe) => { p.setPipeline(pipe); p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, bg1); p.setBindGroup(2, ctx.bindGroups.trans); };
    if (pWater) { use(pWater); drawMesh(p, water.mesh); }
    if (pLine && U[29] > 0) { use(pLine); drawMesh(p, lineMesh); }
  };
  scene.onTransparent = onTransparent;

  // ── per frame: the outer palms near the camera sway like the block's crowns ──
  const sway = opts.sway ?? 1;
  let lastT = 0, busyUntil = -1;
  const update = (t) => {
    if (disposed) return;
    lastT = t;
    for (const c of crowns) {
      const rx = sway * 0.035 * Math.sin(t * 0.8 + c.ph) + sway * 0.012 * Math.sin(t * 2.1 + c.ph * 2);
      const rz = sway * 0.03 * Math.sin(t * 0.63 + c.ph * 1.7);
      for (const it of c.items) it.rotation = [rx, c.yaw0 + sway * 0.02 * Math.sin(t * 0.5 + c.ph), rz];
    }
    if (t < busyUntil && !engine.viewports.some((v) => v.scene === scene && v.live)) queueMicrotask(() => { if (!disposed) scene.changed(); });
  };
  const prevUpdate = scene.update;
  if (opts.autoUpdate !== false) scene.update = (t, dt) => { if (prevUpdate) prevUpdate(t, dt); update(t, dt); };

  // ── pointer: a press on the sea makes a ripple (the block itself has no tap interaction) ──
  let slot = 0;
  const ripple = (x, z, amp) => {
    U.set([x, z, lastT, amp], 32 + (slot++ % 16) * 4);
    writeU();
    busyUntil = Math.max(busyUntil, lastT + 6);
    scene.changed();
  };
  const hitSea = (e, vp) => {
    const p = pointerOnPlane(engine, e, vp, base + L); if (!p) return null;
    if (ext.heightAt(p[0], p[1]) > L - 0.004) return null;
    return p;
  };
  const drags = new Map();
  const onPointer = (e, vp) => {
    if (disposed || !vp) return false;
    const type = e.type;
    if (type === 'pointerdown' || type === 'click') {
      const p = hitSea(e, vp); if (!p) return false;
      ripple(p[0], p[1], 0.01);
      if (type === 'pointerdown') drags.set(e.pointerId, { p });
      vp.invalidate?.();
      return true;
    }
    const d = drags.get(e.pointerId);
    if (type === 'pointerup' || type === 'pointercancel' || type === 'lostpointercapture') { drags.delete(e.pointerId); return !!d; }
    if (type !== 'pointermove' || !d) return false;
    const p = hitSea(e, vp);
    if (p && Math.hypot(p[0] - d.p[0], p[1] - d.p[1]) > 0.06) { ripple(p[0], p[1], 0.0035); d.p = p; }
    return true;
  };
  const setOutline = (on) => { U[29] = on ? 1 : 0; writeU(); scene.changed(); };

  const dispose = () => {
    if (disposed) return;
    if (scene.onTransparent === onTransparent) scene.onTransparent = prevT || null;
    if (opts.autoUpdate !== false && scene.update) scene.update = prevUpdate || null;
    disposed = true;
    for (const it of items) scene.remove(it);
    scene.shadow.fit = prevFit;
    veg?.dispose();
    resort.dispose();
    ubuf.destroy();
    scene.changed();
  };

  const vc = (m) => m.positions.length / 3;
  const blockVerts = resort.items.reduce((s, it) => s + vc(it.mesh), 0);
  const ownVerts = items.reduce((s, it) => s + vc(it.mesh), 0);
  const tEnd = performance.now();
  const stats = {
    buildMs: Math.round(tEnd - t0),
    phases: { block: Math.round(tBlock - t0), terrain: Math.round(tTerr - tBlock), water: Math.round(tSea - tTerr), props: Math.round(tProps - tSea) },
    get vertices() { return ownVerts + vc(water.mesh) + blockVerts + (veg ? veg.stats.drawnVertices : 0); },
    terrain: vc(terr.mesh), terrainGrid: terr.grid, water: vc(water.mesh), block: blockVerts,
    villas: ext.villas.length, pools: pools.length, sets: props.sets.length, palms: props.palms.length, shrubs: props.shrubs.length,
  };
  return { update, onPointer, dispose, ready, stats, camera: { ...camOpt }, viewport: RESORT_EXT_VIEWPORT, resort, ext, items, setOutline, _ripple: ripple };
}

export const _resortExtInternal = { makeResortExtendedShape, buildTerrain, buildWater, placeProps, ROW };
