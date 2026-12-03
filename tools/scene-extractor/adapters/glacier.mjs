/**
 * Glacier adapter (scenes/glacier.js).
 *
 * Node keys: every drifting piece of `createGlacier` is a body ("floe") of 1..3 engine items (keel, ice, snow, or one
 * opaque merged mesh). The adapter names its items `floe:<body>:<part>` (body = index in handle.floes, part = index in
 * body.its), so the Unity biome can move all parts of a body together. The single static brash patch (the slush in the
 * lead and the wider cracks) is `slush`.
 *
 * Sidecar (the web scene builds all of this inside createGlacier and writes the sim texture only while it renders, so
 * the extractor's replay never captured it):
 *   glacier-sim    rgba32float nx x nz   r = 0 (h), g = 0 (foam), b = bedS = level - seabed height, a = inside   (the coast-family bed input)
 *   glacier-slush  float32 nx*nz         slushBase: foam floor along the fast-ice edges / in the cracks (glacier.js:730-732)
 *   glacier-ice    float32 96*96         distance (world units) from each cell centre to the nearest fast-ice cell, 0 = on ice
 *                                        (iceDist, glacier.js:591-613); the grid is GN = 96 over the footprint (-hw..hw, -hd..hd)
 *   glacier-floes  float32 stride 10     per body: x, z, r, mass, fb, kind (0 floe, 1 berg, 2 pancake, 3 brash), w, spin, phase, parts
 * Everything is recomputed with the same seeded builders, so it equals what createGlacier used.
 */
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const GN = 96;
const KIND = { floe: 0, berg: 1, pancake: 2, brash: 3 };

function inConvex(poly, p) {
  let sgn = 0;
  for (let k = 0; k < poly.length; k++) {
    const a = poly[k], b = poly[(k + 1) % poly.length];
    const c = (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
    if (c !== 0) { if (sgn === 0) sgn = Math.sign(c); else if (Math.sign(c) !== sgn) return false; }
  }
  return true;
}
const sm = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export default {
  keyFor(s, ctx) {
    if (ctx.role !== 'anim') return null;
    const floes = (ctx.handle && ctx.handle.floes) || [];
    for (let f = 0; f < floes.length; f++) {
      const p = floes[f].its.indexOf(s.item);
      if (p >= 0) return `floe:${f}:${p}`;
    }
    return 'slush';
  },

  async sidecar(ctx, writer) {
    const E = ctx.E, seed = ctx.opts.seed ?? 23;
    const { makeLayout, makeSeabed } = ctx.mod._glacierInternal;
    const coast = await import(pathToFileURL(path.join(ctx.protoDir, 'scenes', 'coast.js')).href);
    const { rrSdf } = coast._coastInternal;
    const D = ctx.mod.GLACIER_DIMS, slab = D.slab, nx = D.nx, nz = D.nz, level = D.level;
    const hw = slab.width / 2, hd = slab.depth / 2, r = slab.radius, dx = slab.width / nx, dz = slab.depth / nz;
    const N = nx * nz;

    // fast-ice plates (glacier.js buildFastIce: polys = the fast cells' polygons)
    const layout = makeLayout(seed);
    const polys = layout.cells.filter((c) => c.fast).map((c) => c.poly);
    const plateAt = (p) => { for (const q of polys) if (inConvex(q, p)) return true; return false; };
    const gdx = (2 * hw) / GN, gdz = (2 * hd) / GN;
    const occ = new Uint8Array(GN * GN), dist = new Float32Array(GN * GN);
    for (let j = 0; j < GN; j++) for (let i = 0; i < GN; i++) occ[j * GN + i] = plateAt([-hw + (i + 0.5) * gdx, -hd + (j + 0.5) * gdz]) ? 1 : 0;
    const R = 6;
    for (let j = 0; j < GN; j++) for (let i = 0; i < GN; i++) {
      const c = j * GN + i;
      if (occ[c]) { dist[c] = 0; continue; }
      let best = (R + 1) * gdx;
      for (let b = -R; b <= R; b++) for (let a = -R; a <= R; a++) {
        const ii = i + a, jj = j + b;
        if (ii < 0 || jj < 0 || ii >= GN || jj >= GN || !occ[jj * GN + ii]) continue;
        best = Math.min(best, Math.hypot(a * gdx, b * gdz));
      }
      dist[c] = best;
    }
    const iceDist = (x, z) => {
      const i = Math.max(0, Math.min(GN - 1, Math.floor((x + hw) / gdx))), j = Math.max(0, Math.min(GN - 1, Math.floor((z + hd) / gdz)));
      return dist[j * GN + i];
    };

    // bed + slush base (glacier.js:720-733)
    const bedShape = makeSeabed(seed), n = E.makeNoise(seed + 41);
    const tex = new Float32Array(N * 4), slush = new Float32Array(N);
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const c = j * nx + i, x = -hw + (i + 0.5) * dx, z = -hd + (j + 0.5) * dz;
      const inside = rrSdf(x, z, hw, hd, r) <= 0 ? 1 : 0;
      tex[c * 4 + 2] = level - bedShape.height(x, z);
      tex[c * 4 + 3] = inside;
      const dI = iceDist(x, z);
      slush[c] = dI <= 0 ? 0.4 : 0.36 * sm(0.06, 0.0, dI) * (0.6 + 0.4 * n.value2(x * 14, z * 14));
    }
    writer.add('glacier-sim', tex, { kind: 'texture', format: 'rgba32float', width: nx, height: nz, depth: 1, bytesPerPixel: 16, elementType: 'float32', label: 'glacier-sim' });
    writer.add('glacier-slush', slush, { kind: 'data', elementType: 'float32', width: nx, height: nz, label: 'glacier-slush' });
    writer.add('glacier-ice', dist, { kind: 'data', elementType: 'float32', width: GN, height: GN, label: 'glacier-ice' });

    const bodies = (ctx.handle && ctx.handle.floes) || [];
    const table = new Float32Array(bodies.length * 10);
    bodies.forEach((f, k) => {
      table.set([f.x, f.z, f.r, f.mass, f.fb, KIND[f.kind] ?? 0, f.w, f.spin, f.phase, f.its.length], k * 10);
    });
    writer.add('glacier-floes', table, { kind: 'data', elementType: 'float32', stride: 40, width: 10, height: bodies.length, label: 'glacier-floes' });
  },

  meta(ctx) {
    const bodies = (ctx.handle && ctx.handle.floes) || [];
    const count = { floe: 0, berg: 0, pancake: 0, brash: 0 };
    for (const f of bodies) count[f.kind] = (count[f.kind] || 0) + 1;
    return { floeStride: 10, floeKinds: ['floe', 'berg', 'pancake', 'brash'], bodies: bodies.length, counts: count, iceGrid: GN };
  },
};
