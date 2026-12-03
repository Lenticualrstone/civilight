/**
 * Crystal cave adapter (scenes/crystal-cave.js createCrystalCave).
 *
 * The rock is ONE custom opaque draw with a 15-float vertex (pos, normal, albedo, a = [wet, druse, sky visibility, flow],
 * b = [translucency, glass]). The capture keeps only one float32x3 colour and one float32x2 uv, so `a` is lost, and the
 * uv (b) would depend on the importer's V flip. The Unity biome therefore builds the rock mesh itself from the sidecar:
 *   cave-rock-v     float32 stride 15   exactly rb.pack(base) (world/engine space, y already lifted by base)
 *   cave-rock-i     uint32              rb.I (triangles oriented outward by rb.orient())
 * The glb node custom:rock stays (default capture) but the biome hides it.
 *
 * Picking (crystal-cave.js pick :2118-2156) needs the scene's builder state:
 *   cave-field      float32 NX^3        G.S, the signed distance grid (negative in rock), index i + NX*(j + NX*k),
 *                                        local coordinates (y above the cube bottom): x = ox + i*h, y = oy + j*h, z = oz + k*h
 *   cave-floor      float32 FN*FN       shape.floor(x, z) (analytic, above the cube bottom) sampled on a FN x FN grid over
 *                                        [-1.15, 1.15]^2 (node centres at -1.15 + i * 2.3/(FN-1)), for the pool test
 *   cave-pools      float32 stride 5    per pool (main first, then the gours): x, z, r, lobe phase, level (above the bottom)
 *   cave-picks      float32 stride 9    cr.picks: type (0 sphere, 1 segment), a xyz (sphere centre), b xyz, radius, key
 * Grid parameters are in scene.json adapter.meta and repeated as cave-grid (float32: NX, h, ox, oy, oz, FN, base, n verts).
 * Everything is rebuilt with the same seeded builders (seed = opts.seed ?? 11, derivePalette({})), checked against the
 * captured rock draw.
 */
const FN = 256;

let built = null;
let capturedRock = null;

function build(ctx) {
  if (built) return built;
  const mod = ctx.mod;
  const I = mod && mod._caveInternal;
  if (!I || !mod.CAVE_DIMS || !mod.derivePalette) throw new Error('cave adapter: _caveInternal / CAVE_DIMS / derivePalette missing');
  const seed = (ctx.opts && ctx.opts.seed) ?? 11;
  const pal = mod.derivePalette((ctx.opts && ctx.opts.palette) || {});
  const base = mod.CAVE_DIMS.base;
  const shape = I.makeShape(seed);
  const rock = I.buildRock(shape, pal, seed);
  const cr = I.buildCrystals(shape, rock.G, base, seed);
  built = { seed, base, shape, rock, cr, packed: rock.rb.pack(base), indices: Uint32Array.from(rock.rb.I) };
  return built;
}

export default {
  customKey(draw) {
    if (draw && draw.label === 'cave-rock') capturedRock = draw.mesh || null;
    return '';
  },

  sidecar(ctx, writer) {
    const B = build(ctx);
    const { rock, shape, cr, base, packed, indices } = B;
    const n = rock.rb.count;

    // the rebuilt rock must be the one the scene drew
    if (capturedRock) {
      const cp = capturedRock.positions, ci = capturedRock.indices;
      if (!cp || cp.length !== n * 3) throw new Error(`cave adapter: rock vertex count ${n} != captured ${cp ? cp.length / 3 : 0}`);
      if (!ci || ci.length !== indices.length) throw new Error(`cave adapter: rock index count ${indices.length} != captured ${ci ? ci.length : 0}`);
      for (let v = 0; v < n; v += 997) {
        for (let c = 0; c < 3; c++) {
          if (Math.abs(cp[v * 3 + c] - packed[v * 15 + c]) > 1e-5) throw new Error(`cave adapter: rock vertex ${v} differs from the capture`);
        }
      }
      for (let k = 0; k < ci.length; k += 1009) if (ci[k] !== indices[k]) throw new Error(`cave adapter: rock index ${k} differs from the capture`);
    } else {
      console.warn('[cave adapter] rock draw not captured: the rebuilt rock could not be checked against it');
    }

    writer.add('cave-rock-v', packed, { kind: 'data', elementType: 'float32', stride: 60, width: n, label: 'cave-rock-v' });
    writer.add('cave-rock-i', indices, { kind: 'data', elementType: 'uint32', width: indices.length, label: 'cave-rock-i' });

    const G = rock.G;
    writer.add('cave-field', G.S, { kind: 'data', elementType: 'float32', width: G.NX, height: G.NX, depth: G.NX, label: 'cave-field' });

    const fl = new Float32Array(FN * FN);
    for (let k = 0; k < FN; k++) for (let i = 0; i < FN; i++) {
      const x = -1.15 + (i * 2.3) / (FN - 1), z = -1.15 + (k * 2.3) / (FN - 1);
      fl[i + k * FN] = shape.floor(x, z);
    }
    writer.add('cave-floor', fl, { kind: 'data', elementType: 'float32', width: FN, height: FN, label: 'cave-floor' });

    const pools = [];
    for (const p of shape.pools) pools.push(p.x, p.z, p.r, p.ph, p.level);
    writer.add('cave-pools', new Float32Array(pools), { kind: 'data', elementType: 'float32', stride: 20, width: shape.pools.length, label: 'cave-pools' });

    const picks = [];
    for (const k of cr.picks) {
      if (k.type === 'sphere') picks.push(0, k.c[0], k.c[1], k.c[2], 0, 0, 0, k.r, k.key);
      else picks.push(1, k.a[0], k.a[1], k.a[2], k.b[0], k.b[1], k.b[2], k.r, k.key);
    }
    writer.add('cave-picks', new Float32Array(picks), { kind: 'data', elementType: 'float32', stride: 36, width: cr.picks.length, label: 'cave-picks' });

    writer.add('cave-grid', new Float32Array([G.NX, G.h, G.ox, G.oy, G.oz, FN, base, n]), { kind: 'data', elementType: 'float32', label: 'cave-grid' });
  },

  meta(ctx) {
    const B = build(ctx);
    const G = B.rock.G;
    return {
      seed: B.seed, base: B.base, rockVertices: B.rock.rb.count, rockIndices: B.indices.length, rockStride: 15,
      fieldNX: G.NX, fieldH: G.h, fieldOrigin: [G.ox, G.oy, G.oz], floorN: FN,
      pools: B.shape.pools.length, picks: B.cr.picks.length, drips: B.rock.drips.length, segs: B.cr.segs.length,
    };
  },
};
