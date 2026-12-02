// Civilight 3D prototype — biome preset "수중동굴" (flooded cave, cave-diving mood).
// A full-height rounded-square CUBE (2.3 × 2.3 × 2.3, same footprint as coast.js, no plinth) of pale limestone that holds
// a flooded cave: a big chamber (cut open by the front face so you can look in) and two winding side passages, all of it
// filled with crystal-clear water. A cenote shaft opens through the roof; the sun falls down it as a dramatic beam into
// the dark water (shadow-mapped: the beam has the true shape of the opening). Everything away from the beam sinks into
// darkness. The cave was dry once, so it is full of submerged speleothems: stalactites, stalagmites, columns, soda
// straws, flowstone on the walls; a silt floor with a debris cone under the shaft (fallen blocks, sunken branches);
// a halocline shimmer layer; air pockets with a mirror surface trapped in ceiling domes; silver bubbles caught under
// the roof; a diver's guide line with line arrows; a few small blind cave fish; tree roots hanging into the shaft.
//
// Geometry: three heightfields over the footprint: the cave floor f(x, z) (faces up), the cave roof c(x, z) (faces
// down) and the ground above T(x, z) (faces up). Where the cave closes, f and c meet at a junction height, so the rock
// mass is solid there and the walls are the steep flanks of both fields. The roof and the ground have a matched hole for
// the shaft, joined by a tube. The side skirt is two strips per ring point: 0..f and c..T; the opening between is water.
//
// Water is drawn through the engine's transparent hook: the open cut faces and the shaft / air-pocket surfaces carry a
// shader with screen-space refraction, Beer-Lambert absorption, cave darkness away from the beam, caustics where the sun
// lands, a ray-marched volumetric sunbeam (sampling the sun shadow map), the halocline sheet and a stirred silt cloud.
//
//   import { createUnderwaterCave, UNDERWATER_CAVE_DIMS } from './scenes/underwater-cave.js';
//   const cave = createUnderwaterCave(engine, scene, { beam: 1.2 });
//   stage.addEventListener('pointerdown', (e) => cave.onPointer(e, vp), { capture: true });   // tap: bubbles + silt
//   cave.dispose();
//
// createUnderwaterCave wires scene.update (chained) unless opts.autoUpdate === false; then call cave.update(t, dt).
// Motion (bubbles, silt, fish, beam motes) only runs while the viewport renders; make it live (engine.focus(vp)).

import * as E from '../engine.js';
import { COAST_DIMS } from './coast.js';

const V = E.vec3, M4 = E.mat4;

// ───────────────────────────── layout (world units) ─────────────────────────────
export const UNDERWATER_CAVE_DIMS = {
  slab: COAST_DIMS.slab,   // same rounded-square footprint as the coast card (2.3 square, corner 0.24)
  base: COAST_DIMS.base,   // world y of the cube bottom
  height: 2.3,             // full cube: height = width = depth
  top: 2.3,                // ground above the cave
  level: 2.2,              // water surface inside the cenote shaft (above the cube bottom)
  halocline: 0.84,         // fresh / salt water boundary (above the cube bottom)
  n: 230,                  // grid cells per side
};

// chamber: an ellipse in plan, cut open by the front (+z) face
const CHAMBER = { x: 0.3, z: 0.4, rx: 1.42, rz: 1.3, floor: 0.2, ceil: 1.86 };
// cenote shaft: centre, hole radius at the roof and at the ground
const SHAFT = { x: 0.12, z: -0.22, rb: 0.42, rt: 0.5 };
// winding side passages (plan polylines, half width, floor and roof heights)
const TUNNELS = [
  { pts: [[-0.36, 0.3], [-0.78, -0.06], [-0.58, -0.5], [-0.86, -0.86], [-1.55, -1.0]], w: 0.3, floor: 0.36, ceil: 1.4 },
  { pts: [[0.5, 0.34], [0.86, 0.06], [1.0, -0.3], [1.55, -0.44]], w: 0.28, floor: 0.4, ceil: 1.5 },
];
// air pockets trapped in roof domes: centre, radius, dome rise, air depth below the dome top
const POCKETS = [{ x: -0.12, z: 1.0, r: 0.27, h: 0.17, d: 0.1 }, { x: 1.0, z: -0.34, r: 0.13, h: 0.09, d: 0.055 }];

export const UNDERWATER_CAVE_PALETTE = {
  water: '#5DBBD8',     // colour light keeps after ~1 unit of water: very clear cenote cyan
  scat: '#062A3E',      // in-scatter colour of a long path (dark teal)
  beam: '#DDF7F2',      // sunbeam colour inside the water
  rock: '#C2B79F',      // pale limestone (walls, roof)
  rockDark: '#6E6554',  // shadowed hollows
  flow: '#DCCBA6',      // calcite (dripstone, flowstone)
  flowOchre: '#B78E5E', // iron-stained flowstone bands
  stain: '#4C463D',     // dark manganese / tannin stains
  silt: '#A99D88', siltDark: '#7B725F',
  top: '#9A968A', moss: '#55603C', litter: '#6E5A40',
  cut: '#C4BEB0', cutBand: '#A39C8C',
  root: '#4A3A2A', wood: '#6B5A45',
  line: '#EDE6CC', marker: '#1F2226',
  fish: '#F0D6CF',
  floor: '#0A1016',
};

export const UNDERWATER_CAVE_ENV = {
  skyTop: '#0B1822', skyHorizon: '#3A4852', ground: '#0A0D11',
  sunDir: [0.24, 0.94, -0.17], sunColor: '#FFF3DC', sunIntensity: 4.4,
  ambient: 0.78, softbox: 0.95, softboxDir: [0.3, 0.55, 0.85], fog: 0.02, fogColor: '#0E1A24',
};

const MAX_BUB = 64;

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
    const bk = o.bands ?? 1;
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
  const D = UNDERWATER_CAVE_DIMS;
  // X (extended mode, scenes/underwater-cave-extended.js): more passages and a plan-view union past the old cube, both
  // held off the cube by X.penalty (so the block's own floor and roof are unchanged)
  const tun = TUNNELS.concat(X && X.tunnels ? X.tunnels.map((T) => ({ ...T, ext: true })) : []).map((T) => ({ ...T, path: E.catmullRom(T.pts.map(([x, z]) => [x, 0, z]), 36) }));
  const segDist = (path, x, z) => {
    let best = 1e9, bu = 0;
    for (let i = 0; i < path.length - 1; i++) {
      const ax = path[i][0], az = path[i][2], bx = path[i + 1][0], bz = path[i + 1][2];
      const vx = bx - ax, vz = bz - az, L2 = vx * vx + vz * vz || 1e-9;
      const s = cl(((x - ax) * vx + (z - az) * vz) / L2);
      const d = Math.hypot(x - ax - vx * s, z - az - vz * s);
      if (d < best) { best = d; bu = (i + s) / (path.length - 1); }
    }
    return [best, bu];
  };
  const chamberSd = (x, z) => {
    const dx = (x - CHAMBER.x) / CHAMBER.rx, dz = (z - CHAMBER.z) / CHAMBER.rz;
    return (Math.hypot(dx, dz) - 1) * Math.min(CHAMBER.rx, CHAMBER.rz);
  };
  const holeB = (a) => SHAFT.rb * (1 + 0.13 * n.fbm2(Math.cos(a) * 1.4 + 4, Math.sin(a) * 1.4 + 4, { octaves: 3 }));
  const holeT = (a) => SHAFT.rt * (1 + 0.16 * n.fbm2(Math.cos(a) * 1.3 + 9, Math.sin(a) * 1.3 - 2, { octaves: 3 }));

  /** Floor, roof, openness and blend weights at (x, z) (heights above the cube bottom). */
  function cave(x, z) {
    const wob = 0.07 * n.fbm2(x * 2.2 + 5, z * 2.2 - 3, { octaves: 3 }) + 0.01 * n.fbm2(x * 7, z * 7, { octaves: 2 });
    let dc = chamberSd(x, z) + wob;
    if (X && X.plan) dc = X.plan(x, z, dc, wob);
    let dt = 1e9, ti = 0, tu = 0;
    for (let i = 0; i < tun.length; i++) {
      const T = tun[i];
      const [d, u] = segDist(T.path, x, z);
      const w = T.w * (1 + 0.22 * n.fbm2(u * 6 + i * 9, 3.3, { octaves: 2 }));
      let s = d - w + wob * 0.6;
      if (T.ext) s += X.penalty(x, z);
      if (s < dt) { dt = s; ti = i; tu = u; }
    }
    const sd = smin(dc, dt, 0.2);
    const wc = sm(-0.1, 0.1, dt - dc);   // 1 where the chamber dominates, 0 in a passage
    const T = tun[ti];
    const dS = Math.hypot(x - SHAFT.x, z - SHAFT.z);
    // silt floor: low swells, faint ripple marks, the debris cone under the shaft
    const ripple = 0.0035 * Math.sin((x * 0.8 + z * 0.6) * 62 + 4 * n.value2(x * 3, z * 3));
    const Fc = CHAMBER.floor + 0.024 * n.fbm2(x * 1.7 + 2, z * 1.7, { octaves: 3 }) + ripple
      + 0.27 * Math.exp(-(dS * dS) / 0.07) * (1 + 0.3 * n.fbm2(x * 6, z * 6, { octaves: 2 }));
    const Ft = T.floor + (tu - 0.5) * 0.06 + 0.03 * n.fbm2(x * 3 + 1, z * 3, { octaves: 3 }) + ripple;
    const F = Ft + (Fc - Ft) * wc;
    // roof: vault rising into the shaft, dissolution scallops, domes that trap air
    const scal = 0.014 * (Math.abs(n.simplex2(x * 15 + 1, z * 15)) - 0.35) + 0.007 * (Math.abs(n.simplex2(x * 34, z * 34 + 7)) - 0.35);
    const Cc = CHAMBER.ceil + 0.24 * Math.exp(-(dS * dS) / 0.12) + 0.06 * n.fbm2(x * 2.3 + 11, z * 2.3 - 2, { octaves: 4 });
    const Ct = T.ceil + 0.05 * n.fbm2(x * 3 + 7, z * 3, { octaves: 3 });
    let C = Ct + (Cc - Ct) * wc;
    for (const P of POCKETS) C += P.h * Math.exp(-((x - P.x) ** 2 + (z - P.z) ** 2) / (P.r * P.r));
    // junction of floor and roof where the rock closes (low on the wall: arched passages)
    const Ym = F + (C - F) * 0.28 + 0.03 * n.fbm2(x * 4 + 3, z * 4, { octaves: 2 });
    const R = 0.14 + 0.2 * wc;
    const k = cl(-sd / R);
    const pf = 1 - Math.pow(1 - k, 3.2), pc = 1 - Math.pow(1 - k, 3);
    // scallops fade out toward the wall junction so the outline of the openings stays clean
    return { f: Ym + (F - Ym) * pf, c: Ym + (C - Ym) * pc + scal * sm(0.15, 0.6, k), k, sd, wc };
  }
  const top = (x, z) => {
    const dS = Math.hypot(x - SHAFT.x, z - SHAFT.z);
    return D.top - 0.014 + 0.012 * n.fbm2(x * 3.1, z * 3.1 + 7, { octaves: 3 }) + 0.005 * n.fbm2(x * 11, z * 11 + 1, { octaves: 2 })
      - 0.025 * Math.exp(-Math.max(0, dS - SHAFT.rt) / 0.05);   // the rim rounds down into the shaft
  };
  const floor = (x, z) => cave(x, z).f;
  const ceil = (x, z) => cave(x, z).c;
  // air pocket levels: the dome top minus the trapped air depth
  const pockets = POCKETS.map((P) => ({ ...P, level: cave(P.x, P.z).c - P.d }));
  return { cave, floor, ceil, top, holeB, holeT, pockets, noise: n };
}

function buildGrid() {
  const D = UNDERWATER_CAVE_DIMS, { slab } = D, N = D.n;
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
    // alternate the diagonal for a less directional triangulation
    if ((i + j) & 1) { I[t++] = q; I[t++] = q + 1; I[t++] = q + N + 2; I[t++] = q; I[t++] = q + N + 2; I[t++] = q + N + 1; }
    else { I[t++] = q; I[t++] = q + 1; I[t++] = q + N + 1; I[t++] = q + 1; I[t++] = q + N + 2; I[t++] = q + N + 1; }
  }
  return { gx, gz, ring, I, hw, hd, r, dx, N };
}

/**
 * Heightfield over the grid. ys: Float32Array of heights per grid vertex. hole: {x, z, R(a), H(x, z)} cuts a clean
 * round hole (vertices in a thin band are pulled out onto the rim, deeper ones are dropped).
 */
function surface(G, ys, colorFn, facing, hole) {
  const nv = G.gx.length;
  const P = new Float32Array(nv * 3), Uv = new Float32Array(nv * 2), dead = new Uint8Array(nv);
  for (let k = 0; k < nv; k++) {
    let x = G.gx[k], z = G.gz[k], y = ys[k];
    if (hole) {
      const dx = x - hole.x, dz = z - hole.z, r = Math.hypot(dx, dz), a = Math.atan2(dz, dx), R = hole.R(a);
      if (r < R) {
        if (r > R - G.dx * 2.2) { x = hole.x + Math.cos(a) * R; z = hole.z + Math.sin(a) * R; y = hole.H(x, z); }
        else dead[k] = 1;
      }
    }
    P[k * 3] = x; P[k * 3 + 1] = y; P[k * 3 + 2] = z;
    Uv[k * 2] = (x + G.hw) / (2 * G.hw); Uv[k * 2 + 1] = (z + G.hd) / (2 * G.hd);
  }
  let I = G.I;
  if (hole) {
    const keep = [];
    for (let t = 0; t < I.length; t += 3) if (!dead[I[t]] && !dead[I[t + 1]] && !dead[I[t + 2]]) keep.push(I[t], I[t + 1], I[t + 2]);
    I = new Uint32Array(keep);
  } else I = I.slice();
  orient(P, I, () => [0, facing, 0]);
  const m = rawMesh(P, new Float32Array(nv * 3), Uv, new Float32Array(nv * 3), I);
  E.computeNormals(m);
  const Nn = m.normals;
  for (let k = 0; k < nv; k++) {
    if (Nn[k * 3 + 1] * facing < 0) { Nn[k * 3] *= -1; Nn[k * 3 + 1] *= -1; Nn[k * 3 + 2] *= -1; }
    if (Nn[k * 3] === 0 && Nn[k * 3 + 1] === 0 && Nn[k * 3 + 2] === 0) Nn[k * 3 + 1] = facing;
    const c = colorFn(P[k * 3], P[k * 3 + 1], P[k * 3 + 2], [Nn[k * 3], Nn[k * 3 + 1], Nn[k * 3 + 2]], k);
    m.colors[k * 3] = c[0]; m.colors[k * 3 + 1] = c[1]; m.colors[k * 3 + 2] = c[2];
  }
  return m;
}

function buildBlock(shape, pal, X = null) {
  const D = UNDERWATER_CAVE_DIMS, G = X ? X.grid(shape) : buildGrid(), nz = shape.noise;
  const col = (k) => E.color(pal[k]);
  const nv = G.gx.length;
  const F = new Float32Array(nv), Cc = new Float32Array(nv), K = new Float32Array(nv), T = new Float32Array(nv);
  for (let k = 0; k < nv; k++) {
    const r = shape.cave(G.gx[k], G.gz[k]); F[k] = r.f; Cc[k] = r.c; K[k] = r.k; T[k] = shape.top(G.gx[k], G.gz[k]);
  }
  const rockC = col('rock'), rockD = col('rockDark'), flowC = col('flow'), ochre = col('flowOchre'), stain = col('stain');
  const siltC = col('silt'), siltD = col('siltDark');
  const beamSpot = shape.beamSpot;
  // light reaching the cave walls (baked): near the shaft and the beam a little brighter, deep passages darker
  const reach = (x, y, z) => {
    const dS = Math.hypot(x - SHAFT.x, z - SHAFT.z), dB = Math.hypot(x - beamSpot[0], z - beamSpot[2]);
    return 0.62 + 0.38 * Math.max(Math.exp(-dS * dS / 0.3), Math.exp(-dB * dB / 0.25));
  };
  const wallTone = (x, y, z, nrm) => {
    // limestone with vertical streaks of calcite, dark stains in the hollows, ochre flowstone bands low on the walls
    const streak = nz.fbm3(x * 26, y * 3.2, z * 26, { octaves: 3 });
    let c = mix3(rockC, flowC, sm(-0.1, 0.5, streak) * 0.7);
    c = mix3(c, ochre, sm(0.25, 0.7, nz.fbm3(x * 9 + 4, y * 14, z * 9, { octaves: 2 })) * 0.45);
    c = mix3(c, stain, sm(0.2, 0.75, nz.fbm3(x * 5 - 3, y * 5, z * 5 + 8, { octaves: 3 })) * 0.55);
    const spec = 1 + 0.08 * nz.value2(x * 61 + y * 37, z * 61 - y * 13);
    return c.map((v) => v * spec);
  };
  const floorCol = (x, y, z, nrm, k) => {
    const steep = cl((0.92 - nrm[1]) / 0.35);   // walls (steep) vs silt (flat)
    let s = mix3(siltC, siltD, sm(-0.2, 0.6, nz.fbm2(x * 3.3 + 7, z * 3.3, { octaves: 3 })) * 0.6);
    s = mix3(s, rockD, cl(nz.value2(x * 70, z * 70) - 0.55) * 0.5);   // pebbles poking through
    let c = mix3(s, wallTone(x, y, z, nrm), steep);
    if (K && K[k] < 0.02) c = rockD;
    return c.map((v) => v * reach(x, y, z) * (0.88 + 0.12 * nrm[1]));
  };
  const ceilCol = (x, y, z, nrm) => {
    const c = wallTone(x, y, z, nrm);
    // dome tops (air pockets) bleached pale, deep hollows darker
    return c.map((v) => v * reach(x, y, z) * 0.92);
  };
  const topC = col('top'), mossC = col('moss'), litC = col('litter');
  const topCol = (x, y, z, nrm) => {
    // karst ground above the cenote: bare grey limestone pavement, leaf litter in hollows, moss toward the shaft
    const dS = Math.hypot(x - SHAFT.x, z - SHAFT.z);
    const hollow = sm(-0.05, 0.45, nz.fbm2(x * 3.6 + 2, z * 3.6, { octaves: 4 }));
    let c = mix3(topC, litC, hollow * 0.75);
    c = mix3(c, mossC, sm(0.15, 0.6, nz.fbm2(x * 6.1 - 4, z * 6.1, { octaves: 3 })) * 0.45 * hollow);
    c = mix3(c, mossC, Math.exp(-Math.max(0, dS - SHAFT.rt) / 0.1) * 0.55);   // damp moss on the shaft rim
    c = mix3(c, [0.12, 0.1, 0.08], sm(0.6, 0.95, nz.value2(x * 48, z * 48)) * 0.25);   // grikes / cracks
    const v = 1 + 0.07 * nz.value2(x * 33, z * 33);
    return c.map((t) => t * v);
  };
  const holeB = { x: SHAFT.x, z: SHAFT.z, R: shape.holeB, H: (x, z) => shape.cave(x, z).c };
  const holeT = { x: SHAFT.x, z: SHAFT.z, R: shape.holeT, H: shape.top };
  const floorM = surface(G, F, floorCol, 1, null);
  const ceilM = surface(G, Cc, ceilCol, -1, holeB);
  const topM = X ? null : surface(G, T, topCol, 1, holeT);   // extended: no ground on top (and no cut faces below)

  // sides: clean cut with limestone bedding, two strips per ring point (0..f and c..T); the opening between is water
  const cutC = col('cut'), bandC = col('cutBand');
  const cutAt = (x, y, z) => {
    // a clean cut through pale limestone: broad beds of slightly different tone, thin bedding planes, fine pores
    const along = x + z;
    const yy = y + 0.012 * Math.sin(along * 2.1 + 1.3) + 0.006 * nz.value2(along * 5, 1.7);
    const k = yy * 5.4, bedId = Math.floor(k), fr = k - bedId;
    const tone = 0.5 + 0.5 * Math.sin(bedId * 12.9898 + 0.7);
    let c = mix3(cutC, bandC, tone * 0.5);
    c = mix3(c, bandC, Math.min(sm(0.035, 0.0, fr), sm(0.965, 1.0, fr) + sm(0.035, 0.0, fr)) * 0.8);   // bedding plane
    c = mix3(c, stain, sm(0.62, 0.95, nz.value2(along * 41, y * 41)) * 0.18);
    return c.map((v) => v * (1 + 0.025 * nz.value2(along * 90, y * 90)));
  };
  const SP = [], SN = [], SU = [], SC = [], SI = [];
  const R = G.ring.length;
  const strip = (lower) => {
    // dense rows: the cut's colour detail is sampled per vertex, sparse rows would smear it into vertical streaks
    const ROWS = lower ? 48 : 120, RS = ROWS + 1, s0 = SP.length / 3;
    for (let k = 0; k < R; k++) {
      const q = G.ring[k], x = G.gx[q], z = G.gz[q], nrm = rrNormal(x, z, G.hw, G.hd, G.r);
      const f = F[q], c = Cc[q], Tt = T[q];
      for (let j = 0; j <= ROWS; j++) {
        const u = j / ROWS, y = lower ? f * (1 - u) : c + (Tt - c) * u;
        let cc = cutAt(x, y, z);
        const open = sm(0.004, 0.03, c - f);
        if (lower) cc = mix3(cc, floorM.colors.subarray(q * 3, q * 3 + 3), sm(0.02, 0.0, f - y) * 0.7 * open);
        else {
          cc = mix3(cc, topM.colors.subarray(q * 3, q * 3 + 3), sm(0.02, 0.0, Tt - y));
          cc = mix3(cc, ceilM.colors.subarray(q * 3, q * 3 + 3), sm(0.02, 0.0, y - c) * 0.7 * open);
        }
        SP.push(x, y, z); SN.push(...nrm); SU.push(k / R, y / D.height); SC.push(...cc);
      }
    }
    for (let k = 0; k < R; k++) {
      const a = s0 + k * RS, b = s0 + ((k + 1) % R) * RS;
      for (let j = 0; j < ROWS; j++) SI.push(a + j, a + j + 1, b + j + 1, a + j, b + j + 1, b + j);
    }
  };
  if (!X) { strip(true); strip(false); }
  orient(SP, SI, (a, b, c) => [SN[a * 3] + SN[b * 3] + SN[c * 3], 0, SN[a * 3 + 2] + SN[b * 3 + 2] + SN[c * 3 + 2]]);
  const capStart = SP.length / 3, capI = [], capC = cutC.map((v) => v * 0.5);
  if (!X) {
  SP.push(0, 0, 0); SN.push(0, -1, 0); SU.push(0.5, 0.5); SC.push(...capC);
  for (let k = 0; k < R; k++) { const q = G.ring[k]; SP.push(G.gx[q], 0, G.gz[q]); SN.push(0, -1, 0); SU.push(0, 0); SC.push(...capC); }
  for (let k = 0; k < R; k++) capI.push(capStart, capStart + 1 + k, capStart + 1 + ((k + 1) % R));
  orient(SP, capI, () => [0, -1, 0]);
  SI.push(...capI);
  }
  const skirt = X ? null : rawMesh(SP, SN, SU, SC, SI);

  // ── water: open cut faces (flag y), shaft surface and air-pocket surfaces (flag x; z = shaft). World coordinates. ──
  const base = D.base;
  const WP = [], WN = [], WU = [], WC = [], WI = [];
  // extended: the water the camera itself is in (a face just in front of the lens, flagged like a cut face), drawn first
  if (X && X.waterFace) { const w = X.waterFace; WP.push(...w.P); WN.push(...w.N); WU.push(...w.U); WC.push(...w.C); WI.push(...w.I); }
  const pocketTop = (x, z, c) => {
    let top = c;
    for (const P of shape.pockets) if (Math.hypot(x - P.x, z - P.z) < P.r * 2.2 && c > P.level) top = Math.min(top, P.level);
    return top;
  };
  const wallStart = WP.length / 3;
  for (let k = 0; k < R; k++) {
    const q = G.ring[k], x = G.gx[q], z = G.gz[q], nrm = rrNormal(x, z, G.hw, G.hd, G.r);
    const f = F[q], top = Math.max(f, pocketTop(x, z, Cc[q])), pk = top < Cc[q] - 0.003 ? 1 : 0;
    WP.push(x, base + f, z, x, base + top, z); WN.push(...nrm, ...nrm); WU.push(base + top, 0, base + top, 1); WC.push(0, 1, pk, 0, 1, pk);
  }
  for (let k = 0; k < R; k++) {
    const q0 = G.ring[k], q1 = G.ring[(k + 1) % R];
    if (Cc[q0] - F[q0] < 0.002 && Cc[q1] - F[q1] < 0.002) continue;
    const a = wallStart + k * 2, b = wallStart + ((k + 1) % R) * 2;
    WI.push(a, a + 1, b + 1, a, b + 1, b);
  }
  orient(WP, WI, (a, b, c) => [WN[a * 3] + WN[b * 3] + WN[c * 3], 0, WN[a * 3 + 2] + WN[b * 3 + 2] + WN[c * 3 + 2]]);
  // air-pocket surfaces: grid triangles under each dome, flat at the pocket level (slightly overlapping into the rock)
  for (const Pk of shape.pockets) {
    const s0 = WP.length / 3, map = new Map();
    const vid = (q) => {
      if (map.has(q)) return map.get(q);
      const id = WP.length / 3; map.set(q, id);
      WP.push(G.gx[q], base + Pk.level, G.gz[q]); WN.push(0, 1, 0); WU.push(0, 0); WC.push(1, 0, 0);
      return id;
    };
    const I0 = WI.length;
    for (let t = 0; t < G.I.length; t += 3) {
      const a = G.I[t], b = G.I[t + 1], c = G.I[t + 2];
      if (Math.hypot(G.gx[a] - Pk.x, G.gz[a] - Pk.z) > Pk.r * 2.4) continue;
      const above = (q) => Cc[q] > Pk.level - 0.012;
      if (above(a) && above(b) && above(c) && (Cc[a] > Pk.level || Cc[b] > Pk.level || Cc[c] > Pk.level)) WI.push(vid(a), vid(b), vid(c));
    }
    const sub = WI.slice(I0);
    orient(WP, sub, () => [0, 1, 0]);
    for (let i = 0; i < sub.length; i++) WI[I0 + i] = sub[i];
    void s0;
  }
  // shaft water surface: a polar disc at the water level, reaching a little into the shaft wall
  const lv = base + D.level, SEG = 72, RINGS = 6;
  const sc = WP.length / 3;
  WP.push(SHAFT.x, lv, SHAFT.z); WN.push(0, 1, 0); WU.push(0, 0); WC.push(1, 0, 1);
  for (let r = 1; r <= RINGS; r++) for (let s = 0; s < SEG; s++) {
    const a = (s / SEG) * 6.2831853, rr = shape.shaftR(a, D.level) * 1.04 * (r / RINGS);
    WP.push(SHAFT.x + Math.cos(a) * rr, lv, SHAFT.z + Math.sin(a) * rr); WN.push(0, 1, 0); WU.push(0, 0); WC.push(1, 0, 1);
  }
  const DI = [];
  for (let s = 0; s < SEG; s++) DI.push(sc, sc + 1 + s, sc + 1 + ((s + 1) % SEG));
  for (let r = 1; r < RINGS; r++) for (let s = 0; s < SEG; s++) {
    const a = sc + 1 + (r - 1) * SEG + s, b = sc + 1 + (r - 1) * SEG + ((s + 1) % SEG), c = a + SEG, d = b + SEG;
    DI.push(a, c, d, a, d, b);
  }
  orient(WP, DI, () => [0, 1, 0]);
  WI.push(...DI);
  const water = rawMesh(WP, WN, WU, WC, WI);
  return { floor: floorM, ceil: ceilM, top: topM, skirt, water, F, Cc, K, G };
}

/** The cenote shaft: a rough tube from the roof hole up to the ground hole, plus roots hanging into it. */
function buildShaft(shape, pal, seed) {
  const D = UNDERWATER_CAVE_DIMS, nz = shape.noise, rng = E.makeNoise(seed + 71), rnd = () => rng.rand();
  const SEG = 72, ROWS = 30;
  const rockC = E.color(pal.rock), stain = E.color(pal.stain), moss = E.color(pal.moss), flow = E.color(pal.flow);
  const P = [], N = [], U = [], C = [], I = [];
  const yb = [], yt = [];
  for (let s = 0; s <= SEG; s++) {
    const a = (s / SEG) * 6.2831853;
    const rb = shape.holeB(a), rt = shape.holeT(a);
    yb.push(shape.cave(SHAFT.x + Math.cos(a) * rb, SHAFT.z + Math.sin(a) * rb).c);
    yt.push(shape.top(SHAFT.x + Math.cos(a) * rt, SHAFT.z + Math.sin(a) * rt));
  }
  for (let j = 0; j <= ROWS; j++) {
    const u = j / ROWS;
    for (let s = 0; s <= SEG; s++) {
      const a = (s / SEG) * 6.2831853, y0 = yb[s] - 0.006, y1 = yt[s] + 0.004, y = y0 + (y1 - y0) * u;
      const rr = shape.shaftR(a, y, u);
      const p = [SHAFT.x + Math.cos(a) * rr, y, SHAFT.z + Math.sin(a) * rr];
      P.push(...p); N.push(-Math.cos(a), 0, -Math.sin(a)); U.push(s / SEG, u);
      // wet limestone: green algae band near the water line and in the sunlit upper shaft, calcite streaks lower down
      let c = mix3(rockC, flow, sm(-0.1, 0.5, nz.fbm3(p[0] * 24, y * 3, p[2] * 24, { octaves: 3 })) * 0.6);
      c = mix3(c, stain, sm(0.2, 0.8, nz.fbm3(p[0] * 8, y * 9, p[2] * 8, { octaves: 2 })) * 0.5);
      c = mix3(c, moss, Math.exp(-Math.abs(y - D.level) / 0.05) * 0.8 + sm(D.level, D.top, y) * 0.5);
      C.push(...c);
    }
  }
  for (let j = 0; j < ROWS; j++) for (let s = 0; s < SEG; s++) {
    const q = j * (SEG + 1) + s; I.push(q, q + 1, q + SEG + 2, q, q + SEG + 2, q + SEG + 1);
  }
  const tube = rawMesh(P, N, U, C, I);
  E.computeNormals(tube);
  // normals face into the shaft (towards the axis)
  const Nn = tube.normals;
  for (let k = 0; k < Nn.length; k += 3) {
    const dx = SHAFT.x - P[k], dz = SHAFT.z - P[k + 2];
    if (Nn[k] * dx + Nn[k + 2] * dz < 0) { Nn[k] *= -1; Nn[k + 1] *= -1; Nn[k + 2] *= -1; }
  }
  orientByNormals(tube);
  // roots: thin tapered strands from the rim hanging down into the shaft, some reaching the water
  const rootC = E.color(pal.root), roots = [];
  for (let i = 0; i < 11; i++) {
    const a = rnd() * 6.283, r0 = shape.holeT(a) * 0.98, len = 0.14 + rnd() * 0.42;
    const x0 = SHAFT.x + Math.cos(a) * r0, z0 = SHAFT.z + Math.sin(a) * r0, y0 = shape.top(x0, z0) + 0.01;
    const pts = [];
    for (let k = 0; k <= 6; k++) {
      const u = k / 6, inward = 0.025 * Math.sin(u * 2.4) + 0.012 * u;
      pts.push([x0 - Math.cos(a) * inward + 0.01 * Math.sin(u * 7 + i), y0 - len * u, z0 - Math.sin(a) * inward + 0.01 * Math.cos(u * 6 + i)]);
    }
    const w = 0.0045 + rnd() * 0.004;
    const m = E.loft(pts, { radius: (u) => w * (1 - 0.8 * u), radialSegments: 6, segments: 20 });
    E.paintMesh(m, rootC.map((v) => v * (0.8 + 0.4 * rnd())));
    roots.push(m);
  }
  return { tube, roots: merge(roots) };
}

// ───────────────────────────── speleothems, blocks, branches ─────────────────────────────
function buildDecor(shape, blk, pal, seed) {
  const D = UNDERWATER_CAVE_DIMS, nz = shape.noise, rng = E.makeNoise(seed + 13), rnd = () => rng.rand();
  const { hw, hd, r: cr } = { hw: D.slab.width / 2, hd: D.slab.depth / 2, r: D.slab.radius };
  const flow = E.color(pal.flow), ochre = E.color(pal.flowOchre), rock = E.color(pal.rock), stain = E.color(pal.stain);
  const dripCol = (tint) => (p, u) => {
    // calcite with faint, irregular iron bands (noise, not a regular stripe); dirtier toward the root
    const band = sm(0.55, 0.95, nz.fbm3(p[0] * 30 + tint * 7, p[1] * 70, p[2] * 30, { octaves: 2 }) * 0.5 + 0.5);
    let c = mix3(flow, ochre, band * 0.35 * (1 - u * 0.6));
    c = mix3(c, rock, 0.25 * (1 - u) * (0.5 + 0.5 * Math.sin(tint * 3)));
    return c.map((v) => v * (0.9 + 0.18 * u));
  };
  const out = [], placed = [];
  const free = (x, z, d) => placed.every(([px, pz]) => Math.hypot(px - x, pz - z) > d);
  const beam = shape.beamSpot;
  const okSpot = (x, z, margin) => rrSdf(x, z, hw, hd, cr) < -margin - 0.08 && Math.hypot(x - SHAFT.x, z - SHAFT.z) > SHAFT.rb + 0.16
    && shape.pockets.every((P) => Math.hypot(x - P.x, z - P.z) > P.r * 1.3);
  // stalactites: many, varied, larger where the roof is high; a third pair with a stalagmite below
  let tries = 0, made = 0;
  const pairs = [];
  while (made < 64 && tries < 6000) {
    tries++;
    const x = (rnd() * 2 - 1) * (hw - 0.08), z = (rnd() * 2 - 1) * (hd - 0.08);
    if (!okSpot(x, z, 0.06)) continue;
    const cv = shape.cave(x, z);
    const gap = cv.c - cv.f;
    if (cv.k < 0.4 || gap < 0.22) continue;
    if (!free(x, z, 0.055)) continue;
    const big = rnd() < 0.3;
    const len = Math.min(gap * (big ? 0.5 : 0.3), (big ? 0.18 : 0.05) + rnd() * (big ? 0.3 : 0.14));
    const rad = (0.012 + len * 0.12) * (0.8 + 0.5 * rnd());
    const m = dripstone(rnd, len, rad, { bend: 0.1 }, dripCol(rnd()));
    // hang: rotate pi about X (tip points down), root slightly inside the roof
    out.push(E.transformMesh(m, M4.trs([x, D.base + cv.c + 0.01, z], [Math.PI, rnd() * 6.28, 0], [1, 1, 1])));
    placed.push([x, z]); made++;
    if (rnd() < 0.36 && gap > 0.3) pairs.push([x + (rnd() - 0.5) * 0.02, z + (rnd() - 0.5) * 0.02, len]);
  }
  // stalagmites: under some stalactites (growing toward each other) and scattered on the floor
  const mites = [...pairs];
  tries = 0;
  while (mites.length < 30 && tries < 4000) {
    tries++;
    const x = (rnd() * 2 - 1) * (hw - 0.1), z = (rnd() * 2 - 1) * (hd - 0.1);
    if (!okSpot(x, z, 0.16)) continue;
    const cv = shape.cave(x, z);
    if (cv.k < 0.55 || cv.c - cv.f < 0.3) continue;
    if (Math.hypot(x - SHAFT.x, z - SHAFT.z) < 0.42) continue;   // the debris cone buries them
    mites.push([x, z, 0.04 + rnd() * 0.12]);
  }
  // stalagmite profile: a candle with a rounded, slightly splashed top (not a cone)
  const candle = (taper) => (u) => (1 - taper * u) * Math.pow(Math.max(0, 1 - Math.pow(u, 4)), 0.5);
  for (const [x, z, l] of mites) {
    if (rrSdf(x, z, hw, hd, cr) > -0.2) continue;   // keep the windows into the cave clear
    const cv = shape.cave(x, z);
    const front = sm(-0.2, -0.5, rrSdf(x, z, hw, hd, cr));   // small near the cut faces, so they never block the view
    const len = Math.min((cv.c - cv.f) * 0.4, l * (0.6 + 0.5 * rnd()) + 0.02) * (0.4 + 0.6 * front);
    const rad = (0.014 + len * 0.12) * (0.85 + 0.4 * rnd());
    const m = dripstone(rnd, len, rad, { profile: candle(0.35 + 0.3 * rnd()), flare: 0.3, bend: 0.05, tipR: 0.002, bands: 0.5, flute: 0.03, drop: 0, rows: 26 }, dripCol(rnd() + 3));
    out.push(E.transformMesh(m, M4.trs([x, D.base + cv.f - 0.008, z], [0, rnd() * 6.28, 0], [1, 1, 1])));
  }
  // columns: where stalactite and stalagmite have joined (low roof)
  const colSpots = [];
  tries = 0;
  while (colSpots.length < 4 && tries < 4000) {
    tries++;
    const x = (rnd() * 2 - 1) * (hw - 0.12), z = (rnd() * 2 - 1) * (hd - 0.12);
    if (!okSpot(x, z, 0.12)) continue;
    const cv = shape.cave(x, z);
    if (cv.k < 0.7 || cv.c - cv.f > 0.75 || cv.c - cv.f < 0.28) continue;
    if (!colSpots.every(([a, b]) => Math.hypot(a - x, b - z) > 0.35)) continue;
    colSpots.push([x, z]);
  }
  for (const [x, z] of colSpots) {
    const cv = shape.cave(x, z);
    const m = columnMesh(rnd, cv.f, cv.c, 0.03 + rnd() * 0.02, dripCol(rnd() + 6));
    out.push(E.transformMesh(m, M4.trs([x, D.base, z], [0, rnd() * 6.28, 0], [1, 1, 1])));
    placed.push([x, z]);
  }
  // soda straws: thin hollow-looking tubes in clusters on the roof
  tries = 0; made = 0;
  while (made < 50 && tries < 5000) {
    tries++;
    const cx = (rnd() * 2 - 1) * (hw - 0.08), czz = (rnd() * 2 - 1) * (hd - 0.08);
    if (!okSpot(cx, czz, 0.05)) continue;
    const c0 = shape.cave(cx, czz);
    if (c0.k < 0.5 || c0.c - c0.f < 0.3) continue;
    const n = 3 + Math.floor(rnd() * 4);
    for (let i = 0; i < n; i++) {
      const x = cx + (rnd() - 0.5) * 0.06, z = czz + (rnd() - 0.5) * 0.06;
      const cv = shape.cave(x, z);
      const len = 0.02 + rnd() * 0.09, r = 0.0026 + rnd() * 0.0012;
      const m = dripstone(rnd, len, r, { segs: 6, rows: 5, exp: 0.05, flare: 0.4, flute: 0.02, tipR: r, bend: 0.02 }, () => mix3(flow, [0.9, 0.84, 0.7], 0.4));
      out.push(E.transformMesh(m, M4.trs([x, D.base + cv.c + 0.004, z], [Math.PI, 0, 0], [1, 1, 1])));
      made++;
    }
  }
  const speleo = merge(out);

  // fallen blocks (breakdown): angular slabs on the debris cone and along the walls
  const blocks = [];
  const blockSpots = [[SHAFT.x + 0.05, SHAFT.z + 0.02, 0.12], [SHAFT.x - 0.17, SHAFT.z + 0.12, 0.09], [SHAFT.x + 0.18, SHAFT.z - 0.12, 0.08],
    [SHAFT.x - 0.05, SHAFT.z - 0.2, 0.07], [SHAFT.x + 0.2, SHAFT.z + 0.2, 0.06], [-0.52, 0.72, 0.1], [0.62, 0.62, 0.07], [-0.74, -0.2, 0.06],
    [-0.3, 0.95, 0.05], [0.12, 0.62, 0.045]];
  blockSpots.forEach(([x, z, r], i) => {
    const m = E.icosphere({ radius: r, detail: 2, displace: (v) => 0.18 * nz.simplex3(v[0] * 1.7 + i * 3, v[1] * 1.7, v[2] * 1.7) });
    const P = m.positions;
    const sx = 0.8 + 0.5 * rnd(), sy = 0.45 + 0.25 * rnd();
    for (let k = 0; k < P.length; k += 3) {
      // cleave: clamp to a few planes for flat bedding faces
      P[k] = Math.max(-r * 0.85, Math.min(r * 0.9, P[k])) * sx;
      P[k + 1] = Math.max(-r * 0.5, Math.min(r * 0.55, P[k + 1])) * sy * 1.6;
      P[k + 2] = Math.max(-r * 0.8, Math.min(r * 0.75, P[k + 2]));
    }
    const fm = facet(m);
    E.paintMesh(fm, (p, n) => {
      let c = mix3(rock, flow, n[1] > 0.6 ? 0.15 : 0.0);
      c = mix3(c, E.color(pal.silt), cl(n[1]) * 0.55);   // silt settled on the upper faces
      return mix3(c, stain, cl(nz.value2(p[0] * 90 + i, p[2] * 90) - 0.4) * 0.4);
    });
    const y = D.base + shape.cave(x, z).f + r * 0.18;
    blocks.push(E.transformMesh(fm, M4.trs([x, y, z], [0.3 * (rnd() - 0.5), rnd() * 6.28, 0.3 * (rnd() - 0.5)], [1, 1, 1])));
  });
  // sunken branches on the debris cone (fell down the shaft)
  const wood = E.color(pal.wood), branches = [];
  const log = (pts, r0) => {
    const m = E.loft(pts, { radius: (u) => r0 * (1 - 0.6 * u), radialSegments: 9, segments: 26 });
    E.paintMesh(m, (p) => wood.map((v) => v * (0.75 + 0.35 * nz.value2(p[0] * 200, p[1] * 200 + p[2] * 90))));
    branches.push(m);
  };
  const on = (x, z, h = 0.01) => [x, D.base + shape.cave(x, z).f + h, z];
  log([on(SHAFT.x - 0.28, SHAFT.z + 0.05, 0.012), on(SHAFT.x - 0.05, SHAFT.z + 0.1, 0.035), on(SHAFT.x + 0.2, SHAFT.z + 0.22, 0.02), on(SHAFT.x + 0.36, SHAFT.z + 0.27, 0.01)], 0.016);
  log([on(SHAFT.x - 0.05, SHAFT.z + 0.1, 0.035), on(SHAFT.x - 0.02, SHAFT.z + 0.2, 0.06), on(SHAFT.x + 0.04, SHAFT.z + 0.28, 0.09)], 0.008);
  log([on(SHAFT.x + 0.3, SHAFT.z - 0.2, 0.01), on(SHAFT.x + 0.12, SHAFT.z - 0.16, 0.03), on(SHAFT.x - 0.08, SHAFT.z - 0.24, 0.015)], 0.011);
  return { speleo, blocks: merge(blocks), branches: merge(branches), placed, count: { stalactites: 64, stalagmites: mites.length, columns: colSpots.length } };
}

/** Bubbles caught under the roof: flattened silver domes in the roof hollows around the air pockets and the vault. */
function buildRoofBubbles(shape, seed) {
  const D = UNDERWATER_CAVE_DIMS, rng = E.makeNoise(seed + 97), rnd = () => rng.rand();
  const list = [];
  const spots = [...shape.pockets.map((P) => [P.x, P.z, P.r * 1.6, 9]), [0.05, 0.62, 0.35, 10], [-0.55, -0.2, 0.15, 5], [0.85, -0.05, 0.12, 5]];
  const hemi = E.icosphere({ radius: 1, detail: 2 });
  for (const [cx, cz, rr, n] of spots) {
    for (let i = 0; i < n; i++) {
      const a = rnd() * 6.283, d = Math.sqrt(rnd()) * rr;
      const x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
      const cv = shape.cave(x, z);
      if (cv.k < 0.4 || cv.c - cv.f < 0.2) continue;
      if (shape.pockets.some((P) => Math.hypot(x - P.x, z - P.z) < P.r * 0.9)) continue;
      const r = 0.006 + rnd() * rnd() * 0.022;
      list.push(E.transformMesh(hemi, M4.trs([x, D.base + cv.c - r * 0.25, z], [0, rnd() * 6, 0], [r, r * 0.5, r])));
    }
  }
  return merge(list);
}

/** Diver's guide line from the chamber into the back passage: tie-offs, slight sag, line arrows pointing out. */
function buildGuideLine(shape, pal, pts = [[0.42, 0.78], [0.05, 0.5], [-0.36, 0.3], [-0.72, -0.04], [-0.62, -0.46], [-0.84, -0.84], [-1.06, -0.94]]) {
  const D = UNDERWATER_CAVE_DIMS;
  const anchors = pts.map(([x, z], i) => [x, D.base + shape.cave(x, z).f + 0.05 + 0.03 * (i % 2), z]);
  const path = [];
  for (let i = 0; i < anchors.length - 1; i++) {
    const a = anchors[i], b = anchors[i + 1];
    for (let k = 0; k < 12; k++) {
      const u = k / 12, sag = 0.02 * Math.sin(Math.PI * u);
      const p = V.add(a, V.scale(V.sub(b, a), u));
      const fl = shape.cave(p[0], p[2]).f + D.base + 0.012;
      path.push([p[0], Math.max(p[1] - sag, fl), p[2]]);
    }
  }
  path.push(anchors[anchors.length - 1]);
  const line = E.loft(path, { radius: 0.0022, radialSegments: 5, segments: path.length * 2 });
  E.paintMesh(line, pal.line);
  // line arrows (pointing toward the exit = back along the line to the chamber) + tie-off wraps at anchors
  const arrow = E.extrude([[-0.011, 0], [0.011, 0], [0, 0.026]], { depth: 0.003, bevel: 0.0006, bevelSegments: 1 });
  E.paintMesh(arrow, pal.marker);
  const parts = [line];
  for (let i = 1; i < anchors.length - 1; i++) {
    const a = anchors[i], b = anchors[i - 1], dir = V.norm(V.sub(b, a));
    const p = V.add(a, V.scale(dir, 0.06));
    parts.push(E.transformMesh(arrow, axisMatrix(p, dir, 0.3)));
    // a small anchor stone wrapped by the line
    const st = E.icosphere({ radius: 0.022, detail: 1, flat: true });
    E.paintMesh(st, pal.rockDark);
    parts.push(E.transformMesh(st, M4.trs([a[0], a[1] - 0.035, a[2]], [0.4, i, 0.2], [1.2, 0.8, 1])));
  }
  return merge(parts);
}

/** Small blind cave fish (eyeless, pale pink): lofted body, forked tail, fins. Local +X = forward. */
function buildFish() {
  const body = E.loft([[0.034, 0, 0], [0.018, 0.001, 0], [0, 0.0015, 0], [-0.02, 0.001, 0], [-0.034, 0, 0]],
    { radius: (u) => 0.0085 * Math.pow(Math.sin(Math.PI * Math.min(1, u * 1.02 + 0.03)), 0.75) + 0.0008, radialSegments: 12, segments: 24 });
  const P = body.positions;
  for (let k = 0; k < P.length; k += 3) P[k + 2] *= 0.7;   // laterally flattened
  const tail = E.extrude([[0, 0], [-0.018, 0.012], [-0.014, 0], [-0.018, -0.012]], { depth: 0.0015, bevel: 0.0004, bevelSegments: 1 });
  const fin = E.extrude([[0, 0], [-0.012, 0.007], [-0.01, 0]], { depth: 0.001, bevel: 0.0003, bevelSegments: 1 });
  const parts = [body, E.transformMesh(tail, M4.trs([-0.032, 0, 0], [0, 0, 0], [1, 1, 1])),
    E.transformMesh(fin, M4.trs([0.004, 0.006, 0], [0, 0, 0], [1, 1, 1]))];
  const m = merge(parts);
  E.computeNormals(m);
  orientByNormals(m);
  return m;
}

/** The ground above: loose limestone stones and low plant tufts (more of them near the damp shaft rim). */
function buildTopDressing(shape, pal, seed) {
  const D = UNDERWATER_CAVE_DIMS, rng = E.makeNoise(seed + 211), rnd = () => rng.rand(), nz = shape.noise;
  const hw = D.slab.width / 2 - 0.06;
  const stones = [], blades = [];
  const grey = E.color(pal.top), stain = E.color(pal.stain);
  for (let i = 0; i < 46; i++) {
    const x = (rnd() * 2 - 1) * hw, z = (rnd() * 2 - 1) * hw;
    if (rrSdf(x, z, D.slab.width / 2, D.slab.depth / 2, D.slab.radius) > -0.06) continue;
    if (Math.hypot(x - SHAFT.x, z - SHAFT.z) < SHAFT.rt + 0.06) continue;
    const r = 0.012 + rnd() * rnd() * 0.05;
    const m = facet(E.icosphere({ radius: r, detail: 1, displace: (v) => 0.25 * nz.simplex3(v[0] * 2 + i, v[1] * 2, v[2] * 2) }));
    E.paintMesh(m, (p, n) => mix3(grey, stain, 0.15 + 0.3 * cl(-n[1])).map((v) => v * (0.85 + 0.3 * rnd())));
    stones.push(E.transformMesh(m, M4.trs([x, D.base + shape.top(x, z) + r * 0.2, z], [rnd(), rnd() * 6, rnd()], [1.2, 0.6, 1])));
  }
  // grass / sedge tufts: curved tapering blades (double sided)
  const green = E.color(pal.moss), dry = E.color(pal.litter);
  const BP = [], BN = [], BU = [], BC = [], BI = [];
  for (let i = 0; i < 70; i++) {
    let x, z;
    if (i < 34) { const a = rnd() * 6.283, d = SHAFT.rt + 0.03 + rnd() * 0.16; x = SHAFT.x + Math.cos(a) * d; z = SHAFT.z + Math.sin(a) * d; }
    else { x = (rnd() * 2 - 1) * hw; z = (rnd() * 2 - 1) * hw; }
    if (rrSdf(x, z, D.slab.width / 2, D.slab.depth / 2, D.slab.radius) > -0.04) continue;
    const y0 = D.base + shape.top(x, z) - 0.003;
    const nb = 6 + Math.floor(rnd() * 7), tone = rnd();
    for (let b = 0; b < nb; b++) {
      const a = rnd() * 6.283, L = 0.035 + rnd() * 0.07, w = 0.0035 + rnd() * 0.002, lean = 0.3 + rnd() * 0.9;
      const dx = Math.cos(a), dz = Math.sin(a), px = -dz, pz = dx;
      const s0 = BP.length / 3, SEGS = 5;
      for (let k = 0; k <= SEGS; k++) {
        const u = k / SEGS, h = L * u, out = L * lean * u * u * 0.6, ww = w * (1 - u * 0.92);
        const cx = x + dx * out, cy = y0 + h * (1 - 0.25 * lean * u), cz = z + dz * out;
        const c = mix3(mix3(green, dry, tone * 0.5), dry, u * 0.35 * tone).map((v) => v * (0.7 + 0.5 * u));
        BP.push(cx - px * ww, cy, cz - pz * ww, cx + px * ww, cy, cz + pz * ww);
        BN.push(dx * 0.3, 1, dz * 0.3, dx * 0.3, 1, dz * 0.3); BU.push(0, u, 1, u); BC.push(...c, ...c);
      }
      for (let k = 0; k < SEGS; k++) { const q = s0 + k * 2; BI.push(q, q + 1, q + 3, q, q + 3, q + 2); }
    }
  }
  const tufts = rawMesh(BP, BN, BU, BC, BI);
  return { stones: merge(stones), tufts };
}

// ───────────────────────────── WGSL ─────────────────────────────
const COMMON_WGSL = /* wgsl */`
struct UwU {
  dims: vec4f,     // half width, half depth, corner radius, 0
  origin: vec4f,   // centre x, cube bottom y, centre z, shaft water level y (world)
  deep: vec4f,     // colour kept after 1 unit of water (linear), absorption scale
  scat: vec4f,     // in-scatter colour (linear), refraction strength
  beam: vec4f,     // beam strength, caustics, cave darkness floor (ambient kept away from the beam), halocline y (world)
  ax0: vec4f,      // beam axis top (shaft bottom centre) xyz, beam mask radius
  ax1: vec4f,      // beam axis bottom (landing spot) xyz, halocline strength
  silt: vec4f,     // silt cloud centre xyz, age in seconds (< 0 = none)
  siltC: vec4f,    // silt colour (linear), radius
  misc: vec4f,     // surface ripple slope, bubble count, mote strength, 0
  bcol: vec4f,     // beam colour (linear), 0
  bub: array<vec4f, ${MAX_BUB}>,   // bubble centre xyz, radius
};
@group(1) @binding(0) var<uniform> U: UwU;

fn uwHash(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453); }
fn uwHash2(p: vec2f) -> vec2f {
  let q = vec2f(dot(p, vec2f(127.1, 311.7)), dot(p, vec2f(269.5, 183.3)));
  return fract(sin(q) * 43758.5453);
}
fn uwNoise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (vec2f(3.0) - 2.0 * f);
  let a = mix(uwHash(i), uwHash(i + vec2f(1.0, 0.0)), u.x);
  let b = mix(uwHash(i + vec2f(0.0, 1.0)), uwHash(i + vec2f(1.0, 1.0)), u.x);
  return mix(a, b, u.y);
}
fn uwFoot(p: vec2f) -> f32 {
  let q = abs(p - U.origin.xz) - (U.dims.xy - vec2f(U.dims.z));
  return length(max(q, vec2f(0.0))) + min(max(q.x, q.y), 0.0) - U.dims.z;
}
fn uwSafeInv(d: vec3f) -> vec3f { return vec3f(1.0) / select(d, vec3f(1e-6), abs(d) < vec3f(1e-6)); }
// distance from a point inside the cube along d to where the ray leaves it
fn uwExit(o: vec3f, d: vec3f) -> f32 {
  let lo = vec3f(U.origin.x - U.dims.x, U.origin.y, U.origin.z - U.dims.y);
  let hi = vec3f(U.origin.x + U.dims.x, U.origin.w + 0.01, U.origin.z + U.dims.y);
  let inv = uwSafeInv(d);
  let tf = max((lo - o) * inv, (hi - o) * inv);
  return max(min(min(tf.x, tf.y), tf.z), 0.0);
}
// length of water between a point inside the cube and the eye (the cube's faces bound the water)
fn uwPathToEye(wp: vec3f) -> f32 {
  let o = F.camPos.xyz;
  let dv = wp - o;
  let len = length(dv);
  let d = dv / max(len, 1e-5);
  let lo = vec3f(U.origin.x - U.dims.x, U.origin.y, U.origin.z - U.dims.y);
  let hi = vec3f(U.origin.x + U.dims.x, U.origin.w, U.origin.z + U.dims.y);
  let inv = uwSafeInv(d);
  let tn = min((lo - o) * inv, (hi - o) * inv);
  let te = max(max(tn.x, tn.y), tn.z);
  return clamp(len - max(te, 0.0), 0.0, 4.0);
}
fn uwSigma() -> vec3f { return -log(max(U.deep.rgb, vec3f(0.002))) * U.deep.w; }
// one-tap sun visibility (the volumetric march jitters its samples, so one tap is enough)
fn uwSun(q: vec3f) -> f32 {
  if (F.shadow.w < 0.5) { return 1.0; }
  let lp = F.lightViewProj * vec4f(q, 1.0);
  let ndc = lp.xyz / lp.w;
  let uv = ndc.xy * vec2f(0.5, -0.5) + 0.5;
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0 || ndc.z > 1.0) { return 0.0; }
  return textureSampleCompareLevel(shadowMap, shadowSmp, uv, ndc.z - F.misc.z * 2.0);
}
fn uwAxisDist(q: vec3f) -> f32 {
  let a = U.ax0.xyz;
  let ab = U.ax1.xyz - a;
  let s = clamp(dot(q - a, ab) / max(dot(ab, ab), 1e-6), 0.0, 1.0);
  return length(q - a - ab * s);
}
// only sunlight that came down the shaft counts (the cut faces are not real cave mouths)
fn uwBeamMask(q: vec3f) -> f32 { return 1.0 - smoothstep(U.ax0.w, U.ax0.w * 1.8, uwAxisDist(q)); }
`;

const WATER_WGSL = /* wgsl */`
fn uwEdge(p: vec2f, t: f32) -> f32 {
  let ip = floor(p);
  let fp = fract(p);
  var d1 = 8.0;
  var d2 = 8.0;
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) {
      let g = vec2f(f32(i), f32(j));
      let hh = uwHash2(ip + g);
      let o = vec2f(0.5) + 0.42 * sin(vec2f(t) * (vec2f(0.6) + 0.5 * hh.yx) + 6.2831853 * hh);
      let d = length(g + o - fp);
      if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) { d2 = d; }
    }
  }
  return d2 - d1;
}
fn uwCaustic(p: vec2f, t: f32) -> f32 {
  let a = uwEdge(p * 8.0, t * 0.6);
  let b = uwEdge(p * 11.5 + vec2f(3.1, 1.7), t * 0.8);
  return exp(-a * 8.0) * 0.6 + exp(-b * 10.0) * 0.4;
}

struct WOut {
  @builtin(position) pos: vec4f,
  @location(0) wp: vec3f,
  @location(1) nrm: vec3f,
  @location(2) flags: vec3f,
  @location(3) uv: vec2f,
};
@vertex fn vs_water(@location(0) p: vec3f, @location(1) n: vec3f, @location(2) uv: vec2f, @location(3) col: vec3f) -> WOut {
  var o: WOut;
  o.wp = p;
  o.uv = uv;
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
  let isSurf = v.flags.x > 0.5;
  let isShaft = isSurf && v.flags.z > 0.5;
  let isPocketWall = !isSurf && v.flags.z > 0.5;
  let lvl = U.origin.w;
  let L = normalize(F.sunDir.xyz);
  let Ly = max(L.y, 0.3);
  let sigma = uwSigma();

  // normal: faint ripples on the shaft / pocket surfaces; the cut faces are flat
  var N = normalize(v.nrm);
  if (isSurf) {
    let rp = v.wp.xz * 42.0;
    let g = vec2f(uwNoise(rp + vec2f(t * 0.35, t * 0.12)), uwNoise(rp * 1.31 + vec2f(4.1 - t * 0.14, 2.3 + t * 0.27))) - vec2f(0.5);
    N = normalize(vec3f(-g.x * U.misc.x, 1.0, -g.y * U.misc.x));
  }
  let Vd = normalize(F.camPos.xyz - v.wp);
  let rd = -Vd;
  let nv = clamp(dot(N, Vd), 1e-3, 1.0);

  // screen-space refraction (falls back when the bent sample lies in front of the water)
  let surfD = linDepth(v.pos.z);
  let d0 = opaqueDepthAt(fc);
  let thick0 = max(linDepth(d0) - surfD, 0.0);
  let Nv = (F.view * vec4f(N, 0.0)).xyz;
  let kref = U.scat.w * 0.05 * sat(thick0 * 3.0) * select(0.2, 1.0, isSurf);
  var ruv = uv + vec2f(-Nv.x / aspect, Nv.y) * kref;
  var dr = opaqueDepthAt(clamp(ruv * F.viewport.xy, vec2f(0.0), vpMax));
  if (linDepth(dr) < surfD) { ruv = uv; dr = d0; }
  var hp = F.invViewProj * vec4f(ruv.x * 2.0 - 1.0, 1.0 - ruv.y * 2.0, dr, 1.0);
  var fp = hp.xyz / hp.w;
  // rays that leave through a far opening: the water runs on into darkness (no window onto the room)
  var rt = rd;
  if (isSurf) {
    let rf = refract(rd, N, 0.75);
    if (dot(rf, rf) > 1e-4) { rt = normalize(rf); }
  }
  let lost = uwFoot(fp.xz) > 0.01 || fp.y < U.origin.y - 0.005;
  var bg = vec3f(0.0);
  var pathL = 0.0;
  if (lost) {
    let te = uwExit(v.wp, rt);
    fp = v.wp + rt * te;
    pathL = te + 1.4;
  } else {
    pathL = min(distance(v.wp, fp), 4.0);
    // halocline: where the view crosses the fresh / salt boundary, the cave behind wobbles like hot air
    let hy = U.beam.w;
    if ((v.wp.y - hy) * (fp.y - hy) < 0.0 && U.ax1.w > 0.0) {
      let s = (hy - v.wp.y) / (fp.y - v.wp.y);
      let xc = mix(v.wp, fp, s);
      let w = vec2f(uwNoise(xc.xz * 22.0 + vec2f(t * 0.32, -t * 0.21)), uwNoise(xc.xz * 22.0 + vec2f(7.1 - t * 0.24, 3.3 + t * 0.29))) - vec2f(0.5);
      ruv += w * 0.014 * U.ax1.w;
    }
    bg = sampleOpaque(ruv);
    // cave darkness: only the sun that came down the shaft lights the rock; away from the beam it sinks to black
    let shF = shadowAt(fp, vec3f(0.0), fc) * uwBeamMask(fp);
    let prox = exp(-pow(uwAxisDist(fp) / 0.6, 2.0));
    bg *= shF + (1.0 - shF) * (U.beam.z + (1.0 - U.beam.z) * 0.55 * prox);
    // caustics where the beam lands
    if (shF > 0.01 && U.beam.y > 0.0) {
      let dv = max(lvl - fp.y, 0.0);
      let ca = uwCaustic(fp.xz + L.xz * dv / Ly * 0.15, t);
      bg *= 1.0 + ca * U.beam.y * shF;
    }
  }

  // Beer-Lambert along the path + a dark teal in-scatter
  let Tr = exp(-sigma * pathL);
  var body = bg * Tr + U.scat.rgb * (vec3f(1.0) - Tr) * 0.3;

  // volumetric march: the sunbeam (sun shadow map, masked to the shaft), dust motes, the halocline sheet, stirred silt
  let marchL = min(pathL, 3.2);
  let mdir = select(normalize(fp - v.wp), rt, lost);
  let STEPS = 26;
  let ds = marchL / f32(STEPS);
  let jit = fract(sin(dot(fc + vec2f(t * 7.0, 0.0), vec2f(12.9898, 78.233))) * 43758.5453);
  var beamAcc = vec3f(0.0);
  var haloAcc = vec3f(0.0);
  var siltOD = 0.0;
  var siltL = vec3f(0.0);
  let hy = U.beam.w;
  let siltOn = U.silt.w >= 0.0;
  let sa = max(U.silt.w, 0.0);
  let sR = U.siltC.w * (0.45 + 0.9 * (1.0 - exp(-sa * 0.7)));
  let sC = U.silt.xyz + vec3f(0.0, 0.06 * (1.0 - exp(-sa * 0.9)), 0.0);
  let sFade = smoothstep(0.0, 0.25, sa) * exp(-sa / 7.0);
  for (var i = 0; i < STEPS; i++) {
    let s = (f32(i) + jit) * ds;
    let q = v.wp + mdir * s;
    if (q.y > lvl) { continue; }
    let m = uwBeamMask(q);
    var b = 0.0;
    if (m > 0.002) {
      // jittered sample: soft beam edges; brighter core
      let ja = (jit + f32(i) * 0.618) * 6.2831853;
      let qo = q + vec3f(cos(ja), 0.0, sin(ja)) * 0.035 * fract(jit * 7.0 + f32(i) * 0.37);
      b = uwSun(qo) * m * (0.6 + 0.4 * (1.0 - smoothstep(0.0, U.ax0.w * 0.8, uwAxisDist(q))));
    }
    let down = max(lvl - q.y, 0.0) / Ly;
    let att = exp(-sigma * (down * 0.3 + s));
    // slow drifting density + sparse suspended specks (product of two crossed noises: no streak direction)
    let speck = uwNoise(q.xz * 52.0 + vec2f(q.y * 3.0, t * 0.05)) * uwNoise(vec2f(q.y * 52.0 - t * 0.04, q.x * 37.0 + q.z * 29.0));
    let mote = 0.85 + 0.3 * uwNoise(q.xz * 6.0 + vec2f(q.y * 4.0, t * 0.04)) + pow(speck, 5.0) * U.misc.z * 9.0;
    beamAcc += att * b * mote;
    let hl = exp(-pow((q.y - hy) / 0.016, 2.0));
    haloAcc += att * hl * (0.02 + 0.6 * b);
    if (siltOn) {
      let dd = q - sC;
      let rr = dot(dd, dd) / (sR * sR);
      if (rr < 4.0) {
        let puff = 0.55 + 0.9 * uwNoise(q.xz * 18.0 + vec2f(q.y * 11.0, sa * 0.2));
        let dens = exp(-rr * 1.6) * puff * sFade * 26.0 * smoothstep(-0.02, 0.05, q.y - U.origin.y - 0.2);
        siltOD += dens * ds;
        siltL += exp(-vec3f(siltOD)) * dens * ds * att * (vec3f(U.beam.z * 0.9 + 0.08) + U.bcol.rgb * b * 1.6);
      }
    }
  }
  // forward-scattering phase (Henyey-Greenstein, g = 0.4), scaled so a side view is ~0.6
  let g = 0.4;
  let ct = dot(L, rd);
  let phase = (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * ct, 1.5);
  body += beamAcc * ds * U.bcol.rgb * F.sunColor.w * U.beam.x * 0.7 * phase;
  body += haloAcc * ds * vec3f(0.55, 0.85, 0.9) * U.ax1.w * 0.9;
  if (siltOn) { body = body * exp(-siltOD) + siltL * U.siltC.rgb; }

  // surfaces: Fresnel reflection (open sky in the shaft, dark rock over an air pocket) + a sun glint
  var c = body;
  if (isSurf) {
    let f0 = 0.02;
    let fr = f0 + (1.0 - f0) * pow(sat(1.0 - nv), 5.0);
    let R = reflect(-Vd, N);
    var refl = envColor(R, 0.05, 1.0) * F.ambient.w;
    if (!isShaft) {
      // air pocket: the trapped air is a quicksilver mirror (it shows the lit water and the beam glow below it)
      let prox = exp(-pow(uwAxisDist(v.wp) / 0.8, 2.0));
      refl = vec3f(0.16, 0.24, 0.26) * (U.beam.z + 0.9 * prox) + envColor(R, 0.05, 1.0) * F.ambient.w * 0.12;
    }
    let H = normalize(L + Vd);
    let nl = sat(dot(N, L));
    let a = 0.1 * 0.1;
    let sh = select(0.0, shadowAt(v.wp, N, fc), isShaft);
    let spec = min(D_GGX(sat(dot(N, H)), a) * V_Smith(nv, nl, a) * (f0 + (1.0 - f0) * pow(1.0 - sat(dot(Vd, H)), 5.0)) * F.sunColor.rgb * nl * sh, vec3f(30.0));
    c = body * (1.0 - fr) + refl * fr + spec;
  } else {
    // the cut face: a faint cold sheen so the water volume reads as a solid block
    let fr = 0.02 + 0.98 * pow(sat(1.0 - nv), 5.0);
    c = body * (1.0 - fr) + envColor(reflect(-Vd, N), 0.04, 1.0) * F.ambient.w * fr * vec3f(0.6, 0.8, 0.9);
    if (isPocketWall) {
      // the air pocket seen edge-on in the cut: a bright silver waterline under the dark air gap
      let e = v.uv.x - v.wp.y;
      c += vec3f(0.3, 0.42, 0.45) * (U.beam.z + 0.3) * (1.0 - smoothstep(0.0, 0.006, e));
    }
  }
  return vec4f(fogMix(c, v.wp), 1.0);
}

// ── bubbles: camera-facing discs, premultiplied alpha, dimmed by the water between them and the eye ──
struct BOut {
  @builtin(position) pos: vec4f,
  @location(0) q: vec2f,
  @location(1) wp: vec3f,
};
@vertex fn vs_bub(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> BOut {
  var corners = array<vec2f, 6>(vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, 1.0));
  let b = U.bub[ii];
  let q = corners[vi];
  let right = vec3f(F.view[0][0], F.view[1][0], F.view[2][0]);
  let up = vec3f(F.view[0][1], F.view[1][1], F.view[2][1]);
  var o: BOut;
  o.q = q;
  o.wp = b.xyz;
  o.pos = F.viewProj * vec4f(b.xyz + (right * q.x + up * q.y) * b.w, 1.0);
  if (b.w <= 0.0) { o.pos = vec4f(2.0, 2.0, 2.0, 1.0); }
  return o;
}
@fragment fn fs_bub(v: BOut) -> @location(0) vec4f {
  let r = length(v.q);
  if (r > 1.0) { discard; }
  let rim = pow(r, 4.0);
  let hl = 1.0 - smoothstep(0.0, 0.3, length(v.q - vec2f(-0.32, 0.38)));
  let lit = 0.12 + U.beam.z * 0.6 + 2.2 * uwBeamMask(v.wp) * uwSun(v.wp) + 0.5 * exp(-pow(uwAxisDist(v.wp) / 0.5, 2.0));
  let Tr = exp(-uwSigma() * uwPathToEye(v.wp));
  let a = sat(rim * 0.9 + 0.05 + hl * 0.9);
  let c = (U.bcol.rgb * 0.5 + vec3f(0.3, 0.45, 0.5)) * lit * (rim * 0.9 + 0.06 + hl * 0.8) * Tr;
  return vec4f(c * a, a * (0.35 + 0.65 * Tr.g));
}
`;

// ───────────────────────────── palette ─────────────────────────────
export function derivePalette(p = {}) { return { ...UNDERWATER_CAVE_PALETTE, ...p }; }

// ───────────────────────────── createUnderwaterCave ─────────────────────────────
/**
 * Build the flooded cave diorama into `scene`.
 * opts: palette (partial UNDERWATER_CAVE_PALETTE), seed (5), floor (true), environment (true), autoUpdate (true),
 *       beam (sunbeam strength, 1), caustics (1), darkness (light kept away from the beam, 0.3), halocline (1; 0 = off),
 *       absorption (0.55), refraction (1), ripple (0.25), motes (1), fish (6), guideLine (true), capturePointer (false)
 * Returns { update(t, dt), onPointer(event, viewport) -> bool (false unless capturePointer), burst(x, y, z), stir(x, y, z),
 *           dispose(), items, lights, ready: Promise<boolean>, dims, stats }.
 */
export function createUnderwaterCave(engine, scene, opts = {}) {
  const pal = derivePalette(opts.palette || {});
  const D = UNDERWATER_CAVE_DIMS, base = D.base;
  const seed = opts.seed ?? 5;
  // opts.extended: hooks from scenes/underwater-cave-extended.js (the same cave continuing past the open faces, the camera
  // inside the water). Off by default; the block is then built exactly as before.
  const X = opts.extended || null;
  const shape = makeShape(seed, X);
  // shaft radius at height y (u = 0 at the roof hole .. 1 at the ground): a bell, wider below
  shape.shaftR = (a, y, u) => {
    const uu = u ?? cl((y - 1.7) / (D.top - 1.7));
    const rb = shape.holeB(a), rt = shape.holeT(a);
    return rb + (rt - rb) * uu - 0.035 * Math.sin(Math.PI * uu) * (1 + 0.6 * shape.noise.fbm2(Math.cos(a) * 2 + uu * 3, Math.sin(a) * 2, { octaves: 2 }))
      + 0.012 * shape.noise.simplex2(a * 4, uu * 9);
  };
  // where the sunbeam lands: march down from the shaft centre along the light direction to the floor
  const env = { ...UNDERWATER_CAVE_ENV, ...(opts.env || {}) };
  const Ld = V.norm(env.sunDir);
  let spot = [SHAFT.x, 0, SHAFT.z];
  for (let s = 0; s < 4; s += 0.005) {
    const p = [SHAFT.x - Ld[0] * s, D.level - Ld[1] * s, SHAFT.z - Ld[2] * s];
    if (p[1] < shape.cave(p[0], p[2]).f) { spot = p; break; }
  }
  shape.beamSpot = spot;
  const shaftBottom = [SHAFT.x - Ld[0] * ((D.level - 1.75) / Ld[1]), 1.75, SHAFT.z - Ld[2] * ((D.level - 1.75) / Ld[1])];

  const blk = buildBlock(shape, pal, X);
  const shaft = buildShaft(shape, pal, seed);
  const decor = buildDecor(shape, blk, pal, seed);
  const roofBubbles = buildRoofBubbles(shape, seed);
  const items = [], lights = [];
  const add = (m, mat, tr) => { const it = scene.add(m, mat, tr); items.push(it); return it; };
  const addLight = (o) => {
    if (scene.lights.length >= 8) { console.warn('[underwater-cave] light limit reached'); return null; }
    const l = scene.addLight(o); lights.push(l); return l;
  };

  if (opts.environment !== false) scene.setEnvironment(env);
  if (opts.floor !== false && !X) add(E.plane({ width: 240, depth: 240 }), { color: pal.floor, roughness: 0.92, castShadow: false });
  if (blk.top) add(blk.top, { color: '#FFFFFF', roughness: 0.9 }, { position: [0, base, 0] });
  // the cut faces take no sun shadow: the bumpy rim would streak long grazing shadows down them
  if (blk.skirt) add(blk.skirt, { color: '#FFFFFF', roughness: 0.85, receiveShadow: false }, { position: [0, base, 0] });
  add(blk.floor, { color: '#FFFFFF', roughness: 0.9 }, { position: [0, base, 0] });
  add(blk.ceil, { color: '#FFFFFF', roughness: 0.55, clearcoat: 0.2, clearcoatRoughness: 0.3 }, { position: [0, base, 0] });
  add(shaft.tube, { color: '#FFFFFF', roughness: 0.6, clearcoat: 0.25, clearcoatRoughness: 0.25 }, { position: [0, base, 0] });
  add(shaft.roots, { color: '#FFFFFF', roughness: 0.8 }, { position: [0, base, 0] });
  add(decor.speleo, { color: '#FFFFFF', roughness: 0.45, clearcoat: 0.3, clearcoatRoughness: 0.2 });
  add(decor.blocks, { color: '#FFFFFF', roughness: 0.82 });
  add(decor.branches, { color: '#FFFFFF', roughness: 0.85 });
  if (!X) {
    const dressing = buildTopDressing(shape, pal, seed);
    add(dressing.stones, { color: '#FFFFFF', roughness: 0.85 });
    add(dressing.tufts, { color: '#FFFFFF', roughness: 0.7, doubleSided: true, castShadow: false });
  }
  add(roofBubbles, { color: '#E6EEF0', metal: 1, roughness: 0.06, castShadow: false });
  if (opts.guideLine !== false) add(buildGuideLine(shape, pal), { color: '#FFFFFF', roughness: 0.5, castShadow: false });
  // extended: the same generators past the old cube (meshes with the block's materials), see scenes/underwater-cave-extended.js
  if (X && X.decor) for (const [m, mat] of X.decor(shape, blk, pal, seed, { buildGuideLine, dripstone, columnMesh, facet, merge })) add(m, mat);
  if (X && X.shadowFit) { scene.shadow.fit = X.shadowFit; }

  // blind cave fish: a few slow loops in the chamber, at different depths
  const fishMesh = buildFish();
  const nFish = Math.max(0, Math.min(10, opts.fish ?? 6));
  const fish = [];
  for (let i = 0; i < nFish; i++) {
    const it = add(fishMesh, { color: pal.fish, roughness: 0.35, clearcoat: 0.4, scatter: 0.5, castShadow: false });
    fish.push({ it, cx: -0.15 + 0.3 * Math.sin(i * 2.1), cz: 0.45 + 0.25 * Math.cos(i * 1.7), r: 0.14 + 0.06 * (i % 3), y: 0.62 + 0.12 * i, w: (i % 2 ? 1 : -1) * (0.18 + 0.04 * i), ph: i * 1.37, s: 0.8 + 0.12 * (i % 4) });
  }
  const placeFish = (t) => {
    for (const f of fish) {
      const a = f.ph + t * f.w;
      const x = f.cx + Math.cos(a) * f.r, z = f.cz + Math.sin(a) * f.r * 0.8, y = base + f.y + 0.03 * Math.sin(t * 0.5 + f.ph);
      const vx = -Math.sin(a) * f.w, vz = Math.cos(a) * f.w * 0.8;
      f.it.position = [x, y, z];
      f.it.rotation = [0, -Math.atan2(vz, vx), 0.08 * Math.sin(t * 3 + f.ph)];
      f.it.scale = [f.s, f.s, f.s];
    }
  };
  placeFish(0);

  // lights: soft bounce from the bright beam (shadow-less, short reach): along the beam and from the lit silt
  const beamTop = [shaftBottom[0], base + shaftBottom[1], shaftBottom[2]];
  const beamEnd = [spot[0], base + spot[1] + 0.04, spot[2]];
  addLight({ type: 'line', position: beamTop, end: beamEnd, color: '#9FE6E2', intensity: 0.5 * (opts.beam ?? 1), radius: 0.95, size: 0.12 });
  addLight({ type: 'point', position: [spot[0], base + spot[1] + 0.12, spot[2]], color: '#E4F4DE', intensity: 0.4 * (opts.beam ?? 1), radius: 0.85, size: 0.12 });

  // ── GPU resources ──
  const dev = engine.device;
  const NF = 44 + MAX_BUB * 4;
  const Ub = new Float32Array(NF);
  const ubuf = dev.createBuffer({ label: 'underwater-cave', size: Ub.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const deep = E.color(pal.water), scat = E.color(pal.scat), bcol = E.color(pal.beam), siltC = E.color(pal.silt);
  Ub.set(X && X.waterBox ? X.waterBox.dims : [D.slab.width / 2, D.slab.depth / 2, D.slab.radius, 0], 0);
  Ub.set(X && X.waterBox ? [X.waterBox.cx, base, X.waterBox.cz, base + D.level] : [0, base, 0, base + D.level], 4);
  Ub.set([deep[0], deep[1], deep[2], opts.absorption ?? 0.55], 8);
  Ub.set([scat[0], scat[1], scat[2], opts.refraction ?? 1.0], 12);
  Ub.set([opts.beam ?? 1, opts.caustics ?? 1, opts.darkness ?? 0.6, base + D.halocline], 16);
  Ub.set([beamTop[0], beamTop[1], beamTop[2], 0.3], 20);
  Ub.set([beamEnd[0], beamEnd[1], beamEnd[2], opts.halocline ?? 1], 24);
  Ub.set([0, 0, 0, -1], 28);
  Ub.set([siltC[0], siltC[1], siltC[2], 0.16], 32);
  Ub.set([opts.ripple ?? 0.25, 0, opts.motes ?? 1, 0], 36);
  Ub.set([bcol[0], bcol[1], bcol[2], 0], 40);
  const write = () => dev.queue.writeBuffer(ubuf, 0, Ub);
  write();

  const S = GPUShaderStage;
  const layout1 = dev.createBindGroupLayout({ label: 'underwater-cave', entries: [{ binding: 0, visibility: S.VERTEX | S.FRAGMENT, buffer: { type: 'uniform' } }] });
  const bg1 = dev.createBindGroup({ layout: layout1, entries: [{ binding: 0, resource: { buffer: ubuf } }] });
  const playout = dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.frame, layout1, engine.layouts.trans] });

  let pWater = null, pBub = null, disposed = false;
  const report = (m) => { E.gpuErrors.push('underwater-cave: ' + m); console.error('[underwater-cave] ' + m); };
  const ready = (async () => {
    const code = COMMON_WGSL + WATER_WGSL;
    const mod = dev.createShaderModule({ label: 'underwater-cave', code: E.WGSL.frame + E.WGSL.trans + (X && X.wgsl ? X.wgsl(code) : code) });
    const info = await mod.getCompilationInfo();
    let bad = false;
    for (const m of info.messages) { const s = `wgsl ${m.type} L${m.lineNum}:${m.linePos} ${m.message}`; if (m.type === 'error') { bad = true; report(s); } else console.warn('[underwater-cave] ' + s); }
    if (bad) return false;
    const depth = { format: engine.formats.depth, depthWriteEnabled: false, depthCompare: 'less' };
    const ms = { count: engine.formats.sampleCount };
    const premul = { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' }, alpha: { srcFactor: 'zero', dstFactor: 'one', operation: 'add' } };
    dev.pushErrorScope('validation');
    let a = null, b = null;
    try {
      [a, b] = await Promise.all([
        dev.createRenderPipelineAsync({ label: 'underwater-cave-water', layout: playout,
          vertex: { module: mod, entryPoint: 'vs_water', buffers: [E.VERTEX_LAYOUT] },
          fragment: { module: mod, entryPoint: 'fs_water', targets: [{ format: engine.formats.color }] },
          primitive: { cullMode: 'back' }, depthStencil: depth, multisample: ms }),
        dev.createRenderPipelineAsync({ label: 'underwater-cave-bubbles', layout: playout,
          vertex: { module: mod, entryPoint: 'vs_bub', buffers: [] },
          fragment: { module: mod, entryPoint: 'fs_bub', targets: [{ format: engine.formats.color, blend: premul }] },
          primitive: { cullMode: 'none' }, depthStencil: depth, multisample: ms }),
      ]);
    } catch (e) { report('pipeline ' + (e.message || e)); }
    const err = await dev.popErrorScope();
    if (err) { report('pipeline ' + err.message); return false; }
    if (!a || disposed) return false;
    pWater = a; pBub = b;
    scene.changed();
    return true;
  })();

  const prevTrans = scene.onTransparent;
  const onTransparent = (ctx) => {
    if (prevTrans) prevTrans(ctx);
    if (disposed || !pWater) return;
    const p = ctx.pass;
    p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, bg1); p.setBindGroup(2, ctx.bindGroups.trans);
    const g = engine.upload(blk.water);
    p.setPipeline(pWater);
    p.setVertexBuffer(0, g.vb); p.setIndexBuffer(g.ib, 'uint32'); p.drawIndexed(g.count);
    if (pBub && bubbles.length) { p.setPipeline(pBub); p.draw(6, bubbles.length); }
  };
  scene.onTransparent = onTransparent;

  // ── bubbles (tap): rise with a wobble, collect under the roof, spread and slowly vanish ──
  const rng = E.makeNoise(seed + 5), rnd = () => rng.rand();
  const bubbles = [];
  const emit = (p, n, spread) => {
    for (let i = 0; i < n; i++) {
      if (bubbles.length >= MAX_BUB) bubbles.shift();
      bubbles.push({ p: [p[0] + (rnd() - 0.5) * spread, p[1] + rnd() * spread * 0.4, p[2] + (rnd() - 0.5) * spread], r: 0.004 + 0.014 * rnd() ** 2, ph: rnd() * 6.28, stuck: -1, life: 0 });
    }
  };
  const stepBubbles = (dt) => {
    for (let i = bubbles.length - 1; i >= 0; i--) {
      const b = bubbles[i];
      b.life += dt;
      const roof = base + shape.cave(b.p[0], b.p[2]).c;
      const shaftTop = base + D.level;
      if (b.stuck < 0) {
        const vy = 0.16 + b.r * 9;
        b.p[1] += vy * dt;
        b.p[0] += Math.sin(b.life * 9 + b.ph) * 0.03 * dt;
        b.p[2] += Math.cos(b.life * 8 + b.ph) * 0.03 * dt;
        const ceilAt = Math.hypot(b.p[0] - SHAFT.x, b.p[2] - SHAFT.z) < SHAFT.rb ? shaftTop : roof;
        if (b.p[1] > ceilAt - b.r * 0.6) { b.p[1] = ceilAt - b.r * 0.6; b.stuck = b.life; if (ceilAt === shaftTop) b.stuck = -2; }
      } else {
        // creep up-slope under the roof, flatten and fade
        const e = 0.01, gx = shape.cave(b.p[0] + e, b.p[2]).c - shape.cave(b.p[0] - e, b.p[2]).c, gz = shape.cave(b.p[0], b.p[2] + e).c - shape.cave(b.p[0], b.p[2] - e).c;
        b.p[0] += gx * 1.2 * dt; b.p[2] += gz * 1.2 * dt;
        b.p[1] = base + shape.cave(b.p[0], b.p[2]).c - b.r * 0.6;
        if (b.life - b.stuck > 9) b.r *= Math.exp(-dt * 1.5);
      }
      if (b.stuck === -2 || b.r < 0.002 || b.life > 18) bubbles.splice(i, 1);
    }
  };
  // silt cloud (tap on the floor)
  let silt = null;
  const writeLife = () => {
    Ub[37] = bubbles.length;
    for (let i = 0; i < MAX_BUB; i++) {
      const b = bubbles[i];
      if (b) Ub.set([b.p[0], b.p[1], b.p[2], b.r], 44 + i * 4); else Ub.set([0, 0, 0, 0], 44 + i * 4);
    }
    if (silt) Ub.set([silt.p[0], silt.p[1], silt.p[2], silt.age], 28); else Ub[31] = -1;
    write();
  };

  // ── per-frame ──
  let lastT = null;
  const update = (t, dt) => {
    if (disposed || t === lastT) return;
    if (dt == null) dt = lastT == null ? 1 / 60 : t - lastT;
    lastT = t;
    const h = Math.min(Math.max(dt, 0), 0.1);
    stepBubbles(h);
    if (silt) { silt.age += h; if (silt.age > 26) silt = null; }
    placeFish(t);
    writeLife();
  };
  const prevUpdate = scene.update;
  if (opts.autoUpdate !== false) scene.update = (t, dt) => { if (prevUpdate) prevUpdate(t, dt); update(t, dt); };

  // ── pointer: a tap in the water releases a burst of bubbles; a tap on the silt floor also stirs up a cloud ──
  const burst = (x, y, z) => { emit([x, y, z], 26, 0.05); scene.changed(); };
  const stir = (x, y, z) => { silt = { p: [x, y, z], age: 0 }; scene.changed(); };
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
    const [lo, hi] = X && X.pickBox ? X.pickBox : [[-D.slab.width / 2, base, -D.slab.depth / 2], [D.slab.width / 2, base + D.top, D.slab.depth / 2]];
    let t0 = 0, t1 = 1e9;
    for (let c = 0; c < 3; c++) {
      const inv = 1 / (Math.abs(d[c]) < 1e-9 ? 1e-9 : d[c]);
      let ta = (lo[c] - o[c]) * inv, tb = (hi[c] - o[c]) * inv;
      if (ta > tb) [ta, tb] = [tb, ta];
      t0 = Math.max(t0, ta); t1 = Math.min(t1, tb);
    }
    if (t0 >= t1) return false;
    // march: the ray must enter the water (an open face or the shaft), then stops at the first rock it meets
    let inWater = false, hit = null, kind = null, last = null;
    for (let s = t0 + 1e-4; s <= t1; s += 0.008) {
      const p = V.add(o, V.scale(d, s));
      if (X ? !X.pickInside(p[0], p[2]) : rrSdf(p[0], p[2], D.slab.width / 2, D.slab.depth / 2, D.slab.radius) > 0) continue;
      const cv = shape.cave(p[0], p[2]), y = p[1] - base;
      const inShaft = Math.hypot(p[0] - SHAFT.x, p[2] - SHAFT.z) < SHAFT.rb * 0.95 && y < D.level && y > cv.c;
      const water = (y > cv.f && y < cv.c) || inShaft;
      if (water) { inWater = true; last = p; continue; }
      if (inWater) { hit = last; kind = y <= cv.f + 0.002 ? 'floor' : 'rock'; break; }
      if (y < D.level + 0.002 && Math.hypot(p[0] - SHAFT.x, p[2] - SHAFT.z) < SHAFT.rb) continue;
      if (!inWater && y < cv.f) break;   // hit the solid cut face first
    }
    if (!inWater) return false;
    const at = hit || last;
    burst(at[0], at[1] + 0.01, at[2]);
    if (kind === 'floor') stir(at[0], at[1], at[2]);
    vp.invalidate?.();
    return !!opts.capturePointer;
  };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    for (const it of items) scene.remove(it);
    for (const l of lights) if (l) scene.removeLight(l);
    if (scene.onTransparent === onTransparent) scene.onTransparent = prevTrans || null;
    if (opts.autoUpdate !== false && scene.update) scene.update = prevUpdate || null;
    ubuf.destroy();
    // vertex / index buffers of every mesh this scene uploaded (the engine caches them per mesh in a WeakMap)
    const cache = engine._meshes;
    const seen = new Set();
    for (const m of [blk.water, ...items.map((it) => it.mesh)]) {
      if (seen.has(m)) continue; seen.add(m);
      const g = cache && cache.get && cache.get(m);
      if (g) { g.vb.destroy(); g.ib.destroy(); cache.delete(m); }
    }
    scene.changed();
  };

  // vertex count (unique meshes, the fish mesh counted once per fish)
  const verts = items.reduce((s, it) => s + it.mesh.positions.length / 3, 0) + blk.water.positions.length / 3;
  const stats = { vertices: verts, triangles: items.reduce((s, it) => s + it.mesh.indices.length / 3, 0) + blk.water.indices.length / 3, ...decor.count, lights: lights.length };

  if (X) stats.water = blk.water.positions.length / 3;
  return { update, onPointer, burst, stir, dispose, items, lights, ready, dims: D, stats, shape };
}

/** Internals for offline checks (no GPU needed). */
export const _underwaterCaveInternal = { makeShape, buildBlock, buildShaft, buildDecor, buildRoofBubbles, buildGuideLine, buildFish, dripstone, columnMesh, COMMON_WGSL, WATER_WGSL, CHAMBER, SHAFT, TUNNELS, POCKETS,
  // generic helpers (reused by scenes/underwater-cave-wide.js)
  MAX_BUB, cl, sm, mix3, smin, rawMesh, orient, orientByNormals, merge, axisMatrix, facet, surface, rrSdf };
