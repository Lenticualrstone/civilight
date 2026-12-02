// Civilight 3D prototype — "검은사막" EXTENDED: the black-desert BLOCK (scenes/desert-black.js) kept exactly as the
// centre of a black volcanic sand sea that continues outward (full-bleed square background, no block).
// Black sand and basalt columns only — no plants.
//
// What is the same as the block (built by createBlackDesert itself, extended mode):
//   seed, wind, the dune function (makeShape: same warp, phase, profile, normalisation), the sand colour rule,
//   the basalt column outcrops, boulders and lava fragments (same placement), palette, materials, the cool harsh sun,
//   the shared granular sand shader (grain speckle, ripples, glints, blue-violet sheen) and the blowing black grit.
// What is switched off: the side cut and bottom cap, the pale floor with its contact shadow, the hidden proxy surface
//   (the sand surface itself casts the dune shadows).
// What is added around it:
//   • one sand grid aligned with the block's own grid (inside the footprint the block's own vertices: same heights,
//     normals, colours), continued outward with growing cells; outside, the same dune function with extensions that
//     all ramp in from zero at the old border: taller dunes away from the block, softer brinks where cells grow, and
//     a rising black dune sea behind and on both flanks that closes the view;
//   • more basalt column outcrops built by the block's own buildColumns (standing clusters, broken ones with toppled
//     segments) at the block's density, and a few big column outcrops (cliff-like clusters) in the dune wall behind;
//   • boulders and lava fragments by the block's own buildRocks (talus around the outcrops, a sparse spread);
//   • the blowing grit over the whole visible area (createSandWind, the block's particle density);
//   • the pale cool haze (engine fog in the block's fog colour) for depth.
//
//   import { createBlackDesertExtended } from './scenes/desert-black-extended.js';
//   const x = createBlackDesertExtended(engine, scene, {});
//   const cam = new E.OrbitCamera({ ...x.camera, mode: 'tilt', tiltDeg: 1.5 });
//   const vp = engine.addViewport({ element, scene, camera: cam, ...x.viewport });
//   x.onPointer(e, vp); x.setOutline(true); x.dispose();

import * as E from '../engine.js';
import { createBlackDesert, BLACK_DESERT_DIMS, BLACK_DESERT_ENV, BLACK_DESERT_OUTCROPS, _blackDesertInternal as BD } from './desert-black.js';
import { extCamera, axisCoords, camFrame, wedge, gridMesh, scatter, rrSdf, createOutline } from './desert-gold-extended.js';

const V = E.vec3;
const cl = (x) => Math.max(0, Math.min(1, x));
const sm = (a, b, x) => { const t = cl((x - a) / (b - a)); return t * t * (3 - 2 * t); };

const D = BLACK_DESERT_DIMS;
const HW = D.slab.width / 2, HR = D.slab.radius;
const YAW = 0.62;

export function blackDesertExtendedCamera(o = {}) {
  return extCamera([0, D.base + D.floor + 0.08, 0], { fov: 58, yaw: YAW, horizon: 0.8, block: 0.1, distance: 2.9, ...o });
}
export const BLACK_DESERT_EXT_CAMERA = blackDesertExtendedCamera();
export const BLACK_DESERT_EXT_VIEWPORT = { radius: 0 };

/**
 * The block's dune field continued past the footprint. Inside (and on the border) it is the block's shape exactly.
 * sample(x, z, cell) → { y (above the slab bottom, incl. lift), lift, prof, u, slip, crest }.
 */
export function makeExtendedShape(shape, seed = 3) {
  const n = shape.noise, n2 = E.makeNoise(seed + 977);
  const { WIND, LAM, WW } = BD;
  const ca = Math.cos(WIND), sa = Math.sin(WIND);
  const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
  const WP = 1.45, SP = 1.25;
  const cy = Math.cos(YAW), sy = Math.sin(YAW);
  const sdf = (x, z) => rrSdf(x, z, HW, HW, HR);
  const liftAt = (x, z, sd) => {
    const a = -(x * sy + z * cy), b = x * cy - z * sy;
    const und = 0.75 + 0.25 * n2.fbm2(x * 0.22 + 4.1, z * 0.22 - 1.3, { octaves: 3 });
    const crestA = 5.4 + 0.9 * n2.fbm2(b * 0.16 + 2.2, 7.3, { octaves: 2 });
    const back = 2.1 * und * sm(1.4, crestA, a) * (1 - 0.35 * sm(crestA, crestA + 4, a));
    const side = 1.0 * und * sm(2.0, 5.5, Math.abs(b)) * sm(-1.5, 2.0, a);
    const far = 4.5 * sm(8, 22, a + 0.4 * Math.abs(b));
    return sm(0.25, 2.2, sd) * (back + side + far);
  };
  const sample = (x, z, cell = 0) => {
    const sd = sdf(x, z);
    if (sd <= 0) { const q = shape.raw(x, z); return { y: shape.fromRaw(q), lift: 0, prof: q.prof, u: q.u, slip: q.slip, crest: q.crest }; }
    const Wn = sm(0, 1.6, sd);
    const wx = x + 0.16 * n.fbm2(x * 0.8 + 3.1, z * 0.8 - 1.7, { octaves: 2 });
    const wz = z + 0.16 * n.fbm2(x * 0.8 - 6.3, z * 0.8 + 4.2, { octaves: 2 });
    const s = wx * ca + wz * sa, t = -wx * sa + wz * ca;
    const ph = s / LAM + 0.22 * Math.sin(t * 2.3 + 0.8) + 0.18 * n.simplex2(t * 1.1 + 9, s * 0.3);
    const f = ph - Math.floor(ph);
    const w = f <= WW ? Math.pow(f / WW, WP) : 1 + WP * (f - WW) / WW;
    const p = f >= WW ? Math.pow((1 - f) / (1 - WW), SP) : 1 + SP * (WW - f) / (1 - WW);
    const kr = 0.07 + Wn * Math.max(0, cell * 1.6 / LAM - 0.07);
    const prof = Math.max(0, smin(w, p, kr));
    const slip = sm(WW - 0.004, WW + 0.02, f) * (1 - sm(0.94, 1.0, f));
    const grow = Wn * (0.5 * sm(0.4, 4.5, sd) + 0.5 * sm(-0.1, 0.5, n2.fbm2(x * 0.35 - 2.7, z * 0.35 + 6.1, { octaves: 3 })) * sm(0.3, 2, sd));
    const amp = Math.max(0.15, 0.62 + 0.45 * n.fbm2(x * 0.7 + 11, z * 0.7 - 5, { octaves: 3 })) * (1 + 1.2 * grow);
    const swell = 0.22 * n.fbm2(x * 0.6 - 2, z * 0.6 + 8, { octaves: 2 });
    const dune = amp * prof + swell;
    const cw = 0.018 + Wn * Math.max(0, cell * 1.2 - 0.018);
    const crest = Math.exp(-((((f - WW) * LAM) / cw) ** 2)) * sm(0.3, 0.6, amp);
    const lift = liftAt(x, z, sd);
    return { y: shape.fromRaw({ dune }) + lift, lift, prof, u: Math.min(1, f / WW), slip, crest };
  };
  return { sample, height: (x, z) => sample(x, z).y, sdf, liftAt };
}

/** Outcrop clusters beyond the block, as BLACK_DESERT_OUTCROPS rows: x, z, column radius, tallest, rings, keep, lean, toppled. */
function placeOutcrops(ext, cam, lim, seed, o = {}) {
  const rn = E.makeNoise(seed + 610), out = [], discs = [];
  for (const [x, z, cr, , rings] of BLACK_DESERT_OUTCROPS) discs.push({ x, z, rad: (rings * 1.6 + 1) * cr + 0.03 });
  const cy = Math.cos(YAW), sy = Math.sin(YAW);
  const free = (x, z, rad) => !discs.some((q) => Math.hypot(q.x - x, q.z - z) < q.rad + rad + 0.12);
  const put = (row) => {
    const [x, z, cr, , rings] = row, rad = (rings * 1.6 + 1) * cr + 0.03;
    if (ext.sdf(x, z) < rad + 0.06 || !free(x, z, rad)) return false;
    const a = -(x * sy + z * cy), b = x * cy - z * sy;
    if (rings >= 2 && Math.abs(b + 0.05) < 0.5 + 0.08 * a && a > 0.9 && a < 7) return false;   // keep the hero cluster the one hero
    out.push(row); discs.push({ x, z, rad });
    return true;
  };
  const dens = o.outcropDensity ?? 1;
  // the block: one tall 2-ring cluster and two low broken 1-ring ones on 5.3 unit² (≈ 0.55 / unit²), here in patches
  scatter(cam, lim, seed + 611, o.reach ?? 11, 14, (x, z, d, rnd) => {
    const patch = sm(-0.2, 0.3, rn.fbm2(x * 0.4 + 1.7, z * 0.4 - 3.3, { octaves: 2 }));
    const rate = 0.6 * dens * patch / (1 + (d / 8) ** 2);
    if (rnd() > rate / 14) return;
    const r = rnd(), lean = [(rnd() - 0.5) * 0.24, (rnd() - 0.5) * 0.24];
    if (r < 0.22) put([x, z, 0.034 + 0.008 * rnd(), 0.12 + 0.1 * rnd(), 2, 0.7 + 0.15 * rnd(), [lean[0] * 0.4, lean[1] * 0.4], Math.floor(rnd() * 3)]);
    else put([x, z, 0.028 + 0.008 * rnd(), 0.035 + 0.05 * rnd(), 1, 0.55 + 0.25 * rnd(), lean, 1 + Math.floor(rnd() * 3)]);
  });
  // column outcrops standing out of the dune wall behind (big, many-column, nearly upright)
  const rb = E.makeNoise(seed + 613).rand;
  for (let k = 0, placed = 0; k < 60 && placed < (o.cliffs ?? 5); k++) {
    const a = 2.7 + 2.6 * rb(), b = (rb() * 2 - 1) * (0.8 + a * 0.5);
    const x = -a * sy + b * cy, z = -a * cy - b * sy;
    const cr = 0.045 + 0.025 * rb();
    if (put([x, z, cr, 0.35 + 0.35 * rb(), 3 + Math.floor(rb() * 2), 0.85, [(rb() - 0.5) * 0.06, (rb() - 0.5) * 0.06], 2 + Math.floor(rb() * 3)])) placed++;
  }
  return out;
}

/**
 * opts: seed (3), relief (1), glint (1), sheen (1), haze (1), camera (partial blackDesertExtendedCamera args or OrbitCamera
 *       options), outline (false), outcropDensity (1), cliffs (5), fragments (600), extent (60), ratio (1.016), windCounts
 * Returns { update, onPointer, dispose, ready, stats, camera, viewport, block, ext, setOutline(on), items }.
 */
export function createBlackDesertExtended(engine, scene, opts = {}) {
  const t0 = performance.now();
  const seed = opts.seed ?? 3;
  const camOpt = opts.camera && opts.camera.target ? { ...BLACK_DESERT_EXT_CAMERA, ...opts.camera } : blackDesertExtendedCamera(opts.camera || {});
  const lim = (camOpt.fov * Math.PI) / 360 + (opts.wedgeMargin ?? 0.2);
  const { eye, fwd } = camFrame(camOpt);
  const items = [];
  const add = (m, mat, tr) => { const it = scene.add(m, mat, tr); items.push(it); return it; };
  let ext = null, terr = null;
  const timing = {};

  const block = createBlackDesert(engine, scene, {
    extended: true, seed, relief: opts.relief, glint: opts.glint, sheen: opts.sheen, haze: opts.haze, palette: opts.palette, environment: false,
    sandMesh: ({ shape, pal, grid, T, colors }) => {
      const tb = performance.now();
      ext = makeExtendedShape(shape, seed);
      const color = BD.makeSandColor(shape, pal);
      const xs = axisCoords(HW, D.nx, opts.ratio ?? 1.016, opts.extent ?? 60, 2.5);
      const keep = wedge(xs, xs, camOpt, lim, 4.2);
      const NX = xs.length, NN = NX * NX, off = (NX - (D.nx + 1)) / 2;   // index of the block's first grid line
      const H = shape.height, e0 = BD.RIP * 0.12;
      const cY = new Float32Array(NN), cA = new Float32Array(NN * 5);
      const pre = (k, x, z, cell) => {
        const s = ext.sample(x, z, cell);
        cY[k] = s.y; cA[k * 5] = s.lift; cA[k * 5 + 1] = s.prof; cA[k * 5 + 2] = s.u; cA[k * 5 + 3] = s.slip; cA[k * 5 + 4] = s.crest;
      };
      terr = gridMesh(xs, xs, keep, (x, z, i, j, cell, k) => {
        const sd = ext.sdf(x, z), bi = i - off, bj = j - off;
        if (sd <= 1e-9) {
          // the block's own vertex: same grid point → its baked height, normal and colour
          const q = bj * (D.nx + 1) + bi;
          if (bi >= 0 && bj >= 0 && bi <= D.nx && bj <= D.nx && grid.gx[q] === x && grid.gz[q] === z)
            return { y: D.base + T.Y[q], n: [T.NRM[q * 3], T.NRM[q * 3 + 1], T.NRM[q * 3 + 2]], uv: [T.CREST[q], T.SLIP[q]], c: [colors[q * 3], colors[q * 3 + 1], colors[q * 3 + 2]] };
          // corner points (the block pulls them onto the arc): the same functions at this point
          const r = shape.raw(x, z), y = shape.fromRaw(r);
          const n = V.norm([-(H(x + e0, z) - H(x - e0, z)) / (2 * e0), 1, -(H(x, z + e0) - H(x, z - e0)) / (2 * e0)]);
          return { y: D.base + y, n, uv: [r.crest, r.slip], c: color(x, z, r.slip, r.u, r.prof, r.crest) };
        }
        let n;
        if (sd < 0.05) {
          const h = (xx, zz) => ext.sample(xx, zz, cell).y;
          n = V.norm([-(h(x + e0, z) - h(x - e0, z)) / (2 * e0), 1, -(h(x, z + e0) - h(x, z - e0)) / (2 * e0)]);
        } else {
          const il = Math.max(0, i - 1), ir = Math.min(NX - 1, i + 1), jd = Math.max(0, j - 1), ju = Math.min(NX - 1, j + 1);
          n = V.norm([-(cY[j * NX + ir] - cY[j * NX + il]) / (xs[ir] - xs[il]), 1, -(cY[ju * NX + i] - cY[jd * NX + i]) / (xs[ju] - xs[jd])]);
        }
        const o = k * 5;
        return { y: D.base + cY[k], n, uv: [cA[o + 4], cA[o + 3]], c: color(x, z, cA[o + 3], cA[o + 2], cA[o + 1], cA[o + 4]) };
      }, (k, x, z, cell) => { if (ext.sdf(x, z) > 0) pre(k, x, z, cell); else cY[k] = H(x, z); });
      terr.grid = [NX, NX];
      timing.terrain = Math.round(performance.now() - tb);
      return terr;
    },
    windArea: () => {
      const R = opts.windRadius ?? 4.2, k = (2 * R) ** 2 / (D.slab.width * D.slab.depth) * 0.9;
      const cx = eye[0] + fwd[0] * (R + 0.6), cz = eye[2] + fwd[1] * (R + 0.6);
      const crest = (x, z) => { const s = ext.sample(x, z); return Math.min(1, s.crest * 1.3) * Math.min(1, s.prof * 1.2); };
      return { cx, cz, hw: R, hd: R, r: 1.2, nh: 257, height: (x, z) => ext.sample(x, z).y, crest,
        counts: { salt: Math.round(2600 * k), plume: Math.round(2400 * k), sheet: Math.round(110 * k), ...(opts.windCounts || {}) }, tries: 4e6, crestMap: true };
    },
  });
  const tBlock = performance.now();
  if (opts.environment !== false) { scene.setEnvironment({ ...BLACK_DESERT_ENV, fog: opts.fog ?? 0.04 }); scene.shadow.softness = 2.2; }

  // basalt column outcrops beyond the block: the block's buildColumns over a new list (same generator)
  const rows = placeOutcrops(ext, camOpt, lim, seed, opts);
  const extShape = { height: ext.height };
  const cols = BD.buildColumns(extShape, block.pal, seed + 1000, rows);
  if (cols.mesh) add(cols.mesh, { color: '#FFFFFF', roughness: 0.62, specular: 0.9 }, { position: [0, D.base, 0] });   // the block columns' material
  const tCols = performance.now();
  // boulders and lava fragments: the block's buildRocks (talus around the new outcrops, a sparse spread near the eye)
  const rb = E.makeNoise(seed + 733).rand;
  const boulders = [];
  scatter(camOpt, lim, seed + 734, 9, 6, (x, z, d, rnd) => {
    // (not right under the camera: the block's boulders are angular detail-2 rocks, meant to be seen at card scale)
    if (ext.sdf(x, z) < 0.15 || d < 2.4 || rnd() > (0.75 / (1 + (d / 6) ** 2)) / 6) return;
    if (cols.centres.some((c) => Math.hypot(x - c[0], z - c[1]) < c[2] + 0.08)) return;
    boulders.push([x, z, 0.04 + 0.035 * rnd()]);
  });
  void rb;
  const reachF = opts.fragmentReach ?? 5.5;
  const rocks = BD.buildRocks(extShape, { hw: HW, hd: HW, r: HR }, block.pal, opts.fragments ?? 600, cols.centres, seed + 1000, {
    boulders, tries: 60000,
    spread: (rand) => { const a = (rand() * 2 - 1) * lim, d = 0.4 + reachF * Math.sqrt(rand()); const ang = Math.atan2(fwd[0], fwd[1]) + a; return [eye[0] + Math.sin(ang) * d, eye[2] + Math.cos(ang) * d]; },
    inside: (x, z) => ext.sdf(x, z) > 0.04 && Math.hypot(x - eye[0], z - eye[2]) < reachF + 1.5,
  });
  if (rocks) add(rocks, { color: '#FFFFFF', roughness: 0.84 }, { position: [0, D.base, 0] });   // the block rocks' material
  const tRocks = performance.now();

  const prevFit = scene.shadow.fit;
  scene.shadow.fit = opts.shadowFit || { center: [eye[0] + fwd[0] * 3.2, 0.6, eye[2] + fwd[1] * 3.2], radius: 4.6 };

  const outline = createOutline(engine, { hw: HW, r: HR, yAt: (x, z) => D.base + ext.height(x, z), label: 'desert-black-ext-outline' });
  let showOutline = !!opts.outline, disposed = false;
  const prevT = scene.onTransparent;
  const onTransparent = (ctx) => { if (prevT) prevT(ctx); if (!disposed && showOutline) outline.draw(ctx); };
  scene.onTransparent = onTransparent;
  const ready = Promise.all([block.ready, outline.ready]).then(([a, b]) => !!(a && b) && !disposed);

  // a tap sends a gust of grit
  let gust = 0;
  const baseHaze = opts.haze ?? 1;
  const update = (t, dt) => {
    if (gust > 0.001) { gust *= Math.exp(-(dt || 0.016) * 1.1); block.setHaze(baseHaze * (1 + 0.9 * gust)); if (gust <= 0.001) block.setHaze(baseHaze); else queueMicrotask(() => !disposed && scene.changed()); }
  };
  const prevUpdate = scene.update;
  if (opts.autoUpdate !== false) scene.update = (t, dt) => { if (prevUpdate) prevUpdate(t, dt); update(t, dt); };
  const onPointer = (e, vp) => {
    if (disposed || !vp) return false;
    if (e.type === 'pointerdown') { gust = 1; scene.changed(); vp.invalidate?.(); }
    return false;
  };
  const setOutline = (on) => { showOutline = !!on; scene.changed(); };
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    if (scene.onTransparent === onTransparent) scene.onTransparent = prevT || null;
    if (opts.autoUpdate !== false && scene.update) scene.update = prevUpdate || null;
    for (const it of items) scene.remove(it);
    scene.shadow.fit = prevFit;
    block.dispose();
    scene.changed();
  };

  const vc = (m) => m.positions.length / 3;
  const blockVerts = block.items.reduce((s, it) => s + vc(it.mesh), 0);
  const stats = {
    buildMs: Math.round(performance.now() - t0),
    phases: { blockAndTerrain: Math.round(tBlock - t0), ...timing, columns: Math.round(tCols - tBlock), rocks: Math.round(tRocks - tCols) },
    vertices: vc(terr) + (cols.mesh ? vc(cols.mesh) : 0) + (rocks ? vc(rocks) : 0) + blockVerts + block.wind.count * 6,
    terrain: vc(terr), terrainGrid: terr.grid, triangles: terr.indices.length / 3,
    outcrops: rows.length, columnVertices: cols.mesh ? vc(cols.mesh) : 0, rockVertices: rocks ? vc(rocks) : 0, boulders: boulders.length,
    blockObjectVertices: blockVerts, windParticles: block.wind.count,
  };
  return { update, onPointer, dispose, ready, stats, camera: { ...camOpt }, viewport: BLACK_DESERT_EXT_VIEWPORT, block, ext, items, setOutline };
}
