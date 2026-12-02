// Civilight 3D prototype — "버려진 광산" EXTENDED: the abandoned-mine BLOCK (scenes/mine.js) kept exactly as the centre
// of the same mine, which now continues past the open sides (home background, square viewport).
//
// What is the same as the block (built by createMine itself, with opts.extended hooks):
//   seed, the shape functions (floor with track bed, talus and the cave-in mound, ceiling with the collapse cavity, the
//   blasted back wall with drill-hole half barrels, quartz veins with gold), vertex colours, every timber set, board,
//   rail, sleeper, rock chunk, cart, ingot, tool, drum, the skeleton, cobwebs, the lanterns and lights, dust, the palette,
//   the materials, the tap (grit shakes loose, the lantern swings).
// What is switched off: the cut faces (skirt, bottom cap), the ground on top, the floor plane.
// What is added (all past the old border; the wall relief and every addition ramp in from zero there):
//   • the gallery runs on both ways (floor, ceiling and back wall from the same functions, the wall's blasted relief
//     returning past the old ends); a mined-out stope opens in front of it, where the camera stands; walls close it;
//   • timber sets at the block's spacing with caps, lagging and back boards (the block's timber mesh and wood painter),
//     the track continuing both ways on sleepers and a spur curving off into the stope with a rusty cart on it, props
//     holding the stope roof, spalls and rubble along the walls (the block's rock chunks), two more hanging lanterns.
//
//   import { createMineExtended } from './scenes/mine-extended.js';
//   const x = createMineExtended(engine, scene, {});
//   const cam = new E.OrbitCamera({ ...x.camera, mode: 'tilt', tiltDeg: 1.5 });
//   const vp = engine.addViewport({ element, scene, camera: cam, ...x.viewport });
//   x.onPointer(e, vp)   // a press shakes grit from the roof and swings the lantern (never consumed)
//   x.setOutline(true); x.dispose();

import * as E from '../engine.js';
import { createMine, MINE_DIMS, _mineInternal as MI } from './mine.js';
import { caveCamera, eyeOf, wedge, outlineItem, extGrid, HW, RR } from './cave-extend-kit.js';

const V = E.vec3, M4 = E.mat4;
const sm = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const cl = (x) => Math.max(0, Math.min(1, x));
const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
const rrSd = (x, z) => { const qx = Math.abs(x) - (HW - RR), qz = Math.abs(z) - (HW - RR); return Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - RR; };
const { SETS, POST_Z, CAP_Y, TRACK_Z, GAUGE, RAIL_TOP, RAIL_H, SLEEPER_TOP, WALL_Z } = MI;

/** Low in the stope at the block's yaw: the gallery fills the square at about its card scale, the roof closes the top. */
export function mineExtendedCamera({ yaw = 0.62, pitch = 0.05, distance = 3.3, fov = 52, lift = 0.78 } = {}) {
  return caveCamera({ target: [0, MINE_DIMS.base + lift, -0.05], yaw, pitch, distance, fov });
}
export const MINE_EXT_VIEWPORT = { radius: 0, exposure: 1.45 };

// gallery extents (x) and the timber sets past the old ends (the block's 0.48 spacing)
const GAL = { x0: -3.45, x1: 2.75 };
const SETS_L = [-1.5, -1.98, -2.46, -2.94, -3.42], SETS_R = [1.52, 2.0, 2.48];

/**
 * opts: everything createMine takes (seed, palette, lantern, haze, dust, …), camera (partial mineExtendedCamera args),
 *       outline (false).
 * Returns { update, onPointer, dispose, ready, stats, camera, viewport, mine, setOutline(on) }.
 */
export function createMineExtended(engine, scene, opts = {}) {
  const t0 = performance.now();
  const { X, camOpt } = makeMineExtension(opts);
  const prevFit = scene.shadow.fit;
  scene.shadow.fit = { center: [0.0, MINE_DIMS.base + 0.9, 0.6], radius: 3.6 };
  const mine = createMine(engine, scene, { ...opts, floor: false, extended: X });
  const buildMs = Math.round(performance.now() - t0);
  const base = MINE_DIMS.base, shape = mine.shape;
  const cx = HW - RR + RR * Math.SQRT1_2;
  const fl = (x, z) => base + shape.floor(x, z) + 0.006, ce = (x, z) => base + shape.ceil(x, z) - 0.006;
  const line = outlineItem(scene, (x, z) => (z > WALL_Z ? [fl(x, z), ce(x, z)] : [fl(x, z)]), {
    corners: [[cx, cx, fl(cx, cx), ce(cx, cx)], [-cx, cx, fl(-cx, cx), ce(-cx, cx)], [HW, WALL_Z + 0.02, fl(HW, WALL_Z + 0.02), ce(HW, WALL_Z + 0.02)], [-HW, WALL_Z + 0.02, fl(-HW, WALL_Z + 0.02), ce(-HW, WALL_Z + 0.02)]],
  });
  line.visible = !!opts.outline;
  const setOutline = (on) => { line.visible = !!on; scene.changed(); };
  const dispose = () => { scene.remove(line); mine.dispose(); scene.shadow.fit = prevFit; };
  const seen = new Set();
  let vertices = 0, triangles = 0;
  for (const it of mine.items) { if (seen.has(it.mesh)) continue; seen.add(it.mesh); vertices += it.mesh.positions.length / 3; triangles += it.mesh.indices.length / 3; }
  const stats = { buildMs, vertices, triangles, lights: mine.lights.length, grid: X.gridInfo, ext: X._count };
  return { update: mine.update, onPointer: mine.onPointer, dispose, ready: mine.ready, stats, camera: { ...camOpt }, viewport: MINE_EXT_VIEWPORT, mine, setOutline, X };
}

/** The extension hooks for createMine (no GPU). */
export function makeMineExtension(opts = {}) {
  const camOpt = mineExtendedCamera(opts.camera || {});
  const base = MINE_DIMS.base;
  const eye = eyeOf(camOpt), ex = [eye[0], eye[1] - base, eye[2]];
  const ya = camOpt.yaw, ax = [Math.sin(ya), Math.cos(ya)], bx = [Math.cos(ya), -Math.sin(ya)];
  const ell = (x, z, c, A, B) => {
    const px = x - c[0], pz = z - c[1];
    return (Math.hypot((px * ax[0] + pz * ax[1]) / A, (px * bx[0] + pz * bx[1]) / B) - 1) * Math.min(A, B);
  };
  // open plan: the old cube, the gallery band both ways, the stope in front (holds the camera)
  const galSd = (x, z) => Math.max(Math.abs(z - 0.25) - 0.95, Math.abs(x - (GAL.x0 + GAL.x1) / 2) - (GAL.x1 - GAL.x0) / 2);
  const openSd = (x, z) => smin(smin(rrSd(x, z) - 0.4, galSd(x, z), 0.15), ell(x, z, [ax[0] * 1.95, ax[1] * 1.95], 2.05, 1.5), 0.4);
  const out = (x, z) => Math.max(Math.abs(x) - HW, z - HW, 0);
  const neg = [-(GAL.x0 - 0.3) - HW, 0.2], pos = [GAL.x1 + 0.3 - HW, ex[2] + 0.8 - HW];
  const box = { x0: -HW - neg[0], x1: HW + pos[0], z0: -HW - neg[1], z1: HW + pos[1] };
  const inSquare = (x0, z0, x1, z1) => x1 > -HW - 1e-6 && x0 < HW + 1e-6 && z1 > -HW - 1e-6 && z0 < HW + 1e-6;
  const view = wedge(camOpt, { margin: 0.4, nearR: 1.0, always: inSquare });
  const dxw = 2.3 / 280;   // the block wall's column spacing
  let gridInfo = null;
  const X = {
    // no open side any more: the block's sky light through its cut front does not reach into a closed mine
    env: { sunIntensity: 0 },
    wallFade: (x) => (Math.abs(x) <= HW ? sm(1.15, 0.97, Math.abs(x)) : sm(1.15, 1.45, Math.abs(x))),
    wallRanges: [[box.x0, -HW, Math.round((-HW - box.x0) / dxw), false, true], [HW, box.x1, Math.round((box.x1 - HW) / dxw), true, false]],
    extendShape(shape) {
      const f0 = shape.floor, c0 = shape.ceil, o0 = shape.open, n = shape.noise;
      const close = (x, z) => cl(-(openSd(x, z) + 0.04 * n.fbm2(x * 3.1 + 1, z * 3.1 - 4, { octaves: 3 })) / 0.24);
      const ym = (f, c, x, z) => f + (c - f) * 0.5 + 0.05 * n.fbm2(x * 4 + 7, z * 4, { octaves: 2 });
      shape.floor = (x, z) => {
        const f = f0(x, z), k = close(x, z);
        if (k >= 1) return f;
        const Y = ym(f, c0(x, z), x, z);
        return Y + (f - Y) * (1 - Math.pow(1 - k, 3));
      };
      shape.ceil = (x, z) => {
        const c = c0(x, z), k = close(x, z);
        if (k >= 1) return c;
        const Y = ym(f0(x, z), c, x, z);
        return Y + (c - Y) * (1 - Math.pow(1 - k, 3));
      };
      // the open faces let in a little sky light in the block; past them it is mine all round
      shape.open = (x, z) => o0(x, z) * (1 - 0.45 * sm(0, 1.2, out(x, z)));
      shape.openness = close;
    },
    grid: () => {
      const G = extGrid({ N: MINE_DIMS.n, neg, pos, grow: 1.01, maxCell: 0.04, keep: view, diag: 'fixed' });
      gridInfo = { vertices: G.gx.length, triangles: G.I.length / 3 };
      return G;
    },
    decor: (shape, pal, seed, H) => { const r = extDecor(shape, pal, seed, H, { view, ex, box, ax, bx }); X._count = r.count; return r; },
    get gridInfo() { return gridInfo; },
  };
  return { X, camOpt };
}

// ───────────────────────────── the block's generators past the old ends ─────────────────────────────
function extDecor(shape, pal, seed, H, { ex, ax, bx }) {
  const { timberMesh, makePainters, sweep, RAIL_PROFILE, Batch, rng, chunkMesh, buildCart, rockAt } = H;
  const R = rng(seed + 9031);
  const B = new Batch();
  const { wood, rusty } = makePainters(pal);
  const D = MINE_DIMS;
  const put = (mesh, M, o = {}) => B.add(mesh, M, wood(mesh, o));
  let sd = 5000;
  const fy = (x, z) => shape.floor(x, z);
  const post = (x, z, y0, y1, o = {}) => {
    const h = y1 - y0, w = o.w ?? 0.074;
    const m = timberMesh(w, h, w * R.r(0.95, 1.08), { seed: sd++, brkTop: o.brkTop, brkBot: o.brkBot });
    const lean = o.lean ?? [R.s() * 0.02, 0];
    const M = M4.multiply(M4.translation([x, (y0 + y1) / 2, z]), M4.multiply(M4.rotX(lean[0]), M4.multiply(M4.rotZ(lean[1]), M4.rotY(R.s() * 0.06))));
    put(m, M, { seed: sd, tone: R.s() * 0.1, grey: 0.2 + 0.2 * R() });
  };
  const beamAlong = (a, b, w, hgt, o = {}) => {
    const L = V.len(V.sub(b, a));
    const m = timberMesh(w, L, hgt, { seed: sd++, brkTop: o.brkTop, brkBot: o.brkBot, checks: o.checks });
    const Y = V.norm(V.sub(b, a));
    let Xv = V.cross(Y, [0, 1, 0]); if (V.len(Xv) < 1e-3) Xv = [1, 0, 0]; Xv = V.norm(Xv);
    let Z = V.cross(Xv, Y);
    if (o.roll) { const cr = Math.cos(o.roll), sr = Math.sin(o.roll); const X2 = V.add(V.scale(Xv, cr), V.scale(Z, sr)); Z = V.cross(X2, Y); Xv = X2; }
    const basis = new Float32Array([Xv[0], Xv[1], Xv[2], 0, Y[0], Y[1], Y[2], 0, Z[0], Z[1], Z[2], 0, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2, 1]);
    put(m, basis, { seed: sd, tone: o.tone ?? R.s() * 0.1, grey: o.grey ?? 0.25 + 0.2 * R() });
  };
  const capTop = CAP_Y + 0.085;
  // ── timber sets along the continued gallery (posts, caps), lagging on the caps, boards behind the back posts ──
  const sets = [...SETS_L, ...SETS_R];
  for (const x of sets) {
    const zb = POST_Z[0], zf = POST_Z[1];
    if (fy(x, zf) > D.floor + 0.12) continue;   // still in the cave-in spill
    post(x, zb, fy(x, zb) - 0.03, CAP_Y, {});
    post(x, zf, fy(x, zf) - 0.03, CAP_Y, {});
    beamAlong([x, CAP_Y + 0.0425, zb - 0.085], [x, CAP_Y + 0.0425, zf + 0.09], 0.084, 0.085, { checks: 3 });
  }
  const runs = [[SETS_R[0], SETS[SETS.length - 1]], [SETS_R[1], SETS_R[0]], [SETS_R[2], SETS_R[1]], ...SETS_L.slice(1).map((x, i) => [SETS_L[i], x])];
  for (const [xa, xb] of runs) {
    const x0 = Math.min(xa, xb) - 0.03, x1 = Math.max(xa, xb) + 0.03;
    for (let z = POST_Z[0] - 0.05; z < POST_Z[1] + 0.06; z += 0.074) {
      if (R() < 0.2) continue;
      const y = capTop + 0.008, dz = R.s() * 0.008;
      beamAlong([x0, y, z + dz], [x1, y + R.s() * 0.004, z + dz + R.s() * 0.01], 0.064, 0.014, { roll: Math.PI / 2, grey: 0.35 + 0.2 * R() });
    }
    for (let k = 0; k < 9; k++) {
      if (R() < 0.25) continue;
      const y = D.floor + 0.06 + k * 0.072, z = POST_Z[0] - 0.045;
      beamAlong([x0 + 0.01, y, z], [x1 - 0.01, y + R.s() * 0.008, z], 0.066, 0.014, { roll: 0, grey: 0.3 + 0.2 * R() });
    }
  }
  // ── props in the stope: posts with a headboard under the roof (left and right of the view, never in its middle) ──
  const props = [];
  for (const [a, b] of [[1.95, 1.0], [2.15, -1.05], [1.25, -0.85], [2.55, 0.65]]) {
    const x = ax[0] * a + bx[0] * b, z = ax[1] * a + bx[1] * b;
    if (rrSd(x, z) < 0.25 || shape.openness(x, z) < 0.95) continue;
    const f = fy(x, z), c = shape.ceil(x, z);
    post(x, z, f - 0.03, c - 0.05, { w: 0.07 });
    beamAlong([x - 0.16, c - 0.03, z + R.s() * 0.02], [x + 0.16, c - 0.03, z + R.s() * 0.02], 0.07, 0.05, { roll: Math.PI / 2 });
    props.push([x, z, c]);
  }
  // ── track: rails on past both old ends, sleepers, and a spur curving off into the stope ──
  const rails = new Batch(), ties = new Batch();
  const rustC = E.color(pal.rust), rustD = E.color(pal.rustDark), steelC = E.color('#5C5652');
  const NZ = shape.noise;
  const railPaint = (k) => (q, n, u) => {
    const head = u > 0.025 && n[1] > 0.6 ? 1 : 0;
    let col = mix3(rustC, rustD, cl(0.5 + 0.8 * NZ.simplex3(q[0] * 40 + k, q[1] * 40, q[2] * 40)));
    col = col.map((v) => v * (0.8 + 0.35 * (0.5 + 0.5 * NZ.simplex3(q[0] * 300, q[1] * 300, q[2] * 300))));
    return mix3(col, steelC, head * cl(0.6 + 0.6 * NZ.simplex2(q[0] * 25 + k, q[2] * 25)));
  };
  const yR = RAIL_TOP - RAIL_H;
  const zb = TRACK_Z - GAUGE / 2, zf = TRACK_Z + GAUGE / 2;
  const line = (x0, x1, fn, step = 0.01) => { const pts = [], nn = Math.max(2, Math.ceil(Math.abs(x1 - x0) / step)); for (let i = 0; i <= nn; i++) pts.push(fn(x0 + (x1 - x0) * i / nn)); return pts; };
  rails.add(sweep(line(1.143, GAL.x1 - 0.1, (x) => [x, yR, zb]), RAIL_PROFILE, railPaint(11)));
  rails.add(sweep(line(1.143, GAL.x1 - 0.1, (x) => [x, yR + 0.002, zf]), RAIL_PROFILE, railPaint(12)));
  rails.add(sweep(line(GAL.x0 + 0.1, -1.4, (x) => [x, yR, zb]), RAIL_PROFILE, railPaint(13)));
  rails.add(sweep(line(GAL.x0 + 0.1, -1.4, (x) => [x, yR - 0.001, zf]), RAIL_PROFILE, railPaint(14)));
  const tie = (x, z, yaw) => {
    const m = timberMesh(0.046, 0.3, 0.024, { seed: sd++, checks: 1 });
    const yy = fy(x, z) + 0.004;
    ties.add(m, M4.multiply(M4.translation([x, yy, z]), M4.multiply(M4.rotY(yaw), M4.rotX(Math.PI / 2))), wood(m, { seed: sd, grey: 0.15, tone: -0.15, mould: 0.8 }));
  };
  for (let x = 1.19; x < GAL.x1 - 0.12; x += 0.088) tie(x + R.s() * 0.008, TRACK_Z + R.s() * 0.01, R.s() * (R() < 0.2 ? 0.14 : 0.03));
  for (let x = -1.45; x > GAL.x0 + 0.12; x -= 0.088) { if (R() < 0.08) continue; tie(x + R.s() * 0.008, TRACK_Z + R.s() * 0.01, R.s() * (R() < 0.2 ? 0.14 : 0.03)); }
  // spur: leaves the main line just past the old right end and curves out across the stope floor in front of the gallery (centre line, then rails offset by half the gauge)
  const spurC = [];
  {
    const p0 = [1.42, TRACK_Z], p1 = [1.5, 0.85], p2 = [1.3, 1.45], p3 = [0.72, 1.86];
    for (let i = 0; i <= 120; i++) {
      const t = i / 120, u = 1 - t;
      spurC.push([u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0], u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1]]);
    }
  }
  const spurRail = (side) => spurC.map(([x, z], i) => {
    const a = spurC[Math.max(0, i - 1)], b = spurC[Math.min(spurC.length - 1, i + 1)], tx = b[0] - a[0], tz = b[1] - a[1], L = Math.hypot(tx, tz) || 1;
    const nx = -tz / L, nz = tx / L, px = x + nx * side * GAUGE / 2, pz = z + nz * side * GAUGE / 2;
    return [px, Math.max(yR, fy(px, pz) + 0.016) - 0.001, pz];
  });
  rails.add(sweep(spurRail(1), RAIL_PROFILE, railPaint(15)));
  rails.add(sweep(spurRail(-1), RAIL_PROFILE, railPaint(16)));
  for (let i = 8; i < spurC.length; i += 7) {
    const [x, z] = spurC[i], a = spurC[i - 1], b = spurC[Math.min(spurC.length - 1, i + 1)];
    tie(x, z, -Math.atan2(b[1] - a[1], b[0] - a[0]) + R.s() * 0.04);
  }
  // buffer beam at the end of the spur
  { const [x, z] = spurC[spurC.length - 1]; const bm = timberMesh(0.06, 0.32, 0.06, { seed: sd++ }); ties.add(bm, M4.multiply(M4.translation([x, fy(x, z) + 0.05, z + 0.04]), M4.multiply(M4.rotY(-0.08), M4.rotZ(Math.PI / 2))), wood(bm, { seed: 9, grey: 0.3 })); }
  // ── a rusty empty cart standing on the spur ──
  const cart = buildCart(seed + 41, pal, { rust: 0.5, dents: [[0.12, 0.24, 0.155, 0.05, 0.01]] });
  const ci = 38, [cxp, czp] = spurC[ci], ca = spurC[ci - 3], cb = spurC[ci + 3];
  const cartM = M4.multiply(M4.translation([cxp, MINE_DIMS.base + Math.max(RAIL_TOP, fy(cxp, czp) + 0.016 + RAIL_H), czp]), M4.rotY(-Math.atan2(cb[1] - ca[1], cb[0] - ca[0])));
  // ── spalls and rubble along the continued walls and the stope floor (the block's rock chunks) ──
  const RB = new Batch();
  const dustC = E.color(pal.dust);
  const paint = (k) => (p, nr) => mix3(rockAt(p[0] * 1.3 + k, p[1], p[2] * 1.3, 0.8), dustC, cl(nr[1] - 0.3) * 0.45);
  const place = (x, z, r, sink = 0.35, tiltK = 0.6) => {
    const m = chunkMesh(r, R);
    const y = fy(x, z) + m.half * (1 - sink * 2);
    RB.add(m, M4.multiply(M4.translation([x, y, z]), M4.multiply(M4.rotY(R() * 6.28), M4.multiply(M4.rotX(R.s() * tiltK), M4.rotZ(R.s() * tiltK)))), paint(R() * 10));
  };
  let nr = 0;
  for (let k = 0; k < 2600 && nr < 300; k++) {
    const x = R.r(GAL.x0, GAL.x1), z = R.r(WALL_Z + 0.03, ex[2] + 0.6);
    if (rrSd(x, z) < 0.05) continue;
    if (Math.hypot(x - ex[0], z - ex[2]) < 0.5) continue;
    const o = shape.openness(x, z);
    const nearWall = z < WALL_Z + 0.16 || (o < 0.9 && o > 0.15);
    if (!nearWall && R() < (z > 1.2 ? 0.45 : 0.8)) continue;   // the stope floor in view carries its share
    if (Math.abs(z - TRACK_Z) < 0.16 && R() < 0.85) continue;
    place(x, z, 0.005 + (nearWall ? 0.03 : 0.018) * R() * R() * R() + (nearWall && R() < 0.15 ? 0.03 * R() : 0), 0.4);
    nr++;
  }
  // ── two lanterns: one hanging from a cap down the left gallery, one from a stope prop on the right ──
  const lanterns = [{ pos: [SETS_L[1], CAP_Y - 0.004, 0.1], k: 0.8, i: 1.1, radius: 1.9 }];
  if (props.length) { const p = props.find(([x, z]) => (x - ex[0]) * bx[0] + (z - ex[2]) * bx[1] > 0) || props[0]; lanterns.push({ pos: [p[0] + 0.1, p[2] - 0.08, p[1]], k: 0.7, i: 0.9, radius: 1.7 }); }
  const meshes = [
    [B.mesh(), { color: '#FFFFFF', roughness: 0.86, specular: 0.45 }],
    [rails.mesh(), { color: '#FFFFFF', roughness: 0.55, metal: 0.35 }],
    [ties.mesh(), { color: '#FFFFFF', roughness: 0.9, specular: 0.4 }],
    [RB.mesh(), { color: '#FFFFFF', roughness: 0.82 }],
    [cart.tub, { color: '#FFFFFF', roughness: 0.8, metal: 0.15, specular: 0.6 }, { matrix: cartM }],
    [cart.iron, { color: '#FFFFFF', roughness: 0.66, metal: 0.3 }, { matrix: cartM }],
  ];
  void rusty; void SLEEPER_TOP;
  return {
    meshes, lanterns,
    // a dim cool fill down the left gallery (the far sets read as a receding tunnel, not a black hole)
    fill: [{ type: 'point', position: [-2.7, MINE_DIMS.base + 0.95, 0.2], color: '#8C9CB8', intensity: 0.5, radius: 1.8, size: 0.3 }],
    count: { sets: sets.length, props: props.length, rocks: nr, lanterns: lanterns.length },
  };
}
const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
