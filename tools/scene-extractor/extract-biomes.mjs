#!/usr/bin/env node
/**
 * Civilight 0.10.0 — Headless WebGPU Scene -> glTF 2.0 (.glb) + scene.json extractor.
 *
 * Runs the 32 biome factories from design/3d-prototype/scenes/*.js in pure Node.js
 * with a mock WebGPU Engine/Scene, captures every mesh, material, transform,
 * environment, light, and camera preset, and writes:
 *   - <outDir>/<id>/<id>.glb        (standard glTF 2.0 binary, vertex colors + PBR)
 *   - <outDir>/<id>/scene.json      (environment, camera, dims, lights, hints, extras)
 *   - <outDir>/biomes-manifest.json (catalog of all extracted biomes)
 *
 * Zero external npm dependencies.
 */

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

// ───────────────────────────── Browser / WebGPU Globals Mock ─────────────────────────────
globalThis.GPUBufferUsage = {
  MAP_READ: 0x0001, MAP_WRITE: 0x0002, COPY_SRC: 0x0004, COPY_DST: 0x0008,
  INDEX: 0x0010, VERTEX: 0x0020, UNIFORM: 0x0040, STORAGE: 0x0080,
  INDIRECT: 0x0100, QUERY_RESOLVE: 0x0200,
};
globalThis.GPUTextureUsage = {
  COPY_SRC: 0x01, COPY_DST: 0x02, TEXTURE_BINDING: 0x04,
  STORAGE_BINDING: 0x08, RENDER_ATTACHMENT: 0x10,
};
globalThis.GPUShaderStage = { VERTEX: 0x1, FRAGMENT: 0x2, COMPUTE: 0x4 };
globalThis.GPUColorWrite = { RED: 0x1, GREEN: 0x2, BLUE: 0x4, ALPHA: 0x8, ALL: 0xF };
globalThis.GPUMapMode = { READ: 1, WRITE: 2 };
if (!globalThis.performance) globalThis.performance = { now: () => Date.now() };
if (!globalThis.requestAnimationFrame) globalThis.requestAnimationFrame = () => 0;
if (!globalThis.cancelAnimationFrame) globalThis.cancelAnimationFrame = () => {};
if (!globalThis.window) globalThis.window = globalThis;
if (!globalThis.document) {
  globalThis.document = {
    createElement: () => ({
      width: 1, height: 1,
      getContext: () => ({
        fillRect() {}, clearRect() {}, drawImage() {}, putImageData() {},
        getImageData: () => ({ data: new Uint8ClampedArray(4) }),
        createLinearGradient: () => ({ addColorStop() {} }),
        createRadialGradient: () => ({ addColorStop() {} }),
        beginPath() {}, moveTo() {}, lineTo() {}, arc() {}, fill() {}, stroke() {},
        save() {}, restore() {}, translate() {}, rotate() {}, scale() {},
        fillText() {}, measureText: () => ({ width: 0 }),
      }),
    }),
  };
}

// ───────────────────────────── Biome Catalog (from viewer.html) ─────────────────────────────
export const BIOMES = [
  { id: 'coast',      label: '해안',              category: '자연',     file: 'coast',           fn: 'createCoast',          dims: 'COAST_DIMS',           lift: 0.22, pitch: 0.50, dist: 7.2,  cube: false },
  { id: 'cave',       label: '크리스탈 동굴',      category: '지하',     file: 'crystal-cave',    fn: 'createCrystalCave',    dims: 'CAVE_DIMS',            lift: 1.10, pitch: 0.20, dist: 8.6,  cube: true,  capture: 'custom', hint: '짧게 누르기 · 수정 울림·물결 / 끌기 · 돌리기' },
  { id: 'island',     label: '섬',                category: '자연',     file: 'island',          fn: 'createIsland',         dims: 'ISLAND_DIMS',          lift: 0.30, pitch: 0.50, dist: 7.2,  cube: false },
  { id: 'mountains',  label: '산맥',              category: '자연',     file: 'mountains',       fn: 'createMountains',      dims: 'MOUNTAIN_DIMS',        lift: 0.50, pitch: 0.50, dist: 7.2,  cube: false },
  { id: 'river',      label: '강',                category: '자연',     file: 'river',           fn: 'createRiver',          dims: 'RIVER_DIMS',           lift: 0.22, pitch: 0.50, dist: 7.2,  cube: false },
  { id: 'resort',     label: '휴양지',            category: '인공',     file: 'resort',          fn: 'createResort',         dims: 'RESORT_DIMS',          lift: 0.34, pitch: 0.50, dist: 7.2,  cube: false },
  { id: 'glacier',    label: '빙하',              category: '자연',     file: 'glacier',         fn: 'createGlacier',        dims: 'GLACIER_DIMS',         lift: 0.30, pitch: 0.50, dist: 7.2,  cube: false },
  { id: 'snowfield',  label: '빙원',              category: '자연',     file: 'snowfield',       fn: 'createSnowfield',      dims: 'SNOWFIELD_DIMS',       lift: 0.30, pitch: 0.50, dist: 7.2,  cube: false },
  { id: 'aquarium',   label: '아쿠아리움',         category: '수중',     file: 'aquarium',        fn: 'createAquarium',       dims: 'AQUARIUM_DIMS',        lift: 1.15, pitch: 0.38, dist: 10.2, cube: true },
  { id: 'deep',       label: '심해',              category: '수중',     file: 'deep-sea',        fn: 'createDeepSea',        dims: 'DEEP_SEA_DIMS',        lift: 1.15, pitch: 0.38, dist: 10.2, cube: true },
  { id: 'gold',       label: '황금사막',           category: '자연',     file: 'desert-gold',     fn: 'createDesertGold',     dims: 'DESERT_GOLD_DIMS',     lift: 0.26, pitch: 0.50, dist: 7.2,  cube: false },
  { id: 'black',      label: '검은사막',           category: '자연',     file: 'desert-black',    fn: 'createBlackDesert',    dims: 'BLACK_DESERT_DIMS',    lift: 0.30, pitch: 0.50, dist: 7.2,  cube: false },
  { id: 'basalt',     label: '주상절리 절벽',      category: '자연',     file: 'basalt-cliffs',   fn: 'createBasaltCliffs',   dims: 'BASALT_DIMS',          lift: 0.55, pitch: 0.36, dist: 7.4,  cube: false },
  { id: 'cforest',    label: '크리스탈 숲',        category: '환상',     file: 'crystal-forest',  fn: 'createCrystalForest',  dims: 'CRYSTAL_FOREST_DIMS',  lift: 0.68, pitch: 0.38, dist: 7.4,  cube: false, hint: '짧게 누르기 · 수정 울림 / 끌기 · 돌리기' },
  { id: 'coral',      label: '산호초 지대',        category: '수중',     file: 'coral-reef',      fn: 'createCoralReef',      dims: 'CORAL_REEF_DIMS',      lift: 0.95, pitch: 0.36, dist: 8.6,  cube: true,  hint: '누르기 · 물고기 흩어짐·거품 / 끌기 · 돌리기' },
  { id: 'ruinsO',     label: '폐허 · 자연잠식',    category: '인공',     file: 'ruins',           fn: 'createRuins',          dims: 'RUINS_DIMS',           lift: 0.72, pitch: 0.50, dist: 7.4,  cube: false, opts: { kind: 'overgrown' },    hint: '누르기 · 바람 / 끌기 · 돌리기' },
  { id: 'ruinsF',     label: '폐허 · 침수',        category: '인공',     file: 'ruins',           fn: 'createRuins',          dims: 'RUINS_DIMS',           lift: 0.74, pitch: 0.52, dist: 7.4,  cube: false, opts: { kind: 'flooded' } },
  { id: 'ruinsS',     label: '폐허 · 초자연',      category: '인공',     file: 'ruins',           fn: 'createRuins',          dims: 'RUINS_DIMS',           lift: 0.78, pitch: 0.46, dist: 7.6,  cube: false, opts: { kind: 'supernatural' }, hint: '누르기 · 시간 흔들림 / 끌기 · 돌리기' },
  { id: 'rainforest', label: '열대우림',           category: '자연',     file: 'rainforest',      fn: 'createRainforest',     dims: 'RAINFOREST_DIMS',      lift: 0.90, pitch: 0.44, dist: 7.6,  cube: false, hint: '누르기 · 돌풍과 새 / 물 누르기 · 물결 / 끌기 · 돌리기' },
  { id: 'forest',     label: '우거진 숲',          category: '자연',     file: 'forest',          fn: 'createForest',         dims: 'FOREST_DIMS',          lift: 0.78, pitch: 0.44, dist: 7.6,  cube: false, hint: '누르기 · 돌풍 / 끌기 · 돌리기' },
  { id: 'lab',        label: '연구소',             category: '인공',     file: 'lab',             fn: 'createLab',            dims: 'LAB_DIMS',             lift: 0.33, pitch: 0.52, dist: 6.6,  cube: false, hint: '누르기 · 실험 서지 / 끌기 · 돌리기' },
  { id: 'uwcave',     label: '수중동굴',           category: '수중',     file: 'underwater-cave', fn: 'createUnderwaterCave', dims: 'UNDERWATER_CAVE_DIMS', lift: 1.00, pitch: 0.34, dist: 8.2,  cube: true,  hint: '누르기 · 거품 / 바닥 누르기 · 실트 / 끌기 · 돌리기' },
  { id: 'cavelake',   label: '동굴 속 깊은 호수',   category: '지하',     file: 'cave-lake',       fn: 'createCaveLake',       dims: 'CAVE_LAKE_DIMS',       lift: 1.00, pitch: 0.13, dist: 8.4,  cube: true,  hint: '물 누르기 · 물결 / 끌기 · 돌리기' },
  { id: 'cyber',      label: '사이버펑크 도시',     category: '인공',     file: 'cyber-city',      fn: 'createCyberCity',      dims: 'CYBER_CITY_DIMS',      lift: 0.90, pitch: 0.42, dist: 6.6,  cube: false, hint: '누르기 · 신호 파동·경적 / 끌기 · 돌리기' },
  { id: 'alienS',     label: '외계 바다 · 저층',    category: '외계',     file: 'alien-ocean',     fn: 'createAlienOcean',     dims: 'ALIEN_OCEAN_DIMS',     lift: 0.98, pitch: 0.36, dist: 8.6,  cube: true,  opts: { kind: 'shallow' }, hint: '누르기 · 물고기 흩어짐·거품 / 끌기 · 돌리기' },
  { id: 'alienM',     label: '외계 바다 · 중층',    category: '외계',     file: 'alien-ocean',     fn: 'createAlienOcean',     dims: 'ALIEN_OCEAN_DIMS',     lift: 1.02, pitch: 0.32, dist: 8.8,  cube: true,  opts: { kind: 'mid' },     hint: '누르기 · 빛 파동 / 끌기 · 돌리기' },
  { id: 'alienD',     label: '외계 바다 · 심층',    category: '외계',     file: 'alien-ocean',     fn: 'createAlienOcean',     dims: 'ALIEN_OCEAN_DIMS',     lift: 1.00, pitch: 0.24, dist: 9.0,  cube: true,  opts: { kind: 'deep', creaturePhase: 14 }, capture: 'custom', hint: '누르기 · 빛 파동 (무언가 다가옴) / 끌기 · 돌리기' },
  { id: 'mine',       label: '버려진 광산',        category: '지하',     file: 'mine',            fn: 'createMine',           dims: 'MINE_DIMS',            lift: 1.00, pitch: 0.17, dist: 8.8,  cube: true,  hint: '누르기 · 먼지·랜턴 흔들림 / 끌기 · 돌리기' },
  { id: 'lava',       label: '용암지대',           category: '자연',     file: 'lava-field',      fn: 'createLavaField',      dims: 'LAVA_DIMS',            lift: 0.30, pitch: 0.50, dist: 7.2,  cube: false, hint: '누르기 · 용암 튀김 / 끌기 · 돌리기' },
  { id: 'mesa',       label: '메사 협곡',          category: '자연',     file: 'mesa-canyon',     fn: 'createMesaCanyon',     dims: 'MESA_DIMS',            lift: 0.45, pitch: 0.46, dist: 6.7,  cube: false, hint: '짧게 누르기 · 강은 물결, 바위는 낙석 / 끌기 · 돌리기' },
  { id: 'trav',       label: '트래버틴 테라스',     category: '자연',     file: 'travertine',      fn: 'createTravertine',     dims: 'TRAVERTINE_DIMS',      lift: 0.45, pitch: 0.44, dist: 6.7,  cube: false, hint: '웅덩이 누르기 · 물결 / 끌기 · 돌리기' },
  { id: 'station',    label: '우주정거장',         category: '외계',     file: 'space-station',   fn: 'createSpaceStation',   dims: 'SPACE_STATION_DIMS',   lift: 1.10, pitch: 0.36, dist: 6.8,  cube: true,  hint: '누르기 · 자세 제어 분사 / 끌기 · 돌리기' },
];

// Mirrors engine.js MATERIAL_DEFAULTS (every key a material may leave out).
const MATERIAL_DEFAULTS = {
  color: '#CCCCCC', roughness: 0.5, metal: 0, clearcoat: 0, clearcoatRoughness: 0.06, specular: 1,
  emissive: [0, 0, 0], emissiveStrength: 1,
  transmission: 0, ior: 1.45, thickness: 1, refraction: 1, attenuationColor: [1, 1, 1], attenuationDistance: 1, scatter: 0.5, dispersion: 0,
  bands: null, bandSoftness: 0.05, bandRange: null, innerFaces: false,
  vertexColors: true, castShadow: true, receiveShadow: true, doubleSided: false,
};

// ───────────────────────────── Mock WebGPU Device / Engine / Scene ─────────────────────────────
function createMockDevice() {
  // Buffers keep the bytes written to them and pipelines keep their descriptor, so the draws a scene issues
  // from its own onOpaque / onTransparent hooks can be decoded back into meshes (see captureCustomDraws).
  const noopBuf = (desc = {}) => ({
    size: desc.size || 0,
    usage: desc.usage || 0,
    label: desc.label || '',
    _bytes: null,
    destroy() {},
    getMappedRange: () => new ArrayBuffer(desc.size || 16),
    unmap() {},
  });
  const toBytes = (data, dataOffset = 0, size) => {
    const bytes = ArrayBuffer.isView(data)
      ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
      : new Uint8Array(data);
    const unit = ArrayBuffer.isView(data) && data.BYTES_PER_ELEMENT ? data.BYTES_PER_ELEMENT : 1;
    const start = dataOffset * unit;
    const end = size == null ? bytes.byteLength : start + size * unit;
    return bytes.slice(start, end);
  };
  const pipeline = (d = {}) => ({ label: d.label || '', desc: d, getBindGroupLayout: () => ({}) });
  const noopTex = () => ({
    createView: () => ({}),
    destroy() {},
  });
  return {
    queue: {
      writeBuffer(buf, offset, data, dataOffset, size) {
        if (!buf || data == null) return;
        const src = toBytes(data, dataOffset, size);
        const need = (offset || 0) + src.byteLength;
        if (!buf._bytes || buf._bytes.byteLength < need) {
          const grown = new Uint8Array(Math.max(need, buf.size || 0));
          if (buf._bytes) grown.set(buf._bytes);
          buf._bytes = grown;
        }
        buf._bytes.set(src, offset || 0);
      },
      writeTexture() {},
      submit() {},
    },
    createBuffer: noopBuf,
    createTexture: noopTex,
    createSampler: () => ({}),
    createShaderModule: () => ({ getCompilationInfo: async () => ({ messages: [] }) }),
    createBindGroupLayout: () => ({}),
    createPipelineLayout: () => ({}),
    createBindGroup: () => ({}),
    createRenderPipeline: (d) => pipeline(d),
    createRenderPipelineAsync: async (d) => pipeline(d),
    createComputePipeline: () => ({ getBindGroupLayout: () => ({}) }),
    createCommandEncoder: () => ({
      beginRenderPass: () => ({
        setPipeline() {}, setBindGroup() {}, setVertexBuffer() {}, setIndexBuffer() {},
        draw() {}, drawIndexed() {}, end() {}, setViewport() {}, setScissorRect() {},
      }),
      finish: () => ({}),
    }),
    pushErrorScope() {},
    popErrorScope: async () => null,
  };
}

function createMockEngine(E) {
  const device = createMockDevice();
  const uploaded = new WeakMap();
  const uploadedList = [];
  return {
    device,
    uploadedList,
    time: 0,
    formats: { color: 'rgba16float', depth: 'depth32float', sampleCount: 4, shadow: 'depth32float' },
    layouts: { frame: {}, shadowFrame: {}, object: {}, trans: {}, empty: {} },
    emptyBindGroup: {},
    pipelines: {},
    viewports: [],
    material(obj = {}) {
      return {
        color: '#CCCCCC', roughness: 0.5, metal: 0, clearcoat: 0, clearcoatRoughness: 0.06,
        specular: 1, emissive: [0, 0, 0], emissiveStrength: 1,
        transmission: 0, ior: 1.45, thickness: 1, refraction: 1,
        attenuationColor: [1, 1, 1], attenuationDistance: 1, scatter: 0.5, dispersion: 0,
        vertexColors: true, castShadow: true, receiveShadow: true, doubleSided: false,
        ...obj,
      };
    },
    upload(mesh) {
      if (!mesh) return { vb: {}, ib: {}, count: 0, bounds: null };
      if (!uploaded.has(mesh)) {
        const entry = {
          vb: { destroy() {}, _mesh: mesh },
          ib: { destroy() {}, _mesh: mesh },
          count: mesh.indices ? mesh.indices.length : 0,
          bounds: mesh.bounds || null,
          mesh,
        };
        uploaded.set(mesh, entry);
        uploadedList.push(mesh);
      }
      return uploaded.get(mesh);
    },
    createScene() {
      const items = [];
      const lights = [];
      let env = {
        skyTop: '#0A2038', skyHorizon: '#3B5671', ground: '#071322',
        sunDir: [0.55, 0.85, 0.45], sunColor: '#FFF4E6', sunIntensity: 3.2,
        ambient: 1, fog: 0, fogColor: null,
      };
      const scene = {
        items,
        lights,
        shadow: { enabled: true, softness: 2.2, bias: 0.0006, transmissiveStrength: 0.35 },
        update: null,
        onOpaque: null,
        onTransparent: null,
        add(mesh, material, xform = {}) {
          const item = {
            mesh,
            material: material || {},
            position: xform.position ? [...xform.position] : [0, 0, 0],
            rotation: xform.rotation ? [...xform.rotation] : [0, 0, 0],
            scale: xform.scale == null ? [1, 1, 1] : (typeof xform.scale === 'number' ? [xform.scale, xform.scale, xform.scale] : [...xform.scale]),
            matrix: xform.matrix ? Array.from(xform.matrix) : null,
            visible: xform.visible !== false,
            set(patch) { Object.assign(this, patch); return this; },
            world() { return this.matrix || E.mat4.trs(this.position, this.rotation, this.scale); },
          };
          items.push(item);
          return item;
        },
        remove(item) {
          const idx = items.indexOf(item);
          if (idx >= 0) items.splice(idx, 1);
        },
        setEnvironment(patch) { env = { ...env, ...patch }; },
        getEnvironment() { return env; },
        addLight(light) {
          const l = { ...light, set(p) { Object.assign(this, p); return this; } };
          lights.push(l);
          return l;
        },
        removeLight(l) {
          const idx = lights.indexOf(l);
          if (idx >= 0) lights.splice(idx, 1);
        },
        changed() {},
      };
      return scene;
    },
  };
}

// ───────────────────────────── Color & Transform Helpers ─────────────────────────────
function toLinearRGB(v, E) {
  if (v == null) return [0.8, 0.8, 0.8];
  if (typeof v === 'number') return [v, v, v];
  if (typeof v === 'string') return Array.from(E.color(v));
  if (Array.isArray(v) || ArrayBuffer.isView(v)) return [Number(v[0] ?? 1), Number(v[1] ?? 1), Number(v[2] ?? 1)];
  return [0.8, 0.8, 0.8];
}

/** Quaternion of the engine's rotation R = Rz·Ry·Rx (engine.js mat4.trs: X applied first, then Y, then Z). */
function eulerXYZToQuat(rx, ry, rz) {
  const cx = Math.cos(rx * 0.5), sx = Math.sin(rx * 0.5);
  const cy = Math.cos(ry * 0.5), sy = Math.sin(ry * 0.5);
  const cz = Math.cos(rz * 0.5), sz = Math.sin(rz * 0.5);
  return [
    sx * cy * cz - cx * sy * sz,
    cx * sy * cz + sx * cy * sz,
    cx * cy * sz - sx * sy * cz,
    cx * cy * cz + sx * sy * sz,
  ];
}

// ───────────────────────────── Custom-pass Capture ─────────────────────────────
// Some scenes (crystal cave, the deep alien ocean) draw all of their geometry from scene.onOpaque /
// scene.onTransparent with their own pipelines instead of scene.add, so scene.items holds nothing but the
// skipped floor. Replay those hooks once into a recording pass and decode each static draw back into a mesh.
// Opt-in per biome (`capture: 'custom'`) so the other biomes keep extracting exactly as before.
const CAPTURE_SKIP_LABEL = /shadow|depth|fish|bub|speck|mote|drop|lant|spark|particle|beam|haze|bird|creature/i;
const WATER_LABEL = /pool|water|lake|sea|ocean|river/i;
const CRYSTAL_LABEL = /crystal|glass|gem|ice/i;

function computeNormals(positions, indices) {
  const n = new Float32Array(positions.length);
  for (let t = 0; t + 2 < indices.length; t += 3) {
    const a = indices[t] * 3, b = indices[t + 1] * 3, c = indices[t + 2] * 3;
    const ux = positions[b] - positions[a], uy = positions[b + 1] - positions[a + 1], uz = positions[b + 2] - positions[a + 2];
    const vx = positions[c] - positions[a], vy = positions[c + 1] - positions[a + 1], vz = positions[c + 2] - positions[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const o of [a, b, c]) { n[o] += nx; n[o + 1] += ny; n[o + 2] += nz; }
  }
  for (let i = 0; i < n.length; i += 3) {
    const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1;
    n[i] /= l; n[i + 1] /= l; n[i + 2] /= l;
    if (n[i] === 0 && n[i + 1] === 0 && n[i + 2] === 0) n[i + 1] = 1;
  }
  return n;
}

function decodeGpuMesh(vb, ib, indexFormat, layout, firstIndex, count) {
  if (!vb || !vb._bytes || !ib || !ib._bytes || !layout || !layout.arrayStride) return null;
  const strideF = layout.arrayStride / 4;
  const f32 = new Float32Array(vb._bytes.buffer, vb._bytes.byteOffset, Math.floor(vb._bytes.byteLength / 4));
  const vCount = Math.floor(f32.length / strideF);
  const attrs = layout.attributes || [];
  const at = (pred) => attrs.find(pred);
  const posA = at((a) => a.shaderLocation === 0 && a.format === 'float32x3');
  if (!posA || vCount === 0) return null;
  const nrmA = at((a) => a.shaderLocation === 1 && a.format === 'float32x3');
  const uvA = at((a) => a.format === 'float32x2');
  const colA = at((a) => a.shaderLocation >= 2 && a.format === 'float32x3');
  const read = (a, comps) => {
    const out = new Float32Array(vCount * comps), o = a.offset / 4;
    for (let v = 0; v < vCount; v++) for (let c = 0; c < comps; c++) out[v * comps + c] = f32[v * strideF + o + c];
    return out;
  };
  const allIdx = indexFormat === 'uint16'
    ? new Uint16Array(ib._bytes.buffer, ib._bytes.byteOffset, Math.floor(ib._bytes.byteLength / 2))
    : new Uint32Array(ib._bytes.buffer, ib._bytes.byteOffset, Math.floor(ib._bytes.byteLength / 4));
  const indices = Uint32Array.from(allIdx.subarray(firstIndex, firstIndex + count));
  const positions = read(posA, 3);
  return {
    positions,
    normals: nrmA ? read(nrmA, 3) : computeNormals(positions, indices),
    uvs: uvA ? read(uvA, 2) : null,
    colors: colA ? read(colA, 3) : null,
    indices,
  };
}

function captureCustomDraws(engine, scene) {
  const draws = [];
  let pipe = null, ib = null, ibFormat = 'uint32';
  const vbs = [];
  const pass = {
    setPipeline(p) { pipe = p; }, setVertexBuffer(slot, b) { vbs[slot] = b; },
    setIndexBuffer(b, fmt) { ib = b; ibFormat = fmt || 'uint32'; },
    setBindGroup() {}, setViewport() {}, setScissorRect() {}, setBlendConstant() {}, setStencilReference() {},
    draw() {}, drawIndirect() {}, drawIndexedIndirect() {}, end() {},
    drawIndexed(count, inst = 1, firstIndex = 0) { draws.push({ pipe, vb: vbs[0], ib, ibFormat, count, inst, firstIndex }); },
  };
  const ctx = {
    engine, device: engine.device, viewport: { px: { x: 0, y: 0 } }, scene, time: 0, dt: 1 / 60,
    camera: { eye: [0, 2, 7], target: [0, 0.5, 0] }, width: 1024, height: 1024,
    bindGroups: { frame: {}, trans: {}, empty: {}, shadowFrame: {} }, layouts: engine.layouts, formats: engine.formats, pass,
  };
  for (const hook of ['onOpaque', 'onTransparent']) {
    if (typeof scene[hook] !== 'function') continue;
    try { scene[hook](ctx); } catch (err) { console.warn(`[capture] ${hook} threw: ${err.message}`); }
  }

  const out = [];
  const seen = new Set();
  for (const d of draws) {
    const desc = d.pipe && d.pipe.desc;
    if (!desc || !desc.fragment) continue;                          // shadow / depth-only pipelines
    const target = (desc.fragment.targets || [])[0] || {};
    if (target.writeMask === 0) continue;                           // depth pre-pass
    if (target.blend && target.blend.color && target.blend.color.dstFactor === 'one') continue;   // additive light effects
    if (d.inst > 1) continue;                                       // instanced, animated life
    const label = d.pipe.label || '';
    if (CAPTURE_SKIP_LABEL.test(label)) continue;
    const key = d.vb;
    if (!key || seen.has(key)) continue;
    seen.add(key);

    let mesh = null;
    if (d.vb._mesh) {
      const m = d.vb._mesh;
      const full = m.indices && d.firstIndex === 0 && d.count >= m.indices.length;
      mesh = full ? m : { ...m, indices: Uint32Array.from(m.indices).subarray(d.firstIndex, d.firstIndex + d.count) };
    } else {
      mesh = decodeGpuMesh(d.vb, d.ib, d.ibFormat, (desc.vertex?.buffers || [])[0], d.firstIndex, d.count);
    }
    if (!mesh || !mesh.positions || !mesh.indices || mesh.indices.length === 0) continue;

    let material;
    const role = label.split('-').pop();   // 'cave-pool' -> 'pool', 'alien-ocean-life' -> 'life'
    if (WATER_LABEL.test(role)) {
      material = { name: 'water', water: true, color: '#FFFFFF', roughness: 0.08, metal: 0, vertexColors: false, castShadow: false, receiveShadow: true };
    } else if (CRYSTAL_LABEL.test(role)) {
      material = { name: 'crystal', color: '#FFFFFF', roughness: 0.08, metal: 0, transmission: 0.85, ior: 1.55, vertexColors: true, castShadow: true };
    } else {
      material = { name: label || 'custom', color: '#FFFFFF', roughness: 0.8, metal: 0, vertexColors: true, castShadow: true };
    }
    out.push({ mesh, material, position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1], matrix: null, visible: true, label });
  }
  return out;
}

// ───────────────────────────── Minimal glTF 2.0 (.glb) Writer ─────────────────────────────
function pad4(n) { return (n + 3) & ~3; }

function buildGlb(items, E) {
  const chunks = [];
  let byteOffset = 0;
  const bufferViews = [];
  const accessors = [];
  const materials = [];
  const meshes = [];
  const nodes = [];

  function pushData(typedArray, target) {
    const raw = new Uint8Array(typedArray.buffer, typedArray.byteOffset, typedArray.byteLength);
    const paddedLen = pad4(raw.byteLength);
    const padded = new Uint8Array(paddedLen);
    padded.set(raw);
    const bvIdx = bufferViews.length;
    const bv = { buffer: 0, byteOffset, byteLength: raw.byteLength };
    if (target) bv.target = target;
    bufferViews.push(bv);
    chunks.push(padded);
    byteOffset += paddedLen;
    return bvIdx;
  }

  let totalVertices = 0;
  let totalTriangles = 0;
  let skippedFloor = 0;

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (!item.visible || !item.mesh) continue;
    const m = item.mesh;
    if (!m.positions || !m.indices || m.indices.length === 0) continue;

    // Skip huge invisible ground/shadow-catcher planes (Unity handles shadow catcher cleanly)
    const isHugeFloor = item.material?.castShadow === false && m.bounds &&
      ((m.bounds.max[0] - m.bounds.min[0]) > 40 || (m.bounds.max[2] - m.bounds.min[2]) > 40);
    if (isHugeFloor) {
      skippedFloor++;
      continue;
    }

    const pos = m.positions instanceof Float32Array ? m.positions : new Float32Array(m.positions);
    const vCount = pos.length / 3;
    if (vCount === 0) continue;

    // Compute min/max for POSITION accessor (required by glTF 2.0 spec)
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    for (let v = 0; v < vCount; v++) {
      const x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2];
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
      if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
    }

    const posBv = pushData(pos, 34962);
    const posAcc = accessors.length;
    accessors.push({
      bufferView: posBv, componentType: 5126, count: vCount, type: 'VEC3',
      min: [minX, minY, minZ], max: [maxX, maxY, maxZ],
    });

    const attrs = { POSITION: posAcc };

    if (m.normals && m.normals.length === pos.length) {
      const nrm = m.normals instanceof Float32Array ? m.normals : new Float32Array(m.normals);
      const nrmBv = pushData(nrm, 34962);
      attrs.NORMAL = accessors.length;
      accessors.push({ bufferView: nrmBv, componentType: 5126, count: vCount, type: 'VEC3' });
    }

    if (m.uvs && m.uvs.length === vCount * 2) {
      const uv = m.uvs instanceof Float32Array ? m.uvs : new Float32Array(m.uvs);
      const uvBv = pushData(uv, 34962);
      attrs.TEXCOORD_0 = accessors.length;
      accessors.push({ bufferView: uvBv, componentType: 5126, count: vCount, type: 'VEC2' });
    }

    if (m.colors && m.colors.length === pos.length && item.material?.vertexColors !== false) {
      const col = m.colors instanceof Float32Array ? m.colors : new Float32Array(m.colors);
      const colBv = pushData(col, 34962);
      attrs.COLOR_0 = accessors.length;
      accessors.push({ bufferView: colBv, componentType: 5126, count: vCount, type: 'VEC3' });
    }

    const idx = m.indices instanceof Uint32Array ? m.indices : new Uint32Array(m.indices);
    const idxBv = pushData(idx, 34963);
    const idxAcc = accessors.length;
    accessors.push({ bufferView: idxBv, componentType: 5125, count: idx.length, type: 'SCALAR' });

    // Material. glTF core fields stay within spec (factors 0..1); the engine's real values ride in extras:
    // emissiveStrength is NOT baked into emissiveFactor (Unity multiplies), roughness floor is the engine's 0.02,
    // and transmission is not alpha (the engine refracts a copy of the opaque scene), so alpha stays 1.
    const mat = item.material || {};
    const g = (k) => (mat[k] ?? MATERIAL_DEFAULTS[k]);
    const base = toLinearRGB(g('color'), E);
    const emi = toLinearRGB(g('emissive') || [0, 0, 0], E);
    const emiStr = g('emissiveStrength');
    const isTrans = (g('transmission') ?? 0) > 0;
    const isWater = !!mat.water;
    const matIdx = materials.length;
    const bands = Array.isArray(g('bands')) ? g('bands').map((b, k, all) => ({
      color: toLinearRGB(b.color, E), at: b.at ?? k / all.length,
    })) : null;
    materials.push({
      name: mat.name ? `${mat.name}_${matIdx}` : `mat_${matIdx}`,
      pbrMetallicRoughness: {
        baseColorFactor: [base[0], base[1], base[2], 1.0],
        metallicFactor: Math.min(1, Math.max(0, g('metal'))),
        roughnessFactor: Math.min(1, Math.max(0.02, g('roughness'))),
      },
      emissiveFactor: [Math.min(1, emi[0]), Math.min(1, emi[1]), Math.min(1, emi[2])],
      alphaMode: isTrans || isWater ? 'BLEND' : 'OPAQUE',
      doubleSided: !!g('doubleSided'),
      extras: {
        transmission: g('transmission'),
        ior: g('ior'),
        thickness: g('thickness'),
        refraction: g('refraction'),
        attenuationColor: toLinearRGB(g('attenuationColor'), E),
        attenuationDistance: g('attenuationDistance'),
        scatter: g('scatter'),
        dispersion: g('dispersion'),
        clearcoat: g('clearcoat'),
        clearcoatRoughness: g('clearcoatRoughness'),
        specular: g('specular'),
        emissiveStrength: emiStr,
        emissiveHDR: [emi[0] * emiStr, emi[1] * emiStr, emi[2] * emiStr],
        bands,
        bandSoftness: g('bandSoftness'),
        bandRange: g('bandRange') || (bands ? [minY, maxY] : null),
        innerFaces: !!g('innerFaces'),
        vertexColors: g('vertexColors') !== false,
        castShadow: g('castShadow') !== false,
        receiveShadow: g('receiveShadow') !== false,
        water: isWater,
      },
    });

    const meshIdx = meshes.length;
    meshes.push({
      name: `mesh_${meshIdx}`,
      primitives: [{ attributes: attrs, indices: idxAcc, material: matIdx }],
    });

    const node = { name: `node_${nodes.length}`, mesh: meshIdx };
    if (item.matrix && item.matrix.length === 16) {
      node.matrix = item.matrix;
    } else {
      const [px, py, pz] = item.position;
      const [rx, ry, rz] = item.rotation;
      const [sx, sy, sz] = item.scale;
      if (px !== 0 || py !== 0 || pz !== 0) node.translation = [px, py, pz];
      if (rx !== 0 || ry !== 0 || rz !== 0) node.rotation = eulerXYZToQuat(rx, ry, rz);
      if (sx !== 1 || sy !== 1 || sz !== 1) node.scale = [sx, sy, sz];
    }
    nodes.push(node);

    totalVertices += vCount;
    totalTriangles += Math.floor(idx.length / 3);
  }

  // Merge binary buffer
  const binBuf = new Uint8Array(byteOffset);
  let cursor = 0;
  for (const c of chunks) {
    binBuf.set(c, cursor);
    cursor += c.byteLength;
  }

  const gltf = {
    asset: { version: '2.0', generator: 'civilight-scene-extractor-0.10.0' },
    scene: 0,
    scenes: [{ nodes: nodes.map((_, i) => i) }],
    nodes,
    meshes,
    materials,
    accessors,
    bufferViews,
    buffers: [{ byteLength: binBuf.byteLength }],
  };

  const jsonBytes = Buffer.from(JSON.stringify(gltf), 'utf8');
  const jsonPaddedLen = pad4(jsonBytes.byteLength);
  const jsonChunk = Buffer.alloc(jsonPaddedLen, 0x20); // space padded per glTF spec
  jsonBytes.copy(jsonChunk);

  const binPaddedLen = pad4(binBuf.byteLength);
  const binChunk = Buffer.alloc(binPaddedLen, 0x00);
  Buffer.from(binBuf).copy(binChunk);

  const totalLen = 12 + 8 + jsonPaddedLen + 8 + binPaddedLen;
  const glb = Buffer.alloc(totalLen);
  let off = 0;
  glb.writeUInt32LE(0x46546C67, off); off += 4; // 'glTF'
  glb.writeUInt32LE(2, off); off += 4;          // version 2
  glb.writeUInt32LE(totalLen, off); off += 4;
  glb.writeUInt32LE(jsonPaddedLen, off); off += 4;
  glb.writeUInt32LE(0x4E4F534A, off); off += 4; // 'JSON'
  jsonChunk.copy(glb, off); off += jsonPaddedLen;
  glb.writeUInt32LE(binPaddedLen, off); off += 4;
  glb.writeUInt32LE(0x004E4942, off); off += 4; // 'BIN\0'
  binChunk.copy(glb, off);

  return { glb, stats: { nodes: nodes.length, vertices: totalVertices, triangles: totalTriangles, skippedFloor } };
}

// ───────────────────────────── Main Runner ─────────────────────────────
async function main() {
  const args = process.argv.slice(2);
  const protoDir = args[0] || path.resolve('wt/093-c/design/3d-prototype');
  const outDir = args[1] || path.resolve('civilight-unity/Assets/Resources/Biomes');
  const filterArg = args[2]; // optional single biome id, e.g. 'coast'

  const engineUrl = pathToFileURL(path.join(protoDir, 'engine.js')).href;
  const E = await import(engineUrl);

  fs.mkdirSync(outDir, { recursive: true });
  const targets = filterArg ? BIOMES.filter((b) => b.id === filterArg) : BIOMES;
  if (targets.length === 0) {
    console.error(`Unknown biome filter: ${filterArg}`);
    process.exit(1);
  }

  const manifest = [];
  let failed = 0;

  for (const b of targets) {
    const t0 = Date.now();
    try {
      const modUrl = pathToFileURL(path.join(protoDir, 'scenes', `${b.file}.js`)).href;
      const mod = await import(modUrl);
      const factory = mod[b.fn];
      if (typeof factory !== 'function') throw new Error(`Missing export ${b.fn} in ${b.file}.js`);

      const engine = createMockEngine(E);
      const scene = engine.createScene();
      const handle = factory(engine, scene, { ...(b.opts || {}) });
      if (handle && handle.ready && typeof handle.ready.then === 'function') {
        await handle.ready;
      }

      const itemsToExport = [...scene.items];
      const existingMeshes = new Set(itemsToExport.map((it) => it.mesh));
      for (const um of engine.uploadedList) {
        if (!existingMeshes.has(um) && um.positions && um.indices && um.indices.length > 0) {
          itemsToExport.push({
            mesh: um,
            material: { color: '#FFFFFF', roughness: 0.55, metal: 0, vertexColors: true },
            position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1], matrix: null, visible: true,
          });
        }
      }

      // CIVILIGHT_CAPTURE_ALL=1 replays the custom passes of every biome (survey only; not used by CI).
      if (b.capture === 'custom' || process.env.CIVILIGHT_CAPTURE_ALL === '1') {
        const captured = captureCustomDraws(engine, scene);
        const have = new Set(itemsToExport.map((it) => it.mesh));
        for (const it of captured) if (!have.has(it.mesh)) itemsToExport.push(it);
        console.log(`[capture] ${b.id}: ${captured.length} custom-pass meshes (${captured.map((c) => c.label).join(', ')})`);
      }

      const { glb, stats } = buildGlb(itemsToExport, E);
      const biomeDir = path.join(outDir, b.id);
      fs.mkdirSync(biomeDir, { recursive: true });

      const glbPath = path.join(biomeDir, `${b.id}.glb`);
      fs.writeFileSync(glbPath, glb);

      const dims = mod[b.dims] || null;
      const env = scene.getEnvironment();
      const sceneMeta = {
        id: b.id,
        label: b.label,
        category: b.category,
        cube: b.cube,
        hint: b.hint || '끌기 · 돌리기 / 두 손가락 · 확대',
        // viewer.html OrbitCamera: target [0, D.base + lift, 0], fov 30, yaw 0.62, limits from dist / pitch.
        camera: {
          lift: b.lift, base: dims?.base ?? 0, targetY: (dims?.base ?? 0) + b.lift,
          pitch: b.pitch, distance: b.dist, fov: 30, yaw: 0.62,
          minDistance: b.dist * 0.7, maxDistance: b.dist * 2.2, minPitch: Math.min(0.08, b.pitch - 0.1), maxPitch: 1.35,
        },
        dims,
        environment: env,
        lights: scene.lights.map(({ set, ...rest }) => rest),
        hasCustomOpaquePass: typeof scene.onOpaque === 'function',
        hasCustomTransparentPass: typeof scene.onTransparent === 'function',
        stats: { ...stats, glbBytes: glb.byteLength },
      };

      fs.writeFileSync(path.join(biomeDir, 'scene.json'), JSON.stringify(sceneMeta, null, 2));

      if (handle && typeof handle.dispose === 'function') {
        try { handle.dispose(); } catch {}
      }

      const ms = Date.now() - t0;
      console.log(
        `[OK] ${b.id.padEnd(11)} (${b.label}) | nodes=${String(stats.nodes).padStart(3)} ` +
        `verts=${String(stats.vertices).padStart(7)} tris=${String(stats.triangles).padStart(7)} ` +
        `glb=${(glb.byteLength / 1024).toFixed(0).padStart(5)} KB | ${ms}ms`
      );
      manifest.push({
        id: b.id,
        label: b.label,
        category: b.category,
        cube: b.cube,
        glb: `${b.id}/${b.id}.glb`,
        meta: `${b.id}/scene.json`,
        glbBytes: glb.byteLength,
        vertices: stats.vertices,
        triangles: stats.triangles,
        skyTop: env.skyTop,
        skyHorizon: env.skyHorizon,
      });
    } catch (err) {
      failed++;
      console.error(`[FAIL] ${b.id}: ${err.stack || err.message}`);
    }
  }

  if (!filterArg) {
    fs.writeFileSync(path.join(outDir, 'biomes-manifest.json'), JSON.stringify({ version: '0.10.0', count: manifest.length, biomes: manifest }, null, 2));
  }
  console.log(`\nDone: ${manifest.length}/${targets.length} extracted, ${failed} failed.`);
  if (failed > 0) process.exit(1);
}

main();
