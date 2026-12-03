/**
 * Sidecar `<id>.data.bin`: raw little-endian blobs for everything the WGSL reads that is not a mesh
 * (sim/bake textures, storage and uniform buffers, instance data). scene.json `sidecar.entries[]` indexes it.
 */
const align16 = (n) => (n + 15) & ~15;

export class SidecarWriter {
  constructor({ maxEntry = 24 << 20, maxTotal = 96 << 20 } = {}) {
    this.entries = []; this.parts = []; this.size = 0; this.names = new Set(); this.maxEntry = maxEntry; this.maxTotal = maxTotal; this.skipped = [];
  }
  uniqueName(name) {
    const base = String(name || 'data').replace(/[^A-Za-z0-9_.:-]+/g, '_');
    let n = base, k = 1;
    while (this.names.has(n)) n = `${base}#${k++}`;
    this.names.add(n);
    return n;
  }
  /** data: TypedArray | Uint8Array. meta is merged into the descriptor (kind, format, width, ...). */
  add(name, data, meta = {}) {
    const bytes = ArrayBuffer.isView(data) ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength) : new Uint8Array(data);
    if (bytes.byteLength === 0) return null;
    if (bytes.byteLength > this.maxEntry || this.size + bytes.byteLength > this.maxTotal) {
      this.skipped.push({ name, bytes: bytes.byteLength, reason: bytes.byteLength > this.maxEntry ? 'entry-too-large' : 'total-too-large' });
      return null;
    }
    const entry = {
      name: this.uniqueName(name), kind: 'data', elementType: ArrayBuffer.isView(data) ? data.constructor.name.replace('Array', '').toLowerCase() : 'uint8',
      format: '', width: 0, height: 0, depth: 0, bytesPerPixel: 0, stride: 0,
      ...meta, offset: this.size, byteLength: bytes.byteLength,
    };
    const padded = align16(bytes.byteLength);
    const part = new Uint8Array(padded); part.set(bytes);
    this.parts.push(part); this.size += padded;
    this.entries.push(entry);
    return entry;
  }
  finish(file) {
    if (!this.entries.length) return { bin: null, descriptor: { file: '', bytes: 0, entries: [], skipped: this.skipped } };
    const bin = Buffer.alloc(this.size);
    let o = 0;
    for (const p of this.parts) { bin.set(p, o); o += p.byteLength; }
    return { bin, descriptor: { file, bytes: bin.byteLength, entries: this.entries, skipped: this.skipped } };
  }
}

/** Dump every texture / storage / uniform buffer the scene wrote to (state at the time of the call). */
export function collectDeviceData(device, writer) {
  device._textures.forEach((t, i) => {
    if (!t._data || !t._writes) return;
    const bpp = t._bpp || 0;
    const entry = writer.add(t.label || `tex${i}`, t._data, {
      kind: 'texture', format: t.format, width: t.size.width, height: t.size.height, depth: t.size.depth, bytesPerPixel: bpp,
      elementType: /float/.test(t.format) ? (/16/.test(t.format) ? 'float16' : 'float32') : /uint/.test(t.format) ? 'uint' : 'unorm8', label: t.label,
    });
    void entry;
  });
  const U = globalThis.GPUBufferUsage;
  device._buffers.forEach((b, i) => {
    if (!b._bytes || !b._writes) return;
    if (b.usage & (U.VERTEX | U.INDEX)) return;
    const kind = b.usage & U.STORAGE ? 'storage' : b.usage & U.UNIFORM ? 'uniform' : '';
    if (!kind) return;
    // Round the dump to whole floats; all engine/scene buffers are f32 or u32 blocks.
    const len = b._bytes.byteLength & ~3;
    writer.add(b.label || `${kind}${i}`, b._bytes.subarray(0, len), { kind, elementType: 'float32', label: b.label });
  });
}
