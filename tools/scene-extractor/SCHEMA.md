# Extractor output, schema v2

`node tools/scene-extractor/extract-biomes.mjs <protoDir> <outDir> [biomeId]` writes, per biome:

| file | content |
|---|---|
| `<id>/<id>.glb` | glTF 2.0: every engine item + custom-pass geometry |
| `<id>/scene.json` | metadata below (`schemaVersion: 2`); safe for `JsonUtility` (fixed types, no nulls, no dynamic-key maps) |
| `<id>/<id>.data.bin` | sidecar blobs; only present when `sidecar.entries` is non-empty. Do not copy it into `Resources` (StreamingAssets only) |
| `biomes-manifest.json` | catalog (`schemaVersion`, per biome: paths, bytes, vertices, nodes, animated count) |

Related: `check.mjs` (verifies the above), `survey.mjs` (prints what `update` animates), `adapters/<id>.mjs` (optional per biome), `lib/*.mjs`.

Everything is **engine space** (right-handed, Y up) and written raw: no axis flip, no normalisation, no sRGB conversion of vertex data.
The glTF-to-Unity conversion (X flip) is glTFast's job; the parity spec section 1.1 says this behaviour is recalled, not verified, so R1 must confirm it
with one asymmetric item (coast rock). Also unverified here: how glTFast imports `COLOR_0` as float VEC3 (it should keep the floats as vertex colours),
whether it flips `TEXCOORD_0.y` (engine uv is raw data in custom meshes, so the flip must be undone or disabled), and that it keeps node `extras`.

## glb

### Nodes

`name = "<role>:<key>"`; `extras = { role, key, itemIndex, transmissive, visible, ... }`. Names are unique per glb (a collision gets `~2`, `~3`).
Look nodes up by key (the part after the first `:`), never by index. `ctx.Find("palm:0:trunk")` should match `anim:palm:0:trunk` or `item:palm:0:trunk`.

| role | meaning |
|---|---|
| `item` | static engine item (`scene.add`). Default key = scene item index (`item:12`) |
| `anim` | item that `scene.update` moves or recolours (survey diff over 240 frames, dt 1/30). Never merge or batch. `extras.animKind` = `move` / `material` / `both` |
| `floor` | the 240 x 240 shadow-catcher plane (`castShadow:false`). Use as shadow catcher / ground colour |
| `custom` | mesh the biome only draws from `onOpaque` / `onTransparent` (water, rock, crystals, foliage, grass, fish base mesh...). Key = pipeline label tail (`water`, `fish`, `fish:1`) |

Item and anim nodes can have a biome-specific key from `adapters/<id>.mjs` (e.g. island: `palm:0:trunk`, `palm:0:fronds`, `palm:0:coconuts`).
Items that start invisible (`visible=false` at frame 0, e.g. lava's fallback surface) are exported with `extras.visible = false`: **call SetActive(false)** on them.

Custom node extras: `pass` (`opaque` | `transparent`: which hook drew it), `blend` (`none` | `additive` | `premultiplied` | `alpha`; note the engine's own water/trans
pipelines have no blend state, see spec 0.6), `pipeline` (label), `drawOrder` (position in the hook's draw list: use it for queue values, spec 1.7),
`kindGuess` (`water` | `crystal` | `surface`, from the label only), `standIn` (`show` | `hide`: whether drawing it with Civilight/Standard is a reasonable
placeholder; `hide` for transparent-pass, additive, instanced and particle-like draws), `instanced` (instance count, 0 = not instanced), `instanceData` (sidecar entry, when captured),
`layout` (vertex attribute formats of the source buffer). Custom materials are neutral on purpose (`custom_<tail>`, white x vertex colour); the real look is in the biome script.

### Meshes

Raw float32: `POSITION`, `NORMAL`, `TEXCOORD_0` (VEC2), `COLOR_0` (VEC3, not normalised, **written whenever the mesh has it, whatever material.extras.vertexColors says**).
Custom meshes carry shader data in them (coast water: `col.x` = top surface, `col.y` = glass wall; coral: `uv.y = materialId + phase`). Indices are uint32.
Meshes and materials are shared between nodes that use the same engine mesh/material.

### Materials

glTF core: `baseColorFactor` (linear, alpha always 1, transmission is not alpha), metallic, `roughnessFactor` clamped to [0.02, 1], `emissiveFactor` clamped to 1, `alphaMode` OPAQUE
(transmissive items are flagged on the node, `extras.transmissive`), `doubleSided`.
`material.extras` is the source of truth (every `MATERIAL_DEFAULTS` key resolved):

`color`, `roughness` (raw) / `roughnessEngine` (max 0.02), `metal`, `clearcoat`, `clearcoatRoughness`, `specular`, `emissive`, `emissiveStrength`,
`emissiveHDR` (= linear emissive x strength, **unclamped**, up to ~22), `scatter`, `transmission`, `ior`, `thickness`, `refraction`, `attenuationColor`,
`attenuationDistance`, `dispersion`, `bands` (`[{rgbLinear, at}]` or null), `bandSoftness`, `bandRange` (`[minY, maxY]` object space, resolved from mesh bounds when the
scene leaves it out), `innerFaces`, `vertexColors`, `doubleSided`, `castShadow`, `receiveShadow`, `water` (always false for extractor output). All colours are linear float3.

## scene.json

```
schemaVersion 2, extractor, id, label, category, cube, hint
tap (bool), tapType ("" | "pointerdown" | "tap")        // viewer.html: cave, cforest, mesa are tap-only; mesa tapType "tap"
camera   { fov 30, yaw 0.62, near 0.05, far 200, lift, base, targetY (= base + lift), pitch, distance,
           minDistance, maxDistance, minPitch, maxPitch }   // from viewer.html, pitch default 0.5 / dist 7.2
dims     raw <ID>_DIMS export (free-form, JsonUtility ignores it)
environment {
  skyTop, skyHorizon, ground, sunColor, fogColor          "#RRGGBB" (sRGB), and *Linear float[3] of each
  sunDir float[3] raw, sunDirNormalized float[3], sunIntensity
  ambientColor float[3] linear (0,0,0 when ambient was a number), envIntensity, ambientIsColor
  softbox (default 1.1), softboxDir float[3] resolved (default normalize(sun.x*0.8, sun.y+0.5, sun.z*0.8)), softboxDirIsDefault
  fog (density), fogColorIsDefault (true: fogColor == skyHorizon)
}
shadow   { enabled, softness, bias, transmissiveStrength, hasFit, fitCenter float[3], fitRadius }
lights[] { index, type "point"|"line", isLine, position, end (= position for points), color, colorLinear, intensity, radius, size,
           haze, hazeRadius (resolved, default radius*0.5), hazeRadiusIsDefault, visible }       // state at frame 0
params[] { key, label, isBool, min, max, step, defaultValue }    // viewer.html OPTS (booleans 0/1)
palette  { name, hidden, hasDerive, entries[] { key, color "#RRGGBB", linear float[3] } }   // <ID>_PALETTE; hidden = viewer NO_PALETTE
animated string[]            // node names (role "anim") that update() moves or recolours
animatedDetail { moved[], materials[], lights int[] (indices into lights[]), environment, shadow, spawnedItems, removedItems, frames, dt, updateError }
hooks { update, onOpaque, onTransparent, onShadow }
nodeIndex[] { name, role, itemIndex }        // engine items only
customDraws[] { hook, pass, order, label, blend, depthWrite, depthCompare, cull, doubleSided, instances, indexCount, exported ("custom:<key>" or ""), skip, vertexCount? }
   // EVERY draw the onOpaque/onTransparent hooks issue, in order. skip = depth-only | depth-prepass | procedural | indirect | no-buffers |
   // duplicate | undecodable | already-an-item. "procedural" = particles/fullscreen/vertex-pulled draws with no vertex buffer (the biome script must re-create them).
captureErrors[]              // exceptions from the replayed hooks; must be empty (check.mjs fails otherwise)
uncaptured[] { vertices, triangles }   // meshes uploaded but never exported (e.g. depth-only prepass copies); never exported as white items
hiddenItems                  // items exported with visible=false
sidecar { file, bytes, entries[], skipped[] }
adapter { used, meta }
stats { nodes, meshes, materials, vertices, uniqueVertices, triangles, roles{}, glbBytes, sidecarBytes }
```

`hasCustomOpaquePass` / `hasCustomTransparentPass` (v1 fields) are kept. `environment.ambient` (number-or-colour) is intentionally gone: use `ambientColor` + `envIntensity`
(frame packing, spec 1.2: number -> rgb 0, w = number; colour -> rgb = linear, w = envIntensity).

The survey and the viewer state are taken at engine time 0 (items, lights, environment, shadow are snapshotted before `update` runs, and scenes are seeded so output is deterministic).

## Sidecar `<id>.data.bin`

Little-endian, every entry starts on a 16-byte boundary. `sidecar.entries[]`:
`{ name, kind, elementType, format, width, height, depth, bytesPerPixel, stride, offset, byteLength, label }`.

| kind | content |
|---|---|
| `texture` | tightly packed rows, `format` is the WebGPU format (`rgba32float` for the coast-family sim state `*-sim`, `river-data` flow bake, `rainforest-water`). Value at the time of the replay (initial state) |
| `storage` | storage-buffer bytes (desert `*-wind-hm` heightmap and `*-wind-pt` particle table, reused by black and snowfield) |
| `uniform` | last uniform block a hook wrote (per-biome constants: `coast-water`, `crystal-cave`, `lava-u`...). Layout = the WGSL struct of that pipeline |
| `instances` | per-instance vertex buffer of an instanced custom draw (`stride` bytes per instance), referenced by the node's `extras.instanceData`. Many are empty at replay time because the boids/paths run on the CPU |

Entries are filtered by usage, so engine mesh buffers are never in the sidecar. Caps: 24 MB per entry, 96 MB total (`sidecar.skipped` lists what was dropped).

## Adapters (`adapters/<id>.mjs`)

Optional, default export, every member optional:

```js
export default {
  keyFor(snap, ctx)    { /* -> 'palm:0:trunk' | { key, extras } ; ctx.role is item|anim|floor ; snap = { item, index, mesh, material, position, rotation, scale, matrix, visible } */ },
  customKey(draw, ctx) { /* -> key for a custom-pass mesh ; draw = { label, pass, blend, kindGuess, standIn, mesh, instanced } */ },
  customs(ctx)         { /* -> [{ key, role?, mesh, material, position?, rotation?, scale?, extras? }] extra nodes built with the scene's own _xxxInternal builders */ },
  sidecar(ctx, writer) { /* writer.add(name, typedArray, { kind, format, width, height, ... }) */ },
  meta(ctx)            { /* -> object copied to scene.json adapter.meta */ },
};
// ctx = { E, b, mod, engine, scene, handle, opts, snap, camera, sidecar, protoDir, survey }
```

`adapters/island.mjs` is the worked example (palm parts). Biome owners add keys and sidecar data in their own adapter; the extractor needs no change.

## Known limits

- Draws classed `procedural` have no vertex buffer (particles, fullscreen passes, vertex-pulled sand/blizzard): nothing to extract, the biome script re-creates them from the sidecar tables + WGSL.
- Hook draws are replayed at engine time 0 with a placeholder camera on the viewer target; geometry that a scene builds lazily after that is not captured (the survey records `spawnedItems`).
- Default item keys are the scene index. Adapters should replace them wherever a biome script needs to find a node.
