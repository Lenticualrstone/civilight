// Civilight 3D prototype — "황금사막" EXTENDED: the golden-desert BLOCK (scenes/desert-gold.js) kept exactly as the
// centre of a dune sea that continues outward (full-bleed square background, no block).
//
// What is the same as the block (built by createDesertGold itself, extended mode):
//   seed, wind direction, the dune function (makeDunes), the baked sand colour rule (makeSandColor), the block's
//   sandstone outcrops (same placement, same buildRock), palette, materials, sun / ambient, the granular sand shader
//   (grain speckle, glints, per-pixel wind ripples, grain-flow streaks, subsurface glow) and the blown sand
//   (createSandWind: saltation streaks, spindrift off the crests, dust sheets, gust waves) — one direction of wind.
// What is switched off: the side cut and bottom cap, the floor with its contact shadow, the hidden proxy surface
//   (the sand surface itself casts the dune shadows instead).
// What is added around it:
//   • one sand grid aligned with the block's own grid (the same grid lines and the same vertices, colours and
//     normals inside the footprint), continued outward with geometrically growing cells; outside the footprint the
//     same dune function is evaluated with three extensions that all ramp in from zero at the old border:
//     dunes growing taller away from the block, softer brinks where cells grow, and a rising dune sea behind it
//     (a draa ridge with the dunes riding on it, flanks rising on both sides) that closes the back of the view;
//   • more sandstone outcrops of the block's kind (buildRock), at the block's density in patches, a few buttes
//     standing out of the dune wall behind;
//   • the blown sand over the whole visible area (the same generator, the block's particle density);
//   • warm dust haze (engine fog) for depth.
//
//   import { createDesertGoldExtended } from './scenes/desert-gold-extended.js';
//   const x = createDesertGoldExtended(engine, scene, {});
//   const cam = new E.OrbitCamera({ ...x.camera, mode: 'tilt', tiltDeg: 1.5 });
//   const vp = engine.addViewport({ element, scene, camera: cam, ...x.viewport });
//   x.onPointer(e, vp)   // a tap sends a gust through the blown sand
//   x.setOutline(true)   // dashed outline of the original block footprint
//   x.dispose();
//
// The sand grid is culled to the camera's horizontal view wedge (+ margin), so use mode 'tilt' or keep orbiting small.
// Hooks (scene.update / onShadow / onOpaque / onTransparent) are chained and restored by dispose.
// The helpers at the bottom (extCamera, axisCoords, wedge, gridMesh, outline…) are shared by the other
// desert / canyon extensions (desert-black-extended.js, mesa-canyon-extended.js).

import * as E from '../engine.js';
import { createDesertGold, DESERT_GOLD_DIMS, DESERT_GOLD_ENV, _desertGoldInternal as DG } from './desert-gold.js';

const V = E.vec3;
const cl = (x) => Math.max(0, Math.min(1, x));
const sm = (a, b, x) => { const t = cl((x - a) / (b - a)); return t * t * (3 - 2 * t); };

// ═════════════════════════════ shared helpers (exported) ═════════════════════════════
/**
 * OrbitCamera options for a square viewport looking at C: yaw as the block, the point C a little below the middle
 * (`block`, NDC), the horizon at `horizon` (NDC; > 1 = above the frame top, so no sky).
 * tan(pitch) = horizon · tan(fov / 2); the depression toward C = pitch + atan(-block · tan(fov / 2)).
 */
export function extCamera(C, { fov = 60, yaw = 0.62, horizon = 1.12, block = 0.2, distance = 2.3, near = 0.06, far = 400 } = {}) {
  const t = Math.tan((fov * Math.PI) / 360);
  const pitch = Math.atan(horizon * t), dep = pitch + Math.atan(-block * t);
  const eye = [C[0] + distance * Math.cos(dep) * Math.sin(yaw), C[1] + distance * Math.sin(dep), C[2] + distance * Math.cos(dep) * Math.cos(yaw)];
  const target = [eye[0] - distance * Math.cos(pitch) * Math.sin(yaw), eye[1] - distance * Math.sin(pitch), eye[2] - distance * Math.cos(pitch) * Math.cos(yaw)];
  return { target, yaw, pitch, distance, fov, near, far, minPitch: -0.2, maxPitch: 1.4, minDistance: 1, maxDistance: 12 };
}
/** Axis coordinates: the block's own grid lines (-hw + i·dx, i = 0..n) inside, then cells growing by `ratio`. */
export function axisCoords(hw, n, ratio, maxDist, maxCell = Infinity) {
  const dx = (2 * hw) / n, pos = [];
  for (let i = 0; i <= n; i++) pos.push(-hw + i * dx);
  let st = dx;
  while (pos[pos.length - 1] < maxDist) { st = Math.min(st * ratio, maxCell); pos.push(pos[pos.length - 1] + st); }
  const neg = [];
  st = dx;
  let x = -hw;
  while (x > -maxDist) { st = Math.min(st * ratio, maxCell); x -= st; neg.push(x); }
  return Float64Array.from([...neg.reverse(), ...pos]);
}
export function camFrame(cam) {
  const p = cam.pitch, y = cam.yaw, d = cam.distance, t = cam.target;
  const eye = [t[0] + d * Math.cos(p) * Math.sin(y), t[1] + d * Math.sin(p), t[2] + d * Math.cos(p) * Math.cos(y)];
  return { eye, fwd: [-Math.sin(y), -Math.cos(y)], right: [Math.cos(y), -Math.sin(y)] };
}
/** Per-quad keep test against the camera's horizontal wedge (lim radians either side) — conservative, with a near disc. */
export function wedge(xs, zs, cam, lim, nearR = 4.5) {
  const { eye, fwd, right } = camFrame(cam);
  const NX = xs.length, NZ = zs.length, ang = new Float32Array(NX * NZ), near = new Uint8Array(NX * NZ);
  for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) {
    const dx = xs[i] - eye[0], dz = zs[j] - eye[2], k = j * NX + i;
    ang[k] = Math.atan2(dx * right[0] + dz * right[1], dx * fwd[0] + dz * fwd[1]);
    // steep look-down: the bottom corners sit at wide angles close to the eye (but nothing behind the eye is seen)
    near[k] = dx * dx + dz * dz < nearR * nearR && dx * fwd[0] + dz * fwd[1] > -0.4 ? 1 : 0;
  }
  return (i, j) => {
    const a = j * NX + i, b = a + 1, c = a + NX + 1, d = a + NX;
    if (near[a] | near[b] | near[c] | near[d]) return true;
    const mn = Math.min(ang[a], ang[b], ang[c], ang[d]), mx = Math.max(ang[a], ang[b], ang[c], ang[d]);
    return mx - mn < Math.PI && mx >= -lim && mn <= lim;
  };
}
export function rawMesh(P, N, U, C, I) {
  const m = { positions: P instanceof Float32Array ? P : new Float32Array(P), normals: N instanceof Float32Array ? N : new Float32Array(N),
    uvs: U instanceof Float32Array ? U : new Float32Array(U), colors: C instanceof Float32Array ? C : new Float32Array(C), indices: I instanceof Uint32Array ? I : new Uint32Array(I) };
  m.bounds = E.computeBounds(m.positions);
  return m;
}
/**
 * A heightfield over the grid xs × zs, keeping only quads that pass keep(i, j).
 * vertex(x, z, i, j, cell, k) → { y, n: [3], uv: [2], c: [3] } fills each used vertex (cell = local cell size,
 * k = j · NX + i). pre(k, x, z, cell), if given, runs first for every used vertex and its 8 neighbours (cache heights
 * there and take normals from grid differences in vertex()).
 * Triangles wind counter-clockwise seen from above (normals up).
 */
export function gridMesh(xs, zs, keep, vertex, pre = null) {
  const NX = xs.length, NZ = zs.length, NN = NX * NZ;
  const kq = new Uint8Array((NX - 1) * (NZ - 1)), used = new Int32Array(NN).fill(-1);
  let nq = 0;
  for (let j = 0; j < NZ - 1; j++) for (let i = 0; i < NX - 1; i++) if (keep(i, j)) {
    kq[j * (NX - 1) + i] = 1; nq++;
    const a = j * NX + i;
    used[a] = used[a + 1] = used[a + NX] = used[a + NX + 1] = 0;
  }
  const cellAt = (i, j) => Math.max(xs[Math.min(NX - 1, i + 1)] - xs[Math.max(0, i - 1)], zs[Math.min(NZ - 1, j + 1)] - zs[Math.max(0, j - 1)]) * 0.5;
  if (pre) {
    const need = new Uint8Array(NN);
    for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) if (used[j * NX + i] === 0)
      for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const ii = i + a, jj = j + b; if (ii >= 0 && jj >= 0 && ii < NX && jj < NZ) need[jj * NX + ii] = 1; }
    for (let k = 0; k < NN; k++) if (need[k]) { const i = k % NX, j = (k / NX) | 0; pre(k, xs[i], zs[j], cellAt(i, j)); }
  }
  let nv = 0;
  for (let k = 0; k < NN; k++) if (used[k] === 0) used[k] = nv++;
  const P = new Float32Array(nv * 3), Nn = new Float32Array(nv * 3), U = new Float32Array(nv * 2), C = new Float32Array(nv * 3);
  for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) {
    const v = used[j * NX + i]; if (v < 0) continue;
    const o = vertex(xs[i], zs[j], i, j, cellAt(i, j), j * NX + i);
    P[v * 3] = xs[i]; P[v * 3 + 1] = o.y; P[v * 3 + 2] = zs[j];
    Nn[v * 3] = o.n[0]; Nn[v * 3 + 1] = o.n[1]; Nn[v * 3 + 2] = o.n[2];
    U[v * 2] = o.uv[0]; U[v * 2 + 1] = o.uv[1];
    C[v * 3] = o.c[0]; C[v * 3 + 1] = o.c[1]; C[v * 3 + 2] = o.c[2];
  }
  const I = new Uint32Array(nq * 6);
  let t = 0;
  for (let j = 0; j < NZ - 1; j++) for (let i = 0; i < NX - 1; i++) if (kq[j * (NX - 1) + i]) {
    const a = used[j * NX + i], b = used[j * NX + i + 1], c = used[(j + 1) * NX + i + 1], d = used[(j + 1) * NX + i];
    I[t++] = a; I[t++] = c; I[t++] = b; I[t++] = a; I[t++] = d; I[t++] = c;
  }
  return rawMesh(P, Nn, U, C, I);
}
/** Dart throwing over the visible ground (camera wedge, within `reach` of the eye): fn(x, z, d, rnd). */
export function scatter(cam, lim, seed, reach, candidates, fn) {
  const rnd = E.makeNoise(seed).rand;
  const { eye, fwd, right } = camFrame(cam);
  const S = reach, N = Math.round(candidates * (2 * S) * (2 * S));
  for (let k = 0; k < N; k++) {
    const x = eye[0] + (rnd() * 2 - 1) * S, z = eye[2] + (rnd() * 2 - 1) * S;
    const dxe = x - eye[0], dze = z - eye[2], d = Math.hypot(dxe, dze);
    if (d > S) continue;
    const a = Math.atan2(dxe * right[0] + dze * right[1], dxe * fwd[0] + dze * fwd[1]);
    if (Math.abs(a) > lim && d > 1.6) continue;
    fn(x, z, d, rnd);
  }
}
export function rrSdf(x, z, hw, hd, r) {
  const qx = Math.abs(x) - (hw - r), qz = Math.abs(z) - (hd - r);
  return Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - r;
}

const OUTLINE_WGSL = /* wgsl */`
struct OOut { @builtin(position) pos: vec4f, @location(0) u: vec2f };
@vertex fn vs_line(@location(0) p: vec3f, @location(1) n: vec3f, @location(2) uv: vec2f, @location(3) col: vec3f) -> OOut {
  var o: OOut;
  o.pos = F.viewProj * vec4f(p, 1.0);
  o.u = uv;
  return o;
}
@fragment fn fs_line(v: OOut) -> @location(0) vec4f {
  let d = fract(v.u.x / 0.09);
  let aa = 0.06;
  let dash = smoothstep(0.0, aa, d) * (1.0 - smoothstep(0.55, 0.55 + aa, d));
  let edge = 1.0 - smoothstep(0.55, 1.0, abs(v.u.y));
  let a = dash * edge;
  return vec4f(vec3f(1.0, 0.97, 0.9) * 1.6 * a, a);
}
`;
/**
 * Dashed outline of the original rounded-square footprint, a ribbon lying on the ground (yAt(x, z) world y).
 * Returns { ready, draw(ctx) (inside onTransparent), mesh }.
 */
export function createOutline(engine, { hw, r, yAt, width = 0.009, label = 'ext-outline' }) {
  const P = [], N = [], U = [], C = [], I = [];
  const straight = 2 * (hw - r), arc = (Math.PI / 2) * r, per = 4 * (straight + arc), M = 720;
  for (let k = 0; k < M; k++) {
    let s = (k / M) * per;
    const side = Math.floor(s / (straight + arc)); s -= side * (straight + arc);
    let lx, lz, nx2, nz2;
    if (s < straight) { lx = -(hw - r) + s; lz = hw; nx2 = 0; nz2 = 1; }
    else { const a = (s - straight) / r; lx = (hw - r) + Math.sin(a) * r; lz = (hw - r) + Math.cos(a) * r; nx2 = Math.sin(a); nz2 = Math.cos(a); }
    const ca = Math.cos(-side * Math.PI / 2), sa = Math.sin(-side * Math.PI / 2);
    const x = lx * ca - lz * sa, z = lz * ca + lx * sa, nx = nx2 * ca - nz2 * sa, nz = nz2 * ca + nx2 * sa;
    for (const o of [-1, 1]) {
      const px = x + nx * width * o, pz = z + nz * width * o;
      P.push(px, yAt(px, pz) + 0.006, pz); N.push(0, 1, 0); U.push((k / M) * per, o); C.push(1, 1, 1);
    }
  }
  for (let k = 0; k < M; k++) { const a = k * 2, b = ((k + 1) % M) * 2; I.push(a, b, b + 1, a, b + 1, a + 1); }
  const mesh = rawMesh(P, N, U, C, I);
  const dev = engine.device;
  let pipe = null;
  const ready = (async () => {
    const m = dev.createShaderModule({ label, code: E.WGSL.frame + OUTLINE_WGSL });
    const info = await m.getCompilationInfo();
    for (const x of info.messages) if (x.type === 'error') { const s = `${label} wgsl L${x.lineNum}:${x.linePos} ${x.message}`; E.gpuErrors.push(s); console.error(s); return false; }
    dev.pushErrorScope('validation');
    try {
      pipe = await dev.createRenderPipelineAsync({ label, layout: dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.frame] }),
        vertex: { module: m, entryPoint: 'vs_line', buffers: [E.VERTEX_LAYOUT] },
        fragment: { module: m, entryPoint: 'fs_line', targets: [{ format: engine.formats.color,
          blend: { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' } } }] },
        primitive: { cullMode: 'none' }, depthStencil: { format: engine.formats.depth, depthWriteEnabled: false, depthCompare: 'less' },
        multisample: { count: engine.formats.sampleCount } });
    } catch (e) { E.gpuErrors.push(label + ' ' + e.message); console.error(e); }
    const err = await dev.popErrorScope();
    if (err) { E.gpuErrors.push(label + ' ' + err.message); console.error(err.message); pipe = null; }
    return !!pipe;
  })();
  const draw = (ctx) => {
    if (!pipe) return;
    const p = ctx.pass, g = engine.upload(mesh);
    p.setPipeline(pipe); p.setBindGroup(0, ctx.bindGroups.frame);
    p.setVertexBuffer(0, g.vb); p.setIndexBuffer(g.ib, 'uint32'); p.drawIndexed(g.count);
  };
  return { ready, draw, mesh };
}
/** Spatial hash of discs {x, z, rad}: near(x, z, R) → candidates whose centre lies within R + cellSize. */
export function discHash(list, cs = 0.5) {
  const g = new Map(), key = (i, j) => i * 73856093 ^ j * 19349663;
  for (const q of list) { const k = key(Math.floor(q.x / cs), Math.floor(q.z / cs)); if (!g.has(k)) g.set(k, []); g.get(k).push(q); }
  const near = (x, z, R) => {
    const out = [], n = Math.ceil(R / cs), ci = Math.floor(x / cs), cj = Math.floor(z / cs);
    for (let j = cj - n; j <= cj + n; j++) for (let i = ci - n; i <= ci + n; i++) { const a = g.get(key(i, j)); if (a) out.push(...a); }
    return out;
  };
  return { near, add: (q) => { const k = key(Math.floor(q.x / cs), Math.floor(q.z / cs)); if (!g.has(k)) g.set(k, []); g.get(k).push(q); } };
}

// ═════════════════════════════ golden desert ═════════════════════════════
const D = DESERT_GOLD_DIMS;
const HW = D.slab.width / 2, HR = D.slab.radius;
const YAW = 0.62;   // the block's viewing yaw

/** Camera for the extended golden desert (square viewport). */
export function desertGoldExtendedCamera(o = {}) {
  return extCamera([0, D.base + D.trough + 0.1, 0], { fov: 58, yaw: YAW, horizon: 0.8, block: 0.1, distance: 2.9, ...o });
}
export const DESERT_GOLD_EXT_CAMERA = desertGoldExtendedCamera();
export const DESERT_GOLD_EXT_VIEWPORT = { radius: 0 };

/**
 * The block's dune field continued past the footprint. Inside the footprint (and on its border) sample === the
 * block's dunes.sample exactly; outside, the extensions ramp in with smoothstep(distance outside).
 * sample(x, z, cell) → { y (above the slab bottom, incl. lift), lift, crest, plume, slip, s }.
 */
export function makeExtendedDunes(dunes, seed = 5) {
  const n = dunes.noise, n2 = E.makeNoise(seed + 977);
  const lam = D.wavelength, c = D.crestAt, W = dunes.W, S = dunes.S;
  const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
  const WP = 1.45, SP = 1.25;
  const cy = Math.cos(YAW), sy = Math.sin(YAW);
  const sdf = (x, z) => rrSdf(x, z, HW, HW, HR);
  /** the rising dune sea behind the block (and on its flanks), 0 near the block */
  const liftAt = (x, z, sd) => {
    const a = -(x * sy + z * cy), b = x * cy - z * sy;    // away from the camera / to its right
    const und = 0.75 + 0.25 * n2.fbm2(x * 0.22 + 4.1, z * 0.22 - 1.3, { octaves: 3 });
    // draa: one broad ridge whose sinuous crest runs across the view a few units behind the block
    const crestA = 5.6 + 0.9 * n2.fbm2(b * 0.16 + 2.2, 7.3, { octaves: 2 });
    const back = 2.3 * und * sm(1.4, crestA, a) * (1 - 0.35 * sm(crestA, crestA + 4, a));
    // flanks: the dune sea rises on both sides, so the upper corners are dunes too
    const side = 1.1 * und * sm(2.0, 5.5, Math.abs(b)) * sm(-1.5, 2.0, a);
    // further away still higher (no plain to the horizon)
    const far = 4.5 * sm(8, 22, a + 0.4 * Math.abs(b));
    return sm(0.25, 2.2, sd) * (back + side + far);
  };
  const sample = (x, z, cell = 0) => {
    const sd = sdf(x, z);
    if (sd <= 0) { const s = dunes.sample(x, z); s.lift = 0; return s; }
    const Wn = sm(0, 1.6, sd);
    const al = x * S[0] + z * S[1], ac = x * W[0] + z * W[1];
    const bow = 0.17 * Math.sin(al * 2.3 + 0.7) + 0.07 * Math.sin(al * 4.4 - 1.3 + ac * 0.9);
    const warp = 0.2 * n.fbm2(al * 0.75 + 3.1, ac * 0.45 + 1.7, { octaves: 3 });
    const u = ac / lam + bow + warp + 0.3;
    const f = u - Math.floor(u);
    const env = 0.5 + 0.5 * Math.exp(-((x + 0.08) ** 2 + (z + 0.12) ** 2) / 0.75);
    // dunes grow away from the block (a second hero dune here and there), in patches
    const grow = Wn * (0.55 * sm(0.4, 4.5, sd) + 0.45 * sm(-0.1, 0.5, n2.fbm2(x * 0.35 - 2.7, z * 0.35 + 6.1, { octaves: 3 })) * sm(0.3, 2, sd));
    const A = D.amp * env * (0.82 + 0.18 * n.fbm2(x * 1.2 + 5, z * 1.2 - 2, { octaves: 2 })) * (1 + 1.3 * grow);
    const w = f <= c ? Math.pow(f / c, WP) : 1 + WP * (f - c) / c;
    const p = f >= c ? Math.pow((1 - f) / (1 - c), SP) : 1 + SP * (c - f) / (1 - c);
    // brink rounding: the block's, softened where the cells grow (no staircase on coarse far cells)
    const kr = 0.07 + Wn * Math.max(0, cell * 1.6 / lam - 0.07) ;
    const s = Math.max(0, smin(w, p, kr));
    const slip = sm(c - 0.004, c + 0.02, f) * (1 - sm(0.94, 1.0, f));
    const dc = Math.abs(f - c) * lam;
    const big = sm(0.03, 0.09, A);
    const cw = 0.02 + Wn * Math.max(0, cell * 1.2 - 0.02);
    const crest = Math.exp(-((dc / cw) ** 2)) * big;
    const plume = Math.exp(-((dc / 0.06) ** 2)) * sm(0.05, 0.12, A);
    const lift = liftAt(x, z, sd);
    const y = D.trough + A * s + 0.005 * n.fbm2(x * 1.6 + 9, z * 1.6, { octaves: 2 }) + lift;
    return { y, crest, plume, slip, s, lift };
  };
  return { sample, height: (x, z) => sample(x, z).y, sdf, liftAt };
}

/** Outcrops beyond the block: the block's sandstone kind at the block's density, in patches; buttes in the dune wall. */
function placeRocks(ext, cam, lim, seed, blockRocks, o = {}) {
  const rn = E.makeNoise(seed + 610);
  const out = [];
  const hash = discHash(blockRocks.map((r) => ({ x: r.x, z: r.z, rad: r.rad })), 0.6);
  const free = (x, z, rad) => !hash.near(x, z, rad + 1.2).some((q) => Math.hypot(q.x - x, q.z - z) < (q.rad + rad) * 1.25 + 0.04);
  const cy = Math.cos(YAW), sy = Math.sin(YAW);
  const ground = (x, z, rad) => {
    const gc = ext.height(x, z);
    let g0 = gc;
    for (let a = 0; a < 12; a++) g0 = Math.min(g0, ext.height(x + Math.cos(a * 0.5236) * rad, z + Math.sin(a * 0.5236) * rad));
    return rad > 0.25 ? 0.5 * (g0 + gc) : g0;   // big outcrops on the dune wall sit deeper in the slope
  };
  const put = (x, z, rad, h) => {
    if (ext.sdf(x, z) < rad * 1.3 + 0.06 || !free(x, z, rad)) return null;
    // keep the line of sight behind the block's hero butte clear of other big rocks (it stays the one hero)
    const a = -(x * sy + z * cy), b = x * cy - z * sy;
    if (rad > 0.09 && Math.abs(b - 0.02) < 0.55 + 0.08 * a && a > 0.9 && a < 7) return null;
    const rk = { x, z, rad, h, g0: ground(x, z, rad), reach: rad * 0.95, i: 4 + out.length };
    out.push(rk); hash.add(rk);
    return rk;
  };
  const dens = o.rockDensity ?? 1;
  // the block: one butte with a smaller one and two low ledges on 5.3 unit² — rocky patches alternate with open sand
  scatter(cam, lim, seed + 611, o.reach ?? 12, 14, (x, z, d, rnd) => {
    const patch = sm(-0.15, 0.35, rn.fbm2(x * 0.42 + 1.7, z * 0.42 - 3.3, { octaves: 2 }));
    const fall = 1 / (1 + (d / 9) ** 2);
    const rate = 1.1 * dens * patch * fall;
    if (rnd() > rate / 14) return;
    const r = rnd();
    if (r < 0.12) {                                   // a butte like the block's hero outcrop, with a satellite
      const rad = 0.16 + 0.1 * rnd(), rk = put(x, z, rad, rad * (1.1 + 0.4 * rnd()));
      if (rk) { const a = rnd() * 6.283, rr = 0.06 + 0.06 * rnd(), dd = rad + rr + 0.08 + 0.1 * rnd(); put(x + Math.cos(a) * dd, z + Math.sin(a) * dd, rr, rr * (0.7 + 0.5 * rnd())); }
    } else if (r < 0.45) { const rad = 0.07 + 0.06 * rnd(); put(x, z, rad, rad * (0.5 + 0.4 * rnd())); }   // knobs
    else put(x, z, 0.045 + 0.035 * rnd(), 0.025 + 0.025 * rnd());                // low ledges
  });
  // a few big buttes standing out of the dune wall behind (the view's upper part)
  const rb = E.makeNoise(seed + 613).rand;
  for (let k = 0, placed = 0; k < 40 && placed < (o.buttes ?? 5); k++) {
    const a = 3.3 + 2.6 * rb(), b = (rb() * 2 - 1) * (0.8 + a * 0.5);
    const x = -a * sy + b * cy, z = -a * cy - b * sy;
    const rad = 0.26 + 0.24 * rb();
    if (put(x, z, rad, rad * (0.7 + 0.4 * rb()))) placed++;
  }
  return out;
}
function buildRocks(rocks, seed, pal, ext) {
  const rng = E.makeNoise(seed + 41);   // the block's rock noise
  const parts = [];
  for (const rk of rocks) {
    const top = ext.height(rk.x, rk.z);
    const m = DG.buildRock(rng, rk.i, rk.rad, rk.h + (rk.g0 < top ? top - rk.g0 : 0), pal);
    parts.push(E.transformMesh(m, E.mat4.trs([rk.x, D.base + rk.g0, rk.z], [0, rk.i * 1.7 + 0.4, 0], [1, 1, 1])));
  }
  return parts.length ? E.mergeMeshes(parts) : null;
}

/**
 * opts: seed (5), wind (-0.35), haze (1), sparkle (1), camera (partial desertGoldExtendedCamera args or OrbitCamera
 *       options: the grid is culled to its view wedge), outline (false), rockDensity (1), buttes (5),
 *       extent (60), ratio (1.0125), windCounts, dust ({color, fog}) — the haze colour and density (environment fog)
 * Returns { update, onPointer, dispose, ready, stats, camera, viewport, block, ext, setOutline(on), items }.
 */
export function createDesertGoldExtended(engine, scene, opts = {}) {
  const t0 = performance.now();
  const seed = opts.seed ?? 5;
  const camOpt = opts.camera && opts.camera.target ? { ...DESERT_GOLD_EXT_CAMERA, ...opts.camera } : desertGoldExtendedCamera(opts.camera || {});
  const lim = (camOpt.fov * Math.PI) / 360 + (opts.wedgeMargin ?? 0.2);
  const { eye } = camFrame(camOpt);
  const items = [];
  const add = (m, mat, tr) => { const it = scene.add(m, mat, tr); items.push(it); return it; };

  let ext = null, newRocks = [], terr = null;
  const timing = {};
  const block = createDesertGold(engine, scene, {
    extended: true, seed, wind: opts.wind, haze: opts.haze, sparkle: opts.sparkle, palette: opts.palette, environment: false,
    sandMesh: ({ dunes, pal, rockDefs }) => {
      const tb = performance.now();
      ext = makeExtendedDunes(dunes, seed);
      newRocks = placeRocks(ext, camOpt, lim, seed, rockDefs, opts);
      const tr = performance.now();
      // the same colour rule; contact darkening of the new rocks fades in outside the footprint (zero at the border)
      const color = DG.makeSandColor(dunes, pal, rockDefs);
      const all = discHash([...rockDefs.map((r) => ({ ...r, own: true })), ...newRocks], 0.5);
      const ao = (x, z, sd) => {
        let a = 1;
        for (const rk of all.near(x, z, 0.9)) {
          const d = Math.max(0, Math.hypot(x - rk.x, z - rk.z) - rk.reach);
          if (d > 0.4) continue;
          a *= 1 - (rk.own ? 0.38 : 0.38 * sm(0, 0.3, sd)) * Math.exp(-d / 0.045);
        }
        return a;
      };
      const xs = axisCoords(HW, D.nx, opts.ratio ?? 1.016, opts.extent ?? 60, 2.5);
      const keep = wedge(xs, xs, camOpt, lim, 4.2);
      const e0 = (2 * HW / D.nx) * 0.7, NX = xs.length, NN = NX * NX;
      // per grid point cache of the extended sample (outside the footprint): height, crest, slip, profile, lift
      const cY = new Float32Array(NN), cC = new Float32Array(NN), cS = new Float32Array(NN), cP = new Float32Array(NN), cL = new Float32Array(NN);
      const pre = (k, x, z, cell) => { const s = ext.sample(x, z, cell); cY[k] = s.y; cC[k] = s.crest; cS[k] = s.slip; cP[k] = s.s; cL[k] = s.lift; };
      terr = gridMesh(xs, xs, keep, (x, z, i, j, cell, k) => {
        const sd = ext.sdf(x, z);
        if (sd <= 1e-9) {
          // exactly the block's vertex (same grid line, same height, normal and colour)
          const s = dunes.sample(x, z), y = s.y;
          const n = V.norm([-(dunes.height(x + e0, z) - dunes.height(x - e0, z)) / (2 * e0), 1, -(dunes.height(x, z + e0) - dunes.height(x, z - e0)) / (2 * e0)]);
          return { y: D.base + y, n, uv: [s.crest, s.slip], c: color(x, z, s, y) };
        }
        let n;
        if (sd < 0.05) {   // next to the border: the block's own normal rule (function differences)
          const e = e0, h = (xx, zz) => ext.sample(xx, zz, cell).y;
          n = V.norm([-(h(x + e, z) - h(x - e, z)) / (2 * e), 1, -(h(x, z + e) - h(x, z - e)) / (2 * e)]);
        } else {           // grid differences of the cached heights
          const il = Math.max(0, i - 1), ir = Math.min(NX - 1, i + 1), jd = Math.max(0, j - 1), ju = Math.min(NX - 1, j + 1);
          n = V.norm([-(cY[j * NX + ir] - cY[j * NX + il]) / (xs[ir] - xs[il]), 1, -(cY[ju * NX + i] - cY[jd * NX + i]) / (xs[ju] - xs[jd])]);
        }
        const s = { y: cY[k], crest: cC[k], slip: cS[k], s: cP[k] };
        return { y: D.base + s.y, n, uv: [s.crest, s.slip], c: color(x, z, s, s.y - cL[k], ao(x, z, sd)) };
      }, (k, x, z, cell) => { if (ext.sdf(x, z) > 0) pre(k, x, z, cell); else { const s = dunes.sample(x, z); cY[k] = s.y; } });
      terr.grid = [xs.length, xs.length];
      timing.rocks = Math.round(tr - tb); timing.terrain = Math.round(performance.now() - tr);
      return terr;
    },
    windArea: ({ dunes }) => {
      // the block's particle density (per unit²) over the visible area in front of / around the block
      const R = opts.windRadius ?? 4.2, k = (2 * R) ** 2 / (D.slab.width * D.slab.depth) * 0.9;
      const fw = camFrame(camOpt).fwd, cx = eye[0] + fw[0] * (R + 0.6), cz = eye[2] + fw[1] * (R + 0.6);
      const crest = (x, z) => { const s = ext.sample(x, z); return Math.min(1, s.crest * 1.3) * Math.min(1, (s.y - s.lift - D.trough) / 0.09); };
      void dunes;
      return { cx, cz, hw: R, hd: R, r: 1.2, nh: 257, height: (x, z) => ext.sample(x, z).y, crest,
        counts: { salt: Math.round(2600 * k), plume: Math.round(2400 * k), sheet: Math.round(110 * k), ...(opts.windCounts || {}) }, tries: 4e6, crestMap: true };
    },
  });
  const tBlock = performance.now();
  const env = { ...DESERT_GOLD_ENV, fog: opts.dust?.fog ?? 0.045, fogColor: opts.dust?.color ?? '#6E4A34' };
  if (opts.environment !== false) scene.setEnvironment(env);

  const rockMesh = buildRocks(newRocks, seed, block.pal, ext);
  if (rockMesh) add(rockMesh, { color: '#FFFFFF', roughness: 0.86, specular: 0.5 });   // the block rocks' material
  const tRocks = performance.now();

  const prevFit = scene.shadow.fit;
  scene.shadow.fit = opts.shadowFit || ((vp) => ({ center: [eye[0] + camFrame(camOpt).fwd[0] * 3.2, 0.6, eye[2] + camFrame(camOpt).fwd[1] * 3.2], radius: 4.6 }));

  const outline = createOutline(engine, { hw: HW, r: HR, yAt: (x, z) => D.base + ext.height(x, z), label: 'desert-gold-ext-outline' });
  let showOutline = !!opts.outline, disposed = false;
  const prevT = scene.onTransparent;
  const onTransparent = (ctx) => { if (prevT) prevT(ctx); if (!disposed && showOutline) outline.draw(ctx); };
  scene.onTransparent = onTransparent;
  const ready = Promise.all([block.ready, outline.ready]).then(([a, b]) => !!(a && b) && !disposed);

  // a tap sends a gust through the blown sand (stronger, then easing back)
  let gust = 0, lastT = 0;
  const baseHaze = opts.haze ?? 1;
  const update = (t, dt) => {
    lastT = t;
    if (gust > 0.001) { gust *= Math.exp(-(dt || 0.016) * 1.1); block.setHaze(baseHaze * (1 + 0.9 * gust)); if (gust <= 0.001) block.setHaze(baseHaze); else queueMicrotask(() => !disposed && scene.changed()); }
  };
  const prevUpdate = scene.update;
  if (opts.autoUpdate !== false) scene.update = (t, dt) => { if (prevUpdate) prevUpdate(t, dt); update(t, dt); };
  const onPointer = (e, vp) => {
    if (disposed || !vp) return false;
    if (e.type === 'pointerdown') { gust = 1; scene.changed(); vp.invalidate?.(); }
    return false;   // never swallow the press (the camera still tilts)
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
  void lastT;

  const vc = (m) => m.positions.length / 3;
  const blockVerts = block.items.reduce((s, it) => s + vc(it.mesh), 0);
  const tEnd = performance.now();
  const stats = {
    buildMs: Math.round(tEnd - t0),
    phases: { blockAndTerrain: Math.round(tBlock - t0), ...timing, rockMesh: Math.round(tRocks - tBlock) },
    vertices: vc(terr) + (rockMesh ? vc(rockMesh) : 0) + blockVerts + block.wind.count * 6,
    terrain: vc(terr), terrainGrid: terr.grid, triangles: terr.indices.length / 3,
    rocks: newRocks.length, rockVertices: rockMesh ? vc(rockMesh) : 0, blockRockVertices: blockVerts,
    windParticles: block.wind.count,
  };
  return { update, onPointer, dispose, ready, stats, camera: { ...camOpt }, viewport: DESERT_GOLD_EXT_VIEWPORT, block, ext, items, setOutline };
}
