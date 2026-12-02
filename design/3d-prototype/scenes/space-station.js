// Civilight 3D prototype — diorama "우주정거장" (space station).
// An orbital station section floating in space above a planet. No ground block and no contact shadow (space): the
// pressurised hub fits inside a 2.3 × 2.3 × 2.3 cube (SPACE_STATION_DIMS), the truss and solar wings reach a little
// past it. Background: a custom space pass (scene.onOpaque, drawn only where nothing else is) with a big planet below
// (procedural oceans, continents, ice caps, drifting clouds, ocean sun glint, night-side city lights, a soft blue
// atmosphere limb with a warm terminator band), a faint Milky Way band, the sun disc with glare, and a billboard star
// field (coloured, magnitude-weighted, hidden behind the planet).
//
// Station (all hand-built, high-poly):
//  - pressurised modules along z: service module (stepped, foil-wrapped aft, small fixed solar wings, RCS quads),
//    node 1 (+x airlock with crew lock and hatch), the laboratory (warm windows), node 2 (+x cupola, −x side module
//    with an exposed pallet), a mating adapter and a docked crew capsule (conical, nose lid open, trunk with cells
//    and fins). Every shell is a quilted MMOD blanket grid with sunk panel seams and corner bolts; end cones carry
//    berthing rings with bolt circles; crinkled gold and silver MLI foil patches; yellow handrails on standoffs.
//  - a lattice truss backbone (longerons, battens, alternating diagonals, joint blocks, rails, ORU boxes in foil),
//    a panelled centre segment on a pylon, rotary joints, rotating outboard segments carrying four solar wing pairs
//    (cell grid with copper interconnects, coilable masts, blanket boxes; clear-coated, slightly translucent) and
//    two folding radiator wings.
//  - a Ku-band dish, an S-band dish and whip antennas; a robotic arm on the truss (booms, joints, wrist, end effector
//    with a lamp); red / green / white navigation lights; an astronaut on EVA holding a handrail, tethered.
// Light: one hard sun from the side (deep black shadows, no fill) and a bluish earthshine from the planet side only
// (environment ground colour); warm interior light leaks from the windows and the cupola.
// Motion: the planet turns slowly below (clouds a little faster), the arm drifts, the astronaut sways, lights blink.
// Tap (onPointer pointerdown): RCS thrusters puff and the solar wings slew to the next attitude. Returns false so a
// drag still orbits the camera.
//
//   import { createSpaceStation, SPACE_STATION_DIMS } from './scenes/space-station.js';
//   const st = createSpaceStation(engine, scene, {});
//   // camera target: [0, SPACE_STATION_DIMS.base + SPACE_STATION_DIMS.centre, 0]
//   st.onPointer(pointerEvent, viewport); st.dispose();
//
// createSpaceStation wires scene.update / onOpaque / onTransparent (chained) unless opts.autoUpdate === false (then
// call st.update(t, dt) yourself). Motion only runs while the viewport renders; make it live (engine.focus(vp)).

import * as E from '../engine.js';

const V = E.vec3;
const M4 = E.mat4;
const TAU = Math.PI * 2;

// ───────────────────────────── layout (world units) ─────────────────────────────
export const SPACE_STATION_DIMS = {
  size: 2.3,            // the pressurised hub fits inside a 2.3 cube
  base: 0,              // world y of the bottom of that cube (the "base" a viewer lifts its target from)
  centre: 1.15,         // hub centre above the base (vertical centre: aim the camera at base + centre)
  height: 2.3,
  span: { x: 2.96, y: 1.9, z: 2.36 },   // whole station incl. truss, wings and the docked capsule
  planet: { radius: 60, centre: [0, -64.8, 0], atmosphere: 61.15 },
};

export const SPACE_STATION_ENV = {
  // black sky above, a faint blue earthshine from below (the environment's "ground"); no studio softbox
  skyTop: '#000000', skyHorizon: '#04070C', ground: '#2C5179',
  sunDir: [-0.62, 0.4, 0.68], sunColor: '#FFF7EC', sunIntensity: 4.6,
  ambient: 0.85, softbox: 0, fog: 0,
};

// linear colours
const COL = {
  white: [0.70, 0.69, 0.66], warm: [0.66, 0.61, 0.50], grey: [0.40, 0.40, 0.39], seam: [0.2, 0.2, 0.2],
  alu: [0.82, 0.82, 0.83], steel: [0.56, 0.56, 0.58], dark: [0.2, 0.2, 0.21],
  gold: [0.98, 0.63, 0.25], copper: [0.9, 0.5, 0.2], silver: [0.92, 0.92, 0.93],
  rail: [0.78, 0.52, 0.07], black: [0.022, 0.022, 0.025], glass: [0.03, 0.022, 0.016],
};

// hub-local layout (the hub frame origin is the hub centre)
const R_M = 0.15;                       // pressurised module radius
const TRUSS = { y: 0.4, z: -0.05, hw: 0.07, x: 1.48, inner: 0.22, sarj: 0.95 };
const WING_X = [1.12, 1.36];            // wing pair (mast) positions along the truss, both sides
const SUN = V.norm(SPACE_STATION_ENV.sunDir);
const VIEW0 = V.norm([0.53, 0.39, 0.75]);   // default camera direction from the target (yaw 0.62, pitch ~0.4)
const ARRAY_MODES = [0.58, 0.1, 0.92];      // wing aim offsets toward the default view (tap cycles; 0 = sun-true)
// RCS thruster clusters (hub-local nozzle, plume direction)
const THRUSTERS = [
  [[0.104, 0.0, -1.02], [1, 0, 0]], [[-0.104, 0.0, -1.02], [-1, 0, 0]],
  [[0.0, 0.104, -1.02], [0, 1, 0]], [[0.098, 0.02, 0.98], V.norm([1, 0.15, 0.25])],
];

// ───────────────────────────── helpers ─────────────────────────────
const cl = (x) => Math.max(0, Math.min(1, x));
const sm = (a, b, x) => { const t = cl((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mul3 = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const NZ = E.makeNoise(9091);

function rng(seed) {
  let a = (seed * 2654435761) >>> 0 || 1;
  const f = () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  f.r = (lo, hi) => lo + (hi - lo) * f();
  f.s = () => f() * 2 - 1;
  return f;
}
const mulM = (...ms) => ms.reduce((a, b) => M4.multiply(a, b));
const T = (p) => M4.translation(p);
/** Column-major matrix from basis vectors and an origin. */
function basis(x, y, z, t) { return new Float32Array([x[0], x[1], x[2], 0, y[0], y[1], y[2], 0, z[0], z[1], z[2], 0, t[0], t[1], t[2], 1]); }
/** Frame on a z-axis cylinder of radius r at angle th, height z: local y = outward normal, local z = cylinder axis. */
function skinFrame(r, th, z) {
  const c = Math.cos(th), s = Math.sin(th);
  return basis([s, -c, 0], [c, s, 0], [0, 0, 1], [r * c, r * s, z]);
}
/** Frame whose local y points along `dir` (unit), at `p`. */
function alignY(dir, p) {
  const y = V.norm(dir), ref = Math.abs(y[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const x = V.norm(V.cross(y, ref)), z = V.cross(x, y);
  return basis(x, y, z, p);
}
const ROT_Y_TO_Z = M4.rotX(Math.PI / 2);     // lathe axis (y) -> +z
const ROT_Y_TO_NZ = M4.rotX(-Math.PI / 2);   // lathe axis (y) -> -z
const ROT_Y_TO_X = M4.rotZ(-Math.PI / 2);    // lathe axis (y) -> +x
const ROT_Z_TO_X = M4.rotY(Math.PI / 2);     // module axis (z) -> +x
const ROT_Z_TO_NX = M4.rotY(-Math.PI / 2);   // module axis (z) -> -x

function orient(P, I, want) {
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    const g = V.cross([P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]]);
    const ctr = [(P[a] + P[b] + P[c]) / 3, (P[a + 1] + P[b + 1] + P[c + 1]) / 3, (P[a + 2] + P[b + 2] + P[c + 2]) / 3];
    if (V.dot(g, want(ctr)) < 0) { const tmp = I[t + 1]; I[t + 1] = I[t + 2]; I[t + 2] = tmp; }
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
  /** Flip triangles added since index-list position i0 whose winding disagrees with their vertex normals. */
  fix(i0) {
    const P = this.P, N = this.N, I = this.I;
    for (let t = i0; t < I.length; t += 3) {
      const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
      const g = V.cross([P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]]);
      if (g[0] * (N[a] + N[b] + N[c]) + g[1] * (N[a + 1] + N[b + 1] + N[c + 1]) + g[2] * (N[a + 2] + N[b + 2] + N[c + 2]) < 0) { const tmp = I[t + 1]; I[t + 1] = I[t + 2]; I[t + 2] = tmp; }
    }
  }
  /** Append a mesh, optionally transformed by M; paint(p, n, i) -> rgb (linear) or a fixed rgb array. */
  add(mesh, M, paint) {
    const P = mesh.positions, N = mesh.normals, cnt = P.length / 3, b = this.n;
    this.ensure(cnt);
    const nm = M ? M4.transpose(M4.invert(M)) : null;
    const fixed = Array.isArray(paint) ? paint : null;
    for (let i = 0; i < cnt; i++) {
      let p = [P[i * 3], P[i * 3 + 1], P[i * 3 + 2]], n = [N[i * 3], N[i * 3 + 1], N[i * 3 + 2]];
      if (M) {
        p = M4.transformPoint(M, p);
        n = V.norm([nm[0] * n[0] + nm[4] * n[1] + nm[8] * n[2], nm[1] * n[0] + nm[5] * n[1] + nm[9] * n[2], nm[2] * n[0] + nm[6] * n[1] + nm[10] * n[2]]);
      }
      const o = (b + i) * 3;
      this.P[o] = p[0]; this.P[o + 1] = p[1]; this.P[o + 2] = p[2];
      this.N[o] = n[0]; this.N[o + 1] = n[1]; this.N[o + 2] = n[2];
      const c = fixed || (paint ? paint(p, n, i) : (mesh.colors ? [mesh.colors[i * 3], mesh.colors[i * 3 + 1], mesh.colors[i * 3 + 2]] : [1, 1, 1]));
      this.C[o] = c[0]; this.C[o + 1] = c[1]; this.C[o + 2] = c[2];
      this.U[(b + i) * 2] = mesh.uvs ? mesh.uvs[i * 2] : 0; this.U[(b + i) * 2 + 1] = mesh.uvs ? mesh.uvs[i * 2 + 1] : 0;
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

/** Regular grid surface: pos(u, v) -> point, paint(u, v, p) -> rgb; wrap closes u; outward(centroid) -> direction. */
function gridMesh(nu, nv, wrap, pos, paint, outward) {
  const cols = wrap ? nu : nu + 1, n = cols * (nv + 1);
  const P = new Float32Array(n * 3), C = new Float32Array(n * 3), UV = new Float32Array(n * 2);
  for (let j = 0; j <= nv; j++) for (let i = 0; i < cols; i++) {
    const k = j * cols + i, u = i / nu, v = j / nv, p = pos(u, v);
    P[k * 3] = p[0]; P[k * 3 + 1] = p[1]; P[k * 3 + 2] = p[2]; UV[k * 2] = u; UV[k * 2 + 1] = v;
    const c = paint(u, v, p); C[k * 3] = c[0]; C[k * 3 + 1] = c[1]; C[k * 3 + 2] = c[2];
  }
  const I = new Uint32Array(nu * nv * 6);
  let t = 0;
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    const a = j * cols + i, b = j * cols + (wrap ? (i + 1) % nu : i + 1), c = b + cols, d = a + cols;
    I[t++] = a; I[t++] = b; I[t++] = c; I[t++] = a; I[t++] = c; I[t++] = d;
  }
  orient(P, I, outward);
  const m = { positions: P, normals: new Float32Array(n * 3), uvs: UV, colors: C, indices: I };
  E.computeNormals(m);
  m.bounds = E.computeBounds(P);
  return m;
}

/** Straight cylinder rod from a to b into a batch (smooth sides, optional flat caps). */
function rod(B, a, b, r, seg, c, caps = false) {
  const d = V.sub(b, a), L = V.len(d);
  if (L < 1e-6) return;
  const t = V.scale(d, 1 / L);
  const u = V.norm(V.cross(Math.abs(t[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], t)), w = V.cross(t, u);
  const i0 = B.n, k0 = B.I.length;
  for (let j = 0; j < seg; j++) {
    const ang = (j / seg) * TAU, n = V.add(V.scale(u, Math.cos(ang)), V.scale(w, Math.sin(ang)));
    B.vert(V.add(a, V.scale(n, r)), n, [j / seg, 0], c); B.vert(V.add(b, V.scale(n, r)), n, [j / seg, 1], c);
  }
  for (let j = 0; j < seg; j++) { const k = (j + 1) % seg; B.tri(i0 + 2 * j, i0 + 2 * k, i0 + 2 * k + 1); B.tri(i0 + 2 * j, i0 + 2 * k + 1, i0 + 2 * j + 1); }
  if (caps) for (const [p, s] of [[a, -1], [b, 1]]) {
    const nn = V.scale(t, s), ci = B.vert(p, nn, [0.5, 0.5], c), f = B.n;
    for (let j = 0; j < seg; j++) { const ang = (j / seg) * TAU; B.vert(V.add(p, V.scale(V.add(V.scale(u, Math.cos(ang)), V.scale(w, Math.sin(ang))), r)), nn, [0, 0], c); }
    for (let j = 0; j < seg; j++) B.tri(ci, f + j, f + (j + 1) % seg);
  }
  B.fix(k0);
}
/** Flat polygon (convex, ordered) with one normal into a batch. */
function poly(B, pts, n, c) {
  const k0 = B.I.length, i0 = B.n;
  for (const p of pts) B.vert(p, n, [0, 0], c);
  for (let k = 1; k < pts.length - 1; k++) B.tri(i0, i0 + k, i0 + k + 1);
  B.fix(k0);
}

/**
 * Panelled box (centred at the origin) built as one welded lattice: bevelled edges, sunk seams every `pitch`
 * (number or [x, y, z]), optional uniform `step` subdivision and a crinkle displacement (foil-wrapped boxes).
 * paint(p, seam) -> rgb.
 */
function panelBox(w, h, d, o = {}) {
  const half = [w / 2, h / 2, d / 2], r = Math.min(o.r ?? 0.003, w * 0.4, h * 0.4, d * 0.4);
  const inn = half.map((v) => Math.max(1e-5, v - r));
  const pitch = Array.isArray(o.pitch) ? o.pitch : [o.pitch ?? 0, o.pitch ?? 0, o.pitch ?? 0];
  const g = o.gap ?? 0.0011, step = o.step ?? 0;
  const ax = [], seamSets = [];
  for (let a = 0; a < 3; a++) {
    const S = new Set([-half[a], -(inn[a] + r * 0.62), -inn[a], -inn[a] + 0.0018, inn[a] - 0.0018, inn[a], inn[a] + r * 0.62, half[a]]);
    const seams = new Set();
    if (pitch[a] > 0) {
      const n = Math.max(1, Math.round((2 * inn[a]) / pitch[a])), s = (2 * inn[a]) / n;
      for (let k = 1; k < n; k++) {
        const c = -inn[a] + k * s;
        for (const off of [-g - 0.0016, -g, g, g + 0.0016]) S.add(c + off);
        S.add(c); seams.add(c.toFixed(7));
      }
    }
    if (step > 0) { const n = Math.max(1, Math.round((2 * inn[a]) / step)); for (let k = 1; k < n; k++) S.add(-inn[a] + (2 * inn[a] * k) / n); }
    ax.push([...S].filter((v) => v >= -half[a] - 1e-9 && v <= half[a] + 1e-9).sort((p, q) => p - q));
    seamSets.push(seams);
  }
  const L = ax.map((a) => a.length);
  const map = new Map(), Q = [], I = [], seamV = [];
  const vid = (i, j, k) => {
    const key = (i * L[1] + j) * L[2] + k;
    let v = map.get(key);
    if (v === undefined) {
      v = Q.length / 3; map.set(key, v); Q.push(ax[0][i], ax[1][j], ax[2][k]);
      seamV.push(seamSets[0].has(ax[0][i].toFixed(7)) || seamSets[1].has(ax[1][j].toFixed(7)) || seamSets[2].has(ax[2][k].toFixed(7)));
    }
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
  const nv = Q.length / 3, P = new Float32Array(nv * 3), C = new Float32Array(nv * 3);
  const crk = o.crinkle || 0, sd = (o.seed ?? 0) * 7.31;
  for (let v = 0; v < nv; v++) {
    const q = [Q[v * 3], Q[v * 3 + 1], Q[v * 3 + 2]];
    const c = [0, 1, 2].map((a) => Math.max(-inn[a], Math.min(inn[a], q[a])));
    const dv = [q[0] - c[0], q[1] - c[1], q[2] - c[2]], l = Math.hypot(dv[0], dv[1], dv[2]) || 1;
    const n = [dv[0] / l, dv[1] / l, dv[2] / l];
    let disp = seamV[v] ? -(o.groove ?? 0.0007) : 0;
    if (crk) disp += crk * crinkle3(c[0] + n[0] * r, c[1] + n[1] * r, c[2] + n[2] * r, sd);
    P[v * 3] = c[0] + n[0] * (r + disp); P[v * 3 + 1] = c[1] + n[1] * (r + disp); P[v * 3 + 2] = c[2] + n[2] * (r + disp);
    const col = o.paint ? o.paint([P[v * 3], P[v * 3 + 1], P[v * 3 + 2]], seamV[v]) : (seamV[v] ? COL.seam : [0.8, 0.8, 0.8]);
    C[v * 3] = col[0]; C[v * 3 + 1] = col[1]; C[v * 3 + 2] = col[2];
  }
  orient(Q, I, (ctr) => ctr);
  const m = { positions: P, normals: new Float32Array(nv * 3), uvs: new Float32Array(nv * 2), colors: C, indices: new Uint32Array(I) };
  E.computeNormals(m);
  m.bounds = E.computeBounds(P);
  return m;
}
/** Foil crinkle field (−1..1-ish): sharp ridged creases over a soft wrinkle. */
function crinkle3(x, y, z, sd) {
  const a = NZ.simplex3(x * 72 + sd, y * 72 - sd, z * 72);
  const b = NZ.simplex3(x * 150 - sd, y * 150, z * 150 + sd);
  const c = NZ.simplex3(x * 28, y * 28 + sd, z * 28);
  const ridge = 1 - Math.abs(a);
  return ridge * ridge * 0.9 + 0.35 * b + 0.5 * c - 0.45;
}

// ───────────────────────────── modules ─────────────────────────────
/** Quilted MMOD shell along z from z0 to z1: panel seams sunk, panels pillowed, per-panel tint. */
function moduleShell(r, z0, z1, o = {}) {
  const np = o.np ?? 12, L = z1 - z0, rows = Math.max(1, Math.round(L / (o.plen ?? 0.085))), pl = L / rows;
  const sub = 14, nu = np * sub, subV = Math.max(6, Math.round(pl / 0.0065)), nv = rows * subV;
  const R = rng(o.seed ?? 3), tints = [];
  for (let k = 0; k < np * rows; k++) {
    const q = R();
    let c = mul3(COL.white, R.r(0.93, 1.05));
    if (q < 0.18) c = mix3(c, COL.warm, R.r(0.4, 0.9));
    else if (q < 0.24) c = mul3(COL.grey, R.r(0.9, 1.25));
    tints.push(c);
  }
  const rot = o.rot ?? 0, arcP = (TAU * r) / np;
  const info = (u, v) => {
    const fu = (u * np) % 1, fv = (v * rows) % 1;
    const e = Math.min(Math.min(fu, 1 - fu) * arcP, Math.min(fv, 1 - fv) * pl);
    return { fu, fv, e, id: Math.min(np - 1, Math.floor(u * np + 1e-9)) + np * Math.min(rows - 1, Math.floor(v * rows + 1e-9)) };
  };
  return gridMesh(nu, nv, true, (u, v) => {
    const { fu, fv, e } = info(u, v), th = u * TAU + rot, z = z0 + v * L;
    const groove = 0.0016 * (1 - sm(0.0008, 0.0034, e));
    const pillow = 0.0024 * Math.sqrt(Math.max(0, Math.sin(Math.PI * fu) * Math.sin(Math.PI * fv)));
    const rr = r + pillow - groove;
    return [rr * Math.cos(th), rr * Math.sin(th), z];
  }, (u, v, p) => {
    const { e, id } = info(u, v);
    const g = 1 + 0.035 * NZ.simplex3(p[0] * 40, p[1] * 40, p[2] * 40);
    return mul3(tints[id], (0.45 + 0.55 * sm(0.0006, 0.0028, e)) * g);
  }, (c) => [c[0], c[1], 0]);
}
/** Crinkled foil patch over a z-axis cylinder (th0..th1, z0..z1), tucked down at its taped edges. */
function foilPatch(r, th0, th1, z0, z1, kind, seed) {
  const arc = (th1 - th0) * r, Lz = z1 - z0;
  const nu = Math.max(4, Math.ceil(arc / 0.0026)), nv = Math.max(4, Math.ceil(Lz / 0.0026));
  const base = kind === 'gold' ? COL.gold : COL.silver, sd = seed * 3.7;
  return gridMesh(nu, nv, false, (u, v) => {
    const th = th0 + (th1 - th0) * u, z = z0 + Lz * v;
    const edge = Math.min(u * arc, (1 - u) * arc, v * Lz, (1 - v) * Lz), tuck = sm(0, 0.009, edge);
    const rr = r + 0.0009 + tuck * (0.0042 + 0.0019 * crinkle3(Math.cos(th) * r, Math.sin(th) * r, z, sd));
    return [rr * Math.cos(th), rr * Math.sin(th), z];
  }, (u, v, p) => {
    const k = 0.82 + 0.18 * NZ.simplex3(p[0] * 30 + sd, p[1] * 30, p[2] * 30);
    return mul3(base, k);
  }, (c) => [c[0], c[1], 0]);
}
const BOLT = E.lathe([[0.0026, 0], [0.0024, 0.0009], [0.0016, 0.0015], [0, 0.0017]], { segments: 7 });
const BOLT_HEX = E.lathe([[0.0036, 0], [0.0036, 0.0014], [0.0022, 0.0022], [0, 0.0024]], { segments: 6 });

/** End cone + berthing ring at z, facing dir (±1), into the batches. */
function moduleEnd(K, r, z, dir, M) {
  const R0 = (dir > 0 ? ROT_Y_TO_Z : ROT_Y_TO_NZ), at = mulM(M, T([0, 0, z]), R0);
  const cone = E.lathe([[r, 0], [r * 0.997, 0.003], [r * 0.975, 0.009], [r * 0.9, 0.02], [r * 0.79, 0.032], [r * 0.7, 0.041], [r * 0.665, 0.044]], { segments: 112 });
  K.white.add(cone, at, (p, n) => mul3(COL.white, 0.86 + 0.06 * NZ.simplex3(p[0] * 50, p[1] * 50, p[2] * 50)));
  const ring = E.lathe([[r * 0.665, 0.044], [r * 0.665, 0.044], [r * 0.69, 0.046], [r * 0.69, 0.055], [r * 0.69, 0.055], [r * 0.64, 0.056], [r * 0.62, 0.062], [r * 0.62, 0.062], [r * 0.52, 0.062]], { segments: 112 });
  K.metal.add(ring, at, COL.alu);
  for (let k = 0; k < 24; k++) {
    const a = (k / 24) * TAU;
    K.metal.add(BOLT_HEX, mulM(at, alignY([Math.cos(a), 0, Math.sin(a)], [Math.cos(a) * r * 0.69, 0.0505, Math.sin(a) * r * 0.69])), COL.steel);
  }
}
/** Round window: raised frame + warm glass disc, on a z-axis cylinder (radius r) at (th, z). */
function addWindow(K, r, th, z, rw, M) {
  const F = mulM(M, skinFrame(r + 0.0015, th, z));
  const frame = E.lathe([[rw, 0.0042], [rw, 0.0042], [rw, 0.0005], [rw + 0.0035, -0.0012], [rw + 0.0062, 0.0016], [rw + 0.0062, 0.0035], [rw + 0.0045, 0.0055], [rw, 0.0055]], { segments: 40 });
  K.metal.add(frame, F, COL.steel);
  K.glass.add(E.lathe([[rw, 0.0035], [rw * 0.5, 0.0037], [0, 0.0038]], { segments: 40 }), F, COL.glass);
  for (let k = 0; k < 8; k++) { const a = (k / 8) * TAU + 0.2; K.metal.add(BOLT, mulM(F, T([Math.cos(a) * (rw + 0.0046), 0.0052, Math.sin(a) * (rw + 0.0046)])), COL.steel); }
}
/** Handrail on standoffs along z at angle th (on a z-axis cylinder of radius r). */
function addRail(K, r, th, za, zb, M) {
  const c = Math.cos(th), s = Math.sin(th);
  const at = (rr, z) => [rr * c, rr * s, z];
  const pts = [at(r + 0.001, za), at(r + 0.006, za + 0.001), at(r + 0.0115, za + 0.007), at(r + 0.012, za + 0.02)];
  for (let z = za + 0.05; z < zb - 0.04; z += 0.05) pts.push(at(r + 0.012, z));
  pts.push(at(r + 0.012, zb - 0.02), at(r + 0.0115, zb - 0.007), at(r + 0.006, zb - 0.001), at(r + 0.001, zb));
  K.rail.add(E.tube(pts, 0.0024, { radialSegments: 7, segments: Math.max(16, pts.length * 5), caps: false }), M, COL.rail);
  for (const z of [za, zb]) K.metal.add(E.lathe([[0.0042, 0], [0.0042, 0.0012], [0.003, 0.002], [0, 0.002]], { segments: 10 }), mulM(M, skinFrame(r, th, z)), COL.steel);
}
/**
 * A pressurised module along local z (z0..z1, radius r) transformed by M: quilted shell, end cones with berthing rings,
 * corner bolts, foil patches, windows and handrails.
 */
function addModule(K, o, M) {
  const r = o.r ?? R_M, CE = 0.062;
  const s0 = o.z0 + (o.cap0 ? CE : 0), s1 = o.z1 - (o.cap1 ? CE : 0);
  const np = o.np ?? 12, plen = o.plen ?? 0.085;
  K.white.add(moduleShell(r, s0, s1, { np, plen, seed: o.seed, rot: o.rot }), M);
  if (o.cap0) moduleEnd(K, r, s0, -1, M);
  if (o.cap1) moduleEnd(K, r, s1, 1, M);
  // fasteners at the blanket corners and mid edges
  const rows = Math.max(1, Math.round((s1 - s0) / plen)), pl = (s1 - s0) / rows;
  for (let i = 0; i < np; i++) for (let j = 0; j <= rows; j++) for (const h of [0, 0.5]) {
    if (h && j === rows) continue;
    const th = (i / np) * TAU + (o.rot ?? 0) + 0.006, z = s0 + (j + h) * pl;
    if (z < s0 + 0.004 || z > s1 - 0.004) continue;
    K.metal.add(BOLT, mulM(M, skinFrame(r - 0.0006, th, z)), COL.steel);
  }
  for (const f of o.mli || []) K[f.kind].add(foilPatch(r + (f.lift ?? 0), f.t0, f.t1, f.z0, f.z1, f.kind, (o.seed ?? 1) + f.t0 * 7), M);
  for (const w of o.windows || []) addWindow(K, r, w.th, w.z, w.rw ?? 0.016, M);
  for (const rl of o.rails || []) addRail(K, r, rl.th, rl.z0, rl.z1, M);
  for (const p of o.ports || []) addPort(K, r, p.th, p.z, M, p.capped);
}
/** Radial berthing port (CBM collar) on a z-axis cylinder at (th, z); capped ports get a cover with a grapple pin. */
function addPort(K, r, th, z, M, capped = true) {
  const F = mulM(M, skinFrame(0, th, z));
  const rp = 0.086;
  K.metal.add(E.lathe([[rp, r * 0.9], [rp, r + 0.018], [rp, r + 0.018], [rp + 0.006, r + 0.02], [rp + 0.006, r + 0.028], [rp + 0.006, r + 0.028], [rp - 0.004, r + 0.03]], { segments: 72 }), F, COL.alu);
  for (let k = 0; k < 16; k++) { const a = (k / 16) * TAU; K.metal.add(BOLT_HEX, mulM(F, alignY([Math.cos(a), 0, Math.sin(a)], [Math.cos(a) * (rp + 0.006), r + 0.024, Math.sin(a) * (rp + 0.006)])), COL.steel); }
  if (capped) {
    K.white.add(E.lathe([[rp - 0.004, r + 0.03], [rp - 0.01, r + 0.036], [rp * 0.5, r + 0.04], [0, r + 0.041]], { segments: 72 }), F, mul3(COL.white, 0.9));
    K.paint.add(E.lathe([[0.006, r + 0.041], [0.006, r + 0.058], [0.009, r + 0.06], [0, r + 0.061]], { segments: 12 }), F, COL.black);
  }
}

// ───────────────────────────── truss ─────────────────────────────
const NODE_BOX = panelBox(0.013, 0.013, 0.013, { r: 0.002, paint: () => COL.alu });
/** Square lattice girder along x (x0..x1) around the axis (y, z): longerons, battens, alternating diagonals, joint blocks. */
function lattice(B, x0, x1, y, z, hw, bays) {
  const xs = []; for (let k = 0; k <= bays; k++) xs.push(x0 + ((x1 - x0) * k) / bays);
  const cor = [[-hw, -hw], [hw, -hw], [hw, hw], [-hw, hw]];
  const P = (x, c) => [x, y + c[0], z + c[1]];
  for (const c of cor) rod(B, P(x0, c), P(x1, c), 0.0046, 8, COL.alu);
  xs.forEach((x, k) => {
    for (let f = 0; f < 4; f++) rod(B, P(x, cor[f]), P(x, cor[(f + 1) % 4]), 0.0031, 6, COL.alu);
    for (const c of cor) B.add(NODE_BOX, T(P(x, c)), COL.steel);
    if (k < bays) for (let f = 0; f < 4; f++) {
      const a = cor[f], b = cor[(f + 1) % 4], flip = (k + f) % 2;
      rod(B, P(x, flip ? a : b), P(xs[k + 1], flip ? b : a), 0.0026, 6, COL.steel);
    }
  });
}

// ───────────────────────────── solar wings ─────────────────────────────
/**
 * One wing pair in its gimbal frame: the mast runs along local z through the origin, the blankets lie in the x-z plane
 * (normal +y), wings reach ±z from 0.11 to `len`. Returns { cells (transmissive), frame (opaque) }.
 */
function wingPair(len = 1.0, seed = 1) {
  const cells = new Batch(), fr = new Batch(), R = rng(seed);
  const z0 = 0.11, nzc = 84, nxc = 8;
  const dark = [0.012, 0.018, 0.05], edge = [0.2, 0.15, 0.1], bus = [0.34, 0.24, 0.12];
  for (const w of [-1, 1]) {
    for (const [xa, xb] of [[-0.098, -0.012], [0.012, 0.098]]) {
      const cw = (xb - xa) / nxc, ch = (len - z0) / nzc;
      for (let j = 0; j < nzc; j++) {
        if (j % 12 === 11) {   // bus strip between cell panels
          const za = w * (z0 + j * ch), zb = w * (z0 + (j + 1) * ch);
          poly(cells, [[xa, 0, za], [xb, 0, za], [xb, 0, zb], [xa, 0, zb]], [0, 1, 0], bus);
          continue;
        }
        for (let i = 0; i < nxc; i++) {
          const x0 = xa + i * cw, x1 = x0 + cw, za = w * (z0 + j * ch), zb = w * (z0 + (j + 1) * ch);
          const ix = cw * 0.06, iz = ch * 0.07 * w;
          const k = R.r(0.8, 1.2), tint = [dark[0] * k * R.r(0.85, 1.25), dark[1] * k, dark[2] * k * R.r(0.9, 1.1)];
          const o = [[x0, 0, za], [x1, 0, za], [x1, 0, zb], [x0, 0, zb]];
          const n = [[x0 + ix, 0, za + iz], [x1 - ix, 0, za + iz], [x1 - ix, 0, zb - iz], [x0 + ix, 0, zb - iz]];
          for (let e = 0; e < 4; e++) poly(cells, [o[e], o[(e + 1) % 4], n[(e + 1) % 4], n[e]], [0, 1, 0], edge);
          poly(cells, n, [0, 1, 0], tint);
        }
      }
    }
    // blanket box at the root, tip bar, coilable mast between the blankets, guide wires along the outer edges
    fr.add(panelBox(0.215, 0.03, 0.042, { r: 0.004, pitch: [0.054, 0, 0], paint: (p, s) => s ? COL.seam : mul3(COL.gold, 0.9) }), T([0, 0, w * 0.085]));
    fr.add(panelBox(0.205, 0.011, 0.014, { r: 0.002, paint: () => COL.alu }), T([0, 0, w * (len + 0.007)]));
    const m = 0.0075, N = 46;
    const tri = [0, 1, 2].map((k) => [Math.cos((k / 3) * TAU + 0.5) * m, Math.sin((k / 3) * TAU + 0.5) * m]);
    for (const c of tri) rod(fr, [c[0], c[1], w * 0.1], [c[0], c[1], w * len], 0.0011, 5, COL.steel);
    for (let k = 0; k < N; k++) {
      const za = w * (0.1 + ((len - 0.1) * k) / N), zb = w * (0.1 + ((len - 0.1) * (k + 1)) / N);
      for (let e = 0; e < 3; e++) {
        const a = tri[e], b = tri[(e + 1) % 3];
        rod(fr, [a[0], a[1], za], [b[0], b[1], za], 0.0008, 4, COL.steel);
        rod(fr, [a[0], a[1], za], [b[0], b[1], zb], 0.0006, 4, COL.steel);
      }
    }
    for (const x of [-0.1, 0.1]) rod(fr, [x, 0.001, w * 0.106], [x, 0.001, w * len], 0.0007, 4, COL.alu);
  }
  // beta gimbal drum on the mast root
  fr.add(E.lathe([[0.03, -0.06], [0.03, 0.06], [0.03, 0.06], [0.0, 0.06]], { segments: 40 }), ROT_Y_TO_Z, COL.steel);
  fr.add(E.lathe([[0.0, -0.064], [0.036, -0.064], [0.036, -0.064], [0.036, -0.05], [0.036, -0.05], [0.03, -0.05]], { segments: 40 }), ROT_Y_TO_Z, COL.dark);
  return { cells: cells.mesh(), frame: fr.mesh() };
}
/** Aim a wing pair (alpha about the truss x axis, beta about its mast) so its normal points at n. */
function aimFor(n) { const nn = V.norm(n); return { alpha: Math.atan2(nn[2], nn[1]), beta: Math.asin(Math.max(-1, Math.min(1, -nn[0]))) }; }

// ───────────────────────────── station build ─────────────────────────────
function buildStation(seed) {
  const K = { white: new Batch(), metal: new Batch(), paint: new Batch(), gold: new Batch(), silver: new Batch(), rail: new Batch(), glass: new Batch(), rad: new Batch(), cells: new Batch() };
  const I = M4.identity();
  const R = rng(seed);

  // ── service module (aft, −z): big section, conical step, small section foil-wrapped, aft port, RCS quads ──
  addModule(K, { r: 0.142, z0: -0.82, z1: -0.5, cap1: true, seed: seed + 1, plen: 0.08,
    mli: [{ kind: 'gold', t0: 3.4, t1: 4.6, z0: -0.82, z1: -0.645 }, { kind: 'silver', t0: 0.95, t1: 2.2, z0: -0.735, z1: -0.565 }],
    rails: [{ th: 0.35, z0: -0.8, z1: -0.58 }, { th: 1.9, z0: -0.8, z1: -0.58 }, { th: -0.6, z0: -0.78, z1: -0.6 }],
    windows: [{ th: 0.05, z: -0.7, rw: 0.012 }] }, I);
  // conical transition from the big section to the small one (foil wrapped)
  K.gold.add(gridMesh(220, 22, true, (u, v) => {
    const th = u * TAU, z = -0.88 + 0.06 * v, r = 0.104 + (0.143 - 0.104) * sm(0, 1, v) + 0.0017 * crinkle3(Math.cos(th) * 0.12, Math.sin(th) * 0.12, z, 5);
    return [r * Math.cos(th), r * Math.sin(th), z];
  }, (u, v, p) => mul3(COL.gold, 0.82 + 0.18 * NZ.simplex3(p[0] * 30, p[1] * 30, p[2] * 30)), (c) => [c[0], c[1], 0]), I);
  K.silver.add(foilPatch(0.1, 0, TAU, -1.08, -0.88, 'silver', seed + 9), I);
  K.metal.add(E.lathe([[0.1, 0], [0.104, 0.002], [0.104, 0.008], [0.098, 0.01], [0.07, 0.022], [0.07, 0.022], [0.07, 0.036], [0.06, 0.038], [0.045, 0.04], [0, 0.04]], { segments: 96 }), mulM(T([0, 0, -1.08]), ROT_Y_TO_NZ), COL.alu);
  for (const [p, d] of THRUSTERS.slice(0, 3)) {
    // RCS quad: a block with four nozzles
    const F = alignY(d, V.sub(p, V.scale(d, 0.012)));
    K.metal.add(panelBox(0.026, 0.016, 0.026, { r: 0.003, paint: () => COL.steel }), F);
    for (const [a, b] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) K.metal.add(E.lathe([[0.0022, 0], [0.0026, 0.004], [0.0045, 0.011], [0.0042, 0.011]], { segments: 10 }), mulM(F, M4.rotZ(-a * 1.2), M4.rotX(b * 1.2), T([0, 0.006, 0])), COL.dark);
  }
  // small fixed solar wings on the service module (±x)
  for (const s of [-1, 1]) {
    const tilt = Math.atan2(SUN[2], SUN[1]);
    const Wm = mulM(T([s * 0.108, 0, -0.985]), M4.rotX(tilt));
    K.metal.add(panelBox(0.03, 0.02, 0.02, { r: 0.003, paint: () => COL.steel }), mulM(T([s * 0.112, 0, -0.985])));
    rod(K.metal, [s * 0.1, 0, -0.985], [s * 0.15, 0, -0.985], 0.004, 8, COL.alu);
    const pan = new Batch();
    for (let i = 0; i < 4; i++) {
      const xa = 0.045 + i * 0.105, xb = xa + 0.1;
      for (let a = 0; a < 6; a++) for (let b = 0; b < 4; b++) {
        const x0 = xa + (a * (xb - xa)) / 6, x1 = xa + ((a + 1) * (xb - xa)) / 6, z0 = -0.05 + b * 0.025, z1 = z0 + 0.025;
        const g = 0.0012, k = R.r(0.85, 1.15);
        poly(pan, [[x0 + g, 0, z0 + g], [x1 - g, 0, z0 + g], [x1 - g, 0, z1 - g], [x0 + g, 0, z1 - g]], [0, 1, 0], [0.012 * k, 0.017 * k, 0.05 * k]);
        poly(pan, [[x0, -0.0004, z0], [x1, -0.0004, z0], [x1, -0.0004, z1], [x0, -0.0004, z1]], [0, 1, 0], [0.34, 0.26, 0.16]);
      }
      rod(K.metal, [s * (0.15 + xa - 0.045), 0, -0.985], [s * (0.15 + xb - 0.045), 0, -0.985], 0.0024, 6, COL.alu);
    }
    const pm = pan.mesh();
    K.cells.add(pm, mulM(T([s * 0.105, 0, -0.985]), M4.rotX(tilt), s < 0 ? M4.rotY(Math.PI) : I));
  }

  // ── node 1 (radial ports; +x airlock, +y pylon, −y capped) ──
  addModule(K, { r: R_M, z0: -0.5, z1: -0.2, cap0: true, cap1: true, seed: seed + 2, np: 10,
    ports: [{ th: -Math.PI / 2, z: -0.35 }, { th: Math.PI, z: -0.35 }],
    rails: [{ th: 0.9, z0: -0.43, z1: -0.27 }, { th: 2.3, z0: -0.43, z1: -0.27 }, { th: -0.9, z0: -0.43, z1: -0.27 }] }, I);
  // airlock (+x): equipment lock + crew lock with an outward hatch
  addPort(K, R_M, 0, -0.35, I, false);
  const AL = mulM(T([0, 0, -0.35]), ROT_Z_TO_X);
  addModule(K, { r: 0.105, z0: 0.17, z1: 0.42, cap1: false, seed: seed + 3, np: 10, plen: 0.08,
    mli: [{ kind: 'silver', t0: 2.0, t1: 3.3, z0: 0.18, z1: 0.33 }],
    rails: [{ th: 1.2, z0: 0.2, z1: 0.4 }, { th: 2.4, z0: 0.2, z1: 0.4 }, { th: -1.4, z0: 0.2, z1: 0.4 }] }, AL);
  K.metal.add(E.lathe([[0.105, 0], [0.105, 0.006], [0.09, 0.02], [0.08, 0.026]], { segments: 96 }), mulM(AL, T([0, 0, 0.42]), ROT_Y_TO_Z), COL.alu);
  addModule(K, { r: 0.08, z0: 0.446, z1: 0.56, seed: seed + 4, np: 8, plen: 0.06, rails: [{ th: 1.6, z0: 0.455, z1: 0.55 }] }, AL);
  K.metal.add(E.lathe([[0.08, 0], [0.084, 0.002], [0.084, 0.008], [0.06, 0.01], [0.06, 0.012], [0, 0.0125]], { segments: 72 }), mulM(AL, T([0, 0, 0.56]), ROT_Y_TO_Z), COL.alu);
  K.paint.add(panelBox(0.07, 0.004, 0.07, { r: 0.002, pitch: 0.035, paint: (p, s) => s ? COL.seam : mul3(COL.white, 0.8) }), mulM(AL, T([0, 0, 0.574]), M4.rotX(Math.PI / 2)));
  // nitrogen / oxygen tanks strapped to the airlock
  for (const s of [-1, 1]) {
    const tk = E.lathe([[0, -0.05], [0.014, -0.048], [0.022, -0.04], [0.023, -0.03], [0.023, 0.03], [0.022, 0.04], [0.014, 0.048], [0, 0.05]], { segments: 40 });
    K.white.add(tk, mulM(AL, T([s * 0.075, -0.09, 0.29]), ROT_Y_TO_Z), mul3(COL.white, 0.95));
    for (const z of [0.255, 0.325]) rod(K.metal, mulPt(AL, [s * 0.05, -0.098, z]), mulPt(AL, [s * 0.1, -0.098, z]), 0.0022, 6, COL.steel);
  }

  // ── laboratory (−0.2..0.42): windows facing +x, foil saddle on top, handrails ──
  addModule(K, { r: R_M, z0: -0.2, z1: 0.42, cap0: true, cap1: true, seed: seed + 5,
    mli: [{ kind: 'gold', t0: 1.15, t1: 1.95, z0: -0.07, z1: 0.09 }, { kind: 'silver', t0: 3.75, t1: 4.55, z0: 0.0, z1: 0.24 }],
    windows: [{ th: 0.05, z: 0.04, rw: 0.019 }, { th: 0.05, z: 0.2, rw: 0.015 }, { th: -0.55, z: 0.12, rw: 0.012 }],
    rails: [{ th: 0.36, z0: -0.12, z1: 0.32 }, { th: -0.3, z0: -0.1, z1: 0.3 }, { th: 0.95, z0: -0.12, z1: 0.34 }, { th: 2.6, z0: -0.1, z1: 0.32 }, { th: -1.4, z0: -0.1, z1: 0.3 }] }, I);
  // pylon from the lab to the truss centre
  K.white.add(panelBox(0.17, 0.2, 0.15, { r: 0.006, pitch: 0.05, paint: (p, s) => s ? COL.seam : mul3(COL.white, 0.84 + 0.1 * Math.sin(p[0] * 90 + p[1] * 40)) }), T([0, 0.235, TRUSS.z]));

  // ── node 2 (+x cupola, −x side module), mating adapter, docking ring, docked capsule ──
  addModule(K, { r: R_M, z0: 0.42, z1: 0.7, cap0: true, cap1: true, seed: seed + 6, np: 10,
    ports: [{ th: Math.PI / 2, z: 0.56 }, { th: -Math.PI / 2, z: 0.56 }],
    rails: [{ th: 0.85, z0: 0.49, z1: 0.63 }, { th: -0.85, z0: 0.49, z1: 0.63 }, { th: 2.4, z0: 0.49, z1: 0.63 }] }, I);
  addPort(K, R_M, 0, 0.56, I, false);
  addPort(K, R_M, Math.PI, 0.56, I, false);
  // PMA: a crooked cone wrapped in silver foil
  K.silver.add(gridMesh(240, 40, true, (u, v) => {
    const th = u * TAU, z = 0.7 + 0.13 * v, r = 0.093 - 0.022 * v + 0.0018 * crinkle3(Math.cos(th) * 0.1, Math.sin(th) * 0.1, z, 11) * sm(0, 0.06, v) * sm(1, 0.94, v);
    return [r * Math.cos(th), r * Math.sin(th), z];
  }, (u, v, p) => mul3(COL.silver, 0.8 + 0.2 * NZ.simplex3(p[0] * 30, p[1] * 30 + 4, p[2] * 30)), (c) => [c[0], c[1], 0]), I);
  // docking adapter ring (IDA) with guide petals
  K.metal.add(E.lathe([[0.071, 0], [0.076, 0.002], [0.076, 0.03], [0.07, 0.032], [0.066, 0.034], [0.066, 0.04], [0.058, 0.042]], { segments: 96 }), mulM(T([0, 0, 0.828]), ROT_Y_TO_Z), COL.alu);
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * TAU + 0.3;
    K.metal.add(panelBox(0.022, 0.012, 0.004, { r: 0.0015, paint: () => COL.alu }), mulM(T([0, 0, 0.872]), M4.rotZ(a), T([0, 0.062, 0]), M4.rotX(-0.35)));
  }
  buildCapsule(K, 0.87, seed);
  // side module (−x) with an exposed pallet at its end
  const SM2 = mulM(T([0, 0, 0.56]), ROT_Z_TO_NX);
  addModule(K, { r: R_M, z0: 0.18, z1: 0.66, cap0: true, cap1: true, seed: seed + 7, rot: 0.13,
    mli: [{ kind: 'gold', t0: 1.3, t1: 2.25, z0: 0.3, z1: 0.48 }],
    windows: [{ th: Math.PI / 2 + 0.25, z: 0.42, rw: 0.013 }],
    rails: [{ th: 1.2, z0: 0.24, z1: 0.6 }, { th: 2.0, z0: 0.24, z1: 0.6 }, { th: 0.35, z0: 0.26, z1: 0.6 }, { th: -0.7, z0: 0.26, z1: 0.6 }] }, SM2);
  // pallet: a frame deck with foil-wrapped experiment boxes
  const PAL = mulM(SM2, T([0, 0, 0.75]));
  K.metal.add(panelBox(0.2, 0.026, 0.16, { r: 0.003, pitch: [0.05, 0, 0.04], paint: (p, s) => s ? COL.dark : COL.steel }), PAL);
  [[-0.05, 0.028, 0.045, 0.04, 0.05, 'gold'], [0.045, 0.035, 0.05, 0.05, 0.06, 'silver'], [0.0, -0.045, 0.06, 0.035, 0.045, 'silver']].forEach(([x, z, w, h, d, kind], i) => {
    K[kind].add(panelBox(w, h, d, { r: 0.004, step: 0.003, crinkle: 0.0016, seed: seed + 20 + i, paint: (p) => mul3(kind === 'gold' ? COL.gold : COL.silver, 0.85 + 0.15 * NZ.simplex3(p[0] * 40, p[1] * 40, p[2] * 40)) }),
      mulM(PAL, T([x, 0.013 + h / 2, z])));
  });
  rod(K.metal, mulPt(PAL, [-0.1, 0.02, -0.08]), mulPt(SM2, [-0.13, 0.02, 0.63]), 0.004, 8, COL.alu);
  rod(K.metal, mulPt(PAL, [0.1, 0.02, -0.08]), mulPt(SM2, [0.13, 0.02, 0.63]), 0.004, 8, COL.alu);

  // ── cupola on node 2 (+x) ──
  const cupola = buildCupola(K, mulM(T([0, 0, 0.56]), M4.rotZ(-Math.PI / 2), T([0, R_M + 0.024, 0])), seed);

  // ── truss: panelled centre, lattice to the rotary joints, rails, ORU boxes ──
  K.metal.add(panelBox(TRUSS.inner * 2, 0.152, 0.17, { r: 0.006, pitch: 0.042, paint: (p, s) => s ? COL.dark : mul3(COL.alu, 0.78 + 0.16 * Math.abs(Math.sin(Math.floor(p[0] / 0.042) * 12.9 + Math.floor(p[1] / 0.042) * 3.1))) }), T([0, TRUSS.y, TRUSS.z]));
  for (const s of [-1, 1]) {
    const xa = s * TRUSS.inner, xb = s * (TRUSS.sarj - 0.04);
    lattice(K.metal, Math.min(xa, xb), Math.max(xa, xb), TRUSS.y, TRUSS.z, TRUSS.hw, 6);
    // rotary joint (SARJ): ring drum with a gold race
    const J = mulM(T([s * TRUSS.sarj, TRUSS.y, TRUSS.z]), ROT_Y_TO_X);
    K.metal.add(E.lathe([[0.0, -0.035], [0.1, -0.035], [0.1, -0.035], [0.104, -0.03], [0.104, 0.03], [0.1, 0.035], [0.1, 0.035], [0, 0.035]], { segments: 96 }), J, COL.alu);
    K.gold.add(gridMesh(260, 18, true, (u, v) => { const th = u * TAU, y = -0.026 + 0.052 * v, r = 0.106 + 0.0016 * crinkle3(Math.cos(th) * 0.1, y, Math.sin(th) * 0.1, 3 + s) * sm(0, 0.1, v) * sm(1, 0.9, v); return [r * Math.cos(th), y, r * Math.sin(th)]; },
      (u, v, p) => mul3(COL.gold, 0.85 + 0.15 * NZ.simplex3(p[0] * 30, p[1] * 30, p[2] * 30)), (c) => [c[0], 0, c[2]]), J);
    // ORU boxes and a radiator root on the inboard lattice
    [[0.3, 0.02, 'silver'], [0.62, -0.02, 'gold'], [0.78, 0.02, 'silver']].forEach(([x, dz, kind], i) => {
      K[kind].add(panelBox(0.07, 0.05, 0.05, { r: 0.004, step: 0.003, crinkle: 0.0015, seed: seed + 40 + i * 3 + s, paint: (p) => mul3(kind === 'gold' ? COL.gold : COL.silver, 0.84 + 0.16 * NZ.simplex3(p[0] * 40, p[1] * 40, p[2] * 40)) }),
        T([s * x, TRUSS.y + TRUSS.hw + 0.031, TRUSS.z + dz]));
    });
    // mobile-transporter rails on the truss front face and a cable tray
    for (const dy of [-0.045, 0.045]) rod(K.metal, [s * TRUSS.inner, TRUSS.y + dy, TRUSS.z + TRUSS.hw + 0.008], [s * (TRUSS.sarj - 0.05), TRUSS.y + dy, TRUSS.z + TRUSS.hw + 0.008], 0.0035, 8, COL.steel, true);
    rod(K.paint, [s * TRUSS.inner, TRUSS.y - TRUSS.hw - 0.006, TRUSS.z - 0.03], [s * (TRUSS.sarj - 0.05), TRUSS.y - TRUSS.hw - 0.006, TRUSS.z - 0.03], 0.0038, 8, COL.black, true);
    buildRadiator(K, s, seed + 60 + s);
  }

  // ── antennas: Ku dish on a mast, S-band dish, whips ──
  const ku = buildDish(K, 0.075, mulM(T([0.12, TRUSS.y + 0.076, TRUSS.z]), M4.identity()), 0.15, V.norm([0.35, 1, 0.45]));
  buildDish(K, 0.036, T([-0.14, TRUSS.y + 0.076, TRUSS.z + 0.03]), 0.07, V.norm([-0.5, 1, 0.2]));
  for (const [p, d, l] of [[[0.07, 0.1, -1.0], [0.4, 1, -0.2], 0.16], [[-0.08, 0.09, -0.96], [-0.5, 1, 0.1], 0.13], [[0.0, -0.15, -0.33], [0.1, -1, 0.2], 0.12], [[-0.12, 0.1, 0.25], [-0.6, 1, 0], 0.1]]) {
    const b = V.add(p, V.scale(V.norm(d), l));
    rod(K.metal, p, b, 0.0016, 6, COL.alu);
    K.metal.add(E.icosphere({ radius: 0.0038, detail: 1 }), T(b), COL.alu);
    K.metal.add(panelBox(0.012, 0.008, 0.012, { r: 0.002, paint: () => COL.steel }), alignY(d, p));
  }

  // ── navigation light housings (domes are separate emissive items) ──
  const nav = { red: [-(TRUSS.sarj - 0.07), TRUSS.y + TRUSS.hw + 0.024, TRUSS.z], green: [TRUSS.sarj - 0.07, TRUSS.y + TRUSS.hw + 0.024, TRUSS.z], white: [-0.05, TRUSS.y + 0.076 + 0.12, TRUSS.z + 0.05] };
  for (const k of ['red', 'green']) { const p = nav[k]; rod(K.metal, [p[0], p[1] - 0.024, p[2]], [p[0], p[1] - 0.006, p[2]], 0.003, 8, COL.steel); K.metal.add(E.lathe([[0.008, 0], [0.008, 0.004], [0, 0.004]], { segments: 16 }), T([p[0], p[1] - 0.01, p[2]]), COL.dark); }
  rod(K.metal, [nav.white[0], TRUSS.y + 0.07, nav.white[2]], [nav.white[0], nav.white[1] - 0.004, nav.white[2]], 0.0024, 8, COL.steel);
  K.metal.add(E.lathe([[0.007, 0], [0.007, 0.003], [0, 0.003]], { segments: 16 }), T([nav.white[0], nav.white[1] - 0.007, nav.white[2]]), COL.dark);
  // arm pedestal on the truss top (mobile base)
  const armBase = [0.46, TRUSS.y + TRUSS.hw, TRUSS.z];
  K.metal.add(panelBox(0.13, 0.03, 0.15, { r: 0.004, pitch: 0.043, paint: (p, s) => s ? COL.dark : COL.alu }), T([armBase[0], armBase[1] + 0.015, armBase[2]]));
  K.white.add(E.lathe([[0.03, 0], [0.03, 0.02], [0.026, 0.024], [0.026, 0.03], [0, 0.03]], { segments: 40 }), T([armBase[0], armBase[1] + 0.03, armBase[2]]), COL.white);

  return { K, cupola, nav, armBase: [armBase[0], armBase[1] + 0.06, armBase[2]], kuTop: ku.mastTop };
}
function mulPt(M, p) { return M4.transformPoint(M, p); }

/** Dish antenna on a mast: returns { mastTop }. The dish faces `aim`. */
function buildDish(K, rd, M, mast, aim) {
  const base = mulPt(M, [0, 0, 0]), top = V.add(base, [0, mast, 0]);
  rod(K.metal, base, top, 0.0045, 10, COL.alu);
  K.metal.add(panelBox(0.026, 0.02, 0.026, { r: 0.003, paint: () => COL.steel }), T(top));
  const F = alignY(aim, V.add(top, V.scale(aim, 0.02)));
  const prof = [];
  for (let k = 0; k <= 10; k++) { const r = rd * (k / 10); prof.push([r, (r * r) / (4 * rd * 0.55)]); }
  prof.push([rd, (rd * rd) / (4 * rd * 0.55)], [rd * 1.02, (rd * rd) / (4 * rd * 0.55) - 0.002]);
  K.white.add(E.lathe(prof.slice().reverse().map(([r, y]) => [r, y]), { segments: 64 }), F, mul3(COL.white, 1.05));
  const back = prof.map(([r, y]) => [r, y - 0.0025]);
  K.metal.add(E.lathe(back, { segments: 64 }), F, COL.steel);
  const fy = rd * 0.45 + 0.01;
  for (let k = 0; k < 3; k++) { const a = (k / 3) * TAU; rod(K.metal, mulPt(F, [Math.cos(a) * rd * 0.9, (rd * 0.81) / 2.2, Math.sin(a) * rd * 0.9]), mulPt(F, [0, fy, 0]), 0.0011, 5, COL.alu); }
  K.metal.add(E.lathe([[0.0, -0.006], [0.006, -0.006], [0.006, 0.006], [0.0, 0.008]], { segments: 12 }), mulM(F, T([0, fy, 0])), COL.dark);
  return { mastTop: top };
}

/** Folding radiator wing hanging aft and down from the truss on side s (±1). */
function buildRadiator(K, s, seed) {
  const xr = s * 0.72, tilt = Math.PI - 0.44, root = [xr, TRUSS.y - TRUSS.hw - 0.012, TRUSS.z - 0.06];
  const dir = [0, Math.cos(tilt) * 0 - Math.sin(0.44), -Math.cos(0.44)];
  K.metal.add(E.lathe([[0, -0.03], [0.022, -0.03], [0.022, 0.03], [0, 0.03]], { segments: 32 }), mulM(T(root), ROT_Y_TO_X), COL.steel);
  const panel = panelBox(0.27, 0.007, 0.122, { r: 0.002, pitch: [0.0225, 0, 0], groove: 0.0006, paint: (p, sm_) => sm_ ? [0.5, 0.5, 0.5] : [0.82, 0.82, 0.8] });
  for (let k = 0; k < 6; k++) {
    const c = V.add(root, V.scale(dir, 0.08 + k * 0.134));
    K.rad.add(panel, mulM(T(c), M4.rotX(tilt)));
    if (k < 5) for (const dx of [-0.11, 0.11]) {
      const a = V.add(c, V.add([dx, 0, 0], V.scale(dir, 0.061))), b = V.add(c, V.add([dx, 0, 0], V.scale(dir, 0.073)));
      rod(K.metal, a, b, 0.0035, 8, COL.steel, true);
    }
  }
  for (const dx of [-0.13, 0.13]) rod(K.metal, V.add(root, [dx, 0, 0]), V.add(root, V.add([dx * 0.6, 0, 0], V.scale(dir, 0.03))), 0.003, 6, COL.alu);
  rod(K.metal, V.add(root, [-0.13, 0, 0]), V.add(root, [0.13, 0, 0]), 0.004, 8, COL.alu);
}

/** Cupola: base ring, hexagonal frustum of six trapezoid windows, top round window, opened shutters. F: local y = outward. */
function buildCupola(K, F, seed) {
  K.metal.add(E.lathe([[0.095, -0.02], [0.095, 0.0], [0.1, 0.0], [0.1, 0.008], [0.106, 0.008], [0.106, 0.05], [0.1, 0.05]], { segments: 96 }), F, COL.alu);
  K.white.add(E.lathe([[0.106, 0.012], [0.109, 0.014], [0.109, 0.046], [0.106, 0.049]], { segments: 96 }), F, mul3(COL.white, 0.95));
  const y0 = 0.05, y1 = 0.1, r0 = 0.105, r1 = 0.062;
  const hex = (r, y, k) => { const a = (k / 6) * TAU; return [Math.cos(a) * r, y, Math.sin(a) * r]; };
  const B = new Batch(), G = new Batch(), S = new Batch();
  for (let k = 0; k < 6; k++) {
    const b0 = hex(r0, y0, k), b1 = hex(r0, y0, k + 1), t0 = hex(r1, y1, k), t1 = hex(r1, y1, k + 1);
    const n = V.norm(V.cross(V.sub(t0, b0), V.sub(b1, b0))), nn = V.dot(n, [b0[0] + b1[0], 0, b0[2] + b1[2]]) < 0 ? V.scale(n, -1) : n;
    const L = (a, b, t) => V.lerp(a, b, t), q = (u, v) => L(L(b0, b1, u), L(t0, t1, u), v);
    const iu = 0.14, iv = 0.16;
    const outer = [q(0, 0), q(1, 0), q(1, 1), q(0, 1)], inner = [q(iu, iv), q(1 - iu, iv), q(1 - iu * 1.2, 1 - iv), q(iu * 1.2, 1 - iv)];
    for (let e = 0; e < 4; e++) poly(B, [outer[e], outer[(e + 1) % 4], inner[(e + 1) % 4], inner[e]], nn, mul3(COL.white, 0.9));
    const sink = V.scale(nn, -0.003);
    for (let e = 0; e < 4; e++) poly(B, [inner[e], inner[(e + 1) % 4], V.add(inner[(e + 1) % 4], sink), V.add(inner[e], sink)], V.norm(V.sub(V.scale(V.add(inner[e], inner[(e + 1) % 4]), 0.5), V.scale(V.add(inner[0], inner[2]), 0.5))), COL.steel);
    poly(G, inner.map((p) => V.add(p, sink)), nn, COL.glass);
    // shutter folded open, hanging off the bottom edge
    const h0 = q(0.12, 0), h1 = q(0.88, 0), down = V.norm(V.add(V.scale(nn, 0.75), [0, -0.66, 0]));
    const s0 = V.add(h0, V.scale(down, 0.045)), s1 = V.add(h1, V.scale(down, 0.045));
    const sn = V.norm(V.cross(V.sub(h1, h0), down));
    poly(S, [h0, h1, s1, s0], sn, mul3(COL.white, 0.86)); poly(S, [h0, s0, s1, h1], V.scale(sn, -1), mul3(COL.white, 0.6));
    for (const p of [h0, h1]) K.metal.add(E.icosphere({ radius: 0.0032, detail: 1 }), T(p), COL.steel);
  }
  // top ring and round window
  K.white.add(E.lathe([[r1 + 0.0005, y1], [0.06, y1 + 0.006], [0.05, y1 + 0.012], [0.05, y1 + 0.012], [0.04, y1 + 0.012]], { segments: 6 }), mulM(F, M4.rotY(0)), mul3(COL.white, 0.9));
  K.metal.add(E.lathe([[0.04, y1 + 0.012], [0.04, y1 + 0.009], [0.04, y1 + 0.009], [0.036, y1 + 0.009]], { segments: 48 }), F, COL.steel);
  K.glass.add(E.lathe([[0.036, y1 + 0.009], [0, y1 + 0.0095]], { segments: 48 }), F, COL.glass);
  K.white.add(B.mesh(), F); K.glass.add(G.mesh(), F); K.paint.add(S.mesh(), F);
  return { centre: mulPt(F, [0, 0.07, 0]), out: V.norm(V.sub(mulPt(F, [0, 1, 0]), mulPt(F, [0, 0, 0]))) };
}

/** Docked crew capsule along +z from z (docking face): nose with an opened lid, conical body, heat shield, trunk with fins. */
function buildCapsule(K, z, seed) {
  const F = mulM(T([0, 0, z]), ROT_Y_TO_Z);
  K.metal.add(E.lathe([[0.056, 0], [0.058, 0.004], [0.058, 0.012], [0.062, 0.014], [0.062, 0.02], [0.05, 0.02]], { segments: 80 }), F, COL.alu);
  // body: from the nose bulkhead out to the heat shield rim (white, black nose band)
  const body = [[0.05, 0.02], [0.07, 0.024], [0.08, 0.03], [0.084, 0.034], [0.09, 0.05], [0.103, 0.09], [0.116, 0.13], [0.126, 0.16], [0.13, 0.17], [0.131, 0.172]];
  K.white.add(E.lathe(body, { segments: 128 }), F, (p) => {
    const y = p[2] - z;
    return y < 0.036 ? mul3(COL.black, 1.4) : mul3([0.78, 0.78, 0.77], 0.96 + 0.04 * NZ.simplex3(p[0] * 60, p[1] * 60, p[2] * 60));
  });
  // seam lines and RCS ports on the body
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * TAU + Math.PI / 4;
    K.paint.add(panelBox(0.014, 0.004, 0.012, { r: 0.0015, paint: () => COL.black }), mulM(F, M4.rotY(-a), T([0.098, 0.105, 0]), M4.rotZ(-1.25)));
  }
  // capsule windows (warm)
  for (const a of [0.15, -0.5]) {
    const nrm = V.norm([Math.cos(a) * 0.95, 0.3, Math.sin(a) * 0.95]), p = [Math.cos(a) * 0.1065, 0.11, Math.sin(a) * 0.1065];
    const W = mulM(F, alignY(nrm, p));
    K.metal.add(E.lathe([[0.011, 0.0035], [0.011, 0.0], [0.016, 0.0], [0.016, 0.003], [0.011, 0.0035]], { segments: 24 }), W, COL.dark);
    K.glass.add(E.lathe([[0.011, 0.0025], [0, 0.0028]], { segments: 24 }), W, COL.glass);
  }
  // heat shield rim and trunk (half solar cells, half white radiator), fins
  K.paint.add(E.lathe([[0.131, 0.172], [0.133, 0.176], [0.128, 0.182], [0.12, 0.184]], { segments: 128 }), F, [0.08, 0.06, 0.05]);
  // trunk: an open cylinder with a rolled lip; inside, a dark recessed bulkhead with a ring frame
  K.white.add(E.lathe([[0.125, 0.182], [0.125, 0.33], [0.125, 0.33], [0.12, 0.334], [0.12, 0.334], [0.117, 0.33], [0.117, 0.33], [0.117, 0.26], [0.117, 0.26], [0.0, 0.26]], { segments: 128 }), F, (p) => {
    const a = Math.atan2(p[1], p[0]), y = p[2] - z;
    if (Math.hypot(p[0], p[1]) < 0.1185) return y > 0.262 ? [0.05, 0.05, 0.052] : mul3(COL.gold, 0.35);
    const cellSide = Math.sin(a) > 0;
    if (cellSide && y > 0.19 && y < 0.32) {
      const gx = Math.abs(((a * 20) % 1 + 1) % 1 - 0.5) < 0.06 || Math.abs((((y - 0.19) * 70) % 1) - 0.5) > 0.42;
      return gx ? [0.3, 0.26, 0.2] : [0.012, 0.016, 0.04];
    }
    return mul3([0.8, 0.8, 0.79], 0.94 + 0.06 * Math.sin(a * 24));
  });
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * TAU + 0.4;
    K.white.add(panelBox(0.04, 0.05, 0.005, { r: 0.002, paint: () => mul3(COL.white, 0.95) }), mulM(F, M4.rotY(-a), T([0.142, 0.3, 0]), M4.rotZ(0.25)));
  }
  // nose lid hinged open toward +y
  const lidH = mulM(F, T([0, 0.03, 0.084]), M4.rotX(-1.9));
  K.white.add(E.lathe([[0.0, 0.012], [0.05, 0.004], [0.062, 0.0], [0.064, -0.004], [0.06, -0.004], [0, 0.006]], { segments: 64 }), mulM(lidH, T([0, 0, -0.064])), (p) => mul3([0.78, 0.78, 0.77], 1));
  rod(K.metal, mulPt(F, [0, 0.03, 0.084]), mulPt(F, [0, 0.03, 0.072]), 0.004, 8, COL.steel, true);
}

// ───────────────────────────── robotic arm ─────────────────────────────
/** Arm parts (each in its own joint frame, booms along +x). */
function buildArm() {
  const W = [0.82, 0.81, 0.78], J = [0.5, 0.5, 0.52], D = [0.12, 0.12, 0.13];
  const joint = (B, M, r, l) => {
    B.add(E.lathe([[0, -l / 2], [r, -l / 2], [r, -l / 2 + 0.003], [r * 1.04, -l / 2 + 0.006], [r * 1.04, l / 2 - 0.006], [r, l / 2 - 0.003], [r, l / 2], [0, l / 2]], { segments: 40 }), M, J);
    B.add(E.lathe([[r * 1.045, -0.004], [r * 1.045, 0.004], [r * 1.045, 0.004], [r * 0.6, 0.005]], { segments: 40 }), M, D);
  };
  const boom = (B, x0, x1, r) => {
    B.add(E.lathe([[0, 0], [r * 1.25, 0], [r * 1.25, 0.012], [r, 0.016], [r, x1 - x0 - 0.016], [r * 1.25, x1 - x0 - 0.012], [r * 1.25, x1 - x0], [0, x1 - x0]], { segments: 40 }), mulM(T([x0, 0, 0]), M4.rotZ(-Math.PI / 2)), (p) => {
      const u = p[0] - x0;
      return (u > 0.03 && u < 0.034) || (u > x1 - x0 - 0.034 && u < x1 - x0 - 0.03) ? D : W;
    });
  };
  const yaw = new Batch(), b1 = new Batch(), b2 = new Batch(), wr = new Batch();
  // shoulder yaw joint (axis y) + shoulder pitch housing (axis z)
  joint(yaw, M4.identity(), 0.026, 0.05);
  joint(yaw, mulM(T([0, 0.05, 0]), ROT_Y_TO_Z), 0.026, 0.06);
  // upper boom + elbow housing
  boom(b1, 0.03, 0.41, 0.017);
  joint(b1, mulM(T([0.43, 0, 0]), ROT_Y_TO_Z), 0.024, 0.055);
  b1.add(panelBox(0.05, 0.02, 0.02, { r: 0.003, paint: () => J }), T([0.2, 0.024, 0]));
  // lower boom
  boom(b2, 0.03, 0.38, 0.016);
  joint(b2, mulM(T([0.4, 0, 0]), ROT_Y_TO_Z), 0.021, 0.05);
  b2.add(panelBox(0.032, 0.016, 0.016, { r: 0.003, paint: () => D }), T([0.34, 0.02, 0]));
  // wrist: roll joint, yaw joint, end effector with a camera and lamp
  joint(wr, mulM(T([0.035, 0, 0]), ROT_Y_TO_X), 0.02, 0.04);
  joint(wr, mulM(T([0.075, 0, 0])), 0.02, 0.045);
  wr.add(E.lathe([[0, 0], [0.024, 0], [0.026, 0.004], [0.026, 0.06], [0.022, 0.066], [0.018, 0.066], [0.018, 0.062], [0, 0.062]], { segments: 40 }), mulM(T([0.095, 0, 0]), M4.rotZ(-Math.PI / 2)), (p) => p[0] > 0.15 ? D : W);
  wr.add(panelBox(0.03, 0.018, 0.022, { r: 0.003, paint: () => J }), T([0.12, 0.035, 0]));
  wr.add(E.lathe([[0.0065, 0], [0.0065, 0.012], [0, 0.012]], { segments: 16 }), mulM(T([0.13, 0.035, 0]), M4.rotZ(-Math.PI / 2)), D);
  return { yaw: yaw.mesh(), b1: b1.mesh(), b2: b2.mesh(), wr: wr.mesh() };
}
function armPose(t, k = 1) {
  return {
    yaw: -1.42 + 0.07 * Math.sin(t * 0.13) * k,
    pitch: 0.36 + 0.05 * Math.sin(t * 0.11 + 1) * k,
    elbow: -1.58 + 0.08 * Math.sin(t * 0.17 + 2) * k,
    wrist: -0.55 + 0.12 * Math.sin(t * 0.21) * k,
    roll: 0.2 * Math.sin(t * 0.09) * k,
  };
}
function armMatrices(base, P) {
  const M0 = mulM(T(base), M4.rotY(P.yaw));
  const M1 = mulM(M0, T([0, 0.05, 0]), M4.rotZ(P.pitch));
  const M2 = mulM(M1, T([0.43, 0, 0]), M4.rotZ(P.elbow));
  const M3 = mulM(M2, T([0.4, 0, 0]), M4.rotZ(P.wrist), M4.rotX(P.roll));
  return { M0, M1, M2, M3 };
}

// ───────────────────────────── astronaut ─────────────────────────────
/** EVA suit (local: hips at the origin, y up, facing +z, ~0.18 tall before scaling). handL: local hand target. */
function buildAstronaut(handL) {
  const S = new Batch(), Vz = new Batch();
  const suit = [0.86, 0.86, 0.84], ring = [0.42, 0.42, 0.44], red = [0.5, 0.05, 0.04], dark = [0.1, 0.1, 0.11];
  S.add(panelBox(0.042, 0.05, 0.03, { r: 0.011, paint: () => suit }), T([0, 0.03, 0]));
  S.add(panelBox(0.044, 0.056, 0.024, { r: 0.006, pitch: [0, 0.028, 0], paint: (p, s) => s ? ring : mul3(suit, 0.96) }), T([0, 0.034, -0.026]));
  S.add(panelBox(0.026, 0.012, 0.011, { r: 0.003, paint: () => mul3(suit, 0.9) }), T([0, 0.024, 0.02]));
  S.add(E.icosphere({ radius: 0.0155, detail: 3 }), T([0, 0.071, 0.003]), suit);
  S.add(E.lathe([[0.012, -0.004], [0.015, 0], [0.015, 0.005], [0.012, 0.008]], { segments: 24 }), T([0, 0.056, 0.002]), ring);
  // gold visor cap facing +z
  const cap = []; for (let k = 0; k <= 8; k++) { const ph = (k / 8) * 1.05; cap.push([Math.sin(ph) * 0.0162, Math.cos(ph) * 0.0162]); }
  Vz.add(E.lathe(cap.reverse(), { segments: 32 }), mulM(T([0, 0.072, 0.003]), M4.rotX(Math.PI / 2)), COL.gold);
  const limb = (pts, r0, r1, col) => S.add(E.loft(pts, { radius: (u) => r0 + (r1 - r0) * u, radialSegments: 12, segments: 24 }), null, col);
  // left arm relaxed, right arm reaching for the rail
  limb([[-0.027, 0.046, 0], [-0.036, 0.022, 0.006], [-0.034, 0.0, 0.016]], 0.0075, 0.0062, suit);
  S.add(E.icosphere({ radius: 0.0066, detail: 2 }), T([-0.034, -0.004, 0.018]), ring);
  const sh = [0.027, 0.046, 0], hand = handL, mid = V.add(V.lerp(sh, hand, 0.5), [0.012, -0.012, -0.006]);
  limb([sh, mid, hand], 0.0075, 0.006, suit);
  S.add(E.icosphere({ radius: 0.0066, detail: 2 }), T(hand), ring);
  // legs with knee bend, boots and a red commander stripe on the left leg
  for (const s of [-1, 1]) {
    const pts = [[s * 0.011, 0.002, 0], [s * 0.013, -0.045, 0.01], [s * 0.012, -0.088, 0.0]];
    S.add(E.loft(pts, { radius: (u) => 0.0092 - 0.002 * u, radialSegments: 12, segments: 24 }), null, (p) => (s < 0 && p[0] < -0.0175 ? red : suit));
    S.add(panelBox(0.016, 0.014, 0.026, { r: 0.005, paint: () => dark }), T([s * 0.012, -0.096, 0.004]));
  }
  S.add(panelBox(0.04, 0.012, 0.028, { r: 0.005, paint: () => ring }), T([0, 0.002, 0]));
  return { suit: S.mesh(), visor: Vz.mesh() };
}

// ───────────────────────────── stars ─────────────────────────────
function buildStars(seed, count = 3600) {
  const R = rng(seed), P = [], N = [], U = [], C = [], I = [];
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  for (let s = 0; s < count; s++) {
    // uniform on the sphere, a little denser near a "galactic" band
    let d;
    for (;;) {
      d = V.norm([R.s(), R.s(), R.s()]);
      const band = Math.abs(V.dot(d, V.norm([0.3, 0.5, -0.8])));
      if (R() < 0.45 + 0.55 * Math.exp(-band * band * 12)) break;
    }
    const m = Math.pow(R(), 5.5);   // most stars faint, a few bright
    const bright = 0.16 + 4.0 * m, size = 1.0 + 1.6 * Math.sqrt(m), temp = R();
    const b = P.length / 3;
    for (const c of corners) { P.push(d[0] * 100, d[1] * 100, d[2] * 100); N.push(0, 1, 0); U.push(c[0], c[1]); C.push(bright, size, temp); }
    I.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  const m = { positions: new Float32Array(P), normals: new Float32Array(N), uvs: new Float32Array(U), colors: new Float32Array(C), indices: new Uint32Array(I) };
  m.bounds = E.computeBounds(m.positions);
  return m;
}
/** RCS puff particles: 4 thruster clusters × 28 particles (billboards). colour = (cluster, seed, seed2). */
function buildPuffs(seed) {
  const R = rng(seed), P = [], N = [], U = [], C = [], I = [];
  for (let k = 0; k < THRUSTERS.length; k++) for (let i = 0; i < 28; i++) {
    const b = P.length / 3, a = R(), c = R();
    for (const q of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { P.push(R.s(), R.s(), R.s()); N.push(0, 1, 0); U.push(q[0], q[1]); C.push(k, a, c); }
    // jitter vector is per particle: copy the first corner's to all four
    for (let q = 1; q < 4; q++) { P[(b + q) * 3] = P[b * 3]; P[(b + q) * 3 + 1] = P[b * 3 + 1]; P[(b + q) * 3 + 2] = P[b * 3 + 2]; }
    I.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  const m = { positions: new Float32Array(P), normals: new Float32Array(N), uvs: new Float32Array(U), colors: new Float32Array(C), indices: new Uint32Array(I) };
  m.bounds = { min: [-1, -1, -1], max: [1, 1, 1] };
  return m;
}

// ───────────────────────────── WGSL ─────────────────────────────
const SPACE_WGSL = /* wgsl */`
struct SpaceU {
  planet: vec4f,   // centre xyz, radius
  atmo: vec4f,     // atmosphere radius, surface spin, star gain, milky-way gain
  axis: vec4f,     // spin axis xyz, cloud spin
  tint: vec4f,     // rayleigh rgb, haze per unit path
  puffP: array<vec4f, 4>,   // nozzle xyz (world), start time
  puffD: array<vec4f, 4>,   // plume direction xyz, strength
};
@group(1) @binding(0) var<uniform> S: SpaceU;

fn ssHash(p: vec3f) -> f32 {
  var q = fract(p * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
fn ssNoise(p: vec3f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  let a = ssHash(i);
  let b = ssHash(i + vec3f(1.0, 0.0, 0.0));
  let c = ssHash(i + vec3f(0.0, 1.0, 0.0));
  let d = ssHash(i + vec3f(1.0, 1.0, 0.0));
  let e = ssHash(i + vec3f(0.0, 0.0, 1.0));
  let g = ssHash(i + vec3f(1.0, 0.0, 1.0));
  let h = ssHash(i + vec3f(0.0, 1.0, 1.0));
  let k = ssHash(i + vec3f(1.0, 1.0, 1.0));
  return mix(mix(mix(a, b, u.x), mix(c, d, u.x), u.y), mix(mix(e, g, u.x), mix(h, k, u.x), u.y), u.z);
}
fn ssFbm(p0: vec3f, oct: i32) -> f32 {
  var p = p0;
  var a = 0.5;
  var s = 0.0;
  for (var i = 0; i < oct; i++) {
    s += a * ssNoise(p);
    p = p * 2.03 + vec3f(3.1, 1.7, 5.3);
    a *= 0.5;
  }
  return s;
}
fn ssRot(v: vec3f, k: vec3f, ang: f32) -> vec3f {
  let c = cos(ang);
  let s = sin(ang);
  return v * c + cross(k, v) * s + k * dot(k, v) * (1.0 - c);
}
fn ssSphere(ro: vec3f, rd: vec3f, c: vec3f, r: f32) -> vec2f {
  let oc = ro - c;
  let b = dot(oc, rd);
  let h = b * b - (dot(oc, oc) - r * r);
  if (h < 0.0) { return vec2f(-1.0, -2.0); }
  let s = sqrt(h);
  return vec2f(-b - s, -b + s);
}

// planet surface at unit vector u (planet frame): rgb albedo, a = ocean mask; land height in .y of second value
fn ssSurface(u: vec3f, lat: f32) -> vec4f {
  // continents sized so a few coastlines fit in the visible cap (the station is only ~8 units above the surface)
  let w = vec3f(ssFbm(u * 4.0 + vec3f(7.1, 0.3, 2.2), 3), ssFbm(u * 4.0 + vec3f(1.3, 9.2, 4.4), 3), ssFbm(u * 4.0 + vec3f(5.5, 2.2, 8.8), 3));
  let h = ssFbm(u * 4.2 + (w - vec3f(0.5)) * 1.2, 7);
  let land = smoothstep(0.53, 0.545, h);
  let shelf = smoothstep(0.46, 0.53, h);
  var ocean = mix(vec3f(0.0035, 0.016, 0.05), vec3f(0.008, 0.06, 0.1), shelf * shelf);
  let m = ssFbm(u * 11.0 + vec3f(2.0), 4);
  let dry = smoothstep(0.42, 0.62, m + (0.5 - abs(lat)) * 0.25);
  var ground = mix(vec3f(0.035, 0.07, 0.025), vec3f(0.1, 0.11, 0.045), smoothstep(0.35, 0.55, m));
  ground = mix(ground, vec3f(0.36, 0.25, 0.13), dry * smoothstep(0.1, 0.45, 0.55 - abs(lat)));
  ground = mix(ground, vec3f(0.26, 0.25, 0.23), smoothstep(0.66, 0.74, h));
  var c = mix(ocean, ground, land);
  let ice = smoothstep(0.76, 0.84, abs(lat) + (m - 0.5) * 0.18);
  c = mix(c, vec3f(0.78, 0.82, 0.86), ice);
  return vec4f(c, (1.0 - land) * (1.0 - ice));
}
fn ssClouds(u: vec3f) -> f32 {
  // large-scale coverage (weather systems) x swirled detail
  let cov = ssFbm(u * 3.5 + vec3f(4.0, 1.0, 7.0), 3);
  let w = vec3f(ssFbm(u * 5.0 + vec3f(1.0, 4.0, 2.0), 3), ssFbm(u * 5.0 + vec3f(6.0, 2.0, 9.0), 3), 0.0);
  let c = ssFbm(u * 9.0 + vec3f(w.x, w.y, w.x - w.y) * 2.2, 7);
  return smoothstep(0.49, 0.6, c + (cov - 0.5) * 0.9);
}

struct SpOut { @builtin(position) pos: vec4f, @location(0) ndc: vec2f };
@vertex fn vs_space(@builtin(vertex_index) i: u32) -> SpOut {
  var p = array<vec2f, 3>(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0));
  var o: SpOut;
  o.pos = vec4f(p[i], 1.0, 1.0);
  o.ndc = p[i];
  return o;
}
@fragment fn fs_space(v: SpOut) -> @location(0) vec4f {
  let w = F.invViewProj * vec4f(v.ndc, 1.0, 1.0);
  let ro = F.camPos.xyz;
  let d = normalize(w.xyz / w.w - ro);
  let L = normalize(F.sunDir.xyz);
  let sunC = F.sunColor.rgb;
  let pc = S.planet.xyz;
  let Rp = S.planet.w;
  let Ra = S.atmo.x;
  let pix = 2.0 / (F.proj[1][1] * F.viewport.y);

  // deep space: faint galactic band + the sun with glare
  var bg = vec3f(0.0);
  let gN = normalize(vec3f(0.3, 0.5, -0.8));
  let band = exp(-pow(dot(d, gN) / 0.2, 2.0));
  let mw = ssFbm(d * 7.0, 5);
  bg += vec3f(0.5, 0.55, 0.75) * band * mw * mw * 0.02 * S.atmo.w;
  let cs = dot(d, L);
  bg += sunC * (smoothstep(0.99994, 0.99997, cs) * 12.0 + pow(sat(cs), 2000.0) * 0.6 + pow(sat(cs), 90.0) * 0.012);

  let oc = ro - pc;
  let b = dot(oc, d);
  let closest = sqrt(max(dot(oc, oc) - b * b, 0.0));
  let tc = -b;
  if (tc <= 0.0 || closest >= Ra) { return vec4f(bg, 1.0); }
  let ta = ssSphere(ro, d, pc, Ra);
  let edgeW = tc * pix * 0.75;
  let cover = smoothstep(-edgeW, edgeW, Rp - closest);

  // atmosphere seen past the limb: density by height of closest approach, lit by the sun there
  let cp = ro + d * tc;
  let nc = normalize(cp - pc);
  let mu = dot(nc, L);
  let ill = smoothstep(-0.22, 0.25, mu);
  let dusk = exp(-pow((mu - 0.02) / 0.13, 2.0));
  let hgt = sat((closest - Rp) / (Ra - Rp));
  let dens = exp(-hgt * 3.2) * (1.0 - hgt);
  let chord = max(ta.y - max(ta.x, 0.0), 0.0);
  let fwd = 1.0 + 2.0 * pow(sat(cs), 6.0);
  let airCol = (S.tint.rgb * ill + vec3f(1.0, 0.42, 0.16) * dusk * 0.5) * F.sunColor.w * 0.2 * fwd;
  var col = bg * (1.0 - dens * 0.9) + airCol * dens * (1.0 - exp(-chord * S.tint.w));

  if (cover > 0.0) {
    let tp = ssSphere(ro, d, pc, Rp);
    let t = select(tc, tp.x, tp.x > 0.0);
    let hp = ro + d * t;
    let n = normalize(hp - pc);
    let ax = normalize(S.axis.xyz);
    let u = ssRot(n, ax, S.atmo.y);
    let lat = dot(u, ax);
    let sf = ssSurface(u, lat);
    let cl = ssClouds(ssRot(n, ax, S.axis.w));
    let ndl = dot(n, L);
    let day = smoothstep(-0.06, 0.12, ndl);
    let alb = mix(sf.rgb, vec3f(0.78, 0.8, 0.84), cl);
    var c = alb * sunC * max(ndl, 0.0) * 0.42;
    c *= mix(vec3f(1.0), vec3f(1.0, 0.55, 0.3), exp(-pow(ndl / 0.12, 2.0)) * 0.7);
    // ocean sun glint
    let R = reflect(d, n);
    let rl = sat(dot(R, L));
    c += sunC * (pow(rl, 900.0) * 3.0 + pow(rl, 60.0) * 0.06) * sf.a * (1.0 - cl) * day;
    // night side: city lights on land
    let q = u * 900.0;
    let cell = floor(q);
    let jit = vec3f(ssHash(cell), ssHash(cell + vec3f(7.0)), ssHash(cell + vec3f(3.0, 11.0, 5.0)));
    let dd = length(q - cell - jit);
    let cluster = smoothstep(0.55, 0.7, ssFbm(u * 30.0, 3));
    let city = exp(-dd * dd * 26.0) * step(0.55, ssHash(cell + vec3f(2.0))) * cluster * (1.0 - sf.a) * (1.0 - day) * (1.0 - cl * 0.85);
    c += vec3f(1.0, 0.55, 0.22) * city * 0.6;
    // aerial haze along the path through the air
    let path = max(t - max(ta.x, 0.0), 0.0);
    let hz = 1.0 - exp(-path * S.tint.w);
    let mu2 = ndl;
    let hzCol = (S.tint.rgb * smoothstep(-0.22, 0.25, mu2) + vec3f(1.0, 0.42, 0.16) * exp(-pow((mu2 - 0.02) / 0.13, 2.0)) * 0.5) * F.sunColor.w * 0.2;
    c = c * (1.0 - hz) + hzCol * hz;
    col = mix(col, c, cover);
  }
  return vec4f(col, 1.0);
}

struct StOut { @builtin(position) pos: vec4f, @location(0) q: vec2f, @location(1) c: vec3f };
@vertex fn vs_star(@location(0) p: vec3f, @location(1) n: vec3f, @location(2) uv: vec2f, @location(3) col: vec3f) -> StOut {
  var o: StOut;
  let d = normalize(p);
  let ro = F.camPos.xyz;
  let oc = ro - S.planet.xyz;
  let b = dot(oc, d);
  let clo = sqrt(max(dot(oc, oc) - b * b, 0.0));
  var vis = 1.0;
  if (b < 0.0) { vis = smoothstep(S.planet.w + 0.2, S.atmo.x + 0.6, clo); }
  let wp = ro + d * 150.0;
  var cp = F.viewProj * vec4f(wp, 1.0);
  cp = vec4f(cp.xy + uv * col.y * 2.0 * F.viewport.zw * cp.w, cp.w, cp.w);
  if (vis <= 0.002 || cp.w <= 0.0) { cp = vec4f(0.0, 0.0, -2.0, 1.0); }
  o.pos = cp;
  o.q = uv;
  let tint = mix(vec3f(1.0, 0.72, 0.48), vec3f(0.72, 0.82, 1.0), col.z);
  o.c = mix(vec3f(1.0), tint, 0.55) * col.x * vis * S.atmo.z;
  return o;
}
@fragment fn fs_star(v: StOut) -> @location(0) vec4f {
  let r2 = dot(v.q, v.q);
  if (r2 > 1.0) { discard; }
  return vec4f(v.c * exp(-r2 * 4.5), 0.0);
}

struct PfOut { @builtin(position) pos: vec4f, @location(0) q: vec2f, @location(1) a: f32 };
@vertex fn vs_puff(@location(0) p: vec3f, @location(1) n: vec3f, @location(2) uv: vec2f, @location(3) col: vec3f) -> PfOut {
  var o: PfOut;
  let k = clamp(i32(col.x + 0.5), 0, 3);
  let P = S.puffP[k];
  let D = S.puffD[k];
  let age = F.camPos.w - P.w - col.y * 0.22;
  o.q = uv;
  o.a = 0.0;
  if (age < 0.0 || age > 2.2 || D.w <= 0.0) { o.pos = vec4f(0.0, 0.0, -2.0, 1.0); return o; }
  let dir = normalize(D.xyz + p * 0.42);
  let spd = 0.8 * (0.5 + col.z);
  let dist = spd * (1.0 - exp(-age * 1.6)) / 1.6;
  let c = P.xyz + dir * dist;
  let size = 0.012 + age * 0.09 * (0.6 + col.z * 0.6);
  let right = vec3f(F.view[0][0], F.view[1][0], F.view[2][0]);
  let up = vec3f(F.view[0][1], F.view[1][1], F.view[2][1]);
  o.pos = F.viewProj * vec4f(c + (right * uv.x + up * uv.y) * size, 1.0);
  o.a = exp(-age * 1.5) * smoothstep(0.0, 0.04, age) * D.w;
  return o;
}
@fragment fn fs_puff(v: PfOut) -> @location(0) vec4f {
  let r2 = dot(v.q, v.q);
  if (r2 > 1.0) { discard; }
  let L = normalize(F.sunDir.xyz);
  let lit = F.sunColor.rgb * 0.22 + vec3f(0.12, 0.18, 0.3) * 0.3;
  return vec4f(lit * exp(-r2 * 3.0) * v.a, 0.0);
}
`;

// ───────────────────────────── createSpaceStation ─────────────────────────────
/**
 * Build the space-station diorama into `scene`.
 * opts: seed (7), environment (true), planet (true; the space backdrop pass), stars (true), astronaut (true),
 *       spin (1; planet drift speed), glow (1; window / nav light strength), autoUpdate (true),
 *       planetGeom ({centre, radius, atmosphere} overrides of SPACE_STATION_DIMS.planet), extend (fn(K, {seed}): appends
 *       more structure to the batches before the meshes are made; used by scenes/space-station-extended.js)
 * Returns { update(t, dt), onPointer(event, viewport) -> false, dispose(), items, lights, ready, dims, vertexCount }.
 */
export function createSpaceStation(engine, scene, opts = {}) {
  const D = SPACE_STATION_DIMS, seed = opts.seed ?? 7;
  const H = [0, D.base + D.centre, 0];
  const items = [], lights = [], meshes = [];
  const add = (m, mat, tr = { position: H }) => { const it = scene.add(m, mat, tr); items.push(it); meshes.push(m); return it; };
  const addLight = (o) => {
    if (scene.lights.length >= 8) { console.warn('[space-station] light limit reached'); return null; }
    const l = scene.addLight(o); lights.push(l); return l;
  };
  const W = (p) => V.add(H, p);
  const glow = opts.glow ?? 1, spin = opts.spin ?? 1;

  const prevEnv = { ...scene.env }, prevShadow = { ...scene.shadow };
  if (opts.environment !== false) scene.setEnvironment(SPACE_STATION_ENV);
  // hard sun: crisp shadow edges; translucent wings still shadow almost fully
  Object.assign(scene.shadow, { enabled: true, softness: 1.1, transmissiveStrength: 0.85 });

  // ── static station ──
  const st = buildStation(seed);
  const K = st.K;
  // extended background (scenes/space-station-extended.js): more station structure appended to the same batches (same
  // materials) before the meshes are made; the block's own station above is untouched
  if (typeof opts.extend === 'function') opts.extend(K, { seed });
  add(K.white.mesh(), { color: '#FFFFFF', roughness: 0.7, specular: 0.8 });
  add(K.metal.mesh(), { color: '#FFFFFF', roughness: 0.36, metal: 1 });
  add(K.paint.mesh(), { color: '#FFFFFF', roughness: 0.55 });
  add(K.gold.mesh(), { color: '#FFFFFF', roughness: 0.26, metal: 1 });
  add(K.silver.mesh(), { color: '#FFFFFF', roughness: 0.2, metal: 1 });
  add(K.rail.mesh(), { color: '#FFFFFF', roughness: 0.42, clearcoat: 0.4 });
  add(K.rad.mesh(), { color: '#FFFFFF', roughness: 0.42, clearcoat: 0.35, clearcoatRoughness: 0.12 });
  add(K.glass.mesh(), { color: '#FFFFFF', roughness: 0.06, clearcoat: 1, clearcoatRoughness: 0.02, emissive: '#FFB26A', emissiveStrength: 1.1 * glow, castShadow: false });
  const cellMat = { color: '#FFFFFF', roughness: 0.24, clearcoat: 1, clearcoatRoughness: 0.035, transmission: 0.16, ior: 1.5, thickness: 0.02, refraction: 0.25, scatter: 0.2, doubleSided: true };
  add(K.cells.mesh(), { ...cellMat });

  // ── rotating outboard truss + four wing pairs ──
  // outboard segment in its alpha frame (origin on the truss axis at the rotary joint), built per side (no mirroring)
  const outMesh = (s) => {
    const B = new Batch();
    lattice(B, Math.min(0, s * 0.5), Math.max(0, s * 0.5), 0, 0, TRUSS.hw, 4);
    B.add(E.lathe([[0, -0.03], [0.08, -0.03], [0.08, 0.03], [0, 0.03]], { segments: 64 }), ROT_Y_TO_X, COL.alu);
    for (const x of WING_X) {
      B.add(panelBox(0.07, 0.17, 0.05, { r: 0.004, pitch: 0.04, paint: (p, sm_) => sm_ ? COL.dark : COL.steel }), T([s * (x - TRUSS.sarj - 0.03), 0, 0]));
    }
    B.add(panelBox(0.04, 0.12, 0.12, { r: 0.004, step: 0.003, crinkle: 0.0014, seed: 3 + s, paint: (p) => mul3(COL.gold, 0.85 + 0.15 * NZ.simplex3(p[0] * 40, p[1] * 40, p[2] * 40)) }), T([s * 0.5, 0, 0]));
    return B.mesh();
  };
  const pair = wingPair(1.0, seed + 5);
  const sides = [-1, 1].map((s) => {
    const root = [s * (TRUSS.sarj + 0.03), TRUSS.y, TRUSS.z];
    const out = add(outMesh(s), { color: '#FFFFFF', roughness: 0.36, metal: 1 }, { matrix: M4.identity() });
    const wings = WING_X.map(() => ({
      frame: add(pair.frame, { color: '#FFFFFF', roughness: 0.34, metal: 1 }, { matrix: M4.identity() }),
      cells: add(pair.cells, { ...cellMat }, { matrix: M4.identity() }),
    }));
    return { s, root, out, wings };
  });
  const aimN = (k) => V.norm(V.add(SUN, V.scale(VIEW0, k)));
  let mode = 0, aim = aimFor(aimN(ARRAY_MODES[0])), aimTo = { ...aim };
  const placeArrays = () => {
    for (const S of sides) {
      S.out.matrix = mulM(T(W(S.root)), M4.rotX(aim.alpha));
      WING_X.forEach((x, i) => {
        const M = mulM(T(W(S.root)), M4.rotX(aim.alpha), T([S.s * (x - TRUSS.sarj - 0.03), 0, 0]), M4.rotZ(aim.beta));
        S.wings[i].frame.matrix = M; S.wings[i].cells.matrix = M;
      });
    }
  };
  placeArrays();

  // ── robotic arm ──
  const arm = buildArm();
  const armMat = { color: '#FFFFFF', roughness: 0.5, specular: 0.9 };
  const armItems = { yaw: add(arm.yaw, armMat, { matrix: M4.identity() }), b1: add(arm.b1, armMat, { matrix: M4.identity() }), b2: add(arm.b2, armMat, { matrix: M4.identity() }), wr: add(arm.wr, armMat, { matrix: M4.identity() }) };
  const armBaseW = W(st.armBase);
  let armM = null;
  const placeArm = (t) => {
    armM = armMatrices(armBaseW, armPose(t));
    armItems.yaw.matrix = armM.M0; armItems.b1.matrix = armM.M1; armItems.b2.matrix = armM.M2; armItems.wr.matrix = armM.M3;
  };
  placeArm(0);

  // ── astronaut on EVA at the lab's +x handrail, tethered ──
  let astro = null;
  if (opts.astronaut !== false) {
    const railTh = 0.36, rr = R_M + 0.012;
    const grip = [rr * Math.cos(railTh), rr * Math.sin(railTh), 0.07];
    const sc = 0.78, R0 = mulM(M4.rotZ(0.3), M4.rotY(-1.12), M4.scaling([sc, sc, sc]));
    // the right hand holds the rail: put the shoulder one reach away from the grip, then the hips below it
    const shL = [0.027, 0.046, 0], reachL = V.scale(V.norm([0.25, -0.3, 0.9]), 0.05);
    const shW = V.sub(grip, V.sub(mulPt(R0, V.add(shL, reachL)), mulPt(R0, shL)));
    const body = V.sub(shW, mulPt(R0, shL));   // hub-local hips
    const M = mulM(T(body), R0);
    const handL = V.add(shL, reachL);
    const am = buildAstronaut(handL);
    const pivot = W(grip);
    const mats = { suit: { color: '#FFFFFF', roughness: 0.78 }, visor: { color: '#FFFFFF', roughness: 0.08, metal: 1, clearcoat: 1 } };
    const suit = add(am.suit, mats.suit, { matrix: M4.identity() }), visor = add(am.visor, mats.visor, { matrix: M4.identity() });
    // tether: from the waist in a loose zero-g loop to a hook further along the rail
    const waist = mulPt(M, [0.0, 0.0, -0.01]), hook = [rr * Math.cos(railTh), rr * Math.sin(railTh), 0.2];
    const tpts = [waist, V.add(waist, [0.03, -0.035, 0.02]), V.add(V.lerp(waist, hook, 0.5), [0.07, -0.02, 0.02]), V.add(hook, [0.04, 0.01, -0.03]), hook];
    add(E.tube(tpts, 0.0011, { radialSegments: 5, segments: 60 }), { color: '#D8D2C0', roughness: 0.7 });
    add(E.lathe([[0.003, 0], [0.003, 0.004], [0, 0.005]], { segments: 10 }), { color: '#808080', roughness: 0.4, metal: 1 }, { position: W(hook) });
    astro = { suit, visor, M0: mulM(T(H), M), pivot };
  }
  const placeAstro = (t) => {
    if (!astro) return;
    const sway = mulM(T(astro.pivot), M4.rotY(0.05 * Math.sin(t * 0.37)), M4.rotX(0.04 * Math.sin(t * 0.29 + 1)), T(V.scale(astro.pivot, -1)));
    const M = mulM(sway, astro.M0);
    astro.suit.matrix = M; astro.visor.matrix = M;
  };
  placeAstro(0);

  // ── navigation lights (emissive domes + paired point lights) and warm window light ──
  const navDef = [['red', '#FF2A1E', 0.05], ['green', '#2DFF6A', 0.05], ['white', '#FFFFFF', 0.09]];
  const nav = navDef.map(([k, c, I]) => {
    const p = W(st.nav[k]);
    const item = add(E.icosphere({ radius: k === 'white' ? 0.0075 : 0.0085, detail: 2 }), { color: '#202020', emissive: c, emissiveStrength: 1, castShadow: false, receiveShadow: false }, { position: p });
    const light = addLight({ type: 'point', position: p, color: c, intensity: 0, radius: 0.55, size: 0.01, haze: 0.9, hazeRadius: 0.1 });
    return { k, item, light, I };
  });
  const cupLight = addLight({ type: 'point', position: W(V.add(st.cupola.centre, V.scale(st.cupola.out, 0.05))), color: '#FFB066', intensity: 0.0025 * glow, radius: 0.2, size: 0.04 });
  const labLight = addLight({ type: 'point', position: W([R_M + 0.05, 0.004, 0.11]), color: '#FFB066', intensity: 0.0011 * glow, radius: 0.15, size: 0.03 });
  const lamp = addLight({ type: 'point', position: [0, 0, 0], color: '#DDE8FF', intensity: 0.008, radius: 0.45, size: 0.01, haze: 0.25, hazeRadius: 0.04 });

  // ── GPU: space backdrop, stars, RCS puffs ──
  const dev = engine.device;
  const starMesh = opts.stars === false ? null : buildStars(seed + 101);
  const puffMesh = buildPuffs(seed + 202);
  const U = new Float32Array(48);
  const ubuf = dev.createBuffer({ label: 'space-station', size: U.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const P = { ...D.planet, ...(opts.planetGeom || {}) }, ray = E.color('#2F6CFF');
  U.set([P.centre[0], P.centre[1], P.centre[2], P.radius], 0);
  U.set([P.atmosphere, 0, opts.stars === false ? 0 : 1, 1], 4);
  const ax = V.norm([0.9, 0.22, -0.4]);   // spin axis roughly level: the station flies over mid latitudes
  U.set([ax[0], ax[1], ax[2], 0], 8);
  U.set([ray[0], ray[1], ray[2], 0.085], 12);
  THRUSTERS.forEach(([p, d], i) => { const w = W(p); U.set([w[0], w[1], w[2], -100], 16 + i * 4); U.set([d[0], d[1], d[2], 0], 32 + i * 4); });
  const write = () => dev.queue.writeBuffer(ubuf, 0, U);
  write();

  const Sg = GPUShaderStage;
  const layout1 = dev.createBindGroupLayout({ label: 'space-station', entries: [{ binding: 0, visibility: Sg.VERTEX | Sg.FRAGMENT, buffer: { type: 'uniform' } }] });
  const bg1 = dev.createBindGroup({ layout: layout1, entries: [{ binding: 0, resource: { buffer: ubuf } }] });
  const playout = dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.frame, layout1] });
  let pSpace = null, pStar = null, pPuff = null, disposed = false;
  const report = (m) => { E.gpuErrors.push('space-station: ' + m); console.error('[space-station] ' + m); };
  const additive = { color: { srcFactor: 'one', dstFactor: 'one', operation: 'add' }, alpha: { srcFactor: 'zero', dstFactor: 'one', operation: 'add' } };
  const makePipe = async (label, mod, vs, fs, buffers, blend, depthCompare) => {
    dev.pushErrorScope('validation');
    let p = null;
    try {
      p = await dev.createRenderPipelineAsync({
        label, layout: playout,
        vertex: { module: mod, entryPoint: vs, buffers },
        fragment: { module: mod, entryPoint: fs, targets: [blend ? { format: engine.formats.color, blend } : { format: engine.formats.color }] },
        primitive: { cullMode: 'none' },
        depthStencil: { format: engine.formats.depth, depthWriteEnabled: false, depthCompare },
        multisample: { count: engine.formats.sampleCount },
      });
    } catch (e) { report(label + ' pipeline ' + (e.message || e)); p = null; }
    const err = await dev.popErrorScope();
    if (err) { report(label + ' pipeline ' + err.message); return null; }
    return p;
  };
  const ready = (async () => {
    const mod = dev.createShaderModule({ label: 'space-station', code: E.WGSL.frame + SPACE_WGSL });
    const info = await mod.getCompilationInfo();
    let bad = false;
    for (const m of info.messages) { const s = `wgsl ${m.type} L${m.lineNum}:${m.linePos} ${m.message}`; if (m.type === 'error') { bad = true; report(s); } else console.warn('[space-station] ' + s); }
    if (bad) return false;
    // one after another: error scopes are a stack
    const a = opts.planet === false ? null : await makePipe('space-backdrop', mod, 'vs_space', 'fs_space', [], null, 'less-equal');
    const b = starMesh ? await makePipe('space-stars', mod, 'vs_star', 'fs_star', [E.VERTEX_LAYOUT], additive, 'less-equal') : null;
    const c = await makePipe('space-puffs', mod, 'vs_puff', 'fs_puff', [E.VERTEX_LAYOUT], additive, 'less');
    if (disposed) return false;
    pSpace = a; pStar = b; pPuff = c;
    scene.changed();
    return (opts.planet === false || !!a) && !!c;
  })();

  const drawMesh = (p, pipe, mesh) => {
    const g = engine.upload(mesh);
    p.setPipeline(pipe); p.setVertexBuffer(0, g.vb); p.setIndexBuffer(g.ib, 'uint32'); p.drawIndexed(g.count);
  };
  const prevOpaque = scene.onOpaque, prevTrans = scene.onTransparent;
  const onOpaque = (ctx) => {
    if (prevOpaque) prevOpaque(ctx);
    if (disposed || (!pSpace && !pStar)) return;
    const p = ctx.pass;
    p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, bg1);
    // only where nothing was drawn (depth still at the far plane): the planet, then the stars on top of it
    if (pSpace) { p.setPipeline(pSpace); p.draw(3); }
    if (pStar && starMesh) drawMesh(p, pStar, starMesh);
  };
  let puffUntil = -1;
  const onTransparent = (ctx) => {
    if (prevTrans) prevTrans(ctx);
    if (disposed || !pPuff || ctx.time > puffUntil) return;
    const p = ctx.pass;
    p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, bg1);
    drawMesh(p, pPuff, puffMesh);
  };
  scene.onOpaque = onOpaque; scene.onTransparent = onTransparent;

  // ── per-frame ──
  const blink = (t, period, phase, on) => { const u = (((t + phase) % period) + period) % period; return u < on ? 1 : 0; };
  let lastT = null;
  const update = (t, dt) => {
    if (disposed || t === lastT) return;
    const step = lastT == null ? 0 : Math.min(0.1, Math.max(0, t - lastT));
    lastT = t;
    U[5] = t * 0.0032 * spin; U[11] = t * 0.0047 * spin;
    write();
    // wings slew toward the commanded attitude
    const da = aimTo.alpha - aim.alpha, db = aimTo.beta - aim.beta;
    if (Math.abs(da) > 1e-4 || Math.abs(db) > 1e-4) {
      const k = 1 - Math.exp(-step * 0.9), mx = 0.35 * step;
      aim.alpha += Math.max(-mx, Math.min(mx, da * k));
      aim.beta += Math.max(-mx, Math.min(mx, db * k));
      if (Math.abs(aimTo.alpha - aim.alpha) < 2e-4) aim.alpha = aimTo.alpha;
      if (Math.abs(aimTo.beta - aim.beta) < 2e-4) aim.beta = aimTo.beta;
      placeArrays();
    }
    placeArm(t); placeAstro(t);
    lamp.position = M4.transformPoint(armM.M3, [0.14, 0.035, 0]);
    // red / green: 1 s period short flashes (offset); white: double strobe
    const fr = [blink(t, 1.6, 0, 0.16), blink(t, 1.6, 0.8, 0.16), Math.max(blink(t, 2.2, 0, 0.06), blink(t, 2.2, 2.08, 0.06))];
    nav.forEach((n, i) => {
      const on = fr[i];
      n.item.material.emissiveStrength = (0.35 + on * 22) * glow;
      if (n.light) n.light.intensity = on * n.I * glow;
    });
  };
  const prevUpdate = scene.update;
  if (opts.autoUpdate !== false) scene.update = (t, dt) => { if (prevUpdate) prevUpdate(t, dt); update(t, dt); };
  update(0, 0);

  // ── tap: RCS puffs + the wings slew to the next attitude; never consumes the press (drag still orbits) ──
  let tapN = 0;
  const onPointer = (e, vp) => {
    if (disposed || !e || e.type !== 'pointerdown') return false;
    const now = engine.time;
    const pairs = [[0, 3], [1, 2], [2, 3], [0, 1]];
    for (const k of pairs[tapN % pairs.length]) { U[16 + k * 4 + 3] = now + (k === 3 ? 0.08 : 0); U[32 + k * 4 + 3] = 1; }
    tapN++;
    puffUntil = now + 2.6;
    mode = (mode + 1) % ARRAY_MODES.length;
    aimTo = aimFor(aimN(ARRAY_MODES[mode]));
    write();
    scene.changed(); vp?.invalidate?.();
    return false;
  };

  let vertexCount = 0;
  for (const it of items) vertexCount += it.mesh.positions.length / 3;
  if (starMesh) vertexCount += starMesh.positions.length / 3;
  vertexCount += puffMesh.positions.length / 3;

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    for (const it of items) scene.remove(it);
    for (const l of lights) if (l) scene.removeLight(l);
    if (scene.onOpaque === onOpaque) scene.onOpaque = prevOpaque || null;
    if (scene.onTransparent === onTransparent) scene.onTransparent = prevTrans || null;
    if (opts.autoUpdate !== false) scene.update = prevUpdate || null;
    if (opts.environment !== false) scene.setEnvironment(prevEnv);
    Object.assign(scene.shadow, prevShadow);
    ubuf.destroy();
    // vertex / index buffers the engine uploaded for this module's meshes
    const seen = new Set();
    for (const m of [...meshes, starMesh, puffMesh]) {
      if (!m || seen.has(m)) continue;
      seen.add(m);
      try { const g = engine.upload(m); g.vb.destroy(); g.ib.destroy(); } catch { }
    }
    scene.changed();
  };

  // parts: the rotating outboard arrays (the extended background continues them with the same attitude)
  const parts = { sides, pair, cellMat, aim: () => aim, root: H };
  return { update, onPointer, dispose, items, lights, ready, dims: D, vertexCount, parts };
}

/** Internals for offline checks (no GPU needed). */
export const _spaceStationInternal = { buildStation, wingPair, buildArm, buildAstronaut, buildStars, panelBox, moduleShell, foilPatch, SPACE_WGSL, aimFor,
  addModule, addPort, lattice, rod, poly, buildDish, buildCapsule, buildRadiator, Batch, COL, TRUSS, WING_X, R_M, SUN, mulM, T, alignY, crinkle3, gridMesh, NZ,
  ROT_Y_TO_Z, ROT_Y_TO_NZ, ROT_Y_TO_X, ROT_Z_TO_X, ROT_Z_TO_NX };
