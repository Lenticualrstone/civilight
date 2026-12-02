// Civilight 3D prototype — biome preset "황금사막" (golden desert).
// A shallow rounded-square block cut out of a dune field at dusk (no plinth, soft contact shadow only):
// transverse dunes with sharp, sinuous wind-sculpted crests (gentle windward slope, steep slip face),
// fine wind ripples as per-pixel normal detail (faded by screen footprint so they never moiré),
// grain-flow streaks on the slip faces, a soft warm subsurface glow on crests and the terminator at low sun,
// rare grain glints, a few wind-carved sandstone outcrops, a plain clean cut on the sides (no strata),
// and blown sand (saltation streaks, spindrift peeling off the crests, gust waves; alpha-blended, sun-lit grains).
//
//   import { createDesertGold, DESERT_GOLD_DIMS } from './scenes/desert-gold.js';
//   const dg = createDesertGold(engine, scene, { haze: 1 });
//   dg.setHaze(0.5); dg.setSparkle(0); dg.dispose();
//
// Long dune shadows come from the engine's key-light shadow map: the dune surface is also added as an
// ordinary engine item (sunk 3 mm, inset 3 mm) that casts the shadows and stays as a fallback if the
// sand shader fails. The blown sand moves only while its viewport renders (make it live for motion).

import * as E from '../engine.js';

const V = E.vec3;

// ───────────────────────────── layout (world units) ─────────────────────────────
export const DESERT_GOLD_DIMS = {
  // same footprint as COAST_DIMS so cards match: shallow rounded-square block,
  // interdune troughs at ~0.31 above the bottom, highest crests ~0.53 (≈ 0.23 × width)
  slab: { width: 2.3, depth: 2.3, radius: 0.24 },
  base: 0.012,      // world y of the block bottom (tiny lift against z-fighting with the floor)
  trough: 0.31,     // interdune floor above the block bottom
  amp: 0.22,        // largest dune height above the trough
  wavelength: 0.86, // crest spacing along the wind
  crestAt: 0.74,    // crest position in the dune cycle (windward 0..0.74, slip face 0.74..1)
  nx: 384, nz: 384, // sand grid (dense: smooth dune forms, no faceting)
};

export const DESERT_GOLD_PALETTE = {
  sand: '#D9A86A',      // one coherent sand hue
  sandDeep: '#CB9A5E',  // troughs: a touch darker, same hue
  sandHi: '#E2B677',    // crests: a touch lighter, same hue
  cut: '#B98C57',       // clean cut on the sides (no strata)
  rock: '#A45E3A',      // sandstone
  rockLight: '#C98D5E', // pale sandstone beds
  rockDark: '#5E3527',  // desert varnish
  sss: '#FF8A3A',       // light carried through the grains at low sun
  haze: '#E6B67C',      // blown sand
  floor: '#15100D',
};

export const DESERT_GOLD_ENV = {
  skyTop: '#16223C', skyHorizon: '#4A3236', ground: '#120D0B',
  sunDir: V.norm([-0.80, 0.375, 0.45]),      // ~22° above the horizon, from upwind (left of the default camera), grazing the +z cut
  sunColor: '#FFDDB8', sunIntensity: 5.2, softbox: 0.8, ambient: 1.0,
  fog: 0.03, fogColor: '#241B1F',
};

// sandstone outcrops: x, z (slab-local), horizontal radius, height above the sand
export const DESERT_GOLD_ROCKS = [[-0.49, -0.72, 0.22, 0.31], [0.37, -0.54, 0.11, 0.12], [-0.06, 0.73, 0.075, 0.05], [0.09, 0.69, 0.05, 0.035]];

// ───────────────────────────── dune field (pure, testable in node) ─────────────────────────────
function makeDunes(seed, windAngle) {
  const n = E.makeNoise(seed);
  const D = DESERT_GOLD_DIMS, lam = D.wavelength, c = D.crestAt;
  const W = [Math.cos(windAngle), Math.sin(windAngle)];   // wind travel direction (xz)
  const S = [-W[1], W[0]];                                 // along the crests
  const sm = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  // polynomial smooth min: rounds the brink over a few grid cells so the crest never aliases into a staircase
  const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
  const WP = 1.45, SP = 1.25;   // windward exponent (convex brink), slip-face toe exponent
  /** y above the slab bottom, crest mask (narrow), plume mask (wide), slip-face flag, profile 0..1.
   *  Everything is a continuous function of (x, z): no per-dune floor() feeds back into the phase. */
  const sample = (x, z) => {
    const al = x * S[0] + z * S[1], ac = x * W[0] + z * W[1];
    // sinuous crest lines: a smooth bow along the crest plus low-frequency warp (in dune cycles)
    const bow = 0.17 * Math.sin(al * 2.3 + 0.7) + 0.07 * Math.sin(al * 4.4 - 1.3 + ac * 0.9);
    const warp = 0.2 * n.fbm2(al * 0.75 + 3.1, ac * 0.45 + 1.7, { octaves: 3 });
    const u = ac / lam + bow + warp + 0.3;
    const f = u - Math.floor(u);
    // dune height: one hero dune near the centre, smaller ridges toward the rim (smooth everywhere)
    const env = 0.5 + 0.5 * Math.exp(-((x + 0.08) ** 2 + (z + 0.12) ** 2) / 0.75);
    const A = D.amp * env * (0.82 + 0.18 * n.fbm2(x * 1.2 + 5, z * 1.2 - 2, { octaves: 2 }));
    // profile: convex windward ramp meeting a straight ~33° slip face with a concave toe, brink rounded by smin
    const w = f <= c ? Math.pow(f / c, WP) : 1 + WP * (f - c) / c;
    const p = f >= c ? Math.pow((1 - f) / (1 - c), SP) : 1 + SP * (c - f) / (1 - c);
    const s = Math.max(0, smin(w, p, 0.07));
    const slip = sm(c - 0.004, c + 0.02, f) * (1 - sm(0.94, 1.0, f));
    const dc = Math.abs(f - c) * lam;
    const big = sm(0.03, 0.09, A);
    const crest = Math.exp(-((dc / 0.02) ** 2)) * big;
    const plume = Math.exp(-((dc / 0.06) ** 2)) * sm(0.05, 0.12, A);
    const y = D.trough + A * s + 0.005 * n.fbm2(x * 1.6 + 9, z * 1.6, { octaves: 2 });
    return { y, crest, plume, slip, s };
  };
  return { sample, height: (x, z) => sample(x, z).y, noise: n, W, S };
}

// rounded-rectangle footprint helpers (centre at origin, half sizes hw, hd, corner r)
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
const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const cl = (x) => Math.max(0, Math.min(1, x));

/** Grid projected into the rounded footprint: corner coords, boundary ring, quad indices. */
function footprintGrid(nx, nz) {
  const { slab } = DESERT_GOLD_DIMS, hw = slab.width / 2, hd = slab.depth / 2, r = slab.radius;
  const dx = slab.width / nx, dz = slab.depth / nz, gx = [], gz = [];
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) { const [x, z] = rrProject(-hw + i * dx, -hd + j * dz, hw, hd, r); gx.push(x); gz.push(z); }
  const ring = [];
  for (let i = 0; i <= nx; i++) ring.push(i);
  for (let j = 1; j <= nz; j++) ring.push(j * (nx + 1) + nx);
  for (let i = nx - 1; i >= 0; i--) ring.push(nz * (nx + 1) + i);
  for (let j = nz - 1; j >= 1; j--) ring.push(j * (nx + 1));
  const quads = [];
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const q = j * (nx + 1) + i; quads.push(q, q + 1, q + nx + 2, q, q + nx + 2, q + nx + 1); }
  return { gx, gz, ring, quads, dx, dz, hw, hd, r };
}

/**
 * Sand surface (world coordinates): colour = baked albedo (troughs / crests / rock contact),
 * uv = (crest mask, slip-face flag) for the sand shader. Also the side cut and the haze shell grid.
 */
/**
 * Baked sand albedo at (x, z) for a dune sample s (troughs / crests / rock contact). Shared by the block and
 * scenes/desert-gold-extended.js, so the continued world is coloured by the same rule.
 * rocks: [{x, z, reach}]; y: height above the slab bottom used for the trough tint (defaults to s.y).
 */
function makeSandColor(dunes, pal, rocks) {
  const D = DESERT_GOLD_DIMS;
  const col = (k) => E.color(pal[k]);
  const sand = col('sand'), deep = col('sandDeep'), hi = col('sandHi');
  const nz = dunes.noise;
  const contact = (x, z) => {
    let ao = 1;
    for (const rk of rocks) { const d = Math.max(0, Math.hypot(x - rk.x, z - rk.z) - rk.reach); ao *= 1 - 0.38 * Math.exp(-d / 0.045); }
    return ao;
  };
  return (x, z, s, y = s.y, ao = contact(x, z)) => {
    let c = mix3(deep, sand, cl(s.s / 0.35 + (y - D.trough) * 4));
    c = mix3(c, hi, cl(s.s - 0.55) * 1.4 * 0.55 + s.crest * 0.25);
    const g = (1 + 0.045 * nz.fbm2(x * 9 + 2, z * 9, { octaves: 2 })) * ao;
    return [c[0] * g, c[1] * g, c[2] * g];
  };
}

function buildGeometry(dunes, pal, rocks) {
  const D = DESERT_GOLD_DIMS, base = D.base;
  const G = footprintGrid(D.nx, D.nz);
  const { gx, gz, ring, quads, dx, hw, hd, r } = G;
  const cutC = E.color(pal.cut);
  const nz = dunes.noise;
  const sandColor = makeSandColor(dunes, pal, rocks);

  const TP = [], TN = [], TU = [], TC = [];
  const e = dx * 0.7;
  for (let k = 0; k < gx.length; k++) {
    const x = gx[k], z = gz[k], s = dunes.sample(x, z), y = s.y;
    const n = V.norm([-(dunes.height(x + e, z) - dunes.height(x - e, z)) / (2 * e), 1, -(dunes.height(x, z + e) - dunes.height(x, z - e)) / (2 * e)]);
    TP.push(x, base + y, z); TN.push(...n); TU.push(s.crest, s.slip);
    TC.push(...sandColor(x, z, s, y));
  }
  const TI = quads.slice();
  orient(TP, TI, () => [0, 1, 0]);
  const sand3 = rawMesh(TP, TN, TU, TC, TI);

  // shadow caster / fallback: same surface sunk 3 mm and inset 3 mm (hidden under the sand shader)
  const PP = TP.slice(), sIn = 1 - 0.003 / hw;
  for (let k = 0; k < PP.length; k += 3) { PP[k] *= sIn; PP[k + 1] -= 0.003; PP[k + 2] *= sIn; }
  const proxy = rawMesh(PP, TN, TU, TC, TI);

  // sides: one clean cut in compacted-sand colour (no strata), blending into the top at the rim
  const SP = [], SN = [], SU = [], SC = [], SI = [];
  const R = ring.length, ROWS = 8;
  for (let k = 0; k < R; k++) {
    const q = ring[k], x = gx[q], z = gz[q], n = rrNormal(x, z, hw, hd, r), top = TP[q * 3 + 1] - base;
    const surf = [TC[q * 3], TC[q * 3 + 1], TC[q * 3 + 2]];
    for (let j = 0; j <= ROWS; j++) {
      const y = top * (1 - j / ROWS);
      const g = (0.86 + 0.14 * y / top) * (1 + 0.03 * nz.value2(x * 40 + z * 31, y * 50));
      SP.push(x, base + y, z); SN.push(...n); SU.push(0, 0);
      SC.push(...mix3(surf, [cutC[0] * g, cutC[1] * g, cutC[2] * g], cl((top - y) / 0.02)));
    }
  }
  const RS = ROWS + 1;
  for (let k = 0; k < R; k++) { const a = k * RS, b = ((k + 1) % R) * RS; for (let j = 0; j < ROWS; j++) SI.push(a + j, a + j + 1, b + j + 1, a + j, b + j + 1, b + j); }
  orient(SP, SI, (a, b, c) => [SN[a * 3] + SN[b * 3] + SN[c * 3], 0, SN[a * 3 + 2] + SN[b * 3 + 2] + SN[c * 3 + 2]]);
  const capStart = SP.length / 3, capI = [], capC = cutC.map((v) => v * 0.55);
  SP.push(0, base, 0); SN.push(0, -1, 0); SU.push(0, 0); SC.push(...capC);
  for (let k = 0; k < R; k++) { const q = ring[k]; SP.push(gx[q], base, gz[q]); SN.push(0, -1, 0); SU.push(0, 0); SC.push(...capC); }
  for (let k = 0; k < R; k++) capI.push(capStart, capStart + 1 + k, capStart + 1 + ((k + 1) % R));
  orient(SP, capI, () => [0, -1, 0]);
  SI.push(...capI);
  const skirt = rawMesh(SP, SN, SU, SC, SI);

  return { sand: sand3, proxy, skirt };
}

/**
 * Wind-carved sandstone butte, local y = 0 at the sand line, buried below it.
 * Lathe of a tiered profile (vertical walls, harder cap-rock lips, sloping treads between beds),
 * then pushed out radially by periodic angular noise (lobes, vertical flutes) so it reads as rock, not a cake.
 * Colour: thin bedding bands, dark desert-varnish streaks running down from the top, sand-washed foot.
 */
function buildRock(noise, i, rad, height, pal) {
  const bury = height * 0.4 + 0.02;
  const tiers = height > 0.08 ? 2 : 1;
  const prof = [[0, -1.0], [1.0, -1.0], [1.0, -1.0], [1.02, -0.3]];
  // y in 0..1 above the sand: walls with a lip at the top of each bed, a tread stepping inward
  let r = 1.0;
  for (let t = 0; t < tiers; t++) {
    const y0 = t / tiers, y1 = (t + 1) / tiers, h = y1 - y0;
    prof.push([r * 1.0, y0 + h * 0.02], [r * 0.985, y0 + h * 0.45], [r * 0.97, y0 + h * 0.78]);
    prof.push([r * 1.01, y0 + h * 0.86], [r * 1.01, y0 + h * 0.86]);         // cap-rock lip (hard edge)
    const top = t === tiers - 1;
    const nr = top ? r * 0.94 : r * (0.74 + 0.08 * Math.sin(i * 3.1 + t));
    prof.push([r * 0.99, y0 + h * 0.93], [r * 0.99, y0 + h * 0.93]);
    if (!top) prof.push([(r + nr) * 0.5, y1 - h * 0.05], [nr, y1], [nr, y1]);
    else prof.push([r * 0.75, y1 + 0.008], [r * 0.45, y1 + 0.013], [r * 0.2, y1 + 0.015], [0.0, y1 + 0.016]);
    r = nr;
  }
  const SEG = rad > 0.12 ? 72 : 48, n = prof.length;
  const m = E.lathe(prof, { segments: SEG });
  const P = m.positions, nv = P.length / 3, sc = rad, sy = height;
  const ph = i * 2.37;
  const R = (a, y) => {
    const c = Math.cos(a), s = Math.sin(a);
    const lobes = 0.15 * noise.simplex2(c * 1.1 + ph + y * 0.9, s * 1.1 - ph) + 0.09 * noise.simplex2(c * 2.6 - ph, s * 2.6 + y * 2.4);
    const flute = -0.022 * Math.pow(Math.abs(noise.simplex2(c * 6.5 + ph * 2, s * 6.5 + y * 0.6)), 0.6);
    return 1 + lobes + flute;
  };
  const Yn = new Float32Array(nv);
  for (let k = 0; k < nv; k++) {
    const x = P[k * 3], y = P[k * 3 + 1], z = P[k * 3 + 2], hr = Math.hypot(x, z), a = Math.atan2(z, x);
    const f = R(a, y);
    const yy = y < 0 ? y * bury : y * sy;
    P[k * 3] = x * f * sc; P[k * 3 + 2] = z * f * sc * 0.86; P[k * 3 + 1] = yy; Yn[k] = y;
  }
  // smooth normals per (ring position, profile index): duplicated profile points keep their hard edges
  const N = new Float32Array(nv * 3), I = m.indices, key = (v) => (Math.floor(v / n) % SEG) * n + (v % n);
  const acc = new Float32Array(SEG * n * 3);
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    const g = V.cross([P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]]);
    for (const v of [I[t], I[t + 1], I[t + 2]]) { const q = key(v) * 3; acc[q] += g[0]; acc[q + 1] += g[1]; acc[q + 2] += g[2]; }
  }
  for (let v = 0; v < nv; v++) { const q = key(v) * 3, l = Math.hypot(acc[q], acc[q + 1], acc[q + 2]) || 1; N[v * 3] = acc[q] / l; N[v * 3 + 1] = acc[q + 1] / l; N[v * 3 + 2] = acc[q + 2] / l; }
  for (let v = 0; v < nv; v++) if (v % n >= n - 4) { N[v * 3] *= 0.15; N[v * 3 + 1] = 1; N[v * 3 + 2] *= 0.15; const l = Math.hypot(N[v * 3], N[v * 3 + 1], N[v * 3 + 2]); N[v * 3] /= l; N[v * 3 + 1] /= l; N[v * 3 + 2] /= l; }   // flat cap-rock top
  m.normals = N;
  const rock = E.color(pal.rock), light = E.color(pal.rockLight), dark = E.color(pal.rockDark), sand = E.color(pal.sand);
  for (let k = 0; k < nv; k++) {
    const y = Yn[k], a = Math.atan2(P[k * 3 + 2], P[k * 3]), c = Math.cos(a), s = Math.sin(a);
    const nn = 0.5 + 0.5 * noise.simplex2(c * 3 + ph, s * 3 + y * 2);
    const bed = 0.5 + 0.5 * Math.sin(y * tiers * 23 + 2.2 * noise.simplex2(c * 1.6 + ph, s * 1.6 + y * 3));
    let col = mix3(rock, light, 0.5 * bed * bed + 0.15 * nn);
    const streak = cl((noise.simplex2(c * 9 + ph, s * 9) - 0.15) * 2.2) * cl((y - 0.25) * 1.6);   // varnish runs down from the top
    const capTop = (k % n) >= n - 4;
    col = capTop ? mix3(mix3(rock, light, 0.35), dark, 0.3 + 0.25 * (0.5 + 0.5 * noise.simplex2(P[k * 3] * 40 + ph, P[k * 3 + 2] * 40)))
                 : mix3(col, dark, 0.6 * streak);
    col = mix3(col, sand, 0.55 * cl((0.1 - y) / 0.14));
    const g = 1 + 0.07 * noise.value2(c * 30 + y * 20, s * 30 + i);
    m.colors[k * 3] = col[0] * g; m.colors[k * 3 + 1] = col[1] * g; m.colors[k * 3 + 2] = col[2] * g;
  }
  m.bounds = E.computeBounds(m.positions);
  return m;
}

// ───────────────────────────── shaders ─────────────────────────────
const COMMON_WGSL = /* wgsl */`
struct DesertU {
  dims: vec4f,   // half width, half depth, corner radius, slab bottom y
  wind: vec4f,   // travel dir x, z, ripple cycles per unit, ripple slope
  tint: vec4f,   // glint tint (linear rgb), sparkle strength
  sss: vec4f,    // subsurface colour (linear), strength
  haze: vec4f,   // grazing sheen colour (linear), unused
  misc: vec4f,   // x: drift speed, y: crest facet blend, z: grain strength, w: sheen strength
  surf: vec4f,   // x: glint cell share, y: dry specular, z: roughness, w unused
};
@group(1) @binding(0) var<uniform> DU: DesertU;

fn dgHashI(c: vec2i) -> f32 {
  var h: u32 = bitcast<u32>(c.x) * 1664525u + bitcast<u32>(c.y) * 1013904223u + 12345u;
  h = h ^ (h >> 16u);
  h = h * 2246822519u;
  h = h ^ (h >> 13u);
  h = h * 3266489917u;
  h = h ^ (h >> 16u);
  return f32(h) * (1.0 / 4294967296.0);
}
fn dgNoise(p: vec2f) -> f32 {
  let i = vec2i(floor(p));
  let fr = fract(p);
  let u = fr * fr * (vec2f(3.0) - 2.0 * fr);
  let a = dgHashI(i);
  let b = dgHashI(i + vec2i(1, 0));
  let c = dgHashI(i + vec2i(0, 1));
  let d = dgHashI(i + vec2i(1, 1));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
fn dgRR(p: vec2f, hs: vec2f, r: f32) -> f32 {
  let qq = abs(p) - (hs - vec2f(r));
  return length(max(qq, vec2f(0.0))) + min(max(qq.x, qq.y), 0.0) - r;
}
`;

const SAND_WGSL = /* wgsl */`
struct SOut {
  @builtin(position) pos: vec4f,
  @location(0) wp: vec3f,
  @location(1) nrm: vec3f,
  @location(2) mk: vec2f,    // crest mask, slip-face flag
  @location(3) alb: vec3f,
};
@vertex fn vs_sand(@location(0) p: vec3f, @location(1) n: vec3f, @location(2) uv: vec2f, @location(3) col: vec3f) -> SOut {
  var o: SOut;
  o.wp = p;
  o.nrm = n;
  o.mk = uv;
  o.alb = col;
  o.pos = F.viewProj * vec4f(p, 1.0);
  return o;
}

// one octave of screen-sized grains: world-anchored hash cells whose size stays near px device pixels.
// Two neighbouring power-of-two cell sizes are crossfaded so nothing pops while the camera zooms.
// returns (speckle -0.5..0.5, slope x, slope z, rare-grain flag -1 dark .. +1 bright)
fn dgGrainCell(q: vec2f, cs: f32, seed: i32) -> vec4f {
  let c = vec2i(floor(q / cs)) + vec2i(seed * 7919, seed * 104729);
  let h0 = dgHashI(c);
  let h1 = dgHashI(c + vec2i(37, 11));
  let h2 = dgHashI(c + vec2i(5, 83));
  let h3 = dgHashI(c + vec2i(61, 29));
  let rare = select(0.0, -1.0, h3 < 0.07) + select(0.0, 1.0, h3 > 0.955);
  return vec4f(h0 - 0.5, h1 - 0.5, h2 - 0.5, rare);
}
fn dgGrain(q: vec2f, fwp: f32, px: f32, seed: i32) -> vec4f {
  let lf = log2(max(fwp * px, 1e-7));
  let l0 = ceil(lf);
  let t = fract(lf);
  let a = dgGrainCell(q, exp2(l0), seed);
  let b = dgGrainCell(q, exp2(l0 + 1.0), seed + 3);
  return mix(a, b, t);
}
fn dgSoft(q: vec2f, fwp: f32, px: f32, seed: f32) -> f32 {
  let lf = log2(max(fwp * px, 1e-7));
  let l0 = ceil(lf);
  let t = fract(lf);
  let a = dgNoise(q / exp2(l0) + vec2f(seed * 17.3, seed * 5.1));
  let b = dgNoise(q / exp2(l0 + 1.0) + vec2f(seed * 3.7, seed * 11.9));
  return mix(a, b, t) - 0.5;
}

@fragment fn fs_sand(v: SOut) -> @location(0) vec4f {
  let wd = normalize(DU.wind.xy);
  let sd = vec2f(-wd.y, wd.x);
  let q = v.wp.xz;
  // wind ripples: wavelength drifts, lines bend, fork and break off in patches (never a ruled grid)
  let warp = dgNoise(q * 4.0 + vec2f(3.7, 1.1)) * 1.6 + dgNoise(q * 11.0) * 0.55 + dgNoise(q * 27.0 + vec2f(1.3, 8.2)) * 0.18;
  let lamv = 1.0 + 0.22 * (dgNoise(q * 1.7 + vec2f(5.0, 2.0)) - 0.5);
  let ph = dot(q, wd) * DU.wind.z * lamv + warp + 0.55 * sin(dot(q, sd) * 6.0 + warp * 1.3);
  // all derivatives first (uniform control flow)
  let fw = fwidth(ph);
  let dpx = dpdx(v.wp);
  let dpy = dpdy(v.wp);
  // world units per device pixel: geometric mean of the two screen axes (oblique views stay fine-grained)
  let fwp = max(sqrt(length(dpx) * length(dpy)), 1e-6);

  let Vd = normalize(F.camPos.xyz - v.wp);
  let ng = normalize(v.nrm);
  let crest = sat(v.mk.x);
  let slip = sat(v.mk.y);
  let cx = cross(dpx, dpy);
  var nf = cx / max(length(cx), 1e-12);
  nf = select(nf, -nf, dot(nf, ng) < 0.0);
  var N = normalize(mix(ng, nf, crest * DU.misc.y));

  // ripple slope: gentle stoss, steep lee, wrapped smoothly
  let f = fract(ph);
  let dprof = 1.43 - 4.76 * (smoothstep(0.62, 0.72, f) - smoothstep(0.93, 1.0, f));
  let aa = sat(1.0 - fw * 3.2);
  let gentle = sat((ng.y - 0.62) / 0.26);
  // ripple defects: lines end and restart along the crest direction, whole patches go flat
  let defect = smoothstep(0.18, 0.5, dgNoise(vec2f(dot(q, sd) * 16.0, floor(ph) * 0.73)));
  let rpatch = smoothstep(0.22, 0.62, dgNoise(q * 2.3 + vec2f(9.1, 2.3)));
  let rmask = (1.0 - slip) * (1.0 - crest * 0.9) * gentle * (0.25 + 0.75 * rpatch) * (0.35 + 0.65 * defect) * aa;
  let rg = wd * (dprof * DU.wind.w * rmask);
  N = normalize(N - vec3f(rg.x, 0.0, rg.y));

  // grains at three screen sizes (~2.5, 6 and 14 device px), world-anchored
  let g1 = dgGrain(q, fwp, 1.0, 1);
  let g2 = dgSoft(q, fwp, 2.6, 2.0);
  let g3 = dgSoft(q, fwp, 7.0, 3.0);
  let gs = DU.misc.z;
  // micro relief: every grain tilts the normal a little, so lit sand breaks into speckle
  N = normalize(N + vec3f(g1.y, 0.0, g1.z) * (0.26 * gs) + vec3f(g2, 0.0, -g2) * (0.1 * gs));

  // albedo: baked dune colour, then grain speckle, odd dark (lithic) and bright (quartz) grains,
  // windward faces a touch paler, troughs and ripple crests coarser/darker, grain-flow streaks down slip faces
  let windward = sat(dot(normalize(ng.xz + vec2f(1e-5)), -wd)) * sat((1.0 - ng.y) * 6.0);
  let ripAlb = (smoothstep(0.55, 0.7, f) - smoothstep(0.85, 1.0, f)) * rmask;
  let streak = (dgNoise(vec2f(dot(q, sd) * 70.0, dot(q, wd) * 6.0)) - 0.5) * 0.05 * slip;
  var alb = 1.0 + gs * (g1.x * 0.08 + g2 * 0.06 + g3 * 0.05) + streak + windward * 0.035 - ripAlb * 0.045;
  alb += gs * (select(0.0, -0.16, g1.w < -0.5) + select(0.0, 0.12, g1.w > 0.5));
  let base = v.alb * max(alb, 0.2);

  let sh = shadowAt(v.wp, ng, v.pos.xy);
  var s: Surf;
  // dry matte grains: almost no smooth specular lobe (that is what made it read as clay/plastic)
  s.base = base; s.rough = DU.surf.z; s.metal = 0.0; s.cc = 0.0; s.ccr = 0.1; s.spec = DU.surf.y;
  var c = shadeLit(v.wp, N, Vd, s, sh);

  let L = normalize(F.sunDir.xyz);
  let nl = dot(N, L);
  let nv = sat(dot(N, Vd));
  // dry sheen: a soft, broad brightening toward grazing view (fuzzy, like a velvet lobe), not a highlight
  let graze = pow(1.0 - nv, 3.0) * sat(nl + 0.25) * mix(0.25, 1.0, sh);
  // backscatter: rough grains brighten when the view lines up with the sun (opposition surge)
  let back = pow(sat(dot(Vd, L)), 5.0) * sat(nl) * sh;
  c += mix(base, vec3f(dot(base, vec3f(0.33))) * 1.4, 0.35) * F.sunColor.rgb * (graze * 0.11 + back * 0.12);

  // subsurface: warm light carried through the grains around the terminator and through thin crests
  let wrapT = sat((nl + 0.45) / 1.45) - sat(nl);
  let backL = pow(sat(dot(-Vd, L)), 4.0);
  c += DU.sss.rgb * base * F.sunColor.rgb * DU.sss.w * (wrapT * 0.16 * mix(0.35, 1.0, sh) + backL * crest * 0.35 * mix(0.45, 1.0, sh));

  // grain glints: one mirror-facet grain in a share of screen-sized cells flashes when its facet
  // reflects the sun into the eye; cells are world-anchored so glints crawl and flicker as the camera moves
  let Hh = normalize(L + Vd);
  var gl = 0.0;
  for (var k = 0; k < 2; k++) {
    let px = select(2.2, 3.6, k == 1);
    let lf = log2(max(fwp * px, 1e-7));
    let cs = exp2(ceil(lf));
    let gq = q / cs + vec2f(f32(k) * 0.37, f32(k) * 0.71);
    let cell = vec2i(floor(gq)) + vec2i(k * 4099, 0);
    let on = step(dgHashI(cell + vec2i(3, 7)), DU.surf.x);
    let jit = vec3f(dgHashI(cell + vec2i(17, 59)), dgHashI(cell + vec2i(91, 23)), dgHashI(cell + vec2i(41, 5))) - vec3f(0.5);
    let m = normalize(ng + jit * vec3f(1.3, 0.6, 1.3));
    let a = sat(dot(m, Hh));
    let spec = smoothstep(0.975, 0.999, a);
    let o = vec2f(0.25) + 0.5 * vec2f(dgHashI(cell + vec2i(7, 3)), dgHashI(cell + vec2i(29, 13)));
    let d = fract(gq) - o;
    let rad = 0.2;
    gl += on * spec * exp(-dot(d, d) / (rad * rad)) * select(1.0, 0.6, k == 1);
  }
  c += F.sunColor.rgb * DU.tint.rgb * gl * sat(nl * 3.0) * sh * DU.tint.w * 1.4;
  // optional coloured grazing sheen (glassy volcanic grains): a broad lobe toward grazing view, lit side only
  c += DU.haze.rgb * F.sunColor.rgb * pow(1.0 - nv, 4.0) * sat(nl + 0.35) * mix(0.3, 1.0, sh) * DU.misc.w;

  return vec4f(fogMix(c, v.wp), 1.0);
}
`;

// ───────────────────────────── blown sand (shared with 검은사막) ─────────────────────────────
// Physical blown sand, not a glow: small alpha-blended, sun-lit grains (no additive blending, kept under the
// bloom threshold) simulated in the vertex shader from frame time, all carried in ONE wind direction:
//  · saltation streaks — grains hopping a few mm above the sand, motion-streaked along their flight,
//  · spindrift — grains peeling off the dune crests, lifting a little and trailing downwind over the lee,
//  · thin low dust sheets skimming the surface,
// with gust waves that travel across the block downwind (density and lift rise inside a gust).
const SANDWIND_WGSL = /* wgsl */`
struct WindU {
  dims: vec4f,   // half width, half depth, corner radius, slab bottom y
  wind: vec4f,   // dir x, dir z, strength, speed
  col: vec4f,    // grain colour (linear), glint share
  hm: vec4f,     // heightmap origin x, z, cell size, n
  misc: vec4f,   // lift scale, shade floor, sheet strength, glint strength
  ext: vec4f,    // area centre x, z (0, 0 for the block), unused, unused
};
@group(1) @binding(0) var<uniform> W: WindU;
@group(1) @binding(1) var<storage, read> HM: array<vec2f>;   // (world y of the sand, crest mask)
@group(1) @binding(2) var<storage, read> PT: array<vec4f>;   // (spawn x, spawn z, kind, random)

fn swH(a: u32) -> f32 {
  var h = a * 747796405u + 2891336453u;
  h = ((h >> ((h >> 28u) + 4u)) ^ h) * 277803737u;
  h = (h >> 22u) ^ h;
  return f32(h) * (1.0 / 4294967296.0);
}
fn swH2(a: u32, b: u32) -> f32 { return swH(a * 9781u + b * 6271u + 17u); }
fn swRR(p: vec2f) -> f32 {
  let qq = abs(p - W.ext.xy) - (W.dims.xy - vec2f(W.dims.z));
  return length(max(qq, vec2f(0.0))) + min(max(qq.x, qq.y), 0.0) - W.dims.z;
}
fn swGround(p: vec2f) -> vec2f {
  let n = i32(W.hm.w);
  let g = clamp((p - W.hm.xy) / W.hm.z, vec2f(0.0), vec2f(f32(n - 1) - 0.001));
  let i = vec2i(floor(g));
  let f = g - floor(g);
  let k = i.y * n + i.x;
  return mix(mix(HM[k], HM[k + 1], f.x), mix(HM[k + n], HM[k + n + 1], f.x), f.y);
}
// gust wave: bands of stronger wind sweeping downwind across the block
fn swGust(p: vec2f, t: f32) -> f32 {
  let wd = W.wind.xy;
  let sd = vec2f(-wd.y, wd.x);
  let ph = dot(p, wd) * 2.6 - t * 1.5 + 1.2 * sin(dot(p, sd) * 1.9 + t * 0.21) + 0.6 * sin(dot(p, sd) * 4.3 - t * 0.37);
  return smoothstep(0.25, 0.95, 0.5 + 0.5 * sin(ph));
}

struct PState { p: vec3f, a: f32 };
// position of particle id at time t (kind: 0 saltation, 1 spindrift, 2 dust sheet)
fn swState(id: u32, pt: vec4f, t: f32) -> PState {
  let kind = i32(pt.z + 0.5);
  let wd = W.wind.xy;
  let sd = vec2f(-wd.y, wd.x);
  let h = pt.w;
  var life = 1.7 + 0.9 * h;
  var speed = 0.20 + 0.10 * h;
  if (kind == 1) { life = 1.25 + 0.7 * h; speed = 0.26 + 0.10 * h; }
  if (kind == 2) { life = 3.2 + 1.2 * h; speed = 0.16 + 0.05 * h; }
  speed *= W.wind.w;
  let cyc = t / life + h * 7.31;
  let c = u32(floor(cyc));
  let a = fract(cyc);
  let r1 = swH2(id, c * 3u + 1u);
  let r2 = swH2(id, c * 3u + 2u);
  let r3 = swH2(id, c * 3u + 3u);
  var s: PState;
  s.a = a;
  if (kind == 1) {
    // spindrift: shed from a crest point (jittered along the crest), lifts a little, trails over the lee
    let sp = pt.xy + sd * (r1 - 0.5) * 0.09 + wd * (r2 - 0.5) * 0.015;
    let g0 = swGround(sp).x;
    let xz = sp + wd * speed * life * a + sd * (r3 - 0.5) * 0.06 * a;
    let lift = (0.018 + 0.04 * r2) * W.misc.x * (0.6 + 0.8 * swGust(sp, t));
    let yr = g0 + 0.004 + lift * a * (1.7 - a);
    s.p = vec3f(xz.x, max(yr, swGround(xz).x + 0.003), xz.y);
    return s;
  }
  // saltation / sheet: a fresh random start on the sand each cycle
  let sp = W.ext.xy + vec2f((r1 * 2.0 - 1.0) * W.dims.x, (r2 * 2.0 - 1.0) * W.dims.y);
  let xz = sp + wd * speed * life * a + sd * 0.01 * sin(a * 6.0 + h * 20.0);
  let gr = swGround(xz).x;
  if (kind == 2) {
    s.p = vec3f(xz.x, gr + 0.004 + 0.01 * r3, xz.y);
    return s;
  }
  // a few skewed hops per life (steep launch, long low descent)
  let hp = fract(a * (2.0 + floor(r3 * 3.0)) + h);
  let hop = (0.003 + 0.010 * r3) * W.misc.x * pow(hp, 0.45) * (1.0 - hp) * 2.6;
  s.p = vec3f(xz.x, gr + 0.0015 + hop, xz.y);
  return s;
}

struct WOut {
  @builtin(position) pos: vec4f,
  @location(0) wp: vec3f,
  @location(1) uv: vec2f,
  @location(2) @interpolate(flat) aw: vec2f,   // alpha, glint
  @location(3) @interpolate(flat) kind: f32,
};
@vertex fn vs_wind(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> WOut {
  var o: WOut;
  let pt = PT[ii];
  let kind = i32(pt.z + 0.5);
  let t = F.camPos.w;
  let s0 = swState(ii, pt, t);
  let s1 = swState(ii, pt, t + 0.03);
  var T = s1.p - s0.p;
  if (dot(T, T) < 1e-10 || s1.a < s0.a) { T = vec3f(W.wind.x, 0.0, W.wind.y); }
  T = normalize(T);
  let P = s0.p;
  let toEye = F.camPos.xyz - P;
  let dist = length(toEye);
  var B = cross(T, toEye / dist);
  B = B / max(length(B), 1e-5);
  // sizes (world): long thin streaks; floor them at ~1.3 device px wide and keep coverage constant
  let pix = dist * 2.0 / (F.proj[1][1] * F.viewport.y);
  let g = swGust(P.xz, t);
  var len = 0.024 + 0.03 * pt.w;
  var wid = 0.002;
  var al = 0.62 * (0.25 + 0.75 * g);
  if (kind == 1) { len = 0.026 + 0.03 * pt.w; wid = 0.003; al = 0.5 * (0.2 + 0.8 * g); }
  if (kind == 2) { len = 0.18 + 0.12 * pt.w; wid = 0.035; al = 0.09 * W.misc.z * (0.3 + 0.7 * g); }
  len *= 0.75 + 0.5 * g;
  let w2 = max(wid, pix * 1.3);
  al *= wid / w2;
  len = max(len, pix * 4.0);
  // life fade, footprint rim fade
  al *= smoothstep(0.0, 0.12, s0.a) * (1.0 - smoothstep(0.72, 1.0, s0.a));
  // fade on both ends of the streak, so tails never overhang the block edge
  al *= 1.0 - smoothstep(-0.07, -0.005, max(swRR(P.xz), swRR(P.xz - T.xz * len)));
  al *= W.wind.z;
  let corner = array<vec2f, 6>(vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, 1.0));
  let cv = corner[vi];
  let wp = P + T * (len * 0.5 * (cv.x - 1.0)) + B * (w2 * 0.5 * cv.y);
  o.wp = wp;
  o.uv = cv;
  let gl = select(0.0, 1.0, swH(ii * 13u + 5u) < W.col.w && kind == 0);
  o.aw = vec2f(al, gl);
  o.kind = f32(kind);
  o.pos = F.viewProj * vec4f(wp, 1.0);
  return o;
}

@fragment fn fs_wind(v: WOut) -> @location(0) vec4f {
  // streak profile: bright head, tapering motion tail
  let u = v.uv.x;
  let along = smoothstep(-1.0, 0.55, u) * (1.0 - smoothstep(0.78, 1.0, u)) * mix(0.35, 1.0, u * 0.5 + 0.5);
  let across = pow(sat(1.0 - v.uv.y * v.uv.y), 1.5);
  var a = v.aw.x * along * across;
  // soft where it meets sand or rock
  let sceneD = linDepth(opaqueDepthAt(v.pos.xy));
  let selfD = linDepth(v.pos.z);
  a *= sat((sceneD - selfD) / 0.008);
  a = clamp(a, 0.0, 0.85);
  if (a < 0.002) { discard; }
  // sun-lit grains, same hue as the sand: lit side warm, in the dune shadow much darker
  let up = vec3f(0.0, 1.0, 0.0);
  let L = normalize(F.sunDir.xyz);
  let Vd = normalize(F.camPos.xyz - v.wp);
  let sh = shadowAt(v.wp, up, v.pos.xy);
  let fwd = pow(sat(dot(-Vd, L)), 6.0);
  var col = W.col.rgb * (F.sunColor.rgb * (0.30 + 0.22 * fwd) * mix(W.misc.y, 1.0, sh) + irradiance(up) * 0.3);
  // occasional mineral glint on a tumbling grain (a specular flash, still under the bloom threshold)
  let tw = pow(sat(sin(F.camPos.w * 9.0 + v.wp.x * 140.0 + v.wp.z * 97.0)), 24.0);
  col += F.sunColor.rgb * 0.12 * W.misc.w * v.aw.y * tw * sh;
  col = min(fogMix(col, v.wp), vec3f(0.95));
  return vec4f(col * a, a);
}
`;

/**
 * Blown sand for a dune block. cfg: { hw, hd, r, base, height(x, z) (above base), crest(x, z) 0..1 (where sand
 * is shed), wind (radians), color (linear rgb of the grains), glintShare, glint, lift, shadeFloor, sheets,
 * strength, speed, seed, counts: {salt, plume, sheet}, label,
 * cx, cz (area centre, default 0), nh (heightmap resolution, default 129), tries (spindrift source attempts, 400000),
 * crestMap (false: weight spindrift sources by the heightmap's crest channel instead of calling crest()) }.
 * Returns { ready, draw(ctx), setStrength(v), dispose() }. draw() belongs inside scene.onTransparent.
 */
export function createSandWind(engine, cfg) {
  const dev = engine.device, label = cfg.label || 'sand-wind';
  const NH = cfg.nh ?? 129, hw = cfg.hw, hd = cfg.hd, cx = cfg.cx ?? 0, cz = cfg.cz ?? 0;
  const cell = (2 * Math.max(hw, hd)) / (NH - 1), ox = cx - Math.max(hw, hd), oz = cz - Math.max(hw, hd);
  const hm = new Float32Array(NH * NH * 2);
  for (let j = 0; j < NH; j++) for (let i = 0; i < NH; i++) {
    const x = ox + i * cell, z = oz + j * cell, k = (j * NH + i) * 2;
    hm[k] = cfg.base + cfg.height(x, z); hm[k + 1] = cfg.crest(x, z);
  }
  let s = (cfg.seed ?? 9) * 2654435761 >>> 0;
  const rand = () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const cnt = { salt: 2600, plume: 2400, sheet: 110, ...(cfg.counts || {}) };
  // crestMap: take the spindrift weight from the heightmap's crest channel (nearest cell) instead of cfg.crest — cheap for big areas
  const crestMap = cfg.crestMap ? (x, z) => { const i = Math.min(NH - 1, Math.max(0, Math.round((x - ox) / cell))), j = Math.min(NH - 1, Math.max(0, Math.round((z - oz) / cell))); return hm[(j * NH + i) * 2 + 1]; } : null;
  const pts = [];
  for (let i = 0; i < cnt.salt; i++) pts.push(0, 0, 0, rand());
  for (let i = 0; i < cnt.sheet; i++) pts.push(0, 0, 2, rand());
  // spindrift sources: rejection-sample crest points, weighted by the crest mask
  let tries = 0, placed = 0;
  while (placed < cnt.plume && tries < (cfg.tries ?? 400000)) {
    tries++;
    const x = cx + (rand() * 2 - 1) * hw, z = cz + (rand() * 2 - 1) * hd;
    if (rrSdf(x - cx, z - cz, hw, hd, cfg.r) > -0.05) continue;
    if (rand() > (crestMap ? crestMap(x, z) : cfg.crest(x, z))) continue;
    pts.push(x, z, 1, rand()); placed++;
  }
  const count = pts.length / 4;
  const S = GPUShaderStage, U = GPUBufferUsage;
  const ubuf = dev.createBuffer({ label, size: 96, usage: U.UNIFORM | U.COPY_DST });
  const hbuf = dev.createBuffer({ label: label + '-hm', size: hm.byteLength, usage: U.STORAGE | U.COPY_DST });
  const pbuf = dev.createBuffer({ label: label + '-pt', size: pts.length * 4, usage: U.STORAGE | U.COPY_DST });
  dev.queue.writeBuffer(hbuf, 0, hm);
  dev.queue.writeBuffer(pbuf, 0, new Float32Array(pts));
  const wa = cfg.wind, col = cfg.color;
  const u = new Float32Array([
    hw, hd, cfg.r, cfg.base,
    Math.cos(wa), Math.sin(wa), cfg.strength ?? 1, cfg.speed ?? 1,
    col[0], col[1], col[2], cfg.glintShare ?? 0,
    ox, oz, cell, NH,
    cfg.lift ?? 1, cfg.shadeFloor ?? 0.3, cfg.sheets ?? 1, cfg.glint ?? 0,
    cx, cz, 0, 0,
  ]);
  dev.queue.writeBuffer(ubuf, 0, u);
  const layout = dev.createBindGroupLayout({ label, entries: [
    { binding: 0, visibility: S.VERTEX | S.FRAGMENT, buffer: { type: 'uniform' } },
    { binding: 1, visibility: S.VERTEX, buffer: { type: 'read-only-storage' } },
    { binding: 2, visibility: S.VERTEX, buffer: { type: 'read-only-storage' } }] });
  const bg = dev.createBindGroup({ layout, entries: [
    { binding: 0, resource: { buffer: ubuf } }, { binding: 1, resource: { buffer: hbuf } }, { binding: 2, resource: { buffer: pbuf } }] });
  let pipe = null, disposed = false;
  const report = (m) => { E.gpuErrors.push(label + ': ' + m); console.error('[' + label + '] ' + m); };
  const ready = (async () => {
    try {
      const m = dev.createShaderModule({ label, code: E.WGSL.frame + E.WGSL.trans + SANDWIND_WGSL });
      const info = await m.getCompilationInfo();
      let bad = false;
      for (const x of info.messages) { const t = `wgsl ${x.type} L${x.lineNum}:${x.linePos} ${x.message}`; if (x.type === 'error') { bad = true; report(t); } else console.warn('[' + label + '] ' + t); }
      if (bad) return false;
      dev.pushErrorScope('validation');
      let p = null;
      try {
        p = await dev.createRenderPipelineAsync({
          label,
          layout: dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.frame, layout, engine.layouts.trans] }),
          vertex: { module: m, entryPoint: 'vs_wind', buffers: [] },
          fragment: { module: m, entryPoint: 'fs_wind', targets: [{ format: engine.formats.color, blend: {
            color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },     // premultiplied alpha (not additive)
            alpha: { srcFactor: 'zero', dstFactor: 'one', operation: 'add' } } }] },
          primitive: { cullMode: 'none' },
          depthStencil: { format: engine.formats.depth, depthWriteEnabled: false, depthCompare: 'less' },
          multisample: { count: engine.formats.sampleCount },
        });
      } catch (e) { report('pipeline ' + (e.message || e)); }
      const err = await dev.popErrorScope();
      if (err) { report('pipeline ' + err.message); return false; }
      if (!p || disposed) return false;
      pipe = p;
      return true;
    } catch (e) { report(e.message || String(e)); return false; }
  })();
  const draw = (ctx) => {
    if (!pipe || disposed || u[6] <= 0) return;
    const p = ctx.pass;
    p.setPipeline(pipe);
    p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, bg); p.setBindGroup(2, ctx.bindGroups.trans);
    p.draw(6, count);
  };
  const setStrength = (v) => { u[6] = Math.max(0, +v || 0); if (!disposed) dev.queue.writeBuffer(ubuf, 0, u); };
  const dispose = () => { if (disposed) return; disposed = true; ubuf.destroy(); hbuf.destroy(); pbuf.destroy(); };
  return { ready, draw, setStrength, dispose, count };
}

// ───────────────────────────── createDesertGold ─────────────────────────────
/**
 * Build the golden desert diorama into `scene`.
 * opts: palette (partial DESERT_GOLD_PALETTE), seed (5), wind (travel direction in radians, -0.35),
 *       haze (drifting sand 0..1.5, default 1), sparkle (grain glints 0..2, default 1), subsurface (default 1),
 *       ripples (slope scale, default 1), rocks (true), floor (true), environment (true)
 *       extended (false): the same world without the block-only parts, for scenes/desert-gold-extended.js —
 *         no floor (and its contact shadow), no side cut / bottom cap, no proxy surface. The caller then supplies
 *         sandMesh({dunes, pal, rockDefs}) → the (larger) sand surface drawn by this block's own sand shader, which
 *         this block also draws into the key-light shadow map (sunk 3 mm, as the proxy), and windArea({dunes, pal})
 *         → createSandWind overrides (cx, cz, hw, hd, r, height, crest, counts, nh) so the blown sand covers it.
 *         Individual switches: skirt, proxy (each true unless extended).
 * Returns { update(t, dt), dispose(), setHaze(v), setSparkle(v), items, ready, dims, dunes, pal, rockDefs, windAngle, wind }.
 */
export function createDesertGold(engine, scene, opts = {}) {
  const pal = { ...DESERT_GOLD_PALETTE, ...(opts.palette || {}) };
  const D = DESERT_GOLD_DIMS, base = D.base, seed = opts.seed ?? 5;
  const windAngle = opts.wind ?? -0.35;
  const dunes = makeDunes(seed, windAngle);
  const rng = E.makeNoise(seed + 41);

  // rocks first: their footprint darkens the sand around them
  const rockDefs = opts.rocks === false ? [] : DESERT_GOLD_ROCKS.map(([x, z, rad, h], i) => {
    let g0 = dunes.height(x, z);
    for (let a = 0; a < 12; a++) g0 = Math.min(g0, dunes.height(x + Math.cos(a * 0.5236) * rad, z + Math.sin(a * 0.5236) * rad));
    return { x, z, rad, h, i, g0, reach: rad * 0.95 };
  });
  const ext = !!opts.extended;
  const want = (k) => (opts[k] !== undefined ? opts[k] !== false : !ext);
  const geo = ext && opts.sandMesh ? null : buildGeometry(dunes, pal, rockDefs);
  const sandMesh = geo ? geo.sand : opts.sandMesh({ dunes, pal, rockDefs });

  const items = [];
  const add = (m, mat, tr) => { const it = scene.add(m, mat, tr); items.push(it); return it; };
  if (opts.environment !== false) scene.setEnvironment(DESERT_GOLD_ENV);
  if (opts.floor !== undefined ? opts.floor !== false : !ext) add(E.plane({ width: 240, depth: 240 }), { color: pal.floor, roughness: 0.94, castShadow: false });
  if (geo && want('proxy')) add(geo.proxy, { color: '#FFFFFF', roughness: 0.9, specular: 0.45 });
  if (geo && want('skirt')) add(geo.skirt, { color: '#FFFFFF', roughness: 0.92, specular: 0.4 });
  const shadowSand = !(geo && want('proxy'));   // no proxy: the sand surface itself casts the dune shadows
  for (const rk of rockDefs) {
    const m = buildRock(rng, rk.i, rk.rad, rk.h + (rk.g0 < dunes.height(rk.x, rk.z) ? dunes.height(rk.x, rk.z) - rk.g0 : 0), pal);
    add(m, { color: '#FFFFFF', roughness: 0.86, specular: 0.5 }, { position: [rk.x, base + rk.g0, rk.z], rotation: [0, rk.i * 1.7 + 0.4, 0] });
  }

  // ── GPU resources ──
  const dev = engine.device;
  const ubuf = dev.createBuffer({ label: 'desert-gold', size: 112, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const sssC = E.color(pal.sss), hazeC = E.color(pal.haze);
  const u = new Float32Array([
    D.slab.width / 2, D.slab.depth / 2, D.slab.radius, base,
    Math.cos(windAngle), Math.sin(windAngle), 46, 0.085 * (opts.ripples ?? 1),
    1, 0.96, 0.9, opts.sparkle ?? 1,
    sssC[0], sssC[1], sssC[2], opts.subsurface ?? 1,
    hazeC[0], hazeC[1], hazeC[2], 0,
    opts.drift ?? 1, 0.0, opts.grain ?? 1, 0,
    0.16, 0.06, 1.0, 0,
  ]);
  dev.queue.writeBuffer(ubuf, 0, u);
  const S = GPUShaderStage;
  const layout1 = dev.createBindGroupLayout({ label: 'desert-gold', entries: [{ binding: 0, visibility: S.VERTEX | S.FRAGMENT, buffer: { type: 'uniform' } }] });
  const bg1 = dev.createBindGroup({ layout: layout1, entries: [{ binding: 0, resource: { buffer: ubuf } }] });

  // blown sand: saltation streaks, spindrift off the crests, thin dust sheets (alpha-blended, sun-lit)
  const wind = createSandWind(engine, {
    label: 'desert-gold-wind', hw: D.slab.width / 2, hd: D.slab.depth / 2, r: D.slab.radius, base,
    height: dunes.height, crest: (x, z) => { const s = dunes.sample(x, z); return Math.min(1, s.crest * 1.3) * Math.min(1, (s.y - D.trough) / 0.09); },
    wind: windAngle, color: E.color(pal.haze), strength: opts.haze ?? 1, speed: opts.drift ?? 1, seed: seed + 3,
    shadeFloor: 0.22, glintShare: 0.03, glint: 0.6,
    ...(ext && opts.windArea ? opts.windArea({ dunes, pal }) : {}),
  });
  let sandPipe = null, shadowPipe = null, disposed = false;
  const report = (m) => { E.gpuErrors.push('desert-gold: ' + m); console.error('[desert-gold] ' + m); };
  const compile = async (label, code, desc) => {
    const m = dev.createShaderModule({ label, code });
    const info = await m.getCompilationInfo();
    let bad = false;
    for (const x of info.messages) { const s = `${label} wgsl ${x.type} L${x.lineNum}:${x.linePos} ${x.message}`; if (x.type === 'error') { bad = true; report(s); } else console.warn('[desert-gold] ' + s); }
    if (bad) return null;
    dev.pushErrorScope('validation');
    let p = null;
    try { p = await dev.createRenderPipelineAsync(desc(m)); } catch (e) { report(label + ' pipeline ' + (e.message || e)); }
    const err = await dev.popErrorScope();
    if (err) { report(label + ' pipeline ' + err.message); return null; }
    return p;
  };
  const ms = { count: engine.formats.sampleCount };
  const ready = (async () => {
    const [sp, shp] = await Promise.all([
      compile('desert-gold-sand', E.WGSL.frame + COMMON_WGSL + SAND_WGSL, (m) => ({
        label: 'desert-gold-sand',
        layout: dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.frame, layout1] }),
        vertex: { module: m, entryPoint: 'vs_sand', buffers: [E.VERTEX_LAYOUT] },
        fragment: { module: m, entryPoint: 'fs_sand', targets: [{ format: engine.formats.color }] },
        primitive: { cullMode: 'back' },
        depthStencil: { format: engine.formats.depth, depthWriteEnabled: true, depthCompare: 'less' },
        multisample: ms,
      })),
      shadowSand ? compile('desert-gold-shadow', E.WGSL.frameStruct + /* wgsl */`
@vertex fn vs_sh(@location(0) p: vec3f) -> @builtin(position) vec4f { return F.lightViewProj * vec4f(p - vec3f(0.0, 0.003, 0.0), 1.0); }`, (m) => ({
        label: 'desert-gold-shadow',
        layout: dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.shadowFrame] }),
        vertex: { module: m, entryPoint: 'vs_sh', buffers: [{ arrayStride: 44, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }] }] },
        primitive: { cullMode: 'none' },
        depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'less', depthBias: 2, depthBiasSlopeScale: 2.0 },
      })) : null,
    ]);
    if (disposed) return false;
    sandPipe = sp; shadowPipe = shp;
    const wOk = await wind.ready;
    scene.changed();
    return !!(sp && wOk && (!shadowSand || shp));
  })();

  const prevO = scene.onOpaque, prevT = scene.onTransparent, prevS = scene.onShadow;
  const onShadow = (ctx) => {
    if (prevS) prevS(ctx);
    if (!shadowPipe || disposed) return;
    const p = ctx.pass, g = engine.upload(sandMesh);
    p.setPipeline(shadowPipe); p.setBindGroup(0, ctx.bindGroups.shadowFrame);
    p.setVertexBuffer(0, g.vb); p.setIndexBuffer(g.ib, 'uint32'); p.drawIndexed(g.count);
  };
  const onOpaque = (ctx) => {
    if (prevO) prevO(ctx);
    if (!sandPipe || disposed) return;
    const p = ctx.pass, g = engine.upload(sandMesh);
    p.setPipeline(sandPipe);
    p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, bg1);
    p.setVertexBuffer(0, g.vb); p.setIndexBuffer(g.ib, 'uint32'); p.drawIndexed(g.count);
  };
  const onTransparent = (ctx) => {
    if (prevT) prevT(ctx);
    if (!disposed) wind.draw(ctx);
  };
  scene.onOpaque = onOpaque; scene.onTransparent = onTransparent;
  if (shadowSand) scene.onShadow = onShadow;

  const write = () => { if (!disposed) { dev.queue.writeBuffer(ubuf, 0, u); scene.changed(); } };
  const setHaze = (v) => { wind.setStrength(v); scene.changed(); };
  const setSparkle = (v) => { u[11] = Math.max(0, +v || 0); write(); };
  // the haze animates from the frame time; nothing to step on the CPU
  const update = () => { };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    for (const it of items) scene.remove(it);
    if (scene.onOpaque === onOpaque) scene.onOpaque = prevO || null;
    if (scene.onTransparent === onTransparent) scene.onTransparent = prevT || null;
    if (shadowSand && scene.onShadow === onShadow) scene.onShadow = prevS || null;
    ubuf.destroy();
    wind.dispose();
    scene.changed();
  };

  return { update, dispose, setHaze, setSparkle, items, ready, dims: D, dunes, pal, rockDefs, windAngle, wind, sandMesh };
}

/** Internals for offline checks (no GPU needed). */
export const _desertGoldInternal = { makeDunes, buildGeometry, buildRock, makeSandColor, rrSdf, rawMesh, orient, COMMON_WGSL, SAND_WGSL, SANDWIND_WGSL };
