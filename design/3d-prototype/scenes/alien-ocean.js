// Civilight 3D prototype — biome preset "외계 바다" (alien ocean), three depth variants of one water cube.
// A full-height rounded-square water CUBE like the coral reef (2.3 × 2.3 footprint, corner 0.24, height 2.3, water to the
// very top, clear glass-like sides, no plinth). It holds an ORIGINAL alien ecosystem in the mood of open-water survival
// games, and its theme is the fear of deep water: the deeper the variant, the less you see and the more you imagine.
//
//   shallow (저층): sunlit turquoise water over white sand. Forests of tall translucent ribbon-kelp with glowing gas
//            bladders, bulbous glowing pods, fan plants, coral-like alien growths (corkscrew horns, foam stacks,
//            candelabras), sand tufts; three schools of odd little fish (kite-fish with tail streamers, round
//            bulb-fish with eye stalks, tri-finned darts) as instanced boids; floating spores; strong caustics + shafts.
//   mid (중층): dim blue-green water. A rocky plateau that ends in a cliff edge dropping into darkness inside the cube,
//            giant mushroom growths with glowing gills, a twisted lantern tree, floating rock islands tethered by roots,
//            glowing curtains of tendrils over the lip, veil drifters (medium creatures) gliding over the drop, and
//            colossal stalk silhouettes standing in the far water around the cube (unsettling scale).
//   deep (심층): near-black water over a void. Only bioluminescence is visible: glowing veins crawling over black rock
//            spires and a ledge (with a broken ring of something made), lures hanging into the dark, drifting lantern
//            organisms, marine snow. Far away beyond the glass a GIGANTIC creature slowly passes, a dark shape with a
//            few faint lights, only ever partly seen; now and then a distant glow pulses somewhere below.
//
//   import { createAlienOcean, ALIEN_OCEAN_DIMS } from './scenes/alien-ocean.js';
//   const sea = createAlienOcean(engine, scene, { kind: 'deep' });
//   stage.addEventListener('pointerdown', (e) => sea.onPointer(e, vp), { capture: true });
//   sea.dispose();
//
// onPointer(event, viewport) reacts to 'pointerdown' on the cube and returns false (unless opts.capturePointer), so the
// same drag still orbits the camera. shallow: the fish scatter from the tap ray and a burst of bubbles rises.
// mid / deep: a pulse of bioluminescence spreads from the tapped point (plants, veins, drifters and the plankton in the
// water light up as the shell passes, a short-lived point light with haze rides it); in deep the distant creature
// slowly turns toward the light.
// createAlienOcean chains scene.update / onOpaque / onTransparent (like coral-reef.js) unless opts.autoUpdate === false;
// dispose() restores the previous hooks, removes items and lights and destroys the GPU buffers it created.
//
// The water body (refraction, absorption, height-dependent in-scatter, caustics, shafts) follows coral-reef.js. Rays that
// would leave through the far glass do not show the room: they continue into a virtual open ocean drawn in the water
// shader (a gradient that is lighter above and black below, distant glows, and analytic capsule silhouettes for the far
// stalks in mid and the giant creature in deep). In deep the silhouettes live in a camera-relative frame, so the creature
// always passes behind the cube whatever the orbit.

import * as E from '../engine.js';
import { COAST_DIMS } from './coast.js';

const V = E.vec3, M4 = E.mat4;

// ───────────────────────────── layout (world units) ─────────────────────────────
export const ALIEN_OCEAN_DIMS = {
  slab: { ...COAST_DIMS.slab },   // 2.3 × 2.3 square footprint, corner 0.24
  base: COAST_DIMS.base,          // block bottom (0.012, tiny lift against z-fighting)
  height: COAST_DIMS.slab.width,  // full cube: 2.3
  level: COAST_DIMS.slab.width,   // water fills the cube to the very top
  inset: 0.006,                   // terrain sits this far inside the glass
  waterGrid: 72,
};

const MAX_FISH = 72, MAX_BUB = 140, MAX_CAPS = 24, MAX_MARKS = 24, MAX_LANT = 6;

// ───────────────────────────── per-variant look ─────────────────────────────
const KINDS = {
  shallow: {
    env: { skyTop: '#0A2E40', skyHorizon: '#3B7C90', ground: '#0A1C26', sunDir: [0.32, 0.9, 0.28], sunColor: '#FFF8EA', sunIntensity: 3.4, fog: 0.02, fogColor: '#174252' },
    water: { deep: '#52CACC', absorption: 0.15, scatTop: '#2BB4BE', scatLow: '#0E5E7C', refraction: 0.45, caustics: 1.7, shafts: 1.4, waves: 0.0022, depthDarken: 0.2 },
    far: { hi: '#35AEBE', lo: '#0C4E6C', sigma: 0.0, mode: 0, body: '#000000', bottom: 0.75 },
    floor: [0.16, 0, 0, 0],   // floor approximation for bent rays: y, -, -, mode (0 flat)
    floorPlane: '#0B2430',
    glow: 1.3, vein: 0, veinFreq: 6, pulse: 0, sway: 1.0,
    glowCols: ['#5CF0FF', '#FF5CCB', '#B4FF5A', '#FFC25A', '#A08CFF', '#62FFC4', '#E8FFFF', '#FF8A6A'],
    pulseCol: '#5CF0FF',
    specks: { dull: 0.07, glow: 0.35, drift: 0.006, size: 1.0, dullCol: '#E6FFF6', glowCol: '#B8FFE8', nDull: 360, nGlow: 60 },
  },
  mid: {
    env: { skyTop: '#05161E', skyHorizon: '#17414A', ground: '#040C10', sunDir: [0.26, 0.93, 0.25], sunColor: '#CFF0E8', sunIntensity: 1.5, ambient: 0.75, softbox: 0.6, fog: 0.03, fogColor: '#0B2128' },
    water: { deep: '#2E9096', absorption: 0.28, scatTop: '#0F5666', scatLow: '#010A10', refraction: 0.4, caustics: 0.4, shafts: 0.55, waves: 0.0016, depthDarken: 0.42 },
    far: { hi: '#13606E', lo: '#000204', sigma: 0.15, mode: 0, body: '#010507', bottom: 0.08 },
    floor: [-6, 1.14, 0.0, 1],    // off-edge y (void), plateau y, edge offset, mode 1 (plateau)
    floorPlane: '#061217',
    glow: 3.0, vein: 0, veinFreq: 6, pulse: 1.0, sway: 0.8,
    glowCols: ['#3CE6FF', '#3CFFB0', '#9B6BFF', '#FFB347', '#FF4FB8', '#BDF6FF', '#62FF7A', '#FF7A5C'],
    pulseCol: '#4CFFE0',
    specks: { dull: 0.05, glow: 0.9, drift: 0.004, size: 1.0, dullCol: '#A8C8C4', glowCol: '#6CFFD8', nDull: 320, nGlow: 110 },
  },
  deep: {
    env: { skyTop: '#03070C', skyHorizon: '#060D14', ground: '#010203', sunDir: [0.2, 0.95, 0.2], sunColor: '#8FB4E0', sunIntensity: 0.12, ambient: 0.22, softbox: 0.25, fog: 0.02, fogColor: '#03070B' },
    water: { deep: '#4A90B0', absorption: 0.2, scatTop: '#020B13', scatLow: '#000102', refraction: 0.35, caustics: 0, shafts: 0, waves: 0.0012, depthDarken: 0 },
    far: { hi: '#061B2A', lo: '#000000', sigma: 0.085, mode: 1, body: '#000102', bottom: 0.35 },
    floor: [0, 0, 0, 2],          // mode 2: no floor at all (a void below)
    floorPlane: '#020406',
    glow: 4.5, vein: 2.4, veinFreq: 5.5, pulse: 1.3, sway: 0.7,
    glowCols: ['#2EF2E0', '#8A5CFF', '#4C9BFF', '#FFB040', '#FF3B5C', '#CFFFF6', '#56FF9A', '#FF7AE0'],
    pulseCol: '#3CF0FF',
    specks: { dull: 0.11, glow: 1.3, drift: -0.010, size: 1.0, dullCol: '#9AA8B4', glowCol: '#6FD8FF', nDull: 520, nGlow: 90 },
  },
};

// material ids for the life shader (uv.y = id * 8 + glow-colour index + phase)
const MAT = { ground: 0, rock: 1, kelp: 2, pod: 3, fan: 4, growth: 5, stalk: 6, gill: 7, root: 8, tendril: 9, shell: 10, ruin: 11 };

// ───────────────────────────── helpers ─────────────────────────────
const cl = (x) => Math.max(0, Math.min(1, x));
const sm = (a, b, x) => { const t = cl((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const mul3 = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const lin = (h) => E.color(h).slice(0, 3);
const jit = (c, r, k = 0.12) => c.map((v) => Math.max(0, v * (1 + (r() - 0.5) * 2 * k)));
/** Vertex uv packing for the life shader: uv.x = glow mask (0..63 steps) + sway weight (0..0.999), uv.y = material * 8 + glow colour + phase. */
const pk = (mat, gci, ph, glow, sway) => [Math.round(cl(glow) * 63) + Math.min(0.999, Math.max(0, sway)), mat * 8 + gci + Math.min(0.99, Math.max(0, ph))];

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
const FOOT = { hw: ALIEN_OCEAN_DIMS.slab.width / 2, hd: ALIEN_OCEAN_DIMS.slab.depth / 2, r: ALIEN_OCEAN_DIMS.slab.radius };
const insideFoot = (x, z, m = 0) => rrSdf(x, z, FOOT.hw, FOOT.hd, FOOT.r) < -m;
/** Clamp a point into the footprint shrunk by m (anything poking out of the glass is pressed flat against it). */
function clampXZ(x, z, m) {
  const hw = FOOT.hw - m, hd = FOOT.hd - m, r = Math.max(0.02, FOOT.r - m);
  return rrProject(Math.max(-hw, Math.min(hw, x)), Math.max(-hd, Math.min(hd, z)), hw, hd, r);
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
/** Flip triangles so their winding agrees with the summed vertex normals. */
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
/** Rect grid (n × n cells) pulled into the rounded footprint: positions, boundary ring and quad indices. */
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

/** Growable geometry buffer (positions, normals, uv, colour, indices). */
class Geo {
  constructor() { this.P = []; this.N = []; this.U = []; this.C = []; this.I = []; }
  get count() { return this.P.length / 3; }
  v(p, n, u0, u1, c) { this.P.push(p[0], p[1], p[2]); this.N.push(n[0], n[1], n[2]); this.U.push(u0, u1); this.C.push(c[0], c[1], c[2]); return this.P.length / 3 - 1; }
  tri(a, b, c) { this.I.push(a, b, c); }
  /** Append an engine mesh through matrix M (or none); col(p, n, lp) -> rgb; uv = [u0, u1] or fn(p, n, lp). */
  mesh(m, M, col, uv) {
    const b = this.count, P = m.positions, Nn = m.normals, nm = M ? M4.transpose(M4.invert(M)) : null;
    for (let i = 0; i < P.length; i += 3) {
      let p = [P[i], P[i + 1], P[i + 2]], n = [Nn[i], Nn[i + 1], Nn[i + 2]];
      const lp = p;
      if (M) {
        p = M4.transformPoint(M, p);
        n = V.norm([nm[0] * n[0] + nm[4] * n[1] + nm[8] * n[2], nm[1] * n[0] + nm[5] * n[1] + nm[9] * n[2], nm[2] * n[0] + nm[6] * n[1] + nm[10] * n[2]]);
      }
      const c = col ? col(p, n, lp) : [m.colors[i], m.colors[i + 1], m.colors[i + 2]];
      const u = typeof uv === 'function' ? uv(p, n, lp) : uv || [0, 0];
      this.v(p, n, u[0], u[1], c);
    }
    for (const i of m.indices) this.I.push(i + b);
  }
  /** Press every vertex from index `start` inside the glass (margin m) and above the block bottom. */
  clampFrom(start, m = 0.02, yMin = 0.002) {
    for (let k = start; k < this.count; k++) {
      const [x, z] = clampXZ(this.P[k * 3], this.P[k * 3 + 2], m);
      this.P[k * 3] = x; this.P[k * 3 + 2] = z;
      this.P[k * 3 + 1] = Math.max(yMin, this.P[k * 3 + 1]);
    }
  }
  build(shiftY = 0) {
    const P = new Float32Array(this.P), N = new Float32Array(this.N), I = new Uint32Array(this.I);
    if (shiftY) for (let i = 1; i < P.length; i += 3) P[i] += shiftY;
    orientByNormals(P, N, I);
    return rawMesh(P, N, new Float32Array(this.U), new Float32Array(this.C), I);
  }
}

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
function basis(ax) {
  const u = Math.abs(ax[1]) < 0.95 ? V.norm(V.cross(ax, [0, 1, 0])) : V.norm(V.cross(ax, [1, 0, 0]));
  return { u, w: V.cross(ax, u) };
}
/** Tube along pts: rad(s), col(s), uv(s, p) -> [u0, u1]; optional rounded tip cap and radius jitter. */
function tube(G, pts, rad, radial, col, uv, { tip = true, rJit = 0, rnd = Math.random } = {}) {
  const { T, U, W } = frames(pts), n = pts.length, start = G.count;
  for (let i = 0; i < n; i++) {
    const s = i / (n - 1), r = rad(s), c = col(s), p = pts[i], uu = uv(s, p);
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
    const p = pts[n - 1], t = T[n - 1], r = rad(1), uu = uv(1, p);
    const e = G.v([p[0] + t[0] * r, p[1] + t[1] * r, p[2] + t[2] * r], t, uu[0], uu[1], col(1));
    const last = start + (n - 1) * radial;
    for (let k = 0; k < radial; k++) G.tri(last + k, e, last + ((k + 1) % radial));
  }
}
/** Parametric surface fn(u, v) on an (nu × nv) grid; normals by central differences (both sides are lit). */
function surface(G, fn, nu, nv, col, uv) {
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
/** Single triangle with its own flat normal (fins). */
function flatTri(G, a, b, c, uvA, uvB, uvC, col) {
  const n = V.norm(V.cross(V.sub(b, a), V.sub(c, a)));
  const i0 = G.v(a, n, uvA[0], uvA[1], col), i1 = G.v(b, n, uvB[0], uvB[1], col), i2 = G.v(c, n, uvC[0], uvC[1], col);
  G.tri(i0, i1, i2);
}
function bendPath(p, dir, len, n, rnd, up, wig) {
  const pts = [p.slice()];
  let d = dir.slice(), q = p.slice();
  for (let i = 1; i <= n; i++) {
    d = V.norm([d[0] + (rnd() - 0.5) * wig, d[1] + up, d[2] + (rnd() - 0.5) * wig]);
    q = V.add(q, V.scale(d, len / n));
    pts.push(q);
  }
  return pts;
}
/** Poisson-ish scatter inside a disc, inside the glass, away from what is already placed. */
function scatter(rnd, cx, cz, R, n, minD, taken, margin = 0.1, tries = 40) {
  const out = [];
  for (let k = 0; k < n; k++) {
    for (let t = 0; t < tries; t++) {
      const a = rnd() * Math.PI * 2, d = R * Math.sqrt(rnd()), x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
      if (!insideFoot(x, z, margin)) continue;
      if (taken.some((o) => Math.hypot(o[0] - x, o[1] - z) < Math.max(minD, o[2]))) continue;
      out.push([x, z]); taken.push([x, z, minD]); break;
    }
  }
  return out;
}

// ───────────────────────────── terrain (engine items, block-local y) ─────────────────────────────
/**
 * Heightfield over the footprint + clean cut sides down to the block bottom (seen through the glass).
 * H(x, z) block-local height; col(x, y, z, n) -> rgb; isVoid(x, z): triangles whose three corners are all void are
 * dropped (the abyss in mid; a separate cliff face covers the cut); jitter(x, z, y) -> [dx, dz] optional horizontal
 * displacement.
 */
function buildTerrain({ H, col, grid = 160, isVoid = null, jitter = null, cutCol }) {
  const D = ALIEN_OCEAN_DIMS;
  const hw = D.slab.width / 2 - D.inset, hd = D.slab.depth / 2 - D.inset, r = D.slab.radius - D.inset;
  const G = footprintGrid(grid, hw, hd, r);
  const e = G.dx * 0.7;
  const TP = [], TN = [], TU = [], TC = [], Hs = [], VD = [];
  for (let k = 0; k < G.gx.length; k++) {
    let x = G.gx[k], z = G.gz[k];
    const y = H(x, z);
    const nn = V.norm([-(H(x + e, z) - H(x - e, z)) / (2 * e), 1, -(H(x, z + e) - H(x, z - e)) / (2 * e)]);
    if (jitter) { const j = jitter(x, z, y); [x, z] = clampXZ(x + j[0], z + j[1], 0.004); }
    TP.push(x, y, z); TN.push(...nn); TU.push(0, 0); TC.push(...col(x, y, z, nn)); Hs.push(y); VD.push(isVoid ? isVoid(G.gx[k], G.gz[k]) : false);
  }
  let TI = G.quads.slice();
  if (isVoid) {
    const keep = [];
    for (let t = 0; t < TI.length; t += 3) if (!VD[TI[t]] || !VD[TI[t + 1]] || !VD[TI[t + 2]]) keep.push(TI[t], TI[t + 1], TI[t + 2]);
    TI = keep;
  }
  // with jitter the analytic normals are only approximate: recompute from the final triangles
  const top = rawMesh(TP, TN, TU, TC, TI);
  // (the grid winding is consistent and faces down, so the recomputed normals are simply negated; overhangs keep theirs)
  if (jitter) { E.computeNormals(top); for (let i = 0; i < top.normals.length; i++) top.normals[i] = -top.normals[i]; }
  orient(top.positions, top.indices, (a) => [top.normals[a * 3], top.normals[a * 3 + 1], top.normals[a * 3 + 2]]);

  // cut sides
  const SP = [], SN = [], SU = [], SC = [], SI = [];
  const R = G.ring.length, ROWS = 10;
  for (let k = 0; k < R; k++) {
    const q = G.ring[k], x = TP[q * 3], z = TP[q * 3 + 2], nr = rrNormal(G.gx[q], G.gz[q], hw, hd, r), ty = VD[q] ? 0 : Math.max(0, Hs[q]);
    const surf = [TC[q * 3], TC[q * 3 + 1], TC[q * 3 + 2]];
    for (let j = 0; j <= ROWS; j++) {
      const y = ty * (1 - j / ROWS);
      SP.push(x, y, z); SN.push(...nr); SU.push(0, 0);
      SC.push(...mix3(surf, cutCol(x, y, z, ty), cl((ty - y) / 0.03)));
    }
  }
  const RS = ROWS + 1;
  for (let k = 0; k < R; k++) {
    const a = k * RS, b = ((k + 1) % R) * RS;
    if (VD[G.ring[k]] && VD[G.ring[(k + 1) % R]]) continue;
    for (let j = 0; j < ROWS; j++) SI.push(a + j, a + j + 1, b + j + 1, a + j, b + j + 1, b + j);
  }
  orient(SP, SI, (a, b, c) => [SN[a * 3] + SN[b * 3] + SN[c * 3], 0, SN[a * 3 + 2] + SN[b * 3 + 2] + SN[c * 3 + 2]]);
  return { top, skirt: rawMesh(SP, SN, SU, SC, SI) };
}

/**
 * Displaced rock blobs into G (block-local). r = {x, y, z, rx, ry, rz, rot, detail, pointy, flatTop, k};
 * col(p, n, d) -> rgb with d the displacement; uv(p) -> [u0, u1] (life shader packing) or null for engine items.
 */
function rockBlobs(G, list, nz, col, uv = null, margin = 0.015) {
  for (const r of list) {
    const k = r.k ?? 0;
    const disp = (v) => 0.17 * nz.fbm3(v[0] * 1.6 + k, v[1] * 1.6, v[2] * 1.6, { octaves: 4 })
      - 0.08 * Math.abs(nz.simplex3(v[0] * 4.2 + k, v[1] * 4.2, v[2] * 4.2)) + 0.03 * nz.simplex3(v[0] * 10 + k, v[1] * 10, v[2] * 10);
    const m = E.icosphere({ radius: 1, detail: r.detail ?? 4, displace: disp });
    const P = m.positions, c = Math.cos(r.rot || 0), s = Math.sin(r.rot || 0);
    const dl = new Float32Array(P.length / 3);
    for (let i = 0; i < P.length; i += 3) {
      const vn = V.norm([P[i], P[i + 1], P[i + 2]]);
      dl[i / 3] = disp(vn);
      let x = P[i], y = P[i + 1], z = P[i + 2];
      if (r.pointy && y < 0) { y *= r.pointy; x *= 1 + y * 0.25; z *= 1 + y * 0.25; }
      if (r.flatTop != null && y > r.flatTop) y = r.flatTop + (y - r.flatTop) * 0.3;
      const sx = x * r.rx, sy = y * r.ry, sz = z * r.rz;
      // margin === null: free placement (no glass to stay inside, no block bottom; used by the wide world)
      const [wx, wz] = margin === null ? [r.x + c * sx + s * sz, r.z - s * sx + c * sz] : clampXZ(r.x + c * sx + s * sz, r.z - s * sx + c * sz, margin);
      P[i] = wx; P[i + 1] = margin === null ? r.y + sy : Math.max(0.002, r.y + sy); P[i + 2] = wz;
    }
    E.computeNormals(m);
    let vi = 0;
    G.mesh(m, null, (p, n) => col(p, n, dl[vi++]), uv ? (p) => uv(p) : [0, 0]);
  }
}

// ───────────────────────────── flora generators (block-local, into a Geo) ─────────────────────────────
// uv packing: pk(material, glow colour index, phase, glow mask, sway weight). Sway weight is in world units at that vertex.

/** Tall translucent ribbon-kelp: a twisting, ruffled strap on a curving spine, with glowing gas bladders along it. */
function ribbonKelp(G, x, y, z, h, w, rnd, colA, colB, gci) {
  const ph = rnd();
  const raw = bendPath([x, y - 0.02, z], V.norm([(rnd() - 0.5) * 0.25, 1, (rnd() - 0.5) * 0.25]), h, 7, rnd, 0.9, 0.3);
  const sp = E.catmullRom(raw, 56);
  const { U, W } = frames(sp);
  const tw0 = rnd() * 6.28, twist = (0.5 + rnd() * 0.7) * (rnd() < 0.5 ? -1 : 1);
  const at = (v) => {
    const f = v * (sp.length - 1), i = Math.min(sp.length - 2, Math.floor(f)), k = f - i;
    return { p: V.lerp(sp[i], sp[i + 1], k), u: V.norm(V.lerp(U[i], U[i + 1], k)), w: V.norm(V.lerp(W[i], W[i + 1], k)) };
  };
  const wid = (v) => w * (0.25 + 0.75 * sm(0, 0.08, v)) * (1 - 0.75 * sm(0.78, 1, v));
  surface(G, (u, v) => {
    const a = at(v), th = tw0 + twist * v * Math.PI * 2;
    const dir = V.add(V.scale(a.u, Math.cos(th)), V.scale(a.w, Math.sin(th)));
    const nrm = V.add(V.scale(a.u, -Math.sin(th)), V.scale(a.w, Math.cos(th)));
    const s = u - 0.5;
    const ruffle = 0.014 * Math.sin(v * 80 + ph * 20 + s * 3) * Math.abs(s) * 2 * (0.4 + v);
    return V.add(V.add(a.p, V.scale(dir, s * wid(v) * 2)), V.scale(nrm, ruffle + 0.012 * s * s));
  }, 4, 64, (u, v) => {
    const edge = Math.abs(u - 0.5) * 2;
    let c = mix3(mul3(colA, 0.75), colB, sm(0.15, 1, v));
    c = mix3(c, mul3(colB, 1.15), sm(0.6, 1, edge) * 0.5);
    return mix3(c, mul3(colA, 0.5), (1 - sm(0, 0.15, v)) * 0.6);
  }, (u, v, p) => pk(MAT.kelp, gci, ph, (1 - sm(0.05, 0.2, Math.abs(u - 0.5))) * 0.25 * sm(0.2, 0.9, v), (p[1] - y) * 0.42));
  // gas bladders on short stems at the midrib
  const nb = 2 + Math.floor(rnd() * 4);
  for (let b = 0; b < nb; b++) {
    const v = 0.2 + 0.7 * (b + rnd() * 0.6) / nb, a = at(v), th = tw0 + twist * v * Math.PI * 2;
    const nrm = V.add(V.scale(a.u, -Math.sin(th)), V.scale(a.w, Math.cos(th))), sd = b % 2 ? 1 : -1;
    const R = w * (0.3 + rnd() * 0.22), c = V.add(a.p, V.scale(nrm, sd * R * 0.55));
    const sw = (a.p[1] - y) * 0.42;
    G.mesh(E.icosphere({ radius: 1, detail: 1 }), M4.trs(c, [0, rnd() * 6, 0], [R, R * 1.35, R]), () => mix3(colB, [1, 1, 1], 0.35), () => pk(MAT.pod, gci, ph, 0.85, sw));
  }
  return sp;
}

/** Bulbous glowing pod: an onion bulb with soft lobes on a short neck; the light lives inside the crown. */
function glowPod(G, x, y, z, R, H, rnd, skin, glowC, gci, lean = [0, 0, 0], swayK = 0.2) {
  const ph = rnd(), ax = V.norm([lean[0], 1, lean[2]]), { u: bu, w: bw } = basis(ax);
  const lobes = 4 + Math.floor(rnd() * 4);
  const prof = (v) => R * (0.22 + 0.78 * Math.sin(Math.PI * Math.min(1, v * 1.06)) ** 0.7) * (1 - 0.86 * sm(0.84, 1, v)) + 0.0015;
  surface(G, (u, v) => {
    const a = u * Math.PI * 2, r = prof(v) * (1 + 0.07 * Math.sin(a * lobes + v * 6));
    const c = V.add([x, y - 0.01, z], V.scale(ax, v * H));
    return V.add(c, V.add(V.scale(bu, Math.cos(a) * r), V.scale(bw, Math.sin(a) * r)));
  }, 16, 12, (u, v) => {
    const ribs = Math.abs(Math.sin(u * Math.PI * lobes));
    return mix3(mix3(skin, glowC, sm(0.35, 1, v) * 0.45), mul3(skin, 0.7), (1 - ribs) * 0.25);
  }, (u, v, p) => pk(MAT.pod, gci, ph, 0.25 + 0.75 * sm(0.2, 0.85, v), (p[1] - y) * swayK));
}

/** Fan plant: a short stalk opening into a cupped, ribbed, ruffled fan that leans with the swell. */
function fanPlant(G, x, y, z, S, rnd, colA, colB, gci) {
  const ph = rnd(), yaw = rnd() * Math.PI * 2;
  const side = [Math.cos(yaw), 0, Math.sin(yaw)], fwd = [-Math.sin(yaw), 0, Math.cos(yaw)];
  const stemH = S * 0.3, ribs = 9 + Math.floor(rnd() * 6);
  tube(G, [[x, y - 0.015, z], [x, y + stemH * 0.5, z], [x + fwd[0] * 0.01, y + stemH, z + fwd[2] * 0.01]], (s) => S * 0.035 * (1 - 0.4 * s), 6,
    () => mul3(colA, 0.55), (s, p) => pk(MAT.fan, gci, ph, 0, (p[1] - y) * 0.5), { tip: false });
  const c0 = [x, y + stemH, z];
  surface(G, (u, v) => {
    const a = (u - 0.5) * Math.PI * 1.2, r = S * (0.08 + 0.92 * v);
    const dir = V.add(V.scale(side, Math.sin(a)), [0, Math.cos(a), 0]);
    const cup = S * 0.24 * v * v * (1 - 0.3 * Math.cos(a * 2));
    const ruf = S * 0.03 * Math.sin(u * 46 + ph * 20) * v * v;
    return V.add(V.add(c0, V.scale(dir, r)), V.scale(fwd, cup + ruf));
  }, 26, 10, (u, v) => {
    const rib = Math.abs(Math.sin(u * Math.PI * ribs)) ** 3;
    return mul3(mix3(colA, colB, sm(0.2, 1, v)), 0.7 + 0.3 * (1 - rib));
  }, (u, v, p) => pk(MAT.fan, gci, ph, sm(0.8, 1, v) * 0.7 + (Math.abs(Math.sin(u * Math.PI * ribs)) > 0.97 ? 0.3 : 0), (p[1] - y) * 0.5));
}

/** Corkscrew horn growth: a ringed tube climbing a tight helix, glowing at the tip. */
function spiralHorn(G, x, y, z, h, r0, rnd, colA, colB, gci) {
  const ph = rnd(), turns = 1.0 + rnd() * 1.2, rad = 0.02 + rnd() * 0.03, a0 = rnd() * 6.28, sd = rnd() < 0.5 ? -1 : 1;
  const pts = [];
  for (let i = 0; i <= 44; i++) { const s = i / 44, a = a0 + sd * s * turns * Math.PI * 2, rr = rad * (1 - s * 0.6); pts.push([x + Math.cos(a) * rr, y - 0.015 + s * h, z + Math.sin(a) * rr]); }
  tube(G, pts, (s) => r0 * (1 - 0.82 * s) * (1 + 0.16 * Math.max(0, Math.sin(s * 64))), 10, (s) => mix3(colA, colB, sm(0.3, 1, s)),
    (s) => pk(MAT.growth, gci, ph, sm(0.82, 1, s), 0), { tip: true });
}
/** Foam stack growth: a pile of shrinking spheres, like frozen bubbles, faintly fluorescent. */
function foamStack(G, x, y, z, S, rnd, colA, colB, gci) {
  const ph = rnd();
  const n = 7 + Math.floor(rnd() * 7);
  let cy = y;
  for (let i = 0; i < n; i++) {
    const t = i / n, r = S * (0.32 - 0.22 * t) * (0.8 + rnd() * 0.4);
    const a = rnd() * 6.28, off = S * 0.25 * (1 - t);
    const c = [x + Math.cos(a) * off, cy + r * 0.6, z + Math.sin(a) * off];
    cy += r * 0.75;
    const tone = mix3(colA, colB, t);
    G.mesh(E.icosphere({ radius: 1, detail: 2 }), M4.trs(c, [0, 0, 0], [r, r * 0.92, r]), (p, nn) => mul3(tone, 0.75 + 0.25 * cl(nn[1])),
      () => pk(MAT.growth, gci, ph, t > 0.7 ? 0.6 : 0.1, 0));
  }
}
/** Candelabra growth: a stem forks into upward-curving arms, each tipped with a glowing bead. */
function candelabra(G, x, y, z, h, rnd, colA, colB, gci) {
  const ph = rnd();
  const stem = [[x, y - 0.015, z], [x, y + h * 0.2, z], [x + (rnd() - 0.5) * 0.02, y + h * 0.38, z + (rnd() - 0.5) * 0.02]];
  tube(G, stem, (s) => 0.014 * (1 - 0.3 * s), 8, () => colA, () => pk(MAT.growth, gci, ph, 0, 0), { tip: false });
  const n = 3 + Math.floor(rnd() * 3), top = stem[2];
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2 + rnd() * 0.5;
    const d0 = V.norm([Math.cos(a), 0.25, Math.sin(a)]);
    const pts = bendPath(top, d0, h * (0.55 + rnd() * 0.25), 6, rnd, 0.55, 0.15);
    const sp = E.catmullRom(pts, 16);
    tube(G, sp, (s) => 0.011 * (1 - 0.55 * s), 7, (s) => mix3(colA, colB, s), (s) => pk(MAT.growth, gci, ph, sm(0.85, 1, s) * 0.5, 0), { tip: false });
    const tp = sp[sp.length - 1];
    G.mesh(E.icosphere({ radius: 1, detail: 1 }), M4.trs(tp, [0, 0, 0], [0.016, 0.018, 0.016]), () => mix3(colB, [1, 1, 1], 0.4), () => pk(MAT.pod, gci, ph, 1, 0));
  }
}
/** Writhing glowing tendrils from one root point (hang = true: they spill outward and down over a lip). */
function tendrils(G, x, y, z, n, len, rnd, col, gci, { out = [0, 0, 0], hang = false, r0 = 0.006 } = {}) {
  for (let k = 0; k < n; k++) {
    const ph = rnd(), a = rnd() * Math.PI * 2;
    const L = len * (0.6 + rnd() * 0.5);
    let pts;
    if (hang) {
      const d0 = V.norm([out[0] + Math.cos(a) * 0.4, 0.15, out[2] + Math.sin(a) * 0.4]);
      pts = [[x, y, z]];
      let q = [x, y, z], d = d0;
      for (let i = 1; i <= 10; i++) { d = V.norm([d[0] * 0.9, d[1] - 0.35, d[2] * 0.9]); q = V.add(q, V.scale(d, L / 10)); pts.push(q); }
    } else {
      pts = bendPath([x, y - 0.01, z], V.norm([Math.cos(a) * 0.35 + out[0], 1, Math.sin(a) * 0.35 + out[2]]), L, 8, rnd, 0.25, 0.5);
    }
    const sp = E.catmullRom(pts, 20);
    tube(G, sp, (s) => r0 * (1 - 0.7 * s) + 0.0015, 5, (s) => mix3(mul3(col, 0.5), col, s),
      (s) => pk(MAT.tendril, gci, ph, 0.15 + 0.85 * sm(0.4, 1, s), s * L * 0.5), { tip: true });
  }
}
/** Giant mushroom growth: a fibrous leaning trunk, a spotted dome cap with a drooping rim, glowing ridged gills below. */
function giantMushroom(G, x, y, z, h, R, lean, rnd, pal, gci) {
  const ph = rnd();
  const raw = [[x, y - 0.04, z]];
  for (let i = 1; i <= 6; i++) {
    const s = i / 6;
    raw.push([x + lean[0] * h * s * s + 0.03 * Math.sin(s * 5 + ph * 6), y + h * s, z + lean[2] * h * s * s + 0.03 * Math.cos(s * 4 + ph * 6)]);
  }
  const pts = E.catmullRom(raw, 40);
  const r0 = Math.max(0.03, R * 0.17);
  tube(G, pts, (s) => r0 * (1 + 1.3 * (1 - sm(0, 0.16, s))) * (1 - 0.22 * s), 16, (s) => mix3(pal.stalkLo, pal.stalk, sm(0, 0.6, s)),
    (s) => pk(MAT.stalk, gci, ph, s > 0.9 ? 0.3 : 0, 0), { tip: false, rJit: 0.05, rnd });
  const top = pts[pts.length - 1], ax = V.norm(V.sub(pts[pts.length - 1], pts[pts.length - 5])), { u: bu, w: bw } = basis(ax);
  const nzs = E.makeNoise(Math.floor(ph * 1e6));
  const capAt = (u, v) => {
    const a = u * Math.PI * 2, wob = 1 + 0.05 * Math.sin(a * 7 + ph * 9) + 0.03 * Math.sin(a * 13);
    const rr = R * Math.sin(v * Math.PI / 2) * wob, yy = R * 0.5 * Math.cos(v * Math.PI / 2) - R * 0.2 * sm(0.72, 1, v);
    return V.add(V.add(top, V.scale(ax, yy + R * 0.06)), V.add(V.scale(bu, Math.cos(a) * rr), V.scale(bw, Math.sin(a) * rr)));
  };
  const spot = (u, v) => sm(0.35, 0.55, nzs.simplex2(Math.cos(u * 6.283) * v * 5 + 9, Math.sin(u * 6.283) * v * 5)) * sm(0.15, 0.4, v) * (1 - sm(0.85, 0.98, v));
  surface(G, capAt, 44, 14, (u, v) => mix3(mix3(pal.cap, pal.capRim, sm(0.6, 1, v)), pal.spot, spot(u, v)),
    (u, v) => pk(MAT.stalk, gci, ph, spot(u, v) * 0.3 + sm(0.94, 1, v) * 0.45, 0));
  // gills: ridged annulus under the cap, from the trunk out to the rim
  const nG = 34 + Math.floor(rnd() * 10);
  surface(G, (u, v) => {
    const a = u * Math.PI * 2, rim = capAt(u, 1);
    const inner = V.add(V.add(top, V.scale(ax, -R * 0.02)), V.add(V.scale(bu, Math.cos(a) * r0 * 1.2), V.scale(bw, Math.sin(a) * r0 * 1.2)));
    const ridge = Math.abs(Math.sin(a * nG)) ** 0.5;
    const p = V.lerp(inner, rim, v);
    return V.add(p, V.scale(ax, -R * 0.07 * ridge * Math.sin(Math.PI * v) - R * 0.02 * Math.sin(Math.PI * v)));
  }, nG * 2, 6, (u, v) => mix3(pal.gill, pal.gillGlow, Math.abs(Math.sin(u * Math.PI * 2 * nG)) ** 0.5 * 0.6),
  (u, v) => pk(MAT.gill, gci, ph, 0.35 + 0.65 * Math.sin(Math.PI * Math.min(1, v * 1.1)), 0));
  return { top, cap: V.add(top, V.scale(ax, R * 0.2)), under: V.add(top, V.scale(ax, -R * 0.15)), R };
}
/** Twisted lantern tree: two strands winding into one trunk, arms reaching out, glowing bulbs hanging on threads. */
function lanternTree(G, x, y, z, h, rnd, pal, gci) {
  const ph = rnd(), bulbs = [];
  for (let s = 0; s < 2; s++) {
    const pts = [];
    for (let i = 0; i <= 30; i++) { const t = i / 30, a = s * Math.PI + t * 7, rr = 0.03 * (1 - t * 0.6); pts.push([x + Math.cos(a) * rr + 0.04 * Math.sin(t * 3), y - 0.03 + t * h, z + Math.sin(a) * rr]); }
    tube(G, pts, (t) => 0.026 * (1 - 0.5 * t), 9, (t) => mix3(pal.stalkLo, pal.stalk, t), () => pk(MAT.stalk, gci, ph, 0, 0), { tip: false, rJit: 0.08, rnd });
  }
  const top = [x + 0.04 * Math.sin(3), y + h, z];
  const n = 5;
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2 + rnd() * 0.6, from = [top[0], top[1] - rnd() * h * 0.25, top[2]];
    const pts = E.catmullRom(bendPath(from, V.norm([Math.cos(a), 0.6, Math.sin(a)]), h * (0.45 + rnd() * 0.2), 6, rnd, -0.18, 0.25), 18);
    tube(G, pts, (s) => 0.013 * (1 - 0.6 * s), 7, () => pal.stalk, () => pk(MAT.stalk, gci, ph, 0, 0), { tip: true });
    const tip = pts[pts.length - 1], hangL = 0.08 + rnd() * 0.12, b = [tip[0], tip[1] - hangL, tip[2]];
    tube(G, [tip, V.lerp(tip, b, 0.5), b], () => 0.0025, 4, () => pal.gill, (s) => pk(MAT.root, gci, ph, 0.2, s * hangL * 0.6), { tip: false });
    glowPod(G, b[0], b[1] - 0.05, b[2], 0.03, 0.065, rnd, pal.spot, pal.gillGlow, gci, [0, 0, 0], 0);
    bulbs.push(b);
  }
  return bulbs;
}
/** Root tether: a sagging, knotted root from a to b. */
function rootTether(G, a, b, r0, rnd, col, gci) {
  const ph = rnd(), pts = [];
  const sag = 0.06 + rnd() * 0.08, side = [(rnd() - 0.5) * 0.12, 0, (rnd() - 0.5) * 0.12];
  for (let i = 0; i <= 10; i++) {
    const t = i / 10, p = V.lerp(a, b, t), s = Math.sin(Math.PI * t);
    pts.push([p[0] + side[0] * s + 0.015 * Math.sin(t * 17 + ph * 9), p[1] - sag * s * 0.3, p[2] + side[2] * s + 0.015 * Math.cos(t * 13 + ph * 7)]);
  }
  tube(G, E.catmullRom(pts, 30), (t) => r0 * (1 - 0.45 * Math.sin(Math.PI * t)) * (1 + 0.25 * Math.max(0, Math.sin(t * 40))), 6, () => col,
    (t) => pk(MAT.root, gci, ph, 0, Math.sin(Math.PI * t) * 0.07), { tip: false });
}
/** Rock spire rising from the void (deep): a noisy column with ledges and a broken top; veins may glow on it. */
function spire(G, cx, cz, h, r0, r1, nz, k, col, gci) {
  const ph = (k * 0.137) % 1, start = G.count;
  surface(G, (u, v) => {
    const a = u * Math.PI * 2, d = [Math.cos(a), 0, Math.sin(a)];
    const shelf = 0.18 * Math.max(0, Math.sin(v * 9 + k)) ** 4;
    const n = nz.fbm3(d[0] * 1.3 + k, v * h * 2.4, d[2] * 1.3, { octaves: 4 });
    const crag = 0.12 * Math.abs(nz.simplex3(d[0] * 3 + k, v * h * 6, d[2] * 3));
    const R = (r0 + (r1 - r0) * Math.pow(v, 0.75)) * (1 + 0.38 * n + shelf - crag) * (1 - 0.9 * sm(0.93, 1, v));
    const yy = v * h + (v > 0.95 ? 0.05 * nz.simplex2(a * 3 + k, 1) : 0);
    return [cx + d[0] * R + 0.07 * Math.sin(v * 3 + k), Math.max(0.0, yy - 0.04), cz + d[2] * R + 0.06 * Math.cos(v * 2.4 + k)];
  }, 44, Math.max(24, Math.round(h * 60)), (u, v, p) => col(p, v), (u, v) => pk(MAT.rock, gci, ph, sm(0.04, 0.4, v * h), 0));
  G.clampFrom(start, 0.012, 0.0);
}

// ───────────────────────────── creature meshes (local: length 1, nose at +x) ─────────────────────────────
// uv.x = 0 at the nose .. 1+ at the tail (drives the wiggle), colour.x = 1 on fins / ribbons, colour.y = glow mask.
function bodyOfRevolution(G, x0, x1, ry, rz, nu = 14, nv = 18, glow = () => 0) {
  surface(G, (u, v) => {
    const a = u * Math.PI * 2, x = x0 + (x1 - x0) * v;
    return [x, Math.cos(a) * ry(v), Math.sin(a) * rz(v)];
  }, nu, nv, (u, v, p) => [0, glow(u, v, p), 0], (u, v, p) => [cl((0.5 - p[0]) / 0.8), 0]);
}
/** kite-fish: a tall diamond body, wing fins and a long trailing streamer. */
function buildKiteFish() {
  const G = new Geo();
  const ry = (v) => 0.2 * (v < 0.42 ? Math.pow(sm(0, 0.42, v), 0.55) : 1 - 0.9 * (v - 0.42) / 0.58) + 0.004;
  bodyOfRevolution(G, 0.5, -0.3, ry, (v) => ry(v) * 0.3 + 0.004, 14, 20);
  const F = [1, 0, 0];
  for (const s of [1, -1]) flatTri(G, [0.16, -0.02, 0.05 * s], [-0.16, -0.08, 0.34 * s], [-0.04, -0.03, 0.05 * s], [0.4, 0], [0.75, 0], [0.6, 0], F);
  flatTri(G, [0.12, 0.17, 0], [-0.2, 0.3, 0], [-0.06, 0.12, 0], [0.4, 0], [0.8, 0], [0.6, 0], F);
  flatTri(G, [-0.28, 0.02, 0], [-0.42, 0.12, 0], [-0.4, -0.1, 0], [0.98, 0], [1.1, 0], [1.1, 0], F);
  const st = []; for (let i = 0; i <= 10; i++) st.push([-0.4 - i * 0.07, 0.01 * Math.sin(i), 0]);
  tube(G, st, (s) => 0.012 * (1 - 0.7 * s), 4, (s) => [1, s > 0.8 ? 1 : 0, 0], (s) => [1.05 + s * 0.6, 0], { tip: true });
  return G.build();
}
/** bulb-fish: a round puffy body, a frilled tail fan and two eye stalks with glowing tips. */
function buildBulbFish() {
  const G = new Geo();
  const R = 0.27;
  surface(G, (u, v) => {
    const a = u * Math.PI * 2, t = v * Math.PI, x = 0.08 + Math.cos(t) * R;
    return [x, Math.sin(t) * Math.cos(a) * R * 0.95, Math.sin(t) * Math.sin(a) * R * 0.8];
  }, 16, 14, () => [0, 0, 0], (u, v, p) => [cl((0.5 - p[0]) / 0.8), 0]);
  const F = [1, 0, 0];
  for (let k = -2; k <= 2; k++) flatTri(G, [-0.17, 0, 0], [-0.46, 0.06 * k + 0.05, 0.05 * k], [-0.46, 0.06 * k - 0.05, 0.05 * k], [0.82, 0], [1.2, 0], [1.2, 0], F);
  for (const s of [1, -1]) flatTri(G, [0.12, -0.08, 0.2 * s], [-0.02, -0.16, 0.36 * s], [0.0, -0.05, 0.22 * s], [0.5, 0], [0.7, 0], [0.6, 0], F);
  for (const s of [1, -1]) {
    const a = [0.18, 0.2, 0.08 * s], b = [0.26, 0.36, 0.13 * s], c = [0.34, 0.45, 0.17 * s];
    tube(G, [a, b, c], () => 0.016, 5, () => [0, 0, 0], () => [0.3, 0], { tip: false });
    G.mesh(E.icosphere({ radius: 1, detail: 1 }), M4.trs(c, [0, 0, 0], [0.04, 0.04, 0.04]), () => [0, 1, 0], [0.2, 0]);
  }
  return G.build();
}
/** tri-fin dart: slender body, three fins at 120°, a forked twin tail. */
function buildDartFish() {
  const G = new Geo();
  const ry = (v) => 0.075 * Math.sqrt(sm(0, 0.25, v)) * (1 - 0.75 * sm(0.3, 1, v)) + 0.004;
  bodyOfRevolution(G, 0.5, -0.3, ry, (v) => ry(v) * 0.8, 12, 18, (u, v, p) => (Math.abs(Math.sin(u * Math.PI * 2)) > 0.9 ? 1 : 0) * sm(0.1, 0.3, v) * (1 - sm(0.7, 0.9, v)));
  const F = [1, 0, 0];
  for (let k = 0; k < 3; k++) {
    const a = Math.PI / 2 + k * Math.PI * 2 / 3, d = [0, Math.sin(a), Math.cos(a)];
    flatTri(G, [0.12, d[1] * 0.05, d[2] * 0.05], [-0.18, d[1] * 0.2, d[2] * 0.2], [-0.12, d[1] * 0.04, d[2] * 0.04], [0.4, 0], [0.8, 0], [0.75, 0], F);
  }
  for (const s of [1, -1]) flatTri(G, [-0.27, 0, 0], [-0.52, 0.15 * s, 0.05 * s], [-0.44, 0.04 * s, 0.01 * s], [0.95, 0], [1.25, 0], [1.15, 0], [1, 1, 0]);
  return G.build();
}
/** veil drifter: a wide flat mantle with flapping wing edges, a short head lobe and two long glowing ribbons. */
function buildDrifter() {
  const G = new Geo();
  // mantle: x from +0.5 (front) to -0.1, half-width along z, thin along y
  surface(G, (u, v) => {
    const x = 0.5 - 0.6 * v, hwid = 0.3 * Math.sin(Math.PI * Math.min(1, 0.08 + v * 0.95)) ** 0.7;
    const z = (u * 2 - 1) * hwid, th = 0.05 * (1 - (u * 2 - 1) ** 2) * Math.sin(Math.PI * v) ** 0.5 + 0.003;
    return [x, th, z];
  }, 16, 14, (u, v, p) => [Math.abs(p[2]) > 0.12 ? 1 : 0, (Math.abs(Math.abs(u * 2 - 1) - 0.8) < 0.06 ? 1 : 0) + (Math.abs(u - 0.5) < 0.04 && v > 0.2 && v < 0.8 ? 0.6 : 0), 0], (u, v, p) => [v * 0.6, 0]);
  surface(G, (u, v) => {
    const x = 0.5 - 0.6 * v, hwid = 0.3 * Math.sin(Math.PI * Math.min(1, 0.08 + v * 0.95)) ** 0.7;
    const z = (u * 2 - 1) * hwid, th = -0.035 * (1 - (u * 2 - 1) ** 2) * Math.sin(Math.PI * v) ** 0.5 - 0.003;
    return [x, th, z];
  }, 16, 14, (u, v, p) => [Math.abs(p[2]) > 0.12 ? 1 : 0, 0, 0], (u, v) => [v * 0.6, 0]);
  // head lobe
  G.mesh(E.icosphere({ radius: 1, detail: 2 }), M4.trs([0.42, 0.02, 0], [0, 0, 0], [0.1, 0.06, 0.08]), (p) => [0, p[0] > 0.48 ? 1 : 0, 0], (p) => [0.05, 0]);
  // two trailing ribbons
  for (const s of [1, -1]) {
    surface(G, (u, v) => [-0.05 - 1.1 * v, 0.004 * Math.sin(v * 9), s * (0.07 + 0.05 * v) + (u - 0.5) * 0.05 * (1 - 0.6 * v)], 2, 30,
      (u, v) => [1, Math.abs(Math.sin(v * 22)) > 0.92 ? 1 : 0, 0], (u, v) => [0.6 + v * 1.4, 0]);
  }
  return G.build();
}

/** Static speck field: quads with seeds in a unit cube (kind 0 dull spore / snow, 1 glowing speck). */
function buildSpecks(seed, nDull, nGlow) {
  const n = E.makeNoise(seed);
  const P = [], N = [], U = [], C = [], I = [];
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  for (let k = 0; k < nDull + nGlow; k++) {
    const kind = k < nDull ? 0 : 1;
    const s = [n.rand(), n.rand(), n.rand()];
    const size = kind ? 0.012 + n.rand() * 0.01 : 0.006 + n.rand() * 0.007, ph = n.rand();
    const b = P.length / 3;
    for (const c of corners) { P.push(...s); N.push(0, 1, 0); U.push(c[0], c[1]); C.push(kind, size, ph); }
    I.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  return rawMesh(P, N, U, C, I);
}

// ───────────────────────────── variant builders ─────────────────────────────
// Each returns { engine: [{mesh, mat}], life: Geo, groundAt(x, z) (block-local, -1 = void), obstacles [[x, y, z, r]],
// lights: [...], fish: [...spawn], far: {...}, vents: [[x, y, z]] }.

function buildShallow(seed) {
  const n = E.makeNoise(seed), rnd = E.makeNoise(seed + 5).rand;
  const H = (x, z) => {
    const bank = 0.12 * sm(0.2, -0.8, 0.58 * x + 0.81 * z);
    const ripple = 0.0055 * Math.sin((x * 0.8 - z * 0.6) * 36 + 2.2 * n.fbm2(x * 2.5, z * 2.5, { octaves: 2 }));
    return 0.13 + bank + 0.04 * n.fbm2(x * 1.5 + 3, z * 1.5, { octaves: 3 }) + ripple + 0.004 * n.simplex2(x * 22, z * 22);
  };
  const taken = [], occ = [], obstacles = [];
  const life = new Geo(), rockG = new Geo();
  // pale alien rocks with violet crusts and teal lichen
  const ROCKS = [[-0.74, -0.16, 0.22, 0.2, 0.18, 0.3], [0.36, -0.74, 0.24, 0.27, 0.2, 1.2], [0.8, 0.12, 0.13, 0.12, 0.12, 2.0], [-0.22, 0.16, 0.1, 0.07, 0.09, 0.7], [-0.05, -0.82, 0.12, 0.1, 0.1, 2.5]];
  const rockList = ROCKS.map(([x, z, rx, ry, rz, rot], i) => ({ x, z, y: H(x, z) + ry * 0.3, rx, ry, rz, rot, k: i * 3.7, detail: 4 }));
  const bone = lin('#DCD8E4'), crust = lin('#8C5CC0'), lich = lin('#3FBFA4');
  rockBlobs(rockG, rockList, E.makeNoise(seed + 41), (p, nn, d) => {
    const up = cl(nn[1] * 1.3);
    let c = mix3(bone, crust, sm(0.0, 0.35, n.fbm3(p[0] * 6, p[1] * 6, p[2] * 6, { octaves: 3 })) * (0.4 + 0.6 * up));
    c = mix3(c, lich, sm(0.15, 0.5, n.fbm3(p[0] * 5 - 4, p[1] * 5, p[2] * 5, { octaves: 2 })) * up * 0.7);
    return mul3(c, 0.6 + 0.4 * sm(-0.12, 0.05, d));
  });
  for (const r of rockList) { taken.push([r.x, r.z, Math.max(r.rx, r.rz) + 0.04]); occ.push({ x: r.x, z: r.z, r: Math.max(r.rx, r.rz) * 1.1, ao: 0.35 }); obstacles.push([r.x, r.y, r.z, Math.max(r.rx, r.ry, r.rz)]); }

  // ribbon-kelp forests (back-left grove, right-back grove, a few on the left front)
  const KELP = [
    { c: [-0.55, -0.5], R: 0.44, n: 15, h: [1.35, 2.05], w: [0.04, 0.06], colA: lin('#1FA890'), colB: lin('#A8FFE6'), gci: 5 },
    { c: [0.6, -0.42], R: 0.32, n: 9, h: [1.1, 1.85], w: [0.035, 0.05], colA: lin('#6E50D8'), colB: lin('#FFB0F0'), gci: 1 },
    { c: [-0.8, 0.5], R: 0.22, n: 5, h: [0.9, 1.5], w: [0.035, 0.05], colA: lin('#7FAE2A'), colB: lin('#EEFF9A'), gci: 2 },
  ];
  for (const g of KELP) {
    for (const [x, z] of scatter(rnd, g.c[0], g.c[1], g.R, g.n, 0.075, taken, 0.1)) {
      const y = H(x, z), h = g.h[0] + (g.h[1] - g.h[0]) * rnd();
      const sp = ribbonKelp(life, x, y, z, h, g.w[0] + (g.w[1] - g.w[0]) * rnd(), rnd, jit(g.colA, rnd), g.colB, g.gci);
      for (let i = 0; i < sp.length; i += 10) obstacles.push([sp[i][0], sp[i][1], sp[i][2], 0.07]);
      occ.push({ x, z, r: 0.06, ao: 0.25 });
    }
  }
  // bulbous glowing pod clusters (two of them get a soft light)
  const PODS = [[0.14, 0.32, 6, '#E6D8FF', '#5CF0FF', 0], [-0.34, 0.52, 5, '#FFE0F4', '#FF5CCB', 1], [0.6, 0.44, 5, '#E8FFE0', '#B4FF5A', 2], [-0.08, -0.22, 4, '#FFF0D8', '#FFC25A', 3]];
  const lights = [];
  PODS.forEach(([cx, cz, k, skin, glo, gci], i) => {
    for (const [x, z] of scatter(rnd, cx, cz, 0.13, k, 0.045, taken, 0.1)) {
      const R = 0.03 + rnd() * 0.035;
      glowPod(life, x, H(x, z), z, R, R * (2.4 + rnd() * 1.2), rnd, lin(skin), lin(glo), gci, [(rnd() - 0.5) * 0.4, 0, (rnd() - 0.5) * 0.4]);
      obstacles.push([x, H(x, z) + R * 1.4, z, R * 1.6]);
    }
    occ.push({ x: cx, z: cz, r: 0.15, ao: 0.25 });
    if (i < 2) lights.push({ type: 'point', position: [cx, H(cx, cz) + 0.09, cz], color: glo, intensity: 0.5, radius: 0.7, size: 0.05 });
  });
  // fan plants
  const fanCols = [['#E85A9A', '#FFD0E8', 1], ['#3A9AE0', '#B8F0FF', 0], ['#E0A030', '#FFF0B0', 3], ['#8A5AE0', '#E0C8FF', 4]];
  for (const [x, z] of scatter(rnd, 0.05, 0.0, 0.95, 8, 0.12, taken, 0.14)) {
    const fc = fanCols[Math.floor(rnd() * fanCols.length)];
    fanPlant(life, x, H(x, z), z, 0.12 + rnd() * 0.1, rnd, lin(fc[0]), lin(fc[1]), fc[2]);
    obstacles.push([x, H(x, z) + 0.12, z, 0.1]); occ.push({ x, z, r: 0.06, ao: 0.2 });
  }
  // coral-like growths
  const HORNS = [[0.32, -0.16], [-0.6, 0.12], [0.9, -0.38]];
  for (const [cx, cz] of HORNS) for (const [x, z] of scatter(rnd, cx, cz, 0.09, 4, 0.035, taken, 0.1)) {
    spiralHorn(life, x, H(x, z), z, 0.12 + rnd() * 0.16, 0.012 + rnd() * 0.008, rnd, lin('#F0E6C8'), lin('#FF7A5C'), 7);
    obstacles.push([x, H(x, z) + 0.1, z, 0.05]); occ.push({ x, z, r: 0.04, ao: 0.2 });
  }
  const FOAM = [[0.46, 0.06], [-0.42, -0.04], [0.06, 0.72], [0.82, 0.62]];
  for (const [cx, cz] of FOAM) for (const [x, z] of scatter(rnd, cx, cz, 0.05, 1, 0.08, taken, 0.12)) {
    foamStack(life, x, H(x, z) - 0.01, z, 0.12 + rnd() * 0.06, rnd, lin('#F6B8D8'), lin('#FFF4FA'), 1);
    obstacles.push([x, H(x, z) + 0.08, z, 0.08]); occ.push({ x, z, r: 0.07, ao: 0.3 });
  }
  const CAND = [[0.72, -0.12], [-0.18, -0.52], [-0.52, 0.78], [0.3, 0.82]];
  for (const [cx, cz] of CAND) for (const [x, z] of scatter(rnd, cx, cz, 0.05, 1, 0.1, taken, 0.12)) {
    candelabra(life, x, H(x, z), z, 0.18 + rnd() * 0.1, rnd, lin('#4A7AD8'), lin('#BCE8FF'), 0);
    obstacles.push([x, H(x, z) + 0.15, z, 0.1]); occ.push({ x, z, r: 0.05, ao: 0.2 });
  }
  // sand tufts of short glowing tendrils
  for (const [x, z] of scatter(rnd, 0.1, 0.25, 0.85, 7, 0.08, taken, 0.12)) tendrils(life, x, H(x, z), z, 7, 0.06, rnd, lin('#C8FFF4'), 6, { r0: 0.004 });

  // sand with baked contact shadows
  const sand = lin('#EEE8DA'), sandW = lin('#D8D0BE'), sandC = lin('#D8E6E6');
  const aoAt = (x, z) => { let a = 1; for (const o of occ) { const d = Math.hypot(x - o.x, z - o.z) / (o.r * 1.4 + 0.02); if (d < 1) a *= 1 - o.ao * (1 - d * d); } return Math.max(0.4, a); };
  const terr = buildTerrain({ H, grid: 160, col: (x, y, z, nn) => {
    let c = mix3(sand, sandW, cl(0.4 + 0.5 * n.fbm2(x * 3 + 9, z * 3, { octaves: 2 })) * 0.6);
    c = mix3(c, sandC, sm(0.1, 0.5, n.fbm2(x * 1.4 - 5, z * 1.4)) * 0.35);
    c = mix3(c, lin('#9A84B8'), sm(0.72, 0.9, n.value2(x * 55, z * 55) * 0.5 + 0.5) * 0.5);   // lilac grains
    return mul3(c, (0.95 + 0.06 * n.value2(x * 80, z * 80)) * aoAt(x, z));
  }, cutCol: (x, y, z, ty) => mul3(mix3(lin('#C8BEA8'), lin('#E4DCCA'), 0.5 + 0.5 * Math.sin(y * 90 + n.simplex2(x * 6 + z * 6, 1) * 2)), 0.6 + 0.3 * y / Math.max(ty, 1e-3)) });

  const groundAt = (x, z) => {
    let g = H(x, z);
    for (const r of rockList) { const dx = (x - r.x) / r.rx, dz = (z - r.z) / r.rz, q = dx * dx + dz * dz; if (q < 0.9) g = Math.max(g, r.y + r.ry * Math.sqrt(1 - q) * 0.85); }
    return g;
  };
  const vents = PODS.map(([x, z]) => [x, H(x, z) + 0.05, z]);
  return {
    engine: [{ mesh: terr.top, mat: { color: '#FFFFFF', roughness: 0.92 } }, { mesh: terr.skirt, mat: { color: '#FFFFFF', roughness: 0.95 } },
      { mesh: rockG.build(), mat: { color: '#FFFFFF', roughness: 0.78, clearcoat: 0.06 } }],
    life, groundAt, obstacles, lights, vents,
    fish: [
      { kind: 'school', group: 0, species: 0, n: 24, ca: '#38E0FF', cb: '#FFE45A', hgt: 1, size: 0.13, speed: [0.12, 0.3], home: [0.15, 1.2, 0.2] },
      { kind: 'school', group: 1, species: 2, n: 22, ca: '#7A3AD8', cb: '#FF5CCB', hgt: 1, size: 0.115, speed: [0.12, 0.32], home: [-0.25, 0.85, 0.15] },
      { kind: 'solo', species: 1, n: 6, ca: '#FF8A5C', cb: '#5CF0FF', hgt: 1, size: 0.12, speed: [0.05, 0.12], home: [0.2, 0.55, 0.3] },
    ],
    far: { caps: [], marks: [], glows: [] },
    shape: { H },
  };
}

function buildMid(seed) {
  const n = E.makeNoise(seed), rnd = E.makeNoise(seed + 5).rand;
  const nE = V.norm([0.92, 0, 0.39]), along = [-nE[2], 0, nE[0]];
  const edgeAt = (s) => 0.0 + 0.13 * n.fbm2(s * 1.8 + 2, 0.3, { octaves: 2 }) + 0.035 * n.simplex2(s * 7, 4);
  const dE = (x, z) => x * nE[0] + z * nE[2], sA = (x, z) => x * along[0] + z * along[2];
  const TOP = 1.1;
  const plateauH = (x, z) => TOP + 0.05 * n.fbm2(x * 2.2, z * 2.2, { octaves: 3 }) + 0.018 * n.fbm2(x * 9, z * 9, { octaves: 2 }) + 0.08 * sm(-0.2, -1.3, dE(x, z));
  const isVoid = (x, z) => dE(x, z) > edgeAt(sA(x, z));
  const pf = (x, z) => (isVoid(x, z) ? 0 : 1);
  const H = (x, z) => plateauH(x, z);
  const taken = [], obstacles = [];
  const life = new Geo(), rockG = new Geo();
  const slate = lin('#3C4854'), moss = lin('#2C5C4C'), silt = lin('#56666A'), dark = lin('#161B22');
  // plateau top (cut along the edge) with clean sides on the glass
  const terr = buildTerrain({ H, grid: 180, isVoid, col: (x, y, z, nn) => {
    let c = mix3(slate, moss, sm(0.0, 0.4, n.fbm2(x * 3 + 4, z * 3, { octaves: 3 })) * 0.75);
    c = mix3(c, silt, sm(0.2, 0.6, n.fbm2(x * 5 - 7, z * 5, { octaves: 2 })) * 0.5);
    c = mix3(c, dark, sm(0.6, 0.3, nn[1]) * 0.6);
    return mul3(c, 0.92 + 0.1 * n.value2(x * 70, z * 70));
  }, cutCol: (x, y, z, ty) => mul3(mix3(slate, dark, 0.6), (0.3 + 0.5 * y / Math.max(ty, 1e-3)) * (0.8 + 0.2 * Math.sin(y * 60 + 2 * n.simplex2(x * 5 + z * 5, 2)))) });
  // the cliff: a rough face that rolls over the lip, drops in ledges and undercuts as it falls into the dark
  const cliffG = new Geo();
  const S0 = -1.75, S1 = 1.75;
  const facePt = (u, v) => {
    const s = S0 + (S1 - S0) * u, e = edgeAt(s);
    let d, y;
    if (v < 0.06) {
      const k = v / 0.06;
      d = e - 0.04 * (1 - k) ** 2;
      const x0 = along[0] * s + nE[0] * d, z0 = along[2] * s + nE[2] * d;
      y = plateauH(x0, z0) + 0.008 - 0.04 * k * k;
    } else {
      const k = (v - 0.06) / 0.94, x0 = along[0] * s + nE[0] * e, z0 = along[2] * s + nE[2] * e, ty = plateauH(x0, z0) - 0.032;
      y = ty * (1 - k);
      const ledge = 0.055 * Math.max(0, Math.sin(y * 10 + 2.5 * n.simplex2(s * 1.5, 3))) ** 4;
      d = e + 0.05 * n.fbm2(s * 4, y * 3.5, { octaves: 4 }) + ledge - 0.09 * k * k + 0.012 * n.simplex2(s * 28, y * 26);
    }
    const [x, z] = clampXZ(along[0] * s + nE[0] * d, along[2] * s + nE[2] * d, 0.006);
    return [x, Math.max(0, y), z];
  };
  surface(cliffG, facePt, 170, 80, (u, v, p) => {
    const y = p[1];
    let c = mix3(slate, dark, 0.45);
    c = mul3(c, 0.72 + 0.28 * Math.sin(y * 52 + 2.2 * n.simplex2(p[0] * 3 + p[2] * 3, y * 2)));          // strata
    c = mix3(c, moss, (v < 0.06 ? 0.7 : 0) + sm(0.35, 0.6, n.fbm2(p[0] * 6 + p[2] * 6, y * 8)) * 0.35);   // moss on the lip and ledges
    return mul3(c, 0.12 + 0.88 * sm(0.05, 1.05, y));                                                     // the bottom sinks into black
  }, () => [0, 0]);
  for (let k = 0; k < cliffG.count; k++) {
    const o = k * 3, N = cliffG.N;
    if (N[o] * nE[0] + N[o + 1] * 0.6 + N[o + 2] * nE[2] < 0) { N[o] = -N[o]; N[o + 1] = -N[o + 1]; N[o + 2] = -N[o + 2]; }
  }
  const edgePt = (s, dd = 0) => { const e = edgeAt(s) + dd; return [along[0] * s + nE[0] * e, along[2] * s + nE[2] * e]; };

  // boulders along the lip and stuck in the cliff face
  const rockList = [];
  for (let k = 0; k < 9; k++) {
    const s = -1.0 + k * 0.25 + (rnd() - 0.5) * 0.12, e = edgeAt(s), onFace = k % 3 === 1;
    const d = onFace ? e + 0.02 : e - 0.06 - rnd() * 0.1, x = along[0] * s + nE[0] * d, z = along[2] * s + nE[2] * d;
    if (!insideFoot(x, z, 0.12)) continue;
    const r = 0.06 + rnd() * 0.07, y = onFace ? 0.45 + rnd() * 0.45 : plateauH(x, z) + r * 0.2;
    rockList.push({ x, z, y, rx: r * 1.3, ry: r, rz: r * 1.1, rot: rnd() * 6, k: k * 2.3, detail: 3 });
    obstacles.push([x, y, z, r * 1.3]); taken.push([x, z, r + 0.03]);
  }
  // floating rock islands (flat tops, pointed roots-side) tethered by roots
  const ISL = [{ x: 0.6, y: 1.62, z: 0.44, r: 0.16 }, { x: 0.46, y: 1.98, z: -0.62, r: 0.15 }, { x: -0.22, y: 2.02, z: 0.6, r: 0.12 }];
  for (const [i, s] of ISL.entries()) {
    rockList.push({ x: s.x, z: s.z, y: s.y, rx: s.r * 1.2, ry: s.r * 0.55, rz: s.r, rot: i * 1.9, k: 10 + i * 4, detail: 4, pointy: 2.2, flatTop: 0.55 });
    obstacles.push([s.x, s.y, s.z, s.r * 1.3]);
  }
  const rockC = (p, nn, d) => {
    let c = mix3(slate, moss, sm(0.05, 0.4, n.fbm3(p[0] * 4, p[1] * 4, p[2] * 4, { octaves: 3 })) * cl(nn[1] * 1.5) * 0.8);
    return mul3(c, (0.55 + 0.45 * sm(-0.12, 0.06, d)) * (0.5 + 0.5 * sm(0.1, 1.0, p[1])));
  };
  rockBlobs(rockG, rockList, E.makeNoise(seed + 41), rockC);

  const pal = { stalk: lin('#6C6A88'), stalkLo: lin('#30303F'), cap: lin('#2A2050'), capRim: lin('#5A3C98'), spot: lin('#8AB8D8'), gill: lin('#2A5A6A'), gillGlow: lin('#7CF6FF') };
  const lights = [];
  // giant mushrooms (one leans over the drop)
  const MUSH = [[-0.5, -0.5, 0.74, 0.38, [0.05, 0, 0.08], 0], [-0.04, -0.3, 0.62, 0.29, [nE[0] * 0.45, 0, nE[2] * 0.45], 1], [-0.74, 0.34, 0.5, 0.25, [0.1, 0, -0.05], 0]];
  const mush = [];
  for (const [x, z, h, R, lean, gci] of MUSH) {
    const g = H(x, z), m = giantMushroom(life, x, g, z, h, R, lean, rnd, pal, gci);
    mush.push(m); taken.push([x, z, 0.14]);
    for (let s = 0; s <= 4; s++) obstacles.push([x + lean[0] * h * (s / 4) ** 2, g + h * s / 4, z + lean[2] * h * (s / 4) ** 2, 0.08]);
    obstacles.push([m.top[0], m.top[1], m.top[2], R * 1.05]);
  }
  lights.push({ type: 'point', position: V.add(mush[0].under, [0, -0.05, 0]), color: '#5CEBFF', intensity: 1.1, radius: 1.0, size: 0.1, haze: 0.25, hazeRadius: 0.35 });
  lights.push({ type: 'point', position: V.add(mush[1].under, [0, -0.05, 0]), color: '#62FFC8', intensity: 0.9, radius: 0.9, size: 0.08, haze: 0.25, hazeRadius: 0.3 });
  // smaller mushrooms on the plateau
  for (const [x, z] of scatter(rnd, -0.35, -0.05, 0.65, 7, 0.1, taken, 0.12)) {
    if (pf(x, z) < 0.99) continue;
    giantMushroom(life, x, H(x, z), z, 0.15 + rnd() * 0.25, 0.06 + rnd() * 0.06, [(rnd() - 0.5) * 0.3, 0, (rnd() - 0.5) * 0.3], rnd, pal, rnd() < 0.5 ? 0 : 1);
  }
  // lantern tree
  const tx = -0.32, tz = 0.12;
  const bulbs = lanternTree(life, tx, H(tx, tz), tz, 0.62, rnd, { ...pal, gillGlow: lin('#FFC46A'), spot: lin('#FFE8C0') }, 3);
  taken.push([tx, tz, 0.15]); obstacles.push([tx, H(tx, tz) + 0.5, tz, 0.25]);
  lights.push({ type: 'point', position: [tx, H(tx, tz) + 0.45, tz], color: '#FFB860', intensity: 0.8, radius: 0.85, size: 0.1 });
  // glowing tendril curtains spilling over the lip, upright glow-weed on the plateau near the edge
  for (let s = -1.1; s <= 1.1; s += 0.2) {
    const e = edgeAt(s), d = e - 0.03, x = along[0] * s + nE[0] * d, z = along[2] * s + nE[2] * d;
    if (!insideFoot(x, z, 0.08)) continue;
    tendrils(life, x, H(x, z) - 0.004, z, 2 + Math.floor(rnd() * 3), 0.14 + rnd() * 0.2, rnd, lin('#A890FF'), 2, { out: nE, hang: true, r0: 0.0035 });
    const d2 = e - 0.12 - rnd() * 0.08, x2 = along[0] * s + nE[0] * d2, z2 = along[2] * s + nE[2] * d2;
    if (insideFoot(x2, z2, 0.08)) tendrils(life, x2, H(x2, z2), z2, 4, 0.12, rnd, lin('#7CF6FF'), 0, { r0: 0.005 });
  }
  // glowing cysts clinging to the cliff face, thinning out as it falls into the dark
  for (let k = 0; k < 10; k++) {
    const u = 0.25 + 0.5 * rnd(), v = 0.12 + 0.5 * rnd() ** 1.4, p = facePt(u, v);
    if (!insideFoot(p[0], p[2], 0.06)) continue;
    for (let j = 0; j < 3; j++) {
      const q = facePt(u + (rnd() - 0.5) * 0.012, v + (rnd() - 0.5) * 0.02);
      glowPod(life, q[0] + nE[0] * 0.006, q[1], q[2] + nE[2] * 0.006, 0.01 + rnd() * 0.012, 0.022, rnd, lin('#2A3440'), lin(k % 3 ? '#7CF6FF' : '#B49AFF'), k % 3 ? 0 : 2, [nE[0] * 2, 0, nE[2] * 2], 0);
    }
  }
  const lp = edgePt(0.15, 0.14);
  lights.push({ type: 'point', position: [lp[0], 0.86, lp[1]], color: '#9B78FF', intensity: 0.8, radius: 0.9, size: 0.1, haze: 0.3, hazeRadius: 0.35 });
  // lamp-moss: small glowing pods in plateau hollows
  for (const [x, z] of scatter(rnd, -0.3, -0.1, 0.8, 9, 0.12, taken, 0.12)) {
    if (pf(x, z) < 0.99) continue;
    for (let k = 0; k < 4; k++) { const a = rnd() * 6.28, d = rnd() * 0.04, px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d; glowPod(life, px, H(px, pz), pz, 0.012 + rnd() * 0.01, 0.025, rnd, lin('#B8FFE8'), lin('#62FFC8'), 1); }
  }
  // roots from the islands down to the plateau / lip, small growths on the islands
  for (const s of ISL) {
    const bottom = [s.x, s.y - s.r * 0.9, s.z];
    for (let k = 0; k < 4; k++) {
      const a = k * 1.7 + rnd(), d = 0.12 + rnd() * 0.22;
      let gx = s.x + Math.cos(a) * d, gz = s.z + Math.sin(a) * d;
      // walk back from the drop until there is plateau to hold on to
      for (let w = 0; w < 30 && isVoid(gx, gz); w++) { gx -= nE[0] * 0.05; gz -= nE[2] * 0.05; }
      [gx, gz] = clampXZ(gx, gz, 0.08);
      if (isVoid(gx, gz)) continue;
      const gy = H(gx, gz);
      rootTether(life, V.add(bottom, [Math.cos(a) * s.r * 0.3, s.r * 0.25, Math.sin(a) * s.r * 0.3]), [gx, gy - 0.01, gz], 0.012, rnd, lin('#4A3A3A'), 3);
    }
    for (let k = 0; k < 3; k++) {
      const a = rnd() * 6.28, d = rnd() * s.r * 0.6, x = s.x + Math.cos(a) * d, z = s.z + Math.sin(a) * d;
      giantMushroom(life, x, s.y + s.r * 0.3, z, 0.06 + rnd() * 0.08, 0.035 + rnd() * 0.03, [0, 0, 0], rnd, pal, 0);
    }
    tendrils(life, s.x, s.y - s.r * 0.95, s.z, 5, 0.22, rnd, lin('#7CF6FF'), 0, { out: [0, 0, 0], hang: true, r0: 0.004 });
  }
  const groundAt = (x, z) => {
    let g = pf(x, z) > 0.5 ? H(x, z) : -1;
    for (const r of rockList) { const dx = (x - r.x) / r.rx, dz = (z - r.z) / r.rz, q = dx * dx + dz * dz; if (q < 0.9 && r.y < 1.2) g = Math.max(g, r.y + r.ry * Math.sqrt(1 - q) * 0.85); }
    return g;
  };
  // far silhouettes in world space: a ring of colossal stalks with crowns, and floating masses
  const caps = [], marks = [], glows = [];
  for (let k = 0; k < 7; k++) {
    const a = k / 7 * Math.PI * 2 + 0.3, R = 6.5 + 2.5 * rnd(), x = Math.cos(a) * R, z = Math.sin(a) * R;
    const top = 1.5 + rnd() * 3.5, rad = 0.35 + rnd() * 0.45;
    caps.push([[x, -14, z], rad * 1.4], [[x + (rnd() - 0.5) * 1.2, top, z + (rnd() - 0.5) * 1.2], rad]);
    const cr = 1.3 + rnd() * 1.2, cx = caps[caps.length - 1][0];
    caps.push([[cx[0] - cr * 0.6, cx[1] + cr * 0.3, cx[2]], cr * 0.7], [[cx[0] + cr * 0.6, cx[1] + cr * 0.3, cx[2]], cr * 0.7]);
    for (let j = 0; j < 2; j++) marks.push([[cx[0] + (rnd() - 0.5) * cr, cx[1] - cr * 0.15, cx[2] + (rnd() - 0.5) * cr], 0.16, mul3(lin('#3CE6FF'), 0.5)]);
  }
  for (let k = 0; k < 3; k++) { const a = rnd() * 6.28, R = 5 + rnd() * 3, c = [Math.cos(a) * R, 2.4 + rnd() * 2, Math.sin(a) * R]; caps.push([c, 0.8 + rnd() * 0.6], [V.add(c, [0.4, -0.3, 0.2]), 0.5]); }
  glows.push({ p: [-6, -4, -7], r: 2.5, col: mul3(lin('#2AD8C8'), 0.05) }, { p: [7, -6, 3], r: 2.0, col: mul3(lin('#6A5CFF'), 0.04) });
  return {
    engine: [{ mesh: terr.top, mat: { color: '#FFFFFF', roughness: 0.9 } }, { mesh: terr.skirt, mat: { color: '#FFFFFF', roughness: 0.92 } },
      { mesh: cliffG.build(), mat: { color: '#FFFFFF', roughness: 0.88 } }, { mesh: rockG.build(), mat: { color: '#FFFFFF', roughness: 0.82, clearcoat: 0.05 } }],
    life, groundAt, obstacles, lights, vents: bulbs.slice(0, 2).map((b) => [b[0], b[1] - 0.04, b[2]]),
    fish: [
      { kind: 'drift', species: 3, n: 4, ca: '#4C3C84', cb: '#7CF6FF', hgt: 1, size: 0.5, speed: [0.03, 0.07], home: [0.45, 0.85, 0.35] },
      { kind: 'school', group: 0, species: 2, n: 14, ca: '#1E3A48', cb: '#3CE6FF', hgt: 1, size: 0.085, speed: [0.1, 0.24], home: [-0.2, 1.4, 0.1] },
    ],
    far: { caps, marks, glows },
    shape: { H, nE, edgeAt },
  };
}

function buildDeep(seed) {
  const n = E.makeNoise(seed), rnd = E.makeNoise(seed + 5).rand;
  const life = new Geo(), obstacles = [], lights = [];
  const black = lin('#101318'), edge = lin('#222830');
  const rockCol = (p, v) => mul3(mix3(black, edge, sm(0.2, 0.7, n.fbm3(p[0] * 4, p[1] * 4, p[2] * 4, { octaves: 3 }))), 0.7 + 0.3 * sm(0.0, 0.3, v));
  // spires rising out of the void: a massive one at the back-left, a needle at the back-right, a broken stump at the left
  const SP = [[-0.56, -0.38, 1.78, 0.5, 0.07, 0], [0.5, -0.62, 1.32, 0.24, 0.03, 1], [-0.78, 0.55, 0.62, 0.2, 0.13, 2], [0.12, -0.86, 0.9, 0.14, 0.04, 3]];
  for (const [x, z, h, r0, r1, k] of SP) {
    spire(life, x, z, h, r0, r1, n, k * 5.1 + 1, rockCol, k % 2 ? 1 : 0);
    for (let s = 0; s <= 6; s++) obstacles.push([x, h * s / 6, z, (r0 + (r1 - r0) * s / 6) * 1.3 + 0.04]);
  }
  // a ledge jutting toward the front from the big spire
  const ledgeS = life.count;
  const ledge = { x: -0.22, y: 1.02, z: -0.1, rx: 0.42, ry: 0.075, rz: 0.3, rot: 0.5, k: 7.7, detail: 4 };
  rockBlobs(life, [ledge], E.makeNoise(seed + 41), (p, nn, d) => rockCol(p, 0.5), (p) => pk(MAT.rock, 0, 0.3, 1, 0));
  life.clampFrom(ledgeS, 0.012);
  obstacles.push([ledge.x, ledge.y, ledge.z, 0.4]);
  // something made: a broken ring resting tilted on the ledge, one panel still faintly lit
  const rc = [-0.12, 1.2, -0.06], rr = 0.17, tilt = 0.55;
  const arc = [];
  for (let i = 0; i <= 40; i++) { const a = -0.4 + i / 40 * Math.PI * 1.25, p = [Math.cos(a) * rr, Math.sin(a) * rr, 0]; arc.push([rc[0] + p[0], rc[1] + p[1] * Math.cos(tilt), rc[2] + p[1] * Math.sin(tilt) + p[2]]); }
  tube(life, arc, (s) => 0.02 * (1 + 0.25 * (Math.sin(s * 60) > 0.6 ? 1 : 0)), 8, () => lin('#2A2E36'), (s) => pk(MAT.ruin, 3, 0.1, s > 0.42 && s < 0.5 ? 1 : 0, 0), { tip: false });
  for (let k = 0; k < 3; k++) {
    const a = 0.4 + k * 1.1, p0 = arc[Math.floor((k + 0.5) / 3 * 40)];
    tube(life, [p0, V.lerp(p0, [rc[0], rc[1] - 0.04, rc[2]], 0.55)], () => 0.007, 5, () => lin('#30343C'), () => pk(MAT.ruin, 3, 0.2, 0, 0), { tip: true });
    void a;
  }
  // lures: glowing whips hanging from the ledge underside into the dark
  for (let k = 0; k < 7; k++) {
    const a = rnd() * 6.28, d = rnd() * 0.3, x = ledge.x + Math.cos(a) * d * 1.2, z = ledge.z + Math.sin(a) * d;
    if (!insideFoot(x, z, 0.06)) continue;
    tendrils(life, x, ledge.y - 0.05, z, 1, 0.3 + rnd() * 0.45, rnd, lin('#3CF0FF'), k % 3 === 0 ? 7 : 0, { out: [0, 0, 0], hang: true, r0: 0.004 });
  }
  // glowing cysts and tendril tufts on the spires
  for (let k = 0; k < 12; k++) {
    const [x, z, h, r0, r1] = SP[k % 3], v = 0.15 + rnd() * 0.7, a = rnd() * 6.28, R = (r0 + (r1 - r0) * Math.pow(v, 0.75)) * 0.95;
    const p = [x + Math.cos(a) * R, v * h, z + Math.sin(a) * R];
    if (!insideFoot(p[0], p[2], 0.05)) continue;
    if (k % 2) glowPod(life, p[0], p[1], p[2], 0.018 + rnd() * 0.015, 0.035, rnd, lin('#1A2A30'), lin('#2EF2E0'), k % 4 === 1 ? 1 : 0, [Math.cos(a), 0, Math.sin(a)], 0);
    else tendrils(life, p[0], p[1], p[2], 4, 0.08 + rnd() * 0.06, rnd, lin('#8A5CFF'), 1, { out: [Math.cos(a) * 1.2, 0, Math.sin(a) * 1.2], r0: 0.003 });
  }
  lights.push({ type: 'point', position: [ledge.x + 0.08, ledge.y + 0.16, ledge.z + 0.12], color: '#2EF2E0', intensity: 0.55, radius: 0.8, size: 0.1 });
  lights.push({ type: 'point', position: [0.42, 0.75, -0.42], color: '#8A5CFF', intensity: 0.5, radius: 0.75, size: 0.1 });
  const groundAt = (x, z) => {
    const dx = (x - ledge.x) / ledge.rx, dz = (z - ledge.z) / ledge.rz;
    return dx * dx + dz * dz < 0.8 ? ledge.y + ledge.ry : -1;
  };
  return {
    engine: [], life, groundAt, obstacles, lights, vents: [],
    fish: [{ kind: 'drift', species: 4, n: 3, ca: '#050608', cb: '#2EF2E0', hgt: 1, size: 0.36, speed: [0.025, 0.06], home: [0.3, 0.7, 0.35] }],
    lanterns: [
      { home: [0.36, 1.55, 0.34], col: '#5CF6FF', size: 0.022, light: true },
      { home: [-0.08, 0.55, 0.58], col: '#7A6CFF', size: 0.018, light: true },
      { home: [0.68, 1.02, -0.02], col: '#3CFFC0', size: 0.02, light: true },
      { home: [-0.42, 1.86, 0.62], col: '#FF7AE0', size: 0.016, light: true },
      { home: [0.2, 0.25, 0.1], col: '#4C9BFF', size: 0.012, light: false },
    ],
    far: { caps: [], marks: [], glows: [] },   // the creature fills caps / marks every frame
    shape: { ledge, SP },
  };
}

// ───────────────────────────── WGSL ─────────────────────────────
// group(1) of the transparent pipelines: one uniform shared by the water, the speck field and the drifting lights.
const T_FLOATS = 4 * (16 + MAX_CAPS * 2 + MAX_MARKS * 2 + 8 + 4 + MAX_LANT * 2);
const COMMON_WGSL = /* wgsl */`
struct AOW {
  dims: vec4f,    // half width, half depth, corner radius, 0
  origin: vec4f,  // centre x, block bottom y, centre z, water level y
  deep: vec4f,    // colour kept after 1 unit of water (linear), absorption scale
  scat: vec4f,    // in-scatter right under the surface (linear), refraction strength
  low: vec4f,     // in-scatter at the bottom (linear), 0
  fx: vec4f,      // caustics, light shafts, wave amplitude, downwelling darkening
  flr: vec4f,     // floor for bent rays (block-local): y off the plateau, y on it, edge offset, mode (0 flat, 1 plateau, 2 none)
  fdir: vec4f,    // plateau edge normal xz (toward the drop), 0, 0
  farHi: vec4f,   // far water looking up (linear), far extinction per unit
  farLo: vec4f,   // far water looking down (linear), frame mode (0 world, 1 camera-relative)
  farC: vec4f,    // silhouette body colour (linear), capsule count
  farN: vec4f,    // mark count, glow count, lantern count, brightness kept by rays leaving low / through the bottom
  pcol: vec4f,    // tap pulse colour (linear), shell speed
  spk: vec4f,     // dull speck brightness, glow speck brightness, drift speed (+ rises, - sinks), size scale
  spkC: vec4f,    // dull speck colour (linear), 0
  spkG: vec4f,    // glow speck colour (linear), 0
  caps: array<vec4f, ${MAX_CAPS * 2}>,    // capsules: (a, ra), (b, rb)
  marks: array<vec4f, ${MAX_MARKS * 2}>,  // faint lights on the silhouettes: (pos, size), (rgb, 0)
  glows: array<vec4f, 8>,                 // distant glows: (pos, radius), (rgb, 0)
  pulse: array<vec4f, 4>,                 // tap pulses: centre, age (< 0 = off)
  lant: array<vec4f, ${MAX_LANT * 2}>,    // drifting lights: (pos, size), (rgb, phase)
};
@group(1) @binding(0) var<uniform> AW: AOW;

fn aoHash21(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453); }
fn aoHash22(p: vec2f) -> vec2f {
  let q = vec2f(dot(p, vec2f(127.1, 311.7)), dot(p, vec2f(269.5, 183.3)));
  return fract(sin(q) * 43758.5453);
}
fn aoNoise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (vec2f(3.0) - 2.0 * f);
  let a = mix(aoHash21(i), aoHash21(i + vec2f(1.0, 0.0)), u.x);
  let b = mix(aoHash21(i + vec2f(0.0, 1.0)), aoHash21(i + vec2f(1.0, 1.0)), u.x);
  return mix(a, b, u.y);
}
fn aoH3(p: vec3f) -> f32 { return fract(sin(dot(p, vec3f(127.1, 311.7, 74.7))) * 43758.5453); }
fn aoN3(p: vec3f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (vec3f(3.0) - 2.0 * f);
  let a = mix(mix(aoH3(i), aoH3(i + vec3f(1.0, 0.0, 0.0)), u.x), mix(aoH3(i + vec3f(0.0, 1.0, 0.0)), aoH3(i + vec3f(1.0, 1.0, 0.0)), u.x), u.y);
  let b = mix(mix(aoH3(i + vec3f(0.0, 0.0, 1.0)), aoH3(i + vec3f(1.0, 0.0, 1.0)), u.x), mix(aoH3(i + vec3f(0.0, 1.0, 1.0)), aoH3(i + vec3f(1.0, 1.0, 1.0)), u.x), u.y);
  return mix(a, b, u.z);
}
fn aoFoot(p: vec2f) -> f32 {
  let q = abs(p - AW.origin.xz) - (AW.dims.xy - vec2f(AW.dims.z));
  return length(max(q, vec2f(0.0))) + min(max(q.x, q.y), 0.0) - AW.dims.z;
}
fn aoSafeInv(d: vec3f) -> vec3f { return vec3f(1.0) / select(d, vec3f(1e-6), abs(d) < vec3f(1e-6)); }
fn aoBoxLo() -> vec3f { return vec3f(AW.origin.x - AW.dims.x, AW.origin.y, AW.origin.z - AW.dims.y); }
fn aoBoxHi() -> vec3f { return vec3f(AW.origin.x + AW.dims.x, AW.origin.w + 0.01, AW.origin.z + AW.dims.y); }
// distance from a point inside the cube along unit d to where the ray leaves it
fn aoExit(o: vec3f, d: vec3f) -> f32 {
  let inv = aoSafeInv(d);
  let tf = max((aoBoxLo() - o) * inv, (aoBoxHi() - o) * inv);
  return max(min(tf.x, min(tf.y, tf.z)), 0.0);
}
// length of water between a point inside the cube and the eye
fn aoPathToEye(wp: vec3f) -> f32 {
  let o = F.camPos.xyz;
  let dv = wp - o;
  let len = length(dv);
  let d = dv / max(len, 1e-5);
  let inv = aoSafeInv(d);
  let tn = min((aoBoxLo() - o) * inv, (aoBoxHi() - o) * inv);
  let te = max(max(tn.x, tn.y), tn.z);
  return clamp(len - max(te, 0.0), 0.0, 4.6);
}
fn aoSigma() -> vec3f { return -log(max(AW.deep.rgb, vec3f(0.002))) * AW.deep.w; }
fn aoTrans(len: f32) -> vec3f { return exp(-aoSigma() * len); }
fn aoScatAt(y: f32) -> vec3f {
  let u = sat((y - AW.origin.y) / max(AW.origin.w - AW.origin.y, 0.1));
  return mix(AW.low.rgb, AW.scat.rgb, pow(u, 1.3));
}
`;

const WATER_WGSL = /* wgsl */`
fn aoCellEdge(p: vec2f, t: f32) -> f32 {
  let ip = floor(p);
  let fp = fract(p);
  var d1 = 8.0;
  var d2 = 8.0;
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) {
      let g = vec2f(f32(i), f32(j));
      let hh = aoHash22(ip + g);
      let o = vec2f(0.5) + 0.42 * sin(vec2f(t) * (vec2f(0.6) + 0.5 * hh.yx) + 6.2831853 * hh);
      let d = length(g + o - fp);
      if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) { d2 = d; }
    }
  }
  return d2 - d1;
}
fn aoCaustic(p: vec2f, t: f32) -> f32 {
  let a = aoCellEdge(p * 5.0, t * 0.8);
  let b = aoCellEdge(p * 7.5 + vec2f(3.1, 1.7), t * 1.1);
  return exp(-a * 7.0) * 0.6 + exp(-b * 9.0) * 0.4;
}
fn aoShaft(p: vec2f, t: f32) -> f32 {
  let a = aoNoise(p * 2.6 + vec2f(t * 0.06, t * 0.025));
  let b = aoNoise(p * 6.5 - vec2f(t * 0.1, -t * 0.045));
  return pow(sat(a * 0.7 + b * 0.3 - 0.2) * 1.45, 3.0) * 2.4;
}
fn aoWave(p: vec2f, t: f32) -> vec3f {
  let fade = sat(-aoFoot(p) / 0.12);
  var dirs = array<vec2f, 3>(vec2f(0.8, 0.6), vec2f(-0.5, 0.866), vec2f(0.954, -0.3));
  var ks = array<f32, 3>(11.0, 19.0, 33.0);
  var am = array<f32, 3>(1.0, 0.5, 0.25);
  var h = 0.0;
  var g = vec2f(0.0);
  for (var i = 0; i < 3; i++) {
    let k = ks[i];
    let d = dirs[i];
    let a = am[i] * AW.fx.z;
    let ph = dot(p, d) * k - t * sqrt(k * 0.98) + f32(i) * 2.1;
    h += a * sin(ph);
    g += a * k * cos(ph) * d;
  }
  return vec3f(h, g) * fade;
}
// floor approximation for bent rays: flat sand, a plateau that ends at an edge, or nothing
fn aoFloorY(p: vec2f) -> f32 {
  if (AW.flr.w > 1.5) { return -100.0; }
  if (AW.flr.w > 0.5) {
    let d = dot(p - AW.origin.xz, AW.fdir.xy);
    return AW.origin.y + select(AW.flr.y, AW.flr.x, d > AW.flr.z);
  }
  return AW.origin.y + AW.flr.x;
}
fn aoHitFloor(o: vec3f, d: vec3f) -> f32 {
  var t = max((aoFloorY(o.xz) - o.y) / d.y, 0.0);
  for (var i = 0; i < 4; i++) { t = max((aoFloorY((o + d * t).xz) - o.y) / d.y, 0.0); }
  return t;
}

// ── the open ocean beyond the glass: gradient, distant glows, capsule silhouettes with faint marks ──
fn aoFar(o0: vec3f, d0: vec3f) -> vec3f {
  var o = o0;
  var d = d0;
  if (AW.farLo.w > 0.5) {
    // camera-relative frame: x to the right on screen, y up, z away from the eye (horizontal), centred on the cube
    let c = vec3f(AW.origin.x, (AW.origin.y + AW.origin.w) * 0.5, AW.origin.z);
    var f = vec3f(c.x - F.camPos.x, 0.0, c.z - F.camPos.z);
    f = select(vec3f(0.0, 0.0, 1.0), normalize(f), dot(f, f) > 1e-6);
    let r = vec3f(-f.z, 0.0, f.x);
    let q = o0 - c;
    o = vec3f(dot(q, r), q.y, dot(q, f));
    d = vec3f(dot(d0, r), d0.y, dot(d0, f));
  }
  let sg = AW.farHi.w;
  var bgc = mix(AW.farLo.rgb, AW.farHi.rgb, smoothstep(-0.9, 0.3, d.y));
  // what leaves low in the cube (or through its bottom) looks into deeper, darker water
  bgc *= mix(AW.farN.w, 1.0, smoothstep(0.0, 0.75, (o0.y - AW.origin.y) / max(AW.origin.w - AW.origin.y, 0.1)));
  let ng = i32(AW.farN.y);
  for (var i = 0; i < 4; i++) {
    if (i >= ng) { break; }
    let g = AW.glows[i * 2];
    let gc = AW.glows[i * 2 + 1].rgb;
    let q = g.xyz - o;
    let tq = dot(q, d);
    if (tq > 0.0) {
      let pr = length(q - d * tq) / g.w;
      bgc += gc * (exp(-pr * pr) * 1.5 + 0.35 * exp(-pr * 1.6)) * exp(-sg * tq * 0.25);
    }
  }
  let nc = i32(AW.farC.w);
  var cov = 0.0;
  var tHit = 1e9;
  var rHit = 0.0;
  var nHit = vec3f(0.0, 1.0, 0.0);
  for (var i = 0; i < ${MAX_CAPS}; i++) {
    if (i >= nc) { break; }
    let A = AW.caps[i * 2];
    let B = AW.caps[i * 2 + 1];
    let v = B.xyz - A.xyz;
    let w0 = o - A.xyz;
    let bb = dot(d, v);
    let cc = max(dot(v, v), 1e-6);
    let dd = dot(d, w0);
    let ee = dot(v, w0);
    let den = cc - bb * bb;
    var s = clamp(ee / cc, 0.0, 1.0);
    if (den > 1e-6) { s = clamp((ee - dd * bb) / den, 0.0, 1.0); }
    var t = s * bb - dd;
    if (t < 0.0) { t = 0.0; s = clamp(ee / cc, 0.0, 1.0); }
    let cp = w0 + d * t - v * s;
    let dist = length(cp);
    let rad = mix(A.w, B.w, s);
    let a = 1.0 - smoothstep(rad * 0.72, rad * 1.08, dist);
    if (a > 0.002) {
      if (t < tHit) { tHit = t; rHit = rad; nHit = cp / max(dist, 1e-4); }
      cov = max(cov, a);
    }
  }
  if (cov > 0.0) {
    let T = exp(-sg * tHit);
    // a dark body, its back barely touched by what little light comes down, its rim catching the far water
    let body = AW.farC.rgb + AW.farHi.rgb * 0.3 * sat(nHit.y);
    bgc = mix(bgc, bgc * (1.0 - T) + body * T, cov);
  }
  let nm = i32(AW.farN.x);
  for (var i = 0; i < ${MAX_MARKS}; i++) {
    if (i >= nm) { break; }
    let M = AW.marks[i * 2];
    let mc = AW.marks[i * 2 + 1].rgb;
    let q = M.xyz - o;
    let tq = dot(q, d);
    if (tq > 0.0 && !(cov > 0.4 && tq > tHit + rHit * 0.9)) {
      let pr = length(q - d * tq) / M.w;
      bgc += mc * (exp(-pr * pr) + 0.08 * exp(-pr * 0.7)) * exp(-sg * tq);
    }
  }
  return bgc;
}

struct WOut {
  @builtin(position) pos: vec4f,
  @location(0) wp: vec3f,
  @location(1) nrm: vec3f,
  @location(2) flags: vec2f,
};
@vertex fn vs_water(@location(0) p: vec3f, @location(1) n: vec3f, @location(2) uv: vec2f, @location(3) col: vec3f) -> WOut {
  var o: WOut;
  var w = p;
  if (col.x > 0.5) { w.y = AW.origin.w + aoWave(p.xz, F.camPos.w).x; }
  o.wp = w;
  o.nrm = n;
  o.flags = col.xy;
  o.pos = F.viewProj * vec4f(w, 1.0);
  return o;
}

@fragment fn fs_water(v: WOut) -> @location(0) vec4f {
  let t = F.camPos.w;
  let fc = v.pos.xy;
  let vpMax = F.viewport.xy - vec2f(1.0);
  let uv = fc * F.viewport.zw;
  let aspect = F.viewport.x * F.viewport.w;
  let isWall = v.flags.y > 0.5;
  let wl = AW.origin.w;

  var N = normalize(v.nrm);
  if (!isWall) {
    let wv = aoWave(v.wp.xz, t);
    let rp = v.wp.xz * 40.0;
    let cap = vec2f(aoNoise(rp + vec2f(t * 0.7, t * 0.3)), aoNoise(rp * 1.3 + vec2f(5.2 - t * 0.4, 1.7 - t * 0.8))) - vec2f(0.5);
    let g = wv.yz + cap * 0.05 * sat(-aoFoot(v.wp.xz) / 0.08) * (AW.fx.z / 0.002);
    N = normalize(vec3f(-g.x, 1.0, -g.y));
  }
  let Vd = normalize(F.camPos.xyz - v.wp);
  let rd = -Vd;
  let nv = clamp(dot(N, Vd), 1e-3, 1.0);

  // screen-space refraction; fall back when the refracted sample lies in front of the water
  let surfD = linDepth(v.pos.z);
  let d0 = opaqueDepthAt(fc);
  let thick0 = max(linDepth(d0) - surfD, 0.0);
  let Nv = (F.view * vec4f(N, 0.0)).xyz;
  let kref = AW.scat.w * 0.05 * sat(thick0 * 3.0) * select(1.0, 0.35, isWall);
  var ruv = uv + vec2f(-Nv.x / aspect, Nv.y) * kref;
  var dr = opaqueDepthAt(clamp(ruv * F.viewport.xy, vec2f(0.0), vpMax));
  if (linDepth(dr) < surfD) { ruv = uv; dr = d0; }
  var hp = F.invViewProj * vec4f(vec2f(ruv.x * 2.0 - 1.0, 1.0 - ruv.y * 2.0), dr, 1.0);
  var fp = hp.xyz / hp.w;
  var outside = aoFoot(fp.xz) > 0.01 || fp.y < AW.origin.y - 0.005;
  if (outside) {
    ruv = uv; dr = d0;
    hp = F.invViewProj * vec4f(vec2f(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0), d0, 1.0);
    fp = hp.xyz / hp.w;
    outside = aoFoot(fp.xz) > 0.01 || fp.y < AW.origin.y - 0.005;
  }
  var bg = sampleOpaque(ruv);
  // rays that would leave through the glass never show the room: they run on into the open ocean beyond
  var lost = false;
  if (outside) {
    var rt = rd;
    if (!isWall) {
      let rf = refract(rd, N, 0.75);
      if (dot(rf, rf) > 1e-4) { rt = normalize(rf); }
    }
    let te = aoExit(v.wp, rt);
    let tf = select(1e9, aoHitFloor(v.wp, rt), rt.y < -0.02);
    var got = false;
    if (tf < te) {
      let pm = v.wp + rt * tf;
      let cp = F.viewProj * vec4f(pm, 1.0);
      let suv = vec2f(cp.x / cp.w * 0.5 + 0.5, 0.5 - cp.y / cp.w * 0.5);
      if (all(suv > vec2f(0.002)) && all(suv < vec2f(0.998)) && aoFoot(pm.xz) < -0.01) {
        let k = smoothstep(0.0, 0.3, te - tf);
        bg = sampleOpaque(suv) * k + aoFar(v.wp + rt * te, rt) * (1.0 - k);
        fp = pm;
        got = true;
      }
    }
    if (!got) {
      fp = v.wp + rt * te;
      bg = aoFar(fp, rt);
      lost = true;
    }
  }

  let L = normalize(F.sunDir.xyz);
  let Ly = max(L.y, 0.3);
  let dv = wl - fp.y;
  let sigma = aoSigma();
  let inside = !lost && aoFoot(fp.xz) < 0.0 && fp.y > AW.origin.y - 0.01;
  if (inside && dv > 0.0) {
    if (AW.fx.x > 0.0) {
      let sp = fp.xz + L.xz * dv / Ly;
      let bend = aoWave(sp, t).yz;
      let cpos = sp + bend * min(dv, 0.45) * 3.0;
      let ca = aoCaustic(cpos, t) * mix(1.0, 0.45, sat(dv * 0.4)) * smoothstep(0.0, 0.02, dv);
      let lit = shadowAt(fp, vec3f(0.0, 1.0, 0.0), fc);
      bg *= 1.0 + ca * AW.fx.x * lit * sat(L.y);
    }
    // downwelling light fades (red first) with depth below the surface
    bg *= exp(-sigma * dv * AW.fx.w);
  }

  // Beer-Lambert along the water path, plus height-dependent in-scatter
  let segL = min(min(distance(v.wp, fp), aoExit(v.wp, rd) + 0.3), 4.6);
  let T = exp(-sigma * segL);
  let shS = shadowAt(v.wp, N, fc);
  let ym = mix(v.wp.y, fp.y, 0.55);
  let scat = mix(aoScatAt(v.wp.y), aoScatAt(ym), 0.65) * (0.8 + 0.2 * shS);
  var body = bg * T + scat * (vec3f(1.0) - T);

  // light shafts: march the view ray, look up along the sun to the surface pattern
  if (AW.fx.y > 0.0) {
    let shaftL = min(segL, 4.6);
    let jit = ign(fc);
    var acc = vec3f(0.0);
    for (var i = 0; i < 20; i++) {
      let s = (f32(i) + jit) / 20.0 * shaftL;
      let q = v.wp + rd * s;
      let k = max(wl - q.y, 0.0) / Ly;
      let sp = q.xz + L.xz * k;
      let pat = aoShaft(sp, t) * sat(-aoFoot(sp) / 0.15) * smoothstep(-0.05, 0.4, q.y - AW.origin.y);
      acc += exp(-sigma * (k * 0.6 + s)) * pat;
    }
    let endOn = 1.0 - 0.85 * smoothstep(0.55, 0.95, abs(dot(rd, L)));
    body += acc * (shaftL / 20.0) * F.sunColor.rgb * AW.scat.rgb * AW.fx.y * 0.55 * endOn;
  }

  // tap pulse: a shell of lit plankton expanding through the water
  for (var i = 0; i < 4; i++) {
    let pp = AW.pulse[i];
    if (pp.w < 0.0) { continue; }
    let r = pp.w * AW.pcol.w;
    let fade = exp(-pp.w * 0.55) * smoothstep(0.0, 0.1, pp.w);
    let oc = v.wp - pp.xyz;
    let b = dot(oc, rd);
    let c = dot(oc, oc) - r * r;
    let h = b * b - c;
    if (h <= 0.0) { continue; }
    let sq = sqrt(h);
    for (var k = 0; k < 2; k++) {
      let tt = -b + select(-sq, sq, k == 1);
      if (tt > 0.0 && tt < segL) {
        let hq = v.wp + rd * tt;
        let nn = (hq - pp.xyz) / max(r, 1e-3);
        let graze = 1.0 / max(abs(dot(nn, rd)), 0.6);
        // mostly scattered sparks of lit plankton, only a faint continuous sheet
        let spark = pow(aoN3(hq * 46.0 + vec3f(pp.w * 0.6)), 8.0) * 10.0;
        let patchy = smoothstep(0.35, 0.7, aoN3(hq * 7.0 + vec3f(3.0)));
        body += AW.pcol.rgb * fade * (0.012 + spark * 0.35 * patchy) * graze * exp(-sigma * tt) * 0.5;
      }
    }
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
    let ed = -aoFoot(v.wp.xz);
    let ml = 1.0 - smoothstep(0.0, 0.014, ed);
    c = mix(c, (irradiance(vec3f(0.0, 1.0, 0.0)) * 0.55 + F.sunColor.rgb * 0.06) * vec3f(0.8, 0.92, 0.9), ml * 0.7);
  } else {
    c *= mix(vec3f(1.0), vec3f(0.85, 0.95, 0.93), 0.25);
    let ml = 1.0 - smoothstep(0.004, 0.011, wl - v.wp.y);
    c += (irradiance(N) * 0.5 + F.sunColor.rgb * 0.05 + vec3f(0.01, 0.015, 0.02)) * vec3f(0.8, 0.92, 0.9) * ml;
  }
  return vec4f(fogMix(c, v.wp), 1.0);
}
`;

// additive glow drawn after the water: spores / marine snow / glowing specks, and the drifting lanterns
const GLOW_WGSL = /* wgsl */`
struct POut {
  @builtin(position) pos: vec4f,
  @location(0) wp: vec3f,
  @location(1) q: vec2f,
  @location(2) k: vec3f,   // kind, phase, fade
};
@vertex fn vs_speck(@location(0) p: vec3f, @location(1) n: vec3f, @location(2) uv: vec2f, @location(3) col: vec3f) -> POut {
  var o: POut;
  let t = F.camPos.w;
  let kind = col.x;
  var s = p;
  let sp = AW.spk.z * select(1.0, -0.4, kind > 0.5 && AW.spk.z < 0.0);
  s.y = fract(p.y + t * sp * (0.6 + 0.8 * p.x));
  s.x = p.x + 0.015 * sin(t * 0.3 + col.z * 6.2831853);
  s.z = p.z + 0.015 * cos(t * 0.27 + col.z * 4.0);
  let center = vec3f(AW.origin.x + (s.x * 2.0 - 1.0) * AW.dims.x * 0.9,
                     mix(AW.origin.y + 0.02, AW.origin.w - 0.03, s.y),
                     AW.origin.z + (s.z * 2.0 - 1.0) * AW.dims.y * 0.9);
  let right = vec3f(F.view[0][0], F.view[1][0], F.view[2][0]);
  let up = vec3f(F.view[0][1], F.view[1][1], F.view[2][1]);
  let w = center + (right * uv.x + up * uv.y) * col.y * AW.spk.w;
  o.pos = F.viewProj * vec4f(w, 1.0);
  o.wp = center;
  o.q = uv;
  let fade = smoothstep(0.0, 0.06, s.y) * (1.0 - smoothstep(0.94, 1.0, s.y)) * step(aoFoot(center.xz), -0.02);
  o.k = vec3f(kind, col.z, fade);
  return o;
}
@fragment fn fs_speck(v: POut) -> @location(0) vec4f {
  let r2 = dot(v.q, v.q);
  if (r2 > 1.0) { discard; }
  let soft = exp(-r2 * 4.0);
  let t = F.camPos.w;
  var c = vec3f(0.0);
  if (v.k.x < 0.5) {
    c = AW.spkC.rgb * AW.spk.x;
  } else {
    let tw = 0.25 + 0.75 * pow(0.5 + 0.5 * sin(t * (0.9 + v.k.y * 1.7) + v.k.y * 40.0), 3.0);
    c = AW.spkG.rgb * tw * AW.spk.y;
  }
  return vec4f(c * soft * v.k.z * aoTrans(aoPathToEye(v.wp)), 0.0);
}

struct LOut {
  @builtin(position) pos: vec4f,
  @location(0) q: vec2f,
  @location(1) wp: vec3f,
  @location(2) @interpolate(flat) id: u32,
};
@vertex fn vs_lant(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> LOut {
  var corners = array<vec2f, 6>(vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, 1.0));
  let L = AW.lant[ii * 2u];
  let q = corners[vi];
  let right = vec3f(F.view[0][0], F.view[1][0], F.view[2][0]);
  let up = vec3f(F.view[0][1], F.view[1][1], F.view[2][1]);
  let ext = L.w * 9.0;
  let w = L.xyz + (right * q.x + up * q.y) * ext;
  var o: LOut;
  o.q = q;
  o.wp = L.xyz;
  o.id = ii;
  o.pos = F.viewProj * vec4f(w, 1.0);
  if (L.w <= 0.0) { o.pos = vec4f(2.0, 2.0, 2.0, 1.0); }
  return o;
}
@fragment fn fs_lant(v: LOut) -> @location(0) vec4f {
  let C = AW.lant[v.id * 2u + 1u];
  let t = F.camPos.w;
  let r = length(v.q);
  if (r > 1.0) { discard; }
  let fl = 0.8 + 0.2 * sin(t * 2.3 + C.w * 17.0) + 0.1 * sin(t * 5.1 + C.w * 7.0);
  let core = exp(-pow(r * 9.0, 2.0)) * 7.0;
  let halo = exp(-r * r * 14.0) * 0.5 + exp(-r * 5.0) * 0.08;
  // a few faint threads trail below the light
  var thr = 0.0;
  for (var k = 0; k < 3; k++) {
    let x0 = (f32(k) - 1.0) * 0.045 + 0.02 * sin(t * 0.9 + f32(k) * 2.0 + v.q.y * 6.0);
    thr += exp(-pow((v.q.x - x0) * 90.0, 2.0)) * smoothstep(0.02, -0.12, v.q.y) * smoothstep(-0.95, -0.4, v.q.y) * 0.5;
  }
  let c = C.rgb * (core + halo + thr) * fl;
  return vec4f(c * aoTrans(aoPathToEye(v.wp)) * (1.0 - smoothstep(0.85, 1.0, r)), 0.0);
}
`;

// opaque pass: every grown thing (sway, translucency, bioluminescence, veins, tap pulse), the fish / drifters, bubbles
const LIFE_WGSL = /* wgsl */`
struct FishI { p: vec4f, d: vec4f, c: vec4f, e: vec4f };   // pos + scale | heading + phase | colour A + species | colour B + body height
struct AOL {
  prm: vec4f,    // sway amount, tempo, surge x, surge z
  misc: vec4f,   // fish count, tail wiggle, bubble count, 0
  glw: vec4f,    // glow strength, vein strength, vein frequency, pulse strength
  pcol: vec4f,   // pulse colour (linear), shell speed
  gcol: array<vec4f, 8>,
  pulse: array<vec4f, 4>,   // centre, age (< 0 = off)
  fish: array<FishI, ${MAX_FISH}>,
  bub: array<vec4f, ${MAX_BUB}>,
};
@group(1) @binding(0) var<uniform> AL: AOL;

fn alH3(p: vec3f) -> f32 { return fract(sin(dot(p, vec3f(127.1, 311.7, 74.7))) * 43758.5453); }
fn alN3(p: vec3f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (vec3f(3.0) - 2.0 * f);
  let a = mix(mix(alH3(i), alH3(i + vec3f(1.0, 0.0, 0.0)), u.x), mix(alH3(i + vec3f(0.0, 1.0, 0.0)), alH3(i + vec3f(1.0, 1.0, 0.0)), u.x), u.y);
  let b = mix(mix(alH3(i + vec3f(0.0, 0.0, 1.0)), alH3(i + vec3f(1.0, 0.0, 1.0)), u.x), mix(alH3(i + vec3f(0.0, 1.0, 1.0)), alH3(i + vec3f(1.0, 1.0, 1.0)), u.x), u.y);
  return mix(a, b, u.z);
}
// per material: x roughness, y bump amount, z bump frequency, w self-lit fluorescence
fn alMatA(i: i32) -> vec4f {
  var m = array<vec4f, 12>(
    vec4f(0.9, 0.3, 220.0, 0.0),    // 0 ground
    vec4f(0.78, 0.55, 90.0, 0.0),   // 1 rock (veins)
    vec4f(0.38, 0.0, 1.0, 0.1),     // 2 ribbon kelp
    vec4f(0.22, 0.0, 1.0, 0.18),    // 3 pod
    vec4f(0.5, 0.0, 1.0, 0.1),      // 4 fan
    vec4f(0.5, 0.35, 260.0, 0.14),  // 5 coral-like growth
    vec4f(0.62, 0.4, 110.0, 0.02),  // 6 stalk / cap
    vec4f(0.5, 0.2, 300.0, 0.15),   // 7 gills
    vec4f(0.7, 0.4, 150.0, 0.0),    // 8 roots / threads
    vec4f(0.4, 0.0, 1.0, 0.15),     // 9 tendrils
    vec4f(0.3, 0.1, 200.0, 0.05),   // 10 shell
    vec4f(0.42, 0.25, 70.0, 0.0));  // 11 made thing (metallic)
  return m[clamp(i, 0, 11)];
}
// per material: x translucency, y clearcoat, z sway kind (0 none, 1 lean, 2 writhe, 3 ribbon), w pulse response
fn alMatB(i: i32) -> vec4f {
  var m = array<vec4f, 12>(
    vec4f(0.0, 0.0, 0.0, 0.05), vec4f(0.0, 0.05, 0.0, 0.12), vec4f(0.75, 0.3, 3.0, 0.7), vec4f(0.6, 0.6, 1.0, 0.9),
    vec4f(0.55, 0.1, 1.0, 0.6), vec4f(0.1, 0.25, 0.0, 0.5), vec4f(0.15, 0.1, 0.0, 0.25), vec4f(0.4, 0.0, 0.0, 0.9),
    vec4f(0.05, 0.0, 1.0, 0.3), vec4f(0.5, 0.2, 2.0, 1.0), vec4f(0.1, 0.6, 0.0, 0.2), vec4f(0.0, 0.4, 0.0, 0.1));
  return m[clamp(i, 0, 11)];
}
// light from the tap pulses at a point: a bright ring at the expanding shell + a fading afterglow inside it
fn alPulse(wp: vec3f) -> f32 {
  var acc = 0.0;
  for (var i = 0; i < 4; i++) {
    let pp = AL.pulse[i];
    if (pp.w < 0.0) { continue; }
    let r = pp.w * AL.pcol.w;
    let d = distance(wp, pp.xyz);
    let ring = exp(-pow((d - r) / 0.08, 2.0));
    let inner = (1.0 - smoothstep(0.0, max(r, 0.01), d)) * 0.15;
    acc += (ring + inner) * exp(-pp.w * 0.5) * smoothstep(0.0, 0.08, pp.w);
  }
  return acc * AL.glw.w;
}

struct RVOut {
  @builtin(position) pos: vec4f,
  @location(0) wp: vec3f,
  @location(1) wn: vec3f,
  @location(2) col: vec3f,
  @location(3) info: vec4f,   // material id, glow colour index, glow mask, phase
};
@vertex fn vs_life(@location(0) p: vec3f, @location(1) n: vec3f, @location(2) uv: vec2f, @location(3) col: vec3f) -> RVOut {
  let mi = i32(floor(uv.y / 8.0));
  let gi = i32(floor(uv.y)) - mi * 8;
  let ph = fract(uv.y);
  let glow = floor(uv.x) / 63.0;
  let wt = fract(uv.x);
  let kind = alMatB(mi).z;
  let t = F.camPos.w * AL.prm.y;
  let sd = vec3f(AL.prm.z, 0.0, AL.prm.w);
  let side = vec3f(-AL.prm.w, 0.0, AL.prm.z);
  let a = ph * 6.2831853;
  var w = p;
  if (kind > 0.5 && wt > 0.0) {
    let wave = sin(t * 0.8 - dot(p.xz, sd.xz) * 2.2 + a * 0.3);
    var d = vec3f(0.0);
    if (kind < 1.5) {
      d = sd * wave * wt + side * 0.25 * sin(t * 1.3 + a) * wt;
    } else if (kind < 2.5) {
      d = sd * wave * wt * 0.4 + vec3f(sin(t * 1.5 + a + wt * 30.0), 0.3 * sin(t * 1.2 + a * 1.3 + wt * 20.0), cos(t * 1.3 + a * 1.7 + wt * 26.0)) * wt * 0.55;
    } else {
      // ribbon kelp: one slow lean with the swell + a wave travelling up the strap
      d = sd * (0.7 * sin(t * 0.55 - p.y * 0.9 + a) + 0.3 * wave) * wt * 0.45
        + side * sin(t * 1.05 - p.y * 3.2 + a * 2.0) * wt * 0.12;
    }
    d *= AL.prm.x;
    w = p + d;
    w.y -= dot(d.xz, d.xz) * 1.5;
  }
  var o: RVOut;
  o.wp = w;
  o.wn = n;
  o.col = col;
  o.info = vec4f(f32(mi), f32(gi), glow, ph);
  o.pos = F.viewProj * vec4f(w, 1.0);
  return o;
}
@fragment fn fs_life(v: RVOut, @builtin(front_facing) ff: bool) -> @location(0) vec4f {
  var N = normalize(v.wn);
  if (!ff) { N = -N; }
  let mi = i32(v.info.x + 0.5);
  let gi = clamp(i32(v.info.y + 0.5), 0, 7);
  let ma = alMatA(mi);
  let mb = alMatB(mi);
  let t = F.camPos.w;
  let Vd = normalize(F.camPos.xyz - v.wp);
  var cav = 1.0;
  if (ma.y > 0.0) {
    let q = v.wp * ma.z;
    let n0 = alN3(q);
    let g = vec3f(alN3(q + vec3f(0.5, 0.0, 0.0)) - n0, alN3(q + vec3f(0.0, 0.5, 0.0)) - n0, alN3(q + vec3f(0.0, 0.0, 0.5)) - n0) * 2.0;
    N = normalize(N - (g - N * dot(g, N)) * ma.y);
    cav = 0.8 + 0.2 * smoothstep(0.2, 0.7, n0);
  }
  let L = normalize(F.sunDir.xyz);
  var s: Surf;
  s.base = v.col * cav;
  s.rough = ma.x; s.metal = select(0.0, 0.7, mi == 11); s.cc = mb.y; s.ccr = 0.3; s.spec = 0.7;
  let sh = shadowAt(v.wp, N, v.pos.xy);
  var c = shadeLit(v.wp, N, Vd, s, sh);
  c += s.base * F.sunColor.rgb * sat(dot(-N, L)) * mb.x * 0.35 * sh;                                   // thin tissue lit from behind
  c += s.base * irradiance(vec3f(0.0, 1.0, 0.0)) * mb.x * 0.3 * pow(1.0 - sat(dot(N, Vd)), 2.0);       // soft translucent rim
  c += v.col * ma.w * 0.6;                                                                             // fluorescence survives the blue
  // bioluminescence: glow mask breathes slowly, each plant on its own phase
  let gc = AL.gcol[gi].rgb;
  let breathe = 0.7 + 0.3 * sin(t * 1.1 + v.info.w * 6.2831853);
  // (on ground and rock the mask only says where veins may run)
  var e = gc * v.info.z * v.info.z * AL.glw.x * breathe * select(1.0, 0.0, mi <= 1);
  // veins on rock: thin wandering lines where two noise fields cross 0.5, slow pulses running along them
  var vein = 0.0;
  if (AL.glw.y > 0.0 && mi <= 1) {
    let q = v.wp * AL.glw.z;
    let n1 = alN3(q);
    let n2 = alN3(q * 2.3 + vec3f(7.1, 3.3, 1.9));
    let l1 = 1.0 - smoothstep(0.0, 0.018, abs(n1 - 0.5));
    let l2 = 1.0 - smoothstep(0.0, 0.013, abs(n2 - 0.5));
    let vpatch = smoothstep(0.54, 0.72, alN3(v.wp * 1.6 + vec3f(3.0, 1.0, 5.0)));
    vein = max(l1, l2 * 0.7) * vpatch * v.info.z;
    let flow = 0.35 + 0.65 * pow(0.5 + 0.5 * sin(t * 0.7 - v.wp.y * 7.0 - n1 * 9.0), 3.0);
    e += gc * vein * AL.glw.y * flow;
  }
  let pr = alPulse(v.wp);
  e += AL.pcol.rgb * pr * (mb.w + select(v.info.z * 1.2, 0.0, mi <= 1) + vein * 2.5);
  c += e;
  return vec4f(fogMix(c, v.wp), 1.0);
}

// ── fish and drifters (instanced) ──
struct FVOut {
  @builtin(position) pos: vec4f,
  @location(0) wp: vec3f,
  @location(1) wn: vec3f,
  @location(2) lp: vec3f,
  @location(3) ln: vec3f,
  @location(4) ca: vec4f,
  @location(5) cb: vec4f,
  @location(6) fl: vec2f,   // fin / ribbon flag, glow mask
};
@vertex fn vs_fish(@builtin(instance_index) ii: u32, @location(0) p: vec3f, @location(1) n: vec3f, @location(2) uv: vec2f, @location(3) col: vec3f) -> FVOut {
  let fi = AL.fish[ii];
  let sp = i32(fi.c.w + 0.5);
  let u = uv.x;
  var lp = p;
  lp.y *= fi.e.w;
  if (sp < 3) {
    let tw = AL.misc.y * u * u;
    lp.z += sin(fi.d.w - u * 4.5) * tw;
  } else {
    // drifters: the wide mantle flaps its edges, the ribbons undulate behind
    let flap = sin(fi.d.w - abs(p.z) * 7.0) * abs(p.z) * 0.3;
    let wave = sin(fi.d.w * 0.8 - u * 4.0) * 0.07 * sat(u - 0.5);
    lp.y += flap + wave;
    lp.z += sin(fi.d.w * 0.6 - u * 2.5) * 0.04 * sat(u - 0.6) * sign(p.z);
  }
  let f = normalize(fi.d.xyz);
  var sdv = cross(f, vec3f(0.0, 1.0, 0.0));
  sdv = select(vec3f(1.0, 0.0, 0.0), normalize(sdv), dot(sdv, sdv) > 1e-6);
  let up = cross(sdv, f);
  let w = fi.p.xyz + (f * lp.x + up * lp.y + sdv * lp.z) * fi.p.w;
  var o: FVOut;
  o.wp = w;
  let ln = normalize(vec3f(n.x * fi.e.w, n.y, n.z * fi.e.w));
  o.wn = f * ln.x + up * ln.y + sdv * ln.z;
  o.lp = p;
  o.ln = n;
  o.ca = fi.c;
  o.cb = fi.e;
  o.fl = col.xy;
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
  var em = vec3f(0.0);
  var rough = 0.32;
  var cc = 0.6;
  let t = F.camPos.w;
  if (sp == 0) {          // kite-fish: bright front, warm rear, a row of photophores along the flank
    base = mix(A, B, smoothstep(0.3, 0.75, u));
    base = mix(base, base * 0.35, smoothstep(0.08, 0.16, y) * 0.6);
    let cu = fract(u * 9.0) - 0.5;
    let dots = (1.0 - smoothstep(0.18, 0.3, length(vec2f(cu, (y + 0.03) * 7.0)))) * step(0.15, u) * step(u, 0.65) * side;
    em = B * dots * 1.4;
    if (v.fl.x > 0.5) { base = mix(A, vec3f(1.0), 0.35); em += B * v.fl.y * 2.0; }
  } else if (sp == 1) {   // bulb-fish: spotted puff, pale belly, glowing eye bulbs
    let q = v.lp * 26.0;
    let cell = floor(q);
    let fq = fract(q) - vec3f(0.5);
    let spot = 1.0 - smoothstep(0.22, 0.32, length(fq));
    base = mix(A, B * 0.6 + A * 0.4, spot * step(0.4, alH3(cell)));
    base = mix(base, vec3f(1.0, 0.94, 0.86), smoothstep(0.0, -0.18, y) * 0.6);
    em = B * v.fl.y * 3.0;
    if (v.fl.x > 0.5) { base = A * 0.8; }
  } else if (sp == 2) {   // tri-fin dart: dark back, a neon stripe along the flank, pale belly
    base = mix(A * 0.45, mix(A, vec3f(0.9), 0.5), smoothstep(0.03, -0.05, y));
    let stripe = (1.0 - smoothstep(0.006, 0.014, abs(y - 0.004))) * smoothstep(0.08, 0.15, u) * (1.0 - smoothstep(0.65, 0.75, u));
    em = B * (stripe * 1.6 + v.fl.y * 1.2);
    if (v.fl.x > 0.5) { base = mix(A, B, 0.4); em += B * v.fl.y; }
  } else if (sp == 3) {   // veil drifter (mid): pale translucent mantle, glowing rim and ribbon beads
    base = A * 0.8;
    rough = 0.25; cc = 0.4;
    em = B * v.fl.y * 1.6 * (0.6 + 0.4 * sin(t * 1.6 + u * 8.0));
  } else {                // abyss drifter (deep): almost black, only its lights read
    base = A;
    rough = 0.5; cc = 0.1;
    em = B * v.fl.y * 3.0 * (0.5 + 0.5 * sin(t * 1.2 - u * 10.0));
  }
  let eye = (1.0 - smoothstep(0.014, 0.024, length(vec2f(x - 0.36, y - 0.025)))) * smoothstep(0.4, 0.7, abs(v.ln.z)) * select(1.0, 0.0, sp >= 3);
  base = mix(base, vec3f(0.01), eye);
  var s: Surf;
  s.base = base;
  s.rough = rough; s.metal = 0.0; s.cc = cc; s.ccr = 0.12; s.spec = 1.0;
  if (v.fl.x > 0.5 && sp < 3) { s.cc = 0.0; s.rough = 0.5; }
  let sh = shadowAt(v.wp, N, v.pos.xy);
  var c = shadeLit(v.wp, N, Vd, s, sh);
  c += s.base * 0.1;
  if (sp >= 3) {
    c += base * irradiance(vec3f(0.0, 1.0, 0.0)) * 0.4 * pow(1.0 - sat(abs(dot(N, Vd))), 2.0);
  }
  c += em * AL.glw.x * 0.5;
  c += AL.pcol.rgb * alPulse(v.wp) * (0.3 + v.fl.y * 1.5);
  return vec4f(fogMix(c, v.wp), 1.0);
}

// ── bubbles: camera-facing discs, premultiplied alpha ──
struct BVOut {
  @builtin(position) pos: vec4f,
  @location(0) q: vec2f,
};
@vertex fn vs_bub(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> BVOut {
  var corners = array<vec2f, 6>(vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, 1.0));
  let b = AL.bub[ii];
  let q = corners[vi];
  let right = vec3f(F.view[0][0], F.view[1][0], F.view[2][0]);
  let up = vec3f(F.view[0][1], F.view[1][1], F.view[2][1]);
  let w = b.xyz + (right * q.x + up * q.y) * b.w;
  var o: BVOut;
  o.q = q;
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

// ───────────────────────────── createAlienOcean ─────────────────────────────
/**
 * Build the alien ocean diorama into `scene`.
 * opts: kind ('shallow' | 'mid' | 'deep'), seed (23), floor (true; the unseen room floor), environment (true),
 *       autoUpdate (true), capturePointer (false), fish (school size scale, 1), glow (1, bioluminescence scale),
 *       creaturePhase (deep: seconds to fast-forward the giant's passage), creatureDepth (deep: distance behind the cube, 7.5)
 * Returns { update(t, dt), onPointer(event, viewport) -> bool, dispose(), items, lights, ready, dims, kind, stats, fish, bubbles, creature }.
 */
export function createAlienOcean(engine, scene, opts = {}) {
  const kind = KINDS[opts.kind] ? opts.kind : 'shallow';
  const K = KINDS[kind];
  const D = ALIEN_OCEAN_DIMS, base = D.base, wl = base + D.level, midY = base + D.level / 2;
  const seed = opts.seed ?? 23;
  const items = [], lights = [];
  const add = (m, mat, tr) => { const it = scene.add(m, mat, tr); items.push(it); return it; };
  const addLight = (o) => {
    if (scene.lights.length >= 8) { console.warn('[alien-ocean] light limit reached'); return null; }
    const l = scene.addLight(o); lights.push(l); return l;
  };
  const glowK = opts.glow ?? 1;

  if (opts.environment !== false) scene.setEnvironment(K.env);
  if (opts.floor !== false) add(E.plane({ width: 240, depth: 240 }), { color: K.floorPlane, roughness: 0.92, castShadow: false });

  // ── static geometry ──
  const B = kind === 'shallow' ? buildShallow(seed) : kind === 'mid' ? buildMid(seed) : buildDeep(seed);
  for (const e of B.engine) add(e.mesh, e.mat, { position: [0, base, 0] });
  const lifeMesh = B.life.build(base);
  const fishMeshes = [buildKiteFish(), buildBulbFish(), buildDartFish(), buildDrifter(), null];
  fishMeshes[4] = fishMeshes[3];
  const wat = buildWater();
  const sk = K.specks;
  const speckMesh = buildSpecks(seed + 77, sk.nDull, sk.nGlow);
  const ground = (x, z) => { const g = B.groundAt(x, z); return g < -0.5 ? -1 : base + g; };
  const obstacles = B.obstacles.map(([x, y, z, r]) => [x, y + base, z, r]);
  const vcount = (m) => m.positions.length / 3;
  const stats = {
    vertices: B.engine.reduce((s, e) => s + vcount(e.mesh), 0) + vcount(lifeMesh) + vcount(wat) + vcount(speckMesh) + fishMeshes.slice(0, 4).reduce((s, m) => s + vcount(m), 0),
    life: vcount(lifeMesh), terrain: B.engine.reduce((s, e) => s + vcount(e.mesh), 0), water: vcount(wat), specks: vcount(speckMesh),
  };

  // ── lights: the variant's static glows, the drifting lanterns, one light riding the tap pulse ──
  for (const L of B.lights) { const l = addLight({ ...L, intensity: L.intensity * glowK }); if (l) l._base = L.intensity * glowK; }
  const lanterns = (B.lanterns || []).slice(0, MAX_LANT).map((L, i) => ({ ...L, home: [L.home[0], L.home[1] + base, L.home[2]], p: [L.home[0], L.home[1] + base, L.home[2]], ph: i * 1.37 + 0.2,
    col: lin(L.col), light: L.light ? addLight({ type: 'point', position: [L.home[0], L.home[1] + base, L.home[2]], color: L.col, intensity: 0.9 * glowK, radius: 0.8, size: 0.04, haze: 0.5, hazeRadius: 0.22 }) : null }));
  const pulseLight = K.pulse > 0 ? addLight({ type: 'point', position: [0, midY, 0], color: K.pulseCol, intensity: 0, radius: 1.2, size: 0.06, haze: 0.8, hazeRadius: 0.45 }) : null;

  // ── fish / drifters ──
  const rng = E.makeNoise(seed + 13).rand, wn = E.makeNoise(seed + 19);
  const fishScale = opts.fish ?? 1;
  const hwB = D.slab.width / 2 - 0.26, hdB = D.slab.depth / 2 - 0.26, rB = D.slab.radius;
  const yHi = wl - 0.14, yLo = base + 0.12;
  const fish = [];
  for (const cfg of B.fish) {
    const nn = cfg.kind === 'school' ? Math.round(cfg.n * fishScale) : cfg.n;
    for (let i = 0; i < nn && fish.length < MAX_FISH; i++) {
      const a = rng() * Math.PI * 2, h = cfg.home;
      const p = cfg.kind === 'school' ? [h[0] + (rng() - 0.5) * 0.3, base + h[1] + (rng() - 0.5) * 0.2, h[2] + (rng() - 0.5) * 0.3]
        : [(rng() - 0.5) * 1.3, base + h[1] + (rng() - 0.5) * 0.6, (rng() - 0.5) * 1.3];
      fish.push({ ...cfg, ca: lin(cfg.ca), cb: lin(cfg.cb), p, v: [Math.cos(a) * 0.1, 0, Math.sin(a) * 0.1], h: [Math.cos(a), 0, Math.sin(a)], ph: rng() * 6.28,
        s: cfg.size * (0.85 + 0.3 * rng()), tone: 0.88 + 0.24 * rng(), goal: p.slice(), goalT: 0 });
    }
  }
  // draw ranges: fish sorted by mesh (species 0..2 own meshes, 3 and 4 share the drifter)
  fish.sort((a, b) => a.species - b.species);
  let threat = null;
  const groundLo = (x, z) => { const g = ground(x, z); return g < 0 ? yLo : Math.max(yLo, g + 0.08); };
  const steerSoft = (f, acc) => {
    const p = f.p;
    const sd = rrSdf(p[0], p[2], hwB, hdB, rB);
    if (sd > -0.15) { const k = (sd + 0.15) / 0.15 * 1.8, l = Math.hypot(p[0], p[2]) || 1; acc[0] -= p[0] / l * k; acc[2] -= p[2] / l * k; }
    const lo = groundLo(p[0], p[2]);
    if (p[1] < lo + 0.08) acc[1] += (lo + 0.08 - p[1]) * 16;
    if (p[1] > yHi - 0.06) acc[1] -= (p[1] - yHi + 0.06) * 16;
    const pad = f.kind === 'drift' ? 0.16 : 0.06;
    for (const o of obstacles) {
      const dx = p[0] - o[0], dy = p[1] - o[1], dz = p[2] - o[2], d = Math.hypot(dx, dy, dz) || 1, m = o[3] + pad;
      if (d < m) { const k = (m - d) * 12 / d; acc[0] += dx * k; acc[1] += dy * k * 0.6; acc[2] += dz * k; }
    }
  };
  const fleeOf = (f, t) => {
    if (!threat) return 0;
    const age = t - threat.t0;
    if (age > 3) { threat = null; return 0; }
    const q = V.sub(f.p, threat.o), along = Math.max(0, V.dot(q, threat.d)), c = V.add(threat.o, V.scale(threat.d, along));
    const dx = f.p[0] - c[0], dy = f.p[1] - c[1], dz = f.p[2] - c[2], d = Math.hypot(dx, dy, dz) || 1e-3, R = 0.65;
    if (d > R) return 0;
    const k = (1 - d / R) * Math.exp(-age * 1.2) * 9;
    f.a[0] += dx / d * k; f.a[1] += dy / d * k * 0.5; f.a[2] += dz / d * k;
    return Math.exp(-age * 1.2) * (1 - d / R);
  };
  const stepFish = (t, dt) => {
    const R2 = 0.4 * 0.4, SEP = 0.11;
    const goals = [
      [Math.cos(t * 0.1) * 0.42, base + 1.25 + 0.3 * Math.sin(t * 0.07 + 1.0), Math.sin(t * 0.1) * 0.36],
      [-0.25 + 0.3 * Math.sin(t * 0.13), base + 0.9 + 0.2 * Math.sin(t * 0.09), 0.1 + 0.3 * Math.cos(t * 0.11)],
    ];
    if (kind === 'mid') { goals[0] = [0.35 * Math.cos(t * 0.08), base + 1.35 + 0.15 * Math.sin(t * 0.1), 0.35 * Math.sin(t * 0.08)]; }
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
        const goal = goals[f.group] || goals[0];
        for (let c = 0; c < 3; c++) acc[c] += sep[c] * 2.2 + (goal[c] - p[c]) * 0.22;
        acc[0] += 0.06 * wn.simplex3(i * 7.1, t * 0.35, 0); acc[2] += 0.06 * wn.simplex3(i * 7.1, t * 0.35, 5); acc[1] += 0.02 * wn.simplex3(i * 7.1, t * 0.3, 9);
      } else {
        if (t > f.goalT || Math.hypot(f.goal[0] - p[0], f.goal[2] - p[2]) < 0.1) {
          const gx = (rng() * 2 - 1) * 0.7, gz = (rng() * 2 - 1) * 0.7;
          const lo = groundLo(gx, gz) + 0.15;
          f.goal = [gx, Math.min(yHi - 0.2, Math.max(lo, base + f.home[1] + (rng() - 0.5) * 0.7)), gz]; f.goalT = t + 8 + rng() * 8;
        }
        const k = f.kind === 'drift' ? 0.12 : 0.35;
        for (let c = 0; c < 3; c++) acc[c] += (f.goal[c] - p[c]) * k;
        acc[0] += 0.03 * wn.simplex3(i * 3.3, t * 0.2, 1); acc[2] += 0.03 * wn.simplex3(i * 3.3, t * 0.2, 4);
      }
      steerSoft(f, acc);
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
      const sd = rrSdf(p[0], p[2], hwB + 0.12, hdB + 0.12, rB);
      if (sd > 0) { const l = Math.hypot(p[0], p[2]) || 1; p[0] -= p[0] / l * sd; p[2] -= p[2] / l * sd; }
      p[1] = Math.max(groundLo(p[0], p[2]) - 0.03, Math.min(yHi, p[1]));
      const k = 1 - Math.exp(-dt * (f.kind === 'drift' ? 1.5 : 6)), hv = V.norm([v[0], v[1] * (f.kind === 'drift' ? 0.3 : 1), v[2]]);
      f.h = V.norm([f.h[0] + (hv[0] - f.h[0]) * k, f.h[1] + (hv[1] - f.h[1]) * k, f.h[2] + (hv[2] - f.h[2]) * k]);
      f.ph += dt * (f.kind === 'drift' ? 1.6 + sp * 8 : 7 + sp * 45);
    }
  };

  // ── bubbles ──
  const bubbles = [];
  const vents = B.vents.map((p, k) => ({ p: [p[0], p[1] + base, p[2]], next: 0, gap: 0.8 + 0.5 * k }));
  const emit = (p, n, spread, rMin, rMax) => {
    for (let i = 0; i < n; i++) {
      if (bubbles.length >= MAX_BUB) bubbles.shift();
      bubbles.push({ p: [p[0] + (rng() - 0.5) * spread, p[1] + rng() * spread * 0.5, p[2] + (rng() - 0.5) * spread], r: rMin + (rMax - rMin) * rng() ** 2, ph: rng() * 6.28, vy: 0 });
    }
  };
  const stepBubbles = (t, dt) => {
    for (const v of vents) if (t > v.next) { emit(v.p, 1, 0.02, 0.005, 0.012); v.next = t + v.gap * (0.6 + 0.8 * rng()); }
    for (let i = bubbles.length - 1; i >= 0; i--) {
      const b = bubbles[i], term = 0.18 + b.r * 18;
      b.vy += (term - b.vy) * Math.min(1, dt * 3);
      b.p[1] += b.vy * dt;
      b.p[0] += Math.sin(t * 5 + b.ph) * b.r * 12 * dt;
      b.p[2] += Math.cos(t * 4.3 + b.ph) * b.r * 12 * dt;
      if (b.p[1] > wl - 0.02 - b.r) bubbles.splice(i, 1);
    }
  };

  // ── tap pulses (mid / deep) ──
  const pulses = [];   // { p, t0 }
  const PULSE_LIFE = 6.5, PULSE_SPEED = 0.5;

  // ── the giant (deep): a follow-the-leader body in a camera-relative frame (x right, y up, z away behind the cube) ──
  const creature = kind === 'deep' ? makeCreature(opts) : null;
  function makeCreature(o) {
    const N = 13, SPC = 0.9, STEP = 0.05;
    const z0 = o.creatureDepth ?? 7.5, y0 = o.creatureY ?? -1.0;
    const c = { N, SPC, z0, y0, h: [o.creatureX ?? -3.4, y0, z0], dir: [1, 0, 0], speed: 0.3, side: 1, trail: [], att: null, look: 0 };
    for (let i = 0; i <= Math.ceil(N * SPC / STEP) + 6; i++) c.trail.push([c.h[0] - i * STEP, c.h[1], c.h[2]]);
    return c;
  }
  const stepCreature = (t, dt) => {
    const c = creature, STEP = 0.05;
    let tgt, sp = 0.3, turn = 0.3;
    if (c.att && t - c.att.t0 < 12) {
      // a light in the dark: it slows, turns and drifts toward it, then thinks better of coming closer
      const toward = V.norm([-c.h[0] * 0.6, c.att.y - c.h[1], 3.0 - c.h[2]]);
      tgt = c.h[2] < 5.2 ? V.norm([c.side, 0, 0.4]) : toward;
      sp = 0.24; turn = 0.42;
      c.look = Math.min(1, c.look + dt * 0.5);
    } else {
      if (c.att) c.att = null;
      if (c.h[0] > 13) c.side = -1;
      if (c.h[0] < -13) c.side = 1;
      tgt = V.norm([c.side, 0.05 * Math.sin(t * 0.05), (c.z0 - c.h[2]) * 0.2 + (c.y0 - c.h[1]) * 0]);
      tgt = V.norm([tgt[0], tgt[1] + (c.y0 - c.h[1]) * 0.15, tgt[2]]);
      c.look = Math.max(0, c.look - dt * 0.15);
    }
    c.speed += (sp - c.speed) * Math.min(1, dt * 0.5);
    const k = Math.min(1, dt * turn);
    c.dir = V.norm(V.add(c.dir, V.scale(V.sub(tgt, c.dir), k)));
    const nh = V.add(c.h, V.scale(c.dir, c.speed * dt));
    // keep trail samples STEP apart (interpolated when a frame moves the head further)
    let last = c.trail[0];
    let dist = V.len(V.sub(nh, last));
    while (dist >= STEP) {
      last = V.add(last, V.scale(V.norm(V.sub(nh, last)), STEP));
      c.trail.unshift(last);
      dist -= STEP;
    }
    c.h = nh;
    const maxLen = Math.ceil(c.N * c.SPC / STEP) + 8;
    if (c.trail.length > maxLen) c.trail.length = maxLen;
  };
  const creatureShapes = (t) => {
    const c = creature, caps = [], marks = [];
    const pts = [];
    for (let i = 0; i <= c.N; i++) {
      const idx = Math.min(c.trail.length - 1, Math.round(i * c.SPC / 0.05));
      const q = i === 0 ? c.h : c.trail[idx];
      // a slow swimming wave runs down the body
      const w = Math.sin(t * 0.5 - i * 0.55) * 0.36 * (0.25 + i / c.N);
      pts.push([q[0], q[1] + w, q[2] + w * 0.5]);
    }
    const rad = (i) => i === 0 ? 0.55 : i <= 2 ? 0.74 + 0.04 * i : 0.82 * (1 - (i - 2) / (c.N - 2)) ** 1.25 + 0.05;
    const head = pts[0], fwd = V.norm(V.sub(pts[0], pts[1]));
    caps.push([V.add(head, V.scale(fwd, 0.7)), 0.3], [head, rad(0)]);
    for (let i = 0; i < c.N; i++) caps.push([pts[i], rad(i)], [pts[i + 1], rad(i + 1)]);
    const sideOf = (i) => { const tg = V.norm(V.sub(pts[Math.max(0, i - 1)], pts[Math.min(c.N, i + 1)])); const s = V.norm(V.cross([0, 1, 0], tg)); return { tg, s }; };
    // two pairs of long fins swept back and down (they read in silhouette), a ridge of spines, two whips off the tail
    for (const [i, len, wdt] of [[3, 2.4, 0.13], [7, 1.4, 0.08]]) {
      const { tg, s } = sideOf(i);
      for (const sg of [1, -1]) {
        const root = V.add(pts[i], V.add(V.scale(s, sg * rad(i) * 0.6), [0, -rad(i) * 0.35, 0]));
        const flap = 0.3 * Math.sin(t * 0.4 + i + sg);
        const tip = V.add(V.add(root, V.scale(tg, -len * 0.75)), V.add(V.scale(s, sg * len * 0.35), [0, -len * (sg > 0 ? 0.5 : 0.38) + flap, 0]));
        caps.push([root, wdt], [tip, 0.022]);
        if (i === 3) marks.push([tip, 0.07, mul3(lin('#8FE8FF'), 0.6)]);
      }
    }
    for (const i of [2, 4, 6]) {
      const { tg } = sideOf(i), root = V.add(pts[i], [0, rad(i) * 0.75, 0]);
      caps.push([root, 0.09], [V.add(root, V.add(V.scale(tg, -0.45), [0, 0.32 + 0.08 * (6 - i) / 4, 0])), 0.02]);
    }
    const tail = pts[c.N], ttg = sideOf(c.N);
    for (const sg of [1, -1]) caps.push([tail, 0.07], [V.add(V.add(tail, V.scale(ttg.tg, -3.2)), V.add(V.scale(ttg.s, sg * 0.7), [0, 0.4 * Math.sin(t * 0.5 + sg), 0])), 0.012]);
    // faint lights: a pale row along each flank, small eyes that brighten when it is looking
    for (let i = 2; i <= 10; i += 2) {
      const { s } = sideOf(i);
      for (const sg of [1, -1]) marks.push([V.add(pts[i], V.add(V.scale(s, sg * rad(i) * 0.86), [0, -rad(i) * 0.25, 0])), 0.075, mul3(lin('#6FD8FF'), 0.7 + 0.4 * Math.sin(t * 0.8 - i * 0.5))]);
    }
    const hs = sideOf(0).s, eyeK = 0.5 + 2.5 * c.look;
    for (const sg of [1, -1]) marks.push([V.add(V.add(head, V.scale(fwd, 0.35)), V.add(V.scale(hs, sg * 0.3), [0, 0.08, 0])), 0.05, mul3(lin('#CFFFF0'), eyeK)]);
    return { caps, marks };
  };
  // distant glows in deep: they pulse now and then, somewhere far below / beside
  const deepGlows = [
    { p: [-2.4, -3.9, 20], r: 2.8, col: lin('#1E6A9A'), per: 0, base: 0.22 },
    { p: [2.8, -3.5, 22], r: 2.6, col: lin('#1E5A9A'), per: 0, base: 0.16 },
    { p: [3.2, -2.0, 19], r: 1.6, col: lin('#8A5CFF'), per: 17, off: 9 },
    { p: [0.8, -6.0, 16], r: 1.0, col: lin('#56FF9A'), per: 23, off: 15 },
  ];

  // ── GPU resources ──
  const dev = engine.device;
  const S = GPUShaderStage;
  const tData = new Float32Array(T_FLOATS);
  const tBuf = dev.createBuffer({ label: 'alien-ocean-water', size: tData.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const lFloats = 16 + 32 + 16 + MAX_FISH * 16 + MAX_BUB * 4;
  const lData = new Float32Array(lFloats);
  const lBuf = dev.createBuffer({ label: 'alien-ocean-life', size: lFloats * 4, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const W = K.water, FAR = K.far;
  const OFF = { caps: 64, marks: 64 + MAX_CAPS * 8, glows: 64 + MAX_CAPS * 8 + MAX_MARKS * 8 };
  OFF.pulse = OFF.glows + 32; OFF.lant = OFF.pulse + 16;
  const writeT = (t) => {
    const d = tData;
    d.fill(0);
    const deepC = lin(W.deep), st = lin(W.scatTop), sl = lin(W.scatLow), hi = lin(FAR.hi), lo = lin(FAR.lo), bodyC = lin(FAR.body), pc = lin(K.pulseCol);
    d.set([D.slab.width / 2, D.slab.depth / 2, D.slab.radius, 0, 0, base, 0, wl], 0);
    d.set([...deepC, W.absorption, ...st, W.refraction, ...sl, 0, W.caustics, W.shafts, W.waves, W.depthDarken], 8);
    const fl = K.floor, fdir = B.shape.nE ? [B.shape.nE[0], B.shape.nE[2]] : [1, 0];
    d.set([fl[0], fl[1], fl[2], fl[3], fdir[0], fdir[1], 0, 0, ...hi, FAR.sigma, ...lo, FAR.mode], 24);
    // silhouettes, marks, glows
    let caps = B.far.caps, marks = B.far.marks, glows = B.far.glows;
    if (creature) {
      const cs = creatureShapes(t);
      caps = cs.caps; marks = cs.marks;
      glows = deepGlows.map((g) => {
        if (!g.per) return { p: g.p, r: g.r, col: mul3(g.col, g.base * (0.85 + 0.15 * Math.sin(t * 0.13))) };
        const u = ((t + g.off) % g.per) / g.per, flare = u < 0.25 ? Math.sin(u / 0.25 * Math.PI) ** 2 : 0;
        return { p: g.p, r: g.r * (1 + 0.3 * flare), col: mul3(g.col, 0.01 + 0.3 * flare) };
      });
    }
    const nc = Math.min(MAX_CAPS, caps.length >> 1), nm = Math.min(MAX_MARKS, marks.length), ng = Math.min(4, glows.length);
    d.set([...bodyC, nc, nm, ng, lanterns.length, FAR.bottom, ...pc, PULSE_SPEED], 40);
    d.set([sk.dull, sk.glow * glowK, sk.drift, sk.size, ...lin(sk.dullCol), 0, ...lin(sk.glowCol), 0], 52);
    for (let i = 0; i < nc * 2; i++) d.set([...caps[i][0], caps[i][1]], OFF.caps + i * 4);
    for (let i = 0; i < nm; i++) d.set([...marks[i][0], marks[i][1], ...marks[i][2], 0], OFF.marks + i * 8);
    for (let i = 0; i < ng; i++) d.set([...glows[i].p, glows[i].r, ...glows[i].col, 0], OFF.glows + i * 8);
    for (let i = 0; i < 4; i++) { const p = pulses[i]; d.set(p ? [...p.p, Math.max(0, t - p.t0)] : [0, 0, 0, -1], OFF.pulse + i * 4); }
    lanterns.forEach((L, i) => d.set([...L.p, L.size, ...mul3(L.col, glowK), L.ph], OFF.lant + i * 8));
    dev.queue.writeBuffer(tBuf, 0, d);
  };
  const SURGE = V.norm([0.62, 0, 0.78]);
  const gcols = K.glowCols.map(lin);
  const writeL = (t) => {
    const d = lData;
    d.fill(0);
    d.set([K.sway, 1.0, SURGE[0], SURGE[2], fish.length, 0.07, bubbles.length, 0, K.glow * glowK, K.vein * glowK, K.veinFreq, K.pulse, ...lin(K.pulseCol), PULSE_SPEED], 0);
    gcols.forEach((c, i) => d.set([...c, 0], 16 + i * 4));
    for (let i = 0; i < 4; i++) { const p = pulses[i]; d.set(p ? [...p.p, Math.max(0, t - p.t0)] : [0, 0, 0, -1], 48 + i * 4); }
    fish.forEach((f, i) => {
      const o = 64 + i * 16;
      d.set([f.p[0], f.p[1], f.p[2], f.s, f.h[0], f.h[1], f.h[2], f.ph, f.ca[0] * f.tone, f.ca[1] * f.tone, f.ca[2] * f.tone, f.species, f.cb[0], f.cb[1], f.cb[2], f.hgt], o);
    });
    const bo = 64 + MAX_FISH * 16;
    bubbles.forEach((b, i) => d.set([b.p[0], b.p[1], b.p[2], b.r], bo + i * 4));
    dev.queue.writeBuffer(lBuf, 0, d);
  };
  writeT(0); writeL(0);

  const tLayoutBG = dev.createBindGroupLayout({ label: 'alien-ocean-water', entries: [{ binding: 0, visibility: S.VERTEX | S.FRAGMENT, buffer: { type: 'uniform' } }] });
  const lLayoutBG = dev.createBindGroupLayout({ label: 'alien-ocean-life', entries: [{ binding: 0, visibility: S.VERTEX | S.FRAGMENT, buffer: { type: 'uniform' } }] });
  const tBG = dev.createBindGroup({ layout: tLayoutBG, entries: [{ binding: 0, resource: { buffer: tBuf } }] });
  const lBG = dev.createBindGroup({ layout: lLayoutBG, entries: [{ binding: 0, resource: { buffer: lBuf } }] });

  let pipes = null, disposed = false;
  const report = (m) => { E.gpuErrors.push('alien-ocean: ' + m); console.error('[alien-ocean] ' + m); };
  const compile = async (label, code) => {
    const mod = dev.createShaderModule({ label, code });
    const info = await mod.getCompilationInfo();
    let bad = false;
    for (const m of info.messages) { const s = `${label} wgsl ${m.type} L${m.lineNum}:${m.linePos} ${m.message}`; if (m.type === 'error') { bad = true; report(s); } else console.warn('[alien-ocean] ' + s); }
    return bad ? null : mod;
  };
  const ready = (async () => {
    const [mW, mG, mL] = await Promise.all([
      compile('alien-ocean-water', E.WGSL.frame + E.WGSL.trans + COMMON_WGSL + WATER_WGSL),
      compile('alien-ocean-glow', E.WGSL.frame + E.WGSL.trans + COMMON_WGSL + GLOW_WGSL),
      compile('alien-ocean-life', E.WGSL.frame + LIFE_WGSL),
    ]);
    if (!mW || !mG || !mL) return false;
    const color = engine.formats.color, ms = { count: engine.formats.sampleCount }, depth = engine.formats.depth;
    const vbuf = [E.VERTEX_LAYOUT];
    const tPL = dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.frame, tLayoutBG, engine.layouts.trans] });
    const lPL = dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.frame, lLayoutBG] });
    const premul = { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' }, alpha: { srcFactor: 'zero', dstFactor: 'one', operation: 'add' } };
    const additive = { color: { srcFactor: 'one', dstFactor: 'one', operation: 'add' }, alpha: { srcFactor: 'zero', dstFactor: 'one', operation: 'add' } };
    const roDepth = { format: depth, depthWriteEnabled: false, depthCompare: 'less' };
    const wrDepth = { format: depth, depthWriteEnabled: true, depthCompare: 'less' };
    const mk = (label, layout, mod, entry, { noBuf = false, blend = null, dep = wrDepth, cull = 'none' } = {}) => dev.createRenderPipelineAsync({ label, layout,
      vertex: { module: mod, entryPoint: 'vs_' + entry, buffers: noBuf ? [] : vbuf },
      fragment: { module: mod, entryPoint: 'fs_' + entry, targets: [{ format: color, ...(blend ? { blend } : {}) }] },
      primitive: { cullMode: cull }, depthStencil: dep, multisample: ms });
    dev.pushErrorScope('validation');
    let out = null;
    try {
      const [water, speck, lant, lifeP, fishP, bub] = await Promise.all([
        mk('alien-ocean-water', tPL, mW, 'water', { dep: roDepth, cull: 'back' }),
        mk('alien-ocean-speck', tPL, mG, 'speck', { dep: roDepth, blend: additive }),
        mk('alien-ocean-lant', tPL, mG, 'lant', { dep: roDepth, blend: additive, noBuf: true }),
        mk('alien-ocean-life', lPL, mL, 'life'),
        mk('alien-ocean-fish', lPL, mL, 'fish'),
        mk('alien-ocean-bubbles', lPL, mL, 'bub', { noBuf: true, blend: premul, dep: roDepth }),
      ]);
      out = { water, speck, lant, life: lifeP, fish: fishP, bub };
    } catch (e) { report('pipeline ' + (e.message || e)); }
    const err = await dev.popErrorScope();
    if (err) { report('pipeline ' + err.message); return false; }
    if (!out || disposed) return false;
    pipes = out; scene.changed();
    return true;
  })();

  const draw = (p, mesh, inst = 1, first = 0) => { const g = engine.upload(mesh); p.setVertexBuffer(0, g.vb); p.setIndexBuffer(g.ib, 'uint32'); p.drawIndexed(g.count, inst, 0, 0, first); };
  const prevOpaque = scene.onOpaque;
  const onOpaque = (ctx) => {
    if (prevOpaque) prevOpaque(ctx);
    if (!pipes || disposed) return;
    const p = ctx.pass;
    p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, lBG);
    p.setPipeline(pipes.life);
    if (lifeMesh.indices.length) draw(p, lifeMesh);
    if (fish.length) {
      p.setPipeline(pipes.fish);
      let i = 0;
      while (i < fish.length) {
        const sp = fish[i].species; let j = i;
        while (j < fish.length && fish[j].species === sp) j++;
        draw(p, fishMeshes[Math.min(4, sp)], j - i, i);
        i = j;
      }
    }
    if (bubbles.length) { p.setPipeline(pipes.bub); p.draw(6, bubbles.length); }
  };
  const prevTrans = scene.onTransparent;
  const onTransparent = (ctx) => {
    if (prevTrans) prevTrans(ctx);
    if (!pipes || disposed) return;
    const p = ctx.pass;
    p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, tBG); p.setBindGroup(2, ctx.bindGroups.trans);
    p.setPipeline(pipes.water); draw(p, wat);
    p.setPipeline(pipes.speck); draw(p, speckMesh);
    if (lanterns.length) { p.setPipeline(pipes.lant); p.draw(6, lanterns.length); }
  };
  scene.onOpaque = onOpaque;
  scene.onTransparent = onTransparent;

  // ── per-frame ──
  let lastT = null, simT = opts.creaturePhase ?? 0;
  if (creature && simT > 0) { let s = 0; while (s < simT) { stepCreature(s, 0.25); s += 0.25; } }
  const update = (t, dt) => {
    if (disposed || t === lastT) return;
    if (dt == null) dt = lastT == null ? 1 / 60 : t - lastT;
    lastT = t;
    let rem = Math.min(Math.max(dt, 0), 0.25);
    while (rem > 1e-6) {
      const h = Math.min(rem, 1 / 30);
      simT += h;
      if (fish.length) stepFish(simT, h);
      stepBubbles(simT, h);
      if (creature) stepCreature(simT, h);
      rem -= h;
    }
    // drop finished pulses, drive the pulse light
    for (let i = pulses.length - 1; i >= 0; i--) if (simT - pulses[i].t0 > PULSE_LIFE) pulses.splice(i, 1);
    if (pulseLight) {
      const p = pulses[pulses.length - 1];
      if (p) {
        const age = simT - p.t0;
        pulseLight.position = p.p.slice();
        pulseLight.intensity = 2.2 * K.pulse * Math.exp(-age * 0.7) * sm(0, 0.1, age);
        pulseLight.radius = Math.min(2.2, 0.5 + age * PULSE_SPEED * 1.3);
      } else pulseLight.intensity = 0;
    }
    // drifting lanterns wander on slow loops, their lights follow
    lanterns.forEach((L, i) => {
      const ph = L.ph;
      L.p = [L.home[0] + 0.14 * Math.sin(simT * 0.06 + ph) + 0.05 * Math.sin(simT * 0.17 + ph * 2), L.home[1] + 0.1 * Math.sin(simT * 0.045 + ph * 1.7), L.home[2] + 0.14 * Math.cos(simT * 0.05 + ph * 1.3)];
      if (L.light) { L.light.position = L.p.slice(); L.light.intensity = 0.9 * glowK * (0.8 + 0.2 * Math.sin(simT * 2.3 + ph * 17)); }
      void i;
    });
    for (const l of lights) if (l && l._base != null) l.intensity = l._base * (0.85 + 0.15 * Math.sin(simT * 0.9 + l.position[0] * 7));
    writeT(simT); writeL(simT);
  };
  const prevUpdate = scene.update;
  if (opts.autoUpdate !== false) scene.update = (t, dt) => { if (prevUpdate) prevUpdate(t, dt); update(t, dt); };

  // ── pointer ──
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
  const burst = (x, y, z) => { emit([x, y, z], 40, 0.08, 0.008, 0.03); scene.changed(); };
  const pulseAt = (p) => {
    pulses.push({ p: p.slice(), t0: simT });
    if (pulses.length > 4) pulses.shift();
    if (creature) creature.att = { t0: simT, y: p[1] - midY };
    scene.changed();
  };
  const onPointer = (e, vp) => {
    if (disposed || !vp || e.type !== 'pointerdown') return false;
    const ray0 = pickRay(e, vp); if (!ray0) return false;
    const { o, d } = ray0;
    const lo = [-D.slab.width / 2, base, -D.slab.depth / 2], hi = [D.slab.width / 2, wl, D.slab.depth / 2];
    let t0 = 0, t1 = 1e9;
    for (let c = 0; c < 3; c++) {
      const inv = 1 / (Math.abs(d[c]) < 1e-9 ? 1e-9 : d[c]);
      let ta = (lo[c] - o[c]) * inv, tb = (hi[c] - o[c]) * inv;
      if (ta > tb) [ta, tb] = [tb, ta];
      t0 = Math.max(t0, ta); t1 = Math.min(t1, tb);
    }
    if (t0 >= t1) return false;
    // march to the first thing the ray meets (ground, rock, an obstacle) or take the middle of the water path
    let hit = null;
    for (let s = t0; s <= t1 && !hit; s += 0.01) {
      const p = V.add(o, V.scale(d, s));
      if (rrSdf(p[0], p[2], D.slab.width / 2, D.slab.depth / 2, D.slab.radius) > 0) continue;
      const g = ground(p[0], p[2]);
      if (g > 0 && p[1] < g) hit = V.add(o, V.scale(d, Math.max(t0, s - 0.015)));
      else if (kind !== 'shallow') for (const ob of obstacles) if (Math.hypot(p[0] - ob[0], p[1] - ob[1], p[2] - ob[2]) < ob[3] * 0.8) { hit = V.add(o, V.scale(d, Math.max(t0, s - 0.02))); break; }
    }
    const at = hit || V.add(o, V.scale(d, t0 + (t1 - t0) * 0.45));
    if (kind === 'shallow') { threat = { o, d, t0: simT }; burst(at[0], at[1] + 0.01, at[2]); }
    else pulseAt(at);
    vp.invalidate?.();
    return !!opts.capturePointer;
  };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    for (const it of items) scene.remove(it);
    for (const l of lights) if (l) scene.removeLight(l);
    if (scene.onOpaque === onOpaque) scene.onOpaque = prevOpaque || null;
    if (scene.onTransparent === onTransparent) scene.onTransparent = prevTrans || null;
    if (opts.autoUpdate !== false) scene.update = prevUpdate || null;
    tBuf.destroy(); lBuf.destroy();
    // vertex / index buffers of every mesh this module uploaded (the engine caches them per mesh)
    const cache = engine._meshes;
    for (const m of new Set([lifeMesh, wat, speckMesh, ...fishMeshes, ...items.map((it) => it.mesh)])) {
      const g = cache && cache.get && cache.get(m);
      if (g) { g.vb.destroy(); g.ib.destroy(); cache.delete(m); }
    }
    scene.changed();
  };

  return { update, onPointer, pulseAt, burst, dispose, items, lights, ready, dims: D, kind, stats, fish, bubbles, creature, pulses };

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
export const _alienOceanInternal = { KINDS, buildShallow, buildMid, buildDeep, buildKiteFish, buildBulbFish, buildDartFish, buildDrifter, COMMON_WGSL, WATER_WGSL, GLOW_WGSL, LIFE_WGSL };

/** Building blocks shared with the wide (full-screen) version, scenes/alien-ocean-wide.js. Block behaviour is unchanged. */
export const _alienOceanParts = {
  KINDS, MAT, MAX_FISH, MAX_BUB, pk, lin, cl, sm, mix3, mul3, jit, rawMesh, orientByNormals, Geo, frames, basis, tube, surface, flatTri, bendPath,
  rockBlobs, ribbonKelp, glowPod, fanPlant, spiralHorn, foamStack, candelabra, tendrils, giantMushroom, lanternTree, rootTether, spire,
  buildKiteFish, buildBulbFish, buildDartFish, buildDrifter, buildSpecks, LIFE_WGSL,
};
