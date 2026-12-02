// Civilight 3D prototype — "수중동굴" EXTENDED: the flooded-cave BLOCK (scenes/underwater-cave.js) kept exactly as the
// centre of the same cave, which now continues past the cut faces; the camera is inside the water (home background,
// square viewport).
//
// What is the same as the block (built by createUnderwaterCave itself, with opts.extended hooks):
//   seed, the cave's plan-view shape (chamber, winding passages, junction walls, silt floor, scalloped roof, air-pocket
//   domes), the cenote shaft with its roots and the sunbeam down it, every speleothem / fallen block / branch / roof bubble /
//   the guide line / the fish of the block, the palette, the materials, the water shader (Beer-Lambert, cave darkness
//   away from the beam, caustics, volumetric beam, halocline, silt), bubbles and silt on tap.
// What is switched off: the cut faces (skirt, bottom cap), the water "walls" on them, the ground on top with its stones
//   and grass, the floor plane.
// What is added (all past the old border, held off it by a smooth penalty, so it starts from zero there):
//   • the floor and roof heightfields on one grid that is the block's inside the old square and grows outward;
//   • a low hall around the camera joined to the chamber, two more winding passages (one continuing the block's +x
//     passage) that lead off into the dark;
//   • the block's speleothem generators (dripstone stalactites, candle stalagmites, columns, soda straws, fallen blocks)
//     at the block's density, and the diver's guide line continued from its first tie-off out to the camera;
//   • the water the camera is in: a face just in front of the lens drawn with the block's water shader as a cut face,
//     so every surface is seen through the right length of water; the water box is the enlarged cave.
//
//   import { createUnderwaterCaveExtended } from './scenes/underwater-cave-extended.js';
//   const x = createUnderwaterCaveExtended(engine, scene, {});
//   const cam = new E.OrbitCamera({ ...x.camera, mode: 'tilt', tiltDeg: 1.5 });
//   const vp = engine.addViewport({ element, scene, camera: cam, ...x.viewport });
//   x.onPointer(pointerEvent, vp)   // a tap releases bubbles (and stirs silt on the floor); never consumes the press
//   x.setOutline(true); x.dispose();
//
// The grid and the lens face are built for the returned camera: keep it (mode 'tilt', ±1.5°).

import * as E from '../engine.js';
import { createUnderwaterCave, UNDERWATER_CAVE_DIMS, _underwaterCaveInternal as UI } from './underwater-cave.js';
import { caveCamera, eyeOf, wedge, outlineItem, extGrid, lensFace, HW, RR } from './cave-extend-kit.js';

const M4 = E.mat4;
const sm = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
const rrSd = (x, z) => { const qx = Math.abs(x) - (HW - RR), qz = Math.abs(z) - (HW - RR); return Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - RR; };
const { SHAFT } = UI;

/** Low and close at the block's yaw, inside the water: the chamber fills the square at about its card scale. */
export function underwaterCaveExtendedCamera({ yaw = 0.62, pitch = 0.07, distance = 3.5, fov = 52, lift = 0.85 } = {}) {
  return caveCamera({ target: [0, UNDERWATER_CAVE_DIMS.base + lift, 0], yaw, pitch, distance, fov });
}
export const UNDERWATER_CAVE_EXT_VIEWPORT = { radius: 0, exposure: 1.45 };

// extension layout (plan, block units): the hall around the camera, passages leading off
const EXT_TUNNELS = [
  { pts: [[0.25, 2.25], [-0.5, 2.62], [-1.15, 2.95], [-1.6, 3.5]], w: 0.3, floor: 0.34, ceil: 1.42 },
  { pts: [[1.45, -0.43], [2.05, -0.52], [2.6, -0.95], [2.95, -1.5]], w: 0.28, floor: 0.4, ceil: 1.5 },
];

/**
 * opts: everything createUnderwaterCave takes (seed, palette, beam, caustics, …; darkness defaults to 0.9, beam to 1.6 and
 *       absorption to 0.3 here so the longer views keep readable mid-tones), camera (partial
 *       underwaterCaveExtendedCamera args), outline (false).
 * Returns { update, onPointer, dispose, ready, stats, camera, viewport, cave, setOutline(on) }.
 */
export function createUnderwaterCaveExtended(engine, scene, opts = {}) {
  const t0 = performance.now();
  const { X, camOpt } = makeUnderwaterCaveExtension(opts);
  const prevFit = scene.shadow.fit;
  const cave = createUnderwaterCave(engine, scene, { darkness: 0.9, absorption: 0.3, beam: 1.6, ...opts, floor: false, extended: X });
  const buildMs = Math.round(performance.now() - t0);
  const base = UNDERWATER_CAVE_DIMS.base, shape = cave.shape;
  const cx = HW - RR + RR * Math.SQRT1_2;
  const fl = (x, z) => base + shape.cave(x, z).f + 0.006, ce = (x, z) => base + shape.cave(x, z).c - 0.006;
  const line = outlineItem(scene, (x, z) => { const c = shape.cave(x, z); return c.c - c.f > 0.01 ? [fl(x, z), ce(x, z)] : [fl(x, z)]; }, {
    corners: [[cx, cx, fl(cx, cx), ce(cx, cx)]],
  });
  line.visible = !!opts.outline;
  const setOutline = (on) => { line.visible = !!on; scene.changed(); };
  const dispose = () => { scene.remove(line); cave.dispose(); scene.shadow.fit = prevFit; };
  const s = cave.stats;
  const stats = { buildMs, vertices: s.vertices, triangles: s.triangles, lights: s.lights, grid: X.gridInfo, block: { stalactites: s.stalactites, stalagmites: s.stalagmites }, ext: extDecor.count };
  return { update: cave.update, onPointer: cave.onPointer, dispose, ready: cave.ready, stats, camera: { ...camOpt }, viewport: UNDERWATER_CAVE_EXT_VIEWPORT, cave, setOutline, X };
}

/** The extension hooks for createUnderwaterCave (no GPU). */
export function makeUnderwaterCaveExtension(opts = {}) {
  const camOpt = underwaterCaveExtendedCamera(opts.camera || {});
  const base = UNDERWATER_CAVE_DIMS.base;
  const eye = eyeOf(camOpt), ex = [eye[0], eye[1] - base, eye[2]];
  const ya = camOpt.yaw, ax = [Math.sin(ya), Math.cos(ya)], bx = [Math.cos(ya), -Math.sin(ya)];
  // the hall: an ellipse along the view direction that holds the camera, joined to the chamber
  const HALL = { c: [ax[0] * 1.95, ax[1] * 1.95], A: 2.15, B: 1.55 };
  const hallSd = (x, z) => {
    const px = x - HALL.c[0], pz = z - HALL.c[1];
    const u = (px * ax[0] + pz * ax[1]) / HALL.A, v = (px * bx[0] + pz * bx[1]) / HALL.B;
    return (Math.hypot(u, v) - 1) * HALL.B;
  };
  // additions only past the old square: a smooth penalty (large inside, zero from 0.55 outside)
  const penalty = (x, z) => 2.0 * (1 - sm(0.05, 0.55, rrSd(x, z)));
  const neg = [0.45, 0.45], pos = [ex[0] + 1.15 - HW, ex[2] + 1.0 - HW];
  const box = { x0: -HW - neg[0], x1: HW + pos[0], z0: -HW - neg[1], z1: HW + pos[1] };
  const inSquare = (x0, z0, x1, z1) => x1 > -HW - 1e-6 && x0 < HW + 1e-6 && z1 > -HW - 1e-6 && z0 < HW + 1e-6;
  const view = wedge(camOpt, { margin: 0.4, nearR: 1.0, always: inSquare });
  const face = lensFace(camOpt, { dist: 0.06 });
  let gridInfo = null;
  const X = {
    tunnels: EXT_TUNNELS,
    penalty,
    plan: (x, z, dc, wob) => {
      const p = penalty(x, z);
      if (p > 1.9) return dc;
      return smin(dc, hallSd(x, z) + wob + p, 0.25);
    },
    grid: () => {
      const G = extGrid({ N: UNDERWATER_CAVE_DIMS.n, neg, pos, grow: 1.012, maxCell: 0.045, keep: view });
      gridInfo = { vertices: G.gx.length, triangles: G.I.length / 3 };
      return G;
    },
    waterFace: face,
    // the camera is inside the water: views run longer than through the block's cut face, so the volumetric march
    // (sunbeam, motes, halocline) and the absorption reach further
    wgsl: (src) => src.replace('let marchL = min(pathL, 3.2);', 'let marchL = min(pathL, 6.0);').replace('let STEPS = 26;', 'let STEPS = 44;')
      .replace('pathL = min(distance(v.wp, fp), 4.0);', 'pathL = min(distance(v.wp, fp), 7.0);'),
    waterBox: { cx: (box.x0 + box.x1) / 2, cz: (box.z0 + box.z1) / 2, dims: [(box.x1 - box.x0) / 2, (box.z1 - box.z0) / 2, 0.0, 0] },
    pickBox: [[box.x0, base, box.z0], [box.x1, base + UNDERWATER_CAVE_DIMS.top, box.z1]],
    pickInside: (x, z) => x > box.x0 && x < box.x1 && z > box.z0 && z < box.z1,
    shadowFit: { center: [0.6, base + 1.1, 0.6], radius: 3.2 },
    decor: (shape, blk, pal, seed, H) => extDecor(shape, pal, seed, H, { view, ex, box }),
    get gridInfo() { return gridInfo; },
  };
  return { X, camOpt };
}

// ───────────────────────────── the block's generators past the old square ─────────────────────────────
function extDecor(shape, pal, seed, H, { view, ex, box }) {
  const D = UNDERWATER_CAVE_DIMS, nz = shape.noise, rng = E.makeNoise(seed + 9013), rnd = () => rng.rand();
  const { dripstone, columnMesh, facet, merge, buildGuideLine } = H;
  const flow = E.color(pal.flow), ochre = E.color(pal.flowOchre), rock = E.color(pal.rock), stain = E.color(pal.stain);
  const dripCol = (tint) => (p, u) => {
    const band = sm(0.55, 0.95, nz.fbm3(p[0] * 30 + tint * 7, p[1] * 70, p[2] * 30, { octaves: 2 }) * 0.5 + 0.5);
    let c = mix3(flow, ochre, band * 0.35 * (1 - u * 0.6));
    c = mix3(c, rock, 0.25 * (1 - u) * (0.5 + 0.5 * Math.sin(tint * 3)));
    return c.map((v) => v * (0.9 + 0.18 * u));
  };
  const out = [], placed = [];
  const free = (x, z, d) => placed.every(([px, pz]) => Math.hypot(px - x, pz - z) > d);
  // a spot past the old square (its own decor ends 0.08 inside it), in view, clear of the lens
  const okSpot = (x, z, margin) => rrSd(x, z) > margin + 0.02 && view(x - 0.01, z - 0.01, x + 0.01, z + 0.01)
    && Math.hypot(x - ex[0], z - ex[2]) > 0.75 && x > box.x0 + 0.1 && z > box.z0 + 0.1 && x < box.x1 - 0.1 && z < box.z1 - 0.1;
  const rx = () => box.x0 + rnd() * (box.x1 - box.x0), rz = () => box.z0 + rnd() * (box.z1 - box.z0);
  const area = (box.x1 - box.x0) * (box.z1 - box.z0) - 2.3 * 2.3;
  const K = area / (2.3 * 2.3);   // the block's counts per its own area
  // stalactites
  let tries = 0, made = 0;
  const pairs = [];
  while (made < 64 * K && tries < 30000) {
    tries++;
    const x = rx(), z = rz();
    if (!okSpot(x, z, 0.06)) continue;
    const cv = shape.cave(x, z), gap = cv.c - cv.f;
    if (cv.k < 0.4 || gap < 0.22) continue;
    if (!free(x, z, 0.055)) continue;
    const big = rnd() < 0.3;
    // never down in front of the lens: shorter where the roof is close to the camera's height
    const nearEye = sm(1.6, 0.8, Math.hypot(x - ex[0], z - ex[2]));
    const len = Math.min(gap * (big ? 0.5 : 0.3), (big ? 0.18 : 0.05) + rnd() * (big ? 0.3 : 0.14)) * (1 - 0.6 * nearEye);
    const rad = (0.012 + len * 0.12) * (0.8 + 0.5 * rnd());
    const m = dripstone(rnd, len, rad, { bend: 0.1 }, dripCol(rnd()));
    out.push(E.transformMesh(m, M4.trs([x, D.base + cv.c + 0.01, z], [Math.PI, rnd() * 6.28, 0], [1, 1, 1])));
    placed.push([x, z]); made++;
    if (rnd() < 0.36 && gap > 0.3) pairs.push([x + (rnd() - 0.5) * 0.02, z + (rnd() - 0.5) * 0.02, len]);
  }
  const nStal = made;
  // stalagmites
  const mites = [...pairs];
  tries = 0;
  while (mites.length < 30 * K && tries < 20000) {
    tries++;
    const x = rx(), z = rz();
    if (!okSpot(x, z, 0.16)) continue;
    const cv = shape.cave(x, z);
    if (cv.k < 0.55 || cv.c - cv.f < 0.3) continue;
    if (Math.hypot(x - ex[0], z - ex[2]) < 1.7 && rnd() < 0.65) continue;   // a calmer floor right below the lens (title dock)
    mites.push([x, z, 0.04 + rnd() * 0.12]);
  }
  const candle = (taper) => (u) => (1 - taper * u) * Math.pow(Math.max(0, 1 - Math.pow(u, 4)), 0.5);
  for (const [x, z, l] of mites) {
    const cv = shape.cave(x, z);
    const near = sm(1.7, 0.9, Math.hypot(x - ex[0], z - ex[2]));   // small near the lens, so they never block the view
    const len = Math.min((cv.c - cv.f) * 0.4, l * (0.6 + 0.5 * rnd()) + 0.02) * (1 - 0.6 * near);
    const rad = (0.014 + len * 0.12) * (0.85 + 0.4 * rnd());
    const m = dripstone(rnd, len, rad, { profile: candle(0.35 + 0.3 * rnd()), flare: 0.3, bend: 0.05, tipR: 0.002, bands: 0.5, flute: 0.03, drop: 0, rows: 26 }, dripCol(rnd() + 3));
    out.push(E.transformMesh(m, M4.trs([x, D.base + cv.f - 0.008, z], [0, rnd() * 6.28, 0], [1, 1, 1])));
  }
  // columns
  const colSpots = [];
  tries = 0;
  while (colSpots.length < Math.round(4 * K) && tries < 20000) {
    tries++;
    const x = rx(), z = rz();
    if (!okSpot(x, z, 0.12) || Math.hypot(x - ex[0], z - ex[2]) < 1.3) continue;
    const cv = shape.cave(x, z);
    if (cv.k < 0.7 || cv.c - cv.f > 0.75 || cv.c - cv.f < 0.28) continue;
    if (!colSpots.every(([a, b]) => Math.hypot(a - x, b - z) > 0.35)) continue;
    colSpots.push([x, z]);
  }
  for (const [x, z] of colSpots) {
    const cv = shape.cave(x, z);
    out.push(E.transformMesh(columnMesh(rnd, cv.f, cv.c, 0.03 + rnd() * 0.02, dripCol(rnd() + 6)), M4.trs([x, D.base, z], [0, rnd() * 6.28, 0], [1, 1, 1])));
    placed.push([x, z]);
  }
  // soda straws
  tries = 0; made = 0;
  while (made < 50 * K && tries < 20000) {
    tries++;
    const cx = rx(), czz = rz();
    if (!okSpot(cx, czz, 0.05)) continue;
    const c0 = shape.cave(cx, czz);
    if (c0.k < 0.5 || c0.c - c0.f < 0.3) continue;
    const n = 3 + Math.floor(rnd() * 4);
    for (let i = 0; i < n; i++) {
      const x = cx + (rnd() - 0.5) * 0.06, z = czz + (rnd() - 0.5) * 0.06;
      const cv = shape.cave(x, z);
      const len = 0.02 + rnd() * 0.09, r = 0.0026 + rnd() * 0.0012;
      const m = dripstone(rnd, len, r, { segs: 6, rows: 5, exp: 0.05, flare: 0.4, flute: 0.02, tipR: r, bend: 0.02 }, () => mix3(flow, [0.9, 0.84, 0.7], 0.4));
      out.push(E.transformMesh(m, M4.trs([x, D.base + cv.c + 0.004, z], [Math.PI, 0, 0], [1, 1, 1])));
      made++;
    }
  }
  // fallen blocks along the walls of the hall
  const blocks = [];
  tries = 0;
  let nb = 0;
  while (nb < 8 && tries < 4000) {
    tries++;
    const x = rx(), z = rz();
    if (!okSpot(x, z, 0.1)) continue;
    const cv = shape.cave(x, z);
    if (cv.k > 0.75 || cv.k < 0.3 || cv.c - cv.f < 0.15) continue;
    const r = 0.05 + 0.06 * rnd(), i = nb + 20;
    const m = E.icosphere({ radius: r, detail: 2, displace: (v) => 0.18 * nz.simplex3(v[0] * 1.7 + i * 3, v[1] * 1.7, v[2] * 1.7) });
    const P = m.positions, sx = 0.8 + 0.5 * rnd(), sy = 0.45 + 0.25 * rnd();
    for (let k = 0; k < P.length; k += 3) {
      P[k] = Math.max(-r * 0.85, Math.min(r * 0.9, P[k])) * sx;
      P[k + 1] = Math.max(-r * 0.5, Math.min(r * 0.55, P[k + 1])) * sy * 1.6;
      P[k + 2] = Math.max(-r * 0.8, Math.min(r * 0.75, P[k + 2]));
    }
    const fm = facet(m);
    E.paintMesh(fm, (p, n) => {
      let c = mix3(rock, flow, n[1] > 0.6 ? 0.15 : 0.0);
      c = mix3(c, E.color(pal.silt), Math.max(0, n[1]) * 0.55);
      return mix3(c, stain, Math.max(0, Math.min(1, nz.value2(p[0] * 90 + i, p[2] * 90) - 0.4)) * 0.4);
    });
    blocks.push(E.transformMesh(fm, M4.trs([x, D.base + cv.f + r * 0.18, z], [0.3 * (rnd() - 0.5), rnd() * 6.28, 0.3 * (rnd() - 0.5)], [1, 1, 1])));
    nb++;
  }
  void SHAFT;
  const list = [
    [merge(out), { color: '#FFFFFF', roughness: 0.45, clearcoat: 0.3, clearcoatRoughness: 0.2 }],
    [merge(blocks), { color: '#FFFFFF', roughness: 0.82 }],
  ];
  // the guide line runs on from the block's first tie-off out through the hall toward the camera (arrows to the exit)
  list.push([buildGuideLine(shape, pal, [[ex[0] - 0.55, ex[2] - 0.85], [1.25, 1.62], [0.85, 1.22], [0.6, 0.98], [0.42, 0.78]]), { color: '#FFFFFF', roughness: 0.5, castShadow: false }]);
  extDecor.count = { stalactites: nStal, stalagmites: mites.length, columns: colSpots.length };
  return list;
}
