# Civilight 0.9.0 (Antigravity) Release Notes

- **Version**: `0.9.0(Antigravity)` (`versionCode = 28`)
- **Tag**: `v0.9.0` (Pre-release; `v0.8.0`–`v0.8.3` preserved untouched)
- **APK**: `Civilight-0.9.0-Antigravity.apk` (`138.14 MiB`, `arm64-v8a` 64-bit only, v2 signed)
- **SHA-256**: `4e5acffbf979a949ee46bdde5b94067a04e82a1c4dc362f57aaf3677af589cc7`

---

## 1. 64-bit APK Slimming (~360 MiB / 72% Reduction) & Native On-Device STT

- Dropped unused 32-bit `armeabi-v7a` binaries (`abiFilters += listOf("arm64-v8a")`) and excluded previously bundled `sherpa-asr` (270 MiB) and `sherpa-tts` (68 MiB) assets from APK packaging, shrinking the release APK from **`498 MiB` → `138.14 MiB`**.
- Switched Life Recorder real-time dictation to native Android on-device `SpeechRecognizer` (`AndroidSpeechEngine`, API 31+ `createOnDeviceSpeechRecognizer` with platform fallback) and API 33+ `EXTRA_AUDIO_SOURCE` file transcription (`AndroidStudioVoiceBridge`).

---

## 2. Unified On-Demand `AI · 음성 모델 관리` (`TtsModelManagerScreen`)

- Added `설정 › AI · 음성 모델 관리` (`SettingsTtsModels`) with per-model pros/cons, download progress, cancellation, speaker preview, active model selection, and 1-tap deletion.
- **Offline Neural Korean TTS Packs** (downloaded on demand via Sherpa-ONNX):
  - **기기 기본 TTS** (0 MB, built-in Android TTS)
  - **Supertonic 3 다화자** (`int8`, ~122 MB, 10 speakers 남5/여5, 44.1 kHz, 31 languages)
  - **Supertonic 2 경량 다화자** (`int8`, ~80 MB, 10 speakers, 5 languages)
  - **Mimic3 KSS 낭독체** (`low`, ~63 MB, 1 speaker)
  - Added multi-speaker ID assignment in `InlineRehearsal` so characters automatically speak with distinct Supertonic voices.
- **Uncensored On-Device Analytical AI Packs** (ONNX Runtime sharing `sherpa-onnx`'s single `libonnxruntime.so`):
  - **원고 의미 · 텐션 분석** (`Xenova/multilingual-e5-small` INT8 ONNX + streaming `JsonReader` Unigram tokenizer, ~129 MB): wired into the 3-tab `ScriptDigestCard` (**문체 · 요약** 0-MB local + Gemini Nano | **텐션 곡선** | **의미 검색**).
  - **일러스트 외형 · 체형 분석** (`SmilingWolf/wd-vit-tagger-v3`, ~361 MB): wired into `ProfileScreen` (`IllustrationAnalysisSheet`) with strict **`측정 불가 (사유)`** exclusion for cropped, occluded, male, or low-confidence body dimensions (`IllustrationBodyEstimator`).

---

## 3. Custom Attribute Builder Popup for New Projects (`인물 · 국가 · 세력 · 사건`)

- Added a dedicated 3-tab modal sheet (`CustomFieldsEditorSheet`) in Step 4 of the New Project wizard (`인물` · `국가 · 세력` · `사건`):
  - Drag-and-drop reordering (`IconId.Grip`), 1-tap `↑`/`↓` reorder, add/edit/delete attributes, 8 `FieldType`s (with unit, choice options, date precision, link targets), and display flags (`상단 요약`, `목록 표시`, `필터`, `비밀 탭`).
  - Category starter presets per tab (`기본`, `게임 프로필`, `서브컬처 프로필` / `통합`, `국가`, `일반 세력`, `기업`, `무장단체` / `통합`, `사건 공통`, `전쟁 · 전투`, `정치 · 조약`, `재해 · 사고`).
  - `다른 프로젝트에서` now copies Character, Nation/Faction, and Event field definitions together and seeds the custom editor cleanly.

---

## 4. Nation/Faction & Event Custom Attributes with Per-Page Visibility Toggles

- Extended the core field engine to `EntityKind.EVENT` (`TimelineEvent.fields` & `hiddenFieldKeys`) and added `Faction.hiddenFieldKeys` (omitted when empty for 100% backward compatibility with older project files).
- Added **`이 페이지 표시 속성` (`PageFieldToggleSheet`)** directly on both **`FactionCardScreen`** (`국가` / `세력`) and **`EventDetailScreen`** (`사건`):
  - Toggle any attribute from the project's shared custom attribute pool ON/OFF per individual page — hiding an attribute never deletes its saved value.
  - 1-tap **카테고리 빠른 토글** (`국가` · `일반 세력` · `기업` · `무장단체` / `사건 공통` · `전쟁 · 전투` · `정치 · 조약` · `재해 · 사고` · `전체 켜기` · `전체 끄기`) auto-populates missing category definitions into the shared pool while preserving user-added custom fields and already-filled values on the current page.
- Updated `프로젝트 설정 › 인물 항목` and templates to include the `사건` tab (`인물 · 장소 · 용어 · 세력 · 사건`).

---

## 5. Pre-Release Stability & Crash Audit Hardening

- Added missing `ai.onnxruntime.**` and `org.apache.commons.compress.**` R8 Full Mode keep/dontwarn rules in `app/proguard-rules.pro` and verified 0 missing dynamic symbols between `libonnxruntime4j_jni.so`, `libsherpa-onnx-c-api.so`, and the shared `arm64-v8a/libonnxruntime.so`.
- Replaced full-resolution illustration bitmap decoding with 2-pass `inSampleSize` bounded decoding (`decodeBoundedBitmap`) to prevent OOM on 4K/8K character portraits.
- Replaced DOM parsing of the 17 MB `tokenizer.json` with streaming `android.util.JsonReader` parsing to eliminate transient heap spikes.
- Closed native `OrtSession.SessionOptions` handles via `.use {}` and guarded `MediaExtractor` / `MediaCodec` release in `try/finally`.

---

## 6. Verification

- Full 12-module unit test suite (`./gradlew test testDebugUnitTest --max-workers=4`): **PASS** (including `AnalysisEstimatorTest`, `CustomFieldsNewProjectTest`, `PageFieldToggleTest`, `CopyLint`, `MotionLint`, `IconButtonLint`).
- Signed Release APK (`./gradlew :app:assembleRelease --max-workers=4`): **PASS**, `apksigner verify` valid (APK Signature Scheme v2, 1 signer), `arm64-v8a` only, zero bundled `sherpa-asr`/`sherpa-tts` assets, `versionCode = 28`, `versionName = "0.9.0(Antigravity)"`.
