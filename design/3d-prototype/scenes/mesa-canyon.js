// Civilight 3D prototype — biome preset "메사 협곡" (mesa canyon).
// A rounded-square block cut out of red-rock canyon country in warm late light (no plinth, soft contact shadow only):
// flat-topped mesas and buttes with sheer walls standing on concave talus slopes, a deep winding gooseneck canyon
// with a slot-like inner gorge and stepped ledges, a thin silty river at the bottom, hoodoos and a tall spire,
// sparse juniper and sage scrub, fallen blocks on the talus, and a faint sun-lit dust haze.
//
// Every landform follows ONE stratigraphic column (MESA_STRATA): hard beds (sandstone, limestone, cap rock) stand as
// near-vertical cliffs with a ledge on top, soft beds (shale, siltstone) weather back into concave slopes. The rock is
// drawn by a per-pixel shader that colours by stratigraphic height (so even a one-cell cliff shows crisp bands),
// with laminations and cross-bedding, desert-varnish streaks hanging from the hard lips, bump-mapped bedding grooves,
// talus / sand cover and a warm canyon bounce light. The side cut shows the same strata.
//
//   import { createMesaCanyon, MESA_DIMS } from './scenes/mesa-canyon.js';
//   const mc = createMesaCanyon(engine, scene, { haze: 1 });
//   // pointer: mc.onPointer(pointerEvent, viewport)
//   //   pointerdown on the river → ripple (returns true: consumed, no orbit)
//   //   a tap (pointerdown + pointerup within 8 px / 400 ms) on rock → rockfall + dust puff (pointerup returns true)
//   //   anything else returns false so a drag still orbits the camera. {type: 'tap'} triggers immediately.
//   mc.dispose();
//
// createMesaCanyon wires scene.update (chained) unless opts.autoUpdate === false. River, haze and particles are
// driven by the frame time and only move while the viewport renders (make it live for continuous motion).

import * as E from '../engine.js';

const V = E.vec3;

// ───────────────────────────── layout (world units) ─────────────────────────────
export const MESA_DIMS = {
  slab: { width: 2.3, depth: 2.3, radius: 0.24 },   // same footprint as the other blocks
  base: 0.012,      // world y of the block bottom (tiny lift against z-fighting with the floor)
  bed: 0.112,       // canyon floor (stratigraphic height above the block bottom)
  water: 0.0075,    // river depth above the floor at the bank
  bench: 0.44,      // the plateau the canyon is cut into
  top: 0.985,       // highest mesa summit (relief is taller than the shallow blocks: the landform needs it)
  nx: 440, nz: 440, // terrain grid (≈ 5 mm cells: cliffs span several cells)
};

// One stratigraphic column, bottom → top. hard: cliff former (near-vertical face + ledge), else slope former.
// run: horizontal run per unit thickness of a slope bed; lam: lamination spacing; cross: cross-bedding strength.
export const MESA_STRATA = [
  { top: 0.070, col: '#584050', hard: 0, run: 1.0, lam: 0.010, amp: 0.12 },   // purple-grey shale (base of the cut)
  { top: 0.112, col: '#6E3A31', hard: 0, run: 1.0, lam: 0.008, amp: 0.12 },   // maroon mudstone (canyon floor)
  { top: 0.205, col: '#984A2F', hard: 1, run: 0.10, lam: 0.016, amp: 0.12, cross: 0.5 },   // dark red sandstone: inner gorge
  { top: 0.236, col: '#7B5A69', hard: 0, run: 1.05, lam: 0.006, amp: 0.16 },  // lavender siltstone
  { top: 0.256, col: '#E2D4B2', hard: 1, run: 0.16, lam: 0.010, amp: 0.06 },  // cream limestone ledge
  { top: 0.330, col: '#A9593F', hard: 0, run: 1.1, lam: 0.007, amp: 0.16 },   // red-orange siltstone slope
  { top: 0.402, col: '#C47E50', hard: 1, run: 0.10, lam: 0.018, amp: 0.12, cross: 0.7 },   // buff-orange sandstone: canyon rim
  { top: 0.440, col: '#8C4B38', hard: 0, run: 1.0, lam: 0.008, amp: 0.12 },   // red-brown beds up to the bench
  { top: 0.560, col: '#844234', hard: 0, run: 1.45, lam: 0.009, amp: 0.24 },  // banded chocolate-red shale: talus at the mesa feet
  { top: 0.690, col: '#A9502F', hard: 1, run: 0.09, lam: 0.016, amp: 0.14, cross: 0.5 },   // ledgy dark-red sandstone (lower wall)
  { top: 0.706, col: '#7C5465', hard: 0, run: 1.2, lam: 0.005, amp: 0.12 },   // thin purple parting: a ledge in the wall
  { top: 0.835, col: '#C8783F', hard: 1, run: 0.085, lam: 0.024, amp: 0.13, cross: 1.0 },  // massive cross-bedded orange sandstone (upper wall)
  { top: 0.875, col: '#EADFC4', hard: 1, run: 0.16, lam: 0.010, amp: 0.05 },  // white cap rock
  { top: 0.930, col: '#82697B', hard: 0, run: 1.1, lam: 0.007, amp: 0.14 },   // purple-grey slope
  { top: 0.985, col: '#D8BC98', hard: 1, run: 0.14, lam: 0.012, amp: 0.07 },  // pale summit cap
];

export const MESA_PALETTE = {
  sand: '#C98A5B',      // wind-blown sand on the bench and mesa tops
  soil: '#B07450',      // crusted soil
  wash: '#8D6A52',      // canyon floor gravel / wet sand
  varnish: '#2B1D18',   // desert varnish (manganese film)
  juniper: '#45553A', juniperDry: '#5E6644', bark: '#5A4636',
  sage: '#7C876A', sageDry: '#998F74',
  water: '#4E9C84',     // silty jade-green river (colour kept after 1 unit)
  waterScatter: '#7DB89A',
  dust: '#E2A472',
  bounce: '#FF8A50',    // warm light bounced between sunlit walls
  floor: '#140E0C',
};

// late afternoon: low warm sun from the left of the default camera (≈ 17° up), long shadows across the bench
export const MESA_ENV = {
  skyTop: '#26375E', skyHorizon: '#7E5A4C', ground: '#1A120E',
  sunDir: V.norm([-0.82, 0.31, 0.42]), sunColor: '#FFD3A6', sunIntensity: 4.7, softbox: 0.55, ambient: 1.15,
  fog: 0.025, fogColor: '#2C1E1E',
};

// canyon centre line (x, z): enters through the left face, winds through two goosenecks, leaves through the front face.
// The ends run straight and perpendicular to the faces so the river meets the cut cleanly.
export const MESA_CANYON = [[-1.6, -0.02], [-1.3, -0.02], [-1.05, -0.02], [-0.82, 0.04], [-0.64, -0.16], [-0.36, -0.22], [-0.12, -0.04],
  [-0.14, 0.24], [-0.4, 0.4], [-0.5, 0.64], [-0.3, 0.84], [-0.06, 0.9], [0.04, 1.02], [0.04, 1.3], [0.04, 1.6]];

// mesas / buttes / talus mounds: x, z, radius x, radius z, rotation, summit (stratigraphic), outline wobble
export const MESA_LANDFORMS = [
  [-0.42, -0.78, 0.44, 0.19, 0.18, 0.985, 0.13],   // the big mesa (back)
  [0.5, -0.62, 0.145, 0.115, 0.5, 0.93, 0.10],     // butte (back right)
  [1.06, -0.12, 0.2, 0.15, 1.2, 0.835, 0.12],      // low mesa cut by the right face
  [-0.96, -0.62, 0.12, 0.1, 0.2, 0.875, 0.1],      // small butte, back-left corner
  [0.68, 0.1, 0.022, 0.022, 0, 0.52, 0.05],        // talus cone under the spire
  [0.31, -0.18, 0.02, 0.02, 0, 0.50, 0.05],        // talus cone under the second spire
];
// spires (meshes): x, z, summit (stratigraphic), base radius
const SPIRES = [[0.68, 0.1, 0.80, 0.034], [0.31, -0.18, 0.66, 0.026]];
// hoodoo garden centre, radius, count
const HOODOOS = { at: [0.56, 0.6], radius: 0.3, count: 22 };

// ───────────────────────────── small helpers ─────────────────────────────
const cl = (x) => Math.max(0, Math.min(1, x));
const sm = (a, b, x) => { const t = cl((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const toHex = (rgb) => '#' + rgb.map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')).join('');
const shadeHex = (a, k) => toHex(E.hexToSrgb(a).map((v) => v * k));

function rrSdf(x, z, hw, hd, r) {
  const qx = Math.abs(x) - (hw - r), qz = Math.abs(z) - (hd - r);
  return Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - r;
}
function rrProject(x, z, hw, hd, r) {   // pull a rect-grid point into the rounded rect (corners only)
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
/** Flip triangles so the geometric normal agrees with want(a, b, c) (a direction). */
function orient(P, I, want) {
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    const g = V.cross([P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]]);
    if (V.dot(g, want(I[t], I[t + 1], I[t + 2])) < 0) { const tmp = I[t + 1]; I[t + 1] = I[t + 2]; I[t + 2] = tmp; }
  }
}
/** Concatenate meshes with typed arrays (mergeMeshes spreads into JS arrays, slow for big batches). */
function concatMeshes(list) {
  let nv = 0, ni = 0;
  for (const m of list) { nv += m.positions.length / 3; ni += m.indices.length; }
  const P = new Float32Array(nv * 3), N = new Float32Array(nv * 3), U = new Float32Array(nv * 2), C = new Float32Array(nv * 3), I = new Uint32Array(ni);
  let vo = 0, io = 0;
  for (const m of list) {
    const n = m.positions.length / 3;
    P.set(m.positions, vo * 3); N.set(m.normals, vo * 3); U.set(m.uvs.length ? m.uvs : new Float32Array(n * 2), vo * 2);
    C.set(m.colors.length ? m.colors : new Float32Array(n * 3).fill(1), vo * 3);
    for (let k = 0; k < m.indices.length; k++) I[io + k] = m.indices[k] + vo;
    vo += n; io += m.indices.length;
  }
  return rawMesh(P, N, U, C, I);
}

// ───────────────────────────── stratigraphy ─────────────────────────────
function makeStrata() {
  let bot = 0;
  return MESA_STRATA.map((L) => { const o = { ...L, bot, lin: E.color(L.col), cross: L.cross || 0 }; bot = L.top; return o; });
}
/** Stratigraphic colour at height s (same blend as the shader, without laminations). */
function strataColor(layers, s) {
  let c = layers[0].lin;
  for (let i = 1; i < layers.length; i++) c = mix3(c, layers[i].lin, sm(layers[i - 1].top - 0.0015, layers[i - 1].top + 0.0015, s));
  return c;
}
function layerAt(layers, s) { for (const L of layers) if (s <= L.top) return L; return layers[layers.length - 1]; }

/**
 * The universal wall profile: height P(w) at horizontal distance w from the canyon floor edge, climbing through every
 * bed: hard beds as near-vertical faces with a ledge on top, soft beds as concave slopes (gentle toe, steep top).
 * Valleys use P(c - floorHalfWidth); hills use P(W(summit) + d) with d the signed distance inside the rim.
 */
function makeProfile(layers, bed) {
  const K = [[0, bed]];
  let w = 0;
  for (const L of layers) {
    if (L.top <= bed) continue;
    const b = Math.max(L.bot, bed), t = L.top - b;
    if (L.hard) {
      w += t * L.run; K.push([w, L.top]);              // the face
      w += 0.004 + t * 0.22; K.push([w, L.top]);       // the ledge on top of the hard bed
    } else {
      const run = t * L.run;
      for (let i = 1; i <= 10; i++) { const u = i / 10; K.push([w + run * u, b + t * Math.pow(u, 1.55)]); }
      w += run;
    }
  }
  const P = (x) => {
    if (x <= 0) return K[0][1];
    if (x >= K[K.length - 1][0]) return K[K.length - 1][1];
    let lo = 0, hi = K.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (K[m][0] <= x) lo = m; else hi = m; }
    const a = K[lo], b = K[hi], u = (x - a[0]) / Math.max(1e-9, b[0] - a[0]);
    return a[1] + (b[1] - a[1]) * u;
  };
  const W = (s) => {   // first w where the profile reaches s
    if (s <= K[0][1]) return 0;
    for (let i = 1; i < K.length; i++) if (K[i][1] >= s) { const a = K[i - 1], b = K[i]; return a[0] + (b[0] - a[0]) * (s - a[1]) / Math.max(1e-9, b[1] - a[1]); }
    return K[K.length - 1][0];
  };
  return { P, W, knots: K, width: w };
}

// ───────────────────────────── shape (pure, testable in node) ─────────────────────────────
function catmull2(pts, per) {
  const out = [], n = pts.length;
  for (let i = 0; i < n - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(n - 1, i + 2)];
    for (let s = 0; s < per; s++) {
      const t = s / per, t2 = t * t, t3 = t2 * t;
      out.push([0, 1].map((k) => 0.5 * (2 * p1[k] + (-p0[k] + p2[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t3)));
    }
  }
  out.push(pts[n - 1].slice());
  return out;
}

function makeShape(seed) {
  const n = E.makeNoise(seed);
  const D = MESA_DIMS, layers = makeStrata(), prof = makeProfile(layers, D.bed);
  const dip = [0.004, -0.010];   // strata dip gently toward the front (downstream): s = y - dip · xz
  // canyon centre line, densely sampled, with arc length; chunked AABBs for fast nearest-segment queries
  const path = catmull2(MESA_CANYON, 24);
  const arc = [0];
  for (let i = 1; i < path.length; i++) arc.push(arc[i - 1] + Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]));
  const CH = 12, chunks = [];
  for (let i = 0; i < path.length - 1; i += CH) {
    const j = Math.min(path.length - 1, i + CH);
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (let k = i; k <= j; k++) { x0 = Math.min(x0, path[k][0]); x1 = Math.max(x1, path[k][0]); z0 = Math.min(z0, path[k][1]); z1 = Math.max(z1, path[k][1]); }
    chunks.push([i, j, x0, x1, z0, z1]);
  }
  /** distance to the centre line, arc length at the nearest point, side (+1 left of flow) */
  const canyon = (x, z) => {
    let best = 1e9, bs = 0, side = 1;
    for (const [i, j, x0, x1, z0, z1] of chunks) {
      const dx = Math.max(x0 - x, 0, x - x1), dz = Math.max(z0 - z, 0, z - z1);
      if (dx * dx + dz * dz >= best * best) continue;
      for (let k = i; k < j; k++) {
        const a = path[k], b = path[k + 1], ex = b[0] - a[0], ez = b[1] - a[1], L2 = ex * ex + ez * ez;
        const u = cl(((x - a[0]) * ex + (z - a[1]) * ez) / L2), px = a[0] + ex * u - x, pz = a[1] + ez * u - z, d = Math.hypot(px, pz);
        if (d < best) { best = d; bs = arc[k] + (arc[k + 1] - arc[k]) * u; side = (ex * (z - a[1]) - ez * (x - a[0])) > 0 ? 1 : -1; }
      }
    }
    return { d: best, s: bs, side };
  };
  const floorHalf = (x, z) => 0.046 + 0.01 * n.fbm2(x * 2.2 + 4, z * 2.2, { octaves: 2 });
  const forms = MESA_LANDFORMS.map(([cx, cz, rx, rz, rot, summit, wob], i) => ({ cx, cz, rx, rz, rot, summit, wob, i, Wt: prof.W(summit), c: Math.cos(rot), s: Math.sin(rot) }));
  const formField = (f, x, z) => {   // signed distance inside the rim (approx.), world units
    const lx = (x - f.cx) * f.c + (z - f.cz) * f.s, lz = -(x - f.cx) * f.s + (z - f.cz) * f.c;
    const qx = lx / f.rx, qz = lz / f.rz, r = Math.hypot(qx, qz), a = Math.atan2(qz, qx);
    const ca = Math.cos(a), sa = Math.sin(a);
    const wob = 1 + f.wob * n.fbm2(ca * 1.4 + f.i * 5.3, sa * 1.4 - f.i * 2.1, { octaves: 3 }) + f.wob * 0.35 * n.simplex2(ca * 4.1 + f.i, sa * 4.1);
    return (wob - r) * Math.sqrt(f.rx * f.rz);
  };
  /** raw stratigraphic height (above the block bottom, before dip) + classification */
  const sample = (x, z) => {
    const alc = 0.011 * n.fbm2(x * 15 + 3.1, z * 15 - 1.7, { octaves: 3 });   // alcoves, buttresses, gullies
    // bench: gentle swells and shallow pans
    const washD = 0;
    let g = D.bench + 0.004 * n.fbm2(x * 3 + 8, z * 3, { octaves: 3 }) - 0.005 * Math.max(0, n.fbm2(x * 4.5 + 1.3, z * 4.5 + 9, { octaves: 2 }) - 0.2);
    let form = -1;
    for (const f of forms) {
      const d = formField(f, x, z) + alc * (f.rx > 0.05 ? 1 : 0.3);
      const h = d >= 0 ? f.summit + 0.0025 * n.fbm2(x * 9 + f.i, z * 9, { octaves: 2 }) : prof.P(f.Wt + d);
      if (h > g) { g = h; form = f.i; }
    }
    const cy = canyon(x, z), F = floorHalf(x, z), c = cy.d + 0.009 * n.fbm2(x * 13 - 2, z * 13 + 5, { octaves: 3 });
    let y = g, inCanyon = 0;
    const hc = c < F ? D.bed - 0.009 * (1 - (c / F) ** 2) : prof.P(c - F);
    if (hc < y) { y = hc; inCanyon = 1; }
    return { y, form, c, F, cs: cy.s, inCanyon, wash: form < 0 && !inCanyon ? washD : 0 };
  };
  const dipAt = (x, z) => dip[0] * x + dip[1] * z;
  const height = (x, z) => sample(x, z).y + dipAt(x, z);
  return { n, layers, prof, sample, height, dipAt, dip, canyon, floorHalf, path, arc, forms };
}

// ───────────────────────────── terrain geometry ─────────────────────────────
function buildGrid() {
  const { slab, nx, nz } = MESA_DIMS;
  const hw = slab.width / 2, hd = slab.depth / 2, r = slab.radius, dx = slab.width / nx, dz = slab.depth / nz;
  const gx = new Float32Array((nx + 1) * (nz + 1)), gz = new Float32Array(gx.length);
  for (let j = 0, k = 0; j <= nz; j++) for (let i = 0; i <= nx; i++, k++) { const [x, z] = rrProject(-hw + i * dx, -hd + j * dz, hw, hd, r); gx[k] = x; gz[k] = z; }
  const ring = [];
  for (let i = 0; i <= nx; i++) ring.push(i);
  for (let j = 1; j <= nz; j++) ring.push(j * (nx + 1) + nx);
  for (let i = nx - 1; i >= 0; i--) ring.push(nz * (nx + 1) + i);
  for (let j = nz - 1; j >= 1; j--) ring.push(j * (nx + 1));
  return { gx, gz, ring, hw, hd, r, dx, dz, nx, nz };
}

/** Sample the shape on the grid: heights (with dip), normals, canyon data, horizon AO. */
function sampleGrid(shape, G) {
  const N = G.gx.length, WA = new Float32Array(N), Y = new Float32Array(N), S = new Float32Array(N), CD = new Float32Array(N), FH = new Float32Array(N), INC = new Uint8Array(N), FORM = new Int8Array(N), CS = new Float32Array(N);
  for (let k = 0; k < N; k++) {
    const x = G.gx[k], z = G.gz[k], q = shape.sample(x, z);
    S[k] = q.y; WA[k] = q.wash; Y[k] = q.y + shape.dipAt(x, z); CD[k] = q.c; FH[k] = q.F; INC[k] = q.inCanyon; FORM[k] = q.form; CS[k] = q.cs;
  }
  // normals from grid differences (rows / columns of the regular grid; projected corners are close enough)
  const { nx, nz, dx, dz } = G, NR = new Float32Array(N * 3);
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
    const k = j * (nx + 1) + i;
    const kl = j * (nx + 1) + Math.max(0, i - 1), kr = j * (nx + 1) + Math.min(nx, i + 1);
    const kd = Math.max(0, j - 1) * (nx + 1) + i, ku = Math.min(nz, j + 1) * (nx + 1) + i;
    const gxv = (Y[kr] - Y[kl]) / Math.max(1e-6, G.gx[kr] - G.gx[kl] || dx), gzv = (Y[ku] - Y[kd]) / Math.max(1e-6, G.gz[ku] - G.gz[kd] || dz);
    const l = Math.hypot(gxv, 1, gzv);
    NR[k * 3] = -gxv / l; NR[k * 3 + 1] = 1 / l; NR[k * 3 + 2] = -gzv / l;
  }
  // horizon-based ambient occlusion: 8 directions, distances up to ~0.32 (canyon interiors and cliff feet darken)
  const AO = new Float32Array(N);
  const dirs = [];
  for (let a = 0; a < 8; a++) dirs.push([Math.cos(a * Math.PI / 4 + 0.2), Math.sin(a * Math.PI / 4 + 0.2)]);
  const steps = [2, 4, 7, 11, 17, 26, 38, 54];
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
    const k = j * (nx + 1) + i, y0 = Y[k];
    let occ = 0;
    for (const [ux, uz] of dirs) {
      let best = 0;
      for (const st of steps) {
        const ii = Math.round(i + ux * st), jj = Math.round(j + uz * st);
        if (ii < 0 || jj < 0 || ii > nx || jj > nz) break;
        const dy = Y[jj * (nx + 1) + ii] - y0;
        if (dy > 0) best = Math.max(best, dy / Math.hypot(dy, st * dx));
      }
      occ += best;
    }
    AO[k] = 1 - 0.62 * occ / 8;
  }
  return { Y, S, NR, CD, FH, INC, FORM, CS, AO, WA };
}

/**
 * Terrain (world-space positions, y from the block bottom; add base when placing).
 * uv = (cover amount, ambient occlusion), colour = cover colour (sand / talus / wash), the rock comes from the shader.
 */
function buildTerrain(shape, G, T, pal) {
  const { gx, gz, nx, nz } = G, N = gx.length, L = shape.layers, n = shape.n;
  const P = new Float32Array(N * 3), U = new Float32Array(N * 2), C = new Float32Array(N * 3);
  const sand = E.color(pal.sand), soil = E.color(pal.soil), wash = E.color(pal.wash);
  for (let k = 0; k < N; k++) {
    const x = gx[k], z = gz[k], s = T.S[k], ny = T.NR[k * 3 + 1];
    P[k * 3] = x; P[k * 3 + 1] = T.Y[k]; P[k * 3 + 2] = z;
    const n1 = n.fbm2(x * 7 + 1.7, z * 7, { octaves: 3 }), n2 = n.value2(x * 31, z * 31);
    const lay = layerAt(L, s);
    let cov = 0, col = sand;
    if (ny > 0.9) {
      // flats: wind-blown sand and crusted soil; thinner on the mesa summits (cap rock shows through)
      const summit = s > MESA_DIMS.bench + 0.06;
      // slickrock: broad patches where the bench bed is swept bare
      const slick = summit ? 1 : sm(0.18, -0.12, n.fbm2(x * 2.2 - 5, z * 2.2 + 3, { octaves: 3 }));
      cov = (summit ? 0.45 : 0.9) * sm(0.9, 0.97, ny) * cl(0.75 + n1 * 0.9) * (0.25 + 0.75 * slick);
      col = mix3(sand, soil, cl(0.5 + n1 * 1.4) * 0.7);
      if (T.WA[k] > 0.05) { col = mix3(col, mix3(sand, [0.62, 0.45, 0.33], 0.4), T.WA[k]); cov = Math.max(cov, 0.95 * T.WA[k]); }   // pale sand in the washes
    }
    if (!lay.hard && ny <= 0.95 && ny > 0.42) {
      // talus on soft beds: rubble shed by the hard bed above it, finer and redder lower down
      let above = null;
      for (const q of L) if (q.bot >= lay.top - 1e-6 && q.hard) { above = q; break; }
      const rub = mix3(lay.lin, above ? above.lin : lay.lin, 0.55).map((v) => v * (0.8 + 0.14 * n2));
      const tc = sm(0.42, 0.62, ny) * (1 - sm(0.9, 0.95, ny)) * cl(0.55 + n1);
      if (tc > cov * 0.8) { col = mix3(col, rub, cl(tc / Math.max(1e-3, tc + cov * 0.5))); cov = Math.max(cov, tc * 0.78); }
    }
    if (T.INC[k] && T.CD[k] < T.FH[k] + 0.012) { col = wash; cov = 0.9 * sm(0.75, 0.92, ny); }   // canyon floor: gravel / wet sand
    U[k * 2] = cov; U[k * 2 + 1] = T.AO[k];
    C[k * 3] = col[0]; C[k * 3 + 1] = col[1]; C[k * 3 + 2] = col[2];
  }
  const I = new Uint32Array(nx * nz * 6), Y = T.Y;
  let t = 0;
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 2, d = a + nx + 1;
    // diagonal along the closer heights: cliff edges that cross the grid stay clean, not saw-toothed
    if (Math.abs(Y[b] - Y[d]) < Math.abs(Y[a] - Y[c])) { I[t++] = a; I[t++] = b; I[t++] = d; I[t++] = b; I[t++] = c; I[t++] = d; }
    else { I[t++] = a; I[t++] = b; I[t++] = c; I[t++] = a; I[t++] = c; I[t++] = d; }
  }
  orient(P, I, () => [0, 1, 0]);
  return rawMesh(P, new Float32Array(T.NR), U, C, I);
}

/** Side cut (the strata show through it, drawn by the rock shader) + bottom cap. uv.y ≥ 2 flags the cut. */
function buildSkirt(G, T) {
  const { gx, gz, ring, hw, hd, r } = G;
  const SP = [], SN = [], SU = [], SC = [], SI = [];
  const R = ring.length, ROWS = 3;
  for (let k = 0; k < R; k++) {
    const q = ring[k], x = gx[q], z = gz[q], nn = rrNormal(x, z, hw, hd, r), top = T.Y[q];
    for (let j = 0; j <= ROWS; j++) { const y = top * (1 - j / ROWS); SP.push(x, y, z); SN.push(...nn); SU.push(0, 2.95); SC.push(1, 1, 1); }
  }
  const RS = ROWS + 1;
  for (let k = 0; k < R; k++) { const a = k * RS, b = ((k + 1) % R) * RS; for (let j = 0; j < ROWS; j++) SI.push(a + j, a + j + 1, b + j + 1, a + j, b + j + 1, b + j); }
  orient(SP, SI, (a, b, c) => [SN[a * 3] + SN[b * 3] + SN[c * 3], 0, SN[a * 3 + 2] + SN[b * 3 + 2] + SN[c * 3 + 2]]);
  const capStart = SP.length / 3, capI = [];
  SP.push(0, 0, 0); SN.push(0, -1, 0); SU.push(0, 2.5); SC.push(1, 1, 1);
  for (let k = 0; k < R; k++) { const q = ring[k]; SP.push(gx[q], 0, gz[q]); SN.push(0, -1, 0); SU.push(0, 2.5); SC.push(1, 1, 1); }
  for (let k = 0; k < R; k++) capI.push(capStart, capStart + 1 + k, capStart + 1 + ((k + 1) % R));
  orient(SP, capI, () => [0, -1, 0]);
  SI.push(...capI);
  return rawMesh(SP, SN, SU, SC, SI);
}

/** Shadow caster / fallback: the terrain + cut pushed 2.5 mm into the rock along the normals, baked strata colours. */
function buildProxy(shape, meshes) {
  const m = concatMeshes(meshes), P = m.positions, Nn = m.normals, C = m.colors, base = 0;
  for (let k = 0; k < P.length / 3; k++) {
    const s = P[k * 3 + 1] - base - shape.dipAt(P[k * 3], P[k * 3 + 2]);
    const c = strataColor(shape.layers, s), cov = m.uvs[k * 2];
    const cc = mix3(c, [C[k * 3], C[k * 3 + 1], C[k * 3 + 2]], cl(cov));
    C[k * 3] = cc[0]; C[k * 3 + 1] = cc[1]; C[k * 3 + 2] = cc[2];
    P[k * 3] -= Nn[k * 3] * 0.0025; P[k * 3 + 1] -= Nn[k * 3 + 1] * 0.0025; P[k * 3 + 2] -= Nn[k * 3 + 2] * 0.0025;
  }
  m.bounds = E.computeBounds(P);
  return m;
}

// ───────────────────────────── rock meshes: spires, hoodoos, fallen blocks ─────────────────────────────
/** Lathe column following the strata: hard beds bulge out, soft beds pinch in; angular noise breaks the symmetry. */
function buildColumn(shape, rng, i, x, z, y0, summit, rad, cap) {
  const L = shape.layers, prof = [], STEPS = Math.max(24, Math.round((summit - y0) / 0.0035));
  const dipH = shape.dipAt(x, z);
  prof.push([0, y0 - 0.03], [rad * 1.25, y0 - 0.03]);
  for (let k = 0; k <= STEPS; k++) {
    const s = y0 + (summit - y0) * k / STEPS, lay = layerAt(L, s);
    const taper = 1 - 0.42 * Math.pow((s - y0) / Math.max(0.03, summit - y0), 0.8);
    // soft beds pinch, hard beds stand out; a smooth blend over a few mm
    let hardW = 0;
    for (const q of L) hardW = Math.max(hardW, q.hard ? sm(q.bot - 0.004, q.bot + 0.003, s) * (1 - sm(q.top - 0.003, q.top + 0.004, s)) : 0);
    const knob = cap ? 0.16 * Math.sin(s * (300 + 40 * Math.sin(i)) + i) + 0.07 * Math.sin(s * 710 + i * 2) : 0.08 * Math.sin(s * 160 + i);
    const r = rad * taper * (0.72 + 0.28 * hardW) * (1 + knob) * (k === 0 ? 1.2 : 1);
    prof.push([r, s]);
  }
  if (cap) { const rt = rad * 0.66; prof.push([rt * 1.15, summit + 0.001], [rt * 1.15, summit + 0.001], [rt * 1.2, summit + 0.008], [rt * 1.05, summit + 0.012], [rt * 0.55, summit + 0.016], [0, summit + 0.017]); }
  else prof.push([rad * 0.3, summit + 0.004], [0, summit + 0.006]);
  const SEG = rad > 0.02 ? 32 : 18;
  const m = E.lathe(prof, { segments: SEG });
  const P = m.positions, nv = P.length / 3, ph = i * 2.37;
  for (let k = 0; k < nv; k++) {
    const px = P[k * 3], py = P[k * 3 + 1], pz = P[k * 3 + 2], a = Math.atan2(pz, px), c = Math.cos(a), s = Math.sin(a);
    const f = 1 + 0.2 * rng.simplex2(c * 1.2 + ph, s * 1.2 + py * 3) + 0.08 * rng.simplex2(c * 3 + ph, s * 3 + py * 25);
    P[k * 3] = px * f; P[k * 3 + 2] = pz * f * 0.85; P[k * 3 + 1] = py + dipH;
  }
  E.computeNormals(m);
  const C = m.colors, capC = E.color('#B98A68'), sandC = E.color(MESA_PALETTE.sand);
  for (let k = 0; k < nv; k++) {
    const s = P[k * 3 + 1] - dipH, a = Math.atan2(P[k * 3 + 2], P[k * 3]);
    let col = strataColor(L, s);
    col = col.map((v) => v * (1 + 0.1 * Math.sin(s * 700 + 1.3 * rng.simplex2(Math.cos(a) * 2, Math.sin(a) * 2))));
    if (cap && s > summit) col = capC;
    const streak = cl((rng.simplex2(Math.cos(a) * 7 + ph, Math.sin(a) * 7) - 0.2) * 2) * sm(summit - 0.25, summit, s);
    col = mix3(col, [0.03, 0.02, 0.017], 0.55 * streak);
    col = mix3(col, sandC, 0.6 * sm(y0 + 0.02, y0 - 0.01, s));
    C[k * 3] = col[0]; C[k * 3 + 1] = col[1]; C[k * 3 + 2] = col[2];
  }
  return E.transformMesh(m, E.mat4.trs([x, 0, z], [0, i * 1.3, 0], [1, 1, 1]));
}

function probeGrid(G, T, x, z) {   // nearest grid sample
  const i = Math.round((x + G.hw) / G.dx), j = Math.round((z + G.hd) / G.dz);
  if (i < 0 || j < 0 || i > G.nx || j > G.nz) return null;
  const k = j * (G.nx + 1) + i;
  return { k, y: T.Y[k], s: T.S[k], ny: T.NR[k * 3 + 1], c: T.CD[k], F: T.FH[k], inc: T.INC[k], form: T.FORM[k] };
}

function buildRocks(shape, G, T, seed) {
  const rng = E.makeNoise(seed + 71), rand = rng.rand, parts = [], L = shape.layers;
  const { hw, hd, r } = G;
  // spires on their talus cones
  SPIRES.forEach(([x, z, summit, rad], i) => {
    const p = probeGrid(G, T, x, z);
    parts.push(buildColumn(shape, rng, i + 1, x, z, p.s - 0.02, summit, rad, true));
  });
  // hoodoo garden: knobbly soft-rock columns with hard caps, in small groups (some fused into fins) on the bench
  const hood = [];
  let nh = 0;
  for (let tries = 0; tries < 4000 && nh < HOODOOS.count; tries++) {
    const a = rand() * Math.PI * 2, rr = Math.sqrt(rand()) * HOODOOS.radius;
    const x = HOODOOS.at[0] + Math.cos(a) * rr, z = HOODOOS.at[1] + Math.sin(a) * rr * 0.8;
    if (rrSdf(x, z, hw, hd, r) > -0.08) continue;
    const p = probeGrid(G, T, x, z);
    if (!p || p.ny < 0.9 || p.inc || p.c < p.F + 0.3) continue;
    if (hood.some((q) => Math.hypot(q[0] - x, q[1] - z) < 0.075)) continue;
    hood.push([x, z]);
    const members = 1 + Math.floor(rand() * 3), dir = rand() * 6.28;
    for (let m = 0; m < members && nh < HOODOOS.count; m++, nh++) {
      const off = m * (0.014 + 0.01 * rand()), mx = x + Math.cos(dir) * off, mz = z + Math.sin(dir) * off;
      const q = probeGrid(G, T, mx, mz) || p;
      const rad = 0.01 + 0.008 * rand(), h = rad * (3.4 + 3.4 * rand()) * (m ? 0.75 : 1);
      parts.push(buildColumn(shape, rng, 10 + nh, mx, mz, q.s - 0.008, q.s + h, rad, rand() < 0.85));
    }
  }
  // fallen blocks: on talus below hard beds, at cliff feet and along the canyon floor
  const blocks = [];
  for (let tries = 0; tries < 40000 && blocks.length < 340; tries++) {
    const x = (rand() * 2 - 1) * hw, z = (rand() * 2 - 1) * hd;
    if (rrSdf(x, z, hw, hd, r) > -0.02) continue;
    const p = probeGrid(G, T, x, z); if (!p) continue;
    const lay = layerAt(L, p.s);
    const talus = !lay.hard && p.ny > 0.45 && p.ny < 0.9;
    const floor = p.inc && p.c > p.F * 0.95 && p.c < p.F + 0.03 && p.ny > 0.6;
    const foot = p.ny > 0.9 && rand() < 0.04;
    if (!talus && !floor && !foot) continue;
    if (talus && rand() > 0.55) continue;
    let src = null;
    for (const q of L) if (q.bot >= lay.top - 1e-6 && q.hard) { src = q; break; }
    const big = rand() < 0.12;
    const rad = (big ? 0.012 + 0.012 * rand() : 0.004 + 0.006 * rand()) * (floor ? 0.8 : 1);
    const col = (src || lay).lin.map((v) => v * (0.62 + 0.3 * rand()));
    const m = E.icosphere({ radius: rad, detail: 1, flat: true, displace: (v) => 0.28 * rng.simplex3(v[0] * 2.2 + blocks.length * 1.7, v[1] * 2.2, v[2] * 2.2) });
    E.paintMesh(m, col);
    blocks.push(E.transformMesh(m, E.mat4.trs([x, p.y + rad * 0.2, z], [rand() * 3, rand() * 6.28, rand() * 3], [1.25, 0.75, 1])));
  }
  return { columns: concatMeshes(parts), blocks: concatMeshes(blocks), hoodoos: nh };
}

// ───────────────────────────── scrub: juniper + sage ─────────────────────────────
function buildScrub(shape, G, T, pal, seed) {
  const rng = E.makeNoise(seed + 13), rand = rng.rand, { hw, hd, r } = G;
  const parts = [], picks = [];
  const ok = (x, z, minNy) => {
    if (rrSdf(x, z, hw, hd, r) > -0.03) return null;
    const p = probeGrid(G, T, x, z);
    if (!p || p.ny < minNy) return null;
    if (p.inc && p.c < p.F + 0.01) return null;
    if (Math.hypot(x - HOODOOS.at[0], z - HOODOOS.at[1]) < 0.08) return null;
    return p;
  };
  // junipers: gnarled short trunk, a few dense lumpy foliage clumps
  let nJ = 0;
  for (let tries = 0; tries < 8000 && nJ < 46; tries++) {
    const x = (rand() * 2 - 1) * hw, z = (rand() * 2 - 1) * hd, p = ok(x, z, 0.9);
    if (!p) continue;
    if (rng.fbm2(x * 3.1 + 4, z * 3.1, { octaves: 2 }) < -0.1) continue;   // loose groups, open ground between
    if (picks.some((q) => Math.hypot(q[0] - x, q[1] - z) < 0.06)) continue;
    picks.push([x, z]); nJ++;
    const h = 0.03 + 0.03 * rand(), lean = (rand() - 0.5) * 0.4, yaw = rand() * 6.28;
    const tone = mix3(E.color(pal.juniper), E.color(pal.juniperDry), rand() * 0.6).map((v) => v * (0.85 + 0.25 * rand()));
    const trunkPts = [[0, -0.004, 0], [0.002, h * 0.25, 0.001], [lean * h * 0.4, h * 0.5, 0.002], [lean * h * 0.6 + 0.003, h * 0.62, -0.002]];
    const trunk = E.loft(trunkPts, { radius: (u) => 0.0032 * (1 - 0.6 * u), radialSegments: 5, segments: 8, caps: false });
    E.paintMesh(trunk, pal.bark);
    const M = E.mat4.trs([x, p.y, z], [0, yaw, 0], [1, 1, 1]);
    parts.push(E.transformMesh(trunk, M));
    const nb = 3 + Math.floor(rand() * 3);
    for (let b = 0; b < nb; b++) {
      const br = h * (0.26 + 0.14 * rand()) * (b === 0 ? 1.15 : 1), a = rand() * 6.28;
      const cx = Math.cos(a) * h * 0.24 * (b ? 1 : 0.3) + lean * h * 0.3, cz = Math.sin(a) * h * 0.24 * (b ? 1 : 0.3), cy = h * (b === 0 ? 0.42 : 0.22 + 0.42 * rand());
      const blob = E.icosphere({ radius: br, detail: 1, displace: (v) => 0.3 * rng.simplex3(v[0] * 2.6 + b * 3 + nJ, v[1] * 2.6, v[2] * 2.6) });
      E.paintMesh(blob, (pp, nn) => tone.map((v) => v * (0.7 + 0.45 * cl(nn[1] * 0.5 + 0.5))));
      parts.push(E.transformMesh(blob, E.mat4.multiply(M, E.mat4.trs([cx, cy, cz], [rand(), rand() * 6, 0], [1.1, 0.8, 1]))));
    }
  }
  // sage / blackbrush: low grey-green tufts of a few lobes, scattered over the flats, denser in patches
  let nS = 0;
  for (let tries = 0; tries < 30000 && nS < 300; tries++) {
    const x = (rand() * 2 - 1) * hw, z = (rand() * 2 - 1) * hd, p = ok(x, z, 0.86);
    if (!p) continue;
    if (rng.fbm2(x * 4 + 11, z * 4, { octaves: 2 }) < -0.05 + rand() * 0.25) continue;
    nS++;
    const size = 0.0045 + 0.0045 * rand();
    const tone = mix3(E.color(pal.sage), E.color(pal.sageDry), rand()).map((v) => v * (0.8 + 0.3 * rand()));
    const lobes = 2 + Math.floor(rand() * 3), yaw = rand() * 6.28;
    for (let b = 0; b < lobes; b++) {
      const a = yaw + b * 2.1 + rand(), off = b ? size * (0.6 + 0.5 * rand()) : 0, rad = size * (b ? 0.6 + 0.3 * rand() : 1);
      const m = E.icosphere({ radius: rad, detail: 1, displace: (v) => 0.35 * rng.simplex3(v[0] * 3.5 + nS + b * 7, v[1] * 3.5, v[2] * 3.5) });
      E.paintMesh(m, (pp, nn) => tone.map((v) => v * (0.6 + 0.5 * cl(nn[1] * 0.5 + 0.5))));
      parts.push(E.transformMesh(m, E.mat4.trs([x + Math.cos(a) * off, p.y + rad * 0.2, z + Math.sin(a) * off], [rand() * 0.3, rand() * 6.28, 0], [1.15, 0.7, 1.0])));
    }
  }
  return { mesh: concatMeshes(parts), junipers: nJ, sage: nS };
}

// ───────────────────────────── river ribbon ─────────────────────────────
/** Water surface along the canyon floor (uv = arc length, lateral -1..1; normal slot = flow tangent) + end walls. */
function buildRiver(shape, G) {
  const { hw, hd, r } = G, D = MESA_DIMS;
  const pts = catmull2(MESA_CANYON, 40);
  // keep the part inside the footprint, with exact crossing points on the faces
  const inside = (p) => rrSdf(p[0], p[1], hw, hd, r) < 0;
  const cut = [];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    if (inside(p)) {
      if (cut.length === 0 && i > 0) { const a = pts[i - 1]; let lo = 0, hi = 1; for (let k = 0; k < 30; k++) { const m = (lo + hi) / 2; if (inside([a[0] + (p[0] - a[0]) * m, a[1] + (p[1] - a[1]) * m])) hi = m; else lo = m; } cut.push([a[0] + (p[0] - a[0]) * hi, a[1] + (p[1] - a[1]) * hi, 1]); }
      cut.push([p[0], p[1], 0]);
    } else if (cut.length && !cut.done) {
      const a = pts[i - 1]; let lo = 0, hi = 1; for (let k = 0; k < 30; k++) { const m = (lo + hi) / 2; if (inside([a[0] + (p[0] - a[0]) * m, a[1] + (p[1] - a[1]) * m])) lo = m; else hi = m; }
      cut.push([a[0] + (p[0] - a[0]) * lo, a[1] + (p[1] - a[1]) * lo, 1]); cut.done = true;
    }
  }
  const P = [], Nn = [], U = [], C = [], I = [];
  const LAT = 8, NI = cut.length;
  let s = 0;
  const wl = (x, z) => D.bed + D.water + shape.dipAt(x, z);
  for (let i = 0; i < NI; i++) {
    const p = cut[i], pa = cut[Math.max(0, i - 1)], pb = cut[Math.min(NI - 1, i + 1)];
    if (i > 0) s += Math.hypot(p[0] - cut[i - 1][0], p[1] - cut[i - 1][1]);
    const t = V.norm([pb[0] - pa[0], 0, pb[1] - pa[1]]);
    let lat = [-t[2], t[0]];
    if (p[2]) { const nn = rrNormal(p[0] * 0.999, p[1] * 0.999, hw, hd, r); lat = [-nn[2], nn[0]]; if (lat[0] * -t[2] + lat[1] * t[0] < 0) lat = [-lat[0], -lat[1]]; }
    const half = shape.floorHalf(p[0], p[1]) + 0.03;
    for (let k = 0; k <= LAT; k++) {
      const u = (k / LAT) * 2 - 1, x = p[0] + lat[0] * u * half, z = p[1] + lat[1] * u * half;
      P.push(x, wl(p[0], p[1]), z); Nn.push(t[0], 0, t[2]); U.push(s, u); C.push(1, 0, 0);
    }
  }
  for (let i = 0; i < NI - 1; i++) for (let k = 0; k < LAT; k++) { const a = i * (LAT + 1) + k; I.push(a, a + 1, a + LAT + 2, a, a + LAT + 2, a + LAT + 1); }
  orient(P, I, () => [0, 1, 0]);
  // end walls on the cut faces: from the water down to the floor where the floor is below the water
  for (const i of [0, NI - 1]) {
    const p = cut[i], nn = rrNormal(p[0] * 0.999, p[1] * 0.999, hw, hd, r), start = P.length / 3, w0 = wl(p[0], p[1]);
    const half = shape.floorHalf(p[0], p[1]) + 0.03, lat = [-nn[2], nn[0]], WS = 24;
    for (let k = 0; k <= WS; k++) {
      const u = (k / WS) * 2 - 1, x = p[0] + lat[0] * u * half, z = p[1] + lat[1] * u * half;
      const fl = Math.min(w0, shape.height(x, z));
      P.push(x, w0, z, x, fl, z); Nn.push(...nn, ...nn); U.push(0, u, 0, u); C.push(1, 1, 0, 1, 1, 0);
    }
    const wi = [];
    for (let k = 0; k < WS; k++) { const a = start + k * 2; wi.push(a, a + 1, a + 3, a, a + 3, a + 2); }
    orient(P, wi, () => nn);
    I.push(...wi);
  }
  return rawMesh(P, Nn, U, C, I);
}

// ───────────────────────────── shaders ─────────────────────────────
const NL = 16;   // max strata in the uniform
const ROCK_WGSL = /* wgsl */`
struct RockU {
  dims: vec4f,     // half width, half depth, corner radius, block bottom y
  dip: vec4f,      // dip x, dip z, varnish strength, bump strength
  bounce: vec4f,   // warm bounce colour (linear), strength
  misc: vec4f,     // layer count, lamination strength, grain strength, 0
  lay0: array<vec4f, ${NL}>,   // top (stratigraphic), colour rgb (linear)
  lay1: array<vec4f, ${NL}>,   // hard, lamination spacing, lamination amplitude, cross-bedding
};
@group(1) @binding(0) var<uniform> RU: RockU;

fn mcHash(c: vec2i) -> f32 {
  var h: u32 = bitcast<u32>(c.x) * 1664525u + bitcast<u32>(c.y) * 1013904223u + 12345u;
  h = h ^ (h >> 16u); h = h * 2246822519u; h = h ^ (h >> 13u); h = h * 3266489917u; h = h ^ (h >> 16u);
  return f32(h) * (1.0 / 4294967296.0);
}
fn mcNoise(p: vec2f) -> f32 {
  let i = vec2i(floor(p));
  let f = fract(p);
  let u = f * f * (vec2f(3.0) - 2.0 * f);
  return mix(mix(mcHash(i), mcHash(i + vec2i(1, 0)), u.x), mix(mcHash(i + vec2i(0, 1)), mcHash(i + vec2i(1, 1)), u.x), u.y);
}
// true when any channel is NaN or infinite (exponent bits all set)
fn mcBad(c: vec3f) -> bool {
  let b = bitcast<vec3u>(c) & vec3u(0x7f800000u);
  return any(b == vec3u(0x7f800000u));
}
fn mcFbm(p: vec2f) -> f32 { return mcNoise(p) * 0.55 + mcNoise(p * 2.07 + vec2f(5.2, 1.3)) * 0.3 + mcNoise(p * 4.3 + vec2f(1.7, 9.2)) * 0.15; }

struct ROut {
  @builtin(position) pos: vec4f,
  @location(0) wp: vec3f,
  @location(1) nrm: vec3f,
  @location(2) uv: vec2f,
  @location(3) cov: vec3f,
};
@vertex fn vs_rock(@location(0) p: vec3f, @location(1) n: vec3f, @location(2) uv: vec2f, @location(3) col: vec3f) -> ROut {
  var o: ROut;
  let w = p + vec3f(0.0, RU.dims.w, 0.0);
  o.wp = w; o.nrm = n; o.uv = uv; o.cov = col;
  o.pos = F.viewProj * vec4f(w, 1.0);
  return o;
}

@fragment fn fs_rock(v: ROut) -> @location(0) vec4f {
  let p = v.wp;
  let ng = normalize(v.nrm);
  let isCut = v.uv.y >= 1.99;
  let ao = select(v.uv.y, v.uv.y - 2.0, isCut);
  // stratigraphic height; boundaries wander a little so they are never ruler-straight
  let s0 = p.y - RU.dims.w - dot(p.xz, RU.dip.xy);
  let s = s0 + (mcNoise(p.xz * 22.0) - 0.5) * 0.003;
  // horizontal coordinate along the face (for streaks and joints)
  let fn2 = ng.xz + vec2f(1e-4, 0.0);
  let tdir = normalize(vec2f(-fn2.y, fn2.x));
  let u = dot(p.xz, tdir);
  let fwp = max(length(fwidth(p)), 1e-6);   // world size of a pixel: fades detail finer than ~2 px

  // layer blend: colour, hardness, lamination parameters; lip = top of the nearest hard bed at or above s
  var col = RU.lay0[0].yzw;
  var l1 = RU.lay1[0];
  var lip = 10.0;
  var below = 0.0;
  let nl = i32(RU.misc.x);
  for (var i = 0; i < ${NL}; i++) {
    if (i >= nl) { break; }
    let top = RU.lay0[i].x;
    let bot = select(0.0, RU.lay0[max(i - 1, 0)].x, i > 0);
    if (i > 0) {
      let w = smoothstep(bot - 0.0012, bot + 0.0012, s);
      col = mix(col, RU.lay0[i].yzw, w);
      l1 = mix(l1, RU.lay1[i], w);
    }
    if (RU.lay1[i].x > 0.5 && top >= s && top < lip) { lip = top; }
  }
  below = lip - s;
  let steep = 1.0 - smoothstep(0.38, 0.72, ng.y);

  // laminations / cross-bedding: thin brightness bands, inclined within sets in the cross-bedded sandstones
  let setI = floor(s / 0.045);
  let cdir = select(vec2f(0.8, 0.6), vec2f(-0.5, 0.86), fract(setI * 0.5) > 0.25);
  let lamC = s + l1.w * 0.12 * dot(p.xz, cdir) * (0.6 + 0.4 * mcNoise(vec2f(setI * 3.1, 0.0)));
  let lph = lamC / max(l1.y, 1e-3) * 6.2831853 + (mcNoise(vec2f(u * 9.0, s * 40.0)) - 0.5) * 2.0;
  let lamAA = sat(1.0 - fwidth(lph) * 0.35);
  let lam = sin(lph) * l1.z * lamAA * RU.misc.y;
  col *= 1.0 + lam;
  // broad tonal variation within a bed (reduction spots, iron staining)
  col *= 0.9 + 0.2 * mcFbm(vec2f(u * 6.0, s * 18.0) + p.xz * 2.0);

  // desert varnish: dark streaks hanging from the lip of each hard bed, on steep faces only
  let st1 = mix(0.5, mcNoise(vec2f(u * 70.0, 0.5)), sat(1.0 - fwp * 70.0 * 0.6));
  let st2 = mcNoise(vec2f(u * 21.0, 3.7));
  let len = 0.02 + 0.09 * mcNoise(vec2f(u * 13.0, 7.1));
  let streak = smoothstep(0.42, 0.8, st1 * 0.6 + st2 * 0.55) * exp(-below / len);
  let film = 0.18 * smoothstep(0.5, 1.0, l1.x);
  let varn = sat((streak * 0.85 + film) * steep * RU.dip.z) * select(1.0, 0.0, isCut);
  col = mix(col, col * 0.22 + vec3f(0.018, 0.012, 0.01), varn);

  // cover (sand, talus rubble, canyon gravel), broken up per pixel
  let cn = mcFbm(p.xz * 60.0) - 0.5;
  let cov = select(sat(v.uv.x * 1.25 + cn * 0.9 * (1.0 - v.uv.x * 0.4)), 0.0, isCut);
  let grain = (mcNoise(p.xz * 320.0) - 0.5) * 0.14 * RU.misc.z * sat(1.0 - fwp * 320.0 * 0.6);
  let cc = v.cov * (1.0 + grain + cn * 0.18);
  var base = mix(col, cc, cov) * mix(0.55, 1.0, ao);

  // bump: bedding grooves on faces (soft beds recessed), vertical joints, rough grain everywhere
  let groove = (sin(lph * 0.5) * 0.5 + 0.5) * l1.z * 0.0014 * (1.0 - l1.x * 0.5);
  let joint = pow(abs(mcNoise(vec2f(u * 34.0, s * 3.0)) - 0.5) * 2.0, 3.0) * 0.0016 * l1.x * sat(1.0 - fwp * 34.0 * 0.5);
  let rough = (mcFbm(vec2f(u, s) * 90.0 + p.xz * 20.0) - 0.5) * 0.0011 * sat(1.0 - fwp * 90.0 * 0.7);
  let rubble = (mcFbm(p.xz * 170.0 + vec2f(s * 40.0)) - 0.5) * 0.0016 * cov * sat(1.0 - fwp * 170.0 * 0.6);
  let bmp = ((groove - joint) * steep + rough * (1.0 - cov * 0.6) + rubble) * RU.dip.w;
  let dpx = dpdx(p);
  let dpy = dpdy(p);
  let dbx = dpdx(bmp);
  let dby = dpdy(bmp);
  let r1 = cross(dpy, ng);
  let r2 = cross(ng, dpx);
  let det = dot(dpx, r1);
  var N = ng;
  if (abs(det) > 1e-14) {
    let g = sign(det) * (dbx * r1 + dby * r2);
    N = normalize(abs(det) * ng - g);
  }

  let Vd = normalize(F.camPos.xyz - p);
  let sh = shadowAt(p, ng, v.pos.xy);
  var sf: Surf;
  sf.base = base; sf.rough = 0.88; sf.metal = 0.0; sf.cc = 0.0; sf.ccr = 0.2; sf.spec = 0.42;
  var c = shadeLit(p, N, Vd, sf, sh);
  // warm light bounced off the sunlit walls into the canyon and onto shaded faces
  let shade = (1.0 - sh) * 0.7 + 0.3;
  c += base * RU.bounce.rgb * RU.bounce.w * shade * mix(0.35, 1.0, sat(1.0 - ng.y + 0.3)) * ao;
  if (mcBad(c)) { c = base * irradiance(ng); }
  return vec4f(fogMix(min(c, vec3f(64.0)), p), 1.0);
}
`;

/** The rock shader for the extended world (scenes/mesa-canyon-extended.js): the same, plus a regional uplift of the
 *  strata outside the footprint (analytic, zero inside and at the old border). The block itself uses ROCK_WGSL. */
const ROCK_WGSL_EXT = ROCK_WGSL.replace(`  lay1: array<vec4f, ${NL}>,   // hard, lamination spacing, lamination amplitude, cross-bedding
};
@group(1) @binding(0) var<uniform> RU: RockU;
`, `  lay1: array<vec4f, ${NL}>,   // hard, lamination spacing, lamination amplitude, cross-bedding
  upl: vec4f,      // uplift height, ramp start, ramp end, footprint ramp width
  uplD: vec4f,     // uplift direction x, z, wiggle amplitude, wiggle frequency
};
@group(1) @binding(0) var<uniform> RU: RockU;
fn mcUplift(q: vec2f) -> f32 {
  let a = dot(q, RU.uplD.xy);
  let b = dot(q, vec2f(-RU.uplD.y, RU.uplD.x));
  let qq = abs(q) - (RU.dims.xy - vec2f(RU.dims.z));
  let sd = length(max(qq, vec2f(0.0))) + min(max(qq.x, qq.y), 0.0) - RU.dims.z;
  return RU.upl.x * smoothstep(RU.upl.y, RU.upl.z, a + RU.uplD.z * sin(b * RU.uplD.w)) * smoothstep(0.0, RU.upl.w, sd);
}
`).replace('let s0 = p.y - RU.dims.w - dot(p.xz, RU.dip.xy);', 'let s0 = p.y - RU.dims.w - dot(p.xz, RU.dip.xy) - mcUplift(p.xz);');

const RIVER_WGSL = /* wgsl */`
struct RivU {
  deep: vec4f,     // colour kept after 1 unit of water (linear), absorption scale
  scat: vec4f,     // in-scatter colour (linear), refraction strength
  flow: vec4f,     // flow speed (units / s), ripple strength, time of creation, 0
  dims: vec4f,     // half width, half depth, block bottom y, 0
  rip: array<vec4f, 8>,   // tap ripples: x, z, start time, strength
};
@group(1) @binding(0) var<uniform> WU: RivU;

fn rvHash(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453); }
fn rvNoise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (vec2f(3.0) - 2.0 * f);
  return mix(mix(rvHash(i), rvHash(i + vec2f(1.0, 0.0)), u.x), mix(rvHash(i + vec2f(0.0, 1.0)), rvHash(i + vec2f(1.0, 1.0)), u.x), u.y);
}
fn rvH(q: vec2f) -> f32 { return rvNoise(q) * 0.65 + rvNoise(q * 2.3 + vec2f(4.7, 1.3)) * 0.35; }
fn rvGrad(q: vec2f) -> vec2f {
  let e = 0.08;
  return vec2f(rvH(q + vec2f(e, 0.0)) - rvH(q - vec2f(e, 0.0)), rvH(q + vec2f(0.0, e)) - rvH(q - vec2f(0.0, e))) / (2.0 * e);
}

struct WOut {
  @builtin(position) pos: vec4f,
  @location(0) wp: vec3f,
  @location(1) tg: vec3f,
  @location(2) uv: vec2f,
  @location(3) flags: vec2f,
};
@vertex fn vs_river(@location(0) p: vec3f, @location(1) n: vec3f, @location(2) uv: vec2f, @location(3) col: vec3f) -> WOut {
  var o: WOut;
  let w = p + vec3f(0.0, WU.dims.z, 0.0);
  o.wp = w; o.tg = n; o.uv = uv; o.flags = col.xy;
  o.pos = F.viewProj * vec4f(w, 1.0);
  return o;
}

@fragment fn fs_river(v: WOut) -> @location(0) vec4f {
  let t = F.camPos.w;
  let fc = v.pos.xy;
  let uv = fc * F.viewport.zw;
  let aspect = F.viewport.x * F.viewport.w;
  let vpMax = F.viewport.xy - vec2f(1.0);
  let isWall = v.flags.y > 0.5;
  let tg = normalize(vec2f(v.tg.x, v.tg.z) + vec2f(1e-5, 0.0));
  let side = vec2f(-tg.y, tg.x);

  // two-phase flow-mapped ripples in (arc length, lateral) space: stretched along the current, faster mid-stream
  let speed = WU.flow.x * (0.55 + 0.45 * (1.0 - v.uv.y * v.uv.y));
  let period = 1.2;
  let tp = t / period;
  let ph0 = fract(tp);
  let ph1 = fract(tp + 0.5);
  let w0 = 1.0 - abs(2.0 * ph0 - 1.0);
  let q0 = vec2f((v.uv.x - speed * ph0 * period) * 70.0, v.uv.y * 4.5) + vec2f(floor(tp) * 3.1, 0.0);
  let q1 = vec2f((v.uv.x - speed * ph1 * period) * 70.0, v.uv.y * 4.5) + vec2f(floor(tp + 0.5) * 1.7 + 0.37, 0.5);
  let gq = rvGrad(q0) * w0 + rvGrad(q1) * (1.0 - w0);
  var g = (tg * gq.x * 70.0 + side * gq.y * 4.5 / 0.06) * 0.00055 * WU.flow.y;
  // tap ripples: rings travelling outward
  for (var i = 0; i < 8; i++) {
    let R = WU.rip[i];
    let age = t - R.z;
    if (R.w <= 0.0 || age < 0.0 || age > 3.0) { continue; }
    let d = v.wp.xz - R.xy;
    let r = length(d);
    let front = age * 0.16;
    let k = 120.0;
    let xr = (r - front) / (0.02 + age * 0.03);
    let env = exp(-xr * xr) * exp(-age * 1.3) * R.w;
    g += normalize(d + vec2f(1e-5)) * cos((r - front) * k) * env * 0.45;
  }
  var N = vec3f(0.0, 1.0, 0.0);
  if (isWall) { N = normalize(v.tg); } else { N = normalize(vec3f(-g.x, 1.0, -g.y)); }
  let Vd = normalize(F.camPos.xyz - v.wp);
  let nv = clamp(dot(N, Vd), 1e-3, 1.0);

  let surfD = linDepth(v.pos.z);
  let d0 = opaqueDepthAt(fc);
  let thick0 = max(linDepth(d0) - surfD, 0.0);
  let Nv = (F.view * vec4f(N, 0.0)).xyz;
  var ruv = uv + vec2f(-Nv.x / aspect, Nv.y) * WU.scat.w * 0.03 * sat(thick0 * 20.0);
  var dr = opaqueDepthAt(clamp(ruv * F.viewport.xy, vec2f(0.0), vpMax));
  if (linDepth(dr) < surfD) { ruv = uv; dr = d0; }
  let hp = F.invViewProj * vec4f(vec2f(ruv.x * 2.0 - 1.0, 1.0 - ruv.y * 2.0), dr, 1.0);
  let fp = hp.xyz / hp.w;
  let bg = sampleOpaque(ruv);

  // silty water: strong absorption + green-brown in-scatter (the bed fades within a centimetre or two)
  let pathL = min(distance(v.wp, fp), 0.5);
  let sigma = -log(max(WU.deep.rgb, vec3f(0.002))) * WU.deep.w;
  let T = exp(-sigma * pathL);
  let L = normalize(F.sunDir.xyz);
  let sh = shadowAt(v.wp, vec3f(0.0, 1.0, 0.0), fc);
  let scat = WU.scat.rgb * (irradiance(vec3f(0.0, 1.0, 0.0)) * 1.0 + F.sunColor.rgb * 0.1 * mix(0.3, 1.0, sh));
  let body = bg * T + scat * (vec3f(1.0) - T);

  let f0 = 0.02;
  let fr = f0 + (1.0 - f0) * pow(sat(1.0 - nv), 5.0);
  let R = reflect(-Vd, N);
  let refl = envColor(R, 0.06, 1.0) * F.ambient.w;
  let H = normalize(L + Vd);
  let nl = sat(dot(N, L));
  let nh = sat(dot(N, H));
  let vh = sat(dot(Vd, H));
  let a = 0.09 * 0.09;
  let spec = min(D_GGX(nh, a) * V_Smith(nv, nl, a) * (f0 + (1.0 - f0) * pow(1.0 - vh, 5.0)) * F.sunColor.rgb * nl * sh, vec3f(30.0));
  var c = body * (1.0 - fr) + refl * fr + spec;
  if (!isWall) {
    // a thin pale line where the water laps the rock, soft contact
    let lap = (1.0 - smoothstep(0.0, 0.003 + 0.002 * sin(t * 1.7 + v.uv.x * 40.0), thick0)) * 0.35;
    c = mix(c, scat * 1.6 + vec3f(0.05), lap);
    c = mix(sampleOpaque(uv), c, smoothstep(0.0, 0.0015, thick0));
  }
  let bb = bitcast<vec3u>(c) & vec3u(0x7f800000u);
  if (any(bb == vec3u(0x7f800000u))) { c = sampleOpaque(uv); }
  return vec4f(fogMix(min(c, vec3f(64.0)), v.wp), 1.0);
}
`;

const DUST_WGSL = /* wgsl */`
struct DustU {
  dims: vec4f,   // half width, half depth, corner radius, strength
  hts: vec4f,    // dense layer y (world), scale height, volume top y, block bottom y
  col: vec4f,    // dust colour (linear), density scale
  misc: vec4f,   // drift speed, forward-scatter strength, 0, 0
};
@group(1) @binding(0) var<uniform> DU: DustU;
fn duHash(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453); }
fn duNoise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (vec2f(3.0) - 2.0 * f);
  return mix(mix(duHash(i), duHash(i + vec2f(1.0, 0.0)), u.x), mix(duHash(i + vec2f(0.0, 1.0)), duHash(i + vec2f(1.0, 1.0)), u.x), u.y);
}
fn duRR(p: vec2f) -> f32 {
  let q = abs(p) - (DU.dims.xy - vec2f(DU.dims.z));
  return length(max(q, vec2f(0.0))) + min(max(q.x, q.y), 0.0) - DU.dims.z;
}
fn duDensity(p: vec3f, t: f32) -> f32 {
  let h = max(p.y - DU.hts.x, 0.0);
  let fall = exp(-h / DU.hts.y);
  let top = 1.0 - smoothstep(DU.hts.z - 0.15, DU.hts.z, p.y);
  let edge = 1.0 - smoothstep(-0.25, -0.02, duRR(p.xz));
  let s = t * DU.misc.x;
  let w = duNoise(p.xz * 2.3 + vec2f(s * 0.7, s * 0.2) + vec2f(p.y * 1.5)) * 0.6 + duNoise(p.xz * 6.1 - vec2f(s, s * 0.3)) * 0.4;
  return fall * top * edge * (0.35 + 0.65 * smoothstep(0.25, 0.8, w));
}
struct DOut { @builtin(position) pos: vec4f, @location(0) wp: vec3f };
@vertex fn vs_dust(@location(0) p: vec3f, @location(1) n: vec3f, @location(2) uv: vec2f, @location(3) col: vec3f) -> DOut {
  var o: DOut;
  o.wp = p;
  o.pos = F.viewProj * vec4f(p, 1.0);
  return o;
}
@fragment fn fs_dust(v: DOut) -> @location(0) vec4f {
  let t = F.camPos.w;
  let fc = v.pos.xy;
  let uv = fc * F.viewport.zw;
  let ro = F.camPos.xyz;
  let rd = normalize(v.wp - ro);
  let tIn = distance(v.wp, ro);
  let d0 = opaqueDepthAt(fc);
  let hp = F.invViewProj * vec4f(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0, d0, 1.0);
  var tEnd = distance(hp.xyz / hp.w, ro);
  if (d0 >= 1.0) { tEnd = 1e6; }
  let rds = select(rd, vec3f(1e-5), abs(rd) < vec3f(1e-5));
  let inv = vec3f(1.0) / rds;
  let ta = (vec3f(-DU.dims.x, DU.hts.w, -DU.dims.y) - ro) * inv;
  let tb = (vec3f(DU.dims.x, DU.hts.z, DU.dims.y) - ro) * inv;
  let tf = max(ta, tb);
  tEnd = min(tEnd, min(min(tf.x, tf.y), tf.z));
  let len = tEnd - tIn;
  if (len <= 0.0) { discard; }
  let STEPS = 8;
  let ds = len / f32(STEPS);
  let jit = ign(fc);
  var tau = 0.0;
  var lit = 0.0;
  for (var i = 0; i < STEPS; i++) {
    let p = ro + rd * (tIn + (f32(i) + jit) * ds);
    let d = duDensity(p, t) * ds;
    tau += d;
    lit += d * shadowAt(p, vec3f(0.0, 1.0, 0.0), fc + vec2f(f32(i) * 7.0, 0.0));   // sun shafts between the mesas
  }
  tau *= DU.col.w * DU.dims.w;
  let a = 1.0 - exp(-tau);
  if (a < 0.002) { discard; }
  let litF = lit / max(tau / max(DU.col.w * DU.dims.w, 1e-4), 1e-5);
  let L = normalize(F.sunDir.xyz);
  let mu = dot(rd, L);
  let phase = 0.4 + DU.misc.y * pow(sat(mu * 0.5 + 0.5), 6.0);
  let c = DU.col.rgb * (irradiance(vec3f(0.0, 1.0, 0.0)) * 0.6 + F.sunColor.rgb * 0.16 * phase * sat(litF));
  return vec4f(fogMix(c, v.wp) * a, a);
}
`;

// rockfall / dust puff bursts (GPU particles from the frame time)
const NB = 6, PER = 140;
const BURST_WGSL = /* wgsl */`
struct BurstU {
  misc: vec4f,                // gravity, pebble share, 0, 0
  b0: array<vec4f, ${NB}>,    // origin xyz, start time
  b1: array<vec4f, ${NB}>,    // outward normal xyz, strength
  b2: array<vec4f, ${NB}>,    // rock colour (linear), kind (0 rock, 1 water splash)
};
@group(1) @binding(0) var<uniform> BU: BurstU;
fn bH(a: u32) -> f32 {
  var h = a * 747796405u + 2891336453u;
  h = ((h >> ((h >> 28u) + 4u)) ^ h) * 277803737u;
  h = (h >> 22u) ^ h;
  return f32(h) * (1.0 / 4294967296.0);
}
fn bH2(a: u32, b: u32) -> f32 { return bH(a * 9781u + b * 6271u + 17u); }
struct BOut {
  @builtin(position) pos: vec4f,
  @location(0) wp: vec3f,
  @location(1) uv: vec2f,
  @location(2) @interpolate(flat) a: f32,
  @location(3) @interpolate(flat) kind: f32,
  @location(4) @interpolate(flat) col: vec3f,
};
@vertex fn vs_burst(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> BOut {
  var o: BOut;
  let bi = ii % ${NB}u;
  let pi = ii / ${NB}u;
  let B0 = BU.b0[bi];
  let B1 = BU.b1[bi];
  let B2 = BU.b2[bi];
  let t = F.camPos.w - B0.w;
  let seed = u32(abs(B0.w) * 97.0) * 131u + pi;
  let r1 = bH2(seed, 1u); let r2 = bH2(seed, 2u); let r3 = bH2(seed, 3u); let r4 = bH2(seed, 4u); let r5 = bH2(seed, 5u);
  let pebble = r5 < BU.misc.y;
  let nrm = normalize(B1.xyz + vec3f(0.0, 0.001, 0.0));
  var side = cross(nrm, vec3f(0.0, 1.0, 0.0));
  if (length(side) < 1e-3) { side = vec3f(1.0, 0.0, 0.0); }
  side = normalize(side);
  let up2 = cross(side, nrm);
  var life = select(2.6 + 1.6 * r4, 0.9 + 0.6 * r4, pebble);
  var P = B0.xyz;
  var al = 0.0;
  var size = 0.003;
  if (t > 0.0 && t < life && B1.w > 0.0) {
    let k = t / life;
    let spread = side * (r1 - 0.5) * 2.0 + up2 * (r2 - 0.5) * 2.0;
    if (pebble) {
      // chips knocked off the face: out a little, then straight down the cliff
      let v0 = (nrm * (0.06 + 0.12 * r3) + spread * 0.05) * B1.w;
      P = B0.xyz + v0 * t + vec3f(0.0, -0.5 * BU.misc.x * t * t, 0.0);
      al = (1.0 - smoothstep(0.75, 1.0, k));
      size = 0.0018 + 0.0035 * r3;
    } else {
      // dust: billows out from the impact, rises slowly, drifts downwind and thins
      let drift = vec3f(0.035, 0.0, -0.02) * t;
      let out = (nrm * (0.04 + 0.09 * r3) + spread * 0.11) * (1.0 - exp(-t * 2.5)) / 2.5 * 2.0;
      P = B0.xyz + out * B1.w + drift + vec3f(0.0, 0.012 * t * (0.5 + r1) - 0.04 * r4 * (1.0 - exp(-t * 1.5)), 0.0);
      al = smoothstep(0.0, 0.06, k) * (1.0 - smoothstep(0.35, 1.0, k)) * 0.42;
      size = (0.006 + 0.012 * r2) * (0.6 + 1.8 * sqrt(k)) * B1.w;
    }
  }
  let toCam = F.camPos.xyz - P;
  let dist = max(length(toCam), 1e-3);
  let Vd = toCam / dist;
  var R = cross(vec3f(0.0, 1.0, 0.0), Vd);
  if (length(R) < 1e-4) { R = vec3f(1.0, 0.0, 0.0); }
  R = normalize(R);
  let U = cross(Vd, R);
  let pix = dist * 2.0 / (F.proj[1][1] * F.viewport.y);
  let s2 = max(size, pix * 1.2);
  al *= min(1.0, size / s2);
  let corner = array<vec2f, 6>(vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, 1.0));
  let cv = corner[vi];
  let wp = P + (R * cv.x + U * cv.y) * s2;
  o.wp = wp; o.uv = cv; o.a = al; o.kind = select(1.0, 0.0, pebble); o.col = B2.xyz;
  o.pos = F.viewProj * vec4f(wp, 1.0);
  return o;
}
@fragment fn fs_burst(v: BOut) -> @location(0) vec4f {
  let r2 = dot(v.uv, v.uv);
  if (r2 > 1.0 || v.a < 0.002) { discard; }
  let dust = v.kind > 0.5;
  var a = v.a * select(select(1.0, 0.0, r2 > 0.7), exp(-r2 * 2.5) * (1.0 - r2), dust);
  let sceneD = linDepth(opaqueDepthAt(v.pos.xy));
  a *= sat((sceneD - linDepth(v.pos.z)) / select(0.002, 0.03, dust));
  if (a < 0.003) { discard; }
  let up = vec3f(0.0, 1.0, 0.0);
  let L = normalize(F.sunDir.xyz);
  let Vd = normalize(F.camPos.xyz - v.wp);
  let sh = shadowAt(v.wp, up, v.pos.xy);
  var col: vec3f;
  if (dust) {
    let fwd = pow(sat(dot(-Vd, L)), 5.0);
    col = mix(v.col, vec3f(0.78, 0.5, 0.33), 0.4) * (irradiance(up) * 0.7 + F.sunColor.rgb * (0.22 + 0.3 * fwd) * mix(0.3, 1.0, sh));
  } else {
    col = v.col * 0.8 * (irradiance(up) * 0.8 + F.sunColor.rgb * 0.25 * mix(0.25, 1.0, sh));
  }
  let c = fogMix(col, v.wp);
  return vec4f(c * a, a);
}
`;

// ───────────────────────────── createMesaCanyon ─────────────────────────────
/**
 * Build the mesa canyon diorama into `scene`.
 * opts: seed (7), haze (dust 0..2, default 1), varnish (1), bump (1), flow (river speed, 1), scrub (true), rocks (true),
 *       floor (true), environment (true), autoUpdate (true), palette (partial MESA_PALETTE)
 *       extended (false): the same world without the block-only parts, for scenes/mesa-canyon-extended.js — no floor
 *         (and its contact shadow), no side cut / bottom cap, no proxy, no river end walls. The caller then supplies
 *         terrainMesh({shape, G, T, pal}) → the (larger) terrain drawn by this block's rock shader (and into the shadow
 *         map, 2.5 mm into the rock as the proxy), riverMesh({shape, G}) → the (longer) river ribbon,
 *         dustArea {hw, hd, r, top} → the dust volume's extent, uplift {height, from, to, edge, dir: [x, z], wiggle, freq}
 *         → the rock shader's regional strata uplift outside the footprint (zero at the old border).
 *         Individual switches: skirt, proxy (each true unless extended).
 * Returns { update(t, dt), onPointer(event, viewport) -> bool, setHaze(v), dispose(), items, ready, dims, stats, shape, G, T, pal, rocks, scrub }.
 */
export function createMesaCanyon(engine, scene, opts = {}) {
  const pal = { ...MESA_PALETTE, ...(opts.palette || {}) };
  const D = MESA_DIMS, base = D.base, seed = opts.seed ?? 7;
  const shape = makeShape(seed);
  const G = buildGrid(), T = sampleGrid(shape, G);
  const ext = !!opts.extended;
  const want = (k) => (opts[k] !== undefined ? opts[k] !== false : !ext);
  const terrain = ext && opts.terrainMesh ? opts.terrainMesh({ shape, G, T, pal }) : buildTerrain(shape, G, T, pal);
  const skirt = want('skirt') ? buildSkirt(G, T) : null;
  const proxy = want('proxy') ? buildProxy(shape, skirt ? [terrain, skirt] : [terrain]) : null;
  const river = ext && opts.riverMesh ? opts.riverMesh({ shape, G }) : buildRiver(shape, G);
  const shadowTerrain = !proxy;   // no proxy: the terrain itself casts the shadows
  const items = [];
  const add = (m, mat, tr) => { const it = scene.add(m, mat, tr); items.push(it); return it; };
  const at0 = { position: [0, base, 0] };

  if (opts.environment !== false) scene.setEnvironment(MESA_ENV);
  if (opts.floor !== undefined ? opts.floor !== false : !ext) add(E.plane({ width: 240, depth: 240 }), { color: pal.floor, roughness: 0.94, castShadow: false });
  if (proxy) add(proxy, { color: '#FFFFFF', roughness: 0.9, specular: 0.4 }, at0);
  let rocks = null, scrub = null;
  if (opts.rocks !== false) {
    rocks = buildRocks(shape, G, T, seed);
    add(rocks.columns, { color: '#FFFFFF', roughness: 0.86, specular: 0.45 }, at0);
    add(rocks.blocks, { color: '#FFFFFF', roughness: 0.84, specular: 0.45 }, at0);
  }
  if (opts.scrub !== false) {
    scrub = buildScrub(shape, G, T, pal, seed);
    add(scrub.mesh, { color: '#FFFFFF', roughness: 0.9, specular: 0.3 }, at0);
  }

  // ── GPU resources ──
  const dev = engine.device, S = GPUShaderStage, UB = GPUBufferUsage;
  const L = shape.layers;
  const rockU = new Float32Array(16 + NL * 8 + (ext ? 8 : 0));
  const bc = E.color(pal.bounce);
  rockU.set([G.hw, G.hd, G.r, base, shape.dip[0], shape.dip[1], opts.varnish ?? 1, opts.bump ?? 1, bc[0], bc[1], bc[2], 0.16, L.length, 1, 1, 0], 0);
  L.forEach((l, i) => { rockU.set([l.top, ...l.lin], 16 + i * 4); rockU.set([l.hard, l.lam, l.amp, l.cross], 16 + NL * 4 + i * 4); });
  if (ext) {
    const u = opts.uplift || { height: 0, from: 0, to: 1, edge: 1, dir: [1, 0] }, dl = Math.hypot(u.dir[0], u.dir[1]) || 1;
    rockU.set([u.height, u.from, u.to, u.edge, u.dir[0] / dl, u.dir[1] / dl, u.wiggle ?? 0, u.freq ?? 0], 16 + NL * 8);
  }
  const rockBuf = dev.createBuffer({ label: 'mesa-rock', size: rockU.byteLength, usage: UB.UNIFORM | UB.COPY_DST });
  dev.queue.writeBuffer(rockBuf, 0, rockU);

  const rivU = new Float32Array(16 + 32);
  const wc = E.color(pal.water), sc = E.color(pal.waterScatter);
  rivU.set([wc[0], wc[1], wc[2], opts.absorption ?? 26, sc[0], sc[1], sc[2], 1, 0.09 * (opts.flow ?? 1), 1, 0, 0, G.hw, G.hd, base, 0], 0);
  const rivBuf = dev.createBuffer({ label: 'mesa-river', size: rivU.byteLength, usage: UB.UNIFORM | UB.COPY_DST });
  dev.queue.writeBuffer(rivBuf, 0, rivU);

  let haze = opts.haze ?? 1;
  const dA = ext && opts.dustArea ? opts.dustArea : { hw: G.hw, hd: G.hd, r: G.r, top: 0.82 };
  const dc = E.color(pal.dust), dustTop = dA.top;
  const dustU = () => new Float32Array([dA.hw - 0.004, dA.hd - 0.004, dA.r - 0.004, haze, base + D.bed + 0.02, 0.2, base + dustTop, base, dc[0], dc[1], dc[2], 3.2, 0.025, 2.6, 0, 0]);
  const dustBuf = dev.createBuffer({ label: 'mesa-dust', size: 64, usage: UB.UNIFORM | UB.COPY_DST });
  dev.queue.writeBuffer(dustBuf, 0, dustU());
  const dustBox = E.transformMesh(E.roundedBox({ width: 2 * (dA.hw - 0.004), height: dustTop, depth: 2 * (dA.hd - 0.004), radius: dA.r - 0.004, segments: 6, inner: 1 }),
    E.mat4.translation([0, base + dustTop / 2, 0]));

  const burstU = new Float32Array(4 + NB * 12);
  burstU.set([1.1, 0.4, 0, 0], 0);
  for (let i = 0; i < NB; i++) burstU[4 + i * 4 + 3] = -100;
  const burstBuf = dev.createBuffer({ label: 'mesa-burst', size: burstU.byteLength, usage: UB.UNIFORM | UB.COPY_DST });
  dev.queue.writeBuffer(burstBuf, 0, burstU);

  const lay = (label) => dev.createBindGroupLayout({ label, entries: [{ binding: 0, visibility: S.VERTEX | S.FRAGMENT, buffer: { type: 'uniform' } }] });
  const lRock = lay('mesa-rock'), lRiv = lay('mesa-river'), lDust = lay('mesa-dust'), lBurst = lay('mesa-burst');
  const bg = (l, b) => dev.createBindGroup({ layout: l, entries: [{ binding: 0, resource: { buffer: b } }] });
  const bgRock = bg(lRock, rockBuf), bgRiv = bg(lRiv, rivBuf), bgDust = bg(lDust, dustBuf), bgBurst = bg(lBurst, burstBuf);

  let pRock = null, pRiv = null, pDust = null, pBurst = null, pShadow = null, disposed = false;
  const report = (m) => { E.gpuErrors.push('mesa-canyon: ' + m); console.error('[mesa-canyon] ' + m); };
  const compile = async (label, code) => {
    const mod = dev.createShaderModule({ label, code });
    const info = await mod.getCompilationInfo();
    let bad = false;
    for (const m of info.messages) { const s = `${label} wgsl ${m.type} L${m.lineNum}:${m.linePos} ${m.message}`; if (m.type === 'error') { bad = true; report(s); } else console.warn('[mesa-canyon] ' + s); }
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
    const [mR, mW, mD, mB] = await Promise.all([
      compile('mesa-rock', E.WGSL.frame + (ext ? ROCK_WGSL_EXT : ROCK_WGSL)),
      compile('mesa-river', E.WGSL.frame + E.WGSL.trans + RIVER_WGSL),
      compile('mesa-dust', E.WGSL.frame + E.WGSL.trans + DUST_WGSL),
      compile('mesa-burst', E.WGSL.frame + E.WGSL.trans + BURST_WGSL),
    ]);
    const mS = shadowTerrain ? await compile('mesa-shadow', E.WGSL.frameStruct + /* wgsl */`
@vertex fn vs_sh(@location(0) p: vec3f, @location(1) n: vec3f) -> @builtin(position) vec4f {
  return F.lightViewProj * vec4f(p + vec3f(0.0, ${base.toFixed(6)}, 0.0) - n * 0.0025, 1.0);
}`) : null;
    const [a, b, c, d, e] = await Promise.all([
      mR && makePipe('mesa-rock', {
        layout: dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.frame, lRock] }),
        vertex: { module: mR, entryPoint: 'vs_rock', buffers: [E.VERTEX_LAYOUT] },
        fragment: { module: mR, entryPoint: 'fs_rock', targets: [{ format: engine.formats.color }] },
        primitive: { cullMode: 'back' },
        depthStencil: { format: engine.formats.depth, depthWriteEnabled: true, depthCompare: 'less' }, multisample: ms }),
      mW && makePipe('mesa-river', {
        layout: transLayout(lRiv),
        vertex: { module: mW, entryPoint: 'vs_river', buffers: [E.VERTEX_LAYOUT] },
        fragment: { module: mW, entryPoint: 'fs_river', targets: [{ format: engine.formats.color }] },
        primitive: { cullMode: 'back' }, depthStencil: tDepth, multisample: ms }),
      mD && makePipe('mesa-dust', {
        layout: transLayout(lDust),
        vertex: { module: mD, entryPoint: 'vs_dust', buffers: [E.VERTEX_LAYOUT] },
        fragment: { module: mD, entryPoint: 'fs_dust', targets: [{ format: engine.formats.color, blend: premul }] },
        primitive: { cullMode: 'back' }, depthStencil: tDepth, multisample: ms }),
      mB && makePipe('mesa-burst', {
        layout: transLayout(lBurst),
        vertex: { module: mB, entryPoint: 'vs_burst', buffers: [] },
        fragment: { module: mB, entryPoint: 'fs_burst', targets: [{ format: engine.formats.color, blend: premul }] },
        primitive: { cullMode: 'none' }, depthStencil: tDepth, multisample: ms }),
      mS && makePipe('mesa-shadow', {
        layout: dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.shadowFrame] }),
        vertex: { module: mS, entryPoint: 'vs_sh', buffers: [{ arrayStride: 44, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }, { shaderLocation: 1, offset: 12, format: 'float32x3' }] }] },
        primitive: { cullMode: 'none' },
        depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'less', depthBias: 2, depthBiasSlopeScale: 2.0 } }),
    ]);
    if (disposed) return false;
    pRock = a || null; pRiv = b || null; pDust = c || null; pBurst = d || null; pShadow = e || null;
    scene.changed();
    return !!(a && b && c && d && (!shadowTerrain || e));
  })();

  const terrainDraw = skirt ? [terrain, skirt] : [terrain];
  const prevO = scene.onOpaque, prevT = scene.onTransparent, prevS = scene.onShadow;
  const onShadow = (ctx) => {
    if (prevS) prevS(ctx);
    if (!pShadow || disposed) return;
    const p = ctx.pass, g = engine.upload(terrain);
    p.setPipeline(pShadow); p.setBindGroup(0, ctx.bindGroups.shadowFrame);
    p.setVertexBuffer(0, g.vb); p.setIndexBuffer(g.ib, 'uint32'); p.drawIndexed(g.count);
  };
  const onOpaque = (ctx) => {
    if (prevO) prevO(ctx);
    if (!pRock || disposed) return;
    const p = ctx.pass;
    p.setPipeline(pRock);
    p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, bgRock);
    for (const m of terrainDraw) { const g = engine.upload(m); p.setVertexBuffer(0, g.vb); p.setIndexBuffer(g.ib, 'uint32'); p.drawIndexed(g.count); }
  };
  const onTransparent = (ctx) => {
    if (prevT) prevT(ctx);
    if (disposed) return;
    const p = ctx.pass;
    const draw = (pipe, bgx, m) => {
      p.setPipeline(pipe);
      p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, bgx); p.setBindGroup(2, ctx.bindGroups.trans);
      if (m) { const g = engine.upload(m); p.setVertexBuffer(0, g.vb); p.setIndexBuffer(g.ib, 'uint32'); p.drawIndexed(g.count); }
    };
    if (pRiv) draw(pRiv, bgRiv, river);
    if (pDust && haze > 0) draw(pDust, bgDust, dustBox);
    if (pBurst && burstsLive) { draw(pBurst, bgBurst, null); p.draw(6, PER * NB); }
  };
  scene.onOpaque = onOpaque; scene.onTransparent = onTransparent;
  if (shadowTerrain) scene.onShadow = onShadow;

  // ── per-frame: keep a non-live viewport rendering while ripples or bursts play ──
  let lastT = 0, burstsLive = false, slot = 0, rslot = 0, busyUntil = -1;
  const update = (t) => {
    if (disposed) return;
    lastT = t;
    burstsLive = t < busyUntil + 0.1;
    if (t < busyUntil && !engine.viewports.some((v) => v.scene === scene && v.live)) queueMicrotask(() => { if (!disposed) scene.changed(); });
  };
  const prevUpdate = scene.update;
  if (opts.autoUpdate !== false) scene.update = (t, dt) => { if (prevUpdate) prevUpdate(t, dt); update(t, dt); };

  // ── picking: march the ray over the height grid (+ the river surface) ──
  const { nx, nz } = G;
  const surfAt = (x, z) => {
    const fi = (x + G.hw) / G.dx, fj = (z + G.hd) / G.dz;
    if (fi < 0 || fj < 0 || fi >= nx || fj >= nz) return null;
    const i = Math.floor(fi), j = Math.floor(fj), u = fi - i, v = fj - j, k = j * (nx + 1) + i, Y = T.Y;
    const y = (Y[k] * (1 - u) + Y[k + 1] * u) * (1 - v) + (Y[k + nx + 1] * (1 - u) + Y[k + nx + 2] * u) * v;
    const kk = v < 0.5 ? (u < 0.5 ? k : k + 1) : (u < 0.5 ? k + nx + 1 : k + nx + 2);
    const wet = T.INC[kk] && T.CD[kk] < T.FH[kk] + 0.004;
    const wl = D.bed + D.water + shape.dipAt(x, z);
    return { y: wet ? Math.max(y, wl) : y, water: wet && wl >= y - 0.001, k: kk };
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
    // clip to the block's bounding box
    let t0 = 0, t1 = 1e3;
    const lo = [-G.hw, base, -G.hd], hi = [G.hw, base + D.top + 0.2, G.hd];
    for (let k = 0; k < 3; k++) {
      if (Math.abs(d[k]) < 1e-9) { if (o[k] < lo[k] || o[k] > hi[k]) return null; continue; }
      let a = (lo[k] - o[k]) / d[k], b = (hi[k] - o[k]) / d[k]; if (a > b) [a, b] = [b, a];
      t0 = Math.max(t0, a); t1 = Math.min(t1, b);
    }
    if (t0 > t1) return null;
    const above = (t) => { const p = V.add(o, V.scale(d, t)), s = surfAt(p[0], p[2]); return s ? p[1] - base - s.y : 1; };
    let prev = t0;
    for (let t = t0; t <= t1; t += 0.003) {
      if (above(t) < 0) {
        let a = prev, b = t;
        for (let k = 0; k < 20; k++) { const m = (a + b) / 2; if (above(m) < 0) b = m; else a = m; }
        const p = V.add(o, V.scale(d, b)), s = surfAt(p[0], p[2]);
        if (!s || rrSdf(p[0], p[2], G.hw, G.hd, G.r) > 0) return null;
        return { p, water: s.water, k: s.k };
      }
      prev = t;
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
    const k = h.k, nn = [T.NR[k * 3], T.NR[k * 3 + 1], T.NR[k * 3 + 2]];
    const s = T.S[k], col = strataColor(L, s);
    const steep = nn[1] < 0.75;
    const i = slot++ % NB;
    burstU.set([h.p[0] + nn[0] * 0.004, h.p[1] + nn[1] * 0.004, h.p[2] + nn[2] * 0.004, lastT], 4 + i * 4);
    burstU.set([nn[0], nn[1], nn[2], steep ? 1.0 : 0.75], 4 + NB * 4 + i * 4);
    burstU.set([col[0], col[1], col[2], 0], 4 + NB * 8 + i * 4);
    burstU[1] = steep ? 0.42 : 0.18;   // more chips off a cliff, mostly dust on flat ground
    if (!disposed) dev.queue.writeBuffer(burstBuf, 0, burstU);
    busyUntil = Math.max(busyUntil, lastT + 4.4);
    burstsLive = true;
    scene.changed();
  };

  // press on the river = ripple (consumed); tap on rock = rockfall (on release, so a drag still orbits)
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

  const setHaze = (v) => { haze = Math.max(0, +v || 0); if (!disposed) dev.queue.writeBuffer(dustBuf, 0, dustU()); scene.changed(); };
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    for (const it of items) scene.remove(it);
    if (scene.onOpaque === onOpaque) scene.onOpaque = prevO || null;
    if (scene.onTransparent === onTransparent) scene.onTransparent = prevT || null;
    if (shadowTerrain && scene.onShadow === onShadow) scene.onShadow = prevS || null;
    if (opts.autoUpdate !== false && scene.update) scene.update = prevUpdate || null;
    rockBuf.destroy(); rivBuf.destroy(); dustBuf.destroy(); burstBuf.destroy();
    scene.changed();
  };

  const vcount = (m) => (m ? m.positions.length / 3 : 0);
  const stats = {
    vertices: vcount(terrain) + vcount(skirt) + vcount(proxy) + vcount(river) + vcount(dustBox) + (rocks ? vcount(rocks.columns) + vcount(rocks.blocks) : 0) + (scrub ? vcount(scrub.mesh) : 0),
    terrain: vcount(terrain), proxy: vcount(proxy), river: vcount(river),
    rocks: rocks ? vcount(rocks.columns) + vcount(rocks.blocks) : 0, scrub: scrub ? vcount(scrub.mesh) : 0,
    hoodoos: rocks ? rocks.hoodoos : 0, junipers: scrub ? scrub.junipers : 0, sage: scrub ? scrub.sage : 0,
  };
  return { update, onPointer, setHaze, dispose, items, ready, dims: D, stats, shape, G, T, pal, rocks, scrub, terrain, river, _pick: pick, _rockfall: rockfall, _ripple: ripple };
}

/** Internals for offline checks (no GPU needed). */
export const _mesaInternal = { makeShape, makeStrata, makeProfile, buildGrid, sampleGrid, buildTerrain, buildSkirt, buildRiver, buildRocks, buildScrub, strataColor, ROCK_WGSL, RIVER_WGSL, DUST_WGSL, BURST_WGSL };
/** Shared building blocks for the wide (full-screen) landscape, scenes/mesa-canyon-wide.js. Read-only reuse: the block does not change. */
export const _mesaShared = { ROCK_WGSL_EXT, buildColumn, concatMeshes, orient, rawMesh, catmull2, layerAt, strataColor, makeStrata, makeProfile, NL, NB, PER, ROCK_WGSL, RIVER_WGSL, BURST_WGSL, DUST_WGSL, SPIRES, HOODOOS, rrSdf, rrNormal };
