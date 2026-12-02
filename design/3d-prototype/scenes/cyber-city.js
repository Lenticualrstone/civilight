// Civilight 3D prototype — diorama "사이버펑크 도시" (cyber city): a dense, vertical near-future East Asian megacity block
// at dusk. Same shallow rounded-square block as the coast / ruins (2.3 x 2.3, corner 0.24, no plinth, clean cut sides).
//
//   Back:   a three-storey podium (shops at street level, a market hall above, a public deck on its roof) carrying four
//           towers — a tall tiled residential slab, a glass office tower with a setback and a lit crown, a second residential
//           tower and a slim corner tower. Window grids with recessed glass, balconies and grille cages, AC units, laundry
//           poles, drain pipes; roofs with water tanks, stair and lift cores, condensers, dishes, solar panels, gardens,
//           antennas and blinking aviation lights. Enclosed skybridges link the towers.
//   Middle: a four-lane street (wet asphalt, lane paint, a zebra crossing, a planted median) with sidewalks, lamps, vending
//           machines, bollards, a bus shelter and overhead cables; a straddle monorail beam on T-pillars runs above it and a
//           glazed footbridge crosses it at deck level.
//   Front:  right — an upper deck plaza over a lower arcade (stalls under the deck, a glass pavilion, kiosks, trees,
//           a holographic panel, stairs down to the street); left — a row of low shophouses with blade signs, rooftop shacks
//           and a back alley.
//   Light:  dusk, cool blue sky; windows glow in a varied lit / dark, warm / cool pattern; signs in soft cyan, magenta and
//           amber plus warm shop light; eight local lights at most (shop arcades, signs, stalls, the holo panel, the train
//           and a honk flash).
//   Motion: a three-car monorail glides along the beam, cars, taxis, a bus and a van drive the four lanes (clipped at the
//           block's cut sides), drones drift between the towers, signs flicker and scroll, holo panels shimmer, steam rises
//           from vents and stalls, windows switch on and off now and then. Tap: a pulse of light ripples through the signs
//           from the tapped spot and the nearest vehicle honks (headlight flash + light); returns false so drag orbits.
//
// All signage is abstract: glyph-like stroke blocks and blocks of light, never readable words, names or logos.
//
//   import { createCyberCity, CYBER_CITY_DIMS } from './scenes/cyber-city.js';
//   const city = createCyberCity(engine, scene, {});
//   city.onPointer(pointerEvent, viewport);   // -> false (the camera still orbits)
//   city.dispose();
//
// createCyberCity wires scene.update (chained) unless opts.autoUpdate === false; then call city.update(t, dt) yourself.
// Everything animates only while the viewport renders; make it live (engine.focus(vp)) for continuous motion.

import * as E from '../engine.js';

const V = E.vec3;
const M4 = E.mat4;

// ───────────────────────────── layout (world units) ─────────────────────────────
export const CYBER_CITY_DIMS = {
  slab: { width: 2.3, depth: 2.3, radius: 0.24 },   // footprint (square, rounded corners)
  base: 0.012,      // world y of the block bottom
  ground: 0.42,     // street level above the block bottom
  deck: 0.585,      // podium roof / upper deck level above the block bottom
  top: 2.02,        // highest roof (office crown) above the block bottom
  n: 150,           // terrain grid cells per side
};
const D = CYBER_CITY_DIMS;
const G = D.ground, YD = D.deck;

// dusk: a low, weak warm key from the left (last light), cool blue sky, light haze
export const CYBER_CITY_ENV = {
  skyTop: '#0C1F45', skyHorizon: '#5872AA', ground: '#0B1019', sunDir: [-0.85, 0.28, 0.08], sunColor: '#F6C0B4',
  sunIntensity: 1.3, ambient: 1.7, softbox: 0.3, softboxDir: [0.4, 0.5, 0.75], fog: 0.028, fogColor: '#2C3858',
};

const STREET = { z0: 0.0, z1: 0.4, med0: 0.18, med1: 0.22 };
const WALK_B = [-0.12, 0.0], WALK_F = [0.4, 0.52];
const LANES = [   // z, direction, speed (units / s)
  [0.048, -1, 0.15], [0.128, -1, 0.21], [0.272, 1, 0.19], [0.352, 1, 0.135],
];
const RAIL = { z: 0.2, top: 0.862, pillars: [-0.86, -0.31, 0.15, 0.76] };
const BRIDGE_X = 0.45;   // footbridge centre (x)
const CYCLE = 2.9;       // vehicle wrap length along x

// ───────────────────────────── helpers ─────────────────────────────
const cl = (x) => Math.max(0, Math.min(1, x));
const sm = (a, b, x) => { const t = cl((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const mul3 = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const col = (h) => E.color(h);

function rng(seed) {
  let a = (seed * 2654435761) >>> 0 || 1;
  const f = () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  f.r = (lo, hi) => lo + (hi - lo) * f();
  f.s = () => f() * 2 - 1;
  f.i = (n) => Math.floor(f() * n);
  f.pick = (arr) => arr[Math.floor(f() * arr.length)];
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
const inFoot = (x, z, m = 0.02) => rrSdf(x, z, 1.15, 1.15, 0.24) < -m;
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
    this.P[i * 3] = p[0]; this.P[i * 3 + 1] = p[1]; this.P[i * 3 + 2] = p[2];
    this.N[i * 3] = n[0]; this.N[i * 3 + 1] = n[1]; this.N[i * 3 + 2] = n[2];
    this.U[i * 2] = uv[0]; this.U[i * 2 + 1] = uv[1];
    this.C[i * 3] = c[0]; this.C[i * 3 + 1] = c[1]; this.C[i * 3 + 2] = c[2];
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
      const c = typeof paint === 'function' ? paint(p, n, i) : paint ? paint : (mesh.colors ? [mesh.colors[i * 3], mesh.colors[i * 3 + 1], mesh.colors[i * 3 + 2]] : [1, 1, 1]);
      this.C[o] = c[0]; this.C[o + 1] = c[1]; this.C[o + 2] = c[2];
      const u = uvf ? (typeof uvf === 'function' ? uvf(p, n, i) : uvf) : [0, 0];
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

// ── box primitives (flat-shaded, 24 verts) ──
const FACES = [   // outward normal, u axis, v axis (u x v = normal, so the corner order below is counter-clockwise)
  [[1, 0, 0], [0, 0, -1], [0, 1, 0]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]],
  [[0, 1, 0], [1, 0, 0], [0, 0, -1]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]],
  [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [-1, 0, 0], [0, 1, 0]],
];
const QUAD = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
const UV0 = [0, 0];
/** Box centred at (cx, cy, cz), turned by yaw about Y. paint: rgb or fn(p, n). noBottom skips the bottom face. */
function box(B, cx, cy, cz, w, h, d, yaw, paint, uv = UV0, noBottom = false) {
  const c = Math.cos(yaw), s = Math.sin(yaw), hs = [w / 2, h / 2, d / 2], fn = typeof paint === 'function';
  for (let f = 0; f < 6; f++) {
    if (noBottom && f === 3) continue;
    const [n, u, v] = FACES[f];
    const nn = [n[0] * c + n[2] * s, n[1], -n[0] * s + n[2] * c];
    const i0 = B.n;
    for (const [su, sv] of QUAD) {
      const lx = (n[0] + u[0] * su + v[0] * sv) * hs[0], ly = (n[1] + u[1] * su + v[1] * sv) * hs[1], lz = (n[2] + u[2] * su + v[2] * sv) * hs[2];
      const p = [cx + lx * c + lz * s, cy + ly, cz - lx * s + lz * c];
      B.vert(p, nn, uv, fn ? paint(p, nn) : paint);
    }
    B.tri(i0, i0 + 1, i0 + 2); B.tri(i0, i0 + 2, i0 + 3);
  }
}
/** Box with a full transform M (rotation + translation, uniform scale). */
function boxM(B, M, w, h, d, paint, uv = UV0) {
  const hs = [w / 2, h / 2, d / 2], fn = typeof paint === 'function';
  for (const [n, u, v] of FACES) {
    const nn = V.norm([M[0] * n[0] + M[4] * n[1] + M[8] * n[2], M[1] * n[0] + M[5] * n[1] + M[9] * n[2], M[2] * n[0] + M[6] * n[1] + M[10] * n[2]]);
    const i0 = B.n;
    for (const [su, sv] of QUAD) {
      const p = M4.transformPoint(M, [(n[0] + u[0] * su + v[0] * sv) * hs[0], (n[1] + u[1] * su + v[1] * sv) * hs[1], (n[2] + u[2] * su + v[2] * sv) * hs[2]]);
      B.vert(p, nn, uv, fn ? paint(p, nn) : paint);
    }
    B.tri(i0, i0 + 1, i0 + 2); B.tri(i0, i0 + 2, i0 + 3);
  }
}
/** Box spanning two corners (axis aligned). */
const boxA = (B, x0, y0, z0, x1, y1, z1, paint, uv) => box(B, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0), 0, paint, uv);

/** Square-section bar along a polyline (rails, cables, antennas): 4 verts per point. */
function bar(B, pts, r, tint, sides = 4) {
  const n = pts.length;
  if (n < 2) return;
  const b0 = B.n;
  for (let i = 0; i < n; i++) {
    const t = V.norm(V.sub(pts[Math.min(n - 1, i + 1)], pts[Math.max(0, i - 1)]));
    const s = V.norm(V.cross(t, Math.abs(t[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])), u = V.cross(s, t);
    for (let k = 0; k < sides; k++) {
      const a = (k / sides) * Math.PI * 2 + Math.PI / sides, d = V.add(V.scale(s, Math.cos(a)), V.scale(u, Math.sin(a)));
      B.vert(V.add(pts[i], V.scale(d, r)), d, UV0, tint);
    }
  }
  for (let i = 0; i < n - 1; i++) for (let k = 0; k < sides; k++) {
    const a = b0 + i * sides + k, b = b0 + i * sides + ((k + 1) % sides), c = a + sides, d = b + sides;
    B.tri(a, c, d); B.tri(a, d, b);
  }
}
/** Hanging cable between two points (catenary-like sag). */
function cable(B, a, b, sag, r, tint, n = 10) {
  const pts = [];
  for (let i = 0; i <= n; i++) { const u = i / n; pts.push([a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u - sag * 4 * u * (1 - u), a[2] + (b[2] - a[2]) * u]); }
  bar(B, pts, r, tint);
}
// cached lathe meshes (cylinders, dishes, tanks)
const latheCache = new Map();
function lathed(key, profile, seg) {
  let m = latheCache.get(key);
  if (!m) { m = E.lathe(profile, { segments: seg }); latheCache.set(key, m); }
  return m;
}
const cylMesh = (seg = 12) => lathed('cyl' + seg, [[0, 0], [1, 0], [1, 0], [1, 1], [1, 1], [0, 1]], seg);
/** Upright cylinder of radius r from y0 to y0 + h. */
function cyl(B, x, y0, z, r, h, paint, seg = 12, uv) {
  B.add(cylMesh(seg), M4.trs([x, y0, z], [0, 0, 0], [r, h, r]), paint, uv);
}
const SPHERE1 = E.icosphere({ radius: 1, detail: 1 });
const SPHERE2 = E.icosphere({ radius: 1, detail: 2 });

// ───────────────────────────── glow geometry (custom pipeline) ─────────────────────────────
// Glow vertices carry: normal = (id, mode * 16 + style, param), uv = local pattern coordinates, colour = linear emission.
//   mode 0 window   param = lit probability          uv 0..1
//   mode 1 office   param = lit probability          uv.x in sections, uv.y 0..1
//   mode 2 sign     style 0 glyphs on dark, 1 dark glyphs on light box, 2 abstract billboard, 3 vending front,
//                   4 LED chase strip, 5 video screen; param = scroll speed (+ along v, - along u); uv in glyph cells
//   mode 3 lamp     style 0 steady, 1 aviation blink, 2 crossing beacon, 3 fluorescent; param = phase
//   mode 4 holo     (transparent additive pipeline) style 0 data column, 1 screen, 2 price tag; uv 0..1
const GM = { window: 0, office: 1, sign: 2, lamp: 3, holo: 4 };
class GlowBatch extends Batch {
  constructor() { super(); this.id = 1; }
  /** Quad centred at c spanning w along ux and h along uy. Returns the id. */
  quad(c, ux, uy, w, h, mode, style, prm, rgb, uw = 1, vh = 1, id = this.id++) {
    const nrm = [id, mode * 16 + style, prm], i0 = this.n;
    for (const [su, sv] of QUAD) {
      const p = [c[0] + (ux[0] * su * w + uy[0] * sv * h) / 2, c[1] + (ux[1] * su * w + uy[1] * sv * h) / 2, c[2] + (ux[2] * su * w + uy[2] * sv * h) / 2];
      this.vert(p, nrm, [(su + 1) / 2 * uw, (sv + 1) / 2 * vh], rgb);
    }
    this.tri(i0, i0 + 1, i0 + 2); this.tri(i0, i0 + 2, i0 + 3);
    return id;
  }
}
const emit = (hex, k) => mul3(col(hex), k);

// ───────────────────────────── surface painters ─────────────────────────────
const NZ = E.makeNoise(9090);
/** Facade paint: base colour with fine speckle, soft blotches, rain streaks under ledges and grime near the foot. */
function wallPaint(base, o = {}) {
  const streak = o.streak ?? 0.5, foot = o.foot ?? G, v = o.vary ?? 1;
  return (p, n) => {
    const [x, y, z] = p;
    const vert = 1 - Math.abs(n[1]);
    const speck = 1 + 0.05 * v * NZ.value3(x * 95, y * 95, z * 95) + 0.06 * v * NZ.value3(x * 21 + 4, y * 21, z * 21);
    const st = 1 - streak * 0.14 * sm(0.25, 0.85, NZ.value2((x + z) * 60, y * 3.2)) * vert;
    const blot = 1 - 0.1 * v * sm(0.1, 0.6, NZ.fbm3(x * 7, y * 7, z * 7, { octaves: 2 }));
    const grime = 1 - 0.22 * sm(0.05, 0.0, y - foot);
    const up = n[1] < -0.5 ? 0.7 : 1;
    return mul3(base, speck * st * blot * grime * up);
  };
}
/** Plain tint with a tiny random variation. */
const tintVar = (R, base, v = 0.08) => mul3(base, 1 - v + 2 * v * R());

// ───────────────────────────── ground ─────────────────────────────
function buildGrid() {
  const { slab, n } = D;
  const hw = slab.width / 2, hd = slab.depth / 2, r = slab.radius;
  const dx = slab.width / n, dz = slab.depth / n;
  const gx = [], gz = [];
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) { const [x, z] = rrProject(-hw + i * dx, -hd + j * dz, hw, hd, r); gx.push(x); gz.push(z); }
  const ring = [];
  for (let i = 0; i <= n; i++) ring.push(i);
  for (let j = 1; j <= n; j++) ring.push(j * (n + 1) + n);
  for (let i = n - 1; i >= 0; i--) ring.push(n * (n + 1) + i);
  for (let j = n - 1; j >= 1; j--) ring.push(j * (n + 1));
  return { n, hw, hd, r, dx, gx, gz, ring };
}

/** Flat block top: wet asphalt in the street (puddles, patches, tyre tracks), concrete paving elsewhere; clean cut sides + cap. */
function terrainPaint(seed) {
  const nn = E.makeNoise(seed + 3);
  const asph = col('#25272C'), pave = col('#4C4C50');
  const inStreet = (z) => sm(STREET.z0 - 0.004, STREET.z0 + 0.004, z) * sm(STREET.z1 + 0.004, STREET.z1 - 0.004, z);
  const paint = (x, z) => {
    const v1 = nn.value2(x * 40, z * 40), v2 = nn.fbm2(x * 6 + 9, z * 6, { octaves: 3 });
    const patch = nn.value2(Math.floor(x * 11) + 0.5, Math.floor(z * 16) + 0.5) > 0.7 ? 0.85 : 1;
    let track = 1;
    for (const [lz] of LANES) track += 0.08 * (sm(0.012, 0.0, Math.abs(z - lz - 0.011)) + sm(0.012, 0.0, Math.abs(z - lz + 0.011)));
    const puddle = sm(0.35, 0.55, nn.fbm2(x * 9 + 3, z * 9 - 2, { octaves: 2 }));
    let road = mul3(asph, (0.9 + 0.16 * cl(0.5 + v2)) * patch / track * (1 - 0.35 * puddle) * (1 + 0.08 * v1));
    const lot = mul3(pave, 0.92 + 0.12 * cl(0.5 + v2) + 0.05 * v1);
    return mix3(lot, road, inStreet(z));
  };
  return paint;
}
function buildTerrain(seed) {
  const grid = buildGrid(), nn = E.makeNoise(seed + 3);
  const { gx, gz, n, hw, hd, r } = grid;
  const cut = col('#2A2B30');
  const paint = terrainPaint(seed);
  const TP = [], TN = [], TU = [], TC = [];
  for (let k = 0; k < gx.length; k++) {
    const x = gx[k], z = gz[k];
    TP.push(x, G, z); TN.push(0, 1, 0); TU.push(0, 0); TC.push(...paint(x, z));
  }
  const TI = [];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const q = j * (n + 1) + i; TI.push(q, q + 1, q + n + 2, q, q + n + 2, q + n + 1); }
  orient(TP, TI, () => [0, 1, 0]);
  const terrain = rawMesh(TP, TN, TU, TC, TI);
  // clean cut sides, slightly darker toward the bottom, plus a bottom cap
  const ring = grid.ring, RN = ring.length, ROWS = 6;
  const SP = [], SN = [], SU = [], SC = [], SI = [];
  for (let k = 0; k < RN; k++) {
    const q = ring[k], x = gx[q], z = gz[q], nr = rrNormal(x, z, hw, hd, r);
    const surf = [TC[q * 3], TC[q * 3 + 1], TC[q * 3 + 2]];
    for (let j = 0; j <= ROWS; j++) {
      const y = G * (1 - j / ROWS), g = (0.82 + 0.18 * y / G) * (1 + 0.03 * nn.value2(x * 40 + z * 31, y * 55));
      SP.push(x, y, z); SN.push(...nr); SU.push(0, 0);
      SC.push(...mix3(surf, mul3(cut, g), cl((G - y) / 0.012)));
    }
  }
  const RS = ROWS + 1;
  for (let k = 0; k < RN; k++) { const a = k * RS, b = ((k + 1) % RN) * RS; for (let j = 0; j < ROWS; j++) SI.push(a + j, a + j + 1, b + j + 1, a + j, b + j + 1, b + j); }
  orient(SP, SI, (a, b, c) => [SN[a * 3] + SN[b * 3] + SN[c * 3], 0, SN[a * 3 + 2] + SN[b * 3 + 2] + SN[c * 3 + 2]]);
  const cs = SP.length / 3, capI = [], capC = mul3(cut, 0.6);
  SP.push(0, 0, 0); SN.push(0, -1, 0); SU.push(0, 0); SC.push(...capC);
  for (let k = 0; k < RN; k++) { const q = ring[k]; SP.push(gx[q], 0, gz[q]); SN.push(0, -1, 0); SU.push(0, 0); SC.push(...capC); }
  for (let k = 0; k < RN; k++) capI.push(cs, cs + 1 + k, cs + 1 + ((k + 1) % RN));
  orient(SP, capI, () => [0, -1, 0]);
  SI.push(...capI);
  return { terrain, skirt: rawMesh(SP, SN, SU, SC, SI) };
}

// ───────────────────────────── the city ─────────────────────────────
const WIN_WARM = [['#FFC384', 0.95], ['#FFD39E', 1.0], ['#FFE4C2', 1.02], ['#FFB677', 0.85], ['#FFCFA8', 0.92], ['#FFF0DA', 1.05]];
const WIN_COOL = [['#D6E6FF', 0.95], ['#BCD4FF', 0.85], ['#EEF4FF', 1.0], ['#C4F0F0', 0.85]];
const SIGN = {   // soft emissive sign colours (sRGB) and strength
  cyan: ['#45DDF5', 2.4], magenta: ['#F04AA8', 2.3], amber: ['#FFB048', 2.4], warm: ['#FFE0B0', 2.1],
  red: ['#FF5A48', 2.2], teal: ['#4CF0C0', 2.0], violet: ['#A07CFF', 2.1], white: ['#E8F2FF', 2.2],
};
const SIGN_KEYS = ['cyan', 'magenta', 'amber', 'warm', 'cyan', 'amber', 'red', 'teal', 'violet', 'white', 'magenta', 'warm'];
const CLOTH = ['#C8473C', '#E8E2D2', '#3F6EA8', '#E2C14A', '#6A9A5A', '#D88AA0', '#F2F0EA', '#2E3440', '#8A5AA8', '#E07A3A'].map(col);

function buildCity(seed) {
  const R = rng(seed * 7 + 1);
  const B = { wall: new Batch(), metal: new Batch(), glass: new Batch(), mark: new Batch(), plant: new Batch(), cloth: new Batch(), roof: new Batch() };
  const GL = new GlowBatch(), HO = new GlowBatch();
  HO.id = 60000;
  const vents = [], anchors = {}, signs = [], refl = [];   // refl: wet-road reflection sources [x, z, rgb, length]
  const winCol = (warm = 0.7) => { const c = R() < warm ? R.pick(WIN_WARM) : R.pick(WIN_COOL); return emit(c[0], c[1] * R.r(0.7, 1.1)); };
  const signCol = (k, s = 1) => { const c = SIGN[k || R.pick(SIGN_KEYS)]; return emit(c[0], c[1] * s * R.r(0.85, 1.1)); };
  const metalT = (hex, v = 0.1) => tintVar(R, col(hex), v);
  const darkMetal = col('#24272C'), steel = col('#7C838A'), alu = col('#A9AEB3'), white = col('#D8D6CE');

  // faces of a rectangular volume: outward normal n, along-axis u (left to right seen from outside), length L, plane origin o
  const facesOf = (x0, x1, z0, z1) => {
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    return [
      { n: [0, 0, 1], u: [1, 0, 0], L: x1 - x0, o: [cx, z1], key: 'S' },
      { n: [1, 0, 0], u: [0, 0, -1], L: z1 - z0, o: [x1, cz], key: 'E' },
      { n: [0, 0, -1], u: [-1, 0, 0], L: x1 - x0, o: [cx, z0], key: 'N' },
      { n: [-1, 0, 0], u: [0, 0, 1], L: z1 - z0, o: [x0, cz], key: 'W' },
    ];
  };
  const yawOf = (n) => Math.atan2(n[0], n[2]);
  const atF = (f, a, y, c) => [f.o[0] + f.u[0] * a + f.n[0] * c, y, f.o[1] + f.u[2] * a + f.n[2] * c];
  const boxF = (Bt, f, a, y, c, w, h, d, paint) => { const p = atF(f, a, y, c); box(Bt, p[0], p[1], p[2], w, h, d, yawOf(f.n), paint); };
  const barF = (Bt, f, pts, r, tint) => bar(Bt, pts.map(([a, y, c]) => atF(f, a, y, c)), r, tint);

  // ── small props ──
  const plantBlob = (p, r, dark = 1) => {
    const g = mix3(col('#3C5A2A'), col('#5E7A34'), R()), k = R.r(0.55, 0.9) * dark;
    B.plant.add(SPHERE1, M4.trs(p, [R() * 3, R() * 3, 0], [r, r * R.r(0.8, 1.1), r]), (q) => mul3(g, k * (0.8 + 0.4 * cl((q[1] - p[1]) / r * 0.5 + 0.5))));
  };
  const tree = (x, y, z, h, r) => {
    const bark = col('#3E352E');
    bar(B.plant, [[x, y, z], [x + R.s() * 0.003, y + h * 0.6, z + R.s() * 0.003], [x + R.s() * 0.005, y + h, z + R.s() * 0.005]], 0.0022, bark);
    const n = 4 + R.i(3);
    for (let i = 0; i < n; i++) {
      const a = R() * 6.28, d = r * R.r(0.2, 0.6);
      const p = [x + Math.cos(a) * d, y + h * R.r(0.85, 1.12), z + Math.sin(a) * d], rr = r * R.r(0.45, 0.7);
      const g = mix3(col('#2F4A26'), col('#4F6E30'), R()), k = R.r(0.7, 1);
      B.plant.add(SPHERE2, M4.trs(p, [R() * 3, R() * 3, 0], [rr, rr * 0.85, rr]), (q, nn) => {
        const v = 0.75 + 0.35 * nn[1] + 0.25 * NZ.value3(q[0] * 400, q[1] * 400, q[2] * 400);
        return mul3(g, k * v);
      });
    }
  };
  const person = (x, y, z) => {
    const s = R.r(0.9, 1.08), cloth = R.pick(CLOTH), pants = R() < 0.6 ? col('#22252C') : col('#4A5060'), skin = mix3(col('#C89A7A'), col('#8E6A50'), R());
    const hair = col('#16161A'), bag = R() < 0.25;
    const m = lathed('person', [[0, 0], [0.0034, 0], [0.0036, 0.006], [0.0034, 0.0125], [0.0046, 0.0135], [0.005, 0.019], [0.0047, 0.0215], [0.0018, 0.0228], [0.0019, 0.0236], [0.0029, 0.0246], [0.003, 0.0272], [0.0017, 0.0292], [0, 0.0297]], 8);
    B.cloth.add(m, M4.trs([x, y, z], [0, R() * 6, 0], [s, s * R.r(0.95, 1.05), s]), (q) => {
      const hh = (q[1] - y) / s;
      return hh < 0.0128 ? pants : hh < 0.0228 ? cloth : hh < 0.0262 ? skin : hair;
    });
    if (bag) box(B.cloth, x + 0.004 * s, y + 0.014 * s, z, 0.002, 0.006, 0.005, 0, R.pick(CLOTH));
  };
  const acUnit = (f, a, y, scale = 1) => {
    const w = 0.016 * scale, h = 0.011 * scale, d = 0.0095 * scale;
    const t = tintVar(R, R() < 0.8 ? white : col('#B9BDB8'), 0.1);
    boxF(B.metal, f, a, y, d / 2, w, h, d, wallPaint(t, { streak: 0.3, vary: 0.6 }));
    boxF(B.metal, f, a - w * 0.15, y, d + 0.0004, h * 0.68, h * 0.68, 0.001, mul3(darkMetal, 1.2));
    if (R() < 0.3) barF(B.metal, f, [[a + w * 0.4, y - h / 2, d * 0.3], [a + w * 0.4, y - h / 2 - 0.012, d * 0.3]], 0.0005, steel);
  };
  const laundry = (f, a, y, len = 0.026) => {
    const s = R() < 0.5 ? -1 : 1;
    barF(B.metal, f, [[a, y, 0.0], [a + s * 0.004, y, len]], 0.0005, alu);
    const nc = 2 + R.i(3);
    for (let i = 0; i < nc; i++) {
      const c = len * (0.25 + 0.7 * (i + R() * 0.5) / nc), w = R.r(0.004, 0.0075), h = R.r(0.006, 0.012);
      boxF(B.cloth, f, a + s * 0.004 * c / len, y - h / 2 - 0.0006, c, 0.0008, h, w, mul3(R.pick(CLOTH), R.r(0.6, 1)));
    }
  };
  const dish = (x, y, z, r, yaw, tilt) => {
    const m = lathed('dish', [[0, 0], [0.4, 0.04], [0.75, 0.15], [1, 0.3], [0.98, 0.31], [0, 0.03]], 14);
    const M = M4.multiply(M4.trs([x, y + r * 0.9, z], [0, yaw, 0]), M4.rotX(-tilt));
    B.metal.add(m, M4.multiply(M, M4.trs([0, 0, 0], [Math.PI / 2, 0, 0], [r, r, r])), (q, n) => mul3(white, 0.85 + 0.15 * n[1]));
    bar(B.metal, [[x, y, z], [x, y + r * 0.9, z]], 0.0012, steel);
    bar(B.metal, [M4.transformPoint(M, [0, 0, 0]), M4.transformPoint(M, [0, 0, r * 0.75])], 0.0006, steel);
  };
  const antenna = (x, y, z, h) => {
    const t = mul3(steel, 0.8);
    bar(B.metal, [[x, y, z], [x, y + h, z]], 0.001, t);
    for (let k = 1; k < 4; k++) { const yy = y + h * (0.45 + k * 0.15), w = 0.012 * (1 - k * 0.2); bar(B.metal, [[x - w, yy, z], [x + w, yy, z]], 0.0006, t); }
  };
  const tank = (x, y, z, r, h) => {
    const t = tintVar(R, R.pick([col('#C9CED2'), col('#6F8CA8'), col('#D8CFBD'), col('#8A9AA2')]), 0.08);
    const legH = R.r(0.008, 0.016);
    for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) bar(B.metal, [[x + sx * r * 0.7, y, z + sz * r * 0.7], [x + sx * r * 0.7, y + legH, z + sz * r * 0.7]], 0.0012, steel);
    box(B.metal, x, y + legH, z, r * 2.1, 0.0025, r * 2.1, 0, steel);
    cyl(B.metal, x, y + legH + 0.001, z, r, h, wallPaint(t, { streak: 0.8, foot: y }), 14);
    cyl(B.metal, x, y + legH + h, z, r * 0.3, 0.004, mul3(t, 0.8), 8);
    bar(B.metal, [[x + r, y, z], [x + r, y + legH + h * 0.5, z], [x + r + 0.004, y + legH + h * 0.5, z]], 0.0008, steel);
  };
  const condenser = (x, y, z, yaw) => {
    const t = tintVar(R, col('#B8BCBA'), 0.06);
    box(B.metal, x, y + 0.008, z, 0.026, 0.016, 0.018, yaw, wallPaint(t, { vary: 0.5, foot: y }));
    for (const s of [-1, 1]) cyl(B.metal, x + Math.cos(yaw) * s * 0.0065, y + 0.016, z - Math.sin(yaw) * s * 0.0065, 0.0055, 0.0012, darkMetal, 10);
  };
  const solarRow = (x0, x1, z, y, tilt) => {
    const n = Math.max(1, Math.round((x1 - x0) / 0.028));
    const w = (x1 - x0) / n;
    for (let i = 0; i < n; i++) {
      const M = M4.multiply(M4.trs([x0 + (i + 0.5) * w, y + 0.009, z], [0, 0, 0]), M4.rotX(tilt));
      boxM(B.glass, M, w - 0.002, 0.0015, 0.024, (p) => mix3(col('#14213A'), col('#24365A'), cl(0.5 + 0.5 * Math.sin(p[0] * 900))));
      bar(B.metal, [[x0 + (i + 0.5) * w, y, z + 0.006], [x0 + (i + 0.5) * w, y + 0.012, z + 0.006]], 0.0008, steel);
    }
  };
  const lampPost = (x, z, y = G, h = 0.09, dir = [0, 0, 1], warm = true) => {
    const t = mul3(darkMetal, 1.4);
    bar(B.metal, [[x, y, z], [x, y + h, z]], 0.0018, t, 6);
    const tip = [x + dir[0] * 0.03, y + h + 0.004, z + dir[2] * 0.03];
    bar(B.metal, [[x, y + h - 0.006, z], [x + dir[0] * 0.012, y + h + 0.003, z + dir[2] * 0.012], tip], 0.0012, t);
    const yaw = Math.atan2(dir[0], dir[2]);
    box(B.metal, tip[0], tip[1] - 0.001, tip[2], 0.009, 0.003, 0.016, yaw + Math.PI / 2, t);
    GL.quad([tip[0], tip[1] - 0.0027, tip[2]], [Math.cos(yaw), 0, -Math.sin(yaw)], [Math.sin(yaw), 0, Math.cos(yaw)], 0.007, 0.014, GM.lamp, 0, 0, warm ? emit('#FFE2B8', 5) : emit('#DDEBFF', 5));
    if (y < G + 0.03) refl.push([tip[0], tip[2], warm ? col('#FFD7A0') : col('#DDEBFF'), 0.22]);
  };

  // ── rooftop: parapet, cores, tanks, condensers, dishes, antennas, solar or garden, aviation light ──
  function roof(S, x0, x1, z0, z1, yt, o = {}) {
    const tone = col(S.tone), ph = o.parapet ?? 0.013, th = 0.003;
    const pp = wallPaint(mul3(tone, 0.95), { foot: yt - 0.05 });
    boxA(B.wall, x0 - 0.001, yt, z0 - 0.001, x1 + 0.001, yt + ph, z0 + th, pp);
    boxA(B.wall, x0 - 0.001, yt, z1 - th, x1 + 0.001, yt + ph, z1 + 0.001, pp);
    boxA(B.wall, x0 - 0.001, yt, z0, x0 + th, yt + ph, z1, pp);
    boxA(B.wall, x1 - th, yt, z0, x1 + 0.001, yt + ph, z1, pp);
    const rc = col(o.roofHex || '#55575A');
    boxA(B.roof, x0 + th, yt, z0 + th, x1 - th, yt + 0.0025, z1 - th, (p) => mul3(rc, 0.85 + 0.25 * NZ.value2(p[0] * 60, p[2] * 60)));
    const y = yt + 0.0025, used = o.exclude ? o.exclude.map((e) => e.slice()) : [];
    const free = (cx, cz, hw, hd) => {
      if (cx - hw < x0 + 0.006 || cx + hw > x1 - 0.006 || cz - hd < z0 + 0.006 || cz + hd > z1 - 0.006) return false;
      for (const u of used) if (Math.abs(cx - u[0]) < hw + u[2] + 0.004 && Math.abs(cz - u[1]) < hd + u[3] + 0.004) return false;
      used.push([cx, cz, hw, hd]);
      return true;
    };
    const tryPlace = (hw, hd, fn, tries = 14) => {
      for (let i = 0; i < tries; i++) { const cx = R.r(x0, x1), cz = R.r(z0, z1); if (free(cx, cz, hw, hd)) { fn(cx, cz); return [cx, cz]; } }
      return null;
    };
    let top = y;
    // stair / lift core with a door and a lamp
    if (o.core !== false) {
      const cw = Math.min(R.r(0.06, 0.11), (x1 - x0) * 0.45), cd = Math.min(R.r(0.05, 0.08), (z1 - z0) * 0.45), ch = R.r(0.035, 0.06);
      tryPlace(cw / 2, cd / 2, (cx, cz) => {
        box(B.wall, cx, y + ch / 2, cz, cw, ch, cd, 0, wallPaint(mul3(tone, 0.9), { foot: y }));
        box(B.wall, cx, y + ch + 0.002, cz, cw + 0.004, 0.004, cd + 0.004, 0, mul3(tone, 0.7));
        box(B.metal, cx + cw * 0.2, y + 0.011, cz + cd / 2 + 0.0006, 0.009, 0.022, 0.001, 0, mul3(darkMetal, 1.5));
        GL.quad([cx + cw * 0.2, y + 0.026, cz + cd / 2 + 0.0012], [1, 0, 0], [0, 1, 0], 0.005, 0.0025, GM.lamp, 3, R(), emit('#DDEEFF', 3));
        if (R() < 0.6) box(B.metal, cx - cw * 0.25, y + ch + 0.01, cz, 0.024, 0.016, 0.02, 0, metalT('#8C9094'));
        top = Math.max(top, y + ch + 0.02);
        if (o.antennas !== false && R() < 0.7) antenna(cx + cw * 0.35, y + ch + 0.004, cz - cd * 0.3, R.r(0.04, 0.09));
      }, 30);
    }
    const nT = o.tanks ?? (1 + R.i(3));
    for (let i = 0; i < nT; i++) { const r = R.r(0.012, 0.02), h = R.r(0.025, 0.04); tryPlace(r * 1.2, r * 1.2, (cx, cz) => tank(cx, y, cz, r, h)); }
    const nC = o.condensers ?? (2 + R.i(5));
    for (let i = 0; i < nC; i++) tryPlace(0.015, 0.011, (cx, cz) => condenser(cx, y, cz, 0));
    const nD = o.dishes ?? R.i(3);
    for (let i = 0; i < nD; i++) tryPlace(0.012, 0.012, (cx, cz) => dish(cx, y, cz, R.r(0.007, 0.013), R.r(2.2, 3.8), R.r(0.5, 0.9)));
    if (o.solar) {
      for (let z = z0 + 0.03; z < z1 - 0.03; z += 0.034) {
        if (!free((x0 + x1) / 2, z, (x1 - x0) * 0.3, 0.013)) continue;
        solarRow(x0 + (x1 - x0) * 0.2, x1 - (x1 - x0) * 0.2, z, y, -0.45);
      }
    }
    if (o.garden) {
      for (let i = 0; i < 6; i++) tryPlace(0.022, 0.012, (cx, cz) => {
        box(B.wall, cx, y + 0.005, cz, 0.044, 0.01, 0.024, 0, mul3(col('#6A625A'), R.r(0.8, 1)));
        for (let k = 0; k < 4; k++) plantBlob([cx + R.s() * 0.016, y + 0.011, cz + R.s() * 0.007], R.r(0.004, 0.007));
        if (R() < 0.4) tree(cx, y + 0.01, cz, R.r(0.018, 0.03), 0.012);
      });
    }
    if (o.shack) {
      const sw = R.r(0.05, 0.08), sd = R.r(0.04, 0.06), sh = R.r(0.03, 0.04);
      tryPlace(sw / 2, sd / 2, (cx, cz) => {
        box(B.wall, cx, y + sh / 2, cz, sw, sh, sd, 0, wallPaint(tintVar(R, col('#8F8A80')), { foot: y }));
        const M = M4.multiply(M4.trs([cx, y + sh + 0.004, cz], [0, 0, 0]), M4.rotX(0.12));
        boxM(B.metal, M, sw + 0.01, 0.002, sd + 0.012, (p) => mul3(col('#6E7478'), 0.8 + 0.3 * (0.5 + 0.5 * Math.sin(p[0] * 700))));
        GL.quad([cx - sw * 0.2, y + sh * 0.55, cz + sd / 2 + 0.0008], [1, 0, 0], [0, 1, 0], sw * 0.3, sh * 0.4, GM.window, 0, 0.8, winCol(0.9));
      }, 30);
    }
    if (o.billboard) {
      const bw = Math.min(0.16, (x1 - x0) * 0.8), bh = 0.06;
      const cx = (x0 + x1) / 2, cz = z1 - 0.02;
      for (const s of [-1, 1]) bar(B.metal, [[cx + s * bw * 0.35, y, cz], [cx + s * bw * 0.35, y + 0.03 + bh, cz]], 0.0016, darkMetal);
      box(B.metal, cx, y + 0.03 + bh / 2, cz, bw + 0.006, bh + 0.006, 0.005, 0, darkMetal);
      GL.quad([cx, y + 0.03 + bh / 2, cz + 0.0028], [1, 0, 0], [0, 1, 0], bw, bh, GM.sign, o.billboard === 'screen' ? 5 : 2, 0, signCol(o.bbCol), 1, 1);
      top = Math.max(top, y + 0.03 + bh);
    }
    // a few rooftop exhaust fans give steam
    if (o.vent) tryPlace(0.008, 0.008, (cx, cz) => { cyl(B.metal, cx, y, cz, 0.006, 0.012, steel, 10); vents.push([cx, y + 0.013, cz, o.vent]); });
    // aviation warning light on the highest spot
    if (o.beacon !== false) {
      const bx = x1 - 0.012, bz = z0 + 0.012, by = Math.max(top, yt + ph) + 0.006;
      bar(B.metal, [[bx, yt + ph, bz], [bx, by, bz]], 0.0009, steel);
      GL.quad([bx, by + 0.002, bz], [1, 0, 0], [0, 1, 0], 0.004, 0.004, GM.lamp, 1, R(), emit('#FF3020', 10));
      GL.quad([bx, by + 0.002, bz], [0, 0, 1], [0, 1, 0], 0.004, 0.004, GM.lamp, 1, R(), emit('#FF3020', 10));
    }
    return top;
  }

  // ── residential slab: recessed windows between piers, spandrels and floor bands, bay features per column ──
  function resiTower(S) {
    const { x0, x1, z0, z1, yb, floors, fh } = S;
    const W = x1 - x0, Dp = z1 - z0, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, H = floors * fh, yt = yb + H;
    const ins = S.ins ?? 0.0065, pw = 0.0055, slT = 0.0042, slP = 0.0026, spH = fh * 0.3;
    const tone = col(S.tone), toneD = mul3(tone, 0.42);
    const wpt = wallPaint(tone, { foot: yb }), wpd = wallPaint(toneD, { foot: yb }), wps = wallPaint(mul3(tone, 0.88), { foot: yb, streak: 0.9 });
    box(B.wall, cx, yb + H / 2, cz, W - 2 * ins, H, Dp - 2 * ins, 0, wpd, UV0, true);
    for (let k = 0; k <= floors; k++) box(B.wall, cx, yb + k * fh, cz, W + 2 * slP, slT, Dp + 2 * slP, 0, wps, UV0, k > 0);
    for (const f of facesOf(x0, x1, z0, z1)) {
      if (S.skip && S.skip.includes(f.key)) continue;
      const yaw = yawOf(f.n);
      const nb = Math.max(2, Math.round(f.L / S.bay)), b = f.L / nb;
      for (let i = 0; i <= nb; i++) {
        const edge = i === 0 || i === nb, w = edge ? pw * 1.5 : pw;
        const a = Math.max(-f.L / 2 + w / 2, Math.min(f.L / 2 - w / 2, -f.L / 2 + i * b));
        const p = atF(f, a, yb + H / 2, -ins / 2);
        box(B.wall, p[0], p[1], p[2], w, H, ins, yaw, wpt, UV0, true);
      }
      // column types keep balconies / cages / AC units stacked in vertical lines, as real slabs do
      const types = [];
      for (let i = 0; i < nb; i++) { const r = R(); types.push(r < S.mix[0] ? 'ac' : r < S.mix[0] + S.mix[1] ? 'cage' : r < S.mix[0] + S.mix[1] + S.mix[2] ? 'bal' : 'plain'); }
      const pipes = new Set([1 + R.i(Math.max(1, nb - 1)), R() < 0.6 ? 1 + R.i(Math.max(1, nb - 1)) : -1]);
      for (let k = 0; k < floors; k++) {
        const yf = yb + k * fh;
        const shop = S.shopFace === f.key && k === 0;
        if (!shop) {
          const sp = atF(f, 0, yf + slT / 2 + spH / 2, -(ins + 0.0006) / 2);
          box(B.wall, sp[0], sp[1], sp[2], f.L - 0.002, spH, ins - 0.0006, yaw, wps, UV0, true);
        }
        const wy0 = yf + slT / 2 + spH, wy1 = yf + fh - slT / 2, wh = wy1 - wy0, wyc = (wy0 + wy1) / 2;
        for (let i = 0; i < nb; i++) {
          const ac = -f.L / 2 + (i + 0.5) * b, ww = b - pw;
          if (shop) { shopFront(f, ac, ww, yf, fh, slT); continue; }
          const lit = S.lit * (0.7 + 0.6 * R()) * (k < 2 ? 0.8 : 1);
          GL.quad(atF(f, ac, wyc, -ins + 0.0007), f.u, [0, 1, 0], ww, wh, GM.window, 0, lit, winCol(S.warm));
          const t = types[i];
          if (t === 'ac') {
            if (R() < 0.8) acUnit(f, ac + R.s() * ww * 0.2, yf + slT / 2 + spH * 0.5);
            if (R() < 0.1) laundry(f, ac + R.s() * ww * 0.3, wy0 + 0.002);
          } else if (t === 'cage' && R() < 0.88) cage(f, ac, ww, yf, fh, slT, S.cageT);
          else if (t === 'bal') balcony(f, ac, ww, yf, slT, S);
          else if (t === 'plain') {
            if (R() < 0.3) grille(f, ac, ww, wy0, wy1);
            if (R() < 0.12) laundry(f, ac + R.s() * ww * 0.3, wy0 + 0.002);
            if (R() < 0.08) plantBlob(atF(f, ac, wy0 + 0.003, 0.004), 0.004);
            if (R() < 0.35 && k > 0) acUnit(f, ac + (R() < 0.5 ? -1 : 1) * ww * 0.25, yf + slT / 2 + spH * 0.5, 0.9);
          }
        }
      }
      // drain pipes and a conduit along the piers
      for (const pi of pipes) {
        if (pi < 0) continue;
        const a = -f.L / 2 + pi * b + pw * 0.9;
        barF(B.metal, f, [[a, yb, 0.0025], [a, yt, 0.0025]], 0.0019, metalT('#8C8F8E'));
        for (let k = 1; k < floors; k += 3) boxF(B.metal, f, a, yb + k * fh, 0.0015, 0.006, 0.002, 0.004, steel);
      }
      if (R() < 0.5) {
        const a = -f.L / 2 + R.i(nb) * b;
        barF(B.metal, f, [[a - 0.0025, yb, 0.0016], [a - 0.0025, yt - fh * R.i(4), 0.0016]], 0.0009, mul3(darkMetal, 1.3));
      }
    }
    const top = roof(S, x0 - slP, x1 + slP, z0 - slP, z1 + slP, yt + slT / 2, S.roof || {});
    return { top, yt };
  }
  function cage(f, ac, ww, yf, fh, slT, tintHex) {
    const y0 = yf + slT / 2, y1 = yf + fh - slT / 2, dp = 0.013;
    const t = tintVar(R, col(tintHex || R.pick(['#B9BDB8', '#C8C4B4', '#8E9A92', '#A0A8B0', '#C9B8A0'])), 0.08);
    boxF(B.metal, f, ac, y0 + 0.0012, dp / 2, ww + 0.002, 0.0024, dp, t);
    boxF(B.metal, f, ac, y1 + 0.0008, dp / 2 + 0.0015, ww + 0.004, 0.0014, dp + 0.003, mul3(col('#6E7478'), R.r(0.8, 1.1)));
    const ph = (y1 - y0) * R.r(0.3, 0.45);
    boxF(B.metal, f, ac, y0 + 0.0024 + ph / 2, dp, ww, ph, 0.0012, mul3(t, 0.92));
    const nbv = Math.max(3, Math.round(ww / 0.0055));
    for (let j = 0; j <= nbv; j++) { const a = ac - ww / 2 + j * ww / nbv; barF(B.metal, f, [[a, y0 + ph, dp], [a, y1, dp]], 0.00055, t); }
    barF(B.metal, f, [[ac - ww / 2, y1 - 0.002, dp], [ac + ww / 2, y1 - 0.002, dp]], 0.0007, t);
    for (const s of [-1, 1]) boxF(B.metal, f, ac + s * ww / 2, (y0 + y1) / 2, dp / 2, 0.0012, y1 - y0, dp, mul3(t, 0.9));
    if (R() < 0.45) boxF(B.cloth, f, ac + R.s() * ww * 0.25, y0 + 0.012, dp * 0.55, 0.006, 0.01, 0.0008, R.pick(CLOTH));
    if (R() < 0.3) plantBlob(atF(f, ac + R.s() * ww * 0.3, y0 + ph + 0.003, dp * 0.7), 0.0045);
  }
  function balcony(f, ac, ww, yf, slT, S) {
    const y0 = yf + slT / 2, dp = 0.015;
    const tone = col(S.tone);
    boxF(B.wall, f, ac, y0 - 0.0005, dp / 2, ww + 0.005, 0.003, dp, mul3(tone, 0.85));
    if (S.glassRail) {
      boxF(B.glass, f, ac, y0 + 0.007, dp - 0.0008, ww + 0.004, 0.012, 0.001, col('#3A4A58'));
      barF(B.metal, f, [[ac - ww / 2 - 0.002, y0 + 0.0135, dp], [ac + ww / 2 + 0.002, y0 + 0.0135, dp]], 0.0007, alu);
    } else {
      boxF(B.wall, f, ac, y0 + 0.0065, dp - 0.0008, ww + 0.005, 0.011, 0.0016, wallPaint(mul3(tone, 1.04), { streak: 1 }));
    }
    for (const s of [-1, 1]) boxF(B.wall, f, ac + s * (ww / 2 + 0.0018), y0 + 0.0065, dp / 2, 0.0014, 0.011, dp, mul3(tone, 0.95));
    const r = R();
    if (r < 0.3) plantBlob(atF(f, ac + R.s() * ww * 0.3, y0 + 0.006, dp * 0.6), 0.005);
    else if (r < 0.55) for (let i = 0; i < 3; i++) boxF(B.cloth, f, ac - ww * 0.3 + i * ww * 0.3, y0 + 0.012, dp * 0.6, 0.0007, 0.008, R.r(0.004, 0.007), R.pick(CLOTH));
    else if (r < 0.65) box(B.metal, ...atF(f, ac + ww * 0.3, y0 + 0.005, dp * 0.4), 0.008, 0.008, 0.006, yawOf(f.n), white);
  }
  function grille(f, ac, ww, wy0, wy1) {
    const t = tintVar(R, R() < 0.5 ? col('#9EA4A6') : col('#6E7A72'));
    const n = Math.max(3, Math.round(ww / 0.006));
    for (let j = 1; j < n; j++) { const a = ac - ww / 2 + j * ww / n; barF(B.metal, f, [[a, wy0, 0.0025], [a, wy1, 0.0025]], 0.0005, t); }
    barF(B.metal, f, [[ac - ww / 2, (wy0 + wy1) / 2, 0.0025], [ac + ww / 2, (wy0 + wy1) / 2, 0.0025]], 0.0005, t);
    boxF(B.metal, f, ac, wy0 + 0.0008, 0.003, ww + 0.002, 0.0016, 0.006, t);
  }

  // ── shop front: recessed lit interior, mullions or a shutter, awning, a glyph sign board ──
  function shopFront(f, ac, ww, yf, fh, slT, o = {}) {
    const y0 = yf + slT / 2, y1 = yf + fh - slT / 2, hh = y1 - y0;
    const signH = Math.min(0.016, hh * 0.28), glassH = hh - signH - 0.002;
    const rec = o.rec ?? 0.0058;
    boxF(B.wall, f, ac, y0 + glassH / 2, -rec - 0.0005, ww, glassH, 0.001, mul3(darkMetal, 1.2));
    const closed = R() < (o.closed ?? 0.16);
    if (closed) {
      boxF(B.metal, f, ac, y0 + glassH / 2, -0.0015, ww, glassH, 0.002, (p) => mul3(steel, 0.65 + 0.2 * (0.5 + 0.5 * Math.sin(p[1] * 1800))));
    } else {
      GL.quad(atF(f, ac, y0 + glassH / 2, -rec + 0.0004), f.u, [0, 1, 0], ww, glassH, GM.window, 1, 0.97, winCol(0.65));
      const nm = Math.max(1, Math.round(ww / 0.04));
      for (let j = 0; j <= nm; j++) barF(B.metal, f, [[ac - ww / 2 + j * ww / nm, y0, -0.0012], [ac - ww / 2 + j * ww / nm, y0 + glassH, -0.0012]], 0.0007, mul3(darkMetal, 1.6));
      barF(B.metal, f, [[ac - ww / 2, y0 + glassH * 0.82, -0.0012], [ac + ww / 2, y0 + glassH * 0.82, -0.0012]], 0.0006, mul3(darkMetal, 1.6));
    }
    // sign board with glyphs
    const sy = y0 + glassH + 0.001 + signH / 2;
    boxF(B.metal, f, ac, sy, 0.002, ww - 0.002, signH, 0.004, darkMetal);
    const cells = Math.max(1, Math.round((ww - 0.008) / (signH * 0.8)));
    const id = GL.quad(atF(f, ac, sy, 0.0042), f.u, [0, 1, 0], ww - 0.008, signH - 0.004, GM.sign, R() < 0.55 ? 0 : 1, R() < 0.2 ? -R.r(0.3, 0.8) : 0, signCol(), cells, 1);
    signs.push(id);
    // awning
    if (!closed && R() < (o.awning ?? 0.55)) {
      const M = M4.multiply(M4.trs(atF(f, ac, y0 + glassH - 0.001, 0.011), [0, yawOf(f.n), 0]), M4.rotX(0.38));
      const ct = R.pick(CLOTH);
      boxM(B.cloth, M, ww - 0.004, 0.0012, 0.022, (p) => mul3(ct, 0.55 + 0.15 * (0.5 + 0.5 * Math.sign(Math.sin((p[0] + p[2]) * 520)))));
    }
    // clutter on the pavement in front
    if (o.clutter !== false && R() < 0.45) {
      const t = R();
      if (t < 0.4) boxF(B.cloth, f, ac + R.s() * ww * 0.3, y0 + 0.004, 0.012, 0.01, 0.008, 0.007, mul3(col('#8A6A44'), R.r(0.7, 1.1)));
      else if (t < 0.7) plantBlob(atF(f, ac + R.s() * ww * 0.35, y0 + 0.006, 0.01), 0.006);
      else boxF(B.metal, f, ac + ww * 0.3, y0 + 0.006, 0.01, 0.002, 0.012, 0.008, mul3(white, 0.8));
    }
  }

  // ── vertical blade sign projecting from a facade, glyph faces both sides ──
  function bladeSign(f, a, y0, y1, pd, key, style) {
    const yc = (y0 + y1) / 2, h = y1 - y0;
    boxF(B.metal, f, a, yc, pd / 2 + 0.003, 0.0045, h, pd, darkMetal);
    for (const yy of [y0 + h * 0.15, y1 - h * 0.15]) barF(B.metal, f, [[a, yy, 0], [a, yy, 0.004]], 0.0012, steel);
    const rows = Math.max(1, Math.round((h - 0.006) / (pd - 0.006)));
    const c = signCol(key), st = style ?? (R() < 0.7 ? 0 : 1), sp = R() < 0.3 ? R.r(0.15, 0.4) : 0;
    let id = 0;
    for (const s of [-1, 1]) {
      const p = atF(f, a + s * 0.00235, yc, pd / 2 + 0.003);
      const ux = f.n.slice();
      id = GL.quad(p, [ux[0] * -s, 0, ux[2] * -s], [0, 1, 0], pd - 0.005, h - 0.005, GM.sign, st, sp, c, 1, rows, id || undefined);
    }
    signs.push(id);
    return c;
  }
  // ── horizontal glyph board / screen fixed flat on a facade ──
  function wallSign(f, a, yc, w, h, style, key, scroll = 0) {
    boxF(B.metal, f, a, yc, 0.0025, w + 0.004, h + 0.004, 0.005, darkMetal);
    const id = GL.quad(atF(f, a, yc, 0.0052), f.u, [0, 1, 0], w, h, GM.sign, style, scroll, signCol(key), style >= 2 ? 1 : Math.max(1, Math.round(w / h)), 1);
    signs.push(id);
  }

  // ── office tower: dark curtain wall, office floors glowing in sections, mullions, spandrel bands, a lit crown ──
  function officeTower(S) {
    const { x0, x1, z0, z1, yb, floors, fh } = S;
    const W = x1 - x0, Dp = z1 - z0, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, H = floors * fh, yt = yb + H;
    const ins = 0.004, frame = tintVar(R, col(S.frame), 0.03), band = col(S.band);
    box(B.glass, cx, yb + H / 2, cz, W - 2 * ins, H, Dp - 2 * ins, 0, col(S.glass), UV0, true);
    const spH = fh * 0.26;
    for (let k = 0; k <= floors; k++) box(B.metal, cx, yb + k * fh + spH / 2 - 0.001, cz, W + 0.002, spH, Dp + 0.002, 0, (p) => mul3(band, 0.9 + 0.15 * NZ.value3(p[0] * 50, p[1] * 50, p[2] * 50)), UV0, k > 0);
    for (const f of facesOf(x0, x1, z0, z1)) {
      const yaw = yawOf(f.n);
      for (let k = 0; k < floors; k++) {
        const yf = yb + k * fh, y0 = yf + spH, y1 = yf + fh;
        GL.quad(atF(f, 0, (y0 + y1) / 2, -ins + 0.0006), f.u, [0, 1, 0], f.L - 0.002, y1 - y0, GM.office, 0, S.lit * (k > floors - 3 ? 0.5 : 1), winCol(S.warm), f.L / 0.026, 1);
      }
      const nm = Math.round(f.L / 0.013);
      for (let j = 0; j <= nm; j++) {
        const a = -f.L / 2 + j * f.L / nm, w = j % 4 === 0 ? 0.0024 : 0.0013;
        const p = atF(f, Math.max(-f.L / 2 + w / 2, Math.min(f.L / 2 - w / 2, a)), yb + H / 2, 0.0003);
        box(B.metal, p[0], p[1], p[2], w, H, j % 4 === 0 ? 0.0045 : 0.0026, yaw, frame, UV0, true);
      }
      if (S.ledSeam && f.key === 'S') GL.quad(atF(f, S.ledSeam, yb + H / 2, 0.0028), f.u, [0, 1, 0], 0.0018, H, GM.sign, 4, 0.6, signCol('cyan', 0.9), 1, H / 0.03);
    }
    return yt;
  }
  function crown(S, x0, x1, z0, z1, yt) {
    const frame = col(S.frame);
    box(B.metal, (x0 + x1) / 2, yt + 0.004, (z0 + z1) / 2, x1 - x0 + 0.004, 0.008, z1 - z0 + 0.004, 0, mul3(frame, 0.8));
    const h = 0.07, y = yt + 0.008;
    // open frame screen around the plant floor, LED edge lines
    for (const f of facesOf(x0, x1, z0, z1)) {
      const n = Math.round(f.L / 0.012);
      for (let j = 0; j <= n; j++) { const a = -f.L / 2 + j * f.L / n; barF(B.metal, f, [[a, y, -0.001], [a, y + h, -0.001]], 0.0009, frame); }
      GL.quad(atF(f, 0, y + h + 0.002, 0.0003), f.u, [0, 1, 0], f.L, 0.0028, GM.lamp, 0, 0, emit('#CFE8FF', 5));
      GL.quad(atF(f, 0, yt - 0.002, 0.0015), f.u, [0, 1, 0], f.L, 0.002, GM.sign, 4, 0.25, emit('#7FE8FF', 3), f.L / 0.02, 1);
    }
    box(B.metal, (x0 + x1) / 2, y + h * 0.4, (z0 + z1) / 2, x1 - x0 - 0.03, h * 0.8, z1 - z0 - 0.03, 0, mul3(darkMetal, 1.3));
    // cooling tower with steam, a mast with a beacon
    const cx = x0 + (x1 - x0) * 0.3, cz = z0 + (z1 - z0) * 0.35;
    cyl(B.metal, cx, y + h * 0.8, cz, 0.022, 0.02, metalT('#8A9096'), 16);
    vents.push([cx, y + h * 0.8 + 0.022, cz, 1.3]);
    const mx = x0 + (x1 - x0) * 0.7, mz = (z0 + z1) / 2;
    bar(B.metal, [[mx, y + h * 0.8, mz], [mx, y + h + 0.16, mz]], 0.0022, steel, 6);
    for (let k = 0; k < 5; k++) bar(B.metal, [[mx - 0.006, y + h + 0.02 + k * 0.025, mz], [mx + 0.006, y + h + 0.02 + k * 0.025, mz]], 0.0007, steel);
    GL.quad([mx, y + h + 0.163, mz], [1, 0, 0], [0, 1, 0], 0.005, 0.005, GM.lamp, 1, 0.3, emit('#FF3424', 12));
    GL.quad([mx, y + h + 0.163, mz], [0, 0, 1], [0, 1, 0], 0.005, 0.005, GM.lamp, 1, 0.3, emit('#FF3424', 12));
    return y + h + 0.165;
  }

  // ── skybridge: enclosed glazed tube between two towers, lit inside ──
  function skybridge(xa, xb, y, zc, w = 0.05, h = 0.03) {
    const L = xb - xa, cx = (xa + xb) / 2;
    box(B.wall, cx, y - 0.003, zc, L, 0.006, w + 0.004, 0, mul3(col('#6A6E74'), 0.9));
    box(B.metal, cx, y + h + 0.002, zc, L, 0.004, w + 0.006, 0, mul3(darkMetal, 1.3));
    for (const s of [-1, 1]) {
      const n = [0, 0, s];
      GL.quad([cx, y + h / 2, zc + s * w / 2], [s, 0, 0], [0, 1, 0], L, h, GM.office, 0, 0.92, emit('#E4EEFF', 1.6), L / 0.03, 1);
      const nr = Math.round(L / 0.012);
      for (let j = 0; j <= nr; j++) bar(B.metal, [[xa + j * L / nr, y, zc + s * (w / 2 + 0.001)], [xa + j * L / nr, y + h, zc + s * (w / 2 + 0.001)]], 0.0008, alu);
      bar(B.metal, [[xa, y + h * 0.45, zc + s * (w / 2 + 0.0012)], [xb, y + h * 0.45, zc + s * (w / 2 + 0.0012)]], 0.0007, alu);
      void n;
    }
    GL.quad([cx, y - 0.0062, zc], [1, 0, 0], [0, 0, 1], L, 0.004, GM.lamp, 0, 0, emit('#9FE8FF', 3));
  }

  // ═════════════ podium: shops at street level, a market hall above, a public deck on its roof ═════════════
  const PZ0 = -0.56, PZ1 = -0.12;
  {
    const tone = col('#6C7076'), ptone = wallPaint(tone, { foot: G });
    boxA(B.wall, -1.1, G, PZ0, 1.1, YD - 0.01, PZ1 - 0.018, ptone);
    boxA(B.wall, -1.06, G, -1.06, 1.06, YD - 0.01, PZ0, ptone);
    // roof deck slab with a fascia, the deck paving drawn as tiles
    boxA(B.wall, -1.1, YD - 0.012, PZ0 - 0.0, 1.1, YD, PZ1 + 0.006, wallPaint(mul3(tone, 1.15), { foot: G }));
    boxA(B.wall, -1.06, YD - 0.012, -1.06, 1.06, YD, PZ0, wallPaint(mul3(tone, 1.1), { foot: G }));
    GL.quad([0, YD - 0.006, PZ1 + 0.0062], [1, 0, 0], [0, 1, 0], 2.2, 0.0022, GM.sign, 4, 0.35, emit('#E8F0FF', 1.3), 2.2 / 0.03, 1);
    // ground floor shops along the street (+z)
    const fS = { n: [0, 0, 1], u: [1, 0, 0], L: 2.2, o: [0, PZ1 - 0.01], key: 'S' };
    let x = -1.1 + 0.004;
    const gfH = 0.066, SW = 0.007;
    while (x < 1.09) {
      const w = Math.min(1.096 - x, R.r(0.09, 0.16));
      if (w < 0.05) break;
      shopFront(fS, x + w / 2, w - 0.01, G + SW, gfH - SW, 0.002, { closed: 0.12, rec: 0.0075 });
      boxF(B.wall, fS, x, G + gfH / 2, 0.0, 0.009, gfH, 0.012, wallPaint(mul3(tone, 1.2), { foot: G }));
      x += w;
    }
    // market hall floors: continuous glazing glowing warm, mullions, screens and blade signs
    const mh0 = G + gfH, mh1 = YD - 0.012, mfh = (mh1 - mh0) / 2;
    for (let k = 0; k < 2; k++) {
      const y0 = mh0 + k * mfh;
      boxA(B.wall, -1.1, y0, PZ1 - 0.01, 1.1, y0 + 0.008, PZ1 - 0.002, wallPaint(mul3(tone, 1.1), { foot: G }));
      GL.quad([0, y0 + 0.008 + (mfh - 0.008) / 2, PZ1 - 0.0094], [1, 0, 0], [0, 1, 0], 2.2, mfh - 0.008, GM.office, 0, 0.75, winCol(0.85), 2.2 / 0.03, 1);
      for (let xx = -1.1; xx <= 1.1001; xx += 0.022) bar(B.metal, [[xx, y0 + 0.008, PZ1 - 0.006], [xx, y0 + mfh, PZ1 - 0.006]], 0.0008, mul3(darkMetal, 1.5));
    }
    const fM = { n: [0, 0, 1], u: [1, 0, 0], L: 2.2, o: [0, PZ1 - 0.004], key: 'S' };
    wallSign(fM, -0.62, mh0 + mfh, 0.26, 0.072, 5, 'cyan');
    wallSign(fM, 0.74, mh0 + mfh, 0.2, 0.066, 5, 'magenta');
    for (const [a, key] of [[-0.98, 'amber'], [-0.4, 'magenta'], [-0.14, 'cyan'], [0.12, 'warm'], [0.36, 'amber'], [0.98, 'teal']]) {
      const c = bladeSign(fM, a, G + 0.074, YD - 0.022, R.r(0.024, 0.03), key);
      refl.push([a, PZ1 + 0.02, mul3(c, 1 / 2.4), 0.3]);
      if (a === -0.14) anchors.signA = [a, G + 0.1, PZ1 + 0.03, c];
    }
    // podium ends (+x / -x) and back: windows, louvres, pipes, a garage door
    for (const f of [{ n: [1, 0, 0], u: [0, 0, -1], L: PZ1 - PZ0, o: [1.1, (PZ0 + PZ1) / 2], key: 'E' }, { n: [-1, 0, 0], u: [0, 0, 1], L: PZ1 - PZ0, o: [-1.1, (PZ0 + PZ1) / 2], key: 'W' },
      { n: [1, 0, 0], u: [0, 0, -1], L: 0.5, o: [1.06, -0.81], key: 'E' }, { n: [-1, 0, 0], u: [0, 0, 1], L: 0.5, o: [-1.06, -0.81], key: 'W' }, { n: [0, 0, -1], u: [-1, 0, 0], L: 2.12, o: [0, -1.06], key: 'N' }]) {
      const nb = Math.round(f.L / 0.05), b = f.L / nb;
      for (let k = 0; k < 3; k++) {
        const y0 = G + k * 0.054 + 0.012;
        for (let i = 0; i < nb; i++) {
          const a = -f.L / 2 + (i + 0.5) * b;
          if (k === 0 && i === 1 && f.L > 0.3) { boxF(B.metal, f, a, G + 0.02, 0.001, b * 1.5, 0.04, 0.002, (p) => mul3(steel, 0.6 + 0.2 * (0.5 + 0.5 * Math.sin(p[1] * 1500)))); continue; }
          if (R() < 0.25) { boxF(B.metal, f, a, y0 + 0.016, 0.001, b * 0.7, 0.022, 0.002, (p) => mul3(steel, 0.5 + 0.25 * (0.5 + 0.5 * Math.sin(p[1] * 2400)))); continue; }
          boxF(B.wall, f, a, y0 + 0.016, 0.0008, b * 0.72, 0.026, 0.0012, mul3(darkMetal, 1.4));
          GL.quad(atF(f, a, y0 + 0.016, 0.0016), f.u, [0, 1, 0], b * 0.66, 0.022, GM.window, 0, 0.45, winCol(0.5));
        }
      }
      for (let p = 0; p < 2; p++) { const a = R.s() * f.L * 0.4; barF(B.metal, f, [[a, G, 0.004], [a, YD - 0.012, 0.004]], 0.0028, metalT('#7C8288')); }
      barF(B.metal, f, [[-f.L / 2 + 0.01, YD - 0.03, 0.005], [f.L / 2 - 0.01, YD - 0.03, 0.005]], 0.0035, metalT('#8A8E92'));
    }
    // deck furniture: glass balustrade at the front edge, planters with trees, benches, lamps, tables, people, kiosk
    const yd = YD;
    for (let xx = -1.09; xx < 1.09; xx += 0.04) {
      box(B.glass, xx + 0.02, yd + 0.007, PZ1 + 0.002, 0.039, 0.013, 0.0012, 0, col('#33434F'));
      bar(B.metal, [[xx, yd, PZ1 + 0.002], [xx, yd + 0.015, PZ1 + 0.002]], 0.0007, alu);
    }
    bar(B.metal, [[-1.09, yd + 0.015, PZ1 + 0.002], [1.09, yd + 0.015, PZ1 + 0.002]], 0.0009, alu);
    for (let xx = -1.0; xx < 1.05; xx += 0.24) {
      if (Math.abs(xx - BRIDGE_X) < 0.08) continue;
      box(B.wall, xx, yd + 0.007, PZ1 - 0.03, 0.06, 0.014, 0.022, 0, wallPaint(col('#5E5A54'), { foot: yd }));
      tree(xx + R.s() * 0.01, yd + 0.014, PZ1 - 0.03, R.r(0.04, 0.06), 0.018);
      for (let k = 0; k < 4; k++) plantBlob([xx + R.s() * 0.025, yd + 0.015, PZ1 - 0.03 + R.s() * 0.007], 0.005);
    }
    for (let i = 0; i < 9; i++) {
      const xx = R.r(-1.0, 1.0), zz = R.r(-0.48, -0.16);
      if (Math.abs(xx - BRIDGE_X) < 0.06) continue;
      if (R() < 0.5) {   // bench
        box(B.metal, xx, yd + 0.005, zz, 0.03, 0.002, 0.008, 0, col('#6E5A44'));
        for (const s of [-1, 1]) box(B.metal, xx + s * 0.012, yd + 0.002, zz, 0.002, 0.004, 0.007, 0, darkMetal);
      } else {             // café table with umbrella
        cyl(B.metal, xx, yd, zz, 0.0012, 0.009, steel, 6);
        cyl(B.metal, xx, yd + 0.009, zz, 0.006, 0.001, white, 10);
        bar(B.metal, [[xx, yd + 0.009, zz], [xx, yd + 0.03, zz]], 0.0006, steel);
        const um = lathed('umb', [[0, 0.004], [1, 0], [0.98, -0.002], [0, 0.002]], 10);
        B.cloth.add(um, M4.trs([xx, yd + 0.029, zz], [0, 0, 0], [0.016, 1, 0.016]), mul3(R.pick(CLOTH), 0.8));
      }
    }
    for (let i = 0; i < 20; i++) { const xx = R.r(-1.0, 1.0), zz = R.r(-0.5, -0.14); if (Math.abs(xx - BRIDGE_X) > 0.05) person(xx, yd, zz); }
    for (const xx of [-0.84, -0.5, 0.16, 0.62, 0.96]) lampPost(xx, PZ1 - 0.012, yd, 0.05, [0, 0, -1]);
    // holo column on the deck (emitter base + transparent panel)
    const hx = -0.235, hz = -0.3;
    cyl(B.metal, hx, yd, hz, 0.018, 0.008, mul3(darkMetal, 1.4), 18);
    GL.quad([hx, yd + 0.0084, hz], [1, 0, 0], [0, 0, 1], 0.03, 0.03, GM.lamp, 0, 0, emit('#7FE6FF', 4));
    HO.quad([hx, yd + 0.12, hz], [Math.cos(0.5), 0, -Math.sin(0.5)], [0, 1, 0], 0.07, 0.22, GM.holo, 0, 0, emit('#56D8FF', 1.4));
    anchors.holoA = [hx, yd + 0.1, hz];
  }

  // ═════════════ towers on the podium ═════════════
  const T1 = { x0: -1.04, x1: -0.58, z0: -1.0, z1: -0.52, yb: YD, floors: 26, fh: 0.05, bay: 0.052, tone: '#B7B1A4', lit: 0.5, warm: 0.8, mix: [0.38, 0.27, 0.0], cageT: null, roof: { solar: false, tanks: 3, dishes: 2, vent: 0.8 } };
  const T2 = { x0: -0.40, x1: 0.06, z0: -0.96, z1: -0.52, yb: YD, floors: 17, fh: 0.058, glass: '#121C26', frame: '#8A939C', band: '#2E343B', lit: 0.62, warm: 0.25, ledSeam: -0.15 };
  const T2u = { x0: -0.36, x1: 0.02, z0: -0.92, z1: -0.58, yb: YD + 17 * 0.058, floors: 6, fh: 0.058, glass: '#121C26', frame: '#8A939C', band: '#2E343B', lit: 0.55, warm: 0.2, ledSeam: -0.11 };
  const T3 = { x0: 0.24, x1: 0.68, z0: -1.02, z1: -0.56, yb: YD, floors: 21, fh: 0.0485, bay: 0.048, tone: '#A3B1AA', lit: 0.46, warm: 0.7, mix: [0.3, 0.12, 0.25], glassRail: false, roof: { garden: true, tanks: 2, dishes: 1, vent: 0.7 } };
  const T4 = { x0: 0.8, x1: 1.04, z0: -0.82, z1: -0.34, yb: YD, floors: 14, fh: 0.05, bay: 0.06, tone: '#C2A994', lit: 0.5, warm: 0.85, mix: [0.3, 0.2, 0.2], roof: { billboard: 'light', bbCol: 'amber', tanks: 1, solar: false, core: false, condensers: 3, vent: 0.6 } };
  // T1 steps back above floor 19; T3 loses a corner above floor 15
  const T1u = { ...T1, x0: -0.98, x1: -0.62, z0: -0.94, z1: -0.58, yb: YD + 19 * 0.05, floors: 7, roof: T1.roof };
  resiTower({ ...T1, floors: 19, roof: { core: false, tanks: 1, dishes: 2, condensers: 3, beacon: false, exclude: [[(T1u.x0 + T1u.x1) / 2, (T1u.z0 + T1u.z1) / 2, (T1u.x1 - T1u.x0) / 2 + 0.004, (T1u.z1 - T1u.z0) / 2 + 0.004]] } });
  resiTower(T1u);
  officeTower(T2);
  const t2top = officeTower(T2u);
  const crownTop = crown(T2, T2u.x0, T2u.x1, T2u.z0, T2u.z1, t2top);
  // setback terrace on the lower office block
  roof({ tone: '#3A4048' }, T2.x0, T2.x1, T2.z0, T2.z1, YD + 17 * 0.058, { core: false, tanks: 0, condensers: 0, dishes: 0, beacon: false, garden: false, parapet: 0.016, roofHex: '#3C4044' });
  for (let x = T2.x0 + 0.04; x < T2.x1 - 0.03; x += 0.07) {
    const y = YD + 17 * 0.058 + 0.0025;
    box(B.wall, x, y + 0.005, -0.55, 0.05, 0.01, 0.016, 0, mul3(col('#5A5650'), 0.9));
    for (let k = 0; k < 3; k++) plantBlob([x + R.s() * 0.018, y + 0.011, -0.55 + R.s() * 0.004], R.r(0.004, 0.006));
    if (R() < 0.5) tree(x, y + 0.01, -0.55, R.r(0.02, 0.03), 0.01);
  }
  const T3u = { ...T3, x0: 0.24, x1: 0.56, z0: -1.02, z1: -0.66, yb: YD + 15 * 0.0485, floors: 6 };
  resiTower({ ...T3, floors: 15, roof: { garden: true, core: false, tanks: 1, dishes: 1, beacon: false, condensers: 2, exclude: [[(T3u.x0 + T3u.x1) / 2, (T3u.z0 + T3u.z1) / 2, (T3u.x1 - T3u.x0) / 2 + 0.004, (T3u.z1 - T3u.z0) / 2 + 0.004]] } });
  resiTower({ ...T3u, roof: { tanks: 2, dishes: 1, vent: 0.7, solar: true } });
  resiTower(T4);
  // big vertical signs on the tower faces (projecting toward the street)
  {
    const f1 = { n: [0, 0, 1], u: [1, 0, 0], L: 0.46, o: [-0.81, -0.52 + 0.004], key: 'S' };
    const c1 = bladeSign(f1, 0.205, YD + 0.06, YD + 0.42, 0.04, 'cyan', 0);
    anchors.signT1 = [-0.605, YD + 0.2, -0.47, c1];
    const f3 = { n: [0, 0, 1], u: [1, 0, 0], L: 0.44, o: [0.46, -0.56 + 0.004], key: 'S' };
    bladeSign(f3, -0.2, YD + 0.03, YD + 0.3, 0.036, 'magenta', 1);
    const f4 = { n: [1, 0, 0], u: [0, 0, -1], L: 0.48, o: [1.04 + 0.003, -0.58], key: 'E' };
    wallSign(f4, 0.12, YD + 0.25, 0.1, 0.26, 2, 'violet');
    const f2 = { n: [1, 0, 0], u: [0, 0, -1], L: 0.44, o: [0.06 + 0.004, -0.74], key: 'E' };
    wallSign(f2, 0.0, YD + 0.7, 0.13, 0.05, 1, 'white');
  }
  // skybridges
  skybridge(T1.x1, T2.x0, YD + 0.62, -0.78);
  skybridge(T1.x1, T2.x0, YD + 0.2, -0.64, 0.045, 0.026);
  skybridge(T2.x1, T3.x0, YD + 0.45, -0.74);
  skybridge(T2u.x1, T3.x0, YD + 0.86, -0.8, 0.045, 0.028);
  skybridge(T3.x1, T4.x0, YD + 0.32, -0.62, 0.045, 0.028);
  // cables strung between the towers
  for (let i = 0; i < 5; i++) {
    const y = YD + R.r(0.05, 0.35), z = R.r(-0.7, -0.55);
    cable(B.metal, [T1.x1 + 0.003, y, z], [T2.x0 - 0.003, y + R.s() * 0.02, z + R.s() * 0.03], R.r(0.008, 0.02), 0.0006, darkMetal);
    cable(B.metal, [T2.x1 + 0.003, y, z], [T3.x0 - 0.003, y + R.s() * 0.02, z + R.s() * 0.03], R.r(0.008, 0.02), 0.0006, darkMetal);
  }

  return { B, GL, HO, vents, anchors, signs, refl, R, helpers: { facesOf, atF, boxF, barF, yawOf, resiTower, roof, shopFront, bladeSign, wallSign, lampPost, person, tree, plantBlob, acUnit, laundry, dish, antenna, tank, condenser, winCol, signCol, metalT, darkMetal, steel, alu, white } };
}

// ───────────────────────────── street level, monorail, footbridge, front deck, shophouses ─────────────────────────────
/** Convex polygon prism (xz polygon, counter-clockwise seen from above) from y0 to y1. */
function prism(B, poly, y0, y1, topPaint, sidePaint) {
  const n = poly.length;
  let cx = 0, cz = 0;
  for (const p of poly) { cx += p[0] / n; cz += p[1] / n; }
  const P = [], I = [];
  const t0 = B.n;
  const tc = B.vert([cx, y1, cz], [0, 1, 0], UV0, typeof topPaint === 'function' ? topPaint([cx, y1, cz], [0, 1, 0]) : topPaint);
  for (const p of poly) { const q = [p[0], y1, p[1]]; B.vert(q, [0, 1, 0], UV0, typeof topPaint === 'function' ? topPaint(q, [0, 1, 0]) : topPaint); }
  for (let i = 0; i < n; i++) I.push(tc, t0 + 1 + i, t0 + 1 + ((i + 1) % n));
  for (let i = 0; i < n; i++) {
    const a = poly[i], b = poly[(i + 1) % n], nn = V.norm([b[1] - a[1], 0, -(b[0] - a[0])]);
    const s = B.n;
    for (const q of [[a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]]]) B.vert(q, nn, UV0, typeof sidePaint === 'function' ? sidePaint(q, nn) : sidePaint);
    I.push(s, s + 1, s + 2, s, s + 2, s + 3);
  }
  // fix winding against the intended normals
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t], b = I[t + 1], c = I[t + 2];
    const pa = [B.P[a * 3], B.P[a * 3 + 1], B.P[a * 3 + 2]], pb = [B.P[b * 3], B.P[b * 3 + 1], B.P[b * 3 + 2]], pc = [B.P[c * 3], B.P[c * 3 + 1], B.P[c * 3 + 2]];
    const g = V.cross(V.sub(pb, pa), V.sub(pc, pa)), want = [B.N[a * 3], B.N[a * 3 + 1], B.N[a * 3 + 2]];
    if (V.dot(g, want) < 0) I[t + 1] = c, I[t + 2] = b;
  }
  for (const i of I) B.I.push(i);
  void P;
}
/** Rounded-rectangle polygon in x/z (order +-, ++, -+, --), rounded where r.{pm, pp, mp, mm} > 0. */
function rrPoly(x0, x1, z0, z1, r, seg = 8) {
  const C = [[x1, z0, r.pm || 0], [x1, z1, r.pp || 0], [x0, z1, r.mp || 0], [x0, z0, r.mm || 0]], A = [-Math.PI / 2, 0, Math.PI / 2, Math.PI];
  const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2, out = [];
  C.forEach(([cx, cz, rr], k) => {
    if (rr <= 0) { out.push([cx, cz]); return; }
    const ox = cx - Math.sign(cx - mx) * rr, oz = cz - Math.sign(cz - mz) * rr;
    for (let i = 0; i <= seg; i++) { const a = A[k] + (i / seg) * Math.PI / 2; out.push([ox + Math.cos(a) * rr, oz + Math.sin(a) * rr]); }
  });
  return out;
}

function buildStreetAndFront(city) {
  const { B, GL, HO, vents, anchors, R, signs } = city;
  const h = city.helpers;
  const { atF, boxF, barF, lampPost, person, tree, plantBlob, winCol, signCol, shopFront, darkMetal, steel, alu, white } = h;
  const SW = 0.007;   // sidewalk / paving height above the street

  // ── sidewalks: tiles on a base, kerb stones ──
  const tileA = col('#5E5E62'), tileB = col('#6E6A64');
  const tiles = (x0, x1, z0, z1, ts) => {
    boxA(B.wall, x0, G, z0, x1, G + SW - 0.0006, z1, mul3(tileA, 0.55));
    for (let x = x0; x < x1 - 1e-4; x += ts) for (let z = z0; z < z1 - 1e-4; z += ts) {
      const xa = x + 0.0005, xb = Math.min(x + ts, x1) - 0.0005, za = z + 0.0005, zb = Math.min(z + ts, z1) - 0.0005;
      const c = mul3(mix3(tileA, tileB, R()), R.r(0.85, 1.08));
      boxA(B.mark, xa, G + SW - 0.0012, za, xb, G + SW, zb, c);
    }
  };
  tiles(-1.15, 1.15, -0.13, -0.006, 0.0235);
  tiles(-1.15, 1.15, 0.406, 0.52, 0.0235);
  const kerbC = col('#8C8A84');
  boxA(B.wall, -1.15, G, -0.006, 1.15, G + SW + 0.0004, 0.0, kerbC);
  boxA(B.wall, -1.15, G, 0.4, 1.15, G + SW + 0.0004, 0.406, kerbC);
  // the planted median carrying the monorail pillars
  boxA(B.wall, -1.15, G, STREET.med0, 1.15, G + 0.008, STREET.med1, kerbC);
  boxA(B.plant, -1.15, G + 0.008, STREET.med0 + 0.003, 1.15, G + 0.0088, STREET.med1 - 0.003, (p) => mul3(col('#2E3A24'), 0.8 + 0.4 * NZ.value2(p[0] * 90, p[2] * 90)));
  for (let x = -1.1; x < 1.12; x += 0.05) if (RAIL.pillars.every((px) => Math.abs(px - x) > 0.03)) plantBlob([x + R.s() * 0.01, G + 0.011, (STREET.med0 + STREET.med1) / 2], R.r(0.006, 0.009));
  // front paving (shophouses, deck, alley) — follows the block outline at the front corners
  const front = rrPoly(-1.15, 1.15, 0.52, 1.15, { pp: 0.24, mp: 0.24 }, 10);
  prism(B.wall, front, G, G + SW, (p) => mul3(col('#56565A'), 0.85 + 0.2 * NZ.value2(p[0] * 50, p[2] * 50)), col('#2A2B30'));

  // ── road paint: edge lines, dashed lane lines, a zebra crossing with stop lines ──
  const paintC = col('#B8B8B0'), yel = col('#B89A40');
  const mark = (x0, z0, x1, z1, c) => boxA(B.mark, x0, G, z0, x1, G + 0.0007, z1, (p) => mul3(c, 0.8 + 0.25 * NZ.value2(p[0] * 120, p[2] * 120)));
  const CX = -0.52;   // crossing (x)
  for (const z of [0.012, 0.388]) mark(-1.15, z - 0.0016, 1.15, z + 0.0016, paintC);
  for (const z of [STREET.med0 - 0.006, STREET.med1 + 0.006]) mark(-1.15, z - 0.0014, 1.15, z + 0.0014, yel);
  for (const z of [0.088, 0.312]) for (let x = -1.15; x < 1.15; x += 0.07) if (Math.abs(x + 0.02 - CX) > 0.06) mark(x, z - 0.0013, Math.min(1.15, x + 0.04), z + 0.0013, paintC);
  for (let z = 0.02; z < 0.39; z += 0.026) if (z < STREET.med0 - 0.012 || z > STREET.med1 + 0.006) mark(CX - 0.03, z, CX + 0.03, z + 0.013, paintC);
  mark(CX + 0.04, 0.012, CX + 0.044, STREET.med0 - 0.008, paintC);
  mark(CX - 0.044, STREET.med1 + 0.008, CX - 0.04, 0.388, paintC);
  // manholes and drain grates; three of them steam
  for (const [x, z, st] of [[-0.78, 0.09, 1], [0.3, 0.31, 0.9], [0.92, 0.05, 0], [-0.2, 0.33, 0]]) {
    cyl(B.metal, x, G, z, 0.011, 0.0009, (p) => mul3(col('#2C2E30'), 0.8 + 0.4 * (0.5 + 0.5 * Math.sin((p[0] - p[2]) * 900))), 14);
    if (st) vents.push([x, G + 0.002, z, st]);
  }
  for (let x = -1.1; x < 1.12; x += 0.3) for (const z of [0.004, 0.396]) boxA(B.metal, x, G, z - 0.003, x + 0.016, G + 0.0008, z + 0.003, mul3(darkMetal, 1.2));

  // ── street furniture ──
  for (let x = -1.02; x < 1.1; x += 0.36) {
    if (Math.abs(x - BRIDGE_X) < 0.06 || Math.abs(x - CX) < 0.05) continue;
    lampPost(x, -0.014, G + SW, 0.1, [0, 0, 1]);
    if (Math.abs(x + 0.18 - 0.2) > 0.12) lampPost(x + 0.18, 0.414, G + SW, 0.1, [0, 0, -1]);
  }
  for (let x = -1.1; x < 1.12; x += 0.045) if (Math.abs(x - CX) > 0.05 && Math.abs(x - 0.2) > 0.1) cyl(B.metal, x, G + SW, 0.411, 0.0018, 0.008, mul3(steel, 0.8), 8);
  // crossing beacons (blinking amber globes on striped poles)
  for (const z of [-0.008, 0.408]) {
    bar(B.metal, [[CX + 0.036, G + SW, z], [CX + 0.036, G + 0.07, z]], 0.0013, white, 6);
    GL.quad([CX + 0.036, G + 0.074, z], [1, 0, 0], [0, 1, 0], 0.007, 0.007, GM.lamp, 2, z > 0 ? 0.5 : 0, emit('#FFB030', 7));
    GL.quad([CX + 0.036, G + 0.074, z], [0, 0, 1], [0, 1, 0], 0.007, 0.007, GM.lamp, 2, z > 0 ? 0.5 : 0, emit('#FFB030', 7));
  }
  // vending machine clusters (bright fronts with rows of goods)
  const vending = (x, y, z, yaw, n) => {
    const ux = [Math.cos(yaw), 0, -Math.sin(yaw)], nz = [Math.sin(yaw), 0, Math.cos(yaw)];
    for (let i = 0; i < n; i++) {
      const cx = x + ux[0] * (i - (n - 1) / 2) * 0.0195, cz = z + ux[2] * (i - (n - 1) / 2) * 0.0195;
      const body = R.pick([col('#D8DCE0'), col('#B0302C'), col('#2C5C9A'), col('#E8E4DA'), col('#3A3E44')]);
      box(B.metal, cx, y + 0.0175, cz, 0.019, 0.035, 0.013, yaw, body);
      const id = GL.quad([cx + nz[0] * 0.0067, y + 0.019, cz + nz[2] * 0.0067], ux, [0, 1, 0], 0.0155, 0.029, GM.sign, 3, 0, R() < 0.6 ? emit('#EAF2FF', 1.9) : emit('#FFE6C8', 1.8), 1, 1);
      signs.push(id);
    }
  };
  vending(-0.27, G + SW, -0.115, 0, 3);
  vending(0.66, G + SW, -0.115, 0, 2);
  vending(-0.95, G + SW, 0.505, Math.PI, 2);
  // bus shelter on the front sidewalk with a lit ad panel at its end
  {
    const x0 = 0.12, x1 = 0.27, z0 = 0.44, z1 = 0.505, y = G + SW, hh = 0.04;
    for (const x of [x0, x1]) for (const z of [z0 + 0.004, z1 - 0.003]) bar(B.metal, [[x, y, z], [x, y + hh, z]], 0.0011, alu);
    box(B.metal, (x0 + x1) / 2, y + hh + 0.0015, (z0 + z1) / 2 - 0.003, x1 - x0 + 0.012, 0.003, z1 - z0 + 0.01, 0, mul3(darkMetal, 1.5));
    box(B.glass, (x0 + x1) / 2, y + hh * 0.55, z1 - 0.003, x1 - x0, hh * 0.8, 0.0012, 0, col('#2A3640'));
    box(B.metal, (x0 + x1) / 2, y + 0.008, z1 - 0.012, x1 - x0 - 0.02, 0.0015, 0.008, 0, col('#5A5048'));
    box(B.metal, x1 + 0.002, y + hh * 0.5, (z0 + z1) / 2, 0.005, hh * 0.85, 0.04, 0, darkMetal);
    signs.push(GL.quad([x1 + 0.0047, y + hh * 0.5, (z0 + z1) / 2], [0, 0, -1], [0, 1, 0], 0.034, hh * 0.78, GM.sign, 2, 0, signCol('teal'), 1, 1));
    GL.quad([(x0 + x1) / 2, y + hh - 0.0003, (z0 + z1) / 2 - 0.003], [1, 0, 0], [0, 0, 1], x1 - x0 - 0.01, 0.004, GM.lamp, 3, 0, emit('#E0F0FF', 4));
    for (let i = 0; i < 3; i++) person(R.r(x0 + 0.02, x1 - 0.02), y, R.r(0.45, 0.48));
  }
  // people on the sidewalks (none on the crossing)
  for (let i = 0; i < 26; i++) {
    const back = R() < 0.55, x = R.r(-1.1, 1.1), z = back ? R.r(-0.1, -0.02) : R.r(0.42, 0.5);
    if (Math.abs(x - CX) < 0.04) continue;
    person(x, G + SW, z);
  }
  // overhead cables across the street (podium to the front buildings), bundled
  for (const x of [-1.0, -0.82, -0.36, -0.1, 0.62, 0.95]) {
    const y0 = G + R.r(0.08, 0.12), y1 = G + R.r(0.12, 0.17), dx = R.s() * 0.05;
    for (let k = 0; k < 2 + R.i(2); k++) cable(B.metal, [x, y0 + k * 0.004, PZ1o()], [x + dx, y1 + k * 0.003, 0.52], R.r(0.025, 0.045), 0.00065, mul3(darkMetal, 0.8), 14);
  }

  // ── monorail: T-pillars on the median, a guideway beam spanning the block ──
  {
    const beamC = wallPaint(col('#8A8C8E'), { streak: 0.6, foot: G });
    const by0 = RAIL.top - 0.026;
    box(B.wall, 0, by0 + 0.013, RAIL.z, 2.3, 0.026, 0.018, 0, beamC);
    for (const s of [-1, 1]) box(B.metal, 0, RAIL.top - 0.006, RAIL.z + s * 0.0098, 2.3, 0.004, 0.0016, 0, mul3(steel, 0.8));
    for (let x = -1.15; x < 1.15; x += 0.115) box(B.wall, x, by0 + 0.013, RAIL.z, 0.003, 0.0262, 0.0184, 0, mul3(col('#6E7074'), 1));
    // a faint guideway light strip under the beam
    GL.quad([0, by0 - 0.0002, RAIL.z], [1, 0, 0], [0, 0, 1], 2.3, 0.004, GM.sign, 4, 0.2, emit('#7FD8FF', 1.6), 2.3 / 0.04, 1);
    for (const px of RAIL.pillars) {
      cyl(B.wall, px, G + 0.008, RAIL.z, 0.0115, by0 - 0.016 - G - 0.008, wallPaint(col('#7E8084'), { foot: G }), 16);
      box(B.wall, px, by0 - 0.009, RAIL.z, 0.03, 0.018, 0.034, 0, wallPaint(col('#8A8C8E'), { foot: G }));
      for (let k = 0; k < 2; k++) bar(B.metal, [[px + 0.0118, G + 0.02 + k * 0.01, RAIL.z - 0.004], [px + 0.0118, by0 - 0.02, RAIL.z - 0.004 + k * 0.004]], 0.0011, mul3(darkMetal, 1.2));
    }
  }

  // ── footbridge over the street at deck level, glazed sides and a canopy ──
  {
    const x = BRIDGE_X, w = 0.09, z0 = PZ1o(), z1 = 0.53, y = YD;
    box(B.wall, x, y - 0.009, (z0 + z1) / 2, w, 0.018, z1 - z0, 0, wallPaint(col('#7A7C80'), { foot: G }));
    box(B.mark, x, y + 0.0004, (z0 + z1) / 2, w - 0.006, 0.0012, z1 - z0, 0, col('#5A5A5E'));
    GL.quad([x, y - 0.0182, (z0 + z1) / 2], [0, 0, 1], [1, 0, 0], z1 - z0, 0.006, GM.lamp, 0, 0, emit('#FFE2B8', 3.5));
    for (const s of [-1, 1]) {
      box(B.glass, x + s * (w / 2 - 0.001), y + 0.016, (z0 + z1) / 2, 0.0012, 0.03, z1 - z0, 0, col('#2E3C48'));
      bar(B.metal, [[x + s * (w / 2 - 0.001), y + 0.032, z0], [x + s * (w / 2 - 0.001), y + 0.032, z1]], 0.0009, alu);
      for (let z = z0; z <= z1 + 1e-4; z += 0.05) bar(B.metal, [[x + s * (w / 2), y, z], [x + s * (w / 2), y + 0.06, z]], 0.0012, mul3(darkMetal, 1.6));
    }
    const M = M4.trs([x, y + 0.062, (z0 + z1) / 2], [0, 0, 0]);
    boxM(B.metal, M, w + 0.016, 0.003, z1 - z0 + 0.01, mul3(darkMetal, 1.4));
    GL.quad([x, y + 0.0604, (z0 + z1) / 2], [0, 0, 1], [1, 0, 0], z1 - z0, 0.006, GM.lamp, 3, 0, emit('#E8F0FF', 3));
    // V-support on the median
    for (const s of [-1, 1]) bar(B.wall, [[x, G + 0.008, RAIL.z], [x + s * 0.03, y - 0.018, RAIL.z]], 0.004, col('#7A7C80'), 6);
    for (let i = 0; i < 5; i++) person(x + R.s() * 0.025, y + 0.001, R.r(z0 + 0.03, z1 - 0.03));
  }

  // ── front deck over the lower arcade (right) ──
  const DX0 = 0.05, DX1 = 1.15, DZ0 = 0.52, DZ1 = 1.15, DT = 0.022;
  {
    const poly = rrPoly(DX0, DX1 - 0.03, DZ0, DZ1 - 0.03, { pp: 0.21 }, 10);
    const deckC = wallPaint(col('#76787C'), { foot: G });
    prism(B.wall, poly, YD - DT, YD, (p) => mul3(col('#5C5C60'), 0.85 + 0.2 * NZ.value2(p[0] * 60, p[2] * 60)), deckC);
    // fascia light strip along the open edges
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length];
      const nrm = V.norm([b[1] - a[1], 0, -(b[0] - a[0])]);
      if (nrm[0] < -0.5 || nrm[2] < -0.5) continue;
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      GL.quad([(a[0] + b[0]) / 2 + nrm[0] * 0.0006, YD - DT * 0.5, (a[1] + b[1]) / 2 + nrm[2] * 0.0006], V.norm([b[0] - a[0], 0, b[1] - a[1]]), [0, 1, 0], L, 0.003, GM.sign, 4, 0.3, emit('#FFD8A8', 1.4), L / 0.03, 1);
      // glass balustrade on the deck edge
      if (L > 0.01) {
        const M = M4.trs([(a[0] + b[0]) / 2 - nrm[0] * 0.002, YD + 0.007, (a[1] + b[1]) / 2 - nrm[2] * 0.002], [0, Math.atan2(nrm[0], nrm[2]), 0]);
        boxM(B.glass, M, L, 0.013, 0.0012, col('#33434F'));
      }
    }
    // under-deck: columns and a shop block on the street side, the arcade behind
    for (const x of [0.14, 0.36, 0.58, 0.8, 1.0]) for (const z of [0.74, 0.94]) {
      if (!inFoot(x, z, 0.04)) continue;
      box(B.wall, x, (G + SW + YD - DT) / 2, z, 0.014, YD - DT - G - SW, 0.014, 0, wallPaint(col('#7E8084'), { foot: G }));
    }
    const sb0 = DZ0, sb1 = 0.64;
    boxA(B.wall, DX0, G + SW, sb0 + 0.009, DX1 - 0.03, YD - DT, sb1 - 0.009, wallPaint(col('#64686E'), { foot: G }));
    const fN = { n: [0, 0, -1], u: [-1, 0, 0], L: DX1 - 0.03 - DX0, o: [(DX0 + DX1 - 0.03) / 2, sb0 + 0.018], key: 'N' };
    const fSa = { n: [0, 0, 1], u: [1, 0, 0], L: DX1 - 0.03 - DX0, o: [(DX0 + DX1 - 0.03) / 2, sb1 - 0.018], key: 'S' };
    for (const f of [fN, fSa]) {
      let a = -f.L / 2;
      while (a < f.L / 2 - 0.05) {
        const w = Math.min(f.L / 2 - a, R.r(0.1, 0.16));
        shopFront(f, a + w / 2, w - 0.008, G + SW, YD - DT - G - SW, 0.002, { rec: 0.0075, clutter: f === fSa });
        boxF(B.wall, f, a, (G + SW + YD - DT) / 2, 0.001, 0.008, YD - DT - G - SW, 0.02, wallPaint(col('#7A7C82'), { foot: G }));
        a += w;
      }
    }
    // underside ceiling panels lit warm
    for (const x of [0.25, 0.47, 0.69, 0.9]) GL.quad([x, YD - DT - 0.0004, 0.84], [1, 0, 0], [0, 0, 1], 0.12, 0.05, GM.lamp, 3, 0, emit('#FFD6A4', 2.6));
    // arcade stalls: counter, canopy, hanging bulbs, steam from the woks
    const stall = (x, z, ct) => {
      const y = G + SW, w = 0.07, d = 0.032;
      box(B.metal, x, y + 0.008, z, w, 0.016, d, 0, mul3(col('#8A8070'), R.r(0.8, 1.1)));
      box(B.metal, x, y + 0.0165, z, w + 0.004, 0.0015, d + 0.004, 0, mul3(steel, 1.1));
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) bar(B.metal, [[x + sx * w / 2, y, z + sz * d / 2], [x + sx * w / 2, y + 0.05, z + sz * d / 2]], 0.0009, steel);
      const M = M4.multiply(M4.trs([x, y + 0.052, z], [0, 0, 0]), M4.rotX(0.12));
      boxM(B.cloth, M, w + 0.012, 0.0015, d + 0.014, (p) => mul3(ct, 0.6 + 0.25 * (0.5 + 0.5 * Math.sign(Math.sin(p[0] * 450)))));
      for (let k = 0; k < 4; k++) GL.quad([x - w / 2 + 0.01 + k * (w - 0.02) / 3, y + 0.045, z + d / 2 + 0.004], [1, 0, 0], [0, 1, 0], 0.003, 0.003, GM.lamp, 0, 0, emit('#FFC878', 5));
      signs.push(GL.quad([x, y + 0.04, z + d / 2 + 0.007], [1, 0, 0], [0, 1, 0], w * 0.8, 0.008, GM.sign, R() < 0.5 ? 0 : 1, 0, signCol(R.pick(['amber', 'red', 'warm'])), 6, 1));
      for (let k = 0; k < 3; k++) box(B.metal, x - 0.02 + k * 0.02, y + 0.019, z - 0.004, 0.008, 0.004, 0.008, 0, R() < 0.5 ? col('#3A3A3E') : col('#B8B4AA'));
      for (let k = 0; k < 2 + R.i(2); k++) person(x + R.s() * 0.03, y, z + d / 2 + R.r(0.012, 0.03));
      vents.push([x - 0.015, y + 0.022, z, 0.55]);
      // stools
      for (let k = 0; k < 3; k++) cyl(B.metal, x - 0.02 + k * 0.02, y, z + d / 2 + 0.008, 0.003, 0.008, col('#9A3A30'), 8);
    };
    stall(0.26, 0.8, col('#B03A2E'));
    stall(0.68, 0.81, col('#2E6E8A'));
    stall(0.47, 0.98, col('#C9A040'));
    anchors.stall = [0.47, G + 0.06, 0.88];
    vending(0.9, G + SW, 0.66, 0, 2);
    for (let i = 0; i < 10; i++) { const x = R.r(0.1, 1.0), z = R.r(0.68, 1.05); if (inFoot(x, z, 0.03)) person(x, G + SW, z); }
    // ── on the deck: glass pavilion, kiosk, trees, benches, vending, holo screen, people ──
    const yd = YD;
    {
      const x0 = 0.6, x1 = 0.96, z0 = 0.67, z1 = 0.93, ph = 0.112, fh = ph / 2;
      box(B.glass, (x0 + x1) / 2, yd + ph / 2, (z0 + z1) / 2, x1 - x0 - 0.006, ph, z1 - z0 - 0.006, 0, col('#16222C'), UV0, true);
      for (let k = 0; k <= 2; k++) box(B.metal, (x0 + x1) / 2, yd + k * fh, (z0 + z1) / 2, x1 - x0 + 0.004, 0.005, z1 - z0 + 0.004, 0, mul3(white, 0.8), UV0, k > 0);
      for (const f of h.facesOf(x0, x1, z0, z1)) {
        for (let k = 0; k < 2; k++) GL.quad(atF(f, 0, yd + k * fh + fh / 2 + 0.0015, -0.0024), f.u, [0, 1, 0], f.L - 0.004, fh - 0.006, GM.office, 0, 0.85, winCol(0.85), f.L / 0.03, 1);
        const n = Math.round(f.L / 0.02);
        for (let j = 0; j <= n; j++) boxF(B.metal, f, -f.L / 2 + j * f.L / n, yd + ph / 2, 0.0003, 0.0015, ph, 0.0026, mul3(white, 0.75));
      }
      h.roof({ tone: '#C8C6C0' }, x0, x1, z0, z1, yd + ph, { core: false, tanks: 0, condensers: 2, dishes: 0, garden: true, beacon: false, parapet: 0.008 });
      // holo screen above the pavilion roof
      for (const s of [-1, 1]) bar(B.metal, [[(x0 + x1) / 2 + s * 0.06, yd + ph, z0 + 0.03], [(x0 + x1) / 2 + s * 0.06, yd + ph + 0.04, z0 + 0.03]], 0.0012, steel);
      HO.quad([(x0 + x1) / 2, yd + ph + 0.085, z0 + 0.03], [Math.cos(0.35), 0, -Math.sin(0.35)], [0, 1, 0], 0.2, 0.1, GM.holo, 1, 0, emit('#E070FF', 1.2));
      anchors.holoB = [(x0 + x1) / 2, yd + ph + 0.08, z0 + 0.06];
    }
    // kiosk with a lit counter
    {
      const x = 0.27, z = 0.8, y = yd;
      box(B.metal, x, y + 0.017, z, 0.06, 0.034, 0.04, 0, mul3(col('#3A4048'), 1));
      box(B.metal, x, y + 0.036, z + 0.004, 0.07, 0.003, 0.054, 0, mul3(white, 0.9));
      GL.quad([x, y + 0.02, z + 0.0202], [1, 0, 0], [0, 1, 0], 0.05, 0.016, GM.window, 1, 1.1, winCol(0.9));
      signs.push(GL.quad([x, y + 0.0315, z + 0.0315], [1, 0, 0], [0, 1, 0], 0.05, 0.006, GM.sign, 0, -0.4, signCol('cyan'), 7, 1));
    }
    for (const [x, z] of [[0.12, 0.7], [0.14, 1.0], [0.42, 0.68], [0.45, 1.02], [1.04, 0.66]]) {
      if (!inFoot(x, z, 0.05)) continue;
      cyl(B.wall, x, yd, z, 0.018, 0.012, wallPaint(col('#5E5A54'), { foot: yd }), 14);
      tree(x, yd + 0.012, z, R.r(0.05, 0.07), 0.022);
    }
    for (let i = 0; i < 4; i++) { const x = R.r(0.12, 0.55), z = R.r(0.88, 1.0); box(B.metal, x, yd + 0.005, z, 0.03, 0.002, 0.008, 0, col('#6E5A44')); }
    vending(0.5, yd, 0.565, 0, 3);
    // paving joints on the deck
    for (let x = DX0 + 0.06; x < DX1 - 0.04; x += 0.06) for (let z = DZ0 + 0.01; z < DZ1 - 0.04; z += 0.012) {
      if (!inFoot(x, z + 0.006, 0.06)) continue;
      box(B.mark, x, yd + 0.0002, z + 0.006, 0.0012, 0.0005, 0.012, 0, col('#3E3E42'));
    }
    // string lights across the plaza: warm bulbs on sagging wires between poles
    const poles = [[0.1, 0.64], [0.52, 0.62], [0.1, 1.04], [0.5, 1.07], [0.3, 0.66]];
    for (const [x, z] of poles) bar(B.metal, [[x, yd, z], [x, yd + 0.07, z]], 0.0012, darkMetal);
    for (const [a, b] of [[0, 3], [1, 2], [4, 2], [0, 1]]) {
      const pa = [poles[a][0], yd + 0.068, poles[a][1]], pb = [poles[b][0], yd + 0.068, poles[b][1]];
      cable(B.metal, pa, pb, 0.018, 0.0005, darkMetal, 14);
      const n = Math.round(Math.hypot(pb[0] - pa[0], pb[2] - pa[2]) / 0.025);
      for (let i = 1; i < n; i++) {
        const u = i / n, p = [pa[0] + (pb[0] - pa[0]) * u, pa[1] - 0.018 * 4 * u * (1 - u) - 0.002, pa[2] + (pb[2] - pa[2]) * u];
        GL.quad(p, [1, 0, 0], [0, 1, 0], 0.0028, 0.0028, GM.lamp, 0, 0, emit(i % 5 === 0 ? '#9FE0FF' : '#FFD8A0', 4));
        GL.quad(p, [0, 0, 1], [0, 1, 0], 0.0028, 0.0028, GM.lamp, 0, 0, emit(i % 5 === 0 ? '#9FE0FF' : '#FFD8A0', 4));
      }
    }
    // a night-market row on the deck: small canopied tables
    for (let i = 0; i < 4; i++) {
      const x = 0.16 + i * 0.1, z = 0.93;
      box(B.metal, x, yd + 0.008, z, 0.05, 0.002, 0.026, 0, mul3(col('#8A7A66'), R.r(0.8, 1.1)));
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) bar(B.metal, [[x + sx * 0.024, yd, z + sz * 0.012], [x + sx * 0.024, yd + 0.036, z + sz * 0.012]], 0.0007, steel);
      const ct = R.pick(CLOTH);
      box(B.cloth, x, yd + 0.037, z, 0.056, 0.0015, 0.032, 0, mul3(ct, 0.75));
      for (let k = 0; k < 4; k++) box(B.cloth, x - 0.018 + k * 0.012, yd + 0.0105, z + R.s() * 0.006, 0.007, 0.004, 0.006, 0, mul3(R.pick(CLOTH), 0.8));
      GL.quad([x, yd + 0.035, z], [1, 0, 0], [0, 0, 1], 0.03, 0.012, GM.lamp, 3, 0, emit('#FFE8C8', 2.2));
      for (let k = 0; k < 2; k++) person(x + R.s() * 0.02, yd, z + 0.02 + R() * 0.02);
    }
    for (let i = 0; i < 16; i++) { const x = R.r(0.1, 1.05), z = R.r(0.58, 1.08); if (inFoot(x, z, 0.04) && !(x > 0.58 && x < 0.98 && z > 0.65 && z < 0.95)) person(x, yd, z); }
    for (const [x, z] of [[0.2, 0.58], [0.55, 1.06], [1.02, 0.9]]) if (inFoot(x, z, 0.03)) lampPost(x, z, yd, 0.06, [0, 0, 1]);
    // stairs from the front sidewalk up to the deck
    const sx0 = -0.27, sx1 = DX0, sz0 = 0.528, sz1 = 0.61, ns = 13;
    for (let i = 0; i < ns; i++) {
      const xa = sx0 + (i / ns) * (sx1 - sx0), xb = sx0 + ((i + 1) / ns) * (sx1 - sx0), yt = G + SW + ((i + 1) / ns) * (YD - G - SW);
      boxA(B.wall, xa, G + SW, sz0, xb + 0.0005, yt, sz1, (p, n) => mul3(col('#6E6E72'), n[1] > 0.5 ? 1 : 0.8));
      boxA(B.mark, xa, yt, sz0 + 0.002, xa + 0.002, yt + 0.0006, sz1 - 0.002, col('#B89A40'));
    }
    for (const z of [sz0 + 0.002, sz1 - 0.002]) bar(B.metal, [[sx0, G + SW + 0.018, z], [sx1, YD + 0.018, z]], 0.0009, alu);
    for (let i = 0; i < 3; i++) { const x = R.r(sx0 + 0.05, sx1 - 0.05), k = Math.ceil((x - sx0) / (sx1 - sx0) * ns); person(x, G + SW + k / ns * (YD - G - SW), R.r(sz0 + 0.02, sz1 - 0.02)); }
  }

  // ── shophouses (front-left): narrow fronts, shops on the street, balconies and clutter behind, rooftop shacks ──
  {
    const units = [[-1.135, -0.935, 4, '#B9AE9C'], [-0.935, -0.735, 6, '#9DA7A4'], [-0.735, -0.52, 5, '#C4B39C'], [-0.52, -0.31, 4, '#A8A29A']];
    let ui = 0;
    for (const [x0, x1, floors, tone] of units) {
      const S = { x0, x1, z0: 0.53, z1: 0.84, yb: G + SW, floors, fh: 0.046, bay: 0.05, tone, lit: 0.55, warm: 0.85, mix: [0.35, 0.3, 0.1], shopFace: 'N',
        roof: { shack: R() < 0.7, tanks: 1 + R.i(2), dishes: 1 + R.i(2), condensers: 2, core: false, vent: ui === 1 ? 0.7 : 0, billboard: ui === 2 ? 'screen' : null, bbCol: 'magenta' } };
      h.resiTower(S);
      const fN = { n: [0, 0, -1], u: [-1, 0, 0], L: x1 - x0, o: [(x0 + x1) / 2, 0.53], key: 'N' };
      const k = h.bladeSign(fN, -(x1 - x0) / 2 + 0.02, G + 0.065, G + SW + floors * 0.046 - 0.01, 0.028, ['magenta', 'amber', 'cyan', 'red'][ui]);
      if (ui === 1) anchors.signM = [x1 - 0.02, G + 0.12, 0.48, k];
      ui++;
    }
    // end wall facing +x: a tall glyph sign and a small screen
    const fE = { n: [1, 0, 0], u: [0, 0, -1], L: 0.31, o: [-0.31, 0.685], key: 'E' };
    h.wallSign(fE, -0.07, G + 0.13, 0.05, 0.16, 0, 'magenta', 0.25);
    h.bladeSign(fE, 0.1, G + 0.08, G + 0.17, 0.03, 'amber', 1);
    // the back alley: bins, crates, a scooter, a wall lamp, kitchen steam
    for (const [x, z] of [[-1.05, 0.9], [-0.8, 0.95], [-0.42, 0.9]]) {
      if (!inFoot(x, z, 0.03)) continue;
      box(B.metal, x, G + SW + 0.009, z, 0.036, 0.018, 0.022, 0, mul3(R.pick([col('#2E5A3A'), col('#3A4A5A'), col('#6A4A2E')]), 1));
      box(B.metal, x, G + SW + 0.0185, z, 0.038, 0.0015, 0.024, 0, mul3(darkMetal, 1.4));
    }
    for (let i = 0; i < 8; i++) { const x = R.r(-1.0, -0.35), z = R.r(0.86, 0.98); if (inFoot(x, z, 0.02)) box(B.cloth, x, G + SW + 0.004, z, 0.01, 0.008, 0.008, R() * 3, mul3(col('#8A6A44'), R.r(0.6, 1.1))); }
    vents.push([-0.62, G + 0.06, 0.86, 0.6]);
    GL.quad([-0.7, G + 0.08, 0.8405], [1, 0, 0], [0, 1, 0], 0.006, 0.004, GM.lamp, 3, 0, emit('#E8F4FF', 5));
    for (let i = 0; i < 4; i++) person(R.r(-1.0, -0.4), G + SW, R.r(0.88, 0.96));
  }
  // a few drones and the train need no static geometry; their anchors are set at runtime
}
function PZ1o() { return -0.13; }   // podium shop-front line where street cables are tied

// ───────────────────────────── vehicles (instanced, custom pipeline) ─────────────────────────────
// uv = (body flag: 1 = take the instance tint, emission kind): 0 none, 1 headlight, 2 tail light, 3 lit cabin windows
// (vertex colour = interior light), 4 red blinker, 5 green blinker, 6 lit panel (vertex colour = light).
const WHITE = [1, 1, 1];
function vehicleMesh(type) {
  const B = new Batch();
  const glassC = col('#0B1016'), tyre = col('#111113'), trim = col('#1C1E22');
  const UVB = [1, 0];
  const rb = (w, h, d, r, x, y, z, paint, uv = UV0) => B.add(E.roundedBox({ width: w, height: h, depth: d, radius: r, segments: 2, inner: 1 }), M4.trs([x, y, z]), paint, uv);
  const wheel = (x, z, r, w) => B.add(cylMesh(10), M4.multiply(M4.trs([x, r, z], [Math.PI / 2, 0, 0], [r, w, r]), M4.trs([0, -0.5, 0])), tyre);
  const lights = (L, y, zs, hw, hh) => {
    for (const s of [-1, 1]) {
      box(B, L / 2 + 0.0004, y, s * zs, 0.0018, hh, hw, 0, [0.9, 0.9, 0.85], [0, 1]);
      box(B, -L / 2 - 0.0004, y, s * zs, 0.0018, hh, hw * 1.1, 0, [0.6, 0.05, 0.04], [0, 2]);
    }
  };
  if (type === 'car' || type === 'taxi') {
    const L = 0.074, W = 0.03;
    rb(L, 0.012, W, 0.004, 0, 0.0108, 0, WHITE, UVB);
    rb(0.04, 0.0105, W * 0.88, 0.0042, -0.005, 0.0196, 0, glassC);
    rb(0.031, 0.0022, W * 0.84, 0.001, -0.006, 0.0252, 0, WHITE, UVB);
    box(B, L / 2 + 0.0002, 0.0085, 0, 0.0016, 0.004, W * 0.45, 0, trim);
    lights(L, 0.0118, 0.0105, 0.0065, 0.0026);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) wheel(sx * 0.024, sz * 0.0143, 0.0056, 0.0048);
    if (type === 'taxi') box(B, -0.008, 0.0278, 0, 0.008, 0.003, 0.012, 0, [1.6, 1.1, 0.45], [0, 6]);
  } else if (type === 'van') {
    const L = 0.084, W = 0.034;
    rb(L, 0.03, W, 0.005, 0, 0.0195, 0, WHITE, UVB);
    box(B, L / 2 - 0.006, 0.0255, 0, 0.012, 0.011, W + 0.0004, 0, glassC);
    box(B, -0.004, 0.0255, 0, 0.05, 0.002, W + 0.0004, 0, trim);
    lights(L, 0.012, 0.012, 0.007, 0.003);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) wheel(sx * 0.027, sz * 0.016, 0.006, 0.005);
  } else if (type === 'bus') {
    const L = 0.2, W = 0.038;
    rb(L, 0.037, W, 0.006, 0, 0.0225, 0, WHITE, UVB);
    box(B, 0, 0.029, 0, L - 0.02, 0.013, W + 0.0005, 0, [1.25, 1.15, 0.95], [0, 3]);
    for (let x = -L / 2 + 0.02; x < L / 2 - 0.01; x += 0.028) box(B, x, 0.029, 0, 0.003, 0.0134, W + 0.0008, 0, trim);
    box(B, L / 2 + 0.0002, 0.026, 0, 0.002, 0.018, W * 0.86, 0, glassC);
    box(B, L / 2 + 0.0006, 0.0375, 0, 0.0016, 0.004, W * 0.7, 0, [1.8, 1.0, 0.3], [0, 6]);
    box(B, 0, 0.0415, 0, L * 0.5, 0.004, W * 0.6, 0, col('#8A8E92'));
    lights(L, 0.011, 0.014, 0.007, 0.003);
    for (const x of [-0.065, 0.065]) for (const sz of [-1, 1]) wheel(x, sz * 0.0175, 0.0068, 0.0055);
  } else if (type === 'train') {
    // straddle monorail car: origin on the beam top, the body wraps the beam
    const L = 0.168, W = 0.034;
    rb(L, 0.046, W, 0.008, 0, 0.011, 0, WHITE, UVB);
    box(B, 0, 0.019, 0, L - 0.018, 0.012, W + 0.0005, 0, [1.05, 1.2, 1.45], [0, 3]);
    for (let x = -L / 2 + 0.02; x < L / 2 - 0.01; x += 0.026) box(B, x, 0.019, 0, 0.0028, 0.0125, W + 0.0009, 0, trim);
    box(B, 0, 0.004, 0, L - 0.004, 0.003, W + 0.0005, 0, col('#1E8A9A'));
    box(B, 0, 0.0352, 0, L * 0.4, 0.004, W * 0.5, 0, col('#5C6066'));
    for (const s of [-1, 1]) {
      box(B, L / 2 - 0.0015, 0.004, s * 0.009, 0.002, 0.003, 0.006, 0, [0.9, 0.9, 0.85], [0, 1]);
      box(B, -L / 2 + 0.0015, 0.004, s * 0.009, 0.002, 0.003, 0.006, 0, [0.6, 0.05, 0.04], [0, 2]);
    }
  } else if (type === 'drone' || type === 'cargo') {
    const s = type === 'cargo' ? 1.5 : 1;
    rb(0.012 * s, 0.004 * s, 0.01 * s, 0.0015 * s, 0, 0, 0, col('#2A2E34'));
    for (const [ax, az] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      bar(B, [[0, 0.001 * s, 0], [ax * 0.011 * s, 0.002 * s, az * 0.011 * s]], 0.0008 * s, col('#3A3E44'));
      B.add(cylMesh(12), M4.trs([ax * 0.011 * s, 0.0025 * s, az * 0.011 * s], [0, 0, 0], [0.0055 * s, 0.0005, 0.0055 * s]), col('#4A4E56'));
    }
    box(B, 0.006 * s, 0, -0.005 * s, 0.002, 0.002, 0.002, 0, [1, 0.1, 0.1], [0, 4]);
    box(B, 0.006 * s, 0, 0.005 * s, 0.002, 0.002, 0.002, 0, [0.1, 1, 0.2], [0, 5]);
    box(B, 0, -0.0022 * s, 0, 0.003, 0.0008, 0.003, 0, [1, 1, 1], [0, 1]);
    if (type === 'cargo') {
      for (const sx of [-1, 1]) bar(B, [[sx * 0.004, -0.002, 0], [sx * 0.004, -0.012, 0]], 0.0005, col('#3A3E44'));
      box(B, 0, -0.016, 0, 0.012, 0.009, 0.01, 0, WHITE, UVB);
    }
  }
  return B.mesh();
}

// ───────────────────────────── WGSL ─────────────────────────────
const MAXV = 32, MAX_VENTS = 12, PER_VENT = 26, MAX_REFL = 20;
const CITY_COMMON = /* wgsl */`
struct City {
  misc: vec4f,    // global sign pulse, block base y, road-vehicle count, reflection count
  tap: vec4f,     // tap x, tap z, tap time, strength
  slab: vec4f,    // half width, half depth, corner radius, vent count
  vents: array<vec4f, ${MAX_VENTS}>,   // xyz (block-local, base added in the shader), strength
  veh: array<vec4f, ${MAXV * 2}>,     // per instance: world xyz + yaw, tint rgb + flash
  refl: array<vec4f, ${MAX_REFL * 2}>,  // wet-road reflections: world xyz on the road + length, colour
};
@group(1) @binding(0) var<uniform> CU: City;
fn hu(x: u32) -> u32 { let v = x * 747796405u + 2891336453u; let w = ((v >> ((v >> 28u) + 4u)) ^ v) * 277803737u; return (w >> 22u) ^ w; }
fn hf(x: u32) -> f32 { return f32(hu(x)) * (1.0 / 4294967296.0); }
fn iu(x: f32) -> u32 { return bitcast<u32>(i32(floor(x))); }
// an expanding ring of light from the last tap
fn tapBoost(wp: vec3f) -> f32 {
  let age = F.camPos.w - CU.tap.z;
  if (CU.tap.w <= 0.0 || age < 0.0 || age > 5.0) { return 0.0; }
  let d = length(wp.xz - CU.tap.xy);
  return CU.tap.w * exp(-pow((d - age * 0.9) / 0.16, 2.0)) * exp(-age * 0.55);
}
fn slabSd(p: vec2f) -> f32 {
  let q = abs(p) - (CU.slab.xy - vec2f(CU.slab.z));
  return length(max(q, vec2f(0.0))) + min(max(q.x, q.y), 0.0) - CU.slab.z;
}
fn box2(p: vec2f, a: vec2f, b: vec2f, aa: vec2f) -> f32 {
  let lo = smoothstep(a - aa, a + aa, p);
  let hi = vec2f(1.0) - smoothstep(b - aa, b + aa, p);
  return lo.x * lo.y * hi.x * hi.y;
}
// an abstract boxy glyph: up to 12 half-strokes on a 3 x 3 lattice plus a tick (shapes only, never a real character)
fn glyph(f: vec2f, s: u32, aaIn: vec2f) -> f32 {
  let sc = vec2f(0.62, 0.74);
  let q = (f - vec2f(0.19, 0.13)) / sc;
  let aa = max(aaIn / sc, vec2f(0.02)) * 0.7;
  let w = 0.085;
  let bits = hu(s) & (hu(s + 7u) | hu(s + 13u));
  var c = 0.0;
  for (var i = 0u; i < 6u; i++) {
    let r = f32(i / 2u) * 0.5; let h = f32(i % 2u) * 0.5;
    if (((bits >> i) & 1u) == 1u) { c = max(c, box2(q, vec2f(h - w, r - w), vec2f(h + 0.5 + w, r + w), aa)); }
    if (((bits >> (i + 6u)) & 1u) == 1u) { c = max(c, box2(q, vec2f(r - w, h - w), vec2f(r + w, h + 0.5 + w), aa)); }
  }
  if (((bits >> 14u) & 3u) == 0u) { c = max(c, box2(q, vec2f(0.72, 0.78), vec2f(0.92, 0.98), aa)); }
  return c;
}
`;

const GLOW_WGSL = /* wgsl */`
struct GO { @builtin(position) pos: vec4f, @location(0) wp: vec3f, @location(1) uv: vec2f, @location(2) col: vec3f, @location(3) @interpolate(flat) info: vec3f };
@vertex fn vs_glow(@location(0) p: vec3f, @location(1) n: vec3f, @location(2) uv: vec2f, @location(3) c: vec3f) -> GO {
  var o: GO;
  let w = p + vec3f(0.0, CU.misc.y, 0.0);
  o.wp = w; o.uv = uv; o.col = c; o.info = n;
  o.pos = F.viewProj * vec4f(w, 1.0);
  return o;
}
fn darkGlass(N: vec3f, Vd: vec3f, tint: vec3f) -> vec3f {
  let R = reflect(-Vd, N);
  let fr = 0.04 + 0.96 * pow(1.0 - sat(dot(N, Vd)), 5.0);
  return tint + envColor(R, 0.1, 0.0) * F.ambient.w * (0.05 + 0.55 * fr);
}
fn windowCol(uv: vec2f, id: u32, style: u32, prm: f32, c: vec3f, N: vec3f, Vd: vec3f, t: f32) -> vec3f {
  var lit = hf(id * 3u + 1u) < prm;
  if (hf(id * 5u + 2u) < 0.05) {   // a few rooms switch their lights now and then
    let per = 9.0 + 28.0 * hf(id * 7u + 3u);
    let ep = floor(t / per + hf(id * 11u + 4u));
    lit = hf(id * 13u + iu(ep) * 7919u) < prm + 0.08;
  }
  let glass = darkGlass(N, Vd, vec3f(0.004, 0.006, 0.01));
  if (style == 1u) {
    // shop front: bright interior, shelves with goods, a counter
    if (!lit) { return glass + c * 0.03; }
    let k = 0.72 + 0.38 * smoothstep(0.25, 1.0, uv.y);
    let shelf = step(0.8, fract(uv.y * 4.0)) * step(uv.y, 0.78);
    let cell = iu(uv.x * 16.0) + iu(uv.y * 4.0) * 64u;
    let gc = 0.5 + 0.5 * cos(6.2832 * (hf(id * 17u + cell) + vec3f(0.0, 0.33, 0.67)));
    var cc = c * k;
    cc = mix(cc, cc * gc * 1.2, step(0.45, hf(id * 19u + cell)) * step(uv.y, 0.78) * 0.45);
    cc = mix(cc, cc * 0.4, shelf * 0.8);
    cc = mix(cc, c * 0.25, step(uv.y, 0.16) * step(0.3, uv.x) * step(uv.x, 0.75));
    return cc + glass * 0.25;
  }
  // frame and a central mullion (sliding sashes)
  let fu = min(uv.x, 1.0 - uv.x); let fv = min(uv.y, 1.0 - uv.y);
  if (fu < 0.06 || fv < 0.07 || abs(uv.x - 0.5) < 0.025) { return vec3f(0.02, 0.022, 0.026) + glass * 0.2; }
  if (!lit) { return glass + c * 0.015 * hf(id * 37u); }
  var k = mix(0.55, 1.05, smoothstep(0.0, 1.0, uv.y));
  var cc = c;
  if (hf(id * 23u + 7u) < 0.05) {   // TV glow
    cc = mix(c, vec3f(0.35, 0.55, 1.0) * dot(c, vec3f(0.4)), 0.7) * (0.7 + 0.3 * sin(t * 6.0 + f32(id % 97u)) * sin(t * 2.3 + f32(id % 89u)));
  }
  let cur = hf(id * 17u + 5u);
  if (cur < 0.5) {   // curtains drawn across part of the window
    let side = select(uv.x, 1.0 - uv.x, cur < 0.25);
    let cov = 0.25 + 0.7 * hf(id * 19u + 6u);
    if (side < cov) { k *= 0.5; cc *= vec3f(1.0, 0.86, 0.7) * (0.88 + 0.12 * sin(uv.x * 70.0)); }
  }
  if (hf(id * 29u + 8u) < 0.18) { k *= 0.75 + 0.25 * step(0.45, fract(uv.y * 7.0)); }
  if (hf(id * 31u + 9u) < 0.25 && uv.y < 0.38 && abs(uv.x - hf(id * 41u)) < 0.16) { k *= 0.4; }
  return cc * k + glass * 0.2;
}
fn officeCol(uv: vec2f, id: u32, prm: f32, c: vec3f, N: vec3f, Vd: vec3f, t: f32) -> vec3f {
  let sec = iu(uv.x); let su = fract(uv.x);
  let run = iu(uv.x * 0.25);   // lit areas come in runs of a few sections
  var lit = hf(id * 7u + run * 131u) < prm && hf(id * 3u + sec * 17u) < 0.9;
  if (hf(id * 11u + run * 19u) < 0.06) {
    let ep = floor(t / 21.0 + hf(id + run));
    lit = hf(id * 13u + run * 7u + iu(ep) * 977u) < prm;
  }
  let glass = darkGlass(N, Vd, vec3f(0.004, 0.006, 0.01));
  if (!lit) { return glass + c * 0.025 * step(0.82, uv.y); }
  var k = 0.5 + 0.6 * smoothstep(0.45, 1.0, uv.y);
  k *= 0.8 + 0.2 * step(0.06, su);
  if (uv.y < 0.34) { k *= 0.5 + 0.35 * step(0.5, hf(id * 3u + sec * 5u + iu(su * 5.0))); }
  return c * k + glass * 0.3;
}
fn signFlicker(id: u32, t: f32) -> f32 {
  if (hf(id * 59u + 3u) < 0.35 && hf(id * 47u + iu(t / 4.0) * 977u) < 0.07) { return 0.25 + 0.75 * step(0.45, hf(id * 53u + iu(t * 15.0))); }
  return 1.0;
}
fn signCol(uv: vec2f, id: u32, style: u32, prm: f32, c: vec3f, t: f32, aa: vec2f) -> vec3f {
  var q = uv;
  if (style <= 1u) { if (prm > 0.0) { q.y += t * prm; } else if (prm < 0.0) { q.x += t * -prm; } }
  let fl = signFlicker(id, t);
  if (style <= 1u) {
    let cell = floor(q); let f = fract(q);
    let g = glyph(f, id * 7919u + iu(cell.x) * 131u + iu(cell.y) * 31u, aa);
    if (style == 0u) { return c * (0.06 + 0.04 * f.y + g * 1.05) * fl; }
    return c * (0.85 - 0.8 * g) * (0.8 + 0.2 * f.y) * fl;
  }
  if (style == 2u) {   // abstract light box: two-tone field, a ring, bar marks
    let c2 = c.zxy * 0.8 + c * 0.2;
    var cc = mix(c * 0.45, c2 * 0.6, smoothstep(0.1, 0.9, uv.x + 0.2 * uv.y));
    let ring = smoothstep(0.035, 0.0, abs(length((uv - vec2f(0.32, 0.56)) * vec2f(1.0, 1.3)) - 0.18));
    cc += c * ring * 1.1;
    cc += vec3f(dot(c, vec3f(0.3))) * step(0.62, uv.x) * step(uv.x, 0.9) * step(abs(uv.y - 0.5), 0.28) * step(0.45, fract(uv.y * 6.0)) * 0.8;
    return cc * fl;
  }
  if (style == 3u) {   // vending front: lit header, rows of goods, a tiny display
    var cc = c * 0.2;
    if (uv.y > 0.8) { cc = c * 0.95; }
    else if (uv.y > 0.3) {
      let g = vec2f(uv.x * 5.0, (uv.y - 0.3) / 0.5 * 3.0);
      let cell = floor(g);
      let it = box2(fract(g), vec2f(0.22, 0.12), vec2f(0.78, 0.8), aa * vec2f(5.0, 6.0));
      let ic = 0.5 + 0.5 * cos(6.2832 * (hf(id * 3u + iu(cell.x) + iu(cell.y) * 8u) + vec3f(0.0, 0.33, 0.67)));
      cc = mix(c * 0.75, ic * dot(c, vec3f(0.33)) * 0.9, it);
    } else if (uv.y > 0.12 && uv.y < 0.22 && uv.x > 0.6 && uv.x < 0.86) { cc = vec3f(0.5, 1.0, 0.7) * 0.7; }
    return cc * fl;
  }
  if (style == 4u) {   // LED chase along the strip
    let ph = uv.x + uv.y - t * abs(prm) * 4.0;
    let d = smoothstep(0.15, 0.5, fract(ph * 0.25)) * (1.0 - smoothstep(0.55, 0.9, fract(ph * 0.25)));
    return c * (0.35 + 0.75 * d);
  }
  // style 5: video screen — slow colour fields, a drifting light shape, a glyph ticker, scan lines, cuts
  let tt = t * 0.22 + f32(id % 61u) * 1.7;
  let ft = fract(tt);
  let a = sin(uv.x * 5.0 + tt * 2.0 + sin(uv.y * 3.0 + tt)) * 0.5 + 0.5;
  var cc = mix(c * 0.3, c.yzx * 0.75, a);
  let ctr = vec2f(0.5 + 0.3 * sin(tt * 1.3), 0.58 + 0.2 * cos(tt * 0.9));
  cc += c * smoothstep(0.28, 0.0, length((uv - ctr) * vec2f(1.0, 0.55))) * 1.1;
  if (uv.y < 0.22) {
    let gq = vec2f(uv.x * 9.0 + tt * 1.5, uv.y / 0.22);
    cc = c * 0.08 + c * glyph(fract(gq), id * 13u + iu(gq.x) * 7u, aa * vec2f(9.0, 4.5));
  }
  cc *= 0.9 + 0.1 * sin(uv.y * 260.0);
  cc *= 1.0 - 0.6 * smoothstep(0.965, 1.0, ft);
  return cc * fl;
}
fn lampCol(id: u32, style: u32, prm: f32, c: vec3f, t: f32) -> vec3f {
  if (style == 1u) {   // aviation beacon: a short bright pulse every ~1.4 s
    let p = fract(t * 0.7 + prm);
    return c * (0.06 + smoothstep(0.0, 0.04, p) * (1.0 - smoothstep(0.1, 0.25, p)));
  }
  if (style == 2u) { return c * (0.12 + 0.88 * step(0.5, fract(t * 0.9 + prm))); }   // crossing beacon
  if (style == 3u) {   // fluorescent: steady, with a rare stutter
    if (hf(id * 61u + iu(t / 6.0) * 31u) < 0.08) { return c * (0.3 + 0.7 * step(0.4, hf(id + iu(t * 18.0)))); }
  }
  return c;
}
@fragment fn fs_glow(v: GO) -> @location(0) vec4f {
  let aa = fwidth(v.uv);
  let cr = cross(dpdx(v.wp), dpdy(v.wp));
  let Vd = normalize(F.camPos.xyz - v.wp);
  var N = vec3f(0.0, 1.0, 0.0);
  if (dot(cr, cr) > 1e-24) { N = normalize(cr); }
  if (dot(N, Vd) < 0.0) { N = -N; }
  let id = u32(v.info.x + 0.5); let ms = u32(v.info.y + 0.5); let mode = ms / 16u; let style = ms % 16u; let prm = v.info.z;
  let t = F.camPos.w;
  let tb = tapBoost(v.wp);
  var c = vec3f(0.0);
  if (mode == 0u) { c = windowCol(v.uv, id, style, prm, v.col, N, Vd, t) * (1.0 + 0.35 * tb); }
  else if (mode == 1u) { c = officeCol(v.uv, id, prm, v.col, N, Vd, t) * (1.0 + 0.35 * tb); }
  else if (mode == 2u) { c = signCol(v.uv, id, style, prm, v.col, t, aa) * (1.0 + CU.misc.x + 1.6 * tb); }
  else { c = lampCol(id, style, prm, v.col, t) * (1.0 + 0.5 * CU.misc.x + 0.8 * tb); }
  return vec4f(fogMix(c, v.wp), 1.0);
}
// holographic panels: additive, scan lines, scrolling data, a bright frame, dropouts
@fragment fn fs_holo(v: GO) -> @location(0) vec4f {
  let aa = fwidth(v.uv);
  let id = u32(v.info.x + 0.5); let style = u32(v.info.y + 0.5) % 16u;
  let t = F.camPos.w;
  let uv = v.uv;
  let edge = min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y));
  var a = 0.07 + 0.8 * smoothstep(0.025, 0.0, edge) + 0.1 * smoothstep(0.12, 0.0, edge);
  if (style == 0u) {
    let rowF = uv.y * 16.0 + t * 0.7;
    let row = floor(rowF); let fr = fract(rowF);
    let len = 0.15 + 0.75 * hf(id * 7u + iu(row));
    a += 0.5 * step(0.1, uv.x) * step(uv.x, len) * step(0.3, fr) * step(fr, 0.72);
    let g = vec2f(uv.x * 4.0, rowF);
    a += 0.25 * glyph(fract(g), id * 3u + iu(g.x) + iu(row) * 17u, aa * vec2f(4.0, 16.0)) * step(len + 0.05, uv.x);
  } else if (style == 1u) {
    let g = vec2f(uv.x * 7.0, uv.y * 4.0 - t * 0.3);
    a += 0.45 * glyph(fract(g), id * 31u + iu(g.x) * 7u + iu(g.y) * 101u, aa * vec2f(7.0, 4.0)) * step(0.3, uv.y);
    a += 0.5 * smoothstep(0.015, 0.0, abs(length((uv - vec2f(0.5, 0.15)) * vec2f(1.0, 2.0)) - fract(t * 0.35) * 0.45));
  } else {
    a += 0.6 * glyph(uv, id * 17u + iu(t / 3.0), aa);
  }
  a *= 0.72 + 0.28 * sin(uv.y * 180.0 - t * 5.0);
  a *= 0.9 + 0.1 * sin(t * 17.0 + uv.y * 30.0);
  if (hf(id * 3u + iu(t * 10.0)) < 0.03) { a *= 0.35; }
  a *= 1.0 + CU.misc.x + 1.5 * tapBoost(v.wp);
  let fk = exp(-pow(length(v.wp - F.camPos.xyz) * F.fog.w, 2.0));
  return vec4f(v.col * a * fk, 0.0);
}
`;

const VEH_WGSL = /* wgsl */`
struct VO { @builtin(position) pos: vec4f, @location(0) wp: vec3f, @location(1) n: vec3f, @location(2) col: vec3f, @location(3) @interpolate(flat) info: vec4f, @location(4) @interpolate(flat) tint: vec3f };
@vertex fn vs_veh(@location(0) p: vec3f, @location(1) n: vec3f, @location(2) uv: vec2f, @location(3) c: vec3f, @builtin(instance_index) ii: u32) -> VO {
  let a = CU.veh[ii * 2u]; let b = CU.veh[ii * 2u + 1u];
  let cs = cos(a.w); let sn = sin(a.w);
  var o: VO;
  o.wp = a.xyz + vec3f(p.x * cs + p.z * sn, p.y, -p.x * sn + p.z * cs);
  o.n = vec3f(n.x * cs + n.z * sn, n.y, -n.x * sn + n.z * cs);
  o.col = c; o.info = vec4f(uv, b.w, f32(ii)); o.tint = b.rgb;
  o.pos = F.viewProj * vec4f(o.wp, 1.0);
  return o;
}
@fragment fn fs_veh(v: VO, @builtin(front_facing) ff: bool) -> @location(0) vec4f {
  if (slabSd(v.wp.xz) > 0.0) { discard; }   // vehicles are cut cleanly at the block sides
  var N = normalize(v.n); if (!ff) { N = -N; }
  let Vd = normalize(F.camPos.xyz - v.wp);
  let t = F.camPos.w;
  let body = v.info.x > 0.5;
  let em = u32(v.info.y + 0.5);
  let flash = v.info.z;
  var s: Surf;
  s.base = select(v.col, v.col * v.tint, body);
  s.rough = select(0.18, 0.3, body); s.metal = 0.0; s.cc = select(0.5, 0.8, body); s.ccr = 0.06; s.spec = 1.0;
  if (em > 0u) { s.base = vec3f(0.02); }
  let sh = shadowAt(v.wp, N, v.pos.xy);
  var c = shadeLit(v.wp, N, Vd, s, sh);
  let ph = v.info.w * 0.37;
  if (em == 1u) { c += vec3f(1.0, 0.92, 0.8) * (5.0 + flash * 26.0 * step(0.45, fract(t * 6.0))); }
  else if (em == 2u) { c += vec3f(1.0, 0.07, 0.04) * 3.5; }
  else if (em == 3u || em == 6u) { c += v.col; }
  else if (em == 4u) { c += vec3f(1.0, 0.1, 0.06) * 12.0 * step(0.85, fract(t * 1.1 + ph)); }
  else if (em == 5u) { c += vec3f(0.1, 1.0, 0.3) * 12.0 * step(0.85, fract(t * 1.1 + ph + 0.5)); }
  return vec4f(fogMix(c, v.wp), 1.0);
}
`;

// steam puffs over the vents (premultiplied alpha) and headlight pools on the road (additive, alpha 0)
const PART_WGSL = /* wgsl */`
struct PO { @builtin(position) pos: vec4f, @location(0) uv: vec2f, @location(1) col: vec3f, @location(2) a: f32, @location(3) @interpolate(flat) kind: f32, @location(4) wp: vec3f };
@vertex fn vs_p(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> PO {
  var cs = array<vec2f, 6>(vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, 1.0));
  let cv = cs[vi];
  let t = F.camPos.w;
  let nSteam = u32(CU.slab.w) * ${PER_VENT}u;
  var o: PO;
  o.uv = cv;
  if (ii < nSteam) {
    let vent = CU.vents[ii / ${PER_VENT}u];
    let r1 = hf(ii * 5u + 1u); let r2 = hf(ii * 5u + 2u); let r3 = hf(ii * 5u + 3u); let r4 = hf(ii * 5u + 4u); let r5 = hf(ii * 5u + 5u);
    let s = fract(t * (0.13 + 0.08 * r1) + r2);
    let k = vent.w;
    var P = vent.xyz + vec3f(0.0, CU.misc.y, 0.0);
    P += vec3f((r4 - 0.5) * 0.008 + 0.035 * s * s * k + 0.006 * s * sin(t * 0.7 + r5 * 20.0), (0.05 + 0.07 * r3) * k * s, (r5 - 0.5) * 0.008 + 0.01 * s * sin(t * 0.5 + r1 * 10.0));
    let size = (0.004 + 0.022 * s) * (0.6 + 0.6 * r3) * sqrt(k);
    let toCam = normalize(F.camPos.xyz - P);
    var Rt = cross(vec3f(0.0, 1.0, 0.0), toCam);
    if (length(Rt) < 1e-4) { Rt = vec3f(1.0, 0.0, 0.0); }
    Rt = normalize(Rt);
    let Up = cross(toCam, Rt);
    let rot = r1 * 6.28 + t * 0.2 * (r2 - 0.5);
    let q = vec2f(cv.x * cos(rot) - cv.y * sin(rot), cv.x * sin(rot) + cv.y * cos(rot));
    o.wp = P + (Rt * q.x + Up * q.y) * size;
    var sf: Surf; sf.base = vec3f(1.0); sf.rough = 1.0; sf.metal = 0.0; sf.cc = 0.0; sf.ccr = 1.0; sf.spec = 0.0;
    o.col = vec3f(0.78, 0.8, 0.84) * (irradiance(vec3f(0.0, 1.0, 0.0)) * 0.55 + localLights(P, toCam, toCam, sf) * 1.4 + vec3f(0.02));
    o.a = 0.2 * smoothstep(0.0, 0.12, s) * (1.0 - smoothstep(0.4, 1.0, s));
    o.kind = 0.0;
  } else if (ii >= nSteam + u32(CU.misc.z)) {
    // a light's reflection on the wet road: a streak from below the source toward the camera
    let k = ii - nSteam - u32(CU.misc.z);
    let a = CU.refl[k * 2u]; let c = CU.refl[k * 2u + 1u];
    let d = normalize(F.camPos.xz - a.xz + vec2f(1e-5, 0.0));
    let dir = vec3f(d.x, 0.0, d.y); let side = vec3f(-d.y, 0.0, d.x);
    let wob = 0.0015 * sin(t * 1.3 + f32(k) * 2.1 + cv.x * 3.0);
    o.wp = a.xyz + dir * (cv.x * 0.5 + 0.5) * a.w + side * (cv.y * 0.0075 + wob);
    o.col = c.rgb; o.a = 1.0; o.kind = 2.0;
  } else {
    // a soft pool of headlight on the wet road ahead of a road vehicle
    let vi2 = ii - nSteam;
    let a = CU.veh[vi2 * 2u]; let b = CU.veh[vi2 * 2u + 1u];
    let fwd = vec3f(cos(a.w), 0.0, -sin(a.w));
    let side = vec3f(-fwd.z, 0.0, fwd.x);
    let ctr = vec3f(a.x, a.y + 0.0011, a.z) + fwd * 0.085;
    o.wp = ctr + fwd * cv.x * 0.055 + side * cv.y * 0.024;
    o.col = vec3f(1.0, 0.86, 0.66) * (1.0 + b.w * 4.0);
    o.a = 1.0;
    o.kind = 1.0;
  }
  o.pos = F.viewProj * vec4f(o.wp, 1.0);
  return o;
}
@fragment fn fs_p(v: PO) -> @location(0) vec4f {
  let r2 = dot(v.uv, v.uv);
  if (v.kind < 0.5) {
    var a = v.a * exp(-r2 * 3.0) * sat(1.0 - r2);
    let sceneD = linDepth(opaqueDepthAt(v.pos.xy));
    a *= sat((sceneD - linDepth(v.pos.z)) / 0.03);
    if (a < 0.002) { discard; }
    return vec4f(fogMix(v.col, v.wp) * a, a);
  }
  if (slabSd(v.wp.xz) > 0.0) { discard; }
  if (v.kind > 1.5) {
    // streak: strongest near the source, broken up by ripples, only on the asphalt
    if (v.wp.z < 0.006 || v.wp.z > 0.394) { discard; }
    let along = v.uv.x * 0.5 + 0.5;
    let rip = 0.6 + 0.4 * sin(along * 55.0 + F.camPos.w * 2.0 + v.wp.x * 90.0);
    let f2 = pow(1.0 - along, 1.6) * exp(-v.uv.y * v.uv.y * 3.5) * smoothstep(0.0, 0.08, along) * rip;
    if (f2 < 0.003) { discard; }
    let fk2 = exp(-pow(length(v.wp - F.camPos.xyz) * F.fog.w, 2.0));
    return vec4f(v.col * f2 * 0.3 * fk2 * (1.0 + CU.misc.x), 0.0);
  }
  let fall = exp(-r2 * 2.2) * (1.0 - smoothstep(0.7, 1.0, sqrt(r2))) * (0.55 + 0.45 * (0.5 - 0.5 * v.uv.x));
  if (fall < 0.003) { discard; }
  let fk = exp(-pow(length(v.wp - F.camPos.xyz) * F.fog.w, 2.0));
  return vec4f(v.col * fall * 0.16 * fk, 0.0);
}
`;

// ───────────────────────────── createCyberCity ─────────────────────────────
/**
 * Build the cyber city diorama into `scene`.
 * opts: seed (3), floor (true), environment (true), autoUpdate (true), traffic (1; 0 = no vehicles), steam (1; 0 = off),
 *       extended (false: true drops the block-only floor, cut sides and bottom cap and lets traffic run past the old
 *       border), extend (fn(city): appends more geometry to the city batches before the meshes are made; used by
 *       scenes/cyber-city-extended.js)
 * Returns { update(t, dt), onPointer(event, viewport) -> false, dispose(), items, lights, ready, dims, vertexCount }.
 */
export function createCyberCity(engine, scene, opts = {}) {
  const seed = opts.seed ?? 3;
  const base = D.base;
  const dev = engine.device;
  const items = [], lights = [], ownBuffers = [], meshes = [];
  const add = (m, mat, tr) => { const it = scene.add(m, mat, tr); items.push(it); meshes.push(m); return it; };

  // ── static geometry ──
  const { terrain, skirt } = buildTerrain(seed);
  const city = buildCity(seed);
  buildStreetAndFront(city);
  // extended background (scenes/cyber-city-extended.js): more of the same city appended to the same batches (same
  // materials, same glow shader) before the meshes are made; the block's own content above is untouched
  if (typeof opts.extend === 'function') opts.extend(city);
  // extended: the same world without the block-only parts (floor, cut sides and bottom cap); traffic runs on past the
  // old border (a longer wrap, the same density) and is cut only far outside the view
  const ext = !!opts.extended;
  const cycle = ext ? CYCLE * 1.8 : CYCLE, clipW = ext ? cycle / 2 : D.slab.width / 2;
  if (opts.environment !== false) { scene.setEnvironment(CYBER_CITY_ENV); if (scene.shadow) scene.shadow.softness = 2.6; }
  if (opts.floor !== false && !ext) add(E.plane({ width: 240, depth: 240 }), { color: '#07090D', roughness: 1, specular: 0, castShadow: false });
  add(terrain, { color: '#FFFFFF', roughness: 0.3, specular: 0.85, clearcoat: 0.55, clearcoatRoughness: 0.08 }, { position: [0, base, 0] });
  if (!ext) add(skirt, { color: '#FFFFFF', roughness: 0.9, specular: 0.4 }, { position: [0, base, 0] });
  const MATS = {
    wall: { color: '#FFFFFF', roughness: 0.8, specular: 0.55 },
    roof: { color: '#FFFFFF', roughness: 0.9, specular: 0.4 },
    metal: { color: '#FFFFFF', roughness: 0.45, metal: 0.25, specular: 0.8 },
    glass: { color: '#FFFFFF', roughness: 0.06, specular: 1, clearcoat: 1, clearcoatRoughness: 0.03 },
    mark: { color: '#FFFFFF', roughness: 0.45, specular: 0.7, clearcoat: 0.35, clearcoatRoughness: 0.15 },
    plant: { color: '#FFFFFF', roughness: 0.8, specular: 0.35 },
    cloth: { color: '#FFFFFF', roughness: 0.85, specular: 0.4, doubleSided: true },
  };
  for (const k of Object.keys(MATS)) if (!city.B[k].empty) add(city.B[k].mesh(), MATS[k], { position: [0, base, 0] });
  const glowMesh = city.GL.mesh(), holoMesh = city.HO.mesh();

  // ── vehicles: road traffic, the monorail, drones ──
  const R = rng(seed + 91);
  const TINTS = { car: ['#C8CCD0', '#2A2E36', '#E6E6E2', '#6A1E22', '#20344E', '#8A8E92', '#3E4A3A', '#B8A890'], taxi: ['#C23A2E', '#2E8A86', '#E2C24A'], van: ['#E4E2DC', '#5A6670', '#2E3A4A'], bus: ['#E6E2D6'] };
  const road = [];
  if ((opts.traffic ?? 1) > 0) {
    LANES.forEach(([z, dir, speed], li) => {
      const n = (li === 1 || li === 2 ? 4 : 3) + (ext ? (li === 1 || li === 2 ? 3 : 2) : 0);
      for (let i = 0; i < n; i++) {
        let type = R() < 0.62 ? 'car' : R() < 0.6 ? 'taxi' : 'van';
        if (i === 0 && (li === 0 || li === 3)) type = 'bus';
        road.push({ type, z, dir, speed: speed * R.r(0.95, 1.05), x0: (i / n) * cycle + R.r(0, 0.25), tint: col(R.pick(TINTS[type])), flash: 0 });
      }
    });
  }
  const ORDER = ['car', 'taxi', 'van', 'bus'];
  road.sort((a, b) => ORDER.indexOf(a.type) - ORDER.indexOf(b.type));
  const trains = (opts.traffic ?? 1) > 0 ? [0, 1, 2].map((k) => ({ type: 'train', k, tint: col(k === 1 ? '#E8ECEE' : '#DCE2E6') })) : [];
  const drones = (opts.traffic ?? 1) > 0 ? [
    { type: 'drone', c: [-0.45, 1.15, -0.35], r: [0.22, 0.05, 0.12], w: [0.21, 0.37, 0.17], ph: 0 },
    { type: 'drone', c: [0.55, 0.95, -0.3], r: [0.18, 0.04, 0.1], w: [0.26, 0.41, 0.2], ph: 2 },
    { type: 'cargo', c: [0.1, 0.78, 0.6], r: [0.5, 0.03, 0.22], w: [0.11, 0.3, 0.13], ph: 4 },
  ].map((d) => ({ ...d, tint: col('#8A6A44') })) : [];
  const inst = [...road, ...trains, ...drones].slice(0, MAXV);
  const vMeshes = {}, ranges = [];
  for (let i = 0; i < inst.length; i++) {
    const t = inst[i].type;
    if (!vMeshes[t]) { vMeshes[t] = vehicleMesh(t); meshes.push(vMeshes[t]); }
    const last = ranges[ranges.length - 1];
    if (last && last.type === t) last.count++; else ranges.push({ type: t, first: i, count: 1 });
  }

  // ── uniforms ──
  const vents = city.vents.slice(0, MAX_VENTS);
  const steamOn = (opts.steam ?? 1) > 0;
  const refl = city.refl.slice(0, MAX_REFL);
  const CU = new Float32Array(12 + MAX_VENTS * 4 + MAXV * 8 + MAX_REFL * 8);
  CU.set([0, base, road.length, refl.length], 0);
  CU.set([0, 0, -100, 0], 4);
  CU.set([ext ? clipW : D.slab.width / 2, D.slab.depth / 2, ext ? 0.01 : D.slab.radius, steamOn ? vents.length : 0], 8);
  vents.forEach((v, i) => CU.set(v, 12 + i * 4));
  const VOFF = 12 + MAX_VENTS * 4, ROFF = VOFF + MAXV * 8;
  refl.forEach(([x, z, c, len], i) => CU.set([x, base + G + 0.0012, z, len, c[0], c[1], c[2], 0], ROFF + i * 8));
  const cuBuf = dev.createBuffer({ label: 'cyber-city', size: CU.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  ownBuffers.push(cuBuf);
  const S = GPUShaderStage;
  const cuLayout = dev.createBindGroupLayout({ label: 'cyber-city', entries: [{ binding: 0, visibility: S.VERTEX | S.FRAGMENT, buffer: { type: 'uniform' } }] });
  const cuBG = dev.createBindGroup({ layout: cuLayout, entries: [{ binding: 0, resource: { buffer: cuBuf } }] });

  // ── local lights (8 at most) ──
  const A = city.anchors, L = (o) => { const l = scene.addLight(o); lights.push(l); return l; };
  const lit = [];
  const arc = ext ? clipW : 1.05;   // the shop arcade runs on along the extended street
  lit.push({ l: L({ type: 'line', position: [-arc, base + G + 0.05, -0.095], end: [arc, base + G + 0.05, -0.095], color: '#FFB878', intensity: 0.05, radius: 0.22, size: 0.01 }), k: 0.05 });
  lit.push({ l: L({ type: 'line', position: [0.14, base + G + 0.12, 0.82], end: [0.98, base + G + 0.12, 0.82], color: '#FFC890', intensity: 0.05, radius: 0.2, size: 0.01 }), k: 0.05 });
  const signLight = (a, hex, k, haze = 0) => { if (!a) return; lit.push({ l: L({ type: 'point', position: [a[0], a[1] + base, a[2]], color: hex, intensity: k, radius: 0.32, size: 0.012, haze, hazeRadius: 0.08 }), k }); };
  signLight(A.signT1, '#45DDF5', 0.06, 0.25);
  signLight(A.signM, '#F04AA8', 0.05);
  signLight(A.stall, '#FFB048', 0.05);
  signLight(A.holoA, '#56D8FF', 0.04, 0.3);
  const trainLight = trains.length ? L({ type: 'line', position: [0, base + RAIL.top - 0.03, RAIL.z], end: [0.3, base + RAIL.top - 0.03, RAIL.z], color: '#CFE4FF', intensity: 0, radius: 0.2, size: 0.01 }) : null;
  const honkLight = L({ type: 'point', position: [0, base + G + 0.02, 0.2], color: '#FFF0D8', intensity: 0, radius: 0.3, size: 0.01 });

  // ── pipelines ──
  const report = (m) => { E.gpuErrors.push('cyber-city: ' + m); console.error('[cyber-city] ' + m); };
  const compile = async (label, code) => {
    const mod = dev.createShaderModule({ label, code });
    const info = await mod.getCompilationInfo();
    let bad = false;
    for (const m of info.messages) { const s = `${label} wgsl ${m.type} L${m.lineNum}:${m.linePos} ${m.message}`; if (m.type === 'error') { bad = true; report(s); } else console.warn('[cyber-city] ' + s); }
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
  let disposed = false, glowPipe = null, holoPipe = null, vehPipe = null, partPipe = null;
  const opaqueDesc = (mod, vs, fs) => ({
    layout: dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.frame, cuLayout] }),
    vertex: { module: mod, entryPoint: vs, buffers: [E.VERTEX_LAYOUT] },
    fragment: { module: mod, entryPoint: fs, targets: [{ format: engine.formats.color }] },
    primitive: { cullMode: 'none' },
    depthStencil: { format: engine.formats.depth, depthWriteEnabled: true, depthCompare: 'less' },
    multisample: { count: engine.formats.sampleCount },
  });
  const transDesc = (mod, vs, fs, blend, buffers) => ({
    layout: dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.frame, cuLayout, engine.layouts.trans] }),
    vertex: { module: mod, entryPoint: vs, buffers },
    fragment: { module: mod, entryPoint: fs, targets: [{ format: engine.formats.color, blend }] },
    primitive: { cullMode: 'none' },
    depthStencil: { format: engine.formats.depth, depthWriteEnabled: false, depthCompare: 'less' },
    multisample: { count: engine.formats.sampleCount },
  });
  const ADD = { color: { srcFactor: 'one', dstFactor: 'one', operation: 'add' }, alpha: { srcFactor: 'zero', dstFactor: 'one', operation: 'add' } };
  const PREMUL = { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' }, alpha: { srcFactor: 'zero', dstFactor: 'one', operation: 'add' } };
  const jobs = [];
  jobs.push((async () => {
    const mod = await compile('cyber-glow', E.WGSL.frame + CITY_COMMON + GLOW_WGSL);
    if (!mod) return false;
    glowPipe = await makePipe('cyber-glow', opaqueDesc(mod, 'vs_glow', 'fs_glow'));
    const tmod = await compile('cyber-holo', E.WGSL.frame + E.WGSL.trans + CITY_COMMON + GLOW_WGSL);
    if (tmod) holoPipe = await makePipe('cyber-holo', transDesc(tmod, 'vs_glow', 'fs_holo', ADD, [E.VERTEX_LAYOUT]));
    if (!disposed) scene.changed();
    return !!glowPipe && !!holoPipe;
  })());
  if (inst.length) jobs.push((async () => {
    const mod = await compile('cyber-vehicles', E.WGSL.frame + CITY_COMMON + VEH_WGSL);
    if (!mod) return false;
    vehPipe = await makePipe('cyber-vehicles', opaqueDesc(mod, 'vs_veh', 'fs_veh'));
    if (!disposed) scene.changed();
    return !!vehPipe;
  })());
  jobs.push((async () => {
    const mod = await compile('cyber-particles', E.WGSL.frame + E.WGSL.trans + CITY_COMMON + PART_WGSL);
    if (!mod) return false;
    partPipe = await makePipe('cyber-particles', transDesc(mod, 'vs_p', 'fs_p', PREMUL, []));
    if (!disposed) scene.changed();
    return !!partPipe;
  })());
  const ready = Promise.all(jobs).then((r) => r.every(Boolean));

  // ── hooks ──
  const gpu = new Map();
  const gpuMesh = (m) => { let g = gpu.get(m); if (!g) { g = engine.upload(m); gpu.set(m, g); } return g; };
  meshes.push(glowMesh, holoMesh);
  const nPart = () => (steamOn ? vents.length * PER_VENT : 0) + road.length + refl.length;
  const prevOpaque = scene.onOpaque, prevTrans = scene.onTransparent;
  const onOpaque = (ctx) => {
    if (prevOpaque) prevOpaque(ctx);
    if (disposed) return;
    const p = ctx.pass;
    if (glowPipe && glowMesh.indices.length) {
      const g = gpuMesh(glowMesh);
      p.setPipeline(glowPipe);
      p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, cuBG);
      p.setVertexBuffer(0, g.vb); p.setIndexBuffer(g.ib, 'uint32'); p.drawIndexed(g.count);
    }
    if (vehPipe) {
      p.setPipeline(vehPipe);
      p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, cuBG);
      for (const r of ranges) {
        const g = gpuMesh(vMeshes[r.type]);
        p.setVertexBuffer(0, g.vb); p.setIndexBuffer(g.ib, 'uint32'); p.drawIndexed(g.count, r.count, 0, 0, r.first);
      }
    }
  };
  const onTransparent = (ctx) => {
    if (prevTrans) prevTrans(ctx);
    if (disposed) return;
    const p = ctx.pass;
    if (holoPipe && holoMesh.indices.length) {
      const g = gpuMesh(holoMesh);
      p.setPipeline(holoPipe);
      p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, cuBG); p.setBindGroup(2, ctx.bindGroups.trans);
      p.setVertexBuffer(0, g.vb); p.setIndexBuffer(g.ib, 'uint32'); p.drawIndexed(g.count);
    }
    if (partPipe && nPart() > 0) {
      p.setPipeline(partPipe);
      p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, cuBG); p.setBindGroup(2, ctx.bindGroups.trans);
      p.draw(6, nPart());
    }
  };
  scene.onOpaque = onOpaque; scene.onTransparent = onTransparent;

  // ── per frame ──
  let lastT = 0, pulse = 0, tap = null, honk = null;
  const wrap = (x) => { const h = cycle / 2; return ((((x + h) % cycle) + cycle) % cycle) - h; };
  const place = (t) => {
    let i = 0;
    for (const v of road) {
      const x = wrap(v.x0 + v.dir * v.speed * t);
      v.pos = [x, base + G, v.z];
      v.yaw = v.dir > 0 ? 0 : Math.PI;
      CU.set([...v.pos, v.yaw, ...v.tint, v.flash], VOFF + i * 8); i++;
    }
    const s = ext ? ((t * 0.3 + 1.2) % (cycle + 3.4)) - clipW - 0.6 : ((t * 0.3 + 1.2) % 4.4) - 1.75;   // train head position: crosses the block, then a pause off-block
    for (const tr of trains) {
      tr.pos = [s - tr.k * 0.172, base + RAIL.top, RAIL.z];
      CU.set([...tr.pos, 0, ...tr.tint, 0], VOFF + i * 8); i++;
    }
    if (trainLight) {
      const x0 = Math.max(-clipW + 0.03, s - 0.5), x1 = Math.min(clipW - 0.03, s);
      const on = x1 > x0 + 0.02 ? 1 : 0;
      trainLight.position = [x0, base + RAIL.top - 0.03, RAIL.z];
      trainLight.end = [Math.max(x1, x0 + 0.001), base + RAIL.top - 0.03, RAIL.z];
      trainLight.intensity = 0.012 * on;
    }
    for (const d of drones) {
      const ph = d.ph, w = d.w;
      const p = [d.c[0] + d.r[0] * Math.sin(t * w[0] + ph), d.c[1] + d.r[1] * Math.sin(t * w[1] + ph * 1.3), d.c[2] + d.r[2] * Math.sin(t * w[2] * 2 + ph * 0.7)];
      const vx = d.r[0] * w[0] * Math.cos(t * w[0] + ph), vz = d.r[2] * w[2] * 2 * Math.cos(t * w[2] * 2 + ph * 0.7);
      CU.set([p[0], p[1] + base, p[2], Math.atan2(-vz, vx), ...d.tint, 0], VOFF + i * 8); i++;
    }
  };
  const update = (t, dt) => {
    if (disposed) return;
    if (dt == null) dt = 1 / 60;
    dt = Math.min(Math.max(dt, 0), 0.1);
    lastT = t;
    pulse *= Math.exp(-2.2 * dt);
    if (honk) {
      honk.time -= dt;
      honk.v.flash = honk.time > 0 ? 1 : 0;
      if (honk.time <= 0) honk = null;
    }
    place(t);
    if (honk) {
      const v = honk.v, f = v.dir;
      honkLight.position = [v.pos[0] + f * 0.06, base + G + 0.02, v.pos[2]];
      honkLight.intensity = 0.05 * (Math.sin(t * 37.7) > -0.2 ? 1 : 0.2);
    } else honkLight.intensity = 0;
    for (const s of lit) s.l.intensity = s.k * (1 + pulse * 1.5);
    CU[0] = pulse;
    if (tap) { CU[4] = tap[0]; CU[5] = tap[1]; CU[6] = tap[2]; CU[7] = tap[3]; }
    dev.queue.writeBuffer(cuBuf, 0, CU);
  };
  place(0);
  dev.queue.writeBuffer(cuBuf, 0, CU);
  const prevUpdate = scene.update;
  if (opts.autoUpdate !== false) scene.update = (t, dt) => { if (prevUpdate) prevUpdate(t, dt); update(t, dt); };

  // ── pointer: tap = a ripple of light through the signs + the nearest vehicle honks ──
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
    if (!ray) return false;
    const [a, b] = ray, d = V.norm(V.sub(b, a));
    const Y = base + G + 0.02, k = Math.abs(d[1]) > 1e-6 ? (Y - a[1]) / d[1] : -1;
    const hit = k > 0 ? V.add(a, V.scale(d, k)) : V.add(a, V.scale(d, 8));
    tap = [hit[0], hit[2], lastT, 1.4];
    pulse = Math.min(1.2, pulse + 0.6);
    // nearest road vehicle to the ray
    let best = null, bd = 0.3;
    for (const v of road) {
      if (!v.pos || Math.abs(v.pos[0]) > clipW - 0.03) continue;
      const w = V.sub(v.pos, a), proj = V.dot(w, d), dist = V.len(V.sub(w, V.scale(d, proj)));
      if (dist < bd) { bd = dist; best = v; }
    }
    if (best) honk = { v: best, time: 1.1 };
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
    if (opts.autoUpdate !== false && scene.update !== prevUpdate) scene.update = prevUpdate || null;
    for (const b of ownBuffers) b.destroy();
    for (const m of meshes) { try { const g = engine.upload(m); g.vb.destroy(); g.ib.destroy(); } catch { } }
    scene.changed();
  };

  let vertexCount = 0;
  for (const m of meshes) vertexCount += m.positions.length / 3;
  return { update, onPointer, dispose, items, lights, ready, dims: D, vertexCount };
}

/** Internals for offline checks (no GPU needed). */
export const _cyberCityInternal = { buildCity, buildStreetAndFront, buildTerrain, terrainPaint, vehicleMesh, GLOW_WGSL, VEH_WGSL, PART_WGSL, CITY_COMMON, STREET };
