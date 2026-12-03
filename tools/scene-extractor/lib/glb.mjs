/**
 * Minimal glTF 2.0 (.glb) writer for the extractor.
 * - One glTF node per engine item / custom draw, named `<role>:<key>`, extras carry role/key/itemIndex/transmissive/visible.
 * - Meshes and materials are shared between nodes that use the same engine mesh / identical material.
 * - POSITION / NORMAL / TEXCOORD_0 / COLOR_0 are raw float32 (no normalisation); COLOR_0 and TEXCOORD_0 are written
 *   whenever the mesh has them, whatever the material's `vertexColors` flag says (custom shaders read them as data).
 */
import { eulerToQuat, linearRGB, normScale, computeNormals } from './util.mjs';

const pad4 = (n) => (n + 3) & ~3;

export function resolveMaterial(E, mat = {}, mesh = null) {
  const D = E.MATERIAL_DEFAULTS;
  const g = (k) => (mat[k] ?? D[k]);
  const base = linearRGB(E, g('color'), [0.8, 0.8, 0.8]);
  const emi = linearRGB(E, g('emissive') || [0, 0, 0], [0, 0, 0]);
  const emiStr = g('emissiveStrength');
  const bandsRaw = Array.isArray(g('bands')) ? g('bands').slice(0, 4) : null;
  const bands = bandsRaw && bandsRaw.length ? bandsRaw.map((b, k, all) => ({ rgbLinear: linearRGB(E, b.color), at: b.at ?? k / all.length })) : null;
  let bandRange = g('bandRange');
  if (!bandRange && bands && mesh) {
    const bb = mesh.bounds || E.computeBounds(mesh.positions);
    bandRange = [bb.min[1], bb.max[1]];
  }
  const rough = g('roughness');
  return {
    name: mat.name || '',
    pbrMetallicRoughness: {
      baseColorFactor: [base[0], base[1], base[2], 1],     // alpha is never used for transmission (the engine refracts the opaque copy)
      metallicFactor: Math.min(1, Math.max(0, g('metal'))),
      roughnessFactor: Math.min(1, Math.max(0.02, rough)),
    },
    emissiveFactor: [Math.min(1, emi[0]), Math.min(1, emi[1]), Math.min(1, emi[2])],
    alphaMode: 'OPAQUE',
    doubleSided: !!g('doubleSided'),
    extras: {
      color: base,
      roughness: rough, roughnessEngine: Math.max(0.02, rough), metal: g('metal'),
      clearcoat: g('clearcoat'), clearcoatRoughness: g('clearcoatRoughness'), specular: g('specular'),
      emissive: emi, emissiveStrength: emiStr, emissiveHDR: [emi[0] * emiStr, emi[1] * emiStr, emi[2] * emiStr],
      scatter: g('scatter'),
      transmission: g('transmission'), ior: g('ior'), thickness: g('thickness'), refraction: g('refraction'),
      attenuationColor: linearRGB(E, g('attenuationColor')), attenuationDistance: g('attenuationDistance'), dispersion: g('dispersion'),
      bands, bandSoftness: g('bandSoftness'), bandRange: bandRange || null,
      innerFaces: !!g('innerFaces'), vertexColors: g('vertexColors') !== false, doubleSided: !!g('doubleSided'),
      castShadow: g('castShadow') !== false, receiveShadow: g('receiveShadow') !== false,
      water: !!mat.water,
    },
  };
}

export function buildGlb(nodeSpecs, E, { generator = 'civilight-scene-extractor-0.10.0' } = {}) {
  const chunks = [];
  let byteOffset = 0;
  const bufferViews = [], accessors = [], materials = [], meshes = [], nodes = [];

  function pushData(typedArray, target) {
    const raw = new Uint8Array(typedArray.buffer, typedArray.byteOffset, typedArray.byteLength);
    const padded = new Uint8Array(pad4(raw.byteLength));
    padded.set(raw);
    const bv = { buffer: 0, byteOffset, byteLength: raw.byteLength };
    if (target) bv.target = target;
    bufferViews.push(bv);
    chunks.push(padded);
    byteOffset += padded.byteLength;
    return bufferViews.length - 1;
  }

  const meshAcc = new Map();       // engine mesh -> accessor indices
  function accessorsFor(m) {
    let a = meshAcc.get(m); if (a) return a;
    const pos = m.positions instanceof Float32Array ? m.positions : new Float32Array(m.positions);
    const vCount = pos.length / 3;
    let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    for (let v = 0; v < vCount; v++) {
      const x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2];
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
      if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
    }
    const attrs = {};
    attrs.POSITION = accessors.length;
    accessors.push({ bufferView: pushData(pos, 34962), componentType: 5126, count: vCount, type: 'VEC3', min: [minX, minY, minZ], max: [maxX, maxY, maxZ] });
    const idx = m.indices instanceof Uint32Array ? m.indices : new Uint32Array(m.indices);
    const nrm = m.normals && m.normals.length === pos.length ? (m.normals instanceof Float32Array ? m.normals : new Float32Array(m.normals)) : computeNormals(pos, idx);
    attrs.NORMAL = accessors.length;
    accessors.push({ bufferView: pushData(nrm, 34962), componentType: 5126, count: vCount, type: 'VEC3' });
    if (m.uvs && m.uvs.length === vCount * 2) {
      attrs.TEXCOORD_0 = accessors.length;
      accessors.push({ bufferView: pushData(m.uvs instanceof Float32Array ? m.uvs : new Float32Array(m.uvs), 34962), componentType: 5126, count: vCount, type: 'VEC2' });
    }
    if (m.colors && m.colors.length === pos.length) {
      attrs.COLOR_0 = accessors.length;
      accessors.push({ bufferView: pushData(m.colors instanceof Float32Array ? m.colors : new Float32Array(m.colors), 34962), componentType: 5126, count: vCount, type: 'VEC3' });
    }
    const indices = accessors.length;
    accessors.push({ bufferView: pushData(idx, 34963), componentType: 5125, count: idx.length, type: 'SCALAR' });
    a = { attrs, indices, vCount, tris: Math.floor(idx.length / 3) };
    meshAcc.set(m, a);
    return a;
  }

  const matIdx = new Map();        // signature -> index
  const primCache = new Map();     // `${meshId}:${matIndex}` -> glTF mesh index
  const meshIds = new Map();
  const meshIdOf = (m) => { if (!meshIds.has(m)) meshIds.set(m, meshIds.size); return meshIds.get(m); };
  const usedNames = new Set();
  let totalVertices = 0, totalTriangles = 0;
  const unique = new Set();
  const roleCounts = {};

  for (const spec of nodeSpecs) {
    const m = spec.mesh;
    if (!m || !m.positions || !m.indices || m.indices.length === 0 || m.positions.length === 0) continue;
    const acc = accessorsFor(m);
    const rm = resolveMaterial(E, spec.material, m);
    const sig = JSON.stringify(rm);
    let mi = matIdx.get(sig);
    if (mi == null) {
      mi = materials.length;
      rm.name = rm.name ? `${rm.name}_${mi}` : `mat_${mi}`;
      materials.push(rm);
      matIdx.set(sig, mi);
    }
    const pk = `${meshIdOf(m)}:${mi}`;
    let gm = primCache.get(pk);
    if (gm == null) {
      gm = meshes.length;
      meshes.push({ name: `mesh_${gm}`, primitives: [{ attributes: acc.attrs, indices: acc.indices, material: mi }] });
      primCache.set(pk, gm);
    }
    let name = spec.name;
    for (let k = 2; usedNames.has(name); k++) name = `${spec.name}~${k}`;
    usedNames.add(name);
    const node = { name, mesh: gm, extras: { role: spec.role, key: spec.key, itemIndex: spec.itemIndex ?? -1, transmissive: !!spec.transmissive, visible: spec.visible !== false, ...(spec.extras || {}) } };
    if (spec.matrix && spec.matrix.length === 16) node.matrix = Array.from(spec.matrix);
    else {
      const [px, py, pz] = spec.position || [0, 0, 0];
      const [rx, ry, rz] = spec.rotation || [0, 0, 0];
      const [sx, sy, sz] = normScale(spec.scale);
      if (px !== 0 || py !== 0 || pz !== 0) node.translation = [px, py, pz];
      if (rx !== 0 || ry !== 0 || rz !== 0) node.rotation = eulerToQuat(rx, ry, rz);
      if (sx !== 1 || sy !== 1 || sz !== 1) node.scale = [sx, sy, sz];
    }
    nodes.push(node);
    totalVertices += acc.vCount; totalTriangles += acc.tris; unique.add(m);
    roleCounts[spec.role] = (roleCounts[spec.role] || 0) + 1;
  }

  const binBuf = new Uint8Array(byteOffset);
  let cursor = 0;
  for (const c of chunks) { binBuf.set(c, cursor); cursor += c.byteLength; }

  const gltf = {
    asset: { version: '2.0', generator },
    scene: 0, scenes: [{ nodes: nodes.map((_, i) => i) }],
    nodes, meshes, materials, accessors, bufferViews, buffers: [{ byteLength: binBuf.byteLength }],
  };
  const jsonBytes = Buffer.from(JSON.stringify(gltf), 'utf8');
  const jsonLen = pad4(jsonBytes.byteLength);
  const jsonChunk = Buffer.alloc(jsonLen, 0x20); jsonBytes.copy(jsonChunk);
  const binLen = pad4(binBuf.byteLength);
  const binChunk = Buffer.alloc(binLen, 0); Buffer.from(binBuf).copy(binChunk);
  const total = 12 + 8 + jsonLen + 8 + binLen;
  const glb = Buffer.alloc(total);
  let off = 0;
  glb.writeUInt32LE(0x46546C67, off); off += 4;
  glb.writeUInt32LE(2, off); off += 4;
  glb.writeUInt32LE(total, off); off += 4;
  glb.writeUInt32LE(jsonLen, off); off += 4;
  glb.writeUInt32LE(0x4E4F534A, off); off += 4;
  jsonChunk.copy(glb, off); off += jsonLen;
  glb.writeUInt32LE(binLen, off); off += 4;
  glb.writeUInt32LE(0x004E4942, off); off += 4;
  binChunk.copy(glb, off);
  return { glb, stats: { nodes: nodes.length, meshes: meshes.length, materials: materials.length, vertices: totalVertices, uniqueVertices: [...unique].reduce((s, m) => s + m.positions.length / 3, 0), triangles: totalTriangles, roles: roleCounts } };
}
