// Civilight 3D prototype — biome preset "빙하" (glacier).
// The same shallow rounded-square block as the coast (no plinth): a blue glacier tongue flows from the back edge down a
// rocky valley and ends in a calving face over clear icy water, with floating floes and a small berg in front.
//   - ice: one closed volume drawn with the engine's transmissive material (innerFaces on): blue Beer-Lambert absorption,
//     inner scatter (subsurface-like glow), refraction of the gravel bed under it, glass-clear block cut on the sides.
//   - crevasses: transverse, bowed cuts across the lower tongue that also notch the calving face (seracs).
//   - snow: an opaque layer on the upper (accumulation) part and in patches, kept off crevasse lips; snow on the ridge.
//   - sea: the coast water (CoastSim + WATER_WGSL from coast.js): refraction, depth absorption (clear, cold blue),
//     Fresnel sky reflection, a foam line at the ice foot and around floes, caustics in the shallows.
//
//   import { createGlacier } from './scenes/glacier.js';
//   const glacier = createGlacier(engine, scene, { palette: { ice: '#D3ECF8' } });
//   // pointer: glacier.onPointer(pointerEvent, viewport) -> true when it hit the water
//   glacier.dispose();
//
// createGlacier wires scene.update (chained) unless opts.autoUpdate === false; then call glacier.update(t, dt) yourself.
// Water and floe bob only animate while the viewport renders; make it live (engine.focus(vp)) for continuous motion.

import * as E from '../engine.js';
import { CoastSim, COAST_DIMS, _coastInternal } from './coast.js';

const V = E.vec3;
const { buildGeometry, WATER_WGSL, rrSdf } = _coastInternal;

// same footprint / height as the coast card so cards match (block ≈ 0.25 × width at the snowy ridge)
export const GLACIER_DIMS = COAST_DIMS;

export const GLACIER_PALETTE = {
  water: '#2A86C2',      // colour light keeps after ~1 unit of water: clear, cold blue
  shallow: '#3C8FC6',    // blue in-scatter (no grey, no milk)
  foam: '#F2F5F7',
  ice: '#8FCDEE',        // ice body colour (surface / inner scatter)
  iceDeep: '#2F86CC',    // colour light keeps after `iceDepth` of ice (blue absorption)
  moraine: '#7F7C78',    // debris along the ice margin
  snow: '#EEF3F7', snowShade: '#CADDEB',
  rock: '#5E6268', rockDark: '#41454B', gravel: '#8A8B8C', wetGravel: '#5A5E63',
  seabed: '#76858F', deepBed: '#3E6379',
  floeTop: '#F2F6F9', floeSide: '#BFE2F2', floeUnder: '#86C6E2',
  cut: '#555A60',        // clean cut on the rock sides (no strata)
};

export const GLACIER_ENV = { skyTop: '#071A2E', skyHorizon: '#36526C', ground: '#08131F', fog: 0.03, fogColor: '#14293F' };

// transverse crevasses: centre offset upstream of the calving line, half width, depth
const CREVASSES = [[-0.065, 0.012, 0.05], [-0.135, 0.014, 0.056], [-0.215, 0.016, 0.06], [-0.305, 0.013, 0.052],
  [-0.405, 0.015, 0.055], [-0.52, 0.012, 0.045], [-0.65, 0.01, 0.038]];
// floes: x, z, size, turn, kind ('tab' = tabular floe, 'berg' = small angular berg)
export const GLACIER_FLOES = [
  [0.42, 0.5, 0.1, 0.3, 'tab'], [0.8, 0.36, 0.07, 1.2, 'tab'], [-0.04, 0.64, 0.06, 2.0, 'tab'],
  [0.22, 0.9, 0.05, 0.7, 'tab'], [0.62, 0.22, 0.045, 0.9, 'tab'], [0.84, 0.8, 0.075, 2.6, 'berg'],
];
// shore boulders on the front-left: x, z, radius
const ROCKS = [[-0.84, 0.48, 0.06], [-0.92, 0.78, 0.08], [-0.85, 0.96, 0.045]];

// ───────────────────────────── helpers ─────────────────────────────
const cl = (x) => Math.max(0, Math.min(1, x));
const sm = (a, b, x) => { const t = cl((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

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
/** Concatenate meshes without argument spreading (safe for large arrays). */
function concat(list) {
  let nv = 0, ni = 0;
  for (const m of list) { nv += m.positions.length; ni += m.indices.length; }
  const P = new Float32Array(nv), N = new Float32Array(nv), C = new Float32Array(nv), U = new Float32Array(nv / 3 * 2), I = new Uint32Array(ni);
  let ov = 0, oi = 0;
  for (const m of list) {
    P.set(m.positions, ov); N.set(m.normals, ov); C.set(m.colors, ov); U.set(m.uvs, ov / 3 * 2);
    const base = ov / 3;
    for (let k = 0; k < m.indices.length; k++) I[oi + k] = m.indices[k] + base;
    ov += m.positions.length; oi += m.indices.length;
  }
  return { positions: P, normals: N, uvs: U, colors: C, indices: I, bounds: E.computeBounds(P) };
}

// ───────────────────────────── shape ─────────────────────────────
function makeShape(seed) {
  const n = E.makeNoise(seed);
  const { level, seaDepth } = COAST_DIMS;
  const o2 = { octaves: 2 }, o3 = { octaves: 3 };
  // calving line z(x): the ice ends here; on the left it recedes into the rocky ridge
  const calving = (x) => 0.1 + 0.06 * Math.cos((x - 0.35) * 2.2) - 0.5 * sm(-0.25, -0.95, x) + 0.02 * n.fbm2(x * 5, 3.3, o2);
  // rocky ridge on the left, falling to a rocky shore at the front-left
  const ridge = (x, z) => {
    const m = sm(-0.38, -0.95, x + 0.1 * n.fbm2(x * 1.5, z * 1.5, o2));
    return level - 0.4 + m * (0.54 - 0.15 * sm(-0.5, 1.1, z)) + 0.035 * m * n.fbm2(x * 3 + 5, z * 3, o3);
  };
  // valley floor under the ice (just above the water) and the sea floor in front of the calving line (steep drop)
  const floor = (x, z) => {
    const s = z - calving(x);
    if (s <= -0.004) return level + 0.006 + 0.022 * sm(0, 1, -s) + 0.004 * n.fbm2(x * 7, z * 7, o2);
    const d = level + 0.006 - (seaDepth + 0.02) * (1 - Math.exp(-(s + 0.004) * 9)) + 0.012 * sm(0.05, 0.3, s) * n.fbm2(x * 3.4, z * 3.4, o3);
    return Math.max(0.09, d);
  };
  const height = (x, z) => Math.max(floor(x, z), ridge(x, z));   // y above the slab bottom
  const coast = (x, z) => z - calving(x);

  // ice top surface + how far from a crevasse lip (clear: 0 at a crevasse .. 1 away)
  const ice = (x, z) => {
    const u = z - calving(x);
    let y = level + 0.1 + 0.06 * sm(0, -1.2, u) + 0.006 * n.fbm2(x * 6 + 2, z * 6, o3);
    const tx = (x - 0.3) / 1.0;
    y -= 0.022 * tx * tx + 0.05 * sm(-0.35, -0.85, x);
    let cut = 0, clear = 1;
    const bow = -0.06 * ((x - 0.35) / 0.85) ** 2;
    for (let k = 0; k < CREVASSES.length; k++) {
      const [uk, wk, dk] = CREVASSES[k];
      const p = sm(-0.15, 0.35, n.fbm2(x * 2.6 + k * 4.7, k * 1.9, o2)) * sm(-0.62, -0.4, x);
      if (p <= 0) continue;
      const w = wk * (0.6 + 0.4 * p);
      const d = Math.abs(u - (uk + bow + 0.012 * n.value2(x * 9, k * 3.1)));
      if (d < w) cut = Math.max(cut, dk * p * Math.sqrt(1 - (d / w) ** 2));
      clear = Math.min(clear, 1 - p * (1 - cl((d - 1.3 * w) / (2.2 * w))));
    }
    return { y: y - cut, u, clear };
  };
  return { calving, ridge, floor, height, coast, ice, noise: n };
}

// ───────────────────────────── terrain colours ─────────────────────────────
function makeColorAt(shape, pal) {
  const { level } = COAST_DIMS;
  const c = (k) => E.color(pal[k]);
  const rock = c('rock'), rockD = c('rockDark'), grav = c('gravel'), wetG = c('wetGravel'), bed = c('seabed'), deep = c('deepBed'), snow = c('snow');
  return (x, y, z, ny) => {
    const below = level - y, nn = shape.noise.value2(x * 18, z * 18), nb = shape.noise.value2(x * 6 + 4, z * 6);
    let col;
    if (below > 0.012) col = mix3(mix3(wetG, bed, cl((below - 0.012) / 0.05)), deep, cl((below - 0.08) / 0.2));
    else if (below > -0.03) col = mix3(wetG, grav, cl((-below + 0.012) / 0.04));
    else {
      const r = mix3(rock, rockD, cl(0.5 + 0.7 * nb) * 0.8 + cl((0.75 - ny) / 0.3) * 0.2);
      const f = cl((y - level - 0.035 + 0.03 * nb) / 0.035) * cl((ny - 0.55) / 0.2);
      col = mix3(mix3(grav, r, cl((-below - 0.03) / 0.03)), snow, f);
    }
    const v = 1 + 0.05 * nn;
    return [col[0] * v, col[1] * v, col[2] * v];
  };
}
function paintTerrain(geo, shape, pal) {
  const colorAt = makeColorAt(shape, pal);
  const H = shape.height, e = 0.012;
  const nrmY = (x, z) => V.norm([-(H(x + e, z) - H(x - e, z)) / (2 * e), 1, -(H(x, z + e) - H(x, z - e)) / (2 * e)])[1];
  const T = geo.terrain, P = T.positions, N = T.normals, C = T.colors;
  for (let i = 0; i < P.length; i += 3) { const c = colorAt(P[i], P[i + 1], P[i + 2], N[i + 1]); C[i] = c[0]; C[i + 1] = c[1]; C[i + 2] = c[2]; }
  // side cut: one clean rock colour, blended into the top surface colour at the rim
  const cut = E.color(pal.cut), S = geo.skirt, SP = S.positions, SN = S.normals, SC = S.colors;
  for (let i = 0; i < SP.length; i += 3) {
    const x = SP[i], y = SP[i + 1], z = SP[i + 2];
    if (SN[i + 1] < -0.5) { SC[i] = cut[0] * 0.6; SC[i + 1] = cut[1] * 0.6; SC[i + 2] = cut[2] * 0.6; continue; }
    const top = H(x, z), surf = colorAt(x, top, z, nrmY(x, z));
    const g = (0.88 + 0.12 * y / Math.max(top, 1e-3)) * (1 + 0.04 * shape.noise.value2(x * 40 + z * 31, y * 55));
    const c = mix3(surf, [cut[0] * g, cut[1] * g, cut[2] * g], cl((top - y) / 0.025));
    SC[i] = c[0]; SC[i + 1] = c[1]; SC[i + 2] = c[2];
  }
}

// ───────────────────────────── ice volume + snow ─────────────────────────────
function buildIce(shape, pal, { NX = 184, NZ = 240 } = {}) {
  const { slab, level } = COAST_DIMS;
  const hw = slab.width / 2, hd = slab.depth / 2, r = slab.radius;
  const H = shape.height;
  const zBack = (x) => { const ax = Math.abs(x) - (hw - r); return ax > 0 ? -(hd - r) - Math.sqrt(Math.max(0, r * r - ax * ax)) : -hd; };
  const W = NX + 1, NV = W * (NZ + 1);
  const gx = new Float32Array(NV), gz = new Float32Array(NV), gy = new Float32Array(NV), gm = new Float32Array(NV), gs = new Float32Array(NV);
  const moraine = E.color(pal.moraine);
  const n = shape.noise;
  for (let i = 0; i <= NX; i++) {
    const x = -hw + (i / NX) * slab.width, zb = zBack(x), zf = Math.min(shape.calving(x), hd - r);
    for (let j = 0; j <= NZ; j++) {
      const k = j * W + i, z = zb + (zf - zb) * (j / NZ);
      const ic = shape.ice(x, z);
      gx[k] = x; gz[k] = z; gy[k] = ic.y;
      gm[k] = cl((shape.ridge(x, z) - ic.y + 0.05) / 0.05);                    // margin (debris) proximity
      // snow: full in the upper accumulation zone, patches lower down, none on crevasse lips or near the face
      const up = sm(-0.5, -0.95, ic.u) * (0.7 + 0.3 * n.fbm2(x * 3 + 9, z * 3, { octaves: 3 }));
      const patch = 0.75 * sm(0.38, 0.62, n.fbm2(x * 4.2 + 1, z * 4.2 - 3, { octaves: 3 })) * sm(-0.18, -0.4, ic.u);
      gs[k] = cl(Math.max(up, patch) * ic.clear * sm(-0.035, -0.11, ic.u) * (1 - gm[k]));
    }
  }
  const quads = (w, h, idx) => { const I = []; for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const a = idx(i, j), b = idx(i + 1, j), c = idx(i + 1, j + 1), d = idx(i, j + 1); I.push(a, b, c, a, c, d); } return I; };

  // top surface
  const TP = new Float32Array(NV * 3), TC = new Float32Array(NV * 3), TU = new Float32Array(NV * 2);
  for (let k = 0; k < NV; k++) {
    TP[k * 3] = gx[k]; TP[k * 3 + 1] = gy[k]; TP[k * 3 + 2] = gz[k];
    const c = mix3([1, 1, 1], moraine, 0.75 * gm[k]);
    TC[k * 3] = c[0]; TC[k * 3 + 1] = c[1]; TC[k * 3 + 2] = c[2];
    TU[k * 2] = (gx[k] + hw) / slab.width; TU[k * 2 + 1] = (gz[k] + hd) / slab.depth;
  }
  const TI = quads(NX, NZ, (i, j) => j * W + i);
  orient(TP, TI, () => [0, 1, 0]);
  const top = E.computeNormals(rawMesh(TP, new Float32Array(NV * 3), TU, TC, TI));

  // calving face (row NZ): vertical, slightly fluted, a wave-cut notch at the waterline
  const K = 14, FP = [], FC = [], FU = [];
  for (let i = 0; i <= NX; i++) {
    const k = NZ * W + i, x = gx[k], z0 = gz[k], yt = gy[k], yb = Math.min(H(x, z0) - 0.003, yt - 0.001);
    for (let q = 0; q <= K; q++) {
      const t = q / K, y = yt + (yb - yt) * t;
      const flute = 0.009 * Math.sin(Math.PI * t) * n.fbm2(x * 24, y * 26, { octaves: 2 });
      const notch = 0.01 * Math.exp(-(((y - level - 0.008) / 0.012) ** 2)) * Math.sin(Math.PI * Math.min(1, t * 1.15));
      FP.push(x, y, z0 + flute - notch); FC.push(1, 1, 1); FU.push(i / NX, t);
    }
  }
  const FI = quads(K, NX, (q, i) => i * (K + 1) + q);
  const dzf = (x) => (shape.calving(x + 0.01) - shape.calving(x - 0.01)) / 0.02;
  orient(FP, FI, (a) => [-dzf(FP[a * 3]), 0, 1]);
  const face = E.computeNormals(rawMesh(FP, new Float32Array(FP.length), FU, FC, FI));

  // block-cut side walls (back row, right and left columns): flat, outward normals
  const wall = (ids) => {
    const P = [], N = [], C = [], U = [], I = [];
    ids.forEach((k, s) => {
      const x = gx[k], z = gz[k], nn = rrNormal(x, z, hw, hd, r), yt = gy[k], yb = Math.min(H(x, z) - 0.003, yt - 0.001);
      P.push(x, yt, z, x, yb, z); N.push(...nn, ...nn); C.push(1, 1, 1, 1, 1, 1); U.push(s / ids.length, 0, s / ids.length, 1);
    });
    for (let s = 0; s + 1 < ids.length; s++) { const a = s * 2, b = a + 2; I.push(a, a + 1, b + 1, a, b + 1, b); }
    orient(P, I, (a, b, c) => [N[a * 3] + N[b * 3] + N[c * 3], 0, N[a * 3 + 2] + N[b * 3 + 2] + N[c * 3 + 2]]);
    return rawMesh(P, N, U, C, I);
  };
  const backIds = [], rightIds = [], leftIds = [];
  for (let i = 0; i <= NX; i++) backIds.push(i);
  for (let j = 0; j <= NZ; j++) { rightIds.push(j * W + NX); leftIds.push(j * W); }

  // bottom (inside the rock, coarse): closes the volume for the inner-face pass
  const st = 4, BW = Math.floor(NX / st), BH = Math.floor(NZ / st), BP = [], BC = [], BU = [], BN = [];
  for (let j = 0; j <= BH; j++) for (let i = 0; i <= BW; i++) {
    const k = Math.min(NZ, j * st) * W + Math.min(NX, i * st);
    BP.push(gx[k], Math.min(H(gx[k], gz[k]) - 0.003, gy[k] - 0.001), gz[k]); BN.push(0, -1, 0); BC.push(1, 1, 1); BU.push(0, 0);
  }
  const BI = quads(BW, BH, (i, j) => j * (BW + 1) + i);
  orient(BP, BI, () => [0, -1, 0]);
  const bottom = rawMesh(BP, BN, BU, BC, BI);

  const volume = concat([top, face, wall(backIds), wall(rightIds), wall(leftIds), bottom]);

  // snow layer: lifted with the snow amount; triangles kept where any corner rises above the ice
  const SP = new Float32Array(NV * 3), SC = new Float32Array(NV * 3), SU = new Float32Array(NV * 2);
  const snowC = E.color(pal.snow), shadeC = E.color(pal.snowShade);
  const sy = (k) => gy[k] + gs[k] * 0.016 - 0.004;
  for (let k = 0; k < NV; k++) {
    SP[k * 3] = gx[k]; SP[k * 3 + 1] = sy(k); SP[k * 3 + 2] = gz[k];
    const c = mix3(shadeC, snowC, cl(gs[k] * 1.4 - 0.2));
    SC[k * 3] = c[0]; SC[k * 3 + 1] = c[1]; SC[k * 3 + 2] = c[2];
  }
  const SI = [];
  const thr = 0.25;
  for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) {
    const a = j * W + i, b = a + 1, c = a + W + 1, d = a + W;
    if (Math.max(gs[a], gs[b], gs[c]) > thr) SI.push(a, b, c);
    if (Math.max(gs[a], gs[c], gs[d]) > thr) SI.push(a, c, d);
  }
  orient(SP, SI, () => [0, 1, 0]);
  const snowTop = E.computeNormals(rawMesh(SP, new Float32Array(NV * 3), SU, SC, SI));
  // snow edge on the block cut (back and right), so no gap shows between the snow and the ice wall
  const snowEdge = (ids) => {
    const P = [], N = [], C = [], U = [], I = [];
    ids.forEach((k) => {
      const x = gx[k], z = gz[k], nn = rrNormal(x, z, hw, hd, r), yt = Math.max(sy(k), gy[k] - 0.003);
      P.push(x, yt, z, x, gy[k] - 0.003, z); N.push(...nn, ...nn); C.push(...snowC, ...shadeC); U.push(0, 0, 0, 1);
    });
    for (let s = 0; s + 1 < ids.length; s++) {
      if (Math.max(gs[ids[s]], gs[ids[s + 1]]) <= thr) continue;
      const a = s * 2, b = a + 2; I.push(a, a + 1, b + 1, a, b + 1, b);
    }
    orient(P, I, (a, b, c) => [N[a * 3] + N[b * 3] + N[c * 3], 0, N[a * 3 + 2] + N[b * 3 + 2] + N[c * 3 + 2]]);
    return rawMesh(P, N, U, C, I);
  };
  const snow = concat([snowTop, snowEdge(backIds), snowEdge(rightIds)]);
  return { volume, snow };
}

// ───────────────────────────── floes ─────────────────────────────
function buildFloe([x, z, size, turn, kind], i, pal, rng) {
  const { level } = COAST_DIMS;
  const top = E.color(pal.floeTop), side = E.color(pal.floeSide), under = E.color(pal.floeUnder);
  let m;
  if (kind === 'berg') {
    const b = E.icosphere({ radius: size, detail: 1, flat: true, displace: (v) => 0.28 * rng.simplex3(v[0] * 1.8 + i * 3, v[1] * 1.8, v[2] * 1.8) });
    m = E.transformMesh(b, E.mat4.trs([x, level + size * 0.2, z], [0.12, turn, 0.05], [1.1, 1.05, 0.85]));
  } else {
    const shape = [], nP = 9;
    for (let k = 0; k < nP; k++) {
      const a = (k / nP) * Math.PI * 2 + (rng.rand() - 0.5) * 0.35;
      const rr = size * (0.72 + 0.38 * rng.rand());
      shape.push([Math.cos(a) * rr, Math.sin(a) * rr * 0.82]);
    }
    const th = size * 0.62;
    const ex = E.extrude(shape, { depth: th, bevel: Math.min(0.008, th * 0.25), bevelSegments: 2 });
    // extrusion axis (z) -> up; top sits ~0.22 × size above the water
    m = E.transformMesh(ex, E.mat4.trs([x, level + size * 0.22 - th / 2, z], [-Math.PI / 2, turn, 0], [1, 1, 1]));
  }
  const n = E.makeNoise(17 + i);
  E.paintMesh(m, (p, nn) => {
    const h = p[1] - level, v = 1 + 0.04 * n.value2(p[0] * 50, p[2] * 50 + p[1] * 30);
    let c = h > 0 ? mix3(side, top, cl((nn[1] - 0.45) / 0.3)) : mix3(side, under, cl(-h / 0.02));
    return [c[0] * v, c[1] * v, c[2] * v];
  });
  return m;
}

// ───────────────────────────── createGlacier ─────────────────────────────
/**
 * Build the glacier diorama into `scene`.
 * opts: palette (partial GLACIER_PALETTE), seed, floor (true), environment (true), floes (true), autoUpdate (true),
 *       swell (amplitude, default 0.0022), absorption, refraction, caustics, iceDepth (ice absorption distance, default 0.14)
 * Returns { update(t, dt), onPointer(event, viewport) -> bool, dispose(), sim, items, ready, dims }.
 */
export function createGlacier(engine, scene, opts = {}) {
  const pal = { ...GLACIER_PALETTE, ...(opts.palette || {}) };
  // keys the shared coast geometry builder reads (its colours are repainted below)
  const geoPal = { ...pal, sand: pal.gravel, wetSand: pal.wetGravel, grass: pal.snow };
  const D = COAST_DIMS, base = D.base, level = D.level;
  const seed = opts.seed ?? 23;
  const shape = makeShape(seed);
  const geo = buildGeometry(shape, geoPal);
  paintTerrain(geo, shape, pal);
  const ice = buildIce(shape, pal);
  const items = [];
  const add = (m, mat, tr) => { const it = scene.add(m, mat, tr); items.push(it); return it; };

  if (opts.environment !== false) scene.setEnvironment(GLACIER_ENV);
  if (opts.floor !== false) add(E.plane({ width: 240, depth: 240 }), { color: '#0C1A2A', roughness: 0.92, castShadow: false });
  add(geo.terrain, { color: '#FFFFFF', roughness: 0.86 }, { position: [0, base, 0] });
  add(geo.skirt, { color: '#FFFFFF', roughness: 0.9 }, { position: [0, base, 0] });

  // glacier ice: translucent volume (blue absorption, inner scatter, refraction of the bed beneath)
  add(ice.volume, {
    color: pal.ice, roughness: 0.32, clearcoat: 0.2, clearcoatRoughness: 0.12, specular: 1,
    transmission: 0.85, ior: 1.31, thickness: 0.4, refraction: 0.9,
    attenuationColor: pal.iceDeep, attenuationDistance: opts.iceDepth ?? 0.14, scatter: 1.0, dispersion: 0.006,
    innerFaces: true,
  }, { position: [0, base, 0] });
  add(ice.snow, { color: '#FFFFFF', roughness: 0.78, specular: 0.7 }, { position: [0, base, 0] });

  // shore boulders (also block the sea where they rise above the water)
  const rng = E.makeNoise(seed + 31);
  const blockers = [];
  const wl = base + level;
  ROCKS.forEach(([x, z, rad], i) => {
    const m = E.icosphere({ radius: rad, detail: 2, flat: true, displace: (v) => 0.22 * rng.simplex3(v[0] * 2.1 + i * 3, v[1] * 2.1, v[2] * 2.1) });
    const tr = { position: [x, base + shape.height(x, z) + rad * 0.35, z], scale: [1.15, 0.8, 1], rotation: [0.2 * i, i * 1.3, 0.1 * i] };
    add(m, { color: pal.rock, roughness: 0.8, clearcoat: 0.12 }, tr);
    const M = E.mat4.trs(tr.position, tr.rotation, tr.scale), P = m.positions;
    let rw = 0;
    for (let k = 0; k < P.length; k += 3) { const p = E.mat4.transformPoint(M, [P[k], P[k + 1], P[k + 2]]); if (Math.abs(p[1] - wl) < 0.025) rw = Math.max(rw, Math.hypot(p[0] - x, p[2] - z)); }
    if (rw > 0) blockers.push([x, z, rw * 0.75]);
  });

  // floating floes and a small berg (opaque ice: the water refracts their submerged part)
  const floes = [];
  if (opts.floes !== false) {
    const frng = E.makeNoise(seed + 7);
    GLACIER_FLOES.forEach((f, i) => {
      const m = buildFloe(f, i, pal, frng);
      const it = add(m, { color: '#FFFFFF', roughness: 0.32, clearcoat: 0.3, clearcoatRoughness: 0.2 }, { position: [0, base, 0] });
      floes.push({ it, phase: f[0] * 5.3 + f[1] * 3.1, amp: 0.0022 / Math.max(0.6, f[2] / 0.06) });
      // block the sea a little inside the narrowest waterline extent (no bare-bed hole beside the floe)
      const P = m.positions;
      let rmin = Infinity;
      for (let k = 0; k < P.length; k += 3) if (Math.abs(P[k + 1] - level) < 0.012) rmin = Math.min(rmin, Math.hypot(P[k] - f[0], P[k + 2] - f[1]));
      blockers.push([f[0], f[1], Math.min(f[2] * 0.5, Number.isFinite(rmin) ? rmin * 0.85 : f[2] * 0.5)]);
    });
  }

  // ── sim setup (same as coast) ──
  const nx = D.nx, nz = D.nz, dx = geo.dx, dz = geo.dz, hw = geo.hw, hd = geo.hd;
  const N = nx * nz, bed = new Float32Array(N), bedS = new Float32Array(N), wet = new Uint8Array(N), inside = new Uint8Array(N);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const c = j * nx + i, x = -hw + (i + 0.5) * dx, z = -hd + (j + 0.5) * dz;
    inside[c] = rrSdf(x, z, hw, hd, geo.r) <= 0 ? 1 : 0;
    let b = level - shape.height(x, z);
    for (const [bx, bz, br] of blockers) if (Math.hypot(x - bx, z - bz) < br) b = Math.min(b, -0.02);
    bedS[c] = Math.max(-0.05, b);
    bed[c] = Math.max(0, b);
    wet[c] = inside[c] && b > 0.004 ? 1 : 0;
  }
  const sim = new CoastSim({ nx, nz, dx, dz, bed, wet });
  const ghosts = [];
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const c = j * nx + i; if (inside[c]) continue;
    const nb = [];
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
      const ii = i + a, jj = j + b; if ((a || b) && ii >= 0 && jj >= 0 && ii < nx && jj < nz && inside[jj * nx + ii]) nb.push(jj * nx + ii);
    }
    if (nb.length) ghosts.push(c, nb);
  }
  const tex = new Float32Array(N * 4);
  const pack = () => {
    const h = sim.h, f = sim.foam;
    for (let c = 0; c < N; c++) { const o = c * 4; tex[o] = inside[c] ? h[c] : 0; tex[o + 1] = inside[c] ? f[c] : 0; tex[o + 2] = bedS[c]; tex[o + 3] = inside[c]; }
    for (let k = 0; k < ghosts.length; k += 2) {
      const c = ghosts[k], nb = ghosts[k + 1]; let sh = 0, sb = 0;
      for (const q of nb) { sh += h[q]; sb += bedS[q]; }
      tex[c * 4] = sh / nb.length; tex[c * 4 + 2] = sb / nb.length;
    }
  };

  // ── GPU resources (coast water shader, unchanged) ──
  const dev = engine.device;
  const simTex = dev.createTexture({ label: 'glacier-sim', size: [nx, nz], format: 'rgba32float', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
  const upload = () => { pack(); dev.queue.writeTexture({ texture: simTex }, tex, { bytesPerRow: nx * 16, rowsPerImage: nz }, [nx, nz, 1]); };
  const ubuf = dev.createBuffer({ label: 'glacier-water', size: 128, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const deep = E.color(pal.water), shal = E.color(pal.shallow), foamC = E.color(pal.foam);
  const sdir = V.norm([-0.45, 0, -0.9]);
  dev.queue.writeBuffer(ubuf, 0, new Float32Array([
    hw, hd, geo.r, dx,
    nx, nz, 1 / dx, 1 / dz,
    0, base, 0, base + level,
    deep[0], deep[1], deep[2], opts.absorption ?? 0.95,
    shal[0], shal[1], shal[2], opts.refraction ?? 1.0,
    foamC[0], foamC[1], foamC[2], opts.caustics ?? 1.0,
    sdir[0], sdir[2], opts.swell ?? 0.0022, 1.0,
    0, 0, 0, 0,
  ]));
  upload();
  const S = GPUShaderStage;
  const layout1 = dev.createBindGroupLayout({ label: 'glacier-water', entries: [
    { binding: 0, visibility: S.VERTEX | S.FRAGMENT, texture: { sampleType: 'unfilterable-float' } },
    { binding: 1, visibility: S.VERTEX | S.FRAGMENT, buffer: { type: 'uniform' } }] });
  const bg1 = dev.createBindGroup({ layout: layout1, entries: [{ binding: 0, resource: simTex.createView() }, { binding: 1, resource: { buffer: ubuf } }] });

  let pipe = null, disposed = false;
  const report = (m) => { E.gpuErrors.push('glacier: ' + m); console.error('[glacier] ' + m); };
  const ready = (async () => {
    const code = E.WGSL.frame + E.WGSL.trans + WATER_WGSL;
    const mod = dev.createShaderModule({ label: 'glacier-water', code });
    const info = await mod.getCompilationInfo();
    let bad = false;
    for (const m of info.messages) { const s = `wgsl ${m.type} L${m.lineNum}:${m.linePos} ${m.message}`; if (m.type === 'error') { bad = true; report(s); } else console.warn('[glacier] ' + s); }
    if (bad) return false;
    dev.pushErrorScope('validation');
    let p = null;
    try {
      p = await dev.createRenderPipelineAsync({
        label: 'glacier-water',
        layout: dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.frame, layout1, engine.layouts.trans] }),
        vertex: { module: mod, entryPoint: 'vs_water', buffers: [E.VERTEX_LAYOUT] },
        fragment: { module: mod, entryPoint: 'fs_water', targets: [{ format: engine.formats.color }] },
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
    const p = ctx.pass, g = engine.upload(geo.sea);
    p.setPipeline(pipe);
    p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, bg1); p.setBindGroup(2, ctx.bindGroups.trans);
    p.setVertexBuffer(0, g.vb); p.setIndexBuffer(g.ib, 'uint32'); p.drawIndexed(g.count);
  };
  scene.onTransparent = onTransparent;

  // ── per-frame ──
  let lastT = null;
  const update = (t, dt) => {
    if (disposed || t === lastT) return;
    if (dt == null) dt = lastT == null ? 1 / 60 : t - lastT;
    lastT = t;
    sim.advance(Math.min(dt, 0.1));
    upload();
    for (const f of floes) f.it.position = [0, base + f.amp * Math.sin(t * 0.85 + f.phase), 0];   // slow bob
    if (sim.energy > 1e-7 && !engine.viewports.some((v) => v.scene === scene && v.live)) queueMicrotask(() => { if (!disposed) scene.changed(); });
  };
  const prevUpdate = scene.update;
  if (opts.autoUpdate !== false) scene.update = (t, dt) => { if (prevUpdate) prevUpdate(t, dt); update(t, dt); };

  // ── pointer: press = ripple, drag = wake ──
  const drags = new Map();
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
    if (Math.abs(dy) < 1e-6) return null;
    const k = (wl - a[1]) / dy; if (k < 0) return null;
    const px = a[0] + (b[0] - a[0]) * k, pz = a[2] + (b[2] - a[2]) * k;
    const c = sim.cellAt(px, pz);
    if (c < 0 || !wet[c]) return null;
    return [px, pz];
  };
  const onPointer = (e, vp) => {
    if (disposed || !vp) return false;
    const type = e.type;
    if (type === 'pointerdown') {
      const p = hitWater(e, vp); if (!p) return false;
      sim.poke(p[0], p[1], -0.022, 0.045, 0.6);
      drags.set(e.pointerId, { p, t: performance.now() });
      scene.changed(); vp.invalidate?.();
      return true;
    }
    const d = drags.get(e.pointerId);
    if (type === 'pointerup' || type === 'pointercancel' || type === 'lostpointercapture') { drags.delete(e.pointerId); return !!d; }
    if (type !== 'pointermove' || !d) return false;
    const p = hitWater(e, vp), now = performance.now();
    if (!p) { d.p = null; d.t = now; return true; }
    if (d.p) {
      const len = Math.hypot(p[0] - d.p[0], p[1] - d.p[1]), speed = len / Math.max(0.008, (now - d.t) / 1000);
      const amp = -0.0055 * Math.max(0.25, Math.min(1, speed / 1.2));
      const n = Math.min(24, Math.ceil(len / 0.022));
      for (let k = 1; k <= n; k++) { const u = k / n; sim.poke(d.p[0] + (p[0] - d.p[0]) * u, d.p[1] + (p[1] - d.p[1]) * u, amp, 0.03, 0.08); }
    }
    d.p = p; d.t = now;
    scene.changed();
    return true;
  };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    for (const it of items) scene.remove(it);
    if (scene.onTransparent === onTransparent) scene.onTransparent = prevTrans || null;
    if (opts.autoUpdate !== false) scene.update = prevUpdate || null;
    simTex.destroy(); ubuf.destroy();
    scene.changed();
  };

  return { update, onPointer, dispose, sim, items, ready, dims: D };
}

/** Internals for offline checks (no GPU needed). */
export const _glacierInternal = { makeShape, buildIce, buildFloe, paintTerrain };
