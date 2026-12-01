# Porting a landscape to `:core:scene3d`

How one web landscape (`design/3d-prototype/scenes/<name>.js`) becomes a native scene. Read this, `ENGINE_API.md`
(web engine contract) and `docs/spec/0.9.3-plan.md` §7 first. Several agents port in parallel, so the rules
about **which files you may touch** matter as much as the maths.

## 0. Status of the engine (7b)

Done: EGL shared context + render thread (`gl/Scene3dEngine`), passes (`gl/Renderer`), Compose host
(`view/Scene3dView`, `Scene3dBackdrop`), geometry, noise, camera, shaders (`shader/Glsl`), tests. **Nothing is
wired to an app screen** (7a does that), and **nothing has run on a GPU yet**: glslangValidator accepts every shader,
but device drivers have never seen them. When a port is the first thing to run on a device, expect engine bugs
too and report them; do not paper over them inside the scene.

## 1. The landscapes

13 in total (`biome/Biome.kt` `BiomeKey`):

| key | label | web source | stage |
|---|---|---|---|
| coast | 해안 | coast.js | 7c |
| island | 섬 | island.js (imports coast) | 7c |
| glacier | 빙하 | glacier.js (imports coast) | 7c |
| mountains | 산맥 | mountains.js | 7d |
| river | 강 | river.js | 7d |
| resort | 휴양지 | resort.js | 7d |
| crystalCave | 크리스탈 동굴 | crystal-cave.js — **revise** | 7e |
| deepSea | 심해 | deep-sea.js — **revise** | 7e |
| aquarium | 아쿠아리움 | aquarium.js — **revise** | 7e |
| desertGold | 황금사막 | desert-gold.js | 7f |
| desertBlack | 검은사막 | desert-black.js (imports desert-gold) | 7f |
| snowfield | 빙원 | snowfield.js (uses `createSandWind`) | 7f |
| basaltCliff | 주상절리 | **none yet** | 7g |

User revisions (2026-12-01) that the web files do **not** have yet — port to the revised form, not the file:
- **크리스탈 동굴:** an underground cavity (동공). Translucent crystals that glow softly grow from the ceiling,
  floor and walls.
- **아쿠아리움, 심해:** the water fills the whole cube — height = width. This is the one exception to the shallow
  block rule below.
- **주상절리 (new):** a cliff of black columnar basalt with breaking waves. Some of the columns are clusters of
  translucent green (emerald → aqua) glass hexagonal prisms. No web prototype exists; agree the look before porting.

Block rule for all other landscapes (user, 2026-12-01): the diorama is a block — rounded-square top and bottom,
width = depth, height about 0.2–0.25 × width, no plinth. Sides are plain cuts (land) or glass wall + waterline
(water). No strata. The block floats over an invisible floor with a soft contact shadow only.

## 2. Files you own

Everything for landscape `x` lives in `biome/<x>/` (package `…scene3d.biome.<x>`). The stub `XBiome.kt` is already
there and already listed in `Biomes.all`, so **you never edit `Biome.kt`, `ShaderCatalog.kt` or any engine file.**
If the engine needs a change, make it a separate, small commit and say so in your report (another porter may be
doing the same — keep engine edits additive).

Shared code between landscapes follows the web imports: `coast/` owns `CoastSim` and the water shader (island,
glacier import them); `desertgold/` owns the sand-wind particles (desertBlack, snowfield import them). The owner
ports the shared part first; importers wait or coordinate.

## 3. The contract (web `createX(engine, scene, opts)` → Kotlin)

| web | native |
|---|---|
| `createX(engine, scene, opts)` | `XBiome.create(scene: Scene, opts: BiomeOptions): Biome` |
| `opts.seed` | `opts.seed` (7a derives it with `BiomeSeeds.of(projectKey / placeKey)`; never stored) |
| `opts.palette` | `opts.palette: Map<String, ColorValue>` — keys are the web `X_PALETTE` keys |
| `opts.environment !== false` → `scene.setEnvironment(X_ENV)` | same, `Environment(...)` with the `X_ENV` values |
| `opts.floor` plane | always add it, with `castShadow = false`, **`shadowCatcher = true`** (on cards it draws only the shadow) |
| return `{ update, dispose, onPointer, …setters }` | `Biome.update`, `dispose`, `tap`, `setPalette` |
| `ready` promise (async pipeline) | none: programs compile lazily on the render thread on first draw |
| `scene.update = …` (autoUpdate) | install `scene.update = { t, dt -> update(t, dt) }` in `create` |
| `scene.onOpaque / onTransparent = (ctx) => …` | `scene.onOpaque / onTransparent = { ctx: PassContext -> … }` |
| `queueMicrotask(() => scene.changed())` to keep settling | `scene.wantsFrame = true` inside `update` |
| `scene.changed()` outside update | `scene.changed()` (only from the render thread once the scene is in a view) |
| `engine.upload(mesh)` + `drawIndexed` | `ctx.gl.draw(mesh)` |

Skeleton:

```kotlin
object CoastBiome : BiomeFactory {
    override val key = BiomeKey.COAST
    override val ported = true                      // only when finished and reviewed
    override val shaders = listOf(CoastShaders.WATER)
    override fun create(scene: Scene, opts: BiomeOptions): Biome = Coast(scene, opts)
}

internal class Coast(override val scene: Scene, opts: BiomeOptions) : Biome {
    override val key = BiomeKey.COAST
    private val sim = CoastSim(...)                 // CPU, pure Kotlin, unit-tested for parity
    private val sea: Mesh = ...                     // built here, off the GL thread
    init {
        if (opts.environment) scene.setEnvironment(COAST_ENV)
        scene.add(Geometry.plane(240.0, 240.0), Material(color = hex("#0C1A2A"), roughness = 0.92, castShadow = false, shadowCatcher = true))
        // … terrain, rocks …
        repeat(opts.warmupSteps) { sim.advance(1.0 / 60) }
        scene.update = { t, dt -> update(t, dt) }
        scene.onTransparent = { ctx -> drawWater(ctx) }
        scene.onRelease = { dispose() }
    }
    override fun camera() = OrbitCamera(target = …, yaw = …, pitch = …, distance = …, pitchDrag = false)
    override fun update(t: Double, dt: Double) { sim.advance(min(dt, 0.1)); if (sim.energy > 1e-7) scene.wantsFrame = true }
    private fun drawWater(ctx: PassContext) {
        val p = ctx.gl.program(CoastShaders.WATER)
        ctx.gl.use(p)
        val tex = ctx.gl.dataTexture("sim", nx, nz, 4, sim.packed())   // RGBA32F, re-uploaded each call with data
        ctx.gl.bindTexture(p, "simTex", UboBindings.FIRST_SCENE_UNIT, tex)
        ctx.gl.draw(sea)
    }
}
```

Threading: `create` runs off the GL thread (CPU work only: meshes, sim init). Once the scene is handed to a
`Scene3dView`, everything (`update`, hooks, `tap`, `dispose` via `scene.onRelease`) runs on the scene3d render
thread. Do not touch GL in `create`.

## 4. Shaders (WGSL → GLSL ES 3.00)

- Build programs only with `EngineShaders.objectProgram(key, body, trans)` (engine vertex shader, your fragment
  body), `EngineShaders.fullscreenProgram(...)`, or `ProgramSpec(key, vertexPrelude() + yourVs, fragmentPrelude() + yourFs)`.
  Keep them as `val`s in an `XShaders` object in your package and list them in `XBiome.shaders`. `GlslCompileTest`
  then compiles and links them with glslangValidator; `GlslLintTest` checks the rest. Keys: `"<key>.<name>"`.
- Every vertex shader ends with `gl_Position = clipFix(clip)` (web depth 0..1 → GL −1..1). Do not skip it.
- Y is up in GL: `fragUv()` is bottom-up; use `uvToNdc(uv)` where WGSL had `vec2(uv.x*2-1, 1-uv.y*2)`; any
  screen-space *direction* taken from WGSL flips its y (see the refraction offset in `Glsl.TRANS_FS`).
- Lit colours go out through `finish(c)` (tone maps on the LDR path). Write `outColor`.
- **Alpha is coverage.** Library cards are transparent surfaces: alpha 1 = drawn. Write `vec4(finish(c), 1.0)` for
  surfaces. For additive light (glows, sand, snow) blend with `glBlendFuncSeparate(GL_ONE, GL_ONE, GL_ZERO, GL_ONE)`
  so alpha is unchanged; for alpha-blended translucency use `(GL_SRC_ALPHA, GL_ONE_MINUS_SRC_ALPHA, GL_ONE, GL_ONE_MINUS_SRC_ALPHA)`.
- `textureLoad` → `texelFetch`. `@builtin(instance_index)` → `gl_InstanceID`; `vertex_index` → `gl_VertexID`.
- WGSL `select(f, t, c)` → `c ? t : f`. `pow(x, y)` with x < 0 is undefined in GLSL: use `x * x` or `pow5`.
- No SSBO, compute, `imageLoad/Store`, `layout(binding=)`, `textureGather`, `#version 310/320` (lint fails).
- Your own uniforms: plain `uniform` variables, or one block named **`SceneU`** (bound to `UboBindings.SCENE`
  automatically). Texture units start at `UboBindings.FIRST_SCENE_UNIT` (4). Units 0–3 are the engine's.
- Engine functions available after the prelude: `envColor`, `backdrop`, `irradiance`, `shadowAt`, `shadeLit`,
  `localLights`, `fogMix`, `D_GGX`, `V_Smith`, `F_Schlick3`, `envBRDF`, `sat`, `pow5`, `ign`, `tmNeutral`, and with
  `trans = true`: `linDepth`, `sampleOpaque(uv)`, `opaqueDepthAt(gl_FragCoord.xy)`. Reserved names: those plus `PI`,
  `Surf`, `GlowLight`, `F`, `O`, `outColor`, `clipFix`, `finish`, `fragUv`, `uvToNdc`, `pcf`, `PCF_TAPS`, `sunTint`, `llWindow`.

## 5. Data that WGSL read from storage buffers

ES 3.0 has no SSBO. Use float data textures from `ctx.gl.dataTexture(key, w, h, channels, data)`:
- 32-bit float, **NEAREST only** (no float filtering needed or allowed). Read with `texelFetch` and interpolate by
  hand (`mix` of four fetches).
- **Heightmap + crest mask** (desert `HM: array<vec2f>`, 129×129): RG32F, `texelFetch(hm, ivec2(i, j), 0).rg`.
  `HM[k]` with `k = j*n + i` becomes `ivec2(i, j)`.
- **Particle table** (desert `PT: array<vec4f>` = spawn x, spawn z, kind, random): RGBA32F laid out row by row,
  width 256 (or the next power of two ≥ √count); instance `id` reads `texelFetch(pt, ivec2(id % W, id / W), 0)`.
  Draw with `ctx.gl.drawProcedural(GL_TRIANGLES, 6, count)` (attribute-less; build the quad from `gl_VertexID`).
- **Water sim** (`rgba32float` sim texture): RGBA32F, upload every `update` by passing `data` (uses
  `glTexSubImage2D` when the size is unchanged; the CPU buffer is reused).
- Pass `data = null` to bind without uploading. Textures are freed with the scene.

## 6. Simulations

Run on the CPU in Kotlin, as in the web (`CoastSim` is "pure, testable in node"). Port it line by line and add a
parity test: run the web sim with node (`/opt/homebrew/bin/node`, see `src/test/resources/parity/README.md` and
`tools/parity-gen.mjs`), store N-step checksums as a fixture, compare with tolerance 1e-4. Step it in `update`
(render thread, once per rendered frame, only while a view of the scene renders). Resting cards: apply
`opts.warmupSteps` fixed steps in `create`, then draw one frame.

## 7. Materials, lights, geometry

- `Material` fields and defaults match `MATERIAL_DEFAULTS`. Colours: `hex("#…")` is sRGB, `lin(r, g, b)` linear.
- Geometry: `Geometry.roundedBox / lathe / loft / tube / extrude / heightfield / plane / icosphere`, plus
  `transformMesh`, `mergeMeshes`, `paintMesh`, `computeNormals` — same parameters as the web. Noise:
  `Noise(seed)` (web `makeNoise(seed)`) is bit-exact with the web (parity-tested), so the same seed gives the same terrain.
- Changing a mesh after it is in a scene: edit its arrays in `update`, then `mesh.touch()`.
- Lights: `scene.addLight(position, end, color, intensity, radius, size, haze)` (max 8). Glowing meshes:
  `castShadow = false, receiveShadow = false`, emissive strength 6–20 to bloom.

## 8. Surfaces: hero vs library card

- **Hero** (`Scene3dSurface.HERO`, opaque): the scene's own sky, fog and environment.
- **Card** (`Scene3dSurface.CARD`, transparent, premultiplied): no sky; the library draws one global
  `Scene3dBackdrop`. The card gets `backdrop = <library BackdropColors>`, which replaces sky, horizon, ground and fog
  colour in the `Frame` block, so haze and dust fade into the library background, not the scene's own sky. The
  refraction copy (`sampleOpaque`) has that sky filled in. The scene floor must be `shadowCatcher = true`. Leave a
  margin around the model so bloom and shadow fade before the edge. Tilt with the camera (`CameraMode.TILT`), never
  with `graphicsLayer` rotation.
- The block faces the camera from `camera()`; cards copy it with `mode = TILT`.

## 9. Tests to add per landscape

- Parity test for any CPU sim (above).
- Geometry: vertex/index counts, bounds, winding for the meshes you build (see `GeometryParityTest`).
- Your programs are compiled automatically once they are in `XBiome.shaders`.
- Flip `ported = true` only when all of that passes. `BiomesTest.pickerShowsOnlyFinishedPorts` must then be
  updated (in a separate small commit) — tell the integrator.

Run: `tools/gw :core:scene3d:testDebugUnitTest` (never `./gradlew` directly, never an emulator).

## 10. Open engine notes for porters

- Glass blur over a `TextureView`: by code reading, the glass source (`GlassMaterial.glassSource`) records its
  content into a `GraphicsLayer` (RenderNode on API 29+). A `TextureView` inside an `AndroidView` draws as a
  hardware texture layer into that recording, so the blur should see the 3D frames. **Not verified on a device.**
  If the blur shows nothing over 3D on the first device run, it is a release blocker (plan 7b), not something a
  scene can fix.
- Thermal (`MODERATE` → 30 fps / MSAA 2x, `SEVERE` → no live) and memory trim are handled by the engine.
- One live view at a time is the caller's rule (7a); the engine renders every view marked live.
