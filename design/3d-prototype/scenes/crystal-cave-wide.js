// Civilight 3D prototype — "크리스탈 동굴" WIDE: the full-screen environment of the crystal-cave world (home background).
// The block (scenes/crystal-cave.js) is a cube card; this is the same world seen from INSIDE a big cavern ("widen the
// inside space"): the camera stands low on a calcite shore at the edge of a still mirror pool and looks across the hall.
// Giant translucent selenite beams cross the space (Naica style, chisel terminations, fibrous striations, dispersion),
// a skylight shaft drops a dusty volumetric beam onto the floor behind terraced rimstone gours whose water mirrors the
// beams and the stalactites; geode pockets lined with amethyst glitter in the side walls; flowstone, draperies, soda
// straws and stalagmites; the hall recedes into darkness with a few soft crystal glows. No cube, no cut faces.
//
// Rendered into a SQUARE viewport. The cover (phone) screen shows only the centred 390/844 strip, so the beam, the
// crossing of the two biggest selenite beams and their reflection in the pool sit in the middle column; the sides carry
// the walls, geodes, columns and more beams. The top band is the dark roof with stalactite silhouettes (title bar); the
// lower-left is the calm dark shore and pool (dock + title text).
//
// Geometry (quality first): the rock is ONE signed distance field (floor with rimstone dams, vaulted roof, bedded walls,
// pendants, flowstone columns, geode hollows, the shaft) polygonised with surface nets on a FRUSTUM-ADAPTED grid: the
// grid lives in camera space (screen x, screen y, log depth), so every cell covers about the same few pixels whatever
// its distance — dense near the lens, sparse in the distance, nothing outside the view. Only blocks near the surface are
// evaluated (coarse-to-fine). Each vertex is projected onto the true surface (one Newton step) and gets the analytic
// field gradient as its normal, so silhouettes and shading are smooth; the shader adds per-pixel lumps, grain, bedding,
// wet film, micro-gours and druse sparkle. Speleothems are swept tubes with LOD by projected size; crystals are the
// block's faceted prisms (crisp flat facets from derivatives).
//
// The camera must stay where the grid was built: use the returned `camera` (mode 'tilt', ±2°; the grid has a margin
// for ±3°). The sun only shines down the shaft: an analytic beam mask × the key-light shadow map (rock, crystals).
//
//   import { createCrystalCaveWide } from './scenes/crystal-cave-wide.js';
//   const cave = createCrystalCaveWide(engine, scene, {});
//   const cam = new E.OrbitCamera(cave.camera);
//   const vp = engine.addViewport({ element, scene, camera: cam, ...cave.viewport });
//   element.addEventListener('pointerdown', (e) => cave.onPointer(e, vp));   // chime of light (+ ripple on water)
//   cave.dispose();

import * as E from '../engine.js';
import { CAVE_PALETTE, _caveShared as CS } from './crystal-cave.js';

const V = E.vec3, M4 = E.mat4;
const { RB, MB, tube, appendMesh, prism, makeVNoise, basis, rawMesh, sm, cl, mix3, mixHex, smin, hash1 } = CS;
const { MAX_SEG, MOTES, BEAM_MOTES } = CS;

// ───────────────────────────── layout (block units: the block cube is 2.3 wide) ─────────────────────────────
export const CRYSTAL_WIDE_DIMS = {
  x0: -6.5, x1: 6.5, z0: -18, z1: 4.6,      // area of the 2D caches
  level: 0,                                 // main pool surface
};
const DW = CRYSTAL_WIDE_DIMS;

// camera: low on the shore, looking across the main pool toward the beam
const CAM = { eye: [0.05, 0.46, 3.05], pitch: 0.12, yaw: 0, fov: 60, look: 2.4 };

// cavern plan: centre line x and half width along z (knots), roof height profile (knots)
const PLAN = [[4.6, -0.2, 2.1], [3.0, -0.1, 2.3], [1.0, 0.0, 2.75], [-1.5, 0.1, 3.3], [-4.0, 0.25, 3.9], [-6.5, 0.2, 4.1], [-9.0, -0.2, 3.4], [-11.5, -0.4, 2.2], [-13.5, -0.6, 1.1], [-18, -0.8, 0.85]];
const ROOF = [[4.6, 1.45], [3.0, 1.75], [1.5, 2.45], [-1.0, 3.25], [-4.0, 3.75], [-7.0, 3.6], [-10.0, 2.9], [-12.5, 1.9], [-18, 1.4]];
const FLOOR = [[4.6, 0.05], [2.4, 0.03], [0.5, 0.0], [-1.4, 0.05], [-3.0, 0.22], [-4.6, 0.36], [-7.0, 0.5], [-10.0, 0.62], [-13.0, 0.66], [-18, 0.7]];

// pools: the main mirror pool in front of the camera and rimstone gours terracing up toward the sunlit patch
const POOLS = [
  { x: 0.0, z: 1.0, rx: 1.95, rz: 1.45, ph: 1.3, level: 0.0, depth: 0.12, main: true },
  { x: -0.85, z: -1.25, rx: 0.95, rz: 0.62, ph: 0.4, level: 0.075, depth: 0.06 },
  { x: 0.95, z: -1.45, rx: 0.8, rz: 0.55, ph: 2.1, level: 0.095, depth: 0.06 },
  { x: -0.15, z: -2.35, rx: 0.7, rz: 0.5, ph: 4.0, level: 0.17, depth: 0.05, pearls: true },
  { x: -1.55, z: -2.75, rx: 0.62, rz: 0.45, ph: 5.1, level: 0.21, depth: 0.05 },
  { x: 1.5, z: -2.85, rx: 0.6, rz: 0.42, ph: 3.3, level: 0.235, depth: 0.05 },
  { x: 0.45, z: -4.75, rx: 0.75, rz: 0.5, ph: 0.9, level: 0.39, depth: 0.05 },
];

// skylight: the sun patch on the floor (x, z) and the direction toward the sun (up the shaft)
const SHAFT = { x: 0.2, z: -3.55, sun: [0.16, 0.86, -0.48], r: 0.17, top: 5.4 };

// geode pockets on the walls: side (-1 left, +1 right), z, y, radius, crystal count, light
const POCKETS = [
  { side: -1, z: -0.6, y: 1.05, r: 0.34, count: 260, li: 0.5 },
  { side: 1, z: -1.9, y: 1.35, r: 0.3, count: 240, li: 0.45 },
  { side: -1, z: -3.9, y: 1.9, r: 0.22, count: 140, li: 0 },
  { side: 1, z: 0.9, y: 0.95, r: 0.2, count: 120, li: 0 },
  { side: -1, z: 1.7, y: 0.62, r: 0.15, count: 80, li: 0 },
  { side: 1, z: -6.3, y: 1.4, r: 0.24, count: 140, li: 0 },
];

// flowstone columns (x, z, waist radius, phase)
const COLUMNS = [[-2.15, -2.4, 0.2, 0.3], [2.55, -3.6, 0.24, 1.7], [-3.2, -7.4, 0.3, 2.9], [3.0, -8.8, 0.22, 4.1]];

// giant selenite beams: end a, end b, radius, own glow light. Ends inside rock are buried; free ends get chisels.
const BEAMS = [
  { a: [-2.55, -0.25, -2.3], b: [2.4, 2.5, -6.2], r: 0.19, li: 0.55 },     // the X, rising to the right
  { a: [-2.7, 2.95, -6.0], b: [1.9, -0.2, -2.35], r: 0.17, li: 0.5 },      // the X, falling to the right
  { a: [-4.5, 0.9, -8.6], b: [3.8, 2.6, -10.6], r: 0.24, li: 0.4 },        // far, across the hall
  { a: [3.3, 1.35, 0.4], b: [1.35, 0.1, -1.0], r: 0.13, li: 0 },           // right foreground, lying
  { a: [-3.4, 2.45, 0.1], b: [-1.6, 0.2, -1.6], r: 0.14, li: 0 },          // left, leaning
  { a: [-3.2, 0.5, -5.4], b: [-0.6, 1.5, -5.9], r: 0.11, li: 0 },
  { a: [4.4, 0.3, -6.2], b: [1.4, 1.75, -7.8], r: 0.15, li: 0 },
  { a: [0.6, 3.6, -8.2], b: [-0.9, 0.55, -7.0], r: 0.13, li: 0 },
  { a: [-1.2, 3.5, -2.4], b: [-0.25, 2.2, -3.2], r: 0.08, li: 0 },         // hanging from the vault
  { a: [2.95, 2.4, -1.2], b: [1.4, 1.9, -2.0], r: 0.07, li: 0 },
];

// smaller crystal clusters on the floor (x, z): selenite blades (key 0) or quartz points (key 3); glow light
const CLUSTERS = [
  { x: -1.25, z: 0.05, count: 9, lmin: 0.1, lmax: 0.42, r: 0.028, key: 0, spread: 0.7 },
  { x: 1.7, z: -0.4, count: 8, lmin: 0.08, lmax: 0.36, r: 0.024, key: 0, spread: 0.6 },
  { x: -0.6, z: -3.6, count: 7, lmin: 0.06, lmax: 0.28, r: 0.02, key: 3, spread: 0.6 },
  { x: 1.9, z: -5.4, count: 8, lmin: 0.1, lmax: 0.5, r: 0.032, key: 0, spread: 0.6, li: 0.3 },
  { x: -1.9, z: -9.4, count: 9, lmin: 0.12, lmax: 0.6, r: 0.04, key: 0, spread: 0.6, li: 0.45 },
  { x: 0.9, z: -11.6, count: 7, lmin: 0.1, lmax: 0.5, r: 0.035, key: 3, spread: 0.5, li: 0.4 },
  { x: 0.75, z: 2.35, count: 5, lmin: 0.03, lmax: 0.1, r: 0.01, key: 3, spread: 0.6 },
  { x: -2.3, z: -5.8, count: 6, lmin: 0.08, lmax: 0.3, r: 0.024, key: 0, spread: 0.7 },
];

export const CRYSTAL_WIDE_PALETTE = {
  ...CAVE_PALETTE,
  lime: '#9A8F82', limeDark: '#6C6257', ceil: '#776C61', calcite: '#DDD2BC', bed: '#D8D2C2',
};

export const CRYSTAL_WIDE_ENV = {
  // the "sky" of the engine environment acts as the cave's bounce light (pale rock all around), not a sky
  skyTop: '#2A2A2E', skyHorizon: '#3A3836', ground: '#3C3630',
  sunDir: SHAFT.sun, sunIntensity: 4.2, sunColor: '#FFE7C8', softbox: 0.0, ambient: 1.0, fog: 0.085, fogColor: '#0B0F17',
};

/** Recommended OrbitCamera options: fixed eye on the shore, gentle tilt only (the rock grid is built for this view). */
export const CRYSTAL_WIDE_CAMERA = (() => {
  const fw = [Math.sin(CAM.yaw) * Math.cos(CAM.pitch) * -1, Math.sin(CAM.pitch), -Math.cos(CAM.yaw) * Math.cos(CAM.pitch)];
  const target = V.add(CAM.eye, V.scale(fw, CAM.look));
  return { target, yaw: CAM.yaw, pitch: -CAM.pitch, distance: CAM.look, fov: CAM.fov, near: 0.06, far: 60,
    mode: 'tilt', tiltDeg: 2, minDistance: CAM.look, maxDistance: CAM.look, minPitch: -CAM.pitch - 0.05, maxPitch: -CAM.pitch + 0.05, deviceTilt: true };
})();

/** Recommended addViewport extras. */
export const CRYSTAL_WIDE_VIEWPORT = {
  radius: 0, exposure: 1.0, bloom: 1.2,
  grade: { saturation: 1.04, contrast: 1.05, vignette: 0.2, warmth: 0.02 },
};

// ───────────────────────────── small helpers ─────────────────────────────
/** Piecewise smooth (cosine-eased) interpolation over knots sorted by descending key. */
function knots(K, z, col = 1) {
  if (z >= K[0][0]) return K[0][col];
  for (let i = 0; i < K.length - 1; i++) {
    const a = K[i], b = K[i + 1];
    if (z <= a[0] && z >= b[0]) { const t = (a[0] - z) / (a[0] - b[0]); const s = t * t * (3 - 2 * t); return a[col] + (b[col] - a[col]) * s; }
  }
  return K[K.length - 1][col];
}

/** 2D float cache on a regular xz grid with bilinear lookup. */
function cache2(x0, x1, z0, z1, h, fn) {
  const nx = Math.ceil((x1 - x0) / h) + 1, nz = Math.ceil((z1 - z0) / h) + 1;
  const A = new Float32Array(nx * nz);
  for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) A[i + k * nx] = fn(x0 + i * h, z0 + k * h);
  const ih = 1 / h;
  const at = (x, z) => {
    let fx = (x - x0) * ih, fz = (z - z0) * ih;
    if (fx < 0) fx = 0; else if (fx > nx - 1.001) fx = nx - 1.001;
    if (fz < 0) fz = 0; else if (fz > nz - 1.001) fz = nz - 1.001;
    const i = fx | 0, k = fz | 0, tx = fx - i, tz = fz - k, o = i + k * nx;
    const a = A[o] + (A[o + 1] - A[o]) * tx, b = A[o + nx] + (A[o + nx + 1] - A[o + nx]) * tx;
    return a + (b - a) * tz;
  };
  return at;
}

// ───────────────────────────── cavern shape (signed field: + air, − rock) ─────────────────────────────
function makeWideShape(seed) {
  const n = E.makeNoise(seed), vn = makeVNoise(seed + 3), vn2 = makeVNoise(seed + 9);
  const sun = V.norm(SHAFT.sun);
  const lobe = (p, a) => 1 + 0.08 * Math.sin(5 * a + p.ph) + 0.05 * Math.sin(11 * a + 2 * p.ph) + 0.04 * Math.sin(3 * a - p.ph);
  const poolDn = (p, x, z) => { const dx = (x - p.x) / p.rx, dz = (z - p.z) / p.rz; return Math.hypot(dx, dz) / lobe(p, Math.atan2(dz, dx)); };
  const poolR = (p) => Math.sqrt(p.rx * p.rz);

  // plan: signed distance to the cavern outline (negative inside)
  const planRaw = (x, z) => {
    const xc = knots(PLAN, z, 1) + 0.25 * n.fbm2(z * 0.35 + 3, 1.7, { octaves: 2 });
    const hw = knots(PLAN, z, 2) * (1 + 0.1 * n.fbm2(z * 0.6 + (x > xc ? 5 : -5), 2.3, { octaves: 3 }));
    return Math.abs(x - xc) - hw;
  };
  const plan = cache2(DW.x0, DW.x1, DW.z0, DW.z1, 0.05, planRaw);

  // floor: rising ramp with talus toward the walls, rimstone dams around the pools
  const ramp = (x, z) => {
    const pd = plan(x, z);
    return knots(FLOOR, z) + 0.035 * n.fbm2(x * 0.9 + 2, z * 0.9 - 1, { octaves: 3 }) + 0.006 * n.fbm2(x * 5, z * 5 + 3, { octaves: 2 })
      + 0.55 * Math.pow(sm(-1.6, 0.25, pd), 1.6);
  };
  const floorRaw = (x, z) => {
    let f = ramp(x, z);
    for (const p of POOLS) {
      const dn = poolDn(p, x, z);
      if (dn > 1.6) continue;
      const R = poolR(p), d = (dn - 1) * R;
      const crest = p.level + 0.014;
      const top = Math.max(f, crest);
      if (d < 0) {
        const bed = p.level - p.depth * (1 - 0.55 * dn * dn);
        const wi = 0.06 + 0.04 * p.main;
        f = bed + (top - bed) * sm(-wi, 0, d);
      } else {
        const dam = crest - 0.55 * d - 3.5 * d * d;
        f = Math.max(f, dam);
      }
    }
    return f;
  };
  const floor = cache2(-5, 5, DW.z0, DW.z1, 0.025, floorRaw);

  // roof: a vault high over the hall, coming down toward the walls and near the camera; domes and pendants
  const shTopZ = SHAFT.z + (sun[2] / sun[1]) * 4.0, shTopX = SHAFT.x + (sun[0] / sun[1]) * 4.0;
  const roofRaw = (x, z) => {
    const pd = plan(x, z);
    const hw = knots(PLAN, z, 2), t = cl(1 + pd / hw);   // 0 on the centre line .. 1 at the wall
    let c = knots(ROOF, z) * (1 - 0.32 * Math.pow(t, 2.2));
    c += 0.28 * n.fbm2(x * 0.55 + 7, z * 0.55 - 3, { octaves: 3 });
    const pend = Math.max(0, n.fbm2(x * 0.9 - 4, z * 0.9 + 6, { octaves: 3 }) - 0.12);
    c -= 1.1 * pend * pend;
    c += 0.05 * n.fbm2(x * 2.6 + 1, z * 2.6, { octaves: 3 });
    c += 0.3 * Math.exp(-((x - shTopX * 0.9) ** 2 + (z - shTopZ * 0.95) ** 2) / 1.4);   // dome under the shaft
    return c;
  };
  const roof = cache2(DW.x0, DW.x1, DW.z0, DW.z1, 0.04, roofRaw);
  // phase field for the bedding (2D, cached)
  const phase = cache2(DW.x0, DW.x1, DW.z0, DW.z1, 0.08, (x, z) => 0.5 * n.fbm2(x * 0.5 + 9, z * 0.5, { octaves: 2 }));

  // bedded limestone: layers ~0.17 thick, some stand out, soft beds between them are eroded into notches
  const strata = (y, x, z) => {
    const s = y * 5.8 + phase(x, z);
    const L = Math.floor(s), u = s - L;
    return 0.04 * (Math.sqrt(Math.max(0, 1 - (2 * u - 1) ** 2)) - 0.7) + 0.035 * (hash1(L * 17.3) - 0.5);
  };

  // shaft: from the sun patch up toward the sun, elliptical, narrowest in the roof slab, flared at both ends
  const patch0 = [SHAFT.x, floor(SHAFT.x, SHAFT.z), SHAFT.z];
  const [sE1, sE2] = basis(sun);
  const roofAtShaft = (() => { for (let s = 0.5; s < 8; s += 0.02) { const p = V.add(patch0, V.scale(sun, s)); if (p[1] > roof(p[0], p[2])) return p[1]; } return 4; })();
  const shaftAir = (x, y, z) => {
    if (y < roofAtShaft - 0.9) return -1;
    const vx = x - patch0[0], vy = y - patch0[1], vz = z - patch0[2];
    const al = vx * sun[0] + vy * sun[1] + vz * sun[2];
    const px = vx - sun[0] * al, py = vy - sun[1] * al, pz = vz - sun[2] * al;
    const h = y - roofAtShaft;
    const s = 1 + 1.3 * sm(0.05, -0.7, h) + 0.6 * sm(0.5, 1.6, h);
    const ra = 0.36 * s, rb = 0.27 * s;
    const q = Math.hypot((px * sE1[0] + py * sE1[1] + pz * sE1[2]) / ra, (px * sE2[0] + py * sE2[1] + pz * sE2[2]) / rb);
    return (1 - q) * rb + 0.03 * vn(x * 6, y * 6, z * 6);
  };

  // geode pockets: centred just inside the wall surface
  const pockets = POCKETS.map((k) => {
    // find the wall at (z, y) from the centre line outward
    const xc = knots(PLAN, k.z, 1);
    let x = xc;
    for (let s = 0; s < 6; s += 0.01) { x = xc + k.side * s; if (plan(x, k.z) > -0.02) break; }
    return { ...k, c: [x + k.side * 0.06 - k.side * 0.0, k.y, k.z] };
  });
  // columns
  const cols = COLUMNS.map(([x, z, r, ph]) => ({ x, z, r, ph, f: floor(x, z), c: roof(x, z), reach: r * 4.2 + 0.25 }));
  const colD = (cd, x, y, z) => {
    const u = cl((y - cd.f) / (cd.c - cd.f));
    const dx = x - cd.x - 0.08 * Math.sin(y * 1.6 + cd.ph), dz = z - cd.z - 0.08 * Math.cos(y * 1.3 + cd.ph * 1.3);
    const d = Math.hypot(dx, dz);
    const rb = cd.r * (1 - 0.18 * Math.sin(Math.PI * u) + 1.6 * Math.exp(-u / 0.09) + 2.0 * Math.exp(-(1 - u) / 0.1)) * (1 + 0.06 * Math.sin(y * 9 + cd.ph));
    if (d > rb * 1.25 + 0.06) return (d - rb * 1.2) * 0.8;
    const a = Math.atan2(dz, dx);
    const r = rb * (1 + 0.12 * Math.sin(a * 7 + cd.ph + 1.5 * Math.sin(y * 2 + cd.ph)) + 0.05 * Math.sin(a * 15 + y * 5));
    return (d - r) * 0.8;
  };
  // 3D lumps near the surface (calmer on the floor where sediment smooths the rock)
  const lumps = (x, y, z, f) => {
    const w = 1 - 0.75 * sm(0.3, 0.0, y - f);
    return w * (0.06 * vn(x * 2.2, y * 2.8, z * 2.2) + 0.022 * vn2(x * 6.5 + 3, y * 6.5, z * 6.5 - 2) + 0.008 * vn(x * 17, y * 17 + 5, z * 17));
  };

  /** Signed field: positive in the cavern air, negative in rock. */
  const sdf = (x, y, z) => {
    const f = floor(x, z), c = roof(x, z), pd = plan(x, z);
    let a = smin(y - f, (c - y) * 0.85, 0.3);
    // walls: bedded, lumpy, undercut a little at the floor
    const wall = -pd + strata(y, x, z) - 0.18 * sm(f + 0.4, f, y);
    a = smin(a, wall, 0.45);
    if (a > 0.5) return a;
    for (const cd of cols) if (Math.abs(x - cd.x) < cd.reach && Math.abs(z - cd.z) < cd.reach) a = smin(a, colD(cd, x, y, z), 0.2);
    const aa = Math.abs(a);
    if (aa < 0.3) a += lumps(x, y, z, f) * sm(0.3, 0.15, aa);
    if (y > roofAtShaft - 0.9) a = Math.max(a, shaftAir(x, y, z));
    for (const k of pockets) {
      const dx = x - k.c[0], dy = y - k.c[1], dz = z - k.c[2];
      if (Math.abs(dx) > k.r + 0.1 || Math.abs(dy) > k.r + 0.1 || Math.abs(dz) > k.r + 0.1) continue;
      a = Math.max(a, k.r - Math.hypot(dx * 1.15, dy, dz) + 0.012 * vn(x * 30, y * 30, z * 30));
    }
    return a;
  };
  return { sdf, floor, roof, plan, ramp, strata, poolDn, poolR, lobe, pockets, cols, shaftAir, sun, patch0, roofAtShaft, noise: n, vn };
}

// ───────────────────────────── frustum-adapted grid + sparse surface nets ─────────────────────────────
/**
 * Polygonise the field on a grid laid out in camera space: u, v = screen coordinates (tan-space), w = log depth.
 * Blocks of 4³ cells are evaluated only near the surface (coarse 16³ lattice first, conservative Lipschitz margins).
 */
function buildFrustumSurface(sdf, cam, opt) {
  const { eye, R, U, Fw, tx, ty } = cam;
  const NU = opt.nu, NV = opt.nu, umax = opt.umax;
  const du = (2 * umax) / NU;
  const z0 = opt.near, z1 = opt.far, dl = du * tx * opt.aniso;
  const NW = Math.ceil(Math.log(z1 / z0) / dl);
  const B = 4, NBu = NU / B, NBv = NV / B, NBw = Math.ceil(NW / B);
  const NWp = NBw * B;
  const P1 = NU + 1, P2 = (NU + 1) * (NV + 1);
  const zOf = (k) => z0 * Math.exp(k * dl);
  const world = (i, j, k, out) => {
    const u = -umax + i * du, v = -umax + j * du, z = zOf(k);
    const a = u * tx * z, b = v * ty * z;
    out[0] = eye[0] + R[0] * a + U[0] * b + Fw[0] * z;
    out[1] = eye[1] + R[1] * a + U[1] * b + Fw[1] * z;
    out[2] = eye[2] + R[2] * a + U[2] * b + Fw[2] * z;
    return out;
  };
  const tmp = [0, 0, 0];
  let evals = 0;
  const ev = (i, j, k) => { world(i, j, k, tmp); evals++; return sdf(tmp[0], tmp[1], tmp[2]); };
  // lattice-4 values (coarse): (NBu+1)(NBv+1)(NBw+1)
  const L1 = NBu + 1, L2 = (NBu + 1) * (NBv + 1);
  const lat = new Float32Array(L2 * (NBw + 1)).fill(NaN);
  const latAt = (a, b, c) => { const q = a + b * L1 + c * L2; let v = lat[q]; if (v !== v) { v = lat[q] = ev(a * B, b * B, c * B); } return v; };
  // world size of a cell at lattice depth k (max of lateral and depth spacing), used for the margin test
  const cellAt = (k) => zOf(k) * Math.max(du * Math.max(tx, ty) * 1.45, dl);
  const LIP = opt.lipschitz;
  // pass 1: 16³ super-blocks → 4³ blocks near the surface
  const S = 4;   // super-block = S blocks
  const slotOf = new Int32Array(NBu * NBv * NBw).fill(-1);
  const blocks = [];
  for (let c = 0; c < NBw; c += S) for (let b = 0; b < NBv; b += S) for (let a = 0; a < NBu; a += S) {
    const a1 = Math.min(NBu, a + S), b1 = Math.min(NBv, b + S), c1 = Math.min(NBw, c + S);
    let mn = Infinity, mx = -Infinity;
    for (let q = 0; q < 8; q++) { const v = latAt(q & 1 ? a1 : a, q & 2 ? b1 : b, q & 4 ? c1 : c); if (v < mn) mn = v; if (v > mx) mx = v; }
    const diag = cellAt(c1 * B) * B * S * 0.9;
    if ((mn > diag * LIP || mx < -diag * LIP)) continue;
    for (let cc = c; cc < c1; cc++) for (let bb = b; bb < b1; bb++) for (let aa = a; aa < a1; aa++) {
      let mn2 = Infinity, mx2 = -Infinity;
      for (let q = 0; q < 8; q++) { const v = latAt(aa + (q & 1), bb + ((q >> 1) & 1), cc + ((q >> 2) & 1)); if (v < mn2) mn2 = v; if (v > mx2) mx2 = v; }
      const dg = cellAt((cc + 1) * B) * B * 0.9;
      if (mn2 > dg * LIP || mx2 < -dg * LIP) continue;
      slotOf[aa + bb * NBu + cc * NBu * NBv] = blocks.length / 3;
      blocks.push(aa, bb, cc);
    }
  }
  const nb = blocks.length / 3;
  // pass 2: per near block, the 3³ lattice of 2-cell sub-blocks first; only sub-blocks near the surface get all points,
  // the rest are filled by trilinear interpolation (same sign everywhere, so no spurious surface)
  const vals = new Float32Array(nb * 125).fill(NaN);
  const live = new Uint8Array(nb);
  for (let s = 0; s < nb; s++) {
    const i0 = blocks[s * 3] * B, j0 = blocks[s * 3 + 1] * B, k0 = blocks[s * 3 + 2] * B, o = s * 125;
    for (let k = 0; k <= B; k += 2) for (let j = 0; j <= B; j += 2) for (let i = 0; i <= B; i += 2) {
      const corner = (i !== 2) && (j !== 2) && (k !== 2);
      vals[o + i + j * 5 + k * 25] = corner ? latAt((i0 + i) / B, (j0 + j) / B, (k0 + k) / B) : ev(i0 + i, j0 + j, k0 + k);
    }
    const dg2 = cellAt(k0 + B) * 2 * 0.9 * LIP;
    for (let sk = 0; sk < 2; sk++) for (let sj = 0; sj < 2; sj++) for (let si = 0; si < 2; si++) {
      const a = si * 2, b = sj * 2, c = sk * 2;
      let mn = Infinity, mx = -Infinity;
      for (let q = 0; q < 8; q++) { const v = vals[o + a + (q & 1) * 2 + (b + ((q >> 1) & 1) * 2) * 5 + (c + ((q >> 2) & 1) * 2) * 25]; if (v < mn) mn = v; if (v > mx) mx = v; }
      if (mn > dg2 || mx < -dg2) continue;
      live[s] = 1;
      for (let k = c; k <= c + 2; k++) for (let j = b; j <= b + 2; j++) for (let i = a; i <= a + 2; i++) {
        const q = o + i + j * 5 + k * 25;
        if (vals[q] !== vals[q]) vals[q] = ev(i0 + i, j0 + j, k0 + k);
      }
    }
    if (!live[s]) continue;
    for (let k = 0; k <= B; k++) for (let j = 0; j <= B; j++) for (let i = 0; i <= B; i++) {
      const q = o + i + j * 5 + k * 25;
      if (vals[q] === vals[q]) continue;
      const a = Math.min(2, i >> 1) * 2, b = Math.min(2, j >> 1) * 2, c = Math.min(2, k >> 1) * 2;
      const A = a === 4 ? 2 : a, Bq = b === 4 ? 2 : b, Cq = c === 4 ? 2 : c;
      const tx2 = (i - A) / 2, ty2 = (j - Bq) / 2, tz2 = (k - Cq) / 2;
      const g = (x, y, z) => vals[o + (A + x * 2) + (Bq + y * 2) * 5 + (Cq + z * 2) * 25];
      const x00 = g(0, 0, 0) + (g(1, 0, 0) - g(0, 0, 0)) * tx2, x10 = g(0, 1, 0) + (g(1, 1, 0) - g(0, 1, 0)) * tx2;
      const x01 = g(0, 0, 1) + (g(1, 0, 1) - g(0, 0, 1)) * tx2, x11 = g(0, 1, 1) + (g(1, 1, 1) - g(0, 1, 1)) * tx2;
      const y0 = x00 + (x10 - x00) * ty2, y1 = x01 + (x11 - x01) * ty2;
      vals[q] = y0 + (y1 - y0) * tz2;
    }
  }
  // pass 3: surface nets vertices (grid coordinates)
  const vid = new Int32Array(nb * 64).fill(-1);
  const GP = [];   // grid-space vertex positions (i, j, k floats)
  const cOff = [0, 1, 5, 6, 25, 26, 30, 31];
  const cPos = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]];
  const EDG = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  const cv = new Float32Array(8);
  for (let s = 0; s < nb; s++) {
    if (!live[s]) continue;
    const o = s * 125;
    for (let k = 0; k < B; k++) for (let j = 0; j < B; j++) for (let i = 0; i < B; i++) {
      const base = o + i + j * 5 + k * 25;
      let mask = 0;
      for (let c = 0; c < 8; c++) { cv[c] = vals[base + cOff[c]]; if (cv[c] < 0) mask |= 1 << c; }
      if (mask === 0 || mask === 255) continue;
      let sx = 0, sy = 0, sz = 0, cnt = 0;
      for (const [a, b] of EDG) {
        if (((mask >> a) & 1) === ((mask >> b) & 1)) continue;
        const t = cv[a] / (cv[a] - cv[b]);
        sx += cPos[a][0] + (cPos[b][0] - cPos[a][0]) * t; sy += cPos[a][1] + (cPos[b][1] - cPos[a][1]) * t; sz += cPos[a][2] + (cPos[b][2] - cPos[a][2]) * t; cnt++;
      }
      vid[s * 64 + i + j * 4 + k * 16] = GP.length / 3;
      GP.push(blocks[s * 3] * B + i + sx / cnt, blocks[s * 3 + 1] * B + j + sy / cnt, blocks[s * 3 + 2] * B + k + sz / cnt);
    }
  }
  const cellV = (i, j, k) => {
    if (i < 0 || j < 0 || k < 0 || i >= NU || j >= NV || k >= NWp) return -1;
    const s = slotOf[(i >> 2) + (j >> 2) * NBu + (k >> 2) * NBu * NBv];
    return s < 0 ? -1 : vid[s * 64 + (i & 3) + (j & 3) * 4 + (k & 3) * 16];
  };
  // pass 4: quads across sign-changing edges
  const I = [];
  for (let s = 0; s < nb; s++) {
    if (!live[s]) continue;
    const o = s * 125, I0 = blocks[s * 3] * B, J0 = blocks[s * 3 + 1] * B, K0 = blocks[s * 3 + 2] * B;
    for (let k = 0; k < B; k++) for (let j = 0; j < B; j++) for (let i = 0; i < B; i++) {
      const base = o + i + j * 5 + k * 25, s0 = vals[base] < 0;
      const gi = I0 + i, gj = J0 + j, gk = K0 + k;
      if ((vals[base + 1] < 0) !== s0) { const a = cellV(gi, gj - 1, gk - 1), b = cellV(gi, gj, gk - 1), c = cellV(gi, gj, gk), d = cellV(gi, gj - 1, gk); if (a >= 0 && b >= 0 && c >= 0 && d >= 0) I.push(a, b, c, a, c, d); }
      if ((vals[base + 5] < 0) !== s0) { const a = cellV(gi - 1, gj, gk - 1), b = cellV(gi, gj, gk - 1), c = cellV(gi, gj, gk), d = cellV(gi - 1, gj, gk); if (a >= 0 && b >= 0 && c >= 0 && d >= 0) I.push(a, b, c, a, c, d); }
      if ((vals[base + 25] < 0) !== s0) { const a = cellV(gi - 1, gj - 1, gk), b = cellV(gi, gj - 1, gk), c = cellV(gi, gj, gk), d = cellV(gi - 1, gj, gk); if (a >= 0 && b >= 0 && c >= 0 && d >= 0) I.push(a, b, c, a, c, d); }
    }
  }
  // grid → world
  const nv = GP.length / 3, P = new Float32Array(nv * 3), cellW = new Float32Array(nv);
  for (let q = 0; q < nv; q++) {
    const i = GP[q * 3], j = GP[q * 3 + 1], k = GP[q * 3 + 2];
    const u = -umax + i * du, v = -umax + j * du, z = zOf(k);
    const a = u * tx * z, b = v * ty * z;
    P[q * 3] = eye[0] + R[0] * a + U[0] * b + Fw[0] * z;
    P[q * 3 + 1] = eye[1] + R[1] * a + U[1] * b + Fw[1] * z;
    P[q * 3 + 2] = eye[2] + R[2] * a + U[2] * b + Fw[2] * z;
    cellW[q] = z * du * tx;
  }
  return { P, I: new Uint32Array(I), cellW, evals, blocks: nb, NW, NU, GP };
}

export const _wideInternal = { makeWideShape, buildFrustumSurface, knots, cache2 };
