// Civilight 3D prototype — "산호초 지대" EXTENDED: the coral reef BLOCK (scenes/coral-reef.js) kept exactly as the
// centre of a reef that continues past the (now absent) glass. Full-bleed square background, the camera in the water.
//
// The same as the block (built by createCoralReef itself, extended mode): seed, the reef floor (height, parts and
// colour functions), rock outcrops, every colony, the fish schools, the eagle ray and the bubbles, the palette, sun and
// environment, the caustic pattern and the light shafts; taps still scatter the block's fish and release bubbles.
// Switched off: the water body (glass-clear sides), floor cut sides and bottom cap, the floor with its contact shadow.
// Added around it:
//   • one floor grid aligned with the block's own floor grid (same grid points inside), cells growing outward, culled
//     to the view wedge; outside, the block's floor function continued — the reef ridge and its drop-off run on to the
//     sides with more spur-and-groove sand fingers, more coral heads on the front sand flats, and behind the block the
//     reef rises toward the surface (the back is closed by the reef itself); all ramped in from zero at the old border;
//   • the reef community outside: the block's own placement routine and colony generators (same species, rules and
//     density per area), with fewer polygons far from the camera; more rock outcrops of the block's kind;
//   • two more fish schools and a second eagle ray (the block's fish / ray meshes and shaders);
//   • the water: a full-screen volume (scenes/underwater-extend.js) — extinction into a clear cold-blue distance,
//     caustics on everything, light shafts, the rippled underside of the surface at the top.

import * as E from '../engine.js';
import { createCoralReef, CORAL_REEF_DIMS, CORAL_REEF_ENV, reefFloorColor, reefFloorColors, setReefLOD, _coralReefInternal as CR } from './coral-reef.js';
import { uwCamera, camFrame, viewTest, axisCoords, wedge, buildGround, createWaterVolume, pipeKit, rrSdf, sm, cl } from './underwater-extend.js';

const V = E.vec3;
const CAM = { yaw: 0.62, dist: 3.35, eyeY: 1.12, target: [0, 0.6, 0], fov: 55 };
export const CORAL_REEF_EXT_CAMERA = uwCamera(CAM);
export const CORAL_REEF_EXT_VIEWPORT = { radius: 0, grade: { saturation: 1.05, contrast: 1.03, vignette: 0.12 } };
export const CORAL_REEF_EXT_WATER = {
  sigma: [0.3, 0.085, 0.05], haze: 10, top: '#2C90D0', hor: '#1868AC', low: '#0B3E72', sky: '#F2FAFF',
  caustics: 1.3, causticScale: 5, causticSharp: 7, waves: 0.002, shafts: 1.0, darken: 0.18,
};

/** The block's reef floor continued (same parts / height inside; extra grooves, coral heads and the rising back reef outside). */
export function makeExtendedReef(shape, seed) {
  const D = CORAL_REEF_DIMS, hw = D.slab.width / 2, hd = D.slab.depth / 2, r = D.slab.radius;
  const n = shape.noise, n2 = E.makeNoise(seed + 709);
  const sdf = (x, z) => rrSdf(x, z, hw, hd, r);
  const back = shape.back, along = shape.along;
  const wall = (x, z, b) => {
    const wob = 0.7 * n2.fbm2(x * 0.25 + 3, z * 0.25 - 1, { octaves: 3 });
    return sm(1.3, 4.2, b + wob) * (1.0 + 0.35 * n2.fbm2(x * 0.45 - 2, z * 0.45 + 5, { octaves: 4 }));
  };
  const parts = (x, z) => {
    const sd = sdf(x, z);
    if (sd <= 0) return shape.parts(x, z);
    const W = sm(0, 1.4, sd);
    const b = back(x, z), s = along(x, z);
    const edge = -0.04 + 0.13 * n.fbm2(s * 1.4 + 4.1, 0.7, { octaves: 3 });
    const g1 = Math.exp(-((s - 0.28 - 0.06 * n.simplex2(b * 3, 1.3)) ** 2) / (2 * 0.055 ** 2));
    const g2 = Math.exp(-((s + 0.5 - 0.06 * n.simplex2(b * 3, 7.3)) ** 2) / (2 * 0.045 ** 2));
    // more sand fingers along the continued ridge front
    const gN = W * sm(0.8, 0.97, 0.5 + 0.5 * Math.sin(s * 6.3 + 1.4 * n2.fbm2(s * 0.7, b * 0.9 + 3, { octaves: 2 })));
    const groove = Math.max(g1, g2, gN) * (1 - sm(0.2, 0.55, b - edge));
    const ridge = sm(-0.16, 0.14, b - edge) * (1 - 0.92 * groove);
    let mound = 0;
    for (const [mx, mz, mr, mh] of CR.MOUNDS) {
      const d = Math.hypot(x - mx, z - mz) / (mr * (1 + 0.18 * n.simplex2(x * 5 + mx * 9, z * 5)));
      mound = Math.max(mound, mh * sm(1.0, 0.3, d));
    }
    // coral heads on the sand flats beyond the block
    mound = Math.max(mound, W * 0.24 * sm(0.42, 0.78, n2.fbm2(x * 1.25 + 3.3, z * 1.25 - 2.1, { octaves: 3 })) * (1 - sm(-0.3, 0.0, b - edge)));
    const reef = Math.max(ridge, sm(0.015, 0.07, mound));
    return { b, s, ridge, mound, reef, groove };
  };
  const height = (x, z) => {
    const sd = sdf(x, z);
    if (sd <= 0) return shape.height(x, z);
    const q = parts(x, z);
    const ridgeH = 0.5 + 0.3 * sm(0.1, 1.1, q.b) + 0.05 * n.fbm2(x * 2.3, z * 2.3, { octaves: 3 });
    const lumps = 0.028 * n.fbm2(x * 9 + 3, z * 9, { octaves: 3 }) + 0.01 * n.simplex2(x * 26, z * 26);
    const ripple = Math.sin((x * 0.75 - z * 0.66) * 40 + 2.4 * n.fbm2(x * 3, z * 3, { octaves: 2 }));
    const y = 0.1 + 0.014 * n.fbm2(x * 2 + 5, z * 2, { octaves: 3 }) + q.ridge * ridgeH + q.mound + q.reef * lumps + (1 - q.reef) * 0.0028 * ripple;
    return Math.min(y + sm(0.3, 1.6, sd) * wall(x, z, q.b), D.level - 0.42);
  };
  return { parts, height, sdf, back, along, noise: n };
}

export function createCoralReefExtended(engine, scene, opts = {}) {
  const t0 = performance.now();
  const seed = opts.seed ?? 7;
  const D = CORAL_REEF_DIMS, base = D.base, wl = base + D.level;
  const camOpt = opts.camera && opts.camera.target && opts.camera.pitch != null ? { ...CORAL_REEF_EXT_CAMERA, ...opts.camera } : (opts.camera ? uwCamera({ ...CAM, ...opts.camera }) : CORAL_REEF_EXT_CAMERA);
  const half = (camOpt.fov * Math.PI) / 360;
  const lim = half * 1.15 + (opts.wedgeMargin ?? 0.3);
  const { eye, fwd, right } = camFrame(camOpt);
  const Fmax = opts.reach ?? 6.2;

  const reefB = createCoralReef(engine, scene, { extended: true, seed, environment: false, palette: opts.palette, autoUpdate: opts.autoUpdate, fish: opts.fish });
  if (opts.environment !== false) scene.setEnvironment({ ...CORAL_REEF_ENV, fog: 0 });
  const tBlock = performance.now();
  const shape = reefB.shape, pal = reefB.pal;
  const ext = makeExtendedReef(shape, seed);
  const inView = viewTest(camOpt, lim, 30);
  const items = [];
  const add = (m, mat, tr) => { const it = scene.add(m, mat, tr); items.push(it); return it; };
  const camF = (x, z) => (x - eye[0]) * fwd[0] + (z - eye[2]) * fwd[1];

  // ── rock outcrops outside (the block's rock generator), on the ridge face and the reef top ──
  const rng = E.makeNoise(seed + 917).rand;
  const extRocks = [];
  for (let t = 0; t < 900 && extRocks.length < (opts.rocks ?? 16); t++) {
    const f = 1.8 + rng() * (Fmax - 1.8), rr = (rng() * 2 - 1) * f * Math.tan(half * 1.1);
    const x = eye[0] + fwd[0] * f + right[0] * rr, z = eye[2] + fwd[1] * f + right[1] * rr;
    const sd = ext.sdf(x, z), q = ext.parts(x, z);
    const big = rng() < 0.4, s = (big ? 0.22 + 0.16 * rng() : 0.11 + 0.08 * rng()) * (1 + f / 12);
    if (sd < s * 1.6 + 0.15 || q.reef < 0.3 || extRocks.some((k) => Math.hypot(x - k.x, z - k.z) < (s + Math.max(k.rx, k.rz)) * 1.2)) continue;
    const g = ext.height(x, z), ry = s * (0.7 + 0.8 * rng());
    extRocks.push({ x, z, rx: s * (0.9 + 0.3 * rng()), ry, rz: s * (0.8 + 0.3 * rng()), rot: rng() * 6.28, cy: g + ry * 0.6, i: 20 + extRocks.length });
  }
  const rockGeo = CR.buildRocks(extRocks, pal, seed + 3);
  const rockMesh = rockGeo.build();
  add(rockMesh, { color: '#FFFFFF', roughness: 0.82, clearcoat: 0.08 }, { position: [0, base, 0] });
  const tRocks = performance.now();

  // ── the reef community outside: the block's placement routine over the visible region, same density per area ──
  const f0 = opts.near ?? 1.9;
  const tanH = Math.tan(half * 1.08);
  const region = {
    pick: (rnd, margin) => {
      const f = Math.sqrt(f0 * f0 + rnd() * (Fmax * Fmax - f0 * f0)), rr = (rnd() * 2 - 1) * f * tanH;
      return [eye[0] + fwd[0] * f + right[0] * rr, eye[2] + fwd[1] * f + right[1] * rr];
    },
    inside: (x, z, m) => {
      const f = camF(x, z);
      return ext.sdf(x, z) > m * 0.5 + 0.03 && f > f0 && f < Fmax && inView(x, z, 0);
    },
    bad: (x, y, z) => ext.sdf(x, z) < 0.02 || y > D.level - 0.2,
  };
  const blockArea = D.slab.width * D.slab.depth - (4 - Math.PI) * D.slab.radius ** 2;
  const regionArea = (Fmax * Fmax - f0 * f0) * tanH - 3.2;
  const density = (opts.density ?? 1) * regionArea / blockArea;
  const lodNear = opts.lodNear ?? 3.4;
  setReefLOD((x, z) => { const f = camF(x, z); return f < lodNear ? 0.6 : f < 4.8 ? 0.33 : 0.18; });
  let outReef;
  try { outReef = CR.buildReef({ height: ext.height, parts: ext.parts, noise: shape.noise }, [...reefB.rocks, ...extRocks], seed + 500, density, region); }
  finally { setReefLOD(null); }
  const shiftY = (m) => { const P = m.positions; for (let i = 1; i < P.length; i += 3) P[i] += base; m.bounds = E.computeBounds(P); return m; };
  const statMesh = shiftY(outReef.stat.build()), swayMesh = shiftY(outReef.sway.build());
  const tReef = performance.now();

  // ── floor ──
  const hwF = D.slab.width / 2 - D.inset, nF = D.floorGrid, dx = (2 * hwF) / nF;
  const xs = axisCoords(-hwF, dx, nF, opts.fine ?? 36, opts.ratio ?? 1.06, opts.extent ?? 140);
  const keep = wedge(xs, xs, camOpt, lim, 9);
  const fc = reefFloorColors(pal);
  const occIn = reefB.occ, occOut = outReef.occ;
  const ao = (list, x, z) => {
    let a = 1;
    for (const o of list) {
      const d = Math.hypot(x - o.x, z - o.z) / (o.r * 1.35 + 0.02);
      if (d < 1) a *= 1 - o.ao * (1 - d * d);
    }
    return a;
  };
  // spatial hash for the outside occluders (many)
  const cellS = 0.5, hash = new Map();
  for (const o of occOut) { const k = Math.floor(o.x / cellS) + ',' + Math.floor(o.z / cellS); (hash.get(k) || hash.set(k, []).get(k)).push(o); }
  const aoOut = (x, z) => {
    let a = 1;
    const cx = Math.floor(x / cellS), cz = Math.floor(z / cellS);
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const l = hash.get((cx + i) + ',' + (cz + j)); if (l) a *= ao(l, x, z); }
    return a;
  };
  const extShape = { parts: ext.parts, noise: shape.noise };
  const floorMesh = buildGround(xs, xs, keep, (x, z) => ext.height(x, z), (x, z, y, nn, cell) => {
    const sd = ext.sdf(x, z);
    let a = ao(occIn, x, z);
    if (sd > 0) a *= 1 - (1 - aoOut(x, z)) * sm(0, 0.1, sd);
    return reefFloorColor(extShape, fc, x, z, nn, Math.max(0.35, a), 1 - sm(0.025, 0.09, cell));
  }, base, (x, z) => ext.sdf(x, z) < 0.06);
  add(floorMesh, { color: '#FFFFFF', roughness: 0.9, castShadow: false });
  const tFloor = performance.now();

  // ── two more schools + a second eagle ray (the block's fish / ray meshes and shader, our own uniform) ──
  const fishMesh = CR.buildFishMesh(), rayMesh = CR.buildRayMesh();
  const lin = (h) => E.color(h).slice(0, 3);
  const wn = E.makeNoise(seed + 29);
  const at = (f, r, y) => [eye[0] + fwd[0] * f + right[0] * r, base + y, eye[2] + fwd[1] * f + right[1] * r];
  const homes = [at(4.4, -1.8, 1.45), at(5.2, 1.7, 1.3)];
  const kinds = [{ ca: lin('#58C8EA'), cb: lin('#E8F8FF'), hgt: 1.15, size: 0.1, n: 30, sp: [0.12, 0.3] }, { ca: lin('#FF7A3A'), cb: lin('#FFE04A'), hgt: 1.1, size: 0.095, n: 22, sp: [0.1, 0.26] }];
  const fish = [];
  kinds.forEach((k, g) => {
    for (let i = 0; i < k.n; i++) {
      const a = rng() * Math.PI * 2, h = homes[g];
      fish.push({ g, ...k, p: [h[0] + (rng() - 0.5) * 0.4, h[1] + (rng() - 0.5) * 0.25, h[2] + (rng() - 0.5) * 0.4], v: [Math.cos(a) * 0.12, 0, Math.sin(a) * 0.12],
        h: [Math.cos(a), 0, Math.sin(a)], ph: rng() * 6.28, s: k.size * (0.85 + 0.3 * rng()), tone: 0.88 + 0.24 * rng() });
    }
  });
  const ground = (x, z) => base + ext.height(x, z);
  const stepFish = (t, dt) => {
    const R2 = 0.4 * 0.4, SEP = 0.12;
    for (let i = 0; i < fish.length; i++) {
      const f = fish[i], p = f.p, h = homes[f.g];
      const goal = [h[0] + Math.cos(t * 0.1 + f.g * 2) * 0.6, h[1] + 0.25 * Math.sin(t * 0.07 + f.g), h[2] + Math.sin(t * 0.1 + f.g * 2) * 0.5];
      const ali = [0, 0, 0], coh = [0, 0, 0], sep = [0, 0, 0], acc = [0, 0, 0];
      let cnt = 0;
      for (let j = 0; j < fish.length; j++) {
        if (j === i) continue;
        const g = fish[j], q = g.p, ddx = p[0] - q[0], ddy = p[1] - q[1], ddz = p[2] - q[2], d2 = ddx * ddx + ddy * ddy + ddz * ddz;
        if (d2 > R2) continue;
        if (d2 < SEP * SEP) { const k = 1 / Math.max(d2, 1e-4) * 0.008; sep[0] += ddx * k; sep[1] += ddy * k; sep[2] += ddz * k; }
        if (g.g !== f.g) continue;
        cnt++;
        for (let c = 0; c < 3; c++) { ali[c] += g.v[c]; coh[c] += q[c]; }
      }
      if (cnt) for (let c = 0; c < 3; c++) acc[c] += (ali[c] / cnt - f.v[c]) * 1.1 + (coh[c] / cnt - p[c]) * 0.8;
      for (let c = 0; c < 3; c++) acc[c] += sep[c] * 2.2 + (goal[c] - p[c]) * 0.22;
      acc[0] += 0.06 * wn.simplex3(i * 7.1, t * 0.35, 0); acc[2] += 0.06 * wn.simplex3(i * 7.1, t * 0.35, 5); acc[1] += 0.02 * wn.simplex3(i * 7.1, t * 0.3, 9);
      const sd = ext.sdf(p[0], p[2]);
      if (sd < 0.3) { const k = (0.3 - sd) / 0.3 * 1.6, l = Math.hypot(p[0], p[2]) || 1; acc[0] += p[0] / l * k; acc[2] += p[2] / l * k; }
      const lo = ground(p[0], p[2]) + 0.17;
      if (p[1] < lo + 0.08) acc[1] += (lo + 0.08 - p[1]) * 16;
      if (p[1] > wl - 0.22) acc[1] -= (p[1] - wl + 0.22) * 16;
      f.a = acc;
    }
    for (const f of fish) {
      const v = f.v, p = f.p;
      for (let c = 0; c < 3; c++) v[c] += f.a[c] * dt;
      let sp = Math.hypot(v[0], v[1], v[2]) || 1e-3;
      const lm = Math.max(f.sp[0], Math.min(f.sp[1], sp));
      for (let c = 0; c < 3; c++) v[c] *= lm / sp;
      sp = lm;
      const vyMax = 0.4 * sp; if (Math.abs(v[1]) > vyMax) v[1] = Math.sign(v[1]) * vyMax;
      for (let c = 0; c < 3; c++) p[c] += v[c] * dt;
      p[1] = Math.max(ground(p[0], p[2]) + 0.06, Math.min(wl - 0.16, p[1]));
      const k = 1 - Math.exp(-dt * 6), hv = V.norm(v);
      f.h = V.norm([f.h[0] + (hv[0] - f.h[0]) * k, f.h[1] + (hv[1] - f.h[1]) * k, f.h[2] + (hv[2] - f.h[2]) * k]);
      f.ph += dt * (7 + sp * 45);
    }
    ray.a += dt * 0.12;
    const rc = at(6.0, 0.6, 0);
    const np = [rc[0] + Math.cos(ray.a) * 1.6, base + 1.75 + 0.1 * Math.sin(ray.a * 2), rc[2] + Math.sin(ray.a) * 1.1];
    const dv = V.sub(np, ray.p);
    if (V.len(dv) > 1e-6) { const hv = V.norm(dv), k = 1 - Math.exp(-dt * 4); ray.h = V.norm(V.add(ray.h, V.scale(V.sub(hv, ray.h), k))); }
    ray.p = np; ray.ph += dt * 1.9;
  };
  const ray = { a: 2.2, p: at(6.0, 0.6, 1.75), h: [1, 0, 0], ph: 0.7, s: 0.62 };
  for (let k = 0; k < 120; k++) stepFish(k / 60, 1 / 60);

  const dev = engine.device, S = GPUShaderStage;
  const oData = new Float32Array(16 + CR.MAX_FISH * 16 + CR.MAX_BUB * 4);
  const oBuf = dev.createBuffer({ label: 'coral-reef-ext-life', size: oData.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  let disposed = false;
  const SURGE = V.norm([0.62, 0, 0.78]);
  const writeLife = () => {
    if (disposed) return;
    oData.set([opts.sway ?? 1, 1.0, SURGE[0], SURGE[2], fish.length, 0.07, 0, 0, ray.p[0], ray.p[1], ray.p[2], ray.s, ray.h[0], ray.h[1], ray.h[2], ray.ph], 0);
    fish.forEach((f, i) => oData.set([f.p[0], f.p[1], f.p[2], f.s, f.h[0], f.h[1], f.h[2], f.ph,
      f.ca[0] * f.tone, f.ca[1] * f.tone, f.ca[2] * f.tone, 0, f.cb[0], f.cb[1], f.cb[2], f.hgt], 16 + i * 16));
    dev.queue.writeBuffer(oBuf, 0, oData);
  };
  writeLife();
  const oLayout = dev.createBindGroupLayout({ label: 'coral-reef-ext-life', entries: [{ binding: 0, visibility: S.VERTEX | S.FRAGMENT, buffer: { type: 'uniform' } }] });
  const oBG = dev.createBindGroup({ layout: oLayout, entries: [{ binding: 0, resource: { buffer: oBuf } }] });
  const kit = pipeKit(engine, 'coral-reef-ext');
  const vol = createWaterVolume(engine, scene, {
    ...CORAL_REEF_EXT_WATER, ...(opts.water || {}), level: wl, base, foot: { hw: D.slab.width / 2, hd: D.slab.depth / 2, r: D.slab.radius },
    outline: opts.outline ? 1 : 0, deepDarken: 0.3, deepRamp: 2.3 });
  let pReef = null, pFish = null, pRay = null;
  const ready = (async () => {
    const mod = await kit.compile('coral-reef-ext-life', E.WGSL.frame + CR.LIFE_WGSL);
    if (mod) {
      const layout = dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.frame, oLayout] });
      const mk = (label, entry) => kit.pipeline({ label, layout, vertex: { module: mod, entryPoint: 'vs_' + entry, buffers: [E.VERTEX_LAYOUT] },
        fragment: { module: mod, entryPoint: 'fs_' + entry, targets: [{ format: engine.formats.color }] }, primitive: { cullMode: 'none' },
        depthStencil: { format: engine.formats.depth, depthWriteEnabled: true, depthCompare: 'less' }, multisample: { count: engine.formats.sampleCount } });
      pReef = await mk('coral-reef-ext-reef', 'reef');
      pFish = await mk('coral-reef-ext-fish', 'fish');
      pRay = await mk('coral-reef-ext-ray', 'ray');
    }
    if (disposed) return false;
    scene.changed();
    const [vOk, bOk] = await Promise.all([vol.ready, reefB.ready]);
    return !!(pReef && pFish && pRay && vOk && bOk);
  })();
  const draw = (p, mesh, inst = 1) => { const g = engine.upload(mesh); p.setVertexBuffer(0, g.vb); p.setIndexBuffer(g.ib, 'uint32'); p.drawIndexed(g.count, inst); };
  const prevO = scene.onOpaque, prevT = scene.onTransparent;
  const onOpaque = (ctx) => {
    if (prevO) prevO(ctx);
    if (disposed) return;
    const p = ctx.pass;
    p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, oBG);
    if (pReef) { p.setPipeline(pReef); if (statMesh.indices.length) draw(p, statMesh); if (swayMesh.indices.length) draw(p, swayMesh); }
    if (pFish && fish.length) { p.setPipeline(pFish); draw(p, fishMesh, fish.length); }
    if (pRay) { p.setPipeline(pRay); draw(p, rayMesh); }
  };
  const onTransparent = (ctx) => { if (prevT) prevT(ctx); if (!disposed) vol.draw(ctx); };
  scene.onOpaque = onOpaque; scene.onTransparent = onTransparent;
  const prevFit = scene.shadow.fit;
  scene.shadow.fit = opts.shadowFit || { center: [-0.3, 0.9, -0.5], radius: 3.6 };

  let lastT = null, simT = 0;
  const update = (t, dt) => {
    if (disposed || t === lastT) return;
    if (dt == null) dt = lastT == null ? 1 / 60 : t - lastT;
    lastT = t;
    let rem = Math.min(Math.max(dt, 0), 0.1);
    while (rem > 1e-6) { const h = Math.min(rem, 1 / 60); simT += h; stepFish(simT, h); rem -= h; }
    writeLife();
  };
  const prevUpdate = scene.update;
  if (opts.autoUpdate !== false) scene.update = (t, dt) => { if (prevUpdate) prevUpdate(t, dt); update(t, dt); };

  const setOutline = (on) => vol.set({ outline: on ? 1 : 0 });
  const onPointer = (e, vp) => reefB.onPointer(e, vp);   // the block's tap: its fish scatter, bubbles rise
  const dispose = () => {
    if (disposed) return;
    if (scene.onOpaque === onOpaque) scene.onOpaque = prevO || null;
    if (scene.onTransparent === onTransparent) scene.onTransparent = prevT || null;
    if (opts.autoUpdate !== false && scene.update) scene.update = prevUpdate || null;
    disposed = true;
    for (const it of items) scene.remove(it);
    scene.shadow.fit = prevFit;
    vol.dispose(); oBuf.destroy();
    const cache = engine._meshes;
    for (const m of [statMesh, swayMesh, fishMesh, rayMesh, ...items.map((it) => it.mesh)]) {
      const g = cache && cache.get && cache.get(m);
      if (g) { g.vb.destroy(); g.ib.destroy(); cache.delete(m); }
    }
    reefB.dispose();
    scene.changed();
  };

  const vc = (m) => m.positions.length / 3;
  const blockVerts = reefB.items.reduce((s, it) => s + vc(it.mesh), 0) + reefB.stats.reefStatic + reefB.stats.reefSway;
  const tEnd = performance.now();
  const stats = {
    buildMs: Math.round(tEnd - t0),
    phases: { block: Math.round(tBlock - t0), rocks: Math.round(tRocks - tBlock), reef: Math.round(tReef - tRocks), floor: Math.round(tFloor - tReef), rest: Math.round(tEnd - tFloor) },
    vertices: items.reduce((s, it) => s + vc(it.mesh), 0) + vc(statMesh) + vc(swayMesh) + vc(fishMesh) * fish.length + vc(rayMesh) + blockVerts,
    floor: vc(floorMesh), reefOut: vc(statMesh) + vc(swayMesh), rocks: extRocks.length, colonies: occOut.length, density: +density.toFixed(2), fish: fish.length, block: blockVerts,
  };
  return { update, onPointer, dispose, ready, stats, camera: { ...camOpt }, viewport: CORAL_REEF_EXT_VIEWPORT, setOutline, block: reefB, ext, items, volume: vol, _reefMeshes: { statMesh, swayMesh }, _eye: eye, _fwd: fwd };
}
