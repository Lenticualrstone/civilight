// Civilight worldgen — build an engine scene from a world description, animate it, react to touch.
//   const view = await createWorldView(engine, world, { mode: 'toy' | 'block' | 'detail' });
//   const vp = engine.addViewport({ element, scene: view.scene, camera: view.camera, ...view.viewportOptions });
//   element.addEventListener('pointerdown', (e) => view.onPointer(e, vp)) …
// One world → three looks: toy camera (wide world, tilt-shift focus), block (rounded-square cut), detail (inside, look around).

import * as E from '../engine.js';
import { WORLD, T } from './terrain.js';
import { buildProp, buildRare, MAT, _geo } from './props.js';
import { hash32, rng } from './seed.js';
import { worldPipelines, LIQUID_KIND } from './gpu.js';
import { buildLandmarks } from './landmarks.js';
import { surfacePipelines, tagSurf } from './surface.js';
import { buildReef } from './reef.js';
import { buildTree, speciesFor, scatterCover, InstanceList } from './foliage.js';
import { WaterSim as CoastSim } from './sim.js';

const { sstep, clamp, lerp } = T;
const V = E.vec3, M4 = E.mat4;
const lin = (h) => E.color(h);                 // '#hex' → linear
const srgb = (h) => E.hexToSrgb(h);
const mixc = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

// ───────────────────────────── look-around camera (detail) ─────────────────────────────
export class LookCamera {
  constructor({ eye, target, fov = 55, near = 0.05, far = 900 } = {}) {
    this.eye = [...eye]; const d = V.sub(target, eye);
    this.yaw = Math.atan2(d[0], d[2]); this.pitch = Math.atan2(d[1], Math.hypot(d[0], d[2]));
    this._y = this.yaw; this._p = this.pitch; this.fov = fov; this._f = fov; this.near = near; this.far = far;
    this.mode = 'look'; this.deviceTilt = true; this._yv = 0; this._pv = 0; this._ptr = new Map(); this._drag = false; this._tilt = [0, 0];
  }
  set(o) { Object.assign(this, o); if (o.immediate) { this._y = this.yaw; this._p = this.pitch; this._f = this.fov; } }
  lookAt(target) { const d = V.sub(target, this.eye); this.yaw = Math.atan2(d[0], d[2]); this.pitch = Math.atan2(d[1], Math.hypot(d[0], d[2])); }
  attach(el, { onTap } = {}) {
    el.style.touchAction = 'none';
    const down = (e) => { try { el.setPointerCapture(e.pointerId); } catch { } this._ptr.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, t: performance.now() }); this._drag = true; this._yv = this._pv = 0; if (this._ptr.size === 2) { const [a, b] = [...this._ptr.values()]; this._pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), f: this.fov }; } };
    const move = (e) => {
      const p = this._ptr.get(e.pointerId); if (!p) return;
      const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
      if (this._ptr.size === 1 && !this.dragBlocked) { const k = 0.0035 * this.fov / 55; this.yaw += dx * k; this.pitch = clamp(this.pitch + dy * k, -1.2, 1.2); this._yv = dx * k * 60; this._pv = dy * k * 60; }
      else if (this._ptr.size === 2 && this._pinch) { const [a, b] = [...this._ptr.values()]; this.fov = clamp(this._pinch.f * this._pinch.d / Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), 22, 80); }
    };
    const up = (e) => { const p = this._ptr.get(e.pointerId); this._ptr.delete(e.pointerId); if (this._ptr.size < 2) this._pinch = null; if (!this._ptr.size) this._drag = false; if (p && onTap && Math.hypot(e.clientX - p.sx, e.clientY - p.sy) < 8 && performance.now() - p.t < 350) onTap(e); };
    const wheel = (e) => { e.preventDefault(); this.fov = clamp(this.fov * Math.exp(e.deltaY * 0.001), 22, 80); };
    el.addEventListener('pointerdown', down); el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); el.addEventListener('wheel', wheel, { passive: false });
    return () => { el.removeEventListener('pointerdown', down); el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); el.removeEventListener('wheel', wheel); };
  }
  update(dt, devTilt = null) {
    dt = Math.min(dt, 0.05);
    if (!this._drag) { this.yaw += this._yv * dt; this.pitch = clamp(this.pitch + this._pv * dt, -1.2, 1.2); const k = Math.exp(-dt * 4); this._yv *= k; this._pv *= k; }
    const k = 1 - Math.exp(-dt * 14);
    this._y += (this.yaw - this._y) * k; this._p += (this.pitch - this._p) * k; this._f += (this.fov - this._f) * k;
    const g = devTilt ? [devTilt[0] * 0.08, devTilt[1] * 0.06] : [0, 0];
    this._tilt = this._tilt.map((v, i) => v + (g[i] - v) * k);
    const e = Math.abs(this.yaw - this._y) + Math.abs(this.pitch - this._p) + Math.abs(this.fov - this._f) * 0.01 + Math.abs(this._yv) + Math.abs(this._pv) + Math.abs(this._tilt[0] - g[0]) + Math.abs(this._tilt[1] - g[1]);
    return e > 1e-4;
  }
  matrices(aspect) {
    const y = this._y + this._tilt[0], p = this._p + this._tilt[1];
    const dir = [Math.sin(y) * Math.cos(p), Math.sin(p), Math.cos(y) * Math.cos(p)];
    const view = M4.lookAt(this.eye, V.add(this.eye, dir), [0, 1, 0]);
    const fr = (this._f * Math.PI) / 180, fovY = aspect < 1 ? 2 * Math.atan(Math.tan(fr / 2) / aspect) : fr;
    const proj = M4.perspective(fovY, aspect, this.near, this.far), viewProj = M4.multiply(proj, view);
    return { eye: this.eye, view, proj, viewProj, invViewProj: M4.invert(viewProj), near: this.near, far: this.far };
  }
}

// ───────────────────────────── colours ─────────────────────────────
function groundColorFn(w) {
  const r = w.recipe, P = w.palette, ter = w.terrain, opt = w.options;
  const sand = srgb(w.rare === 'blackSand' ? '#2A2826' : P.sand), grass = srgb(P.grass), soil = srgb(P.soil), rock = srgb(P.rock), snow = srgb('#EEF3F6');
  const wetSand = sand.map((v) => v * 0.68), dark = srgb('#2A2622');
  const dev = opt.devastation || {};
  const n = E.makeNoise(hash32(w.seed + '#gc'));
  const strata = opt.strata?.on ?? P.strata;
  const bands = ['#B8643A', '#D89A60', '#9A4A2E', '#E0B880', '#C07848', '#8A3E2A'].map(srgb);
  const K = r.kind;
  const fn = (x, y, z, slope, lv) => {
    const above = lv == null ? 99 : y - lv;
    const nn = n.fbm2(x * 0.3, z * 0.3, { octaves: 3 }) * 0.5 + 0.5;
    let c;
    if (K === 'dunes' || K === 'saltflat') c = K === 'saltflat' ? mixc(srgb('#CFC9BE'), srgb('#B8B2A8'), nn * 0.4) : mixc(sand, sand.map((v) => v * 0.86), nn * 0.6);
    else if (K === 'seabed' || K === 'tank') c = mixc(srgb(r.key === 'deepSea' ? '#3A4048' : r.key === 'hydrothermal' ? '#2E2824' : '#D6C8A6'), rock, sstep(0.6, 1.4, slope));
    else if (K === 'cave') c = mixc(srgb(r.key === 'lavaCave' ? '#3A3230' : '#8A7E70'), srgb('#A89A88'), nn);
    else if (K === 'volcano') c = mixc(srgb('#2A2624'), srgb('#4A3E36'), nn * 0.7);
    else if (K === 'glacier' || K === 'snowfield') c = mixc(snow, rock, sstep(0.9, 1.6, slope) * 0.8);
    else {
      const beach = 1 - sstep(0.25, 0.9, above);
      let veg = mixc(grass, srgb(P.foliage), nn * 0.5);
      const litter = n.fbm2(x * 0.9, z * 0.9, { octaves: 2 }) * 0.5 + 0.5;
      if (r.key === 'temperateForest' || r.key === 'rainforest') veg = mixc(veg, srgb(w.season === 'autumn' ? '#8A5A2E' : '#4A3E2C'), sstep(0.45, 0.8, litter) * 0.55);
      c = mixc(veg, sand, beach);
      if (above < 0.06) c = mixc(c, wetSand, 1 - sstep(-0.05, 0.06, above));
      c = mixc(c, rock, sstep(0.55, 1.1, slope));
      if (K === 'cliffs') c = mixc(c, srgb('#26262A'), sstep(0.3, 0.8, slope) + (above > 0.4 ? 0.3 : 0));
      if (K === 'canyon' && strata !== false) c = mixc(srgb('#C8804A'), bands[Math.floor(Math.abs(y * 2.2 + n.simplex2(x * 0.1, z * 0.1))) % bands.length], 0.75);
      else if (strata && (opt.strata?.strength ?? 0) > 0) c = mixc(c, bands[Math.floor(Math.abs(y * (opt.strata.bands || 5) * 0.4)) % bands.length], (opt.strata.strength ?? 0.6) * sstep(0.4, 0.9, slope));
      if (K === 'mountains' || P.snowCover) c = mixc(c, snow, P.snowCover ? 0.85 * (1 - sstep(0.8, 1.4, slope)) : sstep(5.5, 7.5, y + nn * 1.2) * (1 - sstep(1.0, 1.6, slope)));
    }
    if (above < 0 && K !== 'seabed' && K !== 'tank') c = mixc(c, srgb(r.key === 'basaltCliffs' ? '#2A3034' : '#C9B48C'), sstep(0, -0.4, above) * 0.6);
    if (dev.dead) c = mixc(c, srgb('#8A7A58'), dev.dead * 0.7);
    if (dev.burnt) c = mixc(c, dark, dev.burnt * 0.8 * (0.6 + 0.4 * nn));
    if (dev.toxic) c = mixc(c, srgb('#6A8A2A'), dev.toxic * 0.5);
    if (dev.overgrown) c = mixc(c, srgb('#3E6A2E'), dev.overgrown * 0.5);
    if (r.sky?.alien) c = mixc(c, c.map((v, i) => [v * 1.1, v * 0.7, v * 1.2][i]), 0.4);
    const fine = 1 + n.simplex2(x * 2.3, z * 2.3) * 0.05 + n.simplex2(x * 7.1, z * 7.1) * 0.03;
    fn.sand = K === 'dunes' ? 1 : K === 'saltflat' ? 0.3 : (K === 'shore' || K === 'island' || K === 'cliffs' || K === 'river' || K === 'seabed' || K === 'tank') ? 1 - sstep(0.4, 1.2, above) : 0;
    return c.map((v) => E.srgbToLinear(Math.max(0, Math.min(1, v * fine))));
  };
  return fn;
}

// heightfield from a sampled grid (fast normals), optional ceiling (faces down)
function gridMesh(grid, n, size, cx, cz, colorFn, { down = false, lvFn = null, holeHalf = 0, sink = 0 } = {}) {
  const N1 = n + 1, step = size / n, P = new Float32Array(N1 * N1 * 3), Nn = new Float32Array(N1 * N1 * 3), U = new Float32Array(N1 * N1 * 2), C = new Float32Array(N1 * N1 * 3);
  const at = (i, j) => grid[clamp(j, 0, n) * N1 + clamp(i, 0, n)];
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
    const k = j * N1 + i, x = cx - size / 2 + i * step, z = cz - size / 2 + j * step;
    let y = grid[k];
    if (holeHalf && Math.abs(x) < holeHalf && Math.abs(z) < holeHalf) y -= sink;
    const dx = (at(i + 1, j) - at(i - 1, j)) / (2 * step), dz = (at(i, j + 1) - at(i, j - 1)) / (2 * step);
    const nn = V.norm(down ? [dx, -1, dz] : [-dx, 1, -dz]);
    P.set([x, y, z], k * 3); Nn.set(nn, k * 3); U.set([i / n, j / n], k * 2);
    const c = colorFn ? colorFn(x, y, z, Math.hypot(dx, dz), lvFn ? lvFn(x, z) : null) : [1, 1, 1];
    C.set(c, k * 3); U.set([0.5, colorFn?.sand ?? 0], k * 2);
  }
  const I = new Uint32Array(n * n * 6); let q = 0;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const a = j * N1 + i, b = a + 1, c = a + N1, d = c + 1;
    if (down) I.set([a, b, d, a, d, c], q); else I.set([a, d, b, a, c, d], q);
    q += 6;
  }
  return { positions: P, normals: Nn, uvs: U, colors: C, indices: I, bounds: E.computeBounds(P) };
}
function sampleGrid(fn, n, size, cx = 0, cz = 0) {
  const N1 = n + 1, g = new Float32Array(N1 * N1), step = size / n;
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) g[j * N1 + i] = fn(cx - size / 2 + i * step, cz - size / 2 + j * step);
  return g;
}

// rounded-square block helpers
const rrSdf = (x, z, hw, r) => { const qx = Math.abs(x) - (hw - r), qz = Math.abs(z) - (hw - r); return Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - r; };
const rrProject = (x, z, hw, r) => { const qx = Math.abs(x) - (hw - r), qz = Math.abs(z) - (hw - r); if (qx > 0 && qz > 0) { const l = Math.hypot(qx, qz); if (l > r) { const s = r / l; return [Math.sign(x) * (hw - r + qx * s), Math.sign(z) * (hw - r + qz * s)]; } } return [clamp(x, -hw, hw), clamp(z, -hw, hw)]; };

// ───────────────────────────── main ─────────────────────────────
export async function createWorldView(engine, world, o = {}) {
  const mode = o.mode || 'toy';
  const scene = o.scene || engine.createScene();
  const pipes = await worldPipelines(engine);
  const spipes = await surfacePipelines(engine);
  const w = world, r = w.recipe, ter = w.terrain, P = w.palette, opt = w.options, tp = w.timePreset, wx = w.weatherPreset;
  const dev = opt.devastation || {};
  const S = WORLD.size, half = S / 2;
  const block = mode === 'block' ? w.block : null;
  const items = [], disposers = [];
  const surfMeshes = [];
  const add = (mesh, mat, tr) => {
    if (mat?.surf) {   // high-detail procedural surface: static, drawn by the surface pipeline
      const m = tr ? E.transformMesh(mesh, M4.trs(tr.position || [0, 0, 0], tr.rotation || [0, 0, 0], typeof tr.scale === 'number' ? [tr.scale, tr.scale, tr.scale] : tr.scale || [1, 1, 1])) : mesh;
      surfMeshes.push(m); return { position: [0, 0, 0], rotation: [0, 0, 0], material: {}, visible: true, surf: true };
    }
    const it = scene.add(mesh, mat, tr); items.push(it); return it;
  };
  const night = /night|Night|dark|glow|Glow|biolum|lamp|lantern/.test(w.timeAlias + '|' + w.time) || tp.I < 0.6;
  const underwater = r.underwater, cave = !!ter.cave;
  const liquidKindName = opt.liquid?.kind || (r.liquid === 'none' ? null : r.liquid);
  const levelFn = ter.level ? (x, z) => ter.level(x, z) + (dev.flooded ? dev.flooded * 1.2 : 0) : (dev.flooded ? () => -0.2 + dev.flooded * 1.2 : null);

  const landmarks = buildLandmarks(w, mode);   // may move the focus (world tree, floating isles)
  // ── environment ──
  const sunEl = Math.max(0.03, tp.sunEl), az = w.sunAz;
  const sunDir = V.norm([Math.cos(az) * Math.cos(sunEl), Math.sin(sunEl), Math.sin(az) * Math.cos(sunEl)]);
  const dim = wx.dim ?? 1;
  let skyTop = tp.skyTop, horizon = tp.horizon, ground = tp.ground;
  if (wx.cloud > 0.6) { skyTop = mixHex(skyTop, '#5A6470', (wx.cloud - 0.6) * 1.6); horizon = mixHex(horizon, '#8A949C', (wx.cloud - 0.6) * 1.4); }
  if (wx.tintFog) horizon = mixHex(horizon, P.sand, 0.6);
  if (underwater) { const deep = r.key === 'deepSea' || r.key === 'deepCrystalCave' ? 0.15 : r.key === 'hydrothermal' || r.key === 'brineRiver' ? 0.3 : 1; skyTop = mixHex('#0A3A5A', '#010508', 1 - deep); horizon = mixHex(P.water, '#02080C', 1 - deep * 0.9); ground = '#031018'; }
  if (cave) { skyTop = r.key === 'lavaCave' ? '#3A1A10' : '#1A2030'; horizon = r.key === 'lavaCave' ? '#4A2214' : '#262C3C'; ground = '#0E1016'; }
  if (r.space || r.key === 'spaceStation') { skyTop = '#010208'; horizon = '#06081A'; ground = '#000004'; }
  if (dev.toxic) horizon = mixHex(horizon, '#8AA040', dev.toxic * 0.5);
  if (dev.burnt) horizon = mixHex(horizon, '#7A5A48', dev.burnt * 0.5);
  if (dev.supernatural) skyTop = mixHex(skyTop, '#3A1E5A', dev.supernatural * 0.6);
  const fogDensity = (underwater ? (r.key === 'aquarium' ? 0.015 : 0.045) : cave ? 0.035 : wx.fog ?? 0.008) * (mode === 'detail' ? 1 : 0.6);
  scene.setEnvironment({
    skyTop, skyHorizon: horizon, ground, sunDir, sunColor: tp.sunCol, sunIntensity: tp.I * dim * (underwater ? 0.7 : cave ? 0.25 : 1),
    ambient: cave ? (r.key === 'lavaCave' ? '#A86A50' : '#8E96B0') : (tp.amb ?? 1) * Math.max(0.5, dim), envIntensity: cave ? 0.8 : undefined, softbox: 0.25, fog: fogDensity, fogColor: underwater ? horizon : cave ? horizon : mixHex(horizon, '#FFFFFF', wx.fog > 0.03 ? 0.25 : 0),
  });
  const focus3 = [w.focus[0], w.focusY, w.focus[1]];
  scene.shadow = { ...scene.shadow, softness: 2.6, bias: 0.0008, fit: mode === 'block' ? { center: [block.cx, w.focusY, block.cz], radius: block.size * 0.9 } : (vp) => {
    const cam = vp?.camera; const c = cam?.mode === 'look' ? V.add(cam.eye, [Math.sin(cam._y) * 6, -1, Math.cos(cam._y) * 6]) : cam?._tgt ? cam._tgt : focus3;
    return { center: c, radius: mode === 'detail' ? 14 : 13 };
  } };

  // ── terrain ──
  const colorFn = groundColorFn(w);
  const low = o.quality === 'low';
  const NEAR = low ? 96 : mode === 'detail' ? 420 : 360;
  let hGrid = null;
  if (!ter.void) {
    if (block) {
      const B = block, bh = B.size / 2, rr = B.size * 0.11, n = low ? 80 : 220, c = Math.cos(B.rot), s = Math.sin(B.rot);
      const toW = (lx, lz) => [B.cx + lx * c - lz * s, B.cz + lx * s + lz * c];
      const hAt = (lx, lz) => { const [x, z] = toW(lx, lz); return ter.h(x, z); };
      let gmin = Infinity; for (let j = 0; j <= 16; j++) for (let i = 0; i <= 16; i++) gmin = Math.min(gmin, hAt(-bh + i / 16 * B.size, -bh + j / 16 * B.size));
      const bottom = B.bottom ?? (gmin - Math.max(0.25, B.size * 0.04));
      const grid = []; const N1 = n + 1;
      const P0 = new Float32Array(N1 * N1 * 3), Cc = new Float32Array(N1 * N1 * 3);
      const top = { positions: [], normals: [], uvs: [], colors: [], indices: [] };
      const verts = [];
      for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
        let lx = -bh + (i / n) * B.size, lz = -bh + (j / n) * B.size; [lx, lz] = rrProject(lx, lz, bh, rr);
        const [x, z] = toW(lx, lz), y = Math.max(ter.h(x, z), bottom + 0.02);
        const e = 0.05, dx = (ter.h(x + e, z) - ter.h(x - e, z)) / (2 * e), dz = (ter.h(x, z + e) - ter.h(x, z - e)) / (2 * e);
        verts.push([x, y, z, ...V.norm([-dx, 1, -dz]), ...colorFn(x, y, z, Math.hypot(dx, dz), levelFn ? levelFn(x, z) : null)]);
      }
      const I = [];
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const a = j * N1 + i; I.push(a, a + N1 + 1, a + 1, a, a + N1, a + N1 + 1); }
      // skirt: perimeter ring down to the bottom
      const ring = [];
      for (let i = 0; i < n; i++) ring.push(i); for (let j = 0; j < n; j++) ring.push(j * N1 + n); for (let i = n; i > 0; i--) ring.push(n * N1 + i); for (let j = n; j > 0; j--) ring.push(j * N1);
      const cutC = srgb(r.kind === 'cliffs' || P.sand === '#1E1E21' ? '#2A2A2C' : '#B49D78').map(E.srgbToLinear);
      const base0 = verts.length;
      ring.forEach((k) => { const v = verts[k]; const nx = v[0] - B.cx, nz = v[2] - B.cz, l = Math.hypot(nx, nz) || 1; verts.push([v[0], v[1], v[2], nx / l, 0, nz / l, ...cutC.map((q) => q * 0.95)]); verts.push([v[0], bottom, v[2], nx / l, 0, nz / l, ...cutC.map((q) => q * 0.75)]); });
      for (let k = 0; k < ring.length; k++) { const a = base0 + k * 2, b = base0 + ((k + 1) % ring.length) * 2; I.push(a, b, a + 1, b, b + 1, a + 1); }
      const bot = verts.length; verts.push([B.cx, bottom, B.cz, 0, -1, 0, ...cutC.map((q) => q * 0.6)]);
      ring.forEach((k, idx) => { verts.push([verts[k][0], bottom, verts[k][2], 0, -1, 0, ...cutC.map((q) => q * 0.6)]); });
      for (let k = 0; k < ring.length; k++) I.push(bot, bot + 1 + ((k + 1) % ring.length), bot + 1 + k);
      const mesh = { positions: new Float32Array(verts.flatMap((v) => v.slice(0, 3))), normals: new Float32Array(verts.flatMap((v) => v.slice(3, 6))), uvs: new Float32Array(verts.length * 2), colors: new Float32Array(verts.flatMap((v) => v.slice(6, 9))), indices: new Uint32Array(I) };
      mesh.bounds = E.computeBounds(mesh.positions);
      add(tagSurf(mesh, 0, r.kind === 'dunes' || r.kind === 'shore' ? 0.6 : 0), { surf: true });
      block._bottom = bottom; block._rr = rr; block._toW = toW;
      add(E.plane({ width: 400, depth: 400 }), { color: '#0C1A2A', roughness: 0.95, castShadow: false }, { position: [B.cx, bottom - 0.01, B.cz] }).material.shadowCatcher = true;
      hGrid = sampleGrid(ter.h, 128, S, 0, 0);
    } else {
      hGrid = sampleGrid(ter.h, NEAR, S, 0, 0);
      add(gridMesh(hGrid, NEAR, S, 0, 0, colorFn, { lvFn: levelFn }), { surf: true });
      if (!cave && r.kind !== 'tank') {   // far terrain to the horizon (no shadows), sunk under the near patch
        const FN = low ? 64 : 220, far = sampleGrid((x, z) => ter.h(x, z) * (1 + Math.max(0, Math.hypot(x, z) - 60) * 0.004), FN, WORLD.far, 0, 0);
        add(gridMesh(far, FN, WORLD.far, 0, 0, colorFn, { lvFn: levelFn, holeHalf: half - 1.5, sink: 0.6 }), { surf: true });
      }
      if (cave && ter.ceil && mode === 'detail') {
        const cg = sampleGrid(ter.ceil, 96, S + 8, 0, 0);
        add(tagSurf(gridMesh(cg, 200, S + 8, 0, 0, (x, y, z, sl) => colorFn(x, y, z, sl, null).map((v) => v * 0.8), { down: true }), 1), { surf: true });
      }
      if (cave && mode === 'toy') {    // cut-away cave: low walls around the floor so it reads as a cavity
        const ring = E.lathe([[half * 0.98, -1], [half * 1.02, 0], [half * 0.98, 2.5]], { segments: 64, color: srgb('#4A4038') });
      }
    }
  }
  // ice body (glacier), frozen lake
  if (ter.ice && !block) {
    const ig = sampleGrid((x, z) => ter.ice(x, z) > -50 ? Math.max(ter.ice(x, z), ter.h(x, z) + 0.05) : ter.h(x, z) - 0.2, 120, S, 0, 0);
    add(gridMesh(ig, 120, S, 0, 0, (x, y, z, sl) => [0.75, 0.88, 0.95].map((v) => v * (0.85 + 0.15 * Math.sin(x * 3) * Math.sin(z * 2.7)))), { color: '#FFFFFF', roughness: 0.25, clearcoat: 0.7 });
  }

  // ── landmarks (void worlds, world tree, towns) ──
  const lmAnim = [];
  for (const L of landmarks) {
    const it = add(L.mesh, L.mat, { position: L.at ? [...L.at] : [0, 0, 0], scale: L.scale ?? 1 });
    if (L.anim) lmAnim.push({ it, base: L.at ? [...L.at] : [0, 0, 0], ...L.anim });
  }
  // ── liquid surface ──
  let liquid = null;
  if (levelFn && liquidKindName && !(underwater && mode !== 'block')) {
    liquid = buildLiquid(engine, scene, w, pipes, { levelFn, block, mode, kind: liquidKindName, hGrid, low });
    disposers.push(liquid.dispose);
  }
  if (ter.frozen) add(E.plane({ width: S * 2, depth: S * 2 }), { color: '#CFE6F2', roughness: 0.15, clearcoat: 0.8, castShadow: false }, { position: [0, 0.01, 0] });

  // ── props ──
  const ctx = { pal: P, night, glassColor: opt.columns?.glassColor, crystalColor: null };
  const inScope = (x, z) => block ? rrSdf(...(() => { const c = Math.cos(-block.rot), s = Math.sin(-block.rot), dx = x - block.cx, dz = z - block.cz; return [dx * c - dz * s, dx * s + dz * c]; })(), block.size / 2 - 0.15, block._rr) < 0 : true;
  const groups = new Map(), anim = { sway: [], flock: [], school: [], herd: [], float: [], spin: [] };
  const lightsWanted = [];
  const variants = new Map();
  const getVariant = (b, k, spec) => { const key = b + ':' + k + ':' + (spec?.glow ? 'g' : '') + (spec?.snowy ? 's' : '') + (spec?.big ? 'b' : ''); if (!variants.has(key)) variants.set(key, buildProp(b, hash32(w.seed + key), { ...ctx, spec, snowy: P.snowCover })); return variants.get(key); };
  let props = low ? w.props.filter((p, i) => p.group !== 'static' || /grassTuft|flowerPatch|fern|reeds|shells|pebbles|mossClump|crystalTuft/.test(p.b) ? i % 3 === 0 : true) : w.props.slice();
  // devastation / options add or swap props
  if (dev.dead > 0.3) props = props.map((p) => (/palm|conifer|broadleaf|birch|willow|acacia|jungleTree/.test(p.b) && p.rnd < dev.dead ? { ...p, b: 'deadTree' } : p)).filter((p) => !(/grassTuft|flowerPatch|fern|bush/.test(p.b) && p.rnd < dev.dead * 0.8));
  if (dev.burnt > 0.3) props = props.map((p) => (/palm|conifer|broadleaf|birch|willow|acacia|jungleTree|bush/.test(p.b) && p.rnd < dev.burnt ? { ...p, b: 'deadTree' } : p)).filter((p) => !(/grassTuft|flowerPatch|fern/.test(p.b) && p.rnd < dev.burnt));
  const rr0 = rng(hash32(w.seed + '#extra'));
  const scatter = (b, n, where = 'land', extra = {}) => { for (let k = 0; k < n; k++) { const x = (rr0() - 0.5) * S * 0.8, z = (rr0() - 0.5) * S * 0.8, y = ter.void ? 0 : ter.h(x, z), lv = levelFn ? levelFn(x, z) : -99; if (where === 'land' && y < lv + 0.1) continue; props.push({ b, x, y, z, s: 0.7 + rr0() * 0.6, rot: rr0() * 6.28, group: 'static', spec: {}, rnd: rr0(), ...extra }); } };
  if (dev.ruins) scatter('ruinBlock', Math.round(dev.ruins * 18));
  if (dev.overgrown) scatter('mossClump', Math.round(dev.overgrown * 60));
  if (dev.toxic) scatter('sporePod', Math.round(dev.toxic * 16));
  if (opt.columns?.on || (opt.columns?.on !== false && r.key === 'basaltCliffs')) { scatter('hexColumn', 10, 'any'); if ((opt.columns?.glass ?? (r.key === 'basaltCliffs' ? 0.5 : 0)) > 0) scatter('glassColumns', Math.round((opt.columns.glass || 0.5) * 8), 'any'); }
  if (opt.mine) { scatter('mineCart', 2); scatter('rails', 3); scatter('pickaxe', 3); scatter('skeleton', 1); }
  // place
  const folStrip = new InstanceList(), folCard = new InstanceList();
  const pushInst = (L, M, rot, sc) => {   // local instances → world
    const A = L.a, c = Math.cos(rot), sn = Math.sin(rot);
    for (let i = 0; i < A.length; i += 12) {
      const x = A[i] * sc, y = A[i + 1] * sc, z = A[i + 2] * sc, dx = A[i + 4], dz = A[i + 6];
      const dst = A[i + 7] === 0 || A[i + 7] === 4 ? folStrip : folCard;
      dst.push([M[0] + x * c + z * sn, M[1] + y, M[2] - x * sn + z * c], A[i + 3] * sc, [dx * c + dz * sn, A[i + 5], -dx * sn + dz * c], A[i + 7], [A[i + 8], A[i + 9], A[i + 10]], A[i + 11]);
    }
  };
  const trees = new Map();
  const leafCol = (P.snowCover ? null : null);
  const coverProps = new Set(['grassTuft', 'flowerPatch', 'fern', 'reeds', 'mossClump']);
  for (const p of props) {
    if (!inScope(p.x, p.z) && p.group !== 'flock') continue;
    const k = Math.floor(p.rnd * 4);
    if (coverProps.has(p.b) && !p.spec?.sea && r.kind !== 'seabed') continue;   // drawn by the ground-cover instances
    if (r.underwater && (/^(coral|anemone|sponge|kelp)$/.test(p.b) || p.spec?.sea)) continue;   // drawn by the reef generator
    const sp = speciesFor(p.b);
    if (sp) {   // branching tree: trunk item (sways) + leaf instances
      const key = sp + ':' + Math.floor(p.rnd * 8);
      if (!trees.has(key)) trees.set(key, buildTree(hash32(w.seed + key), sp, { season: w.season, snowy: P.snowCover, leafColor: r.sky?.alien ? P.foliage : null }));
      const T = trees.get(key), sc = p.s * (sp === 'jungle' ? 1.1 : 0.9), y0 = p.y - 0.05;
      if (!T.tagged) { tagSurf(T.trunk, 10, sp === 'birch' || sp === 'crystal' ? 1 : 0); T.tagged = true; }
      add(T.trunk, { surf: true }, { position: [p.x, y0, p.z], rotation: [0, p.rot, 0], scale: sc });   // bark surface (static; leaves sway in their shader)
      pushInst(T.leaves, [p.x, y0, p.z], p.rot, sc);
      continue;
    }
    if (p.b === 'bush' || p.b === 'bigLeaf') {
      const rr = rng(hash32(w.seed + 'bush' + p.x)), base = srgb(p.spec?.dry ? '#8A7E52' : P.foliage);
      const n = p.b === 'bush' ? 70 : 7;
      for (let i = 0; i < n; i++) {
        if (p.b === 'bush') { const q = [p.x + (rr() - 0.5) * 0.6 * p.s, p.y + 0.08 + rr() * 0.4 * p.s, p.z + (rr() - 0.5) * 0.6 * p.s]; folCard.push(q, 0.06 * p.s + rr() * 0.03, V.norm([rr() - 0.5, 0.8, rr() - 0.5]), 1, base.map((v) => E.srgbToLinear(v * (0.75 + rr() * 0.45))), 0.6); }
        else { const a = (i / n) * 6.28 + rr(); folStrip.push([p.x, p.y + 0.05, p.z], 0.8 + rr() * 0.5, V.norm([Math.cos(a), 0.7, Math.sin(a)]), 4, srgb('#2F6B2A').map((v) => E.srgbToLinear(v * (0.8 + rr() * 0.4))), 0.5); }
      }
      continue;
    }
    const parts = p.b === 'ruinBlock' ? buildRare('ruins', hash32(w.seed + k), ctx) : p.b === 'mineCart' || p.b === 'rails' || p.b === 'pickaxe' || p.b === 'skeleton' ? mineProp(p.b, k) : getVariant(p.b, k, p.spec);
    if (!parts || !parts.length) continue;
    if ((parts[0].hang || p.spec?.where === 'ceiling') && mode !== 'detail') continue;   // the ceiling is cut away outside the detail view
    let y = p.y;
    const scale = (parts[0].scale || 1) * p.s;
    if (p.b === 'pier') {   // run from the shore out to sea
      const sea = ter.seaward || [0, -1];
      const rot = Math.atan2(sea[0], sea[1]);
      for (const part of parts) add(part.mesh, part.mat, { position: [p.x, (levelFn ? levelFn(p.x, p.z) : 0) - 0.05, p.z], rotation: [0, rot, 0], scale: 0.6 });
      continue;
    }
    if (parts[0].hang) y = p.y;   // stalactite: at the ceiling
    if (p.spec?.into === 'water' || p.group === 'float') y = levelFn ? levelFn(p.x, p.z) : y;
    if (p.b === 'bungalow' && levelFn) y = levelFn(p.x, p.z) + 0.3;
    const tr = { position: [p.x, y, p.z], rotation: [0, p.rot, 0], scale };
    if (p.group === 'static') {
      for (let i = 0; i < parts.length; i++) {
        const part = parts[i], key = p.b + ':' + i + ':' + JSON.stringify(part.mat);
        if (!groups.has(key)) groups.set(key, { mat: part.mat, meshes: [] });
        groups.get(key).meshes.push(E.transformMesh(part.mesh, M4.trs(tr.position, tr.rotation, [scale, scale, scale])));
        if (part.light) lightsWanted.push({ pos: [p.x, y + part.light.y * scale, p.z], ...part.light });
      }
    } else {
      const its = parts.map((part) => add(part.mesh, { ...part.mat, castShadow: p.group !== 'flock' && p.group !== 'school' }, { ...tr, position: [...tr.position] }));
      const a = { items: its, base: [p.x, y, p.z], rot: p.rot, s: scale, phase: p.rnd * 100, vel: [0, 0, 0], spec: p.spec, b: p.b, scatter: 0 };
      (anim[p.group] || anim.sway).push(a);
      parts.forEach((part) => part.light && lightsWanted.push({ pos: [p.x, y + part.light.y * scale, p.z], ...part.light }));
    }
  }
  for (const [, g] of groups) {
    // merge in chunks to keep vertex buffers reasonable
    for (let i = 0; i < g.meshes.length; i += 300) add(E.mergeMeshes(g.meshes.slice(i, i + 300)), g.mat);
  }
  // ── ground cover: dense instanced grass clumps, reeds, ferns, flowers ──
  const vegKind = { shore: 1, island: 1, plains: 1, wetland: 1, river: 1, mountains: 1, town: 0.6, worldTree: 1, cliffs: 0.5, canyon: 0.15, dunes: 0.06, volcano: 0.1, craters: 0.1, saltflat: 0, glacier: 0.02, snowfield: 0.03, seabed: 0, tank: 0, cave: 0 }[r.kind] ?? 0;
  if (vegKind > 0 && !ter.void && r.key !== 'desertBlack') {
    const nz = E.makeNoise(hash32(w.seed + '#cover'));
    const has = (id) => r.props.some(([x]) => x === id);
    const tall = has('tallGrass') ? 0.55 : r.key === 'rainforest' ? 0.4 : 0.26;
    const flowerP = has('flowers') || has('understory') ? (w.season === 'spring' ? 0.14 : w.season === 'summer' ? 0.08 : 0.02) : 0.02;
    const fernP = has('understory') || has('vines') || has('bigLeaves') ? 0.07 : 0;
    const gC = srgb(P.grass), fC = srgb(P.foliage), dryC = srgb('#B8A46A');
    const dryness = (w.season === 'autumn' ? 0.35 : 0) + (w.climate === 'arid' ? 0.8 : 0) + (dev.dead || 0) + (dev.burnt || 0);
    const rs = rng(hash32(w.seed + '#cs'));
    // canopy cover: little grass in deep shade under the trees (leaf litter instead)
    const CG = 64, cov = new Float32Array(CG * CG), cs = S / CG;
    for (const [tx, tz, ts] of w.trees || []) { const R = 1.1 * ts + 0.5; for (let j = Math.max(0, Math.floor((tz - R + half) / cs)); j <= Math.min(CG - 1, Math.floor((tz + R + half) / cs)); j++) for (let i = Math.max(0, Math.floor((tx - R + half) / cs)); i <= Math.min(CG - 1, Math.floor((tx + R + half) / cs)); i++) { const d = Math.hypot(-half + (i + 0.5) * cs - tx, -half + (j + 0.5) * cs - tz) / R; if (d < 1) cov[j * CG + i] = Math.min(1, cov[j * CG + i] + (1 - d)); } }
    const covAt = (x, z) => { const i = Math.floor((x + half) / cs), j = Math.floor((z + half) / cs); return i < 0 || j < 0 || i >= CG || j >= CG ? 0 : cov[j * CG + i]; };
    const sample = (x, z) => {
      if (!inScope(x, z)) return null;
      const y = ter.h(x, z), lv = levelFn ? levelFn(x, z) : -99, above = y - lv;
      const e = 0.15, sl = Math.hypot(ter.h(x + e, z) - ter.h(x - e, z), ter.h(x, z + e) - ter.h(x, z - e)) / (2 * e);
      const n = [-(ter.h(x + e, z) - ter.h(x - e, z)) / (2 * e), 1, -(ter.h(x, z + e) - ter.h(x, z - e)) / (2 * e)];
      const patch = nz.fbm2(x * 0.18, z * 0.18, { octaves: 3 }) * 0.5 + 0.5;
      if (above < 0.1) { if ((r.kind === 'wetland' || r.kind === 'river') && above > -0.3 && rs() < 0.5) return { y, n, kind: 'reed', c: mixc(srgb('#7C8A4A'), srgb('#9A9A5A'), rs()), h: 0.9 }; return null; }
      if (sl > 0.8 || rs() > vegKind * (0.35 + patch) * (1 - covAt(x, z) * 0.85)) return null;
      if (r.kind === 'mountains' && y > 5 + patch) return null;
      if (P.snowCover && rs() > 0.08) return null;
      if ((r.kind === 'shore' || r.kind === 'island' || r.kind === 'cliffs') && above < 0.5) { if (rs() > 0.18) return null; return { y, n, kind: 'dry', c: mixc(gC, dryC, 0.55), h: 0.3 }; }
      if (r.kind === 'dunes' || r.kind === 'craters' || r.kind === 'canyon' || r.kind === 'volcano') return { y, n, kind: 'dry', c: dryC, h: 0.22 };
      const u = rs();
      if (u < fernP) return { y, n, kind: 'fern', c: fC, h: 0.4 };
      if (u < fernP + flowerP) return { y, n, kind: 'flower', c: gC, h: 0.22 };
      const c = mixc(mixc(gC, fC, patch * 0.6), dryC, Math.min(0.9, dryness * (0.6 + patch * 0.6)));
      return { y, n, kind: 'grass', c, h: tall * (0.7 + patch * 0.6) * (above < 1.2 && levelFn ? 1.15 : 1) };
    };
    const dens = (opt.density ?? 0.6) / 0.6;
    const base = { flowerColor: P.flowers, sample };
    const lists = [];
    if (block) lists.push(scatterCover(hash32(w.seed + 'c1'), { ...base, cx: block.cx, cz: block.cz, half: block.size / 2, count: (low ? 2500 : 16000) * dens }));
    else if (mode === 'detail') { const v = w.views[w.view] || Object.values(w.views)[0]; lists.push(scatterCover(hash32(w.seed + 'c2'), { ...base, ring: { cx: v.eye[0], cz: v.eye[2], radius: 11 }, count: 22000 * dens }), scatterCover(hash32(w.seed + 'c3'), { ...base, cx: w.focus[0], cz: w.focus[1], half: 15, count: 9000 * dens })); }
    else lists.push(scatterCover(hash32(w.seed + 'c4'), { ...base, cx: w.focus[0], cz: w.focus[1], half: 15, count: (low ? 2600 : 20000) * dens }));
    for (const L of lists) { const A = L.a; for (let i = 0; i < A.length; i += 12) (A[i + 7] === 0 || A[i + 7] === 4 ? folStrip : folCard).push([A[i], A[i + 1], A[i + 2]], A[i + 3], [A[i + 4], A[i + 5], A[i + 6]], A[i + 7], [A[i + 8], A[i + 9], A[i + 10]], A[i + 11]); }
  }
  // ── canopy shade on the ground + leaf litter under the trees ──
  if (!block && surfMeshes.length && (w.trees || []).length) {
    const T0 = surfMeshes[0], N1 = NEAR + 1, step = S / NEAR, C = T0.colors;
    const shadeK = w.season === 'winter' ? 0.15 : 0.42;
    for (const [tx, tz, ts] of w.trees) {
      const R = 1.1 * ts + 0.6, i0 = Math.max(0, Math.floor((tx - R + half) / step)), i1 = Math.min(NEAR, Math.ceil((tx + R + half) / step));
      const j0 = Math.max(0, Math.floor((tz - R + half) / step)), j1 = Math.min(NEAR, Math.ceil((tz + R + half) / step));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const d = Math.hypot(-half + i * step - tx, -half + j * step - tz) / R; if (d >= 1) continue; const k = (j * N1 + i) * 3, f = 1 - shadeK * Math.pow(1 - d, 1.4); C[k] *= f; C[k + 1] *= f * 0.97; C[k + 2] *= f * 0.95; }
    }
    if (!P.snowCover && /Forest|forest|rainforest|river|wetland|worldTree|alienMeadow/.test(r.key)) {
      const lr = rng(hash32(w.seed + '#litter'));
      const lc = (w.season === 'autumn' ? ['#B8682E', '#D8A03A', '#8A4A2A', '#C8902E'] : ['#6A5A3A', '#7A6A42', '#5A6A32', '#8A7A4A']).map((h) => E.color(h));
      for (const [tx, tz, ts] of w.trees) for (let k = 0; k < (w.season === 'autumn' ? 70 : 28) * ts; k++) {
        const a = lr() * 6.28, d = Math.pow(lr(), 0.6) * (1.2 * ts + 0.4), x = tx + Math.cos(a) * d, z = tz + Math.sin(a) * d;
        const c = lc[Math.floor(lr() * lc.length)].map((v) => v * (0.75 + lr() * 0.4));
        folCard.push([x, ter.h(x, z) + 0.012, z], 0.045 + lr() * 0.03, V.norm([(lr() - 0.5) * 0.5, 1, (lr() - 0.5) * 0.5]), 1, c, 0);
      }
    }
  }
  // ── underwater life: reefs, kelp, seagrass ──
  if (underwater) {
    const rf = buildReef(w, { cx: block ? block.cx : w.focus[0], cz: block ? block.cz : w.focus[1], half: block ? block.size / 2 : 15, density: opt.density ?? 0.6, low, inScope });
    for (const m of rf.surf) add(m, { surf: true });
    for (const [L, dst] of [[rf.strip, folStrip], [rf.card, folCard]]) { const A = L.a; for (let i = 0; i < A.length; i += 12) dst.push([A[i], A[i + 1], A[i + 2]], A[i + 3], [A[i + 4], A[i + 5], A[i + 6]], A[i + 7], [A[i + 8], A[i + 9], A[i + 10]], A[i + 11]); }
  }
  const folBufs = [];
  const mkInst = (L) => { if (!L.n) return null; const arr = L.array(); const b = engine.device.createBuffer({ size: arr.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST }); engine.device.queue.writeBuffer(b, 0, arr); folBufs.push(b); return { buf: b, n: L.n }; };
  const fStrip = mkInst(folStrip), fCard = mkInst(folCard);
  const folU = engine.device.createBuffer({ size: 48, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const folBG = engine.device.createBindGroup({ layout: pipes.layouts.u, entries: [{ binding: 0, resource: { buffer: folU } }] });
  const folData = new Float32Array(12);
  let tap = [0, 0, 99, 0];
  const drawFoliage = (p, frameBG, strip, card) => {
    if (fStrip) { p.setPipeline(strip); p.setBindGroup(0, frameBG); p.setBindGroup(1, folBG); p.setVertexBuffer(0, fStrip.buf); p.draw(24, fStrip.n); }
    if (fCard) { p.setPipeline(card); p.setBindGroup(0, frameBG); p.setBindGroup(1, folBG); p.setVertexBuffer(0, fCard.buf); p.draw(6, fCard.n); }
  };
  const surfU = engine.device.createBuffer({ size: 32, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const surfBG = engine.device.createBindGroup({ layout: spipes.uL, entries: [{ binding: 0, resource: { buffer: surfU } }] });
  engine.device.queue.writeBuffer(surfU, 0, new Float32Array([0, w.sunAz + 1.3, night ? 1 : 0, 1, levelFn ? levelFn(w.focus[0], w.focus[1]) : -99, 0.3, P.snowCover ? 1 : 0, 0]));
  const drawSurf = (p, frameBG, shadow) => {
    p.setPipeline(shadow ? spipes.shadow : spipes.main); p.setBindGroup(0, frameBG); if (!shadow) p.setBindGroup(1, surfBG);
    for (const m of surfMeshes) { const g = engine.upload(m); p.setVertexBuffer(0, g.vb); p.setIndexBuffer(g.ib, 'uint32'); p.drawIndexed(g.count); }
  };
  scene.onShadow = (ctx) => { if (surfMeshes.length) drawSurf(ctx.pass, ctx.bindGroups.shadowFrame, true); if (fStrip || fCard) drawFoliage(ctx.pass, ctx.bindGroups.shadowFrame, pipes.foliage.shStrip, pipes.foliage.shCard); };
  // flocks / schools start positions
  const water3 = (x, z) => levelFn ? levelFn(x, z) : 0;
  for (const a of anim.flock) { a.center = [w.focus[0], (ter.void ? 0 : w.focusY) + (a.spec?.high ? 6 : a.spec?.low ? 0.6 : 2.5) + (a.b === 'firefly' ? -1.6 : 0), w.focus[1]]; a.radius = a.b === 'firefly' ? 4 : 3 + a.phase % 3; if (a.b === 'firefly' && !night) a.items.forEach((it) => it.visible = false); }
  for (const a of anim.school) { a.center = [a.base[0], underwater ? ter.h(a.base[0], a.base[2]) + 1.2 : water3(a.base[0], a.base[2]) - 0.35, a.base[2]]; a.radius = 0.8 + (a.phase % 1.5); }
  // ── rare feature ──
  if (w.rare && w.rareAt && inScope(...w.rareAt)) {
    const [x, z] = w.rareAt, y = ter.void ? 0 : ter.h(x, z);
    const parts = buildRare(w.rare, hash32(w.seed + '#rare'), { ...ctx, pal: P, beamColor: underwater ? '#9AD8FF' : '#FFF2D0' });
    for (const part of parts) { add(part.mesh, part.mat, { position: [x, /giant|whale|squid|Whale|octopus|migration|shark|sunfish/.test(w.rare) && underwater ? y + 3 : y, z], rotation: [0, rr0() * 6.28, 0], scale: 1.4 }); if (part.light) lightsWanted.unshift({ pos: [x, y + part.light.y * 1.4, z], ...part.light }); }
  }
  // ── local lights (max 8): rare + nearest glowing props, campfires, lighthouse ──
  lightsWanted.sort((a, b) => V.len(V.sub(a.pos, focus3)) - V.len(V.sub(b.pos, focus3)));
  const lights = [];
  const lk = cave || underwater ? 2.6 : night ? 2 : 0.8;
  for (const l of lightsWanted.slice(0, 7)) lights.push({ l: scene.addLight({ position: l.pos, color: l.color, intensity: l.i * lk, radius: cave || underwater ? 7 : 4, size: 0.1, haze: night || cave ? 0.5 : 0 }), base: l.i * lk, flicker: l.flicker });
  let flash = null;
  if (wx.lightning) flash = scene.addLight({ position: [focus3[0], focus3[1] + 30, focus3[2]], color: '#C8D8FF', intensity: 0, radius: 120, size: 2 });

  // ── sky / overlay / weather / bursts (custom passes) ──
  const dev2 = engine.device;
  const skyBuf = dev2.createBuffer({ size: 128, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const skyBG = dev2.createBindGroup({ layout: pipes.layouts.u, entries: [{ binding: 0, resource: { buffer: skyBuf } }] });
  const skyData = new Float32Array(32);
  const alien = !!r.sky?.alien;
  const moonDir = V.norm([-sunDir[0], 0.45, -sunDir[2]]);
  const planetDir = V.norm([Math.cos(az + 2.2), 0.35, Math.sin(az + 2.2)]);
  const writeSky = (t) => {
    skyData.set([...sunDir, tp.twin ? 0.03 : 0.02, ...lin(tp.sunCol), cave || underwater ? 0 : (wx.cloud > 0.7 ? 0.15 : 1) * Math.min(1, tp.I / 2), ...moonDir, tp.moon && !underwater && !cave ? 1 : 0,
      ...planetDir, alien && (tp.planet || tp.rings) || r.key === 'spaceStation' ? (r.key === 'spaceStation' ? 0.5 : 0.18) : 0, ...lin(alien ? '#C89AE8' : '#7A9AD8'), tp.rings || w.rare === 'ringedSky' ? 0.35 : 0,
      tp.stars ? (wx.cloud > 0.7 ? 0.2 : 1) : r.space ? 1 : 0, (w.rare === 'aurora' || w.rare === 'castleAurora' || w.rare === 'auroraOrbit') ? 1 : 0, cave || underwater || r.space ? 0 : Math.min(0.95, (wx.cloud ?? 0.2) + 0.15), (wx.cloud ?? 0) * 0.8,
      ...lin(night ? '#3A4250' : wx.cloud > 0.7 ? '#8A929A' : '#F4F6F8'), 1, wx.rainbow ? 1 : 0, tp.twin ? 1 : 0, t, underwater || cave ? 1 : 0], 0);
    dev2.queue.writeBuffer(skyBuf, 0, skyData);
  };
  writeSky(0);
  const ovBuf = dev2.createBuffer({ size: 32, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const ovBG = dev2.createBindGroup({ layout: pipes.layouts.u, entries: [{ binding: 0, resource: { buffer: ovBuf } }] });
  const surfY = underwater ? (ter.surface ?? 8) : 0;
  dev2.queue.writeBuffer(ovBuf, 0, new Float32Array([surfY, underwater && !cave ? 0.9 : 0, (underwater && !cave) || /rays|godrays/.test(w.timeAlias) ? 1 : 0, 1, ...lin(underwater ? '#9ADCF0' : '#FFF0D0'), 1]));
  const useOverlay = (underwater && !cave) || /rays|godrays/.test(w.timeAlias);
  // weather particles
  const wkind = { rain: 0, snow: 1, blizzard: 2, sand: 2, dust: 2, ash: 4, plankton: 3, sparkle: 3, drip: 4 }[wx.particles];
  const wBuf = dev2.createBuffer({ size: 64, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const wBG = dev2.createBindGroup({ layout: pipes.layouts.u, entries: [{ binding: 0, resource: { buffer: wBuf } }] });
  const wCol = { rain: ['#A8B8C8', 0.25], snow: ['#FFFFFF', 0.8], blizzard: ['#F2F6FA', 0.5], sand: [P.sand, 0.35], dust: ['#C8B8A0', 0.18], ash: ['#4A4440', 0.5], plankton: ['#CFF4FF', 0.5], sparkle: ['#FFFFFF', 0.9], drip: ['#B8D8E8', 0.4] }[wx.particles] || ['#FFFFFF', 0];
  const wCount = { rain: 3000, snow: 2500, blizzard: 3500, sand: 2500, dust: 900, ash: 1500, plankton: 1500, sparkle: 600, drip: 300 }[wx.particles] || 0;
  const wSize = { rain: 0.006, snow: 0.02, blizzard: 0.012, sand: 0.01, dust: 0.02, ash: 0.02, plankton: 0.012, sparkle: 0.01, drip: 0.01 }[wx.particles] || 0.01;
  const additiveW = /plankton|sparkle|snow|blizzard/.test(wx.particles || '');
  // bursts
  const BMAX = 768, bData = new Float32Array(BMAX * 8), bursts = [];
  const bBuf = dev2.createBuffer({ size: BMAX * 32, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
  const emit = (p, n, { color = '#FFFFFF', size = 0.03, speed = 1, up = 1, life = 1.2, gravity = -2, alpha = 0.9, additive = true, spread = 1 } = {}) => {
    const c = lin(color);
    for (let i = 0; i < n && bursts.length < BMAX; i++) { const a = Math.random() * 6.28, u = Math.random(); bursts.push({ p: [...p], v: [Math.cos(a) * u * speed * spread, (0.4 + Math.random()) * speed * up, Math.sin(a) * u * speed * spread], age: 0, life: life * (0.6 + Math.random() * 0.8), c, size, alpha, gravity, additive }); }
  };

  const prevOpaque = scene.onOpaque, prevTrans = scene.onTransparent;
  scene.onOpaque = (ctx) => {
    if (prevOpaque) prevOpaque(ctx);
    if (surfMeshes.length) drawSurf(ctx.pass, ctx.bindGroups.frame, false);
    if (fStrip || fCard) drawFoliage(ctx.pass, ctx.bindGroups.frame, pipes.foliage.strip, pipes.foliage.card);
    const p = ctx.pass; p.setPipeline(pipes.sky); p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, skyBG); p.draw(3);
  };
  scene.onTransparent = (ctx) => {
    if (prevTrans) prevTrans(ctx);
    const p = ctx.pass;
    if (liquid) liquid.draw(ctx);
    if (useOverlay) { p.setPipeline(pipes.overlay); p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, ovBG); p.setBindGroup(2, ctx.bindGroups.trans); p.draw(3); }
    if (wCount) {
      const cam = mode === 'toy' ? [focus3[0], focus3[1] + (underwater ? 2 : 3), focus3[2]] : ctx.camera.eye, hs = mode === 'toy' ? 9 : underwater ? 8 : 9;
      dev2.queue.writeBuffer(wBuf, 0, new Float32Array([cam[0], cam[1] + (wkind === 2 ? -hs * 0.6 : 0), cam[2], hs, wCount, wkind, 1, wSize * (mode === 'toy' ? 1.6 : 1), wind[0], wind[1], 1 + gust * 3, -99, ...lin(wCol[0]), wCol[1]]));
      p.setPipeline(pipes.weather[additiveW ? 0 : 1]); p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, wBG); p.draw(6, mode === 'toy' ? Math.round(wCount * 0.35) : wCount);
    }
    if (bursts.length) {
      for (const add of [true, false]) {
        let n = 0;
        for (const b of bursts) { if (b.additive !== add) continue; const k = 1 - b.age / b.life; bData.set([...b.p, b.size * (add ? 1 : 1.5)], n * 8); bData.set([...b.c, b.alpha * k * (add ? 1 : 0.8)], n * 8 + 4); n++; }
        if (!n) continue;
        dev2.queue.writeBuffer(bBuf, add ? 0 : BMAX * 16, bData, 0, n * 8);
        p.setPipeline(pipes.burst[add ? 0 : 1]); p.setBindGroup(0, ctx.bindGroups.frame); p.setVertexBuffer(0, bBuf, add ? 0 : BMAX * 16); p.draw(6, n);
      }
    }
  };

  // ── animation ──
  let leafT = 0;
  let wind = [1, 0.3], gust = 0, gustT = 0, flashT = 3 + Math.random() * 5, lastT = null, pulse = 0;
  const stopMotion = mode === 'toy' && opt.toyCamera?.stopMotion;
  const update = (t0, dt) => {
    if (t0 === lastT) return; lastT = t0;
    dt = Math.min(dt ?? 1 / 60, 0.1);
    const t = stopMotion ? Math.floor(t0 * 8) / 8 : t0;
    writeSky(t);
    gustT -= dt; if (gustT <= 0) { gust = Math.random() * (wx.wave ?? 0.4); gustT = 2 + Math.random() * 4; } gust *= Math.exp(-dt * 0.6);
    for (const a of anim.sway) {
      const k = 0.025 + gust * 0.06 + (a.scatter || 0) * 0.25; a.scatter = (a.scatter || 0) * Math.exp(-dt * 2.5);
      const sx = Math.sin(t * 1.3 + a.phase) * k, sz = Math.cos(t * 1.1 + a.phase * 1.3) * k * 0.6;
      for (const it of a.items) it.rotation = [sz, a.rot, sx];
    }
    for (const a of anim.flock) {
      const sp = a.b === 'firefly' ? 0.25 : a.b === 'butterfly' || a.b === 'dragonfly' ? 0.6 : 0.35;
      const ang = t * sp + a.phase;
      const R = a.radius * (1 + a.scatter * 1.5);
      const x = a.center[0] + Math.cos(ang) * R + (a.b === 'firefly' ? Math.sin(t * 0.7 + a.phase * 3) * 1.5 : 0);
      const z = a.center[2] + Math.sin(ang * 1.1) * R * 0.8;
      const y = a.center[1] + Math.sin(t * 0.8 + a.phase) * 0.4 + a.scatter * 3;
      a.scatter *= Math.exp(-dt * 0.4);
      const flap = Math.sin(t * (a.b === 'firefly' ? 0 : 9) + a.phase) * 0.6;
      for (const it of a.items) { it.position = [x, y, z]; it.rotation = [0, -ang + Math.PI / 2, flap * 0.3]; }
    }
    for (const a of anim.school) {
      const ang = t * 0.5 + a.phase, R = a.radius * (1 + a.scatter * 2);
      a.scatter *= Math.exp(-dt * 0.7);
      const x = a.center[0] + Math.cos(ang) * R, z = a.center[2] + Math.sin(ang) * R, y = a.center[1] + Math.sin(t + a.phase) * 0.12;
      for (const it of a.items) { it.position = [x, y, z]; it.rotation = [0, -ang, Math.sin(t * 6 + a.phase) * 0.15]; }
    }
    for (const a of anim.herd) {
      if (a.scatter > 0.01) { a.base[0] += a.vel[0] * dt * a.scatter; a.base[2] += a.vel[2] * dt * a.scatter; a.scatter *= Math.exp(-dt * 0.8); a.base[1] = ter.void ? 0 : ter.h(a.base[0], a.base[2]); }
      const bob = Math.abs(Math.sin(t * 4 + a.phase)) * 0.01 * (a.scatter > 0.05 ? 3 : 0.3);
      for (const it of a.items) { it.position = [a.base[0], a.base[1] + bob, a.base[2]]; it.rotation = [0, a.scatter > 0.05 ? Math.atan2(a.vel[0], a.vel[2]) : a.rot + Math.sin(t * 0.3 + a.phase) * 0.4, 0]; }
    }
    for (const a of anim.float) {
      const lv = levelFn ? levelFn(a.base[0], a.base[2]) : 0;
      const h = liquid ? liquid.heightAt(a.base[0], a.base[2], t) : 0;
      if (a.push) { a.base[0] += a.push[0] * dt; a.base[2] += a.push[1] * dt; a.push = a.push.map((v) => v * Math.exp(-dt * 0.7)); }
      for (const it of a.items) { it.position = [a.base[0], lv + h, a.base[2]]; it.rotation = [Math.sin(t * 1.1 + a.phase) * 0.06, a.rot, Math.cos(t * 0.9 + a.phase) * 0.06]; }
    }
    for (const a of lmAnim) {
      if (a.bob != null) a.it.position = [a.base[0], a.base[1] + Math.sin(t * 0.45 + a.phase) * a.bob, a.base[2]];
      if (a.spin) a.it.rotation = a.axis === 'z' ? [0, 0, t * a.spin] : [t * a.spin * 0.7, t * a.spin, 0];
      if (a.drift) a.it.position = a.base.map((v, k) => v + Math.sin(t * 0.05 + a.phase) * a.drift[k] * 40);
      if (a.orbit) { const ang = t * a.speed + a.phase; a.it.position = [Math.cos(ang) * a.orbit, a.base[1], Math.sin(ang) * a.orbit]; a.it.rotation = [0, -ang, 0]; }
    }
    for (const L of lights) { L.l.intensity = L.base * (1 + pulse * 2) * (L.flicker ? 0.85 + 0.15 * Math.sin(t * 17 + Math.sin(t * 5) * 3) : 1); }
    pulse *= Math.exp(-dt * 2);
    if (flash) { flashT -= dt; if (flashT < 0) { flash.intensity = 60; flashT = 4 + Math.random() * 7; } else flash.intensity *= Math.exp(-dt * 12); }
    for (let i = bursts.length - 1; i >= 0; i--) { const b = bursts[i]; b.age += dt; if (b.age > b.life) { bursts.splice(i, 1); continue; } b.v[1] += b.gravity * dt; b.p = V.add(b.p, V.scale(b.v, dt)); }
    tap[2] += dt;
    if ((w.trees || []).length && !underwater) {
      leafT -= dt;
      if (leafT < 0) {
        leafT = w.season === 'autumn' ? 0.12 : 0.6;
        const [tx, tz, ts] = w.trees[Math.floor(Math.random() * w.trees.length)];
        const lcol = w.season === 'autumn' ? ['#D8782E', '#E8B040', '#B84A2A'][Math.floor(Math.random() * 3)] : '#7A9A3A';
        if (w.season !== 'winter') emit([tx + (Math.random() - 0.5) * ts, ter.h(tx, tz) + 2.4 * ts, tz + (Math.random() - 0.5) * ts], 1, { color: lcol, size: 0.035, speed: 0.25, up: 0.1, gravity: -0.18, life: 9, additive: false, alpha: 0.95, spread: 2 });
        if (!night && Math.random() < 0.5) emit([focus3[0] + (Math.random() - 0.5) * 8, focus3[1] + 0.4 + Math.random(), focus3[2] + (Math.random() - 0.5) * 8], 1, { color: '#FFE8A0', size: 0.012, speed: 0.06, up: 0.2, gravity: 0.01, life: 6, additive: true, alpha: 0.7 });
      }
    }
    folData.set([wind[0], wind[1], 0.35 + gust * 1.2 + (wx.wave ?? 0.4) * 0.4, t, tap[0], tap[1], tap[2], tap[3], P.snowCover ? 0.6 : 0, 1, 0, 0]);
    engine.device.queue.writeBuffer(folU, 0, folData);
    if (tap[2] < 2.5) scene.wantsFrame = true;
    if (liquid) liquid.update(t, dt);
    if (bursts.length || (liquid && liquid.active()) || pulse > 0.01) scene.wantsFrame = true;
  };
  const prevUpdate = scene.update;
  scene.update = (t, dt) => { if (prevUpdate) prevUpdate(t, dt); update(t, dt); if (scene.wantsFrame) { scene.wantsFrame = false; queueMicrotask(() => scene.changed()); } };

  // ── interactions ──
  const interact = new Set(r.interact.map(([id]) => id).filter((id) => opt.allow?.interact?.[id] !== false));
  const raycast = (e, vp) => {
    const cr = engine.canvas.getBoundingClientRect();
    const rc = vp.element ? vp.element.getBoundingClientRect() : (() => { const q = typeof vp.rect === 'function' ? vp.rect() : vp.rect || { x: 0, y: 0, w: cr.width, h: cr.height }; return { left: cr.left + q.x, top: cr.top + q.y, width: q.w, height: q.h }; })();
    const x = ((e.clientX - rc.left) / rc.width) * 2 - 1, y = 1 - ((e.clientY - rc.top) / rc.height) * 2;
    const m = vp.camera.matrices(rc.width / rc.height).invViewProj;
    const a = M4.transformPoint(m, [x, y, 0]), b = M4.transformPoint(m, [x, y, 1]);
    const d = V.norm(V.sub(b, a));
    let s = 0.05, hit = null, water = null;
    for (let i = 0; i < 260 && s < 200; i++) {
      const p = V.add(a, V.scale(d, s));
      const g = ter.void ? -1e9 : ter.h(p[0], p[2]), lv = levelFn ? levelFn(p[0], p[2]) : -1e9;
      if (!water && levelFn && p[1] <= lv && !underwater) water = [p[0], lv, p[2]];
      if (p[1] <= g) { hit = [p[0], g, p[2]]; break; }
      s += Math.max(0.03, s * 0.02);
    }
    return { ground: hit, water, dir: d, origin: a, air: V.add(a, V.scale(d, 6)) };
  };
  const drags = new Map();
  const react = (hit, kind, strength = 1) => {
    const p = hit.water || hit.ground || hit.air;
    if (!p) return false;
    if (kind === 'tap' && hit.ground && (fStrip || fCard)) { tap = [hit.ground[0], hit.ground[2], 0, 1]; scene.changed(); }
    const near = (a, R) => Math.hypot(a.base[0] - p[0], a.base[2] - p[2]) < R;
    let did = false;
    if (hit.water && liquid && (interact.has('ripple') || interact.has('glowRipple') || interact.has('brineRipple') || interact.has('lavaCrack'))) { liquid.poke(hit.water[0], hit.water[2], kind === 'drag' ? -0.012 : -0.05 * strength, kind === 'drag' ? 0.12 : 0.28); did = true;
      if (kind === 'tap') emit(hit.water, 14, { color: liquidKindName === 'lava' ? '#FF8A3A' : '#E8F4FF', size: 0.025, speed: 1.4, up: 1.2, gravity: -5, life: 0.7, additive: liquidKindName === 'lava' || night }); }
    if (kind !== 'tap') return did;
    // creatures scatter
    if (interact.has('creatures') || interact.has('fish') || interact.has('herd') || interact.has('jellyScatter') || interact.has('krill')) {
      for (const a of [...anim.flock, ...anim.school]) { if (Math.hypot(a.center[0] - p[0], a.center[2] - p[2]) < 6) { a.scatter = 1; did = true; } }
      for (const a of anim.herd) if (near(a, 4)) { const d = V.norm([a.base[0] - p[0], 0, a.base[2] - p[2]]); a.vel = V.scale(d, 1.6); a.scatter = 1; did = true; }
    }
    const ground = hit.ground || p;
    if (['sway', 'palmShake', 'wind', 'grassWind', 'reedWind', 'lilySway', 'kelpPart', 'lightPart', 'paddyWind'].some((k) => interact.has(k))) { for (const a of anim.sway) if (near(a, 3)) { a.scatter = 1; did = true; } gust = Math.max(gust, 0.8); if (interact.has('palmShake') || interact.has('sway') || interact.has('shakeSnow') || interact.has('fruitDrop')) emit([ground[0], ground[1] + 1.6, ground[2]], 10, { color: P.snowCover ? '#FFFFFF' : P.foliage, size: 0.04, speed: 0.6, up: 0.2, gravity: -1.2, life: 2, additive: false }); }
    if (['sandTrail', 'sandGust', 'duneSlide', 'dust', 'magnet', 'ashWind', 'lowGDust'].some((k) => interact.has(k)) && hit.ground) { emit(hit.ground, 40, { color: P.sand, size: 0.05, speed: 1.2, up: 0.5, gravity: -0.6, life: 1.8, additive: false, alpha: 0.6 }); did = true; }
    if (['snowTrail', 'blizzard', 'snowWind', 'avalanche', 'shakeSnow'].some((k) => interact.has(k)) && hit.ground) { emit(hit.ground, 50, { color: '#FFFFFF', size: 0.04, speed: 1.5, up: 0.8, gravity: -1, life: 1.6, additive: false }); did = true; }
    if (['steam', 'seaSteam', 'volcanoSmoke', 'ventBurst', 'geyser', 'spray'].some((k) => interact.has(k)) && hit.ground) { emit(hit.ground, 40, { color: '#E8E8E8', size: 0.18, speed: 0.6, up: 2.5, gravity: 0.6, life: 2.4, additive: false, alpha: 0.35 }); did = true; }
    if (['spores', 'sporePulse', 'podPop', 'pollenLight', 'petals'].some((k) => interact.has(k))) { emit(ground, 50, { color: interact.has('petals') ? P.flowers : '#C8FF8A', size: 0.03, speed: 0.6, up: 0.6, gravity: 0.05, life: 3, additive: true, alpha: 0.7 }); did = true; }
    if (['crystalPulse', 'chainPulse', 'glowPulse', 'bioPulse', 'fluorPulse', 'glassChime', 'resonance', 'sparkle', 'reflect'].some((k) => interact.has(k))) { pulse = 1; emit(ground, 30, { color: '#BFEFFF', size: 0.025, speed: 0.8, up: 0.8, gravity: 0, life: 1.4, additive: true }); did = true; }
    if (['fireflies'].some((k) => interact.has(k)) && night) { for (const a of anim.flock) if (a.b === 'firefly') a.scatter = 1; emit(ground, 30, { color: '#D8FF6A', size: 0.02, speed: 0.5, up: 0.5, gravity: 0, life: 3 }); did = true; }
    if (['lavaCrack', 'sparks'].some((k) => interact.has(k))) { emit(ground, 30, { color: '#FF7A2A', size: 0.03, speed: 1.6, up: 1.5, gravity: -4, life: 1, additive: true }); pulse = 0.6; did = true; }
    if (['bubbles', 'silt', 'anemoneClose', 'bubbleCeiling', 'current'].some((k) => interact.has(k)) && underwater) { emit(ground, 26, { color: '#DFF6FF', size: 0.035, speed: 0.4, up: 1.6, gravity: 1.5, life: 2.5, additive: true, alpha: 0.6 }); did = true; }
    if (['iceCrack', 'groundCrack', 'ceilingCrack', 'calving', 'shatter'].some((k) => interact.has(k)) && hit.ground) { emit(hit.ground, 24, { color: '#DFF4FF', size: 0.03, speed: 1.2, up: 1, gravity: -3, life: 1, additive: true }); did = true; }
    if (interact.has('pushFloe') || interact.has('pushRock') || interact.has('pushIsle')) for (const a of anim.float) if (near(a, 3)) { const d = V.norm([a.base[0] - p[0], 0, a.base[2] - p[2]]); a.push = [d[0] * 0.8, d[2] * 0.8]; did = true; }
    if (did) scene.changed();
    return did;
  };
  const onPointer = (e, vp) => {
    if (e.type === 'pointerdown') { const h = raycast(e, vp); drags.set(e.pointerId, { last: h, t: performance.now() }); return react(h, 'tap'); }
    const d = drags.get(e.pointerId);
    if (e.type === 'pointerup' || e.type === 'pointercancel') { drags.delete(e.pointerId); return !!d; }
    if (e.type === 'pointermove' && d) { const h = raycast(e, vp); if (h.water && liquid) { liquid.poke(h.water[0], h.water[2], -0.01, 0.12); scene.changed(); } return !!h.water; }
    return false;
  };

  // ── camera for this mode ──
  const panOpts = { pan: true, panBounds: { cx: 0, cz: 0, radius: ter.void ? 22 : half - 2 }, targetY: ter.void ? null : (x, z) => Math.max(ter.h(x, z), levelFn ? levelFn(x, z) : -99) + (cave ? 0.6 : 0.2) };
  const camera = () => {
    if (mode === 'detail') { const v = w.views[w.view] || Object.values(w.views)[0]; return new LookCamera({ eye: v.eye, target: v.target, fov: 58, far: 900 }); }
    if (mode === 'block') return new E.OrbitCamera({ target: [block.cx, (block._bottom + w.focusY) / 2 + 0.2, block.cz], yaw: block.rot + 0.75, pitch: 0.55, distance: block.size * 2.6, fov: 30, minDistance: block.size, maxDistance: block.size * 6, far: 400, pan: true, panBounds: { cx: block.cx, cz: block.cz, radius: block.size * 0.6 } });
    const T = { ...w.toy };
    const far = { worldTree: [48, 9], floatingIslands: [36, 0], cloudSea: [34, 0], spaceStation: [36, 2], asteroidField: [40, 0], modernCity: [34, 0], cyberpunk: [34, 0], castle: [28, 0] }[r.key];
    if (far && !opt.toyCam) { T.distance = far[0]; }
    if (underwater) { const top = (ter.surface ?? 8) - 0.6, dist = Math.min(T.distance * 0.55, (top - w.focusY) / Math.sin(0.55)); return new E.OrbitCamera({ target: [w.focus[0], w.focusY + 0.4, w.focus[1]], yaw: T.yaw, pitch: 0.5, distance: Math.max(4, dist), fov: 34, minDistance: 3, maxDistance: 30, minPitch: 0.1, maxPitch: 1.2, far: 400, ...panOpts }); }
    return new E.OrbitCamera({ target: [w.focus[0], w.focusY + (cave ? 0.6 : 0.2) + (far ? far[1] : 0), w.focus[1]], yaw: T.yaw, pitch: T.pitch, distance: T.distance, fov: 26, minDistance: 5, maxDistance: 45, minPitch: 0.2, maxPitch: 1.35, far: 900, ...panOpts });
  };
  const toyCam = opt.toyCamera || {};
  const viewportOptions = mode === 'toy' ? {
    tiltShift: { focus: toyCam.focus ?? 0.52, width: toyCam.width ?? 0.13, angle: toyCam.angle ?? 0, strength: toyCam.blur ?? 4, soft: toyCam.soft ?? 0.28, upper: toyCam.upper ?? 1, lower: toyCam.lower ?? 0.85 },
    grade: { saturation: toyCam.saturation ?? 1.28, contrast: toyCam.contrast ?? 1.1, vignette: toyCam.vignette ?? 0.28, warmth: toyCam.warmth ?? 0.15 },
  } : mode === 'detail' ? { grade: { saturation: 1.05, contrast: 1.03, vignette: 0.18 } } : { grade: { saturation: 1.08, contrast: 1.04 } };

  const dispose = () => {
    for (const it of items) scene.remove(it);
    for (const L of lights) L.l.remove(); if (flash) flash.remove();
    scene.onOpaque = prevOpaque || null; scene.onTransparent = prevTrans || null; scene.update = prevUpdate || null;
    for (const d of disposers) d(); for (const b of folBufs) b.destroy(); folU.destroy(); surfU.destroy(); scene.onShadow = null; skyBuf.destroy(); ovBuf.destroy(); wBuf.destroy(); bBuf.destroy();
    scene.changed();
  };
  // warm-up so resting cards show settled water
  for (let i = 0; i < (low ? 4 : 30); i++) liquid?.update(i / 60, 1 / 60);
  return { scene, camera, viewportOptions, update, onPointer, dispose, world: w, emit, stats: { items: items.length, lights: lights.length, props: props.length } };
}

function mixHex(a, b, t) { const x = E.hexToSrgb(a), y = E.hexToSrgb(b); return '#' + x.map((v, i) => Math.round(clamp(v + (y[i] - v) * clamp(t, 0, 1), 0, 1) * 255).toString(16).padStart(2, '0')).join(''); }

// ───────────────────────────── 버려진 광산 props ─────────────────────────────
function mineProp(b, k) {
  const { xf, merge, col, cyl, plank, tubeOf, cone } = _geo;
  if (b === 'mineCart') return [{ mesh: merge([xf(plank(0.7, 0.45, 0.35, col('#5A4A3A')), [0, 0.3, 0]), ...[[-0.3, -0.2], [0.3, -0.2], [-0.3, 0.2], [0.3, 0.2]].map(([x, z]) => xf(cyl(0.09, 0.09, 0.04, 10, col('#2A2A2A')), [x, 0.09, z], [0, 0, Math.PI / 2]))]), mat: MAT.base }, { mesh: merge(Array.from({ length: 5 }, (_, i) => xf(plank(0.18, 0.08, 0.06, col('#F2C84A')), [(i % 3 - 1) * 0.15, 0.5 + Math.floor(i / 3) * 0.06, (i % 2) * 0.1 - 0.05]))), mat: { color: '#FFFFFF', metal: 1, roughness: 0.25 } }];
  if (b === 'rails') return [{ mesh: merge([xf(plank(0.04, 3, 0.04, col('#5A5450')), [-0.25, 0.04, 0], [0, 0, 0.1 * k]), xf(plank(0.04, 3, 0.04, col('#5A5450')), [0.25, 0.04, 0]), ...Array.from({ length: 8 }, (_, i) => xf(plank(0.7, 0.1, 0.03, col('#6A5040')), [0, 0.015, i * 0.38 - 1.3]))]), mat: MAT.base }];
  if (b === 'pickaxe') return [{ mesh: merge([xf(cyl(0.02, 0.02, 0.6, 5, col('#6A5040')), [0, 0.02, 0], [Math.PI / 2 - 0.2, 0, 0]), xf(tubeOf([[-0.18, 0.5, 0], [0, 0.56, 0], [0.18, 0.5, 0]], 0.025, col('#5A5A5E'), 5), [0, -0.45, 0.15], [Math.PI / 2 - 0.2, 0, 0])]), mat: MAT.base }];
  return [{ mesh: merge([xf(E.icosphere({ radius: 0.08, detail: 1, color: col('#E8E0D0') }), [0, 0.08, 0.3]), tubeOf([[0, 0.05, 0.2], [0, 0.05, -0.2]], 0.02, col('#E8E0D0'), 4), ...[-1, 1].map((s) => tubeOf([[0, 0.05, 0.1], [s * 0.15, 0.04, 0.05], [s * 0.2, 0.03, -0.1]], 0.012, col('#E8E0D0'), 4))]), mat: MAT.base }];
}

// ───────────────────────────── liquid ─────────────────────────────
function buildLiquid(engine, scene, w, pipes, { levelFn, block, mode, kind, hGrid, low }) {
  const d = engine.device, ter = w.terrain, P = w.palette, S = WORLD.size;
  const kindId = LIQUID_KIND[kind] ?? 0;
  const color = kind === 'lava' ? '#FF5A1A' : kind === 'brine' ? '#0E2A2A' : kind === 'toxic' ? '#5A8A1A' : kind === 'acid' ? '#9AD82A' : kind === 'mercury' ? '#B8BCC2' : kind === 'blood' ? '#5A0A0A' : kind === 'glow' ? '#0E3A5A' : P.water;
  // mesh: a grid over the near region (or the block footprint) + far ocean ring
  const meshes = [];
  const flatLevel = levelFn(0, 0) === levelFn(7, -5) && levelFn(0, 0) === levelFn(-9, 11);
  const N = low ? 64 : block ? 96 : 128;
  if (block) {
    const B = block, bh = B.size / 2, rr = B._rr, P0 = [], C0 = [], I0 = [], N0 = [];
    for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) { let lx = -bh + (i / N) * B.size, lz = -bh + (j / N) * B.size; [lx, lz] = rrProject(lx, lz, bh, rr); const [x, z] = B._toW(lx, lz); P0.push(x, levelFn(x, z), z); N0.push(0, 1, 0); C0.push(1, 0, 0); }
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const a = j * (N + 1) + i; I0.push(a, a + N + 2, a + 1, a, a + N + 1, a + N + 2); }
    // glass walls along the rim where water stands above the ground
    const ring = []; const N1 = N + 1;
    for (let i = 0; i < N; i++) ring.push(i); for (let j = 0; j < N; j++) ring.push(j * N1 + N); for (let i = N; i > 0; i--) ring.push(N * N1 + i); for (let j = N; j > 0; j--) ring.push(j * N1);
    const wb = P0.length / 3;
    ring.forEach((k) => { const x = P0[k * 3], y = P0[k * 3 + 1], z = P0[k * 3 + 2]; const g = Math.max(ter.h(x, z), B._bottom); const nx = x - B.cx, nz = z - B.cz, l = Math.hypot(nx, nz) || 1; P0.push(x, y, z, x, Math.min(g, y), z); N0.push(nx / l, 0, nz / l, nx / l, 0, nz / l); C0.push(0, 1, 0, 0, 1, 0); });
    for (let k = 0; k < ring.length; k++) { const a = wb + k * 2, b2 = wb + ((k + 1) % ring.length) * 2; I0.push(a, b2, a + 1, b2, b2 + 1, a + 1); }
    const m = { positions: new Float32Array(P0), normals: new Float32Array(N0), uvs: new Float32Array(P0.length / 3 * 2), colors: new Float32Array(C0), indices: new Uint32Array(I0) }; m.bounds = E.computeBounds(m.positions);
    meshes.push(m);
  } else {
    const g = E.heightfield({ width: S, depth: S, nx: N, nz: N, height: (x, z) => levelFn(x, z), color: [1, 0, 0] });
    meshes.push(g);
    if (flatLevel && !w.recipe.underwater) {   // far ocean: rings out to the horizon (no sim, swell only)
      const lv = levelFn(0, 0), R0 = S / 2, segs = 96, rings = [R0 * 1.0, 22, 30, 45, 70, 110, 170, 260];
      const P0 = [], N0 = [], C0 = [], I0 = [];
      for (let r = 0; r < rings.length; r++) for (let s = 0; s <= segs; s++) { const a = (s / segs) * Math.PI * 2, R = rings[r] * (r === 0 ? 1.42 : 1); const cx = Math.cos(a), sz = Math.sin(a); const k = r === 0 ? Math.min(1 / Math.abs(cx || 1e-6), 1 / Math.abs(sz || 1e-6)) * R0 : R; P0.push(cx * k, lv, sz * k); N0.push(0, 1, 0); C0.push(r < 3 ? 1 : 0, 0, 0); }
      for (let r = 0; r < rings.length - 1; r++) for (let s = 0; s < segs; s++) { const a = r * (segs + 1) + s, b = a + segs + 1; I0.push(a, b + 1, a + 1, a, b, b + 1); }
      const m = { positions: new Float32Array(P0), normals: new Float32Array(N0), uvs: new Float32Array(P0.length / 3 * 2), colors: new Float32Array(C0), indices: new Uint32Array(I0) }; m.bounds = E.computeBounds(m.positions);
      meshes.push(m);
    }
  }
  // sim around the focus (or block centre)
  const simC = block ? [block.cx, block.cz] : [w.focus[0], w.focus[1]];
  const simHalf = block ? block.size / 2 : 7, nx = low ? 48 : block ? 112 : 140, dx = (simHalf * 2) / nx;
  const bed = new Float32Array(nx * nx), wet = new Uint8Array(nx * nx);
  for (let j = 0; j < nx; j++) for (let i = 0; i < nx; i++) { const x = simC[0] - simHalf + (i + 0.5) * dx, z = simC[1] - simHalf + (j + 0.5) * dx; const b = levelFn(x, z) - ter.h(x, z); bed[j * nx + i] = Math.max(0, b) * 0.35; wet[j * nx + i] = b > 0.01 && !w.recipe.underwater ? 1 : 0; }
  const sim = new CoastSim({ nx, nz: nx, dx, dz: dx, bed, wet });
  const simTex = d.createTexture({ label: 'wg-sim', size: [nx, nx], format: 'rgba32float', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
  const tex = new Float32Array(nx * nx * 4);
  const upload = () => { for (let c = 0; c < nx * nx; c++) { tex[c * 4] = sim.h[c] * 2.2; tex[c * 4 + 1] = sim.foam[c]; } d.queue.writeTexture({ texture: simTex }, tex, { bytesPerRow: nx * 16, rowsPerImage: nx }, [nx, nx, 1]); };
  upload();
  const HN = low ? 129 : 257, hm = new Float32Array(HN * HN);
  for (let j = 0; j < HN; j++) for (let i = 0; i < HN; i++) hm[j * HN + i] = ter.void ? -50 : ter.h(-S / 2 + (i / (HN - 1)) * S, -S / 2 + (j / (HN - 1)) * S);
  const hmTex = d.createTexture({ label: 'wg-hm', size: [HN, HN], format: 'r32float', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
  d.queue.writeTexture({ texture: hmTex }, hm, { bytesPerRow: HN * 4, rowsPerImage: HN }, [HN, HN, 1]);
  const ubuf = d.createBuffer({ size: 160, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const deep = E.color(color), shal = E.color(mixHexL(color, '#FFFFFF', 0.25)), foam = E.color(kind === 'lava' ? '#FFB060' : '#F2F4F1');
  const wave = w.weatherPreset.wave ?? 0.4;
  const sw = [Math.cos(w.sunAz + 1.3), Math.sin(w.sunAz + 1.3)];
  const B = block || { cx: 0, cz: 0, size: 0, rot: 0, _bottom: -99, _rr: 0 };
  const glowShore = w.rare === 'glowShore' || w.recipe.key === 'glowOceanWorld' ? 1 : 0;
  d.queue.writeBuffer(ubuf, 0, new Float32Array([
    simC[0], simC[1], simHalf, dx, nx, nx, 1 / dx, 1 / dx,
    -S / 2, -S / 2, S, HN,
    deep[0], deep[1], deep[2], kind === 'water' ? 0.35 : kind === 'glow' ? 0.6 : 1.5,
    shal[0], shal[1], shal[2], 1.0,
    foam[0], foam[1], foam[2], kind === 'water' || kind === 'glow' ? 1.1 : 0,
    sw[0], sw[1], kind === 'lava' ? 0.01 : 0.012 + wave * 0.05, kind === 'lava' ? 0.1 : 0.9,
    kindId, kind === 'lava' ? 1 : kind === 'glow' ? 0.6 : kind === 'toxic' || kind === 'acid' ? 0.4 : 0, 1, block ? 1 : 0,
    B.cx, B.cz, B.size / 2, B._rr || 0, Math.cos(B.rot), Math.sin(B.rot), B._bottom ?? -99, glowShore,
  ]));
  const bg = d.createBindGroup({ layout: pipes.layouts.liquid, entries: [{ binding: 0, resource: simTex.createView() }, { binding: 1, resource: hmTex.createView() }, { binding: 2, resource: { buffer: ubuf } }] });
  const swell = (x, z, t) => { let h = 0; const ks = [1.6, 2.7], am = [1, 0.5]; for (let i = 0; i < 2; i++) h += am[i] * (0.012 + wave * 0.05) * Math.sin((x * sw[0] + z * sw[1]) * ks[i] - t * Math.sqrt(ks[i] * 9.8) * 0.9 + i * 1.7); return h; };
  let idle = 0;
  return {
    draw(ctx) { const p = ctx.pass; p.setPipeline(pipes.liquid); p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, bg); p.setBindGroup(2, ctx.bindGroups.trans); for (const m of meshes) { const g = engine.upload(m); p.setVertexBuffer(0, g.vb); p.setIndexBuffer(g.ib, 'uint32'); p.drawIndexed(g.count); } },
    update(t, dt) { sim.advance(dt); upload(); idle = sim.energy > 1e-8 ? 0 : idle + 1; },
    active: () => sim.energy > 1e-8,
    poke(x, z, amp, sigma) { sim.poke(x - simC[0], z - simC[1], amp, sigma, 0.6); },
    heightAt(x, z, t) { const c = sim.cellAt(x - simC[0], z - simC[1]); return (c >= 0 ? sim.h[c] * 2.2 : 0) + swell(x, z, t); },
    dispose() { simTex.destroy(); hmTex.destroy(); ubuf.destroy(); },
  };
}
function mixHexL(a, b, t) { const x = E.hexToSrgb(a), y = E.hexToSrgb(b); return '#' + x.map((v, i) => Math.round(clamp(v + (y[i] - v) * t, 0, 1) * 255).toString(16).padStart(2, '0')).join(''); }
