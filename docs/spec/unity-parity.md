# Unity parity spec: web 3D prototype → Unity 6 (6000.0.32f1) / URP 17

Goal: the Unity renderer reproduces the WebGPU prototype as closely as possible (최대한 시안과 동일하게).
Sources (read-only):
- Web: `P = /Users/stelladust/Project Civiligt/wt/093-c/design/3d-prototype/`. This includes `engine.js` (1719 lines), `viewer.html` (the reference host that all 32 biomes run in), and `scenes/*.js`.
- An earlier native GLES port of the same engine exists: `/Users/stelladust/Project Civiligt/wt/093-c/core/scene3d/`. It has `PORTING.md` and `shader/Glsl.kt`, the engine WGSL already translated to GLSL ES 3.00, 636 lines. It is a useful second reference for the HLSL port.
- Unity: `U = /Users/stelladust/Project Civiligt/wt/010-unity/civilight-unity/`. Extractor: `X = /Users/stelladust/Project Civiligt/wt/010-unity/tools/scene-extractor/extract-biomes.mjs`.

Out of scope here: the URP asset, shader inclusion/stripping, background/clear, and slot lifecycle. Another agent owns those. Where this spec needs something from them, it says so under "needs from pipeline owner".

Line references are `file:line`. `engine.js:N` means `P/engine.js`.

---

## 0. Ground truths verified for this spec

1. **Tone mapping is `neutral` (Khronos PBR Neutral) for all 32 biomes.**
   - `viewer.html:171` calls `createEngine(canvas, { fallbackParent, background: '#0B0C0E' })`, so the defaults at `engine.js:1270-1273` apply: neutral, bloom `{strength 0.06, threshold 1.2, knee 0.7, levels 6, radius 1}`.
   - A word-boundary grep of `scenes/`, `viewer.html`, `index.html` and `test-*.html` finds no `aces`, `tiltShift`, `grade`, `exposure`, `bloomThreshold` or `bloomKnee` used by any biome.
   - So ACES is never used, tilt-shift and grade are never used, and exposure is 1.
2. **The reference camera is in `viewer.html:225-228`, not the extractor.**
   - Settings: fov **30** (not 32), initial yaw **0.62** (kept across biome switches, `:187,:191`), pitch `b.pitch ?? 0.5`, distance `b.dist ?? 7.2`, target `[0, D.base + b.lift, 0]`.
   - Limits: `minDistance = dist*0.7`, `maxDistance = dist*2.2`, `minPitch = min(0.08, pitch-0.1)`, `maxPitch = 1.35`. The viewport has `radius: 20` and `live: true`.
   - The extractor writes fov 32 (`X:645`). For the 9 biomes without pitch/dist in viewer.html (coast, island, mountains, river, resort, glacier, snowfield, gold, black), its BIOMES table says pitch 0.42 / dist 7.0, but the reference is **0.5 / 7.2**.
   - `BlockOrbitController.Configure` drops `D.base` from the target (`U/Assets/Scripts/Interaction/BlockOrbitController.cs:29-37`). The Director hard-codes `fieldOfView = 32` (`CivilightDirector.cs:193,228,317`).
3. **The extractor rotation order is wrong.**
   - The engine builds `T·Rz·Ry·Rx·S` (`engine.js:97-105`). `eulerXYZToQuat` (`X:253`) returns `qx·qy·qz`, which is the Rx·Ry·Rz order.
   - Checked numerically with r=[0.2, 1.3, 0.1]: the matrices differ.
   - Every item with two or more non-zero Euler angles is mis-rotated today (coast rocks `coast.js:592-593`, palms, floes, ruins debris…).
   - Correct formula, also checked numerically:
     `x = sx·cy·cz − cx·sy·sz, y = cx·sy·cz + sx·cy·sz, z = cx·cy·sz − sx·sy·cz, w = cx·cy·cz + sx·sy·sz`.
4. **There is no compute.**
   - No biome uses `createComputePipeline` or `@compute`.
   - Only `desert-gold.js:479-480` uses `var<storage>` (heightmap `HM` and particle table `PT`), read in the vertex stage. They are reused by desert-black and snowfield through `createSandWind`.
5. **Many biomes draw most of their geometry outside `scene.items`. The extractor (692 lines as of 2026-12-03 13:36, being edited concurrently by another agent) captures it only partly.**
   - Item counts from a mock run of every factory: cave 1, alienD 1, cforest 4, coral 4, trav 4, rainforest 5, forest 5, mesa 5, gold 7.
   - Rock, crystals, reef, foliage, grass and fish are drawn inside `onOpaque`/`onTransparent` with the biome's own pipelines and buffers.
   - Path 1, `captureCustomDraws` (`X:265-380`): replays the hooks once into a recording pass and decodes each `drawIndexed` back into a mesh. It is opt-in per biome (`capture: 'custom'`, currently cave `X:56` and alienD `X:81`). It skips:
     - depth-only, additive, instanced and particle/fish/bubble draws (`X:346-353`);
     - shader-derived detail;
     - material data, by assigning guessed materials (`water`, `crystal`, white `custom`, `X:368-376`).
   - Path 2, `uploadedList` fallback (`X:613-620`): exports meshes uploaded through `engine.upload` as white opaque items.
   - So the geometry is often present, but **untagged, with the wrong material, and without its custom shader data**. Every biome with O/T passes in §2 needs an adapter (E1).
6. **Transmissive, water and crystal fragments do not alpha-blend.**
   - The `trans` pipelines (`engine.js:1360-1363`) and the water pipelines (e.g. `coast.js:677-685`) have no blend state. The fragment replaces the colour with `vec4(c, 1)`.
   - "See-through" comes entirely from sampling the resolved opaque copy (`sampleOpaque`). In Unity this means `Blend Off`, `ZWrite Off`, sampling `_CameraOpaqueTexture`.
   - `U/Assets/Shaders/CivilightWater.shader:18` and `CivilightCrystalGlass.shader:14` currently use `Blend SrcAlpha OneMinusSrcAlpha`, which is wrong for parity.

Survey script (re-runnable, read-only): it copies the extractor's mock, runs each factory, calls `scene.update` for 240 frames and diffs item, material and light state. It lives in the planner's scratchpad and is not kept. The "update animates" columns in §2 come from it; reproduce it in `tools/scene-extractor/survey.mjs` (task E3).

---

## 1. Engine parity

### 1.1 Coordinate convention ("engine space")

- The engine is right-handed, Y up. glTFast (6.10.1, `Packages/manifest.json`) converts glTF to Unity's left-handed space. Expected: it negates X on import, position `(x,y,z)→(−x,y,z)`, quaternion `(x,y,z,w)→(x,−y,−z,w)`, winding reversed.
  - **This is recalled, not checked** (no PackageCache in this worktree).
  - Confirm it in R1 with one asymmetric item (a coast rock, `coast.js:592`) before building on it.
- **Rule:** all ported C# logic and all ported HLSL run in *engine space*. Convert at exactly two boundaries:
  - `EngineSpace.cs`: `ToUnityPos(p) = (−p.x, p.y, p.z)`, `ToUnityDir` the same, `ToUnityRot(q) = (q.x, −q.y, −q.z, q.w)`, plus inverses. Used when C# writes Transforms and when it converts scene.json vectors (sunDir, softboxDir, light position/end) if a Unity-space copy is ever needed.
  - `EngineSpace.hlsl`: each Civilight shader converts `positionWS`, `normalWS` and `_WorldSpaceCameraPos` to engine space at the top of the fragment (`float3 E(float3 v){return float3(-v.x,v.y,v.z);}`), then runs the WGSL body verbatim.
- Shading is mirror-invariant when everything is in one space, so hard-coded world constants in the WGSL (sun shafts, swell directions, `CAVE_SHAFT`, wind directions…) port unchanged.
- **Screen-space directions.** WGSL uv is y-down (`uv = fragCoord * viewport.zw`; the refraction offset `vec2(-Nv.x/aspect, Nv.y)` is at `engine.js:780`). Use URP `GetNormalizedScreenSpaceUV` (y-up) and flip the y component of every screen-space offset.
  - `Nv` (view-space normal) must be computed from the Unity-space normal with `UNITY_MATRIX_V`. Do not use the engine-space normal for this, or x would flip twice.
  - `PORTING.md` §4 documents the same flip.
- **Orbit yaw:** Unity eye = `ToUnityPos(engine eye)`, which is the same as using `yaw_unity = −yaw_engine` in the engine formula. Keep yaw in engine terms inside the controller and convert once.

### 1.2 Frame globals (`Frame` struct, `engine.js:471-486`, packing `engine.js:1567-1592`)

`CivilightFrame.cs` (one per rendering camera/slot) sets these globals each frame. Names are suggestions; keep them in one HLSL include.

| Global | Value (engine source) |
|---|---|
| `_CivTime` | `engine.time`: sum of `min(0.1, frame dt)` (`engine.js:1495`). Biome `update(t, dt)` gets the same t. |
| `_CivSunDir` | `normalize(env.sunDir)`, engine space (`:1551,1569`) |
| `_CivSunColor` | `linear(sunColor) * sunIntensity`, w = sunIntensity (`:1570-1571`) |
| `_CivSkyTop/Horizon/Ground` | linear colours (`:1572`) |
| `_CivAmbient` | If `env.ambient` is a number: rgb 0, w = ambient. If it is a colour: rgb = linear(ambient), w = `env.envIntensity ?? 1` (`:1573-1574`). |
| `_CivSoftbox` | xyz = `normalize(env.softboxDir)`, or by default `normalize(sun.x*0.8, sun.y+0.5, sun.z*0.8)`; w = `env.softbox` (default **1.1**) (`:1575-1576`, defaults `:1190-1194`) |
| `_CivFog` | rgb = linear(`fogColor || skyHorizon`), w = fog density (`:1577`) |
| `_CivShadow` | normalOffset = `(2R/2048)*1.5`, `1/2048`, softness (texels), enabled (`:1580`) |
| `_CivMisc` | near, far, bias (0.0006), transmissiveStrength (0.35) (`:1581`) |
| `_CivLightInfo`, `_CivLights[8]` | count, anyHaze; per light `{pos, radius}`, `{end or pos, isLine}`, `{linear colour * intensity, size}`, `{haze, hazeRadius ?? radius*0.5}` (`:1583-1592`) |

Scene defaults (`engine.js:1190-1194`): skyTop `#0A2038`, skyHorizon `#3B5671`, ground `#071322`, sunDir `[0.55,0.85,0.45]`, sunColor `#FFF4E6`, sunIntensity 3.2, ambient 1, softbox 1.1, fog 0.
**Do not use Unity lights, RenderSettings.ambient, the URP skybox or RenderSettings fog for shading.** `CivilightDirector.ApplyEnvironment` (`CivilightDirector.cs:326-341`) currently uses RenderSettings fog. Fog is computed in-shader (§1.6).

### 1.3 Analytic environment (HLSL `CivilightEnv.hlsl`, port verbatim)

- `envColor(d, rough, box)` (`engine.js:515-544`) is the specular environment:
  - Sky gradient `mix(horizon, top, pow(sat(y), 0.55))`. Below the horizon, `mix(horizon, ground, smoothstep(0, 0.3+0.5r, −y))`.
  - Horizon glow `horizon*0.3*exp(−|y|*mix(30,3,r))`.
  - Rectangular softbox (half size 0.6×0.34 in the plane at distance 1 along `bd`, edge `0.03+0.9r`), a lobe `pow(sat(w), mix(24,2,r))*0.6`, intensity `softbox.w*mix(1,0.22,r)`, blended by `sat(r*1.4)`.
  - A horizontal strip `exp(−((y−0.1)/(0.07+0.45r))²)*0.42 + pow(sat(y),2)*0.12`.
  - A rim box opposite the softbox: `0.2*pow(sat(dot(d, normalize(−bd.x, 0.25, −bd.z))), mix(30,2,r))*mix(1,0.3,r)`.
- `backdrop(d)` (`:546-552`) is the background. It belongs to the pipeline owner, but it must be this formula: fog blend `exp(−|y|*7)` when fog > 0.
- `irradiance(n)` (`:553-559`) is the diffuse environment: a hemispheric mix `smoothstep(−0.35, 0.35, n.y)` plus `softbox.w*0.12*(dot(n,bd)*0.5+0.5)`, then `*ambient.w + ambient.rgb`.

### 1.4 BRDF and material model (`Civilight/Standard`)

`shadeLit(P, N, V, Surf, sh)` (`engine.js:661-682`):
- Sun: GGX `D_GGX` (`:560`), height-correlated Smith `V_Smith` (`:561-566`), Schlick F (`:567`). f0 = `mix(0.04*specular, base, metal)`, `a = max(rough², 0.002)`, diffuse `base*(1−metal)*(1−F)/π`, all `× sunColor × nl × sh`.
- Ambient diffuse: `diffC * irradiance(N) * mix(0.72, 1, sh)`.
- Ambient specular: `envColor(R, rough, 1) * ambient.w * envBRDF(f0, rough, nv) * mix(0.5, 1, sh)`. `envBRDF` is the Karis analytic fit (`:568-575`).
- `localLights` (`:612-660`) is described in 1.8.
- Clearcoat when `cc > 0`: `fc = (0.04+0.96(1−nv)^5)*cc`; `col = col*(1−fc) + fc*envColor(R, ccr, 1)*ambient.w*occ + GGX(ccr)*0.04*cc*sun*nl*sh`.

Material uniform layout (`Obj`, `engine.js:490-500`; packing `:1702-1719`). Every `MATERIAL_DEFAULTS` field (`:1695-1701`) and its Unity property:

Note: the survey found `bands` set on **no** item in any of the 32 biomes (all use defaults). Port the formula for completeness, at low priority; the no-batching constraint does not apply yet.

| Field (default) | Packing / use | Unity property |
|---|---|---|
| color `#CCCCCC` | linear base (`:1705`) | `_BaseColor` (linear) |
| roughness 0.5 | `max(0.02, r)` (`:1706`) | `_Roughness` (clamp 0.02; the extractor's 0.04 clamp `X:488` is wrong) |
| metal 0 | | `_Metal` |
| clearcoat 0 / clearcoatRoughness 0.06 | ccr `max(0.02, ·)` | `_Clearcoat`, `_ClearcoatRoughness` |
| specular 1 | scales dielectric f0 0.04 | `_Specular` |
| emissive `[0,0,0]` × emissiveStrength 1 | linear `e*strength`, **HDR, not clamped** (`:1707`) | `_EmissiveHDR` (float3, can be up to ~20). The extractor clamps to 1 (`X:491-493`), which kills bloom. |
| scatter 0.5 | inner glow / inner-face brightness (`O.emissive.w`) | `_Scatter` |
| transmission 0 | > 0 sends the item to the transmissive pass (`:1205`) | `_Transmission` plus the shader pass choice |
| ior 1.45 | `max(1.0001, ior)` | `_IOR` |
| thickness 1 | max absorption path (`fs_trans` `:775-776`) | `_Thickness` |
| refraction 1 | offset scale `refraction*0.06*sat(thick/maxT+0.25)*(1−1/ior)*2.2` (`:779`) | `_Refraction` |
| attenuationColor `[1,1,1]`, attenuationDistance 1 | `sigma = −log(max(att*base, 0.002))/dist`, `T = exp(−sigma*thick)` (`:795-796`) | `_AttenColor`, `_AttenDist` |
| dispersion 0 | per-channel offset `(1±disp)` (`:789-791`) | `_Dispersion` |
| bands null (≤4 `{color, at}`), bandSoftness 0.05, bandRange null | `bandColor(objectY)`: `t = sat((oy−yMin)/(yMax−yMin))`, smoothstep blends at `at±soft` (`:699-708`). bandRange falls back to **mesh object-space Y bounds** (`:1715`). | `_Band0..3` (rgb, at), `_BandP` (count, soft, yMin, yMax). Needs object-space position, so these meshes must not be static-batched or merged. |
| innerFaces false | back faces drawn in the opaque pass with `fs_back` (`:741-752`, pipeline `cullMode: front` `:1356`), when `!doubleSided` (`:1625`) | extra pass `CivBack` (Cull Front, ZWrite On, opaque queue) |
| vertexColors true | `base * mix(1, vertexColor, flag)` (`:712`) | `_VertexColorMix` 0/1 |
| castShadow true | caster in shadow map A (opaque) or B (transmissive) (`:1604-1612`) | `CivShadow` pass on/off |
| receiveShadow true | `O.extra.z` gates `shadowAt` | `_ReceiveShadow` |
| doubleSided false | `cullMode none` and `N = −N` on back faces (`:733`) | `_Cull` (Off) |

Passes in `Civilight/Standard`. URP's own DrawObjects passes only draw the LightMode tags `UniversalForward`, `UniversalForwardOnly` and `SRPDefaultUnlit`.
- Colour passes therefore use **`UniversalForwardOnly`**, so URP draws them in queue order and includes them in its opaque and depth copies (§1.7).
- Every opaque Civilight shader also needs a **`DepthOnly`** pass. URP may use a depth prepass instead of a copy (MSAA + depth texture on some platforms), and objects without it vanish from `_CameraDepthTexture`.
- Only `CivShadow` is a custom tag, drawn by `CivilightShadowFeature`.
- URP Lit is not used.

1. `CivOpaque` (`fs_opaque` `:732-739`): `shadeLit + emissive`, then `fogMix`, alpha 1. Queue Geometry, ZWrite On, Cull Back or Off.
2. `CivBack` (innerFaces walls, `fs_back` `:741-752`): `base*(backdrop(−V)*0.55 + irradiance(No)*0.5 + sun*sat(dot(No,L)*0.5+0.5)*0.22*mix(0.3,1,sh))*max(scatter, 0.15) + emissive`, then fog.
   - Render it in the opaque queue so it lands in `_CameraOpaqueTexture` and in the depth copy.
   - A material has one queue, so innerFaces items get a **second material** on the same renderer: `sharedMaterials = [transMat (queue 3000), backMat (queue 2000, Cull Front, CivBack)]`. Unity re-draws the last submesh with each extra material.
3. `CivTransmissive` (`fs_trans` `:765-826`): thickness = `clamp(linDepth(opaqueDepth) − linDepth(frag), 0, thickness)`.
   - Refraction: 7 golden-angle taps, jittered by `ign(fragXY)`, blur radius `rough²*0.05`, per-channel dispersion.
   - Beer-Lambert. Dielectric `f0 = ((ior−1)/(ior+1))²`. `through = (tr*T + glow)*(1−Fr) + refl*Fr + specSun`, then `c = mix(shadeLit(metal=0), through, transmission)`, plus clearcoat, plus localLights with base 0 (`:820-823`), plus emissive, then fog.
   - Queue Transparent, **Blend Off**, ZWrite Off, ZTest LEqual.
   - **Sorting:** back to front by distance from the camera to the item origin (`:1637-1638`), not bounds centre. Set `renderer.sortingOrder` or `material.renderQueue` from C# each frame, or use a `SortingCriteria` with a custom distance.
4. `CivShadow`: depth only, `T·model·pos` with the Civilight light matrix (§1.5). Hardware depth bias equivalent to WebGPU `depthBias 2, slopeScale 2.0` (`:1365`) → HLSL `Offset 2, 2` (tune per API).

`linDepth(d)` (`:723`) assumes a WebGPU 0..1 forward-Z depth. In HLSL use `LinearEyeDepth(rawDepth, _ZBufferParams)` (reversed-Z safe).

### 1.5 Shadows: a custom Civilight shadow pass, not URP main-light shadows

The engine fits one ortho shadow map to the scene (`engine.js:1552-1566`):
- `R = max(0.5, |max−min|/2)` over the world AABB of all visible `castShadow !== false` items, so floors must have `castShadow: false`.
- Light camera: `lookAt(ctr + sun*2R, ctr)`, `ortho(±R, ±R, 0.01, 4R)`. `scene.shadow.fit = {center, radius}` overrides it (cave `{[0,1.162,0], 2.05}`, rainforest `{[0,0.962,0], 1.95}`, forest `{[0,0.912,0], 1.9}`).

There are two 2048² depth32 maps:
- A: opaque casters plus the `scene.onShadow` hook. That hook covers instanced foliage (forest, rainforest, ruins) and cave rock.
- B: transmissive casters.

`shadowAt` (`:590-602`):
- Normal offset `n*shadow.x`.
- uv = `ndc.xy*(0.5,−0.5)+0.5`; outside → 1.
- `z = ndc.z − bias(0.0006)`.
- PCF: 12 Poisson taps (`:577-580`) rotated by `ign(fragXY)*2π`, radius `softness/2048`.
- B uses the radius ×1.6.
- Result `a * mix(1, b, transStrength)`.

Per-biome overrides, from scene.shadow after the factory ran:

| Biome | softness | transmissiveStrength |
|---|---|---|
| basalt | 3 | 0.35 |
| snowfield, black | 4 | 0.35 |
| ruinsO / ruinsS | 2.4 | 0.35 |
| ruinsF | 4.5 | 0.35 |
| rainforest | 2.6 | 0.35 |
| forest | 2.4 | 0.35 |
| cyber | 2.6 | 0.35 |
| lab | 3.2 | 0.35 |
| station | 1.1 | 0.85 |

All other biomes use the defaults: softness 2.2, transmissiveStrength 0.35.

Unity implementation: `CivilightShadowFeature` (ScriptableRendererFeature, RenderGraph `RecordRenderGraph`).
- It renders two shadow textures by drawing renderers with LightMode `CivShadow`, filtered by a material keyword or property `_CivShadowTrans`.
- It computes the fitted matrix from the renderers' world bounds, or from `scene.json shadow.fit`.
- It binds `_CivShadowMapA/B` and `_CivLightViewProj` globally. Sample with `SamplerComparisonState` (`SAMPLE_TEXTURE2D_SHADOW`).
- Optimisation (no visual change): skip map B, and bind a 1×1 "lit" texture, when the scene has no transmissive casters.
- URP main-light shadows: turn off in the URP asset (pipeline owner). They have cascades, a different fit and no transmissive map, so they cannot match.

### 1.6 Fog

`fogMix` (`engine.js:603-607`): `d = |wp − cam| * density`, then `c = mix(c, fogColor, 1 − exp(−d²))` (exp², density from env, e.g. coast 0.03). Every Civilight shader, the water shaders and the particle shaders call it. Backdrop blending is in 1.3.

### 1.7 Pass order per frame (`engine.js:1547-1649`)

1. Shadow A, then shadow B (plus `onShadow`).
2. Opaque pass, with 4× MSAA into rgba16float:
   - backdrop
   - opaque items, in scene order
   - innerFaces back walls
   - `onOpaque`
3. Resolve into `opaqueTex`. Depth stays MSAA; refraction reads sample 0 (`:729`).
4. Transmissive pass, loading the MSAA colour, depth read-only:
   - transmissive items, back to front
   - `onTransparent`
   - haze, additive, when any light has haze > 0
5. Bloom chain.
6. Composite.

URP mapping:
- "Opaque Texture" ON and "Depth Texture" ON (copy after opaques) in the pipeline asset (pipeline owner).
- Everything a biome draws in `onOpaque` → queue ≤ 2500, so it is included in `_CameraOpaqueTexture`/`_CameraDepthTexture`, exactly like the engine.
- `onTransparent` draws → queues 3000+ in the hook's draw order. Use distinct queue values, e.g. 3100, 3110, 3120…, so URP's transparent distance sort cannot reorder them.
- Haze → `CivilightHazeFeature` fullscreen additive at `AfterRenderingTransparents`.
- Engine hook draws cannot write depth (`ENGINE_API.md` "The hook cannot write depth"). Keep `ZWrite Off` in every transparent-queue Civilight shader.

### 1.8 Local lights and haze

- At most 8 lights. `localLights` (`engine.js:612-660`):
  - Window `llWindow(d, r) = sat(1 − (d/r)⁴)²`.
  - Point: `E = sat(N·L)/max(d², size²)`, representative point `L + cr*sat(size/|cr|)`, lobe widening `(a/a2)²`.
  - Line: analytic segment irradiance `geo = 2/max(l0*l1 + L0·L1, 2·size²)`.
  - GGX spec plus Lambert. Shadow-less.
- Haze (`:917-947`): closed-form in-scatter per light along the view ray up to opaque depth. Line lights use 6 samples. Weight `col*haze*0.006`. Additive.
- `CivilightLights.cs` holds the per-biome light list, which biome scripts mutate in `Tick` (e.g. lantern flicker). It packs into `_CivLights`.
- Do not create Unity Light components for these.

### 1.9 Bloom and composite: a custom final pass, not URP Volume post

URP 17's Bloom (gamma-space threshold, scatter-based upsample) and Tonemapping (`Neutral` is Unity's own neutral curve, `ACES` is the full RRT/ODT) do not match the engine.
- These URP details are recalled, not checked against package source here. R2 confirms them against `com.unity.render-pipelines.universal@17.0.3` and keeps the custom pass either way: the engine formulas are explicit. Volume Tonemapping = None and Bloom = off (or post-processing off on the cameras). `CivilightPostFeature` then reproduces:

- **Bloom** (`engine.js:844-908`, `_resize :1440-1464`, `_composite :1676-1689`):
  - Mip chain: level 0 = half resolution, halving down to ≤ 8 px, at most `levels = 6`.
  - Down pass: 13-tap (`fs_down`). Each tap is clamped with `min(c, 256)`. On the first level only, a soft-knee prefilter is applied: `soft = clamp(br − th + knee, 0, 2knee)`, `w = max(soft²/(4knee), br − th)/br`, with threshold 1.2 and knee 0.7, plus Karis weighting `1/(1+luma)`.
  - Up pass: 9-tap tent at radius 1 (`fs_up`), blended additively into the next level up.
  - Final bloom = `level0 * (strength / levelCount) * vp.bloom` = `level0 * 0.06/6 * 1` (`:1656`, `:1020`).
- **Composite** (`fs_comp :988-1033`):
  - `h = hdr * exposure(1) + bloom`, then `neutral(h)` (`:970-982`: start 0.76, desaturation 0.15, the 0.04 / `x−6.25x²` toe).
  - Clamp 0..1. Grade is the identity (not used).
  - `toSrgb` plus dither `(ign(fragXY) − 0.5)/255` (`:1031`).
- **Unity:**
  - The project is in Linear colour space with an sRGB backbuffer, so the final blit encodes. Write `SRGBToLinear(LinearToSRGB(m) + dither)` into the camera target so the dither lands in sRGB like the engine.
  - Inject at `BeforeRenderingPostProcessing` (or `AfterRenderingTransparents` with post off).
  - The rounded-rect card mask (`viewer.html:228` radius 20 CSS px) is UI chrome and belongs to the host (Compose), not Unity.
- **HDR format:** rgba16float (`engine.js:1293`). URP asset HDR on, **HDR Precision 64-bit** (pipeline owner).
- **MSAA 4×** (`engine.js:1270`): URP asset MSAA 4×.
- **Render scale:** `dprMax 2` (`engine.js:1270,1433`). The web renders at most 2 device px per CSS px. Unity `renderScale = min(1, 2 / density)` with `density = Screen.dpi/160` (Android density) gives the same pixel density. Making this an option is fine; full resolution is sharper than the reference.

### 1.10 Camera (`OrbitCamera`, `engine.js:1070-1187`) → `CivilightOrbitCamera.cs` (replaces the maths in BlockOrbitController)

| Item | Engine | Note |
|---|---|---|
| Eye | `t + d*(cos p·sin y, sin p, cos p·cos y)`, lookAt up Y (`:1180-1181`) | engine space → `ToUnityPos` |
| fov | vertical 30° in the viewer; if aspect < 1: `fovY = 2·atan(tan(fov/2)/aspect)` (`:1182`). **Both Fold 8 screens are portrait**, so this widening always applies. | Unity `Camera.fieldOfView = fovY` (deg) |
| near/far | 0.05 / 200 | |
| Drag | `yaw −= dx·0.008`, `pitch = clamp(pitch + dy·0.006)` per CSS px; `yawVel = −dx·0.008·60` (`:1110-1111`) | dx in **dp** (px / density) to match CSS px |
| Inertia | when not dragging, `yaw += yawVel·dt`, `yawVel *= exp(−5dt)` (`:1161`) | |
| Damping | `k = 1 − exp(−16dt)` for yaw/pitch/distance/target (`:1162-1164`); dt clamp 0.05 | |
| Pinch | `distance = clamp(startDist · startSpan / span)` (`:1113-1114`) | |
| Wheel | `distance *= exp(deltaY·0.0012)` | editor only |
| Pitch clamp in matrices | `[−1.5, 1.55]` after tilt (`:1179`) | |
| Tilt spring | `K = 110`, `C = 2√K·0.72`, 2 half-step substeps (`:1166-1169`), offset `tiltDeg = 5°` on yaw/pitch | grid/library cards (`mode 'tilt'`); hero uses orbit (no tilt) |
| Device tilt | only for the live viewport in tilt mode (`:1509`): `base += (g − base)·0.01` per event; `tilt = clamp((g − base)/18, ±1)` for gamma/beta (`:1383-1390`) | Unity `Input.gyro`/attitude or Android sensor via bridge |
| Tap | release within 8 px and 350 ms (`:1123`); the viewer's tap-only scenes use 450 ms (`viewer.html:242`) | |
| Settled | moving while error > 2e-4 (`:1170-1174`) | for render-on-demand |

**Input contract (from `viewer.html:235-257`):**
- The biome sees `pointerdown`/`pointermove`/`pointerup`/`pointercancel` *before* the camera. If `onPointer` returns true on down, the pointer is captured: moves and ups go to the biome, and the camera does not orbit.
- This is how water press-ripple and drag-wake work (coast, island, glacier, basalt, ruinsF, rainforest water, cavelake, mesa river, trav pools).
- Biomes flagged `tap: true` (cave, cforest, mesa; `viewer.html:85,97,113`) get a synthesized `{type: tapType || 'pointerdown'}` event only on a quick still release. mesa uses `tapType: 'tap'`.
- The Android bridge currently sends only `drag | pinch | tap` (`CivilightDirector.cs:19`). It must add `down/move/up/cancel` with pointer id and screen px, plus a consumed result. This is a bridge change, so coordinate with the pipeline owner.

### 1.11 What the extractor must additionally export

**Fix:**
- Rotation quaternion order (§0.3).
- fov 30 plus the viewer camera defaults (§0.2).
- Do not clamp emissive or roughness.
- `baseColorFactor.a = 1` for transmissive items. Alpha is not how transmission works (`X:486`).

**Per material `extras`:** every `MATERIAL_DEFAULTS` key resolved with defaults. That covers:
- colours as linear float3;
- `emissiveHDR = linear(emissive)*emissiveStrength`;
- `bands` as `[{rgbLinear, at}]` plus `bandSoftness`, and `bandRange` resolved to object-space `[minY, maxY]`;
- `innerFaces`, `vertexColors`, `doubleSided`, `castShadow`, `receiveShadow`, `specular`, `clearcoatRoughness`, `thickness`, `refraction`, `attenuationColor`, `attenuationDistance`, `scatter`, `dispersion`.

**Per node:**
- `name = "<role>:<key>"` and `extras = {itemIndex, role, key, transmissive}`.
- Roles:
  - `item`: a static engine item.
  - `anim`: an item that `update` moves or recolours.
  - `custom`: a mesh drawn only by a custom pass.
  - `floor`: the 240×240 plane. Export it as role `floor` with its colour so Unity can use it as the shadow catcher, instead of skipping it at `X:419`.
- `key` is assigned by a per-biome adapter (e.g. `palm:0:trunk`, `floe:17`, `fish`, `sea`, `crystal`, `grass`).
- Unity looks nodes up by key, never by index.

**Raw vertex channels must survive:**
- `COLOR_0` and `TEXCOORD_0` carry shader data in custom meshes, e.g. coast water `col.x` = top surface, `col.y` = glass wall (`coast.js:420,438`); coral `uv.y = materialId + phase`.
- Export them as float (no normalisation) and tell glTFast not to treat them as colour. Use `_COLOR0` custom attributes if needed.

**Custom-pass meshes** (replace the guessed-material capture `X:265-380` and the white fallback `X:613-620` with explicit per-biome adapters; capture replay may stay as the mechanism):
- Each biome gets an adapter `tools/scene-extractor/adapters/<id>.mjs`.
- The adapter calls the scene's exported `_xxxInternal` builders, e.g. `_caveInternal.buildRock/buildCrystals`, `_coralReefInternal.buildReef`, `_forestInternal.buildForestGeometry`, `_coastInternal.buildGeometry` (`.sea`), with the same seed and options, and emits role `custom` nodes.
- Alternatively it intercepts `device.createBuffer` + `queue.writeBuffer` with the vertex layout.

**Sidecar data** `<id>.data.bin` plus a descriptor in scene.json. This is everything the WGSL reads that is not a mesh:
- water sim init: `bed`, `bedS`, `wet`, `inside`, ghost lists, `nx, nz, dx, dz`, and the uniform block values such as `coast.js:648-657`;
- river flow bake (`river-data`);
- desert `HM` (129×129 RG32F) and `PT` particle table;
- boid spawn tables;
- per-biome uniform constants.

**scene.json additions:**
- `environment`: full, with softbox 1.1, softboxDir, and `ambient` normalised to `{ambientColor, envIntensity}`. JsonUtility cannot read number-or-colour.
- `shadow` `{enabled, softness, bias, transmissiveStrength, fit}`.
- `lights[]` complete (type, position, end, color, intensity, radius, size, haze, hazeRadius, visible).
- `camera` from viewer.html: fov 30, yaw 0.62, pitch, distance, `targetY = D.base + lift`, min/max distance and pitch.
- `tap`, `tapType`.
- `params`: the viewer `OPTS` defaults, `viewer.html:123-156`.
- `palette`.
- `animated: [keys]` from the survey diff.

---

## 2. Per-biome inventory

Legend:
- **Upd**: what `scene.update` animates (from the mock diff: moved items / material-animated items / animated lights).
- **Passes**: custom draws, O = onOpaque, T = onTransparent, S = onShadow. Which hooks exist is verified (survey). The O/T split of individual draws is inferred from pipeline labels and headers, so confirm it from the hook closures before choosing queues:
  - aquarium `:972-990`, coral `:1893-1914`, alien `:2186-2216`, cave `:2011-2037`, cforest `:1303-1324`, cyber `:1851-1886`, lab `:1844-1860`, lava `:1156-1178`, mesa `:1189-1210`, trav `:1015-1036`, station `:1289-1306`;
  - forest `:1409-1433`, rainforest `:1931-1975`, ruins `:2246-2286`, mine `:1668-1684`, deep `:859-868`, uwcave `:1309-1319`, cavelake `:1184-1192`, gold `:822-834`, basalt `:504-527`.
- **WGSL**: lines of scene WGSL (own / reused).
- **Eff**: effort, S/M/L.

| id | file (lines) | Upd | Passes (O/T/S) | Tap / press | WGSL | Lights | Eff |
|---|---|---|---|---|---|---|---|
| coast | coast.js (781) | CPU shallow-water sim 112×112 (`nx/nz` from DIMS), uploaded as RGBA32F each frame (`:707-715`, `:643`) | T: sea + glass walls (`fs_water` `:432-543`): sim+swell VS displacement, SS refraction with fallback, caustics (Voronoi), Beer-Lambert, Fresnel env, sun glint, foam | press = poke(−0.022, r 0.045), drag = wake (`:739-763`) | 228 own | 0 | M |
| island | island.js (486) | sim + 9 palm parts sway (`:408-420`) | T: coast water with patches RIM_TIR + NV_SLOPE (`island.js:62`) | press/drag ripple (coast logic) | 0 own (coast) | 0 | S |
| glacier | glacier.js (1016) | sim + slush foam + floe drift physics (96 items: position/rotation ride the water, contacts, `:898-948`) | T: coast water with NV_SLOPE (`glacier.js:34`); 23 transmissive ice items with innerFaces | press = ripple + push floes (`:961-1000`) | 0 own (coast) | 0 | M |
| basalt | basalt-cliffs.js (640) | sim with wave sets launched from the sea side, spray bursts | O: depth-only glass back faces (DEPTH 4 lines); T: coast water (strong swell) + spray particles (`draw(6, perBurst·NB)`, SPRAY 88); 51 glass columns transmissive + innerFaces | press/drag ripple | 92 own + coast | 0 | M |
| mountains | mountains.js (517) | none (mist is time-driven in the shader) | T: valley mist (height-falloff ray-march, MIST 90) | none | 90 | 0 | S |
| river | river.js (758) | none (water is time-driven) | T: flow-mapped two-phase ripples, foam, caustics, glass walls (WATER 210) + `river-data` bake texture | none | 210 | 0 | M |
| resort | resort.js (782) | 8 palm crown items sway (`:755-763`) | T: sea + infinity pool (tile grout caustics) in one shader (WATER 230) | none | 230 | 0 | M |
| gold | desert-gold.js (858) | none (time-driven) | O: granular sand shader (SAND 147, ripples, glints, subsurface); T: sand wind particles (SANDWIND 161, `draw(6, count)`, storage HM/PT) | none | 344 | 0 | M |
| black | desert-black.js (478) | none | O: gold sand shader (black params); T: `createSandWind` (black grit) | none | 0 own (gold) | 0 | S |
| snowfield | snowfield.js (638) | none (stateless GPU blizzard) | T: blizzard flakes/gusts/haze (BLIZZARD 166) + `createSandWind` (snow); 2 transmissive ice volumes (innerFaces) | none | 166 + gold wind | 0 | M |
| aquarium | aquarium.js (1025) | CPU boids (fish instanced), kelp sway in VS | O: kelp (VS sway), fish (instanced, tail wiggle); T: water body (refraction, absorption, caustics, marched shafts) + glass rim back/front (WATER 294, LIFE 108) | none | 402 | 0 | M |
| deep | deep-sea.js (906) | 6 lights animated (jelly pulse, vent ember flicker) | T: water (depth darkening, plume smoke + heat shimmer in the water shader) + jellies (additive glow) + specks (WATER 202, GLOW 120) | none | 391 | 6 (haze 0.6) | M |
| coral | coral-reef.js (2011) | boids (chromis, anthias, reef fish), eagle ray, bubbles, sway (shared surge) | O: reef shader (uv.y = material id, VS sway), fish, ray; T: water (height in-scatter, shafts) + bubbles (WATER 252, LIFE 303) | down = fish flee + bubble burst; returns false (still orbits) | 555 | 0 | L |
| cave | crystal-cave.js (2192) | 5 lights animated (glow breathing, chime flash), drops fall, motes | O: rock (surface-nets + speleothems, procedural detail, druse sparkle), crystal depth prepass; S: rock into shadow map; T: crystals (refraction + dispersion, less-equal), pool (SS mirror + analytic beam mirror, caustics, drip ripples), beam, drops, motes (8 blocks) | **tap** = chime ring through crystals + pool ripple | 602 | 8 | L |
| cforest | crystal-forest.js (1455) | 6 lights animated (crown lights, chime), butterflies (CPU paths), motes (GPU) | O: crystal depth prepass, grass (~40k blades, VS wind); T: crystals (as cave), ground glints (additive), pond (mirror, chime rings), butterflies, motes | **tap** = chime ring | 409 | 7 | L |
| ruinsO | ruins.js (2432) kind overgrown | foliage sway (VS) | O: foliage (FOLIAGE); S: foliage casters; T: leaves/pollen particles (PARTICLE 148) | press = gust | 233 shared | 0 | M |
| ruinsF | ruins.js, flooded | sim + 35 items move (per header: floating planks/trash/rafts; verify), fish boids | O: foliage, fish (FISH 40); T: coast water with RIM_TIR + NV_SLOPE + soft foam (`ruins.js:1626`) + mist particles | press = ripple + fish dart | shared + coast | 0 | M |
| ruinsS | ruins.js, supernatural | 174 debris items drift along the wind | O: foliage; T: rising rain / fragment particles; frozen lightning (emissive 16 + 1 light) | press = time lurch (debris shudder) | shared | 1 | M |
| rainforest | rainforest.js (2106) | foliage sway, butterflies/macaws, drips | O: foliage, flyers (FLY 49); S: foliage; T: river water (river.js shader) + particles (PARTICLE 210, mist/spray/motes) + falling drips (FALL 39) | press = gust + macaws take off; water press = ripple + splash (consumed) | 360 + river | 0 | L |
| forest | forest.js (1497) | foliage sway, falling leaves, pollen | O: foliage (FOLIAGE 25 + COMMON 32); S: foliage; T: particles (PARTICLE 210: god-ray motes, leaves) | press = gust front + leaf burst | 272 | 0 | M |
| lab | lab.js (2174) | 22 items move, 8 materials animate, 6 of 7 lights (identities per header: reels, dish, arm, rover mast, fans, lamps, CRT; verify) | O: LED/lamp glow, CRT screens (scanlines, roll, pages); T: containment field, cooling-tower steam (GLOW 114, FX 51) | press = experiment surge (flash, power dip, alarm, screens glitch) | 186 | 7 | L |
| uwcave | underwater-cave.js (1457) | 6 items move (per header likely fish; verify), bubbles, silt | T: water on cut faces + shaft + air pockets (refraction, darkness away from the beam, caustics, **ray-marched sunbeam sampling the shadow map**, halocline sheet, silt cloud) + bubbles | press = bubbles; floor press = silt stir | 308 | 2 | L |
| cavelake | cave-lake.js (1289) | 6 items move (identity per header: boat bob / lantern; verify), 3 of 5 lights flicker, drips | T: lake + river (SS mirror with analytic roof fallback, absorption, flow, drip rings) (WATER 225) | water press = ripple | 225 | 5 | M |
| cyber | cyber-city.js (1998) | vehicles, monorail, drones (instanced, CPU paths), windows toggle, 1 light (train/honk) | O: glow signs/windows (GLOW 181, flicker/scroll), vehicles (VEH 35); T: holo panels, steam particles (PART 79) | press = sign light pulse + nearest vehicle honk | 341 | 8 | L |
| alienS | alien-ocean.js (2349) kind shallow | 3 boid schools, spores, bubbles; 2 lights | O: life (ribbon kelp, pods, glow), fish; T: water (caustics, shafts), specks, bubbles | press = fish scatter + bubbles | 773 shared | 2 | L |
| alienM | alien-ocean.js, mid | drifters, glow; 4 of 5 lights animated | O: life, lanterns; T: water (dim), specks | press = bioluminescence pulse (point light with haze rides it) | shared | 5 | M (after alienS) |
| alienD | alien-ocean.js, deep | giant creature pass (`creaturePhase` 14), distant pulses; 6 of 7 lights animated | O: veins/lures glow; T: near-black water, marine snow | press = pulse; the creature turns toward the light | shared | 7 | M (after alienS) |
| mine | mine.js (1780) | 4 materials, 3 of 4 lights animate (per header: lantern flicker/swing; verify) | T: dust motes + grit trickle (DUST 122), cobwebs (WEB 44) | press = roof dust + lantern swing | 186 | 4 | M |
| lava | lava-field.js (1271) | 4 lights flicker; lava advection is time-driven | O: lava (Voronoi crust plates, emissive, LAVA 96), terrain (ropes, glints, TERRAIN 90); T: screen-space heat shimmer, smoke/steam/embers/spatter (FX 223) | press = lava splash / ember burst | 483 | 4 | L |
| mesa | mesa-canyon.js (1357) | none on the CPU (river, haze, particles are time-driven) | O: strata rock shader (ROCK 136); T: silty river (RIVER 119), dust haze + shafts (DUST 76), rockfall burst (BURST 101) | **tap** (`tapType 'tap'`): river = ripple, rock = rockfall + dust puff | 432 | 0 | M |
| trav | travertine.js (1145) | none on the CPU | O: calcite rock (ROCK 75); T: pools (POOL 115), overflow film (FILM 76), steam (STEAM 66) | pool press = ripple | 372 | 0 | M |
| station | space-station.js (1388) | 6 items, 2 materials, 3 of 6 lights (per header: arm, astronaut, wing slew, nav-light blink; verify) | O: space backdrop where depth is empty (planet, clouds, night lights, limb, Milky Way, sun glare, stars) (SPACE 224); 5 transmissive solar wings | press = RCS puff + wings slew | 224 | 6 | M |

Material flags per biome, from the survey:
- transmissive items: glacier 23, basalt 51, snowfield 2, lab 3, mine 2, station 5, ruinsS 1.
- `innerFaces`: glacier, basalt, snowfield.
- HDR emissive > 1 (bloom): deep 12, cavelake 16, ruinsS 16, mine 15.8, lab 9.9, lava 2.2, station 1.1.

### 2.1 Reusable Unity components (build once, used by many)

| Component | Covers | Biomes |
|---|---|---|
| **C-Std** `Civilight/Standard` plus includes (env, BRDF, shadows, fog, local lights) | every engine item | all 32 |
| **C-Water-Coast** `CoastSim.cs` (port `coast.js:52-…`, node parity test like `PORTING.md` §6) plus `CoastWater.shader` with keywords `RIM_TIR`, `NV_SLOPE`, `FOAM_SOFT` | sea sim plus water | coast, island, glacier, basalt, ruinsF |
| **C-WaterLib** `CivilightWater.hlsl`: `cellEdge`/`caustic`, `vnoise`, `foamTex`, `swellAt`, refraction-with-fallback, Beer-Lambert, Fresnel env/glint | functions shared by every water shader | coast family, river, resort, rainforest (river shader), aquarium, coral, alien×3, deep, uwcave, cavelake, cave pool, trav pools, mesa river, cforest pond |
| **C-Particles** stateless procedural quads: `Graphics.RenderPrimitives` (6 verts × N instances), data textures for tables (`PORTING.md` §5), additive or premultiplied blend | GPU particles | gold/black/snowfield (SandWind), snowfield blizzard, basalt spray, forest/rainforest/ruins (shared PARTICLE_WGSL), mine dust, lava FX, mesa dust/burst, trav steam, lab steam, cyber particles, cave/cforest motes, alien specks, deep specks, uwcave bubbles |
| **C-Foliage** foliage VS sway plus a `CivShadow` pass (FOLIAGE_COMMON) | instanced leaves | forest, rainforest, ruinsO/F/S |
| **C-Boids** CPU boids plus `RenderMeshInstanced` fish with a tail-wiggle VS | schools | aquarium, coral, alienS, ruinsF (uwcave and cyber reuse the instanced draw only) |
| **C-Crystal** depth prepass (ColorMask 0, opaque queue) plus a transparent shade pass with `ZTest LEqual`: SS refraction + RGB dispersion, facet normals from `ddx/ddy`, glints, chime ring uniform (`CRYSTAL_VS_WGSL`, 16 lines, identical in both) | crystals | cave, cforest |
| **C-Pick** analytic pick: ray from `camera.ScreenPointToRay`, converted to engine space, intersected with the water plane / heightfield / spheres as the web code does. Not Physics colliders. | press targeting | all interactive biomes |

Bespoke work (no reuse): cave rock and pool, uwcave beam, lava crust and shimmer, mesa strata, trav film, station space backdrop, cyber glow/vehicles, lab CRT/LED/field, alien life, deep plume, cavelake mirror.

---

## 3. Porting plan

### 3.1 File layout (`U/Assets/…`)

```
Scripts/Civilight/Core/       EngineSpace.cs, CivilightFrame.cs, CivilightClock.cs, CivilightLights.cs,
                              CivilightOrbitCamera.cs, CivilightMaterialBinder.cs, SceneMetaV2.cs
Scripts/Civilight/Render/     CivilightShadowFeature.cs, CivilightHazeFeature.cs, CivilightPostFeature.cs
Scripts/Civilight/Shared/     Water/CoastSim.cs, Boids/*.cs, Particles/*.cs, Pick/*.cs
Scripts/Biomes/<Id>/          <Id>Biome.cs (+ <Id>Sim.cs etc.)   — one folder per biome, owned by one agent
Shaders/Civilight/            Standard.shader, Core/*.hlsl (Env, Brdf, Shadow, Fog, Lights, EngineSpace, Water, Noise)
Shaders/Biomes/<Id>/          *.shader / *.hlsl for that biome only
tools/scene-extractor/adapters/<id>.mjs, tools/scene-extractor/survey.mjs
```

### 3.2 Biome interface (the only shared signature)

```csharp
public interface ICivilightBiome {
    string Id { get; }
    void Setup(BiomeContext ctx);          // ctx: root (glTF instance), SceneMetaV2, BiomeData (sidecar), CivilightFrame,
                                           //      CivilightLights, params (from scene.json params + overrides), Find(key)
    void Tick(float t, float dt);          // t = CivilightClock time (engine.time semantics), dt clamped 0.1
    bool OnPointer(in CivPointer e);       // Down/Move/Up/Cancel/Tap, screen px, pointerId, engine-space ray; true = consumed
    void Dispose();
}
[AttributeUsage(AttributeTargets.Class)] public sealed class CivilightBiomeAttribute : Attribute { public CivilightBiomeAttribute(params string[] ids) {} }
```

- **Registry by reflection** over `[CivilightBiome("ruinsO","ruinsF","ruinsS")]`, so no agent edits a central list.
- `BiomeLoader` calls the registered biome after glTF instantiation and `CivilightMaterialBinder`. If none is registered, the biome is static (C-Std only).
- Custom draws:
  - Mesh renderers, created by the biome on `custom` nodes, with the biome's material, queue set per §1.7.
  - Or `Graphics.RenderMesh` / `RenderMeshInstanced` / `RenderPrimitives` called in `Tick`, with `RenderParams.layer` = the slot layer and `camera` = the slot camera.
  - No per-biome renderer features. If one is unavoidable (station backdrop "where depth is empty" can be a far-plane quad at queue 2450 with `ZTest LEqual`), raise it with the core owner.
- Extractor marking: node `name = role:key` and `extras` (§1.11). `ctx.Find("palm:0:trunk")` returns the Transform. `anim` nodes are never batched. Static `item` nodes may be combined.

### 3.3 Tasks

Batch 0 must finish (E1, R1, R2) before Batches 2-4 start. Inside a batch, tasks touch disjoint files.

**Batch 0: foundation**

| Task | Files | Done when | Model |
|---|---|---|---|
| E1 Extractor v2 (**`X` is being edited by another agent right now: the owner of that work does E1, or E1 starts after their change lands. Never edit it in parallel.**) | `X`, new `tools/scene-extractor/lib/*.mjs` | quat fix; full material extras; scene.json v2 (env, shadow, lights, camera from viewer, tap, params, palette); role/key node names; floor role; raw COLOR_0/TEXCOORD_0; no white fallback; adapter hook (`adapters/<id>.mjs` optional per biome); sidecar `.data.bin` writer | sonnet |
| E2 Extractor check | `tools/scene-extractor/check.mjs` | re-reads each glb: rotation of a known item matches `E.mat4.trs`; emissive > 1 survives; all 32 OK | haiku |
| E3 Survey | `tools/scene-extractor/survey.mjs` | prints the §2 Upd columns; writes `animated` keys into scene.json | haiku |
| R1 Core shading | `Shaders/Civilight/*`, `Scripts/Civilight/Core/{EngineSpace,CivilightFrame,CivilightClock,CivilightLights,CivilightMaterialBinder,SceneMetaV2}.cs` | Standard passes CivOpaque/CivBack/CivTransmissive/CivShadow ported 1:1 (§1.3-1.8); coast and resort static items match web screenshots side by side at both Fold ratios (`feedback-match-design`) | sonnet |
| R2 Render features | `Scripts/Civilight/Render/*` | custom shadow A/B with fit plus the per-biome `fit`/softness; haze; bloom chain plus neutral plus dither; Volume tonemap/bloom off. Snowfield (soft) and cave (fit) shadows match. Coordinate URP asset flags with the pipeline owner. | opus |
| R3 Camera + input | `CivilightOrbitCamera.cs`, `CivPointer` struct; bridge message spec (handed to the pipeline owner) | constants per §1.10; viewer defaults; down/move/up/consumed routing; tap 8 px / 350 ms (450 ms for tap-only biomes) | sonnet |
| R4 Parity harness | `tools/parity/` (headless capture of `viewer.html?biome=` at 1248×1972 and 1848×2448; Unity capture via `requestSnapshot`) | one command produces side-by-side PNGs per biome | sonnet |

**Batch 1: shared components** (parallel, after R1)

| Task | Files | Done when | Model |
|---|---|---|---|
| C1 CoastSim + coast water | `Shared/Water/CoastSim.cs`, `Shaders/Civilight/Core/Water.hlsl`, `Shaders/Biomes/Coast/CoastWater.shader`, parity fixture | node N-step checksum parity ≤ 1e-4; keywords RIM_TIR / NV_SLOPE / FOAM_SOFT | sonnet |
| C2 Particles | `Shared/Particles/*`, `Shaders/Civilight/Particles.hlsl` | procedural quads plus data textures; `createSandWind` port with storage→texture (desert-gold `:479-480`) | sonnet |
| C3 Foliage | `Shaders/Civilight/Foliage.shader` | sway VS plus CivShadow pass; forest sample matches | sonnet |
| C4 Boids | `Shared/Boids/*` | instanced fish with tail VS; aquarium school behaviour matches | sonnet |
| C5 Crystal | `Shaders/Civilight/Crystal.shader` | prepass plus LEqual shade, dispersion; cforest crystals match | sonnet |
| C6 Pick | `Shared/Pick/*` | plane/heightfield/sphere picks equal the web `hitWater`-style results | haiku |

**Batch 2: simple and reuse biomes** (parallel; one agent each)
- coast: C1 owner, S.
- island, glacier, basalt: need C1. Each M/S.
- mountains, river, resort: S/M.
- gold, then black and snowfield: need C2.

Each is `Scripts/Biomes/<Id>/`, `Shaders/Biomes/<Id>/`, plus `adapters/<id>.mjs`. Done: the R4 side-by-side matches, motion and interaction match, no console errors. Model: sonnet.

**Batch 3: cube water and caves**
- aquarium, deep, coral: sonnet.
- cavelake: sonnet.
- cforest: needs C5. Sonnet.
- cave: opus (rock SDF mesh plus pool mirror plus chime).
- uwcave: opus (beam march on the custom shadow map).

**Batch 4: dioramas**
- forest, rainforest, ruins (one agent for all three kinds: same file).
- lab, cyber, mine, lava, mesa, trav, station.
- alien (one agent, three kinds).

All sonnet. lava's heat shimmer and alien's water may escalate to opus only on a hard bug.

**Per-biome definition of done:**
1. Static frame at the viewer camera matches at 1248×1972 and 1848×2448.
2. The `update` motions listed in §2 are present at the same speed.
3. Press/tap reactions behave as in the web.
4. No stand-ins: flat or skeleton substitutes count as not done.

---

## 4. Risks and closest fallbacks (Android / URP 17)

| Risk | Why | Fallback (closest look) |
|---|---|---|
| Screen-space refraction cost | Every water, glass and crystal fragment does 7 (glass) or several (water) `_CameraOpaqueTexture` taps plus depth taps; opaque and depth copies of a ~1.4k×1.9k MSAA frame every frame | Opaque texture downsampling "2x Bilinear" (softer refraction); reduce the trans taps from 7 to 4 with the same golden-angle pattern |
| MSAA 4× plus depth copy | URP CopyDepth from an MSAA target on GLES3 can force a resolve or depth priming | Vulkan preferred; on GLES use MSAA 2× (the engine's thermal fallback is the same, `PORTING.md` §10) |
| rgba16float colour | Needed for HDR emissive up to 20 and bloom | HDR Precision 32-bit (R11G11B10); dither already hides banding; dark biomes (alienD, deep, mine) show it first |
| Dispersion | 3 opaque samples per tap per channel (`engine.js:789-791`); crystals in cave/cforest use it on large areas | dispersion on/off per quality level; when off, sample once with the green offset |
| RGBA32F data textures | coast-family sims upload `nx×nz×16` bytes per frame; vertex texture fetch in `vs_water` (`coast.js:420-423`) | Supported on GLES3/Vulkan with point sampling (WGSL already uses `textureLoad`, no filtering) |
| Storage buffers | desert HM/PT are read in the vertex stage (`desert-gold.js:479-480`); GLES3 has no SSBO in VS | float textures + `LOAD_TEXTURE2D` (`PORTING.md` §5): exact |
| Compute | none used | — |
| Hash/noise precision | WGSL uses `fract(sin(x)*43758.5453)` (e.g. `coast.js:370-373`); mobile `sin` on large arguments differs per GPU | always `float` (never `half`) in Civilight HLSL; if caustics or foam look different on Mali/Adreno, switch the hash to an integer hash (pattern changes, character stays) |
| Custom shadow map vs URP | URP main-light shadows cannot reproduce the fit, PCF or map B | the custom feature (R2) is the plan, not a fallback; skip map B when there are no transmissive casters |
| Geometry size | mine 742k, station 539k, lava 530k verts in glb, plus custom meshes (forest/rainforest foliage, cforest grass 40k blades); the web never measured device fps (`README.md:45,65`) | keep everything as single merged meshes (UInt32 indices); grid slots render once and cache (render on demand like the engine `:1513`); LOD only after a device measurement |
| Transparent ordering | engine order = transmissive items back to front, then hooks in code order, then haze | explicit queue values per draw (§1.7); never rely on URP distance sort for hook draws |
| Haze sees no transmissive depth | same as web (`ENGINE_API.md:183`) | identical behaviour, no action |
| Tone map / bloom mismatch if URP post is used | §1.9 | custom post feature (R2); never re-enable the Volume tonemapper on Civilight cameras |
| Camera feel | CSS px versus device px | convert by density to dp before the 0.008 / 0.006 rad factors |
| Audio (cave `sound`, cyber honk) | WebAudio | out of scope; visual reaction only |
