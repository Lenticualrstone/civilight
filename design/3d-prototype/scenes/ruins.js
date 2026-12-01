// Civilight 3D prototype — diorama "폐허" (ruins), three variants on one shared old stone town.
// The same shallow rounded-square block as the coast (2.3 x 2.3, corner 0.24, no plinth, clean cut sides): a small walled
// temple precinct. A ruined round tower on a low hill (back-left), broken town walls of coursed ashlar with a gate arch,
// an arcade of three arches (one collapsed), a peristyle temple on a stepped platform (fluted columns, some standing with
// their architrave, others broken, drums fallen), two collapsed houses (rubble masonry with plaster patches and a tiled
// roof caved in; a low brick house), a paved plaza with a round fountain basin, stairs, rubble piles and fallen drums.
// Every wall is built block by block (rounded, chipped, weathered stones with missing blocks and stepped broken tops).
//
//   kind 'overgrown'    자연잠식 — nature has eaten the town: dense grass, moss and lichen on the stones, ivy curtains on
//                       the walls, trees growing out of the house, the tower top and the town wall with roots over stones,
//                       shrubs and flowers. Leaves sway in the wind (custom vertex shader); falling leaves and pollen.
//   kind 'flooded'      침수 — the town stands half under clear, green-grey water (coast CoastSim + WATER_WGSL): algae on
//                       submerged stones, a dark wet band at the waterline, waterweeds and reeds, floating planks and leaf
//                       rafts bobbing on the live surface, low mist. Tap the water for ripples.
//   kind 'supernatural' 초자연 — a glowing rift splits the plaza and the town is frozen mid-explosion: tower blocks, column
//                       drums, the architrave, roof tiles, voussoirs and paving stones hover and turn slowly in the air;
//                       glowing veins in cracked ash ground, rift lights, rising motes. Tap: the rift pulses and the
//                       floating pieces jolt upward.
//
//   import { createRuins, RUINS_DIMS } from './scenes/ruins.js';
//   const ruins = createRuins(engine, scene, { kind: 'flooded' });
//   // pointer: ruins.onPointer(pointerEvent, viewport) -> true when the press was consumed (flooded: it hit the water)
//   ruins.dispose();
//
// createRuins wires scene.update (chained) unless opts.autoUpdate === false; then call ruins.update(t, dt) yourself.
// Everything animates only while the viewport renders; make it live (engine.focus(vp)) for continuous motion.

import * as E from '../engine.js';
import { CoastSim, _coastInternal } from './coast.js';

const V = E.vec3;
const M4 = E.mat4;
const { WATER_WGSL } = _coastInternal;

// ───────────────────────────── layout (world units) ─────────────────────────────
export const RUINS_DIMS = {
  slab: { width: 2.3, depth: 2.3, radius: 0.24 },   // footprint (square, rounded corners)
  base: 0.012,      // world y of the block bottom
  ground: 0.42,     // plaza level above the block bottom (the tower hill rises to ~0.55)
  level: 0.525,     // flooded: still-water level above the block bottom (≈ 0.1 over the plaza)
  n: 200,           // terrain grid cells per side
  nx: 112, nz: 112, // water sim cells (flooded)
};
export const RUINS_KINDS = ['overgrown', 'flooded', 'supernatural'];

const ENVS = {
  // soft late-afternoon light from the front-left, warm sun, green-grey haze
  overgrown: { skyTop: '#1E3A56', skyHorizon: '#93A196', ground: '#161A13', sunDir: [-0.55, 0.6, 0.58], sunColor: '#FFE2B6',
    sunIntensity: 3.2, ambient: 1.3, softbox: 0.75, fog: 0.02, fogColor: '#55665F' },
  // overcast and misty: a weak high sun, bright grey sky, thick fog
  flooded: { skyTop: '#24323E', skyHorizon: '#8E9EA6', ground: '#141A20', sunDir: [-0.35, 0.86, 0.38], sunColor: '#E6EDF0',
    sunIntensity: 2.1, ambient: 1.7, softbox: 0.95, fog: 0.05, fogColor: '#5E6E78' },
  // dusk: dark violet zenith, teal horizon, a cold back light
  supernatural: { skyTop: '#1C1538', skyHorizon: '#3A6A7E', ground: '#0C0C14', sunDir: [0.3, 0.55, -0.62], sunColor: '#C8C0FF',
    sunIntensity: 2.4, ambient: 1.7, softbox: 0.6, fog: 0.03, fogColor: '#2A2A4A' },
};
export const RUINS_ENV = ENVS;

const PALETTES = {
  overgrown: { ashlar: '#B2A486', temple: '#CBC2AC', brick: '#8C6250', rubble: '#A29276', plaster: '#BDB197', wood: '#5E4A38',
    tile: '#A65A3E', soil: '#4C3F2F', grass: '#4E6C2B', grass2: '#6E8A38', moss: '#4F6B28', moss2: '#71883A', lichen: '#B8B37C',
    cut: '#57473A', floor: '#101310', bark: '#5F5143', barkDark: '#3D332A' },
  flooded: { ashlar: '#A59E8E', temple: '#BEB9AC', brick: '#8F5B47', rubble: '#968B78', plaster: '#C6BDAA', wood: '#5A4A3A',
    tile: '#94553E', soil: '#4C4535', grass: '#5A6B39', grass2: '#73804A', moss: '#55683A', moss2: '#6A7A44', lichen: '#AFAB86',
    silt: '#5E5A47', algae: '#45502D', slime: '#5D6C36', cut: '#4B463D', floor: '#0F151A',
    water: '#4AA096', shallow: '#5FA294' },
  supernatural: { ashlar: '#9E98A2', temple: '#B6B1BA', brick: '#7E5A54', rubble: '#8C8590', plaster: '#A6A1AA', wood: '#4E433C',
    tile: '#7E5048', soil: '#45414C', ash: '#5A5662', burnt: '#1B1820', cut: '#36323C', floor: '#0A0912',
    rift: '#5CF0E0', vein: '#B07CFF' },
};
export const RUINS_PALETTE = PALETTES;

// tower, temple, houses (slab-local x, z)
const TOWER = { x: -0.84, z: -0.84, R: 0.168, thick: 0.058, h: 0.62 };
const TEMPLE = { x: 0.6, z: -0.5, hx: 0.36, hz: 0.3, tier: 0.03, inset: 0.042 };
const HOUSE_A = { x0: -0.84, x1: -0.46, z0: 0.18, z1: 0.58, thick: 0.045, eave: 0.24, ridge: 0.1 };
const HOUSE_B = { x0: -0.36, x1: -0.06, z0: 0.62, z1: 0.94, thick: 0.042 };
const FOUNTAIN = { x: 0.18, z: 0.32, R: 0.13, r: 0.1, h: 0.06 };
const ARCADE = { z: -0.6, piers: [-0.52, -0.31, -0.1, 0.11], pw: 0.056, ph: 0.17 };
const CAM_A = Math.atan2(Math.cos(0.62), Math.sin(0.62));   // xz angle (atan2(z, x)) towards the default camera

// rift (supernatural): main crack from the front-right corner into the plaza, plus a branch
const RIFT_MAIN = [[1.02, 0.92], [0.8, 0.7], [0.6, 0.55], [0.44, 0.22], [0.3, 0.04], [0.06, -0.12], [-0.18, -0.16], [-0.36, -0.34]];
const RIFT_BRANCH = [[0.47, 0.3], [0.26, 0.56], [0.02, 0.66], [-0.16, 0.6]];

// ───────────────────────────── helpers ─────────────────────────────
const cl = (x) => Math.max(0, Math.min(1, x));
const sm = (a, b, x) => { const t = cl((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;
const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const mul3 = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const col = (h) => E.color(h);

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
/** Flip triangles so the geometric normal agrees with want(a, b, c) (a direction). */
function orient(P, I, want) {
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    const g = V.cross([P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]]);
    if (V.dot(g, want(I[t], I[t + 1], I[t + 2])) < 0) { const tmp = I[t + 1]; I[t + 1] = I[t + 2]; I[t + 2] = tmp; }
  }
}
const polyLens = new WeakMap();
function polyDist(pts, x, z) {   // distance to a polyline and the arc position (0..1) of the closest point
  let best = 1e9, bu = 0, acc = 0;
  let lens = polyLens.get(pts);
  if (!lens) {
    lens = [];
    for (let i = 0; i < pts.length - 1; i++) lens.push(Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]));
    lens.tot = lens.reduce((a, b) => a + b, 0);
    polyLens.set(pts, lens);
  }
  const tot = lens.tot;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1], dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz;
    const t = cl(((x - ax) * dx + (z - az) * dz) / L2), d = Math.hypot(x - ax - dx * t, z - az - dz * t);
    if (d < best) { best = d; bu = (acc + t * lens[i]) / tot; }
    acc += lens[i];
  }
  return [best, bu];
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
      const o = (b + i) * 3;
      this.P[o] = p[0]; this.P[o + 1] = p[1]; this.P[o + 2] = p[2];
      this.N[o] = n[0]; this.N[o + 1] = n[1]; this.N[o + 2] = n[2];
      const c = paint ? paint(p, n, i) : (mesh.colors ? [mesh.colors[i * 3], mesh.colors[i * 3 + 1], mesh.colors[i * 3 + 2]] : [1, 1, 1]);
      this.C[o] = c[0]; this.C[o + 1] = c[1]; this.C[o + 2] = c[2];
      const u = uvf ? uvf(p, n, i) : [0, 0];
      this.U[(b + i) * 2] = u[0]; this.U[(b + i) * 2 + 1] = u[1];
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

// ───────────────────────────── weathered stone blocks ─────────────────────────────
const NZ = E.makeNoise(4242);
function axisCoords(h, inner, k) {
  const out = [-h, -inner];
  for (let i = 1; i < k; i++) out.push(-inner + (2 * inner * i) / k);
  out.push(inner, h);
  return out;
}
/**
 * A dressed stone (centred at the origin): a rounded box sampled on a lattice (welded, smooth normals),
 * with surface roughness, chipped edges and corners, and an optional fracture plane `cut` [nx, ny, nz, d]
 * (everything beyond the plane is pressed onto it with a rough break).
 */
function stoneMesh(w, h, d, o = {}) {
  const r = Math.min(o.r ?? 0.0055, w * 0.42, h * 0.42, d * 0.42);
  const half = [w / 2, h / 2, d / 2], inn = half.map((v) => Math.max(1e-5, v - r));
  const seg = o.seg ?? 0.03;
  const ax = half.map((hv, a) => axisCoords(hv, inn[a], Math.max(1, Math.min(10, Math.round((2 * inn[a]) / seg)))));
  const L = ax.map((a) => a.length);
  const map = new Map(), Q = [], I = [];
  const vid = (i, j, k) => {
    const key = (i * L[1] + j) * L[2] + k;
    let v = map.get(key);
    if (v === undefined) { v = Q.length / 3; map.set(key, v); Q.push(ax[0][i], ax[1][j], ax[2][k]); }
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
  const sd = (o.seed ?? 0) * 13.37;
  const amp = o.amp ?? 0.0009, chip = o.chip ?? 0.0045, f1 = o.freq ?? 70;
  for (let v = 0; v < nv; v++) {
    const q = [Q[v * 3], Q[v * 3 + 1], Q[v * 3 + 2]];
    const c = [0, 1, 2].map((a) => Math.max(-inn[a], Math.min(inn[a], q[a])));
    const dv = [q[0] - c[0], q[1] - c[1], q[2] - c[2]], l = Math.hypot(dv[0], dv[1], dv[2]) || 1;
    const n = [dv[0] / l, dv[1] / l, dv[2] / l];
    const p = [c[0] + n[0] * r, c[1] + n[1] * r, c[2] + n[2] * r];
    let edge = -1;
    for (let a = 0; a < 3; a++) if (Math.abs(q[a]) > inn[a] + 1e-7) edge++;
    let disp = amp * (NZ.simplex3(p[0] * f1 + sd, p[1] * f1, p[2] * f1 - sd) + 0.5 * NZ.simplex3(p[0] * f1 * 2.3 - sd, p[1] * f1 * 2.3 + 3, p[2] * f1 * 2.3));
    if (edge > 0) disp -= chip * edge * Math.max(0, NZ.simplex3(p[0] * 38 + sd * 0.7, p[1] * 38 - 5, p[2] * 38 + sd) + 0.25);
    P[v * 3] = p[0] + n[0] * disp; P[v * 3 + 1] = p[1] + n[1] * disp; P[v * 3 + 2] = p[2] + n[2] * disp;
  }
  orient(Q, I, (a, b, c) => [Q[a * 3] + Q[b * 3] + Q[c * 3], Q[a * 3 + 1] + Q[b * 3 + 1] + Q[c * 3 + 1], Q[a * 3 + 2] + Q[b * 3 + 2] + Q[c * 3 + 2]]);
  if (o.cut) {
    const [cx, cy, cz, cd] = o.cut;
    for (let v = 0; v < nv; v++) {
      const p = [P[v * 3], P[v * 3 + 1], P[v * 3 + 2]], s = p[0] * cx + p[1] * cy + p[2] * cz;
      if (s > cd) {
        const rough = 0.004 * NZ.simplex3(p[0] * 60 + sd, p[1] * 60, p[2] * 60) + 0.003 * NZ.simplex3(p[0] * 150, p[1] * 150 + sd, p[2] * 150);
        const k = s - cd + rough;
        P[v * 3] -= cx * k; P[v * 3 + 1] -= cy * k; P[v * 3 + 2] -= cz * k;
      }
    }
  }
  const m = { positions: P, normals: new Float32Array(nv * 3), uvs: new Float32Array(nv * 2), colors: new Float32Array(nv * 3).fill(1), indices: new Uint32Array(I) };
  E.computeNormals(m);
  m.bounds = E.computeBounds(P);
  return m;
}
/** Bend a mesh in place: fn(p) -> new position; normals recomputed. */
function warp(m, fn) {
  const P = m.positions;
  for (let i = 0; i < P.length; i += 3) { const q = fn([P[i], P[i + 1], P[i + 2]]); P[i] = q[0]; P[i + 1] = q[1]; P[i + 2] = q[2]; }
  E.computeNormals(m);
  m.bounds = E.computeBounds(P);
  return m;
}

/**
 * A fluted column drum, y from 0 to h, radius R, `flutes` concave flutes with sharp arrises, worn ends.
 * brk > 0 breaks the top: a jagged fracture up to brk deep.
 */
function drumMesh(R, h, o = {}) {
  const flutes = o.flutes ?? 20, ns = o.ns ?? flutes * 5, sd = (o.seed ?? 0) * 7.1, brk = o.brk ?? 0;
  const rings = Math.max(3, Math.round(h / 0.012));
  const P = [], I = [];
  const rad = (th, y) => {
    const fr = ((th * flutes) / (Math.PI * 2)) % 1;
    let r = R * (1 - 0.06 * Math.sin(Math.PI * fr));
    r *= 1 + 0.012 * NZ.simplex3(Math.cos(th) * 3 + sd, y * 30, Math.sin(th) * 3);
    r -= 0.004 * Math.max(0, NZ.simplex3(Math.cos(th) * 6 - sd, y * 22 + sd, Math.sin(th) * 6) - 0.3);
    return r;
  };
  const topY = (th, rr = 1) => h - (brk > 0 ? brk * (0.55 + 0.45 * NZ.simplex3(Math.cos(th) * rr * 2.2 + sd, 7, Math.sin(th) * rr * 2.2)) : 0);
  // body rings: worn bevel at both ends
  for (let j = 0; j <= rings; j++) {
    const t = j / rings;
    for (let i = 0; i < ns; i++) {
      const th = (i / ns) * Math.PI * 2, yt = topY(th), y = t * yt;
      let r = rad(th, y);
      if (j === 0) r *= 0.955; else if (j === rings && !brk) r *= 0.955;
      P.push(Math.cos(th) * r, y, Math.sin(th) * r);
    }
  }
  for (let j = 0; j < rings; j++) for (let i = 0; i < ns; i++) {
    const a = j * ns + i, b = j * ns + ((i + 1) % ns), c = a + ns, d = b + ns;
    I.push(a, b, d, a, d, c);
  }
  orient(P, I, (a) => [P[a * 3], 0, P[a * 3 + 2]]);
  const body = { positions: new Float32Array(P), normals: new Float32Array(P.length), uvs: new Float32Array((P.length / 3) * 2), colors: new Float32Array(P.length).fill(1), indices: new Uint32Array(I) };
  E.computeNormals(body);
  // caps: bottom flat, top flat or broken (two inner rings with their own jag)
  const caps = [];
  for (const top of [false, true]) {
    const CP = [], CI = [];
    const y0 = top ? 0 : 0;
    const ringR = [1, 0.66, 0.33];
    for (let k = 0; k < 3; k++) for (let i = 0; i < ns; i++) {
      const th = (i / ns) * Math.PI * 2, rf = ringR[k];
      const rr = rad(th, top ? h : 0) * (k === 0 ? (top && brk ? 1 : 0.955) : rf * 0.955);
      const y = top ? (brk ? topY(th, rf) - (k ? 0.004 * k : 0) : h) : y0;
      CP.push(Math.cos(th) * rr, y, Math.sin(th) * rr);
    }
    const c = CP.length / 3;
    CP.push(0, top ? (brk ? h - brk * 0.6 : h) : 0, 0);
    for (let k = 0; k < 2; k++) for (let i = 0; i < ns; i++) {
      const a = k * ns + i, b = k * ns + ((i + 1) % ns);
      CI.push(a, b, b + ns, a, b + ns, a + ns);
    }
    for (let i = 0; i < ns; i++) CI.push(2 * ns + i, 2 * ns + ((i + 1) % ns), c);
    orient(CP, CI, () => [0, top ? 1 : -1, 0]);
    const m = { positions: new Float32Array(CP), normals: new Float32Array(CP.length), uvs: new Float32Array((CP.length / 3) * 2), colors: new Float32Array(CP.length).fill(1), indices: new Uint32Array(CI) };
    E.computeNormals(m);
    caps.push(m);
  }
  const m = E.mergeMeshes([body, ...caps]);
  return m;
}

// ───────────────────────────── ground ─────────────────────────────
function riftPolys(seed) {
  // jag the rift polylines with small zigzags
  const R = rng(seed + 77);
  const jag = (pts, amp) => {
    const out = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, az] = pts[i], [bx, bz] = pts[i + 1], dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz), nx = -dz / L, nz = dx / L;
      const k = Math.max(2, Math.round(L / 0.035));
      for (let j = 0; j < k; j++) { const t = j / k, o = j ? R.s() * amp : 0; out.push([ax + dx * t + nx * o, az + dz * t + nz * o]); }
    }
    out.push(pts[pts.length - 1]);
    return out;
  };
  return { main: jag(RIFT_MAIN, 0.014), branch: jag(RIFT_BRANCH, 0.01) };
}

function makeGround(kind, seed) {
  const n = E.makeNoise(seed);
  const G = RUINS_DIMS.ground;
  const rift = kind === 'supernatural' ? riftPolys(seed) : null;
  const o3 = { octaves: 3 }, o2 = { octaves: 2 };
  const raw = (x, z) => {
    const dm = Math.hypot(x - TOWER.x, z - TOWER.z);
    const hill = 0.135 * sm(0.66, 0.1, dm);                                       // tower hill
    const dip = -0.03 * sm(0.95, 0.15, Math.hypot(x - 0.8, z - 0.85));             // front-right hollow
    const roll = 0.011 * n.fbm2(x * 2.2 + 3, z * 2.2, o3) + 0.0028 * n.fbm2(x * 13, z * 13, o2);
    return G + hill + dip + roll;
  };
  // rift half width along the polyline (u 0..1), tapering at the ends
  const riftW = (u, main) => (main ? 0.05 : 0.028) * Math.pow(Math.sin(Math.PI * Math.min(1, Math.max(0, u * 0.98 + 0.01))), 0.6) * (0.8 + 0.4 * n.value2(u * 30, main ? 1 : 5) * 0.5 + 0.2);
  const riftInfo = (x, z) => {
    if (!rift) return { d: 9, w: 0, k: 0 };
    const [d1, u1] = polyDist(rift.main, x, z), [d2, u2] = polyDist(rift.branch, x, z);
    const w1 = riftW(u1, true), w2 = riftW(u2, false);
    const k1 = w1 > 0 ? d1 / w1 : 9, k2 = w2 > 0 ? d2 / w2 : 9;
    return k1 < k2 ? { d: d1, w: w1, k: k1 } : { d: d2, w: w2, k: k2 };
  };
  const height = (x, z) => {
    let y = raw(x, z);
    if (rift) {
      const r = riftInfo(x, z);
      if (r.k < 1.6) {
        const rim = 0.008 * sm(1.6, 1.0, r.k) * sm(0.6, 1.0, r.k);              // slightly heaved lips
        const depth = 0.085 * Math.pow(cl(1 - r.k), 0.6) * (0.85 + 0.15 * n.value2(x * 60, z * 60));
        y += rim - depth;
      }
    }
    return y;
  };
  // quantised cache for colouring (thousands of stone vertices ask for the rift distance)
  const cache = new Map();
  const riftInfoQ = (x, z) => {
    if (!rift) return { d: 9, w: 0, k: 9 };
    const key = Math.round(x * 250) * 4096 + Math.round(z * 250);
    let v = cache.get(key);
    if (!v) { v = riftInfo(Math.round(x * 250) / 250, Math.round(z * 250) / 250); cache.set(key, v); }
    return v;
  };
  return { height, raw, noise: n, rift, riftInfo, riftInfoQ };
}

function buildGrid() {
  const { slab, n } = RUINS_DIMS;
  const hw = slab.width / 2, hd = slab.depth / 2, r = slab.radius;
  const dx = slab.width / n, dz = slab.depth / n;
  const gx = [], gz = [];
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) { const [x, z] = rrProject(-hw + i * dx, -hd + j * dz, hw, hd, r); gx.push(x); gz.push(z); }
  const ring = [];
  for (let i = 0; i <= n; i++) ring.push(i);
  for (let j = 1; j <= n; j++) ring.push(j * (n + 1) + n);
  for (let i = n - 1; i >= 0; i--) ring.push(n * (n + 1) + i);
  for (let j = n - 1; j >= 1; j--) ring.push(j * (n + 1));
  return { n, hw, hd, r, dx, dz, gx, gz, ring };
}

/** Ground colour per variant (slab-local position, normal). */
function groundPainter(kind, ground, pal) {
  const n = ground.noise, L = RUINS_DIMS.level;
  const c = {}; for (const k in pal) if (typeof pal[k] === 'string' && pal[k][0] === '#') c[k] = col(pal[k]);
  return (x, y, z, ny) => {
    const v1 = n.value2(x * 18, z * 18), v2 = n.fbm2(x * 5 + 9, z * 5, { octaves: 3 });
    let out;
    if (kind === 'overgrown') {
      out = mix3(mix3(c.grass, c.grass2, cl(0.5 + 0.9 * v2)), c.moss, cl(0.4 - 0.6 * v1) * 0.5);
      out = mix3(out, c.soil, cl((0.8 - ny) / 0.2) * 0.8 + cl(-0.3 - v2) * 0.35);
    } else if (kind === 'flooded') {
      const below = L - y;
      if (below > 0.004) out = mix3(mix3(c.silt, c.algae, cl(0.45 + 0.8 * v2) * 0.75), mul3(c.silt, 0.7), cl((below - 0.06) / 0.1));
      else if (below > -0.03) out = mix3(mul3(c.soil, 0.62), c.soil, cl(-below / 0.03));
      else out = mix3(mix3(c.grass, c.grass2, cl(0.5 + v2)), c.soil, cl((0.8 - ny) / 0.2) * 0.8);
    } else {
      const crack = sm(0.05, 0.0, Math.abs(n.simplex2(x * 7 + 3, z * 7))) * 0.6 + sm(0.04, 0.0, Math.abs(n.simplex2(x * 17, z * 17 + 5))) * 0.4;
      out = mix3(c.ash, c.soil, cl(0.5 + 0.8 * v2));
      out = mul3(out, 1 - 0.55 * crack);
      const r = ground.riftInfoQ(x, z);
      out = mix3(out, c.burnt, sm(2.6, 1.0, r.k) * 0.85);
    }
    const v = 1 + 0.07 * v1;
    return [out[0] * v, out[1] * v, out[2] * v];
  };
}

function buildTerrain(ground, grid, kind, pal) {
  const H = ground.height, { gx, gz, n, hw, hd, r, dx } = grid;
  const paint = groundPainter(kind, ground, pal);
  const TP = [], TN = [], TU = [], TC = [];
  const e = dx * 0.7;
  for (let k = 0; k < gx.length; k++) {
    const x = gx[k], z = gz[k], y = H(x, z);
    const nn = V.norm([-(H(x + e, z) - H(x - e, z)) / (2 * e), 1, -(H(x, z + e) - H(x, z - e)) / (2 * e)]);
    TP.push(x, y, z); TN.push(...nn); TU.push(0, 0);
    TC.push(...paint(x, y, z, nn[1]));
  }
  const TI = [];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const q = j * (n + 1) + i; TI.push(q, q + 1, q + n + 2, q, q + n + 2, q + n + 1); }
  orient(TP, TI, () => [0, 1, 0]);
  const terrain = rawMesh(TP, TN, TU, TC, TI);
  // clean cut sides (no strata) blending into the top colour at the rim, plus a bottom cap
  const cutC = col(pal.cut), ring = grid.ring, RN = ring.length, ROWS = 8;
  const SP = [], SN = [], SU = [], SC = [], SI = [];
  for (let k = 0; k < RN; k++) {
    const q = ring[k], x = gx[q], z = gz[q], nn = rrNormal(x, z, hw, hd, r), top = H(x, z);
    const surf = [TC[q * 3], TC[q * 3 + 1], TC[q * 3 + 2]];
    for (let j = 0; j <= ROWS; j++) {
      const y = top * (1 - j / ROWS), g = (0.88 + 0.12 * y / top) * (1 + 0.035 * ground.noise.value2(x * 40 + z * 31, y * 55));
      SP.push(x, y, z); SN.push(...nn); SU.push(0, 0);
      SC.push(...mix3(surf, mul3(cutC, g), cl((top - y) / 0.02)));
    }
  }
  const RS = ROWS + 1;
  for (let k = 0; k < RN; k++) { const a = k * RS, b = ((k + 1) % RN) * RS; for (let j = 0; j < ROWS; j++) SI.push(a + j, a + j + 1, b + j + 1, a + j, b + j + 1, b + j); }
  orient(SP, SI, (a, b, c) => [SN[a * 3] + SN[b * 3] + SN[c * 3], 0, SN[a * 3 + 2] + SN[b * 3 + 2] + SN[c * 3 + 2]]);
  const cs = SP.length / 3, capI = [], capC = mul3(cutC, 0.6);
  SP.push(0, 0, 0); SN.push(0, -1, 0); SU.push(0, 0); SC.push(...capC);
  for (let k = 0; k < RN; k++) { const q = ring[k]; SP.push(gx[q], 0, gz[q]); SN.push(0, -1, 0); SU.push(0, 0); SC.push(...capC); }
  for (let k = 0; k < RN; k++) capI.push(cs, cs + 1 + k, cs + 1 + ((k + 1) % RN));
  orient(SP, capI, () => [0, -1, 0]);
  SI.push(...capI);
  return { terrain, skirt: rawMesh(SP, SN, SU, SC, SI) };
}

// ───────────────────────────── stone painter (weathering per variant) ─────────────────────────────
function makePainter(kind, ground, pal, seed) {
  const n = E.makeNoise(seed + 101), L = RUINS_DIMS.level;
  const c = {}; for (const k in pal) if (typeof pal[k] === 'string' && pal[k][0] === '#') c[k] = col(pal[k]);
  return (p, nn, tint, opt = {}) => {
    const [x, y, z] = p;
    let out = tint;
    const g = ground.raw(x, z), above = y - g;
    // common: speckle, grime near the ground, vertical rain streaks, dark undersides and crevices
    const speck = 1 + 0.07 * n.value3(x * 90, y * 90, z * 90) + 0.05 * n.value3(x * 23 + 4, y * 23, z * 23);
    const grime = 1 - 0.3 * sm(0.06, 0.0, above);
    const streak = 1 - 0.13 * sm(0.15, 0.75, n.value2((x + z) * 38, y * 3.2)) * (1 - Math.abs(nn[1]));
    const under = nn[1] < -0.4 ? 0.78 : 1;
    out = mul3(out, speck * grime * streak * under);
    if (kind === 'overgrown') {
      const nm = n.fbm3(x * 12, y * 12, z * 12, { octaves: 3 });
      let m = sm(0.2, 0.75, nn[1]) * sm(-0.25, 0.3, nm) + 0.7 * sm(0.07, 0.0, above) * sm(-0.1, 0.4, n.value3(x * 30, y * 30, z * 30));
      m += 0.35 * sm(0.3, 0.7, n.value3(x * 9 + 3, y * 9, z * 9)) * (1 - Math.abs(nn[1]));   // green weathering on faces
      m *= opt.moss ?? 1;
      out = mix3(out, mix3(c.moss, c.moss2, cl(0.5 + nm)), cl(m) * 0.9);
      const li = sm(0.56, 0.64, n.value3(x * 55, y * 55, z * 55));
      out = mix3(out, c.lichen, li * 0.55);
    } else if (kind === 'flooded') {
      const d = L - y;
      if (d > 0) {
        const a = cl(0.45 + 0.45 * n.fbm3(x * 14, y * 14, z * 14, { octaves: 2 }));
        out = mul3(mix3(out, c.algae, a * 0.75), 0.62 - 0.12 * sm(0.0, 0.08, d));
        out = mix3(out, c.slime, sm(0.012, 0.0, d) * 0.55);
      } else {
        const wet = sm(0.04 + 0.01 * n.value2((x + z) * 30, 2), 0.0, -d);
        out = mul3(out, 1 - 0.42 * wet);
        const m = sm(0.3, 0.8, nn[1]) * sm(0.0, 0.4, n.fbm3(x * 12, y * 12, z * 12, { octaves: 2 })) * sm(0.05, 0.1, -d);
        out = mix3(out, c.moss, m * 0.6);
      }
    } else {
      out = [out[0] * 0.9, out[1] * 0.92, out[2] * 1.02];
      const r = ground.riftInfoQ(x, z);
      out = mul3(out, 1 - 0.45 * sm(3.5, 1.0, r.k) * sm(0.15, 0.0, above));
    }
    return out;
  };
}

// ───────────────────────────── the town ─────────────────────────────
function buildTown(kind, ground, pal, seed) {
  const R = rng(seed * 7 + 1);
  const H = ground.raw, Hc = ground.height;
  const SUPER = kind === 'supernatural';
  const stone = new Batch(), wood = new Batch(), tile = new Batch();
  const solids = [], walls = [], floaters = [], piles = [], columns = [], paved = [];
  const paint = makePainter(kind, ground, pal, seed);
  const tints = {};
  for (const k of ['ashlar', 'temple', 'brick', 'rubble', 'plaster', 'wood', 'tile']) tints[k] = col(pal[k]);
  const tintOf = (k) => {
    const b = tints[k], v = 0.84 + 0.3 * R(), h = R.s() * 0.05;
    return [b[0] * v * (1 + h), b[1] * v, b[2] * v * (1 - h)];
  };
  const riftNear = (x, z, m = 0.02) => ground.rift && ground.riftInfo(x, z).d < ground.riftInfo(x, z).w + m;
  const solid = (x, z, hx, hz, yaw, bot, top) => solids.push({ x, z, hx, hz, yaw, bot, top });

  // place a stone: either fixed into the stone batch, or (supernatural) as a floating piece
  const put = (m, M, tint, opt = {}) => stone.add(m, M, (p, n) => paint(p, n, tint, opt));
  const block = (w, h, d, pos, rot = [0, 0, 0], o = {}) => {
    const m = stoneMesh(w, h, d, { seed: R() * 1000, ...o });
    const tint = o.tint || tintOf(o.mat || 'ashlar');
    if (o.float) { floatPiece(m, pos, rot, tint, o.float, o); return; }
    put(m, M4.trs(pos, rot), tint, o);
    if (!o.noSolid) solid(pos[0], pos[2], w / 2, d / 2, rot[1], pos[1] - h / 2, pos[1] + h / 2);
  };
  // a floating piece keeps its own local mesh (centred), painted at its rest place in the town
  function floatPiece(m, pos, rot, tint, fl, o = {}) {
    const M = M4.trs(pos, rot), nm = M4.transpose(M4.invert(M)), P = m.positions, N = m.normals, C = m.colors;
    for (let i = 0; i < P.length; i += 3) {
      const p = M4.transformPoint(M, [P[i], P[i + 1], P[i + 2]]);
      const n = V.norm([nm[0] * N[i] + nm[4] * N[i + 1] + nm[8] * N[i + 2], nm[1] * N[i] + nm[5] * N[i + 1] + nm[9] * N[i + 2], nm[2] * N[i] + nm[6] * N[i + 1] + nm[10] * N[i + 2]]);
      const c = o.paintFn ? o.paintFn(p, n) : paint(p, n, tint, o);
      C[i] = c[0]; C[i + 1] = c[1]; C[i + 2] = c[2];
    }
    floaters.push({ mesh: m, mat: o.fmat || 'stone', pos: V.add(pos, fl.lift || [0, 0, 0]), rot: V.add(rot, fl.turn || [0, 0, 0]),
      bob: fl.bob ?? R.r(0.006, 0.018), freq: R.r(0.25, 0.6), phase: R() * 6.28, spin: fl.spin || [R.s() * 0.06, R.s() * 0.08, R.s() * 0.06] });
  }
  // random lift/turn for a piece blown up from its place (supernatural)
  const blast = (k, out = [0, 0]) => ({ lift: [out[0] * k * 0.35 + R.s() * 0.012, 0.035 + k * R.r(0.55, 0.9), out[1] * k * 0.35 + R.s() * 0.012],
    turn: [R.s() * 0.6 * Math.min(1, k * 4), R.s() * 0.8, R.s() * 0.6 * Math.min(1, k * 4)] });

  // ── coursed wall between two points ──
  // w: { p0, p1, thick, ch (course height), len [min, max], top(s) -> local y of the broken top, openings [{s0, s1, y0, y1}],
  //      mat, rough (irregular courses), skip(s, yc) -> true to leave a block out (arches) }
  function wall(w) {
    const [x0, z0] = w.p0, [x1, z1] = w.p1, dx = x1 - x0, dz = z1 - z0, L = Math.hypot(dx, dz), ux = dx / L, uz = dz / L;
    const nx = -uz, nz = ux, yaw = Math.atan2(-uz, ux);
    let gmin = 9; for (let s = 0; s <= L; s += 0.02) gmin = Math.min(gmin, H(x0 + ux * s, z0 + uz * s));
    const y0 = gmin - 0.03, thick = w.thick;
    let maxTop = 0; for (let s = 0; s <= L; s += 0.01) maxTop = Math.max(maxTop, w.top(s));
    const rec = { ...w, L, ux, uz, nx, nz, yaw, y0, courses: [] };
    walls.push(rec);
    let yb = y0, c = 0;
    while (yb < maxTop) {
      const ch = w.rough ? R.r(w.ch * 0.75, w.ch * 1.2) : w.ch;
      let s = c % 2 ? -R.r(0.25, 0.6) * w.len[0] : 0;
      while (s < L - 0.005) {
        let len = R.r(w.len[0], w.len[1]);
        const s0 = Math.max(0, s), s1 = Math.min(L, s + len);
        s += len; len = s1 - s0;
        if (len < 0.012) continue;
        const sc = (s0 + s1) / 2, x = x0 + ux * sc, z = z0 + uz * sc, g = H(x, z), yc = yb + ch / 2;
        if (yb + ch < g - 0.012) continue;                      // buried footing
        const top = w.top(sc);
        if (yb + ch > top + 1e-4) {
          // supernatural: stones of the missing top hang in the air above their wall
          if (SUPER && w.blastK && yb < top + 0.14 && R() < w.blastK) {
            const k = yb + ch - top;
            block(len - 0.003, ch - 0.003, thick * R.r(0.9, 1), [x, yc, z], [R.s() * 0.02, yaw, R.s() * 0.02],
              { mat: w.mat, float: blast(k * 1.1 + 0.03, [nx * R.s(), nz * R.s()]), seg: 0.03 });
          }
          continue;
        }
        if (w.openings && w.openings.some((o) => s1 > o.s0 && s0 < o.s1 && yb + ch > o.y0 && yb < o.y1)) continue;
        if (w.skip && w.skip(sc, yc, s0, s1)) continue;
        const nearTop = top - (yb + ch) < ch * 1.3;
        if (yb > g + ch * 0.5 && R() < (nearTop ? (w.missTop ?? 0.22) : (w.miss ?? 0.02))) continue;
        const j = R.s() * 0.0025, bw = len - R.r(0.0022, 0.004), bh = ch - R.r(0.0022, 0.0045), bd = thick * R.r(0.9, 1.0);
        block(bw, bh, bd, [x + nx * j, yc, z + nz * j], [R.s() * 0.015, yaw + R.s() * 0.025, R.s() * 0.015],
          { mat: w.mat, seg: w.seg ?? 0.03, chip: w.chip, r: w.r, cut: nearTop && R() < 0.3 ? [R.s() * 0.5, 1, R.s() * 0.5, bh * R.r(0.05, 0.4)] : null });
      }
      rec.courses.push(yb);
      yb += ch; c++;
    }
    return rec;
  }
  const profile = (p0, p1, hMin, hMax, breaches = [], fseed = 0) => {
    const L = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]), ux = (p1[0] - p0[0]) / L, uz = (p1[1] - p0[1]) / L;
    return (s) => {
      const x = p0[0] + ux * s, z = p0[1] + uz * s;
      let h = mix(hMin, hMax, cl(0.5 + 0.9 * ground.noise.fbm2(s * 2.4 + fseed, fseed * 3, { octaves: 3 })));
      h += 0.025 * ground.noise.value2(s * 14 + fseed, 1);
      for (const [a, b, hb] of breaches) h = mix(h, hb, sm(a - 0.06, a, s) * (1 - sm(b, b + 0.06, s)));
      return H(x, z) + h;
    };
  };

  // ── tower: round, coursed, broken open towards the camera, door and slits ──
  {
    const T = TOWER, ch = 0.034, Rm = T.R - T.thick / 2;
    let gmin = 9; for (let a = 0; a < 6.3; a += 0.2) gmin = Math.min(gmin, H(T.x + Math.cos(a) * T.R, T.z + Math.sin(a) * T.R));
    const y0 = gmin - 0.03, gtop = H(T.x, T.z);
    const adiff = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
    const top = (th) => gtop + T.h * (0.42 + 0.58 * sm(0.5, 1.9, adiff(th, CAM_A + 0.25))) + 0.05 * ground.noise.value2(th * 3, 4) - 0.02;
    const doorA = CAM_A - 0.75, slits = [[CAM_A + 1.9, 0.3], [CAM_A - 2.1, 0.42], [CAM_A + 3.0, 0.2]];
    const nB = Math.round((2 * Math.PI * Rm) / 0.075);
    for (let c = 0, yb = y0; yb < gtop + T.h + 0.06; c++, yb += ch) {
      const off = (c % 2) * Math.PI / nB;
      for (let i = 0; i < nB; i++) {
        const th = off + (i / nB) * Math.PI * 2, tp = top(th), yc = yb + ch / 2;
        const gx = T.x + Math.cos(th) * T.R, gz = T.z + Math.sin(th) * T.R;
        if (yb + ch < H(gx, gz) - 0.012) continue;
        const arcL = (2 * Math.PI * Rm) / nB - 0.0035;
        const mk = (o = {}) => {
          const m = stoneMesh(arcL, ch - 0.003, T.thick * R.r(0.92, 1), { seed: R() * 1000, seg: 0.03, ...o });
          return warp(m, ([lx, ly, lz]) => { const a = th + lx / Rm, rr = Rm + lz; return [Math.cos(a) * rr, ly, Math.sin(a) * rr]; });
        };
        if (yb + ch > tp) {
          if (SUPER && yb < tp + 0.24 && R() < 0.5) {
            const k = yb + ch - tp, m = mk(), P = m.positions, ox = Math.cos(th) * Rm, oz = Math.sin(th) * Rm;
            for (let q = 0; q < P.length; q += 3) { P[q] -= ox; P[q + 2] -= oz; }   // pivot at the stone's own centre
            m.bounds = E.computeBounds(P);
            floatPiece(m, [T.x + ox, yc, T.z + oz], [0, 0, 0], tintOf('ashlar'), { lift: [Math.cos(th) * (0.015 + k * 0.22), 0.04 + k * 0.75, Math.sin(th) * (0.015 + k * 0.22)], turn: [R.s() * 0.25, R.s() * 0.3, R.s() * 0.25] });
          }
          continue;
        }
        const doorH = H(T.x + Math.cos(doorA) * T.R, T.z + Math.sin(doorA) * T.R) + 0.17;
        if (adiff(th, doorA) < 0.3 && yb < doorH) continue;
        if (slits.some(([a, y]) => adiff(th, a) < 0.14 && yb > gtop + y - 0.001 && yb < gtop + y + 0.09)) continue;
        if (tp - (yb + ch) < ch * 1.2 && R() < 0.25) continue;
        const m = mk({ cut: tp - (yb + ch) < ch * 1.5 && R() < 0.35 ? [R.s() * 0.4, 1, R.s() * 0.4, ch * R.r(0.05, 0.35)] : null });
        put(m, M4.trs([T.x, yc + R.s() * 0.001, T.z], [0, 0, 0]), tintOf('ashlar'));
        solid(T.x + Math.cos(th) * Rm, T.z + Math.sin(th) * Rm, arcL / 2, T.thick / 2, Math.atan2(-Math.cos(th), -Math.sin(th)), yb, yb + ch);
      }
    }
    // lintel over the door, rubble inside, fallen blocks at the broken side
    const dl = H(T.x + Math.cos(doorA) * T.R, T.z + Math.sin(doorA) * T.R) + 0.17;
    const lm = warp(stoneMesh(0.16, 0.034, T.thick + 0.006, { seed: 3, seg: 0.03 }), ([lx, ly, lz]) => { const a = doorA + lx / Rm, rr = Rm + lz; return [Math.cos(a) * rr, ly, Math.sin(a) * rr]; });
    put(lm, M4.trs([T.x, dl + 0.019, T.z], [0, 0, 0]), tintOf('ashlar'));
    piles.push({ x: T.x, z: T.z, r: Rm - 0.02, h: 0.06, n: 26, mat: 'ashlar' });
    const ra = CAM_A + 0.55;
    piles.push({ x: T.x + Math.cos(ra) * (T.R + 0.1), z: T.z + Math.sin(ra) * (T.R + 0.1), r: 0.12, h: 0.06, n: SUPER ? 14 : 34, mat: 'ashlar', big: true });
    walls.push({ tower: true, ...T, y0, top });
  }

  // ── town walls ──
  const backP0 = [-0.675, -0.975], backP1 = [0.9, -0.985];
  const backTop = profile(backP0, backP1, 0.1, 0.3, [[0.6, 0.78, 0.035], [1.2, 1.32, 0.06]], 1.3);
  wall({ p0: backP0, p1: backP1, thick: 0.075, ch: 0.034, len: [0.055, 0.1], top: backTop, mat: 'ashlar', blastK: 0.35, ivy: [[0.08, 0.5, 1], [0.85, 1.15, 1], [1.35, 1.5, 1]] });
  piles.push({ x: backP0[0] + 0.69, z: -0.9, r: 0.1, h: 0.05, n: 30, mat: 'ashlar', big: true });
  const leftP0 = [-0.975, -0.675], leftP1 = [-0.985, 0.92];
  const gate = { s0: 0.43, s1: 0.61 }, gateMid = (gate.s0 + gate.s1) / 2, gateR = (gate.s1 - gate.s0) / 2;
  const gateImpost = H(-0.98, leftP0[1] + gateMid) + 0.17;
  const leftTop0 = profile(leftP0, leftP1, 0.12, 0.28, [[1.12, 1.28, 0.04]], 4.1);
  const leftTop = (s) => Math.max(leftTop0(s), Math.abs(s - gateMid) < gateR + 0.12 ? gateImpost + gateR + 0.07 : 0);
  wall({ p0: leftP0, p1: leftP1, thick: 0.075, ch: 0.034, len: [0.055, 0.1], top: leftTop, mat: 'ashlar', blastK: 0.3,
    skip: (s, yc) => Math.abs(s - gateMid) < gateR + 0.004 && (yc < gateImpost || Math.hypot(s - gateMid, yc - gateImpost) < gateR + 0.042),
    ivy: [[0.1, 0.35, -1], [0.75, 1.1, -1], [1.3, 1.55, -1]] });
  piles.push({ x: -0.88, z: 0.53, r: 0.09, h: 0.045, n: 24, mat: 'ashlar', big: true });
  // gate arch voussoirs (plane x = const, spanning along z)
  arch([-0.98, gateImpost, leftP0[1] + gateMid], [0, 0, 1], [1, 0, 0], gateR, gateR + 0.04, 9, 0.075, 'ashlar', null);
  const frontP0 = [-0.92, 0.985], frontP1 = [-0.5, 0.99];
  wall({ p0: frontP0, p1: frontP1, thick: 0.06, ch: 0.034, len: [0.05, 0.09], top: profile(frontP0, frontP1, 0.03, 0.1, [], 7.7), mat: 'ashlar', blastK: 0.2 });

  // ── arch helper: voussoirs on a half circle. c: [x, yImpost, z], u: span direction, dn: depth direction ──
  function arch(c, u, dn, Ri, Ro, n, depth, mat, keepFn, floatFn) {
    const Rm = (Ri + Ro) / 2;
    for (let k = 0; k < n; k++) {
      if (keepFn && !keepFn(k)) continue;
      const a0 = Math.PI - (k / n) * Math.PI, a1 = Math.PI - ((k + 1) / n) * Math.PI, am = (a0 + a1) / 2;
      const arcL = Rm * (a0 - a1) - 0.003;
      const m = stoneMesh(arcL, Ro - Ri - 0.002, depth * R.r(0.94, 1), { seed: R() * 1000, seg: 0.03 });
      warp(m, ([lx, ly, lz]) => {
        const a = am - lx / Rm, rr = Rm + ly;
        const h = Math.cos(a) * rr, v = Math.sin(a) * rr;
        return [u[0] * h + dn[0] * lz, v, u[2] * h + dn[2] * lz];
      });
      const tint = tintOf(mat);
      if (floatFn && floatFn(k)) {
        // recentre the bent stone so it turns about its own middle
        const cx = Math.cos(am) * Rm, cy = Math.sin(am) * Rm, P = m.positions;
        const ctr = [u[0] * cx, cy, u[2] * cx];
        for (let i = 0; i < P.length; i += 3) { P[i] -= ctr[0]; P[i + 1] -= ctr[1]; P[i + 2] -= ctr[2]; }
        m.bounds = E.computeBounds(P);
        floatPiece(m, [c[0] + ctr[0], c[1] + ctr[1], c[2] + ctr[2]], [0, 0, 0], tint, floatFn(k));
        continue;
      }
      put(m, M4.trs(c, [0, 0, 0]), tint);
      const cx = Math.cos(am) * Rm;
      solid(c[0] + u[0] * cx, c[2] + u[2] * cx, arcL / 2 + 0.01, depth / 2, Math.abs(u[0]) > 0.5 ? 0 : Math.PI / 2, c[1] + Math.sin(am) * Rm - 0.02, c[1] + Math.sin(am) * Ro);
    }
  }

  // ── arcade: four piers and three arches (the right-hand one collapsed) ──
  {
    const A = ARCADE, z = A.z;
    const gp = A.piers.map((x) => H(x, z));
    const imp = Math.max(...gp) + A.ph;
    A.piers.forEach((x, i) => {
      const g = H(x, z), broken = i === 3;
      const topY = broken ? g + 0.1 : imp;
      let y = g - 0.025, c = 0;
      while (y < topY - 0.005) {
        const h = Math.min(0.034, topY - y);
        block(A.pw * R.r(0.96, 1.02), h - 0.003, A.pw * R.r(0.96, 1.02), [x + R.s() * 0.002, y + h / 2, z + R.s() * 0.002], [0, (c % 2) * 0.03 + R.s() * 0.02, 0], { mat: 'ashlar', seg: 0.03 });
        y += h; c++;
      }
      if (!broken) block(A.pw + 0.022, 0.022, A.pw + 0.02, [x, imp + 0.011, z], [0, R.s() * 0.02, 0], { mat: 'ashlar', seg: 0.03 });
      if (broken && SUPER) for (let k = 0; k < 3; k++) block(A.pw, 0.031, A.pw, [x, topY + 0.017 + k * 0.034, z], [0, 0, 0], { mat: 'ashlar', float: blast(0.05 + k * 0.07, [0.3, 0.3]) });
      walls.push({ pier: true, x, z, w: A.pw, top: topY, g });
    });
    const yI = imp + 0.022;
    for (let a = 0; a < 3; a++) {
      const xc = (A.piers[a] + A.piers[a + 1]) / 2, Ri = (A.piers[a + 1] - A.piers[a]) / 2 - A.pw / 2 + 0.006;
      const collapsed = a === 2;
      arch([xc, yI, z], [1, 0, 0], [0, 0, 1], Ri, Ri + 0.034, 9, A.pw, 'ashlar',
        collapsed && !SUPER ? (k) => k < 3 : null,
        collapsed && SUPER ? (k) => (k >= 3 ? { lift: [R.s() * 0.03, 0.06 + 0.02 * k, R.s() * 0.04], turn: [R.s() * 0.4, R.s() * 0.3, R.s() * 0.5] } : null) : null);
      // a course over the intact arches
      if (!collapsed) for (let k = 0; k < 3; k++) {
        if (R() < 0.3) continue;
        block(0.06, 0.03, A.pw - 0.004, [xc + (k - 1) * 0.065, yI + Ri + 0.034 + 0.017, z], [0, R.s() * 0.03, 0], { mat: 'ashlar', seg: 0.03 });
      }
    }
    piles.push({ x: (A.piers[2] + A.piers[3]) / 2 + 0.02, z: z + 0.05, r: 0.1, h: 0.04, n: SUPER ? 8 : 22, mat: 'ashlar', big: true });
  }

  // ── temple: three-step platform, peristyle, cella walls ──
  const T = TEMPLE;
  let tGround = 9; for (let x = T.x - T.hx; x <= T.x + T.hx; x += 0.03) for (let z = T.z - T.hz; z <= T.z + T.hz; z += 0.03) tGround = Math.min(tGround, H(x, z));
  const stylo = tGround + 3 * T.tier;
  {
    // hidden core
    block(2 * (T.hx - 2 * T.inset) - 0.02, 3 * T.tier + 0.03, 2 * (T.hz - 2 * T.inset) - 0.02, [T.x, tGround + (3 * T.tier - 0.03) / 2 - 0.004, T.z], [0, 0, 0], { mat: 'temple', seg: 0.2, chip: 0, amp: 0.0004 });
    for (let t = 0; t < 3; t++) {
      const hx = T.hx - t * T.inset, hz = T.hz - t * T.inset, y = tGround + t * T.tier, dep = T.inset + 0.012;
      const sides = [[[T.x - hx, T.z + hz], [T.x + hx, T.z + hz]], [[T.x + hx, T.z + hz], [T.x + hx, T.z - hz]], [[T.x + hx, T.z - hz], [T.x - hx, T.z - hz]], [[T.x - hx, T.z - hz], [T.x - hx, T.z + hz]]];
      for (const [p0, p1] of sides) {
        const dx = p1[0] - p0[0], dz = p1[1] - p0[1], L = Math.hypot(dx, dz), ux = dx / L, uz = dz / L, nx = uz, nz = -ux;   // nx, nz: outward
        let s = R.r(0, 0.02);
        while (s < L) {
          const len = Math.min(R.r(0.08, 0.14), L - s);
          if (len < 0.02) break;
          const sc = s + len / 2; s += len;
          const x = p0[0] + ux * sc - nx * dep / 2, z = p0[1] + uz * sc - nz * dep / 2;
          // damaged front-right corner: steps missing or displaced
          const dmg = sm(0.3, 0.0, Math.hypot(x - (T.x + T.hx), z - (T.z + T.hz)));
          if (R() < dmg * 0.55) {
            if (!SUPER && R() < 0.5) piles.push({ x: x + nx * 0.06, z: z + nz * 0.06, r: 0.04, h: 0.02, n: 4, mat: 'temple' });
            else if (SUPER) block(len - 0.004, T.tier - 0.003, dep, [x, y + T.tier / 2, z], [0, Math.atan2(-uz, ux), 0], { mat: 'temple', float: blast(R.r(0.05, 0.25), [nx, nz]) });
            continue;
          }
          const tilt = dmg * 0.12;
          block(len - 0.004, T.tier - 0.003, dep, [x + nx * dmg * 0.02, y + T.tier / 2 - dmg * 0.006, z + nz * dmg * 0.02], [R.s() * tilt, Math.atan2(-uz, ux) + R.s() * (0.01 + tilt), R.s() * tilt], { mat: 'temple', seg: 0.035 });
        }
      }
    }
    // stylobate slabs
    const sx = T.hx - 2 * T.inset - 0.005, sz = T.hz - 2 * T.inset - 0.005, sl = 0.075;
    for (let x = T.x - sx; x < T.x + sx - 0.01; x += sl) for (let z = T.z - sz; z < T.z + sz - 0.01; z += sl) {
      const w = Math.min(sl, T.x + sx - x), d = Math.min(sl, T.z + sz - z);
      const cx = x + w / 2, cz = z + d / 2;
      if (R() < 0.08) continue;
      block(w - 0.003, 0.012, d - 0.003, [cx, stylo - 0.006 + R.s() * 0.001, cz], [R.s() * 0.01, R.s() * 0.02, R.s() * 0.01], { mat: 'temple', seg: 0.04, chip: 0.003 });
    }
    // peristyle: 5 x 4 perimeter columns. state: f = full (capital), number = drums kept (top one broken), s = stump
    const cxs = [-0.27, -0.135, 0, 0.135, 0.27].map((v) => T.x + v), czs = [0.21, 0.07, -0.07, -0.21].map((v) => T.z + v);
    const state = {
      '0,0': 'f', '1,0': 'f', '2,0': 'f', '3,0': 2, '4,0': 's',
      '4,1': 1, '4,2': 'f', '4,3': 'f',
      '3,3': 2, '2,3': 'f', '1,3': 's', '0,3': 1,
      '0,1': 'f', '0,2': 2,
    };
    const CR = 0.03, drumH = 0.1, nD = 3, capH = 0.034;
    for (const key in state) {
      const [i, j] = key.split(',').map(Number), x = cxs[i], z = czs[j], st = state[key];
      // attic base (torus-ish lathe) on a square plinth
      const baseM = E.lathe([[0, 0], [CR * 1.42, 0], [CR * 1.42, 0.004], [CR * 1.36, 0.008], [CR * 1.2, 0.011], [CR * 1.05, 0.013], [0, 0.013]], { segments: 40 });
      put(baseM, M4.trs([x, stylo, z], [0, 0, 0]), tintOf('temple'));
      let y = stylo + 0.013;
      const keep = st === 'f' ? nD : st === 's' ? 1 : st;
      const tint = tintOf('temple');
      for (let d = 0; d < nD; d++) {
        const last = d === keep - 1, brk = st !== 'f' && last ? (st === 's' ? R.r(0.03, 0.05) : R.r(0.02, 0.04)) : 0;
        const hD = drumH - (st === 's' && last ? 0.045 : 0);
        if (d < keep) {
          const m = drumMesh(CR, hD, { seed: R() * 100, brk, ns: 90 });
          put(m, M4.trs([x, y, z], [0, R() * 6, 0]), tint);
        } else if (SUPER) {
          const m = drumMesh(CR, drumH - 0.003, { seed: R() * 100, brk: d === nD - 1 ? 0 : 0.0, ns: 90 });
          const P = m.positions; for (let k = 1; k < P.length; k += 3) P[k] -= drumH / 2;
          m.bounds = E.computeBounds(P);
          floatPiece(m, [x, y + drumH / 2, z], [0, R() * 6, 0], tint, { lift: [R.s() * 0.02, 0.05 + (d - keep + 1) * 0.06, R.s() * 0.02], turn: [R.s() * 0.35, 0, R.s() * 0.35] }, { fmat: 'temple' });
        }
        y += drumH;
      }
      solid(x, z, CR * 1.3, CR * 1.3, 0, stylo, st === 'f' ? stylo + 0.013 + nD * drumH + capH : stylo + 0.013 + keep * drumH - 0.03);
      columns.push({ x, z, r: CR, y0: stylo, top: stylo + 0.013 + keep * drumH, full: st === 'f' });
      if (st === 'f') {
        const ech = E.lathe([[0, 0], [CR * 0.95, 0], [CR * 1.02, 0.004], [CR * 1.25, 0.011], [CR * 1.42, 0.016], [CR * 1.45, 0.018], [0, 0.018]], { segments: 40 });
        put(ech, M4.trs([x, y, z], [0, 0, 0]), tint);
        block(CR * 3.1, 0.016, CR * 3.1, [x, y + 0.018 + 0.008, z], [0, R.s() * 0.03, 0], { mat: 'temple', seg: 0.03, chip: 0.003, tint });
      } else if (!SUPER && st !== 's') {
        // its fallen drums lie by the column
      } else if (SUPER && st !== 's') {
        const cm = E.lathe([[0, -0.009], [CR * 0.95, -0.009], [CR * 1.42, 0.007], [CR * 1.45, 0.009], [0, 0.009]], { segments: 40 });
        floatPiece(cm, [x, stylo + 0.013 + nD * drumH + 0.09, z], [R.s() * 0.4, 0, R.s() * 0.4], tint, { lift: [0, 0.03, 0] }, { fmat: 'temple' });
      }
    }
    // architrave over the front-left bays and over the right side pair
    const capTop = stylo + 0.013 + nD * drumH + capH;
    const beam = (xa, za, xb, zb, lift = null) => {
      const L = Math.hypot(xb - xa, zb - za) + CR * 3, yaw = Math.atan2(-(zb - za), xb - xa);
      const o = { mat: 'temple', seg: 0.035, chip: 0.006 };
      if (lift) o.float = lift;
      block(L - 0.006, 0.04, CR * 2.6, [(xa + xb) / 2, capTop + 0.02, (za + zb) / 2], [0, yaw, 0], o);
      return L;
    };
    beam(cxs[0], czs[0], cxs[1], czs[0]);
    beam(cxs[1] + 0.003, czs[0], cxs[2], czs[0]);
    block(0.3, 0.032, CR * 2.4, [(cxs[0] + cxs[2]) / 2 - 0.02, capTop + 0.056, czs[0]], [0, 0, 0], { mat: 'temple', seg: 0.035, chip: 0.008, cut: [1, 0.4, 0, 0.1] });   // frieze, broken end
    beam(cxs[4], czs[2], cxs[4], czs[3]);
    beam(cxs[0], czs[0], cxs[0], czs[1]);
    if (SUPER) {
      beam(cxs[2], czs[0], cxs[3], czs[0], { lift: [0.02, 0.12, 0.03], turn: [0.12, 0.25, -0.18] });
      beam(cxs[1], czs[3], cxs[2], czs[3], { lift: [-0.01, 0.16, -0.02], turn: [-0.2, 0.1, 0.15] });
    }
    // cella: low ruined walls with a doorway
    const cx0 = T.x - 0.13, cx1 = T.x + 0.13, cz0 = T.z - 0.1, cz1 = T.z + 0.1;
    const cw = (p0, p1, hMin, hMax, fs, openings) => wall({ p0, p1, thick: 0.04, ch: 0.03, len: [0.05, 0.08], top: (s) => stylo + mix(hMin, hMax, cl(0.5 + ground.noise.fbm2(s * 4 + fs, fs, { octaves: 2 }))), mat: 'temple', openings, blastK: 0.4, y0g: stylo });
    cw([cx0, cz1], [cx1, cz1], 0.04, 0.16, 1, [{ s0: 0.09, s1: 0.17, y0: 0, y1: 9 }]);
    cw([cx1, cz1], [cx1, cz0], 0.05, 0.12, 2);
    cw([cx1, cz0], [cx0, cz0], 0.12, 0.22, 3);
    cw([cx0, cz0], [cx0, cz1], 0.06, 0.2, 4);
    piles.push({ x: T.x + 0.02, z: T.z - 0.02, r: 0.07, h: 0.03, n: SUPER ? 6 : 16, mat: 'temple', base: stylo });
    // fallen column: drums lying in a row towards the front-right, with its capital
    if (!SUPER) {
      const fx = T.x + T.hx + 0.1, fz = T.z + T.hz - 0.05, dir = V.norm([0.25, 0, 1]);
      for (let k = 0; k < 3; k++) {
        const px = fx + dir[0] * (0.05 + k * 0.105), pz = fz + dir[2] * (0.05 + k * 0.105);
        const m = drumMesh(CR, drumH - 0.004, { seed: 40 + k, brk: k === 2 ? 0.025 : 0, ns: 90 });
        const P = m.positions; for (let q = 1; q < P.length; q += 3) P[q] -= drumH / 2;
        const yaw = Math.atan2(-dir[2], dir[0]);
        const M = M4.multiply(M4.trs([px, H(px, pz) + CR * 0.92, pz], [0, yaw + R.s() * 0.12, 0]), M4.rotZ(Math.PI / 2 + R.s() * 0.06));
        stone.add(m, M, (p, n) => paint(p, n, tintOf('temple')));
        solid(px, pz, 0.05, CR, yaw, H(px, pz), H(px, pz) + 2 * CR);
      }
      const cpx = fx + 0.06, cpz = fz + 0.39;
      block(CR * 3.1, 0.016, CR * 3.1, [cpx, H(cpx, cpz) + 0.006, cpz], [0.08, 0.5, -0.05], { mat: 'temple', seg: 0.03 });
      // fallen drums of the broken columns lie by the platform
      const fd = [[T.x - 0.2, T.z + T.hz + 0.08, 0.3], [T.x + 0.12, T.z + T.hz + 0.1, 1.9], [T.x - T.hx - 0.07, T.z - 0.05, 1.2]];
      for (const [px, pz, yaw] of fd) {
        const m = drumMesh(CR, drumH - 0.004, { seed: px * 99, ns: 90, brk: 0.02 });
        const P = m.positions; for (let q = 1; q < P.length; q += 3) P[q] -= drumH / 2;
        stone.add(m, M4.multiply(M4.trs([px, H(px, pz) + CR * 0.9, pz], [0, yaw, 0]), M4.rotZ(Math.PI / 2)), (p, n) => paint(p, n, tintOf('temple')));
        solid(px, pz, 0.05, CR, yaw, H(px, pz), H(px, pz) + 2 * CR);
      }
    } else {
      // the fallen column stands up again in the air: drums stacked with gaps, drifting
      const fx = T.x + T.hx + 0.12, fz = T.z + T.hz + 0.05;
      for (let k = 0; k < 3; k++) {
        const m = drumMesh(CR, drumH - 0.004, { seed: 40 + k, ns: 90 });
        const P = m.positions; for (let q = 1; q < P.length; q += 3) P[q] -= drumH / 2;
        m.bounds = E.computeBounds(P);
        floatPiece(m, [fx, H(fx, fz) + 0.12 + k * 0.135, fz], [R.s() * 0.3, R() * 6, R.s() * 0.3], tintOf('temple'), { lift: [0, 0, 0] }, { fmat: 'temple' });
      }
    }
  }

  // ── house A: rubble masonry, plaster patches, gabled roof caved in ──
  const HA = HOUSE_A;
  {
    const eaveY = H((HA.x0 + HA.x1) / 2, (HA.z0 + HA.z1) / 2) + HA.eave, zc = (HA.z0 + HA.z1) / 2, half = (HA.z1 - HA.z0) / 2;
    const rough = (fs, hMin, hMax) => (s) => eaveY - (hMax - hMin) * cl(0.5 - 0.9 * ground.noise.fbm2(s * 5 + fs, fs, { octaves: 2 })) * 0.6 - hMin * 0;
    const t = HA.thick, ch = 0.026;
    const common = { thick: t, ch, len: [0.03, 0.065], rough: true, mat: 'rubble', seg: 0.03, chip: 0.004, r: 0.005, missTop: 0.3 };
    // south wall (front, window), north wall (back), gables on the east (door) and west
    wall({ ...common, p0: [HA.x0, HA.z1], p1: [HA.x1, HA.z1], top: (s) => Math.min(rough(1, 0, 0.1)(s), eaveY - 0.07 * sm(0.18, 0.36, s)), openings: [{ s0: 0.1, s1: 0.18, y0: eaveY - 0.15, y1: eaveY - 0.07 }], blastK: 0.4, ivy: [[0.02, 0.12, 1]], plaster: 1 });
    wall({ ...common, p0: [HA.x1, HA.z0], p1: [HA.x0, HA.z0], top: rough(2, 0, 0.06), blastK: 0.4 });
    wall({ ...common, p0: [HA.x1, HA.z1], p1: [HA.x1, HA.z0], top: (s) => Math.min(eaveY + HA.ridge * (1 - Math.abs(s - half) / half) - 0.02, eaveY + 0.04 - 0.12 * sm(0.22, 0.32, s) + 0.06 * sm(0.3, 0.4, s)), openings: [{ s0: 0.14, s1: 0.23, y0: 0, y1: eaveY - 0.08 }], blastK: 0.4, plaster: -1 });
    wall({ ...common, p0: [HA.x0, HA.z0], p1: [HA.x0, HA.z1], top: (s) => eaveY + HA.ridge * (1 - Math.abs(s - half) / half) - 0.01, blastK: 0.3 });
    // lintels
    block(0.13, 0.024, t + 0.004, [HA.x1, eaveY - 0.08 + 0.012, HA.z1 - 0.185], [0, Math.PI / 2, 0], { mat: 'ashlar', seg: 0.03 });
    block(0.11, 0.02, t + 0.004, [HA.x0 + 0.14, eaveY - 0.07 + 0.01, HA.z1], [0, 0, 0], { mat: 'ashlar', seg: 0.03 });
    // plaster patches (irregular flat sheets with broken edges) on the outer faces of the south and east walls
    const patch = (px, py, pz, nrm, w, h, sd) => {
      const pts = [];
      const nP = 22;
      for (let i = 0; i < nP; i++) {
        const a = (i / nP) * Math.PI * 2, rr = 1 + 0.28 * NZ.simplex2(Math.cos(a) * 1.7 + sd, Math.sin(a) * 1.7) + 0.08 * NZ.simplex2(Math.cos(a) * 6, Math.sin(a) * 6 + sd);
        pts.push([Math.cos(a) * w * rr, Math.sin(a) * h * rr]);
      }
      const m = E.extrude(pts, { depth: 0.004, bevel: 0.0012, bevelSegments: 1 });
      const yaw = Math.atan2(nrm[0], nrm[2]);
      const tint = tintOf('plaster');
      stone.add(m, M4.trs([px, py, pz], [0, yaw, 0]), (p, n) => paint(p, n, tint, { moss: 0.9 }));
    };
    patch(HA.x0 + 0.07, eaveY - 0.09, HA.z1 + t / 2 + 0.002, [0, 0, 1], 0.042, 0.032, 1);
    patch(HA.x0 + 0.28, eaveY - 0.14, HA.z1 + t / 2 + 0.002, [0, 0, 1], 0.036, 0.034, 2);
    patch(HA.x1 + t / 2 + 0.002, eaveY - 0.06, HA.z0 + 0.08, [1, 0, 0], 0.036, 0.042, 3);
    patch(HA.x1 + t / 2 + 0.002, eaveY - 0.17, HA.z1 - 0.05, [1, 0, 0], 0.026, 0.03, 4);
    // roof: ridge beam (broken), rafters, tiles on the north slope and the west part of the south slope
    const ridgeY = eaveY + HA.ridge, woodTint = col(pal.wood);
    const beamM = (L, w, h) => stoneMesh(L, h, w, { r: 0.002, seg: 0.02, amp: 0.0006, chip: 0.002, seed: R() * 100 });
    const rafterM = (L) => stoneMesh(0.012, 0.014, L, { r: 0.002, seg: 0.02, amp: 0.0006, chip: 0.002, seed: R() * 100 });
    const addWood = (m, pos, rot, fl) => {
      const tint = mul3(woodTint, R.r(0.75, 1.15));
      if (SUPER && fl) { floatPiece(m, pos, rot, tint, fl, { fmat: 'wood', paintFn: (p, n) => paint(p, n, tint, { moss: 0.2 }) }); return; }
      wood.add(m, M4.trs(pos, rot), (p, n) => paint(p, n, tint, { moss: 0.35 }));
    };
    const rx0 = HA.x0 + 0.01, rx1 = HA.x1 - 0.01;
    // ridge: west half in place, east half fallen into the house (tilted)
    addWood(beamM(0.2, 0.018, 0.018), [rx0 + 0.1, ridgeY - 0.008, zc], [0, 0, 0]);
    addWood(beamM(0.19, 0.018, 0.018), SUPER ? [rx1 - 0.1, ridgeY + 0.08, zc] : [rx1 - 0.1, ridgeY - 0.09, zc + 0.03], SUPER ? [0.1, 0.1, 0.1] : [0.15, 0.2, -0.65], SUPER ? { lift: [0, 0.04, 0], turn: [0.2, 0.1, 0.3] } : null);
    const slope = Math.atan2(HA.ridge, half);
    const rafterL = Math.hypot(HA.ridge, half) + 0.03;
    for (let x = rx0 + 0.02; x < rx1; x += 0.062) {
      for (const sgn of [-1, 1]) {
        const intact = sgn < 0 ? x < rx1 - 0.1 : x < rx0 + 0.16;
        const zM = zc + sgn * half / 2, yM = (eaveY + ridgeY) / 2 - 0.006;
        // rafter meshes run along local z; a tilt about x (a) sends local +z to (0, -sin a, cos a)
        if (intact) addWood(rafterM(rafterL), [x, yM, zM], [sgn * slope, 0, 0]);
        else if (R() < 0.6) {
          // broken rafter drooping from the wall top into the house
          const L2 = rafterL * R.r(0.35, 0.6), th = R.r(0.6, 1.1);
          if (SUPER) addWood(rafterM(L2), [x, yM + 0.08, zM], [sgn * slope + R.s() * 0.3, R.s() * 0.3, 0], { lift: [0, 0.05, 0], turn: [R.s() * 0.6, R.s() * 0.4, R.s() * 0.6] });
          else addWood(rafterM(L2), [x, eaveY - Math.sin(th) * L2 / 2, zc + sgn * half - sgn * Math.cos(th) * L2 / 2], [-sgn * th, R.s() * 0.2, 0]);
        }
      }
    }
    // tiles: pan (concave) and cover (convex) rows, down the slope
    const tileMesh = (convex) => {
      const m = stoneMesh(0.044, 0.004, convex ? 0.016 : 0.024, { r: 0.0015, seg: 0.012, amp: 0.0003, chip: 0.0015, seed: R() * 100 });
      const wHalf = convex ? 0.008 : 0.012;
      return warp(m, ([lx, ly, lz]) => [lx, ly + (convex ? 1 : -1) * 0.006 * Math.cos((Math.PI / 2) * cl(Math.abs(lz) / wHalf)) * (convex ? 1 : 0.6), lz]);
    };
    const tileTint = col(pal.tile);
    const roofTiles = [];
    for (const sgn of [-1, 1]) {
      for (let x = rx0 - 0.005; x < rx1 + 0.01; x += 0.02) {
        const convex = Math.round((x - rx0) / 0.02) % 2 === 1;
        for (let k = 0; k < 7; k++) {
          const u = (k + 0.5) / 7, zz = zc + sgn * half * (1.08 - u * 1.04), yy = eaveY + HA.ridge * u + 0.016 + (convex ? 0.004 : 0);
          const intact = sgn < 0 ? x < rx1 - 0.12 + 0.05 * NZ.simplex2(k * 0.7, 3) : x < rx0 + 0.14 + 0.05 * NZ.simplex2(k * 0.9, 1);
          if (!intact || R() < 0.05) continue;
          roofTiles.push({ convex, pos: [x, yy, zz], rot: [sgn * slope, Math.PI / 2, 0] });
        }
      }
    }
    const tileT = (pt) => { const v = R.r(0.8, 1.15); return [tileTint[0] * v, tileTint[1] * v * R.r(0.9, 1.05), tileTint[2] * v]; };
    for (const tl of roofTiles) {
      const m = tileMesh(tl.convex), tint = tileT();
      // tiles lie along the slope: local x along the slope direction
      tile.add(m, M4.multiply(M4.trs(tl.pos, [0, tl.rot[1], 0]), M4.rotZ(tl.rot[0])), (p, n) => paint(p, n, tint, { moss: 0.6 }));
    }
    // broken tiles: fallen inside (or, supernatural, a hovering cloud of tiles over the house)
    const nT = SUPER ? 36 : 70;
    for (let k = 0; k < nT; k++) {
      const px = R.r(HA.x0 + 0.05, HA.x1 - 0.03), pz = R.r(zc - 0.02, HA.z1 - 0.04);
      const m = tileMesh(R() < 0.5), tint = tileT();
      if (SUPER) {
        floatPiece(m, [px, ridgeY + R.r(0.03, 0.2), pz], [R.s() * 1.2, R() * 6, R.s() * 1.2], tint, { lift: [0, 0, 0], bob: R.r(0.01, 0.02) }, { fmat: 'tile', paintFn: () => tint });
      } else {
        const y = H(px, pz) + R.r(0.005, 0.03);
        tile.add(m, M4.trs([px, y, pz], [R.s() * 0.8, R() * 6, R.s() * 0.8]), (p, n) => paint(p, n, tint, { moss: 0.8 }));
      }
    }
    piles.push({ x: (HA.x0 + HA.x1) / 2 + 0.05, z: zc + 0.05, r: 0.13, h: 0.05, n: SUPER ? 10 : 30, mat: 'rubble' });
  }

  // ── house B: low brick ruin ──
  {
    const HB = HOUSE_B, t = HB.thick, ch = 0.0165;
    const common = { thick: t, ch, len: [0.036, 0.046], mat: 'brick', seg: 0.03, r: 0.0025, chip: 0.0022, missTop: 0.18, blastK: 0.3 };
    const pr = (fs, hMin, hMax) => (s) => H(HB.x0, HB.z0) + mix(hMin, hMax, cl(0.5 + ground.noise.fbm2(s * 5 + fs, fs * 2, { octaves: 2 })));
    wall({ ...common, p0: [HB.x0, HB.z0], p1: [HB.x1, HB.z0], top: pr(11, 0.05, 0.17), openings: [{ s0: 0.18, s1: 0.26, y0: 0, y1: 9 }], ivy: [[0.0, 0.12, -1]] });
    wall({ ...common, p0: [HB.x1, HB.z0], p1: [HB.x1, HB.z1], top: pr(12, 0.03, 0.14) });
    wall({ ...common, p0: [HB.x1, HB.z1], p1: [HB.x0, HB.z1], top: pr(13, 0.02, 0.08) });
    wall({ ...common, p0: [HB.x0, HB.z1], p1: [HB.x0, HB.z0], top: pr(14, 0.06, 0.16), ivy: [[0.05, 0.25, -1]] });
    piles.push({ x: (HB.x0 + HB.x1) / 2, z: (HB.z0 + HB.z1) / 2, r: 0.1, h: 0.04, n: SUPER ? 10 : 34, mat: 'brick', small: true });
  }

  // ── fountain: round basin of curved blocks, a central pedestal ──
  {
    const F = FOUNTAIN, g = H(F.x, F.z), n = 14, Rm = (F.R + F.r) / 2, th = F.R - F.r;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2, broken = i === 3 || i === 4 || i === 9;
      if (broken && !SUPER && i !== 3) continue;
      const arcL = (2 * Math.PI * Rm) / n - 0.004;
      const m = stoneMesh(arcL, F.h, th, { seed: R() * 100, seg: 0.03, cut: i === 3 ? [0.4, 1, 0, -0.01] : null });
      warp(m, ([lx, ly, lz]) => { const aa = a + lx / Rm, rr = Rm + lz; return [Math.cos(aa) * rr, ly, Math.sin(aa) * rr]; });
      const tint = tintOf('temple');
      if (SUPER && broken && i !== 3) {
        const P = m.positions, cx = Math.cos(a) * Rm, cz = Math.sin(a) * Rm;
        for (let k = 0; k < P.length; k += 3) { P[k] -= cx; P[k + 2] -= cz; }
        m.bounds = E.computeBounds(P);
        floatPiece(m, [F.x + cx, g + F.h / 2 - 0.01, F.z + cz], [0, 0, 0], tint, { lift: [cx * 0.4, 0.1 + 0.05 * (i % 2), cz * 0.4], turn: [R.s() * 0.4, R.s() * 0.3, R.s() * 0.4] }, { fmat: 'temple' });
        continue;
      }
      put(m, M4.trs([F.x, g + F.h / 2 - 0.012, F.z], [0, 0, 0]), tint);
      solid(F.x + Math.cos(a) * Rm, F.z + Math.sin(a) * Rm, arcL / 2, th / 2, Math.atan2(-Math.cos(a), -Math.sin(a)), g - 0.01, g + F.h - 0.012);
    }
    // basin floor slabs
    const fl = E.lathe([[0, 0], [F.r + 0.004, 0], [F.r + 0.004, 0.008], [0, 0.008]], { segments: 40 });
    put(fl, M4.trs([F.x, g - 0.002, F.z], [0, 0, 0]), tintOf('temple'));
    solid(F.x, F.z, F.r, F.r, 0, g, g + 0.006);
    // pedestal: a short broken fluted shaft on a square base
    block(0.06, 0.03, 0.06, [F.x, g + 0.02, F.z], [0, 0.3, 0], { mat: 'temple', seg: 0.03 });
    put(drumMesh(0.018, 0.09, { seed: 5, brk: 0.03, ns: 60, flutes: 12 }), M4.trs([F.x, g + 0.035, F.z], [0, 0, 0]), tintOf('temple'));
  }

  // ── stair up the hill to the tower door ──
  {
    const T = TOWER, doorA = CAM_A - 0.75;
    const dx = T.x + Math.cos(doorA) * (T.R + 0.03), dz = T.z + Math.sin(doorA) * (T.R + 0.03);
    const sx = dx + Math.cos(doorA) * 0.3, sz = dz + Math.sin(doorA) * 0.3;
    const yaw = Math.atan2(-Math.sin(doorA), Math.cos(doorA)), n = 7;
    for (let k = 0; k < n; k++) {
      const u = (k + 0.5) / n, x = mix(sx, dx, u), z = mix(sz, dz, u);
      const yTop = mix(H(sx, sz) + 0.012, H(dx, dz) + 0.01, (k + 1) / n);
      const bot = H(x, z) - 0.03, hh = Math.max(0.02, yTop - bot);
      if (k === 2 && !SUPER) continue;
      for (const side of [-1, 1]) {
        const ox = -Math.sin(doorA) * side * 0.032, oz = Math.cos(doorA) * side * 0.032;
        block(0.3 / n - 0.004, hh, 0.062, [x + ox, bot + hh / 2, z + oz], [R.s() * 0.02, yaw + Math.PI / 2 * 0 + R.s() * 0.03, R.s() * 0.02], { mat: 'ashlar', seg: 0.03 });
      }
    }
  }

  // ── paving: plaza and the street to the gate ──
  {
    const inPlaza = (x, z) => {
      const a = Math.min(x + 0.44, 0.97 - x, z + 0.2, 1.0 - z);
      const b = Math.min(x + 0.93, -0.4 - x, z + 0.29, -0.03 - z);
      return Math.max(a, b);
    };
    const excluded = (x, z) => {
      if (Math.abs(x - TEMPLE.x) < TEMPLE.hx + 0.02 && Math.abs(z - TEMPLE.z) < TEMPLE.hz + 0.02) return true;
      if (Math.hypot(x - FOUNTAIN.x, z - FOUNTAIN.z) < FOUNTAIN.R + 0.012) return true;
      if (x > HOUSE_B.x0 - 0.03 && x < HOUSE_B.x1 + 0.03 && z > HOUSE_B.z0 - 0.03 && z < HOUSE_B.z1 + 0.03) return true;
      if (x > HOUSE_A.x0 - 0.03 && x < HOUSE_A.x1 + 0.03 && z > HOUSE_A.z0 - 0.03 && z < HOUSE_A.z1 + 0.03) return true;
      if (rrSdf(x, z, 1.15, 1.15, 0.24) > -0.04) return true;
      return false;
    };
    const rowD = 0.052;
    for (let z = -0.3; z < 1.05; z += rowD) {
      let x = -0.95 + R() * 0.04;
      while (x < 1.0) {
        const w = R.r(0.045, 0.085), cx = x + w / 2, cz = z + rowD / 2;
        x += w;
        const inside = inPlaza(cx, cz);
        if (inside < -0.01 || excluded(cx, cz)) continue;
        if (R() > sm(-0.01, 0.07, inside) * 0.93 + 0.02) continue;
        if (ground.rift) {
          const ri = ground.riftInfo(cx, cz);
          if (ri.d < ri.w + 0.012) continue;
          if (ri.d < ri.w + 0.09 && R() < 0.75) {
            // stones torn off along the rift float above it
            const g = H(cx, cz);
            block(w - 0.004, 0.014, rowD - 0.004, [cx, g + 0.003, cz], [0, R.s() * 0.04, 0], { mat: 'temple', float: { lift: [R.s() * 0.03, R.r(0.06, 0.4), R.s() * 0.03], turn: [R.s() * 1.0, R.s() * 0.8, R.s() * 1.0] }, seg: 0.04 });
            continue;
          }
        }
        const g = H(cx, cz), gx = (H(cx + 0.02, cz) - H(cx - 0.02, cz)) / 0.04, gz = (H(cx, cz + 0.02) - H(cx, cz - 0.02)) / 0.04;
        const heave = R() < 0.06 ? R.r(0.03, 0.09) : 0;
        block(w - R.r(0.003, 0.006), 0.014, rowD - R.r(0.003, 0.006), [cx + R.s() * 0.001, g - 0.001 + heave * 0.1, cz], [Math.atan(gz) + R.s() * (0.012 + heave), R.s() * 0.025, -Math.atan(gx) + R.s() * (0.012 + heave)],
          { mat: R() < 0.7 ? 'temple' : 'ashlar', seg: 0.04, chip: 0.0035, amp: 0.0006, moss: R.r(0.2, 0.7) });
        paved.push([cx, cz, w / 2, rowD / 2]);
      }
    }
  }

  // ── rubble piles ──
  for (const p of piles) {
    const g0 = p.base ?? null;
    for (let k = 0; k < p.n; k++) {
      const a = R() * Math.PI * 2, d = p.r * Math.sqrt(R());
      const x = p.x + Math.cos(a) * d, z = p.z + Math.sin(a) * d;
      const g = g0 ?? H(x, z), y = g + p.h * (1 - (d / p.r) ** 2) * R.r(0.2, 1);
      const s = p.small ? R.r(0.014, 0.03) : p.big ? R.r(0.02, 0.055) : R.r(0.015, 0.04);
      const w = s * R.r(0.8, 1.6), h = s * R.r(0.5, 0.9), dd = s * R.r(0.7, 1.2);
      const fl = SUPER && R() < 0.35 && !p.base ? { lift: [R.s() * 0.03, R.r(0.05, 0.3), R.s() * 0.03], turn: [R.s() * 1.4, R.s(), R.s() * 1.4] } : null;
      block(w, h, dd, [x, y + h * 0.3, z], [R.s() * 0.6, R() * 6, R.s() * 0.6], { mat: p.mat, seg: 0.05, chip: 0.006, r: Math.min(0.005, h * 0.3), float: fl,
        cut: R() < 0.5 ? [R.s(), R.s(), R.s(), s * 0.15] : null, noSolid: h < 0.02 });
    }
    // pebbles
    for (let k = 0; k < p.n * 0.8; k++) {
      const a = R() * Math.PI * 2, d = p.r * 1.25 * Math.sqrt(R()), x = p.x + Math.cos(a) * d, z = p.z + Math.sin(a) * d;
      const s = R.r(0.005, 0.012), sd = R() * 100;
      const m = E.icosphere({ radius: s, detail: 1, displace: (v) => 0.3 * NZ.simplex3(v[0] * 2 + sd, v[1] * 2, v[2] * 2) });
      const tint = tintOf(p.mat);
      stone.add(m, M4.trs([x, (p.base ?? H(x, z)) + s * 0.4, z], [0, R() * 6, 0], [1, 0.7, 1]), (q, n) => paint(q, n, tint));
    }
  }
  return { stone, wood, tile, solids, walls, floaters, columns, paved, stylo };
}

// ───────────────────────────── 2D maps from the town (occupancy, top heights) ─────────────────────────────
function rasterSolids(solids, res) {
  const { slab } = RUINS_DIMS, hw = slab.width / 2, cs = slab.width / res;
  const top = new Float32Array(res * res).fill(-1);
  for (const s of solids) {
    const c = Math.cos(s.yaw), sn = Math.sin(s.yaw), ex = Math.abs(c) * s.hx + Math.abs(sn) * s.hz, ez = Math.abs(sn) * s.hx + Math.abs(c) * s.hz;
    const i0 = Math.max(0, Math.floor((s.x - ex + hw) / cs)), i1 = Math.min(res - 1, Math.floor((s.x + ex + hw) / cs));
    const j0 = Math.max(0, Math.floor((s.z - ez + hw) / cs)), j1 = Math.min(res - 1, Math.floor((s.z + ez + hw) / cs));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const px = -hw + (i + 0.5) * cs - s.x, pz = -hw + (j + 0.5) * cs - s.z;
      // local axes: rotY(yaw) maps local x to (cos, -sin)
      const lx = px * c - pz * sn, lz = px * sn + pz * c;
      if (Math.abs(lx) <= s.hx && Math.abs(lz) <= s.hz) { const k = j * res + i; if (s.top > top[k]) top[k] = s.top; }
    }
  }
  const at = (x, z) => {
    const i = Math.floor((x + hw) / cs), j = Math.floor((z + hw) / cs);
    if (i < 0 || j < 0 || i >= res || j >= res) return -1;
    return top[j * res + i];
  };
  return { top, res, cs, at };
}

// ───────────────────────────── foliage (custom sway shader) ─────────────────────────────
// uv.x = sway amplitude (world units), uv.y = phase. Colours are the leaf albedo (linear).
function leaf(F, p, nrm, tip, size, c0, c1, sway, phase, width = 0.42) {
  const side = V.norm(V.cross(nrm, tip));
  const L = size, W = size * width;
  const curl = V.scale(nrm, -0.12 * W);
  const pts = [
    p,
    V.add(V.add(p, V.scale(tip, 0.3 * L)), V.add(V.scale(side, -W * 0.95), curl)),
    V.add(V.add(p, V.scale(tip, 0.3 * L)), V.add(V.scale(side, W * 0.95), curl)),
    V.add(V.add(p, V.scale(tip, 0.68 * L)), V.add(V.scale(side, -W * 0.7), curl)),
    V.add(V.add(p, V.scale(tip, 0.68 * L)), V.add(V.scale(side, W * 0.7), curl)),
    V.add(V.add(p, V.scale(tip, L)), V.scale(nrm, -0.25 * W)),
  ];
  const ids = pts.map((q, i) => F.vert(q, nrm, [sway * (i ? 1 : 0.7), phase], i === 0 ? c0 : c1));
  F.tri(ids[0], ids[1], ids[2]); F.tri(ids[1], ids[3], ids[2]); F.tri(ids[2], ids[3], ids[4]); F.tri(ids[3], ids[5], ids[4]);
}
function blade(F, x, y, z, h, w, lean, ang, c0, c1, phase, swayK = 0.35) {
  const s = [Math.cos(ang), 0, Math.sin(ang)];
  const fn = V.norm([-s[2] * 0.5, 1, s[0] * 0.5]);
  const ids = [];
  const segs = 3;
  for (let k = 0; k <= segs; k++) {
    const t = k / segs, bw = w * Math.pow(1 - t, 0.8);
    const c = [x + lean[0] * h * t * t, y + h * t * (1 - 0.12 * t * t), z + lean[1] * h * t * t];
    const col3 = mix3(c0, c1, Math.pow(t, 0.9)), sw = swayK * h * t * t;
    if (k < segs) {
      ids.push(F.vert([c[0] - s[0] * bw, c[1], c[2] - s[2] * bw], fn, [sw, phase], col3));
      ids.push(F.vert([c[0] + s[0] * bw, c[1], c[2] + s[2] * bw], fn, [sw, phase], col3));
    } else ids.push(F.vert(c, fn, [sw, phase], col3));
  }
  for (let k = 0; k < segs - 1; k++) { const a = k * 2; F.tri(ids[a], ids[a + 1], ids[a + 3]); F.tri(ids[a], ids[a + 3], ids[a + 2]); }
  const a = (segs - 1) * 2; F.tri(ids[a], ids[a + 1], ids[a + 2]);
}

/** A leafy crown (or shrub) of leaf cards in an ellipsoid around c. */
function leafCluster(F, R, c, rx, ry, rz, count, cols, size, sway, phase) {
  for (let k = 0; k < count; k++) {
    let d; do { d = [R.s(), R.s(), R.s()]; } while (d[0] * d[0] + d[1] * d[1] + d[2] * d[2] > 1);
    const rr = Math.pow(Math.hypot(...d), 0.35);
    const u = V.norm(d.map((v) => v + 1e-4));
    const p = [c[0] + u[0] * rr * rx, c[1] + u[1] * rr * ry, c[2] + u[2] * rr * rz];
    const out = V.norm([u[0] + R.s() * 0.6, u[1] * 0.8 + 0.6 + R.s() * 0.4, u[2] + R.s() * 0.6]);
    let tip = V.norm(V.cross(out, [R.s(), R.s() * 0.3, R.s()]));
    if (tip[1] > 0.2) tip = V.norm([tip[0], tip[1] * 0.3 - 0.3, tip[2]]);
    const shade = 0.55 + 0.45 * cl((u[1] * 0.5 + 0.5) * rr + 0.15);
    const base = cols[Math.floor(R() * cols.length)];
    const c1 = mul3(base, shade * R.r(0.85, 1.15)), c0 = mul3(c1, 0.75);
    leaf(F, p, out, tip, size * R.r(0.75, 1.25), c0, c1, sway * (0.6 + 0.4 * rr), phase + R() * 0.8);
  }
}

/** A tree: lofted trunk and branches into `bark`, leaf crowns into `F`. Returns tips. */
function growTree(bark, F, R, spec, barkPaint) {
  const tips = [];
  const branch = (p, d, len, r, depth) => {
    const pts = [p];
    let q = p, dd = d;
    for (let k = 1; k <= 4; k++) {
      dd = V.norm(V.add(dd, [R.s() * 0.25, (spec.up ?? 0.12) + R.s() * 0.1, R.s() * 0.25]));
      q = V.add(q, V.scale(dd, len / 4));
      pts.push(q);
    }
    const r1 = r * 0.62;
    bark.add(E.loft(pts, { radius: (u) => mix(r, r1, u) * (1 + (depth === spec.depth ? 0.6 * Math.exp(-u * 12) : 0)), radialSegments: depth >= spec.depth - 1 ? 12 : 8, segments: depth >= spec.depth - 1 ? 18 : 10 }), null, barkPaint);
    if (depth <= 0 || len < 0.04) { tips.push({ p: q, d: dd, len }); return; }
    const nb = depth === spec.depth ? (spec.split ?? 3) : (R() < 0.5 ? 2 : 3);
    for (let i = 0; i < nb; i++) {
      const a = (i / nb) * Math.PI * 2 + R() * 1.5, tilt = R.r(0.45, 0.85) * (spec.spread ?? 1);
      const perp = V.norm(V.cross(dd, [Math.cos(a), 0.01, Math.sin(a)]));
      const nd = V.norm(V.add(V.scale(dd, Math.cos(tilt)), V.scale(V.norm(V.cross(perp, dd)), Math.sin(tilt))));
      branch(q, nd, len * R.r(0.62, 0.78), r1 * 0.85, depth - 1);
    }
  };
  branch(spec.root, V.norm(spec.dir), spec.len, spec.radius, spec.depth);
  return tips;
}

/** Roots from a trunk base that creep over stones and the ground (follow the surface, drop over edges). */
function growRoots(bark, R, base, count, len, r0, surf, barkPaint, dirBias = null) {
  for (let i = 0; i < count; i++) {
    let a = (i / count) * Math.PI * 2 + R.s() * 0.4;
    if (dirBias && R() < 0.6) a = dirBias + R.s() * 0.9;
    const pts = [[base[0], base[1] + 0.01, base[2]]];
    let x = base[0], z = base[2], y = base[1];
    const L = len * R.r(0.6, 1.2);
    for (let s = 0; s < L; s += 0.018) {
      a += R.s() * 0.35;
      const nx = x + Math.cos(a) * 0.018, nz = z + Math.sin(a) * 0.018;
      const sy = surf(nx, nz) + r0 * 0.4 * (1 - s / L);
      if (sy < y - 0.03) { for (let yy = y - 0.025; yy > sy; yy -= 0.025) pts.push([x + Math.cos(a) * 0.004, yy, z + Math.sin(a) * 0.004]); }
      x = nx; z = nz; y = sy;
      pts.push([x, y, z]);
    }
    if (pts.length < 3) continue;
    const rr = r0 * R.r(0.6, 1);
    bark.add(E.loft(pts, { radius: (u) => rr * (1 - 0.85 * u) + 0.0008, radialSegments: 7, segments: Math.min(60, pts.length * 2) }), null, barkPaint);
  }
}

function buildOvergrowth(ground, town, pal, seed) {
  const R = rng(seed + 900);
  const base = RUINS_DIMS.base, H = ground.raw;
  const F = new Batch(), Fs = new Batch(), bark = new Batch();   // F: casts no shadow (grass), Fs: casts shadow
  const map = rasterSolids(town.solids, 400);
  const surf = (x, z) => Math.max(H(x, z), map.at(x, z));
  const c = {}; for (const k in pal) if (typeof pal[k] === 'string' && pal[k][0] === '#') c[k] = col(pal[k]);
  const leafCols = [col('#3F6526'), col('#56782D'), col('#6C8A34'), col('#4A6E2A'), col('#7E963E')];
  const ivyCols = [col('#2F5222'), col('#3E6128'), col('#4D7030'), col('#355A26')];
  const barkPaint = (p, n) => {
    const v = 0.8 + 0.25 * NZ.simplex3(p[0] * 60, p[1] * 200, p[2] * 60);
    const m = sm(0.2, 0.9, n[1]) * 0.6;
    return mix3(mul3(mix3(c.bark, c.barkDark, cl(0.5 - NZ.simplex3(p[0] * 30, p[1] * 30, p[2] * 30))), v), c.moss, m);
  };
  const W = (p) => [p[0], p[1] + base, p[2]];   // foliage is in world space (base baked in)

  // ── trees ──
  const HA = HOUSE_A;
  const trees = [
    // through the caved-in roof of house A
    { root: [(HA.x0 + HA.x1) / 2 + 0.04, H(-0.6, 0.4) + 0.02, 0.42], dir: [0.25, 1, 0.15], len: 0.3, radius: 0.026, depth: 4, split: 3, crown: 1.0, roots: 9, rootLen: 0.28 },
    // out of the tower's broken top (back side)
    { root: [TOWER.x - 0.07, 0, TOWER.z - 0.09], dir: [0.5, 1, 0.45], len: 0.1, radius: 0.015, depth: 3, split: 3, crown: 0.75, roots: 6, rootLen: 0.3, onWall: true, up: 0.02, spread: 1.3 },
    // leaning out of the left wall into the street
    { root: [-0.965, 0, 0.22], dir: [0.9, 1, 0.1], len: 0.15, radius: 0.016, depth: 3, split: 2, crown: 0.75, roots: 5, rootLen: 0.22, onWall: true, up: 0.05 },
    // big tree at the right edge, roots over the paving and the fallen drums
    { root: [0.99, H(0.99, 0.24), 0.24], dir: [0.25, 1, 0.12], len: 0.32, radius: 0.03, depth: 4, split: 3, crown: 0.95, roots: 11, rootLen: 0.34 },
    // young tree on the temple platform
    { root: [TEMPLE.x + 0.2, town.stylo, TEMPLE.z - 0.16], dir: [0.1, 1, -0.1], len: 0.14, radius: 0.01, depth: 3, split: 2, crown: 0.55, roots: 4, rootLen: 0.14 },
  ];
  for (const t of trees) {
    if (t.onWall) t.root[1] = surf(t.root[0], t.root[2]) - 0.01;
    const tips = growTree(bark, null, R, { up: 0.15, spread: 1.05, ...t }, barkPaint);
    growRoots(bark, R, t.root, t.roots, t.rootLen, t.radius * 0.55, surf, barkPaint);
    const phase = R() * 6;
    for (const tp of tips) {
      const cc = V.add(tp.p, V.scale(tp.d, 0.03 * t.crown));
      const rr = 0.085 * t.crown;
      leafCluster(Fs, R, W(cc), rr * R.r(1.0, 1.4), rr * R.r(0.65, 0.85), rr * R.r(1.0, 1.4), Math.round(340 * t.crown * t.crown), leafCols, 0.024, 0.006, phase + R() * 0.5);
    }
  }
  // ── ivy: hanging curtains on wall faces ──
  const ivyStrand = (pTop, down, out, len, density) => {
    let p = pTop.slice();
    const phase = R() * 6;
    for (let s = 0; s < len; s += 0.0075) {
      p = V.add(p, V.add(V.scale(down, 0.0075), V.scale(V.norm(V.cross(out, down)), R.s() * 0.004)));
      if (R() > density) continue;
      const o = V.add(p, V.scale(out, R.r(0.002, 0.009)));
      const nrm = V.norm(V.add(out, [R.s() * 0.5, R.s() * 0.4 + 0.2, R.s() * 0.5]));
      const tip = V.norm(V.add(down, V.scale(V.norm(V.cross(out, down)), R.s() * 1.2)));
      const cc = ivyCols[Math.floor(R() * ivyCols.length)], k = 0.8 + 0.35 * R();
      leaf(Fs, W(o), nrm, tip, R.r(0.011, 0.018), mul3(cc, 0.7 * k), mul3(cc, k), 0.0018, phase + s * 3, 0.62);
    }
  };
  for (const w of town.walls) {
    if (w.tower) {
      // curtain on the outer face of the tower towards the camera (left of the breach)
      for (let a = CAM_A + 0.9; a < CAM_A + 2.1; a += 0.035) {
        const tp = w.top(a) - 0.01, rr = w.R + 0.004;
        const g = H(w.x + Math.cos(a) * rr, w.z + Math.sin(a) * rr);
        const len = (tp - g) * R.r(0.4, 1.0) * sm(CAM_A + 0.85, CAM_A + 1.2, a) * sm(CAM_A + 2.15, CAM_A + 1.8, a);
        if (len < 0.02) continue;
        ivyStrand([w.x + Math.cos(a) * rr, tp, w.z + Math.sin(a) * rr], [0, -1, 0], [Math.cos(a), 0, Math.sin(a)], len, 0.8);
      }
      continue;
    }
    if (w.pier) {
      // a vine climbing one pier
      if (Math.abs(w.x + 0.31) < 0.01) for (let k = 0; k < 6; k++) ivyStrand([w.x + R.s() * 0.025, w.top, w.z + w.w / 2 + 0.003], [0, -1, 0], [0, 0, 1], (w.top - w.g) * R.r(0.5, 1), 0.85);
      continue;
    }
    if (!w.ivy) continue;
    for (const [s0, s1, side] of w.ivy) {
      const out = [w.nx * side, 0, w.nz * side];
      for (let s = s0; s < s1; s += 0.012) {
        const x = w.p0[0] + w.ux * s, z = w.p0[1] + w.uz * s;
        // actual stepped top: highest course below the broken profile
        const top = w.courses.filter((yb) => yb < w.top(s) - 0.02).pop();
        if (top === undefined) continue;
        const tp = Math.min(w.top(s), top + w.ch) - 0.004;
        const g = H(x, z), edge = sm(s0, s0 + 0.08, s) * sm(s1, s1 - 0.08, s);
        const len = (tp - g) * R.r(0.3, 1.0) * edge;
        if (len < 0.015) continue;
        const pTop = [x + out[0] * (w.thick / 2 + 0.002), tp, z + out[2] * (w.thick / 2 + 0.002)];
        ivyStrand(pTop, [0, -1, 0], out, len, 0.85);
        // leaves spilling over the wall top
        for (let k = 0; k < 3; k++) {
          const q = [x + out[0] * R.r(-w.thick / 2, w.thick / 2), tp + 0.004, z + out[2] * R.r(-w.thick / 2, w.thick / 2)];
          const cc = ivyCols[Math.floor(R() * ivyCols.length)];
          leaf(Fs, W(q), V.norm([R.s() * 0.3, 1, R.s() * 0.3]), V.norm([R.s(), 0, R.s()]), R.r(0.011, 0.016), mul3(cc, 0.75), cc, 0.002, R() * 6, 0.62);
        }
      }
    }
  }
  // vines spiralling up two standing columns
  for (const cm of town.columns.filter((q) => q.full).slice(0, 2)) {
    for (let s = 0; s < 1; s += 0.004) {
      const a = s * Math.PI * 2 * 3.2, rr = cm.r + 0.004, y = cm.y0 + 0.02 + s * (cm.top - cm.y0 - 0.04);
      if (R() > 0.7) continue;
      const out = [Math.cos(a), 0, Math.sin(a)];
      const cc = ivyCols[Math.floor(R() * ivyCols.length)];
      leaf(Fs, W([cm.x + out[0] * rr, y, cm.z + out[2] * rr]), V.norm(V.add(out, [0, 0.3, 0])), V.norm([-out[2], -0.6, out[0]]), R.r(0.01, 0.015), mul3(cc, 0.7), cc, 0.002, R() * 6, 0.6);
    }
  }
  // ── shrubs at wall bases and in corners ──
  const shrubs = [[-0.86, 0.1, 0.06], [-0.6, -0.86, 0.07], [0.15, -0.9, 0.06], [-0.3, 0.55, 0.05], [0.95, -0.2, 0.05], [-0.42, 0.95, 0.045],
    [0.62, 0.9, 0.05], [-0.15, -0.5, 0.05], [0.05, 0.92, 0.04], [-0.88, 0.72, 0.05], [0.4, -0.88, 0.05], [-0.7, -0.45, 0.04], [0.92, 0.55, 0.045]];
  for (const [x, z, r] of shrubs) {
    const g = surf(x, z);
    leafCluster(Fs, R, W([x, g + r * 0.5, z]), r * 1.2, r * 0.75, r * 1.2, Math.round(r * r * 90000), leafCols, 0.018, 0.004, R() * 6);
  }
  // ── grass, ground cover, flowers ──
  const occupied = (x, z) => map.at(x, z) > H(x, z) + 0.002;
  const nearSolid = (x, z) => { let k = 0; for (const [dx, dz] of [[0.025, 0], [-0.025, 0], [0, 0.025], [0, -0.025]]) if (occupied(x + dx, z + dz)) k++; return k; };
  const gc = [col('#355A1F'), col('#4D6E28'), col('#6B8A35'), col('#8E9A4A'), col('#A8A45E')];
  const hw = 1.15;
  const N_GRASS = 52000;
  let placed = 0;
  for (let tries = 0; tries < N_GRASS * 3 && placed < N_GRASS; tries++) {
    const x = R.r(-hw, hw), z = R.r(-hw, hw);
    if (rrSdf(x, z, hw, hw, 0.24) > -0.006) continue;
    if (occupied(x, z)) continue;
    const ns = nearSolid(x, z), patch = ground.noise.fbm2(x * 3 + 7, z * 3, { octaves: 2 });
    const dens = 0.35 + 0.4 * cl(0.5 + patch) + 0.25 * (ns > 0 ? 1 : 0);
    if (R() > dens) continue;
    const g = H(x, z);
    const h = (0.014 + 0.03 * R() * R()) * (ns ? 1.35 : 1) * (0.7 + 0.6 * cl(0.5 + patch));
    const ang = R() * Math.PI, lean = [R.s() * 0.5, R.s() * 0.5];
    const ci = Math.min(gc.length - 1, Math.floor(R() * 3 + (R() < 0.15 ? 2 : 0)));
    blade(F, x, g + base - 0.003, z, h, 0.0022 + 0.0013 * R(), lean, ang, mul3(gc[0], 0.7), mul3(gc[ci + 1] || gc[ci], R.r(0.85, 1.1)), R() * 6);
    placed++;
  }
  // tufts in the paving joints
  for (const [px, pz, hx, hz] of town.paved) {
    if (R() > 0.55) continue;
    const k = Math.floor(R() * 4), sx = k < 2 ? (k ? 1 : -1) * hx : R.s() * hx, sz = k >= 2 ? (k === 2 ? 1 : -1) * hz : R.s() * hz;
    const x = px + sx, z = pz + sz, g = H(x, z) + 0.006;
    for (let b = 0; b < 6; b++) blade(F, x + R.s() * 0.006, g + base, z + R.s() * 0.006, R.r(0.008, 0.022), 0.0018, [R.s() * 0.6, R.s() * 0.6], R() * 3, mul3(gc[0], 0.7), mul3(gc[1 + Math.floor(R() * 2)], 1), R() * 6);
  }
  // clover-like ground cover leaves in patches
  for (let k = 0; k < 9000; k++) {
    const x = R.r(-hw, hw), z = R.r(-hw, hw);
    if (rrSdf(x, z, hw, hw, 0.24) > -0.01 || occupied(x, z)) continue;
    if (ground.noise.fbm2(x * 6 + 1, z * 6 + 4, { octaves: 2 }) < 0.05) continue;
    const g = H(x, z), cc = leafCols[Math.floor(R() * 3)];
    leaf(F, [x, g + base + 0.002, z], V.norm([R.s() * 0.3, 1, R.s() * 0.3]), V.norm([R.s(), 0.15, R.s()]), R.r(0.008, 0.013), mul3(cc, 0.65), mul3(cc, 0.95), 0.0015, R() * 6, 0.7);
  }
  // flowers: stalk + five petals
  const flowerCols = [col('#F2EFE6'), col('#F0D45A'), col('#C9A6E8'), col('#D8483A'), col('#F3B6C8')];
  for (let k = 0, made = 0; k < 6000 && made < 900; k++) {
    const x = R.r(-hw, hw), z = R.r(-hw, hw);
    if (rrSdf(x, z, hw, hw, 0.24) > -0.02 || occupied(x, z)) continue;
    if (ground.noise.fbm2(x * 4 + 9, z * 4, { octaves: 2 }) < 0.1 && R() > 0.15) continue;
    const g = H(x, z) + base, h = R.r(0.018, 0.04), fc = flowerCols[Math.floor(Math.pow(R(), 1.4) * flowerCols.length)], ph = R() * 6;
    blade(F, x, g, z, h, 0.0012, [0, 0], R() * 3, mul3(gc[0], 0.8), gc[1], ph, 0.3);
    const top = [x, g + h * 0.97, z], fr = R.r(0.004, 0.007), sw = 0.3 * h;
    const ctr = F.vert(V.add(top, [0, 0.001, 0]), [0, 1, 0], [sw, ph], mul3(col('#E0B030'), 1));
    const ring = [];
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2, rr = i % 2 ? fr * 0.45 : fr;
      ring.push(F.vert([top[0] + Math.cos(a) * rr, top[1] - (i % 2 ? 0 : 0.0012), top[2] + Math.sin(a) * rr], [0, 1, 0], [sw, ph], fc));
    }
    for (let i = 0; i < 10; i++) F.tri(ctr, ring[i], ring[(i + 1) % 10]);
    made++;
  }
  return { F, Fs, bark };
}

function buildFloodGrowth(ground, town, pal, seed) {
  const R = rng(seed + 300);
  const base = RUINS_DIMS.base, H = ground.raw, L = RUINS_DIMS.level;
  const F = new Batch(), Fs = new Batch();
  const map = rasterSolids(town.solids, 400);
  const occupied = (x, z) => map.at(x, z) > H(x, z) + 0.002;
  const hw = 1.15;
  const weed = [col('#3D5226'), col('#4F6430'), col('#5E6E2E'), col('#6E7836')];
  // waterweeds: ribbons from the bed rising towards the surface (slow sway)
  for (let k = 0, n = 0; k < 20000 && n < 3600; k++) {
    const x = R.r(-hw, hw), z = R.r(-hw, hw);
    if (rrSdf(x, z, hw, hw, 0.24) > -0.01) continue;
    const g = Math.max(H(x, z), map.at(x, z) + 0.001), depth = L - g;
    if (depth < 0.03) continue;
    if (ground.noise.fbm2(x * 5 + 2, z * 5, { octaves: 2 }) < -0.1 && R() > 0.2) continue;
    const h = depth * R.r(0.3, 0.85), cc = weed[Math.floor(R() * weed.length)];
    blade(F, x, g + base, z, h, R.r(0.0018, 0.003), [R.s() * 0.25, R.s() * 0.25], R() * 3, mul3(cc, 0.6), mul3(cc, 1.1), R() * 6, 0.6);
    n++;
  }
  // reeds and grass around the hill shore and in shallow corners
  const gc = [col('#3E5A24'), col('#5B7030'), col('#7A8740'), col('#9A9656')];
  for (let k = 0, n = 0; k < 60000 && n < 14000; k++) {
    const x = R.r(-hw, hw), z = R.r(-hw, hw);
    if (rrSdf(x, z, hw, hw, 0.24) > -0.008 || occupied(x, z)) continue;
    const g = H(x, z), d = L - g;
    if (d > 0.035) continue;
    const reed = d > -0.02;
    const h = reed ? R.r(0.04, 0.11) : R.r(0.012, 0.035);
    const cc = gc[1 + Math.floor(R() * 3)];
    blade(F, x, g + base, z, h, reed ? 0.0022 : 0.002, [R.s() * 0.3, R.s() * 0.3], R() * 3, mul3(gc[0], 0.7), cc, R() * 6, reed ? 0.25 : 0.35);
    n++;
  }
  // moss cushions on the wall tops above water (small leaf tufts)
  for (const w of town.walls) {
    if (w.tower || w.pier || !w.courses) continue;
    for (let s = 0; s < w.L; s += 0.02) {
      if (R() > 0.35) continue;
      const top = w.courses.filter((yb) => yb < w.top(s) - 0.02).pop();
      if (top === undefined) continue;
      const y = Math.min(w.top(s), top + w.ch) + 0.002;
      if (y < L + 0.02) continue;
      const x = w.p0[0] + w.ux * s, z = w.p0[1] + w.uz * s;
      for (let b = 0; b < 8; b++) blade(F, x + R.s() * 0.02, y + base, z + R.s() * 0.02, R.r(0.006, 0.02), 0.0018, [R.s() * 0.6, R.s() * 0.6], R() * 3, mul3(gc[0], 0.7), gc[1 + Math.floor(R() * 2)], R() * 6);
    }
  }
  return { F, Fs, bark: new Batch() };
}

// ───────────────────────────── WGSL ─────────────────────────────
const FOLIAGE_COMMON = /* wgsl */`
struct Wind { a: vec4f, b: vec4f };   // a: dir x, dir z, strength, time scale; b: gust boost, flutter, translucency, 0
@group(1) @binding(0) var<uniform> W: Wind;
fn swayOff(p: vec3f, n: vec3f, amt: f32, ph: f32) -> vec3f {
  let t = F.camPos.w * W.a.w;
  let d = normalize(vec2f(W.a.x, W.a.y) + vec2f(1e-5, 0.0));
  let tr = dot(p.xz, d) * 3.0;
  let gust = 0.55 + 0.45 * sin(t * 0.7 - tr) * sin(t * 0.31 + 1.3 - tr * 0.5);
  let s1 = sin(t * 2.1 + ph - tr * 2.0);
  let s2 = sin(t * 3.3 + ph * 1.7);
  let k = amt * W.a.z * (1.0 + W.b.x);
  let h = d * k * (gust * 0.8 + 0.35 * s1) + vec2f(-d.y, d.x) * k * 0.3 * s2;
  let fl = n * amt * W.b.y * sin(t * 7.0 + ph * 3.0);
  return vec3f(h.x, -0.25 * k * gust, h.y) + fl;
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
  if (!ff) { N = -N; }
  let Vd = normalize(F.camPos.xyz - v.wp);
  let sh = shadowAt(v.wp, N, v.pos.xy);
  var s: Surf;
  s.base = v.col; s.rough = 0.62; s.metal = 0.0; s.cc = 0.0; s.ccr = 0.3; s.spec = 0.45;
  var c = shadeLit(v.wp, N, Vd, s, sh);
  // light through the leaf (back-lit translucency)
  let L = normalize(F.sunDir.xyz);
  let back = sat(dot(-N, L)) * W.b.z;
  c += v.col * F.sunColor.rgb * back * sh * 0.32 * (0.4 + 0.6 * pow(sat(dot(-Vd, L)), 2.0));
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
  box: vec4f,    // half width, half depth, ground y (world), top y (world)
  cnt: vec4f,    // leaves, pollen, motes, mist
  wind: vec4f,   // dir x, dir z, pulse, water y (world)
  misc: vec4f,   // rift point count, 0, 0, 0
  rift: array<vec4f, 8>,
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
  let n0 = PU.cnt.x; let n1 = n0 + PU.cnt.y; let n2 = n1 + PU.cnt.z;
  let hw = PU.box.x * 0.92; let hd = PU.box.y * 0.92;
  let gy = PU.box.z; let top = PU.box.w;
  var P = vec3f(0.0); var size = 0.01; var col = vec3f(1.0); var a = 1.0; var kind = 0.0;
  var stretch = vec2f(1.0); var roll = 0.0;
  if (fi < n0) {
    // falling leaf, tumbling
    let T = 11.0 + 9.0 * r1;
    let ph = fract(t / T + r2);
    let y = top - ph * (top - gy - 0.02);
    let wob = sin(t * 1.1 + r3 * 30.0);
    P = vec3f((r4 * 2.0 - 1.0) * hw + PU.wind.x * ph * 0.35 + 0.04 * wob, y, (r5 * 2.0 - 1.0) * hd + PU.wind.y * ph * 0.35 + 0.04 * cos(t * 0.9 + r6 * 20.0));
    size = 0.008 + 0.005 * r6;
    let spin = t * (1.2 + 2.0 * r3) + r1 * 6.0;
    stretch = vec2f(0.25 + 0.75 * abs(cos(spin)), 0.5);
    roll = spin * 0.4 + r2 * 6.0;
    col = mix(mix(vec3f(0.13, 0.22, 0.05), vec3f(0.3, 0.3, 0.08), r5), vec3f(0.34, 0.2, 0.06), step(0.88, r6));
    a = smoothstep(0.0, 0.04, ph) * (1.0 - smoothstep(0.94, 1.0, ph));
    kind = 0.0;
  } else if (fi < n1) {
    // pollen / seeds drifting in the light
    let y = gy + 0.03 + 0.55 * r3 + 0.03 * sin(t * 0.5 + r4 * 20.0);
    P = vec3f((r1 * 2.0 - 1.0) * hw + 0.05 * sin(t * 0.21 + r5 * 30.0), y, (r2 * 2.0 - 1.0) * hd + 0.05 * cos(t * 0.17 + r6 * 30.0));
    size = 0.0022 + 0.002 * r4;
    col = vec3f(1.0, 0.95, 0.82) * (0.45 + 0.4 * r5);
    a = 0.55 + 0.45 * sin(t * (0.8 + r6) + r1 * 20.0);
    kind = 1.0;
  } else if (fi < n2) {
    let nr = i32(PU.misc.x);
    if (r1 < 0.45 && nr > 1) {
      // motes rising out of the rift in slow spirals
      let fk = r2 * f32(nr - 1);
      let k = min(i32(fk), nr - 2);
      let p0 = mix(PU.rift[k].xyz, PU.rift[k + 1].xyz, fract(fk));
      let ph = fract(t * (0.025 + 0.03 * r4) + r5);
      let ang = t * (0.4 + r6) + r1 * 40.0;
      let rad = 0.015 + 0.16 * ph;
      P = p0 + vec3f(cos(ang) * rad, ph * 0.55, sin(ang) * rad);
      a = smoothstep(0.0, 0.08, ph) * (1.0 - smoothstep(0.55, 1.0, ph));
      col = mix(vec3f(0.3, 2.6, 2.3), vec3f(1.6, 0.7, 3.2), step(0.68, r6)) * (1.0 + 2.5 * PU.wind.z);
      size = 0.0025 + 0.003 * r4;
    } else {
      // slow dust in the still air
      let y = gy + 0.04 + 0.7 * r3 + 0.02 * sin(t * 0.3 + r4 * 20.0);
      P = vec3f((r5 * 2.0 - 1.0) * hw + 0.03 * sin(t * 0.13 + r2 * 9.0), y, (r6 * 2.0 - 1.0) * hd + 0.03 * cos(t * 0.11 + r1 * 9.0));
      col = vec3f(0.55, 0.5, 0.9) * (0.4 + 0.5 * r2) * (1.0 + PU.wind.z);
      a = 0.6;
      size = 0.0022 + 0.002 * r4;
    }
    kind = 2.0;
  } else {
    // low mist over the water
    let s = fract(r1 + t * 0.006 * (0.5 + r2));
    let L = PU.box.x * 2.0;
    let d = normalize(vec2f(PU.wind.x, PU.wind.y) + vec2f(1e-4, 0.0));
    let sd = vec2f(-d.y, d.x);
    let xz = d * (s * 2.0 - 1.0) * PU.box.x * 0.9 + sd * (r3 * 2.0 - 1.0) * PU.box.x * 0.9;
    P = vec3f(xz.x, PU.wind.w + 0.015 + 0.07 * r4 * r4, xz.y);
    size = 0.16 + 0.22 * r5;
    a = 0.07 * smoothstep(0.0, 0.15, s) * (1.0 - smoothstep(0.85, 1.0, s));
    stretch = vec2f(1.6, 0.5);
    kind = 3.0;
  }
  let toCam = F.camPos.xyz - P;
  let dist = length(toCam);
  let Vd = toCam / dist;
  var Rt = cross(vec3f(0.0, 1.0, 0.0), Vd);
  if (length(Rt) < 1e-4) { Rt = vec3f(1.0, 0.0, 0.0); }
  Rt = normalize(Rt);
  let Up = cross(Vd, Rt);
  let pix = dist * 2.0 / (F.proj[1][1] * F.viewport.y);
  let s0 = size;
  size = max(size, pix * 1.3);
  a *= min(1.0, (s0 / size) * (s0 / size) * 1.5);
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
  let k = i32(v.kind + 0.5);
  let r2 = dot(v.uv, v.uv);
  var c = v.col;
  var alphaK = 1.0;
  if (k == 0) {
    // leaf outline: pointed ellipse
    let w = 0.62 * (1.0 - v.uv.x * v.uv.x);
    a *= 1.0 - smoothstep(w - 0.12, w, abs(v.uv.y));
    let L = normalize(F.sunDir.xyz);
    c = v.col * (irradiance(vec3f(0.0, 1.0, 0.0)) * 0.9 + F.sunColor.rgb * 0.4);
  } else if (k == 1) {
    a *= exp(-r2 * 3.5);
    c = v.col * (irradiance(vec3f(0.0, 1.0, 0.0)) * 0.6 + F.sunColor.rgb * 0.5);
    alphaK = 0.25;
  } else if (k == 2) {
    a *= exp(-r2 * 3.0);
    alphaK = 0.15;
  } else {
    a *= exp(-r2 * 2.4) * sat(1.0 - r2);
    c = mix(F.fog.rgb, vec3f(0.85, 0.88, 0.9), 0.35) * (irradiance(vec3f(0.0, 1.0, 0.0)) * 0.7 + F.sunColor.rgb * 0.15) * 1.2;
  }
  let sceneD = linDepth(opaqueDepthAt(v.pos.xy));
  let selfD = linDepth(v.pos.z);
  a *= sat((sceneD - selfD) / select(0.02, 0.25, k == 3));
  a = clamp(a, 0.0, 1.0);
  if (a < 0.003) { discard; }
  if (k != 2) { c = fogMix(c, v.wp); }
  return vec4f(c * a, a * alphaK);
}
`;

// coast water with the island's side-mirror patch (the flooded town has open water at every glass side)
const RIM_FALLBACK = `  if (rimOut) {
    ruv = uv; dr = d0;
    hp = F.invViewProj * vec4f(vec2f(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0), d0, 1.0);
    fp = hp.xyz / hp.w;
  }`;
const RIM_TIR = `  if (rimOut) {
    ruv = uv; dr = d0;
    hp = F.invViewProj * vec4f(vec2f(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0), d0, 1.0);
    fp = hp.xyz / hp.w;
    let out2 = any(abs(fp.xz - WU.origin.xz) > WU.dims.xy + vec2f(0.01)) || fp.y < WU.origin.y - 0.005;
    if (out2 && !isWall) {
      var tirD = refract(-Vd, N, 0.752);
      if (dot(tirD, tirD) < 0.25) { tirD = -Vd; }
      var tirP = v.wp;
      let hb = WU.dims.xy - vec2f(0.006);
      let o2 = WU.origin.xz;
      for (var ti = 0; ti < 56; ti++) {
        tirP += tirD * 0.014;
        let lp = tirP.xz - o2;
        if (lp.x > hb.x) { tirP.x = o2.x + 2.0 * hb.x - lp.x; tirD.x = -abs(tirD.x); }
        if (lp.x < -hb.x) { tirP.x = o2.x - 2.0 * hb.x - lp.x; tirD.x = abs(tirD.x); }
        if (lp.y > hb.y) { tirP.z = o2.y + 2.0 * hb.y - lp.y; tirD.z = -abs(tirD.z); }
        if (lp.y < -hb.y) { tirP.z = o2.y - 2.0 * hb.y - lp.y; tirD.z = abs(tirD.z); }
        let bedY = WU.origin.w - simAt(tirP.xz).z;
        if (tirP.y <= bedY) { tirP.y = bedY; break; }
      }
      let tc = F.viewProj * vec4f(tirP, 1.0);
      ruv = clamp(vec2f(tc.x / tc.w * 0.5 + 0.5, 0.5 - tc.y / tc.w * 0.5), vec2f(0.0), vec2f(1.0));
      fp = tirP;
    }
  }`;
const NV_FULL = 'let Nv = (F.view * vec4f(N, 0.0)).xyz;';
const NV_SLOPE = 'let Nv = (F.view * vec4f(select(N - vec3f(0.0, 1.0, 0.0), N, isWall), 0.0)).xyz;';
// still flood water: a much fainter lapping line around the stones than the coast's surf
const FOAM_FULL = 'c = mix(c, foamCol, foam * 0.85);';
const FLOOD_WATER_WGSL = WATER_WGSL.replace(RIM_FALLBACK, RIM_TIR).replace(NV_FULL, NV_SLOPE).replace(FOAM_FULL, 'c = mix(c, foamCol, foam * 0.22);');

// ───────────────────────────── rift glow (supernatural) ─────────────────────────────
function buildRiftGlow(ground, seed) {
  const R = rng(seed + 555);
  const glow = new Batch(), veins = new Batch();
  const H = ground.height, raw = ground.raw;
  const strip = (pts, main) => {
    // ribbon along the trench bottom
    const n = pts.length;
    for (let i = 0; i < n; i++) {
      const p = pts[i], q = pts[Math.min(n - 1, i + 1)], o = pts[Math.max(0, i - 1)];
      const dx = q[0] - o[0], dz = q[1] - o[1], L = Math.hypot(dx, dz) || 1, nx = -dz / L, nz = dx / L;
      const ri = ground.riftInfo(p[0], p[1]);
      const w = Math.max(0.002, ri.w * (main ? 0.62 : 0.55));
      const y = H(p[0], p[1]) + 0.004;
      glow.vert([p[0] - nx * w, y, p[1] - nz * w], [0, 1, 0], [0, 0], [1, 1, 1]);
      glow.vert([p[0] + nx * w, y, p[1] + nz * w], [0, 1, 0], [0, 0], [1, 1, 1]);
    }
    const b = glow.n - n * 2;
    for (let i = 0; i < n - 1; i++) { const a = b + i * 2; glow.tri(a, a + 1, a + 3); glow.tri(a, a + 3, a + 2); }
  };
  const dense = (pts) => {   // resample so the ribbon follows the trench closely
    const out = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, az] = pts[i], [bx, bz] = pts[i + 1], k = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 0.008));
      for (let j = 0; j < k; j++) out.push([mix(ax, bx, j / k), mix(az, bz, j / k)]);
    }
    out.push(pts[pts.length - 1]);
    return out;
  };
  strip(dense(ground.rift.main), true);
  strip(dense(ground.rift.branch), false);
  // glowing veins creeping out over the ground from the rift
  const all = [...ground.rift.main, ...ground.rift.branch];
  for (let k = 0; k < 46; k++) {
    const s = all[Math.floor(R() * all.length)];
    let x = s[0], z = s[1], a = R() * Math.PI * 2;
    const L = R.r(0.08, 0.3), w0 = R.r(0.0025, 0.005);
    const pts = [];
    for (let d = 0; d < L; d += 0.008) { a += R.s() * 0.6; x += Math.cos(a) * 0.008; z += Math.sin(a) * 0.008; if (rrSdf(x, z, 1.15, 1.15, 0.24) > -0.02) break; pts.push([x, z, d / L]); }
    if (pts.length < 3) continue;
    const b = veins.n;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i], q = pts[Math.min(pts.length - 1, i + 1)], o = pts[Math.max(0, i - 1)];
      const dx = q[0] - o[0], dz = q[1] - o[1], l = Math.hypot(dx, dz) || 1, nx = -dz / l, nz = dx / l, w = w0 * (1 - p[2] * 0.9);
      const y = Math.max(H(p[0], p[1]), raw(p[0], p[1]) - 0.02) + 0.0018;
      veins.vert([p[0] - nx * w, y, p[1] - nz * w], [0, 1, 0], [0, 0], [1, 1, 1]);
      veins.vert([p[0] + nx * w, y, p[1] + nz * w], [0, 1, 0], [0, 0], [1, 1, 1]);
    }
    for (let i = 0; i < pts.length - 1; i++) { const a2 = b + i * 2; veins.tri(a2, a2 + 1, a2 + 3); veins.tri(a2, a2 + 3, a2 + 2); }
  }
  return { glow: glow.mesh(), veins: veins.mesh() };
}

// ───────────────────────────── build everything (no GPU) ─────────────────────────────
function buildRuinsGeometry(kind, seed) {
  const pal = PALETTES[kind];
  const ground = makeGround(kind, seed);
  const grid = buildGrid();
  const { terrain, skirt } = buildTerrain(ground, grid, kind, pal);
  const town = buildTown(kind, ground, pal, seed);
  let veg = null;
  if (kind === 'overgrown') veg = buildOvergrowth(ground, town, pal, seed);
  else if (kind === 'flooded') veg = buildFloodGrowth(ground, town, pal, seed);
  const rift = kind === 'supernatural' ? buildRiftGlow(ground, seed) : null;
  return { kind, pal, ground, grid, terrain, skirt, town, veg, rift };
}

// floating debris on the flood: planks, beams and leaf rafts (local meshes, centred)
function buildFloaters(seed, pal) {
  const R = rng(seed + 1234), out = [];
  const woodC = col(pal.wood);
  const spots = [[0.55, 0.62], [-0.1, 0.3], [0.32, -0.08], [-0.25, -0.05], [0.8, 0.35], [0.05, 0.62], [-0.4, 0.15], [0.62, 0.15], [0.25, 0.85]];
  spots.forEach(([x, z], i) => {
    const m = stoneMesh(R.r(0.08, 0.16), 0.008, R.r(0.016, 0.026), { r: 0.002, seg: 0.02, amp: 0.0005, chip: 0.002, seed: i * 7 });
    const tint = mul3(woodC, R.r(0.7, 1.15));
    const C = m.colors, P = m.positions;
    for (let k = 0; k < C.length; k += 3) { const v = 0.85 + 0.2 * NZ.simplex3(P[k] * 120, P[k + 1] * 40, P[k + 2] * 300 + i); C[k] = tint[0] * v; C[k + 1] = tint[1] * v; C[k + 2] = tint[2] * v; }
    out.push({ mesh: m, x, z, yaw: R() * 6, mat: 'wood', draft: 0.0025, phase: R() * 6 });
  });
  // leaf rafts: small clusters of flat floating leaves
  const leafC = [col('#5E6E2C'), col('#7A7432'), col('#8C6A2C'), col('#4E6328')];
  for (let i = 0; i < 16; i++) {
    const B = new Batch();
    const nL = 3 + Math.floor(R() * 6);
    for (let k = 0; k < nL; k++) {
      const p = [R.s() * 0.025, 0.001 * k, R.s() * 0.025], cc = leafC[Math.floor(R() * leafC.length)];
      leaf(B, p, [0, 1, 0], V.norm([R.s(), 0, R.s()]), R.r(0.016, 0.026), mul3(cc, 0.8), cc, 0, 0, 0.5);
    }
    const m = B.mesh();
    const x = R.r(-0.9, 0.95), z = R.r(-0.5, 0.95);
    out.push({ mesh: m, x, z, yaw: R() * 6, mat: 'leaf', draft: -0.0008, phase: R() * 6 });
  }
  return out;
}

// ───────────────────────────── createRuins ─────────────────────────────
/**
 * Build the ruins diorama into `scene`.
 * opts: kind ('overgrown' | 'flooded' | 'supernatural'), seed (5), floor (true), environment (true), autoUpdate (true),
 *       wind (1; overgrown sway strength), particles (1; 0 = off), swell (flooded, 0.0015), absorption, refraction, caustics
 * Returns { update(t, dt), onPointer(event, viewport) -> bool, dispose(), items, lights, ready, dims, kind, sim? }.
 */
export function createRuins(engine, scene, opts = {}) {
  const kind = RUINS_KINDS.includes(opts.kind) ? opts.kind : 'overgrown';
  const seed = opts.seed ?? 5;
  const D = RUINS_DIMS, base = D.base;
  const geo = buildRuinsGeometry(kind, seed);
  const pal = geo.pal, ground = geo.ground, town = geo.town;
  const items = [], lights = [], ownBuffers = [], meshes = [];
  const add = (m, mat, tr) => { const it = scene.add(m, mat, tr); items.push(it); meshes.push(m); return it; };
  const dev = engine.device;

  if (opts.environment !== false) { scene.setEnvironment(ENVS[kind]); if (scene.shadow) scene.shadow.softness = kind === 'flooded' ? 4.5 : 2.4; }
  if (opts.floor !== false) add(E.plane({ width: 240, depth: 240 }), { color: pal.floor, roughness: 0.94, castShadow: false });
  add(geo.terrain, { color: '#FFFFFF', roughness: 0.92, specular: 0.5 }, { position: [0, base, 0] });
  add(geo.skirt, { color: '#FFFFFF', roughness: 0.92, specular: 0.4 }, { position: [0, base, 0] });
  const stoneMat = { color: '#FFFFFF', roughness: kind === 'flooded' ? 0.74 : 0.86, specular: 0.6, clearcoat: kind === 'flooded' ? 0.12 : 0, clearcoatRoughness: 0.4 };
  add(town.stone.mesh(), stoneMat, { position: [0, base, 0] });
  if (!town.wood.empty) add(town.wood.mesh(), { color: '#FFFFFF', roughness: 0.8, specular: 0.4 }, { position: [0, base, 0] });
  if (!town.tile.empty) add(town.tile.mesh(), { color: '#FFFFFF', roughness: 0.66, specular: 0.6 }, { position: [0, base, 0] });
  if (geo.veg && !geo.veg.bark.empty) add(geo.veg.bark.mesh(), { color: '#FFFFFF', roughness: 0.9, specular: 0.35 }, { position: [0, base, 0] });

  // ── floating pieces (supernatural) ──
  const floating = [];
  for (const f of town.floaters) {
    const mat = f.mat === 'tile' ? { color: '#FFFFFF', roughness: 0.66, specular: 0.6 } : f.mat === 'wood' ? { color: '#FFFFFF', roughness: 0.8 } : stoneMat;
    const it = add(f.mesh, mat, { position: [f.pos[0], f.pos[1] + base, f.pos[2]], rotation: f.rot.slice() });
    floating.push({ it, f, kick: 0 });
  }
  // ── rift glow + lights (supernatural) ──
  let riftLights = [];
  if (geo.rift) {
    add(geo.rift.glow, { color: '#FFFFFF', emissive: pal.rift, emissiveStrength: 12, roughness: 0.5, castShadow: false, receiveShadow: false }, { position: [0, base, 0] });
    if (geo.rift.veins.indices.length) add(geo.rift.veins, { color: '#FFFFFF', emissive: pal.vein, emissiveStrength: 5, roughness: 0.5, castShadow: false, receiveShadow: false }, { position: [0, base, 0] });
    const lp = [[0.82, 0.72, '#4FE8D8', 0.55], [0.5, 0.36, '#6FD8FF', 0.6], [0.22, -0.06, '#4FE8D8', 0.6], [-0.22, -0.2, '#8E7CFF', 0.5], [0.12, 0.6, '#9C7CFF', 0.4]];
    for (const [x, z, c, I] of lp) {
      const l = scene.addLight({ type: 'point', position: [x, base + ground.height(x, z) + 0.05, z], color: c, intensity: I, radius: 0.75, size: 0.05, haze: 0.5, hazeRadius: 0.22 });
      lights.push(l); riftLights.push({ l, I });
    }
    // cold glow among the hovering pieces (tower top, temple)
    for (const [x, y, z, c, I] of [[TOWER.x + 0.1, 0.95, TOWER.z + 0.12, '#8E7CFF', 0.45], [TEMPLE.x, 0.98, TEMPLE.z + 0.1, '#5FE0E8', 0.3], [(HOUSE_A.x0 + HOUSE_A.x1) / 2, 0.85, 0.4, '#A07CFF', 0.35]]) {
      const l = scene.addLight({ type: 'point', position: [x, base + y, z], color: c, intensity: I, radius: 0.8, size: 0.08, haze: 0.25, hazeRadius: 0.25 });
      lights.push(l); riftLights.push({ l, I });
    }
  }

  // ── flooded: water sim + floating debris ──
  let sim = null, simTex = null, waterU = null, waterBG = null, waterLayout = null, seaMesh = null, wet = null;
  const level = D.level, wl = base + level;
  const flood = [];
  if (kind === 'flooded') {
    const { slab } = D, hw = slab.width / 2, hd = slab.depth / 2, r = slab.radius, nx = D.nx, nz = D.nz, dx = slab.width / nx, dz = slab.depth / nz;
    const map = rasterSolids(town.solids, 230);
    const N = nx * nz, bed = new Float32Array(N), bedS = new Float32Array(N), inside = new Uint8Array(N);
    wet = new Uint8Array(N);
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const c = j * nx + i, x = -hw + (i + 0.5) * dx, z = -hd + (j + 0.5) * dz;
      inside[c] = rrSdf(x, z, hw, hd, r) <= 0 ? 1 : 0;
      let b = level - ground.height(x, z);
      if (map.at(x, z) > level + 0.004) b = Math.min(b, -0.02);
      bedS[c] = Math.max(-0.05, b); bed[c] = Math.max(0, b);
      wet[c] = inside[c] && b > 0.004 ? 1 : 0;
    }
    sim = new CoastSim({ nx, nz, dx, dz, bed, wet });
    const ghosts = [];
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const c = j * nx + i; if (inside[c]) continue;
      const nb = [];
      for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const ii = i + a, jj = j + b; if ((a || b) && ii >= 0 && jj >= 0 && ii < nx && jj < nz && inside[jj * nx + ii]) nb.push(jj * nx + ii); }
      if (nb.length) ghosts.push(c, nb);
    }
    const tex = new Float32Array(N * 4);
    const pack = () => {
      const h = sim.h, f = sim.foam;
      for (let c = 0; c < N; c++) { const o = c * 4; tex[o] = inside[c] ? h[c] : 0; tex[o + 1] = inside[c] ? f[c] * 0.35 : 0; tex[o + 2] = bedS[c]; tex[o + 3] = inside[c]; }
      for (let k = 0; k < ghosts.length; k += 2) { const c = ghosts[k], nb = ghosts[k + 1]; let sh = 0, sb = 0; for (const q of nb) { sh += h[q]; sb += bedS[q]; } tex[c * 4] = sh / nb.length; tex[c * 4 + 2] = sb / nb.length; }
    };
    simTex = dev.createTexture({ label: 'ruins-sim', size: [nx, nz], format: 'rgba32float', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
    sim._upload = () => { pack(); dev.queue.writeTexture({ texture: simTex }, tex, { bytesPerRow: nx * 16, rowsPerImage: nz }, [nx, nz, 1]); };
    waterU = dev.createBuffer({ label: 'ruins-water', size: 128, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    const deep = E.color(pal.water), shal = E.color(pal.shallow), foamC = E.color('#E8ECE6'), sdir = V.norm([-0.45, 0, -0.9]);
    dev.queue.writeBuffer(waterU, 0, new Float32Array([
      hw, hd, r, dx, nx, nz, 1 / dx, 1 / dz, 0, base, 0, wl,
      deep[0], deep[1], deep[2], opts.absorption ?? 0.9,
      shal[0], shal[1], shal[2], opts.refraction ?? 0.8,
      foamC[0], foamC[1], foamC[2], opts.caustics ?? 0.8,
      sdir[0], sdir[2], opts.swell ?? 0.0015, 0.8,
      0, 0, 0, 0,
    ]));
    sim._upload();
    const S = GPUShaderStage;
    waterLayout = dev.createBindGroupLayout({ label: 'ruins-water', entries: [
      { binding: 0, visibility: S.VERTEX | S.FRAGMENT, texture: { sampleType: 'unfilterable-float' } },
      { binding: 1, visibility: S.VERTEX | S.FRAGMENT, buffer: { type: 'uniform' } }] });
    waterBG = dev.createBindGroup({ layout: waterLayout, entries: [{ binding: 0, resource: simTex.createView() }, { binding: 1, resource: { buffer: waterU } }] });
    ownBuffers.push(waterU);
    // sea mesh: top grid over the footprint (colour.x = 1) + glass side walls (colour.y = 1), world coordinates
    const g = buildGridN(nx, nz);
    const WP = [], WN = [], WU = [], WC = [], WI = [];
    for (let k = 0; k < g.gx.length; k++) { WP.push(g.gx[k], wl, g.gz[k]); WN.push(0, 1, 0); WU.push(0, 0); WC.push(1, 0, 0); }
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const q = j * (nx + 1) + i; WI.push(q, q + 1, q + nx + 2, q, q + nx + 2, q + nx + 1); }
    orient(WP, WI, () => [0, 1, 0]);
    const ws = WP.length / 3, wallI = [], RN = g.ring.length;
    for (let k = 0; k < RN; k++) {
      const q = g.ring[k], x = g.gx[q], z = g.gz[q], n = rrNormal(x, z, hw, hd, r);
      WP.push(x, wl, z, x, base + Math.min(ground.height(x, z), level), z); WN.push(...n, ...n); WU.push(0, 0, 0, 0); WC.push(1, 1, 0, 0, 1, 0);
    }
    for (let k = 0; k < RN; k++) { const a = ws + k * 2, b = ws + ((k + 1) % RN) * 2; wallI.push(a, a + 1, b + 1, a, b + 1, b); }
    orient(WP, wallI, (a, b, c) => [WN[a * 3] + WN[b * 3] + WN[c * 3], 0, WN[a * 3 + 2] + WN[b * 3 + 2] + WN[c * 3 + 2]]);
    WI.push(...wallI);
    seaMesh = rawMesh(WP, WN, WU, WC, WI);
    meshes.push(seaMesh);
    // floating debris
    for (const fl of buildFloaters(seed, pal)) {
      const c = sim.cellAt(fl.x, fl.z);
      if (c < 0 || !wet[c]) continue;
      const mat = fl.mat === 'wood' ? { color: '#FFFFFF', roughness: 0.72, clearcoat: 0.25, clearcoatRoughness: 0.3 } : { color: '#FFFFFF', roughness: 0.55, clearcoat: 0.3, clearcoatRoughness: 0.2, doubleSided: true, castShadow: false };
      const it = add(fl.mesh, mat, { position: [fl.x, wl + fl.draft, fl.z], rotation: [0, fl.yaw, 0] });
      flood.push({ it, fl, vx: 0, vz: 0, x: fl.x, z: fl.z });
    }
  }

  // ── foliage pipeline (overgrown / flooded) ──
  const S = GPUShaderStage;
  const fol = [];
  let windU = null, windBG = null, windLayout = null, folPipe = null, folShadowPipe = null;
  const windK = opts.wind ?? 1;
  const windData = new Float32Array([0.75, 0.35, (kind === 'flooded' ? 0.6 : 1) * windK, kind === 'flooded' ? 0.55 : 1, 0, kind === 'flooded' ? 0.1 : 0.35, 0.9, 0]);
  if (geo.veg) {
    for (const [b, shadow] of [[geo.veg.F, false], [geo.veg.Fs, true]]) {
      if (b.empty) continue;
      const m = b.mesh();
      meshes.push(m);
      fol.push({ mesh: m, shadow });
    }
    windU = dev.createBuffer({ label: 'ruins-wind', size: 32, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    dev.queue.writeBuffer(windU, 0, windData);
    ownBuffers.push(windU);
    windLayout = dev.createBindGroupLayout({ label: 'ruins-wind', entries: [{ binding: 0, visibility: S.VERTEX | S.FRAGMENT, buffer: { type: 'uniform' } }] });
    windBG = dev.createBindGroup({ layout: windLayout, entries: [{ binding: 0, resource: { buffer: windU } }] });
  }

  // ── particles ──
  const pCounts = kind === 'overgrown' ? [320, 1100, 0, 0] : kind === 'flooded' ? [0, 0, 0, 110] : [0, 0, 1100, 0];
  const pK = opts.particles ?? 1;
  const pc = pCounts.map((v) => Math.round(v * pK));
  const pTotal = pc.reduce((a, b) => a + b, 0);
  const PUd = new Float32Array(48);
  const writePU = (pulse = 0) => {
    PUd.set([1.15, 1.15, base + D.ground, base + D.ground + 0.75], 0);
    PUd.set(pc, 4);
    PUd.set([0.75, 0.35, pulse, wl], 8);
    if (ground.rift) {
      const pts = [];
      const m = ground.rift.main;
      for (let i = 0; i < 8; i++) { const p = m[Math.min(m.length - 1, Math.round((i / 7) * (m.length - 1)))]; pts.push([p[0], base + ground.height(p[0], p[1]) + 0.01, p[1]]); }
      PUd.set([8, 0, 0, 0], 12);
      pts.forEach((p, i) => PUd.set([p[0], p[1], p[2], 0], 16 + i * 4));
    }
    dev.queue.writeBuffer(pU, 0, PUd);
  };
  const pU = dev.createBuffer({ label: 'ruins-particles', size: PUd.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  ownBuffers.push(pU);
  writePU();
  const pLayout = dev.createBindGroupLayout({ label: 'ruins-particles', entries: [{ binding: 0, visibility: S.VERTEX | S.FRAGMENT, buffer: { type: 'uniform' } }] });
  const pBG = dev.createBindGroup({ layout: pLayout, entries: [{ binding: 0, resource: { buffer: pU } }] });
  let pPipe = null, waterPipe = null, disposed = false;

  // ── pipelines ──
  const report = (m) => { E.gpuErrors.push('ruins: ' + m); console.error('[ruins] ' + m); };
  const compile = async (label, code) => {
    const mod = dev.createShaderModule({ label, code });
    const info = await mod.getCompilationInfo();
    let bad = false;
    for (const m of info.messages) { const s = `${label} wgsl ${m.type} L${m.lineNum}:${m.linePos} ${m.message}`; if (m.type === 'error') { bad = true; report(s); } else console.warn('[ruins] ' + s); }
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
  const jobs = [];
  if (fol.length) {
    jobs.push((async () => {
      const mod = await compile('ruins-foliage', E.WGSL.frame + FOLIAGE_WGSL);
      if (!mod) return false;
      folPipe = await makePipe('ruins-foliage', {
        layout: dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.frame, windLayout] }),
        vertex: { module: mod, entryPoint: 'vs_fol', buffers: [E.VERTEX_LAYOUT] },
        fragment: { module: mod, entryPoint: 'fs_fol', targets: [{ format: engine.formats.color }] },
        primitive: { cullMode: 'none' },
        depthStencil: { format: engine.formats.depth, depthWriteEnabled: true, depthCompare: 'less' },
        multisample: { count: engine.formats.sampleCount },
      });
      const smod = await compile('ruins-foliage-shadow', E.WGSL.frameStruct + FOLIAGE_SHADOW_WGSL);
      if (smod) folShadowPipe = await makePipe('ruins-foliage-shadow', {
        layout: dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.shadowFrame, windLayout] }),
        vertex: { module: smod, entryPoint: 'vs_fols', buffers: [E.VERTEX_LAYOUT] },
        primitive: { cullMode: 'none' },
        depthStencil: { format: engine.formats.shadow, depthWriteEnabled: true, depthCompare: 'less', depthBias: 2, depthBiasSlopeScale: 2.0 },
      });
      if (!disposed) scene.changed();
      return !!folPipe;
    })());
  }
  if (seaMesh) {
    jobs.push((async () => {
      const mod = await compile('ruins-water', E.WGSL.frame + E.WGSL.trans + FLOOD_WATER_WGSL);
      if (!mod) return false;
      waterPipe = await makePipe('ruins-water', {
        layout: dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.frame, waterLayout, engine.layouts.trans] }),
        vertex: { module: mod, entryPoint: 'vs_water', buffers: [E.VERTEX_LAYOUT] },
        fragment: { module: mod, entryPoint: 'fs_water', targets: [{ format: engine.formats.color }] },
        primitive: { cullMode: 'back' },
        depthStencil: { format: engine.formats.depth, depthWriteEnabled: false, depthCompare: 'less' },
        multisample: { count: engine.formats.sampleCount },
      });
      if (!disposed) scene.changed();
      return !!waterPipe;
    })());
  }
  if (pTotal > 0) {
    jobs.push((async () => {
      const mod = await compile('ruins-particles', E.WGSL.frame + E.WGSL.trans + PARTICLE_WGSL);
      if (!mod) return false;
      pPipe = await makePipe('ruins-particles', {
        layout: dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.frame, pLayout, engine.layouts.trans] }),
        vertex: { module: mod, entryPoint: 'vs_p', buffers: [] },
        fragment: { module: mod, entryPoint: 'fs_p', targets: [{ format: engine.formats.color, blend: {
          color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
          alpha: { srcFactor: 'zero', dstFactor: 'one', operation: 'add' } } }] },
        primitive: { cullMode: 'none' },
        depthStencil: { format: engine.formats.depth, depthWriteEnabled: false, depthCompare: 'less' },
        multisample: { count: engine.formats.sampleCount },
      });
      if (!disposed) scene.changed();
      return !!pPipe;
    })());
  }
  const ready = Promise.all(jobs).then((r) => r.every(Boolean));

  // ── hooks ──
  const vbufs = new Map();   // own vertex/index buffers for custom-drawn meshes
  const gpuMesh = (m) => {
    let g = vbufs.get(m);
    if (g) return g;
    g = engine.upload(m);
    vbufs.set(m, g);
    return g;
  };
  const prevOpaque = scene.onOpaque, prevShadow = scene.onShadow, prevTrans = scene.onTransparent;
  const onOpaque = (ctx) => {
    if (prevOpaque) prevOpaque(ctx);
    if (disposed || !folPipe) return;
    const p = ctx.pass;
    p.setPipeline(folPipe);
    p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, windBG);
    for (const f of fol) { const g = gpuMesh(f.mesh); p.setVertexBuffer(0, g.vb); p.setIndexBuffer(g.ib, 'uint32'); p.drawIndexed(g.count); }
  };
  const onShadow = (ctx) => {
    if (prevShadow) prevShadow(ctx);
    if (disposed || !folShadowPipe) return;
    const p = ctx.pass;
    p.setPipeline(folShadowPipe);
    p.setBindGroup(0, ctx.bindGroups.shadowFrame); p.setBindGroup(1, windBG);
    for (const f of fol) { if (!f.shadow) continue; const g = gpuMesh(f.mesh); p.setVertexBuffer(0, g.vb); p.setIndexBuffer(g.ib, 'uint32'); p.drawIndexed(g.count); }
  };
  const onTransparent = (ctx) => {
    if (prevTrans) prevTrans(ctx);
    if (disposed) return;
    const p = ctx.pass;
    if (waterPipe) {
      const g = gpuMesh(seaMesh);
      p.setPipeline(waterPipe);
      p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, waterBG); p.setBindGroup(2, ctx.bindGroups.trans);
      p.setVertexBuffer(0, g.vb); p.setIndexBuffer(g.ib, 'uint32'); p.drawIndexed(g.count);
    }
    if (pPipe) {
      p.setPipeline(pPipe);
      p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, pBG); p.setBindGroup(2, ctx.bindGroups.trans);
      p.draw(6, pTotal);
    }
  };
  scene.onOpaque = onOpaque; scene.onShadow = onShadow; scene.onTransparent = onTransparent;

  // ── per-frame ──
  let lastT = null, pulse = 0, gust = 0;
  const update = (t, dt) => {
    if (disposed || t === lastT) return;
    if (dt == null) dt = lastT == null ? 1 / 60 : t - lastT;
    lastT = t;
    dt = Math.min(Math.max(dt, 0), 0.1);
    if (sim) {
      sim.advance(dt);
      sim._upload();
      // floating debris rides the surface and drifts slowly, pushed by the waves' slope
      for (const d of flood) {
        const c = sim.cellAt(d.x, d.z);
        const h = c >= 0 ? sim.h[c] : 0;
        const ci = sim.cellAt(d.x + sim.dx, d.z), cj = sim.cellAt(d.x, d.z + sim.dz);
        const gx = ci >= 0 && c >= 0 ? (sim.h[ci] - h) / sim.dx : 0, gz = cj >= 0 && c >= 0 ? (sim.h[cj] - h) / sim.dz : 0;
        d.vx = d.vx * Math.exp(-1.2 * dt) - gx * 0.6 * dt + 0.002 * Math.sin(t * 0.1 + d.fl.phase) * dt;
        d.vz = d.vz * Math.exp(-1.2 * dt) - gz * 0.6 * dt + 0.002 * Math.cos(t * 0.13 + d.fl.phase) * dt;
        const nx = d.x + d.vx * dt, nz = d.z + d.vz * dt, nc = sim.cellAt(nx, nz);
        if (nc >= 0 && wet[nc]) { d.x = nx; d.z = nz; } else { d.vx = -d.vx * 0.3; d.vz = -d.vz * 0.3; }
        const sw = 0.0012 * Math.sin(t * 1.3 + d.fl.phase);
        d.it.position = [d.x, wl + h + d.fl.draft + sw, d.z];
        d.it.rotation = [gz * 0.25 + 0.03 * Math.sin(t * 0.9 + d.fl.phase), d.fl.yaw + 0.02 * t * Math.sin(d.fl.phase), -gx * 0.25 + 0.03 * Math.cos(t * 1.1 + d.fl.phase)];
      }
      if (sim.energy > 1e-7 && !engine.viewports.some((v) => v.scene === scene && v.live)) queueMicrotask(() => { if (!disposed) scene.changed(); });
    }
    if (floating.length) {
      pulse *= Math.exp(-1.6 * dt);
      for (const fp of floating) {
        const f = fp.f;
        fp.kick *= Math.exp(-2.2 * dt);
        const y = f.pos[1] + f.bob * Math.sin(t * f.freq + f.phase) + fp.kick;
        fp.it.position = [f.pos[0], y + base, f.pos[2]];
        fp.it.rotation = [f.rot[0] + f.spin[0] * Math.sin(t * 0.21 + f.phase) * 2, f.rot[1] + f.spin[1] * t, f.rot[2] + f.spin[2] * Math.cos(t * 0.17 + f.phase) * 2];
      }
      for (const { l, I } of riftLights) l.intensity = I * (1 + 0.12 * Math.sin(t * 1.7 + l.position[0] * 9) + 2.2 * pulse);
      writePU(pulse);
    }
    if (windU) {
      gust *= Math.exp(-0.9 * dt);
      windData[4] = gust;
      dev.queue.writeBuffer(windU, 0, windData);
    }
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
    return [E.mat4.transformPoint(m, [x, y, 0]), E.mat4.transformPoint(m, [x, y, 1])];
  };
  const hitY = (e, vp, Y) => {
    const ray = rayAt(e, vp); if (!ray) return null;
    const [a, b] = ray, dy = b[1] - a[1];
    if (Math.abs(dy) < 1e-6) return null;
    const k = (Y - a[1]) / dy; if (k < 0) return null;
    return [a[0] + (b[0] - a[0]) * k, a[2] + (b[2] - a[2]) * k];
  };
  const drags = new Map();
  const onPointer = (e, vp) => {
    if (disposed || !vp) return false;
    const type = e.type;
    if (kind === 'flooded') {
      if (type === 'pointerdown') {
        const p = hitY(e, vp, wl); if (!p) return false;
        const c = sim.cellAt(p[0], p[1]); if (c < 0 || !wet[c]) return false;
        sim.poke(p[0], p[1], -0.02, 0.045, 0.4);
        drags.set(e.pointerId, { p, t: performance.now() });
        scene.changed(); vp.invalidate?.();
        return true;
      }
      const d = drags.get(e.pointerId);
      if (type === 'pointerup' || type === 'pointercancel' || type === 'lostpointercapture') { drags.delete(e.pointerId); return !!d; }
      if (type !== 'pointermove' || !d) return false;
      const p = hitY(e, vp, wl), now = performance.now();
      const c = p ? sim.cellAt(p[0], p[1]) : -1;
      if (!p || c < 0 || !wet[c]) { d.p = null; d.t = now; return true; }
      if (d.p) {
        const len = Math.hypot(p[0] - d.p[0], p[1] - d.p[1]), speed = len / Math.max(0.008, (now - d.t) / 1000);
        const amp = -0.005 * Math.max(0.25, Math.min(1, speed / 1.2)), n = Math.min(24, Math.ceil(len / 0.022));
        for (let k = 1; k <= n; k++) { const u = k / n; sim.poke(d.p[0] + (p[0] - d.p[0]) * u, d.p[1] + (p[1] - d.p[1]) * u, amp, 0.03, 0.05); }
      }
      d.p = p; d.t = now;
      scene.changed();
      return true;
    }
    if (type !== 'pointerdown') return false;
    if (kind === 'supernatural') {
      // the rift pulses; nearby floating pieces jolt upward (the camera still orbits)
      const p = hitY(e, vp, base + D.ground);
      pulse = Math.min(1.5, pulse + 1);
      for (const fp of floating) {
        const dd = p ? Math.hypot(fp.f.pos[0] - p[0], fp.f.pos[2] - p[1]) : 0.5;
        fp.kick += 0.05 * Math.exp(-dd * 2.2);
      }
      scene.changed(); vp.invalidate?.();
      return false;
    }
    // overgrown: a gust of wind
    gust = Math.min(2.5, gust + 1.6);
    scene.changed(); vp.invalidate?.();
    return false;
  };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    for (const it of items) scene.remove(it);
    for (const l of lights) scene.removeLight(l);
    if (scene.onOpaque === onOpaque) scene.onOpaque = prevOpaque || null;
    if (scene.onShadow === onShadow) scene.onShadow = prevShadow || null;
    if (scene.onTransparent === onTransparent) scene.onTransparent = prevTrans || null;
    if (opts.autoUpdate !== false && prevUpdate !== undefined) scene.update = prevUpdate || null;
    for (const b of ownBuffers) b.destroy();
    if (simTex) simTex.destroy();
    // vertex / index buffers the engine uploaded for this module's meshes
    for (const m of meshes) { try { const g = engine.upload(m); g.vb.destroy(); g.ib.destroy(); } catch { } }
    scene.changed();
  };

  return { update, onPointer, dispose, items, lights, ready, dims: D, kind, sim };
}

function buildGridN(nx, nz) {
  const { slab } = RUINS_DIMS, hw = slab.width / 2, hd = slab.depth / 2, r = slab.radius, dx = slab.width / nx, dz = slab.depth / nz;
  const gx = [], gz = [];
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) { const [x, z] = rrProject(-hw + i * dx, -hd + j * dz, hw, hd, r); gx.push(x); gz.push(z); }
  const ring = [];
  for (let i = 0; i <= nx; i++) ring.push(i);
  for (let j = 1; j <= nz; j++) ring.push(j * (nx + 1) + nx);
  for (let i = nx - 1; i >= 0; i--) ring.push(nz * (nx + 1) + i);
  for (let j = nz - 1; j >= 1; j--) ring.push(j * (nx + 1));
  return { gx, gz, ring };
}

/** Internals for offline checks (no GPU needed). */
export const _ruinsInternal = { buildRuinsGeometry, stoneMesh, drumMesh, makeGround, FOLIAGE_WGSL, PARTICLE_WGSL, FLOOD_WATER_WGSL };
