// Civilight 3D prototype — shared helpers for the "extended block" backgrounds (scenes/*-extended.js).
// Distilled from scenes/coast-extended.js (the reference): block-aligned grids that grow outward, wedge culling to the
// camera's horizontal view, dart-throwing scatter at a given density, a camera from eye/target, the dashed outline of
// the original footprint, and shader/pipeline compile helpers that report into E.gpuErrors.
// Pure helpers (no GPU) except makeOutline / compile / makePipe.

import * as E from '../engine.js';

export const cl = (x) => Math.max(0, Math.min(1, x));
export const sm = (a, b, x) => { const t = cl((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** Rounded-square footprint signed distance (> 0 outside). */
export function rrSdf(x, z, hw, hd, r) {
  const qx = Math.abs(x) - (hw - r), qz = Math.abs(z) - (hd - r);
  return Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - r;
}

/** Plain mesh from arrays. */
export function rawMesh(P, N, U, C, I) {
  const m = { positions: P instanceof Float32Array ? P : new Float32Array(P), normals: N instanceof Float32Array ? N : new Float32Array(N),
    uvs: U instanceof Float32Array ? U : new Float32Array(U), colors: C instanceof Float32Array ? C : new Float32Array(C),
    indices: I instanceof Uint32Array ? I : new Uint32Array(I) };
  m.bounds = E.computeBounds(m.positions);
  return m;
}

/** Deterministic per-cell random in [0, 1). */
export function hash3(a, b, c = 0) {
  let h = (Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263) + Math.imul(c | 0, 2147483647)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
/** A small seeded generator (mulberry32) for per-cell sequences. */
export function rng32(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/**
 * Axis coordinates: the block's own grid lines (-hw + i·dx, i = 0..n) for `fine` cells past each border, then cells
 * growing by `ratio` up to maxDist (both directions).
 */
export function axisCoords({ width, n, fine = 200, ratio = 1.03, maxDist = 400 }) {
  const dx = width / n, hw = width / 2, h = n / 2;
  const pos = [];
  for (let u = 0; u <= h + fine; u++) pos.push(-hw + (u + h) * dx);
  let st = dx;
  while (pos[pos.length - 1] < maxDist) { st *= ratio; pos.push(pos[pos.length - 1] + st); }
  const neg = [];
  for (let u = 1; u <= h + fine; u++) neg.push(-hw + (h - u) * dx);
  st = dx;
  while (neg[neg.length - 1] > -maxDist) { st *= ratio; neg.push(neg[neg.length - 1] - st); }
  return Float64Array.from([...neg.reverse(), ...pos.slice(0)]).filter((v, i, a) => i === 0 || v > a[i - 1]);
}

/** Eye and horizontal frame of OrbitCamera options. */
export function camFrame(cam) {
  const p = cam.pitch, y = cam.yaw, d = cam.distance, t = cam.target;
  const eye = [t[0] + d * Math.cos(p) * Math.sin(y), t[1] + d * Math.sin(p), t[2] + d * Math.cos(p) * Math.cos(y)];
  return { eye, fwd: [-Math.sin(y), -Math.cos(y)], right: [Math.cos(y), -Math.sin(y)] };
}

/** OrbitCamera options from an eye position, a look-at target and a vertical fov (degrees). */
export function cameraFromEye(eye, target, fov = 50, extra = {}) {
  const dx = eye[0] - target[0], dy = eye[1] - target[1], dz = eye[2] - target[2];
  const distance = Math.hypot(dx, dy, dz);
  return { target: [...target], yaw: Math.atan2(dx, dz), pitch: Math.asin(dy / distance), distance, fov, near: 0.05, far: 2000,
    minPitch: -0.3, maxPitch: 1.4, minDistance: 0.5, maxDistance: 40, ...extra };
}

/** Is the horizontal direction from the eye to (x, z) inside the view wedge (lim radians either side) or near the eye. */
export function inWedge(cam, lim, nearR = 1.2) {
  const { eye, fwd, right } = camFrame(cam);
  return (x, z) => {
    const dx = x - eye[0], dz = z - eye[2];
    if (dx * dx + dz * dz < nearR * nearR) return true;
    return Math.abs(Math.atan2(dx * right[0] + dz * right[1], dx * fwd[0] + dz * fwd[1])) <= lim;
  };
}

/** Per-quad keep test against the camera's horizontal wedge (lim radians either side) — conservative. */
export function wedge(xs, zs, cam, lim, nearR2 = 20) {
  const { eye, fwd, right } = camFrame(cam);
  const NX = xs.length, NZ = zs.length, ang = new Float32Array(NX * NZ), near = new Uint8Array(NX * NZ);
  for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) {
    const dx = xs[i] - eye[0], dz = zs[j] - eye[2], k = j * NX + i;
    ang[k] = Math.atan2(dx * right[0] + dz * right[1], dx * fwd[0] + dz * fwd[1]);
    near[k] = dx * dx + dz * dz < nearR2 ? 1 : 0;
  }
  return (i, j) => {
    const a = j * NX + i, b = a + 1, c = a + NX + 1, d = a + NX;
    if (near[a] | near[b] | near[c] | near[d]) return true;
    const mn = Math.min(ang[a], ang[b], ang[c], ang[d]), mx = Math.max(ang[a], ang[b], ang[c], ang[d]);
    return mx - mn < Math.PI && mx >= -lim && mn <= lim;
  };
}

/**
 * A culled grid mesh over xs × zs: keepQuad(i, j) (after the wedge), vertex(x, z, i, j) → {y, n?, c, u?} (y absolute);
 * normals from central differences of y when the vertex does not give one. dropQuad(ys of 4 corners) optional.
 */
export function gridMesh(xs, zs, cam, lim, { height, vertex, dropQuad, nearR2 = 20 }) {
  const NX = xs.length, NZ = zs.length, NN = NX * NZ;
  const keep = wedge(xs, zs, cam, lim, nearR2);
  const kq = new Uint8Array((NX - 1) * (NZ - 1)), need = new Uint8Array(NN), used = new Int32Array(NN).fill(-1);
  for (let j = 0; j < NZ - 1; j++) for (let i = 0; i < NX - 1; i++) if (keep(i, j)) {
    kq[j * (NX - 1) + i] = 1;
    const a = j * NX + i;
    used[a] = used[a + 1] = used[a + NX] = used[a + NX + 1] = 0;
  }
  for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) if (used[j * NX + i] === 0)
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const ii = i + a, jj = j + b; if (ii >= 0 && jj >= 0 && ii < NX && jj < NZ) need[jj * NX + ii] = 1; }
  const H = new Float32Array(NN);
  for (let k = 0; k < NN; k++) if (need[k]) H[k] = height(xs[k % NX], zs[(k / NX) | 0]);
  let nq = 0;
  for (let j = 0; j < NZ - 1; j++) for (let i = 0; i < NX - 1; i++) {
    const q = j * (NX - 1) + i; if (!kq[q]) continue;
    const a = j * NX + i;
    if (dropQuad && dropQuad(H[a], H[a + 1], H[a + NX], H[a + NX + 1], xs[i], zs[j])) kq[q] = 0; else nq++;
  }
  used.fill(-1);
  for (let j = 0; j < NZ - 1; j++) for (let i = 0; i < NX - 1; i++) if (kq[j * (NX - 1) + i]) { const a = j * NX + i; used[a] = used[a + 1] = used[a + NX] = used[a + NX + 1] = 0; }
  let nv = 0;
  for (let k = 0; k < NN; k++) if (used[k] === 0) used[k] = nv++;
  const P = new Float32Array(nv * 3), Nn = new Float32Array(nv * 3), U = new Float32Array(nv * 2), C = new Float32Array(nv * 3);
  for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) {
    const k = j * NX + i, v = used[k]; if (v < 0) continue;
    const x = xs[i], z = zs[j], y = H[k];
    const il = Math.max(0, i - 1), ir = Math.min(NX - 1, i + 1), jd = Math.max(0, j - 1), ju = Math.min(NZ - 1, j + 1);
    const hx = (H[j * NX + ir] - H[j * NX + il]) / (xs[ir] - xs[il]), hz = (H[ju * NX + i] - H[jd * NX + i]) / (zs[ju] - zs[jd]);
    const cell = Math.max(xs[ir] - xs[i] || xs[i] - xs[il], zs[ju] - zs[j] || zs[j] - zs[jd]);
    const o = vertex(x, z, y, E.vec3.norm([-hx, 1, -hz]), cell, i, j) || {};
    const n = o.n || E.vec3.norm([-hx, 1, -hz]);
    P[v * 3] = x; P[v * 3 + 1] = o.y ?? y; P[v * 3 + 2] = z;
    Nn[v * 3] = n[0]; Nn[v * 3 + 1] = n[1]; Nn[v * 3 + 2] = n[2];
    const c = o.c || [1, 1, 1];
    C[v * 3] = c[0]; C[v * 3 + 1] = c[1]; C[v * 3 + 2] = c[2];
    U[v * 2] = o.u ? o.u[0] : cell; U[v * 2 + 1] = o.u ? o.u[1] : 0;
  }
  const I = new Uint32Array(nq * 6);
  let t = 0;
  for (let j = 0; j < NZ - 1; j++) for (let i = 0; i < NX - 1; i++) if (kq[j * (NX - 1) + i]) {
    const a = used[j * NX + i], b = used[j * NX + i + 1], c = used[(j + 1) * NX + i + 1], d = used[(j + 1) * NX + i];
    I[t++] = a; I[t++] = c; I[t++] = b; I[t++] = a; I[t++] = d; I[t++] = c;
  }
  return rawMesh(P, Nn, U, C, I);
}

/**
 * Dart-throwing over the ground around the eye (square of half size `reach`, kept to the view wedge + a near disc):
 * fn(x, z, d (horizontal distance to the eye), rnd) is called for `density` candidates per unit².
 */
export function scatter(cam, lim, seed, reach, density, fn) {
  const rnd = E.makeNoise(seed).rand;
  const { eye, fwd, right } = camFrame(cam);
  const S = reach, N = Math.round(density * (2 * S) * (2 * S));
  for (let k = 0; k < N; k++) {
    const x = eye[0] + (rnd() * 2 - 1) * S, z = eye[2] + (rnd() * 2 - 1) * S;
    const dxe = x - eye[0], dze = z - eye[2], d = Math.hypot(dxe, dze);
    if (d > S) continue;
    const a = Math.atan2(dxe * right[0] + dze * right[1], dxe * fwd[0] + dze * fwd[1]);
    if (Math.abs(a) > lim && d > 1.2) continue;
    fn(x, z, d, rnd);
  }
}

// ───────────────────────────── shader helpers ─────────────────────────────
export function shaderTools(engine, tag) {
  const dev = engine.device;
  const report = (m) => { E.gpuErrors.push(tag + ': ' + m); console.error('[' + tag + '] ' + m); };
  const compile = async (label, code) => {
    const mod = dev.createShaderModule({ label, code });
    const info = await mod.getCompilationInfo();
    let bad = false;
    for (const m of info.messages) { const s = `${label} wgsl ${m.type} L${m.lineNum}:${m.linePos} ${m.message}`; if (m.type === 'error') { bad = true; report(s); } else console.warn('[' + tag + '] ' + s); }
    return bad ? null : mod;
  };
  const makePipe = async (label, desc) => {
    dev.pushErrorScope('validation');
    let p = null;
    try { p = await dev.createRenderPipelineAsync({ label, ...desc }); } catch (e) { report(label + ' pipeline ' + (e.message || e)); }
    const err = await dev.popErrorScope();
    if (err) { report(label + ' pipeline ' + err.message); return null; }
    return p;
  };
  const drawMesh = (p, m) => { const g = engine.upload(m); p.setVertexBuffer(0, g.vb); p.setIndexBuffer(g.ib, 'uint32'); p.drawIndexed(g.count); };
  return { report, compile, makePipe, drawMesh };
}

// ───────────────────────────── dashed outline of the original footprint ─────────────────────────────
const LINE_WGSL = /* wgsl */`
@group(1) @binding(0) var<uniform> LU: vec4f;   // on, dash length, 0, 0
struct OOut { @builtin(position) pos: vec4f, @location(0) u: vec2f };
@vertex fn vs_line(@location(0) p: vec3f, @location(1) n: vec3f, @location(2) uv: vec2f, @location(3) col: vec3f) -> OOut {
  var o: OOut;
  o.pos = F.viewProj * vec4f(p, 1.0);
  o.u = uv;
  return o;
}
@fragment fn fs_line(v: OOut) -> @location(0) vec4f {
  let d = fract(v.u.x / LU.y);
  let aa = 0.06;
  let dash = smoothstep(0.0, aa, d) * (1.0 - smoothstep(0.55, 0.55 + aa, d));
  let edge = 1.0 - smoothstep(0.55, 1.0, abs(v.u.y));
  let a = dash * edge * LU.x;
  return vec4f(vec3f(1.0, 0.97, 0.9) * 1.6 * a, a);
}
`;
/** Ribbon along the rounded-square border, lying at yAt(x, z) (absolute y). uv = (arc length, ±1). */
export function outlineMesh(hw, r, yAt, w = 0.009, M = 720) {
  const P = [], N = [], U = [], C = [], I = [];
  const straight = 2 * (hw - r), arc = (Math.PI / 2) * r, per = 4 * (straight + arc);
  for (let k = 0; k < M; k++) {
    let s = (k / M) * per;
    const side = Math.floor(s / (straight + arc)); s -= side * (straight + arc);
    let lx, lz, nx2, nz2;
    if (s < straight) { lx = -(hw - r) + s; lz = hw; nx2 = 0; nz2 = 1; }
    else { const a = (s - straight) / r; lx = (hw - r) + Math.sin(a) * r; lz = (hw - r) + Math.cos(a) * r; nx2 = Math.sin(a); nz2 = Math.cos(a); }
    const ca = Math.cos(-side * Math.PI / 2), sa = Math.sin(-side * Math.PI / 2);
    const x = lx * ca - lz * sa, z = lz * ca + lx * sa, nx = nx2 * ca - nz2 * sa, nz = nz2 * ca + nx2 * sa;
    for (const o of [-1, 1]) {
      const px = x + nx * w * o, pz = z + nz * w * o;
      P.push(px, yAt(px, pz), pz); N.push(0, 1, 0); U.push((k / M) * per, o); C.push(1, 1, 1);
    }
  }
  for (let k = 0; k < M; k++) { const a = k * 2, b = ((k + 1) % M) * 2; I.push(a, b, b + 1, a, b + 1, a + 1); }
  return rawMesh(P, N, U, C, I);
}
/**
 * A drawable dashed outline (transparent pass, depth-tested, drawn on top of the ground it lies on).
 * Returns { ready, draw(pass, ctx), set(on), on, dispose }.
 */
export function makeOutline(engine, mesh, { on = false, dash = 0.09, depthTest = true } = {}) {
  const dev = engine.device, T = shaderTools(engine, 'outline');
  const ub = dev.createBuffer({ label: 'outline-u', size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const st = { on: !!on };
  const write = () => dev.queue.writeBuffer(ub, 0, new Float32Array([st.on ? 1 : 0, dash, 0, 0]));
  write();
  const lay = dev.createBindGroupLayout({ entries: [{ binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } }] });
  const bg = dev.createBindGroup({ layout: lay, entries: [{ binding: 0, resource: { buffer: ub } }] });
  let pipe = null;
  const ready = (async () => {
    const mod = await T.compile('ext-outline', E.WGSL.frame + LINE_WGSL);
    if (!mod) return false;
    pipe = await T.makePipe('ext-outline', {
      layout: dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.frame, lay, engine.layouts.trans] }),
      vertex: { module: mod, entryPoint: 'vs_line', buffers: [E.VERTEX_LAYOUT] },
      fragment: { module: mod, entryPoint: 'fs_line', targets: [{ format: engine.formats.color,
        blend: { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' } } }] },
      primitive: { cullMode: 'none' }, depthStencil: { format: engine.formats.depth, depthWriteEnabled: false, depthCompare: depthTest ? 'less' : 'always' },
      multisample: { count: engine.formats.sampleCount } });
    return !!pipe;
  })();
  return {
    ready,
    get on() { return st.on; },
    set(v) { st.on = !!v; write(); },
    draw(pass, ctx) {
      if (!pipe || !st.on) return;
      pass.setPipeline(pipe); pass.setBindGroup(0, ctx.bindGroups.frame); pass.setBindGroup(1, bg); pass.setBindGroup(2, ctx.bindGroups.trans);
      T.drawMesh(pass, mesh);
    },
    dispose() { ub.destroy(); },
  };
}
