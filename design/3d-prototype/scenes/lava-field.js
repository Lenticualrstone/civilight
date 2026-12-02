// Civilight 3D prototype — diorama "용암지대" (lava field).
// The standard shallow block (2.3 × 2.3 rounded square, corner 0.24, base 0.012, no plinth, clean cut sides) of a fresh
// basaltic lava field at dusk:
//  · black pahoehoe: overlapping flat-topped sheet lobes with ropy folds (per-pixel ropes in the terrain shader), a glassy
//    skin that throws tiny glints back at the glow, glowing cooling cracks where the crust is still hot;
//  · jagged a'a: a rubbly clinker field on one side (hundreds of spiky flat-shaded clinkers on a rough bed);
//  · a lava lake in a spatter rampart at the back with a small fountain, its crust plates turning slowly;
//  · a leveed lava channel flowing from the lake toward the front: a crusted plug with plates drifting on it, incandescent
//    shear margins along the banks, then a lava tube (roofed) with a skylight pit where the river shows through, and a
//    pahoehoe breakout oozing from the crust at the front;
//  · steaming fumaroles crusted with sulphur, glassy obsidian shards;
//  · the cut sides show stacked flows (dense basalt with red clinker layers between).
// The lava is a custom emissive WGSL shader (Voronoi crust plates advected with the flow, bright orange-yellow cracks
// fading to dark red), drawn into the opaque pass with depth. Over it: a screen-space heat-shimmer pass, rising smoke,
// steam, embers and fountain spatter (custom particles). A dusky sky lit from below by the glow, four orange point lights.
//
//   import { createLavaField, LAVA_DIMS } from './scenes/lava-field.js';
//   const lava = createLavaField(engine, scene, {});
//   // pointer: lava.onPointer(pointerEvent, viewport) -> false (a tap splashes the lava or throws up a burst of embers;
//   //          the press is never consumed, so a drag still orbits)
//   lava.dispose();
//
// createLavaField wires scene.update (chained) unless opts.autoUpdate === false; then call lava.update(t, dt) yourself.
// Everything animates only while the viewport renders; make it live (engine.focus(vp)) for continuous motion.

import * as E from '../engine.js';
import { COAST_DIMS } from './coast.js';

const V = E.vec3;
const M4 = E.mat4;

// ───────────────────────────── layout (world units, y above the block bottom unless noted) ─────────────────────────────
export const LAVA_DIMS = {
  slab: COAST_DIMS.slab,   // 2.3 square, corner 0.24
  base: COAST_DIMS.base,   // world y of the block bottom
  ground: 0.36,            // mean crust level
  lake: 0.372,             // lava lake surface
  n: 320,                  // terrain grid cells per side
};
const LAKE = { x: -0.5, z: -0.5, r: 0.27 };
const FOUNT = { x: -0.53, z: -0.53 };
// channel centre line (x, z), from inside the lake out to the tube end
const PATH_CTRL = [[-0.36, -0.36], [-0.22, -0.24], [-0.04, -0.1], [0.1, 0.07], [0.19, 0.27], [0.36, 0.46], [0.6, 0.58], [0.8, 0.66], [0.93, 0.72]];
const ROOF_S = 0.66;              // the tube roof starts here (path fraction)
const SKY_S = 0.8;                // skylight pit position (path fraction)
const BREAKOUT = { x: -0.34, z: 0.56, a: 0.12, b: 0.07, rot: 0.5 };
const VENTS = [[0.56, -0.62, 1], [-0.78, 0.32, 0.8], [0.84, 0.02, 0.9]];
const lavaAt = (s) => LAVA_DIMS.lake - 0.004 - 0.05 * s;   // channel surface level along the path
const halfW = (s) => 0.072 - 0.016 * s;

export const LAVA_PALETTE = {
  fresh: '#131218', sheen: '#2A2833', old: '#2B201C', aa: '#1C1714', aaRust: '#4A2B1E', scorch: '#3A1912',
  sulphur: '#E2C030', sulphurDark: '#A8701C', salt: '#C9C5B6',
  cutBasalt: '#3A3736', cutClinker: '#5A3428', cutVesic: '#454040', floor: '#0D0A0A',
  lava: '#FF6A1A',
};

export const LAVA_ENV = {
  skyTop: '#1A1530', skyHorizon: '#5A3432', ground: '#120A08',
  sunDir: [-0.78, 0.3, 0.42], sunIntensity: 1.4, sunColor: '#E89A6E', ambient: 0.8, softbox: 0.12, fog: 0.03, fogColor: '#2A2024',
};

// ───────────────────────────── small helpers ─────────────────────────────
const cl = (x) => Math.max(0, Math.min(1, x));
const sm = (a, b, x) => { const t = cl((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;
const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const mul3 = (a, k) => [a[0] * k, a[1] * k, a[2] * k];

function rng(seed) {
  let a = (seed * 2654435761) >>> 0 || 1;
  const f = () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  f.r = (lo, hi) => lo + (hi - lo) * f();
  f.s = () => f() * 2 - 1;
  return f;
}
function rrProject(x, z, hw, hd, r) {
  const cx = hw - r, cz = hd - r;
  if (Math.abs(x) > cx && Math.abs(z) > cz) {
    const ox = Math.sign(x) * cx, oz = Math.sign(z) * cz, dx = x - ox, dz = z - oz, L = Math.hypot(dx, dz);
    if (L > r) return [ox + dx / L * r, oz + dz / L * r];
  }
  return [x, z];
}
function rrNormal(x, z, hw, hd, r) {
  const cx = hw - r, cz = hd - r;
  if (Math.abs(x) > cx - 1e-6 && Math.abs(z) > cz - 1e-6) return V.norm([x - Math.sign(x) * cx, 0, z - Math.sign(z) * cz]);
  const ex = hw - Math.abs(x), ez = hd - Math.abs(z);
  return ex < ez ? [Math.sign(x), 0, 0] : [0, 0, Math.sign(z)];
}
function rawMesh(P, N, U, C, I) {
  const m = { positions: new Float32Array(P), normals: new Float32Array(N), uvs: new Float32Array(U), colors: new Float32Array(C), indices: new Uint32Array(I) };
  m.bounds = E.computeBounds(m.positions);
  return m;
}
function orient(P, I, want) {
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    const g = V.cross([P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]]);
    if (V.dot(g, want(I[t], I[t + 1], I[t + 2])) < 0) { const tmp = I[t + 1]; I[t + 1] = I[t + 2]; I[t + 2] = tmp; }
  }
}
class Batch {
  constructor() { this.n = 0; this.cap = 0; this.I = []; this._grow(4096); }
  _grow(c) {
    const P = new Float32Array(c * 3), N = new Float32Array(c * 3), U = new Float32Array(c * 2), C = new Float32Array(c * 3);
    if (this.cap) { P.set(this.P); N.set(this.N); U.set(this.U); C.set(this.C); }
    this.P = P; this.N = N; this.U = U; this.C = C; this.cap = c;
  }
  ensure(k) { if (this.n + k > this.cap) { let c = this.cap; while (this.n + k > c) c *= 2; this._grow(c); } }
  add(mesh, M, paint) {
    const P = mesh.positions, N = mesh.normals, cnt = P.length / 3, b = this.n;
    this.ensure(cnt);
    const nm = M ? M4.transpose(M4.invert(M)) : null;
    for (let i = 0; i < cnt; i++) {
      let p = [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]], n = [N[i * 3], N[i * 3 + 1], N[i * 3 + 2]];
      if (M) {
        p = M4.transformPoint(M, p);
        n = V.norm([nm[0] * n[0] + nm[4] * n[1] + nm[8] * n[2], nm[1] * n[0] + nm[5] * n[1] + nm[9] * n[2], nm[2] * n[0] + nm[6] * n[1] + nm[10] * n[2]]);
      }
      const o = (b + i) * 3;
      this.P[o] = p[0]; this.P[o + 1] = p[1]; this.P[o + 2] = p[2];
      this.N[o] = n[0]; this.N[o + 1] = n[1]; this.N[o + 2] = n[2];
      const c = paint ? paint(p, n, i) : [1, 1, 1];
      this.C[o] = c[0]; this.C[o + 1] = c[1]; this.C[o + 2] = c[2];
    }
    for (let k = 0; k < mesh.indices.length; k++) this.I.push(mesh.indices[k] + b);
    this.n += cnt;
  }
  get empty() { return this.n === 0; }
  mesh() {
    const n = this.n;
    const m = { positions: this.P.slice(0, n * 3), normals: this.N.slice(0, n * 3), uvs: this.U.slice(0, n * 2), colors: this.C.slice(0, n * 3), indices: new Uint32Array(this.I) };
    m.bounds = n ? E.computeBounds(m.positions) : { min: [0, 0, 0], max: [0, 0, 0] };
    return m;
  }
}
const NZ = E.makeNoise(9191);

// ───────────────────────────── path ─────────────────────────────
function makePath() {
  const pts = E.catmullRom(PATH_CTRL.map(([x, z]) => [x, 0, z]), 360).map((p) => [p[0], p[2]]);
  const acc = [0];
  for (let i = 1; i < pts.length; i++) acc.push(acc[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const total = acc[acc.length - 1];
  // exact closest point (brute force over the segments)
  const SX = new Float64Array(pts.length), SZ = new Float64Array(pts.length);
  pts.forEach((p, i) => { SX[i] = p[0]; SZ[i] = p[1]; });
  const NSg = pts.length - 1;
  const exact = (x, z) => {
    let best = 1e18, bs = 0;
    for (let i = 0; i < NSg; i++) {
      const ax = SX[i], az = SZ[i], dx = SX[i + 1] - ax, dz = SZ[i + 1] - az, L2 = dx * dx + dz * dz || 1e-12;
      let t = ((x - ax) * dx + (z - az) * dz) / L2; t = t < 0 ? 0 : t > 1 ? 1 : t;
      const ex = x - ax - dx * t, ez = z - az - dz * t, d2 = ex * ex + ez * ez;
      if (d2 < best) { best = d2; bs = acc[i] + t * Math.sqrt(L2); }
    }
    return [Math.sqrt(best), bs / total];
  };
  // precomputed distance / path-fraction grid, bilinear lookups (exact near the centre line, where the banks are shaped)
  const GN = 200, G0 = -1.2, GS = 2.4 / GN;
  const gd = new Float32Array((GN + 1) * (GN + 1)), gs = new Float32Array((GN + 1) * (GN + 1));
  for (let j = 0; j <= GN; j++) for (let i = 0; i <= GN; i++) { const [d, u] = exact(G0 + i * GS, G0 + j * GS); gd[j * (GN + 1) + i] = d; gs[j * (GN + 1) + i] = u; }
  /** distance to the centre line and the path fraction 0..1 of the closest point */
  const dist = (x, z) => {
    const fx = cl((x - G0) / 2.4) * GN, fz = cl((z - G0) / 2.4) * GN;
    const i = Math.min(GN - 1, Math.floor(fx)), j = Math.min(GN - 1, Math.floor(fz)), u = fx - i, v = fz - j;
    const k = j * (GN + 1) + i, k2 = k + GN + 1;
    const d = (gd[k] * (1 - u) + gd[k + 1] * u) * (1 - v) + (gd[k2] * (1 - u) + gd[k2 + 1] * u) * v;
    if (d < 0.16 || x < G0 || z < G0 || x > G0 + 2.4 || z > G0 + 2.4) return exact(x, z);   // (outside the grid: only the extended world asks)
    const s0 = (gs[k] * (1 - u) + gs[k + 1] * u) * (1 - v) + (gs[k2] * (1 - u) + gs[k2 + 1] * u) * v;
    return [d, s0];
  };
  const at = (s) => {
    const target = s * total;
    let i = 0; while (i < acc.length - 2 && acc[i + 1] < target) i++;
    const t = cl((target - acc[i]) / Math.max(1e-9, acc[i + 1] - acc[i]));
    const p = [mix(pts[i][0], pts[i + 1][0], t), mix(pts[i][1], pts[i + 1][1], t)];
    const d = V.norm([pts[i + 1][0] - pts[i][0], 0, pts[i + 1][1] - pts[i][1]]);
    return { p, d: [d[0], d[2]], len: target };
  };
  return { pts, acc, total, dist, at };
}

// ───────────────────────────── terrain shape ─────────────────────────────
function makeShape(seed) {
  const n = E.makeNoise(seed), D = LAVA_DIMS, path = makePath();
  const R = rng(seed + 3);
  const o2 = { octaves: 2 }, o3 = { octaves: 3 }, o4 = { octaves: 4 };
  // pahoehoe sheet lobes: flat-topped, rounded margins, stacked (the later lobe drapes the earlier)
  const lobes = [];
  for (let k = 0; k < 150; k++) {
    const x = R.r(-1.15, 1.15), z = R.r(-1.15, 1.15);
    const a = R() * Math.PI, rx = R.r(0.07, 0.24), rz = rx * R.r(0.45, 0.85);
    lobes.push({ x, z, ca: Math.cos(a), sa: Math.sin(a), rx, rz, h: R.r(0.008, 0.022) });
  }
  // coarse bins: each lobe listed in every cell its bounding circle touches
  const LB = 12, lbins = Array.from({ length: LB * LB }, () => []);
  const lcell = (v) => Math.max(0, Math.min(LB - 1, Math.floor((v + 1.2) / 2.4 * LB)));
  for (const L of lobes) {
    const r = L.rx * 1.25;
    for (let j = lcell(L.z - r); j <= lcell(L.z + r); j++) for (let i = lcell(L.x - r); i <= lcell(L.x + r); i++) lbins[j * LB + i].push(L);
  }
  const aaZone = (x, z) => sm(0.15, 0.4, x - 0.35 * z) * sm(0.55, 0.25, z) * sm(-1.0, -0.8, z) * (1 - sm(0.85, 1.05, -z + x * 0.1));
  const vents = VENTS.map(([x, z, k]) => ({ x, z, k }));
  const ground = (x, z) => {
    let g = D.ground + 0.03 * (-(x + z) * 0.35) + 0.018 * n.fbm2(x * 1.4 + 3, z * 1.4, o3);
    // sheet lobes: soft max
    let top = 0;
    for (const L of lbins[lcell(z) * LB + lcell(x)]) {
      const dx = x - L.x, dz = z - L.z;
      if (dx * dx + dz * dz > 1.7 * L.rx * L.rx) continue;   // d ≥ 0.85·|Δ|/rx > 1.1: no contribution (pure speed-up)
      const u = (dx * L.ca + dz * L.sa) / L.rx, v = (-dx * L.sa + dz * L.ca) / L.rz;
      const d = Math.hypot(u, v) * (1 + 0.15 * n.simplex2(x * 9 + L.x * 5, z * 9));
      if (d < 1.1) top = Math.max(top, L.h * sm(1.0, 0.72, d) + 0.002 * (1 - d));
    }
    g += top;
    // tumuli: a couple of inflated domes with a cracked crest
    g += 0.035 * Math.exp(-(((x + 0.65) / 0.16) ** 2) - (((z - 0.0) / 0.12) ** 2)) + 0.03 * Math.exp(-(((x - 0.25) / 0.12) ** 2) - (((z + 0.78) / 0.1) ** 2));
    // a'a: a rough, rubbly sheet standing proud with a steep front
    const az = aaZone(x, z);
    g += az * (0.035 + 0.02 * (1 - Math.abs(n.simplex2(x * 14, z * 14))) + 0.012 * n.fbm2(x * 30, z * 30, o2));
    // fumarole cones with a small crater
    for (const vt of vents) {
      const d2 = (x - vt.x) ** 2 + (z - vt.z) ** 2;
      g += vt.k * (0.04 * Math.exp(-d2 / 0.006) - 0.03 * Math.exp(-d2 / 0.0009));
    }
    // fine relief
    g += 0.003 * n.fbm2(x * 25, z * 25, o2) * (1 - az);
    return g;
  };
  const lakeR = (x, z) => { const a = Math.atan2(z - LAKE.z, x - LAKE.x); return LAKE.r * (1 + 0.1 * n.simplex2(Math.cos(a) * 1.3 + 4, Math.sin(a) * 1.3)); };
  const skyC = path.at(SKY_S).p;
  const breakoutD = (x, z) => {
    const dx = x - BREAKOUT.x, dz = z - BREAKOUT.z, c = Math.cos(BREAKOUT.rot), s = Math.sin(BREAKOUT.rot);
    return Math.hypot((dx * c + dz * s) / BREAKOUT.a, (-dx * s + dz * c) / BREAKOUT.b);
  };
  const sample = (x, z) => {
    let h = ground(x, z);
    const [d, s] = path.dist(x, z);
    const L = lavaAt(s), w = halfW(s);
    const roof = sm(ROOF_S - 0.02, ROOF_S + 0.015, s);
    // levees: banks built up along the channel, falling away outside
    const lev = L + 0.04 * Math.exp(-(((d - w - 0.022) / 0.032) ** 2)) * (1 + 0.25 * n.simplex2(s * 30, 1.7)) - 0.5 * Math.max(0, d - w - 0.07);
    h = Math.max(h, lev);
    // tube roof: a low ridge over the roofed stretch
    if (roof > 0) h = Math.max(h, mix(h, L + 0.05 + 0.008 * n.fbm2(x * 20, z * 20, o2) - 0.6 * Math.max(0, d - w - 0.02) ** 1.4 * 4, roof));
    // lake rampart (spatter built up around the lake)
    const lr = lakeR(x, z), dl = Math.hypot(x - LAKE.x, z - LAKE.z) / lr;
    const ramp = D.lake + 0.055 * Math.exp(-(((dl - 1.1) / 0.17) ** 2)) * (1 + 0.35 * n.fbm2(x * 12, z * 12, o2)) - 0.4 * Math.max(0, dl - 1.35) * lr;
    h = Math.max(h, ramp);
    // carve: lake bowl, open channel, skylight pit, breakout hollow
    const lakeK = sm(1.0, 0.94, dl);
    h = mix(h, D.lake - 0.035, lakeK);
    const chanK = sm(w + 0.006, w - 0.006, d) * (1 - roof);
    h = mix(h, L - 0.03, chanK);
    const dsky = Math.hypot(x - skyC[0], z - skyC[1]);
    const skyR = 0.085 * (1 + 0.15 * n.simplex2(Math.atan2(z - skyC[1], x - skyC[0]) * 1.5, 3));
    const pitK = sm(skyR, skyR * 0.7, dsky);
    h = mix(h, L - 0.035, pitK);
    const bo = breakoutD(x, z);
    h = mix(h, h - 0.006, sm(1.4, 0.9, bo));
    // heat: how hot the crust still is (glowing cracks), 0..1
    let heat = 0;
    heat = Math.max(heat, 0.85 * Math.exp(-Math.max(0, d - w) / 0.025) * (1 - roof * 0.7));
    heat = Math.max(heat, Math.exp(-Math.max(0, dl - 1.0) * lr / 0.035));
    heat = Math.max(heat, Math.exp(-Math.max(0, dsky - skyR) / 0.03));
    heat = Math.max(heat, sm(2.2, 1.0, bo));
    // a recent overflow sheet beside the channel: still glowing through its cracks
    heat = Math.max(heat, 0.5 * sm(0.26, 0.08, Math.hypot((x - 0.42) / 1.3, z - 0.2)) * (1 - chanK));
    heat = Math.max(heat, 0.42 * sm(0.2, 0.06, Math.hypot(x + 0.15, (z - 0.25) / 1.4)));
    heat = Math.max(heat, 0.5 * Math.exp(-((x + 0.65) ** 2 + (z - 0.0) ** 2) / 0.006));   // tumulus crest crack
    const vent = vents.reduce((m, vt) => Math.max(m, vt.k * Math.exp(-((x - vt.x) ** 2 + (z - vt.z) ** 2) / 0.006)), 0);
    return { h, d, s, w, L, roof, chanK, lakeK, pitK, heat: cl(heat), aa: aaZone(x, z), vent, bo, dl };
  };
  return { sample, ground, path, lakeR, skyC, breakoutD, aaZone, noise: n, vents };
}

function buildGrid(N) {
  const { slab } = LAVA_DIMS;
  const hw = slab.width / 2, hd = slab.depth / 2, r = slab.radius;
  const dx = slab.width / N, dz = slab.depth / N;
  const gx = [], gz = [];
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
    const [x, z] = rrProject(-hw + i * dx, -hd + j * dz, hw, hd, r); gx.push(x); gz.push(z);
  }
  const ring = [];
  for (let i = 0; i <= N; i++) ring.push(i);
  for (let j = 1; j <= N; j++) ring.push(j * (N + 1) + N);
  for (let i = N - 1; i >= 0; i--) ring.push(N * (N + 1) + i);
  for (let j = N - 1; j >= 1; j--) ring.push(j * (N + 1));
  const I = [];
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const q = j * (N + 1) + i; I.push(q, q + 1, q + N + 2, q, q + N + 2, q + N + 1);
  }
  return { gx, gz, ring, I, hw, hd, r, dx, N };
}

// ───────────────────────────── terrain geometry ─────────────────────────────
function buildTerrain(shape, pal) {
  const D = LAVA_DIMS, G = buildGrid(D.n), nz = shape.noise;
  const c = (k) => E.color(pal[k]);
  const fresh = c('fresh'), sheen = c('sheen'), old = c('old'), aaC = c('aa'), aaR = c('aaRust'), scorch = c('scorch');
  const sul = c('sulphur'), sulD = c('sulphurDark'), salt = c('salt');
  const nv = G.gx.length;
  const H = new Float32Array(nv), S = new Array(nv);
  for (let k = 0; k < nv; k++) { const s = shape.sample(G.gx[k], G.gz[k]); H[k] = s.h; S[k] = s; }
  const P = [], N = [], U = [], C = [];
  const e = G.dx;
  const N1 = G.N + 1;
  for (let k = 0; k < nv; k++) {
    const x = G.gx[k], z = G.gz[k], s = S[k];
    const i = k % N1, j = Math.floor(k / N1);
    const hx0 = H[j * N1 + Math.max(0, i - 1)], hx1 = H[j * N1 + Math.min(G.N, i + 1)];
    const hz0 = H[Math.max(0, j - 1) * N1 + i], hz1 = H[Math.min(G.N, j + 1) * N1 + i];
    const sx = (Math.min(G.N, i + 1) - Math.max(0, i - 1)) * e, sz = (Math.min(G.N, j + 1) - Math.max(0, j - 1)) * e;
    const nrm = V.norm([-(hx1 - hx0) / sx, 1, -(hz1 - hz0) / sz]);
    P.push(x, s.h, z); N.push(...nrm);
    // albedo: fresh black glassy pahoehoe with a faint blue-violet sheen, older oxidised flows, a'a clinker,
    // scorched banks, sulphur and salt crusts around the vents
    const age = cl(nz.fbm2(x * 2.2 + 7, z * 2.2, { octaves: 3 }) * 1.6 + 0.1) * (1 - s.heat);
    let col = mix3(fresh, sheen, cl(0.4 + 0.6 * nz.fbm2(x * 9, z * 9, { octaves: 2 })) * 0.6);
    col = mix3(col, old, age * 0.75);
    col = mix3(col, mix3(aaC, aaR, cl(nz.fbm2(x * 16 + 2, z * 16, { octaves: 2 }) * 1.5 + 0.2)), s.aa);
    const bank = Math.exp(-Math.max(0, s.d - s.w) / 0.04) * (1 - s.roof) + Math.exp(-Math.max(0, s.dl - 1) * 6);
    col = mix3(col, scorch, cl(bank) * 0.5);
    if (s.vent > 0.02) {
      const v = s.vent, nn = nz.value2(x * 120, z * 120);
      let vc = mix3(sulD, sul, cl(v * 1.6 + nn * 0.3));
      vc = mix3(vc, salt, cl((nn - 0.3) * 2) * 0.5 * (1 - v));
      col = mix3(col, vc, sm(0.08, 0.5, v));
    }
    col = mul3(col, 0.85 + 0.3 * nz.value2(x * 70, z * 70));
    C.push(...col);
    U.push(s.aa, s.heat);
  }
  const I = G.I.slice();
  orient(P, I, () => [0, 1, 0]);
  const terrain = rawMesh(P, N, U, C, I);
  // shadow caster / fallback: the same surface sunk 3 mm and inset 3 mm (hidden under the terrain shader)
  const PP = P.slice(), sIn = 1 - 0.003 / G.hw;
  for (let k = 0; k < PP.length; k += 3) { PP[k] *= sIn; PP[k + 1] -= 0.003; PP[k + 2] *= sIn; }
  const proxy = rawMesh(PP, N, U, C, I);

  // sides: a clean cut through stacked flows — dense basalt beds with red clinker layers between, vesicles
  const basalt = c('cutBasalt'), clink = c('cutClinker'), vesic = c('cutVesic');
  const SP = [], SN = [], SU = [], SC = [], SI = [];
  const R = G.ring.length, ROWS = 34;
  const bed = (y, x, z) => {
    const w = 0.012 * nz.fbm2((x + z) * 3, 2.3, { octaves: 2 });
    const yy = y + w;
    const bands = [0.04, 0.1, 0.17, 0.235, 0.3];
    let k = 0;
    for (const b of bands) k = Math.max(k, Math.exp(-(((yy - b) / 0.011) ** 2)));
    return k;
  };
  for (let k = 0; k < R; k++) {
    const q = G.ring[k], x = G.gx[q], z = G.gz[q], nrm = rrNormal(x, z, G.hw, G.hd, G.r), top = H[q];
    const surf = [C[q * 3], C[q * 3 + 1], C[q * 3 + 2]];
    for (let j = 0; j <= ROWS; j++) {
      const y = top * (1 - j / ROWS);
      let col = mix3(basalt, clink, bed(y, x, z));
      col = mix3(col, vesic, 0.4 * cl((nz.value2((x + z) * 220, y * 220) - 0.4) * 2));
      col = mul3(col, (0.8 + 0.2 * y / top) * (1 + 0.06 * nz.fbm2((x + z) * 12, y * 18, { octaves: 2 })));
      col = mix3(col, surf, sm(0.012, 0.0, top - y));
      SP.push(x, y, z); SN.push(...nrm); SU.push(0, 0); SC.push(...col);
    }
  }
  const RS = ROWS + 1;
  for (let k = 0; k < R; k++) { const a = k * RS, b = ((k + 1) % R) * RS; for (let j = 0; j < ROWS; j++) SI.push(a + j, a + j + 1, b + j + 1, a + j, b + j + 1, b + j); }
  orient(SP, SI, (a, b, cc) => [SN[a * 3] + SN[b * 3] + SN[cc * 3], 0, SN[a * 3 + 2] + SN[b * 3 + 2] + SN[cc * 3 + 2]]);
  const capStart = SP.length / 3, capI = [], capC = mul3(basalt, 0.5);
  SP.push(0, 0, 0); SN.push(0, -1, 0); SU.push(0, 0); SC.push(...capC);
  for (let k = 0; k < R; k++) { const q = G.ring[k]; SP.push(G.gx[q], 0, G.gz[q]); SN.push(0, -1, 0); SU.push(0, 0); SC.push(...capC); }
  for (let k = 0; k < R; k++) capI.push(capStart, capStart + 1 + k, capStart + 1 + ((k + 1) % R));
  orient(SP, capI, () => [0, -1, 0]);
  SI.push(...capI);
  const skirt = rawMesh(SP, SN, SU, SC, SI);
  return { terrain, proxy, skirt, H, S, G };
}

// ───────────────────────────── lava surfaces ─────────────────────────────
// vertex layout for the lava shader: uv = flow coordinates (along, across) in world units; colour = (speed, half width, kind)
// kind 0 channel, 1 lake (uv = radius, angle), 2 breakout (uv = local coords)
function buildLava(shape) {
  const path = shape.path;
  const P = [], N = [], U = [], C = [], I = [];
  // channel ribbon
  const NS = 520, NW = 26;
  for (let i = 0; i <= NS; i++) {
    const s = i / NS, a = path.at(s), w = halfW(s) + 0.014;
    const side = [-a.d[1], a.d[0]];
    for (let j = 0; j <= NW; j++) {
      const u = (j / NW) * 2 - 1, x = a.p[0] + side[0] * u * w, z = a.p[1] + side[1] * u * w;
      P.push(x, lavaAt(s), z); N.push(0, 1, 0); U.push(a.len, u * w); C.push(1, halfW(s), 0);
    }
  }
  for (let i = 0; i < NS; i++) for (let j = 0; j < NW; j++) { const q = i * (NW + 1) + j; I.push(q, q + 1, q + NW + 2, q, q + NW + 2, q + NW + 1); }
  // lake disc
  const lk0 = P.length / 3, NA = 140, NRr = 46;
  P.push(LAKE.x, LAVA_DIMS.lake, LAKE.z); N.push(0, 1, 0); U.push(LAKE.x - FOUNT.x, LAKE.z - FOUNT.z); C.push(1, LAKE.r, 1);
  for (let r = 1; r <= NRr; r++) for (let k = 0; k < NA; k++) {
    const a = (k / NA) * Math.PI * 2, x0 = LAKE.x + Math.cos(a), z0 = LAKE.z + Math.sin(a);
    const R = (shape.lakeR(x0, z0) + 0.03) * (r / NRr);
    const x = LAKE.x + Math.cos(a) * R, z = LAKE.z + Math.sin(a) * R;
    // flow coordinates: offset from the fountain (the shader turns them rigidly)
    P.push(x, LAVA_DIMS.lake, z); N.push(0, 1, 0); U.push(x - FOUNT.x, z - FOUNT.z); C.push(1, LAKE.r, 1);
  }
  for (let k = 0; k < NA; k++) I.push(lk0, lk0 + 1 + k, lk0 + 1 + ((k + 1) % NA));
  for (let r = 1; r < NRr; r++) for (let k = 0; k < NA; k++) {
    const a = lk0 + 1 + (r - 1) * NA + k, b = lk0 + 1 + (r - 1) * NA + (k + 1) % NA, c2 = a + NA, d = b + NA;
    I.push(a, b, d, a, d, c2);
  }
  // breakout toe: a small glowing lobe of fresh pahoehoe just above the crust
  const bo0 = P.length / 3, BA = 64, BR = 14;
  const bc = Math.cos(BREAKOUT.rot), bs = Math.sin(BREAKOUT.rot);
  const gy = (x, z) => shape.ground(x, z);
  const baseY = gy(BREAKOUT.x, BREAKOUT.z) + 0.004;
  P.push(BREAKOUT.x, baseY + 0.008, BREAKOUT.z); N.push(0, 1, 0); U.push(0, 0); C.push(0.15, BREAKOUT.a, 2);
  for (let r = 1; r <= BR; r++) for (let k = 0; k < BA; k++) {
    const a = (k / BA) * Math.PI * 2, rr = r / BR;
    const wob = 1 + 0.18 * NZ.simplex2(Math.cos(a) * 1.5 + 3, Math.sin(a) * 1.5);
    const lx = Math.cos(a) * BREAKOUT.a * rr * wob, lz = Math.sin(a) * BREAKOUT.b * rr * wob;
    const x = BREAKOUT.x + lx * bc - lz * bs, z = BREAKOUT.z + lx * bs + lz * bc;
    const y = Math.max(baseY, gy(x, z) + 0.003) + 0.009 * Math.sqrt(Math.max(0, 1 - rr * rr));
    P.push(x, y, z); N.push(0, 1, 0); U.push(lx, lz); C.push(0.15, BREAKOUT.a, 2);
  }
  for (let k = 0; k < BA; k++) I.push(bo0, bo0 + 1 + k, bo0 + 1 + ((k + 1) % BA));
  for (let r = 1; r < BR; r++) for (let k = 0; k < BA; k++) {
    const a = bo0 + 1 + (r - 1) * BA + k, b = bo0 + 1 + (r - 1) * BA + (k + 1) % BA, c2 = a + BA, d = b + BA;
    I.push(a, b, d, a, d, c2);
  }
  orient(P, I, () => [0, 1, 0]);
  const m = rawMesh(P, N, U, C, I);
  E.computeNormals(m);
  return m;
}

// ───────────────────────────── rocks: clinker, spatter, shards, sulphur ─────────────────────────────
function clinkerMesh(r, R, spike = 0.45) {
  const sd = R() * 100;
  const s = [R.r(0.8, 1.3), R.r(0.5, 0.9), R.r(0.8, 1.25)];
  const m = E.icosphere({ radius: 1, detail: 1, flat: true, displace: (v) => spike * (Math.abs(NZ.simplex3(v[0] * 2.3 + sd, v[1] * 2.3, v[2] * 2.3)) - 0.25) + 0.15 * NZ.simplex3(v[0] * 5 - sd, v[1] * 5, v[2] * 5) });
  const Q = m.positions;
  for (let i = 0; i < Q.length; i += 3) { Q[i] *= r * s[0]; Q[i + 1] *= r * s[1]; Q[i + 2] *= r * s[2]; }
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

function buildRocks(shape, pal, seed) {
  const R = rng(seed + 21);
  const clink = new Batch(), glass = new Batch(), sulB = new Batch();
  const aaC = E.color(pal.aa), aaR = E.color(pal.aaRust), scorch = E.color(pal.scorch);
  const clPaint = (p, n) => {
    let col = mix3(aaC, aaR, cl(0.4 + 0.9 * NZ.simplex3(p[0] * 60, p[1] * 60, p[2] * 60)));
    return mul3(col, 0.75 + 0.5 * NZ.value3(p[0] * 300, p[1] * 300, p[2] * 300));
  };
  const place = (B, m, x, z, paint, sink = 0.35, tilt = 0.7) => {
    const y = shape.sample(x, z).h + m.half * (1 - 2 * sink);
    B.add(m, M4.multiply(M4.translation([x, y, z]), M4.multiply(M4.rotY(R() * 6.28), M4.multiply(M4.rotX(R.s() * tilt), M4.rotZ(R.s() * tilt)))), paint);
  };
  // a'a clinker field: dense, jagged, piled at the flow front
  let n = 0;
  for (let k = 0; k < 9000 && n < 1150; k++) {
    const x = R.r(-1.08, 1.08), z = R.r(-1.08, 1.08);
    if (Math.abs(x) > 0.86 && Math.abs(z) > 0.86 && Math.hypot(Math.abs(x) - 0.86, Math.abs(z) - 0.86) > 0.2) continue;
    const s = shape.sample(x, z);
    if (s.chanK > 0.05 || s.lakeK > 0.05 || s.pitK > 0.05 || s.vent > 0.3) continue;
    const want = s.aa * 0.95 + 0.06 * Math.exp(-Math.max(0, s.d - s.w - 0.03) / 0.05) * (1 - s.roof) + 0.015;
    if (R() > want) continue;
    const big = s.aa > 0.5 ? R() * R() : R() * R() * R();
    place(clink, clinkerMesh(0.008 + 0.03 * big, R), x, z, clPaint, 0.3);
    n++;
  }
  // spatter clots on the lake rampart: glossy, ropy-smooth, still dark red underneath
  const spPaint = (p) => mul3(mix3(E.color(pal.fresh), scorch, cl(0.5 + NZ.simplex3(p[0] * 40, p[1] * 40, p[2] * 40))), 1);
  for (let k = 0; k < 180; k++) {
    const a = R() * Math.PI * 2, x0 = LAKE.x + Math.cos(a), z0 = LAKE.z + Math.sin(a);
    const lr = shape.lakeR(x0, z0), rr = lr * R.r(1.02, 1.3);
    const x = LAKE.x + Math.cos(a) * rr, z = LAKE.z + Math.sin(a) * rr;
    const s = shape.sample(x, z);
    if (s.chanK > 0.02) continue;
    const m = clinkerMesh(0.01 + 0.018 * R(), R, 0.15);
    place(clink, m, x, z, spPaint, 0.4, 0.4);
  }
  // obsidian shards: glassy black, sharp, scattered near the vents and the tumuli
  for (let k = 0; k < 70; k++) {
    const vt = VENTS[k % VENTS.length];
    const a = R() * 6.28, d = R.r(0.08, 0.3);
    const x = (k % 3 === 0 ? -0.6 : vt[0]) + Math.cos(a) * d, z = (k % 3 === 0 ? 0.05 : vt[1]) + Math.sin(a) * d;
    if (Math.abs(x) > 1.05 || Math.abs(z) > 1.05) continue;
    const s = shape.sample(x, z);
    if (s.chanK > 0.05 || s.lakeK > 0.05) continue;
    const m = clinkerMesh(0.008 + 0.012 * R(), R, 0.7);
    place(glass, m, x, z, () => [1, 1, 1], 0.3, 1.2);
  }
  // sulphur crystal crusts around the vents
  const sul = E.color(pal.sulphur), sulD = E.color(pal.sulphurDark);
  for (const [vx, vz, vk] of VENTS) for (let k = 0; k < 70; k++) {
    const a = R() * 6.28, d = 0.015 + 0.08 * Math.sqrt(R()) * vk;
    const x = vx + Math.cos(a) * d, z = vz + Math.sin(a) * d;
    const m = clinkerMesh(0.003 + 0.006 * R(), R, 0.6);
    place(sulB, m, x, z, (p) => mix3(sulD, sul, cl(0.5 + NZ.simplex3(p[0] * 200, p[1] * 200, p[2] * 200))), 0.4, 1);
  }
  return { clinker: clink.mesh(), glass: glass.mesh(), sulphur: sulB.mesh() };
}

// ───────────────────────────── WGSL ─────────────────────────────
const LAVA_COMMON_WGSL = /* wgsl */`
fn lvHash(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453); }
fn lvHash2(p: vec2f) -> vec2f {
  let q = vec2f(dot(p, vec2f(127.1, 311.7)), dot(p, vec2f(269.5, 183.3)));
  return fract(sin(q) * 43758.5453);
}
fn lvNoise(p: vec2f) -> f32 {
  let i = floor(p); let f = fract(p);
  let u = f * f * (vec2f(3.0) - 2.0 * f);
  return mix(mix(lvHash(i), lvHash(i + vec2f(1.0, 0.0)), u.x), mix(lvHash(i + vec2f(0.0, 1.0)), lvHash(i + vec2f(1.0, 1.0)), u.x), u.y);
}
fn lvFbm(p: vec2f) -> f32 { return lvNoise(p) * 0.5 + lvNoise(p * 2.03 + vec2f(3.1, 1.7)) * 0.3 + lvNoise(p * 4.1 + vec2f(7.3, 2.9)) * 0.2; }
// Voronoi with true border distance: (F1, distance to the nearest cell border, cell id hash, 0)
fn lvVor(p: vec2f) -> vec4f {
  let ip = floor(p); let fp = fract(p);
  var md = 8.0; var mr = vec2f(0.0); var mg = vec2f(0.0);
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) {
      let g = vec2f(f32(i), f32(j));
      let o = lvHash2(ip + g);
      let r = g + o - fp;
      let d = dot(r, r);
      if (d < md) { md = d; mr = r; mg = g; }
    }
  }
  var bd = 8.0;
  for (var j = -2; j <= 2; j++) {
    for (var i = -2; i <= 2; i++) {
      let g = mg + vec2f(f32(i), f32(j));
      let o = lvHash2(ip + g);
      let r = g + o - fp;
      if (dot(mr - r, mr - r) > 1e-5) { bd = min(bd, dot(0.5 * (mr + r), normalize(r - mr))); }
    }
  }
  return vec4f(sqrt(md), bd, lvHash(ip + mg), 0.0);
}
// blackbody-ish ramp, linear HDR: 0 dark red .. 1 white-yellow
fn lvRamp(T: f32) -> vec3f {
  let a = vec3f(0.16, 0.01, 0.003);
  let b = vec3f(0.85, 0.08, 0.01);
  let c = vec3f(2.1, 0.5, 0.05);
  let d = vec3f(3.3, 1.75, 0.5);
  let e = vec3f(4.0, 3.2, 1.8);
  let t = clamp(T, 0.0, 1.0);
  if (t < 0.25) { return mix(a, b, t / 0.25); }
  if (t < 0.5) { return mix(b, c, (t - 0.25) / 0.25); }
  if (t < 0.75) { return mix(c, d, (t - 0.5) / 0.25); }
  return mix(d, e, (t - 0.75) / 0.25);
}
// bump-mapped normal from a scalar height field via screen derivatives (call in uniform control flow)
fn lvBump(N: vec3f, dpx: vec3f, dpy: vec3f, dhx: f32, dhy: f32) -> vec3f {
  let r1 = cross(dpy, N);
  let r2 = cross(N, dpx);
  let det = dot(dpx, r1);
  let g = sign(det) * (dhx * r1 + dhy * r2);
  return normalize(abs(det) * N - g);
}
// in-scattered light of the local lights toward the eye (Henyey-Greenstein)
fn lvScatter(P: vec3f, Vd: vec3f, g: f32) -> vec3f {
  let n = i32(F.lightInfo.x);
  var acc = vec3f(0.0);
  for (var i = 0; i < 8; i++) {
    if (i >= n) { break; }
    let Lt = F.lights[i];
    let L = Lt.pr.xyz - P;
    let d = max(length(L), 1e-3);
    let w = llWindow(d, Lt.pr.w);
    let cth = dot(-L / d, Vd);
    let hg = (1.0 - g * g) / pow(max(1.0 + g * g - 2.0 * g * cth, 1e-3), 1.5);
    acc += Lt.col.rgb * w * hg / max(d * d, 0.01) * 0.08;
  }
  return acc;
}
`;

const LAVA_WGSL = /* wgsl */`
struct LavaU {
  misc: vec4f,   // flow speed scale, plate size (world), glow strength, time offset
  hot: vec4f,    // tap flash: xyz (world), strength
};
@group(1) @binding(0) var<uniform> LU: LavaU;
struct LO {
  @builtin(position) pos: vec4f,
  @location(0) wp: vec3f, @location(1) uv: vec2f, @location(2) c: vec3f,
};
@vertex fn vs_lava(@location(0) p: vec3f, @location(1) n: vec3f, @location(2) uv: vec2f, @location(3) c: vec3f) -> LO {
  var q = p;
  let t = F.camPos.w;
  if (c.z < 0.5) {
    // slow swell travelling down the channel
    q.y += 0.0012 * sin(uv.x * 55.0 - t * 1.6) * (1.0 - (uv.y / c.y) * (uv.y / c.y));
  } else if (c.z < 1.5) {
    // fountain dome bulging over the vent
    let r = length(uv);
    q.y += 0.014 * exp(-r * r / 0.0012) * (0.75 + 0.25 * sin(t * 3.3) * sin(t * 1.7 + 1.0)) + 0.001 * sin(r * 60.0 - t * 2.0);
  }
  var o: LO;
  o.wp = q; o.uv = uv; o.c = c;
  o.pos = F.viewProj * vec4f(q, 1.0);
  return o;
}
@fragment fn fs_lava(v: LO) -> @location(0) vec4f {
  let t = F.camPos.w + LU.misc.w;
  let kind = v.c.z;
  let plate = LU.misc.y;
  // flow coordinates (world units) and a temperature bias per kind
  var q = vec2f(0.0);
  var hot = 0.0;
  var margin = 0.0;
  if (kind < 0.5) {
    // channel: a crusted plug sliding down the channel, sheared at the banks
    let xn = v.uv.y / max(v.c.y, 1e-3);
    let vel = 0.03 * LU.misc.x * (1.0 - pow(min(abs(xn), 1.0), 5.0));
    q = vec2f(v.uv.x - vel * t, v.uv.y);
    margin = smoothstep(0.7, 1.0, abs(xn));
    hot = 0.3 + 0.55 * exp(-v.uv.x / 0.25) + 0.25 * margin;
  } else if (kind < 1.5) {
    // lake: slow rigid turning of the crust around the fountain (no shear), molten at the fountain
    let r = length(v.uv);
    let a = -0.012 * LU.misc.x * t;
    let ca = cos(a); let sa = sin(a);
    q = vec2f(ca * v.uv.x - sa * v.uv.y, sa * v.uv.x + ca * v.uv.y) + vec2f(5.0, 3.0);
    hot = 0.25 + 0.8 * exp(-r * r / 0.006) + 0.15 * smoothstep(0.7, 1.0, r / max(v.c.y, 1e-3));
  } else {
    q = v.uv * 1.4 + vec2f(11.0, 4.0);
    hot = 0.35 + 0.4 * smoothstep(1.0, 0.0, length(v.uv / vec2f(0.12, 0.07)));
  }
  // crust plates
  let vo = lvVor(q / plate);
  let e = vo.y * plate;                      // distance to the nearest plate border (world)
  let cid = vo.z;
  let vo2 = lvVor(q / (plate * 0.36) + vec2f(17.0, 3.0));
  let e2 = vo2.y * plate * 0.36;
  let n1 = lvFbm(q * 22.0 + vec2f(cid * 9.0, t * 0.05));
  // crust height: plates slightly domed, cracks sunken; sub-cracks shallower
  let hgt = smoothstep(0.0, 0.006, e) * 0.0018 + smoothstep(0.0, 0.003, e2) * 0.0006 + n1 * 0.0006;
  let dpx = dpdx(v.wp); let dpy = dpdy(v.wp);
  let Nn = lvBump(vec3f(0.0, 1.0, 0.0), dpx, dpy, dpdx(hgt), dpdy(hgt));
  // the crust breaks up where it is hot: cracks widen, some plates founder (fully molten)
  let pulse = 0.5 + 0.5 * sin(t * 0.35 + cid * 40.0);
  let cw = mix(0.0008, 0.0055, hot) * (0.6 + 0.8 * cid) * (0.75 + 0.5 * pulse);
  var crack = 1.0 - smoothstep(cw * 0.35, cw, e);
  let sub = (1.0 - smoothstep(cw * 0.12, cw * 0.4, e2)) * smoothstep(0.45, 0.9, lvHash(vec2f(cid * 13.0, floor(t * 0.08 + cid * 5.0)))) * hot;
  crack = max(crack, sub * 0.8);
  let founder = smoothstep(0.72, 0.95, cid + hot * 0.35 - 0.15) * hot;
  crack = max(crack, founder);
  // incandescent shear streaks along the banks
  let streak = lvNoise(vec2f(q.x * 6.0, v.uv.y * 260.0));
  crack = max(crack, margin * smoothstep(0.35, 0.8, streak) * 0.9);
  crack = clamp(crack, 0.0, 1.0);
  // temperature: crack cores hottest, fading to dark red at the crack lips
  let lip = smoothstep(0.0, cw * 1.2, e);
  let Tc = clamp(0.38 + 0.5 * hot - 0.25 * lip + 0.12 * n1 + 0.15 * founder, 0.0, 1.0);
  var glow = lvRamp(Tc) * crack;
  // dull red glow through thin, young plates
  let thin = (1.0 - smoothstep(0.1, 0.5, cid)) * hot;
  glow += lvRamp(0.08) * thin * (1.0 - crack) * 0.35;
  // tap flash: a fresh splash leaves the surface torn open for a moment
  let fl = LU.hot.w * exp(-dot(v.wp.xz - LU.hot.xz, v.wp.xz - LU.hot.xz) / 0.004);
  glow += lvRamp(0.85) * fl;
  // crust: black glassy-silvery rock lit by the sky and the glow
  var s: Surf;
  let tone = 0.007 + 0.01 * cid + 0.008 * n1;
  s.base = vec3f(tone, tone * 0.92, tone * 0.95);
  s.rough = 0.72; s.metal = 0.0; s.cc = 0.0; s.ccr = 0.3; s.spec = 0.45;
  let Vd = normalize(F.camPos.xyz - v.wp);
  let sh = shadowAt(v.wp, vec3f(0.0, 1.0, 0.0), v.pos.xy);
  var c = shadeLit(v.wp, Nn, Vd, s, sh) * (1.0 - crack) + glow * LU.misc.z;
  return vec4f(fogMix(c, v.wp), 1.0);
}
`;

const TERRAIN_WGSL = /* wgsl */`
struct TO {
  @builtin(position) pos: vec4f,
  @location(0) wp: vec3f, @location(1) nrm: vec3f, @location(2) uv: vec2f, @location(3) alb: vec3f,
};
@vertex fn vs_terr(@location(0) p: vec3f, @location(1) n: vec3f, @location(2) uv: vec2f, @location(3) c: vec3f) -> TO {
  var o: TO;
  o.wp = p; o.nrm = n; o.uv = uv; o.alb = c;
  o.pos = F.viewProj * vec4f(p, 1.0);
  return o;
}
@fragment fn fs_terr(v: TO) -> @location(0) vec4f {
  let t = F.camPos.w;
  let aa = clamp(v.uv.x, 0.0, 1.0);
  let heat = clamp(v.uv.y, 0.0, 1.0);
  let q = v.wp.xz;
  let ng = normalize(v.nrm);
  // pahoehoe ropes: each lobe cell carries arcs bowed downstream of its source point
  let lc = lvVor(q * 7.0);
  let cid = lc.z;
  let ang = cid * 6.2831;
  let dir = vec2f(cos(ang), sin(ang));
  let cellC = (floor(q * 7.0) + vec2f(0.5)) / 7.0;
  let src = q - dir * 0.09 + vec2f(lvNoise(q * 9.0) - 0.5, lvNoise(q * 9.0 + vec2f(4.0, 1.0)) - 0.5) * 0.03;
  let ph = length(src - floor(q * 7.0) / 7.0 - vec2f(0.07)) * 210.0 + lvNoise(q * 26.0) * 3.0;
  let fwp = fwidth(ph);
  let rope = 1.0 - abs(fract(ph) - 0.5) * 2.0;
  let dpx = dpdx(v.wp); let dpy = dpdy(v.wp);
  let fw0 = max(sqrt(length(dpx) * length(dpy)), 1e-6);
  let ropeK = (1.0 - aa) * smoothstep(0.02, 0.12, lc.y) * sat(1.0 - fwp * 2.5) * smoothstep(0.3, 0.8, lvNoise(q * 4.0 + vec2f(cid * 7.0, 2.0)));
  // a'a: torn spiny surface; pahoehoe: fine vesicular skin (each octave fades out before it drops below a pixel)
  let rough = lvFbm(q * 140.0) * 0.0016 * sat(1.6 - fw0 * 260.0) + lvNoise(q * 420.0) * 0.0006 * sat(1.6 - fw0 * 800.0) + lvFbm(q * 45.0) * 0.0009;
  let hgt = rope * rope * 0.0008 * ropeK + rough * (0.35 + aa * 1.6);
  let N = lvBump(ng, dpx, dpy, dpdx(hgt), dpdy(hgt));
  let fw = max(sqrt(length(dpx) * length(dpy)), 1e-6);
  // cooling cracks (polygonal) glowing where the crust is still hot
  let wq = q + vec2f(lvNoise(q * 9.0) - 0.5, lvNoise(q * 9.0 + vec2f(3.3, 7.1)) - 0.5) * 0.05;
  let ck = lvVor(wq * 21.0 + vec2f(3.0, 9.0));
  let e = ck.y / 21.0;
  let open = smoothstep(0.35, 0.65, lvNoise(wq * 34.0 + vec2f(ck.z * 5.0, 1.0)));
  let cwid = mix(0.0004, 0.0024, heat * heat) * (0.5 + 0.9 * ck.z) * open;
  let flat = smoothstep(0.72, 0.9, ng.y);
  let crack = (1.0 - smoothstep(cwid * 0.3, cwid + fw * 0.7, e)) * smoothstep(0.08, 0.35, heat) * flat;
  let flick = 0.8 + 0.2 * sin(t * 0.6 + ck.z * 30.0);
  let Tc = 0.2 + 0.45 * heat * (0.7 + 0.3 * ck.z);
  var glow = lvRamp(Tc) * crack * flick * 1.4;
  // incandescent underside showing through the hottest crust, dull and deep red
  glow += lvRamp(0.05) * pow(heat, 4.0) * 0.35 * (1.0 - crack);
  // steep hot walls (lake rampart, skylight, banks): a dull incandescent sheen instead of stretched cracks
  glow += lvRamp(0.1) * heat * heat * (1.0 - flat) * 0.6 * smoothstep(0.3, 0.8, lvNoise(vec2f((q.x + q.y) * 70.0, v.wp.y * 160.0)));

  // albedo: rope crests catch a little dust, troughs darker
  var alb = v.alb * (0.85 + 0.3 * rope * ropeK);
  let glassy = (1.0 - aa) * (1.0 - smoothstep(0.03, 0.09, dot(v.alb, vec3f(0.33))));
  var s: Surf;
  s.base = alb; s.rough = mix(mix(0.78, 0.5, glassy), 0.93, aa); s.metal = 0.0; s.cc = 0.0; s.ccr = 0.25; s.spec = 0.28;
  let Vd = normalize(F.camPos.xyz - v.wp);
  let sh = shadowAt(v.wp, ng, v.pos.xy);
  var c = shadeLit(v.wp, N, Vd, s, sh);

  // glints: glassy skin facets flashing back the sun and the lava lights
  var gl = vec3f(0.0);
  for (var k = 0; k < 2; k++) {
    let px = select(2.4, 4.0, k == 1);
    let cs = exp2(ceil(log2(max(fw * px, 1e-7))));
    let gq = q / cs + vec2f(f32(k) * 0.37, f32(k) * 0.71);
    let cell = floor(gq);
    let on = step(lvHash(cell + vec2f(3.0, 7.0 + f32(k))), 0.05 * (0.15 + glassy));
    let jit = vec3f(lvHash(cell + vec2f(17.0, 59.0)), lvHash(cell + vec2f(91.0, 23.0)), lvHash(cell + vec2f(41.0, 5.0))) - vec3f(0.5);
    let m = normalize(ng + jit * vec3f(1.4, 0.7, 1.4));
    let o = vec2f(0.25) + 0.5 * lvHash2(cell + vec2f(7.0, 3.0));
    let dd = fract(gq) - o;
    let spot = exp(-dot(dd, dd) / 0.04);
    let Ls = normalize(F.sunDir.xyz);
    gl += F.sunColor.rgb * smoothstep(0.985, 0.999, sat(dot(m, normalize(Ls + Vd)))) * sh * spot * on;
    let nL = i32(F.lightInfo.x);
    for (var i = 0; i < 8; i++) {
      if (i >= nL) { break; }
      let Lt = F.lights[i];
      let Lv = Lt.pr.xyz - v.wp;
      let d = length(Lv);
      let w = llWindow(d, Lt.pr.w);
      gl += Lt.col.rgb * w / max(d * d, 0.01) * smoothstep(0.98, 0.998, sat(dot(m, normalize(Lv / d + Vd)))) * spot * on * 0.25;
    }
  }
  c += gl * 0.9;
  c += glow;
  return vec4f(fogMix(c, v.wp), 1.0);
}
`;

const FX_WGSL = /* wgsl */`
struct LavaFx {
  cnt: vec4f,     // embers, smoke, steam, spatter
  cnt2: vec4f,    // burst particles per slot, source count, shimmer sprites, 0
  wind: vec4f,    // dir x, dir z, speed, 0
  fount: vec4f,   // fountain xyz (world), strength
  src: array<vec4f, 8>,     // lava sources: xyz (world surface), radius
  vents: array<vec4f, 4>,   // steam vents: xyz, strength
  bursts: array<vec4f, 4>,  // tap bursts: xyz, start time
  bkind: vec4f,             // per burst slot: 1 lava splash, 0 embers only
};
@group(1) @binding(0) var<uniform> FX: LavaFx;
struct PO {
  @builtin(position) pos: vec4f,
  @location(0) uv: vec2f, @location(1) col: vec3f, @location(2) a: f32, @location(3) kind: f32, @location(4) wp: vec3f,
};
fn ph1(n: f32) -> f32 { return fract(sin(n * 12.9898 + 78.233) * 43758.5453); }
@vertex fn vs_fx(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> PO {
  var cs = array<vec2f, 6>(vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, 1.0));
  let cv = cs[vi];
  let fi = f32(ii);
  let r1 = ph1(fi * 1.13 + 0.1); let r2 = ph1(fi * 2.71 + 3.3); let r3 = ph1(fi * 0.37 + 7.7);
  let r4 = ph1(fi * 5.19 + 1.9); let r5 = ph1(fi * 3.07 + 5.1); let r6 = ph1(fi * 0.91 + 9.4);
  let t = F.camPos.w;
  let n0 = FX.cnt.x; let n1 = n0 + FX.cnt.y; let n2 = n1 + FX.cnt.z; let n3 = n2 + FX.cnt.w;
  let nb = FX.cnt2.x;
  let ns = max(FX.cnt2.y, 1.0);
  let W = vec3f(FX.wind.x, 0.0, FX.wind.y);
  var P = vec3f(0.0, -100.0, 0.0); var size = 0.002; var a = 0.0; var kind = 0.0;
  var col = vec3f(1.0); var vel = vec3f(0.0); var stretch = 1.0; var roll = 0.0;
  if (fi < n0) {
    // embers: tiny sparks rising off the lava, curling in the updraft, cooling and fading
    let k = min(i32(r1 * ns), i32(ns) - 1);
    let sr = FX.src[k];
    let life = 1.5 + 2.2 * r2;
    let age = fract(t / life + r3) * life;
    let u = age / life;
    let ang = r4 * 6.2831;
    let off = vec3f(cos(ang), 0.0, sin(ang)) * sr.w * sqrt(r5);
    let rise = (0.06 + 0.1 * r6) * age - 0.004 * age * age;
    let curl = vec3f(sin(age * 2.3 + r1 * 20.0), 0.0, cos(age * 1.9 + r2 * 20.0)) * 0.025 * age;
    P = sr.xyz + off + vec3f(0.0, rise, 0.0) + curl + W * FX.wind.z * age;
    vel = vec3f(0.0, 0.16, 0.0) + W * FX.wind.z;
    size = 0.0011 + 0.0012 * r5;
    col = mix(vec3f(4.5, 1.9, 0.45), vec3f(1.2, 0.16, 0.02), smoothstep(0.1, 0.9, u));
    a = smoothstep(0.0, 0.06, u) * (1.0 - smoothstep(0.6, 1.0, u)) * (0.6 + 0.4 * sin(t * (9.0 + 9.0 * r1) + r2 * 30.0));
    stretch = 2.0;
    kind = 0.0;
  } else if (fi < n1) {
    // smoke: dark, slow, expanding puffs, lit orange from below by the glow
    let k = min(i32(r1 * min(ns, 4.0)), i32(min(ns, 4.0)) - 1);
    let sr = FX.src[k];
    let life = 10.0 + 6.0 * r2;
    let age = fract(t / life + r3) * life;
    let u = age / life;
    let ang = r4 * 6.2831;
    P = sr.xyz + vec3f(cos(ang), 0.0, sin(ang)) * sr.w * 0.7 * r5 + vec3f(0.0, 0.03 + 0.07 * age - 0.0012 * age * age, 0.0) + W * FX.wind.z * age * 0.9
      + vec3f(sin(age * 0.5 + r6 * 9.0), 0.0, cos(age * 0.4 + r1 * 9.0)) * 0.02 * age;
    size = 0.03 + 0.11 * u + 0.03 * r6;
    roll = r2 * 6.0 + age * 0.1 * (r3 - 0.5);
    col = vec3f(0.05, 0.045, 0.045);
    a = 0.4 * smoothstep(0.0, 0.12, u) * (1.0 - smoothstep(0.45, 1.0, u));
    kind = 1.0;
  } else if (fi < n2) {
    // steam from the fumaroles: pale, wispy, quick to rise and thin out
    let k = min(i32(r1 * 3.0), 2);
    let vt = FX.vents[k];
    let life = 4.0 + 3.0 * r2;
    let age = fract(t / life + r3) * life;
    let u = age / life;
    P = vt.xyz + vec3f((r4 - 0.5) * 0.03, 0.01 + 0.09 * age - 0.002 * age * age, (r5 - 0.5) * 0.03) + W * FX.wind.z * age * 1.2
      + vec3f(sin(age * 1.7 + r6 * 9.0), 0.0, cos(age * 1.3 + r1 * 9.0)) * 0.012 * age;
    size = 0.015 + 0.07 * u + 0.01 * r6;
    roll = r2 * 6.0;
    col = vec3f(0.8, 0.79, 0.76);
    a = 0.22 * vt.w * smoothstep(0.0, 0.1, u) * (1.0 - smoothstep(0.35, 1.0, u)) * (0.7 + 0.3 * sin(t * 0.7 + r4 * 20.0));
    kind = 2.0;
  } else if (fi < n3) {
    // fountain spatter: ballistic clots thrown up from the lake, cooling in flight
    let T = 0.75 + 0.5 * r2;
    let cyc = t / T + r3;
    let tau = fract(cyc) * T;
    let seedc = floor(cyc);
    let rr1 = ph1(seedc * 3.7 + fi * 0.13); let rr2 = ph1(seedc * 5.3 + fi * 0.71);
    let ang = rr1 * 6.2831;
    let hs = (0.05 + 0.18 * rr2) * FX.fount.w;
    let vy = (0.55 + 0.4 * r4) * FX.fount.w;
    let v0 = vec3f(cos(ang) * hs, vy, sin(ang) * hs);
    P = FX.fount.xyz + v0 * tau + vec3f(0.0, -1.1 * tau * tau, 0.0);
    vel = v0 + vec3f(0.0, -2.2 * tau, 0.0);
    let landed = P.y < FX.fount.y - 0.002;
    size = 0.0035 + 0.004 * r5;
    stretch = 1.0 + min(length(vel) * 4.0, 3.0);
    col = mix(vec3f(4.8, 2.6, 0.8), vec3f(2.2, 0.45, 0.05), smoothstep(0.0, 1.0, tau / T));
    a = select(1.0, 0.0, landed) * step(0.15, r6);
    kind = 3.0;
  } else {
    // tap bursts: a lava splash (clots + sparks) or a shower of embers
    let k = fi - n3;
    let slot = min(i32(floor(k / max(nb, 1.0))), 3);
    let b = FX.bursts[slot];
    let age = t - b.w;
    let splash = FX.bkind[slot] > 0.5;
    if (age > 0.0 && age < 4.0) {
      let ang = r1 * 6.2831;
      if (splash && r6 < 0.55) {
        let hs = 0.08 + 0.3 * r2;
        let vy = 0.45 + 0.65 * r3;
        let v0 = vec3f(cos(ang) * hs, vy, sin(ang) * hs);
        let tau = age - r4 * 0.08;
        P = b.xyz + v0 * tau + vec3f(0.0, -1.1 * tau * tau, 0.0);
        vel = v0 + vec3f(0.0, -2.2 * tau, 0.0);
        let landed = P.y < b.y - 0.003;
        size = 0.003 + 0.006 * r5 * r5;
        stretch = 1.0 + min(length(vel) * 4.0, 3.0);
        col = mix(vec3f(5.0, 2.8, 0.9), vec3f(1.8, 0.3, 0.04), smoothstep(0.0, 1.0, tau));
        a = select(1.0, 0.0, landed || tau < 0.0);
        kind = 3.0;
      } else {
        let hs = 0.05 + 0.2 * r2;
        let v0 = vec3f(cos(ang) * hs, 0.35 + 0.5 * r3, sin(ang) * hs);
        let drag = (1.0 - exp(-age * 1.6)) / 1.6;
        P = b.xyz + v0 * drag + vec3f(0.0, 0.03 * age, 0.0) + W * FX.wind.z * age + vec3f(sin(age * 3.0 + r4 * 9.0), 0.0, cos(age * 2.5 + r5 * 9.0)) * 0.015 * age;
        vel = v0 * exp(-age * 1.6) + vec3f(0.0, 0.03, 0.0);
        size = 0.0018 + 0.0018 * r5;
        stretch = 1.0 + min(length(vel) * 6.0, 3.0);
        col = mix(vec3f(5.0, 2.2, 0.5), vec3f(1.1, 0.14, 0.02), smoothstep(0.2, 3.5, age));
        a = smoothstep(0.0, 0.05, age) * (1.0 - smoothstep(2.0, 4.0, age * (0.7 + 0.6 * r6)));
        kind = 0.0;
      }
    }
  }
  let toCam = F.camPos.xyz - P;
  let dist = length(toCam);
  let Vd = toCam / dist;
  var Rt = cross(vec3f(0.0, 1.0, 0.0), Vd);
  let vl = length(vel);
  if (vl > 1e-3) { Rt = vel / vl - Vd * dot(vel / vl, Vd); }
  if (length(Rt) < 1e-4) { Rt = vec3f(1.0, 0.0, 0.0); }
  Rt = normalize(Rt);
  let Up = cross(Vd, Rt);
  let pix = dist * 2.0 / (F.proj[1][1] * F.viewport.y);
  let s0 = size;
  size = max(size, pix * 1.1);
  a *= min(1.0, (s0 / size) * 1.4);
  let cr = cos(roll); let sr2 = sin(roll);
  var qv = vec2f(cv.x * cr - cv.y * sr2, cv.x * sr2 + cv.y * cr);
  if (vl > 1e-3) { qv = vec2f(cv.x * stretch, cv.y); }
  var o: PO;
  let wp = P + (Rt * qv.x + Up * qv.y) * size;
  o.wp = wp; o.uv = cv; o.col = col; o.a = a; o.kind = kind;
  o.pos = F.viewProj * vec4f(wp, 1.0);
  return o;
}
@fragment fn fs_fx(v: PO) -> @location(0) vec4f {
  let k = i32(floor(v.kind + 0.01));
  var a = v.a;
  let r2 = dot(v.uv, v.uv);
  var c = v.col;
  var alphaK = 1.0;
  let Vd = normalize(F.camPos.xyz - v.wp);
  if (k == 0 || k == 3) {
    // hot sparks and clots: emissive, mostly additive
    a *= exp(-r2 * 2.5) * sat(1.0 - r2);
    alphaK = select(0.15, 0.6, k == 3);
  } else {
    // smoke / steam: soft billows with a little internal structure, lit by the sky and from below by the glow
    let n = lvNoise(v.uv * 2.2 + vec2f(v.wp.y * 7.0, v.wp.x * 5.0)) * 0.6 + 0.4;
    a *= exp(-r2 * 2.2) * sat(1.0 - r2) * n;
    let sky = irradiance(vec3f(0.0, 1.0, 0.0));
    let glowL = lvScatter(v.wp, Vd, select(0.3, 0.5, k == 2));
    c = v.col * (sky * 0.5 + F.sunColor.rgb * 0.08) + v.col * glowL * select(1.8, 1.2, k == 2);
    alphaK = 1.0;
  }
  let sceneD = linDepth(opaqueDepthAt(v.pos.xy));
  let selfD = linDepth(v.pos.z);
  a *= sat((sceneD - selfD) / select(0.01, 0.06, k == 1 || k == 2));
  a = clamp(a, 0.0, 1.0);
  if (a < 0.002) { discard; }
  c = fogMix(c, v.wp);
  return vec4f(c * a, a * alphaK);
}

// heat shimmer: camera-facing (about Y) sheets over the hot surfaces that refract what is behind them
struct SO {
  @builtin(position) pos: vec4f,
  @location(0) uv: vec2f, @location(1) k: f32,
};
@vertex fn vs_shim(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> SO {
  var cs = array<vec2f, 6>(vec2f(-1.0, 0.0), vec2f(1.0, 0.0), vec2f(1.0, 1.0), vec2f(-1.0, 0.0), vec2f(1.0, 1.0), vec2f(-1.0, 1.0));
  let cv = cs[vi];
  let ns = max(FX.cnt2.y, 1.0);
  let fi = f32(ii);
  let k = i32(fi % ns);
  let sr = FX.src[k];
  let j = floor(fi / ns);
  let off = vec3f(ph1(fi * 3.1) - 0.5, 0.0, ph1(fi * 5.7) - 0.5) * sr.w * 0.9 * min(j, 1.0);
  let P = sr.xyz + off;
  var Vd = F.camPos.xyz - P; Vd.y = 0.0;
  Vd = normalize(Vd + vec3f(1e-4, 0.0, 0.0));
  let Rt = vec3f(-Vd.z, 0.0, Vd.x);
  let w = max(sr.w, 0.05) * 1.1;
  let h = 0.12 + sr.w * 0.6;
  let wp = P + Rt * cv.x * w + vec3f(0.0, cv.y * h - 0.01, 0.0);
  var o: SO;
  o.uv = vec2f(cv.x * 0.5 + 0.5, cv.y);
  o.k = fi;
  o.pos = F.viewProj * vec4f(wp, 1.0);
  return o;
}
@fragment fn fs_shim(v: SO) -> @location(0) vec4f {
  let t = F.camPos.w;
  let mask = sin(v.uv.x * 3.14159) * smoothstep(0.0, 0.15, v.uv.y) * (1.0 - smoothstep(0.45, 1.0, v.uv.y));
  let p = vec2f(v.uv.x * 5.0 + v.k * 1.7, v.uv.y * 3.0 - t * 1.4);
  let d = vec2f(lvNoise(p) - 0.5, lvNoise(p * 1.7 + vec2f(5.2, 1.3) - vec2f(0.0, t * 0.8)) - 0.5);
  let px = F.viewport.zw * 3.5;
  let uv = v.pos.xy * F.viewport.zw + d * px * mask;
  let c = sampleOpaque(uv);
  let a = mask * 0.95;
  if (a < 0.01) { discard; }
  return vec4f(c * a, a);
}
`;

// ───────────────────────────── createLavaField ─────────────────────────────
/**
 * Build the lava-field diorama into `scene`.
 * opts: palette (partial LAVA_PALETTE), seed (4), floor (true), environment (true), autoUpdate (true),
 *       flow (lava flow speed multiplier, 1), glow (lava emission multiplier, 1), plate (crust plate size, 0.034),
 *       light (lava light intensity multiplier, 1), haze (0.4), fx (particle density multiplier, 1), shimmer (true)
 *       extended (false): the same world without the block-only parts, for scenes/lava-field-extended.js — no floor and
 *         no cut sides / bottom cap; the caller adds its outer meshes with addMeshes({ terrain, lava }) (world space,
 *         drawn with the block's own terrain and lava shaders) and may add particle sources / vents with addFx().
 * Returns { update(t, dt), onPointer(event, viewport) -> false, dispose(), items, lights, ready, dims }
 *         (+ in extended mode: shape, pal, geo, addMeshes, addFx).
 */
export function createLavaField(engine, scene, opts = {}) {
  const pal = { ...LAVA_PALETTE, ...(opts.palette || {}) };
  const D = LAVA_DIMS, base = D.base, seed = opts.seed ?? 4;
  const shape = makeShape(seed);
  const geo = buildTerrain(shape, pal);
  const lavaMesh = buildLava(shape);
  const rocks = buildRocks(shape, pal, seed);
  const items = [], meshes = [];
  const add = (m, mat, tr) => { const it = scene.add(m, mat, tr); items.push(it); if (!meshes.includes(m)) meshes.push(m); return it; };
  const T0 = [0, base, 0];
  const R = rng(seed + 9);

  if (opts.environment !== false) scene.setEnvironment(LAVA_ENV);
  const ext = !!opts.extended;
  if (opts.floor !== false && !ext) add(E.plane({ width: 240, depth: 240 }), { color: pal.floor, roughness: 0.95, castShadow: false });
  const proxyIt = add(geo.proxy, { color: '#FFFFFF', roughness: 0.6, specular: 0.6 }, { position: T0 });
  if (!ext) add(geo.skirt, { color: '#FFFFFF', roughness: 0.9 }, { position: T0 });
  add(rocks.clinker, { color: '#FFFFFF', roughness: 0.88, specular: 0.6 }, { position: T0 });
  add(rocks.glass, { color: '#0C0B10', roughness: 0.08, specular: 1, clearcoat: 1, clearcoatRoughness: 0.04 }, { position: T0 });
  add(rocks.sulphur, { color: '#FFFFFF', roughness: 0.55, specular: 0.8, emissive: '#3A2C00', emissiveStrength: 0.25 }, { position: T0 });
  // fallback lava (engine emissive) until the lava shader is ready
  const lavaFallback = add(lavaMesh, { color: '#1A0A06', emissive: '#FF5A14', emissiveStrength: 2.2, castShadow: false, receiveShadow: false }, { position: T0 });

  // ── lights: lake, upper channel, skylight, breakout ──
  const lightK = opts.light ?? 0.62, hazeK = opts.haze ?? 0.25;
  const at = (x, y, z) => [x, y + base, z];
  const chA = shape.path.at(0.3).p, sky = shape.skyC;
  const lightDefs = [
    { p: at(FOUNT.x + 0.04, D.lake + 0.3, FOUNT.z + 0.04), i: 1.6, r: 1.9, h: hazeK, hr: 0.4, c: '#FF6A1E' },
    { p: at(chA[0], lavaAt(0.3) + 0.22, chA[1]), i: 0.8, r: 1.2, h: hazeK * 0.6, hr: 0.25, c: '#FF7A26' },
    { p: at(sky[0], lavaAt(SKY_S) + 0.12, sky[1]), i: 0.45, r: 0.8, h: hazeK * 0.8, hr: 0.18, c: '#FF7020' },
    { p: at(BREAKOUT.x, shape.ground(BREAKOUT.x, BREAKOUT.z) + 0.12, BREAKOUT.z), i: 0.3, r: 0.7, h: hazeK * 0.5, hr: 0.12, c: '#FF7A2A' },
  ];
  const lights = lightDefs.map((L) => scene.addLight({ type: 'point', position: L.p, color: L.c, intensity: L.i * lightK, radius: L.r, size: 0.08, haze: L.h, hazeRadius: L.hr }));
  const baseI = lightDefs.map((L) => L.i * lightK);

  // ── GPU ──
  const dev = engine.device;
  const ownBuffers = [];
  const S = GPUShaderStage;
  const LUd = new Float32Array([opts.flow ?? 1, opts.plate ?? 0.034, opts.glow ?? 1, 0, 0, 0, 0, 0]);
  const lU = dev.createBuffer({ label: 'lava-u', size: LUd.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  ownBuffers.push(lU);
  dev.queue.writeBuffer(lU, 0, LUd);
  const lLayout = dev.createBindGroupLayout({ label: 'lava-u', entries: [{ binding: 0, visibility: S.VERTEX | S.FRAGMENT, buffer: { type: 'uniform' } }] });
  const lBG = dev.createBindGroup({ layout: lLayout, entries: [{ binding: 0, resource: { buffer: lU } }] });

  // particle / shimmer uniform
  const fxK = opts.fx ?? 1;
  const cnt = [Math.round(420 * fxK), Math.round(150 * fxK), Math.round(200 * fxK), Math.round(150 * fxK)];
  const perBurst = Math.round(220 * fxK);
  const srcs = [
    [FOUNT.x, D.lake + 0.01, FOUNT.z, 0.2],
    [chA[0], lavaAt(0.3) + 0.005, chA[1], 0.06],
    [sky[0], lavaAt(SKY_S) + 0.005, sky[1], 0.06],
    [BREAKOUT.x, shape.ground(BREAKOUT.x, BREAKOUT.z) + 0.012, BREAKOUT.z, 0.07],
    ...[0.1, 0.45, 0.58].map((s) => { const p = shape.path.at(s).p; return [p[0], lavaAt(s) + 0.005, p[1], 0.05]; }),
  ];
  const nShim = opts.shimmer === false ? 0 : srcs.length * 3;
  let extraVents = null;
  const FXd = new Float32Array(16 + 32 + 16 + 16 + 4);
  const bursts = [[0, -100, 0, -100], [0, -100, 0, -100], [0, -100, 0, -100], [0, -100, 0, -100]], bkind = [0, 0, 0, 0];
  const windDir = V.norm([0.6, 0, -0.35]);
  const writeFX = () => {
    FXd.set(cnt, 0);
    FXd.set([perBurst, srcs.length, nShim, 0], 4);
    FXd.set([windDir[0], windDir[2], 0.035, 0], 8);
    FXd.set([FOUNT.x, D.lake + base + 0.012, FOUNT.z, 1], 12);
    srcs.forEach((s, i) => FXd.set([s[0], s[1] + base, s[2], s[3]], 16 + i * 4));
    if (extraVents) extraVents.forEach((v, i) => FXd.set(v, 48 + i * 4));
    else VENTS.forEach(([x, z, k], i) => FXd.set([x, shape.ground(x, z) + base - 0.01, z, k], 48 + i * 4));
    bursts.forEach((b, i) => FXd.set(b, 64 + i * 4));
    FXd.set(bkind, 80);
    dev.queue.writeBuffer(fxU, 0, FXd);
  };
  const fxU = dev.createBuffer({ label: 'lava-fx', size: FXd.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  ownBuffers.push(fxU);
  writeFX();
  const fxLayout = dev.createBindGroupLayout({ label: 'lava-fx', entries: [{ binding: 0, visibility: S.VERTEX | S.FRAGMENT, buffer: { type: 'uniform' } }] });
  const fxBG = dev.createBindGroup({ layout: fxLayout, entries: [{ binding: 0, resource: { buffer: fxU } }] });
  const pTotal = cnt.reduce((a, b) => a + b, 0) + perBurst * 4;

  // world-space copies for the custom pipelines (the engine items carry the base offset in their transform)
  const terrW = E.transformMesh(geo.terrain, M4.translation(T0));
  const lavaW = E.transformMesh(lavaMesh, M4.translation(T0));
  meshes.push(terrW, lavaW);
  const terrDraw = [terrW], lavaDraw = [lavaW];

  let terrPipe = null, lavaPipe = null, fxPipe = null, shimPipe = null, disposed = false;
  const report = (m) => { E.gpuErrors.push('lava-field: ' + m); console.error('[lava-field] ' + m); };
  const compile = async (label, code) => {
    const mod = dev.createShaderModule({ label, code });
    const info = await mod.getCompilationInfo();
    let bad = false;
    for (const m of info.messages) { const s = `${label} wgsl ${m.type} L${m.lineNum}:${m.linePos} ${m.message}`; if (m.type === 'error') { bad = true; report(s); } else console.warn('[lava-field] ' + s); }
    return bad ? null : mod;
  };
  const makePipe = async (label, desc) => {
    dev.pushErrorScope('validation');
    let p = null;
    try { p = await dev.createRenderPipelineAsync({ label, ...desc }); } catch (e) { report(label + ' pipeline ' + (e.message || e)); }
    const err = await dev.popErrorScope();
    if (err) { report(label + ' pipeline ' + err.message); return null; }
    return p;
  };
  const ms = { count: engine.formats.sampleCount };
  const opaqueDesc = (mod, vs, fs, layout1) => ({
    layout: dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.frame, layout1] }),
    vertex: { module: mod, entryPoint: vs, buffers: [E.VERTEX_LAYOUT] },
    fragment: { module: mod, entryPoint: fs, targets: [{ format: engine.formats.color }] },
    primitive: { cullMode: 'back' },
    depthStencil: { format: engine.formats.depth, depthWriteEnabled: true, depthCompare: 'less' },
    multisample: ms,
  });
  const blendPM = { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' }, alpha: { srcFactor: 'zero', dstFactor: 'one', operation: 'add' } };
  const transDesc = (mod, vs, fs) => ({
    layout: dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.frame, fxLayout, engine.layouts.trans] }),
    vertex: { module: mod, entryPoint: vs, buffers: [] },
    fragment: { module: mod, entryPoint: fs, targets: [{ format: engine.formats.color, blend: blendPM }] },
    primitive: { cullMode: 'none' },
    depthStencil: { format: engine.formats.depth, depthWriteEnabled: false, depthCompare: 'less' },
    multisample: ms,
  });
  const jobs = [
    (async () => {
      const mod = await compile('lava-terrain', E.WGSL.frame + LAVA_COMMON_WGSL + TERRAIN_WGSL);
      if (!mod) return false;
      terrPipe = await makePipe('lava-terrain', opaqueDesc(mod, 'vs_terr', 'fs_terr', engine.layouts.empty));
      if (!disposed) scene.changed();
      return !!terrPipe;
    })(),
    (async () => {
      const mod = await compile('lava-surface', E.WGSL.frame + LAVA_COMMON_WGSL + LAVA_WGSL);
      if (!mod) return false;
      lavaPipe = await makePipe('lava-surface', opaqueDesc(mod, 'vs_lava', 'fs_lava', lLayout));
      if (lavaPipe && !disposed) { lavaFallback.visible = false; scene.changed(); }
      return !!lavaPipe;
    })(),
    (async () => {
      const mod = await compile('lava-fx', E.WGSL.frame + E.WGSL.trans + LAVA_COMMON_WGSL + FX_WGSL);
      if (!mod) return false;
      [fxPipe, shimPipe] = await Promise.all([makePipe('lava-fx', transDesc(mod, 'vs_fx', 'fs_fx')), nShim ? makePipe('lava-shimmer', transDesc(mod, 'vs_shim', 'fs_shim')) : null]);
      if (!disposed) scene.changed();
      return !!fxPipe;
    })(),
  ];
  const ready = Promise.all(jobs).then((r) => r.every(Boolean));

  const prevOpaque = scene.onOpaque, prevTrans = scene.onTransparent;
  const draw = (p, m) => { const g = engine.upload(m); p.setVertexBuffer(0, g.vb); p.setIndexBuffer(g.ib, 'uint32'); p.drawIndexed(g.count); };
  const onOpaque = (ctx) => {
    if (prevOpaque) prevOpaque(ctx);
    if (disposed) return;
    const p = ctx.pass;
    if (terrPipe) { p.setPipeline(terrPipe); p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, engine.emptyBindGroup); for (const m of terrDraw) draw(p, m); }
    if (lavaPipe) { p.setPipeline(lavaPipe); p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, lBG); for (const m of lavaDraw) draw(p, m); }
  };
  const onTransparent = (ctx) => {
    if (prevTrans) prevTrans(ctx);
    if (disposed) return;
    const p = ctx.pass;
    if (shimPipe && nShim) {
      p.setPipeline(shimPipe);
      p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, fxBG); p.setBindGroup(2, ctx.bindGroups.trans);
      p.draw(6, nShim);
    }
    if (fxPipe) {
      p.setPipeline(fxPipe);
      p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, fxBG); p.setBindGroup(2, ctx.bindGroups.trans);
      p.draw(6, pTotal);
    }
  };
  scene.onOpaque = onOpaque; scene.onTransparent = onTransparent;

  // ── per-frame: the glow breathes and flickers; a tap flash decays ──
  let lastT = null, flash = 0, flashAt = [0, 0, 0], flashLight = -1;
  const update = (t, dt) => {
    if (disposed || t === lastT) return;
    if (dt == null) dt = lastT == null ? 1 / 60 : t - lastT;
    lastT = t;
    dt = Math.min(Math.max(dt, 0), 0.05);
    flash *= Math.exp(-2.4 * dt);
    lights.forEach((l, i) => {
      const f = 1 + 0.08 * NZ.simplex2(t * 1.3, i * 5) + 0.04 * NZ.simplex2(t * 6.1, i * 5 + 2);
      l.intensity = baseI[i] * f * (i === flashLight ? 1 + 2.5 * flash : 1);
    });
    LUd[4] = flashAt[0]; LUd[5] = flashAt[1]; LUd[6] = flashAt[2]; LUd[7] = flash;
    dev.queue.writeBuffer(lU, 0, LUd);
  };
  const prevUpdate = scene.update;
  if (opts.autoUpdate !== false) scene.update = (t, dt) => { if (prevUpdate) prevUpdate(t, dt); update(t, dt); };

  // ── pointer: a tap on the lava splashes it; elsewhere it throws up a burst of embers ──
  const rayAt = (e, vp) => {
    let r;
    const cr = engine.canvas ? engine.canvas.getBoundingClientRect() : { left: 0, top: 0, width: innerWidth, height: innerHeight };
    if (vp.element) r = vp.element.getBoundingClientRect();
    else { const q = typeof vp.rect === 'function' ? vp.rect() : vp.rect || { x: 0, y: 0, w: cr.width, h: cr.height }; r = { left: cr.left + q.x, top: cr.top + q.y, width: q.w, height: q.h }; }
    if (!r.width || !r.height) return null;
    const x = ((e.clientX - r.left) / r.width) * 2 - 1, y = 1 - ((e.clientY - r.top) / r.height) * 2;
    const aspect = vp.px && vp.px.h ? vp.px.w / vp.px.h : r.width / r.height;
    const m = vp.camera.matrices(aspect).invViewProj;
    return [E.mat4.transformPoint(m, [x, y, 0]), E.mat4.transformPoint(m, [x, y, 1])];
  };
  let slot = 0;
  const burst = (x, z) => {
    x = Math.max(-1.05, Math.min(1.05, x)); z = Math.max(-1.05, Math.min(1.05, z));
    const s = shape.sample(x, z);
    const onLava = s.lakeK > 0.5 || s.chanK > 0.5 || s.pitK > 0.5 || s.bo < 1;
    const y = onLava ? (s.lakeK > 0.5 ? D.lake : s.bo < 1 ? s.h + 0.01 : s.L) : s.h + 0.01;
    const t = lastT ?? engine.time ?? 0;
    bursts[slot] = [x, y + base, z, t];
    bkind[slot] = onLava ? 1 : 0;
    slot = (slot + 1) % 4;
    writeFX();
    if (onLava) {
      flash = 1; flashAt = [x, y + base, z];
      let best = 0, bd = 1e9;
      lightDefs.forEach((L, i) => { const d = Math.hypot(L.p[0] - x, L.p[2] - z); if (d < bd) { bd = d; best = i; } });
      flashLight = best;
    }
    return onLava;
  };
  const onPointer = (e, vp) => {
    if (disposed || !vp || e.type !== 'pointerdown') return false;
    const ray = rayAt(e, vp);
    if (!ray) return false;
    const [a, b] = ray;
    // march the ray down to the terrain
    let hit = null;
    for (let k = 0; k <= 400; k++) {
      const u = k / 400, p = [a[0] + (b[0] - a[0]) * u * 0.06, a[1] + (b[1] - a[1]) * u * 0.06, a[2] + (b[2] - a[2]) * u * 0.06];
      if (Math.abs(p[0]) > 1.15 || Math.abs(p[2]) > 1.15) continue;
      if (p[1] - base <= shape.sample(p[0], p[2]).h + 0.002) { hit = p; break; }
    }
    if (!hit) {
      const dy = b[1] - a[1]; if (Math.abs(dy) < 1e-6) return false;
      const k = (base + D.ground - a[1]) / dy; if (k < 0) return false;
      hit = [a[0] + (b[0] - a[0]) * k, 0, a[2] + (b[2] - a[2]) * k];
      if (Math.abs(hit[0]) > 1.15 || Math.abs(hit[2]) > 1.15) return false;
    }
    burst(hit[0], hit[2]);
    scene.changed(); vp.invalidate?.();
    return false;
  };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    for (const it of items) scene.remove(it);
    for (const l of lights) scene.removeLight(l);
    if (scene.onOpaque === onOpaque) scene.onOpaque = prevOpaque || null;
    if (scene.onTransparent === onTransparent) scene.onTransparent = prevTrans || null;
    if (opts.autoUpdate !== false) scene.update = prevUpdate || null;
    for (const b of ownBuffers) b.destroy();
    for (const m of meshes) { try { const g = engine.upload(m); g.vb.destroy(); g.ib.destroy(); } catch { } }
    scene.changed();
  };

  void proxyIt; void R;
  const out = { update, onPointer, dispose, items, lights, ready, dims: D, burst };
  if (ext) {
    Object.assign(out, { shape, pal, geo, rocks,
      addMeshes: ({ terrain: tm, lava: lm } = {}) => {
        if (tm) { terrDraw.push(tm); meshes.push(tm); }
        if (lm) { lavaDraw.push(lm); meshes.push(lm); }
        scene.changed();
      },
      /** extra smoke / steam sources ([x, y, z (world), radius], up to 8 in all) and vents ([x, z, strength], up to 4) */
      addFx: ({ sources = [], vents = [] } = {}) => {
        for (const s2 of sources) if (srcs.length < 8) srcs.push([s2[0], s2[1] - base, s2[2], s2[3]]);
        const vlist = [...VENTS.map(([x, z, k]) => [x, shape.ground(x, z) + base - 0.01, z, k])];
        for (const v of vents) if (vlist.length < 4) vlist.push([v[0], v[1], v[2], v[3]]);
        extraVents = vlist;
        writeFX();
        scene.changed();
      } });
  }
  return out;
}

/** Internals for offline checks (no GPU needed). */
export const _lavaInternal = { rng, Batch, clinkerMesh, lavaAt, halfW, LAKE, FOUNT, VENTS, BREAKOUT, PATH_CTRL, ROOF_S, SKY_S, makeShape, makePath, buildTerrain, buildLava, buildRocks, LAVA_COMMON_WGSL, LAVA_WGSL, TERRAIN_WGSL, FX_WGSL };
