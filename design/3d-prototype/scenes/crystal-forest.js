// Civilight 3D prototype — biome preset "크리스탈 숲" (crystal forest).
// The standard shallow rounded-square block (2.3 × 2.3, corner 0.24, no plinth, soft contact shadow only) carved out of
// a twilight forest of living crystal. Pale frosted mineral ground with crystalline speckle, gentle relief and a small
// still crystal-clear pond in the clearing. Crystal trees of four species (tall aqua spires, broad violet crowns, rose
// blossom trees, amber saplings) grow from faceted hexagonal / irregular prisms that branch like wood and carry crowns
// of shard leaves; crystal shrubs, quartz outcrops on pale rock, a fallen broken trunk and loose shards lie between
// them, and a dense meadow of crystal grass sways in the wind. Glass butterflies flutter round the crowns and light
// motes drift up through the trees. Tapping a crystal or the ground sends a chime: a ring of light spreads outward
// through every crystal, the grass, the ground and the pond, and the crowns answer as it reaches them.
//
// Rendering (all crystal parts are custom pipelines, so ~100 k crystal vertices cost three draws, not hundreds):
//  - Crystals (trees, shrubs, outcrops, the fallen trunk, loose shards) are ONE merged world-space mesh. Their front
//    faces go into depth in the opaque pass (scene.onOpaque, no colour), then the transparent pass shades the same mesh
//    with depthCompare 'less-equal', so only the nearest crystal surface is shaded (no sorting, no overdraw mess):
//    screen-space refraction of the opaque scene with RGB dispersion, Beer-Lambert absorption from the shard radius,
//    facet normals from derivatives, rainbow facet glints, a faint inner core glow, the chime ring.
//  - Crystal grass: one merged mesh of ~40 k shard blades drawn opaque (onOpaque) with vertex-shader wind sway.
//  - Ground overlay (additive): twinkling mineral glints + the chime ring on the soil.
//  - Pond: refraction, absorption, sky Fresnel, analytic mirror of nearby trunks/branches, chime rings on the water.
//  - Glass butterflies (instanced, CPU flight paths) and light motes (instanced, GPU-only drift).
// Lights: up to 6 shadow-less crown lights + 1 chime flash light (engine limit 8).
//
//   import { createCrystalForest, CRYSTAL_FOREST_DIMS } from './scenes/crystal-forest.js';
//   const cf = createCrystalForest(engine, scene, { sound: true });
//   vp = engine.addViewport({ ..., onTap: (e) => cf.onPointer(e, vp) });   // a tap sends the chime
//   cf.dispose();
//
// createCrystalForest wires scene.update (chained) unless opts.autoUpdate === false; then call cf.update(t, dt) yourself.
// Motion (sway, glow, butterflies, motes, the chime) only animates while the viewport renders (engine.focus(vp) / live).

import * as E from '../engine.js';

const V = E.vec3;

// ───────────────────────────── layout (world units) ─────────────────────────────
export const CRYSTAL_FOREST_DIMS = {
  slab: { width: 2.3, depth: 2.3, radius: 0.24 },   // footprint (same as the coast card)
  base: 0.012,      // world y of the block bottom
  ground: 0.47,     // mean ground above the block bottom (shallow block ≈ 0.22 × width)
  level: 0.432,     // still pond surface above the block bottom
  pond: { x: 0.12, z: 0.36, r: 0.25 },
  n: 160,           // ground grid cells per side
};

export const CRYSTAL_FOREST_PALETTE = {
  soil: '#AEB4CC',      // pale mineral soil
  frost: '#DEE4F4',     // frosted crust
  dark: '#7A7C94',      // crevices
  vein: '#EEF1FA',      // quartz veins
  bed: '#B4C6D2', deepBed: '#7C9CB8', wet: '#7E8199',
  cut: '#9893A6',       // clean cut on the sides (no strata)
  rock: '#C6CBDD',      // pale quartz rock under the outcrops
  grass: '#D6E4EE',     // crystal grass (frost white, tinted toward nearby trees)
  water: '#5C8FC2',     // colour kept after ~1 unit of pond water
  quartz: '#E4ECFF',
  aqua: '#6FE2E0', sky: '#7FCBFF', violet: '#AE90FF', lilac: '#C7A2FF', rose: '#FF92BE', blush: '#FFA9B8', amber: '#FFC066', honey: '#FFB45A',
};

export const CRYSTAL_FOREST_ENV = {
  skyTop: '#0A1230', skyHorizon: '#46557F', ground: '#081020',
  sunDir: [-0.28, 0.8, 0.52], sunColor: '#FFEDE2', sunIntensity: 2.0,
  softbox: 0.9, fog: 0.035, fogColor: '#1A2344',
};

// trees: species, x, z, height, colour key
export const CRYSTAL_FOREST_TREES = [
  // aqua spire grove (back right)
  { sp: 'spire', x: 0.3, z: -0.7, h: 1.6, key: 'aqua' },
  { sp: 'spire', x: 0.68, z: -0.36, h: 1.22, key: 'sky' },
  { sp: 'spire', x: -0.06, z: -0.56, h: 1.08, key: 'aqua' },
  { sp: 'spire', x: 0.8, z: -0.82, h: 0.92, key: 'sky' },
  // violet broad crowns (left)
  { sp: 'broad', x: -0.56, z: -0.1, h: 1.18, key: 'violet' },
  { sp: 'broad', x: -0.66, z: -0.74, h: 0.88, key: 'lilac' },
  // rose blossom trees (right front)
  { sp: 'bloom', x: 0.74, z: 0.3, h: 0.86, key: 'rose' },
  { sp: 'bloom', x: 0.88, z: 0.66, h: 0.5, key: 'blush' },
  // amber (front left)
  { sp: 'bloom', x: -0.8, z: 0.66, h: 0.62, key: 'amber' },
  { sp: 'bloom', x: -0.5, z: 0.82, h: 0.4, key: 'honey' },
  // weeping lilac crystal by the pond, a young spire on the right edge, a small violet crown at the back
  { sp: 'weep', x: 0.2, z: -0.1, h: 0.8, key: 'lilac' },
  { sp: 'spire', x: 0.98, z: -0.5, h: 0.62, key: 'aqua' },
  { sp: 'broad', x: -0.28, z: -0.86, h: 0.6, key: 'violet' },
  // saplings at the grove edges
  { sp: 'sapling', x: 0.26, z: 0.96, h: 0.3, key: 'honey' },
  { sp: 'sapling', x: -0.22, z: -0.2, h: 0.24, key: 'aqua' },
  { sp: 'sapling', x: 0.92, z: 0.0, h: 0.26, key: 'rose' },
  { sp: 'sapling', x: -0.3, z: 0.38, h: 0.22, key: 'violet' },
  { sp: 'sapling', x: -0.92, z: 0.24, h: 0.28, key: 'amber' },
  { sp: 'sapling', x: 0.06, z: -0.92, h: 0.27, key: 'sky' },
];

// quartz outcrops: x, z, rock radius, crystal count, colour key (null = clear quartz)
const OUTCROPS = [[0.62, 0.96, 0.08, 9, null], [-0.88, -0.38, 0.08, 8, 'lilac'], [0.44, 0.08, 0.05, 6, null], [-0.1, 0.9, 0.06, 6, 'amber'], [0.1, -0.3, 0.045, 5, 'aqua']];
// crystal shrubs: x, z, size, colour key
const SHRUBS = [[0.52, -0.1, 0.9, 'aqua'], [-0.35, -0.42, 1.0, 'violet'], [0.98, 0.42, 0.8, 'rose'], [-0.58, 0.36, 0.9, 'amber'], [0.2, 0.74, 0.7, 'blush'],
  [-0.9, -0.92, 0.8, 'lilac'], [0.55, -0.92, 0.8, 'sky'], [-0.38, 0.06, 0.7, 'violet'], [0.98, -0.18, 0.7, 'sky'], [-0.2, -0.88, 0.75, 'aqua'],
  [0.5, 0.62, 0.6, 'rose'], [-0.62, 0.9, 0.7, 'amber']];
// fallen broken trunk: from root to tip (x, z), radius, colour key
const FALLEN = { a: [-0.62, 0.36], b: [-0.12, 0.74], r: 0.042, key: 'violet' };

const MAX_SEG = 24;      // pond mirror segments
const MAX_BF = 8;        // butterflies
const MOTES = 150;

// ───────────────────────────── small helpers ─────────────────────────────
const sm = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const cl = (x) => Math.max(0, Math.min(1, x));
const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

function rrSdf(x, z, hw, hd, r) {
  const qx = Math.abs(x) - (hw - r), qz = Math.abs(z) - (hd - r);
  return Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - r;
}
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
/** Two unit vectors perpendicular to dir. */
function basis(dir) {
  const a = V.norm(dir);
  const ref = Math.abs(a[1]) < 0.95 ? [0, 1, 0] : [1, 0, 0];
  const u = V.norm(V.cross(ref, a));
  return [u, V.cross(a, u)];
}
const rotAround = (u, w, ang) => { const c = Math.cos(ang), s = Math.sin(ang); return [u[0] * c + w[0] * s, u[1] * c + w[1] * s, u[2] * c + w[2] * s]; };

/** Mesh builder whose triangles are oriented away from a given inside point (CCW outside). */
class MB {
  constructor() { this.P = []; this.N = []; this.U = []; this.C = []; this.I = []; }
  get count() { return this.P.length / 3; }
  v(p, n, u0, u1, c) { this.P.push(p[0], p[1], p[2]); this.N.push(n[0], n[1], n[2]); this.U.push(u0, u1); this.C.push(c[0], c[1], c[2]); return this.count - 1; }
  t(a, b, c, inside) {
    const P = this.P;
    const pa = [P[a * 3], P[a * 3 + 1], P[a * 3 + 2]], pb = [P[b * 3], P[b * 3 + 1], P[b * 3 + 2]], pc = [P[c * 3], P[c * 3 + 1], P[c * 3 + 2]];
    const g = V.cross(V.sub(pb, pa), V.sub(pc, pa));
    const cen = [(pa[0] + pb[0] + pc[0]) / 3 - inside[0], (pa[1] + pb[1] + pc[1]) / 3 - inside[1], (pa[2] + pb[2] + pc[2]) / 3 - inside[2]];
    if (V.dot(g, cen) < 0) this.I.push(a, c, b); else this.I.push(a, b, c);
  }
  mesh() { return rawMesh(this.P, this.N, this.U, this.C, this.I); }
}

// ───────────────────────────── ground shape ─────────────────────────────
function makeShape(seed) {
  const n = E.makeNoise(seed);
  const D = CRYSTAL_FOREST_DIMS, Pd = D.pond;
  const groves = CRYSTAL_FOREST_TREES.filter((t) => t.sp !== 'sapling');
  const pondD = (x, z) => {
    const dx = x - Pd.x, dz = z - Pd.z, a = Math.atan2(dz, dx);
    return Math.hypot(dx, dz) / (Pd.r * (1 + 0.14 * n.fbm2(Math.cos(a) * 1.3 + 9, Math.sin(a) * 1.3 + 9, { octaves: 2 })));
  };
  const height = (x, z) => {   // y above the block bottom
    let h = D.ground + 0.03 * n.fbm2(x * 1.2 + 3, z * 1.2 - 1, { octaves: 3 }) + 0.008 * n.fbm2(x * 6 + 1, z * 6, { octaves: 3 });
    // low mounds under the groves (roots lift the soil)
    for (const t of groves) h += 0.022 * (t.h / 1.2) * Math.exp(-((x - t.x) ** 2 + (z - t.z) ** 2) / 0.05);
    // pond dish
    const pd = pondD(x, z);
    h -= 0.095 * sm(1.1, 0.3, pd);
    return h;
  };
  const normal = (x, z, e = 0.01) => V.norm([-(height(x + e, z) - height(x - e, z)) / (2 * e), 1, -(height(x, z + e) - height(x, z - e)) / (2 * e)]);
  return { height, normal, pondD, noise: n };
}

function buildGrid() {
  const D = CRYSTAL_FOREST_DIMS, { slab } = D, N = D.n;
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

/** Ground top + clean cut sides + bottom cap. Colours bake the soft coloured light pools under the trees. */
function buildBlock(shape, pal, trees) {
  const D = CRYSTAL_FOREST_DIMS, G = buildGrid(), nz = shape.noise;
  const col = (k) => E.color(pal[k]);
  const soil = col('soil'), frost = col('frost'), dark = col('dark'), vein = col('vein'), bed = col('bed'), deep = col('deepBed'), wet = col('wet');
  const pools = trees.filter((t) => t.sp !== 'sapling').map((t) => ({ x: t.x, z: t.z, c: E.color(pal[t.key]), k: t.h }));
  const groundCol = (x, z, y) => {
    const below = D.level - y;
    if (below > 0.003) return mix3(bed, deep, cl((below - 0.01) / 0.07));
    let c = mix3(soil, frost, cl(0.5 + 0.9 * nz.fbm2(x * 2.2 + 7, z * 2.2, { octaves: 4 })));
    // crevices and mineral veins (ridged noise lines)
    const rid = 1 - Math.abs(nz.fbm2(x * 4.5 - 2, z * 4.5 + 5, { octaves: 3 }));
    c = mix3(c, vein, sm(0.86, 0.97, rid) * 0.55);
    c = mix3(c, dark, sm(0.15, -0.35, nz.fbm2(x * 7 + 1, z * 7 - 3, { octaves: 2 })) * 0.35);
    // crystalline speckle
    const sp = cl((nz.value2(x * 61 + 3, z * 61) - 0.55) * 4);
    c = mix3(c, vein, sp * 0.5);
    // wet rim of the pond
    c = mix3(c, wet, sm(0.012, 0.0, -below) * 0.7);
    // coloured light pools + soft occlusion under the crowns
    let occ = 1;
    for (const p of pools) {
      const d2 = (x - p.x) ** 2 + (z - p.z) ** 2;
      const w = Math.exp(-d2 / (0.09 * p.k)) * 0.32;
      c = mix3(c, mix3(c, p.c, 0.85), w);
      occ -= 0.18 * Math.exp(-d2 / 0.006);
    }
    const v = (1 + 0.04 * nz.value2(x * 13, z * 13)) * occ;
    return c.map((t) => t * v);
  };
  const P = [], N = [], U = [], C = [];
  for (let k = 0; k < G.gx.length; k++) {
    const x = G.gx[k], z = G.gz[k], y = shape.height(x, z);
    P.push(x, y, z); N.push(...shape.normal(x, z, G.dx * 0.7)); U.push((x + G.hw) / (2 * G.hw), (z + G.hd) / (2 * G.hd)); C.push(...groundCol(x, z, y));
  }
  const I = G.I.slice();
  orient(P, I, () => [0, 1, 0]);
  const top = rawMesh(P, N, U, C, I);

  // sides: a plain clean cut (no strata), slightly darker toward the bottom, blended into the soil at the rim
  const cutC = col('cut');
  const SP = [], SN = [], SU = [], SC = [], SI = [];
  const R = G.ring.length, ROWS = 10, RS = ROWS + 1;
  for (let k = 0; k < R; k++) {
    const q = G.ring[k], x = G.gx[q], z = G.gz[q], nrm = rrNormal(x, z, G.hw, G.hd, G.r), f = shape.height(x, z);
    for (let j = 0; j <= ROWS; j++) {
      const y = f * (1 - j / ROWS);
      const g = (0.78 + 0.22 * y / f) * (1 + 0.03 * nz.value2(x * 40 + z * 31, y * 55));
      let cc = cutC.map((v) => v * g);
      cc = mix3(cc, groundCol(x, z, f), sm(0.02, 0.0, f - y));
      SP.push(x, y, z); SN.push(...nrm); SU.push(k / R, y); SC.push(...cc);
    }
  }
  for (let k = 0; k < R; k++) {
    const a = k * RS, b = ((k + 1) % R) * RS;
    for (let j = 0; j < ROWS; j++) SI.push(a + j, a + j + 1, b + j + 1, a + j, b + j + 1, b + j);
  }
  orient(SP, SI, (a, b, c) => [SN[a * 3] + SN[b * 3] + SN[c * 3], 0, SN[a * 3 + 2] + SN[b * 3 + 2] + SN[c * 3 + 2]]);
  const capStart = SP.length / 3, capI = [], capC = cutC.map((v) => v * 0.5);
  SP.push(0, 0, 0); SN.push(0, -1, 0); SU.push(0.5, 0.5); SC.push(...capC);
  for (let k = 0; k < R; k++) { const q = G.ring[k]; SP.push(G.gx[q], 0, G.gz[q]); SN.push(0, -1, 0); SU.push(0, 0); SC.push(...capC); }
  for (let k = 0; k < R; k++) capI.push(capStart, capStart + 1 + k, capStart + 1 + ((k + 1) % R));
  orient(SP, capI, () => [0, -1, 0]);
  SI.push(...capI);
  return { top, skirt: rawMesh(SP, SN, SU, SC, SI), groundCol };
}

// ───────────────────────────── crystal geometry ─────────────────────────────
// Crystal vertex data (world space): normal = smooth radial normal (drives the inner core glow; the shading normal is the
// flat facet normal from derivatives), uv.x = part class (0 trunk, 1 branch, 2 leaf, 3 loose shard) + shard radius (< 1),
// uv.y = 0 root .. 1 tip of the plant, colour = linear tint.

/**
 * Faceted prism along a polyline: irregular n-gon section whose facets run the whole length (like a grown crystal),
 * kinks at the nodes, pointed termination at the end, closed root.
 */
function prism(mb, pts, radii, o) {
  const { sides = 6, tint, cls = 1, tip = 0, rnd, a0 = 0, a1 = 1, flat = 1 } = o;
  const S = sides, ph = rnd() * 6.283;
  const ang = [], mul = [];
  for (let k = 0; k < S; k++) { ang.push(ph + (k / S) * 6.283 + (rnd() - 0.5) * (2.6 / S)); mul.push(0.8 + 0.34 * rnd()); }
  const n = pts.length;
  const tan = pts.map((p, i) => V.norm(V.sub(pts[Math.min(n - 1, i + 1)], pts[Math.max(0, i - 1)])));
  let [u, w] = basis(tan[0]);
  let len = 0;
  const acc = [0];
  for (let i = 1; i < n; i++) { len += V.len(V.sub(pts[i], pts[i - 1])); acc.push(len); }
  const rings = [];
  for (let i = 0; i < n; i++) {
    if (i > 0) {   // parallel transport
      const t = tan[i];
      u = V.norm(V.sub(u, V.scale(t, V.dot(u, t))));
      w = V.cross(t, u);
    }
    const al = a0 + (a1 - a0) * (acc[i] / Math.max(len, 1e-6));
    const ring = [];
    for (let k = 0; k < S; k++) {
      const d = V.add(V.scale(u, Math.cos(ang[k]) * mul[k]), V.scale(w, Math.sin(ang[k]) * mul[k] * flat));
      const p = V.add(pts[i], V.scale(d, radii[i]));
      ring.push(mb.v(p, V.norm(d), cls + Math.min(0.95, radii[i]), al, tint));
    }
    rings.push(ring);
  }
  for (let i = 0; i < n - 1; i++) {
    const mid = V.scale(V.add(pts[i], pts[i + 1]), 0.5);
    for (let k = 0; k < S; k++) {
      const k1 = (k + 1) % S, a = rings[i][k], b = rings[i][k1], c = rings[i + 1][k1], d = rings[i + 1][k];
      mb.t(a, b, c, mid); mb.t(a, c, d, mid);
    }
  }
  // termination: pointed apex (slightly off-axis, like a natural crystal tip) or a flat broken face (tip <= 0)
  const last = pts[n - 1], tl = tan[n - 1];
  const rr = radii[n - 1];
  const apexP = tip > 0 ? V.add(V.add(last, V.scale(tl, tip)), V.add(V.scale(u, (rnd() - 0.5) * rr * 0.6), V.scale(w, (rnd() - 0.5) * rr * 0.6)))
    : V.add(V.add(last, V.scale(tl, rr * (-tip * 0.3 + 0.15 * rnd()))), V.add(V.scale(u, (rnd() - 0.5) * rr * 0.8), V.scale(w, (rnd() - 0.5) * rr * 0.8)));
  const apex = mb.v(apexP, tl, cls + Math.min(0.95, rr * 0.5), a1, tint);
  const inner = V.sub(last, V.scale(tl, rr * 0.5 + 0.001));
  for (let k = 0; k < S; k++) mb.t(rings[n - 1][k], rings[n - 1][(k + 1) % S], apex, inner);
  // root
  const t0 = tan[0], rootP = V.sub(pts[0], V.scale(t0, radii[0] * 0.6));
  const root = mb.v(rootP, V.scale(t0, -1), cls + Math.min(0.95, radii[0]), a0, tint);
  const in0 = V.add(pts[0], V.scale(t0, radii[0] * 0.5 + 0.001));
  for (let k = 0; k < S; k++) mb.t(rings[0][k], rings[0][(k + 1) % S], root, in0);
  return { length: len, end: apexP };
}

/** Shard leaf: flattened bipyramid (6-ring for broad leaves, 4-ring for small ones) from p along dir. */
function leaf(mb, p, dir, L, wd, tint, al, rnd, ring = 4) {
  const d = V.norm(dir);
  let [u, w] = basis(d);
  const roll = rnd() * 6.283;
  const uu = rotAround(u, w, roll), ww = V.cross(d, uu);
  const th = 0.28 + 0.12 * rnd();
  const m = V.add(p, V.scale(d, L * (0.3 + 0.12 * rnd())));
  const tipP = V.add(p, V.add(V.scale(d, L), [0, L * 0.06, 0]));
  const cls = 2 + Math.min(0.95, wd * 0.6);
  const ids = [];
  for (let k = 0; k < ring; k++) {
    const a = (k / ring) * 6.283;
    const dd = V.add(V.scale(uu, Math.cos(a)), V.scale(ww, Math.sin(a) * th));
    const pk = V.add(m, V.scale(dd, wd * (ring === 6 && k % 3 === 0 ? 1.0 : 0.92)));
    ids.push(mb.v(pk, V.norm(dd), cls, al, tint));
  }
  const b = mb.v(p, V.scale(d, -1), cls, al - 0.02, tint), t = mb.v(tipP, d, cls, al + 0.02, tint);
  for (let k = 0; k < ring; k++) {
    const k1 = (k + 1) % ring;
    mb.t(ids[k], ids[k1], t, m); mb.t(ids[k], ids[k1], b, m);
  }
}

/** A cluster of shard leaves around p, spraying outward from dir. */
function leafCluster(mb, p, dir, count, size, tint, al, rnd, upBias = 0.35) {
  for (let i = 0; i < count; i++) {
    const r = [rnd() * 2 - 1, rnd() * 2 - 1, rnd() * 2 - 1];
    const d = V.norm(V.add(V.add(V.scale(V.norm(dir), 0.7), V.scale(r, 0.95)), [0, upBias, 0]));
    const q = V.add(p, V.scale(r, size * 0.35));
    const L = size * (0.65 + 0.7 * rnd());
    const tv = 0.86 + 0.28 * rnd(), lift = rnd() < 0.25 ? 0.25 : 0;
    const tt = mix3(tint.map((c) => c * tv), [1, 1, 1], 0.12 + lift);
    leaf(mb, q, d, L, L * (0.2 + 0.1 * rnd()), tt, al, rnd, L > 0.05 ? 6 : 4);
  }
}

/** Build one crystal tree; returns pick / light / mirror info. */
function buildTree(mb, cfg, y0, tint, rnd) {
  const { sp, x, z, h } = cfg;
  const info = { cfg, segs: [], leaves: [], x, z, y0, h };
  // extended world only (absent on the block's own trees): lod < 1 thins the shard leaves of far trees, ls scales them
  const lk = cfg.lod ?? 1, ls = cfg.ls ?? 1;
  const LC = lk === 1 && ls === 1 ? leafCluster : (m, p, d, count, size, ...r) => leafCluster(m, p, d, Math.max(1, Math.round(count * lk)), size * ls, ...r);
  const up = [0, 1, 0];
  const leafAt = (p) => info.leaves.push(p);
  const addSeg = (a, b, r) => info.segs.push({ a, b, r });

  // generic wandering path from p along dir: nodes, length, upward pull, wiggle
  const path = (p, dir, len, nodes, upPull, wig) => {
    const pts = [p];
    let d = V.norm(dir);
    for (let i = 1; i <= nodes; i++) {
      d = V.norm(V.add(V.add(d, V.scale(up, upPull)), [(rnd() - 0.5) * wig, (rnd() - 0.5) * wig * 0.5, (rnd() - 0.5) * wig]));
      pts.push(V.add(pts[i - 1], V.scale(d, len / nodes)));
    }
    return pts;
  };
  const taper = (n, r0, r1) => Array.from({ length: n }, (_, i) => r0 + (r1 - r0) * (i / (n - 1)));
  const childDir = (d, theta, phi) => { const [u, w] = basis(d); const off = rotAround(u, w, phi); return V.norm(V.add(V.scale(d, Math.cos(theta)), V.scale(off, Math.sin(theta)))); };
  const rootFlare = (r0, count, len) => {   // crystal roots: short prisms angled out into the soil
    for (let i = 0; i < count; i++) {
      const a = (i / count) * 6.283 + rnd() * 0.8;
      const d = V.norm([Math.cos(a), -0.55 - 0.3 * rnd(), Math.sin(a)]);
      const p0 = [x + Math.cos(a) * r0 * 0.3, y0 + len * (0.35 + 0.2 * rnd()), z + Math.sin(a) * r0 * 0.3];
      const pts = [p0, V.add(p0, V.scale(d, len * (0.6 + 0.5 * rnd())))];
      prism(mb, pts, [r0 * 0.55, r0 * 0.3], { sides: 5, tint, cls: 0, tip: r0 * 0.8, rnd, a0: 0.02, a1: 0 });
    }
  };

  if (sp === 'spire') {
    // straight slender trunk with a long termination; whorls of short up-swept branches forming a cone
    const r0 = 0.024 + 0.014 * h;
    const tr = path([x, y0 - 0.04, z], [0, 1, 0], h * 0.9, 12, 0.6, 0.06);
    const trR = tr.map((_, i) => r0 * (1 - (i / (tr.length - 1)) * 0.82) + 0.003);
    prism(mb, tr, trR, { sides: 6, tint: tint.map((c) => c * 0.92), cls: 0, tip: h * 0.12, rnd, a0: 0, a1: 1 });
    addSeg(tr[0], tr[tr.length - 1], r0 * 0.8);
    rootFlare(r0, 4, 0.06);
    let phi = rnd() * 6.28;
    for (let u = 0.2 + rnd() * 0.04; u < 0.94; u += 0.055 + 0.02 * rnd()) {
      const idx = u * (tr.length - 1), i0 = Math.floor(idx), f = idx - i0;
      const p = V.add(V.scale(tr[i0], 1 - f), V.scale(tr[Math.min(tr.length - 1, i0 + 1)], f));
      const rAt = trR[i0] * (1 - f) + trR[Math.min(tr.length - 1, i0 + 1)] * f;
      const cnt = 3 + Math.floor(rnd() * 2.5);
      for (let b = 0; b < cnt; b++) {
        phi += 2.39996 + (rnd() - 0.5) * 0.5;
        const el = 0.55 + 0.35 * rnd() + u * 0.35;   // steeper near the top
        const d = V.norm([Math.cos(phi) * Math.cos(el), Math.sin(el), Math.sin(phi) * Math.cos(el)]);
        const L = (h * 0.34 * Math.pow(1 - u, 0.85) + 0.035) * (0.75 + 0.5 * rnd());
        const br = path(V.add(p, V.scale(d, rAt * 0.5)), d, L, 4, 0.12, 0.14);
        const bR = taper(br.length, rAt * 0.42 + 0.003, 0.0035);
        const e = prism(mb, br, bR, { sides: 5, tint, cls: 1, tip: 0.012 + L * 0.08, rnd, a0: u, a1: Math.min(1, u + 0.15) });
        if (u < 0.55) addSeg(br[0], e.end, bR[0]);
        // shard needles along the branch and a tuft at its tip
        for (let k = 1; k < br.length; k++) {
          const nd = 1 + Math.floor(rnd() * 2);
          for (let q = 0; q < nd; q++) {
            if (lk < 1 && rnd() > lk) continue;
            const ld = V.norm(V.add(childDir(d, 0.7 + 0.5 * rnd(), rnd() * 6.28), [0, 0.5, 0]));
            const sz = (0.03 + 0.025 * rnd()) * (0.7 + 0.5 * (1 - u)) * ls;
            leaf(mb, br[k], ld, sz, sz * 0.22, tint.map((c) => c * (0.9 + 0.25 * rnd())), u + 0.1, rnd, 4);
            leafAt(br[k]);
          }
        }
        LC(mb, e.end, d, 3 + Math.floor(rnd() * 3), 0.04 * (0.8 + 0.5 * (1 - u)), tint, Math.min(1, u + 0.2), rnd, 0.6);
      }
    }
    LC(mb, tr[tr.length - 1], [0, 1, 0], 6, 0.05, tint, 1, rnd, 0.9);
    return info;
  }

  // recursive branching trees (broad, bloom, sapling)
  const P = sp === 'broad'
    ? { trunk: 0.36, r0: 0.032 + 0.03 * h, kids: [3, 3, 2], spread: [0.62, 0.55, 0.5], ratio: 0.72, len0: 0.38, up: 0.1, wig: 0.22, cluster: 18, leaf: 0.075, nodes: 5, sprig: 3 }
    : sp === 'bloom'
      ? { trunk: 0.38, r0: 0.026 + 0.03 * h, kids: [3, 3, 2], spread: [0.5, 0.6, 0.62], ratio: 0.7, len0: 0.36, up: 0.16, wig: 0.26, cluster: 18, leaf: 0.056, nodes: 4, sprig: 3 }
      : sp === 'weep'
        ? { trunk: 0.55, r0: 0.024 + 0.025 * h, kids: [5, 2], spread: [1.05, 0.45], ratio: 0.85, len0: 0.5, up: 0.05, upTip: -0.34, wig: 0.16, cluster: 12, leaf: 0.05, nodes: 6, sprig: 5, leafUp: -0.9 }
        : { trunk: 0.45, r0: 0.012 + 0.03 * h, kids: [3, 2], spread: [0.55, 0.6], ratio: 0.7, len0: 0.42, up: 0.14, wig: 0.2, cluster: 10, leaf: 0.04, nodes: 3, sprig: 1 };
  const lean = [(rnd() - 0.5) * 0.18, 1, (rnd() - 0.5) * 0.18];
  const tr = path([x, y0 - 0.04, z], lean, h * P.trunk + 0.04, sp === 'sapling' ? 3 : 6, 0.35, 0.12);
  const trR = taper(tr.length, P.r0, P.r0 * 0.72);
  prism(mb, tr, trR, { sides: sp === 'broad' ? 7 : 6, tint: tint.map((c) => c * 0.9), cls: 0, tip: -1, rnd, a0: 0, a1: P.trunk });
  addSeg(tr[0], tr[tr.length - 1], P.r0 * 0.8);
  if (sp !== 'sapling') rootFlare(P.r0, sp === 'broad' ? 5 : 4, 0.05 + P.r0);
  const grow = (p, d, len, r, depth, al) => {
    const nodes = depth === 0 ? Math.max(2, P.nodes - 2) : P.nodes;
    const pts = path(p, d, len, nodes, depth === 0 && P.upTip !== undefined ? P.upTip : P.up, P.wig);
    const rr = taper(pts.length, r, depth === 0 ? Math.max(0.003, r * 0.45) : r * 0.62);
    const alEnd = Math.min(1, al + 0.22);
    const e = prism(mb, pts, rr, { sides: depth === 0 ? 5 : 6, tint, cls: depth === P.kids.length - 1 ? 0 : 1, tip: depth === 0 ? 0.01 + r * 1.5 : -1, rnd, a0: al, a1: alEnd });
    if (depth >= P.kids.length - 2) addSeg(pts[0], pts[pts.length - 1], r);
    const endDir = V.norm(V.sub(pts[pts.length - 1], pts[pts.length - 2]));
    if (depth === 0) {
      const lu = P.leafUp ?? 0.35;
      LC(mb, e.end, endDir, P.cluster + Math.floor(rnd() * 5), P.leaf * (0.9 + 0.3 * rnd()), tint, 1, rnd, lu);
      leafAt(e.end);
      for (let k = 1; k < pts.length - 1; k++) {
        LC(mb, pts[k], endDir, P.sprig + 2, P.leaf * 0.75, tint, alEnd - 0.05, rnd, lu);
        leafAt(pts[k]);
      }
      return;
    }
    const nk = P.kids[P.kids.length - depth];
    const phi0 = rnd() * 6.28;
    for (let c = 0; c < nk; c++) {
      const at = c === nk - 1 ? pts.length - 1 : Math.max(1, Math.round((pts.length - 1) * (0.5 + 0.4 * rnd())));
      const theta = P.spread[P.kids.length - depth] * (0.7 + 0.6 * rnd());
      const dd = childDir(c === nk - 1 ? endDir : V.norm(V.sub(pts[at], pts[at - 1])), theta, phi0 + (c / nk) * 6.283 + (rnd() - 0.5) * 0.8);
      grow(pts[at], dd, len * P.ratio * (0.8 + 0.4 * rnd()), rr[at] * 0.82, depth - 1, alEnd);
    }
    // small sprigs along the limb
    if (depth === 1) for (let k = 1; k < pts.length - 1; k++) if (rnd() < 0.6) { LC(mb, pts[k], endDir, P.sprig + 1, P.leaf * 0.7, tint, alEnd, rnd); leafAt(pts[k]); }
  };
  const top = tr[tr.length - 1], td = V.norm(V.sub(top, tr[tr.length - 2]));
  const nk0 = P.kids[0];
  const phi0 = rnd() * 6.28;
  for (let c = 0; c < nk0; c++) {
    const d = childDir(td, P.spread[0] * (0.75 + 0.5 * rnd()), phi0 + (c / nk0) * 6.283 + (rnd() - 0.5) * 0.6);
    grow(top, d, h * P.len0 * (0.85 + 0.3 * rnd()), P.r0 * 0.7, P.kids.length - 1, P.trunk);
  }
  // a leader keeps the crown rounded on top
  if (sp !== 'sapling') grow(top, V.norm(V.add(td, [0, 0.6, 0])), h * P.len0 * 0.8, P.r0 * 0.6, P.kids.length - 2, P.trunk);
  return info;
}

/** Radiating cluster of shards from a root point (shrubs, outcrops, loose groups). */
function shardCluster(mb, root, upDir, count, lmin, lmax, rad, spread, tint, rnd, cls = 3) {
  const [t1, t2] = basis(upDir);
  for (let k = 0; k < count; k++) {
    const ang = rnd() * 6.283, off = k === 0 ? 0 : (0.2 + 0.8 * rnd()) * rad * 2.2;
    const dir = V.add(V.scale(t1, Math.cos(ang)), V.scale(t2, Math.sin(ang)));
    const p = V.add(V.add(root, V.scale(dir, off)), V.scale(upDir, -0.02));
    const axis = V.norm(V.add(V.add(upDir, V.scale(dir, spread * (0.3 + 0.9 * rnd()))), [(rnd() - 0.5) * 0.3, 0, (rnd() - 0.5) * 0.3]));
    const len = lmax + (lmin - lmax) * (count > 1 ? k / (count - 1) : 0) * (0.7 + 0.5 * rnd());
    const r = rad * (0.55 + 0.5 * rnd()) * (0.6 + len / lmax * 0.5);
    const tv = 0.88 + 0.24 * rnd();
    const mid = V.add(p, V.scale(axis, len * 0.5));
    prism(mb, [p, mid, V.add(p, V.scale(axis, len))], [r, r * 0.98, r * 0.94], { sides: rnd() < 0.7 ? 6 : 5, tint: tint.map((c) => c * tv), cls, tip: r * (1.6 + 1.2 * rnd()), rnd, a0: 0.2, a1: 0.9 });
  }
}

function buildCrystals(shape, pal, seed) {
  const D = CRYSTAL_FOREST_DIMS, base = D.base;
  const rng = E.makeNoise(seed + 101), rnd = () => rng.rand();
  const mb = new MB();
  const tintOf = (key) => (key ? E.color(pal[key]) : E.color(pal.quartz));
  const trees = CRYSTAL_FOREST_TREES.map((cfg) => buildTree(mb, cfg, base + shape.height(cfg.x, cfg.z), tintOf(cfg.key), rnd));
  // shrubs
  for (const [x, z, s, key] of SHRUBS) {
    const y = base + shape.height(x, z);
    shardCluster(mb, [x, y, z], [0, 1, 0], 9 + Math.floor(rnd() * 6), 0.04 * s, 0.13 * s, 0.009 * s, 0.9, tintOf(key), rnd, 1);
    leafCluster(mb, [x, y + 0.05 * s, z], [0, 1, 0], 6, 0.035 * s, tintOf(key), 0.8, rnd, 0.5);
  }
  // quartz outcrops: crystals from a pale rock
  const rocks = [];
  for (const [x, z, r, count, key] of OUTCROPS) {
    const y = base + shape.height(x, z);
    rocks.push({ x, z, r, y });
    shardCluster(mb, [x, y + r * 0.35, z], V.norm([(rnd() - 0.5) * 0.3, 1, (rnd() - 0.5) * 0.3]), count, r * 0.9, r * 2.6, r * 0.22, 0.75, tintOf(key), rnd, 3);
  }
  // fallen broken trunk: two pieces with a gap, a jagged stump at the root, shards strewn round the break
  {
    const [ax, az] = FALLEN.a, [bx, bz] = FALLEN.b, r = FALLEN.r, tint = tintOf(FALLEN.key);
    const at = (u, lift = 0) => { const x = ax + (bx - ax) * u, z = az + (bz - az) * u; return [x, base + shape.height(x, z) + r * 0.95 + lift, z]; };
    const piece = (u0, u1, n) => Array.from({ length: n }, (_, i) => at(u0 + (u1 - u0) * (i / (n - 1)), 0.004 * Math.sin(i * 1.7)));
    const p1 = piece(0.08, 0.52, 6), p2 = piece(0.6, 1.0, 5);
    prism(mb, p1, p1.map((_, i) => r * (1 - 0.12 * i / 5)), { sides: 7, tint: tint.map((c) => c * 0.9), cls: 0, tip: -1.4, rnd, a0: 0.1, a1: 0.5 });
    prism(mb, p2, p2.map((_, i) => r * 0.86 * (1 - 0.35 * i / 4)), { sides: 7, tint: tint.map((c) => c * 0.9), cls: 0, tip: 0.03, rnd, a0: 0.5, a1: 0.9 });
    // stump standing at the root end with a broken top
    const sy = base + shape.height(ax - 0.06, az - 0.05);
    prism(mb, [[ax - 0.06, sy - 0.04, az - 0.05], [ax - 0.06, sy + 0.05, az - 0.05], [ax - 0.055, sy + 0.1, az - 0.048]], [r * 1.25, r * 1.15, r * 1.05], { sides: 7, tint: tint.map((c) => c * 0.88), cls: 0, tip: -2, rnd, a0: 0, a1: 0.3 });
    // a few branches still on the fallen trunk, broken leaves strewn
    for (const u of [0.3, 0.45, 0.8]) {
      const p = at(u, r * 0.5), d = V.norm([(rnd() - 0.5) * 0.8, 1, (rnd() - 0.5) * 0.8]);
      prism(mb, [p, V.add(p, V.scale(d, 0.06)), V.add(p, V.scale(d, 0.11))], [r * 0.32, r * 0.25, r * 0.18], { sides: 5, tint, cls: 1, tip: 0.015, rnd, a0: 0.6, a1: 0.9 });
      leafCluster(mb, V.add(p, V.scale(d, 0.12)), d, 5, 0.04, tint, 0.95, rnd);
    }
    for (let i = 0; i < 14; i++) {
      const u = 0.5 + (rnd() - 0.5) * 0.4, q = at(u), off = [(rnd() - 0.5) * 0.22, 0, (rnd() - 0.5) * 0.22];
      const p = [q[0] + off[0], base + shape.height(q[0] + off[0], q[2] + off[2]) + 0.004, q[2] + off[2]];
      const d = V.norm([rnd() - 0.5, 0.15, rnd() - 0.5]);
      leaf(mb, p, d, 0.025 + 0.03 * rnd(), 0.008 + 0.005 * rnd(), tint, 0.4, rnd, 4);
    }
  }
  // lakeside: crystal clusters on the pond shore (they also mirror in the water)
  const shore = [];
  for (const [a, key, n, s] of [[2.5, 'aqua', 7, 1.0], [4.1, null, 6, 0.8], [5.4, 'violet', 5, 0.7], [1.2, 'sky', 4, 0.6]]) {
    const Pd = CRYSTAL_FOREST_DIMS.pond;
    const x = Pd.x + Math.cos(a) * Pd.r * 1.08, z = Pd.z + Math.sin(a) * Pd.r * 1.08;
    const y = base + shape.height(x, z);
    const up = V.norm([Math.cos(a) * -0.35, 1, Math.sin(a) * -0.35]);   // leaning out over the water
    shardCluster(mb, [x, y, z], up, n, 0.03 * s, 0.12 * s, 0.011 * s, 0.6, tintOf(key), rnd, 3);
    shore.push({ a: [x, y, z], b: V.add([x, y, z], V.scale(up, 0.12 * s)), r: 0.02 * s, key: key || 'quartz' });
  }
  // loose shards lying in the meadow
  for (let i = 0; i < 46; i++) {
    const x = (rnd() * 2 - 1) * 1.0, z = (rnd() * 2 - 1) * 1.0;
    if (rrSdf(x, z, 1.1, 1.1, 0.2) > 0 || shape.pondD(x, z) < 1.15) continue;
    const keys = ['aqua', 'violet', 'rose', 'amber', 'sky', null];
    const p = [x, base + shape.height(x, z) - 0.004, z];
    const d = V.norm([rnd() - 0.5, 0.25 + rnd() * 0.9, rnd() - 0.5]);
    const L = 0.025 + 0.04 * rnd(), r = 0.005 + 0.006 * rnd();
    prism(mb, [p, V.add(p, V.scale(d, L))], [r, r * 0.9], { sides: 6, tint: tintOf(keys[Math.floor(rnd() * keys.length)]), cls: 3, tip: r * 2, rnd, a0: 0.3, a1: 0.7 });
  }
  return { mesh: mb.mesh(), trees, rocks, shore };
}

/** Opaque pale rocks under the outcrops + quartz pebbles. */
function buildRocks(shape, pal, rocks, seed) {
  const D = CRYSTAL_FOREST_DIMS, rn = E.makeNoise(seed + 57), rnd = () => rn.rand();
  const rockC = E.color(pal.rock), veinC = E.color(pal.vein), darkC = E.color(pal.dark);
  const meshes = [];
  rocks.forEach(({ x, z, r, y }, i) => {
    const m = E.icosphere({ radius: r, detail: 2, flat: true, displace: (v) => 0.22 * rn.simplex3(v[0] * 2.2 + i * 3, v[1] * 2.2, v[2] * 2.2) + 0.08 * rn.simplex3(v[0] * 5, v[1] * 5 + i, v[2] * 5) });
    meshes.push(E.paintMesh(E.transformMesh(m, E.mat4.trs([x, y + r * 0.15, z], [0.2 * i, i * 1.3, 0.1], [1.25, 0.7, 1.1])),
      (p) => mix3(mix3(rockC, darkC, 0.4 * cl(0.3 - (p[1] - y) / r)), veinC, 0.35 * cl((rn.value2(p[0] * 70, p[2] * 70 + p[1] * 40) - 0.4) * 3))));
  });
  for (let i = 0; i < 40; i++) {
    const x = (rnd() * 2 - 1) * 1.02, z = (rnd() * 2 - 1) * 1.02;
    if (rrSdf(x, z, 1.1, 1.1, 0.2) > 0 || shape.pondD(x, z) < 1.2) continue;
    const r = 0.008 + 0.014 * rnd();
    const m = E.icosphere({ radius: r, detail: 1, flat: true, displace: (v) => 0.25 * rn.simplex3(v[0] * 2 + i * 3, v[1] * 2, v[2] * 2) });
    meshes.push(E.paintMesh(E.transformMesh(m, E.mat4.trs([x, D.base + shape.height(x, z) + r * 0.25, z], [0.3 * i, i * 1.1, 0.2], [1.2, 0.7, 1])), () => mix3(rockC, veinC, 0.3 * rnd())));
  }
  return E.mergeMeshes(meshes);
}

// ───────────────────────────── crystal grass ─────────────────────────────
// Each blade: 3-sided shard, base ring, bent mid ring, apex. uv.x = floor(len * 1000) + phase, uv.y = 0 root .. 1 tip.
function buildGrass(shape, pal, trees, rocks, seed, density = 1) {
  const D = CRYSTAL_FOREST_DIMS, base = D.base, nz = shape.noise;
  const rng = E.makeNoise(seed + 211), rnd = () => rng.rand();
  const P = [], N = [], U = [], C = [], I = [];
  const frost = E.color(pal.grass);
  const pools = trees.filter((t) => t.cfg.sp !== 'sapling').map((t) => ({ x: t.x, z: t.z, c: E.color(pal[t.cfg.key]), k: t.h }));
  const families = ['aqua', 'violet', 'rose', 'amber'].map((k) => E.color(pal[k]));
  const hw = D.slab.width / 2 - 0.012, rr = D.slab.radius;
  const trunks = trees.map((t) => [t.x, t.z, t.cfg.sp === 'sapling' ? 0.02 : 0.05]);
  const nearFallen = (x, z) => {   // keep the fallen trunk visible: no tall grass right along it
    const [ax, az] = FALLEN.a, [bx, bz] = FALLEN.b, ex = bx - ax, ez = bz - az;
    const u = cl(((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez));
    return Math.hypot(x - ax - ex * u, z - az - ez * u) < FALLEN.r * 1.3;
  };
  const blade = (x, z, L, w, lean, tint, ph) => {
    const y = base + shape.height(x, z) - 0.004;
    const s = P.length / 3, a0 = rnd() * 6.283;
    const mid = [x + lean[0] * L * 0.18, y + L * 0.5, z + lean[1] * L * 0.18];
    const tip = [x + lean[0] * L * 0.55, y + L, z + lean[1] * L * 0.55];
    const ring = (c, r, hh) => {
      for (let k = 0; k < 3; k++) {
        const a = a0 + (k / 3) * 6.283;
        P.push(c[0] + Math.cos(a) * r, c[1], c[2] + Math.sin(a) * r); N.push(Math.cos(a), 0, Math.sin(a)); U.push(Math.floor(L * 1000) + ph, hh);
        C.push(...tint);
      }
    };
    ring([x, y, z], w, 0); ring(mid, w * 0.72, 0.5);
    P.push(...tip); N.push(0, 1, 0); U.push(Math.floor(L * 1000) + ph, 1); C.push(...tint.map((c) => Math.min(1, c * 1.15)));
    const ax = [[x, y, z], mid, tip];
    for (let k = 0; k < 3; k++) {
      const k1 = (k + 1) % 3;
      I.push(s + k, s + k1, s + 3 + k1, s + k, s + 3 + k1, s + 3 + k);
      I.push(s + 3 + k, s + 3 + k1, s + 6);
    }
    return ax;
  };
  const target = Math.round(7600 * density);
  let clumps = 0, tries = 0;
  while (clumps < target && tries++ < target * 6) {
    const x = (rnd() * 2 - 1) * hw, z = (rnd() * 2 - 1) * hw;
    if (rrSdf(x, z, hw, hw, rr) > -0.004) continue;
    const pd = shape.pondD(x, z);
    if (pd < 0.84) continue;
    if (nearFallen(x, z)) continue;
    if (trunks.some(([tx, tz, r]) => Math.hypot(x - tx, z - tz) < r)) continue;
    if (rocks.some((k) => Math.hypot(x - k.x, z - k.z) < k.r * 1.05)) continue;
    // meadow patches: denser and taller in drifts, sparser on the clearing round the pond
    const field = 0.5 + 0.5 * nz.fbm2(x * 1.7 + 11, z * 1.7 - 4, { octaves: 3 });
    const clearing = sm(0.95, 1.6, pd);
    if (rnd() > (0.35 + 0.65 * field) * (0.35 + 0.65 * clearing)) continue;
    clumps++;
    // tint: frost white, pulled toward the nearest crowns and a slow family drift
    let tint = frost.slice();
    let wsum = 0;
    for (const p of pools) {
      const w = Math.exp(-((x - p.x) ** 2 + (z - p.z) ** 2) / (0.16 * p.k));
      tint = mix3(tint, p.c, w * 0.7); wsum += w;
    }
    const fam = families[Math.floor(cl(0.5 + 0.7 * nz.fbm2(x * 0.9 - 6, z * 0.9 + 2, { octaves: 2 })) * 3.999)];
    tint = mix3(tint, fam, 0.3 * (1 - Math.min(1, wsum)));
    const nb = 3 + Math.floor(rnd() * 4);
    const hk = (0.55 + 0.75 * field) * (0.6 + 0.4 * clearing);
    for (let b = 0; b < nb; b++) {
      const a = rnd() * 6.283, d = Math.sqrt(rnd()) * 0.016;
      const bx = x + Math.cos(a) * d, bz = z + Math.sin(a) * d;
      const L = (0.028 + 0.06 * rnd()) * hk;
      const tv = 0.78 + 0.4 * rnd();
      blade(bx, bz, L, 0.0035 + 0.003 * rnd(), [Math.cos(a) * (0.3 + 0.5 * rnd()), Math.sin(a) * (0.3 + 0.5 * rnd())], tint.map((c) => c * tv), rnd());
    }
  }
  const m = rawMesh(P, N, U, C, I);
  // orient: outward from each blade's axis
  orient(m.positions, m.indices, (a, b, c) => {
    const n = m.normals;
    return [n[a * 3] + n[b * 3] + n[c * 3], n[a * 3 + 1] + n[b * 3 + 1] + n[c * 3 + 1], n[a * 3 + 2] + n[b * 3 + 2] + n[c * 3 + 2]];
  });
  return m;
}

/** Pond surface: a flat grid at the still level over the pond's bounding square (world space). */
function buildPondMesh() {
  const D = CRYSTAL_FOREST_DIMS, Pd = D.pond, h = Pd.r * 1.5, M = 32, y = D.base + D.level;
  const WP = [], WN = [], WU = [], WC = [], WI = [];
  for (let j = 0; j <= M; j++) for (let i = 0; i <= M; i++) {
    WP.push(Pd.x - h + (2 * h * i) / M, y, Pd.z - h + (2 * h * j) / M); WN.push(0, 1, 0); WU.push(i / M, j / M); WC.push(1, 1, 1);
  }
  for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) {
    const q = j * (M + 1) + i; WI.push(q, q + 1, q + M + 2, q, q + M + 2, q + M + 1);
  }
  orient(WP, WI, () => [0, 1, 0]);
  return rawMesh(WP, WN, WU, WC, WI);
}

// ───────────────────────────── shaders ─────────────────────────────
const COMMON_WGSL = /* wgsl */`
struct CfU {
  prm: vec4f,      // glow, pulse amp, wind, ripple speed
  pond: vec4f,     // pond centre x, z, half size, level (world)
  deep: vec4f,     // pond: colour kept after 1 unit (linear), mirror segment count
  misc: vec4f,     // butterfly count, sparkle, chime strength, exposure of motes
  rip: array<vec4f, 4>,       // chime origin xyz, start time
  ripC: array<vec4f, 4>,      // chime tint (linear), 0
  bfP: array<vec4f, ${MAX_BF}>,      // butterfly position, scale
  bfD: array<vec4f, ${MAX_BF}>,      // heading (unit), flap phase
  bfC: array<vec4f, ${MAX_BF}>,      // tint (linear), flap amplitude
  segA: array<vec4f, ${MAX_SEG}>,    // mirror: base xyz, radius
  segB: array<vec4f, ${MAX_SEG}>,    // mirror: tip xyz, 0
  segC: array<vec4f, ${MAX_SEG}>,    // mirror: glow colour
  ext: vec4f,      // extended world: half size of the outer mote field (motes past the block's own ${MOTES}), 0, 0, 0
};
@group(1) @binding(0) var<uniform> CF: CfU;

fn cfHash3(p: vec3f) -> f32 { return fract(sin(dot(p, vec3f(12.9898, 78.233, 37.719))) * 43758.5453); }
fn cfHash2(p: vec2f) -> vec2f {
  let q = vec2f(dot(p, vec2f(127.1, 311.7)), dot(p, vec2f(269.5, 183.3)));
  return fract(sin(q) * 43758.5453);
}
fn cfRainbow(h: f32) -> vec3f {
  return sat3(abs(fract(vec3f(h) + vec3f(0.0, 0.6667, 0.3333)) * 6.0 - vec3f(3.0)) - vec3f(1.0));
}
fn sat3(v: vec3f) -> vec3f { return clamp(v, vec3f(0.0), vec3f(1.0)); }
// chime ring: (band strength, tint weight) summed over the live chimes; returns colour-weighted intensity
fn cfChime(wp: vec3f) -> vec3f {
  let t = F.camPos.w;
  var acc = vec3f(0.0);
  for (var i = 0; i < 4; i++) {
    let r = CF.rip[i];
    let age = t - r.w;
    if (age < 0.0 || age > 6.0) { continue; }
    let d = distance(wp, r.xyz);
    let front = age * CF.prm.w;
    let x = (d - front) / 0.075;
    let band = exp(-x * x);
    let after = select(0.0, exp(-(front - d) * 5.0) * 0.18, d < front);
    let k = (band + after) * exp(-age * 0.6) * smoothstep(0.0, 0.05, age) * (1.0 / (1.0 + d * 0.8));
    acc += CF.ripC[i].rgb * k;
  }
  return acc * CF.misc.z;
}
fn cfPulse(wp: vec3f) -> f32 {
  let t = F.camPos.w;
  return 1.0 + CF.prm.y * sin(t * 0.55 + wp.x * 2.1 + wp.z * 1.4 + wp.y * 1.7);
}
`;

const CRYSTAL_VS_WGSL = /* wgsl */`
struct CrOut {
  @invariant @builtin(position) pos: vec4f,
  @location(0) wp: vec3f,
  @location(1) ns: vec3f,
  @location(2) uv: vec2f,
  @location(3) col: vec3f,
};
@vertex fn vs_cr(@location(0) p: vec3f, @location(1) n: vec3f, @location(2) uv: vec2f, @location(3) col: vec3f) -> CrOut {
  var o: CrOut;
  o.wp = p; o.ns = n; o.uv = uv; o.col = col;
  o.pos = F.viewProj * vec4f(p, 1.0);
  return o;
}
@fragment fn fs_cr_depth() -> @location(0) vec4f { return vec4f(0.0); }
`;

const CRYSTAL_FS_WGSL = /* wgsl */`
@fragment fn fs_cr(v: CrOut) -> @location(0) vec4f {
  // facet normal from screen derivatives (flat shading, crisp crystal faces)
  var N = normalize(cross(dpdx(v.wp), dpdy(v.wp)));
  let Vd = normalize(F.camPos.xyz - v.wp);
  if (dot(N, Vd) < 0.0) { N = -N; }
  let Ns = normalize(v.ns);
  let nv = max(dot(N, Vd), 1e-3);
  let cls = floor(v.uv.x);
  let rad = fract(v.uv.x);
  let along = v.uv.y;
  let tint = v.col;
  let fc = v.pos.xy;
  let uv = fc * F.viewport.zw;
  let aspect = F.viewport.x * F.viewport.w;

  // screen-space refraction of the opaque scene with RGB dispersion; per-facet jitter so each face bends differently
  let fh = cfHash3(floor(N * 23.0 + vec3f(0.5)));
  let Nv = (F.view * vec4f(N, 0.0)).xyz;
  let k = (0.018 + 0.5 * min(rad, 0.06)) * (0.8 + 0.5 * fh);
  let off = vec2f(-Nv.x / aspect, Nv.y) * k;
  let disp = 0.16;
  var tr = vec3f(sampleOpaque(uv + off * (1.0 + disp)).r, sampleOpaque(uv + off).g, sampleOpaque(uv + off * (1.0 - disp)).b);

  // Beer-Lambert absorption from the shard radius and the view angle (tint reached after ~0.11 units)
  let thick = (rad * 1.7 + 0.004) / max(nv, 0.35);
  let T = pow(max(tint, vec3f(0.02)), vec3f(thick / 0.16));
  // light bounced inside the prism: the sky seen through the back facets, tinted by the body
  let Ri = refract(-Vd, N, 0.66);
  let inner = envColor(reflect(Ri, -Ns), 0.25, 1.0) * F.ambient.w * tint * 0.3;
  // internal reflections: each facet catches a different amount of light (reads as cut crystal)
  let sheen = tint * irradiance(N) * (fh * fh) * 0.5 + vec3f(0.6, 0.65, 0.7) * pow(fh, 8.0) * 0.12;

  let L = normalize(F.sunDir.xyz);
  let sh = shadowAt(v.wp, N, fc);
  let H = normalize(L + Vd);
  let nl = sat(dot(N, L)); let nh = sat(dot(N, H)); let vh = sat(dot(Vd, H));
  let f0 = 0.05;
  let Fr = f0 + (1.0 - f0) * pow(1.0 - nv, 5.0);
  let Fs = f0 + (1.0 - f0) * pow(1.0 - vh, 5.0);
  let R = reflect(-Vd, N);
  let refl = envColor(R, 0.03, 1.0) * F.ambient.w * 1.4;
  let a = 0.0049;
  let specSun = min(D_GGX(nh, a) * V_Smith(nv, nl, a) * Fs * F.sunColor.rgb * nl * sh, vec3f(30.0));

  // dispersion sparkles: tight rainbow glints on facets that mirror the sun or the soft sky box
  let g1 = pow(sat(dot(R, L)), 900.0) * sh;
  let g2 = pow(sat(dot(R, normalize(F.softbox.xyz))), 500.0) * F.softbox.w * 0.4;
  let spark = cfRainbow(fh + dot(R, vec3f(1.7, 2.3, 1.1))) * (g1 * F.sunColor.rgb + vec3f(g2)) * 26.0 * CF.misc.y;

  // inner scatter (body colour) and a faint glowing core along the prism centre line
  let core = pow(sat(dot(Ns, Vd)), 4.0);
  let scat = tint * (irradiance(N) * 0.1 + F.sunColor.rgb * sat(dot(N, L) * 0.5 + 0.5) * 0.05 * mix(0.4, 1.0, sh));
  var ls: Surf;
  ls.base = tint * 0.15; ls.rough = 0.12; ls.metal = 0.0; ls.cc = 0.0; ls.ccr = 0.0; ls.spec = 1.0;
  let local = localLights(v.wp, N, Vd, ls);
  var gk = 0.9;
  if (cls < 0.5) { gk = 0.5; } else if (cls < 1.5) { gk = 0.75; } else if (cls > 2.5) { gk = 0.6; }
  let emis = tint * CF.prm.x * gk * (0.025 + core * 0.55) * cfPulse(v.wp) * mix(0.7, 1.2, along);
  let chime = cfChime(v.wp);
  let ring = (tint * 2.4 + vec3f(0.5)) * chime;

  let through = tr * T;
  // cut edges: where the flat facet normal departs most from the smooth radial normal (prism / leaf edges)
  let edge = pow(sat((1.0 - dot(N, Ns)) * 8.0), 3.0);
  let edgeC = mix(tint, vec3f(1.0), 0.55) * edge * (irradiance(N) * 0.75 + vec3f(0.05 + 0.1 * CF.prm.x));
  let rim = pow(1.0 - nv, 3.0) * 0.35 * (irradiance(N) + vec3f(0.05)) * mix(vec3f(1.0), tint, 0.5);
  var c = (through + scat + inner + sheen) * (1.0 - Fr) + refl * Fr + rim + edgeC + specSun + spark + local + emis + ring;
  return vec4f(fogMix(c, v.wp), 1.0);
}
`;

const GRASS_WGSL = /* wgsl */`
struct GrOut {
  @builtin(position) pos: vec4f,
  @location(0) wp: vec3f,
  @location(1) col: vec3f,
  @location(2) h: f32,
};
@vertex fn vs_gr(@location(0) p: vec3f, @location(1) n: vec3f, @location(2) uv: vec2f, @location(3) col: vec3f) -> GrOut {
  let len = floor(uv.x) / 1000.0;
  let ph = fract(uv.x) * 6.2831853;
  let h = uv.y;
  let t = F.camPos.w;
  // a slow gust rolling across the meadow + a quick per-blade flutter
  let gust = 0.6 + 0.4 * sin(t * 0.7 + p.x * 1.9 + p.z * 1.2);
  let s1 = sin(t * 1.6 + p.x * 3.1 - p.z * 2.3 + ph) * 0.55 + gust;
  let s2 = cos(t * 2.3 + ph * 1.3 + p.z * 4.0) * 0.35;
  let bend = h * h * len * CF.prm.z;
  var w = p + vec3f(s1 * 0.8 + s2 * 0.3, 0.0, s1 * 0.45 - s2 * 0.4) * bend;
  w.y -= (s1 * s1) * bend * bend / max(len, 0.01) * 0.4;
  var o: GrOut;
  o.wp = w; o.col = col; o.h = h;
  o.pos = F.viewProj * vec4f(w, 1.0);
  return o;
}
@fragment fn fs_gr(v: GrOut) -> @location(0) vec4f {
  var N = normalize(cross(dpdx(v.wp), dpdy(v.wp)));
  let Vd = normalize(F.camPos.xyz - v.wp);
  if (dot(N, Vd) < 0.0) { N = -N; }
  let L = normalize(F.sunDir.xyz);
  let sh = shadowAt(v.wp, N, v.pos.xy);
  var s: Surf;
  s.base = v.col * mix(0.5, 0.78, v.h);
  s.rough = 0.2; s.metal = 0.0; s.cc = 0.6; s.ccr = 0.08; s.spec = 1.0;
  var c = shadeLit(v.wp, N, Vd, s, sh);
  // light through the thin shard (back-lit) and a faint inner glow toward the tip
  c += v.col * F.sunColor.rgb * pow(sat(dot(-Vd, L)), 3.0) * 0.35 * v.h * sh;
  c += v.col * (irradiance(N) * 0.3 + vec3f(CF.prm.x * 0.2)) * v.h * v.h * cfPulse(v.wp);
  // glints: facets that mirror the sun
  let R = reflect(-Vd, N);
  let fh = cfHash3(floor(v.wp * 180.0));
  c += cfRainbow(fh + R.x * 2.0) * pow(sat(dot(R, L)), 600.0) * sh * 12.0 * CF.misc.y * v.h;
  c += (v.col * 2.0 + vec3f(0.3)) * cfChime(v.wp) * (0.35 + v.h);
  return vec4f(fogMix(c, v.wp), 1.0);
}
`;

// additive ground glints + the chime ring on the soil (the ground mesh again, lifted a hair along +y)
const GROUND_WGSL = /* wgsl */`
struct GoOut {
  @builtin(position) pos: vec4f,
  @location(0) wp: vec3f,
  @location(1) n: vec3f,
};
@vertex fn vs_go(@location(0) p: vec3f, @location(1) n: vec3f) -> GoOut {
  var o: GoOut;
  o.wp = p + vec3f(0.0, 0.0012, 0.0);
  o.n = n;
  o.pos = F.viewProj * vec4f(o.wp, 1.0);
  return o;
}
@fragment fn fs_go(v: GoOut) -> @location(0) vec4f {
  let t = F.camPos.w;
  if (v.wp.y < CF.pond.w + 0.001) { discard; }
  let Vd = normalize(F.camPos.xyz - v.wp);
  let L = normalize(F.sunDir.xyz);
  let sh = shadowAt(v.wp, normalize(v.n), v.pos.xy);
  // mineral glints: one tiny random facet per cell, twinkling as the view or the time changes
  let cell = floor(v.wp.xz * 140.0);
  let hh = cfHash2(cell);
  let hh2 = cfHash2(cell + vec2f(17.0, 3.0));
  let fp = (cell + vec2f(0.5) + (hh - vec2f(0.5)) * 0.7) / 140.0;
  let dd = length(v.wp.xz - fp) * 140.0;
  let dot0 = 1.0 - smoothstep(0.05, 0.16, dd);
  let nr = normalize(vec3f(hh2.x - 0.5, 0.7, hh2.y - 0.5));
  let R = reflect(-Vd, nr);
  let g = pow(sat(dot(R, L)), 24.0) * sh * F.sunColor.rgb + vec3f(pow(sat(dot(R, normalize(F.softbox.xyz))), 30.0) * F.softbox.w * 0.3);
  let tw = 0.55 + 0.45 * sin(t * (1.5 + hh.x * 3.0) + hh.y * 40.0);
  var c = cfRainbow(hh.x * 3.0 + hh2.y) * 0.4 + vec3f(0.6);
  c = c * g * dot0 * tw * 2.4 * CF.misc.y * step(0.55, hh2.x);
  // chime ring on the soil
  c += cfChime(v.wp) * 0.55;
  return vec4f(fogMix(c, v.wp) - fogMix(vec3f(0.0), v.wp), 1.0);
}
`;

const POND_WGSL = /* wgsl */`
fn pdNoise(p: vec2f) -> f32 {
  let i = floor(p); let f = fract(p);
  let u = f * f * (vec2f(3.0) - 2.0 * f);
  let a = cfHash2(i).x; let b = cfHash2(i + vec2f(1.0, 0.0)).x;
  let c = cfHash2(i + vec2f(0.0, 1.0)).x; let d = cfHash2(i + vec2f(1.0, 1.0)).x;
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
fn pdRaySeg(o: vec3f, r: vec3f, a: vec3f, b: vec3f) -> vec2f {
  let ab = b - a; let w = o - a;
  let bb = dot(r, ab); let cc = max(dot(ab, ab), 1e-8); let dd = dot(r, w); let ee = dot(ab, w);
  let den = max(cc - bb * bb, 1e-6);
  let u0 = clamp((ee - bb * dd) / den, 0.0, 1.0);
  let s = max(bb * u0 - dd, 0.0);
  let u = clamp((ee + bb * s) / cc, 0.0, 1.0);
  let q = o + r * s - (a + ab * u);
  return vec2f(length(q), s);
}
struct PdOut { @builtin(position) pos: vec4f, @location(0) wp: vec3f };
@vertex fn vs_pd(@location(0) p: vec3f) -> PdOut {
  var o: PdOut; o.wp = p; o.pos = F.viewProj * vec4f(p, 1.0); return o;
}
@fragment fn fs_pd(v: PdOut) -> @location(0) vec4f {
  let t = F.camPos.w;
  let fc = v.pos.xy;
  let uv = fc * F.viewport.zw;
  let aspect = F.viewport.x * F.viewport.w;
  let lvl = CF.pond.w;
  let d0 = opaqueDepthAt(fc);
  let h0 = F.invViewProj * vec4f(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0, d0, 1.0);
  let fp0 = h0.xyz / h0.w;
  let gap = lvl - fp0.y;
  if (gap <= 0.0) { discard; }
  // faint capillary ripples + rings from the chime
  let rp = v.wp.xz * 42.0;
  var g = vec2f(pdNoise(rp + vec2f(t * 0.2, t * 0.09)), pdNoise(rp * 1.31 + vec2f(4.1 - t * 0.08, 2.3 + t * 0.17))) - vec2f(0.5);
  g *= 0.1;
  for (var i = 0; i < 4; i++) {
    let r = CF.rip[i]; let age = t - r.w;
    if (age < 0.0 || age > 6.0) { continue; }
    let dv = v.wp.xz - r.xz; let d = length(dv);
    let ph = (d - age * CF.prm.w * 0.5) * 70.0;
    let env = exp(-pow((d - age * CF.prm.w * 0.5) / 0.08, 2.0)) * exp(-age * 0.9);
    g += normalize(dv + vec2f(1e-5)) * cos(ph) * env * 0.18;
  }
  let N = normalize(vec3f(-g.x, 1.0, -g.y));
  let Vd = normalize(F.camPos.xyz - v.wp);
  let nv = clamp(dot(N, Vd), 1e-3, 1.0);
  // refraction (falls back when the sample is in front of the water)
  let Nv = (F.view * vec4f(N, 0.0)).xyz;
  var ruv = uv + vec2f(-Nv.x / aspect, Nv.y) * 0.05 * sat(gap * 12.0);
  let dr = opaqueDepthAt(clamp(ruv * F.viewport.xy, vec2f(0.0), F.viewport.xy - vec2f(1.0)));
  if (linDepth(dr) < linDepth(v.pos.z)) { ruv = uv; }
  let hp = F.invViewProj * vec4f(ruv.x * 2.0 - 1.0, 1.0 - ruv.y * 2.0, dr, 1.0);
  var fp = hp.xyz / hp.w;
  if (fp.y > lvl) { ruv = uv; fp = fp0; }
  let bg = sampleOpaque(ruv);
  let pathL = min(distance(v.wp, fp), 1.0);
  let sigma = -log(max(CF.deep.rgb, vec3f(0.002))) * 1.3;
  let T = exp(-sigma * pathL);
  // soft caustic shimmer on the bed (sun through the rippled surface)
  let cp = fp.xz * 34.0 + vec2f(t * 0.15, -t * 0.11);
  let ca = pow(1.0 - abs(pdNoise(cp) * 2.0 - 1.0), 6.0) * 0.6 + pow(1.0 - abs(pdNoise(cp * 1.7 + vec2f(5.0, 2.0)) * 2.0 - 1.0), 8.0) * 0.4;
  let bgC = bg * (1.0 + ca * 0.7 * sat(gap * 20.0) * shadowAt(fp, vec3f(0.0, 1.0, 0.0), fc));
  let body = bgC * T + CF.deep.rgb * irradiance(vec3f(0.0, 1.0, 0.0)) * 0.05 * (vec3f(1.0) - T);
  // reflection: sky + analytic mirror of the nearby trunks and branches
  let f0 = 0.02;
  let fr = f0 + (1.0 - f0) * pow(1.0 - nv, 5.0);
  let R = reflect(-Vd, N);
  var refl = envColor(R, 0.04, 0.0) * F.ambient.w * 0.8;
  let cnt = i32(CF.deep.w);
  for (var i = 0; i < ${MAX_SEG}; i++) {
    if (i >= cnt) { break; }
    let A = CF.segA[i];
    let hit = pdRaySeg(v.wp, R, A.xyz, CF.segB[i].xyz);
    if (hit.y <= 0.0) { continue; }
    let rr = max(A.w, 1e-3);
    let core = 1.0 - smoothstep(rr * 0.5, rr * 1.1, hit.x);
    refl += CF.segC[i].rgb * (core + exp(-hit.x / (rr * 2.0)) * 0.05);
  }
  let L = normalize(F.sunDir.xyz);
  let H = normalize(L + Vd);
  let nl = sat(dot(N, L)); let nh = sat(dot(N, H)); let vh = sat(dot(Vd, H));
  let sh = shadowAt(v.wp, N, fc);
  let a = 0.0064;
  let spec = min(D_GGX(nh, a) * V_Smith(nv, nl, a) * (f0 + (1.0 - f0) * pow(1.0 - vh, 5.0)) * F.sunColor.rgb * nl * sh, vec3f(30.0));
  var ls: Surf; ls.base = vec3f(0.0); ls.rough = 0.1; ls.metal = 0.0; ls.cc = 0.0; ls.ccr = 0.0; ls.spec = 0.5;
  let lspec = min(localLights(v.wp, N, Vd, ls), vec3f(20.0)) * 0.3;
  var c = body * (1.0 - fr) + refl * max(fr, 0.06) + spec + lspec + cfChime(v.wp) * 0.4;
  c = mix(sampleOpaque(uv), c, smoothstep(0.0, 0.012, gap));
  return vec4f(fogMix(c, v.wp), 1.0);
}
`;

// glass butterflies (premultiplied) and light motes (additive); both generated from vertex_index (no vertex buffer)
const LIFE_WGSL = /* wgsl */`
struct BfOut {
  @builtin(position) pos: vec4f,
  @location(0) wp: vec3f,
  @location(1) wuv: vec2f,
  @location(2) n: vec3f,
  @location(3) @interpolate(flat) ii: u32,
};
@vertex fn vs_bf(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> BfOut {
  let side = select(-1.0, 1.0, vi >= 6u);
  let q = vi % 6u;
  var c = array<vec2f, 6>(vec2f(0.0, 0.0), vec2f(1.0, 0.0), vec2f(1.0, 1.0), vec2f(0.0, 0.0), vec2f(1.0, 1.0), vec2f(0.0, 1.0));
  let cc = c[q];
  let x = mix(-0.55, 0.6, cc.x);   // along the body (+x = forward)
  let s = cc.y;                     // out along the wing
  let P = CF.bfP[ii]; let D = CF.bfD[ii]; let C = CF.bfC[ii];
  let flap = (0.25 + 0.95 * (0.5 + 0.5 * sin(D.w))) * C.w;
  let lp = vec3f(x, s * sin(flap), side * s * cos(flap));
  let f = normalize(D.xyz);
  let sd = normalize(cross(f, vec3f(0.0, 1.0, 0.0)));
  let up = cross(sd, f);
  var o: BfOut;
  o.wp = P.xyz + (f * lp.x + up * lp.y + sd * lp.z) * P.w;
  o.n = normalize(up * cos(flap) - sd * side * sin(flap));
  o.wuv = vec2f(x, s);
  o.ii = ii;
  o.pos = F.viewProj * vec4f(o.wp, 1.0);
  return o;
}
fn bfEll(p: vec2f, c: vec2f, r: vec2f, rot: f32) -> f32 {
  let cs = cos(rot); let sn = sin(rot);
  let d = p - c;
  let q = vec2f(cs * d.x + sn * d.y, -sn * d.x + cs * d.y) / r;
  return length(q);
}
@fragment fn fs_bf(v: BfOut) -> @location(0) vec4f {
  let p = v.wuv;
  let fw = bfEll(p, vec2f(0.14, 0.5), vec2f(0.34, 0.5), 0.55);
  let hw = bfEll(p, vec2f(-0.24, 0.36), vec2f(0.27, 0.36), -0.35);
  let m = min(fw, hw);
  if (m > 1.0) { discard; }
  let C = CF.bfC[v.ii];
  let Vd = normalize(F.camPos.xyz - v.wp);
  var N = normalize(v.n);
  if (dot(N, Vd) < 0.0) { N = -N; }
  let nv = sat(dot(N, Vd));
  let rim = smoothstep(0.78, 0.98, m);
  let vein = (1.0 - smoothstep(0.0, 0.035, abs(fract(atan2(p.y, p.x + 0.6) * 4.0) - 0.5) * 0.6)) * smoothstep(0.1, 0.4, m) * 0.6;
  let irid = cfRainbow(nv * 1.3 + p.x * 0.6 + 0.2);
  let col = mix(C.rgb, irid, 0.35);
  let refl = envColor(reflect(-Vd, N), 0.1, 1.0) * F.ambient.w * (0.04 + 0.5 * pow(1.0 - nv, 4.0));
  let glow = col * (0.6 + rim * 2.6 + vein * 1.6) + cfChime(v.wp) * 1.5;
  let alpha = sat(0.22 + rim * 0.6 + vein * 0.3);
  let c = glow * alpha + refl;
  return vec4f(c, alpha * 0.7);
}

struct MoOut {
  @builtin(position) pos: vec4f,
  @location(0) q: vec2f,
  @location(1) col: vec3f,
  @location(2) a: f32,
};
@vertex fn vs_mo(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> MoOut {
  var c = array<vec2f, 6>(vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, 1.0));
  let q = c[vi];
  let fi = f32(ii);
  let h1 = cfHash2(vec2f(fi, 1.7));
  let h2 = cfHash2(vec2f(fi * 1.3, 9.1));
  let t = F.camPos.w;
  // rise slowly through a loop of the canopy height, fade in and out at the ends
  let cyc = fract(t * (0.018 + 0.02 * h2.x) + h2.y);
  let y = CF.pond.w + 0.05 + cyc * (1.15 + 0.4 * h1.y);
  let r0 = vec2f(h1.x * 2.0 - 1.0, h2.y * 2.0 - 1.0) * select(0.95, CF.ext.x, ii >= ${MOTES}u);
  let sw = vec2f(sin(t * 0.4 + fi * 1.7 + cyc * 6.0), cos(t * 0.33 + fi * 2.3 + cyc * 5.0)) * 0.05;
  let P = vec3f(r0.x + sw.x, y, r0.y + sw.y);
  let size = 0.006 + 0.008 * h1.x;
  let right = vec3f(F.view[0][0], F.view[1][0], F.view[2][0]);
  let upv = vec3f(F.view[0][1], F.view[1][1], F.view[2][1]);
  let wp = P + (right * q.x + upv * q.y) * size;
  var o: MoOut;
  o.pos = F.viewProj * vec4f(wp, 1.0);
  o.q = q;
  let fam = i32(h2.x * 4.0);
  var col = vec3f(0.55, 0.95, 1.0);
  if (fam == 1) { col = vec3f(0.8, 0.65, 1.0); } else if (fam == 2) { col = vec3f(1.0, 0.65, 0.82); } else if (fam == 3) { col = vec3f(1.0, 0.82, 0.5); }
  let tw = 0.6 + 0.4 * sin(t * (1.2 + h1.y * 2.0) + fi);
  o.col = col * tw + cfChime(P) * 2.0;
  o.a = smoothstep(0.0, 0.12, cyc) * (1.0 - smoothstep(0.8, 1.0, cyc));
  return o;
}
@fragment fn fs_mo(v: MoOut) -> @location(0) vec4f {
  let r2 = dot(v.q, v.q);
  if (r2 > 1.0) { discard; }
  let k = exp(-r2 * 4.0) * 1.6 + exp(-r2 * 30.0) * 3.0;
  return vec4f(v.col * k * v.a * CF.misc.w, 0.0);
}
`;

// ───────────────────────────── createCrystalForest ─────────────────────────────
/**
 * Build the crystal forest diorama into `scene`.
 * opts: palette (partial CRYSTAL_FOREST_PALETTE), seed (5), floor (true), environment (true), autoUpdate (true),
 *       glow (inner glow, 1), pulse (glow breathing amplitude, 0.12), wind (grass sway, 0.3), sparkle (1), chime (1),
 *       light (crown light multiplier, 1), haze (0.25), grass (density multiplier, 1), butterflies (6), sound (false)
 *       extended (false): the same world without the block-only parts, for scenes/crystal-forest-extended.js — no floor,
 *         no cut sides / bottom cap, and the ground top replaced by opts.ground (a mesh in the same local frame, drawn
 *         with the same material and the same glint / chime overlay); opts.extraCrystal / opts.extraGrass (world-space
 *         meshes in the crystal / grass vertex format) are drawn by the block's own crystal and grass pipelines;
 *         opts.extraMotes more light motes over a field of half size opts.moteArea.
 * Returns { update(t, dt), onPointer(event, viewport) -> bool, chime(point), dispose(), items, lights, ready, dims,
 *           shape, groundCol, pal, trees, crowns }.
 */
export function createCrystalForest(engine, scene, opts = {}) {
  const pal = { ...CRYSTAL_FOREST_PALETTE, ...(opts.palette || {}) };
  const D = CRYSTAL_FOREST_DIMS, base = D.base;
  const seed = opts.seed ?? 5;
  const shape = makeShape(seed);
  const blk = buildBlock(shape, pal, CRYSTAL_FOREST_TREES);
  const cr = buildCrystals(shape, pal, seed);
  const grass = buildGrass(shape, pal, cr.trees, cr.rocks, seed, opts.grass ?? 1);
  const pond = buildPondMesh();
  const ext = !!opts.extended;
  const topMesh = ext ? opts.ground || null : blk.top;
  const groundWorld = topMesh ? { ...topMesh, positions: topMesh.positions.map((v, i) => (i % 3 === 1 ? v + base : v)) } : null;

  const items = [];
  const add = (m, mat, tr) => { const it = scene.add(m, mat, tr); items.push(it); return it; };
  if (opts.environment !== false) scene.setEnvironment(CRYSTAL_FOREST_ENV);
  if (opts.floor !== false && !ext) add(E.plane({ width: 240, depth: 240 }), { color: '#0B1628', roughness: 0.92, castShadow: false });
  if (topMesh) add(topMesh, { color: '#FFFFFF', roughness: 0.72, clearcoat: 0.18, clearcoatRoughness: 0.3 }, { position: [0, base, 0] });
  if (!ext) add(blk.skirt, { color: '#FFFFFF', roughness: 0.85 }, { position: [0, base, 0] });
  add(buildRocks(shape, pal, cr.rocks, seed), { color: '#FFFFFF', roughness: 0.45, clearcoat: 0.35, clearcoatRoughness: 0.2 });

  // ── crown lights (shadow-less), biggest trees first; slot 0 is the chime flash ──
  const lights = [];
  const lightK = opts.light ?? 1, hazeK = opts.haze ?? 0.25;
  const flash = scene.lights.length < 8 ? scene.addLight({ type: 'point', position: [0, base + 0.6, 0], color: '#E8F4FF', intensity: 0, radius: 1.3, size: 0.05 }) : null;
  if (flash) lights.push(flash);
  const crowns = cr.trees.filter((t) => t.cfg.sp !== 'sapling' && t.leaves.length).map((t) => {
    const c = t.leaves.reduce((a, p) => V.add(a, p), [0, 0, 0]).map((v) => v / t.leaves.length);
    const r = Math.max(0.12, Math.sqrt(t.leaves.reduce((a, p) => a + V.dot(V.sub(p, c), V.sub(p, c)), 0) / t.leaves.length) * 1.3);
    return { t, c, r };
  });
  const crownLights = [];
  [...crowns].sort((a, b) => b.t.h - a.t.h).forEach((k) => {
    if (scene.lights.length >= 8 || crownLights.length >= 6) return;
    const base0 = 0.32 + 0.22 * k.t.h;
    const l = scene.addLight({ type: 'point', position: k.c, color: pal[k.t.cfg.key], intensity: base0 * lightK, radius: 0.55 + k.r * 2.2, size: 0.07, haze: hazeK, hazeRadius: k.r * 0.9 });
    lights.push(l); crownLights.push({ l, base: base0 * lightK, c: k.c });
  });

  // pond mirror: trunk / limb segments nearest the pond
  const Pd = D.pond;
  const segs = [];
  cr.trees.forEach((t) => t.segs.forEach((s) => segs.push({ ...s, tint: E.color(pal[t.cfg.key]) })));
  cr.shore.forEach((s) => segs.push({ ...s, tint: E.color(pal[s.key]) }));
  const mirror = segs.map((s) => ({ s, d: Math.hypot((s.a[0] + s.b[0]) / 2 - Pd.x, (s.a[2] + s.b[2]) / 2 - Pd.z) }))
    .sort((a, b) => a.d - b.d).slice(0, MAX_SEG).map((o) => o.s);

  // ── butterflies: wander round the crowns ──
  const nBf = Math.min(MAX_BF, opts.butterflies ?? 6);
  const bfRng = E.makeNoise(seed + 401), br = () => bfRng.rand();
  const bfKeys = ['aqua', 'violet', 'rose', 'amber', 'sky', 'lilac', 'blush', 'honey'];
  const butterflies = Array.from({ length: nBf }, (_, i) => {
    const home = crowns.length ? crowns[i % crowns.length] : { c: [0, base + 0.9, 0], r: 0.3 };
    return { home: home.c, rad: home.r * 1.1 + 0.1 + 0.1 * br(), ph: br() * 6.28, sp: 0.35 + 0.25 * br(), flap: 9 + 5 * br(), tint: E.color(pal[bfKeys[i % bfKeys.length]]), scale: 0.075 + 0.025 * br(), p: [0, 0, 0], d: [1, 0, 0], fl: br() * 6 };
  });
  const bfPos = (b, t) => {
    const a = t * b.sp + b.ph;
    return [b.home[0] + Math.cos(a) * b.rad + 0.08 * Math.sin(a * 2.3 + b.ph),
      b.home[1] + 0.06 * Math.sin(a * 1.7 + b.ph * 2) + 0.04,
      b.home[2] + Math.sin(a) * b.rad * 0.85 + 0.08 * Math.cos(a * 1.9)];
  };

  // ── GPU resources ──
  const dev = engine.device;
  const buffers = [];
  const vbOf = (m) => {
    const n = m.positions.length / 3, data = new Float32Array(n * 11);
    for (let i = 0; i < n; i++) {
      const o = i * 11;
      data[o] = m.positions[i * 3]; data[o + 1] = m.positions[i * 3 + 1]; data[o + 2] = m.positions[i * 3 + 2];
      data[o + 3] = m.normals[i * 3]; data[o + 4] = m.normals[i * 3 + 1]; data[o + 5] = m.normals[i * 3 + 2];
      data[o + 6] = m.uvs[i * 2]; data[o + 7] = m.uvs[i * 2 + 1];
      data[o + 8] = m.colors[i * 3]; data[o + 9] = m.colors[i * 3 + 1]; data[o + 10] = m.colors[i * 3 + 2];
    }
    const vb = dev.createBuffer({ size: data.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
    dev.queue.writeBuffer(vb, 0, data);
    const ib = dev.createBuffer({ size: Math.ceil(m.indices.byteLength / 4) * 4, usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST });
    dev.queue.writeBuffer(ib, 0, m.indices);
    buffers.push(vb, ib);
    return { vb, ib, count: m.indices.length };
  };
  const G = { crystal: vbOf(cr.mesh), grass: vbOf(grass), ground: groundWorld ? vbOf(groundWorld) : null, pond: vbOf(pond),
    crystal2: ext && opts.extraCrystal ? vbOf(opts.extraCrystal) : null, grass2: ext && opts.extraGrass ? vbOf(opts.extraGrass) : null };
  const nMotes = MOTES + (ext ? Math.max(0, Math.round(opts.extraMotes ?? 0)) : 0);

  const UF = 48 + MAX_BF * 12 + MAX_SEG * 12 + 4;
  const U = new Float32Array(UF);
  const ubuf = dev.createBuffer({ label: 'crystal-forest', size: U.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  buffers.push(ubuf);
  const OFF = { rip: 16, ripC: 32, bfP: 48, bfD: 48 + MAX_BF * 4, bfC: 48 + MAX_BF * 8, segA: 48 + MAX_BF * 12, segB: 48 + MAX_BF * 12 + MAX_SEG * 4, segC: 48 + MAX_BF * 12 + MAX_SEG * 8, ext: 48 + MAX_BF * 12 + MAX_SEG * 12 };
  const glow = opts.glow ?? 1, pulseAmp = opts.pulse ?? 0.12;
  const deep = E.color(pal.water);
  const chimes = [[0, -10, 0, -100], [0, -10, 0, -100], [0, -10, 0, -100], [0, -10, 0, -100]];
  const chimeTint = [[1, 1, 1], [1, 1, 1], [1, 1, 1], [1, 1, 1]];
  let chimeSlot = 0;
  const ripSpeed = 0.85;
  const fillStatic = () => {
    U.set([glow, pulseAmp, opts.wind ?? 0.3, ripSpeed], 0);
    U.set([Pd.x, Pd.z, Pd.r * 1.5, base + D.level], 4);
    U.set([deep[0], deep[1], deep[2], mirror.length], 8);
    U.set([nBf, opts.sparkle ?? 1, opts.chime ?? 1, 1], 12);
    U.set([ext ? opts.moteArea ?? 0.95 : 0, 0, 0, 0], OFF.ext);
    mirror.forEach((s, i) => {
      U.set([s.a[0], s.a[1], s.a[2], s.r * 1.1], OFF.segA + i * 4);
      U.set([s.b[0], s.b[1], s.b[2], 0], OFF.segB + i * 4);
      U.set([s.tint[0] * 0.35, s.tint[1] * 0.35, s.tint[2] * 0.35, 0], OFF.segC + i * 4);
    });
  };
  const fillDynamic = (t) => {
    chimes.forEach((c, i) => { U.set(c, OFF.rip + i * 4); U.set([...chimeTint[i], 0], OFF.ripC + i * 4); });
    butterflies.forEach((b, i) => {
      const p = bfPos(b, t), q = bfPos(b, t + 0.05);
      const d = V.norm(V.sub(q, p));
      U.set([p[0], p[1], p[2], b.scale], OFF.bfP + i * 4);
      U.set([d[0], d[1] * 0.3, d[2], t * b.flap + b.fl], OFF.bfD + i * 4);
      U.set([b.tint[0], b.tint[1], b.tint[2], 0.9], OFF.bfC + i * 4);
    });
  };
  fillStatic(); fillDynamic(0);
  dev.queue.writeBuffer(ubuf, 0, U);

  const S = GPUShaderStage;
  const layout1 = dev.createBindGroupLayout({ label: 'crystal-forest', entries: [{ binding: 0, visibility: S.VERTEX | S.FRAGMENT, buffer: { type: 'uniform' } }] });
  const bg1 = dev.createBindGroup({ layout: layout1, entries: [{ binding: 0, resource: { buffer: ubuf } }] });

  let pipes = null, disposed = false;
  const report = (m) => { E.gpuErrors.push('crystal-forest: ' + m); console.error('[crystal-forest] ' + m); };
  const compile = async (label, code) => {
    const mod = dev.createShaderModule({ label, code });
    const info = await mod.getCompilationInfo();
    let bad = false;
    for (const m of info.messages) { const s = `${label} wgsl ${m.type} L${m.lineNum}:${m.linePos} ${m.message}`; if (m.type === 'error') { bad = true; report(s); } else console.warn('[crystal-forest] ' + s); }
    return bad ? null : mod;
  };
  const ready = (async () => {
    const [mOp, mTr] = await Promise.all([
      compile('crystal-forest-opaque', E.WGSL.frame + COMMON_WGSL + CRYSTAL_VS_WGSL + GRASS_WGSL),
      compile('crystal-forest-trans', E.WGSL.frame + E.WGSL.trans + COMMON_WGSL + CRYSTAL_VS_WGSL + CRYSTAL_FS_WGSL + GROUND_WGSL + POND_WGSL + LIFE_WGSL),
    ]);
    if (!mOp || !mTr) return false;
    const color = engine.formats.color, ms = { count: engine.formats.sampleCount }, depth = engine.formats.depth;
    const vbuf = [E.VERTEX_LAYOUT];
    const posOnly = [{ arrayStride: 44, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }] }];
    const posNrm = [{ arrayStride: 44, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }, { shaderLocation: 1, offset: 12, format: 'float32x3' }] }];
    const oL = dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.frame, layout1] });
    const tL = dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.frame, layout1, engine.layouts.trans] });
    const add1 = { color: { srcFactor: 'one', dstFactor: 'one', operation: 'add' }, alpha: { srcFactor: 'zero', dstFactor: 'one', operation: 'add' } };
    const premul = { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' }, alpha: { srcFactor: 'zero', dstFactor: 'one', operation: 'add' } };
    const tDepth = { format: depth, depthWriteEnabled: false, depthCompare: 'less' };
    dev.pushErrorScope('validation');
    let out = null;
    try {
      const mk = (label, d) => dev.createRenderPipelineAsync({ label, multisample: ms, ...d });
      const [crDepth, grassP, crystal, ground, pondP, bf, mote] = await Promise.all([
        mk('cf-crystal-depth', { layout: oL, vertex: { module: mOp, entryPoint: 'vs_cr', buffers: vbuf },
          fragment: { module: mOp, entryPoint: 'fs_cr_depth', targets: [{ format: color, writeMask: 0 }] },
          primitive: { cullMode: 'back' }, depthStencil: { format: depth, depthWriteEnabled: true, depthCompare: 'less' } }),
        mk('cf-grass', { layout: oL, vertex: { module: mOp, entryPoint: 'vs_gr', buffers: vbuf },
          fragment: { module: mOp, entryPoint: 'fs_gr', targets: [{ format: color }] },
          primitive: { cullMode: 'none' }, depthStencil: { format: depth, depthWriteEnabled: true, depthCompare: 'less' } }),
        mk('cf-crystal', { layout: tL, vertex: { module: mTr, entryPoint: 'vs_cr', buffers: vbuf },
          fragment: { module: mTr, entryPoint: 'fs_cr', targets: [{ format: color }] },
          primitive: { cullMode: 'back' }, depthStencil: { format: depth, depthWriteEnabled: false, depthCompare: 'less-equal' } }),
        mk('cf-ground', { layout: tL, vertex: { module: mTr, entryPoint: 'vs_go', buffers: posNrm },
          fragment: { module: mTr, entryPoint: 'fs_go', targets: [{ format: color, blend: add1 }] },
          primitive: { cullMode: 'back' }, depthStencil: tDepth }),
        mk('cf-pond', { layout: tL, vertex: { module: mTr, entryPoint: 'vs_pd', buffers: posOnly },
          fragment: { module: mTr, entryPoint: 'fs_pd', targets: [{ format: color }] },
          primitive: { cullMode: 'back' }, depthStencil: tDepth }),
        mk('cf-butterfly', { layout: tL, vertex: { module: mTr, entryPoint: 'vs_bf', buffers: [] },
          fragment: { module: mTr, entryPoint: 'fs_bf', targets: [{ format: color, blend: premul }] },
          primitive: { cullMode: 'none' }, depthStencil: tDepth }),
        mk('cf-mote', { layout: tL, vertex: { module: mTr, entryPoint: 'vs_mo', buffers: [] },
          fragment: { module: mTr, entryPoint: 'fs_mo', targets: [{ format: color, blend: add1 }] },
          primitive: { cullMode: 'none' }, depthStencil: tDepth }),
      ]);
      out = { crDepth, grass: grassP, crystal, ground, pond: pondP, bf, mote };
    } catch (e) { report('pipeline ' + (e.message || e)); }
    const err = await dev.popErrorScope();
    if (err) { report('pipeline ' + err.message); return false; }
    if (!out || disposed) return false;
    pipes = out; scene.changed();
    return true;
  })();

  const draw = (p, g) => { p.setVertexBuffer(0, g.vb); p.setIndexBuffer(g.ib, 'uint32'); p.drawIndexed(g.count); };
  const prevOpaque = scene.onOpaque;
  const onOpaque = (ctx) => {
    if (prevOpaque) prevOpaque(ctx);
    if (!pipes || disposed) return;
    const p = ctx.pass;
    p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, bg1);
    p.setPipeline(pipes.grass); draw(p, G.grass);
    if (G.grass2) draw(p, G.grass2);
    p.setPipeline(pipes.crDepth); draw(p, G.crystal);   // crystal front faces into depth (no colour)
    if (G.crystal2) draw(p, G.crystal2);
  };
  const prevTrans = scene.onTransparent;
  const onTransparent = (ctx) => {
    if (prevTrans) prevTrans(ctx);
    if (!pipes || disposed) return;
    const p = ctx.pass;
    p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, bg1); p.setBindGroup(2, ctx.bindGroups.trans);
    p.setPipeline(pipes.crystal); draw(p, G.crystal);
    if (G.crystal2) draw(p, G.crystal2);
    p.setPipeline(pipes.pond); draw(p, G.pond);
    if (G.ground) { p.setPipeline(pipes.ground); draw(p, G.ground); }
    if (nBf) { p.setPipeline(pipes.bf); p.draw(12, nBf); }
    p.setPipeline(pipes.mote); p.draw(6, nMotes);
  };
  scene.onOpaque = onOpaque;
  scene.onTransparent = onTransparent;

  // ── sound: a soft glassy chime (WebAudio, only when opts.sound) ──
  let actx = null;
  const tone = (freq, when, gain) => {
    if (!opts.sound) return;
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      const t0 = actx.currentTime + when;
      for (const [r, g, dec] of [[1, 1, 2.6], [2.76, 0.4, 1.4], [5.4, 0.18, 0.7], [8.93, 0.07, 0.4]]) {
        const o = actx.createOscillator(), a = actx.createGain();
        o.type = 'sine'; o.frequency.value = freq * r;
        a.gain.setValueAtTime(0, t0); a.gain.linearRampToValueAtTime(gain * g, t0 + 0.006); a.gain.exponentialRampToValueAtTime(1e-4, t0 + dec);
        o.connect(a).connect(actx.destination); o.start(t0); o.stop(t0 + dec + 0.05);
      }
    } catch { /* audio unavailable */ }
  };
  const PENTA = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.66, 1318.5];

  /** Send a chime ring of light from a world point. */
  const chime = (pt, tintHex = null) => {
    const t = engine.time;
    chimes[chimeSlot] = [pt[0], pt[1], pt[2], t];
    const tc = tintHex ? E.color(tintHex) : [0.75, 0.9, 1.0];
    chimeTint[chimeSlot] = mix3(tc, [1, 1, 1], 0.35);
    chimeSlot = (chimeSlot + 1) % 4;
    if (flash) { flash.position = [pt[0], pt[1] + 0.08, pt[2]]; flash.color = E.color('#E8F4FF'); }
    const k = Math.floor(cl((pt[0] + 1.15) / 2.3) * 4.99);
    tone(PENTA[k + 2], 0, 0.05);
    crownLights.forEach((c, i) => {   // the crowns answer as the ring reaches them
      const d = V.len(V.sub(c.c, pt));
      if (d < 2.2) tone(PENTA[(i * 3 + k) % PENTA.length] * 0.5, d / ripSpeed, 0.025 / (1 + d));
    });
    scene.changed();
  };

  // ── per-frame ──
  let lastT = null;
  const update = (t) => {
    if (disposed || t === lastT) return;
    lastT = t;
    // slow breathing of the crown lights + a bright answer when a chime ring passes them
    crownLights.forEach((c, i) => {
      let boost = 0;
      for (const ch of chimes) {
        const age = t - ch[3]; if (age < 0 || age > 6) continue;
        const d = V.len(V.sub(c.c, ch));
        const x = (d - age * ripSpeed) / 0.25;
        boost += Math.exp(-x * x) * Math.exp(-age * 0.5) * 2.2;
      }
      c.l.intensity = c.base * (1 + pulseAmp * Math.sin(t * 0.55 + i * 1.7) + boost);
    });
    if (flash) {
      const last = chimes[(chimeSlot + 3) % 4], age = t - last[3];
      flash.intensity = age >= 0 && age < 3 ? 2.2 * Math.exp(-age * 2.2) * (opts.chime ?? 1) : 0;
    }
    fillDynamic(t);
    dev.queue.writeBuffer(ubuf, 0, U);
  };
  const prevUpdate = scene.update;
  if (opts.autoUpdate !== false) scene.update = (t, dt) => { if (prevUpdate) prevUpdate(t, dt); update(t, dt); };

  // ── picking: march the ray through the block (ground + sides), test crown spheres and trunk capsules ──
  const hw = D.slab.width / 2, hd = D.slab.depth / 2, rr = D.slab.radius;
  const rayOf = (e, vp) => {
    let r;
    const cr0 = engine.canvas.getBoundingClientRect();
    if (vp.element) r = vp.element.getBoundingClientRect();
    else { const q = typeof vp.rect === 'function' ? vp.rect() : vp.rect || { x: 0, y: 0, w: cr0.width, h: cr0.height }; r = { left: cr0.left + q.x, top: cr0.top + q.y, width: q.w, height: q.h }; }
    if (!r.width || !r.height) return null;
    const x = ((e.clientX - r.left) / r.width) * 2 - 1, y = 1 - ((e.clientY - r.top) / r.height) * 2;
    const aspect = vp.px && vp.px.h ? vp.px.w / vp.px.h : r.width / r.height;
    const m = vp.camera.matrices(aspect).invViewProj;
    const a = E.mat4.transformPoint(m, [x, y, 0]), b = E.mat4.transformPoint(m, [x, y, 1]);
    return { o: a, d: V.norm(V.sub(b, a)) };
  };
  const pick = (o, d) => {
    let best = Infinity, hit = null, tint = null;
    // crowns (spheres) and trunks (capsules, sampled)
    for (const k of crowns) {
      const oc = V.sub(o, k.c), b = V.dot(oc, d), c = V.dot(oc, oc) - k.r * k.r * 0.7, disc = b * b - c;
      if (disc > 0) { const s = -b - Math.sqrt(disc); if (s > 0 && s < best) { best = s; hit = V.add(o, V.scale(d, s)); tint = pal[k.t.cfg.key]; } }
    }
    for (const t of cr.trees) for (const s of t.segs) {
      const ab = V.sub(s.b, s.a), w = V.sub(o, s.a);
      const bb = V.dot(d, ab), cc = V.dot(ab, ab), dd = V.dot(d, w), ee = V.dot(ab, w), den = Math.max(cc - bb * bb, 1e-6);
      const u0 = cl((ee - bb * dd) / den), sp = Math.max(bb * u0 - dd, 0), u = cl((ee + bb * sp) / cc);
      const q = V.sub(V.add(o, V.scale(d, sp)), V.add(s.a, V.scale(ab, u)));
      if (V.len(q) < Math.max(s.r * 1.6, 0.03) && sp < best) { best = sp; hit = V.add(o, V.scale(d, sp)); tint = pal[t.cfg.key]; }
    }
    // block: march from the top of the bounding box
    const top = base + D.ground + 0.15;
    let s0 = 0;
    if (o[1] > top) { if (d[1] >= 0) s0 = Infinity; else s0 = (top - o[1]) / d[1]; }
    for (let s = s0, n = 0; s < Math.min(best, s0 + 12) && n < 3000; s += 0.004, n++) {
      const p = V.add(o, V.scale(d, s));
      if (p[1] < base - 0.01) break;
      if (rrSdf(p[0], p[2], hw, hd, rr) > 0) continue;
      if (p[1] <= base + Math.max(shape.height(p[0], p[2]), D.level)) { if (s < best) { best = s; hit = p; tint = null; } break; }
    }
    return hit ? { p: hit, tint } : null;
  };
  const onPointer = (e, vp) => {
    if (disposed || !vp || !e) return false;
    if (e.type === 'pointermove' || e.type === 'pointercancel' || e.type === 'lostpointercapture') return false;
    const ray = rayOf(e, vp); if (!ray) return false;
    const h = pick(ray.o, ray.d); if (!h) return false;
    chime(h.p, h.tint);
    vp.invalidate?.();
    return true;
  };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    for (const it of items) scene.remove(it);
    for (const l of lights) scene.removeLight(l);
    if (scene.onOpaque === onOpaque) scene.onOpaque = prevOpaque || null;
    if (scene.onTransparent === onTransparent) scene.onTransparent = prevTrans || null;
    if (opts.autoUpdate !== false) scene.update = prevUpdate || null;
    for (const b of buffers) b.destroy();
    try { actx?.close(); } catch { /* ignore */ }
    scene.changed();
  };

  const stats = { crystalVerts: cr.mesh.positions.length / 3, grassVerts: grass.positions.length / 3, groundVerts: blk.top.positions.length / 3 + blk.skirt.positions.length / 3 };
  return { update, onPointer, chime, dispose, items, lights, ready, dims: D, stats, butterflies, _uniform: U,
    shape, groundCol: blk.groundCol, pal, trees: cr.trees, crowns, pick };
}

/** Internals for offline checks (no GPU needed). */
export const _crystalForestInternal = { makeShape, buildBlock, buildCrystals, buildGrass, buildRocks, buildPondMesh, MB, prism, leaf, leafCluster, shardCluster, buildTree, rawMesh, orient, rrSdf, FALLEN, OUTCROPS, SHRUBS, MOTES, COMMON_WGSL, CRYSTAL_VS_WGSL, CRYSTAL_FS_WGSL, GRASS_WGSL, GROUND_WGSL, POND_WGSL, LIFE_WGSL };
