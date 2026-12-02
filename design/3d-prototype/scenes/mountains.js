// Civilight 3D prototype — biome preset "산맥" (mountain range).
// A shallow rounded-square block cut straight out of a mountain range (no plinth, soft contact shadow only):
// ridged-fbm terrain with sharp crests, snow caps by height + slope, scree fans with loose stones,
// a few procedural conifers in the valleys, a plain clean cut on the sides (no strata),
// and a soft valley mist drawn through the engine's transparent hook (height-falloff volume, ray-marched).
//
//   import { createMountains, MOUNTAIN_DIMS } from './scenes/mountains.js';
//   const mt = createMountains(engine, scene, { snowLine: 0.46, mist: 1 });
//   mt.setSnowLine(0.4); mt.setMist(0); mt.dispose();
//
// createMountains wires scene.update (chained) unless opts.autoUpdate === false; then call mt.update(t, dt) yourself.
// The mist drifts only while its viewport renders; make it live (engine.focus(vp)) for continuous motion.
// If the mist pipeline fails, the terrain still renders and the error is reported (console + E.gpuErrors).

import * as E from '../engine.js';

const V = E.vec3;

// ───────────────────────────── layout (world units) ─────────────────────────────
export const MOUNTAIN_DIMS = {
  // same footprint as COAST_DIMS so cards match: shallow rounded-square block, cut height at the rim ≈ 0.2 × width
  // (rim measured at 0.46–0.55, mean ≈ 0.21 × width), summits rise above it
  slab: { width: 2.3, depth: 2.3, radius: 0.24 },
  base: 0.012,      // world y of the block bottom (tiny lift against z-fighting with the floor)
  floor: 0.47,      // valley floor above the block bottom (side cut ≈ 0.2 × width, as the biome rule asks)
  peak: 1.0,        // highest summit above the block bottom (relief scales the part above the floor)
  mistTop: 0.74,    // top of the mist volume above the block bottom
  nx: 232, nz: 232, // terrain grid (crest saw-teeth are fixed by the per-quad diagonal in buildTerrain, not by this)
};

export const MOUNTAIN_PALETTE = {
  rock: '#6B6660',      // bare rock
  rockDark: '#4A4642',  // crevices and steep faces
  scree: '#8C867D',     // talus fans
  meadow: '#6E7A4C',    // valley grass
  soil: '#7A6C55',      // dry slope between grass and rock
  snow: '#EEF2F6',
  conifer: '#2C4434', trunk: '#4A3628',
  cut: '#5F5953',       // clean cut on the sides (no strata)
  mist: '#C9D6E2',
  floor: '#0C1520',
};

export const MOUNTAIN_ENV = {
  skyTop: '#0A1A2C', skyHorizon: '#3A4E64', ground: '#09121B',
  sunDir: V.norm([0.72, 0.55, 0.3]), sunColor: '#FFF0DE', sunIntensity: 3.3,
  fog: 0.03, fogColor: '#17283A',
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

/**
 * Height field (y above the block bottom). Ridged multifractal (weighted 1-|n|, squared) masked by a curved
 * main ridge at the back, a spur on the right and a few summit cones; mountains ease down toward the rim so
 * the cut stays shallow. Normalised so the highest point = floor + (peak - floor) * relief.
 */
function makeShape(seed, relief = 1) {
  const n = E.makeNoise(seed);
  const { slab, floor, peak } = MOUNTAIN_DIMS;
  const hw = slab.width / 2, hd = slab.depth / 2, r = slab.radius;
  const ridged = (x, z) => {
    let sum = 0, amp = 0.5, f = 1.25, w = 1, norm = 0;
    for (let o = 0; o < 5; o++) {
      const sn = n.simplex2(x * f + o * 13.1, z * f - o * 7.7);
      let v = 1 - Math.sqrt(sn * sn + 0.003 * (o + 1));   // slightly rounded crease: no comb teeth on the grid
      v *= v; v *= w; w = cl(v * 1.8);
      sum += v * amp; norm += amp; amp *= 0.42; f *= 2.03;   // damped top octaves: crisp ridges, no needle noise
    }
    return sum / norm;
  };
  const SUMMITS = [[-0.28, -0.4, 0.24, 0.34], [0.36, -0.22, 0.16, 0.28], [-0.78, -0.08, 0.1, 0.26], [0.72, 0.34, 0.11, 0.24], [0.02, -0.72, 0.1, 0.3]];
  const raw = (x, z) => {
    const zr = -0.3 + 0.16 * Math.sin(x * 1.7 + 0.6) - 0.12 * x;      // main ridge line (back)
    const m1 = Math.exp(-(((z - zr) / 0.56) ** 2));
    const m2 = Math.exp(-(((x - 0.66 - 0.18 * z) / 0.3) ** 2)) * sm(1.0, -0.1, z);   // spur on the right
    const m3 = Math.exp(-(((x + 0.85 + 0.1 * z) / 0.26) ** 2)) * sm(0.6, -0.3, z) * 0.7; // low shoulder, left
    const massif = Math.max(m1, 0.8 * m2, m3);
    const R = ridged(x, z);
    let cones = 0;
    for (const [cx, cz, a, s] of SUMMITS) cones += a * Math.exp(-((x - cx) ** 2 + (z - cz) ** 2) / (s * s));
    const rim = 1 - 0.8 * sm(-0.5, -0.03, rrSdf(x, z, hw, hd, r));   // ease down toward the cut
    const valley = 0.022 * n.fbm2(x * 1.6 + 5, z * 1.6, { octaves: 4 }) + 0.012 * n.fbm2(x * 6 + 2, z * 6, { octaves: 3 });
    // rolling foothills between the massif and the cut, so the valley is not one flat lawn
    const foot = 0.11 * (1 - massif) * Math.max(0, 0.35 + n.fbm2(x * 2.1 + 17, z * 2.1 - 4, { octaves: 4 })) * rim;
    const mtn = (massif * (0.16 + 0.5 * R) + cones * (0.62 + 0.62 * R)) * rim + foot;
    return { mtn, valley, R, massif, cones, rim, footRaw: rim > 0 ? foot / rim : 0 };
  };
  // normalise the mountain part so the top summit lands on `peak`
  let mmax = 1e-6;
  for (let j = 0; j <= 96; j++) for (let i = 0; i <= 96; i++) {
    const x = -hw + (i / 96) * 2 * hw, z = -hd + (j / 96) * 2 * hd;
    if (rrSdf(x, z, hw, hd, r) > 0) continue;
    const q = raw(x, z); mmax = Math.max(mmax, q.mtn + q.valley);
  }
  const k = (peak - floor) * relief / mmax;
  const height = (x, z) => { const q = raw(x, z); return floor + q.valley + q.mtn * k; };
  const ridge = (x, z) => raw(x, z).R;
  return { height, ridge, noise: n, top: floor + (peak - floor) * relief, raw, ridged, k };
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
  const { slab, nx, nz } = MOUNTAIN_DIMS;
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

/** Per-vertex classification shared by colouring and scatter: normalised height, slope (n.y), cavity. */
function sampleTerrain(shape, grid) {
  const H = shape.height, e = grid.dx * 0.7, rad = 0.035, { floor } = MOUNTAIN_DIMS, span = shape.top - floor;
  const n = grid.gx.length, Y = new Float32Array(n), NRM = new Float32Array(n * 3), HN = new Float32Array(n), CAV = new Float32Array(n);
  for (let k = 0; k < n; k++) {
    const x = grid.gx[k], z = grid.gz[k], y = H(x, z);
    const nn = V.norm([-(H(x + e, z) - H(x - e, z)) / (2 * e), 1, -(H(x, z + e) - H(x, z - e)) / (2 * e)]);
    Y[k] = y; NRM[k * 3] = nn[0]; NRM[k * 3 + 1] = nn[1]; NRM[k * 3 + 2] = nn[2];
    HN[k] = (y - floor) / span;
    const avg = (H(x + rad, z) + H(x - rad, z) + H(x, z + rad) + H(x, z - rad)) * 0.25;
    CAV[k] = y - avg;   // < 0 in gullies, > 0 on crests
  }
  return { Y, NRM, HN, CAV };
}

/**
 * Per-vertex ground colour (linear rgb): (x, z, hn = normalised height, ny = normal y, cav = cavity, detail 0..1 = fine
 * colour noise, fades on large far cells) → [r, g, b]. Shared by the block and scenes/mountains-extended.js.
 */
export function mountainTerrainColor(shape, pal, snowLine) {
  const c = (k) => E.color(pal[k]);
  const rock = c('rock'), rockD = c('rockDark'), scree = c('scree'), meadow = c('meadow'), soil = c('soil'), snow = c('snow');
  const nz = shape.noise;
  return (x, z, hn, ny, cav, detail = 1) => {
    const n1 = nz.value2(x * 14, z * 14) * detail, n2 = nz.fbm2(x * 4.5 + 3, z * 4.5, { octaves: 3 });
    // bare rock: darker on steep faces and in gullies, lighter on crests
    let col = mix3(rock, rockD, cl((0.72 - ny) / 0.3) * 0.7 + cl(-cav * 30) * 0.5);
    col = col.map((v) => v * (1 + 0.1 * n1 + cl(cav * 25) * 0.12));
    // scree fans: mid slopes below cliffs, broken by patches
    const screeW = sm(0.5, 0.66, ny) * sm(0.95, 0.82, ny) * sm(0.04, 0.12, hn) * sm(0.62, 0.42, hn) * sm(-0.25, 0.2, n2 + 0.1);
    col = mix3(col, scree.map((v) => v * (1 + 0.14 * n1)), screeW * 0.85);
    // valley: grass on flat low ground, dry soil on its edges
    const low = sm(0.3, 0.12, hn + 0.05 * n2);
    col = mix3(col, mix3(soil, meadow, sm(0.84, 0.94, ny)), low * sm(0.7, 0.86, ny));
    // snow: above the line (noisy), only where it can stick; a little deeper in gullies
    const lineN = snowLine + 0.07 * n2 + 0.03 * n1 - cl(-cav * 20) * 0.05;
    const snowW = sm(lineN - 0.03, lineN + 0.05, hn) * sm(0.5, 0.68, ny + 0.06 * n1 + 0.08 * sm(0.75, 0.95, hn));
    col = mix3(col, snow.map((v) => v * (0.94 + 0.06 * ny)), snowW);
    // contact AO baked into the colour
    const ao = 0.72 + 0.28 * cl(1 + cav * 9);
    return [col[0] * ao, col[1] * ao, col[2] * ao];
  };
}

function terrainColors(shape, grid, T, pal, snowLine) {
  const color = mountainTerrainColor(shape, pal, snowLine), out = new Float32Array(grid.gx.length * 3);
  for (let k = 0; k < grid.gx.length; k++) out.set(color(grid.gx[k], grid.gz[k], T.HN[k], T.NRM[k * 3 + 1], T.CAV[k]), k * 3);
  return out;
}

function buildTerrain(shape, grid, T, colors) {
  const TP = [], TN = [], TU = [];
  const { gx, gz, hw, hd } = grid, w = hw * 2, d = hd * 2;
  for (let k = 0; k < gx.length; k++) {
    TP.push(gx[k], T.Y[k], gz[k]); TN.push(T.NRM[k * 3], T.NRM[k * 3 + 1], T.NRM[k * 3 + 2]); TU.push((gx[k] + hw) / w, (gz[k] + hd) / d);
  }
  // per-quad diagonal along the ridge (the pair of corners with the closer heights), so crests that run across the
  // grid stay clean lines instead of saw teeth
  const TI = grid.quadIdx.slice(), Y = T.Y;
  for (let t = 0; t < TI.length; t += 6) {
    const a = TI[t], b = TI[t + 1], c = TI[t + 2], d = TI[t + 5];
    if (Math.abs(Y[b] - Y[d]) < Math.abs(Y[a] - Y[c])) { TI[t] = a; TI[t + 1] = b; TI[t + 2] = d; TI[t + 3] = b; TI[t + 4] = c; TI[t + 5] = d; }
  }
  orient(TP, TI, () => [0, 1, 0]);
  const m = rawMesh(TP, TN, TU, [], TI);
  m.colors = colors;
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

// ───────────────────────────── scatter: conifers + stones ─────────────────────────────
const toHex = (rgb) => '#' + rgb.map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')).join('');
const shadeHex = (a, k) => toHex(E.hexToSrgb(a).map((v) => v * k));

function probe(shape, x, z) {
  const H = shape.height, e = 0.012, y = H(x, z);
  const ny = V.norm([-(H(x + e, z) - H(x - e, z)) / (2 * e), 1, -(H(x, z + e) - H(x, z - e)) / (2 * e)])[1];
  return { y, ny, hn: (y - MOUNTAIN_DIMS.floor) / (shape.top - MOUNTAIN_DIMS.floor) };
}

function buildConifers(shape, grid, pal, count, seed) {
  if (!count) return null;
  const rng = E.makeNoise(seed + 91), rand = rng.rand;
  const { hw, hd, r } = grid;
  // tiered spruce silhouette, unit height (radii already slim, uniform scale keeps normals exact)
  const crown = [[0, 0.16], [0.2, 0.2], [0.07, 0.42], [0.17, 0.44], [0.055, 0.64], [0.13, 0.66], [0.035, 0.84], [0.075, 0.85], [0, 1.0]];
  const trunk = [[0, -0.06], [0.03, -0.06], [0.03, -0.06], [0.025, 0.2], [0, 0.2]];
  const picks = [];
  for (let tries = 0; tries < 4000 && picks.length < count; tries++) {
    const x = (rand() * 2 - 1) * hw, z = (rand() * 2 - 1) * hd;
    if (rrSdf(x, z, hw, hd, r) > -0.1) continue;
    const p = probe(shape, x, z);
    if (p.ny < 0.9 || p.hn > 0.26) continue;
    if (rng.fbm2(x * 2.4 + 9, z * 2.4, { octaves: 2 }) < -0.05) continue;   // stands, not an even carpet
    if (picks.some((q) => Math.hypot(q[0] - x, q[1] - z) < 0.065)) continue;
    picks.push([x, z, p.y, p.hn]);
  }
  const parts = [];
  for (const [x, z, y, hn] of picks) {
    const h = (0.1 + 0.07 * rand()) * (1 - 0.35 * cl(hn / 0.26));   // smaller toward the tree line
    const tone = 0.82 + 0.3 * rand();
    const M = E.mat4.trs([x, y - 0.004, z], [0, rand() * 6.283, 0], [h, h, h]);
    parts.push(E.transformMesh(E.lathe(crown, { segments: 10, color: shadeHex(pal.conifer, tone) }), M));
    parts.push(E.transformMesh(E.lathe(trunk, { segments: 6, color: pal.trunk }), M));
  }
  return parts.length ? { mesh: E.mergeMeshes(parts), count: picks.length } : null;
}

function buildStones(shape, grid, pal, count, seed, smooth = false) {
  if (!count) return null;
  const rng = E.makeNoise(seed + 47), rand = rng.rand;
  const { hw, hd, r } = grid, parts = [];
  for (let tries = 0, n = 0; tries < 6000 && n < count; tries++) {
    const x = (rand() * 2 - 1) * hw, z = (rand() * 2 - 1) * hd;
    if (rrSdf(x, z, hw, hd, r) > -0.04) continue;
    const p = probe(shape, x, z);
    const scree = p.ny > 0.5 && p.ny < 0.93 && p.hn > 0.04 && p.hn < 0.55;
    const boulder = p.ny > 0.9 && p.hn < 0.2 && rand() < 0.08;
    if (!scree && !boulder) continue;
    const rad = boulder ? 0.022 + 0.02 * rand() : 0.006 + 0.01 * rand();
    const i = n++;
    const col = shadeHex(boulder ? pal.rock : pal.scree, 0.78 + 0.3 * rand());
    const m = E.icosphere({ radius: rad, detail: smooth ? 2 : 1, flat: !smooth, color: col,
      displace: (v) => 0.25 * rng.simplex3(v[0] * 2.3 + i * 1.7, v[1] * 2.3, v[2] * 2.3) });
    parts.push(E.transformMesh(m, E.mat4.trs([x, p.y + rad * 0.25, z], [rand() * 3, rand() * 6.283, rand() * 3], [1.2, 0.7, 1])));
  }
  return parts.length ? E.mergeMeshes(parts) : null;
}

// ───────────────────────────── mist shader ─────────────────────────────
const MIST_WGSL = /* wgsl */`
struct MistU {
  dims: vec4f,   // half width, half depth, corner radius, strength
  hts: vec4f,    // valley floor y (world), scale height, mist top y (world), block bottom y (world)
  col: vec4f,    // mist colour (linear), density scale
  misc: vec4f,   // drift speed, 0, 0, 0
};
@group(1) @binding(0) var<uniform> MU: MistU;

fn mistHash(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453); }
fn mistNoise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (vec2f(3.0) - 2.0 * f);
  let a = mix(mistHash(i), mistHash(i + vec2f(1.0, 0.0)), u.x);
  let b = mix(mistHash(i + vec2f(0.0, 1.0)), mistHash(i + vec2f(1.0, 1.0)), u.x);
  return mix(a, b, u.y);
}
fn mistRR(p: vec2f) -> f32 {
  let q = abs(p) - (MU.dims.xy - vec2f(MU.dims.z));
  return length(max(q, vec2f(0.0))) + min(max(q.x, q.y), 0.0) - MU.dims.z;
}
fn mistDensity(p: vec3f, t: f32) -> f32 {
  let h = max(p.y - MU.hts.x, 0.0);
  let fall = exp(-h / MU.hts.y);
  let top = 1.0 - smoothstep(MU.hts.z - 0.1, MU.hts.z, p.y);
  let edge = 1.0 - smoothstep(-0.2, -0.02, mistRR(p.xz));
  let s = t * MU.misc.x;
  let w = mistNoise(p.xz * 3.1 + vec2f(s * 0.6, s * 0.25)) * 0.65 + mistNoise(p.xz * 7.3 - vec2f(s, s * 0.4) + vec2f(p.y * 4.0)) * 0.35;
  return fall * top * edge * smoothstep(0.3, 0.75, w + 0.12);
}

struct MOut {
  @builtin(position) pos: vec4f,
  @location(0) wp: vec3f,
};
@vertex fn vs_mist(@location(0) p: vec3f, @location(1) n: vec3f, @location(2) uv: vec2f, @location(3) col: vec3f) -> MOut {
  var o: MOut;
  o.wp = p;
  o.pos = F.viewProj * vec4f(p, 1.0);
  return o;
}

@fragment fn fs_mist(v: MOut) -> @location(0) vec4f {
  let t = F.camPos.w;
  let fc = v.pos.xy;
  let uv = fc * F.viewport.zw;
  let ro = F.camPos.xyz;
  let rd = normalize(v.wp - ro);
  let tIn = distance(v.wp, ro);

  // end of the segment: the opaque surface behind, or where the ray leaves the mist box
  let d0 = opaqueDepthAt(fc);
  let hp = F.invViewProj * vec4f(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0, d0, 1.0);
  let ep = hp.xyz / hp.w;
  var tEnd = distance(ep, ro);
  if (d0 >= 1.0) { tEnd = 1e6; }
  let rds = select(rd, vec3f(1e-5), abs(rd) < vec3f(1e-5));
  let inv = vec3f(1.0) / rds;
  let bmin = vec3f(-MU.dims.x, MU.hts.w, -MU.dims.y);
  let bmax = vec3f(MU.dims.x, MU.hts.z, MU.dims.y);
  let ta = (bmin - ro) * inv;
  let tb = (bmax - ro) * inv;
  let tf = max(ta, tb);
  let tExit = min(min(tf.x, tf.y), tf.z);
  tEnd = min(tEnd, tExit);
  let len = tEnd - tIn;
  if (len <= 0.0) { discard; }

  let STEPS = 12;
  let ds = len / f32(STEPS);
  let jit = ign(fc);
  var tau = 0.0;
  for (var i = 0; i < STEPS; i++) {
    let p = ro + rd * (tIn + (f32(i) + jit) * ds);
    tau += mistDensity(p, t) * ds;
  }
  tau *= MU.col.w * MU.dims.w;
  let a = 1.0 - exp(-tau);
  if (a < 0.002) { discard; }

  // soft sky light from above plus forward scatter of the key light
  let L = normalize(F.sunDir.xyz);
  let mu = dot(rd, L);
  let phase = 0.55 + 1.2 * pow(sat(mu * 0.5 + 0.5), 8.0);
  let lit = irradiance(vec3f(0.0, 1.0, 0.0)) * 0.8 + F.sunColor.rgb * 0.1 * phase;
  let c = fogMix(MU.col.rgb * lit, v.wp);
  return vec4f(c * a, a);
}
`;

// ───────────────────────────── createMountains ─────────────────────────────
/**
 * Build the mountain-range diorama into `scene`.
 * opts: palette (partial MOUNTAIN_PALETTE), seed (5), relief (1; scales the summits), snowLine (0.46; 0 = all snow .. 1 = none,
 *       as a fraction of the height above the valley floor), trees (24), stones (150), mist (1; 0 = off),
 *       floor (true), environment (true), autoUpdate (true),
 *       extended (false): the same world without the block-only parts, for scenes/mountains-extended.js — no floor, no
 *         side cut / bottom cap, no terrain surface (the extended world draws one grid that holds the block's own
 *         vertices), smooth stones (detail 2 instead of the card's faceted detail 1), and the valley mist spread over
 *         `mistExtent` (half size, world units) instead of the footprint, with more march steps, thinner
 *         (`mistOutside`, 0.35) outside the footprint.
 * Returns { update(t, dt), setSnowLine(v), setMist(v), dispose(), items, ready, dims, shape }.
 */
export function createMountains(engine, scene, opts = {}) {
  const pal = { ...MOUNTAIN_PALETTE, ...(opts.palette || {}) };
  const D = MOUNTAIN_DIMS, base = D.base, seed = opts.seed ?? 5, ext = !!opts.extended;
  const shape = makeShape(seed, opts.relief ?? 1);
  const grid = buildGrid();
  const T = sampleTerrain(shape, grid);
  let snowLine = opts.snowLine ?? 0.46;
  const colors = terrainColors(shape, grid, T, pal, snowLine);
  const terrainMesh = buildTerrain(shape, grid, T, colors);
  const items = [];
  const add = (m, mat, tr) => { const it = scene.add(m, mat, tr); items.push(it); return it; };

  if (opts.environment !== false) scene.setEnvironment(MOUNTAIN_ENV);
  if (opts.floor !== false && !ext) add(E.plane({ width: 240, depth: 240 }), { color: pal.floor, roughness: 0.92, castShadow: false });
  const terrain = ext ? null : add(terrainMesh, { color: '#FFFFFF', roughness: 0.84 }, { position: [0, base, 0] });
  if (!ext) add(buildSkirt(shape, grid, colors, pal), { color: '#FFFFFF', roughness: 0.9 }, { position: [0, base, 0] });
  const trees = buildConifers(shape, grid, pal, opts.trees ?? 24, seed);
  if (trees) add(trees.mesh, { color: '#FFFFFF', roughness: 0.86 }, { position: [0, base, 0] });
  const stones = buildStones(shape, grid, pal, opts.stones ?? 150, seed, ext);
  if (stones) add(stones, { color: '#FFFFFF', roughness: 0.8, clearcoat: 0.05 }, { position: [0, base, 0] });

  // ── mist (custom transparent pass) ──
  const dev = engine.device;
  const mx = ext ? (opts.mistExtent ?? 8) : 0;
  const hw = ext ? mx : grid.hw, hd = ext ? mx : grid.hd, inset = 0.004;
  const mistH = D.mistTop - 0.0;
  const box = ext
    ? E.transformMesh(E.roundedBox({ width: 2 * hw, height: mistH, depth: 2 * hd, radius: 0.5, segments: 2, inner: 1 }), E.mat4.translation([0, base + mistH / 2, 0]))
    : E.transformMesh(E.roundedBox({ width: 2 * (hw - inset), height: mistH, depth: 2 * (hd - inset), radius: D.slab.radius - inset, segments: 6, inner: 1 }),
      E.mat4.translation([0, base + mistH / 2, 0]));
  const ubuf = dev.createBuffer({ label: 'mountain-mist', size: 64, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  let mist = opts.mist ?? 1;
  const mc = E.color(pal.mist);
  const writeU = () => dev.queue.writeBuffer(ubuf, 0, new Float32Array([
    hw, hd, ext ? 0.5 : D.slab.radius, mist,
    base + D.floor - 0.02, 0.085, base + D.mistTop, base,
    mc[0], mc[1], mc[2], 7.0,
    0.035, 0, 0, 0,
  ]));
  writeU();
  const layout1 = dev.createBindGroupLayout({ label: 'mountain-mist', entries: [
    { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } }] });
  const bg1 = dev.createBindGroup({ layout: layout1, entries: [{ binding: 0, resource: { buffer: ubuf } }] });

  let pipe = null, disposed = false;
  const report = (m) => { E.gpuErrors.push('mountains: ' + m); console.error('[mountains] ' + m); };
  const ready = (async () => {
    const code = E.WGSL.frame + E.WGSL.trans + (ext ? MIST_WGSL.replace('let STEPS = 12;', 'let STEPS = ' + (opts.mistSteps ?? 24) + ';')
      .replace('let edge = 1.0 - smoothstep(-0.2, -0.02, mistRR(p.xz));',
        // thinner outside the footprint: the long low views across the continued valleys would otherwise grey out
        'let bq = abs(p.xz) - vec2f(' + (grid.hw - D.slab.radius).toFixed(4) + ');\n  let bsd = length(max(bq, vec2f(0.0))) + min(max(bq.x, bq.y), 0.0) - ' + D.slab.radius.toFixed(4) + ';\n' +
        '  let edge = (1.0 - smoothstep(-2.5, -0.02, mistRR(p.xz))) * mix(1.0, ' + (opts.mistOutside ?? 0.35).toFixed(3) + ', smoothstep(0.0, 1.2, bsd));') : MIST_WGSL);
    const mod = dev.createShaderModule({ label: 'mountain-mist', code });
    const info = await mod.getCompilationInfo();
    let bad = false;
    for (const m of info.messages) { const s = `wgsl ${m.type} L${m.lineNum}:${m.linePos} ${m.message}`; if (m.type === 'error') { bad = true; report(s); } else console.warn('[mountains] ' + s); }
    if (bad) return false;
    dev.pushErrorScope('validation');
    let p = null;
    try {
      p = await dev.createRenderPipelineAsync({
        label: 'mountain-mist',
        layout: dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.frame, layout1, engine.layouts.trans] }),
        vertex: { module: mod, entryPoint: 'vs_mist', buffers: [E.VERTEX_LAYOUT] },
        fragment: { module: mod, entryPoint: 'fs_mist', targets: [{ format: engine.formats.color,
          blend: { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' }, alpha: { srcFactor: 'zero', dstFactor: 'one', operation: 'add' } } }] },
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
    if (!pipe || mist <= 0) return;
    const p = ctx.pass, g = engine.upload(box);
    p.setPipeline(pipe);
    p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, bg1); p.setBindGroup(2, ctx.bindGroups.trans);
    p.setVertexBuffer(0, g.vb); p.setIndexBuffer(g.ib, 'uint32'); p.drawIndexed(g.count);
  };
  scene.onTransparent = onTransparent;

  // ── per-frame: nothing to simulate; the mist drifts with F.camPos.w while the viewport renders ──
  const update = () => {};
  const prevUpdate = scene.update;
  if (opts.autoUpdate !== false) scene.update = (t, dt) => { if (prevUpdate) prevUpdate(t, dt); update(t, dt); };

  const setSnowLine = (v) => {
    snowLine = Math.max(0, Math.min(1, +v));
    if (!terrain) return;   // extended: the extended world owns the terrain surface
    const m = { ...terrain.mesh, colors: terrainColors(shape, grid, T, pal, snowLine) };   // new object → fresh GPU upload
    terrain.set({ mesh: m });
  };
  const setMist = (v) => { mist = Math.max(0, +v || 0); writeU(); scene.changed(); };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    for (const it of items) scene.remove(it);
    if (scene.onTransparent === onTransparent) scene.onTransparent = prevTrans || null;
    if (opts.autoUpdate !== false) scene.update = prevUpdate || null;
    ubuf.destroy();
    scene.changed();
  };

  return { update, setSnowLine, setMist, dispose, items, ready, dims: D, shape, pal, snowLine, treeCount: trees ? trees.count : 0 };
}

/** Internals for offline checks (no GPU needed). */
export const _mountainInternal = { makeShape, buildGrid, sampleTerrain, terrainColors, buildConifers, buildStones, MIST_WGSL, rrSdf, rawMesh, shadeHex, probe };
