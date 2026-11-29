# Civilight 0.8.3 (Antigravity) Release Notes

- **Version**: `0.8.3(Antigravity)` (`versionCode = 27`)
- **Tag**: `v0.8.3` (Pre-release; `v0.8.0`, `v0.8.1`, and `v0.8.2` preserved untouched)
- **APK**: `Civilight-0.8.3-Antigravity.apk` (`498 MiB`, v2 signed)
- **SHA-256**: `e1ac0d63d48484f103f464f60a9e4b92772ee5b3eae7f985356d9c994c690fd4`

---

## 1. Hidden Project Back Navigation Fix

- Fixed `HomeScreen.kt` so pressing **Back** inside a hidden project opened from `설정 › 보관 · 보안 › 숨긴 항목 보기` (`SettingsHiddenProjects`) calls `navigator.pop()` first and returns cleanly to `숨긴 항목 보기` instead of forcing navigation all the way back to the Library home shelf.
- Opening a normal project from `서재` continues to return directly to `서재`.

---

## 2. Settings Main Hub Alignment Fix

- Fixed `CategoryHubRow` in `SettingsScreen.kt` where conditional `padding(horizontal = 10.dp)` applied to the divider wrapper shifted rows 1+ inward by `10 dp` relative to row 0 and selected rows.
- Separated the `1 dp` horizontal divider from the row body so every category icon badge and label aligns on a single uniform vertical axis across both Cover and Unfolded layouts.

---

## 3. Clean Separation of App Settings vs Project Settings + Expanded Frosted Workspace Drawer

- **Removed App Settings gear clutter from project headers** (`CivilightScreen.kt`, `ScriptBars.kt`, `ScriptScreen.kt`). Only the app root (`서재`) retains its header gear button.
- **Unfolded (Inner)**: Global `앱 설정` lives strictly in the **Mini Icon Rail (`PanelRail`)** bottom footer on 2-pane (`SplitPanes`) and `ScriptScreen` views.
- **Cover (Folded) & Standalone Project Screens**: Added a header side-panel button (`IconId.Panel`) that opens `ProjectWorkspaceDrawerHost` (`WorkspaceDrawer.kt`) — an **expanded Mini Icon Rail frosted side drawer** built on Civilight's unified real-time frosted blur (`GlassBackground(GlassSurface.PANEL)` + `GlassSource`) and critically damped (`damping = 1.0`) motion:
  - Upper workspace list: `작품 홈 · 원고 · 인물 · 세계 · 지도 · 연표 · 점검 · 갤러리 · 프로젝트 설정`
  - Separated bottom footer: `앱 설정` (plus `숨긴 항목 보기` & `다시 잠그기` only while a hidden session is actively unlocked).
- **Consistent Iconography**: Unified `프로젝트 설정` on `IconId.Sliders` (`WorkspaceDrawer`, `PaneSplitFrame`, `HomeScreen`, `SettingsScreen`) and reserved `IconId.Settings` strictly for global `앱 설정`.
- Cleaned up `ScriptBars.kt` `bottomStrip` to use the unified `GlassBackground(GlassSurface.DOCK)` surface without ad-hoc alpha overrides.

---

## 4. Hiding / Masking UX Simplification

- **Unified One-Auth Privacy Session (`UnlockController.kt`)**: Once the hidden-vault session (`hiddenGroupOpen`) or a project's kept-open session (`keptOpenSince`) is authenticated, `itemsOpen(projectKey)` automatically stays open across that project's hidden characters, scenes, terms, and blocks — eliminating redundant double biometric prompts inside an already-unlocked session. Relocking still locks every hidden group, item, kept-open project, and record simultaneously.
- **Non-Destructive Hidden Lock Screen + Auto Biometric Prompt (`ProjectEntryFrame.kt`)**:
  - Automatically triggers biometric authentication once when `HiddenProjectLockScreen` appears.
  - Cancelled or failed authentication keeps the group locked safely on `HiddenProjectLockScreen` (zero content composed) instead of wiping the entire navigation stack back to `Library`, allowing immediate retry without losing script/scene position, or clean exit via Back / `서재로`.
- **1-Tap Relock & Quick Vault Access (Zero Existence Leak While Locked)**:
  - Exposed instant **`다시 잠그기`** (`IconId.Lock`) in `PanelRail` footer (Unfolded), `WorkspaceDrawer` footer (Cover/standalone), `SettingsScreen` (`보관 · 보안`), and `HidingSettingsScreen` **only while `unlock.anythingOpen` is true** (completely invisible when locked).
  - Upgraded `HidingSettingsScreen.kt` to use the unified `26 dp` `SettingsGroupCard` layout and added a direct `숨기기 설정` (`IconId.Sliders`) shortcut to `HiddenProjectsScreen.kt`'s header.

---

## 5. Verification

- Full 12-module unit test suite (`./gradlew test testDebugUnitTest --max-workers=4`): **PASS** (including updated `LockRulesTest`, `CopyLint`, `MotionLint`, `IconButtonLint`).
- Signed Release APK (`./gradlew :app:assembleRelease --max-workers=4`): **PASS**, `apksigner verify` valid (`CN=Civilight, O=Civilight`), `versionCode = 27`, `versionName = "0.8.3(Antigravity)"`.
