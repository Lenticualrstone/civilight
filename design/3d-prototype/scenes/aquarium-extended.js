// Civilight 3D prototype — "아쿠아리움" EXTENDED: the aquarium BLOCK (scenes/aquarium.js) kept exactly as the centre of
// a world whose water continues past the (now absent) glass. Full-bleed square background, the camera in the water.
//
// The same as the block (built by createAquarium itself, extended mode): seed, sand height function and colours,
// the slate rocks (same placement and displacement; smooth instead of faceted), pebbles, kelp and seagrass, the tetra
// school, palette, sun and environment, the caustic pattern and the light shafts.
// Switched off: glass / water body, sand cut sides and bottom cap, the floor with its contact shadow.
// Added around it:
//   • one sand grid aligned with the block's own sand grid (the same grid points, hence the same heights, normals and
//     colours inside the footprint), cells growing outward, culled to the camera's view wedge; outside, the same
//     height function with soft undulation and, a few units behind, a rising rocky slope and side ridges (the back
//     is closed by near landform); every extension ramps in from zero at the old border;
//   • more slate rocks and pebbles (the block's generator: same displacement, same material), more kelp holdfasts and
//     seagrass clumps (the block's blade generator and sway shader), two more tetra schools (the block's fish mesh and
//     shader) — at the block's density;
//   • the water itself: a full-screen volume (scenes/underwater-extend.js) — extinction, a far haze into clear cold
//     blue, caustics on everything, light shafts, the rippled underside of the surface at the top.
//
//   import { createAquariumExtended } from './scenes/aquarium-extended.js';
//   const x = createAquariumExtended(engine, scene, {});
//   const cam = new E.OrbitCamera({ ...x.camera, mode: 'tilt', tiltDeg: 1.5 });
//   const vp = engine.addViewport({ element, scene, camera: cam, ...x.viewport });
//   x.setOutline(true); x.dispose();

import * as E from '../engine.js';
import { createAquarium, AQUARIUM_DIMS, AQUARIUM_ENV, sandColor, _aquariumInternal as AI } from './aquarium.js';
import { uwCamera, camFrame, viewTest, axisCoords, wedge, buildGround, mergeFast, createWaterVolume, pipeKit, rrSdf, sm, cl } from './underwater-extend.js';

const V = E.vec3;
const MAX_FISH = AI.MAX_FISH;

export const AQUARIUM_EXT_CAMERA = uwCamera({ yaw: 0.62, dist: 2.9, eyeY: 0.95, target: [0, 0.48, 0], fov: 55 });
export const AQUARIUM_EXT_VIEWPORT = { radius: 0, grade: { saturation: 1.04, contrast: 1.03, vignette: 0.12 } };
export const AQUARIUM_EXT_WATER = {
  sigma: [0.3, 0.085, 0.05], haze: 11, top: '#3EAAE0', hor: '#1A70BA', low: '#0C4C84', sky: '#F2FAFF',
  caustics: 1.2, causticScale: 6, causticSharp: 8, waves: 0.0022, shafts: 0.9,
};

/** The block's sand continued: same function inside, undulation + backdrop slope outside (ramped from the border). */
export function makeExtendedSand(shape, seed) {
  const D = AQUARIUM_DIMS, hw = D.slab.width / 2, hd = D.slab.depth / 2, r = D.slab.radius;
  const n = shape.noise, n2 = E.makeNoise(seed + 503);
  const sdf = (x, z) => rrSdf(x, z, hw, hd, r);
  const ripple = (x, z) => 0.0032 * Math.sin((x * 0.8 - z * 0.6) * 38 + 2.2 * n.fbm2(x * 3, z * 3, { octaves: 2 }));
  const back = (x, z) => -(0.55 * x + 0.83 * z), side = (x, z) => 0.83 * x - 0.55 * z;
  // landform: 0 near the block, a rocky slope rising behind and ridges at the sides
  const land = (x, z) => {
    const b = back(x, z), a = side(x, z);
    const wob = 0.6 * n2.fbm2(x * 0.22 + 3, z * 0.22 - 1, { octaves: 3 });
    const slope = sm(2.1, 6.5, b + wob) * (1.25 + 0.6 * n2.fbm2(x * 0.35 - 2, z * 0.35 + 5, { octaves: 4 }));
    const ridges = sm(3.2, 7.5, Math.abs(a) + wob) * (0.9 + 0.5 * n2.fbm2(x * 0.3 + 7, z * 0.3, { octaves: 3 })) * sm(-3.5, 0.5, b);
    return Math.max(slope, ridges);
  };
  const heightAt = (x, z, cell = 0.0179) => {
    const sd = sdf(x, z);
    const rk = 1 - sm(0.03, 0.07, cell);   // ripples fade where cells grow too large to carry them
    if (sd <= 0) return shape.height(x, z) - (1 - rk) * ripple(x, z);
    const W = sm(0, 1.6, sd);
    const und = 0.07 * n2.fbm2(x * 0.55 + 1.3, z * 0.55 - 4.1, { octaves: 3 }) + 0.02 * n2.fbm2(x * 2.1, z * 2.1, { octaves: 2 });
    return shape.height(x, z) - (1 - rk) * ripple(x, z) + W * und + sm(0.4, 2.0, sd) * land(x, z);
  };
  /** 0..1: how much of the slope / ridge landform is here (rock cover, kelp groves) */
  const landAt = (x, z) => { const sd = sdf(x, z); return sd <= 0 ? 0 : sm(0.4, 2.0, sd) * land(x, z); };
  return { heightAt, landAt, sdf, back, side, hw, hd, r };
}

export function createAquariumExtended(engine, scene, opts = {}) {
  const t0 = performance.now();
  const seed = opts.seed ?? 11;
  const D = AQUARIUM_DIMS, base = D.base, wl = base + D.level;
  const camOpt = opts.camera && opts.camera.target ? { ...AQUARIUM_EXT_CAMERA, ...opts.camera } : (opts.camera ? uwCamera({ yaw: 0.62, dist: 2.9, eyeY: 0.95, target: [0, 0.48, 0], fov: 55, ...opts.camera }) : AQUARIUM_EXT_CAMERA);
  const lim = (camOpt.fov * Math.PI) / 360 * 1.15 + (opts.wedgeMargin ?? 0.3);
  const { eye } = camFrame(camOpt);

  // the block itself, extended mode
  const aq = createAquarium(engine, scene, { extended: true, seed, environment: false, palette: opts.palette, fish: opts.fish, autoUpdate: opts.autoUpdate });
  if (opts.environment !== false) scene.setEnvironment({ ...AQUARIUM_ENV, fog: 0 });
  const tBlock = performance.now();
  const shape = aq.shape, pal = aq.pal;
  const ext = makeExtendedSand(shape, seed);
  const inView = viewTest(camOpt, lim, opts.reach ?? 22);
  const items = [];
  const add = (m, mat, tr) => { const it = scene.add(m, mat, tr); items.push(it); return it; };

  // ── sand ──
  const hwS = D.slab.width / 2 - D.inset, n = D.sandGrid, dx = (2 * hwS) / n;
  const xs = axisCoords(-hwS, dx, n, opts.fine ?? 150, opts.ratio ?? 1.04, opts.extent ?? 160);
  const keep = wedge(xs, xs, camOpt, lim, 9);
  const sandC = E.color(pal.sand), darkC = E.color(pal.sandDark), slateC = E.color('#5E636B');
  const sandMesh = buildGround(xs, xs, keep, ext.heightAt, (x, z, y, nn, cell) => {
    let c = sandColor(shape, sandC, darkC, x, z, nn, 1 - sm(0.02, 0.08, cell));
    // the slope / ridges: a gravelly darker sand with slate showing on the steep parts
    const L = cl(ext.landAt(x, z) * 1.6);
    if (L > 0) {
      const g = darkC.map((v) => v * 0.8);
      c = c.map((v, i) => v + (g[i] - v) * L * 0.55);
      const st = sm(0.25, 0.6, 1 - nn[1]) * L;
      c = c.map((v, i) => v + (slateC[i] - v) * st * 0.8);
    }
    return c;
  }, base, (x, z) => ext.sdf(x, z) < 0.06);
  add(sandMesh, { color: '#FFFFFF', roughness: 0.9, castShadow: false });
  const tSand = performance.now();

  // ── rocks: the block's generator (icosphere, 0.2 · simplex displacement, squashed, slate material) ──
  const rng = E.makeNoise(seed + 911).rand;
  const rockRng = E.makeNoise(seed + 31);
  const ground = (x, z) => ext.heightAt(x, z);
  const rocks = [];   // {x, z, rad, sy, y, foot}
  const free = (x, z, rr) => rocks.every((k) => Math.hypot(x - k.x, z - k.z) > (rr + k.foot) * 0.9) && aq.rocks.every((k) => Math.hypot(x - k.x, z - k.z) > rr + k.foot);
  const rockDensity = opts.rockDensity ?? 1;
  // scattered stones at the block's density (~1.7 per square unit, radius 0.07..0.34), more and larger on the slopes
  for (let j = -40; j < 40; j++) for (let i = -40; i < 40; i++) {
    const cs = 0.62 / Math.sqrt(rockDensity);
    const x = (i + rng()) * cs, z = (j + rng()) * cs, roll = rng(), rs = rng();
    const sd = ext.sdf(x, z);
    if (sd < 0.25) continue;
    const L = ext.landAt(x, z), dE = Math.hypot(x - eye[0], z - eye[2]);
    const p = 0.62 + 0.38 * cl(L * 2);
    if (roll > p) continue;
    let rad = (0.07 + 0.27 * rs * rs) * (1 + 1.6 * cl(L) * rng()) * (1 + Math.min(1.5, dE / 9));
    if (sd < rad + 0.1 || !inView(x, z, rad * 1.5) || !free(x, z, rad)) continue;
    if (dE < 1.6 + rad * 4) continue;   // the foreground (dock) stays calm sand
    const sy = 0.7 + 0.6 * rng();
    rocks.push({ x, z, rad, sy, foot: rad * 1.1, stack: rng() < 0.12 && rad > 0.18 });
  }
  const rockMeshes = [], pebbleMeshes = [];
  const icoCache = new Map();
  rocks.forEach((k, idx) => {
    const dE = Math.hypot(k.x - eye[0], k.z - eye[2]);
    const detail = dE < 4.5 ? 4 : dE < 9 ? 3 : 2;
    const g = ground(k.x, k.z), lift = 0.35, i = idx + 17;
    const sy = Math.min(k.sy, (D.level + 1.5 - g) / (k.rad * (1 + lift)));
    const m = E.icosphere({ radius: k.rad, detail, displace: (v) => 0.2 * rockRng.simplex3(v[0] * 2.1 + i * 3, v[1] * 2.1, v[2] * 2.1) });
    const pos = [k.x, base + g + k.rad * sy * lift - k.rad * 0.1, k.z];
    rockMeshes.push(E.transformMesh(m, E.mat4.trs(pos, [0.15 * i, i * 1.3, 0.08 * i], [1.12, sy, 1])));
    k.top = pos[1] + k.rad * sy; k.c = pos; k.r = k.rad * Math.max(1.12, sy) * 1.05;
    if (k.stack) {   // a smaller stone on top (the block's stacked pillar)
      const r2 = k.rad * (0.55 + 0.15 * rng()), m2 = E.icosphere({ radius: r2, detail, displace: (v) => 0.2 * rockRng.simplex3(v[0] * 2.1 + i * 5, v[1] * 2.1, v[2] * 2.1) });
      rockMeshes.push(E.transformMesh(m2, E.mat4.trs([k.x + (rng() - 0.5) * k.rad * 0.3, k.top + r2 * 0.55, k.z + (rng() - 0.5) * k.rad * 0.3], [0.3 * i, i * 0.7, 0.1], [1.1, 1.1, 1])));
    }
  });
  // pebbles (the block's: detail-1 icospheres, toned pebble colour) near stones and over the sand, within ~6 units
  {
    const pc = E.hexToSrgb(pal.pebble);
    const toHex = (rgb) => '#' + rgb.map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')).join('');
    let made = 0;
    for (let k = 0; k < 2600 && made < 900; k++) {
      let x, z;
      if (k % 2 === 0 && rocks.length) { const rk = rocks[k % rocks.length], a = rng() * Math.PI * 2, d = rk.foot * (0.95 + 0.5 * rng()); x = rk.x + Math.cos(a) * d; z = rk.z + Math.sin(a) * d; }
      else { x = eye[0] + (rng() * 2 - 1) * 6.5; z = eye[2] + (rng() * 2 - 1) * 6.5; }
      if (ext.sdf(x, z) < 0.05 || Math.hypot(x - eye[0], z - eye[2]) > 7 || !inView(x, z, 0.05)) continue;
      const rr = 0.01 + 0.018 * rng(), j = k;
      const m = E.icosphere({ radius: rr, detail: 1, displace: (v) => 0.12 * rockRng.simplex3(v[0] * 3 + j, v[1] * 3, v[2] * 3) });
      E.paintMesh(m, toHex(pc.map((c) => c * (0.7 + 0.5 * rng()))));
      pebbleMeshes.push(E.transformMesh(m, E.mat4.trs([x, base + ground(x, z) + rr * 0.2, z], [rng(), rng() * 6, rng()], [1, 0.55, 1])));
      made++;
    }
  }
  if (rockMeshes.length) add(mergeFast(rockMeshes), { color: pal.rock, roughness: 0.74, clearcoat: 0.12 });
  if (pebbleMeshes.length) add(mergeFast(pebbleMeshes), { color: '#FFFFFF', roughness: 0.6, clearcoat: 0.2 });
  const tRocks = performance.now();

  // ── kelp + seagrass (the block's blade generator; drawn with the block's sway shader) ──
  const M = { P: [], N: [], U: [], C: [], I: [] };
  const kelpA = E.color(pal.kelp), kelpB = E.color(pal.kelpTip), grA = E.color(pal.grass), grB = E.color(pal.grassTip);
  const kn = E.makeNoise(seed + 77);
  const stalks = [];
  const clearOfRocks = (x, z, pad) => rocks.every((k) => Math.hypot(x - k.x, z - k.z) > k.foot + pad) && aq.rocks.every((k) => Math.hypot(x - k.x, z - k.z) > k.foot + pad);
  // groves: the block's kelp stands along the back half; outside, groves continue at the back and sides
  const grove = (x, z) => {
    const b = ext.back(x, z);
    return sm(-0.1, 0.5, kn.fbm2(x * 0.45 + 2.2, z * 0.45 - 1.4, { octaves: 3 }) + 0.35 * sm(-0.5, 1.5, b));
  };
  for (let t = 0; t < 9000 && stalks.length < (opts.kelp ?? 230); t++) {
    const x = eye[0] + (rng() * 2 - 1) * 12, z = eye[2] + (rng() * 2 - 1) * 12;
    const sd = ext.sdf(x, z), dE = Math.hypot(x - eye[0], z - eye[2]);
    if (sd < 0.35 || dE < 2.4 || rng() > grove(x, z) || !inView(x, z, 0.6)) continue;
    if (!clearOfRocks(x, z, 0.04) || stalks.some((s) => Math.hypot(x - s[0], z - s[1]) < 0.2) || aq.stalks.some((s) => Math.hypot(x - s[0], z - s[1]) < 0.2)) continue;
    stalks.push([x, z]);
    const y0 = base + ground(x, z) - 0.01, maxL = Math.min(wl - 0.3 - y0, 2.1);
    if (maxL < 0.3) continue;
    const tall = 0.45 + 0.55 * rng(), fronds = 3 + Math.floor(rng() * 3);
    const segK = dE < 5 ? 1 : 0.6;
    for (let f = 0; f < fronds; f++) {
      const L = Math.max(0.2, maxL * tall * (0.55 + 0.45 * rng()));
      const v = 0.85 + 0.3 * rng(), lk = Math.min(1, 0.45 / L);
      AI.addBlade(M, [x + (rng() - 0.5) * 0.03, y0, z + (rng() - 0.5) * 0.03], L, (0.03 + 0.014 * rng()) * Math.min(1.5, Math.sqrt(L / 0.5)), Math.round((22 + 18 * L) * segK),
        [(rng() - 0.5) * 0.25 * lk, (rng() - 0.5) * 0.25 * lk], rng() * Math.PI, (rng() - 0.5) * 3.0 * Math.min(2, L / 0.6), rng(),
        kelpA.map((c) => c * v), kelpB.map((c) => c * v), true);
    }
  }
  let clumps = 0;
  for (let t = 0; t < 6000 && clumps < (opts.grass ?? 420); t++) {
    const x = eye[0] + (rng() * 2 - 1) * 9, z = eye[2] + (rng() * 2 - 1) * 9;
    const sd = ext.sdf(x, z), dE = Math.hypot(x - eye[0], z - eye[2]);
    if (sd < 0.1 || dE > 9 || !inView(x, z, 0.1) || !clearOfRocks(x, z, 0.03) || ext.landAt(x, z) > 0.6) continue;
    clumps++;
    const nb = 9 + Math.floor(rng() * 8);
    for (let b = 0; b < nb; b++) {
      const a = rng() * Math.PI * 2, d = Math.sqrt(rng()) * 0.045;
      const bx = x + Math.cos(a) * d, bz = z + Math.sin(a) * d;
      const L = 0.05 + 0.08 * rng(), v = 0.8 + 0.35 * rng();
      AI.addBlade(M, [bx, base + ground(bx, bz) - 0.005, bz], L, 0.008 + 0.004 * rng(), 6,
        [Math.cos(a) * 0.5, Math.sin(a) * 0.5], rng() * Math.PI, (rng() - 0.5) * 1.2, rng(),
        grA.map((c) => c * v), grB.map((c) => c * v), false);
    }
  }
  const plantMesh = { positions: new Float32Array(M.P), normals: new Float32Array(M.N), uvs: new Float32Array(M.U), colors: new Float32Array(M.C), indices: new Uint32Array(M.I) };
  plantMesh.bounds = E.computeBounds(plantMesh.positions);
  const tPlants = performance.now();

  // ── two more tetra schools outside the old footprint (the block's boids, fish mesh and shader) ──
  const fishMesh = AI.buildFishMesh();
  const wn = E.makeNoise(seed + 23);
  const homes = opts.schools || [[-2.3, 1.25, -1.2], [2.0, 1.45, -2.4]];
  const fish = [];
  homes.forEach((h, g) => {
    for (let i = 0; i < 16 && fish.length < MAX_FISH; i++) {
      const a = rng() * Math.PI * 2;
      fish.push({ g, p: [h[0] + (rng() - 0.5) * 0.5, h[1] + (rng() - 0.5) * 0.3, h[2] + (rng() - 0.5) * 0.5], v: [Math.cos(a) * 0.15, 0, Math.sin(a) * 0.15],
        h: [Math.cos(a), 0, Math.sin(a)], ph: rng() * 6.28, s: 0.19 + 0.04 * rng(), tone: 0.88 + 0.24 * rng() });
    }
  });
  const obst = rocks.filter((k) => k.c).map((k) => ({ c: k.c, r: k.r }));
  const stepBoids = (t, dt) => {
    const R2 = 0.45 * 0.45, SEP = 0.2;
    for (let i = 0; i < fish.length; i++) {
      const f = fish[i], p = f.p, h = homes[f.g];
      const goal = [h[0] + Math.cos(t * 0.09 + f.g * 2) * 0.7, h[1] + 0.3 * Math.sin(t * 0.07 + f.g), h[2] + Math.sin(t * 0.09 + f.g * 2) * 0.55];
      const ali = [0, 0, 0], coh = [0, 0, 0], sep = [0, 0, 0];
      let cnt = 0;
      for (let j = 0; j < fish.length; j++) {
        if (j === i || fish[j].g !== f.g) continue;
        const q = fish[j].p, ddx = p[0] - q[0], ddy = p[1] - q[1], ddz = p[2] - q[2], d2 = ddx * ddx + ddy * ddy + ddz * ddz;
        if (d2 > R2) continue;
        cnt++;
        for (let c = 0; c < 3; c++) { ali[c] += fish[j].v[c]; coh[c] += q[c]; }
        if (d2 < SEP * SEP) { const k = 1 / Math.max(d2, 1e-4) * 0.011; sep[0] += ddx * k; sep[1] += ddy * k; sep[2] += ddz * k; }
      }
      const acc = [0, 0, 0];
      if (cnt) for (let c = 0; c < 3; c++) acc[c] += (ali[c] / cnt - f.v[c]) * 1.1 + (coh[c] / cnt - p[c]) * 0.8;
      for (let c = 0; c < 3; c++) acc[c] += sep[c] * 2.2 + (goal[c] - p[c]) * 0.22;
      acc[0] += 0.06 * wn.simplex3(i * 7.1, t * 0.35, 0); acc[2] += 0.06 * wn.simplex3(i * 7.1, t * 0.35, 5); acc[1] += 0.02 * wn.simplex3(i * 7.1, t * 0.3, 9);
      const sd = ext.sdf(p[0], p[2]);
      if (sd < 0.3) { const k = (0.3 - sd) / 0.3 * 1.6, l = Math.hypot(p[0], p[2]) || 1; acc[0] += p[0] / l * k; acc[2] += p[2] / l * k; }
      const lo = base + ground(p[0], p[2]) + 0.18;
      if (p[1] < lo + 0.06) acc[1] += (lo + 0.06 - p[1]) * 18;
      if (p[1] > wl - 0.2) acc[1] -= (p[1] - wl + 0.2) * 18;
      for (const rk of obst) {
        const ddx = p[0] - rk.c[0], ddy = p[1] - rk.c[1], ddz = p[2] - rk.c[2], d = Math.hypot(ddx, ddy, ddz) || 1, m = rk.r + 0.14;
        if (d < m) { const k = (m - d) * 14 / d; acc[0] += ddx * k; acc[1] += ddy * k * 0.5; acc[2] += ddz * k; }
      }
      f.a = acc;
    }
    for (const f of fish) {
      const v = f.v, p = f.p;
      for (let c = 0; c < 3; c++) v[c] += f.a[c] * dt;
      let sp = Math.hypot(v[0], v[1], v[2]) || 1e-3;
      const lm = Math.max(0.12, Math.min(0.3, sp));
      for (let c = 0; c < 3; c++) v[c] *= lm / sp;
      sp = lm;
      const vyMax = 0.35 * sp; if (Math.abs(v[1]) > vyMax) v[1] = Math.sign(v[1]) * vyMax;
      for (let c = 0; c < 3; c++) p[c] += v[c] * dt;
      p[1] = Math.max(base + ground(p[0], p[2]) + 0.12, Math.min(wl - 0.14, p[1]));
      const k = 1 - Math.exp(-dt * 6), hv = V.norm(v);
      f.h = V.norm([f.h[0] + (hv[0] - f.h[0]) * k, f.h[1] + (hv[1] - f.h[1]) * k, f.h[2] + (hv[2] - f.h[2]) * k]);
      f.ph += dt * (7 + sp * 45);
    }
  };
  for (let k = 0; k < 120; k++) stepBoids(k / 60, 1 / 60);   // settle into schools

  // ── GPU: the block's life shader with our own uniform buffer ──
  const dev = engine.device, S = GPUShaderStage;
  const oData = new Float32Array(8 + MAX_FISH * 12);
  const oBuf = dev.createBuffer({ label: 'aquarium-ext-life', size: oData.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  let disposed = false;
  const stripe = E.color(pal.fish), accent = E.color(pal.accent);
  const writeLife = () => {
    if (disposed) return;
    oData.set([fish.length, 0.07, 0.24 * (opts.sway ?? 1), 1.0, accent[0], accent[1], accent[2], 0], 0);
    fish.forEach((f, i) => oData.set([f.p[0], f.p[1], f.p[2], f.s, f.h[0], f.h[1], f.h[2], f.ph,
      stripe[0] * f.tone, stripe[1] * f.tone, stripe[2] * f.tone, Math.hypot(...f.v)], 8 + i * 12));
    dev.queue.writeBuffer(oBuf, 0, oData);
  };
  writeLife();
  const oLayout = dev.createBindGroupLayout({ label: 'aquarium-ext-life', entries: [{ binding: 0, visibility: S.VERTEX | S.FRAGMENT, buffer: { type: 'uniform' } }] });
  const oBG = dev.createBindGroup({ layout: oLayout, entries: [{ binding: 0, resource: { buffer: oBuf } }] });
  const kit = pipeKit(engine, 'aquarium-ext');
  const vol = createWaterVolume(engine, scene, {
    ...AQUARIUM_EXT_WATER, ...(opts.water || {}), level: wl, base, foot: { hw: D.slab.width / 2, hd: D.slab.depth / 2, r: D.slab.radius },
    outline: opts.outline ? 1 : 0, deepDarken: 0.25, deepRamp: 2.3 });
  let pK = null, pF = null;
  const ready = (async () => {
    const mod = await kit.compile('aquarium-ext-life', E.WGSL.frame + AI.LIFE_WGSL);
    if (!mod) return false;
    const layout = dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.frame, oLayout] });
    const ms = { count: engine.formats.sampleCount }, depth = { format: engine.formats.depth, depthWriteEnabled: true, depthCompare: 'less' };
    const mk = (label, vs, fs) => kit.pipeline({ label, layout, vertex: { module: mod, entryPoint: vs, buffers: [E.VERTEX_LAYOUT] },
      fragment: { module: mod, entryPoint: fs, targets: [{ format: engine.formats.color }] }, primitive: { cullMode: 'none' }, depthStencil: depth, multisample: ms });
    const a = await mk('aquarium-ext-kelp', 'vs_kelp', 'fs_kelp');
    const b = await mk('aquarium-ext-fish', 'vs_fish', 'fs_fish');
    if (disposed) return false;
    pK = a; pF = b;
    scene.changed();
    const [vOk, bOk] = await Promise.all([vol.ready, aq.ready]);
    return !!(a && b && vOk && bOk);
  })();
  const draw = (p, mesh, inst = 1) => { const g = engine.upload(mesh); p.setVertexBuffer(0, g.vb); p.setIndexBuffer(g.ib, 'uint32'); p.drawIndexed(g.count, inst); };
  const prevO = scene.onOpaque, prevT = scene.onTransparent;
  const onOpaque = (ctx) => {
    if (prevO) prevO(ctx);
    if (disposed) return;
    const p = ctx.pass;
    p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, oBG);
    if (pK && plantMesh.indices.length) { p.setPipeline(pK); draw(p, plantMesh); }
    if (pF && fish.length) { p.setPipeline(pF); draw(p, fishMesh, fish.length); }
  };
  const onTransparent = (ctx) => { if (prevT) prevT(ctx); if (!disposed) vol.draw(ctx); };
  scene.onOpaque = onOpaque; scene.onTransparent = onTransparent;
  const prevFit = scene.shadow.fit;
  scene.shadow.fit = opts.shadowFit || { center: [-0.2, 0.9, -0.4], radius: 3.4 };

  let lastT = null;
  const update = (t, dt) => {
    if (disposed || t === lastT) return;
    if (dt == null) dt = lastT == null ? 1 / 60 : t - lastT;
    lastT = t;
    let rem = Math.min(Math.max(dt, 0), 0.1);
    while (rem > 1e-6) { const h = Math.min(rem, 1 / 60); stepBoids(t, h); rem -= h; }
    writeLife();
  };
  const prevUpdate = scene.update;
  if (opts.autoUpdate !== false) scene.update = (t, dt) => { if (prevUpdate) prevUpdate(t, dt); update(t, dt); };

  const setOutline = (on) => vol.set({ outline: on ? 1 : 0 });
  const onPointer = () => false;
  const dispose = () => {
    if (disposed) return;
    if (scene.onOpaque === onOpaque) scene.onOpaque = prevO || null;
    if (scene.onTransparent === onTransparent) scene.onTransparent = prevT || null;
    if (opts.autoUpdate !== false && scene.update) scene.update = prevUpdate || null;
    disposed = true;
    for (const it of items) scene.remove(it);
    scene.shadow.fit = prevFit;
    vol.dispose(); oBuf.destroy();
    aq.dispose();
    scene.changed();
  };

  const vc = (m) => m.positions.length / 3;
  const blockVerts = aq.items.reduce((s, it) => s + vc(it.mesh), 0);
  const tEnd = performance.now();
  const stats = {
    buildMs: Math.round(tEnd - t0),
    phases: { block: Math.round(tBlock - t0), sand: Math.round(tSand - tBlock), rocks: Math.round(tRocks - tSand), plants: Math.round(tPlants - tRocks), rest: Math.round(tEnd - tPlants) },
    vertices: items.reduce((s, it) => s + vc(it.mesh), 0) + vc(plantMesh) + vc(fishMesh) * fish.length + blockVerts,
    sand: vc(sandMesh), rocks: rocks.length, kelp: stalks.length, grass: clumps, plants: vc(plantMesh), fish: fish.length, block: blockVerts,
  };
  return { update, onPointer, dispose, ready, stats, camera: { ...camOpt }, viewport: AQUARIUM_EXT_VIEWPORT, setOutline, block: aq, ext, items, volume: vol };
}
