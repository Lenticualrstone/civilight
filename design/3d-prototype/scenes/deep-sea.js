// Civilight 3D prototype — biome preset "심해" (deep sea).
// A full-height rounded-square CUBE (height = width = depth = 2.3, same footprint as the coast) completely filled with
// dark abyssal water right to the top: like the aquarium, an exception to the shallow-block rule. No plinth, only a
// soft contact shadow: a sparse silt floor with a hydrothermal vent field (a tall black-smoker chimney and a small one,
// ember-lit mouths, bacterial mats, a tube-worm cluster, a few basalt boulders), clear glass-like water sides, a water
// column that darkens with depth (cold blue under the surface, near black at the floor), a faint cold top light, and
// bioluminescent jellyfish hanging at different depths + drifting specks through the whole column (emissive, additive,
// paired point lights so their glow pools on nearby silt). The vent plume is drawn inside the water shader:
// dark smoke + heat shimmer that bends the floor seen through it, fading out as it rises.
//
//   import { createDeepSea, DEEP_SEA_DIMS } from './scenes/deep-sea.js';
//   const deep = createDeepSea(engine, scene, { jellies: 3, palette: { jellies: ['#7FE6FF', '#A9A4FF', '#8CFFD9'] } });
//   deep.setGlow(1.2); deep.setJellyColors(['#FF9ED8']); deep.dispose();
//
// createDeepSea wires scene.update (chained) unless opts.autoUpdate === false; then call deep.update(t, dt) yourself.
// Motion (jelly pulse, specks, plume) only runs while the viewport renders; make it live (engine.focus(vp)).

import * as E from '../engine.js';
import { COAST_DIMS } from './coast.js';

const V = E.vec3;

// ───────────────────────────── layout (world units) ─────────────────────────────
export const DEEP_SEA_DIMS = {
  // same footprint as the coast card; full cube: height = width = depth (water fills it to the very top)
  slab: COAST_DIMS.slab,   // { width: 2.3, depth: 2.3, radius: 0.24 }
  base: COAST_DIMS.base,   // block bottom y
  height: COAST_DIMS.slab.width,   // 2.3
  level: COAST_DIMS.slab.width,    // water surface = cube top, above the block bottom
  nx: 96, nz: 96,          // floor / water grid
};

export const DEEP_SEA_PALETTE = {
  water: '#1F5F94',     // colour light keeps after ~1 unit of water: clear, cold blue (red dies first)
  depth: '#0A2744',     // in-scatter colour of a long path (deep = cold navy, never grey)
  silt: '#5B6068', siltDark: '#43474E',
  mat: '#B7AF94',       // bacterial mats around the vents
  rust: '#7A4E33',      // iron staining at the chimney feet
  cut: '#262A31',       // clean cut on the block sides (no strata)
  rock: '#34383F',
  chimney: '#2D2926', chimneyRust: '#6E4428', crust: '#A8A290',
  ember: '#FF6A2C',
  worm: '#E4DDCB', plume: '#B3222F',
  jellies: ['#7FE6FF', '#A9A4FF', '#8CFFD9', '#FFA8E0'],
  spark: '#6FD8FF',     // bioluminescent specks
  floor: '#0C141E',     // unseen floor around the block
};

export const DEEP_SEA_ENV = {
  skyTop: '#050C17', skyHorizon: '#0F2034', ground: '#04080E',
  sunDir: [0.25, 0.94, 0.22], sunColor: '#B8D2FF', sunIntensity: 1.4,   // faint, cold top light
  ambient: 0.7, softbox: 0.55, fog: 0.025, fogColor: '#0A1726',
};

// vents: x, z (block-local), chimney height, base radius, plume radius
const VENTS = [[-0.22, -0.14, 0.62, 0.16, 0.042], [0.2, -0.42, 0.3, 0.1, 0.026]];
// boulders: x, z, radius, vertical squash
const ROCKS = [[0.62, 0.18, 0.14, 0.6], [0.46, 0.44, 0.075, 0.7], [-0.66, 0.5, 0.16, 0.55], [-0.8, -0.6, 0.1, 0.65], [0.74, -0.74, 0.12, 0.5], [0.1, 0.62, 0.06, 0.6]];
// jelly homes: x, y above block bottom, z, bell radius (world) — hung at different depths through the column
const JELLY_HOMES = [[0.42, 1.12, 0.3, 0.17], [-0.46, 1.72, 0.38, 0.15], [0.36, 1.86, -0.46, 0.13], [0.62, 0.66, -0.12, 0.12]];

// ───────────────────────────── helpers ─────────────────────────────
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
const cl = (x) => Math.max(0, Math.min(1, x));
const sm = (a, b, x) => { const t = cl((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

// ───────────────────────────── floor shape ─────────────────────────────
function makeShape(seed) {
  const n = E.makeNoise(seed);
  const height = (x, z) => {   // y above the block bottom: a low silt floor, mounded under the vents
    let y = 0.085 + 0.016 * n.fbm2(x * 1.6 + 3, z * 1.6, { octaves: 4 }) + 0.005 * n.fbm2(x * 7, z * 7 + 9, { octaves: 2 });
    for (const [vx, vz, , vr] of VENTS) { const d2 = (x - vx) ** 2 + (z - vz) ** 2; y += 0.34 * vr * Math.exp(-d2 / (vr * vr * 5)); }
    return y;
  };
  return { height, noise: n };
}

/** Linear floor colours of the palette (silt, dark silt, mats, rust). */
export function floorColors(pal) { return { silt: E.color(pal.silt), siltD: E.color(pal.siltDark), mat: E.color(pal.mat), rust: E.color(pal.rust) }; }
/**
 * Floor colour at (x, z): silt with darker patches, bacterial mats and rust near the vents (linear rgb). Shared with
 * the extended scene: vents (default the block's) and detail (fades the fine grain on large far cells).
 */
export function floorColor(shape, fc, x, z, vents = VENTS, detail = 1) {
  const nse = shape.noise;
  let c = mix3(fc.silt, fc.siltD, sm(-0.1, 0.45, nse.fbm2(x * 2.4 + 17, z * 2.4, { octaves: 3 })));
  for (const [vx, vz, , vr] of vents) {
    const d = Math.hypot(x - vx, z - vz);
    if (d > vr * 4.2 && d > vr * 1.9) continue;
    const near = 1 - sm(vr * 1.6, vr * 4.2, d);
    const patch = sm(-0.05, 0.3, nse.fbm2(x * 9 + vx * 5, z * 9, { octaves: 3 }));
    c = mix3(c, fc.mat, near * patch * 0.85);
    c = mix3(c, fc.rust, (1 - sm(vr * 0.9, vr * 1.9, d)) * 0.8);
  }
  const g = 1 + 0.06 * nse.value2(x * 26, z * 26) * detail;
  return [c[0] * g, c[1] * g, c[2] * g];
}

function buildBlock(shape, pal) {
  const { slab, nx, nz, level, base } = DEEP_SEA_DIMS;
  const hw = slab.width / 2, hd = slab.depth / 2, r = slab.radius;
  const dx = slab.width / nx, dz = slab.depth / nz;
  const H = shape.height, nse = shape.noise;
  const col = (k) => E.color(pal[k]);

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

  // floor surface: silt with darker patches, bacterial mats and rust near the vents
  const fc = floorColors(pal);
  const TP = [], TN = [], TU = [], TC = [];
  const e = dx * 0.7;
  for (let k = 0; k < gx.length; k++) {
    const x = gx[k], z = gz[k], y = H(x, z);
    const n = V.norm([-(H(x + e, z) - H(x - e, z)) / (2 * e), 1, -(H(x, z + e) - H(x, z - e)) / (2 * e)]);
    TP.push(x, y, z); TN.push(...n); TU.push((x + hw) / slab.width, (z + hd) / slab.depth);
    TC.push(...floorColor(shape, fc, x, z));
  }
  const TI = quadIdx.slice();
  orient(TP, TI, () => [0, 1, 0]);
  const terrain = rawMesh(TP, TN, TU, TC, TI);

  // block sides below the floor: one clean cut colour, blending into the floor colour right at the rim
  const cutC = col('cut');
  const SP = [], SN = [], SU = [], SC = [], SI = [];
  const R = ring.length, ROWS = 6;
  for (let k = 0; k < R; k++) {
    const q = ring[k], x = gx[q], z = gz[q], n = rrNormal(x, z, hw, hd, r), top = H(x, z);
    const surf = [TC[q * 3], TC[q * 3 + 1], TC[q * 3 + 2]];
    for (let j = 0; j <= ROWS; j++) {
      const y = top * (1 - j / ROWS);
      const g = (0.88 + 0.12 * y / top) * (1 + 0.03 * nse.value2(x * 40 + z * 31, y * 55));
      SP.push(x, y, z); SN.push(...n); SU.push(k / R, y / top);
      SC.push(...mix3(surf, [cutC[0] * g, cutC[1] * g, cutC[2] * g], cl((top - y) / 0.012)));
    }
  }
  const RS = ROWS + 1;
  for (let k = 0; k < R; k++) {
    const a = k * RS, b = ((k + 1) % R) * RS;
    for (let j = 0; j < ROWS; j++) SI.push(a + j, a + j + 1, b + j + 1, a + j, b + j + 1, b + j);
  }
  orient(SP, SI, (a, b, c) => [SN[a * 3] + SN[b * 3] + SN[c * 3], 0, SN[a * 3 + 2] + SN[b * 3 + 2] + SN[c * 3 + 2]]);
  const capStart = SP.length / 3, capI = [], capC = cutC.map((v) => v * 0.6);
  SP.push(0, 0, 0); SN.push(0, -1, 0); SU.push(0.5, 0.5); SC.push(...capC);
  for (let k = 0; k < R; k++) { const q = ring[k]; SP.push(gx[q], 0, gz[q]); SN.push(0, -1, 0); SU.push(0, 0); SC.push(...capC); }
  for (let k = 0; k < R; k++) capI.push(capStart, capStart + 1 + k, capStart + 1 + ((k + 1) % R));
  orient(SP, capI, () => [0, -1, 0]);
  SI.push(...capI);
  const skirt = rawMesh(SP, SN, SU, SC, SI);

  // water: flat top grid (colour.x = 1) + clear side walls from the surface down to the floor (colour.y = 1). World coords.
  const wl = base + level;
  const WP = [], WN = [], WU = [], WC = [];
  for (let k = 0; k < gx.length; k++) { WP.push(gx[k], wl, gz[k]); WN.push(0, 1, 0); WU.push(0, 0); WC.push(1, 0, 0); }
  const WI = quadIdx.slice();
  orient(WP, WI, () => [0, 1, 0]);
  const wallStart = WP.length / 3, wallI = [];
  for (let k = 0; k < R; k++) {
    const q = ring[k], x = gx[q], z = gz[q], n = rrNormal(x, z, hw, hd, r);
    WP.push(x, wl, z, x, base + H(x, z), z); WN.push(...n, ...n); WU.push(0, 0, 0, 0); WC.push(1, 1, 0, 0, 1, 0);
  }
  for (let k = 0; k < R; k++) { const a = wallStart + k * 2, b = wallStart + ((k + 1) % R) * 2; wallI.push(a, a + 1, b + 1, a, b + 1, b); }
  orient(WP, wallI, (a, b, c) => [WN[a * 3] + WN[b * 3] + WN[c * 3], 0, WN[a * 3 + 2] + WN[b * 3 + 2] + WN[c * 3 + 2]]);
  WI.push(...wallI);
  const sea = rawMesh(WP, WN, WU, WC, WI);
  return { terrain, skirt, sea, hw, hd, r };
}

// ───────────────────────────── vent field ─────────────────────────────
function buildChimney(height, r0, seed, pal) {
  const n = E.makeNoise(seed);
  const rTop = r0 * 0.36, NS = 26;
  const prof = [[0, -0.03], [r0 * 1.2, -0.03]];
  for (let i = 0; i <= NS; i++) {
    const u = i / NS;
    const rr = (r0 + (rTop - r0) * Math.pow(u, 0.8)) * (1 + 0.12 * Math.sin(u * 17 + seed) + 0.07 * Math.sin(u * 43 + seed * 2));
    prof.push([rr * (i === 0 ? 1.15 : 1), height * u]);
  }
  prof.push([rTop * 0.8, height + 0.004], [rTop * 0.55, height - 0.004], [rTop * 0.5, height - 0.03]);
  const SEG = 40, NP = prof.length;
  const m = E.lathe(prof, { segments: SEG });
  const P = m.positions;
  for (let k = 0; k < P.length; k += 3) {
    const x = P[k], y = P[k + 1], z = P[k + 2], rr = Math.hypot(x, z);
    if (rr < 1e-4 || y > height - 0.006) continue;
    const s = 1 + 0.2 * n.simplex3(x * 24, y * 24, z * 24) + 0.09 * n.simplex3(x * 70 + 5, y * 70, z * 70);
    P[k] = x * s; P[k + 2] = z * s;
  }
  E.computeNormals(m);
  // weld the lathe seam normals (column 0 and column SEG share positions)
  const Nn = m.normals;
  for (let i = 0; i < NP; i++) {
    const a = i * 3, b = (SEG * NP + i) * 3;
    const v = V.norm([Nn[a] + Nn[b], Nn[a + 1] + Nn[b + 1], Nn[a + 2] + Nn[b + 2]]);
    Nn[a] = Nn[b] = v[0]; Nn[a + 1] = Nn[b + 1] = v[1]; Nn[a + 2] = Nn[b + 2] = v[2];
  }
  const dark = E.color(pal.chimney), rust = E.color(pal.chimneyRust), crust = E.color(pal.crust);
  const C = m.colors;
  for (let k = 0; k < P.length; k += 3) {
    const x = P[k], y = P[k + 1], z = P[k + 2], u = cl(y / height);
    let c = mix3(dark, rust, sm(0.1, 0.65, n.fbm3(x * 30, y * 9, z * 30, { octaves: 3 })) * 0.75);
    c = mix3(c, crust, sm(0.15, 0.6, n.simplex3(x * 50 + 3, y * 50, z * 50)) * sm(0.55, 0.95, u) * 0.55);
    if (y > height - 0.008 && Math.hypot(x, z) < rTop * 0.6) c = dark.map((v) => v * 0.4);   // sooty mouth
    C[k] = c[0]; C[k + 1] = c[1]; C[k + 2] = c[2];
  }
  const ember = E.lathe([[rTop * 0.58, height - 0.012], [0, height - 0.012]], { segments: 20 })   // outer -> centre: faces up;
  return { body: m, ember, top: height };
}

function buildWorms(shape, pal, seed, vent = VENTS[0]) {
  const n = E.makeNoise(seed);
  const [vx, vz, , vr] = vent;
  const tubes = [], plumes = [];
  const tip = E.icosphere({ radius: 0.0095, detail: 1 });
  for (let k = 0; k < 30; k++) {
    const a = 0.9 + n.rand() * 1.7, d = vr * 1.45 + n.rand() * 0.08;
    const x = vx + Math.cos(a) * d, z = vz + Math.sin(a) * d, y0 = shape.height(x, z) - 0.006;
    const h = 0.05 + n.rand() * 0.06, lean = 0.008 + n.rand() * 0.016;
    const ox = Math.cos(a) * lean, oz = Math.sin(a) * lean;
    const top = [x + ox, y0 + h, z + oz];
    tubes.push(E.tube([[x, y0, z], [x + ox * 0.3, y0 + h * 0.55, z + oz * 0.3], top], 0.0055, { radialSegments: 6, segments: 6, caps: true }));
    plumes.push(E.transformMesh(tip, E.mat4.trs([top[0], top[1] + 0.006, top[2]], [0, a, 0], [1, 1.5, 1])));
  }
  return { tubes: E.mergeMeshes(tubes), plumes: E.mergeMeshes(plumes) };
}

// ───────────────────────────── jellyfish template (local units: bell radius 1) ─────────────────────────────
// vertex colour = (jelly id, part 0 bell / 1 tentacle / 2 oral arm, rim weight or position along)
function buildJellyTemplate() {
  const bell = E.lathe([[0, 0.56], [0.22, 0.545], [0.44, 0.49], [0.63, 0.4], [0.79, 0.28], [0.91, 0.15], [0.98, 0.05], [1, 0],
    [0.95, -0.025], [0.86, 0], [0.7, 0.12], [0.46, 0.22], [0.2, 0.27], [0, 0.28]], { segments: 36 });
  const paint = (m, part, along) => {
    const P = m.positions, C = m.colors;
    for (let k = 0; k < P.length; k += 3) { C[k] = 0; C[k + 1] = part; C[k + 2] = along(P[k], P[k + 1], P[k + 2]); }
    return m;
  };
  paint(bell, 0, (x, y) => cl(1 - y / 0.56));
  const parts = [bell];
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + 0.13, L = 1.6 + 0.9 * ((i * 7) % 5) / 4, ca = Math.cos(a), sa = Math.sin(a);
    const t = E.tube([[0.93 * ca, 0.01, 0.93 * sa], [0.9 * ca, -0.35 * L, 0.9 * sa], [0.85 * ca, -0.7 * L, 0.85 * sa], [0.8 * ca, -L, 0.8 * sa]],
      0.024, { radialSegments: 4, segments: 14, caps: false });
    parts.push(paint(t, 1, (x, y) => cl(-y / L)));
  }
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.6, ca = Math.cos(a), sa = Math.sin(a), pts = [];
    for (let k = 0; k <= 4; k++) { const w = 0.08 + 0.07 * Math.sin(k * 1.9 + i); pts.push([w * ca + 0.04 * Math.sin(k * 2.3) * -sa, 0.2 - k * 0.3, w * sa + 0.04 * Math.sin(k * 2.3) * ca]); }
    const arm = E.loft(pts, { radius: (u) => 0.075 * (1 - 0.65 * u), radialSegments: 6, segments: 20 });
    parts.push(paint(arm, 2, (x, y) => cl((0.2 - y) / 1.25)));
  }
  return E.mergeMeshes(parts);
}
function buildJellies(count) {
  const tpl = buildJellyTemplate(), list = [];
  for (let id = 0; id < count; id++) {
    const m = { positions: tpl.positions, normals: tpl.normals, uvs: tpl.uvs, colors: new Float32Array(tpl.colors), indices: tpl.indices, bounds: tpl.bounds };
    for (let k = 0; k < m.colors.length; k += 3) m.colors[k] = id;
    list.push(m);
  }
  return E.mergeMeshes(list);
}

// drifting specks: 4 corners per speck. position = seed in 0..1, uv = corner, colour = (kind 0 snow / 1 glow, size, phase)
function buildSpecks(seed, nSnow = 520, nGlow = 150) {
  const n = E.makeNoise(seed);
  const P = [], N = [], U = [], C = [], I = [];
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  for (let k = 0; k < nSnow + nGlow; k++) {
    const kind = k < nSnow ? 0 : 1;
    const s = [n.rand(), n.rand(), n.rand()];
    const size = kind ? 0.018 + n.rand() * 0.012 : 0.01 + n.rand() * 0.008, ph = n.rand();
    const b = P.length / 3;
    for (const c of corners) { P.push(...s); N.push(0, 1, 0); U.push(c[0], c[1]); C.push(kind, size, ph); }
    I.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  return rawMesh(P, N, U, C, I);
}

// ───────────────────────────── WGSL ─────────────────────────────
// group(1): one uniform shared by the water, jelly and speck pipelines (336 bytes = 84 floats)
const COMMON_WGSL = /* wgsl */`
struct DeepU {
  dims: vec4f,     // half width, half depth, corner radius, 0
  origin: vec4f,   // centre x, block bottom y, centre z, water surface y
  deep: vec4f,     // colour kept after 1 unit of water (linear), absorption scale
  scat: vec4f,     // in-scatter colour of a long path (linear), refraction strength
  misc: vec4f,     // caustics, plume strength, glow multiplier, swell amplitude
  vent0: vec4f,    // x, chimney top y, z, plume radius (0 = none)
  vent1: vec4f,
  snow: vec4f,     // glow speck multiplier, snow brightness, speck y min, speck y max
  pcol: vec4f,     // glow speck colour (linear), 0
  jp: array<vec4f, 4>,   // jelly position xyz, bell radius
  jc: array<vec4f, 4>,   // jelly glow colour (linear), sway phase
  jx: array<vec4f, 4>,   // contraction 0..1, tilt x, tilt z, visible
};
@group(1) @binding(0) var<uniform> DU: DeepU;

fn dsHash21(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453); }
fn dsHash22(p: vec2f) -> vec2f {
  let q = vec2f(dot(p, vec2f(127.1, 311.7)), dot(p, vec2f(269.5, 183.3)));
  return fract(sin(q) * 43758.5453);
}
fn dsNoise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (vec2f(3.0) - 2.0 * f);
  let a = mix(dsHash21(i), dsHash21(i + vec2f(1.0, 0.0)), u.x);
  let b = mix(dsHash21(i + vec2f(0.0, 1.0)), dsHash21(i + vec2f(1.0, 1.0)), u.x);
  return mix(a, b, u.y);
}
fn dsBoxLo() -> vec3f { return vec3f(DU.origin.x - DU.dims.x, DU.origin.y, DU.origin.z - DU.dims.y); }
fn dsBoxHi() -> vec3f { return vec3f(DU.origin.x + DU.dims.x, DU.origin.w + 0.002, DU.origin.z + DU.dims.y); }
fn dsSafeInv(d: vec3f) -> vec3f { return vec3f(1.0) / select(d, vec3f(1e-6), abs(d) < vec3f(1e-6)); }
// distance from a point inside the block along unit direction d to where the ray leaves the block
// signed distance to the rounded footprint (negative inside)
fn dsFoot(p: vec2f) -> f32 {
  let q = abs(p - DU.origin.xz) - (DU.dims.xy - vec2f(DU.dims.z));
  return length(max(q, vec2f(0.0))) + min(max(q.x, q.y), 0.0) - DU.dims.z;
}
fn dsExit(o: vec3f, d: vec3f) -> f32 {
  let inv = dsSafeInv(d);
  let t1 = (dsBoxLo() - o) * inv;
  let t2 = (dsBoxHi() - o) * inv;
  let tf = max(t1, t2);
  return max(min(min(tf.x, tf.y), tf.z), 0.0);
}
// length of water between a point inside the block and the eye
fn dsPathToEye(wp: vec3f) -> f32 {
  let o = F.camPos.xyz;
  let dv = wp - o;
  let len = length(dv);
  let d = dv / max(len, 1e-5);
  let inv = dsSafeInv(d);
  let t1 = (dsBoxLo() - o) * inv;
  let t2 = (dsBoxHi() - o) * inv;
  let tn = min(t1, t2);
  let te = max(max(tn.x, tn.y), tn.z);
  if (DU.dims.w > 0.5) { return min(len, 40.0); }   // extended: the water goes on past the glass, all the way to the eye
  return clamp(len - max(te, 0.0), 0.0, 4.2);
}
// in-scatter of the water column at height y: cold blue under the surface, near black at the floor
fn dsScatAt(y: f32) -> vec3f {
  let u = sat((y - DU.origin.y) / max(DU.origin.w - DU.origin.y, 0.1));
  return DU.scat.rgb * (0.22 + 1.5 * u * u);
}
fn dsTrans(len: f32) -> vec3f {
  let sg = -log(max(DU.deep.rgb, vec3f(0.002))) * DU.deep.w;
  return exp(-sg * len);
}
`;

const WATER_WGSL = /* wgsl */`
fn dsSwellGrad(p: vec2f, t: f32) -> vec2f {
  var dirs = array<vec2f, 3>(vec2f(0.86, 0.5), vec2f(-0.31, 0.95), vec2f(0.6, -0.8));
  var ks = array<f32, 3>(9.0, 16.0, 29.0);
  var am = array<f32, 3>(1.0, 0.45, 0.2);
  var g = vec2f(0.0);
  for (var i = 0; i < 3; i++) {
    let k = ks[i];
    let dir = dirs[i];
    let ph = dot(p, dir) * k - t * sqrt(k * 2.5) * 0.55 + f32(i) * 2.1;
    g += am[i] * DU.misc.w * k * cos(ph) * dir;
  }
  return g;
}
fn dsCellEdge(p: vec2f, t: f32) -> f32 {
  let ip = floor(p);
  let fp = fract(p);
  var d1 = 8.0;
  var d2 = 8.0;
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) {
      let g = vec2f(f32(i), f32(j));
      let hh = dsHash22(ip + g);
      let o = vec2f(0.5) + 0.42 * sin(vec2f(t) * (vec2f(0.6) + 0.5 * hh.yx) + 6.2831853 * hh);
      let d = length(g + o - fp);
      if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) { d2 = d; }
    }
  }
  return d2 - d1;
}
fn dsCaustic(p: vec2f, t: f32) -> f32 {
  let a = dsCellEdge(p * 7.0, t * 0.5);
  let b = dsCellEdge(p * 9.5 + vec2f(3.1, 1.7), t * 0.7);
  return exp(-a * 9.0) * 0.6 + exp(-b * 11.0) * 0.4;
}
// black-smoker plume met by the view segment o -> o + d (d is the whole segment, not unit):
// x = smoke density, yz = shimmer offset, w = heat near the mouth
fn dsPlume(o: vec3f, d: vec3f, vt: vec4f, t: f32) -> vec4f {
  if (vt.w <= 0.0) { return vec4f(0.0); }
  let q = o.xz - vt.xz;
  let dxz = d.xz;
  let dd = dot(dxz, dxz);
  var s = 0.0;
  if (dd > 1e-8) { s = clamp(-dot(q, dxz) / dd, 0.0, 1.0); }
  let p = o + d * s;
  let h = p.y - vt.y;
  let span = clamp(DU.origin.w - vt.y, 0.02, 1.1);   // the plume rises ~1.1 then thins out into the column
  let u = sat(h / span);
  let ang = atan2(p.z - vt.z, p.x - vt.x);
  let wob = 1.0 + 0.4 * (dsNoise(vec2f(h * 18.0 - t * 1.3, ang * 1.2)) - 0.5);
  let rad = vt.w * (1.0 + u * 2.4) * wob;
  let rr = length(p.xz - vt.xz);
  let w = exp(-(rr * rr) / (rad * rad)) * smoothstep(-0.004, 0.02, h) * (1.0 - 0.55 * u) * (1.0 - smoothstep(0.55, 1.0, u));
  if (w < 0.001) { return vec4f(0.0); }
  let n1 = dsNoise(vec2f(h * 28.0 - t * 2.4, ang * 1.6 + t * 0.4));
  let n2 = dsNoise(vec2f(h * 37.0 - t * 3.0 + 7.0, ang * 2.1 - 3.0));
  let puff = dsNoise(vec2f(h * 11.0 - t * 1.1, ang * 0.9 + 2.0));
  return vec4f(w * (0.45 + 0.9 * puff), (n1 - 0.5) * w, (n2 - 0.5) * w, w * exp(-max(h, 0.0) * 14.0));
}

struct DWOut {
  @builtin(position) pos: vec4f,
  @location(0) wp: vec3f,
  @location(1) nrm: vec3f,
  @location(2) flags: vec2f,
};
@vertex fn vs_water(@location(0) p: vec3f, @location(1) n: vec3f, @location(2) uv: vec2f, @location(3) col: vec3f) -> DWOut {
  var o: DWOut;
  o.wp = p;
  o.nrm = n;
  o.flags = col.xy;
  o.pos = F.viewProj * vec4f(p, 1.0);
  return o;
}

@fragment fn fs_water(v: DWOut) -> @location(0) vec4f {
  let t = F.camPos.w;
  let fc = v.pos.xy;
  let vpMax = F.viewport.xy - vec2f(1.0);
  let uv = fc * F.viewport.zw;
  let aspect = F.viewport.x * F.viewport.w;
  let isWall = v.flags.y > 0.5;

  // normal: gentle swell + fine capillary detail on top; outward on the glass-clear sides
  var N = normalize(v.nrm);
  if (!isWall) {
    var g = dsSwellGrad(v.wp.xz, t);
    let rp = v.wp.xz * 48.0;
    let cap = vec2f(dsNoise(rp + vec2f(t * 0.5, t * 0.2)), dsNoise(rp * 1.3 + vec2f(5.2 - t * 0.2, 1.7 - t * 0.6))) - vec2f(0.5);
    g += cap * DU.misc.w * 12.0;
    N = normalize(vec3f(-g.x, 1.0, -g.y));
  }
  let Vd = normalize(F.camPos.xyz - v.wp);
  let nv = clamp(dot(N, Vd), 1e-3, 1.0);

  // screen-space refraction; fall back when the refracted sample lies in front of the water
  let surfD = linDepth(v.pos.z);
  let d0 = opaqueDepthAt(fc);
  let thick0 = max(linDepth(d0) - surfD, 0.0);
  let Nv = (F.view * vec4f(N, 0.0)).xyz;
  let kref = DU.scat.w * 0.05 * sat(thick0 * 3.0);
  var ruv = uv + vec2f(-Nv.x / aspect, Nv.y) * kref;
  var dr = opaqueDepthAt(clamp(ruv * F.viewport.xy, vec2f(0.0), vpMax));
  if (linDepth(dr) < surfD) { ruv = uv; dr = d0; }
  var hp = F.invViewProj * vec4f(vec2f(ruv.x * 2.0 - 1.0, 1.0 - ruv.y * 2.0), dr, 1.0);
  var fp = hp.xyz / hp.w;
  let rimOut = any(abs(fp.xz - DU.origin.xz) > DU.dims.xy + vec2f(0.01)) || fp.y < DU.origin.y - 0.005;
  if (rimOut) {
    ruv = uv;
    dr = d0;
    hp = F.invViewProj * vec4f(vec2f(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0), d0, 1.0);
    fp = hp.xyz / hp.w;
  }
  // rays leaving through the far glass: if the bent ray reaches the silt first, show the silt; otherwise the ray
  // runs on into the dark column (no window onto the room, no mirrored box walls: the cube reads as solid deep water)
  var mirL = -1.0;
  var lost = false;
  var floorK = 1.0;   // fades the silt out where the bent ray barely reaches it before the far glass (no hard step)
  let outNow = dsFoot(fp.xz) > 0.01 || fp.y < DU.origin.y - 0.005;
  if (outNow) {
    var rt = normalize(fp - v.wp);
    if (!isWall) {
      let rf = refract(-Vd, N, 0.75);
      if (dot(rf, rf) > 1e-4) { rt = normalize(rf); }
    }
    let te = dsExit(v.wp, rt);
    let fy = DU.origin.y + 0.1;
    var pm = vec3f(0.0);
    var pl0 = -1.0;
    let tf = select(1e9, (fy - v.wp.y) / rt.y, rt.y < -0.02);
    if (tf < te) {
      pm = v.wp + rt * tf; pl0 = tf;
      floorK = smoothstep(0.0, 0.35, te - tf);
    } else {
      lost = true;
      mirL = te + 1.6;   // the far glass is not a window: treat it as more abyss behind
      fp = v.wp + rt * te;
    }
    if (pl0 > 0.0) {
      let cp = F.viewProj * vec4f(pm, 1.0);
      let muv = vec2f(cp.x / cp.w * 0.5 + 0.5, 0.5 - cp.y / cp.w * 0.5);
      if (all(muv > vec2f(0.002)) && all(muv < vec2f(0.998)) && dsFoot(pm.xz) < -0.01) {
        ruv = muv; fp = pm; mirL = pl0;
      }
    }
  }

  // vent plumes met along the view path: heat shimmer bends what is seen through them, smoke darkens it
  let seg = fp - v.wp;
  let pl = (dsPlume(v.wp, seg, DU.vent0, t) + dsPlume(v.wp, seg, DU.vent1, t)) * DU.misc.y;
  let suv = ruv + pl.yz * 0.02;
  var bg = sampleOpaque(suv);
  if (lost) { bg = vec3f(0.0); }
  bg *= floorK;

  // faint caustics from the dim top light on the floor
  let dv = DU.origin.w - fp.y;
  let lp = fp.xz - DU.origin.xz;
  let inFoot = all(abs(lp) < DU.dims.xy) && fp.y > DU.origin.y - 0.01;
  if (!lost && inFoot && dv > 0.0 && DU.misc.x > 0.0) {
    let L0 = normalize(F.sunDir.xyz);
    let bend = dsSwellGrad(fp.xz, t);
    let cp = fp.xz + L0.xz * dv * 0.6 + bend * dv * 2.0;
    let ca = dsCaustic(cp, t) * exp(-dv * 3.0) * smoothstep(0.0, 0.03, dv);
    let lit = shadowAt(fp, vec3f(0.0, 1.0, 0.0), fc);
    bg *= 1.0 + ca * DU.misc.x * lit * sat(L0.y);
  }

  // Beer-Lambert absorption along the water path (clipped where the ray leaves the block) + cold in-scatter
  let segL = length(seg);
  let rdir = seg / max(segL, 1e-4);
  let pathL = select(min(segL, dsExit(v.wp, rdir)), mirL, mirL > 0.0) + (1.0 - floorK) * 1.6;
  let Tr = dsTrans(pathL);
  let L = normalize(F.sunDir.xyz);
  let sh = shadowAt(v.wp, N, fc);
  let ym = v.wp.y + rdir.y * pathL * 0.5;
  let scat = mix(dsScatAt(v.wp.y), dsScatAt(ym), 0.6) * (0.75 + 0.25 * sh);
  var body = bg * Tr + scat * (vec3f(1.0) - Tr);
  let smoke = sat(pl.x);
  let smokeCol = scat * 0.3 + vec3f(0.006, 0.0055, 0.005) + vec3f(1.0, 0.4, 0.15) * pl.w * 0.5;
  body = mix(body, smokeCol, smoke * 0.6);

  // Fresnel reflection of the studio environment + key-light glint
  let f0 = 0.02;
  let fr = f0 + (1.0 - f0) * pow(sat(1.0 - nv), 5.0);
  let R = reflect(-Vd, N);
  let refl = envColor(R, 0.05, 1.0) * F.ambient.w * vec3f(0.55, 0.75, 1.0);   // cold: the room reflection never reads grey
  let H = normalize(L + Vd);
  let nl = sat(dot(N, L));
  let nh = sat(dot(N, H));
  let vh = sat(dot(Vd, H));
  let a = 0.12 * 0.12;
  let spec = min(D_GGX(nh, a) * V_Smith(nv, nl, a) * (f0 + (1.0 - f0) * pow(1.0 - vh, 5.0)) * F.sunColor.rgb * nl * sh, vec3f(40.0));
  var c = body * (1.0 - fr) + refl * fr + spec;
  if (isWall) {
    // crisp waterline: a thin bright meniscus along the top edge of the glass sides
    let edge = 1.0 - smoothstep(0.0, 0.005, DU.origin.w - v.wp.y);
    c += (refl * 0.8 + vec3f(0.012, 0.018, 0.026)) * edge;
  }
  return vec4f(fogMix(c, v.wp), 1.0);
}
`;

const GLOW_WGSL = /* wgsl */`
fn dsRot(v: vec3f, ax: f32, az: f32) -> vec3f {
  let ca = cos(ax);
  let sa = sin(ax);
  let v1 = vec3f(v.x, v.y * ca - v.z * sa, v.y * sa + v.z * ca);
  let cb = cos(az);
  let sb = sin(az);
  return vec3f(v1.x * cb - v1.y * sb, v1.x * sb + v1.y * cb, v1.z);
}

struct JOut {
  @builtin(position) pos: vec4f,
  @location(0) wp: vec3f,
  @location(1) nrm: vec3f,
  @location(2) info: vec3f,   // part, rim weight / along, id
  @location(3) lp: vec3f,     // local (template) position
};
@vertex fn vs_jelly(@location(0) p: vec3f, @location(1) n: vec3f, @location(2) uv: vec2f, @location(3) col: vec3f) -> JOut {
  var o: JOut;
  let id = clamp(i32(col.x + 0.5), 0, 3);
  let jp = DU.jp[id];
  let jc = DU.jc[id];
  let jx = DU.jx[id];
  let t = F.camPos.w;
  let c = jx.x;
  var q = p;
  if (col.y < 0.5) {
    // bell: the margin pulls in and down on each contraction
    let rim = sat(col.z);
    let k = 1.0 - 0.16 * c * smoothstep(0.25, 1.0, rim);
    q = vec3f(p.x * k, p.y * (1.0 + 0.1 * c) - 0.04 * c * rim, p.z * k);
  } else {
    // tentacles and oral arms: sway grows along the length, pulled in on contraction
    let a = col.z;
    let ph = jc.w + t * 1.1 + a * 3.2 + p.x * 4.0;
    q.x = (p.x + sin(ph) * 0.22 * a * a) * (1.0 - 0.12 * c);
    q.z = (p.z + cos(ph * 0.8 + 1.3) * 0.22 * a * a) * (1.0 - 0.12 * c);
  }
  let w = jp.xyz + dsRot(q, jx.y, jx.z) * jp.w;
  o.wp = w;
  o.nrm = dsRot(n, jx.y, jx.z);
  o.info = vec3f(col.y, col.z, f32(id));
  o.lp = p;
  o.pos = F.viewProj * vec4f(w, 1.0);
  if (jx.w < 0.5) { o.pos = vec4f(0.0, 0.0, -2.0, 1.0); }
  return o;
}
@fragment fn fs_jelly(v: JOut, @builtin(front_facing) ff: bool) -> @location(0) vec4f {
  let id = clamp(i32(v.info.z + 0.5), 0, 3);
  let jc = DU.jc[id];
  let jx = DU.jx[id];
  var N = normalize(v.nrm);
  if (!ff) { N = -N; }
  let Vd = normalize(F.camPos.xyz - v.wp);
  let fr = 1.0 - abs(dot(N, Vd));
  var e = 0.0;
  if (v.info.x < 0.5) {
    let rim = sat(v.info.y);
    let ang = atan2(v.lp.z, v.lp.x);
    let gon = pow(abs(cos(2.0 * ang)), 8.0) * smoothstep(0.08, 0.3, rim) * (1.0 - smoothstep(0.45, 0.7, rim));
    e = 0.05 + 0.85 * fr * fr * fr + 1.5 * smoothstep(0.82, 1.0, rim) + 0.45 * gon;
  } else if (v.info.x < 1.5) {
    e = 0.5 * (1.0 - 0.75 * sat(v.info.y));
  } else {
    e = 0.3 * (1.0 - 0.5 * sat(v.info.y)) + 0.35 * fr;
  }
  e *= (0.85 + 0.4 * jx.x) * DU.misc.z;
  let Tr = dsTrans(dsPathToEye(v.wp));
  return vec4f(jc.rgb * e * Tr, 0.0);
}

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
  if (kind < 0.5) {
    // marine snow sinks slowly
    s.y = fract(p.y - t * 0.012 * (0.6 + p.x));
    s.x = p.x + 0.01 * sin(t * 0.3 + col.z * 6.2831853);
  } else {
    // glowing specks hang and drift
    s.y = fract(p.y + t * 0.006 * (0.5 + p.z));
    s.x = p.x + 0.02 * sin(t * 0.4 + col.z * 6.2831853);
    s.z = p.z + 0.02 * cos(t * 0.33 + col.z * 4.0);
  }
  let center = vec3f(DU.origin.x + (s.x * 2.0 - 1.0) * DU.dims.x * 0.88,
                     mix(DU.snow.z, DU.snow.w, s.y),
                     DU.origin.z + (s.z * 2.0 - 1.0) * DU.dims.y * 0.88);
  let right = vec3f(F.view[0][0], F.view[1][0], F.view[2][0]);
  let up = vec3f(F.view[0][1], F.view[1][1], F.view[2][1]);
  let w = center + (right * uv.x + up * uv.y) * col.y;
  o.pos = F.viewProj * vec4f(w, 1.0);
  o.wp = center;
  o.q = uv;
  let fade = smoothstep(0.0, 0.08, s.y) * (1.0 - smoothstep(0.92, 1.0, s.y));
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
    c = vec3f(0.55, 0.6, 0.62) * DU.snow.y;
  } else {
    let tw = 0.3 + 0.7 * pow(0.5 + 0.5 * sin(t * (1.1 + v.k.y * 1.7) + v.k.y * 40.0), 3.0);
    c = DU.pcol.rgb * tw * DU.snow.x;
  }
  return vec4f(c * soft * v.k.z * dsTrans(dsPathToEye(v.wp)), 0.0);
}
`;

// ───────────────────────────── palette ─────────────────────────────
export function derivePalette(p = {}) {
  const out = { ...DEEP_SEA_PALETTE, ...p };
  out.jellies = [...(p.jellies || []), ...DEEP_SEA_PALETTE.jellies.slice((p.jellies || []).length)];
  return out;
}

// ───────────────────────────── createDeepSea ─────────────────────────────
/**
 * Build the deep-sea diorama into `scene`.
 * opts: palette (partial DEEP_SEA_PALETTE; jellies = up to 4 colours), seed, floor (true), environment (true),
 *       jellies (count 0..4, default 4), glow (1; jelly / speck brightness and their lights), plume (1; 0 = off),
 *       specks (true), absorption (0.42), refraction (1), caustics (0.25), swell (0.0018), autoUpdate (true)
 *       extended (false): the same contents without the block-only parts, for scenes/deep-sea-extended.js — no floor,
 *         no silt mesh (top, cut sides, bottom cap: the caller draws the floor from shape.height / floorColor), no water
 *         body (the caller draws the water volume first; jellies and specks then take their whole path to the eye);
 *         boulders smooth (rockDetail 4, rockFlat false).
 *       rockDetail (2), rockFlat (true): icosphere detail / flat shading of the boulders (same displacement either way).
 * Returns { update(t, dt), setGlow(k), setJellyColors([hex...]), dispose(), items, lights, ready, dims, shape, pal, ventTops }.
 */
export function createDeepSea(engine, scene, opts = {}) {
  const pal = derivePalette(opts.palette || {});
  const D = DEEP_SEA_DIMS, base = D.base, level = D.level;
  const seed = opts.seed ?? 11;
  const shape = makeShape(seed);
  const geo = buildBlock(shape, pal);
  const items = [], lights = [];
  const add = (m, mat, tr) => { const it = scene.add(m, mat, tr); items.push(it); return it; };
  const addLight = (o) => {
    if (scene.lights.length >= 8) { console.warn('[deep-sea] light limit reached'); return null; }
    const l = scene.addLight(o); lights.push(l); return l;
  };
  let glow = opts.glow ?? 1;
  const nJ = Math.max(0, Math.min(4, opts.jellies ?? 4));
  const plumeK = opts.plume ?? 1;

  const ext = !!opts.extended;
  if (opts.environment !== false) scene.setEnvironment(DEEP_SEA_ENV);
  if (opts.floor !== false && !ext) add(E.plane({ width: 240, depth: 240 }), { color: pal.floor, roughness: 0.92, castShadow: false });
  if (!ext) {
    add(geo.terrain, { color: '#FFFFFF', roughness: 0.95 }, { position: [0, base, 0] });
    add(geo.skirt, { color: '#FFFFFF', roughness: 0.9 }, { position: [0, base, 0] });
  }
  const rockDetail = opts.rockDetail ?? (ext ? 4 : 2), rockFlat = opts.rockFlat ?? !ext;

  // vent chimneys with ember-lit mouths
  const ventTops = [];
  VENTS.forEach(([x, z, h, r0], i) => {
    const ch = buildChimney(h, r0, seed + 5 + i * 13, pal);
    const y0 = base + shape.height(x, z) - 0.01;
    add(ch.body, { color: '#FFFFFF', roughness: 0.86, clearcoat: 0.05 }, { position: [x, y0, z], rotation: [0, i * 1.7, 0] });
    add(ch.ember, { color: '#1A0E08', emissive: pal.ember, emissiveStrength: 12, castShadow: false, receiveShadow: false }, { position: [x, y0, z] });
    ventTops.push([x, y0 + ch.top, z]);
  });
  const worms = buildWorms(shape, pal, seed + 41);
  add(worms.tubes, { color: pal.worm, roughness: 0.55, clearcoat: 0.3 }, { position: [0, base, 0] });
  add(worms.plumes, { color: pal.plume, roughness: 0.45, clearcoat: 0.2 }, { position: [0, base, 0] });

  const rockRng = E.makeNoise(seed + 31);
  ROCKS.forEach(([x, z, rad, sy], i) => {
    const m = E.icosphere({ radius: rad, detail: rockDetail, flat: rockFlat, displace: (v) => 0.2 * rockRng.simplex3(v[0] * 2.2 + i * 3, v[1] * 2.2, v[2] * 2.2) });
    add(m, { color: pal.rock, roughness: 0.82, clearcoat: 0.08 }, { position: [x, base + shape.height(x, z) - rad * sy * 0.25, z], rotation: [0.2 * i, i * 1.3, 0.1 * i], scale: [1.1, sy, 1] });
  });

  // lights: one per jelly (cool pools on the floor) + a warm flicker at each vent mouth
  const jellyLights = [];
  for (let i = 0; i < nJ; i++) {
    const [x, y, z] = JELLY_HOMES[i];
    jellyLights.push(addLight({ type: 'point', position: [x, base + y, z], color: pal.jellies[i], intensity: 2.6 * glow, radius: 1.1, size: 0.08, haze: 0.6, hazeRadius: 0.28 }));
  }
  const ventLights = ventTops.map((p, i) => addLight({ type: 'point', position: [p[0], p[1] + 0.006, p[2]], color: pal.ember, intensity: (i ? 0.5 : 1.0) * glow, radius: i ? 0.45 : 0.7, size: 0.03 }));

  // ── GPU resources ──
  const dev = engine.device;
  const jellyMesh = nJ ? buildJellies(nJ) : null;
  const speckMesh = opts.specks === false ? null : buildSpecks(seed + 77);
  const U = new Float32Array(84);
  const ubuf = dev.createBuffer({ label: 'deep-sea', size: U.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const deep = E.color(pal.water), dep = E.color(pal.depth), spark = E.color(pal.spark);
  const jcol = pal.jellies.slice(0, 4).map((c) => E.color(c));
  U.set([geo.hw, geo.hd, geo.r, ext ? 1 : 0], 0);
  U.set([0, base, 0, base + level], 4);
  U.set([deep[0], deep[1], deep[2], opts.absorption ?? 0.42], 8);
  U.set([dep[0], dep[1], dep[2], opts.refraction ?? 1.0], 12);
  U.set([opts.caustics ?? 0.25, plumeK, glow, opts.swell ?? 0.0018], 16);
  ventTops.forEach((p, i) => U.set([p[0], p[1], p[2], VENTS[i][4]], 20 + i * 4));
  U.set([2.4 * glow, 0.05, base + 0.14, base + level - 0.04], 28);
  U.set([spark[0], spark[1], spark[2], 0], 32);

  const jstate = (t) => {
    for (let i = 0; i < 4; i++) {
      const on = i < nJ;
      const [hx, hy, hz, rad] = JELLY_HOMES[i], ph = i * 2.17 + 0.4;
      const u = (t * 0.42 + ph * 0.31) % 1;
      const c = u < 0.22 ? sm(0, 0.22, u) : 1 - sm(0.22, 1, u);   // quick contraction, slow relax
      const x = hx + 0.08 * Math.sin(t * 0.11 + ph), z = hz + 0.08 * Math.cos(t * 0.09 + ph * 1.3);
      const y = base + hy + 0.05 * Math.sin(t * 0.17 + ph * 2) + 0.012 * c;
      U.set([x, y, z, rad], 36 + i * 4);
      const k = jcol[i] || jcol[0];
      U.set([k[0], k[1], k[2], ph], 52 + i * 4);
      U.set([c, 0.13 * Math.sin(t * 0.31 + ph), 0.11 * Math.cos(t * 0.27 + ph * 1.7), on ? 1 : 0], 68 + i * 4);
      const l = jellyLights[i];
      if (on && l) { l.position = [x, y - rad * 0.1, z]; l.intensity = 2.6 * glow * (0.85 + 0.35 * c); }
    }
  };
  const flicker = (t) => ventLights.forEach((l, i) => {
    if (!l) return;
    const f = 0.82 + 0.12 * Math.sin(t * 7.3 + i * 2) + 0.06 * Math.sin(t * 17.1 + i);
    l.intensity = (i ? 0.5 : 1.0) * glow * f;
  });
  const write = () => dev.queue.writeBuffer(ubuf, 0, U);
  jstate(0); write();

  const S = GPUShaderStage;
  const layout1 = dev.createBindGroupLayout({ label: 'deep-sea', entries: [{ binding: 0, visibility: S.VERTEX | S.FRAGMENT, buffer: { type: 'uniform' } }] });
  const bg1 = dev.createBindGroup({ layout: layout1, entries: [{ binding: 0, resource: { buffer: ubuf } }] });
  const playout = dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.frame, layout1, engine.layouts.trans] });

  let pWater = null, pJelly = null, pSpeck = null, disposed = false;
  const report = (m) => { E.gpuErrors.push('deep-sea: ' + m); console.error('[deep-sea] ' + m); };
  const compile = async (label, src) => {
    const mod = dev.createShaderModule({ label, code: E.WGSL.frame + E.WGSL.trans + COMMON_WGSL + src });
    const info = await mod.getCompilationInfo();
    let bad = false;
    for (const m of info.messages) { const s = `${label} wgsl ${m.type} L${m.lineNum}:${m.linePos} ${m.message}`; if (m.type === 'error') { bad = true; report(s); } else console.warn('[deep-sea] ' + s); }
    return bad ? null : mod;
  };
  const additive = { color: { srcFactor: 'one', dstFactor: 'one', operation: 'add' }, alpha: { srcFactor: 'zero', dstFactor: 'one', operation: 'add' } };
  const makePipe = async (label, mod, vs, fs, cull, blend) => {
    dev.pushErrorScope('validation');
    let p = null;
    try {
      p = await dev.createRenderPipelineAsync({
        label, layout: playout,
        vertex: { module: mod, entryPoint: vs, buffers: [E.VERTEX_LAYOUT] },
        fragment: { module: mod, entryPoint: fs, targets: [blend ? { format: engine.formats.color, blend } : { format: engine.formats.color }] },
        primitive: { cullMode: cull },
        depthStencil: { format: engine.formats.depth, depthWriteEnabled: false, depthCompare: 'less' },
        multisample: { count: engine.formats.sampleCount },
      });
    } catch (e) { report(label + ' pipeline ' + (e.message || e)); p = null; }
    const err = await dev.popErrorScope();
    if (err) { report(label + ' pipeline ' + err.message); return null; }
    return p;
  };
  const ready = (async () => {
    // two modules: a failure in the glow pass never takes the water down with it
    const [mw, mg] = await Promise.all([compile('deep-sea-water', WATER_WGSL), compile('deep-sea-glow', GLOW_WGSL)]);
    // one after another: error scopes are a stack, so parallel pops could blame the wrong pipeline
    const a = mw && !ext ? await makePipe('deep-sea-water', mw, 'vs_water', 'fs_water', 'back', null) : null;
    const b = mg && jellyMesh ? await makePipe('deep-sea-jelly', mg, 'vs_jelly', 'fs_jelly', 'none', additive) : null;
    const c = mg && speckMesh ? await makePipe('deep-sea-speck', mg, 'vs_speck', 'fs_speck', 'none', additive) : null;
    if (disposed) return false;
    pWater = a; pJelly = b; pSpeck = c;
    scene.changed();
    return ext ? !!(mg && (b || !jellyMesh) && (c || !speckMesh)) : !!a;
  })();

  const prevTrans = scene.onTransparent;
  const draw = (p, pipe, mesh) => {
    const g = engine.upload(mesh);
    p.setPipeline(pipe);
    p.setVertexBuffer(0, g.vb); p.setIndexBuffer(g.ib, 'uint32'); p.drawIndexed(g.count);
  };
  const onTransparent = (ctx) => {
    if (prevTrans) prevTrans(ctx);
    if (disposed || (!pWater && !pJelly && !pSpeck)) return;
    const p = ctx.pass;
    p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, bg1); p.setBindGroup(2, ctx.bindGroups.trans);
    if (pWater) draw(p, pWater, geo.sea);
    if (pJelly && jellyMesh) draw(p, pJelly, jellyMesh);
    if (pSpeck && speckMesh) draw(p, pSpeck, speckMesh);
  };
  scene.onTransparent = onTransparent;

  // ── per-frame ──
  let lastT = null;
  const update = (t, dt) => {
    if (disposed || t === lastT) return;
    lastT = t;
    jstate(t); flicker(t); write();
  };
  const prevUpdate = scene.update;
  if (opts.autoUpdate !== false) scene.update = (t, dt) => { if (prevUpdate) prevUpdate(t, dt); update(t, dt); };

  const setGlow = (k) => {
    glow = Math.max(0, +k || 0);
    U[18] = glow; U[28] = 2.4 * glow;
    jstate(lastT ?? 0); flicker(lastT ?? 0); write(); scene.changed();
  };
  const setJellyColors = (list = []) => {
    list.slice(0, 4).forEach((c, i) => { jcol[i] = E.color(c); if (jellyLights[i]) jellyLights[i].color = c; });
    jstate(lastT ?? 0); write(); scene.changed();
  };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    for (const it of items) scene.remove(it);
    for (const l of lights) if (l) scene.removeLight(l);
    if (scene.onTransparent === onTransparent) scene.onTransparent = prevTrans || null;
    if (opts.autoUpdate !== false) scene.update = prevUpdate || null;
    ubuf.destroy();
    scene.changed();
  };

  return { update, setGlow, setJellyColors, dispose, items, lights, ready, dims: D, shape, pal, ventTops };
}

/** Internals for offline checks (no GPU needed). */
export const _deepSeaInternal = { makeShape, buildBlock, buildChimney, buildWorms, buildJellies, buildSpecks, COMMON_WGSL, WATER_WGSL, GLOW_WGSL, VENTS, ROCKS, JELLY_HOMES };
