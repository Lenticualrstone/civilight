// Civilight 3D prototype — diorama "연구소" (research laboratory): a cassette-futurist research complex.
// The standard shallow rounded-square block (2.3 x 2.3, corner 0.24, no plinth, clean cut sides showing the foundation,
// gravel and soil). An original facility imagined the way the 70s and 80s pictured the future: chunky beige, off-white and
// grey casings, green and amber phosphor CRTs, rows of toggles and knobs, tape reels, ribbed cables, orange and red accent
// stripes, hazard stripes and abstract stencil glyphs.
//
//  - Indoor (cutaway): a clean white-and-grey modular lab hall whose roof is gone and whose front and right walls are cut down
//    to the sill (dark section faces on every cut). A raised-floor computer room: a row of mainframe cabinets with blinking
//    lamp panels and spinning tape reels, a mission-style CRT console with a mimic status board, a central containment chamber
//    (glass cylinder, emitter cap, a floating glowing specimen inside a pulsing field), a robotic arm that shuttles samples
//    between a rack and the chamber port, an island bench with instruments and glassware, cable trays and ribbed cables,
//    fluorescent fixtures hanging from the roof beams, gas cylinders, an alarm beacon.
//  - Outdoor: an intact two-storey control block with ribbon windows and a roof antenna array with a beacon, a slowly
//    turning satellite dish on the lawn, cryogenic tanks, a small cooling tower breathing steam and a pipe rack in a fenced
//    gravel yard, a test pad with a six-wheeled rover and a probe on its stand, a parking lot with a boxy service van,
//    lamp posts, bollards and cones. Overcast cool daylight outside; warm fluorescent light and screen glow inside.
//
// Motion: tape reels (stop-start), CRT scanlines / roll / flicker, blinking lamps, the dish turning, the arm cycling, the
// field pulsing, the rover mast panning, roof fans, steam. Tap: the experiment surges (flash, power dip, alarm beacon,
// screens glitch and switch to the next page). onPointer returns false so a drag still orbits.
//
//   import { createLab, LAB_DIMS } from './scenes/lab.js';
//   const lab = createLab(engine, scene, {});
//   lab.onPointer(pointerEvent, viewport);   // -> false (the camera still orbits)
//   lab.dispose();
//
// createLab wires scene.update / onOpaque / onTransparent (all chained) unless opts.autoUpdate === false for the update.
// Everything animates only while the viewport renders; make it live (engine.focus(vp)) for continuous motion.

import * as E from '../engine.js';

const V = E.vec3;
const M4 = E.mat4;

// ───────────────────────────── layout (world units, slab-local; y above the block bottom) ─────────────────────────────
export const LAB_DIMS = {
  slab: { width: 2.3, depth: 2.3, radius: 0.24 },   // footprint (square, rounded corners)
  base: 0.012,      // world y of the block bottom
  ground: 0.14,     // yard level above the block bottom
  n: 168,           // terrain grid cells per side
};
const G = LAB_DIMS.ground;
const HALL = { x0: -1.04, x1: 0.20, z0: -1.04, z1: 0.10 };
const TOWER = { x0: 0.20, x1: 0.64, z0: -1.04, z1: -0.58 };
const WT = 0.03;                 // wall thickness
const FND = G + 0.02;            // foundation slab top
const FL = G + 0.045;            // raised floor top inside the hall
const SILL = G + 0.11, HEAD = G + 0.31, WH = G + 0.40;   // window sill, window head, wall top
const TH = G + 0.78;             // control block roof
const CH = { x: -0.40, z: -0.48 };                       // containment chamber centre
const ARM = { x: -0.04, z: -0.63 };                      // robot arm base
const RACK = { x: 0.085, z: -0.43 };                     // sample rack the arm visits
const DISH = { x: 0.90, z: -0.80 };
const PAD = { x: -0.52, z: 0.64, r: 0.29 };
const COOL = { x: 0.93, z: -0.33 };
const STEAM_N = 90;

export const LAB_ENV = {
  // overcast, cool and bright: a high soft key from the front-left, grey-blue sky, light haze
  skyTop: '#2B3B4B', skyHorizon: '#A6B2BB', ground: '#17191B', sunDir: [-0.42, 0.8, 0.48], sunColor: '#E9EFF5',
  sunIntensity: 2.5, ambient: 1.5, softbox: 0.95, fog: 0.018, fogColor: '#6E7A84',
};

export const LAB_PALETTE = {
  panel: '#E9E9E4', panel2: '#DEDFDA', column: '#D3D5D1', frame: '#3A3E43', poche: '#2A2D31', joint: '#9A9DA1',
  beige: '#D7CCB0', beige2: '#C8BB9A', cream: '#E7E0CB', greyCase: '#A7A9A5', charcoal: '#2A2C2F', black: '#151617',
  orange: '#E2682A', red: '#C3361F', hazY: '#E8B41D', hazK: '#1B1B1B', steel: '#8F949A', alu: '#C2C5C8', copper: '#B06A3C',
  floorTile: '#A9A69D', concrete: '#B9B6AE', slab: '#C4C1B9', asphalt: '#3F4145', grass: '#56703B', grass2: '#6F8748',
  gravel: '#8E897E', soil: '#5D4E40', cut: '#6B5E50', floor: '#14171A', glass: '#3B4A55', foil: '#C99A3A',
  green: '#4BFF7A', amber: '#FFB23A', cyan: '#7FE6FF', field: '#7FE9FF',
};

// ───────────────────────────── small helpers ─────────────────────────────
const cl = (x) => Math.max(0, Math.min(1, x));
const sm = (a, b, x) => { const t = cl((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const mul3 = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const col = (h) => E.color(h);
const PAL = {};
for (const k in LAB_PALETTE) PAL[k] = col(LAB_PALETTE[k]);
const NZ = E.makeNoise(7171);

function rng(seed) {
  let a = (seed * 2654435761) >>> 0 || 1;
  const f = () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  f.r = (lo, hi) => lo + (hi - lo) * f();
  f.s = () => f() * 2 - 1;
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
function orient(P, I, want) {
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    const g = V.cross([P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]]);
    if (V.dot(g, want(I[t], I[t + 1], I[t + 2])) < 0) { const tmp = I[t + 1]; I[t + 1] = I[t + 2]; I[t + 2] = tmp; }
  }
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
  vert(p, n, uv, c) {
    this.ensure(1);
    const i = this.n++;
    this.P.set(p, i * 3); this.N.set(n, i * 3); this.U[i * 2] = uv[0]; this.U[i * 2 + 1] = uv[1]; this.C.set(c, i * 3);
    return i;
  }
  tri(a, b, c) { this.I.push(a, b, c); }
  /** Append a mesh, optionally transformed by M; paint: rgb (linear) or fn(p, n, i) -> rgb; uv: [u, v] or fn(p, n, i). */
  add(mesh, M, paint, uvf) {
    const P = mesh.positions, N = mesh.normals, cnt = P.length / 3, b = this.n;
    this.ensure(cnt);
    const nm = M ? M4.transpose(M4.invert(M)) : null;
    const pf = typeof paint === 'function' ? paint : null, pc = pf ? null : paint;
    const uf = typeof uvf === 'function' ? uvf : null, uc = uf ? null : uvf;
    for (let i = 0; i < cnt; i++) {
      let p = [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]], n = [N[i * 3], N[i * 3 + 1], N[i * 3 + 2]];
      if (M) {
        p = M4.transformPoint(M, p);
        n = V.norm([nm[0] * n[0] + nm[4] * n[1] + nm[8] * n[2], nm[1] * n[0] + nm[5] * n[1] + nm[9] * n[2], nm[2] * n[0] + nm[6] * n[1] + nm[10] * n[2]]);
      }
      const o = (b + i) * 3;
      this.P[o] = p[0]; this.P[o + 1] = p[1]; this.P[o + 2] = p[2];
      this.N[o] = n[0]; this.N[o + 1] = n[1]; this.N[o + 2] = n[2];
      const c = pf ? pf(p, n, i) : pc || (mesh.colors ? [mesh.colors[i * 3], mesh.colors[i * 3 + 1], mesh.colors[i * 3 + 2]] : [1, 1, 1]);
      this.C[o] = c[0]; this.C[o + 1] = c[1]; this.C[o + 2] = c[2];
      const u = uf ? uf(p, n, i) : uc || [0, 0];
      this.U[(b + i) * 2] = u[0]; this.U[(b + i) * 2 + 1] = u[1];
    }
    for (let k = 0; k < mesh.indices.length; k++) this.I.push(mesh.indices[k] + b);
    this.n += cnt;
  }
  /** Convex polygon (world points), facing n. */
  poly(pts, n, c, uv = [0, 0]) {
    const b = this.n;
    for (const p of pts) this.vert(p, n, uv, c);
    const g = V.cross(V.sub(pts[1], pts[0]), V.sub(pts[2], pts[0]));
    const flip = V.dot(g, n) < 0;
    for (let i = 1; i < pts.length - 1; i++) flip ? this.tri(b, b + i + 1, b + i) : this.tri(b, b + i, b + i + 1);
  }
  get empty() { return this.n === 0; }
  mesh(offset = null) {
    const n = this.n;
    const m = { positions: this.P.slice(0, n * 3), normals: this.N.slice(0, n * 3), uvs: this.U.slice(0, n * 2), colors: this.C.slice(0, n * 3), indices: new Uint32Array(this.I) };
    if (offset) for (let i = 0; i < n; i++) { m.positions[i * 3] += offset[0]; m.positions[i * 3 + 1] += offset[1]; m.positions[i * 3 + 2] += offset[2]; }
    m.bounds = n ? E.computeBounds(m.positions) : { min: [0, 0, 0], max: [0, 0, 0] };
    return m;
  }
}

// cached primitives
const _cache = new Map();
const cached = (key, f) => { let m = _cache.get(key); if (!m) { m = f(); _cache.set(key, m); } return m; };
const q4 = (v) => Math.round(v * 1e4);
/** Rounded box mesh (centred), cached. */
function rbox(w, h, d, r = 0.002, seg = 2) {
  r = Math.min(r, w * 0.45, h * 0.45, d * 0.45);
  return cached(`b${q4(w)},${q4(h)},${q4(d)},${q4(r)},${seg}`, () => E.roundedBox({ width: w, height: h, depth: d, radius: r, segments: seg, inner: 1 }));
}
/** Finely subdivided rounded box (for weathering gradients in vertex colours), cached. */
function rboxF(w, h, d, r = 0.002) {
  r = Math.min(r, w * 0.45, h * 0.45, d * 0.45);
  return cached(`f${q4(w)},${q4(h)},${q4(d)},${q4(r)}`, () => E.roundedBox({ width: w, height: h, depth: d, radius: r, segments: 2, inner: Math.max(2, Math.min(7, Math.round(Math.max(w, h) / 0.03))) }));
}
/** Light weathering for the white façades: grime at the foot, faint rain streaks, fine speckle (poché stays clean). */
function weather(c, p, n) {
  if (c === PAL.poche) return c;
  const above = p[1] - G, vert = 1 - Math.abs(n[1]);
  const grime = 1 - 0.2 * sm(0.06, 0.0, above) * vert;
  const streak = 1 - 0.075 * vert * sm(0.35, 0.85, NZ.value2((p[0] + p[2]) * 55, p[1] * 4));
  const speck = 1 + 0.025 * NZ.value3(p[0] * 70, p[1] * 70, p[2] * 70);
  return mul3(c, grime * streak * speck);
}
/** Sharp box (24 vertices), centred. */
function sbox(w, h, d) {
  return cached(`s${q4(w)},${q4(h)},${q4(d)}`, () => {
    const P = [], N = [], U = [], C = [], I = [];
    const hx = w / 2, hy = h / 2, hz = d / 2;
    const faces = [[[1, 0, 0], [0, 1, 0], [0, 0, 1]], [[-1, 0, 0], [0, 1, 0], [0, 0, 1]], [[0, 1, 0], [1, 0, 0], [0, 0, 1]],
      [[0, -1, 0], [1, 0, 0], [0, 0, 1]], [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [1, 0, 0], [0, 1, 0]]];
    for (const [n, u, v] of faces) {
      const b = P.length / 3;
      for (const [su, sv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        P.push((n[0] + u[0] * su + v[0] * sv) * hx, (n[1] + u[1] * su + v[1] * sv) * hy, (n[2] + u[2] * su + v[2] * sv) * hz);
        N.push(...n); U.push(0, 0); C.push(1, 1, 1);
      }
      I.push(b, b + 1, b + 2, b, b + 2, b + 3);
    }
    orient(P, I, (a) => [N[a * 3], N[a * 3 + 1], N[a * 3 + 2]]);
    return rawMesh(P, N, U, C, I);
  });
}
/** Closed cylinder along +y from 0 to h (optional bevel), cached. */
function cyl(r, h, seg = 20, bev = 0) {
  return cached(`c${q4(r)},${q4(h)},${seg},${q4(bev)}`, () => {
    const b = Math.min(bev, r * 0.4, h * 0.4);
    const prof = b > 0
      ? [[0, 0], [r - b, 0], [r - b, 0], [r, b], [r, b], [r, h - b], [r, h - b], [r - b, h], [r - b, h], [0, h]]
      : [[0, 0], [r, 0], [r, 0], [r, h], [r, h], [0, h]];
    return E.lathe(prof, { segments: seg });
  });
}
/** Lathe (cached by a caller-supplied key). */
const lathe = (key, prof, seg = 32) => cached('l' + key + seg, () => E.lathe(prof, { segments: seg }));
const T = (p, r = [0, 0, 0], s = 1) => M4.trs(p, r, s);
/** Placement helpers on a batch. */
const put = (B, mesh, p, r, c, s = 1) => B.add(mesh, T(p, r || [0, 0, 0], s), c);
const putM = (B, mesh, M, c) => B.add(mesh, M, c);
/** A straight round bar between two points (cylinder). */
function rod(B, a, b, r, c, seg = 8) {
  const d = V.sub(b, a), L = V.len(d);
  if (L < 1e-6) return;
  const y = V.scale(d, 1 / L), x = V.norm(V.cross(Math.abs(y[1]) < 0.95 ? [0, 1, 0] : [1, 0, 0], y)), z = V.cross(x, y);
  const M = new Float32Array([x[0], x[1], x[2], 0, y[0], y[1], y[2], 0, z[0], z[1], z[2], 0, a[0], a[1], a[2], 1]);
  B.add(cyl(r, L, seg), M, c);
}
/** A smooth tube through points (Catmull-Rom). ribs > 0 makes a ribbed (corrugated) cable. */
function cable(B, pts, r, c, ribs = 0, radial = 8, segs = 0) {
  let len = 0;
  for (let i = 1; i < pts.length; i++) len += V.len(V.sub(pts[i], pts[i - 1]));
  const n = segs || Math.max(8, Math.ceil(len / (ribs ? 0.004 : 0.02)));
  const rf = ribs ? (u) => r * (1 + 0.16 * Math.max(0, Math.sin(u * len / ribs * Math.PI * 2))) : r;
  B.add(E.loft(pts, { radius: rf, radialSegments: radial, segments: n }), null, c);
}
/** Frame matrix from an origin and right/up axes (the third axis is right x up). */
function frameM(o, right, up) {
  const z = V.cross(right, up);
  return new Float32Array([right[0], right[1], right[2], 0, up[0], up[1], up[2], 0, z[0], z[1], z[2], 0, o[0], o[1], o[2], 1]);
}

// ───────────────────────────── stencil glyphs and hazard stripes ─────────────────────────────
// 3 x 5 bitmaps: digits plus a set of invented abstract glyphs (lower-case keys); no real lettering.
const FONT = {
  0: '111101101101111', 1: '010110010010111', 2: '111001111100111', 3: '111001111001111', 4: '101101111001001',
  5: '111100111001111', 6: '111100111101111', 7: '111001010010010', 8: '111101111101111', 9: '111101111001111',
  '-': '000000111000000', '.': '000000000000010', '/': '001001010100100',
  a: '101111010111101', b: '011010111010110', c: '111010101010111', d: '100111001111100', e: '010111101111010',
  f: '110011010110011', g: '111101100101111', h: '011110010011110', k: '101010111010101', m: '111001111100100',
};
/** Paint stencil text as pixel quads on a plane: o = top-left corner, right / up unit axes, px = pixel size. */
function stencil(B, text, o, right, up, px, c, gap = 0.18) {
  const n = V.norm(V.cross(right, up));
  let x = 0;
  for (const ch of String(text)) {
    if (ch === ' ') { x += 2.5; continue; }
    const bits = FONT[ch] || FONT.a;
    for (let r = 0; r < 5; r++) for (let k = 0; k < 3; k++) {
      if (bits[r * 3 + k] !== '1') continue;
      const u0 = (x + k) * px, v0 = -r * px, g = px * gap * 0.5;
      // stencil bridges: vertical gaps between rows read like a cut stencil
      const a = V.add(o, V.add(V.scale(right, u0 + g), V.scale(up, v0 - px + g * 1.6)));
      const b = V.add(a, V.scale(right, px - 2 * g)), cc = V.add(b, V.scale(up, px - 3.2 * g)), d = V.add(a, V.scale(up, px - 3.2 * g));
      B.poly([a, b, cc, d], n, c);
    }
    x += 4;
  }
  return x * px;
}
function clipU(poly, lo, hi) {
  const clip = (pts, f) => {
    const out = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length], fa = f(a), fb = f(b);
      if (fa >= 0) out.push(a);
      if ((fa >= 0) !== (fb >= 0)) { const t = fa / (fa - fb); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
    }
    return out;
  };
  return clip(clip(poly, (p) => p[0] - lo), (p) => hi - p[0]);
}
/** Hazard band: from o along unit u for length L, width W along unit v; slanted alternating stripes (lifted along u x v). */
function hazard(B, o, u, v, L, W, s = 0.02, c1 = PAL.hazY, c2 = PAL.hazK, face = null) {
  const n = face || V.norm(V.cross(u, v));
  const k0 = Math.floor(-W / s) - 1, k1 = Math.ceil(L / s) + 1;
  for (let k = k0; k <= k1; k++) {
    const p = clipU([[k * s, 0], [(k + 1) * s, 0], [(k + 1) * s + W, W], [k * s + W, W]], 0, L);
    if (p.length < 3) continue;
    const pts = p.map(([a, b]) => V.add(o, V.add(V.scale(u, a), V.scale(v, b))));
    B.poly(pts, n, (k & 1) ? c2 : c1);
  }
}
/** Hazard ring on a horizontal plane: radii r0..r1 at height y, centre (cx, cz). */
function hazardRing(B, cx, cz, y, r0, r1, count, c1 = PAL.hazY, c2 = PAL.hazK) {
  const sl = 0.6 / count * Math.PI * 2;
  for (let k = 0; k < count; k++) {
    const a0 = (k / count) * Math.PI * 2, a1 = ((k + 1) / count) * Math.PI * 2;
    const P = (r, a) => [cx + Math.cos(a) * r, y, cz + Math.sin(a) * r];
    B.poly([P(r0, a0), P(r0, a1), P(r1, a1 + sl), P(r1, a0 + sl)], [0, 1, 0], (k & 1) ? c2 : c1);
  }
}

// ───────────────────────────── ground ─────────────────────────────
/** Surface kind at slab-local (x, z). */
function zoneOf(x, z) {
  if (x >= HALL.x0 - 0.02 && x <= HALL.x1 + 0.02 && z >= HALL.z0 - 0.02 && z <= HALL.z1 + 0.02) return 'found';
  if (x >= TOWER.x0 && x <= TOWER.x1 + 0.02 && z >= TOWER.z0 - 0.02 && z <= TOWER.z1 + 0.02) return 'found';
  if (x > 0.22 && z > -0.56 && z < 0.2) return 'gravel';                    // fenced tank yard
  if (x > -0.04 && z > 0.34 && z < 0.84) return 'asphalt';                   // parking lot
  if (z >= 0.12 && z <= 0.34 && x > -1.02 && x < 1.08) return 'pave';      // walkway along the hall front
  if (x > -0.92 && x < -0.12 && z > 0.34 && z < 0.98) return 'pave';        // apron around the test pad
  return 'grass';
}
function groundHeight(x, z) {
  const k = zoneOf(x, z);
  if (k === 'grass') return G + 0.004 + 0.0022 * NZ.fbm2(x * 7, z * 7, { octaves: 2 }) + 0.0008 * NZ.value2(x * 60, z * 60);
  if (k === 'gravel') return G + 0.0015 + 0.0008 * NZ.value2(x * 90, z * 90);
  return G;
}
function groundColour(x, y, z) {
  const k = zoneOf(x, z), v1 = NZ.value2(x * 70, z * 70), v2 = NZ.fbm2(x * 5 + 3, z * 5, { octaves: 3 });
  if (k === 'grass') {
    const g = mix3(PAL.grass, PAL.grass2, cl(0.5 + 0.9 * v2));
    return mul3(mix3(g, mul3(PAL.grass, 0.7), cl(0.5 - v1) * 0.3), 0.92 + 0.12 * v1);
  }
  if (k === 'gravel') return mul3(PAL.gravel, 0.8 + 0.3 * cl(0.5 + v1) + 0.08 * v2);
  if (k === 'asphalt') {
    const oil = sm(0.55, 0.75, NZ.value2(x * 9 + 4, z * 9)) * 0.25;
    return mul3(PAL.asphalt, (0.92 + 0.12 * cl(0.5 + v2)) * (1 + 0.08 * v1) * (1 - oil));
  }
  return mul3(PAL.concrete, 0.55);   // under paving and foundations (shows in the joints)
}

function buildGround() {
  const { slab, n } = LAB_DIMS;
  const hw = slab.width / 2, hd = slab.depth / 2, r = slab.radius;
  const dx = slab.width / n, dz = slab.depth / n;
  const gx = [], gz = [];
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) { const [x, z] = rrProject(-hw + i * dx, -hd + j * dz, hw, hd, r); gx.push(x); gz.push(z); }
  const ring = [];
  for (let i = 0; i <= n; i++) ring.push(i);
  for (let j = 1; j <= n; j++) ring.push(j * (n + 1) + n);
  for (let i = n - 1; i >= 0; i--) ring.push(n * (n + 1) + i);
  for (let j = n - 1; j >= 1; j--) ring.push(j * (n + 1));
  const H = groundHeight;
  const TP = [], TN = [], TU = [], TC = [];
  const e = dx * 0.7;
  for (let k = 0; k < gx.length; k++) {
    const x = gx[k], z = gz[k], y = H(x, z);
    const nn = V.norm([-(H(x + e, z) - H(x - e, z)) / (2 * e), 1, -(H(x, z + e) - H(x, z - e)) / (2 * e)]);
    TP.push(x, y, z); TN.push(...nn); TU.push(0, 0); TC.push(...groundColour(x, y, z));
  }
  const TI = [];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const q = j * (n + 1) + i; TI.push(q, q + 1, q + n + 2, q, q + n + 2, q + n + 1); }
  orient(TP, TI, () => [0, 1, 0]);
  const terrain = rawMesh(TP, TN, TU, TC, TI);
  // clean cut sides: a thin top layer, a gravel bed, layered soil; a concrete foundation band under the buildings
  const RN = ring.length, ROWS = 14;
  const SP = [], SN = [], SU = [], SC = [], SI = [];
  for (let k = 0; k < RN; k++) {
    const q = ring[k], x = gx[q], z = gz[q], nn = rrNormal(x, z, hw, hd, r), top = H(x, z), kz = zoneOf(x, z);
    const surf = [TC[q * 3], TC[q * 3 + 1], TC[q * 3 + 2]];
    for (let j = 0; j <= ROWS; j++) {
      const y = top * (1 - j / ROWS), dpt = top - y;
      const grain = 1 + 0.05 * NZ.value2(x * 50 + z * 37, y * 70);
      let c;
      if (kz === 'found' && dpt < 0.05) c = mul3(PAL.concrete, 0.82 * grain);
      else if (dpt < 0.012) c = kz === 'grass' ? mul3(PAL.soil, 0.75) : mul3(PAL.gravel, 0.75 * grain);
      else if (dpt < 0.04) c = mul3(PAL.gravel, (0.62 + 0.12 * NZ.value2(x * 160 + z * 130, y * 160)) * grain);
      else {
        const band = 0.5 + 0.5 * Math.sin(y * 95 + 1.3 * NZ.value2(x * 6 + z * 5, 1));
        c = mul3(mix3(PAL.soil, PAL.cut, band * 0.6), (0.78 + 0.22 * y / top) * grain);
      }
      SP.push(x, y, z); SN.push(...nn); SU.push(0, 0);
      SC.push(...mix3(surf, c, cl(dpt / 0.004)));
    }
  }
  const RS = ROWS + 1;
  for (let k = 0; k < RN; k++) { const a = k * RS, b = ((k + 1) % RN) * RS; for (let j = 0; j < ROWS; j++) SI.push(a + j, a + j + 1, b + j + 1, a + j, b + j + 1, b + j); }
  orient(SP, SI, (a, b, c) => [SN[a * 3] + SN[b * 3] + SN[c * 3], 0, SN[a * 3 + 2] + SN[b * 3 + 2] + SN[c * 3 + 2]]);
  const cs = SP.length / 3, capI = [], capC = mul3(PAL.soil, 0.45);
  SP.push(0, 0, 0); SN.push(0, -1, 0); SU.push(0, 0); SC.push(...capC);
  for (let k = 0; k < RN; k++) { const q = ring[k]; SP.push(gx[q], 0, gz[q]); SN.push(0, -1, 0); SU.push(0, 0); SC.push(...capC); }
  for (let k = 0; k < RN; k++) capI.push(cs, cs + 1 + k, cs + 1 + ((k + 1) % RN));
  orient(SP, capI, () => [0, -1, 0]);
  SI.push(...capI);
  return { terrain, skirt: rawMesh(SP, SN, SU, SC, SI) };
}

/** Paving slabs, kerbs, the foundation plinths, lot markings, the test pad. */
function buildSite(B, R) {
  const hw = 1.15, r = 0.24;
  const inside = (x, z, m) => rrSdf(x, z, hw, hw, r) < -m;
  // paving slabs (individual, slightly varied tone and height)
  const slabs = (x0, x1, z0, z1, s) => {
    for (let z = z0; z < z1 - 0.02; z += s) for (let x = x0; x < x1 - 0.02; x += s) {
      const cx = x + s / 2, cz = z + s / 2, w = Math.min(s, x1 - x), d = Math.min(s, z1 - z);
      if (!inside(cx, cz, s * 0.45) || zoneOf(cx, cz) !== 'pave') continue;
      if (Math.hypot(cx - PAD.x, cz - PAD.z) < PAD.r + 0.02) continue;
      const tone = 0.9 + 0.12 * R() + 0.05 * NZ.value2(cx * 9, cz * 9);
      const h = 0.012 + 0.0012 * R();
      put(B.conc, rbox(w - 0.005, h, d - 0.005, 0.0016, 2), [x + w / 2, G + 0.0065 - 0.006 + h / 2, z + d / 2], [0, 0, 0],
        (p, nn) => mul3(PAL.slab, tone * (nn[1] > 0.5 ? 1 + 0.04 * NZ.value2(p[0] * 120, p[2] * 120) : 0.8)));
    }
  };
  slabs(-1.06, 1.1, 0.12, 0.34, 0.107);
  slabs(-0.94, -0.1, 0.34, 1.0, 0.118);
  // kerbs: around the parking lot, along the gravel yard
  const kerb = (a, b, h = 0.013) => {
    const d = V.sub(b, a), L = V.len(d), ang = Math.atan2(-d[2], d[0]);
    for (let s = 0; s < L - 1e-3; s += 0.09) {
      const l = Math.min(0.09, L - s) - 0.003, m = V.add(a, V.scale(d, (s + l / 2) / L));
      if (!inside(m[0], m[2], 0.01)) continue;
      put(B.conc, rbox(l, h, 0.016, 0.003, 2), [m[0], G + h / 2 - 0.002, m[2]], [0, ang, 0], mul3(PAL.slab, 0.92 + 0.08 * R()));
    }
  };
  kerb([-0.035, 0, 0.345], [1.15, 0, 0.345]);
  kerb([-0.04, 0, 0.35], [-0.04, 0, 0.84]);
  kerb([-0.035, 0, 0.845], [1.15, 0, 0.845]);
  kerb([0.23, 0, 0.205], [1.15, 0, 0.205]);
  // foundation plinths (hall and control block)
  put(B.conc, rbox(HALL.x1 - HALL.x0 + 0.02, FND - G + 0.006, HALL.z1 - HALL.z0 + 0.02, 0.003, 2), [(HALL.x0 + HALL.x1) / 2, G + (FND - G - 0.006) / 2, (HALL.z0 + HALL.z1) / 2], null,
    (p, nn) => mul3(PAL.concrete, nn[1] > 0.5 ? 0.9 : 0.78));
  put(B.conc, rbox(TOWER.x1 - TOWER.x0 + 0.02, FND - G + 0.006, TOWER.z1 - TOWER.z0 + 0.02, 0.003, 2), [(TOWER.x0 + TOWER.x1) / 2 + 0.005, G + (FND - G - 0.006) / 2, (TOWER.z0 + TOWER.z1) / 2], null,
    (p, nn) => mul3(PAL.concrete, nn[1] > 0.5 ? 0.9 : 0.78));
  // parking-lot markings: bay lines, a hatched no-park box, a stencil bay number
  const y0 = G + 0.0012, white = col('#D9D6CC'), yel = col('#D8A62A');
  for (const x of [0.12, 0.42, 0.72, 1.0]) B.paint.poly([[x - 0.004, y0, 0.37], [x + 0.004, y0, 0.37], [x + 0.004, y0, 0.62], [x - 0.004, y0, 0.62]], [0, 1, 0], white);
  for (let k = 0; k < 7; k++) {
    const x = 0.02 + k * 0.03;
    B.paint.poly([[x, y0, 0.69], [x + 0.008, y0, 0.69], [x + 0.068, y0, 0.82], [x + 0.06, y0, 0.82]].map((p) => [Math.min(p[0], 0.24), p[1], p[2]]), [0, 1, 0], yel);
  }
  stencil(B.paint, '07', [0.235, y0, 0.405], [1, 0, 0], [0, 0, -1], 0.011, white);
  stencil(B.paint, '08', [0.535, y0, 0.405], [1, 0, 0], [0, 0, -1], 0.011, white);
  // test pad: a raised octagon with a hazard rim, crosshair target and pad number
  const oct = [];
  for (let k = 0; k < 8; k++) { const a = (k + 0.5) / 8 * Math.PI * 2; oct.push([Math.cos(a) * PAD.r, Math.sin(a) * PAD.r]); }
  const padM = E.extrude(oct, { depth: 0.022, bevel: 0.004, bevelSegments: 2 });
  B.conc.add(padM, M4.multiply(T([PAD.x, G + 0.009, PAD.z]), M4.rotX(-Math.PI / 2)), (p, nn) => mul3(PAL.slab, nn[1] > 0.5 ? 0.96 + 0.05 * NZ.value2(p[0] * 80, p[2] * 80) : 0.82));
  const py = G + 0.0205;
  for (let k = 0; k < 8; k++) {
    const a0 = (k + 0.5) / 8 * Math.PI * 2, a1 = (k + 1.5) / 8 * Math.PI * 2;
    const ri = PAD.r - 0.004, ro = ri - 0.024;
    const A = [PAD.x + Math.cos(a0) * ri, py, PAD.z + Math.sin(a0) * ri], Bp = [PAD.x + Math.cos(a1) * ri, py, PAD.z + Math.sin(a1) * ri];
    const u = V.norm(V.sub(Bp, A)), L = V.len(V.sub(Bp, A)), inward = V.norm(V.sub([PAD.x, py, PAD.z], A));
    const v = V.norm(V.sub(inward, V.scale(u, V.dot(inward, u))));
    const k2 = (ri - ro) / Math.cos(Math.PI / 8);
    hazard(B.paint, V.add(A, V.scale(u, k2 * 0.42)), u, v, L - k2 * 0.84, ri - ro - 0.002, 0.022, PAL.hazY, PAL.hazK, [0, 1, 0]);
  }
  const ringR = 0.15;
  for (let k = 0; k < 48; k++) {
    const a0 = k / 48 * Math.PI * 2, a1 = (k + 1) / 48 * Math.PI * 2;
    if (k % 12 === 11) continue;
    const P = (rr, a) => [PAD.x + Math.cos(a) * rr, py, PAD.z + Math.sin(a) * rr];
    B.paint.poly([P(ringR, a0), P(ringR, a1), P(ringR + 0.008, a1), P(ringR + 0.008, a0)], [0, 1, 0], yel);
  }
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const a = [PAD.x + dx * 0.09, py, PAD.z + dz * 0.09], b = [PAD.x + dx * 0.21, py, PAD.z + dz * 0.21], s = [dz * 0.004, 0, dx * 0.004];
    B.paint.poly([V.sub(a, s), V.add(a, s), V.add(b, s), V.sub(b, s)], [0, 1, 0], yel);
  }
  stencil(B.paint, '04', [PAD.x + 0.17, py, PAD.z + 0.23], [1, 0, 0], [0, 0, -1], 0.009, col('#3A3A38'));
  // round concrete pads under the dish, the tanks and the cooling tower
  for (const [x, z, rr] of [[DISH.x, DISH.z, 0.13], [0.44, -0.37, 0.11], [0.64, -0.37, 0.11], [COOL.x, COOL.z, 0.15]]) {
    put(B.conc, cyl(rr, 0.014, 40, 0.003), [x, G - 0.004, z], null, (p, nn) => mul3(PAL.slab, nn[1] > 0.5 ? 0.92 : 0.8));
  }
  // walkway from the hall door to the pad: painted guide line
  for (let k = 0; k < 9; k++) {
    const z = 0.13 + k * 0.024;
    B.paint.poly([[-0.323, G + 0.0072, z], [-0.311, G + 0.0072, z], [-0.311, G + 0.0072, z + 0.014], [-0.323, G + 0.0072, z + 0.014]], [0, 1, 0], yel);
  }
}

// ───────────────────────────── modular walls ─────────────────────────────
const cutPaint = (base, yCut) => (p, n) => (n[1] > 0.7 && p[1] > yCut - 0.0035 ? PAL.poche : base);
/**
 * A modular wall run along unit d from origin o (the wall centre line). nrm = d x up; out = +1 when the exterior is on +nrm.
 * mods: [{a0, a1, kind: 'full' | 'mid' | 'sill' | 'door' | 'blank', cut}], cols: column top heights at each module boundary.
 * opt: {y0, sill, head, top, glass: batch for panes, stripe: bool}
 */
function wallRun(B, o, d, out, mods, cols, opt, R) {
  const up = [0, 1, 0], nrm = V.cross(d, up);
  const at = (a, y, w) => V.add(V.add(o, V.scale(d, a)), V.add([0, y, 0], V.scale(nrm, w)));
  const wb = (Bt, a0, a1, y0, y1, w0, w1, c, r = 0.0015) => {
    const w = a1 - a0, h = y1 - y0, dd = w1 - w0;
    if (w <= 1e-4 || h <= 1e-4) return;
    const M = frameM(at((a0 + a1) / 2, (y0 + y1) / 2, (w0 + w1) / 2), d, up);
    if (Bt === B.white) putM(Bt, rboxF(w, h, dd, r), M, (p, n) => weather(typeof c === 'function' ? c(p, n) : c, p, n));
    else putM(Bt, rbox(w, h, dd, r, 2), M, c);
  };
  const { y0, sill, head, top } = opt, hd = WT / 2, cw = 0.017;
  const ext = out * (hd + 0.002);
  // columns (pilasters) at the module boundaries
  const bounds = [mods[0].a0, ...mods.map((m) => m.a1)];
  bounds.forEach((a, i) => {
    const ct = cols[i];
    wb(B.white, a - cw, a + cw, y0, ct, -hd - 0.006, hd + 0.006, cutPaint(PAL.column, ct < top ? ct : 99), 0.003);
  });
  for (const m of mods) {
    const a0 = m.a0 + cw, a1 = m.a1 - cw, tone = 0.97 + 0.05 * R();
    const pan = mul3(PAL.panel, tone), pan2 = mul3(PAL.panel2, tone);
    const cut = m.kind === 'full' || m.kind === 'blank' ? top : (m.cut ?? top);
    const pc = (c, y) => cutPaint(c, y >= cut - 1e-4 && cut < top ? cut : 99);
    if (m.kind === 'blank') {
      const ys = [y0, y0 + (top - y0) * 0.36, y0 + (top - y0) * 0.72, top];
      for (let k = 0; k < 3; k++) wb(B.white, a0 + 0.001, a1 - 0.001, ys[k] + 0.0015, ys[k + 1] - 0.0015, -hd, hd, k === 1 ? pan2 : pan);
    } else if (m.kind === 'door') {
      const dh = Math.min(cut, y0 + (top - y0) * 0.66), dw = (a1 - a0) * 0.62, dc = (a0 + a1) / 2;
      wb(B.white, a0, dc - dw / 2 - 0.012, y0, cut, -hd, hd, pc(pan, cut));
      wb(B.white, dc + dw / 2 + 0.012, a1, y0, cut, -hd, hd, pc(pan, cut));
      if (cut > dh + 0.01) wb(B.white, dc - dw / 2 - 0.012, dc + dw / 2 + 0.012, dh + 0.012, cut, -hd, hd, pc(pan2, cut));
      // frame: hazard-striped jambs, dark head
      for (const s of [-1, 1]) {
        const ja = dc + s * (dw / 2 + 0.006);
        wb(B.metal, ja - 0.006, ja + 0.006, y0, Math.min(dh + 0.012, cut), -hd - 0.004, hd + 0.004, cutPaint(PAL.frame, cut < dh + 0.012 ? cut : 99));
        for (const side of [-1, 1]) hazard(B.paint, at(ja - 0.006 * s, y0 + 0.004, side * (hd + 0.0045)), [0, 1, 0], V.scale(d, s), Math.min(dh, cut) - y0 - 0.01, 0.012, 0.016, PAL.hazY, PAL.hazK, V.scale(nrm, side));
      }
      if (cut > dh + 0.012) wb(B.metal, dc - dw / 2 - 0.012, dc + dw / 2 + 0.012, dh, dh + 0.012, -hd - 0.004, hd + 0.004, PAL.frame);
    } else {
      // spandrel: two panels with a reveal joint
      const ym = y0 + (sill - y0) * 0.5;
      wb(B.white, a0 + 0.001, a1 - 0.001, y0, Math.min(ym - 0.0015, cut), -hd, hd, pc(pan2, Math.min(ym, cut)));
      if (cut > ym) wb(B.white, a0 + 0.001, a1 - 0.001, ym + 0.0015, Math.min(sill, cut), -hd, hd, pc(pan, Math.min(sill, cut)));
      if (cut > sill + 0.004) {
        // sill ledge, jambs, mullion, transom, glass
        wb(B.metal, a0, a1, sill, sill + 0.007, -hd - 0.009 * Math.max(0, out), hd + 0.009 * Math.max(0, -out), PAL.alu, 0.002);
        const yt = Math.min(head, cut), am = (a0 + a1) / 2;
        const fp = (y) => cutPaint(PAL.frame, y < head ? y : 99);
        wb(B.metal, a0, a0 + 0.008, sill + 0.007, yt, -hd * 0.6, hd * 0.6, fp(yt));
        wb(B.metal, a1 - 0.008, a1, sill + 0.007, yt, -hd * 0.6, hd * 0.6, fp(yt));
        wb(B.metal, am - 0.0035, am + 0.0035, sill + 0.007, yt, -hd * 0.5, hd * 0.5, fp(yt));
        const tr = sill + 0.007 + (head - sill) * 0.3;
        if (yt > tr + 0.004) wb(B.metal, a0 + 0.008, a1 - 0.008, tr, tr + 0.005, -hd * 0.5, hd * 0.5, PAL.frame);
        if (opt.glass && yt - sill > 0.02) wb(opt.glass, a0 + 0.008, a1 - 0.008, sill + 0.008, yt - (yt < head ? 0.004 : 0), -0.0015, 0.0015, [1, 1, 1], 0.0005);
        if (cut >= head) {
          wb(B.metal, a0, a1, head - 0.008, head, -hd * 0.6, hd * 0.6, PAL.frame);
          // fascia with the accent stripes on the exterior face
          wb(B.white, a0 + 0.001, a1 - 0.001, head + 0.0015, top, -hd, hd, pc(pan, top));
          if (opt.stripe) {
            const ys = head + (top - head) * 0.3;
            wb(B.paint, a0 - 0.002, a1 + 0.002, ys, ys + 0.013, ext - 0.002, ext + 0.002, PAL.orange, 0.0008);
            wb(B.paint, a0 - 0.002, a1 + 0.002, ys + 0.017, ys + 0.022, ext - 0.002, ext + 0.002, PAL.red, 0.0008);
          }
        }
      }
    }
    // interior skirting
    if (opt.skirt) wb(B.dark, a0, a1, opt.skirt, opt.skirt + 0.012, -out * (hd + 0.003) - 0.002, -out * (hd + 0.003) + 0.002, PAL.charcoal, 0.0008);
    // coping on full-height modules
    if (cut >= top && opt.coping !== false) wb(B.metal, m.a0 - cw, m.a1 + cw, top, top + 0.008, -hd - 0.006, hd + 0.006, PAL.alu, 0.002);
  }
  return { at };
}

// ───────────────────────────── the hall (cutaway) and the control block ─────────────────────────────
function buildBuilding(B, R, anim) {
  const hw = HALL.x1 - HALL.x0, mods = (a0, a1, kinds) => kinds.map((k, i) => {
    const s = (a1 - a0) / kinds.length;
    return typeof k === 'string' ? { a0: a0 + i * s, a1: a0 + (i + 1) * s, kind: k } : { a0: a0 + i * s, a1: a0 + (i + 1) * s, ...k };
  });
  const hallOpt = { y0: FND, sill: SILL, head: HEAD, top: WH, glass: B.glass, stripe: true, skirt: FL };
  const clere = { ...hallOpt, sill: G + 0.25, head: G + 0.36 };
  // back wall: solid panels with a clerestory band (the mainframes stand against it)
  wallRun(B, [0, 0, HALL.z0 + WT / 2], [1, 0, 0], -1, mods(HALL.x0, HALL.x1, ['full', 'full', 'full', 'full', 'full', 'full']), [WH, WH, WH, WH, WH, WH, WH], clere, R);
  // left wall: clerestory module, three blank modules behind the console, a door at the front
  wallRun(B, [HALL.x0 + WT / 2, 0, 0], [0, 0, 1], 1, mods(HALL.z0, HALL.z1, ['full', 'blank', 'blank', 'blank', { kind: 'door', cut: WH }]), [WH, WH, WH, WH, WH, WH], clere, R);
  // front wall: cut down in steps from the left corner to the sill (section faces in dark poché)
  wallRun(B, [0, 0, HALL.z1 - WT / 2], [1, 0, 0], 1, mods(HALL.x0, HALL.x1, ['full', { kind: 'mid', cut: G + 0.235 }, { kind: 'sill', cut: G + 0.088 },
    { kind: 'door', cut: G + 0.165 }, { kind: 'sill', cut: G + 0.074 }, { kind: 'sill', cut: G + 0.098 }]),
  [WH, WH, G + 0.27, G + 0.19, G + 0.175, G + 0.13, G + 0.3], hallOpt, R);
  // right wall (yard side): one intact module by the control block, then cut
  wallRun(B, [HALL.x1 - WT / 2, 0, 0], [0, 0, 1], -1, mods(TOWER.z1, HALL.z1, ['full', { kind: 'mid', cut: G + 0.205 }, { kind: 'sill', cut: G + 0.086 }]),
    [WH, WH, G + 0.24, G + 0.3], hallOpt, R);

  // raised floor: tiles on pedestals; a few left open over the cable runs, one leaning against the bench
  const t = 0.0625, x0 = HALL.x0 + WT, x1 = HALL.x1 - WT, z0 = HALL.z0 + WT, z1 = HALL.z1 - WT;
  const open = new Set(['5,5', '6,5', '9,3']);
  for (let j = 0; j * t < z1 - z0 - 0.01; j++) for (let i = 0; i * t < x1 - x0 - 0.01; i++) {
    const ax = x0 + i * t, az = z0 + j * t, w = Math.min(t, x1 - ax), d = Math.min(t, z1 - az);
    const cx = ax + w / 2, cz = az + d / 2;
    if (open.has(`${i},${j}`)) {
      put(B.metal, cyl(0.004, FL - FND - 0.004, 8), [cx, FND, cz], null, PAL.steel);
      continue;
    }
    const perf = (i * 7 + j * 3) % 11 === 0, tone = (0.95 + 0.06 * R()) * (perf ? 0.86 : 1);
    put(B.floor, rbox(w - 0.0016, 0.008, d - 0.0016, 0.0012, 2), [cx, FL - 0.004, cz], null,
      (p, nn) => (nn[1] > 0.5 ? mul3(PAL.floorTile, tone * (1 + 0.025 * NZ.value2(p[0] * 300, p[2] * 300))) : mul3(PAL.floorTile, 0.6)));
  }
  // floor edge trim strip where the raised floor meets the cut walls
  // ceiling: roof deck over the back strip and the left strip (cut edge in poché), corrugated underside ribs
  const deck = (ax0, ax1, az0, az1) => {
    put(B.white, rbox(ax1 - ax0, 0.02, az1 - az0, 0.0015, 2), [(ax0 + ax1) / 2, WH + 0.01, (az0 + az1) / 2], null,
      (p, nn) => (nn[1] > 0.7 ? mul3(PAL.greyCase, 0.85 + 0.05 * NZ.value2(p[0] * 40, p[2] * 40)) : Math.abs(nn[1]) < 0.3 ? PAL.poche : mul3(PAL.panel2, 0.9)));
  };
  deck(HALL.x0, HALL.x1, HALL.z0, -0.84);
  deck(HALL.x0, -0.945, -0.84, -0.1);
  // steel roof beams spanning the hall (I sections), cut clean at the open roof
  const Ish = [[-0.008, -0.013], [0.008, -0.013], [0.008, -0.01], [0.0017, -0.01], [0.0017, 0.01], [0.008, 0.01], [0.008, 0.013], [-0.008, 0.013], [-0.008, 0.01], [-0.0017, 0.01], [-0.0017, -0.01], [-0.008, -0.01]];
  const beam = E.extrude(Ish, { depth: HALL.x1 - HALL.x0 - 0.05, bevel: 0.0006, bevelSegments: 1 });
  for (const z of [-0.70, -0.352]) B.metal.add(beam, M4.multiply(T([(HALL.x0 + HALL.x1) / 2, WH - 0.013, z]), M4.rotY(Math.PI / 2)), mul3(PAL.greyCase, 0.75));
  // fluorescent fixtures hanging under the beams
  for (const z of [-0.70, -0.352]) for (const x of [-0.79, -0.43, -0.07]) {
    if (z > -0.5 && x === -0.43) continue;   // the chamber cap stands here
    for (const s of [-1, 1]) rod(B.metal, [x + s * 0.1, WH - 0.026, z], [x + s * 0.1, WH - 0.07, z], 0.0012, PAL.steel, 6);
    put(B.metal, rbox(0.27, 0.012, 0.036, 0.003, 2), [x, WH - 0.076, z], null, PAL.alu);
    put(B.tube, rbox(0.255, 0.004, 0.026, 0.0015, 2), [x, WH - 0.083, z], null, [1, 1, 1]);
    for (const s of [-1, 1]) put(B.dark, sbox(0.004, 0.01, 0.03), [x + s * 0.13, WH - 0.081, z], null, PAL.charcoal);
  }

  // ── control block: two storeys, ribbon windows, entrance canopy ──
  const tOpt1 = { y0: FND, sill: G + 0.12, head: G + 0.33, top: G + 0.40, glass: B.glass, stripe: true };
  const tOpt2 = { y0: G + 0.40, sill: G + 0.46, head: G + 0.69, top: TH, glass: B.glass, stripe: true };
  const tz = [TOWER.z1 - WT / 2], tx = [TOWER.x1 - WT / 2];
  wallRun(B, [0, 0, tz[0]], [1, 0, 0], 1, mods(TOWER.x0, TOWER.x1, ['door', 'full']), [WH, WH, WH], tOpt1, R);
  wallRun(B, [0, 0, tz[0]], [1, 0, 0], 1, mods(TOWER.x0, TOWER.x1, ['full', 'full']), [TH, TH, TH], tOpt2, R);
  wallRun(B, [tx[0], 0, 0], [0, 0, 1], -1, mods(TOWER.z0, TOWER.z1, ['full', 'full']), [WH, WH, WH], tOpt1, R);
  wallRun(B, [tx[0], 0, 0], [0, 0, 1], -1, mods(TOWER.z0, TOWER.z1, ['full', 'full']), [TH, TH, TH], tOpt2, R);
  const RT = TH - 0.03;   // roof surface (inside the parapet)
  // a shallow lit interior behind the windows: core walls, floor slabs, ceiling lights, blinds, furniture
  const gx1 = TOWER.x1 - 0.085, gz1 = TOWER.z1 - 0.085, warm = col('#E6DCC8');
  put(B.paint, rbox(gx1 - TOWER.x0 - 0.01, RT - 0.02 - FND, gz1 - TOWER.z0 - 0.01, 0.002, 2), [(TOWER.x0 + gx1) / 2, (RT - 0.02 + FND) / 2, (TOWER.z0 + gz1) / 2], null, warm);
  put(B.white, rbox(TOWER.x1 - TOWER.x0 - 0.01, 0.024, TOWER.z1 - TOWER.z0 - 0.01, 0.002, 2), [(TOWER.x0 + TOWER.x1) / 2, RT - 0.012, (TOWER.z0 + TOWER.z1) / 2], null,
    (p, nn) => (nn[1] > 0.7 ? mul3(PAL.greyCase, 0.8 + 0.06 * NZ.value2(p[0] * 50, p[2] * 50)) : mul3(warm, 0.95)));
  put(B.paint, rbox(TOWER.x1 - TOWER.x0 - 0.01, 0.016, TOWER.z1 - TOWER.z0 - 0.01, 0.002, 2), [(TOWER.x0 + TOWER.x1) / 2, G + 0.4, (TOWER.z0 + TOWER.z1) / 2], null,
    (p, nn) => (nn[1] > 0.7 ? col('#7A7468') : warm));
  put(B.paint, rbox(TOWER.x1 - TOWER.x0 - 0.01, 0.004, TOWER.z1 - TOWER.z0 - 0.01, 0.001, 1), [(TOWER.x0 + TOWER.x1) / 2, FND + 0.002, (TOWER.z0 + TOWER.z1) / 2], null, col('#6E685E'));
  for (const yc of [G + 0.39, RT - 0.026]) {
    for (let k = 0; k < 4; k++) put(B.tube, rbox(0.012, 0.003, 0.08, 0.001, 1), [gx1 + 0.03, yc, TOWER.z0 + 0.07 + k * 0.11], null, [1, 1, 1]);
    for (let k = 0; k < 3; k++) put(B.tube, rbox(0.08, 0.003, 0.012, 0.001, 1), [TOWER.x0 + 0.08 + k * 0.13, yc, gz1 + 0.03], null, [1, 1, 1]);
  }
  for (const [y0, y1] of [[G + 0.12, G + 0.33], [G + 0.46, G + 0.69]]) {
    // blinds: some windows half drawn
    for (const [x, z, alongX, drop] of [[TOWER.x0 + 0.33, TOWER.z1 - 0.04, true, 0.55], [TOWER.x1 - 0.04, -0.8, false, 0.35], [TOWER.x0 + 0.11, TOWER.z1 - 0.04, true, y0 > G + 0.4 ? 0.8 : 0]]) {
      if (!drop) continue;
      const n = Math.floor((y1 - y0) * drop / 0.006);
      for (let k = 0; k < n; k++) put(B.paint, sbox(alongX ? 0.18 : 0.0015, 0.0035, alongX ? 0.0015 : 0.18), [x, y1 - 0.004 - k * 0.006, z], [alongX ? 0.5 : 0, 0, alongX ? 0 : 0.5], col('#D8D2C2'));
    }
    // furniture silhouettes in the window gap
    const fy = y0 > G + 0.4 ? G + 0.408 : FND + 0.004;
    put(B.paint, rbox(0.09, 0.04, 0.035, 0.002, 2), [TOWER.x0 + 0.2, fy + 0.02, gz1 + 0.025], null, PAL.greyCase);
    put(B.paint, rbox(0.035, 0.05, 0.1, 0.002, 2), [gx1 + 0.025, fy + 0.025, -0.95], null, PAL.beige);
    crtMonitor(B, M4.multiply(T([TOWER.x0 + 0.2, fy + 0.04, gz1 + 0.03]), M4.rotY(0.0)), 0.045, 0.038, 7 + (y0 > G + 0.4 ? 1 : 0), PAL.green, R);
  }
  put(B.white, rbox(TOWER.x1 - TOWER.x0, TH - WH, WT, 0.002, 2), [(TOWER.x0 + TOWER.x1) / 2, (TH + WH) / 2, TOWER.z0 + WT / 2], null, PAL.panel);
  put(B.white, rbox(WT, TH - WH, TOWER.z1 - TOWER.z0, 0.002, 2), [TOWER.x0 + WT / 2, (TH + WH) / 2, (TOWER.z0 + TOWER.z1) / 2], null, PAL.panel);
  put(B.metal, rbox(TOWER.x1 - TOWER.x0 + 0.01, 0.008, WT + 0.01, 0.002, 2), [(TOWER.x0 + TOWER.x1) / 2, TH + 0.004, TOWER.z0 + WT / 2], null, PAL.alu);
  put(B.metal, rbox(WT + 0.01, 0.008, TOWER.z1 - TOWER.z0, 0.002, 2), [TOWER.x0 + WT / 2, TH + 0.004, (TOWER.z0 + TOWER.z1) / 2], null, PAL.alu);
  // entrance: canopy, glass doors, step
  const dc = TOWER.x0 + 0.11, ez = TOWER.z1;
  put(B.white, rbox(0.2, 0.01, 0.08, 0.002, 2), [dc, G + 0.3, ez + 0.04], null, PAL.panel);
  put(B.paint, rbox(0.202, 0.008, 0.004, 0.001, 2), [dc, G + 0.3, ez + 0.081], null, PAL.orange);
  for (const s of [-1, 1]) rod(B.metal, [dc + s * 0.09, G + 0.006, ez + 0.074], [dc + s * 0.09, G + 0.295, ez + 0.074], 0.003, PAL.alu, 8);
  put(B.tglass, rbox(0.1, 0.24, 0.004, 0.001, 1), [dc, FND + 0.12, ez - 0.012], null, [1, 1, 1]);
  put(B.metal, sbox(0.004, 0.24, 0.006), [dc, FND + 0.12, ez - 0.01], null, PAL.frame);
  put(B.conc, rbox(0.16, 0.01, 0.05, 0.002, 2), [dc, G + 0.005, ez + 0.03], null, PAL.slab);
  // façade markings: a large stencil block number and glyphs, a vertical orange corner band
  stencil(B.paint, 'a-02', [TOWER.x1 + 0.0035, TH - 0.03, -0.66], [0, 0, -1], [0, 1, 0], 0.0062, PAL.charcoal);
  stencil(B.paint, '02', [TOWER.x0 + 0.3, G + 0.385, TOWER.z1 + 0.0035], [1, 0, 0], [0, 1, 0], 0.0058, PAL.charcoal);
  stencil(B.paint, 'kf-1', [HALL.x1 + 0.0035, G + 0.385, -0.37], [0, 0, -1], [0, 1, 0], 0.0048, PAL.charcoal);
  stencil(B.paint, 'b 01', [HALL.x0 + 0.08, G + 0.385, HALL.z1 + 0.0035], [1, 0, 0], [0, 1, 0], 0.0052, PAL.charcoal);
  put(B.paint, rbox(0.012, TH - FND - 0.02, 0.012, 0.002, 2), [TOWER.x1 + 0.002, (TH + FND) / 2, TOWER.z1 + 0.002], null, PAL.orange);
  // ladder with a safety cage on the +x face
  const lx = TOWER.x1 + 0.018, lz = -0.98;
  for (const s of [-1, 1]) rod(B.metal, [lx, G + 0.01, lz + s * 0.018], [lx, TH + 0.04, lz + s * 0.018], 0.0016, PAL.steel, 6);
  for (let y = G + 0.03; y < TH + 0.03; y += 0.022) rod(B.metal, [lx, y, lz - 0.018], [lx, y, lz + 0.018], 0.0011, PAL.steel, 5);
  for (let y = G + 0.25; y < TH + 0.03; y += 0.07) {
    const pts = [];
    for (let k = 0; k <= 10; k++) { const a = -Math.PI / 2 + (k / 10) * Math.PI; pts.push([lx + 0.004 + Math.cos(a) * 0.026, y, lz + Math.sin(a) * 0.026]); }
    B.metal.add(E.loft(pts, { radius: 0.0011, radialSegments: 4, segments: 14, caps: false }), null, PAL.steel);
  }
  for (const s of [-1, 0, 1]) rod(B.metal, [lx + 0.03 - Math.abs(s) * 0.01, G + 0.25, lz + s * 0.022], [lx + 0.03 - Math.abs(s) * 0.01, TH + 0.03, lz + s * 0.022], 0.001, PAL.steel, 4);

  // ── control-block roof: AC units with fans, antenna array, a dish, the beacon, vents and a hatch ──
  const fans = [];
  for (const [x, z] of [[0.31, -0.93], [0.31, -0.8]]) {
    put(B.paint, rbox(0.12, 0.05, 0.1, 0.004, 2), [x, RT + 0.025, z], null, (p, nn) => (nn[1] > 0.7 ? mul3(PAL.greyCase, 0.9) : mul3(PAL.cream, 0.95)));
    for (let k = 0; k < 7; k++) put(B.dark, sbox(0.002, 0.03, 0.09), [x - 0.061, RT + 0.025, z], null, PAL.charcoal), put(B.metal, sbox(0.003, 0.002, 0.09), [x - 0.0615, RT + 0.008 + k * 0.006, z], null, PAL.alu);
    put(B.dark, cyl(0.036, 0.002, 28), [x + 0.01, RT + 0.05, z], null, PAL.black);
    for (let r = 0.012; r <= 0.037; r += 0.008) {
      const pts = []; for (let k = 0; k <= 24; k++) { const a = k / 24 * Math.PI * 2; pts.push([x + 0.01 + Math.cos(a) * r, RT + 0.058, z + Math.sin(a) * r]); }
      B.metal.add(E.loft(pts, { radius: 0.0008, radialSegments: 4, segments: 28, caps: false }), null, PAL.steel);
    }
    fans.push([x + 0.01, RT + 0.053, z]);
  }
  anim.fans = fans;
  // antenna masts with yagi booms, whips
  const yagi = (x, z, h, yaw) => {
    rod(B.metal, [x, RT, z], [x, RT + h, z], 0.0028, PAL.alu, 8);
    put(B.metal, cyl(0.008, 0.01, 12), [x, RT, z], null, PAL.steel);
    for (const yy of [h - 0.01, h - 0.07]) {
      const dx = Math.cos(yaw), dz = -Math.sin(yaw);
      rod(B.metal, [x - dx * 0.07, RT + yy, z - dz * 0.07], [x + dx * 0.07, RT + yy, z + dz * 0.07], 0.0016, PAL.alu, 6);
      for (let k = 0; k < 7; k++) {
        const s = -0.065 + k * 0.0217, L = 0.05 - k * 0.0035, cx = x + dx * s, cz = z + dz * s;
        rod(B.metal, [cx + dz * L / 2, RT + yy, cz - dx * L / 2], [cx - dz * L / 2, RT + yy, cz + dx * L / 2], 0.0008, PAL.alu, 4);
      }
    }
    for (let k = 0; k < 3; k++) { const a = k / 3 * Math.PI * 2 + 0.4; rod(B.metal, [x, RT + h * 0.55, z], [x + Math.cos(a) * 0.05, RT + 0.002, z + Math.sin(a) * 0.05], 0.0005, PAL.steel, 3); }
  };
  yagi(0.55, -0.97, 0.26, 0.5);
  yagi(0.47, -0.86, 0.2, 1.2);
  for (const [x, z, h] of [[0.6, -0.86, 0.22], [0.58, -0.8, 0.16], [0.42, -1.0, 0.19]]) {
    rod(B.metal, [x, RT, z], [x, RT + h, z], 0.0011, PAL.alu, 5);
    put(B.dark, cyl(0.005, 0.012, 10), [x, RT, z], null, PAL.charcoal);
    put(B.paint, cyl(0.0022, 0.004, 8), [x, RT + h, z], null, PAL.red);
  }
  // small dish on a tripod
  const sd = lathe('sdish', [[0, 0.012], [0.02, 0.016], [0.034, 0.024], [0.036, 0.026], [0.034, 0.025], [0.02, 0.0135], [0, 0.0095]], 24);
  put(B.paint, sd, [0.43, RT + 0.06, -0.7], [0.5, 0.3, 0.4], PAL.cream);
  for (let k = 0; k < 3; k++) { const a = k / 3 * Math.PI * 2; rod(B.metal, [0.43, RT + 0.062, -0.7], [0.43 + Math.cos(a) * 0.03, RT, -0.7 + Math.sin(a) * 0.03], 0.0013, PAL.steel, 5); }
  // vents and hatch
  for (const [x, z] of [[0.5, -0.66], [0.36, -0.66]]) {
    put(B.metal, cyl(0.007, 0.03, 12), [x, RT, z], null, PAL.alu);
    put(B.metal, lathe('mush', [[0, 0.03], [0.014, 0.028], [0.014, 0.026], [0.006, 0.026], [0, 0.034]], 14), [x, RT, z], null, PAL.alu);
  }
  put(B.paint, rbox(0.06, 0.02, 0.06, 0.003, 2), [0.53, RT + 0.01, -0.68], null, PAL.greyCase);
  // beacon post on the parapet corner (lamp and reflector are separate items)
  rod(B.metal, [TOWER.x1 - 0.03, TH, TOWER.z1 - 0.03], [TOWER.x1 - 0.03, TH + 0.04, TOWER.z1 - 0.03], 0.003, PAL.steel, 8);
  put(B.dark, cyl(0.011, 0.008, 16, 0.002), [TOWER.x1 - 0.03, TH + 0.04, TOWER.z1 - 0.03], null, PAL.charcoal);
  anim.beaconTop = [TOWER.x1 - 0.03, TH + 0.048, TOWER.z1 - 0.03];
  // cable tray brackets & conduit along the back wall exterior skipped; conduits on the right wall exterior (pipes come in)
}

// ───────────────────────────── glow parts (custom shader): lamps and CRT faces ─────────────────────────────
/** A panel lamp: small box facing n (unit axis-aligned or not); mode 0 steady, 1 random blink, 2 slow pulse, 3 chase, 4 alarm only. */
function lamp(Bl, p, right, up, s, c, mode, seed, round = false) {
  const m = round ? cached('lampR', () => E.lathe([[0, 0], [0.5, 0], [0.5, 0], [0.5, 0.6], [0.5, 0.6], [0.32, 0.9], [0, 1]], { segments: 10 })) : sbox(1, 1, 1);
  const n = V.norm(V.cross(right, up));
  const M = round
    ? M4.multiply(frameM(p, right, n), M4.trs([0, 0, 0], [0, 0, 0], [s, s * 0.5, s]))
    : M4.multiply(frameM(V.add(p, V.scale(n, 0.0008)), right, up), M4.trs([0, 0, 0], [0, 0, 0], [s, s, 0.0018]));
  Bl.add(m, M, c, [seed, mode]);
}
/** A slightly bulged CRT face (grid) in a local frame M (centre c, size w x h, facing local +z); uv = [id + u, v]. */
function screen(Bc, M, cx, cy, cz, w, h, id, c, bulge = 0.003) {
  const NX = 12, NY = 10, b = Bc.n;
  const nm = M4.transpose(M4.invert(M));
  for (let j = 0; j <= NY; j++) for (let i = 0; i <= NX; i++) {
    const u = i / NX, v = j / NY, su = u * 2 - 1, sv = v * 2 - 1;
    const z = bulge * (1 - su * su * 0.8) * (1 - sv * sv * 0.8);
    const p = M4.transformPoint(M, [cx + su * w / 2, cy + sv * h / 2, cz + z]);
    const ln = V.norm([su * bulge * 3 / w, sv * bulge * 3 / h, 1]);
    const n = V.norm([nm[0] * ln[0] + nm[4] * ln[1] + nm[8] * ln[2], nm[1] * ln[0] + nm[5] * ln[1] + nm[9] * ln[2], nm[2] * ln[0] + nm[6] * ln[1] + nm[10] * ln[2]]);
    Bc.vert(p, n, [id + u * 0.998, v], c);
  }
  for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
    const q = b + j * (NX + 1) + i;
    Bc.tri(q, q + 1, q + NX + 2); Bc.tri(q, q + NX + 2, q + NX + 1);
  }
  // fix winding against the face normal
  const P = Bc.P, I = Bc.I, n0 = [Bc.N[b * 3], Bc.N[b * 3 + 1], Bc.N[b * 3 + 2]];
  for (let t = I.length - NX * NY * 6; t < I.length; t += 3) {
    const a = I[t] * 3, bb = I[t + 1] * 3, cc = I[t + 2] * 3;
    const g = V.cross([P[bb] - P[a], P[bb + 1] - P[a + 1], P[bb + 2] - P[a + 2]], [P[cc] - P[a], P[cc + 1] - P[a + 1], P[cc + 2] - P[a + 2]]);
    if (V.dot(g, n0) < 0) { const tmp = I[t + 1]; I[t + 1] = I[t + 2]; I[t + 2] = tmp; }
  }
}
/** A chunky beige CRT monitor in local space (front face at z = 0, facing +z, base at y = 0) placed with M. */
function crtMonitor(B, M, w, h, id, phos, R, tone = PAL.beige) {
  const at = (x, y, z) => M4.multiply(M, T([x, y, z]));
  putM(B.paint, rbox(w, h, 0.016, 0.006, 2), at(0, h / 2, -0.008), tone);
  putM(B.paint, rbox(w * 0.86, h * 0.84, 0.05, 0.01, 2), at(0, h * 0.48, -0.04), mul3(tone, 0.95));
  putM(B.paint, rbox(w * 0.5, h * 0.52, 0.03, 0.008, 2), at(0, h * 0.45, -0.075), mul3(tone, 0.9));
  // vent slots on top, recessed dark surround, feet
  for (let k = 0; k < 6; k++) putM(B.dark, sbox(w * 0.6, 0.0012, 0.003), at(0, h * 0.9 + 0.001, -0.022 - k * 0.006), PAL.charcoal);
  const sw = w * 0.76, sh = h * 0.72, sy = h * 0.56;
  putM(B.dark, sbox(sw + 0.008, sh + 0.008, 0.002), at(-w * 0.04, sy, 0.0004), PAL.black);
  screen(B.crt, M, -w * 0.04, sy, 0.0016, sw, sh, id, phos, 0.0035);
  // controls on the chin: knobs and a power lamp
  for (let k = 0; k < 2; k++) putM(B.dark, cyl(0.0035, 0.004, 10), M4.multiply(at(w * 0.3 - k * 0.012, h * 0.11, 0.0), M4.rotX(Math.PI / 2)), PAL.charcoal);
  lamp(B.led, M4.transformPoint(M, [-w * 0.34, h * 0.11, 0.0005]), V.norm(M4.transformPoint(M, [1, 0, 0]).map((v, i) => v - M[12 + i])), V.norm(M4.transformPoint(M, [0, 1, 0]).map((v, i) => v - M[12 + i])), 0.004, phos, 0, R());
  stencil(B.paint, '0' + (id % 10), M4.transformPoint(M, [-w * 0.42, h * 0.97, 0.0005]), V.norm(M4.transformPoint(M, [1, 0, 0]).map((v, i) => v - M[12 + i])), V.norm(M4.transformPoint(M, [0, 1, 0]).map((v, i) => v - M[12 + i])), 0.0016, PAL.charcoal);
  for (const s of [-1, 1]) putM(B.dark, sbox(0.012, 0.004, 0.05), at(s * w * 0.32, 0.002, -0.035), PAL.charcoal);
}
/** A tape reel in local XY facing +z (rotates about z). pack: tape pack radius. */
function reelMesh(pack) {
  const B = new Batch(), r = 0.03;
  const zc = (m, z) => M4.multiply(T([0, 0, z]), M4.rotX(Math.PI / 2));
  B.add(cyl(r, 0.0012, 36), zc(null, -0.0042), mul3(PAL.charcoal, 1.2));                           // back flange
  B.add(cyl(pack, 0.0058, 36), zc(null, -0.003), col('#3A2A1E'));                                   // wound tape
  B.add(cyl(0.0095, 0.0076, 20), zc(null, -0.004), PAL.cream);                                       // hub
  for (let k = 0; k < 3; k++) {
    const a0 = k / 3 * Math.PI * 2 + 0.35, a1 = a0 + Math.PI * 2 / 3 - 0.7, pts = [];
    for (let i = 0; i <= 8; i++) { const a = a0 + (a1 - a0) * i / 8; pts.push([Math.cos(a) * r, Math.sin(a) * r]); }
    for (let i = 8; i >= 0; i--) { const a = a0 + (a1 - a0) * i / 8; pts.push([Math.cos(a) * 0.012, Math.sin(a) * 0.012]); }
    B.add(E.extrude(pts, { depth: 0.0012, bevel: 0.0003, bevelSegments: 1 }), T([0, 0, 0.0036]), PAL.alu);   // front flange sectors (windows)
    B.add(sbox(0.004, 0.003, 0.002), T([Math.cos(a0 - 0.35) * 0.0075, Math.sin(a0 - 0.35) * 0.0075, 0.004], [0, 0, a0 - 0.35]), PAL.charcoal);
  }
  const ring = []; for (let k = 0; k <= 40; k++) { const a = k / 40 * Math.PI * 2; ring.push([Math.cos(a) * 0.0295, Math.sin(a) * 0.0295, 0.0036]); }
  B.add(E.loft(ring, { radius: 0.0008, radialSegments: 4, segments: 44, caps: false }), null, PAL.alu);
  return B.mesh();
}

// ───────────────────────────── inside the hall ─────────────────────────────
function buildInterior(B, R, anim) {
  const xr = [1, 0, 0], yu = [0, 1, 0], zf = [0, 0, 1];
  // ── mainframe row along the back wall ──
  const KINDS = ['lights', 'tape', 'tape', 'lights', 'tape', 'disk', 'tape'];
  const CW = 0.15, CD = 0.085, CHh = 0.18, zc = HALL.z0 + WT + 0.005 + CD / 2;
  anim.reels = [];
  KINDS.forEach((kind, k) => {
    const x = -0.915 + k * 0.158, fz = zc + CD / 2;
    const P = (lx, ly, lz) => [x + lx, FL + ly, zc + lz];
    const tone = 0.97 + 0.05 * R();
    put(B.paint, rbox(CW, CHh - 0.012, CD, 0.004, 2), P(0, 0.012 + (CHh - 0.012) / 2, 0), null, (p, nn) => mul3(Math.abs(nn[0]) > 0.7 ? PAL.cream : PAL.beige, tone));
    put(B.dark, sbox(CW - 0.01, 0.012, CD - 0.012), P(0, 0.006, -0.002), null, PAL.charcoal);
    put(B.paint, rbox(CW + 0.004, 0.01, CD + 0.004, 0.002, 2), P(0, CHh + 0.005, 0), null, PAL.greyCase);
    // top fascia: grey band, orange line, stencil unit number
    put(B.paint, sbox(CW - 0.012, 0.024, 0.003), P(0, CHh - 0.017, CD / 2 + 0.0015), null, PAL.greyCase);
    put(B.paint, sbox(CW - 0.012, 0.004, 0.0035), P(0, CHh - 0.031, CD / 2 + 0.0017), null, PAL.orange);
    stencil(B.paint, `c-0${k + 1}`, P(-0.06, CHh - 0.009, CD / 2 + 0.0032), xr, yu, 0.0019, PAL.charcoal);
    lamp(B.led, P(0.058, CHh - 0.017, CD / 2 + 0.003), xr, yu, 0.005, PAL.green, 2, R());
    lamp(B.led, P(0.049, CHh - 0.017, CD / 2 + 0.003), xr, yu, 0.005, col('#FF3020'), 4, R());
    if (kind === 'lights') {
      put(B.dark, rbox(CW - 0.016, 0.085, 0.004, 0.0015, 2), P(0, 0.11, CD / 2 + 0.002), null, PAL.charcoal);
      const cols = [PAL.amber, col('#FF4A2A'), col('#F4F0E0'), PAL.green];
      for (let i = 0; i < 9; i++) for (let j = 0; j < 8; j++) {
        const c = cols[(i + (j > 5 ? 2 : 0)) % 4], mode = j === 7 ? 3 : (R() < 0.15 ? 0 : 1);
        lamp(B.led, P(-0.056 + i * 0.014, 0.08 + j * 0.0082, CD / 2 + 0.004), xr, yu, 0.0045, c, mode, mode === 3 ? i / 9 : R(), true);
      }
      // toggle switch row
      for (let i = 0; i < 11; i++) {
        const tx = -0.06 + i * 0.012, ty = 0.058, upq = R() < 0.5 ? 1 : -1;
        put(B.metal, sbox(0.006, 0.008, 0.002), P(tx, ty, CD / 2 + 0.001), null, PAL.alu);
        rod(B.metal, P(tx, ty, CD / 2 + 0.002), P(tx, ty + upq * 0.003, CD / 2 + 0.009), 0.0009, PAL.steel, 5);
        if (i % 4 === 0) put(B.paint, sbox(0.008, 0.0015, 0.001), P(tx, ty - 0.0065, CD / 2 + 0.0008), null, i % 8 ? PAL.red : PAL.orange);
      }
      for (let i = 0; i < 4; i++) {
        put(B.dark, cyl(0.0055, 0.006, 14, 0.001), P(-0.045 + i * 0.03, 0.038, CD / 2), [Math.PI / 2, 0, 0], PAL.charcoal);
        put(B.metal, cyl(0.002, 0.007, 8), P(-0.045 + i * 0.03, 0.038, CD / 2), [Math.PI / 2, 0, 0], PAL.alu);
      }
      for (let i = 0; i < 4; i++) put(B.dark, sbox(CW - 0.03, 0.002, 0.003), P(0, 0.016 + i * 0.005, CD / 2 + 0.001), null, PAL.charcoal);
    } else if (kind === 'tape') {
      put(B.dark, rbox(CW - 0.014, 0.088, 0.003, 0.002, 2), P(0, 0.128, CD / 2 + 0.001), null, mul3(PAL.charcoal, 1.3));
      for (const s of [-1, 1]) {
        // vacuum columns below each reel (dark slots with a lit edge)
        put(B.dark, sbox(0.022, 0.036, 0.004), P(s * 0.034, 0.068, CD / 2 + 0.0005), null, PAL.black);
        put(B.metal, sbox(0.024, 0.002, 0.005), P(s * 0.034, 0.087, CD / 2 + 0.001), null, PAL.alu);
        put(B.metal, sbox(0.024, 0.002, 0.005), P(s * 0.034, 0.049, CD / 2 + 0.001), null, PAL.alu);
        const full = R() < 0.5 === (s < 0);
        anim.reels.push({ pos: P(s * 0.034, 0.133, CD / 2 + 0.006), pack: full ? 0.026 : 0.017, dir: s, seed: R(), unit: k });
      }
      // head block, capstan and guide rollers between the reels
      put(B.metal, rbox(0.016, 0.02, 0.008, 0.002, 2), P(0, 0.1, CD / 2 + 0.004), null, PAL.alu);
      put(B.metal, cyl(0.003, 0.008, 12), P(0, 0.118, CD / 2 + 0.002), [Math.PI / 2, 0, 0], PAL.steel);
      for (const s of [-1, 1]) put(B.metal, cyl(0.0025, 0.007, 10), P(s * 0.012, 0.09, CD / 2 + 0.002), [Math.PI / 2, 0, 0], PAL.alu);
      // control strip: square push buttons that light
      put(B.paint, sbox(CW - 0.014, 0.022, 0.003), P(0, 0.03, CD / 2 + 0.0015), null, PAL.cream);
      const bc = [PAL.green, PAL.amber, col('#F4F0E0'), col('#FF4A2A'), PAL.amber];
      for (let i = 0; i < 5; i++) lamp(B.led, P(-0.05 + i * 0.025, 0.031, CD / 2 + 0.003), xr, yu, 0.011, bc[i], i === 0 ? 0 : 1, R());
      for (let i = 0; i < 3; i++) put(B.dark, sbox(0.11, 0.0012, 0.002), P(0, 0.016 + i * 0.003, CD / 2 + 0.0008), null, PAL.charcoal);
    } else {
      // disk storage: three drive drawers with handles, slots and lamps
      for (let i = 0; i < 3; i++) {
        const y = 0.04 + i * 0.045;
        put(B.paint, rbox(CW - 0.014, 0.04, 0.004, 0.0015, 2), P(0, y, CD / 2 + 0.002), null, i === 1 ? PAL.cream : PAL.beige);
        put(B.dark, sbox(0.07, 0.003, 0.002), P(-0.02, y + 0.008, CD / 2 + 0.0042), null, PAL.black);
        put(B.metal, rbox(0.04, 0.004, 0.006, 0.0015, 2), P(-0.02, y - 0.008, CD / 2 + 0.006), null, PAL.alu);
        lamp(B.led, P(0.045, y + 0.008, CD / 2 + 0.0045), xr, yu, 0.0055, i === 2 ? PAL.amber : PAL.green, 1, R(), true);
        lamp(B.led, P(0.058, y + 0.008, CD / 2 + 0.0045), xr, yu, 0.0055, col('#FF4A2A'), i === 0 ? 1 : 2, R(), true);
      }
    }
    // cable dropping from the overhead tray into the cabinet top
    cable(B.dark, [P(-0.03 + 0.02 * (k % 3), CHh + 0.01, -0.01), P(-0.03 + 0.02 * (k % 3), CHh + 0.04, -0.012), [x - 0.02, FL + 0.255, zc - 0.006]], 0.0035, mul3(PAL.charcoal, 1.1), 0.006);
  });
  // tall patch rack at the end of the row
  put(B.paint, rbox(0.05, 0.2, 0.08, 0.003, 2), [0.155, FL + 0.1, zc], null, PAL.greyCase);
  for (let i = 0; i < 8; i++) {
    put(B.dark, sbox(0.004, 0.016, 0.07), [0.181, FL + 0.03 + i * 0.02, zc], null, PAL.charcoal);
    for (let j = 0; j < 6; j++) lamp(B.led, [0.1832, FL + 0.03 + i * 0.02, zc - 0.03 + j * 0.012], [0, 0, -1], yu, 0.003, j % 3 ? PAL.green : PAL.amber, 1, R(), false);
  }
  // overhead cable tray (ladder type) along the back wall, hung from the roof deck
  const ty = FL + 0.255, tz = zc - 0.005;
  for (const s of [-1, 1]) put(B.metal, sbox(HALL.x1 - HALL.x0 - 0.08, 0.012, 0.0025), [(HALL.x0 + HALL.x1) / 2, ty, tz + s * 0.03], null, PAL.alu);
  for (let x = HALL.x0 + 0.05; x < HALL.x1 - 0.04; x += 0.03) put(B.metal, sbox(0.004, 0.003, 0.06), [x, ty - 0.004, tz], null, PAL.alu);
  for (let x = HALL.x0 + 0.1; x < HALL.x1 - 0.04; x += 0.25) for (const s of [-1, 1]) rod(B.metal, [x, ty - 0.006, tz + s * 0.031], [x, WH, tz + s * 0.031], 0.0012, PAL.steel, 5);
  for (let k = 0; k < 4; k++) {
    const zo = tz - 0.02 + k * 0.012, cc = [PAL.charcoal, col('#5A4A3A'), PAL.charcoal, col('#3A4A5A')][k];
    cable(B.dark, [[HALL.x0 + 0.04, ty + 0.004, zo], [-0.4, ty + 0.0045 + 0.001 * k, zo + 0.002], [HALL.x1 - 0.05, ty + 0.004, zo]], 0.0032, cc, k === 1 ? 0.005 : 0, 8, 90);
  }
  // alarm beacon on the back wall (lamp and reflector are items)
  put(B.metal, rbox(0.03, 0.012, 0.02, 0.002, 2), [-0.6, WH - 0.05, HALL.z0 + WT + 0.01], null, PAL.greyCase);
  anim.alarmPos = [-0.6, WH - 0.036, HALL.z0 + WT + 0.012];
  // conduit runs on the back wall above the tray, with junction boxes
  for (const y of [WH - 0.075, WH - 0.088]) rod(B.metal, [HALL.x0 + WT, y, HALL.z0 + WT + 0.006], [HALL.x1 - WT, y, HALL.z0 + WT + 0.006], 0.0024, PAL.steel, 8);
  for (const x of [-0.85, -0.3, 0.05]) put(B.paint, rbox(0.03, 0.03, 0.012, 0.002, 2), [x, WH - 0.082, HALL.z0 + WT + 0.007], null, PAL.greyCase);

  // ── mission console along the left wall ──
  const cx0 = HALL.x0 + WT, cz0 = -0.82, cz1 = -0.18, czc = (cz0 + cz1) / 2, CL = cz1 - cz0;
  const prof = [[0, 0], [0.13, 0], [0.13, 0.058], [0.075, 0.085], [0, 0.085]];
  B.paint.add(E.extrude(prof, { depth: CL, bevel: 0.003, bevelSegments: 2 }), T([cx0, FL, czc]), (p, nn) => {
    if (nn[1] > 0.95) return PAL.greyCase;
    if (nn[1] > 0.6 && nn[0] > 0.2) return PAL.charcoal;
    return nn[0] > 0.8 ? PAL.beige : PAL.cream;
  });
  put(B.dark, sbox(0.008, 0.012, CL - 0.01), [cx0 + 0.127, FL + 0.006, czc], null, PAL.black);
  // ledge with keyboards
  put(B.paint, rbox(0.04, 0.005, CL, 0.0015, 2), [cx0 + 0.147, FL + 0.056, czc], null, PAL.greyCase);
  const slopeN = V.norm([0.027, 0.055, 0]), slopeU = V.norm([-0.055, 0.027, 0]), right = [0, 0, -1];
  const onSlope = (t, z, lift = 0) => V.add([cx0 + 0.13 - 0.055 * t, FL + 0.058 + 0.027 * t, z], V.scale(slopeN, 0.0015 + lift));
  const bays = [-0.71, -0.5, -0.29];
  bays.forEach((bz, bi) => {
    // keyboard
    put(B.paint, rbox(0.032, 0.006, 0.13, 0.002, 2), [cx0 + 0.15, FL + 0.0615, bz], [0, 0, 0.12], PAL.cream);
    for (let r = 0; r < 4; r++) for (let k = 0; k < 14; k++) {
      const kc = (r === 0 && k > 10) ? PAL.orange : (k === 0 || k === 13) ? PAL.beige2 : mul3(PAL.beige2, 0.62);
      put(B.paint, sbox(0.0055, 0.003, 0.0068), [cx0 + 0.139 + r * 0.0075, FL + 0.0645 + r * 0.0009 + 0.0015, bz - 0.055 + k * 0.0085], [0, 0, 0.12], kc);
    }
    // toggles in two rows, knobs, a meter, lamp row
    for (let r = 0; r < 2; r++) for (let k = 0; k < 9; k++) {
      const o = onSlope(0.25 + r * 0.33, bz - 0.06 + k * 0.015);
      put(B.metal, cyl(0.0022, 0.002, 8), o, [0, 0, -Math.atan2(slopeN[0], slopeN[1])], PAL.alu);
      rod(B.metal, o, V.add(V.add(o, V.scale(slopeN, 0.0085)), V.scale(slopeU, (R() < 0.5 ? 1 : -1) * 0.0035)), 0.0008, PAL.steel, 5);
    }
    for (let k = 0; k < 3; k++) {
      const o = onSlope(0.82, bz - 0.05 + k * 0.022);
      B.dark.add(cyl(0.0048, 0.0055, 14, 0.001), frameM(o, right, slopeN), PAL.charcoal);
      B.metal.add(cyl(0.0018, 0.007, 8), frameM(o, right, slopeN), PAL.alu);
    }
    const mo = onSlope(0.82, bz + 0.05, 0.0005);
    B.paint.add(sbox(0.026, 0.012, 0.002), frameM(mo, right, slopeU), PAL.cream);
    B.dark.add(sbox(0.0007, 0.009, 0.001), M4.multiply(frameM(V.add(mo, V.scale(slopeN, 0.0012)), right, slopeU), M4.rotZ(0.4 - bi * 0.3)), PAL.red);
    for (let k = 0; k < 7; k++) lamp(B.led, onSlope(0.06, bz - 0.05 + k * 0.0165), right, slopeU, 0.0048, [PAL.green, PAL.amber, col('#FF4A2A')][k % 3], k === 3 ? 0 : 1, R());
    // CRT on the shelf, turned to face the room (+x)
    const M = M4.multiply(T([cx0 + 0.073, FL + 0.085, bz]), M4.multiply(M4.rotY(Math.PI / 2), M4.rotX(-0.05)));
    crtMonitor(B, M, 0.1, 0.085, bi, bi === 1 ? PAL.amber : PAL.green, R);
    // swivel chair
    chair(B, -0.79 + 0.02 * bi, bz + 0.03, -1.3 + 0.5 * R());
  });
  // status board (mimic diagram) on the wall above the console
  const sbx = HALL.x0 + WT + 0.004, sy0 = FL + 0.2, sy1 = FL + 0.3;
  put(B.paint, rbox(0.008, sy1 - sy0 + 0.012, CL - 0.02, 0.002, 2), [sbx, (sy0 + sy1) / 2, czc], null, PAL.greyCase);
  put(B.dark, sbox(0.002, sy1 - sy0, CL - 0.04), [sbx + 0.005, (sy0 + sy1) / 2, czc], null, mul3(PAL.charcoal, 0.8));
  const lineC = [col('#D9D4C4'), PAL.orange, col('#5FA7C9')];
  for (let l = 0; l < 3; l++) {
    const y = sy0 + 0.022 + l * 0.028;
    put(B.paint, sbox(0.001, 0.0022, CL - 0.08), [sbx + 0.0062, y, czc], null, lineC[l]);
    for (let k = 0; k < 9; k++) {
      const z = cz0 + 0.06 + k * (CL - 0.12) / 8;
      if ((k + l) % 3 === 0) put(B.paint, sbox(0.001, 0.028, 0.0022), [sbx + 0.0062, y + 0.014, z], null, lineC[l]);
      lamp(B.led, [sbx + 0.0064, y, z], [0, 0, -1], yu, 0.0065, [PAL.green, PAL.amber, col('#FF4A2A')][(k + l) % 3], (k * 3 + l) % 5 === 0 ? 2 : 1, R(), true);
    }
  }
  for (let k = 0; k < 16; k++) lamp(B.led, [sbx + 0.0064, sy1 - 0.008, cz0 + 0.04 + k * 0.035], [0, 0, -1], yu, 0.006, PAL.amber, 3, k / 16);
  stencil(B.paint, 'e-m 3', [sbx + 0.0062, sy1 + 0.004, cz1 - 0.04], [0, 0, -1], yu, 0.0018, PAL.charcoal);
  // wall clock above the side door, extinguisher by the door
  const ckp = [HALL.x0 + WT + 0.003, FL + 0.3, -0.014];
  put(B.paint, cyl(0.026, 0.006, 32, 0.002), ckp, [0, 0, -Math.PI / 2], PAL.cream);
  put(B.dark, sbox(0.002, 0.018, 0.002), V.add(ckp, [0.0065, 0.007, 0]), [0.5, 0, 0], PAL.black);
  put(B.dark, sbox(0.002, 0.012, 0.002), V.add(ckp, [0.0065, 0.004, 0.003]), [-1.2, 0, 0], PAL.black);
  for (let k = 0; k < 12; k++) { const a = k / 12 * Math.PI * 2; put(B.dark, sbox(0.001, 0.003, 0.0012), V.add(ckp, [0.0062, Math.cos(a) * 0.021, Math.sin(a) * 0.021]), [a, 0, 0], PAL.black); }
  put(B.gloss, cyl(0.009, 0.05, 16, 0.003), [HALL.x0 + WT + 0.012, FL + 0.03, -0.135], null, PAL.red);
  put(B.dark, cyl(0.004, 0.012, 10), [HALL.x0 + WT + 0.012, FL + 0.08, -0.135], null, PAL.black);
  // floor markings: walkway edge lines
  const fy = FL + 0.0006;
  for (const [a, b] of [[[-0.86, fy, -0.2], [-0.86, fy, 0.05]], [[-0.62, fy, 0.035], [0.15, fy, 0.035]]]) {
    const d = V.norm(V.sub(b, a)), s = V.scale(V.cross(d, yu), 0.004);
    B.paint.poly([V.sub(a, s), V.add(a, s), V.add(b, s), V.sub(b, s)], yu, PAL.hazY);
  }

  // ── containment chamber ──
  buildChamber(B, R, anim);
  // ── robot arm base, its safety zone and the sample rack ──
  buildArmBase(B, R, anim);
  // ── island bench with instruments and glassware ──
  buildBench(B, R);
  // floor cables from the mainframes to the chamber (ribbed), one diving through an open tile
  const cables = [
    { c: [[-0.44, FL + 0.004, zc + CD / 2 - 0.005], [-0.44, FL + 0.005, -0.82], [-0.42, FL + 0.005, -0.73], [CH.x - 0.02, FL + 0.006, CH.z - 0.19]], col: mul3(PAL.charcoal, 1.15) },
    { c: [[-0.6, FL + 0.004, zc + CD / 2 - 0.005], [-0.58, FL + 0.005, -0.8], [-0.5, FL + 0.005, -0.72], [CH.x - 0.09, FL + 0.006, CH.z - 0.165]], col: col('#4A3B30') },
    { c: [[-0.28, FL + 0.004, zc + CD / 2 - 0.005], [-0.3, FL + 0.005, -0.82], [-0.33, FL + 0.005, -0.73], [CH.x + 0.07, FL + 0.006, CH.z - 0.17]], col: mul3(PAL.charcoal, 1.15) },
    { c: [[-0.12, FL + 0.004, zc + CD / 2 - 0.005], [-0.17, FL - 0.012, -0.81], [-0.19, FL - 0.012, -0.78]], col: col('#3A4A5A') },
  ];
  for (const k of cables) cable(B.dark, k.c, 0.0055, k.col, 0.0075, 10);
  // gas cylinders chained to the right wall, an instrument cart
  [[0.155, -0.27, col('#6F7C70')], [0.155, -0.225, PAL.orange], [0.155, -0.18, col('#5C6C80')]].forEach(([x, z, c]) => {
    put(B.gloss, lathe('gas', [[0, 0], [0.016, 0], [0.016, 0], [0.016, 0.125], [0.012, 0.137], [0.005, 0.141], [0.005, 0.15], [0, 0.15]], 20), [x, FL, z], null,
      (p) => (p[1] > FL + 0.122 ? mul3(c, 1.1) : p[1] > FL + 0.11 ? PAL.cream : mul3(c, 0.9)));
    put(B.metal, cyl(0.0045, 0.012, 10), [x, FL + 0.15, z], null, PAL.alu);
  });
  put(B.metal, sbox(0.006, 0.006, 0.12), [0.172, FL + 0.09, -0.225], null, PAL.steel);
  cart(B, R, 0.035, -0.11);
}

function chair(B, x, z, yaw) {
  const M = (p, r = [0, 0, 0]) => M4.multiply(T([x, FL, z], [0, yaw, 0]), T(p, r));
  for (let k = 0; k < 5; k++) {
    const a = k / 5 * Math.PI * 2;
    rod(B.metal, M4.transformPoint(M([0, 0.012, 0]), [0, 0, 0]), M4.transformPoint(M([Math.cos(a) * 0.03, 0.006, Math.sin(a) * 0.03]), [0, 0, 0]), 0.0018, PAL.charcoal, 5);
    putM(B.dark, cyl(0.0035, 0.004, 8), M([Math.cos(a) * 0.03, 0.0, Math.sin(a) * 0.03]), PAL.black);
  }
  putM(B.metal, cyl(0.0035, 0.034, 10), M([0, 0.012, 0]), PAL.alu);
  putM(B.gloss, rbox(0.046, 0.008, 0.044, 0.003, 2), M([0, 0.048, 0]), PAL.orange);
  putM(B.metal, sbox(0.004, 0.035, 0.006), M([-0.024, 0.06, 0]), PAL.charcoal);
  putM(B.gloss, rbox(0.007, 0.038, 0.042, 0.003, 2), M([-0.027, 0.078, 0], [0, 0, 0.12]), PAL.orange);
}
function cart(B, R, x, z) {
  for (const y of [0.025, 0.07]) put(B.metal, rbox(0.09, 0.004, 0.055, 0.0015, 2), [x, FL + y, z], null, PAL.greyCase);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    rod(B.metal, [x + sx * 0.042, FL + 0.008, z + sz * 0.024], [x + sx * 0.042, FL + 0.085, z + sz * 0.024], 0.0016, PAL.alu, 6);
    put(B.dark, cyl(0.005, 0.004, 10), [x + sx * 0.042, FL + 0.004, z + sz * 0.024], [Math.PI / 2, 0, 0], PAL.black);
  }
  // oscilloscope on the top shelf (amber), cable reel on the lower shelf
  const M = T([x - 0.005, FL + 0.072, z + 0.022]);
  put(B.paint, rbox(0.07, 0.045, 0.05, 0.004, 2), [x - 0.005, FL + 0.072 + 0.0225, z - 0.003], null, PAL.beige);
  put(B.dark, sbox(0.034, 0.028, 0.002), [x - 0.017, FL + 0.072 + 0.024, z + 0.0225], null, PAL.black);
  screen(B.crt, M, -0.012, 0.024, 0.0018, 0.03, 0.024, 4, PAL.amber, 0.0015);
  for (let i = 0; i < 2; i++) for (let j = 0; j < 3; j++) put(B.dark, cyl(0.003, 0.004, 10), [x + 0.012 + i * 0.011, FL + 0.083 + j * 0.01, z + 0.022], [Math.PI / 2, 0, 0], PAL.charcoal);
  put(B.paint, cyl(0.022, 0.03, 24), [x, FL + 0.028 + 0.002, z], [0, 0, Math.PI / 2], PAL.orange);
  put(B.dark, cyl(0.016, 0.031, 20), [x + 0.0005, FL + 0.03, z], [0, 0, Math.PI / 2], col('#2C3A48'));
  cable(B.dark, [[x - 0.03, FL + 0.095, z + 0.0], [x - 0.06, FL + 0.08, z + 0.02], [x - 0.08, FL + 0.003, z + 0.05], [x - 0.15, FL + 0.003, z + 0.06]], 0.002, PAL.charcoal);
}

// ───────────────────────────── containment chamber ─────────────────────────────
function buildChamber(B, R, anim) {
  const cx = CH.x, cz = CH.z, y = FL, at = (p) => T([cx + p[0], y + p[1], cz + p[2]]);
  const plinth = [[0, 0], [0.18, 0], [0.18, 0], [0.18, 0.012], [0.18, 0.012], [0.155, 0.014], [0.155, 0.014], [0.155, 0.045], [0.155, 0.045],
    [0.13, 0.047], [0.13, 0.047], [0.13, 0.075], [0.13, 0.075], [0, 0.075]];
  B.white.add(lathe('cplinth', plinth, 72), at([0, 0, 0]), (p, n) => {
    const h = p[1] - y;
    if (h > 0.024 && h < 0.033 && Math.abs(n[1]) < 0.5) return PAL.orange;
    if (h > 0.034 && h < 0.037 && Math.abs(n[1]) < 0.5) return PAL.red;
    if (h > 0.046 && Math.abs(n[1]) < 0.5) return PAL.greyCase;
    return n[1] > 0.5 ? PAL.panel2 : PAL.panel;
  });
  for (let k = 0; k < 28; k++) {
    const a = k / 28 * Math.PI * 2;
    put(B.dark, sbox(0.004, 0.016, 0.0025), [cx + Math.cos(a) * 0.1305, y + 0.06, cz + Math.sin(a) * 0.1305], [0, -a, 0], PAL.charcoal);
  }
  for (let k = 0; k < 20; k++) {
    const a = (k + 0.5) / 20 * Math.PI * 2;
    put(B.metal, cyl(0.0035, 0.004, 6), [cx + Math.cos(a) * 0.168, y + 0.012, cz + Math.sin(a) * 0.168], null, PAL.steel);
  }
  hazardRing(B.paint, cx, cz, y + 0.0008, 0.188, 0.214, 56);
  stencil(B.paint, 'c-01', [cx - 0.05, y + 0.0315, cz + 0.157], [1, 0, 0], [0, 1, 0], 0.0022, PAL.charcoal);
  // glow bands (emissive): top of the lower housing, under the cap
  B.cglow.add(lathe('gb1', [[0.1312, 0.0705], [0.1312, 0.0755]], 72), at([0, 0, 0]), [1, 1, 1]);
  B.cglow.add(lathe('gb2', [[0.098, 0.2636], [0.113, 0.2636]], 72), at([0, 0, 0]), [1, 1, 1]);
  // glass containment cylinder (a closed shell: outer, lip, inner)
  B.cglass.add(lathe('cglass', [[0.106, 0.0756], [0.11, 0.0756], [0.11, 0.0756], [0.11, 0.2644], [0.11, 0.2644], [0.106, 0.2644], [0.106, 0.2644], [0.106, 0.0756]], 72), at([0, 0, 0]), [1, 1, 1]);
  // tie rods and clamp rings
  for (let k = 0; k < 6; k++) {
    const a = (k + 0.5) / 6 * Math.PI * 2, r = 0.121;
    rod(B.metal, [cx + Math.cos(a) * r, y + 0.075, cz + Math.sin(a) * r], [cx + Math.cos(a) * r, y + 0.265, cz + Math.sin(a) * r], 0.0026, PAL.alu, 8);
  }
  for (const yy of [0.084, 0.256]) {
    const pts = []; for (let k = 0; k < 64; k++) { const a = k / 64 * Math.PI * 2; pts.push([cx + Math.cos(a) * 0.1135, y + yy, cz + Math.sin(a) * 0.1135]); }
    B.metal.add(E.loft(pts, { radius: 0.0032, radialSegments: 6, segments: 96, closed: true }), null, PAL.greyCase);
  }
  // cap with machinery
  const cap = [[0, 0.265], [0.135, 0.265], [0.135, 0.265], [0.135, 0.29], [0.135, 0.29], [0.12, 0.297], [0.07, 0.3], [0.05, 0.315], [0, 0.318]];
  B.white.add(lathe('ccap', cap, 72), at([0, 0, 0]), (p, n) => {
    const h = p[1] - y;
    if (Math.abs(n[1]) < 0.4 && h > 0.272 && h < 0.28) return PAL.orange;
    return n[1] < -0.5 ? PAL.greyCase : PAL.panel;
  });
  B.metal.add(lathe('cemit', [[0, 0.213], [0.004, 0.216], [0.012, 0.236], [0.022, 0.256], [0.032, 0.265]], 36), at([0, 0, 0]), PAL.alu);
  B.metal.add(lathe('cped', [[0, 0.075], [0.032, 0.075], [0.026, 0.088], [0.012, 0.11], [0.004, 0.122], [0, 0.124]], 36), at([0, 0, 0]), PAL.alu);
  for (const [yy, rr] of [[0.238, 0.017], [0.248, 0.022], [0.1, 0.022], [0.09, 0.027]]) {
    const pts = []; for (let k = 0; k < 40; k++) { const a = k / 40 * Math.PI * 2; pts.push([cx + Math.cos(a) * rr, y + yy, cz + Math.sin(a) * rr]); }
    B.metal.add(E.loft(pts, { radius: 0.0026, radialSegments: 6, segments: 48, closed: true }), null, PAL.copper);
  }
  for (let k = 0; k < 3; k++) {
    const a = k / 3 * Math.PI * 2 + 0.6, px = cx + Math.cos(a) * 0.085, pz = cz + Math.sin(a) * 0.085;
    put(B.paint, cyl(0.016, 0.034, 20, 0.003), [px, y + 0.296, pz], null, (p) => (p[1] > y + 0.322 ? PAL.orange : PAL.cream));
    put(B.metal, cyl(0.004, 0.006, 8), [px, y + 0.33, pz], null, PAL.alu);
  }
  put(B.paint, rbox(0.04, 0.022, 0.03, 0.003, 2), [cx, y + 0.322, cz], null, PAL.greyCase);
  // ribbed cables from the cap to the roof beam and the back deck
  const cc = [[[-0.01, 0.33, 0.0], [0.0, 0.345, 0.06], [0.01, WH - FL - 0.03, 0.128]], [[0.012, 0.33, -0.004], [0.03, 0.332, -0.17], [0.04, WH - FL - 0.005, -0.36]],
    [[-0.08, 0.325, 0.05], [-0.1, 0.35, 0.1], [-0.12, WH - FL - 0.03, 0.128]]];
  for (const c of cc) cable(B.dark, c.map((p) => [cx + p[0], y + p[1], cz + p[2]]), 0.0048, mul3(PAL.charcoal, 1.15), 0.0065, 10);
  // sample port on the +x side (the arm docks here)
  const px = cx + 0.162;
  put(B.paint, rbox(0.05, 0.08, 0.064, 0.004, 2), [px, y + 0.04, cz], null, PAL.greyCase);
  put(B.dark, rbox(0.032, 0.006, 0.04, 0.002, 2), [px + 0.002, y + 0.082, cz], null, PAL.charcoal);
  hazard(B.paint, [px + 0.0252, y + 0.058, cz - 0.03], [0, 0, 1], [0, 1, 0], 0.06, 0.012, 0.012, PAL.hazY, PAL.hazK, [1, 0, 0]);
  lamp(B.led, [px + 0.0255, y + 0.035, cz - 0.018], [0, 0, -1], [0, 1, 0], 0.006, PAL.green, 2, 0.3, true);
  lamp(B.led, [px + 0.0255, y + 0.035, cz - 0.006], [0, 0, -1], [0, 1, 0], 0.006, col('#FF3020'), 4, 0.7, true);
  anim.port = [px + 0.002, y + 0.086, cz];
  // control lectern with a small CRT facing the room
  const lx = cx - 0.14, lz = cz + 0.205;
  put(B.metal, cyl(0.008, 0.075, 12), [lx, y, lz], null, PAL.greyCase);
  put(B.metal, cyl(0.03, 0.006, 20, 0.002), [lx, y, lz], null, PAL.charcoal);
  const LM = M4.multiply(T([lx, y + 0.08, lz]), M4.rotX(-0.55));
  putM(B.paint, rbox(0.08, 0.012, 0.06, 0.003, 2), LM, PAL.beige);
  const sM = M4.multiply(LM, T([0, 0.0062, 0], [-Math.PI / 2, 0, 0]));
  putM(B.dark, sbox(0.036, 0.028, 0.002), M4.multiply(sM, T([-0.012, 0.004, 0])), PAL.black);
  screen(B.crt, sM, -0.012, 0.004, 0.0015, 0.032, 0.024, 5, PAL.green, 0.0015);
  for (let k = 0; k < 4; k++) lamp(B.led, M4.transformPoint(sM, [0.018, -0.012 + k * 0.008, 0.0012]), V.norm(V.sub(M4.transformPoint(sM, [1, 0, 0]), M4.transformPoint(sM, [0, 0, 0]))), V.norm(V.sub(M4.transformPoint(sM, [0, 1, 0]), M4.transformPoint(sM, [0, 0, 0]))), 0.005, [PAL.green, PAL.amber, col('#FF4A2A'), PAL.green][k], 1, R());
  anim.chamber = { pos: [cx, y, cz] };
}

// ───────────────────────────── robot arm (base static, links animated) ─────────────────────────────
const ARM_L1 = 0.15, ARM_L2 = 0.13, ARM_H0 = 0.045, ARM_H1 = 0.06, ARM_W = 0.05;
function buildArmBase(B, R, anim) {
  const { x, z } = ARM;
  B.white.add(lathe('apede', [[0, 0], [0.05, 0], [0.05, 0], [0.05, 0.008], [0.05, 0.008], [0.038, 0.012], [0.034, 0.04], [0.036, ARM_H0], [0, ARM_H0]], 36), T([x, FL, z]),
    (p, n) => (p[1] < FL + 0.009 ? PAL.charcoal : p[1] > FL + 0.03 ? PAL.charcoal : PAL.greyCase));
  for (let k = 0; k < 8; k++) { const a = k / 8 * Math.PI * 2; put(B.metal, cyl(0.004, 0.004, 6), [x + Math.cos(a) * 0.043, FL + 0.008, z + Math.sin(a) * 0.043], null, PAL.steel); }
  // safety zone on the floor: hazard square
  const h = 0.125, y = FL + 0.0008, w = 0.014;
  hazard(B.paint, [x - h, y, z - h], [1, 0, 0], [0, 0, 1], 2 * h, w, 0.018, PAL.hazY, PAL.hazK, [0, 1, 0]);
  hazard(B.paint, [x - h, y, z + h - w], [1, 0, 0], [0, 0, 1], 2 * h, w, 0.018, PAL.hazY, PAL.hazK, [0, 1, 0]);
  hazard(B.paint, [x - h, y, z - h + w], [0, 0, 1], [1, 0, 0], 2 * h - 2 * w, w, 0.018, PAL.hazY, PAL.hazK, [0, 1, 0]);
  hazard(B.paint, [x + h - w, y, z - h + w], [0, 0, 1], [1, 0, 0], 2 * h - 2 * w, w, 0.018, PAL.hazY, PAL.hazK, [0, 1, 0]);
  // sample rack on a small stand
  const { x: rx, z: rz } = RACK;
  put(B.metal, rbox(0.06, 0.004, 0.05, 0.0015, 2), [rx, FL + 0.06, rz], null, PAL.greyCase);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) rod(B.metal, [rx + sx * 0.026, FL, rz + sz * 0.02], [rx + sx * 0.026, FL + 0.06, rz + sz * 0.02], 0.0015, PAL.alu, 5);
  put(B.paint, rbox(0.05, 0.012, 0.022, 0.002, 2), [rx, FL + 0.068, rz], null, PAL.cream);
  for (let k = 0; k < 5; k++) {
    const vx = rx - 0.02 + k * 0.01;
    put(B.gloss, cyl(0.0032, 0.004, 8), [vx, FL + 0.074, rz], null, [PAL.orange, PAL.red, col('#3D7FB0'), PAL.orange, col('#4E8A4E')][k]);
    if (k !== 2) put(B.cglass, cyl(0.0028, 0.022, 8), [vx, FL + 0.052, rz], null, [1, 1, 1]);
  }
  anim.rack = [rx, FL + 0.078, rz];
  // arm link meshes (local frames; see the update for the joint chain)
  const tb = new Batch();
  tb.add(cyl(0.031, 0.02, 28, 0.003), null, PAL.charcoal);
  tb.add(rbox(0.05, 0.05, 0.056, 0.008, 2), T([0, 0.045, 0]), PAL.orange);
  for (const s of [-1, 1]) tb.add(cyl(0.019, 0.01, 22, 0.002), M4.multiply(T([0, ARM_H1, s * 0.028]), M4.rotX(s * Math.PI / 2)), PAL.charcoal);
  stencil(tb, '1', [0.0252, 0.06, -0.006], [0, 0, -1], [0, 1, 0], 0.003, PAL.charcoal);
  const ub = new Batch();
  ub.add(rbox(ARM_L1 + 0.03, 0.028, 0.024, 0.009, 2), T([ARM_L1 / 2, 0, 0]), PAL.orange);
  ub.add(cyl(0.02, 0.036, 26, 0.003), M4.multiply(T([0, 0, -0.018]), M4.rotX(Math.PI / 2)), PAL.charcoal);
  ub.add(cyl(0.015, 0.03, 22, 0.003), M4.multiply(T([ARM_L1, 0, -0.015]), M4.rotX(Math.PI / 2)), PAL.charcoal);
  ub.add(sbox(ARM_L1 * 0.5, 0.0045, 0.0245), T([ARM_L1 * 0.5, 0, 0]), PAL.cream);
  cable(ub, [[0.01, 0.017, 0.006], [ARM_L1 * 0.5, 0.024, 0.008], [ARM_L1 - 0.01, 0.017, 0.006]], 0.0028, PAL.black, 0.004, 6);
  const fb = new Batch();
  fb.add(rbox(ARM_L2 + 0.016, 0.019, 0.018, 0.007, 2), T([ARM_L2 / 2, 0, 0]), PAL.cream);
  fb.add(rbox(0.03, 0.0195, 0.0185, 0.006, 2), T([ARM_L2 - 0.012, 0, 0]), PAL.orange);
  fb.add(cyl(0.011, 0.024, 18, 0.002), M4.multiply(T([ARM_L2, 0, -0.012]), M4.rotX(Math.PI / 2)), PAL.charcoal);
  const wb = new Batch();
  wb.add(cyl(0.008, 0.02, 16, 0.002), M4.rotZ(-Math.PI / 2), PAL.charcoal);
  wb.add(rbox(0.012, 0.03, 0.026, 0.003, 2), T([0.024, 0, 0]), PAL.greyCase);
  const gb = new Batch();
  gb.add(rbox(0.02, 0.005, 0.004, 0.0012, 2), T([0.01, 0, 0]), PAL.alu);
  gb.add(sbox(0.006, 0.0055, 0.0044), T([0.017, 0, 0]), PAL.black);
  anim.arm = { turret: tb.mesh(), upper: ub.mesh(), fore: fb.mesh(), wrist: wb.mesh(), finger: gb.mesh() };
}

// ───────────────────────────── island bench ─────────────────────────────
function buildBench(B, R) {
  const x0 = -0.72, x1 = -0.26, zc = -0.105, D = 0.09, H = 0.075, xm = (x0 + x1) / 2, fz = zc + D / 2;
  put(B.paint, rbox(x1 - x0 - 0.01, H - 0.016, D - 0.012, 0.003, 2), [xm, FL + 0.008 + (H - 0.016) / 2, zc], null, PAL.beige);
  put(B.dark, sbox(x1 - x0 - 0.02, 0.008, D - 0.02), [xm, FL + 0.004, zc], null, PAL.charcoal);
  put(B.paint, rbox(x1 - x0, 0.007, D, 0.002, 2), [xm, FL + H - 0.0035, zc], null, col('#575B5F'));
  for (let k = 0; k < 4; k++) {
    const dx = x0 + 0.06 + k * 0.113;
    put(B.paint, rbox(0.1, 0.05, 0.004, 0.0015, 2), [dx, FL + 0.036, fz - 0.004], null, k % 2 ? PAL.cream : mul3(PAL.cream, 0.96));
    put(B.metal, rbox(0.04, 0.004, 0.006, 0.0015, 2), [dx, FL + 0.05, fz], null, PAL.alu);
    stencil(B.paint, '' + (k + 1), [dx + 0.035, FL + 0.058, fz - 0.0015], [1, 0, 0], [0, 1, 0], 0.0018, PAL.charcoal);
  }
  const ty = FL + H;
  // oscilloscope (green), signal generator (amber digits), counter
  const ox = -0.655;
  put(B.paint, rbox(0.08, 0.05, 0.06, 0.004, 2), [ox, ty + 0.025, zc - 0.005], null, PAL.beige);
  put(B.paint, rbox(0.082, 0.006, 0.062, 0.002, 2), [ox, ty + 0.051, zc - 0.005], null, PAL.greyCase);
  const OM = T([ox, ty, zc + 0.025]);
  putM(B.dark, sbox(0.038, 0.032, 0.002), M4.multiply(OM, T([-0.016, 0.026, 0])), PAL.black);
  screen(B.crt, OM, -0.016, 0.026, 0.0016, 0.034, 0.028, 3, PAL.green, 0.0016);
  for (let i = 0; i < 2; i++) for (let j = 0; j < 3; j++) put(B.dark, cyl(0.0032, 0.004, 10), [ox + 0.014 + i * 0.012, ty + 0.014 + j * 0.011, zc + 0.025], [Math.PI / 2, 0, 0], PAL.charcoal);
  for (let k = 0; k < 3; k++) put(B.metal, cyl(0.0025, 0.004, 8), [ox - 0.03 + k * 0.012, ty + 0.006, zc + 0.025], [Math.PI / 2, 0, 0], PAL.alu);
  const gx = -0.565;
  put(B.paint, rbox(0.065, 0.03, 0.05, 0.003, 2), [gx, ty + 0.015, zc - 0.005], null, PAL.greyCase);
  put(B.dark, sbox(0.04, 0.01, 0.002), [gx - 0.008, ty + 0.021, zc + 0.0205], null, PAL.black);
  for (let k = 0; k < 6; k++) lamp(B.led, [gx - 0.024 + k * 0.0064, ty + 0.021, zc + 0.0216], [1, 0, 0], [0, 1, 0], 0.0042, col('#FF5A28'), 1, R());
  for (let k = 0; k < 2; k++) put(B.dark, cyl(0.0042, 0.005, 12), [gx + 0.02, ty + 0.009 + k * 0.0, zc + 0.02], [Math.PI / 2, 0, 0], PAL.charcoal);
  cable(B.dark, [[ox + 0.03, ty + 0.01, zc + 0.026], [ox + 0.05, ty + 0.003, zc + 0.04], [gx - 0.02, ty + 0.002, zc + 0.04], [gx - 0.02, ty + 0.01, zc + 0.022]], 0.0012, col('#C23B22'));
  // microscope
  const mx = -0.48, mz = zc - 0.005;
  put(B.paint, rbox(0.03, 0.008, 0.04, 0.003, 2), [mx, ty + 0.004, mz], null, PAL.cream);
  B.paint.add(E.loft([[mx, ty + 0.008, mz - 0.016], [mx, ty + 0.035, mz - 0.017], [mx, ty + 0.055, mz - 0.008]], { radius: 0.005, radialSegments: 10, segments: 12 }), null, PAL.cream);
  put(B.dark, rbox(0.022, 0.003, 0.022, 0.001, 2), [mx, ty + 0.024, mz + 0.002], null, PAL.charcoal);
  rod(B.dark, [mx, ty + 0.03, mz + 0.002], [mx, ty + 0.062, mz - 0.006], 0.0045, PAL.black, 12);
  for (const s of [-1, 1]) rod(B.dark, [mx, ty + 0.06, mz - 0.006], [mx + s * 0.008, ty + 0.074, mz - 0.016], 0.0025, PAL.black, 8);
  put(B.metal, cyl(0.004, 0.006, 10), [mx, ty + 0.03, mz + 0.002], [Math.PI, 0, 0], PAL.alu);
  // glassware: beakers with liquid, an erlenmeyer flask, test tubes in a rack
  const glass = (key, prof, x, z, liquid, lh) => {
    B.glassware.add(lathe(key, prof, 24), T([x, ty, z]), [1, 1, 1]);
    if (liquid) B.paint.add(lathe(key + 'L', [[0, 0.0015], [prof[1][0] - 0.0012, 0.0015], [prof[1][0] - 0.0012, lh], [0, lh]], 20), T([x, ty, z]), liquid);
  };
  const beaker = (r, h) => [[0, 0], [r, 0], [r, h], [r + 0.0008, h + 0.001], [r - 0.0008, h], [r - 0.0008, 0.0012], [0, 0.0012]];
  glass('bk1', beaker(0.011, 0.03), -0.41, zc + 0.01, PAL.orange, 0.018);
  glass('bk2', beaker(0.008, 0.022), -0.385, zc - 0.015, col('#5FB06A'), 0.012);
  glass('fl1', [[0, 0], [0.014, 0], [0.014, 0.004], [0.006, 0.026], [0.004, 0.036], [0.0042, 0.037], [0.0032, 0.036], [0.0048, 0.026], [0.0128, 0.004], [0.0128, 0.0012], [0, 0.0012]], -0.355, zc + 0.012, null, 0);
  B.paint.add(lathe('fl1L', [[0, 0.0015], [0.0124, 0.0015], [0.0124, 0.004], [0.009, 0.012], [0, 0.012]], 20), T([-0.355, ty, zc + 0.012]), col('#4FA9D8'));
  put(B.paint, rbox(0.05, 0.016, 0.016, 0.002, 2), [-0.3, ty + 0.008, zc - 0.012], null, PAL.cream);
  for (let k = 0; k < 6; k++) {
    put(B.glassware, cyl(0.003, 0.03, 10), [-0.32 + k * 0.008, ty + 0.004, zc - 0.012], null, [1, 1, 1]);
    put(B.paint, cyl(0.0024, 0.012, 8), [-0.32 + k * 0.008, ty + 0.005, zc - 0.012], null, [PAL.orange, col('#5FB06A'), col('#4FA9D8'), PAL.red, PAL.cream, PAL.orange][k]);
  }
  // papers and a binder
  put(B.paint, sbox(0.03, 0.0015, 0.04), [-0.53, ty + 0.001, zc + 0.02], [0, 0.3, 0], col('#ECEAE2'));
  put(B.paint, rbox(0.032, 0.008, 0.042, 0.001, 1), [-0.3, ty + 0.004, zc + 0.024], [0, -0.2, 0], PAL.orange);
  // stools
  for (const sx of [-0.6, -0.42]) {
    put(B.metal, cyl(0.003, 0.05, 8), [sx, FL, 0.0], null, PAL.alu);
    put(B.metal, cyl(0.016, 0.003, 14), [sx, FL, 0.0], null, PAL.charcoal);
    put(B.gloss, cyl(0.016, 0.007, 20, 0.003), [sx, FL + 0.05, 0.0], null, PAL.orange);
  }
}

// ───────────────────────────── outside ─────────────────────────────
function buildDish(B) {
  // static pedestal on its pad; the head (turntable, yoke, reflector, feed) is an item turning about y
  const { x, z } = DISH;
  B.white.add(lathe('dped', [[0, 0], [0.075, 0], [0.075, 0], [0.075, 0.022], [0.075, 0.022], [0.045, 0.026], [0.034, 0.12], [0.04, 0.128], [0.04, 0.14], [0, 0.14]], 32),
    T([x, G + 0.008, z]), (p, n) => (p[1] < G + 0.03 ? mul3(PAL.concrete, 0.9) : p[1] > G + 0.13 ? PAL.greyCase : PAL.panel));
  put(B.paint, rbox(0.04, 0.05, 0.03, 0.003, 2), [x + 0.06, G + 0.033, z + 0.04], null, PAL.greyCase);
  hazard(B.paint, [x + 0.039, G + 0.012, z + 0.0255], [1, 0, 0], [0, 1, 0], 0.042, 0.01, 0.01, PAL.hazY, PAL.hazK, [0, 0, 1]);
  const H = new Batch();
  H.add(cyl(0.045, 0.014, 32, 0.003), null, PAL.greyCase);
  for (const s of [-1, 1]) H.add(rbox(0.03, 0.075, 0.012, 0.003, 2), T([0, 0.05, s * 0.05]), PAL.panel);
  H.add(cyl(0.01, 0.11, 16), M4.multiply(T([0, 0.08, -0.055]), M4.rotX(Math.PI / 2)), PAL.charcoal);
  // reflector assembly, tilted to an elevation of ~40° looking along +x
  const el = 0.7, f = 0.1, Rr = 0.17;
  const A = M4.multiply(T([0, 0.08, 0]), M4.rotZ(-(Math.PI / 2 - el)));
  const prof = [];
  for (let k = 0; k <= 12; k++) { const r = Rr * k / 12; prof.push([r, r * r / (4 * f) - 0.006]); }
  prof.push([Rr + 0.003, Rr * Rr / (4 * f) - 0.002]);
  for (let k = 12; k >= 0; k--) { const r = Rr * k / 12; prof.push([r, r * r / (4 * f)]); }
  const dish = E.lathe(prof, { segments: 72 });
  H.add(dish, M4.multiply(A, T([0, 0.03, 0])), (p, n, i) => {
    const r = prof[i % prof.length][0], a = Math.floor(i / prof.length) / 72 * Math.PI * 2;
    const seam = Math.abs(((a * 12 / (Math.PI * 2)) % 1) - 0.5) > 0.46 || Math.abs(r - 0.085) < 0.003 || Math.abs(r - 0.14) < 0.003;
    return seam ? mul3(PAL.panel2, 0.86) : PAL.panel;
  });
  H.add(cyl(0.028, 0.035, 24, 0.004), A, PAL.greyCase);
  // back ribs, feed struts, feed horn with an orange cap, counterweight
  const ptA = (p) => M4.transformPoint(A, p);
  for (let k = 0; k < 8; k++) {
    const a = k / 8 * Math.PI * 2, r = Rr * 0.92, yy = r * r / (4 * f) + 0.024;
    rod(H, ptA([0, 0.02, 0]), ptA([Math.cos(a) * r, yy, Math.sin(a) * r]), 0.0022, PAL.alu, 5);
  }
  const focus = ptA([0, 0.03 + f, 0]);
  for (let k = 0; k < 4; k++) { const a = k / 4 * Math.PI * 2 + Math.PI / 4; rod(H, ptA([Math.cos(a) * Rr * 0.95, 0.03 + Rr * Rr * 0.9 / (4 * f), Math.sin(a) * Rr * 0.95]), focus, 0.0018, PAL.alu, 5); }
  const hornM = M4.multiply(A, T([0, 0.03 + f - 0.02, 0]));
  H.add(lathe('horn', [[0, 0], [0.012, 0], [0.012, 0], [0.009, 0.02], [0.012, 0.03], [0.0, 0.03]], 18), hornM, PAL.cream);
  H.add(cyl(0.0125, 0.006, 18), M4.multiply(hornM, T([0, 0.03, 0])), PAL.orange);
  H.add(rbox(0.05, 0.04, 0.05, 0.005, 2), M4.multiply(A, T([0, -0.02, 0])), PAL.greyCase);
  return H.mesh();
}

function buildYard(B, R) {
  // ── cryogenic tanks on legs ──
  const tanks = [[0.44, -0.37, '03'], [0.64, -0.37, '04']];
  for (const [x, z, num] of tanks) {
    const r = 0.072, y0 = G + 0.06, h = 0.26, prof = [[0, y0 - 0.03]];
    for (let k = 1; k <= 6; k++) { const a = (k / 6) * Math.PI / 2; prof.push([Math.sin(a) * r, y0 - Math.cos(a) * 0.03]); }
    prof.push([r, y0 + h]);
    for (let k = 1; k <= 6; k++) { const a = (k / 6) * Math.PI / 2; prof.push([Math.cos(a) * r, y0 + h + Math.sin(a) * 0.034]); }
    B.white.add(E.lathe(prof, { segments: 48 }), T([x, 0, z]), (p) => {
      const yy = p[1];
      if (yy > y0 + 0.17 && yy < y0 + 0.19) return PAL.orange;
      if (yy > y0 + 0.193 && yy < y0 + 0.199) return PAL.red;
      return yy < y0 ? mul3(PAL.greyCase, 0.95) : mul3(PAL.panel, 0.98 + 0.02 * NZ.value2(p[0] * 40, yy * 40));
    });
    for (let k = 0; k < 4; k++) {
      const a = k / 4 * Math.PI * 2 + Math.PI / 4;
      rod(B.metal, [x + Math.cos(a) * 0.05, G + 0.004, z + Math.sin(a) * 0.05], [x + Math.cos(a) * 0.058, y0 + 0.01, z + Math.sin(a) * 0.058], 0.0045, PAL.steel, 8);
      put(B.metal, rbox(0.016, 0.004, 0.016, 0.001, 1), [x + Math.cos(a) * 0.05, G + 0.002, z + Math.sin(a) * 0.05], null, PAL.steel);
    }
    stencil(B.paint, 'h' + num, [x - 0.026, y0 + 0.155, z + r + 0.0012], [1, 0, 0], [0, 1, 0], 0.0042, PAL.charcoal);
    // top valve tree, relief valve, gauge
    put(B.metal, cyl(0.006, 0.03, 10), [x, y0 + h + 0.03, z], null, PAL.alu);
    put(B.metal, cyl(0.012, 0.004, 14), [x, y0 + h + 0.05, z], null, PAL.steel);
    wheel(B, [x, y0 + h + 0.056, z], [0, 1, 0], 0.012);
    put(B.paint, cyl(0.008, 0.004, 16), [x + 0.02, y0 + 0.05, z + r - 0.002], [Math.PI / 2, 0, 0], PAL.cream);
    // ladder up the side
    for (const s of [-1, 1]) rod(B.metal, [x + r + 0.012, G + 0.01, z + s * 0.012], [x + r + 0.012, y0 + h + 0.02, z + s * 0.012], 0.0013, PAL.steel, 5);
    for (let y = G + 0.03; y < y0 + h + 0.01; y += 0.02) rod(B.metal, [x + r + 0.012, y, z - 0.012], [x + r + 0.012, y, z + 0.012], 0.0009, PAL.steel, 4);
    // riser to the pipe rack
    cable(B.metal, [[x, y0 + h + 0.03, z + 0.01], [x, y0 + h + 0.05, z + 0.06], [x, G + 0.2, z + 0.15], [x, G + 0.168, -0.175]], 0.0065, PAL.panel, 0, 10, 24);
  }
  // ── cooling tower (hyperboloid shell on a ring of legs) ──
  const cp = [], { x: kx, z: kz } = COOL;
  const rOf = (y) => 0.068 * Math.sqrt(1 + ((y - 0.24) / 0.1) ** 2);
  for (let k = 0; k <= 12; k++) { const y = 0.05 + k * (0.27 / 12); cp.push([rOf(y), G + y]); }
  const top = cp[cp.length - 1];
  cp.push([top[0] - 0.006, top[1] + 0.002]);
  for (let k = 12; k >= 0; k--) { const y = 0.05 + k * (0.27 / 12); cp.push([rOf(y) - 0.006, G + y]); }
  B.conc.add(E.lathe(cp, { segments: 56 }), T([kx, 0, kz]), (p, n) => {
    const streak = 0.9 + 0.1 * NZ.value2(Math.atan2(p[2] - kz, p[0] - kx) * 18, p[1] * 3);
    return mul3(PAL.concrete, (n[1] > 0.6 ? 0.8 : 1) * streak * (0.85 + 0.15 * cl((p[1] - G) / 0.3)));
  });
  for (let k = 0; k < 18; k++) {
    const a = k / 18 * Math.PI * 2, a2 = a + 0.35, r0 = rOf(0.05) - 0.003;
    rod(B.conc, [kx + Math.cos(a) * (r0 + 0.006), G + 0.004, kz + Math.sin(a) * (r0 + 0.006)], [kx + Math.cos(a2) * r0, G + 0.052, kz + Math.sin(a2) * r0], 0.0032, mul3(PAL.concrete, 0.85), 5);
  }
  put(B.conc, lathe('basin', [[0.12, 0], [0.126, 0], [0.126, 0.012], [0.118, 0.012], [0.118, 0.002], [0, 0.002]], 48), [kx, G, kz], null, mul3(PAL.concrete, 0.82));
  put(B.paint, cyl(0.114, 0.003, 40), [kx, G + 0.005, kz], null, col('#3B5560'));
  stencil(B.paint, 'k-1', [kx - 0.03, G + 0.28, kz + rOf(0.28) + 0.0018], [1, 0, 0], [0, 1, 0], 0.0045, mul3(PAL.charcoal, 1.2));
  cable(B.metal, [[kx - 0.1, G + 0.03, kz + 0.05], [kx - 0.16, G + 0.06, kz + 0.1], [kx - 0.16, G + 0.16, kz + 0.155]], 0.0075, PAL.orange, 0, 10, 20);
  // ── pipe rack along the yard into the hall ──
  const rz = -0.175, ry = G + 0.168;
  for (const x of [0.29, 0.54, 0.78]) {
    rod(B.metal, [x, G, rz], [x, ry + 0.01, rz], 0.004, PAL.steel, 8);
    put(B.metal, sbox(0.008, 0.006, 0.06), [x, ry - 0.004, rz], null, PAL.steel);
    put(B.conc, rbox(0.02, 0.01, 0.02, 0.002, 1), [x, G + 0.003, rz], null, PAL.slab);
  }
  const pipes = [[-0.018, 0.0085, PAL.panel], [0.0, 0.0065, PAL.orange], [0.018, 0.0055, PAL.greyCase]];
  for (const [o, r, c] of pipes) {
    cable(B.metal, [[0.8, ry + r, rz + o], [0.5, ry + r, rz + o], [0.25, ry + r, rz + o], [HALL.x1 + 0.006, ry + r - 0.01, rz + o]], r, c, 0, 10, 30);
    put(B.metal, cyl(r + 0.004, 0.006, 14), [HALL.x1 + 0.003, ry + r - 0.01, rz + o], [0, 0, Math.PI / 2], PAL.steel);
  }
  for (const x of [0.36, 0.7]) wheel(B, [x, ry + 0.02, rz], [0, 1, 0], 0.01);
  // ── fence with a gate and a barbed top along the yard front ──
  const fz = 0.212, fx0 = 0.25, fx1 = 1.1, fh = 0.12;
  for (let x = fx0; x <= fx1 + 1e-3; x += 0.106) {
    rod(B.metal, [x, G, fz], [x, G + fh + 0.02, fz], 0.0028, PAL.alu, 8);
    rod(B.metal, [x, G + fh + 0.02, fz], [x, G + fh + 0.04, fz - 0.02], 0.0016, PAL.alu, 5);
  }
  rod(B.metal, [fx0, G + fh, fz], [fx1, G + fh, fz], 0.0018, PAL.alu, 6);
  rod(B.metal, [fx0, G + 0.008, fz], [fx1, G + 0.008, fz], 0.0012, PAL.alu, 5);
  for (let k = 0; k < 3; k++) rod(B.metal, [fx0, G + fh + 0.024 + k * 0.008, fz - 0.004 - k * 0.008], [fx1, G + fh + 0.024 + k * 0.008, fz - 0.004 - k * 0.008], 0.0006, PAL.steel, 3);
  const sp = 0.016, wv = 0.0011;
  for (let s = -fh; s < fx1 - fx0; s += sp) for (const dir of [1, -1]) {
    const xa = fx0 + s, xb = xa + fh;
    const p0 = dir > 0 ? [xa, G + 0.008] : [xb, G + 0.008], p1 = dir > 0 ? [xb, G + fh] : [xa, G + fh];
    let a = p0, b = p1;
    const clipX = (q, r, X) => [X, q[1] + (r[1] - q[1]) * (X - q[0]) / (r[0] - q[0])];
    if (Math.min(a[0], b[0]) > fx1 || Math.max(a[0], b[0]) < fx0) continue;
    if (a[0] < fx0) a = clipX(a, b, fx0); if (b[0] < fx0) b = clipX(a, b, fx0);
    if (a[0] > fx1) a = clipX(a, b, fx1); if (b[0] > fx1) b = clipX(a, b, fx1);
    const d = V.norm([b[0] - a[0], b[1] - a[1], 0]), w = [-d[1] * wv, d[0] * wv, 0];
    const A3 = [a[0], a[1], fz], B3 = [b[0], b[1], fz];
    B.fence.poly([V.sub(A3, w), V.add(A3, w), V.add(B3, w), V.sub(B3, w)], [0, 0, 1], mul3(PAL.alu, 0.85));
  }
  // warning sign on the fence (hazard triangle + glyphs)
  put(B.paint, sbox(0.07, 0.045, 0.002), [0.62, G + 0.07, fz + 0.003], null, PAL.panel);
  B.paint.poly([[0.598, G + 0.055, fz + 0.0045], [0.622, G + 0.055, fz + 0.0045], [0.61, G + 0.078, fz + 0.0045]], [0, 0, 1], PAL.hazY);
  stencil(B.paint, 'kf', [0.627, G + 0.076, fz + 0.0045], [1, 0, 0], [0, 1, 0], 0.003, PAL.charcoal);
  hazard(B.paint, [0.585, G + 0.0485, fz + 0.0042], [1, 0, 0], [0, 1, 0], 0.07, 0.0045, 0.008, PAL.hazY, PAL.hazK, [0, 0, 1]);
  // ── bollards along the lot, cones by the pad, lamp posts ──
  for (let x = 0.06; x < 1.06; x += 0.165) {
    put(B.gloss, cyl(0.008, 0.04, 14, 0.003), [x, G, 0.33], null, (p) => (Math.floor((p[1] - G) / 0.008) % 2 ? PAL.hazK : PAL.hazY));
  }
  for (const [x, z] of [[-0.86, 0.38], [-0.18, 0.38], [-0.86, 0.92], [-0.2, 0.93]]) {
    put(B.gloss, lathe('cone', [[0, 0], [0.016, 0], [0.016, 0.003], [0.009, 0.004], [0.002, 0.04], [0, 0.041]], 16), [x, G + 0.006, z], null, (p) => {
      const h = p[1] - G - 0.006; return h > 0.016 && h < 0.024 ? PAL.panel : h < 0.0035 ? PAL.charcoal : PAL.orange;
    });
  }
  for (const [x, z, yaw] of [[-0.06, 0.31, 0.2], [1.04, 0.3, 2.4], [-0.98, 0.96, -0.6]]) lampPost(B, x, z, yaw);
  // ── ground equipment box by the pad (umbilical to the probe) ──
  put(B.paint, rbox(0.06, 0.05, 0.04, 0.003, 2), [-0.86, G + 0.031, 0.48], null, PAL.beige);
  hazard(B.paint, [-0.89, G + 0.042, 0.5005], [1, 0, 0], [0, 1, 0], 0.06, 0.008, 0.01, PAL.hazY, PAL.hazK, [0, 0, 1]);
  lamp(B.led, [-0.84, G + 0.03, 0.5008], [1, 0, 0], [0, 1, 0], 0.005, PAL.green, 2, 0.2, true);
  cable(B.dark, [[-0.84, G + 0.01, 0.5], [-0.78, G + 0.008, 0.55], [-0.62, G + 0.022, 0.56], [PAD.x + 0.12, G + 0.03, PAD.z - 0.12]], 0.003, PAL.charcoal);
  // shrubs on the lawns
  for (const [x, z, s] of [[-1.02, 0.6, 1], [-1.0, 0.75, 0.8], [1.08, 0.6, 0.9], [0.7, -1.02, 0.8], [1.04, -0.55, 0.9], [-0.98, 0.33, 0.7]]) {
    if (zoneOf(x, z) !== 'grass' || rrSdf(x, z, 1.15, 1.15, 0.24) > -0.05) continue;
    const m = E.icosphere({ radius: 0.04 * s, detail: 2, displace: (u) => 0.18 * NZ.simplex3(u[0] * 3 + x * 9, u[1] * 3, u[2] * 3 + z * 9) });
    put(B.leaf, m, [x, G + 0.02 * s, z], null, (p, n) => mul3(mix3(PAL.grass, PAL.grass2, cl(0.5 + n[1] * 0.5)), 0.75 + 0.25 * NZ.value2(p[0] * 200, p[2] * 200)));
  }
}
/** A hand wheel valve (torus + spokes). */
function wheel(B, p, axis, r) {
  const x = V.norm(V.cross(Math.abs(axis[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], axis)), z = V.cross(axis, x);
  const pts = [];
  for (let k = 0; k < 20; k++) { const a = k / 20 * Math.PI * 2; pts.push(V.add(p, V.add(V.scale(x, Math.cos(a) * r), V.scale(z, Math.sin(a) * r)))); }
  B.gloss.add(E.loft(pts, { radius: r * 0.16, radialSegments: 6, segments: 28, closed: true }), null, PAL.red);
  for (let k = 0; k < 3; k++) { const a = k / 3 * Math.PI * 2; rod(B.gloss, p, V.add(p, V.add(V.scale(x, Math.cos(a) * r), V.scale(z, Math.sin(a) * r))), r * 0.1, PAL.red, 4); }
}
function lampPost(B, x, z, yaw) {
  B.metal.add(lathe('pole', [[0, 0], [0.008, 0], [0.008, 0.01], [0.005, 0.012], [0.0032, 0.3], [0, 0.302]], 12), T([x, G, z]), PAL.greyCase);
  const M = T([x, G + 0.296, z], [0, yaw, 0]);
  putM(B.metal, rbox(0.06, 0.006, 0.008, 0.002, 2), M4.multiply(M, T([0.028, 0, 0])), PAL.greyCase);
  putM(B.paint, rbox(0.036, 0.01, 0.022, 0.003, 2), M4.multiply(M, T([0.06, -0.002, 0])), PAL.panel);
  putM(B.dark, sbox(0.03, 0.002, 0.016), M4.multiply(M, T([0.06, -0.0075, 0])), col('#BFB8A2'));
}

// the rover's body and wheels, plus the probe on its stand (rover mast head is an item)
function buildPadKit(B, R, anim) {
  const ox = PAD.x - 0.03, oz = PAD.z + 0.02, py = G + 0.02, yaw = 0.45;
  const M = T([ox, py, oz], [0, yaw, 0]);
  const at = (p, r) => M4.multiply(M, T(p, r || [0, 0, 0]));
  const pt = (p) => M4.transformPoint(M, p);
  // body: white box with gold-foil underside and a dark solar deck
  putM(B.paint, rbox(0.13, 0.034, 0.088, 0.004, 2), at([0, 0.062, 0]), PAL.panel);
  putM(B.paint, rbox(0.124, 0.008, 0.082, 0.002, 2), at([0, 0.043, 0]), PAL.foil);
  putM(B.dark, rbox(0.12, 0.003, 0.1, 0.001, 1), at([0.0, 0.081, 0]), col('#1F2E46'));
  for (let i = 1; i < 6; i++) putM(B.paint, sbox(0.0009, 0.0006, 0.1), at([-0.06 + i * 0.02, 0.0828, 0]), mul3(PAL.alu, 0.7));
  for (let i = 1; i < 4; i++) putM(B.paint, sbox(0.12, 0.0006, 0.0009), at([0, 0.0828, -0.05 + i * 0.025]), mul3(PAL.alu, 0.7));
  putM(B.paint, sbox(0.132, 0.006, 0.002), at([0, 0.07, 0.0445]), PAL.orange);
  stencil(B.paint, 'r-2', pt([-0.05, 0.062, 0.0448]), V.norm(V.sub(pt([1, 0, 0]), pt([0, 0, 0]))), [0, 1, 0], 0.0028, PAL.charcoal);
  // RTG-like finned cylinder at the back
  B.metal.add(cyl(0.012, 0.04, 16), M4.multiply(at([-0.075, 0.07, -0.02]), M4.rotZ(Math.PI / 2 - 0.5)), PAL.greyCase);
  for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI * 2; B.metal.add(sbox(0.004, 0.04, 0.0015), M4.multiply(at([-0.085, 0.078, -0.02]), M4.multiply(M4.rotZ(Math.PI / 2 - 0.5 - Math.PI / 2), M4.multiply(M4.rotX(a), T([0, 0, 0.016])))), PAL.alu); }
  // rocker-bogie and six wheels with grousers
  const wheelP = [[0.055, 0.022, 0.06], [0.0, 0.022, 0.062], [-0.055, 0.022, 0.06]];
  for (const s of [-1, 1]) {
    const piv = [0.01, 0.055, s * 0.05];
    for (const w of wheelP) {
      const c = [w[0], w[1], s * w[2]];
      rod(B.metal, pt(piv), pt([c[0], c[1] + 0.012, c[2]]), 0.0024, PAL.alu, 6);
      rod(B.metal, pt([c[0], c[1] + 0.012, c[2]]), pt([c[0], c[1], c[2]]), 0.002, PAL.alu, 6);
      const WM = M4.multiply(at(c), M4.rotX(Math.PI / 2));
      B.metal.add(lathe('rwheel', [[0, -0.009], [0.012, -0.009], [0.021, -0.008], [0.021, 0.008], [0.012, 0.009], [0, 0.009]], 24), WM, mul3(PAL.alu, 0.9));
      for (let g = 0; g < 14; g++) { const a = g / 14 * Math.PI * 2; B.metal.add(sbox(0.0025, 0.0025, 0.017), M4.multiply(WM, T([Math.cos(a) * 0.0215, Math.sin(a) * 0.0215, 0], [0, 0, a])), PAL.steel); }
      B.dark.add(cyl(0.006, 0.02, 12), M4.multiply(WM, T([0, -0.01, 0])), PAL.charcoal);
    }
  }
  // high-gain dish and a whip antenna on the deck, the mast post (head is animated)
  const hg = lathe('hga', [[0, 0.0], [0.016, 0.004], [0.022, 0.008], [0.023, 0.009], [0.021, 0.008], [0.015, 0.0045], [0, 0.0015]], 20);
  B.paint.add(hg, at([-0.03, 0.105, 0.03], [0.6, 0, 0.5]), PAL.panel);
  rod(B.metal, pt([-0.03, 0.084, 0.03]), pt([-0.03, 0.104, 0.03]), 0.0018, PAL.alu, 6);
  rod(B.metal, pt([-0.05, 0.084, -0.035]), pt([-0.05, 0.18, -0.035]), 0.0007, PAL.alu, 4);
  rod(B.metal, pt([0.045, 0.084, -0.025]), pt([0.045, 0.16, -0.025]), 0.0028, PAL.panel, 8);
  anim.mast = { pos: pt([0.045, 0.16, -0.025]), yaw };
  const hb = new Batch();
  hb.add(rbox(0.03, 0.016, 0.022, 0.003, 2), T([0, 0.008, 0]), PAL.panel);
  for (const s of [-1, 1]) {
    hb.add(cyl(0.004, 0.006, 12), M4.multiply(T([0.015, 0.009, s * 0.006]), M4.rotZ(-Math.PI / 2)), PAL.black);
    hb.add(cyl(0.0025, 0.0005, 10), M4.multiply(T([0.0212, 0.009, s * 0.006]), M4.rotZ(-Math.PI / 2)), col('#2E4A6A'));
  }
  hb.add(sbox(0.012, 0.004, 0.004), T([-0.006, 0.018, 0]), PAL.orange);
  anim.mast.mesh = hb.mesh();
  // probe on its stand: gold-foil faceted sphere, whips, two solar wings, umbilical connector
  const qx = PAD.x + 0.17, qz = PAD.z - 0.13, qy = py;
  for (let k = 0; k < 3; k++) { const a = k / 3 * Math.PI * 2 + 0.3; rod(B.metal, [qx + Math.cos(a) * 0.04, qy, qz + Math.sin(a) * 0.04], [qx, qy + 0.07, qz], 0.0022, PAL.greyCase, 6); }
  put(B.metal, cyl(0.016, 0.01, 18, 0.002), [qx, qy + 0.068, qz], null, PAL.charcoal);
  const ball = E.icosphere({ radius: 0.034, detail: 2, flat: true });
  put(B.metal, ball, [qx, qy + 0.11, qz], null, (p, n) => mul3(PAL.foil, 0.75 + 0.45 * NZ.value3(n[0] * 6 + 1, n[1] * 6, n[2] * 6)));
  put(B.paint, cyl(0.012, 0.012, 16), [qx, qy + 0.138, qz], null, PAL.panel);
  for (let k = 0; k < 3; k++) { const a = k / 3 * Math.PI * 2; rod(B.metal, [qx + Math.cos(a) * 0.02, qy + 0.13, qz + Math.sin(a) * 0.02], [qx + Math.cos(a) * 0.07, qy + 0.2, qz + Math.sin(a) * 0.07], 0.0008, PAL.alu, 4); }
  for (const s of [-1, 1]) {
    rod(B.metal, [qx + s * 0.032, qy + 0.11, qz], [qx + s * 0.05, qy + 0.11, qz], 0.0015, PAL.alu, 5);
    put(B.dark, sbox(0.05, 0.002, 0.034), [qx + s * 0.076, qy + 0.11, qz], [0.25 * s, 0, 0], col('#1F2E46'));
    for (let i = 1; i < 4; i++) put(B.paint, sbox(0.0008, 0.0024, 0.034), [qx + s * (0.051 + i * 0.0125), qy + 0.11, qz], [0.25 * s, 0, 0], mul3(PAL.alu, 0.7));
  }
}

/** A boxy 80s service van, nose toward +x, in local space placed at (x, z, yaw). */
function buildVan(B, R, x, z, yaw) {
  const M = T([x, G, z], [0, yaw, 0]);
  const at = (p, r) => M4.multiply(M, T(p, r || [0, 0, 0]));
  const pt = (p) => M4.transformPoint(M, p);
  const L = 0.3, W = 0.13, white = col('#EDEBE4');
  putM(B.gloss, rbox(L * 0.78, 0.115, W, 0.012, 3), at([-L * 0.11, 0.088, 0]), white);
  putM(B.gloss, rbox(L * 0.26, 0.07, W - 0.004, 0.012, 3), at([L * 0.36, 0.066, 0]), white);
  // windscreen (sloped), side windows, rear windows
  const ws = M4.multiply(at([L * 0.285, 0.118, 0]), M4.rotZ(0.62));
  putM(B.tglass, rbox(0.004, 0.052, W - 0.016, 0.002, 2), ws, [1, 1, 1]);
  for (const s of [-1, 1]) {
    putM(B.tglass, sbox(0.05, 0.034, 0.003), at([L * 0.2, 0.118, s * (W / 2 + 0.0004)]), [1, 1, 1]);
    putM(B.tglass, sbox(0.07, 0.03, 0.003), at([-0.02, 0.12, s * (W / 2 + 0.0004)]), [1, 1, 1]);
    // accent stripes: orange band with a red pinstripe, door seams
    putM(B.paint, sbox(L * 0.98, 0.012, 0.002), at([0.002, 0.074, s * (W / 2 + 0.0011)]), PAL.orange);
    putM(B.paint, sbox(L * 0.98, 0.004, 0.002), at([0.002, 0.063, s * (W / 2 + 0.0011)]), PAL.red);
    for (const sx of [0.12, -0.035, -0.12]) putM(B.dark, sbox(0.0012, 0.08, 0.0015), at([sx, 0.088, s * (W / 2 + 0.0012)]), mul3(PAL.charcoal, 1.6));
    putM(B.metal, rbox(0.014, 0.003, 0.004, 0.001, 1), at([0.09, 0.098, s * (W / 2 + 0.002)]), PAL.alu);
  }
  stencil(B.paint, 'a-07', pt([-0.11, 0.105, W / 2 + 0.0013]), V.norm(V.sub(pt([1, 0, 0]), pt([0, 0, 0]))), [0, 1, 0], 0.0042, PAL.charcoal);
  // emblem: ring and bar on the side panel (abstract)
  const ec = pt([-0.135, 0.06, W / 2 + 0.0013]), ex = V.norm(V.sub(pt([1, 0, 0]), pt([0, 0, 0])));
  for (let k = 0; k < 16; k++) {
    const a0 = k / 16 * Math.PI * 2, a1 = (k + 1) / 16 * Math.PI * 2, P = (r, a) => V.add(ec, V.add(V.scale(ex, Math.cos(a) * r), [0, Math.sin(a) * r, 0]));
    B.paint.poly([P(0.009, a0), P(0.009, a1), P(0.012, a1), P(0.012, a0)], V.cross(ex, [0, 1, 0]), PAL.red);
  }
  // front: grille, square headlights, bumpers; rear bumper; roof: light bar, rack, antenna
  putM(B.dark, sbox(0.003, 0.03, 0.08), at([L / 2 + 0.002, 0.06, 0]), PAL.charcoal);
  for (let k = 0; k < 5; k++) putM(B.metal, sbox(0.0035, 0.002, 0.078), at([L / 2 + 0.0025, 0.05 + k * 0.005, 0]), PAL.alu);
  for (const s of [-1, 1]) {
    putM(B.metal, sbox(0.003, 0.018, 0.02), at([L / 2 + 0.002, 0.064, s * 0.052]), PAL.alu);
    putM(B.paint, sbox(0.0035, 0.008, 0.012), at([L / 2 + 0.003, 0.064, s * 0.052]), col('#F2EFE0'));
    putM(B.paint, sbox(0.003, 0.006, 0.01), at([-L / 2 - 0.001, 0.075, s * 0.05]), PAL.red);
  }
  putM(B.metal, rbox(0.012, 0.012, W + 0.008, 0.003, 2), at([L / 2 + 0.006, 0.032, 0]), PAL.charcoal);
  putM(B.metal, rbox(0.012, 0.012, W + 0.004, 0.003, 2), at([-L / 2 - 0.004, 0.032, 0]), PAL.charcoal);
  putM(B.metal, rbox(0.016, 0.008, 0.07, 0.002, 2), at([0.07, 0.15, 0]), PAL.charcoal);
  for (const s of [-1, 1]) putM(B.paint, rbox(0.014, 0.008, 0.03, 0.002, 2), at([0.07, 0.157, s * 0.019]), PAL.amber);
  for (const s of [-1, 1]) putM(B.metal, sbox(0.17, 0.004, 0.004), at([-0.07, 0.153, s * 0.05]), PAL.alu);
  for (let k = 0; k < 5; k++) putM(B.metal, sbox(0.004, 0.004, 0.1), at([-0.15 + k * 0.04, 0.153, 0]), PAL.alu);
  putM(B.paint, rbox(0.07, 0.022, 0.06, 0.003, 2), at([-0.09, 0.166, 0]), PAL.greyCase);
  rod(B.metal, pt([-0.13, 0.15, -0.04]), pt([-0.13, 0.27, -0.04]), 0.0008, PAL.steel, 4);
  // wheels
  for (const wx of [0.1, -0.1]) for (const s of [-1, 1]) {
    const WM = M4.multiply(at([wx, 0.025, s * (W / 2 - 0.007)]), M4.rotX(Math.PI / 2));
    B.dark.add(lathe('tyre', [[0, -0.012], [0.015, -0.012], [0.023, -0.011], [0.025, -0.006], [0.025, 0.006], [0.023, 0.011], [0.015, 0.012], [0, 0.012]], 24), WM, col('#1A1A1A'));
    B.metal.add(cyl(0.013, 0.004, 18), M4.multiply(WM, T([0, s * 0.012 - (s < 0 ? 0.004 : 0), 0])), PAL.alu);
  }
}

// ───────────────────────────── shaders ─────────────────────────────
const LAB_COMMON = /* wgsl */`
struct LabU {
  a: vec4f,   // surge, alarm, screen page, power dip
  b: vec4f,   // field colour (linear), field strength
  c: vec4f,   // lamp gain, crt gain, page-change time, steam count
  d: vec4f,   // steam origin (world), time
};
@group(1) @binding(0) var<uniform> LU: LabU;
fn lh1(n: f32) -> f32 { return fract(sin(n * 12.9898 + 78.233) * 43758.5453); }
fn lh2(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453); }
struct GOut {
  @builtin(position) pos: vec4f,
  @location(0) wp: vec3f, @location(1) n: vec3f, @location(2) uv: vec2f, @location(3) col: vec3f,
};
@vertex fn vs_glow(@location(0) p: vec3f, @location(1) n: vec3f, @location(2) uv: vec2f, @location(3) col: vec3f) -> GOut {
  var o: GOut;
  o.wp = p; o.n = n; o.uv = uv; o.col = col;
  o.pos = F.viewProj * vec4f(p, 1.0);
  return o;
}
`;

const GLOW_WGSL = /* wgsl */`
// panel lamps: uv.x = seed (or chase position), uv.y = mode
@fragment fn fs_led(v: GOut) -> @location(0) vec4f {
  let t = F.camPos.w;
  let seed = v.uv.x; let mode = v.uv.y;
  var on = 1.0;
  if (mode < 0.5) { on = 0.92 + 0.08 * sin(t * 3.0 + seed * 40.0); }
  else if (mode < 1.5) { let rate = 0.8 + 3.2 * lh1(seed * 7.1); on = step(0.42, lh1(floor(t * rate + seed * 13.0) + seed * 91.7)); }
  else if (mode < 2.5) { on = pow(0.5 + 0.5 * sin(t * 2.2 + seed * 6.28), 2.0); }
  else if (mode < 3.5) { on = smoothstep(0.22, 0.0, fract(t * 0.6 - seed)); }
  else { on = 0.0; }
  let al = LU.a.y;
  if (mode > 3.5) { on = al * step(0.5, fract(t * 2.5 + seed)); }
  // surge: the panels go frantic for a moment
  on = mix(on, step(0.5, lh1(floor(t * 16.0) + seed * 31.0)), sat(LU.a.x) * step(mode, 3.5));
  on *= 1.0 - 0.75 * LU.a.w;
  let N = normalize(v.n);
  let Vd = normalize(F.camPos.xyz - v.wp);
  var s: Surf;
  s.base = v.col * 0.16 + vec3f(0.015); s.rough = 0.22; s.metal = 0.0; s.cc = 0.9; s.ccr = 0.08; s.spec = 1.0;
  var c = shadeLit(v.wp, N, Vd, s, shadowAt(v.wp, N, v.pos.xy));
  c += v.col * on * LU.c.x;
  return vec4f(fogMix(c, v.wp), 1.0);
}

// CRT faces: uv.x = screen id + u, uv.y = v; page cycles the content type
fn crtText(u: f32, v: f32, t: f32, sd: f32, fast: f32) -> f32 {
  let cols = 22.0; let rows = 11.0;
  let scroll = floor(t * (0.7 + fast * 6.0) + sd * 10.0);
  let r = floor((1.0 - v) * rows); let c = floor(u * cols);
  let line = r + scroll;
  let len = floor(4.0 + 17.0 * lh1(line * 3.1 + sd * 17.0));
  let last = r > rows - 1.5;
  let typed = select(cols, floor(fract(t * 0.9) * len), last);
  if (c >= min(len, typed)) {
    // blinking cursor at the end of the last line
    if (last && c == typed && fract(t * 1.6) < 0.5) { return 0.9; }
    return 0.0;
  }
  if (lh1(line * 7.7 + sd) < 0.12) { return 0.0; }   // blank line
  let fx = floor(fract(u * cols) * 4.0); let fy = floor(fract((1.0 - v) * rows) * 7.0) - 1.0;
  if (fx > 2.5 || fy < 0.0 || fy > 4.5) { return 0.0; }
  let ch = floor(lh1(line * 13.3 + c * 1.7 + sd * 5.0 + floor(t * fast * 8.0)) * 40.0);
  return step(0.45, lh1(ch * 17.1 + fx * 3.0 + fy * 11.0));
}
fn crtWave(u: f32, v: f32, t: f32, sd: f32) -> f32 {
  let gx = step(fract(u * 10.0), 0.04) + step(fract(v * 8.0), 0.05);
  let y1 = 0.5 + 0.28 * sin(u * 14.0 - t * 3.0 + sd * 4.0) * (0.6 + 0.4 * sin(u * 3.0 + t * 0.7));
  let y2 = 0.3 + 0.12 * sign(sin(u * 24.0 - t * 2.0));
  let w1 = exp(-pow((v - y1) / 0.028, 2.0));
  let w2 = exp(-pow((v - y2) / 0.02, 2.0)) * 0.6;
  return min(1.0, gx * 0.18 + w1 + w2);
}
fn crtRadar(u: f32, v: f32, t: f32, sd: f32) -> f32 {
  let p = vec2f(u - 0.5, v - 0.5) * vec2f(1.25, 1.0);
  let r = length(p) * 2.0;
  if (r > 0.98) { return 0.0; }
  let a = atan2(p.y, p.x);
  let sw = t * 1.3 + sd;
  let da = fract((sw - a) / 6.2831853);
  var k = exp(-da * 7.0) * 0.8;
  k += step(abs(fract(r * 4.0) - 0.5), 0.03) * 0.25 + step(abs(p.x), 0.004) * 0.2 + step(abs(p.y), 0.004) * 0.2;
  for (var i = 0; i < 5; i++) {
    let fi = f32(i) + sd * 3.0;
    let bp = vec2f(lh1(fi * 3.1) - 0.5, lh1(fi * 5.7) - 0.5) * 0.7;
    let ba = atan2(bp.y, bp.x);
    let age = fract((sw - ba) / 6.2831853);
    k += exp(-pow(length(p - bp) / 0.022, 2.0)) * exp(-age * 3.0) * 1.5;
  }
  return min(1.2, k);
}
fn crtBars(u: f32, v: f32, t: f32, sd: f32) -> f32 {
  let n = 12.0; let b = floor(u * n);
  let h = 0.15 + 0.75 * abs(sin(t * (0.6 + 0.5 * lh1(b + sd)) + b * 1.3 + sd));
  let inBar = step(fract(u * n), 0.72) * step(v, h);
  let seg = step(fract(v * 20.0), 0.75);
  let peak = step(abs(v - h - 0.03), 0.012) * step(fract(u * n), 0.72);
  return inBar * seg * 0.9 + peak + step(v, 0.02) * 0.4;
}
@fragment fn fs_crt(v: GOut) -> @location(0) vec4f {
  let t = F.camPos.w;
  let id = floor(v.uv.x); var u = fract(v.uv.x); let vv = v.uv.y;
  let sd = id * 1.618;
  let surge = sat(LU.a.x);
  // tearing glitch right after a page change and during a surge
  let since = t - LU.c.z;
  let gl = max(smoothstep(0.7, 0.0, since), surge * 0.6);
  let band = lh1(floor(vv * 26.0) + floor(t * 24.0));
  u = fract(u + (band - 0.5) * 0.25 * gl * step(0.55, band));
  let page = LU.a.z;
  let kind = i32((id + page) % 4.0);
  var k = 0.0;
  if (kind == 0) { k = crtText(u, vv, t, sd, surge); }
  else if (kind == 1) { k = crtWave(u, vv, t, sd); }
  else if (kind == 2) { k = crtRadar(u, vv, t, sd); }
  else { k = crtBars(u, vv, t, sd); }
  // snow during the glitch
  k = mix(k, lh2(floor(vec2f(u, vv) * vec2f(80.0, 64.0)) + vec2f(floor(t * 30.0))), gl * 0.5);
  // scanlines, a slow roll bar, flicker, vignette (corners of the tube)
  let scan = 0.62 + 0.38 * pow(sin(vv * 3.14159 * 34.0), 2.0);
  let roll = 1.0 + 0.22 * exp(-pow((fract(vv - t * 0.13 + sd) - 0.5) / 0.06, 2.0));
  let flick = 0.94 + 0.06 * sin(t * 47.0 + sd * 9.0) + 0.04 * (lh1(floor(t * 20.0) + sd) - 0.5);
  let q = vec2f(u, vv) * 2.0 - 1.0;
  let vig = sat(1.15 - dot(q * q, q * q) * 0.55);
  let lum = (0.07 + k) * scan * roll * flick * vig * (1.0 - 0.6 * LU.a.w) * (1.0 + surge * 0.8);
  let N = normalize(v.n);
  let Vd = normalize(F.camPos.xyz - v.wp);
  var s: Surf;
  s.base = vec3f(0.012, 0.016, 0.014); s.rough = 0.12; s.metal = 0.0; s.cc = 1.0; s.ccr = 0.05; s.spec = 1.0;
  var c = shadeLit(v.wp, N, Vd, s, shadowAt(v.wp, N, v.pos.xy));
  c += v.col * lum * LU.c.y;
  return vec4f(fogMix(c, v.wp), 1.0);
}
`;

const FX_WGSL = /* wgsl */`
// containment field: additive shell inside the glass (uv.x around, uv.y up)
@fragment fn fs_field(v: GOut, @builtin(front_facing) ff: bool) -> @location(0) vec4f {
  let t = F.camPos.w; let su = LU.a.x;
  let a = v.uv.x * 6.2831853; let h = v.uv.y;
  let Vd = normalize(F.camPos.xyz - v.wp);
  let N = normalize(v.n);
  let edge = 1.0 - abs(dot(N, Vd));
  let rise = pow(0.5 + 0.5 * sin(h * 34.0 - t * (2.4 + su * 6.0) + sin(a * 2.0 + t * 0.7) * 1.5), 6.0);
  let swirl = pow(0.5 + 0.5 * sin(a * 9.0 + h * 14.0 - t * 1.7), 10.0);
  let pulse = 0.72 + 0.28 * sin(t * 2.1) + su * 2.2;
  let ends = smoothstep(0.0, 0.16, h) * smoothstep(1.0, 0.8, h);
  var k = (0.1 + 0.55 * rise + 0.35 * swirl) * (0.3 + 1.3 * pow(edge, 1.5)) * ends * pulse;
  if (!ff) { k = k * 0.45; }
  return vec4f(LU.b.rgb * k * LU.b.w, 0.0);
}
struct SOut {
  @builtin(position) pos: vec4f,
  @location(0) q: vec2f, @location(1) a: f32, @location(2) col: vec3f,
};
// steam from the cooling tower: soft billboards rising and drifting
@vertex fn vs_steam(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> SOut {
  var cs = array<vec2f, 6>(vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, 1.0));
  let cv = cs[vi];
  let fi = f32(ii);
  let r1 = lh1(fi * 1.13 + 0.1); let r2 = lh1(fi * 2.71 + 3.3); let r3 = lh1(fi * 0.37 + 7.7); let r4 = lh1(fi * 5.19 + 1.9);
  let t = F.camPos.w;
  let T = 6.5 + 3.0 * r1;
  let ph = fract(t / T + r2);
  let spread = 0.05 * (0.4 + ph * 1.6);
  var P = LU.d.xyz + vec3f((r3 - 0.5) * spread, ph * 0.42, (r4 - 0.5) * spread) + vec3f(0.16, 0.0, -0.06) * ph * ph;
  let size = 0.028 + 0.09 * ph;
  let ang = r1 * 6.28 + t * 0.2 * (r2 - 0.5);
  let ca = cos(ang); let sa = sin(ang);
  let q = vec2f(cv.x * ca - cv.y * sa, cv.x * sa + cv.y * ca);
  let right = vec3f(F.view[0].x, F.view[1].x, F.view[2].x);
  let up = vec3f(F.view[0].y, F.view[1].y, F.view[2].y);
  let wp = P + (right * q.x + up * q.y) * size;
  var o: SOut;
  o.pos = F.viewProj * vec4f(wp, 1.0);
  o.q = cv;
  o.a = smoothstep(0.0, 0.1, ph) * pow(1.0 - ph, 1.3) * 0.55 * step(fi, LU.c.w - 0.5);
  o.col = irradiance(vec3f(0.0, 1.0, 0.0)) * 0.42 + F.sunColor.rgb * 0.1;
  return o;
}
@fragment fn fs_steam(v: SOut) -> @location(0) vec4f {
  let d = length(v.q);
  let a = smoothstep(1.0, 0.15, d) * v.a;
  return vec4f(v.col * a, a);
}
`;

// ───────────────────────────── createLab ─────────────────────────────
/**
 * Build the research-laboratory diorama into `scene`.
 * opts: seed (3), floor (true), environment (true), autoUpdate (true), steam (1; 0 = off), field (1; field glow strength),
 *       extended (false: true drops the block-only floor, cut sides and bottom cap), extend (fn(B, {anim, R}): appends
 *       more geometry to the batches before the meshes are made; used by scenes/lab-extended.js)
 * Returns { update(t, dt), onPointer(event, viewport) -> false, dispose(), items, lights, ready, dims }.
 */
export function createLab(engine, scene, opts = {}) {
  const D = LAB_DIMS, base = D.base, R = rng(opts.seed ?? 3);
  const B = {};
  for (const k of ['white', 'paint', 'metal', 'dark', 'conc', 'floor', 'gloss', 'leaf', 'grass', 'fence', 'glass', 'tglass', 'cglass', 'glassware', 'tube', 'cglow', 'led', 'crt']) B[k] = new Batch();
  const anim = {};
  const geo = buildGround();
  buildSite(B, R);
  buildBuilding(B, R, anim);
  buildInterior(B, R, anim);
  buildYard(B, R);
  buildPadKit(B, R, anim);
  buildVan(B, R, 0.57, 0.52, -Math.PI / 2 + 0.03);
  buildExtras(B, R);
  const dishHead = buildDish(B);
  // extended background (scenes/lab-extended.js): more of the same world appended to the same batches (same materials,
  // same glow shaders) before the meshes are made; the block's own content above is untouched
  if (typeof opts.extend === 'function') opts.extend(B, { anim, R });

  const items = [], lights = [], meshes = [], ownBuffers = [];
  const add = (m, mat, tr) => { const it = scene.add(m, mat, tr); items.push(it); meshes.push(m); return it; };
  const at = { position: [0, base, 0] };
  if (opts.environment !== false) { scene.setEnvironment(LAB_ENV); if (scene.shadow) scene.shadow.softness = 3.2; }
  // extended: the same world without the block-only parts (floor, cut sides and bottom cap)
  const ext = !!opts.extended;
  if (opts.floor !== false && !ext) add(E.plane({ width: 240, depth: 240 }), { color: LAB_PALETTE.floor, roughness: 0.94, specular: 0.2, castShadow: false });
  add(geo.terrain, { color: '#FFFFFF', roughness: 0.9, specular: 0.45, castShadow: false }, at);
  if (!ext) add(geo.skirt, { color: '#FFFFFF', roughness: 0.92, specular: 0.35, castShadow: false }, at);
  const MATS = {
    white: { color: '#FFFFFF', roughness: 0.6, specular: 0.6, clearcoat: 0.08, clearcoatRoughness: 0.3 },
    paint: { color: '#FFFFFF', roughness: 0.48, specular: 0.7, clearcoat: 0.22, clearcoatRoughness: 0.28 },
    metal: { color: '#FFFFFF', roughness: 0.36, metal: 0.6, specular: 0.9 },
    dark: { color: '#FFFFFF', roughness: 0.58, specular: 0.55 },
    conc: { color: '#FFFFFF', roughness: 0.9, specular: 0.4 },
    floor: { color: '#FFFFFF', roughness: 0.46, specular: 0.7, clearcoat: 0.2, clearcoatRoughness: 0.25, castShadow: false },
    gloss: { color: '#FFFFFF', roughness: 0.26, specular: 0.9, clearcoat: 0.7, clearcoatRoughness: 0.08 },
    leaf: { color: '#FFFFFF', roughness: 0.82, specular: 0.35 },
    fence: { color: '#FFFFFF', roughness: 0.4, metal: 0.5, specular: 0.8, doubleSided: true },
    grass: { color: '#FFFFFF', roughness: 0.78, specular: 0.35, doubleSided: true, castShadow: false },
    tglass: { color: '#2B3944', roughness: 0.05, specular: 1, clearcoat: 1, clearcoatRoughness: 0.03, emissive: '#FFD9A8', emissiveStrength: 0.06 },
    glass: { color: '#EEF4F5', transmission: 0.9, ior: 1.5, roughness: 0.03, thickness: 0.01, refraction: 0.25, attenuationColor: '#C4DCE0', attenuationDistance: 0.5, castShadow: false },
    cglass: { color: '#EEFAFF', transmission: 0.93, ior: 1.47, roughness: 0.02, thickness: 0.03, refraction: 0.6, attenuationColor: '#C2F0FF', attenuationDistance: 0.8, dispersion: 0.012, castShadow: false },
    glassware: { color: '#F2F8F8', transmission: 0.9, ior: 1.47, roughness: 0.04, thickness: 0.01, refraction: 0.4, attenuationColor: '#E0F0F0', attenuationDistance: 0.4, castShadow: false },
    tube: { color: '#FFFFFF', emissive: '#FFE8C6', emissiveStrength: 3.4, castShadow: false, receiveShadow: false },
    cglow: { color: '#FFFFFF', emissive: LAB_PALETTE.field, emissiveStrength: 5, castShadow: false, receiveShadow: false },
  };
  for (const k in MATS) if (!B[k].empty) add(B[k].mesh(), { ...MATS[k] }, at);
  const tubeItem = items.find((it) => it.material.emissive === '#FFE8C6');
  const cglowItem = items.find((it) => it.material.emissive === LAB_PALETTE.field && it.material.emissiveStrength === 5);

  // ── animated items ──
  const W = (p) => [p[0], p[1] + base, p[2]];
  const reelMat = { color: '#FFFFFF', roughness: 0.4, specular: 0.8, metal: 0.25 };
  const reelMeshes = new Map();
  const reels = anim.reels.map((r) => {
    let m = reelMeshes.get(r.pack);
    if (!m) { m = reelMesh(r.pack); reelMeshes.set(r.pack, m); }
    return { ...r, angle: R() * 6, it: add(m, reelMat, { position: W(r.pos), rotation: [0, 0, 0] }) };
  });
  const armMat = { color: '#FFFFFF', roughness: 0.3, specular: 0.9, clearcoat: 0.6, clearcoatRoughness: 0.1 };
  const arm = {};
  for (const k of ['turret', 'upper', 'fore', 'wrist']) arm[k] = add(anim.arm[k], armMat, {});
  arm.f1 = add(anim.arm.finger, armMat, {}); arm.f2 = add(anim.arm.finger, armMat, {});
  arm.vial = add(cyl(0.0028, 0.024, 10), { color: '#FFFFFF', emissive: LAB_PALETTE.field, emissiveStrength: 4, castShadow: false }, {});
  const dish = add(dishHead, { color: '#FFFFFF', roughness: 0.5, specular: 0.7, clearcoat: 0.15 }, { position: [DISH.x, base + G + 0.148, DISH.z] });
  const mast = add(anim.mast.mesh, { color: '#FFFFFF', roughness: 0.45, specular: 0.7 }, { position: W(anim.mast.pos), rotation: [0, anim.mast.yaw, 0] });
  const fanMesh = (() => {
    const fb = new Batch();
    fb.add(cyl(0.007, 0.006, 12), null, PAL.charcoal);
    for (let k = 0; k < 4; k++) fb.add(rbox(0.028, 0.0015, 0.011, 0.0007, 1), M4.multiply(M4.rotY(k * Math.PI / 2), T([0.018, 0.003, 0], [0.4, 0, 0])), PAL.greyCase);
    return fb.mesh();
  })();
  const fans = anim.fans.map((p) => add(fanMesh, { color: '#FFFFFF', roughness: 0.5, metal: 0.4 }, { position: W(p) }));
  // specimen: a faceted crystal seed and two gyroscopic rings floating inside the field
  const coreMesh = E.icosphere({ radius: 0.018, detail: 1, flat: true, displace: (u) => 0.35 * Math.abs(NZ.simplex3(u[0] * 2.2, u[1] * 2.2 + 1, u[2] * 2.2)) + 0.25 * Math.max(0, u[1]) ** 4 });
  const ringMesh = (r) => { const pts = []; for (let k = 0; k < 64; k++) { const a = k / 64 * Math.PI * 2; pts.push([Math.cos(a) * r, 0, Math.sin(a) * r]); } return E.loft(pts, { radius: 0.0016, radialSegments: 6, segments: 96, closed: true }); };
  const corePos = [CH.x, base + FL + 0.17, CH.z];
  const core = add(coreMesh, { color: '#FFFFFF', emissive: '#C8F6FF', emissiveStrength: 9, castShadow: false, receiveShadow: false }, { position: corePos.slice() });
  const rings = [add(ringMesh(0.042), { color: '#FFFFFF', emissive: LAB_PALETTE.field, emissiveStrength: 6, castShadow: false, receiveShadow: false }, { position: corePos.slice() }),
    add(ringMesh(0.058), { color: '#FFFFFF', emissive: LAB_PALETTE.field, emissiveStrength: 4.5, castShadow: false, receiveShadow: false }, { position: corePos.slice() })];
  // beacons: the roof beacon (amber, slow) and the hall alarm (red, only in alarm)
  const domeMesh = lathe('dome', [[0, 0], [0.011, 0], [0.011, 0.012], [0.008, 0.019], [0, 0.021]], 18);
  const beacon = add(domeMesh, { color: '#FFFFFF', emissive: '#FF9A2A', emissiveStrength: 1, castShadow: false }, { position: W(anim.beaconTop) });
  const alarmLamp = add(domeMesh, { color: '#FFFFFF', emissive: '#FF2A1A', emissiveStrength: 0.2, castShadow: false }, { position: W(anim.alarmPos) });

  // ── lights (7 of 8) ──
  const L = (o) => { const l = scene.addLight(o); lights.push(l); return l; };
  const fluoA = L({ type: 'line', position: [-0.93, base + WH - 0.088, -0.70], end: [0.07, base + WH - 0.088, -0.70], color: '#FFE4BC', intensity: 0.8, radius: 1.0, size: 0.02 });
  const fluoB = L({ type: 'line', position: [-0.93, base + WH - 0.088, -0.352], end: [0.07, base + WH - 0.088, -0.352], color: '#FFE4BC', intensity: 0.7, radius: 1.0, size: 0.02 });
  const coreL = L({ type: 'point', position: corePos.slice(), color: '#86EAFF', intensity: 1.3, radius: 0.75, size: 0.03, haze: 0.55, hazeRadius: 0.16 });
  const consL = L({ type: 'point', position: [-0.86, base + FL + 0.14, -0.5], color: '#7CFFA6', intensity: 0.32, radius: 0.42, size: 0.05 });
  const mainL = L({ type: 'point', position: [-0.42, base + FL + 0.12, -0.8], color: '#FFB868', intensity: 0.3, radius: 0.55, size: 0.06 });
  const alarmL = L({ type: 'point', position: W(V.add(anim.alarmPos, [0, 0.01, 0.03])), color: '#FF3A22', intensity: 0, radius: 1.3, size: 0.02, haze: 0.35, hazeRadius: 0.2 });
  const beaconL = L({ type: 'point', position: W(V.add(anim.beaconTop, [0, 0.012, 0])), color: '#FFA040', intensity: 0, radius: 0.5, size: 0.01, haze: 0.4, hazeRadius: 0.08 });

  // ── custom passes: glow (lamps, CRTs), field, steam ──
  const dev = engine.device, S = GPUShaderStage;
  const ledMesh = B.led.mesh([0, base, 0]), crtMesh = B.crt.mesh([0, base, 0]);
  const fieldMesh = E.transformMesh(E.lathe([[0.1, 0.082], [0.1, 0.12], [0.1, 0.16], [0.1, 0.2], [0.1, 0.24], [0.1, 0.258]], { segments: 72 }), T([CH.x, base + FL, CH.z]));
  // lathe uv.y runs 0..1 over the profile; uv.x around
  meshes.push(ledMesh, crtMesh, fieldMesh);
  const UD = new Float32Array(16);
  const ubuf = dev.createBuffer({ label: 'lab-u', size: UD.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  ownBuffers.push(ubuf);
  const fc = E.color(LAB_PALETTE.field);
  const steamN = Math.round(STEAM_N * (opts.steam ?? 1));
  const writeU = (surge, alarm, page, dip, pageT) => {
    UD.set([surge, alarm, page, dip, fc[0], fc[1], fc[2], 1.6 * (opts.field ?? 1), 6.0, 2.6, pageT, steamN, COOL.x, base + G + 0.32, COOL.z, 0]);
    dev.queue.writeBuffer(ubuf, 0, UD);
  };
  writeU(0, 0, 0, 0, -10);
  const uLayout = dev.createBindGroupLayout({ label: 'lab-u', entries: [{ binding: 0, visibility: S.VERTEX | S.FRAGMENT, buffer: { type: 'uniform' } }] });
  const uBG = dev.createBindGroup({ layout: uLayout, entries: [{ binding: 0, resource: { buffer: ubuf } }] });
  let pipes = null, disposed = false;
  const report = (m) => { E.gpuErrors.push('lab: ' + m); console.error('[lab] ' + m); };
  const compile = async (label, code) => {
    const mod = dev.createShaderModule({ label, code });
    const info = await mod.getCompilationInfo();
    let bad = false;
    for (const m of info.messages) { const s = `${label} wgsl ${m.type} L${m.lineNum}:${m.linePos} ${m.message}`; if (m.type === 'error') { bad = true; report(s); } else console.warn('[lab] ' + s); }
    return bad ? null : mod;
  };
  const ready = (async () => {
    const mod = await compile('lab-fx', E.WGSL.frame + LAB_COMMON + GLOW_WGSL + FX_WGSL);
    if (!mod) return false;
    const color = engine.formats.color, ms = { count: engine.formats.sampleCount }, depth = engine.formats.depth;
    const layout = dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.frame, uLayout] });
    const add1 = { color: { srcFactor: 'one', dstFactor: 'one', operation: 'add' }, alpha: { srcFactor: 'zero', dstFactor: 'one', operation: 'add' } };
    const premul = { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' }, alpha: { srcFactor: 'zero', dstFactor: 'one', operation: 'add' } };
    const opq = { format: depth, depthWriteEnabled: true, depthCompare: 'less' }, tr = { format: depth, depthWriteEnabled: false, depthCompare: 'less' };
    dev.pushErrorScope('validation');
    let out = null;
    try {
      const mk = (label, d) => dev.createRenderPipelineAsync({ label, layout, multisample: ms, ...d });
      const vb = [E.VERTEX_LAYOUT];
      const [led, crt, field, steam] = await Promise.all([
        mk('lab-led', { vertex: { module: mod, entryPoint: 'vs_glow', buffers: vb }, fragment: { module: mod, entryPoint: 'fs_led', targets: [{ format: color }] }, primitive: { cullMode: 'back' }, depthStencil: opq }),
        mk('lab-crt', { vertex: { module: mod, entryPoint: 'vs_glow', buffers: vb }, fragment: { module: mod, entryPoint: 'fs_crt', targets: [{ format: color }] }, primitive: { cullMode: 'back' }, depthStencil: opq }),
        mk('lab-field', { vertex: { module: mod, entryPoint: 'vs_glow', buffers: vb }, fragment: { module: mod, entryPoint: 'fs_field', targets: [{ format: color, blend: add1 }] }, primitive: { cullMode: 'none' }, depthStencil: tr }),
        mk('lab-steam', { vertex: { module: mod, entryPoint: 'vs_steam', buffers: [] }, fragment: { module: mod, entryPoint: 'fs_steam', targets: [{ format: color, blend: premul }] }, primitive: { cullMode: 'none' }, depthStencil: tr }),
      ]);
      out = { led, crt, field, steam };
    } catch (e) { report('pipeline ' + (e.message || e)); }
    const err = await dev.popErrorScope();
    if (err) { report('pipeline ' + err.message); return false; }
    if (!out || disposed) return false;
    pipes = out; scene.changed();
    return true;
  })();

  const draw = (p, m) => { const g = engine.upload(m); p.setVertexBuffer(0, g.vb); p.setIndexBuffer(g.ib, 'uint32'); p.drawIndexed(g.count); };
  const prevOpaque = scene.onOpaque, prevTrans = scene.onTransparent;
  const onOpaque = (ctx) => {
    if (prevOpaque) prevOpaque(ctx);
    if (!pipes || disposed) return;
    const p = ctx.pass;
    p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, uBG);
    if (ledMesh.indices.length) { p.setPipeline(pipes.led); draw(p, ledMesh); }
    if (crtMesh.indices.length) { p.setPipeline(pipes.crt); draw(p, crtMesh); }
  };
  const onTransparent = (ctx) => {
    if (prevTrans) prevTrans(ctx);
    if (!pipes || disposed) return;
    const p = ctx.pass;
    p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, uBG);
    p.setPipeline(pipes.field); draw(p, fieldMesh);
    if (steamN > 0) { p.setPipeline(pipes.steam); p.draw(6, steamN); }
  };
  scene.onOpaque = onOpaque; scene.onTransparent = onTransparent;

  // ── per-frame ──
  let lastT = null, surge = 0, alarm = 0, page = 0, pageT = -10, dip = 0, tapPending = false;
  const sh = (x) => x * x * (3 - 2 * x);
  const lerp3 = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
  const S0 = [ARM.x, FL + ARM_H0 + ARM_H1, ARM.z];
  const rk = anim.rack, pt = anim.port;
  const KEYS = [   // [phase, tip target (slab-local), grip closed, carrying]
    [0.0, [ARM.x + 0.06, FL + 0.2, ARM.z + 0.1], 0, 0],
    [0.12, [rk[0], rk[1] + 0.06, rk[2]], 0, 0],
    [0.22, [rk[0], rk[1] + 0.006, rk[2]], 0, 0],
    [0.27, [rk[0], rk[1] + 0.006, rk[2]], 1, 1],
    [0.37, [rk[0], rk[1] + 0.07, rk[2]], 1, 1],
    [0.55, [pt[0], pt[1] + 0.07, pt[2]], 1, 1],
    [0.64, [pt[0], pt[1] + 0.012, pt[2]], 1, 1],
    [0.69, [pt[0], pt[1] + 0.012, pt[2]], 0, 0],
    [0.78, [pt[0], pt[1] + 0.08, pt[2]], 0, 0],
    [1.0, [ARM.x + 0.06, FL + 0.2, ARM.z + 0.1], 0, 0],
  ];
  const armPose = (ph) => {
    let i = 0;
    while (i < KEYS.length - 2 && ph > KEYS[i + 1][0]) i++;
    const a = KEYS[i], b = KEYS[i + 1], k = sh(cl((ph - a[0]) / (b[0] - a[0])));
    return { tip: lerp3(a[1], b[1], k), grip: a[2] + (b[2] - a[2]) * k, carry: a[3] };
  };
  const setArm = (tip, grip, carry) => {
    const Wp = [tip[0], tip[1] + ARM_W, tip[2]];
    const dx = Wp[0] - S0[0], dz = Wp[2] - S0[2], h = Wp[1] - S0[1], r = Math.hypot(dx, dz);
    const yaw = Math.atan2(-dz, dx);
    const Dd = Math.min(Math.hypot(r, h), ARM_L1 + ARM_L2 - 1e-4);
    const th = Math.acos(Math.max(-1, Math.min(1, (Dd * Dd - ARM_L1 * ARM_L1 - ARM_L2 * ARM_L2) / (2 * ARM_L1 * ARM_L2))));
    const a1 = Math.atan2(h, r) + Math.atan2(ARM_L2 * Math.sin(th), ARM_L1 + ARM_L2 * Math.cos(th)), a2 = -th, a3 = -Math.PI / 2 - a1 - a2;
    const Mb = M4.multiply(T([ARM.x, base + FL + ARM_H0, ARM.z]), M4.rotY(yaw));
    const Mu = M4.multiply(M4.multiply(Mb, T([0, ARM_H1, 0])), M4.rotZ(a1));
    const Mf = M4.multiply(M4.multiply(Mu, T([ARM_L1, 0, 0])), M4.rotZ(a2));
    const Mw = M4.multiply(M4.multiply(Mf, T([ARM_L2, 0, 0])), M4.rotZ(a3));
    arm.turret.matrix = Mb; arm.upper.matrix = Mu; arm.fore.matrix = Mf; arm.wrist.matrix = Mw;
    const g = 0.0095 - 0.0055 * grip;
    arm.f1.matrix = M4.multiply(Mw, T([0.03, 0, g])); arm.f2.matrix = M4.multiply(Mw, T([0.03, 0, -g]));
    arm.vial.matrix = M4.multiply(Mw, T([0.052, 0, 0], [0, 0, Math.PI / 2]));
    arm.vial.visible = carry > 0.5;
  };
  setArm(KEYS[0][1], 0, 0);
  const update = (t, dt) => {
    if (disposed || t === lastT) return;
    if (dt == null) dt = lastT == null ? 1 / 60 : t - lastT;
    lastT = t;
    dt = Math.min(Math.max(dt, 0), 0.1);
    if (tapPending) { tapPending = false; pageT = t; page += 1; }
    surge *= Math.exp(-1.3 * dt); dip *= Math.exp(-2.6 * dt); alarm = Math.max(0, alarm - dt / 6);
    // tape reels: stop-start bursts, alternating directions; the surge spins them up
    for (const r of reels) {
      const burst = sm(0.05, 0.4, NZ.value2(t * 0.35 + r.seed * 20, r.unit * 3.1));
      r.angle += r.dir * (0.4 + 7 * burst + 10 * surge) * dt * (r.pack > 0.02 ? 0.7 : 1);
      r.it.rotation = [0, 0, r.angle];
    }
    // dish: slow azimuth sweep; rover mast pans; roof fans
    dish.rotation = [0, 0.4 + t * 0.09 + 0.35 * Math.sin(t * 0.05), 0];
    mast.rotation = [0, anim.mast.yaw + 0.9 * Math.sin(t * 0.33) + 0.2 * Math.sin(t * 0.9), 0];
    fans.forEach((f, i) => { f.rotation = [0, t * (9 + i * 1.7), 0]; });
    // robot arm cycle (11 s)
    const pose = armPose(((t + 1.5) / 11) % 1);
    setArm(pose.tip, pose.grip, pose.carry);
    // specimen and field
    const pulse = 0.75 + 0.25 * Math.sin(t * 2.1);
    core.position = [corePos[0], corePos[1] + 0.006 * Math.sin(t * 0.9), corePos[2]];
    core.rotation = [t * 0.4, t * 0.7, 0.2];
    core.scale = 1 + 0.05 * Math.sin(t * 2.1) + 0.25 * surge;
    core.material.emissiveStrength = 7 + 3 * pulse + 30 * surge;
    rings[0].rotation = [t * 0.8, 0, 0.5 + t * 0.3]; rings[1].rotation = [0.9 - t * 0.5, t * 0.2, t * 0.6];
    rings[0].position = rings[1].position = core.position;
    rings[0].material.emissiveStrength = 5 + 2 * pulse + 18 * surge; rings[1].material.emissiveStrength = 3.5 + 1.5 * pulse + 14 * surge;
    if (cglowItem) cglowItem.material.emissiveStrength = (4 + 1.5 * pulse + 16 * surge) * (1 - 0.5 * dip);
    coreL.intensity = 1.0 + 0.4 * pulse + 6 * surge;
    coreL.position = core.position;
    arm.vial.material.emissiveStrength = 3 + 2 * pulse + 10 * surge;
    // fluorescent tubes: a faint 100 Hz shimmer, an occasional stutter, the power dip after a tap
    const stutter = NZ.value2(t * 2.3, 7.7) > 0.82 ? 0.55 + 0.45 * (Math.sin(t * 61) > 0 ? 1 : 0) : 1;
    const fk = (1 - 0.8 * dip) * (0.985 + 0.015 * Math.sin(t * 100));
    fluoA.intensity = 0.8 * fk; fluoB.intensity = 0.7 * fk * stutter;
    if (tubeItem) tubeItem.material.emissiveStrength = 2.8 * fk * (0.8 + 0.2 * stutter);
    consL.intensity = 0.32 * (0.92 + 0.08 * Math.sin(t * 13)) * (1 - 0.6 * dip);
    mainL.intensity = 0.3 * (0.85 + 0.15 * (NZ.value2(t * 4, 2) > 0 ? 1 : 0.6));
    // beacons: the roof beacon blinks slowly (amber), both go red and fast in alarm
    const rot = t * (alarm > 0 ? 9 : 2.2), sweep = Math.pow(Math.max(0, Math.cos(rot)), 6);
    const amberBlink = Math.pow(Math.max(0, Math.sin(t * 2.0)), 8);
    beacon.material.emissive = alarm > 0 ? '#FF3020' : '#FF9A2A';
    beacon.material.emissiveStrength = alarm > 0 ? 2 + 14 * sweep : 0.6 + 7 * amberBlink;
    beaconL.color = alarm > 0 ? '#FF4028' : '#FFA040';
    beaconL.intensity = alarm > 0 ? 0.5 * sweep : 0.2 * amberBlink;
    const am = sm(0, 0.15, alarm);
    alarmLamp.material.emissiveStrength = 0.25 + am * (3 + 14 * sweep);
    alarmL.intensity = am * (0.25 + 1.6 * sweep);
    writeU(surge, alarm, page, dip, pageT);
  };
  const prevUpdate = scene.update;
  if (opts.autoUpdate !== false) scene.update = (t, dt) => { if (prevUpdate) prevUpdate(t, dt); update(t, dt); };

  // ── pointer: tap = the experiment surges (flash, power dip, alarm, screens glitch to the next page) ──
  const onPointer = (e, vp) => {
    if (disposed || !e || e.type !== 'pointerdown') return false;
    surge = Math.min(1.8, surge + 1.1);
    alarm = 1; dip = 1; tapPending = true;
    scene.changed(); vp?.invalidate?.();
    return false;
  };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    for (const it of items) scene.remove(it);
    for (const l of lights) scene.removeLight(l);
    if (scene.onOpaque === onOpaque) scene.onOpaque = prevOpaque || null;
    if (scene.onTransparent === onTransparent) scene.onTransparent = prevTrans || null;
    if (opts.autoUpdate !== false && prevUpdate !== undefined) scene.update = prevUpdate || null;
    for (const b of ownBuffers) b.destroy();
    // vertex / index buffers the engine uploaded for this module's meshes
    for (const m of meshes) { try { const g = engine.upload(m); g.vb.destroy(); g.ib.destroy(); } catch { } }
    scene.changed();
  };

  // parts: the moving items (the extended background places still copies of them on its neighbour plots)
  const parts = { reels: reels.map((r) => r.it), arm: [arm.turret, arm.upper, arm.fore, arm.wrist, arm.f1, arm.f2], core, rings, dish, mast, fans, beacon, alarmLamp };
  return { update, onPointer, dispose, items, lights, ready, dims: D, parts, MATS };
}

/** Internals for offline checks (no GPU needed) and for scenes/lab-extended.js. */
export const _labInternal = { buildGround, buildSite, buildBuilding, buildInterior, buildYard, buildPadKit, buildVan, buildExtras, buildDish, Batch, LAB_COMMON, GLOW_WGSL, FX_WGSL,
  zoneOf, groundHeight, groundColour, PAL };

// ───────────────────────────── extra density: second vehicle, site cabin, generator, antenna field, hedges, fittings ─────────────────────────────
function buildExtras(B, R) {
  const inside = (x, z, m) => rrSdf(x, z, 1.15, 1.15, 0.24) < -m;
  // ── pickup truck (nose toward +z, i.e. local +x turned by the yaw) ──
  {
    const M = T([0.27, G, 0.51], [0, -Math.PI / 2 - 0.04, 0]);
    const at = (p, r) => M4.multiply(M, T(p, r || [0, 0, 0]));
    const pt = (p) => M4.transformPoint(M, p);
    const body = col('#CFC3A2'), W = 0.118;
    putM(B.gloss, rbox(0.27, 0.042, W, 0.01, 3), at([0, 0.05, 0]), body);
    putM(B.gloss, rbox(0.092, 0.058, W - 0.004, 0.012, 3), at([0.022, 0.1, 0]), body);
    putM(B.tglass, rbox(0.004, 0.04, W - 0.02, 0.002, 2), at([0.07, 0.106, 0], [0, 0, 0.45]), [1, 1, 1]);
    putM(B.tglass, sbox(0.004, 0.03, W - 0.03), at([-0.024, 0.108, 0]), [1, 1, 1]);
    for (const s of [-1, 1]) {
      putM(B.tglass, sbox(0.05, 0.03, 0.003), at([0.03, 0.108, s * (W / 2 - 0.0005)]), [1, 1, 1]);
      putM(B.gloss, rbox(0.11, 0.032, 0.006, 0.002, 2), at([-0.08, 0.087, s * (W / 2 - 0.003)]), body);
      putM(B.paint, sbox(0.262, 0.006, 0.002), at([0, 0.054, s * (W / 2 + 0.001)]), PAL.red);
    }
    putM(B.gloss, rbox(0.006, 0.032, W, 0.002, 2), at([-0.133, 0.087, 0]), body);
    // cargo in the bed: two equipment cases and a coiled cable
    putM(B.paint, rbox(0.045, 0.03, 0.05, 0.004, 2), at([-0.065, 0.086, 0.022]), PAL.orange);
    putM(B.paint, rbox(0.04, 0.024, 0.04, 0.004, 2), at([-0.11, 0.083, -0.025]), PAL.greyCase);
    putM(B.dark, cyl(0.02, 0.012, 20), at([-0.06, 0.071, -0.03]), PAL.charcoal);
    stencil(B.paint, 'b-1', pt([0.0, 0.07, W / 2 + 0.0012]), V.norm(V.sub(pt([1, 0, 0]), pt([0, 0, 0]))), [0, 1, 0], 0.0034, PAL.charcoal);
    putM(B.dark, sbox(0.003, 0.022, 0.07), at([0.136, 0.05, 0]), PAL.charcoal);
    for (const s of [-1, 1]) putM(B.paint, sbox(0.003, 0.01, 0.014), at([0.137, 0.055, s * 0.045]), col('#F2EFE0'));
    putM(B.metal, rbox(0.01, 0.01, W + 0.006, 0.003, 2), at([0.139, 0.03, 0]), PAL.alu);
    putM(B.metal, rbox(0.01, 0.01, W + 0.006, 0.003, 2), at([-0.138, 0.03, 0]), PAL.charcoal);
    putM(B.paint, rbox(0.012, 0.006, 0.05, 0.002, 2), at([0.03, 0.132, 0]), PAL.orange);
    for (const wx of [0.085, -0.085]) for (const s of [-1, 1]) {
      const WM = M4.multiply(at([wx, 0.023, s * (W / 2 - 0.006)]), M4.rotX(Math.PI / 2));
      B.dark.add(lathe('tyre2', [[0, -0.011], [0.014, -0.011], [0.021, -0.01], [0.023, -0.005], [0.023, 0.005], [0.021, 0.01], [0.014, 0.011], [0, 0.011]], 22), WM, col('#1A1A1A'));
      B.metal.add(cyl(0.011, 0.003, 16), M4.multiply(WM, T([0, s > 0 ? 0.009 : -0.012, 0])), PAL.alu);
    }
  }
  // ── site cabin on blocks, with steps and a wall AC unit ──
  {
    const cx = 0.925, cz = 0.47, w = 0.26, d = 0.12, h = 0.11, y0 = G + 0.014;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) put(B.conc, rbox(0.02, 0.014, 0.02, 0.002, 1), [cx + sx * (w / 2 - 0.02), G + 0.007, cz + sz * (d / 2 - 0.015)], null, PAL.slab);
    put(B.paint, rbox(w, h, d, 0.004, 2), [cx, y0 + h / 2, cz], null, (p, nn) => (Math.abs(nn[1]) > 0.7 ? PAL.greyCase : PAL.beige));
    for (let k = 0; k < 13; k++) put(B.paint, sbox(0.0025, h - 0.006, 0.0015), [cx - w / 2 + 0.01 + k * 0.02, y0 + h / 2, cz + d / 2 + 0.0008], null, mul3(PAL.beige, 0.9));
    put(B.paint, rbox(w + 0.016, 0.008, d + 0.016, 0.002, 2), [cx, y0 + h + 0.004, cz], null, PAL.greyCase);
    put(B.paint, sbox(w + 0.002, 0.01, 0.002), [cx, y0 + h - 0.02, cz + d / 2 + 0.0018], null, PAL.orange);
    put(B.paint, rbox(0.04, 0.075, 0.004, 0.0015, 2), [cx - 0.07, y0 + 0.0375, cz + d / 2 + 0.002], null, PAL.greyCase);
    put(B.metal, sbox(0.004, 0.003, 0.004), [cx - 0.058, y0 + 0.038, cz + d / 2 + 0.005], null, PAL.alu);
    put(B.tglass, sbox(0.07, 0.035, 0.003), [cx + 0.04, y0 + 0.065, cz + d / 2 + 0.0012], null, [1, 1, 1]);
    put(B.metal, sbox(0.074, 0.003, 0.006), [cx + 0.04, y0 + 0.046, cz + d / 2 + 0.002], null, PAL.alu);
    for (let k = 0; k < 3; k++) put(B.conc, rbox(0.05, 0.005, 0.016, 0.001, 1), [cx - 0.07, G + 0.0025 + k * 0.005, cz + d / 2 + 0.032 - k * 0.012], null, mul3(PAL.slab, 0.95));
    stencil(B.paint, 'm-5', [cx + 0.09, y0 + h - 0.03, cz + d / 2 + 0.002], [1, 0, 0], [0, 1, 0], 0.003, PAL.charcoal);
    put(B.paint, rbox(0.03, 0.04, 0.045, 0.003, 2), [cx + w / 2 + 0.015, y0 + 0.07, cz], null, PAL.greyCase);
    for (let k = 0; k < 6; k++) put(B.dark, sbox(0.002, 0.002, 0.04), [cx + w / 2 + 0.031, y0 + 0.055 + k * 0.006, cz], null, PAL.charcoal);
    hazard(B.paint, [cx - w / 2, G + 0.0015, cz + d / 2 + 0.0015], [1, 0, 0], [0, 1, 0], w, 0.012, 0.016, PAL.hazY, PAL.hazK, [0, 0, 1]);
  }
  // ── generator trailer on the hatched bay, cable to the cabin ──
  {
    const gx = 0.13, gz = 0.755, y0 = G + 0.024;
    put(B.paint, rbox(0.16, 0.07, 0.08, 0.005, 2), [gx, y0 + 0.035, gz], null, PAL.cream);
    for (let k = 0; k < 9; k++) put(B.dark, sbox(0.008, 0.032, 0.002), [gx - 0.06 + k * 0.012, y0 + 0.04, gz + 0.0405], null, PAL.charcoal);
    hazard(B.paint, [gx - 0.08, y0 + 0.006, gz + 0.0405], [1, 0, 0], [0, 1, 0], 0.16, 0.01, 0.014, PAL.hazY, PAL.hazK, [0, 0, 1]);
    put(B.paint, sbox(0.162, 0.006, 0.082), [gx, y0 + 0.062, gz], null, PAL.orange);
    rod(B.metal, [gx - 0.05, y0 + 0.07, gz - 0.02], [gx - 0.05, y0 + 0.1, gz - 0.02], 0.004, PAL.charcoal, 8);
    rod(B.metal, [gx + 0.08, y0 + 0.006, gz], [gx + 0.13, G + 0.012, gz], 0.003, PAL.charcoal, 6);
    for (const s of [-1, 1]) {
      const WM = M4.multiply(T([gx - 0.01, G + 0.018, gz + s * 0.044]), M4.rotX(Math.PI / 2));
      B.dark.add(lathe('tyre3', [[0, -0.008], [0.012, -0.008], [0.018, -0.006], [0.018, 0.006], [0.012, 0.008], [0, 0.008]], 18), WM, col('#1A1A1A'));
    }
    lamp(B.led, [gx + 0.05, y0 + 0.05, gz + 0.0412], [1, 0, 0], [0, 1, 0], 0.006, PAL.green, 2, 0.4, true);
    stencil(B.paint, 'g2', [gx + 0.035, y0 + 0.03, gz + 0.0412], [1, 0, 0], [0, 1, 0], 0.0028, PAL.charcoal);
    cable(B.dark, [[gx + 0.08, y0 + 0.03, gz + 0.03], [gx + 0.12, G + 0.003, gz + 0.06], [0.5, G + 0.003, 0.8], [0.8, G + 0.003, 0.62], [0.86, G + 0.02, 0.535]], 0.0028, PAL.charcoal, 0, 6, 80);
  }
  // ── antenna field on the front lawn: crossed dipoles on short masts, fed from a junction box ──
  for (let row = 0; row < 2; row++) for (let k = 0; k < 7; k++) {
    const x = 0.12 + k * 0.13 + row * 0.065, z = 0.905 + row * 0.085;
    if (!inside(x, z, 0.05)) continue;
    const y = G + 0.004, h = 0.075 + 0.01 * ((k + row) % 2);
    put(B.conc, rbox(0.018, 0.008, 0.018, 0.002, 1), [x, y, z], null, PAL.slab);
    rod(B.metal, [x, y, z], [x, y + h, z], 0.0018, PAL.alu, 6);
    for (let a = 0; a < 4; a++) {
      const ang = a * Math.PI / 2 + Math.PI / 4;
      rod(B.metal, [x, y + h, z], [x + Math.cos(ang) * 0.034, y + h - 0.014, z + Math.sin(ang) * 0.034], 0.0008, PAL.alu, 4);
    }
    put(B.paint, rbox(0.008, 0.01, 0.008, 0.001, 1), [x, y + h - 0.004, z], null, PAL.cream);
    put(B.paint, cyl(0.0022, 0.004, 8), [x, y + h + 0.003, z], null, PAL.orange);
    cable(B.dark, [[x, y + 0.01, z], [x, G + 0.004, z - 0.02], [x - 0.03, G + 0.004, 0.868]], 0.0011, PAL.charcoal, 0, 4, 10);
  }
  rod(B.dark, [0.08, G + 0.004, 0.866], [1.02, G + 0.004, 0.866], 0.003, mul3(PAL.charcoal, 1.2), 6);
  put(B.paint, rbox(0.03, 0.03, 0.02, 0.002, 2), [0.06, G + 0.015, 0.872], null, PAL.greyCase);
  // ── hedges along the left lawn and the back of the dish lawn ──
  const hedge = (x0, z0, x1, z1, hh) => {
    const L = Math.hypot(x1 - x0, z1 - z0), ang = Math.atan2(-(z1 - z0), x1 - x0);
    const m = E.roundedBox({ width: L, height: hh, depth: 0.04, radius: 0.014, segments: 4, inner: Math.max(4, Math.round(L / 0.02)) });
    const P = m.positions, N = m.normals;
    for (let i = 0; i < P.length; i += 3) {
      const d = 0.0045 * NZ.simplex3(P[i] * 90 + x0 * 7, P[i + 1] * 90, P[i + 2] * 90) + 0.0025 * NZ.simplex3(P[i] * 230, P[i + 1] * 230 + 3, P[i + 2] * 230);
      P[i] += N[i] * d; P[i + 1] += N[i + 1] * d; P[i + 2] += N[i + 2] * d;
    }
    E.computeNormals(m);
    B.leaf.add(m, T([(x0 + x1) / 2, G + hh / 2 + 0.002, (z0 + z1) / 2], [0, ang, 0]), (p, n) => mul3(mix3(PAL.grass, PAL.grass2, cl(0.4 + 0.6 * n[1])), 0.62 + 0.3 * cl(0.5 + NZ.value3(p[0] * 300, p[1] * 300, p[2] * 300))));
  };
  hedge(-1.04, 0.38, -1.04, 0.8, 0.034);
  hedge(0.7, -1.06, 0.66, -0.66, 0.03);
  // grass tufts over the lawns (three blades each)
  for (let k = 0; k < 9000; k++) {
    const x = R() * 2.3 - 1.15, z = R() * 2.3 - 1.15;
    if (!inside(x, z, 0.006) || zoneOf(x, z) !== 'grass') continue;
    if (x < -1.02 && z > 0.36 && z < 0.82) continue;   // under the hedge
    const y = groundHeight(x, z) - 0.0005, c0 = mix3(PAL.grass, PAL.grass2, R()), tone = 0.7 + 0.4 * R();
    for (let b = 0; b < 3; b++) {
      const a = R() * Math.PI * 2, h = 0.006 + 0.009 * R(), w = 0.0016, lean = 0.3 + 0.5 * R(), la = R() * Math.PI * 2;
      const dx = Math.cos(a) * w, dz = Math.sin(a) * w, tip = [x + Math.cos(la) * h * lean * 0.5, y + h, z + Math.sin(la) * h * lean * 0.5];
      B.grass.poly([[x - dx, y, z - dz], [x + dx, y, z + dz], tip], V.norm([Math.sin(a), 0.6, -Math.cos(a)]), mul3(c0, tone * (b === 1 ? 1.12 : 0.92)));
    }
  }

  // ── building fittings: downpipes, wall lamps, condenser units, hall roof vents, a duct along the left wall ──
  for (const [x, z] of [[TOWER.x0 + 0.02, TOWER.z1 + 0.012], [TOWER.x1 + 0.012, TOWER.z0 + 0.03]]) {
    rod(B.metal, [x, G + 0.004, z], [x, TH - 0.01, z], 0.0042, PAL.greyCase, 8);
    for (let y = G + 0.1; y < TH; y += 0.16) put(B.metal, sbox(0.012, 0.004, 0.012), [x, y, z], null, PAL.steel);
  }
  for (const x of [TOWER.x0 + 0.06, TOWER.x0 + 0.16]) {
    put(B.metal, rbox(0.016, 0.01, 0.014, 0.002, 2), [x, G + 0.285, TOWER.z1 + 0.008], null, PAL.charcoal);
    put(B.paint, sbox(0.012, 0.002, 0.01), [x, G + 0.279, TOWER.z1 + 0.009], null, col('#F3EBD4'));
  }
  for (const z of [-0.52, -0.43]) {
    const x = 0.255;
    put(B.paint, rbox(0.06, 0.055, 0.075, 0.004, 2), [x, G + 0.03, z], null, PAL.cream);
    put(B.dark, cyl(0.022, 0.002, 24), [x + 0.0305, G + 0.032, z], [0, 0, -Math.PI / 2], PAL.black);
    for (const r of [0.012, 0.02]) {
      const pts = []; for (let k = 0; k <= 20; k++) { const a = k / 20 * Math.PI * 2; pts.push([x + 0.033, G + 0.032 + Math.cos(a) * r, z + Math.sin(a) * r]); }
      B.metal.add(E.loft(pts, { radius: 0.0008, radialSegments: 4, segments: 24, caps: false }), null, PAL.steel);
    }
    cable(B.metal, [[x - 0.03, G + 0.05, z], [HALL.x1 + 0.004, G + 0.07, z]], 0.003, PAL.copper, 0, 6, 6);
  }
  for (const x of [-0.95, -0.7, -0.45, -0.2, 0.05]) {
    put(B.metal, cyl(0.006, 0.02, 12), [x, WH + 0.02, -0.95], null, PAL.alu);
    put(B.metal, lathe('mush', [[0, 0.03], [0.014, 0.028], [0.014, 0.026], [0.006, 0.026], [0, 0.034]], 14), [x, WH + 0.012, -0.95], null, PAL.alu);
  }
  put(B.tglass, rbox(0.14, 0.012, 0.09, 0.004, 2), [-0.58, WH + 0.026, -0.94], null, [1, 1, 1]);
  put(B.metal, rbox(0.15, 0.008, 0.1, 0.002, 2), [-0.58, WH + 0.02, -0.94], null, PAL.alu);
  cable(B.metal, [[HALL.x0 + 0.05, WH - 0.04, -0.86], [HALL.x0 + 0.05, WH - 0.04, -0.4], [HALL.x0 + 0.05, WH - 0.04, 0.06]], 0.022, PAL.alu, 0.012, 14, 120);
  for (let z = -0.8; z < 0.06; z += 0.2) rod(B.metal, [HALL.x0 + 0.05, WH - 0.018, z], [HALL.x0 + 0.05, WH, z], 0.002, PAL.steel, 5);
  put(B.metal, lathe('grille', [[0, 0], [0.024, 0], [0.024, 0.006], [0, 0.006]], 18), [HALL.x0 + 0.05, WH - 0.04, 0.068], [Math.PI / 2, 0, 0], PAL.greyCase);

  // ── interior: line printer with fanfold paper, an instrument rack with a small CRT ──
  {
    const px = 0.115, pz = -0.80;
    put(B.paint, rbox(0.075, 0.06, 0.06, 0.004, 2), [px, FL + 0.03, pz], null, PAL.beige);
    put(B.paint, rbox(0.077, 0.012, 0.062, 0.003, 2), [px, FL + 0.065, pz], null, PAL.greyCase);
    put(B.dark, sbox(0.06, 0.003, 0.008), [px, FL + 0.0715, pz - 0.012], null, PAL.black);
    for (let k = 0; k < 3; k++) lamp(B.led, [px - 0.025 + k * 0.01, FL + 0.045, pz + 0.0305], [1, 0, 0], [0, 1, 0], 0.005, [PAL.green, PAL.amber, PAL.green][k], k === 1 ? 1 : 0, R(), true);
    stencil(B.paint, 'p-3', [px + 0.008, FL + 0.05, pz + 0.0305], [1, 0, 0], [0, 1, 0], 0.0022, PAL.charcoal);
    // paper rising out of the slot and folding back into a stack
    const sheet = [[px, FL + 0.072, pz - 0.012], [px, FL + 0.1, pz - 0.018], [px, FL + 0.11, pz - 0.04], [px, FL + 0.06, pz - 0.05]];
    const path = E.catmullRom(sheet, 16);
    for (let i = 0; i < path.length - 1; i++) {
      const a = path[i], b = path[i + 1], w = [0.028, 0, 0];
      B.paint.poly([V.sub(a, w), V.add(a, w), V.add(b, w), V.sub(b, w)], V.norm(V.cross(V.sub(b, a), [1, 0, 0])), i % 3 === 0 ? col('#BFD8B8') : col('#F1EFE6'));
      B.paint.poly([V.sub(a, w), V.sub(b, w), V.add(b, w), V.add(a, w)], V.norm(V.cross([1, 0, 0], V.sub(b, a))), col('#E8E6DC'));
    }
    for (let k = 0; k < 10; k++) put(B.paint, sbox(0.058, 0.0028, 0.03), [px, FL + 0.0015 + k * 0.003, pz - 0.05], [0, (R() - 0.5) * 0.05, 0], k % 2 ? col('#F1EFE6') : col('#C9DEC1'));
  }
  {
    const rx = -0.12, rz = -0.22, w = 0.075, dd = 0.06, h = 0.17;
    put(B.dark, rbox(w, h, dd, 0.003, 2), [rx, FL + h / 2, rz], null, PAL.charcoal);
    const fz = rz + dd / 2 + 0.002;
    const mods = [0.028, 0.03, 0.022, 0.026, 0.028];
    let y = FL + 0.01;
    mods.forEach((mh, i) => {
      const c = i % 2 ? PAL.greyCase : PAL.beige;
      put(B.paint, rbox(w - 0.008, mh - 0.003, 0.004, 0.0012, 2), [rx, y + mh / 2, fz], null, c);
      if (i === 3) {
        const SM = T([rx - 0.012, y + mh / 2, fz + 0.002]);
        putM(B.dark, sbox(0.026, 0.018, 0.001), SM, PAL.black);
        screen(B.crt, SM, 0, 0, 0.0008, 0.024, 0.016, 6, PAL.amber, 0.001);
        for (let k = 0; k < 2; k++) put(B.dark, cyl(0.003, 0.004, 10), [rx + 0.014 + k * 0.012, y + mh / 2, fz], [Math.PI / 2, 0, 0], PAL.charcoal);
      } else {
        for (let k = 0; k < 4; k++) put(B.dark, cyl(0.0028, 0.004, 10), [rx - 0.026 + k * 0.012, y + mh / 2 - 0.003, fz], [Math.PI / 2, 0, 0], PAL.charcoal);
        for (let k = 0; k < 4; k++) lamp(B.led, [rx + 0.026 - k * 0.0, y + mh / 2 + 0.006 - k * 0.004, fz + 0.002], [1, 0, 0], [0, 1, 0], 0.0035, [PAL.green, PAL.amber, col('#FF4A2A'), PAL.green][(k + i) % 4], 1, R(), true);
        if (i === 1) put(B.paint, sbox(0.02, 0.012, 0.001), [rx + 0.0, y + mh / 2 + 0.004, fz + 0.002], null, PAL.cream);
      }
      y += mh;
    });
    put(B.paint, sbox(w + 0.002, 0.006, dd + 0.002), [rx, FL + h + 0.003, rz], null, PAL.orange);
    cable(B.dark, [[rx + 0.02, FL + 0.05, rz - dd / 2], [rx + 0.03, FL + 0.004, rz - 0.06], [CH.x + 0.17, FL + 0.005, CH.z + 0.06]], 0.003, col('#3A4A5A'), 0.005, 8);
  }
}
