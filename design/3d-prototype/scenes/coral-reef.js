// Civilight 3D prototype — biome preset "산호초 지대" (coral reef zone).
// A full-height rounded-square water CUBE like the aquarium (2.3 × 2.3 footprint, corner 0.24, height 2.3, water to the
// very top, clear glass-like sides, no plinth, only the soft contact shadow on the unseen floor). Inside: an uneven
// reef floor (sand channels between coral heads, a reef ridge with a drop-off and spur-and-groove sand fingers, rock
// outcrops and a back pinnacle overgrown with coral), and a dense, varied, clustered reef community:
//   staghorn thickets, bushy corymbose colonies, table corals, foliose cups, brain corals (meandering grooves in the
//   geometry), pillar corals, barrel and tube sponges, sea fans, soft tree corals, leather corals, anemones with
//   swaying tentacles (and their clownfish), zoanthid carpets, giant clams, urchins, starfish and seagrass meadows.
// Life: a blue chromis school and an orange anthias school (CPU boids, instanced), a few larger reef fish, a spotted
// eagle ray gliding overhead and rising bubbles. Motion: fans, soft corals, anemones and seagrass sway in the vertex
// shader (one shared surge), caustics and light shafts animate in the water shader. The water body is drawn through
// the transparent hook: screen-space refraction, Beer-Lambert absorption, height-dependent in-scatter (bright teal
// under the surface, deep navy at the floor), downwelling darkening with depth, caustics and marched light shafts.
//
//   import { createCoralReef, CORAL_REEF_DIMS } from './scenes/coral-reef.js';
//   const reef = createCoralReef(engine, scene, { seed: 7 });
//   stage.addEventListener('pointerdown', (e) => reef.onPointer(e, vp));   // a tap scatters fish + bubble burst
//   reef.dispose();
//
// onPointer(event, viewport) reacts to 'pointerdown' on the cube (fish flee from the tap ray, a burst of bubbles rises
// from where the ray meets the reef) and returns true only when opts.capturePointer is set; by default it returns
// false so the same drag still orbits the camera (the cube fills the view, capturing would block orbiting).
// createCoralReef chains scene.update unless opts.autoUpdate === false; then call reef.update(t, dt) yourself.
// Everything only moves while the viewport renders; make it live (engine.focus(vp) / live: true).

import * as E from '../engine.js';
import { COAST_DIMS } from './coast.js';

const V = E.vec3, M4 = E.mat4;

// ───────────────────────────── layout (world units) ─────────────────────────────
export const CORAL_REEF_DIMS = {
  slab: { ...COAST_DIMS.slab },   // 2.3 × 2.3 square footprint, corner 0.24 (cards match the coast)
  base: COAST_DIMS.base,          // block bottom (tiny lift against z-fighting)
  height: COAST_DIMS.slab.width,  // full cube: height = width = depth (2.3)
  level: COAST_DIMS.slab.width,   // water fills the cube to the very top
  inset: 0.006,                   // floor sits this far inside the glass
  floorGrid: 176, waterGrid: 72,
};

export const CORAL_REEF_PALETTE = {
  water: '#2A86BE',      // colour light keeps after ~1 unit of water
  scatTop: '#1A6CA4',    // in-scatter right under the surface (bright teal-blue)
  scatLow: '#062544',    // in-scatter at the floor (deep navy)
  glass: '#CFE9E2',
  sand: '#D8CAA4', sandDark: '#BBA884', cut: '#A8957A',
  rubble: '#6E6070', coralline: '#C2668E', algae: '#5E7448',
  rock: '#5E5860', floor: '#0B1826',
};

export const CORAL_REEF_ENV = {
  skyTop: '#06182C', skyHorizon: '#2C4762', ground: '#08131F', fog: 0.03, fogColor: '#13283F',
  sunDir: [0.3, 0.92, 0.24], sunColor: '#F2FAFF',
};

const MAX_FISH = 72, MAX_BUB = 160;
const SURGE = V.norm([0.62, 0, 0.78]);   // direction of the back-and-forth swell over the reef (fans face it broadside)

// material ids for the reef shader (uv.y = id + phase)
const MAT = { coral: 0, plate: 1, brain: 2, pillar: 3, sponge: 4, fan: 5, soft: 6, tentacle: 7, grass: 8, misc: 9, leather: 10, mantle: 11, polyp: 12 };

// ───────────────────────────── helpers ─────────────────────────────
const cl = (x) => Math.max(0, Math.min(1, x));
const sm = (a, b, x) => { const t = cl((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const mul3 = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const lin = (h) => E.color(h).slice(0, 3);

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
  const m = { positions: P instanceof Float32Array ? P : new Float32Array(P), normals: N instanceof Float32Array ? N : new Float32Array(N),
    uvs: U instanceof Float32Array ? U : new Float32Array(U), colors: C instanceof Float32Array ? C : new Float32Array(C), indices: I instanceof Uint32Array ? I : new Uint32Array(I) };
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
/** Flip triangles so their winding agrees with the summed vertex normals (front_facing then matches the normal). */
function orientByNormals(P, N, I) {
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2];
    const vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    const gx = uy * vz - uz * vy, gy = uz * vx - ux * vz, gz = ux * vy - uy * vx;
    const nx = N[a] + N[b] + N[c], ny = N[a + 1] + N[b + 1] + N[c + 1], nz = N[a + 2] + N[b + 2] + N[c + 2];
    if (gx * nx + gy * ny + gz * nz < 0) { const tmp = I[t + 1]; I[t + 1] = I[t + 2]; I[t + 2] = tmp; }
  }
}
/** Rect grid (n × n cells) pulled into a rounded footprint: corner positions, boundary ring and quad indices. */
function footprintGrid(n, hw, hd, r) {
  const dx = (hw * 2) / n, dz = (hd * 2) / n, gx = [], gz = [];
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) {
    const [x, z] = rrProject(-hw + i * dx, -hd + j * dz, hw, hd, r); gx.push(x); gz.push(z);
  }
  const ring = [];
  for (let i = 0; i <= n; i++) ring.push(i);
  for (let j = 1; j <= n; j++) ring.push(j * (n + 1) + n);
  for (let i = n - 1; i >= 0; i--) ring.push(n * (n + 1) + i);
  for (let j = n - 1; j >= 1; j--) ring.push(j * (n + 1));
  const quads = [];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const q = j * (n + 1) + i; quads.push(q, q + 1, q + n + 2, q, q + n + 2, q + n + 1);
  }
  return { gx, gz, ring, quads, dx, dz };
}

/** Growable world-space geometry buffer (positions, normals, uv, colour, indices). */
class Geo {
  constructor() { this.P = []; this.N = []; this.U = []; this.C = []; this.I = []; }
  get count() { return this.P.length / 3; }
  v(p, n, u0, u1, c) { this.P.push(p[0], p[1], p[2]); this.N.push(n[0], n[1], n[2]); this.U.push(u0, u1); this.C.push(c[0], c[1], c[2]); return this.P.length / 3 - 1; }
  tri(a, b, c) { this.I.push(a, b, c); }
  /** Append an engine mesh through matrix M; col(p, n, i) -> rgb overrides colours; uv = [u0, u1] or fn. */
  mesh(m, M, col, uv) {
    const b = this.count, P = m.positions, Nn = m.normals, nm = M ? M4.transpose(M4.invert(M)) : null;
    for (let i = 0; i < P.length; i += 3) {
      let p = [P[i], P[i + 1], P[i + 2]], n = [Nn[i], Nn[i + 1], Nn[i + 2]];
      const lp = p, ln = n;
      if (M) {
        p = M4.transformPoint(M, p);
        n = V.norm([nm[0] * n[0] + nm[4] * n[1] + nm[8] * n[2], nm[1] * n[0] + nm[5] * n[1] + nm[9] * n[2], nm[2] * n[0] + nm[6] * n[1] + nm[10] * n[2]]);
      }
      const c = col ? col(p, n, lp, ln) : [m.colors[i], m.colors[i + 1], m.colors[i + 2]];
      const u = typeof uv === 'function' ? uv(p, n, lp) : uv || [0, 0];
      this.v(p, n, u[0], u[1], c);
    }
    for (const i of m.indices) this.I.push(i + b);
  }
  build() {
    const P = new Float32Array(this.P), N = new Float32Array(this.N), I = new Uint32Array(this.I);
    orientByNormals(P, N, I);
    return rawMesh(P, N, new Float32Array(this.U), new Float32Array(this.C), I);
  }
}

// Level of detail for colonies built by the extended scene far from the camera: null (the block) = full detail.
// lodFn(x, z) -> 0..1 scales tube sides, surface grids and brain-coral sphere detail at that ground point.
let LODF = null;
const lodAt = (p) => (LODF ? LODF(p[0], p[2]) : 1);
const lodN = (n, k, min) => (k >= 1 ? n : Math.max(min, Math.round(n * k)));
/** Set (or clear with null) the level-of-detail function used by the generators. */
export function setReefLOD(fn) { LODF = fn || null; }

/** Parallel-transport frames along a polyline. */
function frames(pts) {
  const n = pts.length, T = [], U = [], W = [];
  for (let i = 0; i < n; i++) T.push(V.norm(V.sub(pts[Math.min(n - 1, i + 1)], pts[Math.max(0, i - 1)])));
  let u = Math.abs(T[0][1]) < 0.9 ? V.norm(V.cross(T[0], [0, 1, 0])) : V.norm(V.cross(T[0], [1, 0, 0]));
  for (let i = 0; i < n; i++) {
    const t = T[i];
    u = V.norm(V.sub(u, V.scale(t, V.dot(u, t))));
    U.push(u); W.push(V.cross(t, u));
  }
  return { T, U, W };
}
/**
 * Tube along pts (world space) into G. rad(s) radius at 0..1 along, col(s) colour, uv(s, p) -> [u0, u1].
 * Optional rounded tip cap; rJit adds per-vertex radius jitter (corallite roughness).
 */
function tube(G, pts, rad, radial, col, uv, { tip = true, rJit = 0, rnd = Math.random, tipScale = 1 } = {}) {
  if (LODF) {
    const k = lodAt(pts[0]);
    radial = lodN(radial, k, 3);
    if (k < 0.5 && pts.length > 4) pts = pts.filter((_, i) => i % 2 === 0 || i === pts.length - 1);   // fewer rings far away
  }
  const { T, U, W } = frames(pts), n = pts.length, start = G.count;
  for (let i = 0; i < n; i++) {
    const s = i / (n - 1), r = rad(s), c = col(s), p = pts[i];
    const uu = uv(s, p);
    for (let k = 0; k < radial; k++) {
      const a = (k / radial) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
      const d = [U[i][0] * ca + W[i][0] * sa, U[i][1] * ca + W[i][1] * sa, U[i][2] * ca + W[i][2] * sa];
      const rr = r * (1 + (rJit ? (rnd() - 0.5) * 2 * rJit : 0));
      G.v([p[0] + d[0] * rr, p[1] + d[1] * rr, p[2] + d[2] * rr], d, uu[0], uu[1], c);
    }
  }
  for (let i = 0; i < n - 1; i++) for (let k = 0; k < radial; k++) {
    const a = start + i * radial + k, b = start + i * radial + ((k + 1) % radial), c = a + radial, d = b + radial;
    G.tri(a, c, b); G.tri(b, c, d);
  }
  if (tip) {
    const p = pts[n - 1], t = T[n - 1], r = rad(1) * tipScale, uu = uv(1, p);
    const e = G.v([p[0] + t[0] * r, p[1] + t[1] * r, p[2] + t[2] * r], t, uu[0], uu[1], col(1));
    const last = start + (n - 1) * radial;
    for (let k = 0; k < radial; k++) G.tri(last + k, e, last + ((k + 1) % radial));
  }
}
/**
 * Parametric surface fn(u, v) -> [x, y, z] on an (nu × nv) grid; normals by central differences (sign irrelevant:
 * winding follows the normals and the reef shader lights both sides). col(u, v, p) and uv(u, v, p) per vertex.
 */
function surface(G, fn, nu, nv, col, uv) {
  if (LODF) { const k = lodAt(fn(0.5, 0.5)); nu = lodN(nu, k, 3); nv = lodN(nv, k, 1); }
  const start = G.count, e = 1e-3;
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    const u = i / nu, v = j / nv, p = fn(u, v);
    const du = V.sub(fn(Math.min(1, u + e), v), fn(Math.max(0, u - e), v));
    const dv = V.sub(fn(u, Math.min(1, v + e)), fn(u, Math.max(0, v - e)));
    let n = V.cross(du, dv);
    const L = Math.hypot(n[0], n[1], n[2]);
    n = L > 1e-12 ? [n[0] / L, n[1] / L, n[2] / L] : [0, 1, 0];
    const uu = uv(u, v, p);
    G.v(p, n, uu[0], uu[1], col(u, v, p));
  }
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    const a = start + j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1;
    G.tri(a, b, d); G.tri(a, d, c);
  }
}
/** Colour jitter in linear space. */
const jit = (c, r, k = 0.12) => c.map((v) => Math.max(0, v * (1 + (r() - 0.5) * 2 * k)));
const swayUV = (mat, ph) => (w) => [w, mat + Math.min(0.999, Math.max(0, ph))];

// ───────────────────────────── reef floor shape ─────────────────────────────
// mounds (coral heads) in the front sand flats: x, z, radius, height
const MOUNDS = [[0.36, 0.42, 0.27, 0.26], [-0.34, 0.66, 0.2, 0.18], [0.76, -0.08, 0.2, 0.22], [-0.7, 0.18, 0.15, 0.13], [0.12, 0.86, 0.12, 0.08]];
// rock outcrops: x, z, rx, ry, rz, y-rotation, sink (fraction of ry under the ground), lift above ground
const ROCKS = [
  [-0.6, -0.62, 0.3, 0.42, 0.26, 0.4, 0.35, 0.0], [-0.52, -0.66, 0.2, 0.3, 0.18, 1.3, 0.2, 0.42], [-0.62, -0.56, 0.12, 0.18, 0.11, 2.1, 0.2, 0.72],
  [0.12, -0.34, 0.24, 0.16, 0.18, 0.9, 0.45, 0.0], [0.62, -0.62, 0.22, 0.2, 0.17, 2.4, 0.4, 0.0], [-0.22, -0.1, 0.16, 0.12, 0.14, 0.3, 0.45, 0.0],
  [0.38, 0.4, 0.2, 0.12, 0.16, 1.7, 0.5, 0.0], [0.78, -0.1, 0.14, 0.1, 0.12, 0.2, 0.5, 0.0], [-0.34, 0.64, 0.14, 0.09, 0.12, 2.9, 0.5, 0.0],
  [0.94, -0.62, 0.12, 0.22, 0.11, 0.6, 0.3, 0.0], [-0.92, -0.2, 0.14, 0.2, 0.12, 1.1, 0.35, 0.0],
];

function makeShape(seed) {
  const n = E.makeNoise(seed);
  const back = (x, z) => -(0.58 * x + 0.81 * z);
  const along = (x, z) => 0.81 * x - 0.58 * z;
  const parts = (x, z) => {
    const b = back(x, z), s = along(x, z);
    const edge = -0.04 + 0.13 * n.fbm2(s * 1.4 + 4.1, 0.7, { octaves: 3 });
    // spur-and-groove: sand fingers cut into the ridge front
    const g1 = Math.exp(-((s - 0.28 - 0.06 * n.simplex2(b * 3, 1.3)) ** 2) / (2 * 0.055 ** 2));
    const g2 = Math.exp(-((s + 0.5 - 0.06 * n.simplex2(b * 3, 7.3)) ** 2) / (2 * 0.045 ** 2));
    const groove = Math.max(g1, g2) * (1 - sm(0.2, 0.55, b - edge));
    const ridge = sm(-0.16, 0.14, b - edge) * (1 - 0.92 * groove);
    let mound = 0;
    for (const [mx, mz, mr, mh] of MOUNDS) {
      const d = Math.hypot(x - mx, z - mz) / (mr * (1 + 0.18 * n.simplex2(x * 5 + mx * 9, z * 5)));
      mound = Math.max(mound, mh * sm(1.0, 0.3, d));
    }
    const reef = Math.max(ridge, sm(0.015, 0.07, mound));
    return { b, s, ridge, mound, reef, groove };
  };
  const height = (x, z) => {
    const q = parts(x, z);
    const ridgeH = 0.5 + 0.3 * sm(0.1, 1.1, q.b) + 0.05 * n.fbm2(x * 2.3, z * 2.3, { octaves: 3 });
    const lumps = 0.028 * n.fbm2(x * 9 + 3, z * 9, { octaves: 3 }) + 0.01 * n.simplex2(x * 26, z * 26);
    const ripple = Math.sin((x * 0.75 - z * 0.66) * 40 + 2.4 * n.fbm2(x * 3, z * 3, { octaves: 2 }));
    return 0.1 + 0.014 * n.fbm2(x * 2 + 5, z * 2, { octaves: 3 }) + q.ridge * ridgeH + q.mound + q.reef * lumps + (1 - q.reef) * 0.0028 * ripple;
  };
  return { height, parts, noise: n, back, along };
}

// ───────────────────────────── rocks ─────────────────────────────
function rockList(shape) {
  return ROCKS.map(([x, z, rx, ry, rz, rot, sink, lift], i) => {
    const g = shape.height(x, z) + lift;
    return { x, z, rx, ry, rz, rot, cy: g + ry * (1 - sink) - ry * 0.0, i, top: g + ry * (2 - sink) * 0.5 + ry * 0.5 * (1 - sink) };
  });
}
/** Height of the rock surfaces above (x, z) or -1 (ellipsoids without displacement, slightly sunk). */
function rockTopAt(rocks, x, z) {
  let best = -1;
  for (const r of rocks) {
    const c = Math.cos(r.rot), s = Math.sin(r.rot), dx = x - r.x, dz = z - r.z;
    const lx = (c * dx - s * dz) / r.rx, lz = (s * dx + c * dz) / r.rz, q = lx * lx + lz * lz;
    if (q < 0.92) best = Math.max(best, r.cy + r.ry * Math.sqrt(1 - q) * 0.9);
  }
  return best;
}

function buildRocks(rocks, pal, seed) {
  const G = new Geo();
  const nz = E.makeNoise(seed + 41);
  const base = lin(pal.rock), coral = lin(pal.coralline), alg = lin(pal.algae), dark = mul3(base, 0.45);
  for (const r of rocks) {
    const big = Math.max(r.rx, r.ry, r.rz) > 0.18;
    const k = r.i * 3.1;
    const disp = (v) => 0.16 * nz.fbm3(v[0] * 1.7 + k, v[1] * 1.7, v[2] * 1.7, { octaves: 4 })
      - 0.07 * Math.abs(nz.simplex3(v[0] * 4.5 + k, v[1] * 4.5, v[2] * 4.5)) + 0.025 * nz.simplex3(v[0] * 11 + k, v[1] * 11, v[2] * 11);
    const m = E.icosphere({ radius: 1, detail: big ? 5 : 4, displace: disp });
    const M = M4.trs([r.x, r.cy, r.z], [0, r.rot, 0], [r.rx, r.ry, r.rz]);
    G.mesh(m, M, (p, n, lp) => {
      const v = V.norm(lp), d = disp(v);
      const cav = sm(0.02, -0.12, d);                      // crevices: darker
      const up = cl(n[1] * 1.4);
      const patch = nz.fbm3(p[0] * 7 + 9, p[1] * 7, p[2] * 7, { octaves: 3 });
      let c = mix3(base, coral, sm(-0.05, 0.3, patch) * (0.5 + 0.5 * up));   // coralline crusts on exposed faces
      c = mix3(c, alg, sm(0.1, 0.45, nz.fbm3(p[0] * 5 - 4, p[1] * 5, p[2] * 5, { octaves: 2 })) * up * 0.7);
      c = mix3(c, dark, cav * 0.75);
      c = mul3(c, 0.85 + 0.3 * (nz.value3(p[0] * 60, p[1] * 60, p[2] * 60) * 0.5 + 0.5));
      return c;
    }, [0, 0]);
  }
  return G;
}

// ───────────────────────────── floor ─────────────────────────────
/** Floor colour (linear rgb): sand flats, rubble / coralline / algae on the reef. Shared with the extended scene. */
export function reefFloorColor(shape, fc, x, z, nn, ao = 1, detail = 1) {
  const nz = shape.noise, q = shape.parts(x, z);
  const grain = nz.value2(x * 70, z * 70), patch = nz.fbm2(x * 4 + 9, z * 4, { octaves: 2 });
  let s = mix3(fc.sand, fc.sandD, cl(0.35 + 0.4 * patch) * 0.5);
  s = mix3(s, fc.sandD, cl((1 - nn[1]) * 6) * 0.3);
  let rk = mix3(fc.rub, fc.cor, sm(0.0, 0.45, nz.fbm2(x * 6 + 2, z * 6, { octaves: 3 })) * 0.7);
  rk = mix3(rk, fc.alg, sm(0.05, 0.5, nz.fbm2(x * 4 - 7, z * 4, { octaves: 3 })) * 0.6);
  rk = mix3(rk, mul3(fc.rub, 0.5), sm(0.25, 0.75, 1 - nn[1]) * 0.6);
  const rf = sm(0.25, 0.7, q.reef + 0.15 * nz.simplex2(x * 11, z * 11) * detail);
  const c = mix3(s, rk, rf);
  const v = (1 + 0.07 * grain * detail) * ao;
  return [c[0] * v, c[1] * v, c[2] * v];
}
export function reefFloorColors(pal) { return { sand: lin(pal.sand), sandD: lin(pal.sandDark), rub: lin(pal.rubble), cor: lin(pal.coralline), alg: lin(pal.algae) }; }

function buildFloor(shape, pal, occ) {
  const D = CORAL_REEF_DIMS;
  const hw = D.slab.width / 2 - D.inset, hd = D.slab.depth / 2 - D.inset, r = D.slab.radius - D.inset;
  const G = footprintGrid(D.floorGrid, hw, hd, r), H = shape.height, nz = shape.noise;
  const sand = lin(pal.sand), sandD = lin(pal.sandDark), rub = lin(pal.rubble), cor = lin(pal.coralline), alg = lin(pal.algae);
  const TP = [], TN = [], TU = [], TC = [];
  const e = G.dx * 0.7;
  // contact darkening under everything standing on the floor (baked AO from the placement list)
  const aoAt = (x, z) => {
    let a = 1;
    for (const o of occ) {
      const d = Math.hypot(x - o.x, z - o.z) / (o.r * 1.35 + 0.02);
      if (d < 1) a *= 1 - o.ao * (1 - d * d);
    }
    return Math.max(0.35, a);
  };
  const fc = { sand, sandD, rub, cor, alg };
  for (let k = 0; k < G.gx.length; k++) {
    const x = G.gx[k], z = G.gz[k], y = H(x, z);
    const nn = V.norm([-(H(x + e, z) - H(x - e, z)) / (2 * e), 1, -(H(x, z + e) - H(x, z - e)) / (2 * e)]);
    TP.push(x, y, z); TN.push(...nn); TU.push(0, 0);
    TC.push(...reefFloorColor(shape, fc, x, z, nn, aoAt(x, z)));
  }
  const TI = G.quads.slice();
  orient(TP, TI, () => [0, 1, 0]);
  const top = rawMesh(TP, TN, TU, TC, TI);

  // clean cut sides + bottom cap (seen through the glass)
  const cutC = lin(pal.cut);
  const SP = [], SN = [], SU = [], SC = [], SI = [];
  const R = G.ring.length, ROWS = 8;
  for (let k = 0; k < R; k++) {
    const q = G.ring[k], x = G.gx[q], z = G.gz[q], nr = rrNormal(x, z, hw, hd, r), ty = H(x, z);
    const surf = [TC[q * 3], TC[q * 3 + 1], TC[q * 3 + 2]];
    for (let j = 0; j <= ROWS; j++) {
      const y = ty * (1 - j / ROWS);
      const g = (0.7 + 0.3 * y / Math.max(ty, 1e-3)) * (1 + 0.05 * nz.value2(x * 40 + z * 31, y * 55));
      SP.push(x, y, z); SN.push(...nr); SU.push(0, 0);
      SC.push(...mix3(surf, [cutC[0] * g, cutC[1] * g, cutC[2] * g], cl((ty - y) / 0.03)));
    }
  }
  const RS = ROWS + 1;
  for (let k = 0; k < R; k++) {
    const a = k * RS, b = ((k + 1) % R) * RS;
    for (let j = 0; j < ROWS; j++) SI.push(a + j, a + j + 1, b + j + 1, a + j, b + j + 1, b + j);
  }
  orient(SP, SI, (a, b, c) => [SN[a * 3] + SN[b * 3] + SN[c * 3], 0, SN[a * 3 + 2] + SN[b * 3 + 2] + SN[c * 3 + 2]]);
  const capStart = SP.length / 3, capI = [], capC = cutC.map((v) => v * 0.5);
  SP.push(0, 0, 0); SN.push(0, -1, 0); SU.push(0, 0); SC.push(...capC);
  for (let k = 0; k < R; k++) { const q = G.ring[k]; SP.push(G.gx[q], 0, G.gz[q]); SN.push(0, -1, 0); SU.push(0, 0); SC.push(...capC); }
  for (let k = 0; k < R; k++) capI.push(capStart, capStart + 1 + k, capStart + 1 + ((k + 1) % R));
  orient(SP, capI, () => [0, -1, 0]);
  SI.push(...capI);
  return { top, skirt: rawMesh(SP, SN, SU, SC, SI) };
}

// ───────────────────────────── corals and reef life (world space, into Geo buffers) ─────────────────────────────
// Every generator takes the ground point (x, y, z), a size factor s, rng and a palette [base, tip(, extra)].
// uv.x = sway weight (world units at that vertex) for swaying materials, otherwise a glow mask 0..1;
// uv.y = material id + sway phase (0..1).

function bendPath(p, dir, len, n, rnd, up, wig) {
  const pts = [p.slice()];
  let d = dir.slice(), q = p.slice();
  for (let i = 1; i <= n; i++) {
    d = V.norm([d[0] + (rnd() - 0.5) * wig, d[1] + up, d[2] + (rnd() - 0.5) * wig]);
    q = V.add(q, V.scale(d, len / n));
    pts.push(q);
  }
  return { pts, dir: d };
}
function turnDir(dir, ang, rnd, upBias = 0.2) {
  // rotate dir by ang around a random axis perpendicular to it, nudged upward
  const a = rnd() * Math.PI * 2;
  let side = Math.abs(dir[1]) < 0.95 ? V.norm(V.cross(dir, [0, 1, 0])) : [1, 0, 0];
  const up2 = V.cross(side, dir);
  const ax = V.add(V.scale(side, Math.cos(a)), V.scale(up2, Math.sin(a)));
  const d = V.add(V.scale(dir, Math.cos(ang)), V.scale(ax, Math.sin(ang)));
  return V.norm([d[0], d[1] + upBias, d[2]]);
}

/** Staghorn (Acropora cervicornis): long antler branches, sparse forks, pale growing tips. */
function staghorn(G, x, y, z, s, rnd, pal) {
  const [ca, cb] = pal, start = G.count;
  const branch = (p, dir, len, r, lvl) => {
    const n = Math.max(3, Math.round(len / (r * 1.9)));
    const { pts, dir: end } = bendPath(p, dir, len, n, rnd, 0.06, 0.22);
    const term = lvl >= 3;
    const rad = (t) => term ? r * (1 - 0.55 * t) : r * (1 - 0.2 * t);
    tube(G, pts, rad, 7, (t) => mix3(ca, cb, term ? sm(0.45, 1, t) : 0), () => [term ? 1 : 0, MAT.coral], { tip: true, rJit: 0.09, rnd, tipScale: 0.9 });
    if (term) return;
    branch(pts[n], turnDir(end, 0.15 + rnd() * 0.2, rnd, 0.05), len * (0.8 + rnd() * 0.15), r * 0.82, lvl + 1);
    const kids = lvl === 0 ? 2 : (rnd() < 0.65 ? 1 : 2);
    for (let k = 0; k < kids; k++) {
      const at = pts[Math.max(1, Math.min(n - 1, Math.floor(n * (0.35 + 0.5 * rnd()))))];
      branch(at, turnDir(end, 0.5 + rnd() * 0.45, rnd, 0.12), len * (0.6 + rnd() * 0.25), r * 0.75, lvl + 1);
    }
  };
  const trunks = 3 + Math.floor(rnd() * 3);
  for (let k = 0; k < trunks; k++) {
    const a = (k / trunks) * Math.PI * 2 + rnd() * 0.8, out = 0.4 + rnd() * 0.5;
    branch([x, y - 0.01, z], V.norm([Math.cos(a) * out, 1, Math.sin(a) * out]), s * (0.09 + 0.05 * rnd()), s * 0.0115, 0);
  }
  bakeAO(G, start, [x, y, z], s * 0.35, 0.45);
}

/** Corymbose / bushy colony (Acropora millepora, Pocillopora): dense short upright branchlets on a dome. */
function bushy(G, x, y, z, s, rnd, pal, warty = false) {
  const [ca, cb] = pal, start = G.count;
  const R0 = s * (0.05 + 0.03 * rnd());
  // dome base
  const dome = E.icosphere({ radius: 1, detail: 2 });
  G.mesh(dome, M4.trs([x, y - 0.005, z], [0, rnd() * 6, 0], [R0 * 1.05, R0 * 0.45, R0 * 1.05]), () => mul3(ca, 0.6), [0, MAT.coral]);
  let nb = Math.round((warty ? 22 : 38) * (0.8 + 0.4 * rnd()));
  if (LODF) nb = Math.max(6, Math.round(nb * Math.min(1, 0.15 + lodAt([x, y, z]))));   // far colonies: fewer branchlets
  for (let b = 0; b < nb; b++) {
    const a = rnd() * Math.PI * 2, d = Math.sqrt(rnd()) * R0 * 0.95;
    const ox = Math.cos(a) * d, oz = Math.sin(a) * d, rel = d / R0;
    const p = [x + ox, y + R0 * 0.4 * Math.sqrt(1 - rel * rel) - 0.004, z + oz];
    const dir = V.norm([Math.cos(a) * rel * 0.9, 1, Math.sin(a) * rel * 0.9]);
    const L = s * (warty ? 0.035 + 0.025 * rnd() : 0.04 + 0.035 * rnd()) * (1.1 - rel * 0.4);
    const r = s * (warty ? 0.0085 : 0.0055) * (0.85 + 0.3 * rnd());
    const { pts, dir: end } = bendPath(p, dir, L, 4, rnd, 0.05, 0.25);
    const fork = !warty && rnd() < 0.45;
    tube(G, pts, (t) => r * (1 - (fork ? 0.1 : 0.3) * t), 6, (t) => mix3(ca, cb, sm(0.5, 1, t) * (fork ? 0.3 : 1)), () => [fork ? 0 : 1, MAT.coral], { tip: !fork, rJit: warty ? 0.22 : 0.1, rnd });
    if (fork) for (let k = 0; k < 2; k++) {
      const q = bendPath(pts[4], turnDir(end, 0.35 + rnd() * 0.3, rnd, 0.1), L * 0.45, 3, rnd, 0.04, 0.2);
      tube(G, q.pts, (t) => r * 0.85 * (1 - 0.3 * t), 6, (t) => mix3(ca, cb, sm(0.2, 1, t)), () => [1, MAT.coral], { tip: true, rJit: 0.1, rnd });
    }
  }
  bakeAO(G, start, [x, y, z], R0 + s * 0.06, 0.4);
}

/** Darken the inside of a colony (lower and closer to the axis = more occluded). */
function bakeAO(G, start, c, R, k) {
  const C = G.C, P = G.P;
  for (let i = start; i < G.count; i++) {
    const dx = P[i * 3] - c[0], dy = P[i * 3 + 1] - c[1], dz = P[i * 3 + 2] - c[2];
    const h = cl(dy / R), rr = cl(Math.hypot(dx, dz) / R);
    const ao = 1 - k * (1 - Math.max(h, rr * 0.9)) ** 1.5;
    C[i * 3] *= ao; C[i * 3 + 1] *= ao; C[i * 3 + 2] *= ao;
  }
}

/** Table coral (Acropora hyacinthus): stem + flat plate with radial striations and a pale growing rim; 1–2 tiers. */
function tableCoral(G, x, y, z, s, rnd, pal, nz) {
  const [ca, cb] = pal;
  const tiers = rnd() < 0.4 ? 2 : 1;
  const stemH = s * (0.06 + 0.05 * rnd());
  tube(G, [[x, y - 0.02, z], [x + 0.004, y + stemH * 0.5, z], [x + 0.006, y + stemH, z]], (t) => s * 0.022 * (1 - 0.3 * t), 12, () => mul3(ca, 0.55), () => [0, MAT.plate], { tip: false, rJit: 0.06, rnd });
  for (let k = 0; k < tiers; k++) {
    const Rp = s * (k ? 0.11 : 0.17) * (0.85 + 0.3 * rnd()), py = y + stemH * (k ? 0.55 : 1), cx = x + (k ? (rnd() - 0.5) * 0.05 : 0.006), cz = z + (k ? (rnd() - 0.5) * 0.05 : 0);
    const tilt = [(rnd() - 0.5) * 0.18, (rnd() - 0.5) * 0.18], ph = rnd() * 10, th = s * 0.011;
    const edge = (a) => Rp * (1 + 0.1 * nz.simplex2(Math.cos(a) * 1.6 + ph, Math.sin(a) * 1.6) + 0.04 * Math.sin(a * 7 + ph));
    const top = (rho, a) => {
      const R = edge(a), rx = Math.cos(a) * rho * R, rz = Math.sin(a) * rho * R;
      const yy = py + Rp * 0.07 * rho * rho + rx * tilt[0] + rz * tilt[1] + 0.0028 * s * Math.abs(Math.sin(a * 64 + rho * 7 + ph)) * rho + 0.003 * s * nz.simplex2(rx * 90, rz * 90);
      return [cx + rx, yy, cz + rz];
    };
    const colT = (rho) => mix3(mul3(ca, 0.8 + 0.2 * rho), cb, sm(0.8, 1, rho));
    // top
    surface(G, (u, v) => top(Math.max(0.002, v), u * Math.PI * 2), 96, 20, (u, v) => colT(v), (u, v) => [sm(0.85, 1, v), MAT.plate]);
    // underside
    surface(G, (u, v) => { const p = top(Math.max(0.002, v), u * Math.PI * 2); return [p[0], p[1] - th * (1 - 0.5 * v) - Rp * 0.05 * (1 - v), p[2]]; }, 64, 10, (u, v) => mul3(ca, 0.38 + 0.15 * v), () => [0, MAT.plate]);
    // rim
    surface(G, (u, v) => { const p = top(1, u * Math.PI * 2); return [p[0], p[1] - th * 0.5 * v, p[2]]; }, 96, 1, () => cb, () => [1, MAT.plate]);
  }
}

/** Foliose / lettuce coral: stacked frilly whorls (thin curled plates). */
function foliose(G, x, y, z, s, rnd, pal) {
  const [ca, cb] = pal;
  const n = 2 + Math.floor(rnd() * 3);
  for (let k = 0; k < n; k++) {
    const a0 = rnd() * Math.PI * 2, span = Math.PI * (0.8 + rnd() * 0.9), Rc = s * (0.07 + 0.06 * rnd()), Hc = s * (0.04 + 0.04 * rnd());
    const ox = x + (rnd() - 0.5) * s * 0.08, oz = z + (rnd() - 0.5) * s * 0.08, oy = y + k * s * 0.025 - 0.006, ph = rnd() * 6, fr = 4 + Math.floor(rnd() * 4);
    surface(G, (u, v) => {
      const a = a0 + u * span, rho = 0.18 + 0.82 * v, R = rho * Rc;
      const h = Hc * rho ** 1.6 + 0.22 * Hc * rho ** 3 * Math.sin(a * fr + ph);
      return [ox + Math.cos(a) * R, oy + h, oz + Math.sin(a) * R];
    }, 36, 10, (u, v) => mix3(mul3(ca, 0.7 + 0.3 * v), cb, sm(0.75, 1, v)), (u, v) => [sm(0.8, 1, v), MAT.plate]);
  }
}

/** Brain coral: squashed sphere with meandering valleys (iso-lines of warped noise) in the geometry. */
function brainCoral(G, x, y, z, s, rnd, pal, nz, detail) {
  const [ridgeC, valC] = pal, k = rnd() * 50, freq = (detail >= 6 ? 2.6 : 2.0) + rnd() * 0.6, bands = (detail >= 6 ? 3 : detail >= 5 ? 2.2 : 1.4) + rnd() * 0.8;
  const groove = (v) => {
    const w = [nz.simplex3(v[0] * 1.3 + k, v[1] * 1.3, v[2] * 1.3), nz.simplex3(v[0] * 1.3, v[1] * 1.3 + k, v[2] * 1.3)];
    const g = nz.simplex3(v[0] * freq + w[0] * 0.6 + k, v[1] * freq + w[1] * 0.6, v[2] * freq);
    return Math.abs(Math.sin(Math.PI * g * bands));   // 0 in the valleys, 1 on the ridge crests
  };
  const disp = (v) => 0.075 * Math.pow(groove(v), 0.55) + 0.05 * nz.simplex3(v[0] * 1.2 + k, v[1] * 1.2, v[2] * 1.2);
  const m = E.icosphere({ radius: 1, detail: LODF ? Math.max(3, detail + Math.round(Math.log2(Math.max(0.125, lodAt([x, y, z]))))) : detail, displace: disp });
  const sq = 0.6 + 0.15 * rnd();
  G.mesh(m, M4.trs([x, y - s * sq * 0.18, z], [0, rnd() * 6, 0], [s, s * sq, s]), (p, n, lp) => {
    const v = V.norm(lp), gv = groove(v);
    let c = mix3(mul3(valC, 0.7), ridgeC, sm(0.2, 0.7, gv));
    c = mul3(c, 0.55 + 0.45 * sm(-0.6, 0.3, v[1]));   // underside / base shaded
    return c;
  }, (p, n, lp) => [sm(0.6, 1, groove(V.norm(lp))) * 0.5, MAT.brain]);
}

/** Pillar coral (Dendrogyra): cluster of fuzzy upright columns with rounded tops. */
function pillarCoral(G, x, y, z, s, rnd, pal, nz) {
  const [ca, cb] = pal, n = 4 + Math.floor(rnd() * 5);
  for (let k = 0; k < n; k++) {
    const a = rnd() * Math.PI * 2, d = k === 0 ? 0 : s * (0.03 + 0.05 * rnd());
    const px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d;
    const H = s * (k === 0 ? 0.36 : 0.14 + 0.2 * rnd()), rc = s * (0.022 + 0.012 * rnd()), lean = [(rnd() - 0.5) * 0.15, (rnd() - 0.5) * 0.15], ph = rnd() * 9;
    const fn = (u, v) => {
      const th = u * Math.PI * 2;
      let yy, r;
      if (v < 0.86) { yy = (v / 0.86) * H; r = rc * (1.08 - 0.08 * v); } else { const f = ((v - 0.86) / 0.14) * Math.PI / 2; yy = H + rc * Math.sin(f) * 0.95; r = rc * Math.cos(f) + 1e-4; }
      const bx = px + lean[0] * yy, bz = pz + lean[1] * yy;
      const fuzz = 1 + 0.16 * nz.simplex3(Math.cos(th) * 3 + ph, yy * 60, Math.sin(th) * 3) + 0.08 * nz.simplex3(Math.cos(th) * 9, yy * 150 + ph, Math.sin(th) * 9);
      return [bx + Math.cos(th) * r * fuzz, y - 0.01 + yy, bz + Math.sin(th) * r * fuzz];
    };
    surface(G, fn, 22, 30, (u, v) => mix3(mul3(ca, 0.55 + 0.45 * v), cb, sm(0.75, 1, v) * 0.6), (u, v) => [0.3 * v, MAT.pillar]);
  }
}

/** Barrel sponge: big ridged barrel with a lip and a dark inner cavity. */
function barrelSponge(G, x, y, z, s, rnd, pal, nz) {
  const [ca, cb] = pal, H = s * (0.24 + 0.1 * rnd()), Rb = s * (0.1 + 0.03 * rnd()), nr = 14 + Math.floor(rnd() * 6), ph = rnd() * 9;
  const prof = (yy) => Rb * (0.72 + 0.4 * Math.sin(Math.PI * cl(yy / H) * 0.85));
  const fn = (u, v) => {
    const th = u * Math.PI * 2;
    let yy, r, rid = 1;
    if (v < 0.7) { yy = (v / 0.7) * H; r = prof(yy); }
    else if (v < 0.78) { const f = (v - 0.7) / 0.08; yy = H + Rb * 0.04 * Math.sin(f * Math.PI); r = prof(H) * (1 - 0.16 * f); rid = 1 - f; }
    else { const f = (v - 0.78) / 0.22; yy = H - f * H * 0.7; r = prof(H) * 0.84 - Rb * 0.08 * f; rid = 0; }
    const ridge = 0.06 * Math.pow(0.5 + 0.5 * Math.cos(th * nr + 0.6 * Math.sin(yy * 9 / s + ph)), 3) * rid;
    const lump = 0.03 * nz.simplex3(Math.cos(th) * 4 + ph, yy * 20 / s, Math.sin(th) * 4);
    r *= 1 + ridge + lump;
    return [x + Math.cos(th) * r, y - 0.015 + yy, z + Math.sin(th) * r];
  };
  surface(G, fn, 72, 44, (u, v, p) => {
    if (v > 0.78) return mul3(ca, 0.18 + 0.2 * (1 - (v - 0.78) / 0.22));
    const th = u * Math.PI * 2, yy = p[1] - y;
    const crest = Math.pow(0.5 + 0.5 * Math.cos(th * nr + 0.6 * Math.sin(yy * 9 / s + ph)), 3);
    return mul3(mix3(ca, cb, crest * 0.6), 0.6 + 0.4 * cl(yy / H));
  }, () => [0, MAT.sponge]);
}

/** Tube sponges: cluster of hollow tubes from one base, flared lips. */
function tubeSponges(G, x, y, z, s, rnd, pal, nz) {
  const [ca, cb] = pal, n = 3 + Math.floor(rnd() * 4);
  for (let k = 0; k < n; k++) {
    const a = rnd() * Math.PI * 2, lean = 0.1 + 0.3 * rnd();
    const H = s * (0.12 + 0.2 * rnd()), rt = s * (0.018 + 0.014 * rnd()), ph = rnd() * 9;
    const ax = V.norm([Math.cos(a) * lean, 1, Math.sin(a) * lean]);
    const side = V.norm(V.cross(ax, [0, 0, 1])), side2 = V.cross(ax, side);
    const bx = x + Math.cos(a) * s * 0.012, bz = z + Math.sin(a) * s * 0.012;
    const fn = (u, v) => {
      const th = u * Math.PI * 2;
      let h, r;
      if (v < 0.72) { h = (v / 0.72) * H; r = rt * (0.85 + 0.25 * (h / H) ** 2); }
      else if (v < 0.8) { const f = (v - 0.72) / 0.08; h = H + rt * 0.08 * Math.sin(f * Math.PI); r = rt * (1.1 - 0.25 * f); }
      else { const f = (v - 0.8) / 0.2; h = H - f * H * 0.6; r = rt * 0.85 - rt * 0.1 * f; }
      r *= 1 + 0.06 * nz.simplex3(Math.cos(th) * 3 + ph, h * 30 / s, Math.sin(th) * 3);
      const c = [bx + ax[0] * h, y - 0.01 + ax[1] * h, bz + ax[2] * h];
      return [c[0] + (side[0] * Math.cos(th) + side2[0] * Math.sin(th)) * r, c[1] + (side[1] * Math.cos(th) + side2[1] * Math.sin(th)) * r, c[2] + (side[2] * Math.cos(th) + side2[2] * Math.sin(th)) * r];
    };
    surface(G, fn, 24, 26, (u, v) => v > 0.8 ? mul3(ca, 0.22) : mix3(mul3(ca, 0.55 + 0.45 * v / 0.8), cb, sm(0.6, 0.8, v) * 0.7), (u, v) => [v > 0.6 && v < 0.8 ? 0.5 : 0, MAT.sponge]);
  }
}

/** Sea fan (gorgonian): dense planar branching facing the surge, swaying. */
function seaFan(G, x, y, z, s, rnd, pal) {
  const [ca, cb] = pal, H = s * (0.3 + 0.14 * rnd()), ph = rnd();
  const ja = (rnd() - 0.5) * 0.8, cj = Math.cos(ja), sj = Math.sin(ja);
  const side = [-SURGE[2] * cj - SURGE[0] * sj, 0, SURGE[0] * cj - SURGE[2] * sj];   // the fan plane is (roughly) broadside to the current
  const fwd = [-side[2], 0, side[0]];
  const cup = (rnd() - 0.5) * 0.6;
  const toW = (u, v) => {   // fan-plane coords (u sideways, v up) -> world, with a slight cup
    const off = cup * u * u / H;
    return [x + side[0] * u + fwd[0] * off, y + v, z + side[2] * u + fwd[2] * off];
  };
  const wAt = (p) => 0.06 * Math.pow(cl((p[1] - y) / H), 1.4) * H / 0.35;
  const br = (u, v, ang, len, r, lvl) => {
    const n = 3, pts = [];
    let a = ang, cu = u, cv = v;
    pts.push(toW(cu, cv));
    for (let i = 1; i <= n; i++) { a += (rnd() - 0.5) * 0.25; cu += Math.sin(a) * len / n; cv += Math.cos(a) * len / n; pts.push(toW(cu, cv)); }
    const term = lvl >= 6 || cv > H;
    tube(G, pts, (t) => r * (1 - 0.25 * t), 4, (t) => mix3(ca, cb, term ? sm(0.3, 1, t) * 0.6 : lvl / 12), (t, p) => swayUV(MAT.fan, ph)(wAt(p)), { tip: term });
    if (term) return;
    const spread = 0.32 + 0.18 * rnd();
    br(cu, cv, a - spread * (0.7 + 0.6 * rnd()), len * (0.78 + 0.12 * rnd()), r * 0.8, lvl + 1);
    br(cu, cv, a + spread * (0.7 + 0.6 * rnd()), len * (0.78 + 0.12 * rnd()), r * 0.8, lvl + 1);
  };
  br(0, -0.01, (rnd() - 0.5) * 0.2, H * 0.22, s * 0.007, 0);
}

/** Soft tree coral (Dendronephthya): translucent trunk and branches ending in clusters of polyp balls. */
function softTree(G, x, y, z, s, rnd, pal) {
  const [ca, cb, trunkC] = pal, H = s * (0.14 + 0.1 * rnd()), ph = rnd();
  const wAt = (p) => 0.035 * Math.pow(cl((p[1] - y) / (H * 1.4)), 1.3) * H / 0.2;
  const ball = E.icosphere({ radius: 1, detail: 1 });
  const grow = (p, dir, len, r, lvl) => {
    const { pts, dir: end } = bendPath(p, dir, len, 4, rnd, 0.04, 0.3);
    tube(G, pts, (t) => r * (1 - 0.3 * t), 7, () => trunkC, (t, q) => swayUV(MAT.soft, ph)(wAt(q)), { tip: lvl >= 2 });
    if (lvl >= 2) {
      const nb = 5 + Math.floor(rnd() * 6), tip = pts[pts.length - 1];
      for (let b = 0; b < nb; b++) {
        const q = V.add(tip, [(rnd() - 0.5) * s * 0.05, (rnd() - 0.2) * s * 0.04, (rnd() - 0.5) * s * 0.05]);
        const rb = s * (0.008 + 0.007 * rnd()), c = jit(mix3(ca, cb, rnd()), rnd, 0.1);
        G.mesh(ball, M4.trs(q, [rnd(), rnd(), 0], [rb, rb, rb]), () => c, () => swayUV(MAT.soft, ph)(wAt(q)));
      }
      return;
    }
    const kids = 2 + Math.floor(rnd() * 2);
    for (let k = 0; k < kids; k++) grow(pts[2 + Math.floor(rnd() * 3)], turnDir(end, 0.5 + rnd() * 0.4, rnd, 0.2), len * 0.75, r * 0.65, lvl + 1);
  };
  grow([x, y - 0.01, z], V.norm([(rnd() - 0.5) * 0.3, 1, (rnd() - 0.5) * 0.3]), H * 0.55, s * 0.016, 0);
}

/** Leather coral (Sarcophyton): smooth stalk and a folded fuzzy cap. */
function leatherCoral(G, x, y, z, s, rnd, pal, nz) {
  const [ca, cb] = pal, H = s * (0.06 + 0.04 * rnd()), Rc = s * (0.09 + 0.05 * rnd()), ph = rnd(), folds = 4 + Math.floor(rnd() * 4), f0 = rnd() * 6;
  const wAt = (p) => 0.012 * cl((p[1] - y) / H);
  tube(G, [[x, y - 0.01, z], [x, y + H * 0.5, z], [x, y + H, z]], (t) => s * 0.028 * (1 + 0.25 * t), 14, () => mul3(cb, 0.8), (t, p) => swayUV(MAT.leather, ph)(wAt(p)), { tip: false });
  surface(G, (u, v) => {
    const a = u * Math.PI * 2, rho = v, R = Rc * (1 + 0.08 * Math.sin(a * 3 + f0));
    const yy = y + H + Rc * 0.18 * rho * rho * Math.sin(a * folds + f0) - Rc * 0.06 * rho * rho + 0.004 * s * nz.simplex2(Math.cos(a) * rho * 30, Math.sin(a) * rho * 30);
    return [x + Math.cos(a) * rho * R, yy, z + Math.sin(a) * rho * R];
  }, 72, 14, (u, v) => mix3(ca, mul3(ca, 0.7), sm(0.7, 1, v)), (u, v, p) => swayUV(MAT.leather, ph)(wAt(p)));
}

/** Anemone: column, oral disc and many tapered tentacles (bubble tips) that writhe in the shader. */
function anemone(G, x, y, z, s, rnd, pal) {
  const [ca, cb, colC] = pal, Rd = s * (0.045 + 0.02 * rnd()), ph = rnd();
  tube(G, [[x, y - 0.012, z], [x, y + s * 0.02, z], [x, y + s * 0.035, z]], (t) => Rd * (0.6 + 0.35 * t), 18, () => colC, () => [0, MAT.misc], { tip: false });
  surface(G, (u, v) => { const a = u * Math.PI * 2; return [x + Math.cos(a) * v * Rd * 0.95, y + s * 0.035 + 0.004 * v, z + Math.sin(a) * v * Rd * 0.95]; }, 24, 3, (u, v) => mix3(mul3(colC, 1.2), ca, v), () => [0, MAT.misc]);
  const n = Math.round(70 + 40 * rnd());
  for (let k = 0; k < n; k++) {
    const a = rnd() * Math.PI * 2, rho = 0.25 + 0.72 * Math.sqrt(rnd());
    const p = [x + Math.cos(a) * rho * Rd * 0.9, y + s * 0.036, z + Math.sin(a) * rho * Rd * 0.9];
    const dir = V.norm([Math.cos(a) * (0.3 + 0.9 * rho), 1, Math.sin(a) * (0.3 + 0.9 * rho)]);
    const L = s * (0.045 + 0.035 * rnd()) * (1.15 - 0.3 * rho), r = s * 0.0045 * (0.8 + 0.4 * rnd());
    const { pts } = bendPath(p, dir, L, 6, rnd, -0.02, 0.3);
    const tph = (ph + rnd() * 0.3) % 1;
    tube(G, pts, (t) => r * (0.7 + 0.55 * Math.sin(Math.PI * Math.min(1, t * 1.15)) ** 0.6 + (t > 0.8 ? 0.35 * Math.sin((t - 0.8) / 0.2 * Math.PI) : 0)), 5,
      (t) => mix3(ca, cb, sm(0.55, 1, t)), (t) => [0.014 * s * Math.pow(t, 1.3), MAT.tentacle + tph], { tip: true });
  }
}

/** Seagrass shoot: a few flat ribbons. */
function seagrass(G, x, y, z, s, rnd, pal) {
  const [ca, cb] = pal, n = 2 + Math.floor(rnd() * 3), ph = rnd();
  for (let b = 0; b < n; b++) {
    const L = s * (0.07 + 0.09 * rnd()), wdt = s * (0.006 + 0.004 * rnd()), a0 = rnd() * Math.PI, lean = [(rnd() - 0.5) * 0.4, (rnd() - 0.5) * 0.4], segs = LODF ? lodN(6, lodAt([x, y, z]), 2) : 6;
    const side = [Math.cos(a0), 0, Math.sin(a0)], nrm = [-side[2], 0, side[0]], start = G.count;
    const v = 0.85 + 0.3 * rnd();
    for (let i = 0; i <= segs; i++) {
      const h = i / segs, cy = y - 0.004 + h * L, cx = x + lean[0] * h * h * L, cz = z + lean[1] * h * h * L;
      const w = wdt * (1 - h ** 4) * (0.5 + 0.5 * sm(0, 0.2, h));
      const c = mul3(mix3(ca, cb, h * 0.8), v), wt = 0.05 * Math.pow(h, 1.6) * L / 0.12;
      for (const sg of [-1, 1]) G.v([cx + side[0] * w * 0.5 * sg, cy, cz + side[2] * w * 0.5 * sg], nrm, wt, MAT.grass + ph, c);
    }
    for (let i = 0; i < segs; i++) { const a = start + i * 2; G.tri(a, a + 1, a + 3); G.tri(a, a + 3, a + 2); }
  }
}

/** Sea urchin: dark body with long thin spines. */
function urchin(G, x, y, z, s, rnd) {
  const R = s * 0.022, c0 = jit(lin('#2A1838'), rnd, 0.2), body = E.icosphere({ radius: 1, detail: 2 });
  const cy = y + R * 0.6;
  G.mesh(body, M4.trs([x, cy, z], [0, 0, 0], [R, R * 0.85, R]), () => c0, [0, MAT.misc]);
  const n = 70;
  for (let k = 0; k < n; k++) {
    const u = rnd() * 2 - 1, a = rnd() * Math.PI * 2, rr = Math.sqrt(1 - u * u), d = V.norm([rr * Math.cos(a), Math.abs(u) * 0.9 + 0.1, rr * Math.sin(a)]);
    const L = s * (0.05 + 0.03 * rnd()), p0 = [x + d[0] * R * 0.8, cy + d[1] * R * 0.7, z + d[2] * R * 0.8];
    tube(G, [p0, V.add(p0, V.scale(d, L))], (t) => s * 0.0018 * (1 - 0.9 * t), 3, (t) => mix3(c0, lin('#5A3A7A'), t * 0.5), () => [0, MAT.misc], { tip: false });
  }
}

/** Starfish: five puffy arms on the sand. */
function starfish(G, x, y, z, s, rnd, pal, nz) {
  const [ca] = pal, R = s * (0.05 + 0.03 * rnd()), a0 = rnd() * 6, ph = rnd() * 9;
  surface(G, (u, v) => {
    const a = u * Math.PI * 2, arm = Math.pow(Math.abs(Math.cos(2.5 * (a - a0))), 1.8), rr = R * (0.28 + 0.72 * arm) * v;
    const bend = 0.15 * Math.sin(a * 3 + ph) * v;
    const h = R * 0.22 * (1 - v * v) ** 0.6 * (0.5 + 0.5 * arm) + 0.002;
    return [x + Math.cos(a + bend) * rr, y + h - 0.002 + 0.003 * nz.simplex2(Math.cos(a) * v * 9 + ph, Math.sin(a) * v * 9), z + Math.sin(a + bend) * rr];
  }, 80, 8, (u, v) => mul3(ca, 0.8 + 0.25 * (1 - v)), () => [0, MAT.pillar]);
}

/** Rubble: bleached broken branch fragments and pebbles lying on the sand (aprons at the reef foot). */
function rubble(G, x, y, z, s, rnd) {
  const n = 1 + Math.floor(rnd() * 3);
  for (let k = 0; k < n; k++) {
    const a = rnd() * Math.PI * 2, L = s * (0.018 + 0.025 * rnd()), r = s * (0.004 + 0.004 * rnd());
    const px = x + (rnd() - 0.5) * 0.03, pz = z + (rnd() - 0.5) * 0.03, d = [Math.cos(a), 0.15 * (rnd() - 0.6), Math.sin(a)];
    const c = jit(mix3(lin('#E6DAC4'), rnd() < 0.5 ? lin('#C88AA0') : lin('#9AA878'), rnd() * 0.45), rnd, 0.1);
    const { pts } = bendPath([px, y - r * 0.2, pz], V.norm(d), L, 3, rnd, 0, 0.3);
    tube(G, pts, () => r, 6, () => c, () => [0, MAT.misc], { tip: true, rJit: 0.15, rnd });
  }
  if (rnd() < 0.6) {
    const peb = E.icosphere({ radius: 1, detail: 1 }), r = s * (0.006 + 0.01 * rnd()), c = jit(lin('#8C857C'), rnd, 0.2);
    G.mesh(peb, M4.trs([x + (rnd() - 0.5) * 0.04, y + r * 0.2, z + (rnd() - 0.5) * 0.04], [rnd(), rnd() * 6, 0], [r * 1.3, r * 0.6, r]), () => c, [0, MAT.misc]);
  }
}

/** Giant clam (Tridacna): fluted shell halves and a vivid patterned mantle in the gape. */
function giantClam(G, x, y, z, s, rnd, pal, nz) {
  const [mantle, spot] = pal, Lc = s * (0.08 + 0.03 * rnd()), Wc = Lc * 0.55, a0 = rnd() * Math.PI * 2, ph = rnd() * 9;
  const ex = [Math.cos(a0), 0, Math.sin(a0)], ez = [-ex[2], 0, ex[0]];
  const W = (u, w, h) => [x + ex[0] * u + ez[0] * w, y + h, z + ex[2] * u + ez[2] * w];
  const shellC = lin('#D8D0BC');
  for (const sg of [-1, 1]) {
    surface(G, (u, v) => {
      const t = (u - 0.5) * 2, prof = Math.sqrt(Math.max(0, 1 - t * t));
      const flute = 1 + 0.12 * Math.abs(Math.sin(t * 5 * Math.PI / 2 + 0.3)) ;
      const ang = v * Math.PI * 0.5;
      const w = sg * Wc * 0.5 * Math.sin(ang) * prof * flute + sg * 0.002;
      const h = Wc * 0.9 * (1 - Math.cos(ang)) * prof * flute * 0.9 - 0.006;
      return W(t * Lc * 0.5, sg * Wc * 0.5 * prof * flute - w + sg * 0.002, Wc * 0.95 * prof - h);
    }, 28, 10, (u, v) => mul3(shellC, 0.55 + 0.4 * v), () => [0, MAT.misc]);
  }
  // mantle: wavy band filling the gape
  surface(G, (u, v) => {
    const t = (u - 0.5) * 2, prof = Math.sqrt(Math.max(0, 1 - t * t));
    const w = (v - 0.5) * 2 * Wc * 0.62 * prof;
    const h = Wc * 0.95 * prof + 0.004 + 0.006 * Math.sin(t * 14 + ph) * prof * Math.abs(v - 0.5) * 2;
    return W(t * Lc * 0.52, w, h);
  }, 40, 8, (u, v, p) => {
    const spots = nz.simplex2(p[0] * 220 + ph, p[2] * 220) > 0.45 ? 1 : 0;
    return mix3(mix3(mantle, mul3(mantle, 0.5), Math.abs(v - 0.5) * 1.2), spot, spots * 0.8);
  }, () => [1, MAT.mantle]);
}

/** Zoanthid carpet: tightly packed button polyps (short stalk + flat disc + bright mouth). */
function zoanthids(G, x, y, z, s, rnd, pal, groundAt) {
  const [ca, cb] = pal, n = 26 + Math.floor(rnd() * 30), R = s * 0.07;
  for (let k = 0; k < n; k++) {
    const a = rnd() * Math.PI * 2, d = Math.sqrt(rnd()) * R, px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d, py = groundAt(px, pz);
    const r = s * (0.0055 + 0.003 * rnd()), h = s * (0.008 + 0.008 * rnd());
    tube(G, [[px, py - 0.004, pz], [px, py + h, pz]], () => r * 0.8, 7, () => mul3(ca, 0.6), () => [0, MAT.polyp], { tip: false });
    surface(G, (u, v) => { const th = u * Math.PI * 2; return [px + Math.cos(th) * v * r * 1.25, py + h + 0.0015 * (1 - v * v), pz + Math.sin(th) * v * r * 1.25]; }, 9, 2,
      (u, v) => mix3(cb, ca, sm(0.25, 0.6, v)), (u, v) => [1 - v * 0.5, MAT.polyp]);
  }
}

// ───────────────────────────── reef layout ─────────────────────────────
const PAL = {
  staghorn: [['#B486DC', '#F3DDFF'], ['#E8964C', '#FFE2B4'], ['#45C2B6', '#C2FFF2'], ['#D2C472', '#FFF6C4'], ['#8E9AE8', '#E2E8FF']],
  bushy: [['#F06EA4', '#FFD2E6'], ['#9AD860', '#F0FFB8'], ['#E85A52', '#FFB4A0'], ['#6AA8F0', '#D8ECFF'], ['#C8A050', '#FFE8A8']],
  table: [['#6FAE9C', '#C8F7E2'], ['#BE9868', '#F2DDB0'], ['#9686D4', '#E2D8FF'], ['#7FA860', '#DCF2A8']],
  foliose: [['#8A9A4E', '#D8E890'], ['#A276C4', '#EAD0FF'], ['#C07A4C', '#F2C79C'], ['#5C9AA8', '#B8EAF0']],
  brain: [['#D8BE5A', '#5E8A3A'], ['#E48A4E', '#7A3A2A'], ['#8ED07A', '#2E5A48'], ['#C87AAA', '#5A2E52'], ['#B8C8D0', '#3A5068']],
  pillar: [['#E2AE6A', '#FFF0C8'], ['#D6A27A', '#FFE6C2']],
  barrel: [['#9A4632', '#D07A58'], ['#B0663A', '#E8A070']],
  tube: [['#9A4ED0', '#D8A8FF'], ['#F0BE38', '#FFE89A'], ['#EE7436', '#FFC090'], ['#4FB0EC', '#B8E4FF'], ['#E268AA', '#FFC4E2']],
  fan: [['#BE2E6A', '#F27AB0'], ['#E8AE2E', '#FFE07A'], ['#E0542E', '#FFA070'], ['#8C44C6', '#D6A2FF']],
  soft: [['#FF5C88', '#FFB0C8', '#F6DCE6'], ['#FF3A4E', '#FF9A7A', '#F8D8D2'], ['#FF9844', '#FFD08A', '#F8E4CC'], ['#C9B6FF', '#FFFFFF', '#EEE8FF']],
  leather: [['#D8CA92', '#B8A878'], ['#B8A6C8', '#9A88A8'], ['#A8C89A', '#88A87A']],
  anemone: [['#7AD07A', '#FF4FA6', '#B85A3A'], ['#E8C8A0', '#B66AF0', '#C88A5A'], ['#F08A4A', '#FFD070', '#C04A3A'], ['#60C8C0', '#F8F8FF', '#3A6A80']],
  grass: [['#3E7A46', '#8CC06A'], ['#4E8A3E', '#A8C870']],
  star: [['#E8502E'], ['#3E6AD8'], ['#F0A030']],
  clam: [['#2E6EF0', '#9AF0FF'], ['#1EA88A', '#E0FF70'], ['#7A3AD8', '#40E0FF']],
  zoa: [['#3AD06A', '#FF8A2A'], ['#FF6A3A', '#FFE04A'], ['#4AA8F0', '#B8FF6A'], ['#E04AA0', '#FFE0F0']],
};

/**
 * Place every colony. Returns { stat: Geo (rigid corals, sponges, clams…), sway: Geo (fans, soft corals, anemones,
 * seagrass), occ: [{x, z, r, ao}] (for the floor AO), hosts: anemone tops for the clownfish, obstacles: spheres }.
 */
function buildReef(shape, rocks, seed, density = 1, region = null) {
  const D = CORAL_REEF_DIMS, rnd = E.makeNoise(seed + 101).rand, nz = E.makeNoise(seed + 7);
  const stat = new Geo(), sway = new Geo(), occ = [], hosts = [], obstacles = [];
  const hw = D.slab.width / 2, hd = D.slab.depth / 2, rr = D.slab.radius;
  // region (extended scene): { pick(rnd, margin) -> [x, z], inside(x, z, margin), bad(x, y, z) } — default: the cube
  const ground = (x, z) => Math.max(shape.height(x, z), rockTopAt(rocks, x, z));
  const info = (x, z) => {
    const e = 0.03, y = ground(x, z);
    const sl = Math.hypot(ground(x + e, z) - ground(x - e, z), ground(x, z + e) - ground(x, z - e)) / (2 * e);
    const q = shape.parts(x, z), onRock = rockTopAt(rocks, x, z) > shape.height(x, z) + 0.01;
    return { y, sl, reef: onRock ? 1 : q.reef, ridge: q.ridge, mound: q.mound, onRock, groove: q.groove };
  };
  const inside = region ? region.inside : (x, z, m) => rrSdf(x, z, hw, hd, rr) < -m;
  const bad = region ? region.bad : (x, y, z) => rrSdf(x, z, hw, hd, rr) > -0.02 || y > D.level - 0.2;
  // every generator runs through a guard: a colony that would poke through the glass (or the surface) is rolled back
  const fit = (fn) => (G, ...a) => {
    const cp = [G.P.length, G.N.length, G.U.length, G.C.length, G.I.length];
    fn(G, ...a);
    for (let i = cp[0]; i < G.P.length; i += 3) {
      if (bad(G.P[i], G.P[i + 1], G.P[i + 2])) {
        G.P.length = cp[0]; G.N.length = cp[1]; G.U.length = cp[2]; G.C.length = cp[3]; G.I.length = cp[4];
        return false;
      }
    }
    return true;
  };
  const W = Object.fromEntries(Object.entries({ tableCoral, brainCoral, barrelSponge, pillarCoral, giantClam, seaFan, tubeSponges, foliose, softTree,
    leatherCoral, anemone, staghorn, bushy, zoanthids, urchin, starfish, rubble }).map(([k, f]) => [k, fit(f)]));
  const placed = [];
  const free = (x, z, r) => placed.every((p) => Math.hypot(x - p.x, z - p.z) > (r + p.r) * 0.82);
  const mark = (x, z, r, ao = 0.35, keep = true) => { if (keep) placed.push({ x, z, r }); occ.push({ x, z, r, ao }); };
  // random point satisfying a predicate
  const pick = (pred, r, margin, tries = 400) => {
    for (let t = 0; t < tries; t++) {
      const [x, z] = region ? region.pick(rnd, margin) : [(rnd() * 2 - 1) * (hw - margin), (rnd() * 2 - 1) * (hd - margin)];
      if (!inside(x, z, margin) || !free(x, z, r)) continue;
      const I = info(x, z);
      if (pred(I, x, z)) return [x, z, I];
    }
    return null;
  };
  // a colony: n members of one species/palette scattered around a centre
  const colony = (centre, n, spread, r, pred, place, margin) => {
    let made = 0;
    for (let t = 0; t < n * 12 && made < n; t++) {
      const a = rnd() * Math.PI * 2, d = spread * Math.sqrt(rnd());
      const x = centre[0] + Math.cos(a) * d, z = centre[1] + Math.sin(a) * d;
      if (!inside(x, z, margin) || !free(x, z, r)) continue;
      const I = info(x, z);
      if (!pred(I)) continue;
      place(x, I.y, z, I); made++;
    }
    return made;
  };
  const top = (I) => I.reef > 0.75 && I.sl < 0.9;
  const face = (I) => (I.ridge > 0.12 && I.ridge < 0.92 && I.sl > 0.35) || (I.onRock && I.sl > 0.5);
  const sandy = (I) => I.reef < 0.12 && I.sl < 0.35;
  const edgeSand = (I) => I.reef < 0.45 && I.sl < 0.6;
  const pal = (list) => list[Math.floor(rnd() * list.length)].map(lin);
  const scale = (a, b) => a + (b - a) * rnd();
  const nOf = (k) => Math.max(1, Math.round(k * density));

  // big hero pieces first
  for (let k = 0; k < nOf(7); k++) {   // table corals, often cantilevered over the drop-off
    const p = pick((I) => I.reef > 0.55 && I.sl < 1.3, 0.15, 0.22); if (!p) continue;
    const s = scale(0.85, 1.3);
    W.tableCoral(stat, p[0], p[2].y, p[1], s, rnd, pal(PAL.table), nz); mark(p[0], p[1], 0.15 * s, 0.5);
    obstacles.push([p[0], p[2].y + 0.08 * s, p[1], 0.17 * s]);
  }
  for (let k = 0; k < nOf(9); k++) {   // brain corals: mounds, ridge top and a few on the sand edge
    const p = pick((I) => (I.mound > 0.05 || top(I) || edgeSand(I)) && I.sl < 0.8, 0.12, 0.16); if (!p) continue;
    const s = k < 2 ? scale(0.17, 0.22) : scale(0.07, 0.15);
    W.brainCoral(stat, p[0], p[2].y, p[1], s, rnd, pal(PAL.brain), nz, s > 0.16 ? 6 : 5); mark(p[0], p[1], s, 0.6);
    obstacles.push([p[0], p[2].y, p[1], s * 1.05]);
  }
  for (let k = 0; k < nOf(3); k++) {   // barrel sponges on the ridge
    const p = pick((I) => top(I) && I.ridge > 0.6, 0.12, 0.25); if (!p) continue;
    const s = scale(0.9, 1.3);
    W.barrelSponge(stat, p[0], p[2].y, p[1], s, rnd, pal(PAL.barrel), nz); mark(p[0], p[1], 0.12 * s, 0.55);
    obstacles.push([p[0], p[2].y + 0.15 * s, p[1], 0.15 * s]);
  }
  for (let k = 0; k < nOf(3); k++) {   // pillar corals
    const p = pick((I) => top(I) || I.mound > 0.08, 0.08, 0.2); if (!p) continue;
    const s = scale(0.9, 1.4);
    W.pillarCoral(stat, p[0], p[2].y, p[1], s, rnd, pal(PAL.pillar), nz); mark(p[0], p[1], 0.08 * s, 0.45);
    obstacles.push([p[0], p[2].y + 0.18 * s, p[1], 0.12 * s]);
  }
  for (let k = 0; k < nOf(3); k++) {   // giant clams wedged in the reef top
    const p = pick((I) => top(I), 0.06, 0.2); if (!p) continue;
    W.giantClam(stat, p[0], p[2].y, p[1], scale(0.9, 1.3), rnd, pal(PAL.clam), nz); mark(p[0], p[1], 0.06, 0.3);
  }
  // sea fans along the drop-off and on rocks (tall, broadside to the surge)
  for (let k = 0; k < nOf(8); k++) {
    const p = pick((I) => (face(I) || top(I)) && I.ridge > 0.2, 0.06, 0.28); if (!p) continue;
    const c = pal(PAL.fan), s = scale(0.8, 1.25);
    colony([p[0], p[1]], 1 + (rnd() < 0.4 ? 1 : 0), 0.08, 0.05, (I) => I.reef > 0.2, (x, y, z) => { W.seaFan(sway, x, y, z, s * scale(0.8, 1.1), rnd, c); mark(x, z, 0.05, 0.25); }, 0.28);
  }
  // tube sponge clusters on the face and rocks
  for (let k = 0; k < nOf(7); k++) {
    const p = pick((I) => face(I) || (I.onRock && I.sl < 1.5) || top(I), 0.06, 0.2); if (!p) continue;
    const s = scale(0.8, 1.3);
    W.tubeSponges(stat, p[0], p[2].y, p[1], s, rnd, pal(PAL.tube), nz); mark(p[0], p[1], 0.05 * s, 0.4);
  }
  // foliose whorls on the steep face
  for (let k = 0; k < nOf(7); k++) {
    const p = pick((I) => face(I) || I.mound > 0.04, 0.07, 0.18); if (!p) continue;
    const c = pal(PAL.foliose);
    colony([p[0], p[1]], 2, 0.1, 0.06, (I) => I.reef > 0.3, (x, y, z) => { W.foliose(stat, x, y, z, scale(0.9, 1.4), rnd, c); mark(x, z, 0.07, 0.35); }, 0.18);
  }
  // soft tree corals in small groups on the face / ridge edge
  for (let k = 0; k < nOf(5); k++) {
    const p = pick((I) => face(I) || (top(I) && I.ridge < 0.95), 0.05, 0.2); if (!p) continue;
    const c = pal(PAL.soft);
    colony([p[0], p[1]], 2 + Math.floor(rnd() * 2), 0.09, 0.045, (I) => I.reef > 0.3, (x, y, z) => { W.softTree(sway, x, y, z, scale(0.8, 1.3), rnd, c); mark(x, z, 0.045, 0.25); }, 0.2);
  }
  // leather corals
  for (let k = 0; k < nOf(4); k++) {
    const p = pick((I) => top(I) || I.mound > 0.06, 0.08, 0.2); if (!p) continue;
    W.leatherCoral(sway, p[0], p[2].y, p[1], scale(0.9, 1.3), rnd, pal(PAL.leather), nz); mark(p[0], p[1], 0.1, 0.4);
  }
  // anemones on mound flanks and sand edges; the first two host clownfish
  for (let k = 0; k < nOf(7); k++) {
    const p = pick((I) => (I.mound > 0.01 || edgeSand(I) || top(I)) && I.sl < 0.9, 0.07, 0.2); if (!p) continue;
    const s = scale(1.0, 1.5);
    if (!W.anemone(sway, p[0], p[2].y, p[1], s, rnd, pal(PAL.anemone))) continue;
    mark(p[0], p[1], 0.07 * s, 0.3);
    hosts.push([p[0], p[2].y + 0.05 * s, p[1], 0.06 * s]);
  }
  // staghorn thickets (colonies of one palette)
  for (let k = 0; k < nOf(9); k++) {
    const p = pick((I) => top(I) || I.mound > 0.05, 0.08, 0.2); if (!p) continue;
    const c = pal(PAL.staghorn);
    colony([p[0], p[1]], 3 + Math.floor(rnd() * 4), 0.16, 0.075, (I) => I.reef > 0.4, (x, y, z) => { const s = scale(0.85, 1.25); W.staghorn(stat, x, y, z, s, rnd, c); mark(x, z, 0.08 * s, 0.4); obstacles.push([x, y + 0.08 * s, z, 0.1 * s]); }, 0.2);
  }
  // bushy colonies
  for (let k = 0; k < nOf(8); k++) {
    const p = pick((I) => top(I) || I.mound > 0.03 || face(I), 0.06, 0.18); if (!p) continue;
    const c = pal(PAL.bushy), warty = rnd() < 0.35;
    colony([p[0], p[1]], 2 + Math.floor(rnd() * 4), 0.12, 0.06, (I) => I.reef > 0.35, (x, y, z) => { const s = scale(0.85, 1.3); W.bushy(stat, x, y, z, s, rnd, c, warty); mark(x, z, 0.065 * s, 0.4); }, 0.18);
  }
  // zoanthid carpets on rocks and rubble
  for (let k = 0; k < nOf(9); k++) {
    const p = pick((I) => I.onRock || top(I) || face(I), 0.05, 0.15); if (!p) continue;
    W.zoanthids(stat, p[0], p[2].y, p[1], scale(0.9, 1.3), rnd, pal(PAL.zoa), ground); mark(p[0], p[1], 0.06, 0.15, false);
  }
  // filler: small brains, small bushes, small staghorns in the remaining reef gaps
  for (let k = 0; k < nOf(70); k++) {
    const p = pick((I) => I.reef > 0.45 && I.sl < 1.4, 0.035, 0.14, 120); if (!p) continue;
    const t = rnd(), [x, z, I] = p;
    if (t < 0.3) { const s = scale(0.035, 0.06); W.brainCoral(stat, x, I.y, z, s, rnd, pal(PAL.brain), nz, 4); mark(x, z, s, 0.4); }
    else if (t < 0.6) { const s = scale(0.5, 0.75); W.bushy(stat, x, I.y, z, s, rnd, pal(PAL.bushy), rnd() < 0.4); mark(x, z, 0.05 * s, 0.3); }
    else if (t < 0.78) { const s = scale(0.55, 0.8); W.staghorn(stat, x, I.y, z, s, rnd, pal(PAL.staghorn)); mark(x, z, 0.06 * s, 0.3); }
    else if (t < 0.9) { W.tubeSponges(stat, x, I.y, z, scale(0.5, 0.8), rnd, pal(PAL.tube), nz); mark(x, z, 0.035, 0.3); }
    else { W.foliose(stat, x, I.y, z, scale(0.6, 0.9), rnd, pal(PAL.foliose)); mark(x, z, 0.05, 0.3); }
  }
  // urchins at rock feet, starfish on the sand
  for (let k = 0; k < nOf(9); k++) {
    const rk = rocks[Math.floor(rnd() * rocks.length)], a = rnd() * Math.PI * 2;
    const x = rk.x + Math.cos(a) * rk.rx * 1.05, z = rk.z + Math.sin(a) * rk.rz * 1.05;
    if (!inside(x, z, 0.1) || !free(x, z, 0.03)) continue;
    W.urchin(stat, x, shape.height(x, z), z, scale(0.8, 1.2), rnd); mark(x, z, 0.03, 0.3);
  }
  for (let k = 0; k < nOf(5); k++) {
    const p = pick(sandy, 0.05, 0.15); if (!p) continue;
    W.starfish(stat, p[0], p[2].y, p[1], 1, rnd, pal(PAL.star), nz); mark(p[0], p[1], 0.05, 0.15, false);
  }
  // rubble aprons at the reef foot and scattered over the sand
  for (let k = 0; k < nOf(110); k++) {
    const p = pick((I) => I.reef < 0.6 && I.sl < 0.8 && (I.reef > 0.12 || rnd() < 0.08), 0.01, 0.1, 60); if (!p) continue;
    W.rubble(stat, p[0], p[2].y, p[1], 1, rnd);
  }
  // seagrass meadows in the sand channels
  for (let k = 0; k < nOf(16); k++) {
    const p = pick(sandy, 0.02, 0.12); if (!p) continue;
    const c = pal(PAL.grass), R0 = scale(60, 130), R = scale(0.08, 0.16), n = LODF ? Math.round(R0 * Math.min(1, 0.15 + lodAt([p[0], 0, p[1]]))) : Math.round(R0);
    for (let b = 0; b < n; b++) {
      const a = rnd() * Math.PI * 2, d = R * Math.sqrt(rnd()), x = p[0] + Math.cos(a) * d, z = p[1] + Math.sin(a) * d;
      if (!inside(x, z, 0.06)) continue;
      const I = info(x, z);
      if (I.reef > 0.3 || !free(x, z, 0.004)) continue;
      seagrass(sway, x, I.y, z, scale(0.8, 1.2) * (1 - 0.4 * d / R), rnd, c);
    }
    occ.push({ x: p[0], z: p[1], r: R, ao: 0.12 });
  }
  return { stat, sway, occ, hosts, obstacles };
}

// ───────────────────────────── fish + ray meshes ─────────────────────────────
// fish: length 1, nose at +x; uv.x = 0 nose .. 1 tail tip (drives the tail wiggle), colour.x = 1 on fins.
function buildFishMesh() {
  const P = [], N = [], U = [], C = [], I = [];
  const NS = 16, NR = 12, x0 = 0.5, x1 = -0.24;
  const ry = (u) => Math.max(0.004, 0.13 * Math.sqrt(sm(0, 0.3, u)) * (1 - 0.72 * sm(0.3, 1, u)));
  P.push(x0, 0, 0); N.push(1, 0, 0); U.push(0, 0); C.push(0, 0, 0);
  for (let i = 1; i <= NS; i++) {
    const u = i / NS, x = x0 + (x1 - x0) * u, a = ry(u), b = a * 0.42 + 0.004;
    for (let k = 0; k < NR; k++) {
      const t = (k / NR) * Math.PI * 2;
      P.push(x, Math.cos(t) * a, Math.sin(t) * b); N.push(0, Math.cos(t), Math.sin(t)); U.push(0.5 - x, 0); C.push(0, 0, 0);
    }
  }
  const tail = P.length / 3; P.push(x1 - 0.004, 0, 0); N.push(-1, 0, 0); U.push(0.5 - x1, 0); C.push(0, 0, 0);
  const ringAt = (i, k) => 1 + (i - 1) * NR + (k % NR);
  for (let k = 0; k < NR; k++) I.push(0, ringAt(1, k), ringAt(1, k + 1));
  for (let i = 1; i < NS; i++) for (let k = 0; k < NR; k++) {
    const a = ringAt(i, k), b = ringAt(i, k + 1), c = ringAt(i + 1, k + 1), d = ringAt(i + 1, k);
    I.push(a, d, c, a, c, b);
  }
  for (let k = 0; k < NR; k++) I.push(tail, ringAt(NS, k + 1), ringAt(NS, k));
  orient(P, I, (a, b, c) => {
    const m = (j) => P[a * 3 + j] + P[b * 3 + j] + P[c * 3 + j];
    const y = m(1), z = m(2);
    return Math.abs(y) + Math.abs(z) < 1e-6 ? [m(0) > 0 ? 1 : -1, 0, 0] : [0, y, z];
  });
  const body = rawMesh(P, N, U, C, I);
  E.computeNormals(body);
  const FP = [...body.positions], FN = [...body.normals], FU = [...body.uvs], FC = [...body.colors], FI = [...body.indices];
  const tri = (a, b, c) => {
    const s = FP.length / 3;
    for (const p of [a, b, c]) { FP.push(p[0], p[1], 0); FN.push(0, 0, 1); FU.push(0.5 - p[0], 0); FC.push(1, 0, 0); }
    const ti = [s, s + 1, s + 2];
    orient(FP, ti, () => [0, 0, 1]);
    FI.push(...ti);
  };
  const rt = [x1 + 0.02, 0.026], rb = [x1 + 0.02, -0.026], tt = [-0.5, 0.13], nt = [-0.43, 0], tb = [-0.5, -0.13];
  tri(rt, tt, nt); tri(rt, nt, rb); tri(rb, nt, tb);
  const ryx = (x) => ry((x0 - x) / (x0 - x1));
  tri([0.12, ryx(0.12) - 0.006], [-0.12, ryx(-0.12) - 0.006], [-0.15, ryx(-0.12) + 0.07]);
  tri([0.12, ryx(0.12) - 0.006], [-0.02, ryx(-0.02) + 0.05], [-0.12, ryx(-0.12) - 0.006]);
  tri([-0.02, -ryx(-0.02) + 0.006], [-0.16, -ryx(-0.16) + 0.006], [-0.19, -ryx(-0.16) - 0.055]);
  // pectoral fin stubs (both sides, small)
  return rawMesh(FP, FN, FU, FC, FI);
}

// eagle ray: nose at +x, half-span 0.5 along z; uv.x = |z| (flap weight), colour.x = 1 on the tail
function buildRayMesh() {
  const P = [], N = [], U = [], C = [], I = [];
  const NX = 30, NZ = 26;
  const halfSpan = (x) => { // wing outline over x in [-0.25, 0.25]
    const t = (x + 0.25) / 0.5;   // 0 back .. 1 nose
    return 0.5 * Math.pow(Math.sin(Math.PI * Math.min(1, t * 1.05)), 0.8) * (1 - 0.55 * sm(0.55, 1, t)) * sm(0, 0.12, t) + 0.006;
  };
  const thick = (x, zr) => 0.045 * (1 - zr * zr) ** 1.6 * (0.4 + 0.6 * sm(-0.25, 0.1, x)) + 0.002;
  for (const sg of [1, -1]) {
    const start = P.length / 3;
    for (let i = 0; i <= NX; i++) {
      const x = -0.25 + 0.5 * i / NX, hs = halfSpan(x);
      for (let j = 0; j <= NZ; j++) {
        const zr = -1 + 2 * j / NZ, z = zr * hs, y = sg * thick(x, zr) + 0.01 * (1 - zr * zr) * (sg > 0 ? 1 : 0.3);
        const swept = -0.08 * Math.abs(zr) ** 2;   // wing tips swept back
        P.push(x + swept, y, z); N.push(0, sg, 0); U.push(Math.abs(z), 0); C.push(0, 0, 0);
      }
    }
    for (let i = 0; i < NX; i++) for (let j = 0; j < NZ; j++) {
      const a = start + i * (NZ + 1) + j, b = a + 1, c = a + NZ + 1, d = c + 1;
      I.push(a, b, d, a, d, c);
    }
  }
  const m = rawMesh(P, N, U, C, I);
  E.computeNormals(m);
  orientByNormals(m.positions, m.normals, m.indices);
  // fix normal sign: top surface (first half) must point up
  const half = (NX + 1) * (NZ + 1);
  for (let k = 0; k < half * 2; k++) { const want = k < half ? 1 : -1; if (m.normals[k * 3 + 1] * want < 0) { m.normals[k * 3] *= -1; m.normals[k * 3 + 1] *= -1; m.normals[k * 3 + 2] *= -1; } }
  orientByNormals(m.positions, m.normals, m.indices);
  // long whip tail
  const G = new Geo();
  G.mesh(m, null, null, (p) => [Math.abs(p[2]), 0]);
  const pts = []; for (let i = 0; i <= 10; i++) pts.push([-0.22 - i * 0.07, 0.008, 0]);
  tube(G, pts, (t) => 0.008 * (1 - 0.85 * t), 5, () => [1, 0, 0], () => [0, 0], { tip: true });
  for (let k = G.count - 56; k < G.count; k++) G.C[k * 3] = 1;
  return G.build();
}

// ───────────────────────────── water + glass shader ─────────────────────────────
const WATER_WGSL = /* wgsl */`
struct ReefW {
  dims: vec4f,    // half width, half depth, corner radius, 0
  origin: vec4f,  // centre x, block bottom y, centre z, water level y
  deep: vec4f,    // colour kept after 1 unit of water (linear), absorption scale
  scat: vec4f,    // in-scatter colour under the surface (linear), refraction strength
  fx: vec4f,      // caustics, light shafts, wave amplitude, downwelling darkening
  low: vec4f,     // in-scatter colour at the floor (linear), extra path for rays lost through the far glass
  flr: vec4f,     // floor approximation: front y, ridge y (above the block bottom), ridge edge, 0
};
@group(1) @binding(0) var<uniform> RW: ReefW;

fn crHash21(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453); }
fn crHash22(p: vec2f) -> vec2f {
  let q = vec2f(dot(p, vec2f(127.1, 311.7)), dot(p, vec2f(269.5, 183.3)));
  return fract(sin(q) * 43758.5453);
}
fn crNoise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (vec2f(3.0) - 2.0 * f);
  let a = mix(crHash21(i), crHash21(i + vec2f(1.0, 0.0)), u.x);
  let b = mix(crHash21(i + vec2f(0.0, 1.0)), crHash21(i + vec2f(1.0, 1.0)), u.x);
  return mix(a, b, u.y);
}
fn crEdge(p: vec2f, t: f32) -> f32 {
  let ip = floor(p);
  let fp = fract(p);
  var d1 = 8.0;
  var d2 = 8.0;
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) {
      let g = vec2f(f32(i), f32(j));
      let hh = crHash22(ip + g);
      let o = vec2f(0.5) + 0.42 * sin(vec2f(t) * (vec2f(0.6) + 0.5 * hh.yx) + 6.2831853 * hh);
      let d = length(g + o - fp);
      if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) { d2 = d; }
    }
  }
  return d2 - d1;
}
fn crCaustic(p: vec2f, t: f32) -> f32 {
  let a = crEdge(p * 5.0, t * 0.8);
  let b = crEdge(p * 7.5 + vec2f(3.1, 1.7), t * 1.1);
  return exp(-a * 7.0) * 0.6 + exp(-b * 9.0) * 0.4;
}
fn crShaft(p: vec2f, t: f32) -> f32 {
  let a = crNoise(p * 2.6 + vec2f(t * 0.06, t * 0.025));
  let b = crNoise(p * 6.5 - vec2f(t * 0.1, -t * 0.045));
  return pow(sat(a * 0.7 + b * 0.3 - 0.2) * 1.45, 3.0) * 2.4;
}
fn crFoot(p: vec2f) -> f32 {
  let q = abs(p - RW.origin.xz) - (RW.dims.xy - vec2f(RW.dims.z));
  return length(max(q, vec2f(0.0))) + min(max(q.x, q.y), 0.0) - RW.dims.z;
}
fn crWave(p: vec2f, t: f32) -> vec3f {
  let fade = sat(-crFoot(p) / 0.12);
  var dirs = array<vec2f, 3>(vec2f(0.8, 0.6), vec2f(-0.5, 0.866), vec2f(0.954, -0.3));
  var ks = array<f32, 3>(11.0, 19.0, 33.0);
  var am = array<f32, 3>(1.0, 0.5, 0.25);
  var h = 0.0;
  var g = vec2f(0.0);
  for (var i = 0; i < 3; i++) {
    let k = ks[i];
    let d = dirs[i];
    let a = am[i] * RW.fx.z;
    let w = sqrt(k * 0.98);
    let ph = dot(p, d) * k - t * w + f32(i) * 2.1;
    h += a * sin(ph);
    g += a * k * cos(ph) * d;
  }
  return vec3f(h, g) * fade;
}
// floor approximation for bent rays (front sand flats rising to the ridge at the back)
fn crFloorY(p: vec2f) -> f32 {
  let b = -(0.58 * (p.x - RW.origin.x) + 0.81 * (p.y - RW.origin.z));
  return RW.origin.y + RW.flr.x + (RW.flr.y - RW.flr.x) * smoothstep(-0.16, 0.14, b - RW.flr.z);
}
fn crHitFloor(o: vec3f, d: vec3f) -> f32 {
  var t = max((crFloorY(o.xz) - o.y) / d.y, 0.0);
  for (var i = 0; i < 4; i++) { t = max((crFloorY((o + d * t).xz) - o.y) / d.y, 0.0); }
  return t;
}
fn crExit(o: vec3f, d: vec3f) -> f32 {
  let lo = vec3f(RW.origin.x - RW.dims.x, RW.origin.y, RW.origin.z - RW.dims.y);
  let hi = vec3f(RW.origin.x + RW.dims.x, RW.origin.w + 0.01, RW.origin.z + RW.dims.y);
  let dd = select(d, vec3f(1e-6), abs(d) < vec3f(1e-6));
  let inv = vec3f(1.0) / dd;
  let t0 = (lo - o) * inv;
  let t1 = (hi - o) * inv;
  let tf = max(t0, t1);
  return max(min(tf.x, min(tf.y, tf.z)), 0.0);
}
// in-scatter colour at height y: bright teal under the surface, deep navy at the floor
fn crScatAt(y: f32) -> vec3f {
  let u = sat((y - RW.origin.y) / max(RW.origin.w - RW.origin.y, 0.1));
  return mix(RW.low.rgb, RW.scat.rgb, pow(u, 1.3));
}

struct RWOut {
  @builtin(position) pos: vec4f,
  @location(0) wp: vec3f,
  @location(1) nrm: vec3f,
  @location(2) flags: vec2f,
};
@vertex fn vs_water(@location(0) p: vec3f, @location(1) n: vec3f, @location(2) uv: vec2f, @location(3) col: vec3f) -> RWOut {
  var o: RWOut;
  var w = p;
  if (col.x > 0.5) { w.y = RW.origin.w + crWave(p.xz, F.camPos.w).x; }
  o.wp = w;
  o.nrm = n;
  o.flags = col.xy;
  o.pos = F.viewProj * vec4f(w, 1.0);
  return o;
}

@fragment fn fs_water(v: RWOut) -> @location(0) vec4f {
  let t = F.camPos.w;
  let fc = v.pos.xy;
  let vpMax = F.viewport.xy - vec2f(1.0);
  let uv = fc * F.viewport.zw;
  let aspect = F.viewport.x * F.viewport.w;
  let isWall = v.flags.y > 0.5;
  let wl = RW.origin.w;

  var N = normalize(v.nrm);
  if (!isWall) {
    let wv = crWave(v.wp.xz, t);
    let rp = v.wp.xz * 40.0;
    let cap = vec2f(crNoise(rp + vec2f(t * 0.7, t * 0.3)), crNoise(rp * 1.3 + vec2f(5.2 - t * 0.4, 1.7 - t * 0.8))) - vec2f(0.5);
    let g = wv.yz + cap * 0.05 * sat(-crFoot(v.wp.xz) / 0.08);
    N = normalize(vec3f(-g.x, 1.0, -g.y));
  }
  let Vd = normalize(F.camPos.xyz - v.wp);
  let rd = -Vd;
  let nv = clamp(dot(N, Vd), 1e-3, 1.0);

  let surfD = linDepth(v.pos.z);
  let d0 = opaqueDepthAt(fc);
  let thick0 = max(linDepth(d0) - surfD, 0.0);
  let Nv = (F.view * vec4f(N, 0.0)).xyz;
  let kref = RW.scat.w * 0.05 * sat(thick0 * 3.0) * select(1.0, 0.35, isWall);
  var ruv = uv + vec2f(-Nv.x / aspect, Nv.y) * kref;
  var dr = opaqueDepthAt(clamp(ruv * F.viewport.xy, vec2f(0.0), vpMax));
  if (linDepth(dr) < surfD) { ruv = uv; dr = d0; }
  var hp = F.invViewProj * vec4f(vec2f(ruv.x * 2.0 - 1.0, 1.0 - ruv.y * 2.0), dr, 1.0);
  var fp = hp.xyz / hp.w;
  var outside = crFoot(fp.xz) > 0.01 || fp.y < RW.origin.y - 0.005;
  if (outside) {
    ruv = uv; dr = d0;
    hp = F.invViewProj * vec4f(vec2f(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0), d0, 1.0);
    fp = hp.xyz / hp.w;
    outside = crFoot(fp.xz) > 0.01 || fp.y < RW.origin.y - 0.005;
  }
  var bg = sampleOpaque(ruv);
  // rays that would leave through the far glass: the cube reads as solid open water (no window onto the room);
  // a bent ray that meets the reef floor first shows the floor instead
  var lostL = -1.0;
  if (outside) {
    var rt = rd;
    if (!isWall) {
      let rf = refract(rd, N, 0.75);
      if (dot(rf, rf) > 1e-4) { rt = normalize(rf); }
    }
    let te = crExit(v.wp, rt);
    let tf = select(1e9, crHitFloor(v.wp, rt), rt.y < -0.02);
    var got = false;
    if (tf < te) {
      let pm = v.wp + rt * tf;
      let cp = F.viewProj * vec4f(pm, 1.0);
      let suv = vec2f(cp.x / cp.w * 0.5 + 0.5, 0.5 - cp.y / cp.w * 0.5);
      if (all(suv > vec2f(0.002)) && all(suv < vec2f(0.998)) && crFoot(pm.xz) < -0.01) {
        bg = sampleOpaque(suv) * smoothstep(0.0, 0.3, te - tf);
        fp = pm;
        got = true;
        lostL = tf + (1.0 - smoothstep(0.0, 0.3, te - tf)) * RW.low.w;
      }
    }
    if (!got) {
      bg = vec3f(0.0);
      fp = v.wp + rt * te;
      lostL = te + RW.low.w;
    }
  }

  let L = normalize(F.sunDir.xyz);
  let Ly = max(L.y, 0.3);
  let dv = wl - fp.y;
  let sigma = -log(max(RW.deep.rgb, vec3f(0.002))) * RW.deep.w;
  let inside = crFoot(fp.xz) < 0.0 && fp.y > RW.origin.y - 0.01 && lostL < 0.0;
  if (inside && dv > 0.0) {
    // caustics on everything under the surface, only where the key light reaches
    let sp = fp.xz + L.xz * dv / Ly;
    let bend = crWave(sp, t).yz;
    let cpos = sp + bend * min(dv, 0.45) * 3.0;
    let ca = crCaustic(cpos, t) * mix(1.0, 0.45, sat(dv * 0.4)) * smoothstep(0.0, 0.02, dv);
    let lit = shadowAt(fp, vec3f(0.0, 1.0, 0.0), fc);
    bg *= 1.0 + ca * RW.fx.x * lit * sat(L.y);
    // downwelling light fades (red first) with depth below the surface
    bg *= exp(-sigma * dv * RW.fx.w);
  }

  // Beer-Lambert along the path inside the cube, plus height-dependent in-scatter
  let segL = min(min(distance(v.wp, fp), crExit(v.wp, rd)), 4.6);
  let pathL = select(segL, min(lostL, 5.5), lostL > 0.0);
  let T = exp(-sigma * pathL);
  let shS = shadowAt(v.wp, N, fc);
  let ym = mix(v.wp.y, fp.y, 0.55);
  let scat = mix(crScatAt(v.wp.y), crScatAt(ym), 0.65) * (0.8 + 0.2 * shS);
  var body = bg * T + scat * (vec3f(1.0) - T);

  // light shafts: march the view ray in the water, look up along the sun to the surface pattern
  if (RW.fx.y > 0.0) {
    let shaftL = min(pathL, 4.6);
    let jit = ign(fc);
    var acc = vec3f(0.0);
    for (var i = 0; i < 20; i++) {
      let s = (f32(i) + jit) / 20.0 * shaftL;
      let q = v.wp + rd * s;
      let k = max(wl - q.y, 0.0) / Ly;
      let sp = q.xz + L.xz * k;
      let pat = crShaft(sp, t) * sat(-crFoot(sp) / 0.15) * smoothstep(-0.05, 0.4, q.y - RW.origin.y);
      acc += exp(-sigma * (k * 0.6 + s)) * pat;
    }
    let endOn = 1.0 - 0.85 * smoothstep(0.55, 0.95, abs(dot(rd, L)));
    body += acc * (shaftL / 20.0) * F.sunColor.rgb * RW.scat.rgb * RW.fx.y * 0.55 * endOn;
  }

  // Fresnel reflection + key-light glint
  let f0 = select(0.02, 0.04, isWall);
  let fr = f0 + (1.0 - f0) * pow(sat(1.0 - nv), 5.0);
  let R = reflect(-Vd, N);
  let refl = envColor(R, select(0.05, 0.02, isWall), 1.0) * F.ambient.w * vec3f(0.7, 0.85, 1.0);
  let H = normalize(L + Vd);
  let nl = sat(dot(N, L));
  let nh = sat(dot(N, H));
  let vh = sat(dot(Vd, H));
  let a = select(0.12 * 0.12, 0.04 * 0.04, isWall);
  let spec = min(D_GGX(nh, a) * V_Smith(nv, nl, a) * (f0 + (1.0 - f0) * pow(1.0 - vh, 5.0)) * F.sunColor.rgb * nl * shS, vec3f(40.0));
  var c = body * (1.0 - fr) + refl * fr + spec;
  if (!isWall) {
    let ed = -crFoot(v.wp.xz);
    let ml = 1.0 - smoothstep(0.0, 0.014, ed);
    c = mix(c, (irradiance(vec3f(0.0, 1.0, 0.0)) * 0.55 + F.sunColor.rgb * 0.06) * vec3f(0.8, 0.92, 0.9), ml * 0.7);
  } else {
    c *= mix(vec3f(1.0), vec3f(0.85, 0.95, 0.93), 0.25);
    let ml = 1.0 - smoothstep(0.004, 0.011, wl - v.wp.y);
    c += (irradiance(N) * 0.5 + F.sunColor.rgb * 0.05) * vec3f(0.8, 0.92, 0.9) * ml;
  }
  return vec4f(fogMix(c, v.wp), 1.0);
}
`;

// ───────────────────────────── reef + life shader (opaque hook) ─────────────────────────────
const LIFE_WGSL = /* wgsl */`
struct FishI { p: vec4f, d: vec4f, c: vec4f, e: vec4f };   // pos + scale | heading + tail phase | colour A + species | colour B + body height
struct ReefU {
  prm: vec4f,    // sway amount, tempo, surge x, surge z
  misc: vec4f,   // fish count, tail wiggle, bubble count, 0
  ray0: vec4f,   // ray position, scale
  ray1: vec4f,   // ray heading, flap phase
  fish: array<FishI, ${MAX_FISH}>,
  bub: array<vec4f, ${MAX_BUB}>,
};
@group(1) @binding(0) var<uniform> RU: ReefU;

fn crH3(p: vec3f) -> f32 { return fract(sin(dot(p, vec3f(127.1, 311.7, 74.7))) * 43758.5453); }
fn crN3(p: vec3f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (vec3f(3.0) - 2.0 * f);
  let a = mix(mix(crH3(i), crH3(i + vec3f(1.0, 0.0, 0.0)), u.x), mix(crH3(i + vec3f(0.0, 1.0, 0.0)), crH3(i + vec3f(1.0, 1.0, 0.0)), u.x), u.y);
  let b = mix(mix(crH3(i + vec3f(0.0, 0.0, 1.0)), crH3(i + vec3f(1.0, 0.0, 1.0)), u.x), mix(crH3(i + vec3f(0.0, 1.0, 1.0)), crH3(i + vec3f(1.0, 1.0, 1.0)), u.x), u.y);
  return mix(a, b, u.z);
}

// per material: x roughness, y bump amount, z bump frequency (1/world), w fluorescence
fn crMatA(i: i32) -> vec4f {
  var m = array<vec4f, 13>(
    vec4f(0.55, 0.45, 260.0, 0.10),  // 0 branching coral
    vec4f(0.6, 0.35, 300.0, 0.08),   // 1 plates
    vec4f(0.45, 0.25, 420.0, 0.10),  // 2 brain
    vec4f(0.75, 0.45, 380.0, 0.12),  // 3 pillar / fuzzy
    vec4f(0.85, 0.6, 160.0, 0.04),   // 4 sponge
    vec4f(0.6, 0.0, 1.0, 0.10),      // 5 sea fan
    vec4f(0.45, 0.0, 1.0, 0.16),     // 6 soft tree coral
    vec4f(0.35, 0.0, 1.0, 0.30),     // 7 anemone tentacles
    vec4f(0.55, 0.0, 1.0, 0.0),      // 8 seagrass
    vec4f(0.5, 0.2, 200.0, 0.0),     // 9 misc (urchin, clam shell, anemone column)
    vec4f(0.6, 0.5, 340.0, 0.05),    // 10 leather coral
    vec4f(0.3, 0.15, 300.0, 0.45),   // 11 clam mantle
    vec4f(0.4, 0.0, 1.0, 0.35));     // 12 zoanthid polyps
  return m[clamp(i, 0, 12)];
}
// per material: x translucency, y clearcoat, z sway kind (0 none, 1 lean, 2 writhe, 3 flutter), w spec
fn crMatB(i: i32) -> vec4f {
  var m = array<vec4f, 13>(
    vec4f(0.05, 0.15, 0.0, 0.6), vec4f(0.08, 0.15, 0.0, 0.6), vec4f(0.05, 0.3, 0.0, 0.7), vec4f(0.1, 0.0, 0.0, 0.4),
    vec4f(0.05, 0.0, 0.0, 0.3), vec4f(0.3, 0.1, 1.0, 0.5), vec4f(0.55, 0.2, 1.0, 0.6), vec4f(0.45, 0.35, 2.0, 0.8),
    vec4f(0.4, 0.15, 3.0, 0.5), vec4f(0.05, 0.25, 0.0, 0.6), vec4f(0.15, 0.1, 1.0, 0.5), vec4f(0.2, 0.5, 0.0, 0.8),
    vec4f(0.3, 0.4, 0.0, 0.7));
  return m[clamp(i, 0, 12)];
}

struct RVOut {
  @builtin(position) pos: vec4f,
  @location(0) wp: vec3f,
  @location(1) wn: vec3f,
  @location(2) col: vec3f,
  @location(3) info: vec2f,   // material id, glow mask
};
@vertex fn vs_reef(@location(0) p: vec3f, @location(1) n: vec3f, @location(2) uv: vec2f, @location(3) col: vec3f) -> RVOut {
  let mi = i32(floor(uv.y));
  let ph = fract(uv.y) * 6.2831853;
  let kind = crMatB(mi).z;
  let t = F.camPos.w * RU.prm.y;
  let sd = vec3f(RU.prm.z, 0.0, RU.prm.w);
  let side = vec3f(-RU.prm.w, 0.0, RU.prm.z);
  var w = p;
  var glow = uv.x;
  if (kind > 0.5) {
    let wt = uv.x;
    glow = sat(wt / 0.012);
    // one slow surge travels across the reef; every swaying thing leans with it
    let wave = sin(t * 0.85 - dot(p.xz, sd.xz) * 2.4 + ph * 0.3);
    var d = vec3f(0.0);
    if (kind < 1.5) {
      d = sd * wave * wt + side * 0.25 * sin(t * 1.3 + ph) * wt;
    } else if (kind < 2.5) {
      d = sd * wave * wt * 0.5 + vec3f(sin(t * 1.7 + ph + wt * 420.0), 0.35 * sin(t * 1.3 + ph * 1.3 + wt * 300.0), cos(t * 1.5 + ph * 1.7 + wt * 380.0)) * wt * 0.9;
    } else {
      d = sd * (wave * 0.8 + 0.3) * wt + side * 0.35 * sin(t * 2.1 + ph + wt * 60.0) * wt;
    }
    d *= RU.prm.x;
    w = p + d;
    w.y -= dot(d.xz, d.xz) * 2.5;   // keep lengths roughly constant: a leaning tip drops a little
  }
  var o: RVOut;
  o.wp = w;
  o.wn = n;
  o.col = col;
  o.info = vec2f(f32(mi), glow);
  o.pos = F.viewProj * vec4f(w, 1.0);
  return o;
}
@fragment fn fs_reef(v: RVOut, @builtin(front_facing) ff: bool) -> @location(0) vec4f {
  var N = normalize(v.wn);
  if (!ff) { N = -N; }
  let mi = i32(v.info.x + 0.5);
  let ma = crMatA(mi);
  let mb = crMatB(mi);
  let Vd = normalize(F.camPos.xyz - v.wp);
  // procedural micro relief (corallites, polyps, sponge pores) as a bump on the normal
  var cav = 1.0;
  if (ma.y > 0.0) {
    let q = v.wp * ma.z;
    let n0 = crN3(q);
    let g = vec3f(crN3(q + vec3f(0.5, 0.0, 0.0)) - n0, crN3(q + vec3f(0.0, 0.5, 0.0)) - n0, crN3(q + vec3f(0.0, 0.0, 0.5)) - n0) * 2.0;
    N = normalize(N - (g - N * dot(g, N)) * ma.y);
    cav = 0.82 + 0.18 * smoothstep(0.2, 0.7, n0);
  }
  let L = normalize(F.sunDir.xyz);
  var s: Surf;
  s.base = v.col * cav;
  s.rough = ma.x; s.metal = 0.0; s.cc = mb.y; s.ccr = 0.3; s.spec = mb.w;
  let sh = shadowAt(v.wp, N, v.pos.xy);
  var c = shadeLit(v.wp, N, Vd, s, sh);
  c += s.base * F.sunColor.rgb * sat(dot(-N, L)) * mb.x * 0.3 * sh;                    // thin tissue: light from behind
  c += s.base * irradiance(vec3f(0.0, 1.0, 0.0)) * mb.x * 0.25 * pow(1.0 - sat(dot(N, Vd)), 2.0);   // soft rim
  c += v.col * ma.w * (0.35 + 0.65 * v.info.y) * 0.9;                                    // fluorescence: self-lit, survives the blue
  return vec4f(fogMix(c, v.wp), 1.0);
}

// ── fish ──
struct FVOut {
  @builtin(position) pos: vec4f,
  @location(0) wp: vec3f,
  @location(1) wn: vec3f,
  @location(2) lp: vec3f,
  @location(3) ln: vec3f,
  @location(4) ca: vec4f,
  @location(5) cb: vec4f,
  @location(6) fin: f32,
};
@vertex fn vs_fish(@builtin(instance_index) ii: u32, @location(0) p: vec3f, @location(1) n: vec3f, @location(2) uv: vec2f, @location(3) col: vec3f) -> FVOut {
  let fi = RU.fish[ii];
  let u = uv.x;
  let tw = RU.misc.y * u * u;
  let ph = fi.d.w - u * 4.5;
  var lp = p;
  lp.y *= fi.e.w;
  lp.z += sin(ph) * tw;
  let f = normalize(fi.d.xyz);
  let sd = normalize(cross(f, vec3f(0.0, 1.0, 0.0)));
  let up = cross(sd, f);
  let w = fi.p.xyz + (f * lp.x + up * lp.y + sd * lp.z) * fi.p.w;
  var o: FVOut;
  o.wp = w;
  let ln = normalize(vec3f(n.x * fi.e.w, n.y, n.z * fi.e.w));
  o.wn = f * ln.x + up * ln.y + sd * ln.z;
  o.lp = vec3f(p.x, p.y, p.z);
  o.ln = n;
  o.ca = fi.c;
  o.cb = fi.e;
  o.fin = col.x;
  o.pos = F.viewProj * vec4f(w, 1.0);
  return o;
}
@fragment fn fs_fish(v: FVOut, @builtin(front_facing) ff: bool) -> @location(0) vec4f {
  var N = normalize(v.wn);
  if (!ff) { N = -N; }
  let Vd = normalize(F.camPos.xyz - v.wp);
  let x = v.lp.x;
  let y = v.lp.y;
  let u = 0.5 - x;
  let sp = i32(v.ca.w + 0.5);
  let A = v.ca.rgb;
  let B = v.cb.rgb;
  let side = smoothstep(0.3, 0.6, abs(v.ln.z));
  var base = A;
  var finC = A * 0.8;
  if (sp == 0) {          // chromis / anthias: plain body, darker back, pale belly, accent stripe under the eye
    base = mix(mix(A, vec3f(0.9), 0.3), A * 0.6, smoothstep(-0.04, 0.07, y));
    let st = (1.0 - smoothstep(0.008, 0.016, abs(y + 0.4 * (x - 0.3) - 0.0))) * smoothstep(0.08, 0.14, u) * (1.0 - smoothstep(0.24, 0.3, u)) * side;
    base = mix(base, B, st);
    finC = mix(A, B, 0.5);
  } else if (sp == 1) {   // blue tang: royal blue, black palette mark, yellow tail
    base = A;
    let mark = smoothstep(-0.005, 0.02, y - 0.05 * sin(u * 3.0) + 0.02) * (1.0 - smoothstep(0.065, 0.09, y)) * smoothstep(0.15, 0.25, u) * (1.0 - smoothstep(0.7, 0.8, u));
    base = mix(base, vec3f(0.01, 0.012, 0.03), mark * side);
    base = mix(base, B, smoothstep(0.72, 0.78, u));
    finC = mix(A * 0.7, vec3f(0.02), 0.4);
  } else if (sp == 2) {   // angelfish: yellow to blue, thin bright stripes
    base = mix(A, B, smoothstep(-0.08, 0.1, y + 0.2 * (u - 0.5)));
    let st = smoothstep(0.82, 0.96, sin(u * 46.0 + y * 20.0));
    base = mix(base, vec3f(0.25, 0.65, 1.0), st * 0.6 * side);
    finC = mix(B, A, 0.4);
  } else if (sp == 3) {   // parrotfish: teal scales with pink edges
    let sc = fract(u * 26.0 + abs(y) * 12.0);
    base = mix(A, B, smoothstep(0.75, 0.95, sc) * 0.7);
    base = mix(base, B, smoothstep(0.0, 0.12, u) * (1.0 - smoothstep(0.12, 0.2, u)) * 0.6);
    finC = mix(A, B, 0.6);
  } else {                // clownfish: orange with white bands outlined in black
    let b1 = abs(u - 0.2);
    let b2 = abs(u - 0.5);
    let b3 = abs(u - 0.84);
    let band = min(b1 - 0.03, min(b2 - 0.04 + 0.015 * y * 10.0, b3 - 0.02));
    base = A;
    base = mix(base, vec3f(0.02), (1.0 - smoothstep(0.0, 0.008, band)) * side);
    base = mix(base, vec3f(0.95), (1.0 - smoothstep(-0.008, 0.0, band)) * side);
    finC = A;
  }
  let eye = (1.0 - smoothstep(0.014, 0.022, length(vec2f(x - 0.36, y - 0.022)))) * smoothstep(0.4, 0.7, abs(v.ln.z));
  base = mix(base, vec3f(0.01), eye);
  var s: Surf;
  s.base = base;
  s.rough = 0.32; s.metal = 0.0; s.cc = 0.6; s.ccr = 0.12; s.spec = 1.0;
  if (v.fin > 0.5) {
    s.base = finC;
    s.cc = 0.0; s.rough = 0.5;
  }
  let sh = shadowAt(v.wp, N, v.pos.xy);
  var c = shadeLit(v.wp, N, Vd, s, sh);
  c += s.base * 0.12;   // vivid reef colours read through the blue
  return vec4f(fogMix(c, v.wp), 1.0);
}

// ── eagle ray ──
struct YVOut {
  @builtin(position) pos: vec4f,
  @location(0) wp: vec3f,
  @location(1) wn: vec3f,
  @location(2) lp: vec3f,
  @location(3) ln: vec3f,
  @location(4) tail: f32,
};
@vertex fn vs_ray(@location(0) p: vec3f, @location(1) n: vec3f, @location(2) uv: vec2f, @location(3) col: vec3f) -> YVOut {
  let az = abs(p.z) / 0.5;
  let ph = RU.ray1.w;
  var lp = p;
  let flap = sin(ph - az * 1.6);
  lp.y += 0.13 * pow(az, 1.5) * flap;
  lp.x -= 0.03 * pow(az, 2.0) * (1.0 - cos(ph - az * 1.6));
  var ln = n;
  ln = normalize(vec3f(ln.x, ln.y, ln.z - sign(p.z) * 0.33 * 1.5 * pow(az, 0.5) * flap * sign(n.y)));
  if (col.x > 0.5) {
    let k = -(p.x + 0.22);
    lp.z += sin(ph * 0.5 - k * 6.0) * 0.04 * k;
    lp.y += sin(ph * 0.5 - k * 5.0 + 1.0) * 0.02 * k;
  }
  let f = normalize(RU.ray1.xyz);
  let sd = normalize(cross(f, vec3f(0.0, 1.0, 0.0)));
  let up = cross(sd, f);
  let w = RU.ray0.xyz + (f * lp.x + up * lp.y - sd * lp.z) * RU.ray0.w;
  var o: YVOut;
  o.wp = w;
  o.wn = f * ln.x + up * ln.y - sd * ln.z;
  o.lp = p;
  o.ln = n;
  o.tail = col.x;
  o.pos = F.viewProj * vec4f(w, 1.0);
  return o;
}
@fragment fn fs_ray(v: YVOut, @builtin(front_facing) ff: bool) -> @location(0) vec4f {
  var N = normalize(v.wn);
  if (!ff) { N = -N; }
  let Vd = normalize(F.camPos.xyz - v.wp);
  let topSide = v.ln.y > 0.0;
  var base = vec3f(0.92, 0.93, 0.95);
  if (topSide || v.tail > 0.5) {
    base = vec3f(0.035, 0.045, 0.06);
    // white spots (spotted eagle ray)
    let q = v.lp.xz * 34.0;
    let cell = floor(q);
    let f = fract(q) - vec2f(0.5) - (vec2f(crH3(vec3f(cell, 1.0)), crH3(vec3f(cell, 2.0))) - vec2f(0.5)) * 0.5;
    let spot = 1.0 - smoothstep(0.12, 0.2, length(f));
    if (v.tail < 0.5) { base = mix(base, vec3f(0.85, 0.88, 0.9), spot * step(0.25, crH3(vec3f(cell, 3.0)))); }
  }
  var s: Surf;
  s.base = base;
  s.rough = 0.4; s.metal = 0.0; s.cc = 0.4; s.ccr = 0.2; s.spec = 0.8;
  let sh = shadowAt(v.wp, N, v.pos.xy);
  let c = shadeLit(v.wp, N, Vd, s, sh);
  return vec4f(fogMix(c, v.wp), 1.0);
}

// ── bubbles: camera-facing discs, premultiplied alpha ──
struct BVOut {
  @builtin(position) pos: vec4f,
  @location(0) q: vec2f,
  @location(1) wp: vec3f,
};
@vertex fn vs_bub(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> BVOut {
  var corners = array<vec2f, 6>(vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, 1.0));
  let b = RU.bub[ii];
  let q = corners[vi];
  let right = vec3f(F.view[0][0], F.view[1][0], F.view[2][0]);
  let up = vec3f(F.view[0][1], F.view[1][1], F.view[2][1]);
  let w = b.xyz + (right * q.x + up * q.y) * b.w;
  var o: BVOut;
  o.q = q;
  o.wp = w;
  o.pos = F.viewProj * vec4f(w, 1.0);
  if (b.w <= 0.0) { o.pos = vec4f(2.0, 2.0, 2.0, 1.0); }
  return o;
}
@fragment fn fs_bub(v: BVOut) -> @location(0) vec4f {
  let r = length(v.q);
  if (r > 1.0) { discard; }
  let rim = pow(r, 5.0);
  let hl = 1.0 - smoothstep(0.0, 0.28, length(v.q - vec2f(-0.35, 0.4)));
  let light = irradiance(vec3f(0.0, 1.0, 0.0)) * 1.3 + F.sunColor.rgb * 0.18;
  let a = sat(rim * 0.85 + 0.06 + hl * 0.9) * (1.0 - smoothstep(0.92, 1.0, r) * 0.5);
  let c = light * (rim * 0.9 + 0.08) + F.sunColor.rgb * hl * 0.6;
  return vec4f(c * a, a);
}
`;

// ───────────────────────────── palette ─────────────────────────────
export function derivePalette(p = {}) { return { ...CORAL_REEF_PALETTE, ...p }; }

// ───────────────────────────── createCoralReef ─────────────────────────────
/**
 * Build the coral reef diorama into `scene`.
 * opts: palette (partial CORAL_REEF_PALETTE), seed (7), density (1), fish (school sizes scale, 1), floor (true),
 *       environment (true), autoUpdate (true), caustics (1.3), shafts (1.15), sway (1), absorption (0.2),
 *       refraction (0.4), waves (0.002), depthDarken (0.32), capturePointer (false)
 *       extended (false): the same reef without the block-only parts, for scenes/coral-reef-extended.js — no floor,
 *         no floor mesh (top, cut sides, bottom cap: the caller draws the floor from shape.height / reefFloorColor and
 *         the returned occ list), no water body (the caller draws the water volume).
 * Returns { update(t, dt), onPointer(event, viewport) -> bool, burst(x, y, z), dispose(), items, ready, dims, stats,
 *           shape, rocks, occ, pal }.
 */
export function createCoralReef(engine, scene, opts = {}) {
  const pal = derivePalette(opts.palette || {});
  const D = CORAL_REEF_DIMS, base = D.base, wl = base + D.level;
  const seed = opts.seed ?? 7;
  const shape = makeShape(seed);
  const items = [];
  const add = (m, mat, tr) => { const it = scene.add(m, mat, tr); items.push(it); return it; };

  const ext = !!opts.extended;
  if (opts.environment !== false) scene.setEnvironment(CORAL_REEF_ENV);
  if (opts.floor !== false && !ext) add(E.plane({ width: 240, depth: 240 }), { color: pal.floor, roughness: 0.92, castShadow: false });

  // ── static geometry ──
  const rocks = rockList(shape);
  const reef = buildReef(shape, rocks, seed, opts.density ?? 1);
  const floor = buildFloor(shape, pal, reef.occ);
  if (!ext) {
    add(floor.top, { color: '#FFFFFF', roughness: 0.9 }, { position: [0, base, 0] });
    add(floor.skirt, { color: '#FFFFFF', roughness: 0.92 }, { position: [0, base, 0] });
  }
  const rockMesh = buildRocks(rocks, pal, seed).build();
  add(rockMesh, { color: '#FFFFFF', roughness: 0.82, clearcoat: 0.08 }, { position: [0, base, 0] });
  // reef geometry is built in block-local y; shift to world once
  const shiftY = (m) => { const P = m.positions; for (let i = 1; i < P.length; i += 3) P[i] += base; m.bounds = E.computeBounds(P); return m; };
  const statMesh = shiftY(reef.stat.build()), swayMesh = shiftY(reef.sway.build());
  const fishMesh = buildFishMesh(), rayMesh = buildRayMesh();
  const wat = buildWater();
  const ground = (x, z) => base + Math.max(shape.height(x, z), rockTopAt(rocks, x, z));
  const obstacles = reef.obstacles.map(([x, y, z, r]) => [x, y + base, z, r]);
  for (const r of rocks) obstacles.push([r.x, base + r.cy, r.z, Math.max(r.rx, r.rz) * 1.05]);
  const hosts = reef.hosts.map(([x, y, z, r]) => [x, y + base, z, r]);
  const stats = {
    vertices: floor.top.positions.length / 3 + floor.skirt.positions.length / 3 + rockMesh.positions.length / 3 + statMesh.positions.length / 3 + swayMesh.positions.length / 3,
    reefStatic: statMesh.positions.length / 3, reefSway: swayMesh.positions.length / 3, rocks: rockMesh.positions.length / 3, floor: floor.top.positions.length / 3,
  };

  // ── life ──
  const rng = E.makeNoise(seed + 13).rand, wn = E.makeNoise(seed + 19);
  const fishScale = opts.fish ?? 1;
  const hwB = D.slab.width / 2 - 0.28, hdB = D.slab.depth / 2 - 0.28, rB = D.slab.radius;
  const yHi = wl - 0.16;
  const fish = [];
  const spawn = (n, cfg) => {
    for (let i = 0; i < n && fish.length < MAX_FISH; i++) {
      const a = rng() * Math.PI * 2;
      const c = cfg.home();
      fish.push({ ...cfg, p: [c[0] + (rng() - 0.5) * 0.3, c[1] + (rng() - 0.5) * 0.2, c[2] + (rng() - 0.5) * 0.3], v: [Math.cos(a) * 0.12, 0, Math.sin(a) * 0.12],
        h: [Math.cos(a), 0, Math.sin(a)], ph: rng() * 6.28, s: cfg.size * (0.85 + 0.3 * rng()), tone: 0.88 + 0.24 * rng(), wander: rng() * 100, goal: c.slice(), goalT: 0 });
    }
  };
  const chromisN = Math.round(32 * fishScale), anthiasN = Math.round(22 * fishScale);
  spawn(chromisN, { kind: 'school', group: 0, species: 0, ca: lin('#58C8EA'), cb: lin('#E8F8FF'), hgt: 1.15, size: 0.1, speed: [0.12, 0.3], home: () => [0.2, base + 1.15, 0.2] });
  spawn(anthiasN, { kind: 'school', group: 1, species: 0, ca: lin('#FF7A3A'), cb: lin('#FFE04A'), hgt: 1.1, size: 0.095, speed: [0.1, 0.26], home: () => [-0.35, base + 0.95, -0.1] });
  spawn(2, { kind: 'solo', species: 2, ca: lin('#F2D23A'), cb: lin('#2A6AD8'), hgt: 1.9, size: 0.17, speed: [0.06, 0.14], home: () => [(rng() - 0.5) * 1.2, base + 0.85, (rng() - 0.5) * 1.2] });
  spawn(2, { kind: 'solo', species: 1, ca: lin('#2A5ADC'), cb: lin('#F2D23A'), hgt: 1.55, size: 0.14, speed: [0.08, 0.18], home: () => [(rng() - 0.5) * 1.2, base + 1.0, (rng() - 0.5) * 1.2] });
  spawn(1, { kind: 'solo', species: 3, ca: lin('#2EB8A0'), cb: lin('#F07AB0'), hgt: 1.25, size: 0.24, speed: [0.07, 0.15], home: () => [0.3, base + 0.8, 0.5] });
  hosts.slice(0, 2).forEach((hst, i) => spawn(i === 0 ? 2 : 1, { kind: 'clown', host: hst, species: 4, ca: lin('#FF6A1A'), cb: lin('#FFFFFF'), hgt: 1.3, size: 0.06, speed: [0.03, 0.12], home: () => [hst[0], hst[1] + 0.04, hst[2]] }));
  const ray = { a: rng() * 6.28, p: [0, base + 1.5, 0], h: [1, 0, 0], ph: 0, s: 0.5 };
  let threat = null;   // { o, d, t0 } from a tap

  const steerSoft = (f, acc) => {
    const p = f.p;
    const sd = rrSdf(p[0], p[2], hwB, hdB, rB);
    if (sd > -0.15) { const k = (sd + 0.15) / 0.15 * 1.8, l = Math.hypot(p[0], p[2]) || 1; acc[0] -= p[0] / l * k; acc[2] -= p[2] / l * k; }
    const lo = ground(p[0], p[2]) + 0.09;
    if (p[1] < lo + 0.08) acc[1] += (lo + 0.08 - p[1]) * 16;
    if (p[1] > yHi - 0.06) acc[1] -= (p[1] - yHi + 0.06) * 16;
    for (const o of obstacles) {
      const dx = p[0] - o[0], dy = p[1] - o[1], dz = p[2] - o[2], d = Math.hypot(dx, dy, dz) || 1, m = o[3] + 0.08;
      if (d < m) { const k = (m - d) * 12 / d; acc[0] += dx * k; acc[1] += dy * k * 0.6; acc[2] += dz * k; }
    }
  };
  const fleeOf = (f, t) => {
    if (!threat) return 0;
    const age = t - threat.t0;
    if (age > 3) { threat = null; return 0; }
    const q = V.sub(f.p, threat.o), along = Math.max(0, V.dot(q, threat.d)), c = V.add(threat.o, V.scale(threat.d, along));
    const dx = f.p[0] - c[0], dy = f.p[1] - c[1], dz = f.p[2] - c[2], d = Math.hypot(dx, dy, dz) || 1e-3;
    const R = 0.6;
    if (d > R) return 0;
    const k = (1 - d / R) * Math.exp(-age * 1.2) * 9;
    f.a[0] += dx / d * k; f.a[1] += dy / d * k * 0.5; f.a[2] += dz / d * k;
    return Math.exp(-age * 1.2) * (1 - d / R);
  };
  const stepFish = (t, dt) => {
    const R2 = 0.4 * 0.4, SEP = 0.12;
    const goals = [
      [Math.cos(t * 0.1) * 0.45, base + 1.15 + 0.3 * Math.sin(t * 0.07 + 1.0), Math.sin(t * 0.1) * 0.38],
      [-0.3 + 0.25 * Math.sin(t * 0.13), base + 0.95 + 0.18 * Math.sin(t * 0.09), -0.15 + 0.25 * Math.cos(t * 0.11)],
    ];
    for (let i = 0; i < fish.length; i++) {
      const f = fish[i], p = f.p, acc = [0, 0, 0];
      f.a = acc;
      if (f.kind === 'school') {
        const ali = [0, 0, 0], coh = [0, 0, 0], sep = [0, 0, 0];
        let cnt = 0;
        for (let j = 0; j < fish.length; j++) {
          const g = fish[j];
          if (j === i || g.kind !== 'school') continue;
          const q = g.p, dx = p[0] - q[0], dy = p[1] - q[1], dz = p[2] - q[2], d2 = dx * dx + dy * dy + dz * dz;
          if (d2 > R2) continue;
          if (d2 < SEP * SEP) { const k = 1 / Math.max(d2, 1e-4) * 0.008; sep[0] += dx * k; sep[1] += dy * k; sep[2] += dz * k; }
          if (g.group !== f.group) continue;
          cnt++;
          for (let c = 0; c < 3; c++) { ali[c] += g.v[c]; coh[c] += q[c]; }
        }
        if (cnt) for (let c = 0; c < 3; c++) acc[c] += (ali[c] / cnt - f.v[c]) * 1.1 + (coh[c] / cnt - p[c]) * 0.8;
        const goal = goals[f.group];
        for (let c = 0; c < 3; c++) acc[c] += sep[c] * 2.2 + (goal[c] - p[c]) * 0.22;
        acc[0] += 0.06 * wn.simplex3(i * 7.1, t * 0.35, 0); acc[2] += 0.06 * wn.simplex3(i * 7.1, t * 0.35, 5); acc[1] += 0.02 * wn.simplex3(i * 7.1, t * 0.3, 9);
      } else if (f.kind === 'solo') {
        if (t > f.goalT || Math.hypot(f.goal[0] - p[0], f.goal[2] - p[2]) < 0.1) {
          const gx = (rng() * 2 - 1) * 0.75, gz = (rng() * 2 - 1) * 0.75;
          f.goal = [gx, Math.max(ground(gx, gz) + 0.18, base + 0.55) + rng() * 0.45, gz]; f.goalT = t + 6 + rng() * 6;
        }
        for (let c = 0; c < 3; c++) acc[c] += (f.goal[c] - p[c]) * 0.35;
        acc[0] += 0.04 * wn.simplex3(i * 3.3, t * 0.25, 1); acc[2] += 0.04 * wn.simplex3(i * 3.3, t * 0.25, 4);
      } else {   // clownfish: hover in their anemone
        const h = f.host, k = i * 1.7;
        const tgt = [h[0] + Math.cos(t * 0.6 + k) * h[3] * 0.7, h[1] + 0.03 + 0.02 * Math.sin(t * 0.9 + k), h[2] + Math.sin(t * 0.5 + k) * h[3] * 0.7];
        for (let c = 0; c < 3; c++) acc[c] += (tgt[c] - p[c]) * 2.5 - f.v[c] * 1.2;
      }
      if (f.kind !== 'clown') steerSoft(f, acc);
      f.fear = fleeOf(f, t);
    }
    for (const f of fish) {
      const v = f.v, p = f.p;
      for (let c = 0; c < 3; c++) v[c] += f.a[c] * dt;
      let sp = Math.hypot(v[0], v[1], v[2]) || 1e-3;
      const hi = f.speed[1] * (1 + 2.2 * (f.fear || 0));
      const lim = Math.max(f.speed[0], Math.min(hi, sp));
      for (let c = 0; c < 3; c++) v[c] *= lim / sp;
      sp = lim;
      const vyMax = 0.4 * sp; if (Math.abs(v[1]) > vyMax) v[1] = Math.sign(v[1]) * vyMax;
      for (let c = 0; c < 3; c++) p[c] += v[c] * dt;
      if (f.kind !== 'clown') {
        const sd = rrSdf(p[0], p[2], hwB + 0.12, hdB + 0.12, rB);
        if (sd > 0) { const l = Math.hypot(p[0], p[2]) || 1; p[0] -= p[0] / l * sd; p[2] -= p[2] / l * sd; }
        p[1] = Math.max(ground(p[0], p[2]) + 0.05, Math.min(yHi, p[1]));
      }
      const k = 1 - Math.exp(-dt * 6), hv = V.norm([v[0], v[1], v[2]]);
      f.h = V.norm([f.h[0] + (hv[0] - f.h[0]) * k, f.h[1] + (hv[1] - f.h[1]) * k, f.h[2] + (hv[2] - f.h[2]) * k]);
      f.ph += dt * (7 + sp * 45);
    }
    // eagle ray: slow banked loop over the reef
    ray.a += dt * 0.16 * (threat ? 1.6 : 1);
    const a = ray.a;
    const np = [Math.cos(a) * 0.52, base + 1.55 + 0.12 * Math.sin(a * 2.0 + 0.7), Math.sin(a) * 0.4];
    const dv = V.sub(np, ray.p);
    if (V.len(dv) > 1e-6) { const hv = V.norm(dv), k = 1 - Math.exp(-dt * 4); ray.h = V.norm(V.add(ray.h, V.scale(V.sub(hv, ray.h), k))); }
    ray.p = np;
    ray.ph += dt * 2.1;
  };

  // ── bubbles ──
  const bubbles = [];
  const vents = [];
  for (let k = 0; k < 3; k++) {   // ambient streams from crevices at rock feet
    const r = rocks[(k * 4 + 1) % rocks.length], a = k * 2.1;
    const x = r.x + Math.cos(a) * r.rx * 0.8, z = r.z + Math.sin(a) * r.rz * 0.8;
    vents.push({ p: [x, ground(x, z) + 0.01, z], next: 0, gap: 0.5 + 0.4 * k });
  }
  const emit = (p, n, spread, rMin, rMax) => {
    for (let i = 0; i < n; i++) {
      if (bubbles.length >= MAX_BUB) bubbles.shift();
      bubbles.push({ p: [p[0] + (rng() - 0.5) * spread, p[1] + rng() * spread * 0.5, p[2] + (rng() - 0.5) * spread], r: rMin + (rMax - rMin) * rng() ** 2, ph: rng() * 6.28, vy: 0 });
    }
  };
  const stepBubbles = (t, dt) => {
    for (const v of vents) if (t > v.next) { emit(v.p, 1, 0.01, 0.006, 0.014); v.next = t + v.gap * (0.6 + 0.8 * rng()); }
    for (let i = bubbles.length - 1; i >= 0; i--) {
      const b = bubbles[i], term = 0.18 + b.r * 18;
      b.vy += (term - b.vy) * Math.min(1, dt * 3);
      b.p[1] += b.vy * dt;
      b.p[0] += Math.sin(t * 5 + b.ph) * b.r * 1.2 * dt * 10 + SURGE[0] * 0.02 * dt;
      b.p[2] += Math.cos(t * 4.3 + b.ph) * b.r * 1.2 * dt * 10 + SURGE[2] * 0.02 * dt;
      if (b.p[1] > wl - 0.02 - b.r) bubbles.splice(i, 1);
    }
  };

  // ── GPU resources ──
  const dev = engine.device;
  const S = GPUShaderStage;
  const wBuf = dev.createBuffer({ label: 'coral-reef-water', size: 112, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const oFloats = 16 + MAX_FISH * 16 + MAX_BUB * 4;
  const oData = new Float32Array(oFloats);
  const oBuf = dev.createBuffer({ label: 'coral-reef-life', size: oFloats * 4, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const fx = { caustics: opts.caustics ?? 1.3, shafts: opts.shafts ?? 1.15, sway: opts.sway ?? 1.0 };
  const writeWater = () => {
    const deep = lin(pal.water), st = lin(pal.scatTop), sl = lin(pal.scatLow);
    dev.queue.writeBuffer(wBuf, 0, new Float32Array([
      D.slab.width / 2, D.slab.depth / 2, D.slab.radius, 0,
      0, base, 0, wl,
      deep[0], deep[1], deep[2], opts.absorption ?? 0.2,
      st[0], st[1], st[2], opts.refraction ?? 0.4,
      fx.caustics, fx.shafts, opts.waves ?? 0.002, opts.depthDarken ?? 0.32,
      sl[0], sl[1], sl[2], 1.6,
      0.11, 0.72, -0.04, 0,
    ]));
  };
  const writeLife = () => {
    oData.fill(0);
    oData.set([fx.sway, 1.0, SURGE[0], SURGE[2], fish.length, 0.07, bubbles.length, 0,
      ray.p[0], ray.p[1], ray.p[2], ray.s, ray.h[0], ray.h[1], ray.h[2], ray.ph], 0);
    fish.forEach((f, i) => {
      const o = 16 + i * 16;
      oData.set([f.p[0], f.p[1], f.p[2], f.s, f.h[0], f.h[1], f.h[2], f.ph,
        f.ca[0] * f.tone, f.ca[1] * f.tone, f.ca[2] * f.tone, f.species, f.cb[0], f.cb[1], f.cb[2], f.hgt], o);
    });
    const bo = 16 + MAX_FISH * 16;
    bubbles.forEach((b, i) => oData.set([b.p[0], b.p[1], b.p[2], b.r], bo + i * 4));
    dev.queue.writeBuffer(oBuf, 0, oData);
  };
  writeWater(); writeLife();

  const wLayout = dev.createBindGroupLayout({ label: 'coral-reef-water', entries: [{ binding: 0, visibility: S.VERTEX | S.FRAGMENT, buffer: { type: 'uniform' } }] });
  const oLayout = dev.createBindGroupLayout({ label: 'coral-reef-life', entries: [{ binding: 0, visibility: S.VERTEX | S.FRAGMENT, buffer: { type: 'uniform' } }] });
  const wBG = dev.createBindGroup({ layout: wLayout, entries: [{ binding: 0, resource: { buffer: wBuf } }] });
  const oBG = dev.createBindGroup({ layout: oLayout, entries: [{ binding: 0, resource: { buffer: oBuf } }] });

  let pipes = null, disposed = false;
  const report = (m) => { E.gpuErrors.push('coral-reef: ' + m); console.error('[coral-reef] ' + m); };
  const compile = async (label, code) => {
    const mod = dev.createShaderModule({ label, code });
    const info = await mod.getCompilationInfo();
    let bad = false;
    for (const m of info.messages) { const s = `${label} wgsl ${m.type} L${m.lineNum}:${m.linePos} ${m.message}`; if (m.type === 'error') { bad = true; report(s); } else console.warn('[coral-reef] ' + s); }
    return bad ? null : mod;
  };
  const ready = (async () => {
    const [mW, mO] = await Promise.all([
      compile('coral-reef-water', E.WGSL.frame + E.WGSL.trans + WATER_WGSL),
      compile('coral-reef-life', E.WGSL.frame + LIFE_WGSL),
    ]);
    if (!mW || !mO) return false;
    const color = engine.formats.color, ms = { count: engine.formats.sampleCount }, depth = engine.formats.depth;
    const vbuf = [E.VERTEX_LAYOUT];
    const tLayout = dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.frame, wLayout, engine.layouts.trans] });
    const oPLayout = dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.frame, oLayout] });
    const premul = { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' }, alpha: { srcFactor: 'zero', dstFactor: 'one', operation: 'add' } };
    const tDepth = { format: depth, depthWriteEnabled: false, depthCompare: 'less' };
    const oDepth = { format: depth, depthWriteEnabled: true, depthCompare: 'less' };
    const op = (label, entry, extra = {}) => dev.createRenderPipelineAsync({ label, layout: oPLayout,
      vertex: { module: mO, entryPoint: 'vs_' + entry, buffers: extra.noBuf ? [] : vbuf },
      fragment: { module: mO, entryPoint: 'fs_' + entry, targets: [{ format: color, ...(extra.blend ? { blend: extra.blend } : {}) }] },
      primitive: { cullMode: 'none' }, depthStencil: extra.depth || oDepth, multisample: ms });
    dev.pushErrorScope('validation');
    let out = null;
    try {
      const [water, reefP, fishP, rayP, bubP] = await Promise.all([
        dev.createRenderPipelineAsync({ label: 'coral-reef-water', layout: tLayout,
          vertex: { module: mW, entryPoint: 'vs_water', buffers: vbuf }, fragment: { module: mW, entryPoint: 'fs_water', targets: [{ format: color }] },
          primitive: { cullMode: 'back' }, depthStencil: tDepth, multisample: ms }),
        op('coral-reef-reef', 'reef'),
        op('coral-reef-fish', 'fish'),
        op('coral-reef-ray', 'ray'),
        op('coral-reef-bubbles', 'bub', { noBuf: true, blend: premul, depth: tDepth }),
      ]);
      out = { water, reef: reefP, fish: fishP, ray: rayP, bub: bubP };
    } catch (e) { report('pipeline ' + (e.message || e)); }
    const err = await dev.popErrorScope();
    if (err) { report('pipeline ' + err.message); return false; }
    if (!out || disposed) return false;
    pipes = out; scene.changed();
    return true;
  })();

  const draw = (p, mesh, inst = 1) => { const g = engine.upload(mesh); p.setVertexBuffer(0, g.vb); p.setIndexBuffer(g.ib, 'uint32'); p.drawIndexed(g.count, inst); };
  const prevOpaque = scene.onOpaque;
  const onOpaque = (ctx) => {
    if (prevOpaque) prevOpaque(ctx);
    if (!pipes || disposed) return;
    const p = ctx.pass;
    p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, oBG);
    p.setPipeline(pipes.reef);
    if (statMesh.indices.length) draw(p, statMesh);
    if (swayMesh.indices.length) draw(p, swayMesh);
    if (fish.length) { p.setPipeline(pipes.fish); draw(p, fishMesh, fish.length); }
    p.setPipeline(pipes.ray); draw(p, rayMesh);
    if (bubbles.length) { p.setPipeline(pipes.bub); p.draw(6, bubbles.length); }
  };
  const prevTrans = scene.onTransparent;
  const onTransparent = (ctx) => {
    if (prevTrans) prevTrans(ctx);
    if (!pipes || disposed || ext) return;
    const p = ctx.pass;
    p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, wBG); p.setBindGroup(2, ctx.bindGroups.trans);
    p.setPipeline(pipes.water); draw(p, wat);
  };
  scene.onOpaque = onOpaque;
  scene.onTransparent = onTransparent;

  // ── per-frame ──
  let lastT = null, simT = 0;
  const update = (t, dt) => {
    if (disposed || t === lastT) return;
    if (dt == null) dt = lastT == null ? 1 / 60 : t - lastT;
    lastT = t;
    let rem = Math.min(Math.max(dt, 0), 0.1);
    while (rem > 1e-6) { const h = Math.min(rem, 1 / 60); simT += h; stepFish(simT, h); stepBubbles(simT, h); rem -= h; }
    writeLife();
  };
  const prevUpdate = scene.update;
  if (opts.autoUpdate !== false) scene.update = (t, dt) => { if (prevUpdate) prevUpdate(t, dt); update(t, dt); };

  // ── pointer: a tap scatters the fish away from the tap ray and releases a burst of bubbles ──
  const burst = (x, y, z) => { emit([x, y, z], 40, 0.08, 0.008, 0.032); scene.changed(); };
  const pickRay = (e, vp) => {
    let r;
    const cr = engine.canvas ? engine.canvas.getBoundingClientRect() : { left: 0, top: 0, width: innerWidth, height: innerHeight };
    if (vp.element) r = vp.element.getBoundingClientRect();
    else { const q = typeof vp.rect === 'function' ? vp.rect() : vp.rect || { x: 0, y: 0, w: cr.width, h: cr.height }; r = { left: cr.left + q.x, top: cr.top + q.y, width: q.w, height: q.h }; }
    if (!r.width || !r.height) return null;
    const x = ((e.clientX - r.left) / r.width) * 2 - 1, y = 1 - ((e.clientY - r.top) / r.height) * 2;
    const aspect = vp.px && vp.px.h ? vp.px.w / vp.px.h : r.width / r.height;
    const m = vp.camera.matrices(aspect).invViewProj;
    const a = M4.transformPoint(m, [x, y, 0]), b = M4.transformPoint(m, [x, y, 1]);
    return { o: a, d: V.norm(V.sub(b, a)) };
  };
  const onPointer = (e, vp) => {
    if (disposed || !vp || e.type !== 'pointerdown') return false;
    const ray0 = pickRay(e, vp); if (!ray0) return false;
    const { o, d } = ray0;
    // slab test against the cube box
    const lo = [-D.slab.width / 2, base, -D.slab.depth / 2], hi = [D.slab.width / 2, wl, D.slab.depth / 2];
    let t0 = 0, t1 = 1e9;
    for (let c = 0; c < 3; c++) {
      const inv = 1 / (Math.abs(d[c]) < 1e-9 ? 1e-9 : d[c]);
      let ta = (lo[c] - o[c]) * inv, tb = (hi[c] - o[c]) * inv;
      if (ta > tb) [ta, tb] = [tb, ta];
      t0 = Math.max(t0, ta); t1 = Math.min(t1, tb);
    }
    if (t0 >= t1) return false;
    // march to where the ray meets the reef (or take the middle of the water path)
    let hit = null;
    for (let s = t0; s <= t1; s += 0.01) {
      const p = V.add(o, V.scale(d, s));
      if (rrSdf(p[0], p[2], D.slab.width / 2, D.slab.depth / 2, D.slab.radius) < 0 && p[1] < ground(p[0], p[2])) { hit = V.add(o, V.scale(d, Math.max(t0, s - 0.01))); break; }
    }
    const at = hit || V.add(o, V.scale(d, (t0 + t1) / 2));
    threat = { o, d, t0: simT };
    burst(at[0], at[1] + 0.01, at[2]);
    vp.invalidate?.();
    return !!opts.capturePointer;
  };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    for (const it of items) scene.remove(it);
    if (scene.onOpaque === onOpaque) scene.onOpaque = prevOpaque || null;
    if (scene.onTransparent === onTransparent) scene.onTransparent = prevTrans || null;
    if (opts.autoUpdate !== false && scene.update) scene.update = prevUpdate || null;
    wBuf.destroy(); oBuf.destroy();
    // vertex / index buffers of every mesh this scene uploaded (the engine caches them per mesh in a WeakMap)
    const cache = engine._meshes;
    for (const m of [statMesh, swayMesh, fishMesh, rayMesh, wat, ...items.map((it) => it.mesh)]) {
      const g = cache && cache.get && cache.get(m);
      if (g) { g.vb.destroy(); g.ib.destroy(); cache.delete(m); }
    }
    scene.changed();
  };

  return { update, onPointer, burst, dispose, items, ready, dims: D, stats, fish, bubbles, shape, rocks, occ: reef.occ, pal };

  // water body: top grid (colour.x = 1, displaced by small waves) + side walls down to the bottom (colour.y = 1)
  function buildWater() {
    const hw = D.slab.width / 2, hd = D.slab.depth / 2, r = D.slab.radius;
    const G = footprintGrid(D.waterGrid, hw, hd, r);
    const WP = [], WN = [], WU = [], WC = [];
    for (let k = 0; k < G.gx.length; k++) { WP.push(G.gx[k], wl, G.gz[k]); WN.push(0, 1, 0); WU.push(0, 0); WC.push(1, 0, 0); }
    const WI = G.quads.slice();
    orient(WP, WI, () => [0, 1, 0]);
    const R = G.ring.length, wallStart = WP.length / 3, wallI = [];
    for (let k = 0; k < R; k++) {
      const q = G.ring[k], x = G.gx[q], z = G.gz[q], n = rrNormal(x, z, hw, hd, r);
      WP.push(x, wl, z, x, base, z); WN.push(...n, ...n); WU.push(0, 0, 0, 1); WC.push(0, 1, 0, 0, 1, 0);
    }
    for (let k = 0; k < R; k++) { const a = wallStart + k * 2, b = wallStart + ((k + 1) % R) * 2; wallI.push(a, a + 1, b + 1, a, b + 1, b); }
    orient(WP, wallI, (a, b, c) => [WN[a * 3] + WN[b * 3] + WN[c * 3], 0, WN[a * 3 + 2] + WN[b * 3 + 2] + WN[c * 3 + 2]]);
    WI.push(...wallI);
    return rawMesh(WP, WN, WU, WC, WI);
  }
}

/** Internals for offline checks (no GPU needed). */
export const _coralReefInternal = { makeShape, rockList, rockTopAt, buildReef, buildFloor, buildRocks, buildFishMesh, buildRayMesh, Geo, WATER_WGSL, LIFE_WGSL, MAX_FISH, MAX_BUB, MOUNDS, ROCKS };
