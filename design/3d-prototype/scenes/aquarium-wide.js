// Civilight 3D prototype — "아쿠아리움" WIDE: the full-screen environment of the aquarium world (home background).
// The block (scenes/aquarium.js) is a glass cube of clear water on a card; this is the same world with the inside space
// widened: no glass, no room, the camera floats INSIDE a wide, calm, crystal-clear freshwater aquascape. A rippled sand
// floor with sharp moving caustics; an iwagumi ridge of layered slate stones (all strata dipping the same way) with an
// algae film on their tops, river pebbles at their feet; a ribbon forest (vallisneria-like kelp) and seagrass carpets
// swaying in a slow current; a school of neon tetras (boids, instanced, tail wiggle, iridescent stripe, translucent fins)
// drifting across the centre; light shafts from the rippled surface overhead (Snell's window breaking up along the top
// band), fading with distance into cold clear blue (per-channel Beer-Lambert + a distance haze that only bites far away,
// so nothing near the camera turns grey or milky).
//
// Framing contract: rendered into a SQUARE viewport. The unfolded screen shows the whole square; the cover screen shows
// only the centred strip (390 / 844 ≈ 46 % of the width), so the school, the main stone and the shafts sit in that strip
// and the sides carry the ridges and kelp groves. Top ~20 %: the bright underside of the surface (title bar). Bottom
// ~15 %: plain sand (dock); the lower left is a calm stretch of shaded sand for the white project title.
//
//   import { createAquariumWide } from './scenes/aquarium-wide.js';
//   const w = createAquariumWide(engine, scene, {});
//   const cam = new E.OrbitCamera({ ...w.camera, mode: 'tilt', tiltDeg: 2 });
//   const vp = engine.addViewport({ element, scene, camera: cam, radius: 0, live: true, ...w.viewport });
//   element.addEventListener('pointerdown', (e) => w.onPointer(e, vp), { capture: true });   // tap: school scatters + bubbles
//   await w.ready; ... w.dispose();
//
// opts: seed (11), palette (partial AQUARIUM_WIDE_PALETTE), env (partial env overrides), environment (true),
//       autoUpdate (true), fish (36, max 48), caustics (1), shafts (1), sway (1), absorption (1, extinction scale),
//       haze (1, distance-haze scale), ripple (1, surface ripple), pearls (true: a slow stream of oxygen pearls),
//       detail (1, mesh density of rocks / sand / plants), capturePointer (false)
// Returns { update(t, dt), onPointer(event, viewport) -> bool, burst(p), scatter(o, d), dispose(), ready, stats, camera,
//           viewport, items: [], school, rocks }.
// Everything is drawn through the scene hooks (onShadow / onOpaque / onTransparent, chained; dispose restores them,
// destroys the uniform buffer and the uploaded meshes). Shared with the block: palette, the noise / Voronoi caustic WGSL,
// the fish body generator and the boid tuning (scenes/aquarium.js `_aquariumParts`).

import * as E from '../engine.js';
import { AQUARIUM_PALETTE, _aquariumParts as AQ } from './aquarium.js';

const V = E.vec3, M4 = E.mat4;
const { sm, cl, mix3, rawMesh, orient, buildFishMesh, AQ_NOISE_WGSL } = AQ;

// ───────────────────────────── layout (world units, block scale: a tetra is ~0.2 long) ─────────────────────────────
export const AQUARIUM_WIDE_DIMS = { x0: -15, x1: 15, z0: -28, z1: 5, zc: -1.0, level: 3.0 };
const DW = AQUARIUM_WIDE_DIMS;
const MAX_FISH = 48, MAX_BUB = 64, MAX_RING = 6;

const CAM_EYE = [0.0, 0.72, 1.7], CAM_TARGET = [0.1, 1.08, -1.6];
/** Recommended camera (OrbitCamera options, square viewport): eye in the water a metre above the sand, looking a touch up. */
export const AQUARIUM_WIDE_CAMERA = (() => {
  const d = V.sub(CAM_EYE, CAM_TARGET), L = V.len(d), pitch = Math.asin(d[1] / L);
  return { target: CAM_TARGET, yaw: Math.atan2(d[0], d[2]), pitch, distance: L, fov: 64, near: 0.03, far: 80,
    minDistance: L, maxDistance: L, minPitch: pitch - 0.25, maxPitch: pitch + 0.25 };
})();
const camEye = (c) => [c.target[0] + c.distance * Math.cos(c.pitch) * Math.sin(c.yaw), c.target[1] + c.distance * Math.sin(c.pitch), c.target[2] + c.distance * Math.cos(c.pitch) * Math.cos(c.yaw)];
/** Recommended addViewport extras: a light grade (a touch of vignette keeps the corners and the lower left calm). */
export const AQUARIUM_WIDE_VIEWPORT = { grade: { saturation: 1.05, contrast: 1.04, vignette: 0.16, warmth: -0.04 }, bloom: 0.8 };

export const AQUARIUM_WIDE_PALETTE = {
  ...AQUARIUM_PALETTE,
  horizon: '#1F78B6',   // in-scatter looking level (the far water)
  up: '#3EAAE0',        // in-scatter looking up (bright water under the surface)
  down: '#0E4F80',      // in-scatter looking down
  sky: '#F2FAFF',       // what Snell's window shows
  slate: '#5A6068', slateWarm: '#77695A', algae: '#5E6E2C',
  kelp: '#6E9A34', kelpTip: '#B8CC5A', grass: '#4AAA4E', grassTip: '#B6DE72',
  fish: '#2EE8F6', accent: '#D22A2A',
};

export const AQUARIUM_WIDE_ENV = {
  skyTop: '#A8E4F6', skyHorizon: '#3A8CC0', ground: '#3A6272', sunDir: [0.28, 0.94, 0.12],
  sunColor: '#FFF3DE', sunIntensity: 3.6, ambient: 0.85, softbox: 0, fog: 0,
};

// rocks: x, z, half sizes (sx, sy, sz), yaw, lean (about z), detail, bury fraction. The strata of every stone share one
// tilted axis (an iwagumi: one stone family, one bedding direction).
const LAYER_AXIS = V.norm([-0.36, 0.9, 0.24]);
const ROCKS = [
  // the main ridge, in the cover strip
  { x: 0.48, z: -1.95, s: [0.44, 0.76, 0.3], yaw: 0.35, lean: 0.2, d: 6, bury: 0.32 },     // main stone
  { x: -0.38, z: -1.5, s: [0.34, 0.34, 0.26], yaw: -0.4, lean: 0.24, d: 6, bury: 0.3 },
  { x: 1.22, z: -1.28, s: [0.27, 0.24, 0.2], yaw: 0.9, lean: 0.16, d: 6, bury: 0.3 },
  { x: -0.98, z: -2.42, s: [0.28, 0.4, 0.22], yaw: 0.1, lean: 0.26, d: 5, bury: 0.3 },
  { x: 0.02, z: -0.98, s: [0.13, 0.1, 0.11], yaw: 1.4, lean: 0.1, d: 5, bury: 0.3 },
  // right ridge
  { x: 2.62, z: -2.45, s: [0.55, 0.78, 0.38], yaw: -0.2, lean: 0.22, d: 6, bury: 0.32 },
  { x: 3.4, z: -1.45, s: [0.38, 0.44, 0.3], yaw: 0.5, lean: 0.18, d: 5, bury: 0.3 },
  { x: 2.0, z: -0.75, s: [0.2, 0.16, 0.17], yaw: -0.8, lean: 0.12, d: 5, bury: 0.3 },
  // left
  { x: -2.6, z: -3.35, s: [0.5, 0.62, 0.36], yaw: 0.6, lean: 0.25, d: 6, bury: 0.32 },
  { x: -3.55, z: -2.2, s: [0.3, 0.3, 0.26], yaw: -0.3, lean: 0.2, d: 5, bury: 0.3 },
  { x: -2.7, z: -1.0, s: [0.16, 0.12, 0.14], yaw: 0.2, lean: 0.12, d: 5, bury: 0.3 },
  // far (fade into the blue)
  { x: -1.1, z: -7.2, s: [1.0, 1.15, 0.7], yaw: 0.4, lean: 0.22, d: 5, bury: 0.3 },
  { x: 2.9, z: -8.8, s: [1.2, 1.5, 0.8], yaw: -0.3, lean: 0.2, d: 5, bury: 0.3 },
  { x: -5.2, z: -9.2, s: [0.9, 1.1, 0.7], yaw: 0.9, lean: 0.24, d: 5, bury: 0.3 },
  { x: 5.6, z: -5.6, s: [0.8, 1.0, 0.6], yaw: 0.2, lean: 0.2, d: 5, bury: 0.3 },
  { x: 0.9, z: -13, s: [1.7, 2.1, 1.1], yaw: 0.1, lean: 0.2, d: 5, bury: 0.3 },
  { x: -6.6, z: -4.3, s: [0.7, 0.9, 0.55], yaw: -0.5, lean: 0.22, d: 5, bury: 0.3 },
];

// ───────────────────────────── small helpers ─────────────────────────────
function hash1(n) { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); }
function mergeAll(list) {
  let nv = 0, ni = 0;
  for (const m of list) { nv += m.positions.length / 3; ni += m.indices.length; }
  const P = new Float32Array(nv * 3), N = new Float32Array(nv * 3), Uv = new Float32Array(nv * 2), C = new Float32Array(nv * 3), I = new Uint32Array(ni);
  let ov = 0, oi = 0;
  for (const m of list) {
    P.set(m.positions, ov * 3); N.set(m.normals, ov * 3); Uv.set(m.uvs, ov * 2); C.set(m.colors, ov * 3);
    for (let k = 0; k < m.indices.length; k++) I[oi + k] = m.indices[k] + ov;
    ov += m.positions.length / 3; oi += m.indices.length;
  }
  const r = { positions: P, normals: N, uvs: Uv, colors: C, indices: I };
  r.bounds = E.computeBounds(P);
  return r;
}
/** Winding check for a finished mesh: every triangle's face normal must agree with its vertex normals. */
function windingAgrees(m) {
  const P = m.positions, N = m.normals, I = m.indices;
  let bad = 0;
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    const g = V.cross([P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]]);
    const n = [N[a] + N[b] + N[c], N[a + 1] + N[b + 1] + N[c + 1], N[a + 2] + N[b + 2] + N[c + 2]];
    if (V.dot(g, n) < 0) bad++;
  }
  return bad;
}

// ───────────────────────────── sand floor ─────────────────────────────
function makeFloor(seed) {
  const n = E.makeNoise(seed);
  const mounds = [];   // sand heaped against the stones (filled once the rocks are placed)
  const base = (x, z) =>
    0.07 * n.fbm2(x * 0.3 + 1.7, z * 0.3 - 2.1, { octaves: 4 }) + 0.022 * n.fbm2(x * 1.2, z * 1.2, { octaves: 3 })
    + sm(-5, -18, z) * (0.45 + 0.35 * n.fbm2(x * 0.14 + 3, z * 0.14, { octaves: 3 }))     // the far floor rises gently
    + 0.12 * sm(4, 11, Math.abs(x)) * (0.6 + 0.4 * n.fbm2(x * 0.2, z * 0.2 + 5, { octaves: 2 }));
  const H = (x, z) => {
    let y = base(x, z);
    for (const m of mounds) { const dx = x - m.x, dz = z - m.z, d2 = dx * dx + dz * dz; if (d2 < m.r * m.r * 9) y += m.h * Math.exp(-d2 / (m.r * m.r)); }
    return y;
  };
  return { H, base, mounds, noise: n };
}

/** One sand mesh: a grid warped so cells are ~3.5 cm around the subject and grow toward the far edges (no seams). */
function buildSand(floor, rocks, carpet, calm, detail) {
  const warp = (s, a, b) => a * s + b * s * s * s;
  const cell = 0.036 / detail;
  const hx = Math.round(170 * detail), hzB = Math.round(210 * detail), hzF = Math.round(95 * detail);
  const ax = cell * hx, bx = (DW.x1 - ax);
  const azB = cell * hzB, bzB = (DW.zc - DW.z0) - azB;
  const azF = cell * hzF, bzF = (DW.z1 - DW.zc) - azF;
  const xs = [], zs = [];
  for (let i = -hx; i <= hx; i++) xs.push(warp(i / hx, ax, bx));
  for (let j = -hzB; j <= hzF; j++) zs.push(DW.zc + (j < 0 ? -warp(-j / hzB, azB, bzB) : warp(j / hzF, azF, bzF)));
  const W = xs.length, Hn = zs.length, nv = W * Hn;
  const P = new Float32Array(nv * 3), N = new Float32Array(nv * 3), Uv = new Float32Array(nv * 2), C = new Float32Array(nv * 3);
  const e = 0.02;
  const n = floor.noise;
  for (let j = 0; j < Hn; j++) for (let i = 0; i < W; i++) {
    const k = j * W + i, x = xs[i], z = zs[j], y = floor.H(x, z);
    P[k * 3] = x; P[k * 3 + 1] = y; P[k * 3 + 2] = z;
    const nx = -(floor.H(x + e, z) - floor.H(x - e, z)) / (2 * e), nz = -(floor.H(x, z + e) - floor.H(x, z - e)) / (2 * e);
    const l = Math.hypot(nx, 1, nz);
    N[k * 3] = nx / l; N[k * 3 + 1] = 1 / l; N[k * 3 + 2] = nz / l;
    Uv[k * 2] = calm(x, z); Uv[k * 2 + 1] = 0;
    // r: contact occlusion at the stones, g: detritus / darker patches, b: carpet (seagrass) cover
    let ao = 1;
    for (const r of rocks) {
      const d = r.footSd(x, z);
      if (d < 0.6) ao = Math.min(ao, 1 - 0.55 * Math.exp(-Math.max(d, 0) / 0.09) - 0.15 * Math.exp(-Math.max(d, 0) / 0.35));
    }
    C[k * 3] = Math.max(0.25, ao);
    C[k * 3 + 1] = cl(0.5 + 0.6 * n.fbm2(x * 0.9 + 7, z * 0.9 - 3, { octaves: 3 }));
    C[k * 3 + 2] = carpet(x, z);
  }
  const I = new Uint32Array((W - 1) * (Hn - 1) * 6);
  let t = 0;
  for (let j = 0; j < Hn - 1; j++) for (let i = 0; i < W - 1; i++) {
    const q = j * W + i;
    if ((i + j) & 1) { I[t++] = q; I[t++] = q + W + 1; I[t++] = q + 1; I[t++] = q; I[t++] = q + W; I[t++] = q + W + 1; }
    else { I[t++] = q; I[t++] = q + W; I[t++] = q + 1; I[t++] = q + 1; I[t++] = q + W; I[t++] = q + W + 1; }
  }
  // z grows toward the camera, x to the right: (q, q+W, q+1) is counter-clockwise seen from above, i.e. faces +y
  const m = { positions: P, normals: N, uvs: Uv, colors: C, indices: I };
  m.bounds = E.computeBounds(P);
  return m;
}

// ───────────────────────────── slate stones ─────────────────────────────
const sphereCache = new Map();
function unitSphere(detail) {
  let s = sphereCache.get(detail);
  if (!s) { s = E.icosphere({ radius: 1, detail }); sphereCache.set(detail, s); }
  return s;
}
/**
 * A layered slate stone: a rounded box (superellipsoid) tapering to a crest, broken into slabs along the shared bedding
 * axis (each slab stands out or sits back a little, soft lips), fracture ridges and fine noise. Smooth normals.
 * colour = bedding axis (world), uv = (tone 0..1, contact occlusion).
 */
function slateStone(R, idx, floor, noise, detail) {
  const S = unitSphere(Math.max(3, Math.min(6, R.d + (detail > 1.2 ? 1 : detail < 0.7 ? -1 : 0))));
  const nv = S.positions.length / 3;
  const [sx, sy, sz] = R.s;
  const rot = M4.trs([0, 0, 0], [0.06 * Math.sin(idx * 2.3), R.yaw, R.lean], [1, 1, 1]);
  const inv = M4.invert(rot);
  const la = V.norm([inv[0] * LAYER_AXIS[0] + inv[4] * LAYER_AXIS[1] + inv[8] * LAYER_AXIS[2],
    inv[1] * LAYER_AXIS[0] + inv[5] * LAYER_AXIS[1] + inv[9] * LAYER_AXIS[2],
    inv[2] * LAYER_AXIS[0] + inv[6] * LAYER_AXIS[1] + inv[10] * LAYER_AXIS[2]]);
  const amp = 0.1 * Math.min(sx, sz), freq = 11 * Math.pow(0.5 / Math.max(sy, 0.25), 0.35);
  const lr = (k) => hash1(k * 1.618 + idx * 31.7) * 2 - 1;
  const o = idx * 7.3;
  const pr = E.makeNoise(idx * 13 + 5).rand;
  const planes = [];
  for (let k = 0; k < 9; k++) {
    const a = pr() * Math.PI * 2, e = -0.25 + 1.1 * pr();
    const n = V.norm([Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e)]);
    planes.push({ n, d: Math.hypot(sx * n[0], sy * n[1], sz * n[2]) * (0.62 + 0.24 * pr()) });
  }
  const ck = 0.035 * Math.min(sx, sy, sz);
  const P = new Float32Array(nv * 3);
  for (let i = 0; i < nv; i++) {
    const vx = S.positions[i * 3], vy = S.positions[i * 3 + 1], vz = S.positions[i * 3 + 2];
    const pn = Math.pow(Math.abs(vx) ** 4.5 + Math.abs(vy) ** 4.5 + Math.abs(vz) ** 4.5, 1 / 4.5);
    let bx = vx / pn, by = vy / pn, bz = vz / pn;
    const taper = 1 - 0.32 * Math.max(0, by) ** 1.5;   // narrower toward the crest
    let p = [bx * sx * taper, by * sy, bz * sz * taper];
    // big shape: lumps and a skewed crest
    const big = noise.fbm3(vx * 1.2 + o, vy * 1.2, vz * 1.2 - o, { octaves: 3 });
    p = V.add(p, V.scale([vx, vy * 0.6, vz], big * 0.16 * Math.min(sx, sz) * 1.6));
    p[1] += 0.12 * sy * Math.max(0, by) * (vx * 0.8 + vz * 0.3);
    // chisel: split faces (planes) cut the lumpy form into flat, angular facets; a soft min keeps the edges crisp but
    // round at the mesh scale (no polygon edges)
    {
      let rad = V.len(p);
      const u = V.scale(p, 1 / rad);
      for (const pl of planes) {
        const c = V.dot(u, pl.n);
        if (c < 0.05) continue;
        const rp = pl.d / c, h = Math.max(0, Math.min(1, 0.5 + 0.5 * (rp - rad) / ck));
        rad = rp * (1 - h) + rad * h - ck * h * (1 - h);
      }
      p = V.scale(u, rad);
    }
    // strata: slabs along the bedding axis
    const hh = V.dot(p, la) * freq + 0.45 * noise.simplex3(p[0] * 2.1 + o, p[1] * 2.1, p[2] * 2.1);
    const k = Math.floor(hh), f = hh - k;
    const lay = lr(k - 1) + (lr(k) - lr(k - 1)) * sm(0.0, 0.2, f) - 0.35 * sm(0.75, 1.0, f) * 0.5;
    const along = V.dot(p, la), perp = V.sub(p, V.scale(la, along)), pl = V.len(perp) || 1;
    p = V.add(p, V.scale(perp, lay * amp / pl));
    // fracture ridges and fine roughness
    const fr = Math.abs(noise.simplex3(p[0] * 3.3 - o, p[1] * 3.3, p[2] * 3.3 + o)) - 0.3;
    const fine = noise.fbm3(p[0] * 9 + o, p[1] * 9, p[2] * 9, { octaves: 2 });
    p = V.add(p, V.scale([vx, vy, vz], amp * 0.35 * fr + 0.01 * Math.min(1, sx * 2) * fine));
    P[i * 3] = p[0]; P[i * 3 + 1] = p[1]; P[i * 3 + 2] = p[2];
  }
  const m = { positions: P, normals: new Float32Array(nv * 3), uvs: new Float32Array(nv * 2), colors: new Float32Array(nv * 3), indices: new Uint32Array(S.indices) };
  // place: centre so the stone sinks `bury` of its height into the sand
  const gy = floor.base(R.x, R.z);
  const M = M4.trs([R.x, gy + sy * (1 - 2 * R.bury), R.z], [0.06 * Math.sin(idx * 2.3), R.yaw, R.lean], [1, 1, 1]);
  const out = E.transformMesh(m, M);
  E.computeNormals(out);
  const tone = hash1(idx * 9.1);
  for (let i = 0; i < nv; i++) {
    const x = out.positions[i * 3], y = out.positions[i * 3 + 1], z = out.positions[i * 3 + 2];
    out.colors[i * 3] = LAYER_AXIS[0]; out.colors[i * 3 + 1] = LAYER_AXIS[1]; out.colors[i * 3 + 2] = LAYER_AXIS[2];
    out.uvs[i * 2] = tone * 0.98;
    out.uvs[i * 2 + 1] = 0.45 + 0.55 * sm(-0.02, 0.3, y - floor.H(x, z));
  }
  out.bounds = E.computeBounds(out.positions);
  // footprint (for the sand, plants and fish): rotated ellipse, a bounding sphere
  const c = Math.cos(R.yaw), s = Math.sin(R.yaw);
  const footSd = (x, z) => {
    const dx = x - R.x, dz = z - R.z, u = (dx * c - dz * s) / (sx * 1.05), v = (dx * s + dz * c) / (sz * 1.05);
    return (Math.hypot(u, v) - 1) * Math.min(sx, sz);
  };
  const top = gy + sy * (2 - 2 * R.bury);
  return { mesh: out, x: R.x, z: R.z, sx, sz, footSd, c: [R.x, gy + sy * (1 - 2 * R.bury) + sy * 0.25, R.z], r: Math.max(sx, sy * 0.8, sz) * 1.08, top };
}

/** River pebbles: rounded, flattened superellipsoids (detail 3), each a tone of grey / tan / dark. uv.x = 2 + tone. */
function buildPebbles(floor, rocks, rng, noise, detail, calm) {
  const S = unitSphere(detail < 0.7 ? 2 : 3);
  const list = [];
  const place = (x, z, r) => {
    if (rocks.some((k) => k.footSd(x, z) < r * 0.6)) return;
    const nv = S.positions.length / 3, P = new Float32Array(nv * 3), o = list.length * 3.7;
    const sy = 0.5 + 0.2 * rng(), sx = 1 + 0.25 * rng(), yaw = rng() * 6.28;
    for (let i = 0; i < nv; i++) {
      const vx = S.positions[i * 3], vy = S.positions[i * 3 + 1], vz = S.positions[i * 3 + 2];
      const pn = Math.pow(Math.abs(vx) ** 2.4 + Math.abs(vy) ** 2.4 + Math.abs(vz) ** 2.4, 1 / 2.4);
      const d = 1 + 0.08 * noise.simplex3(vx * 1.6 + o, vy * 1.6, vz * 1.6);
      P[i * 3] = vx / pn * r * sx * d; P[i * 3 + 1] = vy / pn * r * sy * d; P[i * 3 + 2] = vz / pn * r * d;
    }
    const m = { positions: P, normals: new Float32Array(nv * 3), uvs: new Float32Array(nv * 2), colors: new Float32Array(nv * 3), indices: new Uint32Array(S.indices) };
    const out = E.transformMesh(m, M4.trs([x, floor.H(x, z) + r * sy * 0.35, z], [0.15 * (rng() - 0.5), yaw, 0.15 * (rng() - 0.5)], [1, 1, 1]));
    E.computeNormals(out);
    const tone = rng();
    for (let i = 0; i < nv; i++) { out.uvs[i * 2] = 2 + tone * 0.98; out.uvs[i * 2 + 1] = 0.55 + 0.45 * sm(-0.01, r * 0.8, out.positions[i * 3 + 1] - floor.H(out.positions[i * 3], out.positions[i * 3 + 2])); out.colors[i * 3 + 1] = 1; }
    list.push(out);
  };
  // at the feet of the stones
  for (const k of rocks) {
    if (k.top > 2.5 || Math.abs(k.z) > 5) continue;
    const n = Math.round(10 * Math.sqrt(k.sx * k.sz) / 0.3);
    for (let i = 0; i < n; i++) {
      const a = rng() * 6.28, d = 1.0 + 0.5 * rng() ** 2;
      place(k.x + Math.cos(a) * k.sx * d * 1.05, k.z + Math.sin(a) * k.sz * d * 1.05, 0.018 + 0.05 * rng() ** 2);
    }
  }
  // scattered (only a few in the calm lower left)
  for (let i = 0; i < 70; i++) {
    const x = (rng() * 2 - 1) * 4.2, z = -4.2 + rng() * 5.2;
    if (calm(x, z) > 0.5 && rng() > 0.15) continue;
    place(x, z, 0.012 + 0.03 * rng() ** 2);
  }
  return mergeAll(list);
}

// ───────────────────────────── plants ─────────────────────────────
// uv = (across -1..1, h 0 root..1 tip), colour = (sway phase 0..1, blade length, kind: 0..1 kelp tone, 2..3 grass tone)
function ribbon(M, root, L, w0, segs, cross, o) {
  const s = M.P.length / 3;
  const cur = o.cur, a0 = o.a0, twist = o.twist, lean = o.lean, ph = o.ph;
  const perp = [-cur[1], cur[0]];
  const centre = (h) => [
    root[0] + cur[0] * lean * h * h * L + perp[0] * o.wob * L * Math.sin(h * 3.6 + ph * 6.28) * h,
    root[1] + L * h * (1 - 0.18 * lean * h),
    root[2] + cur[1] * lean * h * h * L + perp[1] * o.wob * L * Math.sin(h * 3.6 + ph * 6.28) * h];
  const side0 = [Math.cos(a0), 0, Math.sin(a0)];
  for (let i = 0; i <= segs; i++) {
    const h = i / segs, c = centre(h);
    const T = V.norm(V.sub(centre(Math.min(1, h + 0.01)), centre(Math.max(0, h - 0.01))));
    const Wp = V.norm(V.sub(side0, V.scale(T, V.dot(side0, T))));
    const B = V.cross(T, Wp), tw = twist * h;
    const W = V.add(V.scale(Wp, Math.cos(tw)), V.scale(B, Math.sin(tw)));
    const Nn = V.norm(V.cross(W, T));
    let w = w0 * (0.55 + 0.45 * sm(0, 0.1, h));
    if (o.tip === 'round') { if (h > 0.9) w *= Math.sqrt(Math.max(0, 1 - ((h - 0.9) / 0.1) ** 2)); }
    else w *= Math.pow(1 - h, 0.7);
    w = Math.max(w, 0.0004);
    for (let j = 0; j < cross; j++) {
      const a = cross === 3 ? j - 1 : j * 2 - 1;
      const bulge = cross === 3 && j === 1 ? w * 0.14 : 0;
      const p = V.add(V.add(c, V.scale(W, a * w * 0.5)), V.scale(Nn, bulge));
      const nn = V.norm(V.add(Nn, V.scale(W, a * 0.45)));
      M.P.push(p[0], p[1], p[2]); M.N.push(nn[0], nn[1], nn[2]); M.U.push(a, h); M.C.push(o.ph, L, o.kind);
    }
  }
  const I = [];
  for (let i = 0; i < segs; i++) for (let j = 0; j < cross - 1; j++) {
    const a = s + i * cross + j;
    I.push(a, a + 1, a + cross + 1, a, a + cross + 1, a + cross);
  }
  // winding agrees with the (+Nn) normals
  const P = M.P, N = M.N;
  for (let t = 0; t < I.length; t += 3) {
    const ia = I[t] * 3, ib = I[t + 1] * 3, ic = I[t + 2] * 3;
    const g = V.cross([P[ib] - P[ia], P[ib + 1] - P[ia + 1], P[ib + 2] - P[ia + 2]], [P[ic] - P[ia], P[ic + 1] - P[ia + 1], P[ic + 2] - P[ia + 2]]);
    const n = [N[ia] + N[ib] + N[ic], N[ia + 1] + N[ib + 1] + N[ic + 1], N[ia + 2] + N[ib + 2] + N[ic + 2]];
    if (V.dot(g, n) < 0) { const q = I[t + 1]; I[t + 1] = I[t + 2]; I[t + 2] = q; }
    M.I.push(I[t], I[t + 1], I[t + 2]);
  }
}

function buildPlants(floor, rocks, rng, carpet, calm, detail) {
  const M = { P: [], N: [], U: [], C: [], I: [] };
  const free = (x, z, pad) => rocks.every((k) => k.footSd(x, z) > pad);
  const cur = V.norm([0.8, 0, 0.35]); const cur2 = [cur[0], cur[2]];
  const groves = [
    // the kelp forest behind the ridge (in the strip), left and right groves, far groves
    { x0: -1.6, x1: 2.1, z0: -4.7, z1: -2.85, n: 170, L: [1.6, 2.4] },
    { x0: -4.4, x1: -1.7, z0: -4.2, z1: -1.9, n: 95, L: [0.9, 2.2] },
    { x0: 1.9, x1: 4.8, z0: -5.2, z1: -3.0, n: 90, L: [1.0, 2.3] },
    { x0: -7.5, x1: 7.5, z0: -11.5, z1: -5.6, n: 170, L: [1.4, 2.6] },
  ];
  const stalks = [];
  for (const G of groves) {
    // holdfasts in clusters of 3..7 blades
    let made = 0, tries = 0;
    while (made < G.n && tries++ < G.n * 30) {
      const x = G.x0 + (G.x1 - G.x0) * rng(), z = G.z0 + (G.z1 - G.z0) * rng();
      if (!free(x, z, 0.05)) continue;
      const nb = 3 + Math.floor(rng() * 5), tall = 0.72 + 0.28 * rng();
      stalks.push([x, z]);
      for (let b = 0; b < nb && made < G.n; b++, made++) {
        const bx = x + (rng() - 0.5) * 0.08, bz = z + (rng() - 0.5) * 0.08;
        const y0 = floor.H(bx, bz) - 0.01;
        const L = Math.min(DW.level - 0.55 - y0, (G.L[0] + (G.L[1] - G.L[0]) * rng()) * tall);
        const w = 0.032 + 0.026 * rng();
        ribbon(M, [bx, y0, bz], L, w, Math.max(16, Math.round((26 + 20 * L) * detail)), 3, {
          cur: cur2, a0: rng() * Math.PI, twist: (rng() - 0.5) * 5 * Math.min(1.5, L), lean: 0.12 + 0.26 * rng(),
          wob: 0.03 + 0.03 * rng(), ph: rng() * 0.999, kind: rng() * 0.999, tip: 'round' });
      }
    }
  }
  // seagrass carpets (and sparse tufts): short tapered blades
  let blades = 0, tries = 0;
  const want = Math.round(15000 * Math.min(1.3, detail));
  while (blades < want && tries++ < want * 12) {
    const x = -6 + 12 * rng(), z = -6.5 + 7.6 * rng();
    const dens = carpet(x, z);
    if (rng() > dens || !free(x, z, 0.015) || calm(x, z) > 0.6) continue;
    const n = 8 + Math.floor(rng() * 9);
    for (let b = 0; b < n; b++, blades++) {
      const a = rng() * 6.28, d = Math.sqrt(rng()) * 0.028;
      const bx = x + Math.cos(a) * d, bz = z + Math.sin(a) * d;
      const L = (0.05 + 0.12 * rng() ** 1.5) * (0.7 + 0.6 * dens), y0 = floor.H(bx, bz) - 0.004;
      ribbon(M, [bx, y0, bz], L, 0.006 + 0.005 * rng(), Math.max(5, Math.round(10 * Math.min(detail, 1.4))), 2, {
        cur: [Math.cos(a), Math.sin(a)], a0: rng() * Math.PI, twist: (rng() - 0.5) * 1.6, lean: 0.25 + 0.5 * rng(),
        wob: 0.0, ph: rng() * 0.999, kind: 2 + rng() * 0.999, tip: 'point' });
    }
  }
  const m = rawMesh(M.P, M.N, M.U, M.C, M.I);
  return { mesh: m, stalks, blades };
}

// ───────────────────────────── fish fins (translucent, drawn after the water) ─────────────────────────────
// all in the body's x-y plane; uv.x = 0.5 - x (tail wiggle as the body), colour = (1 fin, ray coordinate, edge 0..1)
function buildFins() {
  const M = { P: [], N: [], U: [], C: [], I: [] };
  const ry = (u) => Math.max(0.004, 0.12 * Math.sqrt(sm(0, 0.3, u)) * (1 - 0.75 * sm(0.3, 1, u)));
  const bodyR = (x) => ry((0.5 - x) / 0.74);
  const grid = (nu, nv, fn) => {
    const s = M.P.length / 3;
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      const q = fn(i / nu, j / nv);
      M.P.push(q[0], q[1], 0); M.N.push(0, 0, 1); M.U.push(0.5 - q[0], 0); M.C.push(1, q[2], q[3]);
    }
    const I = [];
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = s + j * (nu + 1) + i; I.push(a, a + 1, a + nu + 2, a, a + nu + 2, a + nu + 1); }
    orient(M.P, I, () => [0, 0, 1]);
    M.I.push(...I);
  };
  // forked caudal fin: u from the peduncle to the edge, v across
  grid(10, 22, (u, vv) => {
    const v = vv * 2 - 1, av = Math.abs(v);
    const len = 0.2 + 0.09 * av ** 1.4 - 0.07 * (1 - av) ** 2;
    const x = -0.215 - u * len, y = v * (0.024 + u * (0.118 - 0.024)) * (1 - 0.08 * u * (1 - av));
    return [x, y, v * 6, u];
  });
  // dorsal fin (swept back, rounded)
  grid(12, 6, (u, v) => {
    const xb = 0.07 - u * 0.17, h = 0.07 * Math.pow(Math.sin(Math.PI * Math.min(1, u * 0.85 + 0.08)), 0.7);
    return [xb - v * 0.045 * (0.4 + u), bodyR(xb) - 0.007 + v * h, u * 7, v];
  });
  // anal fin (long and low)
  grid(14, 5, (u, v) => {
    const xb = 0.02 - u * 0.19, h = 0.05 * Math.pow(Math.sin(Math.PI * Math.min(1, u * 0.9 + 0.06)), 0.6) * (1 - 0.35 * u);
    return [xb - v * 0.03, -bodyR(xb) + 0.007 - v * h, u * 9, v];
  });
  // adipose fin (a small nub before the tail)
  grid(5, 3, (u, v) => {
    const xb = -0.135 - u * 0.04;
    return [xb - v * 0.01, bodyR(xb) - 0.004 + v * 0.018 * Math.sin(Math.PI * u), 0, v];
  });
  return rawMesh(M.P, M.N, M.U, M.C, M.I);
}

// ───────────────────────────── WGSL ─────────────────────────────
// shared declarations (also used by the shadow module, which has only the Frame struct: no engine helpers here)
const DECL_WGSL = /* wgsl */`
struct FishI { p: vec4f, d: vec4f, c: vec4f };   // position + scale, heading + tail phase, stripe colour + speed
struct AquaWide {
  water: vec4f,   // extinction per unit (linear rgb), surface level y
  hor: vec4f,     // in-scatter looking level, haze distance
  up: vec4f,      // in-scatter looking up, caustic strength
  down: vec4f,    // in-scatter looking down, shaft strength
  sky: vec4f,     // Snell's window sky (linear HDR), ripple amplitude
  prm: vec4f,     // fish count, tail wiggle, sway, bubble count
  kelp0: vec4f, kelp1: vec4f, grass0: vec4f, grass1: vec4f,
  sand: vec4f, sandDark: vec4f, slate: vec4f, slateWarm: vec4f, algae: vec4f,
  fishC: vec4f, accent: vec4f,
  rings: array<vec4f, ${MAX_RING}>,   // surface rings: x, z, age (s; < 0 = off), amplitude
  bub: array<vec4f, ${MAX_BUB}>,      // bubbles: xyz, radius
  fish: array<FishI, ${MAX_FISH}>,
};
@group(1) @binding(0) var<uniform> U: AquaWide;

// kelp / seagrass sway: a slow current, travelling up the blade (positions are world space)
fn plantSway(p: vec3f, uv: vec2f, col: vec3f, t: f32) -> vec3f {
  let h = uv.y;
  let len = col.y;
  let ph = col.x * 6.2831853;
  let tall = col.z < 2.0;
  let k = U.prm.z * select(0.24, 0.085, tall);
  let bend = pow(h, 1.5) * len * k;
  let s1 = sin(t * 0.85 + ph + p.x * 0.6 + p.z * 0.2 - h * 2.4) + 0.35 * sin(t * 2.0 + ph * 1.7 - h * 4.5);
  let s2 = cos(t * 0.63 + ph * 1.3 + p.z * 0.55 - h * 1.9);
  var w = p + vec3f(s1 * 0.75 + 0.25, 0.0, s2 * 0.45) * bend;
  w.y -= (s1 * s1 * 0.5 + s2 * s2 * 0.2) * bend * bend / max(len, 0.04) * 0.5;
  return w;
}

struct FishX { w: vec3f, f: vec3f, up: vec3f, sd: vec3f, g: f32 };
// a fish vertex (local: nose at +x, length 1): tail wiggle grows toward the tail, then the instance pose
fn fishPose(ii: u32, p: vec3f, u: f32) -> FishX {
  let fi = U.fish[ii];
  let k = U.prm.y;
  let ph = fi.d.w - u * 4.5;
  var lp = p;
  lp.z += sin(ph) * k * u * u;
  let f = normalize(fi.d.xyz);
  let sd = normalize(cross(f, vec3f(0.0, 1.0, 0.0)));
  let up = cross(sd, f);
  var o: FishX;
  o.w = fi.p.xyz + (f * lp.x + up * lp.y + sd * lp.z) * fi.p.w;
  o.f = f; o.up = up; o.sd = sd;
  // d(lp.z)/dx (u = 0.5 - x): bends the normals with the wiggle
  o.g = -(cos(ph) * (-4.5) * k * u * u + sin(ph) * 2.0 * k * u);
  return o;
}
`;

const SHADOW_WGSL = /* wgsl */`
@vertex fn vs_sh_static(@location(0) p: vec3f) -> @builtin(position) vec4f { return F.lightViewProj * vec4f(p, 1.0); }
@vertex fn vs_sh_plant(@location(0) p: vec3f, @location(1) n: vec3f, @location(2) uv: vec2f, @location(3) col: vec3f) -> @builtin(position) vec4f {
  return F.lightViewProj * vec4f(plantSway(p, uv, col, F.camPos.w), 1.0);
}
@vertex fn vs_sh_fish(@builtin(instance_index) ii: u32, @location(0) p: vec3f, @location(1) n: vec3f, @location(2) uv: vec2f, @location(3) col: vec3f) -> @builtin(position) vec4f {
  return F.lightViewProj * vec4f(fishPose(ii, p, uv.x).w, 1.0);
}
`;

// helpers for every lit pass (needs E.WGSL.frame + AQ_NOISE_WGSL + DECL)
const COMMON_WGSL = /* wgsl */`
fn uwL() -> vec3f { return normalize(F.sunDir.xyz); }
fn uwHashU(x: u32) -> u32 {
  let v = x * 747796405u + 2891336453u;
  let w = ((v >> ((v >> 28u) + 4u)) ^ v) * 277803737u;
  return (w >> 22u) ^ w;
}
fn uwH3(p: vec3i) -> f32 {
  let h = uwHashU(bitcast<u32>(p.x) ^ uwHashU(bitcast<u32>(p.y) ^ uwHashU(bitcast<u32>(p.z) + 1013904223u)));
  return f32(h) * (1.0 / 4294967295.0);
}
fn uwH2(p: vec2i) -> f32 { return uwH3(vec3i(p, 17)); }
fn uwNoise2(p: vec2f) -> f32 {
  let i = vec2i(floor(p));
  let f = fract(p);
  let u = f * f * (vec2f(3.0) - 2.0 * f);
  let a = mix(uwH2(i), uwH2(i + vec2i(1, 0)), u.x);
  let b = mix(uwH2(i + vec2i(0, 1)), uwH2(i + vec2i(1, 1)), u.x);
  return mix(a, b, u.y);
}
fn uwNoise3(p: vec3f) -> f32 {
  let i = vec3i(floor(p));
  let f = fract(p);
  let u = f * f * (vec3f(3.0) - 2.0 * f);
  let a = mix(mix(uwH3(i), uwH3(i + vec3i(1, 0, 0)), u.x), mix(uwH3(i + vec3i(0, 1, 0)), uwH3(i + vec3i(1, 1, 0)), u.x), u.y);
  let b = mix(mix(uwH3(i + vec3i(0, 0, 1)), uwH3(i + vec3i(1, 0, 1)), u.x), mix(uwH3(i + vec3i(0, 1, 1)), uwH3(i + vec3i(1, 1, 1)), u.x), u.y);
  return mix(a, b, u.z);
}
fn uwFbm3(p: vec3f) -> f32 { return uwNoise3(p) * 0.55 + uwNoise3(p * 2.03 + vec3f(5.1)) * 0.3 + uwNoise3(p * 4.1 - vec3f(2.7)) * 0.15; }
// gradient of uwFbm3 (central differences)
fn uwFbmGrad(p: vec3f, e: f32) -> vec3f {
  return vec3f(uwFbm3(p + vec3f(e, 0.0, 0.0)) - uwFbm3(p - vec3f(e, 0.0, 0.0)),
               uwFbm3(p + vec3f(0.0, e, 0.0)) - uwFbm3(p - vec3f(0.0, e, 0.0)),
               uwFbm3(p + vec3f(0.0, 0.0, e)) - uwFbm3(p - vec3f(0.0, 0.0, e))) / (2.0 * e);
}
// extinction + distance haze (far things fade to the in-scatter colour; near things stay crisp)
fn uwTrans(t: f32) -> vec3f { return exp(-U.water.rgb * t - vec3f(pow(t / U.hor.w, 1.5))); }
// colour of the water itself along a view direction (in-scatter): bright toward the surface, deep blue below
fn uwInscat(rd: vec3f) -> vec3f {
  var c = mix(U.hor.rgb, U.up.rgb, smoothstep(0.0, 0.85, rd.y));
  c = mix(c, U.down.rgb, smoothstep(0.0, 0.8, -rd.y));
  let mu = dot(rd, uwL());
  c += U.up.rgb * 0.3 * pow(sat(mu * 0.5 + 0.5), 5.0);
  return c;
}
// caustics where the sun lands (projected up along the light to the surface); thin bright filaments that soften with
// depth and fade to their mean where a cell gets smaller than a few pixels (fw = world size of a pixel)
fn uwCaustic(P: vec3f, fw: f32) -> f32 {
  let L = uwL();
  let t = F.camPos.w;
  let dv = max(U.water.w - P.y, 0.0);
  let sp = P.xz + L.xz * dv / max(L.y, 0.3);
  let wq = vec2f(uwNoise2(sp * 1.1 + vec2f(t * 0.09, 0.0)), uwNoise2(sp * 1.1 + vec2f(5.3, -t * 0.08))) - vec2f(0.5);
  let q = sp * 3.6 + wq * 1.1;
  let a = aqEdge(q, t * 0.75);
  let b = aqEdge(q * 1.41 + vec2f(3.1, 1.7), t * 0.95);
  let k = mix(15.0, 7.0, sat(dv / 4.0));
  let c = exp(-a * k) * 0.8 + exp(-b * k * 1.15) * 0.55 + exp(-(a + b) * k * 0.45) * 0.5;
  let cellPx = 0.28 / max(fw, 1e-5);
  return mix(0.3, c, sat((cellPx - 3.0) / 7.0));
}
// single-tap sun shadow (for marching the light shafts)
fn uwSh1(wp: vec3f) -> f32 {
  if (F.shadow.w < 0.5) { return 1.0; }
  let lp = F.lightViewProj * vec4f(wp, 1.0);
  let ndc = lp.xyz / lp.w;
  let uv = ndc.xy * vec2f(0.5, -0.5) + 0.5;
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0 || ndc.z > 1.0) { return 1.0; }
  return textureSampleCompareLevel(shadowMap, shadowSmp, uv, ndc.z - F.misc.z * 3.0);
}
// lit opaque surface under water: engine lighting with caustics in the sun term, then the light's path down through the
// water (sunlight at the floor is bluer than near the surface)
fn uwShade(P: vec3f, N: vec3f, Vd: vec3f, s: Surf, sh: f32, ca: f32) -> vec3f {
  let L = uwL();
  var c = shadeLit(P, N, Vd, s, sh);
  let sun = s.base * (1.0 - s.metal) / PI * F.sunColor.rgb * sat(dot(N, L)) * sh;
  c += sun * (mix(1.0, 0.35 + 2.2 * ca, U.up.w) - 1.0);
  let dz = max(U.water.w - P.y, 0.0) / max(L.y, 0.3);
  return c * exp(-U.water.rgb * dz * 0.9);
}
`;

const OPAQUE_WGSL = /* wgsl */`
struct OV {
  @builtin(position) pos: vec4f,
  @location(0) wp: vec3f,
  @location(1) n: vec3f,
  @location(2) uv: vec2f,
  @location(3) col: vec3f,
};
@vertex fn vs_static(@location(0) p: vec3f, @location(1) n: vec3f, @location(2) uv: vec2f, @location(3) col: vec3f) -> OV {
  var o: OV;
  o.wp = p; o.n = n; o.uv = uv; o.col = col;
  o.pos = F.viewProj * vec4f(p, 1.0);
  return o;
}
@vertex fn vs_plant(@location(0) p: vec3f, @location(1) n: vec3f, @location(2) uv: vec2f, @location(3) col: vec3f) -> OV {
  var o: OV;
  o.wp = plantSway(p, uv, col, F.camPos.w);
  o.n = n; o.uv = uv; o.col = col;
  o.pos = F.viewProj * vec4f(o.wp, 1.0);
  return o;
}

// ── sand: ripple marks (per pixel, asymmetric), grains, detritus in the troughs, glints ──
@fragment fn fs_sand(v: OV) -> @location(0) vec4f {
  let P = v.wp;
  let fw = length(fwidth(P));
  let Vd = normalize(F.camPos.xyz - P);
  let Ng = normalize(v.n);
  let ao = v.col.r;
  let ptch = v.col.g;
  let carpet = v.col.b;
  let wq = vec2f(uwNoise2(P.xz * 0.42), uwNoise2(P.xz * 0.42 + vec2f(13.1, 7.7))) - vec2f(0.5);
  let dir = normalize(vec2f(0.86, 0.5) + wq * 1.1);
  let warp = (uwNoise2(P.xz * 1.5 + vec2f(4.0)) - 0.5) * 1.3 + (uwNoise2(P.xz * 4.7) - 0.5) * 0.35;
  let k = 36.0;
  let ph = dot(P.xz, dir) * k + warp * 6.0;
  let prof = sin(ph) + 0.28 * sin(2.0 * ph + 0.6);
  let dprof = cos(ph) + 0.56 * cos(2.0 * ph + 0.6);
  let aaR = sat((3.2 - fw * k) / 1.6);
  let ripM = sat(ao * 1.3 - 0.3) * (1.0 - 0.75 * carpet) * (0.55 + 0.45 * uwNoise2(P.xz * 0.6 + vec2f(2.0)));
  var g = dir * (0.0085 * k * dprof * aaR * ripM);
  // fine grain bumps (fade below ~2 px)
  let aaG = sat((0.012 / max(fw, 1e-5) - 1.0) / 2.0);
  let gq = P.xz * 160.0;
  let gn = vec2f(uwNoise2(gq), uwNoise2(gq + vec2f(31.0, 17.0))) - vec2f(0.5);
  g += gn * 0.35 * aaG;
  let N = normalize(Ng - vec3f(g.x, 0.0, g.y) * Ng.y);
  // albedo: two sands, darker patches, detritus in the troughs, single grains
  var base = mix(U.sand.rgb, U.sandDark.rgb, sat(ptch * 0.75 - 0.1));
  base = mix(base, U.sandDark.rgb * 0.78, sat(-prof) * 0.22 * aaR * ripM);
  base = mix(base, U.sandDark.rgb * vec3f(0.8, 0.86, 0.7), carpet * 0.45);
  let gi = vec2i(floor(P.xz * 260.0));
  let gh = uwH2(gi);
  base *= mix(1.0, 0.86 + 0.28 * gh, aaG);
  base = mix(base, vec3f(0.12, 0.11, 0.1), step(0.965, gh) * aaG * 0.6);   // dark mineral grains
  var s: Surf;
  s.base = base; s.rough = 0.9; s.metal = 0.0; s.cc = 0.0; s.ccr = 0.5; s.spec = 0.45;
  let sh = shadowAt(P, N, v.pos.xy);
  let calmM = v.uv.x;
  var c = uwShade(P, N, Vd, s, sh, mix(uwCaustic(P, fw), 0.3, calmM * 0.75));
  c *= 1.0 - 0.3 * calmM;
  // quartz glints (a few grains catch the light)
  let gl = step(0.992, uwH2(gi + vec2i(7, 3))) * aaG * sat(dot(N, uwL())) * sh;
  c += F.sunColor.rgb * gl * 0.12 * exp(-U.water.rgb * 2.0);
  c *= mix(0.4, 1.0, ao);
  return vec4f(c, 1.0);
}

// ── slate stones and pebbles ──
@fragment fn fs_rock(v: OV) -> @location(0) vec4f {
  let P = v.wp;
  let fw = length(fwidth(P));
  let Vd = normalize(F.camPos.xyz - P);
  var N = normalize(v.n);
  let kind = v.uv.x;
  let ao = v.uv.y;
  var s: Surf;
  s.metal = 0.0; s.spec = 0.7;
  if (kind < 1.5) {
    // bedding: slabs along the shared axis, each its own tone; thin pale quartz seams; iron-stained layers
    let A = normalize(v.col);
    let warp = uwFbm3(P * 2.2) - 0.5;
    let hh = dot(P, A) * 11.0 + warp * 1.3 + (uwNoise3(P * 7.0) - 0.5) * 0.25;
    let li = floor(hh);
    let f = hh - li;
    let r1 = uwH3(vec3i(i32(li), i32(kind * 97.0), 3));
    let r2 = uwH3(vec3i(i32(li), i32(kind * 97.0), 9));
    var base = mix(U.slate.rgb, U.slateWarm.rgb, sat(r1 * 1.8 - 0.7));
    base *= 0.7 + 0.5 * r2;
    let aaL = sat((0.09 / max(fw, 1e-5) - 2.0) / 4.0);
    let seam = (1.0 - smoothstep(0.0, 0.035 + fw * 8.0, abs(f - 0.62))) * step(0.72, r2) * aaL;
    base = mix(base, vec3f(0.62, 0.62, 0.6), seam * 0.55);
    // micro texture: speckle and a grainy cleavage pattern along the layers
    let aaM = sat((0.02 / max(fw, 1e-5) - 1.0) / 2.0);
    let sp = uwNoise3(P * vec3f(70.0, 70.0, 70.0) + A * 40.0);
    base *= mix(1.0, 0.84 + 0.32 * sp, aaM);
    // bump: the lip at the base of every slab + broad noise
    let lip = exp(-f * 9.0) * 9.0 * (1.0 - exp(-f * 60.0));
    var gr = A * (lip * 0.05 * aaL) + uwFbmGrad(P * 9.0, 0.08) * 0.045 * sat((0.06 / max(fw, 1e-5) - 1.0) / 3.0);
    gr += (vec3f(uwNoise3(P * 38.0), uwNoise3(P * 38.0 + vec3f(7.0)), uwNoise3(P * 38.0 - vec3f(5.0))) - vec3f(0.5)) * 0.35 * aaM;
    N = normalize(N - (gr - N * dot(gr, N)));
    // algae film on the up-facing tops (fuzzy, patchy), and a darker wet streak below each slab lip
    let up = sat((N.y - 0.3) / 0.5);
    let pa = uwFbm3(P * 3.6 + vec3f(11.0));
    let alg = smoothstep(0.5, 0.66, pa + 0.2 * up) * up * up;
    let fuzz = mix(1.0, 0.7 + 0.6 * uwNoise3(P * 55.0), aaM);
    base = mix(base, U.algae.rgb * fuzz, alg * 0.85);
    base *= 1.0 - 0.35 * exp(-f * 16.0) * aaL - 0.12 * smoothstep(0.85, 1.0, f) * aaL;
    s.base = base;
    s.rough = mix(0.6, 0.9, alg);
    s.cc = mix(0.12, 0.0, alg); s.ccr = 0.35;
  } else {
    // river pebbles: smooth, one tone each, fine speckle
    let tone = fract(kind);
    var base = mix(vec3f(0.62, 0.58, 0.52), vec3f(0.42, 0.33, 0.24), smoothstep(0.35, 0.6, tone));
    base = mix(base, vec3f(0.16, 0.17, 0.18), smoothstep(0.72, 0.85, tone));
    base = mix(base, vec3f(0.66, 0.62, 0.56), smoothstep(0.9, 0.97, tone));
    let aaM = sat((0.01 / max(fw, 1e-5) - 1.0) / 2.0);
    base *= mix(1.0, 0.85 + 0.3 * uwNoise3(P * 140.0), aaM);
    base *= 0.85 + 0.3 * uwNoise3(P * 9.0);
    let gr = uwFbmGrad(P * 30.0, 0.05) * 0.02 * aaM;
    N = normalize(N - (gr - N * dot(gr, N)));
    s.base = base; s.rough = 0.5; s.cc = 0.12; s.ccr = 0.3;
  }
  let sh = shadowAt(P, N, v.pos.xy);
  var c = uwShade(P, N, Vd, s, sh, uwCaustic(P, fw));
  c *= mix(0.3, 1.0, ao);
  return vec4f(c, 1.0);
}

// ── kelp ribbons and seagrass: midrib, parallel veins, translucency when backlit ──
@fragment fn fs_plant(v: OV, @builtin(front_facing) ff: bool) -> @location(0) vec4f {
  let P = v.wp;
  let fw = length(fwidth(P));
  var N = normalize(v.n);
  if (!ff) { N = -N; }
  let Vd = normalize(F.camPos.xyz - P);
  let h = v.uv.y;
  let a = v.uv.x;
  let grass = v.col.z >= 2.0;
  let tone = fract(v.col.z);
  var base: vec3f;
  if (grass) {
    base = mix(U.grass0.rgb, U.grass1.rgb, pow(h, 0.8)) * (0.78 + 0.42 * tone);
  } else {
    base = mix(U.kelp0.rgb, U.kelp1.rgb, pow(h, 0.9)) * (0.8 + 0.4 * tone);
    base = mix(base, base * vec3f(0.75, 1.1, 0.85), sat(tone * 2.0 - 1.2));   // some blades a cooler green
    let vein = 1.0 - smoothstep(0.0, 0.16, abs(a));
    let pv = 0.5 + 0.5 * cos(a * 3.14159 * 5.0);
    let cells = 0.5 + 0.5 * sin(h * v.col.y * 140.0);
    let aaV = sat((0.006 / max(fw, 1e-5) - 0.5));
    base *= 1.0 + (0.16 * vein - 0.07 * pv - 0.05 * cells) * aaV;
    base = mix(base, base * vec3f(1.15, 0.92, 0.55), smoothstep(0.88, 1.0, h) * 0.35);
    base *= 1.0 - 0.18 * abs(a) * abs(a);
  }
  base *= mix(0.45, 1.0, smoothstep(0.0, 0.25, h * v.col.y));
  var s: Surf;
  s.base = base; s.rough = 0.45; s.metal = 0.0; s.cc = 0.35; s.ccr = 0.22; s.spec = 0.6;
  let sh = shadowAt(P, N, v.pos.xy);
  var c = uwShade(P, N, Vd, s, sh, uwCaustic(P, fw));
  // thin leaf: light coming through from the other side (strongest looking toward the light)
  let L = uwL();
  let dz = max(U.water.w - P.y, 0.0) / max(L.y, 0.3);
  let back = (0.3 + 0.7 * sat(dot(-N, L))) * (0.45 + 0.55 * pow(sat(dot(-Vd, L) * 0.5 + 0.5), 2.0));
  c += base * vec3f(0.9, 1.0, 0.75) * F.sunColor.rgb * back * sh * 0.55 * exp(-U.water.rgb * dz);
  return vec4f(c, 1.0);
}

// ── tetras (bodies; fins are translucent and drawn after the water) ──
struct FV {
  @builtin(position) pos: vec4f,
  @location(0) wp: vec3f,
  @location(1) wn: vec3f,
  @location(2) lp: vec3f,
  @location(3) ln: vec3f,
  @location(4) tint: vec3f,
};
@vertex fn vs_fish(@builtin(instance_index) ii: u32, @location(0) p: vec3f, @location(1) n: vec3f, @location(2) uv: vec2f, @location(3) col: vec3f) -> FV {
  let X = fishPose(ii, p, uv.x);
  let nl = normalize(vec3f(n.x - X.g * n.z, n.y, n.z));
  var o: FV;
  o.wp = X.w;
  o.wn = X.f * nl.x + X.up * nl.y + X.sd * nl.z;
  o.lp = p; o.ln = n;
  o.tint = U.fish[ii].c.rgb;
  o.pos = F.viewProj * vec4f(X.w, 1.0);
  return o;
}
@fragment fn fs_fish(v: FV) -> @location(0) vec4f {
  let fw = length(fwidth(v.wp));
  let N = normalize(v.wn);
  let Vd = normalize(F.camPos.xyz - v.wp);
  let x = v.lp.x;
  let y = v.lp.y;
  let u = 0.5 - x;
  let side = smoothstep(0.25, 0.6, abs(v.ln.z));
  let nv = sat(abs(dot(N, Vd)));
  // silver-white belly, olive-dark back
  var base = mix(vec3f(0.7, 0.72, 0.72), vec3f(0.05, 0.065, 0.06), smoothstep(-0.01, 0.05, y));
  // neon stripe from the eye to the adipose fin; iridescent: green-cyan face on, deep blue-violet at grazing angles
  let yc = 0.032 + 0.012 * sin(u * 3.0);
  let stripe = (1.0 - smoothstep(0.014, 0.026, abs(y - yc))) * smoothstep(0.14, 0.22, u) * (1.0 - smoothstep(0.6, 0.72, u)) * side;
  let iri = mix(vec3f(0.25, 0.35, 1.0), v.tint, smoothstep(0.2, 0.85, nv));
  // red lower rear half
  let rear = smoothstep(0.44, 0.56, u) * (1.0 - smoothstep(0.8, 0.88, u)) * (1.0 - smoothstep(-0.02, 0.012, y));
  base = mix(base, U.accent.rgb, rear * 0.92);
  base = mix(base, iri, stripe);
  // scale shimmer
  let aaS = sat((0.004 / max(fw, 1e-5) - 0.5));
  base *= 1.0 + 0.08 * sin(u * 140.0) * sin(y * 140.0 + u * 70.0) * aaS * side;
  // eye: dark pupil, silver iris ring
  let ed = length(vec2f(x - 0.36, y - 0.022));
  let eyeM = smoothstep(0.35, 0.7, abs(v.ln.z));
  base = mix(base, vec3f(0.75, 0.74, 0.7), (1.0 - smoothstep(0.022, 0.027, ed)) * eyeM);
  base = mix(base, vec3f(0.01), (1.0 - smoothstep(0.012, 0.016, ed)) * eyeM);
  var s: Surf;
  s.base = base; s.rough = 0.3; s.metal = 0.0; s.cc = 0.75; s.ccr = 0.08; s.spec = 1.0;
  let sh = shadowAt(v.wp, N, v.pos.xy);
  var c = uwShade(v.wp, N, Vd, s, sh, uwCaustic(v.wp, fw));
  // the stripe glows a little in the shade; the thin belly lets light through
  let L = uwL();
  c += iri * stripe * (0.7 + 0.3 * pow(1.0 - nv, 2.0));
  c += base * F.sunColor.rgb * sat(dot(-N, L)) * 0.12 * (1.0 - smoothstep(0.0, 0.06, y)) * sh;
  return vec4f(c, 1.0);
}
`;

const TRANS_WGSL = /* wgsl */`
struct VVOut { @builtin(position) pos: vec4f };
@vertex fn vs_vol(@builtin(vertex_index) vi: u32) -> VVOut {
  var p = array<vec2f, 3>(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0));
  var o: VVOut;
  o.pos = vec4f(p[vi], 0.0, 1.0);
  return o;
}
fn wvWorld(uv: vec2f, d: f32) -> vec3f {
  let h = F.invViewProj * vec4f(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0, d, 1.0);
  return h.xyz / h.w;
}
// upward normal of the rippled surface (directional swell + capillary noise + tap rings); calmer far away
fn uwSurfN(p: vec2f, t: f32, dist: f32) -> vec3f {
  var dirs = array<vec2f, 4>(vec2f(0.8, 0.6), vec2f(-0.45, 0.89), vec2f(0.95, -0.3), vec2f(-0.2, -0.98));
  var ks = array<f32, 4>(2.3, 3.7, 6.1, 9.4);
  var am = array<f32, 4>(0.006, 0.004, 0.003, 0.002);
  var g = vec2f(0.0);
  let calm = exp(-dist / 14.0);
  for (var i = 0; i < 4; i++) {
    let k = ks[i];
    let d = dirs[i];
    let ph = dot(p, d) * k - t * sqrt(k * 9.8) * 0.35 + f32(i) * 2.1;
    g += am[i] * k * cos(ph) * d;
  }
  let q = p * 5.5;
  g += (vec2f(uwNoise2(q + vec2f(t * 0.45, t * 0.15)), uwNoise2(q * 1.37 + vec2f(4.1 - t * 0.25, 2.3 + t * 0.35))) - vec2f(0.5)) * 0.09 * calm;
  let q2 = p * 13.0;
  g += (vec2f(uwNoise2(q2 - vec2f(t * 0.6, 0.0)), uwNoise2(q2 * 1.21 + vec2f(9.0, t * 0.5))) - vec2f(0.5)) * 0.05 * calm * calm;
  for (var i = 0; i < ${MAX_RING}; i++) {
    let r = U.rings[i];
    if (r.z < 0.0) { continue; }
    let dd = p - r.xy;
    let dl = max(length(dd), 1e-3);
    let x = dl - 0.12 - r.z * 0.55;
    let env = exp(-x * x / 0.03) * exp(-r.z * 0.9) * r.w;
    g += dd / dl * cos(x * 26.0) * env;
  }
  return normalize(vec3f(-g.x * U.sky.w, 1.0, -g.y * U.sky.w));
}
// light shafts: sheets of focused light under the rippled surface, a slow drift (pattern on the surface plane)
fn uwShaftPat(p: vec2f, t: f32) -> f32 {
  let a = uwNoise2(p * 1.7 + vec2f(t * 0.05, t * 0.02));
  let b = uwNoise2(p * 3.9 - vec2f(t * 0.07, -t * 0.03));
  let c = uwNoise2(p * 0.33 + vec2f(3.0, 1.0));
  let v = a * 0.62 + b * 0.38;
  return pow(sat((v - 0.45) * 3.2), 2.0) * (0.4 + 1.8 * c);
}

@fragment fn fs_vol(v: VVOut) -> @location(0) vec4f {
  let t = F.camPos.w;
  let fc = v.pos.xy;
  let uv = fc * F.viewport.zw;
  let eye = F.camPos.xyz;
  let rd = normalize(wvWorld(uv, 1.0) - wvWorld(uv, 0.0));
  let L = uwL();
  let lvl = U.water.w;
  let tS = select(1e6, (lvl - eye.y) / rd.y, rd.y > 1e-4);
  let ins = uwInscat(rd);

  // per-sample distance to the opaque scene: silhouettes get averaged transmittance (no aliased halo)
  let ic = vec2i(fc);
  var nOp = 0.0;
  var Top = vec3f(0.0);
  var Tall = vec3f(0.0);
  var t0 = tS;
  for (var i = 0; i < ${'$'}{SAMPLES}; i++) {
    let d = textureLoad(sceneDepth, ic, i);
    var tE = tS;
    if (d < 0.9999999) {
      let tO = distance(eye, wvWorld(uv, d));
      if (tO < tS) { tE = tO; nOp += 1.0; Top += uwTrans(tO); }
    }
    if (i == 0) { t0 = tE; }
    Tall += uwTrans(min(tE, 1e4));
  }
  let ns = f32(${'$'}{SAMPLES});
  Tall /= ns;

  var body = vec3f(0.0);
  if (nOp > 0.0) {
    // resolved opaque colour minus the engine backdrop of the open samples
    let res = sampleOpaque(uv);
    let op = max(res - backdrop(rd) * (1.0 - nOp / ns), vec3f(0.0));
    body += op * (Top / nOp);
  }
  if (nOp < ns && tS < 1e5) {
    // the underside of the surface: Snell's window (the bright world above) inside the critical angle, the mirrored
    // water beyond it; ripples break the window's edge into bright fragments
    let ps = eye + rd * tS;
    let Nu = uwSurfN(ps.xz, t, tS);
    let Nd = -Nu;
    let rl = reflect(rd, Nd);
    let web = aqEdge(ps.xz * 2.2 + Nu.xz * 3.0, t * 0.6);
    let mirror = (uwInscat(rl) * 0.55 + U.up.rgb * 1.05) * (0.85 + 0.7 * exp(-web * 9.0) * exp(-tS / 10.0));
    var cs = mirror;
    let rf = refract(rd, Nd, 1.22);
    if (dot(rf, rf) > 1e-4) {
      let r = normalize(rf);
      let ct = sat(r.y);
      let fr = 0.02 + 0.98 * pow(1.0 - ct, 5.0);
      let lh = L.xz * 1.22;
      let la = vec3f(lh.x, sqrt(max(1.0 - dot(lh, lh), 0.0)), lh.y);
      let sun = pow(sat(dot(r, la)), 300.0) * 6.0 + pow(sat(dot(r, la)), 12.0) * 0.5;
      let sky = mix(U.up.rgb * 1.6, U.sky.rgb, smoothstep(0.1, 0.9, ct)) + U.sky.rgb * sun;
      cs = sky * (1.0 - fr) + mirror * fr;
    }
    body += cs * uwTrans(tS) * (1.0 - nOp / ns);
  }
  body += ins * (vec3f(1.0) - Tall);

  // light shafts: march the view ray, look up along the light to the surface pattern; rocks, kelp and fish cut them
  // (sun shadow map). Dense near the eye. Seen end-on (down the light) the pattern would add up into blobs: fade it.
  if (U.down.w > 0.0) {
    let tMax = min(t0, 16.0);
    let jit = ign(fc + vec2f(f32(i32(t * 30.0) % 64) * 5.588, 0.0));
    let STEPS = 56;
    var acc = vec3f(0.0);
    var sPrev = 0.0;
    for (var i = 0; i < STEPS; i++) {
      let x = (f32(i) + jit) / f32(STEPS);
      let s = tMax * pow(x, 1.5);
      let ds = s - sPrev;
      sPrev = s;
      let q = eye + rd * s;
      let dz = max(lvl - q.y, 0.0) / max(L.y, 0.3);
      let sp = q.xz + L.xz * dz;
      let pat = uwShaftPat(sp, t) + 0.06;
      let occ = uwSh1(q);
      acc += exp(-U.water.rgb * (dz + s) - vec3f(pow(s / U.hor.w, 1.5))) * pat * occ * ds;
    }
    let mu = dot(rd, L);
    let gg = 0.55;
    let phase = (1.0 - gg * gg) / pow(1.0 + gg * gg - 2.0 * gg * mu, 1.5) * 0.14;
    let endOn = 1.0 - 0.8 * smoothstep(0.75, 0.98, mu);
    body += acc * F.sunColor.rgb * mix(vec3f(1.0), U.up.rgb, 0.4) * U.down.w * phase * endOn;
  }
  return vec4f(body, 1.0);
}

// ── translucent fins ──
struct FinV {
  @builtin(position) pos: vec4f,
  @location(0) wp: vec3f,
  @location(1) wn: vec3f,
  @location(2) fc: vec3f,
  @location(3) tint: vec3f,
};
@vertex fn vs_fin(@builtin(instance_index) ii: u32, @location(0) p: vec3f, @location(1) n: vec3f, @location(2) uv: vec2f, @location(3) col: vec3f) -> FinV {
  let X = fishPose(ii, p, uv.x);
  var o: FinV;
  o.wp = X.w;
  o.wn = normalize(X.sd - X.f * X.g);
  o.fc = col;
  o.tint = U.fish[ii].c.rgb;
  o.pos = F.viewProj * vec4f(X.w, 1.0);
  return o;
}
@fragment fn fs_fin(v: FinV, @builtin(front_facing) ff: bool) -> @location(0) vec4f {
  var N = normalize(v.wn);
  let Vd = normalize(F.camPos.xyz - v.wp);
  if (dot(N, Vd) < 0.0) { N = -N; }
  let L = uwL();
  let ray = 0.5 + 0.5 * cos(v.fc.y * 6.2831853);
  let edge = v.fc.z;
  var col = mix(vec3f(0.78, 0.84, 0.86), v.tint * 0.6 + vec3f(0.2), 0.25);
  col = mix(col, U.accent.rgb, 0.18 * (1.0 - edge) * step(5.0, abs(v.fc.y)));
  let sh = uwSh1(v.wp);
  let dz = max(U.water.w - v.wp.y, 0.0) / max(L.y, 0.3);
  let lightT = exp(-U.water.rgb * dz * 0.9);
  let wrap = 0.35 + 0.65 * abs(dot(N, L));
  var c = col * (irradiance(N) * 0.55 + F.sunColor.rgb * wrap * 0.22 * sh) * lightT;
  let H = normalize(L + Vd);
  c += F.sunColor.rgb * pow(sat(dot(N, H)), 60.0) * 0.25 * sh * lightT;
  let dist = distance(F.camPos.xyz, v.wp);
  let Tr = uwTrans(dist);
  c = c * Tr + uwInscat(-Vd) * (vec3f(1.0) - Tr);
  let a = sat((0.16 + 0.22 * ray) * (1.0 - smoothstep(0.75, 1.0, edge) * 0.6) + 0.05);
  return vec4f(c * a, a);
}

// ── bubbles: camera-facing sphere impostors (bright rim, a highlight, see-through middle) ──
struct BV {
  @builtin(position) pos: vec4f,
  @location(0) q: vec2f,
  @location(1) wp: vec3f,
};
@vertex fn vs_bub(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> BV {
  var c = array<vec2f, 6>(vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, 1.0));
  let b = U.bub[ii];
  let right = vec3f(F.view[0][0], F.view[1][0], F.view[2][0]);
  let up = vec3f(F.view[0][1], F.view[1][1], F.view[2][1]);
  let q = c[vi];
  let wobble = vec2f(1.0 + 0.08 * sin(F.camPos.w * 11.0 + f32(ii)), 1.0 - 0.08 * sin(F.camPos.w * 11.0 + f32(ii)));
  var o: BV;
  o.wp = b.xyz + (right * q.x * wobble.x + up * q.y * wobble.y) * b.w;
  o.q = q;
  o.pos = F.viewProj * vec4f(o.wp, 1.0);
  return o;
}
@fragment fn fs_bub(v: BV) -> @location(0) vec4f {
  let r2 = dot(v.q, v.q);
  if (r2 > 1.0) { discard; }
  let nz = sqrt(1.0 - r2);
  let rim = pow(1.0 - nz, 2.2);
  let hl = 1.0 - smoothstep(0.0, 0.22, length(v.q - vec2f(-0.35, 0.4)));
  let lo = (1.0 - smoothstep(0.0, 0.35, length(v.q - vec2f(0.25, -0.45)))) * 0.35;
  let dz = max(U.water.w - v.wp.y, 0.0);
  let lightT = exp(-U.water.rgb * dz * 0.9);
  var c = (U.up.rgb * 1.4 + vec3f(0.3)) * rim * 1.1 * lightT + F.sunColor.rgb * hl * 0.6 * lightT + U.up.rgb * lo;
  let Tr = uwTrans(distance(F.camPos.xyz, v.wp));
  c = c * Tr;
  let a = sat(rim * 0.85 + hl * 0.8 + 0.04) * dot(Tr, vec3f(0.333));
  return vec4f(c, a);
}
`;

// ───────────────────────────── createAquariumWide ─────────────────────────────
export function createAquariumWide(engine, scene, opts = {}) {
  const t0 = performance.now();
  const pal = { ...AQUARIUM_WIDE_PALETTE, ...(opts.palette || {}) };
  const seed = opts.seed ?? 11;
  const detail = Math.max(0.5, Math.min(1.6, opts.detail ?? 1));
  const camera = { ...AQUARIUM_WIDE_CAMERA };
  const eye = camEye(camera);
  const env = { ...AQUARIUM_WIDE_ENV, ...(opts.env || {}) };
  const rng = E.makeNoise(seed + 3).rand;
  const rockNoise = E.makeNoise(seed + 31);

  // ── shape ──
  const floor = makeFloor(seed);
  const rocks = ROCKS.map((R, i) => slateStone(R, i, floor, rockNoise, detail));
  for (const k of rocks) if (k.top < 3) floor.mounds.push({ x: k.x, z: k.z, r: Math.max(k.sx, k.sz) * 1.5, h: 0.035 + 0.05 * Math.min(1, k.sx) });
  // the calm lower left (white title text): plain sand; carpets around the stones and in a few drifts
  const calm = (x, z) => sm(0.45, 0.0, Math.hypot((x + 1.25) / 1.15, (z + 0.35) / 1.0) - 1);
  const cn = E.makeNoise(seed + 41);
  const carpet = (x, z) => {
    let d = 0;
    for (const k of rocks) { if (k.top > 2.6) continue; const s = k.footSd(x, z); d = Math.max(d, sm(0.55, 0.05, s)); }
    d = Math.max(d, 0.9 * sm(0.6, 0.0, Math.hypot((x - 1.7) / 1.0, (z - 0.25) / 0.55) - 1));   // front right drift
    d = Math.max(d, 0.8 * sm(0.6, 0.0, Math.hypot((x + 2.9) / 0.9, (z + 1.9) / 0.6) - 1));    // mid left
    d = Math.max(d, 0.85 * sm(0.6, 0.0, Math.hypot((x - 0.2) / 2.2, (z + 2.75) / 0.5) - 1));  // in front of the forest
    d *= cl(0.55 + 0.7 * cn.fbm2(x * 1.4, z * 1.4, { octaves: 3 }));
    return cl(d) * (1 - calm(x, z));
  };
  const sand = buildSand(floor, rocks, carpet, calm, detail);
  const rockMesh = mergeAll(rocks.map((k) => k.mesh));
  const pebbles = buildPebbles(floor, rocks, rng, rockNoise, detail, calm);
  const plants = buildPlants(floor, rocks, rng, carpet, calm, detail);
  const fishBody = buildFishMesh({ ns: 40, nr: 28, fins: false });
  const fins = buildFins();
  const statics = [rockMesh, pebbles];

  // ── school (boids): drifts across the centre, over the main ridge ──
  const nFish = Math.max(0, Math.min(MAX_FISH, Math.round(opts.fish ?? 36)));
  const wn = E.makeNoise(seed + 19);
  const box = { x0: -1.2, x1: 1.4, y0: 0.7, y1: 1.95, z0: -2.0, z1: 0.0 };
  const fish = [];
  for (let i = 0; i < nFish; i++) {
    const a = rng() * Math.PI * 2;
    fish.push({ p: [(rng() - 0.5) * 1.0, 1.36 + (rng() - 0.5) * 0.3, -1.05 + (rng() - 0.5) * 0.6],
      v: [Math.cos(a) * 0.15, 0, Math.sin(a) * 0.15], h: [Math.cos(a), 0, Math.sin(a)],
      ph: rng() * 6.28, s: 0.18 + 0.05 * rng(), tone: 0.88 + 0.24 * rng(), scare: 0 });
  }
  const school = { fish, speed: [0.08, 0.26], scare: 0 };
  const obst = rocks.filter((k) => k.top < 3).map((k) => ({ c: k.c, r: k.r }));
  const stepBoids = (t, dt) => {
    const R2 = 0.5 * 0.5, SEP = 0.2;
    const goal = [0.12 + 0.3 * Math.sin(t * 0.083) + 0.1 * Math.sin(t * 0.21 + 1), 1.36 + 0.1 * Math.sin(t * 0.13 + 0.4), -1.05 + 0.25 * Math.sin(t * 0.061 + 2.0)];
    for (let i = 0; i < fish.length; i++) {
      const f = fish[i], p = f.p;
      const ali = [0, 0, 0], coh = [0, 0, 0], sep = [0, 0, 0];
      let cnt = 0;
      for (let j = 0; j < fish.length; j++) {
        if (j === i) continue;
        const q = fish[j].p, dx = p[0] - q[0], dy = p[1] - q[1], dz = p[2] - q[2], d2 = dx * dx + dy * dy + dz * dz;
        if (d2 > R2) continue;
        cnt++;
        ali[0] += fish[j].v[0]; ali[1] += fish[j].v[1]; ali[2] += fish[j].v[2];
        coh[0] += q[0]; coh[1] += q[1]; coh[2] += q[2];
        if (d2 < SEP * SEP) { const k = 1 / Math.max(d2, 1e-4) * 0.011; sep[0] += dx * k; sep[1] += dy * k; sep[2] += dz * k; }
      }
      const calmK = 1 - Math.min(1, f.scare);
      const acc = [0, 0, 0];
      if (cnt) for (let c = 0; c < 3; c++) acc[c] += ((ali[c] / cnt - f.v[c]) * 1.1 + (coh[c] / cnt - p[c]) * 0.8) * (0.25 + 0.75 * calmK);
      for (let c = 0; c < 3; c++) acc[c] += sep[c] * 2.2 + (goal[c] - p[c]) * 0.55 * calmK;
      acc[0] += 0.06 * wn.simplex3(i * 7.1, t * 0.35, 0); acc[2] += 0.06 * wn.simplex3(i * 7.1, t * 0.35, 5); acc[1] += 0.02 * wn.simplex3(i * 7.1, t * 0.3, 9);
      // soft box
      const push = (v, lo, hi, c) => { if (v < lo + 0.25) acc[c] += (lo + 0.25 - v) * 4; if (v > hi - 0.25) acc[c] -= (v - hi + 0.25) * 4; };
      push(p[0], box.x0, box.x1, 0); push(p[1], box.y0, box.y1, 1); push(p[2], box.z0, box.z1, 2);
      const lo = floor.H(p[0], p[2]) + 0.25;
      if (p[1] < lo + 0.08) acc[1] += (lo + 0.08 - p[1]) * 16;
      for (const rk of obst) {
        const dx = p[0] - rk.c[0], dy = p[1] - rk.c[1], dz = p[2] - rk.c[2], d = Math.hypot(dx, dy, dz) || 1, m = rk.r + 0.16;
        if (d < m) { const k = (m - d) * 14 / d; acc[0] += dx * k; acc[1] += dy * k * 0.7; acc[2] += dz * k; }
      }
      if (f.flee) { for (let c = 0; c < 3; c++) acc[c] += f.flee[c] * 3 * Math.min(1, f.scare); }
      f.a = acc;
    }
    for (const f of fish) {
      const v = f.v, p = f.p;
      for (let c = 0; c < 3; c++) v[c] += f.a[c] * dt;
      let sp = Math.hypot(v[0], v[1], v[2]) || 1e-3;
      const hiS = school.speed[1] * (1 + 2.2 * Math.min(1, f.scare));
      const lim = Math.max(school.speed[0], Math.min(hiS, sp));
      for (let c = 0; c < 3; c++) v[c] *= lim / sp;
      sp = lim;
      const vyMax = 0.35 * sp; if (Math.abs(v[1]) > vyMax) v[1] = Math.sign(v[1]) * vyMax;
      for (let c = 0; c < 3; c++) p[c] += v[c] * dt;
      p[1] = Math.max(floor.H(p[0], p[2]) + 0.2, Math.min(DW.level - 0.3, p[1]));
      const k = 1 - Math.exp(-dt * 6), hv = V.norm([v[0], v[1], v[2]]);
      f.h = V.norm([f.h[0] + (hv[0] - f.h[0]) * k, f.h[1] + (hv[1] - f.h[1]) * k, f.h[2] + (hv[2] - f.h[2]) * k]);
      f.ph += dt * (7 + sp * 45);
      f.scare = Math.max(0, f.scare - dt * 0.6);
      if (f.scare <= 0) f.flee = null;
    }
  };
  for (let i = 0; i < 360; i++) stepBoids(i / 60, 1 / 60);   // the school has formed by the first frame

  // ── bubbles: tap bursts and a slow stream of oxygen pearls behind the main stone ──
  const bubbles = [], rings = [];
  const bn = E.makeNoise(seed + 59), brnd = () => bn.rand();
  const emit = (p, n, spread, rMax = 0.022) => {
    for (let i = 0; i < n; i++) {
      if (bubbles.length >= MAX_BUB) bubbles.shift();
      bubbles.push({ p: [p[0] + (brnd() - 0.5) * spread, p[1] + brnd() * spread * 0.5, p[2] + (brnd() - 0.5) * spread], r: 0.005 + rMax * brnd() ** 2, ph: brnd() * 6.28, life: -brnd() * 0.25 * Math.min(1, n / 8) });
    }
  };
  const pearlAt = [rocks[0].x + 0.18, rocks[0].top - 0.12, rocks[0].z - 0.12];
  let pearlT = 0;
  const stepBubbles = (dt) => {
    for (let i = bubbles.length - 1; i >= 0; i--) {
      const b = bubbles[i];
      b.life += dt;
      if (b.life < 0) continue;
      b.p[1] += (0.16 + b.r * 9) * dt;
      b.p[0] += Math.sin(b.life * 8 + b.ph) * 0.05 * dt;
      b.p[2] += Math.cos(b.life * 7 + b.ph) * 0.05 * dt;
      if (b.p[1] > DW.level - b.r) {
        if (b.r > 0.01) { if (rings.length >= MAX_RING) rings.shift(); rings.push({ x: b.p[0], z: b.p[2], age: 0, a: 0.04 + b.r * 1.2 }); }
        bubbles.splice(i, 1);
      }
    }
    for (let i = rings.length - 1; i >= 0; i--) { rings[i].age += dt; if (rings[i].age > 5) rings.splice(i, 1); }
    if (opts.pearls !== false) { pearlT -= dt; if (pearlT <= 0) { pearlT = 0.7 + 0.9 * brnd(); emit(pearlAt, 1, 0.03, 0.006); } }
  };

  // ── GPU resources ──
  const dev = engine.device;
  const NF = 68 + MAX_RING * 4 + MAX_BUB * 4 + MAX_FISH * 12;
  const Ub = new Float32Array(NF);
  const ubuf = dev.createBuffer({ label: 'aquarium-wide', size: Ub.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const ab = opts.absorption ?? 1, hz = opts.haze ?? 1;
  const C = (k) => E.color(pal[k]);
  Ub.set([0.085 * ab, 0.032 * ab, 0.021 * ab, DW.level], 0);
  Ub.set([...C('horizon'), 12.5 / Math.max(0.2, hz)], 4);
  Ub.set([...C('up'), opts.caustics ?? 1], 8);
  Ub.set([...C('down'), opts.shafts ?? 1], 12);
  const sky = C('sky');
  Ub.set([sky[0] * 1.25, sky[1] * 1.25, sky[2] * 1.25, 3.2 * (opts.ripple ?? 1)], 16);
  Ub.set([nFish, 0.07, opts.sway ?? 1, 0], 20);
  ['kelp', 'kelpTip', 'grass', 'grassTip', 'sand', 'sandDark', 'slate', 'slateWarm', 'algae', 'fish', 'accent'].forEach((k, i) => Ub.set([...C(k), 0], 24 + i * 4));
  const stripe = C('fish');
  const OR = 68, OB = OR + MAX_RING * 4, OF = OB + MAX_BUB * 4;
  const writeLife = () => {
    Ub[23] = bubbles.length;
    for (let i = 0; i < MAX_RING; i++) { const r = rings[i]; Ub.set(r ? [r.x, r.z, r.age, r.a] : [0, 0, -1, 0], OR + i * 4); }
    let nb = 0;
    for (const b of bubbles) { if (b.life < 0) continue; Ub.set([b.p[0], b.p[1], b.p[2], b.r], OB + nb * 4); nb++; }
    Ub[23] = nb;
    fish.forEach((f, i) => Ub.set([f.p[0], f.p[1], f.p[2], f.s, f.h[0], f.h[1], f.h[2], f.ph, stripe[0] * f.tone, stripe[1] * f.tone, stripe[2] * f.tone, Math.hypot(...f.v)], OF + i * 12));
    dev.queue.writeBuffer(ubuf, 0, Ub);
  };
  writeLife();

  const S = GPUShaderStage;
  const layout1 = dev.createBindGroupLayout({ label: 'aquarium-wide', entries: [{ binding: 0, visibility: S.VERTEX | S.FRAGMENT, buffer: { type: 'uniform' } }] });
  const bg1 = dev.createBindGroup({ layout: layout1, entries: [{ binding: 0, resource: { buffer: ubuf } }] });

  let pipes = null, disposed = false;
  const report = (m) => { E.gpuErrors.push('aquarium-wide: ' + m); console.error('[aquarium-wide] ' + m); };
  const compile = async (label, code) => {
    const mod = dev.createShaderModule({ label, code });
    const info = await mod.getCompilationInfo();
    let bad = false;
    for (const m of info.messages) { const s = `${label} wgsl ${m.type} L${m.lineNum}:${m.linePos} ${m.message}`; if (m.type === 'error') { bad = true; report(s); } else console.warn('[aquarium-wide] ' + s); }
    return bad ? null : mod;
  };
  const SAMPLES = engine.formats.sampleCount || 4;
  const ready = (async () => {
    const trans = TRANS_WGSL.replaceAll('${SAMPLES}', String(SAMPLES));
    const [mO, mT, mS] = await Promise.all([
      compile('aquarium-wide-opaque', E.WGSL.frame + AQ_NOISE_WGSL + DECL_WGSL + COMMON_WGSL + OPAQUE_WGSL),
      compile('aquarium-wide-water', E.WGSL.frame + E.WGSL.trans + AQ_NOISE_WGSL + DECL_WGSL + COMMON_WGSL + trans),
      compile('aquarium-wide-shadow', E.WGSL.frameStruct + DECL_WGSL + SHADOW_WGSL),
    ]);
    if (!mO || !mT || !mS) return false;
    const color = engine.formats.color, ms = { count: SAMPLES }, depth = engine.formats.depth;
    const vbuf = [E.VERTEX_LAYOUT], posOnly = [{ arrayStride: 44, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }] }];
    const oL = dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.frame, layout1] });
    const tL = dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.frame, layout1, engine.layouts.trans] });
    const sL = dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.shadowFrame, layout1] });
    const premul = { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' }, alpha: { srcFactor: 'zero', dstFactor: 'one', operation: 'add' } };
    const oD = { format: depth, depthWriteEnabled: true, depthCompare: 'less' };
    const tD = { format: depth, depthWriteEnabled: false, depthCompare: 'less' };
    const shD = { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'less', depthBias: 2, depthBiasSlopeScale: 2.0 };
    const op = (label, vs, fs, cull) => dev.createRenderPipelineAsync({ label, layout: oL, vertex: { module: mO, entryPoint: vs, buffers: vbuf },
      fragment: { module: mO, entryPoint: fs, targets: [{ format: color }] }, primitive: { cullMode: cull }, depthStencil: oD, multisample: ms });
    const sh = (label, vs, bufs) => dev.createRenderPipelineAsync({ label, layout: sL, vertex: { module: mS, entryPoint: vs, buffers: bufs }, primitive: { cullMode: 'none' }, depthStencil: shD });
    dev.pushErrorScope('validation');
    let out = null;
    try {
      const [sandP, rockP, plantP, fishP, shStatic, shPlant, shFish, vol, finP, bubP] = await Promise.all([
        op('aquarium-wide-sand', 'vs_static', 'fs_sand', 'back'),
        op('aquarium-wide-rock', 'vs_static', 'fs_rock', 'back'),
        op('aquarium-wide-plant', 'vs_plant', 'fs_plant', 'none'),
        dev.createRenderPipelineAsync({ label: 'aquarium-wide-fish', layout: oL, vertex: { module: mO, entryPoint: 'vs_fish', buffers: vbuf },
          fragment: { module: mO, entryPoint: 'fs_fish', targets: [{ format: color }] }, primitive: { cullMode: 'back' }, depthStencil: oD, multisample: ms }),
        sh('aquarium-wide-sh-static', 'vs_sh_static', posOnly),
        sh('aquarium-wide-sh-plant', 'vs_sh_plant', vbuf),
        sh('aquarium-wide-sh-fish', 'vs_sh_fish', vbuf),
        dev.createRenderPipelineAsync({ label: 'aquarium-wide-volume', layout: tL, vertex: { module: mT, entryPoint: 'vs_vol', buffers: [] },
          fragment: { module: mT, entryPoint: 'fs_vol', targets: [{ format: color }] }, primitive: { cullMode: 'none' },
          depthStencil: { format: depth, depthWriteEnabled: false, depthCompare: 'always' }, multisample: ms }),
        dev.createRenderPipelineAsync({ label: 'aquarium-wide-fins', layout: tL, vertex: { module: mT, entryPoint: 'vs_fin', buffers: vbuf },
          fragment: { module: mT, entryPoint: 'fs_fin', targets: [{ format: color, blend: premul }] }, primitive: { cullMode: 'none' }, depthStencil: tD, multisample: ms }),
        dev.createRenderPipelineAsync({ label: 'aquarium-wide-bubbles', layout: tL, vertex: { module: mT, entryPoint: 'vs_bub', buffers: [] },
          fragment: { module: mT, entryPoint: 'fs_bub', targets: [{ format: color, blend: premul }] }, primitive: { cullMode: 'none' }, depthStencil: tD, multisample: ms }),
      ]);
      out = { sandP, rockP, plantP, fishP, shStatic, shPlant, shFish, vol, finP, bubP };
    } catch (e) { report('pipeline ' + (e.message || e)); }
    const err = await dev.popErrorScope();
    if (err) { report('pipeline ' + err.message); return false; }
    if (!out || disposed) return false;
    pipes = out;
    scene.changed();
    return true;
  })();

  const uploaded = new Set();
  const draw = (p, mesh, inst = 1) => { const g = engine.upload(mesh); uploaded.add(mesh); p.setVertexBuffer(0, g.vb); p.setIndexBuffer(g.ib, 'uint32'); p.drawIndexed(g.count, inst); };
  const prevShadow = scene.onShadow, prevOpaque = scene.onOpaque, prevTrans = scene.onTransparent;
  const onShadow = (ctx) => {
    if (prevShadow) prevShadow(ctx);
    if (!pipes || disposed) return;
    const p = ctx.pass;
    p.setBindGroup(0, ctx.bindGroups.shadowFrame); p.setBindGroup(1, bg1);
    p.setPipeline(pipes.shStatic); for (const m of statics) draw(p, m);
    p.setPipeline(pipes.shPlant); draw(p, plants.mesh);
    if (fish.length) { p.setPipeline(pipes.shFish); draw(p, fishBody, fish.length); }
  };
  const onOpaque = (ctx) => {
    if (prevOpaque) prevOpaque(ctx);
    if (!pipes || disposed) return;
    const p = ctx.pass;
    p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, bg1);
    p.setPipeline(pipes.rockP); for (const m of statics) draw(p, m);
    p.setPipeline(pipes.plantP); draw(p, plants.mesh);
    if (fish.length) { p.setPipeline(pipes.fishP); draw(p, fishBody, fish.length); }
    p.setPipeline(pipes.sandP); draw(p, sand);
  };
  const onTransparent = (ctx) => {
    if (prevTrans) prevTrans(ctx);
    if (!pipes || disposed) return;
    const p = ctx.pass;
    p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, bg1); p.setBindGroup(2, ctx.bindGroups.trans);
    p.setPipeline(pipes.vol); p.draw(3);
    if (fish.length) { p.setPipeline(pipes.finP); draw(p, fins, fish.length); }
    const nb = Ub[23];
    if (nb > 0) { p.setPipeline(pipes.bubP); p.draw(6, nb); }
  };
  scene.onShadow = onShadow; scene.onOpaque = onOpaque; scene.onTransparent = onTransparent;
  const prevFit = scene.shadow.fit, prevEnabled = scene.shadow.enabled;
  scene.shadow.fit = { center: [0.4, 0.9, -2.3], radius: 6.2 };
  scene.shadow.enabled = true;
  if (opts.environment !== false) scene.setEnvironment(env);

  // ── per-frame ──
  let lastT = null;
  const update = (t, dt) => {
    if (disposed || t === lastT) return;
    if (dt == null) dt = lastT == null ? 1 / 60 : t - lastT;
    lastT = t;
    let rem = Math.min(Math.max(dt, 0), 0.1);
    while (rem > 1e-6) { const h = Math.min(rem, 1 / 60); stepBoids(t, h); stepBubbles(h); rem -= h; }
    writeLife();
  };
  const prevUpdate = scene.update;
  if (opts.autoUpdate !== false) scene.update = (t, dt) => { if (prevUpdate) prevUpdate(t, dt); update(t, dt); };

  // ── pointer: the school bolts away from the tap ray; a burst of bubbles rises from what the ray hits ──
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
  const burst = (p) => { emit(p, 26, 0.07); scene.changed(); };
  const scatter = (o, d) => {
    let hit = 0;
    for (const f of fish) {
      const w = V.sub(f.p, o), s = Math.max(0, V.dot(w, d)), c = V.add(o, V.scale(d, s)), away = V.sub(f.p, c), dist = V.len(away);
      if (dist > 0.9) continue;
      const dir = dist > 1e-4 ? V.scale(away, 1 / dist) : [0, 1, 0];
      const k = 1 - dist / 0.9;
      f.flee = dir; f.scare = Math.max(f.scare, 0.6 + 1.2 * k);
      for (let c2 = 0; c2 < 3; c2++) f.v[c2] += dir[c2] * 0.9 * k;
      hit++;
    }
    scene.changed();
    return hit;
  };
  const onPointer = (e, vp) => {
    if (disposed || !vp || !e || (e.type && !/^(pointerdown|pointerup|click)$/.test(e.type))) return false;
    const ray = pickRay(e, vp); if (!ray) return false;
    const { o, d } = ray;
    scatter(o, d);
    let at = null;
    for (let s = 0.05; s < 14; s += 0.01) {
      const p = V.add(o, V.scale(d, s));
      if (p[1] > DW.level - 0.05) break;
      if (p[1] < floor.H(p[0], p[2]) + 0.01 || obst.some((k) => V.len(V.sub(p, k.c)) < k.r * 0.8)) { at = V.add(o, V.scale(d, s - 0.03)); break; }
    }
    if (!at) at = V.add(o, V.scale(d, 2.6));
    if (at[1] > DW.level - 0.2) at[1] = DW.level - 0.2;
    burst(at);
    vp.invalidate?.();
    return !!opts.capturePointer;
  };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    if (scene.onShadow === onShadow) scene.onShadow = prevShadow || null;
    if (scene.onOpaque === onOpaque) scene.onOpaque = prevOpaque || null;
    if (scene.onTransparent === onTransparent) scene.onTransparent = prevTrans || null;
    if (opts.autoUpdate !== false && scene.update) scene.update = prevUpdate || null;
    scene.shadow.fit = prevFit; scene.shadow.enabled = prevEnabled;
    ubuf.destroy();
    const cache = engine._meshes;
    for (const m of uploaded) { const g = cache && cache.get && cache.get(m); if (g) { g.vb.destroy(); g.ib.destroy(); cache.delete(m); } }
    uploaded.clear();
    scene.changed();
  };

  const meshes = [sand, rockMesh, pebbles, plants.mesh, fishBody, fins];
  const vcount = (m) => m.positions.length / 3;
  const stats = {
    vertices: meshes.reduce((s, m) => s + vcount(m), 0),
    drawnVertices: vcount(sand) + vcount(rockMesh) + vcount(pebbles) + vcount(plants.mesh) + (vcount(fishBody) + vcount(fins)) * nFish,
    triangles: meshes.reduce((s, m) => s + m.indices.length / 3, 0),
    rocks: rocks.length, plantBlades: plants.blades, fish: nFish, lights: 0,
    windingErrors: meshes.map(windingAgrees).join('/'),
    buildMs: Math.round(performance.now() - t0),
  };
  return { update, onPointer, burst, scatter, dispose, ready, stats, camera, viewport: { ...AQUARIUM_WIDE_VIEWPORT }, items: [], school, rocks, dims: DW };
}

/** Internals for offline checks (no GPU needed). */
export const _aquariumWideInternal = { makeFloor, buildSand, slateStone, buildPebbles, buildPlants, buildFins, windingAgrees, ROCKS, DECL_WGSL, COMMON_WGSL, OPAQUE_WGSL, TRANS_WGSL, SHADOW_WGSL };
