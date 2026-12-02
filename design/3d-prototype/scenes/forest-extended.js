// Civilight 3D prototype — "우거진 숲" EXTENDED: the forest BLOCK (scenes/forest.js) kept exactly as the centre of an
// old-growth forest that continues outward (full-bleed square background, no block).
//
// What is the same as the block (built by createForest itself, extended mode):
//   seed, floor height function and colour rule, every tree, rock, log, fern, flower, moss card and litter leaf of the
//   block (same random stream), materials, the foliage pipeline (wind sway, translucency, shadows), particles and god
//   rays, the tap gust; light and haze (FOREST_ENV).
// What is switched off: the cut sides / bottom cap, the floor.
// What is added around it, by the block's OWN generators (api from createForest's `extend` hook, its own random
// stream, run after the block's content is built, so the block is unchanged):
//   • one terrain grid aligned with the block's grid (the same vertices inside), cells growing outward; the floor
//     function continues (the worn path goes on toward the viewer), with low rolling relief and a slope rising behind
//     that ramps in from zero at the old border;
//   • spruces (back and left), beeches (right), oaks, maples, birches at the light edges, young trees, snags — at the
//     block's density (~2.5 big trees / unit²), thinned with distance; leaf clumps / needle cards / moss tufts and
//     branching depth reduced on far trees (fewer, larger cards, so the crown keeps its mass);
//   • mossy boulders, fallen logs, stumps, shrubs, ferns, seedlings, moss carpets and leaf litter near the old border,
//     where they are big on screen, thinning outward (the floor colour carries the litter and moss further away).
//
//   import { createForestExtended } from './scenes/forest-extended.js';
//   const x = createForestExtended(engine, scene, {});
//   const cam = new E.OrbitCamera({ ...x.camera, mode: 'tilt', tiltDeg: 1.5 });
//   const vp = engine.addViewport({ element, scene, camera: cam, ...x.viewport });
//   x.onPointer(e, vp)   // the block's gust (returns false: the drag still tilts)
//   x.setOutline(true); x.dispose();

import * as E from '../engine.js';
import { createForest, FOREST_DIMS, FOREST_ENV, forestTerrainColor, _forestInternal as FI } from './forest.js';
import { _riverExtInternal as K, footprintOutline } from './river-extended.js';

const V = E.vec3;
const cl = (x) => Math.max(0, Math.min(1, x));
const sm = (a, b, x) => { const t = cl((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const YAW = 0.62;

// ───────────────────────────── camera ─────────────────────────────
/** The block's yaw, low and close, looking slightly down (the canopy closes the top of the frame). */
export function forestExtendedCamera({ fov = 52, yaw = YAW, horizon = 0.8, block = 0.1, distance = 2.5, side = 0.0, lift = 0.32 } = {}) {
  const t = Math.tan((fov * Math.PI) / 360);
  const pitch = Math.atan(horizon * t), dep = pitch + Math.atan(-block * t);
  const C = [side * Math.cos(yaw), FOREST_DIMS.base + FOREST_DIMS.ground + lift, -side * Math.sin(yaw)];
  const eye = [C[0] + distance * Math.cos(dep) * Math.sin(yaw), C[1] + distance * Math.sin(dep), C[2] + distance * Math.cos(dep) * Math.cos(yaw)];
  const target = [eye[0] - distance * Math.cos(pitch) * Math.sin(yaw), eye[1] - distance * Math.sin(pitch), eye[2] - distance * Math.cos(pitch) * Math.cos(yaw)];
  return { target, yaw, pitch, distance, fov, near: 0.04, far: 200, minPitch: -0.2, maxPitch: 1.4, minDistance: 1.2, maxDistance: 10 };
}
export const FOREST_EXT_CAMERA = forestExtendedCamera();
export const FOREST_EXT_VIEWPORT = { radius: 0 };

// ───────────────────────────── extended floor (pure) ─────────────────────────────
/**
 * The block's floor (makeShape(seed)) continued: inside the footprint heightAt === shape.height; outside, the same
 * heightF with the path field taken over the path continued toward the viewer, plus relief that ramps in from zero.
 */
export function makeExtendedFloor(shape, seed = 4) {
  const { slab } = FOREST_DIMS;
  const hw = slab.width / 2, r = slab.radius;
  const n2 = E.makeNoise(seed + 431);
  const sdf = (x, z) => FI.rrSdf(x, z, hw, hw, r);
  const pathW = (s) => 0.045 * (1 + 0.25 * Math.sin(s * 9.1 + 0.4));   // the block's path width rule
  const blk = shape.path;
  // the path continues from its outer end (0.42, 1.5) toward the viewer, keeping the end tangent
  const P0 = FI.PATH[0], P1 = FI.PATH[1];
  const ctrl = [P1, P0, [2 * P0[0] - P1[0], 2 * P0[1] - P1[1]], [0.62, 2.55], [0.95, 3.1], [1.15, 3.8], [1.05, 4.6], [1.3, 5.6], [1.8, 7], [2.2, 9]];
  const extPts = K.crSegs(ctrl, 24).slice(1).reverse();   // far → near (without P0)
  const pts = [...extPts, ...blk.pts];
  const acc = new Float64Array(pts.length);
  const i0 = extPts.length;
  for (let i = i0 + 1; i < pts.length; i++) acc[i] = acc[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  for (let i = i0 - 1; i >= 0; i--) acc[i] = acc[i + 1] - Math.hypot(pts[i][0] - pts[i + 1][0], pts[i][1] - pts[i + 1][1]);
  const pf = new K.PolyField(pts, acc, pathW, 0.6, 0.25);
  const { CLEARING } = FI;
  const fieldAt = (x, z) => {
    if (sdf(x, z) <= 0) return shape.field(x, z);
    const f = pf.query(x, z);
    return { f, u: f.d / pathW(f.s), dc: Math.hypot(x - CLEARING.x, z - CLEARING.z) / CLEARING.r };
  };
  // relief outside: low swells and hollows at the block's scale, a slope rising behind (back-left), roots of a ridge
  const relief = (x, z) => {
    const b = -(x * Math.sin(YAW) + z * Math.cos(YAW));   // distance "into" the view from the centre
    const roll = 0.05 * n2.fbm2(x * 0.7 + 3.3, z * 0.7 - 1.2, { octaves: 3 }) + 0.015 * n2.fbm2(x * 3.1, z * 3.1, { octaves: 2 });
    const back = 0.8 * sm(1.4, 6.0, b) * (0.8 + 0.4 * n2.fbm2(x * 0.25 - 4, z * 0.25 + 2, { octaves: 3 })) + 1.6 * sm(4.5, 11, b);
    return roll + back;
  };
  const heightAt = (x, z) => {
    const sd = sdf(x, z);
    if (sd <= 0) return shape.height(x, z);
    const fd = fieldAt(x, z);
    const pathFlat = 1 - 0.7 * (1 - sm(0.8, 2.5, fd.u));   // the path keeps to the floor of the swells
    return shape.heightF(x, z, fd) + sm(0, 1.3, sd) * relief(x, z) * pathFlat;
  };
  return { heightAt, fieldAt, sdf, hw, r, pathPts: pts, pathAcc: acc, pathW, pf };
}

// ───────────────────────────── terrain grid ─────────────────────────────
function buildTerrain(shape, ext, needleZone, cam, lim, o) {
  const { slab, n } = FOREST_DIMS;
  const xs = K.axisCoords(n, slab.width, o.terrainFine ?? 112, o.terrainRatio ?? 1.04, o.terrainExtent ?? 26), zs = xs;
  const NX = xs.length, NZ = zs.length, NN = NX * NZ;
  const keep = K.wedge(xs, zs, cam, lim, 10);
  const kq = new Uint8Array((NX - 1) * (NZ - 1)), need = new Uint8Array(NN), used = new Int32Array(NN).fill(-1);
  let nq = 0;
  for (let j = 0; j < NZ - 1; j++) for (let i = 0; i < NX - 1; i++) if (keep(i, j)) {
    kq[j * (NX - 1) + i] = 1; nq++;
    const a = j * NX + i;
    used[a] = used[a + 1] = used[a + NX] = used[a + NX + 1] = 0;
  }
  for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) if (used[j * NX + i] === 0)
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const ii = i + a, jj = j + b; if (ii >= 0 && jj >= 0 && ii < NX && jj < NZ) need[jj * NX + ii] = 1; }
  const Hn = new Float32Array(NN);
  for (let k = 0; k < NN; k++) if (need[k]) Hn[k] = ext.heightAt(xs[k % NX], zs[(k / NX) | 0]);
  let nv = 0;
  for (let k = 0; k < NN; k++) if (used[k] === 0) used[k] = nv++;
  const P = new Float32Array(nv * 3), Nn = new Float32Array(nv * 3), U = new Float32Array(nv * 2), C = new Float32Array(nv * 3);
  const color = forestTerrainColor(shape), sh = shape;
  const P0 = FI.PAL, lc = (h) => E.color(h);
  const mossAvg = mix3(lc(P0.moss), lc(P0.moss2), 0.45).map((q) => q * 0.85), litAvg = mix3(lc('#6A4A2A'), lc('#5A4026'), 0.5), needleAvg = lc('#6A4630');
  for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) {
    const k = j * NX + i, v = used[k]; if (v < 0) continue;
    const x = xs[i], z = zs[j], y = Hn[k];
    const il = Math.max(0, i - 1), ir = Math.min(NX - 1, i + 1), jd = Math.max(0, j - 1), ju = Math.min(NZ - 1, j + 1);
    const hx = (Hn[j * NX + ir] - Hn[j * NX + il]) / (xs[ir] - xs[il]), hz = (Hn[ju * NX + i] - Hn[jd * NX + i]) / (zs[ju] - zs[jd]);
    const nrm = V.norm([-hx, 1, -hz]);
    const fd = ext.fieldAt(x, z);
    let c = color(x, z, fd, needleZone(x, z));
    const sd = ext.sdf(x, z);
    if (sd > 0) {
      // where the floor cards thin out, the floor colour takes over their average: moss carpets in the block's own
      // patches (same noise), leaf litter / needle duff elsewhere; the path stays bare
      const patch = sh.noise.fbm2(x * 2.4 - 4, z * 2.4 + 1, { octaves: 3 });
      const cov = sm(0.0, 0.7, sd) * sm(0.8, 1.6, fd.u) * 0.75;
      const v = 0.85 + 0.3 * sh.noise.value2(x * 9 + 1, z * 9 - 3);
      const cc = mix3(mix3(litAvg, needleAvg, needleZone(x, z)), mossAvg, sm(0.05, 0.35, patch)).map((q) => q * v);
      c = mix3(c, cc, cov);
      // the canopy's shade, baked where the key-light shadow map no longer reaches
      // further out the floor under the closed canopy reads as moss and needle duff more than bright litter
      c = mix3(c, mix3(mossAvg, needleAvg, 0.5), 0.35 * sm(1.5, 5, sd));
      c = c.map((q) => q * (1 - 0.42 * sm(1.0, 4.5, sd)));
    }
    P[v * 3] = x; P[v * 3 + 1] = y; P[v * 3 + 2] = z;
    Nn.set(nrm, v * 3); C.set(c, v * 3);
  }
  const I = new Uint32Array(nq * 6);
  let t = 0;
  for (let j = 0; j < NZ - 1; j++) for (let i = 0; i < NX - 1; i++) if (kq[j * (NX - 1) + i]) {
    const a = used[j * NX + i], b = used[j * NX + i + 1], c = used[(j + 1) * NX + i + 1], d = used[(j + 1) * NX + i];
    I[t++] = a; I[t++] = c; I[t++] = b; I[t++] = a; I[t++] = d; I[t++] = c;
  }
  return { mesh: FI.rawMesh(P, Nn, U, C, I), grid: [NX, NZ] };
}

// ───────────────────────────── the forest, continued ─────────────────────────────
/**
 * Runs inside createForest's extend hook. Trees are placed by dart throwing over the visible ground (camera wedge) at the
 * block's density with the block's species zoning; each tree gets a level of detail from its distance to the eye.
 */
function growOutside(api, ext, cam, lim, seed, o) {
  const R = api.rng(seed + 901);
  api.setRandom(R);
  api.setHeight((x, z) => ext.heightAt(x, z));
  const { eye, fwd, right } = K.camFrame(cam);
  const SP = api.SP;
  const nn = E.makeNoise(seed + 77);
  const reach = o.reach ?? 13;
  const inView = (x, z, pad = 0) => {
    const dx = x - eye[0], dz = z - eye[2], d = Math.hypot(dx, dz);
    const a = Math.atan2(dx * right[0] + dz * right[1], dx * fwd[0] + dz * fwd[1]);
    return { d, ok: d < reach && (Math.abs(a) < lim + pad || d < 1.6) };
  };
  const outside = (x, z, m) => ext.sdf(x, z) > m;
  const onPath = (x, z) => { const fd = ext.fieldAt(x, z); return fd.u < 1.4; };
  // LOD by distance from the eye: 1 = the block's detail
  const lodK = (d) => (d < 3 ? 0.4 : d < 4.5 ? 0.25 : d < 6.5 ? 0.15 : 0.1);
  const count = () => api.bark.count + api.Fs.count + api.F.count + api.rocks.count;
  const stat = { trees: 0, conifers: 0, broadleaf: 0, ferns: 0, rocks: 0, logs: 0, shrubs: 0, cards: 0 };

  // ── trees: candidates sorted near → far, a vertex budget caps the far end ──
  const cand = [];
  const N = Math.round((o.treeCandidates ?? 9) * (2 * reach) ** 2);
  for (let k = 0; k < N; k++) {
    const x = eye[0] + (R() * 2 - 1) * reach, z = eye[2] + (R() * 2 - 1) * reach;
    if (!outside(x, z, 0.1)) continue;
    // in the view (plus a crown's width), and nothing tall between the camera and the block (the block's trees stay the
    // subject); trees beside / behind the camera are never seen
    const dx = x - eye[0], dz = z - eye[2], a = Math.atan2(dx * right[0] + dz * right[1], dx * fwd[0] + dz * fwd[1]);
    const v = { d: Math.hypot(dx, dz) }, half = (cam.fov * Math.PI) / 360;
    if (v.d > reach || v.d < 1.2) continue;
    if (Math.abs(a) > half + Math.atan2(0.4, v.d)) continue;
    if (v.d < 2.9 && Math.abs(a) < half + 0.05) continue;
    cand.push({ x, z, d: v.d, r: R() });
  }
  cand.sort((a, b) => a.d - b.d);
  const budget = o.treeVertexBudget ?? 280000;
  const start = count();
  for (const q of cand) {
    if (count() - start > budget) break;
    const { x, z, d } = q;
    if (onPath(x, z)) continue;
    // species zoning as in the block: conifers to the back and left, beeches right, birches at the light edges
    const zc = -(x + z) * 0.45 + 0.35 * nn.fbm2(x * 0.5, z * 0.5, { octaves: 2 }) - x * 0.25;
    const pathD = ext.fieldAt(x, z).u;
    const light = sm(6, 2.5, pathD);   // near the path, light gaps: birches and young trees
    const k = lodK(d), far = 1 - k;
    let kind;
    const r = q.r;
    if (r < 0.04) kind = 'snag';
    else if (r < 0.04 + 0.2 * light) kind = 'birch';
    else if (zc > 0.15) kind = r < 0.8 ? 'spruce' : 'young';
    else if (zc < -0.35) kind = r < 0.7 ? 'beech' : r < 0.85 ? 'maple' : 'young';
    else kind = r < 0.38 ? 'spruce' : r < 0.6 ? 'beech' : r < 0.72 ? 'maple' : r < 0.78 ? 'oak' : 'young';
    const rad = kind === 'young' ? 0.12 : kind === 'birch' ? 0.2 : kind === 'oak' ? 0.42 : 0.3;
    if (!api.free(x, z, rad)) continue;
    // density: the block holds ~13 big trees and ~12 young ones in its 5.3 unit²
    if (kind === 'spruce') {
      const Ht = R.r(1.0, 1.5), Rc = R.r(0.24, 0.31);
      api.spruce(x, z, Ht, Rc, Ht * 0.028, k >= 0.4 ? { cones: 4, cards: 1, cardK: 1.7, stepK: 1.2, branchK: 0.85 }
        : k >= 0.25 ? { cones: 1, cards: 1, cardK: 2.0, stepK: 1.6, branchK: 0.7 }
          : { cones: 0, cards: 1, cardK: 3.0, stepK: k >= 0.15 ? 1.9 : 2.2, branchK: 0.6, twigs: false });
      stat.conifers++;
    } else if (kind === 'snag') {
      api.snag(x, z, R.r(0.6, 0.85), R.r(0.026, 0.036));
    } else if (kind === 'young') {
      const h = R.r(0.22, 0.38);
      if (zc > 0.15 && R() < 0.6) api.spruce(x, z, h, h * 0.32, 0.008 + h * 0.02, { clear: 0.05, cones: 0, cards: 1, cardK: 1.6, stepK: 1.3, branchK: 0.7 });
      else api.broadleaf(x, z, h, h * 0.45, 0.01 + h * 0.02, SP.young, { sway: 0.01, mossK: k * 0.5, leaf: { n: Math.max(6, Math.round(SP.young.leaf.n * k)), size: SP.young.leaf.size / Math.sqrt(k) } });
    } else {
      const sp = SP[kind];
      const dims = { beech: [0.8, 0.98, 0.3, 0.38, 0.036, 0.046], maple: [0.6, 0.75, 0.26, 0.3, 0.03, 0.036], oak: [0.42, 0.5, 0.42, 0.5, 0.06, 0.075], birch: [0.5, 0.72, 0.16, 0.2, 0.018, 0.022] }[kind];
      const Ht = R.r(dims[0], dims[1]), cr = R.r(dims[2], dims[3]), rb = R.r(dims[4], dims[5]);
      const leaf = { ...sp.leaf, n: Math.max(6, Math.round(sp.leaf.n * k)), size: sp.leaf.size / Math.sqrt(k) * 0.92 };
      const depth = k <= 0.15 ? 2 : k < 0.4 ? 3 : sp.depth > 4 ? 4 : undefined;
      if (depth !== undefined && depth < sp.depth) leaf.size *= 1 + 0.35 * (sp.depth - depth);
      api.broadleaf(x, z, Ht, cr, rb, sp, { depth, leaf, mossK: k * 0.6, limbK: kind === 'oak' ? 1.35 : undefined,
        lean: kind === 'birch' ? [R.s() * 0.1, 1, R.s() * 0.1] : undefined });
      stat.broadleaf++;
    }
    stat.trees++;
    if (o._log) o._log.push([kind, +d.toFixed(2), +x.toFixed(2), +z.toFixed(2), count()]);
    void far;
  }
  // roots of the near big trees (the block's rule)
  for (const tr of api.trunks) if (!tr.done && ext.sdf(tr.x, tr.z) > 0 && inView(tr.x, tr.z).d < 4.5) { tr.done = true; api.rootsOf(tr, () => true); }

  // ── rocks, logs, stumps, shrubs ──
  const b1 = count();
  K.scatter(cam, lim, seed + 911, Math.min(reach, 8), 1.2, (x, z, d) => {
    if (count() - b1 > (o.propBudget ?? 40000)) return;
    if (!outside(x, z, 0.12) || onPath(x, z) || d < 1.3) return;
    const rocky = sm(0.1, 0.5, nn.fbm2(x * 0.6 + 5, z * 0.6 - 3, { octaves: 2 }));
    const rr = R();
    if (rr < 0.28 * rocky) {
      const r0 = R.r(0.03, 0.1) * (1 + 0.3 * rocky);
      if (!api.free(x, z, r0)) return;
      api.addRock(x, z, r0 * R.r(1, 1.4), r0 * R.r(0.55, 0.85), r0, R() * 6, 0.3);
      stat.rocks++;
    } else if (rr < 0.34) {
      const a = R() * 6.28, L = R.r(0.35, 0.7), r0 = R.r(0.02, 0.034);
      const x2 = x + Math.cos(a) * L, z2 = z + Math.sin(a) * L;
      if (!outside(x2, z2, 0.05) || !api.free(x, z, 0.06) || !api.free(x2, z2, 0.06) || onPath(x2, z2)) return;
      api.log([x, 0, z], [x2, 0, z2], r0, R() < 0.5);
      api.occ.push([(x + x2) / 2, (z + z2) / 2, L * 0.4]);
      stat.logs++;
    } else if (rr < 0.37 && d < 5) {
      if (!api.free(x, z, 0.06)) return;
      api.stump(x, z, R.r(0.03, 0.05), R.r(0.05, 0.1), R() < 0.4);
    } else if (rr < 0.5 && d < 4.5) {
      if (!api.free(x, z, 0.06)) return;
      api.shrub(x, z, R.r(0.1, 0.18), R() < 0.35);
      stat.shrubs++;
    }
  });

  // ── ferns (the block: ~240 in its shade, ≈ 50 / unit²), thinned with distance; LOD fronds ──
  const b2 = count();
  K.scatter(cam, lim, seed + 917, Math.min(reach, 6), 50, (x, z, d) => {
    if (count() - b2 > (o.fernBudget ?? 40000)) return;
    if (!outside(x, z, 0.03) || onPath(x, z) || d < 1.4) return;
    const keep = (d < 2.2 ? 0.5 : d < 3.5 ? 0.16 : 0.05) * (0.5 + 0.5 * sm(-0.3, 0.3, nn.fbm2(x * 1.3 - 2, z * 1.3 + 7, { octaves: 2 })));
    if (R() > keep || !api.free(x, z, 0.02)) return;
    const k = d < 2.0 ? 1 : d < 3.5 ? 0.6 : 0.4;
    api.fern(x, z, R.r(0.07, 0.13) * (1 + 0.25 * (1 - k)), { nFK: k < 1 ? 0.75 : 1, steps: k < 1 ? 6 : 9, perSeg: k < 0.6 ? 1 : 2, k: k < 0.6 ? 1.5 : 1 });
    stat.ferns++;
  });

  // ── floor cards near the old border: moss carpets, litter, seedlings (the block's density, falling off) ──
  const b3 = count();
  K.scatter(cam, lim, seed + 923, 4.2, 900, (x, z, d) => {
    if (count() - b3 > (o.cardBudget ?? 56000)) return;
    if (!outside(x, z, 0.0) || d < 0.9) return;
    const near = sm(4.2, 1.2, d) * sm(1.0, 0.0, ext.sdf(x, z));   // the block's density right at the border, thinning out
    if (R() > near * 0.85) return;
    const fd = ext.fieldAt(x, z);
    if (fd.u < 0.7 && R() < 0.7) return;
    const patch = nn.fbm2(x * 2.4 - 4, z * 2.4 + 1, { octaves: 3 });
    const k = 1 + 0.6 * (1 - near);
    const rr = R();
    if (rr < 0.5) { if (patch > 0.08 + 0.25 * R()) { api.mossAt(x, z, k); stat.cards++; } }
    else if (rr < 0.97) { api.litterAt(x, z, ext.needleZone ? ext.needleZone(x, z) : 0, k); stat.cards++; }
    else if (fd.u > 1.3 && api.free(x, z, 0)) api.seedlingAt(x, z);
  });
  return stat;
}

// ───────────────────────────── createForestExtended ─────────────────────────────
/**
 * opts: seed (4), camera (partial forestExtendedCamera() args or OrbitCamera options: everything is culled to its view
 *       wedge), outline (false), environment (true), reach (11), treeVertexBudget (330000), wind, particles, autoUpdate,
 *       wedgeMargin (0.3 rad)
 * Returns { update, onPointer, dispose, ready, stats, camera, viewport, forest, ext, setOutline(on) }.
 */
export function createForestExtended(engine, scene, opts = {}) {
  const t0 = performance.now();
  const seed = opts.seed ?? 4;
  const D = FOREST_DIMS, base = D.base;
  const camOpt = opts.camera && opts.camera.target ? { ...FOREST_EXT_CAMERA, ...opts.camera } : forestExtendedCamera(opts.camera || {});
  const lim = (camOpt.fov * Math.PI) / 360 + (opts.wedgeMargin ?? 0.3);

  let ext = null, tGrow = 0, conifersAll = null;
  const forest = createForest(engine, scene, {
    extended: true, seed, environment: opts.environment, wind: opts.wind, particles: opts.particles, autoUpdate: opts.autoUpdate,
    shadowFit: opts.shadowFit || { center: [-0.4, base + 0.9, -0.5], radius: 3.6 },
    extend: (api, geo) => {
      const t1 = performance.now();
      ext = makeExtendedFloor(geo.shape, seed);
      const blockConifers = api.conifers.slice();
      const nz = (list) => (x, z) => list.reduce((m, [cx, cz, cr]) => Math.max(m, 1 - sm(cr * 0.6, cr * 1.4, Math.hypot(x - cx, z - cz))), 0);
      ext.needleZone = nz(api.conifers);
      const stat = growOutside(api, ext, camOpt, lim, seed, opts);
      conifersAll = api.conifers.slice();
      // floor colour: the block's needle zone inside; outside also under the new spruces, ramped in from the border
      const zBlock = nz(blockConifers), zAll = nz(conifersAll);
      ext.needleZone = (x, z) => { const sd = ext.sdf(x, z); return sd <= 0 ? zBlock(x, z) : zBlock(x, z) + (zAll(x, z) - zBlock(x, z)) * sm(0, 0.25, sd); };
      tGrow = performance.now() - t1;
      return stat;
    },
  });
  const tBlock = performance.now();
  const terr = buildTerrain(forest.shape, ext, ext.needleZone, camOpt, lim, opts);
  const tTerr = performance.now();

  const items = [];
  const add = (m, mat, tr) => { const it = scene.add(m, mat, tr); items.push(it); return it; };
  add(terr.mesh, { color: '#FFFFFF', roughness: 0.92, specular: 0.45, castShadow: false }, { position: [0, base, 0] });   // the block floor's material

  // dashed outline of the old footprint
  let disposed = false;
  const dev = engine.device;
  const U = new Float32Array([0, 0, 0, 0]);
  const ubuf = dev.createBuffer({ label: 'forest-ext-u', size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const writeU = () => { if (!disposed) dev.queue.writeBuffer(ubuf, 0, U); };
  U[0] = opts.outline ? 1 : 0; writeU();
  const lay1 = dev.createBindGroupLayout({ label: 'forest-ext', entries: [{ binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } }] });
  const bg1 = dev.createBindGroup({ layout: lay1, entries: [{ binding: 0, resource: { buffer: ubuf } }] });
  const lineMesh = footprintOutline(D.slab.width / 2, D.slab.radius, (x, z) => base + ext.heightAt(x, z), -1e9, 0.008);
  let pLine = null;
  const report = (m) => { E.gpuErrors.push('forest-ext: ' + m); console.error('[forest-ext] ' + m); };
  const LINE_WGSL = /* wgsl */`
@group(1) @binding(0) var<uniform> OU: vec4f;
struct OOut { @builtin(position) pos: vec4f, @location(0) u: vec2f };
@vertex fn vs_line(@location(0) p: vec3f, @location(1) n: vec3f, @location(2) uv: vec2f, @location(3) col: vec3f) -> OOut {
  var o: OOut;
  o.pos = F.viewProj * vec4f(p, 1.0);
  o.u = uv;
  return o;
}
@fragment fn fs_line(v: OOut) -> @location(0) vec4f {
  let d = fract(v.u.x / 0.09);
  let dash = smoothstep(0.0, 0.06, d) * (1.0 - smoothstep(0.55, 0.61, d));
  let a = dash * (1.0 - smoothstep(0.55, 1.0, abs(v.u.y))) * OU.x;
  return vec4f(vec3f(1.0, 0.97, 0.9) * 1.6 * a, a);
}`;
  const lineReady = (async () => {
    const mod = dev.createShaderModule({ label: 'forest-ext-line', code: E.WGSL.frame + LINE_WGSL });
    const info = await mod.getCompilationInfo();
    for (const m of info.messages) if (m.type === 'error') { report(`wgsl L${m.lineNum}: ${m.message}`); return false; }
    dev.pushErrorScope('validation');
    try {
      pLine = await dev.createRenderPipelineAsync({ label: 'forest-ext-line', layout: dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.frame, lay1] }),
        vertex: { module: mod, entryPoint: 'vs_line', buffers: [E.VERTEX_LAYOUT] },
        fragment: { module: mod, entryPoint: 'fs_line', targets: [{ format: engine.formats.color, blend: { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' } } }] },
        primitive: { cullMode: 'none' }, depthStencil: { format: engine.formats.depth, depthWriteEnabled: false, depthCompare: 'less' }, multisample: { count: engine.formats.sampleCount } });
    } catch (e) { report('line pipeline ' + (e.message || e)); }
    const err = await dev.popErrorScope();
    if (err) { report('line pipeline ' + err.message); return false; }
    return !!pLine;
  })();
  const prevT = scene.onTransparent;
  const onTransparent = (ctx) => {
    if (prevT) prevT(ctx);
    if (disposed || !pLine || U[0] <= 0) return;
    const p = ctx.pass, g = engine.upload(lineMesh);
    p.setPipeline(pLine); p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, bg1);
    p.setVertexBuffer(0, g.vb); p.setIndexBuffer(g.ib, 'uint32'); p.drawIndexed(g.count);
  };
  scene.onTransparent = onTransparent;
  const ready = Promise.all([forest.ready, lineReady]).then((r) => r.every(Boolean));

  const setOutline = (on) => { U[0] = on ? 1 : 0; writeU(); scene.changed(); };
  const dispose = () => {
    if (disposed) return;
    if (scene.onTransparent === onTransparent) scene.onTransparent = prevT || null;
    disposed = true;
    for (const it of items) scene.remove(it);
    forest.dispose();
    ubuf.destroy();
    scene.changed();
  };
  const vc = (m) => m.positions.length / 3;
  const fv = forest.stats.vertices;
  const tEnd = performance.now();
  const stats = {
    buildMs: Math.round(tEnd - t0),
    phases: { blockAndGrowth: Math.round(tBlock - t0), growthOutside: Math.round(tGrow), terrain: Math.round(tTerr - tBlock) },
    vertices: fv.bark + fv.rocks + fv.foliage + vc(terr.mesh),
    terrain: vc(terr.mesh), terrainGrid: terr.grid, bark: fv.bark, rocks: fv.rocks, foliage: fv.foliage, outside: forest.extension,
  };
  return { update: forest.update, onPointer: forest.onPointer, dispose, ready, stats, camera: { ...camOpt }, viewport: FOREST_EXT_VIEWPORT, forest, ext, items, setOutline };
}
export const _forestExtInternal = { makeExtendedFloor, growOutside, buildTerrain };
