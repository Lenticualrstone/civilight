// Civilight 3D prototype — "강" EXTENDED: the river BLOCK (scenes/river.js) kept exactly as the centre of a valley that
// continues outward (full-bleed square background, no block).
//
// What is the same as the block (built by createRiver itself, extended mode):
//   seed, river centre line and channel profile, bank noise, terrain colour rule, the four boulders (same placement and
//   displacement), pebbles, grass tufts, the footbridge, palette, materials, sun and ambient, and the flow texture that
//   drives the water inside the old footprint (ripples, foam collars and wakes, caustics).
// What is switched off: cut sides / bottom cap, the floor, the glass water walls.
// What is added around it:
//   • the river continues upstream (into the view, meandering, then bending away behind a spur) and downstream (past the
//     camera), the same channel profile and width function along the extended centre line;
//   • one terrain grid aligned with the block's own grid (the same grid points, hence the same heights, normals and
//     colours inside the footprint), cells growing outward; outside, the same height function with a valley that
//     ramps in smoothly from zero at the old border: block-scale hummocks on the meadow, then wooded valley sides,
//     spurs and ridges that close the back (no sky in frame);
//   • one water surface: the block's flow texture inside the footprint, faded to per-vertex flow / depth / foam baked
//     from the same rules (same potential flow around stones) outside; same shading;
//   • more boulders in the stream, pebbles on the gravel beaches and grass tufts on the banks — the block's generators at
//     the block's density, thinned with distance; pines and shrubs (scenes/vegetation.js) on the valley sides.
//
//   import { createRiverExtended } from './scenes/river-extended.js';
//   const x = createRiverExtended(engine, scene, {});
//   const cam = new E.OrbitCamera({ ...x.camera, mode: 'tilt', tiltDeg: 1.5 });
//   const vp = engine.addViewport({ element, scene, camera: cam, ...x.viewport });
//   x.setOutline(true); x.setFlow(1.2); x.dispose();
//
// Grids are culled to the camera's horizontal view wedge (+ margin): use mode 'tilt' or keep orbiting small.

import * as E from '../engine.js';
import { createRiver, RIVER_DIMS, RIVER_ENV, RIVER_PATH, riverTerrainColor, _riverInternal as RI } from './river.js';
import { createVegetation } from './vegetation.js';

const V = E.vec3;
const cl = (x) => Math.max(0, Math.min(1, x));
const sm = (a, b, x) => { const t = cl((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

const YAW = 0.62;   // the block's familiar view direction

// ───────────────────────────── camera ─────────────────────────────
/**
 * OrbitCamera options for a square viewport, built like the coast's: the block's yaw, the block centre `block` (NDC)
 * below the middle, the look-down from `horizon` (NDC of the horizontal direction, > 1 = above the frame top).
 */
export function riverExtendedCamera({ fov = 50, yaw = YAW, horizon = 0.88, block = -0.04, distance = 2.45, side = 0.12 } = {}) {
  const t = Math.tan((fov * Math.PI) / 360);
  const pitch = Math.atan(horizon * t), dep = pitch + Math.atan(-block * t);
  // `side`: the block centre slides this far (world units) to the left of the view axis, so the bridge and the stones
  // sit in the middle of the frame
  const C = [side * Math.cos(yaw), RIVER_DIMS.base + RIVER_DIMS.level, -side * Math.sin(yaw)];
  const eye = [C[0] + distance * Math.cos(dep) * Math.sin(yaw), C[1] + distance * Math.sin(dep), C[2] + distance * Math.cos(dep) * Math.cos(yaw)];
  const target = [eye[0] - distance * Math.cos(pitch) * Math.sin(yaw), eye[1] - distance * Math.sin(pitch), eye[2] - distance * Math.cos(pitch) * Math.cos(yaw)];
  return { target, yaw, pitch, distance, fov, near: 0.05, far: 400, minPitch: -0.2, maxPitch: 1.4, minDistance: 1.5, maxDistance: 12 };
}
export const RIVER_EXT_CAMERA = riverExtendedCamera();
export const RIVER_EXT_VIEWPORT = { radius: 0 };
// the block's environment (same sky light), with an aerial haze for the valley instead of the block's dark navy fog
export const RIVER_EXT_ENV = { ...RIVER_ENV, fog: 0.028, fogColor: '#4C5E62' };

// ───────────────────────────── grid / culling helpers (as in coast-extended) ─────────────────────────────
/** Axis coordinates: the block's own grid lines (-hw + i·dx) for |u| ≤ uFine cells from the centre, then growing cells. */
function axisCoords(n, width, uFine, ratio, maxDist) {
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
function camFrame(cam) {
  const p = cam.pitch, y = cam.yaw, d = cam.distance, t = cam.target;
  const eye = [t[0] + d * Math.cos(p) * Math.sin(y), t[1] + d * Math.sin(p), t[2] + d * Math.cos(p) * Math.cos(y)];
  return { eye, fwd: [-Math.sin(y), -Math.cos(y)], right: [Math.cos(y), -Math.sin(y)] };
}
function wedge(xs, zs, cam, lim, nearR2 = 12) {
  const { eye, fwd, right } = camFrame(cam);
  const NX = xs.length, NZ = zs.length, ang = new Float32Array(NX * NZ), near = new Uint8Array(NX * NZ);
  for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) {
    const dx = xs[i] - eye[0], dz = zs[j] - eye[2], k = j * NX + i;
    ang[k] = Math.atan2(dx * right[0] + dz * right[1], dx * fwd[0] + dz * fwd[1]);
    near[k] = dx * dx + dz * dz < nearR2 ? 1 : 0;
  }
  return (i, j) => {
    const a = j * NX + i, b = a + 1, c = a + NX + 1, d = a + NX;
    if (near[a] | near[b] | near[c] | near[d]) return true;
    const mn = Math.min(ang[a], ang[b], ang[c], ang[d]), mx = Math.max(ang[a], ang[b], ang[c], ang[d]);
    return mx - mn < Math.PI && mx >= -lim && mn <= lim;
  };
}
/** Dart throwing over the visible ground (camera wedge, within `reach` of the eye). */
function scatter(cam, lim, seed, reach, candidates, fn) {
  const rnd = E.makeNoise(seed).rand;
  const { eye, fwd, right } = camFrame(cam);
  const S = reach, N = Math.round(candidates * (2 * S) * (2 * S));
  for (let k = 0; k < N; k++) {
    const x = eye[0] + (rnd() * 2 - 1) * S, z = eye[2] + (rnd() * 2 - 1) * S;
    const dxe = x - eye[0], dze = z - eye[2], d = Math.hypot(dxe, dze);
    if (d > S) continue;
    const a = Math.atan2(dxe * right[0] + dze * right[1], dxe * fwd[0] + dze * fwd[1]);
    if (Math.abs(a) > lim && d > 1.5) continue;
    fn(x, z, d, rnd);
  }
}

// ───────────────────────────── the extended river centre line ─────────────────────────────
/** Uniform Catmull-Rom through ctrl[1..n-2] (ctrl[0] and ctrl[n-1] only shape the ends), `per` samples a segment. */
function crSegs(ctrl, per) {
  const out = [];
  for (let i = 1; i < ctrl.length - 2; i++) {
    const p0 = ctrl[i - 1], p1 = ctrl[i], p2 = ctrl[i + 1], p3 = ctrl[i + 2];
    for (let s = i === 1 ? 0 : 1; s <= per; s++) {
      const t = s / per, t2 = t * t, t3 = t2 * t;
      out.push([0, 1].map((k) => 0.5 * (2 * p1[k] + (-p0[k] + p2[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t3)));
    }
  }
  return out;
}
/**
 * Upstream: on from the block's back end into the view, meandering at the block's scale, then turning right behind a
 * spur. Downstream: on from the front end, past the camera on the left. The first new point continues the block's end
 * tangent, so the centre line has no kink.
 */
function extendedCentreLine() {
  const fw = [-Math.sin(YAW), -Math.cos(YAW)], rt = [Math.cos(YAW), -Math.sin(YAW)];
  const B0 = [-0.5, -1.6], B1 = [-0.48, -1.0];
  const at = (a, b) => [B0[0] + fw[0] * a + rt[0] * b, B0[1] + fw[1] * a + rt[1] * b];
  const up = [B1, B0, [-0.52, -2.2], at(1.35, -0.35), at(2.2, 0.35), at(3.0, -0.25), at(3.9, -0.9), at(4.8, -0.4), at(5.6, 0.6),
    at(6.2, 1.8), at(6.6, 3.2), at(7.4, 4.4), at(8.6, 5.2), at(10.5, 5.6), at(13, 6.6), at(17, 8), at(22, 9), at(30, 11), at(40, 13)];
  const D0 = [-0.32, 1.6], D1 = [-0.18, 0.86];
  const dn = [D1, D0, [-0.46, 2.34], [-0.75, 3.0], [-1.25, 3.55], [-1.6, 4.3], [-1.55, 5.3], [-1.9, 6.4], [-2.6, 7.6], [-3.0, 9.5], [-3.6, 13], [-4.0, 18], [-4.5, 24]];
  return { up: crSegs(up, 24), down: crSegs(dn, 24) };
}

/** Nearest-point field over a polyline, with a bucket grid (exact within R) and a coarse fallback further away. */
class PolyField {
  constructor(pts, acc, halfW, R = 1.2, cell = 0.3) {
    this.pts = pts; this.acc = acc; this.halfW = halfW; this.R = R; this.cell = cell;
    let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9;
    for (const [x, z] of pts) { x0 = Math.min(x0, x); z0 = Math.min(z0, z); x1 = Math.max(x1, x); z1 = Math.max(z1, z); }
    this.x0 = x0 - R - cell; this.z0 = z0 - R - cell;
    this.nx = Math.ceil((x1 - x0 + 2 * R + 2 * cell) / cell) + 1; this.nz = Math.ceil((z1 - z0 + 2 * R + 2 * cell) / cell) + 1;
    this.buckets = new Map();
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      const i0 = Math.floor((Math.min(a[0], b[0]) - R - this.x0) / cell), i1 = Math.floor((Math.max(a[0], b[0]) + R - this.x0) / cell);
      const j0 = Math.floor((Math.min(a[1], b[1]) - R - this.z0) / cell), j1 = Math.floor((Math.max(a[1], b[1]) + R - this.z0) / cell);
      for (let j = j0; j <= j1; j++) for (let ii = i0; ii <= i1; ii++) {
        const k = j * this.nx + ii; let L = this.buckets.get(k); if (!L) this.buckets.set(k, (L = [])); L.push(i);
      }
    }
    this.coarse = [];
    for (let i = 0; i < pts.length - 1; i += 8) this.coarse.push(i);
  }
  _seg(i, x, z, best) {
    const a = this.pts[i], b = this.pts[i + 1], ex = b[0] - a[0], ez = b[1] - a[1], L2 = ex * ex + ez * ez;
    const k = cl(((x - a[0]) * ex + (z - a[1]) * ez) / L2);
    const px = a[0] + ex * k - x, pz = a[1] + ez * k - z, d2 = px * px + pz * pz;
    if (d2 < best.d2) { best.d2 = d2; const L = Math.sqrt(L2); best.s = this.acc[i] + k * L; best.t = [ex / L, ez / L]; }
  }
  query(x, z) {
    const best = { d2: 1e18, s: 0, t: [0, 1] };
    const ii = Math.floor((x - this.x0) / this.cell), jj = Math.floor((z - this.z0) / this.cell);
    const L = ii >= 0 && jj >= 0 && ii < this.nx && jj < this.nz ? this.buckets.get(jj * this.nx + ii) : null;
    if (L) for (const i of L) this._seg(i, x, z, best);
    if (best.d2 > this.R * this.R) {
      // coarse chords (every 8th point) — only distances above R use it, where nothing depends on fine detail
      const c = { d2: 1e18, s: 0, t: [0, 1] };
      const P = this.pts, A = this.acc;
      for (let n = 0; n < this.coarse.length; n++) {
        const i = this.coarse[n], j = Math.min(P.length - 1, i + 8);
        const a = P[i], b = P[j], ex = b[0] - a[0], ez = b[1] - a[1], L2 = ex * ex + ez * ez || 1e-9;
        const k = cl(((x - a[0]) * ex + (z - a[1]) * ez) / L2);
        const px = a[0] + ex * k - x, pz = a[1] + ez * k - z, d2 = px * px + pz * pz;
        if (d2 < c.d2) { c.d2 = d2; const Ln = Math.sqrt(L2); c.s = A[i] + (A[j] - A[i]) * k; c.t = [ex / Ln, ez / Ln]; }
      }
      if (c.d2 < best.d2) Object.assign(best, c);
    }
    const s = best.s;
    return { d: Math.sqrt(best.d2), side: 1, s, t: best.t, hw: this.halfW(s) };
  }
}

// ───────────────────────────── extended height (pure) ─────────────────────────────
/**
 * The block's world (makeShape(seed)) continued past the footprint. Inside the footprint heightAt === shape.height;
 * outside, the river follows the extended centre line with the block's own channel profile (shape.heightF), and the
 * valley ramps in with smoothstep(distance outside the old border).
 */
export function makeExtendedRiver(shape, seed = 5) {
  const { slab, level } = RIVER_DIMS;
  const hw = slab.width / 2, hd = slab.depth / 2, r = slab.radius;
  const n = shape.noise, n2 = E.makeNoise(seed + 401);
  const sdf = (x, z) => RI.rrSdf(x, z, hw, hd, r);
  // the block's own dense centre line (same sampling as makeShape), with the extensions on both ends
  const blockPts = E.catmullRom(RIVER_PATH.map(([x, z]) => [x, 0, z]), 320).map((p) => [p[0], p[2]]);
  const { up, down } = extendedCentreLine();
  const upR = up.slice(1).reverse();   // far → near, without B0 (the block has it)
  const pts = [...upR, ...blockPts, ...down.slice(1)];
  const acc = new Float64Array(pts.length);
  const i0 = upR.length;
  for (let i = i0 + 1; i < pts.length; i++) acc[i] = acc[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  for (let i = i0 - 1; i >= 0; i--) acc[i] = acc[i + 1] - Math.hypot(pts[i][0] - pts[i + 1][0], pts[i][1] - pts[i + 1][1]);
  // the same width function, except a broad calm reach upstream (a pool above the block) and a slightly wider river
  // downstream; both start well outside the footprint (the block's ends are at s = 0 and s = total, 0.45 past the border)
  const T = shape.total;
  const widen = (s) => 1 + 1.6 * sm(-0.1, -1.3, s) * sm(-8.5, -6.8, s) + 0.25 * sm(T + 0.6, T + 2.0, s);
  const halfW = (s) => shape.halfW(s) * widen(s);
  const pf = new PolyField(pts, acc, halfW);
  const fieldX = (x, z) => (sdf(x, z) <= 0 ? shape.field(x, z) : pf.query(x, z));
  /** valley floor half width (meadow) along the river: wider downstream, narrow where the spur pinches it upstream */
  const valleyW = (s) => 1.05 + 0.35 * Math.sin(s * 0.55 + 0.7) + 0.25 * n2.value2(s * 0.4, 3.3) + 1.6 * (halfW(s) - shape.halfW(s));
  const valley = (x, z, f) => {
    const d = f.d, vw = valleyW(f.s);
    const rough = n2.fbm2(x * 0.32 + 4.1, z * 0.32 - 2.6, { octaves: 4 });
    const ridge = 1 - Math.abs(n2.fbm2(x * 0.22 - 1.7, z * 0.22 + 5.9, { octaves: 3 }) * 1.7);
    // lower slopes, then the valley sides (spurs and gullies), then ridges that close the view
    const lower = 0.16 * sm(vw - 0.3, vw + 0.9, d) * (0.7 + 0.5 * n2.fbm2(x * 0.9, z * 0.9, { octaves: 3 }));
    const side = (0.75 + 0.4 * rough) * sm(vw + 0.2, vw + 2.8, d);
    const high = 3.0 * sm(vw + 1.6, vw + 6.5, d) * (0.65 + 0.45 * sm(0.1, 0.9, ridge) + 0.3 * rough);
    const gully = 0.07 * n2.fbm2(x * 1.3 - 6.1, z * 1.3 + 2.2, { octaves: 3 }) * sm(vw, vw + 1.5, d);
    return lower + side + high + gully;
  };
  const heightAt = (x, z) => {
    const sd = sdf(x, z);
    if (sd <= 0) return shape.height(x, z);
    const f = pf.query(x, z);
    const y = shape.heightF(x, z, f);
    const W = sm(0, 1.6, sd), u = f.d / f.hw;
    // block-scale hummocks on the meadow (zero at the channel), then the valley
    const hum = 0.018 * n2.fbm2(x * 2.6 + 1.3, z * 2.6 - 7.1, { octaves: 3 }) * sm(1.7, 2.6, u);
    // gravel bars and a low island or two in the broad reach (the block's bed noise, raised)
    const wide = cl((f.hw / shape.halfW(f.s) - 1) / 1.6);
    const bar = wide * 0.085 * Math.max(0, n2.fbm2(x * 1.6 + 2.2, z * 1.6 - 4.4, { octaves: 3 }) + 0.05) * sm(0.15, 0.5, u) * sm(1.1, 0.8, u);
    return y + W * (hum + bar + valley(x, z, f) * sm(1.8, 3.2, u));
  };
  /** woodland cover on the valley sides (0..1) */
  const coverAt = (x, z, f = pf.query(x, z)) => {
    const sd = sdf(x, z); if (sd <= 0) return 0;
    const vw = valleyW(f.s);
    const k = sm(vw + 0.1, vw + 1.0, f.d) * (0.55 + 0.7 * n2.fbm2(x * 0.7 - 2.4, z * 0.7 + 8.1, { octaves: 3 }));
    return sm(0.15, 1.2, sd) * cl(k);
  };
  return { heightAt, field: fieldX, extField: (x, z) => pf.query(x, z), coverAt, sdf, halfW, hw, hd, r, pts, acc, i0, level };
}

// ───────────────────────────── terrain grid ─────────────────────────────
function buildTerrain(shape, ext, pal, cam, lim, o) {
  const { slab, nx, level } = RIVER_DIMS;
  const xs = axisCoords(nx, slab.width, o.terrainFine ?? 140, o.terrainRatio ?? 1.016, o.terrainExtent ?? 40), zs = xs;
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
  const color = riverTerrainColor(shape, pal);
  const n2 = E.makeNoise(7701);
  const forest = E.color('#3E4A26'), forest2 = E.color('#55562E'), rockC = E.color(pal.rock);
  for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) {
    const k = j * NX + i, v = used[k]; if (v < 0) continue;
    const x = xs[i], z = zs[j], y = Hn[k];
    // the block's normal rule: central differences over the grid neighbours
    const il = Math.max(0, i - 1), ir = Math.min(NX - 1, i + 1), jd = Math.max(0, j - 1), ju = Math.min(NZ - 1, j + 1);
    const hx = (Hn[j * NX + ir] - Hn[j * NX + il]) / (xs[ir] - xs[il]), hz = (Hn[ju * NX + i] - Hn[jd * NX + i]) / (zs[ju] - zs[jd]);
    const nrm = V.norm([-hx, 1, -hz]);
    let c = color(x, z, y, nrm);
    const sd = ext.sdf(x, z);
    if (sd > 0) {
      // valley sides: the block's grass darkening to woodland floor under the trees, bare rock on the steepest slopes
      const cov = ext.coverAt(x, z);
      const wf = mix3(forest, forest2, cl(0.5 + 0.8 * n2.fbm2(x * 1.7, z * 1.7, { octaves: 3 })));
      c = mix3(c, wf, cov * 0.85);
      c = mix3(c, rockC, sm(0.62, 0.42, nrm[1]) * sm(0.3, 1.2, sd) * 0.8);
    }
    P[v * 3] = x; P[v * 3 + 1] = y; P[v * 3 + 2] = z;
    Nn.set(nrm, v * 3); C.set(c, v * 3);
    U[v * 2] = (x + slab.width / 2) / slab.width; U[v * 2 + 1] = (z + slab.depth / 2) / slab.depth;
  }
  const I = new Uint32Array(nq * 6);
  let t = 0;
  for (let j = 0; j < NZ - 1; j++) for (let i = 0; i < NX - 1; i++) if (kq[j * (NX - 1) + i]) {
    // the block's quad split (q, q+1, q+W+1 / q, q+W+1, q+W), wound upward
    const a = used[j * NX + i], b = used[j * NX + i + 1], c = used[(j + 1) * NX + i + 1], d = used[(j + 1) * NX + i];
    I[t++] = a; I[t++] = c; I[t++] = b; I[t++] = a; I[t++] = d; I[t++] = c;
  }
  void level;
  return { mesh: RI.rawMesh(P, Nn, U, C, I), grid: [NX, NZ], xs, zs, H: Hn, keepQ: kq };
}

// ───────────────────────────── stones in the stream (the block's rule, continued) ─────────────────────────────
function placeBoulders(shape, ext, cam, lim, seed, o) {
  const { level } = RIVER_DIMS;
  const rnd = E.makeNoise(seed + 613).rand;
  const { eye, fwd, right } = camFrame(cam);
  const out = [];
  const reach = o.boulderReach ?? 16;
  // walk the extended centre line outside the block; the block holds 4 stones on ~3.4 units of river (≈ 1.2 / unit)
  const P = ext.pts, A = ext.acc;
  let next = 0;
  for (let i = 0; i < P.length - 1; i++) {
    const s = A[i];
    if (s >= 0 && s <= shape.total) continue;
    if (Math.abs(s - next) > 3) next = s;
    if ((s < 0 && s > next) || (s > 0 && s < next)) continue;
    const step = (0.35 + 1.1 * rnd()) / (o.boulderDensity ?? 1.15);
    next = s < 0 ? s - step : s + step;
    const p = P[i], q = P[i + 1], L = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1e-6, t = [(q[0] - p[0]) / L, (q[1] - p[1]) / L];
    const hwS = ext.halfW(s), side = rnd() < 0.5 ? -1 : 1, off = side * (0.25 + 0.5 * rnd());
    const left = [-t[1], t[0]];
    const x = p[0] + left[0] * off * hwS, z = p[1] + left[1] * off * hwS;
    if (ext.sdf(x, z) < 0.15) continue;
    const dx = x - eye[0], dz = z - eye[2], d = Math.hypot(dx, dz);
    if (d > reach) continue;
    const a = Math.atan2(dx * right[0] + dz * right[1], dx * fwd[0] + dz * fwd[1]);
    if (Math.abs(a) > lim && d > 1.5) continue;
    const rad = 0.045 + 0.03 * rnd();
    const lift = 0.5, bed = ext.heightAt(x, z);
    const sy = Math.max(0.7, Math.min(2.0, (level + 0.035 - bed) / (rad * (1 + lift))));
    out.push({ x, z, rad, sy, lift, y: bed + rad * sy * lift, dir: t, i: 4 + out.length, pierces: bed + rad * sy * (1 + lift) > level + 0.005, dist: Math.hypot(dx, dz, bed - eye[1]) });
    // a smaller companion now and then (the block's pairs)
    if (rnd() < 0.35) {
      const r2 = rad * (0.5 + 0.3 * rnd()), ang = rnd() * 6.283, dd = rad * 1.3 + r2;
      const x2 = x + Math.cos(ang) * dd, z2 = z + Math.sin(ang) * dd, b2 = ext.heightAt(x2, z2);
      if (level - b2 > 0.01 && ext.sdf(x2, z2) > 0.1) {
        const sy2 = Math.max(0.7, Math.min(2.0, (level + 0.02 - b2) / (r2 * 1.5)));
        out.push({ x: x2, z: z2, rad: r2, sy: sy2, lift, y: b2 + r2 * sy2 * lift, dir: t, i: 4 + out.length, pierces: b2 + r2 * sy2 * 1.5 > level + 0.005, dist: d });
      }
    }
  }
  return out;
}
function buildBoulders(list, seed, pxScale) {
  const rockRng = E.makeNoise(seed + 31);   // the block's displacement noise and rule
  const parts = [];
  for (const b of list) {
    const px = (b.rad * pxScale) / Math.max(0.3, b.dist);
    const detail = px > 30 ? 4 : px > 10 ? 3 : 2;
    const m = E.icosphere({ radius: b.rad, detail, flat: false, displace: (v) => 0.2 * rockRng.simplex3(v[0] * 2.1 + b.i * 3, v[1] * 2.1, v[2] * 2.1) });
    parts.push(E.transformMesh(m, E.mat4.trs([b.x, RIVER_DIMS.base + b.y, b.z], [0.05 * b.i, b.i * 1.3, 0.04], [1.2, b.sy, 1])));
  }
  return parts.length ? E.mergeMeshes(parts) : null;
}

// ───────────────────────────── water (per-vertex flow outside the block) ─────────────────────────────
/** bakeData's rule at one point: flow xz, signed depth, foam source (stones outside the block only: inside, the texture). */
function flowAt(x, z, f, y, stones) {
  const { level } = RIVER_DIMS;
  const u = f.d / f.hw;
  let depth = level - y;
  const U0 = 0.2;
  const sp = U0 * (0.22 + 0.78 * cl(1 - u * u)) * (0.19 / f.hw) * cl(depth / 0.02 + 0.2);
  let vx = f.t[0] * sp, vz = f.t[1] * sp, foam = 0;
  for (const b of stones) {
    if (!b.pierces) continue;
    const R = b.rad * 1.05, rx = x - b.x, rz = z - b.z, rr = Math.hypot(rx, rz);
    if (rr > R * 12) continue;
    if (rr < R * 0.8) depth = Math.min(depth, -0.01);
    const e1 = b.dir, e2 = [-e1[1], e1[0]];
    const lx = rx * e1[0] + rz * e1[1], lz = rx * e2[0] + rz * e2[1];
    const r2 = Math.max(lx * lx + lz * lz, R * R), k = (R * R) / r2;
    const cos2 = (lx * lx - lz * lz) / r2, sin2 = (2 * lx * lz) / r2;
    const fade = Math.exp(-Math.max(0, rr - R) / (R * 2.2));
    const uLoc = 1 - k * cos2, wLoc = -k * sin2;
    const blendU = 1 + (uLoc - 1) * fade, blendW = wLoc * fade;
    const vl = vx * e1[0] + vz * e1[1], vt = vx * e2[0] + vz * e2[1];
    const nl = vl * blendU, nt = vt + vl * blendW;
    vx = e1[0] * nl + e2[0] * nt; vz = e1[1] * nl + e2[1] * nt;
    const collar = Math.exp(-Math.pow((rr - R) / 0.022, 2)) * (0.75 + 0.25 * cl(-lx / R));
    const wake = lx > 0 ? Math.exp(-Math.pow(lz / (R * 0.8 + lx * 0.35), 2)) * Math.exp(-lx / 0.28) * 0.75 : 0;
    foam = Math.max(foam, collar, wake);
  }
  return [vx, vz, depth, foam];
}
/**
 * Water surface over the terrain grid's kept quads that reach below the water (+ the block's 0.004 margin), at y = wl.
 * sample(x, z, bedY) -> [flow x, flow z, signed depth, foam source] per vertex (uv = depth, foam; colour = flow).
 */
export function buildWaterMesh(terr, level, wl, sample) {
  const { xs, zs, H } = terr, NX = xs.length, NZ = zs.length;
  const used = new Int32Array(NX * NZ).fill(-1), kq = [];
  for (let j = 0; j < NZ - 1; j++) for (let i = 0; i < NX - 1; i++) {
    const a = j * NX + i, b = a + 1, c = a + NX + 1, d = a + NX;
    if (!terr.keepQ[j * (NX - 1) + i]) continue;
    if (Math.min(H[a], H[b], H[c], H[d]) >= level + 0.004) continue;
    kq.push(a, b, c, d); used[a] = used[b] = used[c] = used[d] = 0;
  }
  let nv = 0;
  for (let k = 0; k < used.length; k++) if (used[k] === 0) used[k] = nv++;
  const P = new Float32Array(nv * 3), Nn = new Float32Array(nv * 3), U = new Float32Array(nv * 2), C = new Float32Array(nv * 3);
  for (let k = 0; k < used.length; k++) {
    const v = used[k]; if (v < 0) continue;
    const x = xs[k % NX], z = zs[(k / NX) | 0];
    const [vx, vz, depth, foam] = sample(x, z, H[k]);
    P[v * 3] = x; P[v * 3 + 1] = wl; P[v * 3 + 2] = z;
    Nn[v * 3 + 1] = 1;
    U[v * 2] = depth; U[v * 2 + 1] = foam;
    C[v * 3] = vx; C[v * 3 + 1] = vz;
  }
  const I = new Uint32Array((kq.length / 4) * 6);
  let t = 0;
  for (let q = 0; q < kq.length; q += 4) {
    const a = used[kq[q]], b = used[kq[q + 1]], c = used[kq[q + 2]], d = used[kq[q + 3]];
    I[t++] = a; I[t++] = c; I[t++] = b; I[t++] = a; I[t++] = d; I[t++] = c;
  }
  return RI.rawMesh(P, Nn, U, C, I);
}
// stones near each vertex: the block's four (their foam also lives in the texture; the per-vertex copy only matters in
// the fade band at the border) plus the new ones
function buildWater(ext, terr, stones) {
  const { base, level } = RIVER_DIMS;
  return buildWaterMesh(terr, level, base + level, (x, z, y) => flowAt(x, z, ext.field(x, z), y, stones));
}

// the block's helper functions (struct, data texture, ripples, foam, caustics), then the extended surface
const HELPERS_WGSL = RI.WATER_WGSL.slice(0, RI.WATER_WGSL.indexOf('struct RVOut'));
const EXT_WATER_WGSL = HELPERS_WGSL + /* wgsl */`
@group(1) @binding(2) var<uniform> XE: vec4f;   // texture fade width inside the border, outline on
fn footSdf(p: vec2f) -> f32 {
  let q = abs(p - RU.origin.xz) - (RU.dims.xy - vec2f(RU.dims.z));
  return length(max(q, vec2f(0.0))) + min(max(q.x, q.y), 0.0) - RU.dims.z;
}
struct XOut {
  @builtin(position) pos: vec4f,
  @location(0) wp: vec3f,
  @location(1) dat: vec4f,
};
@vertex fn vs_rx(@location(0) p: vec3f, @location(1) n: vec3f, @location(2) uv: vec2f, @location(3) col: vec3f) -> XOut {
  var o: XOut;
  o.wp = p;
  o.dat = vec4f(col.xy, uv.x, uv.y);
  o.pos = F.viewProj * vec4f(p, 1.0);
  return o;
}
@fragment fn fs_rx(v: XOut) -> @location(0) vec4f {
  let t = F.camPos.w;
  let fc = v.pos.xy;
  let vpMax = F.viewport.xy - vec2f(1.0);
  let uv = fc * F.viewport.zw;
  let aspect = F.viewport.x * F.viewport.w;
  // the block's flow texture inside the old footprint, the per-vertex bake outside (faded across XE.x)
  let ws = 1.0 - smoothstep(-XE.x, -0.004, footSdf(v.wp.xz));
  var s = v.dat;
  if (ws > 0.0) { s = mix(s, dataAt(v.wp.xz), ws); }
  let vel = s.xy * RU.flow.x;
  let spd = length(vel);
  let dir = select(vec2f(0.0, 1.0), vel / max(spd, 1e-5), spd > 1e-4);
  let gap = s.z;
  let fw = max(length(fwidth(v.wp.xz)), 1e-5);

  let period = 1.1;
  let tp = t / period;
  let ph0 = fract(tp);
  let ph1 = fract(tp + 0.5);
  let w0 = 1.0 - abs(2.0 * ph0 - 1.0);
  let w1 = 1.0 - w0;
  let p0 = v.wp.xz - vel * (ph0 * period);
  let p1 = v.wp.xz - vel * (ph1 * period);
  let k0 = floor(tp);
  let k1 = floor(tp + 0.5) + 0.37;

  // ripples fade only where a pixel can no longer carry them (far reaches); 1 everywhere in and near the block
  let carry = 1.0 - smoothstep(0.004, 0.02, fw);
  let rs = RU.flow.y * (0.45 + 3.2 * min(spd, 0.4)) * smoothstep(0.0, 0.02, gap) * mix(0.35, 1.0, carry);
  var grad = (flowLayer(p0, dir, k0) * w0 + flowLayer(p1, dir, k1) * w1) * rs;
  grad += vec2f(vnoise(v.wp.xz * 60.0 + vec2f(t * 1.3, 0.0)) - 0.5, vnoise(v.wp.xz * 60.0 + vec2f(3.7, -t * 1.1)) - 0.5) * 0.12 * s.w * carry;
  /*GRAD_HOOK*/
  let N = normalize(vec3f(-grad.x, 1.0, -grad.y));
  let Vd = normalize(F.camPos.xyz - v.wp);
  let nv = clamp(dot(N, Vd), 1e-3, 1.0);

  let surfD = linDepth(v.pos.z);
  let d0 = opaqueDepthAt(fc);
  let thick0 = max(linDepth(d0) - surfD, 0.0);
  let Nv = (F.view * vec4f(N, 0.0)).xyz;
  let kref = RU.shallow.w * 0.05 * sat(thick0 * 4.0);
  var ruv = uv + vec2f(-Nv.x / aspect, Nv.y) * kref;
  var dr = opaqueDepthAt(clamp(ruv * F.viewport.xy, vec2f(0.0), vpMax));
  if (linDepth(dr) < surfD) { ruv = uv; dr = d0; }
  let hp = F.invViewProj * vec4f(vec2f(ruv.x * 2.0 - 1.0, 1.0 - ruv.y * 2.0), dr, 1.0);
  let fp = hp.xyz / hp.w;
  var bg = sampleOpaque(ruv);

  let wlev = RU.origin.w;
  let dv = wlev - fp.y;
  if (dv > 0.0) {
    let L0 = normalize(F.sunDir.xyz);
    let cp = fp.xz + L0.xz * dv * 0.6 + grad * dv * 3.0 - vel * (ph0 * period) * 0.5;
    let cq = fp.xz + L0.xz * dv * 0.6 + grad * dv * 3.0 - vel * (ph1 * period) * 0.5 + vec2f(0.31, 0.17);
    var ca = (caustic(cp, t) * w0 + caustic(cq, t) * w1);
    ca = mix(0.12, ca, carry);
    ca *= exp(-dv * 4.0) * smoothstep(0.0, 0.025, dv);
    let lit = shadowAt(fp, vec3f(0.0, 1.0, 0.0), fc);
    bg *= 1.0 + ca * RU.foamC.w * lit * sat(L0.y);
  }

  let pathL = min(distance(v.wp, fp), 2.5);
  let sigma = -log(max(RU.deep.rgb, vec3f(0.002))) * RU.deep.w;
  let T = exp(-sigma * pathL);
  let L = normalize(F.sunDir.xyz);
  let sh = shadowAt(v.wp, N, fc);
  let scat = RU.shallow.rgb * RU.deep.rgb * (irradiance(vec3f(0.0, 1.0, 0.0)) * 0.12 + F.sunColor.rgb * 0.02 * mix(0.4, 1.0, sh));
  let body = bg * T + scat * (vec3f(1.0) - T);

  let f0 = 0.02;
  let fr = f0 + (1.0 - f0) * pow(sat(1.0 - nv), 5.0);
  let R = reflect(-Vd, N);
  let refl = envColor(R, 0.05, 1.0) * F.ambient.w;
  let H = normalize(L + Vd);
  let nl = sat(dot(N, L));
  let nh = sat(dot(N, H));
  let vh = sat(dot(Vd, H));
  let a = 0.1 * 0.1;
  let spec = min(D_GGX(nh, a) * V_Smith(nv, nl, a) * (f0 + (1.0 - f0) * pow(1.0 - vh, 5.0)) * F.sunColor.rgb * nl * sh, vec3f(40.0));
  var c = body * (1.0 - fr) + refl * fr + spec;

  var ft = foamTex(p0) * w0 + foamTex(p1 + vec2f(0.21, 0.43)) * w1;
  ft = mix(0.5, ft, carry);
  let lap = 0.5 + 0.5 * sin(t * 1.6 + v.wp.x * 9.0 - v.wp.z * 7.0);
  let shore = (1.0 - smoothstep(0.0, 0.006 + 0.006 * lap, gap)) * 0.6;
  let rockF = s.w * RU.flow.z;
  let foam = sat(max(shore * (0.4 + 0.6 * ft), smoothstep(0.35, 0.8, rockF * (0.55 + 0.75 * ft))));
  let foamCol = RU.foamC.rgb * (irradiance(N) * 0.9 + F.sunColor.rgb * nl * sh * 0.3);
  c = mix(c, foamCol, foam * 0.85);
  c = mix(sampleOpaque(uv), c, smoothstep(0.0, 0.005, gap));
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
  let a = dash * edge * XE.y;
  return vec4f(vec3f(1.0, 0.97, 0.9) * 1.6 * a, a);
}
`;

/** Rounded-square footprint ribbon draped on the ground (or the water) for the ?outline view. */
export function footprintOutline(hw, r, heightAt, floorY, lift = 0.006) {
  const P = [], N = [], U = [], C = [], I = [];
  const straight = 2 * (hw - r), arc = (Math.PI / 2) * r, per = 4 * (straight + arc), M = 720;
  const w = 0.009;
  for (let k = 0; k < M; k++) {
    let s = (k / M) * per;
    const side = Math.floor(s / (straight + arc)); s -= side * (straight + arc);
    let lx, lz, nx2, nz2;
    if (s < straight) { lx = -(hw - r) + s; lz = hw; nx2 = 0; nz2 = 1; }
    else { const a = (s - straight) / r; lx = (hw - r) + Math.sin(a) * r; lz = (hw - r) + Math.cos(a) * r; nx2 = Math.sin(a); nz2 = Math.cos(a); }
    const ca = Math.cos(-side * Math.PI / 2), sa = Math.sin(-side * Math.PI / 2);
    const x = lx * ca - lz * sa, z = lz * ca + lx * sa, nx = nx2 * ca - nz2 * sa, nz = nz2 * ca + nx2 * sa;
    for (const o of [-1, 1]) {
      const px = x + nx * w * o, pz = z + nz * w * o;
      P.push(px, Math.max(heightAt(px, pz), floorY) + lift, pz); N.push(0, 1, 0); U.push((k / M) * per, o); C.push(1, 1, 1);
    }
  }
  for (let k = 0; k < M; k++) { const a = k * 2, b = ((k + 1) % M) * 2; I.push(a, b, b + 1, a, b + 1, a + 1); }
  const m = { positions: new Float32Array(P), normals: new Float32Array(N), uvs: new Float32Array(U), colors: new Float32Array(C), indices: new Uint32Array(I) };
  m.bounds = E.computeBounds(m.positions);
  return m;
}

// ───────────────────────────── pebbles, grass tufts (the block's generators), woodland ─────────────────────────────
function buildPebblesExt(ext, cam, lim, pal, seed, o) {
  const { level, base } = RIVER_DIMS;
  const rng = E.makeNoise(seed + 977), rand = () => rng.rand();
  const pb = E.color(pal.pebble), rock = E.color(pal.rock), bed = E.color(pal.bed);
  const protos = [E.icosphere({ radius: 1, detail: 1 }), E.icosphere({ radius: 1, detail: 2 })];
  const list = [];
  const reach = o.pebbleReach ?? 7;
  // the block: 190 stones on ~2.1 unit² of channel and beach (u < 1.45) → ~90 / unit²
  scatter(cam, lim, seed + 979, reach, 260, (x, z, d) => {
    if (ext.sdf(x, z) < 0.01) return;
    const f = ext.field(x, z), u = f.d / f.hw;
    if (u > 1.45) return;
    const w = (u < 0.45 ? 0.35 : u < 1.05 ? 0.8 : 1.0) * 0.36 * sm(reach, reach * 0.4, d);
    if (rand() > w) return;
    const y = ext.heightAt(x, z);
    const far = cl((d - 2.5) / 4);
    const s = (0.012 + 0.022 * Math.pow(rand(), 1.6) * (u > 1.1 ? 0.8 : 1)) * (1 + 0.6 * far);
    const t = rand();
    const c = mix3(mix3(pb, rock, t * 0.7), bed, rand() * 0.35).map((v) => v * (0.85 + 0.3 * rand()));
    const m = E.transformMesh(protos[d < 2.2 ? 1 : 0], E.mat4.trs([x, base + y + s * 0.15, z], [rand() * 0.4, rand() * 6.28, rand() * 0.4], [s * (1 + rand() * 0.5), s * (0.45 + rand() * 0.25), s * (0.8 + rand() * 0.4)]));
    for (let k = 0; k < m.colors.length; k += 3) { m.colors[k] = c[0]; m.colors[k + 1] = c[1]; m.colors[k + 2] = c[2]; }
    list.push(m);
  });
  return list.length ? E.mergeMeshes(list) : null;
}

function buildGrassExt(ext, cam, lim, pal, seed, avoid, o) {
  const { level, base } = RIVER_DIMS;
  const rng = E.makeNoise(seed + 1151), rand = () => rng.rand();
  const g0 = E.color(pal.grass), g1 = E.color(pal.grassDry);
  const P = [], N = [], U = [], C = [], I = [];
  const reach = o.grassReach ?? 9;
  let tufts = 0;
  // the block: 420 tufts on ~3.5 unit² of bank → 120 / unit²; thinned (and slightly enlarged) with distance
  scatter(cam, lim, seed + 1153, reach, 150, (x, z, d) => {
    if (ext.sdf(x, z) < 0.012) return;
    const keep = 0.8 * sm(reach, reach * 0.35, d) * (1 - 0.8 * ext.coverAt(x, z));
    if (rand() > keep) return;
    const f = ext.field(x, z);
    if (f.d / f.hw < 1.55) return;
    if (avoid.some(([ax, az, ar]) => Math.hypot(x - ax, z - az) < ar)) return;
    const y = ext.heightAt(x, z);
    if (y < level + 0.05) return;
    tufts++;
    const big = 1 + 0.9 * cl((d - 2) / 6);
    const blades = 4 + Math.floor(rand() * 3), tint = rand();
    for (let b = 0; b < blades; b++) {
      const ang = rand() * Math.PI * 2, lean = 0.25 + rand() * 0.45, h = (0.028 + rand() * 0.03) * big, w = (0.0045 + rand() * 0.002) * big;
      const ox = x + Math.cos(ang) * 0.008 * rand(), oz = z + Math.sin(ang) * 0.008 * rand();
      const dirx = Math.cos(ang), dirz = Math.sin(ang), px = -dirz, pz = dirx;
      const tip = [ox + dirx * h * lean, base + y + h, oz + dirz * h * lean];
      const a = [ox + px * w, base + y - 0.002, oz + pz * w], c2 = [ox - px * w, base + y - 0.002, oz - pz * w];
      const nrm = V.norm([dirx * 0.35, 1, dirz * 0.35]);
      const bs = mix3(g0, g1, tint * 0.6).map((v) => v * 0.55), top = mix3(g0, g1, 0.3 + tint * 0.7).map((v) => v * 1.15);
      const s = P.length / 3;
      for (const [p, cc] of [[a, bs], [c2, bs], [tip, top]]) { P.push(...p); N.push(...nrm); U.push(0, 0); C.push(...cc); }
      I.push(s, s + 1, s + 2, s, s + 2, s + 1);
    }
  });
  return { mesh: P.length ? RI.rawMesh(P, N, U, C, I) : null, tufts };
}

function plantWoodland(ext, cam, lim, seed, budget) {
  const { base, level } = RIVER_DIMS;
  const nn = E.makeNoise(seed + 2203);
  const out = [];
  scatter(cam, lim + 0.1, seed + 2207, 30, 7, (x, z, d, rnd) => {
    if (out.length >= budget) return;
    const sd = ext.sdf(x, z); if (sd < 0.1) return;
    const f = ext.extField(x, z), u = f.d / f.hw;
    if (u < 2.2) return;
    const cov = ext.coverAt(x, z, f);
    const y = ext.heightAt(x, z);
    if (y < level + 0.06) return;
    const fall = 1 / (1 + (d / 14) ** 2);
    const meadow = 0.06 * sm(2.4, 4, u);   // a lone tree or bush now and then on the meadow
    const rate = (cov * 7 + meadow) * fall;
    if (rnd() > rate / 7) return;
    const far = cl((d - 3) / 12);
    const r = rnd();
    if (cov > 0.3 && r < 0.72) {
      const conifer = nn.value2(x * 0.5, z * 0.5) > -0.25;
      const h = (0.34 + 0.3 * rnd()) * (1 + 0.5 * far);
      out.push({ pos: [x, base + y - 0.01, z], yaw: rnd() * 6.283, species: conifer ? 'pinyon' : 'juniper', scale: conifer ? h * 1.25 : h,
        tint: conifer ? [0.62 + 0.08 * rnd(), 0.95, 0.68] : [0.7, 1.0 + 0.08 * rnd(), 0.62] });
    } else {
      const n = 1 + Math.floor(rnd() * 3);
      for (let q = 0; q < n; q++) {
        const px = x + (rnd() - 0.5) * 0.2, pz = z + (rnd() - 0.5) * 0.2;
        out.push({ pos: [px, base + ext.heightAt(px, pz) - 0.004, pz], yaw: rnd() * 6.283, species: rnd() < 0.5 ? 'blackbrush' : 'sage',
          scale: (0.08 + 0.07 * rnd()) * (1 + 0.6 * far), tint: [0.72, 1.05, 0.66] });
      }
    }
  });
  return out;
}

// ───────────────────────────── the extended water pipeline (shared with the rainforest) ─────────────────────────────
/**
 * The river shader continued: the block's flow texture inside the old footprint, per-vertex flow outside.
 * cfg: dataTex (the block's flow / depth texture), ubuf (a RiverU uniform buffer: the block's own layout),
 *      gradHook (WGSL statements run where `grad` is final, e.g. tap ripples), fade (texture fade width), outline.
 * Returns { ready, draw(ctx, mesh), drawLine(ctx, mesh), setOutline(on), dispose() }.
 */
export function createExtWater(engine, cfg) {
  const dev = engine.device, S = GPUShaderStage;
  const label = cfg.label || 'ext-water';
  const XE = new Float32Array([cfg.fade ?? 0.12, cfg.outline ? 1 : 0, 0, 0]);
  const xbuf = dev.createBuffer({ label: label + '-xe', size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  let disposed = false;
  const writeX = () => { if (!disposed) dev.queue.writeBuffer(xbuf, 0, XE); };
  writeX();
  const lay1 = dev.createBindGroupLayout({ label, entries: [
    { binding: 0, visibility: S.VERTEX | S.FRAGMENT, texture: { sampleType: 'unfilterable-float' } },
    { binding: 1, visibility: S.VERTEX | S.FRAGMENT, buffer: { type: 'uniform' } },
    { binding: 2, visibility: S.VERTEX | S.FRAGMENT, buffer: { type: 'uniform' } }] });
  const bg1 = dev.createBindGroup({ layout: lay1, entries: [{ binding: 0, resource: cfg.dataTex.createView() }, { binding: 1, resource: { buffer: cfg.ubuf } }, { binding: 2, resource: { buffer: xbuf } }] });
  let pWater = null, pLine = null;
  const report = (m) => { E.gpuErrors.push(label + ': ' + m); console.error('[' + label + '] ' + m); };
  const ready = (async () => {
    const code = E.WGSL.frame + E.WGSL.trans + EXT_WATER_WGSL.replace('/*GRAD_HOOK*/', cfg.gradHook || '');
    const mod = dev.createShaderModule({ label, code });
    const info = await mod.getCompilationInfo();
    let bad = false;
    for (const m of info.messages) { const s = `wgsl ${m.type} L${m.lineNum}:${m.linePos} ${m.message}`; if (m.type === 'error') { bad = true; report(s); } else console.warn('[' + label + '] ' + s); }
    if (bad) return false;
    const layout = dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.frame, lay1, engine.layouts.trans] });
    const ms = { count: engine.formats.sampleCount };
    const depth = { format: engine.formats.depth, depthWriteEnabled: false, depthCompare: 'less' };
    dev.pushErrorScope('validation');
    let a = null, b = null;
    try {
      [a, b] = await Promise.all([
        dev.createRenderPipelineAsync({ label: label + '-water', layout, vertex: { module: mod, entryPoint: 'vs_rx', buffers: [E.VERTEX_LAYOUT] },
          fragment: { module: mod, entryPoint: 'fs_rx', targets: [{ format: engine.formats.color }] }, primitive: { cullMode: 'none' }, depthStencil: depth, multisample: ms }),
        dev.createRenderPipelineAsync({ label: label + '-line', layout, vertex: { module: mod, entryPoint: 'vs_line', buffers: [E.VERTEX_LAYOUT] },
          fragment: { module: mod, entryPoint: 'fs_line', targets: [{ format: engine.formats.color,
            blend: { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' } } }] },
          primitive: { cullMode: 'none' }, depthStencil: depth, multisample: ms }),
      ]);
    } catch (e) { report('pipeline ' + (e.message || e)); }
    const err = await dev.popErrorScope();
    if (err) { report('pipeline ' + err.message); return false; }
    if (disposed || !a || !b) return false;
    pWater = a; pLine = b;
    return true;
  })();
  const drawMesh = (p, m) => { const g = engine.upload(m); p.setVertexBuffer(0, g.vb); p.setIndexBuffer(g.ib, 'uint32'); p.drawIndexed(g.count); };
  const use = (ctx, pipe) => { const p = ctx.pass; p.setPipeline(pipe); p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, bg1); p.setBindGroup(2, ctx.bindGroups.trans); };
  return {
    ready,
    draw(ctx, mesh) { if (!disposed && pWater && mesh && mesh.indices.length) { use(ctx, pWater); drawMesh(ctx.pass, mesh); } },
    drawLine(ctx, mesh) { if (!disposed && pLine && XE[1] > 0) { use(ctx, pLine); drawMesh(ctx.pass, mesh); } },
    setOutline(on) { XE[1] = on ? 1 : 0; writeX(); },
    dispose() { if (disposed) return; disposed = true; xbuf.destroy(); },
  };
}

// ───────────────────────────── createRiverExtended ─────────────────────────────
/**
 * opts: seed (5), palette (block palette keys), camera (partial riverExtendedCamera() args or OrbitCamera options:
 *       the grids are culled to its view wedge), flow (1), outline (false), environment (true), vegetation (true),
 *       trees (budget 1800), blockRocks (false: the block's boulders smooth at detail 4 — same placement and
 *       displacement; true: the block's faceted detail-2 stones), autoUpdate (true), wedgeMargin (0.34 rad)
 * Returns { update, onPointer, dispose, ready, stats, camera, viewport, river, ext, setOutline(on), setFlow(k) }.
 */
export function createRiverExtended(engine, scene, opts = {}) {
  const t0 = performance.now();
  const seed = opts.seed ?? 5;
  const D = RIVER_DIMS, base = D.base, level = D.level;
  const camOpt = opts.camera && opts.camera.target ? { ...RIVER_EXT_CAMERA, ...opts.camera } : riverExtendedCamera(opts.camera || {});
  const lim = (camOpt.fov * Math.PI) / 360 + (opts.wedgeMargin ?? 0.34);
  const blockRocks = !!opts.blockRocks;

  const river = createRiver(engine, scene, {
    extended: true, seed, palette: opts.palette, environment: false, autoUpdate: false, flow: opts.flow,
    rockDetail: blockRocks ? 2 : 4, rockFlat: blockRocks,
  });
  if (opts.environment !== false) scene.setEnvironment(RIVER_EXT_ENV);
  const tBlock = performance.now();

  const shape = river.shape, pal = river.pal;
  const ext = makeExtendedRiver(shape, seed);
  const terr = buildTerrain(shape, ext, pal, camOpt, lim, opts);
  const tTerr = performance.now();
  const newStones = placeBoulders(shape, ext, camOpt, lim, seed, opts);
  const allStones = [...river.boulders, ...newStones];
  const water = buildWater(ext, terr, allStones);
  const tWater = performance.now();
  const stoneMesh = buildBoulders(newStones, seed, opts.pxScale ?? 1000);
  const pebbles = buildPebblesExt(ext, camOpt, lim, pal, seed, opts);
  const grass = buildGrassExt(ext, camOpt, lim, pal, seed, [], opts);
  const tProps = performance.now();

  const items = [];
  const add = (m, mat, tr) => { const it = scene.add(m, mat, tr); items.push(it); return it; };
  const at0 = { position: [0, base, 0] };
  add(terr.mesh, { color: '#FFFFFF', roughness: 0.86, castShadow: false }, at0);   // the block terrain's material
  if (stoneMesh) add(stoneMesh, { color: pal.rock, roughness: 0.74, clearcoat: 0.2 });   // the block boulders' material
  if (pebbles) add(pebbles, { color: '#FFFFFF', roughness: 0.62, clearcoat: 0.12 });
  if (grass.mesh) add(grass.mesh, { color: '#FFFFFF', roughness: 0.8, specular: 0.5 });

  const plants = opts.vegetation === false ? [] : plantWoodland(ext, camOpt, lim, seed, opts.trees ?? 1800);
  const { eye } = camFrame(camOpt);
  const veg = plants.length ? createVegetation(engine, scene, { instances: plants, seed: seed + 3, wind: { dir: [0.4, -0.9], strength: 0.6 },
    lod: { eye, near: opts.lodNear ?? 0.16, far: 0.05 }, autoUpdate: opts.autoUpdate }) : null;
  const tVeg = performance.now();
  const prevFit = scene.shadow.fit;
  scene.shadow.fit = opts.shadowFit || { center: [-0.2, 0.5, -0.4], radius: 3.4 };

  // ── GPU ──
  const dev = engine.device;
  const U = new Float32Array(river.uniforms);
  const ubuf = dev.createBuffer({ label: 'river-ext-u', size: U.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  let disposed = false;
  const writeU = () => { if (!disposed) dev.queue.writeBuffer(ubuf, 0, U); };
  writeU();
  const wx = createExtWater(engine, { label: 'river-ext', dataTex: river.dataTex, ubuf, fade: opts.simFade ?? 0.12, outline: !!opts.outline });
  const lineMesh = footprintOutline(D.slab.width / 2, D.slab.radius, (x, z) => base + ext.heightAt(x, z), base + level);
  const ready = (async () => {
    const ok = await wx.ready;
    if (disposed || !ok) return false;
    scene.changed();
    const [rOk, vOk] = await Promise.all([river.ready, veg ? veg.ready : true]);
    return !!(rOk && vOk);
  })();
  const prevT = scene.onTransparent;
  const onTransparent = (ctx) => {
    if (prevT) prevT(ctx);
    if (disposed) return;
    wx.draw(ctx, water);
    wx.drawLine(ctx, lineMesh);
  };
  scene.onTransparent = onTransparent;

  const update = (t, dt) => { if (!disposed) river.update(t, dt); };
  const prevUpdate = scene.update;
  if (opts.autoUpdate !== false) scene.update = (t, dt) => { if (prevUpdate) prevUpdate(t, dt); update(t, dt); };
  // the block has no tap interaction (drag orbits / tilts the camera); nothing to claim
  const onPointer = () => false;
  const setOutline = (on) => { wx.setOutline(on); scene.changed(); };
  const setFlow = (k) => { U[24] = Math.max(0, +k || 0); writeU(); river.setFlow(k); scene.changed(); };

  const dispose = () => {
    if (disposed) return;
    if (scene.onTransparent === onTransparent) scene.onTransparent = prevT || null;
    if (opts.autoUpdate !== false && scene.update) scene.update = prevUpdate || null;
    disposed = true;
    for (const it of items) scene.remove(it);
    scene.shadow.fit = prevFit;
    veg?.dispose();
    river.dispose();
    wx.dispose();
    ubuf.destroy();
    scene.changed();
  };

  const vc = (m) => (m ? m.positions.length / 3 : 0);
  const blockVerts = river.items.reduce((s, it) => s + vc(it.mesh), 0);
  const tEnd = performance.now();
  const stats = {
    buildMs: Math.round(tEnd - t0),
    phases: { block: Math.round(tBlock - t0), terrain: Math.round(tTerr - tBlock), water: Math.round(tWater - tTerr), props: Math.round(tProps - tWater), vegetation: Math.round(tVeg - tProps) },
    get vertices() { return vc(terr.mesh) + vc(water) + vc(stoneMesh) + vc(pebbles) + vc(grass.mesh) + blockVerts + (veg ? veg.stats.drawnVertices : 0); },
    terrain: vc(terr.mesh), terrainGrid: terr.grid, water: vc(water), stones: newStones.length, pebbleVertices: vc(pebbles), tufts: grass.tufts,
    block: blockVerts, plants: veg ? veg.stats.perSpecies : {}, get vegetationVertices() { return veg ? veg.stats.drawnVertices : 0; },
  };
  return { update, onPointer, dispose, ready, stats, camera: { ...camOpt }, viewport: RIVER_EXT_VIEWPORT, river, ext, items, setOutline, setFlow };
}

export const _riverExtInternal = { makeExtendedRiver, axisCoords, buildTerrain, buildWater, placeBoulders, camFrame, wedge, scatter, PolyField, crSegs };
