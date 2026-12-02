// Civilight 3D prototype — "동굴 속 깊은 호수" EXTENDED: the cave-lake BLOCK (scenes/cave-lake.js) kept exactly as the
// centre of the same cave, which now continues past its open sides (home background, square viewport).
//
// What is the same as the block (built by createCaveLake itself, with opts.extended hooks):
//   seed, the shape functions (shore relief, lake basin, river channel, rimstone terraces, flowstone mound, lumpy roof),
//   the floor / roof vertex colours, every stalactite, soda straw, stalagmite, column, curtain, loose rock, glowworm,
//   the jetty, the rowboat, the three lanterns and the fills, the palette, the materials, the lake shader (refraction,
//   absorption, mirror of the roof, ripples, drips), drips and ripples on tap.
// What is switched off: the cut faces (skirt, bottom cap), the water's cut face, the ground on top, the floor plane.
// What is added (all past the old border; additions start from zero there):
//   • the floor and roof on one grid that is the block's inside the old square and grows outward, from the same
//     functions: the shore rolls on, the roof stays a heavy lumpy slab;
//   • the lake reaches out toward the camera (it is the subject: the lower part of the view is water) and the river
//     comes in from a low tunnel behind the block; walls close the cave: the floor rises to meet the roof all round;
//   • the block's generators at its density: stalactites (big ones over the water), soda straws, stalagmites, a column,
//     curtains, loose rocks, glowworms, and two more lanterns (with their warm lights) on the new shores.
//
//   import { createCaveLakeExtended } from './scenes/cave-lake-extended.js';
//   const x = createCaveLakeExtended(engine, scene, {});
//   const cam = new E.OrbitCamera({ ...x.camera, mode: 'tilt', tiltDeg: 1.5 });
//   const vp = engine.addViewport({ element, scene, camera: cam, ...x.viewport });
//   x.onPointer(e, vp)   // a tap on the lake ripples it (returns true then)
//   x.setOutline(true); x.dispose();

import * as E from '../engine.js';
import { createCaveLake, CAVE_LAKE_DIMS, _caveLakeInternal as LI } from './cave-lake.js';
import { caveCamera, eyeOf, wedge, outlineItem, extGrid, HW, RR } from './cave-extend-kit.js';

const M4 = E.mat4;
const sm = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const cl = (x) => Math.max(0, Math.min(1, x));
const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
const rrSd = (x, z) => { const qx = Math.abs(x) - (HW - RR), qz = Math.abs(z) - (HW - RR); return Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - RR; };
const segDist = (P, x, z) => {
  let best = 1e9;
  for (let i = 0; i < P.length - 1; i++) {
    const [ax, az] = P[i], [bx, bz] = P[i + 1], vx = bx - ax, vz = bz - az, L2 = vx * vx + vz * vz || 1e-9;
    const s = cl(((x - ax) * vx + (z - az) * vz) / L2);
    best = Math.min(best, Math.hypot(x - ax - vx * s, z - az - vz * s));
  }
  return best;
};

/** Low over the water at the block's yaw: the cave fills the square at about its card scale, the roof closes the top. */
export function caveLakeExtendedCamera({ yaw = 0.62, pitch = 0.05, distance = 3.4, fov = 52, lift = 0.78 } = {}) {
  return caveCamera({ target: [0, CAVE_LAKE_DIMS.base + lift, 0], yaw, pitch, distance, fov });
}
export const CAVE_LAKE_EXT_VIEWPORT = { radius: 0, exposure: 1.5 };

// the river runs on behind the block into a low tunnel (it enters the old cube at (-1.5, -0.95))
const RIVER_EXT = [[-1.5, -0.95], [-1.95, -1.12], [-2.35, -1.05], [-2.7, -1.3]];

/**
 * opts: everything createCaveLake takes (seed, palette, lamp, fill, …), camera (partial caveLakeExtendedCamera args),
 *       outline (false).
 * Returns { update, onPointer, dispose, ready, stats, camera, viewport, lake, setOutline(on) }.
 */
export function createCaveLakeExtended(engine, scene, opts = {}) {
  const t0 = performance.now();
  const { X, camOpt } = makeCaveLakeExtension(opts);
  const prevFit = scene.shadow.fit;
  scene.shadow.fit = { center: [0.4, CAVE_LAKE_DIMS.base + 1.0, 0.4], radius: 3.4 };
  const lake = createCaveLake(engine, scene, { glint: 0.1, ...opts, floor: false, extended: X });
  const buildMs = Math.round(performance.now() - t0);
  const base = CAVE_LAKE_DIMS.base, shape = lake.shape, L = CAVE_LAKE_DIMS.level;
  const cx = HW - RR + RR * Math.SQRT1_2;
  const fl = (x, z) => base + Math.max(shape.floorAt(x, z), L) + 0.006, ce = (x, z) => base + shape.ceil(x, z) - 0.006;
  const line = outlineItem(scene, (x, z) => [fl(x, z), ce(x, z)], { corners: [[cx, cx, fl(cx, cx), ce(cx, cx)], [cx, -cx, fl(cx, -cx), ce(cx, -cx)], [-cx, cx, fl(-cx, cx), ce(-cx, cx)]] });
  line.visible = !!opts.outline;
  const setOutline = (on) => { line.visible = !!on; scene.changed(); };
  const dispose = () => { scene.remove(line); lake.dispose(); scene.shadow.fit = prevFit; };
  const s = lake.stats;
  const stats = { buildMs, vertices: s.vertices, triangles: s.triangles, stalactites: s.stalactites, lights: s.lights, grid: X.gridInfo, ext: X._ext && X._ext.count };
  return { update: lake.update, onPointer: lake.onPointer, dispose, ready: lake.ready, stats, camera: { ...camOpt }, viewport: CAVE_LAKE_EXT_VIEWPORT, lake, setOutline, X };
}

/** The extension hooks for createCaveLake (no GPU). */
export function makeCaveLakeExtension(opts = {}) {
  const camOpt = caveLakeExtendedCamera(opts.camera || {});
  const base = CAVE_LAKE_DIMS.base;
  const eye = eyeOf(camOpt), ex = [eye[0], eye[1] - base, eye[2]];
  const ya = camOpt.yaw, ax = [Math.sin(ya), Math.cos(ya)], bx = [Math.cos(ya), -Math.sin(ya)];
  const ell = (x, z, c, A, B) => {
    const px = x - c[0], pz = z - c[1];
    return (Math.hypot((px * ax[0] + pz * ax[1]) / A, (px * bx[0] + pz * bx[1]) / B) - 1) * Math.min(A, B);
  };
  const penalty = (x, z) => 2.0 * (1 - sm(0.05, 0.5, rrSd(x, z)));
  // the lake toward the camera, the river channel behind; the open cave (beyond it the floor rises into the roof)
  const lakeExt = (x, z) => ell(x, z, [ax[0] * 2.15, ax[1] * 2.15], 2.25, 1.1);
  const openSd = (x, z) => smin(smin(rrSd(x, z) - 0.8, ell(x, z, [ax[0] * 2.0, ax[1] * 2.0], 2.3, 1.75), 0.5), segDist(RIVER_EXT, x, z) - 0.24, 0.2);
  const neg = [1.65, 1.65], pos = [ex[0] + 1.0 - HW, ex[2] + 0.9 - HW];
  const box = { x0: -HW - neg[0], x1: HW + pos[0], z0: -HW - neg[1], z1: HW + pos[1] };
  const inSquare = (x0, z0, x1, z1) => x1 > -HW - 1e-6 && x0 < HW + 1e-6 && z1 > -HW - 1e-6 && z0 < HW + 1e-6;
  const view = wedge(camOpt, { margin: 0.4, nearR: 1.0, always: inSquare });
  let gridInfo = null;
  const X = {
    lake: (x, z, ls, n) => {
      // the lake ramps in right at the old border (where the block's lake meets its front face)
      const p = 2.0 * (1 - sm(0.0, 0.14, rrSd(x, z)));
      if (rrSd(x, z) <= 0) return ls;
      const wob = 0.06 * n.fbm2(x * 1.6 + 3, z * 1.6 - 1, { octaves: 3 });
      return smin(smin(ls, lakeExt(x, z) + wob + p, 0.25), segDist(RIVER_EXT, x, z) - 0.14 + penalty(x, z), 0.15);
    },
    extendShape(shape) {
      const f0 = shape.floorAt, c0 = shape.ceil, n = shape.noise;
      const close = (x, z) => cl(-(openSd(x, z) + 0.05 * n.fbm2(x * 2.3 + 1, z * 2.3 - 4, { octaves: 3 })) / 0.5);
      const ym = (f, c, x, z) => f + (c - f) * 0.42 + 0.04 * n.fbm2(x * 3 + 7, z * 3, { octaves: 2 });
      shape.floorAt = (x, z) => {
        const f = f0(x, z), k = close(x, z);
        if (k >= 1) return f;
        const Y = ym(f, c0(x, z), x, z);
        return Y + (f - Y) * (1 - Math.pow(1 - k, 3.2));
      };
      shape.ceil = (x, z) => {
        const c = c0(x, z), k = close(x, z);
        if (k >= 1) return c;
        const Y = ym(f0(x, z), c, x, z);
        return Y + (c - Y) * (1 - Math.pow(1 - k, 2.6));
      };
      shape.openness = close;
    },
    grid: () => {
      const G = extGrid({ N: CAVE_LAKE_DIMS.n, neg, pos, grow: 1.012, maxCell: 0.045, keep: view });
      gridInfo = { vertices: G.gx.length, triangles: G.I.length / 3 };
      return G;
    },
    // the shader's "cube" (where the water can be) becomes the whole extended cave
    waterDims: [Math.max(-box.x0, box.x1), Math.max(-box.z0, box.z1), 0, 0],
    // the mirrored glowworm field thins out past the block's roof (a whole lake of it reads as a starry sky)
    wgsl: (src) => src.replace('if (h > 1.0 - LK.gw.w) {', 'if (h > 1.0 - LK.gw.w * (1.0 - smoothstep(1.2, 2.2, length(pr.xz)))) {'),
    pickInside: (x, z) => x > box.x0 && x < box.x1 && z > box.z0 && z < box.z1,
    decor: (shape, pal, seed, H) => extDecor(shape, pal, seed, H, { view, ex, box }),
    get gridInfo() { return gridInfo; },
  };
  return { X, camOpt };
}

// ───────────────────────────── the block's generators past the old square ─────────────────────────────
function extDecor(shape, pal, seed, H, { view, ex, box }) {
  const D = CAVE_LAKE_DIMS, L = D.level, rng = E.makeNoise(seed + 9013), rnd = () => rng.rand(), nz = shape.noise;
  const { dripstone, columnMesh, facet, merge, buildCurtains } = H;
  const calcite = E.color(pal.calcite), ochre = E.color(pal.ochre), rock = E.color(pal.rockLight), roof = E.color(pal.roof), wet = E.color(pal.wetRock);
  const dripCol = (tint, dirty) => (p, u) => {
    const band = sm(0.55, 0.95, nz.fbm3(p[0] * 30 + tint * 7, p[1] * 70, p[2] * 30, { octaves: 2 }) * 0.5 + 0.5);
    let c = mix3(calcite, ochre, band * 0.3 * (1 - u * 0.6) * (0.4 + 0.6 * Math.abs(Math.sin(tint * 3))));
    c = mix3(c, mix3(rock, roof, 0.4), dirty * (1 - u) * (0.5 + 0.4 * Math.sin(tint * 5)));
    return c.map((v) => v * (0.86 + 0.24 * u));
  };
  const dEye = (x, z) => Math.hypot(x - ex[0], z - ex[2]);
  const ok = (x, z, m) => rrSd(x, z) > m && view(x - 0.01, z - 0.01, x + 0.01, z + 0.01) && dEye(x, z) > 0.6
    && x > box.x0 + 0.05 && z > box.z0 + 0.05 && x < box.x1 - 0.05 && z < box.z1 - 0.05 && shape.openness(x, z) > 0.75;
  const rx = () => box.x0 + rnd() * (box.x1 - box.x0), rz = () => box.z0 + rnd() * (box.z1 - box.z0);
  // the block's counts per its area, over the open part of the extension that is in view
  let open = 0, tot = 0;
  for (let i = 0; i < 4000; i++) { const x = rx(), z = rz(); tot++; if (ok(x, z, 0.1)) open++; }
  const K = ((box.x1 - box.x0) * (box.z1 - box.z0) * open) / tot / (2.3 * 2.3);
  const out = [], placed = [];
  const free = (x, z, d) => placed.every(([px, pz]) => Math.hypot(px - x, pz - z) > d);
  let tries = 0;
  while (placed.length < 96 * K && tries < 30000) {
    tries++;
    const x = rx(), z = rz();
    if (!ok(x, z, 0.1) || !free(x, z, 0.05)) continue;
    const overLake = shape.waterSd(x, z) < 0;
    const big = rnd() < (overLake ? 0.4 : 0.22) && dEye(x, z) > 2.0;
    const c = shape.ceil(x, z), f = shape.floorAt(x, z);
    const near = sm(2.3, 1.0, dEye(x, z));   // shorter right over the lens
    const len = Math.min((c - Math.max(f, L)) * 0.55, big ? 0.22 + rnd() * 0.36 : 0.04 + rnd() * 0.15) * (1 - 0.75 * near);
    const rad = (0.012 + len * 0.13) * (0.8 + 0.5 * rnd());
    const m = dripstone(rnd, len, rad, { bend: 0.1, rows: big ? 34 : undefined, segs: big ? 16 : 12, bands: 0.2 }, dripCol(rnd(), 0.4));
    out.push(E.transformMesh(m, M4.trs([x, D.base + c + 0.012, z], [Math.PI, rnd() * 6.28, 0], [1, 1, 1])));
    placed.push([x, z]);
  }
  let straws = 0; tries = 0;
  while (straws < 70 * K && tries < 20000) {
    tries++;
    const cx = rx(), cz = rz();
    if (!ok(cx, cz, 0.12)) continue;
    const k = 4 + Math.floor(rnd() * 5);
    for (let i = 0; i < k; i++) {
      const x = cx + (rnd() - 0.5) * 0.07, z = cz + (rnd() - 0.5) * 0.07;
      const len = 0.025 + rnd() * 0.1, r = 0.0024 + rnd() * 0.0012;
      const m = dripstone(rnd, len, r, { segs: 6, rows: 5, exp: 0.05, flare: 0.5, flute: 0.02, tipR: r, bend: 0.02 }, () => mix3(calcite, [0.95, 0.9, 0.78], 0.4));
      out.push(E.transformMesh(m, M4.trs([x, D.base + shape.ceil(x, z) + 0.004, z], [Math.PI, 0, 0], [1, 1, 1])));
      straws++;
    }
  }
  const candle = (taper) => (u) => (1 - taper * u) * Math.pow(Math.max(0, 1 - Math.pow(u, 4)), 0.5);
  let mites = 0; tries = 0;
  const shoreSpots = [];
  while (mites < 30 * K && tries < 20000) {
    tries++;
    const x = rx(), z = rz();
    if (!ok(x, z, 0.14)) continue;
    const dl = shape.waterSd(x, z);
    if (dl < 0.06) continue;
    const f = shape.floorAt(x, z);
    if (shape.ceil(x, z) - f < 0.5) continue;
    const near = sm(1.5, 0.8, dEye(x, z));
    const tall = rnd() < 0.35 * (1 - near);
    const len = tall ? 0.14 + rnd() * 0.3 : 0.03 + rnd() * 0.1;
    const rad = (0.02 + len * 0.13) * (0.85 + 0.4 * rnd());
    const m = dripstone(rnd, len, rad, { profile: candle(0.3 + 0.35 * rnd()), flare: 0.35, bend: 0.05, tipR: 0.002, bands: 0.12, flute: 0.035, drop: 0, rows: 28 }, dripCol(rnd() + 3, 0.3));
    out.push(E.transformMesh(m, M4.trs([x, D.base + f - 0.008, z], [0, rnd() * 6.28, 0], [1, 1, 1])));
    mites++;
    if (dl > 0.1 && dl < 0.4) shoreSpots.push([x, z]);
  }
  // a column on each side shore
  const cols = [];
  for (const side of [-1, 1]) {
    for (let t = 0; t < 400; t++) {
      const x = rx(), z = rz();
      if (!ok(x, z, 0.35) || shape.waterSd(x, z) < 0.15 || dEye(x, z) < 1.4) continue;
      const lateral = (x - ex[0]) * Math.cos(0.62) - (z - ex[2]) * Math.sin(0.62);
      if (lateral * side < 0.6) continue;
      const f = shape.floorAt(x, z), c = shape.ceil(x, z);
      if (c - f < 0.6) continue;
      out.push(E.transformMesh(columnMesh(rnd, f, c, 0.04 + 0.02 * rnd(), dripCol(rnd() + 6, 0.25)), M4.trs([x, D.base, z], [0, rnd() * 6.28, 0], [1, 1, 1])));
      cols.push([x, z]);
      break;
    }
  }
  // loose rocks on the new shores
  const rocks = [];
  for (let i = 0; i < 60 * K; i++) {
    const x = rx(), z = rz();
    if (!ok(x, z, 0.08)) continue;
    const dl = shape.waterSd(x, z);
    if (dl < -0.05) continue;
    const r = 0.008 + rnd() * rnd() * (dl < 0.15 ? 0.03 : 0.06);
    const m = facet(E.icosphere({ radius: r, detail: 1, displace: (v) => 0.22 * nz.simplex3(v[0] * 2 + i, v[1] * 2, v[2] * 2) }));
    E.paintMesh(m, (p, n) => mix3(rock, wet, 0.3 + 0.4 * cl(-n[1]) + (dl < 0.08 ? 0.3 : 0)));
    rocks.push(E.transformMesh(m, M4.trs([x, D.base + shape.floorAt(x, z) + r * 0.15, z], [rnd(), rnd() * 6, rnd()], [1.2, 0.65, 1])));
  }
  // glowworms over the water and the near shores
  const dot = E.icosphere({ radius: 1, detail: 1 }), specks = [];
  for (let i = 0; i < 4000 && specks.length < 320 * K * 0.45; i++) {
    const x = rx(), z = rz();
    if (!ok(x, z, 0.08) || dEye(x, z) < 1.8) continue;   // the roof over the lens is out of view; its mirror image would read as stars
    if (shape.waterSd(x, z) > 0.25 && rnd() < 0.7) continue;
    const r = 0.0022 + rnd() * 0.0018;
    specks.push(E.transformMesh(dot, M4.trs([x, D.base + shape.ceil(x, z) - 0.006 - rnd() * 0.02, z], [0, 0, 0], [r, r, r])));
  }
  // curtains along the roof over the new shores (the block's curtain generator)
  const ya = 0.62, bx = [Math.cos(ya), -Math.sin(ya)], axv = [Math.sin(ya), Math.cos(ya)];
  const at = (a, b) => [axv[0] * a + bx[0] * b, axv[1] * a + bx[1] * b];
  const curtains = buildCurtains(shape, pal, seed + 1000, [
    [at(1.9, -1.15), at(2.2, -1.05), at(2.45, -1.2)],
    [at(1.75, 1.2), at(2.05, 1.05), at(2.3, 1.18), at(2.55, 1.1)],
  ]);
  // two lanterns on the new shores, left and right of the lake (warm lights)
  const lanterns = [];
  for (const side of [-1, 1]) {
    let best = null;
    for (let t = 0; t < 3000; t++) {
      const x = rx(), z = rz();
      if (!ok(x, z, 0.3)) continue;
      const dl = shape.waterSd(x, z), lateral = (x - ex[0]) * bx[0] + (z - ex[2]) * bx[1], d = dEye(x, z);
      if (dl < 0.06 || dl > 0.25 || lateral * side < 0.45 || d < 1.3 || d > 2.6) continue;
      if (!best || Math.abs(d - 1.9) < Math.abs(best[3] - 1.9)) best = [x, z, 0, d];
    }
    if (best) lanterns.push([best[0], D.base + shape.floorAt(best[0], best[1]) - 0.002, best[1], 1.0]);
  }
  void L;
  return {
    meshes: [
      [merge(out), { color: '#FFFFFF', roughness: 0.38, specular: 1.2 }],
      [curtains, { color: '#FFFFFF', roughness: 0.35, clearcoat: 0.4, scatter: 0.6, doubleSided: true }],
      [merge(rocks), { color: '#FFFFFF', roughness: 0.6, clearcoat: 0.3 }],
      [merge(specks), { color: '#000000', emissive: pal.glowworm, emissiveStrength: 9, castShadow: false, receiveShadow: false }],
    ],
    lanterns,
    // a cool fill deep behind the block, where the river comes in (the closing back walls read, not a black band)
    fill: [{ type: 'point', position: [-1.45, D.base + 1.0, -1.35], color: '#6E9CC4', intensity: 1.2, radius: 2.2, size: 0.4 }],
    count: { stalactites: placed.length, straws, stalagmites: mites, columns: cols.length, rocks: rocks.length, glowworms: specks.length, lanterns: lanterns.length },
  };
}
