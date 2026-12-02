// Civilight 3D prototype — "트래버틴 테라스" EXTENDED: the travertine BLOCK (scenes/travertine.js) kept exactly as the
// centre of a hillside that continues outward (full-bleed square background, no block).
//
// The same as the block (built by createTravertine itself, extended mode): seed, the egg-Voronoi pool field and its
// levels, rims, curtains, film, drips, greenery, steam, palette, the block's own shaders (rock relief, pool water,
// overflow film, steam) and light. Switched off: floor, cut skirt / bottom cap, pool walls at the cut.
// Added around it:
//   • the same pool field evaluated by the block's own sample() outside the footprint, on a hillside that keeps
//     climbing behind the spring (the back of the view is terraced slope, not sky), keeps falling below the bottom
//     pools and rises into soil banks on both sides — every extension ramps in from zero a little outside the border;
//   • one polar grid around the eye (cells grow with distance from the camera, ~ a constant few pixels), drawn with
//     the block's rock / pool / film shaders; its vertices inside the footprint sink 2 mm under the block's surface,
//     so the block's own fine mesh shows there and the two meet without a seam;
//   • above the spring the deposit narrows to a tongue between the rising soil banks (valley walls close the flanks);
//   • the block's dripstone generator on the outer lips (near the camera), and on the soil banks junipers, pinyons and
//     low juniper scrub / bunch grass through scenes/vegetation.js (three species, to keep the build time down).
//
//   import { createTravertineExtended } from './scenes/travertine-extended.js';
//   const x = createTravertineExtended(engine, scene, {});
//   const cam = new E.OrbitCamera({ ...x.camera, mode: 'tilt', tiltDeg: 1.5 });
//   const vp = engine.addViewport({ element, scene, camera: cam, ...x.viewport });
//   x.onPointer(e, vp); x.setOutline(true); x.dispose();

import * as E from '../engine.js';
import { createTravertine, TRAVERTINE_DIMS, _travertineInternal as TI } from './travertine.js';
import { createVegetation } from './vegetation.js';
import * as K from './extend-kit.js';

const V = E.vec3;
const { cl, sm, mix3 } = K;

// ───────────────────────────── camera ─────────────────────────────
export function travertineExtendedCamera({ fov = 50, yaw = 0.62, pitch = 0.3, distance = 3.0, lift = 0.5 } = {}) {
  const D = TRAVERTINE_DIMS;
  return { target: [0, D.base + lift, 0], yaw, pitch, distance, fov, near: 0.03, far: 400, minPitch: -0.2, maxPitch: 1.4, minDistance: 1.2, maxDistance: 12 };
}
export const TRAVERTINE_EXT_VIEWPORT = { radius: 0 };

// ───────────────────────────── polar grid around the eye ─────────────────────────────
/**
 * Points (θ across the view wedge, r geometric from r0 to rMax, square-ish cells of size ≈ dθ·r), sampled with the
 * block's shape.sample. Quads entirely inside the footprint are dropped. Returns the grid G' (rect layout,
 * k = j·NT + i) and the sampled arrays T' in the block's format (Y, CELL, LV, WET, FILM, CREST, CURT, DROP, SOIL,
 * EMIN, NR, AO, cells) plus keep (per quad) and used (per point).
 */
function samplePolar(shape, cam, lim, o) {
  const D = TRAVERTINE_DIMS, { slab } = D, hw = slab.width / 2, hd = slab.depth / 2, rr = slab.radius;
  const { eye, fwd, right } = K.camFrame(cam);
  const dth = o.dtheta ?? 0.0052, r0 = o.r0 ?? 0.35, rMax = o.rMax ?? 10;
  const NT = Math.ceil((2 * lim) / dth) + 1, NR = Math.ceil(Math.log(rMax / r0) / Math.log(1 + dth)) + 1;
  const N = NT * NR;
  const gx = new Float32Array(N), gz = new Float32Array(N), SD = new Float32Array(N), RAD = new Float32Array(N);
  for (let j = 0; j < NR; j++) {
    const r = r0 * Math.pow(1 + dth, j);
    for (let i = 0; i < NT; i++) {
      const th = -lim + i * dth, c = Math.cos(th), s = Math.sin(th), k = j * NT + i;
      const x = eye[0] + r * (c * fwd[0] + s * right[0]), z = eye[2] + r * (c * fwd[1] + s * right[1]);
      gx[k] = x; gz[k] = z; RAD[k] = r; SD[k] = K.rrSdf(x, z, hw, hd, rr);
    }
  }
  // keep a quad unless it lies wholly inside the footprint (2 mm margin)
  const NQ = (NT - 1) * (NR - 1), keep = new Uint8Array(NQ), used = new Uint8Array(N);
  for (let j = 0; j < NR - 1; j++) for (let i = 0; i < NT - 1; i++) {
    const a = j * NT + i;
    if (Math.max(SD[a], SD[a + 1], SD[a + NT], SD[a + NT + 1]) < -0.002) continue;
    keep[j * (NT - 1) + i] = 1;
    used[a] = used[a + 1] = used[a + NT] = used[a + NT + 1] = 1;
  }
  const Y = new Float32Array(N), CELL = new Int32Array(N), LV = new Float32Array(N), WET = new Uint8Array(N);
  const FILM = new Float32Array(N), CREST = new Float32Array(N), CURT = new Float32Array(N), DROP = new Float32Array(N), SOIL = new Uint8Array(N), EMIN = new Float32Array(N);
  const ids = new Map(), cells = [];
  let nSamples = 0;
  for (let k = 0; k < N; k++) {
    if (!used[k]) continue;
    const q = shape.sample(gx[k], gz[k]);
    nSamples++;
    let id = ids.get(q.cell);
    if (id === undefined) { id = cells.length; ids.set(q.cell, id); cells.push(q.cell); }
    Y[k] = q.y; CELL[k] = id; LV[k] = q.cell.L; WET[k] = q.wet ? 1 : 0; FILM[k] = q.film; CREST[k] = q.crest; CURT[k] = q.curtain; DROP[k] = q.drop; SOIL[k] = q.soil; EMIN[k] = q.eMin;
  }
  // normals from the neighbours along θ and r
  const NR3 = new Float32Array(N * 3);
  const P = (k) => [gx[k], Y[k], gz[k]];
  for (let j = 0; j < NR; j++) for (let i = 0; i < NT; i++) {
    const k = j * NT + i; if (!used[k]) continue;
    const il = used[k - 1] && i > 0 ? k - 1 : k, ir = i < NT - 1 && used[k + 1] ? k + 1 : k;
    const jd = j > 0 && used[k - NT] ? k - NT : k, ju = j < NR - 1 && used[k + NT] ? k + NT : k;
    const a = V.sub(P(ir), P(il)), b = V.sub(P(ju), P(jd));
    let n = V.cross(b, a);
    if (n[1] < 0) n = V.scale(n, -1);
    const l = Math.hypot(n[0], n[1], n[2]);
    if (l < 1e-12) { NR3[k * 3 + 1] = 1; continue; }
    NR3[k * 3] = n[0] / l; NR3[k * 3 + 1] = n[1] / l; NR3[k * 3 + 2] = n[2] / l;
  }
  // horizon AO over the block's reach (~0.125 world units), steps in grid indices along 8 directions
  const AO = new Float32Array(N).fill(1);
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]];
  for (let j = 0; j < NR; j++) for (let i = 0; i < NT; i++) {
    const k = j * NT + i; if (!used[k]) continue;
    const y0 = Y[k], cell = dth * RAD[k];
    let occ = 0;
    for (const [di, dj] of dirs) {
      let best = 0;
      for (let st = 1; st < 40; st = Math.ceil(st * 1.5)) {
        const ii = i + di * st, jj = j + dj * st;
        if (ii < 0 || jj < 0 || ii >= NT || jj >= NR) break;
        const kk = jj * NT + ii; if (!used[kk]) break;
        const dist = Math.hypot(gx[kk] - gx[k], gz[kk] - gz[k]);
        if (dist > 0.13) break;
        const dy = Y[kk] - y0;
        if (dy > 0) best = Math.max(best, dy / Math.hypot(dy, dist));
      }
      occ += best;
    }
    AO[k] = 1 - 0.55 * occ / 8;
    void cell;
  }
  // blur normals on the curtains (as the block) — 2 passes over used points
  const tmp = new Float32Array(NR3.length);
  for (let it = 0; it < 2; it++) {
    tmp.set(NR3);
    for (let j = 1; j < NR - 1; j++) for (let i = 1; i < NT - 1; i++) {
      const k = j * NT + i; if (!used[k] || NR3[k * 3 + 1] >= 0.92) continue;
      for (let c = 0; c < 3; c++) {
        let s = 0, w = 0;
        for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const kk = k + b * NT + a; if (!used[kk]) continue; const ww = (a ? 1 : 2) * (b ? 1 : 2); s += NR3[kk * 3 + c] * ww; w += ww; }
        tmp[k * 3 + c] = s / w;
      }
    }
    NR3.set(tmp);
  }
  for (let k = 0; k < N; k++) { const l = Math.hypot(NR3[k * 3], NR3[k * 3 + 1], NR3[k * 3 + 2]) || 1; NR3[k * 3] /= l; NR3[k * 3 + 1] /= l; NR3[k * 3 + 2] /= l; }
  const G = { gx, gz, nx: NT - 1, nz: NR - 1, NT, NR, ring: [], hw: 1e4, hd: 1e4, r: 0, SD, RAD, keep, used };
  const T = { Y, CELL, LV, WET, FILM, CREST, CURT, DROP, SOIL, EMIN, NR: NR3, AO, cells, nSamples };
  return { G, T };
}

/** The block's buildTerrain colour rule on the polar grid, only kept quads; inside vertices sink 2 mm. */
function buildOuterTerrain(shape, G, T, pal) {
  const { gx, gz, NT, NR, keep, used, SD } = G, N = gx.length, n = shape.n;
  const map = new Int32Array(N).fill(-1);
  let nv = 0;
  for (let k = 0; k < N; k++) if (used[k]) map[k] = nv++;
  const P = new Float32Array(nv * 3), Nn = new Float32Array(nv * 3), U = new Float32Array(nv * 2), C = new Float32Array(nv * 3);
  const calc = E.color(pal.calcite), cream = E.color(pal.cream), stain = E.color(pal.stain), algae = E.color(pal.algae);
  const soil = E.color(pal.soil), grass = E.color(pal.grass), dry = E.color(pal.grassDry);
  for (let k = 0; k < N; k++) {
    const v = map[k]; if (v < 0) continue;
    const x = gx[k], z = gz[k], y = T.Y[k] - 0.002 * sm(0, -0.006, SD[k]), ny = T.NR[k * 3 + 1];
    P[v * 3] = x; P[v * 3 + 1] = y; P[v * 3 + 2] = z;
    Nn[v * 3] = T.NR[k * 3]; Nn[v * 3 + 1] = ny; Nn[v * 3 + 2] = T.NR[k * 3 + 2];
    const n1 = n.fbm2(x * 5 + 2, z * 5, { octaves: 3 }), n2 = n.value2(x * 37, z * 37);
    const c = T.cells[T.CELL[k]];
    let col, act;
    if (T.SOIL[k]) {
      col = mix3(soil, mix3(grass, dry, cl(0.5 + n1)), sm(0.8, 0.92, ny) * cl(0.6 + n1 * 1.5));
      act = 0;
    } else {
      const wetC = c.wet;
      const under = wetC ? cl((c.L - T.Y[k]) / 0.012) : 0;
      col = wetC ? mix3(calc, cream, 0.25 + 0.25 * n1) : mix3(cream, stain, cl(0.45 + n1 * 1.2));
      col = mix3(col, algae, under * cl(0.35 + 0.5 * n1) * 0.6);
      col = mix3(col, calc, T.FILM[k] * 0.7);
      act = wetC ? Math.max(T.FILM[k], under) : 0;
    }
    const g = 1 + 0.04 * n2;
    U[v * 2] = act; U[v * 2 + 1] = T.AO[k];
    C[v * 3] = col[0] * g; C[v * 3 + 1] = col[1] * g; C[v * 3 + 2] = col[2] * g;
  }
  const I = [];
  const Y = T.Y;
  for (let j = 0; j < NR - 1; j++) for (let i = 0; i < NT - 1; i++) {
    if (!keep[j * (NT - 1) + i]) continue;
    const a = j * NT + i, b = a + 1, c = a + NT + 1, d = a + NT;
    if (Math.abs(Y[b] - Y[d]) < Math.abs(Y[a] - Y[c])) I.push(map[a], map[b], map[d], map[b], map[c], map[d]);
    else I.push(map[a], map[b], map[c], map[a], map[c], map[d]);
  }
  const Ia = new Uint32Array(I);
  TI.orient ? TI.orient(P, Ia, () => [0, 1, 0]) : orientUp(P, Ia);
  return K.rawMesh(P, Nn, U, C, Ia);
}
function orientUp(P, I) {
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    const gy = (P[b + 2] - P[a + 2]) * (P[c] - P[a]) - (P[b] - P[a]) * (P[c + 2] - P[a + 2]);
    if (gy < 0) { const tmp = I[t + 1]; I[t + 1] = I[t + 2]; I[t + 2] = tmp; }
  }
}

/** The block's pool and film rules on the kept quads. */
function buildOuterWater(G, T) {
  const { gx, gz, NT, NR, keep } = G;
  const pools = { P: [], N: [], U: [], C: [], I: [], map: new Map() };
  const pv = (k) => {
    let id = pools.map.get(k);
    if (id !== undefined) return id;
    id = pools.P.length / 3; pools.map.set(k, id);
    pools.P.push(gx[k], T.LV[k], gz[k]); pools.N.push(0, 1, 0); pools.U.push(T.LV[k], 0); pools.C.push(1, 0, T.CELL[k] / 4096);
    return id;
  };
  const film = { P: [], N: [], U: [], C: [], I: [], map: new Map() };
  const fv = (k) => {
    let id = film.map.get(k);
    if (id !== undefined) return id;
    id = film.P.length / 3; film.map.set(k, id);
    const nn = [T.NR[k * 3], T.NR[k * 3 + 1], T.NR[k * 3 + 2]];
    film.P.push(gx[k] + nn[0] * 0.0011, T.Y[k] + nn[1] * 0.0011, gz[k] + nn[2] * 0.0011); film.N.push(...nn); film.U.push(T.CURT[k], T.CREST[k]); film.C.push(T.FILM[k], 0, 0);
    return id;
  };
  for (let j = 0; j < NR - 1; j++) for (let i = 0; i < NT - 1; i++) {
    if (!keep[j * (NT - 1) + i]) continue;
    const a = j * NT + i, b = a + 1, c = a + NT + 1, d = a + NT;
    const id = T.CELL[a];
    if (T.WET[a] && T.WET[b] && T.WET[c] && T.WET[d] && T.CELL[b] === id && T.CELL[c] === id && T.CELL[d] === id) {
      const L = T.LV[a];
      if (!(T.Y[a] > L + 0.0005 && T.Y[b] > L + 0.0005 && T.Y[c] > L + 0.0005 && T.Y[d] > L + 0.0005)) pools.I.push(pv(a), pv(b), pv(c), pv(a), pv(c), pv(d));
    }
    if (T.FILM[a] + T.FILM[b] + T.FILM[c] + T.FILM[d] >= 0.02) film.I.push(fv(a), fv(b), fv(c), fv(a), fv(c), fv(d));
  }
  const pm = K.rawMesh(pools.P, pools.N, pools.U, pools.C, pools.I);
  orientUp(pm.positions, pm.indices);
  const fm = K.rawMesh(film.P, film.N, film.U, film.C, film.I);
  // film: winding agrees with its normals
  const P = fm.positions, Nn = fm.normals, I = fm.indices;
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    const g = V.cross([P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], [P[c] - P[a], P[c + 1] - P[a + 1], P[c + 2] - P[a + 2]]);
    if (V.dot(g, [Nn[a], Nn[a + 1], Nn[a + 2]]) < 0) { const tmp = I[t + 1]; I[t + 1] = I[t + 2]; I[t + 2] = tmp; }
  }
  return { pools: pm, film: fm };
}

/** Plants on the outer soil banks: the block's mix (≈ 19 trees and 160 shrubs per unit² of bank) via vegetation.js. */
function plantBanks(shape, cam, lim, seed, o) {
  const D = TRAVERTINE_DIMS, { slab } = D, hw = slab.width / 2, rr = slab.radius;
  const out = [];
  const nn = E.makeNoise(seed + 71);
  let trees = 0;
  K.scatter(cam, lim, seed + 313, o.vegReach ?? 9, o.vegDensity ?? 120, (x, z, d, rnd) => {
    if (out.length >= (o.plants ?? 900)) return;
    const sd = K.rrSdf(x, z, hw, hw, rr); if (sd < 0.03) return;
    const fall = 1 / (1 + (d / 6) ** 2);
    if (rnd() > fall) return;
    const q = shape.sample(x, z);
    if (!q.soil) return;
    // a gap from the deposit edge (as the block) and not on steep faces
    const e = 0.03, ys = [shape.sample(x + e, z), shape.sample(x - e, z), shape.sample(x, z + e), shape.sample(x, z - e)];
    if (ys.some((p) => !p.soil)) { if (rnd() < 0.7) return; }
    const gxv = (ys[0].y - ys[1].y) / (2 * e), gzv = (ys[2].y - ys[3].y) / (2 * e);
    const ny = 1 / Math.hypot(gxv, 1, gzv);
    if (ny < 0.72) return;
    const y = D.base + q.y;
    const patch = 0.5 + 0.5 * nn.fbm2(x * 2.2, z * 2.2, { octaves: 3 });
    const r = rnd();
    // three species only (each one built costs build time): slim junipers, round pinyon crowns, bunch grass
    if (r < 0.11 * (0.5 + patch)) {
      trees++;
      const cy = rnd() < 0.35;
      out.push({ pos: [x, y - 0.003, z], yaw: rnd() * 6.283, species: cy ? 'juniper' : 'pinyon', scale: cy ? 0.09 + 0.08 * rnd() : 0.07 + 0.06 * rnd(), tint: [0.92 + 0.1 * rnd(), 1, 0.9] });
    } else if (r < 0.5) {
      out.push({ pos: [x, y - 0.002, z], yaw: rnd() * 6.283, species: 'juniper', scale: 0.025 + 0.02 * rnd(), tint: [0.85, 1.0, 0.85] });
    } else {
      out.push({ pos: [x, y - 0.002, z], yaw: rnd() * 6.283, species: 'grass', scale: 0.02 + 0.016 * rnd(), tint: [1, 1.02, 0.88] });
    }
  });
  return { list: out, trees };
}

// ───────────────────────────── createTravertineExtended ─────────────────────────────
/**
 * opts: seed (11), palette, steam (1), flow (1), camera (partial travertineExtendedCamera() args or OrbitCamera
 *       options: the grid is culled to its view wedge), dtheta (0.0052: polar cell / distance), rMax (10),
 *       vegetation (true), plants (900), drips (true), outline (false), wedgeMargin (0.22), autoUpdate (true)
 * Returns { update, onPointer, dispose, ready, stats, camera, viewport, block, setOutline(on) }.
 */
export function createTravertineExtended(engine, scene, opts = {}) {
  const t0 = performance.now();
  const seed = opts.seed ?? 11;
  const D = TRAVERTINE_DIMS, base = D.base;
  const camOpt = opts.camera && opts.camera.target ? { ...travertineExtendedCamera(), ...opts.camera } : travertineExtendedCamera(opts.camera || {});
  const lim = (camOpt.fov * Math.PI) / 360 + (opts.wedgeMargin ?? 0.22);

  const block = createTravertine(engine, scene, { extended: true, seed, palette: opts.palette, steam: opts.steam, flow: opts.flow,
    environment: opts.environment, autoUpdate: opts.autoUpdate, drips: opts.drips, greenery: opts.greenery });
  const pal = block.pal, shape = block.shape;
  const tBlock = performance.now();

  const { G, T } = samplePolar(shape, camOpt, lim, opts);
  const tSample = performance.now();
  const terrain = buildOuterTerrain(shape, G, T, pal);
  const water = buildOuterWater(G, T);
  // shadow proxy (as the block's): only the near part of the outer terrain
  const { eye } = K.camFrame(camOpt);
  let proxy = null;
  {
    const P = terrain.positions, I = terrain.indices, keepI = [];
    for (let t = 0; t < I.length; t += 3) {
      const a = I[t] * 3;
      if (Math.hypot(P[a] - eye[0], P[a + 2] - eye[2]) < (opts.proxyReach ?? 5.5)) keepI.push(I[t], I[t + 1], I[t + 2]);
    }
    if (keepI.length) {
      const Pp = new Float32Array(P), Nn = terrain.normals;
      for (let k = 0; k < Pp.length; k++) Pp[k] -= Nn[k] * 0.002;
      proxy = K.rawMesh(Pp, terrain.normals, terrain.uvs, terrain.colors, keepI);
    }
  }
  // drips on the outer lips (the block's generator; near only, the far ones would be sub-pixel)
  let drips = null;
  if (opts.drips !== false) {
    const CREST = new Float32Array(T.CREST);
    for (let k = 0; k < CREST.length; k++) if (G.SD[k] < 0.01 || G.RAD[k] > (opts.dripReach ?? 3.2)) CREST[k] = 0;
    drips = TI.buildDrips(shape, G, { ...T, CREST }, pal, seed + 900);
  }
  block.addMeshes({ terrain, proxy, pools: water.pools, film: water.film });
  const items = [];
  if (drips && drips.count) items.push(scene.add(drips.mesh, { color: '#FFFFFF', roughness: 0.45, clearcoat: 0.3, clearcoatRoughness: 0.2, castShadow: false }, { position: [0, base, 0] }));
  const tMesh = performance.now();
  const plants = opts.vegetation === false ? { list: [] } : plantBanks(shape, camOpt, lim, seed, opts);
  const veg = plants.list.length ? createVegetation(engine, scene, { instances: plants.list, seed: seed + 3, wind: { dir: [0.5, 0.86], strength: 0.5 },
    lod: { eye, near: opts.lodNear ?? 0.1, far: 0.03 }, autoUpdate: opts.autoUpdate }) : null;
  const tVeg = performance.now();
  const prevFit = scene.shadow.fit;
  scene.shadow.fit = opts.shadowFit || { center: [0, 0.7, -0.3], radius: 3.4 };

  // ── outline ──
  const hw = D.slab.width / 2;
  const outline = K.makeOutline(engine, K.outlineMesh(hw, D.slab.radius, (x, z) => { const q = shape.sample(x, z); return base + Math.max(q.y, q.wet ? q.cell.L : 0) + 0.004; }), { on: !!opts.outline });
  const prevT = scene.onTransparent;
  const onTransparent = (ctx) => { if (prevT) prevT(ctx); outline.draw(ctx.pass, ctx); };
  scene.onTransparent = onTransparent;
  const ready = (async () => { const r = await Promise.all([block.ready, outline.ready, veg ? veg.ready : true]); return r.every(Boolean); })();

  const setOutline = (on) => { outline.set(on); scene.changed(); };
  const onPointer = (e, vp) => block.onPointer(e, vp);
  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    if (scene.onTransparent === onTransparent) scene.onTransparent = prevT || null;
    for (const it of items) scene.remove(it);
    veg?.dispose();
    block.dispose();
    outline.dispose();
    scene.shadow.fit = prevFit;
    scene.changed();
  };
  const vc = (m) => (m ? m.positions.length / 3 : 0);
  const tEnd = performance.now();
  const stats = {
    buildMs: Math.round(tEnd - t0),
    phases: { block: Math.round(tBlock - t0), sample: Math.round(tSample - tBlock), meshes: Math.round(tMesh - tSample), vegetation: Math.round(tVeg - tMesh) },
    samples: T.nSamples, grid: [G.NT, G.NR],
    block: block.stats.vertices, terrain: vc(terrain), proxy: vc(proxy), pools: vc(water.pools), film: vc(water.film), drips: vc(drips && drips.mesh),
    plants: plants.list.length, trees: plants.trees,
    get vegetationVertices() { return veg ? veg.stats.drawnVertices : 0; },
    get vertices() { return block.stats.vertices + vc(terrain) + vc(proxy) + vc(water.pools) + vc(water.film) + vc(drips && drips.mesh) + (veg ? veg.stats.drawnVertices : 0); },
  };
  return { update: block.update, onPointer, dispose, ready, stats, camera: { ...camOpt }, viewport: TRAVERTINE_EXT_VIEWPORT, block, items, setOutline };
}

export const _travertineExtInternal = { samplePolar, buildOuterTerrain, buildOuterWater, plantBanks };
