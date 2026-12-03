/**
 * Mock WebGPU device / engine / scene for running the biome factories headlessly in Node.
 * The Scene / Item / Light classes mirror design/3d-prototype/engine.js:1190-1240 (they are not exported there).
 * The device records everything a scene writes to the GPU (buffers, textures) so lib/capture.mjs can decode
 * custom-pass geometry and lib/sidecar.mjs can dump the data the WGSL reads.
 */

export function installBrowserGlobals() {
  globalThis.GPUBufferUsage = {
    MAP_READ: 0x0001, MAP_WRITE: 0x0002, COPY_SRC: 0x0004, COPY_DST: 0x0008,
    INDEX: 0x0010, VERTEX: 0x0020, UNIFORM: 0x0040, STORAGE: 0x0080,
    INDIRECT: 0x0100, QUERY_RESOLVE: 0x0200,
  };
  globalThis.GPUTextureUsage = { COPY_SRC: 0x01, COPY_DST: 0x02, TEXTURE_BINDING: 0x04, STORAGE_BINDING: 0x08, RENDER_ATTACHMENT: 0x10 };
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
}

/** Deterministic Math.random so repeated extractions are byte-identical. */
export function seedRandom(seed = 0xC171) {
  let a = seed >>> 0;
  Math.random = () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const TEX_BPP = {
  r8unorm: 1, r8snorm: 1, r8uint: 1, r8sint: 1, rg8unorm: 2, rg8snorm: 2, rg8uint: 2, rg8sint: 2,
  rgba8unorm: 4, 'rgba8unorm-srgb': 4, rgba8snorm: 4, rgba8uint: 4, rgba8sint: 4, bgra8unorm: 4, 'bgra8unorm-srgb': 4,
  r16uint: 2, r16sint: 2, r16float: 2, rg16uint: 4, rg16sint: 4, rg16float: 4, rgba16uint: 8, rgba16sint: 8, rgba16float: 8,
  r32uint: 4, r32sint: 4, r32float: 4, rg32uint: 8, rg32sint: 8, rg32float: 8, rgba32uint: 16, rgba32sint: 16, rgba32float: 16,
  depth32float: 4,
};

function toBytes(data, dataOffset = 0, size) {
  const view = ArrayBuffer.isView(data)
    ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
    : new Uint8Array(data);
  const unit = ArrayBuffer.isView(data) && data.BYTES_PER_ELEMENT ? data.BYTES_PER_ELEMENT : 1;
  const start = dataOffset * unit;
  const end = size == null ? view.byteLength : start + size * unit;
  return view.subarray(start, end);
}

export function createMockDevice() {
  const buffers = [];
  const textures = [];
  const noop = () => new Proxy({}, { get: (t, k) => (k in t ? t[k] : (k === 'then' ? undefined : noop)) });
  const makeBuffer = (desc = {}) => {
    const buf = {
      size: desc.size || 0, usage: desc.usage || 0, label: desc.label || '', _bytes: null, _writes: 0,
      destroy() {}, unmap() {},
      getMappedRange(off = 0, size) {
        if (!buf._bytes || buf._bytes.byteLength < buf.size) {
          const grown = new Uint8Array(Math.max(buf.size, 16));
          if (buf._bytes) grown.set(buf._bytes);
          buf._bytes = grown;
        }
        buf._writes++;
        // Scenes fill this through a typed-array view, so hand out the real storage.
        return buf._bytes.buffer;
      },
    };
    buffers.push(buf);
    return buf;
  };
  const makeTexture = (desc = {}) => {
    const size = Array.isArray(desc.size) ? { width: desc.size[0], height: desc.size[1] || 1, depth: desc.size[2] || 1 }
      : { width: desc.size?.width || 1, height: desc.size?.height || 1, depth: desc.size?.depthOrArrayLayers || 1 };
    const tex = { label: desc.label || '', format: desc.format || '', dimension: desc.dimension || '2d', size, usage: desc.usage || 0, _data: null, _writes: 0,
      createView: () => ({}), destroy() {} };
    textures.push(tex);
    return tex;
  };
  const pipeline = (d = {}) => ({ label: d.label || '', desc: d, getBindGroupLayout: () => ({}) });
  const device = {
    _buffers: buffers, _textures: textures,
    lost: new Promise(() => {}),
    addEventListener() {},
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
        buf._writes++;
      },
      writeTexture(dest, data, layout = {}, size) {
        const tex = dest && dest.texture;
        if (!tex || data == null) return;
        const sz = Array.isArray(size) ? { width: size[0], height: size[1] || 1, depth: size[2] || 1 }
          : { width: size?.width || 1, height: size?.height || 1, depth: size?.depthOrArrayLayers || 1 };
        const src = toBytes(data);
        const total = tex.size.width * tex.size.height * tex.size.depth;
        const bpp = TEX_BPP[tex.format] || Math.max(1, Math.round(src.byteLength / Math.max(1, sz.width * sz.height * sz.depth)));
        tex._bpp = bpp;
        if (!tex._data) tex._data = new Uint8Array(total * bpp);
        const bpr = layout.bytesPerRow || sz.width * bpp, rpi = layout.rowsPerImage || sz.height;
        const o = dest.origin ? (Array.isArray(dest.origin) ? { x: dest.origin[0] || 0, y: dest.origin[1] || 0, z: dest.origin[2] || 0 } : { x: dest.origin.x || 0, y: dest.origin.y || 0, z: dest.origin.z || 0 }) : { x: 0, y: 0, z: 0 };
        for (let z = 0; z < sz.depth; z++) for (let y = 0; y < sz.height; y++) {
          const s = (layout.offset || 0) + z * rpi * bpr + y * bpr;
          const dst = (((o.z + z) * tex.size.height + (o.y + y)) * tex.size.width + o.x) * bpp;
          if (s + sz.width * bpp > src.byteLength || dst + sz.width * bpp > tex._data.byteLength) continue;
          tex._data.set(src.subarray(s, s + sz.width * bpp), dst);
        }
        tex._writes++;
      },
      copyExternalImageToTexture() {},
      onSubmittedWorkDone: async () => {},
      submit() {},
    },
    createBuffer: makeBuffer,
    createTexture: makeTexture,
    createSampler: () => ({}),
    createQuerySet: () => ({ destroy() {} }),
    createShaderModule: () => ({ getCompilationInfo: async () => ({ messages: [] }) }),
    createBindGroupLayout: () => ({}),
    createPipelineLayout: () => ({}),
    createBindGroup: () => ({}),
    createRenderPipeline: (d) => pipeline(d),
    createRenderPipelineAsync: async (d) => pipeline(d),
    createComputePipeline: () => ({ getBindGroupLayout: () => ({}) }),
    createCommandEncoder: () => ({ beginRenderPass: () => noop(), finish: () => ({}), copyBufferToBuffer() {}, copyTextureToTexture() {} }),
    pushErrorScope() {},
    popErrorScope: async () => null,
  };
  return device;
}

// ───────────────────────────── Scene classes (mirror engine.js) ─────────────────────────────
export const DEFAULT_ENV = {
  skyTop: '#0A2038', skyHorizon: '#3B5671', ground: '#071322',
  sunDir: [0.55, 0.85, 0.45], sunColor: '#FFF4E6', sunIntensity: 3.2,
  ambient: 1.0, softbox: 1.1, softboxDir: null, fog: 0, fogColor: null,
};
const MAX_LIGHTS = 8;

export function createMockEngine(E) {
  const device = createMockDevice();
  const uploadedList = [];
  const meshes = new WeakMap();
  class Item {
    constructor(scene, mesh, material, t = {}) {
      this.scene = scene; this.mesh = mesh; this.material = material || {};
      this.position = t.position || [0, 0, 0]; this.rotation = t.rotation || [0, 0, 0];
      this.scale = t.scale == null ? [1, 1, 1] : typeof t.scale === 'number' ? [t.scale, t.scale, t.scale] : t.scale;
      this.matrix = t.matrix || null; this.visible = t.visible ?? true;
    }
    set(o) { if (o.material) Object.assign(this.material, o.material); const { material, ...rest } = o; Object.assign(this, rest); return this; }
    world() { return this.matrix || E.mat4.trs(this.position, this.rotation, this.scale); }
    get transmissive() { return (this.material.transmission || 0) > 0; }
  }
  class Light {
    constructor(scene, o) {
      this.scene = scene;
      this.type = o.type || (o.end ? 'line' : 'point');
      this.position = o.position || [0, 1, 0]; this.end = o.end || null;
      this.color = o.color ?? '#FFFFFF'; this.intensity = o.intensity ?? 1;
      this.radius = o.radius ?? 3; this.size = o.size ?? 0.02;
      this.haze = o.haze ?? 0; this.hazeRadius = o.hazeRadius ?? null;
      this.shadow = false; this.visible = o.visible ?? true;
    }
    set(o) { Object.assign(this, o); if (o.end && !o.type) this.type = 'line'; return this; }
    remove() { this.scene.removeLight(this); }
  }
  class Scene {
    constructor(engine) {
      this.engine = engine; this.items = []; this.lights = []; this.env = { ...DEFAULT_ENV };
      this.update = null; this.onOpaque = null; this.onTransparent = null;
      this.shadow = { enabled: true, softness: 2.2, bias: 0.0006, transmissiveStrength: 0.35 };
    }
    add(mesh, material = {}, transform = {}) { const it = new Item(this, mesh, material, transform); this.items.push(it); return it; }
    remove(item) { const i = this.items.indexOf(item); if (i >= 0) this.items.splice(i, 1); }
    setEnvironment(env) { Object.assign(this.env, env); }
    getEnvironment() { return this.env; }
    addLight(o = {}) {
      if (this.lights.length >= MAX_LIGHTS) throw new Error('light limit ' + MAX_LIGHTS);
      const l = new Light(this, o); this.lights.push(l); return l;
    }
    removeLight(l) { const i = this.lights.indexOf(l); if (i >= 0) this.lights.splice(i, 1); }
    changed() {}
  }
  const engine = {
    device, uploadedList, time: 0,
    canvas: { getBoundingClientRect: () => ({ left: 0, top: 0, width: 1024, height: 1024 }), style: {}, addEventListener() {}, removeEventListener() {} },
    formats: { color: 'rgba16float', depth: 'depth32float', sampleCount: 4, shadow: 'depth32float' },
    layouts: { frame: {}, shadowFrame: {}, object: {}, trans: {}, empty: {} },
    emptyBindGroup: {},
    pipelines: {},
    viewports: [],
    _meshes: meshes,
    focus() {},
    material(m = {}) { return { ...E.MATERIAL_DEFAULTS, ...m }; },
    createScene() { return new Scene(engine); },
    upload(mesh) { return engine._upload(mesh); },
    /** Same buffer layout as engine.js _upload (stride 44), so captured draws decode like the real thing. */
    _upload(mesh) {
      if (!mesh) return { vb: {}, ib: {}, count: 0, bounds: null };
      let g = meshes.get(mesh); if (g) return g;
      const n = mesh.positions.length / 3, v = new Float32Array(n * 11);
      for (let i = 0; i < n; i++) {
        v.set(mesh.positions.subarray(i * 3, i * 3 + 3), i * 11);
        if (mesh.normals) v.set(mesh.normals.subarray(i * 3, i * 3 + 3), i * 11 + 3);
        if (mesh.uvs) v.set(mesh.uvs.subarray(i * 2, i * 2 + 2), i * 11 + 6);
        if (mesh.colors) v.set(mesh.colors.subarray(i * 3, i * 3 + 3), i * 11 + 8);
      }
      const vb = device.createBuffer({ size: v.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST, label: 'mesh-vb' });
      device.queue.writeBuffer(vb, 0, v);
      const ib = device.createBuffer({ size: Math.max(4, mesh.indices.byteLength + 3) & ~3, usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST, label: 'mesh-ib' });
      device.queue.writeBuffer(ib, 0, mesh.indices);
      vb._mesh = mesh; ib._mesh = mesh;
      g = { vb, ib, count: mesh.indices.length, bounds: mesh.bounds || E.computeBounds(mesh.positions) };
      meshes.set(mesh, g);
      uploadedList.push(mesh);
      return g;
    },
  };
  return engine;
}
