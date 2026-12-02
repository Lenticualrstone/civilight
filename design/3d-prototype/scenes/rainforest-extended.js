// Civilight 3D prototype — "열대우림" EXTENDED: the rainforest BLOCK (scenes/rainforest.js) kept exactly as the centre
// of a jungle that continues outward (full-bleed square background, no block).
//
// What is the same as the block (built by createRainforest itself, extended mode):
//   seed, floor and stream functions, colour rule, every emergent, canopy tree, palm, fern, epiphyte, rock and floor card
//   of the block (same random stream), the waterfall, the flow texture and water uniforms (tap ripples), materials,
//   foliage pipeline (wind, translucency, shadows), particles, light shafts, butterflies and macaws; RAINFOREST_ENV.
// What is switched off: the cut sides / bottom cap, the floor, the glass water walls.
// What is added around it, by the block's OWN generators (createRainforest's `extend` hook, its own random stream,
// run after the block's content, so the block is unchanged):
//   • one terrain grid aligned with the block's grid (the same vertices inside), cells growing outward; the floor
//     function continues, the stream runs on out of the front toward the viewer (same channel profile, a little wider),
//     low relief and a slope rising behind ramp in from zero at the old border;
//   • one water surface: the block's flow texture inside the old footprint, per-vertex flow outside (the block's rule);
//     a tap on any water makes the block's ripple ring;
//   • emergents, canopy trees of all the block's species, sub-canopy trees, palms, tree ferns, bananas, heliconias,
//     elephant ears, monstera, ground ferns, prayer plants, stream rocks, moss carpets and litter — at the block's
//     density, thinned with distance; far trees get fewer, larger leaves and one branching level less.
//
//   import { createRainforestExtended } from './scenes/rainforest-extended.js';
//   const x = createRainforestExtended(engine, scene, {});
//   const cam = new E.OrbitCamera({ ...x.camera, mode: 'tilt', tiltDeg: 1.5 });
//   const vp = engine.addViewport({ element, scene, camera: cam, ...x.viewport });
//   x.onPointer(e, vp)   // the block's taps: water ripple + splash (true) or a canopy gust and the macaws take off
//   x.setOutline(true); x.dispose();

import * as E from '../engine.js';
import { createRainforest, RAINFOREST_DIMS, rainforestTerrainColor, _rainforestInternal as RF } from './rainforest.js';
import { _riverExtInternal as K, footprintOutline, buildWaterMesh, createExtWater } from './river-extended.js';

const V = E.vec3;
const cl = (x) => Math.max(0, Math.min(1, x));
const sm = (a, b, x) => { const t = cl((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;
const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const YAW = 0.62;

// ───────────────────────────── camera ─────────────────────────────
/** The block's yaw, low and close, looking slightly down (the canopy and the slope behind close the frame). */
export function rainforestExtendedCamera({ fov = 52, yaw = YAW, horizon = 0.8, block = 0.1, distance = 2.5, side = 0.0, lift = 0.3 } = {}) {
  const t = Math.tan((fov * Math.PI) / 360);
  const pitch = Math.atan(horizon * t), dep = pitch + Math.atan(-block * t);
  const C = [side * Math.cos(yaw), RAINFOREST_DIMS.base + RAINFOREST_DIMS.ground + lift, -side * Math.sin(yaw)];
  const eye = [C[0] + distance * Math.cos(dep) * Math.sin(yaw), C[1] + distance * Math.sin(dep), C[2] + distance * Math.cos(dep) * Math.cos(yaw)];
  const target = [eye[0] - distance * Math.cos(pitch) * Math.sin(yaw), eye[1] - distance * Math.sin(pitch), eye[2] - distance * Math.cos(pitch) * Math.cos(yaw)];
  return { target, yaw, pitch, distance, fov, near: 0.04, far: 200, minPitch: -0.2, maxPitch: 1.4, minDistance: 1.2, maxDistance: 10 };
}
export const RAINFOREST_EXT_CAMERA = rainforestExtendedCamera();
export const RAINFOREST_EXT_VIEWPORT = { radius: 0 };

// ───────────────────────────── extended floor + stream (pure) ─────────────────────────────
/**
 * The block's floor continued: inside the footprint heightAt === shape.height; outside, the block's heightF rule with the
 * stream field over the stream continued toward the viewer, and land relief that ramps in from zero (kept off the
 * channel, so the stream keeps the block's profile).
 */
export function makeExtendedJungleFloor(shape, seed = 3) {
  const D = RAINFOREST_DIMS, L = D.level;
  const hw = D.slab.width / 2, r = D.slab.radius;
  const n = shape.noise, n2 = E.makeNoise(seed + 517);
  const sdf = (x, z) => RF.rrSdf(x, z, hw, hw, r);
  const blk = shape.stream;
  const S = RF.STREAM, B1 = S[S.length - 2], B0 = S[S.length - 1];
  const ctrl = [B1, B0, [2 * B0[0] - B1[0], 2 * B0[1] - B1[1]], [0.2, 2.15], [0.5, 2.6], [0.95, 2.95], [1.2, 3.6], [1.1, 4.4], [1.45, 5.4], [2.0, 6.8], [2.4, 9]];
  const extPts = K.crSegs(ctrl, 24).slice(1);
  const pts = [...blk.pts, ...extPts];
  const acc = new Float64Array(pts.length);
  for (let i = 1; i < pts.length; i++) acc[i] = acc[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  const T = blk.total;
  // the block's width rule along the arc, a little wider downstream (well outside the footprint)
  const halfW = (s) => 0.085 * (1 + 0.18 * Math.sin(s * 7.3 + 1.1) + 0.08 * Math.sin(s * 17)) * (1 + 0.45 * sm(T + 0.5, T + 2.2, s));
  const pf = new K.PolyField(pts, acc, halfW, 0.8, 0.25);
  const { POOL } = RF;
  const poolR = (x, z) => POOL.r * (1 + 0.14 * n.simplex2(Math.atan2(z - POOL.z, x - POOL.x) * 1.3 + 4, 1.7));
  const fieldAt = (x, z) => {
    if (sdf(x, z) <= 0) return shape.field(x, z);
    const f = pf.query(x, z), hwS = halfW(f.s);
    return { f, hw: hwS, u: f.d / hwS, dp: Math.hypot(x - POOL.x, z - POOL.z) / poolR(x, z) };
  };
  const relief = (x, z) => {
    const b = -(x * Math.sin(YAW) + z * Math.cos(YAW));   // distance "into" the view from the centre
    const roll = 0.06 * n2.fbm2(x * 0.6 + 1.3, z * 0.6 - 4.2, { octaves: 3 }) + 0.02 * n2.fbm2(x * 2.7, z * 2.7, { octaves: 2 });
    const back = 0.9 * sm(1.2, 5.5, b) * (0.8 + 0.4 * n2.fbm2(x * 0.3 + 2, z * 0.3 - 5, { octaves: 3 })) + 1.6 * sm(4.5, 11, b);
    return roll + back;
  };
  // the block's heightF, with relief added to the land (not to the channel or the pool)
  const heightF = (x, z, fd, W) => {
    const lh = shape.land(x, z) + W * relief(x, z) * sm(1.8, 4.0, fd.u);
    const bedN = 0.008 * n.fbm2(x * 9, z * 9, { octaves: 2 });
    const chan = L - 0.012 - 0.05 * Math.pow(cl(1 - fd.u * fd.u), 0.8) + bedN;
    const pool = L - 0.014 - 0.1 * Math.pow(cl(1 - fd.dp * fd.dp), 0.7) + bedN;
    const hs = mix(chan, lh, sm(0.85, 1.75, fd.u));
    const hp = mix(pool, lh, sm(0.85, 1.45, fd.dp));
    return Math.min(hs, hp, lh);
  };
  const heightAt = (x, z) => {
    const sd = sdf(x, z);
    if (sd <= 0) return shape.height(x, z);
    return heightF(x, z, fieldAt(x, z), sm(0, 1.3, sd));
  };
  const wetness = (x, z) => { const fd = fieldAt(x, z); return Math.max(1 - sm(0.9, 2.4, fd.u), 1 - sm(0.9, 1.7, fd.dp)); };
  return { heightAt, fieldAt, wetness, sdf, hw, r, streamPts: pts, streamAcc: acc, halfW, total: T };
}

// ───────────────────────────── terrain grid ─────────────────────────────
function buildTerrain(shape, ext, cam, lim, o) {
  const { slab, n, level } = RAINFOREST_DIMS;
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
  const color = rainforestTerrainColor(shape), nz = shape.noise;
  const lc = (h) => E.color(h);
  const mossAvg = mix3(lc(RF.PAL.moss), lc(RF.PAL.moss2), 0.45).map((q) => q * 0.85), litAvg = mix3(lc('#4E3A24'), lc('#664A2A'), 0.5).map((q) => q * 0.85);
  for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) {
    const k = j * NX + i, v = used[k]; if (v < 0) continue;
    const x = xs[i], z = zs[j], y = Hn[k];
    const il = Math.max(0, i - 1), ir = Math.min(NX - 1, i + 1), jd = Math.max(0, j - 1), ju = Math.min(NZ - 1, j + 1);
    const hx = (Hn[j * NX + ir] - Hn[j * NX + il]) / (xs[ir] - xs[il]), hz = (Hn[ju * NX + i] - Hn[jd * NX + i]) / (zs[ju] - zs[jd]);
    const nrm = V.norm([-hx, 1, -hz]);
    let c = color(x, z, y);
    const sd = ext.sdf(x, z);
    if (sd > 0 && y > level + 0.016) {
      // where the floor cards thin out, the floor colour takes over their average (selaginella / moss in the block's own
      // patches, litter elsewhere), and the canopy's shade where the key-light shadow map no longer reaches
      const patch = nz.fbm2(x * 3.1 + 2, z * 3.1 - 7, { octaves: 3 }) + 0.35 * ext.wetness(x, z);
      const vv = 0.85 + 0.3 * nz.value2(x * 9 + 1, z * 9 - 3);
      const cc = mix3(litAvg, mossAvg, sm(0.05, 0.3, patch)).map((q) => q * vv);
      c = mix3(c, cc, sm(0.0, 0.7, sd) * 0.7);
    }
    if (sd > 0) c = c.map((q) => q * (1 - 0.35 * sm(1.0, 4.5, sd)));
    P[v * 3] = x; P[v * 3 + 1] = y; P[v * 3 + 2] = z;
    Nn.set(nrm, v * 3); C.set(c, v * 3);
  }
  const I = new Uint32Array(nq * 6);
  let t = 0;
  for (let j = 0; j < NZ - 1; j++) for (let i = 0; i < NX - 1; i++) if (kq[j * (NX - 1) + i]) {
    const a = used[j * NX + i], b = used[j * NX + i + 1], c = used[(j + 1) * NX + i + 1], d = used[(j + 1) * NX + i];
    I[t++] = a; I[t++] = c; I[t++] = b; I[t++] = a; I[t++] = d; I[t++] = c;
  }
  return { mesh: RF.rawMesh(P, Nn, U, C, I), grid: [NX, NZ], xs, zs, H: Hn, keepQ: kq };
}

/** bakeWaterData's rule at one point (the plunge is far away outside the block): flow xz, signed depth, foam. */
function flowAt(ext, x, z, y) {
  const L = RAINFOREST_DIMS.level;
  const fd = ext.fieldAt(x, z), depth = L - y;
  const inPool = 1 - sm(0.6, 1.1, fd.dp);
  const sp = 0.17 * (0.25 + 0.75 * cl(1 - fd.u * fd.u * 0.6)) * mix(1, 0.3, inPool) * cl(depth / 0.015 + 0.2);
  return [fd.f.t[0] * sp, fd.f.t[1] * sp, depth, 0];
}

// ───────────────────────────── the jungle, continued ─────────────────────────────
function growOutside(api, ext, cam, lim, seed, o) {
  const R = api.rng(seed + 907);
  api.setRandom(R);
  api.setHeight((x, z) => ext.heightAt(x, z));
  const { eye, fwd, right } = K.camFrame(cam);
  const S = api.SPEC, L = api.L;
  const nn = E.makeNoise(seed + 71);
  const reach = o.reach ?? 13;
  const count = () => api.bark.count + api.Fs.count + api.F.count + api.rocks.count;
  const outside = (x, z, m) => ext.sdf(x, z) > m;
  const dry = (x, z, m = 0.02) => ext.heightAt(x, z) > L + m;
  const lodK = (d) => (d < 3 ? 0.4 : d < 4.5 ? 0.25 : d < 6.5 ? 0.16 : 0.1);
  const half = (cam.fov * Math.PI) / 360;
  const view = (x, z) => {
    const dx = x - eye[0], dz = z - eye[2], d = Math.hypot(dx, dz), a = Math.atan2(dx * right[0] + dz * right[1], dx * fwd[0] + dz * fwd[1]);
    return { d, a };
  };
  const stat = { trees: 0, emergent: 0, understory: 0, ferns: 0, rocks: 0, cards: 0 };
  const canKinds = ['dark', 'lime', 'legume', 'cecropia', 'bloom', 'dark', 'sub', 'sub'];

  // ── trees, near → far, under a vertex budget ──
  const cand = [];
  const N = Math.round((o.treeCandidates ?? 9) * (2 * reach) ** 2);
  for (let k = 0; k < N; k++) {
    const x = eye[0] + (R() * 2 - 1) * reach, z = eye[2] + (R() * 2 - 1) * reach;
    if (!outside(x, z, 0.1)) continue;
    const { d, a } = view(x, z);
    if (d > reach || d < 1.2) continue;
    if (Math.abs(a) > half + Math.atan2(0.45, d)) continue;
    if (d < 2.9 && Math.abs(a) < half + 0.05) continue;   // nothing tall between the camera and the block
    cand.push({ x, z, d, r: R() });
  }
  cand.sort((p, q) => p.d - q.d);
  const start = count();
  for (const q of cand) {
    if (count() - start > (o.treeVertexBudget ?? 300000)) break;
    const { x, z, d, r } = q;
    const fd = ext.fieldAt(x, z);
    if (fd.u < 2.2 || !dry(x, z, 0.03)) continue;
    const k = lodK(d);
    if (r < 0.1) {
      if (!api.free(x, z, 0.5)) continue;
      const Ht = R.r(1.3, 1.6), cr = R.r(0.38, 0.46), rb = R.r(0.055, 0.066);
      api.emergent(x, z, Ht, cr, rb, k >= 0.4 ? { fins: 5, clumpN: Math.round(58 * 0.45), leafK: 1.45, mossK: 0.4, depth: 4 }
        : { fins: 4, depth: 3, clumpN: Math.max(10, Math.round(58 * k * 0.9)), leafK: 1 / Math.sqrt(k) * 1.15, mossK: 0.15, epi: false });
      stat.emergent++;
    } else if (r < 0.62) {
      const sub = r > 0.5;
      if (!api.free(x, z, sub ? 0.16 : 0.24)) continue;
      let kind = sub ? 'sub' : canKinds[Math.floor(nn.value2(x * 1.3, z * 1.3) * 3.5 + 4 + R() * 2) % canKinds.length];
      if (kind === 'legume' && k < 0.3) kind = 'lime';   // its feathery sprays turn into stripes when thinned: far ones are lime crowns
      const sp = S[kind];
      const Ht = sub ? R.r(0.42, 0.56) : R.r(0.72, 1.0), cr = sub ? R.r(0.15, 0.18) : R.r(0.22, 0.3), rb = sub ? 0.018 : R.r(0.024, 0.04);
      const kk = k >= 0.4 ? 0.45 : k;
      const lod = { ...sp, clumpN: Math.max(6, Math.round((sp.clumpN ?? 46) * kk)), leaf: (sp.leaf ?? 0.03) / Math.sqrt(kk) * 0.9, tipK: Math.max(0.35, kk * 1.5), leafK: 1 / Math.sqrt(Math.max(0.35, kk * 1.5)),
        mossK: kk * 0.5, epi: kk >= 0.4, depth: kk < 0.4 ? Math.min(sp.depth ?? 4, 3) : sp.depth };
      api.canopyTree(x, z, Ht, cr, rb, lod);
    } else if (r < 0.74) {
      if (!api.free(x, z, 0.06)) continue;
      api.palm(x, z, R.r(0.45, 0.72));
      stat.understory++;
    } else if (r < 0.84) {
      if (!api.free(x, z, 0.05)) continue;
      api.treeFern(x, z, R.r(0.26, 0.42));
      stat.understory++;
    } else if (r < 0.92) {
      if (!api.free(x, z, 0.07) || d > 7) continue;
      api.banana(x, z, R.r(0.18, 0.26));
      stat.understory++;
    } else {
      if (!api.free(x, z, 0.06) || d > 6) continue;
      if (ext.wetness(x, z) > 0.1 || R() < 0.5) api.elephantEar(x, z, R.r(0.05, 0.075)); else api.heliconia(x, z);
      stat.understory++;
    }
    stat.trees++;
  }
  // lianas between near outside crowns (the block's rule: limb to limb, 0.2..0.9 apart)
  const outT = api.trunks.filter((t) => ext.sdf(t.x, t.z) > 0 && t.pts && view(t.x, t.z).d < 6);
  for (let i = 0; i < Math.min(14, outT.length * 2); i++) {
    const a = R.pick(outT), b = R.pick(outT);
    if (!a || a === b) continue;
    const pa = a.pts[Math.floor(a.pts.length * R.r(0.6, 0.95))], pb = b.pts[Math.floor(b.pts.length * R.r(0.6, 0.95))], dd = V.len(V.sub(pa, pb));
    if (dd > 0.9 || dd < 0.2) continue;
    api.liana(pa, pb, R.r(0.1, 0.3) * dd + 0.05, R.r(0.0025, 0.0045));
  }

  // ── stream rocks along the continued stream (the block: 26 on ~2.3 units of stream) ──
  const P = ext.streamPts, A = ext.streamAcc;
  for (let i = 0; i < P.length - 1; i++) {
    if (A[i] < ext.total + 0.1 || R() > 0.32) continue;
    const p = P[i], q = P[i + 1], Lg = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1e-6, t = [(q[0] - p[0]) / Lg, (q[1] - p[1]) / Lg];
    const side = R() < 0.5 ? -1 : 1, off = R.r(0.8, 1.6) * ext.halfW(A[i]);
    const x = p[0] - t[1] * off * side, z = p[1] + t[0] * off * side;
    const { d } = view(x, z);
    if (!outside(x, z, 0.08) || d > 8 || d < 0.9 || !api.free(x, z, 0.03)) continue;
    const r0 = R.r(0.022, 0.06);
    api.addRock(x, z, r0 * R.r(1, 1.4), r0 * R.r(0.55, 0.85), r0, R() * 6, 0.35, (pp) => (pp[1] < L + 0.02 ? 1 : 0.25));
    stat.rocks++;
  }

  // ── pebbles in the bed (the block's rule: ~420 on its ~0.6 unit² of bed), thinning with distance ──
  const peb = E.icosphere({ radius: 1, detail: 1 });
  let nPeb = 0;
  K.scatter(cam, lim, seed + 913, 5.5, 900, (x, z, d) => {
    if (nPeb > (o.pebbles ?? 700) || !outside(x, z, 0.0) || d < 0.8 || R() > sm(5.5, 1.5, d)) return;
    const fd = ext.fieldAt(x, z);
    if (fd.u > 1.3) return;
    const y = ext.heightAt(x, z);
    if (y > L + 0.008) return;
    const sz = R.r(0.006, 0.016) * (1 + 0.5 * sm(2, 5, d));
    const pc = mix3(api.c.pebble, api.c.rock, R()).map((v) => v * R.r(0.75, 1.15));
    api.rocks.add(peb, E.mat4.trs([x, y + sz * 0.1, z], [R() * 0.5, R() * 6, R() * 0.5], [sz * R.r(1, 1.5), sz * R.r(0.4, 0.7), sz]), () => pc);
    nPeb++;
  });
  stat.pebbles = nPeb;

  // ── ground plants: ferns, prayer plants, monstera (the block: ~200 ferns + 150 prayer plants on 5.3 unit²) ──
  const b2 = count();
  K.scatter(cam, lim, seed + 917, 6, 70, (x, z, d) => {
    if (count() - b2 > (o.groundBudget ?? 60000)) return;
    if (!outside(x, z, 0.03) || d < 1.3 || !dry(x, z, 0.025)) return;
    const keep = (d < 2.2 ? 0.6 : d < 3.5 ? 0.2 : 0.06) * (0.55 + 0.45 * sm(-0.3, 0.3, nn.fbm2(x * 1.2 + 3, z * 1.2, { octaves: 2 })));
    if (R() > keep || !api.free(x, z, 0.025)) return;
    const rr = R();
    if (rr < 0.45) api.groundFern(x, z, R.r(0.06, 0.12), d < 2.2 ? { nFK: 0.8, steps: 7 } : { nFK: 0.6, steps: 6, perSeg: 1, aspectK: 1.6 });
    else if (rr < 0.9) api.prayer(x, z, R.r(0.045, 0.07));
    else api.groundMonstera(x, z);
    stat.ferns++;
  });

  // ── floor cards near the old border: selaginella / moss and litter (the block's density, thinning out) ──
  const b3 = count();
  K.scatter(cam, lim, seed + 923, 4.2, 900, (x, z, d) => {
    if (count() - b3 > (o.cardBudget ?? 50000)) return;
    if (!outside(x, z, 0.0) || d < 0.9) return;
    const near = sm(4.2, 1.2, d) * sm(1.0, 0.0, ext.sdf(x, z));
    if (R() > near * 0.85) return;
    const y = ext.heightAt(x, z);
    if (y < L + 0.006) return;
    const kk = 1 + 0.6 * (1 - near);
    if (R() < 0.55) {
      const patch = nn.fbm2(x * 3.1 + 2, z * 3.1 - 7, { octaves: 3 }) + 0.35 * ext.wetness(x, z);
      if (patch < 0.05 + 0.25 * R()) return;
      api.mossAt(x, z, y, kk);
    } else api.litterAt(x, z, y, kk);
    stat.cards++;
  });
  return stat;
}

// ───────────────────────────── createRainforestExtended ─────────────────────────────
/**
 * opts: seed (3), camera (partial rainforestExtendedCamera() args or OrbitCamera options: everything is culled to its
 *       view wedge), outline (false), environment (true), reach (13), treeVertexBudget (300000), wind, particles,
 *       flyers, autoUpdate, wedgeMargin (0.3 rad)
 * Returns { update, onPointer, dispose, ready, stats, camera, viewport, rainforest, ext, setOutline(on) }.
 */
export function createRainforestExtended(engine, scene, opts = {}) {
  const t0 = performance.now();
  const seed = opts.seed ?? 3;
  const D = RAINFOREST_DIMS, base = D.base;
  const camOpt = opts.camera && opts.camera.target ? { ...RAINFOREST_EXT_CAMERA, ...opts.camera } : rainforestExtendedCamera(opts.camera || {});
  const lim = (camOpt.fov * Math.PI) / 360 + (opts.wedgeMargin ?? 0.3);
  let ext = null, tGrow = 0;
  const rf = createRainforest(engine, scene, {
    extended: true, seed, environment: opts.environment, wind: opts.wind, particles: opts.particles, flyers: opts.flyers, autoUpdate: opts.autoUpdate,
    shadowFit: opts.shadowFit || { center: [-0.4, base + 0.95, -0.5], radius: 3.6 },
    waterAt: (x, z) => !!ext && ext.heightAt(x, z) < D.level - 0.004,
    extend: (api, geo) => {
      const t1 = performance.now();
      ext = makeExtendedJungleFloor(geo.shape, seed);
      const stat = growOutside(api, ext, camOpt, lim, seed, opts);
      tGrow = performance.now() - t1;
      return stat;
    },
  });
  const tBlock = performance.now();
  const terr = buildTerrain(rf.shape, ext, camOpt, lim, opts);
  const water = buildWaterMesh(terr, D.level, base + D.level, (x, z, y) => flowAt(ext, x, z, y));
  const tTerr = performance.now();

  const items = [];
  const add = (m, mat, tr) => { const it = scene.add(m, mat, tr); items.push(it); return it; };
  add(terr.mesh, { color: '#FFFFFF', roughness: 0.9, specular: 0.5, castShadow: false }, { position: [0, base, 0] });   // the block floor's material

  let disposed = false;
  const wx = createExtWater(engine, { label: 'rainforest-ext', dataTex: rf.water.dataTex, ubuf: rf.water.ubuf, gradHook: rf.water.rippleWGSL, fade: 0.1, outline: !!opts.outline });
  const lineMesh = footprintOutline(D.slab.width / 2, D.slab.radius, (x, z) => base + ext.heightAt(x, z), base + D.level);
  const prevT = scene.onTransparent;
  const onTransparent = (ctx) => {
    if (prevT) prevT(ctx);
    if (disposed) return;
    wx.draw(ctx, water);
    wx.drawLine(ctx, lineMesh);
  };
  scene.onTransparent = onTransparent;
  const ready = Promise.all([rf.ready, wx.ready]).then((r) => { if (!disposed) scene.changed(); return r.every(Boolean); });

  const setOutline = (on) => { wx.setOutline(on); scene.changed(); };
  const dispose = () => {
    if (disposed) return;
    if (scene.onTransparent === onTransparent) scene.onTransparent = prevT || null;
    disposed = true;
    for (const it of items) scene.remove(it);
    rf.dispose();
    wx.dispose();
    scene.changed();
  };
  const vc = (m) => m.positions.length / 3;
  const fv = rf.stats.vertices;
  const tEnd = performance.now();
  const stats = {
    buildMs: Math.round(tEnd - t0),
    phases: { blockAndGrowth: Math.round(tBlock - t0), growthOutside: Math.round(tGrow), terrainAndWater: Math.round(tTerr - tBlock) },
    vertices: fv.bark + fv.rocks + fv.foliage + vc(geo0(rf).fall) + vc(terr.mesh) + vc(water),
    terrain: vc(terr.mesh), terrainGrid: terr.grid, water: vc(water), bark: fv.bark, rocks: fv.rocks, foliage: fv.foliage, outside: rf.extension,
  };
  return { update: rf.update, onPointer: rf.onPointer, dispose, ready, stats, camera: { ...camOpt }, viewport: RAINFOREST_EXT_VIEWPORT, rainforest: rf, ext, items, setOutline };
}
const geo0 = (rf) => rf.geo;

export const _rainforestExtInternal = { makeExtendedJungleFloor, growOutside, buildTerrain, flowAt };
