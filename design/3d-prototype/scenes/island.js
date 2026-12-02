// Civilight 3D prototype — biome preset "섬" (island).
// A small lush island in the middle of a clear sea block (same shallow rounded-square footprint as coast.js, no plinth):
// a sand ring, a low grassy hill, three palms (lofted trunks, folded leaf fans, coconuts), bushes, rocks and two sea stacks.
// The sea reuses the coast water (CoastSim + WATER_WGSL from coast.js): refraction, depth absorption (clear, cold blue),
// Fresnel sky reflection, a lapping foam line all around the shore and caustics on the shallow shelf.
//
//   import { createIsland } from './scenes/island.js';
//   const island = createIsland(engine, scene, { palette: { grass: '#5E7F3E' } });
//   // pointer: island.onPointer(pointerEvent, viewport) -> true when it hit the water
//   island.dispose();
//
// createIsland wires scene.update (chained) unless opts.autoUpdate === false; then call island.update(t, dt) yourself.
// Water and palm sway only animate while the viewport renders; make it live (engine.focus(vp)) for continuous motion.

import * as E from '../engine.js';
import { CoastSim, COAST_DIMS, COAST_PALETTE, COAST_ENV, derivePalette, _coastInternal } from './coast.js';

const V = E.vec3;
const { buildGeometry, WATER_WGSL, rrSdf } = _coastInternal;

// The island has open sea on all four glass sides, so near the far sides the view ray through the top surface leaves the
// block before it reaches the deep bed, and coast's fallback samples the dark floor beyond the glass (dark, hard-edged
// patches along the far sides). Real water does total internal reflection there: past ~49° the glass side is a mirror.
// This patch follows the refracted ray, mirrors it off the sides and samples the bed where it lands.
const RIM_FALLBACK = `  if (rimOut) {
    ruv = uv; dr = d0;
    hp = F.invViewProj * vec4f(vec2f(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0), d0, 1.0);
    fp = hp.xyz / hp.w;
  }`;
const RIM_TIR = `  if (rimOut) {
    ruv = uv; dr = d0;
    hp = F.invViewProj * vec4f(vec2f(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0), d0, 1.0);
    fp = hp.xyz / hp.w;
    let out2 = any(abs(fp.xz - WU.origin.xz) > WU.dims.xy + vec2f(0.01)) || fp.y < WU.origin.y - 0.005;
    if (out2 && !isWall) {
      var tirD = refract(-Vd, N, 0.752);
      if (dot(tirD, tirD) < 0.25) { tirD = -Vd; }
      var tirP = v.wp;
      let hb = WU.dims.xy - vec2f(0.006);
      let o2 = WU.origin.xz;
      for (var ti = 0; ti < 56; ti++) {
        tirP += tirD * 0.014;
        let lp = tirP.xz - o2;
        if (lp.x > hb.x) { tirP.x = o2.x + 2.0 * hb.x - lp.x; tirD.x = -abs(tirD.x); }
        if (lp.x < -hb.x) { tirP.x = o2.x - 2.0 * hb.x - lp.x; tirD.x = abs(tirD.x); }
        if (lp.y > hb.y) { tirP.z = o2.y + 2.0 * hb.y - lp.y; tirD.z = -abs(tirD.z); }
        if (lp.y < -hb.y) { tirP.z = o2.y - 2.0 * hb.y - lp.y; tirD.z = abs(tirD.z); }
        let bedY = WU.origin.w - simAt(tirP.xz).z;
        if (tirP.y <= bedY) { tirP.y = bedY; break; }
      }
      let tc = F.viewProj * vec4f(tirP, 1.0);
      ruv = clamp(vec2f(tc.x / tc.w * 0.5 + 0.5, 0.5 - tc.y / tc.w * 0.5), vec2f(0.0), vec2f(1.0));
      fp = tirP;
    }
  }`;
// Screen-space refraction offset from the wave slope only (N - up on the top surface). With the full normal a flat sea
// shifts every refracted sample ~30 px on screen, which drags ghost copies of the stacks' and the island's silhouettes
// across the open water (the coast card hides this behind its beach; the island has open water all round).
const NV_FULL = 'let Nv = (F.view * vec4f(N, 0.0)).xyz;';
const NV_SLOPE = 'let Nv = (F.view * vec4f(select(N - vec3f(0.0, 1.0, 0.0), N, isWall), 0.0)).xyz;';
const PATCH_MISSING = [[RIM_FALLBACK, 'side mirror'], [NV_FULL, 'slope refraction']].filter(([k]) => !WATER_WGSL.includes(k)).map(([, n]) => n);
const ISLAND_WATER_WGSL = WATER_WGSL.replace(RIM_FALLBACK, RIM_TIR).replace(NV_FULL, NV_SLOPE);

// same footprint / height as the coast card so cards match
export const ISLAND_DIMS = COAST_DIMS;

export const ISLAND_PALETTE = {
  ...COAST_PALETTE,
  water: '#2C8AC0',      // clear, cold blue (same as coast)
  shallow: '#3A8CC2',    // bluer in-scatter: no turquoise cast over the sand shelf
  sand: '#DCCDAE', wetSand: '#A39073',
  seabed: '#B4AE9C',     // cool, slightly grey sand under water (yellow sand + blue water reads turquoise)
  deepBed: '#5F8296',
  grass: '#5E7F3E', grassDeep: '#45652E', soil: '#7A6A4E',
  rock: '#6C6862',
  trunk: '#8C7659', trunkDark: '#5C4A38',
  leaf: '#3F6A2C', leafTip: '#7C9C47',
  coconut: '#5A4A2E', bush: '#3E6230',
};

export const ISLAND_ENV = COAST_ENV;

// rocks: x, z, radius, vertical scale (0 = sea stack rising ~0.1 above the still water), centre lift (x radius*scale)
export const ISLAND_ROCKS = [
  [0.5, 0.3, 0.07, 0.75, 0.35], [0.6, 0.17, 0.045, 0.8, 0.35], [-0.46, -0.4, 0.075, 0.8, 0.35], [-0.58, 0.1, 0.05, 0.7, 0.35],
  [0.12, 0.6, 0.05, 0.7, 0.35],
  [-0.8, 0.6, 0.085, 0, 0.55], [0.82, -0.66, 0.07, 0, 0.6],
];

// palms: x, z, height, lean direction (rad, around y), lean amount, crown turn
export const ISLAND_PALMS = [
  [-0.13, 0.04, 0.36, 2.6, 0.32, 0.2],
  [0.13, -0.1, 0.3, -0.6, 0.38, 1.1],
  [0.04, 0.2, 0.25, 1.4, 0.42, 2.3],
];
const BUSHES = [[-0.26, -0.12, 0.05], [0.24, 0.1, 0.045], [-0.02, -0.24, 0.055], [-0.28, 0.2, 0.04], [0.2, -0.28, 0.035], [0.06, 0.02, 0.035]];

// ───────────────────────────── terrain shape ─────────────────────────────
function makeShape(seed) {
  const n = E.makeNoise(seed);
  const { level, seaDepth } = COAST_DIMS;
  const sm = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  // wobbly round island: shore radius varies with direction
  const radiusAt = (a) => 0.55 * (1 + 0.07 * Math.cos(2 * a + 0.6) + 0.1 * n.fbm2(Math.cos(a) * 1.3 + 3, Math.sin(a) * 1.3, { octaves: 3 }));
  // signed distance-ish to the shoreline: < 0 land (centre), > 0 sea (towards the glass sides)
  const coast = (x, z) => Math.hypot(x, z) - radiusAt(Math.atan2(z, x));
  const height = (x, z) => {   // y above the slab bottom
    const s = coast(x, z);
    if (s >= 0) {
      // narrow shallow shelf, then a quick drop so every glass side shows deep blue water
      const d = 0.035 * sm(0, 0.08, s) + (seaDepth - 0.04) * (1 - Math.exp(-Math.max(0, s - 0.05) * 3.4));
      return Math.max(0.085, level - 0.015 - d + 0.012 * sm(0.02, 0.2, s) * n.fbm2(x * 3.4, z * 3.4, { octaves: 3 }));
    }
    const u = -s;
    const beach = 0.05 * sm(0, 0.15, u);
    const hill = 0.09 * sm(0.08, 0.5, u) * (0.8 + 0.2 * n.fbm2(x * 2.2 + 11, z * 2.2, { octaves: 3 }));
    return level - 0.015 + beach + hill;
  };
  return { coast, height, noise: n };
}

const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const cl = (x) => Math.max(0, Math.min(1, x));

/**
 * Island terrain vertex colour: shelf → wet sand → dry sand ring → lush grass on the hill (rock on steep bits).
 * Shared by the block and the extended world (scenes/island-extended.js) so both colour the same ground the same way.
 * Returns (x, z, y, n, detail = 1) -> linear [r, g, b]; y above the slab bottom, n the unit normal, detail (0..1) scales
 * the fine colour noise (the extended world fades it on far, large cells).
 */
export function islandTerrainColor(shape, pal) {
  const { level } = COAST_DIMS;
  const col = (k) => E.color(pal[k]);
  const sand = col('sand'), wetS = col('wetSand'), bedC = col('seabed'), deepC = col('deepBed'), rockC = col('rock');
  const grass = col('grass'), grassD = col('grassDeep'), soil = col('soil');
  return (x, z, y, n, detail = 1) => {
    const ny = n[1];
    const below = level - y, nn = shape.noise.value2(x * 18, z * 18) * detail, nb = shape.noise.value2(x * 6 + 4, z * 6);
    let c;
    if (below > 0.012) c = mix3(mix3(wetS, bedC, cl((below - 0.012) / 0.05)), deepC, cl((below - 0.07) / 0.2));
    else if (below > -0.02) c = mix3(wetS, sand, cl((-below + 0.012) / 0.032));
    else {
      const g = cl((y - level - 0.042 + 0.012 * nb) / 0.018);                    // sand → grass edge
      const lush = mix3(grass, grassD, cl(0.5 + 0.8 * nb));
      c = mix3(sand, mix3(soil, lush, cl((y - level - 0.05) / 0.015)), g);
    }
    c = mix3(c, rockC, cl((0.82 - ny) / 0.1) * cl((y - level + 0.01) / 0.03));
    const v = 1 + 0.05 * nn;
    return [c[0] * v, c[1] * v, c[2] * v];
  };
}

/** Island colouring of the block's terrain mesh (islandTerrainColor per vertex). */
function paintTerrain(mesh, shape, pal) {
  const color = islandTerrainColor(shape, pal);
  const P = mesh.positions, N = mesh.normals, C = mesh.colors;
  for (let i = 0; i < P.length; i += 3) {
    const c = color(P[i], P[i + 2], P[i + 1], [N[i], N[i + 1], N[i + 2]]);
    C[i] = c[0]; C[i + 1] = c[1]; C[i + 2] = c[2];
  }
  return mesh;
}

// ───────────────────────────── vegetation ─────────────────────────────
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

/**
 * One palm in local space (base at the origin). Returns { trunk, fronds, nuts } meshes.
 * h = height, lean = [dx, dz] horizontal offset of the crown, turn = frond rotation offset.
 * q (optional, the extended world's far palms): { radial (12), segments (40), frondSeg (22), nutDetail (2) } — same shape.
 */
function buildPalm(h, lean, turn, rng, pal, q = {}) {
  const trunkC = E.color(pal.trunk), trunkD = E.color(pal.trunkDark);
  // gently curved trunk: leans more near the top (a bow)
  const pts = [];
  for (let k = 0; k <= 5; k++) {
    const u = k / 5, b = u * u * 0.8 + u * 0.2;
    pts.push([lean[0] * b, h * u, lean[1] * b]);
  }
  const crown = pts[5];
  const trunk = E.loft(pts, { radius: (u) => 0.019 * (1 - 0.42 * u) + 0.008 * Math.exp(-u * 14), radialSegments: q.radial ?? 12, segments: q.segments ?? 40,
    color: (p) => {   // ring scars: dark bands that thin towards the crown
      const y = p[1] / h, ring = 0.5 + 0.5 * Math.sin(y * 70);
      return mix3(trunkC, trunkD, Math.pow(ring, 4) * 0.7 + 0.15 * y);
    } });

  // leaf fans: a folded strip per frond with saw-toothed edges (leaflets), arching up then drooping
  const leafC = E.color(pal.leaf), tipC = E.color(pal.leafTip);
  const FP = [], FU = [], FC = [], FI = [];
  const NF = 9, SEG = q.frondSeg ?? 22;
  for (let f = 0; f < NF; f++) {
    const phi = turn + (f / NF) * Math.PI * 2 + (rng.rand() - 0.5) * 0.45;
    const young = f % 3 === 0;
    const L = (young ? 0.15 : 0.2) * (0.9 + 0.2 * rng.rand());
    const W = L * 0.24;
    const up0 = young ? 0.75 : 0.42, droop = young ? 0.55 : 1.05;
    const hd = [Math.cos(phi), 0, Math.sin(phi)];
    const side = [-hd[2], 0, hd[0]];
    const spine = (u) => V.add(crown, V.add(V.scale(hd, L * u), [0, L * (up0 * u - droop * u * u), 0]));
    const base = FP.length / 3;
    for (let i = 0; i <= SEG; i++) {
      const u = i / SEG, s = spine(u);
      const tan = V.norm(V.sub(spine(Math.min(1, u + 0.02)), spine(Math.max(0, u - 0.02))));
      const env = Math.pow(Math.sin(Math.PI * Math.min(1, u * 1.08)), 0.65);
      const tooth = (SEG === 22 ? i % 2 : Math.round(i * 22 / SEG) % 2) ? 1 : 0.45;
      const w = W * env * tooth;
      const c = mix3(leafC, tipC, Math.pow(u, 1.4) * 0.8 + (young ? 0.15 : 0));
      // spine lifted slightly, leaflet tips fold down and sweep forward
      for (const sg of [-1, 0, 1]) {
        const p = sg === 0 ? V.add(s, [0, 0.003 * env, 0])
          : V.add(s, V.add(V.add(V.scale(side, sg * w), [0, -w * 0.55, 0]), V.scale(tan, w * 0.35)));
        FP.push(...p); FU.push(u, sg * 0.5 + 0.5);
        const k = sg === 0 ? 0.85 : 1.08;
        FC.push(c[0] * k, c[1] * k, c[2] * k);
      }
    }
    for (let i = 0; i < SEG; i++) {
      const a = base + i * 3, b = a + 3;   // a: left, a+1: spine, a+2: right
      FI.push(a, a + 1, b + 1, a, b + 1, b);
      FI.push(a + 1, a + 2, b + 2, a + 1, b + 2, b + 1);
    }
  }
  orient(FP, FI, () => [0, 1, 0]);
  const fronds = E.computeNormals(rawMesh(FP, new Array(FP.length).fill(0), FU, FC, FI));

  // coconuts tucked under the crown
  const nut = E.icosphere({ radius: 0.011, detail: q.nutDetail ?? 2 });
  const nuts = [];
  for (let k = 0; k < 3; k++) {
    const a = turn + k * 2.1 + 0.4;
    nuts.push(E.transformMesh(nut, E.mat4.trs([crown[0] + Math.cos(a) * 0.014, crown[1] - 0.012, crown[2] + Math.sin(a) * 0.014], [0, 0, 0], [1, 1.12, 1])));
  }
  const nutsM = E.paintMesh(E.mergeMeshes(nuts), pal.coconut);
  return { trunk, fronds, nuts: nutsM, crown };
}

/** Bush clusters (three displaced blobs each). bushes = [[x, z, r], ...] (default: the block's); i0 offsets the shape phase. */
function buildBushes(shape, pal, seed, bushes = BUSHES, i0 = 0, detail = 2) {
  const rng = E.makeNoise(seed);
  const list = [];
  bushes.forEach(([x, z, r], i) => {
    i += i0;
    for (let k = 0; k < 3; k++) {
      const a = i * 1.7 + k * 2.2, rr = r * (k ? 0.62 : 1);
      const px = x + (k ? Math.cos(a) * r * 0.8 : 0), pz = z + (k ? Math.sin(a) * r * 0.8 : 0);
      const m = E.icosphere({ radius: rr, detail, displace: (v) => 0.16 * rng.simplex3(v[0] * 2.6 + i * 5 + k, v[1] * 2.6, v[2] * 2.6) });
      list.push(E.transformMesh(m, E.mat4.trs([px, shape.height(px, pz) + rr * 0.35, pz], [0, a, 0], [1, 0.68, 1])));
    }
  });
  const leaf = E.color(pal.bush), lite = E.color(pal.grass);
  return E.paintMesh(E.mergeMeshes(list), (p, n) => mix3(leaf, lite, cl(0.25 + 0.5 * n[1] + 0.25 * rng.value2(p[0] * 40, p[2] * 40))));
}

// ───────────────────────────── createIsland ─────────────────────────────
/**
 * Build the island diorama into `scene`.
 * opts: palette (partial ISLAND_PALETTE), seed, floor (true), environment (true), palms (true), autoUpdate (true),
 *       swell (amplitude, default 0.003), absorption, refraction, caustics, sway (palm sway, default 1)
 *       extended (false): the same world without the block-only parts, for scenes/island-extended.js — no floor,
 *         no cut faces / bottom cap, no glass walls; the terrain surface and the sea surface are left to the caller
 *         (terrain: false, water: false by default in this mode) while the sim, rocks, bushes and palms stay.
 *         Individual switches: skirt, walls, terrain, water, floor (each true unless extended).
 *       rockDetail (2), rockFlat (true), bushDetail (2): icosphere detail / faceting of rocks and bush blobs
 *         (same placement and displacement).
 * Returns { update(t, dt), onPointer(event, viewport) -> bool, dispose(), sim, items, ready, dims,
 *           shape, geo, pal, simTex, wet, inside, blockers, hitWater(event, viewport) -> [x, z] | null }.
 */
export function createIsland(engine, scene, opts = {}) {
  // island defaults; a user `sand` / `water` still retints the derived keys (wet sand, cut, sea bed, shallow) as in coast
  const user = opts.palette || {}, derived = derivePalette(user), pal = { ...ISLAND_PALETTE };
  for (const k in derived) if (k in user || derived[k] !== COAST_PALETTE[k]) pal[k] = derived[k];
  const D = COAST_DIMS, base = D.base, level = D.level;
  const seed = opts.seed ?? 11;
  const shape = makeShape(seed);
  const ext = !!opts.extended;
  const want = (k) => (opts[k] !== undefined ? opts[k] !== false : !ext);
  const geo = buildGeometry(shape, pal, ext ? { skirt: want('skirt'), sea: want('water'), walls: want('walls') } : {});
  paintTerrain(geo.terrain, shape, pal);
  const items = [];
  const add = (m, mat, tr) => { const it = scene.add(m, mat, tr); items.push(it); return it; };

  if (opts.environment !== false) scene.setEnvironment(ISLAND_ENV);
  if (want('floor')) add(E.plane({ width: 240, depth: 240 }), { color: '#0C1A2A', roughness: 0.92, castShadow: false });
  if (want('terrain')) add(geo.terrain, { color: '#FFFFFF', roughness: 0.84 }, { position: [0, base, 0] });
  if (want('skirt') && geo.skirt) add(geo.skirt, { color: '#FFFFFF', roughness: 0.88 }, { position: [0, base, 0] });

  // rocks (also block the sea where they rise above the water)
  const rockRng = E.makeNoise(seed + 31);
  const blockers = [];
  ISLAND_ROCKS.forEach(([x, z, rad, sy, lift], i) => {
    if (!sy) sy = Math.max(1, (level + 0.1 - shape.height(x, z)) / (rad * (1 + lift)));
    const m = E.icosphere({ radius: rad, detail: opts.rockDetail ?? 2, flat: opts.rockFlat ?? true, displace: (v) => 0.22 * rockRng.simplex3(v[0] * 2.1 + i * 3, v[1] * 2.1, v[2] * 2.1) });
    const stack = sy > 1.5;
    const tr = { position: [x, base + shape.height(x, z) + rad * sy * lift, z], scale: [1.15, sy, 1],
      rotation: stack ? [0.04 * i, i * 1.3, 0.03] : [0.2 * i, i * 1.3, 0.1 * i] };
    add(m, { color: pal.rock, roughness: 0.78, clearcoat: 0.15 }, tr);
    const M = E.mat4.trs(tr.position, tr.rotation, tr.scale), P = m.positions, wl = base + level;
    let rw = 0;
    for (let k = 0; k < P.length; k += 3) { const p = E.mat4.transformPoint(M, [P[k], P[k + 1], P[k + 2]]); if (Math.abs(p[1] - wl) < 0.025) rw = Math.max(rw, Math.hypot(p[0] - x, p[2] - z)); }
    if (rw > 0) blockers.push([x, z, rw * 0.75]);
  });

  // vegetation
  add(buildBushes(shape, pal, seed + 5, BUSHES, 0, opts.bushDetail ?? 2), { color: '#FFFFFF', roughness: 0.86, specular: 0.5 }, { position: [0, base, 0] });
  const palms = [];
  if (opts.palms !== false) {
    const rng = E.makeNoise(seed + 17);
    for (const [x, z, h, la, lk, turn] of ISLAND_PALMS) {
      const lean = [Math.cos(la) * h * lk, Math.sin(la) * h * lk];
      const p = buildPalm(h, lean, turn, rng, pal);
      const pos = [x, base + shape.height(x, z) - 0.006, z];
      const parts = [
        add(p.trunk, { color: '#FFFFFF', roughness: 0.82 }, { position: pos }),
        add(p.fronds, { color: '#FFFFFF', roughness: 0.6, specular: 0.6, clearcoat: 0.15, clearcoatRoughness: 0.3, doubleSided: true }, { position: pos }),
        add(p.nuts, { color: '#FFFFFF', roughness: 0.55, clearcoat: 0.2 }, { position: pos }),
      ];
      palms.push({ parts, phase: x * 7 + z * 3, h });
    }
  }

  // ── sim setup (same as coast: the sea ring around the island) ──
  const nx = D.nx, nz = D.nz, dx = geo.dx, dz = geo.dz, hw = geo.hw, hd = geo.hd;
  const N = nx * nz, bed = new Float32Array(N), bedS = new Float32Array(N), wet = new Uint8Array(N), inside = new Uint8Array(N);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const c = j * nx + i, x = -hw + (i + 0.5) * dx, z = -hd + (j + 0.5) * dz;
    inside[c] = rrSdf(x, z, hw, hd, geo.r) <= 0 ? 1 : 0;
    let b = level - shape.height(x, z);
    for (const [bx, bz, br] of blockers) if (Math.hypot(x - bx, z - bz) < br) b = Math.min(b, -0.02);
    bedS[c] = Math.max(-0.05, b);
    bed[c] = Math.max(0, b);
    wet[c] = inside[c] && b > 0.004 ? 1 : 0;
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

  // ── GPU resources (coast water shader, unchanged) ──
  const dev = engine.device;
  const simTex = dev.createTexture({ label: 'island-sim', size: [nx, nz], format: 'rgba32float', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
  const upload = () => { pack(); dev.queue.writeTexture({ texture: simTex }, tex, { bytesPerRow: nx * 16, rowsPerImage: nz }, [nx, nz, 1]); };
  const ubuf = dev.createBuffer({ label: 'island-water', size: 128, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const deep = E.color(pal.water), shal = E.color(pal.shallow), foamC = E.color(pal.foam);
  const sdir = V.norm([-0.45, 0, -0.9]);
  dev.queue.writeBuffer(ubuf, 0, new Float32Array([
    hw, hd, geo.r, dx,
    nx, nz, 1 / dx, 1 / dz,
    0, base, 0, base + level,
    deep[0], deep[1], deep[2], opts.absorption ?? 0.95,
    shal[0], shal[1], shal[2], opts.refraction ?? 1.0,
    foamC[0], foamC[1], foamC[2], opts.caustics ?? 1.15,
    sdir[0], sdir[2], opts.swell ?? 0.003, 1.0,
    0, 0, 0, 0,
  ]));
  upload();
  const S = GPUShaderStage;
  const layout1 = dev.createBindGroupLayout({ label: 'island-water', entries: [
    { binding: 0, visibility: S.VERTEX | S.FRAGMENT, texture: { sampleType: 'unfilterable-float' } },
    { binding: 1, visibility: S.VERTEX | S.FRAGMENT, buffer: { type: 'uniform' } }] });
  const bg1 = dev.createBindGroup({ layout: layout1, entries: [{ binding: 0, resource: simTex.createView() }, { binding: 1, resource: { buffer: ubuf } }] });

  let pipe = null, disposed = false;
  const report = (m) => { E.gpuErrors.push('island: ' + m); console.error('[island] ' + m); };
  const drawWater = want('water');
  const ready = (async () => {
    if (!drawWater) return true;   // extended mode: the caller draws the sea from simTex
    if (PATCH_MISSING.length) console.warn('[island] coast water shader changed; patch not applied: ' + PATCH_MISSING.join(', '));
    const code = E.WGSL.frame + E.WGSL.trans + ISLAND_WATER_WGSL;
    const mod = dev.createShaderModule({ label: 'island-water', code });
    const info = await mod.getCompilationInfo();
    let bad = false;
    for (const m of info.messages) { const s = `wgsl ${m.type} L${m.lineNum}:${m.linePos} ${m.message}`; if (m.type === 'error') { bad = true; report(s); } else console.warn('[island] ' + s); }
    if (bad) return false;
    dev.pushErrorScope('validation');
    let p = null;
    try {
      p = await dev.createRenderPipelineAsync({
        label: 'island-water',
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
    if (!pipe || !drawWater) return;
    const p = ctx.pass, g = engine.upload(geo.sea);
    p.setPipeline(pipe);
    p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, bg1); p.setBindGroup(2, ctx.bindGroups.trans);
    p.setVertexBuffer(0, g.vb); p.setIndexBuffer(g.ib, 'uint32'); p.drawIndexed(g.count);
  };
  if (drawWater) scene.onTransparent = onTransparent;

  // ── per-frame ──
  const sway = opts.sway ?? 1;
  let lastT = null;
  const update = (t, dt) => {
    if (disposed || t === lastT) return;
    if (dt == null) dt = lastT == null ? 1 / 60 : t - lastT;
    lastT = t;
    sim.advance(Math.min(dt, 0.1));
    upload();
    // palms: slow sway about the trunk base (a sea breeze from the swell direction)
    for (const pm of palms) {
      const a = sway * 0.018 * (0.6 * Math.sin(t * 0.9 + pm.phase) + 0.4 * Math.sin(t * 1.7 + pm.phase * 1.3));
      const r = [a * sdir[2], 0, -a * sdir[0]];
      for (const it of pm.parts) it.rotation = r;
    }
    if (sim.energy > 1e-7 && !engine.viewports.some((v) => v.scene === scene && v.live)) queueMicrotask(() => { if (!disposed) scene.changed(); });
  };
  const prevUpdate = scene.update;
  if (opts.autoUpdate !== false) scene.update = (t, dt) => { if (prevUpdate) prevUpdate(t, dt); update(t, dt); };

  // ── pointer: press = ripple, drag = wake ──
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
    const dy = b[1] - a[1], wl = base + level;
    if (Math.abs(dy) < 1e-6) return null;
    const k = (wl - a[1]) / dy; if (k < 0) return null;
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
      sim.poke(p[0], p[1], -0.022, 0.045, 0.6);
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
      const amp = -0.0055 * Math.max(0.25, Math.min(1, speed / 1.2));
      const n = Math.min(24, Math.ceil(len / 0.022));
      for (let k = 1; k <= n; k++) { const u = k / n; sim.poke(d.p[0] + (p[0] - d.p[0]) * u, d.p[1] + (p[1] - d.p[1]) * u, amp, 0.03, 0.08); }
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

  return { update, onPointer, dispose, sim, items, ready, dims: D,
    shape, geo, pal, simTex, wet, inside, blockers, hitWater };
}

/** Internals for offline checks (no GPU needed). */
export const _islandInternal = { makeShape, paintTerrain, buildPalm, buildBushes, BUSHES, ISLAND_WATER_WGSL };
