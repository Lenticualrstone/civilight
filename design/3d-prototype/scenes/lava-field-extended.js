// Civilight 3D prototype — "용암지대" EXTENDED: the lava-field BLOCK (scenes/lava-field.js) kept exactly as the centre
// of a lava field that continues outward (full-bleed square background, no block).
//
// The same as the block (built by createLavaField itself, extended mode): seed, sheet lobes, tumuli, a'a, lake,
// channel, tube, skylight, breakout, vents, clinker / spatter / obsidian / sulphur, the terrain and lava shaders, the
// four lava lights, embers / smoke / steam / shimmer. Switched off: floor, cut sides and bottom cap.
// Added around it (every term ramps in from zero at the old border):
//   • the same ground (slope, noise, fine relief, a'a strip) plus more pahoehoe sheet lobes at the block's density
//     (hashed per cell, same size / height distributions), more tumuli with glowing crest cracks and fumarole cones;
//   • the lava tube continues out of the block's front-right corner as a low roofed ridge with two more skylights
//     (lava ribbons in the block's lava shader) and ends in a fan of glowing breakouts;
//   • behind the lake the ground rises into a volcano flank (the near backdrop: no sky in frame) with a leveed lava
//     channel coming down it, glowing like the block's channel; low ridges close the flanks;
//   • a'a clinker on the outer a'a ground (the block's clinker generator), sulphur around the outer vents;
//   • three more lava lights (8 at most) on the outer channel, skylights and breakouts.
// The terrain is one polar grid around the eye (cells ≈ a constant few pixels), drawn with the block's terrain shader;
// its vertices inside the footprint sink 2 mm under the block's own surface, so the block shows there unchanged.
//
//   import { createLavaFieldExtended } from './scenes/lava-field-extended.js';
//   const x = createLavaFieldExtended(engine, scene, {});
//   const cam = new E.OrbitCamera({ ...x.camera, mode: 'tilt', tiltDeg: 1.5 });
//   const vp = engine.addViewport({ element, scene, camera: cam, ...x.viewport });   // viewport: exposure lift (readable dusk)
//   x.onPointer(e, vp); x.setOutline(true); x.dispose();

import * as E from '../engine.js';
import { createLavaField, LAVA_DIMS, LAVA_ENV, _lavaInternal as LI } from './lava-field.js';
import * as K from './extend-kit.js';

const V = E.vec3;
const { cl, sm, mix3 } = K;
const mul3 = (a, k) => [a[0] * k, a[1] * k, a[2] * k];

// ───────────────────────────── camera ─────────────────────────────
export function lavaExtendedCamera({ fov = 50, yaw = 0.62, pitch = 0.3, distance = 2.9, lift = 0.4 } = {}) {
  const D = LAVA_DIMS;
  return { target: [0, D.base + lift, 0], yaw, pitch, distance, fov, near: 0.03, far: 400, minPitch: -0.2, maxPitch: 1.4, minDistance: 1.2, maxDistance: 12 };
}
// dusk stays dusk, but readable: the background lifts the exposure a little (the world and its light are the block's)
export const LAVA_EXT_VIEWPORT = { radius: 0, exposure: 1.5 };
// the block's dusk, with the sky fill raised so the black rock reads (the block's own sun, colours and fog colour)
export const LAVA_EXT_ENV = { ...LAVA_ENV, ambient: 1.7, sunIntensity: 2.2, softbox: 0.35, skyHorizon: '#6A403A', ground: '#2A1A14', fog: 0.02 };

// ───────────────────────────── the continued world ─────────────────────────────
function polyline(ctrl, samples = 200) {
  const pts = E.catmullRom(ctrl.map(([x, z]) => [x, 0, z]), samples).map((p) => [p[0], p[2]]);
  const acc = [0];
  for (let i = 1; i < pts.length; i++) acc.push(acc[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const total = acc[acc.length - 1];
  // chunks of 8 segments with bounding boxes: a chunk is skipped when its box is farther than the best so far
  const STEP = 8, chunks = [];
  for (let a = 0; a < pts.length - 1; a += STEP) {
    const b = Math.min(pts.length - 1, a + STEP);
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (let i = a; i <= b; i++) { x0 = Math.min(x0, pts[i][0]); x1 = Math.max(x1, pts[i][0]); z0 = Math.min(z0, pts[i][1]); z1 = Math.max(z1, pts[i][1]); }
    chunks.push([a, b, x0, x1, z0, z1]);
  }
  const dist = (x, z, maxD = 1e9) => {
    let best = maxD * maxD, bs = 0, found = false;
    for (const [a, b, x0, x1, z0, z1] of chunks) {
      const ex = x < x0 ? x0 - x : x > x1 ? x - x1 : 0, ez = z < z0 ? z0 - z : z > z1 ? z - z1 : 0;
      if (ex * ex + ez * ez >= best) continue;
      for (let i = a; i < b; i++) {
        const ax = pts[i][0], az = pts[i][1], dx = pts[i + 1][0] - ax, dz = pts[i + 1][1] - az, L2 = dx * dx + dz * dz || 1e-12;
        let t = ((x - ax) * dx + (z - az) * dz) / L2; t = t < 0 ? 0 : t > 1 ? 1 : t;
        const qx = x - ax - dx * t, qz = z - az - dz * t, d2 = qx * qx + qz * qz;
        if (d2 < best) { best = d2; bs = acc[i] + t * Math.sqrt(L2); found = true; }
      }
    }
    return found ? [Math.sqrt(best), bs] : [maxD, 0];
  };
  const distSlow = (x, z) => {
    let best = 1e18, bs = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const ax = pts[i][0], az = pts[i][1], dx = pts[i + 1][0] - ax, dz = pts[i + 1][1] - az, L2 = dx * dx + dz * dz || 1e-12;
      let t = ((x - ax) * dx + (z - az) * dz) / L2; t = t < 0 ? 0 : t > 1 ? 1 : t;
      const ex = x - ax - dx * t, ez = z - az - dz * t, d2 = ex * ex + ez * ez;
      if (d2 < best) { best = d2; bs = acc[i] + t * Math.sqrt(L2); }
    }
    return [Math.sqrt(best), bs];   // distance, length along
  };
  const at = (len) => {
    let i = 0; while (i < acc.length - 2 && acc[i + 1] < len) i++;
    const t = cl((len - acc[i]) / Math.max(1e-9, acc[i + 1] - acc[i]));
    const d = V.norm([pts[i + 1][0] - pts[i][0], 0, pts[i + 1][1] - pts[i][1]]);
    return { p: [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * t, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * t], d: [d[0], d[2]] };
  };
  // coarse bounding box test helper
  let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
  for (const [x, z] of pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  return { pts, total, dist, distSlow, at, box: [x0, x1, z0, z1], near: (x, z, m) => x > x0 - m && x < x1 + m && z > z0 - m && z < z1 + m };
}

export function makeExtendedShape(shape, seed = 4, yaw = 0.62) {
  const D = LAVA_DIMS, { slab } = D, hw = slab.width / 2, rr = slab.radius;
  const n = shape.noise, n2 = E.makeNoise(seed + 733);
  const sy = Math.sin(yaw), cy = Math.cos(yaw);
  const sdf = (x, z) => K.rrSdf(x, z, hw, hw, rr);
  // outer sheet lobes: the block's 150 lobes on 5.3 unit² ≈ 28 / unit²; 0.4-cells with ~4.5 lobes each
  const LC = 0.4, lobeCache = new Map();
  const lobesOf = (ci, cj) => {
    const key = ci * 65536 + cj;
    let L = lobeCache.get(key);
    if (L) return L;
    const R = K.rng32(Math.floor(K.hash3(ci, cj, seed + 17) * 4294967296));
    const cnt = Math.floor(3 + R() * 3);
    L = [];
    for (let k = 0; k < cnt; k++) {
      const x = (ci + R()) * LC, z = (cj + R()) * LC, a = R() * Math.PI, rx = 0.07 + 0.17 * R(), rz = rx * (0.45 + 0.4 * R());
      L.push({ x, z, ca: Math.cos(a), sa: Math.sin(a), rx, rz, h: 0.008 + 0.014 * R() });
    }
    lobeCache.set(key, L);
    return L;
  };
  const lobeTop = (x, z) => {
    let top = 0;
    const ci = Math.floor(x / LC), cj = Math.floor(z / LC);
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) for (const L of lobesOf(ci + a, cj + b)) {
      const dx = x - L.x, dz = z - L.z;
      if (Math.abs(dx) > L.rx * 1.3 || Math.abs(dz) > L.rx * 1.3) continue;
      const u = (dx * L.ca + dz * L.sa) / L.rx, v = (-dx * L.sa + dz * L.ca) / L.rz, hu = Math.hypot(u, v);
      if (hu > 1.3) continue;
      const d = hu * (1 + 0.15 * n.simplex2(x * 9 + L.x * 5, z * 9));
      if (d < 1.1) top = Math.max(top, L.h * sm(1.0, 0.72, d) + 0.002 * (1 - d));
    }
    return top;
  };
  // outer tumuli and fumarole cones (hashed per 1.1-cell)
  const TC = 1.1, featCache = new Map();
  const featsOf = (ci, cj) => {
    const key = ci * 65536 + cj;
    let f = featCache.get(key);
    if (f) return f;
    const R = K.rng32(Math.floor(K.hash3(ci, cj, seed + 29) * 4294967296));
    f = { tum: [], vents: [], sheets: [], bo: [] };
    if (R() < 0.42) f.tum.push({ x: (ci + 0.15 + 0.7 * R()) * TC, z: (cj + 0.15 + 0.7 * R()) * TC, sx: 0.12 + 0.06 * R(), sz: 0.09 + 0.05 * R(), h: 0.025 + 0.015 * R() });
    if (R() < 0.16) f.vents.push({ x: (ci + 0.2 + 0.6 * R()) * TC, z: (cj + 0.2 + 0.6 * R()) * TC, k: 0.7 + 0.3 * R() });
    // recent overflow sheets still glowing through their cracks (the block: two on 5.3 unit²) and pahoehoe breakouts
    if (R() < 0.5) { const a = R() * Math.PI; f.sheets.push({ x: (ci + 0.15 + 0.7 * R()) * TC, z: (cj + 0.15 + 0.7 * R()) * TC, ca: Math.cos(a), sa: Math.sin(a), rx: 0.16 + 0.12 * R(), rz: 0.09 + 0.07 * R(), k: 0.38 + 0.14 * R() }); }
    if (R() < 0.3) f.bo.push({ x: (ci + 0.2 + 0.6 * R()) * TC, z: (cj + 0.2 + 0.6 * R()) * TC, a: 0.07 + 0.06 * R(), b: 0.04 + 0.035 * R(), rot: R() * Math.PI });
    featCache.set(key, f);
    return f;
  };
  const feats = (x, z, fn) => {
    const ci = Math.floor(x / TC), cj = Math.floor(z / TC);
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) fn(featsOf(ci + a, cj + b));
  };
  // the tube, continued: from the block's tube end, curving to the right of the view and down toward the camera
  const p1 = shape.path.at(1).p, d1 = shape.path.at(0.995).p;
  const dir = V.norm([p1[0] - d1[0], 0, p1[1] - d1[1]]);
  const tubeCtrl = [[d1[0], d1[1]], [p1[0], p1[1]]];
  {
    let p = [p1[0], p1[1]], d = [dir[0], dir[2]];
    for (let k = 0; k < 6; k++) {
      const turn = 0.22 * (n2.simplex2(k * 0.7, 3.3)) + 0.12;
      const c = Math.cos(turn), s = Math.sin(turn);
      d = [d[0] * c - d[1] * s, d[0] * s + d[1] * c];
      p = [p[0] + d[0] * 0.45, p[1] + d[1] * 0.45];
      tubeCtrl.push(p);
    }
  }
  const tube = polyline(tubeCtrl, 260);
  const tubeL0 = tube.dist(p1[0], p1[1])[1];
  const lavaTube = (len) => LI.lavaAt(1) - 0.035 * Math.max(0, len - tubeL0);
  const tubeW = LI.halfW(1);
  const skylights = [0.85, 1.75].map((k) => { const q = tube.at(tubeL0 + k); return { x: q.p[0], z: q.p[1], len: tubeL0 + k, r: 0.075 + 0.015 * k }; });
  const tubeEnd = tube.at(tube.total);
  // breakouts: a fan of glowing toes where the tube ends, and a few along the field
  const bR = K.rng32(seed * 31 + 7);
  const breakouts = [];
  for (let k = 0; k < 7; k++) {
    const ang = Math.atan2(tubeEnd.d[1], tubeEnd.d[0]) + (bR() - 0.5) * 2.2, dd = 0.08 + 0.4 * bR();
    breakouts.push({ x: tubeEnd.p[0] + Math.cos(ang) * dd, z: tubeEnd.p[1] + Math.sin(ang) * dd, a: 0.07 + 0.07 * bR(), b: 0.04 + 0.04 * bR(), rot: bR() * Math.PI });
  }
  const boD = (B, x, z) => {
    const dx = x - B.x, dz = z - B.z, c = Math.cos(B.rot), s = Math.sin(B.rot);
    return Math.hypot((dx * c + dz * s) / B.a, (-dx * s + dz * c) / B.b);
  };
  // the volcano flank behind the lake, with a leveed channel coming down it
  const ahead = (x, z) => -(x * sy + z * cy);          // distance ahead of the block centre along the view
  const across = (x, z) => x * cy - z * sy;            // to the right of the view
  const flankOf = (x, z) => {
    const a = ahead(x, z), b = across(x, z);
    const amp = 1 + 0.25 * n2.fbm2(x * 0.3 + 1.7, z * 0.3, { octaves: 3 });
    return 0.4 * Math.pow(Math.max(0, a - 1.25 + 0.25 * n2.fbm2(b * 0.4, 2.2, { octaves: 2 })), 1.35) * amp
      + 0.22 * Math.pow(Math.max(0, Math.abs(b) - 2.4), 1.3) * (1 + 0.3 * n2.fbm2(x * 0.5, z * 0.5, { octaves: 2 }));
  };
  // channel on the flank: from high on the flank (left of the lake) down to the plain on the left of the block
  const chanCtrl = [];
  for (let k = 0; k <= 7; k++) {
    const a = 4.2 - k * 0.5, b = -1.0 - 0.5 * k + 0.25 * Math.sin(k * 1.3);
    chanCtrl.push([-a * sy + b * cy, -a * cy - b * sy]);   // (ahead a, across b) → (x, z)
  }
  const chan = polyline(chanCtrl, 240);
  const chanW = (len) => 0.06 + 0.012 * Math.sin(len * 2.1);
  const baseGround = (x, z) => shape.ground(x, z) + flankOf(x, z) * sm(0.5, 2.5, sdf(x, z));
  const chanLevel = (len) => { const q = chan.at(len); return baseGround(q.p[0], q.p[1]) - 0.006; };
  // precompute the channel level along its length (it must fall monotonically)
  const CL = [];
  for (let k = 0; k <= 200; k++) CL.push(chanLevel((k / 200) * chan.total));
  for (let k = 1; k <= 200; k++) CL[k] = Math.min(CL[k], CL[k - 1] - 1e-4);
  const chanL = (len) => { const f = cl(len / chan.total) * 200, i = Math.min(199, Math.floor(f)); return CL[i] + (CL[i + 1] - CL[i]) * (f - i); };

  const aaOuter = (x, z, W) => W * sm(0.18, 0.45, n2.fbm2(x * 0.42 + 4.4, z * 0.42 - 1.3, { octaves: 3 })) * (1 - sm(1.2, 2.4, ahead(x, z)));
  /** a'a weight without the full sample (rock scatter pre-test) */
  const aaAt = (x, z) => { const sd = sdf(x, z); return sd <= 0 ? shape.aaZone(x, z) : Math.max(shape.aaZone(x, z), aaOuter(x, z, sm(0, 1.0, sd))); };
  const sample = (x, z) => {
    const sd = sdf(x, z);
    if (sd <= 0) return { ...shape.sample(x, z), sd, ext: 0 };
    const W = sm(0, 1.0, sd), Wf = sm(0.5, 2.5, sd);
    // the block's sample near the border (levees, rampart, the tube end), the plain ground further out
    const s = sd < 0.5 ? shape.sample(x, z) : { h: shape.ground(x, z), heat: 0, aa: shape.aaZone(x, z), vent: 0, d: 9, w: 0, roof: 0, chanK: 0, lakeK: 0, pitK: 0, bo: 9, dl: 9, L: 0 };
    let h = s.h + W * lobeTop(x, z) + Wf * flankOf(x, z);
    let heat = s.heat, vent = s.vent, aa = s.aa;
    // outer tumuli (crest crack glowing) and fumarole cones
    feats(x, z, (f) => {
      for (const t of f.tum) {
        const e = ((x - t.x) / t.sx) ** 2 + ((z - t.z) / t.sz) ** 2;
        h += W * t.h * Math.exp(-e);
        heat = Math.max(heat, W * 0.4 * Math.exp(-((x - t.x) ** 2 + (z - t.z) ** 2) / 0.006));
      }
      for (const v of f.vents) {
        const d2 = (x - v.x) ** 2 + (z - v.z) ** 2;
        h += W * v.k * (0.04 * Math.exp(-d2 / 0.006) - 0.03 * Math.exp(-d2 / 0.0009));
        vent = Math.max(vent, W * v.k * Math.exp(-d2 / 0.006));
      }
      for (const S of f.sheets) {
        const dx = x - S.x, dz = z - S.z, e = Math.hypot((dx * S.ca + dz * S.sa) / S.rx, (-dx * S.sa + dz * S.ca) / S.rz);
        if (e < 1.2) heat = Math.max(heat, W * S.k * sm(1.0, 0.3, e));
      }
      for (const B of f.bo) {
        const bo = boD(B, x, z);
        if (bo < 2.4) { h -= W * 0.006 * sm(1.4, 0.9, bo); heat = Math.max(heat, W * sm(2.2, 1.0, bo)); }
      }
    });
    // tube continuation: a low roofed ridge, skylight pits onto the river, ending in breakouts
    let lava = null;
    if (tube.near(x, z, 0.4)) {
      const [d, len] = tube.dist(x, z, 0.4);
      if (len > tubeL0 - 0.02 && d < 0.4) {
        const L = lavaTube(len), roofOn = sm(tubeL0 - 0.02, tubeL0 + 0.05, len) * sm(tube.total, tube.total - 0.25, len);
        const ridge = L + 0.05 + 0.008 * n.fbm2(x * 20, z * 20, { octaves: 2 }) - 0.6 * Math.max(0, d - tubeW - 0.02) ** 1.4 * 4;
        h = Math.max(h, h + (ridge - h) * roofOn * (ridge > h ? 1 : 0));
        for (const S of skylights) {
          const ds = Math.hypot(x - S.x, z - S.z);
          const R = S.r * (1 + 0.15 * n.simplex2(Math.atan2(z - S.z, x - S.x) * 1.5, 3 + S.len));
          const pitK = sm(R, R * 0.7, ds);
          if (pitK > 0) { h = h + (L - 0.035 - h) * pitK; lava = 'sky'; }
          heat = Math.max(heat, Math.exp(-Math.max(0, ds - R) / 0.03));
        }
        heat = Math.max(heat, 0.25 * Math.exp(-Math.max(0, d - tubeW) / 0.03) * roofOn);
      }
    }
    for (const B of breakouts) {
      const bo = boD(B, x, z);
      if (bo < 2.4) { h = h + (-0.006) * sm(1.4, 0.9, bo); heat = Math.max(heat, sm(2.2, 1.0, bo)); }
    }
    // flank channel: levees, carved bed, hot margins
    if (chan.near(x, z, 0.3)) {
      const [d, len] = chan.dist(x, z, 0.3);
      if (d < 0.3) {
        const w = chanW(len), L = chanL(len);
        const lev = L + 0.04 * Math.exp(-(((d - w - 0.022) / 0.032) ** 2)) * (1 + 0.25 * n.simplex2(len * 30, 1.7)) - 0.5 * Math.max(0, d - w - 0.07);
        h = Math.max(h, lev);
        const chanK = sm(w + 0.006, w - 0.006, d);
        h = h + (L - 0.03 - h) * chanK;
        heat = Math.max(heat, 0.85 * Math.exp(-Math.max(0, d - w) / 0.025));
      }
    }
    // a'a: the block's strip continues (aaZone is defined everywhere), plus rubbly sheets on the outer plain
    const aaO = aaOuter(x, z, W);
    if (aaO > aa) {
      h += (aaO - aa) * (0.035 + 0.02 * (1 - Math.abs(n.simplex2(x * 14, z * 14))) + 0.012 * n.fbm2(x * 30, z * 30, { octaves: 2 }));
      aa = aaO;
    }
    return { ...s, h, heat: cl(heat), vent, aa, sd, ext: 1, lava, flank: Wf * flankOf(x, z) };
  };
  return { sample, aaAt, sdf, tube, tubeL0, lavaTube, tubeW, skylights, breakouts, chan, chanW, chanL, featsOf, feats, ahead, across, TC };
}

// ───────────────────────────── geometry ─────────────────────────────
function terrainAlbedo(shape, pal) {
  const c = (k) => E.color(pal[k]);
  const nz = shape.noise;
  const fresh = c('fresh'), sheen = c('sheen'), old = c('old'), aaC = c('aa'), aaR = c('aaRust'), scorch = c('scorch');
  const sul = c('sulphur'), sulD = c('sulphurDark'), salt = c('salt');
  const cinder = c('cutClinker'), cinderD = mix3(c('aaRust'), c('old'), 0.5);
  return (x, z, s) => {
    const age = cl(nz.fbm2(x * 2.2 + 7, z * 2.2, { octaves: 3 }) * 1.6 + 0.1) * (1 - s.heat);
    let col = mix3(fresh, sheen, cl(0.4 + 0.6 * nz.fbm2(x * 9, z * 9, { octaves: 2 })) * 0.6);
    col = mix3(col, old, age * 0.75);
    col = mix3(col, mix3(aaC, aaR, cl(nz.fbm2(x * 16 + 2, z * 16, { octaves: 2 }) * 1.5 + 0.2)), s.aa);
    const bank = Math.exp(-Math.max(0, s.d - s.w) / 0.04) * (1 - s.roof) + Math.exp(-Math.max(0, s.dl - 1) * 6);
    col = mix3(col, scorch, cl(bank) * 0.5 + cl(s.heat) * 0.25 * s.ext);
    if (s.vent > 0.02) {
      const v = s.vent, nn = nz.value2(x * 120, z * 120);
      let vc = mix3(sulD, sul, cl(v * 1.6 + nn * 0.3));
      vc = mix3(vc, salt, cl((nn - 0.3) * 2) * 0.5 * (1 - v));
      col = mix3(col, vc, sm(0.08, 0.5, v));
    }
    // the volcano flank: older cinder and ash, reddish-brown with darker streaks down the slope (reads at dusk)
    if (s.flank > 0.01) {
      const k = sm(0.02, 0.45, s.flank) * (1 - s.heat) * (1 - 0.6 * s.aa);
      const streak = cl(0.5 + 0.8 * nz.fbm2(x * 3.1 + z * 0.4, z * 3.1 - x * 0.4, { octaves: 3 }));
      col = mix3(col, mix3(cinderD, cinder, streak), k * 0.85);
    }
    return mul3(col, 0.85 + 0.3 * nz.value2(x * 70, z * 70));
  };
}

/** Polar grid around the eye; terrain in the block's vertex format (uv = (a'a, heat), colour = albedo), world space. */
function buildOuterTerrain(ext, shape, pal, cam, lim, o) {
  const D = LAVA_DIMS, base = D.base;
  const { eye, fwd, right } = K.camFrame(cam);
  const dth = o.dtheta ?? 0.0062, r0 = o.r0 ?? 0.35, rMax = o.rMax ?? 14;
  const NT = Math.ceil((2 * lim) / dth) + 1, NR = Math.ceil(Math.log(rMax / r0) / Math.log(1 + dth)) + 1, N = NT * NR;
  const gx = new Float32Array(N), gz = new Float32Array(N), SD = new Float32Array(N);
  for (let j = 0; j < NR; j++) {
    const r = r0 * Math.pow(1 + dth, j);
    for (let i = 0; i < NT; i++) {
      const th = -lim + i * dth, c = Math.cos(th), s = Math.sin(th), k = j * NT + i;
      gx[k] = eye[0] + r * (c * fwd[0] + s * right[0]); gz[k] = eye[2] + r * (c * fwd[1] + s * right[1]);
      SD[k] = ext.sdf(gx[k], gz[k]);
    }
  }
  const keep = new Uint8Array((NT - 1) * (NR - 1)), map = new Int32Array(N).fill(-1);
  for (let j = 0; j < NR - 1; j++) for (let i = 0; i < NT - 1; i++) {
    const a = j * NT + i;
    if (Math.max(SD[a], SD[a + 1], SD[a + NT], SD[a + NT + 1]) < -0.003) continue;
    keep[j * (NT - 1) + i] = 1;
    map[a] = map[a + 1] = map[a + NT] = map[a + NT + 1] = 0;
  }
  let nv = 0;
  for (let k = 0; k < N; k++) if (map[k] === 0) map[k] = nv++;
  const H = new Float32Array(N), S = new Array(N);
  for (let k = 0; k < N; k++) if (map[k] >= 0) { const s = ext.sample(gx[k], gz[k]); S[k] = s; H[k] = s.h; }
  const albedo = terrainAlbedo(shape, pal);
  const P = new Float32Array(nv * 3), Nn = new Float32Array(nv * 3), U = new Float32Array(nv * 2), C = new Float32Array(nv * 3);
  for (let j = 0; j < NR; j++) for (let i = 0; i < NT; i++) {
    const k = j * NT + i, v = map[k]; if (v < 0) continue;
    const il = i > 0 && map[k - 1] >= 0 ? k - 1 : k, ir = i < NT - 1 && map[k + 1] >= 0 ? k + 1 : k;
    const jd = j > 0 && map[k - NT] >= 0 ? k - NT : k, ju = j < NR - 1 && map[k + NT] >= 0 ? k + NT : k;
    const a = [gx[ir] - gx[il], H[ir] - H[il], gz[ir] - gz[il]], b = [gx[ju] - gx[jd], H[ju] - H[jd], gz[ju] - gz[jd]];
    let n = V.cross(b, a); if (n[1] < 0) n = V.scale(n, -1);
    n = V.norm(n);
    const s = S[k];
    P[v * 3] = gx[k]; P[v * 3 + 1] = base + H[k] - 0.002 * sm(0, -0.008, SD[k]); P[v * 3 + 2] = gz[k];
    Nn.set(n, v * 3); C.set(albedo(gx[k], gz[k], s), v * 3);
    U[v * 2] = s.aa; U[v * 2 + 1] = s.heat;
  }
  const I = [];
  for (let j = 0; j < NR - 1; j++) for (let i = 0; i < NT - 1; i++) if (keep[j * (NT - 1) + i]) {
    const a = map[j * NT + i], b = map[j * NT + i + 1], c = map[(j + 1) * NT + i + 1], d = map[(j + 1) * NT + i];
    I.push(a, b, c, a, c, d);
  }
  const Ia = new Uint32Array(I);
  for (let t = 0; t < Ia.length; t += 3) {   // winding agrees with up
    const a = Ia[t] * 3, b = Ia[t + 1] * 3, c = Ia[t + 2] * 3;
    const gy = (P[b + 2] - P[a + 2]) * (P[c] - P[a]) - (P[b] - P[a]) * (P[c + 2] - P[a + 2]);
    if (gy < 0) { const tmp = Ia[t + 1]; Ia[t + 1] = Ia[t + 2]; Ia[t + 2] = tmp; }
  }
  return { mesh: K.rawMesh(P, Nn, U, C, Ia), samples: nv, grid: [NT, NR] };
}

/** Lava surfaces in the block's format: kind 0 ribbons (flank channel, tube under the skylights), kind 2 breakout toes. */
function buildOuterLava(ext, extraBo) {
  const D = LAVA_DIMS, base = D.base;
  const P = [], N = [], U = [], C = [], I = [];
  const ribbon = (line, from, to, wAt, yAt, along0 = 0) => {
    const NS = Math.max(8, Math.ceil((to - from) / 0.006)), NW = 18, s0 = P.length / 3;
    for (let i = 0; i <= NS; i++) {
      const len = from + (to - from) * (i / NS), a = line.at(len), w = wAt(len) + 0.014, side = [-a.d[1], a.d[0]];
      for (let j = 0; j <= NW; j++) {
        const u = (j / NW) * 2 - 1, x = a.p[0] + side[0] * u * w, z = a.p[1] + side[1] * u * w;
        P.push(x, base + yAt(len), z); N.push(0, 1, 0); U.push(along0 + len - from, u * w); C.push(1, wAt(len), 0);
      }
    }
    for (let i = 0; i < NS; i++) for (let j = 0; j < NW; j++) { const q = s0 + i * (NW + 1) + j; I.push(q, q + 1, q + NW + 2, q, q + NW + 2, q + NW + 1); }
  };
  ribbon(ext.chan, 0, ext.chan.total, ext.chanW, ext.chanL);
  for (const S of ext.skylights) ribbon(ext.tube, S.len - S.r * 1.3, S.len + S.r * 1.3, () => ext.tubeW, ext.lavaTube, 1.2 + S.len);
  for (const B of [...ext.breakouts, ...(extraBo || [])]) {
    const b0 = P.length / 3, BA = 48, BR = 10, bc = Math.cos(B.rot), bs = Math.sin(B.rot);
    const gy = (x, z) => ext.sample(x, z).h;
    const baseY = gy(B.x, B.z) + 0.004;
    P.push(B.x, base + baseY + 0.008, B.z); N.push(0, 1, 0); U.push(0, 0); C.push(0.15, B.a, 2);
    for (let r = 1; r <= BR; r++) for (let k = 0; k < BA; k++) {
      const a = (k / BA) * Math.PI * 2, rr = r / BR;
      const wob = 1 + 0.18 * Math.sin(a * 3 + B.rot * 5) * 0.8;
      const lx = Math.cos(a) * B.a * rr * wob, lz = Math.sin(a) * B.b * rr * wob;
      const x = B.x + lx * bc - lz * bs, z = B.z + lx * bs + lz * bc;
      const y = Math.max(baseY, gy(x, z) + 0.003) + 0.009 * Math.sqrt(Math.max(0, 1 - rr * rr));
      P.push(x, base + y, z); N.push(0, 1, 0); U.push(lx * (0.12 / B.a), lz * (0.07 / B.b)); C.push(0.15, B.a, 2);
    }
    for (let k = 0; k < BA; k++) I.push(b0, b0 + 1 + k, b0 + 1 + ((k + 1) % BA));
    for (let r = 1; r < BR; r++) for (let k = 0; k < BA; k++) {
      const a = b0 + 1 + (r - 1) * BA + k, b = b0 + 1 + (r - 1) * BA + (k + 1) % BA;
      I.push(a, b, b + BA, a, b + BA, a + BA);
    }
  }
  const m = K.rawMesh(P, N, U, C, I);
  const Pp = m.positions, Ii = m.indices;
  for (let t = 0; t < Ii.length; t += 3) {
    const a = Ii[t] * 3, b = Ii[t + 1] * 3, c = Ii[t + 2] * 3;
    const gy = (Pp[b + 2] - Pp[a + 2]) * (Pp[c] - Pp[a]) - (Pp[b] - Pp[a]) * (Pp[c + 2] - Pp[a + 2]);
    if (gy < 0) { const tmp = Ii[t + 1]; Ii[t + 1] = Ii[t + 2]; Ii[t + 2] = tmp; }
  }
  E.computeNormals(m);
  return m;
}

/** The block's clinker shape (lava-field.js clinkerMesh) with a detail choice: 1 as the block, 0 for far / tiny pieces. */
function clinker(r, R, spike = 0.45, detail = 1) {
  if (detail >= 1) return LI.clinkerMesh(r, R, spike);
  const NZ = CL_NZ;
  const sd = R() * 100;
  const s = [0.8 + 0.5 * R(), 0.5 + 0.4 * R(), 0.8 + 0.45 * R()];
  const m = E.icosphere({ radius: 1, detail: 0, flat: true, displace: (v) => spike * (Math.abs(NZ.simplex3(v[0] * 2.3 + sd, v[1] * 2.3, v[2] * 2.3)) - 0.25) + 0.15 * NZ.simplex3(v[0] * 5 - sd, v[1] * 5, v[2] * 5) });
  const Q = m.positions;
  for (let i = 0; i < Q.length; i += 3) { Q[i] *= r * s[0]; Q[i + 1] *= r * s[1]; Q[i + 2] *= r * s[2]; }
  E.computeNormals(m);
  const N = m.normals;
  for (let t = 0; t < m.indices.length; t += 3) {
    const a = m.indices[t] * 3, b = m.indices[t + 1] * 3, c = m.indices[t + 2] * 3;
    const g = V.norm(V.cross([Q[b] - Q[a], Q[b + 1] - Q[a + 1], Q[b + 2] - Q[a + 2]], [Q[c] - Q[a], Q[c + 1] - Q[a + 1], Q[c + 2] - Q[a + 2]]));
    for (const v of [a, b, c]) { N[v] = g[0]; N[v + 1] = g[1]; N[v + 2] = g[2]; }
  }
  m.bounds = E.computeBounds(Q);
  m.half = r * s[1];
  return m;
}
const CL_NZ = E.makeNoise(9191);

/** The block's clinker generator on the outer a'a ground, spatter on the channel banks, sulphur at the outer vents. */
function buildOuterRocks(ext, shape, pal, seed, cam, lim, o) {
  const R = LI.rng(seed + 121);
  const clink = new LI.Batch(), sulB = new LI.Batch();
  const NZ = E.makeNoise(9191);
  const aaC = E.color(pal.aa), aaR = E.color(pal.aaRust), scorch = E.color(pal.scorch), fresh = E.color(pal.fresh);
  const clPaint = (p) => mul3(mix3(aaC, aaR, cl(0.4 + 0.9 * NZ.simplex3(p[0] * 60, p[1] * 60, p[2] * 60))), 0.75 + 0.5 * NZ.value3(p[0] * 300, p[1] * 300, p[2] * 300));
  const spPaint = (p) => mix3(fresh, scorch, cl(0.5 + NZ.simplex3(p[0] * 40, p[1] * 40, p[2] * 40)));
  const place = (B, m, x, z, paint, sink = 0.35, tilt = 0.7) => {
    const y = ext.sample(x, z).h + m.half * (1 - 2 * sink);
    B.add(m, E.mat4.multiply(E.mat4.translation([x, y, z]), E.mat4.multiply(E.mat4.rotY(R() * 6.28), E.mat4.multiply(E.mat4.rotX(R.s() * tilt), E.mat4.rotZ(R.s() * tilt)))), paint);
  };
  let n = 0;
  const maxN = o.clinkers ?? 1400;
  // the block: ~1150 clinkers, nearly all on its ~1 unit² of a'a; a few along the channel banks
  K.scatter(cam, lim, seed + 41, o.rockReach ?? 6, 1400, (x, z, d) => {
    if (n >= maxN) return;
    if (ext.sdf(x, z) < 0.04) return;
    const aa = ext.aaAt(x, z);
    const want = (aa * 0.95 + 0.015) * (1 / (1 + (d / 3.2) ** 2));
    if (R() > want) return;
    const s = ext.sample(x, z);
    if (s.lava || s.heat > 0.7) return;
    const big = s.aa > 0.5 ? R() * R() : R() * R() * R();
    place(clink, clinker(0.008 + 0.03 * big, R, 0.45, d > 2.2 ? 0 : 1), x, z, clPaint, 0.3);
    n++;
  });
  // spatter clots on the flank channel's levees
  for (let k = 0; k < 160; k++) {
    const len = R() * ext.chan.total, a = ext.chan.at(len), w = ext.chanW(len) + 0.03 + 0.03 * R(), sgn = R() < 0.5 ? -1 : 1;
    const x = a.p[0] - a.d[1] * w * sgn, z = a.p[1] + a.d[0] * w * sgn;
    place(clink, clinker(0.01 + 0.018 * R(), R, 0.15, 0), x, z, spPaint, 0.4, 0.4);
  }
  // sulphur crusts around the outer vents in view
  const sul = E.color(pal.sulphur), sulD = E.color(pal.sulphurDark);
  const seen = new Set();
  const { eye } = K.camFrame(cam);
  const inView = K.inWedge(cam, lim, 1);
  for (let cj = -12; cj <= 12; cj++) for (let ci = -12; ci <= 12; ci++) {
    const f = ext.featsOf(ci, cj);
    for (const v of f.vents) {
      const key = v.x + ',' + v.z; if (seen.has(key)) continue; seen.add(key);
      if (ext.sdf(v.x, v.z) < 0.3 || Math.hypot(v.x - eye[0], v.z - eye[2]) > 4.5 || !inView(v.x, v.z)) continue;
      for (let k = 0; k < 70; k++) {
        const a = R() * 6.28, d = 0.015 + 0.08 * Math.sqrt(R()) * v.k;
        const x = v.x + Math.cos(a) * d, z = v.z + Math.sin(a) * d;
        place(sulB, clinker(0.003 + 0.006 * R(), R, 0.6, 0), x, z, (p) => mix3(sulD, sul, cl(0.5 + NZ.simplex3(p[0] * 200, p[1] * 200, p[2] * 200))), 0.4, 1);
      }
    }
  }
  return { clinker: clink.empty ? null : clink.mesh(), sulphur: sulB.empty ? null : sulB.mesh(), count: n };
}

// ───────────────────────────── createLavaFieldExtended ─────────────────────────────
/**
 * opts: seed (4), palette, flow / glow / plate / light / haze / fx (as the block), camera (partial lavaExtendedCamera()
 *       args or OrbitCamera options: the grid is culled to its view wedge), dtheta (0.0062), rMax (14), clinkers (1400),
 *       outline (false), wedgeMargin (0.22), autoUpdate (true)
 * Returns { update, onPointer, dispose, ready, stats, camera, viewport, block, setOutline(on) }.
 */
export function createLavaFieldExtended(engine, scene, opts = {}) {
  const t0 = performance.now();
  const seed = opts.seed ?? 4;
  const D = LAVA_DIMS, base = D.base;
  const camOpt = opts.camera && opts.camera.target ? { ...lavaExtendedCamera(), ...opts.camera } : lavaExtendedCamera(opts.camera || {});
  const lim = (camOpt.fov * Math.PI) / 360 + (opts.wedgeMargin ?? 0.22);

  const block = createLavaField(engine, scene, { extended: true, seed, palette: opts.palette, flow: opts.flow, glow: opts.glow, plate: opts.plate,
    light: opts.light, haze: opts.haze, fx: opts.fx, shimmer: opts.shimmer, environment: false, autoUpdate: opts.autoUpdate });
  if (opts.environment !== false) scene.setEnvironment({ ...LAVA_EXT_ENV, ...(opts.env || {}) });
  const pal = block.pal, shape = block.shape;
  const tBlock = performance.now();
  const ext = makeExtendedShape(shape, seed, camOpt.yaw);
  const terr = buildOuterTerrain(ext, shape, pal, camOpt, lim, opts);
  const tTerr = performance.now();
  // hashed breakouts in view (near enough to matter), their lava toes drawn with the block's lava shader
  const extraBo = [];
  {
    const { eye: e0 } = K.camFrame(camOpt), inView = K.inWedge(camOpt, lim, 1);
    const ci0 = Math.floor(e0[0] / ext.TC), cj0 = Math.floor(e0[2] / ext.TC);
    for (let cj = cj0 - 9; cj <= cj0 + 9; cj++) for (let ci = ci0 - 9; ci <= ci0 + 9; ci++) for (const B of ext.featsOf(ci, cj).bo) {
      if (ext.sdf(B.x, B.z) < 0.6 || Math.hypot(B.x - e0[0], B.z - e0[2]) > 8 || !inView(B.x, B.z)) continue;
      extraBo.push(B);
    }
  }
  const lava = buildOuterLava(ext, extraBo);
  const rocks = buildOuterRocks(ext, shape, pal, seed, camOpt, lim, opts);
  const tRocks = performance.now();
  // proxy (shadow caster, as the block's): the near outer terrain sunk 3 mm
  const { eye } = K.camFrame(camOpt);
  let proxy = null;
  {
    const P = terr.mesh.positions, I = terr.mesh.indices, keepI = [];
    for (let t = 0; t < I.length; t += 3) { const a = I[t] * 3; if (Math.hypot(P[a] - eye[0], P[a + 2] - eye[2]) < (opts.proxyReach ?? 5)) keepI.push(I[t], I[t + 1], I[t + 2]); }
    if (keepI.length) { const Pp = new Float32Array(P); for (let k = 1; k < Pp.length; k += 3) Pp[k] -= 0.003; proxy = K.rawMesh(Pp, terr.mesh.normals, terr.mesh.uvs, terr.mesh.colors, keepI); }
  }
  block.addMeshes({ terrain: terr.mesh, lava });
  const items = [];
  const add = (m, mat, tr) => { const it = scene.add(m, mat, tr); items.push(it); return it; };
  if (proxy) add(proxy, { color: '#FFFFFF', roughness: 0.6, specular: 0.6 });
  if (rocks.clinker) add(rocks.clinker, { color: '#FFFFFF', roughness: 0.88, specular: 0.6 }, { position: [0, base, 0] });
  if (rocks.sulphur) add(rocks.sulphur, { color: '#FFFFFF', roughness: 0.55, specular: 0.8, emissive: '#3A2C00', emissiveStrength: 0.25 }, { position: [0, base, 0] });
  // lights (the block has 4 of 8): the flank channel, the outer skylight nearest the eye, the breakout fan
  const lightK = opts.light ?? 0.62, hazeK = opts.haze ?? 0.25;
  const lights = [];
  {
    const cm = ext.chan.at(ext.chan.total * 0.55);
    const S = ext.skylights[0], B = ext.breakouts[0];
    const defs = [
      { p: [cm.p[0], base + ext.chanL(ext.chan.total * 0.55) + 0.25, cm.p[1]], i: 1.1, r: 1.6, h: hazeK * 0.6, hr: 0.3 },
      { p: [S.x, base + ext.lavaTube(S.len) + 0.12, S.z], i: 0.45, r: 0.8, h: hazeK * 0.8, hr: 0.18 },
      { p: [B.x, base + ext.sample(B.x, B.z).h + 0.14, B.z], i: 0.5, r: 1.0, h: hazeK * 0.5, hr: 0.15 },
    ];
    for (const L of defs) if (scene.lights.length < 8) lights.push(scene.addLight({ type: 'point', position: L.p, color: '#FF7424', intensity: L.i * lightK, radius: L.r, size: 0.08, haze: L.h, hazeRadius: L.hr }));
  }
  // embers / smoke off the outer lava (the block's particle system has room for 8 sources)
  {
    const cm = ext.chan.at(ext.chan.total * 0.4), S = ext.skylights[0];
    block.addFx({ sources: [[cm.p[0], base + ext.chanL(ext.chan.total * 0.4) + 0.005, cm.p[1], 0.06]].concat(S ? [] : []) });
  }
  const tItems = performance.now();
  const prevFit = scene.shadow.fit;
  scene.shadow.fit = opts.shadowFit || { center: [0, 0.4, 0], radius: 3.4 };

  const outline = K.makeOutline(engine, K.outlineMesh(D.slab.width / 2, D.slab.radius, (x, z) => base + ext.sample(x, z).h + 0.004), { on: !!opts.outline });
  const prevT = scene.onTransparent;
  const onTransparent = (ctx) => { if (prevT) prevT(ctx); outline.draw(ctx.pass, ctx); };
  scene.onTransparent = onTransparent;
  // light flicker for the outer lights (the block flickers its own)
  const baseI = lights.map((l) => l.intensity);
  const NZ = E.makeNoise(4242);
  const update = (t) => { lights.forEach((l, i) => { l.intensity = baseI[i] * (1 + 0.08 * NZ.simplex2(t * 1.3, i * 5 + 40) + 0.04 * NZ.simplex2(t * 6.1, i * 5 + 42)); }); };
  const prevUpdate = scene.update;
  if (opts.autoUpdate !== false) scene.update = (t, dt) => { if (prevUpdate) prevUpdate(t, dt); update(t, dt); };
  const ready = (async () => { const r = await Promise.all([block.ready, outline.ready]); return r.every(Boolean); })();

  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    if (scene.onTransparent === onTransparent) scene.onTransparent = prevT || null;
    if (opts.autoUpdate !== false && scene.update) scene.update = prevUpdate || null;
    for (const it of items) scene.remove(it);
    for (const l of lights) scene.removeLight(l);
    block.dispose();
    outline.dispose();
    scene.shadow.fit = prevFit;
    scene.changed();
  };
  const vc = (m) => (m ? m.positions.length / 3 : 0);
  const blockVerts = block.items.reduce((s, it) => s + vc(it.mesh), 0) + vc(block.geo.terrain) + vc(block.geo.terrain) * 0;
  const tEnd = performance.now();
  const stats = {
    buildMs: Math.round(tEnd - t0),
    phases: { block: Math.round(tBlock - t0), terrain: Math.round(tTerr - tBlock), lavaRocks: Math.round(tRocks - tTerr), items: Math.round(tItems - tRocks) },
    block: blockVerts, terrain: vc(terr.mesh), grid: terr.grid, proxy: vc(proxy), lava: vc(lava), clinkers: rocks.count, rockVertices: vc(rocks.clinker) + vc(rocks.sulphur),
    lights: scene.lights.length,
    vertices: blockVerts + vc(block.geo.terrain) + vc(terr.mesh) + vc(proxy) + vc(lava) + vc(rocks.clinker) + vc(rocks.sulphur),
  };
  return { update, onPointer: block.onPointer, dispose, ready, stats, camera: { ...camOpt }, viewport: LAVA_EXT_VIEWPORT, block, ext, items, setOutline: (on) => { outline.set(on); scene.changed(); } };
}

export const _lavaExtInternal = { makeExtendedShape, buildOuterTerrain, buildOuterLava, buildOuterRocks };
