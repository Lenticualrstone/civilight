// Civilight 3D prototype — biome preset "트래버틴 테라스" (travertine terraces, after Pamukkale / Huanglong).
// A rounded-square block cut out of a hillside of hot-spring rimstone pools (no plinth, soft contact shadow only):
// a cascade of scalloped, lobate terraces of white and cream calcite. Each pool is dammed by a rounded, lipped rim that
// is levelled exactly at its water line; below every rim a bulbous curtain drops to the next pool, ribbed with small
// dripstone fringes. Pools hold shallow turquoise / milky-blue water (custom shader: screen-space refraction,
// Beer-Lambert absorption over the white bed, milky in-scatter, caustics, Fresnel sky, slow drift toward the rim),
// thin sheets of water spill over the rims and run down the curtains (animated film shader), a little steam rises from
// the upper (hottest) pools, and sparse greenery grows on the soil banks at the edges. Soft bright daylight.
//
//   import { createTravertine, TRAVERTINE_DIMS } from './scenes/travertine.js';
//   const tv = createTravertine(engine, scene, { steam: 1 });
//   // pointer: tv.onPointer(pointerEvent, viewport) -> true only when a pool was hit (ripple)
//   tv.dispose();
//
// createTravertine wires scene.update (chained) unless opts.autoUpdate === false. Water, film and steam are driven
// by the frame time and only move while the viewport renders (make it live for continuous motion).

import * as E from '../engine.js';

const V = E.vec3;

// ───────────────────────────── layout (world units) ─────────────────────────────
export const TRAVERTINE_DIMS = {
  slab: { width: 2.3, depth: 2.3, radius: 0.24 },   // same footprint as the other blocks
  base: 0.012,      // world y of the block bottom
  low: 0.2,         // hillside at the front (lowest pools), above the block bottom
  high: 1.1,        // hillside at the back (spring), taller relief: the landform needs it
  cellA: 0.15,      // pool size along the slope
  cellL: 0.33,      // pool size across the slope
  nx: 480, nz: 480, // terrain grid (≈ 4.8 mm cells)
};

export const TRAVERTINE_PALETTE = {
  calcite: '#F3F0E8',   // fresh white deposit where water flows
  cream: '#ECE5D6',     // older deposit
  stain: '#D3CBBB',     // weathered grey on dry terraces
  algae: '#D8C39C',     // faint tan mats on pool floors
  cut: '#E2D6BE',       // block side (fine horizontal laminations)
  water: '#1FB2C8',     // colour light keeps after 1 unit of water: turquoise
  milk: '#A9E6EC',      // milky calcite in-scatter
  soil: '#8C7A5C', grass: '#7D8E53', grassDry: '#A6A170',
  leaf: '#4F6A3A', leafDry: '#6E7F45', bark: '#5C4A3A', pine: '#355139',
  steam: '#F4F7F8',
  floor: '#0E1620',
};

export const TRAVERTINE_ENV = {
  skyTop: '#0F2C4A', skyHorizon: '#557595', ground: '#0B1520',
  sunDir: V.norm([-0.5, 0.7, 0.52]), sunColor: '#FFF6EA', sunIntensity: 3.1, softbox: 1.3, ambient: 1.6,
  fog: 0.02, fogColor: '#1E3550',
};

// ───────────────────────────── helpers ─────────────────────────────
const cl = (x) => Math.max(0, Math.min(1, x));
const sm = (a, b, x) => { const t = cl((x - a) / (b - a)); return t * t * (3 - 2 * t); };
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
function rawMesh(P, N, U, C, I) {
  const f = (a, T) => (a instanceof T ? a : new T(a));
  const m = { positions: f(P, Float32Array), normals: f(N, Float32Array), uvs: f(U, Float32Array), colors: f(C, Float32Array), indices: f(I, Uint32Array) };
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
const hash2 = (a, b, s) => { let h = (Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263) + Math.imul(s | 0, 2147483647)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967296; };

// ───────────────────────────── shape (pure, testable in node) ─────────────────────────────
/**
 * Pools are cells of an egg-shaped Voronoi diagram in a slope-aligned, anisotropic space: the metric |Δ| - b·Δdownhill
 * lets every cell reach further downhill, so the boundaries are arcs convex downhill (lobate, scalloped rims) with cusps
 * pointing uphill. Each cell gets a water level from the hillside at its centre; its region is a shallow basin at that
 * level, a rounded lip on boundaries toward lower cells, and the bulbous curtain of the higher neighbour on the others.
 */
function makeShape(seed, extended = false) {
  const n = E.makeNoise(seed);
  const D = TRAVERTINE_DIMS;
  const dv = V.norm([0.5, 0, 0.86]), dl = [-dv[2], dv[0]];   // downhill (toward the default camera), across
  const B = 0.5;          // egg bias: how far cells reach downhill
  // extended (scenes/travertine-extended.js): outside the footprint the hillside keeps climbing behind the spring,
  // keeps falling below the bottom pools and rises into soil banks on both sides; every term ramps in from zero a
  // little outside the old border (so the block's own pools, levels included, stay exactly as they are)
  const n3 = extended ? E.makeNoise(seed + 503) : null;
  const { hw: fhw, hd: fhd, r: frr } = { hw: D.slab.width / 2, hd: D.slab.depth / 2, r: D.slab.radius };
  const extW = (u, v) => {
    const x = dv[0] * u + dl[0] * v, z = dv[2] * u + dl[1] * v;
    return sm(0.3, 2.0, rrSdf(x, z, fhw, fhd, frr));
  };
  const hillExt = (u, v) => {
    const W = extW(u, v); if (W <= 0) return 0;
    const up = Math.max(0, -1.45 - u + 0.25 * n3.fbm2(v * 0.6 + 2.1, 0.7, { octaves: 2 }));
    return W * (0.3 * Math.pow(up, 1.3) - 0.16 * Math.pow(Math.max(0, u - 1.3), 1.1) + 0.04 * n3.fbm2(u * 0.9, v * 0.9, { octaves: 3 }));
  };
  const hill = (u, v) => {
    // steep in the middle, gentler at the spring (back) and at the bottom; a broad lobe down the middle
    const t = sm(-1.65, 1.5, u);
    const h = D.low + (D.high - D.low) * (1 - Math.pow(t, 0.85)) + 0.06 * Math.exp(-((v + 0.12) ** 2) / 0.45) * (1 - 0.5 * t);
    return extended ? h + hillExt(u, v) : h;
  };
  const cache = new Map();
  const cell = (ia, il) => {
    const key = ia * 4096 + il;
    let c = cache.get(key);
    if (c) return c;
    const h1 = hash2(ia, il, seed), h2 = hash2(ia, il, seed + 17), h3 = hash2(ia, il, seed + 29), h4 = hash2(ia, il, seed + 41);
    const ca = ia + 0.5 + 0.55 * (h1 - 0.5), cq = il + 0.5 + 0.7 * (h2 - 0.5) + 0.5 * (ia & 1);
    const u = ca * D.cellA, v = cq * D.cellL;
    const x = dv[0] * u + dl[0] * v, z = dv[2] * u + dl[1] * v;
    const fan = fanW(u, v) - Math.abs(v);
    c = { ia, il, ca, cq, x, z, u, v, L: hill(u, v) + 0.004 * (h3 - 0.5), depth: 0.01 + 0.016 * h4, wet: h3 > 0.12 && fan > -0.05, id: 0, h3, h4 };
    cache.set(key, c);
    return c;
  };
  // travertine fan: wider toward the bottom; soil banks outside it
  // (extended: above the spring the deposit narrows to a tongue between soil banks)
  const fanW = (u, v = 0) => 0.78 + 0.22 * sm(-1.5, 1.5, u) + 0.06 * n.simplex2(u * 1.7 + 3, 1.3) - (extended ? 0.52 * extW(u, v) * sm(-1.75, -3.3, u) : 0);
  const sample = (x, z) => {
    // domain warp: wavy rims, no two lobes alike
    const wx = x + 0.04 * n.fbm2(x * 2.6 + 5, z * 2.6, { octaves: 2 }), wz = z + 0.04 * n.fbm2(x * 2.6 - 2, z * 2.6 + 7, { octaves: 2 });
    const u = wx * dv[0] + wz * dv[2], v = wx * dl[0] + wz * dl[1];
    const qa = u / D.cellA, ql = v / D.cellL, ia0 = Math.floor(qa);
    let best = null, bd = 1e9;
    const cand = [];
    for (let ia = ia0 - 2; ia <= ia0 + 1; ia++) {
      const il0 = Math.floor(ql - 0.5 * (ia & 1));
      for (let il = il0 - 1; il <= il0 + 1; il++) {
        const c = cell(ia, il), da = qa - c.ca, dq = ql - c.cq;
        const d = Math.hypot(da, dq) - B * da;
        cand.push([c, d, da, dq]);
        if (d < bd) { bd = d; best = c; }
      }
    }
    const X = best;
    let eMin = 1e9;
    let h = -1e9, film = 0, drop = 0, crest = 0, curtain = 0, fdir = 0;
    const nn = 0.0012 * n.fbm2(x * 40, z * 40, { octaves: 2 });
    // basin floor: rises to the water line toward the rims
    for (const [c, d] of cand) {
      if (c === X) continue;
      const dca = (c.ca - X.ca) * D.cellA, dcq = (c.cq - X.cq) * D.cellL, ql2 = Math.hypot(c.ca - X.ca, c.cq - X.cq);
      const e = (d - bd) * 0.5 * Math.hypot(dca, dcq) / Math.max(ql2, 1e-6);
      eMin = Math.min(eMin, e);
      if (e > 0.06) continue;
      const lip = 0.0018;
      if (c.L < X.L) {
        // our own dam crest toward the lower pool: a rounded lip just above the water, falling inward to the floor
        const rimW = 0.007;
        const cr = X.L + lip - (lip + (X.wet ? X.depth : 0.004)) * sm(0, rimW * 2.2, e) + lip * 0.6 * (1 - sm(0, rimW, e));
        if (cr > h) h = cr;
        if (e < rimW * 1.2 && X.wet) { film = Math.max(film, 1 - e / (rimW * 1.2)); crest = Math.max(crest, 1 - e / rimW); drop = Math.max(drop, X.L - c.L); }
      } else {
        // the higher neighbour's curtain: rounded lip, steep bulbous face, smooth foot
        const top = c.L + lip, dh = top - (X.L - (X.wet ? X.depth : 0.004));
        const cw = 0.006 + 0.28 * Math.max(0, c.L - X.L);
        const t = cl(e / cw);
        const f = t * t * (3 - 2 * t);
        const cu = top - dh * Math.pow(f, 0.85);
        if (cu > h) h = cu;
        if (t < 1 && c.wet) { film = Math.max(film, (1 - t) * (0.6 + 0.4 * c.h4)); curtain = Math.max(curtain, 1 - t); }
      }
    }
    const floor = X.L - (X.wet ? X.depth : 0.004) * Math.pow(sm(0, 0.075, eMin), 0.8) + nn;
    if (floor > h) h = floor;
    // no film under the pool's own water (the water surface draws there)
    if (X.wet && h < X.L + 0.0004) film *= cl((h - X.L + 0.0006) / 0.001);
    // soil banks outside the travertine fan
    const fw = fanW(u, v), av = Math.abs(v);
    let soil = hill(u, v) + 0.035 + 0.05 * sm(fw - 0.05, fw + 0.35, av) - 0.25 * (1 - sm(fw - 0.2, fw + 0.02, av)) + 0.012 * n.fbm2(x * 4 + 9, z * 4, { octaves: 3 });
    if (extended) {
      // valley walls: the soil banks climb on both sides (gullies and spurs)
      const W = extW(u, v);
      if (W > 0) soil += W * (0.42 * Math.pow(Math.max(0, av - fw - 0.2), 1.3) * (1 + 0.35 * n3.fbm2(x * 1.1 - 4, z * 1.1 + 2, { octaves: 3 })) + 0.03 * n3.fbm2(x * 3.1, z * 3.1, { octaves: 3 }) * sm(fw, fw + 0.4, av));
    }
    let isSoil = 0;
    if (soil > h) { h = soil; isSoil = 1; film = 0; crest = 0; curtain = 0; }
    return { y: h, cell: X, film, crest, curtain, drop, soil: isSoil, eMin, wet: X.wet && !isSoil };
  };
  return { n, sample, height: (x, z) => sample(x, z).y, hill, dv, dl, cell, fanW };
}

// ───────────────────────────── geometry ─────────────────────────────
function buildGrid() {
  const { slab, nx, nz } = TRAVERTINE_DIMS;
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

function sampleGrid(shape, G) {
  const N = G.gx.length, Y = new Float32Array(N), CELL = new Int32Array(N), LV = new Float32Array(N), WET = new Uint8Array(N);
  const FILM = new Float32Array(N), CREST = new Float32Array(N), CURT = new Float32Array(N), DROP = new Float32Array(N), SOIL = new Uint8Array(N), EMIN = new Float32Array(N);
  const ids = new Map(), cells = [];
  for (let k = 0; k < N; k++) {
    const q = shape.sample(G.gx[k], G.gz[k]);
    let id = ids.get(q.cell);
    if (id === undefined) { id = cells.length; ids.set(q.cell, id); cells.push(q.cell); q.cell.id = id; }
    Y[k] = q.y; CELL[k] = id; LV[k] = q.cell.L; WET[k] = q.wet ? 1 : 0; FILM[k] = q.film; CREST[k] = q.crest; CURT[k] = q.curtain; DROP[k] = q.drop; SOIL[k] = q.soil; EMIN[k] = q.eMin;
  }
  const { nx, nz, dx } = G, NR = new Float32Array(N * 3);
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
    const k = j * (nx + 1) + i;
    const kl = j * (nx + 1) + Math.max(0, i - 1), kr = j * (nx + 1) + Math.min(nx, i + 1);
    const kd = Math.max(0, j - 1) * (nx + 1) + i, ku = Math.min(nz, j + 1) * (nx + 1) + i;
    const gxv = (Y[kr] - Y[kl]) / Math.max(1e-6, G.gx[kr] - G.gx[kl]), gzv = (Y[ku] - Y[kd]) / Math.max(1e-6, G.gz[ku] - G.gz[kd]);
    const l = Math.hypot(gxv, 1, gzv);
    NR[k * 3] = -gxv / l; NR[k * 3 + 1] = 1 / l; NR[k * 3 + 2] = -gzv / l;
  }
  // horizon AO (short range: rims shade the pool edges, curtains darken at their feet)
  const AO = new Float32Array(N);
  const dirs = [];
  for (let a = 0; a < 8; a++) dirs.push([Math.cos(a * Math.PI / 4 + 0.3), Math.sin(a * Math.PI / 4 + 0.3)]);
  const steps = [1, 2, 4, 7, 11, 17, 26];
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
    AO[k] = 1 - 0.55 * occ / 8;
  }
  // curtains span only a few cells: grid aliasing makes per-vertex AO and normals flicker along them, so blur both
  const blur = (src, comps, passes, mask) => {
    const tmp = new Float32Array(src.length);
    for (let it = 0; it < passes; it++) {
      for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
        const k = j * (nx + 1) + i;
        if (mask && !mask(k)) { for (let c = 0; c < comps; c++) tmp[k * comps + c] = src[k * comps + c]; continue; }
        for (let c = 0; c < comps; c++) {
          let sum = 0, w = 0;
          for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
            const ii = i + a, jj = j + b;
            if (ii < 0 || jj < 0 || ii > nx || jj > nz) continue;
            const ww = (a ? 1 : 2) * (b ? 1 : 2);
            sum += src[(jj * (nx + 1) + ii) * comps + c] * ww; w += ww;
          }
          tmp[k * comps + c] = sum / w;
        }
      }
      src.set(tmp);
    }
  };
  blur(AO, 1, 2);
  blur(NR, 3, 2, (k) => NR[k * 3 + 1] < 0.92);
  for (let k = 0; k < N; k++) { const l = Math.hypot(NR[k * 3], NR[k * 3 + 1], NR[k * 3 + 2]) || 1; NR[k * 3] /= l; NR[k * 3 + 1] /= l; NR[k * 3 + 2] /= l; }
  return { Y, CELL, LV, WET, FILM, CREST, CURT, DROP, SOIL, EMIN, NR, AO, cells };
}

/** Terrain: colour = albedo (white / cream / stained travertine, soil, grass), uv = (activity 0..1, AO). */
function buildTerrain(shape, G, T, pal) {
  const { gx, gz, nx, nz } = G, N = gx.length, n = shape.n;
  const P = new Float32Array(N * 3), U = new Float32Array(N * 2), C = new Float32Array(N * 3);
  const calc = E.color(pal.calcite), cream = E.color(pal.cream), stain = E.color(pal.stain), algae = E.color(pal.algae);
  const soil = E.color(pal.soil), grass = E.color(pal.grass), dry = E.color(pal.grassDry);
  for (let k = 0; k < N; k++) {
    const x = gx[k], z = gz[k], y = T.Y[k], ny = T.NR[k * 3 + 1];
    P[k * 3] = x; P[k * 3 + 1] = y; P[k * 3 + 2] = z;
    const n1 = n.fbm2(x * 5 + 2, z * 5, { octaves: 3 }), n2 = n.value2(x * 37, z * 37);
    const c = T.cells[T.CELL[k]];
    let col, act;
    if (T.SOIL[k]) {
      col = mix3(soil, mix3(grass, dry, cl(0.5 + n1)), sm(0.8, 0.92, ny) * cl(0.6 + n1 * 1.5));
      act = 0;
    } else {
      // active (wet) terraces are fresh white; dry ones cream with grey-ochre stains; tan mats on deeper pool floors
      const wetC = c.wet;
      const under = wetC ? cl((c.L - y) / 0.012) : 0;
      col = wetC ? mix3(calc, cream, 0.25 + 0.25 * n1) : mix3(cream, stain, cl(0.45 + n1 * 1.2));
      col = mix3(col, algae, under * cl(0.35 + 0.5 * n1) * 0.6);
      col = mix3(col, calc, T.FILM[k] * 0.7);
      // a soft grey line where the soil meets the deposit
      act = wetC ? Math.max(T.FILM[k], under) : 0;
    }
    const g = 1 + 0.04 * n2;
    U[k * 2] = act; U[k * 2 + 1] = T.AO[k];
    C[k * 3] = col[0] * g; C[k * 3 + 1] = col[1] * g; C[k * 3 + 2] = col[2] * g;
  }
  const I = new Uint32Array(nx * nz * 6), Y = T.Y;
  let t = 0;
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 2, d = a + nx + 1;
    if (Math.abs(Y[b] - Y[d]) < Math.abs(Y[a] - Y[c])) { I[t++] = a; I[t++] = b; I[t++] = d; I[t++] = b; I[t++] = c; I[t++] = d; }
    else { I[t++] = a; I[t++] = b; I[t++] = c; I[t++] = a; I[t++] = c; I[t++] = d; }
  }
  orient(P, I, () => [0, 1, 0]);
  return rawMesh(P, new Float32Array(T.NR), U, C, I);
}

/** Side cut: fine horizontal laminations of travertine (flagged uv.y ≥ 2 for the shader) + bottom cap. */
function buildSkirt(G, T, pal, n) {
  const { gx, gz, ring, hw, hd, r } = G, cut = E.color(pal.cut), soil = E.color(pal.soil);
  const SP = [], SN = [], SU = [], SC = [], SI = [];
  const R = ring.length, ROWS = 3;
  for (let k = 0; k < R; k++) {
    const q = ring[k], x = gx[q], z = gz[q], nn = rrNormal(x, z, hw, hd, r), top = T.Y[q];
    for (let j = 0; j <= ROWS; j++) {
      const y = top * (1 - j / ROWS);
      SP.push(x, y, z); SN.push(...nn); SU.push(T.SOIL[q] ? 1 : 0, 2.95);
      const c = T.SOIL[q] ? mix3(cut, soil, 0.6) : cut;
      SC.push(...c);
    }
  }
  const RS = ROWS + 1;
  for (let k = 0; k < R; k++) { const a = k * RS, b = ((k + 1) % R) * RS; for (let j = 0; j < ROWS; j++) SI.push(a + j, a + j + 1, b + j + 1, a + j, b + j + 1, b + j); }
  orient(SP, SI, (a, b, c) => [SN[a * 3] + SN[b * 3] + SN[c * 3], 0, SN[a * 3 + 2] + SN[b * 3 + 2] + SN[c * 3 + 2]]);
  const capStart = SP.length / 3, capI = [], capC = cut.map((v) => v * 0.5);
  SP.push(0, 0, 0); SN.push(0, -1, 0); SU.push(0, 2.5); SC.push(...capC);
  for (let k = 0; k < R; k++) { const q = ring[k]; SP.push(gx[q], 0, gz[q]); SN.push(0, -1, 0); SU.push(0, 2.5); SC.push(...capC); }
  for (let k = 0; k < R; k++) capI.push(capStart, capStart + 1 + k, capStart + 1 + ((k + 1) % R));
  orient(SP, capI, () => [0, -1, 0]);
  SI.push(...capI);
  return rawMesh(SP, SN, SU, SC, SI);
}

function buildProxy(meshes) {
  const m = concatMeshes(meshes), P = m.positions, Nn = m.normals;
  for (let k = 0; k < P.length; k++) P[k] -= Nn[k] * 0.002;
  m.bounds = E.computeBounds(P);
  return m;
}

/**
 * Pool water: every vertex of a wet pool sits at that pool's level; only triangles inside one pool are kept.
 * colour = (1 top / wall flag, pool id / 4096, 0). Walls where a pool is cut by the block side.
 */
function buildPools(G, T) {
  const { gx, gz, nx, nz, ring, hw, hd, r } = G;
  const P = [], Nn = [], U = [], C = [], I = [];
  const map = new Int32Array(gx.length).fill(-1);
  const vert = (k) => {
    if (map[k] >= 0) return map[k];
    const id = P.length / 3; map[k] = id;
    P.push(gx[k], T.LV[k], gz[k]); Nn.push(0, 1, 0); U.push(T.LV[k], 0); C.push(1, 0, T.CELL[k] / 4096);
    return id;
  };
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 2, d = a + nx + 1;
    const id = T.CELL[a];
    if (!T.WET[a] || !T.WET[b] || !T.WET[c] || !T.WET[d] || T.CELL[b] !== id || T.CELL[c] !== id || T.CELL[d] !== id) continue;
    const L = T.LV[a];
    if (T.Y[a] > L + 0.0005 && T.Y[b] > L + 0.0005 && T.Y[c] > L + 0.0005 && T.Y[d] > L + 0.0005) continue;
    I.push(vert(a), vert(b), vert(c), vert(a), vert(c), vert(d));
  }
  orient(P, I, () => [0, 1, 0]);
  // side walls where the block cut runs through a pool
  const R = ring.length;
  const wi = [];
  for (let k = 0; k < R; k++) {
    const qa = ring[k], qb = ring[(k + 1) % R];
    if (!T.WET[qa] || !T.WET[qb] || T.CELL[qa] !== T.CELL[qb]) continue;
    const L = T.LV[qa];
    if (T.Y[qa] >= L && T.Y[qb] >= L) continue;
    const s = P.length / 3;
    for (const q of [qa, qb]) {
      const nn = rrNormal(gx[q], gz[q], hw, hd, r);
      P.push(gx[q], L, gz[q], gx[q], Math.min(L, T.Y[q]), gz[q]); Nn.push(...nn, ...nn); U.push(L, 0, L, 0); C.push(1, 1, T.CELL[q] / 4096, 1, 1, T.CELL[q] / 4096);
    }
    wi.push(s, s + 1, s + 3, s, s + 3, s + 2);
  }
  orient(P, wi, (a) => [Nn[a * 3], 0, Nn[a * 3 + 2]]);
  I.push(...wi);
  return rawMesh(P, Nn, U, C, I);
}

/** Overflow film: the curtains and lips below / around wet pools, lifted 1 mm. colour = (film weight, 0, 0). */
function buildFilm(G, T) {
  const { gx, gz, nx, nz } = G;
  const P = [], Nn = [], U = [], C = [], I = [];
  const map = new Int32Array(gx.length).fill(-1);
  const vert = (k) => {
    if (map[k] >= 0) return map[k];
    const id = P.length / 3; map[k] = id;
    const nn = [T.NR[k * 3], T.NR[k * 3 + 1], T.NR[k * 3 + 2]];
    P.push(gx[k] + nn[0] * 0.0011, T.Y[k] + nn[1] * 0.0011, gz[k] + nn[2] * 0.0011); Nn.push(...nn); U.push(T.CURT[k], T.CREST[k]); C.push(T.FILM[k], 0, 0);
    return id;
  };
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 2, d = a + nx + 1;
    if (T.FILM[a] + T.FILM[b] + T.FILM[c] + T.FILM[d] < 0.02) continue;
    I.push(vert(a), vert(b), vert(c), vert(a), vert(c), vert(d));
  }
  orient(P, I, (a) => [Nn[a * 3], Nn[a * 3 + 1], Nn[a * 3 + 2]]);
  return rawMesh(P, Nn, U, C, I);
}

/** Dripstone fringe: small calcite icicles hanging from the lips of the taller curtains. */
function buildDrips(shape, G, T, pal, seed) {
  const rng = E.makeNoise(seed + 5), rand = rng.rand, parts = [];
  const { gx, gz, nx, nz, hw, hd, r } = G;
  const proto = [];
  for (let v = 0; v < 4; v++) proto.push(E.lathe([[0, 0], [0.9, -0.02], [0.75, -0.25], [0.45, -0.6], [0.2, -0.85], [0.05, -1.0], [0, -1.02]], { segments: 7 }));
  const calc = E.color(pal.calcite), cream = E.color(pal.cream);
  let count = 0;
  const taken = new Set();
  for (let j = 1; j < nz; j++) for (let i = 1; i < nx; i++) {
    const k = j * (nx + 1) + i;
    if (T.CREST[k] < 0.5 || T.DROP[k] < 0.022 || T.SOIL[k]) continue;
    if (rand() > 0.5) continue;
    const key = Math.floor(i / 2) * 1000 + Math.floor(j / 2);
    if (taken.has(key)) continue;
    taken.add(key);
    const x = gx[k], z = gz[k];
    if (rrSdf(x, z, hw, hd, r) > -0.01) continue;
    // outward = downhill across the lip
    const nn = [T.NR[k * 3], T.NR[k * 3 + 1], T.NR[k * 3 + 2]];
    let ox = nn[0], oz = nn[2];
    const ol = Math.hypot(ox, oz);
    if (ol < 0.05) { ox = shape.dv[0]; oz = shape.dv[2]; } else { ox /= ol; oz /= ol; }
    const drop = T.DROP[k], len = Math.min(0.035, drop * (0.25 + 0.45 * rand())), rad = 0.0014 + 0.0016 * rand();
    const top = T.LV[k] - 0.0006;
    const px = x + ox * (0.004 + 0.004 * rand()), pz = z + oz * (0.004 + 0.004 * rand());
    const col = mix3(calc, cream, rand() * 0.5);
    const m = E.transformMesh(proto[count % 4], E.mat4.trs([px, top, pz], [0.12 * (rand() - 0.5), rand() * 6.28, 0.12 * (rand() - 0.5)], [rad, len, rad]));
    E.paintMesh(m, col);
    m.uvs.fill(0); for (let q = 1; q < m.uvs.length; q += 2) m.uvs[q] = 0.95;
    parts.push(m);
    count++;
  }
  return { mesh: concatMeshes(parts), count };
}

/** Greenery on the soil banks: small broadleaf trees, a few slim cypress-like conifers, shrubs and grass tufts. */
function buildGreen(shape, G, T, pal, seed) {
  const rng = E.makeNoise(seed + 23), rand = rng.rand, parts = [], picks = [];
  const { hw, hd, r, nx, dx, dz } = G;
  const at = (x, z) => {
    const i = Math.round((x + hw) / dx), j = Math.round((z + hd) / dz);
    if (i < 0 || j < 0 || i > nx || j > G.nz) return null;
    const k = j * (nx + 1) + i;
    return { k, y: T.Y[k], ny: T.NR[k * 3 + 1], soil: T.SOIL[k] };
  };
  const leaf = E.color(pal.leaf), leafDry = E.color(pal.leafDry), pine = E.color(pal.pine);
  let trees = 0, shrubs = 0;
  for (let tries = 0; tries < 20000 && (trees < 30 || shrubs < 260); tries++) {
    const x = (rand() * 2 - 1) * hw, z = (rand() * 2 - 1) * hd;
    if (rrSdf(x, z, hw, hd, r) > -0.03) continue;
    const p = at(x, z);
    if (!p || !p.soil || p.ny < 0.75) continue;
    // keep a little gap from the deposit edge
    const q1 = at(x + 0.03, z), q2 = at(x - 0.03, z), q3 = at(x, z + 0.03), q4 = at(x, z - 0.03);
    const edge = [q1, q2, q3, q4].some((q) => q && !q.soil);
    if (trees < 30 && !edge && rand() < 0.3) {
      if (picks.some((q) => Math.hypot(q[0] - x, q[1] - z) < 0.07)) continue;
      picks.push([x, z]); trees++;
      const h = 0.05 + 0.06 * rand(), yaw = rand() * 6.28;
      const M = E.mat4.trs([x, p.y - 0.002, z], [0, yaw, 0], [1, 1, 1]);
      if (rand() < 0.35) {
        // slim cypress / juniper column
        const prof = [[0, 0], [0.006, 0], [0.006, 0.08], [0.16, 0.12], [0.2, 0.35], [0.17, 0.6], [0.1, 0.85], [0, 1.0]];
        const m = E.lathe(prof.map(([pr, py]) => [pr * h * 0.9, py * h * 1.5]), { segments: 9 });
        const P2 = m.positions;
        for (let k = 0; k < P2.length; k += 3) { const f = 1 + 0.18 * rng.simplex3(P2[k] * 90, P2[k + 1] * 60, P2[k + 2] * 90); P2[k] *= f; P2[k + 2] *= f; }
        E.computeNormals(m);
        E.paintMesh(m, (pp, nn) => (pp[1] < h * 0.1 ? E.color(pal.bark) : pine.map((v) => v * (0.75 + 0.4 * cl(nn[1] * 0.5 + 0.5)))));
        parts.push(E.transformMesh(m, M));
      } else {
        // broadleaf: short trunk, lumpy crown of a few blobs
        const trunk = E.loft([[0, -0.004, 0], [0.002, h * 0.35, 0], [0.004, h * 0.55, 0.002]], { radius: (u) => 0.003 * (1 - 0.5 * u), radialSegments: 5, segments: 6, caps: false });
        E.paintMesh(trunk, pal.bark);
        parts.push(E.transformMesh(trunk, M));
        const tone = mix3(leaf, leafDry, rand() * 0.6).map((v) => v * (0.85 + 0.3 * rand()));
        const nb = 3 + Math.floor(rand() * 3);
        for (let b = 0; b < nb; b++) {
          const br = h * (0.24 + 0.12 * rand()), a = rand() * 6.28;
          const blob = E.icosphere({ radius: br, detail: 1, displace: (v) => 0.3 * rng.simplex3(v[0] * 2.5 + b * 3 + trees, v[1] * 2.5, v[2] * 2.5) });
          E.paintMesh(blob, (pp, nn) => tone.map((v) => v * (0.62 + 0.5 * cl(nn[1] * 0.5 + 0.5))));
          parts.push(E.transformMesh(blob, E.mat4.multiply(M, E.mat4.trs([Math.cos(a) * h * 0.2, h * (0.55 + 0.3 * rand()), Math.sin(a) * h * 0.2], [0, rand() * 6, 0], [1.1, 0.85, 1]))));
        }
      }
      continue;
    }
    if (shrubs < 260) {
      shrubs++;
      const rad = 0.005 + 0.007 * rand();
      const tone = mix3(E.color(pal.grass), leaf, rand()).map((v) => v * (0.8 + 0.3 * rand()));
      const lobes = 2 + Math.floor(rand() * 2);
      for (let b = 0; b < lobes; b++) {
        const a = rand() * 6.28, off = b ? rad * 0.7 : 0;
        const m = E.icosphere({ radius: rad * (b ? 0.75 : 1), detail: 1, displace: (v) => 0.3 * rng.simplex3(v[0] * 3 + shrubs + b * 5, v[1] * 3, v[2] * 3) });
        E.paintMesh(m, (pp, nn) => tone.map((v) => v * (0.6 + 0.5 * cl(nn[1] * 0.5 + 0.5))));
        parts.push(E.transformMesh(m, E.mat4.trs([x + Math.cos(a) * off, p.y + rad * 0.25, z + Math.sin(a) * off], [0, rand() * 6.28, 0], [1.15, 0.75, 1.05])));
      }
    }
  }
  return { mesh: concatMeshes(parts), trees, shrubs };
}

// ───────────────────────────── shaders ─────────────────────────────
const COMMON_WGSL = /* wgsl */`
fn tvHash(c: vec2i) -> f32 {
  var h: u32 = bitcast<u32>(c.x) * 1664525u + bitcast<u32>(c.y) * 1013904223u + 12345u;
  h = h ^ (h >> 16u); h = h * 2246822519u; h = h ^ (h >> 13u); h = h * 3266489917u; h = h ^ (h >> 16u);
  return f32(h) * (1.0 / 4294967296.0);
}
fn tvNoise(p: vec2f) -> f32 {
  let i = vec2i(floor(p));
  let f = fract(p);
  let u = f * f * (vec2f(3.0) - 2.0 * f);
  return mix(mix(tvHash(i), tvHash(i + vec2i(1, 0)), u.x), mix(tvHash(i + vec2i(0, 1)), tvHash(i + vec2i(1, 1)), u.x), u.y);
}
fn tvFbm(p: vec2f) -> f32 { return tvNoise(p) * 0.55 + tvNoise(p * 2.07 + vec2f(5.2, 1.3)) * 0.3 + tvNoise(p * 4.3 + vec2f(1.7, 9.2)) * 0.15; }
// true when any channel is NaN or infinite (exponent bits all set)
fn tvBad(c: vec3f) -> bool {
  let b = bitcast<vec3u>(c) & vec3u(0x7f800000u);
  return any(b == vec3u(0x7f800000u));
}
fn tvHash22(p: vec2f) -> vec2f {
  let q = vec2f(dot(p, vec2f(127.1, 311.7)), dot(p, vec2f(269.5, 183.3)));
  return fract(sin(q) * 43758.5453);
}
// Voronoi F2 - F1 (thin network) with optional motion
fn tvCell(p: vec2f, t: f32) -> f32 {
  let ip = floor(p);
  let fp = fract(p);
  var d1 = 8.0;
  var d2 = 8.0;
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) {
      let g = vec2f(f32(i), f32(j));
      let hh = tvHash22(ip + g);
      let o = vec2f(0.5) + 0.42 * sin(vec2f(t) * (vec2f(0.6) + 0.5 * hh.yx) + 6.2831853 * hh);
      let d = length(g + o - fp);
      if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) { d2 = d; }
    }
  }
  return d2 - d1;
}
`;

const ROCK_WGSL = /* wgsl */`
struct TravU {
  dims: vec4f,   // half width, half depth, corner radius, block bottom y
  misc: vec4f,   // bump strength, micro-gour strength, wet gloss, 0
};
@group(1) @binding(0) var<uniform> TU: TravU;
struct ROut {
  @builtin(position) pos: vec4f,
  @location(0) wp: vec3f,
  @location(1) nrm: vec3f,
  @location(2) uv: vec2f,
  @location(3) alb: vec3f,
};
@vertex fn vs_trav(@location(0) p: vec3f, @location(1) n: vec3f, @location(2) uv: vec2f, @location(3) col: vec3f) -> ROut {
  var o: ROut;
  let w = p + vec3f(0.0, TU.dims.w, 0.0);
  o.wp = w; o.nrm = n; o.uv = uv; o.alb = col;
  o.pos = F.viewProj * vec4f(w, 1.0);
  return o;
}
@fragment fn fs_trav(v: ROut) -> @location(0) vec4f {
  let p = v.wp;
  let ng = normalize(v.nrm);
  let isCut = v.uv.y >= 1.99;
  let ao = select(v.uv.y, v.uv.y - 2.0, isCut);
  let act = select(v.uv.x, 0.0, isCut);
  let soilCut = select(0.0, v.uv.x, isCut);
  let fwp = max(length(fwidth(p)), 1e-6);
  let steep = 1.0 - smoothstep(0.35, 0.8, ng.y);
  let fn2 = ng.xz + vec2f(1e-4, 0.0);
  let u = dot(p.xz, normalize(vec2f(-fn2.y, fn2.x)));

  // micro-gours: a fine network of tiny rimstone dams on gentle surfaces (Voronoi edges as little ridges)
  let ce = tvCell(p.xz * 70.0, 0.0);
  let gour = (1.0 - smoothstep(0.0, 0.14, ce)) * (1.0 - steep) * sat(1.0 - fwp * 70.0 * 1.4);
  // curtains: horizontal micro-terracettes and vertical drapery ribs
  let terrPh = p.y / 0.008 + tvNoise(vec2f(u * 30.0, 0.0)) * 1.5;
  let terrB = (0.5 + 0.5 * sin(terrPh * 6.2831853)) * sat(1.0 - fwp / 0.008 * 2.2);
  let rib = smoothstep(0.55, 0.9, tvNoise(vec2f(u * 150.0, p.y * 5.0))) * sat(1.0 - fwp * 150.0 * 1.2);
  // cauliflower knobs everywhere (popcorn calcite)
  let knob = (tvFbm(p.xz * 90.0 + vec2f(p.y * 60.0)) - 0.5) * sat(1.0 - fwp * 90.0 * 1.4);
  var bmp = (gour * 0.0007 * TU.misc.y + (terrB * 0.0005 + rib * 0.00016) * steep + knob * 0.00035) * TU.misc.x;
  // cut face: fine horizontal laminations only
  let lam = sin(p.y * 900.0 + tvNoise(vec2f(u * 8.0, p.y * 30.0)) * 3.0);
  if (isCut) { bmp = lam * 0.00025 * sat(1.0 - fwp * 900.0 / 6.28 * 0.8); }
  let dpx = dpdx(p);
  let dpy = dpdy(p);
  let dbx = dpdx(bmp);
  let dby = dpdy(bmp);
  let r1 = cross(dpy, ng);
  let r2 = cross(ng, dpx);
  let det = dot(dpx, r1);
  var N = ng;
  if (abs(det) > 1e-14) { N = normalize(abs(det) * ng - sign(det) * (dbx * r1 + dby * r2)); }

  var base = v.alb * (0.96 + 0.08 * (tvFbm(p.xz * 30.0) - 0.5));
  base *= 1.0 - gour * 0.05;
  if (isCut) {
    // laminated cut: alternating creamy and slightly darker laminae, a grey-brown soil band at the top where soil was cut
    let lamAA = sat(1.0 - fwp * 900.0 / 6.28 * 1.2);
    base *= 0.95 + 0.05 * lam * lamAA + 0.08 * (tvNoise(vec2f(u * 3.0, p.y * 70.0)) - 0.5);
  }
  base *= mix(0.6, 1.0, ao);
  let Vd = normalize(F.camPos.xyz - p);
  let sh = shadowAt(p, ng, v.pos.xy);
  var sf: Surf;
  sf.base = base; sf.rough = mix(0.78, 0.32, act * TU.misc.z); sf.metal = 0.0; sf.cc = 0.0; sf.ccr = 0.2; sf.spec = mix(0.5, 0.9, act);
  var c = shadeLit(p, N, Vd, sf, sh);
  // calcite is translucent: a little light bleeds into shadowed faces
  let nlw = dot(N, normalize(F.sunDir.xyz));
  c += base * F.sunColor.rgb * (0.03 * (1.0 - sh) + 0.05 * sat(0.6 - abs(nlw - 0.1))) * (1.0 - soilCut);
  if (tvBad(c)) { c = base * irradiance(ng); }
  return vec4f(fogMix(min(c, vec3f(64.0)), p), 1.0);
}
`;

const POOL_WGSL = /* wgsl */`
struct PoolU {
  deep: vec4f,     // colour kept after 1 unit of water (linear), absorption scale
  milk: vec4f,     // milky in-scatter colour (linear), refraction strength
  flow: vec4f,     // drift dir x, z, speed, ripple strength
  dims: vec4f,     // half width, half depth, block bottom y, caustic strength
  rip: array<vec4f, 8>,   // tap ripples: x, z, start time, pool level (block-local)
};
@group(1) @binding(0) var<uniform> PU: PoolU;
fn plH(q: vec2f) -> f32 { return tvNoise(q) * 0.65 + tvNoise(q * 2.3 + vec2f(4.7, 1.3)) * 0.35; }
fn plGrad(q: vec2f) -> vec2f {
  let e = 0.08;
  return vec2f(plH(q + vec2f(e, 0.0)) - plH(q - vec2f(e, 0.0)), plH(q + vec2f(0.0, e)) - plH(q - vec2f(0.0, e))) / (2.0 * e);
}
struct POut {
  @builtin(position) pos: vec4f,
  @location(0) wp: vec3f,
  @location(1) nrm: vec3f,
  @location(2) @interpolate(flat) lv: f32,
  @location(3) flags: vec2f,
};
@vertex fn vs_pool(@location(0) p: vec3f, @location(1) n: vec3f, @location(2) uv: vec2f, @location(3) col: vec3f) -> POut {
  var o: POut;
  let w = p + vec3f(0.0, PU.dims.z, 0.0);
  o.wp = w; o.nrm = n; o.lv = uv.x; o.flags = col.xy;
  o.pos = F.viewProj * vec4f(w, 1.0);
  return o;
}
@fragment fn fs_pool(v: POut) -> @location(0) vec4f {
  let t = F.camPos.w;
  let fc = v.pos.xy;
  let uv = fc * F.viewport.zw;
  let aspect = F.viewport.x * F.viewport.w;
  let vpMax = F.viewport.xy - vec2f(1.0);
  let isWall = v.flags.y > 0.5;

  // slow drift toward the rims + a breath of wind, both very gentle (shallow, nearly still pools)
  let fd = PU.flow.xy;
  let q = v.wp.xz - fd * t * PU.flow.z;
  var g = (plGrad(q * 45.0) * 45.0 * 0.00024 + plGrad(q * 110.0 + vec2f(t * 0.3, -t * 0.2)) * 110.0 * 0.000035) * PU.flow.w;
  // tap ripples: rings in the pool they were made in
  for (var i = 0; i < 8; i++) {
    let R = PU.rip[i];
    let age = t - R.z;
    if (age < 0.0 || age > 3.5 || abs(R.w - v.lv) > 0.0005) { continue; }
    let d = v.wp.xz - R.xy;
    let r = length(d);
    let front = age * 0.14;
    let xr = (r - front) / (0.015 + age * 0.025);
    let env = exp(-xr * xr) * exp(-age * 1.1);
    g += normalize(d + vec2f(1e-5)) * cos((r - front) * 140.0) * env * 0.5;
    // a second, slower ring
    let f2 = age * 0.09;
    let x2 = (r - f2) / (0.01 + age * 0.02);
    g += normalize(d + vec2f(1e-5)) * cos((r - f2) * 180.0) * exp(-x2 * x2) * exp(-age * 1.4) * 0.25;
  }
  var N = vec3f(0.0, 1.0, 0.0);
  if (isWall) { N = normalize(v.nrm); } else { N = normalize(vec3f(-g.x, 1.0, -g.y)); }
  let Vd = normalize(F.camPos.xyz - v.wp);
  let nv = clamp(dot(N, Vd), 1e-3, 1.0);

  let surfD = linDepth(v.pos.z);
  let d0 = opaqueDepthAt(fc);
  let thick0 = max(linDepth(d0) - surfD, 0.0);
  let Nv = (F.view * vec4f(N, 0.0)).xyz;
  var ruv = uv + vec2f(-Nv.x / aspect, Nv.y) * PU.milk.w * 0.04 * sat(thick0 * 30.0);
  var dr = opaqueDepthAt(clamp(ruv * F.viewport.xy, vec2f(0.0), vpMax));
  if (linDepth(dr) < surfD) { ruv = uv; dr = d0; }
  var hp = F.invViewProj * vec4f(vec2f(ruv.x * 2.0 - 1.0, 1.0 - ruv.y * 2.0), dr, 1.0);
  var fp = hp.xyz / hp.w;
  if (any(abs(fp.xz) > PU.dims.xy + vec2f(0.01)) || fp.y < PU.dims.z - 0.005) {
    ruv = uv; dr = d0;
    hp = F.invViewProj * vec4f(vec2f(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0), d0, 1.0);
    fp = hp.xyz / hp.w;
  }
  var bg = sampleOpaque(ruv);
  // caustics dancing on the white bed
  let dv = v.wp.y - fp.y;
  if (dv > 0.0 && !isWall) {
    let L0 = normalize(F.sunDir.xyz);
    let cp = fp.xz + L0.xz * dv * 0.6 + g * dv * 4.0;
    let a1 = tvCell(cp * 38.0, t * 0.9);
    let a2 = tvCell(cp * 52.0 + vec2f(3.1, 1.7), t * 1.2);
    let ca = (exp(-a1 * 9.0) * 0.6 + exp(-a2 * 11.0) * 0.4) * smoothstep(0.0, 0.006, dv) * exp(-dv * 25.0);
    bg *= 1.0 + ca * PU.dims.w * shadowAt(fp, vec3f(0.0, 1.0, 0.0), fc);
  }
  // Beer-Lambert absorption: a few mm of water over white calcite turns vivid turquoise, deeper parts bluer
  let pathL = min(distance(v.wp, fp), 0.4);
  let sigma = -log(max(PU.deep.rgb, vec3f(0.002))) * PU.deep.w;
  let T = exp(-sigma * pathL);
  let L = normalize(F.sunDir.xyz);
  let sh = shadowAt(v.wp, vec3f(0.0, 1.0, 0.0), fc);
  // milky in-scatter (suspended calcite): soft sky-lit glow that grows with depth
  let milk = PU.milk.rgb * (irradiance(vec3f(0.0, 1.0, 0.0)) * 0.42 + F.sunColor.rgb * 0.075 * mix(0.35, 1.0, sh));
  let body = bg * T + milk * (vec3f(1.0) - T) * 0.85;

  let f0 = 0.02;
  let fr = f0 + (1.0 - f0) * pow(sat(1.0 - nv), 5.0);
  let Rr = reflect(-Vd, N);
  let refl = envColor(Rr, 0.04, 1.0) * F.ambient.w;
  let H = normalize(L + Vd);
  let nl = sat(dot(N, L));
  let nh = sat(dot(N, H));
  let vh = sat(dot(Vd, H));
  let a = 0.06 * 0.06;
  let spec = min(D_GGX(nh, a) * V_Smith(nv, nl, a) * (f0 + (1.0 - f0) * pow(1.0 - vh, 5.0)) * F.sunColor.rgb * nl * sh, vec3f(30.0));
  var c = body * (1.0 - fr) + refl * fr + spec;
  if (!isWall) {
    // soft contact with the rims: the water thins to nothing
    c = mix(sampleOpaque(uv), c, smoothstep(0.0, 0.0012, thick0));
  }
  if (tvBad(c)) { c = sampleOpaque(uv); }
  return vec4f(fogMix(min(c, vec3f(64.0)), v.wp), 1.0);
}
`;

const FILM_WGSL = /* wgsl */`
struct FilmU {
  tint: vec4f,   // thin-water tint (linear), strength
  misc: vec4f,   // flow speed, streak strength, block bottom y, 0
};
@group(1) @binding(0) var<uniform> FU: FilmU;
struct FOut {
  @builtin(position) pos: vec4f,
  @location(0) wp: vec3f,
  @location(1) nrm: vec3f,
  @location(2) cc: vec2f,    // curtain weight, crest weight
  @location(3) w: f32,
};
@vertex fn vs_film(@location(0) p: vec3f, @location(1) n: vec3f, @location(2) uv: vec2f, @location(3) col: vec3f) -> FOut {
  var o: FOut;
  let w = p + vec3f(0.0, FU.misc.z, 0.0);
  o.wp = w; o.nrm = n; o.cc = uv; o.w = col.x;
  o.pos = F.viewProj * vec4f(w, 1.0);
  return o;
}
@fragment fn fs_film(v: FOut) -> @location(0) vec4f {
  let t = F.camPos.w;
  let n0 = normalize(v.nrm);
  // flow runs straight down the surface
  var down = vec3f(0.0, -1.0, 0.0) - n0 * (-n0.y);
  let dl = length(down);
  down = select(vec3f(0.0, -1.0, 0.0), down / max(dl, 1e-5), dl > 1e-3);
  let across = normalize(cross(n0, down) + vec3f(1e-5, 0.0, 0.0));
  let a = dot(v.wp, across);
  let d = dot(v.wp, down);
  let sp = FU.misc.x;
  // two-phase advected streaks: thin sheets with faster threads, rippled across the flow
  let tp = t / 0.9;
  let ph0 = fract(tp);
  let ph1 = fract(tp + 0.5);
  let w0 = 1.0 - abs(2.0 * ph0 - 1.0);
  let s0 = tvNoise(vec2f(a * 260.0 + floor(tp) * 7.3, (d - sp * ph0 * 0.9) * 26.0));
  let s1 = tvNoise(vec2f(a * 260.0 + floor(tp + 0.5) * 3.9 + 0.5, (d - sp * ph1 * 0.9) * 26.0 + 0.37));
  let streak = s0 * w0 + s1 * (1.0 - w0);
  let fine = tvNoise(vec2f(a * 700.0, (d - sp * t * 1.3) * 60.0));
  let fwp = max(length(fwidth(v.wp)), 1e-6);
  let aaS = sat(1.0 - fwp * 260.0 * 0.5);
  // ripple normal: small bumps travelling down
  let gA = (tvNoise(vec2f(a * 400.0, (d - sp * t) * 90.0)) - 0.5) * 0.35 * aaS;
  let gD = (streak - 0.5) * 0.5 * aaS;
  let N = normalize(n0 + across * gA + down * gD);
  let Vd = normalize(F.camPos.xyz - v.wp);
  let nv = clamp(dot(N, Vd), 1e-3, 1.0);
  let L = normalize(F.sunDir.xyz);
  let sh = shadowAt(v.wp, n0, v.pos.xy);
  let f0 = 0.02;
  let fr = f0 + (1.0 - f0) * pow(sat(1.0 - nv), 5.0);
  let R = reflect(-Vd, N);
  let refl = envColor(R, 0.08, 1.0) * F.ambient.w;
  let H = normalize(L + Vd);
  let nl = sat(dot(N, L));
  let nh = sat(dot(N, H));
  let vh = sat(dot(Vd, H));
  let ar = 0.1 * 0.1;
  let spec = min(D_GGX(nh, ar) * V_Smith(nv, nl, ar) * (f0 + (1.0 - f0) * pow(1.0 - vh, 5.0)) * F.sunColor.rgb * nl * sh, vec3f(20.0));
  // a thin sheet over the white curtain: the deposit seen through it turns faintly blue and a touch darker (wet),
  // with sky reflection, sun glints and aerated white threads running down
  let wgt = sat(v.w * 1.4);
  let thread = smoothstep(0.55, 0.85, streak * 0.7 + fine * 0.45) * max(v.cc.x, v.cc.y * 0.5) * mix(0.4, 1.0, aaS);
  let lit = irradiance(n0) * 0.8 + F.sunColor.rgb * sat(dot(n0, L)) * sh * 0.25;
  let bgc = sampleOpaque(v.pos.xy * F.viewport.zw);
  let tintMul = mix(vec3f(1.0), FU.tint.rgb, FU.tint.w * (0.3 + 0.35 * streak));
  var col = bgc * tintMul * (0.93 + 0.07 * streak) + refl * fr + spec;
  col += vec3f(0.95, 0.98, 1.0) * lit * thread * 0.25 * FU.misc.y;
  let sceneD = linDepth(opaqueDepthAt(v.pos.xy));
  let fade = sat((sceneD - linDepth(v.pos.z) + 0.004) / 0.004) * wgt;
  let alpha = fade;
  if (tvBad(col) || alpha != alpha) { discard; }
  return vec4f(fogMix(min(col, vec3f(64.0)), v.wp) * alpha, alpha);
}
`;

// steam wisps over the upper (hottest) pools
const NSRC = 8, PER_SRC = 70;
const STEAM_WGSL = /* wgsl */`
struct SteamU {
  col: vec4f,                  // colour (linear), strength
  src: array<vec4f, ${NSRC}>,  // source x, y, z, radius
};
@group(1) @binding(0) var<uniform> SU: SteamU;
fn stH(a: u32) -> f32 {
  var h = a * 747796405u + 2891336453u;
  h = ((h >> ((h >> 28u) + 4u)) ^ h) * 277803737u;
  h = (h >> 22u) ^ h;
  return f32(h) * (1.0 / 4294967296.0);
}
struct SOut {
  @builtin(position) pos: vec4f,
  @location(0) wp: vec3f,
  @location(1) uv: vec2f,
  @location(2) @interpolate(flat) a: f32,
};
@vertex fn vs_steam(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> SOut {
  var o: SOut;
  let si = ii % ${NSRC}u;
  let S = SU.src[si];
  let r0 = stH(ii * 7u + 1u); let r1 = stH(ii * 7u + 2u); let r2 = stH(ii * 7u + 3u); let r3 = stH(ii * 7u + 4u);
  let life = 3.5 + 2.5 * r0;
  let cyc = F.camPos.w / life + r1 * 13.0;
  let k = fract(cyc);
  let c = floor(cyc);
  let j1 = stH(ii * 31u + u32(c) * 7u + 11u);
  let j2 = stH(ii * 31u + u32(c) * 7u + 12u);
  let a = j1 * 6.2831853;
  let start = vec3f(S.x + cos(a) * S.w * sqrt(j2), S.y, S.z + sin(a) * S.w * sqrt(j2));
  let rise = 0.22 * k * (0.7 + 0.5 * r2);
  let sway = vec3f(sin(F.camPos.w * 0.7 + r3 * 6.0) * 0.012 + k * 0.05, 0.0, cos(F.camPos.w * 0.5 + r2 * 6.0) * 0.012 - k * 0.025);
  let P = start + vec3f(0.0, rise, 0.0) + sway * k;
  var al = smoothstep(0.0, 0.2, k) * (1.0 - smoothstep(0.45, 1.0, k)) * SU.col.w * select(1.0, 0.0, S.w <= 0.0);
  let size = 0.035 + 0.11 * k * (0.6 + 0.6 * r3);
  let toCam = F.camPos.xyz - P;
  let dist = max(length(toCam), 1e-3);
  let Vd = toCam / dist;
  var R = cross(vec3f(0.0, 1.0, 0.0), Vd);
  if (length(R) < 1e-4) { R = vec3f(1.0, 0.0, 0.0); }
  R = normalize(R);
  let U = cross(Vd, R);
  let corner = array<vec2f, 6>(vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, 1.0));
  let cv = corner[vi];
  let wp = P + (R * cv.x + U * cv.y) * size;
  o.wp = wp; o.uv = cv; o.a = al;
  o.pos = F.viewProj * vec4f(wp, 1.0);
  return o;
}
@fragment fn fs_steam(v: SOut) -> @location(0) vec4f {
  let r2 = dot(v.uv, v.uv);
  if (r2 > 1.0 || v.a < 0.001) { discard; }
  let wisp = smoothstep(0.25, 0.85, tvNoise(v.uv * 2.2 + v.wp.xz * 22.0 + vec2f(F.camPos.w * 0.25, v.wp.y * 9.0)) * 0.7 + tvNoise(v.uv * 5.0 + v.wp.xz * 50.0) * 0.4);
  var a = v.a * exp(-r2 * 2.2) * (1.0 - r2) * wisp;
  let sceneD = linDepth(opaqueDepthAt(v.pos.xy));
  a *= sat((sceneD - linDepth(v.pos.z)) / 0.05);
  if (a < 0.001) { discard; }
  let up = vec3f(0.0, 1.0, 0.0);
  let L = normalize(F.sunDir.xyz);
  let Vd = normalize(F.camPos.xyz - v.wp);
  let fwd = pow(sat(dot(-Vd, L)), 4.0);
  let col = SU.col.rgb * (irradiance(up) * 0.9 + F.sunColor.rgb * (0.25 + 0.5 * fwd));
  return vec4f(fogMix(col, v.wp) * a, a);
}
`;

// ───────────────────────────── createTravertine ─────────────────────────────
/**
 * Build the travertine terrace diorama into `scene`.
 * opts: seed (11), steam (0..2, default 1; 0 = off), flow (overflow film speed, 1), absorption (26), refraction (1),
 *       caustics (0.7), greenery (true), drips (true), floor (true), environment (true), autoUpdate (true), palette
 *       extended (false): the same world without the block-only parts, for scenes/travertine-extended.js — no floor,
 *         no cut skirt / bottom cap, no pool walls at the cut; the hillside continues outside the footprint (makeShape
 *         extended). The caller adds its outer meshes with addMeshes({ terrain, proxy, pools, film }) so they are drawn
 *         with the block's own shaders.
 * Returns { update(t, dt), onPointer(event, viewport) -> bool, setSteam(v), dispose(), items, ready, dims, stats }
 *         (+ in extended mode: shape, G, T, pal, addMeshes).
 */
export function createTravertine(engine, scene, opts = {}) {
  const pal = { ...TRAVERTINE_PALETTE, ...(opts.palette || {}) };
  const D = TRAVERTINE_DIMS, base = D.base, seed = opts.seed ?? 11;
  const ext = !!opts.extended;
  const shape = makeShape(seed, ext);
  const G = buildGrid(), T = sampleGrid(shape, G);
  const terrain = buildTerrain(shape, G, T, pal), skirt = ext ? null : buildSkirt(G, T, pal, shape.n);
  const proxy = buildProxy(ext ? [terrain] : [terrain, skirt]);
  const pools = buildPools(ext ? { ...G, ring: [] } : G, T), film = buildFilm(G, T);
  const items = [];
  const add = (m, mat, tr) => { const it = scene.add(m, mat, tr); items.push(it); return it; };
  const at0 = { position: [0, base, 0] };

  if (opts.environment !== false) scene.setEnvironment(TRAVERTINE_ENV);
  if (opts.floor !== false && !ext) add(E.plane({ width: 240, depth: 240 }), { color: pal.floor, roughness: 0.94, castShadow: false });
  add(proxy, { color: '#FFFFFF', roughness: 0.8 }, at0);
  let drips = null, green = null;
  if (opts.drips !== false) { drips = buildDrips(shape, G, T, pal, seed); if (drips.count) add(drips.mesh, { color: '#FFFFFF', roughness: 0.45, clearcoat: 0.3, clearcoatRoughness: 0.2, castShadow: false }, at0); }
  if (opts.greenery !== false) { green = buildGreen(shape, G, T, pal, seed); add(green.mesh, { color: '#FFFFFF', roughness: 0.86, specular: 0.35 }, at0); }

  // ── GPU resources ──
  const dev = engine.device, S = GPUShaderStage, UB = GPUBufferUsage;
  const rockBuf = dev.createBuffer({ label: 'trav-rock', size: 32, usage: UB.UNIFORM | UB.COPY_DST });
  dev.queue.writeBuffer(rockBuf, 0, new Float32Array([G.hw, G.hd, G.r, base, opts.bump ?? 1, 1, 1, 0]));
  const poolU = new Float32Array(16 + 32);
  const wc = E.color(pal.water), mc = E.color(pal.milk);
  poolU.set([wc[0], wc[1], wc[2], opts.absorption ?? 26, mc[0], mc[1], mc[2], opts.refraction ?? 1, shape.dv[0], shape.dv[2], 0.004 * (opts.flow ?? 1), 1, ext ? 1e4 : G.hw, ext ? 1e4 : G.hd, base, opts.caustics ?? 0.7], 0);
  for (let i = 0; i < 8; i++) poolU[16 + i * 4 + 2] = -100;
  const poolBuf = dev.createBuffer({ label: 'trav-pool', size: poolU.byteLength, usage: UB.UNIFORM | UB.COPY_DST });
  dev.queue.writeBuffer(poolBuf, 0, poolU);
  const tc = E.color('#8ED2E0');
  const filmBuf = dev.createBuffer({ label: 'trav-film', size: 32, usage: UB.UNIFORM | UB.COPY_DST });
  dev.queue.writeBuffer(filmBuf, 0, new Float32Array([tc[0], tc[1], tc[2], 0.7, 0.11 * (opts.flow ?? 1), 1.4, base, 0]));
  // steam sources: the highest wet pools (largest share of grid samples)
  let steam = opts.steam ?? 1;
  const counts = new Map();
  for (let k = 0; k < T.CELL.length; k++) if (T.WET[k] && rrSdf(G.gx[k], G.gz[k], G.hw, G.hd, G.r) < -0.12) counts.set(T.CELL[k], (counts.get(T.CELL[k]) || 0) + 1);
  const srcCells = [...counts.entries()].filter(([, n]) => n > 150).map(([id]) => T.cells[id]).sort((a, b) => b.L - a.L).slice(0, NSRC);
  const steamU = new Float32Array(4 + NSRC * 4);
  const scol = E.color(pal.steam);
  const writeSteam = () => {
    steamU.set([scol[0], scol[1], scol[2], 0.03 * steam], 0);
    srcCells.forEach((c, i) => steamU.set([c.x, base + c.L + 0.004, c.z, 0.06], 4 + i * 4));
    if (!disposed) dev.queue.writeBuffer(steamBuf, 0, steamU);
  };
  const steamBuf = dev.createBuffer({ label: 'trav-steam', size: steamU.byteLength, usage: UB.UNIFORM | UB.COPY_DST });
  let disposed = false;
  writeSteam();

  const lay = (label) => dev.createBindGroupLayout({ label, entries: [{ binding: 0, visibility: S.VERTEX | S.FRAGMENT, buffer: { type: 'uniform' } }] });
  const lRock = lay('trav-rock'), lPool = lay('trav-pool'), lFilm = lay('trav-film'), lSteam = lay('trav-steam');
  const bg = (l, b) => dev.createBindGroup({ layout: l, entries: [{ binding: 0, resource: { buffer: b } }] });
  const bgRock = bg(lRock, rockBuf), bgPool = bg(lPool, poolBuf), bgFilm = bg(lFilm, filmBuf), bgSteam = bg(lSteam, steamBuf);

  let pRock = null, pPool = null, pFilm = null, pSteam = null;
  const report = (m) => { E.gpuErrors.push('travertine: ' + m); console.error('[travertine] ' + m); };
  const compile = async (label, code) => {
    const mod = dev.createShaderModule({ label, code });
    const info = await mod.getCompilationInfo();
    let bad = false;
    for (const m of info.messages) { const s = `${label} wgsl ${m.type} L${m.lineNum}:${m.linePos} ${m.message}`; if (m.type === 'error') { bad = true; report(s); } else console.warn('[travertine] ' + s); }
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
    const [mR, mP, mF, mS] = await Promise.all([
      compile('trav-rock', E.WGSL.frame + COMMON_WGSL + ROCK_WGSL),
      compile('trav-pool', E.WGSL.frame + E.WGSL.trans + COMMON_WGSL + POOL_WGSL),
      compile('trav-film', E.WGSL.frame + E.WGSL.trans + COMMON_WGSL + FILM_WGSL),
      compile('trav-steam', E.WGSL.frame + E.WGSL.trans + COMMON_WGSL + STEAM_WGSL),
    ]);
    const [a, b, c, d] = await Promise.all([
      mR && makePipe('trav-rock', {
        layout: dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.frame, lRock] }),
        vertex: { module: mR, entryPoint: 'vs_trav', buffers: [E.VERTEX_LAYOUT] },
        fragment: { module: mR, entryPoint: 'fs_trav', targets: [{ format: engine.formats.color }] },
        primitive: { cullMode: 'back' },
        depthStencil: { format: engine.formats.depth, depthWriteEnabled: true, depthCompare: 'less' }, multisample: ms }),
      mP && makePipe('trav-pool', {
        layout: transLayout(lPool),
        vertex: { module: mP, entryPoint: 'vs_pool', buffers: [E.VERTEX_LAYOUT] },
        fragment: { module: mP, entryPoint: 'fs_pool', targets: [{ format: engine.formats.color }] },
        primitive: { cullMode: 'back' }, depthStencil: tDepth, multisample: ms }),
      mF && makePipe('trav-film', {
        layout: transLayout(lFilm),
        vertex: { module: mF, entryPoint: 'vs_film', buffers: [E.VERTEX_LAYOUT] },
        fragment: { module: mF, entryPoint: 'fs_film', targets: [{ format: engine.formats.color, blend: premul }] },
        primitive: { cullMode: 'back' }, depthStencil: tDepth, multisample: ms }),
      mS && makePipe('trav-steam', {
        layout: transLayout(lSteam),
        vertex: { module: mS, entryPoint: 'vs_steam', buffers: [] },
        fragment: { module: mS, entryPoint: 'fs_steam', targets: [{ format: engine.formats.color, blend: premul }] },
        primitive: { cullMode: 'none' }, depthStencil: tDepth, multisample: ms }),
    ]);
    if (disposed) return false;
    pRock = a || null; pPool = b || null; pFilm = c || null; pSteam = d || null;
    scene.changed();
    return !!(a && b && c && d);
  })();

  const terrainDraw = ext ? [terrain] : [terrain, skirt];
  const poolDraw = [pools], filmDraw = [film];
  const prevO = scene.onOpaque, prevT = scene.onTransparent;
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
    if (pPool) for (const m of poolDraw) if (m.indices.length) draw(pPool, bgPool, m);
    if (pFilm && opts.film !== false) for (const m of filmDraw) if (m.indices.length) draw(pFilm, bgFilm, m);
    if (pSteam && steam > 0 && srcCells.length) { draw(pSteam, bgSteam, null); p.draw(6, NSRC * PER_SRC); }
  };
  scene.onOpaque = onOpaque; scene.onTransparent = onTransparent;

  let lastT = 0, busyUntil = -1, rslot = 0;
  const update = (t) => {
    if (disposed) return;
    lastT = t;
    if (t < busyUntil && !engine.viewports.some((v) => v.scene === scene && v.live)) queueMicrotask(() => { if (!disposed) scene.changed(); });
  };
  const prevUpdate = scene.update;
  if (opts.autoUpdate !== false) scene.update = (t, dt) => { if (prevUpdate) prevUpdate(t, dt); update(t, dt); };

  // ── picking: march the ray over max(terrain, pool water) ──
  const { nx, nz } = G;
  const surfAt = (x, z) => {
    const fi = (x + G.hw) / G.dx, fj = (z + G.hd) / G.dz;
    if (fi < 0 || fj < 0 || fi >= nx || fj >= nz) return null;
    const i = Math.floor(fi), j = Math.floor(fj), u = fi - i, v = fj - j, k = j * (nx + 1) + i, Y = T.Y;
    const y = (Y[k] * (1 - u) + Y[k + 1] * u) * (1 - v) + (Y[k + nx + 1] * (1 - u) + Y[k + nx + 2] * u) * v;
    const kk = v < 0.5 ? (u < 0.5 ? k : k + 1) : (u < 0.5 ? k + nx + 1 : k + nx + 2);
    const wet = T.WET[kk] && T.LV[kk] > y;
    return { y: wet ? T.LV[kk] : y, water: !!wet, k: kk };
  };
  const pick = (e, vp) => {
    let r;
    const cr = engine.canvas.getBoundingClientRect();
    if (vp.element) r = vp.element.getBoundingClientRect();
    else { const q = typeof vp.rect === 'function' ? vp.rect() : vp.rect || { x: 0, y: 0, w: cr.width, h: cr.height }; r = { left: cr.left + q.x, top: cr.top + q.y, width: q.w, height: q.h }; }
    if (!r.width || !r.height) return null;
    const sx = ((e.clientX - r.left) / r.width) * 2 - 1, sy = 1 - ((e.clientY - r.top) / r.height) * 2;
    const aspect = vp.px && vp.px.h ? vp.px.w / vp.px.h : r.width / r.height;
    const m = vp.camera.matrices(aspect).invViewProj;
    const o = E.mat4.transformPoint(m, [sx, sy, 0]), d = V.norm(V.sub(E.mat4.transformPoint(m, [sx, sy, 1]), o));
    let t0 = 0, t1 = 1e3;
    const lo = [-G.hw, base, -G.hd], hi = [G.hw, base + D.high + 0.2, G.hd];
    for (let k = 0; k < 3; k++) {
      if (Math.abs(d[k]) < 1e-9) { if (o[k] < lo[k] || o[k] > hi[k]) return null; continue; }
      let a = (lo[k] - o[k]) / d[k], b = (hi[k] - o[k]) / d[k]; if (a > b) [a, b] = [b, a];
      t0 = Math.max(t0, a); t1 = Math.min(t1, b);
    }
    if (t0 > t1) return null;
    const above = (t) => { const p = V.add(o, V.scale(d, t)), s = surfAt(p[0], p[2]); return s ? p[1] - base - s.y : 1; };
    let prev = t0;
    for (let t = t0; t <= t1; t += 0.0025) {
      if (above(t) < 0) {
        let a = prev, b = t;
        for (let k = 0; k < 20; k++) { const mm = (a + b) / 2; if (above(mm) < 0) b = mm; else a = mm; }
        const p = V.add(o, V.scale(d, b)), s = surfAt(p[0], p[2]);
        if (!s || rrSdf(p[0], p[2], G.hw, G.hd, G.r) > 0) return null;
        return { p, water: s.water, k: s.k, level: T.LV[s.k] };
      }
      prev = t;
    }
    return null;
  };
  const ripple = (h) => {
    poolU.set([h.p[0], h.p[2], lastT, h.level], 16 + (rslot++ % 8) * 4);
    if (!disposed) dev.queue.writeBuffer(poolBuf, 0, poolU);
    busyUntil = Math.max(busyUntil, lastT + 3.5);
    scene.changed();
  };
  // a press on a pool makes a ripple (consumed); a drag across the pool trails more rings; anything else orbits
  const drags = new Map();
  const onPointer = (e, vp) => {
    if (disposed || !vp) return false;
    const type = e.type;
    if (type === 'pointerdown' || type === 'tap' || type === 'click') {
      const h = pick(e, vp);
      if (!h || !h.water) return false;
      ripple(h);
      if (type === 'pointerdown') drags.set(e.pointerId, h.p);
      vp.invalidate?.();
      return true;
    }
    const last = drags.get(e.pointerId);
    if (type === 'pointermove') {
      if (!last) return false;
      const h = pick(e, vp);
      if (h && h.water && Math.hypot(h.p[0] - last[0], h.p[2] - last[2]) > 0.03) { ripple(h); drags.set(e.pointerId, h.p); }
      return true;
    }
    if (type === 'pointerup' || type === 'pointercancel' || type === 'lostpointercapture') return drags.delete(e.pointerId);
    return false;
  };

  const setSteam = (v) => { steam = Math.max(0, +v || 0); writeSteam(); scene.changed(); };
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    for (const it of items) scene.remove(it);
    if (scene.onOpaque === onOpaque) scene.onOpaque = prevO || null;
    if (scene.onTransparent === onTransparent) scene.onTransparent = prevT || null;
    if (opts.autoUpdate !== false && scene.update) scene.update = prevUpdate || null;
    rockBuf.destroy(); poolBuf.destroy(); filmBuf.destroy(); steamBuf.destroy();
    scene.changed();
  };

  const vcount = (m) => (m ? m.positions.length / 3 : 0);
  const wetCells = new Set(); for (let k = 0; k < T.CELL.length; k++) if (T.WET[k]) wetCells.add(T.CELL[k]);
  const stats = {
    vertices: vcount(terrain) + vcount(skirt) + vcount(proxy) + vcount(pools) + vcount(film) + (drips ? vcount(drips.mesh) : 0) + (green ? vcount(green.mesh) : 0),
    terrain: vcount(terrain), proxy: vcount(proxy), pools: vcount(pools), film: vcount(film), drips: drips ? drips.count : 0,
    dripVerts: drips ? vcount(drips.mesh) : 0, greenVerts: green ? vcount(green.mesh) : 0, trees: green ? green.trees : 0, shrubs: green ? green.shrubs : 0,
    poolCount: wetCells.size, steamSources: srcCells.length,
  };
  const out = { update, onPointer, setSteam, dispose, items, ready, dims: D, stats, _pick: pick };
  if (ext) {
    out.shape = shape; out.G = G; out.T = T; out.pal = pal; out.ripple = ripple;
    out.addMeshes = ({ terrain: tm, proxy: pm, pools: pm2, film: fm } = {}) => {
      if (tm) terrainDraw.push(tm);
      if (pm) add(pm, { color: '#FFFFFF', roughness: 0.8 }, at0);
      if (pm2) poolDraw.push(pm2);
      if (fm) filmDraw.push(fm);
      scene.changed();
    };
  }
  return out;
}

/** Internals for offline checks (no GPU needed). */
export const _travertineInternal = { rrSdf, concatMeshes, makeShape, buildGrid, sampleGrid, buildTerrain, buildSkirt, buildPools, buildFilm, buildDrips, buildGreen, ROCK_WGSL, POOL_WGSL, FILM_WGSL, STEAM_WGSL };
