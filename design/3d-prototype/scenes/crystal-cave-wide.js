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
  { x: 0.0, z: 1.0, rx: 1.95, rz: 1.45, ph: 1.3, level: 0.0, depth: 0.3, main: true },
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
  { side: -1, z: -0.6, y: 1.05, r: 0.34, count: 260, li: 0.9 },
  { side: 1, z: -1.9, y: 1.35, r: 0.3, count: 240, li: 0 },
  { side: -1, z: -3.9, y: 1.9, r: 0.22, count: 140, li: 0 },
  { side: 1, z: 0.9, y: 0.95, r: 0.2, count: 120, li: 0 },
  { side: -1, z: 1.7, y: 0.62, r: 0.15, count: 80, li: 0 },
  { side: 1, z: -6.3, y: 1.4, r: 0.24, count: 140, li: 0 },
];

// flowstone columns (x, z, waist radius, phase)
const COLUMNS = [[-2.15, -2.4, 0.2, 0.3], [2.55, -3.6, 0.24, 1.7], [-3.2, -7.4, 0.3, 2.9], [3.0, -8.8, 0.22, 4.1]];

// giant selenite beams: end a, end b, radius, own glow light. Ends inside rock are buried; free ends get chisels.
const BEAMS = [
  { a: [-2.7, -0.3, -2.0], b: [2.5, 2.7, -6.0], r: 0.3, li: 0.6 },        // the X, rising to the right
  { a: [-2.9, 3.0, -5.6], b: [1.7, -0.25, -2.1], r: 0.27, li: 0 },      // the X, falling to the right
  { a: [-4.5, 0.9, -8.6], b: [3.8, 2.7, -10.4], r: 0.36, li: 0.9 },       // far, across the hall
  { a: [3.4, 1.45, 0.5], b: [1.3, 0.12, -0.9], r: 0.2, li: 0 },            // right foreground, lying
  { a: [-3.3, 0.5, -5.2], b: [-0.7, 1.55, -5.9], r: 0.17, li: 0 },
  { a: [4.4, 0.3, -6.2], b: [1.4, 1.8, -7.8], r: 0.22, li: 0 },
  { a: [0.6, 3.7, -8.2], b: [-0.9, 0.55, -7.0], r: 0.2, li: 0 },
];

// smaller crystal clusters on the floor (x, z): selenite blades (key 0) or quartz points (key 3); glow light
const CLUSTERS = [
  { x: -1.25, z: 0.05, count: 9, lmin: 0.1, lmax: 0.42, r: 0.028, key: 0, spread: 0.7 },
  { x: 1.7, z: -0.4, count: 8, lmin: 0.08, lmax: 0.36, r: 0.024, key: 0, spread: 0.6 },
  { x: -0.6, z: -3.6, count: 7, lmin: 0.06, lmax: 0.28, r: 0.02, key: 3, spread: 0.6 },
  { x: 1.9, z: -5.4, count: 8, lmin: 0.1, lmax: 0.5, r: 0.032, key: 0, spread: 0.6, li: 0.3 },
  { x: -1.9, z: -9.4, count: 9, lmin: 0.12, lmax: 0.6, r: 0.04, key: 0, spread: 0.6, li: 0.8 },
  { x: 0.9, z: -11.6, count: 7, lmin: 0.1, lmax: 0.5, r: 0.035, key: 3, spread: 0.5, li: 0.4 },
  { x: 0.75, z: 2.35, count: 5, lmin: 0.03, lmax: 0.1, r: 0.01, key: 3, spread: 0.6 },
  { x: -2.3, z: -5.8, count: 6, lmin: 0.08, lmax: 0.3, r: 0.024, key: 0, spread: 0.7 },
];

export const CRYSTAL_WIDE_PALETTE = {
  ...CAVE_PALETTE,
  lime: '#A49F97', limeDark: '#76716B', ceil: '#6E6A65', mud: '#55493F', calcite: '#E2DED6', flow: '#BFA48A', cream: '#D8D4CD',
  moon: '#ECEAE6', bed: '#D6D3CC', tan: '#8C847B', water: '#2B7C93',
};

export const CRYSTAL_WIDE_ENV = {
  // the "sky" of the engine environment acts as the cave's bounce light (pale rock all around), not a sky
  skyTop: '#5C5B5A', skyHorizon: '#8E8B86', ground: '#7C7670',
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
  radius: 0, exposure: 1.15, bloom: 1.2,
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
        const wi = p.main ? 0.1 : 0.06;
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
    for (const cd of cols) if (Math.abs(x - cd.x) < cd.reach && Math.abs(z - cd.z) < cd.reach) a = smin(a, colD(cd, x, y, z), 0.2);
    if (a > 0.5) return a;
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


// ───────────────────────────── camera ─────────────────────────────
function camBasis(c) {
  const eye = [c.target[0] + c.distance * Math.cos(c.pitch) * Math.sin(c.yaw), c.target[1] + c.distance * Math.sin(c.pitch), c.target[2] + c.distance * Math.cos(c.pitch) * Math.cos(c.yaw)];
  const Fw = V.norm(V.sub(c.target, eye)), R = V.norm(V.cross(Fw, [0, 1, 0])), U = V.cross(R, Fw);
  const t = Math.tan((c.fov * Math.PI) / 360);
  const proj = (p) => { const d = V.sub(p, eye), z = V.dot(d, Fw); return [V.dot(d, R) / (z * t), V.dot(d, U) / (z * t), z]; };
  const visible = (p, m = 1.1) => { const q = proj(p); return q[2] > 0.12 && Math.abs(q[0]) < m && Math.abs(q[1]) < m; };
  // pixels per world unit at view depth z for a 1000 px square (LOD reference)
  return { eye, Fw, R, U, tx: t, ty: t, proj, visible, ppu: (z) => 500 / (Math.max(z, 0.1) * t) };
}

// ───────────────────────────── rock vertices: projection, normals, occlusion, paint ─────────────────────────────
function makeWidePaint(shape, pal) {
  const c = (k) => E.color(pal[k]);
  const lime = c('lime'), limeD = c('limeDark'), ceilC = c('ceil'), mud = c('mud'), calc = c('calcite'), flow = c('flow'), cream = c('cream'),
    moon = c('moon'), bed = c('bed'), ag = [c('agate'), c('agate2'), c('agate3')], vug = c('vug'), moss = c('moss');
  const vn = shape.vn, sun = shape.sun, A0 = shape.patch0;
  const CASC = [[-1, -2.9, 0.55], [1, -0.5, 0.45], [-1, -5.3, 0.7], [1, -4.7, 0.55], [-1, 0.9, 0.35], [1, -7.6, 0.8]];
  const reach = (x, y, z) => {
    const d2 = (x - A0[0]) ** 2 + (z - A0[2]) ** 2;
    return (0.78 + 0.36 * Math.exp(-d2 / 5) + 0.3 * Math.exp(-d2 / 0.5)) * (1 - 0.5 * sm(-5, -13, z)) * (1 - 0.15 * sm(1.0, 3.0, y)) * (1 - 0.7 * sm(1.1, 2.2, y) * sm(-3.5, 0.0, z));
  };
  const shaftDist = (x, y, z) => {
    const vx = x - A0[0], vy = y - A0[1], vz = z - A0[2], al = vx * sun[0] + vy * sun[1] + vz * sun[2];
    return Math.hypot(vx - sun[0] * al, vy - sun[1] * al, vz - sun[2] * al);
  };
  const paint = (p, nr, ao) => {
    const [x, y, z] = p;
    const f = shape.floor(x, z), pd = shape.plan(x, z);
    const mott = 1 + 0.09 * vn(x * 4, y * 4, z * 4) + 0.05 * vn(x * 13, y * 13, z * 13);
    const amb = cl(ao * reach(x, y, z));
    // geode pockets: vug lining inside, banded agate rind around the mouth
    for (const k of shape.pockets) {
      const dd = Math.hypot((x - k.c[0]) * 1.15, y - k.c[1], z - k.c[2]);
      if (dd < k.r + 0.015) return { c: vug.map((v) => v * mott), a: [0.15, 1, amb, 0.4] };
      if (dd < k.r + 0.13) {
        const bnd = Math.floor((dd - k.r) / 0.02 + 0.5 * vn(x * 12, y * 12, z * 12));
        const cc = ag[((bnd % 3) + 3) % 3];
        return { c: mix3(cc, lime, sm(k.r + 0.08, k.r + 0.13, dd)).map((v) => v * mott), a: [0.3, 0.4, amb, 0.8] };
      }
    }
    const sd = shaftDist(x, y, z);
    if (y > shape.roofAtShaft - 0.35 && sd < 0.9) {   // the shaft: sun-bleached rock, moss toward the light
      let col = mix3(lime, cream, 0.22);
      col = mix3(col, moss, 0.6 * sm(shape.roofAtShaft + 0.3, shape.roofAtShaft + 1.4, y) * cl(0.5 + vn(x * 7, y * 7, z * 7)));
      return { c: col.map((v) => v * mott), a: [0.12, 0.06, Math.max(amb, 0.5), 0.15] };
    }
    // flowstone columns: banded orange / cream, wet
    for (const cd of shape.cols) {
      const d = Math.hypot(x - cd.x, z - cd.z);
      if (d < cd.r * 3.3 && y > cd.f - 0.05 && y < cd.c + 0.1) {
        const bands = 0.5 + 0.5 * Math.sin(y * 26 + 2.5 * vn(x * 5, y * 2, z * 5) + cd.ph);
        let col = mix3(mix3(cream, flow, 0.3 + 0.45 * bands), calc, 0.2 * sm(0.3, 0.8, vn(x * 12, y * 3, z * 12)));
        const kk = sm(cd.r * 3.3, cd.r * 2.1, d);
        col = mix3(nr[1] > 0.5 ? calc : lime, col, kk);
        return { c: col.map((v) => v * mott), a: [0.45 + 0.4 * kk, 0.05, amb, 0.85 * kk] };
      }
    }
    if (nr[1] > 0.5 && y < f + 0.3) {
      // floor: white calcite around and in the pools, rims with growth bands, mud in hollows, crust
      let near = 0, inPool = null, rim = 0;
      for (const pl of POOLS) {
        const dn = shape.poolDn(pl, x, z);
        if (dn < 1.0 && y < pl.level + 0.004) inPool = pl;
        near = Math.max(near, sm(2.0, 1.05, dn));
        rim = Math.max(rim, sm(0.08, 0.0, Math.abs(dn - 1.0) * shape.poolR(pl)) * (y > pl.level - 0.03 ? 1 : 0));
      }
      if (inPool) {
        const dep = inPool.level - y;
        const col = mix3(mix3(bed, calc, 0.4 + 0.3 * vn(x * 8, 0, z * 8)), mud, 0.55 * sm(0.04, 0.2, dep)).map((v) => v * (1 - 0.45 * cl(dep / 0.2)));
        return { c: col, a: [1, 0.25, amb, 0.95] };
      }
      const mm = sm(-0.05, 0.35, vn(x * 1.3 + 3, 0.5, z * 1.3 - 2) * 0.7 + 0.3 * vn(x * 4, 1.5, z * 4)) * (1 - near);
      let col = mix3(mix3(lime, calc, 0.5), mud, mm * 0.85);
      col = mix3(col, calc, near * 0.8);
      const band = 0.5 + 0.5 * Math.sin(y * 260 + vn(x * 9, 0, z * 9) * 3);
      col = mix3(col, mix3(cream, flow, 0.35 * band), rim * 0.55);
      return { c: col.map((v) => v * mott), a: [cl(0.3 + 0.45 * mm + 0.5 * near + 0.3 * rim), 0.14 * (1 - mm), amb, cl(0.5 * mm + 0.7 * near + rim)] };
    }
    if (nr[1] < -0.35 && y > f + 0.9) {
      // roof: darker bedding plane, wet seeps, crystal crust patches
      let col = mix3(ceilC, limeD, 0.45 * cl(0.5 + vn(x * 1.6 + 2, y, z * 1.6)));
      const seep = sm(0.15, 0.45, vn(x * 2.2 - 7, y * 0.5, z * 2.2 + 1));
      col = mix3(col, cream, seep * 0.35);
      return { c: col.map((v) => v * mott), a: [0.12 + 0.35 * seep, 0.3 * sm(0.1, 0.4, vn(x * 3 + 9, y, z * 3 - 4)), amb, 0.3 * seep] };
    }
    // walls: bedded limestone, flowstone cascades, wet streaks, moonmilk, crust
    const side = Math.sign(x - knots(PLAN, z, 1)) || 1;
    let casc = 0;
    for (const [sdn, zc, w] of CASC) if (sdn === side) casc = Math.max(casc, Math.exp(-(((z - zc) / w) ** 2)) * sm(f + 0.05, f + 0.6, y) * sm(f + 3.0, f + 1.6, y) * sm(-0.6, -0.05, pd));
    const band = 0.5 + 0.5 * Math.sin(y * 48 + 3 * vn(x * 4, y * 1.5, z * 4));
    let col = mix3(lime, limeD, 0.35 * cl(0.5 + vn(x * 2, y * 6, z * 2)));
    const streak = sm(0.25, 0.6, vn(x * 16, y * 1.4, z * 16));
    col = mix3(col, mix3(flow, cream, band * 0.6), cl(casc * 1.3));
    const mm = sm(0.35, 0.6, vn(x * 2.5 + 11, y * 2.5, z * 2.5 - 3)) * (1 - cl(casc * 2));
    col = mix3(col, moon, mm * 0.55);
    let druse = 0.35 * sm(0.3, 0.55, vn(x * 4 - 3, y * 4, z * 4 + 8)) * (1 - cl(casc * 2));
    for (const k of shape.pockets) druse = Math.max(druse, 0.8 * sm(k.r * 2.6, k.r * 1.2, Math.hypot(x - k.c[0], y - k.c[1], z - k.c[2])));
    return { c: col.map((v) => v * mott), a: [cl(0.2 + 0.5 * streak + 0.6 * cl(casc * 1.4)), cl(druse), amb, cl(cl(casc * 1.4) * 0.95 + mm * 0.5)] };
  };
  return { paint, reach };
}

/** Project the nets vertices onto the surface, analytic normals, multi-scale occlusion, paint → packed arrays. */
function finishRock(shape, g, pal) {
  const sdf = shape.sdf, P = g.P, n = P.length / 3;
  const N = new Float32Array(n * 3), C = new Float32Array(n * 3), A = new Float32Array(n * 4);
  const { paint, reach } = makeWidePaint(shape, pal);
  const AOD = [0.05, 0.18, 0.55, 1.4], AOW = [0.4, 0.32, 0.26, 0.18];
  for (let q = 0; q < n; q++) {
    let x = P[q * 3], y = P[q * 3 + 1], z = P[q * 3 + 2];
    const h = Math.max(0.0015, g.cellW[q] * 0.7);
    // tetrahedral gradient; the mean of the four samples is the field at the centre (to second order)
    const f1 = sdf(x + h, y - h, z - h), f2 = sdf(x - h, y - h, z + h), f3 = sdf(x - h, y + h, z - h), f4 = sdf(x + h, y + h, z + h);
    let gx = f1 - f2 - f3 + f4, gy = -f1 - f2 + f3 + f4, gz = -f1 + f2 - f3 + f4;
    const gl = Math.hypot(gx, gy, gz) || 1;
    gx /= gl; gy /= gl; gz /= gl;
    const f0 = (f1 + f2 + f3 + f4) * 0.25, gm = gl / (4 * h);
    const lim = g.cellW[q] * 0.7;
    const st = Math.max(-lim, Math.min(lim, f0 / Math.max(gm, 0.3)));
    x -= gx * st; y -= gy * st; z -= gz * st;
    P[q * 3] = x; P[q * 3 + 1] = y; P[q * 3 + 2] = z;
    N[q * 3] = gx; N[q * 3 + 1] = gy; N[q * 3 + 2] = gz;
    let occ = 0;
    for (let k = 0; k < 4; k++) { const d = AOD[k]; occ += Math.max(0, d - sdf(x + gx * d, y + gy * d, z + gz * d)) / d * AOW[k]; }
    const ao = cl(1 - occ * 0.75);
    const pt = paint([x, y, z], [gx, gy, gz], ao);
    C[q * 3] = pt.c[0]; C[q * 3 + 1] = pt.c[1]; C[q * 3 + 2] = pt.c[2];
    A.set(pt.a, q * 4);
  }
  // orient every triangle along its vertex normals (out of the rock, into the air)
  const I = g.I;
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
    if (cx * (N[a] + N[b] + N[c]) + cy * (N[a + 1] + N[b + 1] + N[c + 1]) + cz * (N[a + 2] + N[b + 2] + N[c + 2]) < 0) { const tmp = I[t + 1]; I[t + 1] = I[t + 2]; I[t + 2] = tmp; }
  }
  return { P, N, C, A, I, n, reach };
}

// ───────────────────────────── speleothems ─────────────────────────────
function buildWideSpeleothems(rb, shape, pal, cam, reach, seed) {
  const rng = E.makeNoise(seed + 501), rnd = () => rng.rand();
  const vn = shape.vn, sdf = shape.sdf;
  const col = (k) => E.color(pal[k]);
  const cream = col('cream'), flow = col('flow'), calc = col('calcite'), moon = col('moon');
  const rust = E.color('#7E4A2C'), tan = E.color(pal.tan);
  const amb = (p) => cl(reach(p[0], p[1], p[2]) * 0.82);
  const roofAt = (x, z) => {
    const c = shape.roof(x, z);
    let lo = null;
    for (let y = c - 0.6; y < c + 0.5; y += 0.02) if (sdf(x, y, z) < 0) { lo = y; break; }
    if (lo === null) return null;
    let a = lo - 0.02, b = lo;
    for (let i = 0; i < 6; i++) { const m = (a + b) / 2; if (sdf(x, m, z) < 0) b = m; else a = m; }
    return b;
  };
  const floorAt = (x, z) => {
    const f = shape.floor(x, z);
    let hi = null;
    for (let y = f + 0.4; y > f - 0.3; y -= 0.01) if (sdf(x, y, z) < 0) { hi = y; break; }
    return hi;
  };
  const segsFor = (p, r) => Math.max(6, Math.min(24, Math.round((6.283 * r * cam.ppu(cam.proj(p)[2])) / 3)));
  const ringsFor = (p, L, lo = 6, hi = 40) => Math.max(lo, Math.min(hi, Math.round((L * cam.ppu(cam.proj(p)[2])) / 5)));
  const drips = [], tips = [], placed = [];
  const free = (x, z, d) => placed.every(([px, pz, pr]) => Math.hypot(px - x, pz - z) > d + pr);
  const shaftClear = (x, z) => { const a = shape.patch0, s = shape.sun, t = (shape.roofAtShaft - a[1]) / s[1]; return Math.hypot(x - (a[0] + s[0] * t), z - (a[2] + s[2] * t)) > 0.5; };
  const nearShaftRim = (x, z) => { const a = shape.patch0, s = shape.sun, t = (shape.roofAtShaft - a[1]) / s[1]; return Math.hypot(x - (a[0] + s[0] * t), z - (a[2] + s[2] * t)); };
  let nStal = 0;

  const stalactite = (x, z, L, r0, o = {}) => {
    const y0 = roofAt(x, z);
    if (y0 === null) return null;
    const tipP = [x, y0 - L, z];
    if (!cam.visible(tipP, 1.15) && !cam.visible([x, y0, z], 1.15)) return null;
    const ph = rnd() * 6.28, bend = [(rnd() - 0.5) * 0.12 * L, 0, (rnd() - 0.5) * 0.12 * L];
    const mid = [x, y0 - L * 0.5, z];
    const rings = ringsFor(mid, L, 8, 44);
    const pts = [], radii = [];
    const root = 0.06 + r0;
    for (let j = 0; j <= rings; j++) {
      const u = j / rings, yy = y0 + root - (L + root) * u, uu = cl((u * (L + root) - root) / L);
      pts.push([x + bend[0] * uu * uu, yy, z + bend[2] * uu * uu]);
      radii.push(r0 * Math.pow(1 - uu * 0.985, 0.8) * (1 + 0.45 * Math.exp(-uu / 0.1)) * (1 + 0.05 * Math.sin(uu * L * 60 + ph)) + 0.0016);
    }
    const tip = [pts[rings][0], y0 - L - 0.004, pts[rings][2]];
    const dark = rnd() * 0.55;
    const ab = amb(mid);
    tube(rb, pts, radii, segsFor(mid, r0 * 1.4), (u, p) => {
      const bands = 0.5 + 0.5 * Math.sin(u * L * 55 + ph + 2 * vn(p[0] * 20, p[1] * 20, p[2] * 20));
      const cc = mix3(mix3(cream, tan, dark * (0.4 + 0.6 * bands)), moon, sm(0.75, 1, u) * 0.6);
      return { c: cc, a: [0.35 + 0.6 * u, 0.05, ab, 0.85], b: [0.25 * u, 0] };
    }, { tipEnd: tip, rough: (i, k, a) => 1 + 0.05 * Math.sin(a * 3 + i * 0.5 + ph) });
    if (o.drop !== false && rnd() < 0.6) {
      const dr = Math.max(0.004, r0 * 0.18);
      const dm = E.icosphere({ radius: dr, detail: 2 });
      appendMesh(rb, E.transformMesh(dm, M4.trs([tip[0], tip[1] - dr * 0.7, tip[2]], [0, 0, 0], [1, 1.25, 1])), () => ({ c: [0.6, 0.66, 0.7], a: [1, 0, ab, 1], b: [0, 1] }));
    }
    tips.push({ p: tip, root: [x, y0, z], L });
    placed.push([x, z, r0 * 1.5]);
    nStal++;
    return tip;
  };

  // drip sources over the pools (the falling drops and rings)
  const dripSpots = [[0.35, 0.55], [-0.75, 1.25], [0.95, 1.4], [-0.85, -1.2], [0.95, -1.45], [-0.15, -2.35], [-1.5, -2.7], [1.45, -2.85]];
  dripSpots.forEach(([x, z], i) => {
    const L = 0.22 + 0.35 * rnd(), tip = stalactite(x, z, L, 0.03 + 0.02 * rnd(), { drop: false });
    if (!tip) return;
    const pool = POOLS.find((p) => shape.poolDn(p, x, z) < 0.92);
    if (!pool) return;
    const h = tip[1] - pool.level;
    if (h < 0.3) return;
    drips.push({ x: tip[0], z: tip[2], tip: tip[1], level: pool.level, period: 2.4 + 2.6 * hash1(i * 3.3 + seed), phase: 7 * hash1(i * 9.1), fall: Math.sqrt((2 * h) / CS.GRAV) });
  });
  // a fringe around the shaft opening, seen against the light
  for (let i = 0; i < 46; i++) {
    const a = rnd() * 6.283, d = 0.42 + Math.pow(rnd(), 1.4) * 0.75;
    const t = (shape.roofAtShaft - shape.patch0[1]) / shape.sun[1];
    const x = shape.patch0[0] + shape.sun[0] * t + Math.cos(a) * d, z = shape.patch0[2] + shape.sun[2] * t + Math.sin(a) * d * 0.8;
    if (!free(x, z, 0.03)) continue;
    stalactite(x, z, 0.06 + 0.4 * rnd() * rnd() + 0.05 * rnd(), 0.018 + 0.03 * rnd());
  }
  // ceiling joints: stalactites line up along fractures
  const joints = [
    { a: [-3.2, 1.6], b: [3.0, -1.2], n: 50 }, { a: [-2.8, -4.0], b: [3.2, -2.2], n: 46 }, { a: [-1.2, 2.6], b: [1.6, -6.5], n: 40 },
    { a: [-3.4, -7.0], b: [2.8, -9.4], n: 40 }, { a: [1.6, 2.8], b: [3.3, -3.5], n: 26 }, { a: [-1.8, 2.6], b: [-3.5, -3.0], n: 26 },
  ];
  for (const j of joints) for (let i = 0; i < j.n; i++) {
    const u = (i + rnd() * 0.8) / j.n;
    const x = j.a[0] + (j.b[0] - j.a[0]) * u + (rnd() - 0.5) * 0.18, z = j.a[1] + (j.b[1] - j.a[1]) * u + (rnd() - 0.5) * 0.18;
    if (shape.plan(x, z) > -0.12 || !shaftClear(x, z)) continue;
    const big = rnd() < 0.28;
    let L = big ? 0.25 + 0.75 * rnd() : 0.05 + 0.2 * rnd(), r = big ? 0.045 + 0.04 * rnd() : 0.014 + 0.02 * rnd();
    if (z > -2.5 && rnd() < 0.45) continue;
    if (z > 0.2) { L *= 0.6; if (rnd() < 0.75) continue; }   // keep the near roof a quiet fringe, not a curtain across the view
    if (!free(x, z, r * 1.2)) continue;
    stalactite(x, z, L, r);
  }
  // scattered, larger toward the walls and the far hall
  for (let tries = 0, made = 0; made < 260 && tries < 6000; tries++) {
    const x = -4.4 + 8.8 * rnd(), z = -13 + 16.2 * rnd();
    const pd = shape.plan(x, z);
    if (pd > -0.1 || !shaftClear(x, z)) continue;
    const wallK = sm(-1.4, -0.2, pd), farK = sm(-2, -9, z);
    const big = rnd() < 0.15 + 0.3 * Math.max(wallK, farK);
    let L = big ? 0.2 + (0.4 + 0.6 * wallK) * rnd() : 0.04 + 0.16 * rnd(), r = big ? 0.035 + 0.045 * rnd() : 0.012 + 0.016 * rnd();
    if (z > -2.5 && rnd() < 0.45) continue;
    if (z > 0.2) { L *= 0.55 + 0.45 * wallK; if (rnd() < 0.75) continue; }
    if (!free(x, z, r * 1.2)) continue;
    if (stalactite(x, z, L, r)) made++;
  }
  // soda straws: clusters of thin hollow tubes with a hanging drop
  for (let c = 0; c < 46; c++) {
    const cx = -3.8 + 7.6 * rnd(), cz = -11 + 14 * rnd();
    if (shape.plan(cx, cz) > -0.2 || !shaftClear(cx, cz)) continue;
    const nS = 8 + Math.floor(rnd() * 14);
    for (let i = 0; i < nS; i++) {
      const x = cx + (rnd() - 0.5) * 0.25, z = cz + (rnd() - 0.5) * 0.25;
      const y0 = roofAt(x, z);
      if (y0 === null || !cam.visible([x, y0, z], 1.12)) continue;
      const L = 0.04 + 0.3 * rnd() * rnd(), r = 0.0045 + 0.0025 * rnd();
      const pts = [[x, y0 + 0.04, z], [x, y0 - L * 0.5, z], [x + (rnd() - 0.5) * 0.006, y0 - L, z]];
      const ab = amb(pts[1]);
      tube(rb, pts, [r * 1.7, r, r], 6, (u) => ({ c: mix3(cream, moon, 0.4 + 0.4 * u), a: [0.6 + 0.4 * u, 0, ab, 1], b: [0.7, 0.2 * u] }));
      if (rnd() < 0.7) {
        const dm = E.icosphere({ radius: r * 1.3, detail: 1 });
        appendMesh(rb, E.transformMesh(dm, M4.trs([pts[2][0], y0 - L - r * 0.9, pts[2][2]], [0, 0, 0], [1, 1.3, 1])), () => ({ c: [0.6, 0.66, 0.7], a: [1, 0, ab, 1], b: [0, 1] }));
      }
    }
  }

  // curtains (draperies): folded, banded, translucent sheets hanging from the sloping roof near the walls
  let nCur = 0;
  const curtain = (pts2, Lmax, foldA) => {
    const path = E.catmullRom(pts2.map(([x, z]) => [x, 0, z]), 120);
    const NA = path.length;
    let plen = 0;
    for (let i = 1; i < NA; i++) plen += V.len(V.sub(path[i], path[i - 1]));
    const folds = Math.max(4, Math.round(plen / 0.16)), ph = rnd() * 6.28;
    const colsD = [];
    for (let i = 0; i < NA; i++) {
      const u = i / (NA - 1);
      const t = V.norm(V.sub(path[Math.min(NA - 1, i + 1)], path[Math.max(0, i - 1)]));
      const nrm = V.norm([t[2], 0, -t[0]]);
      const fold = Math.sin(u * folds * 6.2831853 + ph);
      const base = V.add(path[i], V.scale(nrm, foldA * fold));
      const yTop = roofAt(base[0], base[2]);
      const env = Math.pow(Math.sin(Math.PI * u), 0.6);
      const Lh = yTop === null ? 0 : Lmax * env * (0.6 + 0.4 * (0.5 + 0.5 * Math.cos(u * folds * 6.2831853 + ph))) * (0.85 + 0.3 * hash1(i * 0.37 + ph));
      const dfold = Math.cos(u * folds * 6.2831853 + ph) * folds * 6.2831853 * foldA / Math.max(plen, 0.01);
      colsD.push({ base, yTop: yTop === null ? 3 : yTop, Lh, sn: V.norm(V.sub(nrm, V.scale(t, dfold))) });
    }
    const NV = 18, front = [], back = [];
    for (const { base, yTop, Lh, sn } of colsD) {
      const fr = [], bk = [];
      for (let j = 0; j <= NV; j++) {
        const v = j / NV, y = yTop + 0.06 - (Lh + 0.06) * v, th = 0.004 + 0.008 * v * v;
        const s0 = Lh - (yTop - y);
        const bnd = 0.5 + 0.5 * Math.sin(s0 * 60 + 3 * vn(base[0] * 12, y * 5, base[2] * 12) + ph);
        const dark = sm(0.55, 0.85, bnd) * (0.5 + 0.5 * hash1(Math.floor(s0 * 10) + ph));
        const cc = mix3(mix3(cream, calc, 0.3), rust, dark * 0.5);
        const ab = amb([base[0], y, base[2]]);
        fr.push(rb.v(V.add([base[0], y, base[2]], V.scale(sn, th)), sn, cc, [0.4 + 0.5 * v, 0, ab, 0.9], [1, 0]));
        bk.push(rb.v(V.add([base[0], y, base[2]], V.scale(sn, -th)), V.scale(sn, -1), cc, [0.4 + 0.5 * v, 0, ab, 0.9], [1, 0]));
      }
      front.push(fr); back.push(bk);
    }
    for (let i = 0; i < NA - 1; i++) for (let j = 0; j < NV; j++) for (const gq of [front, back]) {
      const a = gq[i][j], b = gq[i + 1][j], c = gq[i + 1][j + 1], d = gq[i][j + 1]; rb.t(a, b, c); rb.t(a, c, d);
    }
    for (let i = 0; i < NA - 1; i++) {   // rounded drip edge
      const mk = (q) => rb.v([rb.P[q * 3], rb.P[q * 3 + 1], rb.P[q * 3 + 2]], [0, -1, 0], [rb.C[q * 3], rb.C[q * 3 + 1], rb.C[q * 3 + 2]], [1, 0, rb.A[q * 4 + 2], 0.9], [1, 0]);
      const a2 = mk(front[i][NV]), b2 = mk(front[i + 1][NV]), c2 = mk(back[i + 1][NV]), d2 = mk(back[i][NV]);
      rb.t(a2, b2, c2); rb.t(a2, c2, d2);
    }
    nCur++;
  };
  // run curtains along the walls, a little inside them
  const wallLine = (side, za, zb, inset) => {
    const pts = [];
    for (let i = 0; i <= 3; i++) {
      const z = za + (zb - za) * (i / 3);
      let x = knots(PLAN, z, 1);
      for (let s = 0; s < 6; s += 0.02) { x = knots(PLAN, z, 1) + side * s; if (shape.plan(x, z) > -inset) break; }
      pts.push([x, z]);
    }
    return pts;
  };
  curtain(wallLine(-1, 1.6, -0.4, 0.55), 0.55, 0.05);
  curtain(wallLine(1, 0.2, -1.4, 0.6), 0.6, 0.05);
  curtain(wallLine(-1, -3.6, -5.6, 0.8), 0.75, 0.06);
  curtain(wallLine(1, -5.6, -7.4, 0.7), 0.7, 0.06);
  curtain(wallLine(-1, -6.4, -8.6, 0.6), 0.6, 0.05);
  curtain([[-0.9, 2.2], [-0.2, 2.35], [0.6, 2.25]], 0.22, 0.03);

  // stalagmites: stacked plates, splash cups, flared feet (not in the pools, not on the sunlit patch, not in front of the lens)
  const eye = cam.eye, A0 = shape.patch0;
  const corridor = (x, z) => { const vx = A0[0] - eye[0], vz = A0[2] - eye[2], L2 = vx * vx + vz * vz; const s = cl(((x - eye[0]) * vx + (z - eye[2]) * vz) / L2); return Math.hypot(x - eye[0] - vx * s, z - eye[2] - vz * s); };
  let nMite = 0;
  const stalagmite = (x, z, H, r0) => {
    const y0 = floorAt(x, z);
    if (y0 === null || !cam.visible([x, y0 + H * 0.5, z], 1.12)) return;
    const ph = rnd() * 6.28;
    const mid = [x, y0 + H * 0.5, z];
    const rings = ringsFor(mid, H, 8, 40);
    const pts = [], radii = [];
    const lean = [(rnd() - 0.5) * 0.12 * H, 0, (rnd() - 0.5) * 0.12 * H];
    const cup = rnd() < 0.3;
    for (let j = 0; j <= rings; j++) {
      const u = j / rings;
      pts.push([x + lean[0] * u * u, y0 - 0.04 + (H + 0.04) * u, z + lean[2] * u * u]);
      let r = r0 * Math.pow(1 - Math.pow(u, 2.2), 0.55) * (1 + 1.5 * Math.exp(-u / 0.05)) * (1 + 0.08 * Math.sin(u * H * 45 + ph) + 0.05 * Math.sin(u * H * 19));
      if (cup && u > 0.9) r = Math.max(r, r0 * 0.45);
      radii.push(Math.max(r, 0.002));
    }
    const top = cup ? [pts[rings][0], y0 + H - r0 * 0.25, pts[rings][2]] : [pts[rings][0], y0 + H + r0 * 0.3, pts[rings][2]];
    const ab = amb(mid);
    tube(rb, pts, radii, segsFor(mid, r0 * 1.6), (u, p) => {
      const bands = 0.5 + 0.5 * Math.sin(u * H * 40 + ph);
      return { c: mix3(mix3(calc, cream, 0.5), mix3(flow, tan, 0.5), 0.35 * bands * (1 - u * 0.5)), a: [0.3 + 0.5 * u, 0.06, ab, 0.85], b: [0, 0] };
    }, { tipEnd: top, rough: (i, k, a) => 1 + 0.06 * Math.sin(a * 4 + i * 0.4 + ph) });
    placed.push([x, z, r0]);
    nMite++;
  };
  for (let tries = 0; nMite < 110 && tries < 5000; tries++) {
    const x = -4 + 8 * rnd(), z = -12 + 14.8 * rnd();
    const pd = shape.plan(x, z);
    if (pd > -0.15) continue;
    if (POOLS.some((p) => shape.poolDn(p, x, z) < 1.3)) continue;
    if (Math.hypot(x - A0[0], z - A0[2]) < 0.7 || Math.hypot(x - eye[0], z - eye[2]) < 1.2) continue;
    const big = rnd() < 0.3 + 0.3 * sm(-1.2, -0.3, pd);
    let H = big ? 0.25 + 0.6 * rnd() : 0.05 + 0.2 * rnd();
    const r = big ? 0.05 + 0.05 * rnd() : 0.02 + 0.025 * rnd();
    if (corridor(x, z) < 0.6) H = Math.min(H, 0.12);
    if (!placed.every(([px, pz, pr]) => Math.hypot(px - x, pz - z) > r + pr + 0.02)) continue;
    stalagmite(x, z, H, r);
  }
  // cave pearls in the shallow gour
  for (const pl of POOLS.filter((p) => p.pearls)) {
    for (let i = 0; i < 18; i++) {
      const a = rnd() * 6.28, d = Math.sqrt(rnd()) * 0.5;
      const x = pl.x + Math.cos(a) * d * pl.rx, z = pl.z + Math.sin(a) * d * pl.rz, r = 0.01 + 0.012 * rnd();
      const y = shape.floor(x, z) + r * 0.7;
      const m = E.icosphere({ radius: r, detail: 3 });
      appendMesh(rb, E.transformMesh(m, M4.trs([x, y, z], [0, 0, 0], [1, 0.92, 1])), () => ({ c: mix3(moon, cream, rnd() * 0.5), a: [1, 0, amb([x, y, z]), 1], b: [0.2, 0.45] }));
    }
  }
  return { drips: drips.slice(0, CS.MAX_DRIP), tips, count: { stalactites: nStal, stalagmites: nMite, curtains: nCur } };
}

// ───────────────────────────── crystals ─────────────────────────────
function buildWideCrystals(shape, cam, seed) {
  const rng = E.makeNoise(seed + 101), rnd = () => rng.rand();
  const sdf = shape.sdf;
  const mb = new MB();
  const tv = () => { const k = 0.88 + 0.22 * rnd(); return [k * (0.97 + 0.06 * rnd()), k, k * (0.97 + 0.06 * rnd())]; };
  const segs = [], picks = [], glows = [];
  BEAMS.forEach((bm, bi) => {
    const dir = V.norm(V.sub(bm.b, bm.a));
    const freeA = sdf(...bm.a) > -0.01, freeB = sdf(...bm.b) > -0.01;
    // buried ends go a little deeper into the rock
    const a = freeA ? bm.a : V.sub(bm.a, V.scale(dir, bm.r * 2)), b = freeB ? bm.b : V.add(bm.b, V.scale(dir, bm.r * 2));
    const NP = 12, pts = [];
    for (let i = 0; i <= NP; i++) pts.push(V.add(a, V.scale(V.sub(b, a), i / NP)));
    let P = pts;
    if (freeA && !freeB) P = pts.slice().reverse();
    const radii = P.map((_, i) => bm.r * (1.0 - 0.12 * (i / NP)));
    prism(mb, P, radii, { sides: 6, flat: 0.55, tint: tv(), cls: 0, tip: (freeA || freeB) ? bm.r * 1.2 : -1, chisel: freeA || freeB, rnd, a0: 0, a1: 1 });
    // broken offshoot blades along the beam
    const nOff = bm.r > 0.15 ? 0 : 1;
    for (let k = 0; k < nOff; k++) {
      const u = 0.2 + 0.6 * rnd(), p = V.add(bm.a, V.scale(V.sub(bm.b, bm.a), u));
      const ax = V.norm(V.add(dir, [(rnd() - 0.5) * 1.4, 0.5 + rnd() * 0.5, (rnd() - 0.5) * 1.4]));
      const L = bm.r * (1.8 + 2.5 * rnd()), r = bm.r * (0.22 + 0.15 * rnd());
      if (sdf(...V.add(p, V.scale(ax, L))) < 0.02) continue;
      prism(mb, [p, V.add(p, V.scale(ax, L * 0.6)), V.add(p, V.scale(ax, L))], [r, r * 0.95, r * 0.9], { sides: 6, flat: 0.5, tint: tv(), cls: 1, tip: r * 1.3, chisel: true, rnd, a0: 0.3, a1: 0.9 });
    }
    segs.push({ a: bm.a, b: bm.b, r: bm.r, key: 0 });
    picks.push({ type: 'seg', a: bm.a, b: bm.b, r: bm.r * 1.5, key: 0, i: bi });
    if (bm.li) {
      // glow below the middle of the free part of the beam
      glows.push({ p: V.add(V.add(bm.a, V.scale(V.sub(bm.b, bm.a), 0.5)), [0, -bm.r * 2.2, 0]), li: bm.li, key: 'crystal', radius: 2.0 });
    }
  });
  // clusters on the floor
  CLUSTERS.forEach((cfg) => {
    let rt = null;
    for (let y = shape.floor(cfg.x, cfg.z) + 0.5; y > shape.floor(cfg.x, cfg.z) - 0.4; y -= 0.005) if (sdf(cfg.x, y, cfg.z) < 0) {
      const e = 0.01, gq = [sdf(cfg.x + e, y, cfg.z) - sdf(cfg.x - e, y, cfg.z), sdf(cfg.x, y + e, cfg.z) - sdf(cfg.x, y - e, cfg.z), sdf(cfg.x, y, cfg.z + e) - sdf(cfg.x, y, cfg.z - e)];
      rt = { p: [cfg.x, y, cfg.z], n: V.norm(gq) }; break;
    }
    if (!rt) return;
    const up = V.norm(V.add(rt.n, [0, 0.6, 0]));
    const [t1, t2] = basis(up);
    const cls = cfg.key === 3 ? 3 : 1;
    for (let k = 0; k < cfg.count; k++) {
      const ang = rnd() * 6.283, off = k === 0 ? 0 : (0.3 + 0.7 * rnd()) * cfg.r * 3.2;
      const dd = V.add(V.scale(t1, Math.cos(ang)), V.scale(t2, Math.sin(ang)));
      const p = V.add(V.add(rt.p, V.scale(dd, off)), V.scale(up, -0.02));
      const axis = V.norm(V.add(V.add(up, V.scale(dd, cfg.spread * (0.3 + 0.8 * rnd()))), [(rnd() - 0.5) * 0.25, 0, (rnd() - 0.5) * 0.25]));
      const len = cfg.lmax + (cfg.lmin - cfg.lmax) * (cfg.count > 1 ? k / (cfg.count - 1) : 0) * (0.7 + 0.5 * rnd());
      const r = cfg.r * (0.6 + 0.5 * rnd()) * (0.6 + 0.5 * len / cfg.lmax);
      const tipP = V.add(p, V.scale(axis, len));
      prism(mb, [p, V.add(p, V.scale(axis, len * 0.5)), tipP], [r, r * 0.97, r * 0.93], { sides: 6, flat: cls === 1 ? 0.5 : 1, tint: tv(), cls, tip: cls === 1 ? r * 1.3 : r * 2.2, chisel: cls === 1, rnd, a0: 0.2, a1: 0.95 });
      if (k < 1 && len > 0.2) segs.push({ a: p, b: tipP, r, key: cls === 3 ? 2 : 0 });
    }
    const c = V.add(rt.p, V.scale(up, cfg.lmax * 0.45));
    picks.push({ type: 'sphere', c, r: cfg.lmax * 0.6, key: cfg.key === 3 ? 2 : 0 });
    if (cfg.li) glows.push({ p: V.add(c, [0, cfg.lmax * 0.25, 0]), li: cfg.li, key: 'crystal', radius: 1.4 });
  });
  // geode pockets: amethyst points lining the hollow, pointing at its centre
  const pocketInfo = [];
  shape.pockets.forEach((k, ki) => {
    if (!cam.visible(k.c, 1.2)) return;
    const N = k.count * 3;
    let placed = 0;
    for (let i = 0; i < N && placed < k.count; i++) {
      const y = 1 - (2 * (i + 0.5)) / N, rr = Math.sqrt(1 - y * y), a = i * 2.39996 + ki;
      const d = [Math.cos(a) * rr / 1.15, y, Math.sin(a) * rr];
      const dl = V.len(d), dn = V.scale(d, 1 / dl);
      const q = V.add(k.c, V.scale(dn, k.r * (dl > 0 ? 1 / Math.hypot(dn[0] * 1.15, dn[1], dn[2]) : 1)));
      if (sdf(...V.add(q, V.scale(dn, 0.03))) > -0.004) continue;   // the open mouth
      if (sdf(...V.sub(q, V.scale(dn, 0.03))) < 0) continue;
      placed++;
      const axis = V.norm(V.add(V.scale(dn, -1), [(rnd() - 0.5) * 0.7, (rnd() - 0.5) * 0.7, (rnd() - 0.5) * 0.7]));
      const len = k.r * (0.12 + 0.32 * rnd() * rnd()), r = len * (0.28 + 0.12 * rnd());
      const p = V.add(q, V.scale(dn, 0.012));
      prism(mb, [p, V.add(p, V.scale(axis, len * 0.55))], [r, r * 0.96], { sides: 6, tint: tv(), cls: 2, tip: r * 1.5, rnd, a0: 0, a1: 0.8 });
    }
    pocketInfo.push({ c: k.c, r: k.r, li: k.li, side: k.side });
    picks.push({ type: 'sphere', c: k.c, r: k.r * 1.1, key: 1 });
    if (k.li) glows.push({ p: V.add(k.c, [-k.side * k.r * 1.6, 0, 0]), li: k.li, key: 'accent', radius: 2.2 });
  });
  return { mesh: mb.mesh(), segs: segs.slice(0, MAX_SEG), picks, pockets: pocketInfo, glows };
}

// ───────────────────────────── shaders (the block's, adapted to the open hall) ─────────────────────────────
const patchStr = (src, from, to, all = false) => {
  if (typeof from === 'string' ? !src.includes(from) : !from.test(src)) throw new Error('crystal-cave-wide: shader patch target missing: ' + String(from).slice(0, 60));
  return all ? src.split(from).join(to) : src.replace(from, to);
};
// deep inside the hall everywhere (the block's "open sides" do not exist); no cut section
const W_COMMON = patchStr(patchStr(CS.COMMON_WGSL,
  /fn cvInside\(wp: vec3f\) -> f32 \{[\s\S]*?\n\}/, 'fn cvInside(wp: vec3f) -> f32 { return 1.0; }'),
  /fn cvBox\(wp: vec3f\) -> f32 \{[\s\S]*?\n\}/, 'fn cvBox(wp: vec3f) -> f32 { return -1.0; }');
const W_POOL = patchStr(patchStr(patchStr(patchStr(CS.POOL_WGSL, 'shadowAt(', 'cwSunVis(', true), 's += 0.012 + s * 0.1;', 's += 0.012 + s * 0.13;'), 'c.w - sd < 0.3', 'c.w - sd < 0.5'),
  // the crystals are not in the opaque colour (only in depth), so their mirror image is analytic: a milky, lit beam
  'refl = mix(refl, kc * 0.12 + refl * 0.6, cm * CV.wat2.z * 0.8);', 'refl = mix(refl, cwBeamMirror(kc, A, v.wp, R, hit), cm * CV.wat2.z * 0.8);');
const W_BEAM = patchStr(CS.BEAM_WGSL, 'let dust = 0.75 + 0.25 * sin(', 'let dust = 0.9 + 0.1 * sin(');
const W_LIFE = patchStr(CS.LIFE_WGSL, 'P = vec3f(-0.75 + 1.8 * h1.x, CV.sh2.x + 0.06 + cyc * 1.35, -0.75 + 1.8 * h1.y);', 'P = cwMote(h1, cyc);');
const W_EXTRA = /* wgsl */`
// the sun only reaches down the shaft: an analytic light column (misc.w = its radius) × the key-light shadow map
fn cwBeamMask(wp: vec3f) -> f32 {
  let A = CV.sh0.xyz;
  let Dd = normalize(CV.sh1.xyz);
  let r = CV.misc.w;
  let v = wp - A;
  let al = dot(v, Dd);
  let dp = length(v - Dd * al);
  return smoothstep(r * 1.3, r * 0.72, dp) * smoothstep(-0.12, 0.02, al);
}
fn cwSunVis(wp: vec3f, n: vec3f, fc: vec2f) -> f32 {
  let m = cwBeamMask(wp);
  if (m <= 0.0) { return 0.0; }
  return m * shadowAt(wp, n, fc);
}
// mirror image of a crystal beam in the pool: milky selenite lit by the cave, the light column and the glows
fn cwBeamMirror(kc: vec3f, A: vec4f, wp: vec3f, R: vec3f, hit: vec2f) -> vec3f {
  let r = max(A.w, 1e-3);
  if (hit.x > r * 1.1) { return vec3f(0.0); }
  let P = wp + R * hit.y;
  let x = hit.x / r;
  let body = mix(kc, vec3f(0.95), 0.6);
  var ls: Surf;
  ls.base = body; ls.rough = 0.6; ls.metal = 0.0; ls.cc = 0.0; ls.ccr = 0.0; ls.spec = 0.5;
  let nrm = normalize(-R + vec3f(0.0, 0.6, 0.0));
  var c = body * irradiance(nrm) * 0.16 + min(localLights(P, nrm, -R, ls), vec3f(1.5)) * 0.3;
  c += body * F.sunColor.rgb * cwBeamMask(P) * 0.3;
  c *= 0.6 + 0.6 * (1.0 - x * x);
  return (c + vec3f(0.9, 0.95, 1.0) * pow(1.0 - x, 6.0) * 0.03) * 1.8;
}
// vapour motes drift through the hall in front of the camera
fn cwMote(h1: vec2f, cyc: f32) -> vec3f { return vec3f(-2.6 + 5.2 * h1.x, 0.1 + cyc * 2.8, -6.5 + 8.5 * h1.y); }
`;

// rock for the open hall (the block's rock shader, re-tuned for close views): detail normals in three octaves plus
// dissolution scallops, per-pixel albedo (mottling, bedding tints, calcite veins, iron / manganese streaks, crevice
// darkening), wet film with sliding ripples, translucent thin calcite, druse sparkle; all fading out below a pixel
const CW_ROCK_WGSL = /* wgsl */`
struct RkOut {
  @builtin(position) pos: vec4f,
  @location(0) wp: vec3f,
  @location(1) n: vec3f,
  @location(2) c: vec3f,
  @location(3) a: vec4f,
  @location(4) b: vec2f,
};
@vertex fn vs_rk(@location(0) p: vec3f, @location(1) n: vec3f, @location(2) c: vec3f, @location(3) a: vec4f, @location(4) b: vec2f) -> RkOut {
  var o: RkOut;
  o.wp = p; o.n = n; o.c = c; o.a = a; o.b = b;
  o.pos = F.viewProj * vec4f(p, 1.0);
  return o;
}
fn cwScallop(p: vec3f) -> vec4f {
  // dissolution scallops: shallow dimples (inverted cell noise) with their gradient
  let i = floor(p); let f = fract(p);
  var best = 9.0; var bp = vec3f(0.0);
  for (var z = -1; z <= 1; z++) { for (var y = -1; y <= 1; y++) { for (var x = -1; x <= 1; x++) {
    let o = vec3f(f32(x), f32(y), f32(z));
    let c = o + cvH33(i + o) * 0.8 + vec3f(0.1);
    let d = c - f;
    let dd = dot(d, d);
    if (dd < best) { best = dd; bp = d; }
  } } }
  // height = -sqrt-ish bowl; gradient points away from the cell centre
  return vec4f(best, -2.0 * bp);
}
@fragment fn fs_rk(v: RkOut) -> @location(0) vec4f {
  let t = F.camPos.w;
  let Ns = normalize(v.n);
  let Vd = normalize(F.camPos.xyz - v.wp);
  let dist = length(F.camPos.xyz - v.wp);
  let flow = v.a.w; let trans = v.b.x; let glass = v.b.y; let amb = v.a.z;
  // pixel footprint in world units: detail finer than ~1.5 px fades out (no shimmer)
  let px = length(fwidth(v.wp)) + 1e-5;
  let RM = mat3x3f(vec3f(0.788, -0.348, 0.507), vec3f(0.462, 0.879, -0.117), vec3f(-0.405, 0.326, 0.854));
  let wr = RM * v.wp;
  let k2 = sat(1.6 - px * 17.0 * 2.0);
  let k3 = sat(1.6 - px * 46.0 * 2.0);
  let k4 = sat(1.6 - px * 120.0 * 2.0);
  let n1 = cvVnd(wr * 6.0);
  let n2 = cvVnd(wr * 17.0 + vec3f(3.1, 1.7, 5.3));
  let n3 = cvVnd(wr * 46.0 + vec3f(7.7, 2.2, 9.1));
  let n4 = cvVnd(wr * 120.0 + vec3f(1.3, 8.2, 4.4));
  let rough = 1.0 - flow;
  var g = transpose(RM) * (n1.yzw * 6.0 * 0.02 + n2.yzw * 17.0 * (0.004 + 0.006 * rough) * k2 + n3.yzw * 46.0 * 0.0024 * rough * k3 + n4.yzw * 120.0 * 0.0007 * rough * k4);
  // scallops on dry walls (not on the floor, not on calcite)
  let wallK = (1.0 - abs(Ns.y)) * rough;
  let scl = cwScallop(wr * 7.0 + vec3f(0.0, v.wp.y * 2.0, 0.0));
  g += transpose(RM) * scl.yzw * 7.0 * 0.006 * wallK * k2;
  // bedding grooves
  let sy = v.wp.y * 15.0 + n1.x * 1.3;
  g.y += cos(sy * 6.2831853) * 6.2831853 * 15.0 * 0.0032 * rough * k2;
  // calcite: tiny rimstone ripples (micro-gours)
  let mg = cvVnd(vec3f(wr.x * 60.0, v.wp.y * 22.0, wr.z * 60.0));
  g += mg.yzw * vec3f(60.0, 22.0, 60.0) * 0.0009 * flow * k3;
  g *= (1.0 - glass);
  let N = normalize(Ns - (g - Ns * dot(g, Ns)));
  // wetness: vertex wetness, patchy, seep streaks running down the walls
  let streak = cvVnd(vec3f(wr.x * 13.0, v.wp.y * 2.2, wr.z * 13.0)).x;
  var wet = clamp(v.a.x + 0.3 * (n1.x - 0.5) + 0.35 * (1.0 - abs(Ns.y)) * smoothstep(0.55, 0.8, streak), 0.0, 1.0);
  wet = max(wet, glass);
  // albedo: multi-octave mottling, bedding tints, calcite veins, dark streaks, crevices
  var alb = v.c * (0.8 + 0.3 * n2.x * k2 + 0.14 * (n3.x - 0.5) * k3) * (1.0 + 0.12 * sin(sy * 3.14159) * rough);
  let vein = 1.0 - smoothstep(0.0, 0.025 + px * 4.0, abs(cvVnd(wr * 3.0 + vec3f(5.0)).x - 0.5));
  alb = mix(alb, vec3f(0.78, 0.76, 0.72), vein * 0.3 * rough * k2 * (1.0 - abs(Ns.y)));
  let mn = smoothstep(0.62, 0.85, cvVnd(vec3f(wr.x * 9.0, v.wp.y * 1.1, wr.z * 9.0)).x) * (1.0 - abs(Ns.y));
  alb = mix(alb, alb * vec3f(0.42, 0.36, 0.32), mn * 0.6 * rough);
  alb *= mix(0.55, 1.0, smoothstep(0.08, 0.55, amb));   // crevices and hollows hold dark sediment
  alb *= mix(1.0, 0.62, wet * (1.0 - glass));
  let sh = cwSunVis(v.wp, Ns, v.pos.xy);
  let L = normalize(F.sunDir.xyz);
  let nl = sat(dot(N, L));
  var col = alb / PI * nl * F.sunColor.rgb * sh;
  var s: Surf;
  s.base = alb; s.rough = mix(0.85, 0.45, wet); s.metal = 0.0; s.cc = 0.0; s.ccr = 0.0; s.spec = 0.5;
  col += localLights(v.wp, N, Vd, s);
  col += alb * irradiance(N) * amb * 1.1;
  // wet glaze: a thin water film over the lumps with fine ripples sliding down (glistening)
  if (wet > 0.03) {
    let film = cvVnd(vec3f(wr.x * 70.0, v.wp.y * 26.0 + t * 0.35, wr.z * 70.0));
    let gw = transpose(RM) * (n1.yzw * 6.0 * 0.02 + n2.yzw * 17.0 * 0.004 * k2) + film.yzw * vec3f(70.0, 26.0, 70.0) * 0.0007 * k3;
    let Nw = normalize(Ns - (gw - Ns * dot(gw, Ns)));
    var gz: Surf;
    gz.base = vec3f(0.0); gz.rough = mix(0.14, 0.06, glass); gz.metal = 0.0; gz.cc = 0.0; gz.ccr = 0.0; gz.spec = 1.0 + glass;
    let nvw = max(dot(Nw, Vd), 1e-3);
    let Rw = reflect(-Vd, Nw);
    let Hs = normalize(L + Vd);
    let aw = gz.rough * gz.rough;
    let sunSpec = D_GGX(sat(dot(Nw, Hs)), aw) * V_Smith(nvw, sat(dot(Nw, L)), aw) * (0.04 + 0.96 * pow(1.0 - sat(dot(Vd, Hs)), 5.0)) * F.sunColor.rgb * sat(dot(Nw, L)) * sh;
    let fres = 0.03 + 0.97 * pow(1.0 - nvw, 5.0);
    col += wet * (localLights(v.wp, Nw, Vd, gz) * (1.2 + 2.0 * glass) + min(sunSpec, vec3f(30.0)) + envColor(Rw, 0.1, 0.0) * F.ambient.w * amb * fres * 0.35);
  }
  // light through thin calcite (curtains, straws, stalactite tips): back-lit glow in the body colour
  if (trans > 0.01) {
    var tb: Surf;
    tb.base = v.c * 1.4; tb.rough = 1.0; tb.metal = 0.0; tb.cc = 0.0; tb.ccr = 0.0; tb.spec = 0.0;
    col += trans * (localLights(v.wp, -Ns, Vd, tb) * 0.8 + v.c * F.sunColor.rgb * sat(dot(-Ns, L)) * cwBeamMask(v.wp) * 0.3);
  }
  // druse: tiny crystal facets in the crust twinkle at the lights and the sun (cells never smaller than ~2 px)
  let druse = v.a.y;
  let dsc = select(90.0, 45.0, px * 90.0 > 0.5);
  let q = v.wp * dsc;
  let cell = floor(q);
  let hh = cvH33(cell);
  let fp = cell + vec3f(0.5) + (hh - vec3f(0.5)) * 0.6;
  let dotm = (1.0 - smoothstep(0.12, 0.34, length(q - fp))) * step(0.42, hh.x);
  if (druse > 0.02 && dotm > 0.0) {
    let nf = normalize(Ns + (cvH33(cell + vec3f(7.1, 3.3, 1.9)) - vec3f(0.5)) * 1.5);
    let R = reflect(-Vd, nf);
    var gl = F.sunColor.rgb * pow(sat(dot(R, L)), 80.0) * sh;
    let nlit = i32(F.lightInfo.x);
    for (var i = 0; i < 8; i++) {
      if (i >= nlit) { break; }
      let Lt = F.lights[i];
      let Lv = Lt.pr.xyz - v.wp;
      let dl = length(Lv);
      gl += Lt.col.rgb * pow(sat(dot(R, Lv / dl)), 60.0) * llWindow(dl, Lt.pr.w) / (0.05 + dl * dl);
    }
    gl += irradiance(nf) * amb * 0.3 * pow(sat(dot(R, vec3f(0.0, 1.0, 0.0))), 8.0);
    col += gl * dotm * druse * (cvRainbow(hh.y * 3.0 + hh.z) * 0.35 + vec3f(0.65)) * 1.6 * CV.prm.w;
  }
  col += cvChime(v.wp) * (0.12 + 0.5 * druse + 0.2 * wet) * (alb * 2.0 + vec3f(0.15));
  return vec4f(fogMix(col, v.wp), 1.0);
}
`;

// giant selenite beams seen close: clear faceted mineral with milky fibres along the axis, cleavage planes across it,
// screen-space refraction with dispersion, Beer-Lambert absorption, crisp facet edges and glints (all anti-aliased)
const CW_CRYSTAL_FS = /* wgsl */`
fn cwFib(x: f32, salt: f32) -> f32 {
  let i = floor(x); let f = fract(x);
  let a = cvH3(vec3f(i, salt, 3.0)); let b = cvH3(vec3f(i + 1.0, salt, 3.0));
  return mix(a, b, f * f * (3.0 - 2.0 * f));
}
@fragment fn fs_cw_cr(v: CrOut) -> @location(0) vec4f {
  var N = normalize(cross(dpdx(v.wp), dpdy(v.wp)));
  let Vd = normalize(F.camPos.xyz - v.wp);
  if (dot(N, Vd) < 0.0) { N = -N; }
  let Ns = normalize(v.ns);
  let nv = max(dot(N, Vd), 1e-3);
  let cls = floor(v.uv.x);
  let rad = fract(v.uv.x);
  let along = v.uv.y;
  var key = CV.cols[0].rgb;
  if (cls > 1.5 && cls < 2.5) { key = CV.cols[1].rgb; } else if (cls > 2.5) { key = CV.cols[2].rgb; }
  let sel = select(0.0, 1.0, cls < 1.5);
  let ame = select(0.0, 1.0, cls > 1.5 && cls < 2.5);
  var tint = key * v.col;
  tint = mix(tint, vec3f(0.92, 0.95, 0.97), 0.5 * sel);
  let fc = v.pos.xy;
  let uv = fc * F.viewport.zw;
  let aspect = F.viewport.x * F.viewport.w;
  let fh = fract(dot(N, vec3f(3.1, 5.7, 2.3)) * 1.7);
  let wid = rad * 40.0 + 0.6;

  // fibres: lines parallel to the axis (the smooth radial normal is constant along it), faded below ~2 px
  let sc = (dot(Ns, vec3f(0.57, 0.62, 0.53)) + 0.41 * dot(Ns, vec3f(-0.61, 0.33, 0.72))) * (6.0 + wid * 4.0);
  let fw = fwidth(sc);
  let aa1 = sat(1.4 - fw * 2.2);
  let aa2 = sat(1.4 - fw * 7.0);
  let fib = ((cwFib(sc, cls + rad * 7.0) - 0.5) * aa1 + (cwFib(sc * 3.7, 11.0 + rad * 5.0) - 0.5) * 0.6 * aa2) * 0.6;
  // cleavage planes across the beam (bright when they catch light), sparse
  let cx = along * (8.0 + wid * 3.0) + cvH3(vec3f(floor(sc), 5.0, cls)) * 0.15;
  let cw = fwidth(cx);
  let ci = floor(cx);
  let cuts = select(0.0, 1.0, cvH3(vec3f(ci, cls, rad * 31.0)) > 0.8) * (1.0 - smoothstep(0.0, 0.03 + cw * 1.5, abs(fract(cx) - 0.5) - 0.47)) * sat(1.5 - cw * 4.0) * 0.5;
  // milky clouds inside the fibres
  let cloud = cvVnd(v.wp * 1.7 + vec3f(rad * 40.0, cls * 3.1, 0.0)).x * 0.7 + cvVnd(v.wp * 4.3).x * 0.3;
  let milky = sel * clamp(0.14 + 0.12 * fib + 0.3 * smoothstep(0.45, 0.9, cloud), 0.0, 0.7) + (1.0 - sel) * 0.05;

  // refraction of what is behind, per facet, with RGB dispersion; fibres smear it a little
  let Nv = (F.view * vec4f(N, 0.0)).xyz;
  let k = (0.025 + 0.25 * min(rad, 0.16)) * (0.8 + 0.5 * fh) * CV.wat2.w;
  var off = vec2f(-Nv.x / aspect, Nv.y) * k + vec2f(fib, 0.0) * 0.004 * sel;
  let disp = 0.18;
  let tr = vec3f(sampleOpaque(uv + off * (1.0 + disp)).r, sampleOpaque(uv + off).g, sampleOpaque(uv + off * (1.0 - disp)).b);
  let thick = (rad * 1.4 + 0.004) / max(nv, 0.3);
  let T = pow(max(tint, vec3f(0.02)), vec3f(thick / 0.2));

  let L = normalize(F.sunDir.xyz);
  let sh = cwSunVis(v.wp, N, fc);
  let shs = cwBeamMask(v.wp);
  // light scattered in the body: cave bounce (ambient), lights from both sides, the sun column (forward scattering)
  var lsc: Surf;
  lsc.base = tint; lsc.rough = 1.0; lsc.metal = 0.0; lsc.cc = 0.0; lsc.ccr = 0.0; lsc.spec = 0.0;
  let scatL = min(localLights(v.wp, Ns, Vd, lsc) * 0.5 + localLights(v.wp, -Ns, Vd, lsc) * 0.35, vec3f(2.5));
  let scatSun = tint * F.sunColor.rgb * shs * (0.25 + 0.6 * pow(sat(dot(-Vd, L)), 3.0) + 0.3 * sat(dot(Ns, L)));
  let ambC = tint * irradiance(Ns) * 0.2;
  let body = (ambC + scatL + scatSun) * (0.55 + 0.9 * milky) * (1.0 + 0.25 * fib * sel);
  // a second, fainter image bounced inside the prism (makes the body read as a thick clear volume)
  let tr2 = sampleOpaque(uv - off * 2.6) * 0.22 * sel * (0.5 + fh);
  let through = (tr + tr2) * T * (1.0 - milky);

  // surface: fresnel reflection of the pale cave, tight highlights of the lights and the sun, facet glints
  let f0 = 0.045;
  let Fr = f0 + (1.0 - f0) * pow(1.0 - nv, 5.0);
  let R = reflect(-Vd, N);
  let refl = envColor(R, 0.04, 0.0) * F.ambient.w * 0.32;
  var ls: Surf;
  ls.base = vec3f(0.0); ls.rough = 0.07; ls.metal = 0.0; ls.cc = 0.0; ls.ccr = 0.0; ls.spec = 1.2;
  let spec = min(localLights(v.wp, N, Vd, ls), vec3f(8.0));
  let H = normalize(L + Vd);
  let a = 0.004;
  let specSun = min(D_GGX(sat(dot(N, H)), a) * V_Smith(nv, sat(dot(N, L)), a) * (f0 + (1.0 - f0) * pow(1.0 - sat(dot(Vd, H)), 5.0)) * F.sunColor.rgb * sat(dot(N, L)) * sh, vec3f(40.0));
  let g1 = pow(sat(dot(R, L)), 600.0) * sh;
  let spark = cvRainbow(fh + dot(R, vec3f(1.7, 2.3, 1.1))) * g1 * F.sunColor.rgb * 9.0 * CV.prm.w;
  // facet edges: where the facet normal departs from the smooth radial normal
  let edge = pow(sat((1.0 - dot(N, Ns)) * 6.0), 3.0);
  let litK = irradiance(N) * 0.35 + scatL * 1.5 + F.sunColor.rgb * shs * 0.4 + vec3f(0.02);
  let edgeC = mix(tint, vec3f(1.0), 0.6) * edge * litK * 0.7;
  let cutC = mix(tint, vec3f(1.0), 0.7) * cuts * sel * (litK * 0.8 + vec3f(0.01)) * CV.misc.z;
  let rim = pow(1.0 - nv, 3.0) * 0.3 * (irradiance(N) * 0.4 + scatL) * mix(vec3f(1.0), tint, 0.5);
  // restrained inner glow along the core (amethyst a little more), breathing
  let core = pow(sat(dot(Ns, Vd)), 3.0);
  let gk = 0.45 + 0.5 * ame;
  let pulse = 1.0 + CV.prm.y * sin(F.camPos.w * 0.6 + v.wp.x * 1.1 + v.wp.z * 0.7 + v.wp.y * 0.9);
  let emis = tint * CV.prm.x * gk * (0.015 + core * 0.1) * pulse;
  let ring = (tint * 2.4 + vec3f(0.5)) * cvChime(v.wp);
  let c = (through + body) * (1.0 - Fr) + refl * Fr + spec + specSun + spark + edgeC + cutC + rim + emis + ring;
  return vec4f(fogMix(c, v.wp), 1.0);
}
`;

// ───────────────────────────── createCrystalCaveWide ─────────────────────────────
/**
 * Build the wide crystal cavern into `scene`.
 * opts: palette (partial CRYSTAL_WIDE_PALETTE; crystal / accent recolour the crystals and their glows), seed (7),
 *       env (partial env overrides), environment (true), autoUpdate (true), detail (rock grid density, 1 → 256 cells
 *       across), glow (1), light (crystal light multiplier, 1), fill (bounce / fill light, 1), haze (0.35), pulse (0.06),
 *       caustics (1), ripple (1), mirror (1), absorption (1.6), refraction (1), beam (1), sparkle (1), chime (1), motes (1)
 * Returns { update(t, dt), onPointer(event, viewport) -> bool, onTap(event, viewport), chime(point, tint?), setCrystalColor(main, accent?),
 *           dispose(), items, lights, ready: Promise<boolean>, stats, camera (OrbitCamera options), viewport (addViewport extras), dims, shape }.
 */
export function createCrystalCaveWide(engine, scene, opts = {}) {
  const T0 = performance.now();
  const pal = { ...CRYSTAL_WIDE_PALETTE, ...(opts.palette || {}) };
  const seed = opts.seed ?? 7;
  const camera = { ...CRYSTAL_WIDE_CAMERA };
  const cam = camBasis(camera);
  const shape = makeWideShape(seed);
  const T1 = performance.now();
  const nu = Math.round(256 * Math.max(0.5, Math.min(1.6, opts.detail ?? 1)) / 4) * 4;
  const grid = buildFrustumSurface(shape.sdf, cam, { nu, umax: 1.12, near: 0.18, far: 24, aniso: 1.4, lipschitz: 1.3 });
  const T2 = performance.now();
  const rock = finishRock(shape, grid, pal);
  const T3 = performance.now();
  const rb = new RB();
  const sp = buildWideSpeleothems(rb, shape, pal, cam, rock.reach, seed);
  rb.orient();
  const T4 = performance.now();
  const cr = buildWideCrystals(shape, cam, seed);
  const T5 = performance.now();

  const env = { ...CRYSTAL_WIDE_ENV, ...(opts.env || {}) };
  if (opts.environment !== false) scene.setEnvironment(env);
  const items = [], lights = [];
  const add = (m, mat, tr) => { const it = scene.add(m, mat, tr); items.push(it); return it; };
  const addLight = (o) => {
    if (scene.lights.length >= 8) { console.warn('[crystal-cave-wide] light limit reached'); return null; }
    const l = scene.addLight(o); lights.push(l); return l;
  };
  const sun = shape.sun, patch = shape.patch0;
  const opening = V.add(patch, V.scale(sun, (shape.roofAtShaft - patch[1]) / sun[1]));
  // daylight at the top of the shaft (seen up the opening)
  const skyY = SHAFT.top, skyC = V.add(patch, V.scale(sun, (skyY - patch[1]) / sun[1]));
  add(E.plane({ width: 1.6, depth: 1.6 }), { color: '#000000', emissive: '#FFF1DC', emissiveStrength: 7, castShadow: false, receiveShadow: false, doubleSided: true }, { position: skyC });

  // the key-light shadow map only has to cover the light column
  const prevFit = scene.shadow.fit;
  const colMid = V.scale(V.add(patch, opening), 0.5);
  scene.shadow.fit = { center: colMid, radius: V.len(V.sub(opening, patch)) * 0.5 + 0.9 };

  const colors = { crystal: pal.crystal, accent: pal.accent };
  const glow = opts.glow ?? 1, lightK = opts.light ?? 1, hazeK = opts.haze ?? 0.35, FL = opts.fill ?? 1;
  const beamR = 0.24;
  // ── lights (≤ 8, shadow-less): chime flash, light scattered along the beam, warm bounce from the sunlit patch,
  //    a soft fill off the pale rock around the pool, crystal and geode glows ──
  const flash = addLight({ type: 'point', position: [0, 1, 0], color: '#E8F4FF', intensity: 0, radius: 2.2, size: 0.08 });
  addLight({ type: 'line', position: V.add(patch, V.scale(sun, 0.3)), end: V.sub(opening, V.scale(sun, 0.2)), color: pal.sun, intensity: 0.75 * FL, radius: 2.2, size: 0.12, haze: 0 });
  addLight({ type: 'point', position: [patch[0], patch[1] + 0.4, patch[2] + 0.2], color: '#FFD6A8', intensity: 2.8 * FL, radius: 5.5, size: 0.6 });
  addLight({ type: 'point', position: [-0.5, 1.6, -1.1], color: '#BCC8D6', intensity: 1.6 * FL, radius: 4.6, size: 0.8 });
  const glowLights = [];
  const glowSorted = cr.glows.slice().sort((a, b) => b.li - a.li);
  for (const gw of glowSorted) {
    if (scene.lights.length >= 8) break;
    const colr = gw.key === 'accent' ? mixHex(colors.accent, '#FFFFFF', 0.4) : colors.crystal;
    const l = addLight({ type: 'point', position: gw.p, color: colr, intensity: gw.li * lightK, radius: gw.radius, size: 0.15, haze: hazeK, hazeRadius: 0.22 });
    if (l) glowLights.push({ l, base: gw.li * lightK, key: gw.key, p: gw.p });
  }

  // ── GPU resources ──
  const dev = engine.device;
  const buffers = [];
  const gpuBuf = (data, usage) => {
    const b = dev.createBuffer({ size: Math.ceil(data.byteLength / 4) * 4, usage: usage | GPUBufferUsage.COPY_DST });
    dev.queue.writeBuffer(b, 0, data);
    buffers.push(b);
    return b;
  };
  const meshBufs = (vdata, idx) => ({ vb: gpuBuf(vdata, GPUBufferUsage.VERTEX), ib: gpuBuf(idx instanceof Uint32Array ? idx : new Uint32Array(idx), GPUBufferUsage.INDEX), count: idx.length });
  // rock: the field mesh + the speleothems in one interleaved buffer (stride 15 floats)
  const nR = rock.n, nS = rb.count, rockData = new Float32Array((nR + nS) * 15);
  for (let i = 0; i < nR; i++) {
    const o = i * 15;
    rockData[o] = rock.P[i * 3]; rockData[o + 1] = rock.P[i * 3 + 1]; rockData[o + 2] = rock.P[i * 3 + 2];
    rockData[o + 3] = rock.N[i * 3]; rockData[o + 4] = rock.N[i * 3 + 1]; rockData[o + 5] = rock.N[i * 3 + 2];
    rockData[o + 6] = rock.C[i * 3]; rockData[o + 7] = rock.C[i * 3 + 1]; rockData[o + 8] = rock.C[i * 3 + 2];
    rockData[o + 9] = rock.A[i * 4]; rockData[o + 10] = rock.A[i * 4 + 1]; rockData[o + 11] = rock.A[i * 4 + 2]; rockData[o + 12] = rock.A[i * 4 + 3];
  }
  rockData.set(rb.pack(0), nR * 15);
  const rockIdx = new Uint32Array(rock.I.length + rb.I.length);
  rockIdx.set(rock.I, 0);
  for (let i = 0; i < rb.I.length; i++) rockIdx[rock.I.length + i] = rb.I[i] + nR;
  const engVerts = (m) => {
    const n = m.positions.length / 3, d = new Float32Array(n * 11);
    for (let i = 0; i < n; i++) {
      const o = i * 11;
      d[o] = m.positions[i * 3]; d[o + 1] = m.positions[i * 3 + 1]; d[o + 2] = m.positions[i * 3 + 2];
      d[o + 3] = m.normals[i * 3]; d[o + 4] = m.normals[i * 3 + 1]; d[o + 5] = m.normals[i * 3 + 2];
      d[o + 6] = m.uvs[i * 2]; d[o + 7] = m.uvs[i * 2 + 1];
      d[o + 8] = m.colors[i * 3]; d[o + 9] = m.colors[i * 3 + 1]; d[o + 10] = m.colors[i * 3 + 2];
    }
    return d;
  };
  const GB = { rock: meshBufs(rockData, rockIdx), crystal: meshBufs(engVerts(cr.mesh), cr.mesh.indices) };
  // water: a lobed disc per pool just inside the rim crest
  let poolVerts = 0;
  {
    const P = [], I = [];
    for (const pl of POOLS) {
      const RN = pl.main ? 28 : 14, AN = pl.main ? 220 : 120, b0 = P.length / 3, y = pl.level;
      P.push(pl.x, y, pl.z);
      for (let j = 1; j <= RN; j++) for (let i = 0; i < AN; i++) {
        const a = (i / AN) * 6.2831853, lb = shape.lobe(pl, a), u = Math.pow(j / RN, 0.7) - (j === RN ? 0.004 : 0);
        P.push(pl.x + Math.cos(a) * pl.rx * lb * u, y, pl.z + Math.sin(a) * pl.rz * lb * u);
      }
      const at = (j, i) => (j === 0 ? b0 : b0 + 1 + (j - 1) * AN + (i % AN));
      for (let i = 0; i < AN; i++) I.push(b0, at(1, i + 1), at(1, i));
      for (let j = 1; j < RN; j++) for (let i = 0; i < AN; i++) I.push(at(j, i), at(j, i + 1), at(j + 1, i + 1), at(j, i), at(j + 1, i + 1), at(j + 1, i));
    }
    // face up: flip triangles whose normal points down
    for (let t = 0; t < I.length; t += 3) {
      const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
      const ny = (P[c] - P[a]) * (P[b + 2] - P[a + 2]) - (P[c + 2] - P[a + 2]) * (P[b] - P[a]);
      if (ny < 0) { const tmp = I[t + 1]; I[t + 1] = I[t + 2]; I[t + 2] = tmp; }
    }
    poolVerts = P.length / 3;
    GB.pool = meshBufs(new Float32Array(P), I);
  }
  // beam: an open cylinder around the light column from the floor patch up to the daylight
  {
    const P = [], I = [], SEG = 40, Hn = (skyY - patch[1]) / sun[1], [e1, e2] = basis(sun);
    for (let j = 0; j <= 1; j++) for (let k = 0; k < SEG; k++) {
      const a = (k / SEG) * 6.2831853;
      P.push(...V.add(V.add(patch, V.scale(sun, j * Hn - 0.08 * (1 - j))), V.add(V.scale(e1, Math.cos(a) * beamR * 2.4), V.scale(e2, Math.sin(a) * beamR * 2.4))));
    }
    for (let k = 0; k < SEG; k++) { const k1 = (k + 1) % SEG; I.push(k, k1, SEG + k1, k, SEG + k1, SEG + k); }
    for (let t = 0; t < I.length; t += 3) {
      const pa = P.slice(I[t] * 3, I[t] * 3 + 3), pb = P.slice(I[t + 1] * 3, I[t + 1] * 3 + 3), pc = P.slice(I[t + 2] * 3, I[t + 2] * 3 + 3);
      const gq = V.cross(V.sub(pb, pa), V.sub(pc, pa)), cen = V.scale(V.add(V.add(pa, pb), pc), 1 / 3);
      const ax = V.add(patch, V.scale(sun, V.dot(V.sub(cen, patch), sun)));
      if (V.dot(gq, V.sub(cen, ax)) < 0) { const tmp = I[t + 1]; I[t + 1] = I[t + 2]; I[t + 2] = tmp; }
    }
    GB.beam = meshBufs(new Float32Array(P), I);
  }

  // ── uniform (the block's layout) ──
  const UF = 28 + 16 * 3 + 8 * 2 * 4 + MAX_SEG * 8;
  const U = new Float32Array(UF);
  const OFF = { cols: 28, rip: 44, ripC: 60, drip: 76, dripT: 108, segA: 140, segB: 140 + MAX_SEG * 4 };
  const ubuf = dev.createBuffer({ label: 'crystal-cave-wide', size: U.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  buffers.push(ubuf);
  const deep = E.color(pal.water);
  const drips = sp.drips;
  const chimes = [[0, -10, 0, -100], [0, -10, 0, -100], [0, -10, 0, -100], [0, -10, 0, -100]];
  const chimeTint = [[1, 1, 1], [1, 1, 1], [1, 1, 1], [1, 1, 1]];
  let chimeSlot = 0;
  const keyCols = () => [E.color(colors.crystal), E.color(colors.accent), mix3(E.color(colors.crystal), [1, 1, 1], 0.55), [1, 1, 1]];
  const fillStatic = () => {
    U.set([glow, opts.pulse ?? 0.06, opts.chime ?? 1, opts.sparkle ?? 1], 0);
    U.set([patch[0], patch[1], patch[2], beamR], 4);
    U.set([sun[0], sun[1], sun[2], 0.8 * (opts.beam ?? 1)], 8);
    U.set([patch[1], skyY, opts.motes ?? 1, drips.length], 12);
    U.set([deep[0], deep[1], deep[2], opts.absorption ?? 1.6], 16);
    U.set([opts.caustics ?? 1, opts.ripple ?? 0.15, opts.mirror ?? 1, opts.refraction ?? 1], 20);
    U.set([cr.segs.length, 0, 0, beamR * 1.15], 24);
    keyCols().forEach((c, i) => U.set([c[0], c[1], c[2], 0], OFF.cols + i * 4));
    drips.forEach((d, i) => { U.set([d.x, d.tip, d.z, d.level], OFF.drip + i * 4); U.set([d.period, d.phase, d.fall, 0], OFF.dripT + i * 4); });
    cr.segs.forEach((s, i) => { U.set([s.a[0], s.a[1], s.a[2], s.r * 1.1], OFF.segA + i * 4); U.set([s.b[0], s.b[1], s.b[2], s.key], OFF.segB + i * 4); });
  };
  const fillDynamic = () => { chimes.forEach((c, i) => { U.set(c, OFF.rip + i * 4); U.set([...chimeTint[i], 0], OFF.ripC + i * 4); }); };
  fillStatic(); fillDynamic();
  dev.queue.writeBuffer(ubuf, 0, U);

  const S = GPUShaderStage;
  const layout1 = dev.createBindGroupLayout({ label: 'crystal-cave-wide', entries: [{ binding: 0, visibility: S.VERTEX | S.FRAGMENT, buffer: { type: 'uniform' } }] });
  const bg1 = dev.createBindGroup({ layout: layout1, entries: [{ binding: 0, resource: { buffer: ubuf } }] });

  let pipes = null, disposed = false;
  const report = (m) => { E.gpuErrors.push('crystal-cave-wide: ' + m); console.error('[crystal-cave-wide] ' + m); };
  const compile = async (label, code) => {
    const mod = dev.createShaderModule({ label, code });
    const info = await mod.getCompilationInfo();
    let bad = false;
    for (const m of info.messages) { const s = `${label} wgsl ${m.type} L${m.lineNum}:${m.linePos} ${m.message}`; if (m.type === 'error') { bad = true; report(s); } else console.warn('[crystal-cave-wide] ' + s); }
    return bad ? null : mod;
  };
  const ROCK_LAYOUT = [{ arrayStride: 60, attributes: [
    { shaderLocation: 0, offset: 0, format: 'float32x3' }, { shaderLocation: 1, offset: 12, format: 'float32x3' },
    { shaderLocation: 2, offset: 24, format: 'float32x3' }, { shaderLocation: 3, offset: 36, format: 'float32x4' },
    { shaderLocation: 4, offset: 52, format: 'float32x2' }] }];
  const ROCK_POS = [{ arrayStride: 60, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }] }];
  const CR_POS = [{ arrayStride: 44, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }] }];
  const POS = [{ arrayStride: 12, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }] }];
  const ready = (async () => {
    const [mOp, mTr, mSh] = await Promise.all([
      compile('crystal-cave-wide-opaque', E.WGSL.frame + W_COMMON + W_EXTRA + CW_ROCK_WGSL + CS.CRYSTAL_VS_WGSL),
      compile('crystal-cave-wide-trans', E.WGSL.frame + E.WGSL.trans + W_COMMON + W_EXTRA + CS.CRYSTAL_VS_WGSL + CW_CRYSTAL_FS + W_POOL + W_BEAM + W_LIFE),
      compile('crystal-cave-wide-shadow', E.WGSL.frameStruct + /* wgsl */`
@vertex fn vs_sh(@location(0) p: vec3f) -> @builtin(position) vec4f { return F.lightViewProj * vec4f(p, 1.0); }`),
    ]);
    if (!mOp || !mTr || !mSh) return false;
    const color = engine.formats.color, ms = { count: engine.formats.sampleCount }, depth = engine.formats.depth;
    const oL = dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.frame, layout1] });
    const tL = dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.frame, layout1, engine.layouts.trans] });
    const shL = dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.shadowFrame] });
    const add1 = { color: { srcFactor: 'one', dstFactor: 'one', operation: 'add' }, alpha: { srcFactor: 'zero', dstFactor: 'one', operation: 'add' } };
    const premul = { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' }, alpha: { srcFactor: 'zero', dstFactor: 'one', operation: 'add' } };
    const waterB = { color: { srcFactor: 'one', dstFactor: 'src-alpha', operation: 'add' }, alpha: { srcFactor: 'zero', dstFactor: 'one', operation: 'add' } };
    const tDepth = { format: depth, depthWriteEnabled: false, depthCompare: 'less' };
    const shDepth = { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'less', depthBias: 2, depthBiasSlopeScale: 2.0 };
    dev.pushErrorScope('validation');
    let out = null;
    try {
      const mk = (label, d) => dev.createRenderPipelineAsync({ label, ...d });
      const [rockP, rockSh, crSh, crDepth, crystal, pool, beam, drop, mote] = await Promise.all([
        mk('cw-rock', { layout: oL, vertex: { module: mOp, entryPoint: 'vs_rk', buffers: ROCK_LAYOUT }, multisample: ms,
          fragment: { module: mOp, entryPoint: 'fs_rk', targets: [{ format: color }] },
          primitive: { cullMode: 'back' }, depthStencil: { format: depth, depthWriteEnabled: true, depthCompare: 'less' } }),
        mk('cw-rock-shadow', { layout: shL, vertex: { module: mSh, entryPoint: 'vs_sh', buffers: ROCK_POS }, primitive: { cullMode: 'none' }, depthStencil: shDepth }),
        mk('cw-crystal-shadow', { layout: shL, vertex: { module: mSh, entryPoint: 'vs_sh', buffers: CR_POS }, primitive: { cullMode: 'none' }, depthStencil: shDepth }),
        mk('cw-crystal-depth', { layout: oL, vertex: { module: mOp, entryPoint: 'vs_cr', buffers: [E.VERTEX_LAYOUT] }, multisample: ms,
          fragment: { module: mOp, entryPoint: 'fs_cr_depth', targets: [{ format: color, writeMask: 0 }] },
          primitive: { cullMode: 'back' }, depthStencil: { format: depth, depthWriteEnabled: true, depthCompare: 'less' } }),
        mk('cw-crystal', { layout: tL, vertex: { module: mTr, entryPoint: 'vs_cr', buffers: [E.VERTEX_LAYOUT] }, multisample: ms,
          fragment: { module: mTr, entryPoint: 'fs_cw_cr', targets: [{ format: color }] },
          primitive: { cullMode: 'back' }, depthStencil: { format: depth, depthWriteEnabled: false, depthCompare: 'less-equal' } }),
        mk('cw-pool', { layout: tL, vertex: { module: mTr, entryPoint: 'vs_pl', buffers: POS }, multisample: ms,
          fragment: { module: mTr, entryPoint: 'fs_pl', targets: [{ format: color, blend: waterB }] },
          primitive: { cullMode: 'back' }, depthStencil: tDepth }),
        mk('cw-beam', { layout: tL, vertex: { module: mTr, entryPoint: 'vs_bm', buffers: POS }, multisample: ms,
          fragment: { module: mTr, entryPoint: 'fs_bm', targets: [{ format: color, blend: add1 }] },
          primitive: { cullMode: 'back' }, depthStencil: tDepth }),
        mk('cw-drop', { layout: tL, vertex: { module: mTr, entryPoint: 'vs_dr', buffers: [] }, multisample: ms,
          fragment: { module: mTr, entryPoint: 'fs_dr', targets: [{ format: color, blend: premul }] },
          primitive: { cullMode: 'none' }, depthStencil: tDepth }),
        mk('cw-mote', { layout: tL, vertex: { module: mTr, entryPoint: 'vs_mo', buffers: [] }, multisample: ms,
          fragment: { module: mTr, entryPoint: 'fs_mo', targets: [{ format: color, blend: add1 }] },
          primitive: { cullMode: 'none' }, depthStencil: tDepth }),
      ]);
      out = { rock: rockP, rockSh, crSh, crDepth, crystal, pool, beam, drop, mote };
    } catch (e) { report('pipeline ' + (e.message || e)); }
    const err = await dev.popErrorScope();
    if (err) { report('pipeline ' + err.message); return false; }
    if (!out || disposed) return false;
    pipes = out; scene.changed();
    return true;
  })();

  const draw = (p, g) => { p.setVertexBuffer(0, g.vb); p.setIndexBuffer(g.ib, 'uint32'); p.drawIndexed(g.count); };
  const prevOpaque = scene.onOpaque, prevShadow = scene.onShadow, prevTrans = scene.onTransparent;
  const onOpaque = (ctx) => {
    if (prevOpaque) prevOpaque(ctx);
    if (!pipes || disposed) return;
    const p = ctx.pass;
    p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, bg1);
    p.setPipeline(pipes.rock); draw(p, GB.rock);
    p.setPipeline(pipes.crDepth); draw(p, GB.crystal);   // crystal front faces into depth (no colour)
  };
  const onShadow = (ctx) => {
    if (prevShadow) prevShadow(ctx);
    if (!pipes || disposed) return;
    const p = ctx.pass;
    p.setBindGroup(0, ctx.bindGroups.shadowFrame);
    p.setPipeline(pipes.rockSh); draw(p, GB.rock);
    p.setPipeline(pipes.crSh); draw(p, GB.crystal);
  };
  const onTransparent = (ctx) => {
    if (prevTrans) prevTrans(ctx);
    if (!pipes || disposed) return;
    const p = ctx.pass;
    p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, bg1); p.setBindGroup(2, ctx.bindGroups.trans);
    p.setPipeline(pipes.crystal); draw(p, GB.crystal);
    p.setPipeline(pipes.pool); draw(p, GB.pool);
    p.setPipeline(pipes.beam); draw(p, GB.beam);
    if (drips.length) { p.setPipeline(pipes.drop); p.draw(6, drips.length); }
    p.setPipeline(pipes.mote); p.draw(6, MOTES);
  };
  scene.onOpaque = onOpaque; scene.onShadow = onShadow; scene.onTransparent = onTransparent;

  /** Send a chime ring of light from a world point (a point on a pool surface also ripples it). */
  const chime = (pt, tintHex = null) => {
    const t = engine.time;
    chimes[chimeSlot] = [pt[0], pt[1], pt[2], t];
    const tc = tintHex ? E.color(tintHex) : mix3(E.color(colors.crystal), [1, 1, 1], 0.3);
    chimeTint[chimeSlot] = mix3(tc, [1, 1, 1], 0.3);
    chimeSlot = (chimeSlot + 1) % 4;
    if (flash) { flash.position = [pt[0], pt[1] + 0.1, pt[2]]; flash.color = E.color(tintHex || colors.crystal); }
    fillDynamic(); dev.queue.writeBuffer(ubuf, 0, U);
    scene.changed();
  };

  // ── per-frame: breathing glows, the chime answer and flash ──
  const pulseAmp = opts.pulse ?? 0.06;
  let lastT = null;
  const update = (t) => {
    if (disposed || t === lastT) return;
    lastT = t;
    glowLights.forEach((g, i) => {
      let boost = 0;
      for (const ch of chimes) {
        const age = t - ch[3]; if (age < 0 || age > 6) continue;
        const x = (V.len(V.sub(g.p, ch)) - age * 0.9) / 0.35;
        boost += Math.exp(-x * x) * Math.exp(-age * 0.5) * 2.0;
      }
      g.l.intensity = g.base * (1 + pulseAmp * Math.sin(t * 0.6 + i * 1.9) + boost);
    });
    if (flash) {
      const last = chimes[(chimeSlot + 3) % 4], age = t - last[3];
      flash.intensity = age >= 0 && age < 3 ? 2.2 * Math.exp(-age * 2.4) * (opts.chime ?? 1) : 0;
    }
    fillDynamic();
    dev.queue.writeBuffer(ubuf, 0, U);
  };
  const prevUpdate = scene.update;
  if (opts.autoUpdate !== false) scene.update = (t, dt) => { if (prevUpdate) prevUpdate(t, dt); update(t, dt); };

  function setCrystalColor(main, accent) {
    if (main) colors.crystal = main;
    if (accent) colors.accent = accent;
    keyCols().forEach((c, i) => U.set([c[0], c[1], c[2], 0], OFF.cols + i * 4));
    glowLights.forEach((g) => g.l.set({ color: g.key === 'accent' ? mixHex(colors.accent, '#FFFFFF', 0.4) : colors.crystal }));
    dev.queue.writeBuffer(ubuf, 0, U);
    scene.changed();
  }

  // ── picking: the field (marched from the eye), crystals (beam capsules, cluster / pocket spheres), pool surfaces ──
  const rayOf = (e, vp) => {
    let r;
    const cr0 = engine.canvas ? engine.canvas.getBoundingClientRect() : { left: 0, top: 0, width: innerWidth, height: innerHeight };
    if (vp.element) r = vp.element.getBoundingClientRect();
    else { const q = typeof vp.rect === 'function' ? vp.rect() : vp.rect || { x: 0, y: 0, w: cr0.width, h: cr0.height }; r = { left: cr0.left + q.x, top: cr0.top + q.y, width: q.w, height: q.h }; }
    if (!r.width || !r.height) return null;
    const x = ((e.clientX - r.left) / r.width) * 2 - 1, y = 1 - ((e.clientY - r.top) / r.height) * 2;
    const aspect = vp.px && vp.px.h ? vp.px.w / vp.px.h : r.width / r.height;
    const m = vp.camera.matrices(aspect).invViewProj;
    const a = M4.transformPoint(m, [x, y, 0]), b = M4.transformPoint(m, [x, y, 1]);
    return { o: a, d: V.norm(V.sub(b, a)) };
  };
  const pick = (o, d) => {
    let rockS = Infinity;
    for (let s = 0.05; s < 26;) {
      const p = V.add(o, V.scale(d, s)), f = shape.sdf(p[0], p[1], p[2]);
      if (f < 0.002) { rockS = s; break; }
      s += Math.max(f * 0.7, 0.004);
    }
    let best = rockS, hit = rockS < Infinity ? V.add(o, V.scale(d, rockS)) : null, tint = null;
    for (const k of cr.picks) {
      if (k.type === 'sphere') {
        const oc = V.sub(o, k.c), b = V.dot(oc, d), c = V.dot(oc, oc) - k.r * k.r, disc = b * b - c;
        if (disc > 0) { const s = -b - Math.sqrt(disc); if (s > 0 && s < best + 0.05) { best = s; hit = V.add(o, V.scale(d, s)); tint = k.key === 1 ? colors.accent : colors.crystal; } }
      } else {
        const ab = V.sub(k.b, k.a), w = V.sub(o, k.a);
        const bb = V.dot(d, ab), cc = V.dot(ab, ab), dd = V.dot(d, w), ee = V.dot(ab, w), den = Math.max(cc - bb * bb, 1e-6);
        const u0 = cl((ee - bb * dd) / den), spp = Math.max(bb * u0 - dd, 0), u = cl((ee + bb * spp) / cc);
        const q = V.sub(V.add(o, V.scale(d, spp)), V.add(k.a, V.scale(ab, u)));
        if (V.len(q) < k.r && spp < best + 0.05) { best = spp; hit = V.add(o, V.scale(d, spp)); tint = colors.crystal; }
      }
    }
    for (const pl of POOLS) {
      if (Math.abs(d[1]) < 1e-6) continue;
      const s = (pl.level - o[1]) / d[1];
      if (s <= 0 || s > best + 0.02) continue;
      const p = V.add(o, V.scale(d, s));
      if (shape.poolDn(pl, p[0], p[2]) > 0.98 || shape.floor(p[0], p[2]) > pl.level) continue;
      best = s; hit = [p[0], pl.level, p[2]]; tint = null;
    }
    return hit ? { p: hit, tint } : null;
  };
  /** Pointer handler (pointerdown / click): a chime of light from the touched point, a ripple when it is water. */
  const onPointer = (e, vp) => {
    if (disposed || !vp || !e || (e.type && !/^(pointerdown|pointerup|click)$/.test(e.type))) return false;
    const ray = rayOf(e, vp); if (!ray) return false;
    const h = pick(ray.o, ray.d); if (!h) return false;
    chime(h.p, h.tint);
    vp.invalidate?.();
    return true;
  };
  const onTap = (e, vp) => onPointer({ clientX: e.clientX, clientY: e.clientY, type: 'click' }, vp);

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    for (const it of items) scene.remove(it);
    for (const l of lights) if (l) scene.removeLight(l);
    if (scene.onOpaque === onOpaque) scene.onOpaque = prevOpaque || null;
    if (scene.onShadow === onShadow) scene.onShadow = prevShadow || null;
    if (scene.onTransparent === onTransparent) scene.onTransparent = prevTrans || null;
    if (opts.autoUpdate !== false) scene.update = prevUpdate || null;
    scene.shadow.fit = prevFit;
    for (const b of buffers) b.destroy();
    const cache = engine._meshes, seen = new Set();
    for (const m of items.map((it) => it.mesh)) {
      if (seen.has(m)) continue; seen.add(m);
      const g = cache && cache.get && cache.get(m);
      if (g) { g.vb.destroy(); g.ib.destroy(); cache.delete(m); }
    }
    scene.changed();
  };

  const T6 = performance.now();
  const crystalVerts = cr.mesh.positions.length / 3;
  const stats = {
    vertices: nR + nS + crystalVerts + poolVerts + 80 + 4,
    triangles: (rockIdx.length + cr.mesh.indices.length) / 3,
    rockVerts: nR, speleothemVerts: nS, crystalVerts, poolVerts, ...sp.count, drips: drips.length, lights: lights.length,
    grid: { cells: nu, depthCells: grid.NW, blocks: grid.blocks, evals: grid.evals },
    buildMs: Math.round(T6 - T0),
    timing: { shape: Math.round(T1 - T0), grid: Math.round(T2 - T1), rock: Math.round(T3 - T2), speleothems: Math.round(T4 - T3), crystals: Math.round(T5 - T4), gpu: Math.round(T6 - T5) },
  };
  return { update, onPointer, onTap, chime, setCrystalColor, dispose, items, lights, ready, stats, camera, viewport: { ...CRYSTAL_WIDE_VIEWPORT }, dims: DW, shape };
}

/** Internals for offline checks (no GPU needed). */
export const _crystalWideInternal = { makeWideShape, buildFrustumSurface, finishRock, buildWideSpeleothems, buildWideCrystals, camBasis, knots, cache2, POOLS, BEAMS, SHAFT, PLAN };
