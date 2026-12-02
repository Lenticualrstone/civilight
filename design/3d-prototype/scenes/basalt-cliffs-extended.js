// Civilight 3D prototype — "주상절리 절벽" EXTENDED: the basalt-cliff BLOCK (scenes/basalt-cliffs.js) kept exactly as the
// centre of a world that continues outward (full-bleed square background, no block).
//
// The same as the block (built by createBasaltCliffs itself, extended mode): seed, shoreline, every column (basalt,
// glass, stumps, rolled debris), steppe turf, palette, materials, light, the live sea sim with its wave sets, foam and
// spray. Switched off: floor, cut faces / bottom cap, glass water walls.
// Added around it (all ramping in from zero at the old border):
//   • the same hexagonal column lattice (same R, same hexCentre) continued outward with the block's own column-top
//     rule evaluated on a continued shoreline (bays, and on both sides a headland curving toward the camera so the
//     cove closes the view), plus two higher tiers of columns inland so the back is a stepped columnar massif, not sky;
//   • the same column colouring (cap / side / wet / algae / soil lip), the block's steppe turf generator on the
//     plateau lips, glass colonies along the shore at the block's density (same glass material, same opaque core
//     below the water line, same back-face depth prepass), lone glass columns offshore and rolled debris on the bed;
//   • the bed (same colour rule) and one sea surface: the block's sim inside, faded near the old border into an
//     analytic field — the block's swell plus the block's own wave sets (same phase formula and set envelope as its
//     wave maker), breaking into foam in the shallows and throwing spray (the block's spray bursts) at the columns.
//
//   import { createBasaltCliffsExtended } from './scenes/basalt-cliffs-extended.js';
//   const x = createBasaltCliffsExtended(engine, scene, {});
//   const cam = new E.OrbitCamera({ ...x.camera, mode: 'tilt', tiltDeg: 1.5 });
//   const vp = engine.addViewport({ element, scene, camera: cam, ...x.viewport });
//   x.onPointer(e, vp); x.setOutline(true); x.dispose();
//
// Geometry is culled to the camera's horizontal view wedge: use mode 'tilt' (or keep orbiting small).

import * as E from '../engine.js';
import { createBasaltCliffs, BASALT_DIMS, _basaltInternal as BI } from './basalt-cliffs.js';
import * as K from './extend-kit.js';

const V = E.vec3;
const { cl, sm, mix3 } = K;
const toHex = (rgb) => '#' + rgb.map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')).join('');
const shadeHex = (a, k) => toHex(E.hexToSrgb(a).map((v) => v * k));

// shore frame of the block: normal (toward the sea / the camera) and along-shore axis
const NRM = [0.447, 0.894], ALONG = [0.894, -0.447];

// ───────────────────────────── camera ─────────────────────────────
/**
 * Low and close, the block's yaw: the eye a little above the plateau's lip level, looking slightly down at the cliff
 * foot. pitch / distance / fov / lift (target height above the block bottom) can be overridden.
 */
export function basaltExtendedCamera({ fov = 50, yaw = 0.62, pitch = 0.26, distance = 3.0, lift = 0.62, shift = 0 } = {}) {
  const D = BASALT_DIMS;
  const target = [ALONG[0] * shift, D.base + lift, ALONG[1] * shift];
  return { target, yaw, pitch, distance, fov, near: 0.05, far: 600, minPitch: -0.2, maxPitch: 1.4, minDistance: 1.2, maxDistance: 12 };
}
export const BASALT_EXT_VIEWPORT = { radius: 0 };

// ───────────────────────────── the continued world (pure) ─────────────────────────────
export function makeExtendedShape(shape, seed = 17) {
  const D = BASALT_DIMS, { level, seaDepth, slab } = D;
  const hw = slab.width / 2, hd = slab.depth / 2, r = slab.radius;
  const n = shape.noise, n2 = E.makeNoise(seed + 977);
  const sdf = (x, z) => K.rrSdf(x, z, hw, hd, r);
  const coast = (x, z, sd = sdf(x, z)) => {
    let s = shape.coast(x, z);
    if (sd <= 0) return s;
    const W = sm(0, 1.6, sd), Wf = sm(0.8, 4, sd);
    const b = x * ALONG[0] + z * ALONG[1];
    s += W * 0.28 * n2.fbm2(x * 0.42 + 3.1, z * 0.42 - 1.7, { octaves: 3 });          // bays and points
    // headlands curving toward the camera on both sides (a cove that closes the view's flanks)
    const bl = b + 0.35 * n2.fbm2(x * 0.2, z * 0.2, { octaves: 2 });
    s -= Wf * (0.62 * Math.max(0, -bl - 1.9) ** 1.15 + 0.55 * Math.max(0, bl - 2.3) ** 1.15);
    return s;
  };
  /** Column top (above the block bottom) for a column centred at (x, z), or null. r(): the cell's random sequence. */
  const columnTop = (x, z, rnd, sd = sdf(x, z)) => {
    const s = coast(x, z, sd), j = rnd() - 0.5;
    if (s < -0.42) {
      const W = sm(0, 1.2, sd);
      // the block's plateau, then two higher tiers of columns inland (edges wander with the noise)
      const s2 = s + 0.3 * n2.fbm2(x * 0.55 + 7.1, z * 0.55 - 2.2, { octaves: 3 });
      const tiers = 0.55 * sm(-1.45, -1.62, s2) + 0.62 * sm(-2.55, -2.72, s2) + 0.5 * sm(-3.6, -3.8, s2)
        + 0.06 * n2.fbm2(x * 1.3, z * 1.3, { octaves: 2 }) * sm(-1.3, -1.6, s2);
      return D.cliff + 0.035 * n.fbm2(x * 2.2, z * 2.2, { octaves: 2 }) + 0.02 * j + W * tiers;
    }
    if (s < -0.24) { const u = sm(-0.24, -0.42, s); return level + 0.22 + (D.cliff - level - 0.22) * Math.pow(u, 0.3) + 0.07 * j; }
    if (s < 0.12) { const u = (0.12 - s) / 0.36; return level - 0.05 + 0.24 * Math.pow(u, 1.3) + 0.07 * j; }
    if (s < 0.42 && rnd() < 0.55 - (s - 0.12)) return level - 0.05 - 0.12 * (s - 0.12) / 0.3 + 0.05 * j;
    return null;
  };
  const floor = (x, z) => {
    const sd = sdf(x, z);
    if (sd <= 0) return shape.floor(x, z);
    const s = coast(x, z, sd);
    if (s <= 0) return level - 0.1;
    let y = level - 0.06 - (seaDepth - 0.03) * (1 - Math.exp(-s * 2.6)) + 0.012 * n.fbm2(x * 3.4, z * 3.4, { octaves: 3 });
    y -= sm(0, 3, sd) * 0.35 * (1 - Math.exp(-s * 0.4));
    return y;
  };
  return { coast, columnTop, floor, sdf, hw, hd, r, along: (x, z) => x * ALONG[0] + z * ALONG[1] };
}

// ───────────────────────────── columns outside the footprint ─────────────────────────────
/** Glass colonies: the block's three, then one per ~0.8 along the shore (85 %), in the same shore band. */
function makeColonies(ext, seed, glassShare) {
  const k = Math.sqrt(Math.max(0.2, glassShare / 0.08));
  const at = (s, u) => [NRM[0] * (s + 0.1) + ALONG[0] * u, NRM[1] * (s + 0.1) + ALONG[1] * u];
  const list = [[...at(-0.5, -0.3), 0.3 * k], [...at(-0.06, 0.42), 0.26 * k], [...at(-0.95, 0.55), 0.2 * k]];
  for (let c = -14; c <= 14; c++) {
    if (K.hash3(c, 5, seed) > 0.85) continue;
    const u = (c + 0.2 + 0.6 * K.hash3(c, 6, seed)) * 0.8;
    const sOff = -0.05 - 0.9 * K.hash3(c, 7, seed);
    // place on the continued shoreline: walk along the normal until coast() ≈ sOff
    let p = at(0, u), lo = -6, hi = 6;
    for (let it = 0; it < 30; it++) { const m = (lo + hi) / 2, q = [p[0] + NRM[0] * m, p[1] + NRM[1] * m]; if (ext.coast(q[0], q[1]) > sOff) hi = m; else lo = m; }
    p = [p[0] + NRM[0] * lo, p[1] + NRM[1] * lo];
    if (ext.sdf(p[0], p[1]) < 0.25) continue;
    list.push([p[0], p[1], (0.2 + 0.12 * K.hash3(c, 8, seed)) * k]);
  }
  return (x, z) => list.reduce((m, [cx, cz, cr]) => Math.max(m, 1 - Math.hypot(x - cx, z - cz) / cr), 0);
}

function buildOuterColumns(ext, block, pal, seed, cam, lim, o) {
  const D = BASALT_DIMS, R = D.col, { level } = D;
  const { eye } = K.camFrame(cam);
  const reach = o.reach ?? 13, nearD = o.bevelNear ?? 3.4;
  const inView = K.inWedge(cam, lim, 1.5);
  const inColony = makeColonies(ext, seed, o.glass ?? 0.08);
  const rng = E.makeNoise(seed + 211);
  const top = E.color(pal.basaltTop), wet = E.color(pal.wet), algae = E.color(pal.algae), moss = E.color(pal.moss), soil = E.color(pal.soil);
  // 1. cells: tops (block cells from the block itself, outer cells from the continued rule)
  const cells = new Map();
  for (const [key, c] of block.cols.cells) cells.set(key, { ...c, inner: true });
  const N = Math.ceil(reach / (R * 1.5)) + 2;
  const [eq, er] = BI.hexCell(eye[0], eye[2], R);
  for (let r = er - N; r <= er + N; r++) for (let q = eq - 2 * N; q <= eq + 2 * N; q++) {
    const [x, z] = BI.hexCentre(q, r, R);
    const dx = x - eye[0], dz = z - eye[2], d = Math.hypot(dx, dz);
    if (d > reach || !inView(x, z)) continue;
    const sd = ext.sdf(x, z);
    if (sd <= -R * 0.55) continue;                     // the block's own column
    const s = ext.coast(x, z, sd);
    if (s < -4.3) continue;                            // behind the top tier: never seen
    const rnd = K.rng32(Math.floor(K.hash3(q, r, seed) * 4294967296));
    const t = ext.columnTop(x, z, rnd, sd);
    if (t == null) continue;
    cells.set(q + ',' + r, { x, z, top: t, q, r, d, rnd, s, sd });
  }
  // 2. geometry
  const nb = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, -1], [-1, 1]];
  const near = [], glass = [], cores = [], grassCols = [];
  // fast prisms (far): positions / normals / colours straight into arrays
  const FP = [], FN = [], FC = [], FI = [];
  const prism = (x, z, shapeP, y0, t, capC, sideAt) => {
    const b0 = FP.length / 3;
    FP.push(x, t, z); FN.push(0, 1, 0); FC.push(...capC);
    for (const [a, b] of shapeP) { FP.push(x + a, t, z + b); FN.push(0, 1, 0); FC.push(...capC); }
    for (let k = 0; k < 6; k++) FI.push(b0, b0 + 1 + ((k + 1) % 6), b0 + 1 + k);
    const c0 = sideAt(y0), c1 = sideAt(t);
    for (let k = 0; k < 6; k++) {
      const [a0, b0_] = shapeP[k], [a1, b1] = shapeP[(k + 1) % 6];
      const nx = b1 - b0_, nz = -(a1 - a0), L = Math.hypot(nx, nz) || 1;
      const s0 = FP.length / 3;
      FP.push(x + a0, y0, z + b0_, x + a1, y0, z + b1, x + a1, t, z + b1, x + a0, t, z + b0_);
      for (let q = 0; q < 4; q++) FN.push(nx / L, 0, nz / L);
      FC.push(...c0, ...c0, ...c1, ...c1);
      FI.push(s0, s0 + 2, s0 + 1, s0, s0 + 3, s0 + 2);
    }
  };
  let nNear = 0, nFar = 0;
  // pass 1: the cell's shape and kind (glass neighbours must be known before trimming hidden sides)
  for (const c of cells.values()) {
    if (c.inner) continue;
    const rand = c.rnd;
    const rad = R * (0.9 + 0.04 * rand());
    c.rad = rad;
    c.shapeP = Array.from({ length: 6 }, (_, i) => { const a = Math.PI / 6 + i * Math.PI / 3 + (rand() - 0.5) * 0.08, kk = rad * (0.94 + 0.1 * rand()); return [Math.cos(a) * kk, Math.sin(a) * kk]; });
    c.tilt = [(rand() - 0.5) * 0.03, (rand() - 0.5) * 0.03];
    const col = inColony(c.x, c.z);
    c.isGlass = c.top > level - 0.02 && col > 0 && rand() < 0.7 + 0.6 * col;
  }
  for (const [key, c] of cells) {
    if (c.inner) continue;
    const { x, z, top: t, rnd, d, rad, shapeP, tilt, isGlass } = c;
    const rand = rnd;
    // hidden length: below the lowest neighbour top the sides are covered by the neighbours
    let lowNb = Infinity;
    for (const [a, b] of nb) { const o2 = cells.get((c.q + a) + ',' + (c.r + b)); lowNb = Math.min(lowNb, o2 ? (o2.glass || o2.isGlass ? -1 : o2.top) : -1); }
    if (isGlass) {
      const m = E.extrude(shapeP, { depth: t, bevel: Math.min(0.006, rad * 0.12), bevelSegments: 2 });
      const M = E.mat4.trs([x, t / 2, z], [-Math.PI / 2 + tilt[0], 0, tilt[1]]);
      const clen = Math.min(t, level - 0.012);
      const core = clen > 0.02 ? E.transformMesh(E.extrude(shapeP.map(([a, b]) => [a * 0.82, b * 0.82]), { depth: clen, bevel: 0.003, bevelSegments: 1 }),
        E.mat4.trs([x, clen / 2, z], [-Math.PI / 2 + tilt[0], 0, tilt[1]])) : null;
      glass.push({ mesh: E.transformMesh(m, M), core, rad, x, z, d });
      continue;
    }
    const patch = rng.fbm2(x * 2.1 + 31, z * 2.1 - 9, { octaves: 2 });
    const plateau = t > D.cliff - 0.12;
    const steppe = plateau && rng.fbm2(x * 1.7 - 5, z * 1.7 + 3, { octaves: 3 }) > -0.12;
    const tone = 0.8 + 0.35 * rand();
    const side = E.color(shadeHex(pal.basalt, tone));
    const capTone = mix3(top, wet, cl((level + 0.07 - t) / 0.08)).map((v) => v * (0.85 + 0.25 * rand()));
    let capC = mix3(capTone, plateau ? moss : algae, plateau ? 0.3 * cl(patch + 0.3) : 0.35 * sm(level + 0.08, level - 0.02, t));
    if (steppe) capC = mix3(soil, moss, 0.25 * rand()).map((v) => v * (0.85 + 0.3 * rand()));
    const edge = lowNb < t - 0.08;
    if (steppe && (edge ? d < 9 : d < 5.5)) grassCols.push({ x, z, top: t, rad, dense: cl(0.5 + rng.fbm2(x * 3.1, z * 3.1, { octaves: 2 })) * (d < 4 ? 1 : 0.7) });
    const sideAt = (y) => {
      const band = 0.92 + 0.08 * Math.sin(y * 90 + x * 40);
      let cc = side.map((v) => v * band);
      cc = mix3(cc, wet, 0.7 * sm(level + 0.12, level, y));
      cc = mix3(cc, algae, 0.35 * sm(level + 0.08, level + 0.02, y) * sm(level - 0.04, level + 0.01, y));
      if (steppe) cc = mix3(cc, soil, 0.6 * sm(t - 0.03, t, y));
      return cc;
    };
    if (d < nearD) {
      const len = t;
      const m = E.extrude(shapeP, { depth: len, bevel: Math.min(0.006, rad * 0.12), bevelSegments: 2,
        color: (p, nrm) => (Math.abs(nrm[2]) > 0.8 ? (p[2] > 0 ? capC : side) : sideAt(p[2] + len / 2)) });
      near.push(E.transformMesh(m, E.mat4.trs([x, len / 2, z], [-Math.PI / 2 + tilt[0], 0, tilt[1]])));
      nNear++;
    } else {
      const y0 = Math.max(0, Math.min(t - 0.02, (lowNb > 0 ? lowNb : level - 0.12) - 0.05));
      prism(x, z, shapeP, y0, t, capC, sideAt);
      nFar++;
    }
  }
  const far = FI.length ? K.rawMesh(FP, FN, new Float32Array(FP.length / 3 * 2), FC, FI) : null;
  return { near: near.length ? E.mergeMeshes(near) : null, far, glass, cells, grassCols, nNear, nFar, inColony };
}

/** Lone glass columns offshore and rolled debris on the bed (the block's generators, at its density). */
function buildSeaPieces(ext, cells, inColony, pal, seed, cam, lim, o) {
  const D = BASALT_DIMS, R = D.col, { level } = D;
  const algae = E.color(pal.algae);
  const rng = E.makeNoise(seed + 401);
  const debris = [], glass = [];
  const occupied = (x, z) => cells.has(BI.hexCell(x, z, R).join(','));
  // lone glass columns: the block has 4 in its s∈[0.28, 0.8] band (~1.2 unit²)
  K.scatter(cam, lim, seed + 77, o.reach ?? 7, 3.2, (x, z, d, rnd) => {
    const sd = ext.sdf(x, z); if (sd < 0.15) return;
    const s = ext.coast(x, z, sd); if (s < 0.28 || s > 0.8) return;
    const [q, r] = BI.hexCell(x, z, R), [cx, cz] = BI.hexCentre(q, r, R);
    if (cells.has(q + ',' + r)) return;
    if (glass.some((g) => Math.hypot(g.x - cx, g.z - cz) < 0.3)) return;
    const t = level + 0.07 + 0.2 * rnd(), rad = R * (0.9 + 0.04 * rnd());
    const shapeP = Array.from({ length: 6 }, (_, i) => { const a = Math.PI / 6 + i * Math.PI / 3 + (rnd() - 0.5) * 0.08, kk = rad * (0.94 + 0.1 * rnd()); return [Math.cos(a) * kk, Math.sin(a) * kk]; });
    const tilt = [(rnd() - 0.5) * 0.03, (rnd() - 0.5) * 0.03];
    const m = E.transformMesh(E.extrude(shapeP, { depth: t, bevel: Math.min(0.006, rad * 0.12), bevelSegments: 2 }), E.mat4.trs([cx, t / 2, cz], [-Math.PI / 2 + tilt[0], 0, tilt[1]]));
    const clen = level - 0.012;
    const core = E.transformMesh(E.extrude(shapeP.map(([a, b]) => [a * 0.82, b * 0.82]), { depth: clen, bevel: 0.003, bevelSegments: 1 }), E.mat4.trs([cx, clen / 2, cz], [-Math.PI / 2 + tilt[0], 0, tilt[1]]));
    cells.set(q + ',' + r, { x: cx, z: cz, top: t, isGlass: true });
    glass.push({ mesh: m, core, rad, x: cx, z: cz, d });
  });
  // rolled debris: the block holds 34 on ~2.5 unit² of sea floor
  K.scatter(cam, lim, seed + 91, o.reach ?? 7, 13 / 0.6, (x, z, d, rnd) => {
    if (rnd() > 0.6) return;
    const sd = ext.sdf(x, z); if (sd < 0.05) return;
    const s = ext.coast(x, z, sd); if (s < 0.04) return;
    if (occupied(x, z)) return;
    const rad = R * (0.75 + 0.2 * rnd()), len = 0.06 + 0.2 * rnd() ** 1.4;
    const y = ext.floor(x, z) + rad * 0.62;
    if (y + rad > level - 0.012) return;
    const isG = inColony(x, z) > -0.6 && rnd() < 0.22;
    const shapeP = Array.from({ length: 6 }, (_, i) => { const a = i * Math.PI / 3 + (rnd() - 0.5) * 0.1, kk = rad * (0.93 + 0.1 * rnd()); return [Math.cos(a) * kk, Math.sin(a) * kk]; });
    const M = E.mat4.trs([x, y, z], [(rnd() - 0.5) * 0.25, rnd() * 6.283, (rnd() - 0.5) * 0.15]);
    if (isG) {
      const core = E.extrude(shapeP.map(([a, b]) => [a * 0.8, b * 0.8]), { depth: len - 0.008, bevel: 0.002, bevelSegments: 1 });
      glass.push({ mesh: E.transformMesh(E.extrude(shapeP, { depth: len, bevel: 0.004, bevelSegments: 1 }), M), core: E.transformMesh(core, M), rad, x, z, d });
      return;
    }
    const tone = 0.7 + 0.3 * rnd(), sideC = E.color(shadeHex(pal.basalt, tone)).map((v) => v * 0.85);
    const m = E.extrude(shapeP, { depth: len, bevel: 0.004, bevelSegments: 1,
      color: (p) => mix3(sideC, algae, 0.5 * cl(0.3 + 0.4 * rng.value2(p[0] * 60 + x * 9, p[2] * 60 + z * 9))) });
    debris.push(E.transformMesh(m, M));
  });
  return { debris: debris.length ? E.mergeMeshes(debris) : null, glass };
}

// ───────────────────────────── WGSL ─────────────────────────────
const EXT_WGSL = /* wgsl */`
struct ExtU {
  dims: vec4f,     // half width, half depth, corner radius, sim cell
  grid: vec4f,     // nx, nz, 1/dx, 1/dz
  origin: vec4f,   // centre x, slab bottom y, centre z, water level y
  deep: vec4f,     // colour kept after 1 unit of water (linear), absorption
  shallow: vec4f,  // in-scatter tint, refraction strength
  foamC: vec4f,    // foam rgb, caustic strength
  swell: vec4f,    // dir x, dir z, amplitude, speed
  misc: vec4f,     // 0, 0, 0, debug view
  hor: vec4f,      // 0, 0, 0, 0
  blend: vec4f,    // sim fade width inside the border, 0, path cap, 0
  sets: vec4f,     // the block's wave sets: K, omega, surf, 0
  rip: array<vec4f, 16>,   // x, z, start time, amplitude
};
@group(1) @binding(0) var simTex: texture_2d<f32>;   // r: height, g: foam, b: signed bed depth, a: inside
@group(1) @binding(1) var<uniform> XU: ExtU;

fn simTexel(i: vec2i) -> vec4f {
  let mx = vec2i(i32(XU.grid.x) - 1, i32(XU.grid.y) - 1);
  return textureLoad(simTex, clamp(i, vec2i(0, 0), mx), 0);
}
fn simAt(p: vec2f) -> vec4f {
  let g = (p - XU.origin.xz + XU.dims.xy) * XU.grid.zw - vec2f(0.5);
  let fl = floor(g);
  let f = g - fl;
  let i0 = vec2i(fl);
  let a = simTexel(i0);
  let b = simTexel(i0 + vec2i(1, 0));
  let c = simTexel(i0 + vec2i(0, 1));
  let d = simTexel(i0 + vec2i(1, 1));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
fn footSdf(p: vec2f) -> f32 {
  let q = abs(p - XU.origin.xz) - (XU.dims.xy - vec2f(XU.dims.z));
  return length(max(q, vec2f(0.0))) + min(max(q.x, q.y), 0.0) - XU.dims.z;
}
fn simW(p: vec2f) -> f32 { return 1.0 - smoothstep(-XU.blend.x, -0.005, footSdf(p)); }
// the block's swell (height, d/dx, d/dz), faded where a pixel / cell cannot carry it
fn swellAt(p: vec2f, t: f32, fw: f32) -> vec3f {
  let dir = normalize(XU.swell.xy);
  let side = vec2f(-dir.y, dir.x);
  var dirs = array<vec2f, 3>(dir, normalize(dir + side * 0.35), normalize(dir - side * 0.5));
  var ks = array<f32, 3>(11.0, 19.0, 31.0);
  var am = array<f32, 3>(1.0, 0.45, 0.2);
  var h = 0.0;
  var gr = vec2f(0.0);
  for (var i = 0; i < 3; i++) {
    let k = ks[i];
    let d = dirs[i];
    let a = am[i] * XU.swell.z * (1.0 - smoothstep(0.5, 1.4, k * fw));
    let w = sqrt(k * 2.5) * XU.swell.w;
    let ph = dot(p, d) * k - t * w + f32(i) * 1.7;
    h += a * sin(ph);
    gr += a * k * cos(ph) * d;
  }
  return vec3f(h, gr);
}
// the block's wave sets (its wave maker's target, continued over the open sea): height, gradient
fn setsAt(p: vec2f, t: f32, fw: f32) -> vec3f {
  let u = 0.447 * p.x + 0.894 * p.y;
  let v = 0.894 * p.x - 0.447 * p.y;
  let e = max(0.0, sin(t * 0.42 + 0.6 * sin(t * 0.13)));
  let A = (0.004 + 0.016 * e * e) * XU.sets.z * (1.0 - smoothstep(0.5, 1.4, XU.sets.x * fw));
  let bend = 0.6 * sin(v * 2.3 + t * 0.2);
  let ph = XU.sets.x * u + XU.sets.y * t + bend;
  let h = A * (sin(ph) + 0.35 * sin(2.0 * ph - 0.6));
  let dph = A * (cos(ph) + 0.7 * cos(2.0 * ph - 0.6));
  let cb = 0.6 * cos(v * 2.3 + t * 0.2) * 2.3;
  let g = vec2f(XU.sets.x * 0.447 + cb * 0.894, XU.sets.x * 0.894 - cb * 0.447) * dph;
  return vec3f(h, g);
}
fn ripplesAt(p: vec2f, t: f32) -> vec4f {
  var o = vec4f(0.0);
  for (var i = 0; i < 16; i++) {
    let R = XU.rip[i];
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
fn foamTex(p: vec2f, t: f32) -> f32 {
  let a = vnoise(p * 34.0 + vec2f(t * 0.35, -t * 0.2));
  let b = vnoise(p * 71.0 - vec2f(t * 0.25, t * 0.4));
  return a * 0.65 + b * 0.35;
}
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
  let a = cellEdge(p * 7.0, t * 0.9);
  let b = cellEdge(p * 9.5 + vec2f(3.1, 1.7), t * 1.2);
  return exp(-a * 9.0) * 0.6 + exp(-b * 11.0) * 0.4;
}
`;

const SEA_WGSL = /* wgsl */`
struct WOut {
  @builtin(position) pos: vec4f,
  @location(0) wp: vec3f,
  @location(1) bed: f32,
  @location(2) cell: f32,
};
@vertex fn vs_sea(@location(0) p: vec3f, @location(1) n: vec3f, @location(2) uv: vec2f, @location(3) col: vec3f) -> WOut {
  var o: WOut;
  let t = F.camPos.w;
  let ws = simW(p.xz);
  var bed = uv.y;
  var hs = 0.0;
  if (ws > 0.0) { let s = simAt(p.xz); hs = s.x; bed = mix(bed, s.z, ws); }
  let sw = swellAt(p.xz, t, uv.x);
  let st = setsAt(p.xz, t, uv.x);
  let rp = ripplesAt(p.xz, t);
  var w = p;
  w.y = XU.origin.w + hs * ws + sw.x * sat(bed * 6.0) + st.x * (1.0 - ws) * sat(bed * 8.0) + rp.x * (1.0 - ws) * (1.0 - smoothstep(0.03, 0.12, uv.x));
  o.wp = w;
  o.bed = bed;
  o.cell = uv.x;
  o.pos = F.viewProj * vec4f(w, 1.0);
  return o;
}

@fragment fn fs_sea(v: WOut) -> @location(0) vec4f {
  let t = F.camPos.w;
  let fw = max(length(fwidth(v.wp.xz)), 1e-5);
  let fc = v.pos.xy;
  let vpMax = F.viewport.xy - vec2f(1.0);
  let uv = fc * F.viewport.zw;
  let aspect = F.viewport.x * F.viewport.w;
  let ws = simW(v.wp.xz);
  var s = vec4f(0.0);
  if (ws > 0.0) { s = simAt(v.wp.xz); }
  let bedV = mix(v.bed, s.z, ws);
  let swA = sat(bedV * 6.0);
  let rp = ripplesAt(v.wp.xz, t);
  let st = setsAt(v.wp.xz, t, fw);
  let stA = (1.0 - ws) * sat(bedV * 8.0);

  let e = XU.dims.w;
  var g = vec2f(0.0);
  if (ws > 0.0) {
    let hx = simAt(v.wp.xz + vec2f(e, 0.0)).x - simAt(v.wp.xz - vec2f(e, 0.0)).x;
    let hz = simAt(v.wp.xz + vec2f(0.0, e)).x - simAt(v.wp.xz - vec2f(0.0, e)).x;
    g = vec2f(hx, hz) / (2.0 * e) * ws;
  }
  let sw = swellAt(v.wp.xz, t, fw);
  g += sw.yz * swA;
  let rpp = v.wp.xz * 55.0;
  let cap = vec2f(vnoise(rpp + vec2f(t * 0.9, t * 0.4)), vnoise(rpp * 1.3 + vec2f(5.2 - t * 0.3, 1.7 - t * 1.0))) - vec2f(0.5);
  g += cap * 0.07 * swA * (1.0 - smoothstep(0.6, 1.3, fw * 55.0));
  g += st.yz * stA;
  g += rp.yz * (1.0 - ws);
  let N = normalize(vec3f(-g.x, 1.0, -g.y));
  let Vd = normalize(F.camPos.xyz - v.wp);
  let nv = clamp(dot(N, Vd), 1e-3, 1.0);

  let surfD = linDepth(v.pos.z);
  let d0 = opaqueDepthAt(fc);
  let thick0 = max(linDepth(d0) - surfD, 0.0);
  let Nv = (F.view * vec4f(N, 0.0)).xyz;
  let kref = XU.shallow.w * 0.05 * sat(thick0 * 3.0);
  var ruv = uv + vec2f(-Nv.x / aspect, Nv.y) * kref;
  var dr = opaqueDepthAt(clamp(ruv * F.viewport.xy, vec2f(0.0), vpMax));
  if (linDepth(dr) < surfD) { ruv = uv; dr = d0; }
  let hp = F.invViewProj * vec4f(vec2f(ruv.x * 2.0 - 1.0, 1.0 - ruv.y * 2.0), dr, 1.0);
  let fp = hp.xyz / hp.w;
  var bg = sampleOpaque(ruv);

  let wlev = XU.origin.w;
  let dv = wlev - fp.y;
  if (dv > 0.0 && dr < 1.0) {
    let ce = XU.dims.w * 2.0;
    var bend = vec2f(0.0);
    if (ws > 0.0) {
      bend = vec2f(simAt(fp.xz + vec2f(ce, 0.0)).x - simAt(fp.xz - vec2f(ce, 0.0)).x,
                   simAt(fp.xz + vec2f(0.0, ce)).x - simAt(fp.xz - vec2f(0.0, ce)).x) / (2.0 * ce) * ws;
    }
    let L0 = normalize(F.sunDir.xyz);
    let cp = fp.xz + L0.xz * dv * 0.6 + bend * dv * 2.0;
    let farC = smoothstep(0.35, 0.9, fw * 9.5);
    var ca = 0.12;
    if (farC < 1.0) { ca = mix(caustic(cp, t), 0.12, farC); }
    ca *= exp(-dv * 3.0) * smoothstep(0.0, 0.03, dv);
    let lit = shadowAt(fp, vec3f(0.0, 1.0, 0.0), fc);
    bg *= 1.0 + ca * XU.foamC.w * lit * sat(L0.y);
  }

  let pathL = min(distance(v.wp, fp), XU.blend.z);
  let sigma = -log(max(XU.deep.rgb, vec3f(0.002))) * XU.deep.w;
  let T = exp(-sigma * pathL);
  let L = normalize(F.sunDir.xyz);
  let sh = shadowAt(v.wp, N, fc);
  let scat = XU.shallow.rgb * XU.deep.rgb * (irradiance(vec3f(0.0, 1.0, 0.0)) * 0.12 + F.sunColor.rgb * 0.02 * mix(0.4, 1.0, sh));
  let body = bg * T + scat * (vec3f(1.0) - T);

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

  // foam: the block's rule (crests, a lapping band along the shallows); outside, the wave sets break where the water
  // gets shallow and their crests whiten in the open
  let hSet = st.x * stA;
  let hNow = mix(rp.x + hSet, s.x, ws);
  let gap = bedV + hNow;
  let lap = 0.5 + 0.5 * sin(t * 1.4 - bedV * 60.0);
  let shore = 1.0 - smoothstep(0.0, 0.018 + 0.02 * lap, gap);
  var ft = foamTex(v.wp.xz, t);
  ft = mix(ft, 0.5, smoothstep(0.4, 1.0, fw * 34.0));
  let brk = smoothstep(0.22, 0.6, max(hSet, 0.0) / max(bedV, 0.01)) + smoothstep(0.014, 0.021, hSet) * 0.25;
  let crest = sat(s.y * ws + (rp.w + brk) * (1.0 - ws));
  let foam = sat(max(shore * (0.5 + 0.6 * ft), crest * smoothstep(0.3, 0.75, ft + crest * 0.4)));
  let foamCol = XU.foamC.rgb * (irradiance(N) * 0.9 + F.sunColor.rgb * nl * sh * 0.3);
  c = mix(c, foamCol, foam * 0.85);
  c = mix(sampleOpaque(uv), c, smoothstep(0.0, 0.006, gap));

  let dk = i32(XU.misc.w + 0.5);
  if (dk == 1) { return vec4f(vec3f(ws, stA, 0.0), 1.0); }
  if (dk == 3) { return vec4f(vec3f(foam), 1.0); }
  return vec4f(fogMix(c, v.wp), 1.0);
}
`;

const DEPTH_WGSL = /* wgsl */`
@vertex fn bcd_vs(@location(0) p: vec3f) -> @builtin(position) vec4f { return F.viewProj * vec4f(p, 1.0); }
@fragment fn bcd_fs() -> @location(0) vec4f { return vec4f(0.0); }
`;

// ───────────────────────────── createBasaltCliffsExtended ─────────────────────────────
/**
 * opts: seed (17), palette, glass (0.08), surf (1), spray (1), swell (0.0055), camera (partial basaltExtendedCamera() args
 *       or OrbitCamera options: the geometry is culled to its view wedge), reach (13), outline (false),
 *       wedgeMargin (0.3 rad), autoUpdate (true)
 * Returns { update, onPointer, dispose, ready, stats, camera, viewport, block, ext, setOutline(on) }.
 */
export function createBasaltCliffsExtended(engine, scene, opts = {}) {
  const t0 = performance.now();
  const seed = opts.seed ?? 17;
  const D = BASALT_DIMS, base = D.base, level = D.level;
  const camOpt = opts.camera && opts.camera.target ? { ...basaltExtendedCamera(), ...opts.camera } : basaltExtendedCamera(opts.camera || {});
  const lim = (camOpt.fov * Math.PI) / 360 + (opts.wedgeMargin ?? 0.3);

  const block = createBasaltCliffs(engine, scene, { extended: true, seed, palette: opts.palette, glass: opts.glass, surf: opts.surf,
    spray: opts.spray, swell: opts.swell, absorption: opts.absorption, caustics: opts.caustics, environment: opts.environment, autoUpdate: opts.autoUpdate });
  const pal = block.pal;
  const tBlock = performance.now();

  const ext = makeExtendedShape(block.shape, seed);
  const cols = buildOuterColumns(ext, block, pal, seed, camOpt, lim, opts);
  const pieces = buildSeaPieces(ext, cols.cells, cols.inColony, pal, seed, camOpt, lim, opts);
  const tCols = performance.now();

  // column top lookup (block + outer cells), for the sea bed
  const colTopAt = (x, z) => { const c = cols.cells.get(BI.hexCell(x, z, D.col).join(',')); return c ? c.top : -1; };

  // ── bed: the block's grid lines inside, growing outward; the block's bed colour rule ──
  const bedC = E.color(pal.seabed), deepC = E.color(pal.deepBed), grav = E.color(pal.sand);
  const xs = K.axisCoords({ width: D.slab.width, n: D.nx, fine: opts.terrainFine ?? 150, ratio: 1.04, maxDist: 60 });
  const terrain = K.gridMesh(xs, xs, camOpt, lim, {
    height: (x, z) => ext.floor(x, z),
    vertex: (x, z, y, n, cell) => {
      const below = level - y, nn = 1 + 0.06 * block.shape.noise.value2(x * 30, z * 30) * (1 - sm(0.03, 0.1, cell));
      const c = mix3(mix3(grav, bedC, cl(below / 0.08)), deepC, cl((below - 0.1) / 0.2));
      return { c: [c[0] * nn, c[1] * nn, c[2] * nn] };
    },
    // under the packed plateau the bed is never seen
    dropQuad: (a, b, c, d, x, z) => ext.coast(x, z) < -0.6 && ext.sdf(x, z) > 0.2,
    nearR2: 25,
  });
  const tTerr = performance.now();

  // ── sea surface ──
  const sxs = K.axisCoords({ width: D.slab.width, n: D.nx, fine: opts.seaFine ?? 90, ratio: 1.03, maxDist: 80 });
  const bedAt = (x, z) => level - Math.max(ext.floor(x, z), colTopAt(x, z));
  const sea = K.gridMesh(sxs, sxs, camOpt, lim, {
    height: bedAt,
    vertex: (x, z, bed, n, cell) => ({ y: base + level, n: [0, 1, 0], c: [1, 0, 0], u: [cell, bed] }),
    dropQuad: (a, b, c, d) => Math.max(a, b, c, d) < -0.03,
    nearR2: 25,
  });
  const tSea = performance.now();

  // ── items ──
  const items = [];
  const add = (m, mat, tr) => { const it = scene.add(m, mat, tr); items.push(it); return it; };
  const at0 = { position: [0, base, 0] };
  const colMat = { color: '#FFFFFF', roughness: 0.58, specular: 0.8, clearcoat: 0.12, clearcoatRoughness: 0.35 };   // the block's
  add(terrain, { color: '#FFFFFF', roughness: 0.8, castShadow: false }, at0);
  if (cols.near) add(cols.near, colMat, at0);
  if (cols.far) add(cols.far, colMat, at0);
  if (pieces.debris) add(pieces.debris, { color: '#FFFFFF', roughness: 0.7, specular: 0.6 }, at0);
  const steppe = cols.grassCols.length ? BI.buildSteppe(cols.grassCols, pal, seed + 7000) : null;
  if (steppe) add(steppe, { color: '#FFFFFF', roughness: 0.85, specular: 0.4, doubleSided: true }, at0);
  const glassMat = (rad) => ({
    color: pal.glass, transmission: 1, ior: 1.52, roughness: 0.02, thickness: rad * 2.2, refraction: 1.0,
    attenuationColor: pal.glassDeep, attenuationDistance: rad * 7, scatter: 0.45, dispersion: 0.04, emissive: pal.glassDeep, emissiveStrength: 0.18,
    specular: 1, clearcoat: 1, clearcoatRoughness: 0.02, innerFaces: true,
  });
  // glass: near columns one item each (as the block, for the back-to-front sort), far ones merged in clusters
  const allGlass = [...cols.glass, ...pieces.glass];
  const clusters = new Map();
  for (const g of allGlass) {
    if (g.d < 4.5) { add(g.mesh, glassMat(g.rad), at0); continue; }
    const k = Math.round(g.x / 0.6) + ',' + Math.round(g.z / 0.6);
    if (!clusters.has(k)) clusters.set(k, []);
    clusters.get(k).push(g);
  }
  for (const list of clusters.values()) add(E.mergeMeshes(list.map((g) => g.mesh)), glassMat(list[0].rad), at0);
  const cores = allGlass.map((g) => g.core).filter(Boolean);
  if (cores.length) add(E.mergeMeshes(cores), { color: pal.glassCore, roughness: 0.12, specular: 1, clearcoat: 1, clearcoatRoughness: 0.05,
    emissive: pal.glassDeep, emissiveStrength: 0.1, castShadow: false }, at0);
  const prepassMesh = allGlass.length ? E.transformMesh(E.mergeMeshes(allGlass.map((g) => g.mesh)), E.mat4.translation([0, base, 0])) : null;
  const prevFit = scene.shadow.fit;
  scene.shadow.fit = opts.shadowFit || { center: [0, 0.7, 0], radius: 3.6 };
  const tItems = performance.now();

  // ── GPU ──
  const dev = engine.device, S = GPUShaderStage, UB = GPUBufferUsage;
  const T = K.shaderTools(engine, 'basalt-ext');
  const { slab, nx, nz } = D, dx = slab.width / nx, dz = slab.depth / nz;
  const U = new Float32Array(44 + 64);
  const deep = E.color(pal.water), shal = E.color(pal.shallow), foamC = E.color(pal.foam);
  const sdir = V.norm([-0.45, 0, -0.9]);
  U.set([slab.width / 2, slab.depth / 2, slab.radius, dx], 0);
  U.set([nx, nz, 1 / dx, 1 / dz], 4);
  U.set([0, base, 0, base + level], 8);
  U.set([deep[0], deep[1], deep[2], opts.absorption ?? 1.1], 12);
  U.set([shal[0], shal[1], shal[2], opts.refraction ?? 1.0], 16);
  U.set([foamC[0], foamC[1], foamC[2], opts.caustics ?? 0.7], 20);
  U.set([sdir[0], sdir[2], opts.swell ?? 0.0055, 1.35], 24);
  U.set([0, 0, 0, opts._debugView ?? 0], 28);
  U.set([opts.simFade ?? 0.16, 0, opts.pathCap ?? 5, 0], 36);
  U.set([12.5, 10.4, opts.surf ?? 1, 0], 40);   // the block's wave maker: K, omega (and its set envelope in the shader)
  const ubuf = dev.createBuffer({ label: 'basalt-ext-u', size: U.byteLength, usage: UB.UNIFORM | UB.COPY_DST });
  let disposed = false;
  const writeU = () => { if (!disposed) dev.queue.writeBuffer(ubuf, 0, U); };
  writeU();
  const lay1 = dev.createBindGroupLayout({ label: 'basalt-ext', entries: [
    { binding: 0, visibility: S.VERTEX | S.FRAGMENT, texture: { sampleType: 'unfilterable-float' } },
    { binding: 1, visibility: S.VERTEX | S.FRAGMENT, buffer: { type: 'uniform' } }] });
  const bg1 = dev.createBindGroup({ layout: lay1, entries: [{ binding: 0, resource: block.simTex.createView() }, { binding: 1, resource: { buffer: ubuf } }] });
  const outline = K.makeOutline(engine, K.outlineMesh(slab.width / 2, slab.radius, (x, z) => base + Math.max(level + 0.012, colTopAt(x, z) + 0.004, ext.floor(x, z) + 0.004)), { on: !!opts.outline });

  let pSea = null, pDepth = null;
  const ms = { count: engine.formats.sampleCount };
  const tDepth = { format: engine.formats.depth, depthWriteEnabled: false, depthCompare: 'less' };
  const ready = (async () => {
    const [mT, mD] = await Promise.all([
      T.compile('basalt-ext-sea', E.WGSL.frame + E.WGSL.trans + EXT_WGSL + SEA_WGSL),
      prepassMesh ? T.compile('basalt-ext-depth', E.WGSL.frame + DEPTH_WGSL) : null,
    ]);
    const [a, c] = await Promise.all([
      mT && T.makePipe('basalt-ext-sea', {
        layout: dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.frame, lay1, engine.layouts.trans] }),
        vertex: { module: mT, entryPoint: 'vs_sea', buffers: [E.VERTEX_LAYOUT] },
        fragment: { module: mT, entryPoint: 'fs_sea', targets: [{ format: engine.formats.color }] },
        primitive: { cullMode: 'none' }, depthStencil: tDepth, multisample: ms }),
      mD && T.makePipe('basalt-ext-depth', {
        layout: dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.frame] }),
        vertex: { module: mD, entryPoint: 'bcd_vs', buffers: [{ arrayStride: 44, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }] }] },
        fragment: { module: mD, entryPoint: 'bcd_fs', targets: [{ format: engine.formats.color, writeMask: 0 }] },
        primitive: { cullMode: 'front' },
        depthStencil: { format: engine.formats.depth, depthWriteEnabled: true, depthCompare: 'less', depthBias: 2, depthBiasSlopeScale: 1.5 },
        multisample: ms }),
    ]);
    if (disposed) return false;
    pSea = a || null; pDepth = c || null;
    scene.changed();
    const [bOk, oOk] = await Promise.all([block.ready, outline.ready]);
    return !!(a && (c || !prepassMesh) && bOk && oOk);
  })();

  const prevO = scene.onOpaque, prevT = scene.onTransparent;
  const onOpaque = (ctx) => {
    if (prevO) prevO(ctx);
    if (disposed || !pDepth) return;
    const p = ctx.pass;
    p.setPipeline(pDepth); p.setBindGroup(0, ctx.bindGroups.frame);
    T.drawMesh(p, prepassMesh);
  };
  // the sea goes before the block's own hook (its spray must be drawn over the water)
  const onTransparent = (ctx) => {
    if (!disposed && pSea) {
      const p = ctx.pass;
      p.setPipeline(pSea); p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, bg1); p.setBindGroup(2, ctx.bindGroups.trans);
      T.drawMesh(p, sea);
    }
    if (prevT) prevT(ctx);
    if (!disposed) outline.draw(ctx.pass, ctx);
  };
  scene.onOpaque = onOpaque; scene.onTransparent = onTransparent;

  // ── spray where the wave sets reach the outer columns ──
  const shoreSpots = [];
  {
    const { eye } = K.camFrame(camOpt);
    for (const c of cols.cells.values()) {
      if (c.inner || c.d == null || c.d > 7 || c.sd < 0.2 || c.top < level + 0.04) continue;
      // a column standing out of the water with open water on its sea side
      const sx = c.x + NRM[0] * 0.11, sz = c.z + NRM[1] * 0.11;
      if (bedAt(sx, sz) < 0.015) continue;
      if (Math.hypot(c.x - eye[0], c.z - eye[2]) < 0.8) continue;
      shoreSpots.push({ x: sx, z: sz, out: [NRM[0], NRM[1]], prev: 0, cool: 0, u: 0.447 * sx + 0.894 * sz, v: 0.894 * sx - 0.447 * sz, bed: bedAt(sx, sz) });
    }
  }
  const setH = (sp, t) => {
    const e = Math.max(0, Math.sin(t * 0.42 + 0.6 * Math.sin(t * 0.13)));
    const A = (0.004 + 0.016 * e * e) * U[42];
    const ph = 12.5 * sp.u + 10.4 * t + 0.6 * Math.sin(sp.v * 2.3 + t * 0.2);
    return A * (Math.sin(ph) + 0.35 * Math.sin(2 * ph - 0.6)) * cl(sp.bed * 8);
  };
  let lastT = 0, nextSpray = 0;
  const update = (t) => {
    if (disposed) return;
    lastT = t;
    if (t >= nextSpray && shoreSpots.length) {
      let best = null, bh = 0.011;
      for (const sp of shoreSpots) {
        const h = setH(sp, t), rise = h - sp.prev; sp.prev = h;
        if (t < sp.cool || rise <= 0 || h < bh) continue;
        bh = h; best = sp;
      }
      if (best) {
        block.spray(best.x, best.z, best.out, Math.min(1.5, 0.6 + (bh - 0.011) * 60) * Math.max(0.4, U[42]));
        for (const sp of shoreSpots) if (Math.hypot(sp.x - best.x, sp.z - best.z) < 0.3) sp.cool = t + 1.2;
        nextSpray = t + 0.45;
      }
    }
  };
  const prevUpdate = scene.update;
  if (opts.autoUpdate !== false) scene.update = (t, dt) => { if (prevUpdate) prevUpdate(t, dt); update(t, dt); };

  // ── pointer: the block's water → its sim; the outer water → a shader ripple ──
  let slot = 0;
  const ripple = (x, z, amp) => { U.set([x, z, lastT, amp], 44 + (slot++ % 16) * 4); writeU(); scene.changed(); };
  const hitPlane = (e, vp) => {
    let r;
    const cr = engine.canvas.getBoundingClientRect();
    if (vp.element) r = vp.element.getBoundingClientRect();
    else { const q = typeof vp.rect === 'function' ? vp.rect() : vp.rect || { x: 0, y: 0, w: cr.width, h: cr.height }; r = { left: cr.left + q.x, top: cr.top + q.y, width: q.w, height: q.h }; }
    if (!r.width || !r.height) return null;
    const x = ((e.clientX - r.left) / r.width) * 2 - 1, y = 1 - ((e.clientY - r.top) / r.height) * 2;
    const aspect = vp.px && vp.px.h ? vp.px.w / vp.px.h : r.width / r.height;
    const m = vp.camera.matrices(aspect).invViewProj;
    const a = E.mat4.transformPoint(m, [x, y, 0]), b = E.mat4.transformPoint(m, [x, y, 1]);
    const dy = b[1] - a[1], wl = base + level;
    if (dy > -1e-6) return null;
    const k = (wl - a[1]) / dy;
    const px = a[0] + (b[0] - a[0]) * k, pz = a[2] + (b[2] - a[2]) * k;
    if (ext.sdf(px, pz) <= 0 || bedAt(px, pz) < 0.004) return null;
    return [px, pz];
  };
  const drags = new Map();
  const onPointer = (e, vp) => {
    if (disposed || !vp) return false;
    if (block.onPointer(e, vp)) return true;
    const type = e.type;
    if (type === 'pointerdown' || type === 'click') {
      const p = hitPlane(e, vp); if (!p) return false;
      ripple(p[0], p[1], 0.012);
      if (type === 'pointerdown') drags.set(e.pointerId, { p });
      vp.invalidate?.();
      return true;
    }
    const d = drags.get(e.pointerId);
    if (type === 'pointerup' || type === 'pointercancel' || type === 'lostpointercapture') { drags.delete(e.pointerId); return !!d; }
    if (type !== 'pointermove' || !d) return false;
    const p = hitPlane(e, vp);
    if (p && Math.hypot(p[0] - d.p[0], p[1] - d.p[1]) > 0.06) { ripple(p[0], p[1], 0.004); d.p = p; }
    return true;
  };
  const setOutline = (on) => { outline.set(on); scene.changed(); };
  const setSurf = (v) => { block.setSurf(v); U[42] = Math.max(0, +v || 0); writeU(); };

  const dispose = () => {
    if (disposed) return;
    if (scene.onOpaque === onOpaque) scene.onOpaque = prevO || null;
    if (scene.onTransparent === onTransparent) scene.onTransparent = prevT || null;
    if (opts.autoUpdate !== false && scene.update) scene.update = prevUpdate || null;
    disposed = true;
    for (const it of items) scene.remove(it);
    scene.shadow.fit = prevFit;
    block.dispose();
    outline.dispose();
    ubuf.destroy();
    scene.changed();
  };

  const vc = (m) => (m ? m.positions.length / 3 : 0);
  const blockVerts = block.items.reduce((s, it) => s + vc(it.mesh), 0);
  const extVerts = items.reduce((s, it) => s + vc(it.mesh), 0) + vc(sea);
  const tEnd = performance.now();
  const stats = {
    buildMs: Math.round(tEnd - t0),
    phases: { block: Math.round(tBlock - t0), columns: Math.round(tCols - tBlock), terrain: Math.round(tTerr - tCols), sea: Math.round(tSea - tTerr), items: Math.round(tItems - tSea) },
    vertices: blockVerts + extVerts, block: blockVerts, terrain: vc(terrain), sea: vc(sea),
    columnsNear: cols.nNear, columnsFar: cols.nFar, glass: allGlass.length, debris: vc(pieces.debris), steppe: vc(steppe), shoreSpots: shoreSpots.length,
  };
  return { update, onPointer, dispose, ready, stats, camera: { ...camOpt }, viewport: BASALT_EXT_VIEWPORT, block, ext, items, setOutline, setSurf,
    _debugView: (k) => { U[31] = k; writeU(); scene.changed(); } };
}

export const _basaltExtInternal = { makeExtendedShape, makeColonies, buildOuterColumns, buildSeaPieces };
