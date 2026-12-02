// Civilight 3D prototype — "사이버펑크 도시" EXTENDED: the cyber-city BLOCK (scenes/cyber-city.js) kept exactly as the
// centre of a city that continues outward (full-bleed square background, no block, no open sky).
//
// What is the same as the block (built by createCyberCity itself, extended mode): seed, the podium and its four towers,
// the street, monorail, footbridge, deck plaza, shophouses, palette, materials, the glow shader (windows, signs, lamps,
// holo panels), lights, steam, traffic, drones, the monorail train and the tap pulse / honk.
// What is switched off: the floor, the cut sides and the bottom cap; traffic is no longer cut at the old border (a
// longer wrap with proportionally more vehicles, cut only far outside the view).
// What is added around it (all from the block's own generators):
//   • neighbour city blocks: the block's own built content (the same batches — same geometry, colours, materials and
//     glow panels, each copy with its own lit-window pattern) on a mirrored tiling — block (i, j) is the block mirrored
//     in x for odd i and in z for odd j — so the street, its median, sidewalks, monorail beam and cables run on through
//     every border, and the density is the block's own;
//       – blocks beside it (j = 0): complete (street, podium, towers, deck, shophouses);
//       – blocks behind it (j < 0): their podiums and towers, rising behind the block's towers in rows, so the back of
//         the view is a wall of lit towers (their own streets lie hidden behind them and are left out);
//       – blocks in front (j > 0): their street-front half only (deck, shophouses, the next street), no towers in front of
//         the camera;
//   • one ground surface aligned with the block's own grid, painted by the block's own street / paving function in the
//     mirrored (folded) coordinates, so the wet asphalt and paving continue with no seam.
// Copies are culled per triangle to the camera view.
//
//   import { createCyberCityExtended } from './scenes/cyber-city-extended.js';
//   const x = createCyberCityExtended(engine, scene, {});
//   const cam = new E.OrbitCamera({ ...x.camera, mode: 'tilt', tiltDeg: 1.5 });
//   const vp = engine.addViewport({ element, scene, camera: cam, ...x.viewport });
//   x.onPointer(e, vp); x.setOutline(true); x.dispose();

import * as E from '../engine.js';
import { createCyberCity, CYBER_CITY_DIMS, _cyberCityInternal as CI } from './cyber-city.js';
import { frustumTest, triKeeper, appendMesh, newAcc, accMesh, accIntoBatch, tileMatrix, fold, rrSdf, outlineMesh, OUTLINE_MAT } from './extend-tiles.js';

const D = CYBER_CITY_DIMS;
const SIZE = D.slab.width;
const BACK = -0.11;
const FAR_SKIP = new Set(['metal', 'cloth', 'plant']);   // block-local z dividing the podium / towers (behind) from the street front

// ───────────────────────────── camera ─────────────────────────────
/** OrbitCamera options for the square background: the block's yaw (0.62), low and close, looking slightly down. */
export function cityExtendedCamera({ yaw = 0.62, pitch = 0.4, distance = 3.3, fov = 42, lift = 0.5, shift = 0.15 } = {}) {
  const t = [-Math.sin(yaw) * shift, D.base + lift, -Math.cos(yaw) * shift];
  return { target: t, yaw, pitch, distance, fov, near: 0.05, far: 200, minPitch: 0.05, maxPitch: 1.35, minDistance: 1.5, maxDistance: 12 };
}
export const CITY_EXT_CAMERA = cityExtendedCamera();
export const CITY_EXT_VIEWPORT = { radius: 0 };

// ───────────────────────────── ground ─────────────────────────────
function axisCoords(fineTo, ratio, maxDist) {
  const dx = SIZE / D.n, hw = SIZE / 2;
  const pos = [];
  for (let x = -hw; x <= fineTo + 1e-9; x += dx) pos.push(x);
  let st = dx;
  while (pos[pos.length - 1] < maxDist) { st *= ratio; pos.push(pos[pos.length - 1] + st); }
  const neg = [];
  for (let x = -hw - dx; x >= -fineTo - 1e-9; x -= dx) neg.push(x);
  st = dx;
  let last = neg.length ? neg[neg.length - 1] : -hw;
  while (last > -maxDist) { st *= ratio; last -= st; neg.push(last); }
  return Float64Array.from([...neg.reverse(), ...pos]);
}
function buildGround(fr, seed, o) {
  const hw = SIZE / 2, r = D.slab.radius, dx = SIZE / D.n, G = D.ground;
  const xs = axisCoords(o.fineTo ?? 3.5, o.ratio ?? 1.035, o.extent ?? 40), zs = xs;
  const NX = xs.length;
  const paint = CI.terrainPaint(seed);
  const keep = triKeeper(fr, 1.0);
  const vid = new Int32Array(NX * zs.length).fill(-1);
  const P = [], N = [], U = [], C = [], I = [];
  const vert = (i, j) => {
    const k = j * NX + i;
    if (vid[k] >= 0) return vid[k];
    const x = xs[i], z = zs[j];
    const c = paint(fold(x, SIZE), fold(z, SIZE));
    const y = rrSdf(x, z, hw, hw, r) < 1e-4 ? G - 0.0009 : G;   // under the block's own ground (same paint): no seam, no z-fight
    vid[k] = P.length / 3;
    P.push(x, y, z); N.push(0, 1, 0); U.push(0, 0); C.push(c[0], c[1], c[2]);
    return vid[k];
  };
  const by = D.base + G;
  for (let j = 0; j < zs.length - 1; j++) for (let i = 0; i < NX - 1; i++) {
    const x0 = xs[i], x1 = xs[i + 1], z0 = zs[j], z1 = zs[j + 1];
    if (rrSdf(x0, z0, hw, hw, r) < -dx && rrSdf(x1, z0, hw, hw, r) < -dx && rrSdf(x0, z1, hw, hw, r) < -dx && rrSdf(x1, z1, hw, hw, r) < -dx) continue;
    if (!keep(x0, by, z0, x1, by, z0, x1, by, z1) && !keep(x0, by, z0, x1, by, z1, x0, by, z1)) continue;
    const a = vert(i, j), b = vert(i + 1, j), c = vert(i + 1, j + 1), d = vert(i, j + 1);
    I.push(a, d, c, a, c, b);   // counter-clockwise from above
  }
  return accMesh({ P, N, U, C, I });
}

// ───────────────────────────── createCyberCityExtended ─────────────────────────────
/**
 * opts: seed (3), camera (partial cityExtendedCamera() args or full OrbitCamera options: blocks and ground are culled
 *       to its view), rings (3), back (3: rows of tower blocks behind), outline (false), autoUpdate (true),
 *       margin (0.1: cull margin in NDC), traffic / steam (as the block)
 * Returns { update, onPointer, dispose, ready, stats, camera, viewport, city, setOutline(on) }.
 */
export function createCyberCityExtended(engine, scene, opts = {}) {
  const t0 = performance.now();
  const seed = opts.seed ?? 3;
  const camOpt = opts.camera && opts.camera.target ? { ...CITY_EXT_CAMERA, ...opts.camera } : cityExtendedCamera(opts.camera || {});
  const fr = frustumTest(camOpt, opts.margin ?? 0.04);
  const keep = triKeeper(fr, 0.9);
  const frWide = frustumTest(camOpt, 0.5);
  const rings = opts.rings ?? 3, back = opts.back ?? 3;
  const tiles = [];
  for (let j = -back; j <= 1; j++) for (let i = -rings; i <= rings; i++) {
    if (!i && !j) continue;
    let vis = false;
    for (let b = 0; b <= 6 && !vis; b++) for (let a = 0; a <= 6 && !vis; a++) for (const y of [0.45, 1.2, 2.0]) {
      if (frWide.inside(i * SIZE + (a / 6 - 0.5) * SIZE, D.base + y, j * SIZE + (b / 6 - 0.5) * SIZE)) { vis = true; break; }
    }
    if (!vis) continue;
    // behind: podium and towers only; in front: the street-front half only (block-local z, before mirroring)
    const localKeep = j < 0 ? (x, y, z) => z < BACK : j > 0 ? (x, y, z) => z > BACK : null;
    const far = Math.hypot(i * SIZE - fr.eye[0], j * SIZE - fr.eye[2]) > (opts.farLod ?? 5.0);
    tiles.push({ i, j, M: tileMatrix(i, j, SIZE), localKeep, id: (tiles.length + 1) * 4001, far, n: 0 });
  }
  let copied = 0;
  const extend = (city) => {
    const tmpl = {};
    for (const k in city.B) if (!city.B[k].empty) tmpl[k] = city.B[k].mesh();
    const gl = city.GL.mesh(), ho = city.HO.mesh();
    for (const t of tiles) {
      for (const k in tmpl) {
        if (t.far && FAR_SKIP.has(k)) continue;   // far blocks: small fittings (AC units, rails, people, laundry, plants) are sub-pixel
        const acc = newAcc();
        const nv = appendMesh(acc, tmpl[k], t.M, keep, false, { localKeep: t.localKeep });
        copied += nv; t.n += nv;
        accIntoBatch(city.B[k], acc);
      }
      for (const [src, dst] of [[gl, city.GL], [ho, city.HO]]) {
        const acc = newAcc();
        const nv = appendMesh(acc, src, t.M, keep, true, { localKeep: t.localKeep, idOffset: t.id });
        copied += nv; t.n += nv;
        accIntoBatch(dst, acc);
      }
    }
  };
  const city = createCyberCity(engine, scene, { seed, traffic: opts.traffic, steam: opts.steam, autoUpdate: opts.autoUpdate, extended: true, extend });
  const tBlock = performance.now();

  const items = [];
  const add = (m, mat, tr) => { const it = scene.add(m, mat, tr); items.push(it); return it; };
  const ground = buildGround(fr, seed, opts);
  add(ground, { color: '#FFFFFF', roughness: 0.3, specular: 0.85, clearcoat: 0.55, clearcoatRoughness: 0.08, castShadow: false }, { position: [0, D.base, 0] });
  const tGround = performance.now();

  // at deck level: at street level the deck plaza and the shophouses hide most of it
  const line = add(outlineMesh({ y: () => D.base + D.deck, lift: 0.006, width: 0.014 }), { ...OUTLINE_MAT }, {});
  line.visible = !!opts.outline;
  const setOutline = (on) => { line.visible = !!on; scene.changed(); };

  const prevFit = scene.shadow.fit;
  scene.shadow.fit = opts.shadowFit || { center: [-0.3, 0.9, -0.4], radius: 3.4 };

  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    for (const it of items) scene.remove(it);
    scene.shadow.fit = prevFit;
    city.dispose();
    scene.changed();
  };
  const vc = (m) => m.positions.length / 3;
  const tEnd = performance.now();
  const stats = {
    buildMs: Math.round(tEnd - t0), phases: { block: Math.round(tBlock - t0), ground: Math.round(tGround - tBlock) },
    blocks: tiles.map((t) => `${t.i},${t.j}${t.far ? ' far' : ''}: ${t.n}`), copiedVertices: copied, ground: vc(ground),
    vertices: city.vertexCount + vc(ground),
  };
  return { update: city.update, onPointer: city.onPointer, dispose, ready: city.ready, stats, camera: { ...camOpt }, viewport: CITY_EXT_VIEWPORT, city, items, setOutline };
}
