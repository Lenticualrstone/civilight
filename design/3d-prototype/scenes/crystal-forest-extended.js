// Civilight 3D prototype — "크리스탈 숲" EXTENDED: the crystal forest BLOCK (scenes/crystal-forest.js) kept exactly as the
// centre of a forest that continues outward (full-bleed square background, no block).
//
// What is the same as the block (built by createCrystalForest itself, extended mode):
//   seed, ground height function, ground colour (light pools, veins, speckle), every tree, shrub, outcrop, the fallen
//   trunk, loose shards, the pond, the crystal grass, butterflies, motes, crown lights, the crystal / grass / pond /
//   glint shaders and the chime.
// What is switched off: the floor, the cut sides and bottom cap.
// What is added around it (all evaluated with the block's own functions and generators):
//   • one ground grid aligned with the block's grid (the same grid lines inside the footprint, the same height and
//     colour there), continued outward with geometrically growing cells. Outside the footprint the block's height
//     function simply continues (it is defined everywhere); extensions ramp in from zero at the old border: soft
//     undulation, root mounds under the new trees, and a valley that closes the view — crystal slopes rising behind
//     and to the sides;
//   • more crystal trees of the block's four species and colour families (buildTree itself), in groves chosen by a
//     low-frequency field, at the block's density near the border and taller, leaf-thinned further out where they form
//     the forest wall; crystal shrubs, quartz outcrops on pale rock, loose shards and fallen trunks at the block's
//     densities; crystal grass made blade by blade with the block's blade rule, dense near the border and thinning
//     (with bigger blades) with distance, the ground tinted by the grass carpet where blades stop;
//   • light motes over the whole clearing; the chime works on the new ground and trees too (rings spread through all).
//
//   import { createCrystalForestExtended } from './scenes/crystal-forest-extended.js';
//   const x = createCrystalForestExtended(engine, scene, {});
//   const cam = new E.OrbitCamera({ ...x.camera, mode: 'tilt', tiltDeg: 1.5 });
//   const vp = engine.addViewport({ element, scene, camera: cam, ...x.viewport });
//   x.onPointer(pointerEvent, vp)    // a tap sends the chime (block or outside)
//   x.setOutline(true)               // dashed outline of the original block footprint
//   x.dispose();
//
// Grids and scattering are culled to the camera's horizontal view wedge (+ margin): use mode 'tilt' or keep orbiting small.

import * as E from '../engine.js';
import { createCrystalForest, CRYSTAL_FOREST_DIMS, CRYSTAL_FOREST_ENV, CRYSTAL_FOREST_PALETTE, CRYSTAL_FOREST_TREES, _crystalForestInternal as CI } from './crystal-forest.js';
import { cl, sm, rrSdf, axisCoords, camFrame, wedge, gridMesh, outlineRibbon, createOutline } from './ext-helpers.js';

const V = E.vec3;
const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const YAW0 = 0.62;   // the block's viewing direction (fixed in the world)

// ───────────────────────────── camera ─────────────────────────────
/** OrbitCamera options for a square viewport: the block's yaw, low and close, looking slightly down; no sky in frame. */
export function crystalForestExtendedCamera({ fov = 32, yaw = YAW0, pitch = 0.27, distance = 5.4, lift = 0.62, tx = -0.12, tz = -0.17 } = {}) {
  const target = [tx, CRYSTAL_FOREST_DIMS.base + lift, tz];
  return { target, yaw, pitch, distance, fov, near: 0.05, far: 400, minPitch: -0.1, maxPitch: 1.2, minDistance: 3, maxDistance: 12 };
}
export const CRYSTAL_FOREST_EXT_CAMERA = crystalForestExtendedCamera();
export const CRYSTAL_FOREST_EXT_VIEWPORT = { radius: 0 };
export const CRYSTAL_FOREST_EXT_ENV = { ...CRYSTAL_FOREST_ENV, fog: 0.065 };

// ───────────────────────────── outer layout: trees, shrubs, outcrops ─────────────────────────────
const FAMILIES = [
  { sp: 'spire', keys: ['aqua', 'sky'], h: [0.62, 1.6] },
  { sp: 'broad', keys: ['violet', 'lilac'], h: [0.6, 1.18] },
  { sp: 'bloom', keys: ['rose', 'blush'], h: [0.45, 0.86] },
  { sp: 'bloom', keys: ['amber', 'honey'], h: [0.4, 0.66] },
];
const SAP_KEYS = ['honey', 'aqua', 'rose', 'violet', 'amber', 'sky'];
const SHRUB_KEYS = ['aqua', 'violet', 'rose', 'amber', 'blush', 'lilac', 'sky'];

/** Away (> 0 behind the block) / right coordinates of the block's view. */
const viewAB = (x, z) => { const s = Math.sin(YAW0), c = Math.cos(YAW0); return [-(x * s + z * c), x * c - z * s]; };

function planOuter(cam, lim, seed, o) {
  const D = CRYSTAL_FOREST_DIMS, hw = D.slab.width / 2, r = D.slab.radius;
  const n = E.makeNoise(seed + 901), R = E.makeNoise(seed + 902), rnd = () => R.rand();
  const { eye, fwd, right } = camFrame(cam);
  const inView = (x, z, pad) => {
    const dx = x - eye[0], dz = z - eye[2], d = Math.hypot(dx, dz);
    if (d < 1.5) return true;
    const a = Math.atan2(dx * right[0] + dz * right[1], dx * fwd[0] + dz * fwd[1]);
    return Math.abs(a) < lim + Math.atan2(pad, d);
  };
  const block = CRYSTAL_FOREST_TREES.map((t) => ({ x: t.x, z: t.z, r: t.sp === 'sapling' ? 0.1 : 0.2 }));
  const trees = [];
  const cell = 0.28, ext = o.reach ?? 11;
  const grid = new Map(), key = (x, z) => Math.floor(x / 0.6) + ',' + Math.floor(z / 0.6);
  const near = (x, z, rad) => {
    for (const b of block) if (Math.hypot(b.x - x, b.z - z) < b.r + rad) return true;
    const ci = Math.floor(x / 0.6), cj = Math.floor(z / 0.6);
    for (let j = cj - 2; j <= cj + 2; j++) for (let i = ci - 2; i <= ci + 2; i++) for (const q of grid.get(i + ',' + j) || []) if (Math.hypot(q.x - x, q.z - z) < q.rad + rad) return true;
    return false;
  };
  const push = (t) => { trees.push(t); const k = key(t.x, t.z); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(t); };
  const cands = [];
  for (let gz = -ext; gz < ext; gz += cell) for (let gx = -ext; gx < ext; gx += cell) cands.push([gx + rnd() * cell, gz + rnd() * cell, rnd()]);
  // nearest first, so the ring at the old border is filled at the block's own density before the wall
  cands.sort((p, q) => Math.hypot(p[0], p[1]) - Math.hypot(q[0], q[1]));
  for (const [x, z, u] of cands) {
    const sd = rrSdf(x, z, hw, hw, r);
    if (sd < 0.14) continue;
    const [a, b] = viewAB(x, z);
    const dEye = Math.hypot(x - eye[0], z - eye[2]);
    if (dEye < 1.2 || dEye > (o.treeReach ?? 13)) continue;
    const far = sm(2.2, 4.5, sd);                               // 0 near the border .. 1 in the forest wall
    const corridor = a < -1.35 && Math.abs(b) < 2.0 + 0.25 * (-a - 1.35);   // between the camera and the block: low plants only
    const fam = FAMILIES[Math.floor(cl(0.5 + 0.85 * n.fbm2(x * 0.33 + 4.1, z * 0.33 - 7.3, { octaves: 2 })) * 3.999)];
    const sap = corridor || u < 0.3;
    // the block: 13 trees + 6 saplings on ~5.3 unit² (≈ 2.4 + 1.1 per unit²); candidates: 12.8 per unit²
    const rate = sap ? (corridor ? 0.015 : 0.09 * (1 - far)) : (0.24 + 0.2 * far) * (0.75 + 0.5 * cl(0.5 + n.fbm2(x * 0.7 - 3, z * 0.7 + 2, { octaves: 2 })));
    if (rnd() > rate / (sap ? 0.3 : 0.7)) continue;
    let t;
    if (sap) t = { sp: 'sapling', x, z, h: 0.22 + 0.1 * rnd(), key: SAP_KEYS[Math.floor(rnd() * SAP_KEYS.length)] };
    else {
      const weep = fam.sp === 'broad' && rnd() < 0.18;
      const k = 1 + far * (0.55 + 0.9 * rnd());                // the wall: taller trees
      t = weep ? { sp: 'weep', x, z, h: (0.75 + 0.15 * rnd()) * k, key: 'lilac' }
        : { sp: fam.sp, x, z, h: (fam.h[0] + (fam.h[1] - fam.h[0]) * rnd() ** 0.8) * k, key: fam.keys[rnd() < 0.62 ? 0 : 1] };
      t.lod = dEye < 6 ? 1 : dEye < 9 ? 0.6 : 0.4;              // far trees: fewer shard leaves (bigger ones)
      t.ls = 1 + 0.4 * far;
    }
    const rad = t.sp === 'sapling' ? 0.1 : 0.17 + 0.09 * t.h;
    if (!inView(x, z, rad + t.h * 0.5) || near(x, z, rad)) continue;
    t.rad = rad;
    push(t);
    if (trees.length >= (o.maxTrees ?? 240)) break;
  }
  // shrubs, outcrops, loose shards, fallen trunks: the block's densities (12 shrubs, 5 outcrops, 46 shards on ~5.3 unit²)
  const shrubs = [], outcrops = [], shards = [], fallen = [];
  const occupied = (x, z, rad) => near(x, z, rad);
  for (let k = 0; k < 4200; k++) {
    const x = (rnd() * 2 - 1) * 6.5, z = (rnd() * 2 - 1) * 6.5, sd = rrSdf(x, z, hw, hw, r);
    if (sd < 0.08 || !inView(x, z, 0.2)) continue;
    const zone = sm(4.5, 2.5, sd);
    const w = rnd();
    if (w < 0.55) { if (rnd() < 0.5 * zone && !occupied(x, z, 0.08)) shrubs.push([x, z, 0.65 + 0.45 * rnd() + 0.3 * (1 - zone), SHRUB_KEYS[Math.floor(rnd() * SHRUB_KEYS.length)]]); }
    else if (w < 0.75) { if (rnd() < 0.42 * zone && !occupied(x, z, 0.12)) outcrops.push([x, z, 0.045 + 0.05 * rnd(), 5 + Math.floor(rnd() * 5), rnd() < 0.35 ? null : SHRUB_KEYS[Math.floor(rnd() * SHRUB_KEYS.length)]]); }
    else if (rnd() < 0.95 * sm(2.2, 0.6, sd)) shards.push([x, z]);
  }
  for (const [x, z, ang, len] of [[1.75, -0.55, 2.2, 0.7], [-1.9, 1.45, 0.4, 0.62], [-0.7, -2.1, 1.1, 0.8]]) {
    if (!inView(x, z, 0.4)) continue;
    fallen.push({ a: [x, z], b: [x + Math.cos(ang) * len, z + Math.sin(ang) * len], r: 0.034 + 0.012 * rnd(), key: ['violet', 'aqua', 'rose'][fallen.length % 3] });
  }
  return { trees, shrubs, outcrops, shards, fallen };
}

// ───────────────────────────── extended height (pure) ─────────────────────────────
/**
 * Inside the footprint heightAt === shape.height exactly; outside the block's height continues (it is defined
 * everywhere) and the extensions ramp in with smoothstep(distance outside the footprint).
 */
export function makeExtendedShape(shape, trees, seed = 5) {
  const D = CRYSTAL_FOREST_DIMS, hw = D.slab.width / 2, r = D.slab.radius;
  const n2 = E.makeNoise(seed + 211);
  const sdf = (x, z) => rrSdf(x, z, hw, hw, r);
  // root mounds of the new trees (the block's rule: 0.022 · h/1.2 · exp(-d²/0.05)), spatially hashed
  const mg = new Map(), mk = (i, j) => i + ',' + j;
  for (const t of trees) {
    if (t.sp === 'sapling') continue;
    const i = Math.floor(t.x / 0.5), j = Math.floor(t.z / 0.5);
    if (!mg.has(mk(i, j))) mg.set(mk(i, j), []);
    mg.get(mk(i, j)).push(t);
  }
  const mounds = (x, z) => {
    let h = 0;
    const ci = Math.floor(x / 0.5), cj = Math.floor(z / 0.5);
    for (let j = cj - 1; j <= cj + 1; j++) for (let i = ci - 1; i <= ci + 1; i++) for (const t of mg.get(mk(i, j)) || []) {
      const d2 = (x - t.x) ** 2 + (z - t.z) ** 2;
      if (d2 < 0.36) h += 0.022 * (t.h / 1.2) * Math.exp(-d2 / 0.05);
    }
    return h;
  };
  const valley = (x, z) => {
    const [a, b] = viewAB(x, z);
    const ridge = 1 - Math.abs(n2.fbm2(x * 0.42 - 3.3, z * 0.42 + 7.7, { octaves: 3 }) * 1.7);
    const back = sm(0.9, 5.5, a) * (1.6 + 0.45 * n2.fbm2(x * 0.22 + 1.3, z * 0.22 - 3.7, { octaves: 3 }) + 0.25 * sm(0.3, 1, ridge));
    const sides = sm(2.3, 6.0, Math.abs(b)) * sm(-4.5, -0.5, a) * (0.85 + 0.3 * n2.fbm2(x * 0.3 - 5, z * 0.3 + 1, { octaves: 2 }));
    return Math.max(back, sides) + 0.25 * Math.min(back, sides);
  };
  const heightAt = (x, z) => {
    const sd = sdf(x, z);
    const h = shape.height(x, z);
    if (sd <= 0) return h;
    const W = sm(0, 1.2, sd), Wf = sm(0.6, 3.2, sd);
    return h + W * (0.05 * n2.fbm2(x * 0.55 + 2.1, z * 0.55 - 4.4, { octaves: 3 }) + 0.012 * n2.fbm2(x * 2.4, z * 2.4, { octaves: 2 }) + mounds(x, z))
      + Wf * valley(x, z);
  };
  return { heightAt, sdf, hw, r };
}

// ───────────────────────────── ground ─────────────────────────────
/** The block's ground colour rule (crystal-forest.js buildBlock) with `detail` fading the fine speckle on large far cells. */
function makeGroundColor(shape, pal, outerPools) {
  const D = CRYSTAL_FOREST_DIMS, nz = shape.noise;
  const col = (k) => E.color(pal[k]);
  const soil = col('soil'), frost = col('frost'), dark = col('dark'), vein = col('vein'), wet = col('wet'), bed = col('bed'), deep = col('deepBed');
  const blockPools = CRYSTAL_FOREST_TREES.filter((t) => t.sp !== 'sapling').map((t) => ({ x: t.x, z: t.z, c: E.color(pal[t.key]), k: t.h }));
  const pg = new Map(), pk = (i, j) => i + ',' + j;
  for (const p of outerPools) { const k = pk(Math.floor(p.x), Math.floor(p.z)); if (!pg.has(k)) pg.set(k, []); pg.get(k).push(p); }
  const poolsNear = (x, z) => {
    const out = [], ci = Math.floor(x), cj = Math.floor(z);
    for (let j = cj - 1; j <= cj + 1; j++) for (let i = ci - 1; i <= ci + 1; i++) for (const p of pg.get(pk(i, j)) || []) out.push(p);
    return out;
  };
  return (x, z, y, detail, Wp) => {
    const below = D.level - y;
    if (below > 0.003) return mix3(bed, deep, cl((below - 0.01) / 0.07));
    let c = mix3(soil, frost, cl(0.5 + 0.9 * nz.fbm2(x * 2.2 + 7, z * 2.2, { octaves: 4 })));
    const rid = 1 - Math.abs(nz.fbm2(x * 4.5 - 2, z * 4.5 + 5, { octaves: 3 }));
    c = mix3(c, vein, sm(0.86, 0.97, rid) * 0.55);
    c = mix3(c, dark, sm(0.15, -0.35, nz.fbm2(x * 7 + 1, z * 7 - 3, { octaves: 2 })) * 0.35);
    const sp = cl((nz.value2(x * 61 + 3, z * 61) - 0.55) * 4);
    c = mix3(c, vein, (sp * detail + 0.07 * (1 - detail)) * 0.5);
    c = mix3(c, wet, sm(0.012, 0.0, -below) * 0.7);
    let occ = 1;
    for (const p of blockPools) {
      const d2 = (x - p.x) ** 2 + (z - p.z) ** 2;
      const w = Math.exp(-d2 / (0.09 * p.k)) * 0.32;
      c = mix3(c, mix3(c, p.c, 0.85), w);
      occ -= 0.18 * Math.exp(-d2 / 0.006);
    }
    if (Wp > 0) for (const p of poolsNear(x, z)) {
      const d2 = (x - p.x) ** 2 + (z - p.z) ** 2;
      const w = Math.exp(-d2 / (0.09 * p.k)) * 0.32 * Wp;
      c = mix3(c, mix3(c, p.c, 0.85), w);
      occ -= 0.18 * Math.exp(-d2 / 0.006) * Wp;
    }
    const v = (1 + 0.04 * (detail * nz.value2(x * 13, z * 13))) * occ;
    return c.map((t) => t * v);
  };
}

/** Grass-carpet tint (the block's blade tint rule): frost pulled toward nearby crowns, a slow family drift. */
function makeGrassTint(shape, pal, poolsAll) {
  const nz = shape.noise, frost = E.color(pal.grass);
  const families = ['aqua', 'violet', 'rose', 'amber'].map((k) => E.color(pal[k]));
  return (x, z) => {
    let tint = frost.slice(), wsum = 0;
    for (const p of poolsAll(x, z)) {
      const w = Math.exp(-((x - p.x) ** 2 + (z - p.z) ** 2) / (0.16 * p.k));
      tint = mix3(tint, p.c, w * 0.7); wsum += w;
    }
    const fam = families[Math.floor(cl(0.5 + 0.7 * nz.fbm2(x * 0.9 - 6, z * 0.9 + 2, { octaves: 2 })) * 3.999)];
    return mix3(tint, fam, 0.3 * (1 - Math.min(1, wsum)));
  };
}

/** Grass density outside the block (1 at the old border, thinning outward; 0 far away). */
const grassDensity = (sd, dEye) => sm(2.6, 0.35, sd) * sm(13, 7, dEye);

function buildGround(shape, ext, pal, cam, lim, groundCol, grassTint, o) {
  const D = CRYSTAL_FOREST_DIMS, dx = D.slab.width / D.n;
  const xs = axisCoords(D.slab.width, D.n, o.terrainFine ?? 16, o.terrainRatio ?? 1.055, o.terrainExtent ?? 60), zs = xs;
  const NX = xs.length, NZ = zs.length;
  const keep = wedge(xs, zs, cam, lim, 12);
  const { eye } = camFrame(cam);
  const Hc = new Float32Array(NX * NZ).fill(NaN);
  const H = (i, j) => { const k = j * NX + i; let h = Hc[k]; if (h !== h) { h = ext.heightAt(xs[i], zs[j]); Hc[k] = h; } return h; };
  const heights = [];
  const m = gridMesh(xs, zs, keep, (i, j, v, P, N, U, C) => {
    const x = xs[i], z = zs[j], y = H(i, j), sd = ext.sdf(x, z);
    let nn;
    if (sd < 0.03) nn = shape.normal(x, z, dx * 0.7);   // the block's own normal
    else {
      const il = Math.max(0, i - 1), ir = Math.min(NX - 1, i + 1), jd = Math.max(0, j - 1), ju = Math.min(NZ - 1, j + 1);
      nn = V.norm([-(H(ir, j) - H(il, j)) / (xs[ir] - xs[il]), 1, -(H(i, ju) - H(i, jd)) / (zs[ju] - zs[jd])]);
    }
    const cell = Math.max(xs[Math.min(NX - 1, i + 1)] - x, zs[Math.min(NZ - 1, j + 1)] - z);
    let c;
    if (sd <= 0) c = groundCol(x, z, y);   // the block's own colour
    else {
      c = groundCol.ext(x, z, y, 1 - sm(0.025, 0.09, cell), sm(0, 0.4, sd));
      // where the modelled blades stop, the ground takes the grass carpet's colour (blades seen from afar)
      const dens = grassDensity(sd, Math.hypot(x - eye[0], z - eye[2]));
      const k = sm(0.0, 0.7, sd) * (0.55 + 0.4 * (1 - dens));
      if (k > 0) {
        const g = grassTint(x, z), v = 0.36 + 0.12 * shape.noise.fbm2(x * 3.1 + 5, z * 3.1 - 2, { octaves: 3 });
        c = mix3(c, [g[0] * v, g[1] * v, g[2] * (v + 0.06)], k);
      }
      // the twilight deepens away from the clearing (the block's dark sky mood behind the crystals)
      const dk = 1 - 0.6 * sm(0.8, 6, sd);
      c = [c[0] * dk, c[1] * dk, c[2] * (dk + 0.08 * (1 - dk))];
    }
    P[v * 3] = x; P[v * 3 + 1] = y; P[v * 3 + 2] = z;
    N.set(nn, v * 3); C.set(c, v * 3);
    U[v * 2] = (x + D.slab.width / 2) / D.slab.width; U[v * 2 + 1] = (z + D.slab.width / 2) / D.slab.width;
    heights[v] = y;
  }, {});
  return { mesh: m, grid: [NX, NZ] };
}

// ───────────────────────────── crystals outside ─────────────────────────────
function buildOuterCrystals(plan, ext, pal, seed) {
  const D = CRYSTAL_FOREST_DIMS, base = D.base;
  const rng = E.makeNoise(seed + 1101), rnd = () => rng.rand();
  const mb = new CI.MB();
  const tintOf = (key) => (key ? E.color(pal[key]) : E.color(pal.quartz));
  const H = ext.heightAt;
  const trees = plan.trees.map((cfg) => CI.buildTree(mb, cfg, base + H(cfg.x, cfg.z), tintOf(cfg.key), rnd));
  for (const [x, z, s, key] of plan.shrubs) {
    const y = base + H(x, z);
    CI.shardCluster(mb, [x, y, z], [0, 1, 0], 9 + Math.floor(rnd() * 6), 0.04 * s, 0.13 * s, 0.009 * s, 0.9, tintOf(key), rnd, 1);
    CI.leafCluster(mb, [x, y + 0.05 * s, z], [0, 1, 0], 6, 0.035 * s, tintOf(key), 0.8, rnd, 0.5);
  }
  const rocks = [];
  for (const [x, z, r, count, key] of plan.outcrops) {
    const y = base + H(x, z);
    rocks.push({ x, z, r, y });
    CI.shardCluster(mb, [x, y + r * 0.35, z], V.norm([(rnd() - 0.5) * 0.3, 1, (rnd() - 0.5) * 0.3]), count, r * 0.9, r * 2.6, r * 0.22, 0.75, tintOf(key), rnd, 3);
  }
  for (const F of plan.fallen) {   // the block's fallen-trunk rule
    const [ax, az] = F.a, [bx, bz] = F.b, r = F.r, tint = tintOf(F.key);
    const at = (u, lift = 0) => { const x = ax + (bx - ax) * u, z = az + (bz - az) * u; return [x, base + H(x, z) + r * 0.95 + lift, z]; };
    const piece = (u0, u1, n) => Array.from({ length: n }, (_, i) => at(u0 + (u1 - u0) * (i / (n - 1)), 0.004 * Math.sin(i * 1.7)));
    const p1 = piece(0.08, 0.52, 6), p2 = piece(0.6, 1.0, 5);
    CI.prism(mb, p1, p1.map((_, i) => r * (1 - 0.12 * i / 5)), { sides: 7, tint: tint.map((c) => c * 0.9), cls: 0, tip: -1.4, rnd, a0: 0.1, a1: 0.5 });
    CI.prism(mb, p2, p2.map((_, i) => r * 0.86 * (1 - 0.35 * i / 4)), { sides: 7, tint: tint.map((c) => c * 0.9), cls: 0, tip: 0.03, rnd, a0: 0.5, a1: 0.9 });
    const sy = base + H(ax - 0.06, az - 0.05);
    CI.prism(mb, [[ax - 0.06, sy - 0.04, az - 0.05], [ax - 0.06, sy + 0.05, az - 0.05], [ax - 0.055, sy + 0.1, az - 0.048]], [r * 1.25, r * 1.15, r * 1.05], { sides: 7, tint: tint.map((c) => c * 0.88), cls: 0, tip: -2, rnd, a0: 0, a1: 0.3 });
    for (const u of [0.3, 0.45, 0.8]) {
      const p = at(u, r * 0.5), d = V.norm([(rnd() - 0.5) * 0.8, 1, (rnd() - 0.5) * 0.8]);
      CI.prism(mb, [p, V.add(p, V.scale(d, 0.06)), V.add(p, V.scale(d, 0.11))], [r * 0.32, r * 0.25, r * 0.18], { sides: 5, tint, cls: 1, tip: 0.015, rnd, a0: 0.6, a1: 0.9 });
      CI.leafCluster(mb, V.add(p, V.scale(d, 0.12)), d, 5, 0.04, tint, 0.95, rnd);
    }
    for (let i = 0; i < 12; i++) {
      const u = 0.5 + (rnd() - 0.5) * 0.4, q = at(u), ox = (rnd() - 0.5) * 0.22, oz = (rnd() - 0.5) * 0.22;
      const p = [q[0] + ox, base + H(q[0] + ox, q[2] + oz) + 0.004, q[2] + oz];
      CI.leaf(mb, p, V.norm([rnd() - 0.5, 0.15, rnd() - 0.5]), 0.025 + 0.03 * rnd(), 0.008 + 0.005 * rnd(), tint, 0.4, rnd, 4);
    }
  }
  const keys = ['aqua', 'violet', 'rose', 'amber', 'sky', null];
  for (const [x, z] of plan.shards) {
    const p = [x, base + H(x, z) - 0.004, z];
    const d = V.norm([rnd() - 0.5, 0.25 + rnd() * 0.9, rnd() - 0.5]);
    const L = 0.025 + 0.04 * rnd(), r = 0.005 + 0.006 * rnd();
    CI.prism(mb, [p, V.add(p, V.scale(d, L))], [r, r * 0.9], { sides: 6, tint: tintOf(keys[Math.floor(rnd() * keys.length)]), cls: 3, tip: r * 2, rnd, a0: 0.3, a1: 0.7 });
  }
  return { mesh: mb.mesh(), trees, rocks };
}

/** Pale quartz rocks under the new outcrops (the block's displacement and paint; smooth, more subdivided). */
function buildOuterRocks(rocks, pal, seed) {
  const rn = E.makeNoise(seed + 157);
  const rockC = E.color(pal.rock), veinC = E.color(pal.vein), darkC = E.color(pal.dark);
  const meshes = rocks.map(({ x, z, r, y }, k) => {
    const i = k + 5;
    const m = E.icosphere({ radius: r, detail: 3, displace: (v) => 0.22 * rn.simplex3(v[0] * 2.2 + i * 3, v[1] * 2.2, v[2] * 2.2) + 0.08 * rn.simplex3(v[0] * 5, v[1] * 5 + i, v[2] * 5) });
    return E.paintMesh(E.transformMesh(m, E.mat4.trs([x, y + r * 0.15, z], [0.2 * i, i * 1.3, 0.1], [1.25, 0.7, 1.1])),
      (p) => mix3(mix3(rockC, darkC, 0.4 * cl(0.3 - (p[1] - y) / r)), veinC, 0.35 * cl((rn.value2(p[0] * 70, p[2] * 70 + p[1] * 40) - 0.4) * 3)));
  });
  return meshes.length ? E.mergeMeshes(meshes) : null;
}

// ───────────────────────────── grass outside (the block's blade rule) ─────────────────────────────
function buildOuterGrass(ext, cam, lim, pal, trees, rocks, fallen, grassTint, seed, o) {
  const D = CRYSTAL_FOREST_DIMS, base = D.base, hw = D.slab.width / 2, rr = D.slab.radius;
  const nz = E.makeNoise(seed + 1311), rng = E.makeNoise(seed + 1312), rnd = () => rng.rand();
  const { eye, fwd, right } = camFrame(cam);
  const P = [], N = [], U = [], C = [], I = [];
  const H = ext.heightAt;
  const tg = new Map(), tk = (i, j) => i + ',' + j;
  for (const t of trees) { const k = tk(Math.floor(t.x / 0.5), Math.floor(t.z / 0.5)); if (!tg.has(k)) tg.set(k, []); tg.get(k).push([t.x, t.z, t.cfg.sp === 'sapling' ? 0.02 : 0.05]); }
  for (const k of rocks) { const kk = tk(Math.floor(k.x / 0.5), Math.floor(k.z / 0.5)); if (!tg.has(kk)) tg.set(kk, []); tg.get(kk).push([k.x, k.z, k.r * 1.05]); }
  const blocked = (x, z) => {
    const ci = Math.floor(x / 0.5), cj = Math.floor(z / 0.5);
    for (let j = cj - 1; j <= cj + 1; j++) for (let i = ci - 1; i <= ci + 1; i++) for (const [tx, tz, r] of tg.get(tk(i, j)) || []) if (Math.hypot(x - tx, z - tz) < r) return true;
    for (const F of fallen) {
      const [ax, az] = F.a, [bx, bz] = F.b, ex = bx - ax, ez = bz - az;
      const u = cl(((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez));
      if (Math.hypot(x - ax - ex * u, z - az - ez * u) < F.r * 1.3) return true;
    }
    return false;
  };
  const blade = (x, z, L, w, lean, tint, ph) => {
    const y = base + H(x, z) - 0.004;
    const s = P.length / 3, a0 = rnd() * 6.283;
    const mid = [x + lean[0] * L * 0.18, y + L * 0.5, z + lean[1] * L * 0.18];
    const tip = [x + lean[0] * L * 0.55, y + L, z + lean[1] * L * 0.55];
    const ring = (c, r, hh) => {
      for (let k = 0; k < 3; k++) {
        const a = a0 + (k / 3) * 6.283;
        P.push(c[0] + Math.cos(a) * r, c[1], c[2] + Math.sin(a) * r); N.push(Math.cos(a), 0, Math.sin(a)); U.push(Math.floor(L * 1000) + ph, hh);
        C.push(tint[0], tint[1], tint[2]);
      }
    };
    ring([x, y, z], w, 0); ring(mid, w * 0.72, 0.5);
    P.push(...tip); N.push(0, 1, 0); U.push(Math.floor(L * 1000) + ph, 1); C.push(...tint.map((c) => Math.min(1, c * 1.15)));
    for (let k = 0; k < 3; k++) {
      const k1 = (k + 1) % 3;
      I.push(s + k, s + k1, s + 3 + k1, s + k, s + 3 + k1, s + 3 + k);
      I.push(s + 3 + k, s + 3 + k1, s + 6);
    }
  };
  // the block: 7600 accepted clumps on ~5.3 unit²  → ≈ 1430 per unit² where the meadow is full
  const S = o.grassReach ?? 2.8, maxClumps = o.grassClumps ?? 14000;
  const N0 = Math.round(2150 * (o.grass ?? 1) * (2 * (hw + S)) ** 2);
  let clumps = 0;
  for (let k = 0; k < N0 && clumps < maxClumps; k++) {
    const x = (rnd() * 2 - 1) * (hw + S), z = (rnd() * 2 - 1) * (hw + S);
    const sd = rrSdf(x, z, hw, hw, rr);
    if (sd < 0.004) continue;
    const dx = x - eye[0], dz = z - eye[2], dE = Math.hypot(dx, dz);
    const ang = Math.atan2(dx * right[0] + dz * right[1], dx * fwd[0] + dz * fwd[1]);
    if (Math.abs(ang) > lim && dE > 1.4) continue;
    const dens = grassDensity(sd, dE);
    if (dens <= 0) continue;
    const field = 0.5 + 0.5 * nz.fbm2(x * 1.7 + 11, z * 1.7 - 4, { octaves: 3 });
    if (rnd() > (0.35 + 0.65 * field) * dens) continue;
    if (blocked(x, z)) continue;
    clumps++;
    const dk = 1 - 0.35 * sm(0.8, 3, sd);
    const tint = grassTint(x, z).map((v) => v * dk);
    const grow = 1 + 1.3 * (1 - dens);                          // fewer but bigger blades further out
    const nb = 3 + Math.floor(rnd() * 4);
    const hk = (0.55 + 0.75 * field);
    for (let b = 0; b < nb; b++) {
      const a = rnd() * 6.283, d = Math.sqrt(rnd()) * 0.016 * grow;
      const bx = x + Math.cos(a) * d, bz = z + Math.sin(a) * d;
      const L = (0.028 + 0.06 * rnd()) * hk * grow;
      const tv = 0.78 + 0.4 * rnd();
      blade(bx, bz, L, (0.0035 + 0.003 * rnd()) * grow, [Math.cos(a) * (0.3 + 0.5 * rnd()), Math.sin(a) * (0.3 + 0.5 * rnd())], tint.map((c) => c * tv), rnd());
    }
  }
  const m = CI.rawMesh(P, N, U, C, I);
  CI.orient(m.positions, m.indices, (a, b, c) => {
    const n = m.normals;
    return [n[a * 3] + n[b * 3] + n[c * 3], n[a * 3 + 1] + n[b * 3 + 1] + n[c * 3 + 1], n[a * 3 + 2] + n[b * 3 + 2] + n[c * 3 + 2]];
  });
  m.clumps = clumps;
  return m;
}

// ───────────────────────────── createCrystalForestExtended ─────────────────────────────
/**
 * opts: seed (5), palette, camera (partial crystalForestExtendedCamera() args or full OrbitCamera options: grids and
 *       scattering are culled to its view wedge), environment (true), outline (false), autoUpdate (true), sound (false),
 *       grass (outer grass density, 1), maxTrees (190), motes (outer motes, 520), wedgeMargin (0.34 rad), plus the
 *       block's own options (glow, pulse, wind, sparkle, chime, light, haze, butterflies).
 * Returns { update, onPointer, dispose, ready, stats, camera, viewport, forest, ext, setOutline }.
 */
export function createCrystalForestExtended(engine, scene, opts = {}) {
  const t0 = performance.now();
  const seed = opts.seed ?? 5;
  const D = CRYSTAL_FOREST_DIMS, base = D.base;
  const camOpt = opts.camera && opts.camera.target ? { ...CRYSTAL_FOREST_EXT_CAMERA, ...opts.camera } : crystalForestExtendedCamera(opts.camera || {});
  const lim = (camOpt.fov * Math.PI) / 360 + (opts.wedgeMargin ?? 0.34);
  const shape = CI.makeShape(seed);
  const bp = { ...CRYSTAL_FOREST_PALETTE, ...(opts.palette || {}) };   // the palette as the block uses it

  const plan = planOuter(camOpt, lim, seed, opts);
  const ext = makeExtendedShape(shape, plan.trees, seed);
  const tPlan = performance.now();
  const outerPools = plan.trees.filter((t) => t.sp !== 'sapling').map((t) => ({ x: t.x, z: t.z, c: E.color(bp[t.key]), k: Math.min(1.6, t.h) }));
  const groundColExt = makeGroundColor(shape, bp, outerPools);
  const blockPools = CRYSTAL_FOREST_TREES.filter((t) => t.sp !== 'sapling').map((t) => ({ x: t.x, z: t.z, c: E.color(bp[t.key]), k: t.h }));
  const pg = new Map(), pk = (i, j) => i + ',' + j;
  for (const p of outerPools) { const k = pk(Math.floor(p.x), Math.floor(p.z)); if (!pg.has(k)) pg.set(k, []); pg.get(k).push(p); }
  const poolsAll = (x, z) => {
    const out = blockPools.slice(), ci = Math.floor(x), cj = Math.floor(z);
    for (let j = cj - 1; j <= cj + 1; j++) for (let i = ci - 1; i <= ci + 1; i++) for (const p of pg.get(pk(i, j)) || []) out.push(p);
    return out;
  };
  const grassTint = makeGrassTint(shape, bp, poolsAll);
  // inside the footprint (detail 1, no outer pools) this is the block's groundCol, operation for operation
  const groundCol = (x, z, y) => groundColExt(x, z, y, 1, 0);
  groundCol.ext = groundColExt;
  const ground = buildGround(shape, ext, bp, camOpt, lim, groundCol, grassTint, opts);
  const tGround = performance.now();
  const outer = buildOuterCrystals(plan, ext, bp, seed);
  const tCr = performance.now();
  const rockMesh = buildOuterRocks(outer.rocks, bp, seed);
  const grass = buildOuterGrass(ext, camOpt, lim, bp, outer.trees, outer.rocks, plan.fallen, grassTint, seed, opts);
  const tGrass = performance.now();

  // the block itself, in extended mode, drawing the new ground / crystals / grass with its own pipelines
  const forest = createCrystalForest(engine, scene, {
    ...opts, extended: true, seed, palette: opts.palette, environment: false, floor: false,
    ground: ground.mesh, extraCrystal: outer.mesh, extraGrass: grass, extraMotes: opts.motes ?? 520, moteArea: opts.moteArea ?? 4.2,
  });
  const tBlock = performance.now();
  if (opts.environment !== false) scene.setEnvironment({ ...CRYSTAL_FOREST_EXT_ENV, ...(opts.env || {}) });
  const prevFit = scene.shadow.fit;
  scene.shadow.fit = opts.shadowFit || { center: [0, 0.7, 0], radius: 3.2 };   // the big ground would otherwise spread the shadow map
  const items = [];
  if (rockMesh) items.push(scene.add(rockMesh, { color: '#FFFFFF', roughness: 0.45, clearcoat: 0.35, clearcoatRoughness: 0.2 }));

  // dashed outline of the original footprint, lying on the ground
  // (lifted over the crystal grass, which would hide a ribbon lying on the soil)
  const outline = createOutline(engine, scene, outlineRibbon(D.slab.width / 2, D.slab.radius, (x, z) => base + ext.heightAt(x, z) + 0.05, 0.013), !!opts.outline, 'crystal-forest-ext-outline');

  // pointer: the block's own chime picking first; outside, the new crowns / trunks and the ground
  const crowns = outer.trees.filter((t) => t.cfg.sp !== 'sapling' && t.leaves.length).map((t) => {
    const c = t.leaves.reduce((a, p) => V.add(a, p), [0, 0, 0]).map((v) => v / t.leaves.length);
    const r = Math.max(0.12, Math.sqrt(t.leaves.reduce((a, p) => a + V.dot(V.sub(p, c), V.sub(p, c)), 0) / t.leaves.length) * 1.3);
    return { t, c, r };
  });
  const rayOf = (e, vp) => {
    let r;
    const cr0 = engine.canvas.getBoundingClientRect();
    if (vp.element) r = vp.element.getBoundingClientRect();
    else { const q = typeof vp.rect === 'function' ? vp.rect() : vp.rect || { x: 0, y: 0, w: cr0.width, h: cr0.height }; r = { left: cr0.left + q.x, top: cr0.top + q.y, width: q.w, height: q.h }; }
    if (!r.width || !r.height) return null;
    const x = ((e.clientX - r.left) / r.width) * 2 - 1, y = 1 - ((e.clientY - r.top) / r.height) * 2;
    const aspect = vp.px && vp.px.h ? vp.px.w / vp.px.h : r.width / r.height;
    const m = vp.camera.matrices(aspect).invViewProj;
    const a = E.mat4.transformPoint(m, [x, y, 0]), b = E.mat4.transformPoint(m, [x, y, 1]);
    return { o: a, d: V.norm(V.sub(b, a)) };
  };
  const pickOuter = (o, d) => {
    let best = Infinity, hit = null, tint = null;
    for (const k of crowns) {
      const oc = V.sub(o, k.c), b = V.dot(oc, d), c = V.dot(oc, oc) - k.r * k.r * 0.7, disc = b * b - c;
      if (disc > 0) { const s = -b - Math.sqrt(disc); if (s > 0 && s < best) { best = s; hit = V.add(o, V.scale(d, s)); tint = bp[k.t.cfg.key]; } }
    }
    for (let s = 0.05, n = 0; s < Math.min(best, 40) && n < 4000; s += 0.006 + s * 0.004, n++) {
      const p = V.add(o, V.scale(d, s));
      if (p[1] <= base + ext.heightAt(p[0], p[2])) { if (s < best) { best = s; hit = p; tint = null; } break; }
    }
    return hit ? { p: hit, tint, s: best } : null;
  };
  const onPointer = (e, vp) => {
    if (!vp || !e) return false;
    if (forest.onPointer(e, vp)) return true;
    if (e.type !== 'pointerdown' && e.type !== 'click') return false;
    const ray = rayOf(e, vp); if (!ray) return false;
    const h = pickOuter(ray.o, ray.d); if (!h) return false;
    forest.chime(h.p, h.tint);
    vp.invalidate?.();
    return true;
  };

  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    outline.dispose();
    for (const it of items) scene.remove(it);
    scene.shadow.fit = prevFit;
    forest.dispose();
    scene.changed();
  };

  const vc = (m) => (m ? m.positions.length / 3 : 0);
  const tEnd = performance.now();
  const fs = forest.stats;
  const stats = {
    buildMs: Math.round(tEnd - t0),
    phases: { plan: Math.round(tPlan - t0), ground: Math.round(tGround - tPlan), crystals: Math.round(tCr - tGround), grass: Math.round(tGrass - tCr), block: Math.round(tBlock - tGrass) },
    vertices: vc(ground.mesh) + vc(outer.mesh) + vc(grass) + vc(rockMesh) + fs.crystalVerts + fs.grassVerts + fs.groundVerts * 0,
    ground: vc(ground.mesh), groundGrid: ground.grid, outerCrystal: vc(outer.mesh), outerGrass: vc(grass), grassClumps: grass.clumps, rocks: vc(rockMesh),
    blockCrystal: fs.crystalVerts, blockGrass: fs.grassVerts,
    trees: plan.trees.length, shrubs: plan.shrubs.length, outcrops: plan.outcrops.length, shards: plan.shards.length, fallen: plan.fallen.length,
    lights: scene.lights.length,
  };
  return {
    update: forest.update, onPointer, dispose, ready: Promise.all([forest.ready, outline.ready]).then((r) => r.every(Boolean)), stats,
    camera: { ...camOpt }, viewport: CRYSTAL_FOREST_EXT_VIEWPORT, forest, ext, plan, setOutline: (on) => outline.set(on),
  };
}

export const _crystalForestExtInternal = { planOuter, makeExtendedShape, makeGroundColor, makeGrassTint, buildGround, buildOuterCrystals, buildOuterRocks, buildOuterGrass };
