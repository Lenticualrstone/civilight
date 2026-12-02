// Civilight 3D prototype — diorama "버려진 광산" (abandoned mine).
// A full-height rounded-square CUBE (2.3 × 2.3 × 2.3, same footprint as coast.js, no plinth) cut out of a mountain, like the
// crystal cave: a rock floor slab, a heavy rock ceiling slab and the sides cut open, so the mine gallery between them is seen
// from the front and both ends. The back of the cube stays solid rock: the gallery's blasted back wall (drill-hole half
// barrels, iron staining, quartz veins with gold glinting in them) with an adit — a smaller timbered tunnel — leading off into
// the dark.
//
// Inside: timber support sets (posts and caps) along the gallery with plank lagging on the caps and behind the back posts.
// At the left end the roof has caved in: a cavity in the ceiling, a rubble mound, a snapped post and a cap dropped onto the
// pile; the next set's cap is cracked and sagging on an emergency prop. Narrow-gauge rails on sleepers run the length of
// the gallery: one rail torn and kinked upward out of the rubble, one buckled sideways, a misaligned joint, missing and
// broken sleepers. A rusted ore cart on the track is loaded with gold ingots (glossy metallic gold) on a bed of ore; a second
// cart lies tipped on its side, spilling ore. Pickaxes, shovels, an oil drum standing and another on its side, a hurricane
// lantern hanging from a cap (warm, flickering point light) and a second one at the adit mouth, a skeleton slumped in the
// back corner beside the collapse (subtle, dusty, half covered by rubble), cobwebs in the timber corners (custom shader),
// dust motes drifting in the lantern light and a thin trickle of grit from the broken roof (custom particles).
//
//   import { createMine, MINE_DIMS } from './scenes/mine.js';
//   const mine = createMine(engine, scene, {});
//   // pointer: mine.onPointer(pointerEvent, viewport) -> false (a tap shakes dust from the roof and swings the lantern;
//   //          the press is never consumed, so a drag still orbits)
//   mine.dispose();
//
// createMine wires scene.update (chained) unless opts.autoUpdate === false; then call mine.update(t, dt) yourself.
// Everything animates only while the viewport renders; make it live (engine.focus(vp)) for continuous motion.

import * as E from '../engine.js';
import { COAST_DIMS } from './coast.js';

const V = E.vec3;
const M4 = E.mat4;

// ───────────────────────────── layout (world units, y above the cube bottom unless noted) ─────────────────────────────
const N_GRID = 200;
export const MINE_DIMS = {
  slab: COAST_DIMS.slab,   // 2.3 square, corner radius 0.24
  base: COAST_DIMS.base,   // world y of the cube bottom
  height: 2.3,             // full cube
  floor: 0.36,             // mean gallery floor (track bed level)
  ceil: 1.47,              // mean ceiling underside
  top: 2.3,                // cube top
  n: N_GRID,               // grid cells per side
  wallRow: 47,             // grid row of the back wall line (z = -1.15 + 47 * 2.3 / 200)
};
const WALL_Z = -COAST_DIMS.slab.depth / 2 + MINE_DIMS.wallRow * (COAST_DIMS.slab.depth / N_GRID);   // -0.6095
const TRACK_Z = -0.11, GAUGE = 0.19;
const SETS = [-0.86, -0.38, 0.1, 0.58, 1.04];          // timber set x positions along the gallery
const POST_Z = [-0.47, 0.25];                          // back / front post z
const CAP_Y = MINE_DIMS.ceil - 0.085;                  // cap underside
const ADIT = { x: 0.34, w: 0.34, h: 0.6, depth: 0.42 };
const COLLAPSE = { x: -0.94, z: -0.08 };
const SLEEPER_TOP = MINE_DIMS.floor + 0.016;
const RAIL_H = 0.027;
const RAIL_TOP = SLEEPER_TOP + RAIL_H;

export const MINE_PALETTE = {
  rock: '#3E3934', rockLight: '#5B544B', iron: '#6A4530', quartz: '#B3AA95', gold: '#D6A63A',
  floor: '#4A4139', dust: '#6B6152', ballast: '#36302B', soot: '#221E1B',
  cut: '#5F574E', top: '#6E675E', lichen: '#7D7A52', grass: '#6E6440',
  woodA: '#5B4029', woodB: '#7E5E3E', woodGrey: '#77706A',
  rust: '#6E3418', rustDark: '#3C2015', steel: '#3A3532', paint: '#4A2620',
  bone: '#B5A88E',
};

export const MINE_ENV = {
  skyTop: '#070A10', skyHorizon: '#262C37', ground: '#06070A',
  sunDir: [0.42, 0.62, 0.66], sunIntensity: 2.4, sunColor: '#C4CEE0', ambient: 0.85, softbox: 0.45, fog: 0.025, fogColor: '#0C0E12',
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
function rrProject(x, z, hw, hd, r) {   // pull a rect-grid point into the rounded rect (corners only)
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
/** Flip triangles so the geometric normal agrees with want(a, b, c) (a direction). */
function orient(P, I, want) {
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    const g = V.cross([P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]]);
    if (V.dot(g, want(I[t], I[t + 1], I[t + 2])) < 0) { const tmp = I[t + 1]; I[t + 1] = I[t + 2]; I[t + 2] = tmp; }
  }
}
/** Column-major matrix from basis vectors (columns) and origin. */
function basis(x, y, z, p) { return new Float32Array([x[0], x[1], x[2], 0, y[0], y[1], y[2], 0, z[0], z[1], z[2], 0, p[0], p[1], p[2], 1]); }
/** Local +Y -> axis, spun around it, origin p. */
function axisMatrix(p, axis, spin = 0) {
  const a = V.norm(axis);
  const ref = Math.abs(a[1]) < 0.95 ? [0, 1, 0] : [1, 0, 0];
  let u = V.norm(V.cross(a, ref));
  let w = V.cross(u, a);
  const c = Math.cos(spin), s = Math.sin(spin);
  u = V.add(V.scale(u, c), V.scale(w, s));
  w = V.norm(V.cross(u, a));
  return basis(u, a, w, p);
}

// growable vertex batch (positions, normals, uvs, colours, indices)
class Batch {
  constructor() { this.n = 0; this.cap = 0; this.I = []; this._grow(4096); }
  _grow(c) {
    const P = new Float32Array(c * 3), N = new Float32Array(c * 3), U = new Float32Array(c * 2), C = new Float32Array(c * 3);
    if (this.cap) { P.set(this.P); N.set(this.N); U.set(this.U); C.set(this.C); }
    this.P = P; this.N = N; this.U = U; this.C = C; this.cap = c;
  }
  ensure(k) { if (this.n + k > this.cap) { let c = this.cap; while (this.n + k > c) c *= 2; this._grow(c); } }
  /** Append a mesh, optionally transformed by M; paint(pWorld, nWorld, i) -> linear rgb. */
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
      const c = paint ? paint(p, n, i) : (mesh.colors ? [mesh.colors[i * 3], mesh.colors[i * 3 + 1], mesh.colors[i * 3 + 2]] : [1, 1, 1]);
      this.C[o] = c[0]; this.C[o + 1] = c[1]; this.C[o + 2] = c[2];
      if (mesh.uvs) { this.U[(b + i) * 2] = mesh.uvs[i * 2]; this.U[(b + i) * 2 + 1] = mesh.uvs[i * 2 + 1]; }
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

const NZ = E.makeNoise(7171);

// ───────────────────────────── lattice box (timber, plates) ─────────────────────────────
function axisCoords(h, inner, k) {
  const out = [-h];
  for (let i = 0; i <= k; i++) out.push(-inner + (2 * inner * i) / k);
  out.push(h);
  return out;
}
/**
 * A box (centred) sampled on a lattice with `k` = [kx, ky, kz] interior segments per axis and edges rounded by r.
 * disp(p, n, edges) -> offset along the outward direction n. Returns a welded mesh with smooth normals.
 */
function latticeBox(w, h, d, r, k, disp) {
  const half = [w / 2, h / 2, d / 2], inn = half.map((v) => Math.max(1e-5, v - r));
  const ax = half.map((hv, a) => axisCoords(hv, inn[a], Math.max(1, k[a])));
  const L = ax.map((a) => a.length);
  const map = new Map(), Q = [], I = [];
  const vid = (i, j, kk) => {
    const key = (i * L[1] + j) * L[2] + kk;
    let v = map.get(key);
    if (v === undefined) { v = Q.length / 3; map.set(key, v); Q.push(ax[0][i], ax[1][j], ax[2][kk]); }
    return v;
  };
  for (let a = 0; a < 3; a++) for (const side of [0, L[a] - 1]) {
    const b = (a + 1) % 3, c = (a + 2) % 3;
    for (let u = 0; u < L[b] - 1; u++) for (let v = 0; v < L[c] - 1; v++) {
      const id = (uu, vv) => { const q = [0, 0, 0]; q[a] = side; q[b] = uu; q[c] = vv; return vid(q[0], q[1], q[2]); };
      const p00 = id(u, v), p10 = id(u + 1, v), p11 = id(u + 1, v + 1), p01 = id(u, v + 1);
      I.push(p00, p10, p11, p00, p11, p01);
    }
  }
  const nv = Q.length / 3, P = new Float32Array(nv * 3);
  for (let v = 0; v < nv; v++) {
    const q = [Q[v * 3], Q[v * 3 + 1], Q[v * 3 + 2]];
    const c = [0, 1, 2].map((a) => Math.max(-inn[a], Math.min(inn[a], q[a])));
    const dv = [q[0] - c[0], q[1] - c[1], q[2] - c[2]], l = Math.hypot(dv[0], dv[1], dv[2]) || 1;
    const n = [dv[0] / l, dv[1] / l, dv[2] / l];
    const p = [c[0] + n[0] * r, c[1] + n[1] * r, c[2] + n[2] * r];
    let edge = -1;
    for (let a = 0; a < 3; a++) if (Math.abs(q[a]) > inn[a] + 1e-7) edge++;
    const o = disp ? disp(p, n, edge) : 0;
    const q2 = Array.isArray(o) ? o : [p[0] + n[0] * o, p[1] + n[1] * o, p[2] + n[2] * o];
    P[v * 3] = q2[0]; P[v * 3 + 1] = q2[1]; P[v * 3 + 2] = q2[2];
  }
  orient(Q, I, (a, b, c) => [Q[a * 3] + Q[b * 3] + Q[c * 3], Q[a * 3 + 1] + Q[b * 3 + 1] + Q[c * 3 + 1], Q[a * 3 + 2] + Q[b * 3 + 2] + Q[c * 3 + 2]]);
  const m = { positions: P, normals: new Float32Array(nv * 3), uvs: new Float32Array(nv * 2), colors: new Float32Array(nv * 3).fill(1), indices: new Uint32Array(I) };
  // uv carries the local (undisplaced) length coordinate for painters: u = across, v = along y
  for (let v = 0; v < nv; v++) { m.uvs[v * 2] = Q[v * 3] / (w || 1) + Q[v * 3 + 2] / (d || 1); m.uvs[v * 2 + 1] = Q[v * 3 + 1]; }
  E.computeNormals(m);
  m.bounds = E.computeBounds(P);
  m.local = Q;
  return m;
}

/**
 * A sawn timber (long axis = local Y), w × h × d. Grain ridges along the length, drying checks (cracks), worn edges,
 * optional splintered breaks at either end (brkTop / brkBot = break depth).
 */
function timberMesh(w, h, d, o = {}) {
  const R = rng(o.seed ?? 1), sd = (o.seed ?? 1) * 7.31;
  const checks = [];
  const nC = o.checks ?? Math.round(1 + h * 4 * R());
  for (let i = 0; i < nC; i++) {
    const axis = R() < 0.5 ? 0 : 2, sign = R() < 0.5 ? -1 : 1;
    const y0 = R.r(-h / 2, h / 2 - h * 0.25), y1 = Math.min(h / 2, y0 + R.r(0.25, 0.8) * h);
    checks.push({ axis, sign, u: R.s() * (axis === 0 ? d : w) * 0.3, y0, y1, depth: R.r(0.002, 0.005), cw: R.r(0.0018, 0.003) });
  }
  const k = [Math.max(3, Math.round(w / 0.008)), Math.max(3, Math.min(90, Math.round(h / 0.011))), Math.max(3, Math.round(d / 0.008))];
  const m = latticeBox(w, h, d, o.r ?? 0.004, k, (p, n, edge) => {
    let dsp = 0;
    if (Math.abs(n[1]) < 0.7) dsp += 0.0011 * NZ.simplex3(p[0] * 170 + sd, p[1] * 5, p[2] * 170) + 0.0005 * NZ.simplex3(p[0] * 400, p[1] * 14 + sd, p[2] * 400);
    for (const c of checks) {
      if (n[c.axis] * c.sign < 0.6) continue;
      const across = c.axis === 0 ? p[2] : p[0];
      dsp -= c.depth * Math.exp(-(((across - c.u) / c.cw) ** 2)) * sm(c.y0, c.y0 + 0.03, p[1]) * sm(c.y1, c.y1 - 0.03, p[1]);
    }
    if (edge > 0) dsp -= 0.0028 * edge * Math.max(0, NZ.simplex3(p[0] * 45 + sd, p[1] * 45, p[2] * 45) + 0.3);
    let q = [p[0] + n[0] * dsp, p[1] + n[1] * dsp, p[2] + n[2] * dsp];
    // splintered breaks: long fibres torn out unevenly
    if (o.brkTop) {
      const lim = h / 2 - o.brkTop * (0.1 + 0.9 * Math.abs(NZ.simplex2(p[0] * 70 + sd, p[2] * 70)) ** 0.7);
      if (q[1] > lim) q[1] = lim + 0.002 * NZ.simplex2(p[0] * 200, p[2] * 200);
    }
    if (o.brkBot) {
      const lim = -h / 2 + o.brkBot * (0.1 + 0.9 * Math.abs(NZ.simplex2(p[0] * 70 - sd, p[2] * 70 + 3)) ** 0.7);
      if (q[1] < lim) q[1] = lim - 0.002 * NZ.simplex2(p[0] * 200 + 4, p[2] * 200);
    }
    return q;
  });
  m.dims = [w, h, d];
  return m;
}

// ───────────────────────────── shape ─────────────────────────────
function makeShape(seed, X = null) {
  const n = E.makeNoise(seed);
  const D = MINE_DIMS;
  const o2 = { octaves: 2 }, o3 = { octaves: 3 }, o4 = { octaves: 4 };
  const ridged = (x, y) => 1 - Math.abs(n.simplex2(x, y));
  // rubble mound under the caved-in roof (elongated toward +x along the gallery)
  const mound = (x, z) => {
    const dx = (x - COLLAPSE.x) / (x > COLLAPSE.x ? 0.56 : 0.42), dz = (z - COLLAPSE.z) / 0.62;
    const d2 = dx * dx + dz * dz;
    return 0.4 * Math.exp(-d2 * 1.6) * (1 + 0.18 * n.fbm2(x * 6 + 3, z * 6, o2));
  };
  const trackBed = (x, z) => Math.max(sm(0.2, 0.13, Math.abs(z - TRACK_Z)), sm(0.18, 0.12, Math.abs(x - ADIT.x)) * sm(-0.28, -0.36, z));
  const floor = (x, z) => {
    let f = D.floor + 0.016 * n.fbm2(x * 1.8, z * 1.8, o3) + 0.005 * n.fbm2(x * 9, z * 9, o2);
    f = mix(f, D.floor - 0.006 + 0.0025 * n.fbm2(x * 14, z * 14, o2), trackBed(x, z));
    f += 0.05 * sm(-0.42, -0.62, z) * (0.6 + 0.4 * n.fbm2(x * 4, 2.2, o2));   // talus along the back wall
    f += 0.035 * sm(0.75, 1.15, z) * (0.5 + 0.5 * n.fbm2(x * 3, 5.1, o2));     // a little rise toward the open front
    f += mound(x, z);
    return f;
  };
  const cavity = (x, z) => Math.exp(-(((x - COLLAPSE.x) / 0.5) ** 2) - (((z - COLLAPSE.z) / 0.56) ** 2));
  const ceil = (x, z) => {
    let c = D.ceil + 0.03 * n.fbm2(x * 2.2 + 11, z * 2.2 - 2, o4) + 0.012 * (ridged(x * 9 - 3, z * 9) - 0.5);
    c += 0.38 * cavity(x, z) * (1 + 0.25 * n.fbm2(x * 5, z * 5 + 9, o3));
    return c;
  };
  const top = (x, z) => D.top - 0.02 + 0.014 * n.fbm2(x * 2.6, z * 2.6 + 7, o4) + 0.006 * (ridged(x * 11, z * 11) - 0.5);
  // the back wall: blasted rock face at WALL_Z, a recess for the adit; returns z for (x, y)
  const aditD = (x, y) => {   // signed distance to the adit opening outline (negative inside)
    const hw = ADIT.w / 2, yb = D.floor + ADIT.h - hw * 0.7;
    const ax = Math.abs(x - ADIT.x);
    let d = y < yb ? ax - hw : Math.hypot(ax, (y - yb) / 0.7) - hw;
    d += 0.012 * n.fbm2(x * 30, y * 30, o2);
    return d;
  };
  const aditMask = (x, y) => sm(0.012, -0.02, aditD(x, y));
  const grooves = [];
  { const R = rng(seed + 5); for (let i = 0; i < 16; i++) grooves.push({ x: R.r(-1.0, 1.0), s: R.s() * 0.12, y0: D.floor + R.r(0.05, 0.4), y1: D.floor + R.r(0.6, 1.05) }); }
  const wallZ = (x, y) => {
    // extended mode (scenes/mine-extended.js): past the old ends the blasted relief ramps back in
    const fade = X && X.wallFade ? X.wallFade(x) : sm(1.15, 0.97, Math.abs(x));
    let d = 0.04 * n.fbm2(x * 2.6 + 2, y * 2.6, o4) + 0.018 * (ridged(x * 8, y * 8 + 1) - 0.5) + 0.006 * n.fbm2(x * 30, y * 30, o2);
    // drill-hole half barrels left by the blasting (shallow vertical grooves)
    for (const g of grooves) {
      const gx = g.x + (y - g.y0) * g.s;
      d -= 0.006 * Math.exp(-(((x - gx) / 0.008) ** 2)) * sm(g.y0, g.y0 + 0.04, y) * sm(g.y1, g.y1 - 0.04, y);
    }
    const a = aditMask(x, y);
    return WALL_Z + d * fade * (1 - a) - ADIT.depth * a;
  };
  // gold-bearing quartz veins (3D, so the cut faces show them too): 0..1 quartz band, gold speck density
  const vein = (x, y, z) => {
    // masks first: most of the rock carries no vein, so skip the band noise there
    const m1 = sm(0.0, 0.3, n.fbm3(x * 0.7 - 5, y * 0.7, z * 0.7 + 2, o2));
    const m2 = sm(0.2, 0.45, n.fbm3(x * 0.9 + 9, y * 0.9, z * 0.9, o2)) * 0.6;
    if (m1 <= 0 && m2 <= 0) return 0;
    const w = 0.022 + 0.014 * n.value3(x * 6, y * 6, z * 6);
    const q1 = m1 > 0 ? sm(w, 0, Math.abs(n.fbm3(x * 1.05 + 3, y * 1.5 + 0.4 * x, z * 1.05, o3) - 0.08)) * m1 : 0;
    const q2 = m2 > 0 ? sm(w * 0.5, 0, Math.abs(n.fbm3(x * 1.7 - 7, y * 1.1, z * 1.7 + 4, o2) + 0.1)) * m2 : 0;
    return Math.max(q1, q2);
  };
  const speck = (x, y, z) => cl((n.value3(x * 160, y * 160, z * 160) - 0.45) * 4);
  // open sides: sky light only reaches near the open faces
  const open = (x, z) => Math.max(sm(0.4, 1.15, z), sm(0.75, 1.15, Math.abs(x)) * sm(WALL_Z - 0.1, WALL_Z + 0.3, z));
  return { floor, ceil, top, wallZ, aditMask, aditD, vein, speck, mound, cavity, open, trackBed, noise: n };
}

function buildGrid(N) {
  const { slab } = MINE_DIMS;
  const hw = slab.width / 2, hd = slab.depth / 2, r = slab.radius;
  const dx = slab.width / N, dz = slab.depth / N;
  const gx = [], gz = [], gj = [];
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
    const [x, z] = rrProject(-hw + i * dx, -hd + j * dz, hw, hd, r); gx.push(x); gz.push(z); gj.push(j);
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
  return { gx, gz, gj, ring, I, hw, hd, r, dx, N };
}

function surface(G, H, colorFn, facing, e) {
  const P = [], N = [], U = [], C = [];
  for (let k = 0; k < G.gx.length; k++) {
    const x = G.gx[k], z = G.gz[k], y = H(x, z);
    const gxv = (H(x + e, z) - H(x - e, z)) / (2 * e), gzv = (H(x, z + e) - H(x, z - e)) / (2 * e);
    const nrm = facing > 0 ? V.norm([-gxv, 1, -gzv]) : V.norm([gxv, -1, gzv]);
    P.push(x, y, z); N.push(...nrm); U.push(0, 0);
    C.push(...colorFn(x, z, y, nrm));
  }
  const I = G.I.slice();
  orient(P, I, () => [0, facing, 0]);
  return rawMesh(P, N, U, C, I);
}

// ───────────────────────────── rock block: floor, ceiling, top, back wall, cut sides ─────────────────────────────
function buildBlock(shape, pal, X = null) {
  const D = MINE_DIMS, G = X ? X.grid(shape) : buildGrid(D.n), nz = shape.noise;
  const c = (k) => E.color(pal[k]);
  const rockC = c('rock'), rockL = c('rockLight'), ironC = c('iron'), quartzC = c('quartz'), goldC = c('gold');
  const floorC = c('floor'), dustC = c('dust'), ballC = c('ballast'), sootC = c('soot'), cutC = c('cut');
  const topC = c('top'), lichC = c('lichen'), grassC = c('grass');
  const e = G.dx * 0.7;
  // rock body colour at any point (strata, iron staining, veins with gold specks)
  const rockAt = (x, y, z, fresh = 0, specks = true) => {
    const strata = 0.5 + 0.5 * Math.sin(y * 38 + 2.5 * nz.fbm2(x * 1.5, z * 1.5, { octaves: 2 }));
    let col = mix3(rockC, rockL, 0.25 * strata + 0.35 * cl(nz.fbm3(x * 3, y * 3, z * 3, { octaves: 3 }) + 0.3) + fresh * 0.25);
    col = mix3(col, ironC, 0.4 * cl(nz.fbm3(x * 2.2 + 5, y * 2.6, z * 2.2, { octaves: 3 }) * 2.2 - 0.45));
    const v = shape.vein(x, y, z);
    if (v > 0.01) {
      col = mix3(col, quartzC, v * 0.6);
      if (specks) col = mix3(col, goldC, shape.speck(x, y, z) * v * 0.9);
    }
    return col;
  };
  const floorCol = (x, z, y) => {
    const inRock = sm(WALL_Z + 0.02, WALL_Z - 0.06, z);
    const tb = shape.trackBed(x, z);
    const md = cl(shape.mound(x, z) / 0.12);
    let col = mix3(floorC, dustC, cl(0.2 + 0.55 * nz.fbm2(x * 4 + 1, z * 4, { octaves: 4 })));
    // gravel speckle (two scales), darker rock grit, ballast under the track, wheel ruts of trodden dust
    const g = nz.value2(x * 140, z * 140), g2 = nz.value2(x * 47 + 3, z * 47);
    col = mix3(col, ballC, tb * (0.65 + 0.25 * g));
    col = mul3(col, 1 + 0.16 * g + 0.1 * g2);
    col = mix3(col, rockC, 0.5 * cl((nz.value2(x * 90 + 7, z * 90) - 0.35) * 2.5));
    col = mix3(col, dustC, 0.3 * sm(0.04, 0.0, Math.abs(Math.abs(z - 0.55) - 0.05)) * sm(-0.6, -0.2, x));
    // fresh broken rock on the rubble mound
    if (md > 0.01) col = mix3(col, rockAt(x, y, z, 1), md * 0.8);
    // damp dark patches and drips
    col = mul3(col, 1 - 0.25 * sm(0.35, 0.7, nz.fbm2(x * 3 - 7, z * 3 + 2, { octaves: 3 })));
    // inside the adit and behind the wall: dark
    const ao = 1 - 0.55 * inRock - 0.25 * sm(-0.3, -0.58, z) * (1 - inRock);
    return mul3(col, ao * (0.75 + 0.25 * shape.open(x, z)));
  };
  const ceilCol = (x, z, y) => {
    let col = rockAt(x, y, z, 0.2 * shape.cavity(x, z));
    // lantern soot above the hanging lamp and along the gallery crown
    const soot = 0.5 * Math.exp(-((x - 0.1) ** 2 + (z - 0.17) ** 2) / 0.05) + 0.25 * sm(0.3, 0.0, Math.abs(z - TRACK_Z));
    col = mix3(col, sootC, cl(soot));
    return mul3(col, 0.7 + 0.3 * shape.open(x, z));
  };
  const topCol = (x, z, y, nrm) => {
    let col = mix3(topC, c('rockLight'), 0.3 * cl(nz.fbm2(x * 7, z * 7, { octaves: 3 }) + 0.3));
    const gr = cl((nz.fbm2(x * 2.4 + 4, z * 2.4, { octaves: 3 }) - 0.05) * 2.4) * cl((nrm[1] - 0.93) / 0.05);
    col = mix3(col, grassC, gr * 0.8);
    col = mix3(col, lichC, 0.6 * cl((nz.value2(x * 60, z * 60) - 0.55) * 3));
    return mul3(col, 1 + 0.06 * nz.value2(x * 25, z * 25));
  };
  const floorM = surface(G, shape.floor, floorCol, 1, e);
  const ceilM = surface(G, shape.ceil, ceilCol, -1, e);
  const topM = X ? null : surface(G, shape.top, topCol, 1, e);   // extended: no ground on top, no cut faces

  // back wall: grid over x and v (floor -> ceiling), z from shape.wallZ
  const hw = G.hw;
  const wallGrid = (xa, xb, NX, NY, edgeA = true, edgeB = true) => {
  const WP = [], WN = [], WU = [], WC = [], WI = [];
  for (let j = 0; j <= NY; j++) for (let i = 0; i <= NX; i++) {
    const x = xa + ((xb - xa) * i) / NX, v = j / NY;
    const edge = (i === 0 && edgeA) || (i === NX && edgeB);
    const f = shape.floor(x, WALL_Z), cc = shape.ceil(x, WALL_Z);
    const y = edge ? f + (cc - f) * v : (f - 0.035) + (cc - f + 0.07) * v;
    const z = shape.wallZ(x, y);
    const a = shape.aditMask(x, y);
    WP.push(x, y, z); WN.push(0, 0, 1); WU.push(0, 0);
    let col = rockAt(x, y, z, 0.35);
    // fresh pale scars where slabs spalled off, dark wet seep streaks running down
    col = mul3(col, 1 - 0.3 * sm(0.4, 0.75, nz.fbm2(x * 10, y * 2.2 + 3, { octaves: 2 })) * (1 - a));
    // the adit throat fades to black
    const deep = cl((WALL_Z - z) / ADIT.depth);
    col = mul3(col, 1 - 0.92 * sm(0.15, 0.9, deep));
    col = mul3(col, 0.82 + 0.18 * sm(-0.9, -1.15, -Math.abs(x)));
    WC.push(...col);
  }
  for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
    const q = j * (NX + 1) + i; WI.push(q, q + 1, q + NX + 2, q, q + NX + 2, q + NX + 1);
  }
  orient(WP, WI, () => [0, 0, 1]);
  const wall = rawMesh(WP, WN, WU, WC, WI);
  E.computeNormals(wall);
  return wall;
  };
  const wall = wallGrid(-hw, hw, 280, 170);
  // extended: the same wall continues past both old ends (same row count and column spacing; the end columns match)
  const wallExt = X && X.wallRanges ? X.wallRanges.map(([xa, xb, n, ea, eb]) => wallGrid(xa, xb, n, 170, ea, eb)) : [];
  if (X) return { floor: floorM, ceil: ceilM, top: null, wall, wallExt, skirt: null, rockAt };

  // cut sides: lower strip (0..floor), gap (floor..ceiling, only where the block is solid rock behind the wall), upper (ceiling..top)
  const SP = [], SN = [], SU = [], SC = [], SI = [];
  const R = G.ring.length, RL = 14, GR = 44, RU = 30, ROWS = RL, CS = RL + 1 + GR + RU;
  for (let k = 0; k < R; k++) {
    const q = G.ring[k], x = G.gx[q], z = G.gz[q], nrm = rrNormal(x, z, G.hw, G.hd, G.r);
    const f = shape.floor(x, z), cc = shape.ceil(x, z), T = shape.top(x, z);
    const ys = [];
    for (let j = 0; j <= RL; j++) ys.push(f * (j / RL));
    for (let j = 1; j <= GR; j++) ys.push(f + (cc - f) * (j / GR));
    for (let j = 1; j <= RU; j++) ys.push(cc + (T - cc) * (j / RU));
    const fC = floorCol(x, z, f), tC = topCol(x, z, T, [0, 1, 0]), cC = ceilCol(x, z, cc);
    for (const y of ys) {
      // sawn face: bedding planes, blocky joints and a few darker beds, iron-stained in places
      let col = mix3(rockAt(x, y, z, 0.1, false), cutC, 0.5);
      const bedK = 0.5 + 0.5 * Math.sin(y * 21 + 1.6 * nz.fbm2((x + z) * 1.3, y * 0.7, { octaves: 2 }));
      col = mul3(col, (0.8 + 0.22 * y / T) * (0.9 + 0.16 * bedK) * (1 + 0.07 * nz.fbm2((x + z) * 9, y * 14, { octaves: 2 })));
      col = mul3(col, 1 - 0.25 * sm(0.75, 0.95, Math.abs(nz.simplex2((x - z) * 3.5 + 7, y * 2.1))));
      if (y <= f + 1e-6) col = mix3(col, fC, sm(0.03, 0.0, f - y));
      else if (y >= cc - 1e-6) {
        col = mix3(col, tC, sm(0.02, 0.0, T - y));
        col = mix3(col, cC, sm(0.03, 0.0, y - cc));
      }
      SP.push(x, y, z); SN.push(...nrm); SU.push(0, 0); SC.push(...col);
    }
  }
  for (let k = 0; k < R; k++) {
    const k1 = (k + 1) % R;
    const solid = G.gj[G.ring[k]] <= D.wallRow && G.gj[G.ring[k1]] <= D.wallRow;
    const a = k * CS, b = k1 * CS;
    for (let j = 0; j < CS - 1; j++) {
      if (!solid && j >= ROWS && j < ROWS + GR) continue;
      SI.push(a + j, a + j + 1, b + j + 1, a + j, b + j + 1, b + j);
    }
  }
  orient(SP, SI, (a, b, cc) => [SN[a * 3] + SN[b * 3] + SN[cc * 3], 0, SN[a * 3 + 2] + SN[b * 3 + 2] + SN[cc * 3 + 2]]);
  const capStart = SP.length / 3, capI = [], capC = mul3(cutC, 0.5);
  SP.push(0, 0, 0); SN.push(0, -1, 0); SU.push(0, 0); SC.push(...capC);
  for (let k = 0; k < R; k++) { const q = G.ring[k]; SP.push(G.gx[q], 0, G.gz[q]); SN.push(0, -1, 0); SU.push(0, 0); SC.push(...capC); }
  for (let k = 0; k < R; k++) capI.push(capStart, capStart + 1 + k, capStart + 1 + ((k + 1) % R));
  orient(SP, capI, () => [0, -1, 0]);
  SI.push(...capI);
  const skirt = rawMesh(SP, SN, SU, SC, SI);
  return { floor: floorM, ceil: ceilM, top: topM, wall, skirt, rockAt };
}

// ───────────────────────────── rock chunks ─────────────────────────────
/** Angular blasted rock: low icosphere, displaced, then cut by a few random planes (flat fresh fracture faces). */
function chunkMesh(r, R, sharp = true) {
  const sd = R() * 100;
  const cuts = [];
  for (let k = 0; k < 4; k++) { const d = V.norm([R.s(), R.s() * 0.7, R.s()]); cuts.push([d, R.r(0.55, 0.85)]); }
  const s = [R.r(0.85, 1.3), R.r(0.5, 0.85), R.r(0.85, 1.2)];
  const m = E.icosphere({ radius: 1, detail: 1, flat: sharp, displace: (v) => 0.22 * NZ.simplex3(v[0] * 1.6 + sd, v[1] * 1.6, v[2] * 1.6) });
  const Q = m.positions;
  for (let i = 0; i < Q.length; i += 3) {
    let p = [Q[i], Q[i + 1], Q[i + 2]];
    for (const [d, k] of cuts) { const t = V.dot(p, d); if (t > k) p = V.sub(p, V.scale(d, t - k)); }
    Q[i] = p[0] * r * s[0]; Q[i + 1] = p[1] * r * s[1]; Q[i + 2] = p[2] * r * s[2];
  }
  if (sharp) {
    // flat normals per triangle (icosphere flat output is unindexed: every 3 verts are one face)
    const N = m.normals;
    for (let t = 0; t < m.indices.length; t += 3) {
      const a = m.indices[t] * 3, b = m.indices[t + 1] * 3, c = m.indices[t + 2] * 3;
      const g = V.norm(V.cross([Q[b] - Q[a], Q[b + 1] - Q[a + 1], Q[b + 2] - Q[a + 2]], [Q[c] - Q[a], Q[c + 1] - Q[a + 1], Q[c + 2] - Q[a + 2]]));
      for (const v of [a, b, c]) { N[v] = g[0]; N[v + 1] = g[1]; N[v + 2] = g[2]; }
    }
    orient(Q, m.indices, (a) => [N[a * 3], N[a * 3 + 1], N[a * 3 + 2]]);
  } else E.computeNormals(m);
  m.bounds = E.computeBounds(Q);
  m.half = s[1] * r;
  return m;
}

// ───────────────────────────── rails (swept profile) ─────────────────────────────
const RAIL_PROFILE = [[-0.015, 0], [0.015, 0], [0.015, 0.0035], [0.0028, 0.007], [0.0028, 0.0185], [0.0072, 0.0205], [0.0072, 0.027],
  [-0.0072, 0.027], [-0.0072, 0.0205], [-0.0028, 0.0185], [-0.0028, 0.007], [-0.015, 0.0035]];
/** Sweep a closed 2D profile [[s, u]] along a 3D polyline. Flat across each profile edge, smooth along the path. */
function sweep(path, profile, paint, caps = true) {
  const P = [], N = [], U = [], C = [], I = [];
  const np = profile.length, ne = np;
  const frames = path.map((p, i) => {
    const a = path[Math.max(0, i - 1)], b = path[Math.min(path.length - 1, i + 1)];
    const T = V.norm(V.sub(b, a));
    const S = V.norm(V.cross([0, 1, 0], T));
    const Up = V.cross(T, S);
    return { T, S, Up };
  });
  // edge normals in profile space (outward for a CCW profile)
  let area = 0; for (let i = 0; i < np; i++) { const a = profile[i], b = profile[(i + 1) % np]; area += a[0] * b[1] - b[0] * a[1]; }
  const sg = area > 0 ? 1 : -1;
  const en = profile.map((a, i) => { const b = profile[(i + 1) % np], d = [b[0] - a[0], b[1] - a[1]], l = Math.hypot(d[0], d[1]); return [sg * d[1] / l, -sg * d[0] / l]; });
  path.forEach((p, i) => {
    const { S, Up } = frames[i];
    for (let e = 0; e < ne; e++) for (const k of [e, (e + 1) % np]) {
      const [s, u] = profile[k];
      const q = V.add(p, V.add(V.scale(S, s), V.scale(Up, u)));
      const nn = V.norm(V.add(V.scale(S, en[e][0]), V.scale(Up, en[e][1])));
      P.push(...q); N.push(...nn); U.push(i / (path.length - 1), u); C.push(...paint(q, nn, u, i / (path.length - 1)));
    }
  });
  const rs = ne * 2;
  for (let i = 0; i < path.length - 1; i++) for (let e = 0; e < ne; e++) {
    const a = i * rs + e * 2, b = a + rs;
    I.push(a, a + 1, b + 1, a, b + 1, b);
  }
  if (caps) {
    const tri = E.triangulate(sg > 0 ? profile : profile.slice().reverse());
    for (const [i, dir] of [[0, -1], [path.length - 1, 1]]) {
      const { T, S, Up } = frames[i], b0 = P.length / 3;
      const pts = sg > 0 ? profile : profile.slice().reverse();
      for (const [s, u] of pts) { const q = V.add(path[i], V.add(V.scale(S, s), V.scale(Up, u))); P.push(...q); N.push(...V.scale(T, dir)); U.push(0, u); C.push(...paint(q, V.scale(T, dir), u, i / (path.length - 1), true)); }
      for (let t = 0; t < tri.length; t += 3) I.push(b0 + tri[t], b0 + tri[t + 1], b0 + tri[t + 2]);
    }
  }
  orient(P, I, (a, b, c) => [N[a * 3] + N[b * 3] + N[c * 3], N[a * 3 + 1] + N[b * 3 + 1] + N[c * 3 + 1], N[a * 3 + 2] + N[b * 3 + 2] + N[c * 3 + 2]]);
  return rawMesh(P, N, U, C, I);
}

// ───────────────────────────── painters ─────────────────────────────
function makePainters(pal) {
  const c = (k) => E.color(pal[k]);
  const wA = c('woodA'), wB = c('woodB'), wG = c('woodGrey'), dust = c('dust');
  const rust = c('rust'), rustD = c('rustDark'), steel = c('steel'), paint = c('paint');
  /** wood: grain streaks along the local length, darker end grain, grey weathering, damp rot low down, dust on top faces. */
  const wood = (mesh, o = {}) => (p, n, i) => {
    const q = mesh.local ? [mesh.local[i * 3], mesh.local[i * 3 + 1], mesh.local[i * 3 + 2]] : p;
    const sd = (o.seed ?? 0) * 3.1;
    const g1 = NZ.simplex3(q[0] * 95 + sd, q[1] * 2.6, q[2] * 95);
    const g2 = NZ.simplex3(q[0] * 300 + sd, q[1] * 7, q[2] * 300 - sd);
    let col = mix3(wA, wB, cl(0.45 + 0.3 * g1 + 0.18 * g2 + (o.tone ?? 0)));
    col = mix3(col, wG, cl((o.grey ?? 0.25) + 0.2 * NZ.simplex3(q[0] * 8 + sd, q[1] * 1.5, q[2] * 8)));
    // knots
    const kn = NZ.simplex3(q[0] * 30 + sd * 2, q[1] * 9, q[2] * 30);
    col = mul3(col, 1 - 0.35 * sm(0.72, 0.9, kn));
    const dims = mesh.dims || [1, 1, 1];
    const endGrain = Math.abs(q[1]) > dims[1] / 2 - 0.003 ? 1 : 0;
    col = mul3(col, 1 - 0.3 * endGrain);
    // damp / rot toward the floor, mould specks
    col = mul3(col, 1 - 0.4 * sm(MINE_DIMS.floor + 0.2, MINE_DIMS.floor, p[1]));
    col = mix3(col, [0.42, 0.42, 0.38], 0.5 * cl((NZ.value3(p[0] * 90, p[1] * 90, p[2] * 90) - 0.7) * 4) * (o.mould ?? 0.5));
    // dust settled on upward faces
    col = mix3(col, dust, cl(n[1] - 0.5) * 0.55);
    return col;
  };
  /** rusted riveted steel: old paint remnants, rust blooms, run-down streaks, dust on top surfaces. */
  const rusty = (o = {}) => (p, n) => {
    const sd = (o.seed ?? 0) * 5.7;
    const blotch = NZ.fbm3(p[0] * 18 + sd, p[1] * 18, p[2] * 18, { octaves: 3 });
    const streak = NZ.simplex3(p[0] * 60 + sd, p[1] * 4, p[2] * 60);
    let col = mix3(paint, steel, 0.3 + 0.3 * NZ.simplex3(p[0] * 7, p[1] * 7 + sd, p[2] * 7));
    col = mix3(col, rust, cl(blotch * 1.8 + 0.45 + (o.rust ?? 0)));
    col = mix3(col, rustD, cl(streak * 1.4 - 0.1) * 0.6);
    col = mul3(col, 0.85 + 0.3 * NZ.value3(p[0] * 220, p[1] * 220, p[2] * 220));
    col = mix3(col, dust, cl(n[1] - 0.55) * 0.5 * (o.dust ?? 1));
    return col;
  };
  return { wood, rusty };
}

// ───────────────────────────── timber sets, lagging, collapse ─────────────────────────────
function buildTimber(shape, pal, seed) {
  const R = rng(seed + 31);
  const B = new Batch();
  const { wood } = makePainters(pal);
  const D = MINE_DIMS;
  const put = (mesh, M, o = {}) => B.add(mesh, M, wood(mesh, o));
  let sd = 1;
  const post = (x, z, y0, y1, o = {}) => {
    const h = y1 - y0, w = o.w ?? 0.074;
    const m = timberMesh(w, h, w * R.r(0.95, 1.08), { seed: sd++, brkTop: o.brkTop, brkBot: o.brkBot });
    const lean = o.lean ?? [R.s() * 0.02, 0];
    const M = M4.multiply(M4.translation([x, (y0 + y1) / 2, z]), M4.multiply(M4.rotX(lean[0]), M4.multiply(M4.rotZ(lean[1]), M4.rotY(R.s() * 0.06))));
    put(m, M, { seed: sd, tone: R.s() * 0.1, grey: 0.2 + 0.2 * R() });
    return m;
  };
  const beamAlong = (a, b, w, hgt, o = {}) => {   // timber from point a to b (local Y along a->b), 'up' keeps faces level
    const L = V.len(V.sub(b, a));
    const m = timberMesh(w, L, hgt, { seed: sd++, brkTop: o.brkTop, brkBot: o.brkBot, checks: o.checks });
    const Y = V.norm(V.sub(b, a));
    let X = V.cross(Y, [0, 1, 0]); if (V.len(X) < 1e-3) X = [1, 0, 0]; X = V.norm(X);
    let Z = V.cross(X, Y);
    if (o.roll) { const cr = Math.cos(o.roll), sr = Math.sin(o.roll); const X2 = V.add(V.scale(X, cr), V.scale(Z, sr)); Z = V.cross(X2, Y); X = X2; }
    put(m, basis(X, Y, Z, V.scale(V.add(a, b), 0.5)), { seed: sd, tone: o.tone ?? R.s() * 0.1, grey: o.grey ?? 0.25 + 0.2 * R() });
    return m;
  };
  const capTop = CAP_Y + 0.085;
  const fy = (x, z) => shape.floor(x, z);
  SETS.forEach((x, si) => {
    const zb = POST_Z[0], zf = POST_Z[1];
    if (si === 0) {
      // caved-in set: back post cracked but standing, front post snapped, cap dropped onto the rubble
      post(x + 0.01, zb, fy(x, zb) - 0.03, CAP_Y, { lean: [0.03, -0.04] });
      post(x - 0.02, zf, fy(x, zf) - 0.03, fy(x, zf) + 0.34, { brkTop: 0.07, lean: [-0.05, 0.03] });
      // upper part of the front post lying on the pile
      beamAlong([x + 0.12, fy(x + 0.12, zf + 0.16) + 0.03, zf + 0.16], [x - 0.12, fy(x - 0.12, zf - 0.1) + 0.14, zf - 0.1], 0.07, 0.07, { brkBot: 0.06, roll: 0.4 });
      // the cap: back end still near the back post head, front end down in the rubble
      beamAlong([x + 0.03, CAP_Y - 0.06, zb - 0.07], [x + 0.08, fy(x + 0.08, zf + 0.12) + 0.05, zf + 0.12], 0.082, 0.085, { roll: 0.25, checks: 3 });
      return;
    }
    if (si === 1) {
      // cracked, sagging cap held up by an emergency prop; front post leaning out
      post(x, zb, fy(x, zb) - 0.03, CAP_Y, { lean: [0.02, 0.01] });
      post(x - 0.01, zf + 0.01, fy(x, zf) - 0.03, CAP_Y - 0.02, { lean: [-0.06, 0.02] });
      const mid = (zb + zf) / 2 - 0.04, sag = 0.055;
      beamAlong([x, CAP_Y + 0.0425, zb - 0.08], [x, CAP_Y + 0.0425 - sag, mid], 0.082, 0.085, { brkTop: 0.05, checks: 2 });
      beamAlong([x, CAP_Y + 0.0425 - sag + 0.004, mid + 0.004], [x, CAP_Y + 0.0425 - 0.02, zf + 0.1], 0.082, 0.085, { brkBot: 0.05, checks: 2 });
      // prop: a round-ish timber wedged under the break
      beamAlong([x + 0.05, fy(x + 0.05, mid + 0.06) - 0.02, mid + 0.06], [x + 0.005, CAP_Y - sag - 0.002, mid], 0.05, 0.05, { grey: 0.1, tone: 0.15 });
      return;
    }
    post(x, zb, fy(x, zb) - 0.03, CAP_Y, {});
    post(x, zf, fy(x, zf) - 0.03, CAP_Y, {});
    beamAlong([x, CAP_Y + 0.0425, zb - 0.085], [x, CAP_Y + 0.0425, zf + 0.09], 0.084, 0.085, { checks: 3 });
  });
  // lagging boards on the caps between sets (some missing, a few broken and hanging)
  for (let s = 1; s < SETS.length - 1; s++) {
    const x0 = SETS[s] - 0.03, x1 = SETS[s + 1] + 0.03;
    for (let z = POST_Z[0] - 0.05; z < POST_Z[1] + 0.06; z += 0.074) {
      if (R() < 0.18) continue;
      const y = capTop + 0.008 + (s === 1 ? -0.04 * Math.exp(-((z - (-0.15)) ** 2) / 0.03) * sm(SETS[2], SETS[1], x0 + 0.1) : 0);
      const dz = R.s() * 0.008;
      if (s === 1 && R() < 0.3) {
        // a board broken through: one end on the cap, the other hanging down
        beamAlong([x1 - 0.02, y, z + dz], [x0 + 0.12, y - 0.2, z + dz + R.s() * 0.03], 0.064, 0.014, { brkBot: 0.03, roll: Math.PI / 2 });
        continue;
      }
      beamAlong([x0, y, z + dz], [x1, y + R.s() * 0.004, z + dz + R.s() * 0.01], 0.064, 0.014, { roll: Math.PI / 2, grey: 0.35 + 0.2 * R() });
    }
  }
  // wedges / cribbing blocks jammed between the boards and the rock
  for (let s = 2; s < SETS.length; s++) for (const z of [-0.3, 0.05]) {
    const x = SETS[s] + R.s() * 0.08, top = shape.ceil(x, z), y0 = capTop + 0.02;
    if (top - y0 < 0.02) continue;
    const m = timberMesh(0.05, Math.min(0.08, top - y0 + 0.02), 0.07, { seed: sd++, checks: 0 });
    put(m, M4.multiply(M4.translation([x, y0 + (top - y0) / 2, z]), M4.rotY(R.s())), { seed: sd, grey: 0.3 });
  }
  // back lagging: horizontal boards behind the back posts (not across the adit bay)
  for (let s = 0; s < SETS.length - 1; s++) {
    if (s === 2) continue;
    const x0 = SETS[s] - 0.02, x1 = SETS[s + 1] + 0.02;
    const nB = s === 0 ? 3 : 9;
    for (let k = 0; k < nB; k++) {
      if (R() < 0.22) continue;
      const y = D.floor + 0.06 + k * 0.072 + (s === 0 ? 0.25 : 0);
      const z = POST_Z[0] - 0.045;
      if (s === 3 && k === 6) {   // one board fallen, leaning against the posts
        beamAlong([x0 + 0.05, fy(x0 + 0.05, z + 0.12) + 0.01, z + 0.12], [x1 - 0.06, y - 0.1, z + 0.01], 0.066, 0.014, { roll: 0.2 });
        continue;
      }
      beamAlong([x0, y, z], [x1, y + R.s() * 0.008, z], 0.066, 0.014, { roll: 0, grey: 0.3 + 0.2 * R() });
    }
  }
  // adit set: two posts and a cap at the mouth, a second set in the dark further in
  for (const [zz, k] of [[WALL_Z - 0.03, 1], [WALL_Z - 0.26, 0.7]]) {
    const hw = ADIT.w / 2 - 0.045, ytop = D.floor + ADIT.h - 0.1;
    post(ADIT.x - hw, zz, fy(ADIT.x - hw, zz) - 0.03, ytop, { w: 0.062 });
    post(ADIT.x + hw, zz, fy(ADIT.x + hw, zz) - 0.03, ytop, { w: 0.062 });
    beamAlong([ADIT.x - hw - 0.06, ytop + 0.035, zz], [ADIT.x + hw + 0.06, ytop + 0.035, zz], 0.066, 0.07, { roll: Math.PI / 2, tone: -0.1 * k });
  }
  // collapse debris: broken boards and a split timber sticking out of the rubble
  for (let k = 0; k < 9; k++) {
    const x = COLLAPSE.x + R.s() * 0.25 + 0.08, z = COLLAPSE.z + R.s() * 0.38;
    const y = fy(x, z);
    const a = R() * Math.PI * 2, L = R.r(0.12, 0.3), tilt = R.r(0.1, 0.7);
    const d = [Math.cos(a) * Math.cos(tilt), Math.sin(tilt), Math.sin(a) * Math.cos(tilt)];
    const p0 = [x - d[0] * L * 0.3, y - 0.02, z - d[2] * L * 0.3];
    beamAlong(p0, V.add(p0, V.scale(d, L)), R() < 0.5 ? 0.066 : 0.05, R() < 0.5 ? 0.014 : 0.05, { brkTop: 0.04, brkBot: R() < 0.5 ? 0.03 : 0, roll: R() * 3, grey: 0.4 });
  }
  return B.mesh();
}

function buildRubble(shape, pal, seed, rockAt) {
  const R = rng(seed + 77);
  const B = new Batch();
  const D = MINE_DIMS;
  const dustC = E.color(pal.dust);
  const paint = (k) => (p, n) => {
    let col = rockAt(p[0] * 1.3 + k, p[1], p[2] * 1.3, 0.8);
    col = mix3(col, dustC, cl(n[1] - 0.3) * 0.45);
    return mul3(col, 0.85 + 0.25 * NZ.value3(p[0] * 120, p[1] * 120, p[2] * 120));
  };
  const place = (x, z, r, sink = 0.35, tiltK = 0.6) => {
    const m = chunkMesh(r, R);
    const y = shape.floor(x, z) + m.half * (1 - sink * 2);
    const M = M4.multiply(M4.translation([x, y, z]), M4.multiply(M4.rotY(R() * 6.28), M4.multiply(M4.rotX(R.s() * tiltK), M4.rotZ(R.s() * tiltK))));
    B.add(m, M, paint(R() * 10));
  };
  // the cave-in pile: big roof slabs in the middle, smaller pieces spilling along the gallery
  for (let k = 0; k < 340; k++) {
    const a = R() * Math.PI * 2, rr = Math.sqrt(R());
    const x = COLLAPSE.x + Math.cos(a) * rr * (Math.cos(a) > 0 ? 0.62 : 0.3), z = COLLAPSE.z + Math.sin(a) * rr * 0.6;
    if (Math.abs(x) > 1.08 || z < WALL_Z + 0.04 || z > 1.05) continue;
    const big = 1 - rr;
    place(x, z, 0.014 + 0.06 * big * big * R() + 0.012 * R(), 0.3, 0.9);
  }
  // scattered spalls along the walls and on the gallery floor
  for (let k = 0; k < 420; k++) {
    const x = R.r(-1.05, 1.08), z = R() < 0.45 ? WALL_Z + R.r(0.03, 0.14) : R.r(-0.4, 1.05);
    if (Math.abs(z - TRACK_Z) < 0.16 && R() < 0.8) continue;
    place(x, z, 0.005 + 0.02 * R() * R() * R(), 0.4);
  }
  // inside the adit
  for (let k = 0; k < 22; k++) place(ADIT.x + R.s() * 0.13, WALL_Z - R.r(0.04, 0.38), 0.008 + 0.015 * R(), 0.4);
  return B.mesh();
}

// ───────────────────────────── track ─────────────────────────────
function buildTrack(shape, pal, seed) {
  const R = rng(seed + 13);
  const { wood } = makePainters(pal);
  const rustC = E.color(pal.rust), rustD = E.color(pal.rustDark), steelC = E.color('#5C5652');
  const railPaint = (sd) => (q, n, u, s, cap) => {
    const head = u > 0.025 && n[1] > 0.6 ? 1 : 0;
    let col = mix3(rustC, rustD, cl(0.5 + 0.8 * NZ.simplex3(q[0] * 40 + sd, q[1] * 40, q[2] * 40)));
    col = mul3(col, 0.8 + 0.35 * NZ.value3(q[0] * 300, q[1] * 300, q[2] * 300));
    if (cap) col = mix3(col, steelC, 0.5);
    return mix3(col, steelC, head * cl(0.6 + 0.6 * NZ.simplex2(q[0] * 25 + sd, q[2] * 25)));
  };
  const rails = new Batch();
  const ties = new Batch();
  const line = (x0, x1, fn, step = 0.008) => {
    const pts = [];
    const n = Math.max(2, Math.ceil((x1 - x0) / step));
    for (let i = 0; i <= n; i++) { const x = x0 + (x1 - x0) * i / n; pts.push(fn(x)); }
    return pts;
  };
  const zb = TRACK_Z - GAUGE / 2, zf = TRACK_Z + GAUGE / 2;
  const y = RAIL_TOP - RAIL_H;
  const buck = (x) => { const t = cl((x - 0.5) / 0.4); return Math.sin(Math.PI * t) ** 2; };
  // back rail: continuous, buckled sideways (and up a little) around x = 0.7
  // front rail A: buried under the rubble; B: ripped from its sleepers and kinked upward at the left end;
  // C: past a misaligned joint. Adit stub: comes out of the dark and stops at a buffer beam.
  rails.add(sweep(line(-0.98, 1.135, (x) => [x, y + 0.016 * buck(x), zb + 0.05 * buck(x)]), RAIL_PROFILE, railPaint(1)));
  rails.add(sweep(line(-0.98, -0.5, (x) => [x, y - 0.002, zf]), RAIL_PROFILE, railPaint(2)));
  rails.add(sweep(line(-0.47, 0.79, (x) => { const k = sm(-0.2, -0.47, x); return [x, y + 0.14 * k * k, zf + 0.018 * k]; }), RAIL_PROFILE, railPaint(3)));
  rails.add(sweep(line(0.805, 1.135, (x) => [x, y + 0.004, zf + 0.014 + (x - 0.805) * 0.02]), RAIL_PROFILE, railPaint(4)));
  for (const s of [-1, 1]) rails.add(sweep(line(-1.0, -0.36, (zz) => [ADIT.x + s * GAUGE / 2, y, zz]), RAIL_PROFILE, railPaint(5 + s)));

  // sleepers: missing ones in the buckled stretch, one broken in two, a few skewed or sunk
  let sd = 300;
  const tie = (x, z, yaw, along = 'x', o = {}) => {
    const len = o.len ?? 0.3;
    const m = timberMesh(0.046, len, 0.024, { seed: sd++, checks: 1, brkTop: o.brkTop, brkBot: o.brkBot });
    const yy = shape.floor(x, z) + 0.004 + (o.dy ?? 0);
    const rot = along === 'x' ? M4.multiply(M4.rotY(yaw), M4.rotX(Math.PI / 2)) : M4.multiply(M4.rotY(Math.PI / 2 + yaw), M4.rotX(Math.PI / 2));
    ties.add(m, M4.multiply(M4.translation([x, yy, z]), M4.multiply(rot, M4.rotY(o.roll ?? 0))), wood(m, { seed: sd, grey: 0.15, tone: -0.15, mould: 0.8 }));
  };
  for (let x = -0.95, i = 0; x < 1.11; x += 0.088, i++) {
    const xx = x + R.s() * 0.008;
    if (xx > 0.58 && xx < 0.84) continue;                      // ripped out
    if (Math.abs(xx - 0.42) < 0.044) {                         // broken in two
      tie(xx - 0.005, TRACK_Z - 0.08, 0.12, 'x', { len: 0.15, brkTop: 0.03 });
      tie(xx + 0.02, TRACK_Z + 0.09, -0.2, 'x', { len: 0.13, brkBot: 0.03, dy: 0.003 });
      continue;
    }
    tie(xx, TRACK_Z + R.s() * 0.01, R.s() * (R() < 0.2 ? 0.14 : 0.03), 'x', { dy: R() < 0.15 ? -0.006 : 0 });
  }
  // two loose sleepers dragged aside
  tie(0.72, 0.36, 0.5, 'x', { dy: 0.002 });
  tie(0.95, 0.5, -0.3, 'x', { len: 0.2, brkTop: 0.04 });
  for (let zz = -0.98; zz < -0.36; zz += 0.09) tie(ADIT.x + R.s() * 0.005, zz, R.s() * 0.03, 'z');
  // buffer beam at the end of the adit stub
  const bm = timberMesh(0.06, 0.32, 0.06, { seed: sd++ });
  ties.add(bm, M4.multiply(M4.translation([ADIT.x, SLEEPER_TOP + 0.03, -0.34]), M4.rotZ(Math.PI / 2)), wood(bm, { seed: 9, grey: 0.3 }));
  return { rails: rails.mesh(), ties: ties.mesh() };
}

// ───────────────────────────── ore cart ─────────────────────────────
/** Rounded-rectangle loop (half sizes a, b, corner radius rc), M points with outward normals. */
function rrLoop(a, b, rc, M) {
  const segs = [];
  const ca = a - rc, cb = b - rc;
  const per = 4 * (2 * ca + 2 * cb) / 2 + 2 * Math.PI * rc;
  const out = [];
  for (let i = 0; i < M; i++) {
    let s = (i / M) * per;
    // walk: right side (x = a), corner, top (z = b), corner, left, corner, bottom, corner
    const parts = [[2 * cb, 'R'], [Math.PI * rc / 2, 'c0'], [2 * ca, 'T'], [Math.PI * rc / 2, 'c1'], [2 * cb, 'L'], [Math.PI * rc / 2, 'c2'], [2 * ca, 'B'], [Math.PI * rc / 2, 'c3']];
    for (const [len, k] of parts) {
      if (s > len) { s -= len; continue; }
      let x, z, nx, nz;
      if (k === 'R') { x = a; z = -cb + s; nx = 1; nz = 0; }
      else if (k === 'T') { x = ca - s; z = b; nx = 0; nz = 1; }
      else if (k === 'L') { x = -a; z = cb - s; nx = -1; nz = 0; }
      else if (k === 'B') { x = -ca + s; z = -b; nx = 0; nz = -1; }
      else {
        const ci = +k[1], ang = s / rc + ci * Math.PI / 2;
        const cx = [ca, -ca, -ca, ca][ci], cz = [cb, cb, -cb, -cb][ci];
        nx = Math.cos(ang); nz = Math.sin(ang); x = cx + nx * rc; z = cz + nz * rc;
      }
      out.push([x, z, nx, nz]);
      break;
    }
  }
  segs.length = 0;
  return out;
}

/** The cart in local space: origin at rail-top centre, length along x. Returns { body, iron, inner } meshes. */
function buildCart(seed, pal, opts = {}) {
  const R = rng(seed);
  const { rusty } = makePainters(pal);
  const M = 120;
  const y0 = 0.1, y1 = 0.33, t = 0.008;
  const half0 = [0.2, 0.13], half1 = [0.232, 0.155], rc = 0.03;
  const loopAt = (k, inset) => rrLoop(mix(half0[0], half1[0], k) - inset, mix(half0[1], half1[1], k) - inset, rc - inset * 0.8, M);
  const P = [], Nn = [], U = [], C = [], I = [];
  const rows = [];
  const dent = (x, y, z) => {
    let d = 0;
    for (const [dx, dy, dz, r, a] of opts.dents || []) d += a * Math.exp(-((x - dx) ** 2 + (y - dy) ** 2 + (z - dz) ** 2) / (r * r));
    return d + 0.0015 * NZ.simplex3(x * 30 + seed, y * 30, z * 30);
  };
  // straps: vertical bands (raised 3 mm) at four x positions, and a band below the rim
  const strap = (x, y) => Math.max(...[-0.12, 0.12].map((sx) => sm(0.016, 0.011, Math.abs(x - sx))), sm(0.012, 0.008, Math.abs(y - (y1 - 0.03))));
  const ring = (y, inset, sign) => {
    const k = (y - y0) / (y1 - y0), lp = loopAt(k, inset), row = P.length / 3;
    for (const [x, z, nx, nz] of lp) {
      const st = sign > 0 ? strap(x, y) * 0.003 : 0;
      const d = dent(x, y, z) * sign;
      const px = x + nx * (st - d), pz = z + nz * (st - d);
      P.push(px, y, pz); Nn.push(nx * sign, 0, nz * sign); U.push(0, y); C.push(1, 1, 1);
    }
    rows.push(row);
    return row;
  };
  const link = (r0, r1) => { for (let i = 0; i < M; i++) { const i1 = (i + 1) % M; I.push(r0 + i, r0 + i1, r1 + i1, r0 + i, r1 + i1, r1 + i); } };
  // outer wall bottom -> top
  const outer = [];
  for (let j = 0; j <= 30; j++) outer.push(ring(y0 + (y1 - y0) * j / 30, 0, 1));
  for (let j = 0; j < 30; j++) link(outer[j], outer[j + 1]);
  // rolled rim bead: half circle from outer top to inner top
  const bead = [outer[30]];
  for (let j = 1; j <= 6; j++) {
    const a = (j / 6) * Math.PI, row = P.length / 3;
    const lp = loopAt(1, t * 0.5 - Math.cos(a) * t * 0.9);
    for (const [x, z, nx, nz] of lp) { P.push(x + nx * 0.0, y1 + Math.sin(a) * 0.007, z); Nn.push(nx * Math.cos(a), Math.sin(a), nz * Math.cos(a)); U.push(0, y1); C.push(1, 1, 1); }
    bead.push(row);
  }
  for (let j = 0; j < 6; j++) link(bead[j], bead[j + 1]);
  // inner wall top -> bottom
  const inner = [bead[6]];
  for (let j = 1; j <= 26; j++) inner.push(ring(y1 - (y1 - y0 - t) * j / 26, t, -1));
  for (let j = 0; j < 26; j++) link(inner[j], inner[j + 1]);
  // floors: outer bottom (down) and inner floor (up) as fans
  for (const [row, yy, ny] of [[outer[0], y0, -1], [inner[26], y0 + t, 1]]) {
    const c0 = P.length / 3;
    P.push(0, yy, 0); Nn.push(0, ny, 0); U.push(0, yy); C.push(1, 1, 1);
    for (let i = 0; i < M; i++) I.push(c0, row + i, row + (i + 1) % M);
  }
  orient(P, I, (a, b, c) => [Nn[a * 3] + Nn[b * 3] + Nn[c * 3], Nn[a * 3 + 1] + Nn[b * 3 + 1] + Nn[c * 3 + 1], Nn[a * 3 + 2] + Nn[b * 3 + 2] + Nn[c * 3 + 2]]);
  const tub = rawMesh(P, Nn, U, C, I);
  E.computeNormals(tub);
  const bodyPaint = rusty({ seed, rust: opts.rust ?? 0 });
  const innerC = E.color('#2C211B');
  E.paintMesh(tub, (p, n) => {
    let col = bodyPaint(p, n);
    // inside: darker, scraped
    const r = Math.max(Math.abs(p[0]) / half1[0], Math.abs(p[2]) / half1[1]);
    if (r < 0.985 - (p[1] - y0) * 0.1 && p[1] < y1 - 0.002) col = mix3(col, innerC, 0.55);
    // rust running down from the rim and the strap rivets
    col = mix3(col, E.color(pal.rust), 0.4 * sm(y1 - 0.12, y1 - 0.02, p[1]) * cl(NZ.simplex2(p[0] * 70 + p[2] * 70, p[1] * 3) + 0.2));
    return col;
  });

  // iron: chassis rails, axles, wheels, axle boxes, rivets, couplers
  const iron = new Batch();
  const ironPaint = (p, n) => mix3(rusty({ seed: seed + 9, rust: 0.2 })(p, n), E.color('#2A2724'), 0.35);
  const box = (w, h, d, at, rot = M4.identity()) => { const m = latticeBox(w, h, d, 0.003, [2, 2, 2]); iron.add(m, M4.multiply(M4.translation(at), rot), ironPaint); };
  for (const z of [-0.07, 0.07]) box(0.44, 0.03, 0.022, [0, 0.085, z]);
  for (const x of [-0.13, 0.13]) {
    box(0.03, 0.026, 0.25, [x, 0.073, 0]);
    const ax = E.lathe([[0, -0.12], [0.009, -0.12], [0.009, 0.12], [0, 0.12]], { segments: 14 });
    iron.add(ax, M4.multiply(M4.translation([x, 0.05, 0]), M4.rotX(Math.PI / 2)), ironPaint);
    for (const s of [-1, 1]) {
      // flanged wheel: tread, flange on the inner side, dished web, hub
      const prof = [[0, -0.012], [0.016, -0.012], [0.017, -0.016], [0.024, -0.016], [0.026, -0.006], [0.04, -0.008], [0.044, -0.012], [0.05, -0.012],
        [0.05, -0.012], [0.05, 0.008], [0.05, 0.008], [0.06, 0.009], [0.061, 0.012], [0.06, 0.014], [0.046, 0.014], [0.04, 0.01], [0.026, 0.008], [0.02, 0.014], [0.016, 0.014], [0, 0.014]];
      const wh = E.lathe(prof.map(([r, yy]) => [r, yy]), { segments: 40 });
      // flange (y > 0 in lathe space) must face the cart centre: s = +1 wheel sits at +z, flange toward -z
      const rot = s > 0 ? M4.rotX(-Math.PI / 2) : M4.rotX(Math.PI / 2);
      iron.add(wh, M4.multiply(M4.translation([x, 0.05, s * GAUGE / 2 + s * 0.004]), rot), ironPaint);
      box(0.05, 0.036, 0.022, [x, 0.075, s * 0.105]);
    }
  }
  // rivets along the straps and the rim band
  const riv = E.icosphere({ radius: 0.0045, detail: 1 });
  for (const sx of [-0.12, 0.12]) for (const zs of [-1, 1]) for (let k = 0; k < 4; k++) {
    const yy = y0 + 0.03 + k * 0.055, kk = (yy - y0) / (y1 - y0), hz = mix(half0[1], half1[1], kk) + 0.003;
    iron.add(riv, M4.translation([sx, yy, zs * hz]), ironPaint);
  }
  for (const xs of [-1, 1]) for (const zz of [-0.07, 0, 0.07]) {
    const yy = y1 - 0.03, hx = half1[0] - 0.004 + 0.003;
    iron.add(riv, M4.translation([xs * hx, yy, zz]), ironPaint);
  }
  // couplers: a bar and a link at each end
  for (const s of [-1, 1]) {
    box(0.07, 0.018, 0.03, [s * 0.255, 0.085, 0]);
    const lk = E.loft([[0, 0, 0], [0.025, 0, 0.012], [0.05, 0, 0], [0.025, 0, -0.012]], { radius: 0.0035, radialSegments: 8, segments: 24, closed: true });
    iron.add(lk, M4.multiply(M4.translation([s * 0.29, 0.085, 0]), M4.multiply(M4.rotY(s > 0 ? 0 : Math.PI), M4.rotX(0.6 * R.s()))), ironPaint);
  }
  return { tub, iron: iron.mesh(), y0, y1, half0, half1 };
}

function ingotMesh() {
  const m = E.roundedBox({ width: 0.095, height: 0.026, depth: 0.04, radius: 0.004, segments: 3, inner: 3 });
  const P = m.positions;
  for (let i = 0; i < P.length; i += 3) {
    const k = mix(1, 0.84, cl((P[i + 1] + 0.013) / 0.026));   // trapezoid: narrower top
    P[i] *= k; P[i + 2] *= k;
    P[i + 1] += 0.013;                                      // origin at the bottom face
  }
  E.computeNormals(m);
  m.bounds = E.computeBounds(P);
  return m;
}

// ───────────────────────────── tools, lanterns, drums, skeleton ─────────────────────────────
function buildTools(pal, seed, shape) {
  const R = rng(seed + 55);
  const { wood, rusty } = makePainters(pal);
  const woodB = new Batch(), ironB = new Batch(), bladeB = new Batch();
  const ironPaint = (p, n) => mix3(rusty({ seed: 3, rust: 0.1 })(p, n), E.color('#2B2826'), 0.4);
  const handleMesh = (L, r0, r1) => {
    const m = E.loft([[0, 0, 0], [0.002, L * 0.5, 0.001], [0, L, 0]], { radius: (u) => mix(r0, r1, u) * (1 + 0.12 * sm(0.75, 1, u)), radialSegments: 12, segments: 40 });
    m.dims = [r0 * 2, L, r0 * 2];
    m.local = m.positions.slice();
    for (let i = 0; i < m.local.length; i += 3) m.local[i + 1] -= L / 2;
    return m;
  };
  const pick = (M) => {
    const h = handleMesh(0.34, 0.0075, 0.0095);
    woodB.add(h, M, wood(h, { seed: 41, grey: 0.15, tone: 0.15, mould: 0 }));
    const head = E.loft([[-0.13, 0.3, 0], [-0.065, 0.33, 0], [0, 0.338, 0], [0.065, 0.33, 0], [0.13, 0.3, 0]], {
      radius: (u) => 0.0025 + 0.011 * Math.pow(1 - Math.abs(2 * u - 1), 0.7), radialSegments: 10, segments: 40 });
    ironB.add(head, M, ironPaint);
    const eye = E.lathe([[0.012, -0.022], [0.016, -0.02], [0.016, 0.02], [0.012, 0.022]], { segments: 14 });
    ironB.add(eye, M4.multiply(M, M4.translation([0, 0.334, 0])), ironPaint);
  };
  const shovel = (M) => {
    const h = handleMesh(0.36, 0.0075, 0.0075);
    woodB.add(h, M4.multiply(M, M4.translation([0, 0.0, 0])), wood(h, { seed: 42, grey: 0.25, tone: 0.1, mould: 0 }));
    // D grip
    const g = E.loft([[-0.03, 0.36, 0], [-0.03, 0.42, 0], [0, 0.432, 0], [0.03, 0.42, 0], [0.03, 0.36, 0]], { radius: 0.005, radialSegments: 8, segments: 30 });
    woodB.add(g, M, wood(g, { seed: 43 }));
    // socket and dished blade (double-sided), pointed tip
    const sock = E.lathe([[0.0085, 0.0], [0.011, -0.002], [0.013, -0.05], [0.0085, -0.05]], { segments: 14 });
    ironB.add(sock, M, ironPaint);
    const P = [], Nn = [], U = [], C = [], I = [], NU = 14, NV = 18;
    for (let j = 0; j <= NV; j++) for (let i = 0; i <= NU; i++) {
      const v = j / NV, u = i / NU * 2 - 1;
      const wv = 0.06 * (v < 0.7 ? 1 - 0.1 * v : Math.sqrt(Math.max(0, 1 - ((v - 0.7) / 0.32) ** 2)) * 0.93 + 0.0);
      const x = u * Math.max(wv, 0.004), yy = -0.045 - v * 0.19, z = 0.016 * u * u - 0.006 * v + 0.002 * NZ.simplex2(u * 4, v * 4);
      P.push(x, yy, z); Nn.push(0, 0, 1); U.push(u, v); C.push(1, 1, 1);
    }
    for (let j = 0; j < NV; j++) for (let i = 0; i < NU; i++) { const q = j * (NU + 1) + i; I.push(q, q + 1, q + NU + 2, q, q + NU + 2, q + NU + 1); }
    const bl = rawMesh(P, Nn, U, C, I);
    E.computeNormals(bl);
    bladeB.add(bl, M, (p, n) => mix3(ironPaint(p, n), E.color('#4A4643'), 0.3));
  };
  const fy = (x, z) => shape.floor(x, z);
  // pick leaning on the front post of set 3, another lying on the ballast by the gold cart
  pick(M4.multiply(M4.translation([0.535, fy(0.535, 0.31) - 0.005, 0.31]), M4.multiply(M4.rotZ(-0.32), M4.rotY(0.4))));
  pick(M4.multiply(M4.translation([-0.3, fy(-0.3, 0.12) + 0.012, 0.12]), M4.multiply(M4.rotY(0.9), M4.multiply(M4.rotZ(Math.PI / 2 - 0.03), M4.rotY(0.2)))));
  // shovels: one leaning on the back lagging, one dropped near the tipped cart
  shovel(M4.multiply(M4.translation([0.86, fy(0.86, -0.44) + 0.235, -0.43]), M4.multiply(M4.rotX(-0.3), M4.rotZ(0.12))));
  shovel(M4.multiply(M4.translation([0.08, fy(0.08, 0.8) + 0.012, 0.8]), M4.multiply(M4.rotY(-0.7), M4.multiply(M4.rotZ(Math.PI / 2 - 0.02), M4.rotY(1.5)))));
  return { wood: woodB.mesh(), iron: ironB.mesh(), blades: bladeB.mesh() };
}

/** Hurricane lantern hanging from its bail: origin at the bail top (pivot), extends down ~0.15. */
function lanternMeshes(pal) {
  const metal = new Batch();
  const { rusty } = makePainters(pal);
  const mp = (p, n) => mix3(rusty({ seed: 12, rust: -0.3 })(p, n), E.color('#4A3B2A'), 0.4);
  const S = 1.15;
  const lat = (prof, seg = 28) => E.lathe(prof.map(([r, y]) => [r * S, y * S]), { segments: seg });
  metal.add(lat([[0, -0.03], [0.012, -0.03], [0.016, -0.034], [0.026, -0.043], [0.03, -0.048], [0.03, -0.051], [0.022, -0.052], [0, -0.052]]), null, mp);           // top cap & chimney
  metal.add(lat([[0, -0.108], [0.026, -0.108], [0.034, -0.112], [0.037, -0.12], [0.036, -0.13], [0.031, -0.136], [0, -0.136]]), null, mp);                      // fuel tank
  metal.add(lat([[0.006, -0.1], [0.009, -0.1], [0.009, -0.108], [0.006, -0.108]], 10), null, mp);                                                               // burner
  // guard wires and air tubes
  for (let k = 0; k < 4; k++) {
    const a = k * Math.PI / 2 + 0.4;
    const pts = [[0.026, -0.052], [0.034, -0.07], [0.035, -0.08], [0.034, -0.092], [0.028, -0.106]].map(([r, y]) => [Math.cos(a) * r * S, y * S, Math.sin(a) * r * S]);
    metal.add(E.loft(pts, { radius: 0.0012, radialSegments: 6, segments: 16, caps: false }), null, mp);
  }
  for (const s of [-1, 1]) metal.add(E.loft([[0.03 * s, -0.112, 0], [0.04 * s, -0.09, 0], [0.04 * s, -0.06, 0], [0.028 * s, -0.045, 0]].map(([x, y, z]) => [x * S, y * S, z * S]), { radius: 0.0028, radialSegments: 8, segments: 20 }), null, mp);
  // wire bail from the pivot down to the tube tops
  metal.add(E.loft([[-0.04 * S, -0.06 * S, 0], [-0.03 * S, -0.02, 0], [0, 0, 0], [0.03 * S, -0.02, 0], [0.04 * S, -0.06 * S, 0]], { radius: 0.0013, radialSegments: 6, segments: 30 }), null, mp);
  const globe = lat([[0.016, -0.052], [0.024, -0.058], [0.03, -0.07], [0.031, -0.08], [0.029, -0.092], [0.022, -0.1], [0.018, -0.104]], 32);
  const flame = E.icosphere({ radius: 1, detail: 2 });
  const FP = flame.positions;
  for (let i = 0; i < FP.length; i += 3) { const y = FP[i + 1]; const k = 0.0045 * (1 - 0.55 * cl(y)); FP[i] *= k; FP[i + 2] *= k; FP[i + 1] = -0.092 * S + (y + 1) * 0.008; }
  E.computeNormals(flame); flame.bounds = E.computeBounds(FP);
  return { metal: metal.mesh(), globe, flame, flameY: -0.084 * S };
}

function drumMesh(seed, pal, dents) {
  const prof = [[0, 0.002], [0.1, 0.002], [0.108, 0.0], [0.113, 0.004], [0.114, 0.01], [0.111, 0.014], [0.11, 0.02]];
  for (const yh of [0.108, 0.222]) prof.push([0.11, yh - 0.008], [0.1155, yh - 0.003], [0.1155, yh + 0.003], [0.11, yh + 0.008]);
  prof.push([0.11, 0.31], [0.111, 0.316], [0.114, 0.32], [0.113, 0.326], [0.108, 0.33], [0.1, 0.322], [0.095, 0.32], [0, 0.32]);
  const m = E.lathe(prof, { segments: 64 });
  const P = m.positions;
  for (let i = 0; i < P.length; i += 3) {
    const r = Math.hypot(P[i], P[i + 2]);
    if (r < 0.105) continue;
    const a = Math.atan2(P[i + 2], P[i]), y = P[i + 1];
    let d = 0;
    for (const [da, dy, ra, ry, amp] of dents) {
      let aa = Math.abs(a - da); aa = Math.min(aa, Math.PI * 2 - aa);
      d += amp * Math.exp(-((aa / ra) ** 2) - (((y - dy) / ry) ** 2));
    }
    const k = (r - d) / r;
    P[i] *= k; P[i + 2] *= k;
  }
  E.computeNormals(m);
  const { rusty } = makePainters(pal);
  const base = rusty({ seed, rust: -0.25 });
  const paintC = E.color(seed % 2 ? '#4A2620' : '#2A2522'), band = E.color('#8E8470');
  E.paintMesh(m, (p, n) => {
    let col = mix3(paintC, base(p, n), cl(0.35 + 0.8 * NZ.fbm3(p[0] * 14 + seed, p[1] * 14, p[2] * 14, { octaves: 3 })));
    const a = Math.atan2(p[2], p[0]);
    col = mix3(col, band, sm(0.012, 0.006, Math.abs(p[1] - 0.17)) * sm(0.2, 0.5, Math.cos(a - 0.6)) * 0.6);
    // rust run-off below the hoops and the top chime
    col = mix3(col, E.color(pal.rust), 0.45 * cl(NZ.simplex2(a * 20, p[1] * 3) + 0.1) * (sm(0.26, 0.31, p[1]) + sm(0.21, 0.224, p[1]) * 0.5));
    return col;
  });
  m.bounds = E.computeBounds(P);
  return m;
}

function buildSkeleton(pal, seed) {
  const R = rng(seed + 91);
  const B = new Batch();
  const boneC = E.color(pal.bone), dirtC = E.color('#5B5044'), dustC = E.color(pal.dust);
  const paint = (p, n) => {
    let col = mix3(boneC, dirtC, cl(0.25 + 0.6 * NZ.fbm3(p[0] * 40, p[1] * 40, p[2] * 40, { octaves: 2 })));
    return mix3(col, dustC, cl(n[1] - 0.2) * 0.55);
  };
  const bone = (a, b, r, knob = 1.8) => {
    const mid = V.lerp(a, b, 0.5);
    const m = E.loft([a, V.add(mid, [0, 0.003, 0]), b], { radius: (u) => r * (1 + (knob - 1) * (Math.exp(-u / 0.08) + Math.exp(-(1 - u) / 0.08))) * (1 - 0.15 * Math.sin(Math.PI * u)), radialSegments: 10, segments: 18 });
    B.add(m, null, paint);
  };
  const blob = (p, s, rot = [0, 0, 0], detail = 2) => {
    const m = E.icosphere({ radius: 1, detail, displace: (v) => 0.08 * NZ.simplex3(v[0] * 3 + p[0] * 50, v[1] * 3, v[2] * 3) });
    B.add(m, M4.multiply(M4.trs(p, rot, s), M4.identity()), paint);
  };
  // local frame: origin on the floor at the pelvis, facing +z, back toward -z (against the wall)
  const pel = [0, 0.04, 0];
  // pelvis: two iliac wings and the sacrum
  for (const s of [-1, 1]) blob([s * 0.028, 0.045, -0.004], [0.026, 0.022, 0.012], [0.3, s * 0.5, s * 0.3]);
  blob([0, 0.035, -0.015], [0.016, 0.02, 0.012]);
  // spine: slumped back against the wall, head fallen forward and to the side
  const neck = [0.006, 0.255, -0.07];
  const sp = E.catmullRom([pel, [0, 0.1, -0.035], [0.004, 0.18, -0.065], neck], 18);
  sp.forEach((p, i) => { if (i > 0) blob(p, [0.011 - i * 0.0002, 0.0065, 0.011], [0, i * 0.3, 0], 1); });
  // rib cage: arcs around the thorax
  for (let k = 0; k < 8; k++) {
    const yy = 0.235 - k * 0.017, zc = mix(-0.066, -0.05, k / 8), w = 0.036 + 0.012 * Math.sin(Math.PI * Math.min(1, (k + 1) / 7)), dz = 0.05 + 0.012 * Math.sin(Math.PI * k / 8);
    for (const s of [-1, 1]) {
      const pts = [];
      for (let j = 0; j <= 8; j++) {
        const a = (j / 8) * Math.PI * 0.92;
        pts.push([s * Math.sin(a) * w, yy - 0.02 * Math.sin(a * 0.8) - (k > 5 ? 0.004 * j : 0), zc + (1 - Math.cos(a)) * dz * 0.5]);
      }
      if (k === 6 && s > 0) continue;   // a missing rib
      const m = E.loft(pts, { radius: 0.0022, radialSegments: 6, segments: 20 });
      B.add(m, null, paint);
    }
  }
  bone([0, 0.235, -0.01], [0, 0.18, 0.0], 0.004, 1.2);   // sternum
  // skull: cranium + face, tipped forward onto the chest and to one side
  {
    const m = E.icosphere({ radius: 1, detail: 3 });
    const P = m.positions;
    for (let i = 0; i < P.length; i += 3) {
      let [x, y, z] = [P[i], P[i + 1], P[i + 2]];
      let sx = 0.027, sy = 0.03, sz = 0.034;
      if (y < -0.1 && z > 0) { sx *= 1 - 0.3 * cl(-y); sy *= 1.15; }   // narrower, longer face
      let px = x * sx, py = y * sy, pz = z * sz;
      // eye sockets and nasal opening pressed in
      for (const ex of [-0.011, 0.011]) { const d2 = (px - ex) ** 2 + (py + 0.004) ** 2; if (pz > 0) pz -= 0.009 * Math.exp(-d2 / 0.00005); }
      if (pz > 0) pz -= 0.006 * Math.exp(-((px) ** 2 + (py + 0.017) ** 2 * 2) / 0.00003);
      P[i] = px; P[i + 1] = py; P[i + 2] = pz;
    }
    E.computeNormals(m); m.bounds = E.computeBounds(P);
    const sockC = E.color('#1E1A16');
    const M = M4.multiply(M4.translation([0.018, 0.282, -0.045]), M4.multiply(M4.rotZ(0.35), M4.rotX(0.75)));
    B.add(m, M, (p, n, i) => {
      const lx = P[i * 3], ly = P[i * 3 + 1], lz = P[i * 3 + 2];
      let col = paint(p, n);
      let hole = 0;
      for (const ex of [-0.011, 0.011]) hole = Math.max(hole, Math.exp(-((lx - ex) ** 2 + (ly + 0.004) ** 2) / 0.00004) * (lz > 0.012 ? 1 : 0));
      hole = Math.max(hole, Math.exp(-((lx) ** 2 + (ly + 0.017) ** 2 * 2) / 0.00002) * (lz > 0.015 ? 1 : 0));
      return mix3(col, sockC, cl(hole * 1.4));
    });
    // jaw dropped open
    const jaw = E.loft([[-0.022, 0.258, -0.05], [-0.016, 0.247, -0.025], [0, 0.242, -0.012], [0.016, 0.247, -0.025], [0.022, 0.258, -0.05]], { radius: 0.0035, radialSegments: 8, segments: 24 });
    B.add(jaw, M4.multiply(M4.translation([0.03, 0.03, 0.02]), M4.rotZ(0.3)), paint);
  }
  // arms: left hanging to the floor, right across the lap
  bone([-0.05, 0.235, -0.06], [-0.07, 0.13, -0.035], 0.0042);
  bone([-0.07, 0.13, -0.035], [-0.085, 0.012, 0.02], 0.0034);
  bone([0.05, 0.235, -0.06], [0.07, 0.14, -0.02], 0.0042);
  bone([0.07, 0.14, -0.02], [0.01, 0.07, 0.04], 0.0034);
  for (let k = 0; k < 7; k++) blob([-0.085 + R.s() * 0.015, 0.006, 0.03 + R() * 0.02], [0.005, 0.003, 0.008], [0, R() * 3, 0], 1);   // finger bones in the dust
  // legs: one stretched out, one knee up
  bone([-0.03, 0.04, 0.0], [-0.05, 0.03, 0.17], 0.0055, 1.7);
  bone([-0.05, 0.03, 0.17], [-0.06, 0.015, 0.32], 0.0045, 1.6);
  bone([0.03, 0.04, 0.0], [0.06, 0.15, 0.11], 0.0055, 1.7);
  bone([0.06, 0.15, 0.11], [0.075, 0.015, 0.2], 0.0045, 1.6);
  blob([-0.062, 0.01, 0.34], [0.012, 0.007, 0.03], [0, 0.2, 0], 1);
  blob([0.078, 0.008, 0.225], [0.012, 0.007, 0.03], [0, -0.3, 0.3], 1);
  return B.mesh();
}

// cobweb sheets: corner triangles with sag; uv = (u, v) barycentric along the two anchored edges
function buildWebs(shape) {
  const P = [], Nn = [], U = [], C = [], I = [];
  const web = (c, a, b, sagV, seed) => {
    const S = 14, b0 = P.length / 3, idx = [];
    const nrm = V.norm(V.cross(a, b));
    for (let j = 0; j <= S; j++) { idx.push([]); for (let i = 0; i <= S - j; i++) {
      const u = i / S, v = j / S;
      const sag = 4 * u * v;
      const p = V.add(c, V.add(V.add(V.scale(a, u), V.scale(b, v)), V.scale(sagV, sag)));
      idx[j].push(P.length / 3);
      P.push(...p); Nn.push(...nrm); U.push(u, v); C.push(seed, 0, 0);
    } }
    for (let j = 0; j < S; j++) for (let i = 0; i < S - j; i++) {
      I.push(idx[j][i], idx[j][i + 1], idx[j + 1][i]);
      if (i < S - j - 1) I.push(idx[j][i + 1], idx[j + 1][i + 1], idx[j + 1][i]);
    }
    return b0;
  };
  const D = MINE_DIMS;
  const capB = CAP_Y - 0.001;
  // corners between post tops and caps (in the plane of the set), facing along x
  let s = 0.1;
  for (const [x, z, dir] of [[0.58, POST_Z[1], -1], [0.58, POST_Z[0], 1], [0.1, POST_Z[0], 1], [1.04, POST_Z[1], -1], [-0.38, POST_Z[0], 1]]) {
    const c = [x, capB, z + dir * 0.038];
    web(c, [0, 0, dir * 0.16], [0, -0.17, 0], [0.012, -0.01, dir * 0.01], s); s += 0.13;
  }
  // between a back post and the back lagging, along the gallery (vertical sheet in the corner)
  web([0.58 - 0.038, CAP_Y - 0.002, POST_Z[0] - 0.04], [-0.17, 0, 0], [0, -0.2, 0], [0, -0.01, 0.015], 0.77);
  // adit mouth corners
  const hw = ADIT.w / 2 - 0.045, ytop = D.floor + ADIT.h - 0.1;
  web([ADIT.x - hw + 0.03, ytop, WALL_Z - 0.03], [0.12, 0, 0], [0, -0.13, 0], [0, -0.008, 0.01], 0.41);
  web([ADIT.x + hw - 0.03, ytop, WALL_Z - 0.03], [-0.1, 0, 0], [0, -0.15, 0], [0, -0.008, 0.01], 0.59);
  // over the skeleton: post of set 2 to the back lagging
  web([-0.38 - 0.04, D.floor + 0.55, POST_Z[0] - 0.04], [-0.2, 0.0, 0], [0, -0.22, 0.0], [0.0, -0.02, 0.03], 0.91);
  return rawMesh(P, Nn, U, C, I);
}

// ───────────────────────────── WGSL ─────────────────────────────
const MINE_COMMON_WGSL = /* wgsl */`
// in-scattered light of the scene's local lights at P toward the eye (Henyey-Greenstein, g)
fn mnScatter(P: vec3f, Vd: vec3f, g: f32) -> vec3f {
  let n = i32(F.lightInfo.x);
  var acc = vec3f(0.0);
  for (var i = 0; i < 8; i++) {
    if (i >= n) { break; }
    let Lt = F.lights[i];
    let L = Lt.pr.xyz - P;
    let d = max(length(L), 1e-3);
    let sz = max(Lt.col.w, 0.01);
    let w = llWindow(d, Lt.pr.w);
    let cth = dot(-L / d, Vd);
    let hg = (1.0 - g * g) / pow(max(1.0 + g * g - 2.0 * g * cth, 1e-3), 1.5);
    acc += Lt.col.rgb * w * hg / max(d * d, sz * sz) * 0.08;
  }
  return acc;
}
fn mnHash(n: f32) -> f32 { return fract(sin(n * 12.9898 + 78.233) * 43758.5453); }
`;

const DUST_WGSL = /* wgsl */`
struct MineDust {
  box: vec4f,       // x0, x1, z0, z1 of the gallery air (world)
  yr: vec4f,        // floor y, ceiling y, mote count, grains per fall slot
  misc: vec4f,      // trickle count, 0, 0, 0
  trickle: vec4f,   // trickle source xyz (world), floor y below it
  falls: array<vec4f, 4>,   // fall origin xyz (world, at the ceiling), start time
  fallFloor: vec4f, // floor y below each fall slot
};
@group(1) @binding(0) var<uniform> MD: MineDust;
struct DO {
  @builtin(position) pos: vec4f,
  @location(0) uv: vec2f, @location(1) col: vec3f, @location(2) a: f32, @location(3) kind: f32, @location(4) wp: vec3f,
};
@vertex fn vs_dust(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> DO {
  var cs = array<vec2f, 6>(vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, 1.0));
  let cv = cs[vi];
  let fi = f32(ii);
  let r1 = mnHash(fi * 1.13 + 0.1); let r2 = mnHash(fi * 2.71 + 3.3); let r3 = mnHash(fi * 0.37 + 7.7);
  let r4 = mnHash(fi * 5.19 + 1.9); let r5 = mnHash(fi * 3.07 + 5.1); let r6 = mnHash(fi * 0.91 + 9.4);
  let t = F.camPos.w;
  let nm = MD.yr.z; let nf = MD.yr.w; let nt = MD.misc.x;
  var P = vec3f(0.0, -100.0, 0.0); var size = 0.002; var a = 0.0; var kind = 0.0;
  var col = vec3f(0.62, 0.56, 0.48);
  var axis = vec3f(0.0); var stretch = 1.0;
  if (fi < nm) {
    // dust motes: slow random drift, slowly settling, twinkling as they turn
    let fall = fract(r3 + t * 0.0035 * (0.4 + r4));
    let y = mix(MD.yr.y - 0.05, MD.yr.x + 0.02, fall);
    let drift = vec3f(sin(t * 0.11 * (0.5 + r4) + r5 * 40.0), 0.5 * sin(t * 0.07 * (0.5 + r6) + r1 * 30.0), cos(t * 0.09 * (0.5 + r5) + r2 * 50.0)) * 0.035;
    P = vec3f(mix(MD.box.x, MD.box.y, r1), y, mix(MD.box.z, MD.box.w, r2)) + drift;
    size = 0.0011 + 0.0015 * r6 * r6;
    a = smoothstep(0.0, 0.05, fall) * (1.0 - smoothstep(0.9, 1.0, fall)) * (0.45 + 0.55 * abs(sin(t * (0.6 + r4) + r1 * 30.0)));
    kind = 0.0;
  } else if (fi < nm + nf * 4.0) {
    let k = fi - nm;
    let slot = i32(floor(k / nf));
    let fo = MD.falls[slot];
    let fl = MD.fallFloor[slot];
    let age = t - fo.w;
    if (age > 0.0 && age < 7.0) {
      if (r5 < 0.62) {
        // grit: a staggered shower falling under gravity, bouncing to rest on the floor
        let delay = r1 * r1 * 1.4;
        let tt = age - delay;
        let off = vec2f(cos(r2 * 6.283), sin(r2 * 6.283)) * (0.008 + r3 * 0.06);
        var y = fo.y - 0.02 - 0.85 * tt * tt;
        let landed = y < fl;
        y = max(y, fl + 0.003);
        P = vec3f(fo.x + off.x + 0.01 * sin(tt * 3.0 + r4 * 9.0), y, fo.z + off.y);
        size = 0.0016 + 0.003 * r4 * r4;
        let v = 1.7 * tt;
        axis = vec3f(0.0, 1.0, 0.0);
        stretch = select(1.0 + min(v * 6.0, 5.0), 1.0, landed);
        a = step(0.0, tt) * (1.0 - smoothstep(4.0, 7.0, age));
        col = mix(vec3f(0.33, 0.29, 0.25), vec3f(0.5, 0.45, 0.38), r6);
        kind = 1.0;
      } else {
        // dust cloud: soft puffs sinking slowly and spreading
        let tt = max(age - r1 * 0.7, 0.0);
        let ang = r2 * 6.283;
        let rad = (0.02 + r3 * 0.05) * (1.0 + tt * 1.2);
        P = vec3f(fo.x + cos(ang) * rad, fo.y - 0.03 - (0.05 + 0.3 * r4) * (1.0 - exp(-tt * 0.8)) - tt * 0.02, fo.z + sin(ang) * rad);
        P.y = max(P.y, fl + 0.02);
        size = 0.02 + 0.035 * r6 + tt * 0.015;
        a = 0.3 * smoothstep(0.0, 0.25, tt) * (1.0 - smoothstep(1.5, 6.5, tt)) * step(r1 * 0.7, age);
        col = vec3f(0.55, 0.5, 0.44);
        kind = 2.0;
      }
    }
  } else if (fi < nm + nf * 4.0 + nt) {
    // a thin trickle of grit from the broken roof
    let per = 1.1 + 0.6 * r4;
    let s = fract(r1 + t / per);
    let src = MD.trickle.xyz;
    let fl = MD.trickle.w;
    let H = src.y - fl;
    let y = src.y - s * s * H;
    P = vec3f(src.x + (r2 - 0.5) * 0.012 + s * 0.01, y, src.z + (r3 - 0.5) * 0.012);
    size = 0.001 + 0.0012 * r5;
    axis = vec3f(0.0, 1.0, 0.0); stretch = 1.0 + 5.0 * s;
    a = smoothstep(0.0, 0.05, s) * (1.0 - smoothstep(0.9, 1.0, s)) * step(0.25, mnHash(floor(t / per + r1) * 3.1 + fi));
    col = vec3f(0.42, 0.38, 0.33);
    kind = 1.0;
  }
  let toCam = F.camPos.xyz - P;
  let dist = length(toCam);
  let Vd = toCam / dist;
  var Rt = cross(vec3f(0.0, 1.0, 0.0), Vd);
  if (length(axis) > 0.5) { Rt = axis - Vd * dot(axis, Vd); }
  if (length(Rt) < 1e-4) { Rt = vec3f(1.0, 0.0, 0.0); }
  Rt = normalize(Rt);
  let Up = cross(Vd, Rt);
  let pix = dist * 2.0 / (F.proj[1][1] * F.viewport.y);
  let s0 = size;
  size = max(size, pix * 1.1);
  a *= min(1.0, (s0 / size) * 1.5);
  var q = cv;
  if (length(axis) > 0.5) { q = vec2f(cv.x * stretch, cv.y); }
  var o: DO;
  let wp = P + (Rt * q.x + Up * q.y) * size;
  o.wp = wp; o.uv = cv; o.col = col; o.a = a; o.kind = kind;
  o.pos = F.viewProj * vec4f(wp, 1.0);
  return o;
}
@fragment fn fs_dust(v: DO) -> @location(0) vec4f {
  let k = i32(floor(v.kind + 0.01));
  var a = v.a;
  let r2 = dot(v.uv, v.uv);
  if (k == 2) { a *= exp(-r2 * 2.6) * sat(1.0 - r2); } else { a *= exp(-r2 * 3.0) * sat(1.0 - r2); }
  let Vd = normalize(F.camPos.xyz - v.wp);
  let g = select(0.55, 0.35, k == 2);
  var c = v.col * (mnScatter(v.wp, Vd, g) * select(select(2.4, 0.7, k == 0), 1.6, k == 2) + irradiance(vec3f(0.0, 1.0, 0.0)) * 0.12);
  let sceneD = linDepth(opaqueDepthAt(v.pos.xy));
  let selfD = linDepth(v.pos.z);
  a *= sat((sceneD - selfD) / select(0.01, 0.08, k == 2));
  a = clamp(a, 0.0, 1.0);
  if (a < 0.002) { discard; }
  c = fogMix(c, v.wp);
  return vec4f(c * a, a * select(0.6, 0.9, k == 2));
}
`;

const WEB_WGSL = /* wgsl */`
struct WO {
  @builtin(position) pos: vec4f,
  @location(0) uv: vec2f, @location(1) wp: vec3f, @location(2) seed: f32, @location(3) nrm: vec3f,
};
@vertex fn vs_web(@location(0) p: vec3f, @location(1) n: vec3f, @location(2) uv: vec2f, @location(3) c: vec3f) -> WO {
  var o: WO;
  o.wp = p; o.uv = uv; o.seed = c.x; o.nrm = n;
  o.pos = F.viewProj * vec4f(p, 1.0);
  return o;
}
fn wbLine(d: f32, fw: f32, w: f32) -> f32 { return 1.0 - smoothstep(w, w + fw * 1.4, d); }
@fragment fn fs_web(v: WO) -> @location(0) vec4f {
  let r = v.uv.x + v.uv.y;
  let ang = v.uv.y / max(r, 1e-4);              // 0..1 across the corner
  let K = 6.0 + floor(v.seed * 3.0);
  // radial spokes (slightly wavy)
  let sa = ang * K + 0.15 * sin(r * 9.0 + v.seed * 20.0);
  let d1 = abs(fract(sa) - 0.5) * 2.0;
  let spoke = 1.0 - abs(fract(sa + 0.5) - 0.5) * 2.0;
  let dS = abs(fract(sa + 0.5) - 0.5) * r / K;
  // capture spiral: rings that sag between the spokes
  let rr = r * (16.0 + 4.0 * v.seed) - 0.6 * (1.0 - spoke * spoke) * 0.0 + 0.35 * sin(ang * K * 6.283) * 0.0;
  let sagR = r * (1.0 + 0.06 * (1.0 - cos(fract(sa) * 6.283)));
  let rr2 = sagR * (16.0 + 4.0 * v.seed);
  let dR = abs(fract(rr2) - 0.5) / (16.0 + 4.0 * v.seed);
  let fwS = fwidth(dS); let fwR = fwidth(dR);
  var lines = max(wbLine(dS, fwS, 0.0008), wbLine(dR, fwR, 0.0007) * step(0.08, r));
  // torn holes, dusty clumps, fading free edge
  let cell = floor(vec2f(r * 7.0, ang * 5.0) + vec2f(v.seed * 13.0));
  let torn = step(0.72, mnHash(cell.x * 7.1 + cell.y * 13.7 + v.seed * 91.0));
  lines *= 1.0 - torn * step(0.2, r);
  let clump = smoothstep(0.86, 0.95, mnHash(floor(r * 22.0) * 3.3 + floor(ang * 9.0) * 17.1 + v.seed * 5.0));
  var a = lines * 0.85 * (1.0 - smoothstep(0.8, 1.0, r)) + clump * 0.18 * (1.0 - smoothstep(0.7, 1.0, r)) * lines;
  a += 0.05 * (1.0 - smoothstep(0.5, 1.0, r));   // fine dust caught on the silk
  let Vd = normalize(F.camPos.xyz - v.wp);
  let base = vec3f(0.62, 0.6, 0.56);
  var c = base * (mnScatter(v.wp, Vd, 0.45) * 1.8 + irradiance(vec3f(0.0, 1.0, 0.0)) * 0.18);
  a = clamp(a, 0.0, 0.85);
  if (a < 0.003) { discard; }
  c = fogMix(c, v.wp);
  return vec4f(c * a, a * 0.7);
}
`;

// ───────────────────────────── createMine ─────────────────────────────
/**
 * Build the abandoned-mine diorama into `scene`.
 * opts: palette (partial MINE_PALETTE), seed (3), floor (true), environment (true), autoUpdate (true),
 *       lantern (main lantern intensity multiplier, 1), flicker (1), dust (particle density multiplier, 1),
 *       haze (lantern haze, 0.35), webs (true)
 * Returns { update(t, dt), onPointer(event, viewport) -> false, dispose(), items, lights, ready, dims }.
 */
export function createMine(engine, scene, opts = {}) {
  const pal = { ...MINE_PALETTE, ...(opts.palette || {}) };
  const D = MINE_DIMS, base = D.base, seed = opts.seed ?? 3;
  // opts.extended: hooks from scenes/mine-extended.js (the same mine continuing past the open sides). Off by default;
  // the block is then built exactly as before.
  const X = opts.extended || null;
  const shape = makeShape(seed, X);
  if (X && X.extendShape) X.extendShape(shape);
  const blk = buildBlock(shape, pal, X);
  const items = [], meshes = [];
  const add = (m, mat, tr) => { const it = scene.add(m, mat, tr); items.push(it); if (!meshes.includes(m)) meshes.push(m); return it; };
  const at = (p) => [p[0], p[1] + base, p[2]];
  const T0 = [0, base, 0];
  const R = rng(seed + 1);

  if (opts.environment !== false) scene.setEnvironment(X && X.env ? { ...MINE_ENV, ...X.env } : MINE_ENV);
  if (opts.floor !== false && !X) add(E.plane({ width: 240, depth: 240 }), { color: '#08090B', roughness: 0.95, castShadow: false });
  if (blk.top) add(blk.top, { color: '#FFFFFF', roughness: 0.9 }, { position: T0 });
  if (blk.skirt) add(blk.skirt, { color: '#FFFFFF', roughness: 0.86 }, { position: T0 });
  add(blk.floor, { color: '#FFFFFF', roughness: 0.9, specular: 0.6 }, { position: T0 });
  add(blk.ceil, { color: '#FFFFFF', roughness: 0.78 }, { position: T0 });
  add(blk.wall, { color: '#FFFFFF', roughness: 0.72, clearcoat: 0.08, clearcoatRoughness: 0.35 }, { position: T0 });
  if (blk.wallExt) for (const w of blk.wallExt) add(w, { color: '#FFFFFF', roughness: 0.72, clearcoat: 0.08, clearcoatRoughness: 0.35 }, { position: T0 });

  add(buildTimber(shape, pal, seed), { color: '#FFFFFF', roughness: 0.86, specular: 0.45 }, { position: T0 });
  add(buildRubble(shape, pal, seed, blk.rockAt), { color: '#FFFFFF', roughness: 0.82 }, { position: T0 });
  const track = buildTrack(shape, pal, seed);
  add(track.rails, { color: '#FFFFFF', roughness: 0.55, metal: 0.35 }, { position: T0 });
  add(track.ties, { color: '#FFFFFF', roughness: 0.9, specular: 0.4 }, { position: T0 });

  // gold veins: small native-gold pieces bedded in the quartz, glinting in the lantern light
  {
    const nug = new Batch(), RN = rng(seed + 400);
    const goldPaint = (p) => mul3(E.color('#FFFFFF'), 0.85 + 0.25 * NZ.value3(p[0] * 300, p[1] * 300, p[2] * 300));
    let placed = 0;
    for (let k = 0; k < 9000 && placed < 190; k++) {
      const x = RN.r(-1.08, 1.08), y = RN.r(D.floor + 0.03, D.ceil - 0.05);
      if (shape.aditMask(x, y) > 0.05) continue;
      const z = shape.wallZ(x, y);
      if (shape.vein(x, y, z) < 0.55 || RN() > 0.6) continue;
      const e = 0.004;
      const nrm = V.norm([-(shape.wallZ(x + e, y) - shape.wallZ(x - e, y)) / (2 * e), -(shape.wallZ(x, y + e) - shape.wallZ(x, y - e)) / (2 * e), 1]);
      const r = 0.0035 + 0.007 * RN() * RN();
      const m = chunkMesh(r, RN, true);
      nug.add(m, M4.multiply(axisMatrix([x + nrm[0] * r * 0.1, y, z + nrm[2] * r * 0.1], nrm, RN() * 6), M4.scaling([1, 0.55, 1])), goldPaint);
      placed++;
    }
    // a few on the ceiling where the vein crosses it
    for (let k = 0; k < 3000 && placed < 260; k++) {
      const x = RN.r(-1.05, 1.05), z = RN.r(WALL_Z + 0.02, 1.05), y = shape.ceil(x, z);
      if (shape.vein(x, y, z) < 0.6 || RN() > 0.5) continue;
      const r = 0.003 + 0.006 * RN() * RN();
      nug.add(chunkMesh(r, RN, true), M4.multiply(M4.translation([x, y - r * 0.1, z]), M4.scaling([1, 0.5, 1])), goldPaint);
      placed++;
    }
    if (!nug.empty) add(nug.mesh(), { color: '#E8B54A', metal: 1, roughness: 0.24, specular: 1 }, { position: T0 });
  }

  // ── carts ──
  const goldCartX = 0.1;
  const cartA = buildCart(seed + 2, pal, { dents: [[0.15, 0.22, 0.155, 0.04, 0.006], [-0.2, 0.28, -0.1, 0.05, 0.005]] });
  const cartAM = M4.multiply(M4.translation(at([goldCartX, RAIL_TOP, TRACK_Z])), M4.rotY(0.015));
  add(cartA.tub, { color: '#FFFFFF', roughness: 0.74, metal: 0.18, specular: 0.7 }, { matrix: cartAM });
  add(cartA.iron, { color: '#FFFFFF', roughness: 0.62, metal: 0.35 }, { matrix: cartAM });
  // ore bed in the cart and the ingot stack on top
  const oreB = new Batch(), RO = rng(seed + 600);
  const oreC = [E.color('#2E2A26'), E.color('#4A4038'), E.color('#5E5244'), E.color('#7A6A4A')];
  const orePaint = (p, n) => {
    let col = mix3(oreC[0], oreC[1], cl(0.5 + NZ.simplex3(p[0] * 80, p[1] * 80, p[2] * 80)));
    col = mix3(col, oreC[3], cl((NZ.value3(p[0] * 200, p[1] * 200, p[2] * 200) - 0.55) * 3) * 0.8);
    return mix3(col, E.color(pal.dust), cl(n[1] - 0.4) * 0.3);
  };
  const goldSpecks = [];
  for (let k = 0; k < 120; k++) {
    const lx = RO.s() * (cartA.half0[0] - 0.035), lz = RO.s() * (cartA.half0[1] - 0.03);
    const ly = cartA.y0 + 0.025 + RO() * 0.13;
    const m = chunkMesh(0.012 + 0.016 * RO(), RO);
    oreB.add(m, M4.multiply(cartAM, M4.multiply(M4.translation([lx, ly, lz]), M4.rotY(RO() * 6))), orePaint);
  }
  const ingot = ingotMesh();
  const ingB = new Batch(), RI = rng(seed + 700);
  const ingPaint = () => { const k = 0.9 + 0.18 * RI(); return [k, k * (0.97 + 0.05 * RI()), k * (0.92 + 0.1 * RI())]; };
  const putIngot = (M) => { const c = ingPaint(); ingB.add(ingot, M, () => c); };
  const ly0 = cartA.y0 + 0.172;
  // layer 1: bars along x, 3 x 5
  for (let i = 0; i < 3; i++) for (let j = 0; j < 5; j++) {
    const lx = (i - 1) * 0.105, lz = (j - 2) * 0.047;
    putIngot(M4.multiply(cartAM, M4.multiply(M4.translation([lx + RI.s() * 0.005, ly0 + RI() * 0.004, lz + RI.s() * 0.003]), M4.multiply(M4.rotY(RI.s() * 0.05), M4.rotZ(RI.s() * 0.03)))));
  }
  // layer 2: crosswise
  for (let i = 0; i < 6; i++) for (let j = 0; j < 2; j++) {
    if (i === 0 && j === 1) continue;
    const lx = (i - 2.5) * 0.047, lz = (j - 0.5) * 0.102;
    putIngot(M4.multiply(cartAM, M4.multiply(M4.translation([lx, ly0 + 0.027 + RI() * 0.003, lz + RI.s() * 0.004]), M4.multiply(M4.rotY(Math.PI / 2 + RI.s() * 0.05), M4.rotZ(RI.s() * 0.04)))));
  }
  // layer 3 and a few loose bars on top
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
    if ((i === 2 && j === 0) || (i === 0 && j === 2)) continue;
    putIngot(M4.multiply(cartAM, M4.multiply(M4.translation([(i - 1) * 0.1, ly0 + 0.054, (j - 1) * 0.047]), M4.rotY(RI.s() * 0.06))));
  }
  putIngot(M4.multiply(cartAM, M4.multiply(M4.translation([0.03, ly0 + 0.084, -0.01]), M4.multiply(M4.rotY(0.5), M4.rotZ(0.06)))));
  putIngot(M4.multiply(cartAM, M4.multiply(M4.translation([-0.09, ly0 + 0.08, 0.03]), M4.multiply(M4.rotY(-0.3), M4.rotX(0.35)))));
  // fallen bars on the ballast beside the cart
  for (const [x, z, yaw, roll] of [[goldCartX + 0.2, 0.1, 0.4, 0], [goldCartX + 0.27, 0.14, -0.7, 0], [goldCartX + 0.23, 0.2, 1.3, 0.25]]) {
    const yy = shape.floor(x, z) + 0.002 + (roll ? 0.01 : 0);
    putIngot(M4.multiply(M4.translation(at([x, yy, z])), M4.multiply(M4.rotY(yaw), M4.rotX(roll))));
  }
  // gold: polished metal; a faint warm self-light stands in for the lantern-lit gallery it would mirror (the analytic env is dark navy)
  add(ingB.mesh(), { color: '#F6C24E', metal: 1, roughness: 0.28, specular: 1, clearcoat: 0.3, clearcoatRoughness: 0.1, emissive: '#7A4A0C', emissiveStrength: 0.35 });

  // the tipped cart, lying on its side with its mouth toward the open front, spilled ore fanning out
  const cartB = buildCart(seed + 5, pal, { rust: 0.35, dents: [[0.1, 0.3, 0.155, 0.05, 0.012], [-0.15, 0.2, 0.15, 0.04, 0.008], [0.2, 0.15, -0.1, 0.05, 0.007]] });
  const tipPos = [-0.36, shape.floor(-0.36, 0.6), 0.6];
  const mouth = V.norm([0.45, 0.06, 0.89]);
  const downZ = V.norm([0.05, -1, -0.03]);
  const Xb = V.norm(V.cross(mouth, downZ)), Zb = V.cross(Xb, mouth);
  const cartBM = M4.multiply(M4.translation(at([tipPos[0], tipPos[1] + 0.152, tipPos[2]])), basis(Xb, mouth, Zb, [0, 0, 0]));
  add(cartB.tub, { color: '#FFFFFF', roughness: 0.8, metal: 0.15, specular: 0.6 }, { matrix: cartBM });
  add(cartB.iron, { color: '#FFFFFF', roughness: 0.66, metal: 0.3 }, { matrix: cartBM });
  for (let k = 0; k < 150; k++) {
    // spill: a fan from the mouth, thinning out with distance
    const d = Math.pow(RO(), 1.4) * 0.42, a = RO.s() * (0.25 + d * 1.2);
    const dir = [mouth[0] * Math.cos(a) - mouth[2] * Math.sin(a), 0, mouth[0] * Math.sin(a) + mouth[2] * Math.cos(a)];
    const x = tipPos[0] + mouth[0] * 0.3 + dir[0] * d, z = tipPos[2] + mouth[2] * 0.3 + dir[2] * d;
    const r = (0.01 + 0.018 * RO()) * (1 - d * 0.8);
    const m = chunkMesh(r, RO);
    const pile = 0.03 * Math.exp(-d * 8);
    oreB.add(m, M4.multiply(M4.translation(at([x, shape.floor(x, z) + m.half * 0.4 + pile * RO(), z])), M4.multiply(M4.rotY(RO() * 6), M4.rotX(RO.s() * 0.5))), orePaint);
    if (RO() < 0.12) goldSpecks.push([x, shape.floor(x, z) + m.half * 0.9 + pile, z]);
  }
  // ore left inside the tipped tub
  for (let k = 0; k < 30; k++) {
    const lx = RO.s() * 0.16, lz = 0.06 + RO() * 0.08, ly = 0.12 + RO() * 0.18;
    oreB.add(chunkMesh(0.012 + 0.012 * RO(), RO), M4.multiply(cartBM, M4.translation([lx, ly, lz])), orePaint);
  }
  add(oreB.mesh(), { color: '#FFFFFF', roughness: 0.78, specular: 0.8 });
  // bright gold flecks in the spilled ore
  if (goldSpecks.length) {
    const gB = new Batch(), RG = rng(seed + 810);
    for (const p of goldSpecks) gB.add(chunkMesh(0.004 + 0.004 * RG(), RG), M4.translation(at(p)), () => [1, 1, 1]);
    add(gB.mesh(), { color: '#E8B54A', metal: 1, roughness: 0.25 });
  }

  // ── tools, drums, skeleton ──
  const tools = buildTools(pal, seed, shape);
  add(tools.wood, { color: '#FFFFFF', roughness: 0.7, specular: 0.5 }, { position: T0 });
  add(tools.iron, { color: '#FFFFFF', roughness: 0.55, metal: 0.45 }, { position: T0 });
  add(tools.blades, { color: '#FFFFFF', roughness: 0.55, metal: 0.45, doubleSided: true }, { position: T0 });
  const drums = new Batch();
  const d1 = drumMesh(1, pal, [[0.6, 0.2, 0.35, 0.05, 0.008], [2.4, 0.08, 0.4, 0.04, 0.006]]);
  drums.add(d1, M4.multiply(M4.translation([0.84, shape.floor(0.84, -0.33) - 0.004, -0.33]), M4.rotY(0.3)));
  const d2 = drumMesh(2, pal, [[1.2, 0.15, 0.5, 0.06, 0.012], [4.0, 0.27, 0.3, 0.04, 0.006]]);
  const d2x = 0.95, d2z = 0.72;
  drums.add(d2, M4.multiply(M4.translation([d2x, shape.floor(d2x, d2z) + 0.113, d2z]), M4.multiply(M4.rotY(0.3), M4.rotZ(Math.PI / 2))));
  add(drums.mesh(), { color: '#FFFFFF', roughness: 0.7, metal: 0.15 }, { position: T0 });
  // a dark glossy oil stain under the lying drum
  add(E.icosphere({ radius: 1, detail: 3 }), { color: '#0B0A09', roughness: 0.12, specular: 1, clearcoat: 0.6, castShadow: false },
    { position: at([d2x - 0.12, shape.floor(d2x - 0.12, d2z + 0.1) - 0.0005, d2z + 0.1]), scale: [0.13, 0.0015, 0.09], rotation: [0, 0.5, 0] });
  const skel = buildSkeleton(pal, seed);
  const skx = -0.58, skz = -0.5;
  add(skel, { color: '#FFFFFF', roughness: 0.75, specular: 0.5 }, { position: at([skx, shape.floor(skx, skz) - 0.004, skz]), rotation: [0, 0.25, 0] });

  // ── lanterns ──
  const lant = lanternMeshes(pal);
  const metalMat = { color: '#FFFFFF', roughness: 0.48, metal: 0.55 };
  const globeMat = { color: '#FFF1DC', transmission: 0.85, roughness: 0.12, ior: 1.5, thickness: 0.01, refraction: 0.2, attenuationColor: '#FFD9A8', attenuationDistance: 0.05,
    scatter: 0.6, emissive: '#FFB060', emissiveStrength: 0.9, castShadow: false };
  const flameMat = { color: '#FFFFFF', emissive: '#FFB24A', emissiveStrength: 16, castShadow: false, receiveShadow: false };
  const hangPivot = at([0.1, CAP_Y - 0.004, 0.1]);
  const lanterns = [];
  const mkLantern = (pos, k) => {
    const L = {
      pivot: pos,
      parts: [add(lant.metal, metalMat, { position: pos }), add(lant.globe, { ...globeMat }, { position: pos }), add(lant.flame, { ...flameMat }, { position: pos })],
      th: [0, 0], om: [0, 0], k,
    };
    lanterns.push(L);
    return L;
  };
  const L1 = mkLantern(hangPivot, 1);
  const hook = E.loft([[0, 0.004, 0], [0, -0.008, 0], [0.004, -0.013, 0], [0.007, -0.009, 0]], { radius: 0.0016, radialSegments: 6, segments: 12 });
  add(hook, { color: '#2A2420', roughness: 0.5, metal: 0.6 }, { position: hangPivot });
  const l2x = ADIT.x + 0.1, l2z = WALL_Z + 0.07;
  const L2 = mkLantern(at([l2x, shape.floor(l2x, l2z) + 0.157, l2z]), 0.55);

  const lights = [];
  const lantK = opts.lantern ?? 1, hazeK = opts.haze ?? 0.35;
  const flameOff = [0, lant.flameY, 0];
  const l1 = scene.addLight({ type: 'point', position: V.add(hangPivot, flameOff), color: '#FFB25E', intensity: 1.45 * lantK, radius: 2.1, size: 0.03, haze: hazeK, hazeRadius: 0.4 });
  const l2 = scene.addLight({ type: 'point', position: V.add(L2.pivot, flameOff), color: '#FF9F4A', intensity: 0.45 * lantK, radius: 1.3, size: 0.03, haze: hazeK * 0.7, hazeRadius: 0.25 });
  // warm bounce off the gold stack and the lit floor (no haze), and a faint cool spill through the open front
  const l3 = scene.addLight({ type: 'point', position: at([goldCartX + 0.12, RAIL_TOP + 0.62, TRACK_Z + 0.3]), color: '#FFC870', intensity: 0.22 * lantK, radius: 0.9, size: 0.12 });
  // dim cool fill in the caved-in end (bounce of the sky light from the open side)
  const l4 = scene.addLight({ type: 'point', position: at([-0.62, D.floor + 0.55, -0.05]), color: '#A9B8D2', intensity: 0.16, radius: 1.1, size: 0.2 });
  lights.push(l1, l2, l3, l4);
  L1.light = l1; L2.light = l2;
  const baseI = [l1.intensity, l2.intensity, l3.intensity];
  // extended: the same generators past the old cube (timber sets, track, rubble, carts, …) and its own lanterns
  if (X && X.decor) {
    const ext = X.decor(shape, pal, seed, { buildTimber, buildTrack, buildCart, chunkMesh, timberMesh, makePainters, sweep, RAIL_PROFILE, Batch, rng, rockAt: blk.rockAt });
    for (const [m, mat, tr] of ext.meshes) add(m, mat, tr || { position: T0 });
    for (const lp of ext.lanterns || []) {
      const L = mkLantern(at(lp.pos), lp.k ?? 0.8);
      L.light = scene.addLight({ type: 'point', position: V.add(L.pivot, flameOff), color: '#FFAA55', intensity: (lp.i ?? 1.0) * lantK, radius: lp.radius ?? 1.8, size: 0.03, haze: hazeK * 0.8, hazeRadius: 0.3 });
      L.baseI = L.light.intensity;
      lights.push(L.light);
    }
    for (const f of ext.fill || []) { if (scene.lights.length < 8) lights.push(scene.addLight(f)); }
  }

  // ── GPU: dust particles + cobwebs (transparent hook) ──
  const dev = engine.device;
  const ownBuffers = [];
  const dK = opts.dust ?? 1;
  const nMotes = Math.round(1500 * dK), nFall = Math.round(320 * dK), nTrickle = Math.round(90 * dK);
  const pTotal = nMotes + nFall * 4 + nTrickle;
  const DU = new Float32Array(4 * 4 + 16 + 4);
  const falls = [[0, 0, 0, -100], [0, 0, 0, -100], [0, 0, 0, -100], [0, 0, 0, -100]], fallFloor = [0, 0, 0, 0];
  const trick = [COLLAPSE.x + 0.36, shape.ceil(COLLAPSE.x + 0.36, -0.02) - 0.01, -0.02];
  const writeDU = () => {
    DU.set([-0.62, 0.98, WALL_Z + 0.06, 0.5], 0);
    DU.set([base + D.floor, base + D.ceil - 0.06, nMotes, nFall], 4);
    DU.set([nTrickle, 0, 0, 0], 8);
    DU.set([trick[0], base + trick[1], trick[2], base + shape.floor(trick[0], trick[2])], 12);
    falls.forEach((f, i) => DU.set(f, 16 + i * 4));
    DU.set(fallFloor, 32);
    dev.queue.writeBuffer(dU, 0, DU);
  };
  const dU = dev.createBuffer({ label: 'mine-dust', size: DU.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  ownBuffers.push(dU);
  writeDU();
  const S = GPUShaderStage;
  const dLayout = dev.createBindGroupLayout({ label: 'mine-dust', entries: [{ binding: 0, visibility: S.VERTEX | S.FRAGMENT, buffer: { type: 'uniform' } }] });
  const dBG = dev.createBindGroup({ layout: dLayout, entries: [{ binding: 0, resource: { buffer: dU } }] });
  const webMesh = opts.webs === false ? null : buildWebs(shape);
  const webWorld = webMesh ? E.transformMesh(webMesh, M4.translation(T0)) : null;
  if (webWorld) { webWorld.colors.set(webMesh.colors); meshes.push(webWorld); }

  let dustPipe = null, webPipe = null, disposed = false;
  const report = (m) => { E.gpuErrors.push('mine: ' + m); console.error('[mine] ' + m); };
  const compile = async (label, code) => {
    const mod = dev.createShaderModule({ label, code });
    const info = await mod.getCompilationInfo();
    let bad = false;
    for (const m of info.messages) { const s = `${label} wgsl ${m.type} L${m.lineNum}:${m.linePos} ${m.message}`; if (m.type === 'error') { bad = true; report(s); } else console.warn('[mine] ' + s); }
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
  const blendPM = { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' }, alpha: { srcFactor: 'zero', dstFactor: 'one', operation: 'add' } };
  const jobs = [];
  jobs.push((async () => {
    const mod = await compile('mine-dust', E.WGSL.frame + E.WGSL.trans + MINE_COMMON_WGSL + DUST_WGSL);
    if (!mod) return false;
    dustPipe = await makePipe('mine-dust', {
      layout: dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.frame, dLayout, engine.layouts.trans] }),
      vertex: { module: mod, entryPoint: 'vs_dust', buffers: [] },
      fragment: { module: mod, entryPoint: 'fs_dust', targets: [{ format: engine.formats.color, blend: blendPM }] },
      primitive: { cullMode: 'none' },
      depthStencil: { format: engine.formats.depth, depthWriteEnabled: false, depthCompare: 'less' },
      multisample: { count: engine.formats.sampleCount },
    });
    if (!disposed) scene.changed();
    return !!dustPipe;
  })());
  if (webWorld) jobs.push((async () => {
    const mod = await compile('mine-webs', E.WGSL.frame + E.WGSL.trans + MINE_COMMON_WGSL + WEB_WGSL);
    if (!mod) return false;
    webPipe = await makePipe('mine-webs', {
      layout: dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.frame, engine.layouts.empty, engine.layouts.trans] }),
      vertex: { module: mod, entryPoint: 'vs_web', buffers: [E.VERTEX_LAYOUT] },
      fragment: { module: mod, entryPoint: 'fs_web', targets: [{ format: engine.formats.color, blend: blendPM }] },
      primitive: { cullMode: 'none' },
      depthStencil: { format: engine.formats.depth, depthWriteEnabled: false, depthCompare: 'less' },
      multisample: { count: engine.formats.sampleCount },
    });
    if (!disposed) scene.changed();
    return !!webPipe;
  })());
  const ready = Promise.all(jobs).then((r) => r.every(Boolean));

  const prevTrans = scene.onTransparent;
  const onTransparent = (ctx) => {
    if (prevTrans) prevTrans(ctx);
    if (disposed) return;
    const p = ctx.pass;
    if (webPipe) {
      const g = engine.upload(webWorld);
      p.setPipeline(webPipe);
      p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, ctx.bindGroups.empty); p.setBindGroup(2, ctx.bindGroups.trans);
      p.setVertexBuffer(0, g.vb); p.setIndexBuffer(g.ib, 'uint32'); p.drawIndexed(g.count);
    }
    if (dustPipe && pTotal > 0) {
      p.setPipeline(dustPipe);
      p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, dBG); p.setBindGroup(2, ctx.bindGroups.trans);
      p.draw(6, pTotal);
    }
  };
  scene.onTransparent = onTransparent;

  // ── per-frame: lantern flicker and swing ──
  const flick = opts.flicker ?? 1;
  let lastT = null, surge = 0, nextFall = 0;
  const flickerAt = (t, ph) => {
    const n1 = NZ.simplex2(t * 7.3, ph) * 0.07 + NZ.simplex2(t * 17.1, ph + 3) * 0.04;
    const gutter = Math.max(0, NZ.simplex2(t * 1.3, ph + 9) - 0.55) * 0.9;
    return 1 + flick * (n1 - gutter * 0.5);
  };
  const update = (t, dt) => {
    if (disposed || t === lastT) return;
    if (dt == null) dt = lastT == null ? 1 / 60 : t - lastT;
    lastT = t;
    dt = Math.min(Math.max(dt, 0), 0.05);
    surge *= Math.exp(-1.6 * dt);
    lanterns.forEach((L, li) => {
      // damped pendulum about the hook (only the hanging lantern swings)
      if (li === 0) for (let a = 0; a < 2; a++) {
        L.om[a] += (-34 * L.th[a] - 0.9 * L.om[a]) * dt;
        L.th[a] += L.om[a] * dt;
      }
      const rot = [L.th[0], 0, L.th[1]];
      for (const it of L.parts) it.rotation = rot;
      const f = flickerAt(t, li * 7.1) * (1 + surge * 0.6 * NZ.simplex2(t * 23, li) - surge * 0.3 * (NZ.simplex2(t * 9, li + 4) > 0.3 ? 1 : 0));
      L.parts[2].material.emissiveStrength = 16 * f * L.k;
      L.parts[1].material.emissiveStrength = 0.9 * f;
      const off = M4.transformPoint(M4.trs([0, 0, 0], rot), flameOff);
      L.light.position = V.add(L.pivot, off);
      L.light.intensity = (L.baseI ?? baseI[li]) * f;
    });
    l3.intensity = baseI[2] * flickerAt(t, 0);
    if (t > nextFall && surge < 0.05) {
      // now and then a little grit sifts down on its own
      nextFall = t + 9 + 8 * R();
    }
  };
  const prevUpdate = scene.update;
  if (opts.autoUpdate !== false) scene.update = (t, dt) => { if (prevUpdate) prevUpdate(t, dt); update(t, dt); };

  // ── pointer: tap = dust shakes loose from the roof above the tap, the lantern swings and flickers ──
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
  const shake = (x, z) => {
    x = Math.max(-1.0, Math.min(1.05, x)); z = Math.max(WALL_Z + 0.08, Math.min(0.9, z));
    const t = engine.time ?? lastT ?? 0;
    // under the lagging the grit sifts through the boards; in front of the sets it drops straight from the rock
    const lagged = z > POST_Z[0] - 0.08 && z < POST_Z[1] + 0.08 && x > SETS[1] - 0.03;
    falls[slot] = [x, base + (lagged ? CAP_Y + 0.07 : shape.ceil(x, z) - 0.01), z, t];
    fallFloor[slot] = base + shape.floor(x, z);
    slot = (slot + 1) % 4;
    writeDU();
    surge = Math.min(1.5, surge + 1);
    L1.om[0] += (R.s() * 0.6 + 0.9) * (R() < 0.5 ? -1 : 1);
    L1.om[1] += R.s() * 0.9;
  };
  const onPointer = (e, vp) => {
    if (disposed || !vp || e.type !== 'pointerdown') return false;
    const ray = rayAt(e, vp);
    let x = 0.1, z = 0.0;
    if (ray) {
      const [a, b] = ray, dy = b[1] - a[1], Y = base + D.floor + 0.5;
      if (Math.abs(dy) > 1e-6) { const k = (Y - a[1]) / dy; if (k > 0) { x = a[0] + (b[0] - a[0]) * k; z = a[2] + (b[2] - a[2]) * k; } }
    }
    shake(x, z);
    scene.changed(); vp.invalidate?.();
    return false;
  };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    for (const it of items) scene.remove(it);
    for (const l of lights) scene.removeLight(l);
    if (scene.onTransparent === onTransparent) scene.onTransparent = prevTrans || null;
    if (opts.autoUpdate !== false) scene.update = prevUpdate || null;
    for (const b of ownBuffers) b.destroy();
    for (const m of meshes) { try { const g = engine.upload(m); g.vb.destroy(); g.ib.destroy(); } catch { } }
    scene.changed();
  };

  return { update, onPointer, dispose, items, lights, ready, dims: D, shake, shape };
}

/** Internals for offline checks (no GPU needed). */
export const _mineInternal = { makeShape, buildBlock, buildTimber, buildRubble, buildTrack, buildCart, buildTools, buildSkeleton, buildWebs, lanternMeshes, drumMesh, DUST_WGSL, WEB_WGSL, MINE_COMMON_WGSL,
  chunkMesh, timberMesh, makePainters, sweep, RAIL_PROFILE, Batch, rng, SETS, POST_Z, CAP_Y, TRACK_Z, GAUGE, RAIL_TOP, RAIL_H, SLEEPER_TOP, WALL_Z, ADIT, COLLAPSE };
