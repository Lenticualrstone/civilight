// Civilight 3D prototype — "폐허" EXTENDED: the ruins BLOCK (scenes/ruins.js, all three kinds) kept exactly as the centre
// of a ruined city that continues outward (full-bleed square background, no block).
//
// What is the same as the block (built by createRuins itself, extended mode, same `kind` option):
//   seed, ground height and colour, the street, every building, car, lamp, pole, rubble pile, the kind's nature
//   (overgrown: trees, ivy, grass, flowers, falling leaves; flooded: the live water sim, fish, weeds, floating debris;
//   supernatural: the frozen storm debris, puddles, frozen water, the lightning bolt, rising rain), materials, shaders.
// What is switched off: the floor, the cut sides and bottom cap; flooded: the block's own water box (one sea is drawn
//   here: the block's sim inside the footprint, open water of the same look outside).
// What is added around it (with the block's own generators, inside buildCity after the block's city is complete):
//   • one ground grid aligned with the block's grid (the same height and colour functions — the street runs on);
//   • more reinforced-concrete frame buildings of the same construction (slab panels, columns, facade bays with
//     broken windows, shop shutters, balconies, roof gear), each with its own damage (torn corners, missing top floors,
//     pancaked floors): the block's street row continued left and right, a row of taller towers behind that closes the
//     view, low wrecks across the street; far buildings use coarser stone lattices;
//   • the street continued: kerbs, sidewalk tiles, lane paint, cracks, rusted cars and a bus, bent lamps, poles with
//     sagging wires (joined to the block's poles), signs, rubble piles with rebar;
//   • each kind's nature at the block's character: overgrown — trees out of rubble, lots and roofs, ivy curtains on the
//     new facades, grass in lots, kerbs and cracks, shrubs at building feet; flooded — weeds rising from the drowned
//     street, algae under drowned slabs, grass on roofs above water, more floating planks / trash / leaf rafts;
//     supernatural — torn slabs and chunks of the new buildings streaming down the same wind, more puddles with frozen
//     splash crowns and rising rain; leaves / pollen / mist / storm fragments fill the whole view.
//
//   import { createRuinsExtended } from './scenes/ruins-extended.js';
//   const x = createRuinsExtended(engine, scene, { kind: 'flooded' });
//   const cam = new E.OrbitCamera({ ...x.camera, mode: 'tilt', tiltDeg: 1.5 });
//   const vp = engine.addViewport({ element, scene, camera: cam, ...x.viewport });
//   x.onPointer(pointerEvent, vp);  x.setOutline(true);  x.dispose();

import * as E from '../engine.js';
import { createRuins, RUINS_DIMS, RUINS_ENV, RUINS_KINDS, RUINS_PALETTE, _ruinsInternal as RI } from './ruins.js';
import { cl, sm, rrSdf, axisCoords, camFrame, wedge, gridMesh, outlineRibbon, createOutline, pipeTools } from './ext-helpers.js';
import { EXT_WGSL, SEA_WGSL } from './ruins-extended-sea.js';

const V = E.vec3, M4 = E.mat4;
const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const mul3 = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const col = (h) => E.color(h);
const YAW0 = 0.62;
const HW = RUINS_DIMS.slab.width / 2, RR = RUINS_DIMS.slab.radius;
const sdfFoot = (x, z) => rrSdf(x, z, HW, HW, RR);

// ───────────────────────────── camera ─────────────────────────────
const CAM_DEFAULTS = {
  overgrown: { pitch: 0.23, distance: 5.4, lift: 0.74 },
  flooded: { pitch: 0.29, distance: 5.6, lift: 0.78 },
  supernatural: { pitch: 0.23, distance: 5.4, lift: 0.8 },
};
/** OrbitCamera options for a square viewport: the block's yaw, low and close, looking slightly down; no sky in frame. */
export function ruinsExtendedCamera({ kind = 'overgrown', fov = 32, yaw = YAW0, pitch, distance, lift, tx = -0.12, tz = -0.18 } = {}) {
  const d = CAM_DEFAULTS[kind] || CAM_DEFAULTS.overgrown;
  return { target: [tx, RUINS_DIMS.base + (lift ?? d.lift), tz], yaw, pitch: pitch ?? d.pitch, distance: distance ?? d.distance, fov, near: 0.05, far: 400,
    minPitch: -0.1, maxPitch: 1.2, minDistance: 3, maxDistance: 12 };
}
export const RUINS_EXT_VIEWPORT = { radius: 0 };

// ───────────────────────────── the outer city plan ─────────────────────────────
// Building footprints (block-local x, z). The block's own row stands at z -1.0 .. -0.3 behind the street, the wreck and
// the billboard lot at z 0.76 .. 1.04 in front. floors: storeys; type: residential tower (balconies), shop (shutters at
// street level), park (open parking decks), wreck (low, pancaked).
const PLAN = [
  // the street row continued (left / right of the block)
  { x0: -1.92, x1: -1.3, z0: -0.98, z1: -0.34, floors: 5, type: 'tower' },
  { x0: -2.78, x1: -2.06, z0: -0.9, z1: -0.32, floors: 3, type: 'shop' },
  { x0: -3.7, x1: -2.94, z0: -1.02, z1: -0.34, floors: 10, type: 'tower' },
  { x0: -4.6, x1: -3.86, z0: -0.92, z1: -0.3, floors: 4, type: 'park' },
  { x0: 1.28, x1: 1.86, z0: -0.92, z1: -0.32, floors: 3, type: 'shop' },
  { x0: 2.02, x1: 2.74, z0: -1.0, z1: -0.3, floors: 5, type: 'tower' },
  { x0: 2.9, x1: 3.5, z0: -0.86, z1: -0.34, floors: 2, type: 'shop' },
  // the row behind (taller), closing the view
  { x0: -3.3, x1: -2.5, z0: -2.15, z1: -1.3, floors: 9, type: 'tower' },
  { x0: -2.3, x1: -1.5, z0: -2.0, z1: -1.28, floors: 8, type: 'tower' },
  { x0: -1.3, x1: -0.5, z0: -2.1, z1: -1.3, floors: 10, type: 'tower' },
  { x0: -0.32, x1: 0.42, z0: -1.95, z1: -1.32, floors: 6, type: 'park' },
  { x0: 0.6, x1: 1.4, z0: -2.15, z1: -1.32, floors: 9, type: 'tower' },
  { x0: 1.58, x1: 2.3, z0: -2.0, z1: -1.3, floors: 7, type: 'tower' },
  { x0: -4.5, x1: -3.6, z0: -2.2, z1: -1.3, floors: 14, type: 'tower' },
  // the far row (only the tall ones matter: they fill the top of the frame)
  { x0: -3.0, x1: -2.1, z0: -3.5, z1: -2.6, floors: 15, type: 'tower' },
  { x0: -1.6, x1: -0.7, z0: -3.4, z1: -2.5, floors: 16, type: 'tower' },
  { x0: -0.2, x1: 0.7, z0: -3.3, z1: -2.5, floors: 14, type: 'tower' },
  { x0: -4.6, x1: -3.6, z0: -3.6, z1: -2.6, floors: 15, type: 'tower' },
  { x0: 1.1, x1: 1.9, z0: -3.4, z1: -2.6, floors: 13, type: 'tower' },
  { x0: -5.8, x1: -4.9, z0: -2.5, z1: -1.6, floors: 14, type: 'tower' },
  { x0: 2.2, x1: 3.0, z0: -2.6, z1: -1.8, floors: 12, type: 'tower' },
  { x0: -2.2, x1: -1.4, z0: -4.6, z1: -3.8, floors: 18, type: 'tower' },

  // across the street: low wrecks and rubble lots
  { x0: -1.96, x1: -1.32, z0: 0.8, z1: 1.3, floors: 3, type: 'wreck' },
  { x0: -2.9, x1: -2.12, z0: 0.82, z1: 1.36, floors: 4, type: 'tower' },
  { x0: -3.8, x1: -3.06, z0: 0.8, z1: 1.3, floors: 3, type: 'shop' },
  { x0: 1.34, x1: 1.86, z0: 0.8, z1: 1.2, floors: 2, type: 'wreck' },
  // the front (between the camera and the block, low): pancaked wrecks; rubble lots are added with the street
  { x0: -0.9, x1: -0.3, z0: 1.55, z1: 2.0, floors: 2, type: 'wreck' },
  { x0: 2.3, x1: 2.9, z0: 0.85, z1: 1.35, floors: 2, type: 'wreck' },
  { x0: -2.0, x1: -1.4, z0: 1.6, z1: 2.1, floors: 2, type: 'wreck' },
];

function inViewFn(cam, lim) {
  const { eye, fwd, right } = camFrame(cam);
  return (x, z, pad = 0) => {
    const dx = x - eye[0], dz = z - eye[2], d = Math.hypot(dx, dz);
    if (d < 1.2) return true;
    const a = Math.atan2(dx * right[0] + dz * right[1], dx * fwd[0] + dz * fwd[1]);
    return Math.abs(a) < lim + Math.atan2(pad, d);
  };
}

/** Box (x0..x1, y0..y1, z0..z1) on screen? (square viewport; margin in NDC units) */
function boxOnScreen(cam, margin = 0.08) {
  const { eye } = camFrame(cam);
  const f = V.norm(V.sub(cam.target, eye)), r = V.norm(V.cross(f, [0, 1, 0])), u = V.cross(r, f), k = Math.tan((cam.fov * Math.PI) / 360);
  return (x0, x1, y0, y1, z0, z1) => {
    let l = 0, rt = 0, b = 0, t = 0, n = 0;
    for (const x of [x0, x1]) for (const y of [y0, y1]) for (const z of [z0, z1]) {
      const d = [x - eye[0], y - eye[1], z - eye[2]], zz = V.dot(d, f);
      if (zz < 0.05) { n++; continue; }
      const px = V.dot(d, r) / (zz * k), py = V.dot(d, u) / (zz * k);
      if (px < -1 - margin) l++; if (px > 1 + margin) rt++; if (py < -1 - margin) b++; if (py > 1 + margin) t++;
    }
    const c = 8 - n;
    if (c === 0) return false;
    return !((l === c && n === 0) || (rt === c && n === 0) || (b === c && n === 0) || (t === c && n === 0));
  };
}

/** The outer city, built inside buildCity (api: its own pieces; see ruins.js). Returns a record for the nature pass. */
function makeOuterCity(cam, lim, seed, o) {
  const rec = { buildings: [], tops: [], lots: [], poles: [], cars: [] };
  const fn = (A) => {
    const { R, H, G, STORM, OVER, FLOOD, block, frame, place, lamp, signM, trafficLight, tubeInto, boxInto, rubble, gust, motion, floatPiece, B, pal, tintOf, painter, rebar } = A;
    const { STREET, WALKS, lvlOf, WIND, vehicleMesh, stoneMesh, Batch } = { ...RI, vehicleMesh: RI.vehicleMesh, stoneMesh: RI.stoneMesh };
    const inView = inViewFn(cam, lim), onScreen = boxOnScreen(cam);
    const { eye } = camFrame(cam);
    const dEye = (x, z) => Math.hypot(x - eye[0], z - eye[2]);
    const outside = (x, z, m = 0.02) => sdfFoot(x, z) > m;
    const inBld = (x, z, m = 0.015) => PLAN.some((b) => x > b.x0 - m && x < b.x1 + m && z > b.z0 - m && z < b.z1 + m);
    const blocks = [];

    // ── buildings ──
    for (const P of PLAN) {
      const cx = (P.x0 + P.x1) / 2, cz = (P.z0 + P.z1) / 2, rad = Math.hypot(P.x1 - P.x0, P.z1 - P.z0) / 2;
      const fhG = P.type === 'park' ? 0.115 : 0.15;
      if (!onScreen(P.x0, P.x1, G, G + P.floors * fhG + 0.1, P.z0, P.z1)) continue;
      const d = dEye(cx, cz);
      A.setSeg(d < 4.5 ? 1.25 : d < 6.5 ? 2.0 : 3.0);
      A.setLite(d > 7.6 ? 2 : d > (o.liteFrom ?? 3.8));
      const nx = Math.max(2, Math.round((P.x1 - P.x0) / 0.165)), nz = Math.max(2, Math.round((P.z1 - P.z0) / 0.165));
      const fh = P.type === 'park' ? 0.115 : P.type === 'shop' ? 0.15 : 0.14 + 0.02 * R();
      const mat = P.type === 'wreck' ? 'wreck' : P.type === 'park' ? 'park' : P.type === 'shop' ? 'shop' : R() < 0.6 ? 'tower' : 'concrete';
      const S = { x0: P.x0, x1: P.x1, z0: P.z0, z1: P.z1, nx, nz, floors: P.floors, fh, mat, cs: P.type === 'park' ? 0.026 : 0.024 };
      const L = (f) => lvlOf(S, f);
      // damage: a torn corner (stepped down toward the corner), lost top floors, or (low wrecks) pancaked floors
      const r = R(), scx = R() < 0.5 ? S.x0 : S.x1, scz = R() < 0.5 ? S.z0 : S.z1;
      const wx = (S.x1 - S.x0) * (0.35 + 0.3 * R()), wz = (S.z1 - S.z0) * (0.35 + 0.3 * R());
      const f0 = Math.max(1, Math.floor(P.floors * (0.35 + 0.4 * R())));
      if (P.type === 'wreck') {
        S.pancake = true;
        const side = R() < 0.5 ? 1 : -1, mid = cx + side * (S.x1 - S.x0) * 0.1;
        S.removed = (x, y, z) => (side * (x - mid) > 0 && y > L(1) + 0.004) || (side * (x - mid) > 0.12 && y > L(0) + 0.05);
      } else if (r < 0.55) {
        S.removed = (x, y, z) => {
          const u = Math.max(Math.abs(x - scx) / wx, Math.abs(z - scz) / wz);
          return u < 1 && y > L(f0) + u * (P.floors - f0) * fh * 0.8;
        };
      } else if (r < 0.85) {
        const keep = Math.max(2, P.floors - 1 - Math.floor(R() * 3));
        S.removed = (x, y, z) => y > L(keep) + 0.01 && (Math.abs(x - scx) < (S.x1 - S.x0) * 0.75 || Math.abs(z - scz) < (S.z1 - S.z0) * 0.4);
      }
      const streetSide = cz < STREET.z0 ? 'S' : 'N';
      const ivy = () => (R() < 0.7 ? [[R() * 0.3, 0.35 + R() * 0.5]] : null);
      const res = P.type === 'tower', open = P.type === 'park';
      const sides = ['S', 'E', 'N', 'W'];
      S.faces = sides.map((side) => ({
        side,
        type: open ? () => 'open' : side === streetSide ? (f) => (f === 0 ? (P.type === 'shop' || R() < 0.5 ? 'shop' : 'lobby') : 'window') : (f) => (f === 0 && R() < 0.5 ? 'blank' : R() < 0.15 ? 'blank' : 'window'),
        balcony: res && (side === streetSide || side === 'E') && d < 6,
        ivy: ivy(),
      }));
      // facades that face away from the camera are never seen: skip them (they cost most of the vertices)
      const seen = { S: eye[2] > S.z1, N: eye[2] < S.z0, E: eye[0] > S.x1, W: eye[0] < S.x0 };
      S.faces = S.faces.filter((f) => seen[f.side] || d < 2.5);
      S.seen = seen;   // lite (far) buildings keep the slabs / columns of the seen sides only
      S.roof = [];
      const nr = P.floors > 6 ? 3 : 2;
      for (let k = 0; k < nr; k++) S.roof.push({ type: ['stair', 'tank', 'ac', 'ac'][Math.floor(R() * 4)], at: [S.x0 + 0.08 + R() * (S.x1 - S.x0 - 0.16), S.z0 + 0.08 + R() * (S.z1 - S.z0 - 0.16)], fly: R() < 0.6 });
      const v0 = B.stone.n + B.metal.n + B.glass.n;
      const b = frame(S);
      blocks.push({ S, b, d });
      rec.buildings.push({ S, top: L(P.floors), removed: S.removed || (() => false), type: P.type, d, verts: B.stone.n + B.metal.n + B.glass.n - v0 });
      // rubble at the foot of the damage
      if (S.removed && P.type !== 'wreck') A.piles.push({ x: Math.max(S.x0 - 0.05, Math.min(S.x1 + 0.05, scx)), z: Math.max(S.z0 - 0.05, Math.min(S.z1 + 0.05, scz)), r: 0.12, h: 0.05, n: STORM ? 8 : d < 5 ? 22 : 10, mat, rebar: d < 5 });
      if (P.type === 'wreck') A.piles.push({ x: cx, z: cz + 0.15, r: 0.14, h: 0.06, n: STORM ? 10 : 26, mat, rebar: true });
    }
    A.setSeg(1.3); A.setLite(false);

    // ── street: kerbs, sidewalk tiles, lane paint, cracks ──
    const xr = o.streetReach ?? 5.5;
    for (const zk of [STREET.z0 - 0.011, STREET.z1 + 0.011]) for (let x = -xr; x < xr; x += 0.1) {
      const cx = x + 0.05;
      if (!outside(cx, zk, 0.06) || !inView(cx, zk, 0.1) || dEye(cx, zk) > 7.5) continue;
      const knock = R() < 0.06;
      block(0.097, 0.03, 0.022, [cx, G + 0.001 + (knock ? 0.008 : 0), zk + (knock ? R.s() * 0.01 : 0)], [knock ? R.s() * 0.2 : R.s() * 0.01, R.s() * (knock ? 0.3 : 0.01), 0], { mat: 'kerb', seg: 0.05, chip: 0.005, streak: 0.2, spall: 0.5 });
    }
    const tileS = 0.048;
    for (const [z0, z1] of WALKS) for (let z = z0; z < z1 - 0.01; z += tileS) {
      for (let x = -3.2 + ((z / tileS) % 2 ? tileS / 2 : 0); x < 3.2; x += tileS) {
        const cx = x + tileS / 2, cz = Math.min(z + tileS / 2, z1 - 0.012);
        if (!outside(cx, cz, 0.03) || inBld(cx, cz) || !inView(cx, cz, 0.05) || dEye(cx, cz) > 4.8) continue;
        if (R() < (OVER ? 0.08 : 0.04)) continue;
        const g = H(cx, cz), heave = R() < (OVER ? 0.1 : 0.04) ? R.r(0.05, 0.16) : 0;
        if (STORM && R() < 0.035) { block(tileS - 0.004, 0.012, tileS - 0.004, [cx, g + 0.006, cz], [0, 0, 0], { mat: 'walk', seg: 0.05, float: gust(R.r(0.1, 0.7), 0.05) }); continue; }
        block(tileS - R.r(0.003, 0.005), 0.012, tileS - R.r(0.003, 0.005), [cx, g + 0.006 + heave * 0.06, cz], [R.s() * (0.008 + heave), R.s() * 0.02, R.s() * (0.008 + heave)], { mat: 'walk', seg: 0.05, chip: 0.003, amp: 0.0005, moss: R.r(0.2, 0.6), streak: 0.1, noSolid: true });
        A.paved.push([cx, cz, tileS / 2, tileS / 2]);
      }
    }
    const paintC = col(pal.paint), lineC = col(pal.line), asphC = col(pal.asphalt);
    const decal = (x0, z0, x1, z1, c, wear = 0.4) => {
      const along = Math.abs(x1 - x0) >= Math.abs(z1 - z0), Ln = along ? x1 - x0 : z1 - z0, k = Math.max(1, Math.round(Math.abs(Ln) / 0.02));
      for (let i = 0; i < k; i++) {
        if (R() < wear * 0.25) continue;
        const a = i / k, b = (i + 1) / k;
        const q = along ? [[x0 + Ln * a, z0], [x0 + Ln * b, z0], [x0 + Ln * b, z1], [x0 + Ln * a, z1]] : [[x0, z0 + Ln * a], [x1, z0 + Ln * a], [x1, z0 + Ln * b], [x0, z0 + Ln * b]];
        if (q.some(([x, z]) => !outside(x, z, 0.0) || !inView(x, z, 0.05))) continue;
        const cc = mix3(c, asphC, wear * R() * 0.8);
        const ids = q.map(([x, z]) => B.paint.vert([x, H(x, z) + 0.0016, z], [0, 1, 0], [0, 0], cc));
        B.paint.tri(ids[0], ids[2], ids[1]); B.paint.tri(ids[0], ids[3], ids[2]);
      }
    };
    for (const zc of [STREET.zc - 0.008, STREET.zc + 0.008]) { decal(-xr, zc - 0.003, -1.1, zc + 0.003, lineC, 0.5); decal(1.1, zc - 0.003, xr, zc + 0.003, lineC, 0.5); }
    for (const ze of [STREET.z0 + 0.025, STREET.z1 - 0.025]) { decal(-xr, ze - 0.004, -1.1, ze + 0.004, paintC, 0.6); decal(1.1, ze - 0.004, xr, ze + 0.004, paintC, 0.6); }
    for (let z = STREET.z0 + 0.045; z < STREET.z1 - 0.05; z += 0.052) { decal(-2.05, z, -1.93, z + 0.026, paintC, 0.45); decal(1.95, z, 2.07, z + 0.026, paintC, 0.45); }
    const crackC = mul3(asphC, 0.32);
    for (let k = 0; k < 90; k++) {
      let x = R.r(-xr, xr), z = R.r(STREET.z0 + 0.02, STREET.z1 - 0.02), a = R() < 0.6 ? R.s() * 0.6 : Math.PI / 2 + R.s() * 0.5;
      if (!outside(x, z, 0.03) || !inView(x, z, 0.1) || dEye(x, z) > 6) continue;
      const Lc = R.r(0.08, 0.4), w0 = R.r(0.0015, 0.0035), pts = [];
      for (let dd = 0; dd < Lc; dd += 0.008) {
        a += R.s() * 0.7; x += Math.cos(a) * 0.008; z += Math.sin(a) * 0.008;
        if (z < STREET.z0 + 0.005 || z > STREET.z1 - 0.005 || !outside(x, z, 0.03)) break;
        pts.push([x, z, dd / Lc]);
      }
      if (pts.length < 3) continue;
      A.cracks.push(pts);
      const b0 = B.paint.n;
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i], q = pts[Math.min(pts.length - 1, i + 1)], oo = pts[Math.max(0, i - 1)];
        const ddx = q[0] - oo[0], ddz = q[1] - oo[1], l = Math.hypot(ddx, ddz) || 1, nx = -ddz / l, nz = ddx / l, w = w0 * (1 - 0.7 * Math.abs(p[2] - 0.4));
        for (const sg of [-1, 1]) { const x2 = p[0] + nx * w * sg, z2 = p[1] + nz * w * sg; B.paint.vert([x2, H(x2, z2) + 0.0019, z2], [0, 1, 0], [0, 0], crackC); }
      }
      for (let i = 0; i < pts.length - 1; i++) { const a2 = b0 + i * 2; B.paint.tri(a2, a2 + 3, a2 + 1); B.paint.tri(a2, a2 + 2, a2 + 3); }
    }

    // ── vehicles (cars in the lanes and on the lots, one bus), lamps, poles with wires, signs ──
    const hexes = ['#7E2E26', '#2E4A6A', '#4E6A4A', '#8C8A80', '#B0A27A', '#5A5E62', '#6E3A5A', '#A8A49A'];
    const cars = [[-1.45, 0.22, 0.05], [-1.9, 0.45, 3.2], [-2.7, 0.2, 0.3], [-3.3, 0.44, 2.9], [1.5, 0.24, -0.2], [2.25, 0.43, 3.05], [2.95, 0.2, 0.1],
      [-2.45, 0.66, 1.5], [1.62, 1.02, 0.7], [-1.6, -0.2, 1.3], [-4.1, 0.25, 0.2], [0.75, 1.45, 2.4], [-0.55, 2.35, 0.9], [1.6, 2.3, 2.0]];
    cars.forEach(([x, z, yaw], k) => {
      if (!inView(x, z, 0.15) || !outside(x, z, 0.12)) return;
      const m = vehicleMesh(R, hexes[k % hexes.length], pal.rust);
      rec.cars.push({ x, z, yaw });
      place(m, [x, H(x, z) - 0.002, z], [R.s() * 0.02, yaw, R.s() * 0.03], 'car', STORM && R() < 0.5 ? gust(R.r(0.2, 0.7), 0.12) : null, [0.1, 0.044, 0.08]);
    });
    if (inView(-2.3, 0.33, 0.3)) {
      const m = vehicleMesh(R, '#3E6A8A', pal.rust, true);
      place(m, [-2.3, H(-2.3, 0.3) - 0.003, 0.3], STORM ? [0.3, 0.2, -0.15] : [0, 0.12, 0.02], 'car', STORM ? { lift: [0.05, 0.08, -0.01], turn: [0, 0, 0] } : null, [0.21, 0.05, 0.12]);
    }
    for (let x = -4.6; x < 4.2; x += 0.9) for (const [z, yaw] of [[0.07, -Math.PI / 2], [0.59, Math.PI / 2]]) {
      const xx = x + (z > 0.3 ? 0.45 : 0);
      if (!outside(xx, z, 0.08) || !inView(xx, z, 0.3) || dEye(xx, z) > 7.5) continue;
      const bend = R() < 0.3 ? R.r(0.2, 1.2) : R.r(0, 0.1);
      place(lamp(bend, R.r(0.004, 0.12)), [xx, H(xx, z) + 0.012, z], [0, yaw, 0], 'metal', STORM && R() < 0.5 ? gust(R.r(0.2, 0.7), 0.1) : null);
    }
    // poles at the block's spacing on the north walk, wired to the block's own end poles (x -0.82 and 0.62)
    const poleT = (x, z, lean) => {
      const g = H(x, z), h = 0.4, woodT = mul3(col(pal.wood), R.r(0.8, 1.1)), pb = new Batch();
      tubeInto(pb, [[0, 0, 0], [0, h * 0.5, 0], [0, h, 0]], 0.0075, woodT, 0.1, 8);
      boxInto(pb, 0.008, 0.008, 0.1, [0, h - 0.02, 0], [0, 0, 0], woodT, 0.1);
      for (const s of [-0.04, 0.04]) pb.add(E.lathe([[0, 0], [0.003, 0], [0.003, 0.009], [0, 0.009]], { segments: 8 }), M4.trs([0, h - 0.016, s]), () => col('#8C8C86'));
      const m = pb.mesh();
      B.wood.add(m, M4.trs([x, g, z], [lean, 0, 0]), (p, n, i) => A.recolor([m.colors[i * 3], m.colors[i * 3 + 1], m.colors[i * 3 + 2]], p));
      A.solid(x, z, 0.008, 0.008, 0, g, g + h);
      const top = [x, g + h * Math.cos(lean), z + h * Math.sin(lean)];
      return { arm: (s) => [top[0], top[1] - 0.02 * Math.cos(lean) - s * Math.sin(lean) + 0.009, top[2] + s * Math.cos(lean) - 0.02 * Math.sin(lean)] };
    };
    const blockPole = (x) => ({ arm: (s) => [x, H(x, -0.2) + 0.4 - 0.02 + 0.009, -0.2 + s] });
    const wireT = col('#1C1C1C');
    const wire = (a, b, snapped) => {
      for (const s of [-0.04, 0.04]) {
        const p0 = a.arm(s), p1 = b.arm(s), pts = [];
        for (let i = 0; i <= 16; i++) {
          const u = i / 16;
          if (snapped && s > 0) { if (u > 0.55) break; pts.push([p0[0] + (p1[0] - p0[0]) * u * 0.6, p0[1] - u * u * 0.9 * (p0[1] - G), p0[2] + u * 0.12]); continue; }
          pts.push([p0[0] + (p1[0] - p0[0]) * u, p0[1] + (p1[1] - p0[1]) * u - 0.045 * 4 * u * (1 - u), p0[2] + (p1[2] - p0[2]) * u]);
        }
        tubeInto(B.metal, pts, 0.0011, wireT, 0, 4);
      }
    };
    for (const dir of [-1, 1]) {
      let prev = blockPole(dir < 0 ? -0.82 : 0.62);
      for (let k = 1; k <= 5; k++) {
        const x = (dir < 0 ? -0.82 : 0.62) + dir * 0.7 * k;
        if (!inView(x, -0.2, 0.4) || dEye(x, -0.2) > 7.5 || inBld(x, -0.2, 0.02)) { prev = null; continue; }
        if (STORM && R() < 0.3) { prev = null; continue; }
        const p = poleT(x, -0.2, R() < 0.2 ? R.s() * 0.25 : 0);
        if (prev) wire(prev, p, !STORM && R() < 0.2);
        prev = p;
        rec.poles.push([x, -0.2]);
      }
    }
    for (const [x, z, shape, hex] of [[-1.5, 0.645, 'round', '#A2443A'], [1.7, 0.06, 'diamond', '#C8A23A'], [-3.0, 0.06, 'rect', '#2F5E8E'], [2.6, 0.645, 'round', '#A2443A']]) {
      if (!inView(x, z, 0.2)) continue;
      place(signM(shape, hex, R.r(0, 0.3)), [x, H(x, z) + 0.012, z], [0, R() * 0.6 - 0.3, 0], 'metal', STORM ? gust(R.r(0.3, 0.6), 0.15) : null);
    }
    if (inView(-1.95, 0.64, 0.3)) place(trafficLight(), [-1.95, H(-1.95, 0.64) + 0.012, 0.64], [0, Math.PI / 2, 0], 'metal', null);

    // ── rubble lots (the block's wreck lot / pile rule) ──
    for (const [x, z, r, n] of [[1.62, 0.95, 0.16, 34], [-1.62, 0.2 - 0.62, 0.1, 18], [2.4, 0.95, 0.14, 26], [-3.4, 1.05, 0.15, 30], [0.0, -1.18, 0.12, 20], [-1.15, -1.2, 0.1, 16],
      [0.3, 1.55, 0.18, 30], [1.25, 1.55, 0.14, 24], [-0.1, 2.3, 0.2, 26], [1.9, 1.9, 0.16, 22], [-1.1, 1.75, 0.12, 18]]) {
      if (!inView(x, z, 0.2) || !outside(x, z, r)) continue;
      A.piles.push({ x, z, r, h: 0.06, n: STORM ? Math.round(n * 0.35) : n, mat: ['wreck', 'tower', 'park', 'concrete'][Math.floor(R() * 4)], rebar: true });
      rec.lots.push([x, z, r]);
    }
    for (const p of A.piles.slice(A.pilesFrom)) rubble(p);

    // ── storm: chunks and sheets torn from the new buildings, streaming down the one wind ──
    if (STORM) {
      const srcs = blocks.filter((q) => q.S.removed && q.d < 7).map((q) => [(q.S.x0 + q.S.x1) / 2, lvlOf(q.S, q.S.floors) - 0.1, (q.S.z0 + q.S.z1) / 2]);
      for (let k = 0; k < 160 && srcs.length; k++) {
        const so = srcs[k % srcs.length], dist = Math.pow(R(), 0.8) * 1.6, side = [-WIND[2], 0, WIND[0]], spread = 0.06 + 0.3 * dist;
        const pos = V.add(V.add(so, V.scale(WIND, dist)), V.add(V.scale(side, R.s() * spread), [0, R.s() * spread * 0.6 + dist * 0.05, 0]));
        if (sdfFoot(pos[0], pos[2]) < 0.05 || pos[1] < G + 0.08 || !inView(pos[0], pos[2], 0.2)) continue;
        const slabby = R() < 0.25, s = slabby ? R.r(0.05, 0.11) : R.r(0.014, 0.05);
        const mat = ['tower', 'wreck', 'park', 'shop', 'concrete'][k % 5];
        const m = stoneMesh(s * R.r(0.9, 1.5), slabby ? 0.013 : s * R.r(0.5, 0.9), s * R.r(0.7, 1.2), { seed: R() * 999, seg: 0.05, chip: 0.008, r: 0.003, cut: R() < 0.7 ? [R.s(), R.s(), R.s(), s * 0.15] : null });
        if (slabby && R() < 0.6) {
          const Bt = new Batch(), tint = tintOf(mat);
          Bt.add(m, null, (p, n) => painter(V.add(p, pos), n, tint));
          rebar(Bt, [s * 0.4, 0, 0], V.norm([1, R.s() * 0.4, R.s() * 0.4]), 2 + Math.floor(R() * 3), 0.04, s * 0.3);
          A.floaters.push({ mesh: Bt.mesh(), mat: 'stone', pos, rot: [R.s() * 3, R.s() * 3, R.s() * 3], ...motion() });
        } else floatPiece(m, pos, [R.s() * 3, R.s() * 3, R.s() * 3], tintOf(mat), { lift: [0, 0, 0], turn: [0, 0, 0] });
      }
      const rustC = col(pal.rust);
      for (let k = 0; k < 30 && srcs.length; k++) {
        const m = stoneMesh(R.r(0.04, 0.09), 0.0018, R.r(0.03, 0.06), { r: 0.0006, seg: 0.012, amp: 0.0002, chip: 0.001, seed: 40 + k });
        const bendA = R.s() * 30, t = mix3(tintOf('metal'), rustC, R.r(0.1, 0.8));
        RI.warp(m, ([x, y, z]) => [x, y + 0.012 * Math.sin(x * bendA) + 0.008 * Math.sin(z * 40 + k), z]);
        const C = m.colors; for (let i = 0; i < C.length; i += 3) { const c = A.rustify([m.positions[i], m.positions[i + 1], m.positions[i + 2]], t, 0.6); C[i] = c[0]; C[i + 1] = c[1]; C[i + 2] = c[2]; }
        const so = srcs[k % srcs.length];
        const pos = V.add(so, gust(R.r(0.2, 1.4), 0.0).lift);
        if (sdfFoot(pos[0], pos[2]) < 0.05) continue;
        A.floaters.push({ mesh: m, mat: 'metal', pos, rot: [R.s() * 3, R.s() * 3, R.s() * 3], ...motion() });
      }
    }
    void FLOOD;
  };
  return { fn, rec };
}

// ───────────────────────────── each kind's nature outside ─────────────────────────────
function makeOuterBuild(kind, cam, lim, seed, rec, o) {
  return (geo) => {
    const city = geo.city, outer = city.outer;
    if (!outer) return null;
    const R = RI.rng(seed + 5150);
    const base = RUINS_DIMS.base, G = RUINS_DIMS.ground, Lv = RUINS_DIMS.level;
    const ground = geo.ground, H = ground.raw, pal = geo.pal;
    const inView = inViewFn(cam, lim);
    const { eye } = camFrame(cam);
    const dEye = (x, z) => Math.hypot(x - eye[0], z - eye[2]);
    const W = (p) => [p[0], p[1] + base, p[2]];
    // occupancy / top heights of the outer solids (a coarse raster over the visible area)
    const solids = outer.solids;
    const cellS = 0.03, ox = -6, oz = -5, NXr = 400, NZr = 360, topMap = new Float32Array(NXr * NZr).fill(-1);
    for (const s of solids) {
      const c = Math.cos(s.yaw), sn = Math.sin(s.yaw), ex = Math.abs(c) * s.hx + Math.abs(sn) * s.hz, ez = Math.abs(sn) * s.hx + Math.abs(c) * s.hz;
      const i0 = Math.max(0, Math.floor((s.x - ex - ox) / cellS)), i1 = Math.min(NXr - 1, Math.floor((s.x + ex - ox) / cellS));
      const j0 = Math.max(0, Math.floor((s.z - ez - oz) / cellS)), j1 = Math.min(NZr - 1, Math.floor((s.z + ez - oz) / cellS));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const k = j * NXr + i; if (s.top > topMap[k]) topMap[k] = s.top; }
    }
    const topAt = (x, z) => { const i = Math.floor((x - ox) / cellS), j = Math.floor((z - oz) / cellS); return i < 0 || j < 0 || i >= NXr || j >= NZr ? -1 : topMap[j * NXr + i]; };
    const occupied = (x, z) => topAt(x, z) > H(x, z) + 0.002;
    const inBld = (x, z, m = 0.02) => PLAN.some((b) => x > b.x0 - m && x < b.x1 + m && z > b.z0 - m && z < b.z1 + m);
    const free = (x, z) => sdfFoot(x, z) > 0.015 && !occupied(x, z) && !inBld(x, z);
    const out = { F: new RI.Batch(), Fs: new RI.Batch(), bark: new RI.Batch(), puddles: new RI.Batch(), water: new RI.Batch(), floaters: [] };
    const c = {}; for (const k in pal) if (typeof pal[k] === 'string' && pal[k][0] === '#') c[k] = col(pal[k]);

    if (kind === 'overgrown') {
      const { F, Fs, bark } = out;
      const leafCols = [col('#3F6526'), col('#56782D'), col('#6C8A34'), col('#4A6E2A'), col('#7E963E')];
      const ivyCols = [col('#2F5222'), col('#3E6128'), col('#4D7030'), col('#355A26')];
      const barkPaint = (p, n) => {
        const v = 0.8 + 0.25 * RI.NZ.simplex3(p[0] * 60, p[1] * 200, p[2] * 60);
        return mix3(mul3(mix3(c.bark, c.barkDark, cl(0.5 - RI.NZ.simplex3(p[0] * 30, p[1] * 30, p[2] * 30))), v), c.moss, sm(0.2, 0.9, n[1]) * 0.6);
      };
      const surf = (x, z) => Math.max(H(x, z), topAt(x, z));
      // trees: out of the rubble lots and piles, the lots between buildings, torn floors and roofs
      const trees = [];
      for (const [x, z] of rec.lots) trees.push({ root: [x, 0, z], big: true });
      for (const p of outer.piles) if (R() < 0.45 && inView(p.x, p.z, 0.4)) trees.push({ root: [p.x + R.s() * 0.05, 0, p.z + R.s() * 0.05], big: R() < 0.6 });
      for (const b of rec.buildings) {
        if (b.d > 7 || R() < 0.35) continue;
        const S = b.S, x = S.x0 + 0.1 + R() * (S.x1 - S.x0 - 0.2), z = S.z0 + 0.1 + R() * (S.z1 - S.z0 - 0.2);
        trees.push({ root: [x, 0, z], big: false, roof: true });
      }
      for (let k = 0; k < 40; k++) {   // street trees gone wild on the walks and lots
        const x = R.r(-4.5, 3.6), z = R() < 0.5 ? R.r(-0.28, 0.05) : R.r(0.62, 1.4);
        if (!free(x, z) || !inView(x, z, 0.4) || dEye(x, z) < 2.2 || R() < 0.4) continue;
        trees.push({ root: [x, 0, z], big: R() < 0.5 });
      }
      let nTree = 0;
      for (const t of trees) {
        const [x, , z] = t.root;
        if (sdfFoot(x, z) < 0.25 || !inView(x, z, 0.5) || nTree >= (o.maxTrees ?? 12)) continue;
        // in front of the block between it and the camera, only small growth
        const d = dEye(x, z);
        if (d < 3.4 && sdfFoot(x, z) < 1.2) continue;
        nTree++;
        t.root[1] = surf(x, z) - 0.006;
        const crown = t.big ? R.r(0.85, 1.15) : R.r(0.5, 0.75);
        const spec = t.big ? { len: 0.3, radius: 0.028, depth: d < 5.5 ? 4 : 3, split: 3, roots: 8, rootLen: 0.28 } : { len: 0.13, radius: 0.014, depth: 3, split: 2, roots: 5, rootLen: 0.16 };
        const tips = RI.growTree(bark, null, R, { up: 0.15, spread: 1.05, root: t.root, dir: [R.s() * 0.3, 1, R.s() * 0.3], crown, ...spec }, barkPaint);
        if (d < 5) RI.growRoots(bark, R, t.root, spec.roots, spec.rootLen, spec.radius * 0.55, surf, barkPaint);
        const phase = R() * 6, kk = d < 4.5 ? 0.3 : d < 6.5 ? 0.17 : 0.1, ls = 1 / Math.sqrt(kk);   // fewer, bigger leaves than the block's
        for (const tp of tips) {
          const cc = V.add(tp.p, V.scale(tp.d, 0.03 * crown)), rr = 0.085 * crown;
          RI.leafCluster(Fs, R, W(cc), rr * R.r(1.0, 1.4), rr * R.r(0.65, 0.85), rr * R.r(1.0, 1.4), Math.round(340 * crown * crown * kk), leafCols, 0.024 * ls, 0.006, phase + R() * 0.5);
        }
      }
      // ivy curtains on the new facades (the block's strand rule; leaf step grows with distance)
      const ivyStrand = (pTop, down, outN, len, density, step, size) => {
        let p = pTop.slice();
        const phase = R() * 6, side = V.norm(V.cross(outN, down));
        for (let s = 0; s < len; s += step) {
          p = V.add(p, V.add(V.scale(down, step), V.scale(side, R.s() * 0.004)));
          if (R() > density) continue;
          const q = V.add(p, V.scale(outN, R.r(0.003, 0.01)));
          const nrm = V.norm(V.add(outN, [R.s() * 0.5, R.s() * 0.4 + 0.2, R.s() * 0.5]));
          const tip = V.norm(V.add(down, V.scale(side, R.s() * 1.2)));
          const cc = ivyCols[Math.floor(R() * ivyCols.length)], k = 0.8 + 0.35 * R();
          RI.leaf(Fs, W(q), nrm, tip, R.r(0.011, 0.018) * size, mul3(cc, 0.7 * k), mul3(cc, k), 0.0018, phase + s * 3, 0.62);
        }
      };
      for (const f of outer.faces) {
        if (!f.ivy) continue;
        const mx = f.p0[0] + f.u[0] * f.L * 0.5, mz = f.p0[1] + f.u[2] * f.L * 0.5, d = dEye(mx, mz);
        if (!inView(mx, mz, f.L) || d > 7.5) continue;
        const kk = d < 4.5 ? 1.5 : d < 6.5 ? 2.4 : 3.5;
        for (const [s0, s1] of f.ivy) for (let s = s0 * f.L; s < s1 * f.L && s < f.L; s += 0.012 * kk) {
          const x = f.p0[0] + f.u[0] * s, z = f.p0[1] + f.u[2] * s;
          const tp = f.top(s) - 0.004;
          const edge = sm(s0 * f.L, s0 * f.L + 0.06, s) * sm(s1 * f.L, s1 * f.L - 0.06, s);
          const len = (tp - G) * R.r(0.3, 1.0) * edge;
          if (len < 0.02) continue;
          ivyStrand([x + f.n[0] * 0.006, tp, z + f.n[2] * 0.006], [0, -1, 0], f.n, len, 0.7, 0.0075 * kk, Math.sqrt(kk));
        }
      }
      // shrubs at building feet, kerbs and lots
      for (let k = 0, n = 0; k < 900 && n < (o.shrubs ?? 50); k++) {
        const x = R.r(-4.6, 4.0), z = R.r(-2.3, 3.0);
        if (!free(x, z) || !inView(x, z, 0.1) || sdfFoot(x, z) < 0.08) continue;
        const nearB = inBld(x, z, 0.09) || Math.abs(z - 0.075) < 0.03 || Math.abs(z - 0.585) < 0.03;
        if (!nearB && R() < 0.75) continue;
        if (ground.inStreet(z) > 0.5) continue;
        const r = R.r(0.04, 0.07), d = dEye(x, z), kk = d < 4.5 ? 0.6 : 0.3;
        RI.leafCluster(Fs, R, W([x, surf(x, z) + r * 0.5, z]), r * 1.2, r * 0.75, r * 1.2, Math.round(r * r * 90000 * kk), leafCols, 0.018 / Math.sqrt(kk), 0.004, R() * 6);
        n++;
      }
      // grass: lots and forecourts, kerb lines, sidewalk joints, asphalt cracks (the block's grass rule; sparser and
      // larger blades with distance)
      const gc = [col('#355A1F'), col('#4D6E28'), col('#6B8A35'), col('#8E9A4A'), col('#A8A45E')];
      const grassAt = (x, z, hK = 1, wK = 1) => {
        const g = H(x, z), patch = ground.noise.fbm2(x * 3 + 7, z * 3, { octaves: 2 });
        const h = (0.014 + 0.03 * R() * R()) * hK * (0.7 + 0.6 * cl(0.5 + patch));
        const ci = Math.min(gc.length - 1, Math.floor(R() * 3 + (R() < 0.15 ? 2 : 0)));
        RI.blade(F, x, g + base - 0.003, z, h, (0.0022 + 0.0013 * R()) * wK, [R.s() * 0.5, R.s() * 0.5], R() * Math.PI, mul3(gc[0], 0.7), mul3(gc[ci + 1] || gc[ci], R.r(0.85, 1.1)), R() * 6);
      };
      let placed = 0;
      const maxG = o.grass ?? 18000;
      for (let tries = 0; tries < 300000 && placed < maxG; tries++) {
        const x = R.r(-5, 4.4), z = R.r(-2.6, 3.4);
        const sd = sdfFoot(x, z); if (sd < 0.004) continue;
        const d = dEye(x, z);
        if (d > 7.5 || !inView(x, z, 0.05) || occupied(x, z) || inBld(x, z, 0.005)) continue;
        const st = ground.inStreet(z), kerb = Math.min(Math.abs(z - RI.STREET.z0), Math.abs(z - RI.STREET.z1));
        let dens = 0.4 + 0.4 * cl(0.5 + ground.noise.fbm2(x * 3 + 7, z * 3, { octaves: 2 }));
        if (st > 0.5) dens = kerb < 0.03 ? 0.6 : 0.012;
        const far = sm(2.8, 6, d);
        if (R() > dens * (1 - 0.8 * far)) continue;
        grassAt(x, z, (st > 0.5 ? 0.9 : 1.15) * (1 + far), 1 + 1.8 * far);
        placed++;
      }
      for (const pts of outer.cracks) for (const p of pts) for (let b = 0; b < 3; b++) if (R() < 0.8) grassAt(p[0] + R.s() * 0.004, p[1] + R.s() * 0.004, 0.75);
      for (const [px, pz, hx, hz] of outer.paved) {
        if (R() > 0.5) continue;
        const k = Math.floor(R() * 4), sx = k < 2 ? (k ? 1 : -1) * hx : R.s() * hx, sz = k >= 2 ? (k === 2 ? 1 : -1) * hz : R.s() * hz;
        const x = px + sx, z = pz + sz, g = H(x, z) + 0.012;
        for (let b = 0; b < 6; b++) RI.blade(F, x + R.s() * 0.006, g + base, z + R.s() * 0.006, R.r(0.008, 0.024), 0.0018, [R.s() * 0.6, R.s() * 0.6], R() * 3, mul3(gc[0], 0.7), mul3(gc[1 + Math.floor(R() * 2)], 1), R() * 6);
      }
      // moss / weed tufts on the top surfaces of the new solids (near ones)
      for (let k = 0; k < 5000; k++) {
        const s = solids[Math.floor(R() * solids.length)];
        if (!s || s.top < G + 0.03 || s.hx < 0.02 || s.hz < 0.02 || dEye(s.x, s.z) > 5.5) continue;
        const ca = Math.cos(s.yaw), sa = Math.sin(s.yaw), lx = R.s() * s.hx, lz = R.s() * s.hz;
        const x = s.x + lx * ca + lz * sa, z = s.z - lx * sa + lz * ca;
        if (topAt(x, z) > s.top + 0.003) continue;
        RI.blade(F, x, s.top + base, z, R.r(0.006, 0.02), 0.0018, [R.s() * 0.6, R.s() * 0.6], R() * 3, mul3(gc[0], 0.7), gc[1 + Math.floor(R() * 2)], R() * 6);
      }
      // ground cover leaves on the lots
      for (let k = 0; k < 14000; k++) {
        const x = R.r(-5, 4.4), z = R.r(-2.6, 3.4);
        if (!free(x, z) || ground.inStreet(z) > 0.3 || dEye(x, z) > 4.6 || !inView(x, z, 0.05)) continue;
        if (ground.noise.fbm2(x * 6 + 1, z * 6 + 4, { octaves: 2 }) < 0.05) continue;
        const cc = leafCols[Math.floor(R() * 3)];
        RI.leaf(F, [x, H(x, z) + base + 0.002, z], V.norm([R.s() * 0.3, 1, R.s() * 0.3]), V.norm([R.s(), 0.15, R.s()]), R.r(0.008, 0.013), mul3(cc, 0.65), mul3(cc, 0.95), 0.0015, R() * 6, 0.7);
      }
      const flowerCols = [col('#F2EFE6'), col('#F0D45A'), col('#C9A6E8'), col('#D8483A'), col('#F3B6C8')];
      for (let k = 0, made = 0; k < 9000 && made < 900; k++) {
        const x = R.r(-5, 4.4), z = R.r(-2.6, 3.4);
        if (!free(x, z) || ground.inStreet(z) > 0.3 || dEye(x, z) > 4.8 || !inView(x, z, 0.05)) continue;
        if (ground.noise.fbm2(x * 4 + 9, z * 4, { octaves: 2 }) < 0.1 && R() > 0.15) continue;
        const g = H(x, z) + base, h = R.r(0.018, 0.04), fc = flowerCols[Math.floor(Math.pow(R(), 1.4) * flowerCols.length)], ph = R() * 6;
        RI.blade(F, x, g, z, h, 0.0012, [0, 0], R() * 3, mul3(gc[0], 0.8), gc[1], ph, 0.3);
        const top = [x, g + h * 0.97, z], fr = R.r(0.004, 0.007), sw = 0.3 * h;
        const ctr = F.vert(V.add(top, [0, 0.001, 0]), [0, 1, 0], [sw, ph], col('#E0B030'));
        const ring = [];
        for (let i = 0; i < 10; i++) {
          const a = (i / 10) * Math.PI * 2, rr = i % 2 ? fr * 0.45 : fr;
          ring.push(F.vert([top[0] + Math.cos(a) * rr, top[1] - (i % 2 ? 0 : 0.0012), top[2] + Math.sin(a) * rr], [0, 1, 0], [sw, ph], fc));
        }
        for (let i = 0; i < 10; i++) F.tri(ctr, ring[i], ring[(i + 1) % 10]);
        made++;
      }
    } else if (kind === 'flooded') {
      const { F } = out;
      const weed = [col('#3D5226'), col('#4F6430'), col('#5E6E2E'), col('#6E7836'), col('#4A5A2A')];
      for (let k = 0, n = 0; k < 120000 && n < (o.weeds ?? 14000); k++) {
        const x = R.r(-5, 4.2), z = R.r(-2.6, 1.8);
        if (sdfFoot(x, z) < 0.01 || !inView(x, z, 0.05)) continue;
        const d = dEye(x, z); if (d > 6.5) continue;
        const g = Math.max(H(x, z), topAt(x, z) + 0.001), depth = Lv - g;
        if (depth < 0.03) continue;
        const onGround = topAt(x, z) < H(x, z) + 0.002;
        if (onGround && ground.noise.fbm2(x * 5 + 2, z * 5, { octaves: 2 }) < -0.15 && R() > 0.25) continue;
        const far = sm(3, 6, d);
        if (R() < far * 0.6) continue;
        const h = Math.min(depth * R.r(0.15, 0.6), onGround ? 0.16 : 0.07), cc = weed[Math.floor(R() * weed.length)];
        RI.blade(F, x, g + base, z, h, R.r(0.0018, 0.0032) * (1 + far), [R.s() * 0.25, R.s() * 0.25], R() * 3, mul3(cc, 0.6), mul3(cc, 1.1), R() * 6, 0.6);
        n++;
      }
      for (let k = 0; k < 4000; k++) {   // algae fringes under drowned slabs
        const s = solids[Math.floor(R() * solids.length)];
        if (!s || s.top > Lv - 0.01 || s.top < G + 0.04 || dEye(s.x, s.z) > 5.5) continue;
        const ca = Math.cos(s.yaw), sa = Math.sin(s.yaw), lx = R.s() * s.hx, lz = (R() < 0.5 ? -1 : 1) * s.hz;
        const x = s.x + lx * ca + lz * sa, z = s.z - lx * sa + lz * ca, cc = weed[Math.floor(R() * weed.length)];
        const h = R.r(0.008, 0.03), y0 = s.bot + base, ids = [];
        for (let j = 0; j <= 2; j++) {
          const t = j / 2, sw = 0.5 * h * t * t;
          ids.push(F.vert([x - 0.0015, y0 - h * t, z], [0, 0, 1], [sw, k], mul3(cc, 0.8 - 0.2 * t)));
          ids.push(F.vert([x + 0.0015, y0 - h * t, z], [0, 0, 1], [sw, k], mul3(cc, 0.8 - 0.2 * t)));
        }
        F.tri(ids[0], ids[1], ids[3]); F.tri(ids[0], ids[3], ids[2]); F.tri(ids[2], ids[3], ids[5]); F.tri(ids[2], ids[5], ids[4]);
      }
      const gc = [col('#3E5A24'), col('#5B7030'), col('#7A8740')];
      for (let k = 0; k < 9000; k++) {   // grass and moss on what stays above the water
        const s = solids[Math.floor(R() * solids.length)];
        if (!s || s.top < Lv + 0.01 || s.hx < 0.02 || s.hz < 0.02 || dEye(s.x, s.z) > 7) continue;
        const ca = Math.cos(s.yaw), sa = Math.sin(s.yaw), lx = R.s() * s.hx, lz = R.s() * s.hz;
        const x = s.x + lx * ca + lz * sa, z = s.z - lx * sa + lz * ca;
        if (topAt(x, z) > s.top + 0.003) continue;
        RI.blade(F, x, s.top + base, z, R.r(0.008, 0.025), 0.0018, [R.s() * 0.6, R.s() * 0.6], R() * 3, mul3(gc[0], 0.7), gc[1 + Math.floor(R() * 2)], R() * 6);
      }
      // floating planks, trash and leaf rafts on the open water (the block's buildFloaters rule)
      const woodC = col(pal.wood), trashC = ['#D8D4C8', '#3E6E8E', '#C24A3A', '#E2D9A0', '#6E8E5A'].map(col);
      const leafC = [col('#5E6E2C'), col('#7A7432'), col('#8C6A2C'), col('#4E6328')];
      for (let i = 0; i < 70; i++) {
        const x = R.r(-4.5, 3.5), z = R.r(-2.2, 1.6);
        if (sdfFoot(x, z) < 0.1 || occupied(x, z) || inBld(x, z, 0.04) || !inView(x, z, 0.1) || dEye(x, z) > 7) continue;
        const r = R();
        let m, mat, draft;
        if (r < 0.4) {
          m = RI.stoneMesh(R.r(0.08, 0.16), 0.008, R.r(0.016, 0.026), { r: 0.002, seg: 0.02, amp: 0.0005, chip: 0.002, seed: 200 + i });
          const tint = mul3(woodC, R.r(0.7, 1.15)), C = m.colors, P = m.positions;
          for (let k = 0; k < C.length; k += 3) { const v = 0.85 + 0.2 * RI.NZ.simplex3(P[k] * 120, P[k + 1] * 40, P[k + 2] * 300 + i); C[k] = tint[0] * v; C[k + 1] = tint[1] * v; C[k + 2] = tint[2] * v; }
          mat = 'wood'; draft = 0.0025;
        } else if (r < 0.7) {
          const big = R() < 0.3;
          m = RI.stoneMesh(big ? R.r(0.03, 0.05) : R.r(0.012, 0.022), big ? 0.01 : 0.008, big ? R.r(0.02, 0.035) : R.r(0.006, 0.01), { r: 0.003, seg: 0.02, amp: 0.0003, chip: 0.001, seed: 300 + i });
          const t = mul3(trashC[Math.floor(R() * trashC.length)], R.r(0.7, 1));
          for (let k = 0; k < m.colors.length; k += 3) { m.colors[k] = t[0]; m.colors[k + 1] = t[1]; m.colors[k + 2] = t[2]; }
          mat = 'trash'; draft = 0.0015;
        } else {
          const Bt = new RI.Batch(), nL = 3 + Math.floor(R() * 6);
          for (let k = 0; k < nL; k++) {
            const p = [R.s() * 0.025, 0.001 * k, R.s() * 0.025], cc = leafC[Math.floor(R() * leafC.length)];
            RI.leaf(Bt, p, [0, 1, 0], V.norm([R.s(), 0, R.s()]), R.r(0.016, 0.026), mul3(cc, 0.8), cc, 0, 0, 0.5);
          }
          m = Bt.mesh(); mat = 'leaf'; draft = -0.0008;
        }
        out.floaters.push({ mesh: m, x, z, yaw: R() * 6, mat, draft, phase: R() * 6 });
      }
    } else {
      // supernatural: puddles on the street and lots, frozen splash crowns, rising rain caught mid-air
      const pc = col(pal.puddle), spots = [];
      for (let k = 0, tries = 0; k < 40 && tries < 3000; tries++) {
        const inSt = R() < 0.65, x = R.r(-4.5, 3.6), z = inSt ? R.r(RI.STREET.z0 + 0.04, RI.STREET.z1 - 0.04) : R.r(-2.4, 1.5);
        if (sdfFoot(x, z) < 0.12 || occupied(x, z) || inBld(x, z) || !inView(x, z, 0.1) || dEye(x, z) > 7) continue;
        if (spots.some(([sx, sz]) => Math.hypot(sx - x, sz - z) < 0.16)) continue;
        spots.push([x, z]); k++;
      }
      for (const [x, z] of spots) {
        const rx = R.r(0.04, 0.12), rz = rx * R.r(0.4, 0.8), a0 = R() * 3, sd = R() * 50, n = 28;
        const ctr = out.puddles.vert([x, H(x, z) + 0.0021, z], [0, 1, 0], [0, 0], pc);
        const ring = [];
        for (let i = 0; i < n; i++) {
          const a = (i / n) * Math.PI * 2, rr = 1 + 0.3 * RI.NZ.simplex2(Math.cos(a) * 1.5 + sd, Math.sin(a) * 1.5) + 0.1 * RI.NZ.simplex2(Math.cos(a) * 5, Math.sin(a) * 5 + sd);
          const lx = Math.cos(a) * rx * rr, lz = Math.sin(a) * rz * rr, px = x + lx * Math.cos(a0) - lz * Math.sin(a0), pz = z + lx * Math.sin(a0) + lz * Math.cos(a0);
          ring.push(out.puddles.vert([px, H(px, pz) + 0.0021, pz], [0, 1, 0], [0, 0], mul3(pc, 1.25)));
        }
        for (let i = 0; i < n; i++) out.puddles.tri(ctr, ring[(i + 1) % n], ring[i]);
      }
      const unit = E.icosphere({ radius: 1, detail: 1 }), unit0 = E.icosphere({ radius: 1, detail: 0 });
      const drop = (p, vel, r, detail = 1) => {
        const s = Math.max(1, V.len(vel) * 9);
        const f = V.norm(vel), sdv = V.norm(V.cross(f, Math.abs(f[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])), u = V.cross(sdv, f);
        const M = new Float32Array([sdv[0] * r, sdv[1] * r, sdv[2] * r, 0, u[0] * r, u[1] * r, u[2] * r, 0, f[0] * r * s, f[1] * r * s, f[2] * r * s, 0, p[0], p[1], p[2], 1]);
        out.water.add(detail ? unit : unit0, M, () => [1, 1, 1]);
      };
      spots.forEach(([x, z], i) => {
        if (i % 2 || dEye(x, z) > 5) return;
        const g = H(x, z), n = 12 + Math.floor(R() * 6), rad = R.r(0.018, 0.035);
        for (let k = 0; k < n; k++) {
          const a = (k / n) * Math.PI * 2 + R.s() * 0.2, h = R.r(0.006, 0.03), ou = [Math.cos(a), 0, Math.sin(a)];
          drop([x + ou[0] * rad * R.r(0.9, 1.3), g + h, z + ou[2] * rad * R.r(0.9, 1.3)], [ou[0] * 0.3, R.r(0.3, 0.8), ou[2] * 0.3], R.r(0.0022, 0.004));
        }
        for (let k = 0; k < 4; k++) drop([x + R.s() * 0.003, g + 0.015 + k * R.r(0.018, 0.026), z + R.s() * 0.003], [0, 1, 0], 0.0045 - k * 0.0007);
      });
      const surf = (x, z) => Math.max(H(x, z), topAt(x, z));
      for (let k = 0; k < 900 && spots.length; k++) {
        const sp = spots[Math.floor(R() * spots.length)], x = sp[0] + R.s() * 0.3, z = sp[1] + R.s() * 0.25;
        if (sdfFoot(x, z) < 0.03 || dEye(x, z) > 5.5) continue;
        drop([x, surf(x, z) + R.r(0.02, 0.6) * R(), z], [RI.WIND[0] * 0.2, 1, RI.WIND[2] * 0.2], R.r(0.0012, 0.0026), 0);
      }
    }
    return out;
  };
}

// ───────────────────────────── ground ─────────────────────────────
function buildGround(kind, cam, lim, seed, o) {
  const D = RUINS_DIMS, ground = RI.makeGround(kind, seed);
  const paint = RI.groundPainter(kind, ground, RUINS_PALETTE[kind]);   // the block's ground colour
  const H = ground.height, dx = D.slab.width / D.n, e = dx * 0.7;
  const xs = axisCoords(D.slab.width, D.n, o.terrainFine ?? 10, o.terrainRatio ?? 1.08, o.terrainExtent ?? 60), zs = xs;
  const keep = wedge(xs, zs, cam, lim, 12);
  const m = gridMesh(xs, zs, keep, (i, j, v, P, N, U, C) => {
    const x = xs[i], z = zs[j], y = H(x, z);
    const nn = V.norm([-(H(x + e, z) - H(x - e, z)) / (2 * e), 1, -(H(x, z + e) - H(x, z - e)) / (2 * e)]);   // the block's own rule
    P[v * 3] = x; P[v * 3 + 1] = y; P[v * 3 + 2] = z;
    N.set(nn, v * 3); C.set(paint(x, y, z, nn[1]), v * 3);
  });
  return { mesh: m, ground, grid: [xs.length, zs.length] };
}

// ───────────────────────────── open water (flooded) ─────────────────────────────
function buildSea(ground, cam, lim, o) {
  const D = RUINS_DIMS, wl = D.base + D.level;
  const xs = axisCoords(D.slab.width, D.nx, o.seaFine ?? 20, o.seaRatio ?? 1.05, o.seaExtent ?? 80), zs = xs;
  const keep = wedge(xs, zs, cam, lim, 12);
  const m = gridMesh(xs, zs, keep, (i, j, v, P, N, U, C) => {
    const x = xs[i], z = zs[j];
    P[v * 3] = x; P[v * 3 + 1] = wl; P[v * 3 + 2] = z;
    N[v * 3 + 1] = 1; C[v * 3] = 1;
    U[v * 2] = Math.max(xs[Math.min(xs.length - 1, i + 1)] - x, zs[Math.min(zs.length - 1, j + 1)] - z);
    U[v * 2 + 1] = D.level - ground.raw(x, z);
  });
  return m;
}

// ───────────────────────────── createRuinsExtended ─────────────────────────────
/**
 * opts: kind ('overgrown' | 'flooded' | 'supernatural', the block's option), seed (5), camera (partial
 *       ruinsExtendedCamera() args or full OrbitCamera options: everything is culled to its view wedge), environment
 *       (true), outline (false), autoUpdate (true), wedgeMargin (0.34 rad), particleBox (3.2), particleScale (5),
 *       plus the block's own options (wind, particles, fish, swell, absorption, refraction, caustics).
 * Returns { update, onPointer, dispose, ready, stats, camera, viewport, ruins, setOutline }.
 */
export function createRuinsExtended(engine, scene, opts = {}) {
  const t0 = performance.now();
  const kind = RUINS_KINDS.includes(opts.kind) ? opts.kind : 'overgrown';
  const seed = opts.seed ?? 5;
  const D = RUINS_DIMS, base = D.base;
  const camOpt = opts.camera && opts.camera.target ? { ...ruinsExtendedCamera({ kind }), ...opts.camera } : ruinsExtendedCamera({ kind, ...(opts.camera || {}) });
  const lim = (camOpt.fov * Math.PI) / 360 + (opts.wedgeMargin ?? 0.34);
  const g = buildGround(kind, camOpt, lim, seed, opts);
  const tGround = performance.now();
  const oc = makeOuterCity(camOpt, lim, seed, opts);
  const ob = makeOuterBuild(kind, camOpt, lim, seed, oc.rec, opts);
  let xg = null;
  const ruins = createRuins(engine, scene, {
    ...opts, kind, seed, extended: true, floor: false, environment: opts.environment,
    terrain: g.mesh, outer: oc.fn, outerBuild: (geo) => (xg = ob(geo)),
    particleBox: opts.particleBox ?? 3.2, particleScale: opts.particleScale ?? 5,
  });
  const tBlock = performance.now();
  if (opts.environment !== false) {
    const env = RUINS_ENV[kind];
    scene.setEnvironment({ ...env, fog: env.fog * 1.4, ...(opts.env || {}) });
  }
  const prevFit = scene.shadow.fit;
  scene.shadow.fit = opts.shadowFit || { center: [-0.3, 0.8, -0.4], radius: 3.4 };
  const items = [];
  const add = (m, mat, tr) => { const it = scene.add(m, mat, tr); items.push(it); return it; };

  // flooded: floating debris on the open water (bobbing with the analytic surface)
  const floating = [];
  if (xg && xg.floaters) for (const fl of xg.floaters) {
    const mat = fl.mat === 'wood' ? { color: '#FFFFFF', roughness: 0.72, clearcoat: 0.25, clearcoatRoughness: 0.3 }
      : fl.mat === 'leaf' ? { color: '#FFFFFF', roughness: 0.55, clearcoat: 0.3, clearcoatRoughness: 0.2, doubleSided: true, castShadow: false }
        : { color: '#FFFFFF', roughness: 0.45, clearcoat: 0.3, clearcoatRoughness: 0.2 };
    floating.push({ it: add(fl.mesh, mat, { position: [fl.x, base + D.level + fl.draft, fl.z], rotation: [0, fl.yaw, 0] }), fl });
  }

  // ── flooded: one sea (the block's sim inside the footprint, open water outside) ──
  const dev = engine.device;
  let sea = null, ubuf = null, bg1 = null, pSea = null, disposed = false;
  const U = new Float32Array(44 + 64);
  const writeU = () => { if (!disposed && ubuf) dev.queue.writeBuffer(ubuf, 0, U); };
  const jobs = [ruins.ready];
  if (kind === 'flooded' && ruins.simTex) {
    sea = buildSea(g.ground, camOpt, lim, opts);
    const W = ruins.water, env = RUINS_ENV.flooded;
    const deep = col(W.deep), shal = col(W.shallow), foamC = col(W.foam), zen = col(env.skyTop), hor = col(env.skyHorizon);
    const sdir = V.norm([-0.45, 0, -0.9]), dx = D.slab.width / D.nx, dz = D.slab.depth / D.nz;
    U.set([HW, D.slab.depth / 2, RR, dx], 0);
    U.set([D.nx, D.nz, 1 / dx, 1 / dz], 4);
    U.set([0, base, 0, base + D.level], 8);
    U.set([deep[0], deep[1], deep[2], W.absorption], 12);
    U.set([shal[0], shal[1], shal[2], W.refraction], 16);
    U.set([foamC[0], foamC[1], foamC[2], W.caustics], 20);
    U.set([sdir[0], sdir[2], W.swell, W.swellSpeed], 24);
    U.set([zen[0], zen[1], zen[2], 0], 28);
    U.set([hor[0], hor[1], hor[2], opts.outerSwell ?? 0.0025], 32);
    U.set([opts.simFade ?? 0.16, 0, 2.5, 0], 36);   // sim fade, (unused), path cap (the block's 2.5), sky reflection off (the block reflects the environment)
    U[44 + 15 * 4 + 3] = W.foamMix;
    ubuf = dev.createBuffer({ label: 'ruins-ext-sea', size: U.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    writeU();
    const S = GPUShaderStage;
    const lay1 = dev.createBindGroupLayout({ label: 'ruins-ext-sea', entries: [
      { binding: 0, visibility: S.VERTEX | S.FRAGMENT, texture: { sampleType: 'unfilterable-float' } },
      { binding: 1, visibility: S.VERTEX | S.FRAGMENT, buffer: { type: 'uniform' } }] });
    bg1 = dev.createBindGroup({ layout: lay1, entries: [{ binding: 0, resource: ruins.simTex.createView() }, { binding: 1, resource: { buffer: ubuf } }] });
    const { compile, makePipe } = pipeTools(engine, 'ruins-ext');
    jobs.push((async () => {
      const mod = await compile('ruins-ext-sea', E.WGSL.frame + E.WGSL.trans + EXT_WGSL + SEA_WGSL);
      if (!mod) return false;
      pSea = await makePipe('ruins-ext-sea', {
        layout: dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.frame, lay1, engine.layouts.trans] }),
        vertex: { module: mod, entryPoint: 'vs_sea', buffers: [E.VERTEX_LAYOUT] },
        fragment: { module: mod, entryPoint: 'fs_sea', targets: [{ format: engine.formats.color }] },
        primitive: { cullMode: 'none' },
        depthStencil: { format: engine.formats.depth, depthWriteEnabled: false, depthCompare: 'less' },
        multisample: { count: engine.formats.sampleCount },
      });
      if (!disposed) scene.changed();
      return !!pSea;
    })());
  }
  const prevT = scene.onTransparent;
  const onTransparent = (ctx) => {
    if (prevT) prevT(ctx);
    if (disposed || !pSea) return;
    const p = ctx.pass, gm = engine.upload(sea);
    p.setPipeline(pSea); p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, bg1); p.setBindGroup(2, ctx.bindGroups.trans);
    p.setVertexBuffer(0, gm.vb); p.setIndexBuffer(gm.ib, 'uint32'); p.drawIndexed(gm.count);
  };
  scene.onTransparent = onTransparent;

  // dashed outline of the original footprint (after the sea, so it lies on the water too)
  const yAt = (x, z) => base + Math.max(g.ground.raw(x, z), kind === 'flooded' ? D.level + 0.004 : -1) + 0.006;
  const outline = createOutline(engine, scene, outlineRibbon(HW, RR, yAt), !!opts.outline, 'ruins-ext-outline');
  jobs.push(outline.ready);

  // ── per frame: floating debris bobs on the open water ──
  let lastT = 0, busyUntil = -1;
  const update = (t) => {
    if (disposed) return;
    lastT = t;
    for (const f of floating) {
      const fl = f.fl, sw = 0.0016 * Math.sin(t * 1.1 + fl.phase) + 0.001 * Math.sin(t * 0.7 + fl.x * 3);
      f.it.position = [fl.x + 0.004 * Math.sin(t * 0.05 + fl.phase), base + D.level + fl.draft + sw, fl.z + 0.004 * Math.cos(t * 0.06 + fl.phase)];
      f.it.rotation = [0.03 * Math.sin(t * 0.9 + fl.phase), fl.yaw + 0.01 * Math.sin(t * 0.1 + fl.phase), 0.03 * Math.cos(t * 1.1 + fl.phase)];
    }
    if (t < busyUntil && !engine.viewports.some((v) => v.scene === scene && v.live)) queueMicrotask(() => { if (!disposed) scene.changed(); });
  };
  const prevUpdate = scene.update;
  if (opts.autoUpdate !== false) scene.update = (t, dt) => { if (prevUpdate) prevUpdate(t, dt); update(t, dt); };

  // ── pointer: the block's own reactions first; flooded: water outside the footprint → a shader ripple ──
  let slot = 0;
  const ripple = (x, z, amp) => {
    U.set([x, z, lastT, amp], 44 + (slot++ % 15) * 4);
    writeU();
    busyUntil = Math.max(busyUntil, lastT + 6);
    scene.changed();
  };
  const hitWater = (e, vp) => {
    let r;
    const cr = engine.canvas.getBoundingClientRect();
    if (vp.element) r = vp.element.getBoundingClientRect();
    else { const q = typeof vp.rect === 'function' ? vp.rect() : vp.rect || { x: 0, y: 0, w: cr.width, h: cr.height }; r = { left: cr.left + q.x, top: cr.top + q.y, width: q.w, height: q.h }; }
    if (!r.width || !r.height) return null;
    const x = ((e.clientX - r.left) / r.width) * 2 - 1, y = 1 - ((e.clientY - r.top) / r.height) * 2;
    const aspect = vp.px && vp.px.h ? vp.px.w / vp.px.h : r.width / r.height;
    const m = vp.camera.matrices(aspect).invViewProj;
    const a = M4.transformPoint(m, [x, y, 0]), b = M4.transformPoint(m, [x, y, 1]);
    const dy = b[1] - a[1], wl = base + D.level;
    if (dy > -1e-6) return null;
    const k = (wl - a[1]) / dy;
    const px = a[0] + (b[0] - a[0]) * k, pz = a[2] + (b[2] - a[2]) * k;
    return sdfFoot(px, pz) > 0 ? [px, pz] : null;
  };
  const drags = new Map();
  const onPointer = (e, vp) => {
    if (disposed || !vp) return false;
    if (ruins.onPointer(e, vp)) return true;
    if (kind !== 'flooded' || !pSea) return false;
    const type = e.type;
    if (type === 'pointerdown') {
      const p = hitWater(e, vp); if (!p) return false;
      ripple(p[0], p[1], 0.01);
      drags.set(e.pointerId, { p });
      vp.invalidate?.();
      return true;
    }
    const d = drags.get(e.pointerId);
    if (type === 'pointerup' || type === 'pointercancel' || type === 'lostpointercapture') { drags.delete(e.pointerId); return !!d; }
    if (type !== 'pointermove' || !d) return false;
    const p = hitWater(e, vp);
    if (p && Math.hypot(p[0] - d.p[0], p[1] - d.p[1]) > 0.06) { ripple(p[0], p[1], 0.004); d.p = p; }
    return true;
  };

  const dispose = () => {
    if (disposed) return;
    outline.dispose();   // newest hook first, so every module restores its own predecessor
    if (scene.onTransparent === onTransparent) scene.onTransparent = prevT || null;
    if (opts.autoUpdate !== false && scene.update) scene.update = prevUpdate || null;
    disposed = true;
    for (const it of items) scene.remove(it);
    scene.shadow.fit = prevFit;
    ruins.dispose();
    ubuf?.destroy();
    scene.changed();
  };

  const vc = (m) => (m ? m.positions.length / 3 : 0);
  const tEnd = performance.now();
  const itemVerts = ruins.items.reduce((s, it) => s + vc(it.mesh), 0);
  const geo = ruins.geo;
  const folVerts = (geo.veg ? geo.veg.F.n + geo.veg.Fs.n : 0) + (xg ? xg.F.n + xg.Fs.n : 0);
  const stats = {
    buildMs: Math.round(tEnd - t0),
    phases: { ground: Math.round(tGround - t0), blockAndCity: Math.round(tBlock - tGround), rest: Math.round(tEnd - tBlock) },
    vertices: itemVerts + folVerts + vc(sea) + floating.reduce((s, f) => s + vc(f.fl.mesh), 0),
    ground: vc(g.mesh), groundGrid: g.grid, sea: vc(sea), items: itemVerts, foliage: folVerts,
    outerSolids: geo.city.outer ? geo.city.outer.solids.length : 0, buildings: oc.rec.buildings.length, floaters: geo.city.floaters.length,
    lights: scene.lights.length,
  };
  return {
    update, onPointer, dispose, ready: Promise.all(jobs).then((r) => r.every(Boolean)), stats,
    camera: { ...camOpt }, viewport: RUINS_EXT_VIEWPORT, ruins, kind, setOutline: (on) => outline.set(on),
  };
}

export const _ruinsExtInternal = { PLAN, makeOuterCity, makeOuterBuild, buildGround, buildSea };
