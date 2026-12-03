# Handoff — Unity parity port (2026-12-03)

Packaging, the APK build and releases are **Antigravity's job** (the user decided this on 2026-12-03). Claude writes the biome code and checks that it compiles in CI. Claude does not build APKs or make releases.

## Where things are
- Last release: **v0.10.1-claude** (pre-release, versionCode 34). It contains only the foundation fixes on `dev/0.10.0-unity` @ 0f5ec87.
- Port branch: **`dev/0.10.1-port`** (worktree `wt/010-port`). It is also pushed to `origin/dev/0.10.0-unity`, because the CI workflow on `main` always builds that ref, plus `dev/3d` for the prototype.
- CI command: `gh workflow run "Unity URP Library Export (AAR)" -R Lenticualrstone/civilight --ref main`. A run takes about 11–15 min.
  - A green run does NOT mean the shaders are fine. Unity logs shader errors and keeps going, so grep the full log (`gh run view <id> --log`) for `Shader error` and `error CS`.

## How to package (Antigravity)
1. Download the `unityLibrary` AAR artifact from the latest green run of the workflow above.
2. Copy it into `core/unity/libs/`, replacing the old one.
3. Run `tools/gw :app:assembleRelease` with the usual release key. Suggested versionCode: 35, versionName 0.10.2.
4. Make the pre-release. The user tests on their own device.

## Biomes ported (13 of 32)
coast, island, glacier, basalt, mountains, river, resort, gold, black, snowfield, aquarium, coral, cave.

What "done" means: the static frame, the motion and the press reactions match the web prototype, with no stand-ins. None of them has been checked on a device yet.

Every other biome still runs through the generic v2 loader: its static glb scene with Civilight/Standard, but none of its own shaders, motion or press reactions.

## Cave wall cutaway (Unity only)
- Added in this round; it is not in the web prototype. When the camera orbits behind the −x or −z wall, the wall rock and wall crystals on the camera's side dissolve.
- The floor, a low lip, the far walls and the shadows stay.
- Taps pass through the cut rock.
- Code: `Shaders/Civilight/Core/Cutaway.hlsl`, `CaveBiome.OnBeginCameraCut`.

## Advanced options (고급, biome tune)
- Contract: `docs/spec/biome-tune.md`. Manifest: `app/src/main/assets/biome-tune.json`, which lists the 13 ported biomes.
- UI: the image picker's 3D tab has a 고급 section, collapsed by default (`feature/canvas/.../image/pick/BiomeTuneSection.kt`). Its controls:
  - water / light / sky colour, each with a 밝기 slider
  - the prototype's numeric params
  - 기본값, which resets everything
- Storage: the tune is saved per image as `ImageUse.tune` in `assets/index.json`. It survives `.civilight` export and import.
- Unity: `Scripts/Civilight/Core/BiomeTune.cs` (`ICivTunable`). `setTune` applies a tune live, and a setHero or grid slot sent without `tune` clears it.
- Limits:
  - Live preview works only for the project cover's shelf card. For places, terms, factions and pages, the tune is saved but not shown live.
  - While a slider moves, the sky colour reaches the card background only after 고르기.
  - The project settings biome picker has no 고급.
  - Params baked into the glb were left out of the manifest: mountains relief, snowLine, trees and stones; black relief; coral density; basalt glass; gold wind.
- Unverified on a device: the coral hue shift, glacier `iceDepth` changes while live, and the 고급 layout on the cover screen (10:16).

## Remaining (19)
Spec for these: `docs/spec/unity-parity.md` §3.3.
- deep, cavelake, cforest (crystal), uwcave
- ruins ×3
- forest, rainforest
- lab, cyber, mine, lava, mesa, trav, station
- alien ×3

## Known issues / notes
- **Foliage shader does not ship yet.** It has no material in `Resources/CivilightMaterials`, so it gets stripped from the player. The forest-type biomes need an Editor setup script like `AquariumShaderSetup` before they will work.
- **Cave shape:**
  - What was ported: the cave is the 2,191-line `crystal-cave.js` from `dev/3d` (Dec 2). In it, the −x and −z sides are thick walls and only +x and +z are open. CI extracts this same file.
  - The mismatch: the main checkout has an older 857-line version (Dec 1). That one is a cube open on all sides, with a floor slab and a ceiling slab.
  - The user has not confirmed which shape is wanted.
- **Cave follow-ups (shared components):**
  - `CrystalSet` needs a `_CrP` / chime-strength setter. Today the live `chime` value does not reach the crystals or the flash.
  - The extractor needs an adapter hook that drops captured draws. Today the unused rock is left in the glb (about 14 MB).
- **Cave risk:** the screen-space reflection uv direction in `CavePool` is unverified. If the pool's reflection looks upside down on the device, look at `CivWaterScreenUV` first.
- **Coral:** the uv.y encoding note in `tools/scene-extractor/SCHEMA.md` is stale. The coral adapter is the source of truth.
- **Glacier and basalt:** transmissive items now sort back to front, breaking ties by scene order (b2b528e). This fixes flicker between overlapping ice and glass.
- **Sidecars:** CI regenerates the scene and sidecar data from the adapters (`tools/scene-extractor/adapters/<id>.mjs`). Don't hand-edit `Resources/Biomes/<id>/`.
- **Lessons learned:**
  - Never `UsePass` or `Fallback` to URP stock shaders. Doing so pulls in 9.4M Lit variants.
  - Don't redeclare URP global samplers (`sampler_LinearClamp` and the like).
  - Watch for the namespace trap `Civilight.Unity.Civilight.*`.
  - Shaders that only runtime code uses must get a material from an Editor setup script, or they are stripped from the build.
- **Agents:** agents share one worktree. Each commits only its own paths and never runs `git add -A`.
