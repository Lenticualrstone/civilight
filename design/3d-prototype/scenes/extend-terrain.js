// Civilight 3D prototype — small shared helpers for the "extended block" backgrounds of the ice / mountain worlds
// (mountains-extended.js, glacier-extended.js, snowfield-extended.js). Techniques taken from coast-extended.js:
//   • axisCoords: the block's own grid lines inside (and a little past) the footprint, then cells growing outward;
//   • camFrame / wedge: cull grid quads to the camera's horizontal view wedge, with a generous near radius
//     (steep / low cameras otherwise show holes at the bottom corners);
//   • scatter: dart-throwing over the visible ground (wedge, within a reach of the eye);
//   • extCamera: OrbitCamera options from a look-at target, yaw, pitch, distance, fov;
//   • createOutline: dashed outline of the original block footprint (a ribbon lying on the surface), own pipeline,
//     chained onTransparent hook.

import * as E from '../engine.js';

export const cl = (x) => Math.max(0, Math.min(1, x));
export const sm = (a, b, x) => { const t = cl((x - a) / (b - a)); return t * t * (3 - 2 * t); };

export function rrSdf(x, z, hw, hd, r) {
  const qx = Math.abs(x) - (hw - r), qz = Math.abs(z) - (hd - r);
  return Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - r;
}

/** Axis coordinates: the block's grid lines (-hw + i·dx, i = 0..n) for |i - n/2| ≤ n/2 + uFine, then cells growing by `ratio`. */
export function axisCoords(width, n, uFine, ratio, maxDist) {
  const dx = width / n, hw = width / 2, h = n / 2;
  const pos = [];
  for (let u = 0; u <= h + uFine; u++) pos.push(-hw + (u + h) * dx);
  let st = dx;
  while (pos[pos.length - 1] < maxDist) { st *= ratio; pos.push(pos[pos.length - 1] + st); }
  const neg = [];
  for (let u = 1; u <= h + uFine; u++) neg.push(-hw + (h - u) * dx);
  st = dx;
  while (neg[neg.length - 1] > -maxDist) { st *= ratio; neg.push(neg[neg.length - 1] - st); }
  return Float64Array.from([...neg.reverse(), ...pos]);
}

export function camFrame(cam) {
  const p = cam.pitch, y = cam.yaw, d = cam.distance, t = cam.target;
  const eye = [t[0] + d * Math.cos(p) * Math.sin(y), t[1] + d * Math.sin(p), t[2] + d * Math.cos(p) * Math.cos(y)];
  return { eye, fwd: [-Math.sin(y), -Math.cos(y)], right: [Math.cos(y), -Math.sin(y)] };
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

/** Dart-throwing over the ground around the eye: fn(x, z, d, rnd) for candidates inside the wedge (or within 1.2 of the eye). */
export function scatter(cam, lim, seed, reach, candidates, fn) {
  const rnd = E.makeNoise(seed).rand;
  const { eye, fwd, right } = camFrame(cam);
  const S = reach, N = Math.round(candidates * (2 * S) * (2 * S));
  for (let k = 0; k < N; k++) {
    const x = eye[0] + (rnd() * 2 - 1) * S, z = eye[2] + (rnd() * 2 - 1) * S;
    const dxe = x - eye[0], dze = z - eye[2], d = Math.hypot(dxe, dze);
    if (d > S) continue;
    const a = Math.atan2(dxe * right[0] + dze * right[1], dxe * fwd[0] + dze * fwd[1]);
    if (Math.abs(a) > lim && d > 1.2) continue;
    if (fn(x, z, d, rnd) === false) return;
  }
}

/** OrbitCamera options: look at `target` from `yaw` (the block's), `pitch` above the horizontal, `distance`. */
export function extCamera({ target, yaw, pitch, distance, fov, near = 0.05, far = 600 }) {
  return { target: [...target], yaw, pitch, distance, fov, near, far, minPitch: -0.2, maxPitch: 1.4, minDistance: 1, maxDistance: 14 };
}

/** Grid mesh with per-vertex attributes; quads kept by keep(i, j), diagonal chosen by diag(i, j) (true: a–c). */
export function gridMesh(xs, zs, keep, vert, opts = {}) {
  const NX = xs.length, NZ = zs.length, NN = NX * NZ;
  const kq = new Uint8Array((NX - 1) * (NZ - 1)), used = new Int32Array(NN).fill(-1);
  let nq = 0;
  for (let j = 0; j < NZ - 1; j++) for (let i = 0; i < NX - 1; i++) if (keep(i, j)) {
    kq[j * (NX - 1) + i] = 1; nq++;
    const a = j * NX + i; used[a] = used[a + 1] = used[a + NX] = used[a + NX + 1] = 0;
  }
  let nv = 0;
  for (let k = 0; k < NN; k++) if (used[k] === 0) used[k] = nv++;
  const P = new Float32Array(nv * 3), N = new Float32Array(nv * 3), U = new Float32Array(nv * 2), C = new Float32Array(nv * 3);
  for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) {
    const v = used[j * NX + i]; if (v < 0) continue;
    vert(i, j, v, P, N, U, C);
  }
  const I = new Uint32Array(nq * 6);
  let t = 0;
  const Y = opts.heights;   // optional per-vertex heights (by v) for ridge-following diagonals
  for (let j = 0; j < NZ - 1; j++) for (let i = 0; i < NX - 1; i++) if (kq[j * (NX - 1) + i]) {
    const a = used[j * NX + i], b = used[j * NX + i + 1], c = used[(j + 1) * NX + i + 1], d = used[(j + 1) * NX + i];
    if (Y && Math.abs(Y[b] - Y[d]) < Math.abs(Y[a] - Y[c])) { I[t++] = a; I[t++] = d; I[t++] = b; I[t++] = b; I[t++] = d; I[t++] = c; }
    else { I[t++] = a; I[t++] = c; I[t++] = b; I[t++] = a; I[t++] = d; I[t++] = c; }
  }
  const m = { positions: P, normals: N, uvs: U, colors: C, indices: I };
  m.bounds = E.computeBounds(P);
  return m;
}

/** Ribbon along the rounded-square footprint at height y(x, z) (world), uv = (arc length, ±1). */
export function outlineRibbon(hw, r, yAt, w = 0.009) {
  const P = [], N = [], U = [], C = [], I = [];
  const straight = 2 * (hw - r), arc = (Math.PI / 2) * r, per = 4 * (straight + arc), M = 720;
  const pts = [];
  for (let k = 0; k < M; k++) {
    let s = (k / M) * per;
    const side = Math.floor(s / (straight + arc)); s -= side * (straight + arc);
    let lx, lz, nx2, nz2;
    if (s < straight) { lx = -(hw - r) + s; lz = hw; nx2 = 0; nz2 = 1; }
    else { const a = (s - straight) / r; lx = (hw - r) + Math.sin(a) * r; lz = (hw - r) + Math.cos(a) * r; nx2 = Math.sin(a); nz2 = Math.cos(a); }
    const ca = Math.cos(-side * Math.PI / 2), sa = Math.sin(-side * Math.PI / 2);
    pts.push([lx * ca - lz * sa, lz * ca + lx * sa, nx2 * ca - nz2 * sa, nz2 * ca + nx2 * sa, (k / M) * per]);
  }
  for (const [x, z, nx2, nz2, s] of pts) for (const o of [-1, 1]) {
    const px = x + nx2 * w * o, pz = z + nz2 * w * o;
    P.push(px, yAt(px, pz), pz); N.push(0, 1, 0); U.push(s, o); C.push(1, 1, 1);
  }
  for (let k = 0; k < M; k++) { const a = k * 2, b = ((k + 1) % M) * 2; I.push(a, b, b + 1, a, b + 1, a + 1); }
  const m = { positions: new Float32Array(P), normals: new Float32Array(N), uvs: new Float32Array(U), colors: new Float32Array(C), indices: new Uint32Array(I) };
  m.bounds = E.computeBounds(m.positions);
  return m;
}

const LINE_WGSL = /* wgsl */`
@group(1) @binding(0) var<uniform> LU: vec4f;   // on, 0, 0, 0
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
  let a = dash * edge * LU.x;
  return vec4f(vec3f(1.0, 0.97, 0.9) * 1.6 * a, a);
}
`;

/** Dashed footprint outline drawn at the end of the transparent pass (depth-tested, no depth write). */
export function createOutline(engine, scene, mesh, on = false, label = 'ext-outline') {
  const dev = engine.device;
  const ubuf = dev.createBuffer({ label, size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  let disposed = false, state = on ? 1 : 0, pipe = null;
  const writeU = () => { if (!disposed) dev.queue.writeBuffer(ubuf, 0, new Float32Array([state, 0, 0, 0])); };
  writeU();
  const lay = dev.createBindGroupLayout({ label, entries: [{ binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } }] });
  const bg = dev.createBindGroup({ layout: lay, entries: [{ binding: 0, resource: { buffer: ubuf } }] });
  const ready = (async () => {
    const mod = dev.createShaderModule({ label, code: E.WGSL.frame + E.WGSL.trans + LINE_WGSL });
    const info = await mod.getCompilationInfo();
    for (const m of info.messages) if (m.type === 'error') { E.gpuErrors.push(label + ' ' + m.message); console.error('[' + label + '] ' + m.message); return false; }
    dev.pushErrorScope('validation');
    let p = null;
    try {
      p = await dev.createRenderPipelineAsync({
        label, layout: dev.createPipelineLayout({ bindGroupLayouts: [engine.layouts.frame, lay, engine.layouts.trans] }),
        vertex: { module: mod, entryPoint: 'vs_line', buffers: [E.VERTEX_LAYOUT] },
        fragment: { module: mod, entryPoint: 'fs_line', targets: [{ format: engine.formats.color,
          blend: { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' } } }] },
        primitive: { cullMode: 'none' },
        depthStencil: { format: engine.formats.depth, depthWriteEnabled: false, depthCompare: 'less' },
        multisample: { count: engine.formats.sampleCount },
      });
    } catch (e) { E.gpuErrors.push(label + ' ' + (e.message || e)); console.error('[' + label + '] ' + (e.message || e)); }
    const err = await dev.popErrorScope();
    if (err) { E.gpuErrors.push(label + ' ' + err.message); console.error('[' + label + '] ' + err.message); return false; }
    if (disposed || !p) return false;
    pipe = p; scene.changed();
    return true;
  })();
  const prevT = scene.onTransparent;
  const onTransparent = (ctx) => {
    if (prevT) prevT(ctx);
    if (disposed || !pipe || !state) return;
    const p = ctx.pass, g = engine.upload(mesh);
    p.setPipeline(pipe); p.setBindGroup(0, ctx.bindGroups.frame); p.setBindGroup(1, bg); p.setBindGroup(2, ctx.bindGroups.trans);
    p.setVertexBuffer(0, g.vb); p.setIndexBuffer(g.ib, 'uint32'); p.drawIndexed(g.count);
  };
  scene.onTransparent = onTransparent;
  return {
    ready,
    set(v) { state = v ? 1 : 0; writeU(); scene.changed(); },
    dispose() {
      if (disposed) return;
      if (scene.onTransparent === onTransparent) scene.onTransparent = prevT || null;
      disposed = true; ubuf.destroy();
    },
  };
}

/** WGSL compile + pipeline helpers with error reporting (console + E.gpuErrors). */
export function pipeTools(engine, tag) {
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
  return { compile, makePipe, report };
}
