# Handoff — Unity parity port (2026-12-03)

## Where things are
- Released: **v0.10.1-claude** (pre-release, versionCode 34) = foundation fixes on `dev/0.10.0-unity` @ 0f5ec87. Not yet confirmed on device by the user.
- Port branch: **`dev/0.10.1-port`** (worktree `wt/010-port`). Also pushed to `origin/dev/0.10.0-unity`, because the CI workflow on `main` always builds that ref (plus `dev/3d` for the prototype).
- CI: `gh workflow run "Unity URP Library Export (AAR)" -R Lenticualrstone/civilight --ref main`, about 11–15 min. A green run does NOT mean the shaders are fine: Unity logs shader errors and keeps going, so grep the full log (`gh run view <id> --log`) for `Shader error` / `error CS`.

## Done on dev/0.10.1-port
- Batch 0:
  - E1–E3 extractor v2: `tools/scene-extractor/SCHEMA.md`, check.mjs, survey.mjs.
  - R1 Civilight/Standard + core includes + v2 loader + biome registry.
  - R2 custom shadow / haze / bloom + neutral tonemap.
  - R3 orbit camera + raw pointer bridge.
  - Director wiring: URP camera post off, no Unity light shadows or fog.
- First CI compile of Batch 0 (run 47046789629): green. The only shader error (`sampler_LinearClamp` redefinition in Post) is fixed in 87edc15.
- Batch 1 shared components C1–C6 (coast water + CoastSim + **coast biome**, particles + sand wind, foliage, boids, crystal, pick). API reports: `docs/spec/shared-components.md`.
- CI run 47050658107 (Batch 0 + 1) was started at handoff time; check its full log for shader/C# errors first.

## Remaining (spec: docs/spec/unity-parity.md §3.3)
- Batch 2: island, glacier, basalt (all on CoastWater), mountains, river, resort, gold, then black and snowfield (on SandWind).
- Batch 3: aquarium, deep, coral, cavelake, cforest (crystal), cave (opus), uwcave (opus).
- Batch 4:
  - ruins ×3 (one agent)
  - forest, rainforest
  - lab, cyber, mine, lava, mesa, trav, station
  - alien ×3 (one agent)
- Then: merge, CI, build APK (`cp` the AAR to `core/unity/libs/`, `tools/gw :app:assembleRelease`), pre-release 0.10.2(Claude). The user tests on the device.

## Notes
- Per-biome done = static frame, motion and press reactions match the web. No stand-ins.
- Agents share one worktree. Each commits only its own paths, never `git add -A`.
- Known lessons:
  - no UsePass / Fallback to URP stock shaders (pulls in 9.4M Lit variants)
  - don't redeclare URP global samplers (`sampler_LinearClamp` etc.)
  - the namespace trap `Civilight.Unity.Civilight.*`
- Usage: the weekly limit was at 82% on 2026-12-03 (resets 2026-12-07 05:00 UTC). Batch 1 alone cost about 1.5M subagent tokens.
