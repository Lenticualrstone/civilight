# Civilight 0.8.2 (Antigravity) Release Notes

- **Version**: `0.8.2(Antigravity)` (`versionCode = 26`)
- **Tag**: `v0.8.2` (Pre-release; `v0.8.0` and `v0.8.1` preserved untouched)
- **APK**: `Civilight-0.8.2-Antigravity.apk` (`498 MiB`, v2 signed)
- **SHA-256**: `11ae06ae562bcdcf55ecdec0a4ddd55630b2ed250d33728c6c7c55212f715849`

---

## 1. Critical Usability Fixes (Keyboard / IME & Script Scroll)

### App-Wide Input Field Visibility (`CaretInView` + `TextFields`)
- Enabled `rememberCaretFollow` for **both single-line and multi-line** `CivilightTextField`s and added it to `SearchField` (`core/designsystem/.../component/TextFields.kt`). Previously single-line fields disabled caret tracking (`!singleLine`), causing inputs like `새 프로젝트 · 2/4 (직접 정하기)` to remain hidden beneath the soft keyboard and floating `BottomGlassBar`.
- Upgraded `CaretFrame.topBar` and `CaretFrame.bottomBar` to Compose `mutableIntStateOf` and added a reactive obstruction observer (`CaretInView.shouldBringOnObstruction`) so focused fields automatically scroll cleanly above rising keyboards and bottom bars (including empty first-frame fields where `layout == null`, and overshoot-safe `pendingBring` tracking during IME animations).

### Script Screen (`ScriptScreen`, `ScriptInputBar`, `ScriptPanel`, `ModsTabView`, `PlotTimelineStrip`)
- Fixed the **`BottomAnchor` race condition** in `ScriptScreen` and `BranchManuscriptArea`: now tracks `listState.layoutInfo.viewportEndOffset - listState.layoutInfo.afterContentPadding` so `scrollBy(d)` runs only after `LazyColumn` lays out its updated keyboard/bar bottom padding (preventing `0f` scroll clamping at the bottom of the manuscript).
- Isolated `ScriptInputBar`'s compact 5-line `InputField` with `clipToContainerOnly = true, followObstruction = false, margin = 6.dp` so its internal scroll no longer fights window keyboard bounds.
- Added automatic composer focus on user-initiated `고치기` (`DraftMark.Edit`) / `이 뒤에` (`DraftMark.After`) transitions and ensured the marked block stays visible above the input bar after the keyboard settles.
- Added `WindowInsets.ime.union(WindowInsets.navigationBars)` bottom padding to `ScriptSidePanel` and wired `rememberCaretFollow` on `MemoCard` (`씬 메모`) so `속성`, `참고 (국어 · 유의어 사전)`, and `모듈` inputs remain visible above the keyboard on unfolded screens.

---

## 2. Unified Real-Time Frosted Blur System

- Removed scattered ad-hoc `fill = colors.glass.copy(...)` and opaque `colors.raise.copy(0.96f)` overrides across `ScriptInputBar`, `ScriptScreen`, `ComposerPopups`, `InlineRehearsal`, and `HomeScreen`.
- Every blurred chrome surface (top/bottom bars, script dock, popovers, sheets, and the new floating settings search pill) now renders through the single unified real-time GPU frosted blur pipeline (`GlassBackground` + `GlassSource` + `glassStyle`), preserving Civilight's existing light/dark theme palette and accent colors without modification.
- Hardened `GlassMaterial.kt` so `GlassMode.OPAQUE` always resolves to `style.fill` even when callers supply an optional translucent fill.

---

## 3. Restrained Critically-Damped Motion (`damping = 1.0`)

- Updated panel, mini-rail, sheet, hinge-tension, and crisp springs in `CivilightMotion.kt`, `Motion.kt`, and `ImmersiveDetail.kt` to `Spring.DampingRatioNoBouncy (1.0f)` so transitions settle smoothly with zero overshoot bounce while remaining velocity-aware and interruptible.
- Refined button press scale (`CivilightMotion.pressScale`) from `0.94f` to a calmer `0.975f`.

---

## 4. Settings Screen Redesign (One UI / Miuix Tone)

- Rebuilt `SettingsScreen.kt`, `SettingsParts.kt`, `LabsSettingsSection.kt`, and `SwitchRow` (`Controls.kt`) using **26 dp rounded grouped cards (`SettingsGroupCard`)**, subtle `1 dp × 18 dp` vertical switch hairlines, and 32 dp circular icon badges strictly harmonized with Civilight's native palette (`bg`, `raise`, `tint`, `sel`, `hl`, `acc`).
- **Unfolded (Inner)**: 2-pane master-detail layout (`300 dp` category rail + `ContentSwap` detail pane).
- **Folded (Cover)**: 1-column grouped category hub ↔ grouped category detail.
- **Floating Frosted Search Pill (`SettingsFrostedSearchPill`)**: Anchored in `GlassScaffold`'s `overlay` slot with unified real-time frosted blur (`GlassSurface.POPOVER`) and `KeyboardLift`, filtering all 6 settings categories instantaneously.

---

## 5. Verification

- Full 12-module unit test suite (`./gradlew test testDebugUnitTest --max-workers=4`): **PASS** (including new `CaretInViewTest` obstruction tests, `CopyLint`, `MotionLint`, `IconButtonLint`).
- Signed Release APK (`./gradlew :app:assembleRelease --max-workers=4`): **PASS**, `apksigner verify` v2 valid.
- Android API 37 Emulator (`Medium_Phone_API_37.0`) cold launch test: **PASS** (`Status: ok`, `PID 3438`, `topResumedActivity = MainActivity`, 0 `AndroidRuntime:E` crashes).
