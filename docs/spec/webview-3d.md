# 3D in a WebView (0.11.0)

Decided 2026-12-03. Unity integration up to 0.10.3 never drew reliably on the device, so the user chose to run
the web prototype itself inside the app. The prototype had already run without problems on the Fold. This replaces
the Unity port (`unity-parity.md`).

## What runs

- `core/unity/src/main/assets/scene3d/`
  - `engine.js`: the prototype engine (WebGPU), copied from `dev/3d:design/3d-prototype/engine.js`. It has one
    addition, `screenSky` (see below).
  - `scenes/*.js`: the prototype scenes, copied unchanged.
  - `host.html` + `host.js`: the app's page.
- `Scene3dWebView` serves these files from the APK's assets under `https://appassets.androidplatform.net/`. It
  serves only `scene3d/` and `biome-tune.json`, nothing else. The https origin is needed because WebGPU requires a
  secure context, which `file://` is not.
- One WebView for the whole app. It sits under the Compose UI in `UnityViewportOverlay` and never takes touches.
- The names (`UnityRuntimeHost`, `UnityGridBlockSlot`, …) are kept so the library and the picker did not have to
  change. Renaming them is a separate clean-up.

## Bridge

The same JSON commands the Unity player took (`UnityBridgeProtocol.kt`) go to `window.civ.dispatch(json)`, through
`evaluateJavascript` on the main thread. Events come back through `CivBridge.post(event, json)`.

| Command | In the page |
|---|---|
| `setGridSlots` | One engine viewport per card. The rect comes from the slot's viewport fractions. Scenes are built one at a time; the wide flat floor is hidden so the block stands on the shared sky. Only the most visible card animates; the others redraw when something changes, as on the design board. |
| `setBackground` / `clearBackground` | `engine.screenSky`: one vertical gradient over the whole canvas (top 0 → horizon 0.45–0.58 → ground 1, like `biomeSkyBrush`). A full-screen backdrop viewport and every card draw it, so the cards have no box of their own. |
| `setTune` | `sky` → env skyTop, and `light` → sun and local light colours (multiplied). Both apply live. `params` and `water` (the scene palette's `water`) rebuild the scene 450 ms after the slider stops. |
| `setHero` / `clearHero` / `pointer` | A full-screen interactive viewport. Forwarded pointers are replayed as DOM pointer events, so the scene's press handling and the orbit camera behave as in `viewer.html`. No screen uses the hero today. |
| `deviceTilt`, `setPaused` | Not needed. The engine reads the WebView's own device orientation, and pausing is `WebView.onPause`. |
| `requestSnapshot` | Ignored. No screen asks for one today. |

Events:

- `OnReady`: the page can draw. It triggers the state replay.
- `OnHeroLoaded`.
- `OnError {message, fatal}`. `fatal` means no WebGPU, a lost GPU, or a dead renderer process. When it arrives, the
  WebView is destroyed and the 2D stand-in cards come back for the rest of the session. A renderer crash never takes
  the app down (`onRenderProcessGone` returns true).

## Engine change (`screenSky`)

- `Frame` gets `screenSky`, `ssTop`, `ssHorizon` and `ssGround` after `lights`.
- `fs_sky` draws the canvas-space gradient when the viewport has `screenSky: true` and `engine.screenSky` is set.
- Otherwise the scene's own backdrop is drawn, exactly as in the prototype.

## Not in this round

- Unity files stay in the repo (`civilight-unity/`, `tools/ci/unity-export-aar.yml`), but the app no longer links
  the AAR. Delete them once the WebView path is confirmed on the device.
- Thumbnails (`requestSnapshot`).
- Measured fps on the Fold.
