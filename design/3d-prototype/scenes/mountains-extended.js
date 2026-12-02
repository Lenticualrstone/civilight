// Civilight 3D prototype — "산맥" EXTENDED: the mountain BLOCK (scenes/mountains.js) kept exactly as the centre of a
// range that continues outward (full-bleed square background, no block).
//
// What is the same as the block (built by createMountains itself, extended mode):
//   seed, height function (ridged multifractal massif, summit cones, foothills, valley noise), colour rule
//   (mountainTerrainColor: rock / scree / meadow / soil / snow by height, slope and cavity, baked AO), conifers and
//   stones (same placement, same lathe spruce, same displaced stones — smooth instead of faceted), palette, sun,
//   environment and the valley mist (spread past the footprint).
// What is switched off: the side cut + bottom cap, the floor with its contact shadow.
// What is added around it:
//   • one terrain grid aligned with the block's own grid (the same grid points, heights, normals and colours inside
//     the footprint), continued outward with cells growing geometrically; outside, the block-only limit is lifted (the
//     "ease down toward the cut" rim factor), so the main ridge and the foothills run on, and a higher range of the
//     same ridged generator (at a larger scale) closes the back and the upper corners: the view ends on near rock and
//     snow, not on sky. Everything outside ramps in with smoothstep(distance outside the footprint) — no seam;
//   • the block's colour rule with the snow line scaled to the bigger relief (snow caps, bare rock below), fine colour
//     noise fading on large far cells;
//   • conifer stands and scree / boulders at the block's own density (same rules: valley flats below the tree line,
//     mid-slope scree fans, a few boulders on the flats), fading with distance from the camera.
//
//   import { createMountainsExtended } from './scenes/mountains-extended.js';
//   const x = createMountainsExtended(engine, scene, {});
//   const cam = new E.OrbitCamera({ ...x.camera, mode: 'tilt', tiltDeg: 1.5 });
//   const vp = engine.addViewport({ element, scene, camera: cam, ...x.viewport });
//   x.setOutline(true); x.dispose();
//
// The grid is culled to the camera's horizontal view wedge (+ margin): use mode 'tilt' or keep orbiting small.

import * as E from '../engine.js';
import { createMountains, MOUNTAIN_DIMS, MOUNTAIN_PALETTE, mountainTerrainColor, _mountainInternal as MI } from './mountains.js';
import { cl, sm, rrSdf, axisCoords, camFrame, wedge, scatter, extCamera, gridMesh, outlineRibbon, createOutline } from './extend-terrain.js';

const V = E.vec3;
const D = MOUNTAIN_DIMS;
const YAW = 0.62;   // the block's viewing yaw (fixed in the world: the backdrop range is placed relative to it)

// ───────────────────────────── camera ─────────────────────────────
/** Low and close: the block's yaw, looking slightly down at the massif; the backdrop range hides the horizon. */
export function mountainsExtendedCamera({ fov = 46, yaw = YAW, pitch = 0.36, distance = 3.2, tx = 0.0, ty = 0.6, tz = -0.15 } = {}) {
  return extCamera({ target: [tx, D.base + ty, tz], yaw, pitch, distance, fov, near: 0.04, far: 400 });
}
export const MOUNTAINS_EXT_VIEWPORT = { radius: 0 };

// ───────────────────────────── extended height (pure) ─────────────────────────────
/**
 * Inside the footprint heightAt === shape.height exactly. Outside: the block's own terms with the rim factor lifted
 * (ramping from its value at the border), plus a higher backdrop range of the same ridged generator; all ramps start at
 * zero on the border. spanAt(x, z) is the height span used to normalise heights for the colour / tree-line rules.
 */
export function makeMountainsExtShape(shape, seed = 5) {
  const { slab, floor } = D, hw = slab.width / 2, hd = slab.depth / 2, r = slab.radius;
  const n2 = E.makeNoise(seed + 311);
  const fw = [-Math.sin(YAW), -Math.cos(YAW)], rt = [Math.cos(YAW), -Math.sin(YAW)];
  const span0 = shape.top - floor, k = shape.k;
  const sdf = (x, z) => rrSdf(x, z, hw, hd, r);
  const heightAt = (x, z) => {
    const sd = sdf(x, z);
    if (sd <= 0) return shape.height(x, z);
    const q = shape.raw(x, z);
    const rimX = q.rim + (1 - q.rim) * sm(0, 1.4, sd);
    const mtn = (q.massif * (0.16 + 0.5 * q.R) + q.cones * (0.62 + 0.62 * q.R) + q.footRaw) * rimX;
    let y = floor + q.valley + mtn * k;
    const W = sm(0, 2.2, sd);
    const a = x * fw[0] + z * fw[1], b = x * rt[0] + z * rt[1];
    // the backdrop: the same ridged multifractal at ~2.6x the scale, rising behind the massif and on the far sides
    const back = sm(0.2, 3.2, a) * (0.7 + 0.5 * sm(3, 7, a));
    const side = sm(2.4, 5.0, Math.abs(b)) * sm(-3.0, 0.5, a) * 0.75;
    if (back > 0 || side > 0) {
      const Rb = shape.ridged(x * 0.42 + 4.1, z * 0.42 - 6.3);
      const lane = 0.5 + 0.5 * n2.fbm2(x * 0.12 + 2.2, z * 0.12 - 1.4, { octaves: 2 });
      const env = Math.max(back, side) * (0.75 + 0.5 * lane);
      // broad massifs (low-frequency) carry the ridged relief, so the range clumps into peaks and saddles, not needles
      const B = Math.max(0, 0.3 + n2.fbm2(x * 0.24 - 1.3, z * 0.24 + 3.7, { octaves: 3 }));
      y += W * env * (0.12 + 0.65 * B + 1.15 * B * Rb + 0.2 * Rb * Rb);
    }
    // far ranges, higher with distance: the top of the view always ends on mountains
    const fr = sm(4, 16, a);
    if (fr > 0) y += W * fr * (1.0 + 2.2 * shape.ridged(x * 0.16 - 2.7, z * 0.16 + 8.1) + 0.8 * Math.max(0, n2.fbm2(x * 0.07, z * 0.07, { octaves: 3 })));
    // rolling meadow ground and low forested knolls in the valleys in front and between the ranges
    const fv = 1 - sm(0.5, 2.5, a);
    y += W * 0.03 * n2.fbm2(x * 0.9 - 3.1, z * 0.9 + 1.7, { octaves: 3 });
    if (fv > 0) y += W * 0.09 * Math.max(0, n2.fbm2(x * 0.55 + 7.7, z * 0.55 - 2.9, { octaves: 3 })) * fv;
    return y;
  };
  const spanAt = (x, z) => span0 * (1 + 1.8 * sm(0.6, 4.5, Math.max(0, sdf(x, z))));
  return { heightAt, spanAt, sdf, hw, hd, r };
}

// ───────────────────────────── terrain ─────────────────────────────
function buildTerrain(shape, ext, pal, snowLine, cam, lim, o) {
  const { slab, nx, floor } = D, dx = slab.width / nx;
  const xs = axisCoords(slab.width, nx, o.terrainFine ?? 90, o.terrainRatio ?? 1.02, o.terrainExtent ?? 120), zs = xs;
  const NX = xs.length, NZ = zs.length, NN = NX * NZ;
  const keep = wedge(xs, zs, cam, lim, o.nearR2 ?? 9);
  // which grid points are needed: used corners, dilated by 4 cells for normals and cavity
  const used = new Uint8Array(NN);
  for (let j = 0; j < NZ - 1; j++) for (let i = 0; i < NX - 1; i++) if (keep(i, j)) { const a = j * NX + i; used[a] = used[a + 1] = used[a + NX] = used[a + NX + 1] = 1; }
  const need = new Uint8Array(NN), R = 4, rad = 0.035;
  const step = (i) => { const c = xs[Math.min(NX - 1, i + 1)] - xs[Math.max(0, i - 1)]; return Math.max(1, Math.min(R, Math.round(rad / (c * 0.5)))); };
  for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) if (used[j * NX + i]) {
    const R = Math.max(step(i), step(j));
    for (let b = -R; b <= R; b++) { const jj = j + b; if (jj >= 0 && jj < NZ) need[jj * NX + i] = 1; }
    for (let a = -R; a <= R; a++) { const ii = i + a; if (ii >= 0 && ii < NX) need[j * NX + ii] = 1; }
  }
  const Hn = new Float32Array(NN);
  for (let k = 0; k < NN; k++) if (need[k]) Hn[k] = ext.heightAt(xs[k % NX], zs[(k / NX) | 0]);
  const H0 = shape.height, e = dx * 0.7, span0 = shape.top - floor;
  const color = mountainTerrainColor(shape, pal, snowLine);
  const YV = [];
  const mesh = gridMesh(xs, zs, keep, (i, j, v, P, N, U, C) => {
    const k = j * NX + i, x = xs[i], z = zs[j], y = Hn[k];
    let nrm, cav, hn;
    if (ext.sdf(x, z) < 0.03) {   // inside (and on) the footprint: exactly the block's sampleTerrain
      nrm = V.norm([-(H0(x + e, z) - H0(x - e, z)) / (2 * e), 1, -(H0(x, z + e) - H0(x, z - e)) / (2 * e)]);
      cav = y - (H0(x + rad, z) + H0(x - rad, z) + H0(x, z + rad) + H0(x, z - rad)) * 0.25;
      hn = (y - floor) / span0;
    } else {
      const il = Math.max(0, i - 1), ir = Math.min(NX - 1, i + 1), jd = Math.max(0, j - 1), ju = Math.min(NZ - 1, j + 1);
      const hx = (Hn[j * NX + ir] - Hn[j * NX + il]) / (xs[ir] - xs[il]), hz = (Hn[ju * NX + i] - Hn[jd * NX + i]) / (zs[ju] - zs[jd]);
      nrm = V.norm([-hx, 1, -hz]);
      // cavity at the block's radius where the grid is fine, at one cell further out
      const cell = xs[ir] - xs[il];
      const s = Math.max(1, Math.min(R, Math.round(rad / (cell * 0.5)), Math.max(step(i), step(j))));
      const g = (ii, jj) => Hn[Math.max(0, Math.min(NZ - 1, jj)) * NX + Math.max(0, Math.min(NX - 1, ii))];
      cav = y - (g(i + s, j) + g(i - s, j) + g(i, j + s) + g(i, j - s)) * 0.25;
      cav *= Math.min(1, rad / Math.max(1e-4, s * cell * 0.5));
      hn = (y - floor) / ext.spanAt(x, z);
    }
    const cell = Math.max(xs[Math.min(NX - 1, i + 1)] - xs[i], zs[Math.min(NZ - 1, j + 1)] - zs[j]);
    const c = color(x, z, hn, nrm[1], cav, 1 - sm(0.02, 0.07, cell));
    P[v * 3] = x; P[v * 3 + 1] = y; P[v * 3 + 2] = z;
    N.set(nrm, v * 3); C.set(c, v * 3); U[v * 2] = (x + slab.width / 2) / slab.width; U[v * 2 + 1] = (z + slab.depth / 2) / slab.depth;
    YV[v] = y;
  }, { heights: YV });
  return { mesh, grid: [NX, NZ] };
}

// ───────────────────────────── conifers + stones (the block's generators, at the block's density) ─────────────────────────────
function probeExt(ext, x, z) {
  const H = ext.heightAt, e = 0.012, y = H(x, z);
  const ny = V.norm([-(H(x + e, z) - H(x - e, z)) / (2 * e), 1, -(H(x, z + e) - H(x, z - e)) / (2 * e)])[1];
  return { y, ny, hn: (y - D.floor) / ext.spanAt(x, z) };
}

const CROWN = [[0, 0.16], [0.2, 0.2], [0.07, 0.42], [0.17, 0.44], [0.055, 0.64], [0.13, 0.66], [0.035, 0.84], [0.075, 0.85], [0, 1.0]];
const TRUNK = [[0, -0.06], [0.03, -0.06], [0.03, -0.06], [0.025, 0.2], [0, 0.2]];

function placeTrees(shape, ext, cam, lim, seed, o) {
  const picks = [], grid = new Map(), key = (x, z) => Math.floor(x / 0.07) + ',' + Math.floor(z / 0.07);
  const far = (x, z) => { const ci = Math.floor(x / 0.07), cj = Math.floor(z / 0.07); for (let j = cj - 1; j <= cj + 1; j++) for (let i = ci - 1; i <= ci + 1; i++) for (const q of grid.get(i + ',' + j) || []) if (Math.hypot(q[0] - x, q[1] - z) < 0.065) return false; return true; };
  const dens = 55 * (o.treeDensity ?? 1), budget = o.trees ?? 2600;
  const fn = (x, z, d, rnd) => {
    if (picks.length >= budget) return false;
    if (ext.sdf(x, z) < 0.02) return;
    const fall = 1 / (1 + (d / 9) ** 2);
    if (rnd() > dens * fall / fn.c) return;
    const p = probeExt(ext, x, z);
    if (p.ny < 0.9 || p.hn > 0.26) return;
    if (shape.noise.fbm2(x * 2.4 + 9, z * 2.4, { octaves: 2 }) < -0.05) return;   // stands, not an even carpet (the block's rule)
    if (!far(x, z)) return;
    picks.push([x, z, p.y, p.hn, d]);
    const kk = key(x, z); if (!grid.has(kk)) grid.set(kk, []); grid.get(kk).push([x, z]);
  };
  fn.c = 60;
  scatter(cam, lim, seed + 91, o.treeReach ?? 16, fn.c, fn);
  return picks;
}
function buildTrees(picks, pal, seed) {
  const rand = E.makeNoise(seed + 92).rand, parts = [];
  const crowns = [10, 8, 6].map((s, l) => ({ s, l })), trunks = [6, 5, 4];
  for (const [x, z, y, hn, d] of picks) {
    const h = (0.1 + 0.07 * rand()) * (1 - 0.35 * cl(hn / 0.26));
    const tone = 0.82 + 0.3 * rand();
    const lod = d < 4 ? 0 : d < 9 ? 1 : 2;
    const M = E.mat4.trs([x, y - 0.004, z], [0, rand() * 6.283, 0], [h, h, h]);
    parts.push(E.transformMesh(E.lathe(CROWN, { segments: crowns[lod].s, color: MI.shadeHex(pal.conifer, tone) }), M));
    if (lod < 2) parts.push(E.transformMesh(E.lathe(TRUNK, { segments: trunks[lod], color: pal.trunk }), M));
  }
  return parts.length ? E.mergeMeshes(parts) : null;
}

function placeStones(ext, cam, lim, seed, o) {
  const out = [];
  const dens = 60 * (o.stoneDensity ?? 1), budget = o.stones ?? 5000;
  const fn = (x, z, d, rnd) => {
    if (out.length >= budget) return false;
    if (ext.sdf(x, z) < 0.03) return;
    const fall = sm(7, 2.5, d);
    if (rnd() > dens * fall / fn.c) return;
    const p = probeExt(ext, x, z);
    const scree = p.ny > 0.5 && p.ny < 0.93 && p.hn > 0.04 && p.hn < 0.55;
    const boulder = p.ny > 0.9 && p.hn < 0.2 && rnd() < 0.08;
    if (!scree && !boulder) return;
    const rad = boulder ? 0.022 + 0.02 * rnd() : 0.006 + 0.01 * rnd();
    out.push({ x, z, y: p.y, rad, boulder, tone: 0.78 + 0.3 * rnd(), rot: [rnd() * 3, rnd() * 6.283, rnd() * 3], d });
  };
  fn.c = 120;
  scatter(cam, lim, seed + 47, 7.5, fn.c, fn);
  return out;
}
function buildStones(list, pal, seed) {
  const rng = E.makeNoise(seed + 48), parts = [];
  list.forEach((s, k) => {
    const i = k + 150;
    const m = E.icosphere({ radius: s.rad, detail: s.d < 3.5 || s.boulder ? 2 : 1, flat: false, color: MI.shadeHex(s.boulder ? pal.rock : pal.scree, s.tone),
      displace: (v) => 0.25 * rng.simplex3(v[0] * 2.3 + i * 1.7, v[1] * 2.3, v[2] * 2.3) });
    parts.push(E.transformMesh(m, E.mat4.trs([s.x, s.y + s.rad * 0.25, s.z], s.rot, [1.2, 0.7, 1])));
  });
  return parts.length ? E.mergeMeshes(parts) : null;
}

// ───────────────────────────── createMountainsExtended ─────────────────────────────
/**
 * opts: seed (5), palette, snowLine (0.46), mist (0.5: the low, grazing view looks through more of it than the card), camera (partial mountainsExtendedCamera() args, or full OrbitCamera
 *       options with a target), trees (budget 2600), treeDensity (1 = the block's), stones (5000), stoneDensity (1),
 *       outline (false), wedgeMargin (0.3 rad), autoUpdate (true), environment (true)
 * Returns { update, onPointer, dispose, ready, stats, camera, viewport, block, ext, setOutline }.
 */
export function createMountainsExtended(engine, scene, opts = {}) {
  const t0 = performance.now();
  const seed = opts.seed ?? 5, base = D.base;
  const camOpt = opts.camera && opts.camera.target ? { ...mountainsExtendedCamera(), ...opts.camera } : mountainsExtendedCamera(opts.camera || {});
  const lim = (camOpt.fov * Math.PI) / 360 + (opts.wedgeMargin ?? 0.3);
  const block = createMountains(engine, scene, { extended: true, seed, palette: opts.palette, snowLine: opts.snowLine, mist: opts.mist ?? 0.5,
    environment: opts.environment, autoUpdate: opts.autoUpdate, mistExtent: opts.mistExtent ?? 9 });
  const pal = block.pal;
  const tBlock = performance.now();
  const ext = makeMountainsExtShape(block.shape, seed);
  const terr = buildTerrain(block.shape, ext, pal, block.snowLine, camOpt, lim, opts);
  const tTerr = performance.now();
  const treePicks = placeTrees(block.shape, ext, camOpt, lim, seed, opts);
  const trees = buildTrees(treePicks, pal, seed);
  const stoneList = placeStones(ext, camOpt, lim, seed, opts);
  const stones = buildStones(stoneList, pal, seed);
  const tProps = performance.now();
  const items = [];
  const add = (m, mat, tr) => { const it = scene.add(m, mat, tr); items.push(it); return it; };
  add(terr.mesh, { color: '#FFFFFF', roughness: 0.84 }, { position: [0, base, 0] });   // the block terrain's material
  if (trees) add(trees, { color: '#FFFFFF', roughness: 0.86 }, { position: [0, base, 0] });
  if (stones) add(stones, { color: '#FFFFFF', roughness: 0.8, clearcoat: 0.05 }, { position: [0, base, 0] });
  const prevFit = scene.shadow.fit;
  scene.shadow.fit = opts.shadowFit || { center: [-0.6, 0.8, -1.2], radius: 4.6 };
  const outline = createOutline(engine, scene, outlineRibbon(D.slab.width / 2, D.slab.radius, (x, z) => base + ext.heightAt(x, z) + 0.006), !!opts.outline, 'mountains-ext-outline');
  const ready = Promise.all([block.ready, outline.ready]).then(([a, b]) => !!(a && b));

  const dispose = () => {
    for (const it of items) scene.remove(it);
    scene.shadow.fit = prevFit;
    outline.dispose();
    block.dispose();
    scene.changed();
  };
  const vc = (m) => (m ? m.positions.length / 3 : 0);
  const blockVerts = block.items.reduce((s, it) => s + vc(it.mesh), 0);
  const stats = {
    buildMs: Math.round(performance.now() - t0),
    phases: { block: Math.round(tBlock - t0), terrain: Math.round(tTerr - tBlock), props: Math.round(tProps - tTerr) },
    vertices: vc(terr.mesh) + vc(trees) + vc(stones) + blockVerts,
    terrain: vc(terr.mesh), terrainGrid: terr.grid, trees: treePicks.length + block.treeCount, stones: stoneList.length, block: blockVerts,
  };
  return {
    update: block.update, onPointer: () => false, dispose, ready, stats, camera: { ...camOpt }, viewport: MOUNTAINS_EXT_VIEWPORT,
    block, ext, items, setOutline: (on) => outline.set(on), setSnowLine: undefined, setMist: block.setMist,
  };
}

export const _mountainsExtInternal = { makeMountainsExtShape, buildTerrain, placeTrees, placeStones };
void MOUNTAIN_PALETTE;
