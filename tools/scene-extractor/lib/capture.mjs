/**
 * Custom-pass capture. Most biomes draw a lot of their geometry from scene.onOpaque / scene.onTransparent with
 * their own pipelines and buffers, so scene.items does not hold it. The hooks are replayed into a recording pass
 * and every drawIndexed is decoded back into a mesh. Every hook draw is also listed (exported or not, with the
 * reason) so Unity knows the draw order and what was not captured.
 */
import { computeNormals } from './util.mjs';

const STAND_IN_HIDE_LABEL = /shadow|depth|fish|bub|speck|mote|drop|lant|spark|particle|beam|haze|bird|creature|steam|mist|dust|spray|fx|smoke|ember|glow/i;
const WATER_LABEL = /pool|water|lake|sea|ocean|river|film/i;
const CRYSTAL_LABEL = /crystal|glass|gem|ice/i;

function decodeMesh(vb, vbOffset, ib, ibOffset, indexFormat, layout, firstIndex, count, baseVertex) {
  if (!vb || !vb._bytes || !ib || !ib._bytes || !layout || !layout.arrayStride) return null;
  const strideF = layout.arrayStride / 4;
  const bytes = vb._bytes;
  const f32 = new Float32Array(bytes.buffer, bytes.byteOffset + vbOffset, Math.floor((bytes.byteLength - vbOffset) / 4));
  const vCount = Math.floor(f32.length / strideF);
  const attrs = layout.attributes || [];
  const posA = attrs.find((a) => a.shaderLocation === 0 && a.format === 'float32x3');
  if (!posA || vCount === 0) return null;
  const nrmA = attrs.find((a) => a.shaderLocation === 1 && a.format === 'float32x3');
  const uvA = attrs.find((a) => a.format === 'float32x2');
  const colA = attrs.find((a) => a.shaderLocation >= 2 && a.format === 'float32x3');
  const read = (a, comps) => {
    const out = new Float32Array(vCount * comps), o = a.offset / 4;
    for (let v = 0; v < vCount; v++) for (let c = 0; c < comps; c++) out[v * comps + c] = f32[v * strideF + o + c];
    return out;
  };
  const ibBytes = ib._bytes;
  const base = ibBytes.byteOffset + ibOffset;
  const allIdx = indexFormat === 'uint16'
    ? new Uint16Array(ibBytes.buffer, base, Math.floor((ibBytes.byteLength - ibOffset) / 2))
    : new Uint32Array(ibBytes.buffer, base, Math.floor((ibBytes.byteLength - ibOffset) / 4));
  const indices = Uint32Array.from(allIdx.subarray(firstIndex, firstIndex + count));
  if (baseVertex) for (let i = 0; i < indices.length; i++) indices[i] += baseVertex;
  const positions = read(posA, 3);
  for (let i = 0; i < indices.length; i++) if (indices[i] >= vCount) return null;
  return {
    positions,
    normals: nrmA ? read(nrmA, 3) : computeNormals(positions, indices),
    uvs: uvA ? read(uvA, 2) : null,
    colors: colA ? read(colA, 3) : null,
    indices,
    layoutFormats: attrs.map((a) => `${a.shaderLocation}:${a.format}`).join(','),
  };
}

function blendKind(target) {
  const b = target && target.blend;
  if (!b) return 'none';
  if (b.color && b.color.dstFactor === 'one') return 'additive';
  if (b.color && (b.color.srcFactor === 'one' && b.color.dstFactor === 'one-minus-src-alpha')) return 'premultiplied';
  return 'alpha';
}

export function replayHooks(E, engine, scene, cam, { repeats = 2 } = {}) {
  let draws = [];
  const errors = [];
  let pipe = null, ib = null, ibFormat = 'uint32', ibOffset = 0, hook = '', order = 0;
  const vbs = [], vbOff = [];
  const record = (extra) => draws.push({ hook, order: order++, pipe, vbs: vbs.slice(), vbOff: vbOff.slice(), ib, ibFormat, ibOffset, ...extra });
  const pass = {
    setPipeline(p) { pipe = p; },
    setVertexBuffer(slot, b, off = 0) { vbs[slot] = b; vbOff[slot] = off; },
    setIndexBuffer(b, fmt, off = 0) { ib = b; ibFormat = fmt || 'uint32'; ibOffset = off; },
    setBindGroup() {}, setViewport() {}, setScissorRect() {}, setBlendConstant() {}, setStencilReference() {}, end() {},
    draw(vertexCount, inst = 1) { record({ kind: 'draw', vertexCount, inst, count: 0, firstIndex: 0, baseVertex: 0 }); },
    drawIndirect() { record({ kind: 'indirect', inst: 1, count: 0, firstIndex: 0, baseVertex: 0 }); },
    drawIndexedIndirect() { record({ kind: 'indirect', inst: 1, count: 0, firstIndex: 0, baseVertex: 0 }); },
    drawIndexed(count, inst = 1, firstIndex = 0, baseVertex = 0) { record({ kind: 'indexed', count, inst, firstIndex, baseVertex }); },
  };
  const proj = E.mat4.perspective((cam.fov * Math.PI) / 180, 1, 0.05, 200);
  const view = E.mat4.lookAt(cam.eye, cam.target);
  const camera = { eye: cam.eye, target: cam.target, view, proj, viewProj: E.mat4.multiply(proj, view), invViewProj: E.mat4.invert(E.mat4.multiply(proj, view)), near: 0.05, far: 200 };
  const ctx = {
    engine, device: engine.device, viewport: { px: { x: 0, y: 0, w: 1024, h: 1024 }, scene, live: true }, scene,
    time: engine.time, dt: 1 / 60, camera, width: 1024, height: 1024,
    bindGroups: { frame: {}, trans: {}, empty: {}, shadowFrame: {} }, layouts: engine.layouts, formats: engine.formats, pass,
  };
  for (let rep = 0; rep < repeats; rep++) {
    draws = [];                      // keep only the last replay (the first lets lazy init run)
    errors.length = 0;
    for (const h of ['onOpaque', 'onTransparent']) {
      if (typeof scene[h] !== 'function') continue;
      hook = h; pipe = null; ib = null; vbs.length = 0; vbOff.length = 0;
      try { scene[h](ctx); } catch (err) { errors.push(`${h}: ${err.message}`); }
    }
  }
  return { draws, errors };
}

/** Decode the recorded draws into export entries + a full draw log. */
export function decodeDraws(draws) {
  const log = [], meshes = [];
  const seen = new Set();
  const ids = new Map();
  const idOf = (o) => { if (!o) return 0; if (!ids.has(o)) ids.set(o, ids.size + 1); return ids.get(o); };
  for (const d of draws) {
    const desc = d.pipe && d.pipe.desc;
    const label = (d.pipe && d.pipe.label) || '';
    const target = desc && desc.fragment ? ((desc.fragment.targets || [])[0] || {}) : null;
    const entry = {
      hook: d.hook, pass: d.hook === 'onOpaque' ? 'opaque' : 'transparent', order: d.order, label,
      blend: target ? blendKind(target) : 'none',
      depthWrite: !!(desc && desc.depthStencil && desc.depthStencil.depthWriteEnabled),
      depthCompare: (desc && desc.depthStencil && desc.depthStencil.depthCompare) || '',
      doubleSided: !!(desc && desc.primitive && desc.primitive.cullMode === 'none'),
      cull: (desc && desc.primitive && desc.primitive.cullMode) || 'none',
      instances: d.inst || 1, indexCount: d.count || 0, exported: '', skip: '',
    };
    log.push(entry);
    if (!desc || !desc.fragment) { entry.skip = 'depth-only'; continue; }
    if (target.writeMask === 0) { entry.skip = 'depth-prepass'; continue; }
    if (d.kind === 'draw') { entry.skip = 'procedural'; entry.vertexCount = d.vertexCount; continue; }
    if (d.kind === 'indirect') { entry.skip = 'indirect'; continue; }
    const vb = d.vbs[0];
    if (!vb || !d.ib) { entry.skip = 'no-buffers'; continue; }
    const sig = `${idOf(vb)}:${d.vbOff[0] || 0}:${idOf(d.ib)}:${d.firstIndex}:${d.count}:${d.baseVertex}`;
    if (seen.has(sig)) { entry.skip = 'duplicate'; continue; }
    seen.add(sig);
    let mesh = null;
    if (vb._mesh && !d.baseVertex) {
      const m = vb._mesh;
      const full = m.indices && d.firstIndex === 0 && d.count >= m.indices.length;
      mesh = full ? m : { ...m, indices: Uint32Array.from(m.indices).subarray(d.firstIndex, d.firstIndex + d.count) };
    } else {
      mesh = decodeMesh(vb, d.vbOff[0] || 0, d.ib, d.ibOffset || 0, d.ibFormat, ((desc.vertex && desc.vertex.buffers) || [])[0], d.firstIndex, d.count, d.baseVertex);
    }
    if (!mesh || !mesh.positions || !mesh.indices || mesh.indices.length === 0) { entry.skip = 'undecodable'; continue; }
    const inst = d.inst > 1 ? { count: d.inst, buffer: d.vbs[1] || null, layout: ((desc.vertex && desc.vertex.buffers) || [])[1] || null } : null;
    const tail = label.split('-').pop();
    const kindGuess = WATER_LABEL.test(tail) ? 'water' : CRYSTAL_LABEL.test(tail) ? 'crystal' : 'surface';
    const hide = entry.pass === 'transparent' || entry.blend === 'additive' || !!inst || STAND_IN_HIDE_LABEL.test(label);
    meshes.push({ mesh, entry, label, pass: entry.pass, blend: entry.blend, kindGuess, standIn: hide ? 'hide' : 'show', instanced: inst, doubleSided: entry.doubleSided, layoutFormats: mesh.layoutFormats || '' });
  }
  return { log, meshes };
}
