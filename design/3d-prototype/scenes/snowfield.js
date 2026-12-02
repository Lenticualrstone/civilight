// Civilight 3D prototype — biome preset "빙원" (ice field / snowfield in a blizzard).
// The same shallow rounded-square block as the coast (no plinth, soft contact shadow only): a wide, nearly flat snow
// plain carved by the wind into sastrugi (long, sharp ridges lying along the wind, in patches), a pressure ridge of
// rafted blue ice slabs breaking through a snow bank across the block, a few half-buried ice blocks with wind tails
// of snow behind them, a plain clean cut on the sides (no strata), under cold overcast light.
//   - ice: two merged closed volumes drawn with the engine's transmissive material (innerFaces on): the ridge slabs and
//     rubble (clear blue), and the half-buried blocks (paler, frosted); blue Beer-Lambert absorption, inner scatter,
//     refraction of the snow behind them.
//   - blizzard (always on): GPU particles, stateless (time from the frame), premultiplied alpha:
//       flakes — dense wind-driven snow streaming diagonally across and down through the block volume,
//                motion-streaked along their velocity, soft against the snow, fading with distance;
//       gusts  — bands of stronger wind sweeping downwind change the density; the global speed surges and eases;
//       haze   — large, faint, low puffs drifting with the wind (a slight whiteout over the plain);
//       drift  — low snow sheets and saltation skimming the surface, spindrift off the sastrugi crests
//                (createSandWind from desert-gold.js with a snow colour).
//
//   import { createSnowfield, SNOWFIELD_DIMS } from './scenes/snowfield.js';
//   const sf = createSnowfield(engine, scene, { blizzard: 1 });
//   sf.setBlizzard(0.6); sf.setDrift(1); sf.dispose();
//
// createSnowfield wires scene.update (chained) unless opts.autoUpdate === false; then call sf.update(t, dt) yourself.
// The blizzard moves only while its viewport renders; make it live (engine.focus(vp)) for continuous motion.

import * as E from '../engine.js';
import { createSandWind } from './desert-gold.js';

const V = E.vec3;

// ───────────────────────────── layout (world units) ─────────────────────────────
export const SNOWFIELD_DIMS = {
  // same footprint as COAST_DIMS so cards match: shallow rounded-square block, total height ≈ 0.22–0.25 × width
  slab: { width: 2.3, depth: 2.3, radius: 0.24 },
  base: 0.012,      // world y of the block bottom (tiny lift against z-fighting with the floor)
  floor: 0.40,      // mean snow level above the block bottom
  top: 1.3,         // top of the blizzard volume above the block bottom
  nx: 288, nz: 288, // dense grid: crisp sastrugi edges
};

export const SNOWFIELD_PALETTE = {
  snow: '#E0E6EC',      // wind-packed snow
  crest: '#EBF0F4',     // sastrugi crests (fresh, brighter)
  hollow: '#CBD6E1',    // scoured hollows (a little blue)
  bank: '#DCE3EA',      // drift bank along the pressure ridge
  cut: '#D2DCE6',       // clean cut on the sides (compacted firn, no strata)
  ice: '#B4E0F3',       // ice body colour (surface / inner scatter)
  iceDeep: '#3A95D4',   // colour light keeps after `iceDepth` of ice
  block: '#C6E6F5',     // half-buried blocks (older, frosted ice)
  flake: '#F4F7FB',     // blowing snow
  floor: '#6E7B88',     // unseen floor (close to the fog colour, so only the contact shadow reads)
};

export const SNOWFIELD_ENV = {
  skyTop: '#3A4654', skyHorizon: '#56626F', ground: '#4E5965',
  sunDir: V.norm([-0.26, 0.93, -0.26]),   // weak, high, diffuse key behind the overcast
  sunColor: '#E6ECF4', sunIntensity: 1.75, softbox: 0.9, ambient: 1.3,
  fog: 0.022, fogColor: '#56626F',
};

const WIND = -0.5;    // wind heading (radians from +x toward +z): sastrugi, drift and blizzard all follow it

// pressure ridge: polyline across the block (x, z) and the peak slab height above the snow along it
const RIDGE = [[-1.02, 0.5], [-0.62, 0.3], [-0.2, 0.33], [0.22, 0.12], [0.62, 0.06], [1.02, -0.22]];
// half-buried ice blocks: x, z, width, height, depth, yaw, tilt x, tilt z
export const SNOWFIELD_BLOCKS = [
  [0.5, 0.62, 0.22, 0.17, 0.17, 0.5, 0.22, -0.18],
  [-0.6, -0.46, 0.19, 0.15, 0.21, 1.15, -0.2, 0.28],
  [0.2, -0.6, 0.13, 0.11, 0.12, 0.25, 0.38, 0.12],
  [-0.28, 0.82, 0.1, 0.09, 0.11, 0.85, -0.33, 0.2],
  [0.78, -0.42, 0.09, 0.08, 0.1, 2.1, 0.3, 0.35],
];

// ───────────────────────────── shape ─────────────────────────────
const sm = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const cl = (x) => Math.max(0, Math.min(1, x));
const sabs = (x, e) => Math.sqrt(x * x + e * e) - e;   // rounded |x|: crest lines stay smooth on the grid (no stair-step teeth)
const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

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

/** Distance to the ridge polyline, arc parameter u (0..1) and the tangent of the nearest segment. */
const RIDGE_LEN = (() => { let L = 0; for (let i = 1; i < RIDGE.length; i++) L += Math.hypot(RIDGE[i][0] - RIDGE[i - 1][0], RIDGE[i][1] - RIDGE[i - 1][1]); return L; })();
function ridgeInfo(x, z) {
  let best = 1e9, bu = 0, bt = [1, 0], acc = 0;
  for (let i = 1; i < RIDGE.length; i++) {
    const [ax, az] = RIDGE[i - 1], [bx, bz] = RIDGE[i], dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz);
    const t = cl(((x - ax) * dx + (z - az) * dz) / (L * L));
    const d = Math.hypot(x - ax - dx * t, z - az - dz * t);
    if (d < best) { best = d; bu = (acc + t * L) / RIDGE_LEN; bt = [dx / L, dz / L]; }
    acc += L;
  }
  return { d: best, u: bu, t: bt };
}
function ridgePoint(u) {
  let target = u * RIDGE_LEN;
  for (let i = 1; i < RIDGE.length; i++) {
    const [ax, az] = RIDGE[i - 1], [bx, bz] = RIDGE[i], L = Math.hypot(bx - ax, bz - az);
    if (target <= L || i === RIDGE.length - 1) { const t = cl(target / L); return { p: [ax + (bx - ax) * t, az + (bz - az) * t], t: [(bx - ax) / L, (bz - az) / L] }; }
    target -= L;
  }
  return { p: RIDGE[0], t: [1, 0] };
}
// peak slab height along the ridge (rises in the middle, breaks into low rubble at both ends)
const ridgeProfile = (u, n) => 0.04 + 0.15 * Math.sin(Math.PI * u) ** 1.3 * (0.75 + 0.35 * n.simplex2(u * 7.1, 2.3));

/**
 * Height field (y above the block bottom). A low swell, sastrugi (sharpened ridged noise stretched along the wind,
 * in patches, with a finer second set), small scallops, a snow bank along the pressure ridge, wind tails behind the
 * ice blocks and a shallow scour upwind of them.
 */
function makeShape(seed) {
  const n = E.makeNoise(seed);
  const { floor } = SNOWFIELD_DIMS;
  const ca = Math.cos(WIND), sa = Math.sin(WIND);
  const raw = (x, z) => {
    const s = x * ca + z * sa, t = -x * sa + z * ca;
    const tw = t + 0.05 * n.fbm2(s * 1.2 + 4, t * 1.2 - 2, { octaves: 2 });
    const env = sm(-0.25, 0.45, n.fbm2(s * 1.0 + 5, t * 2.0 - 3, { octaves: 3 }));
    // long ridges lying along the wind; each one a blunt prow upwind that tapers downwind (sawtooth along s)
    const r1 = Math.pow(Math.max(0, 1 - sabs(n.simplex2(s * 1.1 + 1.7, tw * 4.4), 0.35)), 2.2);
    const saw = s * 1.5 + 0.35 * n.simplex2(tw * 3.1 + 7, s * 0.5) + 0.25 * tw * 2.0;
    const f = saw - Math.floor(saw);
    const prow = sm(0.0, 0.14, f) * sm(1.0, 0.4, f);
    const r2 = Math.pow(Math.max(0, 1 - sabs(n.simplex2(s * 2.2 + 11, tw * 8.5), 0.3)), 3);
    const sast = 0.048 * r1 * env * prow + 0.004 * r2 * (0.35 + 0.65 * env);
    const swell = 0.016 * n.fbm2(x * 0.8 - 1, z * 0.8 + 3, { octaves: 3 });
    const scallop = 0.0035 * n.simplex2(x * 13 + 3, z * 13 - 7) * (1 - env);
    const ri = ridgeInfo(x, z);
    // (amplitude from x, not the arc parameter: u jumps across polyline bends and would leave seams)
    const ux = cl((x + 1.02) / 2.04);
    const bank = (0.036 + 0.014 * n.simplex2(x * 2.4, z * 2.4 + 1.3)) * Math.exp(-((ri.d / 0.15) ** 2)) * (0.55 + 0.45 * Math.sin(Math.PI * ux));
    let tails = 0;
    for (const [bx, bz, bw, bh, bd] of SNOWFIELD_BLOCKS) {
      const ds = (x - bx) * ca + (z - bz) * sa, dt = -(x - bx) * sa + (z - bz) * ca, sz = Math.max(bw, bd);
      if (ds > 0) tails += bh * 0.32 * Math.exp(-((dt / (sz * 0.42)) ** 2)) * Math.exp(-ds / (sz * 2.2)) * sm(0, sz * 0.4, ds);
      else tails -= 0.008 * Math.exp(-((dt / (sz * 0.6)) ** 2)) * Math.exp(ds / (sz * 0.7)) * sm(0, sz * 0.3, -ds);
    }
    const y = floor + swell + sast + scallop + bank + tails;
    return { y, crest: cl(r1 * env * prow * 1.8), env, bank: Math.exp(-((ri.d / 0.15) ** 2)) };
  };
  const height = (x, z) => raw(x, z).y;
  return { height, raw, noise: n };
}

// raw mesh helpers (MeshBuilder is internal to the engine)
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

// ───────────────────────────── terrain geometry ─────────────────────────────
function buildGrid() {
  const { slab, nx, nz } = SNOWFIELD_DIMS;
  const hw = slab.width / 2, hd = slab.depth / 2, r = slab.radius, dx = slab.width / nx, dz = slab.depth / nz;
  const gx = [], gz = [];
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
    const [x, z] = rrProject(-hw + i * dx, -hd + j * dz, hw, hd, r); gx.push(x); gz.push(z);
  }
  const ring = [];
  for (let i = 0; i <= nx; i++) ring.push(i);
  for (let j = 1; j <= nz; j++) ring.push(j * (nx + 1) + nx);
  for (let i = nx - 1; i >= 0; i--) ring.push(nz * (nx + 1) + i);
  for (let j = nz - 1; j >= 1; j--) ring.push(j * (nx + 1));
  const quadIdx = [];
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const q = j * (nx + 1) + i; quadIdx.push(q, q + 1, q + nx + 2, q, q + nx + 2, q + nx + 1);
  }
  return { gx, gz, ring, quadIdx, hw, hd, r, dx, dz };
}

/**
 * Per-vertex snow colour (linear rgb) from raw(x, z) = { env, crest, bank }: scoured hollows, bright crests, the drift
 * bank. Shared by the block and scenes/snowfield-extended.js.
 */
export function snowfieldTerrainColor(shape, pal) {
  const c = (k) => E.color(pal[k]);
  const snow = c('snow'), crest = c('crest'), hollow = c('hollow'), bank = c('bank');
  const nz = shape.noise;
  return (x, z, q) => {
    let col = mix3(hollow, snow, sm(0.0, 0.35, q.env + 0.15));
    col = mix3(col, crest, 0.7 * q.crest);
    col = mix3(col, bank, 0.5 * q.bank);
    const g = 1 + 0.018 * nz.fbm2(x * 7 + 2, z * 7, { octaves: 2 });
    return [col[0] * g, col[1] * g, col[2] * g];
  };
}

function buildTerrain(shape, grid, pal) {
  const color = snowfieldTerrainColor(shape, pal);
  const H = shape.height, e = 0.004;
  const P = [], N = [], U = [], C = [];
  for (let k = 0; k < grid.gx.length; k++) {
    const x = grid.gx[k], z = grid.gz[k], q = shape.raw(x, z);
    const nn = V.norm([-(H(x + e, z) - H(x - e, z)) / (2 * e), 1, -(H(x, z + e) - H(x, z - e)) / (2 * e)]);
    P.push(x, q.y, z); N.push(...nn); U.push(q.crest, q.bank);
    C.push(...color(x, z, q));
  }
  const I = grid.quadIdx.slice();
  orient(P, I, () => [0, 1, 0]);
  return rawMesh(P, N, U, C, I);
}

/** Side cut (plain firn, one colour with a faint grain, blending into the surface at the rim) + bottom cap. */
function buildSkirt(shape, grid, terrain, pal) {
  const { gx, gz, ring, hw, hd, r } = grid, H = shape.height, colors = terrain.colors;
  const cutC = E.color(pal.cut);
  const SP = [], SN = [], SU = [], SC = [], SI = [];
  const R = ring.length, ROWS = 12;
  for (let k = 0; k < R; k++) {
    const q = ring[k], x = gx[q], z = gz[q], n = rrNormal(x, z, hw, hd, r), top = H(x, z);
    const surf = [colors[q * 3], colors[q * 3 + 1], colors[q * 3 + 2]];
    for (let j = 0; j <= ROWS; j++) {
      const y = top * (1 - j / ROWS);
      const g = (0.9 + 0.1 * y / Math.max(top, 1e-3)) * (1 + 0.02 * shape.noise.value2(x * 40 + z * 31, y * 55));
      SP.push(x, y, z); SN.push(...n); SU.push(k / R, y / top);
      SC.push(...mix3(surf, [cutC[0] * g, cutC[1] * g, cutC[2] * g], cl((top - y) / 0.025)));
    }
  }
  const RS = ROWS + 1;
  for (let k = 0; k < R; k++) {
    const a = k * RS, b = ((k + 1) % R) * RS;
    for (let j = 0; j < ROWS; j++) SI.push(a + j, a + j + 1, b + j + 1, a + j, b + j + 1, b + j);
  }
  orient(SP, SI, (a, b, c) => [SN[a * 3] + SN[b * 3] + SN[c * 3], 0, SN[a * 3 + 2] + SN[b * 3 + 2] + SN[c * 3 + 2]]);
  const capStart = SP.length / 3, capI = [], capC = cutC.map((v) => v * 0.55);
  SP.push(0, 0, 0); SN.push(0, -1, 0); SU.push(0.5, 0.5); SC.push(...capC);
  for (let k = 0; k < R; k++) { const q = ring[k]; SP.push(gx[q], 0, gz[q]); SN.push(0, -1, 0); SU.push(0, 0); SC.push(...capC); }
  for (let k = 0; k < R; k++) capI.push(capStart, capStart + 1 + k, capStart + 1 + ((k + 1) % R));
  orient(SP, capI, () => [0, -1, 0]);
  SI.push(...capI);
  return rawMesh(SP, SN, SU, SC, SI);
}

// ───────────────────────────── ice: pressure ridge + blocks ─────────────────────────────
function groundMin(shape, x, z, r) {
  let lo = shape.height(x, z);
  for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; lo = Math.min(lo, shape.height(x + Math.cos(a) * r, z + Math.sin(a) * r)); }
  return lo;
}
/** Irregular broken-plate outline (local XY, centred, base at y = -h/2). */
function slabOutline(w, h, rand) {
  const pts = [[-w / 2, -h / 2], [w / 2, -h / 2]];
  const k = 2 + Math.floor(rand() * 3);   // 2..4 break points across the top
  const right = [w / 2 - rand() * w * 0.12, h / 2 * (0.2 + 0.6 * rand())];
  pts.push(right);
  for (let i = k; i >= 1; i--) {
    const fx = (i / (k + 1) - 0.5) * w + (rand() - 0.5) * w * 0.12;
    pts.push([fx, h / 2 * (0.55 + 0.45 * rand())]);
  }
  pts.push([-w / 2 + rand() * w * 0.12, h / 2 * (0.1 + 0.6 * rand())]);
  return pts;
}

function buildIce(shape, seed) {
  const rng = E.makeNoise(seed + 77), rand = rng.rand, parts = [], blocks = [];
  // rafted slabs along the ridge, leaning both ways (as if pushed up from either side)
  const steps = 34;
  for (let i = 0; i < steps; i++) {
    const u = (i + 0.5 + (rand() - 0.5) * 0.7) / steps;
    const { p, t } = ridgePoint(u), nrm = [-t[1], t[0]];
    const peak = ridgeProfile(u, rng);
    const reps = 1 + (rand() < 0.55 ? 1 : 0) + (peak > 0.1 && rand() < 0.5 ? 1 : 0);
    for (let k = 0; k < reps; k++) {
      const off = (rand() - 0.5) * 0.1;
      const x = p[0] + nrm[0] * off + t[0] * (rand() - 0.5) * 0.03, z = p[1] + nrm[1] * off + t[1] * (rand() - 0.5) * 0.03;
      const above = peak * (k === 0 ? 1 : 0.55 + 0.3 * rand()) * (0.65 + 0.45 * rand());
      const tilt = (rand() < 0.5 ? -1 : 1) * (0.18 + 0.6 * rand());
      const hVis = above / Math.max(0.35, Math.cos(tilt));
      const h = hVis + 0.07, w = 0.06 + 0.09 * rand() + 0.04 * (peak / 0.15), th = 0.018 + 0.022 * rand();
      const m = E.extrude(slabOutline(w, h, rand), { depth: th, bevel: Math.min(0.005, th * 0.25), bevelSegments: 2, color: '#FFFFFF' });
      const g = groundMin(shape, x, z, w * 0.4);
      const yaw = Math.atan2(-t[1], t[0]) + (rand() - 0.5) * 0.6;
      // centre so the visible part (h - 0.07 of the outline) stands out of the snow along the tilted axis
      const yc = g + Math.cos(tilt) * (h / 2 - 0.07);
      parts.push(E.transformMesh(m, E.mat4.trs([x, yc, z], [tilt, yaw, (rand() - 0.5) * 0.25])));
    }
  }
  // rubble: small broken chunks along the ridge foot
  for (let i = 0; i < 46; i++) {
    const u = rand(), { p, t } = ridgePoint(u), nrm = [-t[1], t[0]];
    const off = (rand() < 0.5 ? -1 : 1) * (0.05 + 0.1 * rand());
    const x = p[0] + nrm[0] * off, z = p[1] + nrm[1] * off, rad = 0.012 + 0.02 * rand() ** 1.5;
    const m = E.icosphere({ radius: rad, detail: 1, flat: true, color: '#FFFFFF',
      displace: (v) => 0.28 * rng.simplex3(v[0] * 2.3 + i * 1.9, v[1] * 2.3, v[2] * 2.3) });
    parts.push(E.transformMesh(m, E.mat4.trs([x, shape.height(x, z) + rad * 0.1, z], [rand() * 3, rand() * 6.283, rand() * 3], [1.3, 0.7, 1])));
  }
  // half-buried blocks, a little weathered (rounded edges)
  for (const [x, z, w, h, d, yaw, tx, tz] of SNOWFIELD_BLOCKS) {
    const m = E.roundedBox({ width: w, height: h, depth: d, radius: Math.min(w, h, d) * 0.14, segments: 4, color: '#FFFFFF' });
    // weathered: a low-frequency warp (same offset for coincident vertices, so no cracks open)
    const P = m.positions, amp = Math.min(w, h, d) * 0.07;
    for (let k = 0; k < P.length; k += 3) {
      const px = P[k] * 9 + x * 13, py = P[k + 1] * 9, pz = P[k + 2] * 9 + z * 13;
      P[k] += amp * rng.simplex3(px, py, pz); P[k + 1] += amp * rng.simplex3(px + 17, py, pz); P[k + 2] += amp * rng.simplex3(px, py + 31, pz);
    }
    m.bounds = E.computeBounds(P);
    const g = groundMin(shape, x, z, Math.max(w, d) * 0.45);
    blocks.push(E.transformMesh(m, E.mat4.trs([x, g + h * 0.08, z], [tx, yaw, tz])));
  }
  return { ridge: E.mergeMeshes(parts), blocks: E.mergeMeshes(blocks) };
}

// ───────────────────────────── blizzard (GPU particles) ─────────────────────────────
const BLIZZARD_WGSL = /* wgsl */`
struct BzU {
  dims: vec4f,   // half width, half depth, corner radius, slab bottom y
  wind: vec4f,   // dir x, dir z, strength, speed
  col: vec4f,    // flake colour (linear), top y of the volume
  vol: vec4f,    // bottom y of the volume, flake count, haze count, haze strength
};
@group(1) @binding(0) var<uniform> BZ: BzU;

fn bzH(a: u32) -> f32 {
  var h = a * 747796405u + 2891336453u;
  h = ((h >> ((h >> 28u) + 4u)) ^ h) * 277803737u;
  h = (h >> 22u) ^ h;
  return f32(h) * (1.0 / 4294967296.0);
}
fn bzH2(a: u32, b: u32) -> f32 { return bzH(a * 9781u + b * 6271u + 17u); }
fn bzRR(p: vec2f) -> f32 {
  let qq = abs(p) - (BZ.dims.xy - vec2f(BZ.dims.z));
  return length(max(qq, vec2f(0.0))) + min(max(qq.x, qq.y), 0.0) - BZ.dims.z;
}
// global surge: speed factor and its integral (so positions stay continuous while the wind speeds up and eases)
fn bzRate(t: f32) -> f32 { return 1.0 + 0.32 * sin(t * 0.53) + 0.16 * sin(t * 1.31 + 1.0); }
fn bzClock(t: f32) -> f32 { return t - 0.32 * cos(t * 0.53) / 0.53 - 0.16 * cos(t * 1.31 + 1.0) / 1.31; }
// gust bands: denser snow sweeping downwind across the block
fn bzGust(p: vec2f, t: f32) -> f32 {
  let wd = BZ.wind.xy;
  let sd = vec2f(-wd.y, wd.x);
  let ph = dot(p, wd) * 2.1 - t * 2.4 + 1.1 * sin(dot(p, sd) * 1.7 + t * 0.23) + 0.5 * sin(dot(p, sd) * 3.9 - t * 0.41);
  return smoothstep(0.15, 0.9, 0.5 + 0.5 * sin(ph)) * (0.75 + 0.25 * sin(t * 0.37 + 0.6));
}

struct BzOut {
  @builtin(position) pos: vec4f,
  @location(0) wp: vec3f,
  @location(1) uv: vec2f,
  @location(2) a: f32,
  @location(3) kind: f32,
};

@vertex fn vs_bz(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> BzOut {
  var o: BzOut;
  let t = F.camPos.w;
  let wd = BZ.wind.xy;
  let sd = vec2f(-wd.y, wd.x);
  let nF = u32(BZ.vol.y);
  let haze = ii >= nF;
  let r1 = bzH2(ii, 1u); let r2 = bzH2(ii, 2u); let r3 = bzH2(ii, 3u);
  let r4 = bzH2(ii, 4u); let r5 = bzH2(ii, 5u); let r6 = bzH2(ii, 6u);
  let L = 2.2;                        // half extent of the wrap box in wind coordinates (footprint plus the envelope around it)
  let yb = BZ.vol.x;
  let yt = BZ.col.w;
  let clk = bzClock(t) * BZ.wind.w;
  let rate = bzRate(t) * BZ.wind.w;
  let corner = array<vec2f, 6>(vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, 1.0));
  let cv = corner[vi];
  var P: vec3f;
  var vel: vec3f;
  var al: f32;
  if (!haze) {
    // flake: wraps through a box; horizontal and vertical speeds differ per flake, so the stream reads diagonal
    let vh = 1.0 + 0.75 * r4;
    let vy = 0.2 + 0.24 * r5;
    let H = yt - yb;
    let s = -L + fract(r1 + vh * clk / (2.0 * L)) * 2.0 * L;
    let fl = sin(t * (2.0 + 2.5 * r6) + r6 * 40.0);
    let tt = (r2 * 2.0 - 1.0) * L + 0.025 * fl;
    let y = yt - fract(r3 + vy * clk / H) * H + 0.02 * cos(t * 2.7 + r5 * 31.0);
    let xz = wd * s + sd * tt;
    P = vec3f(xz.x, y, xz.y);
    vel = vec3f(wd.x * vh, -vy, wd.y * vh) * rate + vec3f(sd.x, 0.0, sd.y) * 0.06 * fl;
    // density: gusts thicken the stream; strength above 1 adds opacity
    let g = bzGust(xz, t);
    let dens = (0.42 + 0.58 * g) * min(BZ.wind.z, 1.0);
    al = 1.0 * smoothstep(r6 - 0.08, r6 + 0.08, dens) * max(BZ.wind.z, 1.0) * (0.7 + 0.6 * g);
    // flakes nearer the top of the volume are smaller/fainter (the stream thins with height)
    al *= mix(1.0, 0.55, smoothstep(yb + 0.6, yt, y));
  } else {
    // whiteout haze: big faint puffs low over the snow, moving with the wind
    let vh = 0.55 + 0.35 * r4;
    let s = -L + fract(r1 + vh * clk / (2.0 * L)) * 2.0 * L;
    let tt = (r2 * 2.0 - 1.0) * L;
    let y = yb + 0.38 + 0.32 * r3 * r3 + 0.03 * sin(t * 0.7 + r5 * 20.0);
    let xz = wd * s + sd * tt;
    P = vec3f(xz.x, y, xz.y);
    vel = vec3f(wd.x, 0.0, wd.y) * vh * rate;
    let g = bzGust(xz, t);
    al = BZ.vol.w * (0.3 + 0.7 * g) * min(BZ.wind.z, 1.5);
    // fade in / out along the wrap so no puff pops
    let fs = (s + L) / (2.0 * L);
    al *= smoothstep(0.0, 0.12, fs) * (1.0 - smoothstep(0.88, 1.0, fs));
  }
  let toCam = F.camPos.xyz - P;
  let dist = length(toCam);
  let Vd = toCam / dist;
  let pix = dist * 2.0 / (F.proj[1][1] * F.viewport.y);   // world size of one pixel at this depth
  var wp: vec3f;
  if (!haze) {
    let sp = length(vel);
    let T = vel / max(sp, 1e-4);
    var B = cross(T, Vd);
    if (length(B) < 1e-4) { B = vec3f(0.0, 1.0, 0.0); }
    B = normalize(B);
    let wid = 0.005 + 0.0055 * r5;
    let w2 = max(wid, pix * 1.25);
    var len = sp * (0.028 + 0.02 * r4);              // motion streak (shutter)
    len = max(len, pix * 3.0);
    al *= (wid / w2) * clamp(0.05 / len, 0.45, 1.0);
    wp = P + T * (len * 0.5 * (cv.x - 1.0)) + B * (w2 * 0.5 * cv.y);
    o.kind = -0.99 * r2;          // flakes: 0..-1 carries a per-flake shade
  } else {
    let size = 0.22 + 0.3 * r6;
    var R = cross(vec3f(0.0, 1.0, 0.0), Vd);
    if (length(R) < 1e-4) { R = vec3f(1.0, 0.0, 0.0); }
    R = normalize(R);
    let Up = cross(Vd, R);
    // stretched along the wind a little
    wp = P + R * (cv.x * size * 1.5) + Up * (cv.y * size * 0.55);
    o.kind = 1.0 + r5;
  }
  o.wp = wp;
  o.uv = cv;
  o.a = al;
  o.pos = F.viewProj * vec4f(wp, 1.0);
  return o;
}

@fragment fn fs_bz(v: BzOut) -> @location(0) vec4f {
  var a = v.a;
  let isHaze = v.kind >= 1.0;
  if (!isHaze) {
    // streak profile: bright head, tapering tail
    let u = v.uv.x;
    let along = smoothstep(-1.0, 0.5, u) * (1.0 - smoothstep(0.8, 1.0, u)) * mix(0.3, 1.0, u * 0.5 + 0.5);
    let across = pow(sat(1.0 - v.uv.y * v.uv.y), 1.5);
    a *= along * across;
  } else {
    let q = v.uv;
    let r2 = dot(q, q);
    let wob = 0.85 + 0.15 * sin(q.x * 5.0 + v.kind * 17.0 + F.camPos.w * 0.4) * sin(q.y * 4.0 - v.kind * 9.0);
    a *= exp(-r2 * 2.6) * wob * sat(1.0 - r2);
  }
  // the storm envelopes the block: full over the footprint, thinning out over a short margin around it
  // (streaks passing the dark sides and the slate backdrop are what make the white snow read)
  a *= 1.0 - smoothstep(select(0.0, -0.1, isHaze), select(0.55, 0.15, isHaze), bzRR(v.wp.xz));
  a *= 1.0 - smoothstep(BZ.vol.x + 0.6, BZ.col.w, v.wp.y) * 0.6;
  a *= 1.0 - smoothstep(BZ.col.w - 0.15, BZ.col.w, v.wp.y);
  a *= smoothstep(BZ.vol.x, BZ.vol.x + 0.12, v.wp.y);   // no pop where flakes wrap near the floor
  // soft against the snow and the ice; fainter with distance (depth fade)
  let sceneD = linDepth(opaqueDepthAt(v.pos.xy));
  let selfD = linDepth(v.pos.z);
  a *= sat((sceneD - selfD) / select(0.02, 0.3, isHaze));
  a *= mix(1.0, 0.5, smoothstep(6.0, 9.5, selfD));
  a = clamp(a, 0.0, 0.85);
  if (a < 0.002) { discard; }
  // overcast: lit mostly by the sky dome, a little by the hidden sun, a soft forward glow toward it
  let Vd = normalize(F.camPos.xyz - v.wp);
  let L = normalize(F.sunDir.xyz);
  let fwd = pow(sat(dot(-Vd, L)), 4.0);
  var col = BZ.col.rgb * (irradiance(vec3f(0.0, 1.0, 0.0)) * 0.75 + irradiance(Vd) * 0.45 + F.sunColor.rgb * (0.22 + 0.25 * fwd)) * 1.3;
  // the storm is in the overcast's shade: flakes sit a little below the lit snow, so over the plain they read as
  // faint cool streaks, and over the sides and the slate backdrop as bright ones; per-flake shade adds depth
  if (!isHaze) { col *= mix(1.0, 0.7, -v.kind); col = min(col, vec3f(0.5, 0.54, 0.6)); }
  col = min(fogMix(col, v.wp), vec3f(0.95));
  return vec4f(col * a, a);
}
`;

/**
 * Extended storm (scenes/snowfield-extended.js): the same flakes and puffs in a larger wrap box centred on (cx, cz)
 * (half size L instead of 2.2), faded at the wrap box edges, near the camera and with distance instead of around the
 * footprint, so the blizzard covers the whole frame.
 */
function extendBlizzardWgsl(code, { cx, cz, L, near = 0.25, far = [3.5, 8.0] }) {
  const f = (v) => (+v).toFixed(4);
  const swap = (a, b) => { if (!code.includes(a)) throw new Error('blizzard wgsl: missing ' + a); code = code.split(a).join(b); };
  swap('let L = 2.2;', 'let L = ' + f(L) + ';');
  swap('let xz = wd * s + sd * tt;', 'let xz = wd * s + sd * tt + vec2f(' + f(cx) + ', ' + f(cz) + ');');
  swap('a *= 1.0 - smoothstep(select(0.0, -0.1, isHaze), select(0.55, 0.15, isHaze), bzRR(v.wp.xz));',
    'let bq = v.wp.xz - vec2f(' + f(cx) + ', ' + f(cz) + ');\n' +
    '  let bS = abs(dot(bq, BZ.wind.xy));\n  let bT = abs(dot(bq, vec2f(-BZ.wind.y, BZ.wind.x)));\n' +
    '  a *= (1.0 - smoothstep(' + f(L - 0.8) + ', ' + f(L) + ', bS)) * (1.0 - smoothstep(' + f(L - 0.6) + ', ' + f(L) + ', bT));');
  swap('a *= mix(1.0, 0.5, smoothstep(6.0, 9.5, selfD));',
    'a *= (1.0 - smoothstep(' + f(far[0]) + ', ' + f(far[1]) + ', selfD) * select(0.85, 0.4, isHaze)) * smoothstep(' + f(near) + ', ' + f(near * 2.5) + ', selfD);');
  return code;
}

function createBlizzard(engine, cfg) {
  const dev = engine.device, label = cfg.label || 'snowfield-blizzard';
  const nF = cfg.flakes ?? 24000, nH = cfg.puffs ?? 140, count = nF + nH;
  const U = GPUBufferUsage, S = GPUShaderStage;
  const ubuf = dev.createBuffer({ label, size: 64, usage: U.UNIFORM | U.COPY_DST });
  const col = cfg.color;
  const u = new Float32Array([
    cfg.hw, cfg.hd, cfg.r, cfg.base,
    Math.cos(cfg.wind), Math.sin(cfg.wind), cfg.strength ?? 1, cfg.speed ?? 1,
    col[0], col[1], col[2], cfg.top,
    cfg.bottom, nF, nH, cfg.haze ?? 0.07,
  ]);
  let disposed = false;
  const write = () => { if (!disposed) dev.queue.writeBuffer(ubuf, 0, u); };
  write();
  const layout = dev.createBindGroupLayout({ label, entries: [{ binding: 0, visibility: S.VERTEX | S.FRAGMENT, buffer: { type: 'uniform' } }] });
  const bg = dev.createBindGroup({ layout, entries: [{ binding: 0, resource: { buffer: ubuf } }] });
  let pipe = null;
  const report = (m) => { E.gpuErrors.push(label + ': ' + m); console.error('[' + label + '] ' + m); };
  const ready = (async () => {
    try {
      const m = dev.createShaderModule({ label, code: E.WGSL.frame + E.WGSL.trans + (cfg.region ? extendBlizzardWgsl(BLIZZARD_WGSL, cfg.region) : BLIZZARD_WGSL) });
      const info = await m.getCompilationInfo();
      let bad = false;
      for (const x of info.messages) { const s = `wgsl ${x.type} L${x.lineNum}:${x.linePos} ${x.message}`; if (x.type === 'error') { bad = true; report(s); } else console.warn('[' + label + '] ' + s); }
      if (bad) return false;
      dev.pushErrorScope('validation');
      let p = null;
      try {
        p = await dev.createRenderPipelineAsync({
          label,
          layout: dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.frame, layout, engine.layouts.trans] }),
          vertex: { module: m, entryPoint: 'vs_bz', buffers: [] },
          fragment: { module: m, entryPoint: 'fs_bz', targets: [{ format: engine.formats.color, blend: {
            color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },     // premultiplied alpha
            alpha: { srcFactor: 'zero', dstFactor: 'one', operation: 'add' } } }] },
          primitive: { cullMode: 'none' },
          depthStencil: { format: engine.formats.depth, depthWriteEnabled: false, depthCompare: 'less' },
          multisample: { count: engine.formats.sampleCount },
        });
      } catch (e) { report('pipeline ' + (e.message || e)); }
      const err = await dev.popErrorScope();
      if (err) { report('pipeline ' + err.message); return false; }
      if (!p || disposed) return false;
      pipe = p;
      return true;
    } catch (e) { report(e.message || String(e)); return false; }
  })();
  const draw = (ctx) => {
    if (!pipe || disposed || u[6] <= 0) return;
    const p = ctx.pass;
    p.setPipeline(pipe);
    p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, bg); p.setBindGroup(2, ctx.bindGroups.trans);
    p.draw(6, count);
  };
  const setStrength = (v) => { u[6] = Math.max(0, +v || 0); write(); };
  const setSpeed = (v) => { u[7] = Math.max(0, +v || 0); write(); };
  const dispose = () => { if (disposed) return; disposed = true; ubuf.destroy(); };
  return { ready, draw, setStrength, setSpeed, dispose, count };
}

// ───────────────────────────── createSnowfield ─────────────────────────────
/**
 * Build the ice-field diorama into `scene`.
 * opts: palette (partial SNOWFIELD_PALETTE), seed (4), blizzard (1; airborne snow, 0 = off, up to ~1.6 thicker),
 *       drift (1; ground drift sheets and spindrift, 0 = off), speed (1; wind speed of both; setSpeed() later changes
 *       the airborne snow only), haze (1; whiteout puffs, 0 = off),
 *       iceDepth (0.2; blue absorption distance), ice (true; pressure ridge and blocks),
 *       floor (true), environment (true), autoUpdate (true),
 *       extended (false): the same world without the block-only parts, for scenes/snowfield-extended.js — no floor, no
 *         side cut / bottom cap, no terrain surface (the extended world draws one grid that holds the block's own
 *         vertices). With `storm` = { cx, cz, L, top, flakes, puffs, near, far } the blizzard fills a larger wrap box
 *         around the view (same flakes, density kept per volume); with `driftRegion` = { cx, cz, hw, hd, r, height,
 *         crest, scale, nh } the ground drift covers that region over the given surface.
 * Returns { update(t, dt), setBlizzard(v), setDrift(v), setSpeed(v), dispose(), items, ready, dims, shape }.
 */
export function createSnowfield(engine, scene, opts = {}) {
  const pal = { ...SNOWFIELD_PALETTE, ...(opts.palette || {}) };
  const D = SNOWFIELD_DIMS, base = D.base, seed = opts.seed ?? 4, ext = !!opts.extended;
  const shape = makeShape(seed);
  const grid = buildGrid();
  const terrain = buildTerrain(shape, grid, pal);
  const items = [];
  const add = (m, mat, tr) => { const it = scene.add(m, mat, tr); items.push(it); return it; };

  if (opts.environment !== false) { scene.setEnvironment(SNOWFIELD_ENV); if (scene.shadow) scene.shadow.softness = 4; }   // overcast: soft shadows
  if (opts.floor !== false && !ext) add(E.plane({ width: 240, depth: 240 }), { color: pal.floor, roughness: 0.95, castShadow: false });
  if (!ext) {
    add(terrain, { color: '#FFFFFF', roughness: 0.82, specular: 0.55 }, { position: [0, base, 0] });
    add(buildSkirt(shape, grid, terrain, pal), { color: '#FFFFFF', roughness: 0.9, specular: 0.4 }, { position: [0, base, 0] });
  }
  if (opts.ice !== false) {
    const ice = buildIce(shape, seed);
    const iceMat = {
      color: pal.ice, roughness: 0.2, clearcoat: 0.3, clearcoatRoughness: 0.14, specular: 1,
      transmission: 0.82, ior: 1.31, thickness: 0.25, refraction: 0.9,
      attenuationColor: pal.iceDeep, attenuationDistance: opts.iceDepth ?? 0.2, scatter: 0.8, dispersion: 0.006,
      innerFaces: true,
    };
    add(ice.ridge, iceMat, { position: [0, base, 0] });
    // old blocks: paler, wind-frosted surface
    add(ice.blocks, { ...iceMat, color: pal.block, roughness: 0.42, clearcoat: 0.15, clearcoatRoughness: 0.3,
      attenuationDistance: (opts.iceDepth ?? 0.2) * 1.5, scatter: 1.0 }, { position: [0, base, 0] });
  }

  const hw = D.slab.width / 2, hd = D.slab.depth / 2, r = D.slab.radius;
  const fc = E.color(pal.flake);
  // low drift: saltation, spindrift off the sastrugi crests, snow sheets skimming the plain
  const dr = ext && opts.driftRegion, dk = dr ? dr.scale ?? 1 : 1;
  const drift = createSandWind(engine, {
    label: 'snowfield-drift', hw: dr ? dr.hw : hw, hd: dr ? dr.hd : hd, r: dr ? dr.r : r, base, cx: dr ? dr.cx : 0, cz: dr ? dr.cz : 0, nh: dr ? dr.nh : undefined,
    height: dr ? dr.height : shape.height,
    crest: dr ? dr.crest : (x, z) => Math.min(1, shape.raw(x, z).crest * 1.2),
    wind: WIND, color: fc.map((v) => v * 1.7), strength: opts.drift ?? 1, speed: 1.6 * (opts.speed ?? 1), seed: seed + 9,
    lift: 1.6, shadeFloor: 0.75, glintShare: 0, glint: 0, sheets: 2.2,
    counts: { salt: Math.round(3400 * dk), plume: Math.round(2200 * dk), sheet: Math.round(260 * dk) }, tries: dr ? 400000 * dk : undefined,
  });
  // airborne blizzard
  const st = ext && opts.storm, vk = st ? (st.L / 2.2) ** 2 * ((st.top ?? D.top) / D.top) : 1;   // keep the flake density per volume
  const bliz = createBlizzard(engine, {
    hw, hd, r, base, wind: WIND, color: fc, strength: opts.blizzard ?? 1, speed: opts.speed ?? 1,
    top: base + (st ? st.top ?? D.top : D.top), bottom: base + 0.03, haze: 0.15 * (opts.haze ?? 1),   // low bottom: streaks also pass in front of the sides
    flakes: st ? st.flakes ?? Math.round(24000 * vk) : undefined, puffs: st ? st.puffs ?? Math.round(140 * vk) : undefined,
    region: st || null,
  });

  let disposed = false;
  const ready = (async () => {
    const [a, b] = await Promise.all([drift.ready, bliz.ready]);
    if (!disposed) scene.changed();
    return !!(a && b);
  })();

  const prevT = scene.onTransparent;
  const onTransparent = (ctx) => {
    if (prevT) prevT(ctx);
    if (disposed) return;
    drift.draw(ctx);
    bliz.draw(ctx);
  };
  scene.onTransparent = onTransparent;

  // particles animate from the frame time; nothing to step on the CPU
  const update = () => {};
  const prevUpdate = scene.update;
  if (opts.autoUpdate !== false) scene.update = (t, dt) => { if (prevUpdate) prevUpdate(t, dt); update(t, dt); };

  const setBlizzard = (v) => { bliz.setStrength(v); scene.changed(); };
  const setDrift = (v) => { drift.setStrength(v); scene.changed(); };
  const setSpeed = (v) => { bliz.setSpeed(v); scene.changed(); };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    for (const it of items) scene.remove(it);
    if (scene.onTransparent === onTransparent) scene.onTransparent = prevT || null;
    if (opts.autoUpdate !== false) scene.update = prevUpdate || null;
    drift.dispose(); bliz.dispose();
    scene.changed();
  };

  return { update, setBlizzard, setDrift, setSpeed, dispose, items, ready, dims: D, shape, pal, stats: { flakes: bliz.count, drift: drift.count } };
}

/** Internals for offline checks (no GPU needed). */
export const _snowfieldInternal = { makeShape, buildGrid, buildTerrain, buildSkirt, buildIce, ridgeInfo, slabOutline, groundMin, ridgeProfile, rrSdf, WIND, RIDGE };
