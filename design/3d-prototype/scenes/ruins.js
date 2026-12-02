// Civilight 3D prototype — diorama "폐허" (ruins): a modern concrete city block in ruins, in three variants.
// The same shallow rounded-square block as the coast (2.3 x 2.3, corner 0.24, no plinth, clean cut sides). An asphalt street
// crosses the block (cracked, lane markings, a crosswalk, kerbs, tiled sidewalks, manholes). Behind it: a six-storey
// reinforced-concrete apartment tower with balconies whose top corner has been torn off (snapped slabs hanging on bent
// rebar), a two-storey shop building (roll-up shutters, faded sign panels, roof caved in) and an open parking structure with
// a collapsed corner. In front: a three-storey frame building that has partly pancaked, and a lot with a toppled billboard.
// Window grids with mostly broken glass, rooftop stair cores, water tanks and AC units; rusted cars and a bus, bent street
// lamps, a traffic light, road signs, utility poles with sagging wires, a guard rail, concrete rubble with rebar.
// All concrete is built piece by piece (slab panels, columns, spandrels, headers) from chipped, stained, rain-streaked,
// spalled blocks.
//
//   kind 'overgrown'    자연잠식 — grass through the asphalt cracks and the sidewalk joints, ivy curtains down the facades,
//                       trees growing out of a balcony, the torn floors, the roofs and the rubble, moss on the concrete, a car
//                       swallowed by plants. Leaves sway in the wind (custom vertex shader); falling leaves and pollen.
//                       Tap: a gust of wind.
//   kind 'flooded'      침수 — the city sunk 2–3 storeys deep in clear water (coast CoastSim + WATER_WGSL, darker and bluer
//                       with depth, caustics on the drowned concrete): only the tower's upper floors and the parking roof
//                       rise above it. Schools of fish (instanced CPU boids) swim along the drowned street, through the
//                       open parking decks and broken windows, avoiding walls and cars. Silt on the street, algae and
//                       weeds on the concrete, submerged cars and bus; floating planks, trash and leaf rafts, low mist.
//                       Tap the water for ripples (fish nearby dart away).
//   kind 'supernatural' 초자연 — the entropy of matter has gone wrong: one instant of a violent storm, frozen. Torn debris
//                       (slabs, chunks, rebar, cars, the billboard, signs, sheet metal, glass, an uprooted tree) hangs in the
//                       air streaming along one wind direction with stretched trails of fragments and paper, drifting
//                       extremely slowly; rain rises from the ground into the sky; splashes and water sheets hang
//                       suspended; slate storm light on wet dark ground with puddles; one frozen lightning bolt.
//                       Tap: time lurches — the pieces shudder and nudge along the wind, then settle.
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
  ground: 0.42,     // street level above the block bottom (the tower roof is at ~1.4)
  level: 0.76,      // flooded: still-water level above the block bottom (≈ 2–3 storeys over the street)
  n: 220,           // terrain grid cells per side
  nx: 112, nz: 112, // water sim cells (flooded)
};
export const RUINS_KINDS = ['overgrown', 'flooded', 'supernatural'];

const ENVS = {
  // soft late-afternoon light from the front-left, warm sun, green-grey haze
  overgrown: { skyTop: '#1E3A56', skyHorizon: '#93A196', ground: '#161A13', sunDir: [-0.55, 0.6, 0.58], sunColor: '#FFE2B6',
    sunIntensity: 3.2, ambient: 1.3, softbox: 0.75, fog: 0.02, fogColor: '#55665F' },
  // overcast and misty: a weak high sun, bright grey sky, thick fog
  flooded: { skyTop: '#24323E', skyHorizon: '#8E9EA6', ground: '#141A20', sunDir: [-0.4, 0.82, 0.42], sunColor: '#EAF0F2',
    sunIntensity: 2.6, ambient: 1.55, softbox: 0.95, fog: 0.04, fogColor: '#5E6E78' },
  // heavy storm light: slate grey-blue overcast, dim cold key, dense haze
  supernatural: { skyTop: '#2C3640', skyHorizon: '#64707A', ground: '#161A1E', sunDir: [-0.3, 0.82, 0.42], sunColor: '#C6D0DA',
    sunIntensity: 2.1, ambient: 1.6, softbox: 0.85, fog: 0.045, fogColor: '#46515B' },
};
export const RUINS_ENV = ENVS;

const PALETTES = {
  overgrown: { concrete: '#A8A59D', tower: '#BAB3A7', shop: '#C2B293', park: '#A0A19E', wreck: '#AFA99D', kerb: '#B6B3AA', walk: '#A9A59C',
    metal: '#7E8183', rust: '#7A4A2E', asphalt: '#46474B', paint: '#D6D3C6', line: '#C9A23E', glass: '#2A353E', wood: '#5E4A38',
    soil: '#4C3F2F', grass: '#4E6C2B', grass2: '#6E8A38', moss: '#4F6B28', moss2: '#71883A', lichen: '#B8B37C',
    cut: '#57473A', floor: '#101310', bark: '#5F5143', barkDark: '#3D332A' },
  flooded: { concrete: '#A4A39E', tower: '#B3AEA5', shop: '#B8AA8E', park: '#9C9E9D', wreck: '#A9A49A', kerb: '#AEACA5', walk: '#A2A09A',
    metal: '#7A7E80', rust: '#6E4430', asphalt: '#44464A', paint: '#C8C6BA', line: '#B8973E', glass: '#24303A', wood: '#5A4A3A',
    soil: '#4C4535', grass: '#5A6B39', grass2: '#73804A', moss: '#55683A', moss2: '#6A7A44', lichen: '#AFAB86',
    silt: '#5E5A47', algae: '#45502D', slime: '#5D6C36', cut: '#4B463D', floor: '#0F151A',
    water: '#2E88B2', shallow: '#4594B6' },
  supernatural: { concrete: '#8F8E8A', tower: '#9D978E', shop: '#A39579', park: '#888A89', wreck: '#948F86', kerb: '#9C9A92', walk: '#8F8C85',
    metal: '#6C6F72', rust: '#5E3A26', asphalt: '#2E3034', paint: '#B6B4AA', line: '#A88A38', glass: '#1E272E', wood: '#4A3C30',
    soil: '#302C28', cut: '#302E2C', floor: '#0E1114', puddle: '#141A20', bark: '#4A4038', barkDark: '#2E2822' },
};
export const RUINS_PALETTE = PALETTES;

// city layout (slab-local x, z). The street runs along x; three buildings stand behind it, a wreck and a lot in front.
const STREET = { z0: 0.1, z1: 0.56, zc: 0.33 };
const WALKS = [[-0.47, 0.088], [0.572, 0.705]];          // sidewalk bands (z), tiled where no building stands
const TOWER = { x0: -1.02, x1: -0.5, z0: -1.0, z1: -0.46, nx: 4, nz: 4, floors: 6, fh: 0.16, mat: 'tower' };
const SHOP = { x0: -0.4, x1: 0.22, z0: -0.76, z1: -0.3, nx: 4, nz: 3, floors: 2, fh: 0.15, mat: 'shop' };
const PARK = { x0: 0.34, x1: 1.0, z0: -0.98, z1: -0.3, nx: 4, nz: 4, floors: 3, fh: 0.115, mat: 'park' };
const WRECK = { x0: -1.0, x1: -0.38, z0: 0.76, z1: 1.04, nx: 4, nz: 2, floors: 3, fh: 0.14, mat: 'wreck' };
const FLOOR0 = 0.008;                                        // ground-floor slab top above the street level
const lvlOf = (S, f) => RUINS_DIMS.ground + FLOOR0 + f * S.fh;
const WIND = V.norm([1, 0, -0.22]);                          // supernatural: the one storm direction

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
// ───────────────────────────── ground ─────────────────────────────
function makeGround(kind, seed) {
  const n = E.makeNoise(seed);
  const G = RUINS_DIMS.ground;
  const o3 = { octaves: 3 }, o2 = { octaves: 2 };
  // 1 inside the street (asphalt), 0 on the lots
  const inStreet = (z) => sm(STREET.z0 - 0.025, STREET.z0 + 0.005, z) * sm(STREET.z1 + 0.025, STREET.z1 - 0.005, z);
  const raw = (x, z) => {
    const lot = 0.008 * n.fbm2(x * 2.2 + 3, z * 2.2, o3) + 0.0025 * n.fbm2(x * 13, z * 13, o2);
    const camber = 0.004 * Math.cos(((z - STREET.zc) / (STREET.z1 - STREET.z0)) * Math.PI);
    const road = 0.0015 * n.fbm2(x * 6, z * 6, o2) + camber - 0.004;
    return G + mix(lot, road, inStreet(z));
  };
  return { height: raw, raw, noise: n, inStreet };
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

/** Ground colour per variant (slab-local position, normal): asphalt in the street, soil / grass / silt / mud on the lots. */
function groundPainter(kind, ground, pal) {
  const n = ground.noise, L = RUINS_DIMS.level;
  const c = {}; for (const k in pal) if (typeof pal[k] === 'string' && pal[k][0] === '#') c[k] = col(pal[k]);
  return (x, y, z, ny) => {
    const v1 = n.value2(x * 18, z * 18), v2 = n.fbm2(x * 5 + 9, z * 5, { octaves: 3 });
    const st = ground.inStreet(z);
    // asphalt: patched repairs (lighter / darker rectangles), worn wheel tracks, fine grain
    const patch = n.value2(Math.floor(x * 9) + 0.5, Math.floor(z * 14) + 0.5) > 0.72 ? 0.82 : 1;
    const track = 1 + 0.07 * (sm(0.035, 0.0, Math.abs(z - 0.215)) + sm(0.035, 0.0, Math.abs(z - 0.445)));
    let road = mul3(c.asphalt, (0.92 + 0.16 * cl(0.5 + v2)) * patch * track * (1 + 0.1 * n.value2(x * 70, z * 70)));
    let lot;
    if (kind === 'overgrown') {
      lot = mix3(mix3(c.grass, c.grass2, cl(0.5 + 0.9 * v2)), c.moss, cl(0.4 - 0.6 * v1) * 0.5);
      lot = mix3(lot, c.soil, cl((0.8 - ny) / 0.2) * 0.8 + cl(-0.3 - v2) * 0.4);
      road = mix3(road, c.moss, cl(0.25 + 0.7 * v2) * 0.3);
    } else if (kind === 'flooded') {
      const below = L - y;
      lot = mix3(mix3(c.silt, c.algae, cl(0.45 + 0.8 * v2) * 0.75), mul3(c.silt, 0.7), cl((below - 0.06) / 0.1));
      road = mix3(road, c.silt, 0.5 + 0.2 * cl(0.5 + v2));
    } else {
      lot = mix3(mul3(c.soil, 0.8), c.soil, cl(0.5 + 0.8 * v2));
      road = mul3(road, 0.85);                                   // rain-soaked
    }
    const out = mix3(lot, road, st), v = 1 + 0.06 * v1;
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

// ───────────────────────────── concrete painter (weathering per variant) ─────────────────────────────
// paint(p, n, tint, opt): stains, rain streaks, spalling, grime at the foot, plus moss / algae / wet storm darkening.
function makePainter(kind, ground, pal, seed) {
  const n = E.makeNoise(seed + 101), L = RUINS_DIMS.level;
  const c = {}; for (const k in pal) if (typeof pal[k] === 'string' && pal[k][0] === '#') c[k] = col(pal[k]);
  const spallC = col('#6E665C'), rustStain = col('#7A5A40');
  return (p, nn, tint, opt = {}) => {
    const [x, y, z] = p;
    let out = tint;
    const g = ground.raw(x, z), above = y - g;
    const vert = 1 - Math.abs(nn[1]);
    const speck = 1 + 0.06 * n.value3(x * 90, y * 90, z * 90) + 0.05 * n.value3(x * 23 + 4, y * 23, z * 23);
    const grime = 1 - 0.3 * sm(0.06, 0.0, above);
    // rain streaks: long vertical dark runs on the walls (stronger under windows and slab edges)
    const sk = opt.streak ?? 0.6;
    const streak = 1 - (0.1 + 0.16 * sk) * sm(0.2, 0.8, n.value2((x + z) * 46, y * 2.6)) * vert;
    const under = nn[1] < -0.4 ? 0.74 : 1;
    out = mul3(out, speck * grime * streak * under);
    // blotchy water stains and spalled patches (darker, a little rusty where the rebar bled)
    out = mix3(out, mul3(out, 0.78), sm(0.1, 0.55, n.fbm3(x * 6, y * 6, z * 6, { octaves: 2 })) * 0.5);
    const sp = sm(0.6, 0.67, n.value3(x * 21, y * 21, z * 21));
    out = mix3(out, mix3(spallC, rustStain, sm(0.7, 0.8, n.value3(x * 60, y * 60, z * 60))), sp * 0.55 * (opt.spall ?? 1));
    if (kind === 'overgrown') {
      const nm = n.fbm3(x * 12, y * 12, z * 12, { octaves: 3 });
      let m = sm(0.25, 0.8, nn[1]) * sm(-0.25, 0.3, nm) + 0.7 * sm(0.07, 0.0, above) * sm(-0.1, 0.4, n.value3(x * 30, y * 30, z * 30));
      m += 0.3 * sm(0.35, 0.75, n.value3(x * 9 + 3, y * 9, z * 9)) * vert;
      m *= opt.moss ?? 1;
      out = mix3(out, mix3(c.moss, c.moss2, cl(0.5 + nm)), cl(m) * 0.85);
      out = mix3(out, c.lichen, sm(0.58, 0.65, n.value3(x * 55, y * 55, z * 55)) * 0.45 * (opt.moss ?? 1));
    } else if (kind === 'flooded') {
      const d = L - y;
      if (d > 0) {
        const a = cl(0.45 + 0.45 * n.fbm3(x * 14, y * 14, z * 14, { octaves: 2 }));
        out = mul3(mix3(out, c.algae, a * 0.75), 0.62 - 0.12 * sm(0.0, 0.08, d));
        out = mix3(out, c.slime, sm(0.012, 0.0, d) * 0.55);
      } else {
        const wet = sm(0.045 + 0.012 * n.value2((x + z) * 30, 2), 0.0, -d);
        out = mul3(out, 1 - 0.42 * wet);
        // old high-water lines
        out = mul3(out, 1 - 0.12 * sm(0.006, 0.0, Math.abs(-d - 0.07 - 0.004 * n.value2(x * 20 + z * 20, 3))));
      }
    } else {
      // storm: everything soaked, darker and colder
      out = [out[0] * 0.8, out[1] * 0.82, out[2] * 0.86];
      out = mul3(out, 1 - 0.18 * sm(0.3, 0.8, nn[1]));
    }
    return out;
  };
}

// ───────────────────────────── the city ─────────────────────────────
/** Square-section bar along a polyline (rebar, railings, antennas): 4 verts per point. */
function bar(Bt, pts, r, tint) {
  const n = pts.length;
  if (n < 2) return;
  const b0 = Bt.n;
  for (let i = 0; i < n; i++) {
    const t = V.norm(V.sub(pts[Math.min(n - 1, i + 1)], pts[Math.max(0, i - 1)]));
    const s = V.norm(V.cross(t, Math.abs(t[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])), u = V.cross(s, t);
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2 + Math.PI / 4, d = V.add(V.scale(s, Math.cos(a)), V.scale(u, Math.sin(a)));
      Bt.vert(V.add(pts[i], V.scale(d, r)), d, [0, 0], tint);
    }
  }
  for (let i = 0; i < n - 1; i++) for (let k = 0; k < 4; k++) {
    const a = b0 + i * 4 + k, b = b0 + i * 4 + ((k + 1) % 4), c = a + 4, d = b + 4;
    Bt.tri(a, c, d); Bt.tri(a, d, b);
  }
}
function recentre(mesh) {
  const b = mesh.bounds || E.computeBounds(mesh.positions), c = [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2];
  const P = mesh.positions;
  for (let i = 0; i < P.length; i += 3) { P[i] -= c[0]; P[i + 1] -= c[1]; P[i + 2] -= c[2]; }
  mesh.bounds = E.computeBounds(P);
  return c;
}

/** A rusted car (or a bus), origin at the middle of its footprint on the ground, length along x. Vertex colours only. */
function vehicleMesh(R, bodyHex, rustHex, bus = false) {
  const B = new Batch();
  const body = col(bodyHex), rust = col(rustHex), dark = col('#151A1E'), tyre = col('#161616'), trim = col('#6E7072');
  const sd = R() * 100;
  const rusty = (p, base, k = 1) => {
    const r = cl(sm(-0.1, 0.6, NZ.simplex3(p[0] * 38 + sd, p[1] * 38, p[2] * 38)) * 0.75 * k + 0.35 * sm(0.03, 0.0, p[1]));
    return mul3(mix3(base, rust, r), 0.86 + 0.2 * NZ.simplex3(p[0] * 140, p[1] * 140, p[2] * 140 + sd));
  };
  const wheel = (x, z, r, w) => {
    const m = E.lathe([[0, -w / 2], [r * 0.6, -w / 2], [r, -w / 2 + 0.002], [r, w / 2 - 0.002], [r * 0.6, w / 2], [0, w / 2]], { segments: 18 });
    B.add(m, M4.multiply(M4.trs([x, r * 0.92, z], [0, 0, 0], [1, 1, 1]), M4.rotX(Math.PI / 2)), (p) => (Math.abs(p[2] - z) < w * 0.3 ? mul3(trim, 0.6) : tyre));
  };
  if (!bus) {
    const L = 0.2, W = 0.088;
    B.add(stoneMesh(L, 0.034, W, { r: 0.012, seg: 0.025, amp: 0.0004, chip: 0.0015, seed: sd }), M4.trs([0, 0.031, 0]), (p) => rusty(p, body));
    const cab = stoneMesh(0.112, 0.03, W * 0.86, { r: 0.009, seg: 0.025, amp: 0.0003, chip: 0.001, seed: sd + 1 });
    // windows: a dark band on the cabin sides (roof keeps the paint)
    B.add(cab, M4.trs([-0.012, 0.061, 0]), (p, n) => (n[1] < 0.75 && p[1] > 0.052 ? (R() < 0.5 ? dark : mul3(dark, 1.6)) : rusty(p, body)));
    for (const sx of [-1, 1]) {
      B.add(stoneMesh(0.006, 0.01, W * 0.9, { r: 0.002, seg: 0.05, seed: sd + 2 }), M4.trs([sx * (L / 2 + 0.001), 0.024, 0]), (p) => rusty(p, trim, 1.5));
      for (const sz of [-1, 1]) wheel(sx * 0.064, sz * (W / 2 - 0.007), 0.0165, 0.013);
    }
  } else {
    const L = 0.42, W = 0.1, Hb = 0.1;
    const m = stoneMesh(L, Hb, W, { r: 0.012, seg: 0.03, amp: 0.0004, chip: 0.0015, seed: sd });
    B.add(m, M4.trs([0, 0.016 + Hb / 2, 0]), (p, n) => {
      const win = p[1] > 0.064 && p[1] < 0.1 && Math.abs(n[1]) < 0.6 && (Math.abs(p[0]) < 0.2 || Math.abs(n[0]) > 0.6);
      return win ? (((p[0] * 30) | 0) % 3 === 0 ? mul3(dark, 1.7) : dark) : p[1] < 0.034 ? rusty(p, mul3(body, 0.6)) : rusty(p, body, 0.8);
    });
    B.add(stoneMesh(0.12, 0.014, 0.06, { r: 0.004, seg: 0.04, seed: sd + 3 }), M4.trs([0.05, 0.123, 0]), (p) => rusty(p, trim));
    for (const x of [-0.14, -0.1, 0.13]) for (const sz of [-1, 1]) wheel(x, sz * (W / 2 - 0.008), 0.019, 0.015);
  }
  return B.mesh();
}

function buildCity(kind, ground, pal, seed, outerFn = null) {
  const R = rng(seed * 7 + 1);
  const H = ground.raw, G = RUINS_DIMS.ground, L = RUINS_DIMS.level;
  const STORM = kind === 'supernatural', OVER = kind === 'overgrown', FLOOD = kind === 'flooded';
  const B = { stone: new Batch(), metal: new Batch(), glass: new Batch(), car: new Batch(), wood: new Batch(), paint: new Batch() };
  const solids = [], faces = [], floaters = [], piles = [], paved = [], cracks = [], anchors = {}, pits = [];
  const painter = makePainter(kind, ground, pal, seed);
  const tintOf = (k, v = 0.1) => { const b = col(pal[k]), s = 1 - v + 2 * v * R(); return [b[0] * s, b[1] * s, b[2] * s]; };
  const solid = (x, z, hx, hz, yaw, bot, top) => solids.push({ x, z, hx, hz, yaw, bot, top });
  const inFoot = (x, z, m = 0.03) => rrSdf(x, z, 1.15, 1.15, 0.24) < -m;
  const rustC = col(pal.rust);
  const rustTint = () => mul3(rustC, R.r(0.7, 1.15));
  // storm: a piece torn loose and carried k units down the wind (and lifted), turned at random
  const gust = (k, up = 0.06) => ({ lift: [WIND[0] * k + R.s() * 0.04, up + k * R.r(0.12, 0.4), WIND[2] * k + R.s() * 0.05], turn: [R.s() * 2.2, R.s() * 2.2, R.s() * 2.2] });
  const motion = () => ({ bob: R.r(0.0015, 0.005), freq: R.r(0.08, 0.2), phase: R() * 6.28, spin: [R.s() * 0.02, R.s() * 0.025, R.s() * 0.02] });
  const recolor = (c, p) => {
    if (FLOOD && p[1] < L) return mix3(mul3(c, 0.55), col(pal.algae), 0.3);
    if (STORM) return mul3(c, 0.78);
    return c;
  };

  // a floating piece keeps its own local mesh (centred), painted at its rest place in the city
  function floatPiece(m, pos, rot, tint, fl, o = {}) {
    const M = M4.trs(pos, rot), nm = M4.transpose(M4.invert(M)), P = m.positions, N = m.normals, C = m.colors;
    for (let i = 0; i < P.length; i += 3) {
      const p = M4.transformPoint(M, [P[i], P[i + 1], P[i + 2]]);
      const n = V.norm([nm[0] * N[i] + nm[4] * N[i + 1] + nm[8] * N[i + 2], nm[1] * N[i] + nm[5] * N[i + 1] + nm[9] * N[i + 2], nm[2] * N[i] + nm[6] * N[i + 1] + nm[10] * N[i + 2]]);
      const c = o.keepColors ? recolor([C[i], C[i + 1], C[i + 2]], p) : painter(p, n, tint, o);
      C[i] = c[0]; C[i + 1] = c[1]; C[i + 2] = c[2];
    }
    floaters.push({ mesh: m, mat: o.fmat || 'stone', pos: V.add(pos, fl.lift), rot: V.add(rot, fl.turn), ...motion() });
  }
  let segK = 1, lite = false;   // extended world only: coarser stone lattices / no small parts on far buildings (the block keeps 1 / false)
  const block = (w, h, d, pos, rot = [0, 0, 0], o = {}) => {
    const m = stoneMesh(w, h, d, segK === 1 ? { seed: R() * 1000, ...o } : { seed: R() * 1000, ...o, seg: (o.seg ?? 0.03) * segK });
    const tint = o.tint || tintOf(o.mat || 'concrete');
    if (o.float) { floatPiece(m, pos, rot, tint, o.float, { ...o, fmat: o.fmat || (o.b === 'metal' ? 'metal' : 'stone') }); return null; }
    B[o.b || 'stone'].add(m, M4.trs(pos, rot), (p, n) => painter(p, n, tint, o));
    if (!o.noSolid) solid(pos[0], pos[2], w / 2, d / 2, rot[1], pos[1] - h / 2, pos[1] + h / 2);
    return m;
  };
  // bent rebar sticking out of a broken concrete edge at p, pointing along `out`
  const rebar = (Bt, p, out, n, len, spread = 0.03) => {
    if (lite) return;
    let side = V.cross(out, [0, 1, 0]);
    if (V.len(side) < 1e-3) side = [1, 0, 0];
    side = V.norm(side);
    const side2 = V.norm(V.cross(out, side));
    for (let k = 0; k < n; k++) {
      const q = V.add(V.add(p, V.scale(side, R.s() * spread)), V.scale(side2, R.s() * 0.003));
      const Lr = len * R.r(0.45, 1.2), bend = R.r(0.1, 0.9), sw = R.s() * 0.4;
      const droop = Math.abs(out[1]) > 0.5 ? V.scale(side, bend) : [0, -bend, 0];
      const pts = [V.sub(q, V.scale(out, 0.006)), V.add(q, V.scale(out, Lr * 0.4))];
      pts.push(V.add(V.add(q, V.scale(out, Lr * 0.75)), V.add(V.scale(droop, Lr * 0.3), V.scale(side, sw * Lr * 0.3))));
      pts.push(V.add(V.add(q, V.scale(out, Lr)), V.add(V.scale(droop, Lr * 0.8), V.scale(side, sw * Lr * 0.6))));
      bar(Bt, pts, 0.0011, rustTint());
    }
  };
  const glassC = col(pal.glass);
  const glassTint = () => mul3(glassC, R.r(0.8, 1.35));
  const pane = (at, a0, a1, b0, b1, c, nrm) => {
    const t = glassTint(), crack = R() < 0.4;
    const q = [at(a0, b0, c), at(a1, b0, c), at(a1, b1, c), at(a0, b1, c)];
    const ids = q.map((p) => B.glass.vert(p, nrm, [0, 0], crack ? mul3(t, R.r(1, 1.6)) : t));
    B.glass.tri(ids[0], ids[1], ids[2]); B.glass.tri(ids[0], ids[2], ids[3]);
  };
  const shards = (at, a0, a1, b0, b1, c, nrm, k) => {
    for (let s = 0; s < k; s++) {
      const ca = R() < 0.5 ? a0 : a1, cb = R() < 0.6 ? b1 : b0, da = (ca === a0 ? 1 : -1) * (a1 - a0), db = (cb === b0 ? 1 : -1) * (b1 - b0);
      const t = glassTint();
      const p0 = at(ca, cb, c), p1 = at(ca + da * R.r(0.25, 0.8), cb + db * R.r(0, 0.12), c), p2 = at(ca + da * R.r(0, 0.15), cb + db * R.r(0.25, 0.85), c);
      const i0 = B.glass.vert(p0, nrm, [0, 0], t), i1 = B.glass.vert(p1, nrm, [0, 0], t), i2 = B.glass.vert(p2, nrm, [0, 0], mul3(t, 1.3));
      B.glass.tri(i0, i1, i2);
    }
  };
  const darkRoom = col('#0E1012');
  const signCols = ['#8E3B32', '#2E5A78', '#B08A2E', '#3E6E4E', '#6A4A7A', '#C2B49A'].map(col);

  // ── one facade bay between two columns: spandrel, window band (frame, glass), header; or shop / open / blank ──
  function facadeBay(o) {
    const { px, pz, u, n, yaw, w, y0, Hh, type } = o, t = 0.016, c0 = -t / 2 + 0.003;
    const at = (a, b, c) => [px + u[0] * a + n[0] * c, y0 + b, pz + u[2] * a + n[2] * c];
    const wall = (wd, hd, a, b, c = c0, th = t, extra = {}) => block(wd, hd, th, at(a, b, c), [R.s() * 0.004, yaw + R.s() * 0.004, R.s() * 0.004], { mat: o.mat, tint: o.tint, seg: 0.035, chip: 0.004, streak: 1, ...extra });
    if (type === 'blank') { wall(w, Hh, 0, Hh / 2, c0, t, { seg: 0.03 }); return; }
    if (type === 'open') { wall(w, 0.034, 0, 0.017, -0.006, 0.012); return; }
    const hs = type === 'window' ? 0.042 : 0, hh = type === 'shop' ? 0.036 : 0.022, hw = Hh - hs - hh;
    if (hs) wall(w, hs, 0, hs / 2);
    wall(w, hh, 0, Hh - hh / 2);
    const frameT = tintOf('metal', 0.08);
    const fr = (fw, fh2, a, b) => block(fw, fh2, 0.006, at(a, b, -0.004), [0, yaw, 0], { b: 'metal', tint: frameT, seg: 0.3, r: 0.0012, amp: 0.0002, chip: 0.0008, noSolid: true, moss: 0.3 });
    if (type === 'shop') {
      // roll-up shutter: corrugated sheet, closed / half open / rolled up / torn and bent outward
      const r = R(), sh = r < 0.35 ? hw : r < 0.65 ? hw * R.r(0.35, 0.65) : r < 0.85 ? hw * 0.12 : hw * R.r(0.5, 0.9);
      const m = stoneMesh(w - 0.004, sh, 0.0025, { r: 0.0008, seg: 0.006, amp: 0.0002, chip: 0.0006, seed: R() * 99 });
      warp(m, ([lx, ly, lz]) => [lx, ly, lz + 0.0011 * Math.sin(ly * 560) + (r >= 0.85 ? 0.01 * Math.sin((lx / w) * 3.1 + 1) * (0.5 - ly / sh) : 0)]);
      const tilt = r >= 0.85 ? R.r(0.25, 0.6) : 0;
      const sp = at(0, hw - sh / 2, -0.006);
      const st = tintOf('metal', 0.12);
      B.metal.add(m, M4.multiply(M4.trs(sp, [0, yaw, 0]), M4.rotX(-tilt)), (p, nn) => painter(p, nn, st, { moss: 0.4, spall: 0, streak: 1.4 }));
      block(w, 0.012, 0.014, at(0, hw - 0.006, -0.002), [0, yaw, 0], { b: 'metal', tint: st, seg: 0.05, r: 0.002, noSolid: true });
      // faded sign panel with abstract lettering on the header
      const sc = mul3(signCols[Math.floor(R() * signCols.length)], R.r(0.7, 0.95)), lean = R() < 0.25 ? R.s() * 0.25 : 0;
      const sx = R.s() * 0.01, sy = Hh - hh / 2;
      block(w * 0.9, hh * 0.78, 0.005, at(sx, sy, 0.004), [0, yaw, lean], { b: 'metal', tint: sc, seg: 0.04, r: 0.0015, chip: 0.002, noSolid: true, moss: 0.5, streak: 1.4 });
      const lt = mix3(sc, col('#E8E2D2'), 0.65), nL = 2 + Math.floor(R() * 4);
      for (let k = 0; k < nL; k++) {
        const lw = R.r(0.008, 0.016), a = sx + (k - (nL - 1) / 2) * 0.02;
        if (Math.abs(a) > w * 0.4 || R() < 0.15) continue;
        block(lw, hh * R.r(0.3, 0.5), 0.002, at(a, sy + Math.sin(lean) * a * 0, 0.0075), [0, yaw, lean], { b: 'metal', tint: lt, seg: 0.05, r: 0.0006, chip: 0, amp: 0.0001, noSolid: true, moss: 0.3 });
      }
      return;
    }
    // window (or lobby glazing): frame, mullion, glass mostly broken
    if (lite) {   // far: the opening reads as a dark room behind (most), a whole pane, or shards over the dark
      const a0 = -w / 2 + 0.004, a1 = w / 2 - 0.004, b0 = hs + 0.004, b1 = hs + hw - 0.004, r = R();
      if (r < 0.62 || r > 0.84) {
        const dk = mul3(darkRoom, R.r(0.7, 1.4)), q = [at(a0, b0, -0.007), at(a1, b0, -0.007), at(a1, b1, -0.007), at(a0, b1, -0.007)];
        const ids = q.map((p) => B.paint.vert(p, n, [0, 0], dk));
        B.paint.tri(ids[0], ids[1], ids[2]); B.paint.tri(ids[0], ids[2], ids[3]);
        if (r > 0.84) shards(at, a0, a1, b0, b1, -0.004, n, 2);
      } else pane(at, a0, a1, b0, b1, -0.004, n);
      return;
    }
    if (R() > 0.12) {
      fr(0.004, hw, -w / 2 + 0.002, hs + hw / 2); fr(0.004, hw, w / 2 - 0.002, hs + hw / 2);
      fr(w, 0.004, 0, hs + 0.002); fr(w, 0.004, 0, hs + hw - 0.002);
      fr(0.003, hw, 0, hs + hw / 2);
    }
    const nrm = n;
    for (const side of [-1, 1]) {
      const a0 = side < 0 ? -w / 2 + 0.004 : 0.0015, a1 = side < 0 ? -0.0015 : w / 2 - 0.004, b0 = hs + 0.004, b1 = hs + hw - 0.004;
      const r = R();
      if (r < (FLOOD ? 0.3 : 0.18)) pane(at, a0, a1, b0, b1, -0.004, nrm);
      else if (r < 0.8) shards(at, a0, a1, b0, b1, -0.004, nrm, 1 + Math.floor(R() * 3));
    }
  }

  // ── balcony: thin slab on the facade with a railing (some bent, some gone) and the odd AC unit ──
  function balcony(o) {
    const { px, pz, u, n, yaw, w, y0 } = o;
    const at = (a, b, c) => [px + u[0] * a + n[0] * c, y0 + b, pz + u[2] * a + n[2] * c];
    block(w + 0.01, 0.01, 0.042, at(0, -0.006, 0.021), [R.s() * 0.01, yaw, R.s() * 0.01], { mat: o.mat, tint: o.tint, seg: 0.03, chip: 0.005, streak: 1.3 });
    const r = R();
    if (r < 0.15 || lite) return;
    const rt = mix3(tintOf('metal', 0.1), rustC, R.r(0.2, 0.7)), bent = r > 0.8 ? R.r(0.01, 0.025) : 0;
    const railY = (a) => 0.036 - bent * Math.sin(((a / w) + 0.5) * Math.PI);
    const railC = (a) => 0.039 + bent * 0.8 * Math.sin(((a / w) + 0.5) * Math.PI);
    const top = [];
    for (let a = -w / 2; a <= w / 2 + 1e-6; a += w / 8) top.push(at(a, railY(a), railC(a)));
    bar(B.metal, top, 0.0018, rt);
    for (let a = -w / 2 + 0.006; a < w / 2; a += 0.014) bar(B.metal, [at(a, 0, 0.039), at(a, railY(a), railC(a))], 0.0011, rt);
    if (R() < 0.3) block(0.03, 0.022, 0.016, at(R.s() * w * 0.25, 0.011, 0.018), [0, yaw, 0], { b: 'metal', tint: tintOf('paint', 0.1), seg: 0.05, r: 0.002, noSolid: true, moss: 0.4 });
  }

  // ── reinforced-concrete frame building: slab panels per bay, columns, facades, roof gear, damage ──
  function frame(S) {
    const bx = (S.x1 - S.x0) / S.nx, bz = (S.z1 - S.z0) / S.nz, st = 0.014, cs = S.cs ?? 0.024;
    const gone = (x, y, z) => !!(S.removed && S.removed(x, y, z));
    const lvl = (f) => lvlOf(S, f);
    const bay = (i, j) => [S.x0 + (i + 0.5) * bx, S.z0 + (j + 0.5) * bz];
    const bt = tintOf(S.mat, 0.03), pt = () => mul3(bt, R.r(0.93, 1.07));
    block(S.x1 - S.x0, 0.03, S.z1 - S.z0, [(S.x0 + S.x1) / 2, lvl(0) - 0.015, (S.z0 + S.z1) / 2], [0, 0, 0], { mat: S.mat, tint: pt(), seg: 0.1, chip: 0.003 });
    // slabs
    for (let f = 1; f <= S.floors; f++) {
      const y = lvl(f);
      for (let i = 0; i < S.nx; i++) for (let j = 0; j < S.nz; j++) {
        const [cx, cz] = bay(i, j);
        const torn = [];
        for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const ii = i + di, jj = j + dj;
          if (ii < 0 || jj < 0 || ii >= S.nx || jj >= S.nz) continue;
          const [qx, qz] = bay(ii, jj);
          if (gone(qx, y - 0.005, qz) !== gone(cx, y - 0.005, cz)) torn.push([di, dj]);
        }
        const w = bx - 0.003, d = bz - 0.003;
        // lite (far buildings of the extended world): interior slabs that are covered by the slab above are skipped
        if (lite && f < S.floors && !gone(cx, y - 0.005, cz) && !gone(cx, lvl(f + 1) - 0.005, cz)
          && (lite === 2 || !(S.seen && ((i === 0 && S.seen.W) || (i === S.nx - 1 && S.seen.E) || (j === 0 && S.seen.N) || (j === S.nz - 1 && S.seen.S))))) continue;
        if (gone(cx, y - 0.005, cz)) {
          // this bay broke away: it hangs from an intact neighbour, pancakes, flies off (storm) or lies as rubble
          if (STORM) {
            if (R() < 0.85) block(w, st, d, [cx, y - st / 2, cz], [0, 0, 0], { mat: S.mat, tint: pt(), seg: 0.04, chip: 0.008, float: gust(R.r(0.12, 0.85), R.r(0.04, 0.2)), cut: R() < 0.6 ? [R.s(), 0.2, R.s(), w * R.r(0.1, 0.4)] : null });
            continue;
          }
          if (S.pancake) {
            const yp = lvl(0) + 0.012 + (f - 1) * 0.02 + R() * 0.008;
            block(w * R.r(0.9, 1), st, d * R.r(0.9, 1), [cx + R.s() * 0.012, yp, cz + R.s() * 0.012], [R.s() * 0.08, R.s() * 0.08, R.s() * 0.08], { mat: S.mat, tint: pt(), seg: 0.04, chip: 0.009 });
            continue;
          }
          if (torn.length && R() < 0.7) {
            const [di, dj] = torn[Math.floor(R() * torn.length)], bb = di ? bx : bz, a = R.r(0.55, 1.25);
            const P = [cx + di * bb / 2, y - st / 2, cz + dj * bb / 2];
            const c = [P[0] - di * (bb / 2) * Math.cos(a), P[1] - (bb / 2) * Math.sin(a), P[2] - dj * (bb / 2) * Math.cos(a)];
            const rot = di ? [0, 0, di * a] : [-dj * a, 0, 0];
            block(w, st, d, c, rot, { mat: S.mat, tint: pt(), seg: 0.04, chip: 0.008, cut: [-di, 0.3 * R.s(), -dj, bb / 2 - R.r(0.005, 0.03)] });
            rebar(B.metal, P, [di * 0.2, -1, dj * 0.2], 4, 0.02, (di ? bz : bx) * 0.4);
          } else piles.push({ x: cx, z: cz, r: 0.055, h: 0.03, n: 5, mat: S.mat });
          continue;
        }
        const o = { mat: S.mat, tint: pt(), seg: 0.035, chip: 0.004, streak: 0.4 };
        if (torn.length) { const [di, dj] = torn[0]; o.cut = [di, 0.25 * R.s(), dj, (di ? w : d) / 2 - R.r(0.004, 0.016)]; o.chip = 0.008; }
        block(w, st, d, [cx, y - st / 2, cz], [R.s() * 0.002, 0, R.s() * 0.002], o);
        for (const [di, dj] of torn) rebar(B.metal, [cx + di * bx / 2 * 0.9, y - st / 2, cz + dj * bz / 2 * 0.9], [di, 0, dj], 5, 0.04, (di ? bz : bx) * 0.42);
      }
    }
    // columns
    for (let f = 0; f < S.floors; f++) for (let i = 0; i <= S.nx; i++) for (let j = 0; j <= S.nz; j++) {
      const x = Math.max(S.x0 + cs / 2, Math.min(S.x1 - cs / 2, S.x0 + i * bx)), z = Math.max(S.z0 + cs / 2, Math.min(S.z1 - cs / 2, S.z0 + j * bz));
      const y0 = lvl(f), y1 = lvl(f + 1) - st;
      if (lite && !(S.seen && ((i === 0 && S.seen.W) || (i === S.nx && S.seen.E) || (j === 0 && S.seen.N) || (j === S.nz && S.seen.S)))) continue;   // lite: seen perimeter columns only
      if (lite === 2 && !((i === 0 || i === S.nx) && (j === 0 || j === S.nz))) continue;   // very far: the corners only
      if (f > 0 && gone(x, y0 + 0.004, z)) continue;
      if (gone(x, y1 - 0.004, z)) {
        const h = (y1 - y0) * R.r(0.25, 0.7);
        block(cs, h, cs, [x, y0 + h / 2, z], [0, R.s() * 0.03, 0], { mat: S.mat, tint: pt(), seg: 0.03, cut: [R.s() * 0.6, 1, R.s() * 0.6, h / 2 - 0.006], chip: 0.006 });
        rebar(B.metal, [x, y0 + h - 0.006, z], [0, 1, 0], 4, 0.035, cs * 0.35);
        if (STORM && R() < 0.6) block(cs, y1 - y0 - h - 0.006, cs, [x, (y0 + h + y1) / 2, z], [0, 0, 0], { mat: S.mat, tint: pt(), seg: 0.03, chip: 0.007, float: gust(R.r(0.1, 0.6), 0.05) });
        continue;
      }
      block(cs, y1 - y0, cs, [x, (y0 + y1) / 2, z], [0, R.s() * 0.01, 0], { mat: S.mat, tint: pt(), seg: 0.03, chip: 0.003, streak: 0.8 });
    }
    // facades
    const FACE = {
      S: { p0: [S.x0, S.z1], u: [1, 0, 0], n: [0, 0, 1], nb: S.nx, b: bx },
      E: { p0: [S.x1, S.z1], u: [0, 0, -1], n: [1, 0, 0], nb: S.nz, b: bz },
      N: { p0: [S.x1, S.z0], u: [-1, 0, 0], n: [0, 0, -1], nb: S.nx, b: bx },
      W: { p0: [S.x0, S.z0], u: [0, 0, 1], n: [-1, 0, 0], nb: S.nz, b: bz },
    };
    for (const fc of S.faces) {
      const F = FACE[fc.side], yaw = Math.atan2(-F.u[2], F.u[0]), u = F.u, n = F.n;
      const inner = (s, y) => gone(F.p0[0] + u[0] * s - n[0] * 0.03, y, F.p0[1] + u[2] * s - n[2] * 0.03);
      const topAt = (s) => {
        for (let f = S.floors; f >= 1; f--) if (!inner(s, lvl(f) - 0.03)) return lvl(f) + (f === S.floors ? 0.03 : 0);
        return lvl(0);
      };
      faces.push({ p0: F.p0, u, n, L: F.nb * F.b, top: topAt, g: G, ivy: fc.ivy, building: S });
      for (let k = 0; k < F.nb; k++) {
        const s = (k + 0.5) * F.b, px = F.p0[0] + u[0] * s, pz = F.p0[1] + u[2] * s;
        for (let f = 0; f < S.floors; f++) {
          const y0 = lvl(f), Hh = S.fh - st;
          if (inner(s, y0 + Hh * 0.5)) {
            if (STORM && R() < 0.5) block(F.b - cs, Hh * R.r(0.3, 0.6), 0.016, [px, y0 + Hh * 0.4, pz], [0, yaw, 0], { mat: S.mat, tint: pt(), seg: 0.035, chip: 0.008, float: gust(R.r(0.15, 0.9), 0.08) });
            continue;
          }
          facadeBay({ px, pz, u, n, yaw, w: F.b - cs, y0, Hh, type: fc.type(f, k), mat: S.mat, tint: pt() });
          if (fc.balcony && f >= 1 && (k + f) % 2 === 0 && !inner(s, y0 + 0.01)) balcony({ px, pz, u, n, yaw, w: F.b - cs - 0.01, y0, mat: S.mat, tint: pt() });
        }
        if (!inner(s, lvl(S.floors) + 0.01) && !inner(s, lvl(S.floors) - 0.03)) block(F.b, 0.03, 0.012, [px - n[0] * 0.006, lvl(S.floors) + 0.015, pz - n[2] * 0.006], [0, yaw, 0], { mat: S.mat, tint: pt(), seg: 0.04, chip: 0.005, streak: 1 });
      }
    }
    // roof gear (only where the roof still stands)
    const top = lvl(S.floors);
    for (const it of S.roof || []) {
      const [x, z] = it.at;
      if (gone(x, top - 0.005, z)) continue;
      const fl = STORM && it.fly ? gust(R.r(0.2, 0.7), 0.1) : null;
      if (it.type === 'stair') {
        block(0.11, 0.1, 0.09, [x, top + 0.05, z], [0, 0, 0], { mat: S.mat, tint: pt(), seg: 0.035, streak: 1.2 });
        block(0.03, 0.06, 0.004, [x + 0.02, top + 0.03, z + 0.046], [0, 0, 0], { b: 'metal', tint: rustTint(), seg: 0.05, r: 0.001, noSolid: true });
      } else if (it.type === 'tank') {
        const tb = new Batch(), tt = mix3(tintOf('metal'), rustC, R.r(0.2, 0.6));
        tb.add(E.lathe([[0, 0], [0.032, 0], [0.032, 0], [0.032, 0.055], [0.032, 0.055], [0.024, 0.062], [0, 0.064]], { segments: 28 }), M4.trs([0, 0.03, 0]), (p) => mul3(tt, 0.85 + 0.25 * NZ.simplex3(p[0] * 90, p[1] * 40, p[2] * 90)));
        for (const [lx, lz] of [[-0.022, -0.022], [0.022, -0.022], [0.022, 0.022], [-0.022, 0.022]]) bar(tb, [[lx, 0, lz], [lx, 0.031, lz]], 0.0018, mul3(tt, 0.7));
        const m = tb.mesh();
        if (fl) { recentre(m); floaters.push({ mesh: m, mat: 'metal', pos: V.add([x, top + 0.05, z], fl.lift), rot: fl.turn, ...motion() }); }
        else { B.metal.add(m, M4.trs([x, top, z], [0, R() * 6, 0]), (p, nn, i) => recolor([m.colors[i * 3], m.colors[i * 3 + 1], m.colors[i * 3 + 2]], p)); solid(x, z, 0.033, 0.033, 0, top, top + 0.095); }
      } else if (it.type === 'ac') {
        const o = { b: 'metal', tint: tintOf('paint', 0.08), seg: 0.04, r: 0.003, moss: 0.5, streak: 1.2 };
        if (fl) o.float = fl;
        block(0.036, 0.024, 0.028, [x, top + 0.012, z], [0, R() * 0.4, 0], o);
        if (!fl) B.metal.add(E.lathe([[0, 0], [0.011, 0], [0.011, 0.002], [0, 0.002]], { segments: 16 }), M4.trs([x, top + 0.0245, z]), () => col('#1E2124'));
      } else if (it.type === 'antenna') {
        const at = mix3(tintOf('metal'), rustC, 0.4), bend = R.r(0.1, 0.5);
        bar(B.metal, [[x, top, z], [x, top + 0.08, z], [x + bend * 0.03, top + 0.15, z + bend * 0.01]], 0.0022, at);
        bar(B.metal, [[x - 0.025, top + 0.11, z], [x + 0.025, top + 0.115, z]], 0.0012, at);
        anchors.antenna = [x + bend * 0.03, top + 0.15, z + bend * 0.01];
      }
    }
    return { S, bx, bz, lvl, gone };
  }

  // ── the buildings ──
  const tower = frame({ ...TOWER,
    removed: (x, y, z) => (x > -0.76 && z > -0.73 && y > lvlOf(TOWER, 4)) || (x > -0.63 && z > -0.6 && y > lvlOf(TOWER, 3)) || (x > -0.89 && x < -0.76 && z > -0.47 && y > lvlOf(TOWER, 2) + 0.01 && y < lvlOf(TOWER, 3) - 0.01),
    faces: [
      { side: 'S', type: (f) => (f === 0 ? 'lobby' : 'window'), balcony: true, ivy: [[0.0, 0.3]] },
      { side: 'E', type: (f) => (f === 0 ? 'blank' : 'window'), balcony: true, ivy: [[0.05, 0.25]] },
      { side: 'N', type: () => 'window' }, { side: 'W', type: () => 'window' }],
    roof: [{ type: 'stair', at: [-0.9, -0.85] }, { type: 'tank', at: [-0.95, -0.62], fly: true }, { type: 'tank', at: [-0.8, -0.93] }, { type: 'ac', at: [-0.7, -0.92], fly: true },
      { type: 'ac', at: [-0.62, -0.86], fly: true }, { type: 'ac', at: [-0.97, -0.72] }, { type: 'antenna', at: [-0.99, -0.98] }],
  });
  anchors.towerBalcony = [TOWER.x0 + 1.5 * tower.bx, lvlOf(TOWER, 3), TOWER.z1 + 0.012];
  anchors.towerCorner = [TOWER.x0 + 2.5 * tower.bx, lvlOf(TOWER, 4), TOWER.z0 + 2.5 * tower.bz];
  anchors.towerRoof = [-0.97, lvlOf(TOWER, 6), -0.66];
  frame({ ...SHOP,
    removed: (x, y, z) => y > lvlOf(SHOP, 2) - 0.02 && x > -0.25 && x < 0.07 && z > -0.62 && z < -0.45,
    faces: [{ side: 'S', type: (f) => (f === 0 ? 'shop' : 'window') }, { side: 'E', type: () => 'blank', ivy: [[0.05, 0.4]] }, { side: 'N', type: () => 'blank' }, { side: 'W', type: (f) => (f === 0 ? 'shop' : 'blank') }],
    roof: [{ type: 'ac', at: [-0.33, -0.7], fly: true }, { type: 'ac', at: [0.13, -0.7] }, { type: 'ac', at: [0.15, -0.38], fly: true }, { type: 'tank', at: [-0.32, -0.38] }],
  });
  const park = frame({ ...PARK, cs: 0.026,
    removed: (x, y, z) => y > lvlOf(PARK, 1) + 0.01 && x > 0.66 && z > -0.47,
    faces: [{ side: 'S', type: () => 'open', ivy: [[0.05, 0.3]] }, { side: 'E', type: () => 'open' }, { side: 'N', type: () => 'open' }, { side: 'W', type: () => 'open' }],
    roof: [],
  });
  anchors.parkDeck = [0.48, lvlOf(PARK, 3), -0.86];
  frame({ ...WRECK, pancake: true,
    removed: (x, y, z) => (x > -0.7 && y > lvlOf(WRECK, 1) + 0.004) || (x > -0.55 && y > lvlOf(WRECK, 0) + 0.05),
    faces: [{ side: 'N', type: (f) => (f === 0 ? 'shop' : 'window'), ivy: [[0.0, 0.3]] }, { side: 'E', type: () => 'window' }, { side: 'S', type: () => 'window' }, { side: 'W', type: () => 'blank' }],
    roof: [{ type: 'tank', at: [-0.92, 0.85] }],
  });
  piles.push({ x: -0.5, z: 0.9, r: 0.14, h: 0.07, n: STORM ? 14 : 40, mat: 'wreck', rebar: true });
  piles.push({ x: -0.6, z: -0.42, r: 0.11, h: 0.05, n: STORM ? 10 : 30, mat: 'tower', rebar: true });
  piles.push({ x: 0.82, z: -0.24, r: 0.1, h: 0.04, n: STORM ? 8 : 24, mat: 'park', rebar: true });
  anchors.wreckPile = [-0.52, 0, 0.92];

  // ── street: kerbs, sidewalk tiles, markings, cracks, manholes ──
  for (const zk of [STREET.z0 - 0.011, STREET.z1 + 0.011]) for (let x = -1.15 + R() * 0.05; x < 1.15; x += 0.1) {
    const cx = x + 0.05;
    if (!inFoot(cx, zk, 0.06)) continue;
    const knock = R() < 0.06;
    block(0.097, 0.03, 0.022, [cx, G + 0.001 + (knock ? 0.008 : 0), zk + (knock ? R.s() * 0.01 : 0)], [knock ? R.s() * 0.2 : R.s() * 0.01, R.s() * (knock ? 0.3 : 0.01), 0], { mat: 'kerb', seg: 0.05, chip: 0.005, streak: 0.2, spall: 0.5 });
  }
  const inBuilding = (x, z, m = 0.012) => [TOWER, SHOP, PARK, WRECK].some((b) => x > b.x0 - m && x < b.x1 + m && z > b.z0 - m && z < b.z1 + m);
  pits.push([0.28, -0.12]);
  const tileS = 0.048;
  for (const [z0, z1] of WALKS) for (let z = z0; z < z1 - 0.01; z += tileS) {
    for (let x = -1.15 + ((z / tileS) % 2 ? tileS / 2 : 0); x < 1.15; x += tileS) {
      const cx = x + tileS / 2, cz = Math.min(z + tileS / 2, z1 - 0.012);
      if (!inFoot(cx, cz, 0.04) || inBuilding(cx, cz) || pits.some(([px, pz]) => Math.hypot(cx - px, cz - pz) < 0.05)) continue;
      if (R() < (OVER ? 0.08 : 0.04)) continue;
      const g = H(cx, cz), heave = R() < (OVER ? 0.1 : 0.04) ? R.r(0.05, 0.16) : 0;
      if (STORM && R() < 0.035) { block(tileS - 0.004, 0.012, tileS - 0.004, [cx, g + 0.006, cz], [0, 0, 0], { mat: 'walk', seg: 0.05, float: gust(R.r(0.1, 0.7), 0.05) }); continue; }
      block(tileS - R.r(0.003, 0.005), 0.012, tileS - R.r(0.003, 0.005), [cx, g + 0.006 + heave * 0.06, cz], [R.s() * (0.008 + heave), R.s() * 0.02, R.s() * (0.008 + heave)], { mat: 'walk', seg: 0.05, chip: 0.003, amp: 0.0005, moss: R.r(0.2, 0.6), streak: 0.1 });
      paved.push([cx, cz, tileS / 2, tileS / 2]);
    }
  }
  // road paint: decals laid on the asphalt in short worn pieces
  const paintC = col(pal.paint), lineC = col(pal.line), asphC = col(pal.asphalt);
  const decal = (x0, z0, x1, z1, c, wear = 0.4) => {
    const along = Math.abs(x1 - x0) >= Math.abs(z1 - z0), Ln = along ? x1 - x0 : z1 - z0, k = Math.max(1, Math.round(Math.abs(Ln) / 0.02));
    for (let i = 0; i < k; i++) {
      if (R() < wear * 0.25) continue;
      const a = i / k, b = (i + 1) / k;
      const q = along ? [[x0 + Ln * a, z0], [x0 + Ln * b, z0], [x0 + Ln * b, z1], [x0 + Ln * a, z1]] : [[x0, z0 + Ln * a], [x1, z0 + Ln * a], [x1, z0 + Ln * b], [x0, z0 + Ln * b]];
      if (q.some(([x, z]) => !inFoot(x, z, 0.02))) continue;
      const cc = mix3(c, asphC, wear * R() * 0.8);
      const ids = q.map(([x, z]) => B.paint.vert([x, H(x, z) + 0.0016, z], [0, 1, 0], [0, 0], cc));
      B.paint.tri(ids[0], ids[2], ids[1]); B.paint.tri(ids[0], ids[3], ids[2]);
    }
  };
  for (const zc of [STREET.zc - 0.008, STREET.zc + 0.008]) { decal(-1.15, zc - 0.003, 0.2, zc + 0.003, lineC, 0.5); decal(0.42, zc - 0.003, 1.15, zc + 0.003, lineC, 0.5); }
  for (const ze of [STREET.z0 + 0.025, STREET.z1 - 0.025]) decal(-1.15, ze - 0.004, 1.15, ze + 0.004, paintC, 0.6);
  for (let z = STREET.z0 + 0.045; z < STREET.z1 - 0.05; z += 0.052) decal(0.25, z, 0.37, z + 0.026, paintC, 0.45);   // crosswalk
  decal(0.205, STREET.zc + 0.015, 0.215, STREET.z1 - 0.03, paintC, 0.4);
  decal(0.405, STREET.z0 + 0.03, 0.415, STREET.zc - 0.015, paintC, 0.4);
  // cracks: dark ribbons wandering over the asphalt (overgrown: grass grows along them)
  const crackC = mul3(asphC, 0.32);
  for (let k = 0; k < 34; k++) {
    let x = R.r(-1.05, 1.05), z = R.r(STREET.z0 + 0.02, STREET.z1 - 0.02), a = R() < 0.6 ? R.s() * 0.6 : Math.PI / 2 + R.s() * 0.5;
    const Lc = R.r(0.08, 0.4), w0 = R.r(0.0015, 0.0035), pts = [];
    for (let d = 0; d < Lc; d += 0.008) {
      a += R.s() * 0.7; x += Math.cos(a) * 0.008; z += Math.sin(a) * 0.008;
      if (z < STREET.z0 + 0.005 || z > STREET.z1 - 0.005 || !inFoot(x, z, 0.03)) break;
      pts.push([x, z, d / Lc]);
    }
    if (pts.length < 3) continue;
    cracks.push(pts);
    const b0 = B.paint.n;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i], q = pts[Math.min(pts.length - 1, i + 1)], o = pts[Math.max(0, i - 1)];
      const dx = q[0] - o[0], dz = q[1] - o[1], l = Math.hypot(dx, dz) || 1, nx = -dz / l, nz = dx / l, w = w0 * (1 - 0.7 * Math.abs(p[2] - 0.4));
      for (const sgn of [-1, 1]) { const x2 = p[0] + nx * w * sgn, z2 = p[1] + nz * w * sgn; B.paint.vert([x2, H(x2, z2) + 0.0019, z2], [0, 1, 0], [0, 0], crackC); }
    }
    for (let i = 0; i < pts.length - 1; i++) { const a2 = b0 + i * 2; B.paint.tri(a2, a2 + 3, a2 + 1); B.paint.tri(a2, a2 + 2, a2 + 3); }
  }
  const lidM = () => E.lathe([[0, 0], [0.027, 0], [0.027, 0.003], [0.024, 0.0036], [0, 0.0036]], { segments: 32 });
  for (const [x, z, fly] of [[-0.42, 0.42, false], [0.62, 0.22, true]]) {
    const lt = mul3(col('#2E2C2A'), R.r(0.9, 1.2));
    if (STORM && fly) {
      const m = lidM(); m.colors.fill(0); for (let i = 0; i < m.colors.length; i += 3) { m.colors[i] = lt[0] * 0.8; m.colors[i + 1] = lt[1] * 0.8; m.colors[i + 2] = lt[2] * 0.8; }
      recentre(m); floaters.push({ mesh: m, mat: 'metal', pos: V.add([x, H(x, z), z], gust(0.35, 0.12).lift), rot: [1.2, 0.3, 0.4], ...motion() });
      const hole = E.lathe([[0, 0], [0.026, 0], [0, 0.0001]], { segments: 24 });
      B.paint.add(hole, M4.trs([x, H(x, z) + 0.0017, z]), () => col('#08090A'));
      continue;
    }
    B.metal.add(lidM(), M4.trs([x, H(x, z) - 0.0016, z], [0, R() * 6, 0]), (p) => mul3(lt, 0.9 + 0.2 * NZ.simplex3(p[0] * 300, 0, p[2] * 300)));
  }

  // ── street furniture (local meshes: placed in the street, or flying in the storm) ──
  const metalT = () => tintOf('metal', 0.1);
  const rustify = (p, tint, k = 0.5) => mul3(mix3(tint, rustC, sm(0.1, 0.75, NZ.simplex3(p[0] * 45, p[1] * 45, p[2] * 45)) * k), 0.88 + 0.16 * NZ.simplex3(p[0] * 160, p[1] * 160, p[2] * 160));
  const tubeInto = (Bt, pts, r, tint, k = 0.5, rs = 7) => Bt.add(E.loft(pts, { radius: r, radialSegments: rs, segments: Math.max(6, pts.length * 5) }), null, (p) => rustify(p, tint, k));
  const boxInto = (Bt, w, h, d, pos, rot, tint, k = 0.5) => Bt.add(stoneMesh(w, h, d, { r: 0.0015, seg: 0.05, amp: 0.0002, chip: 0.001, seed: R() * 99 }), M4.trs(pos, rot), (p) => rustify(p, tint, k));
  function place(mesh, pos, rot, b, fl, solidHalf = null) {
    if (STORM && fl) {
      const c = recentre(mesh);
      floaters.push({ mesh, mat: b, pos: V.add(V.add(pos, c), fl.lift), rot: V.add(rot, fl.turn), ...motion() });
      return;
    }
    const C = mesh.colors;
    B[b].add(mesh, M4.trs(pos, rot), (p, n, i) => recolor([C[i * 3], C[i * 3 + 1], C[i * 3 + 2]], p));
    if (solidHalf) solid(pos[0], pos[2], solidHalf[0], solidHalf[1], rot[1], pos[1], pos[1] + solidHalf[2]);
  }
  // bend a polyline about the z axis through (0, hb) by angle a (points above hb only)
  const bendPts = (pts, hb, a) => pts.map(([x, y, z]) => (y <= hb ? [x, y, z] : [x * Math.cos(a) + (y - hb) * Math.sin(a), hb - x * Math.sin(a) + (y - hb) * Math.cos(a), z]));
  const lamp = (bend = 0, hb = 0.1) => {
    const Bt = new Batch(), t = metalT();
    const pts = bendPts([[0, 0, 0], [0, 0.12, 0], [0, 0.24, 0], [0.012, 0.272, 0], [0.04, 0.282, 0], [0.072, 0.282, 0]], hb, bend);
    tubeInto(Bt, pts, 0.0032, t, 0.6);
    const head = pts[pts.length - 1], dir = V.norm(V.sub(pts[pts.length - 1], pts[pts.length - 2]));
    const ang = Math.atan2(dir[1], dir[0]);
    boxInto(Bt, 0.034, 0.008, 0.015, [head[0] + Math.cos(ang) * 0.012, head[1] - 0.003, head[2]], [0, 0, ang], t, 0.4);
    Bt.add(E.lathe([[0, 0], [0.008, 0], [0.006, 0.012], [0, 0.012]], { segments: 10 }), null, (p) => rustify(p, mul3(t, 0.8), 0.7));
    return Bt.mesh();
  };
  const signM = (shape, hex, bend = 0) => {
    const Bt = new Batch(), t = metalT(), pc = mul3(col(hex), R.r(0.6, 0.85));
    const pts = bendPts([[0, 0, 0], [0, 0.08, 0], [0, 0.155, 0]], 0.05, bend);
    tubeInto(Bt, pts, 0.0022, t, 0.5);
    const tp = pts[2], ang = -bend;
    const pl = shape === 'round' ? E.transformMesh(E.lathe([[0, -0.0015], [0.022, -0.0015], [0.022, 0.0015], [0, 0.0015]], { segments: 24 }), M4.rotX(Math.PI / 2))
      : stoneMesh(shape === 'diamond' ? 0.034 : 0.05, shape === 'diamond' ? 0.034 : 0.034, 0.003, { r: 0.002, seg: 0.05, seed: R() * 9 });
    const rot = shape === 'diamond' ? [0, 0, Math.PI / 4 + ang] : [0, 0, ang];
    const white = col('#D9D6CC');
    Bt.add(pl, M4.trs([tp[0], tp[1], 0.004], rot), (p) => rustify(p, Math.hypot(p[0] - tp[0], p[1] - tp[1]) > 0.018 && shape === 'round' ? white : pc, 0.35));
    return Bt.mesh();
  };
  const trafficLight = () => {
    const Bt = new Batch(), t = metalT();
    tubeInto(Bt, [[0, 0, 0], [0, 0.15, 0], [0, 0.24, 0]], 0.0036, t, 0.5);
    tubeInto(Bt, [[0, 0.232, 0], [0.1, 0.232, 0], [0.19, 0.228, 0]], 0.0024, t, 0.5);
    const hx = 0.17, swing = R.s() * 0.25;
    Bt.add(stoneMesh(0.017, 0.05, 0.017, { r: 0.003, seg: 0.05, seed: 7 }), M4.trs([hx, 0.202, 0], [swing, 0, 0]), (p) => rustify(p, col('#2A2C2A'), 0.3));
    ['#5A2420', '#5A4A1E', '#1E4A2E'].forEach((h, k) => Bt.add(E.transformMesh(E.lathe([[0, 0], [0.0055, 0], [0.0055, 0.002], [0, 0.002]], { segments: 12 }), M4.rotZ(Math.PI / 2)),
      M4.trs([hx + 0.0085, 0.218 - k * 0.016, 0], [swing, 0, 0]), () => col(h)));
    return Bt.mesh();
  };
  const billboard = () => {
    // printed face toward -x, width along z: legs, a frame panel with faded abstract print, lattice behind
    const Bt = new Batch(), t = metalT();
    for (const z of [-0.1, 0.1]) boxInto(Bt, 0.012, 0.22, 0.012, [0, 0.11, z], [0, 0, 0], t, 0.6);
    boxInto(Bt, 0.01, 0.18, 0.36, [0, 0.3, 0], [0, 0, 0], mul3(t, 0.8), 0.4);
    const print = (h, w, y, z, c) => Bt.add(stoneMesh(0.002, h, w, { r: 0.0006, seg: 0.05, amp: 0.0001, chip: 0.0005, seed: R() * 9 }), M4.trs([-0.0062, y, z]), (p) => mul3(c, 0.85 + 0.2 * NZ.simplex3(p[1] * 80, p[2] * 80, 3)));
    print(0.17, 0.35, 0.3, 0, mul3(col('#5C8AA0'), 0.8));
    print(0.1, 0.1, 0.31, -0.1, mul3(col('#D8C26A'), 0.8));
    for (let k = 0; k < 3; k++) print(0.014, 0.16 - k * 0.04, 0.35 - k * 0.028, 0.06, mul3(col('#E8E4DA'), 0.8));
    print(0.026, 0.35, 0.226, 0, mul3(col('#9A3A30'), 0.8));
    for (const y of [0.24, 0.36]) bar(Bt, [[0.008, y, -0.17], [0.008, y, 0.17]], 0.002, rustTint());
    for (let z = -0.16; z <= 0.17; z += 0.08) bar(Bt, [[0.008, 0.21, z], [0.008, 0.39, z + 0.04]], 0.0016, rustTint());
    return Bt.mesh();
  };
  // vehicles
  const vehicles = [
    { at: [-0.56, 0.215], yaw: 0.08, hex: '#7E2E26', fly: 0.35 },
    { at: [0.12, 0.44], yaw: 0.5, hex: '#2E4A6A', fly: 0.6 },
    { at: [0.8, 0.88], yaw: 1.15, hex: '#4E6A4A', fly: 0, swallowed: true },
    { at: [0.62, -0.56], yaw: 0.1, hex: '#8C8A80', deck: true },
  ];
  for (const v of vehicles) {
    const [x, z] = v.at, y = v.deck ? lvlOf(PARK, 3) : H(x, z);
    const m = vehicleMesh(R, v.hex, pal.rust);
    if (v.swallowed) anchors.car = { x, z, yaw: v.yaw };
    place(m, [x, y - 0.002, z], [R.s() * 0.02, v.yaw, R.s() * 0.03], 'car', v.fly ? gust(v.fly, 0.12) : null, [0.1, 0.044, 0.08]);
  }
  {
    const x = -0.13, z = 0.215, m = vehicleMesh(R, '#B08A3A', pal.rust, true);
    // the bus: on its wheels in the street, (storm) torn up and tipping
    place(m, [x, H(x, z) - 0.003, z], STORM ? [0.25, 0.05, 0.1] : [0, -0.04, 0.012], 'car', STORM ? { lift: [0.02, 0.05, -0.01], turn: [0, 0, 0] } : null, [0.21, 0.05, 0.12]);
  }
  // lamps: arm over the street
  for (const [x, z, yaw, bend, hb, fly] of [[-0.3, 0.07, -Math.PI / 2, 0.35, 0.09, 0], [0.6, 0.07, -Math.PI / 2, 0.06, 0.1, 0.4], [-0.75, 0.59, Math.PI / 2, 1.42, 0.004, 0.5], [0.15, 0.59, Math.PI / 2, 0, 0.1, 0], [0.85, 0.59, Math.PI / 2, 0.22, 0.12, 0.7]])
    place(lamp(bend, hb), [x, H(x, z) + 0.012, z], [0, yaw, 0], 'metal', fly ? gust(fly, 0.1) : null);
  place(trafficLight(), [0.3, H(0.3, 0.64) + 0.012, 0.64], [0, Math.PI / 2, 0], 'metal', null);
  for (const [x, z, shape, hex, bend, fly] of [[-0.12, 0.645, 'round', '#A2443A', 0.3, 0.45], [0.95, 0.06, 'rect', '#2F5E8E', 0, 0.55], [-0.94, 0.06, 'diamond', '#C8A23A', 0.12, 0]])
    place(signM(shape, hex, bend), [x, H(x, z) + 0.012, z], [0, R() * 0.6 - 0.3, 0], 'metal', fly ? gust(fly, 0.15) : null);
  {
    const m = billboard(), x = 0.02, z = 0.885;
    if (STORM) { recentre(m); floaters.push({ mesh: m, mat: 'metal', pos: [0.32, 0.86, 0.5], rot: [0.5, 1.0, -0.7], ...motion() }); }
    else place(m, [x, H(x, z), z], [0, 0.12, -1.3], 'metal', null);
    anchors.billboard = [x, z];
  }
  // utility poles (wood) with sagging wires; one leaning; one wire snapped
  {
    const poles = [[-0.82, -0.2, 0], [-0.12, -0.2, 0.2], [0.62, -0.2, 0]].map(([x, z, lean]) => {
      const g = H(x, z), h = 0.4;
      const top = [x, g + h * Math.cos(lean), z + h * Math.sin(lean)];
      const woodT = mul3(col(pal.wood), R.r(0.8, 1.1));
      const pb = new Batch();
      tubeInto(pb, [[0, 0, 0], [0, h * 0.5, 0], [0, h, 0]], 0.0075, woodT, 0.1, 8);
      boxInto(pb, 0.008, 0.008, 0.1, [0, h - 0.02, 0], [0, 0, 0], woodT, 0.1);
      for (const s of [-0.04, 0.04]) pb.add(E.lathe([[0, 0], [0.003, 0], [0.003, 0.009], [0, 0.009]], { segments: 8 }), M4.trs([0, h - 0.016, s]), () => col('#8C8C86'));
      const m = pb.mesh();
      if (STORM && lean) { recentre(m); floaters.push({ mesh: m, mat: 'wood', pos: V.add([x, g + 0.2, z], gust(0.25, 0.05).lift), rot: [1.1, 0, 0.3], ...motion() }); return null; }
      B.wood.add(m, M4.trs([x, g, z], [lean, 0, 0]), (p, n, i) => recolor([m.colors[i * 3], m.colors[i * 3 + 1], m.colors[i * 3 + 2]], p));
      solid(x, z, 0.008, 0.008, 0, g, g + h);
      const arm = (s) => [top[0], top[1] - 0.02 * Math.cos(lean) - s * Math.sin(lean) + 0.009, top[2] + s * Math.cos(lean) - 0.02 * Math.sin(lean)];
      return { arm };
    });
    const wireT = col('#1C1C1C');
    for (let k = 0; k < poles.length - 1; k++) for (const s of [-0.04, 0.04]) {
      const a = poles[k], b = poles[k + 1];
      if (!a || !b) {
        // storm: the wire from a vanished pole whips up along the wind, frozen
        const p = (a || b).arm(s), dir = a ? 1 : -1, pts = [];
        for (let i = 0; i <= 14; i++) { const u = i / 14; pts.push([p[0] + dir * u * 0.35 + WIND[0] * u * u * 0.1, p[1] + 0.06 * Math.sin(u * 5 + s * 40) * u + u * 0.1, p[2] + 0.05 * Math.sin(u * 4) * u]); }
        tubeInto(B.metal, pts, 0.0011, wireT, 0, 4);
        continue;
      }
      const p0 = a.arm(s), p1 = b.arm(s), pts = [];
      const snapped = k === 1 && s > 0 && !STORM;
      for (let i = 0; i <= 16; i++) {
        const u = i / 16;
        if (snapped) { if (u > 0.55) break; pts.push([mix(p0[0], p1[0], u * 0.6), p0[1] - u * u * 0.9 * (p0[1] - G), p0[2] + u * 0.12]); continue; }
        pts.push([mix(p0[0], p1[0], u), mix(p0[1], p1[1], u) - 0.045 * 4 * u * (1 - u), mix(p0[2], p1[2], u)]);
      }
      tubeInto(B.metal, pts, 0.0011, wireT, 0, 4);
    }
  }
  // guard rail along the front sidewalk: posts and a W-beam strip, one section knocked flat
  for (let x = 0.14; x < 0.98; x += 0.07) {
    const z = 0.7, g = H(x, z), knocked = x > 0.55 && x < 0.63, t = mul3(col('#8E9294'), R.r(0.85, 1.05));
    if (!inFoot(x + 0.035, z, 0.04)) continue;
    block(0.007, 0.04, 0.007, [x, g + 0.02, z], [knocked ? 0.9 : R.s() * 0.05, 0, 0], { b: 'metal', tint: t, seg: 0.05, r: 0.001, moss: 0.3, spall: 0 });
    const o = { b: 'metal', tint: t, seg: 0.012, r: 0.001, chip: 0.0008, moss: 0.3, spall: 0, noSolid: true };
    if (STORM && knocked) o.float = gust(0.4, 0.1);
    block(0.07, 0.016, 0.003, knocked ? [x + 0.035, g + 0.01, z + 0.02] : [x + 0.035, g + 0.033, z - 0.005], [knocked ? 1.2 : R.s() * 0.03, R.s() * 0.03, R.s() * 0.02], o);
  }

  // ── storm extras: sheet metal, glass clusters and an uprooted tree in the wind ──
  if (STORM) {
    for (let k = 0; k < 16; k++) {
      const m = stoneMesh(R.r(0.04, 0.09), 0.0018, R.r(0.03, 0.06), { r: 0.0006, seg: 0.01, amp: 0.0002, chip: 0.001, seed: k });
      const bendA = R.s() * 30, t = mix3(tintOf('metal'), rustC, R.r(0.1, 0.8));
      warp(m, ([x, y, z]) => [x, y + 0.012 * Math.sin(x * bendA) + 0.008 * Math.sin(z * 40 + k), z]);
      const src = [[-0.6, 1.1, -0.6], [0.0, 0.75, -0.5], [0.7, 0.6, -0.4], [-0.5, 0.65, 0.85]][k % 4];
      const C = m.colors; for (let i = 0; i < C.length; i += 3) { const c = rustify([m.positions[i], m.positions[i + 1], m.positions[i + 2]], t, 0.6); C[i] = c[0]; C[i + 1] = c[1]; C[i + 2] = c[2]; }
      floaters.push({ mesh: m, mat: 'metal', pos: V.add(src, gust(R.r(0.1, 0.9), 0.0).lift), rot: [R.s() * 3, R.s() * 3, R.s() * 3], ...motion() });
    }
    for (let k = 0; k < 7; k++) {
      const Bt = new Batch();
      for (let s = 0; s < 12; s++) {
        const c = [R.s() * 0.05, R.s() * 0.03, R.s() * 0.05], d1 = V.norm([R.s(), R.s(), R.s()]), d2 = V.norm(V.cross(d1, [R.s(), R.s(), R.s()])), sz = R.r(0.008, 0.022);
        const nrm = V.norm(V.cross(d1, d2)), t = glassTint();
        const ids = [c, V.add(c, V.scale(d1, sz)), V.add(c, V.scale(V.add(d1, V.scale(d2, R.r(0.6, 1.4))), sz * 0.6))].map((p) => Bt.vert(p, nrm, [0, 0], t));
        Bt.tri(ids[0], ids[1], ids[2]);
      }
      const src = [[-0.55, 1.1, -0.5], [-0.5, 0.95, -0.46], [-0.6, 0.6, 0.78], [0.1, 0.7, -0.3]][k % 4];
      floaters.push({ mesh: Bt.mesh(), mat: 'glass', pos: V.add(src, gust(R.r(0.1, 0.8), 0.0).lift), rot: [0, 0, 0], ...motion() });
    }
    const srcs = [[-0.62, 1.15, -0.6], [-0.6, 0.62, 0.9], [0.82, 0.75, -0.4], [-0.1, 0.78, -0.5], [-0.62, 0.95, -0.55]];
    for (let k = 0; k < 56; k++) {
      const o = srcs[k % srcs.length], dist = Math.pow(R(), 0.8) * 1.0, side = [-WIND[2], 0, WIND[0]], spread = 0.05 + 0.25 * dist;
      const pos = V.add(V.add(o, V.scale(WIND, dist)), V.add(V.scale(side, R.s() * spread), [0, R.s() * spread * 0.6 + dist * 0.05, 0]));
      if (rrSdf(pos[0], pos[2], 1.15, 1.15, 0.24) > 0.25 || pos[1] < RUINS_DIMS.ground + 0.08) continue;
      const slabby = R() < 0.25, s = slabby ? R.r(0.05, 0.11) : R.r(0.012, 0.045);
      const mat = ['tower', 'wreck', 'park', 'shop', 'tower'][k % 5];
      const m = stoneMesh(s * R.r(0.9, 1.5), slabby ? 0.013 : s * R.r(0.5, 0.9), s * R.r(0.7, 1.2), { seed: R() * 999, seg: 0.04, chip: 0.008, r: 0.003, cut: R() < 0.7 ? [R.s(), R.s(), R.s(), s * 0.15] : null });
      if (slabby || R() < 0.4) {
        // rebar torn out of the chunk
        const Bt = new Batch(), tint = tintOf(mat);
        Bt.add(m, null, (p, n) => painter(V.add(p, pos), n, tint));
        rebar(Bt, [s * 0.4, 0, 0], V.norm([1, R.s() * 0.4, R.s() * 0.4]), 2 + Math.floor(R() * 3), 0.04, s * 0.3);
        floaters.push({ mesh: Bt.mesh(), mat: 'stone', pos, rot: [R.s() * 3, R.s() * 3, R.s() * 3], ...motion() });
      } else floatPiece(m, pos, [R.s() * 3, R.s() * 3, R.s() * 3], tintOf(mat), { lift: [0, 0, 0], turn: [0, 0, 0] });
    }
    anchors.uproot = [-0.3, 0.75, 0.62];
  }

  // ── rubble: concrete chunks with rebar, gravel ──
  const rubble = (p) => {
    for (let k = 0; k < p.n; k++) {
      const a = R() * Math.PI * 2, d = p.r * Math.sqrt(R());
      const x = p.x + Math.cos(a) * d, z = p.z + Math.sin(a) * d;
      const g = H(x, z), y = g + p.h * (1 - (d / p.r) ** 2) * R.r(0.2, 1);
      const s = R.r(0.016, 0.05), w = s * R.r(0.8, 1.7), h = s * R.r(0.4, 0.9), dd = s * R.r(0.7, 1.2);
      const fl = STORM && R() < 0.4 ? gust(R.r(0.08, 0.6), R.r(0.04, 0.25)) : null;
      const rot = [R.s() * 0.6, R() * 6, R.s() * 0.6];
      block(w, h, dd, [x, y + h * 0.3, z], rot, { mat: p.mat, seg: 0.05, chip: 0.008, r: Math.min(0.004, h * 0.3), float: fl, cut: R() < 0.6 ? [R.s(), R.s(), R.s(), s * 0.12] : null, noSolid: h < 0.02 });
      if (!fl && p.rebar && R() < 0.3) rebar(B.metal, [x, y + h * 0.5, z], V.norm([R.s(), R.r(0.2, 1), R.s()]), 2 + Math.floor(R() * 3), 0.04, w * 0.3);
    }
    for (let k = 0; k < p.n * 0.8; k++) {
      const a = R() * Math.PI * 2, d = p.r * 1.3 * Math.sqrt(R()), x = p.x + Math.cos(a) * d, z = p.z + Math.sin(a) * d;
      const s = R.r(0.004, 0.011), sd = R() * 100, tint = tintOf(p.mat);
      const m = E.icosphere({ radius: s, detail: 1, displace: (v) => 0.3 * NZ.simplex3(v[0] * 2 + sd, v[1] * 2, v[2] * 2) });
      B.stone.add(m, M4.trs([x, H(x, z) + s * 0.4, z], [0, R() * 6, 0], [1, 0.7, 1]), (q, n) => painter(q, n, tint));
    }
  };
  for (const p of piles) rubble(p);

  // ── extended world (scenes/ruins-extended.js): more city of the same kind, built with the same pieces, after the
  //    block's own city is complete (so the block is unchanged); its solids / faces / piles / ... are kept apart ──
  let outer = null;
  if (outerFn) {
    const mk = { solids: solids.length, faces: faces.length, piles: piles.length, paved: paved.length, cracks: cracks.length, pits: pits.length, floaters: floaters.length };
    const anchors0 = { ...anchors };
    outerFn({ kind, R, B, H, G, L, pal, STORM, OVER, FLOOD, painter, tintOf, recolor, block, rebar, frame, facadeBay, balcony, place, lamp, signM, trafficLight, billboard,
      tubeInto, boxInto, rustify, metalT, rustTint, rubble, gust, motion, floatPiece, solid, glassTint, piles, faces, solids, paved, cracks, pits, floaters, pilesFrom: mk.piles,
      setSeg: (k) => { segK = k; }, setLite: (on) => { lite = on === 2 ? 2 : !!on; } });
    segK = 1; lite = false;
    for (const k of Object.keys(anchors)) delete anchors[k];
    Object.assign(anchors, anchors0);
    outer = { solids: solids.splice(mk.solids), faces: faces.splice(mk.faces), piles: piles.splice(mk.piles), paved: paved.splice(mk.paved), cracks: cracks.splice(mk.cracks), pits: pits.splice(mk.pits), floaters: floaters.slice(mk.floaters) };
  }
  return { B, solids, faces, floaters, paved, cracks, anchors, pits, outer };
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

function buildOvergrowth(ground, city, pal, seed) {
  const R = rng(seed + 900);
  const base = RUINS_DIMS.base, H = ground.raw;
  const F = new Batch(), Fs = new Batch(), bark = new Batch();   // F: casts no shadow (grass), Fs: casts shadow
  const map = rasterSolids(city.solids, 460);
  const surf = (x, z) => Math.max(H(x, z), map.at(x, z));
  const c = {}; for (const k in pal) if (typeof pal[k] === 'string' && pal[k][0] === '#') c[k] = col(pal[k]);
  const leafCols = [col('#3F6526'), col('#56782D'), col('#6C8A34'), col('#4A6E2A'), col('#7E963E')];
  const ivyCols = [col('#2F5222'), col('#3E6128'), col('#4D7030'), col('#355A26')];
  const barkPaint = (p, n) => {
    const v = 0.8 + 0.25 * NZ.simplex3(p[0] * 60, p[1] * 200, p[2] * 60);
    return mix3(mul3(mix3(c.bark, c.barkDark, cl(0.5 - NZ.simplex3(p[0] * 30, p[1] * 30, p[2] * 30))), v), c.moss, sm(0.2, 0.9, n[1]) * 0.6);
  };
  const W = (p) => [p[0], p[1] + base, p[2]];   // foliage is in world space (base baked in)
  const A = city.anchors;
  const hw = 1.15;

  // ── trees: out of a balcony, the torn tower floor, the tower roof, the wreck, the lot, a sidewalk pit, the parking deck ──
  const trees = [
    { root: A.towerBalcony.slice(), dir: [0.15, 0.75, 1], len: 0.12, radius: 0.012, depth: 3, split: 2, crown: 0.65, roots: 4, rootLen: 0.12, up: 0.1 },
    { root: A.towerCorner.slice(), dir: [0.35, 1, 0.3], len: 0.15, radius: 0.016, depth: 3, split: 3, crown: 0.8, roots: 6, rootLen: 0.2 },
    { root: A.towerRoof.slice(), dir: [0.1, 1, 0.2], len: 0.1, radius: 0.012, depth: 3, split: 2, crown: 0.6, roots: 5, rootLen: 0.16 },
    { root: [A.wreckPile[0], 0, A.wreckPile[2]], dir: [0.2, 1, 0.1], len: 0.3, radius: 0.028, depth: 4, split: 3, crown: 1.0, roots: 10, rootLen: 0.32, onSurf: true },
    { root: [0.62, 0, 0.97], dir: [0.1, 1, -0.1], len: 0.3, radius: 0.028, depth: 4, split: 3, crown: 1.0, roots: 10, rootLen: 0.3, onSurf: true },
    { root: [city.pits[0][0], 0, city.pits[0][1]], dir: [0, 1, 0.1], len: 0.26, radius: 0.022, depth: 4, split: 3, crown: 0.85, roots: 8, rootLen: 0.24, onSurf: true },
    { root: A.parkDeck.slice(), dir: [0.1, 1, 0.3], len: 0.1, radius: 0.01, depth: 3, split: 2, crown: 0.55, roots: 4, rootLen: 0.14 },
  ];
  for (const t of trees) {
    if (t.onSurf) t.root[1] = surf(t.root[0], t.root[2]) - 0.006;
    const tips = growTree(bark, null, R, { up: 0.15, spread: 1.05, ...t }, barkPaint);
    growRoots(bark, R, t.root, t.roots, t.rootLen, t.radius * 0.55, surf, barkPaint);
    const phase = R() * 6;
    for (const tp of tips) {
      const cc = V.add(tp.p, V.scale(tp.d, 0.03 * t.crown)), rr = 0.085 * t.crown;
      leafCluster(Fs, R, W(cc), rr * R.r(1.0, 1.4), rr * R.r(0.65, 0.85), rr * R.r(1.0, 1.4), Math.round(340 * t.crown * t.crown), leafCols, 0.024, 0.006, phase + R() * 0.5);
    }
  }
  // ── ivy curtains hanging down the facades ──
  const ivyStrand = (pTop, down, out, len, density) => {
    let p = pTop.slice();
    const phase = R() * 6, side = V.norm(V.cross(out, down));
    for (let s = 0; s < len; s += 0.0075) {
      p = V.add(p, V.add(V.scale(down, 0.0075), V.scale(side, R.s() * 0.004)));
      if (R() > density) continue;
      const o = V.add(p, V.scale(out, R.r(0.003, 0.01)));
      const nrm = V.norm(V.add(out, [R.s() * 0.5, R.s() * 0.4 + 0.2, R.s() * 0.5]));
      const tip = V.norm(V.add(down, V.scale(side, R.s() * 1.2)));
      const cc = ivyCols[Math.floor(R() * ivyCols.length)], k = 0.8 + 0.35 * R();
      leaf(Fs, W(o), nrm, tip, R.r(0.011, 0.018), mul3(cc, 0.7 * k), mul3(cc, k), 0.0018, phase + s * 3, 0.62);
    }
  };
  for (const f of city.faces) {
    if (!f.ivy) continue;
    for (const [s0, s1] of f.ivy) {
      for (let s = s0 * f.L; s < s1 * f.L * 1.0 + s0 * 0 && s < f.L; s += 0.012) {
        const x = f.p0[0] + f.u[0] * s, z = f.p0[1] + f.u[2] * s;
        const tp = f.top(s) - 0.004, g = f.g;
        const edge = sm(s0 * f.L, s0 * f.L + 0.06, s) * sm(s1 * f.L, s1 * f.L - 0.06, s);
        const len = (tp - g) * R.r(0.3, 1.0) * edge;
        if (len < 0.02) continue;
        ivyStrand([x + f.n[0] * 0.006, tp, z + f.n[2] * 0.006], [0, -1, 0], f.n, len, 0.85);
        for (let k = 0; k < 2; k++) {
          const q = [x - f.n[0] * R.r(0, 0.03), tp + 0.004, z - f.n[2] * R.r(0, 0.03)], cc = ivyCols[Math.floor(R() * ivyCols.length)];
          leaf(Fs, W(q), V.norm([R.s() * 0.3, 1, R.s() * 0.3]), V.norm([R.s(), 0, R.s()]), R.r(0.011, 0.016), mul3(cc, 0.75), cc, 0.002, R() * 6, 0.62);
        }
      }
    }
  }
  // ── the swallowed car: a mound of foliage, vines over the body, tall grass around ──
  if (A.car) {
    const { x, z, yaw } = A.car, g = H(x, z), ca = Math.cos(yaw), sa = Math.sin(yaw);
    leafCluster(Fs, R, W([x + ca * 0.05, g + 0.05, z - sa * 0.05]), 0.09, 0.065, 0.07, 1300, leafCols, 0.02, 0.004, R() * 6);
    leafCluster(Fs, R, W([x - ca * 0.06, g + 0.04, z + sa * 0.06]), 0.06, 0.05, 0.06, 500, leafCols, 0.018, 0.004, R() * 6);
    for (let k = 0; k < 18; k++) {
      const a = R() * Math.PI * 2, px = x + Math.cos(a) * 0.05, pz = z + Math.sin(a) * 0.04;
      ivyStrand([px, g + 0.075, pz], [0, -1, 0], V.norm([Math.cos(a), 0.3, Math.sin(a)]), 0.07, 0.85);
    }
    const gc0 = col('#355A1F'), gc1 = col('#6B8A35');
    for (let k = 0; k < 900; k++) {
      const a = R() * Math.PI * 2, d = R.r(0.06, 0.16), px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d * 0.8;
      blade(F, px, H(px, pz) + base, pz, R.r(0.03, 0.07), 0.0025, [R.s() * 0.4, R.s() * 0.4], R() * 3, mul3(gc0, 0.7), gc1, R() * 6);
    }
  }
  // ── shrubs along building feet, kerbs and the lot ──
  const shrubs = [[-0.47, -0.5, 0.06], [-0.42, -0.25, 0.05], [0.28, -0.32, 0.05], [0.95, -0.25, 0.05], [-0.3, 0.75, 0.05], [0.25, 0.75, 0.045],
    [0.95, 0.75, 0.05], [-0.98, 0.1, 0.05], [0.5, 1.0, 0.045], [-0.15, 0.97, 0.05], [-0.36, 1.0, 0.04], [1.0, 0.07, 0.04]];
  for (const [x, z, r] of shrubs) leafCluster(Fs, R, W([x, surf(x, z) + r * 0.5, z]), r * 1.2, r * 0.75, r * 1.2, Math.round(r * r * 90000), leafCols, 0.018, 0.004, R() * 6);
  // ── grass: lots and forecourts, kerb lines, asphalt cracks, sidewalk joints ──
  const occupied = (x, z) => map.at(x, z) > H(x, z) + 0.002;
  const gc = [col('#355A1F'), col('#4D6E28'), col('#6B8A35'), col('#8E9A4A'), col('#A8A45E')];
  const grassAt = (x, z, hK = 1) => {
    const g = H(x, z), patch = ground.noise.fbm2(x * 3 + 7, z * 3, { octaves: 2 });
    const h = (0.014 + 0.03 * R() * R()) * hK * (0.7 + 0.6 * cl(0.5 + patch));
    const ci = Math.min(gc.length - 1, Math.floor(R() * 3 + (R() < 0.15 ? 2 : 0)));
    blade(F, x, g + base - 0.003, z, h, 0.0022 + 0.0013 * R(), [R.s() * 0.5, R.s() * 0.5], R() * Math.PI, mul3(gc[0], 0.7), mul3(gc[ci + 1] || gc[ci], R.r(0.85, 1.1)), R() * 6);
  };
  let placed = 0;
  for (let tries = 0; tries < 130000 && placed < 42000; tries++) {
    const x = R.r(-hw, hw), z = R.r(-hw, hw);
    if (rrSdf(x, z, hw, hw, 0.24) > -0.006 || occupied(x, z)) continue;
    const st = ground.inStreet(z);
    const kerb = Math.min(Math.abs(z - STREET.z0), Math.abs(z - STREET.z1));
    let dens = 0.4 + 0.4 * cl(0.5 + ground.noise.fbm2(x * 3 + 7, z * 3, { octaves: 2 }));
    if (st > 0.5) dens = kerb < 0.03 ? 0.6 : 0.012;
    if (R() > dens) continue;
    grassAt(x, z, st > 0.5 ? 0.9 : 1.15);
    placed++;
  }
  for (const pts of city.cracks) for (const p of pts) for (let b = 0; b < 3; b++) if (R() < 0.8) grassAt(p[0] + R.s() * 0.004, p[1] + R.s() * 0.004, 0.75);
  for (const [px, pz, hx, hz] of city.paved) {
    if (R() > 0.5) continue;
    const k = Math.floor(R() * 4), sx = k < 2 ? (k ? 1 : -1) * hx : R.s() * hx, sz = k >= 2 ? (k === 2 ? 1 : -1) * hz : R.s() * hz;
    const x = px + sx, z = pz + sz, g = H(x, z) + 0.012;
    for (let b = 0; b < 6; b++) blade(F, x + R.s() * 0.006, g + base, z + R.s() * 0.006, R.r(0.008, 0.024), 0.0018, [R.s() * 0.6, R.s() * 0.6], R() * 3, mul3(gc[0], 0.7), mul3(gc[1 + Math.floor(R() * 2)], 1), R() * 6);
  }
  // moss / weed tufts on the concrete: slab edges, balconies and roofs (top surfaces of solids)
  for (let k = 0; k < 6000; k++) {
    const s = city.solids[Math.floor(R() * city.solids.length)];
    if (s.top < RUINS_DIMS.ground + 0.03 || s.hx < 0.02 || s.hz < 0.02) continue;
    const ca = Math.cos(s.yaw), sa = Math.sin(s.yaw), lx = R.s() * s.hx, lz = R.s() * s.hz;
    const x = s.x + lx * ca + lz * sa, z = s.z - lx * sa + lz * ca;
    if (map.at(x, z) > s.top + 0.003) continue;
    blade(F, x, s.top + base, z, R.r(0.006, 0.02), 0.0018, [R.s() * 0.6, R.s() * 0.6], R() * 3, mul3(gc[0], 0.7), gc[1 + Math.floor(R() * 2)], R() * 6);
  }
  // clover-like ground cover and flowers on the lots
  for (let k = 0; k < 9000; k++) {
    const x = R.r(-hw, hw), z = R.r(-hw, hw);
    if (rrSdf(x, z, hw, hw, 0.24) > -0.01 || occupied(x, z) || ground.inStreet(z) > 0.3) continue;
    if (ground.noise.fbm2(x * 6 + 1, z * 6 + 4, { octaves: 2 }) < 0.05) continue;
    const cc = leafCols[Math.floor(R() * 3)];
    leaf(F, [x, H(x, z) + base + 0.002, z], V.norm([R.s() * 0.3, 1, R.s() * 0.3]), V.norm([R.s(), 0.15, R.s()]), R.r(0.008, 0.013), mul3(cc, 0.65), mul3(cc, 0.95), 0.0015, R() * 6, 0.7);
  }
  const flowerCols = [col('#F2EFE6'), col('#F0D45A'), col('#C9A6E8'), col('#D8483A'), col('#F3B6C8')];
  for (let k = 0, made = 0; k < 6000 && made < 700; k++) {
    const x = R.r(-hw, hw), z = R.r(-hw, hw);
    if (rrSdf(x, z, hw, hw, 0.24) > -0.02 || occupied(x, z) || ground.inStreet(z) > 0.3) continue;
    if (ground.noise.fbm2(x * 4 + 9, z * 4, { octaves: 2 }) < 0.1 && R() > 0.15) continue;
    const g = H(x, z) + base, h = R.r(0.018, 0.04), fc = flowerCols[Math.floor(Math.pow(R(), 1.4) * flowerCols.length)], ph = R() * 6;
    blade(F, x, g, z, h, 0.0012, [0, 0], R() * 3, mul3(gc[0], 0.8), gc[1], ph, 0.3);
    const top = [x, g + h * 0.97, z], fr = R.r(0.004, 0.007), sw = 0.3 * h;
    const ctr = F.vert(V.add(top, [0, 0.001, 0]), [0, 1, 0], [sw, ph], col('#E0B030'));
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

function buildFloodGrowth(ground, city, pal, seed) {
  const R = rng(seed + 300);
  const base = RUINS_DIMS.base, H = ground.raw, L = RUINS_DIMS.level;
  const F = new Batch(), Fs = new Batch();
  const map = rasterSolids(city.solids, 460);
  const hw = 1.15;
  const weed = [col('#3D5226'), col('#4F6430'), col('#5E6E2E'), col('#6E7836'), col('#4A5A2A')];
  // waterweeds rising from the drowned street, the lots and every submerged slab, ledge and roof
  for (let k = 0, n = 0; k < 40000 && n < 7000; k++) {
    const x = R.r(-hw, hw), z = R.r(-hw, hw);
    if (rrSdf(x, z, hw, hw, 0.24) > -0.01) continue;
    const g = Math.max(H(x, z), map.at(x, z) + 0.001), depth = L - g;
    if (depth < 0.03) continue;
    const onGround = map.at(x, z) < H(x, z) + 0.002;
    if (onGround && ground.noise.fbm2(x * 5 + 2, z * 5, { octaves: 2 }) < -0.15 && R() > 0.25) continue;
    const h = Math.min(depth * R.r(0.15, 0.6), onGround ? 0.16 : 0.07), cc = weed[Math.floor(R() * weed.length)];
    blade(F, x, g + base, z, h, R.r(0.0018, 0.0032), [R.s() * 0.25, R.s() * 0.25], R() * 3, mul3(cc, 0.6), mul3(cc, 1.1), R() * 6, 0.6);
    n++;
  }
  // algae fringes hanging from submerged slab edges and window heads
  for (let k = 0; k < 5000; k++) {
    const s = city.solids[Math.floor(R() * city.solids.length)];
    if (s.top > L - 0.01 || s.top < RUINS_DIMS.ground + 0.04) continue;
    const ca = Math.cos(s.yaw), sa = Math.sin(s.yaw), lx = R.s() * s.hx, lz = (R() < 0.5 ? -1 : 1) * s.hz;
    const x = s.x + lx * ca + lz * sa, z = s.z - lx * sa + lz * ca, cc = weed[Math.floor(R() * weed.length)];
    // a short ribbon hanging down from the underside, swaying slowly
    const h = R.r(0.008, 0.03), y0 = s.bot + base;
    const ids = [];
    for (let j = 0; j <= 2; j++) {
      const t = j / 2, sw = 0.5 * h * t * t;
      ids.push(F.vert([x - 0.0015, y0 - h * t, z], [0, 0, 1], [sw, k], mul3(cc, 0.8 - 0.2 * t)));
      ids.push(F.vert([x + 0.0015, y0 - h * t, z], [0, 0, 1], [sw, k], mul3(cc, 0.8 - 0.2 * t)));
    }
    F.tri(ids[0], ids[1], ids[3]); F.tri(ids[0], ids[3], ids[2]); F.tri(ids[2], ids[3], ids[5]); F.tri(ids[2], ids[5], ids[4]);
  }
  // grass and moss on what stays above the water (tower roof, parking roof)
  const gc = [col('#3E5A24'), col('#5B7030'), col('#7A8740')];
  for (let k = 0; k < 4000; k++) {
    const s = city.solids[Math.floor(R() * city.solids.length)];
    if (s.top < L + 0.01 || s.hx < 0.02 || s.hz < 0.02) continue;
    const ca = Math.cos(s.yaw), sa = Math.sin(s.yaw), lx = R.s() * s.hx, lz = R.s() * s.hz;
    const x = s.x + lx * ca + lz * sa, z = s.z - lx * sa + lz * ca;
    if (map.at(x, z) > s.top + 0.003) continue;
    blade(F, x, s.top + base, z, R.r(0.008, 0.025), 0.0018, [R.s() * 0.6, R.s() * 0.6], R() * 3, mul3(gc[0], 0.7), gc[1 + Math.floor(R() * 2)], R() * 6);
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
  cnt: vec4f,    // leaves, pollen, storm fragments, mist
  wind: vec4f,   // dir x, dir z, storm nudge (accumulated), water y (world)
  misc: vec4f,   // rising-rain count, stream count, shudder, 0
  streams: array<vec4f, 8>,   // storm debris stream origins (xyz world, w spread)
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
  let hw = PU.box.x * 0.92; let hd = PU.box.y * 0.92;
  let gy = PU.box.z; let top = PU.box.w;
  let W = normalize(vec3f(PU.wind.x, 0.0, PU.wind.y) + vec3f(1e-5, 0.0, 0.0));
  var P = vec3f(0.0); var size = 0.01; var col = vec3f(1.0); var a = 1.0; var kind = 0.0;
  var stretch = vec2f(1.0); var roll = 0.0;
  var axis = vec3f(0.0);   // non-zero: the quad's long side follows this world direction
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
    // storm fragments: grit, chips, paper and glass streaming down the wind from the torn buildings, almost frozen
    let ns = max(1.0, PU.misc.y);
    let k = min(i32(r1 * ns), i32(ns) - 1);
    let o = PU.streams[k];
    let s = fract(r2 + t * 0.0012 + PU.wind.z * 0.6);
    let dist = s * 1.15;
    let side = vec3f(-W.z, 0.0, W.x);
    let spread = o.w * (0.5 + 1.8 * dist) * (0.4 + 0.6 * r6);
    P = o.xyz + W * dist + side * (r3 * 2.0 - 1.0) * spread + vec3f(0.0, (r4 - 0.4) * spread * 1.1 + dist * 0.05, 0.0);
    P += (W * 0.004 + vec3f(0.0, 0.002, 0.0)) * sin(t * 0.3 + r5 * 30.0) + W * sin(t * 47.0 + r6 * 9.0) * 0.004 * PU.misc.z;
    let typ = r5;
    if (typ < 0.55) { col = mix(vec3f(0.05), vec3f(0.2, 0.19, 0.18), r6); size = 0.0016 + 0.0028 * r6 * r6; stretch = vec2f(3.0 + 7.0 * r4, 1.0); }
    else if (typ < 0.85) { col = mix(vec3f(0.16, 0.15, 0.14), vec3f(0.5, 0.49, 0.45), step(0.6, r6)) * (0.7 + 0.4 * r3); size = 0.003 + 0.005 * r6 * r6; stretch = vec2f(1.4, 1.0); roll = r4 * 6.0; }
    else { col = vec3f(0.6, 0.68, 0.75) * (1.0 + 1.5 * step(0.9, r6)); size = 0.0025 + 0.003 * r6; stretch = vec2f(2.0, 0.7); }
    if (typ < 0.55) { axis = W; }
    a = smoothstep(0.0, 0.06, s) * (1.0 - smoothstep(0.85, 1.0, s)) * 0.95;
    kind = 2.0 + step(0.55, typ) * 0.25;
  } else if (fi < n3) {
    // low mist over the water
    let s = fract(r1 + t * 0.006 * (0.5 + r2));
    let d = normalize(vec2f(PU.wind.x, PU.wind.y) + vec2f(1e-4, 0.0));
    let sd = vec2f(-d.y, d.x);
    let xz = d * (s * 2.0 - 1.0) * PU.box.x * 0.9 + sd * (r3 * 2.0 - 1.0) * PU.box.x * 0.9;
    P = vec3f(xz.x, PU.wind.w + 0.015 + 0.07 * r4 * r4, xz.y);
    size = 0.16 + 0.22 * r5;
    a = 0.07 * smoothstep(0.0, 0.15, s) * (1.0 - smoothstep(0.85, 1.0, s));
    stretch = vec2f(1.6, 0.5);
    kind = 3.0;
  } else {
    // rain falling upward: thin streaks leaving the ground and the puddles for the sky
    let H = top + 0.5 - gy;
    let s = fract(r3 + t * (0.32 + 0.2 * r4) / H + PU.misc.z * 0.02);
    P = vec3f((r1 * 2.0 - 1.0) * hw, gy + 0.005 + s * H, (r2 * 2.0 - 1.0) * hd) + W * s * 0.12;
    size = 0.0011;
    stretch = vec2f(16.0 + 10.0 * r5, 1.0);
    axis = normalize(vec3f(0.0, 1.0, 0.0) + W * 0.12);
    col = vec3f(0.62, 0.7, 0.78) * (0.7 + 0.5 * r6);
    a = 0.45 * smoothstep(0.0, 0.05, s) * (1.0 - smoothstep(0.75, 1.0, s));
    kind = 4.0;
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
  if (k == 0) {
    let w = 0.62 * (1.0 - v.uv.x * v.uv.x);
    a *= 1.0 - smoothstep(w - 0.12, w, abs(v.uv.y));
    c = v.col * (amb * 0.9 + F.sunColor.rgb * 0.4);
  } else if (k == 1) {
    a *= exp(-r2 * 3.5);
    c = v.col * (amb * 0.6 + F.sunColor.rgb * 0.5);
    alphaK = 0.25;
  } else if (k == 2) {
    // fragments: a bright head and a fading trail behind it (the trail points up-wind), flat chips / paper are solid
    if (v.kind < 2.1) { a *= smoothstep(-1.0, 0.6, v.uv.x) * (1.0 - smoothstep(0.7, 1.0, v.uv.x)) * (1.0 - smoothstep(0.4, 1.0, abs(v.uv.y))); }
    else { a *= 1.0 - smoothstep(0.75, 1.0, max(abs(v.uv.x), abs(v.uv.y))); }
    c = v.col * (amb * 0.8 + F.sunColor.rgb * 0.35);
  } else if (k == 3) {
    a *= exp(-r2 * 2.4) * sat(1.0 - r2);
    c = mix(F.fog.rgb, vec3f(0.85, 0.88, 0.9), 0.35) * (amb * 0.7 + F.sunColor.rgb * 0.15) * 1.2;
  } else {
    a *= (1.0 - smoothstep(0.3, 1.0, abs(v.uv.y))) * smoothstep(-1.0, 0.2, v.uv.x);
    c = v.col * (amb * 0.9 + F.sunColor.rgb * 0.2);
    alphaK = 0.6;
  }
  let sceneD = linDepth(opaqueDepthAt(v.pos.xy));
  let selfD = linDepth(v.pos.z);
  a *= sat((sceneD - selfD) / select(0.02, 0.25, k == 3));
  a = clamp(a, 0.0, 1.0);
  if (a < 0.003) { discard; }
  c = fogMix(c, v.wp);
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

// ───────────────────────────── the frozen storm (supernatural) ─────────────────────────────
// Puddles on the wet ground, splash crowns and water sheets hanging in the air, frozen droplets, one frozen lightning
// bolt striking the tower antenna, and an uprooted tree carried by the wind (returned as a floater).
function buildStorm(ground, city, pal, seed) {
  const R = rng(seed + 4321);
  const H = ground.raw;
  const map = rasterSolids(city.solids, 460);
  const surf = (x, z) => Math.max(H(x, z), map.at(x, z));
  const puddles = new Batch(), water = new Batch(), bolt = new Batch();
  const pc = col(pal.puddle);
  const spots = [];
  for (let k = 0, tries = 0; k < 16 && tries < 400; tries++) {
    const inSt = k < 10, x = R.r(-1.0, 1.0), z = inSt ? R.r(STREET.z0 + 0.04, STREET.z1 - 0.04) : R.r(0.74, 1.02);
    if (rrSdf(x, z, 1.15, 1.15, 0.24) > -0.12) continue;
    if (map.at(x, z) > H(x, z) + 0.003) continue;
    if (spots.some(([sx, sz]) => Math.hypot(sx - x, sz - z) < 0.16)) continue;
    spots.push([x, z]); k++;
  }
  for (const [x, z] of spots) {
    const rx = R.r(0.04, 0.1), rz = rx * R.r(0.4, 0.8), a0 = R() * 3, sd = R() * 50, n = 28;
    const ctr = puddles.vert([x, H(x, z) + 0.0021, z], [0, 1, 0], [0, 0], pc);
    const ring = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2, rr = 1 + 0.3 * NZ.simplex2(Math.cos(a) * 1.5 + sd, Math.sin(a) * 1.5) + 0.1 * NZ.simplex2(Math.cos(a) * 5, Math.sin(a) * 5 + sd);
      const lx = Math.cos(a) * rx * rr, lz = Math.sin(a) * rz * rr, px = x + lx * Math.cos(a0) - lz * Math.sin(a0), pz = z + lx * Math.sin(a0) + lz * Math.cos(a0);
      ring.push(puddles.vert([px, H(px, pz) + 0.0021, pz], [0, 1, 0], [0, 0], mul3(pc, 1.25)));
    }
    for (let i = 0; i < n; i++) puddles.tri(ctr, ring[(i + 1) % n], ring[i]);
  }
  // droplets: elongated along their (frozen) velocity
  const drop = (p, vel, r, detail = 1) => {
    const m = E.icosphere({ radius: 1, detail });
    const s = Math.max(1, V.len(vel) * 9);
    const f = V.norm(vel), sdv = V.norm(V.cross(f, Math.abs(f[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])), u = V.cross(sdv, f);
    const M = new Float32Array([sdv[0] * r, sdv[1] * r, sdv[2] * r, 0, u[0] * r, u[1] * r, u[2] * r, 0, f[0] * r * s, f[1] * r * s, f[2] * r * s, 0, p[0], p[1], p[2], 1]);
    water.add(m, M, () => [1, 1, 1]);
  };
  // splash crowns frozen over half the puddles, with a central jet
  spots.forEach(([x, z], i) => {
    if (i % 2) return;
    const g = H(x, z), n = 12 + Math.floor(R() * 6), rad = R.r(0.018, 0.035);
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2 + R.s() * 0.2, h = R.r(0.006, 0.03), out = [Math.cos(a), 0, Math.sin(a)];
      const p = [x + out[0] * rad * R.r(0.9, 1.3), g + h, z + out[2] * rad * R.r(0.9, 1.3)];
      drop(p, [out[0] * 0.3, R.r(0.3, 0.8), out[2] * 0.3], R.r(0.0022, 0.004));
    }
    for (let k = 0; k < 4; k++) drop([x + R.s() * 0.003, g + 0.015 + k * R.r(0.018, 0.026), z + R.s() * 0.003], [0, 1, 0], 0.0045 - k * 0.0007);
  });
  // rising rain caught mid-air: a cloud of droplets above the puddles and the street
  for (let k = 0; k < 380; k++) {
    const sp = spots[Math.floor(R() * spots.length)], x = sp[0] + R.s() * 0.25, z = sp[1] + R.s() * 0.2;
    if (rrSdf(x, z, 1.15, 1.15, 0.24) > -0.03) continue;
    drop([x, surf(x, z) + R.r(0.02, 0.5) * R(), z], [WIND[0] * 0.2, 1, WIND[2] * 0.2], R.r(0.0012, 0.0026), 0);
  }
  // water sheets torn off the street, curling downwind and breaking into drops at their tips
  for (let s = 0; s < 4; s++) {
    const sp = spots[s * 2 % spots.length], b = [sp[0], H(sp[0], sp[1]), sp[1]];
    const side = V.norm(V.cross(WIND, [0, 1, 0])), wdt = R.r(0.08, 0.16), rise = R.r(0.08, 0.18), reach = R.r(0.12, 0.25), NU = 18, NV = 8;
    const b0 = water.n;
    for (let i = 0; i <= NU; i++) for (let j = 0; j <= NV; j++) {
      const u = i / NU, v = j / NV - 0.5;
      const lift = rise * Math.sin(u * Math.PI * 0.85) * (1 - 0.3 * v * v);
      const fw = reach * u + 0.03 * Math.sin(v * 6 + s) * u;
      const p = V.add(b, V.add(V.add(V.scale(WIND, fw), V.scale(side, v * wdt * (0.6 + 0.6 * u))), [0, lift + 0.003, 0]));
      p[1] += 0.008 * NZ.simplex2(u * 6 + s * 3, v * 5) * u;
      water.vert(p, [0, 1, 0], [0, 0], [1, 1, 1]);
    }
    for (let i = 0; i < NU; i++) for (let j = 0; j < NV; j++) {
      const a = b0 + i * (NV + 1) + j, c = a + NV + 1;
      if (i > NU - 4 && R() < 0.35) continue;   // ragged tip
      water.tri(a, c, c + 1); water.tri(a, c + 1, a + 1);
    }
    for (let k = 0; k < 20; k++) {
      const u = R.r(0.85, 1.25), v = R.s() * 0.5;
      drop(V.add(b, V.add(V.add(V.scale(WIND, reach * u), V.scale(side, v * wdt)), [0, rise * Math.sin(Math.min(1, u) * Math.PI * 0.85) + R.s() * 0.02, 0])), [WIND[0], 0.4, WIND[2]], R.r(0.002, 0.0045));
    }
  }
  const waterMesh = E.computeNormals(water.mesh());
  // the frozen lightning bolt: jagged midpoint displacement from the clouds to the tower antenna, with branches
  const jag = (a, b, depth, amp) => {
    if (depth === 0) return [a, b];
    const m = V.scale(V.add(a, b), 0.5), Lg = V.len(V.sub(b, a)), d = V.norm(V.sub(b, a));
    const p1 = V.norm(V.cross(d, [0, 0, 1])), p2 = V.norm(V.cross(d, p1));
    const mm = V.add(m, V.add(V.scale(p1, R.s() * Lg * amp), V.scale(p2, R.s() * Lg * amp)));
    const l = jag(a, mm, depth - 1, amp), r = jag(mm, b, depth - 1, amp);
    return l.concat(r.slice(1));
  };
  const strike = city.anchors.antenna || [-0.99, 1.55, -0.98];
  const main = jag([strike[0] - 0.45, 2.45, strike[2] - 0.35], strike, 6, 0.22);
  const tubeAdd = (pts, r) => bolt.add(E.loft(pts, { radius: (u) => r * (0.6 + 0.4 * (1 - u)), radialSegments: 5, segments: pts.length * 2 }), null, () => [1, 1, 1]);
  tubeAdd(main, 0.0042);
  for (let k = 0; k < 4; k++) {
    const i = 8 + Math.floor(R() * (main.length - 24)), a = main[i];
    const end = V.add(a, [R.s() * 0.25, -R.r(0.15, 0.4), R.s() * 0.25]);
    tubeAdd(jag(a, end, 4, 0.25), 0.002);
  }
  // an uprooted sapling tumbling in the wind (bare-ish crown, root plate)
  const tree = new Batch(), barkC = col(pal.bark), barkD = col(pal.barkDark);
  const bp = (p) => mix3(barkC, barkD, cl(0.5 - NZ.simplex3(p[0] * 30, p[1] * 30, p[2] * 30)));
  const tips = growTree(tree, null, R, { root: [0, 0, 0], dir: [0, 1, 0], len: 0.14, radius: 0.011, depth: 3, split: 3, up: 0.1, spread: 1.1 }, bp);
  for (let k = 0; k < 9; k++) {
    const a = (k / 9) * Math.PI * 2, pts = [[0, 0.01, 0]];
    for (let s = 1; s <= 5; s++) pts.push([Math.cos(a + s * 0.2) * s * 0.014, -s * 0.008 - R() * 0.01, Math.sin(a + s * 0.2) * s * 0.014]);
    tree.add(E.loft(pts, { radius: (u) => 0.005 * (1 - 0.8 * u) + 0.0006, radialSegments: 6, segments: 12 }), null, bp);
  }
  tree.add(E.icosphere({ radius: 0.03, detail: 2, displace: (v) => 0.3 * NZ.simplex3(v[0] * 3, v[1] * 3, v[2] * 3) }), M4.trs([0, -0.015, 0], [0, 0, 0], [1, 0.5, 1]), () => col('#3A3128'));
  const lc = [col('#3E5A2A'), col('#56702E'), col('#6B7A38')];
  for (const tp of tips) for (let k = 0; k < 26; k++) {
    const p = V.add(tp.p, [R.s() * 0.03, R.s() * 0.02, R.s() * 0.03]), c = lc[Math.floor(R() * 3)];
    leaf(tree, p, V.norm([R.s(), 1, R.s()]), V.norm([R.s(), -0.3, R.s()]), R.r(0.012, 0.02), mul3(c, 0.7), c, 0, 0, 0.45);
  }
  const treeMesh = tree.mesh();
  recentre(treeMesh);
  return { puddles: puddles.mesh(), water: waterMesh, bolt: bolt.mesh(), boltLight: V.add(strike, [0, 0.05, 0]), tree: treeMesh };
}

// ───────────────────────────── fish (flooded) ─────────────────────────────
// fish mesh: length 1, nose at +x; uv.x = 0 nose .. 1 tail tip (drives the tail wiggle), colour.x = 1 on fins.
const MAX_FISH = 64;
function buildFishMesh() {
  const P = [], N = [], U = [], C = [], I = [];
  const NS = 14, NR = 10, x0 = 0.5, x1 = -0.24;
  const ry = (u) => Math.max(0.004, 0.12 * Math.sqrt(sm(0, 0.3, u)) * (1 - 0.72 * sm(0.3, 1, u)));
  P.push(x0, 0, 0); N.push(1, 0, 0); U.push(0, 0); C.push(0, 0, 0);
  for (let i = 1; i <= NS; i++) {
    const u = i / NS, x = x0 + (x1 - x0) * u, a = ry(u), b = a * 0.42 + 0.004;
    for (let k = 0; k < NR; k++) { const t = (k / NR) * Math.PI * 2; P.push(x, Math.cos(t) * a, Math.sin(t) * b); N.push(0, Math.cos(t), Math.sin(t)); U.push(0.5 - x, 0); C.push(0, 0, 0); }
  }
  const tail = P.length / 3; P.push(x1 - 0.004, 0, 0); N.push(-1, 0, 0); U.push(0.5 - x1, 0); C.push(0, 0, 0);
  const ringAt = (i, k) => 1 + (i - 1) * NR + (k % NR);
  for (let k = 0; k < NR; k++) I.push(0, ringAt(1, k), ringAt(1, k + 1));
  for (let i = 1; i < NS; i++) for (let k = 0; k < NR; k++) { const a = ringAt(i, k), b = ringAt(i, k + 1), c = ringAt(i + 1, k + 1), d = ringAt(i + 1, k); I.push(a, d, c, a, c, b); }
  for (let k = 0; k < NR; k++) I.push(tail, ringAt(NS, k + 1), ringAt(NS, k));
  orient(P, I, (a, b, c) => { const m = (j) => P[a * 3 + j] + P[b * 3 + j] + P[c * 3 + j]; const y = m(1), z = m(2); return Math.abs(y) + Math.abs(z) < 1e-6 ? [m(0) > 0 ? 1 : -1, 0, 0] : [0, y, z]; });
  const body = rawMesh(P, N, U, C, I);
  E.computeNormals(body);
  const FP = [...body.positions], FN = [...body.normals], FU = [...body.uvs], FC = [...body.colors], FI = [...body.indices];
  const tri = (a, b, c) => { const s = FP.length / 3; for (const p of [a, b, c]) { FP.push(p[0], p[1], 0); FN.push(0, 0, 1); FU.push(0.5 - p[0], 0); FC.push(1, 0, 0); } FI.push(s, s + 1, s + 2); };
  const rt = [x1 + 0.02, 0.026], rb = [x1 + 0.02, -0.026], tt = [-0.5, 0.13], nt = [-0.43, 0], tb = [-0.5, -0.13];
  tri(rt, tt, nt); tri(rt, nt, rb); tri(rb, nt, tb);
  const ryx = (x) => ry((x0 - x) / (x0 - x1));
  tri([0.12, ryx(0.12) - 0.006], [-0.12, ryx(-0.12) - 0.006], [-0.15, ryx(-0.12) + 0.07]);
  tri([0.05, -ryx(0.05) + 0.006], [-0.1, -ryx(-0.1) + 0.006], [-0.12, -ryx(-0.1) - 0.04]);
  return rawMesh(FP, FN, FU, FC, FI);
}
const FISH_WGSL = /* wgsl */`
struct FishI { p: vec4f, d: vec4f, c: vec4f };   // pos + length, heading + tail phase, colour + species
struct FishU { misc: vec4f, fish: array<FishI, ${MAX_FISH}> };
@group(1) @binding(0) var<uniform> FU: FishU;
struct FVOut { @builtin(position) pos: vec4f, @location(0) wp: vec3f, @location(1) wn: vec3f, @location(2) lp: vec3f, @location(3) ca: vec4f, @location(4) fin: f32 };
@vertex fn vs_fish(@builtin(instance_index) ii: u32, @location(0) p: vec3f, @location(1) n: vec3f, @location(2) uv: vec2f, @location(3) col: vec3f) -> FVOut {
  let fi = FU.fish[ii];
  let u = uv.x;
  var lp = p;
  lp.z += sin(fi.d.w - u * 4.5) * FU.misc.y * u * u;
  let f = normalize(fi.d.xyz);
  let sd = normalize(cross(f, vec3f(0.0, 1.0, 0.0)));
  let up = cross(sd, f);
  var o: FVOut;
  o.wp = fi.p.xyz + (f * lp.x + up * lp.y + sd * lp.z) * fi.p.w;
  o.wn = f * n.x + up * n.y + sd * n.z;
  o.lp = p; o.ca = fi.c; o.fin = col.x;
  o.pos = F.viewProj * vec4f(o.wp, 1.0);
  return o;
}
@fragment fn fs_fish(v: FVOut, @builtin(front_facing) ff: bool) -> @location(0) vec4f {
  var N = normalize(v.wn);
  if (!ff) { N = -N; }
  let Vd = normalize(F.camPos.xyz - v.wp);
  let y = v.lp.y; let u = 0.5 - v.lp.x;
  let sp = i32(v.ca.w + 0.5);
  var base = v.ca.rgb;
  // counter-shading: dark back, pale silvery belly; species marks
  base = mix(mix(base, vec3f(0.85, 0.88, 0.86), 0.45), base * 0.45, smoothstep(-0.05, 0.07, y));
  if (sp == 1) { base = mix(base, base * 0.35, smoothstep(0.75, 0.95, sin(u * 40.0)) * smoothstep(0.0, 0.05, y + 0.02)); }
  if (sp == 2) { base = mix(base, vec3f(0.75, 0.45, 0.15), smoothstep(0.6, 0.9, sin(u * 13.0 + y * 30.0)) * 0.5); }
  if (v.fin > 0.5) { base = v.ca.rgb * 0.7; }
  let eye = 1.0 - smoothstep(0.012, 0.02, length(vec2f(v.lp.x - 0.37, y - 0.02)));
  base = mix(base, vec3f(0.02), eye);
  var s: Surf;
  s.base = base; s.rough = 0.32; s.metal = 0.0; s.cc = 0.6; s.ccr = 0.2; s.spec = 1.0;
  let sh = shadowAt(v.wp, N, v.pos.xy);
  return vec4f(fogMix(shadeLit(v.wp, N, Vd, s, sh), v.wp), 1.0);
}
`;

// ───────────────────────────── build everything (no GPU) ─────────────────────────────
function buildRuinsGeometry(kind, seed, xo = null) {
  const pal = PALETTES[kind];
  const ground = makeGround(kind, seed);
  const grid = buildGrid();
  const { terrain, skirt } = buildTerrain(ground, grid, kind, pal);
  const city = buildCity(kind, ground, pal, seed, xo && xo.outer);
  let veg = null;
  if (kind === 'overgrown') veg = buildOvergrowth(ground, city, pal, seed);
  else if (kind === 'flooded') veg = buildFloodGrowth(ground, city, pal, seed);
  const storm = kind === 'supernatural' ? buildStorm(ground, city, pal, seed) : null;
  if (storm) city.floaters.push({ mesh: storm.tree, mat: 'bark', pos: [-0.25, 0.78, 0.58], rot: [1.1, 0.4, -0.9], bob: 0.003, freq: 0.12, phase: 1, spin: [0.01, 0.015, 0.01] });
  return { kind, pal, ground, grid, terrain, skirt, city, veg, storm };
}

// floating debris on the flood: planks, trash and leaf rafts (local meshes, centred)
function buildFloaters(seed, pal) {
  const R = rng(seed + 1234), out = [];
  const woodC = col(pal.wood);
  const spots = [[0.55, 0.62], [-0.1, 0.3], [0.32, -0.08], [-0.25, -0.05], [0.8, 0.35], [0.05, 0.62], [-0.4, 0.15], [0.62, 0.15], [0.25, 0.85], [-0.75, 0.4], [0.9, -0.1]];
  spots.forEach(([x, z], i) => {
    const m = stoneMesh(R.r(0.08, 0.16), 0.008, R.r(0.016, 0.026), { r: 0.002, seg: 0.02, amp: 0.0005, chip: 0.002, seed: i * 7 });
    const tint = mul3(woodC, R.r(0.7, 1.15));
    const C = m.colors, P = m.positions;
    for (let k = 0; k < C.length; k += 3) { const v = 0.85 + 0.2 * NZ.simplex3(P[k] * 120, P[k + 1] * 40, P[k + 2] * 300 + i); C[k] = tint[0] * v; C[k + 1] = tint[1] * v; C[k + 2] = tint[2] * v; }
    out.push({ mesh: m, x, z, yaw: R() * 6, mat: 'wood', draft: 0.0025, phase: R() * 6 });
  });
  // trash: foam blocks, bottles, a cooler lid
  const trashC = ['#D8D4C8', '#3E6E8E', '#C24A3A', '#E2D9A0', '#6E8E5A'].map(col);
  for (let i = 0; i < 12; i++) {
    const big = R() < 0.3, m = stoneMesh(big ? R.r(0.03, 0.05) : R.r(0.012, 0.022), big ? 0.01 : 0.008, big ? R.r(0.02, 0.035) : R.r(0.006, 0.01), { r: 0.003, seg: 0.02, amp: 0.0003, chip: 0.001, seed: 50 + i });
    const t = mul3(trashC[Math.floor(R() * trashC.length)], R.r(0.7, 1));
    m.colors.fill(0); for (let k = 0; k < m.colors.length; k += 3) { m.colors[k] = t[0]; m.colors[k + 1] = t[1]; m.colors[k + 2] = t[2]; }
    out.push({ mesh: m, x: R.r(-0.9, 0.95), z: R.r(-0.2, 0.95), yaw: R() * 6, mat: 'trash', draft: 0.0015, phase: R() * 6 });
  }
  const leafC = [col('#5E6E2C'), col('#7A7432'), col('#8C6A2C'), col('#4E6328')];
  for (let i = 0; i < 14; i++) {
    const B = new Batch(), nL = 3 + Math.floor(R() * 6);
    for (let k = 0; k < nL; k++) {
      const p = [R.s() * 0.025, 0.001 * k, R.s() * 0.025], cc = leafC[Math.floor(R() * leafC.length)];
      leaf(B, p, [0, 1, 0], V.norm([R.s(), 0, R.s()]), R.r(0.016, 0.026), mul3(cc, 0.8), cc, 0, 0, 0.5);
    }
    out.push({ mesh: B.mesh(), x: R.r(-0.9, 0.95), z: R.r(-0.5, 0.95), yaw: R() * 6, mat: 'leaf', draft: -0.0008, phase: R() * 6 });
  }
  return out;
}

// ───────────────────────────── createRuins ─────────────────────────────
/**
 * Build the ruins diorama into `scene`.
 * opts: kind ('overgrown' | 'flooded' | 'supernatural'), seed (5), floor (true), environment (true), autoUpdate (true),
 *       wind (1; overgrown sway strength), particles (1; 0 = off), fish (1; flooded, 0 = none), swell (flooded, 0.002),
 *       absorption, refraction, caustics
 *       extended (false): the same world without the block-only parts, for scenes/ruins-extended.js — no floor, no cut
 *         sides / bottom cap; the ground top replaced by opts.terrain (a mesh in the same local frame, same material);
 *         opts.outer(api) adds more city after the block's own (same pieces, see buildCity); opts.outerBuild(geo) returns
 *         { F, Fs, bark, puddles, water } more foliage (same sway pipeline) / bark / storm puddles and frozen water;
 *         flooded: the block's water surface is not drawn (the caller draws one sea from the returned simTex);
 *         particles fill a box of half size opts.particleBox with opts.particleScale times the count.
 * Returns { update(t, dt), onPointer(event, viewport) -> bool, dispose(), items, lights, ready, dims, kind, sim, fish,
 *           geo, simTex, wet, water (uniform values of the block's water) }.
 */
export function createRuins(engine, scene, opts = {}) {
  const kind = RUINS_KINDS.includes(opts.kind) ? opts.kind : 'overgrown';
  const seed = opts.seed ?? 5;
  const D = RUINS_DIMS, base = D.base;
  const ext = !!opts.extended;
  const geo = buildRuinsGeometry(kind, seed, ext ? { outer: opts.outer } : null);
  const pal = geo.pal, ground = geo.ground, city = geo.city;
  const xg = ext && opts.outerBuild ? opts.outerBuild(geo) : null;
  const items = [], lights = [], ownBuffers = [], meshes = [];
  const add = (m, mat, tr) => { const it = scene.add(m, mat, tr); items.push(it); meshes.push(m); return it; };
  const dev = engine.device;

  if (opts.environment !== false) { scene.setEnvironment(ENVS[kind]); if (scene.shadow) scene.shadow.softness = kind === 'flooded' ? 4.5 : 2.4; }
  if (opts.floor !== false && !ext) add(E.plane({ width: 240, depth: 240 }), { color: pal.floor, roughness: 0.94, castShadow: false });
  add(ext && opts.terrain ? opts.terrain : geo.terrain, kind === 'supernatural' ? { color: '#FFFFFF', roughness: 0.5, specular: 0.7, clearcoat: 0.35, clearcoatRoughness: 0.2 } : { color: '#FFFFFF', roughness: 0.92, specular: 0.5 }, { position: [0, base, 0] });
  if (!ext) add(geo.skirt, { color: '#FFFFFF', roughness: 0.92, specular: 0.4 }, { position: [0, base, 0] });
  const STORM = kind === 'supernatural';
  const stoneMat = { color: '#FFFFFF', roughness: kind === 'flooded' ? 0.74 : STORM ? 0.62 : 0.86, specular: 0.6, clearcoat: kind === 'flooded' ? 0.12 : STORM ? 0.3 : 0, clearcoatRoughness: 0.35 };
  const MATS = {
    stone: stoneMat,
    metal: { color: '#FFFFFF', roughness: STORM ? 0.4 : 0.55, metal: 0.25, specular: 0.8 },
    glass: { color: '#FFFFFF', roughness: 0.05, specular: 1, clearcoat: 0.8, clearcoatRoughness: 0.03, doubleSided: true, castShadow: false },
    car: { color: '#FFFFFF', roughness: STORM ? 0.4 : 0.62, clearcoat: STORM ? 0.4 : 0.12, clearcoatRoughness: 0.3, specular: 0.7 },
    wood: { color: '#FFFFFF', roughness: 0.82, specular: 0.4 },
    paint: { color: '#FFFFFF', roughness: STORM ? 0.3 : 0.8, specular: 0.5, castShadow: false },
    bark: { color: '#FFFFFF', roughness: 0.88, specular: 0.4, doubleSided: true },
    trash: { color: '#FFFFFF', roughness: 0.45, clearcoat: 0.3, clearcoatRoughness: 0.2 },
    leaf: { color: '#FFFFFF', roughness: 0.55, clearcoat: 0.3, clearcoatRoughness: 0.2, doubleSided: true, castShadow: false },
  };
  for (const k of ['stone', 'metal', 'glass', 'car', 'wood', 'paint']) if (!city.B[k].empty) add(city.B[k].mesh(), MATS[k], { position: [0, base, 0] });
  if (geo.veg && !geo.veg.bark.empty) add(geo.veg.bark.mesh(), MATS.bark, { position: [0, base, 0] });
  if (xg && xg.bark && !xg.bark.empty) add(xg.bark.mesh(), MATS.bark, { position: [0, base, 0] });

  // ── floating pieces (supernatural): torn debris hanging in the frozen storm ──
  const floating = [];
  for (const f of city.floaters) {
    const it = add(f.mesh, MATS[f.mat] || stoneMat, { position: [f.pos[0], f.pos[1] + base, f.pos[2]], rotation: f.rot.slice() });
    floating.push({ it, f, k: 0.6 + 0.8 * ((f.phase * 7.13) % 1) });
  }
  // ── storm: puddles, frozen water, the lightning bolt and its light ──
  if (geo.storm) {
    const st = geo.storm;
    const puddleMat = { color: '#FFFFFF', roughness: 0.03, specular: 1, clearcoat: 1, clearcoatRoughness: 0.02, castShadow: false };
    const frozenMat = { color: '#E6F0F4', transmission: 0.92, ior: 1.33, roughness: 0.04, thickness: 0.03, refraction: 0.8, attenuationColor: '#9CC4D2', attenuationDistance: 0.4, scatter: 0.15, doubleSided: true, castShadow: false, receiveShadow: false };
    add(st.puddles, puddleMat, { position: [0, base, 0] });
    add(st.water, frozenMat, { position: [0, base, 0] });
    if (xg && xg.puddles && !xg.puddles.empty) add(xg.puddles.mesh(), puddleMat, { position: [0, base, 0] });
    if (xg && xg.water && !xg.water.empty) add(E.computeNormals(xg.water.mesh()), frozenMat, { position: [0, base, 0] });
    add(st.bolt, { color: '#FFFFFF', emissive: '#DCE6FF', emissiveStrength: 16, castShadow: false, receiveShadow: false }, { position: [0, base, 0] });
    const b = st.boltLight;
    lights.push(scene.addLight({ type: 'point', position: [b[0], b[1] + base, b[2]], color: '#C8D6FF', intensity: 1.1, radius: 1.5, size: 0.05, haze: 0.35, hazeRadius: 0.45 }));
  }

  // ── flooded: water sim + floating debris ──
  let sim = null, simTex = null, waterU = null, waterBG = null, waterLayout = null, seaMesh = null, wet = null, waterParams = null;
  const level = D.level, wl = base + level;
  const flood = [];
  if (kind === 'flooded') {
    const { slab } = D, hw = slab.width / 2, hd = slab.depth / 2, r = slab.radius, nx = D.nx, nz = D.nz, dx = slab.width / nx, dz = slab.depth / nz;
    const map = rasterSolids(city.solids, 230);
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
      deep[0], deep[1], deep[2], opts.absorption ?? 1.25,
      shal[0], shal[1], shal[2], opts.refraction ?? 0.8,
      foamC[0], foamC[1], foamC[2], opts.caustics ?? 1.3,
      sdir[0], sdir[2], opts.swell ?? 0.002, 0.8,
      0, 0, 0, 0,
    ]));
    sim._upload();
    waterParams = { deep: pal.water, shallow: pal.shallow, foam: '#E8ECE6', absorption: opts.absorption ?? 1.25, refraction: opts.refraction ?? 0.8, caustics: opts.caustics ?? 1.3, swell: opts.swell ?? 0.002, swellSpeed: 0.8, foamMix: 0.22 };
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
    seaMesh = ext ? null : rawMesh(WP, WN, WU, WC, WI);   // extended: the caller draws one sea (sim inside, open water outside)
    if (seaMesh) meshes.push(seaMesh);
    // floating debris
    for (const fl of buildFloaters(seed, pal)) {
      const c = sim.cellAt(fl.x, fl.z);
      if (c < 0 || !wet[c]) continue;
      const mat = fl.mat === 'wood' ? { color: '#FFFFFF', roughness: 0.72, clearcoat: 0.25, clearcoatRoughness: 0.3 } : MATS[fl.mat];
      const it = add(fl.mesh, mat, { position: [fl.x, wl + fl.draft, fl.z], rotation: [0, fl.yaw, 0] });
      flood.push({ it, fl, vx: 0, vz: 0, x: fl.x, z: fl.z });
    }
  }

  // ── fish (flooded): CPU boids through the drowned streets, between the buildings and through broken windows ──
  const fish = [];
  let fishU = null, fishBG = null, fishLayout = null, fishPipe = null, fishMesh = null, blockedAt = null;
  const fishData = new Float32Array(4 + MAX_FISH * 12);
  if (kind === 'flooded' && (opts.fish ?? 1) > 0) {
    const R = rng(seed + 77);
    // voxel grid of the solids (walls, slabs, columns, cars): the fish steer around anything marked
    const VX = 0.022, VY = 0.016, NV = Math.ceil(2.3 / VX), y0v = D.ground - 0.03, NYv = Math.ceil((level - y0v) / VY) + 1;
    const vox = new Uint8Array(NV * NV * NYv);
    for (const so of city.solids) {
      if (so.bot > level) continue;
      const c = Math.cos(so.yaw), sn = Math.sin(so.yaw), ex = Math.abs(c) * so.hx + Math.abs(sn) * so.hz + 0.006, ez = Math.abs(sn) * so.hx + Math.abs(c) * so.hz + 0.006;
      const i0 = Math.max(0, Math.floor((so.x - ex + 1.15) / VX)), i1 = Math.min(NV - 1, Math.floor((so.x + ex + 1.15) / VX));
      const k0 = Math.max(0, Math.floor((so.z - ez + 1.15) / VX)), k1 = Math.min(NV - 1, Math.floor((so.z + ez + 1.15) / VX));
      const j0 = Math.max(0, Math.floor((so.bot - 0.004 - y0v) / VY)), j1 = Math.min(NYv - 1, Math.floor((so.top + 0.004 - y0v) / VY));
      for (let k = k0; k <= k1; k++) for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) vox[(k * NV + i) * NYv + j] = 1;
    }
    blockedAt = (x, y, z) => {
      if (rrSdf(x, z, 1.15, 1.15, 0.24) > -0.05 || y > level - 0.02 || y < ground.height(x, z) + 0.015) return true;
      const i = Math.floor((x + 1.15) / VX), k = Math.floor((z + 1.15) / VX), j = Math.floor((y - y0v) / VY);
      if (i < 0 || k < 0 || i >= NV || k >= NV || j < 0 || j >= NYv) return true;
      return vox[(k * NV + i) * NYv + j] === 1;
    };
    const free = (cx, cy, cz, r) => { for (let t = 0; t < 200; t++) { const p = [cx + R.s() * r, cy + R.s() * r * 0.4, cz + R.s() * r]; if (!blockedAt(...p)) return p; } return null; };
    const add1 = (cfg, c) => { const p = free(c[0], c[1], c[2], cfg.spread); if (!p) return; const a = R() * 6.28; fish.push({ ...cfg, p, v: [Math.cos(a) * cfg.speed[0], 0, Math.sin(a) * cfg.speed[0]], ph: R() * 6, tone: R.r(0.85, 1.15) }); };
    const G = D.ground;
    for (let i = 0; i < 28; i++) add1({ kind: 'school', group: 0, s: R.r(0.045, 0.055), speed: [0.08, 0.16], ca: col('#A9C2CE'), sp: 1, spread: 0.15 }, [-0.3, G + 0.12, 0.45]);
    for (let i = 0; i < 20; i++) add1({ kind: 'school', group: 1, s: R.r(0.038, 0.046), speed: [0.07, 0.14], ca: col('#E0B848'), sp: 0, spread: 0.12 }, [0.6, G + 0.2, 0.05]);
    for (let i = 0; i < 6; i++) add1({ kind: 'solo', s: R.r(0.09, 0.12), speed: [0.035, 0.07], ca: col('#8C9474'), sp: 2, spread: 0.5, goal: null, goalT: 0 }, [0, G + 0.15, 0.2]);
    fishMesh = buildFishMesh();
    meshes.push(fishMesh);
    fishU = dev.createBuffer({ label: 'ruins-fish', size: fishData.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    ownBuffers.push(fishU);
    fishLayout = dev.createBindGroupLayout({ label: 'ruins-fish', entries: [{ binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } }] });
    fishBG = dev.createBindGroup({ layout: fishLayout, entries: [{ binding: 0, resource: { buffer: fishU } }] });
    fish.R = R;
  }
  const fishNoise = E.makeNoise(seed + 5);
  const stepFish = (t, dt) => {
    if (!fish.length) return;
    const R = fish.R, G = D.ground;
    const goals = [
      [0.8 * Math.sin(t * 0.06), G + 0.14 + 0.06 * Math.sin(t * 0.13), 0.5 + 0.2 * Math.sin(t * 0.11)],
      [0.66 + 0.2 * Math.cos(t * 0.08), lvlOf(PARK, 1) + 0.05, -0.64 + 0.22 * Math.sin(t * 0.08)],
    ];
    const dirs = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
    for (let i = 0; i < fish.length; i++) {
      const f = fish[i], p = f.p, acc = [0, 0, 0];
      if (f.kind === 'school') {
        const ali = [0, 0, 0], coh = [0, 0, 0], sep = [0, 0, 0];
        let cnt = 0;
        for (let j = 0; j < fish.length; j++) {
          const g = fish[j];
          if (j === i) continue;
          const dx = p[0] - g.p[0], dy = p[1] - g.p[1], dz = p[2] - g.p[2], d2 = dx * dx + dy * dy + dz * dz;
          if (d2 > 0.04) continue;
          if (d2 < 0.0016) { const k = 0.004 / Math.max(d2, 1e-4); sep[0] += dx * k; sep[1] += dy * k; sep[2] += dz * k; }
          if (g.group !== f.group || g.kind !== 'school') continue;
          cnt++;
          for (let c = 0; c < 3; c++) { ali[c] += g.v[c]; coh[c] += g.p[c]; }
        }
        if (cnt) for (let c = 0; c < 3; c++) acc[c] += (ali[c] / cnt - f.v[c]) * 1.0 + (coh[c] / cnt - p[c]) * 0.9;
        const goal = goals[f.group];
        for (let c = 0; c < 3; c++) acc[c] += sep[c] * 2.0 + (goal[c] - p[c]) * 0.2;
        acc[0] += 0.05 * fishNoise.simplex3(i * 7.1, t * 0.35, 0); acc[2] += 0.05 * fishNoise.simplex3(i * 7.1, t * 0.35, 5);
      } else {
        if (!f.goal || t > f.goalT || Math.hypot(f.goal[0] - p[0], f.goal[2] - p[2]) < 0.08) {
          for (let k = 0; k < 40; k++) { const q = [R.r(-0.95, 0.95), R.r(G + 0.04, level - 0.06), R.r(-0.9, 0.95)]; if (!blockedAt(...q)) { f.goal = q; break; } }
          f.goalT = t + 8 + R() * 8;
        }
        if (f.goal) for (let c = 0; c < 3; c++) acc[c] += (f.goal[c] - p[c]) * 0.3;
      }
      // obstacle avoidance: look ahead along the heading, push away from blocked neighbours
      const sp = Math.hypot(f.v[0], f.v[1], f.v[2]) || 1e-3, look = 0.045 + f.s * 0.6;
      const ah = [p[0] + f.v[0] / sp * look, p[1] + f.v[1] / sp * look, p[2] + f.v[2] / sp * look];
      if (blockedAt(...ah)) {
        let best = null, bd = -1;
        for (let k = 0; k < 8; k++) {
          const a = (k / 8) * Math.PI * 2, dv = V.norm([f.v[0] / sp + Math.cos(a) * 0.9, f.v[1] / sp + Math.sin(a) * 0.5, f.v[2] / sp + Math.sin(a) * 0.9 * (k % 2 ? 1 : -1)]);
          if (!blockedAt(p[0] + dv[0] * look, p[1] + dv[1] * look, p[2] + dv[2] * look)) { const sc = V.dot(dv, [f.v[0] / sp, f.v[1] / sp, f.v[2] / sp]); if (sc > bd) { bd = sc; best = dv; } }
        }
        if (best) for (let c = 0; c < 3; c++) acc[c] += (best[c] * sp - f.v[c]) * 6;
        else for (let c = 0; c < 3; c++) acc[c] -= f.v[c] * 4;
      }
      for (const d of dirs) if (blockedAt(p[0] + d[0] * 0.025, p[1] + d[1] * 0.02, p[2] + d[2] * 0.025)) for (let c = 0; c < 3; c++) acc[c] -= d[c] * 0.5;
      if (f.flee) { for (let c = 0; c < 3; c++) acc[c] += f.flee[c]; f.flee = V.scale(f.flee, Math.exp(-3 * dt)); if (V.len(f.flee) < 0.01) f.flee = null; }
      f.a = acc;
    }
    for (const f of fish) {
      const v = f.v, p = f.p;
      for (let c = 0; c < 3; c++) v[c] += f.a[c] * dt;
      let sp = Math.hypot(v[0], v[1], v[2]) || 1e-3;
      const lim = Math.max(f.speed[0], Math.min(f.speed[1] * (f.flee ? 2.5 : 1), sp));
      for (let c = 0; c < 3; c++) v[c] *= lim / sp;
      if (Math.abs(v[1]) > 0.35 * lim) v[1] = Math.sign(v[1]) * 0.35 * lim;
      const np = [p[0] + v[0] * dt, p[1] + v[1] * dt, p[2] + v[2] * dt];
      if (!blockedAt(...np)) { p[0] = np[0]; p[1] = np[1]; p[2] = np[2]; }
      else { v[0] *= -0.5; v[1] *= -0.5; v[2] *= -0.5; }
      f.ph += dt * (6 + 14 * lim / f.speed[1]);
    }
    fishData.fill(0);
    fishData.set([fish.length, 0.07, 0, 0], 0);
    fish.forEach((f, i) => {
      const o = 4 + i * 12, sp = Math.hypot(...f.v) || 1;
      fishData.set([f.p[0], f.p[1] + base, f.p[2], f.s, f.v[0] / sp, f.v[1] / sp, f.v[2] / sp, f.ph, f.ca[0] * f.tone, f.ca[1] * f.tone, f.ca[2] * f.tone, f.sp], o);
    });
    dev.queue.writeBuffer(fishU, 0, fishData);
  };

  // ── foliage pipeline (overgrown / flooded) ──
  const S = GPUShaderStage;
  const fol = [];
  let windU = null, windBG = null, windLayout = null, folPipe = null, folShadowPipe = null;
  const windK = opts.wind ?? 1;
  const windData = new Float32Array([0.75, 0.35, (kind === 'flooded' ? 0.6 : 1) * windK, kind === 'flooded' ? 0.55 : 1, 0, kind === 'flooded' ? 0.1 : 0.35, 0.9, 0]);
  if (geo.veg || (xg && (xg.F || xg.Fs))) {
    for (const [b, shadow] of [[geo.veg?.F, false], [geo.veg?.Fs, true], [xg?.F, false], [xg?.Fs, true]]) {
      if (!b || b.empty) continue;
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
  const pCounts = kind === 'overgrown' ? [320, 1100, 0, 0, 0] : kind === 'flooded' ? [0, 0, 0, 110, 0] : [0, 0, 2200, 0, 1800];
  const pK = opts.particles ?? 1;
  const pBox = ext ? opts.particleBox ?? 1.15 : 1.15, pS = ext ? opts.particleScale ?? 1 : 1;
  const pc = pCounts.map((v) => Math.round(v * pK * pS));
  const pTotal = pc.reduce((a, b) => a + b, 0);
  const PUd = new Float32Array(48);
  // storm debris streams: torn tower corner, wreck, parking corner, shop roof, street grit
  const STREAMS = [[-0.62, 1.15, -0.6, 0.1], [-0.6, 0.62, 0.9, 0.09], [0.82, 0.75, -0.4, 0.08], [-0.1, 0.78, -0.5, 0.08], [-0.95, 0.5, 0.33, 0.12]];
  const writePU = (nudge = 0, shudder = 0) => {
    PUd.set([pBox, pBox, base + D.ground, base + D.ground + 0.75], 0);
    PUd.set(pc.slice(0, 4), 4);
    PUd.set(STORM ? [WIND[0], WIND[2], nudge, wl] : [0.75, 0.35, 0, wl], 8);
    PUd.set([pc[4], STREAMS.length, shudder, 0], 12);
    STREAMS.forEach((q, i) => PUd.set([q[0], q[1] + base, q[2], q[3]], 16 + i * 4));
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
  if (fish.length) {
    jobs.push((async () => {
      const mod = await compile('ruins-fish', E.WGSL.frame + FISH_WGSL);
      if (!mod) return false;
      fishPipe = await makePipe('ruins-fish', {
        layout: dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.frame, fishLayout] }),
        vertex: { module: mod, entryPoint: 'vs_fish', buffers: [E.VERTEX_LAYOUT] },
        fragment: { module: mod, entryPoint: 'fs_fish', targets: [{ format: engine.formats.color }] },
        primitive: { cullMode: 'none' },
        depthStencil: { format: engine.formats.depth, depthWriteEnabled: true, depthCompare: 'less' },
        multisample: { count: engine.formats.sampleCount },
      });
      if (!disposed) scene.changed();
      return !!fishPipe;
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
    if (disposed) return;
    const p = ctx.pass;
    if (folPipe) {
      p.setPipeline(folPipe);
      p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, windBG);
      for (const f of fol) { const g = gpuMesh(f.mesh); p.setVertexBuffer(0, g.vb); p.setIndexBuffer(g.ib, 'uint32'); p.drawIndexed(g.count); }
    }
    if (fishPipe && fish.length) {
      const g = gpuMesh(fishMesh);
      p.setPipeline(fishPipe);
      p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, fishBG);
      p.setVertexBuffer(0, g.vb); p.setIndexBuffer(g.ib, 'uint32'); p.drawIndexed(g.count, fish.length);
    }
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
  let lastT = null, lurch = 0, nudge = 0, gust = 0;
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
    stepFish(t, dt);
    if (floating.length) {
      // near-frozen: each piece creeps a hair along the wind; a tap makes time lurch (shudder + nudge), then it settles
      lurch *= Math.exp(-2.2 * dt);
      nudge = nudge * Math.exp(-0.01 * dt) + lurch * dt * 0.05;
      for (const fp of floating) {
        const f = fp.f;
        const drift = 0.006 * Math.sin(t * 0.05 + f.phase) + nudge * fp.k + lurch * 0.004 * Math.sin(t * 43 + f.phase * 9);
        fp.it.position = [f.pos[0] + WIND[0] * drift, f.pos[1] + base + f.bob * Math.sin(t * f.freq + f.phase) + lurch * 0.002 * Math.sin(t * 37 + f.phase), f.pos[2] + WIND[2] * drift];
        const jt = lurch * 0.03 * Math.sin(t * 31 + f.phase * 5);
        fp.it.rotation = [f.rot[0] + f.spin[0] * t + jt, f.rot[1] + f.spin[1] * t, f.rot[2] + f.spin[2] * t - jt];
      }
      writePU(nudge, lurch);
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
        for (const f of fish) { const dx = f.p[0] - p[0], dz = f.p[2] - p[1], d = Math.hypot(dx, dz); if (d < 0.3) f.flee = [dx / (d || 1) * 1.2, -0.2, dz / (d || 1) * 1.2]; }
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
      // time lurches: the frozen pieces shudder and nudge along the wind, then settle (the camera still orbits)
      lurch = Math.min(1.6, lurch + 1);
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

  return { update, onPointer, dispose, items, lights, ready, dims: D, kind, sim, fish, geo, simTex, wet, water: waterParams };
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
export const _ruinsInternal = { buildRuinsGeometry, stoneMesh, vehicleMesh, buildFishMesh, makeGround, FOLIAGE_WGSL, PARTICLE_WGSL, FLOOD_WATER_WGSL, FISH_WGSL,
  groundPainter, makePainter, buildGrid, rasterSolids, Batch, leaf, blade, leafCluster, growTree, growRoots, rng, rrSdf, rawMesh, orient, warp, bar, recentre, NZ,
  STREET, WALKS, TOWER, SHOP, PARK, WRECK, FLOOR0, lvlOf, WIND };

