// Civilight 3D prototype — diorama "우거진 숲" (dense temperate old-growth forest).
// The standard shallow rounded-square block (2.3 x 2.3, corner 0.24, no plinth, clean cut sides, bottom cap) holding a
// lush mixed old-growth stand in late-afternoon light:
//
//   trees         a huge gnarled old oak with spreading limbs and furrowed bark, a grove of smooth grey beeches with
//                 layered flat leaf sprays, dark spruces of varied ages (drooping branch tiers, tall spires), white
//                 birches with hanging twigs at the clearing's edge, young trees and saplings in the light gaps,
//                 a dead snag with a broken top and bracket fungi;
//   ground        a mossy boulder field, fallen mossy logs and stumps with growth rings, ferns, hazel and holly shrubs,
//                 moss carpets, leaf and needle litter, mushrooms (fly agarics, boletes, little clusters on the logs),
//                 a dirt path with exposed roots winding into a small sunny clearing with grass, foxgloves and wood
//                 anemones;
//   light         a low warm sun from the left behind the boulder field: god rays slant down through the gap into the
//                 clearing, pollen and dust glint in them, golden haze hangs low between the trunks.
// Motion: leaves and needles sway in the vertex shader (custom foliage pipeline that also casts shadows), leaves drift
// down, pollen motes float. Tap: a gust front runs outward from the tap point through the crowns and shakes loose a
// burst of yellow and brown leaves (no birds, no water: clearly a different place from the rainforest).
//
//   import { createForest, FOREST_DIMS } from './scenes/forest.js';
//   const forest = createForest(engine, scene, { seed: 4 });
//   forest.onPointer(pointerEvent, viewport)   // returns false: the drag still orbits the camera
//   forest.dispose();
//
// createForest chains scene.update / onOpaque / onShadow / onTransparent (unless opts.autoUpdate === false, then call
// forest.update(t, dt) yourself). Everything animates only while the viewport renders; make it live for continuous motion.

import * as E from '../engine.js';

const V = E.vec3;
const M4 = E.mat4;

// ───────────────────────────── layout (world units) ─────────────────────────────
export const FOREST_DIMS = {
  slab: { width: 2.3, depth: 2.3, radius: 0.24 },   // footprint (square, rounded corners)
  base: 0.012,      // world y of the block bottom
  ground: 0.46,     // forest floor above the block bottom (the spruce spires reach ~1.95)
  n: 200,           // terrain grid cells per side
};

export const FOREST_ENV = {
  skyTop: '#141C28', skyHorizon: '#4E5048', ground: '#12110C', sunDir: [-0.72, 0.52, -0.3], sunColor: '#FFCB8E',
  sunIntensity: 4.2, ambient: 1.85, softbox: 0.9, fog: 0.022, fogColor: '#3E423E',
};

const PAL = {
  soil: '#3E3022', litter: '#5E4630', litter2: '#76563A', litter3: '#4A3A28', needles: '#6A4630', moss: '#4A6A22', moss2: '#6A8A2C',
  path: '#7A644C', path2: '#8E765A', grass: '#5E7A2E', grass2: '#7E8E3A', cut: '#4C3A2A', floor: '#020304',
  rock: '#6E6A62', rockDark: '#4A4842', lichen: '#B8B898',
};

// the path enters at the front cut and winds into the clearing; the boulder field is the light gap toward the sun
const PATH = [[0.42, 1.5], [0.36, 1.0], [0.2, 0.66], [0.12, 0.38], [0.04, 0.14]];
const CLEARING = { x: 0.02, z: 0.08, r: 0.3 };
const BOULDERS = { x: -0.55, z: -0.2, r: 0.3 };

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
// the block keeps its crowns and spruce tiers over the footprint; the extended world (forest-extended.js) switches this
// off while it grows trees outside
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
      const sd = rrSdf(q[0], q[2], BOUND, BOUND, FOREST_DIMS.slab.radius);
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
  const D = FOREST_DIMS, G = D.ground;
  const path = makePath(PATH, 200);
  const o3 = { octaves: 3 };
  const pathW = (s) => 0.045 * (1 + 0.25 * Math.sin(s * 9.1 + 0.4));
  const field = (x, z) => {
    const f = path.near(x, z);
    return { f, u: f.d / pathW(f.s), dc: Math.hypot(x - CLEARING.x, z - CLEARING.z) / CLEARING.r };
  };
  const heightF = (x, z, fd) => {
    let h = G + 0.03 * n.fbm2(x * 1.4 + 3, z * 1.4, o3) + 0.007 * n.fbm2(x * 7, z * 7, { octaves: 2 });
    h += 0.05 * sm(0.3, -1.1, x + z);                                     // the back rises gently
    const rb = Math.hypot(x - BOULDERS.x, z - BOULDERS.z);
    h += 0.04 * Math.exp(-(rb * rb) / (0.3 * 0.3));                       // the boulder field sits on a low knoll
    h -= 0.006 * (1 - sm(0.6, 1.3, fd.u));                                 // the path is worn a little into the floor
    h = mix(h, G + 0.005 + 0.004 * n.fbm2(x * 5, z * 5, { octaves: 2 }), 0.6 * (1 - sm(0.6, 1.1, fd.dc)));   // the clearing is flatter
    return h;
  };
  const height = (x, z) => heightF(x, z, field(x, z));
  // cached height / path / clearing grids (bilinear) for the thousands of placement queries
  const GN = 300, ext = 1.2, gs = (2 * ext) / GN, hG = new Float32Array((GN + 1) * (GN + 1)), pG = new Float32Array(hG.length), cG = new Float32Array(hG.length);
  for (let j = 0; j <= GN; j++) for (let i = 0; i <= GN; i++) {
    const x = -ext + i * gs, z = -ext + j * gs, fd = field(x, z), k = j * (GN + 1) + i;
    hG[k] = heightF(x, z, fd); pG[k] = fd.u; cG[k] = fd.dc;
  }
  const bil = (Gd, x, z) => {
    const fx = Math.max(0, Math.min(GN - 1e-4, (x + ext) / gs)), fz = Math.max(0, Math.min(GN - 1e-4, (z + ext) / gs));
    const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, k = j * (GN + 1) + i;
    return (Gd[k] * (1 - u) + Gd[k + 1] * u) * (1 - v) + (Gd[k + GN + 1] * (1 - u) + Gd[k + GN + 2] * u) * v;
  };
  return { noise: n, path, field, heightF, height, fast: (x, z) => bil(hG, x, z), pathU: (x, z) => bil(pG, x, z), clearD: (x, z) => bil(cG, x, z) };
}

function buildGrid(N) {
  const { slab } = FOREST_DIMS;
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

/**
 * The forest floor's vertex colour rule: (x, z, field sample fd = {u, dc}, needle zone 0..1) -> linear rgb.
 * Shared by the block and the extended world (scenes/forest-extended.js).
 */
export function forestTerrainColor(shape) {
  const n = shape.noise, c = {};
  for (const k in PAL) c[k] = col(PAL[k]);
  return (x, z, fd, nzn) => {
    const v1 = n.value2(x * 22, z * 22), v2 = n.fbm2(x * 4 + 9, z * 4, { octaves: 3 }), v3 = n.value2(x * 60, z * 60);
    // leaf litter over dark soil, reddish needle duff under the spruces, moss carpets, the worn path, the grassy clearing
    let cc = mix3(mix3(c.litter, c.litter2, cl(0.5 + 0.9 * v1)), c.litter3, cl(0.4 - v2));
    cc = mix3(cc, c.soil, 0.3 * cl(0.5 - v3));
    cc = mix3(cc, c.needles, nzn * 0.75);
    cc = mix3(cc, mix3(c.moss, c.moss2, cl(0.5 + v1)), sm(0.05, 0.5, n.fbm2(x * 2.4 - 4, z * 2.4 + 1, { octaves: 3 })) * 0.8);
    cc = mix3(cc, mix3(c.grass, c.grass2, cl(0.5 + v2)), 1 - sm(0.7, 1.05, fd.dc + 0.15 * v1));
    cc = mix3(cc, mix3(c.path, c.path2, cl(0.5 + v1)), (1 - sm(0.55, 1.15, fd.u + 0.25 * v3)) * 0.92);
    return mul3(cc, 0.9 + 0.2 * cl(0.5 + v3));
  };
}

/** needleZone(x, z) -> 0..1 under the conifers (set once the trees are placed). */
function buildTerrain(shape, needleZone) {
  const D = FOREST_DIMS, grid = buildGrid(D.n), { gx, gz, N, hw, hd, r } = grid;
  const n = shape.noise, c = {};
  for (const k in PAL) c[k] = col(PAL[k]);
  const gy = new Float32Array(gx.length);
  for (let k = 0; k < gx.length; k++) gy[k] = shape.height(gx[k], gz[k]);
  const colorAt = forestTerrainColor(shape);
  const W = N + 1;
  const TP = [], TN = [], TU = [], TC = [];
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
    const k = j * W + i, x = gx[k], z = gz[k], y = gy[k];
    const kl = j * W + Math.max(0, i - 1), kr = j * W + Math.min(N, i + 1), kd = Math.max(0, j - 1) * W + i, ku = Math.min(N, j + 1) * W + i;
    const sx = (gy[kr] - gy[kl]) / Math.max(1e-6, gx[kr] - gx[kl]), sz = (gy[ku] - gy[kd]) / Math.max(1e-6, gz[ku] - gz[kd]);
    const nrm = V.norm([-sx, 1, -sz]);
    TP.push(x, y, z); TN.push(...nrm); TU.push(0, 0);
    TC.push(...colorAt(x, z, shape.field(x, z), needleZone(x, z)));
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
  return { terrain, skirt: rawMesh(SP, SN, SU, SC, SI) };
}

// ───────────────────────────── the forest ─────────────────────────────
function buildForest(shape, seed) {
  // R and H are variables so that the extended world can run the same generators afterwards with its own random stream
  // and its own (wider) height function — the block's own content is built first, with the block's stream, unchanged
  let R = rng(seed + 17);
  const D = FOREST_DIMS, hw = D.slab.width / 2;
  let H = shape.fast;
  const nz = shape.noise;
  const bark = new Batch(), rocks = new Batch();
  const Fs = new Batch(), F = new Batch();                // foliage: Fs casts shadows, F (ground cover) does not
  const c = {}; for (const k in PAL) c[k] = col(PAL[k]);
  const inside = (x, z, m = 0.04) => rrSdf(x, z, hw, hw, D.slab.radius) < -m;
  const occ = [];
  const free = (x, z, r) => occ.every(([ox, oz, or]) => Math.hypot(x - ox, z - oz) > r + or);
  const onPath = (x, z) => shape.pathU(x, z) < 1.25;
  const inClear = (x, z) => shape.clearD(x, z) < 0.9;
  const crowns = [], trunks = [], conifers = [];

  // bark painters per species: base colour, darker furrows, moss on the up / weather side and at the foot, lichen
  const barkPaint = (bc, dark, o = {}) => (p, n, u, r) => {
    const v = 0.82 + 0.22 * nz.simplex3(p[0] * 50, p[1] * (o.vert ?? 160), p[2] * 50);
    let out = mul3(mix3(bc, dark, cl(0.5 + nz.simplex3(p[0] * 18, p[1] * 9, p[2] * 18)) * (o.mottle ?? 1)), v);
    if (o.birch) {
      // white bark with black lenticel dashes and dark diamonds at the branch scars
      const dash = sm(0.62, 0.7, nz.simplex3(p[0] * 30, p[1] * 260, p[2] * 30));
      out = mix3(out, col('#1E1C1A'), dash * 0.85);
      out = mix3(out, col('#2E2A26'), sm(0.08, 0.0, p[1] - H(p[0], p[2])) * 0.8);
    }
    const g = H(p[0], p[2]), above = p[1] - g;
    const ms = (o.moss ?? 1) * (0.5 * sm(0.25, 0.9, n[1]) * (r < 0.03 ? 1 : 0.5) + 0.9 * sm(0.14, 0.0, above) + 0.3 * sm(0.0, 0.8, -n[0] * 0.6 - n[2] * 0.4) * sm(0.6, 0.0, above));
    out = mix3(out, mix3(c.moss, c.moss2, cl(0.5 + nz.simplex3(p[0] * 40, p[1] * 40, p[2] * 40))), cl(ms) * 0.85);
    out = mix3(out, c.lichen, sm(0.6, 0.72, nz.simplex3(p[0] * 30 + 7, p[1] * 22, p[2] * 30)) * 0.4 * (o.lichen ?? 1));
    return mul3(out, 1 - 0.3 * sm(0.05, 0.0, above));
  };
  const mossTufts = (pts, r, count, upOnly = false) => {
    for (let i = 0; i < count; i++) {
      const k = Math.floor(R() * (pts.length - 1)), p = V.lerp(pts[k], pts[k + 1], R());
      const a = R() * 6.28, out = V.norm([Math.cos(a), upOnly ? R.r(0.8, 2.0) : R.r(0.2, 1.2), Math.sin(a)]);
      const q = V.add(p, V.scale(out, r * 0.95));
      const mc = mix3(c.moss, c.moss2, R());
      leaf4(F, q, V.norm(V.cross(out, [R.s(), R.s(), R.s()])), out, R.r(0.008, 0.016), 0.006, mul3(mc, 0.7), mc, 0, 0);
    }
  };
  const crownCentre = (tips, dy = 0) => {
    let x = 0, y = 0, z = 0;
    for (const t of tips) { x += t.p[0]; y += t.p[1]; z += t.p[2]; }
    const k = tips.length || 1;
    return [x / k, y / k + dy, z / k];
  };

  // ── broadleaf trees ──
  const SP = {
    oak: { bark: '#5A5044', dark: '#2E2820', furrow: 0.14, depth: 5, trunkKids: 4, kids: (d) => (d >= 3 ? 3 : 2), angle: [0.6, 1.15], up: 0.015, wob: 0.32, lenK: [0.6, 0.8], flat: 0.3, along: [0.45, 1], trunkAlong: [0.6, 1],
      leaf: { n: 40, size: 0.021, aspect: 0.55, spread: [0.065, 0.045, 0.065] }, cols: ['#34521E', '#3E5E22', '#4A6A28', '#3A5620'] },
    beech: { bark: '#8E8C86', dark: '#6A6862', furrow: 0.0, depth: 4, trunkKids: 4, kids: () => 3, angle: [0.38, 0.75], up: 0.06, wob: 0.12, lenK: [0.6, 0.78], flat: 0.15, along: [0.5, 1], trunkAlong: [0.55, 1],
      leaf: { n: 34, size: 0.021, aspect: 0.5, spread: [0.075, 0.022, 0.075], lift: 0.004 }, cols: ['#5E8A26', '#729A2E', '#86A834', '#668E2A'], vert: 30, lichen: 1.6 },
    birch: { bark: '#DCD8CC', dark: '#B8B2A4', furrow: 0.0, depth: 4, trunkKids: 4, kids: () => 3, angle: [0.4, 0.8], up: 0.1, wob: 0.16, lenK: [0.55, 0.75], flat: 0, along: [0.4, 1], trunkAlong: [0.45, 1], birch: true,
      leaf: { n: 22, size: 0.015, aspect: 0.6, spread: [0.04, 0.06, 0.04], lift: -0.035 }, cols: ['#7A9A34', '#8EAA3C', '#6E8E2E', '#B8A83A'], moss: 0.4 },
    maple: { bark: '#6A6254', dark: '#4A443A', furrow: 0.05, depth: 4, trunkKids: 4, kids: () => 3, angle: [0.45, 0.85], up: 0.07, wob: 0.2, lenK: [0.6, 0.78], flat: 0.1, along: [0.5, 1], trunkAlong: [0.5, 1],
      leaf: { n: 34, size: 0.024, aspect: 0.75, spread: [0.06, 0.045, 0.06] }, cols: ['#4E7A22', '#5E8828', '#6E9030', '#8A9A30'] },
    young: { bark: '#6E6658', dark: '#4E483E', furrow: 0.0, depth: 3, trunkKids: 3, kids: () => 3, angle: [0.45, 0.85], up: 0.08, wob: 0.18, lenK: [0.6, 0.8], flat: 0.1, along: [0.4, 1], trunkAlong: [0.35, 1],
      leaf: { n: 26, size: 0.019, aspect: 0.5, spread: [0.05, 0.035, 0.05] }, cols: ['#5A8428', '#6A9430', '#4E7622'] },
  };
  const broadleaf = (x, z, Ht, crownR, rb, sp, o = {}) => {
    const y0 = H(x, z) - 0.015, bc = col(sp.bark), dk = col(sp.dark);
    const spec = {
      depth: o.depth ?? sp.depth, seg: 36, trunkUp: 0.02, trunkWob: sp === SP.oak ? 0.09 : 0.03, up: sp.up, wob: sp.wob, taper: 0.62, radK: 0.66, flare: sp === SP.oak ? 0.7 : 0.35,
      furrow: sp.furrow, angle: sp.angle, lenK: sp.lenK, along: sp.along, trunkAlong: sp.trunkAlong, limbK: (crownR / Ht) * (o.limbK ?? 1.05), minLen: 0.015, flat: sp.flat,
      kids: (d, trunk) => (trunk ? sp.trunkKids : sp.kids(d)), paint: barkPaint(bc, dk, { birch: sp.birch, vert: sp.vert, moss: sp.moss, lichen: sp.lichen }),
    };
    const lean = o.lean || [R.s() * 0.08, 1, R.s() * 0.08];
    const sk = grow(bark, R, [x, y0, z], lean, Ht, rb, spec);
    trunks.push({ x, z, r: rb, pts: sk.limbs[0].pts, sk });
    occ.push([x, z, rb + 0.05]);
    const centre = crownCentre(sk.tips, -0.02);
    crowns.push([centre[0], centre[1], centre[2], crownR]);
    const cols = (o.cols || sp.cols).map((h) => (typeof h === 'string' ? col(h) : h));
    const ph = R() * 6, lf = { ...sp.leaf, ...(o.leaf || {}) };
    for (const t of sk.tips) {
      if (sp === SP.birch) {
        // pendulous twigs: short hanging strands carrying the leaves
        for (let s = 0; s < 3; s++) {
          const st = V.add(t.p, [R.s() * 0.02, 0, R.s() * 0.02]), strand = curve(st, V.norm([R.s() * 0.3, -1, R.s() * 0.3]), R.r(0.05, 0.1), 5, [0, 0, 0]);
          for (let k = 1; k < strand.length; k++) for (let m = 0; m < 3; m++) {
            const lc = mul3(R.pick(cols), R.r(0.85, 1.1)), a = R() * 6.28;
            leaf4(Fs, strand[k], V.norm([Math.cos(a), -0.6, Math.sin(a)]), V.norm([Math.cos(a) * 0.6, 0.6, Math.sin(a) * 0.6]), lf.size, lf.size * lf.aspect, mul3(lc, 0.75), lc, 0.01 * (k / 5 + 0.4), ph + k * 0.2);
          }
        }
      } else clump(Fs, R, t, { n: lf.n, size: lf.size, aspect: lf.aspect, spread: lf.spread, lift: lf.lift, cols, centre, Rc: crownR, sway: o.sway ?? 0.007, phase: ph, shade0: 0.32 });
    }
    // inner leaves along the last-but-one branches so the crown is not hollow
    for (const l of sk.limbs) {
      if (l.depth !== 1 || sp === SP.birch) continue;
      const mid = l.pts[Math.floor(l.pts.length * 0.6)], d = V.norm(V.sub(l.pts[l.pts.length - 1], l.pts[0]));
      clump(Fs, R, { p: mid, d, len: 0.05 }, { n: Math.round(lf.n * 0.5), size: lf.size, aspect: lf.aspect, spread: lf.spread.map((v) => v * 0.8), cols, centre, Rc: crownR, sway: 0.005, phase: ph, shade0: 0.28 });
    }
    const mk = o.mossK ?? 1;   // the extended world thins moss tufts on far trees (1 = the block's)
    for (const l of sk.limbs) if (l.r > 0.012 && sp !== SP.birch) mossTufts(l.pts, l.r, Math.round(l.r * 500 * mk), true);
    mossTufts(sk.limbs[0].pts.slice(0, 5), rb, Math.round((sp === SP.birch ? 20 : 90) * mk));
    return { sk, centre };
  };

  // ── conifers (spruce): monopodial trunk, whorls of drooping branches with needle sprays, a spire on top ──
  const needleCols = [col('#1E3A24'), col('#24422A'), col('#2C4A2E'), col('#1A3420')];
  const spruce = (x, z, Ht, Rc, rb, o = {}) => {
    const y0 = H(x, z) - 0.012, ph = R() * 6;
    const pts = curve([x, y0, z], [R.s() * 0.03, 1, R.s() * 0.03], Ht, 16, [0, 0, 0], () => [R.s() * 0.01, 0, R.s() * 0.01]);
    const bc = col('#5E4636'), dk = col('#3A2C22');
    tubeB(bark, pts, (u, a) => (rb * (1 - 0.9 * u) + 0.0015) * (1 + 0.5 * Math.exp(-u * 16)) * (1 + 0.05 * Math.sin(a * 9 + u * 60)), (p, n, u) => barkPaint(bc, dk, { moss: 0.7 })(p, n, u, rb), { radial: radialFor(rb), cap: true });
    trunks.push({ x, z, r: rb, pts });
    conifers.push([x, z, Rc]);
    occ.push([x, z, rb + 0.04]);
    crowns.push([x, y0 + Ht * 0.6, z, Rc]);
    // o.cards / o.cardK / o.stepK: needle cards per branch segment and side, their size, tier spacing (LOD in the
    // extended world; the block uses 3, 1, 1)
    const clear = o.clear ?? 0.22, step = 0.042 * (o.stepK ?? 1), cards = o.cards ?? 3, cardK = o.cardK ?? 1;
    let whorl = 0;
    for (let y = y0 + Ht * clear; y < y0 + Ht - 0.04; y += step * R.r(0.8, 1.2), whorl++) {
      const u = (y - y0) / Ht;
      const len = Rc * Math.pow(1 - u, 0.85) * R.r(0.8, 1.15) + 0.02;
      const nb = Math.max(3, Math.round((5 + Math.floor(R() * 3)) * (o.branchK ?? 1))), a0 = R() * 6.28;
      const dead = u < clear + 0.12 && R() < 0.5;
      for (let b = 0; b < nb; b++) {
        const a = a0 + (b / nb) * Math.PI * 2 + R.s() * 0.3;
        const droop = mix(-0.55, 0.35, u) + R.s() * 0.12;
        const d = V.norm([Math.cos(a), droop, Math.sin(a)]);
        const bp = curve([x + Math.cos(a) * rb * (1 - u) * 0.8, y, z + Math.sin(a) * rb * (1 - u) * 0.8], d, len, 5, [0, 0.35 + 0.3 * u, 0]);
        // keep the tiers inside the block
        if (RIM) for (const q of bp) { const sd = rrSdf(q[0], q[2], hw, hw, D.slab.radius); if (sd > -0.08) { const k = (sd + 0.08); q[0] -= Math.sign(q[0]) * k * 0.7; q[2] -= Math.sign(q[2]) * k * 0.7; } }
        if (o.twigs !== false) tubeB(bark, bp, (uu) => 0.004 * (1 - 0.7 * uu) * (0.6 + 0.6 * (1 - u)) + 0.0008, () => mul3(dk, 1.2), { radial: 4 });
        if (dead) continue;
        // needle sprays: rows of narrow cards along the branch, hanging a little (spruce branchlets)
        const n = bp.length, sdv = sides(bp, V.norm(V.cross([0, 1, 0], d)));
        for (let i = 1; i < n; i++) {
          const t = V.norm(V.sub(bp[Math.min(n - 1, i + 1)], bp[i - 1]));
          const tt = i / (n - 1);
          const shade = (0.48 + 0.52 * cl(0.25 + 0.7 * u + 0.35 * tt)) * R.r(0.88, 1.12);
          for (const sg of [-1, 1]) for (let m = 0; m < cards; m++) {
            const q = V.lerp(bp[i - 1], bp[i], (m + 0.5) / cards);
            const out = V.norm(V.add(V.add(V.scale(sdv[i], sg * 0.9), V.scale(t, 0.55)), [0, -0.55 - 0.3 * (1 - u), 0]));
            const nn = V.norm(V.add(V.cross(out, t), [0, 0.8, 0]));
            const lc = mul3(R.pick(needleCols), shade);
            const sz = cardK * 0.034 * (0.55 + 0.45 * (1 - tt)) * (0.75 + 0.5 * (1 - u)) * R.r(0.8, 1.2);
            leaf4(Fs, q, out, nn[1] < 0 ? V.scale(nn, -1) : nn, sz, sz * 0.2, mul3(lc, 0.7), lc, 0.0045 * tt * (1.3 - u * 0.5), ph + whorl * 0.13);
          }
          // a top card along the branch so the tier reads full from above
          const lc = mul3(R.pick(needleCols), shade * 1.1);
          leaf4(Fs, bp[i - 1], t, V.norm([t[0] * -0.3, 1, t[2] * -0.3]), V.len(V.sub(bp[i], bp[i - 1])) * 1.3, 0.012, mul3(lc, 0.75), lc, 0.004 * tt, ph + whorl * 0.13);
        }
      }
    }
    // the leader spire
    const top = pts[pts.length - 1];
    for (let i = 0; i < 26; i++) {
      const a = R() * 6.28, h = R() * 0.07, q = V.add(top, [0, -h, 0]), out = V.norm([Math.cos(a), 0.9 - h * 6, Math.sin(a)]);
      const lc = mul3(R.pick(needleCols), 1.15);
      leaf4(Fs, q, out, V.norm([Math.cos(a) * 0.5, 1, Math.sin(a) * 0.5]), 0.025, 0.005, mul3(lc, 0.7), lc, 0.006, ph);
    }
    // cones hanging from the upper tiers
    for (let i = 0; i < (o.cones ?? 10); i++) {
      const u = R.r(0.65, 0.9), a = R() * 6.28, rr = Rc * (1 - u) * R.r(0.4, 0.9);
      const q = [x + Math.cos(a) * rr, y0 + Ht * u - 0.01, z + Math.sin(a) * rr];
      leaf4(Fs, q, [0, -1, 0], V.norm([Math.cos(a), 0.2, Math.sin(a)]), 0.018, 0.006, col('#4A3020'), col('#6E4A30'), 0.004, ph);
    }
  };

  // ── snag: a dead standing trunk, broken top, stub limbs, bracket fungi, woodpecker holes ──
  const shelf = (p, out, s, fc) => {
    const sd = V.norm(V.cross([0, 1, 0], out)), ctr = Fs.vert(V.add(p, [0, 0.002, 0]), [0, 1, 0], [0, 0], mul3(fc, 1.1));
    const ring = [];
    for (let k = 0; k <= 8; k++) { const t = k / 8 * Math.PI; ring.push(Fs.vert(V.add(p, V.add(V.scale(sd, Math.cos(t) * s), V.scale(out, Math.sin(t) * s * 0.8))), [0, 1, 0], [0, 0], k % 2 ? fc : mul3(fc, 0.8))); }
    for (let k = 0; k < 8; k++) Fs.tri(ctr, ring[k], ring[k + 1]);
  };
  const snag = (x, z, Ht, rb) => {
    const y0 = H(x, z) - 0.012;
    const pts = curve([x, y0, z], [0.06, 1, -0.03], Ht, 12, [0.05, 0, 0]);
    const bc = col('#8E867A'), dk = col('#5A544A');
    const paint = barkPaint(bc, dk, { moss: 0.8, lichen: 2 });
    tubeB(bark, pts, (u, a) => rb * (1 - 0.35 * u) * (1 + 0.4 * Math.exp(-u * 12)) * (1 + 0.08 * Math.sin(a * 5 + u * 9)) * (u > 0.93 ? 1 - (u - 0.93) * 6 * (0.5 + 0.5 * Math.sin(a * 3)) : 1),
      (p, n, u) => { let o = paint(p, n, u, rb); const hole = sm(0.72, 0.78, nz.simplex3(p[0] * 70, p[1] * 40, p[2] * 70)); return mix3(o, col('#14100C'), hole); }, { radial: 12, cap: true, capColor: col('#A89878') });
    trunks.push({ x, z, r: rb, pts });
    occ.push([x, z, rb + 0.05]);
    for (let i = 0; i < 4; i++) {
      const u = R.r(0.35, 0.85), p = pts[Math.floor(u * (pts.length - 1))], a = R() * 6.28;
      const st = curve(p, V.norm([Math.cos(a), R.r(0, 0.6), Math.sin(a)]), R.r(0.05, 0.12), 4, [0, 0.2, 0]);
      tubeB(bark, st, (uu) => rb * 0.35 * (1 - 0.6 * uu), (pp, n) => paint(pp, n, 0, 0.01), { radial: 6, cap: true, capColor: col('#9A8A6E') });
    }
    for (let i = 0; i < 7; i++) {
      const u = R.r(0.08, 0.6), p = pts[Math.floor(u * (pts.length - 1))], a = R.r(-1, 1) + 0.6, out = [Math.cos(a), 0, Math.sin(a)];
      shelf(V.add(p, V.scale(out, rb * (1 - 0.35 * u) * 0.95)), out, R.r(0.016, 0.028), R.pick([col('#C8A46A'), col('#B88A50'), col('#D8C08E')]));
    }
  };

  // ── ground plants ──
  const frond = (p, dir, len, o) => {
    const pts = curve(p, dir, len, o.steps ?? 10, [0, -(o.droop ?? 1.3), 0]);
    const sdv = sides(pts, V.norm(V.cross([0, 1, 0], dir)));
    const ph = o.ph ?? R() * 6;
    ribbon(o.B || Fs, pts, sdv, () => o.rachis ?? 0.0016, () => o.rachisC, { fold: 0, sway: o.sway, ph });
    const n = pts.length;
    for (let i = 1; i < n; i++) {
      const u = i / (n - 1);
      const pl = len * (o.pinna ?? 0.3) * Math.pow(Math.sin(Math.PI * Math.min(1, 0.12 + u * 0.95)), 0.7);
      const t = V.norm(V.sub(pts[Math.min(n - 1, i + 1)], pts[i - 1]));
      for (const sg of [-1, 1]) for (let r = 0; r < (o.perSeg ?? 2); r++) {
        const q = V.lerp(pts[i - 1], pts[i], (r + 0.5) / (o.perSeg ?? 2));
        const out = V.norm(V.add(V.add(V.scale(sdv[i], sg), V.scale(t, o.sweep ?? 0.45)), [0, -(o.pdroop ?? 0.3), 0]));
        const nrm = V.norm(V.cross(out, t)), nn = nrm[1] < 0 ? V.scale(nrm, -1) : nrm;
        const lc = mul3(R.pick(o.cols), R.r(0.88, 1.1) * (o.shade ?? 1));
        leaf4(o.B || Fs, q, out, nn, pl * R.r(0.85, 1.1), pl * (o.aspect ?? 0.22) * (o.aspectK ?? 1), mul3(lc, 0.7), lc, o.sway * u, ph + u * 0.6);
      }
    }
  };
  const fernCols = [[col('#4E7E26'), col('#5E8E2C'), col('#3E6E22')], [col('#6A8E2A'), col('#7A9A32'), col('#5A7E26')], [col('#3E6A22'), col('#4A7626'), col('#34601E')]];
  const fern = (x, z, s, o = {}) => {   // o.nF / o.steps / o.perSeg / o.k: frond count, segments, pinna pairs, pinna size (LOD)
    const y0 = H(x, z) - 0.003, ph = R() * 6, nF = Math.max(3, Math.round((7 + Math.floor(R() * 6)) * (o.nFK ?? 1))), cols = R.pick(fernCols);
    for (let i = 0; i < nF; i++) {
      const a = i * 2.39996 + R() * 0.4;
      frond([x, y0, z], V.norm([Math.cos(a), R.r(0.9, 2.0), Math.sin(a)]), s * R.r(0.8, 1.2), { cols, rachisC: col('#4E6A2A'), sway: 0.007, droop: 2.2, pinna: 0.27, aspect: 0.24, pdroop: 0.2, sweep: 0.45, ph: ph + i * 0.3, perSeg: o.perSeg ?? 2, steps: o.steps ?? 9, shade: 0.9, aspectK: o.k });
    }
  };
  const shrub = (x, z, s, holly) => {
    // a multi-stemmed hazel (light) or a dense dark glossy holly
    const y0 = H(x, z) - 0.005, ph = R() * 6;
    const cols = holly ? [col('#1E3A1A'), col('#26421E'), col('#2E4A22')] : [col('#4A7224'), col('#5A822A'), col('#3E6820')];
    const centre = [x, y0 + s * 0.55, z];
    const stems = holly ? 1 : 4 + Math.floor(R() * 3);
    for (let k = 0; k < stems; k++) {
      const a = R() * 6.28, d = holly ? [R.s() * 0.1, 1, R.s() * 0.1] : V.norm([Math.cos(a) * 0.45, 1, Math.sin(a) * 0.45]);
      const sk = grow(bark, R, [x + R.s() * 0.01, y0, z + R.s() * 0.01], d, s * (holly ? 0.5 : 0.75), holly ? 0.008 : 0.005, {
        depth: holly ? 3 : 2, seg: 50, trunkUp: 0.05, trunkWob: 0.08, up: 0.08, wob: 0.2, taper: 0.6, radK: 0.7, angle: [0.4, 0.9], lenK: [0.6, 0.8], along: [0.3, 1], limbK: 1, minLen: 0.01,
        kids: () => 3, paint: (p, n) => mix3(col('#5A4E40'), c.moss, 0.3 * sm(0.3, 1, n[1])),
      });
      for (const t of sk.tips) clump(Fs, R, t, { n: holly ? 26 : 20, size: holly ? 0.016 : 0.021, aspect: holly ? 0.55 : 0.6, spread: [0.04, 0.03, 0.04], cols, centre, Rc: s * 0.6, sway: 0.004, phase: ph, shade0: 0.35 });
    }
    if (holly) for (let i = 0; i < 14; i++) leaf4(Fs, V.add(centre, V.scale(V.norm(R.sphere()), s * 0.45)), [0, 1, 0], [R.s(), 0.5, R.s()], 0.006, 0.005, col('#A01A14'), col('#C82A1E'), 0.003, ph);
    occ.push([x, z, s * 0.4]);
  };
  const mushroom = (x, z, kind, s) => {
    const y = H(x, z) - 0.002;
    const specs = {
      agaric: { cap: '#C42A1C', capR: 1, capH: 0.45, stem: '#EAE2D0', spots: true, h: 1.1 },
      bolete: { cap: '#7A4E2A', capR: 1.1, capH: 0.55, stem: '#D8C49A', spots: false, h: 0.8 },
      small: { cap: '#C8A87A', capR: 0.7, capH: 0.6, stem: '#E8DCC4', spots: false, h: 1.0 },
    };
    const sp = specs[kind], H0 = s * sp.h, rr = s * 0.5 * sp.capR;
    const stem = E.lathe([[0, 0], [s * 0.16, 0], [s * 0.13, H0 * 0.6], [s * 0.11, H0], [0, H0]], { segments: 8 });
    rocks.add(stem, M4.trs([x, y, z], [R.s() * 0.15, 0, R.s() * 0.15], [1, 1, 1]), () => col(sp.stem));
    const cap = E.lathe([[0, H0 - s * 0.05], [rr * 0.9, H0 - s * 0.04], [rr, H0 + rr * sp.capH * 0.25], [rr * 0.7, H0 + rr * sp.capH * 0.8], [0, H0 + rr * sp.capH]], { segments: 14 });
    const cc = col(sp.cap), sd = R() * 50;
    rocks.add(cap, M4.trs([x, y, z], [R.s() * 0.2, R() * 6, R.s() * 0.2], [1, 1, 1]), (p, n) => {
      if (n[1] < -0.2) return col('#E8DCC0');
      const spot = sp.spots ? sm(0.55, 0.62, nz.simplex3(p[0] * 900 + sd, p[1] * 900, p[2] * 900)) : 0;
      return mix3(mul3(cc, 0.85 + 0.25 * n[1]), col('#F4EEE0'), spot);
    });
  };
  const blade = (x, y, z, h, w, lean, ang, c0, c1, phase, swayK = 0.35) => {
    const s = [Math.cos(ang), 0, Math.sin(ang)];
    const fn = V.norm([-s[2] * 0.5, 1, s[0] * 0.5]);
    const ids = [];
    for (let k = 0; k <= 3; k++) {
      const t = k / 3, bw = w * Math.pow(1 - t, 0.8);
      const cc = [x + lean[0] * h * t * t, y + h * t * (1 - 0.12 * t * t), z + lean[1] * h * t * t];
      const col3 = mix3(c0, c1, Math.pow(t, 0.9)), sw = swayK * h * t * t;
      if (k < 3) { ids.push(F.vert([cc[0] - s[0] * bw, cc[1], cc[2] - s[2] * bw], fn, [sw, phase], col3)); ids.push(F.vert([cc[0] + s[0] * bw, cc[1], cc[2] + s[2] * bw], fn, [sw, phase], col3)); }
      else ids.push(F.vert(cc, fn, [sw, phase], col3));
    }
    for (let k = 0; k < 2; k++) { const a = k * 2; F.tri(ids[a], ids[a + 1], ids[a + 3]); F.tri(ids[a], ids[a + 3], ids[a + 2]); }
    F.tri(ids[4], ids[5], ids[6]);
  };
  const foxglove = (x, z) => {
    const y0 = H(x, z) - 0.003, ph = R() * 6, h = R.r(0.1, 0.17);
    const fc = R.pick([col('#B0508E'), col('#C068A0'), col('#E8D8E4')]);
    for (let i = 0; i < 7; i++) { const a = i * 2.4 + R(); leaf4(Fs, [x, y0 + 0.004, z], V.norm([Math.cos(a), 0.35, Math.sin(a)]), V.norm([Math.cos(a) * 0.3, 1, Math.sin(a) * 0.3]), R.r(0.03, 0.045), 0.012, col('#3E5E22'), col('#5A7A2E'), 0.003, ph); }
    const stem = curve([x, y0, z], [R.s() * 0.1, 1, R.s() * 0.1], h, 8, [R.s() * 0.2, 0, R.s() * 0.2]);
    ribbon(Fs, stem, sides(stem, [1, 0, 0]), () => 0.0016, () => col('#4E6A2A'), { fold: 0, sway: 0.006, ph, swayPow: 1.5 });
    for (let k = 3; k < stem.length; k++) for (let m = 0; m < 3; m++) {
      const a = m * 2.1 + k * 0.7, out = V.norm([Math.cos(a), -0.6, Math.sin(a)]);
      const u = k / (stem.length - 1);
      leaf4(Fs, stem[k], out, V.norm([Math.cos(a), 0.5, Math.sin(a)]), 0.014 * (1.1 - 0.5 * u), 0.006, mul3(fc, 0.7), fc, 0.006 * u, ph);
    }
  };
  const flowerDot = (x, z, fc, s) => {
    const y = H(x, z) + 0.006, ph = R() * 6, n0 = [0, 1, 0];
    const ctr = F.vert([x, y + 0.001, z], n0, [0.002, ph], col('#E8C040'));
    const ring = [];
    for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2, rr = i % 2 ? s * 0.4 : s; ring.push(F.vert([x + Math.cos(a) * rr, y, z + Math.sin(a) * rr], n0, [0.002, ph], fc)); }
    for (let i = 0; i < 10; i++) F.tri(ctr, ring[i], ring[(i + 1) % 10]);
  };

  // ── rocks: the mossy boulder field ──
  const rockPaint = (mossK) => (p, n) => {
    const v = 0.85 + 0.25 * nz.simplex3(p[0] * 40, p[1] * 40, p[2] * 40);
    let o = mul3(mix3(c.rock, c.rockDark, cl(0.5 + nz.simplex3(p[0] * 9, p[1] * 9, p[2] * 9))), v);
    o = mix3(o, c.lichen, sm(0.5, 0.65, nz.simplex3(p[0] * 35, p[1] * 35, p[2] * 35)) * 0.5);
    const ms = sm(0.0, 0.55, n[1] + 0.45 * nz.simplex3(p[0] * 12, p[1] * 12, p[2] * 12)) * mossK;
    return mix3(o, mix3(c.moss, c.moss2, cl(0.5 + nz.simplex3(p[0] * 50, p[1] * 50, p[2] * 50))), ms * 0.95);
  };
  const boulders = [];
  const addRock = (x, z, rx, ry, rz, yaw, sink = 0.3, mossK = 1) => {
    const m = rockMesh(R, nz, rx, ry, rz, 3);
    const y = H(x, z) + ry * (0.62 - sink);
    rocks.add(m, M4.trs([x, y, z], [R.s() * 0.15, yaw, R.s() * 0.15], [1, 1, 1]), rockPaint(mossK));
    occ.push([x, z, Math.max(rx, rz) * 0.85]);
    boulders.push({ x, z, top: y + ry * 0.55, r: Math.max(rx, rz) });
  };
  {
    const big = [[-0.62, -0.28, 0.17, 0.13], [-0.4, -0.06, 0.12, 0.1], [-0.72, 0.0, 0.11, 0.09], [-0.5, -0.45, 0.13, 0.1], [-0.28, -0.32, 0.09, 0.07], [-0.85, -0.42, 0.12, 0.11]];
    for (const [x, z, r, h] of big) addRock(x, z, r * R.r(0.9, 1.2), h, r, R() * 6, 0.3);
    for (let i = 0, made = 0; i < 400 && made < 22; i++) {
      const a = R() * 6.28, d = Math.sqrt(R()) * BOULDERS.r * 1.3, x = BOULDERS.x + Math.cos(a) * d, z = BOULDERS.z + Math.sin(a) * d;
      const r0 = R.r(0.025, 0.065);
      if (!inside(x, z, 0.08) || !free(x, z, r0 * 0.7)) continue;
      addRock(x, z, r0 * R.r(1, 1.4), r0 * R.r(0.55, 0.85), r0, R() * 6, 0.3);
      made++;
    }
    // a few scattered stones elsewhere, along the path edge
    for (let i = 0, made = 0; i < 300 && made < 10; i++) {
      const x = R.r(-hw, hw), z = R.r(-hw, hw), r0 = R.r(0.02, 0.05);
      if (!inside(x, z, 0.08) || !free(x, z, r0) || inClear(x, z) || shape.pathU(x, z) < 1.1) continue;
      addRock(x, z, r0 * 1.2, r0 * 0.7, r0, R() * 6, 0.35, 0.8);
      made++;
    }
  }

  // ── trees ──
  // conifers at the back and the left (dark), the beech grove on the right, the old oak at the front-left,
  // birches at the clearing's sunny edge, young trees in the light, a snag beside the clearing
  spruce(-0.86, -0.82, 1.45, 0.3, 0.04, { cones: 14 });
  spruce(-0.3, -0.95, 1.32, 0.27, 0.036);
  spruce(-1.0, 0.25, 1.2, 0.25, 0.034);
  spruce(0.12, -0.72, 1.1, 0.24, 0.03, { clear: 0.3 });
  spruce(-0.6, -0.7, 0.75, 0.2, 0.02, { clear: 0.12, cones: 4 });
  const oak = broadleaf(-0.55, 0.52, 0.42, 0.5, 0.075, SP.oak, { limbK: 1.35 });
  broadleaf(0.6, -0.55, 0.95, 0.38, 0.045, SP.beech);
  broadleaf(0.95, -0.38, 0.85, 0.32, 0.04, SP.beech);
  broadleaf(0.42, -0.92, 0.8, 0.3, 0.036, SP.beech);
  broadleaf(-0.1, -0.52, 0.62, 0.28, 0.034, SP.maple);
  broadleaf(0.72, 0.0, 0.7, 0.2, 0.022, SP.birch, { lean: [0.1, 1, -0.05] });
  broadleaf(0.98, 0.3, 0.6, 0.18, 0.02, SP.birch, { lean: [0.05, 1, 0.1] });
  broadleaf(-0.32, 0.88, 0.5, 0.17, 0.018, SP.birch, { lean: [-0.08, 1, 0.1] });
  snag(0.6, -0.2, 0.78, 0.034);
  // young trees and saplings in the gaps (beech, oak, little spruces)
  for (const [x, z, h] of [[-0.1, -0.5, 0.35], [0.82, -0.62, 0.3], [-0.95, 0.65, 0.32], [0.2, 0.92, 0.22], [0.75, 0.15, 0.28], [-0.18, 0.55, 0.24]]) {
    if (free(x, z, 0.05) && inside(x, z, 0.12)) broadleaf(x, z, h, h * 0.45, 0.01 + h * 0.02, SP.young, { sway: 0.01 });
  }
  for (const [x, z, h] of [[-0.12, -0.78, 0.32], [0.95, -0.85, 0.36], [-0.95, -0.1, 0.28], [0.25, -0.55, 0.22], [-1.0, 0.9, 0.3], [0.6, 0.95, 0.2]]) {
    if (free(x, z, 0.04) && inside(x, z, 0.1)) spruce(x, z, h, h * 0.32, 0.008 + h * 0.02, { clear: 0.05, cones: 0 });
  }

  // ── logs and stumps ──
  const logs = [];
  const log = (a, b, r0, rotten) => {
    a[1] = H(a[0], a[2]) + r0 * 0.6; b[1] = H(b[0], b[2]) + r0 * 0.5;
    const pts = [];
    for (let i = 0; i <= 18; i++) { const t = i / 18, q = V.lerp(a, b, t); q[1] = Math.max(q[1], H(q[0], q[2]) + r0 * 0.55) + 0.003 * Math.sin(t * 7); pts.push(q); }
    const paint = barkPaint(col(rotten ? '#5E5244' : '#6A5A48'), col('#3A3026'), { moss: 2.2 });
    tubeB(bark, pts, (u, an) => r0 * (1 - 0.18 * u) * (1 + 0.07 * Math.sin(an * 6 + u * 25)), (p, n, u) => paint(p, n, u, 0.02), { radial: 14, cap: true, capColor: col('#9A7A54') });
    mossTufts(pts, r0, Math.round(r0 * 9000), true);
    logs.push({ pts, r: r0 });
    for (let i = 0; i < 6; i++) { const q = pts[2 + Math.floor(R() * 14)]; mushroom(q[0] + R.s() * 0.004, q[2] + R.s() * 0.004, 'small', R.r(0.008, 0.012)); }
    void rotten;
  };
  log([-0.75, 0, 0.82], [-0.08, 0, 0.68], 0.036, false);
  log([0.7, 0, -0.35], [1.0, 0, -0.62], 0.028, true);
  log([-0.15, 0, -0.28], [-0.32, 0, -0.62], 0.022, true);
  const stump = (x, z, r0, h, cut) => {
    const y0 = H(x, z) - 0.01, pts = [];
    for (let i = 0; i <= 5; i++) pts.push([x, y0 + h * i / 5, z]);
    const paint = barkPaint(col('#5E5244'), col('#3A3026'), { moss: 1.6 });
    tubeB(bark, pts, (u, a) => r0 * (1 + 0.35 * Math.exp(-u * 8)) * (1 + 0.05 * Math.sin(a * 7)) * (cut ? 1 : (u > 0.7 ? 1 - (u - 0.7) * 1.6 * (0.5 + 0.5 * Math.sin(a * 4)) : 1)), (p, n, u) => paint(p, n, u, r0), { radial: 14 });
    // top: concentric growth rings (cut stump) or a jagged rotten top
    const top = [x, y0 + h, z], ctr = bark.vert(V.add(top, [0, 0.001, 0]), [0, 1, 0], [0, 0], col('#7A5A3A')), rings = [];
    const RC = 6, A = 14;
    for (let k = 1; k <= RC; k++) {
      const row = [];
      for (let i = 0; i < A; i++) {
        const a = (i / A) * Math.PI * 2, rr = r0 * (k / RC) * (1 + 0.05 * Math.sin(a * 7));
        const yy = top[1] - (cut ? 0 : 0.015 * k / RC * (0.5 + 0.5 * Math.sin(a * 4)));
        row.push(bark.vert([x + Math.cos(a) * rr, yy, z + Math.sin(a) * rr], [0, 1, 0], [0, 0], cut ? (k % 2 ? col('#B8946A') : col('#8E6A46')) : col('#5A4430')));
      }
      rings.push(row);
    }
    for (let i = 0; i < A; i++) bark.tri(ctr, rings[0][i], rings[0][(i + 1) % A]);
    for (let k = 0; k < RC - 1; k++) for (let i = 0; i < A; i++) { const a = rings[k][i], b = rings[k][(i + 1) % A], cc = rings[k + 1][i], d = rings[k + 1][(i + 1) % A]; bark.tri(a, cc, d); bark.tri(a, d, b); }
    mossTufts(pts, r0, 50);
    occ.push([x, z, r0 + 0.03]);
    return top;
  };
  stump(0.28, 0.42, 0.05, 0.05, true);
  stump(-0.2, 0.3, 0.035, 0.08, false);
  stump(0.85, -0.4, 0.04, 0.1, false);
  for (const tr of trunks.slice(5, 9)) for (let i = 0; i < 2; i++) {
    const pp = tr.pts[1 + Math.floor(R() * 2)], a2 = R() * 6.28, out = [Math.cos(a2), 0, Math.sin(a2)];
    shelf(V.add(pp, V.scale(out, tr.r * 1.05)), out, R.r(0.012, 0.02), col('#D8C090'));
  }

  // ── surface roots: the old oak's and the beeches' roots creep over the floor, some across the path ──
  const rootsOf = (tr, ok = (x, z) => inside(x, z, 0.02)) => {
    if (tr.r < 0.025) return;
    const nR = tr.r > 0.06 ? 9 : 6;
    for (let i = 0; i < nR; i++) {
      let a = (i / nR) * Math.PI * 2 + R.s() * 0.4, x = tr.x, z = tr.z;
      const pts = [[x, H(x, z) + 0.006, z]];
      const len = R.r(0.1, 0.24) * (tr.r / 0.04);
      for (let s = 0; s < len; s += 0.015) { a += R.s() * 0.3; x += Math.cos(a) * 0.015; z += Math.sin(a) * 0.015; if (!ok(x, z)) break; pts.push([x, H(x, z) + 0.004 * (1 - s / len), z]); }
      if (pts.length < 3) continue;
      const paint = barkPaint(col('#5E5446'), col('#3A3228'), { moss: 1.5 });
      tubeB(bark, pts, (u) => tr.r * 0.3 * (1 - 0.85 * u) + 0.0012, (p, n) => paint(p, n, 0, 0.01), { radial: 5 });
    }
  };
  for (const tr of trunks) rootsOf(tr);

  // ── understory placement ──
  const tryPlace = (n, rad, fn, ok = () => true, tries = 800) => {
    let made = 0;
    for (let i = 0; i < tries && made < n; i++) {
      const x = R.r(-hw, hw), z = R.r(-hw, hw);
      if (!inside(x, z, rad + 0.02) || !free(x, z, rad) || !ok(x, z)) continue;
      fn(x, z); made++;
    }
  };
  const shade = (x, z) => !onPath(x, z) && !inClear(x, z);
  tryPlace(10, 0.06, (x, z) => shrub(x, z, R.r(0.12, 0.18), false), (x, z) => shade(x, z) && shape.pathU(x, z) < 3.5);
  tryPlace(7, 0.05, (x, z) => shrub(x, z, R.r(0.1, 0.15), true), shade);
  tryPlace(150, 0.03, (x, z) => fern(x, z, R.r(0.08, 0.13)), shade, 2500);
  tryPlace(90, 0.02, (x, z) => fern(x, z, R.r(0.05, 0.08)), (x, z) => shade(x, z) || shape.clearD(x, z) > 0.75, 2000);
  // ferns and moss between the boulders
  for (const b of boulders) if (R() < 0.6) { const a = R() * 6.28; const x = b.x + Math.cos(a) * b.r * 1.1, z = b.z + Math.sin(a) * b.r * 1.1; if (inside(x, z)) fern(x, z, R.r(0.06, 0.1)); }
  // clearing: grass, foxgloves, wood anemones and bluebells
  const gc = [col('#3E5A1E'), col('#5A7A2A'), col('#7A8E36'), col('#9AA048'), col('#B8A85A')];
  for (let i = 0, made = 0; i < 40000 && made < 16000; i++) {
    const x = R.r(-hw, hw), z = R.r(-hw, hw);
    if (!inside(x, z, 0.01)) continue;
    const dcl = shape.clearD(x, z), pu = shape.pathU(x, z);
    let dens = (1 - sm(0.7, 1.15, dcl)) * 0.95 + 0.35 * sm(0.9, 1.6, pu) * (1 - sm(1.6, 3.0, pu));
    if (pu < 0.85) dens *= 0.08;
    if (R() > dens) continue;
    const h = R.r(0.014, 0.045) * (dcl < 1 ? 1.15 : 0.9);
    blade(x, H(x, z) - 0.002, z, h, 0.0022 + 0.0012 * R(), [R.s() * 0.5, R.s() * 0.5], R() * Math.PI, mul3(gc[0], 0.7), mul3(gc[1 + Math.floor(R() * 4)], R.r(0.85, 1.1)), R() * 6);
    made++;
  }
  tryPlace(14, 0.02, foxglove, (x, z) => shape.clearD(x, z) < 1.4 && shape.clearD(x, z) > 0.5 && !onPath(x, z), 1500);
  for (let i = 0, made = 0; i < 6000 && made < 500; i++) {
    const x = R.r(-hw, hw), z = R.r(-hw, hw);
    if (!inside(x, z, 0.02) || onPath(x, z)) continue;
    const dcl = shape.clearD(x, z), patch = nz.fbm2(x * 5 + 3, z * 5 - 2, { octaves: 2 });
    if (dcl > 1.8 || patch < 0.0) continue;
    flowerDot(x, z, patch > 0.25 ? col('#6A6ACC') : col('#F2F0E6'), R.r(0.004, 0.007));
    made++;
  }
  // mushrooms: fly agarics under the birches, boletes under the spruces and the oak, little clusters
  for (const [cx, cz, kind, n] of [[0.72, 0.02, 'agaric', 5], [0.98, 0.3, 'agaric', 3], [-0.3, 0.86, 'agaric', 3], [-0.5, 0.42, 'bolete', 4], [-0.82, -0.78, 'bolete', 3], [-0.95, 0.3, 'bolete', 3], [0.5, -0.5, 'small', 8]]) {
    for (let i = 0; i < n; i++) { const a = R() * 6.28, d = R.r(0.06, 0.14), x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d; if (inside(x, z) && free(x, z, 0.005)) mushroom(x, z, kind, kind === 'small' ? R.r(0.008, 0.012) : R.r(0.016, 0.026)); }
  }
  // seedlings
  const seedlingAt = (x, z) => {
    const y0 = H(x, z) - 0.002, ph = R() * 6, h = R.r(0.015, 0.05);
    const stem = curve([x, y0, z], [R.s() * 0.2, 1, R.s() * 0.2], h, 3, [0, 0, 0]);
    ribbon(F, stem, sides(stem, [1, 0, 0]), () => 0.0011, () => col('#4E5A2A'), { fold: 0, sway: 0.003, ph });
    const top = stem[stem.length - 1], lc = R.pick([col('#4E7A26'), col('#6A8E2E'), col('#3E6A22')]);
    for (let k = 0; k < 3; k++) { const a = k * 2.1 + R(); leaf4(F, top, V.norm([Math.cos(a), 0.3, Math.sin(a)]), V.norm([Math.cos(a) * 0.3, 1, Math.sin(a) * 0.3]), R.r(0.012, 0.02), 0.007, mul3(lc, 0.7), lc, 0.004, ph); }
  };
  for (let i = 0; i < 900; i++) {
    const x = R.r(-hw, hw), z = R.r(-hw, hw);
    if (!inside(x, z) || onPath(x, z) || !free(x, z, 0)) continue;
    seedlingAt(x, z);
  }
  // moss carpets: tiny bright cards in patches, on the knoll and the roots
  const needleZone = (x, z) => conifers.reduce((m, [cx, cz, cr]) => Math.max(m, 1 - sm(cr * 0.6, cr * 1.4, Math.hypot(x - cx, z - cz))), 0);
  const mossAt = (x, z, k = 1) => {
    const y = H(x, z), a = R() * 6.28, mc = mul3(R.pick([c.moss, c.moss2, col('#5E8A26'), col('#3E5E1E')]), R.r(0.8, 1.15));
    leaf4(F, [x, y + 0.002, z], [Math.cos(a), 0.35, Math.sin(a)], V.norm([R.s() * 0.4, 1, R.s() * 0.4]), R.r(0.008, 0.014) * k, 0.0045 * k, mul3(mc, 0.7), mc, 0.0008, R() * 6);
  };
  for (let i = 0, made = 0; i < 70000 && made < 24000; i++) {
    const x = R.r(-hw, hw), z = R.r(-hw, hw);
    if (!inside(x, z, 0.01) || onPath(x, z)) continue;
    const patch = nz.fbm2(x * 2.4 - 4, z * 2.4 + 1, { octaves: 3 }) + 0.4 * Math.exp(-Math.pow(Math.hypot(x - BOULDERS.x, z - BOULDERS.z) / 0.35, 2));
    if (patch < 0.08 + 0.25 * R()) continue;
    mossAt(x, z);
    made++;
  }
  // moss cushions on the boulder tops
  for (const b of boulders) for (let i = 0; i < Math.round(b.r * 1600); i++) {
    const a = R() * 6.28, d = Math.sqrt(R()) * b.r * 0.75, x = b.x + Math.cos(a) * d, z = b.z + Math.sin(a) * d;
    const y = b.top - (d / b.r) * (d / b.r) * b.r * 0.5;
    const mc = mul3(R.pick([c.moss, c.moss2, col('#6E9A30')]), R.r(0.85, 1.15));
    leaf4(F, [x, y, z], [Math.cos(a), 0.2, Math.sin(a)], V.norm([Math.cos(a) * d / b.r, 1, Math.sin(a) * d / b.r]), R.r(0.008, 0.014), 0.005, mul3(mc, 0.7), mc, 0, 0);
  }
  // leaf litter (browns, a few yellow and orange) and needles under the spruces
  const litC = [col('#6A4A2A'), col('#7E5A32'), col('#5A4026'), col('#8E6A38'), col('#9A5A2A'), col('#A88A42'), col('#4E3E28')];
  const litterAt = (x, z, nzn, k = 1) => {
    const y = H(x, z), a = R() * 6.28, nrm = V.norm([R.s() * 0.25, 1, R.s() * 0.25]);
    if (R() < nzn * 0.8) {
      const lc = mul3(col('#7A5034'), R.r(0.7, 1.1));
      leaf4(F, [x, y + 0.002, z], [Math.cos(a), 0, Math.sin(a)], nrm, R.r(0.01, 0.016) * k, 0.0012 * k, mul3(lc, 0.85), lc, 0, 0);
    } else {
      const lc = mul3(R.pick(litC), R.r(0.75, 1.05));
      leaf4(F, [x, y + 0.0025, z], [Math.cos(a), 0, Math.sin(a)], nrm, R.r(0.012, 0.022) * k, R.r(0.005, 0.009) * k, mul3(lc, 0.85), lc, 0, 0);
    }
  };
  for (let i = 0, made = 0; i < 40000 && made < 15000; i++) {
    const x = R.r(-hw, hw), z = R.r(-hw, hw);
    if (!inside(x, z, 0.012) || inClear(x, z)) continue;
    const pu = shape.pathU(x, z);
    if (pu < 0.7 && R() < 0.7) continue;
    litterAt(x, z, needleZone(x, z));
    made++;
  }
  void oak; void logs;
  // the generators, for the extended world (scenes/forest-extended.js): same species, painters and rules
  const api = {
    setRandom: (r) => { R = r; }, setHeight: (h) => { H = h; }, setRim: (on) => { RIM = on; }, rng,
    broadleaf, spruce, snag, fern, shrub, mushroom, blade, foxglove, flowerDot, addRock, log, stump, rootsOf, seedlingAt, mossAt, litterAt, mossTufts, shelf,
    SP, c, litC, gc, trunks, conifers, crowns, boulders, occ, free, bark, rocks, Fs, F,
  };
  return { bark, rocks, Fs, F, crowns, needleZone, api };
}

// ───────────────────────────── WGSL (shared with the rainforest) ─────────────────────────────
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

// ───────────────────────────── geometry assembly (no GPU) ─────────────────────────────
function buildForestGeometry(seed) {
  const shape = makeShape(seed);
  const forest = buildForest(shape, seed);
  const { terrain, skirt } = buildTerrain(shape, forest.needleZone);
  return { shape, terrain, skirt, forest };
}

// ───────────────────────────── createForest ─────────────────────────────
/**
 * Build the temperate forest diorama into `scene`.
 * opts: seed (4), floor (true), environment (true), wind (1), particles (1), autoUpdate (true)
 *       extended (false): the same world without the block-only parts, for scenes/forest-extended.js — no floor, no cut
 *         sides / bottom cap; the terrain surface is left to the caller (it draws it from the same functions).
 *         Individual switches: floor, skirt, terrain (each true unless extended).
 *       extend(api, geo) (extended mode): called after the block's own content is built and before it is meshed; it
 *         may run the block's generators (api: broadleaf, spruce, fern, ...) to add more of the same world into the same
 *         batches (same materials, foliage pipeline, wind and gusts). Its return value is exposed as `extension`.
 *       shadowFit ({center, radius}): the key-light shadow fit (default: the block's volume).
 * Returns { update(t, dt), onPointer(e, vp), dispose(), items, ready, dims, stats, shape, geo, extension }.
 */
export function createForest(engine, scene, opts = {}) {
  const seed = opts.seed ?? 4;
  const D = FOREST_DIMS, base = D.base;
  const geo = buildForestGeometry(seed);
  const T = geo.forest;
  const ext = !!opts.extended;
  const want = (k) => (opts[k] !== undefined ? opts[k] !== false : !ext);
  let extension = null;
  if (opts.extend) { T.api.setRim(false); try { extension = opts.extend(T.api, geo); } finally { T.api.setRim(true); } }
  const items = [], ownBuffers = [], meshes = [];
  const add = (m, mat, tr) => { const it = scene.add(m, mat, tr); items.push(it); meshes.push(m); return it; };
  const dev = engine.device;
  const at0 = { position: [0, base, 0] };

  const prevSoft = scene.shadow ? scene.shadow.softness : undefined, prevFit = scene.shadow ? scene.shadow.fit : undefined;
  if (opts.environment !== false) { scene.setEnvironment(FOREST_ENV); if (scene.shadow) scene.shadow.softness = 2.4; }
  // foliage is drawn by the hooks, so the shadow map is fitted to the whole forest volume
  if (scene.shadow) scene.shadow.fit = opts.shadowFit || { center: [0, base + 0.9, 0], radius: 1.9 };
  if (want('floor')) add(E.plane({ width: 240, depth: 240 }), { color: PAL.floor, roughness: 0.94, castShadow: false });
  if (want('terrain')) add(geo.terrain, { color: '#FFFFFF', roughness: 0.92, specular: 0.45 }, at0);
  if (want('skirt')) add(geo.skirt, { color: '#FFFFFF', roughness: 0.92, specular: 0.4 }, at0);
  const barkMesh = T.bark.mesh(0, true), rockMeshM = T.rocks.mesh(0, true);
  add(barkMesh, { color: '#FFFFFF', roughness: 0.88, specular: 0.4 }, at0);
  add(rockMeshM, { color: '#FFFFFF', roughness: 0.8, specular: 0.5 }, at0);

  const fol = [];
  for (const [b, shadow] of [[T.Fs, true], [T.F, false]]) { if (b.empty) continue; const m = b.mesh(base); meshes.push(m); fol.push({ mesh: m, shadow }); }
  const stats = {
    vertices: { terrain: geo.terrain.positions.length / 3 + geo.skirt.positions.length / 3, bark: barkMesh.positions.length / 3, rocks: rockMeshM.positions.length / 3,
      foliage: fol.reduce((s, f) => s + f.mesh.positions.length / 3, 0) },
  };
  stats.vertices.total = Object.values(stats.vertices).reduce((a, b) => a + b, 0);

  const S = GPUShaderStage;
  const ubLayout = (label) => dev.createBindGroupLayout({ label, entries: [{ binding: 0, visibility: S.VERTEX | S.FRAGMENT, buffer: { type: 'uniform' } }] });
  const ubuf = (label, data) => { const b = dev.createBuffer({ label, size: Math.ceil(data.byteLength / 16) * 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }); dev.queue.writeBuffer(b, 0, data); ownBuffers.push(b); return b; };

  // wind: a soft breeze from the sunny side; matte leaves, warm translucency, pale undersides
  const WIND = V.norm([0.85, 0, 0.3]);
  const windData = new Float32Array([WIND[0], WIND[2], opts.wind ?? 1, 0.75, 0, 0.22, 1.7, 0.62, 0, 0, -100, 0, 0.5, 1.2, 1.25, 1.0]);
  const windU = ubuf('forest-wind', windData), windLayout = ubLayout('forest-wind');
  const windBG = dev.createBindGroup({ layout: windLayout, entries: [{ binding: 0, resource: { buffer: windU } }] });

  // particles: falling leaves, pollen / dust motes, low golden haze, god rays, the gust's leaf burst
  const pK = opts.particles ?? 1;
  const pc = [150, 650, 60, 8 * 3, 0, 0, 560].map((v, i) => (i === 3 ? v : Math.round(v * pK)));
  const pTotal = pc.reduce((a, b) => a + b, 0);
  const PUd = new Float32Array(12 * 4 + 16 * 4 + 8 * 4);
  const G0 = base + D.ground, TOP = base + 1.75;
  const crowns = T.crowns.slice(0, 16);
  const sunL = V.norm(FOREST_ENV.sunDir);
  const SHAFTS = [[0.02, 0.1, 0.075], [-0.2, -0.02, 0.05], [0.2, 0.3, 0.055], [-0.32, -0.16, 0.045], [0.12, 0.55, 0.045], [-0.06, 0.34, 0.04], [0.3, 0.04, 0.04], [-0.42, 0.1, 0.035]];
  const leafA = E.color('#8E7A2E'), leafB = E.color('#6A4A24'), leafC = E.color('#A8622A'), shaftC = E.color('#FFD49A');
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
    PUd.set([sunL[0], sunL[1], sunL[2], 0.11], 16);
    PUd.set([0, -10, 0, 0], 20);
    PUd.set([0, -10, 0, -100], 24);
    PUd.set([leafA[0], leafA[1], leafA[2], 0.07], 28);
    PUd.set([leafB[0], leafB[1], leafB[2], 1.2], 32);
    PUd.set([leafC[0], leafC[1], leafC[2], 0.3], 36);
    PUd.set([G0 + 0.03, base + 0.8, base + 1.2, 0], 40);
    PUd.set([shaftC[0], shaftC[1], shaftC[2], 0], 44);
    crowns.forEach((q, i) => PUd.set([q[0], q[1] + base, q[2], q[3]], 48 + i * 4));
    SHAFTS.forEach(([x, z, w], i) => PUd.set([...shaftTop(x, z, geo.shape.height(x, z) + base), w], 112 + i * 4));
    dev.queue.writeBuffer(pU, 0, PUd);
  };
  const pU = dev.createBuffer({ label: 'forest-particles', size: PUd.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  ownBuffers.push(pU);
  writePU();
  const pLayout = ubLayout('forest-particles');
  const pBG = dev.createBindGroup({ layout: pLayout, entries: [{ binding: 0, resource: { buffer: pU } }] });

  // ── pipelines ──
  let disposed = false;
  let folPipe = null, folShadowPipe = null, pPipe = null;
  const report = (m) => { E.gpuErrors.push('forest: ' + m); console.error('[forest] ' + m); };
  const compile = async (label, code) => {
    const mod = dev.createShaderModule({ label, code });
    const info = await mod.getCompilationInfo();
    let bad = false;
    for (const m of info.messages) { const s = `${label} wgsl ${m.type} L${m.lineNum}:${m.linePos} ${m.message}`; if (m.type === 'error') { bad = true; report(s); } else console.warn('[forest] ' + s); }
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
  const ms = { count: engine.formats.sampleCount };
  const jobs = [];
  jobs.push((async () => {
    const mod = await compile('forest-foliage', E.WGSL.frame + FOLIAGE_WGSL);
    if (!mod) return false;
    folPipe = await makePipe('forest-foliage', {
      layout: dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.frame, windLayout] }),
      vertex: { module: mod, entryPoint: 'vs_fol', buffers: [E.VERTEX_LAYOUT] },
      fragment: { module: mod, entryPoint: 'fs_fol', targets: [{ format: engine.formats.color }] },
      primitive: { cullMode: 'none' }, depthStencil: { format: engine.formats.depth, depthWriteEnabled: true, depthCompare: 'less' }, multisample: ms,
    });
    const smod = await compile('forest-foliage-shadow', E.WGSL.frameStruct + FOLIAGE_SHADOW_WGSL);
    if (smod) folShadowPipe = await makePipe('forest-foliage-shadow', {
      layout: dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.shadowFrame, windLayout] }),
      vertex: { module: smod, entryPoint: 'vs_fols', buffers: [E.VERTEX_LAYOUT] },
      primitive: { cullMode: 'none' },
      depthStencil: { format: engine.formats.shadow, depthWriteEnabled: true, depthCompare: 'less', depthBias: 2, depthBiasSlopeScale: 2.0 },
    });
    if (!disposed) scene.changed();
    return !!folPipe;
  })());
  if (pTotal > 0) jobs.push((async () => {
    const mod = await compile('forest-particles', E.WGSL.frame + E.WGSL.trans + PARTICLE_WGSL);
    if (!mod) return false;
    pPipe = await makePipe('forest-particles', {
      layout: dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.frame, pLayout, engine.layouts.trans] }),
      vertex: { module: mod, entryPoint: 'vs_p', buffers: [] },
      fragment: { module: mod, entryPoint: 'fs_p', targets: [{ format: engine.formats.color, blend: blendPM }] },
      primitive: { cullMode: 'none' }, depthStencil: { format: engine.formats.depth, depthWriteEnabled: false, depthCompare: 'less' }, multisample: ms,
    });
    if (!disposed) scene.changed();
    return !!pPipe;
  })());
  const ready = Promise.all(jobs).then((r) => r.every(Boolean));

  // ── hooks ──
  const draw = (p, m) => { const g = engine.upload(m); p.setVertexBuffer(0, g.vb); p.setIndexBuffer(g.ib, 'uint32'); p.drawIndexed(g.count); };
  const prevOpaque = scene.onOpaque, prevShadow = scene.onShadow, prevTrans = scene.onTransparent;
  const onOpaque = (ctx) => {
    if (prevOpaque) prevOpaque(ctx);
    if (disposed || !folPipe) return;
    const p = ctx.pass;
    p.setPipeline(folPipe);
    p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, windBG);
    for (const f of fol) draw(p, f.mesh);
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
    if (disposed || !pPipe) return;
    const p = ctx.pass;
    p.setPipeline(pPipe);
    p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, pBG); p.setBindGroup(2, ctx.bindGroups.trans);
    p.draw(6, pTotal);
  };
  scene.onOpaque = onOpaque; scene.onShadow = onShadow; scene.onTransparent = onTransparent;

  // ── per-frame ──
  let lastT = null, gust = 0, gustT = -100;
  const update = (t, dt) => {
    if (disposed || t === lastT) return;
    if (dt == null) dt = lastT == null ? 1 / 60 : t - lastT;
    lastT = t;
    dt = Math.min(Math.max(dt, 0), 0.1);
    gust *= Math.exp(-0.6 * dt);
    windData[4] = gust;
    dev.queue.writeBuffer(windU, 0, windData);
  };
  const prevUpdate = scene.update;
  if (opts.autoUpdate !== false) scene.update = (t, dt) => { if (prevUpdate) prevUpdate(t, dt); update(t, dt); };

  // ── pointer: a gust front from the tap point; the drag still orbits ──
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
  const onPointer = (e, vp) => {
    if (disposed || !vp || e.type !== 'pointerdown') return false;
    const ray = rayAt(e, vp);
    let pg = [0, 0];
    if (ray) {
      const [a, b] = ray, Y = base + D.ground + 0.35, dy = b[1] - a[1];
      if (Math.abs(dy) > 1e-6) { const k = (Y - a[1]) / dy; if (k > 0) pg = [a[0] + (b[0] - a[0]) * k, a[2] + (b[2] - a[2]) * k]; }
    }
    gust = Math.min(2.4, gust + 1.4);
    gustT = engine.time;
    windData[8] = pg[0]; windData[9] = pg[1]; windData[10] = gustT; windData[11] = 1;
    writePU(gustT, 1);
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
    // vertex / index buffers the engine uploaded for this module's meshes
    for (const m of meshes) { try { const g = engine.upload(m); g.vb.destroy(); g.ib.destroy(); } catch { } }
    scene.changed();
  };

  return { update, onPointer, dispose, items, ready, dims: D, stats, shape: geo.shape, geo, extension };
}

/** Internals for offline checks (no GPU needed). */
export const _forestInternal = { buildForestGeometry, FOLIAGE_WGSL, PARTICLE_WGSL, makeShape, makePath, rrSdf, rawMesh, orient, PAL, PATH, CLEARING, BOULDERS };
