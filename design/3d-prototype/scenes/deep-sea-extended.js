// Civilight 3D prototype — "심해" EXTENDED: the deep-sea BLOCK (scenes/deep-sea.js) kept exactly as the centre of an
// abyssal vent field that continues past the (now absent) glass. Full-bleed square background, the camera in the water.
//
// The same as the block (built by createDeepSea itself, extended mode): seed, silt height and colour functions, the two
// black-smoker chimneys with ember mouths and their lights, tube worms, boulders (same placement and displacement;
// smooth instead of faceted), the four jellyfish with their lights, marine snow and glowing specks, palette, cold top
// light and environment.
// Switched off: the water body (glass-clear sides), silt cut sides and bottom cap, the floor with its contact shadow.
// Added around it:
//   • one silt grid aligned with the block's own floor grid (same grid points inside), cells growing outward, culled
//     to the view wedge; outside, the same height and colour functions with low undulation, and a few units behind a
//     pillow-basalt escarpment and rocky side slopes (the back is closed by near landform); all ramped in from zero;
//   • five more chimneys of the same generator (two of them lit), tube-worm clusters, bacterial mats and rust at their
//     feet, boulders at the block's density, more jellyfish (the block's jelly mesh and shader) and marine snow /
//     glowing specks through the whole visible water;
//   • the water: a full-screen volume (scenes/underwater-extend.js) — extinction into a cold navy-blue distance, faint
//     caustics, the plumes of every chimney (smoke + heat shimmer), the dim underside of the surface far above.

import * as E from '../engine.js';
import { createDeepSea, DEEP_SEA_DIMS, DEEP_SEA_ENV, floorColors, floorColor, _deepSeaInternal as DI } from './deep-sea.js';
import { uwCamera, camFrame, viewTest, axisCoords, wedge, buildGround, mergeFast, createWaterVolume, pipeKit, rrSdf, sm, cl } from './underwater-extend.js';

const V = E.vec3;
const CAM = { yaw: 0.62, dist: 2.75, eyeY: 0.68, target: [0, 0.5, 0], fov: 55 };
export const DEEP_SEA_EXT_CAMERA = uwCamera(CAM);
export const DEEP_SEA_EXT_VIEWPORT = { radius: 0, grade: { saturation: 1.05, contrast: 1.04, vignette: 0.14 } };
export const DEEP_SEA_EXT_WATER = {
  haze: 10, top: '#1A5088', hor: '#0C3260', low: '#071E3E', sky: '#6A92B8',
  caustics: 0.5, causticScale: 7, causticSharp: 9, waves: 0.0018, shafts: 0.22, deepDarken: 0.35, deepRamp: 2.3,
};
// new chimneys, camera-relative: forward distance from the eye, right offset, height, base radius, plume radius, lit
const NEW_VENTS = [[4.6, -1.4, 0.85, 0.2, 0.05, 1], [5.0, 1.5, 0.5, 0.13, 0.034, 1], [3.4, -2.0, 0.32, 0.09, 0.024, 0], [4.4, 2.2, 0.62, 0.15, 0.04, 0], [6.2, -3.4, 1.1, 0.24, 0.06, 0]];
// more jellies, camera-relative: forward, right, height above the block bottom, bell radius
const NEW_JELLIES = [[4.6, -2.0, 1.2, 0.16], [5.8, 1.3, 0.95, 0.14], [4.0, 1.7, 1.45, 0.12], [7.0, -0.6, 0.75, 0.15]];

export function makeExtendedFloor(shape, seed, vents) {
  const D = DEEP_SEA_DIMS, hw = D.slab.width / 2, hd = D.slab.depth / 2, r = D.slab.radius;
  const n2 = E.makeNoise(seed + 607);
  const sdf = (x, z) => rrSdf(x, z, hw, hd, r);
  const back = (x, z) => -(0.58 * x + 0.81 * z), side = (x, z) => 0.81 * x - 0.58 * z;
  const land = (x, z) => {
    const b = back(x, z), a = side(x, z);
    const wob = 0.8 * n2.fbm2(x * 0.22 + 3, z * 0.22 - 1, { octaves: 3 });
    // pillow basalt: bulbous lobes on the escarpment
    const pillow = 0.09 * (1 - Math.abs(n2.simplex2(x * 2.6 + 1, z * 2.6 - 3))) + 0.05 * (1 - Math.abs(n2.simplex2(x * 5.3, z * 5.3 + 7)));
    const cliff = sm(2.4, 4.2, b + wob) * (1.35 + 0.45 * n2.fbm2(x * 0.4 - 2, z * 0.4 + 5, { octaves: 4 })) + sm(4.5, 8, b + wob) * 0.4;
    const slopes = sm(3.4, 7.5, Math.abs(a) + wob) * (0.8 + 0.4 * n2.fbm2(x * 0.3 + 7, z * 0.3, { octaves: 3 })) * sm(-3.5, 0.5, b);
    const L = Math.max(cliff, slopes);
    return Math.min(L + pillow * sm(0.15, 0.6, L), 2.05);
  };
  const mounds = (x, z) => {
    let y = 0;
    for (const [vx, vz, , vr] of vents) { const d2 = (x - vx) ** 2 + (z - vz) ** 2; if (d2 < vr * vr * 40) y += 0.34 * vr * Math.exp(-d2 / (vr * vr * 5)); }
    return y;
  };
  const heightAt = (x, z) => {
    const sd = sdf(x, z);
    if (sd <= 0) return shape.height(x, z);
    const und = 0.05 * n2.fbm2(x * 0.5 + 1.3, z * 0.5 - 4.1, { octaves: 3 }) + 0.012 * n2.fbm2(x * 2.2, z * 2.2, { octaves: 2 });
    return shape.height(x, z) + sm(0, 1.6, sd) * und + mounds(x, z) + sm(0.5, 2.0, sd) * land(x, z);
  };
  const landAt = (x, z) => { const sd = sdf(x, z); return sd <= 0 ? 0 : sm(0.5, 2.0, sd) * land(x, z); };
  return { heightAt, landAt, sdf, back, side };
}

export function createDeepSeaExtended(engine, scene, opts = {}) {
  const t0 = performance.now();
  const seed = opts.seed ?? 11;
  const D = DEEP_SEA_DIMS, base = D.base, wl = base + D.level;
  const camOpt = opts.camera && opts.camera.target && opts.camera.pitch != null ? { ...DEEP_SEA_EXT_CAMERA, ...opts.camera } : (opts.camera ? uwCamera({ ...CAM, ...opts.camera }) : DEEP_SEA_EXT_CAMERA);
  const lim = (camOpt.fov * Math.PI) / 360 * 1.15 + (opts.wedgeMargin ?? 0.3);
  const { eye, fwd, right } = camFrame(camOpt);
  const at = (f, r) => [eye[0] + fwd[0] * f + right[0] * r, eye[2] + fwd[1] * f + right[1] * r];

  // the block itself, extended mode (its water absorption only sets the jelly / speck transmittance now)
  const absorption = opts.absorption ?? 0.11;
  const deep = createDeepSea(engine, scene, { extended: true, seed, environment: false, palette: opts.palette, absorption, autoUpdate: opts.autoUpdate, glow: opts.glow });
  if (opts.environment !== false) scene.setEnvironment({ ...DEEP_SEA_ENV, fog: 0 });
  const tBlock = performance.now();
  const shape = deep.shape, pal = deep.pal;
  const vents = NEW_VENTS.map(([f, r, h, r0, pr, lit]) => { const [x, z] = at(f, r); return { x, z, h, r0, pr, lit }; });
  const allVents = [...DI.VENTS, ...vents.map((v) => [v.x, v.z, v.h, v.r0, v.pr])];
  const ext = makeExtendedFloor(shape, seed, vents.map((v) => [v.x, v.z, v.h, v.r0]));
  const ground = (x, z) => ext.heightAt(x, z);
  const inView = viewTest(camOpt, lim, opts.reach ?? 20);
  const items = [], lights = [];
  const add = (m, mat, tr) => { const it = scene.add(m, mat, tr); items.push(it); return it; };

  // ── silt ──
  const hw = D.slab.width / 2, dx = D.slab.width / D.nx;
  const xs = axisCoords(-hw, dx, D.nx, opts.fine ?? 140, opts.ratio ?? 1.04, opts.extent ?? 140);
  const keep = wedge(xs, xs, camOpt, lim, 9);
  const fc = floorColors(pal), basalt = E.color('#23262C'), basaltHi = E.color('#3A3F47');
  const floorMesh = buildGround(xs, xs, keep, ext.heightAt, (x, z, y, nn, cell) => {
    let c = floorColor(shape, fc, x, z, allVents, 1 - sm(0.03, 0.1, cell));
    const L = cl(ext.landAt(x, z) * 1.4);
    if (L > 0) {   // dark pillow basalt on the escarpment, silt drifted on the flatter parts
      const st = sm(0.15, 0.5, 1 - nn[1]);
      const rk = basalt.map((v, i) => v + (basaltHi[i] - v) * cl(0.5 + 0.5 * shape.noise.simplex2(x * 3.1, z * 3.1)));
      const k = L * (0.35 + 0.65 * st);
      c = c.map((v, i) => v + (rk[i] - v) * k);
    }
    return c;
  }, base, (x, z) => ext.sdf(x, z) < 0.06);
  add(floorMesh, { color: '#FFFFFF', roughness: 0.95, castShadow: false });
  const tFloor = performance.now();

  // ── chimneys, worms, embers (the block's generators) ──
  const ventTops = [];
  vents.forEach((v, i) => {
    const ch = DI.buildChimney(v.h, v.r0, seed + 101 + i * 17, pal);
    const y0 = base + ground(v.x, v.z) - 0.01;
    add(ch.body, { color: '#FFFFFF', roughness: 0.86, clearcoat: 0.05 }, { position: [v.x, y0, v.z], rotation: [0, i * 2.3 + 0.4, 0] });
    add(ch.ember, { color: '#1A0E08', emissive: pal.ember, emissiveStrength: 12, castShadow: false, receiveShadow: false }, { position: [v.x, y0, v.z] });
    ventTops.push([v.x, y0 + ch.top, v.z]);
    if (v.lit && scene.lights.length < 8) lights.push(scene.addLight({ type: 'point', position: [v.x, y0 + ch.top + 0.006, v.z], color: pal.ember, intensity: 0.8 * (opts.glow ?? 1), radius: 0.6, size: 0.03 }));
    if (i < 4) {
      const w = DI.buildWorms({ height: ground }, pal, seed + 141 + i * 7, [v.x, v.z, v.h, v.r0]);
      add(w.tubes, { color: pal.worm, roughness: 0.55, clearcoat: 0.3 }, { position: [0, base, 0] });
      add(w.plumes, { color: pal.plume, roughness: 0.45, clearcoat: 0.2 }, { position: [0, base, 0] });
    }
  });

  // ── boulders (the block's: displaced icosphere, squashed, basalt material) at its density; larger on the slopes ──
  const rng = E.makeNoise(seed + 913).rand, rockRng = E.makeNoise(seed + 31);
  const rocks = [];
  const free = (x, z, rr) => rocks.every((k) => Math.hypot(x - k.x, z - k.z) > (rr + k.rad) * 1.05)
    && allVents.every(([vx, vz, , vr]) => Math.hypot(x - vx, z - vz) > rr + vr * 1.8);
  for (let j = -36; j < 36; j++) for (let i = -36; i < 36; i++) {
    const cs = 0.62 / Math.sqrt(opts.rockDensity ?? 1);
    const x = (i + rng()) * cs, z = (j + rng()) * cs, roll = rng(), rs = rng();
    const sd = ext.sdf(x, z);
    if (sd < 0.2) continue;
    const L = ext.landAt(x, z), dE = Math.hypot(x - eye[0], z - eye[2]);
    if (roll > 0.7 + 0.3 * cl(L * 2)) continue;
    const rad = (0.06 + 0.12 * rs * rs) * (1 + 2.2 * cl(L) * rng()) * (1 + Math.min(1.2, dE / 10));
    if (sd < rad + 0.08 || dE < 1.5 + rad * 4 || !inView(x, z, rad * 1.5) || !free(x, z, rad)) continue;
    rocks.push({ x, z, rad, sy: 0.5 + 0.25 * rng() });
  }
  const rockMeshes = rocks.map((k, idx) => {
    const dE = Math.hypot(k.x - eye[0], k.z - eye[2]), i = idx + 23;
    const m = E.icosphere({ radius: k.rad, detail: dE < 4.5 ? 4 : dE < 9 ? 3 : 2, displace: (v) => 0.2 * rockRng.simplex3(v[0] * 2.2 + i * 3, v[1] * 2.2, v[2] * 2.2) });
    return E.transformMesh(m, E.mat4.trs([k.x, base + ground(k.x, k.z) - k.rad * k.sy * 0.25, k.z], [0.2 * i, i * 1.3, 0.1 * i], [1.1, k.sy, 1]));
  });
  if (rockMeshes.length) add(mergeFast(rockMeshes), { color: pal.rock, roughness: 0.82, clearcoat: 0.08 });
  const tProps = performance.now();

  // ── more jellies + specks through the visible water (the block's glow shader, our own uniform) ──
  const nJ = NEW_JELLIES.length;
  const jellyMesh = DI.buildJellies(nJ);
  const sp = opts.specks === false ? null : DI.buildSpecks(seed + 177, opts.snow ?? 3600, opts.glowSpecks ?? 420);
  const dev = engine.device;
  const U = new Float32Array(84);
  const ubuf = dev.createBuffer({ label: 'deep-sea-ext', size: U.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const deepC = E.color(pal.water), dep = E.color(pal.depth), spark = E.color(pal.spark);
  const glow = opts.glow ?? 1;
  // the speck box: centred ahead of the eye, axis aligned
  const [bx, bz] = at(5.3, 0);
  U.set([4.3, 4.3, 0.3, 1], 0);
  U.set([bx, base, bz, wl], 4);
  U.set([deepC[0], deepC[1], deepC[2], absorption], 8);
  U.set([dep[0], dep[1], dep[2], 1], 12);
  U.set([0, 0, glow, 0], 16);
  U.set([2.4 * glow, 0.05, base + 0.14, wl - 0.04], 28);
  U.set([spark[0], spark[1], spark[2], 0], 32);
  const jcol = pal.jellies.slice(0, 4).map((c) => E.color(c));
  const homes = NEW_JELLIES.map(([f, r, y, rad]) => { const [x, z] = at(f, r); return [x, y, z, rad]; });
  const jstate = (t) => {
    for (let i = 0; i < 4; i++) {
      const on = i < nJ;
      const [hx, hy, hz, rad] = homes[i] || [0, 1, 0, 0.1], ph = i * 1.93 + 1.1;
      const u = (t * 0.4 + ph * 0.31) % 1;
      const c = u < 0.22 ? sm(0, 0.22, u) : 1 - sm(0.22, 1, u);
      const x = hx + 0.08 * Math.sin(t * 0.11 + ph), z = hz + 0.08 * Math.cos(t * 0.09 + ph * 1.3);
      const y = base + hy + 0.05 * Math.sin(t * 0.17 + ph * 2) + 0.012 * c;
      U.set([x, y, z, rad], 36 + i * 4);
      const k = jcol[(i + 2) % jcol.length];
      U.set([k[0], k[1], k[2], ph], 52 + i * 4);
      U.set([c, 0.13 * Math.sin(t * 0.31 + ph), 0.11 * Math.cos(t * 0.27 + ph * 1.7), on ? 1 : 0], 68 + i * 4);
    }
  };
  let disposed = false;
  const write = () => { if (!disposed) dev.queue.writeBuffer(ubuf, 0, U); };
  jstate(0); write();
  const S = GPUShaderStage;
  const layout1 = dev.createBindGroupLayout({ label: 'deep-sea-ext', entries: [{ binding: 0, visibility: S.VERTEX | S.FRAGMENT, buffer: { type: 'uniform' } }] });
  const bg1 = dev.createBindGroup({ layout: layout1, entries: [{ binding: 0, resource: { buffer: ubuf } }] });
  const kit = pipeKit(engine, 'deep-sea-ext');
  const sigma = deepC.map((v) => -Math.log(Math.max(v, 0.002)) * absorption);
  const vol = createWaterVolume(engine, scene, {
    ...DEEP_SEA_EXT_WATER, sigma, ...(opts.water || {}), level: wl, base, foot: { hw, hd: D.slab.depth / 2, r: D.slab.radius },
    outline: opts.outline ? 1 : 0, plume: opts.plume ?? 1,
    vents: [...deep.ventTops.map((p, i) => [p[0], p[1], p[2], DI.VENTS[i][4]]), ...ventTops.map((p, i) => [p[0], p[1], p[2], vents[i].pr])] });
  let pJ = null, pS = null;
  const ready = (async () => {
    const mod = await kit.compile('deep-sea-ext-glow', E.WGSL.frame + E.WGSL.trans + DI.COMMON_WGSL + DI.GLOW_WGSL);
    if (mod) {
      const layout = dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.frame, layout1, engine.layouts.trans] });
      const additive = { color: { srcFactor: 'one', dstFactor: 'one', operation: 'add' }, alpha: { srcFactor: 'zero', dstFactor: 'one', operation: 'add' } };
      const mk = (label, vs, fs) => kit.pipeline({ label, layout, vertex: { module: mod, entryPoint: vs, buffers: [E.VERTEX_LAYOUT] },
        fragment: { module: mod, entryPoint: fs, targets: [{ format: engine.formats.color, blend: additive }] }, primitive: { cullMode: 'none' },
        depthStencil: { format: engine.formats.depth, depthWriteEnabled: false, depthCompare: 'less' }, multisample: { count: engine.formats.sampleCount } });
      pJ = await mk('deep-sea-ext-jelly', 'vs_jelly', 'fs_jelly');
      pS = sp ? await mk('deep-sea-ext-speck', 'vs_speck', 'fs_speck') : null;
    }
    if (disposed) return false;
    scene.changed();
    const [vOk, bOk] = await Promise.all([vol.ready, deep.ready]);
    return !!(mod && pJ && (pS || !sp) && vOk && bOk);
  })();
  const draw = (p, pipe, mesh) => { const g = engine.upload(mesh); p.setPipeline(pipe); p.setVertexBuffer(0, g.vb); p.setIndexBuffer(g.ib, 'uint32'); p.drawIndexed(g.count); };
  // the water volume first, then the block's (and our) additive glow on top with its own path to the eye
  const blockT = scene.onTransparent;
  const onTransparent = (ctx) => {
    if (disposed) { if (blockT) blockT(ctx); return; }
    vol.draw(ctx);
    if (blockT) blockT(ctx);
    const p = ctx.pass;
    p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, bg1); p.setBindGroup(2, ctx.bindGroups.trans);
    if (pJ) draw(p, pJ, jellyMesh);
    if (pS && sp) draw(p, pS, sp);
  };
  scene.onTransparent = onTransparent;
  const prevFit = scene.shadow.fit;
  scene.shadow.fit = opts.shadowFit || { center: [-0.3, 0.7, -0.5], radius: 3.6 };

  const flick = (t) => lights.forEach((l, i) => { l.intensity = 0.8 * glow * (0.82 + 0.12 * Math.sin(t * 6.1 + i * 3) + 0.06 * Math.sin(t * 15.3 + i)); });
  let lastT = null;
  const update = (t) => {
    if (disposed || t === lastT) return;
    lastT = t;
    jstate(t); flick(t); write();
  };
  const prevUpdate = scene.update;
  if (opts.autoUpdate !== false) scene.update = (t, dt) => { if (prevUpdate) prevUpdate(t, dt); update(t, dt); };

  const setOutline = (on) => vol.set({ outline: on ? 1 : 0 });
  const onPointer = () => false;
  const dispose = () => {
    if (disposed) return;
    if (scene.onTransparent === onTransparent) scene.onTransparent = blockT || null;
    if (opts.autoUpdate !== false && scene.update) scene.update = prevUpdate || null;
    disposed = true;
    for (const it of items) scene.remove(it);
    for (const l of lights) scene.removeLight(l);
    scene.shadow.fit = prevFit;
    vol.dispose(); ubuf.destroy();
    deep.dispose();
    scene.changed();
  };

  const vc = (m) => m.positions.length / 3;
  const blockVerts = deep.items.reduce((s, it) => s + vc(it.mesh), 0);
  const tEnd = performance.now();
  const stats = {
    buildMs: Math.round(tEnd - t0),
    phases: { block: Math.round(tBlock - t0), floor: Math.round(tFloor - tBlock), props: Math.round(tProps - tFloor), rest: Math.round(tEnd - tProps) },
    vertices: items.reduce((s, it) => s + vc(it.mesh), 0) + vc(jellyMesh) + (sp ? vc(sp) : 0) + blockVerts,
    floor: vc(floorMesh), rocks: rocks.length, chimneys: vents.length, jellies: nJ, specks: sp ? vc(sp) / 4 : 0, block: blockVerts, lights: scene.lights.length,
  };
  return { update, onPointer, dispose, ready, stats, camera: { ...camOpt }, viewport: DEEP_SEA_EXT_VIEWPORT, setOutline, block: deep, ext, items, volume: vol };
}
