// Civilight 3D prototype — biome preset "빙하" (frozen sea + drift ice).
// The same shallow rounded-square block as the coast (no plinth, clean cut sides, clear water): a polar sea that is
// still frozen at the back and breaks up toward the front.
//   - fast ice (back): a sheet of sea ice cracked into irregular plates (a Voronoi fracture with a gap per crack, so
//     cracks vary from hairlines to an open lead), two pressure ridges of rafted slabs and rubble, wind-drifted snow
//     in patches, cut flush with the block sides. Ice above the water is the engine's transmissive material (blue
//     Beer-Lambert absorption, inner scatter, blue broken edges); the keel below the water is opaque pale ice, so the
//     coast water refracts and absorbs it (turquoise ice seen through clear water and the glass-like water walls).
//   - pack ice (front): angular floes broken off the fast-ice edge, pancake ice with raised rims, two bergy bits and a
//     small berg with wide blue underwater bulbs, brash clusters, slush (foam) halos along every ice edge.
//   - drift: every floe is a body in a slow gyre (current drag, soft floe–floe / floe–ice / floe–wall contacts, spin),
//     rides the live water surface (sim height + the shader's swell) and rocks on its slope.
//   - sea: the coast water (CoastSim + WATER_WGSL from coast.js) over a deep, dark bed: cold, clear, dark blue.
//   - light: low polar sun (warm, grazing) under a blue-hour sky.
//
//   import { createGlacier, GLACIER_DIMS } from './scenes/glacier.js';
//   const glacier = createGlacier(engine, scene, { palette: { water: '#165E92' } });
//   // pointer: glacier.onPointer(pointerEvent, viewport) -> true when it hit open water or a floe (ripple + push)
//   glacier.dispose();
//
// createGlacier wires scene.update (chained) unless opts.autoUpdate === false; then call glacier.update(t, dt) yourself.
// Water and drift only animate while the viewport renders; make it live (engine.focus(vp)) for continuous motion.

import * as E from '../engine.js';
import { CoastSim, COAST_DIMS, _coastInternal } from './coast.js';

const V = E.vec3;
const { buildGeometry, WATER_WGSL, rrSdf } = _coastInternal;

// Screen-space refraction from the wave slope only (as the island card does): with the full normal a flat sea shifts
// every refracted sample, which drags ghost copies of floe silhouettes across the open water.
const NV_FULL = 'let Nv = (F.view * vec4f(N, 0.0)).xyz;';
const NV_SLOPE = 'let Nv = (F.view * vec4f(select(N - vec3f(0.0, 1.0, 0.0), N, isWall), 0.0)).xyz;';
const GLACIER_WATER_WGSL = WATER_WGSL.replace(NV_FULL, NV_SLOPE);

// same footprint / height as the coast card so cards match
export const GLACIER_DIMS = COAST_DIMS;

export const GLACIER_PALETTE = {
  water: '#12507E',      // colour light keeps after ~1 unit of water: dark, cold, clear blue
  shallow: '#3C86BA',    // in-scatter tint
  foam: '#E6EEF3',       // slush / grease ice along the ice edges
  seabed: '#55697A', deepBed: '#3A5064', bedRock: '#3A4752',
  cut: '#2F3B46',        // clean cut of the bed on the sides (no strata)
  ice: '#C4E6F6',        // transmissive ice body (multiplied by the vertex colours below)
  iceDeep: '#2A88CE',    // colour light keeps after `iceDepth` of ice
  iceTop: '#EAF2F7', iceTopGrey: '#CFDEE8', iceRim: '#C4E2F2', iceSide: '#D8EAF4', iceSideLow: '#78BCE4',
  keel: '#4FA3D0', keelDeep: '#1A5689',   // opaque ice under the water (seen through it): turquoise fading to deep blue
  snow: '#F2F5F8', snowShade: '#C8D8E7',
  pancake: '#DCE6EC', pancakeRim: '#F3F7FA',
  floor: '#09131F',
};

export const GLACIER_ENV = {
  skyTop: '#1E3F66', skyHorizon: '#86A7C8', ground: '#0C1A2A',   // blue hour: bright cold horizon (the water mirrors it)
  sunDir: V.norm([-0.8, 0.4, -0.2]),      // low polar sun from the left: long shadows, grazing pale-gold light
  sunColor: '#FFE6CC', sunIntensity: 3.0, softbox: 0.9, ambient: 1.35,
  fog: 0.02, fogColor: '#2A4562',
};

// fast-ice layout (slab-local x, z)
const LEAD = [[-1.3, -0.6], [-0.75, -0.7], [-0.25, -0.62], [0.2, -0.7], [0.65, -0.58], [1.3, -0.68]];   // open lead
const RIDGES = [
  [[-1.2, -0.96], [-0.7, -0.88], [-0.25, -0.95], [0.2, -0.86], [0.62, -0.94], [1.2, -0.88]],          // back ridge
  [[-0.2, -0.47], [0.15, -0.42], [0.45, -0.36], [0.75, -0.33], [1.08, -0.27]],                          // ridge behind the edge
];
// bergs: x, z, waterline radius, freeboard, draft
export const GLACIER_BERGS = [[0.56, 0.56, 0.15, 0.085, 0.17], [-0.62, 0.36, 0.095, 0.055, 0.11], [0.02, 0.9, 0.06, 0.035, 0.07]];

const DELTA = 0.005;   // the transmissive part of a piece starts this far above the still water (its flat bottom hides the water)

// ───────────────────────────── helpers ─────────────────────────────
const cl = (x) => Math.max(0, Math.min(1, x));
const sm = (a, b, x) => { const t = cl((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;
const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

function rawMesh(P, N, U, C, I) {
  const m = { positions: new Float32Array(P), normals: new Float32Array(N), uvs: new Float32Array(U), colors: new Float32Array(C), indices: new Uint32Array(I) };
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
/** Concatenate meshes without argument spreading (safe for large arrays). */
function concat(list) {
  list = list.filter((m) => m && m.indices.length);
  let nv = 0, ni = 0;
  for (const m of list) { nv += m.positions.length; ni += m.indices.length; }
  const P = new Float32Array(nv), N = new Float32Array(nv), C = new Float32Array(nv), U = new Float32Array(nv / 3 * 2), I = new Uint32Array(ni);
  let ov = 0, oi = 0;
  for (const m of list) {
    P.set(m.positions, ov); N.set(m.normals, ov); C.set(m.colors, ov); U.set(m.uvs, ov / 3 * 2);
    const base = ov / 3;
    for (let k = 0; k < m.indices.length; k++) I[oi + k] = m.indices[k] + base;
    ov += m.positions.length; oi += m.indices.length;
  }
  return { positions: P, normals: N, uvs: U, colors: C, indices: I, bounds: E.computeBounds(P) };
}
function translate(m, [x, y, z]) {
  const P = new Float32Array(m.positions);
  for (let i = 0; i < P.length; i += 3) { P[i] += x; P[i + 1] += y; P[i + 2] += z; }
  return { ...m, positions: P, bounds: E.computeBounds(P) };
}
// polyline distance (2D)
function segDist(p, a, b) {
  const dx = b[0] - a[0], dz = b[1] - a[1], L2 = dx * dx + dz * dz;
  const t = cl(((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / L2);
  return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dz * t);
}
function lineDist(p, line) { let d = Infinity; for (let k = 0; k + 1 < line.length; k++) d = Math.min(d, segDist(p, line[k], line[k + 1])); return d; }
// convex polygon clip by half-plane n·p <= c
function clipHalf(poly, nx, nz, c) {
  const out = [];
  for (let k = 0; k < poly.length; k++) {
    const a = poly[k], b = poly[(k + 1) % poly.length];
    const da = nx * a[0] + nz * a[1] - c, db = nx * b[0] + nz * b[1] - c;
    if (da <= 0) out.push(a);
    if ((da < 0) !== (db < 0) && da !== db) { const t = da / (da - db); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
  }
  return out;
}
function polyArea(poly) { let s = 0; for (let k = 0; k < poly.length; k++) { const a = poly[k], b = poly[(k + 1) % poly.length]; s += a[0] * b[1] - b[0] * a[1]; } return s / 2; }
function polyCentroid(poly) {
  let cx = 0, cz = 0, A = 0;
  for (let k = 0; k < poly.length; k++) {
    const a = poly[k], b = poly[(k + 1) % poly.length], w = a[0] * b[1] - b[0] * a[1];
    A += w; cx += (a[0] + b[0]) * w; cz += (a[1] + b[1]) * w;
  }
  return Math.abs(A) < 1e-9 ? poly[0] : [cx / (3 * A), cz / (3 * A)];
}
function inConvex(poly, p) {
  let sgn = 0;
  for (let k = 0; k < poly.length; k++) {
    const a = poly[k], b = poly[(k + 1) % poly.length];
    const c = (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
    if (c !== 0) { if (sgn === 0) sgn = Math.sign(c); else if (Math.sign(c) !== sgn) return false; }
  }
  return true;
}
// the rounded-square footprint as a convex polygon (counter-clockwise in x/z), inset by `ins`
function footprintPoly(ins) {
  const { slab } = COAST_DIMS, hw = slab.width / 2 - ins, hd = slab.depth / 2 - ins, r = slab.radius - ins, out = [];
  const corners = [[hw - r, hd - r, 0], [-(hw - r), hd - r, Math.PI / 2], [-(hw - r), -(hd - r), Math.PI], [hw - r, -(hd - r), Math.PI * 1.5]];
  for (const [cx, cz, a0] of corners) for (let k = 0; k <= 10; k++) { const a = a0 + (k / 10) * Math.PI / 2; out.push([cx + Math.cos(a) * r, cz + Math.sin(a) * r]); }
  return out;
}
function clipToPoly(poly, clip) {
  // clip (counter-clockwise when viewed with +x right, +z up in the 2D plane) — each edge keeps its left side
  let out = poly;
  const s = Math.sign(polyArea(clip));
  for (let k = 0; k < clip.length && out.length >= 3; k++) {
    const a = clip[k], b = clip[(k + 1) % clip.length];
    const nx = (b[1] - a[1]) * s, nz = -(b[0] - a[0]) * s;   // outward normal
    out = clipHalf(out, nx, nz, nx * a[0] + nz * a[1]);
  }
  return out;
}

// ───────────────────────────── ice piece builder ─────────────────────────────
/**
 * Dense, slightly broken outline around a convex polygon (world x, z). Returns local points about the centroid
 * plus flags for points on the block cut (kept straight there).
 */
function makeOutline(poly, { sp = 0.0065, jag = 0.0035, chamfer = 0.012, seed = 0, cutInset = null } = {}) {
  const n = E.makeNoise(101 + seed);
  const c = polyCentroid(poly);
  const { slab } = COAST_DIMS;
  const onCut = (p) => cutInset != null && rrSdf(p[0], p[1], slab.width / 2 - cutInset, slab.depth / 2 - cutInset, slab.radius - cutInset) > -0.0025;
  // chamfer corners (not on the cut)
  const P = [];
  for (let k = 0; k < poly.length; k++) {
    const a = poly[(k + poly.length - 1) % poly.length], b = poly[k], d = poly[(k + 1) % poly.length];
    const la = Math.hypot(a[0] - b[0], a[1] - b[1]), ld = Math.hypot(d[0] - b[0], d[1] - b[1]);
    const cr = Math.min(chamfer * (0.5 + n.rand()), la * 0.3, ld * 0.3);
    const cutB = onCut(b) && (onCut(a) || onCut(d));
    if (cutB || cr < 0.002) { P.push(b); continue; }
    P.push([b[0] + (a[0] - b[0]) / la * cr, b[1] + (a[1] - b[1]) / la * cr]);
    P.push([b[0] + (d[0] - b[0]) / ld * cr, b[1] + (d[1] - b[1]) / ld * cr]);
  }
  // resample with outward jitter along the edge normal
  const out = [], cut = [];
  let dist = 0;
  const sgn = Math.sign(polyArea(P));
  for (let k = 0; k < P.length; k++) {
    const a = P[k], b = P[(k + 1) % P.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (L < 1e-6) continue;
    const nx = (b[1] - a[1]) / L * sgn, nz = -(b[0] - a[0]) / L * sgn;
    const cnt = Math.max(1, Math.round(L / sp));
    const edgeCut = onCut(a) && onCut(b) && onCut([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]);
    for (let q = 0; q < cnt; q++) {
      const t = q / cnt, x = a[0] + (b[0] - a[0]) * t, z = a[1] + (b[1] - a[1]) * t;
      const taper = Math.min(1, Math.min(t, 1 - t) * L / 0.012);
      const j = edgeCut ? 0 : jag * (n.fbm2((dist + t * L) * 30, seed * 7.1, { octaves: 3 }) + 0.35 * n.value2((dist + t * L) * 140, seed)) * (0.35 + 0.65 * taper);
      out.push([x + nx * j - c[0], z + nz * j - c[1]]);
      cut.push(edgeCut ? 1 : 0);
    }
    dist += L;
  }
  return { pts: out, cut, c };
}

const TOP_S = [1, 0.993, 0.978, 0.955, 0.92, 0.875, 0.81, 0.73, 0.63, 0.51, 0.38, 0.24, 0.11];

/**
 * Build one floating ice piece from an outline (local x, z about its centre; y = 0 is the still water).
 * spec: topY(x, z, s, k, cut) -> y, fb (rim height), sideJ(k, y) radial factor, under: [[y, scale], ...] from DELTA
 *       down, bottomY(x, z, s) (keel underside), colours: top(x, y, z, s, cut), side(y), keel(y).
 * Returns { top, side, cap, keel } meshes (side ends at DELTA; keel = under-water sides + underside).
 */
function buildPiece(ol, spec) {
  const { pts, cut } = ol, M = pts.length;
  const quadsRing = (I, r0, r1) => { for (let k = 0; k < M; k++) { const k1 = (k + 1) % M; I.push(r0 + k, r0 + k1, r1 + k1, r0 + k, r1 + k1, r1 + k); } };
  // top cap
  const TP = [], TC = [], TI = [];
  const rimY = new Float32Array(M);
  const RS = spec.rings || TOP_S;
  RS.forEach((s, ri) => {
    for (let k = 0; k < M; k++) {
      const x = pts[k][0] * s, z = pts[k][1] * s, y = spec.topY(x, z, s, k, cut[k]);
      if (ri === 0) rimY[k] = y;
      TP.push(x, y, z); TC.push(...spec.colTop(x, y, z, s, cut[k]));
    }
    if (ri > 0) quadsRing(TI, (ri - 1) * M, ri * M);
  });
  const ctr = TP.length / 3, last = (RS.length - 1) * M;
  { const y = spec.topY(0, 0, 0, 0, 0); TP.push(0, y, 0); TC.push(...spec.colTop(0, y, 0, 0, 0)); }
  for (let k = 0; k < M; k++) TI.push(last + k, last + (k + 1) % M, ctr);
  orient(TP, TI, () => [0, 1, 0]);
  const top = E.computeNormals(rawMesh(TP, new Float32Array(TP.length), new Float32Array(TP.length / 3 * 2), TC, TI));

  // above-water side: rim -> DELTA
  const rows = spec.sideRows ?? 4;
  const SP = [], SC = [], SI = [];
  for (let r = 0; r <= rows; r++) {
    const t = r / rows;
    for (let k = 0; k < M; k++) {
      const y = lerp(rimY[k], DELTA, t), f = cut[k] ? 1 : spec.sideJ(k, y, t);
      SP.push(pts[k][0] * f, y, pts[k][1] * f); SC.push(...spec.colSide(y, cut[k]));
    }
    if (r > 0) quadsRing(SI, (r - 1) * M, r * M);
  }
  orient(SP, SI, (a, b, c) => [SP[a * 3] + SP[b * 3] + SP[c * 3], 0, SP[a * 3 + 2] + SP[b * 3 + 2] + SP[c * 3 + 2]]);
  const side = E.computeNormals(rawMesh(SP, new Float32Array(SP.length), new Float32Array(SP.length / 3 * 2), SC, SI));
  const lastSide = rows * M;   // ring at DELTA (positions reused for the cap and the keel top)

  // flat cap at DELTA (closes the transmissive volume; its inner face hides the water under the piece)
  const CP = [], CC = [], CI = [];
  for (let k = 0; k < M; k++) { CP.push(SP[(lastSide + k) * 3], DELTA, SP[(lastSide + k) * 3 + 2]); CC.push(...spec.colSide(DELTA, 0)); }
  for (const s of [0.6, 0.25]) for (let k = 0; k < M; k++) { CP.push(CP[k * 3] * s, DELTA, CP[k * 3 + 2] * s); CC.push(...spec.colSide(DELTA, 0)); }
  quadsRing(CI, 0, M); quadsRing(CI, M, 2 * M);
  CP.push(0, DELTA, 0); CC.push(...spec.colSide(DELTA, 0));
  for (let k = 0; k < M; k++) CI.push(2 * M + k, 2 * M + (k + 1) % M, 3 * M);
  orient(CP, CI, () => [0, -1, 0]);
  const capN = new Float32Array(CP.length); for (let i = 1; i < capN.length; i += 3) capN[i] = -1;
  const cap = rawMesh(CP, capN, new Float32Array(CP.length / 3 * 2), CC, CI);

  // keel: profile rings from DELTA down, then a rough underside
  const KP = [], KC = [], KI = [];
  const prof = spec.under;
  prof.forEach(([y, s], r) => {
    for (let k = 0; k < M; k++) {
      const bx = SP[(lastSide + k) * 3], bz = SP[(lastSide + k) * 3 + 2];
      const f = r === 0 || cut[k] ? s : s * spec.keelJ(k, y);
      KP.push(bx * f, y, bz * f); KC.push(...spec.colKeel(y));
    }
    if (r > 0) quadsRing(KI, (r - 1) * M, r * M);
  });
  orient(KP, KI, (a, b, c) => [KP[a * 3] + KP[b * 3] + KP[c * 3], 0, KP[a * 3 + 2] + KP[b * 3 + 2] + KP[c * 3 + 2]]);
  const keelSide = E.computeNormals(rawMesh(KP, new Float32Array(KP.length), new Float32Array(KP.length / 3 * 2), KC, KI));
  const BP = [], BC = [], BI = [];
  const lastK = (prof.length - 1) * M, BS = [1, 0.8, 0.55, 0.3, 0.1];
  BS.forEach((s, r) => {
    for (let k = 0; k < M; k++) {
      const x = KP[(lastK + k) * 3] * s, z = KP[(lastK + k) * 3 + 2] * s;
      const y = r === 0 ? KP[(lastK + k) * 3 + 1] : spec.bottomY(x, z, s);
      BP.push(x, y, z); BC.push(...spec.colKeel(y));
    }
    if (r > 0) quadsRing(BI, (r - 1) * M, r * M);
  });
  { const y = spec.bottomY(0, 0, 0); BP.push(0, y, 0); BC.push(...spec.colKeel(y)); }
  for (let k = 0; k < M; k++) BI.push((BS.length - 1) * M + k, (BS.length - 1) * M + (k + 1) % M, BS.length * M);
  orient(BP, BI, () => [0, -1, 0]);
  const bottom = E.computeNormals(rawMesh(BP, new Float32Array(BP.length), new Float32Array(BP.length / 3 * 2), BC, BI));
  return { top, side, cap, keel: concat([keelSide, bottom]), rimY };
}

/** Snow cap following a piece's top: drifts in the middle, receding before the rim; triangles under the ice dropped. */
function buildSnow(ol, topY, depthAt, pal) {
  const { pts, cut } = ol, M = pts.length;
  const snowC = E.color(pal.snow), shadeC = E.color(pal.snowShade);
  const S = TOP_S.filter((s) => s <= 0.978);
  const P = [], C = [], D = [], I = [];
  S.forEach((s, ri) => {
    for (let k = 0; k < M; k++) {
      const x = pts[k][0] * s, z = pts[k][1] * s, d = depthAt(x, z, s, cut[k]);
      P.push(x, topY(x, z, s, k, cut[k]) + d, z); D.push(d);
      C.push(...mix3(shadeC, snowC, cl(d / 0.012 + 0.25)));
    }
  });
  { const d = depthAt(0, 0, 0, 0); P.push(0, topY(0, 0, 0, 0, 0) + d, 0); D.push(d); C.push(...mix3(shadeC, snowC, cl(d / 0.012 + 0.25))); }
  const keep = (a, b, c) => Math.max(D[a], D[b], D[c]) > 0.0008;
  for (let r = 1; r < S.length; r++) for (let k = 0; k < M; k++) {
    const k1 = (k + 1) % M, a = (r - 1) * M + k, b = (r - 1) * M + k1, c = r * M + k1, d = r * M + k;
    if (keep(a, b, c)) I.push(a, b, c);
    if (keep(a, c, d)) I.push(a, c, d);
  }
  const ctr = S.length * M, last = (S.length - 1) * M;
  for (let k = 0; k < M; k++) if (keep(last + k, last + (k + 1) % M, ctr)) I.push(last + k, last + (k + 1) % M, ctr);
  if (!I.length) return null;
  orient(P, I, () => [0, 1, 0]);
  return E.computeNormals(rawMesh(P, new Float32Array(P.length), new Float32Array(P.length / 3 * 2), C, I));
}

// ───────────────────────────── layout: fracture field ─────────────────────────────
/**
 * outer (extended mode only): { accept(x, z) -> bool, box: [x0, x1, z0, z1], tries } — more seeds are thrown (own rng,
 * after the block's) over the box outside the block's seed box, at the same spacing; the block's fast-ice cells are no
 * longer clipped to the footprint; cells the block drops (fast cells well past the cut, floes near or past it) and
 * the new cells come after the block's, flagged `outer`.
 */
function makeLayout(seed, outer = null) {
  const n = E.makeNoise(seed), rng = E.makeNoise(seed + 5);
  const { slab } = COAST_DIMS, hw = slab.width / 2, hd = slab.depth / 2;
  // fast-ice edge: z below edgeZ(x) is still frozen
  const edgeZ = (x) => -0.3 + 0.2 * x + 0.07 * n.fbm2(x * 2.2, 4.1, { octaves: 2 });
  const breakup = (x, z) => z - edgeZ(x);
  const spacing = (x, z) => { const b = breakup(x, z); return b < 0 ? 0.3 + 0.08 * n.value2(x * 3, z * 3) : lerp(0.34, 0.2, sm(0, 1.1, b)); };
  // variable-density dart throwing over a slightly larger box (cells must close past the block cut)
  const seeds = [];
  for (let tries = 0; tries < 9000 && seeds.length < 400; tries++) {
    const x = (rng.rand() * 2 - 1) * (hw + 0.25), z = (rng.rand() * 2 - 1) * (hd + 0.25);
    const r = spacing(x, z) * 0.62 * (0.65 + 0.7 * rng.rand());
    let ok = true;
    for (const s of seeds) if ((s[0] - x) ** 2 + (s[1] - z) ** 2 < r * r) { ok = false; break; }
    if (ok) seeds.push([x, z]);
  }
  const blockSeeds = seeds.length;
  if (outer) {
    const r2 = E.makeNoise(seed + 505), G = 0.35, hash = new Map(), key = (x, z) => Math.floor(x / G) + ',' + Math.floor(z / G);
    const put = (p) => { const k = key(p[0], p[1]); if (!hash.has(k)) hash.set(k, []); hash.get(k).push(p); };
    seeds.forEach(put);
    const [x0, x1, z0, z1] = outer.box;
    for (let tries = 0; tries < (outer.tries ?? 60000); tries++) {
      const x = x0 + r2.rand() * (x1 - x0), z = z0 + r2.rand() * (z1 - z0);
      if (Math.abs(x) < hw + 0.25 && Math.abs(z) < hd + 0.25) continue;
      if (!outer.accept(x, z)) continue;
      const r = spacing(x, z) * 0.62 * (0.65 + 0.7 * r2.rand());
      let ok = true;
      const ci = Math.floor(x / G), cj = Math.floor(z / G);
      for (let j = cj - 1; j <= cj + 1 && ok; j++) for (let i = ci - 1; i <= ci + 1 && ok; i++) for (const q of hash.get(i + ',' + j) || []) if ((q[0] - x) ** 2 + (q[1] - z) ** 2 < r * r) { ok = false; break; }
      if (ok) { const p = [x, z]; seeds.push(p); put(p); }
    }
  }
  const fast = (s) => breakup(s[0], s[1]) < 0;
  // crack width between two cells (symmetric): hairlines, a few open cracks, the lead, closed along the ridges
  const gap = (i, j) => {
    const a = seeds[i], b = seeds[j], m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    if (!fast(a) || !fast(b)) return 0.05;
    const dl = lineDist(m, LEAD), dr = Math.min(...RIDGES.map((r) => lineDist(m, r)));
    if (dr < 0.07) return 0.002;
    let g = 0.0012 + 0.007 * sm(0.4, 0.8, n.value2(m[0] * 5.3 + 2, m[1] * 5.3)) + 0.035 * sm(0.66, 0.9, n.value2(m[0] * 3.1, m[1] * 3.1 + 7));
    if (dl < 0.16) g = Math.max(g, 0.1 * (1 - dl / 0.16) ** 1.5 + 0.02 * n.value2(m[0] * 9, 1));
    return g;
  };
  const clipFast = footprintPoly(0.004), clipFloe = footprintPoly(0.07);
  const cells = [], later = [];
  const G2 = 0.9, grid = new Map();
  if (outer) seeds.forEach((q, j) => { const k = Math.floor(q[0] / G2) + ',' + Math.floor(q[1] / G2); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(j); });
  const near = (s) => {
    if (!outer) return seeds.keys();
    const ci = Math.floor(s[0] / G2), cj = Math.floor(s[1] / G2), out = [];
    for (let j = cj - 1; j <= cj + 1; j++) for (let i = ci - 1; i <= ci + 1; i++) for (const q of grid.get(i + ',' + j) || []) out.push(q);
    return out.sort((a, b) => a - b);
  };
  const cellPoly = (s, i) => {
    let poly = [[s[0] - 1, s[1] - 1], [s[0] + 1, s[1] - 1], [s[0] + 1, s[1] + 1], [s[0] - 1, s[1] + 1]];
    for (const j of near(s)) {
      if (poly.length < 3) break;
      if (j === i) continue;
      const t = seeds[j], dx = t[0] - s[0], dz = t[1] - s[1], L = Math.hypot(dx, dz);
      if (L > 0.9) continue;
      const ux = dx / L, uz = dz / L;
      poly = clipHalf(poly, ux, uz, ux * (s[0] + dx / 2) + uz * (s[1] + dz / 2) - gap(i, j) / 2);
    }
    return poly;
  };
  seeds.forEach((s, i) => {
    if (i >= blockSeeds) { later.push(i); return; }
    let poly = cellPoly(s, i);
    if (poly.length < 3) return;
    const isFast = fast(s);
    if (isFast) {
      if (rrSdf(s[0], s[1], hw, hd, slab.radius) > 0.12) { if (outer) later.push(i); return; }
      const clipped = clipToPoly(poly, clipFast), keepIt = clipped.length >= 3 && Math.abs(polyArea(clipped)) > 0.0015;
      // extended: the block's plates continue past the cut (not clipped); slivers the block drops come later (outer)
      if (keepIt) cells.push({ poly: outer ? poly : clipped, fast: true, seed: i });
      else if (outer) later.push(i);
    } else {
      const b = breakup(s[0], s[1]);
      if (rrSdf(s[0], s[1], hw, hd, slab.radius) > -0.06) { if (outer) later.push(i); return; }
      // thin out toward the front (open water for pancakes, bergs and brash)
      // streaks of pack ice with open water between them
      const band = sm(-0.25, 0.3, n.fbm2(s[0] * 1.6 + 5, s[1] * 3.0 - s[0] * 1.2, { octaves: 2 }));
      if (rng.rand() < (0.1 + 0.7 * sm(0.25, 1.2, b)) * (1.45 - 0.9 * band)) return;
      if (GLACIER_BERGS.some(([bx, bz, br]) => Math.hypot(s[0] - bx, s[1] - bz) < br * 2.2 + 0.05)) return;
      const c = polyCentroid(poly), f = lerp(0.94, 0.58, sm(0, 1, b)) * (0.8 + 0.2 * rng.rand());
      poly = poly.map((p) => [c[0] + (p[0] - c[0]) * f, c[1] + (p[1] - c[1]) * f]);
      poly = clipToPoly(poly, clipFloe);
      if (poly.length >= 3 && Math.abs(polyArea(poly)) > 0.002) cells.push({ poly, fast: false, seed: i, b });
    }
  });
  // extended: the cells the block drops and the new ones (the same rules, without the footprint; own rng)
  if (outer) {
    const r3 = E.makeNoise(seed + 506);
    for (const i of later) {
      const s = seeds[i];
      if (outer.keep && !outer.keep(s[0], s[1])) continue;
      let poly = cellPoly(s, i);
      if (poly.length < 3) continue;
      if (fast(s)) { if (Math.abs(polyArea(poly)) > 0.0015) cells.push({ poly, fast: true, seed: i, outer: true }); continue; }
      const b = breakup(s[0], s[1]);
      if (rrSdf(s[0], s[1], hw, hd, slab.radius) < 0.08) continue;   // floes stay clear of the block's drift area
      const band = sm(-0.25, 0.3, n.fbm2(s[0] * 1.6 + 5, s[1] * 3.0 - s[0] * 1.2, { octaves: 2 }));
      if (r3.rand() < (0.1 + 0.7 * sm(0.25, 1.2, b)) * (1.45 - 0.9 * band)) continue;
      if (outer.avoid && outer.avoid(s[0], s[1])) continue;
      const c = polyCentroid(poly), f = lerp(0.94, 0.58, sm(0, 1, b)) * (0.8 + 0.2 * r3.rand());
      poly = poly.map((p) => [c[0] + (p[0] - c[0]) * f, c[1] + (p[1] - c[1]) * f]);
      if (Math.abs(polyArea(poly)) > 0.002) cells.push({ poly, fast: false, seed: i, b, outer: true });
    }
  }
  return { cells, edgeZ, breakup, noise: n, seeds };
}

// ───────────────────────────── piece specs ─────────────────────────────
function iceColors(pal) {
  const c = (k) => E.color(pal[k]);
  return { top: c('iceTop'), grey: c('iceTopGrey'), rim: c('iceRim'), side: c('iceSide'), sideLow: c('iceSideLow'), keel: c('keel'), keelDeep: c('keelDeep'),
    pancake: c('pancake'), pancakeRim: c('pancakeRim') };
}

/** Plate (fast ice or angular floe). ox, oz: world offset for noise; fb: freeboard; draft: keel depth. */
function plateSpec(n, col, { ox, oz, fb, draft, seed, bevel = 0.0014 }) {
  const und = (x, z) => 0.0025 * n.fbm2((x + ox) * 9, (z + oz) * 9, { octaves: 3 }) + 0.0012 * n.value2((x + ox) * 40, (z + oz) * 40);
  const topY = (x, z, s, k, cut) => fb + und(x, z) - (cut ? 0 : bevel * sm(0.96, 1.0, s) + 0.002 * sm(0.99, 1, s));
  return {
    topY,
    colTop: (x, y, z, s, cut) => {
      const g = sm(-0.3, 0.5, n.fbm2((x + ox) * 4 + 3, (z + oz) * 4, { octaves: 3 }));
      const base = mix3(col.grey, col.top, g), v = 1 + 0.035 * n.value2((x + ox) * 60, (z + oz) * 60);
      const c = mix3(base, col.rim, cut ? 0.25 : sm(0.95, 1.0, s) * 0.6);
      return [c[0] * v, c[1] * v, c[2] * v];
    },
    sideJ: (k, y, t) => 1 + 0.012 * n.value2(k * 0.37 + seed * 13, y * 300) * Math.sin(Math.PI * t),
    colSide: (y, cut) => mix3(col.side, col.sideLow, cl(1 - (y - DELTA) / Math.max(fb, 0.01)) ** 1.5),
    under: [[DELTA, 1], [-draft * 0.3, 0.975], [-draft * 0.7, 0.91], [-draft, 0.8]],
    keelJ: (k, y) => 1 + 0.02 * n.value2(k * 0.29 + seed * 5, y * 120),
    bottomY: (x, z, s) => -draft * (1.02 + 0.12 * n.fbm2((x + ox) * 12, (z + oz) * 12, { octaves: 2 })) - 0.01 * (1 - s),
    colKeel: (y) => mix3(col.keel, col.keelDeep, cl(-y / (draft * 0.8)) ** 0.7),
  };
}
/** Pancake: rounded disc with a raised slushy rim. */
function pancakeSpec(n, col, { ox, oz, fb, draft, seed }) {
  const topY = (x, z, s) => fb + 0.0035 * sm(0.74, 0.93, s) * (1 - sm(0.955, 1, s) * 0.85) + 0.001 * n.value2((x + ox) * 70, (z + oz) * 70) - 0.002 * sm(0.985, 1, s);
  return {
    topY, sideRows: 2,
    colTop: (x, y, z, s) => { const c = mix3(col.pancake, col.pancakeRim, sm(0.7, 0.92, s)); const v = 1 + 0.05 * n.value2((x + ox) * 90, (z + oz) * 90); return [c[0] * v, c[1] * v, c[2] * v]; },
    sideJ: (k, y, t) => 1 + 0.03 * Math.sin(Math.PI * t),
    colSide: () => col.pancakeRim,
    under: [[DELTA, 1], [-draft * 0.5, 0.94], [-draft, 0.8]],
    keelJ: (k, y) => 1 + 0.02 * n.value2(k * 0.5 + seed, y * 200),
    bottomY: (x, z, s) => -draft * (0.95 + 0.1 * n.value2((x + ox) * 50, (z + oz) * 50)),
    colKeel: (y) => mix3(col.keel, col.keelDeep, cl(-y / (draft + 0.03)) * 0.6),
  };
}
/** Berg: sloped, irregular walls above the water to a lumpy top; a wide bulb under the water. */
function bergSpec(n, col, { fb, draft, seed, R }) {
  const rim = fb * 0.4, ta = seed * 1.7, tx = Math.cos(ta), tz = Math.sin(ta);
  const topY = (x, z, s) => {
    // a tilted, weathered slab top: high on one side, a softened crest, small hummocks
    const tilt = 0.5 + 0.5 * (x * tx + z * tz) / R;
    return rim + (fb - rim) * (0.12 + 0.88 * tilt ** 1.3) * (1 - 0.12 * s * s) + 0.005 * n.fbm2(x / R * 1.6 + seed, z / R * 1.6, { octaves: 2 }) - 0.004 * sm(0.96, 1, s);
  };
  return {
    topY, sideRows: 7, rings: [1, 0.99, 0.97, 0.94, 0.9, 0.85, 0.79, 0.72, 0.64, 0.56, 0.48, 0.4, 0.32, 0.24, 0.16, 0.08],
    colTop: (x, y, z, s) => { const v = 1 + 0.04 * n.value2(x * 80 + seed, z * 80); const c = mix3(col.top, col.rim, sm(0.6, 1, s) * 0.5); return [c[0] * v, c[1] * v, c[2] * v]; },
    // steep calved walls: a slight lean, vertical flutes, a wave-cut notch just above the water
    sideJ: (k, y, t) => (1 - 0.07 * (1 - t)) * (1 + 0.025 * n.value2(k * 0.45 + seed * 3, 0.5) - 0.03 * Math.exp(-(((y - 0.012) / 0.008) ** 2))),
    colSide: (y) => mix3(col.top, col.rim, 0.35 + 0.5 * cl(1 - y / rim)),
    under: [[DELTA, 1], [-draft * 0.15, 1.06], [-draft * 0.35, 1.1], [-draft * 0.6, 1.0], [-draft * 0.8, 0.8], [-draft * 0.93, 0.55], [-draft, 0.3]],
    keelJ: (k, y) => 1 + 0.08 * n.fbm2(k * 0.17 + seed * 9, y * 25, { octaves: 2 }),
    bottomY: (x, z, s) => -draft * (1.0 + 0.08 * (1 - s)) + 0.01 * n.value2(x * 30, z * 30),
    colKeel: (y) => mix3(col.keel, col.keelDeep, cl(-y / draft)),
  };
}

// ───────────────────────────── fast ice, ridges, brash ─────────────────────────────
/**
 * opts (extended): outer (build the `outer` cells instead of the block's), cut (true: plates flush with the block cut),
 * lod(cell, c) -> { sp, rings, keel } (coarser far outlines / rings, keel off when unseen).
 */
function buildFastIce(layout, pal, seed, opts = {}) {
  const n = E.makeNoise(seed + 11 + (opts.outer ? 1000 : 0)), col = iceColors(pal);
  const fb = 0.02, draft = 0.04;
  const ice = [], keel = [], snow = [], polys = [];
  const snowAmt = (x, z) => sm(-0.45, 0.15, n.fbm2(x * 1.9 + 3, z * 2.6 - 1, { octaves: 3 }));
  layout.cells.filter((c) => c.fast && !!c.outer === !!opts.outer).forEach((cell, i) => {
    const lod = opts.lod ? opts.lod(cell, polyCentroid(cell.poly)) : null;
    const ol = makeOutline(cell.poly, { sp: lod ? lod.sp : 0.0065, jag: 0.0035, chamfer: 0.014, seed: cell.seed, cutInset: opts.cut === false ? null : 0.004 });
    const [ox, oz] = ol.c;
    const pfb = fb + 0.0015 * n.value2(ox * 4, oz * 4);
    const spec = plateSpec(n, col, { ox, oz, fb: pfb, draft: draft * (0.9 + 0.2 * n.rand()), seed: cell.seed });
    if (lod && lod.rings) spec.rings = lod.rings;
    if (lod && lod.keel === false) spec.under = [[DELTA, 1], [-draft, 0.8]];
    const p = buildPiece(ol, spec);
    ice.push(translate(concat([p.top, p.side, p.cap]), [ox, 0, oz]));
    if (!lod || lod.keel !== false) keel.push(translate(p.keel, [ox, 0, oz]));
    // drifted snow: elongated along the wind (from the left-back), patchy
    const sn = lod && lod.snow === false ? null : buildSnow(ol, spec.topY, (x, z, s, cut) => {
      const wx = x + ox, wz = z + oz;
      const a = snowAmt(wx, wz), dune = 0.5 + 0.5 * n.fbm2(wx * 7 + wz * 2.5, wz * 14 - wx * 3, { octaves: 2 });
      const edge = cut ? sm(1.0, 0.94, s) * 0.8 + 0.2 : sm(0.975, 0.8, s);
      return 0.02 * a * (0.4 + 0.6 * dune) * edge - 0.003 * (1 - a * edge);
    }, pal);
    if (sn) snow.push(translate(sn, [ox, 0, oz]));
    polys.push(cell.poly);
  });
  return { ice: concat(ice), keel: concat(keel), snow: concat(snow), polys, fb };
}
function plateAt(polys, p) { for (const q of polys) if (inConvex(q, p)) return true; return false; }

/** Rafted slabs and rubble along the pressure ridges (transmissive, one merged volume). */
function buildRidges(polys, fb, seed, ridgeList = RIDGES, outside = false, keepAt = null) {
  const rng = E.makeNoise(seed + 21 + (outside ? 1000 : 0)), list = [];
  const slab = (w, h, d) => {
    const m = E.roundedBox({ width: w, height: h, depth: d, radius: Math.min(h * 0.4, 0.004), segments: 2, inner: 3 });
    const P = m.positions;
    for (let i = 0; i < P.length; i += 3) {
      const k = 0.0025 * rng.simplex3(P[i] * 60 + w * 9, P[i + 1] * 60, P[i + 2] * 60);
      P[i] += k; P[i + 1] += k * 0.5; P[i + 2] -= k;
    }
    return E.computeNormals(m);
  };
  for (const ridge of ridgeList) {
    let len = 0; const segs = [];
    for (let k = 0; k + 1 < ridge.length; k++) { const L = Math.hypot(ridge[k + 1][0] - ridge[k][0], ridge[k + 1][1] - ridge[k][1]); segs.push([ridge[k], ridge[k + 1], len, L]); len += L; }
    for (let d = 0.01; d < len; d += 0.022 + 0.018 * rng.rand()) {
      const sg = segs.find((s) => d >= s[2] && d < s[2] + s[3]) || segs[segs.length - 1];
      const t = (d - sg[2]) / sg[3], a = sg[0], b = sg[1];
      const dir = Math.atan2(b[1] - a[1], b[0] - a[0]);
      const swell = 0.6 + 0.4 * Math.sin(d * 6.3 + rng.rand()) ;   // ridge height varies along its length
      const x = a[0] + (b[0] - a[0]) * t + (rng.rand() - 0.5) * 0.03, z = a[1] + (b[1] - a[1]) * t + (rng.rand() - 0.5) * 0.03;
      if (!plateAt(polys, [x, z])) continue;
      const { slab: S } = COAST_DIMS;
      if ((rrSdf(x, z, S.width / 2, S.depth / 2, S.radius) > -0.09) !== outside) continue;
      if (keepAt && !keepAt(x, z)) continue;
      const nSl = 1 + (rng.rand() < 0.75 ? 1 : 0) + (swell > 0.8 && rng.rand() < 0.5 ? 1 : 0);
      for (let q = 0; q < nSl; q++) {
        const w = 0.06 + 0.06 * rng.rand() * swell, h = 0.008 + 0.007 * rng.rand(), dd = 0.04 + 0.045 * rng.rand();
        const side = (q % 2 ? 1 : -1) * (rng.rand() < 0.8 ? 1 : -1);
        const tilt = side * (0.45 + 0.6 * rng.rand());
        const lift = fb + 0.014 + 0.035 * swell * rng.rand();
        const M = E.mat4.trs([x - Math.sin(dir) * side * 0.012, lift, z + Math.cos(dir) * side * 0.012], [tilt, -dir + (rng.rand() - 0.5) * 0.5, (rng.rand() - 0.5) * 0.3], [1, 1, 1]);
        list.push(E.transformMesh(slab(w, h, dd), M));
      }
      if (rng.rand() < 0.75) {
        const r = 0.008 + 0.014 * rng.rand() * swell;
        const ch = E.icosphere({ radius: r, detail: 1, flat: true, displace: (v) => 0.25 * rng.simplex3(v[0] * 2 + d * 9, v[1] * 2, v[2] * 2) });
        const ox = (rng.rand() - 0.5) * 0.05, oz = (rng.rand() - 0.5) * 0.05;
        list.push(E.transformMesh(ch, E.mat4.trs([x + ox, fb + r * 0.3, z + oz], [rng.rand() * 3, rng.rand() * 3, rng.rand() * 3], [1.2, 0.7, 1])));
      }
    }
  }
  if (!list.length) return concat([]);
  const m = concat(list);
  // colour: clear blue, a little whiter where facing up (frost)
  const top = E.color('#E6F2F8'), side = E.color('#86C8EC');
  for (let i = 0; i < m.positions.length; i += 3) { const c = mix3(side, top, cl((m.normals[i + 1] - 0.3) / 0.6)); m.colors[i] = c[0]; m.colors[i + 1] = c[1]; m.colors[i + 2] = c[2]; }
  return m;
}

/** Small chunk of brash ice: a flattened, lumpy icosphere (opaque), local origin at the water line. */
function brashChunk(rng, r, col, k) {
  const m = E.icosphere({ radius: r, detail: 0, flat: true, displace: (v) => 0.35 * rng.simplex3(v[0] * 2.3 + k * 3.7, v[1] * 2.3, v[2] * 2.3) });
  const out = E.transformMesh(m, E.mat4.trs([0, r * 0.05, 0], [rng.rand() * 0.5, rng.rand() * 6.3, rng.rand() * 0.5], [1.2, 0.42, 0.9 + 0.4 * rng.rand()]));
  E.paintMesh(out, (p, nn) => { const c = p[1] > 0 ? mix3(col.top, col.pancakeRim, 0.5) : mix3(col.keel, col.keelDeep, cl(-p[1] / 0.02)); return c; });
  return out;
}
function brashCluster(rng, col, R, count, k0) {
  const list = [];
  for (let k = 0; k < count; k++) {
    const a = rng.rand() * 6.283, rr = R * Math.sqrt(rng.rand()), r = 0.006 + 0.014 * rng.rand() ** 1.8;
    list.push(translate(brashChunk(rng, r, col, k0 + k), [Math.cos(a) * rr, 0, Math.sin(a) * rr]));
  }
  return concat(list);
}

// ───────────────────────────── seabed ─────────────────────────────
function makeSeabed(seed) {
  const n = E.makeNoise(seed + 3);
  const { level, seaDepth } = COAST_DIMS;
  const height = (x, z) => level - seaDepth + 0.03 * n.fbm2(x * 1.6, z * 1.6, { octaves: 4 }) + 0.012 * Math.max(0, n.fbm2(x * 6 + 4, z * 6, { octaves: 2 }));
  return { height, coast: () => 1, noise: n };
}

// ───────────────────────────── createGlacier ─────────────────────────────
/**
 * Build the frozen-sea diorama into `scene`.
 * opts: palette (partial GLACIER_PALETTE), seed (23), floor (true), environment (true), autoUpdate (true),
 *       drift (1; current speed factor, 0 = floes only bob), swell (amplitude, default 0.0016), absorption, refraction,
 *       caustics, iceDepth (ice absorption distance, default 0.13), slush (1; foam halo strength along ice edges),
 *       extended (false): the same world without the block-only parts, for scenes/glacier-extended.js — no floor, no
 *         side cut / bottom cap, no bed surface and no water block (the extended world draws one bed grid and one sea
 *         that reads this sim inside the footprint); the fast ice is no longer cut flush with the block sides: with
 *         `outerLayout` (see makeLayout) the fracture field continues outward and the extended world builds the outer
 *         plates; the floes still drift inside the footprint.
 * Returns { update(t, dt), onPointer(event, viewport) -> bool, dispose(), sim, items, ready, dims, floes }.
 */
export function createGlacier(engine, scene, opts = {}) {
  const pal = { ...GLACIER_PALETTE, ...(opts.palette || {}) };
  const D = COAST_DIMS, base = D.base, level = D.level, wl = base + level;
  const seed = opts.seed ?? 23, ext = !!opts.extended;
  const items = [];
  const add = (m, mat, tr) => { const it = scene.add(m, mat, tr); items.push(it); return it; };

  // ── bed + water block (coast builder; all of the footprint is sea) ──
  const bedShape = makeSeabed(seed);
  const geoPal = { sand: pal.seabed, wetSand: pal.seabed, seabed: pal.seabed, deepBed: pal.deepBed, rock: pal.bedRock, grass: pal.seabed, cut: pal.cut };
  const geo = buildGeometry(bedShape, geoPal);
  if (opts.environment !== false) scene.setEnvironment(GLACIER_ENV);
  if (opts.floor !== false && !ext) add(E.plane({ width: 240, depth: 240 }), { color: pal.floor, roughness: 0.92, castShadow: false });
  if (!ext) {
    add(geo.terrain, { color: '#FFFFFF', roughness: 0.9 }, { position: [0, base, 0] });
    add(geo.skirt, { color: '#FFFFFF', roughness: 0.9 }, { position: [0, base, 0] });
  }

  // ── ice materials ──
  const iceMat = {
    color: pal.ice, roughness: 0.24, clearcoat: 0.3, clearcoatRoughness: 0.12, specular: 1,
    transmission: 0.58, ior: 1.31, thickness: 0.2, refraction: 0.85,
    attenuationColor: pal.iceDeep, attenuationDistance: opts.iceDepth ?? 0.13, scatter: 0.75, dispersion: 0.005,
    innerFaces: true,
  };
  const keelMat = { color: '#FFFFFF', roughness: 0.45, specular: 0.6 };
  const snowMat = { color: '#FFFFFF', roughness: 0.8, specular: 0.6 };
  const opaqueIceMat = { color: '#FFFFFF', roughness: 0.55, clearcoat: 0.15, specular: 0.7 };

  // ── fast ice (static) ──
  const layout = makeLayout(seed, ext ? opts.outerLayout || null : null);
  const fast = buildFastIce(layout, pal, seed, { cut: !ext });
  const ridges = buildRidges(fast.polys, fast.fb, seed);
  const at = { position: [0, wl, 0] };
  add(fast.keel, keelMat, at);
  add(fast.ice, iceMat, at);
  if (fast.snow.indices.length) add(fast.snow, snowMat, at);
  if (ridges.indices.length) add(ridges, { ...iceMat, transmission: 0.75, attenuationDistance: (opts.iceDepth ?? 0.13) * 0.7 }, at);

  // fast-ice occupancy + distance field (collisions, pointer, slush)
  const hw = geo.hw, hd = geo.hd, GN = 96, gdx = (2 * hw) / GN, gdz = (2 * hd) / GN;
  const occ = new Uint8Array(GN * GN), dist = new Float32Array(GN * GN);
  for (let j = 0; j < GN; j++) for (let i = 0; i < GN; i++) occ[j * GN + i] = plateAt(fast.polys, [-hw + (i + 0.5) * gdx, -hd + (j + 0.5) * gdz]) ? 1 : 0;
  {
    // brute-force distance to the nearest occupied cell over a short radius (cheap enough at 96²)
    const R = 6, inside = [];
    for (let c = 0; c < occ.length; c++) if (occ[c]) inside.push(c);
    for (let j = 0; j < GN; j++) for (let i = 0; i < GN; i++) {
      const c = j * GN + i;
      if (occ[c]) { dist[c] = 0; continue; }
      let best = (R + 1) * gdx;
      for (let b = -R; b <= R; b++) for (let a = -R; a <= R; a++) {
        const ii = i + a, jj = j + b;
        if (ii < 0 || jj < 0 || ii >= GN || jj >= GN || !occ[jj * GN + ii]) continue;
        best = Math.min(best, Math.hypot(a * gdx, b * gdz));
      }
      dist[c] = best;
    }
  }
  const iceDist = (x, z) => {
    const i = Math.max(0, Math.min(GN - 1, Math.floor((x + hw) / gdx))), j = Math.max(0, Math.min(GN - 1, Math.floor((z + hd) / gdz)));
    return dist[j * GN + i];
  };

  // ── drifting pieces ──
  const n = E.makeNoise(seed + 41), rng = E.makeNoise(seed + 43), col = iceColors(pal);
  const floes = [];
  const addBody = (parts, { x, z, r, mass, fb, kind }) => {
    const its = parts.map(([m, mat]) => add(m, mat, { position: [x, wl, z] }));
    floes.push({ its, x, z, vx: 0, vz: 0, ang: 0, w: (rng.rand() - 0.5) * 0.12, spin: (rng.rand() - 0.5) * 0.1, r, mass, fb, kind,
      tx: 0, tz: 0, tvx: 0, tvz: 0, by: 0, bv: 0, phase: rng.rand() * 6.28 });
  };
  // angular floes broken off the fast-ice edge
  for (const cell of layout.cells.filter((c) => !c.fast)) {
    const ol = makeOutline(cell.poly, { sp: 0.0065, jag: 0.004, chamfer: 0.016, seed: cell.seed });
    const [ox, oz] = ol.c;
    const area = Math.abs(polyArea(cell.poly)), rad = Math.sqrt(area / Math.PI);
    const fb = 0.009 + 0.008 * cl(rad / 0.12) + 0.003 * rng.rand();
    const spec = plateSpec(n, col, { ox, oz, fb, draft: fb * 1.4, seed: cell.seed, bevel: 0.002 });
    const p = buildPiece(ol, spec);
    const parts = [];
    if (rad > 0.05) {
      parts.push([p.keel, keelMat], [concat([p.top, p.side, p.cap]), iceMat]);
    } else {
      parts.push([concat([p.top, p.side, p.keel]), opaqueIceMat]);
    }
    if (rng.rand() < 0.45 + 0.3 * cl(rad / 0.12)) {
      const sn = buildSnow(ol, spec.topY, (x, z, s) => {
        const a = sm(-0.35, 0.25, n.fbm2((x + ox) * 3 + 9, (z + oz) * 3, { octaves: 2 }));
        return 0.012 * a * (0.5 + 0.5 * n.fbm2((x + ox) * 11, (z + oz) * 6, { octaves: 2 })) * sm(0.97, 0.75, s) - 0.002;
      }, pal);
      if (sn) parts.push([sn, snowMat]);
    }
    let rmin = Infinity, rmean = 0;
    for (const q of ol.pts) { const d = Math.hypot(q[0], q[1]); rmin = Math.min(rmin, d); rmean += d / ol.pts.length; }
    addBody(parts, { x: ox, z: oz, r: 0.5 * (rmin + rmean) + 0.004, mass: area, fb, kind: 'floe' });
  }
  // bergs (deep keels, slow): wide blue bulbs under the water
  GLACIER_BERGS.forEach(([x, z, R, fb, draft], i) => {
    // angular calved outline: an irregular convex polygon, chamfered and broken like the floes
    const corners = 6 + i, poly = [];
    for (let k = 0; k < corners; k++) {
      const a = (k + 0.35 * (rng.rand() - 0.5)) / corners * Math.PI * 2 + i;
      const rr = R * (0.85 + 0.3 * rng.rand());
      poly.push([x + Math.cos(a) * rr, z + Math.sin(a) * rr * (0.8 + 0.2 * rng.rand())]);
    }
    const ol = makeOutline(poly, { sp: 0.0055, jag: 0.005, chamfer: 0.02, seed: 300 + i });
    const p = buildPiece(ol, bergSpec(n, col, { fb, draft, seed: i + 1, R }));
    addBody([[p.keel, { ...keelMat, roughness: 0.35 }], [concat([p.top, p.side, p.cap]), { ...iceMat, transmission: 0.42, roughness: 0.3, attenuationDistance: (opts.iceDepth ?? 0.13) * 1.4, scatter: 0.8 }]],
      { x: ol.c[0], z: ol.c[1], r: R * 1.08, mass: R * R * 8, fb, kind: 'berg' });
  });
  // pancakes and brash in the open water toward the front
  const free = (x, z, r) => {
    const { slab } = D;
    if (rrSdf(x, z, slab.width / 2, slab.depth / 2, slab.radius) > -(r + 0.06)) return false;
    if (iceDist(x, z) < r + 0.03) return false;
    for (const f of floes) if (Math.hypot(f.x - x, f.z - z) < f.r + r + 0.012) return false;
    return true;
  };
  let pancakes = 0;
  // pancakes form in fields: a few clusters
  const fields = [[-0.35, 0.72], [0.62, 0.92], [-0.85, 0.05], [0.3, 0.3]];
  for (let tries = 0; tries < 1500 && pancakes < 22; tries++) {
    const fc = fields[tries % fields.length], g1 = rng.rand() + rng.rand() - 1, g2 = rng.rand() + rng.rand() - 1;
    const x = fc[0] + g1 * 0.32, z = fc[1] + g2 * 0.26;
    if (layout.breakup(x, z) < 0.15) continue;
    const R = 0.026 + 0.045 * rng.rand() ** 1.5;
    if (!free(x, z, R)) continue;
    const M = Math.max(28, Math.round(2 * Math.PI * R / 0.0055)), pts = [];
    const lobes = 0.08 * rng.rand();
    for (let k = 0; k < M; k++) {
      const a = (k / M) * Math.PI * 2, rr = R * (1 + lobes * Math.sin(a * 3 + x * 10) + 0.06 * n.fbm2(Math.cos(a) * 1.5 + x * 20, Math.sin(a) * 1.5 + z * 20, { octaves: 2 }));
      pts.push([Math.cos(a) * rr, Math.sin(a) * rr * (0.85 + 0.15 * rng.rand())]);
    }
    const ol = { pts, cut: new Array(M).fill(0), c: [x, z] };
    const fb = 0.006 + 0.003 * rng.rand();
    const p = buildPiece(ol, pancakeSpec(n, col, { ox: x, oz: z, fb, draft: 0.014, seed: pancakes }));
    addBody([[concat([p.top, p.side, p.keel]), opaqueIceMat]], { x, z, r: R * 1.02, mass: R * R * 2, fb, kind: 'pancake' });
    pancakes++;
  }
  let brash = 0;
  for (let tries = 0; tries < 600 && brash < 9; tries++) {
    const x = (rng.rand() * 2 - 1) * hw, z = lerp(-0.25, hd, rng.rand());
    const R = 0.04 + 0.05 * rng.rand();
    if (layout.breakup(x, z) < 0.05 || !free(x, z, R)) continue;
    addBody([[brashCluster(rng, col, R, Math.round(8 + 14 * R / 0.09), brash * 50), opaqueIceMat]], { x, z, r: R, mass: R * R * 0.6, fb: 0.004, kind: 'brash' });
    brash++;
  }
  // brash and slush in the lead and the wider cracks of the fast ice (static, gently bobbing as one)
  {
    const list = [];
    for (let tries = 0; tries < 5000 && list.length < 260; tries++) {
      const x = (rng.rand() * 2 - 1) * hw, z = -hd + rng.rand() * (hd + 0.2);
      const r = 0.004 + 0.009 * rng.rand() ** 1.5;
      if (layout.breakup(x, z) > -0.02 || plateAt(fast.polys, [x, z])) continue;
      const { slab } = D;
      if (rrSdf(x, z, slab.width / 2, slab.depth / 2, slab.radius) > -0.02) continue;
      // clear of the plates (a few cell steps of the coarse field + exact polygon checks around the chunk)
      let hit = false;
      for (let a = 0; a < 6 && !hit; a++) hit = plateAt(fast.polys, [x + Math.cos(a) * r * 1.3, z + Math.sin(a) * r * 1.3]);
      if (hit) continue;
      list.push(translate(brashChunk(rng, r, col, list.length), [x, 0, z]));
    }
    if (list.length) {
      const it = add(concat(list), opaqueIceMat, { position: [0, wl, 0] });
      floes.push({ its: [it], static: true, x: 0, z: 0 });
    }
  }

  // ── sim setup (coast water; the whole footprint is sea) ──
  const nx = D.nx, nz = D.nz, dx = geo.dx, dz = geo.dz;
  const N = nx * nz, bed = new Float32Array(N), bedS = new Float32Array(N), wet = new Uint8Array(N), inside = new Uint8Array(N);
  const slushBase = new Float32Array(N);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const c = j * nx + i, x = -hw + (i + 0.5) * dx, z = -hd + (j + 0.5) * dz;
    inside[c] = rrSdf(x, z, hw, hd, geo.r) <= 0 ? 1 : 0;
    const b = level - bedShape.height(x, z);
    bedS[c] = b; bed[c] = Math.max(0, b);
    wet[c] = inside[c] && b > 0.004 ? 1 : 0;
    // grease ice / slush along the fast-ice edges and in the cracks
    const dI = iceDist(x, z);
    slushBase[c] = dI <= 0 ? 0.4 : 0.36 * sm(0.06, 0.0, dI) * (0.6 + 0.4 * n.value2(x * 14, z * 14));
  }
  const sim = new CoastSim({ nx, nz, dx, dz, bed, wet });
  const ghosts = [];
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const c = j * nx + i; if (inside[c]) continue;
    const nb = [];
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
      const ii = i + a, jj = j + b; if ((a || b) && ii >= 0 && jj >= 0 && ii < nx && jj < nz && inside[jj * nx + ii]) nb.push(jj * nx + ii);
    }
    if (nb.length) ghosts.push(c, nb);
  }
  const tex = new Float32Array(N * 4);
  const pack = () => {
    const h = sim.h, f = sim.foam;
    for (let c = 0; c < N; c++) { const o = c * 4; tex[o] = inside[c] ? h[c] : 0; tex[o + 1] = inside[c] ? f[c] : 0; tex[o + 2] = bedS[c]; tex[o + 3] = inside[c]; }
    for (let k = 0; k < ghosts.length; k += 2) {
      const c = ghosts[k], nb = ghosts[k + 1]; let sh = 0, sb = 0;
      for (const q of nb) { sh += h[q]; sb += bedS[q]; }
      tex[c * 4] = sh / nb.length; tex[c * 4 + 2] = sb / nb.length;
    }
  };
  const hAt = (x, z) => {   // bilinear sim height
    const gx = (x + hw) / dx - 0.5, gz = (z + hd) / dz - 0.5;
    const i = Math.max(0, Math.min(nx - 2, Math.floor(gx))), j = Math.max(0, Math.min(nz - 2, Math.floor(gz)));
    const fx = cl(gx - i), fz = cl(gz - j), h = sim.h, c = j * nx + i;
    return lerp(lerp(h[c], h[c + 1], fx), lerp(h[c + nx], h[c + nx + 1], fx), fz);
  };
  // the water shader's swell, mirrored on the CPU so floes ride it
  const swellAmp = opts.swell ?? 0.0016;
  const sd = V.norm([-0.45, 0, -0.9]), sdir = [sd[0], sd[2]], sside = [-sdir[1], sdir[0]];
  const nrm2 = (v) => { const l = Math.hypot(v[0], v[1]); return [v[0] / l, v[1] / l]; };
  const SW = [[sdir, 11, 1], [nrm2([sdir[0] + sside[0] * 0.35, sdir[1] + sside[1] * 0.35]), 19, 0.45], [nrm2([sdir[0] - sside[0] * 0.5, sdir[1] - sside[1] * 0.5]), 31, 0.2]];
  const swellAt = (x, z, t) => {
    let h = 0, gx = 0, gz = 0;
    SW.forEach(([d, k, am], i) => {
      const a = am * swellAmp, w = Math.sqrt(k * 2.5), ph = (x * d[0] + z * d[1]) * k - t * w + i * 1.7;
      h += a * Math.sin(ph); gx += a * k * Math.cos(ph) * d[0]; gz += a * k * Math.cos(ph) * d[1];
    });
    return [h, gx, gz];
  };

  // ── GPU resources (coast water shader with the slope-refraction patch) ──
  const dev = engine.device;
  const simTex = dev.createTexture({ label: 'glacier-sim', size: [nx, nz], format: 'rgba32float', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
  const upload = () => { pack(); dev.queue.writeTexture({ texture: simTex }, tex, { bytesPerRow: nx * 16, rowsPerImage: nz }, [nx, nz, 1]); };
  const ubuf = dev.createBuffer({ label: 'glacier-water', size: 128, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const deep = E.color(pal.water), shal = E.color(pal.shallow), foamC = E.color(pal.foam);
  dev.queue.writeBuffer(ubuf, 0, new Float32Array([
    hw, hd, geo.r, dx,
    nx, nz, 1 / dx, 1 / dz,
    0, base, 0, wl,
    deep[0], deep[1], deep[2], opts.absorption ?? 5.0,
    shal[0], shal[1], shal[2], opts.refraction ?? 0.8,
    foamC[0], foamC[1], foamC[2], opts.caustics ?? 0.45,
    sdir[0], sdir[1], swellAmp, 1.0,
    0, 0, 0, 0,
  ]));
  const S = GPUShaderStage;
  const layout1 = dev.createBindGroupLayout({ label: 'glacier-water', entries: [
    { binding: 0, visibility: S.VERTEX | S.FRAGMENT, texture: { sampleType: 'unfilterable-float' } },
    { binding: 1, visibility: S.VERTEX | S.FRAGMENT, buffer: { type: 'uniform' } }] });
  const bg1 = dev.createBindGroup({ layout: layout1, entries: [{ binding: 0, resource: simTex.createView() }, { binding: 1, resource: { buffer: ubuf } }] });

  let pipe = null, disposed = false;
  const report = (m) => { E.gpuErrors.push('glacier: ' + m); console.error('[glacier] ' + m); };
  if (!WATER_WGSL.includes(NV_FULL)) console.warn('[glacier] water patch not applied (slope refraction)');
  const ready = (async () => {
    const code = E.WGSL.frame + E.WGSL.trans + GLACIER_WATER_WGSL;
    const mod = dev.createShaderModule({ label: 'glacier-water', code });
    const info = await mod.getCompilationInfo();
    let bad = false;
    for (const m of info.messages) { const s = `wgsl ${m.type} L${m.lineNum}:${m.linePos} ${m.message}`; if (m.type === 'error') { bad = true; report(s); } else console.warn('[glacier] ' + s); }
    if (bad) return false;
    dev.pushErrorScope('validation');
    let p = null;
    try {
      p = await dev.createRenderPipelineAsync({
        label: 'glacier-water',
        layout: dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.frame, layout1, engine.layouts.trans] }),
        vertex: { module: mod, entryPoint: 'vs_water', buffers: [E.VERTEX_LAYOUT] },
        fragment: { module: mod, entryPoint: 'fs_water', targets: [{ format: engine.formats.color }] },
        primitive: { cullMode: 'back' },
        depthStencil: { format: engine.formats.depth, depthWriteEnabled: false, depthCompare: 'less' },
        multisample: { count: engine.formats.sampleCount },
      });
    } catch (e) { report('pipeline ' + (e.message || e)); }
    const err = await dev.popErrorScope();
    if (err) { report('pipeline ' + err.message); return false; }
    if (!p || disposed) return false;
    pipe = p; scene.changed();
    return true;
  })();

  const prevTrans = scene.onTransparent;
  const onTransparent = (ctx) => {
    if (prevTrans) prevTrans(ctx);
    if (!pipe || ext) return;   // extended: the extended world draws the sea (from simTex)
    const p = ctx.pass, g = engine.upload(geo.sea);
    p.setPipeline(pipe);
    p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, bg1); p.setBindGroup(2, ctx.bindGroups.trans);
    p.setVertexBuffer(0, g.vb); p.setIndexBuffer(g.ib, 'uint32'); p.drawIndexed(g.count);
  };
  scene.onTransparent = onTransparent;

  // ── drift physics ──
  const bodies = floes.filter((f) => !f.static);
  const driftK = opts.drift ?? 1;
  const gyre = [0.04, 0.42];
  const current = (x, z, t) => {
    const dxg = x - gyre[0], dzg = z - gyre[1], L = Math.hypot(dxg, dzg) + 1e-6;
    const sp = 0.03 * sm(0.0, 0.35, L) * (1 - 0.6 * sm(0.75, 1.15, L)) * driftK;
    const wob = 0.006 * driftK;
    // clockwise when viewed from above (+y), plus slow meanders
    return [dzg / L * sp + wob * n.value2(z * 2 + t * 0.05, 3.3), -dxg / L * sp + wob * n.value2(x * 2 - t * 0.05, 8.1)];
  };
  const { slab } = D;
  const step = (t, h) => {
    for (const f of bodies) {
      const c = current(f.x, f.z, t);
      const drag = f.kind === 'berg' ? 0.25 : f.kind === 'brash' ? 0.9 : 0.55;
      let ax = (c[0] - f.vx) * drag, az = (c[1] - f.vz) * drag;
      // the block walls
      const s = rrSdf(f.x, f.z, slab.width / 2 - 0.035, slab.depth / 2 - 0.035, slab.radius - 0.035) + f.r;
      if (s > 0) {
        const e = 0.004, gx = rrSdf(f.x + e, f.z, slab.width / 2, slab.depth / 2, slab.radius) - rrSdf(f.x - e, f.z, slab.width / 2, slab.depth / 2, slab.radius);
        const gz = rrSdf(f.x, f.z + e, slab.width / 2, slab.depth / 2, slab.radius) - rrSdf(f.x, f.z - e, slab.width / 2, slab.depth / 2, slab.radius);
        const L = Math.hypot(gx, gz) || 1;
        ax -= gx / L * s * 4; az -= gz / L * s * 4;
        const vn = (f.vx * gx + f.vz * gz) / L; if (vn > 0) { ax -= gx / L * vn * 3; az -= gz / L * vn * 3; }
      }
      // the fast-ice edge
      const di = iceDist(f.x, f.z) - f.r - 0.012;
      if (di < 0) {
        const e = gdx, gx = iceDist(f.x + e, f.z) - iceDist(f.x - e, f.z), gz = iceDist(f.x, f.z + e) - iceDist(f.x, f.z - e);
        const L = Math.hypot(gx, gz);
        if (L > 1e-6) { ax += gx / L * -di * 4; az += gz / L * -di * 4; f.w += (gx * f.vz - gz * f.vx) / L * 0.6 * h; }
      }
      f.ax = ax; f.az = az;
    }
    // floe-floe contacts (soft, with a little spin from the tangential slip)
    for (let i = 0; i < bodies.length; i++) {
      const a = bodies[i];
      for (let j = i + 1; j < bodies.length; j++) {
        const b = bodies[j], ddx = b.x - a.x, ddz = b.z - a.z, rr = a.r + b.r + 0.006;
        if (Math.abs(ddx) > rr || Math.abs(ddz) > rr) continue;
        const d = Math.hypot(ddx, ddz); if (d >= rr || d < 1e-6) continue;
        const ux = ddx / d, uz = ddz / d, o = rr - d;
        const ma = a.mass / (a.mass + b.mass), mb = 1 - ma;
        const rvx = b.vx - a.vx, rvz = b.vz - a.vz, vn = rvx * ux + rvz * uz;
        const k = o * 5 - Math.min(0, vn) * 2;
        a.ax -= ux * k * mb; a.az -= uz * k * mb; b.ax += ux * k * ma; b.az += uz * k * ma;
        const vt = rvx * -uz + rvz * ux;
        a.w += vt * 2 * mb * h; b.w += vt * 2 * ma * h;
      }
    }
    for (const f of bodies) {
      f.vx += f.ax * h; f.vz += f.az * h;
      const sp = Math.hypot(f.vx, f.vz); if (sp > 0.25) { f.vx *= 0.25 / sp; f.vz *= 0.25 / sp; }
      f.x += f.vx * h; f.z += f.vz * h;
      f.w += (f.spin * driftK - f.w) * 0.25 * h; f.ang += f.w * h;
    }
  };

  // ── per-frame ──
  let lastT = null, acc = 0;
  const update = (t, dt) => {
    if (disposed || t === lastT) return;
    if (dt == null) dt = lastT == null ? 1 / 60 : t - lastT;
    lastT = t;
    dt = Math.min(dt, 0.1);
    sim.advance(dt);
    // slush halos: along the fast-ice edges and around every floe (topped up after the sim decays the foam)
    const f = sim.foam, slushK = opts.slush ?? 1;
    for (let c = 0; c < N; c++) if (slushBase[c] * slushK > f[c]) f[c] = slushBase[c] * slushK;
    for (const b of bodies) {
      const R = b.r * 1.35 + 0.02, i0 = Math.max(0, Math.floor((b.x - R + hw) / dx)), i1 = Math.min(nx - 1, Math.floor((b.x + R + hw) / dx));
      const j0 = Math.max(0, Math.floor((b.z - R + hd) / dz)), j1 = Math.min(nz - 1, Math.floor((b.z + R + hd) / dz));
      const amt = (b.kind === 'brash' ? 0.26 : b.kind === 'pancake' ? 0.18 : 0.12) * slushK;
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const x = -hw + (i + 0.5) * dx, z = -hd + (j + 0.5) * dz, d = Math.hypot(x - b.x, z - b.z) - b.r;
        if (d > -0.01 && d < R - b.r) { const v = amt * sm(R - b.r, 0.0, d), c = j * nx + i; if (v > f[c]) f[c] = v; }
      }
    }
    upload();
    // drift at a fixed step
    acc = Math.min(acc + dt, 0.2);
    while (acc >= 1 / 60) { step(t, 1 / 60); acc -= 1 / 60; }
    // ride the water: sim height + swell, rock on the slope, spring back
    for (const b of floes) {
      if (b.static) { const sw = swellAt(-0.2, -0.6, t); for (const it of b.its) it.position = [0, wl + sw[0] * 0.6, 0]; continue; }
      const e = 0.03, sw = swellAt(b.x, b.z, t);
      const h0 = hAt(b.x, b.z) + sw[0];
      const gx = (hAt(b.x + e, b.z) - hAt(b.x - e, b.z)) / (2 * e) + sw[1], gz = (hAt(b.x, b.z + e) - hAt(b.x, b.z - e)) / (2 * e) + sw[2];
      const follow = b.kind === 'berg' ? 0.35 : 1 / (1 + b.r * 6);
      // rotation x tilts +z down (y' = -z·θx… sign chosen so the floe leans with the water surface)
      const tgtX = Math.atan(gz) * follow, tgtZ = -Math.atan(gx) * follow;
      b.tvx += ((tgtX - b.tx) * 30 - b.tvx * 4) * dt; b.tvz += ((tgtZ - b.tz) * 30 - b.tvz * 4) * dt;
      b.tx += b.tvx * dt; b.tz += b.tvz * dt;
      b.bv += (-b.by * 40 - b.bv * 5) * dt; b.by += b.bv * dt;
      const y = wl + h0 * (b.kind === 'berg' ? 0.5 : 0.9) + b.by;
      for (const it of b.its) { it.position = [b.x, y, b.z]; it.rotation = [b.tx, b.ang, b.tz]; }
    }
    // keep a non-live viewport rendering while ripples settle (drift itself only runs while the card renders)
    if (sim.energy > 1e-7 && !engine.viewports.some((v) => v.scene === scene && v.live)) queueMicrotask(() => { if (!disposed) scene.changed(); });
  };
  const prevUpdate = scene.update;
  if (opts.autoUpdate !== false) scene.update = (t, dt) => { if (prevUpdate) prevUpdate(t, dt); update(t, dt); };

  // ── pointer: press = ripple + push nearby floes, drag = wake ──
  const drags = new Map();
  const hitWater = (e, vp) => {
    let r;
    const cr = engine.canvas.getBoundingClientRect();
    if (vp.element) r = vp.element.getBoundingClientRect();
    else { const q = typeof vp.rect === 'function' ? vp.rect() : vp.rect || { x: 0, y: 0, w: cr.width, h: cr.height }; r = { left: cr.left + q.x, top: cr.top + q.y, width: q.w, height: q.h }; }
    if (!r.width || !r.height) return null;
    const x = ((e.clientX - r.left) / r.width) * 2 - 1, y = 1 - ((e.clientY - r.top) / r.height) * 2;
    const aspect = vp.px && vp.px.h ? vp.px.w / vp.px.h : r.width / r.height;
    const m = vp.camera.matrices(aspect).invViewProj;
    const a = E.mat4.transformPoint(m, [x, y, 0]), b = E.mat4.transformPoint(m, [x, y, 1]);
    const dy = b[1] - a[1];
    if (Math.abs(dy) < 1e-6) return null;
    const k = (wl - a[1]) / dy; if (k < 0) return null;
    const px = a[0] + (b[0] - a[0]) * k, pz = a[2] + (b[2] - a[2]) * k;
    const c = sim.cellAt(px, pz);
    if (c < 0 || !wet[c] || iceDist(px, pz) <= 0) return null;   // the fast ice is solid: drag there orbits
    return [px, pz];
  };
  const push = (p, strength) => {
    for (const b of bodies) {
      const ddx = b.x - p[0], ddz = b.z - p[1], d = Math.hypot(ddx, ddz), R = 0.32 + b.r;
      if (d > R) continue;
      const k = strength * (1 - d / R) ** 1.5 / Math.max(0.3, Math.sqrt(b.mass / 0.01));
      const ux = d > 1e-4 ? ddx / d : 1, uz = d > 1e-4 ? ddz / d : 0;
      b.vx += ux * k * 0.12; b.vz += uz * k * 0.12;
      b.tvx += uz * k * 1.6; b.tvz -= ux * k * 1.6;      // lean away from the press
      b.bv -= k * 0.05 * (d < b.r ? 1.5 : 0.6);            // dip
      b.w += (rng.rand() - 0.5) * k * 0.8;
    }
  };
  const onPointer = (e, vp) => {
    if (disposed || !vp) return false;
    const type = e.type;
    if (type === 'pointerdown') {
      const p = hitWater(e, vp); if (!p) return false;
      sim.poke(p[0], p[1], -0.02, 0.045, 0.5);
      push(p, 1);
      drags.set(e.pointerId, { p, t: performance.now() });
      scene.changed(); vp.invalidate?.();
      return true;
    }
    const d = drags.get(e.pointerId);
    if (type === 'pointerup' || type === 'pointercancel' || type === 'lostpointercapture') { drags.delete(e.pointerId); return !!d; }
    if (type !== 'pointermove' || !d) return false;
    const p = hitWater(e, vp), now = performance.now();
    if (!p) { d.p = null; d.t = now; return true; }
    if (d.p) {
      const len = Math.hypot(p[0] - d.p[0], p[1] - d.p[1]), speed = len / Math.max(0.008, (now - d.t) / 1000);
      const amp = -0.005 * Math.max(0.25, Math.min(1, speed / 1.2));
      const cnt = Math.min(24, Math.ceil(len / 0.022));
      for (let k = 1; k <= cnt; k++) { const u = k / cnt; sim.poke(d.p[0] + (p[0] - d.p[0]) * u, d.p[1] + (p[1] - d.p[1]) * u, amp, 0.03, 0.08); }
      push(p, 0.25 * Math.min(1, speed / 1.2));
    }
    d.p = p; d.t = now;
    scene.changed();
    return true;
  };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    for (const it of items) scene.remove(it);
    if (scene.onTransparent === onTransparent) scene.onTransparent = prevTrans || null;
    if (opts.autoUpdate !== false) scene.update = prevUpdate || null;
    simTex.destroy(); ubuf.destroy();
    scene.changed();
  };

  return { update, onPointer, dispose, sim, items, ready, dims: D, floes: bodies,
    // for scenes/glacier-extended.js
    simTex, layout, fast, bedShape, geoPal, pal, mats: { ice: iceMat, keel: keelMat, snow: snowMat, opaque: opaqueIceMat },
    water: { deep, shallow: shal, foam: foamC, absorption: opts.absorption ?? 5.0, refraction: opts.refraction ?? 0.8, caustics: opts.caustics ?? 0.45, swell: swellAmp, dir: sdir },
    swellAt, iceDist };
}

/** Internals for offline checks (no GPU needed). */
export const _glacierInternal = { makeLayout, makeOutline, buildPiece, buildSnow, buildFastIce, buildRidges, plateSpec, pancakeSpec, bergSpec, makeSeabed,
  iceColors, brashCluster, concat, translate, polyArea, polyCentroid, plateAt, RIDGES, LEAD, DELTA };
