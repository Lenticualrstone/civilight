# Parity fixtures (scene3d)

`noise.txt` and `geometry.txt` are generated from the web prototype engine
(`design/3d-prototype/engine.js`) with node. The JVM tests read them; they never call node.

Regenerate (from the Android project root):

```
node core/scene3d/tools/parity-gen.mjs "../design/3d-prototype/engine.js" core/scene3d/src/test/resources/parity
```

(Use the real path of `engine.js`; in this checkout it is `/Users/…/Project Civiligt/design/3d-prototype/engine.js`.)

- `noise.txt`: `rand <seed> r1…r8` and `s <seed> x y z value2 value3 simplex2 simplex3 fbm2 fbm3(oct 3, lac 2.1, gain .45)`.
- `geometry.txt`: `<name> vertexCount indexCount indexChecksum posWeighted nrmWeighted uvSum colSum minX minY minZ maxX maxY maxZ`.
  The meshes and their parameters are listed in `parity-gen.mjs` and mirrored in `GeometryParityTest`.

Biome ports add their own fixtures here (for example `coast-sim.txt` for `CoastSimParityTest`) with the generator
script next to `parity-gen.mjs`, and list them in this file.
