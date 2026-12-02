// Civilight 3D prototype — "메사 협곡" wide: the same canyon world as scenes/mesa-canyon.js, extended to the horizon
// for the full-screen home background (no block, no cut faces, no glass walls).
//
// Drawn into a SQUARE viewport from a high oblique "toy" camera looking down a long view. The unfolded screen shows the
// whole square; the cover screen shows only a centred vertical strip (390 / 844 ≈ 46 %), so the hero view sits in the
// centre column: a horseshoe gooseneck of the silty river right below the centre, a spire on the neck, the big mesa and
// a butte behind it, a hoodoo garden in the right foreground. The sides carry more buttes, mesas and side canyons; the
// river winds back through a plain of buttes to a long white-cliff escarpment and faint laccolith mountains in the haze.
// The top ~22 % is a quiet sky band (warm haze to dusky blue), aerial haze (exp² fog matched to the sky's horizon colour)
// takes the land into the sky without a seam.
//
// Same stratigraphic column, rock shader, river shader, rockfall bursts and palette as the block:
//   • the plain + canyon + side canyons are one heightfield on a frustum-shaped grid (dense near, sparse far),
//   • every mesa / butte / talus cone / the escarpment is its own "rim mesh": rings laid exactly on the profile knots
//     (hard beds = near-vertical faces with crisp ledges, soft beds = concave talus), so cliffs stay crisp at any distance,
//   • spires and hoodoos are the block's strata-following lathe columns; junipers / sage / fallen blocks thin with distance.
//
//   import { createMesaCanyonWide, MESA_WIDE_CAMERA } from './scenes/mesa-canyon-wide.js';
//   const w = createMesaCanyonWide(engine, scene, { seed: 7 });
//   const cam = new E.OrbitCamera({ ...w.camera, mode: 'tilt', tiltDeg: 1.5 });
//   engine.addViewport({ element, scene, camera: cam, ...w.viewport });   // tilt-shift + grade (optional)
//   w.onPointer(pointerEvent, viewport)   // river press → ripple; tap on rock → rockfall + dust (as the block)
//   w.dispose();
//
// createMesaCanyonWide chains scene.update / onOpaque / onShadow / onTransparent (restored by dispose) unless
// opts.autoUpdate === false (then call w.update(t, dt) yourself).

import * as E from '../engine.js';
import { MESA_STRATA, MESA_PALETTE, MESA_ENV, _mesaShared as MS } from './mesa-canyon.js';

const V = E.vec3;
const cl = (x) => Math.max(0, Math.min(1, x));
const sm = (a, b, x) => { const t = cl((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

// ───────────────────────────── layout (world units = the block's units) ─────────────────────────────
export const MESA_WIDE_DIMS = {
  bed: 0.112,      // canyon floor (stratigraphic height; world y = stratigraphic height, no dip)
  water: 0.0075,   // river depth above the floor
  bench: 0.44,     // the plain the canyon is cut into
  toe: 0.38,       // landform meshes start this low (well under the plain, which swells ±0.015)
};

/** Recommended OrbitCamera options (square viewport, horizon ≈ 23 % from the top). Use mode 'tilt'. */
export const MESA_WIDE_CAMERA = { target: [0, 0.44, -7.2], yaw: 0, pitch: 0.19, distance: 6.3, fov: 40, near: 0.3, far: 700 };
/** Recommended viewport extras: miniature tilt-shift focused on the gooseneck, gentle grade. */
export const MESA_WIDE_VIEWPORT = {
  tiltShift: { focus: 0.55, width: 0.16, angle: 0, strength: 3.2, soft: 0.34, upper: 0.55, lower: 0.85 },
  grade: { saturation: 1.06, contrast: 1.04, vignette: 0.12, warmth: 0.12 },
};

// the block's column + one massive white cross-bedded sandstone on top (only the far escarpment reaches it)
export const MESA_WIDE_STRATA = [...MESA_STRATA, { top: 1.30, col: '#D2AE88', hard: 1, run: 0.16, lam: 0.034, amp: 0.1, cross: 1.0 }];

// same late-afternoon mood as the block; the haze / sky band colours are new (the block never shows its horizon)
export const MESA_WIDE_ENV = {
  ...MESA_ENV,
  sunDir: V.norm([-0.86, 0.3, 0.28]),   // low sun from the left, a little behind the camera: faces toward us and the left are lit
  fog: 0.0105, fogColor: '#D7AC93',
};
export const MESA_WIDE_SKY = { zenith: '#5D75A4', horizon: '#D7AC93', glow: '#FFC79A', glowStrength: 0.55, cirrus: 0.35 };

// river centre line from the horizon (far, -z) to the bottom-right of the frame (+z): a horseshoe gooseneck right below
// the screen centre, then out through the right foreground.
export const MESA_WIDE_RIVER = [[2.0, -170], [2.4, -125], [1.5, -100], [0.4, -84], [-2.6, -70], [0.2, -57], [2.4, -46], [-0.6, -36], [-1.7, -28],
  [0.4, -21], [1.1, -16.5], [0.9, -13.2], [0.3, -10.6], [-0.42, -8.7], [-0.63, -7.05], [-0.47, -5.9], [0.0, -5.55], [0.46, -5.82], [0.62, -6.55],
  [0.86, -7.3], [1.42, -7.48], [1.78, -6.7], [1.68, -5.35], [1.5, -4.35], [1.85, -3.35], [2.35, -2.3], [2.6, -0.8], [2.8, 1.5], [2.9, 4]];
// dry side canyons: points (mouth last), floor (a hard-bed top they stop on), floor half width
const TRIBS = [
  { pts: [[-6.5, -5.6], [-4.6, -6.5], [-3.1, -7.6], [-1.8, -8.0], [-0.62, -7.75]], floor: 0.256, F: 0.03 },
  { pts: [[6.4, -4.3], [5.0, -4.45], [3.8, -4.05], [2.8, -3.65], [2.05, -3.25]], floor: 0.33, F: 0.028 },
  { pts: [[-12, -33], [-9, -31.5], [-6, -31.8], [-3.6, -30], [-2.0, -29]], floor: 0.205, F: 0.04 },
  { pts: [[12, -24], [9, -22.5], [6, -22], [3.4, -21.2], [1.0, -20.4]], floor: 0.256, F: 0.04 },
  { pts: [[-14, -58], [-9, -60], [-5, -63], [-2.2, -68.5]], floor: 0.205, F: 0.05 },
];

// hero landforms: x, z, radius x, radius z, rotation, summit, outline wobble
const HERO_FORMS = [
  [-2.05, -10.9, 1.0, 0.42, 0.2, 0.985, 0.13],    // the big mesa (behind the bends, left of centre)
  [1.62, -10.4, 0.3, 0.25, 0.5, 0.93, 0.10],      // butte (behind, right of centre)
  [3.3, -8.7, 0.6, 0.32, 1.1, 0.835, 0.12],       // low mesa, right
  [-1.75, -6.3, 0.19, 0.15, 0.2, 0.875, 0.10],    // small butte, left
  [-3.8, -8.3, 0.55, 0.42, 0.9, 0.985, 0.12],     // mesa, far left
  [-0.45, -13.4, 0.15, 0.13, 0.3, 0.985, 0.08],   // slender tall butte on the axis, far behind the bend
  [2.9, -4.85, 0.24, 0.2, 0.4, 0.69, 0.1],        // low butte, right foreground
  [0.0, -6.42, 0.024, 0.024, 0, 0.52, 0.05],      // talus cone under the spire inside the horseshoe
  [-1.6, -5.0, 0.02, 0.02, 0, 0.50, 0.05],        // talus cone under the left spire
  [1.15, -6.05, 0.018, 0.018, 0, 0.49, 0.05],     // talus cone on the fin between the bends
];
const SPIRES = [[0.0, -6.42, 0.80, 0.036], [-1.6, -5.0, 0.66, 0.027], [1.15, -6.05, 0.62, 0.024], [0.95, -13.2, 0.74, 0.04]];
const HOODOOS = { at: [-0.95, -5.0], radius: 0.3, count: 24 };

// ───────────────────────────── stratigraphy ─────────────────────────────
function makeStrata() {
  let bot = 0;
  return MESA_WIDE_STRATA.map((L) => { const o = { ...L, bot, lin: E.color(L.col), cross: L.cross || 0 }; bot = L.top; return o; });
}
function layerAt(layers, s) { for (const L of layers) if (s <= L.top) return L; return layers[layers.length - 1]; }

// ───────────────────────────── paths (canyons) ─────────────────────────────
function samplePath(pts, stepNear, stepFar) {
  const out = [], n = pts.length;
  for (let i = 0; i < n - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(n - 1, i + 2)];
    const len = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
    const zz = Math.max(p1[1], p2[1]), step = zz > -24 ? stepNear : stepFar;
    const per = Math.max(2, Math.ceil(len / step));
    for (let s = 0; s < per; s++) {
      const t = s / per, t2 = t * t, t3 = t2 * t;
      out.push([0, 1].map((k) => 0.5 * (2 * p1[k] + (-p0[k] + p2[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t3)));
    }
  }
  out.push(pts[n - 1].slice());
  return out;
}
/** Segment buckets for fast "distance to this canyon" queries (only within R matters). */
function pathIndex(path, R = 0.55, cell = 0.5) {
  const arc = [0];
  for (let i = 1; i < path.length; i++) arc.push(arc[i - 1] + Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]));
  const map = new Map(), key = (i, j) => i * 100003 + j;
  for (let k = 0; k < path.length - 1; k++) {
    const a = path[k], b = path[k + 1];
    const i0 = Math.floor((Math.min(a[0], b[0]) - R) / cell), i1 = Math.floor((Math.max(a[0], b[0]) + R) / cell);
    const j0 = Math.floor((Math.min(a[1], b[1]) - R) / cell), j1 = Math.floor((Math.max(a[1], b[1]) + R) / cell);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const q = key(i, j); let l = map.get(q); if (!l) map.set(q, (l = [])); l.push(k); }
  }
  const query = (x, z) => {
    const l = map.get(key(Math.floor(x / cell), Math.floor(z / cell)));
    let best = R, bs = 0, bk = -1;
    if (l) for (const k of l) {
      const a = path[k], b = path[k + 1], ex = b[0] - a[0], ez = b[1] - a[1], L2 = ex * ex + ez * ez || 1e-9;
      const u = cl(((x - a[0]) * ex + (z - a[1]) * ez) / L2), px = a[0] + ex * u - x, pz = a[1] + ez * u - z, d = Math.hypot(px, pz);
      if (d < best) { best = d; bs = arc[k] + (arc[k + 1] - arc[k]) * u; bk = k; }
    }
    return { d: best, s: bs, k: bk };
  };
  return { path, arc, query };
}

// ───────────────────────────── landforms (rim meshes) ─────────────────────────────
function makeForm(n, prof, [cx, cz, rx, rz, rot, summit, wob], i, eye) {
  const f = { cx, cz, rx, rz, rot, summit, wob, i, c: Math.cos(rot), s: Math.sin(rot) };
  f.Wt = prof.W(summit);
  f.wToe = prof.W(MESA_WIDE_DIMS.toe);
  f.dOut = f.wToe - f.Wt;
  const perimK = 15 * Math.sqrt((rx * rx + rz * rz) / 2);   // alcove noise frequency: ~0.067 wavelength along the rim
  f.R = (a) => {
    const ca = Math.cos(a), sa = Math.sin(a);
    const re = 1 / Math.sqrt((ca / rx) ** 2 + (sa / rz) ** 2);
    const w = 1 + wob * n.fbm2(ca * 1.4 + i * 5.3, sa * 1.4 - i * 2.1, { octaves: 3 }) + wob * 0.35 * n.simplex2(ca * 4.1 + i, sa * 4.1);
    const alc = 0.011 * n.fbm2(ca * perimK + i * 3.7, sa * perimK - i, { octaves: 3 }) * (rx > 0.05 ? 1 : 0.3);
    return Math.max(0.006, re * w + alc);
  };
  f.g = (a) => { const e = 0.004, R = f.R(a), dR = (f.R(a + e) - f.R(a - e)) / (2 * e); return Math.min(2.0, Math.sqrt(1 + (dR / R) ** 2)); };
  f.reach = Math.max(rx, rz) * (1 + wob * 1.4) + 0.012 + (-f.dOut) * 2.0;   // bounding radius
  f.dist = Math.hypot(cx - eye[0], cz - eye[2]);
  /** height of this landform at x, z (null outside its footprint) */
  f.height = (x, z) => {
    const dx = x - cx, dz = z - cz;
    if (dx * dx + dz * dz > f.reach * f.reach) return null;
    const lx = dx * f.c + dz * f.s, lz = -dx * f.s + dz * f.c, r = Math.hypot(lx, lz), a = Math.atan2(lz, lx);
    const R = f.R(a);
    if (r <= R) return summit;
    const d = -(r - R) / f.g(a);
    if (d < f.dOut) return null;
    return prof.P(f.Wt + d);
  };
  return f;
}

/**
 * Generic rim mesh: rows of vertices along a rim curve (rimAt(j) → {x, z, ox, oz}: rim point and outward offset per
 * unit of profile distance), rings at the profile knots outside the rim, a crease (duplicated row) where the profile
 * bends sharply (hard faces, ledges, the summit edge), then the summit filled inward (innerAt(j, u)).
 * uv = (cover placeholder, ambient occlusion); colours / cover are filled later from the normals.
 */
function buildRimMesh({ N, closed, rimAt, innerAt, centre, summit, Wt, dOut, prof, lod, n, summitNoise = 0.0025 }) {
  const K = prof.knots;
  const rings = [{ d: dOut, h: prof.P(Wt + dOut) }];
  const stride = lod >= 2 ? 3 : lod >= 1 ? 2 : 1;
  let soft = 0;
  for (let k = 0; k < K.length; k++) {
    const w = K[k][0], y = K[k][1];
    if (w <= Wt + dOut + 1e-6 || w >= Wt - 1e-6) continue;
    const prev = K[k - 1], next = K[k + 1];
    const s0 = prev ? Math.atan2(y - prev[1], w - prev[0]) : 0, s1 = next ? Math.atan2(next[1] - y, next[0] - w) : 0;
    const crease = Math.abs(s0 - s1) > 0.45;
    if (!crease && (soft++ % stride)) continue;
    rings.push({ d: w - Wt, h: y });
  }
  rings.push({ d: 0, h: summit });
  // creases + AO (sky blocked by the wall above, inward only)
  for (let r = 0; r < rings.length; r++) {
    const a = rings[r - 1], b = rings[r], c = rings[r + 1] || { d: b.d + 0.05, h: b.h };
    const s0 = a ? Math.atan2(b.h - a.h, b.d - a.d) : Math.atan2(c.h - b.h, c.d - b.d), s1 = Math.atan2(c.h - b.h, c.d - b.d);
    b.crease = r > 0 && Math.abs(s0 - s1) > 0.45;
    let occ = 0;
    for (let q = r + 1; q < rings.length; q++) { const dd = rings[q].d - b.d; if (dd > 0.4) break; occ = Math.max(occ, (rings[q].h - b.h) / Math.hypot(rings[q].h - b.h, dd)); }
    b.ao = 1 - 0.42 * Math.max(0, occ);
  }
  const rows = [];
  for (const r of rings) { rows.push({ kind: 'slope', d: r.d, h: r.h, ao: r.ao, dup: false }); if (r.crease) rows.push({ kind: 'slope', d: r.d, h: r.h, ao: r.ao, dup: true }); }
  rows[rows.length - 1].ao = 1;
  const US = lod >= 2 ? [0.06, 0.4, 0.8] : [0.03, 0.15, 0.4, 0.7, 0.9];
  for (const u of US) rows.push({ kind: 'summit', u, h: summit, ao: 1, dup: false });
  const RIM = []; for (let j = 0; j < N; j++) RIM.push(rimAt(j));
  const P = [], I = [];
  for (const row of rows) {
    for (let j = 0; j < N; j++) {
      const q = RIM[j];
      let x, z, y = row.h;
      if (row.kind === 'slope') { x = q.x - q.ox * row.d; z = q.z - q.oz * row.d; }
      else { [x, z] = innerAt(j, row.u, q); y += summitNoise * n.fbm2(x * 9, z * 9, { octaves: 2 }) * sm(0, 0.05, row.u); }
      P.push(x, y, z);
    }
  }
  const NJ = closed ? N : N - 1;
  for (let r = 0; r < rows.length - 1; r++) {
    if (rows[r + 1].dup) continue;
    const a0 = r * N, b0 = (r + 1) * N;
    for (let j = 0; j < NJ; j++) {
      const j1 = (j + 1) % N;
      I.push(a0 + j, a0 + j1, b0 + j1, a0 + j, b0 + j1, b0 + j);
    }
  }
  if (closed && centre) {
    const c = P.length / 3, last = (rows.length - 1) * N;
    P.push(centre[0], summit + summitNoise * n.fbm2(centre[0] * 9, centre[1] * 9, { octaves: 2 }), centre[1]);
    for (let j = 0; j < N; j++) I.push(last + j, last + (j + 1) % N, c);
  }
  const AO = new Float32Array(P.length / 3).fill(1);
  rows.forEach((row, r) => { for (let j = 0; j < N; j++) AO[r * N + j] = row.ao; });
  // outward + up: every face of a landform has a normal with positive dot against this
  const Pf = new Float32Array(P), If = new Uint32Array(I);
  const want = (a) => {
    const x = Pf[a * 3], z = Pf[a * 3 + 2];
    if (closed && centre) { const dx = x - centre[0], dz = z - centre[1], l = Math.hypot(dx, dz) || 1; return [dx / l, 0.55, dz / l]; }
    return [0, 0.55, 1];
  };
  MS.orient(Pf, If, (a, b, c) => { const p = want(a), q = want(b), r = want(c); return [p[0] + q[0] + r[0], p[1] + q[1] + r[1], p[2] + q[2] + r[2]]; });
  const m = MS.rawMesh(Pf, new Float32Array(Pf.length), new Float32Array(Pf.length / 3 * 2), new Float32Array(Pf.length), If);
  E.computeNormals(m);
  m._ao = AO;
  return m;
}

// ───────────────────────────── the world shape ─────────────────────────────
function makeWideShape(seed, eye) {
  const n = E.makeNoise(seed), D = MESA_WIDE_DIMS, layers = makeStrata(), prof = MS.makeProfile(layers, D.bed);
  const main = pathIndex(samplePath(MESA_WIDE_RIVER, 0.035, 0.15));
  const tribs = TRIBS.map((t) => ({ ...t, idx: pathIndex(samplePath(t.pts, 0.03, 0.12)) }));
  const floorHalf = (x, z) => 0.046 + 0.01 * n.fbm2(x * 2.2 + 4, z * 2.2, { octaves: 2 });
  // distant laccolith mountains behind the escarpment
  const DOMES = [[-46, -235, 30, 4.6], [30, -260, 36, 5.6], [-8, -300, 26, 3.8], [72, -230, 24, 3.2]];
  const bench = (x, z) => {
    let g = D.bench + 0.004 * n.fbm2(x * 3 + 8, z * 3, { octaves: 3 }) - 0.005 * Math.max(0, n.fbm2(x * 4.5 + 1.3, z * 4.5 + 9, { octaves: 2 }) - 0.2);
    g += 0.016 * n.fbm2(x * 0.32 + 2, z * 0.32 - 7, { octaves: 3 }) - 0.03 * sm(0.05, 0.45, n.fbm2(x * 0.18 - 6, z * 0.18 + 2, { octaves: 3 }));
    if (z < -150) for (const [mx, mz, r, h] of DOMES) {
      const q = ((x - mx) ** 2 + ((z - mz) * 1.3) ** 2) / (r * r);
      if (q < 1.6) g += h * Math.exp(-q * 2.2) * (0.75 + 0.25 * n.fbm2(x * 0.06, z * 0.06, { octaves: 4 }));
    }
    return g;
  };
  // the overlook: the camera stands above a terrace of the dark-red sandstone; its rim runs across the lower part of
  // the frame (bays and promontories), and we look over it onto the plain and the bends
  const look = { summit: 0.8, Wt: prof.W(0.8) };
  look.ze = (x) => eye[2] - 2.3 + 0.32 * n.fbm2(x * 0.55 + 4.4, 0.3, { octaves: 3 }) + 0.5 * sm(0.3, 1.4, Math.abs(x + 0.15)) * (x < 0 ? 0.6 : 1) - 0.18 * Math.exp(-(((x + 0.55) / 0.3) ** 2));
  look.height = (x, z) => {
    const ze = look.ze(x), e = 0.02, dz = (look.ze(x + e) - look.ze(x - e)) / (2 * e), g = Math.min(2.5, Math.sqrt(1 + dz * dz));
    const alc = 0.008 * n.fbm2(x * 15 + 1, z * 15, { octaves: 3 });
    const d = (z - ze) / g + alc;
    // bare slickrock on top: low domes and pans make the cross-bedding show as contour bands
    return d >= 0 ? look.summit - 0.016 * sm(0, 0.12, d) * (0.6 + 0.4 * n.fbm2(x * 2.4, z * 2.4, { octaves: 3 })) + 0.004 * n.fbm2(x * 9, z * 9, { octaves: 2 }) : prof.P(look.Wt + d);
  };
  /** heightfield: plain + canyon + side canyons + the overlook (landforms are separate meshes) */
  const sample = (x, z) => {
    let y = bench(x, z), inCanyon = 0;
    if (z > eye[2] - 3.4) { const h = look.height(x, z); if (h > y) { y = h; inCanyon = h > D.bench + 0.25 ? 3 : 0; } }
    const cy = main.query(x, z), F = floorHalf(x, z);
    const c = cy.d + 0.009 * n.fbm2(x * 13 - 2, z * 13 + 5, { octaves: 3 });
    const hc = c < F ? D.bed - 0.009 * (1 - (c / F) ** 2) : prof.P(c - F);
    if (hc < y) { y = hc; inCanyon = 1; }
    for (const t of tribs) {
      const q = t.idx.query(x, z);
      if (q.d >= 0.5) continue;
      const ct = q.d + 0.008 * n.fbm2(x * 14 + 3, z * 14, { octaves: 2 });
      const h2 = ct < t.F ? t.floor - 0.004 * (1 - (ct / t.F) ** 2) : Math.max(t.floor, prof.P(ct - t.F));
      if (h2 < y) { y = h2; inCanyon = Math.max(inCanyon, 2); }
    }
    return { y, c, F, cs: cy.s, inCanyon };
  };

  // landforms: heroes + procedural buttes / mesas across the plain
  const forms = HERO_FORMS.map((d, i) => makeForm(n, prof, d, i, eye));
  const clear = (x, z, r) => {
    for (const f of forms) if (Math.hypot(f.cx - x, f.cz - z) < f.reach + r + 0.15) return false;
    // keep off the canyons (sample a ring of points at the footprint radius)
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2, px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
      if (main.query(px, pz).d < 0.42) return false;
      for (const t of tribs) if (t.idx.query(px, pz).d < 0.36) return false;
    }
    return main.query(x, z).d >= 0.42;
  };
  const rnd = E.makeNoise(seed + 101).rand;
  let tries = 0;
  for (let placed = 0; tries < 4000 && placed < 40; tries++) {
    const d = 11 + Math.pow(rnd(), 1.1) * 80, z = eye[2] - d;
    const half = d * 0.48 + 1.5, x = (rnd() * 2 - 1) * half;
    // keep the middle of the cover strip clear near the hero so the bends read
    if (Math.abs(x) < 0.15 * d && d < 18) continue;
    const kind = rnd(), sc = 0.75 + d * 0.016;
    let rx, rz, summit;
    if (kind < 0.3) { rx = (0.7 + rnd() * 1.4) * sc; rz = rx * (0.3 + rnd() * 0.3); summit = [0.875, 0.93, 0.985, 0.985][Math.floor(rnd() * 4)]; }   // mesa
    else if (kind < 0.62) { rx = (0.13 + rnd() * 0.22) * sc; rz = rx * (0.65 + rnd() * 0.35); summit = [0.835, 0.875, 0.93, 0.985, 0.985][Math.floor(rnd() * 5)]; }   // butte
    else if (kind < 0.82) { rx = (0.25 + rnd() * 0.5) * sc; rz = rx * (0.5 + rnd() * 0.4); summit = [0.69, 0.706, 0.835][Math.floor(rnd() * 3)]; }   // low, eroded
    else { rx = (0.05 + rnd() * 0.12) * sc; rz = rx * (0.7 + rnd() * 0.3); summit = 0.5 + rnd() * 0.06; }   // badland mound
    const f = makeForm(n, prof, [x, z, rx, rz, rnd() * 3.1, summit, 0.09 + rnd() * 0.07], 20 + placed, eye);
    if (!clear(x, z, f.reach)) continue;
    forms.push(f); placed++;
  }

  // the escarpment: a long white-cliff plateau across the far plain, notched where the river comes through
  const esc = {
    summit: 1.30, Wt: prof.W(1.30), x0: -62, x1: 62,
    ze: (x) => -92 + 7 * n.fbm2(x * 0.028, 3.3, { octaves: 3 }) - 9 * sm(0.25, 0.6, n.fbm2(x * 0.05 + 9, 1.1, { octaves: 2 })) - 1.4 * n.fbm2(x * 0.12, 1.7, { octaves: 2 })
      - 30 * Math.exp(-(((x - 1.7) / 3.6) ** 2)) - 6 * Math.exp(-(((x + 30) / 6) ** 2)) - 5 * Math.exp(-(((x - 34) / 5) ** 2)),
  };
  esc.dOut = prof.W(D.toe) - esc.Wt;
  esc.height = (x, z) => {
    if (x < esc.x0 || x > esc.x1 || z > -78) return null;
    const ze = esc.ze(x), e = 0.05, dz = (esc.ze(x + e) - esc.ze(x - e)) / (2 * e), g = Math.min(2.5, Math.sqrt(1 + dz * dz));
    if (z <= ze) return esc.summit;
    const d = -(z - ze) / g;
    return d < esc.dOut ? null : prof.P(esc.Wt + d);
  };

  // landform buckets for surface queries
  const fmap = new Map(), FC = 2, fkey = (i, j) => i * 100003 + j;
  for (const f of forms) {
    for (let i = Math.floor((f.cx - f.reach) / FC); i <= Math.floor((f.cx + f.reach) / FC); i++)
      for (let j = Math.floor((f.cz - f.reach) / FC); j <= Math.floor((f.cz + f.reach) / FC); j++) { const q = fkey(i, j); let l = fmap.get(q); if (!l) fmap.set(q, (l = [])); l.push(f); }
  }
  const formHeight = (x, z) => {
    let best = null, which = null;
    const l = fmap.get(fkey(Math.floor(x / FC), Math.floor(z / FC)));
    if (l) for (const f of l) { const h = f.height(x, z); if (h != null && (best == null || h > best)) { best = h; which = f; } }
    const he = esc.height(x, z);
    if (he != null && (best == null || he > best)) { best = he; which = esc; }
    return best == null ? null : { y: best, form: which };
  };
  /** the visible surface (heightfield or a landform above it) */
  const surface = (x, z) => {
    const t = sample(x, z), f = formHeight(x, z);
    if (f && f.y > t.y) return { y: f.y, form: f.form, t };
    return { y: t.y, form: null, t };
  };
  return { n, layers, prof, main, tribs, floorHalf, sample, forms, esc, formHeight, surface, bench, look };
}

// ───────────────────────────── cover (sand, talus, wash): the block's rules ─────────────────────────────
function coverOf(shape, pal, x, z, s, ny, opts) {
  const L = shape.layers, n = shape.n, D = MESA_WIDE_DIMS;
  const sand = opts.sand, soil = opts.soil;
  const n1 = n.fbm2(x * 7 + 1.7, z * 7, { octaves: 3 }), n2 = n.value2(x * 31, z * 31);
  const lay = layerAt(L, s);
  let cov = 0, col = sand;
  if (ny > 0.9) {
    const summit = s > D.bench + 0.06;
    const slick = summit ? 1 : sm(0.18, -0.12, n.fbm2(x * 2.2 - 5, z * 2.2 + 3, { octaves: 3 }));
    cov = (summit ? 0.45 : 0.9) * sm(0.9, 0.97, ny) * cl(0.75 + n1 * 0.9) * (0.25 + 0.75 * slick);
    col = mix3(sand, soil, cl(0.5 + n1 * 1.4) * 0.7);
  }
  if (!lay.hard && ny <= 0.95 && ny > 0.42) {
    let above = null;
    for (const q of L) if (q.bot >= lay.top - 1e-6 && q.hard) { above = q; break; }
    const rub = mix3(lay.lin, above ? above.lin : lay.lin, 0.55).map((v) => v * (0.8 + 0.14 * n2));
    const tc = sm(0.42, 0.62, ny) * (1 - sm(0.9, 0.95, ny)) * cl(0.55 + n1);
    if (tc > cov * 0.8) { col = mix3(col, rub, cl(tc / Math.max(1e-3, tc + cov * 0.5))); cov = Math.max(cov, tc * 0.78); }
  }
  return [cov, col];
}

// ───────────────────────────── heightfield on a frustum-shaped grid ─────────────────────────────
function buildTerrainWide(shape, pal, eye, { dmin = 0.9, dmax = 420, cols = 600, tanH = 0.43, margin = 0.25, near = 0.00068, far = 0.0135 } = {}) {
  const ds = [];
  for (let d = dmin; d < dmax; d += Math.max(0.0032, Math.min(near * d * d, far * d))) ds.push(d);
  ds.push(dmax);
  const rows = ds.length - 1, C = cols, NV = (rows + 1) * (C + 1);
  const P = new Float32Array(NV * 3), S = new Float32Array(NV), INC = new Uint8Array(NV), CD = new Float32Array(NV), FH = new Float32Array(NV);
  let k = 0;
  for (let j = 0; j <= rows; j++) {
    const d = ds[j], z = eye[2] - d, half = d * tanH + margin + (d > 140 ? d * 0.25 : 0);
    for (let i = 0; i <= C; i++, k++) {
      const x = eye[0] - half + (2 * half * i) / C, q = shape.sample(x, z);
      P[k * 3] = x; P[k * 3 + 1] = q.y; P[k * 3 + 2] = z; S[k] = q.y; INC[k] = q.inCanyon; CD[k] = q.c; FH[k] = q.F;
    }
  }
  // normals from neighbour differences (rows are not aligned in x, so use the 3-D vectors)
  const NR = new Float32Array(NV * 3);
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= C; i++) {
    const k0 = j * (C + 1) + i;
    const kl = j * (C + 1) + Math.max(0, i - 1), kr = j * (C + 1) + Math.min(C, i + 1);
    const kd = Math.max(0, j - 1) * (C + 1) + i, ku = Math.min(rows, j + 1) * (C + 1) + i;
    const ax = P[kr * 3] - P[kl * 3], ay = P[kr * 3 + 1] - P[kl * 3 + 1], az = P[kr * 3 + 2] - P[kl * 3 + 2];
    const bx = P[ku * 3] - P[kd * 3], by = P[ku * 3 + 1] - P[kd * 3 + 1], bz = P[ku * 3 + 2] - P[kd * 3 + 2];
    let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
    if (ny < 0) { nx = -nx; ny = -ny; nz = -nz; }
    const l = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
    NR[k0 * 3] = nx / l; NR[k0 * 3 + 1] = ny / l; NR[k0 * 3 + 2] = nz / l;
  }
  // horizon AO in index space, distances from the real positions (canyon interiors and cliff feet darken)
  const AO = new Float32Array(NV);
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]], steps = [1, 2, 4, 7, 12, 19, 30, 46, 70];
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= C; i++) {
    const k0 = j * (C + 1) + i, y0 = P[k0 * 3 + 1], x0 = P[k0 * 3], z0 = P[k0 * 3 + 2];
    let occ = 0;
    for (const [ui, uj] of dirs) {
      let best = 0;
      for (const st of steps) {
        const ii = i + ui * st, jj = j + uj * st;
        if (ii < 0 || jj < 0 || ii > C || jj > rows) break;
        const q = jj * (C + 1) + ii, ex = P[q * 3] - x0, ez = P[q * 3 + 2] - z0, hd2 = ex * ex + ez * ez;
        if (hd2 > 0.1156) break;
        const dy = P[q * 3 + 1] - y0;
        if (dy > 0) { const o = dy / Math.sqrt(dy * dy + hd2); if (o > best) best = o; }
      }
      occ += best;
    }
    AO[k0] = 1 - 0.62 * occ / 8;
  }
  // cover
  const U = new Float32Array(NV * 2), Cc = new Float32Array(NV * 3);
  const opt = { sand: E.color(pal.sand), soil: E.color(pal.soil) }, wash = E.color(pal.wash);
  for (let q = 0; q < NV; q++) {
    const x = P[q * 3], z = P[q * 3 + 2], ny = NR[q * 3 + 1];
    let [cov, col] = coverOf(shape, pal, x, z, S[q], ny, opt);
    if (INC[q] === 1 && CD[q] < FH[q] + 0.012) { col = wash; cov = 0.9 * sm(0.75, 0.92, ny); }
    if (INC[q] === 3) cov = (0.75 * sm(0.12, 0.5, shape.n.fbm2(x * 3.3 + 7, z * 3.3, { octaves: 3 })) + 0.05) * sm(0.9, 0.97, ny);   // overlook: bare slickrock, sand in pockets
    if (INC[q] === 2 && ny > 0.9) { col = mix3(opt.sand, [0.62, 0.45, 0.33], 0.4); cov = Math.max(cov, 0.85); }   // pale sand in the dry washes
    U[q * 2] = cov; U[q * 2 + 1] = AO[q];
    Cc[q * 3] = col[0]; Cc[q * 3 + 1] = col[1]; Cc[q * 3 + 2] = col[2];
  }
  const I = new Uint32Array(rows * C * 6);
  let t = 0;
  for (let j = 0; j < rows; j++) for (let i = 0; i < C; i++) {
    const a = j * (C + 1) + i, b = a + 1, c = a + C + 2, d = a + C + 1;
    if (Math.abs(P[b * 3 + 1] - P[d * 3 + 1]) < Math.abs(P[a * 3 + 1] - P[c * 3 + 1])) { I[t++] = a; I[t++] = b; I[t++] = d; I[t++] = b; I[t++] = c; I[t++] = d; }
    else { I[t++] = a; I[t++] = b; I[t++] = c; I[t++] = a; I[t++] = c; I[t++] = d; }
  }
  MS.orient(P, I, () => [0, 1, 0]);
  return { mesh: MS.rawMesh(P, NR, U, Cc, I), rows, cols: C };
}

/** All landforms (+ the escarpment) as rim meshes, coloured by the cover rules, in one mesh. */
function buildForms(shape, pal, eye) {
  const { prof, n } = shape, parts = [];
  const opt = { sand: E.color(pal.sand), soil: E.color(pal.soil) };
  const finish = (m) => {
    const P = m.positions, Nn = m.normals, nv = P.length / 3;
    for (let k = 0; k < nv; k++) {
      const x = P[k * 3], y = P[k * 3 + 1], z = P[k * 3 + 2];
      const [cov, col] = coverOf(shape, pal, x, z, y, Nn[k * 3 + 1], opt);
      m.uvs[k * 2] = cov; m.uvs[k * 2 + 1] = m._ao[k];
      m.colors[k * 3] = col[0]; m.colors[k * 3 + 1] = col[1]; m.colors[k * 3 + 2] = col[2];
    }
    parts.push(m);
  };
  for (const f of shape.forms) {
    const cell = Math.max(0.0055, f.dist * 0.00105);
    const perim = 2 * Math.PI * Math.sqrt((f.rx * f.rx + f.rz * f.rz) / 2) * (1 + f.wob);
    const N = Math.max(40, Math.min(900, Math.ceil(perim / cell)));
    const lod = f.dist > 40 ? 2 : f.dist > 18 ? 1 : 0;
    const rim = [];
    for (let j = 0; j < N; j++) {
      const a = (j / N) * Math.PI * 2, R = f.R(a), g = f.g(a), ca = Math.cos(a), sa = Math.sin(a);
      const dx = ca * f.c - sa * f.s, dz = ca * f.s + sa * f.c;
      rim.push({ x: f.cx + dx * R, z: f.cz + dz * R, ox: dx * g, oz: dz * g });
    }
    finish(buildRimMesh({ N, closed: true, rimAt: (j) => rim[j], centre: [f.cx, f.cz], innerAt: (j, u, q) => [f.cx + (q.x - f.cx) * (1 - u), f.cz + (q.z - f.cz) * (1 - u)],
      summit: f.summit, Wt: f.Wt, dOut: f.dOut, prof, lod, n }));
  }
  // escarpment: x from x0 to x1; cells sized for ~90 units away, finer in the notch
  const e = shape.esc, xs = [];
  for (let x = e.x0; x <= e.x1; ) { xs.push(x); x += Math.abs(x - 1.7) < 12 ? 0.07 : 0.11 + Math.abs(x) * 0.0016; }
  const D = 0.05;
  const rimE = xs.map((x) => { const ze = e.ze(x), dz = (e.ze(x + D) - e.ze(x - D)) / (2 * D), g = Math.min(2.5, Math.sqrt(1 + dz * dz)); return { x, z: ze, ox: 0, oz: g }; });
  finish(buildRimMesh({ N: xs.length, closed: false, rimAt: (j) => rimE[j], innerAt: (j, u, q) => [q.x, q.z - u * u * 170], summit: e.summit, Wt: e.Wt, dOut: e.dOut, prof, lod: 1, n, summitNoise: 0.01 }));
  return MS.concatMeshes(parts);
}

// ───────────────────────────── rocks: spires, hoodoos, fallen blocks ─────────────────────────────
function buildRocksWide(shape, eye, seed) {
  const rng = E.makeNoise(seed + 71), rand = rng.rand, parts = [], L = shape.layers;
  const col = { layers: L, dipAt: () => 0 };
  SPIRES.forEach(([x, z, summit, rad], i) => {
    const s = shape.surface(x, z).y;
    parts.push(MS.buildColumn(col, rng, i + 1, x, z, s - 0.02, summit, rad, true));
  });
  const hood = [];
  let nh = 0;
  for (let tries = 0; tries < 6000 && nh < HOODOOS.count; tries++) {
    const a = rand() * Math.PI * 2, rr = Math.sqrt(rand()) * HOODOOS.radius;
    const x = HOODOOS.at[0] + Math.cos(a) * rr * 1.3, z = HOODOOS.at[1] + Math.sin(a) * rr * 0.8;
    const p = probe(shape, x, z);
    if (!p || p.ny < 0.9 || p.t.inCanyon || p.form || p.t.c < 0.4) continue;
    if (hood.some((q) => Math.hypot(q[0] - x, q[1] - z) < 0.1)) continue;
    hood.push([x, z]);
    const members = 1 + Math.floor(rand() * 3), dir = rand() * 6.28;
    for (let m = 0; m < members && nh < HOODOOS.count; m++, nh++) {
      const off = m * (0.014 + 0.01 * rand()), mx = x + Math.cos(dir) * off, mz = z + Math.sin(dir) * off;
      const q = shape.surface(mx, mz);
      const rad = 0.017 + 0.012 * rand(), h = rad * (2.6 + 2.6 * rand()) * (m ? 0.75 : 1);
      parts.push(MS.buildColumn(col, rng, 10 + nh, mx, mz, q.y - 0.008, q.y + h, rad, rand() < 0.85));
    }
  }
  // a few lone hoodoos / pinnacles scattered on the plain near the hero (they read as tiny posts further away)
  for (let k = 0, tries = 0; k < 12 && tries < 3000; tries++) {
    const z = eye[2] - 3.4 - rand() * 9, x = (rand() * 2 - 1) * (0.45 * (eye[2] - z));
    const p = probe(shape, x, z);
    if (!p || p.ny < 0.92 || p.t.inCanyon || p.form || p.t.c < 0.45 || p.y > 0.5) continue;
    const rad = 0.014 + 0.01 * rand(), h = rad * (2.6 + 2.2 * rand());
    parts.push(MS.buildColumn(col, rng, 60 + k, x, z, p.y - 0.008, p.y + h, rad, rand() < 0.8)); k++;
  }
  // fallen blocks: on talus below hard beds (landforms and canyon walls) and along the canyon floor, near the camera
  const blocks = [];
  const pick = () => {
    if (rand() < 0.55) {   // around a nearby landform
      const near = shape.forms.filter((f) => f.dist < 16);
      const f = near[Math.floor(rand() * near.length)];
      const a = rand() * 6.28, r = (Math.max(f.rx, f.rz)) * (0.8 + rand() * 0.6) + rand() * -f.dOut;
      return [f.cx + Math.cos(a) * r, f.cz + Math.sin(a) * r];
    }
    const z = eye[2] - 1.6 - rand() * 12, x = (rand() * 2 - 1) * 0.45 * (eye[2] - z);
    return [x, z];
  };
  for (let tries = 0; tries < 60000 && blocks.length < 520; tries++) {
    const [x, z] = pick();
    const d = eye[2] - z;
    if (d < 1.6 || Math.abs(x) > d * 0.45 + 0.3) continue;
    const p = probe(shape, x, z); if (!p) continue;
    const lay = layerAt(L, p.y);
    const talus = !lay.hard && p.ny > 0.45 && p.ny < 0.9;
    const floor = p.t.inCanyon === 1 && !p.form && p.t.c > p.t.F * 0.95 && p.t.c < p.t.F + 0.03 && p.ny > 0.6;
    const foot = p.ny > 0.9 && rand() < 0.03;
    if (!talus && !floor && !foot) continue;
    if (talus && rand() > 0.55) continue;
    if (rand() > 4 / d) continue;   // thin out with distance
    let src = null;
    for (const q of L) if (q.bot >= lay.top - 1e-6 && q.hard) { src = q; break; }
    const big = rand() < 0.12;
    const rad = (big ? 0.012 + 0.012 * rand() : 0.004 + 0.006 * rand()) * (floor ? 0.8 : 1) * (1 + d * 0.02);
    const c = (src || lay).lin.map((v) => v * (0.62 + 0.3 * rand()));
    const m = E.icosphere({ radius: rad, detail: d < 5 ? 1 : 0, flat: true, displace: (v) => 0.28 * rng.simplex3(v[0] * 2.2 + blocks.length * 1.7, v[1] * 2.2, v[2] * 2.2) });
    E.paintMesh(m, c);
    blocks.push(E.transformMesh(m, E.mat4.trs([x, p.y + rad * 0.2, z], [rand() * 3, rand() * 6.28, rand() * 3], [1.25, 0.75, 1])));
  }
  return { columns: MS.concatMeshes(parts), blocks: MS.concatMeshes(blocks), hoodoos: nh };
}

/** Surface + slope at x, z (finite differences over the combined surface). */
function probe(shape, x, z) {
  const c = shape.surface(x, z), e = 0.004;
  const gx = (shape.surface(x + e, z).y - shape.surface(x - e, z).y) / (2 * e), gz = (shape.surface(x, z + e).y - shape.surface(x, z - e).y) / (2 * e);
  return { y: c.y, ny: 1 / Math.hypot(gx, 1, gz), form: c.form, t: c.t };
}

// ───────────────────────────── scrub: juniper + sage, thinning with distance ─────────────────────────────
function buildScrubWide(shape, pal, eye, seed) {
  const rng = E.makeNoise(seed + 13), rand = rng.rand, parts = [], picks = [];
  const ico = [0, 1].map((dt) => [0, 1, 2, 3].map((v) => E.icosphere({ radius: 1, detail: dt, displace: (u) => 0.3 * rng.simplex3(u[0] * 2.6 + v * 3, u[1] * 2.6, u[2] * 2.6) })));
  const ok = (x, z, minNy) => {
    const p = probe(shape, x, z);
    if (!p || p.ny < minNy) return null;
    if (!p.form && p.t.inCanyon === 1 && p.t.c < p.t.F + 0.01) return null;
    if (Math.hypot(x - HOODOOS.at[0], (z - HOODOOS.at[1]) * 1.4) < 0.12) return null;
    return p;
  };
  const place = (m, M, tone) => {
    const P = m.positions, Nn = m.normals, nv = P.length / 3, out = { positions: new Float32Array(nv * 3), normals: new Float32Array(nv * 3), uvs: new Float32Array(nv * 2), colors: new Float32Array(nv * 3), indices: m.indices };
    for (let k = 0; k < nv; k++) {
      const p = E.mat4.transformPoint(M, [P[k * 3], P[k * 3 + 1], P[k * 3 + 2]]);
      out.positions.set(p, k * 3);
      // scale-only-ish transforms: normals rotate with the matrix (good enough for blobs)
      const nx = M[0] * Nn[k * 3] + M[4] * Nn[k * 3 + 1] + M[8] * Nn[k * 3 + 2], ny = M[1] * Nn[k * 3] + M[5] * Nn[k * 3 + 1] + M[9] * Nn[k * 3 + 2], nz = M[2] * Nn[k * 3] + M[6] * Nn[k * 3 + 1] + M[10] * Nn[k * 3 + 2];
      const l = Math.hypot(nx, ny, nz) || 1;
      out.normals[k * 3] = nx / l; out.normals[k * 3 + 1] = ny / l; out.normals[k * 3 + 2] = nz / l;
      const sh = 0.7 + 0.45 * cl(ny / l * 0.5 + 0.5);
      out.colors[k * 3] = tone[0] * sh; out.colors[k * 3 + 1] = tone[1] * sh; out.colors[k * 3 + 2] = tone[2] * sh;
    }
    out.bounds = E.computeBounds(out.positions);
    parts.push(out);
  };
  // junipers: from the foreground out to ~30 units, density falling with distance (dots of dark green far away)
  let nJ = 0;
  for (let tries = 0; tries < 60000 && nJ < 950; tries++) {
    const d = 1.6 + Math.pow(rand(), 1.6) * 28, z = eye[2] - d;
    const x = (rand() * 2 - 1) * (d * 0.45 + 0.3);
    if (rand() > 2.2 / d) continue;
    if (rng.fbm2(x * 2.3 + 4, z * 2.3, { octaves: 3 }) < 0.12 + 0.1 * rand()) continue;   // loose groves, open ground between
    const p = ok(x, z, 0.9); if (!p) continue;
    if (picks.some((q) => Math.abs(q[0] - x) < 0.06 && Math.abs(q[1] - z) < 0.06)) continue;
    picks.push([x, z]); nJ++;
    const sc = 1;
    const h = (0.026 + 0.026 * rand()) * sc, lean = (rand() - 0.5) * 0.4, yaw = rand() * 6.28;
    const tone = mix3(E.color(pal.juniper), E.color(pal.juniperDry), rand() * 0.6).map((v) => v * (0.62 + 0.22 * rand()));
    const M = E.mat4.trs([x, p.y, z], [0, yaw, 0], [1, 1, 1]);
    if (d < 8) {
      const trunkPts = [[0, -0.004, 0], [0.002, h * 0.25, 0.001], [lean * h * 0.4, h * 0.5, 0.002], [lean * h * 0.6 + 0.003, h * 0.62, -0.002]];
      const trunk = E.loft(trunkPts, { radius: (u) => 0.0032 * (1 - 0.6 * u), radialSegments: 5, segments: 8, caps: false });
      E.paintMesh(trunk, pal.bark);
      parts.push(E.transformMesh(trunk, M));
    }
    const nb = d < 12 ? 3 + Math.floor(rand() * 3) : 2;
    const lv = ico[d < 9 ? 1 : 0];
    for (let b = 0; b < nb; b++) {
      const br = h * (0.26 + 0.14 * rand()) * (b === 0 ? 1.15 : 1) * (d < 12 ? 1 : 1.2), a = rand() * 6.28;
      const cx = Math.cos(a) * h * 0.24 * (b ? 1 : 0.3) + lean * h * 0.3, cz = Math.sin(a) * h * 0.24 * (b ? 1 : 0.3), cy = h * (b === 0 ? 0.42 : 0.22 + 0.42 * rand());
      place(lv[(b + nJ) & 3], E.mat4.multiply(M, E.mat4.trs([cx, cy, cz], [rand(), rand() * 6, 0], [1.1 * br, 0.8 * br, br])), tone);
    }
  }
  // sage / blackbrush: low tufts near the camera only (sub-pixel beyond ~10 units)
  let nS = 0;
  for (let tries = 0; tries < 60000 && nS < 1000; tries++) {
    const d = 1.6 + Math.pow(rand(), 1.4) * 8, z = eye[2] - d;
    const x = (rand() * 2 - 1) * (d * 0.45 + 0.3);
    if (rand() > 2.6 / d) continue;
    if (rng.fbm2(x * 4 + 11, z * 4, { octaves: 2 }) < -0.05 + rand() * 0.25) continue;
    const p = ok(x, z, 0.86); if (!p) continue;
    nS++;
    const size = 0.0045 + 0.0045 * rand();
    const tone = mix3(E.color(pal.sage), E.color(pal.sageDry), rand()).map((v) => v * (0.8 + 0.3 * rand()));
    const lobes = d < 7 ? 2 + Math.floor(rand() * 3) : 1 + Math.floor(rand() * 2), yaw = rand() * 6.28;
    for (let b = 0; b < lobes; b++) {
      const a = yaw + b * 2.1 + rand(), off = b ? size * (0.6 + 0.5 * rand()) : 0, rad = size * (b ? 0.6 + 0.3 * rand() : 1);
      place(ico[d < 6 ? 1 : 0][(b + nS) & 3], E.mat4.trs([x + Math.cos(a) * off, p.y + rad * 0.2, z + Math.sin(a) * off], [rand() * 0.3, rand() * 6.28, 0], [1.15 * rad, 0.7 * rad, rad]), tone);
    }
  }
  return { mesh: MS.concatMeshes(parts), junipers: nJ, sage: nS };
}

// ───────────────────────────── river ribbon (main canyon) ─────────────────────────────
function buildRiverWide(shape, eye) {
  const D = MESA_WIDE_DIMS, pts = shape.main.path.filter((p) => p[1] < eye[2] + 0.5 && p[1] > -175);
  const P = [], Nn = [], U = [], C = [], I = [];
  const LAT = 8, wl = D.bed + D.water;
  let s = 0, rows = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], pa = pts[Math.max(0, i - 1)], pb = pts[Math.min(pts.length - 1, i + 1)];
    if (i > 0) s += Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]);
    const t = V.norm([pb[0] - pa[0], 0, pb[1] - pa[1]]), lat = [-t[2], t[0]];
    const half = shape.floorHalf(p[0], p[1]) + 0.03;
    for (let k = 0; k <= LAT; k++) {
      const u = (k / LAT) * 2 - 1;
      P.push(p[0] + lat[0] * u * half, wl, p[1] + lat[1] * u * half); Nn.push(t[0], 0, t[2]); U.push(s, u); C.push(1, 0, 0);
    }
    rows++;
  }
  for (let i = 0; i < rows - 1; i++) for (let k = 0; k < LAT; k++) { const a = i * (LAT + 1) + k; I.push(a, a + 1, a + LAT + 2, a, a + LAT + 2, a + LAT + 1); }
  MS.orient(P, I, () => [0, 1, 0]);
  return MS.rawMesh(P, Nn, U, C, I);
}

// ───────────────────────────── shaders (new: sky band, shadow casters) ─────────────────────────────
const SKY_WGSL = /* wgsl */`
struct SkyU { zen: vec4f, hor: vec4f, glow: vec4f, misc: vec4f };   // zenith | horizon (= fog) | sun-side glow rgb, strength | gradient height, cirrus, drift, 0
@group(1) @binding(0) var<uniform> SK: SkyU;
fn skH(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453); }
fn skN(p: vec2f) -> f32 {
  let i = floor(p); let f = fract(p); let u = f * f * (vec2f(3.0) - 2.0 * f);
  return mix(mix(skH(i), skH(i + vec2f(1.0, 0.0)), u.x), mix(skH(i + vec2f(0.0, 1.0)), skH(i + vec2f(1.0, 1.0)), u.x), u.y);
}
fn skF(p: vec2f) -> f32 { return skN(p) * 0.5 + skN(p * 2.03 + vec2f(3.1, 7.7)) * 0.3 + skN(p * 4.1 + vec2f(9.2, 1.3)) * 0.2; }
struct SOut { @builtin(position) pos: vec4f, @location(0) ndc: vec2f };
@vertex fn vs_sky(@builtin(vertex_index) vi: u32) -> SOut {
  var q = array<vec2f, 3>(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0));
  var o: SOut; o.ndc = q[vi]; o.pos = vec4f(q[vi], 0.999995, 1.0); return o;
}
@fragment fn fs_sky(v: SOut) -> @location(0) vec4f {
  let w = F.invViewProj * vec4f(v.ndc, 1.0, 1.0);
  let d = normalize(w.xyz / w.w - F.camPos.xyz);
  let h = d.y;
  let t = sat(h / SK.misc.x);
  var c = mix(SK.hor.rgb, SK.zen.rgb, pow(t, 0.75));
  // the sun side (out of frame, left) is warmer and brighter just above the haze
  let L = normalize(F.sunDir.xyz);
  let az = sat(dot(normalize(d.xz + vec2f(1e-5, 0.0)), normalize(L.xz + vec2f(1e-5, 0.0))) * 0.5 + 0.5);
  c += SK.glow.rgb * SK.glow.w * pow(az, 3.0) * smoothstep(0.0, 0.035, h) * (1.0 - smoothstep(0.02, 0.9, t)) ;
  // faint high cirrus, lit from the low sun
  if (SK.misc.y > 0.0 && h > 0.0) {
    let p = d.xz / max(h, 0.03) * 0.9 + vec2f(SK.misc.z, 0.0);
    let q = vec2f(p.x * 0.09 + p.y * 0.04, p.y * 0.3);
    let s = skF(q + vec2f(skF(q * 0.7) * 1.6, 0.0));
    let a = smoothstep(0.5, 0.9, s) * SK.misc.y * smoothstep(0.01, 0.06, h) * (0.55 + 0.45 * t);
    c = mix(c, SK.hor.rgb * 1.12 + SK.glow.rgb * 0.18 * az, a * 0.55);
  }
  if (h < 0.0) { c = SK.hor.rgb; }
  return vec4f(c, 1.0);
}
`;
const SHADOW_WGSL = /* wgsl */`
@vertex fn vs_sh(@location(0) p: vec3f) -> @builtin(position) vec4f { return F.lightViewProj * vec4f(p, 1.0); }
`;

// ───────────────────────────── createMesaCanyonWide ─────────────────────────────
/**
 * Build the wide mesa canyon world into `scene`.
 * opts: seed (7), flow (river speed, 1), varnish (1), bump (1), absorption (26), scrub (true), rocks (true), sky (true),
 *       cirrus (sky streaks 0..1, default 0.5), environment (true), autoUpdate (true), palette (partial MESA_PALETTE),
 *       camera (OrbitCamera options the grid is built for; default MESA_WIDE_CAMERA)
 * Returns { update(t, dt), onPointer(event, viewport) -> bool, dispose(), ready, stats, camera, viewport, items }.
 */
export function createMesaCanyonWide(engine, scene, opts = {}) {
  const t0 = performance.now();
  const pal = { ...MESA_PALETTE, ...(opts.palette || {}) };
  const D = MESA_WIDE_DIMS, seed = opts.seed ?? 7;
  const camOpt = { ...MESA_WIDE_CAMERA, ...(opts.camera || {}) };
  const cp = camOpt.pitch, cy = camOpt.yaw, cdist = camOpt.distance, tg = camOpt.target;
  const eye = [tg[0] + cdist * Math.cos(cp) * Math.sin(cy), tg[1] + cdist * Math.sin(cp), tg[2] + cdist * Math.cos(cp) * Math.cos(cy)];
  const shape = makeWideShape(seed, eye);
  const tShape = performance.now();
  const terr = buildTerrainWide(shape, pal, eye), terrain = terr.mesh;
  const tTerr = performance.now();
  const forms = buildForms(shape, pal, eye);
  const tForms = performance.now();
  const river = buildRiverWide(shape, eye);
  const items = [];
  const add = (m, mat, tr) => { const it = scene.add(m, mat, tr); items.push(it); return it; };

  if (opts.environment !== false) scene.setEnvironment(MESA_WIDE_ENV);
  let rocks = null, scrub = null;
  if (opts.rocks !== false) {
    rocks = buildRocksWide(shape, eye, seed);
    add(rocks.columns, { color: '#FFFFFF', roughness: 0.86, specular: 0.45 });
    add(rocks.blocks, { color: '#FFFFFF', roughness: 0.84, specular: 0.45 });
  }
  const tRocks = performance.now();
  if (opts.scrub !== false) {
    scrub = buildScrubWide(shape, pal, eye, seed);
    add(scrub.mesh, { color: '#FFFFFF', roughness: 0.9, specular: 0.3 });
  }
  const tScrub = performance.now();
  const prevFit = scene.shadow.fit;
  scene.shadow.fit = opts.shadowFit || { center: [0.4, 0.6, -9.2], radius: 9.5 };

  // ── GPU resources ──
  const dev = engine.device, S = GPUShaderStage, UB = GPUBufferUsage;
  const L = shape.layers, NL = MS.NL, NB = MS.NB, PER = MS.PER;
  const rockU = new Float32Array(16 + NL * 8);
  const bc = E.color(pal.bounce);
  rockU.set([0, 0, 0, 0, 0, 0, opts.varnish ?? 1, opts.bump ?? 1, bc[0], bc[1], bc[2], 0.16, L.length, 1, 1, 0], 0);
  L.forEach((l, i) => { rockU.set([l.top, ...l.lin], 16 + i * 4); rockU.set([l.hard, l.lam, l.amp, l.cross], 16 + NL * 4 + i * 4); });
  const rockBuf = dev.createBuffer({ label: 'mesa-wide-rock', size: rockU.byteLength, usage: UB.UNIFORM | UB.COPY_DST });
  dev.queue.writeBuffer(rockBuf, 0, rockU);

  const rivU = new Float32Array(16 + 32);
  const wc = E.color(pal.water), sc = E.color(pal.waterScatter);
  rivU.set([wc[0], wc[1], wc[2], opts.absorption ?? 26, sc[0], sc[1], sc[2], 1, 0.09 * (opts.flow ?? 1), 1, 0, 0, 100, 100, 0, 0], 0);
  const rivBuf = dev.createBuffer({ label: 'mesa-wide-river', size: rivU.byteLength, usage: UB.UNIFORM | UB.COPY_DST });
  dev.queue.writeBuffer(rivBuf, 0, rivU);

  const skyCfg = { ...MESA_WIDE_SKY, ...(opts.skyColors || {}) };
  const skyU = new Float32Array(16);
  const writeSky = (t) => {
    skyU.set([...E.color(skyCfg.zenith).slice(0, 3), 0, ...E.color(skyCfg.horizon).slice(0, 3), 0, ...E.color(skyCfg.glow).slice(0, 3), skyCfg.glowStrength,
      0.19, opts.cirrus ?? skyCfg.cirrus, t * 0.02, 0], 0);
    if (!disposed) dev.queue.writeBuffer(skyBuf, 0, skyU);
  };
  const skyBuf = dev.createBuffer({ label: 'mesa-wide-sky', size: 64, usage: UB.UNIFORM | UB.COPY_DST });

  const burstU = new Float32Array(4 + NB * 12);
  burstU.set([1.1, 0.4, 0, 0], 0);
  for (let i = 0; i < NB; i++) burstU[4 + i * 4 + 3] = -100;
  const burstBuf = dev.createBuffer({ label: 'mesa-wide-burst', size: burstU.byteLength, usage: UB.UNIFORM | UB.COPY_DST });
  dev.queue.writeBuffer(burstBuf, 0, burstU);

  const lay = (label) => dev.createBindGroupLayout({ label, entries: [{ binding: 0, visibility: S.VERTEX | S.FRAGMENT, buffer: { type: 'uniform' } }] });
  const lRock = lay('mesa-wide-rock'), lRiv = lay('mesa-wide-river'), lSky = lay('mesa-wide-sky'), lBurst = lay('mesa-wide-burst');
  const bg = (l, b) => dev.createBindGroup({ layout: l, entries: [{ binding: 0, resource: { buffer: b } }] });
  const bgRock = bg(lRock, rockBuf), bgRiv = bg(lRiv, rivBuf), bgSky = bg(lSky, skyBuf), bgBurst = bg(lBurst, burstBuf);

  let pRock = null, pRiv = null, pSky = null, pBurst = null, pShadow = null, disposed = false;
  writeSky(0);
  const report = (m) => { E.gpuErrors.push('mesa-canyon-wide: ' + m); console.error('[mesa-canyon-wide] ' + m); };
  const compile = async (label, code) => {
    const mod = dev.createShaderModule({ label, code });
    const info = await mod.getCompilationInfo();
    let bad = false;
    for (const m of info.messages) { const s = `${label} wgsl ${m.type} L${m.lineNum}:${m.linePos} ${m.message}`; if (m.type === 'error') { bad = true; report(s); } else console.warn('[mesa-canyon-wide] ' + s); }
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
  const ms = { count: engine.formats.sampleCount };
  const tDepth = { format: engine.formats.depth, depthWriteEnabled: false, depthCompare: 'less' };
  const premul = { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' }, alpha: { srcFactor: 'zero', dstFactor: 'one', operation: 'add' } };
  const transLayout = (l) => dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.frame, l, engine.layouts.trans] });
  const ready = (async () => {
    const [mR, mW, mS, mB, mSh] = await Promise.all([
      compile('mesa-wide-rock', E.WGSL.frame + MS.ROCK_WGSL),
      compile('mesa-wide-river', E.WGSL.frame + E.WGSL.trans + MS.RIVER_WGSL),
      compile('mesa-wide-sky', E.WGSL.frame + E.WGSL.trans + SKY_WGSL),
      compile('mesa-wide-burst', E.WGSL.frame + E.WGSL.trans + MS.BURST_WGSL),
      compile('mesa-wide-shadow', E.WGSL.frameStruct + SHADOW_WGSL),
    ]);
    const [a, b, c, d, e] = await Promise.all([
      mR && makePipe('mesa-wide-rock', {
        layout: dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.frame, lRock] }),
        vertex: { module: mR, entryPoint: 'vs_rock', buffers: [E.VERTEX_LAYOUT] },
        fragment: { module: mR, entryPoint: 'fs_rock', targets: [{ format: engine.formats.color }] },
        primitive: { cullMode: 'back' },
        depthStencil: { format: engine.formats.depth, depthWriteEnabled: true, depthCompare: 'less' }, multisample: ms }),
      mW && makePipe('mesa-wide-river', {
        layout: transLayout(lRiv),
        vertex: { module: mW, entryPoint: 'vs_river', buffers: [E.VERTEX_LAYOUT] },
        fragment: { module: mW, entryPoint: 'fs_river', targets: [{ format: engine.formats.color }] },
        primitive: { cullMode: 'back' }, depthStencil: tDepth, multisample: ms }),
      mS && makePipe('mesa-wide-sky', {
        layout: transLayout(lSky),
        vertex: { module: mS, entryPoint: 'vs_sky', buffers: [] },
        fragment: { module: mS, entryPoint: 'fs_sky', targets: [{ format: engine.formats.color }] },
        primitive: { cullMode: 'none' }, depthStencil: tDepth, multisample: ms }),
      mB && makePipe('mesa-wide-burst', {
        layout: transLayout(lBurst),
        vertex: { module: mB, entryPoint: 'vs_burst', buffers: [] },
        fragment: { module: mB, entryPoint: 'fs_burst', targets: [{ format: engine.formats.color, blend: premul }] },
        primitive: { cullMode: 'none' }, depthStencil: tDepth, multisample: ms }),
      mSh && makePipe('mesa-wide-shadow', {
        layout: dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.shadowFrame] }),
        vertex: { module: mSh, entryPoint: 'vs_sh', buffers: [{ arrayStride: 44, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }] }] },
        primitive: { cullMode: 'none' },
        depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'less', depthBias: 2, depthBiasSlopeScale: 2.0 } }),
    ]);
    if (disposed) return false;
    pRock = a || null; pRiv = b || null; pSky = c || null; pBurst = d || null; pShadow = e || null;
    scene.changed();
    return !!(a && b && c && d && e);
  })();

  const rockDraw = [terrain, forms];
  const drawMesh = (p, m) => { const g = engine.upload(m); p.setVertexBuffer(0, g.vb); p.setIndexBuffer(g.ib, 'uint32'); p.drawIndexed(g.count); };
  const prevO = scene.onOpaque, prevT = scene.onTransparent, prevS = scene.onShadow;
  const onOpaque = (ctx) => {
    if (prevO) prevO(ctx);
    if (!pRock || disposed) return;
    const p = ctx.pass;
    p.setPipeline(pRock);
    p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, bgRock);
    for (const m of rockDraw) drawMesh(p, m);
  };
  const onShadow = (ctx) => {
    if (prevS) prevS(ctx);
    if (!pShadow || disposed) return;
    const p = ctx.pass;
    p.setPipeline(pShadow); p.setBindGroup(0, ctx.bindGroups.shadowFrame);
    for (const m of rockDraw) drawMesh(p, m);
  };
  const onTransparent = (ctx) => {
    if (prevT) prevT(ctx);
    if (disposed) return;
    const p = ctx.pass;
    const use = (pipe, bgx) => { p.setPipeline(pipe); p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, bgx); p.setBindGroup(2, ctx.bindGroups.trans); };
    if (pSky && opts.sky !== false) { writeSky(simT); use(pSky, bgSky); p.draw(3); }
    if (pRiv) { use(pRiv, bgRiv); drawMesh(p, river); }
    if (pBurst && burstsLive) { use(pBurst, bgBurst); p.draw(6, PER * NB); }
  };
  scene.onOpaque = onOpaque; scene.onTransparent = onTransparent; scene.onShadow = onShadow;

  // ── per-frame ──
  let lastT = 0, burstsLive = false, slot = 0, rslot = 0, busyUntil = -1, simT = 0;
  const update = (t, dt) => {
    if (disposed) return;
    simT += Math.min(Math.max(dt ?? t - lastT, 0), 0.1);
    lastT = t;
    burstsLive = t < busyUntil + 0.1;
    if (t < busyUntil && !engine.viewports.some((v) => v.scene === scene && v.live)) queueMicrotask(() => { if (!disposed) scene.changed(); });
  };
  const prevUpdate = scene.update;
  if (opts.autoUpdate !== false) scene.update = (t, dt) => { if (prevUpdate) prevUpdate(t, dt); update(t, dt); };

  // ── picking: march the ray over the combined surface ──
  const surfAt = (x, z) => {
    const s = shape.surface(x, z), t = s.t, wl = D.bed + D.water;
    const wet = !s.form && t.inCanyon === 1 && t.c < t.F + 0.004;
    return { y: wet ? Math.max(s.y, wl) : s.y, water: wet && wl >= s.y - 0.001, form: s.form, t };
  };
  const rayOf = (e, vp) => {
    let r;
    const cr = engine.canvas.getBoundingClientRect();
    if (vp.element) r = vp.element.getBoundingClientRect();
    else { const q = typeof vp.rect === 'function' ? vp.rect() : vp.rect || { x: 0, y: 0, w: cr.width, h: cr.height }; r = { left: cr.left + q.x, top: cr.top + q.y, width: q.w, height: q.h }; }
    if (!r.width || !r.height) return null;
    const x = ((e.clientX - r.left) / r.width) * 2 - 1, y = 1 - ((e.clientY - r.top) / r.height) * 2;
    const aspect = vp.px && vp.px.h ? vp.px.w / vp.px.h : r.width / r.height;
    const m = vp.camera.matrices(aspect).invViewProj;
    const a = E.mat4.transformPoint(m, [x, y, 0]), b = E.mat4.transformPoint(m, [x, y, 1]);
    return { o: a, d: V.norm(V.sub(b, a)) };
  };
  const pick = (e, vp) => {
    const ray = rayOf(e, vp); if (!ray) return null;
    const { o, d } = ray;
    if (d[1] >= -1e-4 && o[1] > 1.4) return null;
    const above = (t) => { const p = V.add(o, V.scale(d, t)); return p[1] - surfAt(p[0], p[2]).y; };
    let prev = 0, t = d[1] < 0 ? Math.max(0, (o[1] - 1.4) / -d[1]) : 0;
    prev = t;
    for (let it = 0; it < 4000 && t < 60; it++) {
      if (above(t) < 0) {
        let a = prev, b = t;
        for (let k = 0; k < 22; k++) { const m = (a + b) / 2; if (above(m) < 0) b = m; else a = m; }
        const p = V.add(o, V.scale(d, b)), s = surfAt(p[0], p[2]);
        return { p, water: s.water, s };
      }
      prev = t; t += 0.0025 + t * 0.0015;
    }
    return null;
  };
  const ripple = (h, k = 1) => {
    const o = 16 + (rslot++ % 8) * 4;
    rivU.set([h.p[0], h.p[2], lastT, k], o);
    if (!disposed) dev.queue.writeBuffer(rivBuf, 0, rivU);
    busyUntil = Math.max(busyUntil, lastT + 3);
    scene.changed();
  };
  const rockfall = (h) => {
    const e = 0.004, p = h.p, f = (x, z) => shape.surface(x, z).y;
    const gx = (f(p[0] + e, p[2]) - f(p[0] - e, p[2])) / (2 * e), gz = (f(p[0], p[2] + e) - f(p[0], p[2] - e)) / (2 * e);
    const nn = V.norm([-gx, 1, -gz]);
    const col = MS.strataColor(L, p[1]);
    const steep = nn[1] < 0.75;
    const i = slot++ % NB;
    burstU.set([p[0] + nn[0] * 0.004, p[1] + nn[1] * 0.004, p[2] + nn[2] * 0.004, lastT], 4 + i * 4);
    burstU.set([nn[0], nn[1], nn[2], steep ? 1.0 : 0.75], 4 + NB * 4 + i * 4);
    burstU.set([col[0], col[1], col[2], 0], 4 + NB * 8 + i * 4);
    burstU[1] = steep ? 0.42 : 0.18;
    if (!disposed) dev.queue.writeBuffer(burstBuf, 0, burstU);
    busyUntil = Math.max(busyUntil, lastT + 4.4);
    burstsLive = true;
    scene.changed();
  };

  // press on the river = ripple (consumed); tap on rock = rockfall (on release, so a drag still tilts / scrolls)
  const pending = new Map(), drags = new Map();
  const onPointer = (e, vp) => {
    if (disposed || !vp) return false;
    const type = e.type;
    if (type === 'tap' || type === 'click') {
      const h = pick(e, vp); if (!h) return false;
      if (h.water) ripple(h); else rockfall(h);
      vp.invalidate?.();
      return true;
    }
    if (type === 'pointerdown') {
      const h = pick(e, vp); if (!h) return false;
      if (h.water) { ripple(h); drags.set(e.pointerId, { last: h.p }); vp.invalidate?.(); return true; }
      pending.set(e.pointerId, { x: e.clientX, y: e.clientY, t: performance.now(), h });
      return false;
    }
    if (type === 'pointermove') {
      const d = drags.get(e.pointerId);
      if (d) {
        const h = pick(e, vp);
        if (h && h.water && Math.hypot(h.p[0] - d.last[0], h.p[2] - d.last[2]) > 0.03) { ripple(h, 0.6); d.last = h.p; }
        return true;
      }
      const q = pending.get(e.pointerId);
      if (q && Math.hypot(e.clientX - q.x, e.clientY - q.y) > 8) pending.delete(e.pointerId);
      return false;
    }
    if (type === 'pointerup' || type === 'pointercancel' || type === 'lostpointercapture') {
      if (drags.delete(e.pointerId)) return true;
      const q = pending.get(e.pointerId);
      pending.delete(e.pointerId);
      if (type === 'pointerup' && q && Math.hypot(e.clientX - q.x, e.clientY - q.y) < 8 && performance.now() - q.t < 400) { rockfall(q.h); vp.invalidate?.(); return true; }
      return false;
    }
    return false;
  };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    for (const it of items) scene.remove(it);
    if (scene.onOpaque === onOpaque) scene.onOpaque = prevO || null;
    if (scene.onTransparent === onTransparent) scene.onTransparent = prevT || null;
    if (scene.onShadow === onShadow) scene.onShadow = prevS || null;
    if (opts.autoUpdate !== false && scene.update) scene.update = prevUpdate || null;
    scene.shadow.fit = prevFit;
    rockBuf.destroy(); rivBuf.destroy(); skyBuf.destroy(); burstBuf.destroy();
    scene.changed();
  };

  const vcount = (m) => (m ? m.positions.length / 3 : 0);
  const tEnd = performance.now();
  const stats = {
    buildMs: Math.round(tEnd - t0),
    phases: { shape: Math.round(tShape - t0), terrain: Math.round(tTerr - tShape), forms: Math.round(tForms - tTerr), rocks: Math.round(tRocks - tForms), scrub: Math.round(tScrub - tRocks) },
    vertices: vcount(terrain) + vcount(forms) + vcount(river) + (rocks ? vcount(rocks.columns) + vcount(rocks.blocks) : 0) + (scrub ? vcount(scrub.mesh) : 0),
    triangles: (terrain.indices.length + forms.indices.length + river.indices.length + (rocks ? rocks.columns.indices.length + rocks.blocks.indices.length : 0) + (scrub ? scrub.mesh.indices.length : 0)) / 3,
    terrain: vcount(terrain), terrainGrid: [terr.cols + 1, terr.rows + 1], forms: vcount(forms), landforms: shape.forms.length + 1, river: vcount(river),
    rocks: rocks ? vcount(rocks.columns) + vcount(rocks.blocks) : 0, scrub: scrub ? vcount(scrub.mesh) : 0,
    hoodoos: rocks ? rocks.hoodoos : 0, junipers: scrub ? scrub.junipers : 0, sage: scrub ? scrub.sage : 0,
  };
  return { update, onPointer, dispose, ready, stats, camera: { ...camOpt }, viewport: MESA_WIDE_VIEWPORT, items, _pick: pick, _rockfall: rockfall, _ripple: ripple, _shape: shape };
}

/** Internals for offline checks (no GPU needed). */
export const _mesaWideInternal = { makeWideShape, buildTerrainWide, buildForms, buildRocksWide, buildScrubWide, buildRiverWide, makeStrata };
