# engine.js API (from the engine build report, 2026-12-01)

The shared engine and its test page are built and checked in the browser at 704x933, 933x704 and 475x751. Every run had zero WGSL, validation and console errors.

Files:
- /Users/stelladust/Project Civiligt/design/3d-prototype/engine.js (ES module, about 1400 lines, WebGPU + WGSL, no dependencies)
- /Users/stelladust/Project Civiligt/design/3d-prototype/engine-test.html
  - `?mode=one` (default): one large orbit view of a rounded jelly plinth with soft layered bands. On it: a snow heightfield, a striped lathe lighthouse with a glowing lamp room, a lofted arch, displaced-icosphere rocks and an extruded glass crystal.
  - `?mode=grid`: six tilt cards on one canvas (받침 / 회전체 / 로프트 / 압출 / 지형 / 유리). Two columns by three rows in portrait, three by two in landscape.
  - `?hook=1`: a water ring drawn through the custom transparent-pass hook, as a smoke test.
  - `?nogpu=1`: shows the "WebGPU 꺼짐" card.

The token path given in the task does not exist. The real files are /Users/stelladust/Project Civiligt/design/design-system/project/tokens.json and design-system.json.

What was checked:
- **Orbit and zoom:** a drag moves the camera; mouse wheel and a two-pointer pinch both change `camera.distance`.
- **Render on change:** after `engine.focus(vp)`, only that viewport's render counter climbs (about 60 per second); the others add 0.
- **Tilt:** a hovered card tilts with the spring and stops re-rendering once it settles. `pointerleave` and a touch `pointercancel` both return it to rest. A synthetic `deviceorientation` event tilts the focused card.
- **Jelly:** it looks clearly different from the same plinth with `transmission: 0`.
- **Glass:** the ball refracts the striped object behind it.
- **Metal:** the gold star reads as gold.
- **Other paths:** `toneMapping: 'aces'`, `onOpaque` and `doubleSided` transmissive each ran once from the console without errors, but were not compared visually.

Limits:
- Metal is gold mainly at its edges; flat faces turned toward the camera stay fairly dark, because the analytic environment is mostly dark navy.
- The jelly's top face reads frosted rather than glass-clear.

══════ API (import * as E from './engine.js') ══════

**createEngine(canvas, opts) → Promise<Engine | null>**
- Returns null when WebGPU, the adapter or shaders are unavailable, after hiding the canvas and adding a "WebGPU 꺼짐" card with one line ("3D 미리보기 불가 · {reason}") to `opts.fallbackParent` (or the canvas's parent).
- opts defaults: `dprMax: 2`, `shadowSize: 2048`, `sampleCount: 4`, `toneMapping: 'neutral' | 'aces'`, `background: '#0B0C0E'` (the page colour outside cards), `bloom: {strength: 0.06, threshold: 1.2, knee: 0.7}`, `deviceTilt: true`, `fallbackParent`, `forceFallback`.
- Canvas setup: make it `position: fixed; inset: 0; pointer-events: none`. Put DOM elements on top and give each one to a viewport; the engine follows their rectangles every frame.
- Errors go to `console.error` and to `window.__gpuErrors` (also exported as `gpuErrors`).

**Engine**
- `createScene()` → Scene.
- `addViewport({element | rect, scene, camera, radius = 16, exposure = 1, bloom = 1, live = false, interactive = true, onTap})` → Viewport.
  - `rect` is `{x, y, w, h}` in CSS px relative to the canvas, or a function returning one.
  - Corners are rounded by `radius` (CSS px) in the composite. Maximum 32 viewports.
  - With an element, `camera.attach(element)` is called for you.
- `focus(vp | null)`: makes that viewport live (renders every frame) and all others render only on change.
- `removeViewport(vp)`, `invalidateAll()`, `material(obj)` (fills in defaults), `upload(mesh)` → `{vb, ib (uint32), count, bounds}` (cached per mesh), `destroy()`.
- Properties: `time` (seconds), `device`, `formats` = `{color: 'rgba16float', depth: 'depth32float', sampleCount: 4, shadow: 'depth32float'}`, `layouts` = `{frame, shadowFrame, object, trans, empty}`, `emptyBindGroup`, `pipelines`, `viewports[]`.

**Viewport**
- `invalidate()`, `setLive(bool)`, `remove()`.
- Fields: `renders` (counter), `px` (device-pixel rect), `camera`, `scene`, `visible`.
- A viewport renders when it is live, marked dirty, its camera is moving, or its rectangle changed.
- Any rectangle change re-renders every visible viewport, which is costly per frame while a grid scrolls under a fixed canvas.

**Scene**
- `add(mesh, material, {position, rotation: [x, y, z] euler in radians, scale: number | [3], matrix})` → Item.
- `remove(item)`.
- `setEnvironment({skyTop, skyHorizon, ground, sunDir, sunColor, sunIntensity = 3.2, ambient, envIntensity, softbox = 1.1, softboxDir, fog = 0, fogColor})`.
  - `ambient`: a number scales the environment; a colour is added on top.
  - Defaults: skyTop `#0A2038`, skyHorizon `#3B5671`, ground `#071322`, sunDir `[0.55, 0.85, 0.45]`, sunColor `#FFF4E6`.
  - `fogColor` falls back to skyHorizon. When fog is on, the background blends into the fog colour at the horizon, so there is no seam.
- `update = (t, dt) => {}`: runs once per frame, and only when this scene is actually rendering. Inside it you may change items directly.
- Outside `update`, call `item.set({...})` or `scene.changed()` after changing anything.
- `shadow = {enabled: true, softness: 2.2 (texels), bias: 0.0006, transmissiveStrength: 0.35}`.
- `onOpaque(ctx)` runs inside the opaque pass after the engine's items. `onTransparent(ctx)` runs inside the transparent pass.

**Item**
- `{mesh, material, position, rotation, scale, matrix, visible}`, plus `set(obj)` and `world()`.

**Material** (plain object; omitted keys use `MATERIAL_DEFAULTS`)
- Colours: a `'#hex'` string is sRGB and is converted to linear; an array `[r, g, b]` is taken as linear.
- `color '#CCCCCC'`, `roughness 0.5`, `metal 0`, `clearcoat 0`, `clearcoatRoughness 0.06`, `specular 1`, `emissive [0, 0, 0]`, `emissiveStrength 1`.
- `transmission 0`: any value above 0 sends the item to the transmissive pass.
- `ior 1.45`.
- `thickness 1`: maximum absorption path, in world units.
- `refraction 1`: strength of the screen-space offset.
- `attenuationColor [1, 1, 1]`, `attenuationDistance 1`: Beer-Lambert absorption, multiplied by the base or band colour.
- `scatter 0.5`: inner glow in the body colour.
- `dispersion 0`: about 0.01 to 0.03 for glass.
- `bands null | [{color, at: 0..1}]` (up to 4, bottom to top along object-space Y), `bandSoftness 0.05`, `bandRange null` (falls back to the mesh's Y bounds).
- `innerFaces false`:
  - Turn it on for banded jelly volumes. Back faces are then drawn in the opaque pass as an interior wall, so the front surface refracts the layers and gets true thickness.
  - Leave it off for clear glass; it hides whatever is behind the volume.
  - Lift a volume about 0.01 off a floor, or the bottom face z-fights.
- `vertexColors true` (multiplies the mesh colours), `castShadow true`, `receiveShadow true`, `doubleSided false`.
- Give floors `castShadow: false`, otherwise the shadow-map fit grows huge and shadows blur.

**OrbitCamera({target = [0, 0.6, 0], yaw = 0.7, pitch = 0.42, distance = 7, fov = 32 (degrees, vertical), near = 0.05, far = 200, mode: 'orbit' | 'tilt' | 'static', tiltDeg = 5, minDistance = 1.5, maxDistance = 40, minPitch = -0.05, maxPitch = 1.45, deviceTilt = true})**
- Orbit: drag to rotate (with inertia), wheel or pinch to zoom; sets `touch-action: none`.
- Tilt: pointer position (hover or touch drag) tilts the camera by ±`tiltDeg` with a damped spring and springs back on leave or cancel; sets `touch-action: pan-y` so a library grid still scrolls. The live tilt card also follows `deviceorientation`, re-centring slowly; nothing happens when that is absent.
- In portrait viewports the vertical fov is widened so the horizontal fov stays `fov`.
- `set({..., immediate})`, `attach(el, {onTap})` → detach function, `update(dt)` → moving, `matrices(aspect)` → `{eye, view, proj, viewProj, invViewProj, near, far}`.
- All controls are at least 44 px.

**Geometry** (all return `Mesh = {positions, normals, uvs, colors, indices: Uint32Array, bounds}`; winding is fixed automatically; `color` option is a colour or `fn(pos, normal)`)
- `roundedBox({width, height, depth, radius = 0.1, segments = 10 (per 90° edge), inner = 4})`, centred at the origin.
- `lathe(profile [[r, y], ...] bottom to top, {segments = 64})`. Repeat a point to get a hard edge.
- `loft(points, {radius: number | fn(u 0..1), radialSegments = 20, segments = 96, closed, caps = true})`: Catmull-Rom path with parallel-transport frames.
- `tube(points, radius, opts)`.
- `extrude(shape [[x, y], ...], {depth = 0.3, bevel = 0.04, bevelSegments = 4, sharpAngle = 40})`, centred on Z.
- `heightfield({width, depth, nx, nz, height(x, z), color})` in XZ, centred.
- `plane({width, depth})`.
- `icosphere({radius, detail = 3, displace(unitVec) → offset, flat})`.
- Helpers: `catmullRom`, `triangulate`, `transformMesh(mesh, mat4)`, `mergeMeshes([...])`, `paintMesh`, `computeNormals`, `computeBounds`.
- Math: `mat4` (`identity`, `multiply`, `perspective` (depth 0..1), `ortho`, `lookAt`, `invert`, `transpose`, `trs`, `transformPoint`, `rotX/Y/Z`), `vec3`, `color`, `srgbToLinear`, `hexToSrgb`.

**Noise**
- `makeNoise(seed)` → `{rand, value2, value3, simplex2, simplex3, fbm2(x, y, {octaves, lacunarity, gain}), fbm3}`, values roughly -1..1.
- `noise` is a ready instance with seed 1337.

**Pipeline**
- Per viewport: two key-light shadow passes (2048² depth32float, PCF with 12 rotated Poisson taps; map A for opaque casters, map B for transmissive casters, which shadow more lightly); the opaque pass (4x MSAA rgba16float, backdrop, opaque items, inner faces, `onOpaque`) resolves into `opaqueTex`; the transmissive pass (loads MSAA colour, depth read-only; transmissive items back to front, then `onTransparent`); a copy into a persistent canvas-sized HDR texture.
- Then a quarter-resolution bloom, and a composite with rounded-rect card masks, Khronos PBR Neutral or ACES, manual sRGB encode and dither.
- Nothing is presented on idle frames.

══════ Custom transparent hook contract (tested by the water ring in ?hook=1) ══════

`scene.onTransparent = (ctx) => {...}`, where `ctx = {engine, device, pass, viewport, scene, time, dt, camera: {eye, view, proj, viewProj, invViewProj, near, far}, width, height, bindGroups: {frame, trans, empty}, layouts, formats}`.

`ctx.pass` is already begun, with viewport and scissor set to `(0, 0, width, height)`.

Your pipeline must have:
- an explicit layout `device.createPipelineLayout({bindGroupLayouts: [engine.layouts.frame, engine.layouts.empty (or your own group 1), engine.layouts.trans]})`;
- target `{format: engine.formats.color}` (rgba16float);
- `depthStencil: {format: 'depth32float', depthWriteEnabled: false, depthCompare: 'less'}`;
- `multisample: {count: 4}`;
- `vertex.buffers: [E.VERTEX_LAYOUT]` (stride 44: pos f32x3 @0, normal f32x3 @12, uv f32x2 @24, colour f32x3 @32).

In the hook, set every group yourself (group 1 may be your own): `pass.setBindGroup(0, ctx.bindGroups.frame)`, `setBindGroup(1, ctx.bindGroups.empty)`, `setBindGroup(2, ctx.bindGroups.trans)`. Draw meshes with `const g = engine.upload(mesh)`, `setVertexBuffer(0, g.vb)`, `setIndexBuffer(g.ib, 'uint32')`, `drawIndexed(g.count)`.

WGSL to prepend, as `E.WGSL.frame + E.WGSL.trans` (add `E.WGSL.object` + `E.WGSL.objectFuncs` only if you bind the engine's object layout at group 1):
- **group 0:** `@binding(0) var<uniform> F: Frame`, `@binding(1) shadowMap: texture_depth_2d`, `@binding(2) shadowMapT`, `@binding(3) shadowSmp: sampler_comparison`, `@binding(4) linSmp: sampler`.
- **Functions:** `envColor(dir, rough, box)`, `backdrop(dir)`, `irradiance(n)`, `shadowAt(worldPos, n, fragXY)`, `shadeLit(P, N, V, Surf, shadow)`, `fogMix(c, wp)`, `D_GGX`, `V_Smith`, `F_Schlick3`, `envBRDF`.
- **Reserved names:** `PI`, `sat`, `ign`, `sunTint`, `pcf`, `Surf`.
- **group 2:** `@binding(0) opaqueTex: texture_2d<f32>` (resolved opaque HDR), `@binding(1) sceneDepth: texture_depth_multisampled_2d`.
- **Helpers:** `linDepth(d)` (view-space distance), `sampleOpaque(uvViewport0to1)` (clamped to this viewport), `opaqueDepthAt(fragXY)`.
- **Screen uv** = `fragCoord.xy * F.viewport.zw`.

The `Frame` struct, verbatim (`F.camPos.w` is time):
```
struct Frame {
  viewProj: mat4x4f, view: mat4x4f, proj: mat4x4f, invViewProj: mat4x4f, lightViewProj: mat4x4f,
  camPos: vec4f, sunDir: vec4f, sunColor: vec4f /*rgb*I, w=I*/, skyTop: vec4f, skyHorizon: vec4f, ground: vec4f,
  ambient: vec4f /*rgb add, w env*/, softbox: vec4f /*dir, I*/, fog: vec4f /*rgb, density*/,
  viewport: vec4f /*w,h,1/w,1/h*/, scratch: vec4f /*target w,h,1/w,1/h*/,
  shadow: vec4f /*normalOffset, 1/size, softness, enabled*/, misc: vec4f /*near, far, bias, transShadow*/,
};
```

Draw order:
- The hook runs after the engine's transmissive items.
- Their front faces are not in depth and not in `opaqueTex`, so custom geometry inside a jelly volume paints over the jelly.
- Inner-face walls, when enabled, are in both `opaqueTex` and `sceneDepth`.
- The hook cannot write depth.
## Glow (v2)

Added 2026-12-01. Backward compatible: every existing export and signature is unchanged, and scenes with no lights and no emissive draw as before (test-coast, test-tophat, test-coverplate and index.html checked at 704x933 and 475x751, zero errors). Demo: `test-glow.html` (a glowing blade on a metal guard, a glowing upright ring, a matte ball and block on the unseen floor; 빛 colour swatches, 안개 toggle).

**Bloom (always on, replaces the quarter-res blur)**
- HDR mip chain: level 0 = half resolution, down to about 8 px (max `bloom.levels`, default 6). 13-tap downsample with a soft-knee threshold and Karis firefly weighting on the first level, 9-tap tent upsample added back level by level.
- Per viewport: every tap is clamped to the rect of the viewport that owns the pixel, so glow never bleeds between cards.
- `createEngine(canvas, { bloom: { strength = 0.06, threshold = 1.2, knee = 0.7, levels = 6, radius = 1 } })`. A partial `bloom` object is now merged with the defaults. `strength` is the mix of the averaged chain.
- `addViewport({..., bloom = 1 (strength multiplier), bloomThreshold, bloomKnee})`: the last two override the engine values for that card.
- Only HDR values above ~1.2 bloom, so lit diffuse scenes stay as before; emissive surfaces and hot highlights glow.

**Emissive materials**
- `emissive: '#hex' | [r, g, b]` with `emissiveStrength` (same keys as before). Linear result = colour × strength. Values of roughly 6 to 20 give a hot core that blooms; under 1 is just self-lit and does not bloom.
- An emissive mesh does not light anything by itself. Pair it with a scene light at the same place (see the demo).
- Give glowing meshes `castShadow: false, receiveShadow: false`.

**Scene lights (up to 8 per scene, shadow-less)**
- `scene.addLight({type, position, end, color, intensity, radius, size, haze, hazeRadius, visible})` → Light.
  - `type`: `'point'` or `'line'`; defaults to `'line'` when `end` is given.
  - `position` [x, y, z]: the point, or end A of a line. `end`: end B.
  - `color '#FFFFFF'` (sRGB hex or linear array), `intensity 1`.
  - `radius 3`: world distance where the light fades smoothly to zero (windowed inverse-square).
  - `size 0.02`: source radius; it softens the closest falloff and widens highlights on glossy surfaces.
  - `haze 0`: volumetric glow strength (see below). `hazeRadius`: haze reach, default radius × 0.5.
  - `shadow` is always false: these lights cast no shadows.
- `light.set({...})` (marks the scene dirty), `light.remove()`, `scene.removeLight(l)`, `scene.lights[]`. Inside `scene.update`, assign fields directly (for example `l.intensity = ...`, `l.position = [...]`).
- Shading: GGX specular with a representative point and lobe widening for the source size, and Lambert diffuse. Line lights use analytic segment irradiance (a short line equals a point light). Applied in `shadeLit`, so engine opaque items, the solid part of transmissive items, and any custom WGSL that calls `shadeLit` (coverplate floor, etc.) receive them. Glass surfaces get the light's specular highlight.
- New WGSL in `E.WGSL.frame`: `struct GlowLight {pr, en, col, hz}`, Frame fields appended at the end: `lightInfo: vec4f` (count, any haze) and `lights: array<GlowLight, 8>`, plus `localLights(P, N, V, Surf) -> vec3f` and `llWindow`. Reserved names: `GlowLight`, `localLights`, `llWindow`. The Frame uniform is now 1056 bytes (264 floats); the leading layout is unchanged.

**Haze (optional, per light)**
- Screen-space, closed-form in-scattering of each hazy light along the view ray up to the opaque depth, so objects in front cut it. Drawn additively at the end of the transparent pass, after `onTransparent`; skipped entirely when no light has `haze > 0`.
- About `haze 0.5–1` with the default reach reads as a soft halo. It does not see transmissive surfaces' depth (they are not in the depth buffer).

**Example**
```js
const blade = scene.add(E.lathe(profile), { color: '#FFFFFF', emissive: '#8FD8FF', emissiveStrength: 14, castShadow: false, receiveShadow: false }, { position: [x, 0.42, z] });
const l = scene.addLight({ type: 'line', position: [x, 0.46, z], end: [x, 1.68, z], color: '#8FD8FF', intensity: 4.2, radius: 3.2, size: 0.035, haze: 1 });
```

Limits: no shadows from local lights (a glowing blade lights through the hand guard onto the floor); haze ignores the sun shadow; the light pool on the floor needs a floor albedo above near-black to read (the demo uses `#2A3038`).
More limits and notes:
- Custom shaders that do not call `shadeLit` (coast water, the tophat overlay) and `innerFaces` walls get no local light.
- `engine.pipelines.bloomPre` / `bloomBlur` are now `bloomDown` / `bloomUp`, and `pipelines.haze` is new. Nothing in the folder used the old names.
- Checks: with bloom `strength` toggled 0 vs 0.06, the coverplate moon looks the same. At `strength 3` on `engine-test.html?mode=grid`, no glow crosses card gutters and no seams appear.
