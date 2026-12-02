// Civilight 3D prototype — biome preset "아쿠아리움" (aquarium).
// A full-height glass CUBE (height = width = depth = 2.3, rounded-square top and bottom, same footprint as the coast)
// filled with clear water right to the top: the one exception to the shallow-block rule. No plinth, only a soft
// contact shadow on the unseen floor: rippled sand floor with a clean cut, slate rocks and pebbles,
// swaying kelp and seagrass (vertex-shader sway), a small school of procedural tetra-like fish (CPU boids, instanced,
// tail wiggle in the vertex shader), and the water body drawn through the engine's transparent hook with
// screen-space refraction, Beer-Lambert absorption (deep = cold blue), Fresnel reflection, caustics on everything
// under the surface, and marched light shafts. No glass rim: the surface sits flush with the top edge of the glass.
//
//   import { createAquarium } from './scenes/aquarium.js';
//   const aq = createAquarium(engine, scene, { palette: { water: '#2C8AC0', fish: '#46D2F0' }, fish: 12 });
//   aq.setFishColor('#F0B040'); aq.setShafts(1.2); aq.setCaustics(1.0);
//   aq.dispose();
//
// createAquarium chains scene.update unless opts.autoUpdate === false; then call aq.update(t, dt) yourself.
// Fish, kelp and water only move while the viewport renders; make it live (engine.focus(vp) / live: true).

import * as E from '../engine.js';
import { COAST_DIMS } from './coast.js';

const V = E.vec3;

// ───────────────────────────── layout (world units) ─────────────────────────────
export const AQUARIUM_DIMS = {
  slab: { ...COAST_DIMS.slab },   // 2.3 × 2.3 square footprint, corner 0.24 (cards match the coast)
  base: COAST_DIMS.base,          // block bottom (tiny lift against z-fighting)
  height: COAST_DIMS.slab.width,  // full cube: height = width = depth (2.3)
  level: COAST_DIMS.slab.width,   // water fills the cube to the very top
  rim: COAST_DIMS.slab.width,     // glass top = water top (no air gap, no rim above the water)
  glass: 0.012,                   // glass thickness (only used if rim > level)
  inset: 0.006,                   // sand sits this far inside the glass
  sandGrid: 128, waterGrid: 72,
};

export const AQUARIUM_PALETTE = {
  water: '#2C8AC0',     // colour light keeps after ~1 unit of water: clear, cold blue
  shallow: '#3E9FB8',   // faint in-scatter tint (low: never milky)
  glass: '#CFE9E2',     // glass tint / rim edge
  sand: '#D8C8A2', sandDark: '#B3A07A', cut: '#B9A47C',
  rock: '#6C7078', pebble: '#9A948A',
  kelp: '#7A8A34', kelpTip: '#A8A848', grass: '#4F9A55', grassTip: '#8CC06A',
  fish: '#46D2F0',      // neon stripe
  accent: '#D8443A',    // lower rear of the fish
};

export const AQUARIUM_ENV = {
  skyTop: '#06182C', skyHorizon: '#2C4762', ground: '#08131F', fog: 0.03, fogColor: '#13283F',
  sunDir: [0.3, 0.92, 0.24],   // tank light from above
};

// rocks: x, z, radius, vertical scale, optional lift above the sand (stacked stones form a tall pillar at the back left)
export const AQUARIUM_ROCKS = [[-0.52, -0.48, 0.34, 1.45], [-0.47, -0.52, 0.23, 1.25, 0.6], [-0.55, -0.44, 0.14, 1.1, 0.98],
  [-0.12, -0.78, 0.15, 0.9], [0.6, -0.5, 0.21, 1.3], [0.66, -0.36, 0.12, 1.0, 0.36],
  [0.48, 0.56, 0.13, 0.75], [-0.72, 0.36, 0.12, 0.8], [0.06, 0.12, 0.07, 0.6]];

const MAX_FISH = 32;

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
/** Rect grid (n × n cells) pulled into a rounded footprint: corner positions, boundary ring and quad indices. */
function footprintGrid(n, hw, hd, r) {
  const dx = (hw * 2) / n, dz = (hd * 2) / n, gx = [], gz = [];
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
    const [x, z] = rrProject(-hw + i * dx, -hd + j * dz, hw, hd, r); gx.push(x); gz.push(z);
  }
  const ring = [];
  for (let i = 0; i <= n; i++) ring.push(i);
  for (let j = 1; j <= n; j++) ring.push(j * (n + 1) + n);
  for (let i = n - 1; i >= 0; i--) ring.push(n * (n + 1) + i);
  for (let j = n - 1; j >= 1; j--) ring.push(j * (n + 1));
  const quads = [];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const q = j * (n + 1) + i; quads.push(q, q + 1, q + n + 2, q, q + n + 2, q + n + 1);
  }
  return { gx, gz, ring, quads, dx, dz };
}

// ───────────────────────────── sand ─────────────────────────────
function makeShape(seed) {
  const n = E.makeNoise(seed);
  // y of the sand above the block bottom: a low mound toward the back-left, soft dunes, ripple marks
  const height = (x, z) => {
    const back = -(0.55 * x + 0.83 * z);
    const ripple = Math.sin((x * 0.8 - z * 0.6) * 38 + 2.2 * n.fbm2(x * 3, z * 3, { octaves: 2 }));
    return 0.16 + 0.13 * sm(-0.6, 1.1, back) + 0.014 * n.fbm2(x * 2.2 + 3, z * 2.2, { octaves: 3 }) + 0.0032 * ripple;
  };
  return { height, noise: n };
}

/** Sand colour at (x, z) with surface normal nn (linear rgb); shared with the extended scene. detail (0..1) fades the grain. */
export function sandColor(shape, sand, dark, x, z, nn, detail = 1) {
  const grain = shape.noise.value2(x * 60, z * 60), patch = shape.noise.fbm2(x * 4 + 9, z * 4, { octaves: 2 });
  let c = mix3(sand, dark, cl(0.35 + 0.35 * patch) * 0.55);
  c = mix3(c, dark, cl((1 - nn[1]) * 6) * 0.35);   // ripple flanks a touch darker
  const v = 1 + 0.06 * grain * detail;
  return [c[0] * v, c[1] * v, c[2] * v];
}

function buildSand(shape, pal) {
  const D = AQUARIUM_DIMS, H = shape.height;
  const hw = D.slab.width / 2 - D.inset, hd = D.slab.depth / 2 - D.inset, r = D.slab.radius - D.inset;
  const G = footprintGrid(D.sandGrid, hw, hd, r);
  const sand = E.color(pal.sand), dark = E.color(pal.sandDark);
  const TP = [], TN = [], TU = [], TC = [];
  const e = G.dx * 0.7;
  for (let k = 0; k < G.gx.length; k++) {
    const x = G.gx[k], z = G.gz[k], y = H(x, z);
    const nn = V.norm([-(H(x + e, z) - H(x - e, z)) / (2 * e), 1, -(H(x, z + e) - H(x, z - e)) / (2 * e)]);
    TP.push(x, y, z); TN.push(...nn); TU.push((x + hw) / (2 * hw), (z + hd) / (2 * hd));
    TC.push(...sandColor(shape, sand, dark, x, z, nn));
  }
  const TI = G.quads.slice();
  orient(TP, TI, () => [0, 1, 0]);
  const top = rawMesh(TP, TN, TU, TC, TI);

  // clean cut sides (no strata) + bottom cap
  const cutC = E.color(pal.cut);
  const SP = [], SN = [], SU = [], SC = [], SI = [];
  const R = G.ring.length, ROWS = 6;
  for (let k = 0; k < R; k++) {
    const q = G.ring[k], x = G.gx[q], z = G.gz[q], nr = rrNormal(x, z, hw, hd, r), ty = H(x, z);
    const surf = [TC[q * 3], TC[q * 3 + 1], TC[q * 3 + 2]];
    for (let j = 0; j <= ROWS; j++) {
      const y = ty * (1 - j / ROWS);
      const g = (0.86 + 0.14 * y / Math.max(ty, 1e-3)) * (1 + 0.03 * shape.noise.value2(x * 40 + z * 31, y * 55));
      SP.push(x, y, z); SN.push(...nr); SU.push(k / R, y / ty);
      SC.push(...mix3(surf, [cutC[0] * g, cutC[1] * g, cutC[2] * g], cl((ty - y) / 0.02)));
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
  for (let k = 0; k < R; k++) { const q = G.ring[k]; SP.push(G.gx[q], 0, G.gz[q]); SN.push(0, -1, 0); SU.push(0, 0); SC.push(...capC); }
  for (let k = 0; k < R; k++) capI.push(capStart, capStart + 1 + k, capStart + 1 + ((k + 1) % R));
  orient(SP, capI, () => [0, -1, 0]);
  SI.push(...capI);
  return { top, skirt: rawMesh(SP, SN, SU, SC, SI) };
}

// ───────────────────────────── water body + glass rim ─────────────────────────────
function buildWater() {
  const D = AQUARIUM_DIMS, base = D.base, wl = base + D.level, top = base + D.rim, g = D.glass;
  const hw = D.slab.width / 2, hd = D.slab.depth / 2, r = D.slab.radius;
  const G = footprintGrid(D.waterGrid, hw, hd, r);
  // water: top grid (colour.x = 1, displaced by small waves) + side walls down to the bottom (colour.y = 1)
  const WP = [], WN = [], WU = [], WC = [];
  for (let k = 0; k < G.gx.length; k++) { WP.push(G.gx[k], wl, G.gz[k]); WN.push(0, 1, 0); WU.push(0, 0); WC.push(1, 0, 0); }
  const WI = G.quads.slice();
  orient(WP, WI, () => [0, 1, 0]);
  const R = G.ring.length, wallStart = WP.length / 3, wallI = [];
  for (let k = 0; k < R; k++) {
    const q = G.ring[k], x = G.gx[q], z = G.gz[q], n = rrNormal(x, z, hw, hd, r);
    WP.push(x, wl, z, x, base, z); WN.push(...n, ...n); WU.push(0, 0, 0, 1); WC.push(0, 1, 0, 0, 1, 0);
  }
  for (let k = 0; k < R; k++) { const a = wallStart + k * 2, b = wallStart + ((k + 1) % R) * 2; wallI.push(a, a + 1, b + 1, a, b + 1, b); }
  orient(WP, wallI, (a, b, c) => [WN[a * 3] + WN[b * 3] + WN[c * 3], 0, WN[a * 3 + 2] + WN[b * 3 + 2] + WN[c * 3 + 2]]);
  WI.push(...wallI);
  const water = rawMesh(WP, WN, WU, WC, WI);

  // glass rim above the water: outer wall, inner wall, top lip (colour.x = 1 on the lip)
  const GP = [], GN = [], GU = [], GC = [], GI = [];
  const quad = (p0, p1, p2, p3, n, lip) => {
    const s = GP.length / 3;
    for (const p of [p0, p1, p2, p3]) { GP.push(...p); GN.push(...n); GU.push(0, 0); GC.push(lip, 0, 0); }
    const I = [s, s + 1, s + 2, s, s + 2, s + 3];
    orient(GP, I, () => n);
    GI.push(...I);
  };
  for (let k = 0; k < R && top > wl + 1e-4; k++) {
    const qa = G.ring[k], qb = G.ring[(k + 1) % R];
    const ax = G.gx[qa], az = G.gz[qa], bx = G.gx[qb], bz = G.gz[qb];
    const na = rrNormal(ax, az, hw, hd, r), nb = rrNormal(bx, bz, hw, hd, r);
    const nm = V.norm([na[0] + nb[0], 0, na[2] + nb[2]]);
    const ia = [ax - na[0] * g, az - na[2] * g], ib = [bx - nb[0] * g, bz - nb[2] * g];
    quad([ax, wl, az], [ax, top, az], [bx, top, bz], [bx, wl, bz], nm, 0);
    quad([ia[0], wl, ia[1]], [ia[0], top, ia[1]], [ib[0], top, ib[1]], [ib[0], wl, ib[1]], [-nm[0], 0, -nm[2]], 0);
    quad([ax, top, az], [ia[0], top, ia[1]], [ib[0], top, ib[1]], [bx, top, bz], [0, 1, 0], 1);
  }
  const rim = GI.length ? rawMesh(GP, GN, GU, GC, GI) : null;
  return { water, rim };
}

// ───────────────────────────── kelp + seagrass ─────────────────────────────
// uv.x = floor(length * 1000) + phase (0..1), uv.y = 0 root .. 1 tip; positions are world space.
function addBlade(M, root, L, w, segs, lean, a0, twist, phase, c0, c1, wavy) {
  const s = M.P.length / 3;
  for (let i = 0; i <= segs; i++) {
    const h = i / segs, ang = a0 + twist * h;
    const cx = root[0] + lean[0] * h * h * L, cy = root[1] + h * L, cz = root[2] + lean[1] * h * h * L;
    const side = [Math.cos(ang), 0, Math.sin(ang)];
    let width = w * (1 - Math.pow(h, 3)) * (0.35 + 0.65 * sm(0, 0.15, h));
    if (wavy) width *= 1 + 0.16 * Math.sin(h * 42 + phase * 6);
    const n = [-side[2], 0, side[0]];
    const col = mix3(c0, c1, Math.pow(h, 0.8));
    for (const sgn of [-1, 1]) {
      M.P.push(cx + side[0] * width * 0.5 * sgn, cy, cz + side[2] * width * 0.5 * sgn);
      M.N.push(...n); M.U.push(Math.floor(L * 1000) + phase, h); M.C.push(...col);
    }
  }
  for (let i = 0; i < segs; i++) { const a = s + i * 2; M.I.push(a, a + 1, a + 3, a, a + 3, a + 2); }
}

function buildPlants(shape, pal, rocks, seed) {
  const D = AQUARIUM_DIMS, base = D.base, wl = base + D.level;
  const rng = E.makeNoise(seed + 77).rand;
  const M = { P: [], N: [], U: [], C: [], I: [] };
  const hw = D.slab.width / 2 - 0.12, hd = D.slab.depth / 2 - 0.12, r = D.slab.radius;
  const free = (x, z, pad) => rrSdf(x, z, hw, hd, r) < 0 && rocks.every((k) => Math.hypot(x - k.x, z - k.z) > k.foot + pad);
  // tall kelp keeps clear of the glass so lean + sway never push a tip through a wall
  const freeTall = (x, z) => rrSdf(x, z, D.slab.width / 2 - 0.42, D.slab.depth / 2 - 0.42, 0.2) < 0 && free(x, z, 0.04);
  const kelpA = E.color(pal.kelp), kelpB = E.color(pal.kelpTip), grA = E.color(pal.grass), grB = E.color(pal.grassTip);
  const stalks = [];
  // kelp: tall wavy ribbons along the back half, a few fronds per holdfast
  let tries = 0;
  // (mixed heights fill the cube: a few reach ~80 % of the water, most stop around the middle)
  while (stalks.length < 11 && tries++ < 600) {
    const x = (rng() * 2 - 1) * 0.8, z = (rng() * 2 - 1) * 0.8;
    if (-(0.55 * x + 0.83 * z) < 0.0 || !freeTall(x, z) || stalks.some((s) => Math.hypot(x - s[0], z - s[1]) < 0.2)) continue;
    stalks.push([x, z]);
    const y0 = base + shape.height(x, z) - 0.01, maxL = Math.min(wl - 0.35 - y0, 1.75);
    const tall = 0.45 + 0.55 * rng();   // this holdfast's height class
    const fronds = 3 + Math.floor(rng() * 3);
    for (let f = 0; f < fronds; f++) {
      const L = Math.max(0.2, maxL * tall * (0.55 + 0.45 * rng()));
      const v = 0.85 + 0.3 * rng(), lk = Math.min(1, 0.45 / L);
      addBlade(M, [x + (rng() - 0.5) * 0.03, y0, z + (rng() - 0.5) * 0.03], L, (0.03 + 0.014 * rng()) * Math.min(1.5, Math.sqrt(L / 0.5)), Math.round(22 + 18 * L),
        [(rng() - 0.5) * 0.25 * lk, (rng() - 0.5) * 0.25 * lk], rng() * Math.PI, (rng() - 0.5) * 3.0 * Math.min(2, L / 0.6), rng(),
        kelpA.map((c) => c * v), kelpB.map((c) => c * v), true);
    }
  }
  // seagrass: short clumps across the sand
  let clumps = 0; tries = 0;
  while (clumps < 16 && tries++ < 600) {
    const x = (rng() * 2 - 1) * 1.0, z = (rng() * 2 - 1) * 1.0;
    if (!free(x, z, 0.03)) continue;
    clumps++;
    const n = 9 + Math.floor(rng() * 8);
    for (let b = 0; b < n; b++) {
      const a = rng() * Math.PI * 2, d = Math.sqrt(rng()) * 0.045;
      const bx = x + Math.cos(a) * d, bz = z + Math.sin(a) * d;
      const L = 0.05 + 0.08 * rng(), v = 0.8 + 0.35 * rng();
      addBlade(M, [bx, base + shape.height(bx, bz) - 0.005, bz], L, 0.008 + 0.004 * rng(), 6,
        [Math.cos(a) * 0.5, Math.sin(a) * 0.5], rng() * Math.PI, (rng() - 0.5) * 1.2, rng(),
        grA.map((c) => c * v), grB.map((c) => c * v), false);
    }
  }
  return { mesh: rawMesh(M.P, M.N, M.U, M.C, M.I), stalks };
}

// ───────────────────────────── fish mesh (length 1, nose at +x) ─────────────────────────────
// uv.x = 0 nose .. 1 tail tip (drives the tail wiggle), colour.x = 1 on fins.
// opts (wide scene): ns / nr = rings along / around the body (block 16 / 12), fins: false returns the body only.
function buildFishMesh(opts = {}) {
  const P = [], N = [], U = [], C = [], I = [];
  const NS = opts.ns ?? 16, NR = opts.nr ?? 12, x0 = 0.5, x1 = -0.24;
  const ry = (u) => Math.max(0.004, 0.12 * Math.sqrt(sm(0, 0.3, u)) * (1 - 0.75 * sm(0.3, 1, u)));
  P.push(x0, 0, 0); N.push(1, 0, 0); U.push(0, 0); C.push(0, 0, 0);   // nose tip
  for (let i = 1; i <= NS; i++) {
    const u = i / NS, x = x0 + (x1 - x0) * u, a = ry(u), b = a * 0.42 + 0.004;
    for (let k = 0; k < NR; k++) {
      const t = (k / NR) * Math.PI * 2;
      P.push(x, Math.cos(t) * a, Math.sin(t) * b); N.push(0, Math.cos(t), Math.sin(t)); U.push(0.5 - x, 0); C.push(0, 0, 0);
    }
  }
  const tail = P.length / 3; P.push(x1 - 0.004, 0, 0); N.push(-1, 0, 0); U.push(0.5 - x1, 0); C.push(0, 0, 0);
  const ringAt = (i, k) => 1 + (i - 1) * NR + (k % NR);
  for (let k = 0; k < NR; k++) I.push(0, ringAt(1, k), ringAt(1, k + 1));
  for (let i = 1; i < NS; i++) for (let k = 0; k < NR; k++) {
    const a = ringAt(i, k), b = ringAt(i, k + 1), c = ringAt(i + 1, k + 1), d = ringAt(i + 1, k);
    I.push(a, d, c, a, c, b);
  }
  for (let k = 0; k < NR; k++) I.push(tail, ringAt(NS, k + 1), ringAt(NS, k));
  orient(P, I, (a, b, c) => {
    const m = (j) => P[a * 3 + j] + P[b * 3 + j] + P[c * 3 + j];
    const y = m(1), z = m(2);
    return Math.abs(y) + Math.abs(z) < 1e-6 ? [m(0) > 0 ? 1 : -1, 0, 0] : [0, y, z];
  });
  const body = rawMesh(P, N, U, C, I);
  E.computeNormals(body);
  if (opts.fins === false) return body;
  // fins: flat in the x-y plane, drawn double sided
  const FP = [...body.positions], FN = [...body.normals], FU = [...body.uvs], FC = [...body.colors], FI = [...body.indices];
  const tri = (a, b, c) => {
    const s = FP.length / 3;
    for (const p of [a, b, c]) { FP.push(p[0], p[1], 0); FN.push(0, 0, 1); FU.push(0.5 - p[0], 0); FC.push(1, 0, 0); }
    const ti = [s, s + 1, s + 2];
    orient(FP, ti, () => [0, 0, 1]);   // winding agrees with the +z normal (double-sided shading flips it)
    FI.push(...ti);
  };
  // forked caudal fin
  const rt = [x1 + 0.02, 0.026], rb = [x1 + 0.02, -0.026], tt = [-0.5, 0.13], nt = [-0.42, 0], tb = [-0.5, -0.13];
  tri(rt, tt, nt); tri(rt, nt, rb); tri(rb, nt, tb);
  // dorsal and anal fins
  const ryx = (x) => ry((x0 - x) / (x0 - x1));
  tri([0.06, ryx(0.06) - 0.006], [-0.1, ryx(-0.1) - 0.006], [-0.13, ryx(-0.1) + 0.065]);
  tri([-0.02, -ryx(-0.02) + 0.006], [-0.16, -ryx(-0.16) + 0.006], [-0.18, -ryx(-0.16) - 0.05]);
  return rawMesh(FP, FN, FU, FC, FI);
}

// ───────────────────────────── shaders ─────────────────────────────
// hash / value noise / moving Voronoi caustics / shaft pattern (needs sat() from E.WGSL.frame); shared with aquarium-wide.js
export const AQ_NOISE_WGSL = /* wgsl */`
fn aqHash21(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453); }
fn aqHash22(p: vec2f) -> vec2f {
  let q = vec2f(dot(p, vec2f(127.1, 311.7)), dot(p, vec2f(269.5, 183.3)));
  return fract(sin(q) * 43758.5453);
}
fn aqNoise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (vec2f(3.0) - 2.0 * f);
  let a = mix(aqHash21(i), aqHash21(i + vec2f(1.0, 0.0)), u.x);
  let b = mix(aqHash21(i + vec2f(0.0, 1.0)), aqHash21(i + vec2f(1.0, 1.0)), u.x);
  return mix(a, b, u.y);
}
// moving Voronoi edges (F2 - F1): thin bright network like caustics
fn aqEdge(p: vec2f, t: f32) -> f32 {
  let ip = floor(p);
  let fp = fract(p);
  var d1 = 8.0;
  var d2 = 8.0;
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) {
      let g = vec2f(f32(i), f32(j));
      let hh = aqHash22(ip + g);
      let o = vec2f(0.5) + 0.42 * sin(vec2f(t) * (vec2f(0.6) + 0.5 * hh.yx) + 6.2831853 * hh);
      let d = length(g + o - fp);
      if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) { d2 = d; }
    }
  }
  return d2 - d1;
}
fn aqCaustic(p: vec2f, t: f32) -> f32 {
  let a = aqEdge(p * 6.0, t * 0.8);
  let b = aqEdge(p * 8.5 + vec2f(3.1, 1.7), t * 1.1);
  return exp(-a * 8.0) * 0.6 + exp(-b * 10.0) * 0.4;
}
// soft columns of light: a slow pattern on the surface, projected down along the sun
fn aqShaft(p: vec2f, t: f32) -> f32 {
  let a = aqNoise(p * 3.2 + vec2f(t * 0.07, t * 0.03));
  let b = aqNoise(p * 7.5 - vec2f(t * 0.11, -t * 0.05));
  return pow(sat(a * 0.7 + b * 0.3 - 0.18) * 1.4, 3.0) * 2.2;
}
`;

const WATER_WGSL = /* wgsl */`
struct AquaW {
  dims: vec4f,    // half width, half depth, corner radius, glass rim top y
  origin: vec4f,  // centre x, block bottom y, centre z, water level y
  deep: vec4f,    // colour kept after 1 unit of water (linear), absorption scale
  tint: vec4f,    // in-scatter tint, refraction strength
  fx: vec4f,      // caustics, light shafts, wave amplitude, wave speed
  glass: vec4f,   // glass tint (linear), glass body opacity
};
@group(1) @binding(0) var<uniform> AW: AquaW;

${AQ_NOISE_WGSL}// signed distance to the rounded footprint (negative inside)
fn aqFoot(p: vec2f) -> f32 {
  let q = abs(p - AW.origin.xz) - (AW.dims.xy - vec2f(AW.dims.z));
  return length(max(q, vec2f(0.0))) + min(max(q.x, q.y), 0.0) - AW.dims.z;
}
// small surface waves: height, d/dx, d/dz (flat at the glass so the walls meet the surface exactly)
fn aqWave(p: vec2f, t: f32) -> vec3f {
  let fade = sat(-aqFoot(p) / 0.12);
  var dirs = array<vec2f, 3>(vec2f(0.8, 0.6), vec2f(-0.5, 0.866), vec2f(0.954, -0.3));
  var ks = array<f32, 3>(14.0, 23.0, 37.0);
  var am = array<f32, 3>(1.0, 0.5, 0.25);
  var h = 0.0;
  var g = vec2f(0.0);
  for (var i = 0; i < 3; i++) {
    let k = ks[i];
    let d = dirs[i];
    let a = am[i] * AW.fx.z;
    let w = sqrt(k * 0.98) * AW.fx.w;
    let ph = dot(p, d) * k - t * w + f32(i) * 2.1;
    h += a * sin(ph);
    g += a * k * cos(ph) * d;
  }
  return vec3f(h, g) * fade;
}
// approximate sand height (matches makeShape's base + back mound) and a ray hit on it (d.y < 0)
fn aqSandY(p: vec2f) -> f32 {
  return AW.origin.y + 0.16 + 0.13 * smoothstep(-0.6, 1.1, -(0.55 * (p.x - AW.origin.x) + 0.83 * (p.y - AW.origin.z)));
}
fn aqHitSand(o: vec3f, d: vec3f) -> f32 {
  var t = max((aqSandY(o.xz) - o.y) / d.y, 0.0);
  for (var i = 0; i < 3; i++) { t = max((aqSandY((o + d * t).xz) - o.y) / d.y, 0.0); }
  return t;
}
// distance from o along d to where the ray leaves the tank box (corners treated as square)
fn aqExit(o: vec3f, d: vec3f) -> f32 {
  let lo = vec3f(AW.origin.x - AW.dims.x, AW.origin.y, AW.origin.z - AW.dims.y);
  let hi = vec3f(AW.origin.x + AW.dims.x, AW.origin.w + 0.01, AW.origin.z + AW.dims.y);
  let dd = select(d, vec3f(1e-6), abs(d) < vec3f(1e-6));
  let inv = vec3f(1.0) / dd;
  let t0 = (lo - o) * inv;
  let t1 = (hi - o) * inv;
  let tf = max(t0, t1);
  return max(min(tf.x, min(tf.y, tf.z)), 0.0);
}

struct AWOut {
  @builtin(position) pos: vec4f,
  @location(0) wp: vec3f,
  @location(1) nrm: vec3f,
  @location(2) flags: vec2f,
};
@vertex fn vs_water(@location(0) p: vec3f, @location(1) n: vec3f, @location(2) uv: vec2f, @location(3) col: vec3f) -> AWOut {
  var o: AWOut;
  var w = p;
  if (col.x > 0.5) { w.y = AW.origin.w + aqWave(p.xz, F.camPos.w).x; }
  o.wp = w;
  o.nrm = n;
  o.flags = col.xy;
  o.pos = F.viewProj * vec4f(w, 1.0);
  return o;
}

@fragment fn fs_water(v: AWOut) -> @location(0) vec4f {
  let t = F.camPos.w;
  let fc = v.pos.xy;
  let vpMax = F.viewport.xy - vec2f(1.0);
  let uv = fc * F.viewport.zw;
  let aspect = F.viewport.x * F.viewport.w;
  let isWall = v.flags.y > 0.5;
  let wl = AW.origin.w;

  var N = normalize(v.nrm);
  if (!isWall) {
    let wv = aqWave(v.wp.xz, t);
    let rp = v.wp.xz * 48.0;
    let cap = vec2f(aqNoise(rp + vec2f(t * 0.7, t * 0.3)), aqNoise(rp * 1.3 + vec2f(5.2 - t * 0.4, 1.7 - t * 0.8))) - vec2f(0.5);
    let g = wv.yz + cap * 0.05 * sat(-aqFoot(v.wp.xz) / 0.08);
    N = normalize(vec3f(-g.x, 1.0, -g.y));
  }
  let Vd = normalize(F.camPos.xyz - v.wp);
  let rd = -Vd;
  let nv = clamp(dot(N, Vd), 1e-3, 1.0);

  // thickness behind the surface (scene depth holds sand, rocks, kelp, fish)
  let surfD = linDepth(v.pos.z);
  let d0 = opaqueDepthAt(fc);
  let thick0 = max(linDepth(d0) - surfD, 0.0);

  // screen-space refraction (weaker through the flat glass sides); fall back when the sample is in front
  let Nv = (F.view * vec4f(N, 0.0)).xyz;
  let kref = AW.tint.w * 0.05 * sat(thick0 * 3.0) * select(1.0, 0.35, isWall);
  var ruv = uv + vec2f(-Nv.x / aspect, Nv.y) * kref;
  var dr = opaqueDepthAt(clamp(ruv * F.viewport.xy, vec2f(0.0), vpMax));
  if (linDepth(dr) < surfD) { ruv = uv; dr = d0; }
  var hp = F.invViewProj * vec4f(vec2f(ruv.x * 2.0 - 1.0, 1.0 - ruv.y * 2.0), dr, 1.0);
  var fp = hp.xyz / hp.w;
  var rimOut = aqFoot(fp.xz) > 0.01 || fp.y < AW.origin.y - 0.005;
  if (rimOut) {
    ruv = uv; dr = d0;
    hp = F.invViewProj * vec4f(vec2f(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0), d0, 1.0);
    fp = hp.xyz / hp.w;
    rimOut = aqFoot(fp.xz) > 0.01 || fp.y < AW.origin.y - 0.005;
  }
  var bg = sampleOpaque(ruv);
  // rays that leave through the far glass: water->glass->air at a grazing angle totally reflects, so the far
  // wall mirrors the sand and plants inside (what makes a real tank read full) instead of showing the room
  var mirL = -1.0;
  if (rimOut) {
    var rt = rd;
    if (!isWall) {
      let rf = refract(rd, N, 0.75);
      if (dot(rf, rf) > 1e-4) { rt = normalize(rf); }
    }
    let te = aqExit(v.wp, rt);
    var pm = vec3f(0.0);
    var pl = -1.0;
    let tf = select(1e9, aqHitSand(v.wp, rt), rt.y < -0.02);
    if (tf < te) {
      // the bent ray reaches the sand before the glass
      pm = v.wp + rt * tf; pl = tf;
    } else {
      let xe = v.wp + rt * te;
      let ee = 0.01;
      let gn = vec2f(aqFoot(xe.xz + vec2f(ee, 0.0)) - aqFoot(xe.xz - vec2f(ee, 0.0)), aqFoot(xe.xz + vec2f(0.0, ee)) - aqFoot(xe.xz - vec2f(0.0, ee)));
      let nw = normalize(vec3f(gn.x, 0.0, gn.y) + vec3f(1e-5, 0.0, 0.0));
      let rr = reflect(rt, nw);
      // in a full-height cube the one-bounce mirror lifts a ghost sand floor up the far walls (hard seam), so it
      // only runs for the old shallow layout; a full cube shows the room through clear water instead
      if (AW.origin.w - AW.origin.y < 1.0 && rr.y < -0.02 && xe.y > aqSandY(xe.xz) && xe.y < AW.origin.w - 0.005) {
        let tp = aqHitSand(xe, rr);
        pm = xe + rr * tp; pl = te + tp;
      }
    }
    if (pl > 0.0) {
      let cp = F.viewProj * vec4f(pm, 1.0);
      let suv = vec2f(cp.x / cp.w * 0.5 + 0.5, 0.5 - cp.y / cp.w * 0.5);
      if (all(suv > vec2f(0.002)) && all(suv < vec2f(0.998)) && aqFoot(pm.xz) < -0.01) {
        bg = sampleOpaque(suv) * select(0.82, 1.0, tf < te);
        fp = pm;
        mirL = pl;
      }
    }
  }

  // caustics on everything under the surface (sand, rocks, kelp, fish), only where the key light reaches
  let L = normalize(F.sunDir.xyz);
  let Ly = max(L.y, 0.3);
  let dv = wl - fp.y;
  let inside = aqFoot(fp.xz) < 0.0 && fp.y > AW.origin.y - 0.01;
  if (inside && dv > 0.0) {
    let sp = fp.xz + L.xz * dv / Ly;
    let bend = aqWave(sp, t).yz;
    let cp = sp + bend * min(dv, 0.45) * 3.0;
    let ca = aqCaustic(cp, t) * mix(1.0, 0.4, sat(dv * 0.55)) * smoothstep(0.0, 0.02, dv);
    let lit = shadowAt(fp, vec3f(0.0, 1.0, 0.0), fc);
    bg *= 1.0 + ca * AW.fx.x * lit * sat(L.y);
  }

  // Beer-Lambert absorption along the path inside the tank, plus a faint tinted in-scatter
  let shaftL = min(min(distance(v.wp, fp), aqExit(v.wp, rd)), 4.6);
  let pathL = select(shaftL, min(mirL, 4.6), mirL > 0.0);
  let sigma = -log(max(AW.deep.rgb, vec3f(0.002))) * AW.deep.w;
  let T = exp(-sigma * pathL);
  let shS = shadowAt(v.wp, N, fc);
  let scat = AW.tint.rgb * AW.deep.rgb * (irradiance(vec3f(0.0, 1.0, 0.0)) * 0.12 + F.sunColor.rgb * 0.02 * mix(0.4, 1.0, shS));
  var body = bg * T + scat * (vec3f(1.0) - T);

  // light shafts: march the view ray in the water, look up along the sun to the surface pattern
  if (AW.fx.y > 0.0) {
    let jit = ign(fc);
    var acc = vec3f(0.0);
    for (var i = 0; i < 18; i++) {
      let s = (f32(i) + jit) / 18.0 * shaftL;
      let q = v.wp + rd * s;
      let k = max(wl - q.y, 0.0) / Ly;
      let sp = q.xz + L.xz * k;
      let pat = aqShaft(sp, t) * sat(-aqFoot(sp) / 0.15);
      acc += exp(-sigma * (k + s)) * pat;
    }
    // seen end-on (looking down the light) a column's pattern adds up along the whole ray into pale blobs: fade it
    let endOn = 1.0 - 0.85 * smoothstep(0.55, 0.95, abs(dot(rd, L)));
    body += acc * (shaftL / 18.0) * F.sunColor.rgb * AW.tint.rgb * AW.fx.y * 0.4 * endOn;
  }

  // Fresnel reflection + key-light glint (water surface; water behind glass on the sides)
  let f0 = select(0.02, 0.04, isWall);
  let fr = f0 + (1.0 - f0) * pow(sat(1.0 - nv), 5.0);
  let R = reflect(-Vd, N);
  let refl = envColor(R, select(0.05, 0.02, isWall), 1.0) * F.ambient.w;
  let H = normalize(L + Vd);
  let nl = sat(dot(N, L));
  let nh = sat(dot(N, H));
  let vh = sat(dot(Vd, H));
  let a = select(0.12 * 0.12, 0.04 * 0.04, isWall);
  let spec = min(D_GGX(nh, a) * V_Smith(nv, nl, a) * (f0 + (1.0 - f0) * pow(1.0 - vh, 5.0)) * F.sunColor.rgb * nl * shS, vec3f(40.0));
  var c = body * (1.0 - fr) + refl * fr + spec;
  if (!isWall) {
    // meniscus: a crisp bright line where the surface meets the glass, all the way round
    let ed = -aqFoot(v.wp.xz);
    let ml = 1.0 - smoothstep(0.0, 0.014, ed);
    c = mix(c, (irradiance(vec3f(0.0, 1.0, 0.0)) * 0.55 + F.sunColor.rgb * 0.06) * AW.glass.rgb, ml * 0.7);
  }
  if (isWall) {
    // faint glass tint and a crisp bright meniscus line at the waterline
    c *= mix(vec3f(1.0), AW.glass.rgb, 0.25);
    let ml = 1.0 - smoothstep(0.004, 0.011, wl - v.wp.y);
    c += (irradiance(N) * 0.5 + F.sunColor.rgb * 0.05) * AW.glass.rgb * ml;
  }
  return vec4f(fogMix(c, v.wp), 1.0);
}

// glass rim above the water (premultiplied alpha)
@vertex fn vs_glass(@location(0) p: vec3f, @location(1) n: vec3f, @location(2) uv: vec2f, @location(3) col: vec3f) -> AWOut {
  var o: AWOut;
  o.wp = p;
  o.nrm = n;
  o.flags = col.xy;
  o.pos = F.viewProj * vec4f(p, 1.0);
  return o;
}
@fragment fn fs_glass(v: AWOut, @builtin(front_facing) ff: bool) -> @location(0) vec4f {
  var N = normalize(v.nrm);
  if (!ff) { N = -N; }
  let Vd = normalize(F.camPos.xyz - v.wp);
  let nv = clamp(abs(dot(N, Vd)), 1e-3, 1.0);
  let fr = 0.04 + 0.96 * pow(1.0 - nv, 5.0);
  let R = reflect(-Vd, N);
  let refl = envColor(R, 0.03, 1.0) * F.ambient.w;
  let L = normalize(F.sunDir.xyz);
  let H = normalize(L + Vd);
  let nl = sat(dot(N, L));
  let nh = sat(dot(N, H));
  let a = 0.03 * 0.03;
  let sh = shadowAt(v.wp, N, v.pos.xy);
  let spec = min(D_GGX(nh, a) * V_Smith(nv, nl, a) * fr * F.sunColor.rgb * nl * sh, vec3f(30.0));
  let lip = v.flags.x > 0.5;
  let body = AW.glass.w + select(0.0, 0.4, lip);
  let emit = refl * fr + spec + AW.glass.rgb * irradiance(N) * body * select(0.35, 0.9, lip);
  let alpha = sat(fr + body);
  return vec4f(emit, alpha);   // premultiplied (blend: one, one-minus-src-alpha)
}
`;

const LIFE_WGSL = /* wgsl */`
struct FishI { p: vec4f, d: vec4f, c: vec4f };   // position + scale, heading + tail phase, stripe colour + speed
struct AquaO {
  prm: vec4f,      // fish count, tail wiggle, kelp sway, kelp tempo
  accent: vec4f,   // lower-rear colour of the fish (linear)
  fish: array<FishI, ${MAX_FISH}>,
};
@group(1) @binding(0) var<uniform> AO: AquaO;

struct KVOut {
  @builtin(position) pos: vec4f,
  @location(0) wp: vec3f,
  @location(1) wn: vec3f,
  @location(2) col: vec3f,
  @location(3) h: f32,
};
@vertex fn vs_kelp(@location(0) p: vec3f, @location(1) n: vec3f, @location(2) uv: vec2f, @location(3) col: vec3f) -> KVOut {
  let len = floor(uv.x) / 1000.0;
  let ph = fract(uv.x) * 6.2831853;
  let h = uv.y;
  let t = F.camPos.w * AO.prm.w;
  let bend = pow(h, 1.6) * min(len, 0.7) * AO.prm.z;   // long kelp sways like short kelp: tips stay inside
  let s1 = sin(t * 1.1 + ph + p.x * 2.0 - h * 2.2) + 0.35 * sin(t * 2.3 + ph * 1.7 - h * 4.0);
  let s2 = cos(t * 0.8 + ph * 1.3 + p.z * 1.7 - h * 1.8);
  var w = p + vec3f(s1 * 0.8, 0.0, s2 * 0.5) * bend;
  w.y -= (s1 * s1 * 0.64 + s2 * s2 * 0.25) * bend * bend / max(len, 0.02) * 0.5;
  var o: KVOut;
  o.wp = w;
  o.wn = n;
  o.col = col;
  o.h = h;
  o.pos = F.viewProj * vec4f(w, 1.0);
  return o;
}
@fragment fn fs_kelp(v: KVOut, @builtin(front_facing) ff: bool) -> @location(0) vec4f {
  var N = normalize(v.wn);
  if (!ff) { N = -N; }
  let Vd = normalize(F.camPos.xyz - v.wp);
  let L = normalize(F.sunDir.xyz);
  var s: Surf;
  s.base = v.col * (0.75 + 0.25 * v.h);
  s.rough = 0.55; s.metal = 0.0; s.cc = 0.25; s.ccr = 0.3; s.spec = 0.8;
  let sh = shadowAt(v.wp, N, v.pos.xy);
  var c = shadeLit(v.wp, N, Vd, s, sh);
  // thin leaf: light coming through from behind
  c += s.base * F.sunColor.rgb * sat(dot(-N, L)) * 0.22 * sh;
  return vec4f(fogMix(c, v.wp), 1.0);
}

struct FVOut {
  @builtin(position) pos: vec4f,
  @location(0) wp: vec3f,
  @location(1) wn: vec3f,
  @location(2) lp: vec3f,
  @location(3) ln: vec3f,
  @location(4) tint: vec3f,
  @location(5) fin: f32,
};
@vertex fn vs_fish(@builtin(instance_index) ii: u32, @location(0) p: vec3f, @location(1) n: vec3f, @location(2) uv: vec2f, @location(3) col: vec3f) -> FVOut {
  let fi = AO.fish[ii];
  let u = uv.x;
  let tw = AO.prm.y * u * u;
  let ph = fi.d.w - u * 4.5;
  var lp = p;
  lp.z += sin(ph) * tw;
  let f = normalize(fi.d.xyz);
  let sd = normalize(cross(f, vec3f(0.0, 1.0, 0.0)));
  let up = cross(sd, f);
  let w = fi.p.xyz + (f * lp.x + up * lp.y + sd * lp.z) * fi.p.w;
  var o: FVOut;
  o.wp = w;
  o.wn = f * n.x + up * n.y + sd * n.z;
  o.lp = p;
  o.ln = n;
  o.tint = fi.c.rgb;
  o.fin = col.x;
  o.pos = F.viewProj * vec4f(w, 1.0);
  return o;
}
@fragment fn fs_fish(v: FVOut, @builtin(front_facing) ff: bool) -> @location(0) vec4f {
  var N = normalize(v.wn);
  if (!ff) { N = -N; }
  let Vd = normalize(F.camPos.xyz - v.wp);
  let x = v.lp.x;
  let y = v.lp.y;
  let u = 0.5 - x;
  let side = smoothstep(0.3, 0.6, abs(v.ln.z));
  // silver belly, dark back, neon stripe, warm lower rear, dark eye
  var base = mix(vec3f(0.62, 0.64, 0.66), vec3f(0.08, 0.10, 0.12), smoothstep(-0.02, 0.08, y));
  let stripe = (1.0 - smoothstep(0.012, 0.026, abs(y - 0.035))) * smoothstep(0.1, 0.2, u) * (1.0 - smoothstep(0.62, 0.74, u)) * side;
  let rear = smoothstep(0.35, 0.5, u) * (1.0 - smoothstep(0.72, 0.8, u)) * (1.0 - smoothstep(-0.03, 0.015, y));
  base = mix(base, AO.accent.rgb, rear * 0.9);
  base = mix(base, v.tint, stripe);
  let eye = (1.0 - smoothstep(0.016, 0.024, length(vec2f(x - 0.37, y - 0.022)))) * smoothstep(0.4, 0.7, abs(v.ln.z));
  base = mix(base, vec3f(0.01), eye);
  var s: Surf;
  s.base = base;
  s.rough = 0.32; s.metal = 0.0; s.cc = 0.6; s.ccr = 0.12; s.spec = 1.0;
  if (v.fin > 0.5) {
    s.base = mix(v.tint * 0.35, vec3f(0.55, 0.58, 0.6), 0.6);
    s.cc = 0.0; s.rough = 0.5;
  }
  let sh = shadowAt(v.wp, N, v.pos.xy);
  var c = shadeLit(v.wp, N, Vd, s, sh);
  c += v.tint * stripe * 0.35;   // iridescent stripe stays readable in the shade
  return vec4f(fogMix(c, v.wp), 1.0);
}
`;

// ───────────────────────────── palette ─────────────────────────────
const toHex = (rgb) => '#' + rgb.map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')).join('');
const mixHex = (a, b, t) => { const x = E.hexToSrgb(a), y = E.hexToSrgb(b); return toHex(x.map((v, i) => v + (y[i] - v) * t)); };
const shadeHex = (a, k) => toHex(E.hexToSrgb(a).map((v) => v * k));
/** Fill unspecified keys from `sand` and `water`, so a two-key palette retints the tank. */
export function derivePalette(p = {}) {
  const out = { ...AQUARIUM_PALETTE, ...p };
  if (p.sand) {
    if (!p.sandDark) out.sandDark = shadeHex(p.sand, 0.82);
    if (!p.cut) out.cut = shadeHex(p.sand, 0.85);
  }
  if (p.water && !p.shallow) out.shallow = mixHex(p.water, '#FFFFFF', 0.12);
  return out;
}

// ───────────────────────────── createAquarium ─────────────────────────────
/**
 * Build the aquarium diorama into `scene`.
 * opts: palette (partial AQUARIUM_PALETTE), seed, fish (count 0..32, default 22), floor (true), environment (true),
 *       autoUpdate (true), caustics (1.2), shafts (1.0), sway (1.0), absorption (0.18), refraction (0.4), waves (0.0022)
 *       extended (false): the same contents without the block-only parts, for scenes/aquarium-extended.js — no floor,
 *         no sand mesh (top, cut sides, bottom cap: the caller draws the sand from shape.height / sandColor), no water
 *         body / glass (the caller draws the water volume); rocks smooth (rockDetail 4, rockFlat false).
 *       rockDetail (3), rockFlat (true): icosphere detail / flat shading of the rocks (same displacement either way).
 * Returns { update(t, dt), setFishColor(hex), setShafts(v), setCaustics(v), dispose(), items, ready, dims, school,
 *           shape, pal, rocks, stalks }.
 */
export function createAquarium(engine, scene, opts = {}) {
  const pal = derivePalette(opts.palette || {});
  const D = AQUARIUM_DIMS, base = D.base, wl = base + D.level;
  const seed = opts.seed ?? 11;
  const shape = makeShape(seed);
  const items = [];
  const add = (m, mat, tr) => { const it = scene.add(m, mat, tr); items.push(it); return it; };

  const ext = !!opts.extended;
  if (opts.environment !== false) scene.setEnvironment(AQUARIUM_ENV);
  if (opts.floor !== false && !ext) add(E.plane({ width: 240, depth: 240 }), { color: '#0C1A2A', roughness: 0.92, castShadow: false });
  if (!ext) {
    const sand = buildSand(shape, pal);
    add(sand.top, { color: '#FFFFFF', roughness: 0.9 }, { position: [0, base, 0] });
    add(sand.skirt, { color: '#FFFFFF', roughness: 0.92 }, { position: [0, base, 0] });
  }
  const rockDetail = opts.rockDetail ?? (ext ? 4 : 3), rockFlat = opts.rockFlat ?? !ext;

  // rocks (all under the water), kept as spheres for the fish to swim around
  const rockRng = E.makeNoise(seed + 31);
  const rocks = [];
  AQUARIUM_ROCKS.forEach(([x, z, rad, sy, up = 0], i) => {
    const ground = shape.height(x, z) + up, lift = 0.35;
    sy = Math.min(sy, (D.level - 0.07 - ground) / (rad * (1 + lift)));
    const m = E.icosphere({ radius: rad, detail: rockDetail, flat: rockFlat, displace: (v) => 0.2 * rockRng.simplex3(v[0] * 2.1 + i * 3, v[1] * 2.1, v[2] * 2.1) });
    const pos = [x, base + ground + rad * sy * lift, z];
    add(m, { color: pal.rock, roughness: 0.74, clearcoat: 0.12 }, { position: pos, scale: [1.12, sy, 1], rotation: [0.15 * i, i * 1.3, 0.08 * i] });
    rocks.push({ x, z, foot: rad * 1.1, c: pos, r: rad * Math.max(1.12, sy) * 1.05 });
  });
  // pebbles near the rocks and scattered over the sand
  {
    const rng = E.makeNoise(seed + 5).rand, list = [], pc = E.hexToSrgb(pal.pebble);
    for (let k = 0; k < 70; k++) {
      let x, z;
      if (k < 40) { const rk = rocks[k % rocks.length], a = rng() * Math.PI * 2, d = rk.foot * (0.95 + 0.5 * rng()); x = rk.x + Math.cos(a) * d; z = rk.z + Math.sin(a) * d; }
      else { x = (rng() * 2 - 1) * 1.0; z = (rng() * 2 - 1) * 1.0; }
      if (rrSdf(x, z, D.slab.width / 2 - 0.05, D.slab.depth / 2 - 0.05, D.slab.radius) > 0) continue;
      const rr = 0.01 + 0.018 * rng(), j = k;
      const m = E.icosphere({ radius: rr, detail: 1, displace: (v) => 0.12 * rockRng.simplex3(v[0] * 3 + j, v[1] * 3, v[2] * 3) });
      const tone = 0.7 + 0.5 * rng();
      E.paintMesh(m, toHex(pc.map((c) => c * tone)));
      list.push(E.transformMesh(m, E.mat4.trs([x, base + shape.height(x, z) + rr * 0.2, z], [rng(), rng() * 6, rng()], [1, 0.55, 1])));
    }
    if (list.length) add(E.mergeMeshes(list), { color: '#FFFFFF', roughness: 0.6, clearcoat: 0.2 });
  }

  const plants = buildPlants(shape, pal, rocks, seed);
  const fishMesh = buildFishMesh();
  const wat = ext ? null : buildWater();

  // ── school (boids) ──
  const nFish = Math.max(0, Math.min(MAX_FISH, Math.round(opts.fish ?? 22)));
  const rng = E.makeNoise(seed + 13).rand, wn = E.makeNoise(seed + 19);
  const hwB = D.slab.width / 2 - 0.3, hdB = D.slab.depth / 2 - 0.3, rB = D.slab.radius;
  const yLo = (x, z) => base + shape.height(x, z) + 0.12, yHi = wl - 0.14;
  const fish = [];
  for (let i = 0; i < nFish; i++) {
    const a = rng() * Math.PI * 2;
    fish.push({
      p: [0.25 + (rng() - 0.5) * 0.5, base + 1.0 + (rng() - 0.5) * 0.3, 0.3 + (rng() - 0.5) * 0.5],
      v: [Math.cos(a) * 0.15, 0, Math.sin(a) * 0.15], h: [Math.cos(a), 0, Math.sin(a)],
      ph: rng() * 6.28, s: 0.19 + 0.04 * rng(), tone: 0.88 + 0.24 * rng(),
    });
  }
  const school = { fish, speed: [0.12, 0.3] };
  const stepBoids = (t, dt) => {
    const R2 = 0.45 * 0.45, SEP = 0.2;
    // the school's goal drifts round the tank and slowly up and down through the middle of the cube
    const goal = [Math.cos(t * 0.11) * 0.42, base + 1.05 + 0.42 * Math.sin(t * 0.07 + 1.0), Math.sin(t * 0.11) * 0.36];
    for (let i = 0; i < fish.length; i++) {
      const f = fish[i], p = f.p;
      const ali = [0, 0, 0], coh = [0, 0, 0], sep = [0, 0, 0];
      let cnt = 0;
      for (let j = 0; j < fish.length; j++) {
        if (j === i) continue;
        const q = fish[j].p, dx = p[0] - q[0], dy = p[1] - q[1], dz = p[2] - q[2], d2 = dx * dx + dy * dy + dz * dz;
        if (d2 > R2) continue;
        cnt++;
        ali[0] += fish[j].v[0]; ali[1] += fish[j].v[1]; ali[2] += fish[j].v[2];
        coh[0] += q[0]; coh[1] += q[1]; coh[2] += q[2];
        if (d2 < SEP * SEP) { const k = 1 / Math.max(d2, 1e-4) * 0.011; sep[0] += dx * k; sep[1] += dy * k; sep[2] += dz * k; }
      }
      const acc = [0, 0, 0];
      if (cnt) {
        for (let c = 0; c < 3; c++) acc[c] += (ali[c] / cnt - f.v[c]) * 1.1 + (coh[c] / cnt - p[c]) * 0.8;
      }
      for (let c = 0; c < 3; c++) acc[c] += sep[c] * 2.2 + (goal[c] - p[c]) * 0.22;
      // wander
      acc[0] += 0.06 * wn.simplex3(i * 7.1, t * 0.35, 0); acc[2] += 0.06 * wn.simplex3(i * 7.1, t * 0.35, 5); acc[1] += 0.02 * wn.simplex3(i * 7.1, t * 0.3, 9);
      // glass walls
      const sd = rrSdf(p[0], p[2], hwB, hdB, rB);
      if (sd > -0.15) { const k = (sd + 0.15) / 0.15 * 1.6, l = Math.hypot(p[0], p[2]) || 1; acc[0] -= p[0] / l * k; acc[2] -= p[2] / l * k; }
      // sand and surface
      const lo = yLo(p[0], p[2]);
      if (p[1] < lo + 0.06) acc[1] += (lo + 0.06 - p[1]) * 18;
      if (p[1] > yHi - 0.06) acc[1] -= (p[1] - yHi + 0.06) * 18;
      // rocks
      for (const rk of rocks) {
        const dx = p[0] - rk.c[0], dy = p[1] - rk.c[1], dz = p[2] - rk.c[2], d = Math.hypot(dx, dy, dz) || 1, m = rk.r + 0.14;
        if (d < m) { const k = (m - d) * 14 / d; acc[0] += dx * k; acc[1] += dy * k * 0.5; acc[2] += dz * k; }
      }
      // kelp holdfasts
      for (const [kx, kz] of plants.stalks) {
        const dx = p[0] - kx, dz = p[2] - kz, d = Math.hypot(dx, dz) || 1;
        if (d < 0.13) { const k = (0.13 - d) * 10 / d; acc[0] += dx * k; acc[2] += dz * k; }
      }
      f.a = acc;
    }
    for (const f of fish) {
      const v = f.v, p = f.p;
      for (let c = 0; c < 3; c++) v[c] += f.a[c] * dt;
      let sp = Math.hypot(v[0], v[1], v[2]) || 1e-3;
      const lim = Math.max(school.speed[0], Math.min(school.speed[1], sp));
      for (let c = 0; c < 3; c++) v[c] *= lim / sp;
      sp = lim;
      const vyMax = 0.35 * sp; if (Math.abs(v[1]) > vyMax) v[1] = Math.sign(v[1]) * vyMax;
      for (let c = 0; c < 3; c++) p[c] += v[c] * dt;
      // hard limits: stay inside the glass, above the sand, below the surface
      const sd = rrSdf(p[0], p[2], hwB + 0.1, hdB + 0.1, rB);
      if (sd > 0) { const l = Math.hypot(p[0], p[2]) || 1; p[0] -= p[0] / l * sd; p[2] -= p[2] / l * sd; }
      p[1] = Math.max(yLo(p[0], p[2]), Math.min(yHi, p[1]));
      // smooth heading (no jitter), tail beat follows speed
      const k = 1 - Math.exp(-dt * 6), hv = V.norm([v[0], v[1], v[2]]);
      f.h = V.norm([f.h[0] + (hv[0] - f.h[0]) * k, f.h[1] + (hv[1] - f.h[1]) * k, f.h[2] + (hv[2] - f.h[2]) * k]);
      f.ph += dt * (7 + sp * 45);
    }
  };

  // ── GPU resources ──
  const dev = engine.device;
  const S = GPUShaderStage;
  const wBuf = dev.createBuffer({ label: 'aquarium-water', size: 96, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const oFloats = 8 + MAX_FISH * 12;
  const oData = new Float32Array(oFloats);
  const oBuf = dev.createBuffer({ label: 'aquarium-life', size: oFloats * 4, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const fx = { caustics: opts.caustics ?? 1.2, shafts: opts.shafts ?? 1.0, sway: opts.sway ?? 1.0 };
  let stripe = E.color(pal.fish);
  const writeWater = () => {
    const deep = E.color(pal.water), shal = E.color(pal.shallow), gl = E.color(pal.glass);
    dev.queue.writeBuffer(wBuf, 0, new Float32Array([
      D.slab.width / 2, D.slab.depth / 2, D.slab.radius, base + D.rim,
      0, base, 0, wl,
      deep[0], deep[1], deep[2], opts.absorption ?? 0.18,
      shal[0], shal[1], shal[2], opts.refraction ?? 0.4,
      fx.caustics, fx.shafts, opts.waves ?? 0.0022, 1.0,
      gl[0], gl[1], gl[2], 0.06,
    ]));
  };
  const writeLife = () => {
    const ac = E.color(pal.accent);
    oData.set([fish.length, 0.07, 0.24 * fx.sway, 1.0, ac[0], ac[1], ac[2], 0], 0);
    fish.forEach((f, i) => {
      const o = 8 + i * 12;
      oData.set([f.p[0], f.p[1], f.p[2], f.s, f.h[0], f.h[1], f.h[2], f.ph,
        stripe[0] * f.tone, stripe[1] * f.tone, stripe[2] * f.tone, Math.hypot(...f.v)], o);
    });
    dev.queue.writeBuffer(oBuf, 0, oData);
  };
  writeWater(); writeLife();

  const wLayout = dev.createBindGroupLayout({ label: 'aquarium-water', entries: [{ binding: 0, visibility: S.VERTEX | S.FRAGMENT, buffer: { type: 'uniform' } }] });
  const oLayout = dev.createBindGroupLayout({ label: 'aquarium-life', entries: [{ binding: 0, visibility: S.VERTEX | S.FRAGMENT, buffer: { type: 'uniform' } }] });
  const wBG = dev.createBindGroup({ layout: wLayout, entries: [{ binding: 0, resource: { buffer: wBuf } }] });
  const oBG = dev.createBindGroup({ layout: oLayout, entries: [{ binding: 0, resource: { buffer: oBuf } }] });

  let pipes = null, disposed = false;
  const report = (m) => { E.gpuErrors.push('aquarium: ' + m); console.error('[aquarium] ' + m); };
  const compile = async (label, code) => {
    const mod = dev.createShaderModule({ label, code });
    const info = await mod.getCompilationInfo();
    let bad = false;
    for (const m of info.messages) { const s = `${label} wgsl ${m.type} L${m.lineNum}:${m.linePos} ${m.message}`; if (m.type === 'error') { bad = true; report(s); } else console.warn('[aquarium] ' + s); }
    return bad ? null : mod;
  };
  const ready = (async () => {
    const [mW, mO] = await Promise.all([
      compile('aquarium-water', E.WGSL.frame + E.WGSL.trans + WATER_WGSL),
      compile('aquarium-life', E.WGSL.frame + LIFE_WGSL),
    ]);
    if (!mW || !mO) return false;
    const color = engine.formats.color, ms = { count: engine.formats.sampleCount }, depth = engine.formats.depth;
    const vbuf = [E.VERTEX_LAYOUT];
    const tLayout = dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.frame, wLayout, engine.layouts.trans] });
    const oPLayout = dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.frame, oLayout] });
    const premul = { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' }, alpha: { srcFactor: 'zero', dstFactor: 'one', operation: 'add' } };
    const tDepth = { format: depth, depthWriteEnabled: false, depthCompare: 'less' };
    const oDepth = { format: depth, depthWriteEnabled: true, depthCompare: 'less' };
    dev.pushErrorScope('validation');
    let out = null;
    try {
      const [water, glassBack, glassFront, kelp, fishP] = await Promise.all([
        dev.createRenderPipelineAsync({ label: 'aquarium-water', layout: tLayout,
          vertex: { module: mW, entryPoint: 'vs_water', buffers: vbuf }, fragment: { module: mW, entryPoint: 'fs_water', targets: [{ format: color }] },
          primitive: { cullMode: 'back' }, depthStencil: tDepth, multisample: ms }),
        dev.createRenderPipelineAsync({ label: 'aquarium-glass-back', layout: tLayout,
          vertex: { module: mW, entryPoint: 'vs_glass', buffers: vbuf }, fragment: { module: mW, entryPoint: 'fs_glass', targets: [{ format: color, blend: premul }] },
          primitive: { cullMode: 'front' }, depthStencil: tDepth, multisample: ms }),
        dev.createRenderPipelineAsync({ label: 'aquarium-glass-front', layout: tLayout,
          vertex: { module: mW, entryPoint: 'vs_glass', buffers: vbuf }, fragment: { module: mW, entryPoint: 'fs_glass', targets: [{ format: color, blend: premul }] },
          primitive: { cullMode: 'back' }, depthStencil: tDepth, multisample: ms }),
        dev.createRenderPipelineAsync({ label: 'aquarium-kelp', layout: oPLayout,
          vertex: { module: mO, entryPoint: 'vs_kelp', buffers: vbuf }, fragment: { module: mO, entryPoint: 'fs_kelp', targets: [{ format: color }] },
          primitive: { cullMode: 'none' }, depthStencil: oDepth, multisample: ms }),
        dev.createRenderPipelineAsync({ label: 'aquarium-fish', layout: oPLayout,
          vertex: { module: mO, entryPoint: 'vs_fish', buffers: vbuf }, fragment: { module: mO, entryPoint: 'fs_fish', targets: [{ format: color }] },
          primitive: { cullMode: 'none' }, depthStencil: oDepth, multisample: ms }),
      ]);
      out = { water, glassBack, glassFront, kelp, fish: fishP };
    } catch (e) { report('pipeline ' + (e.message || e)); }
    const err = await dev.popErrorScope();
    if (err) { report('pipeline ' + err.message); return false; }
    if (!out || disposed) return false;
    pipes = out; scene.changed();
    return true;
  })();

  const draw = (p, mesh, inst = 1) => { const g = engine.upload(mesh); p.setVertexBuffer(0, g.vb); p.setIndexBuffer(g.ib, 'uint32'); p.drawIndexed(g.count, inst); };
  const prevOpaque = scene.onOpaque;
  const onOpaque = (ctx) => {
    if (prevOpaque) prevOpaque(ctx);
    if (!pipes || disposed) return;
    const p = ctx.pass;
    p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, oBG);
    if (plants.mesh.indices.length) { p.setPipeline(pipes.kelp); draw(p, plants.mesh); }
    if (fish.length) { p.setPipeline(pipes.fish); draw(p, fishMesh, fish.length); }
  };
  const prevTrans = scene.onTransparent;
  const onTransparent = (ctx) => {
    if (prevTrans) prevTrans(ctx);
    if (!pipes || disposed || !wat) return;
    const p = ctx.pass;
    p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, wBG); p.setBindGroup(2, ctx.bindGroups.trans);
    p.setPipeline(pipes.water); draw(p, wat.water);
    if (wat.rim) { p.setPipeline(pipes.glassBack); draw(p, wat.rim); p.setPipeline(pipes.glassFront); draw(p, wat.rim); }
  };
  scene.onOpaque = onOpaque;
  scene.onTransparent = onTransparent;

  // ── per-frame ──
  let lastT = null;
  const update = (t, dt) => {
    if (disposed || t === lastT) return;   // safe if wired both automatically and by hand
    if (dt == null) dt = lastT == null ? 1 / 60 : t - lastT;
    lastT = t;
    let rem = Math.min(Math.max(dt, 0), 0.1);
    while (rem > 1e-6) { const h = Math.min(rem, 1 / 60); stepBoids(t, h); rem -= h; }
    writeLife();
  };
  const prevUpdate = scene.update;
  if (opts.autoUpdate !== false) scene.update = (t, dt) => { if (prevUpdate) prevUpdate(t, dt); update(t, dt); };

  const setFishColor = (hex) => { pal.fish = hex; stripe = E.color(hex); writeLife(); scene.changed(); };
  const setShafts = (v) => { fx.shafts = Math.max(0, +v || 0); writeWater(); scene.changed(); };
  const setCaustics = (v) => { fx.caustics = Math.max(0, +v || 0); writeWater(); scene.changed(); };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    for (const it of items) scene.remove(it);
    if (scene.onOpaque === onOpaque) scene.onOpaque = prevOpaque || null;
    if (scene.onTransparent === onTransparent) scene.onTransparent = prevTrans || null;
    if (opts.autoUpdate !== false) scene.update = prevUpdate || null;
    wBuf.destroy(); oBuf.destroy();
    scene.changed();
  };

  return { update, setFishColor, setShafts, setCaustics, dispose, items, ready, dims: D, school, shape, pal, rocks, stalks: plants.stalks };
}

/** Internals for offline checks (no GPU needed). */
export const _aquariumInternal = { makeShape, buildSand, buildWater, buildPlants, buildFishMesh, addBlade, WATER_WGSL, LIFE_WGSL, MAX_FISH };
/** Shared with the wide (full-screen) aquarium: geometry helpers and the boid school's tuning. */
export const _aquariumParts = { sm, cl, mix3, rrSdf, rawMesh, orient, buildFishMesh, AQ_NOISE_WGSL, MAX_FISH };
