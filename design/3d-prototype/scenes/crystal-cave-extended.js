// Civilight 3D prototype — "크리스탈 동굴" EXTENDED: the crystal-cave BLOCK (scenes/crystal-cave.js) kept exactly as the
// centre of the same cavern, which now continues past the two open sides (home background, square viewport).
//
// What is the same as the block (built by createCrystalCave itself, with opts.extended hooks):
//   seed, the cave's analytic shape (floor ramp, pools and gours, vaulted ceiling with domes and pendants, bedded walls
//   with flowstone cascades, columns, the skylight shaft, geode pockets), the surface-nets grid (same origin and cell
//   size: inside the old cube the grid points are the block's), vertex paint, every speleothem and crystal of the block,
//   the rock / crystal / pool / beam / drip / mote shaders, lights, sun, chime and ripples on tap.
// What is switched off: the cube cut (cut faces, the ground on top, the bottom), the floor plane, the section fill,
//   the "open to the sky" light at the cut sides.
// What is added around it (all past the old border, from zero there):
//   • the cave's own field evaluated on the enlarged grid: the floor ramp, ceiling, the −x and −z walls continue as they
//     are; two side passages lead off into the dark (left through the −x wall, right through the −z wall), a low dome
//     over the camera; two more columns, three more rimstone pools (water by the block's pool shader), more geode
//     pockets in the walls;
//   • the block's speleothem generators with their own random stream at the block's density: stalactites along new
//     ceiling joints, soda-straw clusters, curtains, stalagmites, drips into the new pools, breakdown blocks;
//   • more selenite beams buried in the walls and crystal clusters on the floor, walls and ceiling (block's prism code).
// The grid is culled to the camera's view wedge (outside it the field is solid rock), so keep the camera near the
// returned one (mode 'tilt').
//
//   import { createCrystalCaveExtended } from './scenes/crystal-cave-extended.js';
//   const x = createCrystalCaveExtended(engine, scene, {});
//   const cam = new E.OrbitCamera({ ...x.camera, mode: 'tilt', tiltDeg: 1.5 });
//   const vp = engine.addViewport({ element, scene, camera: cam, ...x.viewport });
//   x.onPointer(pointerEvent, vp)   // a short tap chimes (and ripples a pool), never consumes the press
//   x.setOutline(true)              // dashed outline of the original block footprint
//   x.dispose();

import { createCrystalCave, CAVE_DIMS, CAVE_SHAFT } from './crystal-cave.js';
import { caveCamera, eyeOf, wedge, outlineItem, tapper, HW, RR } from './cave-extend-kit.js';

const sm = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const cl = (x) => Math.max(0, Math.min(1, x));
const smax = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.max(a, b) + h * h * k * 0.25; };
const rrSd = (x, z) => { const qx = Math.abs(x) - (HW - RR), qz = Math.abs(z) - (HW - RR); return Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - RR; };
const H = 2.3 / CAVE_DIMS.n;   // grid cell (the block's)

// ───────────────────────────── camera ─────────────────────────────
/** Low and close at the block's yaw: the cave fills the square at about its card scale, the ceiling closes the top. */
export function crystalCaveExtendedCamera({ yaw = 0.62, pitch = 0.1, distance = 3.4, fov = 52, lift = 0.8 } = {}) {
  return caveCamera({ target: [0, CAVE_DIMS.base + lift, 0], yaw, pitch, distance, fov });
}
export const CRYSTAL_CAVE_EXT_VIEWPORT = { radius: 0, exposure: 1.25 };
// inside the cave there is no sky: a dim, neutral cave fill instead of the block's night-blue (readable mid-tones)
export const CRYSTAL_CAVE_EXT_ENV = { skyTop: '#4A4540', skyHorizon: '#5C554E', ground: '#2E2924', fogColor: '#151519' };

// ───────────────────────────── extension layout (block units, y above the cube bottom) ─────────────────────────────
// side passages: polyline (x, y, z), half width, half height
const PASSAGES = [
  { pts: [[-0.5, 0.62, 1.72], [-1.25, 0.68, 1.78], [-1.75, 0.76, 2.1], [-2.0, 0.8, 2.6]], w: 0.36, h: 0.46 },
  { pts: [[1.72, 0.6, -0.5], [1.78, 0.66, -1.25], [2.1, 0.74, -1.75], [2.6, 0.8, -2.0]], w: 0.34, h: 0.44 },
];
const EXT_COLS = [[-0.42, 2.05, 0.085, 0.9], [2.1, -0.5, 0.075, 2.2]];
const EXT_POOLS = [
  { x: 1.3, z: 1.62, r: 0.28, ph: 2.6, depth: 0.07 },
  { x: 0.45, z: 1.85, r: 0.2, ph: 0.9, depth: 0.05, pearls: true },
  { x: 2.15, z: 0.75, r: 0.22, ph: 4.4, depth: 0.05 },
];
const EXT_POCKETS = [
  { wall: 'x', u: 1.02, v: 1.36, r: 0.13, count: 150, li: 0 },
  { wall: 'z', u: 1.38, v: 1.08, r: 0.12, count: 140, li: 0 },
  { wall: 'x', u: 0.62, v: 2.3, r: 0.09, count: 70, li: 0 },
  { wall: 'z', u: 2.35, v: 0.7, r: 0.085, count: 60, li: 0 },
];

/**
 * opts: everything createCrystalCave takes (seed, palette, glow, …), camera (partial crystalCaveExtendedCamera args),
 *       outline (false).
 * Returns { update, onPointer, onTap, dispose, ready, stats, camera, viewport, cave, setOutline(on) }.
 */
export function createCrystalCaveExtended(engine, scene, opts = {}) {
  const t0 = performance.now();
  const { X, camOpt, shape: getShape } = makeCrystalCaveExtension(opts);
  const base = CAVE_DIMS.base;
  const cave = createCrystalCave(engine, scene, { ...opts, floor: false, extended: X });
  const buildMs = Math.round(performance.now() - t0);
  const shapeRef = getShape();

  // dashed outline of the old footprint on the floor and the ceiling, verticals at the three open corners
  const G = cave.G;
  const groundY = (x, z) => {
    let f = G.floorAt(x, z);
    for (let y = f + 0.2; y > f - 0.2; y -= 0.004) if (G.at(x, y, z) < 0) { f = y; break; }
    for (const p of shapeRef.pools) if (shapeRef.poolDn(p, x, z) < 1 && f < p.level) f = p.level;
    return f + base + 0.006;
  };
  const ceilY = (x, z) => { let c = G.ceilAt(x, z); for (let y = c - 0.3; y < c + 0.2; y += 0.004) if (G.at(x, y, z) < 0) { c = y; break; } return c + base - 0.006; };
  const cx = HW - RR + RR * Math.SQRT1_2;
  const line = outlineItem(scene, (x, z) => (x > 0.6 || z > 0.6 ? [groundY(x, z), ceilY(x, z)] : [groundY(x, z)]), {
    corners: [[cx, cx, groundY(cx, cx), ceilY(cx, cx)], [HW, -HW + 0.3, groundY(HW, -0.85), ceilY(HW, -0.85)], [-HW + 0.3, HW, groundY(-0.85, HW), ceilY(-0.85, HW)]],
  });
  line.visible = !!opts.outline;
  const setOutline = (on) => { line.visible = !!on; scene.changed(); };

  const onTap = (e, vp) => cave.onTap(e, vp);
  const onPointer = tapper(onTap);
  const dispose = () => { scene.remove(line); cave.dispose(); };
  const s = cave.stats;
  const stats = { buildMs, vertices: s.totalVerts + s.poolVerts, rockVerts: s.rockVerts, speleothemVerts: s.speleothemVerts, crystalVerts: s.crystalVerts, triangles: s.triangles, phases: s.buildMs, grid: [X.dom.nx, X.dom.ny, X.dom.nz] };
  return { update: cave.update, onPointer, onTap, dispose, ready: cave.ready, stats, camera: { ...camOpt }, viewport: CRYSTAL_CAVE_EXT_VIEWPORT, cave, setOutline, X };
}

/** The extension hooks for createCrystalCave (no GPU: usable offline). */
export function makeCrystalCaveExtension(opts = {}) {
  const camOpt = crystalCaveExtendedCamera(opts.camera || {});
  const eye = eyeOf(camOpt), base = CAVE_DIMS.base;
  const ex = [eye[0], eye[1] - base, eye[2]];   // local
  // enlarged grid: pad the −x / −z sides for the passages, reach past the eye toward +x / +z (all multiples of 4 cells)
  const r4 = (v) => Math.ceil(v / 4) * 4;
  const px = r4(1.35 / H), pz = r4(1.35 / H);
  const N0 = CAVE_DIMS.n + 5;
  const nx = N0 + px + r4((ex[0] + 0.9 - HW) / H), nz = N0 + pz + r4((ex[2] + 0.9 - HW) / H), ny = N0;
  const X0 = -HW - (2 + px) * H, Z0 = -HW - (2 + pz) * H;
  const inCube = (x0, z0, x1, z1) => x1 > -HW - 0.1 && z1 > -HW - 0.1 && x0 < HW + 0.1 && z0 < HW + 0.1;
  const view = wedge(camOpt, { margin: 0.4, nearR: 1.1, always: inCube });
  const dom = { nx, ny, nz, px, pz, noBox: true, keep: (i0, k0, i1, k1) => view(X0 + i0 * H, Z0 + k0 * H, X0 + i1 * H, Z0 + k1 * H) };
  const out = (x, z) => Math.max(x - HW, z - HW, 0);          // how far past the open sides
  const back = (x, z) => Math.max(-HW - x, -HW - z, 0);        // how far behind the back walls (passages)

  let shapeRef = null;
  const X = {
    dom,
    extendShape(shape) {
      shapeRef = shape;
      const { vn } = shape;
      const floor0 = shape.floor, ceil0 = shape.ceil, air0 = shape.air;
      // pools: levels on the block's floor ramp, like its gours
      for (const p of EXT_POOLS) shape.pools.push({ ...p, level: shape.ramp(p.x, p.z) + 0.016, ext: true });
      // stalagmites at the block's density (its own rules), outside the old cube, never right in front of the lens
      const rng = mkRng(4711);
      const pools = shape.pools;
      let n = 0;
      for (let tries = 0; n < 46 && tries < 3000; tries++) {
        const x = -0.85 + rng() * (ex[0] + 0.6 + 0.85), z = -0.85 + rng() * (ex[2] + 0.6 + 0.85);
        if (rrSd(x, z) < 0.35 || !view(x - 0.01, z - 0.01, x + 0.01, z + 0.01)) continue;
        const de = Math.hypot(x - ex[0], z - ex[2]);
        if (de < 1.45) continue;
        if (pools.some((p) => shape.poolDn(p, x, z) < (p.main ? 1.5 : 1.25))) continue;
        if (EXT_COLS.some(([cx, cz, cr]) => Math.hypot(x - cx, z - cz) < cr * 2.6)) continue;
        if (shape.mites.some((m) => Math.hypot(x - m.x, z - m.z) < 0.07)) continue;
        const big = rng() < 0.3 && de > 2.1;   // near the lens only small ones
        shape.mites.push({ x, z, h: big ? 0.16 + 0.26 * rng() : 0.04 + 0.12 * rng(), r: big ? 0.035 + 0.02 * rng() : 0.014 + 0.014 * rng(), ph: rng() * 6.28, ext: true });
        n++;
      }
      // the floor: the block's (its mite / pool loops see the new entries); passage floors rise gently
      shape.floor = (x, z) => floor0(x, z);
      // ceiling: a low dome over the camera so the lens sits in a little chamber
      shape.ceil = (x, z) => ceil0(x, z) + 0.12 * sm(0.3, 1.2, out(x, z)) * Math.exp(-((x - ex[0]) ** 2 + (z - ex[2]) ** 2) / 0.9);
      // columns (the block's colD), with their floor / ceiling taken from the shape like the block's
      for (const [x, z, r, ph] of EXT_COLS) shape.cols.push({ x, z, r, ph, f: shape.floor(x, z), c: shape.ceil(x, z), reach: r * 4.6 + 0.12, ext: true });
      for (const k of EXT_POCKETS) {
        const c = k.wall === 'x' ? [-HW + shape.tX(k.u, k.v) - 0.035, k.u, k.v] : [k.u, k.v, -HW + shape.tZ(k.u, k.v) - 0.035];
        shape.pockets.push({ ...k, c, ext: true });
      }
      // passages: flattened capsules along their polylines, floored by the cave floor, with the block's 3D lumps
      const segD = (x, y, z, P) => {
        let best = 1e9, bu = 0;
        for (let i = 0; i < P.pts.length - 1; i++) {
          const a = P.pts[i], b = P.pts[i + 1];
          const abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2];
          const t = cl(((x - a[0]) * abx + (y - a[1]) * aby + (z - a[2]) * abz) / (abx * abx + aby * aby + abz * abz));
          const dx = (x - a[0] - abx * t) / P.w, dy = (y - a[1] - aby * t) / P.h, dz = (z - a[2] - abz * t) / P.w;
          const d = Math.hypot(dx, dy, dz);
          if (d < best) { best = d; bu = (i + t) / (P.pts.length - 1); }
        }
        return [best, bu];
      };
      shape.air = (x, y, z, f, c, tx, tz) => {
        let a = air0(x, y, z, f, c, tx, tz);
        if (rrSd(x, z) < 0) return a;   // the old cube interior: untouched (every addition starts well outside it)
        for (const P of PASSAGES) {
          const [d, u] = segD(x, y, z, P);
          if (d > 1.6) continue;
          const taper = 1 - 0.35 * sm(0.6, 1, u);
          let ap = (taper - d) * Math.min(P.w, P.h) * 0.8;
          ap = Math.min(ap, y - f + 0.02);
          if (Math.abs(ap) < 0.1) ap += 0.024 * vn(x * 5.5, y * 7, z * 5.5) + 0.009 * vn(x * 14 + 3, y * 14, z * 14 - 2) + 0.004 * vn(x * 31, y * 31 + 5, z * 31);
          a = smax(a, ap, 0.12);
        }
        return a;
      };
      // flowstone cascades on the continued walls (the block's cascade profile; wall bulge and paint follow)
      const cascX0 = shape.cascX, cascZ0 = shape.cascZ, tX0 = shape.tX, tZ0 = shape.tZ;
      const cX = (y, z) => 0.075 * Math.exp(-(((z - 2.22) / 0.14) ** 2)) * (0.65 + 0.35 * Math.abs(Math.sin(y * 12 + 0.5))) * sm(0.3, 0.75, y) * sm(1.8, 1.3, y)
        + 0.06 * Math.exp(-(((z - 2.7) / 0.12) ** 2)) * (0.65 + 0.35 * Math.abs(Math.sin(y * 14))) * sm(0.32, 0.8, y) * sm(1.75, 1.35, y);
      const cZ = (x, y) => 0.075 * Math.exp(-(((x - 2.25) / 0.14) ** 2)) * (0.65 + 0.35 * Math.abs(Math.sin(y * 11 + 2))) * sm(0.3, 0.8, y) * sm(1.85, 1.35, y)
        + 0.06 * Math.exp(-(((x - 2.75) / 0.12) ** 2)) * (0.65 + 0.35 * Math.abs(Math.sin(y * 13 + 1))) * sm(0.32, 0.8, y) * sm(1.75, 1.35, y);
      shape.cascX = (y, z) => cascX0(y, z) + cX(y, z);
      shape.cascZ = (x, y) => cascZ0(x, y) + cZ(x, y);
      shape.tX = (y, z) => tX0(y, z) + cX(y, z);
      shape.tZ = (x, y) => tZ0(x, y) + cZ(x, y);
      shape.sdf = (x, y, z) => shape.air(x, y, z, shape.floor(x, z), shape.ceil(x, z), shape.tX(y, z), shape.tZ(x, y));
      shape.boxSd = () => -1;   // no cut faces
    },
    vis(visBlock) {
      // inside the old cube: the block's own sky visibility. Past the open sides the cave goes on, so the light the block
      // got from its open sides fades slowly with distance (readable mid-tones, never black); the passages darken.
      const lim = 1.146;
      return (x, y, z) => {
        const o = out(x, z), b = back(x, z);
        if (o <= 0 && b <= 0) return visBlock(x, y, z);
        const v0 = visBlock(Math.min(lim, Math.max(-lim, x)), y, Math.min(lim, Math.max(-lim, z)));
        const v = Math.max(v0, 0.7) * (1 - 0.25 * sm(0, 2.2, o));
        return v * (1 - 0.75 * sm(0.0, 1.1, b)) + 0.04;
      };
    },
    // past the old border the fill comes from the bright central hall: surfaces facing it get more of it (modelling)
    paintPost(p, nr, pt) {
      const o = out(p[0], p[2]) + back(p[0], p[2]);
      if (o <= 0) return;
      const d = [-p[0], 0.75 - p[1], -p[2]], L = Math.hypot(d[0], d[1], d[2]) || 1;
      const k = 0.5 + 0.8 * Math.max(0, (nr[0] * d[0] + nr[1] * d[1] + nr[2] * d[2]) / L);
      pt.a[2] *= 1 + (k - 1) * sm(0, 0.6, o);
    },
    inDomain: (x, z, m = 0.06) => x > X0 + 0.1 + m && z > Z0 + 0.1 + m && rrSd(x, z) > 0.05 && view(x, z, x, z) && Math.hypot(x - ex[0], z - ex[2]) > 0.75,
    speleo() {
      const L = { joints: [], straws: [], curtains: [], drips: [], blocks: [] };
      // ceiling joints in the new vault (stalactites line up along fractures, like the block's)
      L.joints.push({ a: [1.25, 2.6], b: [2.6, 1.2], n: 22 }, { a: [-0.6, 1.4], b: [1.1, 2.9], n: 20 }, { a: [1.5, -0.7], b: [2.9, 0.9], n: 16 },
        { a: [0.2, 1.5], b: [1.5, 1.35], n: 12 }, { a: [-0.8, 2.6], b: [-0.2, 1.3], n: 10 }, { a: [1.35, 0.1], b: [2.6, -0.6], n: 10 });
      L.drips = [[EXT_POOLS[0].x + 0.06, EXT_POOLS[0].z - 0.05], [EXT_POOLS[2].x - 0.03, EXT_POOLS[2].z + 0.04]];
      L.straws = [[1.6, 1.5], [0.6, 1.75], [2.15, 0.25], [-0.3, 1.9], [1.9, 2.25]];
      L.curtains = [
        { pts: [[-0.72, 1.3], [-0.74, 1.6], [-0.7, 1.95]], L: 0.24, fold: 0.018 },
        { pts: [[1.3, -0.74], [1.62, -0.76], [1.95, -0.7]], L: 0.22, fold: 0.018 },
        { pts: [[0.7, 2.5], [1.05, 2.3], [1.35, 2.35]], L: 0.12, fold: 0.012 },
      ];
      L.blocks = [[0.95, 2.4, 0.06], [2.35, 1.35, 0.05], [-0.25, 1.62, 0.045], [1.7, -0.3, 0.055], [2.6, 2.0, 0.06]];
      return L;
    },
    crystals() {
      return {
        beams: [
          { a: [-1.0, 0.42, 1.46], b: [0.12, 0.92, 1.98], r: 0.075, li: 0 },
          { a: [1.48, 0.36, -1.02], b: [1.96, 1.12, -0.12], r: 0.07, li: 0 },
          { a: [2.45, 0.3, 0.05], b: [2.0, 0.62, 0.55], r: 0.05, li: 0 },
        ],
        clusters: [
          { at: 'floor', x: 1.02, z: 1.62, count: 6, lmin: 0.08, lmax: 0.28, r: 0.02, key: 0, spread: 0.7 },
          { at: 'floor', x: 2.0, z: 1.35, count: 6, lmin: 0.04, lmax: 0.16, r: 0.014, key: 3, spread: 0.6 },
          { at: 'floor', x: -0.32, z: 2.45, count: 5, lmin: 0.06, lmax: 0.22, r: 0.016, key: 0, spread: 0.6 },
          { at: 'wall', y: 1.3, z: 1.75, count: 6, lmin: 0.08, lmax: 0.24, r: 0.017, key: 0, spread: 0.6 },
          { at: 'wallz', x: 1.75, y: 1.25, count: 6, lmin: 0.06, lmax: 0.22, r: 0.016, key: 0, spread: 0.6 },
          { at: 'ceil', x: 1.7, z: 1.7, count: 5, lmin: 0.05, lmax: 0.16, r: 0.013, key: 3, spread: 0.5 },
        ],
      };
    },
    // the light shines in only down the shaft: fit the key-light shadow map over the whole visible cave
    env: CRYSTAL_CAVE_EXT_ENV,
    shadowFit: { center: [0.6, base + 1.1, 0.6], radius: 3.4 },
    pickBox: [[X0, base, Z0], [X0 + (nx - 1) * H, base + 2.3, Z0 + (nz - 1) * H]],
    // no cube: no section fill on cut faces; the old open sides are cave now (a little sky glint stays near them)
    wgsl: (src) => src
      .replace('fn cvBox(wp: vec3f) -> f32 {', 'fn cvBox(wp: vec3f) -> f32 { return -1.0 + 0.0 * wp.x; }\nfn cvBoxBlock(wp: vec3f) -> f32 {')
      .replace('return smoothstep(0.02, 0.5, open) * smoothstep(2.34, 2.0, wp.y);', 'return mix(smoothstep(0.02, 0.5, open), 1.0, 0.75) * smoothstep(2.34, 2.0, wp.y);'),
  };

  return { X, camOpt, H, shape: () => shapeRef };
}

function mkRng(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
void CAVE_SHAFT;
