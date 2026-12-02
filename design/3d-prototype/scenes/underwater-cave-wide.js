// Civilight 3D prototype — "수중동굴" WIDE: the full-screen environment of the flooded-cave world (home background).
// The block (scenes/underwater-cave.js) is a card; this is the same world seen from INSIDE: the camera floats in a big
// flooded chamber and looks toward the cenote, a wide collapsed sinkhole in the roof. The sun falls down it as a
// shadow-mapped volumetric beam (it has the true shape of the opening and of the roots hanging into it) onto the
// debris cone of fallen blocks and sunken branches. Pale limestone walls and roof recede into darkness; submerged
// stalactites, stalagmites, columns, soda straws and flowstone; a halocline shimmer; air pockets in roof domes that
// read as quicksilver mirrors from below; silver bubbles caught under the roof; the diver's guide line with line arrows
// running off into a side passage; small blind cave fish; passages vanishing into black. No cube, no cut faces.
//
// Rendered into a SQUARE viewport: the cover (phone) screen shows only the centred 390/844 strip, so the beam, the bright
// opening and the debris cone sit in the middle column; the sides carry columns, pockets and passages. The top band is
// the dark roof with stalactite silhouettes (title bar), the bottom band the silt floor (nav bar).
//
// Geometry: two heightfields over a 11 × 10.5 area — the cave floor f(x, z) (faces up) and the roof c(x, z) (faces
// down). Where the cave closes they meet at a junction height, so the walls are the steep flanks of both fields; closed
// rock away from any opening is dropped. The roof has a ragged hole for the sinkhole, joined by a tube to a ground ring.
// Water: one full-screen volume pass in scene.onTransparent (the camera is in the water): Beer-Lambert to the opaque
// depth, cave darkness away from the beam, caustics where the sun lands, the ray-marched beam, the halocline sheet, the
// silt cloud, and the underside of the water surface in the shaft and of the air pockets (analytic planes).
//
//   import { createUnderwaterCaveWide, UNDERWATER_CAVE_WIDE_CAMERA } from './scenes/underwater-cave-wide.js';
//   const cave = createUnderwaterCaveWide(engine, scene, {});
//   const cam = new E.OrbitCamera({ ...cave.camera, mode: 'tilt', tiltDeg: 2 });
//   stage.addEventListener('pointerdown', (e) => cave.onPointer(e, vp), { capture: true });   // tap: bubbles + silt
//   cave.dispose();

import * as E from '../engine.js';
import { UNDERWATER_CAVE_PALETTE, UNDERWATER_CAVE_ENV, _underwaterCaveInternal as UC } from './underwater-cave.js';

const V = E.vec3, M4 = E.mat4;
const { dripstone, columnMesh, buildFish, COMMON_WGSL, WATER_WGSL, MAX_BUB, cl, sm, mix3, smin, rawMesh, orient, orientByNormals, merge, axisMatrix, facet } = UC;

// ───────────────────────────── layout (world units, same scale as the block) ─────────────────────────────
export const UNDERWATER_CAVE_WIDE_DIMS = {
  x0: -5.6, x1: 5.6, z0: -5.7, z1: 4.8,   // area of the floor / roof fields
  cell: 0.024,                             // grid cell (opts.detail scales the density)
  level: 2.4,                              // water surface inside the sinkhole shaft
  ground: 2.95,                            // ground above the cave
  halocline: 0.3,                          // fresh / salt water boundary
};
const DW = UNDERWATER_CAVE_WIDE_DIMS;
// the chamber: an ellipse in plan; the sinkhole opens in its roof
const CH = { x: 0.0, z: -0.35, rx: 3.0, rz: 3.35, floor: 0.0, ceil: 1.38 };
const SH = { x: 0.0, z: -1.05, rb: 0.66, rt: 0.9 };
// passages leaving the chamber (plan polylines, half width, floor and roof heights)
const PASSAGES = [
  { pts: [[-1.9, -1.9], [-2.7, -2.45], [-3.5, -2.25], [-4.3, -2.8], [-5.4, -2.6]], w: 0.48, floor: 0.12, ceil: 1.02 },   // guide line
  { pts: [[2.1, -0.5], [2.9, -0.95], [3.7, -0.7], [4.5, -1.35], [5.4, -1.15]], w: 0.44, floor: 0.14, ceil: 0.98 },
  { pts: [[0.85, -3.0], [1.05, -3.8], [0.65, -4.6], [0.9, -5.6]], w: 0.52, floor: 0.1, ceil: 1.08 },
  { pts: [[-0.3, 2.6], [-0.9, 3.4], [-0.7, 4.7]], w: 0.7, floor: 0.04, ceil: 1.15 },                                       // behind the camera
  { pts: [[-2.4, 1.0], [-3.3, 1.45], [-4.2, 1.1], [-5.4, 1.5]], w: 0.38, floor: 0.16, ceil: 0.82 },
];
// air pockets trapped in roof domes: centre, radius, dome rise, air depth below the dome top
const POCKETS = [{ x: -1.55, z: 0.35, r: 0.42, h: 0.22, d: 0.07 }, { x: 1.5, z: -1.45, r: 0.36, h: 0.2, d: 0.05 }, { x: -1.05, z: -2.45, r: 0.3, h: 0.16, d: 0.05 }];
// the debris cone (centre between the shaft axis and where the beam lands)
const CONE = { x: -0.1, z: -0.75, h: 0.44, r2: 0.7 };

/** Recommended camera (OrbitCamera options): inside the chamber, a little above the floor, looking up toward the shaft. */
const CAM_EYE = [0.1, 0.42, 2.6], CAM_TARGET = [0.0, 1.06, -1.0];
export const UNDERWATER_CAVE_WIDE_CAMERA = (() => {
  const d = V.sub(CAM_EYE, CAM_TARGET), L = V.len(d);
  return { target: CAM_TARGET, yaw: Math.atan2(d[0], d[2]), pitch: Math.asin(d[1] / L), distance: L, fov: 58, near: 0.02, far: 40,
    minPitch: -0.45, maxPitch: 0.3, minDistance: L, maxDistance: L };
})();
const camEye = (c) => [c.target[0] + c.distance * Math.cos(c.pitch) * Math.sin(c.yaw), c.target[1] + c.distance * Math.sin(c.pitch), c.target[2] + c.distance * Math.cos(c.pitch) * Math.cos(c.yaw)];

export const UNDERWATER_CAVE_WIDE_ENV = {
  ...UNDERWATER_CAVE_ENV,
  skyTop: '#62808A', skyHorizon: '#8AA2A4', ground: '#56625F',
  sunDir: [0.12, 0.93, -0.35], sunIntensity: 3.8, ambient: 1.0, softbox: 0.6, softboxDir: [0.0, 0.8, -0.6], fog: 0,
};

// ───────────────────────────── cave shape ─────────────────────────────
function makeWideShape(seed) {
  const n = E.makeNoise(seed);
  const tun = PASSAGES.map((T) => {
    const path = E.catmullRom(T.pts.map(([x, z]) => [x, 0, z]), (T.pts.length - 1) * 14);
    let a = [1e9, 1e9], b = [-1e9, -1e9];
    for (const p of path) { a = [Math.min(a[0], p[0]), Math.min(a[1], p[2])]; b = [Math.max(b[0], p[0]), Math.max(b[1], p[2])]; }
    const m = T.w * 1.4 + 1.2;
    return { ...T, path, box: [a[0] - m, a[1] - m, b[0] + m, b[1] + m] };
  });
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
    const dx = (x - CH.x) / CH.rx, dz = (z - CH.z) / CH.rz;
    return (Math.hypot(dx, dz) - 1) * Math.min(CH.rx, CH.rz);
  };
  // ragged hole of the collapsed roof, and the rim at the ground
  const holeB = (a) => SH.rb * (1 + 0.16 * n.fbm2(Math.cos(a) * 1.5 + 4, Math.sin(a) * 1.5 + 4, { octaves: 4 }) + 0.05 * Math.sin(a * 3 + 1));
  const holeT = (a) => SH.rt * (1 + 0.14 * n.fbm2(Math.cos(a) * 1.3 + 9, Math.sin(a) * 1.3 - 2, { octaves: 3 }));

  /** Floor, roof, openness (k) and signed distance (sd < 0 = open) at (x, z). */
  function cave(x, z) {
    const wob = 0.16 * n.fbm2(x * 0.9 + 5, z * 0.9 - 3, { octaves: 3 }) + 0.03 * n.fbm2(x * 3.5, z * 3.5, { octaves: 2 });
    const dc = chamberSd(x, z) + wob;
    let dt = 1e9, ti = 0, tu = 0;
    for (let i = 0; i < tun.length; i++) {
      const T = tun[i], bx = T.box;
      if (x < bx[0] || z < bx[1] || x > bx[2] || z > bx[3]) continue;
      const [d, u] = segDist(T.path, x, z);
      const w = T.w * (1 + 0.25 * n.fbm2(u * 7 + i * 9, 3.3, { octaves: 2 }));
      const s = d - w + wob * 0.5;
      if (s < dt) { dt = s; ti = i; tu = u; }
    }
    let sd = dt < 1e8 ? smin(dc, dt, 0.5) : dc;
    const edge = Math.min(x - DW.x0, DW.x1 - x, z - DW.z0, DW.z1 - z);
    sd = Math.max(sd, 1.0 - edge);   // everything closes before the edge of the fields
    const wc = dt < 1e8 ? sm(-0.3, 0.3, dt - dc) : 1;
    const T = tun[ti];
    const dS = Math.hypot(x - SH.x, z - SH.z), dK = Math.hypot(x - CONE.x, z - CONE.z);
    // silt floor: low swells, faint ripple marks, the debris cone of the collapse
    const ripple = 0.004 * Math.sin((x * 0.8 + z * 0.6) * 38 + 4 * n.value2(x * 2, z * 2));
    const Fc = CH.floor + 0.05 * n.fbm2(x * 0.9 + 2, z * 0.9, { octaves: 3 }) + ripple
      + CONE.h * Math.exp(-(dK * dK) / CONE.r2) * (1 + 0.25 * n.fbm2(x * 3, z * 3, { octaves: 2 }));
    const Ft = T.floor + (tu - 0.5) * 0.08 + 0.05 * n.fbm2(x * 2 + 1, z * 2, { octaves: 3 }) + ripple;
    const F = Ft + (Fc - Ft) * wc;
    // roof: a vault rising into the sinkhole, dissolution scallops, domes that trap air
    const scal = 0.02 * (Math.abs(n.simplex2(x * 9 + 1, z * 9)) - 0.35) + 0.01 * (Math.abs(n.simplex2(x * 22, z * 22 + 7)) - 0.35);
    const Cc = CH.ceil + 0.32 * Math.exp(-(dS * dS) / 1.3) + 0.13 * n.fbm2(x * 1.1 + 11, z * 1.1 - 2, { octaves: 4 });
    const Ct = T.ceil + 0.08 * n.fbm2(x * 2 + 7, z * 2, { octaves: 3 });
    let C = Ct + (Cc - Ct) * wc;
    for (const P of POCKETS) C += P.h * Math.exp(-((x - P.x) ** 2 + (z - P.z) ** 2) / (P.r * P.r));
    const Ym = F + (C - F) * 0.3 + 0.06 * n.fbm2(x * 2.5 + 3, z * 2.5, { octaves: 2 });
    const R = 0.32 + 0.42 * wc;
    const k = cl(-sd / R);
    const pf = 1 - Math.pow(1 - k, 3.2), pc = 1 - Math.pow(1 - k, 3);
    return { f: Ym + (F - Ym) * pf, c: Ym + (C - Ym) * pc + scal * sm(0.15, 0.6, k), k, sd, wc };
  }
  const top = (x, z) => {
    const dS = Math.hypot(x - SH.x, z - SH.z);
    return DW.ground + 0.04 * n.fbm2(x * 1.6, z * 1.6 + 7, { octaves: 3 }) + 0.012 * n.fbm2(x * 7, z * 7 + 1, { octaves: 2 })
      - 0.06 * Math.exp(-Math.max(0, dS - SH.rt) / 0.12);
  };
  const pockets = POCKETS.map((P) => ({ ...P, level: cave(P.x, P.z).c - P.d }));
  // shaft radius at height y (u = 0 at the roof hole .. 1 at the ground): an undercut bell with a ragged wall
  const shaftR = (a, u) => {
    const rb = holeB(a), rt = holeT(a);
    return rb + (rt - rb) * u + 0.1 * Math.sin(Math.PI * Math.min(1, u * 1.2)) * (1 + 0.6 * n.fbm2(Math.cos(a) * 2 + u * 3, Math.sin(a) * 2, { octaves: 2 }))
      + 0.025 * n.simplex2(a * 4, u * 9);
  };
  return { cave, top, holeB, holeT, pockets, shaftR, noise: n };
}

// ───────────────────────────── floor / roof fields ─────────────────────────────
function buildGrid(cell) {
  const nx = Math.round((DW.x1 - DW.x0) / cell), nz = Math.round((DW.z1 - DW.z0) / cell);
  const dx = (DW.x1 - DW.x0) / nx, dz = (DW.z1 - DW.z0) / nz, W = nx + 1;
  const gx = new Float32Array(W * (nz + 1)), gz = new Float32Array(W * (nz + 1));
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) { gx[j * W + i] = DW.x0 + i * dx; gz[j * W + i] = DW.z0 + j * dz; }
  const I = new Uint32Array(nx * nz * 6);
  let t = 0;
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const q = j * W + i;
    if ((i + j) & 1) { I[t++] = q; I[t++] = q + 1; I[t++] = q + W + 1; I[t++] = q; I[t++] = q + W + 1; I[t++] = q + W; }
    else { I[t++] = q; I[t++] = q + 1; I[t++] = q + W; I[t++] = q + 1; I[t++] = q + W + 1; I[t++] = q + W; }
  }
  return { gx, gz, I, dx, nx, nz, W };
}

/**
 * Heightfield over the grid, keeping only triangles near the open cave (keep[k]); compacted. hole: {x, z, R(a), H(x, z)}
 * cuts a clean ragged hole (vertices in a thin band are pulled onto the rim, deeper ones are dropped).
 */
function fieldSurface(G, ys, keep, colorFn, facing, hole) {
  const nv = G.gx.length;
  const X = new Float32Array(nv), Y = new Float32Array(nv), Z = new Float32Array(nv), dead = new Uint8Array(nv);
  for (let k = 0; k < nv; k++) {
    let x = G.gx[k], z = G.gz[k], y = ys[k];
    if (hole) {
      const ddx = x - hole.x, ddz = z - hole.z, r = Math.hypot(ddx, ddz), a = Math.atan2(ddz, ddx), R = hole.R(a);
      if (r < R) {
        if (r > R - G.dx * 2.2) { x = hole.x + Math.cos(a) * R; z = hole.z + Math.sin(a) * R; y = hole.H(x, z); }
        else dead[k] = 1;
      }
    }
    X[k] = x; Y[k] = y; Z[k] = z;
  }
  const remap = new Int32Array(nv).fill(-1), tris = [];
  let nk = 0;
  for (let t = 0; t < G.I.length; t += 3) {
    const a = G.I[t], b = G.I[t + 1], c = G.I[t + 2];
    if (dead[a] || dead[b] || dead[c]) continue;
    if (!keep[a] && !keep[b] && !keep[c]) continue;
    for (const v of [a, b, c]) { if (remap[v] < 0) remap[v] = nk++; tris.push(remap[v]); }
  }
  const P = new Float32Array(nk * 3), Uv = new Float32Array(nk * 2), src = new Uint32Array(nk);
  for (let k = 0; k < nv; k++) {
    const r = remap[k]; if (r < 0) continue;
    P[r * 3] = X[k]; P[r * 3 + 1] = Y[k]; P[r * 3 + 2] = Z[k]; Uv[r * 2] = X[k] * 0.2; Uv[r * 2 + 1] = Z[k] * 0.2; src[r] = k;
  }
  const I = new Uint32Array(tris);
  orient(P, I, () => [0, facing, 0]);
  const m = rawMesh(P, new Float32Array(nk * 3), Uv, new Float32Array(nk * 3), I);
  E.computeNormals(m);
  const Nn = m.normals;
  for (let k = 0; k < nk; k++) {
    if (Nn[k * 3 + 1] * facing < 0) { Nn[k * 3] *= -1; Nn[k * 3 + 1] *= -1; Nn[k * 3 + 2] *= -1; }
    if (Nn[k * 3] === 0 && Nn[k * 3 + 1] === 0 && Nn[k * 3 + 2] === 0) Nn[k * 3 + 1] = facing;
    const c = colorFn(P[k * 3], P[k * 3 + 1], P[k * 3 + 2], [Nn[k * 3], Nn[k * 3 + 1], Nn[k * 3 + 2]], src[k]);
    m.colors[k * 3] = c[0]; m.colors[k * 3 + 1] = c[1]; m.colors[k * 3 + 2] = c[2];
  }
  return m;
}

function buildFields(shape, pal, cell) {
  const G = buildGrid(cell), nz = shape.noise, nv = G.gx.length;
  const F = new Float32Array(nv), Cc = new Float32Array(nv), K = new Float32Array(nv), keep = new Uint8Array(nv);
  for (let k = 0; k < nv; k++) {
    const r = shape.cave(G.gx[k], G.gz[k]); F[k] = r.f; Cc[k] = r.c; K[k] = r.k; keep[k] = r.sd < 0.7 ? 1 : 0;
  }
  const col = (k) => E.color(pal[k]);
  const rockC = col('rock'), rockD = col('rockDark'), flowC = col('flow'), ochre = col('flowOchre'), stain = col('stain');
  const siltC = col('silt'), siltD = col('siltDark');
  const spot = shape.beamSpot;
  // light reaching the rock (baked): near the sinkhole and where the beam lands brighter, deep passages darker
  const reach = (x, y, z) => {
    const dS = Math.hypot(x - SH.x, z - SH.z), dB = Math.hypot(x - spot[0], z - spot[2]);
    return 0.72 + 0.34 * Math.max(Math.exp(-dS * dS / 1.6), Math.exp(-dB * dB / 1.1));
  };
  const wallTone = (x, y, z) => {
    // limestone with vertical calcite streaks (flowstone), ochre iron bands low on the walls, dark stains in hollows
    const streak = nz.fbm3(x * 9, y * 1.6, z * 9, { octaves: 3 });
    let c = mix3(rockC, flowC, sm(-0.15, 0.45, streak) * 0.75);
    c = mix3(c, ochre, sm(0.2, 0.7, nz.fbm3(x * 4 + 4, y * 9, z * 4, { octaves: 2 })) * 0.5 * sm(1.0, 0.2, y));
    c = mix3(c, stain, sm(0.25, 0.8, nz.fbm3(x * 2.2 - 3, y * 2.5, z * 2.2 + 8, { octaves: 3 })) * 0.5);
    const spec = 1 + 0.1 * nz.value2(x * 41 + y * 27, z * 41 - y * 13);
    return c.map((v) => v * spec);
  };
  const floorCol = (x, y, z, nrm, k) => {
    const steep = cl((0.9 - nrm[1]) / 0.35);
    let s = mix3(siltC, siltD, sm(-0.2, 0.6, nz.fbm2(x * 1.6 + 7, z * 1.6, { octaves: 3 })) * 0.55);
    s = mix3(s, rockD, cl(nz.value2(x * 34, z * 34) - 0.55) * 0.5);   // pebbles poking through
    const c = mix3(s, wallTone(x, y, z), steep);
    return c.map((v) => v * reach(x, y, z) * (0.88 + 0.12 * nrm[1]) * (K[k] < 0.01 ? 0.6 : 1));
  };
  const ceilCol = (x, y, z) => wallTone(x, y, z).map((v) => v * reach(x, y, z) * 0.92);
  const holeB = { x: SH.x, z: SH.z, R: shape.holeB, H: (x, z) => shape.cave(x, z).c };
  const floor = fieldSurface(G, F, keep, floorCol, 1, null);
  const ceil = fieldSurface(G, Cc, keep, ceilCol, -1, holeB);
  return { floor, ceil, G };
}

/** The sinkhole: a ragged tube from the roof hole up to the ground, the ground ring around it, roots hanging in. */
function buildShaft(shape, pal, seed) {
  const nz = shape.noise, rng = E.makeNoise(seed + 71), rnd = () => rng.rand();
  const SEG = 128, ROWS = 40;
  const rockC = E.color(pal.rock), stain = E.color(pal.stain), moss = E.color(pal.moss), flow = E.color(pal.flow);
  const P = [], N = [], U = [], C = [], I = [];
  const yb = [], yt = [];
  for (let s = 0; s <= SEG; s++) {
    const a = (s / SEG) * 6.2831853, rb = shape.holeB(a), rt = shape.holeT(a);
    yb.push(shape.cave(SH.x + Math.cos(a) * rb, SH.z + Math.sin(a) * rb).c);
    yt.push(shape.top(SH.x + Math.cos(a) * rt, SH.z + Math.sin(a) * rt));
  }
  for (let j = 0; j <= ROWS; j++) {
    const u = j / ROWS;
    for (let s = 0; s <= SEG; s++) {
      const a = (s / SEG) * 6.2831853, y0 = yb[s] - 0.006, y1 = yt[s] + 0.004, y = y0 + (y1 - y0) * u;
      const rr = shape.shaftR(a, u);
      const p = [SH.x + Math.cos(a) * rr, y, SH.z + Math.sin(a) * rr];
      P.push(...p); N.push(-Math.cos(a), 0, -Math.sin(a)); U.push(s / SEG, u);
      let c = mix3(rockC, flow, sm(-0.1, 0.5, nz.fbm3(p[0] * 10, y * 2, p[2] * 10, { octaves: 3 })) * 0.6);
      c = mix3(c, stain, sm(0.2, 0.8, nz.fbm3(p[0] * 4, y * 5, p[2] * 4, { octaves: 2 })) * 0.45);
      c = mix3(c, moss, Math.exp(-Math.abs(y - DW.level) / 0.08) * 0.75 + sm(DW.level, DW.ground, y) * 0.55);
      C.push(...c);
    }
  }
  for (let j = 0; j < ROWS; j++) for (let s = 0; s < SEG; s++) {
    const q = j * (SEG + 1) + s; I.push(q, q + 1, q + SEG + 2, q, q + SEG + 2, q + SEG + 1);
  }
  const tube = rawMesh(P, N, U, C, I);
  E.computeNormals(tube);
  const Nn = tube.normals;
  for (let k = 0; k < Nn.length; k += 3) {
    const dx = SH.x - P[k], dz = SH.z - P[k + 2];
    if (Nn[k] * dx + Nn[k + 2] * dz < 0) { Nn[k] *= -1; Nn[k + 1] *= -1; Nn[k + 2] *= -1; }
  }
  orientByNormals(tube);

  // ground ring (karst pavement, leaf litter, moss on the damp rim)
  const topC = E.color(pal.top), litC = E.color(pal.litter);
  const GS = 96, GR = 18, RO = 3.4, GP = [], GN = [], GU = [], GC = [], GI = [];
  for (let r = 0; r <= GR; r++) for (let s = 0; s <= GS; s++) {
    const a = (s / GS) * 6.2831853, rt = shape.holeT(a), rr = rt + (RO - rt) * Math.pow(r / GR, 1.6);
    const x = SH.x + Math.cos(a) * rr, z = SH.z + Math.sin(a) * rr, y = shape.top(x, z);
    GP.push(x, y, z); GN.push(0, 1, 0); GU.push(s / GS, r / GR);
    const hollow = sm(-0.05, 0.45, nz.fbm2(x * 2 + 2, z * 2, { octaves: 4 }));
    let c = mix3(topC, litC, hollow * 0.7);
    c = mix3(c, moss, Math.exp(-(rr - rt) / 0.25) * 0.6);
    GC.push(...c);
  }
  for (let r = 0; r < GR; r++) for (let s = 0; s < GS; s++) {
    const q = r * (GS + 1) + s; GI.push(q, q + 1, q + GS + 2, q, q + GS + 2, q + GS + 1);
  }
  const ground = rawMesh(GP, GN, GU, GC, GI);
  E.computeNormals(ground);
  for (let k = 0; k < ground.normals.length; k += 3) if (ground.normals[k + 1] < 0) { ground.normals[k] *= -1; ground.normals[k + 1] *= -1; ground.normals[k + 2] *= -1; }
  orientByNormals(ground);

  // roots: tapered strands from the rim, down the shaft wall, then hanging free through the water into the chamber vault
  const rootC = E.color(pal.root), roots = [];
  for (let i = 0; i < 22; i++) {
    const a = rnd() * 6.283, r0 = shape.holeT(a) * 0.97;
    const x0 = SH.x + Math.cos(a) * r0, z0 = SH.z + Math.sin(a) * r0, y0 = shape.top(x0, z0) + 0.01;
    const long = i < 9;
    const yEnd = long ? 1.45 + rnd() * 0.55 : 2.05 + rnd() * 0.45;
    const reach = (long ? 0.18 + rnd() * 0.3 : 0.05 + rnd() * 0.12);
    const pts = [];
    for (let k = 0; k <= 8; k++) {
      const u = k / 8, inward = 0.04 * Math.sin(u * 2.2) + reach * u * u;
      pts.push([x0 - Math.cos(a) * inward + 0.03 * Math.sin(u * 7 + i), y0 + (yEnd - y0) * u, z0 - Math.sin(a) * inward + 0.03 * Math.cos(u * 6 + i)]);
    }
    const w = (long ? 0.009 : 0.005) + rnd() * 0.006;
    const m = E.loft(pts, { radius: (u) => w * (1 - 0.82 * u), radialSegments: 7, segments: 30 });
    E.paintMesh(m, rootC.map((v) => v * (0.8 + 0.4 * rnd())));
    roots.push(m);
    // a few rootlets branching off the long ones
    if (long) for (let b = 0; b < 3; b++) {
      const at = 0.45 + rnd() * 0.45, base = pts[Math.round(at * 8)], dir = rnd() * 6.283, L = 0.12 + rnd() * 0.25;
      const q = [base, [base[0] + Math.cos(dir) * 0.04, base[1] - L * 0.5, base[2] + Math.sin(dir) * 0.04], [base[0] + Math.cos(dir) * 0.05, base[1] - L, base[2] + Math.sin(dir) * 0.05]];
      const mm = E.loft(q, { radius: (u) => w * 0.4 * (1 - 0.8 * u), radialSegments: 5, segments: 12 });
      E.paintMesh(mm, rootC.map((v) => v * 0.9));
      roots.push(mm);
    }
  }
  return { tube, ground, roots: merge(roots) };
}

// ───────────────────────────── speleothems, blocks, branches, draperies ─────────────────────────────
function buildDecor(shape, pal, seed, eye) {
  const nz = shape.noise, rng = E.makeNoise(seed + 13), rnd = () => rng.rand();
  const flow = E.color(pal.flow), ochre = E.color(pal.flowOchre), rock = E.color(pal.rock), stain = E.color(pal.stain);
  const dripCol = (tint) => (p, u) => {
    const band = sm(0.55, 0.95, nz.fbm3(p[0] * 30 + tint * 7, p[1] * 70, p[2] * 30, { octaves: 2 }) * 0.5 + 0.5);
    let c = mix3(flow, ochre, band * 0.35 * (1 - u * 0.6));
    c = mix3(c, rock, 0.25 * (1 - u) * (0.5 + 0.5 * Math.sin(tint * 3)));
    return c.map((v) => v * (0.9 + 0.18 * u));
  };
  const out = [], placed = [];
  const free = (x, z, d) => placed.every(([px, pz]) => Math.hypot(px - x, pz - z) > d);
  const spot = shape.beamSpot;
  const rx = () => DW.x0 + 1 + rnd() * (DW.x1 - DW.x0 - 2), rz = () => DW.z0 + 1 + rnd() * (DW.z1 - DW.z0 - 2);
  const dEye = (x, z) => Math.hypot(x - eye[0], z - eye[2]);
  // the line of sight from the camera to the debris cone stays clear of anything standing on the floor
  const corridor = (x, z) => {
    const ax = eye[0], az = eye[2], vx = spot[0] - ax, vz = spot[2] - az, L2 = vx * vx + vz * vz;
    const s = cl(((x - ax) * vx + (z - az) * vz) / L2);
    return Math.hypot(x - ax - vx * s, z - az - vz * s);
  };
  const okSpot = (x, z) => Math.hypot(x - SH.x, z - SH.z) > SH.rb * 1.25 + 0.08 && shape.pockets.every((P) => Math.hypot(x - P.x, z - P.z) > P.r * 1.3) && dEye(x, z) > 0.5;
  // stalactites: many, varied; a crowd around the sinkhole rim (silhouettes against the beam), larger where the roof is high
  let tries = 0, made = 0;
  const pairs = [];
  const NST = 210;
  while (made < NST && tries < 30000) {
    tries++;
    let x, z;
    if (made < 48) { const a = rnd() * 6.283, d = SH.rb * 1.3 + 0.08 + Math.pow(rnd(), 1.5) * 1.0; x = SH.x + Math.cos(a) * d; z = SH.z + Math.sin(a) * d; }
    else { x = rx(); z = rz(); }
    if (!okSpot(x, z)) continue;
    const cv = shape.cave(x, z), gap = cv.c - cv.f;
    if (cv.k < 0.35 || gap < 0.3) continue;
    if (!free(x, z, made < 48 ? 0.09 : 0.1)) continue;
    const big = rnd() < 0.28;
    let len = Math.min(gap * (big ? 0.5 : 0.3), (big ? 0.22 : 0.05) + rnd() * (big ? 0.42 : 0.18));
    // near the camera the tips stay well above the eye (they frame the top band without crossing the view)
    if (dEye(x, z) < 1.8) len = Math.min(len, 0.06 + 0.1 * sm(0.6, 1.8, dEye(x, z)), Math.max(0.04, cv.c - eye[1] - 0.4));
    const rad = (0.014 + len * 0.12) * (0.8 + 0.5 * rnd());
    const m = dripstone(rnd, len, rad, { bend: 0.1, bands: 0.25 + 0.75 * sm(0.4, 0.1, len) }, dripCol(rnd()));
    out.push(E.transformMesh(m, M4.trs([x, cv.c + 0.012, z], [Math.PI, rnd() * 6.28, 0], [1, 1, 1])));
    placed.push([x, z]); made++;
    if (rnd() < 0.3 && gap > 0.4 && corridor(x, z) > 0.45) pairs.push([x + (rnd() - 0.5) * 0.02, z + (rnd() - 0.5) * 0.02, len]);
  }
  const nStal = made;
  // stalagmites: under some stalactites and scattered (not on the debris cone, not in the line of sight)
  const mites = [...pairs];
  tries = 0;
  while (mites.length < 130 && tries < 20000) {
    tries++;
    const x = rx(), z = rz();
    if (!okSpot(x, z)) continue;
    const cv = shape.cave(x, z);
    if (cv.k < 0.45 || cv.c - cv.f < 0.4) continue;
    if (Math.hypot(x - CONE.x, z - CONE.z) < 0.95 || corridor(x, z) < 0.45) continue;
    mites.push([x, z, 0.05 + rnd() * 0.2]);
  }
  const candle = (taper) => (u) => (1 - taper * u) * Math.pow(Math.max(0, 1 - Math.pow(u, 4)), 0.5);
  for (const [x, z, l] of mites) {
    const cv = shape.cave(x, z);
    const near = sm(0.5, 1.4, dEye(x, z));   // small close to the camera
    const len = Math.min((cv.c - cv.f) * 0.4, l * (0.6 + 0.5 * rnd()) + 0.03) * (0.35 + 0.65 * near);
    const rad = (0.016 + len * 0.13) * (0.85 + 0.4 * rnd());
    const m = dripstone(rnd, len, rad, { profile: candle(0.35 + 0.3 * rnd()), flare: 0.3, bend: 0.05, tipR: 0.002, bands: 0.12, flute: 0.025, drop: 0, rows: 26 }, dripCol(rnd() + 3));
    out.push(E.transformMesh(m, M4.trs([x, cv.f - 0.01, z], [0, rnd() * 6.28, 0], [1, 1, 1])));
  }
  // columns: two that frame the beam from the sides of the square, more toward the walls
  const colSpots = [[-1.35, -0.75], [1.4, -0.25]];
  tries = 0;
  while (colSpots.length < 11 && tries < 20000) {
    tries++;
    const x = rx(), z = rz();
    if (!okSpot(x, z)) continue;
    const cv = shape.cave(x, z);
    if (cv.k < 0.55 || cv.c - cv.f > 1.3 || cv.c - cv.f < 0.45) continue;
    if (corridor(x, z) < 0.7 || Math.hypot(x - CONE.x, z - CONE.z) < 1.0 || dEye(x, z) < 1.0) continue;
    if (!colSpots.every(([a, b]) => Math.hypot(a - x, b - z) > 0.7)) continue;
    colSpots.push([x, z]);
  }
  for (let i = 0; i < colSpots.length; i++) {
    const [x, z] = colSpots[i], cv = shape.cave(x, z);
    const m = columnMesh(rnd, cv.f, cv.c, (i < 2 ? 0.085 : 0.05) + rnd() * 0.04, dripCol(rnd() + 6));
    out.push(E.transformMesh(m, M4.trs([x, 0, z], [0, rnd() * 6.28, 0], [1, 1, 1])));
    placed.push([x, z]);
  }
  // soda straws: thin tubes in clusters on the roof
  tries = 0; made = 0;
  while (made < 520 && tries < 20000) {
    tries++;
    const cx = rx(), czz = rz();
    if (!okSpot(cx, czz)) continue;
    const c0 = shape.cave(cx, czz);
    if (c0.k < 0.45 || c0.c - c0.f < 0.35) continue;
    const n = 3 + Math.floor(rnd() * 5);
    for (let i = 0; i < n; i++) {
      const x = cx + (rnd() - 0.5) * 0.09, z = czz + (rnd() - 0.5) * 0.09;
      const cv = shape.cave(x, z);
      const len = 0.03 + rnd() * 0.13, r = 0.003 + rnd() * 0.0015;
      const m = dripstone(rnd, len, r, { segs: 6, rows: 5, exp: 0.05, flare: 0.4, flute: 0.02, tipR: r, bend: 0.02 }, () => mix3(flow, [0.9, 0.84, 0.7], 0.4));
      out.push(E.transformMesh(m, M4.trs([x, cv.c + 0.005, z], [Math.PI, 0, 0], [1, 1, 1])));
      made++;
    }
  }
  const speleo = merge(out);

  // fallen blocks (breakdown of the collapse): angular slabs on the debris cone, a few along the walls
  const blocks = [];
  const blockSpots = [];
  for (let i = 0; i < 16; i++) {
    const a = rnd() * 6.283, d = Math.sqrt(rnd()) * 0.85;
    blockSpots.push([CONE.x + Math.cos(a) * d, CONE.z + Math.sin(a) * d * 0.9, 0.08 + rnd() * rnd() * 0.22]);
  }
  blockSpots.push([CONE.x + 0.12, CONE.z - 0.05, 0.27], [CONE.x - 0.35, CONE.z + 0.2, 0.2], [-1.95, 0.9, 0.16], [2.05, 0.4, 0.13], [-0.9, -2.3, 0.12], [1.9, -1.9, 0.14], [0.95, 1.35, 0.09]);
  blockSpots.forEach(([x, z, r], i) => {
    if (dEye(x, z) < 0.6) return;
    const m = E.icosphere({ radius: r, detail: r > 0.12 ? 3 : 2, displace: (v) => 0.18 * nz.simplex3(v[0] * 1.7 + i * 3, v[1] * 1.7, v[2] * 1.7) });
    const P = m.positions;
    const sx = 0.8 + 0.5 * rnd(), sy = 0.45 + 0.25 * rnd();
    for (let k = 0; k < P.length; k += 3) {
      P[k] = Math.max(-r * 0.85, Math.min(r * 0.9, P[k])) * sx;
      P[k + 1] = Math.max(-r * 0.5, Math.min(r * 0.55, P[k + 1])) * sy * 1.6;
      P[k + 2] = Math.max(-r * 0.8, Math.min(r * 0.75, P[k + 2]));
    }
    const fm = facet(m);
    E.paintMesh(fm, (p, n) => {
      // broken limestone: darker, stained faces; silt settled on the tops
      let c = mix3(rock, E.color(pal.rockDark), 0.45);
      c = mix3(c, E.color(pal.siltDark), cl(n[1]) * 0.5);
      return mix3(c, stain, 0.15 + cl(nz.value2(p[0] * 40 + i, p[2] * 40) - 0.3) * 0.5);
    });
    const y = shape.cave(x, z).f + r * 0.15;
    blocks.push(E.transformMesh(fm, M4.trs([x, y, z], [0.3 * (rnd() - 0.5), rnd() * 6.28, 0.3 * (rnd() - 0.5)], [1, 1, 1])));
  });
  // loose stones on the silt (foreground interest), half-buried
  const pebbles = [];
  for (let i = 0, made = 0; i < 400 && made < 70; i++) {
    const x = rx(), z = rz();
    const cv = shape.cave(x, z);
    if (cv.k < 0.5 || dEye(x, z) < 0.45 || dEye(x, z) > 3.6) continue;
    const r = 0.012 + rnd() * rnd() * 0.06;
    const m = facet(E.icosphere({ radius: r, detail: 1, displace: (v) => 0.25 * nz.simplex3(v[0] * 2 + i, v[1] * 2, v[2] * 2) }));
    E.paintMesh(m, (p, n) => mix3(mix3(rock, E.color(pal.silt), cl(n[1]) * 0.5), stain, 0.15 + 0.3 * cl(-n[1])).map((v) => v * (0.85 + 0.3 * rnd())));
    blocks.push(E.transformMesh(m, M4.trs([x, cv.f + r * 0.15, z], [rnd(), rnd() * 6, rnd()], [1.2, 0.6, 1])));
    made++;
  }
  // sunken tree that fell down the sinkhole: a trunk across the cone with a few branches, and loose sticks
  const wood = E.color(pal.wood), branches = [];
  const log = (pts, r0, tip = 0.6) => {
    const m = E.loft(pts, { radius: (u) => r0 * (1 - tip * u), radialSegments: 10, segments: 34 });
    E.paintMesh(m, (p) => wood.map((v) => v * (0.72 + 0.35 * nz.value2(p[0] * 90, p[1] * 90 + p[2] * 40))));
    branches.push(m);
  };
  const on = (x, z, h = 0.01) => [x, shape.cave(x, z).f + h, z];
  const K = CONE;
  log([on(K.x - 0.95, K.z - 0.15, 0.035), on(K.x - 0.4, K.z + 0.05, 0.07), on(K.x + 0.2, K.z + 0.12, 0.08), on(K.x + 0.75, K.z + 0.32, 0.05), on(K.x + 1.15, K.z + 0.42, 0.03)], 0.05, 0.55);
  log([on(K.x - 0.4, K.z + 0.05, 0.07), on(K.x - 0.32, K.z + 0.3, 0.16), on(K.x - 0.2, K.z + 0.48, 0.28)], 0.022);
  log([on(K.x + 0.2, K.z + 0.12, 0.08), on(K.x + 0.32, K.z - 0.12, 0.2), on(K.x + 0.42, K.z - 0.3, 0.33)], 0.018);
  log([on(K.x + 0.75, K.z + 0.32, 0.05), on(K.x + 0.9, K.z + 0.55, 0.12), on(K.x + 1.0, K.z + 0.7, 0.2)], 0.014);
  log([on(K.x + 0.55, K.z - 0.5, 0.01), on(K.x + 0.3, K.z - 0.45, 0.03), on(K.x + 0.05, K.z - 0.6, 0.015)], 0.012);
  log([on(K.x - 0.6, K.z + 0.55, 0.01), on(K.x - 0.85, K.z + 0.62, 0.02), on(K.x - 1.05, K.z + 0.5, 0.01)], 0.01);

  // flowstone draperies: wavy calcite curtains hanging from the sloping roof near the walls (double-sided)
  const DP = [], DN = [], DU = [], DC = [], DI = [];
  let nDr = 0;
  tries = 0;
  while (nDr < 14 && tries < 6000) {
    tries++;
    const x = rx(), z = rz();
    const cv = shape.cave(x, z);
    if (cv.k < 0.25 || cv.k > 0.6 || cv.wc < 0.5 || dEye(x, z) < 1.2 || corridor(x, z) < 0.6) continue;
    if (Math.hypot(x - SH.x, z - SH.z) < SH.rb * 1.5) continue;
    // run along the wall: perpendicular to the openness gradient
    const e = 0.03, gx = shape.cave(x + e, z).k - shape.cave(x - e, z).k, gz = shape.cave(x, z + e).k - shape.cave(x, z - e).k;
    const gl = Math.hypot(gx, gz); if (gl < 1e-4) continue;
    const tx = -gz / gl, tz = gx / gl, nx = gx / gl, nzz = gz / gl;
    const W = 0.25 + rnd() * 0.35, COLS = 40, ROWS = 10, ph = rnd() * 6.28, folds = 5 + rnd() * 5;
    const s0 = DP.length / 3;
    for (let i = 0; i <= COLS; i++) {
      const u = i / COLS, s = (u - 0.5) * W;
      const fold = 0.025 * Math.sin(u * folds * 6.283 + ph);
      const px = x + tx * s + nx * fold, pz = z + tz * s + nzz * fold;
      const c0 = shape.cave(px, pz).c + 0.01;
      const L = (0.08 + 0.22 * Math.pow(Math.sin(Math.PI * u), 0.7)) * (0.8 + 0.4 * nz.value2(u * 9 + nDr, 3)) + 0.03 * Math.sin(u * 23 + ph);
      for (let j = 0; j <= ROWS; j++) {
        const v = j / ROWS, y = c0 - L * v;
        DP.push(px, y, pz);
        const fn = Math.cos(u * folds * 6.283 + ph) * 0.6;
        DN.push(nx + tx * fn, 0.1, nzz + tz * fn);
        DU.push(u, v);
        const bacon = 0.5 + 0.5 * Math.sin(y * 70 + nz.value2(u * 5, y * 4) * 3);
        DC.push(...mix3(flow, ochre, bacon * 0.5 * (0.4 + 0.6 * v)).map((t) => t * (1 - 0.15 * v)));
      }
    }
    for (let i = 0; i < COLS; i++) for (let j = 0; j < ROWS; j++) {
      const q = s0 + i * (ROWS + 1) + j; DI.push(q, q + ROWS + 1, q + ROWS + 2, q, q + ROWS + 2, q + 1);
    }
    nDr++;
  }
  let drapes = null;
  if (DI.length) {
    drapes = rawMesh(DP, DN, DU, DC, DI);
    const Nn = drapes.normals;
    for (let k = 0; k < Nn.length; k += 3) { const v = V.norm([Nn[k], Nn[k + 1], Nn[k + 2]]); Nn[k] = v[0]; Nn[k + 1] = v[1]; Nn[k + 2] = v[2]; }
    orientByNormals(drapes);
  }
  return { speleo, blocks: merge(blocks), branches: merge(branches), drapes, placed,
    count: { stalactites: nStal, stalagmites: mites.length, columns: colSpots.length, straws: made, draperies: nDr } };
}

/** Bubbles caught under the roof: flattened silver domes in hollows around the pockets and under the vault. */
function buildRoofBubbles(shape, seed) {
  const rng = E.makeNoise(seed + 97), rnd = () => rng.rand();
  const list = [];
  const spots = [...shape.pockets.map((P) => [P.x, P.z, P.r * 1.8, 16]), [SH.x + 0.9, SH.z + 0.6, 0.5, 14], [SH.x - 1.0, SH.z + 0.2, 0.5, 12], [-2.1, -1.0, 0.4, 8], [2.0, 0.3, 0.4, 8], [0.4, 1.0, 0.5, 10]];
  const hemi = E.icosphere({ radius: 1, detail: 2 });
  for (const [cx, cz, rr, n] of spots) {
    for (let i = 0; i < n; i++) {
      const a = rnd() * 6.283, d = Math.sqrt(rnd()) * rr;
      const x = cx + Math.cos(a) * d, z = cz + Math.sin(a) * d;
      const cv = shape.cave(x, z);
      if (cv.k < 0.4 || cv.c - cv.f < 0.3) continue;
      if (shape.pockets.some((P) => Math.hypot(x - P.x, z - P.z) < P.r * 0.9)) continue;
      if (Math.hypot(x - SH.x, z - SH.z) < shape.holeB(Math.atan2(z - SH.z, x - SH.x)) + 0.05) continue;
      const r = 0.008 + rnd() * rnd() * 0.03;
      list.push(E.transformMesh(hemi, M4.trs([x, cv.c - r * 0.25, z], [0, rnd() * 6, 0], [r, r * 0.5, r])));
    }
  }
  return merge(list);
}

/** Diver's guide line: from the chamber mouth past the debris cone into the left passage; tie-offs and line arrows. */
function buildGuideLine(shape, pal) {
  const pts = [[1.55, 1.9], [1.1, 0.95], [0.75, 0.05], [-0.05, -0.15], [-0.95, -0.65], [-1.75, -1.55], [-2.55, -2.3], [-3.3, -2.25], [-4.1, -2.65], [-4.8, -2.7]];
  const anchors = pts.map(([x, z], i) => [x, shape.cave(x, z).f + 0.07 + 0.04 * (i % 2), z]);
  const path = [];
  for (let i = 0; i < anchors.length - 1; i++) {
    const a = anchors[i], b = anchors[i + 1];
    for (let k = 0; k < 16; k++) {
      const u = k / 16, sag = 0.03 * Math.sin(Math.PI * u);
      const p = V.add(a, V.scale(V.sub(b, a), u));
      const fl = shape.cave(p[0], p[2]).f + 0.015;
      path.push([p[0], Math.max(p[1] - sag, fl), p[2]]);
    }
  }
  path.push(anchors[anchors.length - 1]);
  const line = E.loft(path, { radius: 0.005, radialSegments: 6, segments: path.length * 2 });
  E.paintMesh(line, pal.line);
  const arrow = E.extrude([[-0.017, 0], [0.017, 0], [0, 0.04]], { depth: 0.005, bevel: 0.001, bevelSegments: 1 });
  E.paintMesh(arrow, pal.marker);
  const parts = [line];
  for (let i = 1; i < anchors.length - 1; i++) {
    const a = anchors[i], b = anchors[i - 1], dir = V.norm(V.sub(b, a));
    parts.push(E.transformMesh(arrow, axisMatrix(V.add(a, V.scale(dir, 0.09)), dir, 0.3)));
    const st = E.icosphere({ radius: 0.034, detail: 1, flat: true });
    E.paintMesh(st, pal.rockDark);
    parts.push(E.transformMesh(st, M4.trs([a[0], a[1] - 0.05, a[2]], [0.4, i, 0.2], [1.2, 0.8, 1])));
  }
  return merge(parts);
}

// ───────────────────────────── WGSL: the water volume around the camera ─────────────────────────────
const WIDE_WGSL = /* wgsl */`
struct WideU {
  pk: array<vec4f, 4>,   // air pockets: centre x, surface level y, centre z, radius
  sky: vec4f,            // sky colour through the shaft (linear, HDR), pocket count
  glow: vec4f,           // in-scatter glow around the beam (linear), glow radius
  k: vec4f,              // beam gain, 0, dark in-scatter strength, surface (underside) glow strength
};
@group(1) @binding(1) var<uniform> W: WideU;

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
// closest distance between the view ray [0, tmax] and the beam axis segment
fn wvRayAxis(o: vec3f, d: vec3f, tmax: f32) -> f32 {
  let a0 = U.ax0.xyz;
  let ab = U.ax1.xyz - a0;
  let cc = max(dot(ab, ab), 1e-6);
  let w = o - a0;
  let bb = dot(d, ab);
  let dd = dot(d, w);
  let ee = dot(ab, w);
  let den = cc - bb * bb;
  var s = 0.0;
  if (den > 1e-6) { s = (bb * ee - cc * dd) / den; }
  s = clamp(s, 0.0, tmax);
  let u = clamp(dot(o + d * s - a0, ab) / cc, 0.0, 1.0);
  s = clamp(dot(a0 + ab * u - o, d), 0.0, tmax);
  return length(o + d * s - (a0 + ab * u));
}
fn wvRippleN(p: vec2f, t: f32) -> vec3f {
  let rp = p * 16.0;
  let g = vec2f(uwNoise(rp + vec2f(t * 0.35, t * 0.12)), uwNoise(rp * 1.31 + vec2f(4.1 - t * 0.14, 2.3 + t * 0.27))) - vec2f(0.5);
  return normalize(vec3f(-g.x * U.misc.x * 1.6, 1.0, -g.y * U.misc.x * 1.6));
}

@fragment fn fs_vol(v: VVOut) -> @location(0) vec4f {
  let t = F.camPos.w;
  let fc = v.pos.xy;
  let uv = fc * F.viewport.zw;
  let eye = F.camPos.xyz;
  let rd = normalize(wvWorld(uv, 1.0) - wvWorld(uv, 0.0));
  let L = normalize(F.sunDir.xyz);
  let Ly = max(L.y, 0.3);
  let sigma = uwSigma();
  let lvl = U.origin.w;

  let d0 = opaqueDepthAt(fc);
  let open = d0 >= 0.9999999;
  var tOp = 60.0;
  if (!open) { tOp = distance(eye, wvWorld(uv, d0)); }

  // the underside of the water: the surface in the sinkhole shaft, the air trapped in roof domes (analytic planes)
  var tS = 1e9;
  var kind = 0;
  if (rd.y > 1e-4 && eye.y < lvl) {
    let ts = (lvl - eye.y) / rd.y;
    if (ts < tOp) { tS = ts; kind = 1; }
    for (var i = 0; i < 4; i++) {
      if (f32(i) >= W.sky.w) { break; }
      let P = W.pk[i];
      let tp = (P.y - eye.y) / rd.y;
      let h = eye + rd * tp;
      if (tp > 0.0 && tp < tOp && tp < tS && length(h.xz - P.xz) < P.w * 1.15) { tS = tp; kind = 2; }
    }
  }
  let tEnd = min(tOp, tS);
  let pEnd = eye + rd * tEnd;

  var bg = vec3f(0.0);
  let prox = exp(-pow(uwAxisDist(pEnd) / W.glow.w, 2.0));
  if (kind == 0) {
    var ruv = uv;
    // halocline: where the view crosses the fresh / salt boundary, the cave behind wobbles like hot air
    let hy = U.beam.w;
    if ((eye.y - hy) * (pEnd.y - hy) < 0.0 && U.ax1.w > 0.0) {
      let xc = eye + rd * ((hy - eye.y) / rd.y);
      let w = vec2f(uwNoise(xc.xz * 9.0 + vec2f(t * 0.32, -t * 0.21)), uwNoise(xc.xz * 9.0 + vec2f(7.1 - t * 0.24, 3.3 + t * 0.29))) - vec2f(0.5);
      ruv += w * 0.012 * U.ax1.w;
    }
    bg = sampleOpaque(ruv);
    if (open) { bg = vec3f(0.0); }
    // cave darkness: only sun that came down the shaft lights the rock fully; the rest keeps a bounce-lit fraction
    let shF = shadowAt(pEnd, vec3f(0.0), fc) * uwBeamMask(pEnd);
    // (the bounce-lit shade is cool: warm limestone under cyan water must not turn olive)
    // bounce light fades with distance from the beam (walls and passages recede into darkness); kept up near the eye
    // (the roof right above the eye stays dim: a quiet band for the title bar)
    let nearEye = 0.85 * exp(-pow(tEnd / 2.2, 2.0)) * (1.0 - 0.65 * smoothstep(0.85, 1.3, pEnd.y));
    let reach = max(exp(-pow(uwAxisDist(pEnd) / (W.glow.w * 2.4), 2.0)), nearEye);
    let shade = (U.beam.z * (0.22 + 0.78 * reach) + (1.0 - U.beam.z) * 0.6 * prox) * mix(vec3f(0.8, 0.96, 1.16), vec3f(1.0), prox);
    bg *= vec3f(shF) + (1.0 - shF) * shade;
    if (shF > 0.01 && U.beam.y > 0.0) {
      let dv = max(lvl - pEnd.y, 0.0);
      let ca = uwCaustic(pEnd.xz + L.xz * dv / Ly * 0.15, t);
      bg *= 1.0 + ca * U.beam.y * shF;
    }
  } else {
    let Nu = wvRippleN(pEnd.xz, t);
    let Nd = -Nu;
    let ci = sat(dot(rd, Nu));
    let rf = refract(rd, Nd, 1.333);
    var fr = 1.0;
    var through = vec3f(0.0);
    if (dot(rf, rf) > 1e-4) {
      // inside Snell's window: what lies above the water (sky, the rim, roots) or the dark air dome
      let ct = sat(dot(normalize(rf), Nu));
      fr = 0.02 + 0.98 * pow(1.0 - ct, 5.0);
      let ruv = clamp(uv + (normalize(rf).xz - rd.xz) * 0.04, vec2f(0.0), vec2f(1.0));
      if (kind == 1) {
        if (open) { through = W.sky.rgb * (0.6 + 0.4 * sat(rf.y)); } else { through = sampleOpaque(ruv) * 1.4; }
      } else {
        through = sampleOpaque(ruv) * (U.beam.z * 0.6);
      }
    }
    // the underside mirrors the lit water below it: a rippling quicksilver sheet (the beam's glow in the shaft)
    let ca = uwCaustic(pEnd.xz * 0.7, t * 0.7);
    var mir = vec3f(0.0);
    if (kind == 1) {
      let lit = uwSun(pEnd - vec3f(0.0, 0.04, 0.0));
      mir = (U.bcol.rgb * 0.85 + vec3f(0.1, 0.25, 0.28)) * W.k.w * (0.3 + 0.7 * lit) * (0.7 + 0.7 * ca) * U.beam.x;
    } else {
      mir = vec3f(0.3, 0.36, 0.36) * (U.beam.z + 0.8 * prox) * (0.7 + 0.6 * ca) + vec3f(0.04, 0.05, 0.05);
    }
    bg = mix(through, mir, fr);
  }

  // Beer-Lambert along the path; in-scatter: dark teal, glowing toward the beam
  let pathL = min(tEnd, 40.0);
  let Tr = exp(-sigma * pathL);
  let dm = wvRayAxis(eye, rd, tEnd);
  let gl = exp(-pow(dm / (W.glow.w * 1.5), 2.0));
  // (grey fog weight: the far colour is the palette's navy teal, not whatever channel survives absorption)
  let fogT = exp(-dot(sigma, vec3f(0.3333)) * pathL);
  var body = bg * Tr + (1.0 - fogT) * (U.scat.rgb * W.k.z + W.glow.rgb * gl);

  // volumetric sunbeam: march only where the ray passes near the beam axis (sun shadow map = shape of the opening)
  let jit = fract(sin(dot(fc + vec2f(t * 7.0, 0.0), vec2f(12.9898, 78.233))) * 43758.5453);
  let A0 = U.ax0.xyz;
  let Ad = normalize(U.ax1.xyz - A0);
  let Rb = U.ax0.w * 1.8;
  let w0 = eye - A0;
  let rdp = rd - Ad * dot(rd, Ad);
  let wpp = w0 - Ad * dot(w0, Ad);
  let qa = dot(rdp, rdp);
  let qb = 2.0 * dot(rdp, wpp);
  let qc = dot(wpp, wpp) - Rb * Rb;
  let disc = qb * qb - 4.0 * qa * qc;
  var beamAcc = 0.0;
  if (disc > 0.0 && qa > 1e-7) {
    let sq = sqrt(disc);
    let ta = max((-qb - sq) / (2.0 * qa), 0.0);
    let tb = min((-qb + sq) / (2.0 * qa), tEnd);
    if (tb > ta) {
      let STEPS = 40;
      let ds = (tb - ta) / f32(STEPS);
      for (var i = 0; i < STEPS; i++) {
        let s = ta + (f32(i) + jit) * ds;
        let q = eye + rd * s;
        if (q.y > lvl) { continue; }
        let m = uwBeamMask(q);
        if (m < 0.002) { continue; }
        let ja = (jit + f32(i) * 0.618) * 6.2831853;
        let qo = q + vec3f(cos(ja), 0.0, sin(ja)) * 0.03 * fract(jit * 7.0 + f32(i) * 0.37);
        // god rays: the rippled surface focuses the light into sheets; project the sample back up to the surface
        let sp = q.xz + L.xz * (lvl - q.y) / Ly;
        let rays = 0.3 + 1.4 * uwCaustic(sp * 0.45, t * 0.25);
        let b = uwSun(qo) * m * rays * (0.6 + 0.4 * (1.0 - smoothstep(0.0, U.ax0.w * 0.8, uwAxisDist(q))));
        let down = max(lvl - q.y, 0.0) / Ly;
        let att = exp(-sigma * (down * 0.3 + s));
        let speck = uwNoise(q.xz * 52.0 + vec2f(q.y * 3.0, t * 0.05)) * uwNoise(vec2f(q.y * 52.0 - t * 0.04, q.x * 37.0 + q.z * 29.0));
        let mote = 0.85 + 0.3 * uwNoise(q.xz * 6.0 + vec2f(q.y * 4.0, t * 0.04)) + pow(speck, 5.0) * U.misc.z * 9.0;
        beamAcc += dot(att, vec3f(0.2, 0.4, 0.4)) * b * mote * ds;
      }
    }
  }
  let g = 0.4;
  let ct = dot(L, rd);
  let phase = (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * ct, 1.5);
  body += beamAcc * U.bcol.rgb * F.sunColor.w * U.beam.x * W.k.x * phase;

  // the halocline sheet (a thin shimmering layer, brighter where the beam crosses it)
  let hy = U.beam.w;
  if (U.ax1.w > 0.0 && (eye.y - hy) * (pEnd.y - hy) < 0.0) {
    let sc = (hy - eye.y) / rd.y;
    let xc = eye + rd * sc;
    let shim = 0.55 + 0.9 * uwNoise(xc.xz * 7.0 + vec2f(t * 0.2, -t * 0.13));
    let bm = uwBeamMask(xc) * uwSun(xc);
    let kk = 0.016 * 1.772 / max(abs(rd.y), 0.08);
    body += exp(-sigma * sc) * (0.03 + 0.6 * bm) * kk * shim * vec3f(0.55, 0.85, 0.9) * U.ax1.w * 0.9;
  }

  // a stirred silt cloud (tap on the floor)
  if (U.silt.w >= 0.0) {
    let sa = U.silt.w;
    let sR = U.siltC.w * (0.45 + 0.9 * (1.0 - exp(-sa * 0.7)));
    let sC = U.silt.xyz + vec3f(0.0, 0.08 * (1.0 - exp(-sa * 0.9)), 0.0);
    let sFade = smoothstep(0.0, 0.25, sa) * exp(-sa / 7.0);
    let oc = eye - sC;
    let bq = dot(oc, rd);
    let cq = dot(oc, oc) - 4.0 * sR * sR;
    let h = bq * bq - cq;
    if (h > 0.0) {
      let s0 = max(-bq - sqrt(h), 0.0);
      let s1 = min(-bq + sqrt(h), tEnd);
      if (s1 > s0) {
        let ds = (s1 - s0) / 16.0;
        var od = 0.0;
        var sl = vec3f(0.0);
        for (var i = 0; i < 16; i++) {
          let q = eye + rd * (s0 + (f32(i) + jit) * ds);
          let dd = q - sC;
          let rr = dot(dd, dd) / (sR * sR);
          let puff = 0.55 + 0.9 * uwNoise(q.xz * 18.0 + vec2f(q.y * 11.0, sa * 0.2));
          let dens = exp(-rr * 1.6) * puff * sFade * 14.0 * smoothstep(-0.03, 0.04, q.y - U.silt.y + 0.03);
          od += dens * ds;
          let b = uwBeamMask(q) * uwSun(q);
          // fine silt lit by the cave's cool bounce light (and the beam where it drifts into it)
          sl += exp(-vec3f(od)) * dens * ds * exp(-sigma * (s0 + f32(i) * ds) * 0.6) * (vec3f(0.5, 0.64, 0.68) * (U.beam.z * 0.8 + 0.2) + U.bcol.rgb * b * 1.6);
        }
        body = body * exp(-od) + sl * mix(U.siltC.rgb, vec3f(0.42, 0.46, 0.45), 0.5);
      }
    }
  }
  return vec4f(body, 1.0);
}
`;

// ───────────────────────────── createUnderwaterCaveWide ─────────────────────────────
/**
 * Build the wide flooded-cave environment into `scene`.
 * opts: palette (partial UNDERWATER_CAVE_PALETTE), seed (5), env (partial env overrides), environment (true),
 *       autoUpdate (true), beam (1), caustics (1), darkness (light kept away from the beam, 0.6), halocline (1; 0 = off),
 *       absorption (0.22), ripple (0.25), motes (1), fill (bounce / fill light strength, 1), fish (8), guideLine (true),
 *       detail (grid density, 1), capturePointer (false)
 * Returns { update(t, dt), onPointer(event, viewport) -> bool, burst(x, y, z), stir(x, y, z), dispose(), items, lights,
 *           ready: Promise<boolean>, stats, camera (recommended OrbitCamera options), dims, shape }.
 */
export function createUnderwaterCaveWide(engine, scene, opts = {}) {
  const t0 = performance.now();
  const pal = { ...UNDERWATER_CAVE_PALETTE, ...(opts.palette || {}) };
  const seed = opts.seed ?? 5;
  const camera = { ...UNDERWATER_CAVE_WIDE_CAMERA };
  const eye = camEye(camera);
  const shape = makeWideShape(seed);
  const env = { ...UNDERWATER_CAVE_WIDE_ENV, ...(opts.env || {}) };
  const Ld = V.norm(env.sunDir);
  // where the sunbeam lands: march down from the shaft centre along the light direction to the floor
  let spot = [SH.x, 0.3, SH.z];
  for (let s = 0; s < 6; s += 0.005) {
    const p = [SH.x - Ld[0] * s, DW.level - Ld[1] * s, SH.z - Ld[2] * s];
    if (p[1] < shape.cave(p[0], p[2]).f) { spot = p; break; }
  }
  shape.beamSpot = spot;

  const cell = DW.cell / Math.max(0.4, Math.min(2, opts.detail ?? 1));
  const fields = buildFields(shape, pal, cell);
  const shaft = buildShaft(shape, pal, seed);
  const decor = buildDecor(shape, pal, seed, eye);
  const roofBubbles = buildRoofBubbles(shape, seed);
  const items = [], lights = [];
  const add = (m, mat, tr) => { const it = scene.add(m, mat, tr); items.push(it); return it; };
  const addLight = (o) => {
    if (scene.lights.length >= 8) { console.warn('[underwater-cave-wide] light limit reached'); return null; }
    const l = scene.addLight(o); lights.push(l); return l;
  };
  const prevShadowFit = scene.shadow.fit;
  if (opts.environment !== false) scene.setEnvironment(env);
  add(fields.floor, { color: '#FFFFFF', roughness: 0.9 });
  add(fields.ceil, { color: '#FFFFFF', roughness: 0.55, clearcoat: 0.2, clearcoatRoughness: 0.3 });
  add(shaft.tube, { color: '#FFFFFF', roughness: 0.6, clearcoat: 0.25, clearcoatRoughness: 0.25 });
  add(shaft.ground, { color: '#FFFFFF', roughness: 0.9 });
  add(shaft.roots, { color: '#FFFFFF', roughness: 0.8 });
  add(decor.speleo, { color: '#FFFFFF', roughness: 0.45, clearcoat: 0.3, clearcoatRoughness: 0.2 });
  add(decor.blocks, { color: '#FFFFFF', roughness: 0.82 });
  add(decor.branches, { color: '#FFFFFF', roughness: 0.85 });
  if (decor.drapes) add(decor.drapes, { color: '#FFFFFF', roughness: 0.4, clearcoat: 0.3, clearcoatRoughness: 0.2, doubleSided: true, scatter: 0.4 });
  add(roofBubbles, { color: '#E6EEF0', metal: 1, roughness: 0.06, castShadow: false });
  if (opts.guideLine !== false) add(buildGuideLine(shape, pal), { color: '#FFFFFF', roughness: 0.5, castShadow: false });

  // blind cave fish: slow loops through the chamber at different depths
  const fishMesh = buildFish();
  const nFish = Math.max(0, Math.min(12, opts.fish ?? 8));
  const fish = [];
  for (let i = 0; i < nFish; i++) {
    const it = add(fishMesh, { color: pal.fish, roughness: 0.35, clearcoat: 0.4, scatter: 0.5, castShadow: false });
    fish.push({ it, cx: -0.6 + 1.2 * Math.sin(i * 2.1), cz: -0.2 + 0.7 * Math.cos(i * 1.7), r: 0.35 + 0.15 * (i % 3), y: 0.55 + 0.11 * i, w: (i % 2 ? 1 : -1) * (0.12 + 0.025 * i), ph: i * 1.37, s: 1.5 + 0.2 * (i % 4) });
  }
  const placeFish = (t) => {
    for (const f of fish) {
      const a = f.ph + t * f.w;
      const x = f.cx + Math.cos(a) * f.r, z = f.cz + Math.sin(a) * f.r * 0.8, y = f.y + 0.04 * Math.sin(t * 0.5 + f.ph);
      const vx = -Math.sin(a) * f.w, vz = Math.cos(a) * f.w * 0.8;
      f.it.position = [x, y, z];
      f.it.rotation = [0, -Math.atan2(vz, vx), 0.08 * Math.sin(t * 3 + f.ph)];
      f.it.scale = [f.s, f.s, f.s];
    }
  };
  placeFish(0);

  // lights (shadow-less): bounce from the beam and the lit cone, and a cool fill off the pale limestone
  const beamTop = [SH.x - Ld[0] * ((DW.level - 1.6) / Ld[1]), 1.6, SH.z - Ld[2] * ((DW.level - 1.6) / Ld[1])];
  const beamEnd = [spot[0], spot[1] + 0.05, spot[2]];
  const B = opts.beam ?? 1, FL = opts.fill ?? 1;
  addLight({ type: 'line', position: beamTop, end: beamEnd, color: '#9FE6E2', intensity: 1.1 * B, radius: 2.6, size: 0.3 });
  addLight({ type: 'point', position: [spot[0], spot[1] + 0.25, spot[2]], color: '#E4F4DE', intensity: 0.6 * B, radius: 2.4, size: 0.3 });
  addLight({ type: 'point', position: [eye[0] + 0.2, eye[1] + 0.35, eye[2] - 0.6], color: '#D8DCCF', intensity: 0.6 * FL, radius: 3.4, size: 0.5 });
  addLight({ type: 'point', position: [-1.9, 0.75, -0.6], color: '#C9D3C8', intensity: 0.5 * FL, radius: 3.0, size: 0.5 });
  addLight({ type: 'point', position: [1.9, 0.75, -0.9], color: '#C9D3C8', intensity: 0.5 * FL, radius: 3.0, size: 0.5 });
  addLight({ type: 'point', position: [SH.x, 1.75, SH.z], color: '#BFEDE6', intensity: 0.8 * B, radius: 2.2, size: 0.4 });
  // skylight inside the shaft: light scattered under the surface makes the shaft walls glow behind the rim stalactites
  addLight({ type: 'point', position: [SH.x, DW.level - 0.2, SH.z], color: '#CFF3EE', intensity: 2.6 * B, radius: 1.5, size: 0.5 });

  // ── GPU resources ──
  const dev = engine.device;
  const NF = 44 + MAX_BUB * 4;
  const Ub = new Float32Array(NF);
  const ubuf = dev.createBuffer({ label: 'underwater-cave-wide', size: Ub.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const deep = E.color(pal.water), scat = E.color(pal.scat), bcol = E.color(pal.beam), siltC = E.color(pal.silt);
  const axTop = [SH.x, DW.level, SH.z];
  Ub.set([100, 100, 1, 0], 0);                       // the water has no box: the camera is inside it
  Ub.set([0, -50, 0, DW.level], 4);
  Ub.set([deep[0], deep[1], deep[2], opts.absorption ?? 0.22], 8);
  Ub.set([scat[0], scat[1], scat[2], 1], 12);
  Ub.set([B, opts.caustics ?? 1, opts.darkness ?? 0.6, DW.halocline], 16);
  Ub.set([axTop[0], axTop[1], axTop[2], SH.rt * 1.05], 20);
  Ub.set([beamEnd[0], beamEnd[1], beamEnd[2], opts.halocline ?? 1], 24);
  Ub.set([0, 0, 0, -1], 28);
  Ub.set([siltC[0], siltC[1], siltC[2], 0.3], 32);
  Ub.set([opts.ripple ?? 0.25, 0, opts.motes ?? 1, 0], 36);
  Ub.set([bcol[0], bcol[1], bcol[2], 0], 40);
  const Wd = new Float32Array(16 + 12);
  shape.pockets.slice(0, 4).forEach((P, i) => Wd.set([P.x, P.level, P.z, P.r], i * 4));
  const sky = E.color('#D6F1F2');
  Wd.set([sky[0] * 3, sky[1] * 3, sky[2] * 3, Math.min(4, shape.pockets.length)], 16);
  Wd.set([0.01, 0.042, 0.066, 1.25], 20);
  Wd.set([0.2, 0, 2.0, 3.2], 24);
  const wbuf = dev.createBuffer({ label: 'underwater-cave-wide-w', size: Wd.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  dev.queue.writeBuffer(wbuf, 0, Wd);
  const write = () => dev.queue.writeBuffer(ubuf, 0, Ub);
  write();

  const S = GPUShaderStage;
  const layout1 = dev.createBindGroupLayout({ label: 'underwater-cave-wide', entries: [
    { binding: 0, visibility: S.VERTEX | S.FRAGMENT, buffer: { type: 'uniform' } },
    { binding: 1, visibility: S.VERTEX | S.FRAGMENT, buffer: { type: 'uniform' } }] });
  const bg1 = dev.createBindGroup({ layout: layout1, entries: [{ binding: 0, resource: { buffer: ubuf } }, { binding: 1, resource: { buffer: wbuf } }] });
  const playout = dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.frame, layout1, engine.layouts.trans] });

  let pVol = null, pBub = null, disposed = false;
  const report = (m) => { E.gpuErrors.push('underwater-cave-wide: ' + m); console.error('[underwater-cave-wide] ' + m); };
  const ready = (async () => {
    const mod = dev.createShaderModule({ label: 'underwater-cave-wide', code: E.WGSL.frame + E.WGSL.trans + COMMON_WGSL + WATER_WGSL + WIDE_WGSL });
    const info = await mod.getCompilationInfo();
    let bad = false;
    for (const m of info.messages) { const s = `wgsl ${m.type} L${m.lineNum}:${m.linePos} ${m.message}`; if (m.type === 'error') { bad = true; report(s); } else console.warn('[underwater-cave-wide] ' + s); }
    if (bad) return false;
    const ms = { count: engine.formats.sampleCount };
    const premul = { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' }, alpha: { srcFactor: 'zero', dstFactor: 'one', operation: 'add' } };
    dev.pushErrorScope('validation');
    let a = null, b = null;
    try {
      [a, b] = await Promise.all([
        dev.createRenderPipelineAsync({ label: 'underwater-cave-wide-volume', layout: playout,
          vertex: { module: mod, entryPoint: 'vs_vol', buffers: [] },
          fragment: { module: mod, entryPoint: 'fs_vol', targets: [{ format: engine.formats.color }] },
          primitive: { cullMode: 'none' }, depthStencil: { format: engine.formats.depth, depthWriteEnabled: false, depthCompare: 'always' }, multisample: ms }),
        dev.createRenderPipelineAsync({ label: 'underwater-cave-wide-bubbles', layout: playout,
          vertex: { module: mod, entryPoint: 'vs_bub', buffers: [] },
          fragment: { module: mod, entryPoint: 'fs_bub', targets: [{ format: engine.formats.color, blend: premul }] },
          primitive: { cullMode: 'none' }, depthStencil: { format: engine.formats.depth, depthWriteEnabled: false, depthCompare: 'less' }, multisample: ms }),
      ]);
    } catch (e) { report('pipeline ' + (e.message || e)); }
    const err = await dev.popErrorScope();
    if (err) { report('pipeline ' + err.message); return false; }
    if (!a || disposed) return false;
    pVol = a; pBub = b;
    scene.changed();
    return true;
  })();

  const prevTrans = scene.onTransparent;
  const onTransparent = (ctx) => {
    if (prevTrans) prevTrans(ctx);
    if (disposed || !pVol) return;
    const p = ctx.pass;
    p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, bg1); p.setBindGroup(2, ctx.bindGroups.trans);
    p.setPipeline(pVol); p.draw(3);
    if (pBub && bubbles.length) { p.setPipeline(pBub); p.draw(6, bubbles.length); }
  };
  scene.onTransparent = onTransparent;

  // ── bubbles (tap): rise with a wobble, collect under the roof, creep up-slope and slowly vanish ──
  const rng = E.makeNoise(seed + 5), rnd = () => rng.rand();
  const bubbles = [];
  const emit = (p, n, spread) => {
    for (let i = 0; i < n; i++) {
      if (bubbles.length >= MAX_BUB) bubbles.shift();
      bubbles.push({ p: [p[0] + (rnd() - 0.5) * spread, p[1] + rnd() * spread * 0.4, p[2] + (rnd() - 0.5) * spread], r: 0.005 + 0.018 * rnd() ** 2, ph: rnd() * 6.28, stuck: -1, life: 0 });
    }
  };
  const inShaft = (x, z) => Math.hypot(x - SH.x, z - SH.z) < shape.holeB(Math.atan2(z - SH.z, x - SH.x));
  const stepBubbles = (dt) => {
    for (let i = bubbles.length - 1; i >= 0; i--) {
      const b = bubbles[i];
      b.life += dt;
      if (b.stuck < 0) {
        b.p[1] += (0.2 + b.r * 9) * dt;
        b.p[0] += Math.sin(b.life * 9 + b.ph) * 0.04 * dt;
        b.p[2] += Math.cos(b.life * 8 + b.ph) * 0.04 * dt;
        const ceilAt = inShaft(b.p[0], b.p[2]) ? DW.level : shape.cave(b.p[0], b.p[2]).c;
        if (b.p[1] > ceilAt - b.r * 0.6) { b.p[1] = ceilAt - b.r * 0.6; b.stuck = ceilAt === DW.level ? -2 : b.life; }
      } else {
        const e = 0.01, gx = shape.cave(b.p[0] + e, b.p[2]).c - shape.cave(b.p[0] - e, b.p[2]).c, gz = shape.cave(b.p[0], b.p[2] + e).c - shape.cave(b.p[0], b.p[2] - e).c;
        b.p[0] += gx * 1.2 * dt; b.p[2] += gz * 1.2 * dt;
        b.p[1] = shape.cave(b.p[0], b.p[2]).c - b.r * 0.6;
        if (b.life - b.stuck > 9) b.r *= Math.exp(-dt * 1.5);
      }
      if (b.stuck === -2 || b.r < 0.002 || b.life > 18) bubbles.splice(i, 1);
    }
  };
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

  // ── pointer: a tap releases a burst of bubbles where the view ray meets rock; on the silt floor it also stirs a cloud ──
  const burst = (x, y, z) => { emit([x, y, z], 30, 0.08); scene.changed(); };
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
    let last = null, kind = null;
    for (let s = 0.02; s < 14; s += 0.01) {
      const p = V.add(o, V.scale(d, s));
      const cv = shape.cave(p[0], p[2]);
      const shaftWater = inShaft(p[0], p[2]) && p[1] > cv.c && p[1] < DW.level;
      if ((cv.k > 0 && p[1] > cv.f && p[1] < cv.c) || shaftWater) { last = p; continue; }
      kind = p[1] <= cv.f + 0.01 && cv.k > 0.2 ? 'floor' : 'rock';
      break;
    }
    if (!last) return false;
    burst(last[0], last[1] + 0.01, last[2]);
    if (kind === 'floor') stir(last[0], last[1], last[2]);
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
    scene.shadow.fit = prevShadowFit;
    ubuf.destroy(); wbuf.destroy();
    const cache = engine._meshes, seen = new Set();
    for (const m of items.map((it) => it.mesh)) {
      if (seen.has(m)) continue; seen.add(m);
      const g = cache && cache.get && cache.get(m);
      if (g) { g.vb.destroy(); g.ib.destroy(); cache.delete(m); }
    }
    scene.changed();
  };

  const verts = items.reduce((s, it) => s + it.mesh.positions.length / 3, 0);
  const stats = { vertices: verts, triangles: items.reduce((s, it) => s + it.mesh.indices.length / 3, 0), ...decor.count, lights: lights.length, buildMs: Math.round(performance.now() - t0) };

  return { update, onPointer, burst, stir, dispose, items, lights, ready, stats, camera, dims: DW, shape };
}

/** Internals for offline checks (no GPU needed). */
export const _underwaterCaveWideInternal = { makeWideShape, buildFields, buildShaft, buildDecor, buildRoofBubbles, buildGuideLine, WIDE_WGSL, CH, SH, PASSAGES, POCKETS, CONE };
