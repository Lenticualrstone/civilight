/**
 * Example adapter (also used in production): names the three palms' parts so a Unity biome script can Find("palm:0:trunk").
 * Adapter contract (every export is optional), see SCHEMA.md "Adapters":
 *   keyFor(snap, ctx)     -> string | { key, extras }   key for an engine item (ctx.role is item|anim|floor)
 *   customKey(draw, ctx)  -> string                     key for a custom-pass mesh
 *   customs(ctx)          -> [{ key, role?, mesh, material, position, rotation, scale, extras }]   extra nodes
 *   sidecar(ctx, writer)  -> void                       writer.add(name, typedArray, meta) extra blobs
 *   meta(ctx)             -> object                     copied to scene.json adapter.meta
 * ctx = { E, b, mod, engine, scene, handle, opts, snap, camera, sidecar, protoDir, survey }
 */
const PARTS = ['trunk', 'fronds', 'coconuts'];
export default {
  keyFor(s, ctx) {
    if (ctx.role !== 'anim') return null;
    const anim = ctx.snap.filter((x) => ctx.survey.moved.has(x.item));
    const k = anim.indexOf(s);
    return `palm:${Math.floor(k / PARTS.length)}:${PARTS[k % PARTS.length]}`;
  },
  meta() { return { palmParts: PARTS }; },
};
