# Biome tune ("고급" options) — contract (2026-12-03)

User decisions:
- Location: inside the image picker's 3D tab, in a "고급" section that starts collapsed.
- Saved per picked image: the same biome can look different in two places.
- Contents: water colour, light colour, sky (background) colour, plus every numeric param from the prototype except seed, sound and drop.
- Scope: the 13 ported biomes first. The rest get it when they are ported.

## Manifest (app side, read-only)
`app/src/main/assets/biome-tune.json`, generated from `civilight-unity/Assets/Resources/Biomes/<id>/scene.json`:
```
{ "version": 1, "biomes": { "<id>": { "label", "water": bool, "light": true, "sky": true,
    "params": [ { "key", "label", "isBool", "min", "max", "step", "defaultValue" } ] } } }
```
- If a biome is missing from the manifest, the UI shows no "고급" section for it.
- If `water` is false, the UI shows no water colour control.

## Tune value
```
{ "params": { "<key>": number, ... },      // only keys the user changed; booleans are 0/1
  "water": "#RRGGBB" | null,                // sRGB; null = the scene's own colour
  "light": "#RRGGBB" | null,
  "sky":   "#RRGGBB" | null }
```
- An empty tune (all null, no params) means the prototype look, exactly as it is today.
- The app stores the tune next to the picked image's biome id, with the image reference. The stored format must survive the `.civilight` export.

## Bridge (Kotlin → Unity, via `UnityRuntimeHost` / `CivilightDirector.DispatchCommand`)
- `setHero` and each grid slot DTO get an optional `tune` field, which is the tune value above.
- New command `{"type":"setTune","target":"hero"|"<slotId>","tune":{...}}`. It applies live while the user drags a slider, without reloading the scene.
- Snapshots: the snapshot cache key must include a short hash of the tune (`<biomeId>-<hash>.png`; no hash when the tune is empty), so a tuned image never shows the untuned thumbnail.

## Unity semantics
- `params`: they go into `BiomeContext.Params`. The biome reads them every Tick (as cave's `ReadParams()` does). Biomes without per-frame reading need it added.
- `water`: the water body tint. It replaces the absorption/body colour that each water shader uses. Today's prototype colour is the default.
- `light`: it tints the sun colour (`_CivSunColor` rgb, keeping intensity) and the biome's local lights, multiplied as a colour filter (white = unchanged).
- `sky`: it replaces the prototype sky colour, both behind the card and in the env/ambient sky top.
- Applying a tune and then clearing it must restore the exact prototype look.
