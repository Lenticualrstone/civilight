/**
 * basalt adapter (basalt-cliffs.js).
 *  - keyFor: glass columns -> `glass:<n>` (scene order, n = 0..50), the opaque aqua core -> `core`, so the Unity biome can
 *    find them (extra depth pass, back-to-front queue tie-break) without relying on item indices.
 *  - sidecar `basalt-maker`: the wave maker's cell table, float32 [cell, u, v, w] per entry (basalt-cliffs.js ~L480):
 *      cell = j*nx+i of a wet cell with weight w > 0.01, u = 0.447x + 0.894z (distance along the swell), v = 0.894x - 0.447z,
 *      w = sm(0.5, 0.68, coast(x,z)) * sm(-0.02, -0.16, rrSdf(x,z)).
 *    It needs shape.coast (seeded fbm noise), which the Unity side does not re-port. The sponge layer, ghost cells and the
 *    shore (spray) list are derived from the basalt-sim texture in C# (no noise involved).
 */
const cl = (x) => Math.max(0, Math.min(1, x));
const sm = (a, b, x) => { const t = cl((x - a) / (b - a)); return t * t * (3 - 2 * t); };
function rrSdf(x, z, hw, hd, r) {   // coast.js rrSdf
  const qx = Math.abs(x) - (hw - r), qz = Math.abs(z) - (hd - r);
  return Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - r;
}

export default {
  keyFor(s, ctx) {
    if (ctx.role !== 'item') return null;
    const m = s.material || {};
    if ((m.transmission || 0) > 0) {
      const glass = ctx.snap.filter((x) => (x.material.transmission || 0) > 0);
      return `glass:${glass.indexOf(s)}`;
    }
    if (m.clearcoat === 1 && m.roughness === 0.12 && m.castShadow === false) return 'core';
    return null;
  },
  sidecar(ctx, writer) {
    const sim = ctx.handle && ctx.handle.sim;
    const internal = ctx.mod && ctx.mod._basaltInternal;
    const dims = ctx.mod && ctx.mod.BASALT_DIMS;
    if (!sim || !internal || !dims) throw new Error('basalt adapter: handle.sim / _basaltInternal / BASALT_DIMS missing');
    const seed = (ctx.opts && ctx.opts.seed) ?? 17;
    const shape = internal.makeShape(seed);
    const { nx, nz, dx, dz, wet } = sim;
    const hw = dims.slab.width / 2, hd = dims.slab.depth / 2, r = dims.slab.radius;
    const out = [];
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const c = j * nx + i; if (!wet[c]) continue;
      const x = -hw + (i + 0.5) * dx, z = -hd + (j + 0.5) * dz, s = shape.coast(x, z), u = 0.447 * x + 0.894 * z;
      const w = sm(0.5, 0.68, s) * sm(-0.02, -0.16, rrSdf(x, z, hw, hd, r));
      if (w > 0.01) out.push(c, u, 0.894 * x - 0.447 * z, w);
    }
    writer.add('basalt-maker', new Float32Array(out), { kind: 'storage', elementType: 'float32', label: 'basalt-maker' });
  },
  meta() { return { glassKey: 'glass:<n>', coreKey: 'core', makerEntry: 'basalt-maker', makerStride: 4 }; },
};
