// Civilight 3D prototype — "메사 협곡" EXTENDED: the mesa-canyon BLOCK (scenes/mesa-canyon.js) kept exactly as the
// centre of red-rock canyon country that continues outward (full-bleed square background, no block).
// (Not built on scenes/mesa-canyon-wide.js: this is the block-extension approach.)
//
// What is the same as the block (built by createMesaCanyon itself, extended mode):
//   seed, the stratigraphic column and wall profile, the bench / mesa / canyon height function (makeShape), its
//   landforms, spires, hoodoos, fallen blocks and scrub, the rock shader (strata colours, laminations, varnish,
//   bump, bounce light), the river shader (flow ripples, tap ripples), the dust volume, rockfall bursts, palette,
//   materials, the low warm sun.
// What is switched off: the side cut and bottom cap, the floor with its contact shadow, the proxy surface (the terrain
//   itself casts the shadows), the river end walls.
// What is added around it:
//   • one terrain grid aligned with the block's own grid (inside the footprint the block's own vertices, normals,
//     cover and ambient occlusion; its quad-diagonal rule everywhere), continued outward with growing cells, evaluated
//     by the same height function with the canyon continued up- and downstream (meanders), more mesas, buttes and a
//     long escarpment behind (the same landform rule and wall profile), and a regional uplift of the strata behind the
//     block (so the escarpment stands taller and closes the view; strata bands follow it in the shader). All new
//     terms ramp in from zero at the old border;
//   • the river along the continued canyon (same ribbon rule and shader, joined at the old crossing points);
//   • spires, hoodoo groups and fallen blocks of the block's kinds (buildColumn, the same fallen-block recipe) at the
//     block's density; juniper and sage via scenes/vegetation.js at the block's density;
//   • the dust volume over the visible area; warm aerial haze (engine fog).
//
//   import { createMesaCanyonExtended } from './scenes/mesa-canyon-extended.js';
//   const x = createMesaCanyonExtended(engine, scene, {});
//   const cam = new E.OrbitCamera({ ...x.camera, mode: 'tilt', tiltDeg: 1.5 });
//   const vp = engine.addViewport({ element, scene, camera: cam, ...x.viewport });
//   x.onPointer(e, vp)   // the block's taps: river ripple / rockfall (inside the old footprint)
//   x.setOutline(true); x.dispose();

import * as E from '../engine.js';
import { createMesaCanyon, MESA_DIMS, MESA_ENV, MESA_CANYON, MESA_LANDFORMS, _mesaInternal as MI, _mesaShared as MS } from './mesa-canyon.js';
import { createVegetation } from './vegetation.js';
import { extCamera, axisCoords, camFrame, wedge, scatter, rrSdf, createOutline } from './desert-gold-extended.js';

const V = E.vec3;
const cl = (x) => Math.max(0, Math.min(1, x));
const sm = (a, b, x) => { const t = cl((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

const D = MESA_DIMS;
const HW = D.slab.width / 2, HR = D.slab.radius;
const YAW = 0.62, CY = Math.cos(YAW), SY = Math.sin(YAW);
/** (a: away from the camera, b: to its right) → world x, z */
const ab = (a, b) => [-a * SY + b * CY, -a * CY - b * SY];

export function mesaCanyonExtendedCamera(o = {}) {
  return extCamera([0, D.base + 0.52, 0], { fov: 58, yaw: YAW, horizon: 1.0, block: 0.06, distance: 3.3, ...o });
}
export const MESA_EXT_CAMERA = mesaCanyonExtendedCamera();
export const MESA_EXT_VIEWPORT = { radius: 0 };

// the canyon continued: upstream (prepended, ends first) and downstream; the first point on each side is collinear with
// the block's straight end run, so the block's own crossing points and the river's cross-section stay the same
const UPSTREAM = [[-1.9, -0.02], [-2.25, 0.04], [-2.6, 0.26], [-3.0, 0.4], [-3.45, 0.3], [-3.9, 0.4], [-4.4, 0.72], [-5.0, 0.84], [-5.8, 0.7], [-6.8, 0.92], [-8.5, 1.3], [-11, 1.6], [-15, 2.0]];
const DOWNSTREAM = [[0.04, 1.9], [0.16, 2.14], [0.4, 2.24], [0.6, 2.46], [0.58, 2.8], [0.4, 3.12], [0.38, 3.5], [0.55, 3.95], [0.85, 4.6], [1.05, 5.6], [1.4, 7.5], [2, 11], [2.5, 15]];
export const MESA_EXT_CANYON = [...UPSTREAM.slice().reverse(), ...MESA_CANYON, ...DOWNSTREAM];

// new landforms in (a, b) — x, z, radius along b, radius along a, rotation, summit (stratigraphic), outline wobble
const R0 = -YAW;
const NEW_FORMS = [
  [7.9, 0.4, 10, 4.6, 0.985, 0.05],    // the escarpment behind (its rim runs across the view ≈ 3.3 units behind the block)
  [1.5, -3.0, 0.8, 0.55, 0.93, 0.13],  // mesa, left
  [0.7, 2.75, 0.55, 0.75, 0.875, 0.12],// mesa, right
  [0.15, -2.05, 0.17, 0.14, 0.835, 0.1],// butte, left
  [2.05, 1.75, 0.24, 0.19, 0.985, 0.1],// butte on the uplift, right
  [2.25, -1.55, 0.21, 0.16, 0.875, 0.1],// butte, left behind
  [-1.4, 2.15, 0.3, 0.24, 0.706, 0.12],// low mesa, front right
  [-0.9, -2.3, 0.32, 0.22, 0.69, 0.12],// low mesa, front left
  [1.2, 0.95, 0.12, 0.1, 0.835, 0.1],  // small butte behind the block's right
].map(([a, b, rb, ra, summit, wob]) => { const [x, z] = ab(a, b); return [x, z, rb, ra, R0, summit, wob]; });

// regional uplift of the strata behind (same numbers as the rock shader's mcUplift)
const UPLIFT = { height: 1.35, from: 2.3, to: 3.6, edge: 1.0, dir: [-SY, -CY], wiggle: 0.45, freq: 0.55 };
function upliftAt(x, z) {
  const u = UPLIFT, a = x * u.dir[0] + z * u.dir[1], b = -x * u.dir[1] + z * u.dir[0];
  return u.height * sm(u.from, u.to, a + u.wiggle * Math.sin(b * u.freq)) * sm(0, u.edge, rrSdf(x, z, HW, HW, HR));
}

/**
 * The block's shape continued. sample(x, z) → { y (above the block bottom, with dip and uplift), s (stratigraphic),
 * form, c, F, inCanyon, upl } — inside the footprint exactly the block's sample.
 */
export function makeExtendedMesa(shape) {
  const n = shape.n, prof = shape.prof;
  const path = MS.catmull2(MESA_EXT_CANYON, 24);
  const arc = [0];
  for (let i = 1; i < path.length; i++) arc.push(arc[i - 1] + Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]));
  const CH = 12, chunks = [];
  for (let i = 0; i < path.length - 1; i += CH) {
    const j = Math.min(path.length - 1, i + CH);
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (let k = i; k <= j; k++) { x0 = Math.min(x0, path[k][0]); x1 = Math.max(x1, path[k][0]); z0 = Math.min(z0, path[k][1]); z1 = Math.max(z1, path[k][1]); }
    chunks.push([i, j, x0, x1, z0, z1]);
  }
  const canyon = (x, z) => {
    let best = 1e9, bs = 0;
    // start with the chunk whose box is nearest (the long continued path would otherwise scan many chunks)
    let first = 0, fd = Infinity;
    for (let c = 0; c < chunks.length; c++) {
      const [, , x0, x1, z0, z1] = chunks[c], dx = Math.max(x0 - x, 0, x - x1), dz = Math.max(z0 - z, 0, z - z1), d2 = dx * dx + dz * dz;
      if (d2 < fd) { fd = d2; first = c; }
    }
    for (let ci = -1; ci < chunks.length; ci++) {
      if (ci === first) continue;
      const [i, j, x0, x1, z0, z1] = chunks[ci < 0 ? first : ci];
      const dx = Math.max(x0 - x, 0, x - x1), dz = Math.max(z0 - z, 0, z - z1);
      if (dx * dx + dz * dz >= best * best) continue;
      for (let k = i; k < j; k++) {
        const a = path[k], b = path[k + 1], ex = b[0] - a[0], ez = b[1] - a[1], L2 = ex * ex + ez * ez;
        const u = cl(((x - a[0]) * ex + (z - a[1]) * ez) / L2), px = a[0] + ex * u - x, pz = a[1] + ez * u - z, d = Math.hypot(px, pz);
        if (d < best) { best = d; bs = arc[k] + (arc[k + 1] - arc[k]) * u; }
      }
    }
    return { d: best, s: bs };
  };
  const mk = (list, i0) => list.map(([cx, cz, rx, rz, rot, summit, wob], i) => ({ cx, cz, rx, rz, rot, summit, wob, i: i0 + i, Wt: prof.W(summit), c: Math.cos(rot), s: Math.sin(rot) }));
  const forms = [...mk(MESA_LANDFORMS, 0), ...mk(NEW_FORMS, MESA_LANDFORMS.length)];
  const nOld = MESA_LANDFORMS.length;
  const formField = (f, x, z) => {
    const lx = (x - f.cx) * f.c + (z - f.cz) * f.s, lz = -(x - f.cx) * f.s + (z - f.cz) * f.c;
    const qx = lx / f.rx, qz = lz / f.rz, r = Math.hypot(qx, qz), a = Math.atan2(qz, qx);
    const ca = Math.cos(a), sa = Math.sin(a);
    const wob = 1 + f.wob * n.fbm2(ca * 1.4 + f.i * 5.3, sa * 1.4 - f.i * 2.1, { octaves: 3 }) + f.wob * 0.35 * n.simplex2(ca * 4.1 + f.i, sa * 4.1);
    return (wob - r) * Math.sqrt(f.rx * f.rz);
  };
  const sdf = (x, z) => rrSdf(x, z, HW, HW, HR);
  const sample = (x, z) => {
    const sd = sdf(x, z);
    if (sd <= 0) { const q = shape.sample(x, z); q.upl = 0; q.s = q.y; q.y = q.y + shape.dipAt(x, z); return q; }
    const Wf = sm(0, 0.45, sd);   // new landforms fade in from the old border
    const alc = 0.011 * n.fbm2(x * 15 + 3.1, z * 15 - 1.7, { octaves: 3 });
    let g = D.bench + 0.004 * n.fbm2(x * 3 + 8, z * 3, { octaves: 3 }) - 0.005 * Math.max(0, n.fbm2(x * 4.5 + 1.3, z * 4.5 + 9, { octaves: 2 }) - 0.2);
    let form = -1;
    for (const f of forms) {
      if (f.i >= nOld && Wf <= 0) continue;
      const lx = (x - f.cx) * f.c + (z - f.cz) * f.s, lz = -(x - f.cx) * f.s + (z - f.cz) * f.c;
      if (Math.abs(lx) > f.rx * 1.6 + 0.9 || Math.abs(lz) > f.rz * 1.6 + 0.9) continue;   // far outside the form and its talus
      const d = formField(f, x, z) + alc * (f.rx > 0.05 ? 1 : 0.3);
      let h = d >= 0 ? f.summit + 0.0025 * n.fbm2(x * 9 + f.i, z * 9, { octaves: 2 }) : prof.P(f.Wt + d);
      if (f.i >= nOld) h -= (1 - Wf) * 2;
      if (h > g) { g = h; form = f.i; }
    }
    const cy = canyon(x, z), F = shape.floorHalf(x, z), c = cy.d + 0.009 * n.fbm2(x * 13 - 2, z * 13 + 5, { octaves: 3 });
    let y = g, inCanyon = 0;
    const hc = c < F ? D.bed - 0.009 * (1 - (c / F) ** 2) : prof.P(c - F);
    if (hc < y) { y = hc; inCanyon = 1; }
    const upl = upliftAt(x, z);
    return { y: y + shape.dipAt(x, z) + upl, s: y, form, c, F, cs: cy.s, inCanyon, wash: 0, upl };
  };
  return { sample, height: (x, z) => sample(x, z).y, sdf, canyon, path };
}

// ───────────────────────────── terrain ─────────────────────────────
/** The block's cover rule (buildTerrain) for one vertex: returns { cov, col }. */
function coverAt(shape, pal, x, z, s, ny, inc, cd, fh) {
  const L = shape.layers, n = shape.n;
  const sand = E.color(pal.sand), soil = E.color(pal.soil), wash = E.color(pal.wash);
  const n1 = n.fbm2(x * 7 + 1.7, z * 7, { octaves: 3 }), n2 = n.value2(x * 31, z * 31);
  const lay = MS.layerAt(L, s);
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
  if (inc && cd < fh + 0.012) { col = wash; cov = 0.9 * sm(0.75, 0.92, ny); }
  return { cov, col };
}

function buildTerrain(ext, shape, G, T, pal, blockMesh, cam, lim, o) {
  const xs = axisCoords(HW, D.nx, o.ratio ?? 1.022, o.extent ?? 60, 2.5), NX = xs.length, NN = NX * NX;
  const keep = wedge(xs, xs, cam, lim, 4.6);
  const off = (NX - (D.nx + 1)) / 2;
  const kq = new Uint8Array((NX - 1) * (NX - 1)), used = new Int32Array(NN).fill(-1);
  for (let j = 0; j < NX - 1; j++) for (let i = 0; i < NX - 1; i++) if (keep(i, j)) {
    kq[j * (NX - 1) + i] = 1;
    const a = j * NX + i;
    used[a] = used[a + 1] = used[a + NX] = used[a + NX + 1] = 0;
  }
  // heights (+ canyon data) for the used vertices and a margin for normals / AO
  const need = new Uint8Array(NN);
  const M = 3;
  for (let j = 0; j < NX; j++) for (let i = 0; i < NX; i++) if (used[j * NX + i] === 0)
    for (let b = -M; b <= M; b++) for (let a = -M; a <= M; a++) { const ii = i + a, jj = j + b; if (ii >= 0 && jj >= 0 && ii < NX && jj < NX) need[jj * NX + ii] = 1; }
  const Y = new Float32Array(NN), S = new Float32Array(NN), CD = new Float32Array(NN), FH = new Float32Array(NN), INC = new Uint8Array(NN), BK = new Int32Array(NN).fill(-1);
  for (let k = 0; k < NN; k++) {
    if (!need[k]) continue;
    const i = k % NX, j = (k / NX) | 0, x = xs[i], z = xs[j];
    const bi = i - off, bj = j - off;
    if (bi >= 0 && bj >= 0 && bi <= D.nx && bj <= D.nx) {
      const q = bj * (D.nx + 1) + bi;
      if (G.gx[q] === Math.fround(x) && G.gz[q] === Math.fround(z)) { BK[k] = q; Y[k] = T.Y[q]; S[k] = T.S[q]; CD[k] = T.CD[q]; FH[k] = T.FH[q]; INC[k] = T.INC[q]; continue; }
    }
    const s = ext.sample(x, z);
    Y[k] = s.y; S[k] = s.s; CD[k] = s.c; FH[k] = s.F; INC[k] = s.inCanyon;
  }
  // horizon AO outside (the block's rule: 8 directions, distances ≈ 2 … 54 block cells, on this grid)
  const dirs = [];
  for (let a = 0; a < 8; a++) dirs.push([Math.cos(a * Math.PI / 4 + 0.2), Math.sin(a * Math.PI / 4 + 0.2)]);
  const dx0 = G.dx, steps = [2, 4, 7, 11, 17, 26, 38, 54].map((s) => s * dx0);
  const idxOf = (v) => { let lo = 0, hi = NX - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (xs[m] <= v) lo = m; else hi = m; } return v - xs[lo] < xs[hi] - v ? lo : hi; };
  let nv = 0;
  for (let k = 0; k < NN; k++) if (used[k] === 0) used[k] = nv++;
  const P = new Float32Array(nv * 3), Nn = new Float32Array(nv * 3), U = new Float32Array(nv * 2), C = new Float32Array(nv * 3);
  for (let j = 0; j < NX; j++) for (let i = 0; i < NX; i++) {
    const k = j * NX + i, v = used[k]; if (v < 0) continue;
    const x = xs[i], z = xs[j];
    P[v * 3] = x; P[v * 3 + 1] = Y[k]; P[v * 3 + 2] = z;
    const q = BK[k];
    if (q >= 0) {   // the block's own vertex
      Nn[v * 3] = blockMesh.normals[q * 3]; Nn[v * 3 + 1] = blockMesh.normals[q * 3 + 1]; Nn[v * 3 + 2] = blockMesh.normals[q * 3 + 2];
      U[v * 2] = blockMesh.uvs[q * 2]; U[v * 2 + 1] = blockMesh.uvs[q * 2 + 1];
      C[v * 3] = blockMesh.colors[q * 3]; C[v * 3 + 1] = blockMesh.colors[q * 3 + 1]; C[v * 3 + 2] = blockMesh.colors[q * 3 + 2];
      continue;
    }
    const il = Math.max(0, i - 1), ir = Math.min(NX - 1, i + 1), jd = Math.max(0, j - 1), ju = Math.min(NX - 1, j + 1);
    const gxv = (Y[j * NX + ir] - Y[j * NX + il]) / (xs[ir] - xs[il]), gzv = (Y[ju * NX + i] - Y[jd * NX + i]) / (xs[ju] - xs[jd]);
    const l = Math.hypot(gxv, 1, gzv), ny = 1 / l;
    Nn[v * 3] = -gxv / l; Nn[v * 3 + 1] = ny; Nn[v * 3 + 2] = -gzv / l;
    // AO: horizon angles toward the terrain around (grid lookups at world distances)
    const cell = Math.max(xs[ir] - xs[il], xs[ju] - xs[jd]) * 0.5;
    let occ = 0;
    for (const [ux, uz] of dirs) {
      let best = 0;
      for (const st of steps) {
        if (st < cell * 1.5) continue;
        const ii = idxOf(x + ux * st), jj = idxOf(z + uz * st), kk = jj * NX + ii;
        if (!need[kk]) break;
        const dy = Y[kk] - Y[k];
        if (dy > 0) best = Math.max(best, dy / Math.hypot(dy, st));
      }
      occ += best;
    }
    const ao = 1 - 0.62 * occ / 8;
    const cv = coverAt(shape, pal, x, z, S[k], ny, INC[k], CD[k], FH[k]);
    U[v * 2] = cv.cov; U[v * 2 + 1] = ao;
    C[v * 3] = cv.col[0]; C[v * 3 + 1] = cv.col[1]; C[v * 3 + 2] = cv.col[2];
  }
  // quads, with the block's diagonal rule (along the closer heights: clean cliff edges)
  let nq = 0;
  for (let t = 0; t < kq.length; t++) nq += kq[t];
  const I = new Uint32Array(nq * 6);
  let t = 0;
  for (let j = 0; j < NX - 1; j++) for (let i = 0; i < NX - 1; i++) if (kq[j * (NX - 1) + i]) {
    const ka = j * NX + i, kb = ka + 1, kc = ka + NX + 1, kd = ka + NX;
    const a = used[ka], b = used[kb], c = used[kc], d = used[kd];
    if (Math.abs(Y[kb] - Y[kd]) < Math.abs(Y[ka] - Y[kc])) { I[t++] = a; I[t++] = b; I[t++] = d; I[t++] = b; I[t++] = c; I[t++] = d; }
    else { I[t++] = a; I[t++] = b; I[t++] = c; I[t++] = a; I[t++] = c; I[t++] = d; }
  }
  MS.orient(P, I, () => [0, 1, 0]);
  const m = MS.rawMesh(P, Nn, U, C, I);
  m.grid = [NX, NX];
  return m;
}

// ───────────────────────────── river ─────────────────────────────
/** The river ribbon along the continued canyon: the block's ribbon rule, outside the footprint only, no end walls. */
function buildRiverExt(ext, shape, G, blockRiver) {
  const { hw, hd, r } = G;
  const pts = MS.catmull2(MESA_EXT_CANYON, 40);
  const inside = (p) => rrSdf(p[0], p[1], hw, hd, r) < 0;
  // arc length of the block's own ribbon (its uv.x runs 0 … total along the flow)
  let blockLen = 0;
  for (let k = 0; k < blockRiver.uvs.length / 2; k++) if (blockRiver.colors[k * 3 + 1] < 0.5) blockLen = Math.max(blockLen, blockRiver.uvs[k * 2]);
  const cross = (a, p, wantInside) => { let lo = 0, hi = 1; for (let k = 0; k < 30; k++) { const m = (lo + hi) / 2; const ins = inside([a[0] + (p[0] - a[0]) * m, a[1] + (p[1] - a[1]) * m]); if (ins === wantInside) hi = m; else lo = m; } return wantInside ? hi : lo; };
  // split into the upstream run (ends at the entry crossing) and the downstream run (starts at the exit crossing)
  const up = [], down = [];
  let state = 0;   // 0 before the block, 1 inside, 2 after
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], ins = inside(p);
    if (state === 0) {
      if (!ins) up.push([p[0], p[1], 0]);
      else { const a = pts[i - 1], m = cross(a, p, true); up.push([a[0] + (p[0] - a[0]) * m, a[1] + (p[1] - a[1]) * m, 1]); state = 1; }
    } else if (state === 1) {
      if (!ins) { const a = pts[i - 1], m = cross(a, p, true) ; void m; let lo = 0, hi = 1; for (let k = 0; k < 30; k++) { const mm = (lo + hi) / 2; if (inside([a[0] + (p[0] - a[0]) * mm, a[1] + (p[1] - a[1]) * mm])) lo = mm; else hi = mm; } down.push([a[0] + (p[0] - a[0]) * lo, a[1] + (p[1] - a[1]) * lo, 1]); down.push([p[0], p[1], 0]); state = 2; }
    } else down.push([p[0], p[1], 0]);
  }
  const P = [], Nn = [], U = [], C = [], I = [];
  const LAT = 8;
  const wl = (x, z) => D.bed + D.water + shape.dipAt(x, z) + ext.uplAt(x, z);
  const ribbon = (cut, s0, dirSign) => {
    const NI = cut.length, start = P.length / 3;
    // arc length: upstream run counts down to 0 at its last point, downstream run up from the block's length
    const S = [0];
    for (let i = 1; i < NI; i++) S.push(S[i - 1] + Math.hypot(cut[i][0] - cut[i - 1][0], cut[i][1] - cut[i - 1][1]));
    for (let i = 0; i < NI; i++) {
      const p = cut[i], pa = cut[Math.max(0, i - 1)], pb = cut[Math.min(NI - 1, i + 1)];
      const t = V.norm([pb[0] - pa[0], 0, pb[1] - pa[1]]);
      let lat = [-t[2], t[0]];
      if (p[2]) { const nn = MS.rrNormal(p[0] * 0.999, p[1] * 0.999, hw, hd, r); lat = [-nn[2], nn[0]]; if (lat[0] * -t[2] + lat[1] * t[0] < 0) lat = [-lat[0], -lat[1]]; }
      const half = shape.floorHalf(p[0], p[1]) + 0.03;
      const s = dirSign < 0 ? S[i] - S[NI - 1] : s0 + S[i];
      for (let k = 0; k <= LAT; k++) {
        const u = (k / LAT) * 2 - 1, x = p[0] + lat[0] * u * half, z = p[1] + lat[1] * u * half;
        P.push(x, wl(p[0], p[1]), z); Nn.push(t[0], 0, t[2]); U.push(s, u); C.push(1, 0, 0);
      }
    }
    for (let i = 0; i < NI - 1; i++) for (let k = 0; k < LAT; k++) { const a = start + i * (LAT + 1) + k; I.push(a, a + 1, a + LAT + 2, a, a + LAT + 2, a + LAT + 1); }
  };
  if (up.length > 1) ribbon(up, 0, -1);
  if (down.length > 1) ribbon(down, blockLen, 1);
  MS.orient(P, I, () => [0, 1, 0]);
  return MS.rawMesh(P, Nn, U, C, I);
}

// ───────────────────────────── rocks + plants ─────────────────────────────
function makeProbe(ext) {
  const e = 0.004;
  return (x, z) => {
    const q = ext.sample(x, z);
    const hx = (ext.height(x + e, z) - ext.height(x - e, z)) / (2 * e), hz = (ext.height(x, z + e) - ext.height(x, z - e)) / (2 * e);
    return { y: q.y, s: q.s, ny: 1 / Math.hypot(hx, 1, hz), c: q.c, F: q.F, inc: q.inCanyon, upl: q.upl };
  };
}
function buildRocksExt(ext, shape, cam, lim, seed, o) {
  const rng = E.makeNoise(seed + 1071), rand = rng.rand, L = shape.layers, parts = [], blocks = [];
  const probe = makeProbe(ext);
  const colShape = { layers: L, dipAt: (x, z) => shape.dipAt(x, z) + ext.uplAt(x, z) };   // columns follow the uplifted strata
  const placed = [];
  const okFlat = (x, z, pad) => {
    if (ext.sdf(x, z) < pad) return null;
    const p = probe(x, z);
    if (p.ny < 0.9 || p.inc || p.c < p.F + 0.3) return null;
    return p;
  };
  // spires on the bench (the block holds 2 on 5.3 unit²), a few hoodoo groups (the block: one garden of 22)
  let ci = 40;
  scatter(cam, lim, seed + 1072, o.reach ?? 7, 3, (x, z, d, rnd) => {
    if (rnd() > (0.32 / (1 + (d / 6) ** 2)) / 3) return;
    if (d < 3.2) return;   // not right under the camera
    const p = okFlat(x, z, 0.12); if (!p || placed.some((q) => Math.hypot(q[0] - x, q[1] - z) < 0.5)) return;
    placed.push([x, z]);
    if (rnd() < 0.4) {
      const summit = p.s + 0.2 + 0.2 * rnd(), rad = 0.024 + 0.012 * rnd();
      parts.push(MS.buildColumn(colShape, rng, ci++, x, z, p.s - 0.02, Math.min(summit, 0.95), rad, true));
    } else {
      const count = 6 + Math.floor(rnd() * 10), hood = [];
      for (let t = 0, nh = 0; t < 400 && nh < count; t++) {
        const a = rnd() * 6.283, rr = Math.sqrt(rnd()) * 0.22, hx = x + Math.cos(a) * rr, hz = z + Math.sin(a) * rr * 0.8;
        const q = okFlat(hx, hz, 0.06); if (!q || hood.some((h) => Math.hypot(h[0] - hx, h[1] - hz) < 0.075)) continue;
        hood.push([hx, hz]);
        const members = 1 + Math.floor(rnd() * 3), dir = rnd() * 6.28;
        for (let m = 0; m < members && nh < count; m++, nh++) {
          const off = m * (0.014 + 0.01 * rnd()), mx = hx + Math.cos(dir) * off, mz = hz + Math.sin(dir) * off;
          const rad = 0.01 + 0.008 * rnd(), h = rad * (3.4 + 3.4 * rnd()) * (m ? 0.75 : 1);
          parts.push(MS.buildColumn(colShape, rng, ci++, mx, mz, q.s - 0.008, q.s + h, rad, rnd() < 0.85));
        }
      }
    }
  });
  // fallen blocks: on talus below hard beds, at cliff feet and along the canyon floor (the block's recipe and density)
  scatter(cam, lim, seed + 1073, o.blockReach ?? 6, 80, (x, z, d, rnd) => {
    if (rnd() > (64 / (1 + (d / 4) ** 2)) / 80 || ext.sdf(x, z) < 0.02) return;
    const p = probe(x, z);
    const lay = MS.layerAt(L, p.s);
    const talus = !lay.hard && p.ny > 0.45 && p.ny < 0.9;
    const floor = p.inc && p.c > p.F * 0.95 && p.c < p.F + 0.03 && p.ny > 0.6;
    const foot = p.ny > 0.9 && rand() < 0.04;
    if (!talus && !floor && !foot) return;
    if (talus && rand() > 0.55) return;
    let src = null;
    for (const q of L) if (q.bot >= lay.top - 1e-6 && q.hard) { src = q; break; }
    const big = rand() < 0.12 + 0.1 * sm(2, 6, d);   // further away only the bigger ones read
    const rad = (big ? 0.012 + 0.012 * rand() : 0.004 + 0.006 * rand()) * (floor ? 0.8 : 1);
    const col = (src || lay).lin.map((v) => v * (0.62 + 0.3 * rand()));
    const m = E.icosphere({ radius: rad, detail: 1, flat: true, displace: (v) => 0.28 * rng.simplex3(v[0] * 2.2 + blocks.length * 1.7, v[1] * 2.2, v[2] * 2.2) });
    E.paintMesh(m, col);
    blocks.push(E.transformMesh(m, E.mat4.trs([x, p.y + rad * 0.2, z], [rand() * 3, rand() * 6.28, rand() * 3], [1.25, 0.75, 1])));
  });
  return { columns: parts.length ? MS.concatMeshes(parts) : null, blocks: blocks.length ? MS.concatMeshes(blocks) : null, count: blocks.length, spires: placed.length };
}
function plantsExt(ext, cam, lim, seed, o) {
  const nn = E.makeNoise(seed + 1013), probe = makeProbe(ext), out = [];
  // the block: 46 junipers and 300 sage tufts on 5.3 unit² of mostly flat bench, in loose groups
  scatter(cam, lim, seed + 1014, o.plantReach ?? 9, 40, (x, z, d, rnd) => {
    if (out.length >= (o.plants ?? 2600)) return;
    if (ext.sdf(x, z) < 0.03) return;
    const juniper = rnd() < 0.14;
    const rate = (juniper ? 8.7 : 57 * sm(5, 2.5, d)) / (1 + (d / 9) ** 2);
    if (rnd() > rate / 40) return;
    if (nn.fbm2(x * (juniper ? 3.1 : 4) + 4, z * (juniper ? 3.1 : 4), { octaves: 2 }) < (juniper ? -0.1 : -0.05 + rnd() * 0.25)) return;
    const p = probe(x, z);
    if (p.ny < (juniper ? 0.9 : 0.86) || (p.inc && p.c < p.F + 0.01)) return;
    out.push(juniper
      ? { pos: [x, D.base + p.y - 0.002, z], yaw: rnd() * 6.283, species: 'juniper', scale: 0.05 + 0.035 * rnd(), tint: [0.92 + 0.1 * rnd(), 0.95, 0.88] }
      : { pos: [x, D.base + p.y - 0.001, z], yaw: rnd() * 6.283, species: rnd() < 0.7 ? 'sage' : 'blackbrush', scale: 0.011 + 0.009 * rnd(), tint: [1, 1, 0.95] });
  });
  return out;
}

/**
 * opts: seed (7), haze (1), camera (partial mesaCanyonExtendedCamera args or OrbitCamera options), outline (false),
 *       extent (60), ratio (1.022), plants (2600), vegetation (true), fog (0.035), fogColor ('#5A3A2C')
 * Returns { update, onPointer, dispose, ready, stats, camera, viewport, block, ext, setOutline(on), items }.
 */
export function createMesaCanyonExtended(engine, scene, opts = {}) {
  const t0 = performance.now();
  const seed = opts.seed ?? 7;
  const camOpt = opts.camera && opts.camera.target ? { ...MESA_EXT_CAMERA, ...opts.camera } : mesaCanyonExtendedCamera(opts.camera || {});
  const lim = (camOpt.fov * Math.PI) / 360 + (opts.wedgeMargin ?? 0.2);
  const { eye, fwd } = camFrame(camOpt);
  const items = [];
  const add = (m, mat, tr) => { const it = scene.add(m, mat, tr); items.push(it); return it; };
  let ext = null, terr = null;
  const timing = {};
  const block = createMesaCanyon(engine, scene, {
    extended: true, seed, haze: opts.haze, palette: opts.palette, environment: false, uplift: UPLIFT,
    dustArea: { hw: 3.6, hd: 3.6, r: 1.4, top: 0.82 },
    terrainMesh: ({ shape, G, T, pal }) => {
      const tb = performance.now();
      ext = makeExtendedMesa(shape);
      ext.uplAt = upliftAt;
      const own = MI.buildTerrain(shape, G, T, pal);   // the block's own vertices (cover, AO, normals) inside
      terr = buildTerrain(ext, shape, G, T, pal, own, camOpt, lim, opts);
      timing.terrain = Math.round(performance.now() - tb);
      return terr;
    },
    riverMesh: ({ shape, G }) => {
      // the block's own ribbon (without its end walls on the cut faces) + the continued river up- and downstream
      const own = MI.buildRiver(shape, G), I = own.indices, keepI = [];
      for (let t = 0; t < I.length; t += 3) if (own.colors[I[t] * 3 + 1] < 0.5 && own.colors[I[t + 1] * 3 + 1] < 0.5 && own.colors[I[t + 2] * 3 + 1] < 0.5) keepI.push(I[t], I[t + 1], I[t + 2]);
      const inner = MS.rawMesh(own.positions, own.normals, own.uvs, own.colors, new Uint32Array(keepI));
      return MS.concatMeshes([inner, buildRiverExt(ext, shape, G, own)]);
    },
  });
  const tBlock = performance.now();
  if (opts.environment !== false) scene.setEnvironment({ ...MESA_ENV, fog: opts.fog ?? 0.035, fogColor: opts.fogColor ?? '#5A3A2C' });

  const rk = buildRocksExt(ext, block.shape, camOpt, lim, seed, opts);
  if (rk.columns) add(rk.columns, { color: '#FFFFFF', roughness: 0.86, specular: 0.45 }, { position: [0, D.base, 0] });   // the block's materials
  if (rk.blocks) add(rk.blocks, { color: '#FFFFFF', roughness: 0.84, specular: 0.45 }, { position: [0, D.base, 0] });
  const tRocks = performance.now();
  const plants = opts.vegetation === false ? [] : plantsExt(ext, camOpt, lim, seed, opts);
  const veg = plants.length ? createVegetation(engine, scene, { instances: plants, seed: seed + 3, wind: { dir: [0.8, 0.3], strength: 0.4 },
    lod: { eye, near: opts.lodNear ?? 0.06, far: 0.015 }, autoUpdate: opts.autoUpdate }) : null;
  const tVeg = performance.now();

  const prevFit = scene.shadow.fit;
  scene.shadow.fit = opts.shadowFit || { center: [eye[0] + fwd[0] * 3.6, 0.7, eye[2] + fwd[1] * 3.6], radius: 5 };

  const outline = createOutline(engine, { hw: HW, r: HR, yAt: (x, z) => D.base + Math.max(ext.height(x, z), D.bed + D.water + block.shape.dipAt(x, z)), label: 'mesa-ext-outline' });
  let showOutline = !!opts.outline, disposed = false;
  const prevT = scene.onTransparent;
  const onTransparent = (ctx) => { if (prevT) prevT(ctx); if (!disposed && showOutline) outline.draw(ctx); };
  scene.onTransparent = onTransparent;
  const ready = Promise.all([block.ready, outline.ready, veg ? veg.ready : true]).then((r) => r.every(Boolean) && !disposed);

  const onPointer = (e, vp) => (disposed || !vp ? false : block.onPointer(e, vp));   // the block's own taps (river ripple, rockfall)
  const update = () => {};
  const setOutline = (on) => { showOutline = !!on; scene.changed(); };
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    if (scene.onTransparent === onTransparent) scene.onTransparent = prevT || null;
    for (const it of items) scene.remove(it);
    scene.shadow.fit = prevFit;
    veg?.dispose();
    block.dispose();
    scene.changed();
  };

  const vc = (m) => (m ? m.positions.length / 3 : 0);
  const blockObj = block.items.reduce((s, it) => s + vc(it.mesh), 0);
  const stats = {
    buildMs: Math.round(performance.now() - t0),
    phases: { blockAndTerrain: Math.round(tBlock - t0), ...timing, rocks: Math.round(tRocks - tBlock), vegetation: Math.round(tVeg - tRocks) },
    get vertices() { return vc(terr) + vc(block.river) + blockObj + vc(rk.columns) + vc(rk.blocks) + (veg ? veg.stats.drawnVertices : 0); },
    terrain: vc(terr), terrainGrid: terr.grid, triangles: terr.indices.length / 3, river: vc(block.river),
    blockObjects: blockObj, columns: vc(rk.columns), fallenBlocks: rk.count, spireSites: rk.spires,
    plants: veg ? veg.stats.perSpecies : {}, get vegetationVertices() { return veg ? veg.stats.drawnVertices : 0; },
  };
  return { update, onPointer, dispose, ready, stats, camera: { ...camOpt }, viewport: MESA_EXT_VIEWPORT, block, ext, items, setOutline };
}
