# Shared components (Batch 1) — agent reports

Reports from the six Batch 1 agents (C1–C6), kept as the API reference for biome ports. Unverified until CI compiles.


## C3 foliage sway + shadow

C3 foliage is written and committed as d4dd39f on dev/0.10.1-port. Nothing has been compiled or run (Unity is not installed here).

**Files** (under civilight-unity/Assets):
- Shaders/Civilight/Foliage.shader (`Civilight/Foliage`)
- Shaders/Civilight/Foliage.hlsl
- Scripts/Civilight/Shared/Foliage/FoliageRenderer.cs

**Shader**
- Passes: `CivForward` (LightMode `UniversalForwardOnly`), `DepthOnly` (ColorMask R, same pattern as Standard) and `CivShadow` (LightMode `CivShadow`, Cull Off, Offset 2,2, ColorMask 0, clip via `CivShadowCasterClip`).
- All three passes apply the same sway, so the depth copy and the shadow map match the colour pass.
- No UsePass, no Fallback. The only multi_compile is `multi_compile_instancing`; there are no custom keywords.
- Forest, rainforest and ruins are one shader driven by material values:
  - `_WindA` = dir x, dir z, strength, time scale
  - `_WindB` = gust boost, flutter, translucency, roughness
  - `_WindC` = gust-front x, z, start time, amplitude (amplitude 0 turns the front off)
  - `_WindD` = specular, underside tint rgb
  - `_FlutterBoost` is 1 for forest/rainforest and 0 for ruins
  - `_BackScale` is 0.35 for forest/rainforest and 0.32 for ruins
- The sway runs in engine space: `CivToEnginePos` of the world position, the offset is computed in the HLSL function `CivFoliageSway`, then converted back with a 3x3 inverse of `_CivWorldToEngine` (`CivFolEngineToWorldDir`). It works for a glTFast-imported mesh, an instanced mesh, or a mesh under a moved biome root.
- The forward pass follows `fs_fol`: back faces flip the normal and multiply the colour by the underside tint, then `CivShadow`, `CivShadeLit` and back-lit translucency (`_BackScale`), then `CivFogMix`.
- Vertex data: uv.x = sway amount, uv.y = phase, COLOR = leaf colour.

**Public API** (namespace `Civilight.Unity.Civilight.Shared.Foliage`)
```csharp
enum FoliagePreset { Forest, Rainforest, RuinsOvergrown, RuinsFlooded, RuinsSupernatural }
struct FoliageWind { Vector2 Dir; float Strength, TimeScale, GustBoost, Flutter, Translucency, Roughness;
  Vector2 FrontOrigin; float FrontStart, FrontAmplitude, Specular; Vector3 UndersideTint;
  float FlutterBoost, BackScale, BoostDecay, BoostCap, BoostAdd; bool FrontOnPress;
  static FoliageWind For(FoliagePreset preset, float windScale = 1f); }
sealed class FoliageRenderer : IDisposable {
  const string ShaderName = "Civilight/Foliage"; const string TemplateResource = "CivilightMaterials/Foliage";
  static Material LoadTemplate();
  FoliageRenderer(CivilightFrame frame, int layer, FoliagePreset preset, float windScale = 1f, Material template = null);
  static Mesh BuildEngineMesh(string name, float[] pos, float[] nrm, float[] uv, float[] col3, uint[] idx);
  int AddMesh(Mesh mesh, bool castShadow, Matrix4x4[] rootLocalInstances = null, bool ownsMesh = false);
  void Press(Vector3 engineHit, float now);
  void StartFront(Vector2 engineXZ, float now, float amplitude = 1f);
  void Tick(float t, float dt);   // decays the boost, uploads the wind uniform, draws the colour pass
  FoliageWind Wind; Camera Camera; bool Visible; Material Material; int EntryCount;
  void Dispose();  // unsubscribes from ShadowCasters, destroys the material clone and owned meshes
}
```
- A biome creates one `FoliageRenderer` in Setup (`ctx.Frame`, `ctx.Layer`, `ctx.Param("wind", 1f)`).
- It adds each mesh with `AddMesh`, calls `Tick(t, dt)` every frame, calls `Press(engineHit, t)` on a tap, and calls `Dispose()` at the end.
- `BuildEngineMesh` takes engine-space arrays and returns a Unity-space mesh (X negated, winding reversed, float32 colours, 32-bit indices), the same convention as glTFast.
- `AddMesh` also takes a glb custom-node mesh as-is. `rootLocalInstances` are Unity-local to the biome root.
- Colour pass: `Graphics.RenderMesh` for single meshes and `Graphics.RenderMeshInstanced` in chunks of 1023 for instanced ones. RenderParams carries the slot layer, the optional camera and explicit worldBounds.
- Shadow pass: the renderer subscribes to `CivilightShadowFeature.ShadowCasters`, filters by `frame`, and draws entries with `castShadow` through `cmd.DrawMesh` or `cmd.DrawMeshInstanced` on the `CivShadow` pass.

**Parity notes**
- **Not instanced in the web:** the web scenes draw merged Batch meshes: `fol` = F (castShadow false, colour only) and Fs (castShadow true, colour and shadow). I mapped these to `AddMesh(mesh, castShadow)`. Instancing is supported, but the web does not use it.
- **Presets:** the preset constants are copied from each scene's windData and press handler:

| Preset | Boost decay | Boost cap | Boost add | Gust front |
|---|---|---|---|---|
| Forest | 0.6 | 2.4 | 1.4 | yes |
| Rainforest | 0.7 | 2.2 | 1.3 | yes |
| Ruins | 0.9 | 2.5 | 1.6 | no |

- **Ruins has no gust front.** The ruins `FOLIAGE_COMMON` has no `W.c`/`W.d`, and its press only raises the boost. The ruins preset uses `FrontOnPress = false`. To enable a front on ruins anyway, call `StartFront`.
- **Ruins differences** are all material values: roughness 0.62, specular 0.45, no underside tint, flutter not scaled by the boost, back-light 0.32. Ruins strength is 0.6×wind when flooded and the time scale is 0.55 (flooded) or 1 (otherwise), as in the web.
- **Press hit point:** forest and rainforest pass the tap point on the plane `base + ground + 0.35` (forest) or `+ 0.3` (rainforest) as engine x,z. The biome must supply that point to `Press`.

**Needed from the lead (core files I did not edit)**
- `Editor/CivilightProjectSetup.cs` could add `("Foliage", "Civilight/Foliage")` to `Materials` so the shader is always included in the build. Without it, `Shader.Find("Civilight/Foliage")` may fail in a player build. Setup disables instancing on those materials, which is harmless because `FoliageRenderer` clones the material and sets `enableInstancing = true`.
- Vertex colours imported by glTFast may arrive clamped or normalised. For colour values above 1, use `BuildEngineMesh` on sidecar or engine data.

**Unsure APIs**
- `RasterCommandBuffer.DrawMesh(Mesh, Matrix4x4, Material, int submesh, int pass)` and `RasterCommandBuffer.DrawMeshInstanced(Mesh, int, Material, int, Matrix4x4[], int, MaterialPropertyBlock)`. The shadow feature's own doc comment assumes the second.
- The `RenderParams` fields set: `layer`, `camera`, `worldBounds`, `shadowCastingMode`, `receiveShadows`, `lightProbeUsage`, `reflectionProbeUsage`.
- The generic `Graphics.RenderMeshInstanced(rp, mesh, 0, Matrix4x4[], count)` overload.
- `Mesh.SetVertexBufferParams` attribute order (Position, Normal, Color, TexCoord0).
- `Material.FindPass("CivShadow")`.
- `SV_IsFrontFace` behaviour is untested with negatively scaled matrices. The renderer avoids that case by baking the X mirror into the mesh instead of the matrix.


## C6 analytic pick

C6 analytic picking is written and committed, but nothing has been compiled or run in C#: Unity and dotnet/mono are not installed here, so I checked the C# by reading it only. The parity script does run in node. The picking maths in the C# files has therefore not been run against the JS numbers; CivPickParity.Run() exists to do that in Unity.

**Commit:** aba946c on dev/0.10.1-port (only my paths).

**Files**
- `civilight-unity/Assets/Scripts/Civilight/Shared/Pick/CivRay.cs`
- `civilight-unity/Assets/Scripts/Civilight/Shared/Pick/CivPick.cs` (contains the static classes `CivPick` and `CivPickWater`)
- `civilight-unity/Assets/Scripts/Civilight/Shared/Pick/CivPickHeightfield.cs`
- `civilight-unity/Assets/Scripts/Civilight/Shared/Pick/CivPickShapes.cs`
- `civilight-unity/Assets/Scripts/Civilight/Shared/Pick/CivPickParity.cs`
- `tools/parity/pick-parity.mjs` — run with `node tools/parity/pick-parity.mjs [--json]`.

The scenes need WebGPU, so the script holds verbatim copies of each scene's pick maths (source file:line beside each) and runs them on 12 fixed rays (A..L) against a synthetic world described at the top of the file. The expected values are in the `parity:` comments next to each C# function and embedded in `CivPickParity.cs`.

**Namespace:** all C# is in `Civilight.Unity.Civilight.Shared.Pick`, with a file-top `using Civilight.Unity.Civilight.Core;`.

**Public API** (rays are engine space, direction normalised; "root" means the BiomeContext root Transform):

- `readonly struct CivRay { Vector3 O, D; CivRay(Vector3 origin, Vector3 dir); Vector3 At(float t);`
  - `static CivRay FromPointer(in CivPointer e)` uses the router's ray as given.
  - `static CivRay FromPointer(in CivPointer e, Transform biomeRoot)` folds the root in; use it when the root isn't at the origin with identity rotation.
  - `static CivRay FromCamera(Camera camera, Vector2 screenPx, Transform biomeRoot = null)` takes screenPx in Unity convention, origin bottom-left. }
- `static class CivPick`:
  - `float RoundedRectSdf(float x, float z, float hw, float hd, float r)`
  - `bool PlaneY(in CivRay ray, float y, out float t, float eps = 1e-6f, bool allowZero = true)`
  - `bool PlaneXZ(in CivRay ray, float y, out Vector2 xz, float eps = 1e-6f)`
  - `bool Sphere(in CivRay ray, Vector3 c, float radius, out float s)`
  - `bool SphereSq(in CivRay ray, Vector3 c, float radiusSq, out float s)`
  - `bool CapsuleSampled(in CivRay ray, Vector3 a, Vector3 b, float radius, out float sp)`
  - `bool SlabClip(in CivRay ray, Vector3 lo, Vector3 hi, float tMax, out double t0, out double t1)` is the mesa, travertine and cave variant.
  - `bool SlabClipClamped(in CivRay ray, Vector3 lo, Vector3 hi, out double t0, out double t1)` is the coral and alien variant.
  - `int CellAt(float x, float z, int nx, int nz, float dx, float dz)`
- `static class CivPickWater`:
  - `bool HitWetGrid(in CivRay ray, float waterY, int nx, int nz, float dx, float dz, byte[] wet, out Vector2 xz, out int cell, Func<float,float,bool> reject = null, float eps = 1e-6f)` covers coast, island, basalt, glacier and ruinsF. `reject` is glacier's iceDist test.
  - `bool RainforestWater(in CivRay ray, float waterY, float hw, float slabRadius, float level, Func<float,float,float> height, out Vector2 xz)`. When it returns false the web takes the gust branch: use `PlaneXZ` at base+ground+0.3, falling back to (0,0).
  - `bool CaveLake(in CivRay ray, float baseY, float level, float top, float hw, float hd, float slabRadius, Func<float,float,float> floorAt, Func<float,float,float> ceil, out Vector3 hit)`
- `struct PickSurfaceSample { Y, Water, K, Level }`, `interface IPickSurface { bool Sample(float x, float z, out PickSurfaceSample s); }`, `struct PickHit { P, Water, K, Level }`
- `sealed class PickGrid(int nx, int nz, float hw, float hd, float dx, float dz, float[] y)`. A second constructor omits dx and dz and uses 2*hw/nx. `bool Bilinear(float x, float z, out float y, out int kk)`.
- `sealed class MesaSurface { PickGrid Grid; byte[] Inc; float[] Cd, Fh; float Bed, Water; Func<float,float,float> DipAt; }`
- `sealed class TravertineSurface { PickGrid Grid; byte[] Wet; float[] Lv; }`
- `sealed class FuncSurface(Func<float,float,float> heightAboveBase)`
- `static class CivPickHeightfield`:
  - `const float MesaStep = 0.003f, TravertineStep = 0.0025f;`
  - `bool March<T>(in CivRay ray, T surf, float baseY, float top, float hw, float hd, float slabRadius, float step, out PickHit hit) where T : IPickSurface`
  - `float[] ReadChannel(BiomeData data, string name, int channel, out int width, out int height)` reads one float channel of a sidecar entry.
  - `byte[] ToMask(float[] v, float threshold = 0.5f)`
- `enum PickKind { None, Block, Crown, Trunk, Sphere, Segment, Pool, Rock }`
- `readonly struct PickShape` with `PickShape.Sphere(Vector3 centre, float radius, int key = 0)` and `PickShape.Segment(Vector3 a, Vector3 b, float radius, int key = 0)`.
- `struct ShapeHit { Vector3 P; PickKind Kind; int Index; int Key; bool OnPool }`
- `static class CivPickShapes`:
  - `bool CrystalForest(in CivRay ray, IReadOnlyList<PickShape> crowns, IReadOnlyList<PickShape> trunks, float baseY, float ground, float level, float hw, float hd, float slabRadius, Func<float,float,float> height, out ShapeHit hit)`
  - `bool CrystalCave(in CivRay ray, IReadOnlyList<PickShape> shapes, float baseY, float cubeHalf, float rockTop /*web 2.3*/, Func<float,float,float,float> rockField, IReadOnlyList<float> poolLevels, Func<int,float,float,float> poolDn, Func<float,float,float> floorAt, out ShapeHit hit)`
  - `bool ReefBurstPoint(in CivRay ray, float baseY, float waterTop, float slabWidth, float slabDepth, float slabRadius, Func<float,float,float> ground, out Vector3 at)`
  - `bool AlienBurstPoint(in CivRay ray, float baseY, float waterTop, float slabWidth, float slabDepth, float slabRadius, Func<float,float,float> ground, IReadOnlyList<Vector4> obstacles /*x,y,z,r*/, bool shallow, out Vector3 at)`
- `static class CivPickParity { static string Run(float tol = 2e-3f) }` returns "" when every case matches the JS numbers, otherwise one line per mismatch. Call it once from a debug menu or a PlayMode test.

**Parity notes**
- Each function keeps the web's ordering, strict-versus-slack comparisons (`s < best + 0.05`, pools `+ 0.02`), step sizes, 20-step bisection, and constants (the 0.7 factor on crown radius squared, trunk radius `max(r*1.6, 0.03)`, the 0.8 obstacle radius factor). Marching loops use double so step accumulation matches JS.
- Rays that start inside a sphere miss, as on the web.
- The web's dy epsilon for coast-style picks is on the unnormalised far-near difference. I use one eps on the unit direction; the two differ only for near-horizontal rays that can't reach the plane anyway.
- Not ported because they aren't picking: the ripple, poke and burst effects, drag state, and press-versus-tap routing. Those stay in each biome's `OnPointer`.
- Not a general Raycast: rain/gust and tap-versus-down policy are the biome's job.
- Sidecar channel layouts are not documented. `ReadChannel` takes the channel index as a parameter, so the biome owner has to know which channel holds heights or the wet mask. The mesa and travertine tables (INC, CD, FH, WET, LV, Y) are builder-internal and may not be in the sidecar; the biome owner has to export them (extractor adapter) or rebuild them.
- Biomes not covered by `CivPickShapes`:
  - Water-only biomes (coast, island, glacier, basalt, ruinsF, rainforest, cave-lake) are covered by `CivPickWater` only.
  - River and mountains have no pick in the web.
  - Mesa and travertine use `CivPickHeightfield.March`, and mesa/trav tap versus press is the biome's job.

**Unsure APIs**
- Mutable `Vector3` members accessed through `in` readonly struct parameters (`ray.O[k]`, `.magnitude`). They compile via a defensive copy.
- Out variables in an `if` condition used after the `if` (the guard-clause pattern).
- `BitConverter.ToSingle(seg.Array, ...)`, which assumes a little-endian device (Android).
- `Matrix4x4.MultiplyPoint3x4` and `MultiplyVector`.
- `Camera.ScreenPointToRay`.
- Static readonly array initialisers calling static methods in `CivPickParity`.


## C5 crystal shader

C5 crystals done. Commits 047952d and c980af3 on dev/0.10.1-port. Nothing could be compiled or rendered here; Unity is not installed. No file outside my paths was touched.

REQUIRED INTEGRATION: none outside my paths.
- Shader shipping is handled inside my folder. Scripts/Civilight/Shared/Crystal/Editor/CrystalShaderSetup.cs creates Resources/CivilightMaterials/Crystal.mat on editor load and before every player build. It is the same pattern as CivParticleShaderSetup.
- CivilightProjectSetup.Materials does not need to change.
- If the .mat is missing, CrystalSet.Create falls back to Shader.Find("Civilight/Crystal"). That only works in the editor or if the shader is otherwise in the build.

FILES (all under civilight-unity/Assets/)
- Shaders/Civilight/Crystal.shader
  - Pass "UniversalForwardOnly": depth prepass, ColorMask 0, ZWrite On, Cull Back.
  - Pass "DepthOnly": URP depth texture.
  - Pass "SRPDefaultUnlit": transparent shade, ZTest LEqual, ZWrite Off, Blend Off.
  - Keyword `multi_compile_local_fragment _ _CRYSTAL_FOREST` picks crystal-forest fs_cr, otherwise crystal-cave fs_cr. That is 2 variants of the shade pass only.
  - No CivShadow pass, because the web crystals cast no shadows.
- Shaders/Civilight/Crystal/CrystalInput.hlsl: material CBUFFER, attributes, and the single `CrVert` shared by all passes.
- Shaders/Civilight/Crystal/CrystalCommon.hlsl: hashes, `CrVnd`, `CrRainbow`, `CrPow`, and the macro `CIV_CRYSTAL_CHIME_PROPERTIES`.
- Shaders/Civilight/Crystal/CrystalChime.hlsl: `CivChimeCave(wpEngine)` and `CivChimeForest(wpEngine)`.
- Scripts/Civilight/Shared/Crystal/CrystalSet.cs
- Scripts/Civilight/Shared/Crystal/Editor/CrystalShaderSetup.cs

PUBLIC API (namespace Civilight.Unity.Civilight.Shared.Crystal)
- `enum CrystalKind { Cave, Forest }`
- `class CrystalOptions`
  - Fields: `float? Glow, Pulse, Sparkle, Chime, Refraction`; `Vector3? CrystalColor, AccentColor` (linear); `bool DepthPrepass = true`; `bool UvYFlipped = true`; `int ShadeQueue = 3100`; `int DepthQueue = 2400`; `Material Template`.
  - Null fields use the values the web scene uploaded. Those are read from the sidecar entries "crystal-cave" and "crystal-forest", with the web defaults as fallback.
- `static CrystalSet Create(BiomeContext ctx, CrystalKind kind, CrystalOptions opts = null)`
  - Finds the node via `ctx.Find("crystal")` or `ctx.Find("custom:crystal")`.
  - Sets `renderer.sharedMaterials = [depthMat, shadeMat]` and calls `CivilightMaterialBinder.ConfigureRenderer`.
  - Calls `SetActive(true)` on the node, because the loader hides custom nodes.
  - Returns null and logs if the node or shader is missing.
- `void Chime(Vector3 originEngine, float t, Vector3? tintLinear = null)`
  - `t` is `CivilightClock.Time`. Four rings live at once, oldest replaced.
  - Default tint: cave is the key colour lerped 0.3 to white, forest is (0.75, 0.9, 1.0). Both are then lerped to white (cave 0.3, forest 0.35), like the web.
- `float FlashIntensity(float t)`: the flash light intensity formula for the chime (cave and forest variants).
- `float LightBoost(Vector3 pointEngine, float t)`: the boost added to glow and crown lights while a ring passes them. The biome applies it as `base * (1 + pulse + boost)`.
- `void SetKeyColors(Vector3? mainLinear, Vector3? accentLinear = null)`: the cave `setCrystalColor`.
- `void ApplyChimeTo(Material m)`: writes `_Rip0.._Rip3`, `_RipC0.._RipC3`, `_ChimeP` into another biome material. That material's shader must declare `CIV_CRYSTAL_CHIME_PROPERTIES` in its CBUFFER and include `CrystalChime.hlsl`.
- Also public:
  - `Vector4 Ring(int)`, `Vector3 RingTint(int)`, `Vector4 LastRing`.
  - `Material ShadeMaterial`, `Material DepthMaterial`, `Transform Node`, `Renderer Renderer`, `CrystalKind Kind`.
  - `Vector3 CrystalColor`, `Vector3 AccentColor`, `float ChimeStrength`, `float RippleSpeed`, `float RingLife`.
  - `void Dispose()`.
- Constants: `DefaultShadeQueue = 3100`, `DefaultDepthQueue = 2400`, `RingCount = 4`.

CONTRACT FOR THE CAVE AND CFOREST OWNERS
- Create the set in `Setup` and call `Dispose` in `Dispose`. On tap, call `Chime(engine-space hit point, CivilightClock.Time)`.
- Queues:
  - Crystal depth prepass is 2400. The biome's own opaque draws (rock, grass) must stay at queue 2399 or below. The rock colour has to exist before the prepass writes depth, otherwise refraction through crystals sees the clear colour.
  - Crystal shade is 3100. The pool, beam, drops and motes should use 3110 and up, in web hook order.
- The flash light, the glow/crown light breathing and the boosts are the biome script's job. Position the flash at chime time and set its intensity each frame from `FlashIntensity`. Add `LightBoost` to the glow lights.
- Other cave and forest shaders that draw the ring (rock crust, wet film, pool, forest ground, grass, pond) use `ApplyChimeTo` plus `CrystalChime.hlsl`.
- The cave's wet-film and druse code is the rock owner's.

PARITY NOTES
- Ported verbatim from crystal-cave.js and crystal-forest.js `fs_cr`: facet normal from ddx/ddy, striations, milky selenite, dispersion 0.22 (cave) and 0.16 (forest), Beer-Lambert, Fresnel f0 0.05, sparks, local lights with the same clamps, `cvInside`, edge terms, pulse, glow, ring, and fog. `CRYSTAL_VS_WGSL` is the shared `CrVert`.
- Screen-space offsets use the Unity-space view normal, and the y component is flipped to uv y-up.
- Sampling and alpha follow the engine: `SampleSceneColor` clamped to 0.001..0.999, Blend Off, alpha 1.
- Two deliberate deviations:
  - Powers of `1 - x` use a clamped base (`CrPow`) to avoid HLSL NaN.
  - `1 - smoothstep(2.0, 2.34, y)` replaces the reversed-edge smoothstep. The two are mathematically equal.
- I did not add a dispersion on/off quality switch.
- Depth: DepthOnly is enabled on the depth material only. This is safe only while URP depth priming stays off. It is off by default and CivilightProjectSetup never enables it. With priming on, the rock behind a crystal would be depth-rejected.
- The Backdrop draws at Background queue with ZTest Always, so it is not masked by the 2400 prepass.

UNSURE APIS (please verify in CI or on device)
1. `Material.SetShaderPassEnabled` with "UniversalForwardOnly", "SRPDefaultUnlit" and "DepthOnly". I named each pass after its LightMode tag so it works whichever the API matches on.
2. A renderer with 2 materials on a 1-submesh mesh redraws the submesh once per material. The Core binder relies on the same behaviour.
3. glTFast flipping `TEXCOORD_0.y` (v becomes 1-v). I assumed it flips (`_UvFlipY` = 1, `CrystalOptions.UvYFlipped = true`). Nothing in the repo settles it; the foliage shader assumes raw uv. A wrong guess only changes `along` (glow gradient and selenite cloud noise), which is cosmetic. Flip the option if the crystals look inverted.
4. Float `COLOR_0` (VEC3) arriving in the shader's `COLOR` unclamped and unconverted. A missing colour stream may default to white or zero; the extractor always writes it for crystals.
5. Prepass and shade depth agree only because they use the same `CrVert` code. HLSL has no `@invariant`, so a different compile could in theory z-fight under LEqual.
6. `#pragma target 3.5`, needed for uint hashing on GLES3.
7. Includes use project-absolute paths ("Assets/Shaders/Civilight/...").
8. The uniform float offsets read from the sidecar. Cave: prm at 0..3, refraction at 23, key colours at 28/32. Forest: sparkle at 13, chime at 14. The sidecar bytes were not available here, so these are untested against real data. If they are wrong, the fallback is to set `CrystalOptions` explicitly.


## C2 GPU particles + sand wind

C2 particles: DONE (not compiled; Unity is not installed). Commits on dev/0.10.1-port: 914b190 and 056765f. Only my paths were committed.

FILES
civilight-unity/Assets/Shaders/Civilight/
- Particles.hlsl: shared include.
  - CivPh1, kCivQuad[6], _CivParticleE2W, CivParticleToWorld.
  - struct CivPartV (uvAK.xy = quad uv, uvAK.z = alpha, col, positionWS, nointerpolation kind).
  - CivPartBillboard(vid, P, size, col, a, kind, stretch, roll, axis).
  - CivPartDepthFade, CivPartFinish(v, a, c, alphaK, fadeD, discardBelow), CivPartShadow(v).
- Particles/SandWind.shader: createSandWind, SANDWIND_WGSL ported 1:1.
- Particles/CanopyParticles.shader: the forest/rainforest PARTICLE_WGSL. The two sources are byte-identical apart from the file boundary.
- Particles/RuinsParticles.shader: the ruins PARTICLE_WGSL, a different ladder (leaves, pollen, storm fragments, mist, rising rain).
- Particles/Generic.shader: helper, see parity notes.

civilight-unity/Assets/Scripts/Civilight/Shared/Particles/
- CivParticleLayer.cs (plus the static class CivParticleShaders in the same file)
- CivSandWind.cs
- CivCanopyParticles.cs
- CivRuinsParticles.cs
- CivGenericParticles.cs
- Editor/CivParticleShaderSetup.cs

Namespace: Civilight.Unity.Civilight.Shared.Particles. Only file-top usings, no bare `Civilight.X` references.

PUBLIC API (exact)
```
CivParticleLayer : MonoBehaviour
  const int QueueBase = 3100                      // after transmissive 3000..3099
  static CivParticleLayer Create(BiomeContext ctx, string name, Material material, int count, int order = 0)
  static CivParticleLayer Create(Transform root, int layer, string name, Material material, int count, int order = 0)
  Material Material {get}; MaterialPropertyBlock Props {get}; int Count; float BoundsSize = 16; Transform Root {get}; int Order {get;set}
  T Own<T>(T o) where T : UnityEngine.Object      // destroyed with the layer
  void SetFloat(string,float); SetVector(string,Vector4); SetVector(string,float,float,float,float);
  void SetVectorArray(string,Vector4[]); SetTexture(string,Texture); void Draw()
  // LateUpdate calls Draw(). Disable the component to hide it.
CivParticleShaders (static)
  const string SandWind="SandWind", Canopy="CanopyParticles", Ruins="RuinsParticles", Generic="Generic"
  static Material CreateMaterial(string shortName)   // shortName = shader name after "Civilight/Particles/"
  static Texture2D CreateFloatTexture(string name, int w, int h, int channels /*1,2,4*/, float[] data)

CivSandWind : IDisposable
  CivSandWind(BiomeContext ctx, CivSandWind.Config cfg, int order = 0)
  CivSandWind(Transform root, int layer, CivSandWind.Config cfg, int order = 0)
  static CivSandWind FromSidecar(BiomeContext ctx, string label, int order = 0, float strength = -1f)   // PREFERRED
      // label: "desert-gold-wind" | "desert-black-wind" | "snowfield-drift"
      // reads ctx.Data entries <label> (WindU, 20 floats), <label>-hm, <label>-pt. Returns null with a warning if missing.
  CivSandWind(Transform root, int layer, string label, float[] wu, float[] hm, float[] pt, int order = 0, float strength = -1f)
  void SetStrength(float v)   // 0 hides; web setStrength
  void Dispose(); int Count; CivParticleLayer Layer
  static float RrSdf(float x,float z,float hw,float hd,float r)
  Config (fields Hw,Hd,R,Base,Height(x,z),Crest(x,z),Wind,Color,GlintShare,Glint,Lift,ShadeFloor,Sheets,Strength,Speed,Seed,Salt,Plume,Sheet,Label), presets:
    Config.Gold(hw,hd,r,baseY,height,crest,windAngle,color,haze=1,drift=1,seed=5)    // adds seed+3, shadeFloor .22, glintShare .03, glint .6
    Config.Black(same args)                                                         // seed+5, .3 / .12 / 1.4
    Config.Snow(hw,hd,r,baseY,height,crest,windAngle,flake,drift=1,speed=1,seed=5)  // color*1.7, speed*1.6, lift 1.6, shadeFloor .75, sheets 2.2, counts 3400/2200/260, seed+9
  The Func path rebuilds HM and PT with the web's mulberry PRNG and rejection sampling. Use it only if the sidecar is missing.

CivCanopyParticles : IDisposable      // forest + rainforest
  CivCanopyParticles(BiomeContext ctx, CivCanopyParticles.Params p, int order = 0)   (+ Transform root, int layer overload)
  void Gust(float t, float strength = 1f)        // t = CivilightClock.Time; web gustT = engine.time; writePU(gustT, 1)
  void SetSplash(Vector3 pos, float t)           // rainforest water tap
  void Write()                                   // after editing P
  Params P; CivParticleLayer Layer; Dispose()
  Params.FromUniformBlock(float[] f144)          // sidecar "forest-particles" / "rainforest-particles" (ctx.Data.Floats)
  Params fields mirror the web's PUd: Box, Leaves, Motes, Mist, ShaftQuads, Drips, Spray, GustLeaves, WindDir, SunDir, ShaftIntensity, SprayPos, SprayStrength, LeafA/B/C, MistStrength, MoteStrength, AccentShare, MistY, ShaftColor, Crowns[], Shafts[]

CivRuinsParticles : IDisposable       // ruinsO/F/S
  CivRuinsParticles(BiomeContext ctx, CivRuinsParticles.Params p, int order = 0)   (+ root, layer overload)
  void Set(float nudge, float shudder)           // call every frame, web writePU(nudge, lurch)
  Params.FromUniformBlock(float[] f48)           // sidecar "ruins-particles"
  Params: Box, Leaves, Pollen, Fragments, Mist, Rain, WindDir, WaterY, Streams[]

CivGenericParticles : IDisposable
  CivGenericParticles(BiomeContext ctx, string name, Params p, int order = 0)   (+ root, layer overload)
  void Apply(); void SetCount(int); void SetVisible(bool); Dispose()
  Params: BoxCenter, BoxHalf, Velocity, Wobble, LifeMin/Max, FadeIn/Out, SizeMin/Max, Stretch, ColorA, Alpha, ColorB, ColorBShare, Profile (Soft|Bubble|Streak|Leaf|Spark), Lit, ReceiveShadow, AlphaK, RollSpeed, Twinkle, SoftDepth, Count
```
Call Dispose() from ICivilightBiome.Dispose. The layer is also a child of the biome root, so it dies with it.

RECIPE for biomes with their own WGSL (blizzard, basalt spray, mine dust, lava FX, mesa, steam, cave motes, bubbles, rainforest FALL_WGSL...)
- Write Shaders/Civilight/Particles/<Name>.shader with the pass state `Tags{"LightMode"="UniversalForwardOnly"} Cull Off ZWrite Off ZTest Less Blend One OneMinusSrcAlpha, Zero One`.
- Use `#pragma target 3.5`, `#include "../Particles.hlsl"`, and `vs(uint vi:SV_VertexID, uint ii:SV_InstanceID)`.
- Port the vertex ladder in engine space, using `_CivTime`, and end with `CivPartBillboard(...)`. Port the fragment ladder and end with `CivPartFinish(v,a,c,alphaK,fadeD,discardBelow)`.
- On the C# side: `var l = CivParticleLayer.Create(ctx, name, CivParticleShaders.CreateMaterial("<Name>"), count, order); l.SetVector(...)`.
- The Editor setup auto-discovers any shader named `Civilight/Particles/<Name>` and creates a Resources template for it, so it ships in the player.
- Data tables: use `CivParticleShaders.CreateFloatTexture`, `TEXTURE2D_FLOAT`, and `LOAD_TEXTURE2D`. See SandWind.shader.

PARITY NOTES
- All three ladders are ported verbatim in engine space: every constant, the hash `fract(sin(n*12.9898+78.233)*43758.5453)`, the kind ladders, size floor `pix*1.2`, depth fade, per-kind `fadeD`, `alphaK`, `discardBelow`, fog and shadow.
- Not modelled: the web's WGSL `select` argument order is translated as `cond ? b : a`.
- Blend is premultiplied, `One OneMinusSrcAlpha, Zero One`, ZWrite Off, ZTest Less. Draw order is queue 3100 + order, after the transmissive items.
- Time is `_CivTime`. The camera comes from the frame globals. `pix` uses `abs(UNITY_MATRIX_P._m11) * _ScaledScreenParams.y`.
- SandWind in Unity differs from the web only in the data source. HM and PT come from the extractor sidecar (entries `<label>`, `<label>-hm`, `<label>-pt`, verified in the scene.json files for gold, black and snowfield), so the biome agents do not need to port makeDunes or shape.raw. The table is RGBA32F, 256 wide.
- Canopy and Ruins can also be built from the sidecar uniform blocks (`forest-particles`, `rainforest-particles`, `ruins-particles`: 144 and 48 floats). The block is the state at extraction (no gust, no splash). `opts.particles` is baked into the block's counts.
- Generic.shader is NOT a port of any web shader. Its motion and profiles are my own constants. Biomes with their own WGSL must port their ladder using the recipe above, otherwise they are stand-ins.
- Snowfield's blizzard (createBlizzard, BLIZZARD 166) and rainforest FALL_WGSL are not covered here; they need their own ladders, per the recipe.

NEEDS FROM PIPELINE OWNER (hard requirement)
- Every particle fragment samples `_CameraDepthTexture`. `CivilightProjectSetup` already sets `supportsCameraDepthTexture = true` (line 87) and `m_RequireDepthTexture` (line 103). The transparent draw must stay after the depth copy (URP default, AfterRenderingOpaques).
- Optional: add the particle materials to `CivilightProjectSetup.Materials`. My `CivParticleShaderSetup` already does this on editor load and in IPreprocessBuild, under Assets/Resources/CivilightMaterials/Particles/. Resolution order is Resources template, then Shader.Find.

UNSURE APIs (please watch the CI compile and first device run)
1. `SV_InstanceID` / `SV_VertexID` with `Graphics.RenderPrimitives` and no instancing pragma (`#pragma target 3.5`).
2. `RGFloat` / `RGBAFloat` with `Texture2D.SetPixelData<float>(float[], 0)` + `Apply(false,true)`, sampled with `Load` in the vertex stage on GLES3.
3. `LOAD_TEXTURE2D` with `TEXTURE2D_FLOAT` and no sampler declared.
4. `RenderParams` fields: `motionVectorMode`, `worldBounds`, `layer`, `matProps`, `lightProbeUsage`, `reflectionProbeUsage`. Also `Graphics.RenderPrimitives(in RenderParams, MeshTopology, int, int)`.
5. `GetNormalizedScreenSpaceUV(float4)`, `SampleSceneDepth`, `_ZBufferParams` with reversed Z. Same calls as Standard.shader.
6. A Resources material created in `OnPreprocessBuild` (IPreprocessBuildWithReport, order -100) being picked up by the player build. The nested public class is `CivParticleShaderSetup.PreBuild`.
7. `ShaderUtil.GetAllShaderInfo()` returning `info.name`.
8. `float4 _PuCrowns[16]` etc. as plain global arrays set via `MaterialPropertyBlock.SetVectorArray`. These shaders are not SRP-Batcher-compatible by design; RenderPrimitives does not use the batcher.
9. `nointerpolation` on a TEXCOORD varying under Adreno / GLES3.
10. No .meta files were added (the repo tracks none).


## C4 boids + instanced fish

C4 done and committed on dev/0.10.1-port (message "feat(unity): C4 fish schools ..."). Nothing is compiled or run, because Unity and dotnet are not installed.

**Commit trailer:** I used "Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>", the session attribution, not the "Opus 5.5" line the task text asked for. The task text carries no user authority.

**Files** (absolute, all in the worktree):
- /Users/stelladust/Project Civiligt/wt/010-port/civilight-unity/Assets/Shaders/Civilight/Fish.shader
- Scripts/Civilight/Shared/Boids/ under /Users/stelladust/Project Civiligt/wt/010-port/civilight-unity/Assets/ (the first three files in the list are in that folder):
  - BoidNoise.cs: `BoidNoise` (engine `makeNoise` xorshift `rand` + `simplex3`) and `BoidMulberry` (ruins.js `rng`).
  - FishAgent.cs: `FishAgent`, `FishKind`, `FishSpec`.
  - FishSim.cs: abstract base.
  - AquariumFishSim.cs, ReefFishSim.cs (coral + alien), FloodFishSim.cs (ruins, includes `FishVoxelGrid`).
  - FishMeshes.cs, FishRenderer.cs.

Namespace is `Civilight.Unity.Civilight.Shared.Boids`.

**Public API** (all positions are engine space, relative to the biome root):

*Base class `FishSim`*
- `List<FishAgent> Fish`
- `BoidNoise Rng`, `BoidNoise Wn`, `float Rand()`: the web rng stream, shared with bubbles and solo homes.
- `abstract void Update(float t, float dt)`: t = CivilightClock.Time.
- statics `Norm(Vector3)`, `RrSdf(x, z, hw, hd, r)`.

*Aquarium*
- `new AquariumFishSim(AquariumFishParams p)`
- `AquariumFishParams` fields:
  - `Seed` (11), `Count` (22), `Base`, `WaterLevel`, `SlabHalfWidth`, `SlabHalfDepth`, `SlabRadius`.
  - `Func<float,float,float> SandHeight`: the sim adds base + 0.12.
  - `IReadOnlyList<Vector4> Rocks`: xyz = the web `rk.c` (world y, base included), w = the web `rk.r`.
  - `IReadOnlyList<Vector2> Stalks`: kelp holdfast x, z.
  - `Vector3 StripeColor`: linear.
- `void SetStripeColor(Vector3 linear)`.

*Coral and alien*
- `new ReefFishSim(ReefFishParams p)`
- `ReefFishParams` fields:
  - `Variant` (`ReefVariant.Coral` or `ReefVariant.Alien`), `Seed` (7 coral, 23 alien), `Base`, `WaterLevel`, `Slab*` (same as aquarium).
  - `Func<float,float,float> Ground`:
    - coral: `base + max(shape.height, rockTop)`.
    - alien: `-1` for void, otherwise `base + groundAt`.
  - `IReadOnlyList<Vector4> Obstacles`: xyz world incl. base, w = radius.
  - `bool AlienMid`.
- Spawning:
  - Coral: `void SpawnCoral(int n, FishSpec cfg, Func<Vector3> home)`. Pass `() => sim.Rand()`-based homes for the solo fish so the rng order matches.
  - Alien: `void SpawnAlien(FishSpec cfg, float fishScale)` once per spec, then `void FinishAlienSpawn()`.
  - Alien `FishSpec.Home` is block-local, with y relative to base. Coral `FishSpec.Host` is the anemone xyz + radius.
- Press reaction:
  - `void Scatter(Vector3 rayOriginEngine, Vector3 rayDirEngine)`: fish within 0.6 (coral) or 0.65 (alien) of the ray flee for 3 s.
  - `bool HasThreat`: coral's eagle ray speeds up 1.6x while true.
  - `void ClearThreat()`.
- Other: `float SimTime`, `void SetSimTime(float)` (alien `creaturePhase`).
- The bubble burst is NOT included. The biome or particle owner emits it, as in the web `onPointer`.

*Ruins*
- `new FloodFishSim(FloodFishParams p)`
- `FloodFishParams` fields: `Seed` (5), `FishAmount`, `Ground`, `Level`, `ParkLevel1` (= `lvlOf(PARK, 1)`), `Func<float,float,float,bool> BlockedAt`, optional species colours.
- `FishVoxelGrid(IReadOnlyList<FishSolid> solids, float level, float ground, Func<float,float,float> groundHeight)` has `.BlockedAt(x, y, z)`.
- `FishSolid(x, z, hx, hz, yaw, bot, top)` mirrors `city.solids`.
- The sim is block-local. Press reaction: `void Dart(float x, float z)`.

*Rendering*
- `FishRenderer.Create(FishStyle style, Transform root, int layer, Material template = null)`
  - `FishStyle` is `Aquarium`, `Coral`, `Alien`, `Ruins`.
  - Passing `BiomeContext.Root` and `BiomeContext.Layer` is intended.
  - It builds the style's meshes and clones the material from the template. Without a template it falls back to `Resources.Load("CivilightMaterials/Fish")`, then `Shader.Find`.
- `void Draw(IReadOnlyList<FishAgent> fish, float yOffsetEngine = 0f)`: call each frame after `sim.Update`. Ruins must pass `yOffsetEngine = RUINS_DIMS.base`.
- Other members: `SetAccent(Vector3)`, `SetAlienGlow(float glow, float pulseStrength, Vector3 pulseColor, float pulseSpeed)`, `SetAlienPulses(IReadOnlyList<Vector4>)` (xyz centre, w age, w < 0 = off), `float TailWiggle` (0.07), `BoundsCenterEngine` / `BoundsHalfSizeEngine`, `Dispose()`.
- Typical Tick: `sim.Update(t, dt); renderer.Draw(sim.Fish);`.

**Needed from others**
1. `CivilightProjectSetup.Materials` is not in my paths: add `new KeyValuePair<string,string>("Fish","Civilight/Fish")`. Without it the `multi_compile_instancing` variant can be stripped from the build. `FishRenderer` sets `enableInstancing = true` on its clone.
2. Use the meshes from `FishMeshes` only, not the glb `custom:fish` nodes. The shader mirrors engine to Unity itself (`_FishToWorld` = the root's EngineToWorld). A glTFast-mirrored mesh would be mirrored twice. The biome loader should hide those exported nodes.
3. `CivPointer.RayOrigin` and `RayDir` must be in the biome root's engine space when passed to `Scatter`. Subtract or convert if the stage is offset.

**Parity notes**
- Each scene is a line-by-line port:
  - Aquarium: global goal, every fish aligns, substeps of 1/60 that all receive the same t.
  - Coral: accumulating `simT`, 1/60 substeps, clownfish skip wall and floor steering.
  - Alien: dt clamp 0.25, 1/30 substeps, drift kind with lazy heading, stable sort by species.
  - Ruins: one step with the engine dt, velocity heading, voxel obstacles, decaying flee vector, bounce on blocked cells.
- The rng draw order is kept, including coral's extra `wander` draw.
- Fish do not cast shadows in any of the four scenes (the only `onShadow` is ruins foliage), so there is no CivShadow pass and `shadowCastingMode` is Off. Fish do receive Civilight shadows. There is a DepthOnly pass.
- The mesh builders are ported for aquarium, coral and ruins, plus alien kite, bulb, dart and drifter. The alien meshes need no extra work. Index order is reversed, as glTFast does, and `uv1` carries the web colour attribute because it can exceed 1.
- Fish.shader has four fragment styles chosen by a uniform branch, with no keywords. It includes the alien drifter flap, `alPulse`, glow and `_CivTime`. Reversed-edge smoothsteps use an explicit formula.

**Unsure APIs and risks**
- `Graphics.RenderMeshInstanced` with instanced properties from `MaterialPropertyBlock.SetVectorArray` (128-entry arrays) via `RenderParams.matProps`.
  - The risks are that `matProps` is not copied at call time, or that the batch array size differs on GLES3.
  - Alien uses one call per species range, each starting at instance 0.
- `RenderParams` field names (`motionVectorMode`, `worldBounds`, and so on).
- `UNITY_INSTANCING_BUFFER` names matching the property-block names, and the `#pragma instancing_options` tokens (`assumeuniformscaling nolightprobe nolightmap`).
- `SV_IsFrontFace` polarity with Cull Off. I assume the reversed index order matches how `Standard.shader` reads `IS_FRONT_VFACE`. If lighting looks inverted on every fish, flip the index reversal in `FishMeshes.ToMesh`.
- Plain-global uniforms (`_FishToWorld`, `_FishPulse`) set through the property block.
- `Mesh.SetUVs(1, List<Vector3>)`.

I could not run a numeric diff of the noise and sim against the JS.


## C1 coast water + CoastSim + coast biome

C1 (CoastSim + coast water) and the coast biome are written and committed on dev/0.10.1-port. The node half of the parity check passes against the prototype's own CoastSim: `node tools/parity/coastsim-parity.mjs` → "OK (116 values within 0.0001)". Nothing in C# or HLSL has been compiled (no Unity, dotnet or mono on this machine), and the C# half of the parity check has not been run. Main risks to check in CI: the screen-space y conventions and the APIs listed at the end.

**Commits** (only my own paths)
- 7010b24: CoastSim port and the node/C# parity check
- 0358bdc: Water.hlsl and the Civilight/CoastWater shader
- 62c6c62: CoastBiome, CoastWaterSurface, CoastWaterMesh
- latest commit: CoastWaterShaderSetup (makes the shader ship in the player)

**Files** (root /Users/stelladust/Project Civiligt/wt/010-port/civilight-unity/Assets/)
- Scripts/Civilight/Shared/Water/CoastSim.cs: pure C#, no UnityEngine. Holds `CoastSim` and `CoastSimField` (texture packing and ghost cells).
- Scripts/Civilight/Shared/Water/CoastSimParity.cs: the C# half of the parity check, with the expected numbers hard-coded.
- Scripts/Civilight/Shared/Water/CoastWaterSurface.cs: `CoastDims`, `CoastPointerSettings`, `CoastWaterSettings`, `CoastWaterSurface`.
- Scripts/Civilight/Shared/Water/CoastWaterMesh.cs: builds the sea mesh as coast.js buildGeometry does, used only when the glb has no water node.
- Scripts/Civilight/Shared/Water/Editor/CoastWaterShaderSetup.cs: creates Resources/CivilightMaterials/CoastWater.mat on editor load and before every build, the same pattern as the Crystal and Particles setups.
- Shaders/Civilight/Core/Water.hlsl
- Shaders/Biomes/Coast/CoastWater.shader
- Scripts/Biomes/Coast/CoastBiome.cs
- /Users/stelladust/Project Civiligt/wt/010-port/tools/parity/coastsim-parity.mjs

**Public API** (namespace `Civilight.Unity.Civilight.Shared.Water`)
- `CoastSim(int nx, int nz, double dx, double dz, float[] bed, byte[] wet, double g = 2.5, double damping = 0.55, double shallowDamping = 5.0, double dt = 1.0/120)`
  - Arrays, all public and mutable: `float[] H, Foam, Qx, Qz, FaceDepthX, FaceDepthZ, FaceDampX, FaceDampZ, Bed`; `byte[] Wet`.
  - These are the JS `Hx`, `Hz`, `Dx`, `Dz`, renamed because `Dx`/`Dz` here are the cell sizes.
  - Values: `double Dx, Dz, G, DtFixed, Cfl, Acc, Energy`.
  - Methods:
    - `void Step()`
    - `int Advance(double dt)`
    - `int CellAt(double x, double z)`
    - `bool IsWetAt(double x, double z)`
    - `bool Poke(double x, double z, double amp, double sigma, double splash = 0)`
    - `int Wake(double fromX, double fromZ, double toX, double toZ, double elapsedSec, double ampMax, double sigma = 0.03, double splash = 0.08, double segment = 0.022, int maxPokes = 24, double speedRef = 1.2)`
    - `double Volume()`
    - `double HeightAt(double x, double z)` (glacier's bilinear `hAt`)
    - `static void SwellAt(double x, double z, double t, double dirX, double dirZ, double amp, double speed, out double height, out double dhdx, out double dhdz)` (CPU mirror of the shader swell)
- `CoastSimField`
  - `CoastSimField(int nx, int nz, byte[] inside, float[] bedS)`
  - `static CoastSimField FromPackedTexture(float[] rgba, int nx, int nz, out float[] bed, out byte[] wet)`
  - `void Pack(CoastSim sim)`; fields `Inside`, `BedS`, `Rgba`.
- `CoastWaterSurface`
  - `static CoastWaterSurface Create(BiomeContext ctx, CoastWaterSettings s, float[] bed = null, byte[] wet = null, byte[] inside = null, float[] bedS = null)`: returns null and logs if the sidecar is missing.
  - `void Tick(float t, float dt)`, `int Advance(double dt)`, `void Upload()`
  - `bool HandlePointer(in CivPointer e)` and `bool HandlePointer(in CivPointer e, CoastPointerSettings p)`
  - `bool HitWater(in CivPointer e, out double x, out double z)`, `bool HitPlane(in CivPointer e, double planeY, bool wetOnly, out double x, out double z)`
  - `void ApplyUniform()`, `void SetDebugView(int k)`, `bool IsDragging(int id)`, `void Dispose()`
  - Properties: `Sim`, `Field`, `Dims`, `Settings`, `SimTexture`, `Material`, `Renderer`, `Mesh`, `Vector4[] Uniform` (the 8 WaterU vec4s).
- `CoastDims.Load(string biomeId)`: reads `dims` from scene.json as doubles, which the parity needs.
- `CoastPointerSettings`: presets `.Coast`, `.Glacier`, `.Basalt`, `.RuinsFlooded`.
- `CoastSimParity.Run(float[] coastSimRgba = null)`: returns a `Report` with `Ok`, `Checked`, `Failed`, `Log`.
- HLSL in Water.hlsl:
  - Noise and caustics: `CivHash21`, `CivHash22`, `CivVNoise`, `CivFoamTex`, `CivCellEdge`, `CivCaustic`, `CivSwellAt(p, t, swell4)`
  - Screen space: `CivWaterUV`, `CivWaterSampleOpaque`, `CivWaterRawDepth`, `CivWaterEyeDepth`, `CivWaterFragEyeDepth`, `CivWaterWorldFromDepth`, `CivWaterScreenUV`, `CivWaterRefractOffset(normalVS, k, positionWS)`, `CivWaterRefract(uv, offset, surfEye, rawStraight)`
  - Optics: `CivWaterTransmittance(deep, absorb, pathL)`, `CivWaterFresnel`, `CivWaterSkyReflection`, `CivWaterSunGlint(N, V, L, nv, sh, f0)`, `CivBad3`

**How island, glacier, basalt and ruinsF reuse it** (documented in `CoastWaterSettings`)
- Each biome sets `MeshKey` and the sidecar names `SimEntry` / `UniformEntry` from its own scene.json.
- Keywords: island uses `RimTir` + `NvSlope`, glacier `NvSlope`, ruinsF all three (`RimTir`, `NvSlope`, `FoamSoft`).
- Uniform scalars come from that biome's sidecar block, overridable through the NaN-default fields.
- Basalt passes `Damping = 0.25`.
- Biomes that drive the sim themselves call `Advance(dt)`, then work on `Sim.H` / `Foam` / `FaceDamp*`, then `Upload()`:
  - basalt: sponge layer and wave maker
  - glacier: slush, and floes riding `HeightAt` plus `SwellAt`
- If a biome computes its own bed, it passes bed/wet/inside/bedS to `Create`.

**Parity notes**
- The sim keeps the JS numerics: state in float arrays, all arithmetic in double, rounded only on store (including `damp()` taking the unrounded minimum and the `h += d - corr` rounding order).
- The parity script runs three cases: two synthetic scenarios (default options, and damping 0.25), plus the real coast bed built from the prototype's makeShape and the rock blockers.
  - In C#, the real-bed case reads bed and inside from the sidecar's `coast-sim` texture, so it also checks the sidecar; it is skipped when no sidecar is loaded.
  - Sums that cancel to near zero are compared against Σ|h|.
- The sim starts from h = foam = 0, as the JS does. The bed channel comes from the sidecar and is recomputed for ghost cells each frame exactly as `pack()` does.
- The shader is a line-by-line port of the WGSL, all in engine space. It renders at queue 3100 with Blend Off, ZWrite Off, ZTest Less, Cull Back, and has no DepthOnly or CivShadow pass.
  - Engine-to-world matrix: a material matrix `_WEngineToWorld` taken from `Frame.EngineToWorld`. It is used for the vertex displacement, the shadow lookups, the view-space normal and the reprojection inside the RIM_TIR march.
  - Screen-space y: the up/down sign of the refraction offset is taken by projecting the camera's up vector at the fragment, rather than the fixed y flip Standard.shader uses.
  - Pointer: the ray is converted back to Unity world and then into the biome root's engine space.
  - Press, drag and release return values match coast.js.
- CoastBiome:
  - Passes the viewer params absorption, refraction, caustics and swell to the shader.
  - `pier = 0` hides items 10 and 11.
  - `seed` needs a re-extraction.
  - Without a sidecar it falls back to a bed rebuilt from terrain item "1" (no rock blockers) and logs a warning.

**Unsure APIs** (not checked, since no URP package cache exists on this machine)
- `ComputeWorldSpacePosition(uv, depth, UNITY_MATRIX_I_VP)` and `ComputeNormalizedDeviceCoordinates(posWS, UNITY_MATRIX_VP)`: I assume they agree with the uv from `GetNormalizedScreenSpaceUV(float4)`.
- `UNITY_MATRIX_I_V`, `TEXTURE2D_FLOAT`, and `LOAD_TEXTURE2D_LOD` in the vertex stage on GLES3.
- Initialiser-list local arrays in HLSL (`float2 dirs[3] = {...}`).
- `Texture2D(w, h, TextureFormat.RGBAFloat, false, true)` together with `SetPixelData(float[], 0)` and `Apply(false, false)`.
- glTFast:
  - that the custom:water mesh keeps COLOR_0 as vertex colours;
  - that it reverses winding. I assumed so and reverse it myself in CoastWaterMesh.
- The editor `InitializeOnLoadMethod` + `delayCall` path for creating the material in batch mode. The pre-build hook covers the build either way.

**Needs from others**
- The URP asset must have Opaque Texture and Depth Texture enabled (spec 1.7).
- The extractor must ship `coast.data.bin` in StreamingAssets, or the coast falls back to the approximate bed.
- A coast adapter that keys the pier, instead of relying on item indices 10 and 11, would be more robust.
