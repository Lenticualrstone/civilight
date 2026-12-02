// Civilight 3D prototype — biome preset "주상절리 절벽" (columnar basalt cliffs in a heavy sea).
// The same shallow rounded-square footprint as the coast (no plinth): the back half is a plateau of packed hexagonal
// basalt columns that ends in a sheer cliff, then steps down in broken columns to a wave-washed platform and submerged
// stumps. A share of the columns is aqua glass (transmissive hexagonal prisms, standing in clusters among the basalt).
// The sea reuses the coast water (CoastSim + WATER_WGSL from coast.js) with a strong swell; sets of large waves are
// launched from the open-sea side, run up the platform, break into foam and throw spray (GPU particle bursts) where
// they hit the columns.
//
//   import { createBasaltCliffs, BASALT_DIMS } from './scenes/basalt-cliffs.js';
//   const bc = createBasaltCliffs(engine, scene, { surf: 1, glass: 0.08 });
//   // pointer: bc.onPointer(pointerEvent, viewport) -> true when it hit the water
//   bc.setSurf(0.6); bc.dispose();
//
// createBasaltCliffs wires scene.update (chained) unless opts.autoUpdate === false; then call bc.update(t, dt) yourself.
// Waves and spray animate only while the viewport renders; make it live (engine.focus(vp)) for continuous motion.

import * as E from '../engine.js';
import { CoastSim, COAST_DIMS, _coastInternal } from './coast.js';

const V = E.vec3;
const { buildGeometry, WATER_WGSL, rrSdf } = _coastInternal;

export const BASALT_DIMS = { ...COAST_DIMS, cliff: 1.18, col: 0.072 };

export const BASALT_PALETTE = {
  water: '#2A78A0', shallow: '#3C8FA8', foam: '#F4F6F6',
  sand: '#3A3B40', wetSand: '#2A2B30', seabed: '#4E5560', deepBed: '#2C4656', grass: '#5E6B4A', rock: '#3A3C42', cut: '#2B2D33',
  basalt: '#3B3D44', basaltTop: '#565961', wet: '#24262B', algae: '#3E4A33', moss: '#55603F',
  soil: '#4A4236', grass: '#7C7F52', grassDry: '#A69A6C', grassDead: '#8A7A5E',   // sparse, wind-bleached steppe turf on top
  glass: '#D2FBF6', glassDeep: '#38CFC6', glassCore: '#2A8E8C',
  spray: '#EEF3F5',
};

// stormy overcast, low cold light from the open sea side
export const BASALT_ENV = {
  skyTop: '#1C2833', skyHorizon: '#56636F', ground: '#141A20',
  sunDir: V.norm([0.35, 0.55, 0.75]), sunColor: '#E4ECF4', sunIntensity: 3.4, softbox: 1.0, ambient: 1.35,
  fog: 0.03, fogColor: '#3A4652',
};

// ───────────────────────────── helpers ─────────────────────────────
const cl = (x) => Math.max(0, Math.min(1, x));
const sm = (a, b, x) => { const t = cl((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const toHex = (rgb) => '#' + rgb.map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')).join('');
const shadeHex = (a, k) => toHex(E.hexToSrgb(a).map((v) => v * k));

// ───────────────────────────── shape: shoreline, sea floor, column field ─────────────────────────────
function makeShape(seed) {
  const n = E.makeNoise(seed);
  const D = BASALT_DIMS, { level, seaDepth } = D;
  // signed distance-ish to the cliff foot: < 0 land (back), > 0 sea (front, toward the default camera)
  const coast = (x, z) => (0.45 * x + 0.9 * z) / 1.006 - 0.1 + 0.12 * n.fbm2(x * 1.3 + 7, z * 1.3, { octaves: 3 });
  const floor = (x, z) => {   // bed under the columns and the sea (y above the block bottom)
    const s = coast(x, z);
    if (s <= 0) return level - 0.1;
    return level - 0.06 - (seaDepth - 0.03) * (1 - Math.exp(-s * 2.6)) + 0.012 * n.fbm2(x * 3.4, z * 3.4, { octaves: 3 });
  };
  // column top for a column centred at (x, z) (null = no column there)
  const columnTop = (x, z, r) => {
    const s = coast(x, z), j = (r() - 0.5);
    if (s < -0.42) return D.cliff + 0.035 * n.fbm2(x * 2.2, z * 2.2, { octaves: 2 }) + 0.02 * j;            // plateau
    if (s < -0.24) {                                                                                         // cliff face: sheer, ragged lip
      const u = sm(-0.24, -0.42, s);
      return level + 0.22 + (D.cliff - level - 0.22) * Math.pow(u, 0.3) + 0.07 * j;
    }
    if (s < 0.12) {                                                                                          // stepped platform down to the sea
      const u = (0.12 - s) / 0.36;
      return level - 0.05 + 0.24 * Math.pow(u, 1.3) + 0.07 * j;
    }
    if (s < 0.42 && r() < 0.55 - (s - 0.12)) return level - 0.05 - 0.12 * (s - 0.12) / 0.3 + 0.05 * j;     // submerged stumps
    return null;
  };
  return { coast, height: floor, floor, columnTop, noise: n };
}

// hex grid (pointy-top axial): centre of cell (q, r) and the cell containing (x, z)
function hexCentre(q, r, R) { return [R * Math.sqrt(3) * (q + r / 2), R * 1.5 * r]; }
function hexCell(x, z, R) {
  const qf = (Math.sqrt(3) / 3 * x - z / 3) / R, rf = (2 / 3 * z) / R, sf = -qf - rf;
  let q = Math.round(qf), r = Math.round(rf); const s = Math.round(sf);
  const dq = Math.abs(q - qf), dr = Math.abs(r - rf), ds = Math.abs(s - sf);
  if (dq > dr && dq > ds) q = -r - s; else if (dr > ds) r = -q - s;
  return [q, r];
}

function buildColumns(shape, pal, seed, glassShare) {
  const D = BASALT_DIMS, R = D.col, { slab, level } = D;
  const hw = slab.width / 2, hd = slab.depth / 2, rr = slab.radius;
  const rng = E.makeNoise(seed + 211), rand = rng.rand;
  const cells = new Map(), basalt = [], glass = [], grassCols = [];
  const N = Math.ceil(hw / (R * 1.5)) + 3;
  const top = E.color(pal.basaltTop), wet = E.color(pal.wet), algae = E.color(pal.algae), moss = E.color(pal.moss), soil = E.color(pal.soil);
  // glass colonies: a few groves of glass columns (centre on the shore normal / along-shore axes, radius)
  const nrmS = [0.447, 0.894], alongS = [0.894, -0.447];
  const at = (s, u) => [nrmS[0] * (s + 0.1) + alongS[0] * u, nrmS[1] * (s + 0.1) + alongS[1] * u];
  const k = Math.sqrt(Math.max(0.2, glassShare / 0.08));
  const colonies = [[...at(-0.5, -0.3), 0.3 * k], [...at(-0.06, 0.42), 0.26 * k], [...at(-0.95, 0.55), 0.2 * k]];
  const inColony = (x, z) => colonies.reduce((m, [cx, cz, cr]) => Math.max(m, 1 - Math.hypot(x - cx, z - cz) / cr), 0);
  const column = (q, r, x, z, t, isGlass, lone) => {
    const rad = R * (0.9 + 0.04 * rand());
    // irregular hexagon: every corner a little in or out (real joints are never perfect)
    const shapeP = Array.from({ length: 6 }, (_, i) => { const a = Math.PI / 6 + i * Math.PI / 3 + (rand() - 0.5) * 0.08, kk = rad * (0.94 + 0.1 * rand()); return [Math.cos(a) * kk, Math.sin(a) * kk]; });
    const len = t, tilt = [(rand() - 0.5) * 0.03, (rand() - 0.5) * 0.03];
    const M = E.mat4.trs([x, len / 2, z], [-Math.PI / 2 + tilt[0], 0, tilt[1]]);
    cells.set(q + ',' + r, { x, z, top: t, glass: isGlass });
    if (isGlass) {
      const m = E.extrude(shapeP, { depth: len, bevel: Math.min(0.006, rad * 0.12), bevelSegments: 2 });
      // opaque core only below the waterline (the water shader sees only opaque surfaces); above it the column stays clear glass
      const cl = Math.min(len, level - 0.012);
      const core = cl > 0.02 ? E.transformMesh(E.extrude(shapeP.map(([a, b]) => [a * 0.82, b * 0.82]), { depth: cl, bevel: 0.003, bevelSegments: 1 }),
        E.mat4.trs([x, cl / 2, z], [-Math.PI / 2 + tilt[0], 0, tilt[1]])) : null;
      glass.push({ mesh: E.transformMesh(m, M), core, rad, top: t, x, z, lone });
      return;
    }
    const patch = rng.fbm2(x * 2.1 + 31, z * 2.1 - 9, { octaves: 2 });
    const plateau = t > D.cliff - 0.12;
    const steppe = plateau && rng.fbm2(x * 1.7 - 5, z * 1.7 + 3, { octaves: 3 }) > -0.12;
    if (steppe) grassCols.push({ x, z, top: t, rad, dense: cl(0.5 + rng.fbm2(x * 3.1, z * 3.1, { octaves: 2 })) });
    const tone = 0.8 + 0.35 * rand();
    const side = E.color(shadeHex(pal.basalt, tone));
    const capTone = mix3(top, wet, cl((level + 0.07 - t) / 0.08)).map((v) => v * (0.85 + 0.25 * rand()));
    let capC = mix3(capTone, plateau ? moss : algae, plateau ? 0.3 * cl(patch + 0.3) : 0.35 * sm(level + 0.08, level - 0.02, t));
    if (steppe) capC = mix3(soil, moss, 0.25 * rand()).map((v) => v * (0.85 + 0.3 * rand()));
    const m = E.extrude(shapeP, { depth: len, bevel: Math.min(0.006, rad * 0.12), bevelSegments: 2,
      color: (p, nrm) => {
        if (Math.abs(nrm[2]) > 0.8) return p[2] > 0 ? capC : side;
        // sides: horizontal joint bands, wet and darker near the waterline, a faint algae belt in the splash zone
        const y = p[2] + len / 2;
        const band = 0.92 + 0.08 * Math.sin(y * 90 + x * 40);
        let c = side.map((v) => v * band);
        c = mix3(c, wet, 0.7 * sm(level + 0.12, level, y));
        c = mix3(c, algae, 0.35 * sm(level + 0.08, level + 0.02, y) * sm(level - 0.04, level + 0.01, y));
        if (steppe) c = mix3(c, soil, 0.6 * sm(t - 0.03, t, y));   // thin soil lip under the turf
        return c;
      } });
    basalt.push(E.transformMesh(m, M));
  };
  for (let r = -N; r <= N; r++) for (let q = -2 * N; q <= 2 * N; q++) {
    const [x, z] = hexCentre(q, r, R);
    if (rrSdf(x, z, hw, hd, rr) > -R * 0.55) continue;        // whole column inside the footprint (jagged hex rim)
    const t = shape.columnTop(x, z, rand);
    if (t == null) continue;
    const c = inColony(x, z);
    column(q, r, x, z, t, t > level - 0.02 && c > 0 && rand() < 0.7 + 0.6 * c, false);
  }
  // a few lone glass columns standing out of the open sea
  for (let tries = 0, placed = 0; tries < 400 && placed < 4; tries++) {
    const x = (rand() * 2 - 1) * hw, z = (rand() * 2 - 1) * hd, s = shape.coast(x, z);
    if (s < 0.28 || s > 0.8) continue;
    const [q, r] = hexCell(x, z, R), [cx, cz] = hexCentre(q, r, R);
    if (cells.has(q + ',' + r) || rrSdf(cx, cz, hw, hd, rr) > -0.2) continue;
    if ([...cells.values()].some((o) => o.glass && Math.hypot(o.x - cx, o.z - cz) < 0.3 && o.top > level)) continue;
    column(q, r, cx, cz, level + 0.07 + 0.2 * rand(), true, true); placed++;
  }
  // broken columns rolled onto the sea floor (segments lying on their sides, half sunk in the bed)
  const debris = [], gDebris = [];
  for (let tries = 0, placed = 0; tries < 2000 && placed < 34; tries++) {
    const x = (rand() * 2 - 1) * hw, z = (rand() * 2 - 1) * hd, s = shape.coast(x, z);
    if (s < 0.04 || rrSdf(x, z, hw, hd, rr) > -0.12) continue;
    if (cells.has(hexCell(x, z, R).join(','))) continue;
    const rad = R * (0.75 + 0.2 * rand()), len = 0.06 + 0.2 * rand() ** 1.4;
    const y = shape.floor(x, z) + rad * 0.62;
    if (y + rad > level - 0.012) continue;
    const isG = inColony(x, z) > -0.6 && rand() < 0.22;
    const shapeP = Array.from({ length: 6 }, (_, i) => { const a = i * Math.PI / 3 + (rand() - 0.5) * 0.1, kk = rad * (0.93 + 0.1 * rand()); return [Math.cos(a) * kk, Math.sin(a) * kk]; });
    // broken ends: the extrude axis lies flat, a slight roll and pitch so the piece rests unevenly
    const M = E.mat4.trs([x, y, z], [(rand() - 0.5) * 0.25, rand() * 6.283, (rand() - 0.5) * 0.15]);
    if (isG) {
      const core = E.extrude(shapeP.map(([a, b]) => [a * 0.8, b * 0.8]), { depth: len - 0.008, bevel: 0.002, bevelSegments: 1 });
      gDebris.push({ mesh: E.transformMesh(E.extrude(shapeP, { depth: len, bevel: 0.004, bevelSegments: 1 }), M), core: E.transformMesh(core, M), rad }); placed++; continue;
    }
    const tone = 0.7 + 0.3 * rand(), sideC = E.color(shadeHex(pal.basalt, tone)).map((v) => v * 0.85);
    const m = E.extrude(shapeP, { depth: len, bevel: 0.004, bevelSegments: 1,
      color: (p, nrm) => mix3(sideC, algae, 0.5 * cl(nrm[1] * 0 + 0.3 + 0.4 * rng.value2(p[0] * 60 + x * 9, p[2] * 60 + z * 9))) });
    debris.push(E.transformMesh(m, M)); placed++;
  }
  for (const g of gDebris) glass.push({ mesh: g.mesh, core: g.core, rad: g.rad, top: 0, x: 0, z: 0, lone: true });
  return { basalt: E.mergeMeshes(basalt), debris: debris.length ? E.mergeMeshes(debris) : null, glass, cells, R, grassCols };
}

/** Sparse, dry steppe turf on the plateau: clumps of thin blades, both windings (no culling holes). */
function buildSteppe(cols, pal, seed) {
  const rng = E.makeNoise(seed + 151), rand = rng.rand;
  const dry = E.color(pal.grassDry), green = E.color(pal.grass), dead = E.color(pal.grassDead);
  const P = [], N = [], U = [], C = [], I = [];
  for (const col of cols) {
    const tufts = Math.round(2 + 7 * col.dense);
    for (let k = 0; k < tufts; k++) {
      const a0 = rand() * 6.283, d0 = Math.sqrt(rand()) * col.rad * 0.85;
      const x = col.x + Math.cos(a0) * d0, z = col.z + Math.sin(a0) * d0, y = col.top - 0.002;
      const blades = 5 + Math.floor(rand() * 6), tint = rand();
      const baseC = mix3(mix3(green, dry, 0.55 + 0.45 * tint), dead, 0.3 * rand());
      for (let b = 0; b < blades; b++) {
        const ang = rand() * 6.283, lean = 0.2 + rand() * 0.6, h = (0.018 + rand() * 0.04) * (0.6 + 0.6 * col.dense), w = 0.0022 + rand() * 0.0015;
        const ox = x + Math.cos(ang) * 0.004 * rand(), oz = z + Math.sin(ang) * 0.004 * rand();
        const dx = Math.cos(ang), dz = Math.sin(ang), px = -dz, pz = dx;
        const mid = [ox + dx * h * lean * 0.35, y + h * 0.55, oz + dz * h * lean * 0.35], tip = [ox + dx * h * lean, y + h, oz + dz * h * lean];
        const nrm = V.norm([dx * 0.4, 1, dz * 0.4]);
        const c0 = baseC.map((v) => v * 0.55), c1 = baseC.map((v) => v * 0.9), c2 = mix3(baseC, dry, 0.5).map((v) => v * 1.15);
        const s = P.length / 3;
        for (const [p, cc] of [[[ox + px * w, y, oz + pz * w], c0], [[ox - px * w, y, oz - pz * w], c0], [[mid[0] + px * w * 0.6, mid[1], mid[2] + pz * w * 0.6], c1], [[mid[0] - px * w * 0.6, mid[1], mid[2] - pz * w * 0.6], c1], [tip, c2]]) { P.push(...p); N.push(...nrm); U.push(0, 0); C.push(...cc); }
        I.push(s, s + 1, s + 3, s, s + 3, s + 2, s + 2, s + 3, s + 4,  s, s + 3, s + 1, s, s + 2, s + 3, s + 2, s + 4, s + 3);
      }
    }
  }
  if (!I.length) return null;
  const m = { positions: new Float32Array(P), normals: new Float32Array(N), uvs: new Float32Array(U), colors: new Float32Array(C), indices: new Uint32Array(I) };
  m.bounds = E.computeBounds(m.positions);
  return m;
}

// ───────────────────────────── spray (GPU particle bursts) ─────────────────────────────
const NB = 10;
const SPRAY_WGSL = /* wgsl */`
struct SprayU {
  col: vec4f,                 // spray colour (linear), particles per burst
  misc: vec4f,                // gravity, life, size, 0
  b0: array<vec4f, ${NB}>,    // burst origin xyz, start time
  b1: array<vec4f, ${NB}>,    // outward dir x, z, strength, 0
};
@group(1) @binding(0) var<uniform> SP: SprayU;

fn spH(a: u32) -> f32 {
  var h = a * 747796405u + 2891336453u;
  h = ((h >> ((h >> 28u) + 4u)) ^ h) * 277803737u;
  h = (h >> 22u) ^ h;
  return f32(h) * (1.0 / 4294967296.0);
}
fn spH2(a: u32, b: u32) -> f32 { return spH(a * 9781u + b * 6271u + 17u); }

struct SOut {
  @builtin(position) pos: vec4f,
  @location(0) wp: vec3f,
  @location(1) uv: vec2f,
  @location(2) a: f32,
  @location(3) mist: f32,
};
@vertex fn vs_spray(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> SOut {
  var o: SOut;
  let bi = ii % ${NB}u;
  let pi = ii / ${NB}u;
  let B0 = SP.b0[bi];
  let B1 = SP.b1[bi];
  let t = F.camPos.w - B0.w;
  let seed = u32(B0.w * 61.0) * 131u + pi;
  let r1 = spH2(seed, 1u); let r2 = spH2(seed, 2u); let r3 = spH2(seed, 3u); let r4 = spH2(seed, 4u); let r5 = spH2(seed, 5u);
  let mist = select(0.0, 1.0, r5 < 0.22);
  let life = SP.misc.y * (0.55 + 0.6 * r4) * select(1.0, 1.7, mist > 0.5);
  var al = 0.0;
  var P = B0.xyz;
  if (t > 0.0 && t < life && B1.z > 0.0) {
    let k = t / life;
    let out = vec2f(B1.x, B1.y);
    let side = vec2f(-out.y, out.x);
    let st = B1.z;
    let up = (0.55 + 0.9 * r1) * st * select(1.0, 0.45, mist > 0.5);
    let h = (out * (0.08 + 0.35 * r2) + side * (r3 - 0.5) * 0.6) * st;
    let g = SP.misc.x * select(1.0, 0.25, mist > 0.5);
    P = B0.xyz + vec3f(h.x * t, up * t - 0.5 * g * t * t, h.y * t) + vec3f(side.x, 0.0, side.y) * (r4 - 0.5) * 0.12;
    al = (1.0 - smoothstep(0.55, 1.0, k)) * smoothstep(0.0, 0.06, k) * select(0.75, 0.16, mist > 0.5);
    al *= step(B0.y - 0.02, P.y);
  }
  let toCam = F.camPos.xyz - P;
  let dist = max(length(toCam), 1e-3);
  let Vd = toCam / dist;
  var R = cross(vec3f(0.0, 1.0, 0.0), Vd);
  if (length(R) < 1e-4) { R = vec3f(1.0, 0.0, 0.0); }
  R = normalize(R);
  let Up = cross(Vd, R);
  let pix = dist * 2.0 / (F.proj[1][1] * F.viewport.y);
  let kk = sat(t / life);
  var size = SP.misc.z * (0.5 + 0.8 * r2) * (0.6 + 0.9 * kk);
  if (mist > 0.5) { size = size * 5.0 * (0.6 + kk); }
  let s2 = max(size, pix * 1.5);
  al *= min(1.0, size / s2);
  let corner = array<vec2f, 6>(vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, 1.0));
  let cv = corner[vi];
  let wp = P + (R * cv.x + Up * cv.y) * s2;
  o.wp = wp;
  o.uv = cv;
  o.a = al;
  o.mist = mist;
  o.pos = F.viewProj * vec4f(wp, 1.0);
  return o;
}
@fragment fn fs_spray(v: SOut) -> @location(0) vec4f {
  let r2 = dot(v.uv, v.uv);
  if (r2 > 1.0) { discard; }
  var a = v.a * select(pow(1.0 - r2, 1.5), exp(-r2 * 3.0) * (1.0 - r2), v.mist > 0.5);
  let sceneD = linDepth(opaqueDepthAt(v.pos.xy));
  a *= sat((sceneD - linDepth(v.pos.z)) / select(0.01, 0.06, v.mist > 0.5));
  if (a < 0.003) { discard; }
  let up = vec3f(0.0, 1.0, 0.0);
  let Vd = normalize(F.camPos.xyz - v.wp);
  let L = normalize(F.sunDir.xyz);
  let fwd = pow(sat(dot(-Vd, L)), 6.0);
  let col = SP.col.rgb * (irradiance(up) * 0.85 + F.sunColor.rgb * (0.28 + 0.4 * fwd));
  let c = min(fogMix(col, v.wp), vec3f(1.2));
  return vec4f(c * a, a);
}
`;

// depth-only pass of the glass columns' back faces (opaque pass): the water never paints over glass in front of it
const DEPTH_WGSL = /* wgsl */`
@vertex fn bcd_vs(@location(0) p: vec3f) -> @builtin(position) vec4f { return F.viewProj * vec4f(p, 1.0); }
@fragment fn bcd_fs() -> @location(0) vec4f { return vec4f(0.0); }
`;

// ───────────────────────────── createBasaltCliffs ─────────────────────────────
/**
 * Build the columnar-basalt cliff diorama into `scene`.
 * opts: palette (partial BASALT_PALETTE), seed (17), glass (share of glass columns, 0.08), surf (wave set strength, 1;
 *       0 = calm), swell (0.0055), spray (1), floor (true), environment (true), autoUpdate (true)
 *       extended (false): the same world without the block-only parts, for scenes/basalt-cliffs-extended.js — no floor,
 *         no cut faces / bottom cap, no glass water walls; the bed (terrain) and the sea surface are left to the caller
 *         (it draws them from simTex); columns, glass, steppe, debris, sim, surf sets and spray stay as they are.
 * Returns { update(t, dt), onPointer(event, viewport) -> bool, setSurf(v), dispose(), sim, items, ready, dims }
 *         (+ in extended mode: shape, pal, geo, cols, simTex, wet, inside, bedS, setAmp(t), surf(), spray(x, z, out, k)).
 */
export function createBasaltCliffs(engine, scene, opts = {}) {
  const pal = { ...BASALT_PALETTE, ...(opts.palette || {}) };
  const D = BASALT_DIMS, base = D.base, level = D.level;
  const seed = opts.seed ?? 17;
  const shape = makeShape(seed);
  const ext = !!opts.extended;
  const geo = buildGeometry(shape, pal, ext ? { skirt: false, sea: false } : undefined);
  const cols = buildColumns(shape, pal, seed, opts.glass ?? 0.08);
  const items = [];
  const add = (m, mat, tr) => { const it = scene.add(m, mat, tr); items.push(it); return it; };

  // repaint the bed: dark basalt gravel under the columns, cold grey-blue sea floor
  {
    const bed = E.color(pal.seabed), deep = E.color(pal.deepBed), grav = E.color(pal.sand), T = geo.terrain, P = T.positions, C = T.colors;
    for (let i = 0; i < P.length; i += 3) {
      const below = level - P[i + 1], nn = 1 + 0.06 * shape.noise.value2(P[i] * 30, P[i + 2] * 30);
      const c = mix3(mix3(grav, bed, cl(below / 0.08)), deep, cl((below - 0.1) / 0.2));
      C[i] = c[0] * nn; C[i + 1] = c[1] * nn; C[i + 2] = c[2] * nn;
    }
    const cut = E.color(pal.cut), S = ext ? [] : geo.skirt.colors;
    for (let i = 0; i < S.length; i += 3) { S[i] = cut[0]; S[i + 1] = cut[1]; S[i + 2] = cut[2]; }
  }

  if (opts.environment !== false) { scene.setEnvironment(BASALT_ENV); if (scene.shadow) scene.shadow.softness = 3; }
  if (opts.floor !== false && !ext) add(E.plane({ width: 240, depth: 240 }), { color: '#141B22', roughness: 0.92, castShadow: false });
  if (!ext) {
    add(geo.terrain, { color: '#FFFFFF', roughness: 0.8 }, { position: [0, base, 0] });
    add(geo.skirt, { color: '#FFFFFF', roughness: 0.9 }, { position: [0, base, 0] });
  }
  add(cols.basalt, { color: '#FFFFFF', roughness: 0.58, specular: 0.8, clearcoat: 0.12, clearcoatRoughness: 0.35 }, { position: [0, base, 0] });
  if (cols.debris) add(cols.debris, { color: '#FFFFFF', roughness: 0.7, specular: 0.6 }, { position: [0, base, 0] });
  const steppe = buildSteppe(cols.grassCols, pal, seed);
  if (steppe) add(steppe, { color: '#FFFFFF', roughness: 0.85, specular: 0.4, doubleSided: true }, { position: [0, base, 0] });

  // aqua glass columns: one transmissive item each (own origin for the back-to-front sort)
  // clear aqua glass: light tint (long absorption distance), no inner glow, sharp reflections, back faces refract too
  const glassMat = (rad) => ({
    color: pal.glass, transmission: 1, ior: 1.52, roughness: 0.02, thickness: rad * 2.2, refraction: 1.0,
    attenuationColor: pal.glassDeep, attenuationDistance: rad * 7, scatter: 0.45, dispersion: 0.04, emissive: pal.glassDeep, emissiveStrength: 0.18,
    specular: 1, clearcoat: 1, clearcoatRoughness: 0.02, innerFaces: true,
  });
  for (const g of cols.glass) add(g.mesh, glassMat(g.rad), { position: [0, base, 0] });
  // opaque aqua core inside every glass column: transmissive shells are not in the opaque buffer the water samples,
  // so without it a submerged glass column vanishes (or leaves a hole) under the sea surface
  const cores = cols.glass.map((g) => g.core).filter(Boolean);
  if (cores.length) add(E.mergeMeshes(cores), { color: pal.glassCore, roughness: 0.12, specular: 1, clearcoat: 1, clearcoatRoughness: 0.05,
    emissive: pal.glassDeep, emissiveStrength: 0.1, castShadow: false }, { position: [0, base, 0] });
  const prepassMesh = cols.glass.length ? E.transformMesh(E.mergeMeshes(cols.glass.map((g) => g.mesh)), E.mat4.translation([0, base, 0])) : null;

  // ── sim: the bed rises to the column tops wherever a column stands ──
  const nx = D.nx, nz = D.nz, dx = geo.dx, dz = geo.dz, hw = geo.hw, hd = geo.hd;
  const NC = nx * nz, bed = new Float32Array(NC), bedS = new Float32Array(NC), wet = new Uint8Array(NC), inside = new Uint8Array(NC);
  const colTopAt = (x, z) => { const [q, r] = hexCell(x, z, cols.R), c = cols.cells.get(q + ',' + r); return c ? c.top : -1; };
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const c = j * nx + i, x = -hw + (i + 0.5) * dx, z = -hd + (j + 0.5) * dz;
    inside[c] = rrSdf(x, z, hw, hd, geo.r) <= 0 ? 1 : 0;
    const b = level - Math.max(shape.floor(x, z), colTopAt(x, z));
    bedS[c] = Math.max(-0.05, b); bed[c] = Math.max(0, b);
    wet[c] = inside[c] && b > 0.004 ? 1 : 0;
  }
  const sim = new CoastSim({ nx, nz, dx, dz, bed, wet, damping: 0.25 });
  // sponge layer along the glass sides: waves running into the rim are absorbed instead of reflecting into a standing slosh
  {
    const sp = (x, z) => Math.exp(-7 * sim.dtFixed * sm(-0.22, -0.02, rrSdf(x, z, hw, hd, geo.r)));
    for (let j = 0; j < nz; j++) for (let i = 1; i < nx; i++) { const f = j * (nx + 1) + i; if (sim.Hx[f]) sim.Dx[f] *= sp(-hw + i * dx, -hd + (j + 0.5) * dz); }
    for (let j = 1; j < nz; j++) for (let i = 0; i < nx; i++) { const f = j * nx + i; if (sim.Hz[f]) sim.Dz[f] *= sp(-hw + (i + 0.5) * dx, -hd + j * dz); }
  }
  // wave maker: a band on the open-sea side is relaxed toward a travelling swell (wave trains in sets, heading for the cliff)
  const maker = [];
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const c = j * nx + i; if (!wet[c]) continue;
    const x = -hw + (i + 0.5) * dx, z = -hd + (j + 0.5) * dz, s = shape.coast(x, z), u = 0.447 * x + 0.894 * z;
    const w = sm(0.5, 0.68, s) * sm(-0.02, -0.16, rrSdf(x, z, hw, hd, geo.r));
    if (w > 0.01) maker.push(c, u, 0.894 * x - 0.447 * z, w);
  }
  const ghosts = [];
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const c = j * nx + i; if (inside[c]) continue;
    const nb = [];
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
      const ii = i + a, jj = j + b; if ((a || b) && ii >= 0 && jj >= 0 && ii < nx && jj < nz && inside[jj * nx + ii]) nb.push(jj * nx + ii);
    }
    if (nb.length) ghosts.push(c, nb);
  }
  // shore cells: wet cells next to a column standing out of the water (where breakers hit and throw spray)
  const shore = [];
  for (let j = 1; j < nz - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const c = j * nx + i; if (!wet[c]) continue;
    let hit = null;
    for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const k = (j + b) * nx + i + a;
      if (inside[k] && !wet[k] && bedS[k] < -0.006) { hit = [-a, -b]; break; }
    }
    if (hit) shore.push({ c, x: -hw + (i + 0.5) * dx, z: -hd + (j + 0.5) * dz, out: hit, prev: 0, cool: 0 });
  }
  const tex = new Float32Array(NC * 4);
  const pack = () => {
    const h = sim.h, f = sim.foam;
    for (let c = 0; c < NC; c++) { const o = c * 4; tex[o] = inside[c] ? h[c] : 0; tex[o + 1] = inside[c] ? f[c] : 0; tex[o + 2] = bedS[c]; tex[o + 3] = inside[c]; }
    for (let k = 0; k < ghosts.length; k += 2) {
      const c = ghosts[k], nb = ghosts[k + 1]; let sh = 0, sb = 0;
      for (const q of nb) { sh += h[q]; sb += bedS[q]; }
      tex[c * 4] = sh / nb.length; tex[c * 4 + 2] = sb / nb.length;
    }
  };

  // ── GPU resources ──
  const dev = engine.device, S = GPUShaderStage;
  const simTex = dev.createTexture({ label: 'basalt-sim', size: [nx, nz], format: 'rgba32float', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
  const upload = () => { pack(); dev.queue.writeTexture({ texture: simTex }, tex, { bytesPerRow: nx * 16, rowsPerImage: nz }, [nx, nz, 1]); };
  const ubuf = dev.createBuffer({ label: 'basalt-water', size: 128, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const deep = E.color(pal.water), shal = E.color(pal.shallow), foamC = E.color(pal.foam);
  const sdir = V.norm([-0.45, 0, -0.9]);   // swell travels toward the cliff
  dev.queue.writeBuffer(ubuf, 0, new Float32Array([
    hw, hd, geo.r, dx,
    nx, nz, 1 / dx, 1 / dz,
    0, base, 0, base + level,
    deep[0], deep[1], deep[2], opts.absorption ?? 1.1,
    shal[0], shal[1], shal[2], opts.refraction ?? 1.0,
    foamC[0], foamC[1], foamC[2], opts.caustics ?? 0.7,
    sdir[0], sdir[2], opts.swell ?? 0.0055, 1.35,
    0, 0, 0, 0,
  ]));
  upload();
  const layoutW = dev.createBindGroupLayout({ label: 'basalt-water', entries: [
    { binding: 0, visibility: S.VERTEX | S.FRAGMENT, texture: { sampleType: 'unfilterable-float' } },
    { binding: 1, visibility: S.VERTEX | S.FRAGMENT, buffer: { type: 'uniform' } }] });
  const bgW = dev.createBindGroup({ layout: layoutW, entries: [{ binding: 0, resource: simTex.createView() }, { binding: 1, resource: { buffer: ubuf } }] });

  const perBurst = 200;
  const sprayU = new Float32Array(8 + NB * 8);
  const sc = E.color(pal.spray);
  sprayU.set([sc[0], sc[1], sc[2], perBurst, 2.4, 1.3, 0.008 * Math.max(0, opts.spray ?? 1), 0], 0);
  for (let i = 0; i < NB; i++) sprayU[8 + i * 4 + 3] = -100;
  const sbuf = dev.createBuffer({ label: 'basalt-spray', size: sprayU.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const writeSpray = () => dev.queue.writeBuffer(sbuf, 0, sprayU);
  writeSpray();
  const layoutS = dev.createBindGroupLayout({ label: 'basalt-spray', entries: [{ binding: 0, visibility: S.VERTEX | S.FRAGMENT, buffer: { type: 'uniform' } }] });
  const bgS = dev.createBindGroup({ layout: layoutS, entries: [{ binding: 0, resource: { buffer: sbuf } }] });

  let pWater = null, pSpray = null, pDepth = null, disposed = false;
  const report = (m) => { E.gpuErrors.push('basalt-cliffs: ' + m); console.error('[basalt-cliffs] ' + m); };
  const compile = async (label, code) => {
    const mod = dev.createShaderModule({ label, code });
    const info = await mod.getCompilationInfo();
    let bad = false;
    for (const m of info.messages) { const s = `${label} wgsl ${m.type} L${m.lineNum}:${m.linePos} ${m.message}`; if (m.type === 'error') { bad = true; report(s); } else console.warn('[basalt-cliffs] ' + s); }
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
  const ready = (async () => {
    const [mW, mS, mD] = await Promise.all([
      compile('basalt-water', E.WGSL.frame + E.WGSL.trans + WATER_WGSL),
      compile('basalt-spray', E.WGSL.frame + E.WGSL.trans + SPRAY_WGSL),
      prepassMesh ? compile('basalt-depth', E.WGSL.frame + DEPTH_WGSL) : null,
    ]);
    const a = mW && await makePipe('basalt-water', {
      layout: dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.frame, layoutW, engine.layouts.trans] }),
      vertex: { module: mW, entryPoint: 'vs_water', buffers: [E.VERTEX_LAYOUT] },
      fragment: { module: mW, entryPoint: 'fs_water', targets: [{ format: engine.formats.color }] },
      primitive: { cullMode: 'back' }, depthStencil: tDepth, multisample: ms });
    const b = mS && await makePipe('basalt-spray', {
      layout: dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.frame, layoutS, engine.layouts.trans] }),
      vertex: { module: mS, entryPoint: 'vs_spray', buffers: [] },
      fragment: { module: mS, entryPoint: 'fs_spray', targets: [{ format: engine.formats.color, blend: premul }] },
      primitive: { cullMode: 'none' }, depthStencil: tDepth, multisample: ms });
    const c = mD && await makePipe('basalt-depth', {
      layout: dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.frame] }),
      vertex: { module: mD, entryPoint: 'bcd_vs', buffers: [{ arrayStride: 44, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }] }] },
      fragment: { module: mD, entryPoint: 'bcd_fs', targets: [{ format: engine.formats.color, writeMask: 0 }] },
      primitive: { cullMode: 'front' },
      depthStencil: { format: engine.formats.depth, depthWriteEnabled: true, depthCompare: 'less', depthBias: 2, depthBiasSlopeScale: 1.5 },
      multisample: ms });
    if (disposed) return false;
    pWater = a || null; pSpray = b || null; pDepth = c || null;
    scene.changed();
    return !!a;
  })();

  const prevO = scene.onOpaque, prevT = scene.onTransparent;
  const onOpaque = (ctx) => {
    if (prevO) prevO(ctx);
    if (!pDepth || disposed) return;
    const p = ctx.pass, g = engine.upload(prepassMesh);
    p.setPipeline(pDepth); p.setBindGroup(0, ctx.bindGroups.frame);
    p.setVertexBuffer(0, g.vb); p.setIndexBuffer(g.ib, 'uint32'); p.drawIndexed(g.count);
  };
  const onTransparent = (ctx) => {
    if (prevT) prevT(ctx);
    if (disposed) return;
    const p = ctx.pass;
    if (pWater && !ext) {
      const g = engine.upload(geo.sea);
      p.setPipeline(pWater);
      p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, bgW); p.setBindGroup(2, ctx.bindGroups.trans);
      p.setVertexBuffer(0, g.vb); p.setIndexBuffer(g.ib, 'uint32'); p.drawIndexed(g.count);
    }
    if (pSpray && sprayU[6] > 0) {
      p.setPipeline(pSpray);
      p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, bgS); p.setBindGroup(2, ctx.bindGroups.trans);
      p.draw(6, perBurst * NB);
    }
  };
  scene.onOpaque = onOpaque; scene.onTransparent = onTransparent;

  // ── surf: sets of large waves launched along a line on the open-sea side, travelling toward the cliff ──
  let surf = opts.surf ?? 1;
  const along = V.norm([0.9, 0, -0.45]);
  const rnd = E.makeNoise(seed + 5).rand;
  let slot = 0;
  // swell: wavelength ~0.5, phase speed close to the sim's deep-water speed; sets of 3-5 big waves with lulls between
  const K = 12.5, Wf = 10.4, setAmp = (t) => 0.004 + 0.016 * Math.pow(Math.max(0, Math.sin(t * 0.42 + 0.6 * Math.sin(t * 0.13))), 2);
  const drive = (t, dt) => {
    const A = setAmp(t) * surf, kk = 1 - Math.exp(-5 * dt), h = sim.h;
    for (let m = 0; m < maker.length; m += 4) {
      const c = maker[m], u = maker[m + 1], v = maker[m + 2], w = maker[m + 3];
      // crests slightly oblique and bent, so the front is not a ruler line
      const ph = K * u + Wf * t + 0.6 * Math.sin(v * 2.3 + t * 0.2);
      const tgt = A * (Math.sin(ph) + 0.35 * Math.sin(2 * ph - 0.6));   // peaked crests, flat troughs
      h[c] += (tgt - h[c]) * kk * w;
    }
  };
  const burst = (s, k) => {
    const i = slot++ % NB, o = 8 + i * 4, o2 = 8 + NB * 4 + i * 4;
    sprayU.set([s.x, base + level + 0.01, s.z, lastT ?? 0], o);
    sprayU.set([s.out[0], s.out[1], k, 0], o2);
  };

  let lastT = null;
  const update = (t, dt) => {
    if (disposed || t === lastT) return;
    if (dt == null) dt = lastT == null ? 1 / 60 : t - lastT;
    lastT = t;
    if (surf > 0) drive(t, Math.min(dt, 0.1));
    sim.advance(Math.min(dt, 0.1));
    upload();
    // breakers: where the water piles up against a column, throw spray (one burst per spot per second)
    let best = null, bh = 0.007;
    for (const s of shore) {
      const h = sim.h[s.c], rise = h - s.prev; s.prev = h;
      if (t < s.cool || rise <= 0) continue;
      if (h > bh) { bh = h; best = s; }
    }
    if (best && sprayU[6] > 0) {
      burst(best, Math.min(1.6, 0.6 + (bh - 0.007) * 60) * Math.max(0.4, surf));
      for (const s of shore) if (Math.hypot(s.x - best.x, s.z - best.z) < 0.16) s.cool = t + 0.9;
    }
    writeSpray();
    if (sim.energy > 1e-7 && !engine.viewports.some((v) => v.scene === scene && v.live)) queueMicrotask(() => { if (!disposed) scene.changed(); });
  };
  const prevUpdate = scene.update;
  if (opts.autoUpdate !== false) scene.update = (t, dt2) => { if (prevUpdate) prevUpdate(t, dt2); update(t, dt2); };

  // ── pointer: press = ripple, drag = wake (as on the coast) ──
  const drags = new Map(), wl = base + level;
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
    const dyy = b[1] - a[1];
    if (Math.abs(dyy) < 1e-6) return null;
    const k = (wl - a[1]) / dyy; if (k < 0) return null;
    const px = a[0] + (b[0] - a[0]) * k, pz = a[2] + (b[2] - a[2]) * k;
    const c = sim.cellAt(px, pz);
    if (c < 0 || !wet[c]) return null;
    return [px, pz];
  };
  const onPointer = (e, vp) => {
    if (disposed || !vp) return false;
    const type = e.type;
    if (type === 'pointerdown') {
      const p = hitWater(e, vp); if (!p) return false;
      sim.poke(p[0], p[1], -0.03, 0.05, 0.7);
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
      const amp = -0.0065 * Math.max(0.25, Math.min(1, speed / 1.2));
      const n = Math.min(24, Math.ceil(len / 0.022));
      for (let k = 1; k <= n; k++) { const u = k / n; sim.poke(d.p[0] + (p[0] - d.p[0]) * u, d.p[1] + (p[1] - d.p[1]) * u, amp, 0.03, 0.1); }
    }
    d.p = p; d.t = now;
    scene.changed();
    return true;
  };

  const setSurf = (v) => { surf = Math.max(0, +v || 0); };
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    for (const it of items) scene.remove(it);
    if (scene.onOpaque === onOpaque) scene.onOpaque = prevO || null;
    if (scene.onTransparent === onTransparent) scene.onTransparent = prevT || null;
    if (opts.autoUpdate !== false) scene.update = prevUpdate || null;
    simTex.destroy(); ubuf.destroy(); sbuf.destroy();
    scene.changed();
  };

  const out = { update, onPointer, setSurf, dispose, sim, items, ready, dims: D, glassCount: cols.glass.length, shoreCount: shore.length };
  if (ext) Object.assign(out, { shape, pal, geo, cols, simTex, wet, inside, bedS, hitWater, setAmp, surf: () => surf, prepassMesh,
    spray: (x, z, o, k) => { if (sprayU[6] > 0) { burst({ x, z, out: o }, k); writeSpray(); } } });
  return out;
}

/** Internals for offline checks (no GPU needed). */
export const _basaltInternal = { makeShape, buildColumns, buildSteppe, hexCell, hexCentre, SPRAY_WGSL };
