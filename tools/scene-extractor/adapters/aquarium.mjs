/**
 * Aquarium adapter (scenes/aquarium.js).
 *
 * The web scene builds the school's world inside createAquarium (sand shape, rocks, kelp holdfasts) and keeps it in
 * closures, so the extractor's replay never captured it. The Unity school (AquariumFishSim) steers around exactly
 * these, so the adapter recomputes them with the scene's own builders (same seed, same rng order) and writes:
 *
 *   aquarium-sand    float32 N*N (N = 257)   shape.height(x, z) above the block base (no +0.12), sampled on the grid
 *                                            x = -1.15 + i * 2.3 / (N - 1), z likewise (row j = z index); bilinear in Unity
 *   aquarium-rocks   float32 stride 4        per rock: c.x, c.y, c.z (world, base included), r      (aquarium.js:775-781)
 *   aquarium-stalks  float32 stride 2        per kelp holdfast: x, z                                (buildPlants().stalks)
 *
 * Node keys are left to the extractor defaults (floor:floor, item:1 sand top, item:2 sand skirt, item:3..11 rocks,
 * item:12 pebbles, custom:kelp, custom:fish, custom:water).
 */
const N = 257;

export default {
  async sidecar(ctx, writer) {
    const seed = ctx.opts.seed ?? 11;
    const mod = ctx.mod;
    const { makeShape, buildPlants } = mod._aquariumInternal;
    const D = mod.AQUARIUM_DIMS, ROCKS = mod.AQUARIUM_ROCKS;
    const base = D.base;
    const shape = makeShape(seed);

    // sand height grid over the slab footprint
    const hw = D.slab.width / 2, hd = D.slab.depth / 2;
    const grid = new Float32Array(N * N);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const x = -hw + (i / (N - 1)) * 2 * hw, z = -hd + (j / (N - 1)) * 2 * hd;
      grid[j * N + i] = shape.height(x, z);
    }
    writer.add('aquarium-sand', grid, { kind: 'data', elementType: 'float32', width: N, height: N, label: 'aquarium-sand' });

    // rocks (aquarium.js:775-781: positions and radii are pure arithmetic, the rng only drives the displacement)
    const lift = 0.35;
    const rocks = [], table = [];
    ROCKS.forEach(([x, z, rad, sy0, up = 0]) => {
      const ground = shape.height(x, z) + up;
      const sy = Math.min(sy0, (D.level - 0.07 - ground) / (rad * (1 + lift)));
      const c = [x, base + ground + rad * sy * lift, z];
      const r = rad * Math.max(1.12, sy) * 1.05;
      rocks.push({ x, z, foot: rad * 1.1, c, r });
      table.push(c[0], c[1], c[2], r);
    });
    writer.add('aquarium-rocks', new Float32Array(table), { kind: 'data', elementType: 'float32', stride: 16, width: 4, height: rocks.length, label: 'aquarium-rocks' });

    // kelp holdfasts
    const pal = mod.derivePalette(ctx.opts.palette || {});
    const plants = buildPlants(shape, pal, rocks, seed);
    const st = [];
    for (const s of plants.stalks) st.push(s[0], s[1]);
    if (st.length) writer.add('aquarium-stalks', new Float32Array(st), { kind: 'data', elementType: 'float32', stride: 8, width: 2, height: plants.stalks.length, label: 'aquarium-stalks' });
  },

  meta() { return { sandGrid: N, rockStride: 4, stalkStride: 2 }; },
};
