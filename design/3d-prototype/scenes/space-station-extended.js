// Civilight 3D prototype — "우주정거장" EXTENDED: the space-station BLOCK (scenes/space-station.js) kept exactly as the
// centre of a larger station that continues outward, over a planet that fills the frame behind it (full-bleed square
// background, no sky in frame).
//
// What is the same as the block (built by createSpaceStation itself): seed, every module, the truss, the four wing
// pairs, radiators, dishes, the arm, the astronaut, nav lights, palette, materials, the space pass (planet, clouds,
// city lights, atmosphere), motion and the tap (RCS puffs, the wings slew).
// What changes: the planet is raised closer below (planetGeom), so seen from the low, looking-down camera it fills
// the whole background — no black sky, no limb in frame. The station has no block-only parts (no ground, walls, cut).
// What is added (all with the block's own builders — addModule, addPort, lattice, panelBox, foil patches, the wing pair,
// radiators, dishes, the capsule — into the same batches, so the same materials):
//   • the main truss continues outboard on both sides: a second rotary joint, more lattice bays and two more wing pairs
//     per side that turn with the block's arrays (same attitude, they slew on tap too);
//   • the module chain continues aft: a node, a long laboratory, a node with side modules, a utility module and a
//     docked cargo craft;
//   • a second (aft) truss on a pylon from the aft node: panelled centre, lattice, ORU boxes, rails, radiators, a dish
//     and two wing pairs per side (also following the arrays' attitude).
//
//   import { createSpaceStationExtended } from './scenes/space-station-extended.js';
//   const x = createSpaceStationExtended(engine, scene, {});
//   const cam = new E.OrbitCamera({ ...x.camera, mode: 'tilt', tiltDeg: 1.5 });
//   const vp = engine.addViewport({ element, scene, camera: cam, ...x.viewport });
//   x.onPointer(e, vp); x.setOutline(true); x.dispose();

import * as E from '../engine.js';
import { createSpaceStation, SPACE_STATION_DIMS, _spaceStationInternal as SI } from './space-station.js';

const V = E.vec3;
const M4 = E.mat4;
const TAU = Math.PI * 2;
const { COL, TRUSS, R_M, mulM, T } = SI;
const mul3 = (a, k) => [a[0] * k, a[1] * k, a[2] * k];

// the planet: the block's planet (radius 60) raised closer (surface 1.0 below the cube instead of 4.8), so it fills the frame behind the station
export const STATION_EXT_PLANET = { radius: 60, centre: [0, -61.0, 0], atmosphere: 61.15 };
const AFT_Z = -2.13;                    // aft node centre (hub-local z): the aft truss crosses here
const OUT_WINGS = [1.76, 2.0];          // extra wing pairs on the main truss (hub-local x, both sides)
const AFT_WINGS = [1.06, 1.3];          // wing pairs on the aft truss

// ───────────────────────────── camera ─────────────────────────────
/** OrbitCamera options: the block's yaw, looking down on the station so the planet fills everything behind it. */
export function stationExtendedCamera({ yaw = 0.62, pitch = 0.78, distance = 4.7, fov = 40, lift = 0.0, aft = 0.35 } = {}) {
  const D = SPACE_STATION_DIMS;
  return { target: [0, D.base + D.centre + lift, -aft], yaw, pitch, distance, fov, near: 0.05, far: 400, minPitch: -0.6, maxPitch: 1.4, minDistance: 2, maxDistance: 16 };
}
export const STATION_EXT_CAMERA = stationExtendedCamera();
export const STATION_EXT_VIEWPORT = { radius: 0 };

// ───────────────────────────── static structure (into the block's batches) ─────────────────────────────
function extendStation(K, seed) {
  const I = M4.identity();
  const R = (() => { let a = seed * 977 + 13; return () => { a = (a * 16807) % 2147483647; return a / 2147483647; }; })();

  // ── aft chain from the service module's aft docking ring (z ≈ -1.12) ──
  SI.addModule(K, { r: 0.13, z0: -1.125, z1: -1.38, cap0: true, cap1: true, seed: seed + 31, np: 10,
    ports: [{ th: 0, z: -1.25 }, { th: Math.PI, z: -1.25 }],
    rails: [{ th: 0.9, z0: -1.33, z1: -1.18 }, { th: -0.9, z0: -1.33, z1: -1.18 }] }, I);
  SI.addModule(K, { r: 0.142, z0: -1.38, z1: -1.98, cap0: true, cap1: true, seed: seed + 32,
    mli: [{ kind: 'gold', t0: 1.2, t1: 2.1, z0: -1.86, z1: -1.62 }, { kind: 'silver', t0: 3.6, t1: 4.6, z0: -1.75, z1: -1.48 }],
    windows: [{ th: 0.05, z: -1.55, rw: 0.017 }, { th: 0.05, z: -1.72, rw: 0.015 }, { th: -0.5, z: -1.64, rw: 0.012 }],
    rails: [{ th: 0.36, z0: -1.9, z1: -1.46 }, { th: -0.3, z0: -1.9, z1: -1.48 }, { th: 0.95, z0: -1.9, z1: -1.46 }, { th: 2.6, z0: -1.9, z1: -1.48 }] }, I);
  // equipment booms on the long module
  for (const s of [-1, 1]) {
    SI.rod(K.metal, [s * 0.13, 0, -1.68], [s * 0.2, 0, -1.68], 0.004, 8, COL.alu);
    K.metal.add(SI.panelBox(0.03, 0.02, 0.02, { r: 0.003, paint: () => COL.steel }), T([s * 0.15, 0, -1.68]));
  }
  // aft node with ports and side modules
  SI.addModule(K, { r: R_M, z0: -1.98, z1: -2.28, cap0: true, cap1: true, seed: seed + 33, np: 10,
    ports: [{ th: -Math.PI / 2, z: AFT_Z }],
    rails: [{ th: 0.85, z0: -2.22, z1: -2.04 }, { th: -0.85, z0: -2.22, z1: -2.04 }, { th: 2.4, z0: -2.22, z1: -2.04 }] }, I);
  SI.addPort(K, R_M, 0, AFT_Z, I, false);
  SI.addPort(K, R_M, Math.PI, AFT_Z, I, false);
  const SX = mulM(T([0, 0, AFT_Z]), SI.ROT_Z_TO_X), SNX = mulM(T([0, 0, AFT_Z]), SI.ROT_Z_TO_NX);
  SI.addModule(K, { r: 0.12, z0: 0.18, z1: 0.62, cap0: true, cap1: true, seed: seed + 34, np: 10, rot: 0.2,
    mli: [{ kind: 'silver', t0: 2.0, t1: 3.2, z0: 0.3, z1: 0.5 }],
    windows: [{ th: Math.PI / 2 + 0.2, z: 0.44, rw: 0.012 }],
    rails: [{ th: 1.2, z0: 0.24, z1: 0.56 }, { th: 0.3, z0: 0.24, z1: 0.56 }, { th: -0.8, z0: 0.26, z1: 0.56 }] }, SX);
  SI.addModule(K, { r: R_M, z0: 0.18, z1: 0.7, cap0: true, cap1: true, seed: seed + 35, rot: 0.1,
    mli: [{ kind: 'gold', t0: 1.3, t1: 2.25, z0: 0.32, z1: 0.52 }],
    windows: [{ th: Math.PI / 2 + 0.25, z: 0.46, rw: 0.013 }],
    rails: [{ th: 1.2, z0: 0.24, z1: 0.64 }, { th: 2.0, z0: 0.24, z1: 0.64 }, { th: 0.35, z0: 0.26, z1: 0.64 }] }, SNX);
  // an exposed pallet with experiment boxes at the end of the -x side module
  const PAL = mulM(SNX, T([0, 0, 0.79]));
  K.metal.add(SI.panelBox(0.2, 0.026, 0.16, { r: 0.003, pitch: [0.05, 0, 0.04], paint: (p, s) => s ? COL.dark : COL.steel }), PAL);
  [[-0.05, 0.03, 0.05, 0.045, 0.05, 'silver'], [0.05, 0.03, 0.045, 0.04, 0.06, 'gold'], [0.0, -0.045, 0.07, 0.03, 0.045, 'gold']].forEach(([x, z, w, h, d, kind], i) => {
    K[kind].add(SI.panelBox(w, h, d, { r: 0.004, step: 0.003, crinkle: 0.0016, seed: seed + 50 + i, paint: (p) => mul3(kind === 'gold' ? COL.gold : COL.silver, 0.85 + 0.15 * SI.NZ.simplex3(p[0] * 40, p[1] * 40, p[2] * 40)) }),
      mulM(PAL, T([x, 0.013 + h / 2, z])));
  });
  // utility module aft, a docking ring, and a docked cargo craft facing aft
  SI.addModule(K, { r: 0.142, z0: -2.28, z1: -2.76, cap0: true, cap1: true, seed: seed + 36,
    mli: [{ kind: 'silver', t0: 0.9, t1: 2.0, z0: -2.68, z1: -2.42 }, { kind: 'gold', t0: 3.9, t1: 4.9, z0: -2.62, z1: -2.38 }],
    windows: [{ th: 0.1, z: -2.5, rw: 0.012 }],
    rails: [{ th: 0.4, z0: -2.7, z1: -2.34 }, { th: 1.9, z0: -2.7, z1: -2.34 }, { th: -0.7, z0: -2.7, z1: -2.36 }] }, I);
  K.metal.add(E.lathe([[0.071, 0], [0.076, 0.002], [0.076, 0.03], [0.07, 0.032], [0.066, 0.034], [0.066, 0.04], [0.058, 0.042]], { segments: 96 }), mulM(T([0, 0, -2.79]), SI.ROT_Y_TO_NZ), COL.alu);
  {
    const K2 = {};
    for (const k in K) K2[k] = new SI.Batch();
    SI.buildCapsule(K2, 0, seed + 7);
    const M = mulM(T([0, 0, -2.835]), M4.rotY(Math.PI), M4.rotZ(0.7));
    for (const k in K2) if (!K2[k].empty) K[k].add(K2[k].mesh(), M);
  }

  // ── aft truss on a pylon from the aft node ──
  const ty = TRUSS.y, tz = AFT_Z;
  K.white.add(SI.panelBox(0.17, 0.2, 0.15, { r: 0.006, pitch: 0.05, paint: (p, s) => s ? COL.seam : mul3(COL.white, 0.84 + 0.1 * Math.sin(p[0] * 90 + p[1] * 40)) }), T([0, 0.235, tz]));
  K.metal.add(SI.panelBox(TRUSS.inner * 2, 0.152, 0.17, { r: 0.006, pitch: 0.042, paint: (p, s) => s ? COL.dark : mul3(COL.alu, 0.78 + 0.16 * Math.abs(Math.sin(Math.floor(p[0] / 0.042) * 12.9 + Math.floor(p[1] / 0.042) * 3.1))) }), T([0, ty, tz]));
  for (const s of [-1, 1]) {
    SI.lattice(K.metal, Math.min(s * TRUSS.inner, s * 1.46), Math.max(s * TRUSS.inner, s * 1.46), ty, tz, TRUSS.hw, 8);
    K.metal.add(SI.panelBox(0.04, 0.12, 0.12, { r: 0.004, step: 0.003, crinkle: 0.0014, seed: 9 + s, paint: (p) => mul3(COL.gold, 0.85 + 0.15 * SI.NZ.simplex3(p[0] * 40, p[1] * 40, p[2] * 40)) }), T([s * 1.48, ty, tz]));
    for (const x of AFT_WINGS) K.metal.add(SI.panelBox(0.07, 0.17, 0.05, { r: 0.004, pitch: 0.04, paint: (p, q) => q ? COL.dark : COL.steel }), T([s * x, ty, tz]));
    [[0.34, 0.02, 'gold'], [0.58, -0.02, 'silver'], [0.82, 0.02, 'gold']].forEach(([x, dz, kind], i) => {
      K[kind].add(SI.panelBox(0.07, 0.05, 0.05, { r: 0.004, step: 0.003, crinkle: 0.0015, seed: seed + 70 + i * 3 + s, paint: (p) => mul3(kind === 'gold' ? COL.gold : COL.silver, 0.84 + 0.16 * SI.NZ.simplex3(p[0] * 40, p[1] * 40, p[2] * 40)) }),
        T([s * x, ty + TRUSS.hw + 0.031, tz + dz]));
    });
    for (const dy of [-0.045, 0.045]) SI.rod(K.metal, [s * TRUSS.inner, ty + dy, tz + TRUSS.hw + 0.008], [s * 0.95, ty + dy, tz + TRUSS.hw + 0.008], 0.0035, 8, COL.steel, true);
    SI.rod(K.paint, [s * TRUSS.inner, ty - TRUSS.hw - 0.006, tz - 0.03], [s * 0.95, ty - TRUSS.hw - 0.006, tz - 0.03], 0.0038, 8, COL.black, true);
    // radiators: the block's radiator wing, moved to the aft truss
    const K2 = {};
    for (const k in K) K2[k] = new SI.Batch();
    SI.buildRadiator(K2, s, seed + 90 + s);
    for (const k in K2) if (!K2[k].empty) K[k].add(K2[k].mesh(), T([0, 0, tz - TRUSS.z]));
  }
  SI.buildDish(K, 0.06, T([-0.1, ty + 0.076, tz + 0.02]), 0.12, V.norm([-0.3, 1, 0.5]));
  SI.buildDish(K, 0.034, T([0.14, ty + 0.076, tz - 0.03]), 0.07, V.norm([0.5, 1, -0.2]));
  for (const [p, d, l] of [[[0.06, 0.12, -1.7], [0.4, 1, 0.1], 0.14], [[-0.1, 0.1, -2.55], [-0.5, 1, -0.2], 0.12]]) {
    const b = V.add(p, V.scale(V.norm(d), l));
    SI.rod(K.metal, p, b, 0.0016, 6, COL.alu);
    K.metal.add(E.icosphere({ radius: 0.0038, detail: 1 }), T(b), COL.alu);
  }
  return R;
}

/** Outboard continuation of the main truss on side s, in the block's alpha frame (origin at the rotary joint root). */
function outboardMesh(s) {
  const B = {};
  for (const k of ['metal', 'gold']) B[k] = new SI.Batch();
  const off = (x) => s * (x - TRUSS.sarj - 0.03);
  // second rotary joint just past the block's tip box, then lattice bays out to the new tip
  B.metal.add(E.lathe([[0, -0.03], [0.08, -0.03], [0.08, 0.03], [0, 0.03]], { segments: 64 }), mulM(T([s * 0.55, 0, 0]), SI.ROT_Y_TO_X), COL.alu);
  B.gold.add(SI.gridMesh(200, 14, true, (u, v) => { const th = u * TAU, y = -0.02 + 0.04 * v, r = 0.083 + 0.0014 * SI.crinkle3(Math.cos(th) * 0.1, y, Math.sin(th) * 0.1, 5 + s); return [r * Math.cos(th), y, r * Math.sin(th)]; },
    (u, v, p) => mul3(COL.gold, 0.85 + 0.15 * SI.NZ.simplex3(p[0] * 30, p[1] * 30, p[2] * 30)), (c) => [c[0], 0, c[2]]), mulM(T([s * 0.55, 0, 0]), SI.ROT_Y_TO_X));
  const x0 = 0.6, x1 = off(2.2) * s;
  SI.lattice(B.metal, Math.min(s * x0, s * x1), Math.max(s * x0, s * x1), 0, 0, TRUSS.hw, 6);
  for (const x of OUT_WINGS) B.metal.add(SI.panelBox(0.07, 0.17, 0.05, { r: 0.004, pitch: 0.04, paint: (p, q) => q ? COL.dark : COL.steel }), T([off(x), 0, 0]));
  B.gold.add(SI.panelBox(0.04, 0.12, 0.12, { r: 0.004, step: 0.003, crinkle: 0.0014, seed: 13 + s, paint: (p) => mul3(COL.gold, 0.85 + 0.15 * SI.NZ.simplex3(p[0] * 40, p[1] * 40, p[2] * 40)) }), T([s * (x1 + 0.02), 0, 0]));
  return { metal: B.metal.mesh(), gold: B.gold.mesh() };
}

// ───────────────────────────── createSpaceStationExtended ─────────────────────────────
/**
 * opts: seed (7), camera (partial stationExtendedCamera() args or full OrbitCamera options), planetGeom
 *       (STATION_EXT_PLANET), outline (false: a dashed outline of the block's 2.3 cube footprint at the hub's bottom),
 *       autoUpdate (true), plus the block's options (astronaut, glow, spin, stars).
 * Returns { update, onPointer, dispose, ready, stats, camera, viewport, station, setOutline(on) }.
 */
export function createSpaceStationExtended(engine, scene, opts = {}) {
  const t0 = performance.now();
  const seed = opts.seed ?? 7;
  const camOpt = opts.camera && opts.camera.target ? { ...STATION_EXT_CAMERA, ...opts.camera } : stationExtendedCamera(opts.camera || {});
  const st = createSpaceStation(engine, scene, {
    seed, astronaut: opts.astronaut, glow: opts.glow, spin: opts.spin, stars: opts.stars, autoUpdate: false,
    planetGeom: opts.planetGeom || STATION_EXT_PLANET, extend: (K) => extendStation(K, seed),
  });
  const tBlock = performance.now();
  const items = [];
  const add = (m, mat, tr) => { const it = scene.add(m, mat, tr); items.push(it); return it; };
  const P = st.parts, H = P.root;
  const outMat = { color: '#FFFFFF', roughness: 0.36, metal: 1 };
  const goldMat = { color: '#FFFFFF', roughness: 0.26, metal: 1 };
  const wingFrameMat = { color: '#FFFFFF', roughness: 0.34, metal: 1 };
  // rotating arrays: the main truss's outboard continuation and its wings, and the aft truss's wings
  const arrays = [];
  for (const s of [-1, 1]) {
    const om = outboardMesh(s);
    const root = [s * (TRUSS.sarj + 0.03), TRUSS.y, TRUSS.z];
    const outIts = [add(om.metal, { ...outMat }, { matrix: M4.identity() }), add(om.gold, { ...goldMat }, { matrix: M4.identity() })];
    arrays.push({ root, offs: OUT_WINGS.map((x) => s * (x - TRUSS.sarj - 0.03)), outIts });
    const aroot = [0, TRUSS.y, AFT_Z];
    arrays.push({ root: aroot, offs: AFT_WINGS.map((x) => s * x), outIts: [] });
  }
  for (const a of arrays) a.wings = a.offs.map(() => ({ frame: add(P.pair.frame, { ...wingFrameMat }, { matrix: M4.identity() }), cells: add(P.pair.cells, { ...P.cellMat }, { matrix: M4.identity() }) }));
  let lastA = null, lastB = null;
  const place = () => {
    const aim = P.aim();
    if (aim.alpha === lastA && aim.beta === lastB) return;
    lastA = aim.alpha; lastB = aim.beta;
    for (const a of arrays) {
      const R0 = mulM(T(V.add(H, a.root)), M4.rotX(aim.alpha));
      for (const it of a.outIts) it.matrix = R0;
      a.offs.forEach((o, i) => { const M = mulM(R0, T([o, 0, 0]), M4.rotZ(aim.beta)); a.wings[i].frame.matrix = M; a.wings[i].cells.matrix = M; });
    }
  };
  place();

  // outline: the block's 2.3 cube footprint (square, rounded) drawn at the cube's bottom plane — for orientation only
  const line = add(outlineSquare(SPACE_STATION_DIMS), { color: '#FFFFFF', emissive: '#FFF4E0', emissiveStrength: 2.4, castShadow: false, receiveShadow: false, doubleSided: true }, {});
  line.visible = !!opts.outline;
  const setOutline = (on) => { line.visible = !!on; scene.changed(); };

  const update = (t, dt) => { st.update(t, dt); place(); };
  const prevUpdate = scene.update;
  if (opts.autoUpdate !== false) scene.update = (t, dt) => { if (prevUpdate) prevUpdate(t, dt); update(t, dt); };

  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    if (opts.autoUpdate !== false) scene.update = prevUpdate || null;
    for (const it of items) scene.remove(it);
    st.dispose();
    scene.changed();
  };
  const vc = (m) => m.positions.length / 3;
  const tEnd = performance.now();
  const stats = {
    buildMs: Math.round(tEnd - t0), phases: { block: Math.round(tBlock - t0), arrays: Math.round(tEnd - tBlock) },
    vertices: st.vertexCount + items.reduce((s, it) => s + (it === line ? 0 : vc(it.mesh)), 0), blockVertices: st.vertexCount,
  };
  return { update, onPointer: st.onPointer, dispose, ready: st.ready, stats, camera: { ...camOpt }, viewport: STATION_EXT_VIEWPORT, station: st, items, setOutline };
}

/** Dashed rounded-square outline of the 2.3 cube's bottom and top edges (the block's bounds). */
function outlineSquare(D) {
  const P = [], N = [], U = [], C = [], I = [];
  const hw = D.size / 2, r = 0.24, w = 0.012;
  const straight = 2 * (hw - r), arc = (Math.PI / 2) * r, per = 4 * (straight + arc);
  const at = (s) => {
    s = ((s % per) + per) % per;
    const side = Math.floor(s / (straight + arc)); s -= side * (straight + arc);
    let lx, lz;
    if (s < straight) { lx = -(hw - r) + s; lz = hw; } else { const a = (s - straight) / r; lx = (hw - r) + Math.sin(a) * r; lz = (hw - r) + Math.cos(a) * r; }
    const ca = Math.cos(-side * Math.PI / 2), sa = Math.sin(-side * Math.PI / 2);
    return [lx * ca - lz * sa, lz * ca + lx * sa];
  };
  const nD = 52;
  for (const y of [D.base, D.base + D.size]) for (let k = 0; k < nD; k++) {
    const s0 = (k / nD) * per, s1 = s0 + (per / nD) * 0.55, b = P.length / 3;
    const a0 = at(s0), a1 = at(s1);
    // a flat dash seen from above and below (double-sided)
    const dx = a1[0] - a0[0], dz = a1[1] - a0[1], L = Math.hypot(dx, dz) || 1, nx = -dz / L * w / 2, nz = dx / L * w / 2;
    P.push(a0[0] - nx, y, a0[1] - nz, a0[0] + nx, y, a0[1] + nz, a1[0] + nx, y, a1[1] + nz, a1[0] - nx, y, a1[1] - nz);
    for (let q = 0; q < 4; q++) { N.push(0, 1, 0); U.push(0, 0); C.push(1, 1, 1); }
    I.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  const m = { positions: new Float32Array(P), normals: new Float32Array(N), uvs: new Float32Array(U), colors: new Float32Array(C), indices: new Uint32Array(I) };
  m.bounds = E.computeBounds(m.positions);
  return m;
}
