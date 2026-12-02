// Civilight 3D prototype — biome preset "동굴 속 깊은 호수" (a deep lake inside a cave, fed by a slow underground river).
// A full-height rounded-square CUBE (2.3 × 2.3 × 2.3, same footprint as coast.js, no plinth), laid out like the crystal
// cave: a rock slab floor, a heavy rock slab roof, and the cave air between them open on every side. A large, very clear
// lake fills the middle of the floor, deep blue-green and darker toward its deep centre, with a still mirror surface that
// reflects the stalactites (screen-space reflection with an analytic roof behind it). A slow underground river enters
// from the back. The roof carries many stalactites of every size, clusters of soda straws and banded curtains (cave
// bacon); the shore has stalagmites and columns, rimstone dams with little terraced pools at the lake edge, a flowstone
// mound, wet glistening rock, mud and sand banks. An old wooden jetty with a lantern and a small rowboat with its own
// lamp give warm light; a faint cool fill sits deep in the cave. Water drips from a few stalactite tips into the lake.
//
// Geometry: three heightfields over the footprint: the floor top f(x, z) (faces up, the lake basin carved into it), the
// roof underside c(x, z) (faces down) and the cube top T(x, z) (faces up). The side skirt is two strips per ring point:
// 0..f and c..T. The lake reaches the front face, so the cut shows the water column (a clear water "wall").
//
//   import { createCaveLake, CAVE_LAKE_DIMS } from './scenes/cave-lake.js';
//   const lake = createCaveLake(engine, scene, {});
//   stage.addEventListener('pointerdown', (e) => { if (lake.onPointer(e, vp)) e.stopPropagation(); }, { capture: true });
//   lake.dispose();
//
// createCaveLake wires scene.update (chained) unless opts.autoUpdate === false; then call lake.update(t, dt) yourself.
// Drips, ripples and the lantern flicker only run while the viewport renders; make it live (engine.focus(vp)).

import * as E from '../engine.js';
import { COAST_DIMS } from './coast.js';

const V = E.vec3, M4 = E.mat4;

// ───────────────────────────── layout (world units) ─────────────────────────────
export const CAVE_LAKE_DIMS = {
  slab: COAST_DIMS.slab,   // same rounded-square footprint as the coast card (2.3 square, corner 0.24)
  base: COAST_DIMS.base,   // world y of the cube bottom
  height: 2.3,             // full cube: height = width = depth
  floor: 0.54,             // mean shore height above the cube bottom
  ceil: 1.86,              // mean roof underside
  top: 2.3,                // cube top
  level: 0.44,             // still lake surface above the cube bottom
  lakeDepth: 0.38,         // deepest bed below the surface
  n: 230,                  // grid cells per side
};
// the lake (plan ellipse, cut by the front face) and the river channel that feeds it from the back
const LAKE = { x: 0.02, z: 0.4, rx: 0.8, rz: 0.86 };
const RIVER = [[-1.5, -0.95], [-1.0, -0.62], [-0.62, -0.5], [-0.36, -0.2]];
const RIVER_W = 0.15;
// rimstone dams on the left shore, sand beach on the right, mud bank at the back right
const GOURS = { x: -0.86, z: 0.36, r: 0.42, step: 0.03, width: 0.085 };
const FLOWSTONE = { x: -0.72, z: -0.08, r: 0.24, h: 0.16 };
const JETTY = { x0: 1.0, x1: 0.44, z: 0.54, w: 0.15, deck: 0.075 };   // along -x from the right shore, deck height above the lake
const BOAT = { x: 0.3, z: 0.8, yaw: 0.35, len: 0.36, beam: 0.13 };
// columns on the shore: x, z, waist radius
const COLUMNS = [[-0.86, -0.62, 0.05], [0.86, -0.5, 0.06], [-0.5, -0.86, 0.035]];

export const CAVE_LAKE_PALETTE = {
  water: '#2E8C98',     // colour light keeps after ~1 unit of lake water: clear blue-green
  scat: '#0C3A3A',      // in-scatter colour (deep teal)
  rock: '#5A544C', rockLight: '#7A7166', wetRock: '#38332E',
  roof: '#56504A',
  calcite: '#D9C8A6', ochre: '#B07A48', bacon: '#9A5A32',
  flow: '#CDAA7A',      // flowstone
  gour: '#C9B48E', gourPool: '#B9A37C',
  sand: '#9C8868', wetSand: '#6A5844', mud: '#433628',
  bed: '#5D5A50', deepBed: '#26302E',
  top: '#5E5A52', moss: '#4A5436',
  cut: '#7D766B', cutBand: '#655F56',
  wood: '#6E5640', woodDark: '#3E3127', boat: '#4F6E6A', iron: '#2A2826', rope: '#A89270',
  lamp: '#FFB35C',
  glowworm: '#7DF2D2',
  floor: '#040507',
};

export const CAVE_LAKE_ENV = {
  skyTop: '#081420', skyHorizon: '#25313C', ground: '#080B0F',
  sunDir: [0.4, 0.86, 0.3], sunIntensity: 1.8, sunColor: '#DCE6F5', ambient: 0.9, softbox: 0.9,
  fog: 0.02, fogColor: '#10161E',
};

const MAX_RIP = 8;

// ───────────────────────────── small helpers ─────────────────────────────
const cl = (x) => Math.max(0, Math.min(1, x));
const sm = (a, b, x) => { const t = cl((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };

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
    uvs: U instanceof Float32Array ? U : new Float32Array(U), colors: C instanceof Float32Array ? C : new Float32Array(C),
    indices: I instanceof Uint32Array ? I : new Uint32Array(I) };
  m.bounds = E.computeBounds(m.positions);
  return m;
}
/** Flip triangles so the geometric normal agrees with want(a, b, c). */
function orient(P, I, want) {
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    const g = V.cross([P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]]);
    if (V.dot(g, want(I[t], I[t + 1], I[t + 2])) < 0) { const tmp = I[t + 1]; I[t + 1] = I[t + 2]; I[t + 2] = tmp; }
  }
}
/** Flip triangles to agree with their own vertex normals. */
function orientByNormals(m) {
  const N = m.normals;
  orient(m.positions, m.indices, (a, b, c) => [N[a * 3] + N[b * 3] + N[c * 3], N[a * 3 + 1] + N[b * 3 + 1] + N[c * 3 + 1], N[a * 3 + 2] + N[b * 3 + 2] + N[c * 3 + 2]]);
  return m;
}
/** Merge meshes into typed arrays (no argument spreading: safe for large meshes). */
function merge(list) {
  let nv = 0, ni = 0;
  for (const m of list) { nv += m.positions.length / 3; ni += m.indices.length; }
  const P = new Float32Array(nv * 3), N = new Float32Array(nv * 3), U = new Float32Array(nv * 2), C = new Float32Array(nv * 3), I = new Uint32Array(ni);
  let v = 0, i = 0;
  for (const m of list) {
    P.set(m.positions, v * 3); N.set(m.normals, v * 3); U.set(m.uvs, v * 2); C.set(m.colors, v * 3);
    for (let k = 0; k < m.indices.length; k++) I[i + k] = m.indices[k] + v;
    v += m.positions.length / 3; i += m.indices.length;
  }
  return rawMesh(P, N, U, C, I);
}
/** Column-major matrix: local +Y -> axis, spin around it, origin at p (det > 0). */
function axisMatrix(p, axis, spin = 0) {
  const a = V.norm(axis);
  const ref = Math.abs(a[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
  let u = V.norm(V.cross(a, ref));
  let w = V.cross(u, a);
  const c = Math.cos(spin), s = Math.sin(spin);
  u = V.add(V.scale(u, c), V.scale(w, s));
  w = V.norm(V.cross(u, a));
  return new Float32Array([u[0], u[1], u[2], 0, a[0], a[1], a[2], 0, w[0], w[1], w[2], 0, p[0], p[1], p[2], 1]);
}
/** Every triangle gets its own vertices and face normal (crisp, faceted rock). */
function facet(m) {
  const I = m.indices, P = m.positions, n = I.length;
  const PP = new Float32Array(n * 3), NN = new Float32Array(n * 3), UU = new Float32Array(n * 2), CC = new Float32Array(n * 3), II = new Uint32Array(n);
  for (let t = 0; t < n; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    const g = V.norm(V.cross([P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]]));
    for (let k = 0; k < 3; k++) {
      const s = I[t + k];
      PP.set(P.subarray(s * 3, s * 3 + 3), (t + k) * 3); NN.set(g, (t + k) * 3);
      UU.set(m.uvs.subarray(s * 2, s * 2 + 2), (t + k) * 2); CC.set(m.colors.subarray(s * 3, s * 3 + 3), (t + k) * 3);
      II[t + k] = t + k;
    }
  }
  return rawMesh(PP, NN, UU, CC, II);
}

/**
 * Dripstone along +Y: root at y = 0 (buried down to -bury), tip at y = h. Growth rings, vertical flutes, a slight bend,
 * a flared root and a thin soda-straw tip ending in a drop. colorFn(localPos, u along 0 root .. 1 tip) -> linear rgb.
 */
function dripstone(rnd, h, r, o, colorFn) {
  const S = o.segs ?? 14, ROWS = o.rows ?? Math.max(8, Math.min(34, Math.round(h * 80)));
  const flutes = o.flutes ?? (3 + Math.floor(rnd() * 4)), fa = o.flute ?? 0.11;
  const ph = rnd() * 6.283, ph2 = rnd() * 6.283, ph3 = rnd() * 6.283;
  const bend = o.bend ?? 0.12;
  const bx = (rnd() - 0.5) * bend * h, bz = (rnd() - 0.5) * bend * h;
  const tipR = o.tipR ?? Math.max(0.0022, r * 0.08);
  const bury = o.bury ?? 0.04, ex = o.exp ?? 1.15, flare = o.flare ?? 0.55;
  const P = [], N = [], U = [], C = [], I = [];
  for (let j = 0; j <= ROWS; j++) {
    const u = j / ROWS, y = -bury + (h + bury) * u, uh = cl(y / h);
    const base = r * (o.profile ? o.profile(uh) : Math.pow(1 - uh, ex)) * (1 + flare * Math.exp(-uh / 0.08));
    const rr = Math.max(base, tipR * (1 + (o.drop ?? 0.7) * Math.exp(-(1 - uh) / 0.025)));
    const bk = o.bands ?? 0.35;
    const bands = 1 + bk * (0.045 * Math.sin(uh * h * 150 + ph) + 0.035 * Math.sin(uh * h * 61 + ph2));
    const cx = bx * uh * uh, cz = bz * uh * uh;
    for (let k = 0; k <= S; k++) {
      const a = (k / S) * 6.2831853;
      const fl = 1 + fa * (1 - uh * 0.8) * Math.sin(a * flutes + ph + uh * 2.2) + fa * 0.45 * Math.sin(a * (flutes * 2 + 1) + ph3);
      const R = rr * bands * fl;
      const p = [cx + Math.cos(a) * R, y, cz + Math.sin(a) * R];
      P.push(...p); N.push(Math.cos(a), 0, Math.sin(a)); U.push(k / S, uh); C.push(...colorFn(p, uh));
    }
  }
  for (let j = 0; j < ROWS; j++) for (let k = 0; k < S; k++) {
    const q = j * (S + 1) + k; I.push(q, q + 1, q + S + 2, q, q + S + 2, q + S + 1);
  }
  // closing drop at the tip
  const tip = P.length / 3, last = ROWS * (S + 1);
  P.push(bx, h + tipR * (o.drop === 0 ? 0.5 : 1.4), bz); N.push(0, 1, 0); U.push(0.5, 1); C.push(...colorFn([bx, h, bz], 1));
  for (let k = 0; k < S; k++) I.push(last + k, last + k + 1, tip);
  const m = rawMesh(P, N, U, C, I);
  E.computeNormals(m);
  // weld the seam normals (column 0 and column S share positions)
  const Nn = m.normals;
  for (let j = 0; j <= ROWS; j++) {
    const a = (j * (S + 1)) * 3, b = (j * (S + 1) + S) * 3;
    const v = V.norm([Nn[a] + Nn[b], Nn[a + 1] + Nn[b + 1], Nn[a + 2] + Nn[b + 2]]);
    Nn[a] = Nn[b] = v[0]; Nn[a + 1] = Nn[b + 1] = v[1]; Nn[a + 2] = Nn[b + 2] = v[2];
  }
  // outward check: winding must agree with the radial direction
  orient(m.positions, m.indices, (a) => {
    const p = m.positions; const y = p[a * 3 + 1], uh = cl(y / h);
    return y > h ? [0, 1, 0] : [p[a * 3] - bx * uh * uh, 0, p[a * 3 + 2] - bz * uh * uh];
  });
  return m;
}

/** Column joining floor (y0) and roof (y1): flared ends, a fluted waist with growth bulges. Local origin at (0, 0). */
function columnMesh(rnd, y0, y1, r, colorFn) {
  const S = 22, ROWS = 46, ph = rnd() * 6.28, fl = 5 + Math.floor(rnd() * 3);
  const P = [], N = [], U = [], C = [], I = [];
  for (let j = 0; j <= ROWS; j++) {
    const u = j / ROWS, y = y0 - 0.05 + (y1 - y0 + 0.1) * u, w = cl((y - y0) / (y1 - y0));
    const flare = 1.3 * Math.exp(-w / 0.2) + 1.25 * Math.exp(-(1 - w) / 0.2);
    const waist = 1.0 - 0.3 * Math.sin(Math.PI * w) + 0.05 * Math.sin(w * 17 + ph) + 0.025 * Math.sin(w * 53 + ph * 2);
    for (let k = 0; k <= S; k++) {
      const a = (k / S) * 6.2831853;
      const R = r * (waist + flare) * (1 + 0.07 * Math.sin(a * fl + ph + w * 3) + 0.03 * Math.sin(a * 11 + ph));
      const p = [Math.cos(a) * R, y, Math.sin(a) * R];
      P.push(...p); N.push(Math.cos(a), 0, Math.sin(a)); U.push(k / S, w); C.push(...colorFn(p, w));
    }
  }
  for (let j = 0; j < ROWS; j++) for (let k = 0; k < S; k++) {
    const q = j * (S + 1) + k; I.push(q, q + 1, q + S + 2, q, q + S + 2, q + S + 1);
  }
  const m = rawMesh(P, N, U, C, I);
  E.computeNormals(m);
  orient(m.positions, m.indices, (a) => [m.positions[a * 3], 0, m.positions[a * 3 + 2]]);
  return m;
}


// ───────────────────────────── cave shape ─────────────────────────────
function makeShape(seed, X = null) {
  const n = E.makeNoise(seed);
  const D = CAVE_LAKE_DIMS, L = D.level;
  const river = E.catmullRom(RIVER.map(([x, z]) => [x, 0, z]), 40);
  const riverDist = (x, z) => {
    let best = 1e9, bu = 0;
    for (let i = 0; i < river.length - 1; i++) {
      const ax = river[i][0], az = river[i][2], vx = river[i + 1][0] - ax, vz = river[i + 1][2] - az, L2 = vx * vx + vz * vz || 1e-9;
      const s = cl(((x - ax) * vx + (z - az) * vz) / L2), d = Math.hypot(x - ax - vx * s, z - az - vz * s);
      if (d < best) { best = d; bu = (i + s) / (river.length - 1); }
    }
    return [best, bu];
  };
  const lakeSd0 = (x, z) => {
    const dx = (x - LAKE.x) / LAKE.rx, dz = (z - LAKE.z) / LAKE.rz;
    const a = Math.atan2(dz, dx);
    return (Math.hypot(dx, dz) - 1 - 0.08 * n.fbm2(Math.cos(a) * 1.6 + 3, Math.sin(a) * 1.6 + 3, { octaves: 3 })) * Math.min(LAKE.rx, LAKE.rz);
  };
  // extended mode (scenes/cave-lake-extended.js): the lake and the river channel continue past the old cube
  const lakeSd = X && X.lake ? (x, z) => X.lake(x, z, lakeSd0(x, z), n) : lakeSd0;
  // water body signed distance (lake + river channel), negative in the water
  const waterSdFrom = (x, z, d, ls) => smin(ls, d - RIVER_W * (1 + 0.2 * n.fbm2(x * 3, z * 3, { octaves: 2 })), 0.2);
  const waterSd = (x, z) => waterSdFrom(x, z, riverDist(x, z)[0], lakeSd(x, z));
  const gourZone = (x, z) => sm(GOURS.r, GOURS.r * 0.55, Math.hypot(x - GOURS.x, z - GOURS.z));
  // shore relief: rolling rock, a sand beach on the right, the flowstone mound, column feet
  const shore = (x, z) => {
    let y = D.floor + 0.035 * n.fbm2(x * 1.8 + 4, z * 1.8, { octaves: 4 }) + 0.012 * n.fbm2(x * 6, z * 6 + 3, { octaves: 3 });
    y -= 0.05 * sm(0.3, 0.8, x) * sm(-0.2, 0.4, z);   // lower sandy beach on the right
    const df = Math.hypot(x - FLOWSTONE.x, z - FLOWSTONE.z);
    y += FLOWSTONE.h * Math.exp(-(df * df) / (FLOWSTONE.r * FLOWSTONE.r)) * (1 + 0.06 * Math.sin(df * 90 + n.value2(x * 6, z * 6) * 3));
    for (const [cx, cz, r] of COLUMNS) y += 0.06 * Math.exp(-Math.max(0, Math.hypot(x - cx, z - cz) - r) / 0.06);
    return y;
  };
  // rimstone dams: terraces stepping up from the lake edge, scalloped rims, a shallow pool behind each rim
  const gour = (s) => {
    const w = GOURS.width, dh = GOURS.step;
    const k = Math.max(0, Math.floor(s / w)), u = s / w - k;
    const rim = (uu) => 0.62 * dh * Math.exp(-Math.pow(uu / 0.13, 2));
    return { y: L + k * dh + 0.25 * dh + dh * sm(0.8, 1.0, u) + rim(u) + rim(u - 1), k, level: L + k * dh + 0.87 * dh - 0.002 };
  };
  const gourS = (x, z, dl) => dl + 0.022 * n.fbm2(x * 7 + 2, z * 7, { octaves: 2 }) + 0.012 * Math.sin(Math.atan2(z - GOURS.z, x - GOURS.x) * 9 + dl * 30);
  function floorAt(x, z) {
    const [dr, ru] = riverDist(x, z);
    const ls = lakeSd(x, z);
    const dl = waterSdFrom(x, z, dr, ls);
    const riverness = sm(0.25, 0.05, dr) * sm(-0.5, -0.1, -ls);
    // basin: deep in the lake, a shallower bed in the river channel
    const maxD = D.lakeDepth * (1 - 0.65 * riverness) + 0.02 * ru;
    const kk = cl(-dl / 0.5);
    const bed = L - maxD * (1 - Math.pow(1 - kk, 2)) - 0.006 + 0.012 * n.fbm2(x * 4, z * 4 + 9, { octaves: 3 }) * kk;
    let y;
    if (dl < 0) y = bed;
    else y = L - 0.006 + (shore(x, z) - L + 0.006) * sm(0, 0.26, dl);
    // rimstone terraces on the left shore
    const gz = gourZone(x, z);
    if (gz > 0 && dl > -0.06) {
      const s = gourS(x, z, dl);
      const g = gour(Math.max(0, s));
      const blend = gz * sm(-0.05, 0.005, dl) * (1 - sm(0.3, 0.42, s));
      y = y + (Math.max(g.y, bed) - y) * blend;
    }
    return y;
  }
  /** Pool water level at (x, z) (rimstone pools), or -1. */
  function poolAt(x, z, dlKnown) {
    if (gourZone(x, z) < 0.5) return -1;
    const dl = dlKnown ?? waterSd(x, z);
    if (dl < 0.004) return -1;
    const s = gourS(x, z, dl);
    if (s > 0.3) return -1;
    const g = gour(s);
    return { level: g.level, k: g.k };
  }
  const ceil = (x, z) => {
    // heavy roof: lumpy, lower toward the sides, knobs where stalactites cluster, ridges where curtains hang
    const r2 = (x * x + z * z) / 1.4;
    return D.ceil + 0.09 * (1 - Math.min(1, r2)) + 0.07 * n.fbm2(x * 2.4 + 11, z * 2.4 - 2, { octaves: 4 }) + 0.02 * n.fbm2(x * 8 - 3, z * 8, { octaves: 2 })
      - 0.09 * COLUMNS.reduce((s, [cx, cz, r]) => Math.max(s, Math.exp(-Math.max(0, Math.hypot(x - cx, z - cz) - r) / 0.1)), 0);
  };
  const top = (x, z) => D.top - 0.014 + 0.014 * n.fbm2(x * 3.1, z * 3.1 + 7, { octaves: 3 }) + 0.006 * n.fbm2(x * 10, z * 10 + 1, { octaves: 2 });
  return { floorAt, poolAt, ceil, top, waterSd, lakeSd, riverDist, gourZone, noise: n, river };
}

function buildGrid() {
  const D = CAVE_LAKE_DIMS, { slab } = D, N = D.n;
  const hw = slab.width / 2, hd = slab.depth / 2, r = slab.radius;
  const dx = slab.width / N, dz = slab.depth / N;
  const gx = new Float32Array((N + 1) * (N + 1)), gz = new Float32Array((N + 1) * (N + 1));
  for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
    const [x, z] = rrProject(-hw + i * dx, -hd + j * dz, hw, hd, r); gx[j * (N + 1) + i] = x; gz[j * (N + 1) + i] = z;
  }
  const ring = [];
  for (let i = 0; i <= N; i++) ring.push(i);
  for (let j = 1; j <= N; j++) ring.push(j * (N + 1) + N);
  for (let i = N - 1; i >= 0; i--) ring.push(N * (N + 1) + i);
  for (let j = N - 1; j >= 1; j--) ring.push(j * (N + 1));
  const I = new Uint32Array(N * N * 6);
  let t = 0;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const q = j * (N + 1) + i;
    if ((i + j) & 1) { I[t++] = q; I[t++] = q + 1; I[t++] = q + N + 2; I[t++] = q; I[t++] = q + N + 2; I[t++] = q + N + 1; }
    else { I[t++] = q; I[t++] = q + 1; I[t++] = q + N + 1; I[t++] = q + 1; I[t++] = q + N + 2; I[t++] = q + N + 1; }
  }
  return { gx, gz, ring, I, hw, hd, r, dx, N };
}

/** Heightfield over the grid from per-vertex heights; colorFn(x, y, z, normal, k) -> linear rgb. */
function surface(G, ys, colorFn, facing) {
  const nv = G.gx.length;
  const P = new Float32Array(nv * 3), Uv = new Float32Array(nv * 2);
  for (let k = 0; k < nv; k++) {
    P[k * 3] = G.gx[k]; P[k * 3 + 1] = ys[k]; P[k * 3 + 2] = G.gz[k];
    Uv[k * 2] = (G.gx[k] + G.hw) / (2 * G.hw); Uv[k * 2 + 1] = (G.gz[k] + G.hd) / (2 * G.hd);
  }
  const I = G.I.slice();
  orient(P, I, () => [0, facing, 0]);
  const m = rawMesh(P, new Float32Array(nv * 3), Uv, new Float32Array(nv * 3), I);
  E.computeNormals(m);
  const Nn = m.normals;
  for (let k = 0; k < nv; k++) {
    if (Nn[k * 3 + 1] * facing < 0) { Nn[k * 3] *= -1; Nn[k * 3 + 1] *= -1; Nn[k * 3 + 2] *= -1; }
    const c = colorFn(P[k * 3], P[k * 3 + 1], P[k * 3 + 2], [Nn[k * 3], Nn[k * 3 + 1], Nn[k * 3 + 2]], k);
    m.colors[k * 3] = c[0]; m.colors[k * 3 + 1] = c[1]; m.colors[k * 3 + 2] = c[2];
  }
  return m;
}

function buildBlock(shape, pal, X = null) {
  const D = CAVE_LAKE_DIMS, G = X ? X.grid(shape) : buildGrid(), nz = shape.noise, L = D.level, base = D.base;
  const col = (k) => E.color(pal[k]);
  const nv = G.gx.length;
  const F = new Float32Array(nv), Cc = new Float32Array(nv), T = new Float32Array(nv), WS = new Float32Array(nv);
  for (let k = 0; k < nv; k++) {
    const x = G.gx[k], z = G.gz[k];
    F[k] = shape.floorAt(x, z); Cc[k] = shape.ceil(x, z); T[k] = shape.top(x, z); WS[k] = shape.waterSd(x, z);
  }
  const rock = col('rock'), rockL = col('rockLight'), wet = col('wetRock'), calcite = col('calcite'), ochre = col('ochre');
  const flow = col('flow'), gourC = col('gour'), gourP = col('gourPool');
  const sand = col('sand'), wetSand = col('wetSand'), mud = col('mud'), bedC = col('bed'), deepC = col('deepBed');
  const floorCol = (x, y, z, nrm, k) => {
    const dl = WS[k], below = L - y;
    let c;
    if (below > 0.003) {
      // lake bed: pale silt and pebbles in the shallows, dark toward the deep centre
      c = mix3(bedC, deepC, sm(0.02, 0.25, below));
      c = mix3(c, rockL, cl(nz.value2(x * 60, z * 60) - 0.6) * 0.5 * (1 - sm(0.05, 0.2, below)));
    } else {
      // shore: grey rock, sand beach on the right, mud bank at the back right, wet dark band at the waterline
      c = mix3(rock, rockL, sm(-0.2, 0.5, nz.fbm2(x * 4 + 1, z * 4, { octaves: 3 })) * 0.5);
      const beach = sm(0.25, 0.6, x) * sm(-0.1, 0.25, z) * (1 - sm(0.12, 0.4, dl));
      c = mix3(c, mix3(sand, wetSand, sm(0.08, 0.0, dl)), beach);
      const mudZ = sm(0.2, 0.55, x) * sm(0.0, -0.35, z) * (1 - sm(0.1, 0.45, dl));
      c = mix3(c, mud, mudZ * 0.9);
      c = mix3(c, wet, sm(0.05, 0.0, dl) * (1 - beach) * 0.7);
      // flowstone mound and the rimstone terraces: calcite, ochre bands
      const df = Math.hypot(x - FLOWSTONE.x, z - FLOWSTONE.z);
      const fz = sm(FLOWSTONE.r * 1.5, FLOWSTONE.r * 0.6, df);
      c = mix3(c, mix3(flow, ochre, 0.3 + 0.3 * Math.sin(df * 80)), fz);
      const gz = shape.gourZone(x, z) * (1 - sm(0.32, 0.45, dl));
      const pool = gz > 0 ? shape.poolAt(x, z, dl) : -1;
      c = mix3(c, pool !== -1 && y < pool.level ? gourP : gourC, gz);
      // steep faces (rim fronts, banks) darker
      c = c.map((v) => v * (0.78 + 0.22 * cl(nrm[1])));
    }
    const v = 1 + 0.06 * nz.value2(x * 37, z * 37);
    return c.map((t) => t * v);
  };
  const roofC = col('roof');
  const ceilCol = (x, y, z, nrm) => {
    // roof: dark limestone with pale calcite drip streaks and patches of moonmilk
    const streak = nz.fbm3(x * 22, y * 2, z * 22, { octaves: 3 });
    let c = mix3(roofC, calcite, sm(0.15, 0.6, streak) * 0.45);
    c = mix3(c, ochre, sm(0.35, 0.75, nz.fbm2(x * 5 + 3, z * 5, { octaves: 2 })) * 0.25);
    return c.map((v) => v * (0.85 + 0.1 * nz.value2(x * 41, z * 41)));
  };
  const topC = col('top'), mossC = col('moss');
  const topCol = (x, y, z, nrm) => {
    const mz = sm(0.0, 0.5, nz.fbm2(x * 2.6 + 4, z * 2.6, { octaves: 3 })) * 0.6;
    return mix3(topC, mossC, mz).map((t) => t * (1 + 0.06 * nz.value2(x * 23, z * 23)));
  };
  const floorM = surface(G, F, floorCol, 1);
  const ceilM = surface(G, Cc, ceilCol, -1);
  const topM = X ? null : surface(G, T, topCol, 1);   // extended: no ground on top, no cut faces (G.ring is empty)

  // sides: a clean cut with grey limestone beds (dense rows: no colour smear)
  const cutC = col('cut'), bandC = col('cutBand');
  const cutAt = (x, y, z) => {
    const along = x + z;
    const yy = y + 0.012 * Math.sin(along * 2.1 + 1.3) + 0.006 * nz.value2(along * 5, 1.7);
    const kk = yy * 5.8, bedId = Math.floor(kk), fr = kk - bedId;
    let c = mix3(cutC, bandC, (0.5 + 0.5 * Math.sin(bedId * 12.9898 + 0.7)) * 0.5);
    c = mix3(c, bandC, Math.min(1, sm(0.035, 0.0, fr) + sm(0.965, 1.0, fr)) * 0.8);
    c = mix3(c, wet, sm(0.62, 0.95, nz.value2(along * 41, y * 41)) * 0.2);
    return c.map((v) => v * (1 + 0.025 * nz.value2(along * 90, y * 90)));
  };
  const SP = [], SN = [], SU = [], SC = [], SI = [];
  const R = G.ring.length;
  const strip = (lower) => {
    const ROWS = lower ? 44 : 40, RS = ROWS + 1, s0 = SP.length / 3;
    for (let k = 0; k < R; k++) {
      const q = G.ring[k], x = G.gx[q], z = G.gz[q], nrm = rrNormal(x, z, G.hw, G.hd, G.r);
      const f = F[q], c = Cc[q], Tt = T[q];
      for (let j = 0; j <= ROWS; j++) {
        const u = j / ROWS, y = lower ? f * (1 - u) : c + (Tt - c) * u;
        let cc = cutAt(x, y, z);
        if (lower) cc = mix3(cc, floorM.colors.subarray(q * 3, q * 3 + 3), sm(0.02, 0.0, f - y) * 0.7);
        else {
          cc = mix3(cc, topM.colors.subarray(q * 3, q * 3 + 3), sm(0.015, 0.0, Tt - y));
          cc = mix3(cc, ceilM.colors.subarray(q * 3, q * 3 + 3), sm(0.02, 0.0, y - c) * 0.7);
        }
        SP.push(x, y, z); SN.push(...nrm); SU.push(k / R, y / D.height); SC.push(...cc);
      }
    }
    for (let k = 0; k < R; k++) {
      const a = s0 + k * RS, b = s0 + ((k + 1) % R) * RS;
      for (let j = 0; j < ROWS; j++) SI.push(a + j, a + j + 1, b + j + 1, a + j, b + j + 1, b + j);
    }
  };
  let skirt = null;
  if (!X) {
  strip(true); strip(false);
  orient(SP, SI, (a, b, c) => [SN[a * 3] + SN[b * 3] + SN[c * 3], 0, SN[a * 3 + 2] + SN[b * 3 + 2] + SN[c * 3 + 2]]);
  const capStart = SP.length / 3, capI = [], capC = cutC.map((v) => v * 0.5);
  SP.push(0, 0, 0); SN.push(0, -1, 0); SU.push(0.5, 0.5); SC.push(...capC);
  for (let k = 0; k < R; k++) { const q = G.ring[k]; SP.push(G.gx[q], 0, G.gz[q]); SN.push(0, -1, 0); SU.push(0, 0); SC.push(...capC); }
  for (let k = 0; k < R; k++) capI.push(capStart, capStart + 1 + k, capStart + 1 + ((k + 1) % R));
  orient(SP, capI, () => [0, -1, 0]);
  SI.push(...capI);
  skirt = rawMesh(SP, SN, SU, SC, SI);
  }

  // ── water: lake + river surface (flag x = 1), rimstone pools (flag x = 1, own level), cut face (flag y = 1). World. ──
  const WP = [], WN = [], WU = [], WC = [], WI = [];
  const vmap = new Map();
  const vid = (q, y) => {
    const key = q * 4096 + Math.round((y - L) * 1000) + 1000;
    if (vmap.has(key)) return vmap.get(key);
    const id = WP.length / 3; vmap.set(key, id);
    WP.push(G.gx[q], base + y, G.gz[q]); WN.push(0, 1, 0); WU.push(0, 0); WC.push(1, 0, 0);
    return id;
  };
  const PL = new Float32Array(nv);
  for (let k = 0; k < nv; k++) { const p = shape.poolAt(G.gx[k], G.gz[k], WS[k]); PL[k] = p === -1 ? -1 : p.level + p.k * 1000; }
  for (let t = 0; t < G.I.length; t += 3) {
    const a = G.I[t], b = G.I[t + 1], c = G.I[t + 2];
    // lake / river: any corner below the still level (a little overlap into the shore is cut off by the shader)
    if (F[a] < L + 0.004 || F[b] < L + 0.004 || F[c] < L + 0.004) {
      if (WS[a] < 0.2 || WS[b] < 0.2 || WS[c] < 0.2) { WI.push(vid(a, L), vid(b, L), vid(c, L)); continue; }
    }
    // rimstone pool: all three corners in the same pool
    if (PL[a] >= 0 && PL[a] === PL[b] && PL[a] === PL[c]) {
      const lv = PL[a] % 1000;   // decode: level + pool index * 1000
      if (F[a] < lv + 0.002 || F[b] < lv + 0.002 || F[c] < lv + 0.002) WI.push(vid(a, lv), vid(b, lv), vid(c, lv));
    }
  }
  orient(WP, WI, () => [0, 1, 0]);
  const wallStart = WP.length / 3, wallI = [];
  for (let k = 0; k < R; k++) {
    const q = G.ring[k], x = G.gx[q], z = G.gz[q], nrm = rrNormal(x, z, G.hw, G.hd, G.r);
    WP.push(x, base + Math.min(F[q], L), z, x, base + L, z); WN.push(...nrm, ...nrm); WU.push(0, 0, 0, 1); WC.push(0, 1, 0, 0, 1, 0);
  }
  for (let k = 0; k < R; k++) {
    const q0 = G.ring[k], q1 = G.ring[(k + 1) % R];
    if (F[q0] >= L && F[q1] >= L) continue;
    const a = wallStart + k * 2, b = wallStart + ((k + 1) % R) * 2;
    wallI.push(a, a + 1, b + 1, a, b + 1, b);
  }
  orient(WP, wallI, (a, b, c) => [WN[a * 3] + WN[b * 3] + WN[c * 3], 0, WN[a * 3 + 2] + WN[b * 3 + 2] + WN[c * 3 + 2]]);
  WI.push(...wallI);
  const water = rawMesh(WP, WN, WU, WC, WI);
  return { floor: floorM, ceil: ceilM, top: topM, skirt, water, F, Cc, G };
}

// ───────────────────────────── speleothems ─────────────────────────────
function buildSpeleothems(shape, pal, seed) {
  const D = CAVE_LAKE_DIMS, rng = E.makeNoise(seed + 13), rnd = () => rng.rand(), nz = shape.noise, L = D.level;
  const hw = D.slab.width / 2, hd = D.slab.depth / 2, cr = D.slab.radius;
  const calcite = E.color(pal.calcite), ochre = E.color(pal.ochre), rock = E.color(pal.rockLight), roof = E.color(pal.roof);
  const dripCol = (tint, dirty) => (p, u) => {
    // calcite with faint, irregular iron bands; dirtier toward the root, wet and paler toward the tip
    const band = sm(0.55, 0.95, nz.fbm3(p[0] * 30 + tint * 7, p[1] * 70, p[2] * 30, { octaves: 2 }) * 0.5 + 0.5);
    let c = mix3(calcite, ochre, band * 0.3 * (1 - u * 0.6) * (0.4 + 0.6 * Math.abs(Math.sin(tint * 3))));
    c = mix3(c, mix3(rock, roof, 0.4), dirty * (1 - u) * (0.5 + 0.4 * Math.sin(tint * 5)));
    return c.map((v) => v * (0.86 + 0.24 * u));
  };
  const inside = (x, z, m) => rrSdf(x, z, hw, hd, cr) < -m;
  const out = [], tips = [];
  const placed = [];
  const free = (x, z, d) => placed.every(([px, pz]) => Math.hypot(px - x, pz - z) > d);
  // stalactites: many, varied (a few big ones over the lake so the mirror shows them)
  let tries = 0;
  while (placed.length < 96 && tries < 9000) {
    tries++;
    const x = (rnd() * 2 - 1) * hw, z = (rnd() * 2 - 1) * hd;
    if (!inside(x, z, 0.1) || !free(x, z, 0.05)) continue;
    if (COLUMNS.some(([cx, cz]) => Math.hypot(x - cx, z - cz) < 0.14)) continue;
    const overLake = shape.waterSd(x, z) < 0;
    const big = rnd() < (overLake ? 0.4 : 0.22);
    const c = shape.ceil(x, z), f = shape.floorAt(x, z);
    const len = Math.min((c - Math.max(f, L)) * 0.55, big ? 0.22 + rnd() * 0.36 : 0.04 + rnd() * 0.15);
    const rad = (0.012 + len * 0.13) * (0.8 + 0.5 * rnd());
    const m = dripstone(rnd, len, rad, { bend: 0.1, rows: big ? 34 : undefined, segs: big ? 16 : 12, bands: 0.2 }, dripCol(rnd(), 0.4));
    out.push(E.transformMesh(m, M4.trs([x, D.base + c + 0.012, z], [Math.PI, rnd() * 6.28, 0], [1, 1, 1])));
    placed.push([x, z]);
    if (overLake) tips.push({ x, z, y: D.base + c - len - 0.004, len, rad });
  }
  // soda straws: clusters of thin straws
  let straws = 0; tries = 0;
  while (straws < 70 && tries < 4000) {
    tries++;
    const cx = (rnd() * 2 - 1) * hw, cz = (rnd() * 2 - 1) * hd;
    if (!inside(cx, cz, 0.12)) continue;
    const k = 4 + Math.floor(rnd() * 5);
    for (let i = 0; i < k; i++) {
      const x = cx + (rnd() - 0.5) * 0.07, z = cz + (rnd() - 0.5) * 0.07;
      const len = 0.025 + rnd() * 0.1, r = 0.0024 + rnd() * 0.0012;
      const m = dripstone(rnd, len, r, { segs: 6, rows: 5, exp: 0.05, flare: 0.5, flute: 0.02, tipR: r, bend: 0.02 }, () => mix3(calcite, [0.95, 0.9, 0.78], 0.4));
      out.push(E.transformMesh(m, M4.trs([x, D.base + shape.ceil(x, z) + 0.004, z], [Math.PI, 0, 0], [1, 1, 1])));
      straws++;
    }
  }
  // stalagmites on the shore: candles, a few broad "fried egg" bosses
  const candle = (taper) => (u) => (1 - taper * u) * Math.pow(Math.max(0, 1 - Math.pow(u, 4)), 0.5);
  let mites = 0; tries = 0;
  while (mites < 30 && tries < 6000) {
    tries++;
    const x = (rnd() * 2 - 1) * hw, z = (rnd() * 2 - 1) * hd;
    if (!inside(x, z, 0.14)) continue;
    const dl = shape.waterSd(x, z);
    if (dl < 0.06 || shape.gourZone(x, z) > 0.2) continue;
    if (x > 0.35 && z > 0.2 && z < 0.95) continue;   // keep the jetty / beach clear
    if (COLUMNS.some(([cx, cz]) => Math.hypot(x - cx, z - cz) < 0.16)) continue;
    const f = shape.floorAt(x, z);
    const tall = rnd() < 0.35;
    const len = tall ? 0.14 + rnd() * 0.3 : 0.03 + rnd() * 0.1;
    const rad = (0.02 + len * 0.13) * (0.85 + 0.4 * rnd());
    const m = dripstone(rnd, len, rad, { profile: candle(0.3 + 0.35 * rnd()), flare: 0.35, bend: 0.05, tipR: 0.002, bands: 0.12, flute: 0.035, drop: 0, rows: 28 }, dripCol(rnd() + 3, 0.3));
    out.push(E.transformMesh(m, M4.trs([x, D.base + f - 0.008, z], [0, rnd() * 6.28, 0], [1, 1, 1])));
    mites++;
  }
  // columns
  for (const [x, z, r] of COLUMNS) {
    const m = columnMesh(rnd, shape.floorAt(x, z), shape.ceil(x, z), r, dripCol(rnd() + 6, 0.25));
    out.push(E.transformMesh(m, M4.trs([x, D.base, z], [0, rnd() * 6.28, 0], [1, 1, 1])));
  }
  return { mesh: merge(out), tips, count: { stalactites: placed.length, sodaStraws: straws, stalagmites: mites, columns: COLUMNS.length } };
}

/** Curtains (draperies): thin folded sheets hanging along a curve on the roof, with translucent "cave bacon" bands. */
function buildCurtains(shape, pal, seed, extPaths = null) {
  const D = CAVE_LAKE_DIMS, rng = E.makeNoise(seed + 29), rnd = () => rng.rand();
  const calcite = E.color(pal.calcite), bacon = E.color(pal.bacon), ochre = E.color(pal.ochre);
  const paths = extPaths || [
    [[-0.3, -0.72], [-0.05, -0.62], [0.2, -0.7], [0.42, -0.6]],
    [[0.62, 0.05], [0.7, -0.18], [0.66, -0.4]],
    [[-0.72, 0.62], [-0.5, 0.78], [-0.3, 0.74]],
  ];
  const out = [];
  paths.forEach((pts, pi) => {
    const path = E.catmullRom(pts.map(([x, z]) => [x, 0, z]), 70);
    const NS = path.length, ROWS = 14, TH = 0.0035;
    const P = [], N = [], U = [], C = [], I = [];
    const hmax = 0.12 + 0.1 * rnd();
    // per-column hang length (wavy bottom edge) and fold offset
    const cols = path.map((p, i) => {
      const u = i / (NS - 1);
      const tn = V.norm(V.sub(path[Math.min(NS - 1, i + 1)], path[Math.max(0, i - 1)]));
      const nrm = [-tn[2], 0, tn[0]];
      const end = Math.sin(Math.PI * u);
      const h = hmax * (0.35 + 0.65 * end) * (0.75 + 0.25 * Math.sin(u * 37 + pi) + 0.12 * Math.sin(u * 91 + pi * 2));
      const fold = 0.022 * Math.sin(u * 34 * (1 + 0.2 * pi) + pi);
      return { p, nrm, h, fold };
    });
    for (const side of [1, -1]) {
      const s0 = P.length / 3;
      for (let i = 0; i < NS; i++) {
        const { p, nrm, h, fold } = cols[i];
        const roof = D.base + shape.ceil(p[0], p[2]) + 0.01;
        for (let j = 0; j <= ROWS; j++) {
          const v = j / ROWS, y = roof - (h + 0.01) * v;
          const off = fold * (0.4 + 0.6 * v) + side * TH * (1 - 0.6 * v);
          const q = [p[0] + nrm[0] * off, y, p[2] + nrm[2] * off];
          P.push(...q); N.push(nrm[0] * side, 0, nrm[2] * side); U.push(i / (NS - 1), v);
          // bands parallel to the edge: alternating cream and rust (cave bacon), paler at the drip edge
          const band = 0.5 + 0.5 * Math.sin(v * h * 260 + Math.sin(i * 0.3) * 0.8);
          let c = mix3(calcite, bacon, sm(0.35, 0.9, band) * 0.75);
          c = mix3(c, ochre, 0.15 * Math.sin(i * 0.21 + pi));
          if (v > 0.9) c = mix3(c, calcite, (v - 0.9) * 8);
          C.push(...c);
        }
      }
      for (let i = 0; i < NS - 1; i++) for (let j = 0; j < ROWS; j++) {
        const q = s0 + i * (ROWS + 1) + j; I.push(q, q + 1, q + ROWS + 2, q, q + ROWS + 2, q + ROWS + 1);
      }
    }
    const m = rawMesh(P, N, U, C, I);
    E.computeNormals(m);
    // keep each side's normals pointing away from the sheet's centre line, then fix the winding to agree
    const half = NS * (ROWS + 1);
    for (let k = 0; k < P.length / 3; k++) {
      const i = Math.floor((k % half) / (ROWS + 1)), side = k < half ? 1 : -1;
      const want = cols[i].nrm.map((v) => v * side);
      const Nn = m.normals;
      if (Nn[k * 3] * want[0] + Nn[k * 3 + 2] * want[2] < 0) { Nn[k * 3] *= -1; Nn[k * 3 + 1] *= -1; Nn[k * 3 + 2] *= -1; }
    }
    orientByNormals(m);
    out.push(m);
  });
  return merge(out);
}

/** Loose rocks and pebbles on the shore and the beach. */
function buildRubble(shape, pal, seed) {
  const D = CAVE_LAKE_DIMS, rng = E.makeNoise(seed + 41), rnd = () => rng.rand(), nz = shape.noise;
  const hw = D.slab.width / 2, rock = E.color(pal.rockLight), wet = E.color(pal.wetRock);
  const out = [];
  for (let i = 0; i < 60; i++) {
    const x = (rnd() * 2 - 1) * hw, z = (rnd() * 2 - 1) * hw;
    if (rrSdf(x, z, hw, hw, D.slab.radius) > -0.08) continue;
    const dl = shape.waterSd(x, z);
    if (dl < -0.05 || shape.gourZone(x, z) > 0.3) continue;
    if (x > 0.38 && Math.abs(z - JETTY.z) < 0.14) continue;
    const r = 0.008 + rnd() * rnd() * (dl < 0.15 ? 0.03 : 0.06);
    const m = facet(E.icosphere({ radius: r, detail: 1, displace: (v) => 0.22 * nz.simplex3(v[0] * 2 + i, v[1] * 2, v[2] * 2) }));
    E.paintMesh(m, (p, n) => mix3(rock, wet, 0.3 + 0.4 * cl(-n[1]) + (dl < 0.08 ? 0.3 : 0)));
    out.push(E.transformMesh(m, M4.trs([x, D.base + shape.floorAt(x, z) + r * 0.15, z], [rnd(), rnd() * 6, rnd()], [1.2, 0.65, 1])));
  }
  return merge(out);
}

// ───────────────────────────── jetty, boat, lanterns ─────────────────────────────
function box(w, h, d, r = 0.002) { return E.roundedBox({ width: w, height: h, depth: d, radius: r, segments: 2, inner: 1 }); }

function buildJetty(shape, pal, seed) {
  const D = CAVE_LAKE_DIMS, rng = E.makeNoise(seed + 61), rnd = () => rng.rand(), L = D.level, base = D.base;
  const wood = E.color(pal.wood), dark = E.color(pal.woodDark);
  const parts = [];
  const deckY = base + L + JETTY.deck;
  const len = JETTY.x0 - JETTY.x1, cx = (JETTY.x0 + JETTY.x1) / 2;
  const paint = (m, c, k = 1) => E.paintMesh(m, (p) => c.map((v) => v * k * (0.85 + 0.25 * Math.sin(p[0] * 210 + p[2] * 37) * Math.sin(p[1] * 80 + p[0] * 400))));
  // planks across the jetty, weathered and a little uneven; one missing near the end
  const NP = Math.floor(len / 0.034);
  for (let i = 0; i < NP; i++) {
    if (i === NP - 4) continue;
    const x = JETTY.x0 - 0.017 - i * 0.034;
    const m = paint(box(0.028, 0.008, JETTY.w * (0.96 + 0.08 * rnd())), mix3(wood, dark, rnd() * 0.45));
    parts.push(E.transformMesh(m, M4.trs([x, deckY + (rnd() - 0.5) * 0.003, JETTY.z + (rnd() - 0.5) * 0.01], [(rnd() - 0.5) * 0.04, (rnd() - 0.5) * 0.05, 0], [1, 1, 1])));
  }
  // stringers
  for (const s of [-1, 1]) {
    const m = paint(box(len + 0.04, 0.018, 0.016), dark, 0.9);
    parts.push(E.transformMesh(m, M4.trs([cx, deckY - 0.013, JETTY.z + s * JETTY.w * 0.38], [0, 0, 0], [1, 1, 1])));
  }
  // posts from the bed (or the shore) up past the deck; the two at the end stand higher
  const posts = [];
  for (let i = 0; i < 4; i++) {
    const x = JETTY.x0 - 0.04 - i * (len - 0.06) / 3;
    for (const s of [-1, 1]) {
      const z = JETTY.z + s * JETTY.w * 0.5;
      const yb = base + shape.floorAt(x, z) - 0.02, yt = deckY + (i === 3 ? 0.09 : 0.02);
      const r = 0.012 + rnd() * 0.003;
      const prof = [[0, yb], [r, yb]];
      for (let k = 0; k <= 8; k++) { const u = k / 8; prof.push([r * (1 + 0.06 * Math.sin(u * 17 + i + s)), yb + (yt - yb) * u]); }
      prof.push([r * 0.8, yt + 0.004], [0, yt + 0.006]);
      const m = E.lathe(prof, { segments: 10 });
      // dark, slimy below the waterline
      E.paintMesh(m, (p) => (p[1] < base + L + 0.01 ? mix3(dark, [0.12, 0.16, 0.1], 0.5) : mix3(wood, dark, 0.35)).map((v) => v * (0.85 + 0.2 * Math.sin(p[1] * 300 + i))));
      parts.push(E.transformMesh(m, M4.trs([x, 0, z], [0, 0, 0], [1, 1, 1])));
      posts.push([x, yt, z]);
    }
  }
  // lantern arm on the end post (the far post on the lake side)
  const endPost = posts[posts.length - 2];
  const arm = paint(box(0.075, 0.012, 0.012), dark, 0.9);
  parts.push(E.transformMesh(arm, M4.trs([endPost[0] - 0.03, endPost[1] - 0.006, endPost[2]], [0, 0, 0], [1, 1, 1])));
  const lampAt = [endPost[0] - 0.06, endPost[1] - 0.02, endPost[2]];
  return { mesh: merge(parts), lampAt, posts, deckY };
}

/** Hurricane-style lantern: base, wire guard, glass chimney, cap and bail. Returns metal + glass + flame meshes (local, base at 0). */
function buildLantern(scale = 1) {
  const s = scale;
  const metal = [];
  metal.push(E.lathe([[0, 0], [0.022 * s, 0], [0.024 * s, 0.006 * s], [0.02 * s, 0.014 * s], [0.012 * s, 0.016 * s], [0, 0.016 * s]], { segments: 18 }));   // fount
  metal.push(E.lathe([[0, 0.058 * s], [0.016 * s, 0.058 * s], [0.018 * s, 0.062 * s], [0.012 * s, 0.07 * s], [0.006 * s, 0.074 * s], [0, 0.075 * s]], { segments: 18 }));   // cap
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2 + 0.4;
    metal.push(E.tube([[Math.cos(a) * 0.019 * s, 0.014 * s, Math.sin(a) * 0.019 * s], [Math.cos(a) * 0.022 * s, 0.036 * s, Math.sin(a) * 0.022 * s], [Math.cos(a) * 0.017 * s, 0.058 * s, Math.sin(a) * 0.017 * s]], 0.0012 * s, { radialSegments: 5, segments: 8 }));
  }
  const bail = [];
  for (let k = 0; k <= 10; k++) { const a = Math.PI * (k / 10); bail.push([Math.cos(a) * 0.02 * s, 0.075 * s + Math.sin(a) * 0.022 * s, 0]); }
  metal.push(E.tube(bail, 0.0011 * s, { radialSegments: 5, segments: 20 }));
  const glass = E.lathe([[0.006 * s, 0.016 * s], [0.014 * s, 0.022 * s], [0.018 * s, 0.034 * s], [0.016 * s, 0.046 * s], [0.01 * s, 0.056 * s], [0.008 * s, 0.059 * s]], { segments: 24 });
  const flame = E.lathe([[0, 0.025 * s], [0.0035 * s, 0.028 * s], [0.004 * s, 0.033 * s], [0.002 * s, 0.039 * s], [0, 0.043 * s]], { segments: 12 });
  return { metal: merge(metal), glass, flame, flameY: 0.034 * s };
}

/** A small wooden rowboat: planked hull (outer + inner skin), gunwale, transom, two thwarts, oars. Local: +X bow. */
function buildBoat(pal) {
  const Lb = BOAT.len, B = BOAT.beam, Dp = 0.055, T = 0.005;
  const boatC = E.color(pal.boat), wood = E.color(pal.wood), dark = E.color(pal.woodDark);
  const halfW = (u) => (u >= 0 ? Math.pow(Math.max(0, 1 - Math.pow(u, 2.1)), 0.6) : 1 - 0.3 * u * u) * B / 2;
  const depth = (u) => Dp * (u >= 0 ? Math.pow(Math.max(0, 1 - Math.pow(u, 3)), 0.4) : 1 - 0.25 * u * u);
  const sheer = (u) => 0.012 * u * u + 0.006 * Math.max(0, u) ** 3;
  const NU = 40, NV = 16;
  const skin = (k, inner) => {
    const P = [], N = [], U = [], C = [], I = [];
    for (let i = 0; i <= NU; i++) {
      const u = -1 + 2 * i / NU;
      for (let j = 0; j <= NV; j++) {
        const v = -1 + 2 * j / NV;
        const w = halfW(u) * k, d = depth(u) * k;
        const y = sheer(u) - d * Math.pow(1 - v * v, 0.75) + (inner ? T : 0);
        P.push(u * Lb / 2 * (u > 0 ? 1 : 0.98), y, v * w);
        N.push(0, inner ? 1 : -1, 0); U.push(i / NU, j / NV);
        // planks (strakes) along the hull: alternating tone; outer paint worn to wood near the waterline
        const strake = Math.floor((1 - Math.abs(v)) * 6);
        const base = inner ? mix3(wood, dark, 0.15 + 0.15 * (strake % 2)) : mix3(boatC, dark, 0.1 + 0.12 * (strake % 2));
        const line = Math.abs(((1 - Math.abs(v)) * 6) % 1 - 0.5) > 0.45 ? 0.75 : 1;
        C.push(...base.map((t) => t * line));
      }
    }
    for (let i = 0; i < NU; i++) for (let j = 0; j < NV; j++) {
      const q = i * (NV + 1) + j; I.push(q, q + 1, q + NV + 2, q, q + NV + 2, q + NV + 1);
    }
    const m = rawMesh(P, N, U, C, I);
    E.computeNormals(m);
    const Nn = m.normals;
    for (let q = 0; q < P.length / 3; q++) {
      // outer skin faces away from the keel line, inner skin toward it
      const want = inner ? [0, 1, -P[q * 3 + 2]] : [0, -1, P[q * 3 + 2]];
      if (Nn[q * 3 + 1] * want[1] + Nn[q * 3 + 2] * want[2] * 4 < 0) { Nn[q * 3] *= -1; Nn[q * 3 + 1] *= -1; Nn[q * 3 + 2] *= -1; }
    }
    orientByNormals(m);
    return m;
  };
  const parts = [skin(1, false), skin(0.94, true)];
  // gunwale rails along both sheer lines
  for (const s of [-1, 1]) {
    const pts = [];
    for (let i = 0; i <= 24; i++) { const u = -1 + 2 * i / 24; pts.push([u * Lb / 2 * (u > 0 ? 1 : 0.98), sheer(u) + 0.002, s * halfW(u) * 0.985]); }
    parts.push(E.paintMesh(E.tube(pts, 0.004, { radialSegments: 6, segments: 48 }), dark));
  }
  // transom (flat stern) and thwarts
  const tr = [];
  const ut = -1;
  for (let j = 0; j <= NV; j++) { const v = -1 + 2 * j / NV; tr.push([halfW(ut) * v, sheer(ut) - depth(ut) * Math.pow(1 - v * v, 0.75)]); }
  const transom = E.extrude(tr, { depth: 0.006, bevel: 0.001, bevelSegments: 1 });
  parts.push(E.paintMesh(E.transformMesh(transom, M4.trs([-Lb / 2 * 0.98, 0, 0], [0, Math.PI / 2, 0], [1, 1, 1])), mix3(boatC, dark, 0.3)));
  for (const u of [-0.45, 0.25]) {
    const w = halfW(u) * 1.9;
    parts.push(E.paintMesh(E.transformMesh(box(0.032, 0.006, w), M4.trs([u * Lb / 2, sheer(u) - 0.016, 0], [0, 0, 0], [1, 1, 1])), wood));
  }
  // oars lying across the thwarts
  for (const s of [-1, 1]) {
    const shaft = E.tube([[-0.12, 0, 0], [0.12, 0, 0]], 0.0035, { radialSegments: 6, segments: 2 });
    const blade = box(0.06, 0.003, 0.022, 0.001);
    const oar = merge([shaft, E.transformMesh(blade, M4.trs([0.145, 0, 0], [0, 0, 0], [1, 1, 1]))]);
    E.paintMesh(oar, mix3(wood, [0.8, 0.7, 0.55], 0.2));
    parts.push(E.transformMesh(oar, M4.trs([-0.01, sheer(0) - 0.006, s * 0.028], [0.08 * s, 0.06 * s, 0], [1, 1, 1])));
  }
  return merge(parts);
}

/** A slack mooring rope from the boat's bow to a jetty post (catenary). */
function rope(a, b, sag, pal) {
  const pts = [];
  for (let k = 0; k <= 16; k++) { const u = k / 16; const p = V.add(a, V.scale(V.sub(b, a), u)); p[1] -= sag * 4 * u * (1 - u); pts.push(p); }
  return E.paintMesh(E.tube(pts, 0.0022, { radialSegments: 5, segments: 32 }), pal.rope);
}

// ───────────────────────────── WGSL ─────────────────────────────
const WATER_WGSL = /* wgsl */`
struct LkU {
  dims: vec4f,     // half width, half depth, corner radius, 0
  origin: vec4f,   // lake centre x, cube bottom y, lake centre z, lake level y (world)
  deep: vec4f,     // colour kept after 1 unit of water (linear), absorption scale
  scat: vec4f,     // in-scatter colour (linear), refraction strength
  misc: vec4f,     // ripple slope, reflection (SSR) strength, mirror strength, lantern glint strength
  roof: vec4f,     // roof colour (linear) for the analytic mirror fallback, mean roof y (world)
  flow: vec4f,     // river flow direction xz, flow speed, still-lake radius (beyond it the water drifts)
  gw: vec4f,       // glowworm colour (linear, times strength), density 0..1 (0 = none)
  rip: array<vec4f, ${MAX_RIP}>,   // ripple x, z, start time, amplitude (0 = none)
};
@group(1) @binding(0) var<uniform> LK: LkU;

fn lkHash(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453); }
fn lkNoise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (vec2f(3.0) - 2.0 * f);
  let a = mix(lkHash(i), lkHash(i + vec2f(1.0, 0.0)), u.x);
  let b = mix(lkHash(i + vec2f(0.0, 1.0)), lkHash(i + vec2f(1.0, 1.0)), u.x);
  return mix(a, b, u.y);
}
fn lkFoot(p: vec2f) -> f32 {
  let q = abs(p) - (LK.dims.xy - vec2f(LK.dims.z));
  return length(max(q, vec2f(0.0))) + min(max(q.x, q.y), 0.0) - LK.dims.z;
}
fn lkExit(o: vec3f, d: vec3f) -> f32 {
  let lo = vec3f(-LK.dims.x, LK.origin.y, -LK.dims.y);
  let hi = vec3f(LK.dims.x, LK.origin.w + 0.01, LK.dims.y);
  let dd = select(d, vec3f(1e-6), abs(d) < vec3f(1e-6));
  let inv = vec3f(1.0) / dd;
  let tf = max((lo - o) * inv, (hi - o) * inv);
  return max(min(min(tf.x, tf.y), tf.z), 0.0);
}
// surface slope: faint drifting capillary texture (still lake, moving river) + expanding drip rings
fn lkSlope(p: vec2f, t: f32) -> vec2f {
  let fw = smoothstep(LK.flow.w, LK.flow.w * 1.5, length(p - LK.origin.xz));
  let adv = LK.flow.xy * LK.flow.z * t * fw;
  let rp = (p - adv) * 34.0;
  let g0 = vec2f(lkNoise(rp + vec2f(t * 0.05, 0.0)), lkNoise(rp * 1.37 + vec2f(3.7, 1.1 - t * 0.04))) - vec2f(0.5);
  var g = g0 * LK.misc.x * (0.25 + 1.2 * fw);
  for (var i = 0; i < ${MAX_RIP}; i++) {
    let r = LK.rip[i];
    if (r.w <= 0.0) { continue; }
    let age = t - r.z;
    if (age < 0.0 || age > 7.0) { continue; }
    let dv = p - r.xy;
    let d = length(dv);
    let front = age * 0.16;
    // a short train of rings riding on the expanding front, fading as it spreads
    let env = exp(-pow((d - front) / (0.018 + age * 0.012), 2.0)) * exp(-age * 0.7) / (1.0 + d * 10.0);
    let w = cos((d - front) * 90.0) * env * r.w * 0.35;
    g += dv / max(d, 1e-4) * w;
  }
  return g;
}

// screen-space reflection: march the reflected ray against the opaque depth (returns colour, confidence)
fn lkSSR(o: vec3f, r: vec3f, jit: f32) -> vec4f {
  let maxT = 2.4;
  var prevT = 0.0;
  for (var i = 1; i <= 30; i++) {
    let tt = pow((f32(i) - 1.0 + jit) / 30.0, 1.5) * maxT;
    let q = o + r * tt;
    let cp = F.viewProj * vec4f(q, 1.0);
    if (cp.w <= 0.0) { break; }
    let ndc = cp.xyz / cp.w;
    let suv = vec2f(ndc.x * 0.5 + 0.5, 0.5 - ndc.y * 0.5);
    if (suv.x <= 0.0 || suv.y <= 0.0 || suv.x >= 1.0 || suv.y >= 1.0) { break; }
    let px = clamp(suv * F.viewport.xy, vec2f(0.0), F.viewport.xy - vec2f(1.0));
    let sd = linDepth(opaqueDepthAt(px));
    let qd = linDepth(ndc.z);
    let diff = qd - sd;
    if (diff > 0.0 && diff < 0.05 + tt * 0.06) {
      // refine between the last two samples
      var a = prevT;
      var b = tt;
      for (var k = 0; k < 5; k++) {
        let m = 0.5 * (a + b);
        let qm = o + r * m;
        let cm = F.viewProj * vec4f(qm, 1.0);
        let nm = cm.xyz / cm.w;
        let um = vec2f(nm.x * 0.5 + 0.5, 0.5 - nm.y * 0.5);
        let pm = clamp(um * F.viewport.xy, vec2f(0.0), F.viewport.xy - vec2f(1.0));
        if (linDepth(nm.z) - linDepth(opaqueDepthAt(pm)) > 0.0) { b = m; } else { a = m; }
      }
      let qh = o + r * b;
      let ch = F.viewProj * vec4f(qh, 1.0);
      let uh = vec2f(ch.x / ch.w * 0.5 + 0.5, 0.5 - ch.y / ch.w * 0.5);
      let edge = smoothstep(0.0, 0.06, min(min(uh.x, uh.y), min(1.0 - uh.x, 1.0 - uh.y)));
      return vec4f(sampleOpaque(uh), edge * (1.0 - smoothstep(0.6, 1.0, tt / maxT)));
    }
    prevT = tt;
  }
  return vec4f(0.0);
}

struct WOut {
  @builtin(position) pos: vec4f,
  @location(0) wp: vec3f,
  @location(1) nrm: vec3f,
  @location(2) flags: vec3f,
};
@vertex fn vs_water(@location(0) p: vec3f, @location(1) n: vec3f, @location(2) uv: vec2f, @location(3) col: vec3f) -> WOut {
  var o: WOut;
  o.wp = p;
  o.nrm = n;
  o.flags = col;
  o.pos = F.viewProj * vec4f(p, 1.0);
  return o;
}

@fragment fn fs_water(v: WOut) -> @location(0) vec4f {
  let t = F.camPos.w;
  let fc = v.pos.xy;
  let vpMax = F.viewport.xy - vec2f(1.0);
  let uv = fc * F.viewport.zw;
  let aspect = F.viewport.x * F.viewport.w;
  let isWall = v.flags.y > 0.5;
  let lvl = select(v.wp.y, LK.origin.w, isWall);

  // the opaque point straight behind: where the bed is above this water surface, there is no water here (shoreline)
  let d0 = opaqueDepthAt(fc);
  let h0 = F.invViewProj * vec4f(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0, d0, 1.0);
  let fp0 = h0.xyz / h0.w;
  let gap = lvl - fp0.y;
  if (!isWall && gap <= 0.0 && lkFoot(fp0.xz) < 0.0) { discard; }

  var N = normalize(v.nrm);
  if (!isWall) {
    let g = lkSlope(v.wp.xz, t);
    N = normalize(vec3f(-g.x, 1.0, -g.y));
  }
  let Vd = normalize(F.camPos.xyz - v.wp);
  let rd = -Vd;
  let nv = clamp(dot(N, Vd), 1e-3, 1.0);

  // refraction (screen space), with a fall back where the bent sample is in front of the water
  let surfD = linDepth(v.pos.z);
  let thick0 = max(linDepth(d0) - surfD, 0.0);
  let Nv = (F.view * vec4f(N, 0.0)).xyz;
  let kref = LK.scat.w * 0.04 * sat(thick0 * 3.0) * select(1.0, 0.2, isWall);
  var ruv = uv + vec2f(-Nv.x / aspect, Nv.y) * kref;
  var dr = opaqueDepthAt(clamp(ruv * F.viewport.xy, vec2f(0.0), vpMax));
  if (linDepth(dr) < surfD) { ruv = uv; dr = d0; }
  var hp = F.invViewProj * vec4f(ruv.x * 2.0 - 1.0, 1.0 - ruv.y * 2.0, dr, 1.0);
  var fp = hp.xyz / hp.w;
  if (fp.y > lvl + 0.002) { ruv = uv; fp = fp0; }
  var bg = sampleOpaque(ruv);
  var pathL = 0.0;
  let lost = lkFoot(fp.xz) > 0.01 || fp.y < LK.origin.y - 0.005;
  if (lost) {
    // through the far side of the cube: the lake continues into darkness
    var rt = rd;
    let rf = refract(rd, N, 0.75);
    if (!isWall && dot(rf, rf) > 1e-4) { rt = normalize(rf); }
    pathL = lkExit(v.wp, rt) + 1.2;
    bg = vec3f(0.0);
  } else {
    pathL = min(distance(v.wp, fp), 3.0);
  }

  // Beer-Lambert: shallows clear, the deep centre dark blue-green; the lanterns' light glows into the water near them
  let sigma = -log(max(LK.deep.rgb, vec3f(0.002))) * LK.deep.w;
  let Tr = exp(-sigma * pathL);
  var ws: Surf;
  ws.base = vec3f(1.0); ws.rough = 1.0; ws.metal = 0.0; ws.cc = 0.0; ws.ccr = 0.0; ws.spec = 0.0;
  let glowIn = localLights(v.wp - vec3f(0.0, 0.04, 0.0), vec3f(0.0, 1.0, 0.0), vec3f(0.0, 1.0, 0.0), ws);
  let scat = LK.scat.rgb * (irradiance(vec3f(0.0, 1.0, 0.0)) * 0.2 + glowIn * 0.12);
  let body = bg * Tr + scat * (vec3f(1.0) - Tr);

  var c = body;
  if (!isWall) {
    // mirror: screen-space reflection of the roof, stalactites, jetty and lamps; an analytic lit roof where it misses
    let R = reflect(rd, N);
    var refl = vec3f(0.0);
    if (R.y > 0.02) {
      let tr = (LK.roof.w - v.wp.y) / R.y;
      let pr = v.wp + R * tr;
      var rs: Surf;
      rs.base = LK.roof.rgb; rs.rough = 0.8; rs.metal = 0.0; rs.cc = 0.0; rs.ccr = 0.0; rs.spec = 0.3;
      let inCave = 1.0 - smoothstep(-0.05, 0.05, lkFoot(pr.xz));
      // glowworms on the roof: a sparse field of tiny blue-green points (matches the specks on the roof mesh)
      var worms = vec3f(0.0);
      if (LK.gw.w > 0.0) {
        let gp = pr.xz * 46.0;
        let cell = floor(gp);
        let h = lkHash(cell + vec2f(17.0, 3.0));
        if (h > 1.0 - LK.gw.w) {
          let o = vec2f(lkHash(cell + vec2f(5.0, 9.0)), lkHash(cell + vec2f(1.0, 7.0))) * 0.7 + vec2f(0.15);
          let dd = length(gp - cell - o);
          worms = LK.gw.rgb * exp(-dd * dd * 90.0) * (0.6 + 0.4 * sin(t * 0.7 + h * 40.0));
        }
      }
      refl = (localLights(pr, vec3f(0.0, -1.0, 0.0), -R, rs) + LK.roof.rgb * irradiance(vec3f(0.0, -1.0, 0.0)) * 0.3 + worms) * inCave
           + envColor(R, 0.1, 1.0) * F.ambient.w * 0.5 * (1.0 - inCave);
    } else {
      refl = envColor(R, 0.1, 1.0) * F.ambient.w * 0.4;
    }
    let jit = fract(sin(dot(fc, vec2f(12.9898, 78.233))) * 43758.5453);
    if (LK.misc.y > 0.0) {
      let ss = lkSSR(v.wp + N * 0.002, R, jit);
      refl = mix(refl, ss.rgb, ss.a * LK.misc.y);
    }
    let f0 = 0.02;
    // a dark, still lake reads as a mirror: the Fresnel term is lifted a little (mirror option)
    let fr = min((f0 + (1.0 - f0) * pow(sat(1.0 - nv), 5.0)) * LK.misc.z + 0.06 * (LK.misc.z - 1.0), 1.0);
    // sharp lantern glints on the ripples
    var ls: Surf;
    ls.base = vec3f(0.0); ls.rough = 0.05; ls.metal = 0.0; ls.cc = 0.0; ls.ccr = 0.0; ls.spec = 0.5;
    let glint = min(localLights(v.wp, N, Vd, ls), vec3f(30.0)) * LK.misc.w;
    c = body * (1.0 - fr) + refl * fr + glint;
    // soften the contact line with the shore
    c = mix(sampleOpaque(uv), c, smoothstep(0.0, 0.006, gap));
  } else {
    // the cut face: a cold faint sheen and a crisp waterline
    let fr = 0.02 + 0.98 * pow(sat(1.0 - nv), 5.0);
    c = body * (1.0 - fr) + envColor(reflect(rd, N), 0.04, 1.0) * F.ambient.w * fr * vec3f(0.6, 0.8, 0.9);
    let edge = 1.0 - smoothstep(0.0, 0.004, LK.origin.w - v.wp.y);
    c += vec3f(0.05, 0.07, 0.075) * edge;
  }
  return vec4f(fogMix(c, v.wp), 1.0);
}
`;

// ───────────────────────────── palette ─────────────────────────────
export function derivePalette(p = {}) { return { ...CAVE_LAKE_PALETTE, ...p }; }

// ───────────────────────────── createCaveLake ─────────────────────────────
/**
 * Build the cave lake diorama into `scene`.
 * opts: palette (partial CAVE_LAKE_PALETTE), seed (9), floor (true), environment (true), autoUpdate (true),
 *       lamp (lantern brightness, 1), fill (cool fill light, 1), absorption (1.9), refraction (1), ripple (0.02),
 *       reflection (SSR strength, 1), mirror (Fresnel scale, 1), glint (0.35), drips (true), flow (river speed, 1),
 *       glowworms (true), capturePointer (unused; onPointer returns true only when the water is hit)
 * Returns { update(t, dt), onPointer(event, viewport) -> bool, ripple(x, z, amp), dispose(), items, lights, ready, dims, stats }.
 */
export function createCaveLake(engine, scene, opts = {}) {
  const pal = derivePalette(opts.palette || {});
  const D = CAVE_LAKE_DIMS, base = D.base, L = D.level, wl = base + L;
  const seed = opts.seed ?? 9;
  // opts.extended: hooks from scenes/cave-lake-extended.js (the same cave continuing past the open sides). Off by
  // default; the block is then built exactly as before.
  const X = opts.extended || null;
  const shape = makeShape(seed, X);
  if (X && X.extendShape) X.extendShape(shape);
  const blk = buildBlock(shape, pal, X);
  const spe = buildSpeleothems(shape, pal, seed);
  const items = [], lights = [];
  const add = (m, mat, tr) => { const it = scene.add(m, mat, tr); items.push(it); return it; };
  const addLight = (o) => {
    if (scene.lights.length >= 8) { console.warn('[cave-lake] light limit reached'); return null; }
    const l = scene.addLight(o); lights.push(l); return l;
  };

  if (opts.environment !== false) scene.setEnvironment(CAVE_LAKE_ENV);
  if (opts.floor !== false && !X) add(E.plane({ width: 240, depth: 240 }), { color: pal.floor, roughness: 0.92, castShadow: false });
  if (blk.top) add(blk.top, { color: '#FFFFFF', roughness: 0.9 }, { position: [0, base, 0] });
  if (blk.skirt) add(blk.skirt, { color: '#FFFFFF', roughness: 0.85, receiveShadow: false }, { position: [0, base, 0] });
  // wet, glistening rock: a glossy clear coat over the floor and the roof
  add(blk.floor, { color: '#FFFFFF', roughness: 0.5, clearcoat: 0.3, clearcoatRoughness: 0.2 }, { position: [0, base, 0] });
  add(blk.ceil, { color: '#FFFFFF', roughness: 0.55, clearcoat: 0.12, clearcoatRoughness: 0.3 }, { position: [0, base, 0] });
  // wet calcite: broad soft sheen from the lamps, no sharp clear coat (it would mirror the studio horizon as stripes)
  add(spe.mesh, { color: '#FFFFFF', roughness: 0.38, specular: 1.2 });
  add(buildCurtains(shape, pal, seed), { color: '#FFFFFF', roughness: 0.35, clearcoat: 0.4, scatter: 0.6, doubleSided: true });
  add(buildRubble(shape, pal, seed), { color: '#FFFFFF', roughness: 0.6, clearcoat: 0.3 });

  // jetty + lantern
  const jetty = buildJetty(shape, pal, seed);
  add(jetty.mesh, { color: '#FFFFFF', roughness: 0.85 });
  const lanternA = buildLantern(1.25);
  const placeLantern = (lan, at) => {
    const tr = { position: at };
    add(lan.metal, { color: pal.iron, metal: 0.6, roughness: 0.55 }, tr);
    add(lan.glass, { color: '#3A2A18', roughness: 0.15, emissive: pal.lamp, emissiveStrength: 1.6, castShadow: false, receiveShadow: false }, tr);
    add(lan.flame, { color: '#000000', emissive: '#FFD28A', emissiveStrength: 16, castShadow: false, receiveShadow: false }, tr);
    return [at[0], at[1] + lan.flameY, at[2]];
  };
  const lampA = placeLantern(lanternA, [jetty.lampAt[0], jetty.lampAt[1] - 0.095, jetty.lampAt[2]]);
  // rowboat moored to the jetty end, with a small lamp on the bow thwart
  const boat = buildBoat(pal);
  const draft = 0.018;
  const boatPos = [BOAT.x, wl + draft + 0.014, BOAT.z];   // keel ~2 cm under the surface
  const boatItem = add(boat, { color: '#FFFFFF', roughness: 0.7, clearcoat: 0.15 }, { position: boatPos, rotation: [0, BOAT.yaw, 0] });
  const by = Math.cos(BOAT.yaw), bs = Math.sin(BOAT.yaw);
  const bowLocal = [0.06, -0.01, 0];
  const bowW = [boatPos[0] + bowLocal[0] * by, boatPos[1] + bowLocal[1], boatPos[2] - bowLocal[0] * bs];
  const lanternB = buildLantern(0.85);
  const lampB = placeLantern(lanternB, bowW);
  const bowTip = [boatPos[0] + 0.175 * by, boatPos[1] + 0.016, boatPos[2] - 0.175 * bs];
  const post = jetty.posts[jetty.posts.length - 1];
  add(rope(bowTip, [post[0], post[1] - 0.01, post[2]], 0.035, pal), { color: '#FFFFFF', roughness: 0.9, castShadow: false });

  // glowworms: tiny emissive points hanging from the roof (most over the lake)
  if (opts.glowworms !== false) {
    const gr = E.makeNoise(seed + 77), grnd = () => gr.rand();
    const dot = E.icosphere({ radius: 1, detail: 1 }), specks = [];
    const hw = D.slab.width / 2 - 0.12;
    for (let i = 0; i < 900 && specks.length < 320; i++) {
      const x = (grnd() * 2 - 1) * hw, z = (grnd() * 2 - 1) * hw;
      if (rrSdf(x, z, D.slab.width / 2, D.slab.depth / 2, D.slab.radius) > -0.1) continue;
      if (shape.waterSd(x, z) > 0.25 && grnd() < 0.7) continue;
      const r = 0.0022 + grnd() * 0.0018;
      specks.push(E.transformMesh(dot, M4.trs([x, base + shape.ceil(x, z) - 0.006 - grnd() * 0.02, z], [0, 0, 0], [r, r, r])));
    }
    add(merge(specks), { color: '#000000', emissive: pal.glowworm, emissiveStrength: 9, castShadow: false, receiveShadow: false });
  }
  const lanternC = buildLantern(1.0);
  const shoreLamp = [-0.8, 0, 0.92];   // on the dry rock of the front-left shore
  shoreLamp[1] = base + shape.floorAt(shoreLamp[0], shoreLamp[2]) - 0.002;
  const lampC = placeLantern(lanternC, shoreLamp);

  // extended: the same generators past the old cube (meshes with the block's materials) and its extra lanterns
  if (X && X.decor) {
    const ext = X.decor(shape, pal, seed, { dripstone, columnMesh, facet, merge, buildLantern, buildCurtains });
    for (const [m, mat, tr] of ext.meshes) add(m, mat, tr);
    for (const at of ext.lanterns || []) { const p = placeLantern(buildLantern(at[3] || 1), at.slice(0, 3)); (ext.lampAt = ext.lampAt || []).push(p); }
    X._ext = ext;
  }

  // lights: three warm lamps (haze halos), one cool fill deep in the cave, a faint cool glow over the lake
  const lampK = opts.lamp ?? 1;
  const lA = addLight({ type: 'point', position: lampA, color: pal.lamp, intensity: 3.0 * lampK, radius: 1.25, size: 0.02, haze: 0.55, hazeRadius: 0.22 });
  const lB = addLight({ type: 'point', position: lampB, color: '#FFA04A', intensity: 1.2 * lampK, radius: 0.85, size: 0.015, haze: 0.45, hazeRadius: 0.16 });
  const lC = addLight({ type: 'point', position: lampC, color: '#FFAA55', intensity: 1.0 * lampK, radius: 0.8, size: 0.015, haze: 0.4, hazeRadius: 0.14 });
  addLight({ type: 'point', position: [-0.5, base + 1.25, -0.5], color: '#6E9CC4', intensity: 1.2 * (opts.fill ?? 1), radius: 1.5, size: 0.3 });
  // a faint cool glow over the lake from the front (light from the open side), so the mirror has something to show
  addLight({ type: 'point', position: [0.1, base + 1.45, 0.75], color: '#8FB4D8', intensity: 0.85 * (opts.fill ?? 1), radius: 1.35, size: 0.4 });
  const extLamps = [];
  if (X && X._ext) for (const p of X._ext.lampAt || []) extLamps.push(addLight({ type: 'point', position: p, color: '#FFAA55', intensity: 1.6 * lampK, radius: 1.3, size: 0.015, haze: 0.4, hazeRadius: 0.14 }));
  if (X && X._ext && X._ext.fill) for (const f of X._ext.fill) addLight(f);

  // drips: a drop falls from a stalactite tip over the lake every few seconds, rings spread where it lands
  const rng = E.makeNoise(seed + 3), rnd = () => rng.rand();
  const dropMesh = E.icosphere({ radius: 0.0045, detail: 2 });
  const dripSites = opts.drips === false ? [] : spe.tips.filter((tp) => shape.floorAt(tp.x, tp.z) < L - 0.02).sort((a, b) => b.len - a.len).slice(0, 5)
    .map((tp, i) => ({ ...tp, period: 2.6 + rnd() * 3.5, phase: rnd() * 5, last: -1,
      item: add(dropMesh, { color: '#DDEEEE', roughness: 0.05, clearcoat: 1, emissive: '#FFE2B0', emissiveStrength: 0.4, castShadow: false }, { position: [tp.x, tp.y, tp.z], scale: [1, 1.5, 1] }) }));

  // ── GPU resources ──
  const dev = engine.device;
  const NF = 32 + MAX_RIP * 4;
  const Ub = new Float32Array(NF);
  const ubuf = dev.createBuffer({ label: 'cave-lake', size: Ub.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const deep = E.color(pal.water), scat = E.color(pal.scat), roofC = E.color(pal.roof);
  const fdir = V.norm([LAKE.x - RIVER[0][0], 0, LAKE.z - RIVER[0][1]]);
  Ub.set(X && X.waterDims ? X.waterDims : [D.slab.width / 2, D.slab.depth / 2, D.slab.radius, 0], 0);
  Ub.set([LAKE.x, base, LAKE.z, wl], 4);
  Ub.set([deep[0], deep[1], deep[2], opts.absorption ?? 1.9], 8);
  Ub.set([scat[0], scat[1], scat[2], opts.refraction ?? 1.0], 12);
  Ub.set([opts.ripple ?? 0.008, opts.reflection ?? 1, opts.mirror ?? 1.8, opts.glint ?? 0.35], 16);
  Ub.set([roofC[0] * 0.8, roofC[1] * 0.8, roofC[2] * 0.8, base + D.ceil + 0.02], 20);
  Ub.set([fdir[0], fdir[2], 0.04 * (opts.flow ?? 1), Math.min(LAKE.rx, LAKE.rz) * 0.85], 24);
  const gwC = E.color(pal.glowworm), gwK = opts.glowworms === false ? 0 : 1;
  Ub.set([gwC[0] * 5, gwC[1] * 5, gwC[2] * 5, 0.18 * gwK], 28);
  const write = () => dev.queue.writeBuffer(ubuf, 0, Ub);
  write();

  const S = GPUShaderStage;
  const layout1 = dev.createBindGroupLayout({ label: 'cave-lake', entries: [{ binding: 0, visibility: S.VERTEX | S.FRAGMENT, buffer: { type: 'uniform' } }] });
  const bg1 = dev.createBindGroup({ layout: layout1, entries: [{ binding: 0, resource: { buffer: ubuf } }] });

  let pWater = null, disposed = false;
  const report = (m) => { E.gpuErrors.push('cave-lake: ' + m); console.error('[cave-lake] ' + m); };
  const ready = (async () => {
    const mod = dev.createShaderModule({ label: 'cave-lake', code: E.WGSL.frame + E.WGSL.trans + (X && X.wgsl ? X.wgsl(WATER_WGSL) : WATER_WGSL) });
    const info = await mod.getCompilationInfo();
    let bad = false;
    for (const m of info.messages) { const s = `wgsl ${m.type} L${m.lineNum}:${m.linePos} ${m.message}`; if (m.type === 'error') { bad = true; report(s); } else console.warn('[cave-lake] ' + s); }
    if (bad) return false;
    dev.pushErrorScope('validation');
    let p = null;
    try {
      p = await dev.createRenderPipelineAsync({ label: 'cave-lake-water',
        layout: dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.frame, layout1, engine.layouts.trans] }),
        vertex: { module: mod, entryPoint: 'vs_water', buffers: [E.VERTEX_LAYOUT] },
        fragment: { module: mod, entryPoint: 'fs_water', targets: [{ format: engine.formats.color }] },
        primitive: { cullMode: 'back' },
        depthStencil: { format: engine.formats.depth, depthWriteEnabled: false, depthCompare: 'less' },
        multisample: { count: engine.formats.sampleCount } });
    } catch (e) { report('pipeline ' + (e.message || e)); }
    const err = await dev.popErrorScope();
    if (err) { report('pipeline ' + err.message); return false; }
    if (!p || disposed) return false;
    pWater = p; scene.changed();
    return true;
  })();

  const prevTrans = scene.onTransparent;
  const onTransparent = (ctx) => {
    if (prevTrans) prevTrans(ctx);
    if (disposed || !pWater) return;
    const p = ctx.pass, g = engine.upload(blk.water);
    p.setPipeline(pWater);
    p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, bg1); p.setBindGroup(2, ctx.bindGroups.trans);
    p.setVertexBuffer(0, g.vb); p.setIndexBuffer(g.ib, 'uint32'); p.drawIndexed(g.count);
  };
  scene.onTransparent = onTransparent;

  // ── ripples ──
  let ripI = 0, lastT = null;
  const ripple = (x, z, amp = 1, t0 = null) => {
    Ub.set([x, z, t0 ?? (lastT ?? engine.time ?? 0), amp], 32 + ripI * 4);
    ripI = (ripI + 1) % MAX_RIP;
    write(); scene.changed();
  };

  // ── per-frame: drips, lantern flicker, the boat bobbing gently ──
  const update = (t, dt) => {
    if (disposed || t === lastT) return;
    lastT = t;
    const g = 6.0;
    for (const s of dripSites) {
      const fall = Math.sqrt(2 * (s.y - wl) / g);
      const cyc = (t + s.phase) / s.period, k = Math.floor(cyc), u = (cyc - k) * s.period;
      if (u < fall) {
        s.item.visible = true;
        s.item.position = [s.x, s.y - 0.5 * g * u * u, s.z];
      } else {
        s.item.visible = false;
        if (s.last !== k) { s.last = k; ripple(s.x, s.z, 1, t - (u - fall)); }
      }
    }
    const fl = (i) => 0.9 + 0.06 * Math.sin(t * 9.1 + i * 2) + 0.04 * Math.sin(t * 23.7 + i * 5);
    if (lA) lA.intensity = 3.0 * lampK * fl(0);
    if (lB) lB.intensity = 1.2 * lampK * fl(1);
    if (lC) lC.intensity = 1.0 * lampK * fl(2);
    extLamps.forEach((l, i) => { if (l) l.intensity = 1.6 * lampK * fl(3 + i); });
    boatItem.position = [boatPos[0], boatPos[1] + 0.002 * Math.sin(t * 0.9), boatPos[2]];
    boatItem.rotation = [0.015 * Math.sin(t * 0.7), BOAT.yaw + 0.01 * Math.sin(t * 0.23), 0.01 * Math.sin(t * 0.83 + 1)];
  };
  const prevUpdate = scene.update;
  if (opts.autoUpdate !== false) scene.update = (t, dt) => { if (prevUpdate) prevUpdate(t, dt); update(t, dt); };

  // ── pointer: a tap on the water starts a ripple there (returns true only when the water is hit) ──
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
    if (disposed || !vp || !e || (e.type && !/^(pointerdown|pointerup|click)$/.test(e.type))) return false;
    const ray = pickRay(e, vp); if (!ray) return false;
    const { o, d } = ray;
    if (Math.abs(d[1]) < 1e-6) return false;
    const tw = (wl - o[1]) / d[1];
    if (tw <= 0) return false;
    const hw = D.slab.width / 2, hd = D.slab.depth / 2;
    // the ray must reach the water without passing through rock (roof slab, shore, the cut faces)
    for (let s = 0; s < tw; s += 0.01) {
      const p = V.add(o, V.scale(d, s));
      if ((X ? !X.pickInside(p[0], p[2]) : rrSdf(p[0], p[2], hw, hd, D.slab.radius) > 0) || p[1] < base || p[1] > base + D.top) continue;
      const y = p[1] - base;
      if (y < shape.floorAt(p[0], p[2]) || y > shape.ceil(p[0], p[2])) return false;
    }
    const h = V.add(o, V.scale(d, tw));
    if (X ? !X.pickInside(h[0], h[2]) : rrSdf(h[0], h[2], hw, hd, D.slab.radius) > -0.005) return false;
    if (shape.floorAt(h[0], h[2]) >= L - 0.002) return false;
    ripple(h[0], h[2], 1.5);
    vp.invalidate?.();
    return true;
  };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    for (const it of items) scene.remove(it);
    for (const l of lights) if (l) scene.removeLight(l);
    if (scene.onTransparent === onTransparent) scene.onTransparent = prevTrans || null;
    if (opts.autoUpdate !== false && scene.update) scene.update = prevUpdate || null;
    ubuf.destroy();
    const cache = engine._meshes, seen = new Set();
    for (const m of [blk.water, ...items.map((it) => it.mesh)]) {
      if (seen.has(m)) continue; seen.add(m);
      const g = cache && cache.get && cache.get(m);
      if (g) { g.vb.destroy(); g.ib.destroy(); cache.delete(m); }
    }
    scene.changed();
  };

  const verts = items.reduce((s, it) => s + it.mesh.positions.length / 3, 0) + blk.water.positions.length / 3;
  const stats = { vertices: verts, triangles: items.reduce((s, it) => s + it.mesh.indices.length / 3, 0) + blk.water.indices.length / 3, ...spe.count, drips: dripSites.length, lights: lights.length };

  return { update, onPointer, ripple, dispose, items, lights, ready, dims: D, stats, shape };
}

/** Internals for offline checks (no GPU needed). */
export const _caveLakeInternal = { makeShape, buildBlock, buildSpeleothems, buildCurtains, buildJetty, buildBoat, buildLantern, WATER_WGSL, LAKE, RIVER, GOURS, JETTY, BOAT, COLUMNS, FLOWSTONE, dripstone, columnMesh, facet, merge };
