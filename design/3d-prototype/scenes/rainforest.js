// Civilight 3D prototype — diorama "열대우림" (tropical rainforest).
// The standard shallow rounded-square block (2.3 x 2.3, corner 0.24, no plinth, clean cut sides, bottom cap) carrying a
// multi-layer jungle around a small waterfall pool and the stream that drains it out through the front cut:
//
//   emergent layer  three giant kapok-like trees with plank buttress roots, tall straight pale trunks and wide flat
//                   umbrella crowns standing above everything else (macaws perch on their crowns);
//   canopy layer    interlocking crowns of several species: dark glossy evergreens, a feathery legume, candelabra
//                   Cecropias with big palmate silver-backed leaves, a tree in orange bloom, red new-leaf flushes;
//   understory      açaí-like palms, tree ferns, banana and heliconia clumps, elephant-ear and monstera leaves;
//   epiphytes       bromeliads, bird's-nest ferns and orchids on branches and forks, monstera climbing trunks,
//                   lianas looping between trees, aerial roots hanging down, moss and lichen on the bark;
//   forest floor    leaf litter, surface roots, ferns, seedlings, mossy rocks, a fallen log over the stream with
//                   shelf fungi;
//   water           a waterfall from a mossy rock outcrop into a clear pool and stream (river.js water shader:
//                   refraction, absorption, caustics, flow-advected ripples and plunge foam).
// Atmosphere: humid green haze, low mist between the layers, light shafts through the canopy gap over the pool with
// motes glinting in them, drips falling from the leaves and spray at the plunge. Leaves sway in the vertex shader
// (custom foliage pipeline that also casts shadows); blue morpho butterflies flutter over the stream, macaws perch on
// the emergents.
//
//   import { createRainforest, RAINFOREST_DIMS } from './scenes/rainforest.js';
//   const rf = createRainforest(engine, scene, { seed: 3 });
//   rf.onPointer(pointerEvent, viewport)   // tap: a gust shakes the canopy outward from the tap point and the macaws take
//                                           // off (returns false so the drag still orbits); a tap on the water makes a
//                                           // ripple ring and a splash and returns true (consumed)
//   rf.dispose();
//
// createRainforest chains scene.update / onOpaque / onShadow / onTransparent (unless opts.autoUpdate === false, then call
// rf.update(t, dt) yourself). Everything animates only while the viewport renders; make it live for continuous motion.

import * as E from '../engine.js';
import { _riverInternal } from './river.js';

const V = E.vec3;
const M4 = E.mat4;

// ───────────────────────────── layout (world units) ─────────────────────────────
export const RAINFOREST_DIMS = {
  slab: { width: 2.3, depth: 2.3, radius: 0.24 },   // footprint (square, rounded corners)
  base: 0.012,      // world y of the block bottom
  ground: 0.47,     // forest floor above the block bottom (the emergent crowns reach ~1.95)
  level: 0.405,     // pool / stream water level above the block bottom
  n: 200,           // terrain grid cells per side
  water: 128,       // water surface grid cells per side
  tex: 160,         // water flow / depth data texture (square)
};

export const RAINFOREST_ENV = {
  skyTop: '#16302C', skyHorizon: '#7A9682', ground: '#141C10', sunDir: [-0.3, 0.88, 0.36], sunColor: '#FFEFC8',
  sunIntensity: 3.5, ambient: 1.55, softbox: 0.75, fog: 0.035, fogColor: '#58725A',
};

const PAL = {
  soil: '#3A2A1C', litter: '#4E3A26', litter2: '#62482C', litter3: '#3A2C1E', moss: '#46682A', moss2: '#5E8030',
  mud: '#2E2418', bed: '#8C7E62', deepBed: '#5E6A5E', pebble: '#8A847A', cut: '#4A3626', floor: '#0E120C',
  rock: '#5C5850', rockDark: '#3A3832', bark: '#9C9484', bark2: '#7A7264', barkDark: '#4E463C', lichen: '#C8C6AE',
  water: '#3A9A92', shallow: '#4AA6A0', foam: '#EEF4F0',
};

// stream: from the waterfall plunge through the pool and out through the front cut (x, z)
const STREAM = [[-0.55, -0.54], [-0.4, -0.36], [-0.14, 0.06], [0.16, 0.34], [0.24, 0.6], [0.12, 0.88], [0.1, 1.2], [0.1, 1.5]];
const POOL = { x: -0.42, z: -0.38, r: 0.27 };
const OUTCROP = { x: -0.74, z: -0.74 };
const LIP = [-0.6, -0.61];               // where the water leaves the rocks (x, z)

// ───────────────────────────── helpers ─────────────────────────────
const cl = (x) => Math.max(0, Math.min(1, x));
const sm = (a, b, x) => { const t = cl((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;
const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const mul3 = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const col = (h) => E.color(h).slice(0, 3);

function rng(seed) {
  let a = (seed * 2654435761) >>> 0 || 1;
  const f = () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  f.r = (lo, hi) => lo + (hi - lo) * f();
  f.s = () => f() * 2 - 1;
  f.pick = (arr) => arr[Math.floor(f() * arr.length) % arr.length];
  f.sphere = () => { let d; do { d = [f.s(), f.s(), f.s()]; } while (d[0] * d[0] + d[1] * d[1] + d[2] * d[2] > 1); return d; };
  return f;
}
function rrSdf(x, z, hw, hd, r) {
  const qx = Math.abs(x) - (hw - r), qz = Math.abs(z) - (hd - r);
  return Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - r;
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
/** Flip triangles so the geometric normal agrees with want(a, b, c) (a direction). */
function orient(P, I, want) {
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    const g = V.cross([P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]]);
    if (V.dot(g, want(I[t], I[t + 1], I[t + 2])) < 0) { const tmp = I[t + 1]; I[t + 1] = I[t + 2]; I[t + 2] = tmp; }
  }
}
/** Rodrigues rotation of v around the unit axis k by angle a. */
function rot(v, k, a) {
  const c = Math.cos(a), s = Math.sin(a), d = V.dot(k, v), x = V.cross(k, v);
  return [v[0] * c + x[0] * s + k[0] * d * (1 - c), v[1] * c + x[1] * s + k[1] * d * (1 - c), v[2] * c + x[2] * s + k[2] * d * (1 - c)];
}
/** Any unit vector perpendicular to d. */
function perp(d) { return V.norm(Math.abs(d[1]) < 0.9 ? V.cross(d, [0, 1, 0]) : V.cross(d, [1, 0, 0])); }
/** Densify a polyline (x, z pairs) with arc-length bookkeeping, for distance queries. */
function makePath(ctrl, samples = 240) {
  const pts = E.catmullRom(ctrl.map(([x, z]) => [x, 0, z]), samples).map((p) => [p[0], p[2]]);
  const acc = [0];
  for (let i = 1; i < pts.length; i++) acc.push(acc[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const total = acc[acc.length - 1];
  /** nearest point: distance, arc length, unit tangent */
  const near = (x, z) => {
    let best = 1e9, bs = 0, bt = [0, 1];
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1], ex = b[0] - a[0], ez = b[1] - a[1], L2 = ex * ex + ez * ez;
      const k = cl(((x - a[0]) * ex + (z - a[1]) * ez) / L2);
      const px = a[0] + ex * k - x, pz = a[1] + ez * k - z, d2 = px * px + pz * pz;
      if (d2 < best) { best = d2; const L = Math.sqrt(L2); bs = acc[i] + k * L; bt = [ex / L, ez / L]; }
    }
    return { d: Math.sqrt(best), s: bs, t: bt };
  };
  const at = (s) => {
    let i = 1; while (i < acc.length - 1 && acc[i] < s) i++;
    const a = pts[i - 1], b = pts[i], k = cl((s - acc[i - 1]) / Math.max(1e-9, acc[i] - acc[i - 1]));
    return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
  };
  return { pts, near, at, total };
}

// growable vertex batch (positions, normals, uvs, colours, indices)
class Batch {
  constructor() { this.n = 0; this.cap = 0; this.I = []; this._grow(8192); }
  _grow(c) {
    const P = new Float32Array(c * 3), N = new Float32Array(c * 3), U = new Float32Array(c * 2), C = new Float32Array(c * 3);
    if (this.cap) { P.set(this.P); N.set(this.N); U.set(this.U); C.set(this.C); }
    this.P = P; this.N = N; this.U = U; this.C = C; this.cap = c;
  }
  ensure(k) { if (this.n + k > this.cap) { let c = this.cap; while (this.n + k > c) c *= 2; this._grow(c); } }
  vert(p, n, uv, c) {
    if (this.n + 1 > this.cap) this.ensure(1);
    const i = this.n++, o = i * 3;
    this.P[o] = p[0]; this.P[o + 1] = p[1]; this.P[o + 2] = p[2];
    this.N[o] = n[0]; this.N[o + 1] = n[1]; this.N[o + 2] = n[2];
    this.C[o] = c[0]; this.C[o + 1] = c[1]; this.C[o + 2] = c[2];
    this.U[i * 2] = uv[0]; this.U[i * 2 + 1] = uv[1];
    return i;
  }
  tri(a, b, c) { this.I.push(a, b, c); }
  /** Append a mesh, optionally transformed by M; paint(p, n, i) -> rgb (linear), uvf(p, n, i) -> [u, v]. */
  add(mesh, M, paint, uvf) {
    const P = mesh.positions, N = mesh.normals, cnt = P.length / 3, b = this.n;
    this.ensure(cnt);
    const nm = M ? M4.transpose(M4.invert(M)) : null;
    for (let i = 0; i < cnt; i++) {
      let p = [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]], n = [N[i * 3], N[i * 3 + 1], N[i * 3 + 2]];
      if (M) {
        p = M4.transformPoint(M, p);
        n = V.norm([nm[0] * n[0] + nm[4] * n[1] + nm[8] * n[2], nm[1] * n[0] + nm[5] * n[1] + nm[9] * n[2], nm[2] * n[0] + nm[6] * n[1] + nm[10] * n[2]]);
      }
      const c = paint ? paint(p, n, i) : (mesh.colors ? [mesh.colors[i * 3], mesh.colors[i * 3 + 1], mesh.colors[i * 3 + 2]] : [1, 1, 1]);
      this.vert(p, n, uvf ? uvf(p, n, i) : [0, 0], c);
    }
    for (let k = 0; k < mesh.indices.length; k++) this.I.push(mesh.indices[k] + b);
  }
  get empty() { return this.n === 0; }
  get count() { return this.n; }
  /** Build a mesh; dy lifts every vertex (foliage lives in world space); fix: orient triangles to the vertex normals. */
  mesh(dy = 0, fix = false) {
    const n = this.n;
    const m = { positions: this.P.slice(0, n * 3), normals: this.N.slice(0, n * 3), uvs: this.U.slice(0, n * 2), colors: this.C.slice(0, n * 3), indices: new Uint32Array(this.I) };
    if (dy) for (let i = 1; i < m.positions.length; i += 3) m.positions[i] += dy;
    if (fix) { const N = m.normals; orient(m.positions, m.indices, (a, b, c) => [N[a * 3] + N[b * 3] + N[c * 3], N[a * 3 + 1] + N[b * 3 + 1] + N[c * 3 + 1], N[a * 3 + 2] + N[b * 3 + 2] + N[c * 3 + 2]]); }
    m.bounds = n ? E.computeBounds(m.positions) : { min: [0, 0, 0], max: [0, 0, 0] };
    return m;
  }
}

// ───────────────────────────── geometry primitives ─────────────────────────────
/** Parallel-transport frames along a polyline. */
function frames(pts) {
  const n = pts.length, T = [], N = [], B = [];
  for (let i = 0; i < n; i++) T.push(V.norm(V.sub(pts[Math.min(n - 1, i + 1)], pts[Math.max(0, i - 1)])));
  let nn = perp(T[0]);
  for (let i = 0; i < n; i++) {
    if (i > 0) {
      const ax = V.cross(T[i - 1], T[i]), l = V.len(ax);
      if (l > 1e-7) nn = rot(nn, V.scale(ax, 1 / l), Math.acos(Math.max(-1, Math.min(1, V.dot(T[i - 1], T[i])))));
    }
    nn = V.norm(V.sub(nn, V.scale(T[i], V.dot(nn, T[i]))));
    N.push(nn); B.push(V.cross(T[i], nn));
  }
  return { T, N, B };
}
const BOUND = 1.15;
// the block keeps its crowns and buttresses over the footprint; the extended world (rainforest-extended.js) switches
// this off while it grows trees outside
let RIM = true;
const radialFor = (r) => (r > 0.035 ? 14 : r > 0.02 ? 11 : r > 0.011 ? 8 : r > 0.006 ? 6 : r > 0.003 ? 5 : 4);
/**
 * Tube written straight into a batch. rad(u, ang) -> radius (u = 0..1 along, ang = 0..2π around);
 * paint(p, n, u) -> colour; o: radial, cap (close the far end), uv ([sway, phase] or a function of u).
 */
function tubeB(B, pts, rad, paint, o = {}) {
  const n = pts.length; if (n < 2) return;
  const rs = o.radial ?? 6;
  const fr = frames(pts);
  const acc = [0];
  for (let i = 1; i < n; i++) acc.push(acc[i - 1] + V.len(V.sub(pts[i], pts[i - 1])));
  const tot = acc[n - 1] || 1, b0 = B.n;
  B.ensure(n * rs + 2);
  for (let i = 0; i < n; i++) {
    const u = acc[i] / tot, uv = typeof o.uv === 'function' ? o.uv(u) : (o.uv || [0, 0]);
    for (let k = 0; k < rs; k++) {
      const a = (k / rs) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
      const nr = [fr.N[i][0] * ca + fr.B[i][0] * sa, fr.N[i][1] * ca + fr.B[i][1] * sa, fr.N[i][2] * ca + fr.B[i][2] * sa];
      const r = rad(u, a);
      const p = [pts[i][0] + nr[0] * r, pts[i][1] + nr[1] * r, pts[i][2] + nr[2] * r];
      B.vert(p, nr, uv, paint(p, nr, u));
    }
  }
  for (let i = 0; i < n - 1; i++) for (let k = 0; k < rs; k++) {
    const a = b0 + i * rs + k, b = b0 + i * rs + ((k + 1) % rs);
    B.tri(a, b, b + rs); B.tri(a, b + rs, a + rs);
  }
  if (o.cap) {
    const e = pts[n - 1], t = fr.T[n - 1], uv = typeof o.uv === 'function' ? o.uv(1) : (o.uv || [0, 0]);
    const c = B.vert(e, t, uv, o.capColor || paint(e, t, 1)), last = b0 + (n - 1) * rs;
    for (let k = 0; k < rs; k++) B.tri(last + k, last + ((k + 1) % rs), c);
  }
}
/** A 4-vertex leaf (diamond folded along the midrib). */
function leaf4(B, p, t, n, L, W, c0, c1, sway, ph) {
  const sd = V.norm(V.cross(n, t));
  const m = [p[0] + t[0] * L * 0.42, p[1] + t[1] * L * 0.42, p[2] + t[2] * L * 0.42];
  const f = W * 0.28;
  const a = B.vert(p, n, [sway * 0.75, ph], c0);
  const b = B.vert([m[0] + sd[0] * W - n[0] * f, m[1] + sd[1] * W - n[1] * f, m[2] + sd[2] * W - n[2] * f], V.norm(V.add(n, V.scale(sd, 0.35))), [sway, ph], c1);
  const c = B.vert([p[0] + t[0] * L, p[1] + t[1] * L, p[2] + t[2] * L], n, [sway, ph], c1);
  const d = B.vert([m[0] - sd[0] * W - n[0] * f, m[1] - sd[1] * W - n[1] * f, m[2] - sd[2] * W - n[2] * f], V.norm(V.sub(n, V.scale(sd, 0.35))), [sway, ph], c1);
  B.tri(a, b, c); B.tri(a, c, d);
}
/**
 * A ribbon leaf along a centre line (banana, bromeliad, strap and grass-like leaves): pts[i], a side vector per point
 * (width direction, unit), half width w(u), fold (V cross-section depth), colour(u, side), torn (gaps along the edges).
 */
function ribbon(B, pts, side, w, colr, o = {}) {
  const n = pts.length, ids = [];
  const fold = o.fold ?? 0.25, sway = o.sway ?? 0, ph = o.ph ?? 0;
  for (let i = 0; i < n; i++) {
    const u = i / (n - 1), t = V.norm(V.sub(pts[Math.min(n - 1, i + 1)], pts[Math.max(0, i - 1)]));
    const sd = side[i], nrm = V.norm(V.cross(t, sd)), hw = w(u);
    const sw = sway * (o.swayPow ? Math.pow(u, o.swayPow) : u);
    const up = V.scale(nrm, hw * fold);
    const l = B.vert(V.add(V.sub(pts[i], V.scale(sd, hw)), V.scale(up, -1)), V.norm(V.add(nrm, V.scale(sd, -0.4))), [sw, ph], colr(u, -1));
    const m = B.vert(pts[i], nrm, [sw, ph], colr(u, 0));
    const r = B.vert(V.add(V.add(pts[i], V.scale(sd, hw)), V.scale(up, -1)), V.norm(V.add(nrm, V.scale(sd, 0.4))), [sw, ph], colr(u, 1));
    ids.push([l, m, r]);
  }
  for (let i = 0; i < n - 1; i++) {
    const [l0, m0, r0] = ids[i], [l1, m1, r1] = ids[i + 1];
    if (!(o.tornL && o.tornL(i))) { B.tri(l0, m0, m1); B.tri(l0, m1, l1); }
    if (!(o.tornR && o.tornR(i))) { B.tri(m0, r0, r1); B.tri(m0, r1, m1); }
  }
}
/** A curved centre line from p along d, bending by `bend` (added to the direction each step, e.g. gravity). */
function curve(p, d, len, steps, bend, jitter = null) {
  const pts = [p.slice()];
  let q = p.slice(), dd = V.norm(d);
  for (let i = 1; i <= steps; i++) {
    dd = V.norm(V.add(dd, V.scale(bend, 1 / steps)));
    if (jitter) dd = V.norm(V.add(dd, jitter()));
    q = V.add(q, V.scale(dd, len / steps));
    pts.push(q);
  }
  return pts;
}
/** Side vectors for a centre line: perpendicular to the tangent, closest to `hint`. */
function sides(pts, hint) {
  const n = pts.length, out = [];
  for (let i = 0; i < n; i++) {
    const t = V.norm(V.sub(pts[Math.min(n - 1, i + 1)], pts[Math.max(0, i - 1)]));
    let s = V.sub(hint, V.scale(t, V.dot(hint, t)));
    if (V.len(s) < 1e-4) s = perp(t);
    out.push(V.norm(s));
  }
  return out;
}

// ───────────────────────────── branching skeleton ─────────────────────────────
/**
 * Recursive branching written into `bark`. spec: depth, kids(depth) -> count, angle [min, max] (from the parent),
 * lenK [min, max], radK (child radius over the parent's at the joint), up (bend per branch toward +y; negative droops),
 * wob (random bend), along [a, b] (where children sprout on the parent), leader (continue the parent axis), seg (points
 * per unit length), flat (pull children toward horizontal), paint(p, n, u, r).
 * Returns { tips: [{p, d, len, r, depth}], forks: [{p, d, r}], limbs: [{pts, r}] }.
 */
function grow(bark, R, root, dir, len, rad, spec) {
  const tips = [], forks = [], limbs = [];
  const rec = (p, d, L, r0, depth, isTrunk) => {
    const steps = Math.max(3, Math.min(14, Math.round(L * (spec.seg ?? 40))));
    const pts = [p.slice()];
    let q = p.slice(), dd = V.norm(d);
    const up = isTrunk ? (spec.trunkUp ?? 0.05) : spec.up ?? 0.1, wob = isTrunk ? (spec.trunkWob ?? 0.06) : spec.wob ?? 0.18;
    for (let k = 1; k <= steps; k++) {
      dd = V.norm(V.add(dd, [R.s() * wob, up + R.s() * wob * 0.5, R.s() * wob]));
      // keep the crowns over the block: bend back inward near the rim
      const sd = rrSdf(q[0], q[2], BOUND, BOUND, RAINFOREST_DIMS.slab.radius);
      if (RIM && sd > -0.16 && !isTrunk) dd = V.norm(V.add(dd, V.scale(V.norm([-q[0], 0, -q[2]]), (sd + 0.16) * 7)));
      q = V.add(q, V.scale(dd, L / steps));
      pts.push(q);
    }
    const r1 = r0 * (depth === 0 ? 0.35 : (spec.taper ?? 0.62));
    const rr = (u) => mix(r0, r1, u) * (isTrunk && spec.flare ? 1 + spec.flare * Math.exp(-u * 14) : 1);
    const furrow = spec.furrow ?? 0;
    tubeB(bark, pts, (u, a) => rr(u) * (1 + furrow * (Math.sin(a * 7 + u * 3) * 0.5 + 0.5) * (r0 > 0.01 ? 1 : 0)), (pp, n, u) => spec.paint(pp, n, u, rr(u)), { radial: radialFor(r0), cap: depth === 0 });
    limbs.push({ pts, r: r0, depth });
    if (depth <= 0 || L < (spec.minLen ?? 0.03)) { tips.push({ p: q, d: dd, len: L, r: r1, depth, pts }); return; }
    const nk = spec.kids(depth, isTrunk);
    const [a0, a1] = isTrunk && spec.trunkAlong ? spec.trunkAlong : spec.along || [0.55, 1];
    for (let i = 0; i < nk; i++) {
      const lead = spec.leader && i === 0;
      const t = lead ? 1 : mix(a0, a1, nk > 1 ? (i + R()) / nk : R());
      const idx = Math.min(steps, Math.round(t * steps));
      const pp = pts[idx];
      const td = V.norm(V.sub(pts[Math.min(steps, idx + 1)], pts[Math.max(0, idx - 1)]));
      const ang = lead ? R.r(0.05, 0.25) : R.r(spec.angle[0], spec.angle[1]);
      const phi = i * 2.39996 + R() * 0.8;
      const ax = rot(perp(td), td, phi);
      let nd = rot(td, ax, ang);
      if (spec.flat) nd = V.norm([nd[0], nd[1] * (1 - spec.flat), nd[2]]);
      const cl0 = L * R.r(spec.lenK[0], spec.lenK[1]) * (lead ? 0.9 : 1) * (isTrunk && spec.limbK ? spec.limbK : 1);
      const cr = rr(t) * (lead ? 0.85 : spec.radK ?? 0.65);
      if (!lead && r0 > 0.008) forks.push({ p: pp, d: td, r: rr(t) });
      rec(pp, nd, cl0, cr, depth - 1, false);
    }
  };
  rec(root, dir, len, rad, spec.depth, true);
  return { tips, forks, limbs };
}

/**
 * Dome-shaped leaf clump around a twig tip (the "cauliflower" sub-crowns of a tropical canopy): leaves sit on the upper
 * shell of an ellipsoid, facing outward, lighter on top and darker underneath and toward the crown's core.
 * o: n, size, aspect, spread [rx, ry, rz], cols, centre, Rc (crown radius), sway, phase, shade0, lift.
 */
function clump(B, R, tip, o) {
  const c = [tip.p[0] + tip.d[0] * 0.01, tip.p[1] + (o.lift ?? 0.012), tip.p[2] + tip.d[2] * 0.01];
  for (let i = 0; i < o.n; i++) {
    let d = V.norm(R.sphere().map((v) => v + 1e-4));
    if (d[1] < -0.3) d = V.norm([d[0], -d[1] * 0.5 - 0.25, d[2]]);
    const rr = 0.55 + 0.45 * Math.sqrt(R());
    const q = [c[0] + d[0] * rr * o.spread[0], c[1] + d[1] * rr * o.spread[1], c[2] + d[2] * rr * o.spread[2]];
    const nrm = V.norm([d[0] * 0.75 + R.s() * 0.35, d[1] * 0.7 + 0.55 + R.s() * 0.3, d[2] * 0.75 + R.s() * 0.35]);
    let t = V.norm(V.cross(nrm, [R.s(), R.s() * 0.3, R.s()]));
    t = V.norm([t[0], t[1] * 0.4 - 0.15, t[2]]);
    const rel = [(q[0] - o.centre[0]) / o.Rc, (q[1] - o.centre[1]) / o.Rc, (q[2] - o.centre[2]) / o.Rc];
    const rl = Math.min(1.2, Math.hypot(rel[0], rel[2]));
    const s0 = o.shade0 ?? 0.4;
    const glob = s0 + (1 - s0) * cl(0.3 + 0.45 * rel[1] + 0.35 * rl);
    const loc = 0.6 + 0.4 * cl(0.5 + 0.6 * d[1]);
    const base = R.pick(o.cols);
    const c1 = mul3(base, glob * loc * R.r(0.86, 1.14)), c0 = mul3(c1, 0.7);
    const sz = o.size * R.r(0.75, 1.25);
    leaf4(B, q, t, nrm, sz, sz * (o.aspect ?? 0.4), c0, c1, o.sway * (0.5 + 0.5 * cl(rl)), o.phase + R() * 0.7);
  }
}

/** Irregular rock (displaced icosphere, flattened bottom). */
function rockMesh(R, noise, rx, ry, rz, detail = 3) {
  const sd = R() * 100;
  const m = E.icosphere({ radius: 1, detail, displace: (v) => 0.16 * noise.fbm3(v[0] * 1.6 + sd, v[1] * 1.6, v[2] * 1.6 - sd, { octaves: 4 }) + 0.05 * Math.abs(noise.simplex3(v[0] * 5 + sd, v[1] * 5, v[2] * 5)) });
  const P = m.positions;
  for (let i = 0; i < P.length; i += 3) {
    P[i] *= rx; P[i + 1] *= ry; P[i + 2] *= rz;
    if (P[i + 1] < -ry * 0.35) P[i + 1] = -ry * 0.35 + (P[i + 1] + ry * 0.35) * 0.3;
  }
  E.computeNormals(m);
  m.bounds = E.computeBounds(P);
  return m;
}

// ───────────────────────────── terrain ─────────────────────────────
function makeShape(seed) {
  const n = E.makeNoise(seed);
  const D = RAINFOREST_DIMS, G = D.ground, L = D.level;
  const stream = makePath(STREAM, 320);
  const o3 = { octaves: 3 };
  const poolR = (x, z) => POOL.r * (1 + 0.14 * n.simplex2(Math.atan2(z - POOL.z, x - POOL.x) * 1.3 + 4, 1.7));
  const land = (x, z) => {
    let h = G + 0.022 * n.fbm2(x * 1.6 + 3, z * 1.6, o3) + 0.006 * n.fbm2(x * 7, z * 7, { octaves: 2 });
    h += 0.035 * sm(0.2, -1.0, x + z);                                    // the back rises a little
    const ro = Math.hypot(x - OUTCROP.x, z - OUTCROP.z);
    h += 0.16 * Math.exp(-(ro * ro) / (0.32 * 0.32));                     // mound under the rock outcrop
    return h;
  };
  const field = (x, z) => {
    const f = stream.near(x, z);
    const hw = 0.085 * (1 + 0.18 * Math.sin(f.s * 7.3 + 1.1) + 0.08 * Math.sin(f.s * 17));
    const dp = Math.hypot(x - POOL.x, z - POOL.z) / poolR(x, z);
    return { f, hw, u: f.d / hw, dp };
  };
  const heightF = (x, z, fd) => {
    const lh = land(x, z);
    const bedN = 0.008 * n.fbm2(x * 9, z * 9, { octaves: 2 });
    const chan = L - 0.012 - 0.05 * Math.pow(cl(1 - fd.u * fd.u), 0.8) + bedN;
    const pool = L - 0.014 - 0.1 * Math.pow(cl(1 - fd.dp * fd.dp), 0.7) + bedN;
    const hs = mix(chan, lh, sm(0.85, 1.75, fd.u));
    const hp = mix(pool, lh, sm(0.85, 1.45, fd.dp));
    return Math.min(hs, hp, lh);
  };
  const height = (x, z) => heightF(x, z, field(x, z));
  const wetExact = (fd) => Math.max(1 - sm(0.9, 2.4, fd.u), 1 - sm(0.9, 1.7, fd.dp));
  // cached height / wetness grids (bilinear) for the thousands of placement queries
  const GN = 300, ext = 1.2, gs = (2 * ext) / GN, hG = new Float32Array((GN + 1) * (GN + 1)), wG = new Float32Array((GN + 1) * (GN + 1));
  for (let j = 0; j <= GN; j++) for (let i = 0; i <= GN; i++) {
    const x = -ext + i * gs, z = -ext + j * gs, fd = field(x, z);
    hG[j * (GN + 1) + i] = heightF(x, z, fd); wG[j * (GN + 1) + i] = wetExact(fd);
  }
  const bil = (G, x, z) => {
    const fx = Math.max(0, Math.min(GN - 1e-4, (x + ext) / gs)), fz = Math.max(0, Math.min(GN - 1e-4, (z + ext) / gs));
    const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, k = j * (GN + 1) + i;
    return (G[k] * (1 - u) + G[k + 1] * u) * (1 - v) + (G[k + GN + 1] * (1 - u) + G[k + GN + 2] * u) * v;
  };
  return { noise: n, stream, field, heightF, height, land, fast: (x, z) => bil(hG, x, z), wetness: (x, z) => bil(wG, x, z) };
}

function buildGrid(N) {
  const { slab } = RAINFOREST_DIMS;
  const hw = slab.width / 2, hd = slab.depth / 2, r = slab.radius, dx = slab.width / N, dz = slab.depth / N;
  const gx = [], gz = [];
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) { const [x, z] = rrProject(-hw + i * dx, -hd + j * dz, hw, hd, r); gx.push(x); gz.push(z); }
  const ring = [];
  for (let i = 0; i <= N; i++) ring.push(i);
  for (let j = 1; j <= N; j++) ring.push(j * (N + 1) + N);
  for (let i = N - 1; i >= 0; i--) ring.push(N * (N + 1) + i);
  for (let j = N - 1; j >= 1; j--) ring.push(j * (N + 1));
  return { N, hw, hd, r, dx, dz, gx, gz, ring };
}

/** The floor's vertex colour rule (x, z, y above the block bottom) -> linear rgb; shared with rainforest-extended.js. */
export function rainforestTerrainColor(shape) {
  const L = RAINFOREST_DIMS.level, n = shape.noise, c = {};
  for (const k in PAL) c[k] = col(PAL[k]);
  return (x, z, y) => {
    const below = L - y, v1 = n.value2(x * 22, z * 22), v2 = n.fbm2(x * 4 + 9, z * 4, { octaves: 3 }), v3 = n.value2(x * 60, z * 60);
    let cc;
    if (below > 0.006) {
      cc = mix3(c.bed, c.deepBed, cl((below - 0.02) / 0.08));
      cc = mix3(cc, c.pebble, 0.4 * cl(0.5 + n.value2(x * 70, z * 70)));
      cc = mul3(cc, 0.85 + 0.25 * cl(0.5 + v3));
    } else if (y < L + 0.016) cc = mix3(c.mud, c.soil, cl((y - L) / 0.016));
    else {
      // forest floor: leaf litter over dark soil, moss patches, darker in hollows
      cc = mix3(mix3(c.litter, c.litter2, cl(0.5 + 0.9 * v1)), c.litter3, cl(0.4 - v2));
      cc = mix3(cc, c.soil, 0.35 * cl(0.5 - v3));
      cc = mix3(cc, mix3(c.moss, c.moss2, cl(0.5 + v1)), sm(0.15, 0.55, n.fbm2(x * 2.6 - 4, z * 2.6 + 1, { octaves: 3 })) * 0.75);
      cc = mix3(cc, c.mud, (1 - sm(0.0, 0.05, y - L - 0.016)) * 0.5);
      cc = mul3(cc, 0.9 + 0.2 * cl(0.5 + v3));
    }
    return cc;
  };
}

function buildTerrain(shape) {
  const D = RAINFOREST_DIMS, L = D.level, grid = buildGrid(D.n), { gx, gz, N, hw, hd, r, dx } = grid;
  const n = shape.noise, c = {};
  for (const k in PAL) c[k] = col(PAL[k]);
  const gy = new Float32Array(gx.length);
  for (let k = 0; k < gx.length; k++) gy[k] = shape.height(gx[k], gz[k]);
  const W = N + 1;
  const TP = [], TN = [], TU = [], TC = [];
  const colorAt = rainforestTerrainColor(shape);
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
    const k = j * W + i, x = gx[k], z = gz[k], y = gy[k];
    const kl = j * W + Math.max(0, i - 1), kr = j * W + Math.min(N, i + 1), kd = Math.max(0, j - 1) * W + i, ku = Math.min(N, j + 1) * W + i;
    const sx = (gy[kr] - gy[kl]) / Math.max(1e-6, gx[kr] - gx[kl]), sz = (gy[ku] - gy[kd]) / Math.max(1e-6, gz[ku] - gz[kd]);
    const nrm = V.norm([-sx, 1, -sz]);
    TP.push(x, y, z); TN.push(...nrm); TU.push(0, 0);
    TC.push(...colorAt(x, z, y));
  }
  const TI = [];
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const q = j * W + i; TI.push(q, q + 1, q + W + 1, q, q + W + 1, q + W); }
  orient(TP, TI, () => [0, 1, 0]);
  const terrain = rawMesh(TP, TN, TU, TC, TI);
  // clean cut sides (no strata) blending into the top colour at the rim, plus a bottom cap
  const cutC = c.cut, ring = grid.ring, RN = ring.length, ROWS = 8;
  const SP = [], SN = [], SU = [], SC = [], SI = [];
  for (let k = 0; k < RN; k++) {
    const q = ring[k], x = gx[q], z = gz[q], nn = rrNormal(x, z, hw, hd, r), top = gy[q];
    const surf = [TC[q * 3], TC[q * 3 + 1], TC[q * 3 + 2]];
    for (let j = 0; j <= ROWS; j++) {
      const y = top * (1 - j / ROWS), g = (0.86 + 0.14 * y / top) * (1 + 0.035 * n.value2(x * 40 + z * 31, y * 55));
      SP.push(x, y, z); SN.push(...nn); SU.push(0, 0);
      SC.push(...mix3(surf, mul3(cutC, g), cl((top - y) / 0.02)));
    }
  }
  const RS = ROWS + 1;
  for (let k = 0; k < RN; k++) { const a = k * RS, b = ((k + 1) % RN) * RS; for (let j = 0; j < ROWS; j++) SI.push(a + j, a + j + 1, b + j + 1, a + j, b + j + 1, b + j); }
  orient(SP, SI, (a, b, cc) => [SN[a * 3] + SN[b * 3] + SN[cc * 3], 0, SN[a * 3 + 2] + SN[b * 3 + 2] + SN[cc * 3 + 2]]);
  const cs = SP.length / 3, capI = [], capC = mul3(cutC, 0.6);
  SP.push(0, 0, 0); SN.push(0, -1, 0); SU.push(0, 0); SC.push(...capC);
  for (let k = 0; k < RN; k++) { const q = ring[k]; SP.push(gx[q], 0, gz[q]); SN.push(0, -1, 0); SU.push(0, 0); SC.push(...capC); }
  for (let k = 0; k < RN; k++) capI.push(cs, cs + 1 + k, cs + 1 + ((k + 1) % RN));
  orient(SP, capI, () => [0, -1, 0]);
  SI.push(...capI);
  void dx;
  return { terrain, skirt: rawMesh(SP, SN, SU, SC, SI) };
}

// ───────────────────────────── water (river.js shader) ─────────────────────────────
function buildWater(shape) {
  const D = RAINFOREST_DIMS, L = D.level, base = D.base, wl = base + L;
  const g = buildGrid(D.water), W = g.N + 1, gy = g.gx.map((x, k) => shape.height(x, g.gz[k]));
  const WP = [], WN = [], WU = [], WC = [], WI = [];
  for (let k = 0; k < g.gx.length; k++) { WP.push(g.gx[k], wl, g.gz[k]); WN.push(0, 1, 0); WU.push(0, 0); WC.push(1, 0, 0); }
  for (let j = 0; j < g.N; j++) for (let i = 0; i < g.N; i++) {
    const q = j * W + i, qs = [q, q + 1, q + W + 1, q + W];
    if (Math.min(...qs.map((v) => gy[v])) >= L + 0.003) continue;
    WI.push(q, q + 1, q + W + 1, q, q + W + 1, q + W);
  }
  orient(WP, WI, () => [0, 1, 0]);
  const ws = WP.length / 3, wallI = [], RN = g.ring.length;
  for (let k = 0; k < RN; k++) {
    const q = g.ring[k], x = g.gx[q], z = g.gz[q], nr = rrNormal(x, z, g.hw, g.hd, g.r);
    WP.push(x, wl, z, x, base + Math.min(gy[q], L), z); WN.push(...nr, ...nr); WU.push(0, 0, 0, 0); WC.push(1, 1, 0, 0, 1, 0);
  }
  for (let k = 0; k < RN; k++) {
    const a = ws + k * 2, b = ws + ((k + 1) % RN) * 2;
    if (gy[g.ring[k]] >= L && gy[g.ring[(k + 1) % RN]] >= L) continue;
    wallI.push(a, a + 1, b + 1, a, b + 1, b);
  }
  orient(WP, wallI, (a, b, c) => [WN[a * 3] + WN[b * 3] + WN[c * 3], 0, WN[a * 3 + 2] + WN[b * 3 + 2] + WN[c * 3 + 2]]);
  WI.push(...wallI);
  return rawMesh(WP, WN, WU, WC, WI);
}
/** rgba per texel: flow x, flow z, signed depth (level - bed), foam source. */
function bakeWaterData(shape, plunge) {
  const D = RAINFOREST_DIMS, N = D.tex, hw = D.slab.width / 2, cell = D.slab.width / N;
  const out = new Float32Array(N * N * 4);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = -hw + (i + 0.5) * cell, z = -hw + (j + 0.5) * cell;
    const fd = shape.field(x, z), y = shape.heightF(x, z, fd), depth = D.level - y;
    const inPool = 1 - sm(0.6, 1.1, fd.dp);
    const sp = 0.17 * (0.25 + 0.75 * cl(1 - fd.u * fd.u * 0.6)) * mix(1, 0.3, inPool) * cl(depth / 0.015 + 0.2);
    let vx = fd.f.t[0] * sp, vz = fd.f.t[1] * sp;
    const px = x - plunge[0], pz = z - plunge[1], pd = Math.hypot(px, pz);
    const rad = 0.09 * Math.exp(-pd / 0.12);
    vx += (px / (pd || 1)) * rad; vz += (pz / (pd || 1)) * rad;
    const foam = Math.max(Math.exp(-Math.pow(pd / 0.055, 2)), 0.6 * Math.exp(-pd / 0.1) * cl(0.6 + 0.4 * shape.noise.simplex2(x * 30, z * 30)));
    const o = (j * N + i) * 4;
    out[o] = vx; out[o + 1] = vz; out[o + 2] = depth; out[o + 3] = foam;
  }
  return out;
}

// ───────────────────────────── the jungle ─────────────────────────────
function buildJungle(shape, seed) {
  // R and H are variables so that the extended world can run the same generators afterwards with its own random stream
  // and its own (wider) height function — the block's own content is built first, with the block's stream, unchanged
  let R = rng(seed + 11);
  const D = RAINFOREST_DIMS, L = D.level, hw = D.slab.width / 2;
  let H = shape.fast;
  const nz = shape.noise;
  const bark = new Batch(), rocks = new Batch();
  const Fs = new Batch(), F = new Batch();                // foliage: Fs casts shadows, F (ground cover) does not
  const c = {}; for (const k in PAL) c[k] = col(PAL[k]);
  const inside = (x, z, m = 0.04) => rrSdf(x, z, hw, hw, D.slab.radius) < -m;
  const dry = (x, z, m = 0.02) => H(x, z) > L + m;
  const occ = [];                                         // occupied discs (x, z, r) for trunks / rocks / plants
  const free = (x, z, r) => occ.every(([ox, oz, or]) => Math.hypot(x - ox, z - oz) > r + or);
  const crowns = [], perches = [], trunks = [];

  // bark painters: pale grey-tan trunks, moss on the upper / lower sides, lichen blotches, darker at the foot
  const barkPaint = (bc, mossK = 1) => (p, n, u, r) => {
    const v = 0.82 + 0.22 * nz.simplex3(p[0] * 50, p[1] * 160, p[2] * 50);
    let o = mul3(mix3(bc, c.bark2, cl(0.5 + nz.simplex3(p[0] * 18, p[1] * 9, p[2] * 18))), v);
    const g = H(p[0], p[2]), above = p[1] - g;
    const ms = mossK * (0.55 * sm(0.2, 0.9, n[1]) * (r < 0.025 ? 1 : 0.6) + 0.8 * sm(0.16, 0.0, above) + 0.35 * sm(0.3, 0.8, nz.simplex3(p[0] * 14, p[1] * 7, p[2] * 14)));
    o = mix3(o, mix3(c.moss, c.moss2, cl(0.5 + nz.simplex3(p[0] * 40, p[1] * 40, p[2] * 40))), cl(ms) * 0.85);
    o = mix3(o, c.lichen, sm(0.55, 0.7, nz.simplex3(p[0] * 30 + 7, p[1] * 22, p[2] * 30)) * 0.55);
    return mul3(o, 1 - 0.3 * sm(0.05, 0.0, above));
  };
  const woody = (h) => mul3(col(h), 1);

  // ── epiphytes & ornaments ──
  const bromeliad = (p, s, red = true) => {
    const nL = 12 + Math.floor(R() * 6), ph = R() * 6;
    const g0 = mix3(col('#4E7E2A'), col('#6E8E30'), R()), tipC = red ? col('#B8322A') : col('#C8A030');
    for (let i = 0; i < nL; i++) {
      const a = (i / nL) * Math.PI * 2 + R() * 0.4, rise = R.r(0.5, 1.4) * (i % 2 ? 1 : 0.75);
      const d = V.norm([Math.cos(a), rise, Math.sin(a)]);
      const pts = curve(p, d, s * R.r(0.8, 1.15), 5, [0, -1.4, 0]);
      const inner = i % 3 === 0 && red;
      ribbon(Fs, pts, sides(pts, [-Math.sin(a), 0, Math.cos(a)]), (u) => s * 0.12 * (1 - 0.75 * u), (u) => inner ? mix3(tipC, mul3(tipC, 0.7), u) : mix3(mul3(g0, 0.7), g0, u), { fold: 0.5, sway: 0.002, ph });
    }
    if (red) for (let i = 0; i < 5; i++) { const a = R() * 6.28; leaf4(Fs, V.add(p, [0, s * 0.1, 0]), V.norm([Math.cos(a) * 0.4, 1, Math.sin(a) * 0.4]), V.norm([Math.cos(a), 0.2, Math.sin(a)]), s * 0.5, s * 0.1, tipC, mul3(tipC, 1.15), 0.001, ph); }
  };
  const birdsNest = (p, s) => {
    const nL = 9 + Math.floor(R() * 5), ph = R() * 6, g0 = mix3(col('#5E9A2C'), col('#7AAE36'), R());
    for (let i = 0; i < nL; i++) {
      const a = (i / nL) * Math.PI * 2 + R() * 0.3, d = V.norm([Math.cos(a) * 0.55, 1, Math.sin(a) * 0.55]);
      const pts = curve(p, d, s * R.r(0.8, 1.2), 6, V.scale([Math.cos(a), -0.6, Math.sin(a)], 1.2));
      ribbon(Fs, pts, sides(pts, [-Math.sin(a), 0, Math.cos(a)]), (u) => s * 0.16 * Math.sin(Math.PI * Math.min(1, u * 0.9 + 0.1)), (u, sd) => mul3(g0, (0.7 + 0.35 * u) * (sd === 0 ? 0.75 : 1)), { fold: 0.4, sway: 0.003, ph });
    }
  };
  const orchid = (p, dirOut) => {
    const ph = R() * 6, fc = R.pick([col('#F2E8F2'), col('#D85AA8'), col('#F2E2A0'), col('#E890C8')]);
    for (let k = 0; k < 2; k++) {
      const a = R() * 6.28, pts = curve(p, V.norm([Math.cos(a), 0.3, Math.sin(a)]), 0.03, 3, [0, -0.6, 0]);
      ribbon(Fs, pts, sides(pts, [0, 1, 0]), (u) => 0.006 * (1 - 0.5 * u), () => col('#3E6A26'), { fold: 0.3, sway: 0.002, ph });
    }
    const spike = curve(p, V.norm(V.add(dirOut, [0, 0.6, 0])), 0.06, 6, [0, -1.2, 0]);
    for (let k = 2; k < spike.length; k++) {
      const q = spike[k], fr = 0.007 + 0.002 * R();
      const n0 = V.norm(V.add(dirOut, [0, 0.3, 0])), sdv = perp(n0), sd2 = V.cross(n0, sdv);
      const ctr = Fs.vert(q, n0, [0.004, ph], mul3(fc, 0.8));
      const ring = [];
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2, rr = i % 2 ? fr * 0.35 : fr;
        ring.push(Fs.vert(V.add(q, V.add(V.scale(sdv, Math.cos(a) * rr), V.scale(sd2, Math.sin(a) * rr))), n0, [0.004, ph], i % 2 ? fc : mul3(fc, 1.05)));
      }
      for (let i = 0; i < 10; i++) Fs.tri(ctr, ring[i], ring[(i + 1) % 10]);
    }
  };
  const mossTufts = (pts, r, count) => {
    for (let i = 0; i < count; i++) {
      const k = Math.floor(R() * (pts.length - 1)), t = R(), p = V.lerp(pts[k], pts[k + 1], t);
      const a = R() * 6.28, out = V.norm([Math.cos(a), R.r(0.2, 1.2), Math.sin(a)]);
      const q = V.add(p, V.scale(out, r * 0.95));
      const mc = mix3(c.moss, c.moss2, R());
      leaf4(F, q, V.norm(V.cross(out, [R.s(), R.s(), R.s()])), out, R.r(0.008, 0.016), 0.006, mul3(mc, 0.7), mc, 0, 0);
    }
  };
  // a liana: sagging rope between two points, wiggling, with sparse heart-shaped leaves
  const liana = (a, b, sag, r = 0.0035, leaves = true) => {
    const pts = [];
    const n = 28, len = V.len(V.sub(b, a));
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const q = V.lerp(a, b, t);
      q[1] -= sag * 4 * t * (1 - t);
      q[0] += 0.012 * Math.sin(t * 9 + a[0] * 20) * Math.sin(Math.PI * t); q[2] += 0.012 * Math.cos(t * 7 + a[2] * 20) * Math.sin(Math.PI * t);
      pts.push(q);
    }
    tubeB(bark, pts, () => r, (p, nn) => mix3(woody('#5A4A36'), c.moss, 0.3 * sm(0.3, 1, nn[1])), { radial: 4 });
    if (leaves) {
      const ph = R() * 6;
      for (let i = 2; i < n - 1; i++) {
        if (R() > 0.5) continue;
        const p = pts[i], a2 = R() * 6.28, nrm = V.norm([Math.cos(a2) * 0.6, 0.6, Math.sin(a2) * 0.6]);
        const lc = R.pick([col('#3E6E24'), col('#4E7E2A'), col('#2E5A1E')]);
        leaf4(Fs, p, V.norm([R.s(), -0.8, R.s()]), nrm, R.r(0.02, 0.032), 0.011, mul3(lc, 0.7), lc, 0.006, ph + i * 0.1);
      }
    }
    void len;
  };
  const aerialRoot = (top, len) => {
    const pts = [];
    for (let i = 0; i <= 10; i++) pts.push([top[0] + 0.004 * Math.sin(i * 1.3 + top[0] * 30), top[1] - len * i / 10, top[2] + 0.004 * Math.cos(i * 1.1)]);
    tubeB(bark, pts, (u) => 0.0016 * (1 - 0.4 * u), () => woody('#6A5640'), { radial: 3 });
  };

  // ── emergent giants: buttressed pale trunks, umbrella crowns ──
  const buttress = (x, z, y0, rb, nB, hB, reach, bc) => {
    for (let b = 0; b < nB; b++) {
      const a0 = (b / nB) * Math.PI * 2 + R.s() * 0.35, hb = hB * R.r(0.7, 1.15);
      let re = reach * R.r(0.7, 1.2);
      while (RIM && re > 0.03 && rrSdf(x + Math.cos(a0) * (rb + re), z + Math.sin(a0) * (rb + re), BOUND, BOUND, RAINFOREST_DIMS.slab.radius) > -0.05) re *= 0.9;
      const J = 10, S = 7, ids = [];
      for (let j = 0; j <= J; j++) {
        const v = j / J;                                  // 0 at the ground, 1 at the top of the fin
        const y = y0 - 0.01 + hb * v;
        const edge = rb + re * Math.pow(1 - v, 1.7);
        const row = [];
        for (let s = 0; s <= S; s++) {
          const u = s / S, rr = mix(rb * 0.5, edge, u);
          const a = a0 + 0.25 * Math.sin(u * 2.5 + b) * u + 0.05 * Math.sin(v * 6);
          const th = 0.012 * (1 - u * u) * (1 - 0.5 * v) + 0.0012;
          const cx = x + Math.cos(a) * rr, cz = z + Math.sin(a) * rr;
          const t = [-Math.sin(a), 0, Math.cos(a)];
          const yy = Math.max(y, H(cx, cz) - 0.006);
          row.push([[cx + t[0] * th, yy, cz + t[2] * th], [cx - t[0] * th, yy, cz - t[2] * th], t]);
        }
        ids.push(row);
      }
      const paint = barkPaint(bc, 1.3);
      const vid = [];
      for (let j = 0; j <= J; j++) for (let s = 0; s <= S; s++) {
        const [pa, pb, t] = ids[j][s];
        const na = t, nb = V.scale(t, -1);
        vid.push([bark.vert(pa, na, [0, 0], paint(pa, na, 0, 0.01)), bark.vert(pb, nb, [0, 0], paint(pb, nb, 0, 0.01))]);
      }
      const at = (j, s) => vid[j * (S + 1) + s];
      for (let j = 0; j < J; j++) for (let s = 0; s < S; s++) for (const side of [0, 1]) {
        const a = at(j, s)[side], b2 = at(j, s + 1)[side], cc = at(j + 1, s + 1)[side], d = at(j + 1, s)[side];
        bark.tri(a, b2, cc); bark.tri(a, cc, d);
      }
      for (let j = 0; j < J; j++) {                       // the outer edge joins both faces
        const a = at(j, S), b2 = at(j + 1, S);
        bark.tri(a[0], b2[0], b2[1]); bark.tri(a[0], b2[1], a[1]);
      }
      for (let s = 0; s < S; s++) {                       // the top of the fin
        const a = at(J, s), b2 = at(J, s + 1);
        bark.tri(a[0], b2[0], b2[1]); bark.tri(a[0], b2[1], a[1]);
      }
    }
  };
  // o (extended world LOD): depth, clumpN, leafK (leaf size), mossK, epi (false: no epiphytes / aerial roots)
  const emergent = (x, z, Ht, crownR, rb, o = {}) => {
    const y0 = H(x, z) - 0.02, bc = col(o.bark || '#A39C8C');
    const lean = [R.s() * 0.04, 1, R.s() * 0.04];
    const spec = {
      depth: o.depth ?? 4, seg: 30, trunkUp: 0.02, trunkWob: 0.015, up: 0.04, wob: 0.14, taper: 0.55, radK: 0.62, flare: 0.5, furrow: 0.04,
      angle: [0.5, 0.95], lenK: [0.55, 0.75], along: [0.6, 1], limbK: crownR / Ht * 1.0, flat: 0.25, minLen: 0.02,
      kids: (d, trunk) => (trunk ? 6 : 3), paint: barkPaint(bc, 1),
    };
    // the trunk carries its limbs only at the top (along 0.9..1)
    const sk = grow(bark, R, [x, y0, z], lean, Ht, rb, { ...spec, trunkAlong: [0.88, 1] });
    buttress(x, z, y0, rb * 0.95, o.fins ?? 6, 0.16 + rb * 1.6, 0.12 + rb * 1.8, bc);
    trunks.push({ x, z, r: rb, top: y0 + Ht, pts: sk.limbs[0].pts });
    occ.push([x, z, rb + 0.12]);
    // crown: flattish umbrella of dense clumps at the twig tips
    let cy = 0, cx = 0, czz = 0;
    for (const t of sk.tips) { cx += t.p[0]; cy += t.p[1]; czz += t.p[2]; }
    const k = sk.tips.length || 1, centre = [cx / k, cy / k - 0.02, czz / k];
    crowns.push([centre[0], centre[1], centre[2], crownR]);
    const cols = o.leaf || [col('#2E5A1E'), col('#3A6A24'), col('#456F28'), col('#335F22')];
    const ph = R() * 6;
    for (const t of sk.tips) {
      clump(Fs, R, t, { n: o.clumpN ?? 58, size: 0.027 * (o.leafK ?? 1), aspect: 0.42, spread: [0.075, 0.045, 0.075], cols, centre, Rc: crownR, sway: 0.007, phase: ph, shade0: 0.36 });
    }
    // perches for the macaws: the highest twig tips
    const top = sk.tips.slice().sort((a, b) => b.p[1] - a.p[1]).slice(0, 4);
    for (const t of top) perches.push([t.p[0], t.p[1] + 0.035, t.p[2]]);
    // epiphytes on the limbs and forks, lianas and aerial roots from the limbs
    for (const f of sk.forks) {
      if (f.r < 0.012 || o.epi === false) continue;
      const pick = R();
      if (pick < 0.45) bromeliad(V.add(f.p, [0, f.r * 0.6, 0]), R.r(0.05, 0.075), R() < 0.7);
      else if (pick < 0.75) birdsNest(V.add(f.p, [0, f.r * 0.5, 0]), R.r(0.06, 0.09));
      else orchid(V.add(f.p, [0, f.r * 0.5, 0]), V.norm([R.s(), 0, R.s()]));
    }
    for (const l of sk.limbs) {
      if (l.r < 0.008 || l.depth === spec.depth) continue;
      mossTufts(l.pts, l.r, Math.round(14 * (o.mossK ?? 1)));
      if (o.epi !== false && R() < 0.35) aerialRoot(l.pts[Math.floor(l.pts.length * 0.6)], R.r(0.3, 0.9));
    }
    mossTufts(sk.limbs[0].pts.slice(0, 6), rb * 0.9, Math.round(120 * (o.mossK ?? 1)));
    // a few epiphytes up the trunk
    for (let i = 0; i < (o.epi === false ? 0 : 3); i++) {
      const u = R.r(0.35, 0.8), pts = sk.limbs[0].pts, idx = Math.floor(u * (pts.length - 1)), a = R() * 6.28;
      const q = V.add(pts[idx], [Math.cos(a) * rb * 0.8, 0, Math.sin(a) * rb * 0.8]);
      if (R() < 0.5) birdsNest(q, R.r(0.05, 0.07)); else bromeliad(q, R.r(0.04, 0.06), true);
    }
    return { sk, centre };
  };

  // ── canopy trees (several species) ──
  const canopyTree = (x, z, Ht, crownR, rb, sp) => {
    const y0 = H(x, z) - 0.015, bc = col(sp.bark || '#8E8676');
    const spec = {
      depth: sp.depth ?? 4, seg: 34, trunkUp: 0.03, trunkWob: 0.04, up: sp.up ?? 0.12, wob: 0.18, taper: 0.6, radK: 0.64, flare: 0.35, furrow: 0.03,
      angle: sp.angle || [0.45, 0.9], lenK: [0.58, 0.78], along: [0.62, 1], limbK: crownR / Ht * (sp.limbK ?? 1.0), minLen: 0.02, flat: sp.flat ?? 0.1,
      kids: (d, trunk) => (trunk ? (sp.limbs ?? 4) : 3), paint: barkPaint(bc, 1),
    };
    const sk = grow(bark, R, [x, y0, z], [R.s() * 0.06, 1, R.s() * 0.06], Ht, rb, { ...spec, trunkAlong: [sp.alongTrunk ?? 0.78, 1] });
    trunks.push({ x, z, r: rb, top: y0 + Ht, pts: sk.limbs[0].pts });
    occ.push([x, z, rb + 0.08]);
    let cx = 0, cy = 0, czz = 0;
    for (const t of sk.tips) { cx += t.p[0]; cy += t.p[1]; czz += t.p[2]; }
    const k = sk.tips.length || 1, centre = [cx / k, cy / k - 0.03, czz / k];
    crowns.push([centre[0], centre[1], centre[2], crownR]);
    const ph = R() * 6;
    for (const t of sk.tips) {
      if (sp.kind === 'cecropia') {
        // big palmate leaves on long petioles at the candelabra tips, silvery undersides (shader)
        const nP = Math.max(3, Math.round(6 * (sp.tipK ?? 1)));   // tipK < 1: fewer, bigger leaves (extended-world LOD)
        for (let i = 0; i < nP; i++) {
          const a = (i / nP) * Math.PI * 2 + R() * 0.5;
          const pd = V.norm([Math.cos(a), R.r(-0.2, 0.5), Math.sin(a)]), pl = R.r(0.03, 0.05);
          const pp = V.add(t.p, V.scale(pd, pl));
          const nrm = V.norm([Math.cos(a) * 0.5, 1, Math.sin(a) * 0.5]);
          palmate(pp, nrm, R.r(0.045, 0.06) * (sp.leafK ?? 1), 8, sp.cols, ph);
        }
      } else if (sp.kind === 'legume') {
        // feathery: many small leaflets in flat sprays
        for (let s = 0; s < Math.max(1, Math.round(4 * (sp.tipK ?? 1))); s++) {
          const a = R() * 6.28, d = V.norm([Math.cos(a), 0.25, Math.sin(a)]);
          const pts = curve(V.add(t.p, [R.s() * 0.02, 0, R.s() * 0.02]), d, 0.07, 6, [0, -0.3, 0]);
          const sdv = sides(pts, [-Math.sin(a), 0, Math.cos(a)]);
          for (let i = 1; i < pts.length; i++) for (const sg of [-1, 1]) {
            const lc = mul3(R.pick(sp.cols), R.r(0.85, 1.1) * mix(0.6, 1, cl((pts[i][1] - centre[1]) / crownR + 0.6)));
            leaf4(Fs, pts[i], V.norm(V.add(V.scale(sdv[i], sg), [0, -0.15, 0])), [0, 1, 0], 0.016 * (sp.leafK ?? 1), 0.005 * (sp.leafK ?? 1), mul3(lc, 0.75), lc, 0.008, ph + i * 0.05);
          }
        }
      } else {
        clump(Fs, R, t, { n: sp.clumpN ?? 46, size: sp.leaf ?? 0.03, aspect: 0.42, spread: [0.07, 0.05, 0.07].map((v) => v * (sp.clumpK ?? 1)), cols: sp.cols, centre, Rc: crownR, sway: 0.008, phase: ph, shade0: 0.34 });
        if (sp.flush && R() < 0.4) clump(Fs, R, { ...t, p: V.add(t.p, [0, 0.03, 0]) }, { n: 10, size: 0.024, aspect: 0.4, spread: [0.035, 0.02, 0.035], cols: [col('#9A3E28'), col('#B0582E'), col('#8A4A2A')], centre, Rc: crownR, sway: 0.009, phase: ph, shade0: 0.8 });
        if (sp.flowers && R() < 0.8) {
          for (let i = 0; i < Math.round(9 * (sp.tipK ?? 1)); i++) {
            const q = V.add(t.p, [R.s() * 0.05, R.r(0, 0.04), R.s() * 0.05]), fc = R.pick(sp.flowers);
            const nrm = V.norm([R.s() * 0.4, 1, R.s() * 0.4]);
            for (let pt = 0; pt < 5; pt++) { const a = pt * 1.2566 + R() * 0.2; leaf4(Fs, q, V.norm(V.cross(nrm, [Math.cos(a), 0, Math.sin(a)])), nrm, 0.011, 0.006, mul3(fc, 0.85), fc, 0.008, ph); }
          }
        }
      }
    }
    for (const f of sk.forks) {
      if (sp.epi === false || f.r < 0.009 || R() > 0.55) continue;
      const pick = R();
      if (pick < 0.5) bromeliad(V.add(f.p, [0, f.r * 0.6, 0]), R.r(0.04, 0.06), R() < 0.6);
      else if (pick < 0.75) birdsNest(V.add(f.p, [0, f.r * 0.5, 0]), R.r(0.045, 0.07));
      else orchid(V.add(f.p, [0, f.r * 0.5, 0]), V.norm([R.s(), 0, R.s()]));
    }
    for (const l of sk.limbs) if (l.r > 0.008) mossTufts(l.pts, l.r, Math.round(8 * (sp.mossK ?? 1)));
    mossTufts(sk.limbs[0].pts, rb * 0.95, Math.round(60 * (sp.mossK ?? 1)));
    if (sp.epi !== false && R() < 0.6) aerialRoot(sk.limbs[Math.min(sk.limbs.length - 1, 1)].pts[3], R.r(0.2, 0.6));
    return { sk, centre };
  };
  function palmate(p, nrm, s, lobes, cols, ph) {
    const sdv = perp(nrm), sd2 = V.cross(nrm, sdv);
    const lc = mul3(R.pick(cols), R.r(0.85, 1.1));
    for (let i = 0; i < lobes; i++) {
      const a = (i / lobes) * Math.PI * 2 + R() * 0.15;
      let t = V.norm(V.add(V.scale(sdv, Math.cos(a)), V.scale(sd2, Math.sin(a))));
      t = V.norm(V.add(t, V.scale(nrm, -0.35)));
      leaf4(Fs, p, t, V.norm(V.add(nrm, V.scale(t, 0.3))), s * R.r(0.8, 1.1), s * 0.17, mul3(lc, 0.75), lc, 0.008, ph);
    }
  }

  // ── understory: palms, tree ferns, bananas, heliconias, elephant ears, monstera ──
  const frond = (p, dir, len, o) => {
    const pts = curve(p, dir, len, o.steps ?? 12, [0, -(o.droop ?? 1.3), 0]);
    const sdv = sides(pts, V.norm(V.cross([0, 1, 0], dir)));
    const ph = o.ph ?? R() * 6;
    ribbon(Fs, pts, sdv, () => o.rachis ?? 0.0018, () => o.rachisC, { fold: 0, sway: o.sway, ph });
    const n = pts.length;
    for (let i = 1; i < n; i++) {
      const u = i / (n - 1);
      const pl = len * (o.pinna ?? 0.3) * Math.pow(Math.sin(Math.PI * Math.min(1, 0.12 + u * 0.95)), 0.7);
      const t = V.norm(V.sub(pts[Math.min(n - 1, i + 1)], pts[i - 1]));
      for (const sg of [-1, 1]) {
        for (let r = 0; r < (o.perSeg ?? 2); r++) {
          const q = V.lerp(pts[i - 1], pts[i], (r + 0.5) / (o.perSeg ?? 2));
          const out = V.norm(V.add(V.add(V.scale(sdv[i], sg), V.scale(t, o.sweep ?? 0.45)), [0, -(o.pdroop ?? 0.5), 0]));
          const nrm = V.norm(V.cross(out, t)); const nn = nrm[1] < 0 ? V.scale(nrm, -1) : nrm;
          const lc = mul3(R.pick(o.cols), R.r(0.88, 1.1) * (o.shade ?? 1));
          leaf4(Fs, q, out, nn, pl * R.r(0.85, 1.1), pl * (o.aspect ?? 0.12), mul3(lc, 0.7), lc, o.sway * u, ph + u * 0.6);
        }
      }
    }
  };
  const palm = (x, z, Ht) => {
    const y0 = H(x, z) - 0.01, ph = R() * 6;
    const lean = [R.s() * 0.12, 1, R.s() * 0.12];
    const pts = curve([x, y0, z], lean, Ht, 12, [0, 0.12, 0]);
    const rb = 0.0085 + 0.003 * R();
    tubeB(bark, pts, (u) => rb * (1 - 0.25 * u) * (1 + 0.25 * Math.exp(-u * 20)), (p, n, u) => mul3(mix3(col('#8A8470'), col('#5E5A48'), 0.5 + 0.5 * Math.sin(p[1] * 260)), 0.9 + 0.2 * u), { radial: 8 });
    const top = pts[pts.length - 1];
    const shaft = curve(top, lean, 0.05, 4, [0, 0, 0]);
    tubeB(bark, shaft, (u) => rb * (1.25 - 0.4 * u), () => col('#5E7A34'), { radial: 8, cap: true });
    const crown = shaft[shaft.length - 1];
    const nF = 9 + Math.floor(R() * 4);
    const cols = [col('#3E7428'), col('#4C8230'), col('#36692A'), col('#578A34')];
    for (let i = 0; i < nF; i++) {
      const a = i * 2.39996 + R() * 0.3, rise = mix(1.2, -0.25, (i / nF)) + R.s() * 0.2;
      frond(crown, V.norm([Math.cos(a), rise, Math.sin(a)]), R.r(0.2, 0.27), { cols, rachisC: col('#5A7A30'), sway: 0.012, droop: 1.6, pinna: 0.32, aspect: 0.085, pdroop: 0.9, sweep: 0.35, ph: ph + i * 0.2, perSeg: 2, steps: 12 });
    }
    // fruit cluster below the crown shaft (açaí berries)
    for (let i = 0; i < 18; i++) {
      const q = V.add(top, [R.s() * 0.02, -R() * 0.03, R.s() * 0.02]);
      leaf4(Fs, q, [0, -1, 0], V.norm([R.s(), 0.3, R.s()]), 0.008, 0.004, col('#3A1A3A'), col('#5A2A4A'), 0.003, ph);
    }
    occ.push([x, z, 0.06]);
  };
  const treeFern = (x, z, Ht) => {
    const y0 = H(x, z) - 0.01, ph = R() * 6;
    const pts = curve([x, y0, z], [R.s() * 0.15, 1, R.s() * 0.15], Ht, 10, [R.s() * 0.2, 0.1, R.s() * 0.2]);
    tubeB(bark, pts, (u, a) => 0.016 * (1 + 0.3 * Math.exp(-u * 10)) * (1 + 0.12 * Math.sin(a * 9 + u * 40)), (p, n) => mix3(col('#3E2E20'), col('#5A4630'), cl(0.5 + nz.simplex3(p[0] * 90, p[1] * 90, p[2] * 90))), { radial: 9, cap: true, capColor: col('#4A3A26') });
    const top = pts[pts.length - 1];
    const nF = 11 + Math.floor(R() * 4), cols = [col('#4C8A2C'), col('#5E9A34'), col('#3F7A26')];
    for (let i = 0; i < nF; i++) {
      const a = i * 2.39996 + R() * 0.3, rise = R.r(0.15, 0.7);
      frond(top, V.norm([Math.cos(a), rise, Math.sin(a)]), R.r(0.17, 0.23), { cols, rachisC: col('#4A5A28'), sway: 0.01, droop: 1.5, pinna: 0.22, aspect: 0.2, pdroop: 0.25, sweep: 0.5, ph: ph + i * 0.2, perSeg: 3, steps: 14 });
    }
    // fiddleheads
    for (let i = 0; i < 3; i++) {
      const a = R() * 6.28, fpts = [];
      for (let k = 0; k <= 14; k++) { const t = k / 14, rr = 0.014 * (1 - t * 0.8); fpts.push(V.add(top, [Math.cos(a) * (0.01 + rr * Math.sin(t * 7)), 0.025 + rr * Math.cos(t * 7), Math.sin(a) * (0.01 + rr * Math.sin(t * 7))])); }
      tubeB(Fs, fpts, (u) => 0.0028 * (1 - 0.5 * u), () => col('#6A8A30'), { radial: 4, uv: [0.002, ph] });
    }
    occ.push([x, z, 0.05]);
  };
  const bigLeaf = (p, dir, len, wid, cols, o = {}) => {
    // banana / heliconia paddle leaf: arching midrib, wide blade, torn edges
    const pts = curve(p, dir, len, 12, [0, -(o.droop ?? 1.6), 0]);
    const sdv = sides(pts, V.norm(V.cross([0, 1, 0], dir)));
    const tear = new Set(), tearR = new Set();
    if (o.torn) for (let i = 2; i < 11; i++) { if (R() < 0.45) tear.add(i); if (R() < 0.45) tearR.add(i); }
    const lc = mul3(R.pick(cols), R.r(0.9, 1.1)), dryC = col('#8A7838');
    const old = o.old ? R.r(0.3, 0.8) : 0;
    ribbon(Fs, pts, sdv, (u) => wid * Math.pow(Math.sin(Math.PI * Math.min(1, 0.06 + u * 0.97)), 0.55),
      (u, sd) => { const e = sd === 0 ? 0.75 : 1; return mix3(mul3(lc, e * (0.75 + 0.3 * u)), dryC, old * sm(0.4, 1, u) * (sd === 0 ? 0.5 : 1)); },
      { fold: 0.18, sway: o.sway ?? 0.012, ph: o.ph ?? R() * 6, tornL: (i) => tear.has(i), tornR: (i) => tearR.has(i), swayPow: 1.3 });
  };
  const banana = (x, z, Ht) => {
    const y0 = H(x, z) - 0.01, ph = R() * 6;
    const stems = 1 + Math.floor(R() * 3);
    for (let s = 0; s < stems; s++) {
      const ox = x + (s ? R.s() * 0.05 : 0), oz = z + (s ? R.s() * 0.05 : 0), h = Ht * (s ? R.r(0.5, 0.8) : 1);
      const pts = curve([ox, y0, oz], [R.s() * 0.08, 1, R.s() * 0.08], h, 8, [0, 0, 0]);
      tubeB(bark, pts, (u) => 0.018 * (1 - 0.35 * u) * (h / Ht), (p, n, u) => mix3(col('#6A7A3A'), col('#8A7A4A'), cl(0.5 + nz.simplex3(p[0] * 60, p[1] * 30, p[2] * 60)) * (1 - u)), { radial: 9 });
      const top = pts[pts.length - 1];
      const nL = 6 + Math.floor(R() * 3), cols = [col('#5A9A32'), col('#6EAA3A'), col('#4E8A2C')];
      for (let i = 0; i < nL; i++) {
        const a = i * 2.39996 + R() * 0.4, rise = mix(1.5, 0.1, i / nL);
        bigLeaf(top, V.norm([Math.cos(a), rise, Math.sin(a)]), R.r(0.22, 0.3) * (h / Ht + 0.3) / 1.3, R.r(0.04, 0.05) * (h / Ht + 0.4) / 1.4, cols, { torn: true, old: i > nL - 3, ph: ph + i * 0.3, droop: 1.8 });
      }
    }
    occ.push([x, z, 0.08]);
  };
  const heliconia = (x, z) => {
    const y0 = H(x, z) - 0.005, ph = R() * 6, n = 4 + Math.floor(R() * 4);
    const cols = [col('#3E7A2A'), col('#4E8A30')];
    for (let s = 0; s < n; s++) {
      const a = R() * 6.28, ox = x + Math.cos(a) * R() * 0.05, oz = z + Math.sin(a) * R() * 0.05;
      const h = R.r(0.12, 0.24), stem = curve([ox, y0, oz], [R.s() * 0.15, 1, R.s() * 0.15], h, 6, [0, 0, 0]);
      ribbon(Fs, stem, sides(stem, [1, 0, 0]), () => 0.003, () => col('#4E7030'), { fold: 0, sway: 0.004, ph });
      const top = stem[stem.length - 1];
      bigLeaf(top, V.norm([Math.cos(a), 1.2, Math.sin(a)]), R.r(0.12, 0.17), R.r(0.022, 0.03), cols, { torn: R() < 0.4, ph, droop: 0.9, sway: 0.008 });
      if (s % 2 === 0) {
        // erect zig-zag inflorescence of boat-shaped red bracts tipped yellow
        const sp = curve(V.lerp(stem[2], stem[3], 0.5), [R.s() * 0.2, 1, R.s() * 0.2], 0.09, 7, [0, 0, 0]);
        for (let k = 1; k < sp.length; k++) {
          const sg = k % 2 ? 1 : -1, d = V.norm([Math.cos(a + 1.57) * sg, 0.7, Math.sin(a + 1.57) * sg]);
          const fc = col('#D23A1E');
          leaf4(Fs, sp[k], d, V.norm([Math.cos(a), 0.2, Math.sin(a)]), 0.03 * (1 - k * 0.07), 0.008, mul3(fc, 0.8), V.lerp(fc, col('#F0C030'), 0.35), 0.006, ph);
        }
      }
    }
    occ.push([x, z, 0.07]);
  };
  // arrow / heart-shaped blade built as a fan mesh (elephant ear, monstera with fenestration)
  const heartLeaf = (p, out, size, lc, o = {}) => {
    const up = [0, 1, 0];
    const t = V.norm(V.add(out, [0, -(o.tilt ?? 0.35), 0]));          // tip direction
    const sd = V.norm(V.cross(up, t)), nrm0 = V.norm(V.cross(t, sd));
    const A = 26, rings = [0.3, 0.62, 1];
    const P = [], Nn = [], U = [], C = [], I = [];
    const pos = (ang, rr) => {
      let f = 1 - 0.5 * Math.pow(Math.sin(ang / 2), 2);
      f += 0.16 * Math.exp(-Math.pow((Math.abs(ang) - 2.45) / 0.38, 2));
      f *= 1 - 0.85 * Math.exp(-Math.pow((Math.abs(ang) - Math.PI) / 0.22, 2));
      f += 0.12 * Math.exp(-Math.pow(ang / 0.16, 2));
      const lx = Math.cos(ang) * f * rr * size, ly = Math.sin(ang) * f * rr * size * 0.82;
      const droop = (o.droop ?? 0.35) * Math.max(0, lx / size) * Math.max(0, lx / size) * size, cup = 0.12 * Math.abs(ly) * (1 + 0.5 * rr);
      return V.add(p, V.add(V.add(V.scale(t, lx), V.scale(sd, ly)), V.scale(nrm0, cup - droop)));
    };
    const vein = (ang) => 0.88 + 0.22 * Math.pow(Math.abs(Math.cos(ang * 4.5)), 12);
    P.push(...p); Nn.push(...nrm0); U.push(o.sway ?? 0.008, o.ph ?? 0); C.push(...mul3(lc, 1.05));
    for (const rr of rings) for (let k = 0; k < A; k++) {
      const ang = -Math.PI + (k + 0.5) / A * Math.PI * 2;
      P.push(...pos(ang, rr)); Nn.push(...nrm0); U.push((o.sway ?? 0.008) * (0.4 + 0.6 * rr), o.ph ?? 0);
      C.push(...mul3(lc, (o.veins ? vein(ang) : 1) * (0.85 + 0.2 * rr)));
    }
    const gap = (ri, k) => o.fen && ((ri === 2 && (k % 4 === 1) && Math.abs(k - A / 2) > 1) || (ri === 1 && k % 5 === 2 && Math.abs(k - A / 2) > 2));
    for (let k = 0; k < A; k++) { const a = 1 + k, b = 1 + ((k + 1) % A); if (k === A - 1) continue; I.push(0, a, b); }
    for (let ri = 1; ri < rings.length; ri++) for (let k = 0; k < A - 1; k++) {
      if (gap(ri, k)) continue;
      const a = 1 + (ri - 1) * A + k, b = a + 1, cc = a + A, d = b + A;
      I.push(a, cc, d, a, d, b);
    }
    const m = rawMesh(P, Nn, U, C, I);
    E.computeNormals(m);
    const mN = m.normals;
    for (let i = 0; i < mN.length; i += 3) if (mN[i + 1] < -0.2) { mN[i] *= -1; mN[i + 1] *= -1; mN[i + 2] *= -1; }
    Fs.add(m, null, null, (pp, n, i) => [m.uvs[i * 2], m.uvs[i * 2 + 1]]);
  };
  const elephantEar = (x, z, s) => {
    const y0 = H(x, z) - 0.005, ph = R() * 6, n = 3 + Math.floor(R() * 4);
    const lc0 = R.pick([col('#2E5E24'), col('#3A6E2A'), col('#2A5222')]);
    for (let i = 0; i < n; i++) {
      const a = i * 2.39996 + R() * 0.5, d = V.norm([Math.cos(a) * 0.45, 1, Math.sin(a) * 0.45]);
      const pet = curve([x, y0, z], d, s * R.r(1.4, 2.1), 6, [Math.cos(a) * 0.6, -0.3, Math.sin(a) * 0.6]);
      ribbon(Fs, pet, sides(pet, [-Math.sin(a), 0, Math.cos(a)]), (u) => 0.003 * (1 - 0.4 * u), () => col('#4E6E2E'), { fold: 0.5, sway: 0.008, ph, swayPow: 2 });
      heartLeaf(pet[pet.length - 1], V.norm([Math.cos(a), 0, Math.sin(a)]), s * R.r(0.8, 1.15), mul3(lc0, R.r(0.9, 1.1)), { tilt: R.r(0.5, 1.1), sway: 0.01, ph, veins: true, droop: 0.2 });
    }
    occ.push([x, z, s * 1.4]);
  };
  const monsteraClimb = (tr) => {
    // a climbing vine stem up a trunk with fenestrated leaves facing outward
    const a0 = R() * 6.28, ph = R() * 6;
    const pts = [];
    for (let i = 0; i <= 18; i++) {
      const u = i / 18, idx = Math.min(tr.pts.length - 1, Math.floor(u * 0.5 * (tr.pts.length - 1)));
      const c0 = tr.pts[idx], a = a0 + u * 1.6;
      pts.push([c0[0] + Math.cos(a) * tr.r * 1.05, c0[1] + 0.02, c0[2] + Math.sin(a) * tr.r * 1.05]);
    }
    tubeB(bark, pts, () => 0.003, () => col('#4E6A2E'), { radial: 4 });
    for (let i = 2; i < pts.length; i += 2) {
      const u = i / 18, a = a0 + u * 1.6, out = [Math.cos(a), 0, Math.sin(a)];
      heartLeaf(V.add(pts[i], V.scale(out, 0.006)), out, R.r(0.04, 0.06) * (0.7 + 0.5 * u), mul3(col('#2E5A20'), R.r(0.9, 1.15)), { tilt: R.r(0.2, 0.6), sway: 0.005, ph, fen: true, droop: 0.15 });
    }
  };
  const groundMonstera = (x, z) => {
    const y0 = H(x, z), ph = R() * 6;
    for (let i = 0; i < 4; i++) {
      const a = i * 1.7 + R(), d = V.norm([Math.cos(a) * 0.6, 1, Math.sin(a) * 0.6]);
      const pet = curve([x, y0, z], d, R.r(0.07, 0.11), 5, [Math.cos(a) * 0.8, -0.5, Math.sin(a) * 0.8]);
      ribbon(Fs, pet, sides(pet, [-Math.sin(a), 0, Math.cos(a)]), () => 0.0025, () => col('#4E6E2E'), { fold: 0.5, sway: 0.006, ph, swayPow: 2 });
      heartLeaf(pet[pet.length - 1], [Math.cos(a), 0, Math.sin(a)], R.r(0.05, 0.07), mul3(col('#2E5A22'), R.r(0.9, 1.1)), { tilt: R.r(0.3, 0.7), sway: 0.008, ph, fen: true, droop: 0.25 });
    }
    occ.push([x, z, 0.08]);
  };
  const groundFern = (x, z, s, o = {}) => {   // o: nFK, steps, perSeg, aspectK (extended-world LOD)
    const y0 = H(x, z) - 0.003, ph = R() * 6, nF = Math.max(3, Math.round((7 + Math.floor(R() * 6)) * (o.nFK ?? 1)));
    const cols = R() < 0.5 ? [col('#4C8A2C'), col('#5A9632'), col('#3E7A26')] : [col('#5E8E2A'), col('#6E9A30'), col('#4E7E26')];
    for (let i = 0; i < nF; i++) {
      const a = i * 2.39996 + R() * 0.4;
      frond([x, y0, z], V.norm([Math.cos(a), R.r(0.6, 1.6), Math.sin(a)]), s * R.r(0.8, 1.2), { cols, rachisC: col('#4E6E2A'), sway: 0.006, droop: 2.0, pinna: 0.26, aspect: 0.22 * (o.aspectK ?? 1), pdroop: 0.2, sweep: 0.5, ph: ph + i * 0.3, perSeg: o.perSeg ?? 2, steps: o.steps ?? 9, shade: 0.85 });
    }
  };
  // prayer plant (Calathea): a low rosette of oval striped leaves on short petioles
  const prayer = (x, z, s) => {
    const y0 = H(x, z) - 0.002, ph = R() * 6, nL = 5 + Math.floor(R() * 5);
    const dk = R.pick([col('#24461E'), col('#2E5224'), col('#3A5E28')]), lt = R.pick([col('#6E9A48'), col('#8AAE5A'), col('#5E8A3E')]);
    for (let i = 0; i < nL; i++) {
      const a = i * 2.39996 + R() * 0.4, d = V.norm([Math.cos(a), R.r(0.6, 1.5), Math.sin(a)]);
      const pts = curve([x, y0, z], d, s * R.r(0.8, 1.2), 7, [Math.cos(a) * 0.8, -1.2, Math.sin(a) * 0.8]);
      const k0 = 2;
      const stem = pts.slice(0, k0 + 1), blade = pts.slice(k0);
      ribbon(Fs, stem, sides(stem, [-Math.sin(a), 0, Math.cos(a)]), () => 0.0015, () => mul3(dk, 0.8), { fold: 0, sway: 0.004, ph });
      ribbon(Fs, blade, sides(blade, [-Math.sin(a), 0, Math.cos(a)]), (u) => s * 0.3 * Math.pow(Math.sin(Math.PI * Math.min(1, 0.08 + u * 0.95)), 0.6),
        (u, sd) => (sd === 0 ? mul3(lt, 0.9) : (Math.floor(u * 9) % 2 ? dk : mix3(dk, lt, 0.55))), { fold: 0.15, sway: 0.006, ph });
    }
  };
  const seedling = (x, z) => {
    const y0 = H(x, z) - 0.002, ph = R() * 6, h = R.r(0.02, 0.06);
    const stem = curve([x, y0, z], [R.s() * 0.2, 1, R.s() * 0.2], h, 3, [0, 0, 0]);
    ribbon(F, stem, sides(stem, [1, 0, 0]), () => 0.0012, () => col('#4E6A2A'), { fold: 0, sway: 0.003, ph });
    const top = stem[stem.length - 1], nL = 2 + Math.floor(R() * 4), lc = R.pick([col('#4A7E2A'), col('#5E8E30'), col('#3A6A24'), col('#7A3A2A')]);
    for (let i = 0; i < nL; i++) { const a = i * 2.4 + R(); leaf4(F, top, V.norm([Math.cos(a), 0.2, Math.sin(a)]), V.norm([Math.cos(a) * 0.3, 1, Math.sin(a) * 0.3]), R.r(0.014, 0.026), 0.007, mul3(lc, 0.7), lc, 0.004, ph); }
  };

  // ── rock outcrop with the waterfall notch, stream rocks ──
  const rockPaint = (wetK) => (p, n) => {
    const v = 0.85 + 0.25 * nz.simplex3(p[0] * 40, p[1] * 40, p[2] * 40);
    let o = mul3(mix3(c.rock, c.rockDark, cl(0.5 + nz.simplex3(p[0] * 9, p[1] * 9, p[2] * 9))), v);
    const ms = sm(0.35, 0.85, n[1] + 0.45 * nz.simplex3(p[0] * 12, p[1] * 12, p[2] * 12));
    o = mix3(o, mix3(c.moss, c.moss2, cl(0.5 + nz.simplex3(p[0] * 50, p[1] * 50, p[2] * 50))), ms * 0.8);
    const w = wetK(p);
    return mul3(o, 1 - 0.45 * w);
  };
  const lipW = (p) => Math.exp(-Math.pow(Math.hypot(p[0] - LIP[0], p[2] - LIP[1]) / 0.12, 2)) + (p[1] < L + 0.03 ? 0.6 : 0);
  const addRock = (x, z, rx, ry, rz, yaw, sink = 0.35, wet = lipW) => {
    const m = rockMesh(R, nz, rx, ry, rz, 3);
    const y = H(x, z) + ry * (0.62 - sink);
    rocks.add(m, M4.trs([x, y, z], [R.s() * 0.15, yaw, R.s() * 0.15], [1, 1, 1]), rockPaint(wet));
    occ.push([x, z, Math.max(rx, rz) * 0.9]);
    return [x, y + ry * 0.6, z];
  };
  // outcrop: a stack of big boulders, a notch between the two top ones where the water leaves
  const gl = shape.land(LIP[0], LIP[1]);
  addRock(-0.78, -0.62, 0.2, 0.2, 0.17, 0.4, 0.15);
  addRock(-0.56, -0.8, 0.19, 0.19, 0.17, 1.2, 0.15);
  addRock(-0.82, -0.86, 0.22, 0.26, 0.2, 2.0, 0.05);
  addRock(-0.68, -0.7, 0.16, 0.25, 0.15, 0.8, 0.0);
  addRock(-0.45, -0.62, 0.1, 0.09, 0.09, 0.3, 0.3);
  addRock(-0.72, -0.48, 0.11, 0.08, 0.1, 1.6, 0.3);
  addRock(-0.95, -0.55, 0.12, 0.12, 0.11, 0.1, 0.2);
  addRock(-0.5, -0.97, 0.12, 0.11, 0.12, 2.6, 0.2);
  // the lip: a flat ledge stone the water pours over
  const lipTop = gl + 0.2;
  rocks.add(rockMesh(R, nz, 0.07, 0.03, 0.06, 2), M4.trs([LIP[0] - 0.035, lipTop - 0.02, LIP[1] - 0.035], [0, 0.78, 0], [1, 1, 1]), rockPaint(() => 1));
  // stream-side rocks and stepping stones
  for (let i = 0; i < 26; i++) {
    const s = R.r(0.08, 0.95) * shape.stream.total, q = shape.stream.at(s), f = shape.stream.near(q[0], q[1]);
    const side = R() < 0.5 ? -1 : 1, off = R.r(0.8, 1.6) * 0.09;
    const x = q[0] - f.t[1] * off * side, z = q[1] + f.t[0] * off * side;
    if (!inside(x, z, 0.08) || !free(x, z, 0.03)) continue;
    const r0 = R.r(0.022, 0.055);
    addRock(x, z, r0 * R.r(1, 1.4), r0 * R.r(0.55, 0.85), r0, R() * 6, 0.35, (p) => (p[1] < L + 0.02 ? 1 : 0.25));
  }
  // pebbles in the bed
  const peb = E.icosphere({ radius: 1, detail: 1 });
  for (let i = 0, made = 0; i < 4000 && made < 420; i++) {
    const x = R.r(-hw, hw), z = R.r(-hw, hw);
    if (!inside(x, z, 0.03)) continue;
    const y = H(x, z);
    if (y > L + 0.008) continue;
    const s = R.r(0.006, 0.016);
    const pc = mix3(c.pebble, c.rock, R()).map((v) => v * R.r(0.75, 1.15));
    rocks.add(peb, M4.trs([x, y + s * 0.1, z], [R() * 0.5, R() * 6, R() * 0.5], [s * R.r(1, 1.5), s * R.r(0.4, 0.7), s]), () => pc);
    made++;
  }

  // ── the trees ──
  const em = [
    emergent(-0.22, -0.88, 1.52, 0.46, 0.066, { fins: 7 }),
    emergent(0.66, -0.6, 1.42, 0.44, 0.06, { fins: 6, leaf: [col('#3A6624'), col('#4A7428'), col('#2E5A1E'), col('#55802E')] }),
    emergent(-0.8, 0.7, 1.3, 0.38, 0.056, { fins: 5, bark: '#968E80' }),
  ];
  const SPEC = {
    dark: { cols: [col('#24481A'), col('#2E5620'), col('#3A6424'), col('#2A4E1C')], bark: '#7E7668', flush: true },
    lime: { cols: [col('#5E8A2A'), col('#6E9630'), col('#7EA238'), col('#557E28')], bark: '#8A8270', leaf: 0.022, clumpN: 40 },
    legume: { kind: 'legume', cols: [col('#5A8A2C'), col('#6A9634'), col('#4E7E28')], bark: '#7A6E5C', depth: 4, flat: 0.35, up: 0.05 },
    cecropia: { kind: 'cecropia', cols: [col('#3E6A2A'), col('#4A7630'), col('#56803A')], bark: '#B8B4A6', depth: 3, limbs: 4, angle: [0.35, 0.6], up: 0.3, alongTrunk: 0.7, limbK: 0.9 },
    bloom: { cols: [col('#2E5420'), col('#3A6226')], bark: '#7A7062', flowers: [col('#F08A2A'), col('#F2A03A'), col('#E8702A')], clumpN: 24 },
  };
  const can = [
    [0.18, -0.62, 1.0, 0.3, 0.04, 'dark'], [0.95, -0.1, 0.92, 0.27, 0.036, 'lime'], [0.84, -0.9, 0.9, 0.26, 0.032, 'cecropia'],
    [-0.98, -0.28, 0.85, 0.24, 0.028, 'legume'], [0.55, 0.12, 0.78, 0.24, 0.026, 'bloom'],
    [-0.32, 0.42, 0.7, 0.22, 0.024, 'cecropia'], [0.38, -0.98, 0.95, 0.26, 0.03, 'legume'],
    [0.98, 0.42, 0.72, 0.22, 0.024, 'dark'],
  ];
  const cans = [];
  for (const [x, z, h, cr, rb, sp] of can) cans.push(canopyTree(x, z, h, cr, rb, SPEC[sp]));
  // sub-canopy: smaller dark-crowned trees filling the gaps between the big crowns
  SPEC.sub = { cols: [col('#2A5020'), col('#345C24'), col('#3E6628')], bark: '#6E685A', depth: 3, limbs: 3, clumpN: 40, leaf: 0.028, clumpK: 0.85 };
  for (const [x, z, h, cr] of [[0.02, -0.98, 0.55, 0.18], [0.92, -0.5, 0.5, 0.17], [-0.72, -0.22, 0.5, 0.17], [0.7, 0.62, 0.42, 0.15], [-0.55, 0.28, 0.45, 0.16], [0.35, -0.4, 0.5, 0.17], [-1.0, 0.25, 0.5, 0.16]]) {
    if (free(x, z, 0.05) && dry(x, z, 0.03)) cans.push(canopyTree(x, z, h, cr, 0.018, SPEC.sub));
  }

  // monstera climbing two of the trunks, lianas between crowns, curtains of aerial roots
  monsteraClimb(trunks[0]); monsteraClimb(trunks[2]); monsteraClimb(trunks[3]);
  const limbPt = (t) => { const l = t.sk.limbs[1 + Math.floor(R() * Math.min(4, t.sk.limbs.length - 1))]; return l.pts[Math.floor(l.pts.length * R.r(0.3, 0.8))]; };
  const all = [...em, ...cans];
  for (let i = 0; i < 16; i++) {
    const a = R.pick(all), b = R.pick(all);
    if (a === b) continue;
    const pa = limbPt(a), pb = limbPt(b), d = V.len(V.sub(pa, pb));
    if (d > 0.9 || d < 0.2) continue;
    liana(pa, pb, R.r(0.1, 0.3) * d + 0.05, R.r(0.0025, 0.0045));
  }
  for (let i = 0; i < 8; i++) {
    // lianas dropping from a limb to the forest floor
    const a = R.pick(all), pa = limbPt(a), x = pa[0] + R.s() * 0.12, z = pa[2] + R.s() * 0.12;
    if (!inside(x, z) || !dry(x, z)) continue;
    liana(pa, [x, H(x, z) - 0.005, z], 0.06, R.r(0.003, 0.005), R() < 0.6);
  }

  // understory placement (avoiding trunks, rocks and water), clustered
  const tryPlace = (n, rad, fn, ok = () => true, tries = 600) => {
    let made = 0;
    for (let i = 0; i < tries && made < n; i++) {
      const x = R.r(-hw, hw), z = R.r(-hw, hw);
      if (!inside(x, z, rad + 0.03) || !dry(x, z, 0.025) || !free(x, z, rad) || !ok(x, z)) continue;
      fn(x, z); made++;
    }
  };
  const nearCam = (x, z) => x * 0.58 + z * 0.81;               // > 0.6: the front of the view (keep it low)
  for (const [x, z, h] of [[0.62, 0.55, 0.6], [0.8, 0.78, 0.52], [-0.5, 0.98, 0.7], [0.42, -0.22, 0.72], [-0.66, 0.2, 0.62], [0.05, -0.32, 0.76], [-0.15, 0.85, 0.48]]) {
    if (free(x, z, 0.04) && dry(x, z)) palm(x, z, h);
  }
  for (const [x, z, h] of [[0.38, 0.86, 0.3], [-0.42, 0.72, 0.38], [0.72, -0.3, 0.42], [-0.08, -0.62, 0.36], [0.85, 0.18, 0.34], [-0.75, 0.42, 0.28]]) {
    if (free(x, z, 0.04) && dry(x, z)) treeFern(x, z, h);
  }
  for (const [x, z, h] of [[0.76, 0.34, 0.22], [-0.3, 0.98, 0.2], [0.32, 0.02, 0.24], [0.98, -0.5, 0.2]]) {
    if (free(x, z, 0.05) && dry(x, z)) banana(x, z, h);
  }
  for (const [x, z] of [[0.46, 0.66], [-0.46, 0.5], [0.62, -0.95], [0.08, 0.62], [-0.82, 0.62]]) if (free(x, z, 0.05) && dry(x, z)) heliconia(x, z);
  tryPlace(9, 0.06, (x, z) => elephantEar(x, z, R.r(0.05, 0.075)), (x, z) => shape.wetness(x, z) > 0.05 || R() < 0.3);
  tryPlace(6, 0.07, groundMonstera);
  tryPlace(70, 0.035, (x, z) => groundFern(x, z, R.r(0.07, 0.12)), (x, z) => nearCam(x, z) < 1.25);
  tryPlace(60, 0.02, (x, z) => groundFern(x, z, R.r(0.045, 0.07)), () => true, 900);
  tryPlace(150, 0.025, (x, z) => prayer(x, z, R.r(0.045, 0.07)), () => true, 1500);
  tryPlace(70, 0.02, (x, z) => groundFern(x, z, R.r(0.05, 0.08)), (x, z) => nearCam(x, z) > 0.2, 1200);
  for (let i = 0; i < 1400; i++) { const x = R.r(-hw, hw), z = R.r(-hw, hw); if (inside(x, z) && dry(x, z) && free(x, z, 0.0)) seedling(x, z); }
  // selaginella / moss carpet: tiny bright leaves in patches over the floor and on the banks
  const mossAt = (x, z, y, k = 1) => {
    const a = R() * 6.28, mc = mul3(R.pick([c.moss, c.moss2, col('#5E8A2E'), col('#3E6626')]), R.r(0.8, 1.15));
    leaf4(F, [x, y + 0.002, z], [Math.cos(a), 0.35, Math.sin(a)], V.norm([R.s() * 0.4, 1, R.s() * 0.4]), R.r(0.008, 0.014) * k, 0.004 * k, mul3(mc, 0.7), mc, 0.0008, R() * 6);
  };
  for (let i = 0, made = 0; i < 60000 && made < 22000; i++) {
    const x = R.r(-hw, hw), z = R.r(-hw, hw);
    if (!inside(x, z, 0.01)) continue;
    const y = H(x, z);
    if (y < L + 0.004) continue;
    const patch = nz.fbm2(x * 3.1 + 2, z * 3.1 - 7, { octaves: 3 }) + 0.35 * shape.wetness(x, z);
    if (patch < 0.05 + 0.25 * R()) continue;
    mossAt(x, z, y);
    made++;
  }
  // epiphytes on the outcrop
  for (let i = 0; i < 6; i++) { const a = R() * 6.28, x = OUTCROP.x + Math.cos(a) * 0.18, z = OUTCROP.z + Math.sin(a) * 0.18; groundFern(x, z, R.r(0.06, 0.09)); }

  // ── fallen log over the stream, surface roots, leaf litter ──
  {
    const a = [-0.2, 0, 0.36], b = [0.42, 0, 0.18];
    a[1] = H(a[0], a[2]) + 0.02; b[1] = H(b[0], b[2]) + 0.02;
    const pts = [];
    for (let i = 0; i <= 16; i++) { const t = i / 16, q = V.lerp(a, b, t); q[1] = Math.max(q[1], L + 0.04) + 0.004 * Math.sin(t * 9); pts.push(q); }
    const lp = barkPaint(col('#6E6252'), 1.6);
    tubeB(bark, pts, (u, an) => 0.034 * (1 - 0.15 * u) * (1 + 0.06 * Math.sin(an * 6 + u * 20)), (p, n, u) => lp(p, n, u, 0.02), { radial: 14, cap: true, capColor: col('#8A6A48') });
    // shelf fungi on the log and on two trunks
    const shelf = (p, out, s, fc) => {
      const sd = V.norm(V.cross([0, 1, 0], out)), ctr = Fs.vert(V.add(p, [0, 0.002, 0]), [0, 1, 0], [0, 0], mul3(fc, 1.1));
      const ring = [];
      for (let k = 0; k <= 8; k++) { const t = k / 8 * Math.PI; ring.push(Fs.vert(V.add(p, V.add(V.scale(sd, Math.cos(t) * s), V.scale(out, Math.sin(t) * s * 0.8))), [0, 1, 0], [0, 0], k % 2 ? fc : mul3(fc, 0.85))); }
      for (let k = 0; k < 8; k++) Fs.tri(ctr, ring[k], ring[k + 1]);
    };
    for (let i = 0; i < 9; i++) {
      const t = R.r(0.1, 0.9), q = V.lerp(pts[Math.floor(t * 16)], pts[Math.ceil(t * 16)], 0.5), ang = R() < 0.5 ? 1 : -1;
      const out = V.norm([-(b[2] - a[2]) * ang, 0, (b[0] - a[0]) * ang]);
      shelf(V.add(q, V.add(V.scale(out, 0.03), [0, R.r(-0.01, 0.012), 0])), out, R.r(0.012, 0.02), R.pick([col('#C89A5A'), col('#D8B878'), col('#B8743A')]));
    }
    for (let i = 0; i < 5; i++) { const q = pts[2 + Math.floor(R() * 12)]; groundFern(q[0], q[2], 0.05); }
    mossTufts(pts, 0.032, 260);
    for (const tr of trunks.slice(3, 6)) for (let i = 0; i < 3; i++) {
      const pp = tr.pts[1 + Math.floor(R() * 3)], a2 = R() * 6.28, out = [Math.cos(a2), 0, Math.sin(a2)];
      shelf(V.add(pp, V.scale(out, tr.r * 1.05)), out, R.r(0.01, 0.018), col('#D8C090'));
    }
  }
  // surface roots creeping from the canopy trunks
  for (const tr of trunks) {
    const nR = tr.r > 0.04 ? 0 : 6;
    for (let i = 0; i < nR; i++) {
      let a = (i / nR) * Math.PI * 2 + R.s() * 0.4, x = tr.x, z = tr.z;
      const pts = [[x, H(x, z) + 0.004, z]];
      const len = R.r(0.1, 0.22);
      for (let s = 0; s < len; s += 0.015) { a += R.s() * 0.3; x += Math.cos(a) * 0.015; z += Math.sin(a) * 0.015; if (!inside(x, z, 0.02)) break; pts.push([x, Math.max(H(x, z), L + 0.005) + 0.003 * (1 - s / len), z]); }
      if (pts.length < 3) continue;
      tubeB(bark, pts, (u) => tr.r * 0.32 * (1 - 0.8 * u) + 0.0012, (p, n) => barkPaint(col('#7A6E5E'), 1.4)(p, n, 0, 0.01), { radial: 5 });
    }
  }
  // leaf litter: dead leaves flat on the floor (browns, ochres, a few yellow and red)
  const litC = [col('#4E3A24'), col('#664A2A'), col('#4A3420'), col('#6E5630'), col('#5E3420'), col('#7E6634'), col('#3E3424')];
  const litterAt = (x, z, y, k = 1) => {
    const a = R() * 6.28, nrm = V.norm([R.s() * 0.25, 1, R.s() * 0.25]), lc = mul3(R.pick(litC), R.r(0.7, 1.05));
    leaf4(F, [x, y + 0.0025, z], [Math.cos(a), 0, Math.sin(a)], nrm, R.r(0.012, 0.024) * k, R.r(0.004, 0.008) * k, mul3(lc, 0.85), lc, 0, 0);
  };
  for (let i = 0, made = 0; i < 40000 && made < 14000; i++) {
    const x = R.r(-hw, hw), z = R.r(-hw, hw);
    if (!inside(x, z, 0.012)) continue;
    const y = H(x, z);
    if (y < L + 0.006) continue;
    litterAt(x, z, y);
    made++;
  }
  // the generators, for the extended world (scenes/rainforest-extended.js): same species, painters and rules
  const api = {
    setRandom: (r) => { R = r; }, setHeight: (h) => { H = h; }, setRim: (on) => { RIM = on; }, rng,
    emergent, canopyTree, SPEC, palm, treeFern, banana, heliconia, elephantEar, groundMonstera, groundFern, prayer, seedling, addRock,
    liana, mossAt, litterAt, mossTufts, bromeliad, birdsNest, monsteraClimb, aerialRoot, c, trunks, crowns, occ, free, bark, rocks, Fs, F, L,
  };
  return { bark, rocks, Fs, F, crowns, perches, trunks, lipTop, api };
}

// waterfall ribbons from the lip to the pool (uv.x across, uv.y along 0..1)
function buildFall(lipTop, wl) {
  const P = [], N = [], U = [], C = [], I = [];
  const d = V.norm([0.55, 0, 0.83]), sd = [-d[2], 0, d[0]];
  const start = [LIP[0], lipTop + 0.005, LIP[1]];
  const strands = [[0, 0.075, 1], [-0.045, 0.03, 0.85], [0.05, 0.025, 0.9]];
  for (const [off, w, k] of strands) {
    const b = P.length / 3, S = 22, A = 6;
    for (let j = 0; j <= S; j++) {
      const s = j / S, drop = (start[1] - wl + 0.01) * s;
      const out = 0.06 * Math.sqrt(s) * k + 0.01 * s;
      const c = [start[0] + d[0] * out + sd[0] * off, start[1] - drop, start[2] + d[2] * out + sd[2] * off];
      const ww = w * (1 + 0.5 * s);
      for (let i = 0; i <= A; i++) {
        const u = i / A, bend = 0.012 * Math.sin(u * Math.PI);
        const p = [c[0] + sd[0] * (u - 0.5) * ww + d[0] * bend, c[1], c[2] + sd[2] * (u - 0.5) * ww + d[2] * bend];
        P.push(...p); N.push(...d); U.push(u, s); C.push(1, 1, 1);
      }
    }
    for (let j = 0; j < S; j++) for (let i = 0; i < A; i++) { const a = b + j * (A + 1) + i; I.push(a, a + 1, a + A + 2, a, a + A + 2, a + A + 1); }
  }
  return rawMesh(P, N, U, C, I);
}

// flyers: a butterfly (4 wings + body) and a macaw (body, head, beak, tail, 2 wings). uv.x = wing side, colour = (A->B mix, brightness, special)
function buildButterflyMesh() {
  const P = [], N = [], U = [], C = [], I = [];
  const v = (p, side, cc) => { P.push(...p); N.push(0, 1, 0); U.push(side, 0); C.push(...cc); return P.length / 3 - 1; };
  for (const side of [-1, 1]) {
    // forewing and hindwing fans
    const fans = [[[0.0, 0, 0.1], [[0.5, 0.35], [0.95, 0.55], [1.0, 0.25], [0.8, -0.05], [0.35, -0.08]]], [[0.0, 0, -0.05], [[0.35, -0.12], [0.75, -0.3], [0.7, -0.62], [0.35, -0.7], [0.1, -0.45]]]];
    for (const [o, ring] of fans) {
      const c0 = v([o[0], 0, o[2]], side, [0, 1, 0]);
      const ids = ring.map(([x, z], k) => v([side * x, 0, z], side, [k === 1 || k === 2 ? 1 : 0.55, 1, 0]));
      for (let k = 0; k < ids.length - 1; k++) I.push(c0, ids[k], ids[k + 1]);
      I.push(c0, ids[ids.length - 1], ids[0]);
    }
  }
  const b0 = P.length / 3;
  for (const [x, y, z] of [[0.05, 0.02, 0.35], [-0.05, 0.02, 0.35], [0.04, 0.03, -0.6], [-0.04, 0.03, -0.6]]) v([x, y, z], 0, [0, 0.25, 2]);
  I.push(b0, b0 + 1, b0 + 2, b0 + 1, b0 + 3, b0 + 2);
  const m = rawMesh(P, N, U, C, I);
  return m;
}
function buildBirdMesh() {
  const B = new Batch();
  // body along +z (local), unit length ~1
  const body = E.lathe([[0, -0.5], [0.09, -0.4], [0.13, -0.1], [0.12, 0.15], [0.09, 0.3], [0, 0.36]], { segments: 10 });
  B.add(body, M4.rotX(Math.PI / 2), (p) => [0, 1, 0], () => [0, 0]);
  const head = E.icosphere({ radius: 0.09, detail: 1 });
  B.add(head, M4.trs([0, 0.05, 0.4], [0, 0, 0], [1, 1, 1.1]), () => [0, 1, 0], () => [0, 0]);
  const beak = E.lathe([[0, 0], [0.045, 0.0], [0.03, 0.06], [0, 0.11]], { segments: 6 });
  B.add(beak, M4.multiply(M4.trs([0, 0.03, 0.47], [0, 0, 0], [1, 1, 1]), M4.rotX(Math.PI / 2 + 0.5)), () => [0, 0.9, 2], () => [0, 0]);
  // long tail
  const tl = [[0.0, -0.4], [0.06, -0.45], [0.03, -1.15], [0, -1.2], [-0.03, -1.15], [-0.06, -0.45]];
  const tc = B.vert([0, 0, -0.45], [0, 1, 0], [0, 0], [0.6, 1, 0]);
  const tids = tl.map(([x, z]) => B.vert([x, 0, z], [0, 1, 0], [0, 0], [z < -0.9 ? 1 : 0.2, 1, 0]));
  for (let k = 0; k < tids.length; k++) B.tri(tc, tids[k], tids[(k + 1) % tids.length]);
  // wings: tapered, shoulder red -> yellow band -> blue flight feathers
  for (const side of [-1, 1]) {
    const span = [[0.1, 0.12], [0.1, -0.15], [0.45, 0.1], [0.45, -0.2], [0.85, 0.02], [0.8, -0.24], [1.15, -0.12]];
    const ids = span.map(([x, z], k) => B.vert([side * x, 0.02, z], [0, 1, 0], [side, 0], k < 2 ? [0, 1, 0] : k < 4 ? [0, 1, 1] : [1, 1, 0]));
    B.tri(ids[0], ids[1], ids[2]); B.tri(ids[1], ids[3], ids[2]); B.tri(ids[2], ids[3], ids[4]); B.tri(ids[3], ids[5], ids[4]); B.tri(ids[4], ids[5], ids[6]);
  }
  return B.mesh();
}

// ───────────────────────────── WGSL ─────────────────────────────
const FOLIAGE_COMMON = /* wgsl */`
struct Wind { a: vec4f, b: vec4f, c: vec4f, d: vec4f };
// a: dir x, dir z, strength, time scale; b: gust boost, flutter, translucency, roughness
// c: gust-front origin x, z (world), start time, amplitude; d: specular, underside tint rgb
@group(1) @binding(0) var<uniform> W: Wind;
fn swayOff(p: vec3f, n: vec3f, amt: f32, ph: f32) -> vec3f {
  let T = F.camPos.w;
  let t = T * W.a.w;
  let d = normalize(vec2f(W.a.x, W.a.y) + vec2f(1e-5, 0.0));
  let tr = dot(p.xz, d) * 3.0;
  let gust = 0.55 + 0.45 * sin(t * 0.7 - tr) * sin(t * 0.31 + 1.3 - tr * 0.5);
  let s1 = sin(t * 2.1 + ph - tr * 2.0);
  let s2 = sin(t * 3.3 + ph * 1.7);
  let k = amt * W.a.z * (1.0 + W.b.x);
  var h = d * k * (gust * 0.8 + 0.35 * s1) + vec2f(-d.y, d.x) * k * 0.3 * s2;
  var dy = -0.25 * k * gust;
  // a gust front running outward from the tap point: the canopy shakes as it passes
  let age = T - W.c.z;
  if (age > 0.0 && age < 9.0 && W.c.w > 0.0) {
    let rv = p.xz - W.c.xy;
    let r = length(rv);
    let x = (r - age * 1.25) / 0.38;
    let front = exp(-x * x) * exp(-age * 0.3) * W.c.w;
    let rd = rv / max(r, 1e-3);
    let shake = sin(T * 12.0 + ph * 4.0 + r * 9.0);
    h += (rd * 1.4 + d * 0.8) * amt * front * (1.2 + 0.9 * shake) * 2.4;
    dy -= amt * front * 0.5;
  }
  let fl = n * amt * W.b.y * sin(t * 7.0 + ph * 3.0) * (1.0 + W.b.x);
  return vec3f(h.x, dy, h.y) + fl;
}
`;
const FOLIAGE_WGSL = FOLIAGE_COMMON + /* wgsl */`
struct FO { @builtin(position) pos: vec4f, @location(0) wp: vec3f, @location(1) n: vec3f, @location(2) col: vec3f };
@vertex fn vs_fol(@location(0) p: vec3f, @location(1) n: vec3f, @location(2) uv: vec2f, @location(3) col: vec3f) -> FO {
  var o: FO;
  let w = p + swayOff(p, n, uv.x, uv.y);
  o.wp = w; o.n = n; o.col = col;
  o.pos = F.viewProj * vec4f(w, 1.0);
  return o;
}
@fragment fn fs_fol(v: FO, @builtin(front_facing) ff: bool) -> @location(0) vec4f {
  var N = normalize(v.n);
  var base = v.col;
  if (!ff) { N = -N; base = base * W.d.yzw; }
  let Vd = normalize(F.camPos.xyz - v.wp);
  let sh = shadowAt(v.wp, N, v.pos.xy);
  var s: Surf;
  s.base = base; s.rough = W.b.w; s.metal = 0.0; s.cc = 0.0; s.ccr = 0.3; s.spec = W.d.x;
  var c = shadeLit(v.wp, N, Vd, s, sh);
  // light through the leaf (back-lit translucency)
  let L = normalize(F.sunDir.xyz);
  let back = sat(dot(-N, L)) * W.b.z;
  c += base * F.sunColor.rgb * back * sh * 0.35 * (0.4 + 0.6 * pow(sat(dot(-Vd, L)), 2.0));
  return vec4f(fogMix(c, v.wp), 1.0);
}
`;
const FOLIAGE_SHADOW_WGSL = FOLIAGE_COMMON + /* wgsl */`
@vertex fn vs_fols(@location(0) p: vec3f, @location(1) n: vec3f, @location(2) uv: vec2f) -> @builtin(position) vec4f {
  return F.lightViewProj * vec4f(p + swayOff(p, n, uv.x, uv.y), 1.0);
}
`;

const PARTICLE_WGSL = /* wgsl */`
struct PUni {
  box: vec4f,     // half width, half depth, ground y (world), canopy top y (world)
  cnt: vec4f,     // falling leaves, motes, mist, shaft quads
  cnt2: vec4f,    // drips, spray, gust leaves, crown count
  wind: vec4f,    // dir x, dir z, gust start time, gust strength
  sun: vec4f,     // sun dir (unit), shaft intensity
  spray: vec4f,   // waterfall plunge xyz (world), strength
  splash: vec4f,  // last water tap xyz (world), start time
  leafA: vec4f,   // falling leaf colour A (linear), mist strength
  leafB: vec4f,   // colour B, mote strength
  leafC: vec4f,   // accent colour, accent share
  mistY: vec4f,   // low mist y, mid mist y, high mist y, 0
  shaftC: vec4f,  // shaft colour (linear), 0
  crowns: array<vec4f, 16>,
  shafts: array<vec4f, 8>,   // beam top xyz (world; the beam runs down along -sun to the floor), width
};
@group(1) @binding(0) var<uniform> PU: PUni;
fn ph1(n: f32) -> f32 { return fract(sin(n * 12.9898 + 78.233) * 43758.5453); }
struct PO {
  @builtin(position) pos: vec4f,
  @location(0) uv: vec2f, @location(1) col: vec3f, @location(2) a: f32, @location(3) kind: f32, @location(4) wp: vec3f,
};
@vertex fn vs_p(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> PO {
  var cs = array<vec2f, 6>(vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, 1.0));
  let cv = cs[vi];
  let fi = f32(ii);
  let r1 = ph1(fi * 1.13 + 0.1); let r2 = ph1(fi * 2.71 + 3.3); let r3 = ph1(fi * 0.37 + 7.7);
  let r4 = ph1(fi * 5.19 + 1.9); let r5 = ph1(fi * 3.07 + 5.1); let r6 = ph1(fi * 0.91 + 9.4);
  let t = F.camPos.w;
  let n0 = PU.cnt.x; let n1 = n0 + PU.cnt.y; let n2 = n1 + PU.cnt.z; let n3 = n2 + PU.cnt.w;
  let n4 = n3 + PU.cnt2.x; let n5 = n4 + PU.cnt2.y; let n6 = n5 + PU.cnt2.z;
  let hw = PU.box.x * 0.9; let hd = PU.box.y * 0.9;
  let gy = PU.box.z; let top = PU.box.w;
  let Wd = normalize(vec3f(PU.wind.x, 0.0, PU.wind.y) + vec3f(1e-5, 0.0, 0.0));
  var P = vec3f(0.0); var size = 0.01; var col = vec3f(1.0); var a = 1.0; var kind = 0.0;
  var stretch = vec2f(1.0); var roll = 0.0;
  var axis = vec3f(0.0);
  let gAge = t - PU.wind.z;
  if (fi < n0 || (fi >= n5 && fi < n6)) {
    // a leaf falling from one of the crowns, tumbling and drifting with the wind (gust leaves: a burst after a tap)
    let nc = max(1.0, PU.cnt2.w);
    let k = min(i32(r1 * nc), i32(nc) - 1);
    let cr = PU.crowns[k];
    let st = cr.xyz + (vec3f(r4, r5 * 0.5, r6) * 2.0 - vec3f(1.0, 0.5, 1.0)) * cr.w * vec3f(0.75, 0.5, 0.75);
    var ph = 0.0; var drift = 0.0;
    if (fi < n0) {
      let T = 10.0 + 8.0 * r2;
      ph = fract(t / T + r3);
      drift = ph * 0.22;
      a = smoothstep(0.0, 0.04, ph) * (1.0 - smoothstep(0.93, 1.0, ph));
    } else {
      ph = gAge / (4.5 + 4.0 * r2) - r3 * 0.2;
      drift = (0.25 + 0.5 * sqrt(max(ph, 0.0))) * PU.wind.w;
      a = step(0.0, ph) * (1.0 - step(1.0, ph)) * smoothstep(0.0, 0.05, ph) * (1.0 - smoothstep(0.9, 1.0, ph));
      ph = clamp(ph, 0.0, 1.0);
    }
    let y = mix(st.y, gy + 0.004, ph);
    let wob = sin(t * 1.3 + r3 * 30.0);
    P = vec3f(st.x + Wd.x * drift + 0.035 * wob, y, st.z + Wd.z * drift + 0.035 * cos(t * 0.9 + r6 * 20.0));
    P.x = clamp(P.x, -hw, hw); P.z = clamp(P.z, -hd, hd);
    size = 0.009 + 0.006 * r6;
    let spin = t * (1.4 + 2.4 * r3) + r1 * 6.0;
    stretch = vec2f(0.25 + 0.75 * abs(cos(spin)), 0.5);
    roll = spin * 0.4 + r2 * 6.0;
    col = mix(PU.leafA.rgb, PU.leafB.rgb, r5);
    if (r4 > 1.0 - PU.leafC.w) { col = PU.leafC.rgb; }
    col *= 0.8 + 0.4 * r2;
    kind = 0.0;
  } else if (fi < n1) {
    // motes / spores drifting in the humid air; they glint where the sun reaches (fragment shader)
    let y = gy + 0.02 + (top - gy) * 0.5 * r3 * r3 + 0.03 * sin(t * 0.4 + r4 * 20.0);
    P = vec3f((r1 * 2.0 - 1.0) * hw + 0.05 * sin(t * 0.17 + r5 * 30.0), y, (r2 * 2.0 - 1.0) * hd + 0.05 * cos(t * 0.13 + r6 * 30.0));
    size = 0.0022 + 0.0018 * r4;
    col = vec3f(1.0, 0.96, 0.84);
    a = (0.55 + 0.45 * sin(t * (0.8 + r6) + r1 * 20.0)) * PU.leafB.w;
    kind = 1.0;
  } else if (fi < n2) {
    // humid haze: soft wide puffs at the low and mid layers
    let lay = select(select(PU.mistY.z, PU.mistY.y, r1 < 0.8), PU.mistY.x, r1 < 0.5);
    let s = fract(r2 + t * 0.004 * (0.5 + r3));
    let xz = vec2f((r4 * 2.0 - 1.0) * hw * 0.95, (r5 * 2.0 - 1.0) * hd * 0.95) + vec2f(PU.wind.x, PU.wind.y) * (s - 0.5) * 0.4;
    P = vec3f(xz.x, lay + 0.07 * r6 * select(1.0, 2.5, r1 >= 0.5), xz.y);
    size = 0.16 + 0.2 * r3;
    a = PU.leafA.w * smoothstep(0.0, 0.2, s) * (1.0 - smoothstep(0.8, 1.0, s));
    stretch = vec2f(1.8, 0.55);
    kind = 2.0;
  } else if (fi < n3) {
    // light shafts through the canopy gap: long soft beams along the sun direction
    let s = fi - n2;
    let k = i32(floor(s / 3.0));
    let sub = s - f32(k) * 3.0;
    let sh = PU.shafts[k];
    let L = normalize(PU.sun.xyz);
    let len = (sh.y - gy) / max(L.y, 0.2);
    let side = normalize(cross(L, vec3f(0.0, 1.0, 0.0)) + vec3f(1e-4, 0.0, 0.0));
    let off = (r2 - 0.5) * sh.w * 1.4 * select(1.0, 0.0, sub < 0.5);
    P = vec3f(sh.x, sh.y, sh.z) - L * len * 0.5 + side * off;
    let w = sh.w * select(0.6 + 0.5 * r3, 1.6, sub < 0.5);
    size = w;
    stretch = vec2f(len * 0.5 / w, 1.0);
    axis = L;
    col = PU.shaftC.rgb;
    a = PU.sun.w * (0.55 + 0.45 * sin(t * (0.25 + 0.2 * r4) + r5 * 20.0)) * select(0.7, 1.0, sub < 0.5);
    kind = 3.0;
  } else if (fi < n4) {
    // drips falling from the leaves
    let T = 2.2 + 2.5 * r4;
    let s = fract(t / T + r5);
    let y0 = gy + 0.25 + (top - gy - 0.3) * r3;
    let fall = min(1.0, s * 3.0);
    P = vec3f((r1 * 2.0 - 1.0) * hw * 0.85, mix(y0, gy, fall * fall), (r2 * 2.0 - 1.0) * hd * 0.85);
    size = 0.0011;
    stretch = vec2f(7.0, 1.0);
    axis = vec3f(0.0, 1.0, 0.0);
    col = vec3f(0.8, 0.9, 0.95);
    a = 0.3 * step(s, 0.33) * smoothstep(0.0, 0.02, s);
    kind = 4.0;
  } else if (fi < n5) {
    // waterfall spray: droplets thrown out of the plunge, mist puffs; a tap on the water throws a splash
    var c0 = PU.spray.xyz; var T = 1.2 + 0.8 * r4; var amp = PU.spray.w; var s = fract(t / T + r5);
    let sa = t - PU.splash.w;
    if (r6 < 0.4 && sa >= 0.0 && sa < 1.4) { c0 = PU.splash.xyz; s = sa / (0.9 + 0.5 * r4); amp = 1.4 * step(s, 1.0); }
    let ang = r1 * 6.2831853;
    let v = 0.08 + 0.16 * r2;
    if (r3 < 0.7) {
      P = c0 + vec3f(cos(ang) * v * s, (0.22 + 0.25 * r2) * s - 0.6 * s * s, sin(ang) * v * s);
      size = 0.0016 + 0.0016 * r4;
      col = vec3f(0.9, 0.96, 1.0);
      a = 0.8 * amp * (1.0 - smoothstep(0.6, 1.0, s)) * step(PU.box.z - 0.08, P.y);
      kind = 5.0;
    } else {
      P = c0 + vec3f(cos(ang) * 0.06 * s, 0.03 + 0.12 * s, sin(ang) * 0.06 * s);
      size = 0.03 + 0.04 * s;
      col = vec3f(0.92, 0.96, 0.98);
      a = 0.07 * amp * sin(3.14159 * s);
      kind = 6.0;
    }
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
  size = max(size, pix * 1.2);
  a *= min(1.0, (s0 / size) * 1.4);
  let cr = cos(roll); let sr = sin(roll);
  let q = vec2f(cv.x * cr - cv.y * sr, cv.x * sr + cv.y * cr) * stretch;
  var o: PO;
  let wp = P + (Rt * q.x + Up * q.y) * size;
  o.wp = wp; o.uv = cv; o.col = col; o.a = a; o.kind = kind;
  o.pos = F.viewProj * vec4f(wp, 1.0);
  return o;
}
@fragment fn fs_p(v: PO) -> @location(0) vec4f {
  var a = v.a;
  let k = i32(floor(v.kind + 0.01));
  let r2 = dot(v.uv, v.uv);
  var c = v.col;
  var alphaK = 1.0;
  let amb = irradiance(vec3f(0.0, 1.0, 0.0));
  var fadeD = 0.02;
  if (k == 0) {
    let w = 0.62 * (1.0 - v.uv.x * v.uv.x);
    a *= 1.0 - smoothstep(w - 0.12, w, abs(v.uv.y));
    let sh = shadowAt(v.wp, vec3f(0.0, 1.0, 0.0), v.pos.xy);
    c = v.col * (amb * 0.8 + F.sunColor.rgb * (0.12 + 0.4 * sh));
  } else if (k == 1) {
    let sh = shadowAt(v.wp, vec3f(0.0, 1.0, 0.0), v.pos.xy);
    a *= exp(-r2 * 3.5) * (0.04 + 0.96 * sh * sh);
    c = v.col * (amb * 0.4 + F.sunColor.rgb * (0.15 + 0.6 * sh));
    alphaK = 0.2;
  } else if (k == 2) {
    a *= exp(-r2 * 2.4) * sat(1.0 - r2);
    c = mix(F.fog.rgb, vec3f(0.86, 0.9, 0.86), 0.4) * (amb * 0.75 + F.sunColor.rgb * 0.18) * 1.1;
    fadeD = 0.25;
  } else if (k == 3) {
    let across = 1.0 - smoothstep(0.0, 1.0, abs(v.uv.y));
    let along = smoothstep(-1.0, -0.55, v.uv.x) * (1.0 - smoothstep(0.35, 1.0, v.uv.x));
    a *= across * across * along;
    c = v.col;
    alphaK = 0.0;
    fadeD = 0.15;
  } else if (k == 4) {
    a *= (1.0 - smoothstep(0.3, 1.0, abs(v.uv.y))) * smoothstep(-1.0, 0.4, v.uv.x);
    c = v.col * (amb * 0.9 + F.sunColor.rgb * 0.3);
    alphaK = 0.5;
  } else if (k == 5) {
    a *= exp(-r2 * 3.0);
    c = v.col * (amb * 0.9 + F.sunColor.rgb * 0.35);
    alphaK = 0.6;
  } else {
    a *= exp(-r2 * 2.6) * sat(1.0 - r2);
    c = v.col * (amb * 0.85 + F.sunColor.rgb * 0.25);
    fadeD = 0.08;
  }
  let sceneD = linDepth(opaqueDepthAt(v.pos.xy));
  let selfD = linDepth(v.pos.z);
  a *= sat((sceneD - selfD) / fadeD);
  a = clamp(a, 0.0, 1.0);
  if (a < 0.002) { discard; }
  c = fogMix(c, v.wp);
  return vec4f(c * a, a * alphaK);
}
`;

const FALL_WGSL = /* wgsl */`
struct FallU { a: vec4f };   // speed, opacity, 0, 0
@group(1) @binding(0) var<uniform> FU: FallU;
fn fh(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453); }
fn fn2(p: vec2f) -> f32 {
  let i = floor(p); let f = fract(p); let u = f * f * (vec2f(3.0) - 2.0 * f);
  return mix(mix(fh(i), fh(i + vec2f(1.0, 0.0)), u.x), mix(fh(i + vec2f(0.0, 1.0)), fh(i + vec2f(1.0, 1.0)), u.x), u.y);
}
struct FLO { @builtin(position) pos: vec4f, @location(0) wp: vec3f, @location(1) n: vec3f, @location(2) uv: vec2f };
@vertex fn vs_fall(@location(0) p: vec3f, @location(1) n: vec3f, @location(2) uv: vec2f, @location(3) col: vec3f) -> FLO {
  var o: FLO;
  o.wp = p; o.n = n; o.uv = uv;
  o.pos = F.viewProj * vec4f(p, 1.0);
  return o;
}
@fragment fn fs_fall(v: FLO) -> @location(0) vec4f {
  let t = F.camPos.w * FU.a.x;
  let u = v.uv.x; let s = v.uv.y;
  let n1 = fn2(vec2f(u * 16.0, s * 3.0 - t * 2.3));
  let n2 = fn2(vec2f(u * 37.0 + 3.0, s * 7.5 - t * 3.6));
  let n3 = fn2(vec2f(u * 9.0 + 7.0, s * 1.5 - t * 1.2));
  let streak = n1 * 0.5 + n2 * 0.3 + n3 * 0.2;
  let edge = smoothstep(0.0, 0.22, u) * smoothstep(1.0, 0.78, u);
  var a = (0.18 + 0.82 * smoothstep(0.38, 0.72, streak)) * edge * FU.a.y;
  a *= smoothstep(0.0, 0.04, s) * mix(1.0, 0.7, s);
  let sceneD = linDepth(opaqueDepthAt(v.pos.xy));
  let selfD = linDepth(v.pos.z);
  a *= sat((sceneD - selfD) / 0.02);
  let Vd = normalize(F.camPos.xyz - v.wp);
  var N = normalize(v.n);
  if (dot(N, Vd) < 0.0) { N = -N; }
  let sh = shadowAt(v.wp, N, v.pos.xy);
  let L = normalize(F.sunDir.xyz);
  let lit = irradiance(N) * 0.9 + F.sunColor.rgb * (0.2 + 0.35 * sat(dot(N, L))) * sh;
  let c = vec3f(0.8, 0.9, 0.9) * lit * (0.6 + 0.4 * streak);
  if (a < 0.003) { discard; }
  return vec4f(fogMix(c, v.wp) * a, a);
}
`;

const MAX_FLY = 40;
const FLY_WGSL = /* wgsl */`
struct Fly { hdr: vec4f, d: array<vec4f, ${MAX_FLY * 4}> };
@group(1) @binding(0) var<uniform> FY: Fly;
struct YO { @builtin(position) pos: vec4f, @location(0) wp: vec3f, @location(1) n: vec3f, @location(2) base: vec3f, @location(3) kind: f32 };
@vertex fn vs_fly(@location(0) p: vec3f, @location(1) n: vec3f, @location(2) uv: vec2f, @location(3) col: vec3f, @builtin(instance_index) ii: u32) -> YO {
  let i = ii * 4u;
  let A = FY.d[i]; let B = FY.d[i + 1u]; let C = FY.d[i + 2u]; let D = FY.d[i + 3u];
  var q = p; var nn = n;
  let side = uv.x;
  if (abs(side) > 0.5) {
    var ang = 0.0;
    if (D.w >= 0.0) { ang = D.w * sin(B.w) + 0.3 * D.w; }
    else { ang = -1.35; q = vec3f(q.x * 0.35, q.y, q.z - abs(p.x) * 0.45); }
    let aa = ang * side;
    let ca = cos(aa); let sa = sin(aa);
    q = vec3f(q.x * ca - q.y * sa, q.x * sa + q.y * ca, q.z);
    nn = vec3f(nn.x * ca - nn.y * sa, nn.x * sa + nn.y * ca, nn.z);
  }
  let fwd = normalize(B.xyz + vec3f(1e-5, 0.0, 0.0));
  var rt = cross(vec3f(0.0, 1.0, 0.0), fwd);
  if (length(rt) < 1e-3) { rt = vec3f(1.0, 0.0, 0.0); }
  rt = normalize(rt);
  let up = cross(fwd, rt);
  let wq = A.xyz + (rt * q.x + up * q.y + fwd * q.z) * A.w;
  var o: YO;
  o.wp = wq;
  o.n = normalize(rt * nn.x + up * nn.y + fwd * nn.z);
  var b = mix(C.rgb, D.rgb, col.x) * col.y;
  if (col.z > 0.5 && col.z < 1.5) { b = vec3f(0.92, 0.72, 0.1) * col.y; }
  if (col.z >= 1.5) { b = vec3f(0.05, 0.045, 0.04); }
  o.base = b;
  o.kind = C.w;
  o.pos = F.viewProj * vec4f(wq, 1.0);
  return o;
}
@fragment fn fs_fly(v: YO, @builtin(front_facing) ff: bool) -> @location(0) vec4f {
  var N = normalize(v.n);
  if (!ff) { N = -N; }
  var base = v.base;
  if (v.kind < 0.5 && !ff) { base = vec3f(0.16, 0.11, 0.06); }   // morpho underside: brown
  let Vd = normalize(F.camPos.xyz - v.wp);
  let sh = shadowAt(v.wp, N, v.pos.xy);
  var s: Surf;
  s.base = base; s.rough = select(0.55, 0.28, v.kind < 0.5); s.metal = 0.0; s.cc = select(0.0, 0.6, v.kind < 0.5); s.ccr = 0.2; s.spec = 0.6;
  var c = shadeLit(v.wp, N, Vd, s, sh);
  if (v.kind < 0.5 && ff) { c += base * 0.35; }   // iridescent blue reads even in shade
  return vec4f(fogMix(c, v.wp), 1.0);
}
`;

// ───────────────────────────── geometry assembly (no GPU) ─────────────────────────────
function buildRainforestGeometry(seed) {
  const shape = makeShape(seed);
  const { terrain, skirt } = buildTerrain(shape);
  const jungle = buildJungle(shape, seed);
  const water = buildWater(shape);
  const D = RAINFOREST_DIMS;
  const plunge = [LIP[0] + 0.55 * 0.075, LIP[1] + 0.83 * 0.075];
  const data = bakeWaterData(shape, plunge);
  const fall = buildFall(jungle.lipTop + D.base, D.base + D.level);
  return { shape, terrain, skirt, jungle, water, data, plunge, fall };
}

// ───────────────────────────── createRainforest ─────────────────────────────
/**
 * Build the rainforest diorama into `scene`.
 * opts: seed (3), floor (true), environment (true), wind (1), particles (1), flyers (1), autoUpdate (true),
 *       absorption (0.95), refraction (1), caustics (1.0)
 *       extended (false): the same world without the block-only parts, for scenes/rainforest-extended.js — no floor, no
 *         cut sides / bottom cap; the terrain surface and the pool / stream surface (top and glass walls) are left to
 *         the caller, which draws them from the same functions, the same flow texture (water.dataTex) and the same water
 *         uniform buffer (water.ubuf, so tap ripples reach it). Individual switches: floor, skirt, terrain, water.
 *       extend(api, geo) (extended mode): called after the block's own content is built and before it is meshed; it may
 *         run the block's generators (api: emergent, canopyTree, palm, ...) to add more of the same world into the same
 *         batches. Its return value is exposed as `extension`.
 *       shadowFit ({center, radius}); waterAt(x, z) -> bool: where a tap counts as water (default: the block's pool and
 *         stream).
 * Returns { update(t, dt), onPointer(e, vp), dispose(), items, ready, dims, stats, flyers, shape, geo, water, extension }.
 */
export function createRainforest(engine, scene, opts = {}) {
  const seed = opts.seed ?? 3;
  const D = RAINFOREST_DIMS, base = D.base, wl = base + D.level;
  const geo = buildRainforestGeometry(seed);
  const J = geo.jungle;
  const ext = !!opts.extended;
  const want = (k) => (opts[k] !== undefined ? opts[k] !== false : !ext);
  let extension = null;
  if (opts.extend) { J.api.setRim(false); try { extension = opts.extend(J.api, geo); } finally { J.api.setRim(true); } }
  const items = [], ownBuffers = [], ownTextures = [], meshes = [];
  const add = (m, mat, tr) => { const it = scene.add(m, mat, tr); items.push(it); meshes.push(m); return it; };
  const dev = engine.device;
  const at0 = { position: [0, base, 0] };

  const prevSoft = scene.shadow ? scene.shadow.softness : undefined, prevFit = scene.shadow ? scene.shadow.fit : undefined;
  if (opts.environment !== false) { scene.setEnvironment(RAINFOREST_ENV); if (scene.shadow) scene.shadow.softness = 2.6; }
  // foliage is drawn by the hooks, so the shadow map is fitted to the whole forest volume
  if (scene.shadow) scene.shadow.fit = opts.shadowFit || { center: [0, base + 0.95, 0], radius: 1.95 };
  if (want('floor')) add(E.plane({ width: 240, depth: 240 }), { color: PAL.floor, roughness: 0.94, castShadow: false });
  if (want('terrain')) add(geo.terrain, { color: '#FFFFFF', roughness: 0.9, specular: 0.5 }, at0);
  if (want('skirt')) add(geo.skirt, { color: '#FFFFFF', roughness: 0.92, specular: 0.4 }, at0);
  const barkMesh = J.bark.mesh(0, true), rockMeshM = J.rocks.mesh(0, true);
  add(barkMesh, { color: '#FFFFFF', roughness: 0.86, specular: 0.45 }, at0);
  add(rockMeshM, { color: '#FFFFFF', roughness: 0.62, specular: 0.6, clearcoat: 0.25, clearcoatRoughness: 0.3 }, at0);

  // foliage meshes (world space)
  const fol = [];
  for (const [b, shadow] of [[J.Fs, true], [J.F, false]]) { if (b.empty) continue; const m = b.mesh(base); meshes.push(m); fol.push({ mesh: m, shadow }); }
  const waterMesh = geo.water, fallMesh = geo.fall;
  meshes.push(waterMesh, fallMesh);
  const stats = {
    vertices: { terrain: geo.terrain.positions.length / 3 + geo.skirt.positions.length / 3, bark: barkMesh.positions.length / 3, rocks: rockMeshM.positions.length / 3,
      foliage: fol.reduce((s, f) => s + f.mesh.positions.length / 3, 0), water: waterMesh.positions.length / 3 + fallMesh.positions.length / 3 },
  };
  stats.vertices.total = Object.values(stats.vertices).reduce((a, b) => a + b, 0);

  const S = GPUShaderStage;
  const ubLayout = (label, vis = S.VERTEX | S.FRAGMENT) => dev.createBindGroupLayout({ label, entries: [{ binding: 0, visibility: vis, buffer: { type: 'uniform' } }] });
  const ubuf = (label, data) => { const b = dev.createBuffer({ label, size: Math.ceil(data.byteLength / 16) * 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }); dev.queue.writeBuffer(b, 0, data); ownBuffers.push(b); return b; };

  // wind
  const WIND = V.norm([0.8, 0, 0.35]);
  const windData = new Float32Array([WIND[0], WIND[2], opts.wind ?? 1, 0.85, 0, 0.3, 1.0, 0.42, 0, 0, -100, 0, 0.75, 1.25, 1.3, 1.05]);
  const windU = ubuf('rainforest-wind', windData), windLayout = ubLayout('rainforest-wind');
  const windBG = dev.createBindGroup({ layout: windLayout, entries: [{ binding: 0, resource: { buffer: windU } }] });

  // water (river.js shader + a ripple ring injected from the uniform's spare vec4)
  const TN = D.tex, cell = D.slab.width / TN;
  const dataTex = dev.createTexture({ label: 'rainforest-water', size: [TN, TN], format: 'rgba32float', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
  ownTextures.push(dataTex);
  dev.queue.writeTexture({ texture: dataTex }, geo.data, { bytesPerRow: TN * 16, rowsPerImage: TN }, [TN, TN, 1]);
  const deep = E.color(PAL.water), shal = E.color(PAL.shallow), foamC = E.color(PAL.foam);
  const waterUni = new Float32Array([
    D.slab.width / 2, D.slab.depth / 2, D.slab.radius, cell,
    TN, TN, 1 / cell, 1 / cell,
    0, base, 0, wl,
    deep[0], deep[1], deep[2], opts.absorption ?? 0.95,
    shal[0], shal[1], shal[2], opts.refraction ?? 1.0,
    foamC[0], foamC[1], foamC[2], opts.caustics ?? 1.0,
    1, 0.9, 1, 0,
    0, 0, -100, 0,
  ]);
  const waterU = ubuf('rainforest-wateru', waterUni);
  const waterLayout = dev.createBindGroupLayout({ label: 'rainforest-water', entries: [
    { binding: 0, visibility: S.VERTEX | S.FRAGMENT, texture: { sampleType: 'unfilterable-float' } },
    { binding: 1, visibility: S.VERTEX | S.FRAGMENT, buffer: { type: 'uniform' } }] });
  const waterBG = dev.createBindGroup({ layout: waterLayout, entries: [{ binding: 0, resource: dataTex.createView() }, { binding: 1, resource: { buffer: waterU } }] });
  const ANCHOR = '    N = normalize(vec3f(-grad.x, 1.0, -grad.y));';
  const RIPPLE = `    { let rd = v.wp.xz - RU.pad.xy; let rr = length(rd); let age = t - RU.pad.z;
      if (age > 0.0 && age < 4.0) { let x = (rr - age * 0.16) / 0.05; grad += rd / max(rr, 1e-4) * cos(rr * 110.0 - age * 14.0) * exp(-x * x) * exp(-age * 1.1) * RU.pad.w; } }
`;
  let WATER = _riverInternal.WATER_WGSL;
  if (WATER.includes(ANCHOR)) WATER = WATER.replace(ANCHOR, RIPPLE + ANCHOR);
  else console.warn('[rainforest] ripple anchor not found in the river water shader');

  // waterfall
  const fallU = ubuf('rainforest-fall', new Float32Array([1, 0.75, 0, 0]));
  const fallLayout = ubLayout('rainforest-fall');
  const fallBG = dev.createBindGroup({ layout: fallLayout, entries: [{ binding: 0, resource: { buffer: fallU } }] });

  // particles
  const pK = opts.particles ?? 1;
  const pc = [240, 520, 80, 7 * 3, 90, 150, 260].map((v, i) => (i === 3 ? v : Math.round(v * pK)));
  const pTotal = pc.reduce((a, b) => a + b, 0);
  const PUd = new Float32Array(12 * 4 + 16 * 4 + 8 * 4);
  const G0 = base + D.ground, TOP = base + 2.0;
  const crowns = J.crowns.slice(0, 16);
  const sunL = V.norm(RAINFOREST_ENV.sunDir);
  // shafts: ground points under the canopy gap (pool, stream, clearing)
  const SHAFTS = [[-0.4, -0.34, 0.05], [-0.2, -0.12, 0.035], [-0.56, -0.2, 0.03], [0.02, 0.2, 0.04], [-0.3, -0.52, 0.028], [0.2, 0.46, 0.03], [-0.08, -0.3, 0.025]];
  const plungeW = [geo.plunge[0], wl + 0.01, geo.plunge[1]];
  const leafA = E.color('#4E6E24'), leafB = E.color('#8A7A32'), leafC = E.color('#9A5A28'), shaftC = E.color('#FFE9B8');
  let splash = [0, 0, 0, -100];
  // a beam starts where the sun ray from its floor point leaves the canopy top, or the block's footprint
  const shaftTop = (x, z, y) => {
    let len = (TOP - y) / sunL[1];
    while (len > 0.1 && rrSdf(x + sunL[0] * len, z + sunL[2] * len, 1.15, 1.15, D.slab.radius) > -0.12) len *= 0.95;
    return [x + sunL[0] * len, y + sunL[1] * len, z + sunL[2] * len];
  };
  const writePU = (gustT = -100, gustS = 0) => {
    PUd.set([1.15, 1.15, G0, TOP], 0);
    PUd.set(pc.slice(0, 4), 4);
    PUd.set([pc[4], pc[5], pc[6], crowns.length], 8);
    PUd.set([WIND[0], WIND[2], gustT, gustS], 12);
    PUd.set([sunL[0], sunL[1], sunL[2], 0.04], 16);
    PUd.set([plungeW[0], plungeW[1], plungeW[2], 1], 20);
    PUd.set(splash, 24);
    PUd.set([leafA[0], leafA[1], leafA[2], 0.085], 28);
    PUd.set([leafB[0], leafB[1], leafB[2], 1], 32);
    PUd.set([leafC[0], leafC[1], leafC[2], 0.2], 36);
    PUd.set([G0 + 0.03, base + 0.95, base + 1.45, 0], 40);
    PUd.set([shaftC[0], shaftC[1], shaftC[2], 0], 44);
    crowns.forEach((q, i) => PUd.set([q[0], q[1] + base, q[2], q[3]], 48 + i * 4));
    SHAFTS.forEach(([x, z, w], i) => PUd.set([...shaftTop(x, z, geo.shape.height(x, z) + base), w], 112 + i * 4));
    dev.queue.writeBuffer(pU, 0, PUd);
  };
  const pU = dev.createBuffer({ label: 'rainforest-particles', size: PUd.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  ownBuffers.push(pU);
  writePU();
  const pLayout = ubLayout('rainforest-particles');
  const pBG = dev.createBindGroup({ layout: pLayout, entries: [{ binding: 0, resource: { buffer: pU } }] });

  // flyers: blue morpho butterflies over the stream and macaws perched on the emergent crowns
  const R = rng(seed + 501);
  const flyers = [];
  const nB = Math.round(12 * (opts.flyers ?? 1)), nM = Math.round(7 * (opts.flyers ?? 1));
  const bfAnchors = [[-0.2, 0.0], [0.15, 0.45], [-0.4, -0.25], [0.3, 0.75], [0.0, -0.1], [0.4, 0.3]];
  for (let i = 0; i < nB; i++) {
    const a = bfAnchors[i % bfAnchors.length];
    const blue = R() < 0.75;
    flyers.push({ kind: 0, anchor: [a[0] + R.s() * 0.1, G0 + R.r(0.06, 0.35), a[1] + R.s() * 0.1], ph: R() * 100, rate: R.r(0.7, 1.2), s: R.r(0.024, 0.03),
      cA: blue ? E.color('#1E7CE8') : E.color('#F2A21E'), cB: blue ? E.color('#0A0F1A') : E.color('#1A0E06'), p: [0, 0, 0], d: [1, 0, 0], flap: 0 });
  }
  const perches = J.perches.slice();
  for (let i = 0; i < nM; i++) {
    const pr = perches[i % perches.length], scarlet = i % 3 !== 2;
    flyers.push({ kind: 1, perch: [pr[0], pr[1] + base, pr[2]], state: 'perch', p: [pr[0], pr[1] + base, pr[2]], v: [0, 0, 0], d: V.norm([R.s(), 0, R.s()]), ph: R() * 6, flap: 0,
      s: R.r(0.052, 0.06), cA: scarlet ? E.color('#C8201A') : E.color('#1E5AC8'), cB: scarlet ? E.color('#1E4EC0') : E.color('#E8B820'), circle: R() * 6.28, rr: R.r(0.45, 0.75), hy: R.r(0.1, 0.3), until: 0 });
  }
  // two macaws are always on the wing, circling above the canopy
  for (let i = 0; i < Math.min(2, flyers.length); i++) { const f = flyers.find((q) => q.kind === 1 && q.state === 'perch'); if (f) { f.state = 'fly'; f.until = Infinity; f.p = [0, TOP + 0.2, 0]; } }
  const flyData = new Float32Array(4 + MAX_FLY * 16);
  const flyU = dev.createBuffer({ label: 'rainforest-fly', size: flyData.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  ownBuffers.push(flyU);
  const flyLayout = ubLayout('rainforest-fly');
  const flyBG = dev.createBindGroup({ layout: flyLayout, entries: [{ binding: 0, resource: { buffer: flyU } }] });
  const bfMesh = buildButterflyMesh(), birdMesh = buildBirdMesh();
  meshes.push(bfMesh, birdMesh);
  const nBf = flyers.filter((f) => f.kind === 0).length, nBird = flyers.length - nBf;
  const fnz = E.makeNoise(seed + 9);

  // ── pipelines ──
  let disposed = false;
  let folPipe = null, folShadowPipe = null, pPipe = null, waterPipe = null, fallPipe = null, flyPipe = null;
  const report = (m) => { E.gpuErrors.push('rainforest: ' + m); console.error('[rainforest] ' + m); };
  const compile = async (label, code) => {
    const mod = dev.createShaderModule({ label, code });
    const info = await mod.getCompilationInfo();
    let bad = false;
    for (const m of info.messages) { const s = `${label} wgsl ${m.type} L${m.lineNum}:${m.linePos} ${m.message}`; if (m.type === 'error') { bad = true; report(s); } else console.warn('[rainforest] ' + s); }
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
  const opaqueDS = { format: engine.formats.depth, depthWriteEnabled: true, depthCompare: 'less' };
  const transDS = { format: engine.formats.depth, depthWriteEnabled: false, depthCompare: 'less' };
  const ms = { count: engine.formats.sampleCount };
  const jobs = [];
  jobs.push((async () => {
    const mod = await compile('rainforest-foliage', E.WGSL.frame + FOLIAGE_WGSL);
    if (!mod) return false;
    folPipe = await makePipe('rainforest-foliage', {
      layout: dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.frame, windLayout] }),
      vertex: { module: mod, entryPoint: 'vs_fol', buffers: [E.VERTEX_LAYOUT] },
      fragment: { module: mod, entryPoint: 'fs_fol', targets: [{ format: engine.formats.color }] },
      primitive: { cullMode: 'none' }, depthStencil: opaqueDS, multisample: ms,
    });
    const smod = await compile('rainforest-foliage-shadow', E.WGSL.frameStruct + FOLIAGE_SHADOW_WGSL);
    if (smod) folShadowPipe = await makePipe('rainforest-foliage-shadow', {
      layout: dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.shadowFrame, windLayout] }),
      vertex: { module: smod, entryPoint: 'vs_fols', buffers: [E.VERTEX_LAYOUT] },
      primitive: { cullMode: 'none' },
      depthStencil: { format: engine.formats.shadow, depthWriteEnabled: true, depthCompare: 'less', depthBias: 2, depthBiasSlopeScale: 2.0 },
    });
    if (!disposed) scene.changed();
    return !!folPipe;
  })());
  jobs.push((async () => {
    const mod = await compile('rainforest-water', E.WGSL.frame + E.WGSL.trans + WATER);
    if (!mod) return false;
    waterPipe = await makePipe('rainforest-water', {
      layout: dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.frame, waterLayout, engine.layouts.trans] }),
      vertex: { module: mod, entryPoint: 'vs_river', buffers: [E.VERTEX_LAYOUT] },
      fragment: { module: mod, entryPoint: 'fs_river', targets: [{ format: engine.formats.color }] },
      primitive: { cullMode: 'back' }, depthStencil: transDS, multisample: ms,
    });
    if (!disposed) scene.changed();
    return !!waterPipe;
  })());
  jobs.push((async () => {
    const mod = await compile('rainforest-fall', E.WGSL.frame + E.WGSL.trans + FALL_WGSL);
    if (!mod) return false;
    fallPipe = await makePipe('rainforest-fall', {
      layout: dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.frame, fallLayout, engine.layouts.trans] }),
      vertex: { module: mod, entryPoint: 'vs_fall', buffers: [E.VERTEX_LAYOUT] },
      fragment: { module: mod, entryPoint: 'fs_fall', targets: [{ format: engine.formats.color, blend: blendPM }] },
      primitive: { cullMode: 'none' }, depthStencil: transDS, multisample: ms,
    });
    if (!disposed) scene.changed();
    return !!fallPipe;
  })());
  if (flyers.length) jobs.push((async () => {
    const mod = await compile('rainforest-fly', E.WGSL.frame + FLY_WGSL);
    if (!mod) return false;
    flyPipe = await makePipe('rainforest-fly', {
      layout: dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.frame, flyLayout] }),
      vertex: { module: mod, entryPoint: 'vs_fly', buffers: [E.VERTEX_LAYOUT] },
      fragment: { module: mod, entryPoint: 'fs_fly', targets: [{ format: engine.formats.color }] },
      primitive: { cullMode: 'none' }, depthStencil: opaqueDS, multisample: ms,
    });
    if (!disposed) scene.changed();
    return !!flyPipe;
  })());
  if (pTotal > 0) jobs.push((async () => {
    const mod = await compile('rainforest-particles', E.WGSL.frame + E.WGSL.trans + PARTICLE_WGSL);
    if (!mod) return false;
    pPipe = await makePipe('rainforest-particles', {
      layout: dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.frame, pLayout, engine.layouts.trans] }),
      vertex: { module: mod, entryPoint: 'vs_p', buffers: [] },
      fragment: { module: mod, entryPoint: 'fs_p', targets: [{ format: engine.formats.color, blend: blendPM }] },
      primitive: { cullMode: 'none' }, depthStencil: transDS, multisample: ms,
    });
    if (!disposed) scene.changed();
    return !!pPipe;
  })());
  const ready = Promise.all(jobs).then((r) => r.every(Boolean));

  // ── hooks ──
  const draw = (p, m, inst = 1, first = 0) => { const g = engine.upload(m); p.setVertexBuffer(0, g.vb); p.setIndexBuffer(g.ib, 'uint32'); p.drawIndexed(g.count, inst, 0, 0, first); };
  const prevOpaque = scene.onOpaque, prevShadow = scene.onShadow, prevTrans = scene.onTransparent;
  const onOpaque = (ctx) => {
    if (prevOpaque) prevOpaque(ctx);
    if (disposed) return;
    const p = ctx.pass;
    if (folPipe) {
      p.setPipeline(folPipe);
      p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, windBG);
      for (const f of fol) draw(p, f.mesh);
    }
    if (flyPipe) {
      p.setPipeline(flyPipe);
      p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, flyBG);
      if (nBf) draw(p, bfMesh, nBf, 0);
      if (nBird) draw(p, birdMesh, nBird, nBf);
    }
  };
  const onShadow = (ctx) => {
    if (prevShadow) prevShadow(ctx);
    if (disposed || !folShadowPipe) return;
    const p = ctx.pass;
    p.setPipeline(folShadowPipe);
    p.setBindGroup(0, ctx.bindGroups.shadowFrame); p.setBindGroup(1, windBG);
    for (const f of fol) if (f.shadow) draw(p, f.mesh);
  };
  const onTransparent = (ctx) => {
    if (prevTrans) prevTrans(ctx);
    if (disposed) return;
    const p = ctx.pass;
    if (waterPipe && want('water')) {
      p.setPipeline(waterPipe);
      p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, waterBG); p.setBindGroup(2, ctx.bindGroups.trans);
      draw(p, waterMesh);
    }
    if (fallPipe) {
      p.setPipeline(fallPipe);
      p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, fallBG); p.setBindGroup(2, ctx.bindGroups.trans);
      draw(p, fallMesh);
    }
    if (pPipe) {
      p.setPipeline(pPipe);
      p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, pBG); p.setBindGroup(2, ctx.bindGroups.trans);
      p.draw(6, pTotal);
    }
  };
  scene.onOpaque = onOpaque; scene.onShadow = onShadow; scene.onTransparent = onTransparent;

  // ── per-frame ──
  let lastT = null, gust = 0, gustT = -100, gustS = 0;
  const stepFlyers = (t, dt) => {
    let i = 0;
    flyData.fill(0);
    for (const f of flyers) {
      if (f.kind === 0) {
        // a fluttering, wandering path around its anchor, blown along by a gust
        const q = f.ph + t * 0.16 * f.rate;
        const p = [f.anchor[0] + 0.22 * fnz.simplex2(q, 1.3) + WIND[0] * gust * 0.08, f.anchor[1] + 0.07 * fnz.simplex2(q * 1.7, 7.1) + 0.012 * Math.sin(t * 9 + f.ph), f.anchor[2] + 0.22 * fnz.simplex2(q, 4.9) + WIND[2] * gust * 0.08];
        const dv = V.sub(p, f.p);
        if (V.len(dv) > 1e-5) f.d = V.norm([dv[0], dv[1] * 0.3, dv[2]]);
        f.p = p;
        f.flap = t * 15 * f.rate + f.ph;
        flyData.set([p[0], p[1], p[2], f.s, f.d[0], f.d[1], f.d[2], f.flap, f.cA[0], f.cA[1], f.cA[2], 0, f.cB[0], f.cB[1], f.cB[2], 1.15], 4 + i * 16);
      } else {
        let target, maxV = 0.55;
        if (f.state === 'fly') {
          f.circle += dt * 0.55 / f.rr;
          target = [Math.cos(f.circle) * f.rr, TOP + 0.12 + f.hy + 0.05 * Math.sin(t * 0.7 + f.ph), Math.sin(f.circle) * f.rr];
          if (t > f.until) f.state = 'return';
        } else if (f.state === 'return') {
          target = f.perch; maxV = 0.4;
          if (V.len(V.sub(f.p, f.perch)) < 0.012) { f.state = 'perch'; f.p = f.perch.slice(); f.v = [0, 0, 0]; }
        }
        if (f.state === 'perch') {
          f.flap = 0;
          f.d = V.norm([Math.cos(f.ph + 0.2 * Math.sin(t * 0.3 + f.ph)), 0, Math.sin(f.ph + 0.2 * Math.sin(t * 0.3 + f.ph))]);
          flyData.set([f.p[0], f.p[1] + 0.004 * Math.sin(t * 2 + f.ph), f.p[2], f.s, f.d[0], f.d[1], f.d[2], 0, f.cA[0], f.cA[1], f.cA[2], 1, f.cB[0], f.cB[1], f.cB[2], -1], 4 + i * 16);
        } else {
          const want = V.sub(target, f.p), dist = V.len(want);
          const desired = V.scale(want, Math.min(maxV, dist * 2.2) / (dist || 1));
          for (let c = 0; c < 3; c++) f.v[c] += (desired[c] - f.v[c]) * Math.min(1, dt * 2.5);
          for (let c = 0; c < 3; c++) f.p[c] += f.v[c] * dt;
          const sp = V.len(f.v);
          if (sp > 1e-4) f.d = V.norm([f.v[0], f.v[1] * 0.5, f.v[2]]);
          f.flap += dt * (f.v[1] > 0.05 || f.state === 'return' ? 16 : 9);
          const amp = f.v[1] < -0.08 && f.state === 'fly' ? 0.25 : 0.75;
          flyData.set([f.p[0], f.p[1], f.p[2], f.s, f.d[0], f.d[1], f.d[2], f.flap, f.cA[0], f.cA[1], f.cA[2], 1, f.cB[0], f.cB[1], f.cB[2], amp], 4 + i * 16);
        }
      }
      i++;
    }
    // butterflies first, birds after (matches the instance ranges in onOpaque)
    dev.queue.writeBuffer(flyU, 0, flyData);
  };
  // order: the flyers array already holds butterflies first, then macaws
  const update = (t, dt) => {
    if (disposed || t === lastT) return;
    if (dt == null) dt = lastT == null ? 1 / 60 : t - lastT;
    lastT = t;
    dt = Math.min(Math.max(dt, 0), 0.1);
    gust *= Math.exp(-0.7 * dt);
    windData[4] = gust;
    windData[10] = gustT; windData[11] = gustS;
    dev.queue.writeBuffer(windU, 0, windData);
    if (flyers.length) stepFlyers(t, dt);
  };
  const prevUpdate = scene.update;
  if (opts.autoUpdate !== false) scene.update = (t, dt) => { if (prevUpdate) prevUpdate(t, dt); update(t, dt); };

  // ── pointer ──
  const rayAt = (e, vp) => {
    let r;
    const cr = engine.canvas.getBoundingClientRect();
    if (vp.element) r = vp.element.getBoundingClientRect();
    else { const q = typeof vp.rect === 'function' ? vp.rect() : vp.rect || { x: 0, y: 0, w: cr.width, h: cr.height }; r = { left: cr.left + q.x, top: cr.top + q.y, width: q.w, height: q.h }; }
    if (!r.width || !r.height) return null;
    const x = ((e.clientX - r.left) / r.width) * 2 - 1, y = 1 - ((e.clientY - r.top) / r.height) * 2;
    const aspect = vp.px && vp.px.h ? vp.px.w / vp.px.h : r.width / r.height;
    const m = vp.camera.matrices(aspect).invViewProj;
    return [M4.transformPoint(m, [x, y, 0]), M4.transformPoint(m, [x, y, 1])];
  };
  const hitY = (ray, Y) => {
    const [a, b] = ray, dy = b[1] - a[1];
    if (Math.abs(dy) < 1e-6) return null;
    const k = (Y - a[1]) / dy; if (k < 0) return null;
    return [a[0] + (b[0] - a[0]) * k, a[2] + (b[2] - a[2]) * k];
  };
  const onPointer = (e, vp) => {
    if (disposed || !vp || e.type !== 'pointerdown') return false;
    const ray = rayAt(e, vp); if (!ray) return false;
    const now = engine.time;
    const pw = hitY(ray, wl);
    if (pw && (opts.waterAt ? opts.waterAt(pw[0], pw[1]) : rrSdf(pw[0], pw[1], 1.15, 1.15, D.slab.radius) < -0.01 && geo.shape.height(pw[0], pw[1]) < D.level - 0.004)) {
      // the water: a ripple ring and a splash (consumed, so the press does not orbit)
      waterUni[28] = pw[0]; waterUni[29] = pw[1]; waterUni[30] = now; waterUni[31] = 1;
      dev.queue.writeBuffer(waterU, 112, waterUni, 28, 4);
      splash = [pw[0], wl + 0.005, pw[1], now];
      writePU(gustT, gustS);
      for (const f of flyers) if (f.kind === 0 && Math.hypot(f.anchor[0] - pw[0], f.anchor[2] - pw[1]) < 0.4) f.ph += 3;
      scene.changed(); vp.invalidate?.();
      return true;
    }
    // elsewhere: a gust front from the tap point shakes the canopy, leaves rain down, the macaws take off
    const pg = hitY(ray, base + D.ground + 0.3) || [0, 0];
    gust = Math.min(2.2, gust + 1.3);
    gustT = now; gustS = 1;
    windData[8] = pg[0]; windData[9] = pg[1]; windData[10] = gustT; windData[11] = 1;
    writePU(gustT, 1);
    for (const f of flyers) {
      if (f.kind !== 1) continue;
      if (f.state === 'perch' || f.state === 'return') { f.state = 'fly'; f.until = now + R.r(9, 15); f.circle = Math.atan2(f.p[2], f.p[0]); f.v = [0, 0.3, 0]; }
    }
    scene.changed(); vp.invalidate?.();
    return false;
  };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    for (const it of items) scene.remove(it);
    if (scene.onOpaque === onOpaque) scene.onOpaque = prevOpaque || null;
    if (scene.onShadow === onShadow) scene.onShadow = prevShadow || null;
    if (scene.onTransparent === onTransparent) scene.onTransparent = prevTrans || null;
    if (opts.autoUpdate !== false) scene.update = prevUpdate || null;
    if (scene.shadow) { scene.shadow.fit = prevFit; if (prevSoft !== undefined) scene.shadow.softness = prevSoft; }
    for (const b of ownBuffers) b.destroy();
    for (const tx of ownTextures) tx.destroy();
    // vertex / index buffers the engine uploaded for this module's meshes
    for (const m of meshes) { try { const g = engine.upload(m); g.vb.destroy(); g.ib.destroy(); } catch { } }
    scene.changed();
  };

  return { update, onPointer, dispose, items, ready, dims: D, stats, flyers, shape: geo.shape, geo, extension,
    water: { dataTex, ubuf: waterU, uniforms: waterUni, rippleWGSL: RIPPLE } };
}

/** Internals for offline checks (no GPU needed). */
export const _rainforestInternal = { buildRainforestGeometry, buildButterflyMesh, buildBirdMesh, FOLIAGE_WGSL, PARTICLE_WGSL, FALL_WGSL, FLY_WGSL,
  makeShape, makePath, rrSdf, rawMesh, PAL, STREAM, POOL, OUTCROP, LIP };
