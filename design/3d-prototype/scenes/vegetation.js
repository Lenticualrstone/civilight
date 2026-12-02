// Civilight 3D prototype — shared high-quality vegetation (any scene can use it).
//
// Plants are built once per species VARIANT (a few per species), then drawn as GPU instances:
//   • a woody skeleton mesh per variant (space-colonisation branching, pipe-model radii, smooth tapered tubes with
//     Catmull-Rom paths and parallel-transport frames, procedural bark relief in the shader, silver dead wood),
//   • foliage cards per variant (alpha-to-coverage shapes drawn in the shader: juniper scale sprays, pinyon needle
//     brushes, sage leaf clusters, grass blades / seed heads, far "clump" cards), read from a storage buffer.
// Every card carries a crown-surface shading normal and an occlusion value baked from a density grid of the crown,
// so the inside of a crown is darker and the silhouette is lit like a soft volume (not a lumpy icosphere).
// Wind sway (whole plant bends with height², cards flutter), sun back-light translucency, cast shadows into the
// key-light map (onShadow) and receive them. LOD by projected size: LOD0 full cards, LOD1 a third of the cards
// (bigger), LOD2 a few dozen clump cards and only the trunk.
//
//   import { createVegetation } from './scenes/vegetation.js';
//   const veg = createVegetation(engine, scene, {
//     instances: [{ pos: [x, y, z], scale: 0.04 /* plant height */, yaw, species: 'juniper', tint: [1, 1, 1], variant }],
//     wind: { dir: [1, 0.3], strength: 1 }, lod: { eye: [x, y, z], near: 0.05, far: 0.016 }, seed: 1,
//   });
//   await veg.ready; veg.stats; veg.setLodEye(eye); veg.dispose();
//
// Species: 'juniper' (Utah juniper), 'pinyon' (pinyon pine), 'sage' (big sagebrush), 'blackbrush', 'grass' (desert
// bunch grass with seed heads). Add more with registerVegSpecies(name, def) — see SPECIES below for the shape of def.
// Unit convention: a species is built with height ≈ 1; instance.scale is the plant height in world units.

import * as E from '../engine.js';

const V = E.vec3;
const cl = (x) => Math.max(0, Math.min(1, x));
const lin = (hex) => E.color(hex).slice(0, 3);
const mixc = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
function rngOf(seed) {
  let s = (seed >>> 0) || 1;
  return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const hashStr = (str) => { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };

// card record: 20 floats = pos xyz, size | facing xyz, kind | up xyz, ao | shadeN xyz, wind/bend | colour rgb (linear), aspect
export const CARD_FLOATS = 20;
export const CARD_KIND = { blade: 0, spray: 1, needles: 2, leaves: 3, clump: 4, seedhead: 5, berrySpray: 6 };
const STRIP_KINDS = new Set([0, 5]);

// ───────────────────────────── skeleton (space colonisation) ─────────────────────────────
class Skeleton {
  constructor() { this.p = []; this.parent = []; this.dead = []; this.rFix = []; }
  node(p, parent, dead = false, rFix = 0) { this.p.push(p); this.parent.push(parent); this.dead.push(dead); this.rFix.push(rFix); return this.p.length - 1; }
  /** a chain of points from `parent` (node index or -1). Returns the last node index. */
  chain(pts, parent, dead = false, rFix = null) { let pr = parent; pts.forEach((p, i) => { pr = this.node(p, pr, dead, rFix ? rFix(i / Math.max(1, pts.length - 1)) : 0); }); return pr; }
  /** Runions et al. space colonisation toward `attractors`. */
  colonize(r, attractors, { step = 0.04, influence = 0.22, kill = 0.05, iterations = 70, tropism = [0, 0.15, 0], jitter = 0.25, from = 0 } = {}) {
    const A = attractors.map((p) => ({ p, best: -1, bd: Infinity, alive: true }));
    const upd = (start) => {
      for (const a of A) {
        if (!a.alive) continue;
        for (let i = start; i < this.p.length; i++) {
          if (i < from) continue;
          const q = this.p[i], dx = a.p[0] - q[0], dy = a.p[1] - q[1], dz = a.p[2] - q[2], d = Math.sqrt(dx * dx + dy * dy + dz * dz);
          if (d < kill) { a.alive = false; break; }
          if (d < a.bd) { a.bd = d; a.best = i; }
        }
      }
    };
    upd(0);
    for (let it = 0; it < iterations; it++) {
      const acc = new Map();
      for (const a of A) {
        if (!a.alive || a.bd > influence || a.best < 0) continue;
        const q = this.p[a.best], d = V.norm(V.sub(a.p, q));
        const s = acc.get(a.best); if (s) { s[0] += d[0]; s[1] += d[1]; s[2] += d[2]; } else acc.set(a.best, d.slice());
      }
      if (!acc.size) break;
      const start = this.p.length;
      for (const [i, s] of acc) {
        const dir = V.norm([s[0] + tropism[0] + (r() - 0.5) * jitter, s[1] + tropism[1] + (r() - 0.5) * jitter, s[2] + tropism[2] + (r() - 0.5) * jitter]);
        const q = this.p[i], np = [q[0] + dir[0] * step, q[1] + dir[1] * step, q[2] + dir[2] * step];
        this.node(np, i);
      }
      upd(start);
    }
  }
  children() { const ch = this.p.map(() => []); this.parent.forEach((p, i) => { if (p >= 0) ch[p].push(i); }); return ch; }
  /** pipe-model radii: leaves rTip, parent^e = Σ child^e; fixed radii (dead snags) stay as given. */
  radii(rTip, e = 2.3, rMax = 1, flare = null) {
    const ch = this.children(), r = new Array(this.p.length).fill(0);
    for (let i = this.p.length - 1; i >= 0; i--) {
      if (this.rFix[i]) { r[i] = this.rFix[i]; continue; }
      if (!ch[i].length) { r[i] = rTip; continue; }
      let s = 0; for (const c of ch[i]) if (!this.rFix[c]) s += Math.pow(r[c], e);
      r[i] = Math.min(rMax, Math.max(rTip, Math.pow(s, 1 / e)));
    }
    if (flare) for (let i = 0; i < r.length; i++) r[i] *= 1 + flare[0] * cl(1 - this.p[i][1] / flare[1]);
    this.r = r; this.ch = ch;
    return r;
  }
  subtree(i) { const out = [i]; for (let k = 0; k < out.length; k++) out.push(...this.ch[out[k]]); return out; }
  /** chains: follow the thickest child; side children start new chains from the junction point. */
  chains() {
    const out = [], ch = this.ch, r = this.r;
    const roots = this.parent.map((p, i) => (p < 0 ? i : -1)).filter((i) => i >= 0);
    const todo = roots.map((i) => [-1, i]);
    while (todo.length) {
      const [from, start] = todo.pop();
      const idx = from >= 0 ? [from, start] : [start];
      let cur = start;
      for (;;) {
        const c = ch[cur]; if (!c.length) break;
        let best = c[0]; for (const k of c) if (r[k] > r[best]) best = k;
        for (const k of c) if (k !== best) todo.push([cur, k]);
        if (this.dead[best] !== this.dead[cur]) { todo.push([cur, best]); break; }
        idx.push(best); cur = best;
      }
      out.push({ idx, r0: r[start], dead: this.dead[start], side: from >= 0 });
    }
    return out;
  }
}

// ───────────────────────────── tube mesh builder ─────────────────────────────
class MeshBuf {
  constructor() { this.P = []; this.N = []; this.U = []; this.C = []; this.I = []; }
  get nv() { return this.P.length / 3; }
  mesh() {
    const m = { positions: new Float32Array(this.P), normals: new Float32Array(this.N), uvs: new Float32Array(this.U), colors: new Float32Array(this.C), indices: new Uint32Array(this.I) };
    m.bounds = E.computeBounds(m.positions);
    return m;
  }
}
function catmull(pts, rads, sub) {
  if (pts.length < 2 || sub <= 1) return { P: pts.map((p) => p.slice()), R: rads.slice() };
  const P = [], R = [], n = pts.length;
  for (let i = 0; i < n - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(n - 1, i + 2)];
    for (let s = 0; s < sub; s++) {
      const t = s / sub, t2 = t * t, t3 = t2 * t;
      P.push([0, 1, 2].map((k) => 0.5 * (2 * p1[k] + (-p0[k] + p2[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t3)));
      R.push(rads[i] + (rads[i + 1] - rads[i]) * t);
    }
  }
  P.push(pts[n - 1].slice()); R.push(rads[n - 1]);
  return { P, R };
}
/** Smooth tapered tube along pts with per-point radius; uv = (fibres around, length) in bark units; tip closed. */
function tube(buf, pts, rads, { radial = 8, barkScale = 0.012, twist = 0, color = [0.4, 0.3, 0.2], dead = false, colorAt = null, capTip = true }) {
  const n = pts.length; if (n < 2) return;
  const T = [];
  for (let i = 0; i < n; i++) T.push(V.norm(V.sub(pts[Math.min(n - 1, i + 1)], pts[Math.max(0, i - 1)])));
  let Nn = Math.abs(T[0][1]) < 0.9 ? V.norm(V.cross(T[0], [0, 1, 0])) : V.norm(V.cross(T[0], [1, 0, 0]));
  const base = buf.nv, fib = Math.max(2, Math.round((2 * Math.PI * rads[0]) / barkScale));
  let arc = 0;
  for (let i = 0; i < n; i++) {
    if (i > 0) {
      arc += V.len(V.sub(pts[i], pts[i - 1]));
      const b = V.cross(T[i - 1], T[i]), bl = V.len(b);   // parallel transport
      if (bl > 1e-6) { const ax = V.scale(b, 1 / bl), ang = Math.acos(Math.max(-1, Math.min(1, V.dot(T[i - 1], T[i])))); Nn = rotAxis(Nn, ax, ang); }
      Nn = V.norm(V.sub(Nn, V.scale(T[i], V.dot(Nn, T[i]))));
    }
    const B = V.cross(T[i], Nn), c = colorAt ? colorAt(i / (n - 1), pts[i]) : color;
    for (let j = 0; j <= radial; j++) {
      const a = (j / radial) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
      const d = [Nn[0] * ca + B[0] * sa, Nn[1] * ca + B[1] * sa, Nn[2] * ca + B[2] * sa];
      buf.P.push(pts[i][0] + d[0] * rads[i], pts[i][1] + d[1] * rads[i], pts[i][2] + d[2] * rads[i]);
      buf.N.push(d[0], d[1], d[2]);
      const v = arc / barkScale;
      buf.U.push((j / radial) * fib + v * twist + (dead ? 512 : 0), v);
      buf.C.push(c[0], c[1], c[2]);
    }
  }
  const W = radial + 1;
  for (let i = 0; i < n - 1; i++) for (let j = 0; j < radial; j++) {
    const a = base + i * W + j, b = a + W;
    buf.I.push(a, a + 1, b, a + 1, b + 1, b);
  }
  if (capTip) {   // close the tip with a short cone
    const tip = V.add(pts[n - 1], V.scale(T[n - 1], rads[n - 1] * 1.2)), ti = buf.nv, c = colorAt ? colorAt(1, tip) : color;
    buf.P.push(...tip); buf.N.push(...T[n - 1]); buf.U.push(dead ? 512 : 0, arc / barkScale + 0.3); buf.C.push(...c);
    const last = base + (n - 1) * W;
    for (let j = 0; j < radial; j++) buf.I.push(last + j, last + j + 1, ti);
  }
}
function rotAxis(v, k, a) {   // Rodrigues
  const c = Math.cos(a), s = Math.sin(a), kv = V.cross(k, v), kd = V.dot(k, v);
  return [v[0] * c + kv[0] * s + k[0] * kd * (1 - c), v[1] * c + kv[1] * s + k[1] * kd * (1 - c), v[2] * c + kv[2] * s + k[2] * kd * (1 - c)];
}

// ───────────────────────────── crown density grid: shading normals + occlusion ─────────────────────────────
function densityGrid(cards, pad = 0.12, G = 16) {
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (const c of cards) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], c.p[k] - pad); mx[k] = Math.max(mx[k], c.p[k] + pad); }
  const ext = Math.max(mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2], 1e-3), cs = ext / (G - 1);
  const g = new Float32Array(G * G * G), at = (i, j, k) => (i * G + j) * G + k;
  for (const c of cards) {
    const f = [(c.p[0] - mn[0]) / cs, (c.p[1] - mn[1]) / cs, (c.p[2] - mn[2]) / cs], w = c.size * c.size * (c.aspect || 1);
    const i0 = Math.floor(f[0]), j0 = Math.floor(f[1]), k0 = Math.floor(f[2]);
    for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) for (let d = 0; d < 2; d++) {
      const i = i0 + a, j = j0 + b, k = k0 + d; if (i < 0 || j < 0 || k < 0 || i >= G || j >= G || k >= G) continue;
      g[at(i, j, k)] += w * (a ? f[0] - i0 : 1 - f[0] + i0) * (b ? f[1] - j0 : 1 - f[1] + j0) * (d ? f[2] - k0 : 1 - f[2] + k0);
    }
  }
  // blur twice (separable 1-2-1)
  const tmp = new Float32Array(g.length);
  for (let pass = 0; pass < 2; pass++) for (let ax = 0; ax < 3; ax++) {
    for (let i = 0; i < G; i++) for (let j = 0; j < G; j++) for (let k = 0; k < G; k++) {
      const q = [i, j, k]; let s = 0, w = 0;
      for (let o = -1; o <= 1; o++) { q[ax] = [i, j, k][ax] + o; if (q[ax] < 0 || q[ax] >= G) continue; const ww = o ? 1 : 2; s += g[at(q[0], q[1], q[2])] * ww; w += ww; }
      tmp[at(i, j, k)] = s / w;
    }
    g.set(tmp);
  }
  let mxv = 0; for (const v of g) mxv = Math.max(mxv, v);
  for (let i = 0; i < g.length; i++) g[i] /= mxv || 1;
  const sample = (p) => {
    const f = [(p[0] - mn[0]) / cs, (p[1] - mn[1]) / cs, (p[2] - mn[2]) / cs];
    const i0 = Math.floor(f[0]), j0 = Math.floor(f[1]), k0 = Math.floor(f[2]);
    let s = 0;
    for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) for (let d = 0; d < 2; d++) {
      const i = i0 + a, j = j0 + b, k = k0 + d; if (i < 0 || j < 0 || k < 0 || i >= G || j >= G || k >= G) continue;
      s += g[at(i, j, k)] * (a ? f[0] - i0 : 1 - f[0] + i0) * (b ? f[1] - j0 : 1 - f[1] + j0) * (d ? f[2] - k0 : 1 - f[2] + k0);
    }
    return s;
  };
  const grad = (p) => { const e = cs * 0.75; return [sample([p[0] + e, p[1], p[2]]) - sample([p[0] - e, p[1], p[2]]), sample([p[0], p[1] + e, p[2]]) - sample([p[0], p[1] - e, p[2]]), sample([p[0], p[1], p[2] + e]) - sample([p[0], p[1], p[2] - e])]; };
  const occl = (p, dir, steps = 7) => { let s = 0; for (let i = 1; i <= steps; i++) s += sample(V.add(p, V.scale(dir, cs * i * 0.9))); return s; };
  let cx = 0, cy = 0, cz = 0; for (const c of cards) { cx += c.p[0]; cy += c.p[1]; cz += c.p[2]; }
  const ctr = [cx / cards.length, cy / cards.length, cz / cards.length];
  return { sample, grad, occl, cs, ctr };
}
/** fill shadeN + ao on cards (and return the grid for woody AO). */
function shadeCrown(cards, { aoStrength = 2.0, aoMin = 0.22, outward = 0.6, upBias = 0.25 } = {}) {
  if (!cards.length) return null;
  const D = densityGrid(cards);
  for (const c of cards) {
    const g = D.grad(c.p), gl = V.len(g);
    const out = V.norm(V.sub(c.p, [D.ctr[0], D.ctr[1] * 0.85, D.ctr[2]]));
    let n = gl > 1e-6 ? V.scale(g, -1 / gl) : out;
    n = V.norm(V.add(V.add(n, V.scale(out, outward)), [0, upBias, 0]));
    c.sn = n;
    const o = D.occl(c.p, V.norm(V.add(n, [0, 0.6, 0]))) * 0.6 + D.occl(c.p, n) * 0.4;
    c.ao = Math.max(aoMin, Math.exp(-o * aoStrength * 0.55));
  }
  return D;
}

// ───────────────────────────── crown attractor shapes ─────────────────────────────
function lobesAttractors(r, lobes, n, { minY = 0.05, holes = 0 } = {}) {
  const out = []; let tries = 0;
  const bb = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (const L of lobes) for (let k = 0; k < 3; k++) { bb[k] = Math.min(bb[k], L.c[k] - L.r[k]); bb[k + 3] = Math.max(bb[k + 3], L.c[k] + L.r[k]); }
  while (out.length < n && tries++ < n * 60) {
    const p = [bb[0] + r() * (bb[3] - bb[0]), bb[1] + r() * (bb[4] - bb[1]), bb[2] + r() * (bb[5] - bb[2])];
    if (p[1] < minY) continue;
    let inside = false;
    for (const L of lobes) { const dx = (p[0] - L.c[0]) / L.r[0], dy = (p[1] - L.c[1]) / L.r[1], dz = (p[2] - L.c[2]) / L.r[2]; if (dx * dx + dy * dy + dz * dz < 1) { inside = true; break; } }
    if (!inside) continue;
    if (holes && Math.sin(p[0] * 17.3 + p[1] * 11.1) * Math.sin(p[2] * 15.7 - p[1] * 9.3) > 1 - holes) continue;
    out.push(p);
  }
  return out;
}
const dirOf = (S, i) => { const p = S.parent[i]; return p < 0 ? [0, 1, 0] : V.norm(V.sub(S.p[i], S.p[p])); };
const perp = (r, d) => { const a = V.norm(V.cross(d, Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])), b = V.cross(d, a), t = r() * 6.283; return V.norm(V.add(V.scale(a, Math.cos(t)), V.scale(b, Math.sin(t)))); };
const jitterC = (r, c, k) => { const f = 1 + (r() - 0.5) * 2 * k, h = (r() - 0.5) * k * 0.5; return [c[0] * f * (1 + h), c[1] * f, c[2] * f * (1 - h)]; };

/** woody meshes for LOD 0..2 from a skeleton */
function woodyLods(S, cfg, D) {
  const chains = S.chains(), out = [];
  const L = [{ minR: cfg.minR0 ?? 0.003, sub: 3, rad: (r) => Math.max(5, Math.min(14, Math.round(5 + r * 160))) },
    { minR: cfg.minR1 ?? 0.011, sub: 1, rad: (r) => Math.max(5, Math.min(7, Math.round(4 + r * 60))) },
    { minR: cfg.minR2 ?? 0.03, sub: 1, rad: () => 5 }];
  for (const l of L) {
    const buf = new MeshBuf();
    for (const ch of chains) {
      if (ch.r0 < l.minR) continue;
      let pts = ch.idx.map((i) => S.p[i]), rads = ch.idx.map((i) => S.r[i]);
      if (ch.side && rads[0] > rads[1] * 1.05) rads[0] = rads[1] * 1.05;   // a side branch starts at its own radius
      // drop the thin tail beyond this LOD
      let cut = pts.length; while (cut > 2 && rads[cut - 1] < l.minR * 0.5) cut--;
      pts = pts.slice(0, cut); rads = rads.slice(0, cut);
      if (pts.length < 2) continue;
      const sm = catmull(pts, rads, l.sub);
      const bark = ch.dead ? cfg.dead : cfg.bark;
      tube(buf, sm.P, sm.R, { radial: l.rad(ch.r0), barkScale: cfg.barkScale ?? 0.012, twist: ch.dead ? cfg.twist * 0.6 : cfg.twist, dead: ch.dead,
        colorAt: (t, p) => { const ao = D ? Math.max(0.35, Math.exp(-D.occl(p, [0, 1, 0], 6) * 0.5)) : 1; const g = 0.55 + 0.45 * cl(p[1] * 6); return bark.map((v) => v * ao * g); } });
    }
    out.push(buf.nv ? buf.mesh() : null);
  }
  return out;
}
/** LOD1: subset of cards, enlarged; LOD2: clump cards on a grid (or blade subsets for grass). */
function lodCards(cards, r, keep, grow) {
  const out = [];
  for (const c of cards) if (r() < keep) out.push({ ...c, size: c.size * grow });
  return out.length ? out : cards.slice(0, 1);
}
function clumpCards(cards, cell, sizeK = 0.8, kind = CARD_KIND.clump, aspect = 0.85) {
  const m = new Map();
  for (const c of cards) {
    const k = [0, 1, 2].map((a) => Math.floor(c.p[a] / cell)).join(',');
    let g = m.get(k); if (!g) m.set(k, (g = { n: 0, p: [0, 0, 0], col: [0, 0, 0], sn: [0, 0, 0], ao: 0, area: 0 }));
    g.n++; g.area += c.size * c.size;
    for (let a = 0; a < 3; a++) { g.p[a] += c.p[a]; g.col[a] += c.col[a]; g.sn[a] += c.sn[a]; }
    g.ao += c.ao;
  }
  const out = [];
  for (const g of m.values()) {
    const p = V.scale(g.p, 1 / g.n), sn = V.norm(g.sn);
    out.push({ p, size: Math.max(cell * 0.45, Math.sqrt(g.area) * sizeK), n: sn, kind, up: V.norm(V.add(sn, [0, 1.2, 0])), ao: g.ao / g.n, sn, w: 0.5, col: V.scale(g.col, 1 / g.n), aspect });
  }
  return out;
}

// ───────────────────────────── species ─────────────────────────────
// def: { variants, segs (strip segments per card; 1 = flat card), stiffness (wind), build(r, vi) -> { skeleton?, cards, cfg } }
// cards: [{ p, size, n (facing), kind, up, ao, sn, w (wind weight / blade bend), col (linear), aspect }]
const SPECIES = {};
export function registerVegSpecies(name, def) { SPECIES[name] = def; }
export const VEG_SPECIES = SPECIES;

// Utah juniper: 1–3 twisted shaggy stems fused at a flared base, an irregular lobed crown of blue-green scale sprays
// at the twig tips, open gaps, a dead silver limb or snag on many trees, frosted blue berries on some.
registerVegSpecies('juniper', {
  variants: 6, segs: 1, stiffness: 0.03, lod2Cell: 0.3,
  build(r, vi) {
    const S = new Skeleton();
    const nStem = r() < 0.3 ? 1 : 2 + Math.floor(r() * 2.2);
    const root = S.chain([[0, -0.03, 0], [0.004, 0.02, -0.003], [0.006, 0.06 + r() * 0.05, 0.002]], -1);   // short fused, flared bole
    const crownW = 0.42 + r() * 0.16, lean = [(r() - 0.5) * 0.2, 0, (r() - 0.5) * 0.2];
    for (let s = 0; s < nStem; s++) {
      const a = (s / nStem) * 6.283 + r() * 1.4, out = nStem === 1 ? 0.05 + r() * 0.1 : 0.1 + r() * 0.2, top = 0.22 + r() * 0.16, ph = r() * 6.28, b0 = S.p[root];
      const pts = [];
      for (let k = 1; k <= 6; k++) {
        const t = k / 6, w = 0.02 * Math.sin(k * 1.9 + ph);
        pts.push([b0[0] + Math.cos(a) * out * t * (1.1 - 0.3 * t) + lean[0] * t + w * Math.sin(a), b0[1] + (top - b0[1]) * t, b0[2] + Math.sin(a) * out * t * (1.1 - 0.3 * t) + lean[2] * t - w * Math.cos(a)]);
      }
      S.chain(pts, root);
    }
    const lobes = [{ c: [lean[0], 0.55 + r() * 0.1, lean[2]], r: [crownW * 0.75, 0.3, crownW * 0.75] }];
    const nl = 3 + Math.floor(r() * 4);
    for (let i = 0; i < nl; i++) { const a = r() * 6.283, d = crownW * (0.35 + r() * 0.5); lobes.push({ c: [Math.cos(a) * d + lean[0], 0.3 + r() * 0.55, Math.sin(a) * d + lean[2]], r: [0.16 + r() * 0.14, 0.13 + r() * 0.12, 0.16 + r() * 0.14] }); }
    const att = lobesAttractors(r, lobes, 300, { minY: 0.16, holes: 0.25 });
    S.colonize(r, att, { step: 0.036, influence: 0.24, kill: 0.055, iterations: 70, tropism: [0, 0.18, 0], jitter: 0.45 });
    S.radii(0.0032, 2.25, 0.08, [0.8, 0.08]);
    // a dead subtree (silver, no foliage) on many trees
    if (r() < 0.6) {
      const cand = []; for (let i = 0; i < S.p.length; i++) if (S.r[i] > 0.007 && S.r[i] < 0.022 && S.p[i][1] > 0.2) { const n = S.subtree(i).length; if (n > 5 && n < 40) cand.push(i); }
      if (cand.length) for (const k of S.subtree(cand[Math.floor(r() * cand.length)])) S.dead[k] = true;
    }
    // a bare snag poking out of the crown side
    if (r() < 0.5) {
      const from = S.p.findIndex((p, i) => i > 0 && p[1] > 0.14 && S.r[i] > 0.015);
      if (from > 0) {
        const a = r() * 6.283, L = 0.32 + r() * 0.2, q = S.p[from], pts = [];
        for (let k = 1; k <= 6; k++) { const t = k / 6; pts.push([q[0] + Math.cos(a) * L * t + 0.025 * Math.sin(k * 2.3), q[1] + L * (0.55 * t + 0.15 * Math.sin(t * 3)), q[2] + Math.sin(a) * L * t + 0.025 * Math.cos(k * 1.7)]); }
        const end = S.chain(pts, from, true, (t) => 0.014 * (1 - 0.75 * t));
        const fq = S.p[end - 2], a2 = a + (r() < 0.5 ? 0.8 : -0.8);
        S.chain([[fq[0] + Math.cos(a2) * 0.06, fq[1] + 0.06, fq[2] + Math.sin(a2) * 0.06], [fq[0] + Math.cos(a2) * 0.12, fq[1] + 0.13, fq[2] + Math.sin(a2) * 0.12]], end - 2, true, (t) => 0.005 * (1 - 0.6 * t));
      }
    }
    S.radii(0.0032, 2.25, 0.08, [0.8, 0.08]);
    // foliage: scale sprays at the living twigs
    const berries = r() < 0.45;
    const tone = [lin('#6A8068'), lin('#708562'), lin('#66827A'), lin('#657B64')][vi % 4], pal = [tone, tone.map((v) => v * 0.9), mixc(tone, lin('#7C9088'), 0.35), mixc(tone, lin('#7E8A5A'), 0.3)];
    const hue = (r() - 0.5) * 0.08, val = 0.9 + r() * 0.15;
    const cards = [];
    for (let i = 1; i < S.p.length; i++) {
      if (S.dead[i] || S.r[i] > 0.011) continue;
      const term = !S.ch[i].length, n = term ? 5 + (r() < 0.6 ? 1 : 0) : S.r[i] < 0.007 ? 2 + (r() < 0.4 ? 1 : 0) : r() < 0.6 ? 1 : 0;
      const d = dirOf(S, i), outw = V.norm([S.p[i][0], 0.0001, S.p[i][2]]);
      for (let k = 0; k < n; k++) {
        const up = V.norm(V.add(V.add(d, V.scale(outw, 0.6)), [(r() - 0.5) * 1.3, 0.2 + (r() - 0.5) * 0.9, (r() - 0.5) * 1.3]));
        const size = 0.045 + r() * 0.03;
        let c = jitterC(r, pal[Math.floor(r() * pal.length)], 0.07); c = [c[0] * val * (1 + hue), c[1] * val, c[2] * val * (1 - hue)];
        cards.push({ p: V.add(S.p[i], V.scale(up, size * 0.7)), size, n: perp(r, up), kind: berries && r() < 0.35 ? CARD_KIND.berrySpray : CARD_KIND.spray, up, ao: 1, sn: up, w: 0.6 + 0.4 * r(), col: c, aspect: 1.2 });
      }
    }
    return { skeleton: S, cards, cfg: { bark: lin('#6E5A4B'), dead: lin('#B7B2A6'), twist: 0.22, barkScale: 0.011, minR0: 0.0034, minR1: 0.01, minR2: 0.028 } };
  },
});

// Pinyon pine: one short (sometimes forked) trunk, a rounded, slightly conical dense crown of dark green needle brushes.
registerVegSpecies('pinyon', {
  variants: 5, segs: 1, stiffness: 0.03, lod2Cell: 0.28,
  build(r) {
    const S = new Skeleton();
    const root = S.node([0, 0, 0], -1), lean = [(r() - 0.5) * 0.14, 0, (r() - 0.5) * 0.14], th = 0.2 + r() * 0.12;
    const ph = r() * 6;
    const top = S.chain([1, 2, 3, 4].map((k) => [lean[0] * k / 4 + 0.012 * Math.sin(k * 1.7 + ph), th * k / 4, lean[2] * k / 4 + 0.012 * Math.cos(k * 1.3 + ph)]), root);
    if (r() < 0.35) { const a = r() * 6.28; S.chain([[lean[0] + Math.cos(a) * 0.06, th + 0.08, lean[2] + Math.sin(a) * 0.06]], top); }
    const W = 0.34 + r() * 0.1, Hc = 0.62 + r() * 0.12;
    const lobes = [{ c: [lean[0], 0.25 + Hc * 0.5, lean[2]], r: [W, Hc * 0.55, W] }, { c: [lean[0], 0.25 + Hc * 0.82, lean[2]], r: [W * 0.6, Hc * 0.35, W * 0.6] }];
    for (let i = 0; i < 3; i++) { const a = r() * 6.28; lobes.push({ c: [Math.cos(a) * W * 0.6 + lean[0], 0.35 + r() * 0.4, Math.sin(a) * W * 0.6 + lean[2]], r: [0.16, 0.14, 0.16] }); }
    const att = lobesAttractors(r, lobes, 280, { minY: 0.2, holes: 0.12 });
    S.colonize(r, att, { step: 0.035, influence: 0.22, kill: 0.05, iterations: 70, tropism: [0, 0.22, 0], jitter: 0.3 });
    S.radii(0.003, 2.3, 0.07, [0.5, 0.05]);
    const pal = [lin('#3F5638'), lin('#4A5F3E'), lin('#3C5444'), lin('#4E6242')], val = 0.9 + r() * 0.2;
    const cards = [];
    for (let i = 1; i < S.p.length; i++) {
      if (S.r[i] > 0.01) continue;
      const term = !S.ch[i].length, n = term ? 5 : S.r[i] < 0.006 ? 2 : r() < 0.6 ? 1 : 0, d = dirOf(S, i), outw = V.norm([S.p[i][0], 0.0001, S.p[i][2]]);
      for (let k = 0; k < n; k++) {
        const up = V.norm(V.add(V.add(d, V.scale(outw, 0.4)), [(r() - 0.5) * 1.2, 0.45 + (r() - 0.5) * 0.8, (r() - 0.5) * 1.2]));
        const size = 0.05 + r() * 0.025;
        cards.push({ p: V.add(S.p[i], V.scale(up, size * 0.5)), size, n: perp(r, up), kind: CARD_KIND.needles, up, ao: 1, sn: up, w: 0.6 + 0.4 * r(), col: jitterC(r, pal[Math.floor(r() * pal.length)], 0.12).map((v) => v * val), aspect: 1.1 });
      }
    }
    return { skeleton: S, cards, cfg: { bark: lin('#5F5046'), dead: lin('#A9A397'), twist: 0.05, barkScale: 0.012, minR0: 0.003, minR1: 0.01, minR2: 0.026 } };
  },
});

// Sagebrush family: many twisted grey stems from the base, a low dome of small silvery 3-toothed leaf clusters.
function shrubDef({ leaf, bark, dome = [0.62, 0.5], perTerm = 5, perTwig = 1.6, rTip = 0.0024, size = [0.05, 0.03], stems = [4, 7], holes = 0.15 }) {
  return {
    variants: 5, segs: 1, stiffness: 0.06, lod2Cell: 0.28, lod2Kind: CARD_KIND.leaves, lod2Size: 1.0, lod2Aspect: 1.1,
    build(r) {
      const S = new Skeleton();
      const root = S.node([0, 0, 0], -1);
      const ns = stems[0] + Math.floor(r() * (stems[1] - stems[0] + 1));
      for (let s = 0; s < ns; s++) {
        const a = (s / ns) * 6.283 + r() * 0.9, out = 0.06 + r() * 0.2, top = 0.14 + r() * 0.14, ph = r() * 6;
        S.chain([1, 2, 3, 4].map((k) => { const t = k / 4; return [Math.cos(a) * out * t + 0.015 * Math.sin(k * 2.1 + ph), top * t, Math.sin(a) * out * t + 0.015 * Math.cos(k * 1.7 + ph)]; }), root);
      }
      const W = dome[0] * (0.85 + r() * 0.3), Hd = dome[1] * (0.85 + r() * 0.3);
      const lobes = [{ c: [0, Hd * 0.62, 0], r: [W, Hd * 0.6, W] }];
      for (let i = 0; i < 5; i++) { const a = r() * 6.28, d = W * (0.3 + r() * 0.5); lobes.push({ c: [Math.cos(a) * d, Hd * (0.5 + r() * 0.5), Math.sin(a) * d], r: [0.18 + r() * 0.12, 0.14 + r() * 0.1, 0.18 + r() * 0.12] }); }
      const att = lobesAttractors(r, lobes, 260, { minY: 0.16, holes });
      S.colonize(r, att, { step: 0.04, influence: 0.22, kill: 0.055, iterations: 60, tropism: [0, 0.12, 0], jitter: 0.5 });
      S.radii(rTip, 2.2, 0.05, [0.3, 0.04]);
      const pal = leaf.map(lin), val = 0.9 + r() * 0.2, cards = [];
      for (let i = 1; i < S.p.length; i++) {
        if (S.r[i] > rTip * 2.6) continue;
        const term = !S.ch[i].length, n = term ? perTerm : Math.floor(perTwig + r()), d = dirOf(S, i), outw = V.norm([S.p[i][0], 0.0001, S.p[i][2]]);
        for (let k = 0; k < n; k++) {
          const up = V.norm(V.add(V.add(d, V.scale(outw, 0.4)), [(r() - 0.5) * 0.9, 0.45 + (r() - 0.5) * 0.6, (r() - 0.5) * 0.9]));
          const sz = size[0] + r() * size[1];
          cards.push({ p: V.add(S.p[i], V.scale(up, sz * 0.5)), size: sz, n: perp(r, up), kind: CARD_KIND.leaves, up, ao: 1, sn: up, w: 0.7 + 0.3 * r(), col: jitterC(r, pal[Math.floor(r() * pal.length)], 0.1).map((v) => v * val), aspect: 1.15 });
        }
      }
      return { skeleton: S, cards, cfg: { bark: lin(bark), dead: lin('#9E978A'), twist: 0.3, barkScale: 0.008, minR0: rTip * 1.2, minR1: 0.008, minR2: 0.02 } };
    },
  };
}
registerVegSpecies('sage', shrubDef({ leaf: ['#84927A', '#8E9A80', '#7A8A72', '#939882'], bark: '#6E665B' }));
registerVegSpecies('blackbrush', shrubDef({ leaf: ['#6F735E', '#7A7C64', '#646A57'], bark: '#47423C', perTerm: 4, perTwig: 1.1, rTip: 0.0022, size: [0.04, 0.02], dome: [0.6, 0.45], holes: 0.3 }));

// Desert bunch grass (galleta / ricegrass): a fountain of thin curved blades, straw tips, a few seed heads.
registerVegSpecies('grass', {
  variants: 5, segs: 4, stiffness: 0.2,
  build(r) {
    const cards = [], green = lin('#8E9663'), straw = lin('#CDBB8C'), dry = r();
    const n = 50 + Math.floor(r() * 24);
    for (let i = 0; i < n; i++) {
      const a = r() * 6.283, rr = Math.sqrt(r()) * 0.07, spread = 0.08 + Math.pow(r(), 0.6) * 0.9;
      const dir = V.norm([Math.cos(a) * spread, 1, Math.sin(a) * spread]), len = 0.45 + r() * 0.5;
      const col = mixc(green, straw, cl(dry * 0.7 + r() * 0.5)).map((v) => v * (0.85 + r() * 0.3));
      cards.push({ p: [Math.cos(a) * rr, -0.02, Math.sin(a) * rr], size: len, n: V.norm([Math.cos(a), 0, Math.sin(a)]), kind: CARD_KIND.blade, up: dir, ao: 1, sn: V.norm([dir[0] * 0.5, 1, dir[2] * 0.5]), w: 0.1 + r() * 0.6 * spread, col, aspect: 0.009 + r() * 0.007 });
    }
    const heads = r() < 0.75 ? 3 + Math.floor(r() * 6) : 0;
    for (let i = 0; i < heads; i++) {
      const a = r() * 6.283, dir = V.norm([Math.cos(a) * 0.25 * r(), 1, Math.sin(a) * 0.25 * r()]);
      cards.push({ p: [0, -0.02, 0], size: 1.0 + r() * 0.3, n: V.norm([Math.cos(a), 0, Math.sin(a)]), kind: CARD_KIND.seedhead, up: dir, ao: 1, sn: [0, 1, 0], w: 0.08 + r() * 0.12, col: straw.map((v) => v * (0.95 + r() * 0.2)), aspect: 0.014 });
    }
    return { skeleton: null, cards, cfg: {} };
  },
  lods(cards, r) { return [cards, lodCards(cards, r, 0.35, 1).map((c) => ({ ...c, aspect: c.aspect * 1.8 })), lodCards(cards, r, 0.1, 1).map((c) => ({ ...c, aspect: c.aspect * 3.6 }))]; },
  lodSegs: [4, 2, 1],
});

/** Build one species variant (unit height): { wood: [mesh|null ×3], cards: [[...] ×3], height } */
function buildVariant(name, vi, seed) {
  const def = SPECIES[name]; if (!def) throw new Error('vegetation: unknown species ' + name);
  const r = rngOf(hashStr(name + ':' + vi) ^ seed);
  const res = def.build(r, vi);
  const D = shadeCrown(res.cards.filter((c) => !STRIP_KINDS.has(c.kind)));
  if (res.skeleton) { const S = res.skeleton; if (!S.r) S.radii(0.003); if (!S.ch || S.ch.length !== S.p.length) S.ch = S.children(); }
  const wood = res.skeleton ? woodyLods(res.skeleton, res.cfg, D) : [null, null, null];
  let lods;
  if (def.lods) lods = def.lods(res.cards, r);
  else lods = [res.cards, lodCards(res.cards, r, 0.2, 2.0), clumpCards(res.cards, def.lod2Cell || 0.3, def.lod2Size || 0.8, def.lod2Kind ?? CARD_KIND.clump, def.lod2Aspect || 0.85)];
  let hmax = 0; for (const c of res.cards) hmax = Math.max(hmax, c.p[1] + c.size);
  return { wood, cards: lods, segs: def.lodSegs || [def.segs || 1, def.segs || 1, def.segs || 1], height: hmax };
}

// ───────────────────────────── shaders ─────────────────────────────
const VEG_COMMON = /* wgsl */`
struct VegU { wind: vec4f /*dir x, dir z, strength, time*/, misc: vec4f /*translucency, ambient boost, 0, 0*/ };
@group(1) @binding(0) var<uniform> VU: VegU;
@group(1) @binding(1) var<storage, read> cards: array<vec4f>;
struct PIn { @location(0) a: vec4f /*pos, scale*/, @location(1) b: vec4f /*yaw, cardStart, segs, stiffness*/, @location(2) c: vec4f /*tint, phase*/ };
fn vh1(x: f32) -> f32 { return fract(sin(x * 127.1 + 311.7) * 43758.5453); }
fn vh3(p: vec3f) -> f32 { return fract(sin(dot(p, vec3f(12.9898, 78.233, 37.719))) * 43758.5453); }
fn rotYv(v: vec3f, s: f32, c: f32) -> vec3f { return vec3f(v.x * c + v.z * s, v.y, -v.x * s + v.z * c); }
fn windOffset(lp: vec3f, base: vec3f, sc: f32, stiff: f32, ph: f32) -> vec3f {
  let t = VU.wind.w;
  let g = 0.55 + 0.45 * sin(t * 0.83 + base.x * 0.9 + base.z * 0.7 + ph * 6.28) * sin(t * 0.31 + ph * 3.0 + base.z * 0.3);
  let h = max(lp.y, 0.0);
  let bend = VU.wind.z * stiff * h * h * g;
  let wd = vec3f(VU.wind.x, 0.0, VU.wind.y);
  let side = vec3f(-wd.z, 0.0, wd.x);
  return (wd * bend + side * bend * 0.3 * sin(t * 1.7 + ph * 9.0)) * sc;
}
`;
const VEG_CARD_VS = /* wgsl */`
struct COut {
  @builtin(position) pos: vec4f, @location(0) wp: vec3f, @location(1) sn: vec3f, @location(2) uv: vec2f, @location(3) col: vec3f,
  @location(4) info: vec4f /*kind, ao, seed, t*/, @location(5) fo: vec3f,
};
@vertex fn vs_card(@builtin(vertex_index) vi: u32, I: PIn) -> COut {
  let segs = max(u32(I.b.z + 0.5), 1u);
  let per = 6u * segs;
  let ci = u32(I.b.y + 0.5) + vi / per;
  let k = vi % per; let seg = f32(k / 6u); let corner = k % 6u;
  var lc = array<vec2f, 6>(vec2f(0.0, 0.0), vec2f(1.0, 0.0), vec2f(1.0, 1.0), vec2f(0.0, 0.0), vec2f(1.0, 1.0), vec2f(0.0, 1.0));
  let q = lc[corner];
  let A = cards[ci * 5u]; let B = cards[ci * 5u + 1u]; let C = cards[ci * 5u + 2u]; let D = cards[ci * 5u + 3u]; let Cc = cards[ci * 5u + 4u];
  let sc = I.a.w; let s = sin(I.b.x); let c = cos(I.b.x);
  let base = I.a.xyz;
  let kind = i32(B.w + 0.5);
  let seed = vh3(A.xyz * 31.7 + vec3f(f32(ci) * 0.013));
  let center = base + rotYv(A.xyz, s, c) * sc + windOffset(A.xyz, base, sc, I.b.w, I.c.w);
  var wn = rotYv(B.xyz, s, c); let wu = rotYv(C.xyz, s, c); let wsn = rotYv(D.xyz, s, c);
  var p: vec3f; var uv: vec2f; var N: vec3f; var fnrm: vec3f;
  let t = VU.wind.w;
  if (kind == 0 || kind == 5) {   // strip (blade / seed head): bent along the facing direction, tapered
    let tt = (seg + q.y) / f32(segs);
    let across = q.x * 2.0 - 1.0;
    let len = A.w * sc;
    let bend = D.w;
    let side = normalize(cross(wu, wn) + vec3f(1e-5, 0.0, 0.0));
    let g = 0.6 + 0.4 * sin(t * 1.3 + seed * 6.28 + base.x * 2.0);
    let wd = vec3f(VU.wind.x, 0.0, VU.wind.y) * VU.wind.z * I.b.w * g;
    var width = len * Cc.w * (1.0 - pow(tt, 1.6) * 0.92);
    if (kind == 5) { width = len * Cc.w * select(0.45, 1.0, tt > 0.55) * (1.0 - pow(tt, 3.0) * 0.8); }
    let tang = normalize(wu + wn * 2.0 * bend * tt + wd * 2.0 * tt);
    p = center + wu * len * tt + wn * bend * len * tt * tt + wd * len * tt * tt + side * across * width;
    N = normalize(cross(side, tang)); if (N.y < 0.0) { N = -N; }
    N = normalize(N + wsn * 0.6);
    fnrm = N;
    uv = vec2f(across, tt);
  } else {                        // card: partly turned toward the eye so it never goes edge-on
    let toCam = normalize(F.camPos.xyz - center);
    if (dot(wn, toCam) < 0.0) { wn = -wn; }
    let nn = normalize(mix(wn, toCam, 0.45));
    var side = cross(wu, nn); if (length(side) < 1e-4) { side = cross(vec3f(0.0, 1.0, 0.0), nn); }
    side = normalize(side);
    let upv = cross(nn, side);
    let qq = q * 2.0 - vec2f(1.0);
    let fl = sin(t * 4.3 + seed * 6.28) * 0.06 * A.w * sc * D.w * VU.wind.z;
    p = center + (side * qq.x + upv * qq.y * Cc.w) * A.w * sc + nn * fl * (qq.y + 1.0);
    N = wsn; fnrm = nn;
    uv = qq;
  }
  var o: COut;
  o.pos = F.viewProj * vec4f(p, 1.0); o.wp = p; o.sn = N; o.uv = uv; o.col = Cc.rgb * I.c.rgb;
  o.info = vec4f(f32(kind), C.w, seed, 0.0); o.fo = fnrm;
  return o;
}
`;
const VEG_SHAPES = /* wgsl */`
fn sdSeg(p: vec2f, a: vec2f, b: vec2f) -> vec2f { let pa = p - a; let ba = b - a; let t = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0); return vec2f(length(pa - ba * t), t); }
// every shape returns (signed distance, + inside, in card uv units; brightness; tip / bulge 0..1)
fn shapeSpray(p0: vec2f, seed: f32, berries: bool) -> vec3f {
  let curve = (vh1(seed) - 0.5) * 0.5;
  let p = vec2f(p0.x - curve * (p0.y + 1.0) * (p0.y + 1.0) * 0.25, p0.y);
  var best = -1.0; var tip = 0.0; var id = 0.0;
  {
    let d = sdSeg(p, vec2f(0.0, -1.0), vec2f(0.0, 0.95));
    let w = 0.1 * (1.0 - 0.45 * d.y) * (0.72 + 0.28 * abs(sin(d.y * 44.0)));
    let s = w - d.x; if (s > best) { best = s; tip = d.y; id = floor(d.y * 22.0); }
  }
  for (var i = 0; i < 7; i++) {
    let fi = f32(i);
    let side = select(-1.0, 1.0, (i & 1) == 0);
    let y0 = -0.8 + fi * 0.24;
    let len = (0.8 - fi * 0.085) * (0.7 + 0.45 * vh1(seed + fi * 3.1));
    let ang = 0.6 + 0.35 * vh1(seed * 1.7 + fi);
    let dir = vec2f(side * sin(ang), cos(ang));
    let a = vec2f(0.0, y0); let b = a + dir * len;
    let d = sdSeg(p, a, b);
    let w = 0.088 * (1.0 - 0.5 * d.y) * (0.7 + 0.3 * abs(sin(d.y * 34.0 + fi)));
    let s = w - d.x; if (s > best) { best = s; tip = 0.35 + 0.65 * d.y; id = fi * 17.0 + floor(d.y * 14.0); }
    let m = a + dir * len * (0.45 + 0.2 * vh1(seed + fi));
    let dir2 = normalize(dir + vec2f(-side * 0.7, 0.6));
    let d2 = sdSeg(p, m, m + dir2 * len * 0.42);
    let s2 = 0.07 * (1.0 - 0.5 * d2.y) * (0.7 + 0.3 * abs(sin(d2.y * 26.0))) - d2.x; if (s2 > best) { best = s2; tip = 0.55 + 0.45 * d2.y; id = fi * 31.0 + 7.0 + floor(d2.y * 8.0); }
    if (berries && vh1(seed * 3.3 + fi) > 0.55) {
      let bc = b + dir * 0.05; let bd = 0.1 - length(p - bc);
      if (bd > best) { best = bd; tip = 2.0; }
    }
  }
  return vec3f(best, 0.84 + 0.32 * vh1(id + seed * 13.0), tip);
}
fn shapeNeedles(p: vec2f, seed: f32) -> vec3f {
  var best = -1.0; var tip = 0.0; var id = 0.0;
  { let d = sdSeg(p, vec2f(0.0, -1.0), vec2f(0.0, -0.35)); let s = 0.07 * (1.0 - 0.4 * d.y) - d.x; if (s > best) { best = s; tip = 0.0; } }
  for (var i = 0; i < 22; i++) {
    let fi = f32(i);
    let a = (fi / 21.0 - 0.5) * 2.6 + (vh1(seed + fi) - 0.5) * 0.3;
    let len = 0.85 + 0.55 * vh1(seed * 2.3 + fi);
    let o = vec2f(0.0, -0.95 + 0.75 * vh1(seed + fi * 7.0));
    let dir = vec2f(sin(a), cos(a) * 0.95);
    let d = sdSeg(p, o, o + dir * len);
    let s = 0.045 * (1.0 - 0.6 * d.y) - d.x;
    if (s > best) { best = s; tip = d.y; id = fi; }
  }
  return vec3f(best, 0.85 + 0.3 * vh1(id + seed * 5.0), tip);
}
fn shapeLeaves(p: vec2f, seed: f32) -> vec3f {
  var best = -1.0; var tip = 0.0; var id = 0.0;
  { let d = sdSeg(p, vec2f(0.0, -1.0), vec2f(0.0, 0.6)); let s = 0.04 - d.x; if (s > best) { best = s; tip = 0.1; } }
  for (var i = 0; i < 10; i++) {
    let fi = f32(i);
    let side = select(-1.0, 1.0, (i & 1) == 0);
    let y = -0.8 + fi * 0.17;
    let ang = 0.45 + 0.5 * vh1(seed + fi * 1.3);
    let dir = vec2f(side * sin(ang), cos(ang));
    let L = 0.32 * (0.75 + 0.45 * vh1(seed * 1.9 + fi)) * (1.0 - fi * 0.04);
    let c0 = vec2f(0.0, y) + dir * (L + 0.02);
    let q = p - c0;
    let u = dot(q, dir); let v = dot(q, vec2f(dir.y, -dir.x));
    let un = clamp((u + L) / (2.0 * L), 0.0, 1.0);
    var wdt = 0.13 * (0.3 + 0.7 * un);
    var tipCut = L - u;
    if (un > 0.78) { tipCut = min(tipCut, L - u - 0.09 * (1.0 - abs(cos(v / max(wdt, 1e-3) * 4.7)))); }   // three teeth
    let s = min(wdt - abs(v), min(u + L, tipCut));
    if (s > best) { best = s; tip = un; id = fi; }
  }
  return vec3f(best, 0.86 + 0.28 * vh1(id + seed * 7.0), tip);
}
fn shapeClump(p: vec2f, seed: f32) -> vec3f {   // far LOD: a ragged cluster of many small tufts
  var best = -1.0; var bul = 0.0; var id = 0.0;
  for (var i = 0; i < 20; i++) {
    let fi = f32(i);
    let a = fi * 2.399 + seed * 6.28;
    let rr = sqrt((fi + 0.5) / 20.0) * 0.74 * (0.8 + 0.3 * vh1(seed * 3.0 + fi));
    let c = vec2f(cos(a), sin(a)) * rr;
    let r = 0.19 + 0.11 * vh1(seed + fi * 1.7);
    let d = length(p - c);
    let ang = atan2(p.y - c.y, p.x - c.x);
    let s = r * (0.8 + 0.2 * sin(ang * 5.0 + fi * 2.0)) - d;
    if (s > best) { best = s; bul = sqrt(max(0.0, 1.0 - d * d / (r * r))); id = fi; }
  }
  return vec3f(best, 0.78 + 0.4 * vh1(id + seed * 3.0) * (0.55 + 0.45 * bul), bul);
}
fn vegShape(kind: i32, uv: vec2f, seed: f32) -> vec3f {
  if (kind == 1 || kind == 6) { return shapeSpray(uv, seed, kind == 6); }
  if (kind == 2) { return shapeNeedles(uv, seed); }
  if (kind == 3) { return shapeLeaves(uv, seed); }
  if (kind == 4) { return shapeClump(uv, seed); }
  if (kind == 5) {   // seed head: bare stalk, then a beaded spike of grains
    var s = 0.45 - abs(uv.x);
    if (uv.y > 0.55) { s = (0.6 + 0.4 * abs(sin(uv.y * 60.0))) - abs(uv.x); }
    return vec3f(s * 0.5, 1.0, uv.y);
  }
  return vec3f((1.0 - abs(uv.x)) * 0.5, 1.0, uv.y);   // blade
}
`;
const VEG_CARD_FS = /* wgsl */`
@fragment fn fs_card(v: COut, @builtin(front_facing) ff: bool) -> @location(0) vec4f {
  let fw = max(length(fwidth(v.uv)), 1e-4) * 0.75;
  let kind = i32(v.info.x + 0.5);
  let sh3 = vegShape(kind, v.uv, v.info.z);
  let alpha = sat(sh3.x / fw + 0.8);   // slight dilation keeps sub-pixel twigs from thinning out with distance
  if (alpha < 0.02) { discard; }
  let Vd = normalize(F.camPos.xyz - v.wp);
  let L = normalize(F.sunDir.xyz);
  var base = v.col * sh3.y;
  var ao = v.info.y;
  var thin = 0.55; var bulge = 0.0;
  if (kind == 0 || kind == 5) {   // blades: dark root, sunlit straw tips
    ao *= 0.45 + 0.55 * smoothstep(0.0, 0.7, v.uv.y);
    base *= mix(0.85, 1.18, smoothstep(0.4, 1.0, v.uv.y));
    thin = 0.7;
  } else if (kind == 1 || kind == 6) {
    if (sh3.z > 1.5) { base = vec3f(0.30, 0.36, 0.48) * (0.8 + 0.4 * vh1(v.info.z)); thin = 0.1; }   // frosted juniper berry
    else { base *= mix(0.92, 1.14, sh3.z); }
  } else if (kind == 2) { base *= mix(0.85, 1.12, sh3.z); thin = 0.45; }
  else if (kind == 3) { base *= mix(0.95, 1.1, sh3.z); thin = 0.4; }
  else if (kind == 4) { bulge = sh3.z; }
  var fnv = normalize(v.fo); if (dot(fnv, Vd) < 0.0) { fnv = -fnv; }
  var N = normalize(normalize(v.sn) * 1.0 + fnv * (0.3 + 0.6 * bulge));
  if (kind == 0 || kind == 5) { N = normalize(v.sn); if (!ff) { N = normalize(N + fnv * 0.5); } }
  let sh = shadowAt(v.wp, N, v.pos.xy);
  let nl = dot(N, L);
  let wrap = sat((nl + 0.3) / 1.3);
  let sun = F.sunColor.rgb / PI;
  var c = base * sun * wrap * sh * mix(1.0, ao, 0.45);
  c += base * irradiance(N) * mix(0.72, 1.0, sh) * ao * (1.0 + VU.misc.y);
  // back light through thin leaves (sun behind the plant)
  let back = pow(sat(dot(-Vd, L)), 3.0);
  c += base * mix(vec3f(1.0), base * 2.2, 0.5) * sun * thin * VU.misc.x * (0.25 * sat(-nl) + back) * sh * (0.4 + 0.6 * ao);
  // soft waxy sheen
  let H = normalize(L + Vd);
  c += F.sunColor.rgb * pow(sat(dot(N, H)), 24.0) * 0.025 * sh * ao;
  var s: Surf; s.base = base; s.rough = 0.7; s.metal = 0.0; s.cc = 0.0; s.ccr = 0.1; s.spec = 0.3;
  c += localLights(v.wp, N, Vd, s);
  return vec4f(fogMix(c, v.wp), alpha);
}
`;
const VEG_CARD_SHADOW_FS = /* wgsl */`
@fragment fn fs_card_sh(v: COut) {
  let kind = i32(v.info.x + 0.5);
  if (kind == 0 || kind == 5) { return; }
  if (vegShape(kind, v.uv, v.info.z).x < 0.0) { discard; }
}
`;
const VEG_WOOD = /* wgsl */`
struct WIn { @location(0) pos: vec3f, @location(1) nrm: vec3f, @location(2) uv: vec2f, @location(3) col: vec3f,
  @location(4) a: vec4f, @location(5) b: vec4f, @location(6) c: vec4f };
struct WOut { @builtin(position) pos: vec4f, @location(0) wp: vec3f, @location(1) n: vec3f, @location(2) uv: vec2f, @location(3) col: vec3f, @location(4) sc: f32 };
@vertex fn vs_wood(I: WIn) -> WOut {
  let sc = I.a.w; let s = sin(I.b.x); let c = cos(I.b.x);
  let base = I.a.xyz;
  let p = base + rotYv(I.pos, s, c) * sc + windOffset(I.pos, base, sc, I.b.w, I.c.w);
  var o: WOut;
  o.pos = F.viewProj * vec4f(p, 1.0); o.wp = p; o.n = rotYv(I.nrm, s, c); o.uv = I.uv; o.col = I.col * I.c.rgb; o.sc = sc;
  return o;
}
fn wn2(p: vec2f) -> f32 {
  let i = floor(p); let f = fract(p); let u = f * f * (vec2f(3.0) - 2.0 * f);
  let h = vec4f(vh1(i.x + i.y * 57.0), vh1(i.x + 1.0 + i.y * 57.0), vh1(i.x + (i.y + 1.0) * 57.0), vh1(i.x + 1.0 + (i.y + 1.0) * 57.0));
  return mix(mix(h.x, h.y, u.x), mix(h.z, h.w, u.x), u.y);
}
@fragment fn fs_wood(v: WOut) -> @location(0) vec4f {
  var uv = v.uv;
  let dead = uv.x > 256.0;
  if (dead) { uv.x -= 512.0; }
  // bark relief: fibrous shaggy strips (living) / smooth weathered grain with cracks (dead)
  let n1 = wn2(vec2f(uv.x * 2.0, uv.y * 0.35));
  let ridge = 1.0 - abs(2.0 * fract(uv.x + 0.45 * n1) - 1.0);
  var h = pow(ridge, 0.7) * 0.8 + 0.35 * wn2(uv * vec2f(5.0, 1.2)) + 0.15 * wn2(uv * vec2f(12.0, 3.0));
  if (dead) { h = 0.25 * wn2(vec2f(uv.x * 3.0, uv.y * 0.25)) + 0.6 * smoothstep(0.92, 1.0, ridge) * wn2(uv * vec2f(1.0, 0.5)); }
  let amp = 0.0045 * v.sc;
  let dpx = dpdx(v.wp); let dpy = dpdy(v.wp);
  let dhx = dpdx(h) * amp; let dhy = dpdy(h) * amp;
  var N = normalize(v.n);
  let r1 = cross(dpy, N); let r2 = cross(N, dpx); let det = dot(dpx, r1);
  let grad = sign(det) * (dhx * r1 + dhy * r2);
  N = normalize(abs(det) * N - grad);
  let Vd = normalize(F.camPos.xyz - v.wp);
  if (dot(N, Vd) < -0.2) { N = normalize(N + Vd * 0.5); }
  var base = v.col * (0.62 + 0.55 * h);
  if (dead) { base = v.col * (0.8 + 0.3 * h); }
  else { base = mix(base, base * vec3f(1.18, 0.92, 0.8), smoothstep(0.55, 0.9, wn2(uv * vec2f(1.5, 0.12)))); }   // reddish fresh strips
  let sh = shadowAt(v.wp, N, v.pos.xy);
  var s: Surf; s.base = base; s.rough = select(0.88, 0.7, dead); s.metal = 0.0; s.cc = 0.0; s.ccr = 0.1; s.spec = 0.35;
  let c = shadeLit(v.wp, N, Vd, s, sh);
  return vec4f(fogMix(c, v.wp), 1.0);
}
`;
const VEG_WOOD_SH = /* wgsl */`
struct WIn { @location(0) pos: vec3f, @location(4) a: vec4f, @location(5) b: vec4f, @location(6) c: vec4f };
@vertex fn vs_wood_sh(I: WIn) -> @builtin(position) vec4f {
  let sc = I.a.w; let s = sin(I.b.x); let c = cos(I.b.x);
  let p = I.a.xyz + rotYv(I.pos, s, c) * sc + windOffset(I.pos, I.a.xyz, sc, I.b.w, I.c.w);
  return F.lightViewProj * vec4f(p, 1.0);
}
`;

// ───────────────────────────── pipelines (once per engine) ─────────────────────────────
const pipeCache = new WeakMap();
function vegPipelines(engine) {
  if (pipeCache.has(engine)) return pipeCache.get(engine);
  const p = (async () => {
    const d = engine.device, S = GPUShaderStage, L = engine.layouts;
    const report = (m) => { E.gpuErrors.push('vegetation: ' + m); console.error('[vegetation] ' + m); };
    const compile = async (label, code) => {
      const m = d.createShaderModule({ label, code });
      const info = await m.getCompilationInfo();
      let bad = false;
      for (const x of info.messages) { const s = `${label} wgsl ${x.type} L${x.lineNum}:${x.linePos} ${x.message}`; if (x.type === 'error') { bad = true; report(s); } else console.warn('[vegetation] ' + s); }
      return bad ? null : m;
    };
    const layout = d.createBindGroupLayout({ label: 'veg', entries: [
      { binding: 0, visibility: S.VERTEX | S.FRAGMENT, buffer: { type: 'uniform' } },
      { binding: 1, visibility: S.VERTEX, buffer: { type: 'read-only-storage' } }] });
    const [mMain, mSh] = await Promise.all([
      compile('veg-main', E.WGSL.frame + VEG_COMMON + VEG_CARD_VS + VEG_SHAPES + VEG_CARD_FS + VEG_WOOD),
      compile('veg-shadow', E.WGSL.frameStruct + VEG_COMMON + (VEG_CARD_VS + VEG_SHAPES + VEG_CARD_SHADOW_FS).replaceAll('F.viewProj', 'F.lightViewProj') + VEG_WOOD_SH),
    ]);
    if (!mMain || !mSh) return null;
    const inst = (loc0) => ({ arrayStride: 48, stepMode: 'instance', attributes: [0, 1, 2].map((k) => ({ shaderLocation: loc0 + k, offset: k * 16, format: 'float32x4' })) });
    const ms = engine.formats.sampleCount, a2c = ms > 1;
    const mainL = d.createPipelineLayout({ bindGroupLayouts: [L.frame, layout] }), shL = d.createPipelineLayout({ bindGroupLayouts: [L.shadowFrame, layout] });
    const depth = { format: engine.formats.depth, depthWriteEnabled: true, depthCompare: 'less' };
    const shDepth = { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'less', depthBias: 2, depthBiasSlopeScale: 2.0 };
    const mk = async (label, desc) => {
      d.pushErrorScope('validation');
      let pl = null;
      try { pl = await d.createRenderPipelineAsync({ label, ...desc }); } catch (e) { report(label + ' ' + (e.message || e)); }
      const err = await d.popErrorScope(); if (err) { report(label + ' ' + err.message); return null; }
      return pl;
    };
    const [card, wood, cardSh, woodSh] = await Promise.all([
      mk('veg-card', { layout: mainL, vertex: { module: mMain, entryPoint: 'vs_card', buffers: [inst(0)] },
        fragment: { module: mMain, entryPoint: 'fs_card', targets: [{ format: engine.formats.color, writeMask: GPUColorWrite.RED | GPUColorWrite.GREEN | GPUColorWrite.BLUE }] },
        primitive: { cullMode: 'none' }, depthStencil: depth, multisample: { count: ms, alphaToCoverageEnabled: a2c } }),
      mk('veg-wood', { layout: mainL, vertex: { module: mMain, entryPoint: 'vs_wood', buffers: [E.VERTEX_LAYOUT, inst(4)] },
        fragment: { module: mMain, entryPoint: 'fs_wood', targets: [{ format: engine.formats.color }] },
        primitive: { cullMode: 'back' }, depthStencil: depth, multisample: { count: ms } }),
      mk('veg-card-sh', { layout: shL, vertex: { module: mSh, entryPoint: 'vs_card', buffers: [inst(0)] },
        fragment: { module: mSh, entryPoint: 'fs_card_sh', targets: [] }, primitive: { cullMode: 'none' }, depthStencil: shDepth }),
      mk('veg-wood-sh', { layout: shL, vertex: { module: mSh, entryPoint: 'vs_wood_sh', buffers: [{ arrayStride: 44, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }] }, inst(4)] },
        primitive: { cullMode: 'none' }, depthStencil: shDepth }),
    ]);
    if (!card || !wood || !cardSh || !woodSh) return null;
    return { card, wood, cardSh, woodSh, layout };
  })();
  pipeCache.set(engine, p);
  return p;
}

// variant cache (per seed): building is deterministic, so scenes can share it
const variantCache = new Map();
function getVariant(name, vi, seed) {
  const k = name + ':' + vi + ':' + seed;
  if (!variantCache.has(k)) variantCache.set(k, buildVariant(name, vi, seed));
  return variantCache.get(k);
}

// ───────────────────────────── createVegetation ─────────────────────────────
/**
 * opts:
 *   instances: [{ pos:[x,y,z], scale (plant height, world units), yaw, species, tint:[r,g,b] (linear multiplier), variant }]
 *   species: optional list of species names to prebuild (default: those used by instances)
 *   wind: { dir:[x,z], strength (1), translucency (1), ambient (0) }
 *   lod: { eye:[x,y,z] (initial), near (0.05), far (0.016), force (0|1|2), follow (true: re-pick when the drawing camera
 *          moves > 3 % of its distance, one frame late) } — thresholds are projected size (scale / distance); false = all LOD0
 *   seed (1), castShadow (true), autoUpdate (true)
 * Returns { update(t, dt), dispose(), ready: Promise<bool>, stats, setLodEye(eye), instances }.
 */
export function createVegetation(engine, scene, opts = {}) {
  const t0 = performance.now();
  const dev = engine.device, UB = GPUBufferUsage, seed = opts.seed ?? 1;
  const src = (opts.instances || []).filter((it) => it && SPECIES[it.species]);
  const names = [...new Set([...(opts.species || []), ...src.map((i) => i.species)])].filter((n) => SPECIES[n]);
  // build variants
  const varList = [], cardChunks = [];
  let cardTotal = 0, meshVerts = 0;
  const spec = {};
  for (const name of names) {
    const def = SPECIES[name];
    spec[name] = [];
    for (let v = 0; v < def.variants; v++) {
      const b = getVariant(name, v, seed);
      const entry = { name, v, stiff: def.stiffness ?? 0.04, lods: [] };
      for (let l = 0; l < 3; l++) {
        const cs = b.cards[l];
        const arr = new Float32Array(cs.length * CARD_FLOATS);
        cs.forEach((c, i) => arr.set([...c.p, c.size, ...c.n, c.kind, ...c.up, c.ao ?? 1, ...(c.sn || c.up), c.w ?? 0.5, ...c.col, c.aspect ?? 1], i * CARD_FLOATS));
        cardChunks.push(arr);
        let wood = null;
        const m = b.wood[l];
        if (m) {
          const nv = m.positions.length / 3, vb = new Float32Array(nv * 11);
          for (let i = 0; i < nv; i++) vb.set([m.positions[i * 3], m.positions[i * 3 + 1], m.positions[i * 3 + 2], m.normals[i * 3], m.normals[i * 3 + 1], m.normals[i * 3 + 2], m.uvs[i * 2], m.uvs[i * 2 + 1], m.colors[i * 3], m.colors[i * 3 + 1], m.colors[i * 3 + 2]], i * 11);
          const vbuf = dev.createBuffer({ label: 'veg-wood-vb', size: vb.byteLength, usage: UB.VERTEX | UB.COPY_DST }); dev.queue.writeBuffer(vbuf, 0, vb);
          const ibuf = dev.createBuffer({ label: 'veg-wood-ib', size: m.indices.byteLength, usage: UB.INDEX | UB.COPY_DST }); dev.queue.writeBuffer(ibuf, 0, m.indices);
          wood = { vb: vbuf, ib: ibuf, count: m.indices.length, verts: nv };
          meshVerts += nv;
        }
        entry.lods.push({ cardStart: cardTotal, cardCount: cs.length, segs: b.segs[l], wood });
        cardTotal += cs.length;
      }
      spec[name].push(entry); varList.push(entry);
    }
  }
  const cardData = new Float32Array(Math.max(1, cardTotal) * CARD_FLOATS);
  { let o = 0; for (const a of cardChunks) { cardData.set(a, o); o += a.length; } }
  const cardBuf = dev.createBuffer({ label: 'veg-cards', size: Math.max(80, cardData.byteLength), usage: UB.STORAGE | UB.COPY_DST });
  dev.queue.writeBuffer(cardBuf, 0, cardData);
  const tBuild = performance.now();

  // instances → groups (variant × lod), contiguous ranges in one instance buffer
  const inst = src.map((it, i) => {
    const list = spec[it.species];
    const v = it.variant != null ? ((it.variant % list.length) + list.length) % list.length : (hashStr(it.species + i) ^ Math.floor((it.pos[0] * 7919 + it.pos[2] * 104729) * 1000)) >>> 0;
    return { ...it, entry: list[v % list.length], yaw: it.yaw ?? 0, tint: it.tint || [1, 1, 1], scale: it.scale ?? 1, phase: ((v * 0.618) % 1) };
  });
  let groups = [], instBuf = null, instCap = 0, lodCounts = [0, 0, 0], drawnVerts = 0, drawnCards = 0;
  const lodOf = (it, eye, lo) => {
    if (lo && lo.force != null) return lo.force;
    if (!lo || !eye) return 0;
    const d = Math.hypot(it.pos[0] - eye[0], it.pos[1] - eye[1], it.pos[2] - eye[2]) || 1e-3, k = it.scale / d;
    return k > (lo.near ?? 0.016) ? 0 : k > (lo.far ?? 0.005) ? 1 : 2;
  };
  const lodOpt = opts.lod === false ? null : { near: 0.05, far: 0.016, ...(opts.lod || {}) };
  const relayout = (eye) => {
    const buckets = new Map();
    lodCounts = [0, 0, 0];
    for (const it of inst) {
      const l = lodOf(it, eye, lodOpt); lodCounts[l]++;
      const key = varList.indexOf(it.entry) * 3 + l;
      let b = buckets.get(key); if (!b) buckets.set(key, (b = { entry: it.entry, lod: l, list: [] }));
      b.list.push(it);
    }
    const n = inst.length, data = new Float32Array(Math.max(1, n) * 12);
    groups = []; let o = 0; drawnVerts = 0; drawnCards = 0;
    for (const b of [...buckets.values()].sort((x, y) => x.lod - y.lod)) {
      const L = b.entry.lods[b.lod], first = o;
      for (const it of b.list) {
        data.set([it.pos[0], it.pos[1], it.pos[2], it.scale, it.yaw, L.cardStart, L.segs, b.entry.stiff, it.tint[0], it.tint[1], it.tint[2], it.phase], o * 12);
        o++;
      }
      groups.push({ first, count: b.list.length, ...L });
      drawnVerts += b.list.length * (L.cardCount * 6 * L.segs + (L.wood ? L.wood.verts : 0));
      drawnCards += b.list.length * L.cardCount;
    }
    if (!instBuf || instCap < data.byteLength) { instBuf?.destroy(); instCap = data.byteLength; instBuf = dev.createBuffer({ label: 'veg-instances', size: instCap, usage: UB.VERTEX | UB.COPY_DST }); }
    dev.queue.writeBuffer(instBuf, 0, data);
  };
  relayout(lodOpt?.eye || null);
  // follow the rendering camera: when the eye moves noticeably, re-pick LODs on the next update (one frame late)
  let lodEye = lodOpt?.eye || null, pendingEye = null;
  const ctr = [0, 0, 0]; for (const it of inst) for (let k = 0; k < 3; k++) ctr[k] += it.pos[k] / Math.max(1, inst.length);
  const watchEye = (e) => {
    if (!lodOpt || lodOpt.force != null || lodOpt.follow === false || !e) return;
    if (lodEye && Math.hypot(e[0] - lodEye[0], e[1] - lodEye[1], e[2] - lodEye[2]) < 0.03 * Math.hypot(e[0] - ctr[0], e[1] - ctr[1], e[2] - ctr[2])) return;
    if (!pendingEye) queueMicrotask(() => { if (!disposed) scene.changed(); });
    pendingEye = e.slice();
  };

  const wind = { dir: [1, 0.25], strength: 1, translucency: 1, ambient: 0, ...(opts.wind || {}) };
  const wl = Math.hypot(wind.dir[0], wind.dir[1]) || 1;
  const uni = new Float32Array(8), uniBuf = dev.createBuffer({ label: 'veg-u', size: 32, usage: UB.UNIFORM | UB.COPY_DST });
  let simT = 0, disposed = false, P = null, bg = null;
  const writeU = () => { uni.set([wind.dir[0] / wl, wind.dir[1] / wl, wind.strength, simT, wind.translucency, wind.ambient, 0, 0]); if (!disposed) dev.queue.writeBuffer(uniBuf, 0, uni); };
  writeU();

  const ready = vegPipelines(engine).then((p) => {
    if (disposed || !p) return false;
    P = p;
    bg = dev.createBindGroup({ layout: p.layout, entries: [{ binding: 0, resource: { buffer: uniBuf } }, { binding: 1, resource: { buffer: cardBuf } }] });
    scene.changed();
    return true;
  });

  const draw = (pass, frameBG, cardPipe, woodPipe) => {
    if (!P || disposed || !groups.length) return;
    pass.setBindGroup(0, frameBG); pass.setBindGroup(1, bg);
    pass.setPipeline(woodPipe);
    pass.setVertexBuffer(1, instBuf);
    for (const g of groups) if (g.wood) { pass.setVertexBuffer(0, g.wood.vb); pass.setIndexBuffer(g.wood.ib, 'uint32'); pass.drawIndexed(g.wood.count, g.count, 0, 0, g.first); }
    pass.setPipeline(cardPipe);
    pass.setVertexBuffer(0, instBuf);
    for (const g of groups) if (g.cardCount) pass.draw(g.cardCount * 6 * g.segs, g.count, 0, g.first);
  };
  const prevO = scene.onOpaque, prevS = scene.onShadow;
  const onOpaque = (ctx) => { if (prevO) prevO(ctx); draw(ctx.pass, ctx.bindGroups.frame, P?.card, P?.wood); watchEye(ctx.camera?.eye); };
  const onShadow = (ctx) => { if (prevS) prevS(ctx); if (opts.castShadow !== false) draw(ctx.pass, ctx.bindGroups.shadowFrame, P?.cardSh, P?.woodSh); };
  scene.onOpaque = onOpaque; scene.onShadow = onShadow;

  let lastT = null;
  const update = (t, dt) => {
    if (disposed) return;
    const step = dt ?? (lastT == null ? 0 : t - lastT); lastT = t;
    simT += Math.min(Math.max(step, 0), 0.1);
    if (pendingEye) { lodEye = pendingEye; pendingEye = null; relayout(lodEye); }
    writeU();
  };
  const prevUpdate = scene.update;
  const chained = (t, dt) => { if (prevUpdate) prevUpdate(t, dt); update(t, dt); };
  if (opts.autoUpdate !== false) scene.update = chained;

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    if (scene.onOpaque === onOpaque) scene.onOpaque = prevO || null;
    if (scene.onShadow === onShadow) scene.onShadow = prevS || null;
    if (opts.autoUpdate !== false && scene.update === chained) scene.update = prevUpdate || null;
    instBuf?.destroy(); cardBuf.destroy(); uniBuf.destroy();
    for (const e of varList) for (const l of e.lods) if (l.wood) { l.wood.vb.destroy(); l.wood.ib.destroy(); }
    scene.changed();
  };
  const perSpecies = {}; for (const it of inst) perSpecies[it.species] = (perSpecies[it.species] || 0) + 1;
  const stats = {
    get instances() { return inst.length; }, perSpecies, get lod() { return lodCounts.slice(); },
    get drawnVertices() { return drawnVerts; }, get drawnCards() { return drawnCards; },
    meshVertices: meshVerts, cardTemplates: cardTotal, variants: varList.length,
    buildMs: Math.round(performance.now() - t0), variantMs: Math.round(tBuild - t0),
  };
  return {
    update, dispose, ready, stats, instances: inst,
    setLodEye(eye) { if (!disposed) { lodEye = eye; relayout(eye); scene.changed(); } },
  };
}

/** Internals for offline checks (no GPU): build a variant and inspect its cards / meshes. */
export const _vegInternal = { buildVariant, Skeleton, tube, catmull, shadeCrown, rngOf };
