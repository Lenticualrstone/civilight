// Civilight 3D prototype — "빙원" EXTENDED: the ice-field BLOCK (scenes/snowfield.js) kept exactly as the centre of a
// snowfield that continues outward in the same blizzard (full-bleed square background, no block).
//
// What is the same as the block (built by createSnowfield itself, extended mode):
//   seed, height function (swell, sastrugi along the wind, scallops, the drift bank along the pressure ridge, wind tails
//   and scours at the ice blocks), colour rule (snowfieldTerrainColor), the pressure ridge and the half-buried blocks
//   (same meshes and transmissive ice), palette, overcast light, the blizzard (same flakes, gusts, surges and whiteout
//   puffs — always on, now filling the whole frame) and the ground drift (saltation, spindrift, sheets).
// What is switched off: the side cut + bottom cap, the floor with its contact shadow.
// What is added around it:
//   • one terrain grid aligned with the block's own grid (the same grid points / heights / colours inside the
//     footprint), continued outward with growing cells; outside, the same raw height function runs on (sastrugi field)
//     with new pressure ridges (the block's ridge continued past both ends, one behind, one on each side), each with the
//     block's drift-bank profile, and half-buried ice blocks with their wind tails and scours, at the block's density;
//     all of it ramps in from zero at the old border;
//   • the back closes with a wind-built snow ridge (a drift escarpment with sastrugi on it) and a rising ice dome behind,
//     greyed by the storm: no sky in frame;
//   • the ice of the new ridges and blocks uses the block's generators (rafted extruded slabs + rubble, warped rounded
//     blocks) and the block's two ice materials;
//   • the blizzard's wrap box and the drift region are centred on the view and sized to cover the frame.
//
//   import { createSnowfieldExtended } from './scenes/snowfield-extended.js';
//   const x = createSnowfieldExtended(engine, scene, {});
//   const cam = new E.OrbitCamera({ ...x.camera, mode: 'tilt', tiltDeg: 1.5 });
//   const vp = engine.addViewport({ element, scene, camera: cam, ...x.viewport });
//   x.setOutline(true); x.dispose();

import * as E from '../engine.js';
import { createSnowfield, SNOWFIELD_DIMS, SNOWFIELD_BLOCKS, snowfieldTerrainColor, _snowfieldInternal as SI } from './snowfield.js';
import { cl, sm, rrSdf, axisCoords, camFrame, wedge, scatter, extCamera, gridMesh, outlineRibbon, createOutline } from './extend-terrain.js';

const V = E.vec3;
const D = SNOWFIELD_DIMS;
const YAW = 0.62;
const FW = [-Math.sin(YAW), -Math.cos(YAW)], RT = [Math.cos(YAW), -Math.sin(YAW)];
const AB = (a, b) => [a * FW[0] + b * RT[0], a * FW[1] + b * RT[1]];   // view coords (a: away from the camera, b: right) → world x, z

// ───────────────────────────── camera ─────────────────────────────
export function snowfieldExtendedCamera({ fov = 46, yaw = YAW, pitch = 0.34, distance = 2.85, tx = 0.0, ty = 0.42, tz = -0.05 } = {}) {
  return extCamera({ target: [tx, D.base + ty, tz], yaw, pitch, distance, fov, near: 0.04, far: 300 });
}
export const SNOWFIELD_EXT_VIEWPORT = { radius: 0 };

// ───────────────────────────── layout of the continued field ─────────────────────────────
function polyLen(line) { let L = 0; for (let i = 1; i < line.length; i++) L += Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]); return L; }
function polyInfo(line, x, z) {
  let best = 1e9, bu = 0, bt = [1, 0], acc = 0;
  const LEN = line.len;
  for (let i = 1; i < line.length; i++) {
    const [ax, az] = line[i - 1], [bx, bz] = line[i], dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz);
    const t = cl(((x - ax) * dx + (z - az) * dz) / (L * L));
    const d = Math.hypot(x - ax - dx * t, z - az - dz * t);
    if (d < best) { best = d; bu = (acc + t * L) / LEN; bt = [dx / L, dz / L]; }
    acc += L;
  }
  return { d: best, u: bu, t: bt };
}
function polyPoint(line, u) {
  let target = u * line.len;
  for (let i = 1; i < line.length; i++) {
    const [ax, az] = line[i - 1], [bx, bz] = line[i], L = Math.hypot(bx - ax, bz - az);
    if (target <= L || i === line.length - 1) { const t = cl(target / L); return { p: [ax + (bx - ax) * t, az + (bz - az) * t], t: [(bx - ax) / L, (bz - az) / L] }; }
    target -= L;
  }
  return { p: line[0], t: [1, 0] };
}
/** New pressure ridges (world x, z polylines), each with a peak scale; `prof(u)` 0..1 along it. */
function makeRidges() {
  const R = SI.RIDGE;
  const mk = (pts, peak, prof) => { const l = pts.map((p) => [...p]); l.len = polyLen(l); l.peak = peak; l.prof = prof; l.bbox = bbox(l, 0.6); return l; };
  const bbox = (l, m) => { let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const [x, z] of l) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); } return [x0 - m, x1 + m, z0 - m, z1 + m]; };
  const up = (u) => Math.sin(Math.PI * u) ** 1.3;
  return [
    // the block's ridge continued past its right end (it breaks into rubble at the cut, then rises again)
    mk([R[R.length - 1], [1.45, -0.42], [2.0, -0.5], [2.6, -0.78], [3.3, -0.9], [4.2, -1.25]], 1.0, (u) => sm(0.0, 0.25, u) * (0.55 + 0.45 * up(u))),
    // … and past its left end
    mk([R[0], [-1.45, 0.66], [-2.0, 0.72], [-2.7, 0.95], [-3.4, 1.0], [-4.2, 1.3]], 0.9, (u) => sm(0.0, 0.25, u) * (0.55 + 0.45 * up(u))),
    // a bigger ridge behind the block, across the whole view
    mk([AB(1.9, -5), AB(2.1, -3.2), AB(1.75, -1.6), AB(2.2, 0), AB(1.9, 1.5), AB(2.35, 3.2), AB(2.0, 5)], 1.5, (u) => 0.45 + 0.55 * Math.abs(Math.sin(u * 9.4 + 0.6))),
    // side ridges in front
    mk([AB(-0.4, -1.9), AB(-1.3, -2.3), AB(-2.2, -2.15), AB(-3.0, -2.6)], 0.8, up),
    mk([AB(0.4, 1.95), AB(-0.6, 2.35), AB(-1.6, 2.15), AB(-2.6, 2.6)], 0.8, up),
  ];
}
/** Half-buried blocks outside the footprint at the block's density (5 on 5.3 unit² ≈ 0.95 / unit²). */
function placeBlocks(ridges, cam, lim, seed, o) {
  const out = [];
  const { slab } = D, hw = slab.width / 2;
  const sizes = SNOWFIELD_BLOCKS;
  const dens = 0.95 * (o.blockDensity ?? 1);
  const fn = (x, z, d, rnd) => {
    if (out.length >= (o.blocks ?? 60)) return false;
    if (rrSdf(x, z, hw, hw, slab.radius) < 0.25) return;
    if (rnd() > dens * sm(9, 3, d) / fn.c) return;
    for (const l of ridges) if (polyInfo(l, x, z).d < 0.3) return;
    for (const b of out) if (Math.hypot(b[0] - x, b[1] - z) < 0.45) return;
    const t = sizes[Math.floor(rnd() * sizes.length)], k = 0.75 + 0.6 * rnd();
    out.push([x, z, t[2] * k, t[3] * k, t[4] * k, rnd() * 6.283, (rnd() - 0.5) * 0.8, (rnd() - 0.5) * 0.8]);
  };
  fn.c = 4;
  scatter(cam, lim, seed + 401, o.blockReach ?? 9, fn.c, fn);
  return out;
}

// ───────────────────────────── extended height (pure) ─────────────────────────────
export function makeSnowfieldExtShape(shape, ridges, blocks, seed = 4) {
  const { slab } = D, hw = slab.width / 2, r = slab.radius;
  const n = shape.noise, n2 = E.makeNoise(seed + 333);
  const ca = Math.cos(SI.WIND), sa = Math.sin(SI.WIND);
  const sdf = (x, z) => rrSdf(x, z, hw, hw, r);
  const rawAt = (x, z) => {
    const q = shape.raw(x, z), sd = sdf(x, z);
    if (sd <= 0) return q;
    const W = sm(0, 1.2, sd);
    let y = q.y, bank = q.bank;
    // banks along the new ridges (the block's profile: a Gaussian drift bank ~0.15 wide, scaled by the ridge)
    for (const l of ridges) {
      const bb = l.bbox; if (x < bb[0] || x > bb[1] || z < bb[2] || z > bb[3]) continue;
      const ri = polyInfo(l, x, z), w = 0.15 * Math.sqrt(l.peak);
      const g = Math.exp(-((ri.d / w) ** 2));
      if (g < 1e-3) continue;
      const amp = (0.036 + 0.014 * n.simplex2(x * 2.4, z * 2.4 + 1.3)) * l.peak * (0.35 + 0.65 * l.prof(ri.u));
      y += W * amp * g; bank = Math.max(bank, W * g);
    }
    // wind tails and scours of the new blocks (the block's rule)
    for (const [bx, bz, bw, bh, bd] of blocks) {
      if (Math.abs(x - bx) > 1.0 || Math.abs(z - bz) > 1.0) continue;
      const ds = (x - bx) * ca + (z - bz) * sa, dt = -(x - bx) * sa + (z - bz) * ca, sz = Math.max(bw, bd);
      if (ds > 0) y += W * bh * 0.32 * Math.exp(-((dt / (sz * 0.42)) ** 2)) * Math.exp(-ds / (sz * 2.2)) * sm(0, sz * 0.4, ds);
      else y -= W * 0.008 * Math.exp(-((dt / (sz * 0.6)) ** 2)) * Math.exp(ds / (sz * 0.7)) * sm(0, sz * 0.3, -ds);
    }
    // the back: a wind-built drift escarpment (cornice lip, scalloped face) and an ice dome rising behind it
    const a = x * FW[0] + z * FW[1], b = x * RT[0] + z * RT[1];
    const edge = 3.3 + 0.35 * n2.fbm2(b * 0.35 + 1.1, 0.7, { octaves: 3 });
    const face = sm(edge - 0.9, edge + 0.15, a);
    const top = 0.62 + 0.2 * n2.fbm2(x * 0.4 - 2.1, z * 0.4 + 5.2, { octaves: 3 });
    const lip = 0.06 * Math.exp(-(((a - edge - 0.08) / 0.12) ** 2));
    const dome = sm(4.0, 13, a) * (2.4 + 0.8 * n2.fbm2(x * 0.08, z * 0.08, { octaves: 3 }));
    // low swells between the ridges (the plain is not perfectly flat further out)
    const swell = 0.05 * n2.fbm2(x * 0.45 + 3.3, z * 0.45 - 1.1, { octaves: 3 });
    y += W * (face * top + lip * face + dome + swell * sm(0.5, 2, sd));
    // sastrugi grow a little on the open field outside (the block's own field is sheltered by the ridge)
    return { y, crest: q.crest, env: q.env, bank };
  };
  return { rawAt, heightAt: (x, z) => rawAt(x, z).y, sdf };
}

// ───────────────────────────── terrain ─────────────────────────────
function buildTerrain(shape, ext, pal, cam, lim, o) {
  const { slab, nx } = D, dx = slab.width / nx;
  const xs = axisCoords(slab.width, nx, o.terrainFine ?? 40, o.terrainRatio ?? 1.03, o.terrainExtent ?? 120), zs = xs;
  const NX = xs.length, NZ = zs.length, NN = NX * NZ;
  const keep = wedge(xs, zs, cam, lim, o.nearR2 ?? 9);
  const used = new Uint8Array(NN);
  for (let j = 0; j < NZ - 1; j++) for (let i = 0; i < NX - 1; i++) if (keep(i, j)) { const a = j * NX + i; used[a] = used[a + 1] = used[a + NX] = used[a + NX + 1] = 1; }
  const need = new Uint8Array(NN);
  for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) if (used[j * NX + i])
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const ii = i + a, jj = j + b; if (ii >= 0 && jj >= 0 && ii < NX && jj < NZ) need[jj * NX + ii] = 1; }
  const Q = new Array(NN), Hn = new Float32Array(NN);
  for (let k = 0; k < NN; k++) if (need[k]) { const q = ext.rawAt(xs[k % NX], zs[(k / NX) | 0]); Hn[k] = q.y; if (used[k]) Q[k] = q; }
  // inside (and on) the footprint: the block's own normal (central differences of the height function at ±e; the block
  // uses e = 0.004, here e = dx / 2 = 0.00399 so that H(x - e) is the half-step sample of the previous grid column —
  // two height samples per vertex instead of four, the same normal to 0.2 %)
  const H0 = shape.height, e = dx / 2;
  const inner = (i, j) => ext.sdf(xs[i], zs[j]) < 0.03;
  const HX = new Float32Array(NN).fill(NaN), HZ = new Float32Array(NN).fill(NaN);
  const hx = (i, j) => { const k = j * NX + i; if (Number.isNaN(HX[k])) HX[k] = H0(xs[i] + e, zs[j]); return HX[k]; };
  const hz = (i, j) => { const k = j * NX + i; if (Number.isNaN(HZ[k])) HZ[k] = H0(xs[i], zs[j] + e); return HZ[k]; };
  const color = snowfieldTerrainColor(shape, pal);
  const mesh = gridMesh(xs, zs, keep, (i, j, v, P, N, U, C) => {
    const k = j * NX + i, x = xs[i], z = zs[j], q = Q[k];
    let nrm;
    if (inner(i, j)) {
      const xm = hx(i - 1, j), zm = hz(i, j - 1);
      nrm = V.norm([-(hx(i, j) - xm) / (2 * e), 1, -(hz(i, j) - zm) / (2 * e)]);
    }
    else {
      const il = Math.max(0, i - 1), ir = Math.min(NX - 1, i + 1), jd = Math.max(0, j - 1), ju = Math.min(NZ - 1, j + 1);
      nrm = V.norm([-(Hn[j * NX + ir] - Hn[j * NX + il]) / (xs[ir] - xs[il]), 1, -(Hn[ju * NX + i] - Hn[jd * NX + i]) / (zs[ju] - zs[jd])]);
    }
    P[v * 3] = x; P[v * 3 + 1] = q.y; P[v * 3 + 2] = z;
    N.set(nrm, v * 3); C.set(color(x, z, q), v * 3); U[v * 2] = q.crest; U[v * 2 + 1] = q.bank;
  });
  return { mesh, grid: [NX, NZ] };
}

// ───────────────────────────── ice of the continued field (the block's generators) ─────────────────────────────
function buildExtIce(ext, ridges, blocks, seed, cam, lim) {
  const rng = E.makeNoise(seed + 777), rand = rng.rand, parts = [], bl = [];
  const { eye, fwd, right } = camFrame(cam);
  const inView = (x, z, pad) => {   // horizontal view wedge (+ pad), within 14 units (the storm hides the rest)
    const dx = x - eye[0], dz = z - eye[2], d = Math.hypot(dx, dz);
    if (d > 14) return false;
    return d < 1.2 || Math.abs(Math.atan2(dx * right[0] + dz * right[1], dx * fwd[0] + dz * fwd[1])) < lim + pad / Math.max(d, 0.5);
  };
  const H = { height: ext.heightAt };
  const spacing = polyLen(SI.RIDGE) / 34;   // the block's slab spacing along its ridge
  for (const l of ridges) {
    const steps = Math.round(l.len / spacing);
    for (let i = 0; i < steps; i++) {
      const u = (i + 0.5 + (rand() - 0.5) * 0.7) / steps;
      const { p, t } = polyPoint(l, u), nrm = [-t[1], t[0]];
      if (ext.sdf(p[0], p[1]) < 0.12) continue;   // the block's own ridge stays as it is
      if (!inView(p[0], p[1], 0.3)) { for (let k = 0; k < 12; k++) rand(); continue; }
      const peak = (0.04 + 0.15 * (0.75 + 0.35 * rng.simplex2(u * 7.1 * l.len / 2, 2.3))) * l.peak * l.prof(u);
      const reps = 1 + (rand() < 0.55 ? 1 : 0) + (peak > 0.1 && rand() < 0.5 ? 1 : 0);
      for (let k = 0; k < reps; k++) {
        const off = (rand() - 0.5) * 0.1 * Math.sqrt(l.peak);
        const x = p[0] + nrm[0] * off + t[0] * (rand() - 0.5) * 0.03, z = p[1] + nrm[1] * off + t[1] * (rand() - 0.5) * 0.03;
        const above = peak * (k === 0 ? 1 : 0.55 + 0.3 * rand()) * (0.65 + 0.45 * rand());
        const tilt = (rand() < 0.5 ? -1 : 1) * (0.18 + 0.6 * rand());
        const hVis = above / Math.max(0.35, Math.cos(tilt));
        const h = hVis + 0.07, w = 0.06 + 0.09 * rand() + 0.04 * (peak / 0.15), th = 0.018 + 0.022 * rand();
        const m = E.extrude(SI.slabOutline(w, h, rand), { depth: th, bevel: Math.min(0.005, th * 0.25), bevelSegments: 2, color: '#FFFFFF' });
        const g = SI.groundMin(H, x, z, w * 0.4);
        const yaw = Math.atan2(-t[1], t[0]) + (rand() - 0.5) * 0.6;
        const yc = g + Math.cos(tilt) * (h / 2 - 0.07);
        parts.push(E.transformMesh(m, E.mat4.trs([x, yc, z], [tilt, yaw, (rand() - 0.5) * 0.25])));
      }
    }
    // rubble along the ridge foot (the block: 46 chunks on its ridge)
    const nr = Math.round(46 * l.len / polyLen(SI.RIDGE));
    for (let i = 0; i < nr; i++) {
      const u = rand(), { p, t } = polyPoint(l, u), nrm = [-t[1], t[0]];
      const off = (rand() < 0.5 ? -1 : 1) * (0.05 + 0.1 * rand()) * Math.sqrt(l.peak);
      const x = p[0] + nrm[0] * off, z = p[1] + nrm[1] * off, rad = (0.012 + 0.02 * rand() ** 1.5) * Math.sqrt(l.peak);
      if (ext.sdf(x, z) < 0.05 || !inView(x, z, 0.1)) continue;
      const m = E.icosphere({ radius: rad, detail: 1, flat: true, color: '#FFFFFF',
        displace: (v) => 0.28 * rng.simplex3(v[0] * 2.3 + i * 1.9, v[1] * 2.3, v[2] * 2.3) });
      parts.push(E.transformMesh(m, E.mat4.trs([x, ext.heightAt(x, z) + rad * 0.1, z], [rand() * 3, rand() * 6.283, rand() * 3], [1.3, 0.7, 1])));
    }
  }
  for (const [x, z, w, h, d, yaw, tx, tz] of blocks) {
    const m = E.roundedBox({ width: w, height: h, depth: d, radius: Math.min(w, h, d) * 0.14, segments: 4, color: '#FFFFFF' });
    const P = m.positions, amp = Math.min(w, h, d) * 0.07;
    for (let k = 0; k < P.length; k += 3) {
      const px = P[k] * 9 + x * 13, py = P[k + 1] * 9, pz = P[k + 2] * 9 + z * 13;
      P[k] += amp * rng.simplex3(px, py, pz); P[k + 1] += amp * rng.simplex3(px + 17, py, pz); P[k + 2] += amp * rng.simplex3(px, py + 31, pz);
    }
    m.bounds = E.computeBounds(P);
    const g = SI.groundMin(H, x, z, Math.max(w, d) * 0.45);
    bl.push(E.transformMesh(m, E.mat4.trs([x, g + h * 0.08, z], [tx, yaw, tz])));
  }
  return { ridge: parts.length ? E.mergeMeshes(parts) : null, blocks: bl.length ? E.mergeMeshes(bl) : null };
}

// ───────────────────────────── createSnowfieldExtended ─────────────────────────────
/**
 * opts: seed (4), palette, blizzard (1), drift (1), speed (1), haze (1), iceDepth (0.2), camera (partial
 *       snowfieldExtendedCamera() args or full OrbitCamera options), blocks (60) / blockDensity (1), outline (false),
 *       stormL (3.6: half size of the blizzard wrap box), wedgeMargin (0.3), autoUpdate, environment
 * Returns { update, onPointer, dispose, ready, stats, camera, viewport, block, ext, setOutline, setBlizzard, setDrift }.
 */
export function createSnowfieldExtended(engine, scene, opts = {}) {
  const t0 = performance.now();
  const seed = opts.seed ?? 4, base = D.base;
  const camOpt = opts.camera && opts.camera.target ? { ...snowfieldExtendedCamera(), ...opts.camera } : snowfieldExtendedCamera(opts.camera || {});
  const lim = (camOpt.fov * Math.PI) / 360 + (opts.wedgeMargin ?? 0.3);
  const shape = SI.makeShape(seed);
  const ridges = makeRidges();
  const blocksExt = placeBlocks(ridges, camOpt, lim, seed, opts);
  const ext = makeSnowfieldExtShape(shape, ridges, blocksExt, seed);
  // storm and drift centred on the view
  const { eye } = camFrame(camOpt);
  const L = opts.stormL ?? 3.6, ahead = L * 0.72;
  const cx = eye[0] + FW[0] * ahead, cz = eye[2] + FW[1] * ahead;
  const block = createSnowfield(engine, scene, {
    extended: true, seed, palette: opts.palette, blizzard: opts.blizzard, drift: opts.drift, speed: opts.speed, haze: opts.haze,
    iceDepth: opts.iceDepth, environment: opts.environment, autoUpdate: opts.autoUpdate,
    storm: { cx, cz, L, top: opts.stormTop ?? 1.6, near: 0.25, far: [3.5, 8.0] },
    driftRegion: { cx, cz, hw: L * 0.9, hd: L * 0.9, r: 1.2, nh: 257, scale: opts.driftScale ?? 4.5,
      height: ext.heightAt, crest: (x, z) => Math.min(1, ext.rawAt(x, z).crest * 1.2) },
  });
  const pal = block.pal;
  const tBlock = performance.now();
  const terr = buildTerrain(shape, ext, pal, camOpt, lim, opts);
  const tTerr = performance.now();
  const ice = buildExtIce(ext, ridges, blocksExt, seed, camOpt, lim);
  const tIce = performance.now();
  const items = [];
  const add = (m, mat, tr) => { const it = scene.add(m, mat, tr); items.push(it); return it; };
  add(terr.mesh, { color: '#FFFFFF', roughness: 0.82, specular: 0.55 }, { position: [0, base, 0] });   // the block terrain's material
  const iceMat = {
    color: pal.ice, roughness: 0.2, clearcoat: 0.3, clearcoatRoughness: 0.14, specular: 1,
    transmission: 0.82, ior: 1.31, thickness: 0.25, refraction: 0.9,
    attenuationColor: pal.iceDeep, attenuationDistance: opts.iceDepth ?? 0.2, scatter: 0.8, dispersion: 0.006, innerFaces: true,
  };
  if (ice.ridge) add(ice.ridge, iceMat, { position: [0, base, 0] });
  if (ice.blocks) add(ice.blocks, { ...iceMat, color: pal.block, roughness: 0.42, clearcoat: 0.15, clearcoatRoughness: 0.3,
    attenuationDistance: (opts.iceDepth ?? 0.2) * 1.5, scatter: 1.0 }, { position: [0, base, 0] });
  const prevFit = scene.shadow.fit;
  scene.shadow.fit = opts.shadowFit || { center: [cx * 0.5, 0.5, cz * 0.5], radius: 4.2 };
  const outline = createOutline(engine, scene, outlineRibbon(D.slab.width / 2, D.slab.radius, (x, z) => base + ext.heightAt(x, z) + 0.006), !!opts.outline, 'snowfield-ext-outline');
  const ready = Promise.all([block.ready, outline.ready]).then(([a, b]) => !!(a && b));

  const dispose = () => {
    for (const it of items) scene.remove(it);
    scene.shadow.fit = prevFit;
    outline.dispose();
    block.dispose();
    scene.changed();
  };
  const vc = (m) => (m ? m.positions.length / 3 : 0);
  const blockVerts = block.items.reduce((s, it) => s + vc(it.mesh), 0);
  const particles = (block.stats.flakes + block.stats.drift) * 6;
  const stats = {
    buildMs: Math.round(performance.now() - t0),
    phases: { block: Math.round(tBlock - t0), terrain: Math.round(tTerr - tBlock), ice: Math.round(tIce - tTerr) },
    vertices: vc(terr.mesh) + vc(ice.ridge) + vc(ice.blocks) + blockVerts + particles,
    terrain: vc(terr.mesh), terrainGrid: terr.grid, iceVertices: vc(ice.ridge) + vc(ice.blocks), blocks: blocksExt.length, block: blockVerts,
    flakes: block.stats.flakes, drift: block.stats.drift, particleVertices: particles,
  };
  return {
    update: block.update, onPointer: () => false, dispose, ready, stats, camera: { ...camOpt }, viewport: SNOWFIELD_EXT_VIEWPORT,
    block, ext, items, setOutline: (on) => outline.set(on), setBlizzard: block.setBlizzard, setDrift: block.setDrift,
  };
}

export const _snowfieldExtInternal = { makeRidges, placeBlocks, makeSnowfieldExtShape, buildTerrain, buildExtIce };
