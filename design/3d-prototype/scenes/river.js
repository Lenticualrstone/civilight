// Civilight 3D prototype — biome preset "강" (river).
// A shallow rounded-square block (same footprint as the coast, no plinth) with a meandering river carved through grassy banks:
// pebble bed and gravel beaches, a few boulders that break the surface, a small arched wooden footbridge,
// and clear flowing water drawn through the engine's transparent hook (screen-space refraction, depth absorption,
// Fresnel sky reflection, two-phase flow-mapped ripples and foam that run along the river, foam around the boulders,
// caustics on the bed, glass-clear cut sides with a crisp waterline).
//
//   import { createRiver } from './scenes/river.js';
//   const river = createRiver(engine, scene, { palette: { water: '#2D8CB8', grass: '#7E9A5A' }, flow: 1 });
//   river.setFlow(1.4);   // flow speed multiplier (0 = still)
//   river.dispose();
//
// The water is time-driven in the shader (F.camPos.w): it animates whenever its viewport renders, so make the
// viewport live (engine.focus(vp) or live: true) for continuous motion. update(t, dt) exists for API symmetry only.

import * as E from '../engine.js';
import { COAST_DIMS } from './coast.js';

const V = E.vec3;

// ───────────────────────────── layout (world units) ─────────────────────────────
export const RIVER_DIMS = {
  slab: { ...COAST_DIMS.slab },   // same square footprint as the coast so cards match (2.3 × 2.3, corner 0.24)
  base: COAST_DIMS.base,          // block bottom (tiny lift against z-fighting)
  level: 0.40,                    // still-water level above the block bottom
  depth: 0.14,                    // channel depth below the water at the centre line
  bank: 0.08,                     // bank top above the water (grass at ~0.48–0.51; block height ≈ 0.22 × width)
  nx: 144, nz: 144,               // terrain grid
  tex: 192,                       // flow / bed data texture (square)
};

export const RIVER_PALETTE = {
  water: '#2D8CB8',     // colour light keeps after ~1 unit of water: clear, cold blue
  shallow: '#43A3B6',   // faint in-scatter tint (kept low so the water never turns milky)
  foam: '#F2F4F1',
  grass: '#7E9A5A', grassDry: '#A3A86A', soil: '#8A7456', wet: '#6A5A46',
  bed: '#A89A80', deepBed: '#73808A', pebble: '#9C978E',
  rock: '#6F6B65', wood: '#8A6E52', post: '#5B4836', stone: '#8C8780',
  cut: '#7C6750',       // clean cut on the land sides (no strata)
};

export const RIVER_ENV = { skyTop: '#06182C', skyHorizon: '#2C4762', ground: '#08131F', fog: 0.03, fogColor: '#13283F' };

// river centre line (x, z); both ends leave through the straight back / front edges, not the rounded corners
export const RIVER_PATH = [[-0.5, -1.6], [-0.48, -1.0], [-0.08, -0.6], [0.36, -0.12], [0.3, 0.42], [-0.18, 0.86], [-0.32, 1.6]];
// boulders: arc fraction along the river, lateral offset (× half width, + = left of flow), radius
const BOULDERS = [[0.2, -0.6, 0.07], [0.25, 0.66, 0.055], [0.66, 0.62, 0.065], [0.72, -0.66, 0.05]];
const BRIDGE_AT = 0.47;   // arc fraction of the bridge crossing

// ───────────────────────────── helpers ─────────────────────────────
const cl = (x) => Math.max(0, Math.min(1, x));
const sm = (a, b, x) => { const t = cl((x - a) / (b - a)); return t * t * (3 - 2 * t); };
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
/** Mesh-local frame: X = cross(up, along), Y = up', Z = along (right-handed, det > 0, winding kept). */
function frameMat(along, pos, sx = 1, sy = 1, sz = 1) {
  const Z = V.norm(along), X = V.norm(V.cross([0, 1, 0], Z)), Y = V.cross(Z, X);
  return new Float32Array([X[0] * sx, X[1] * sx, X[2] * sx, 0, Y[0] * sy, Y[1] * sy, Y[2] * sy, 0, Z[0] * sz, Z[1] * sz, Z[2] * sz, 0, pos[0], pos[1], pos[2], 1]);
}

// ───────────────────────────── river shape ─────────────────────────────
function makeShape(seed) {
  const n = E.makeNoise(seed);
  const { level, depth, bank } = RIVER_DIMS;
  // dense polyline with arc length
  const pts = E.catmullRom(RIVER_PATH.map(([x, z]) => [x, 0, z]), 320).map((p) => [p[0], p[2]]);
  const acc = [0];
  for (let i = 1; i < pts.length; i++) acc.push(acc[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const total = acc[acc.length - 1];
  const halfW = (s) => 0.19 * (1 + 0.13 * Math.sin(s * 4.3 + 1.1) + 0.06 * Math.sin(s * 9.7));
  /** nearest point on the centre line: distance, signed side (+ left of flow), arc length, unit tangent, half width */
  const field = (x, z) => {
    let best = 1e9, bs = 0, bt = [0, 1], side = 1;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1], ex = b[0] - a[0], ez = b[1] - a[1], L2 = ex * ex + ez * ez;
      const k = cl(((x - a[0]) * ex + (z - a[1]) * ez) / L2);
      const px = a[0] + ex * k - x, pz = a[1] + ez * k - z, d2 = px * px + pz * pz;
      if (d2 < best) {
        best = d2; const L = Math.sqrt(L2); bs = acc[i] + k * L; bt = [ex / L, ez / L];
        side = (ex * (z - a[1]) - ez * (x - a[0])) >= 0 ? 1 : -1;
      }
    }
    return { d: Math.sqrt(best), side, s: bs, t: bt, hw: halfW(bs) };
  };
  /** point and tangent at arc fraction f */
  const at = (f) => {
    const s = f * total;
    let i = 1; while (i < acc.length - 1 && acc[i] < s) i++;
    const a = pts[i - 1], b = pts[i], k = (s - acc[i - 1]) / Math.max(1e-9, acc[i] - acc[i - 1]);
    const t = [b[0] - a[0], b[1] - a[1]], L = Math.hypot(t[0], t[1]);
    return { p: [a[0] + t[0] * k, a[1] + t[1] * k], t: [t[0] / L, t[1] / L], s, hw: halfW(s) };
  };
  // height above the block bottom, from a field sample
  const heightF = (x, z, f) => {
    const u = f.d / f.hw;
    const bedN = 0.012 * n.fbm2(x * 6.5, z * 6.5, { octaves: 3 });
    const chan = level - 0.028 - depth * Math.pow(cl(1 - u * u), 0.8) + bedN;
    const top = level + bank + 0.022 * n.fbm2(x * 1.6 + 9, z * 1.6, { octaves: 3 }) + 0.006 * n.fbm2(x * 7, z * 7, { octaves: 2 });
    return chan + (top - chan) * sm(0.9, 1.6, u);
  };
  return { noise: n, field, at, heightF, height: (x, z) => heightF(x, z, field(x, z)), total, halfW };
}

// ───────────────────────────── terrain colour ─────────────────────────────
/**
 * The terrain's vertex colour rule, (x, z, y above the block bottom, unit normal) -> linear rgb.
 * Shared by the block and the extended world (scenes/river-extended.js) so both colour the same ground the same way.
 */
export function riverTerrainColor(shape, pal) {
  const { level } = RIVER_DIMS;
  const col = (k) => E.color(pal[k]);
  const grass = col('grass'), dry = col('grassDry'), soil = col('soil'), wetC = col('wet'), bedC = col('bed'), deepC = col('deepBed'), peb = col('pebble');
  const n = shape.noise;
  return (x, z, y, nrm) => {
    const below = level - y, nn = n.value2(x * 19, z * 19), patch = n.fbm2(x * 2.4 + 3, z * 2.4 - 5, { octaves: 3 });
    let c;
    if (below > 0.008) {
      // gravel bed: speckled, a little darker and cooler with depth
      c = mix3(bedC, deepC, cl((below - 0.02) / 0.13));
      c = mix3(c, peb, 0.35 * cl(0.5 + n.value2(x * 46, z * 46)));
    } else if (y < level + 0.022) c = mix3(wetC, soil, cl((y - level + 0.004) / 0.026));
    else {
      const g = mix3(grass, dry, cl(0.45 + 0.7 * patch));
      c = mix3(soil, g, cl((y - level - 0.026) / 0.03) * cl((nrm[1] - 0.8) / 0.1));
    }
    const v = 1 + 0.06 * nn;
    return [c[0] * v, c[1] * v, c[2] * v];
  };
}

// ───────────────────────────── terrain + sides + water mesh ─────────────────────────────
function buildGeometry(shape, pal) {
  const { slab, nx, nz, level, base } = RIVER_DIMS;
  const hw = slab.width / 2, hd = slab.depth / 2, r = slab.radius;
  const dx = slab.width / nx, dz = slab.depth / nz;
  const col = (k) => E.color(pal[k]);

  const gx = [], gz = [], gy = [], gu = [];
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
    const [x, z] = rrProject(-hw + i * dx, -hd + j * dz, hw, hd, r);
    const f = shape.field(x, z);
    gx.push(x); gz.push(z); gy.push(shape.heightF(x, z, f)); gu.push(f.d / f.hw);
  }
  const W = nx + 1;
  const ring = [];
  for (let i = 0; i <= nx; i++) ring.push(i);
  for (let j = 1; j <= nz; j++) ring.push(j * W + nx);
  for (let i = nx - 1; i >= 0; i--) ring.push(nz * W + i);
  for (let j = nz - 1; j >= 1; j--) ring.push(j * W);
  const quadIdx = [];
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const q = j * W + i; quadIdx.push(q, q + 1, q + W + 1, q, q + W + 1, q + W);
  }

  // terrain surface: grid normals from neighbours (heights already sampled)
  const TP = [], TN = [], TU = [], TC = [];
  const n = shape.noise;
  const colorAt = riverTerrainColor(shape, pal);
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
    const k = j * W + i, x = gx[k], z = gz[k], y = gy[k];
    const kl = j * W + Math.max(0, i - 1), kr = j * W + Math.min(nx, i + 1), kd = Math.max(0, j - 1) * W + i, ku = Math.min(nz, j + 1) * W + i;
    const sx = (gy[kr] - gy[kl]) / Math.max(1e-6, gx[kr] - gx[kl]), sz = (gy[ku] - gy[kd]) / Math.max(1e-6, gz[ku] - gz[kd]);
    const nrm = V.norm([-sx, 1, -sz]);
    TP.push(x, y, z); TN.push(...nrm); TU.push((x + hw) / slab.width, (z + hd) / slab.depth);
    TC.push(...colorAt(x, z, y, nrm));
  }
  const TI = quadIdx.slice();
  orient(TP, TI, () => [0, 1, 0]);
  const terrain = rawMesh(TP, TN, TU, TC, TI);

  // land sides: one plain earth colour (no strata), blending into the top surface colour at the rim
  const cutC = col('cut');
  const SP = [], SN = [], SU = [], SC = [], SI = [];
  const R = ring.length, ROWS = 8;
  for (let k = 0; k < R; k++) {
    const q = ring[k], x = gx[q], z = gz[q], nr = rrNormal(x, z, hw, hd, r), top = gy[q];
    const surf = [TC[q * 3], TC[q * 3 + 1], TC[q * 3 + 2]];
    for (let j = 0; j <= ROWS; j++) {
      const y = top * (1 - j / ROWS);
      const g = (0.9 + 0.1 * y / Math.max(top, 1e-3)) * (1 + 0.035 * n.value2(x * 40 + z * 31, y * 55));
      SP.push(x, y, z); SN.push(...nr); SU.push(k / R, y / top);
      SC.push(...mix3(surf, [cutC[0] * g, cutC[1] * g, cutC[2] * g], cl((top - y) / 0.022)));
    }
  }
  const RS = ROWS + 1;
  for (let k = 0; k < R; k++) {
    const a = k * RS, b = ((k + 1) % R) * RS;
    for (let j = 0; j < ROWS; j++) SI.push(a + j, a + j + 1, b + j + 1, a + j, b + j + 1, b + j);
  }
  orient(SP, SI, (a, b, c) => [SN[a * 3] + SN[b * 3] + SN[c * 3], 0, SN[a * 3 + 2] + SN[b * 3 + 2] + SN[c * 3 + 2]]);
  const capStart = SP.length / 3, capI = [];
  const capC = cutC.map((v) => v * 0.6);
  SP.push(0, 0, 0); SN.push(0, -1, 0); SU.push(0.5, 0.5); SC.push(...capC);
  for (let k = 0; k < R; k++) { const q = ring[k]; SP.push(gx[q], 0, gz[q]); SN.push(0, -1, 0); SU.push(0, 0); SC.push(...capC); }
  for (let k = 0; k < R; k++) capI.push(capStart, capStart + 1 + k, capStart + 1 + ((k + 1) % R));
  orient(SP, capI, () => [0, -1, 0]);
  SI.push(...capI);
  const skirt = rawMesh(SP, SN, SU, SC, SI);

  // water: flat top only over the channel band (colour.x = 1) + glass side walls where the river meets the rim (colour.y = 1)
  const wl = base + level;
  const WP = [], WN = [], WU = [], WC = [], WI = [];
  for (let k = 0; k < gx.length; k++) { WP.push(gx[k], wl, gz[k]); WN.push(0, 1, 0); WU.push(0, 0); WC.push(1, 0, 0); }
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const q = j * W + i, qs = [q, q + 1, q + W + 1, q + W];
    if (Math.min(...qs.map((v) => gy[v])) >= level + 0.004) continue;   // cell fully above the water: skip
    WI.push(q, q + 1, q + W + 1, q, q + W + 1, q + W);
  }
  orient(WP, WI, () => [0, 1, 0]);
  const wallStart = WP.length / 3, wallI = [];
  for (let k = 0; k < R; k++) {
    const q = ring[k], x = gx[q], z = gz[q], nr = rrNormal(x, z, hw, hd, r);
    WP.push(x, wl, z, x, base + Math.min(gy[q], level), z); WN.push(...nr, ...nr); WU.push(0, 0, 0, 0); WC.push(1, 1, 0, 0, 1, 0);
  }
  for (let k = 0; k < R; k++) {
    const a = wallStart + k * 2, b = wallStart + ((k + 1) % R) * 2;
    if (gy[ring[k]] >= level && gy[ring[(k + 1) % R]] >= level) continue;   // no water at this stretch of rim
    wallI.push(a, a + 1, b + 1, a, b + 1, b);
  }
  orient(WP, wallI, (a, b, c) => [WN[a * 3] + WN[b * 3] + WN[c * 3], 0, WN[a * 3 + 2] + WN[b * 3 + 2] + WN[c * 3 + 2]]);
  WI.push(...wallI);
  const water = rawMesh(WP, WN, WU, WC, WI);
  return { terrain, skirt, water, gx, gz, gy, gu, hw, hd, r, dx, dz };
}

// ───────────────────────────── boulders, pebbles, grass, bridge ─────────────────────────────
function placeBoulders(shape) {
  const { level } = RIVER_DIMS;
  return BOULDERS.map(([f, off, rad], i) => {
    const a = shape.at(f), left = [-a.t[1], a.t[0]];
    const x = a.p[0] + left[0] * off * a.hw, z = a.p[1] + left[1] * off * a.hw;
    // half buried in the bed, top ~0.035 above the water
    const lift = 0.5, bed = shape.height(x, z);
    const sy = Math.max(0.7, Math.min(2.0, (level + 0.035 - bed) / (rad * (1 + lift))));
    return { x, z, rad, sy, lift, y: bed + rad * sy * lift, dir: a.t, i, pierces: bed + rad * sy * (1 + lift) > level + 0.005 };
  });
}

function buildPebbles(shape, gy, pal, seed) {
  const { level, slab } = RIVER_DIMS;
  const hw = slab.width / 2, hd = slab.depth / 2, r = slab.radius;
  const rng = E.makeNoise(seed + 77), rand = () => rng.rand();
  const base = E.color(pal.pebble), rock = E.color(pal.rock), bed = E.color(pal.bed);
  const proto = E.icosphere({ radius: 1, detail: 1 });
  const list = [];
  let tries = 0;
  while (list.length < 190 && tries++ < 6000) {
    const x = (rand() * 2 - 1) * hw, z = (rand() * 2 - 1) * hd;
    if (rrSdf(x, z, hw, hd, r) > -0.03) continue;
    const f = shape.field(x, z), u = f.d / f.hw;
    if (u > 1.45) continue;
    const y = shape.heightF(x, z, f);
    // denser in the shallows and on the gravel beaches, sparse in the deep middle
    const w = u < 0.45 ? 0.35 : u < 1.05 ? 0.8 : 1.0;
    if (rand() > w) continue;
    const s = 0.012 + 0.022 * Math.pow(rand(), 1.6) * (u > 1.1 ? 0.8 : 1);
    const t = rand();
    const c = mix3(mix3(base, rock, t * 0.7), bed, rand() * 0.35).map((v) => v * (0.85 + 0.3 * rand()));
    const m = E.transformMesh(proto, E.mat4.trs([x, y + s * 0.15, z], [rand() * 0.4, rand() * 6.28, rand() * 0.4], [s * (1 + rand() * 0.5), s * (0.45 + rand() * 0.25), s * (0.8 + rand() * 0.4)]));
    for (let k = 0; k < m.colors.length; k += 3) { m.colors[k] = c[0]; m.colors[k + 1] = c[1]; m.colors[k + 2] = c[2]; }
    list.push(m);
  }
  return E.mergeMeshes(list);
}

function buildGrass(shape, pal, seed, avoid) {
  const { level, slab } = RIVER_DIMS;
  const hw = slab.width / 2, hd = slab.depth / 2, r = slab.radius;
  const rng = E.makeNoise(seed + 151), rand = () => rng.rand();
  const g0 = E.color(pal.grass), g1 = E.color(pal.grassDry);
  const P = [], N = [], U = [], C = [], I = [];
  let tufts = 0, tries = 0;
  while (tufts < 420 && tries++ < 9000) {
    const x = (rand() * 2 - 1) * hw, z = (rand() * 2 - 1) * hd;
    if (rrSdf(x, z, hw, hd, r) > -0.04) continue;
    const f = shape.field(x, z);
    if (f.d / f.hw < 1.55) continue;
    if (avoid.some(([ax, az, ar]) => Math.hypot(x - ax, z - az) < ar)) continue;
    const y = shape.heightF(x, z, f);
    if (y < level + 0.05) continue;
    tufts++;
    const blades = 4 + Math.floor(rand() * 3), tint = rand();
    for (let b = 0; b < blades; b++) {
      const ang = rand() * Math.PI * 2, lean = 0.25 + rand() * 0.45, h = 0.028 + rand() * 0.03, w = 0.0045 + rand() * 0.002;
      const ox = x + Math.cos(ang) * 0.008 * rand(), oz = z + Math.sin(ang) * 0.008 * rand();
      const dirx = Math.cos(ang), dirz = Math.sin(ang), px = -dirz, pz = dirx;   // lean direction and blade width axis
      const tip = [ox + dirx * h * lean, y + h, oz + dirz * h * lean];
      const a = [ox + px * w, y - 0.002, oz + pz * w], c2 = [ox - px * w, y - 0.002, oz - pz * w];
      const nrm = V.norm([dirx * 0.35, 1, dirz * 0.35]);
      const base = mix3(g0, g1, tint * 0.6).map((v) => v * 0.55), top = mix3(g0, g1, 0.3 + tint * 0.7).map((v) => v * 1.15);
      const s = P.length / 3;
      for (const [p, cc] of [[a, base], [c2, base], [tip, top]]) { P.push(...p); N.push(...nrm); U.push(0, 0); C.push(...cc); }
      I.push(s, s + 1, s + 2, s, s + 2, s + 1);   // both windings: the side facing the camera survives back-face culling
    }
  }
  return rawMesh(P, N, U, C, I);
}

function buildBridge(shape) {
  const { level } = RIVER_DIMS;
  const a = shape.at(BRIDGE_AT);
  const flow = [a.t[0], 0, a.t[1]], across = [-a.t[1], 0, a.t[0]];
  const L = a.hw * 2 * 1.85, half = L / 2;
  const c0 = [a.p[0], 0, a.p[1]];
  const P = (s, y, w = 0) => [c0[0] + across[0] * s + flow[0] * w, y, c0[2] + across[2] * s + flow[2] * w];
  const pa = P(-half, 0), pb = P(half, 0), yA = shape.height(pa[0], pa[2]), yB = shape.height(pb[0], pb[2]);
  const yEnd = Math.max(yA, yB, level + 0.06) + 0.012, arch = 0.06;
  const deckY = (s) => yEnd + arch * (1 - (s / half) * (s / half));
  const slope = (s) => -2 * arch * s / (half * half);

  const plankM = E.roundedBox({ width: 0.17, height: 0.012, depth: 0.036, radius: 0.004, segments: 2, inner: 1 });
  const planks = [];
  const nP = Math.round(L / 0.04);
  for (let k = 0; k < nP; k++) {
    const s = -half + (k + 0.5) * (L / nP), sl = slope(s);
    const along = V.norm([across[0], sl, across[2]]);
    const jitter = ((k * 37) % 7 - 3) * 0.0015;
    planks.push(E.transformMesh(plankM, frameMat(along, P(s, deckY(s) + 0.006, jitter))));
  }
  // stringers (under the deck) and hand rails follow the arch
  const beamPts = (w, dy, ext = 0) => { const out = []; for (let k = 0; k <= 16; k++) { const s = -half - ext + (L + 2 * ext) * k / 16; out.push(P(s, deckY(Math.max(-half, Math.min(half, s))) + dy, w)); } return out; };
  const beams = [E.tube(beamPts(-0.06, -0.012, 0.01), 0.011, { radialSegments: 8, segments: 40 }), E.tube(beamPts(0.06, -0.012, 0.01), 0.011, { radialSegments: 8, segments: 40 })];
  const railH = 0.085;
  const rails = [E.tube(beamPts(-0.078, railH), 0.0065, { radialSegments: 8, segments: 40 }), E.tube(beamPts(0.078, railH), 0.0065, { radialSegments: 8, segments: 40 })];
  const postM = E.lathe([[0, 0], [0.008, 0], [0.008, 0], [0.008, 1], [0.008, 1], [0, 1]], { segments: 10 });
  const posts = [];
  for (let k = 0; k <= 4; k++) {
    const s = -half + 0.02 + (L - 0.04) * k / 4;
    for (const w of [-0.078, 0.078]) {
      const p = P(s, deckY(s) - 0.004, w);
      posts.push(E.transformMesh(postM, E.mat4.trs(p, [0, 0, 0], [1, railH + 0.006, 1])));
    }
  }
  // stone footings on each bank
  const stoneM = E.roundedBox({ width: 0.2, height: 0.05, depth: 0.07, radius: 0.016, segments: 3, inner: 1 });
  const stones = [];
  for (const sgn of [-1, 1]) {
    const s = sgn * (half + 0.015), p = P(s, 0);
    const y = Math.min(shape.height(p[0], p[2]), yEnd - 0.02);
    stones.push(E.transformMesh(stoneM, frameMat(across, [p[0], y + 0.004, p[2]])));
  }
  const ends = [P(-half, 0), P(half, 0)].map((p) => [p[0], p[2], 0.13]);
  return { wood: E.mergeMeshes(planks), frame: E.mergeMeshes([...beams, ...rails, ...posts]), stones: E.mergeMeshes(stones), ends, center: c0 };
}

// ───────────────────────────── flow / bed data texture ─────────────────────────────
/** rgba per texel: flow x, flow z (world units / s at flow 1), signed water depth (level - bed; < 0 dry), foam source 0..1 */
function bakeData(shape, boulders) {
  const { slab, tex, level } = RIVER_DIMS;
  const hw = slab.width / 2, hd = slab.depth / 2, N = tex;
  const cx = slab.width / N, cz = slab.depth / N;
  const out = new Float32Array(N * N * 4);
  const U0 = 0.2;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = -hw + (i + 0.5) * cx, z = -hd + (j + 0.5) * cz;
    const f = shape.field(x, z), u = f.d / f.hw;
    const y = shape.heightF(x, z, f);
    let depth = level - y;
    // speed: fast mid-channel, slow at the banks; a touch faster where the river narrows
    const sp = U0 * (0.22 + 0.78 * cl(1 - u * u)) * (0.19 / f.hw) * cl(depth / 0.02 + 0.2);
    let vx = f.t[0] * sp, vz = f.t[1] * sp, foam = 0;
    for (const b of boulders) {
      if (!b.pierces) continue;
      const R = b.rad * 1.05, rx = x - b.x, rz = z - b.z, rr = Math.hypot(rx, rz);
      if (rr < R * 0.8) depth = Math.min(depth, -0.01);
      // potential flow around a cylinder (local frame: e1 = flow, e2 = left), faded out a few radii away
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
      // foam: a collar around the stone (strongest upstream) and a short wake downstream
      const collar = Math.exp(-Math.pow((rr - R) / 0.022, 2)) * (0.75 + 0.25 * cl(-lx / R));
      const wake = lx > 0 ? Math.exp(-Math.pow(lz / (R * 0.8 + lx * 0.35), 2)) * Math.exp(-lx / 0.28) * 0.75 : 0;
      foam = Math.max(foam, collar, wake);
    }
    const o = (j * N + i) * 4;
    out[o] = vx; out[o + 1] = vz; out[o + 2] = depth; out[o + 3] = foam;
  }
  return out;
}

// ───────────────────────────── water shader ─────────────────────────────
const WATER_WGSL = /* wgsl */`
struct RiverU {
  dims: vec4f,     // half width, half depth, corner radius, data cell size
  grid: vec4f,     // data nx, nz, 1/cell x, 1/cell z
  origin: vec4f,   // centre x, block bottom y, centre z, water level y
  deep: vec4f,     // colour kept after 1 unit of water (linear), absorption scale
  shallow: vec4f,  // in-scatter tint, refraction strength
  foamC: vec4f,    // foam colour, caustic strength
  flow: vec4f,     // flow speed multiplier, ripple strength, foam amount, 0
  pad: vec4f,
};
@group(1) @binding(0) var dataTex: texture_2d<f32>;   // r,g: flow xz, b: signed depth, a: foam source
@group(1) @binding(1) var<uniform> RU: RiverU;

fn dataTexel(i: vec2i) -> vec4f {
  let mx = vec2i(i32(RU.grid.x) - 1, i32(RU.grid.y) - 1);
  return textureLoad(dataTex, clamp(i, vec2i(0, 0), mx), 0);
}
fn dataAt(p: vec2f) -> vec4f {
  let g = (p - RU.origin.xz + RU.dims.xy) * RU.grid.zw - vec2f(0.5);
  let fl = floor(g);
  let f = g - fl;
  let i0 = vec2i(fl);
  let a = dataTexel(i0);
  let b = dataTexel(i0 + vec2i(1, 0));
  let c = dataTexel(i0 + vec2i(0, 1));
  let d = dataTexel(i0 + vec2i(1, 1));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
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
fn rippleH(q: vec2f) -> f32 { return vnoise(q) * 0.65 + vnoise(q * 2.3 + vec2f(4.7, 1.3)) * 0.35; }
fn rippleGrad(q: vec2f) -> vec2f {
  let e = 0.07;
  let gx = rippleH(q + vec2f(e, 0.0)) - rippleH(q - vec2f(e, 0.0));
  let gz = rippleH(q + vec2f(0.0, e)) - rippleH(q - vec2f(0.0, e));
  return vec2f(gx, gz) / (2.0 * e);
}
// one flow layer: broad isotropic chop + fine ripples stretched along the current (world-space slope)
fn flowLayer(p: vec2f, dir: vec2f, k: f32) -> vec2f {
  let side = vec2f(-dir.y, dir.x);
  let g1 = rippleGrad(p * 13.0 + vec2f(k * 3.1, k * 1.7)) * 13.0;
  let q2 = vec2f(dot(p, dir) * 15.0, dot(p, side) * 40.0) + vec2f(k * 5.3, k * 2.9);
  let gq = rippleGrad(q2);
  let g2 = dir * (gq.x * 15.0) + side * (gq.y * 40.0);
  return g1 * 0.0055 + g2 * 0.0021;
}
fn foamTex(p: vec2f) -> f32 {
  let a = vnoise(p * 38.0);
  let b = vnoise(p * 83.0 + vec2f(2.3, 7.1));
  return a * 0.65 + b * 0.35;
}
// moving Voronoi edges (F2 - F1): thin bright network like caustics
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
  let a = cellEdge(p * 7.5, t * 1.1);
  let b = cellEdge(p * 10.0 + vec2f(3.1, 1.7), t * 1.4);
  return exp(-a * 9.0) * 0.6 + exp(-b * 11.0) * 0.4;
}

struct RVOut {
  @builtin(position) pos: vec4f,
  @location(0) wp: vec3f,
  @location(1) nrm: vec3f,
  @location(2) flags: vec2f,
};
@vertex fn vs_river(@location(0) p: vec3f, @location(1) n: vec3f, @location(2) uv: vec2f, @location(3) col: vec3f) -> RVOut {
  var o: RVOut;
  o.wp = p;
  o.nrm = n;
  o.flags = col.xy;
  o.pos = F.viewProj * vec4f(p, 1.0);
  return o;
}

@fragment fn fs_river(v: RVOut) -> @location(0) vec4f {
  let t = F.camPos.w;
  let fc = v.pos.xy;
  let vpMax = F.viewport.xy - vec2f(1.0);
  let uv = fc * F.viewport.zw;
  let aspect = F.viewport.x * F.viewport.w;
  let isWall = v.flags.y > 0.5;
  let s = dataAt(v.wp.xz);
  let vel = s.xy * RU.flow.x;
  let spd = length(vel);
  let dir = select(vec2f(0.0, 1.0), vel / max(spd, 1e-5), spd > 1e-4);
  let gap = s.z;

  // two-phase flow map: ripples and foam are advected along the current and cross-faded before they stretch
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

  var N = normalize(v.nrm);
  var grad = vec2f(0.0);
  if (!isWall) {
    let rs = RU.flow.y * (0.45 + 3.2 * min(spd, 0.4)) * smoothstep(0.0, 0.02, gap);
    grad = (flowLayer(p0, dir, k0) * w0 + flowLayer(p1, dir, k1) * w1) * rs;
    // standing ripples just downstream of the stones
    grad += vec2f(vnoise(v.wp.xz * 60.0 + vec2f(t * 1.3, 0.0)) - 0.5, vnoise(v.wp.xz * 60.0 + vec2f(3.7, -t * 1.1)) - 0.5) * 0.12 * s.w;
    N = normalize(vec3f(-grad.x, 1.0, -grad.y));
  }
  let Vd = normalize(F.camPos.xyz - v.wp);
  let nv = clamp(dot(N, Vd), 1e-3, 1.0);

  // thickness behind the surface (scene depth includes terrain, stones, pebbles, bridge)
  let surfD = linDepth(v.pos.z);
  let d0 = opaqueDepthAt(fc);
  let thick0 = max(linDepth(d0) - surfD, 0.0);

  // screen-space refraction; fall back when the refracted sample lies in front of the water
  let Nv = (F.view * vec4f(N, 0.0)).xyz;
  let kref = RU.shallow.w * 0.05 * sat(thick0 * 4.0);
  var ruv = uv + vec2f(-Nv.x / aspect, Nv.y) * kref;
  var dr = opaqueDepthAt(clamp(ruv * F.viewport.xy, vec2f(0.0), vpMax));
  if (linDepth(dr) < surfD) { ruv = uv; dr = d0; }
  var hp = F.invViewProj * vec4f(vec2f(ruv.x * 2.0 - 1.0, 1.0 - ruv.y * 2.0), dr, 1.0);
  var fp = hp.xyz / hp.w;
  let rimOut = any(abs(fp.xz - RU.origin.xz) > RU.dims.xy + vec2f(0.01)) || fp.y < RU.origin.y - 0.005;
  if (rimOut) {
    ruv = uv; dr = d0;
    hp = F.invViewProj * vec4f(vec2f(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0), d0, 1.0);
    fp = hp.xyz / hp.w;
  }
  var bg = sampleOpaque(ruv);

  // caustics on the bed, bent by the surface slope and drifting with the current, only where the key light reaches
  let wlev = RU.origin.w;
  let dv = wlev - fp.y;
  let lp = fp.xz - RU.origin.xz;
  let inFoot = all(abs(lp) < RU.dims.xy) && fp.y > RU.origin.y - 0.01;
  if (inFoot && dv > 0.0) {
    let L0 = normalize(F.sunDir.xyz);
    let cp = fp.xz + L0.xz * dv * 0.6 + grad * dv * 3.0 - vel * (ph0 * period) * 0.5;
    let cq = fp.xz + L0.xz * dv * 0.6 + grad * dv * 3.0 - vel * (ph1 * period) * 0.5 + vec2f(0.31, 0.17);
    let ca = (caustic(cp, t) * w0 + caustic(cq, t) * w1) * exp(-dv * 4.0) * smoothstep(0.0, 0.025, dv);
    let lit = shadowAt(fp, vec3f(0.0, 1.0, 0.0), fc);
    bg *= 1.0 + ca * RU.foamC.w * lit * sat(L0.y);
  }

  // Beer-Lambert absorption along the path, plus soft in-scatter in the water tint
  let pathL = min(distance(v.wp, fp), 2.5);
  let sigma = -log(max(RU.deep.rgb, vec3f(0.002))) * RU.deep.w;
  let T = exp(-sigma * pathL);
  let L = normalize(F.sunDir.xyz);
  let sh = shadowAt(v.wp, N, fc);
  let scat = RU.shallow.rgb * RU.deep.rgb * (irradiance(vec3f(0.0, 1.0, 0.0)) * 0.12 + F.sunColor.rgb * 0.02 * mix(0.4, 1.0, sh));
  let body = bg * T + scat * (vec3f(1.0) - T);

  // Fresnel sky reflection + key-light glint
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

  if (!isWall) {
    // foam: collars and wakes at the stones, a thin lapping line at the banks; both advected with the current
    let ft = foamTex(p0) * w0 + foamTex(p1 + vec2f(0.21, 0.43)) * w1;
    let lap = 0.5 + 0.5 * sin(t * 1.6 + v.wp.x * 9.0 - v.wp.z * 7.0);
    let shore = (1.0 - smoothstep(0.0, 0.006 + 0.006 * lap, gap)) * 0.6;
    let rockF = s.w * RU.flow.z;
    let foam = sat(max(shore * (0.4 + 0.6 * ft), smoothstep(0.35, 0.8, rockF * (0.55 + 0.75 * ft))));
    let foamCol = RU.foamC.rgb * (irradiance(N) * 0.9 + F.sunColor.rgb * nl * sh * 0.3);
    c = mix(c, foamCol, foam * 0.85);
    // soften the contact line with the bank
    c = mix(sampleOpaque(uv), c, smoothstep(0.0, 0.005, gap));
  }
  return vec4f(fogMix(c, v.wp), 1.0);
}
`;

// ───────────────────────────── palette ─────────────────────────────
const toHex = (rgb) => '#' + rgb.map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')).join('');
const mixHex = (a, b, t) => { const x = E.hexToSrgb(a), y = E.hexToSrgb(b); return toHex(x.map((v, i) => v + (y[i] - v) * t)); };
const shadeHex = (a, k) => toHex(E.hexToSrgb(a).map((v) => v * k));
/** Fill unspecified keys from `grass` and `water`, so a two-key palette retints the diorama. */
export function derivePalette(p = {}) {
  const out = { ...RIVER_PALETTE, ...p };
  if (p.grass && !p.grassDry) out.grassDry = mixHex(p.grass, '#C8C07A', 0.4);
  if (p.water) {
    if (!p.shallow) out.shallow = mixHex(p.water, '#FFFFFF', 0.12);
    if (!p.deepBed) out.deepBed = mixHex(shadeHex(p.water, 0.65), out.bed, 0.55);
  }
  return out;
}

// ───────────────────────────── createRiver ─────────────────────────────
/**
 * Build the river diorama into `scene`.
 * opts: palette (partial RIVER_PALETTE), seed (5), floor (true), environment (true), bridge (true), grass (true),
 *       flow (speed multiplier, 1), ripples (1), foam (1), absorption (0.9), refraction (1), caustics (1.1), autoUpdate (true)
 *       extended (false): the same world without the block-only parts, for scenes/river-extended.js — no floor, no cut
 *         sides / bottom cap; the terrain surface and the water (top and glass walls) are left to the caller, which
 *         draws them from the same functions and the same flow texture (dataTex). Individual switches: floor, skirt,
 *         terrain, water (each true unless extended).
 *       rockDetail (2), rockFlat (true): icosphere detail / faceting of the boulders (same displacement and placement).
 * Returns { update(t, dt), setFlow(k), dispose(), items, ready, dims, shape, pal, geo, boulders, bridge, dataTex, uniforms }.
 */
export function createRiver(engine, scene, opts = {}) {
  const pal = derivePalette(opts.palette || {});
  const D = RIVER_DIMS, base = D.base, level = D.level;
  const seed = opts.seed ?? 5;
  const shape = makeShape(seed);
  const geo = buildGeometry(shape, pal);
  const ext = !!opts.extended;
  const want = (k) => (opts[k] !== undefined ? opts[k] !== false : !ext);
  const items = [];
  const add = (m, mat, tr) => { const it = scene.add(m, mat, tr); items.push(it); return it; };
  const at0 = { position: [0, base, 0] };

  if (opts.environment !== false) scene.setEnvironment(RIVER_ENV);
  if (want('floor')) add(E.plane({ width: 240, depth: 240 }), { color: '#0C1A2A', roughness: 0.92, castShadow: false });
  if (want('terrain')) add(geo.terrain, { color: '#FFFFFF', roughness: 0.86 }, at0);
  if (want('skirt')) add(geo.skirt, { color: '#FFFFFF', roughness: 0.9 }, at0);

  // boulders that break the surface
  const boulders = placeBoulders(shape);
  const rockRng = E.makeNoise(seed + 31);
  for (const b of boulders) {
    const m = E.icosphere({ radius: b.rad, detail: opts.rockDetail ?? 2, flat: opts.rockFlat ?? true, displace: (v) => 0.2 * rockRng.simplex3(v[0] * 2.1 + b.i * 3, v[1] * 2.1, v[2] * 2.1) });
    add(m, { color: pal.rock, roughness: 0.74, clearcoat: 0.2 }, { position: [b.x, base + b.y, b.z], scale: [1.2, b.sy, 1], rotation: [0.05 * b.i, b.i * 1.3, 0.04] });
  }
  add(buildPebbles(shape, geo.gy, pal, seed), { color: '#FFFFFF', roughness: 0.62, clearcoat: 0.12 }, at0);

  let bridge = null;
  if (opts.bridge !== false) {
    bridge = buildBridge(shape);
    add(bridge.wood, { color: pal.wood, roughness: 0.66, clearcoat: 0.15 }, at0);
    add(bridge.frame, { color: pal.post, roughness: 0.7 }, at0);
    add(bridge.stones, { color: pal.stone, roughness: 0.82 }, at0);
  }
  if (opts.grass !== false) add(buildGrass(shape, pal, seed, bridge ? bridge.ends : []), { color: '#FFFFFF', roughness: 0.8, specular: 0.5 }, at0);

  // ── GPU resources ──
  const dev = engine.device;
  const TN = D.tex;
  const data = bakeData(shape, boulders);
  const dataTex = dev.createTexture({ label: 'river-data', size: [TN, TN], format: 'rgba32float', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
  dev.queue.writeTexture({ texture: dataTex }, data, { bytesPerRow: TN * 16, rowsPerImage: TN }, [TN, TN, 1]);
  const ubuf = dev.createBuffer({ label: 'river-water', size: 128, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const deep = E.color(pal.water), shal = E.color(pal.shallow), foamC = E.color(pal.foam);
  const cell = D.slab.width / TN;
  const uni = new Float32Array([
    geo.hw, geo.hd, geo.r, cell,
    TN, TN, 1 / cell, 1 / (D.slab.depth / TN),
    0, base, 0, base + level,
    deep[0], deep[1], deep[2], opts.absorption ?? 0.9,
    shal[0], shal[1], shal[2], opts.refraction ?? 1.0,
    foamC[0], foamC[1], foamC[2], opts.caustics ?? 1.1,
    opts.flow ?? 1, opts.ripples ?? 1, opts.foam ?? 1, 0,
    0, 0, 0, 0,
  ]);
  dev.queue.writeBuffer(ubuf, 0, uni);
  const S = GPUShaderStage;
  const layout1 = dev.createBindGroupLayout({ label: 'river-water', entries: [
    { binding: 0, visibility: S.VERTEX | S.FRAGMENT, texture: { sampleType: 'unfilterable-float' } },
    { binding: 1, visibility: S.VERTEX | S.FRAGMENT, buffer: { type: 'uniform' } }] });
  const bg1 = dev.createBindGroup({ layout: layout1, entries: [{ binding: 0, resource: dataTex.createView() }, { binding: 1, resource: { buffer: ubuf } }] });

  let pipe = null, disposed = false;
  const report = (m) => { E.gpuErrors.push('river: ' + m); console.error('[river] ' + m); };
  const ready = (async () => {
    if (!want('water')) return true;   // extended mode: the caller draws the water from dataTex
    const code = E.WGSL.frame + E.WGSL.trans + WATER_WGSL;
    const mod = dev.createShaderModule({ label: 'river-water', code });
    const info = await mod.getCompilationInfo();
    let bad = false;
    for (const m of info.messages) { const s = `wgsl ${m.type} L${m.lineNum}:${m.linePos} ${m.message}`; if (m.type === 'error') { bad = true; report(s); } else console.warn('[river] ' + s); }
    if (bad) return false;
    dev.pushErrorScope('validation');
    let p = null;
    try {
      p = await dev.createRenderPipelineAsync({
        label: 'river-water',
        layout: dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.frame, layout1, engine.layouts.trans] }),
        vertex: { module: mod, entryPoint: 'vs_river', buffers: [E.VERTEX_LAYOUT] },
        fragment: { module: mod, entryPoint: 'fs_river', targets: [{ format: engine.formats.color }] },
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
    if (!pipe) return;
    const p = ctx.pass, g = engine.upload(geo.water);
    p.setPipeline(pipe);
    p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, bg1); p.setBindGroup(2, ctx.bindGroups.trans);
    p.setVertexBuffer(0, g.vb); p.setIndexBuffer(g.ib, 'uint32'); p.drawIndexed(g.count);
  };
  if (want('water')) scene.onTransparent = onTransparent;

  // the water is driven by F.camPos.w; nothing to advance per frame
  const update = () => { };
  const prevUpdate = scene.update;
  if (opts.autoUpdate !== false) scene.update = (t, dt) => { if (prevUpdate) prevUpdate(t, dt); update(t, dt); };

  const setFlow = (k) => { if (disposed) return; uni[24] = Math.max(0, +k || 0); dev.queue.writeBuffer(ubuf, 96, uni, 24, 4); scene.changed(); };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    for (const it of items) scene.remove(it);
    if (scene.onTransparent === onTransparent) scene.onTransparent = prevTrans || null;
    if (opts.autoUpdate !== false) scene.update = prevUpdate || null;
    dataTex.destroy(); ubuf.destroy();
    scene.changed();
  };

  return { update, setFlow, dispose, items, ready, dims: D, shape, pal, geo, boulders, bridge, dataTex, uniforms: uni };
}

/** Internals for offline checks (no GPU needed). */
export const _riverInternal = { makeShape, buildGeometry, buildPebbles, buildGrass, buildBridge, placeBoulders, bakeData, WATER_WGSL, rrSdf, rawMesh, orient, BOULDERS, BRIDGE_AT };
