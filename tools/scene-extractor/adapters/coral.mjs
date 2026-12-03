/**
 * coral adapter (coral-reef.js).
 *  - keyFor: the three engine items after the shadow-catcher floor get stable keys (floor-top, floor-skirt, rocks).
 *  - customKey: the two reef draws of the onOpaque hook (rigid corals first, swaying fans / soft corals / anemones /
 *    seagrass second) become `reef` and `reef:sway`; the others keep the default label tails (fish, ray, water).
 *    It also re-encodes the reef meshes' TEXCOORD_0.y. The web stores `id + phase` (0 .. 12.999) there; glTFast imports
 *    v as 1 - v, and whether a mesh arrives flipped cannot be read back reliably at run time, so the value is written as
 *    0.5 + (id + phase) / 32. The shader decodes abs(v - 0.5) * 32, which is identical for v and 1 - v.
 *  - sidecar: the scene data only the JS builders have (the Unity side has no fbm / simplex noise port):
 *      coral-height     R32F texture, 385 x 385, shape.height(x, z) (block-local, base NOT added) on the closed square
 *                       [-1.15, 1.15]^2, row j = z, column i = x, step 2.3 / 384. Bilinear on the Unity side.
 *      coral-rocks      float32 [x, z, rx, ry, rz, rot, cy] per rock outcrop (rockList(shape)); the Unity side evaluates
 *                       rockTopAt analytically, so the rock edges stay sharp.
 *      coral-obstacles  float32 [x, y, z, r] per fish obstacle, WORLD y (base added): reef.obstacles + one sphere per rock
 *                       (coral-reef.js:1666-1668).
 *      coral-hosts      float32 [x, y, z, r] per anemone top (world y), in the web order (the first two host the clownfish).
 *      coral-vents      float32 [x, y, z, gap] per ambient bubble vent (coral-reef.js:1803-1807), y = ground + 0.01 (world).
 *    All of it is rebuilt with the scene's own builders and the same seed / density as the extraction (opts.seed ?? 7,
 *    opts.density ?? 1), so it is the exact state createCoralReef used.
 */
const N = 385;
const HALF = 1.15;   // CORAL_REEF_DIMS.slab.width / 2

export default {
  keyFor(s, ctx) {
    if (ctx.role !== 'item') return null;
    return { 1: 'floor-top', 2: 'floor-skirt', 3: 'rocks' }[s.index] || null;
  },
  customKey(draw, ctx) {
    if (draw.label !== 'coral-reef-reef') return '';
    ctx.__coralReefDraws = (ctx.__coralReefDraws || 0) + 1;
    const uv = draw.mesh && draw.mesh.uvs;
    if (uv && !draw.mesh.__coralEncoded) {
      const e = new Float32Array(uv.length);
      for (let i = 0; i < uv.length; i += 2) { e[i] = uv[i]; e[i + 1] = 0.5 + uv[i + 1] / 32; }
      draw.mesh.uvs = e;
      draw.mesh.__coralEncoded = true;
    }
    return ctx.__coralReefDraws === 1 ? 'reef' : 'reef:sway';
  },
  sidecar(ctx, writer) {
    const internal = ctx.mod && ctx.mod._coralReefInternal;
    const dims = ctx.mod && ctx.mod.CORAL_REEF_DIMS;
    if (!internal || !dims) throw new Error('coral adapter: _coralReefInternal / CORAL_REEF_DIMS missing');
    const seed = (ctx.opts && ctx.opts.seed) ?? 7;
    const density = (ctx.opts && ctx.opts.density) ?? 1;
    const base = dims.base;
    const shape = internal.makeShape(seed);
    const rocks = internal.rockList(shape);
    const reef = internal.buildReef(shape, rocks, seed, density);

    // rockTopAt (coral-reef.js:271-279, not exported)
    const rockTopAt = (x, z) => {
      let best = -1;
      for (const r of rocks) {
        const c = Math.cos(r.rot), s = Math.sin(r.rot), dx = x - r.x, dz = z - r.z;
        const lx = (c * dx - s * dz) / r.rx, lz = (s * dx + c * dz) / r.rz, q = lx * lx + lz * lz;
        if (q < 0.92) best = Math.max(best, r.cy + r.ry * Math.sqrt(1 - q) * 0.9);
      }
      return best;
    };
    const ground = (x, z) => base + Math.max(shape.height(x, z), rockTopAt(x, z));

    const grid = new Float32Array(N * N);
    const step = (2 * HALF) / (N - 1);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) grid[j * N + i] = shape.height(-HALF + i * step, -HALF + j * step);
    writer.add('coral-height', grid, { kind: 'texture', elementType: 'float32', format: 'r32float', width: N, height: N, bytesPerPixel: 4, label: 'coral-height' });

    writer.add('coral-rocks', new Float32Array(rocks.flatMap((r) => [r.x, r.z, r.rx, r.ry, r.rz, r.rot, r.cy])), { kind: 'storage', elementType: 'float32', label: 'coral-rocks' });

    const obstacles = reef.obstacles.map(([x, y, z, r]) => [x, y + base, z, r]);
    for (const r of rocks) obstacles.push([r.x, base + r.cy, r.z, Math.max(r.rx, r.rz) * 1.05]);
    writer.add('coral-obstacles', new Float32Array(obstacles.flat()), { kind: 'storage', elementType: 'float32', label: 'coral-obstacles' });

    const hosts = reef.hosts.map(([x, y, z, r]) => [x, y + base, z, r]);
    writer.add('coral-hosts', new Float32Array(hosts.flat()), { kind: 'storage', elementType: 'float32', label: 'coral-hosts' });

    const vents = [];
    for (let k = 0; k < 3; k++) {
      const r = rocks[(k * 4 + 1) % rocks.length], a = k * 2.1;
      const x = r.x + Math.cos(a) * r.rx * 0.8, z = r.z + Math.sin(a) * r.rz * 0.8;
      vents.push([x, ground(x, z) + 0.01, z, 0.5 + 0.4 * k]);
    }
    writer.add('coral-vents', new Float32Array(vents.flat()), { kind: 'storage', elementType: 'float32', label: 'coral-vents' });
  },
  meta() {
    return { heightEntry: 'coral-height', heightSize: N, half: HALF, rocksEntry: 'coral-rocks', rockStride: 7, obstaclesEntry: 'coral-obstacles', hostsEntry: 'coral-hosts', ventsEntry: 'coral-vents' };
  },
};
