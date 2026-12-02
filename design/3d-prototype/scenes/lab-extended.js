// Civilight 3D prototype — "연구소" EXTENDED: the lab BLOCK (scenes/lab.js) kept exactly as the centre of a research
// campus that continues outward (full-bleed square background, no block).
//
// What is the same as the block (built by createLab itself, extended mode): seed, every building, the cutaway hall and
// its interior (mainframes, consoles, the chamber, the arm, the bench), the yard, the pad, vehicles, palette,
// materials, the glow shader (panel lamps, CRT pages), lights, motion and the tap surge.
// What is switched off: the floor, the cut sides and the bottom cap.
// What is added around it (all from the block's own generators):
//   • neighbour plots: the block's own built content (the same batches: same geometry, colours, materials, glow
//     shaders) copied onto a mirrored tiling of the campus — plot (i, j) is the block mirrored in x for odd i and in z
//     for odd j — so every plot edge meets its mirror image (continuous paving, lawns, kerbs) and the density is the
//     block's own: more cutaway halls with mainframe rows, consoles, benches, more control towers, tank yards, dishes,
//     pads, parking lots. Copies are culled per triangle to the camera view;
//   • the moving parts of each plot (tape reels, the arm, the specimen, the dish head, rover mast, roof fans) as still
//     copies;
//   • one ground surface aligned with the block's own grid, evaluated by the block's own height / colour functions in
//     the mirrored (folded) plot coordinates, so it continues the block ground with no seam;
//   • the back of the view is closed by the neighbour plots' control towers and hall walls (camera low, looking down).
//
//   import { createLabExtended } from './scenes/lab-extended.js';
//   const x = createLabExtended(engine, scene, {});
//   const cam = new E.OrbitCamera({ ...x.camera, mode: 'tilt', tiltDeg: 1.5 });
//   const vp = engine.addViewport({ element, scene, camera: cam, ...x.viewport });
//   x.onPointer(e, vp); x.setOutline(true); x.dispose();

import * as E from '../engine.js';
import { createLab, LAB_DIMS, _labInternal as LI } from './lab.js';
import { frustumTest, triKeeper, appendMesh, newAcc, accMesh, accIntoBatch, tileMatrix, fold, rrSdf, outlineMesh, OUTLINE_MAT } from './extend-tiles.js';

const M4 = E.mat4;
const SIZE = LAB_DIMS.slab.width;
const FAR_SKIP = new Set(['floor', 'led', 'crt', 'glassware', 'cglass', 'gloss', 'tube', 'cglow', 'glass']);

// ───────────────────────────── camera ─────────────────────────────
/** OrbitCamera options for the square background: the block's yaw (0.62), low and close, looking down (no sky). */
export function labExtendedCamera({ yaw = 0.62, pitch = 0.58, distance = 3.3, fov = 40, lift = 0.2, shift = 0.12 } = {}) {
  const t = [-Math.sin(yaw) * shift, LAB_DIMS.base + lift, -Math.cos(yaw) * shift];
  return { target: t, yaw, pitch, distance, fov, near: 0.05, far: 200, minPitch: 0.1, maxPitch: 1.35, minDistance: 1.5, maxDistance: 12 };
}
export const LAB_EXT_CAMERA = labExtendedCamera();
export const LAB_EXT_VIEWPORT = { radius: 0 };

// ───────────────────────────── ground ─────────────────────────────
function axisCoords(fineTo, ratio, maxDist) {
  const n = LAB_DIMS.n, dx = SIZE / n, hw = SIZE / 2;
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
function buildGround(fr, o) {
  const hw = SIZE / 2, r = LAB_DIMS.slab.radius, dx = SIZE / LAB_DIMS.n;
  const xs = axisCoords(o.fineTo ?? 5.8, o.ratio ?? 1.035, o.extent ?? 40), zs = xs;
  const NX = xs.length, NZ = zs.length;
  const H = (x, z) => LI.groundHeight(fold(x, SIZE), fold(z, SIZE));
  const keep = triKeeper(fr, 1.2);
  const vid = new Int32Array(NX * NZ).fill(-1);
  const P = [], N = [], U = [], C = [], I = [];
  const e = dx * 0.7;
  const vert = (i, j) => {
    const k = j * NX + i;
    if (vid[k] >= 0) return vid[k];
    const x = xs[i], z = zs[j], fx = fold(x, SIZE), fz = fold(z, SIZE);
    let y = LI.groundHeight(fx, fz);
    const n = E.vec3.norm([-(H(x + e, z) - H(x - e, z)) / (2 * e), 1, -(H(x, z + e) - H(x, z - e)) / (2 * e)]);
    const c = LI.groundColour(fx, y, fz);
    if (rrSdf(x, z, hw, hw, r) < 1e-4) y -= 0.0009;   // under the block's own ground (same function): no seam, no z-fight
    vid[k] = P.length / 3;
    P.push(x, y, z); N.push(n[0], n[1], n[2]); U.push(0, 0); C.push(c[0], c[1], c[2]);
    return vid[k];
  };
  const by = LAB_DIMS.base + LAB_DIMS.ground;
  for (let j = 0; j < NZ - 1; j++) for (let i = 0; i < NX - 1; i++) {
    const x0 = xs[i], x1 = xs[i + 1], z0 = zs[j], z1 = zs[j + 1];
    // quads well inside the block are the block's own ground
    if (rrSdf(x0, z0, hw, hw, r) < -dx && rrSdf(x1, z0, hw, hw, r) < -dx && rrSdf(x0, z1, hw, hw, r) < -dx && rrSdf(x1, z1, hw, hw, r) < -dx) continue;
    if (!keep(x0, by, z0, x1, by, z0, x1, by, z1) && !keep(x0, by, z0, x1, by, z1, x0, by, z1)) continue;
    const a = vert(i, j), b = vert(i + 1, j), c = vert(i + 1, j + 1), d = vert(i, j + 1);
    // counter-clockwise seen from above (+y): a(x0,z0) → d(x0,z1) → c(x1,z1)
    I.push(a, d, c, a, c, b);
  }
  return accMesh({ P, N, U, C, I });
}

// ───────────────────────────── createLabExtended ─────────────────────────────
/**
 * opts: seed (3), camera (partial labExtendedCamera() args or full OrbitCamera options: plots and ground are culled to
 *       its view), rings (3: plots up to this many steps from the block), outline (false), autoUpdate (true),
 *       margin (0.25: cull margin in NDC), steam / field (as the block)
 * Returns { update, onPointer, dispose, ready, stats, camera, viewport, lab, setOutline(on) }.
 */
export function createLabExtended(engine, scene, opts = {}) {
  const t0 = performance.now();
  const camOpt = opts.camera && opts.camera.target ? { ...LAB_EXT_CAMERA, ...opts.camera } : labExtendedCamera(opts.camera || {});
  const fr = frustumTest(camOpt, opts.margin ?? 0.08);
  const keep = triKeeper(fr, 0.9);
  const rings = opts.rings ?? 3;
  // plots in view: a coarse sample of each plot's volume against the frustum (generous margin)
  const frWide = frustumTest(camOpt, 0.6);
  const tiles = [];
  for (let j = -rings; j <= rings; j++) for (let i = -rings; i <= rings; i++) {
    if (!i && !j) continue;
    let vis = false;
    for (let b = 0; b <= 6 && !vis; b++) for (let a = 0; a <= 6 && !vis; a++) for (const y of [0.15, 0.9]) {
      if (frWide.inside(i * SIZE + (a / 6 - 0.5) * SIZE, LAB_DIMS.base + y, j * SIZE + (b / 6 - 0.5) * SIZE)) { vis = true; break; }
    }
    if (!vis) continue;
    const d = Math.hypot(i * SIZE - fr.eye[0], j * SIZE - fr.eye[2]);
    tiles.push({ i, j, M: tileMatrix(i, j, SIZE), far: d > (opts.farLod ?? 5.2) });
  }
  let copied = 0;
  const extend = (B) => {
    // the block's batches as built so far are the plot template
    const tmpl = {};
    for (const k in B) if (!B[k].empty) tmpl[k] = B[k].mesh();
    for (const t of tiles) for (const k in tmpl) {
      if (t.far && FAR_SKIP.has(k)) continue;   // far plots: the interior fittings are hidden behind the walls anyway
      const acc = newAcc();
      copied += appendMesh(acc, tmpl[k], t.M, keep);
      accIntoBatch(B[k], acc);
    }
  };
  const tTiles0 = performance.now();
  const lab = createLab(engine, scene, { seed: opts.seed, steam: opts.steam, field: opts.field, autoUpdate: opts.autoUpdate, extended: true, extend });
  const tBlock = performance.now();

  // still copies of the moving parts on every plot in view
  const items = [];
  const add = (m, mat, tr) => { const it = scene.add(m, mat, tr); items.push(it); return it; };
  const P = lab.parts;
  const groups = [
    [P.reels, P.reels[0]?.material], [P.arm, P.arm[0]?.material], [[P.core], { ...P.core.material, emissiveStrength: 8 }],
    [P.rings, { ...P.rings[0].material, emissiveStrength: 5 }], [[P.dish], P.dish.material], [[P.mast], P.mast.material], [P.fans, P.fans[0]?.material],
    [[P.beacon], { ...P.beacon.material, emissiveStrength: 1.2 }],
  ];
  let partVerts = 0;
  for (const [its, mat] of groups) {
    if (!its.length || !mat) continue;
    const acc = newAcc();
    for (const t of tiles) for (const it of its) if (!t.far) partVerts += appendMesh(acc, it.mesh, M4.multiply(t.M, it.world()), keep);
    if (acc.I.length) add(accMesh(acc), { ...mat });
  }
  const tParts = performance.now();
  const ground = buildGround(fr, opts);
  add(ground, { color: '#FFFFFF', roughness: 0.9, specular: 0.45, castShadow: false }, { position: [0, LAB_DIMS.base, 0] });
  const tGround = performance.now();

  // outline of the original footprint (lying on the ground, above the paving)
  const line = add(outlineMesh({ y: (x, z) => LAB_DIMS.base + LI.groundHeight(x, z), lift: 0.017 }), { ...OUTLINE_MAT }, {});
  line.visible = !!opts.outline;
  const setOutline = (on) => { line.visible = !!on; scene.changed(); };

  const prevFit = scene.shadow.fit;
  scene.shadow.fit = opts.shadowFit || { center: [-0.3, 0.4, -0.3], radius: 3.6 };

  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    for (const it of items) scene.remove(it);
    scene.shadow.fit = prevFit;
    lab.dispose();
    scene.changed();
  };
  const vc = (m) => m.positions.length / 3;
  const labVerts = lab.items.reduce((s, it) => s + vc(it.mesh), 0);
  const tEnd = performance.now();
  const stats = {
    buildMs: Math.round(tEnd - t0),
    phases: { block: Math.round(tBlock - tTiles0), parts: Math.round(tParts - tBlock), ground: Math.round(tGround - tParts) },
    plots: tiles.map((t) => `${t.i},${t.j}`), copiedVertices: copied, partVertices: partVerts, ground: vc(ground),
    vertices: labVerts + items.reduce((s, it) => s + (it === line ? 0 : vc(it.mesh)), 0),
  };
  return { update: lab.update, onPointer: lab.onPointer, dispose, ready: lab.ready, stats, camera: { ...camOpt }, viewport: LAB_EXT_VIEWPORT, lab, items, setOutline };
}
