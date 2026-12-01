// Civilight 3D prototype — biome preset "크리스탈 동굴" (crystal cave).
// A full-height rounded-square CUBE (2.3 × 2.3 × 2.3, same footprint as coast.js, no plinth) that is OPEN ON ALL SIDES:
// a rock slab floor (the cube's bottom) and a rock slab ceiling (the cube's top), with the cave air between them
// visible from every direction. Irregular natural pillars (flowstone columns, flared where they meet the slabs) hold
// the ceiling up; stalactites hang from the ceiling, stalagmites rise from the floor. Faceted translucent crystals
// grow from the floor, the ceiling and the pillars (engine transmissive material with dispersion, inner scatter and a
// faint emissive core: a gentle inner glow, not neon). Shadow-less point lights at the main clusters light the slabs
// and the pillars; a small still, clear pool on the floor mirrors the nearby crystals.
//
// Geometry: three heightfields over the footprint — the floor top f(x, z) (faces up), the ceiling underside c(x, z)
// (faces down) and the cube top T(x, z) (faces up). The side skirt is two strips per ring point: 0..f and c..T.
//
// The pool is drawn through the engine's transparent hook (screen-space refraction, Beer-Lambert absorption, caustics,
// an analytic mirror image of nearby crystals). Crystals are transmissive, so a depth-only pass of their back faces
// (scene.onOpaque) puts them in depth so the pool never paints over a crystal in front of it.
//
//   import { createCrystalCave } from './scenes/crystal-cave.js';
//   const cave = createCrystalCave(engine, scene, { palette: { crystal: '#7FD8FF', accent: '#B898FF' } });
//   cave.setCrystalColor('#FFB86B');           // main crystals (accent optional as 2nd arg)
//   cave.dispose();
//
// createCrystalCave wires scene.update (chained) unless opts.autoUpdate === false; then call cave.update(t, dt) yourself.
// The glow breathing and the pool's ripples only animate while the viewport renders (engine.focus(vp)).

import * as E from '../engine.js';
import { COAST_DIMS } from './coast.js';

const V = E.vec3;

// ───────────────────────────── layout (world units) ─────────────────────────────
export const CAVE_DIMS = {
  slab: COAST_DIMS.slab,   // same rounded-square footprint as the coast card (2.3 square)
  base: COAST_DIMS.base,   // world y of the cube bottom
  height: 2.3,             // full cube: height = width = depth
  floor: 0.34,             // mean floor-slab top above the cube bottom
  ceil: 1.86,              // mean ceiling-slab underside
  top: 2.3,                // cube top
  level: 0.315,            // still pool surface above the cube bottom
  poolDepth: 0.1,          // deepest pool bed below the floor
  pool: { x: 0.3, z: 0.42, r: 0.24 },
  n: 150,                  // grid cells per side
};

// pillars: x, z, waist radius, twist phase. Full columns joining floor and ceiling, placed irregularly
export const CAVE_PILLARS = [
  [-0.5, -0.42, 0.15, 0.3],
  [0.62, -0.5, 0.1, 1.7],
  [-0.58, 0.5, 0.095, 2.9],
  [0.18, -0.02, 0.07, 4.1],
];

export const CAVE_PALETTE = {
  crystal: '#7FD8FF',   // main crystal colour (ice cyan)
  accent: '#B898FF',    // accent crystals (violet)
  water: '#2E86BE',     // colour light keeps after ~1 unit of pool water: clear, cold blue
  shallow: '#3C8FC0',   // faint in-scatter tint (kept low: never milky)
  top: '#66625C', moss: '#4C5838',          // cube top (ground above the cave)
  ceil: '#4A4650', floor: '#4E4A47', wet: '#3B3735',
  bed: '#5F6163', deepBed: '#26404F',
  druse: '#8E97A8',     // pale crystalline crust speckled over the cave surfaces
  flow: '#6A625B',      // flowstone on pillars, stalactites, stalagmites
  cut: '#68625B',       // plain clean cut on the sides
  rock: '#55505A',      // rubble
};

export const CAVE_ENV = {
  skyTop: '#07101E', skyHorizon: '#222C40', ground: '#070A10',
  sunDir: [0.4, 0.86, 0.3], sunIntensity: 2.6, sunColor: '#EEF0FA', fog: 0.02, fogColor: '#111A2A',
};

// crystal clusters. at: 'floor' | 'ceil' (x, z) or 'pillar' (index p, angle a in radians, height u 0..1 along the pillar).
// count, min length, max length, radius scale, colour key, spread, light intensity (0 = no own light)
export const CAVE_CLUSTERS = [
  { at: 'floor', x: -0.1, z: -0.62, count: 8, lmin: 0.12, lmax: 0.32, rs: 1.0, key: 'crystal', spread: 0.5, li: 0.8 },
  { at: 'floor', x: 0.7, z: 0.1, count: 6, lmin: 0.09, lmax: 0.24, rs: 0.9, key: 'crystal', spread: 0.55, li: 0.55 },
  { at: 'floor', x: -0.62, z: 0.02, count: 6, lmin: 0.08, lmax: 0.22, rs: 0.85, key: 'accent', spread: 0.55, li: 0.5 },
  { at: 'floor', x: -0.05, z: 0.68, count: 4, lmin: 0.06, lmax: 0.15, rs: 0.7, key: 'crystal', spread: 0.5, li: 0 },
  { at: 'floor', x: 0.62, z: 0.72, count: 3, lmin: 0.05, lmax: 0.11, rs: 0.6, key: 'accent', spread: 0.5, li: 0 },
  // ceiling: clusters hang from the lip of the slab on every side (seen from outside) and from the vault
  { at: 'ceil', x: 0.88, z: 0.28, count: 7, lmin: 0.1, lmax: 0.28, rs: 0.95, key: 'crystal', spread: 0.5, li: 0.6 },
  { at: 'ceil', x: 0.24, z: 0.9, count: 6, lmin: 0.09, lmax: 0.24, rs: 0.9, key: 'accent', spread: 0.5, li: 0.45 },
  { at: 'ceil', x: 0.9, z: -0.52, count: 5, lmin: 0.07, lmax: 0.19, rs: 0.8, key: 'crystal', spread: 0.5, li: 0 },
  { at: 'ceil', x: -0.56, z: 0.9, count: 5, lmin: 0.07, lmax: 0.19, rs: 0.8, key: 'crystal', spread: 0.5, li: 0 },
  { at: 'ceil', x: -0.9, z: -0.3, count: 5, lmin: 0.07, lmax: 0.18, rs: 0.8, key: 'accent', spread: 0.5, li: 0 },
  { at: 'ceil', x: -0.1, z: -0.88, count: 5, lmin: 0.07, lmax: 0.18, rs: 0.8, key: 'crystal', spread: 0.5, li: 0 },
  { at: 'ceil', x: -0.12, z: 0.1, count: 6, lmin: 0.08, lmax: 0.22, rs: 0.85, key: 'crystal', spread: 0.5, li: 0 },
  { at: 'pillar', p: 0, a: 0.9, u: 0.42, count: 6, lmin: 0.07, lmax: 0.18, rs: 0.8, key: 'crystal', spread: 0.5, li: 0.45 },
  { at: 'pillar', p: 0, a: 2.6, u: 0.7, count: 4, lmin: 0.05, lmax: 0.13, rs: 0.7, key: 'accent', spread: 0.5, li: 0 },
  { at: 'pillar', p: 1, a: 1.9, u: 0.55, count: 5, lmin: 0.06, lmax: 0.16, rs: 0.8, key: 'crystal', spread: 0.5, li: 0.35 },
  { at: 'pillar', p: 2, a: 0.2, u: 0.35, count: 6, lmin: 0.06, lmax: 0.17, rs: 0.8, key: 'crystal', spread: 0.5, li: 0.3 },
  { at: 'pillar', p: 3, a: 1.0, u: 0.62, count: 3, lmin: 0.04, lmax: 0.1, rs: 0.6, key: 'accent', spread: 0.5, li: 0 },
];
const MAX_SEG = 32;

// ───────────────────────────── small helpers ─────────────────────────────
const sm = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const cl = (x) => Math.max(0, Math.min(1, x));
const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const toHex = (rgb) => '#' + rgb.map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')).join('');
const mixHex = (a, b, t) => { const x = E.hexToSrgb(a), y = E.hexToSrgb(b); return toHex(x.map((v, i) => v + (y[i] - v) * t)); };

function rrProject(x, z, hw, hd, r) {   // pull a rect-grid point into the rounded rect (corners only)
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
/** Flip triangles so the geometric normal agrees with want(a, b, c) (a direction). */
function orient(P, I, want) {
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    const g = V.cross([P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]]);
    if (V.dot(g, want(I[t], I[t + 1], I[t + 2])) < 0) { const tmp = I[t + 1]; I[t + 1] = I[t + 2]; I[t + 2] = tmp; }
  }
}

// ───────────────────────────── cave shape ─────────────────────────────
function makeShape(seed) {
  const n = E.makeNoise(seed);
  const D = CAVE_DIMS;
  const P = D.pool;
  const poolD = (x, z) => {
    const dx = x - P.x, dz = z - P.z, a = Math.atan2(dz, dx);
    return Math.hypot(dx, dz) / (P.r * (1 + 0.12 * n.fbm2(Math.cos(a) + 9, Math.sin(a) + 9, { octaves: 2 })));
  };
  // flare of the slabs around each pillar foot / head (flowstone skirt), 0..1
  const pillarFlare = (x, z, k) => {
    let s = 0;
    for (const [px, pz, pr] of CAVE_PILLARS) s = Math.max(s, Math.exp(-Math.max(0, Math.hypot(x - px, z - pz) - pr) / (k * (0.6 + pr * 3))));
    return s;
  };
  const floor = (x, z) => {   // y above the cube bottom
    let f = D.floor + 0.035 * n.fbm2(x * 1.6 + 1, z * 1.6, { octaves: 3 }) + 0.012 * n.fbm2(x * 7, z * 7 + 4, { octaves: 2 });
    f += 0.05 * pillarFlare(x, z, 0.12);
    f -= D.poolDepth * sm(1.0, 0.2, poolD(x, z));
    return f;
  };
  const ceil = (x, z) => {
    // lumpy vault: higher in the middle, knobs and hollows, pulled down into flowstone skirts at the pillar heads
    const r2 = (x * x + z * z) / 1.3;
    const k = 0.06 * n.fbm2(x * 2.4 + 11, z * 2.4 - 2, { octaves: 4 }) + 0.018 * n.fbm2(x * 8 - 3, z * 8, { octaves: 2 });
    return D.ceil + 0.1 * (1 - Math.min(1, r2)) + k - 0.08 * pillarFlare(x, z, 0.14);
  };
  const top = (x, z) => D.top - 0.012 + 0.012 * n.fbm2(x * 3.1, z * 3.1 + 7, { octaves: 3 }) + 0.006 * n.fbm2(x * 9, z * 9 + 1, { octaves: 2 });
  const grad = (H, x, z, e = 0.01) => [(H(x + e, z) - H(x - e, z)) / (2 * e), (H(x, z + e) - H(x, z - e)) / (2 * e)];
  const floorN = (x, z, e) => { const [gx, gz] = grad(floor, x, z, e); return V.norm([-gx, 1, -gz]); };
  const ceilN = (x, z, e) => { const [gx, gz] = grad(ceil, x, z, e); return V.norm([gx, -1, gz]); };   // points down into the cave
  // how close to the open sides (0 deep centre .. 1 at the edge): sky light reaches the edges
  const open = (x, z) => sm(0.35, 1.15, Math.max(Math.abs(x), Math.abs(z)));
  // pillar radius at angle a and height y (world, above the cube bottom)
  const pillarR = (i, a, y) => {
    const [px, pz, pr, ph] = CAVE_PILLARS[i];
    const f = floor(px, pz), c = ceil(px, pz);
    const u = cl((y - f) / (c - f));
    const flare = Math.exp(-u / 0.12) * 1.3 + Math.exp(-(1 - u) / 0.14) * 1.5;
    const waist = 1 - 0.18 * Math.sin(Math.PI * u) + 0.1 * n.fbm2(u * 3 + i * 7, 2.3, { octaves: 2 });
    const grooves = 0.1 * Math.sin(a * 7 + ph + 1.2 * n.fbm2(u * 2.5 + i, a, { octaves: 2 })) + 0.08 * n.fbm2(Math.cos(a) * 2 + i * 5, u * 5 + Math.sin(a) * 2, { octaves: 3 });
    return pr * (waist + flare) * (1 + grooves);
  };
  return { floor, ceil, top, floorN, ceilN, poolD, open, pillarR, pillarFlare, noise: n };
}

function buildGrid() {
  const D = CAVE_DIMS, { slab } = D, N = D.n;
  const hw = slab.width / 2, hd = slab.depth / 2, r = slab.radius;
  const dx = slab.width / N, dz = slab.depth / N;
  const gx = [], gz = [];
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
    const [x, z] = rrProject(-hw + i * dx, -hd + j * dz, hw, hd, r); gx.push(x); gz.push(z);
  }
  const ring = [];
  for (let i = 0; i <= N; i++) ring.push(i);
  for (let j = 1; j <= N; j++) ring.push(j * (N + 1) + N);
  for (let i = N - 1; i >= 0; i--) ring.push(N * (N + 1) + i);
  for (let j = N - 1; j >= 1; j--) ring.push(j * (N + 1));
  const I = [];
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const q = j * (N + 1) + i; I.push(q, q + 1, q + N + 2, q, q + N + 2, q + N + 1);
  }
  return { gx, gz, ring, I, hw, hd, r, dx };
}

/** One heightfield surface over the grid: H(x, z), normal(x, z), colour(x, z, y, n) -> linear rgb, facing +1 up / -1 down. */
function surface(G, H, normal, colorFn, facing) {
  const P = [], N = [], U = [], C = [];
  for (let k = 0; k < G.gx.length; k++) {
    const x = G.gx[k], z = G.gz[k], y = H(x, z), nrm = normal(x, z);
    P.push(x, y, z); N.push(...nrm); U.push((x + G.hw) / (2 * G.hw), (z + G.hd) / (2 * G.hd));
    C.push(...colorFn(x, z, y, nrm));
  }
  const I = G.I.slice();
  orient(P, I, () => [0, facing, 0]);
  return rawMesh(P, N, U, C, I);
}

function buildBlock(shape, pal) {
  const D = CAVE_DIMS, G = buildGrid();
  const col = (k) => E.color(pal[k]);
  const e = G.dx * 0.7, nz = shape.noise;
  const topC = col('top'), mossC = col('moss'), ceilC = col('ceil'), floorC = col('floor'), wetC = col('wet');
  const bedC = col('bed'), deepC = col('deepBed'), druseC = col('druse'), crysC = col('crystal'), flowC = col('flow');
  // crystalline crust: pale speckles, a faint crystal tint
  const lining = (c, x, z, amt) => {
    const sp = cl((nz.value2(x * 37 + 3, z * 37) - 0.25) * 2.2) * amt;
    return mix3(mix3(c, druseC, sp * 0.5), mix3(druseC, crysC, 0.35), sp * 0.1);
  };
  const ao = (x, z, kind) => (kind === 'ceil' ? 0.7 : 0.78) + 0.25 * shape.open(x, z);

  const floorCol = (x, z, y, nrm) => {
    const below = D.level - y;
    let c;
    if (below > 0.004) c = mix3(bedC, deepC, cl((below - 0.015) / 0.09));
    else if (below > -0.01) c = wetC;
    else {
      c = mix3(floorC, flowC, shape.pillarFlare(x, z, 0.1) * 0.8);   // flowstone where the floor rises into a pillar foot
      c = lining(c, x, z, 0.22);
    }
    const v = (1 + 0.05 * nz.value2(x * 9, z * 9)) * ao(x, z, 'floor');
    return c.map((t) => t * v);
  };
  const ceilCol = (x, z, y, nrm) => {
    const c = lining(mix3(ceilC, flowC, cl((0.97 + nrm[1]) * 8) * 0.6), x, z, 0.8);   // flowstone where the vault drops into a pillar head
    const v = (1 + 0.08 * nz.value2(x * 19 + 5, z * 19)) * ao(x, z, 'ceil');
    return c.map((t) => t * v);
  };
  const topCol = (x, z, y, nrm) => {
    const mz = cl((nz.fbm2(x * 2.6 + 4, z * 2.6, { octaves: 3 }) - 0.02) * 2.2) * cl((nrm[1] - 0.9) / 0.06);
    const v = 1 + 0.035 * nz.value2(x * 13, z * 13);
    return mix3(topC, mossC, mz * 0.85).map((t) => t * v);
  };
  const fN = (x, z) => shape.floorN(x, z, e), cN = (x, z) => shape.ceilN(x, z, e);
  const tN = (x, z) => { const H = shape.top; return V.norm([-(H(x + e, z) - H(x - e, z)) / (2 * e), 1, -(H(x, z + e) - H(x, z - e)) / (2 * e)]); };
  const floorM = surface(G, shape.floor, fN, floorCol, 1);
  const ceilM = surface(G, shape.ceil, cN, ceilCol, -1);
  const topM = surface(G, shape.top, tN, topCol, 1);

  // sides: a plain clean cut, two strips per ring point (floor slab 0..f and ceiling slab c..T); the air between is open
  const cutC = col('cut');
  const SP = [], SN = [], SU = [], SC = [], SI = [];
  const R = G.ring.length, ROWS = 8, RS = ROWS + 1;
  const strip = (lower) => {
    const s0 = SP.length / 3;
    for (let k = 0; k < R; k++) {
      const q = G.ring[k], x = G.gx[q], z = G.gz[q], nrm = rrNormal(x, z, G.hw, G.hd, G.r);
      const f = shape.floor(x, z), c = shape.ceil(x, z), T = shape.top(x, z);
      for (let j = 0; j <= ROWS; j++) {
        const u = j / ROWS;
        const y = lower ? f * (1 - u) : c + (T - c) * u;
        const g = (0.9 + 0.1 * y / T) * (1 + 0.035 * nz.value2(x * 40 + z * 31, y * 55));
        let cc = cutC.map((v) => v * g);
        // blend into the neighbouring surface colour along the edge
        if (lower) cc = mix3(cc, floorCol(x, z, f, [0, 1, 0]), sm(0.02, 0.0, f - y));
        else {
          cc = mix3(cc, topCol(x, z, T, [0, 1, 0]), sm(0.015, 0.0, T - y));
          cc = mix3(cc, ceilCol(x, z, c, [0, -1, 0]), sm(0.02, 0.0, y - c));
        }
        SP.push(x, y, z); SN.push(...nrm); SU.push(k / R, y / T); SC.push(...cc);
      }
    }
    for (let k = 0; k < R; k++) {
      const a = s0 + k * RS, b = s0 + ((k + 1) % R) * RS;
      for (let j = 0; j < ROWS; j++) SI.push(a + j, a + j + 1, b + j + 1, a + j, b + j + 1, b + j);
    }
  };
  strip(true); strip(false);
  orient(SP, SI, (a, b, c) => [SN[a * 3] + SN[b * 3] + SN[c * 3], 0, SN[a * 3 + 2] + SN[b * 3 + 2] + SN[c * 3 + 2]]);
  const capStart = SP.length / 3, capI = [], capC = cutC.map((v) => v * 0.6);
  SP.push(0, 0, 0); SN.push(0, -1, 0); SU.push(0.5, 0.5); SC.push(...capC);
  for (let k = 0; k < R; k++) { const q = G.ring[k]; SP.push(G.gx[q], 0, G.gz[q]); SN.push(0, -1, 0); SU.push(0, 0); SC.push(...capC); }
  for (let k = 0; k < R; k++) capI.push(capStart, capStart + 1 + k, capStart + 1 + ((k + 1) % R));
  orient(SP, capI, () => [0, -1, 0]);
  SI.push(...capI);
  const skirt = rawMesh(SP, SN, SU, SC, SI);
  return { floor: floorM, ceil: ceilM, top: topM, skirt };
}

/** Pillars: irregular flowstone columns from below the floor to above the ceiling (roots hidden in the slabs). */
function buildPillars(shape, pal) {
  const flowC = E.color(pal.flow), druseC = E.color(pal.druse), nz = shape.noise;
  const out = [];
  CAVE_PILLARS.forEach(([px, pz], i) => {
    const f = shape.floor(px, pz) - 0.06, c = shape.ceil(px, pz) + 0.06;
    const SEG = 40, ROWS = 56;
    const P = [], N = [], U = [], C = [], I = [];
    for (let j = 0; j <= ROWS; j++) {
      const y = f + (c - f) * (j / ROWS);
      for (let k = 0; k <= SEG; k++) {
        const a = (k / SEG) * 6.2831853, r = shape.pillarR(i, a, y);
        const x = px + Math.cos(a) * r, z = pz + Math.sin(a) * r;
        P.push(x, y, z); N.push(Math.cos(a), 0, Math.sin(a)); U.push(k / SEG, j / ROWS);
        // vertical drip streaks, pale crust specks, darker toward the cave centre (less sky)
        const st = 0.85 + 0.15 * nz.value2(a * 6 + i * 13, y * 3);
        const sp = cl((nz.value2(x * 41 + y * 17, z * 41 - y * 9) - 0.3) * 2) * 0.4;
        const v = st * (0.78 + 0.22 * shape.open(px, pz));
        C.push(...mix3(flowC, druseC, sp).map((t) => t * v));
      }
    }
    for (let j = 0; j < ROWS; j++) for (let k = 0; k < SEG; k++) {
      const q = j * (SEG + 1) + k; I.push(q, q + 1, q + SEG + 2, q, q + SEG + 2, q + SEG + 1);
    }
    orient(P, I, (a) => [P[a * 3] - px, 0, P[a * 3 + 2] - pz]);
    const m = rawMesh(P, N, U, C, I);
    E.computeNormals(m);
    out.push(m);
  });
  return E.mergeMeshes(out);
}

/** Pool surface: a flat grid at the still level over the pool's bounding square (world space). */
function buildPoolMesh() {
  const D = CAVE_DIMS, P = D.pool, h = P.r * 1.45, M = 40, y = D.base + D.level;
  const WP = [], WN = [], WU = [], WC = [], WI = [];
  for (let j = 0; j <= M; j++) for (let i = 0; i <= M; i++) {
    WP.push(P.x - h + (2 * h * i) / M, y, P.z - h + (2 * h * j) / M); WN.push(0, 1, 0); WU.push(i / M, j / M); WC.push(1, 1, 1);
  }
  for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) {
    const q = j * (M + 1) + i; WI.push(q, q + 1, q + M + 2, q, q + M + 2, q + M + 1);
  }
  orient(WP, WI, () => [0, 1, 0]);
  return { mesh: rawMesh(WP, WN, WU, WC, WI), half: h };
}

// ───────────────────────────── crystals ─────────────────────────────
/** Faceted crystal along +Y: irregular n-gon prism (base slightly buried) with a pointed termination. Flat normals. */
function crystalMesh(rad, len, tip, sides, rnd) {
  const ring0 = [], ring1 = [], ph = rnd() * 6.283;
  for (let k = 0; k < sides; k++) {
    const a = ph + (k / sides) * 6.283 + (rnd() - 0.5) * 0.25;
    const rr = rad * (0.82 + 0.3 * rnd());
    ring0.push([Math.cos(a) * rr * 0.9, -0.05, Math.sin(a) * rr * 0.9]);
    ring1.push([Math.cos(a) * rr, len, Math.sin(a) * rr]);
  }
  const apex = [(rnd() - 0.5) * rad * 0.5, len + tip, (rnd() - 0.5) * rad * 0.5];
  const bottom = [0, -0.05, 0];
  const tris = [];
  for (let k = 0; k < sides; k++) {
    const k1 = (k + 1) % sides;
    tris.push([ring0[k], ring0[k1], ring1[k1]], [ring0[k], ring1[k1], ring1[k]]);
    tris.push([ring1[k], ring1[k1], apex]);
    tris.push([bottom, ring0[k1], ring0[k]]);
  }
  const inner = [0, len * 0.5, 0];
  const P = [], N = [], U = [], C = [], I = [];
  for (let [a, b, c] of tris) {
    let nn = V.cross(V.sub(b, a), V.sub(c, a));
    const cen = V.scale(V.add(V.add(a, b), c), 1 / 3);
    if (V.dot(nn, V.sub(cen, inner)) < 0) { const t = b; b = c; c = t; nn = V.scale(nn, -1); }
    nn = V.norm(nn);
    const q = P.length / 3;
    for (const p of [a, b, c]) { P.push(...p); N.push(...nn); U.push(0, p[1] / (len + tip)); C.push(1, 1, 1); }
    I.push(q, q + 1, q + 2);
  }
  return rawMesh(P, N, U, C, I);
}
/** Column-major matrix: local +Y -> axis, spin around it, origin at p. Right-handed (det > 0). */
function axisMatrix(p, axis, spin) {
  const a = V.norm(axis);
  const ref = Math.abs(a[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
  let u = V.norm(V.cross(a, ref));
  let w = V.cross(u, a);
  const c = Math.cos(spin), s = Math.sin(spin);
  u = V.add(V.scale(u, c), V.scale(w, s));
  w = V.norm(V.cross(u, a));
  return new Float32Array([u[0], u[1], u[2], 0, a[0], a[1], a[2], 0, w[0], w[1], w[2], 0, p[0], p[1], p[2], 1]);
}

/** Root point (y above the cube bottom) + outward surface normal of a cluster on the floor, ceiling or a pillar. */
function clusterRoot(shape, cfg) {
  if (cfg.at === 'floor') return { p: [cfg.x, shape.floor(cfg.x, cfg.z), cfg.z], n: shape.floorN(cfg.x, cfg.z, 0.03) };
  if (cfg.at === 'ceil') return { p: [cfg.x, shape.ceil(cfg.x, cfg.z), cfg.z], n: shape.ceilN(cfg.x, cfg.z, 0.03) };
  const [px, pz] = CAVE_PILLARS[cfg.p];
  const f = shape.floor(px, pz), c = shape.ceil(px, pz), y = f + (c - f) * cfg.u;
  const r = shape.pillarR(cfg.p, cfg.a, y);
  return { p: [px + Math.cos(cfg.a) * r, y, pz + Math.sin(cfg.a) * r], n: V.norm([Math.cos(cfg.a), 0.25, Math.sin(cfg.a)]) };
}

function buildCrystals(shape, seed) {
  const D = CAVE_DIMS, rng = E.makeNoise(seed + 101), rnd = () => rng.rand();
  const out = [];   // { cluster, key, mesh, core, matrix, base, tip, rad }
  const clusters = [];
  CAVE_CLUSTERS.forEach((cfg, ci) => {
    const { count, lmin, lmax, rs, key, spread, li } = cfg;
    const root = clusterRoot(shape, cfg), up = root.n;
    const t1 = V.norm(V.cross(up, Math.abs(up[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])), t2 = V.cross(t1, up);
    let axSum = [0, 0, 0];
    for (let k = 0; k < count; k++) {
      const ang = rnd() * 6.283, off = k === 0 ? 0 : 0.022 + 0.05 * rnd() * (rs + 0.2);
      const dir = V.add(V.scale(t1, Math.cos(ang) * off), V.scale(t2, Math.sin(ang) * off));
      const p = V.add(V.add([root.p[0], D.base + root.p[1], root.p[2]], dir), V.scale(up, -0.015));
      const outward = off > 0 ? V.norm(dir) : [0, 0, 0];
      const jit = [(rnd() - 0.5) * 0.25, (rnd() - 0.5) * 0.25, (rnd() - 0.5) * 0.25];
      const axis = V.norm(V.add(V.add(up, V.scale(outward, spread * (0.6 + 0.6 * rnd()))), jit));
      const len = (lmax + (lmin - lmax) * (count > 1 ? k / (count - 1) : 0)) * (0.85 + 0.3 * rnd());
      const rad = (0.024 + 0.07 * len) * rs;
      const tip = rad * (1.3 + 0.7 * rnd());
      const mesh = crystalMesh(rad, len, tip, 6, rnd);
      const core = crystalMesh(rad * 0.3, len * 0.72, tip * 0.55, 6, rnd);
      const matrix = axisMatrix(p, axis, rnd() * 6.283);
      out.push({ cluster: ci, key, at: cfg.at, mesh, core, matrix, base: V.add(p, V.scale(axis, 0.03)), tip: V.add(p, V.scale(axis, len + tip)), rad });
      axSum = V.add(axSum, axis);
    }
    const ax = V.norm(axSum);
    const rp = [root.p[0], D.base + root.p[1], root.p[2]];
    clusters.push({ key, intensity: li, light: V.add(rp, V.scale(ax, 0.12)), radius: cfg.count >= 7 ? 1.1 : 0.85 });
  });
  // pool mirror: only the crystals nearest the pool (up to MAX_SEG)
  const P = D.pool;
  const mirror = out.map((c, i) => ({ i, d: Math.hypot((c.base[0] + c.tip[0]) / 2 - P.x, (c.base[2] + c.tip[2]) / 2 - P.z) }))
    .sort((a, b) => a.d - b.d).slice(0, MAX_SEG).map((o) => o.i);
  return { list: out, clusters, mirror };
}

// ───────────────────────────── rock dressing ─────────────────────────────
function buildRocks(shape, seed, pal = CAVE_PALETTE) {
  const D = CAVE_DIMS, rn = E.makeNoise(seed + 57);
  const meshes = [buildPillars(shape, pal)];
  const flowC = E.color(pal.flow), druseC = E.color(pal.druse), rockC = E.color(pal.rock);
  // dripstone: lumpy lathe (stacked rings with noise), wide root, slender tip
  const drip = (h, r, k) => {
    const prof = [[0, -0.06]];
    const S = 9;
    for (let j = 0; j <= S; j++) {
      const u = j / S, w = r * Math.pow(1 - u, 0.85) * (1 + 0.5 * Math.exp(-u / 0.12)) * (1 + 0.12 * rn.value2(k * 7.3, u * 6));
      prof.push([Math.max(w, 0.0015), h * u]);
    }
    prof.push([0, h + 0.004]);
    return E.lathe(prof, { segments: 12 });
  };
  const paint = (m) => E.paintMesh(m, (p) => mix3(flowC, druseC, 0.3 * cl(rn.value2(p[0] * 60, p[1] * 60 + p[2] * 40))).map((v) => v * (0.8 + 0.2 * shape.open(p[0], p[2]))));
  // stalactites hanging from the ceiling (root buried in the ceiling); several pair with a stalagmite below
  const tites = [[-0.2, 0.62, 0.32, 0.04], [0.42, 0.32, 0.22, 0.032], [0.9, -0.1, 0.24, 0.034], [0.62, 0.92, 0.2, 0.03], [-0.3, 0.94, 0.16, 0.026], [0.93, 0.7, 0.14, 0.024], [-0.78, -0.2, 0.26, 0.036], [0.82, 0.48, 0.18, 0.028], [-0.32, -0.84, 0.2, 0.03],
    [0.36, -0.78, 0.15, 0.026], [0.86, -0.82, 0.12, 0.022], [-0.86, 0.86, 0.14, 0.024], [0.05, -0.36, 0.12, 0.024], [-0.46, 0.18, 0.1, 0.02],
    [0.62, 0.86, 0.09, 0.018], [-0.02, 0.92, 0.11, 0.02], [0.96, 0.1, 0.1, 0.02], [0.3, 0.06, 0.08, 0.018]];
  tites.forEach(([x, z, h, r], k) => meshes.push(paint(E.transformMesh(drip(h + 0.06, r, k), E.mat4.trs([x, D.base + shape.ceil(x, z) + 0.06, z], [Math.PI, k * 0.7, 0], [1, 1, 1])))));
  // stalagmites on the floor (the first ones stand under stalactites, growing toward each other)
  const mites = [[-0.2, 0.62, 0.24, 0.055], [-0.78, -0.2, 0.18, 0.05], [0.82, 0.48, 0.12, 0.04], [0.36, -0.78, 0.2, 0.045],
    [0.95, -0.35, 0.1, 0.035], [-0.9, 0.3, 0.09, 0.032], [0.12, 0.92, 0.07, 0.03], [-0.92, -0.86, 0.08, 0.03]];
  mites.forEach(([x, z, h, r], k) => meshes.push(paint(E.transformMesh(drip(h + 0.06, r, k + 30), E.mat4.trs([x, D.base + shape.floor(x, z) - 0.06, z], [0, k * 0.9, 0], [1, 1, 1])))));
  // rubble
  [[0.0, 0.12, 0.034], [0.5, 0.28, 0.03], [-0.28, 0.9, 0.026], [0.3, -0.42, 0.036], [-0.84, -0.5, 0.03], [0.82, 0.86, 0.024], [-0.4, -0.05, 0.028]]
    .forEach(([x, z, r], i) => {
      const m = E.icosphere({ radius: r, detail: 1, flat: true, displace: (v) => 0.25 * rn.simplex3(v[0] * 2 + i * 3, v[1] * 2, v[2] * 2) });
      meshes.push(E.paintMesh(E.transformMesh(m, E.mat4.trs([x, D.base + shape.floor(x, z) + r * 0.35, z], [0.3 * i, i * 1.1, 0.2], [1.1, 0.75, 1])), (p) => mix3(rockC, druseC, 0.2 * cl(rn.value2(p[0] * 50, p[2] * 50)))));
    });
  return E.mergeMeshes(meshes);
}

// ───────────────────────────── pool shader ─────────────────────────────
const POOL_WGSL = /* wgsl */`
struct CvPool {
  geo: vec4f,    // centre x, centre z, half size, water level y (world)
  deep: vec4f,   // colour kept after 1 unit of water (linear), absorption scale
  tint: vec4f,   // in-scatter tint (linear), refraction strength
  misc: vec4f,   // caustic strength, ripple slope, crystal count, mirror strength
  segA: array<vec4f, 32>,   // crystal base xyz, radius
  segB: array<vec4f, 32>,   // crystal tip xyz, 0
  segC: array<vec4f, 32>,   // linear glow colour, 0
};
@group(1) @binding(0) var<uniform> CV: CvPool;

fn cvHash(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453); }
fn cvHash2(p: vec2f) -> vec2f {
  let q = vec2f(dot(p, vec2f(127.1, 311.7)), dot(p, vec2f(269.5, 183.3)));
  return fract(sin(q) * 43758.5453);
}
fn cvNoise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (vec2f(3.0) - 2.0 * f);
  let a = mix(cvHash(i), cvHash(i + vec2f(1.0, 0.0)), u.x);
  let b = mix(cvHash(i + vec2f(0.0, 1.0)), cvHash(i + vec2f(1.0, 1.0)), u.x);
  return mix(a, b, u.y);
}
fn cvEdge(p: vec2f, t: f32) -> f32 {
  let ip = floor(p);
  let fp = fract(p);
  var d1 = 8.0;
  var d2 = 8.0;
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) {
      let g = vec2f(f32(i), f32(j));
      let hh = cvHash2(ip + g);
      let o = vec2f(0.5) + 0.42 * sin(vec2f(t) * (vec2f(0.6) + 0.5 * hh.yx) + 6.2831853 * hh);
      let d = length(g + o - fp);
      if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) { d2 = d; }
    }
  }
  return d2 - d1;
}
fn cvCaustic(p: vec2f, t: f32) -> f32 {
  let a = cvEdge(p * 9.0, t * 0.5);
  let b = cvEdge(p * 12.5 + vec2f(3.1, 1.7), t * 0.7);
  return exp(-a * 9.0) * 0.6 + exp(-b * 11.0) * 0.4;
}
// closest approach of the ray o + r*s (s >= 0, r unit) to the segment a..b: (distance, s)
fn cvRaySeg(o: vec3f, r: vec3f, a: vec3f, b: vec3f) -> vec2f {
  let ab = b - a;
  let w = o - a;
  let bb = dot(r, ab);
  let cc = max(dot(ab, ab), 1e-8);
  let dd = dot(r, w);
  let ee = dot(ab, w);
  let den = max(cc - bb * bb, 1e-6);
  let u0 = clamp((ee - bb * dd) / den, 0.0, 1.0);
  let s = max(bb * u0 - dd, 0.0);
  let u = clamp((ee + bb * s) / cc, 0.0, 1.0);
  let q = o + r * s - (a + ab * u);
  return vec2f(length(q), s);
}

struct CvOut {
  @builtin(position) pos: vec4f,
  @location(0) wp: vec3f,
};
@vertex fn cv_vs(@location(0) p: vec3f) -> CvOut {
  var o: CvOut;
  o.wp = p;
  o.pos = F.viewProj * vec4f(p, 1.0);
  return o;
}

@fragment fn cv_fs(v: CvOut) -> @location(0) vec4f {
  let t = F.camPos.w;
  let fc = v.pos.xy;
  let vpMax = F.viewport.xy - vec2f(1.0);
  let uv = fc * F.viewport.zw;
  let aspect = F.viewport.x * F.viewport.w;
  let lvl = CV.geo.w;

  // floor point straight behind this pixel: discard where the bed is above the water (shore edge)
  let d0 = opaqueDepthAt(fc);
  let h0 = F.invViewProj * vec4f(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0, d0, 1.0);
  let fp0 = h0.xyz / h0.w;
  let gap = lvl - fp0.y;
  if (gap <= 0.0) { discard; }

  // still surface: faint, slow capillary ripples only
  let rp = v.wp.xz * 38.0;
  let g = vec2f(cvNoise(rp + vec2f(t * 0.25, t * 0.11)), cvNoise(rp * 1.37 + vec2f(4.1 - t * 0.09, 2.3 + t * 0.21))) - vec2f(0.5);
  let N = normalize(vec3f(-g.x * CV.misc.y, 1.0, -g.y * CV.misc.y));
  let Vd = normalize(F.camPos.xyz - v.wp);
  let nv = clamp(dot(N, Vd), 1e-3, 1.0);

  // screen-space refraction (falls back when the refracted sample lies in front of the water)
  let surfD = linDepth(v.pos.z);
  let thick0 = max(linDepth(d0) - surfD, 0.0);
  let Nv = (F.view * vec4f(N, 0.0)).xyz;
  let kref = CV.tint.w * 0.05 * sat(thick0 * 3.0);
  var ruv = uv + vec2f(-Nv.x / aspect, Nv.y) * kref;
  var dr = opaqueDepthAt(clamp(ruv * F.viewport.xy, vec2f(0.0), vpMax));
  if (linDepth(dr) < surfD) { ruv = uv; dr = d0; }
  let hp = F.invViewProj * vec4f(ruv.x * 2.0 - 1.0, 1.0 - ruv.y * 2.0, dr, 1.0);
  var fp = hp.xyz / hp.w;
  if (fp.y > lvl) { ruv = uv; fp = fp0; }
  var bg = sampleOpaque(ruv);

  // caustics on the bed: sun (where the key light reaches) and the crystals' own light
  let dv = lvl - fp.y;
  if (dv > 0.0) {
    let L0 = normalize(F.sunDir.xyz);
    let cp = fp.xz + L0.xz * dv * 0.6;
    let ca = cvCaustic(cp, t) * exp(-dv * 4.0) * smoothstep(0.0, 0.02, dv);
    let lit = shadowAt(fp, vec3f(0.0, 1.0, 0.0), fc);
    var ws: Surf;
    ws.base = vec3f(1.0); ws.rough = 1.0; ws.metal = 0.0; ws.cc = 0.0; ws.ccr = 0.0; ws.spec = 0.0;
    let glowL = localLights(fp, vec3f(0.0, 1.0, 0.0), vec3f(0.0, 1.0, 0.0), ws);
    bg = bg * (1.0 + ca * CV.misc.x * lit * sat(L0.y) * 0.7) + glowL * (ca * CV.misc.x * 0.08);
  }

  // Beer-Lambert absorption along the path + a small tinted in-scatter (cold blue, never milky)
  let pathL = min(distance(v.wp, fp), 2.0);
  let sigma = -log(max(CV.deep.rgb, vec3f(0.002))) * CV.deep.w;
  let T = exp(-sigma * pathL);
  let sh = shadowAt(v.wp, N, fc);
  let scat = CV.tint.rgb * CV.deep.rgb * (irradiance(vec3f(0.0, 1.0, 0.0)) * 0.12 + F.sunColor.rgb * 0.02 * mix(0.4, 1.0, sh));
  let body = bg * T + scat * (vec3f(1.0) - T);

  // reflection: sky (partly shut out by the rim) + a mirror image of every crystal
  let f0 = 0.02;
  let fr = f0 + (1.0 - f0) * pow(1.0 - nv, 5.0);
  let R = reflect(-Vd, N);
  var refl = envColor(R, 0.05, 1.0) * F.ambient.w * 0.12;   // the ceiling shuts out most of the sky
  let cnt = i32(CV.misc.z);
  for (var i = 0; i < 32; i++) {
    if (i >= cnt) { break; }
    let A = CV.segA[i];
    let hit = cvRaySeg(v.wp, R, A.xyz, CV.segB[i].xyz);
    if (hit.y <= 0.0) { continue; }
    let rr = max(A.w, 1e-3);
    // taper toward the tip like the crystal itself, so the mirror image reads as a shard, not a round blob
    let u = sat(dot(v.wp + R * hit.y - A.xyz, CV.segB[i].xyz - A.xyz) / max(dot(CV.segB[i].xyz - A.xyz, CV.segB[i].xyz - A.xyz), 1e-6));
    let rw = rr * mix(0.75, 0.25, u * u);
    let core = 1.0 - smoothstep(rw * 0.45, rw, hit.x);
    let halo = exp(-hit.x / (rr * 1.2)) * 0.04;
    refl += CV.segC[i].rgb * (core + halo) * CV.misc.w;
  }

  // glints: key light + the cluster lights (sharp water specular)
  let L = normalize(F.sunDir.xyz);
  let H = normalize(L + Vd);
  let nl = sat(dot(N, L));
  let nh = sat(dot(N, H));
  let vh = sat(dot(Vd, H));
  let a = 0.08 * 0.08;
  let spec = min(D_GGX(nh, a) * V_Smith(nv, nl, a) * (f0 + (1.0 - f0) * pow(1.0 - vh, 5.0)) * F.sunColor.rgb * nl * sh, vec3f(40.0));
  var ls: Surf;
  ls.base = vec3f(0.0); ls.rough = 0.08; ls.metal = 0.0; ls.cc = 0.0; ls.ccr = 0.0; ls.spec = 0.5;
  // the cluster lights are soft spheres (size 0.08): a full-strength mirror glint is a round disc on the still pool.
  // The analytic crystal mirror above already carries their reflection, so keep only a faint sparkle.
  let lspec = min(localLights(v.wp, N, Vd, ls), vec3f(40.0)) * 0.1;

  var c = body * (1.0 - fr) + refl * fr + spec + lspec;
  // soften the contact line with the shore
  c = mix(sampleOpaque(uv), c, smoothstep(0.0, 0.014, gap));
  return vec4f(fogMix(c, v.wp), 1.0);
}
`;

// depth-only pass of the crystals' back faces (opaque pass): puts the transmissive crystals into depth
const DEPTH_WGSL = /* wgsl */`
@vertex fn cvd_vs(@location(0) p: vec3f) -> @builtin(position) vec4f {
  return F.viewProj * vec4f(p, 1.0);
}
@fragment fn cvd_fs() -> @location(0) vec4f {
  return vec4f(0.0);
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
 * opts: palette (partial CAVE_PALETTE; crystal / accent recolour the crystals, their cores, lights and reflections),
 *       seed (11), floor (true), environment (true), autoUpdate (true), glow (core emissive strength, 3.2),
 *       light (cluster light intensity multiplier, 1), haze (0.3), pulse (0.05), caustics (1.0), ripple (0.12),
 *       mirror (crystal reflection strength, 1), depthPrepass (true)
 * Returns { update(t, dt), setCrystalColor(main, accent?), dispose(), items, lights, ready: Promise<boolean>, dims, shape }.
 */
export function createCrystalCave(engine, scene, opts = {}) {
  const pal = derivePalette(opts.palette || {});
  const D = CAVE_DIMS, base = D.base;
  const seed = opts.seed ?? 11;
  const shape = makeShape(seed);
  const blk = buildBlock(shape, pal);
  const items = [];
  const add = (m, mat, tr) => { const it = scene.add(m, mat, tr); items.push(it); return it; };

  if (opts.environment !== false) scene.setEnvironment(CAVE_ENV);
  if (opts.floor !== false) add(E.plane({ width: 240, depth: 240 }), { color: '#0B1119', roughness: 0.92, castShadow: false });
  add(blk.top, { color: '#FFFFFF', roughness: 0.88 }, { position: [0, base, 0] });
  add(blk.skirt, { color: '#FFFFFF', roughness: 0.82 }, { position: [0, base, 0] });
  // the chamber lining is faintly glossy (crystalline crust): the cluster lights leave small glints on it
  add(blk.floor, { color: '#FFFFFF', roughness: 0.62, clearcoat: 0.12, clearcoatRoughness: 0.25 }, { position: [0, base, 0] });
  add(blk.ceil, { color: '#FFFFFF', roughness: 0.6, clearcoat: 0.15, clearcoatRoughness: 0.25 }, { position: [0, base, 0] });
  add(buildRocks(shape, seed, pal), { color: '#FFFFFF', roughness: 0.7, clearcoat: 0.1 });

  // ── crystals: one transmissive item per crystal (own origin for the back-to-front sort) + a faint emissive core ──
  const glow = opts.glow ?? 3.2, lightK = opts.light ?? 1;
  const cr = buildCrystals(shape, seed);
  const colors = { crystal: pal.crystal, accent: pal.accent };
  const shellMat = (hex, rad) => ({
    color: mixHex(hex, '#FFFFFF', 0.62), transmission: 1, ior: 1.56, roughness: 0.05, thickness: rad * 2.4, refraction: 0.45,
    attenuationColor: hex, attenuationDistance: rad * 3.2, scatter: 1.0, dispersion: 0.03,
    emissive: hex, emissiveStrength: 0.45, specular: 1,
  });
  const coreMat = (hex) => ({ color: mixHex(hex, '#000000', 0.8), roughness: 0.45, emissive: mixHex(hex, '#FFFFFF', 0.25), emissiveStrength: glow, castShadow: false, receiveShadow: false });
  const shells = [], cores = [];
  for (const c of cr.list) {
    const hex = colors[c.key];
    shells.push(add(c.mesh, shellMat(hex, c.rad), { matrix: c.matrix }));
    cores.push(add(c.core, coreMat(hex), { matrix: c.matrix }));
  }

  // ── cluster lights (shadow-less; short radius so they stay inside the chamber), brightest clusters first ──
  const lights = [], lightCluster = [];
  const hazeK = opts.haze ?? 0.3;
  const lit = cr.clusters.map((c, i) => ({ c, i })).filter((o) => o.c.intensity > 0).sort((a, b) => b.c.intensity - a.c.intensity);
  for (const { c, i } of lit) {
    if (scene.lights.length >= 8) break;
    lights.push(scene.addLight({ type: 'point', position: c.light, color: colors[c.key], intensity: c.intensity * lightK,
      radius: c.radius, size: 0.08, haze: hazeK, hazeRadius: 0.2 }));
    lightCluster.push(i);
  }

  // fallback pool: an engine glass sheet, hidden once the custom pool pipeline is ready
  const P = D.pool;
  const fallback = add(E.plane({ width: P.r * 2.6, depth: P.r * 2.6 }), { color: '#FFFFFF', transmission: 1, ior: 1.33, roughness: 0.04,
    thickness: 0.15, attenuationColor: pal.water, attenuationDistance: 0.4, scatter: 0.1, castShadow: false, receiveShadow: false },
  { position: [P.x, base + D.level, P.z] });

  // ── GPU resources ──
  const dev = engine.device;
  const pool = buildPoolMesh();
  const prepassMesh = E.mergeMeshes(cr.list.map((c) => E.transformMesh(c.mesh, c.matrix)));
  const U = new Float32Array(16 + MAX_SEG * 12);
  const ubuf = dev.createBuffer({ label: 'cave-pool', size: U.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const deep = E.color(pal.water), shal = E.color(pal.shallow);
  const segGlow = 0.9;
  const fillU = (pulse = null) => {
    U.set([P.x, P.z, pool.half, base + D.level], 0);
    U.set([deep[0], deep[1], deep[2], opts.absorption ?? 2.4], 4);
    U.set([shal[0], shal[1], shal[2], opts.refraction ?? 1.0], 8);
    U.set([opts.caustics ?? 1.0, opts.ripple ?? 0.12, cr.mirror.length, opts.mirror ?? 1.0], 12);
    cr.mirror.forEach((ci, i) => {
      const c = cr.list[ci];
      const lc = E.color(colors[c.key]), k = segGlow * (pulse ? pulse[c.cluster] : 1);
      U.set([c.base[0], c.base[1], c.base[2], c.rad], 16 + i * 4);
      U.set([c.tip[0], c.tip[1], c.tip[2], 0], 16 + MAX_SEG * 4 + i * 4);
      U.set([lc[0] * k, lc[1] * k, lc[2] * k, 0], 16 + MAX_SEG * 8 + i * 4);
    });
  };
  const writeU = () => dev.queue.writeBuffer(ubuf, 0, U);
  fillU(); writeU();

  const S = GPUShaderStage;
  const layout1 = dev.createBindGroupLayout({ label: 'cave-pool', entries: [
    { binding: 0, visibility: S.VERTEX | S.FRAGMENT, buffer: { type: 'uniform' } }] });
  const bg1 = dev.createBindGroup({ layout: layout1, entries: [{ binding: 0, resource: { buffer: ubuf } }] });

  let pipe = null, depthPipe = null, disposed = false;
  const report = (m) => { E.gpuErrors.push('crystal-cave: ' + m); console.error('[crystal-cave] ' + m); };
  const compile = async (label, code) => {
    const mod = dev.createShaderModule({ label, code });
    const info = await mod.getCompilationInfo();
    let bad = false;
    for (const m of info.messages) { const s = `${label} wgsl ${m.type} L${m.lineNum}:${m.linePos} ${m.message}`; if (m.type === 'error') { bad = true; report(s); } else console.warn('[crystal-cave] ' + s); }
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
  const posOnly = [{ arrayStride: 44, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }] }];

  const poolReady = (async () => {
    const mod = await compile('cave-pool', E.WGSL.frame + E.WGSL.trans + POOL_WGSL);
    if (!mod) return false;
    const p = await makePipe('cave-pool', {
      layout: dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.frame, layout1, engine.layouts.trans] }),
      vertex: { module: mod, entryPoint: 'cv_vs', buffers: posOnly },
      fragment: { module: mod, entryPoint: 'cv_fs', targets: [{ format: engine.formats.color }] },
      primitive: { cullMode: 'back' },
      depthStencil: { format: engine.formats.depth, depthWriteEnabled: false, depthCompare: 'less' },
      multisample: { count: engine.formats.sampleCount },
    });
    if (!p || disposed) return false;
    pipe = p; fallback.visible = false; scene.changed();
    return true;
  })();
  const depthReady = opts.depthPrepass === false ? Promise.resolve(false) : (async () => {
    const mod = await compile('cave-depth', E.WGSL.frame + DEPTH_WGSL);
    if (!mod) return false;
    const p = await makePipe('cave-depth', {
      layout: dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.frame] }),
      vertex: { module: mod, entryPoint: 'cvd_vs', buffers: posOnly },
      fragment: { module: mod, entryPoint: 'cvd_fs', targets: [{ format: engine.formats.color, writeMask: 0 }] },
      primitive: { cullMode: 'front' },
      depthStencil: { format: engine.formats.depth, depthWriteEnabled: true, depthCompare: 'less', depthBias: 2, depthBiasSlopeScale: 1.5 },
      multisample: { count: engine.formats.sampleCount },
    });
    if (!p || disposed) return false;
    depthPipe = p; scene.changed();
    return true;
  })();
  const ready = Promise.all([poolReady, depthReady]).then(([a]) => a);

  const prevOpaque = scene.onOpaque;
  const onOpaque = (ctx) => {
    if (prevOpaque) prevOpaque(ctx);
    if (!depthPipe || disposed) return;
    const p = ctx.pass, g = engine.upload(prepassMesh);
    p.setPipeline(depthPipe);
    p.setBindGroup(0, ctx.bindGroups.frame);
    p.setVertexBuffer(0, g.vb); p.setIndexBuffer(g.ib, 'uint32'); p.drawIndexed(g.count);
  };
  scene.onOpaque = onOpaque;

  const prevTrans = scene.onTransparent;
  const onTransparent = (ctx) => {
    if (prevTrans) prevTrans(ctx);
    if (!pipe || disposed) return;
    const p = ctx.pass, g = engine.upload(pool.mesh);
    p.setPipeline(pipe);
    p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, bg1); p.setBindGroup(2, ctx.bindGroups.trans);
    p.setVertexBuffer(0, g.vb); p.setIndexBuffer(g.ib, 'uint32'); p.drawIndexed(g.count);
  };
  scene.onTransparent = onTransparent;

  // ── per-frame: slow, slight glow breathing per cluster ──
  const pulseAmp = opts.pulse ?? 0.05;
  const baseI = lightCluster.map((ci) => cr.clusters[ci].intensity * lightK);
  const pulse = new Array(cr.clusters.length).fill(1);
  let lastT = null;
  const update = (t) => {
    if (disposed || t === lastT) return;
    lastT = t;
    for (let k = 0; k < pulse.length; k++) pulse[k] = 1 + pulseAmp * Math.sin(t * 0.7 + k * 1.9);
    lights.forEach((l, k) => { l.intensity = baseI[k] * pulse[lightCluster[k]]; });
    cr.list.forEach((c, i) => { cores[i].material.emissiveStrength = glow * pulse[c.cluster]; });
    fillU(pulse); writeU();
  };
  const prevUpdate = scene.update;
  if (opts.autoUpdate !== false) scene.update = (t, dt) => { if (prevUpdate) prevUpdate(t, dt); update(t, dt); };

  function setCrystalColor(main, accent) {
    if (main) colors.crystal = main;
    if (accent) colors.accent = accent;
    cr.list.forEach((c, i) => {
      const hex = colors[c.key];
      shells[i].set({ material: shellMat(hex, c.rad) });
      cores[i].set({ material: { ...coreMat(hex), emissiveStrength: cores[i].material.emissiveStrength } });
    });
    lights.forEach((l, k) => l.set({ color: colors[cr.clusters[lightCluster[k]].key] }));
    fillU(pulse); writeU();
    scene.changed();
  }

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    for (const it of items) scene.remove(it);
    for (const l of lights) scene.removeLight(l);
    if (scene.onOpaque === onOpaque) scene.onOpaque = prevOpaque || null;
    if (scene.onTransparent === onTransparent) scene.onTransparent = prevTrans || null;
    if (opts.autoUpdate !== false) scene.update = prevUpdate || null;
    ubuf.destroy();
    scene.changed();
  };

  return { update, setCrystalColor, dispose, items, lights, ready, dims: D, shape };
}

/** Internals for offline checks (no GPU needed). */
export const _caveInternal = { makeShape, buildBlock, buildPoolMesh, buildCrystals, buildRocks, crystalMesh, axisMatrix, POOL_WGSL, DEPTH_WGSL };
