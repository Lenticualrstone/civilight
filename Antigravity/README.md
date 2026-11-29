# Antigravity — Engineering Handoff & Architecture Guide (`0.8.0` → `0.8.1`)

이 폴더는 다른 AI 에이전트나 개발자가 이 저장소를 처음 열었을 때 **Civilight `0.8.x (Antigravity)` 라인의 설계 의도, 오프라인 대용량 에셋 재현 방법, 모듈 격리 원칙, 린트 규칙**을 한눈에 파악할 수 있도록 정리한 영구 인수인계 문서 묶음입니다.

---

## 폴더 구성

| 파일 | 내용 |
|---|---|
| `README.md` (현재 문서) | 아키텍처 원칙, 빠른 시작, 빌드/테스트 절차, 필수 가드레일(Lint) |
| `STUDIO_ASSETS_AND_BUILD.md` | 오프라인 모델·사전·폰트·SDK 상세 명세, `.gitignore` 정책, R8/ProGuard 보존 규칙 |
| `FEATURE_UX_CATALOG.md` | Civilight 기능/UX·R-18 창작 지원 심층 리서치 카탈로그 (v4 · 13장 · 118개 항목) |
| `RELEASE_NOTES_0.8.1.md` | `0.8.1(Antigravity)` 변경 요약, 충돌 감사 결과, APK 검증 기록 |
| `scripts/fetch_studio_assets.sh` | `.gitignore` 처리된 대용량 오프라인 바이너리(Sherpa-ONNX AAR · TTS · ASR · 국어사전 DB) 1-커맨드 재현 스크립트 |

---

## 1. 새 클론(Fresh Clone) 후 첫 빌드 방법

GitHub 일반 Git 저장소의 단일 파일 100 MB 제한과 저장소 히스토리 비대화를 막기 위해, **50 MB 이상의 대용량 바이너리 에셋**(`sherpa-onnx-2.0.3.aar`, `sherpa-tts/`, `sherpa-asr/`, `korean_dict.db`)은 `.gitignore` 처리되어 있습니다. (반면 34 MB 문학 서체 팩 12종은 파일당 264 KB ~ 8 MB이므로 `core/designsystem/src/main/res/font/`에 직접 커밋되어 있습니다.)

따라서 새로 클론한 뒤 `:app` 모듈을 빌드하기 전에 **반드시 아래 스크립트를 한 번 실행**하세요:

```bash
bash Antigravity/scripts/fetch_studio_assets.sh
```

그다음 전체 테스트 및 릴리즈 빌드를 실행합니다(병렬 Kotlin 데몬 메모리 경합을 피하기 위해 `--max-workers=4` 권장):

```bash
./gradlew test testDebugUnitTest --max-workers=4
./gradlew :app:assembleRelease --max-workers=4
```

> **주의**: `fetch_studio_assets.sh` 없이도 `:core:*`, `:domain:*`, `:feature:*` 단위 테스트(`testDebugUnitTest`)는 모두 순수 JVM으로 즉시 통과합니다. `:app` 컴파일/패키징 시에만 `app/libs/sherpa-onnx-2.0.3.aar`가 필요합니다.

---

## 2. 핵심 설계 원칙 (Zero-Conflict Studio Bridge Architecture)

1. **네이티브/ML SDK 완전 격리 (`StudioBridges.kt` → `FeatureDeps`)**
   - `core/ui/.../ui/feature/StudioBridges.kt`에 순수 인터페이스 3종 정의:
     - `StudioAiBridge`: ML Kit GenAI(Gemini Nano) 원고 요약/다듬기 + ML Kit Subject Segmentation 누끼
     - `StudioVoiceBridge`: Sherpa-ONNX v2.0.3 오프라인 한국어 VITS TTS + Zipformer 한국어 ASR
     - `StudioDictionaryBridge`: 365,013항목 오프라인 국어·유의어 사전 SQLite
   - `FeatureDeps`에 기본 `NoOp` 구현을 제공하므로 기존 모든 피처 테스트 Fake가 수정 없이 통과합니다.
   - 실제 안드로이드 구현체는 `:app` (`app/.../studio/AndroidStudio*Bridge.kt`)에만 두고 `ServiceLocator` → `ShellDeps`로 주입합니다.
2. **기존 `.civilight` 포맷 및 내보내기 100% 하위 호환**
   - `AppSettings` 신규 필드(`manuscriptFont` 등)는 항상 안전한 기본값(`ManuscriptFont.SYSTEM`)을 가집니다.
   - 기존 `labSerifTypography = true` 설정은 `manuscriptFont == SYSTEM`일 때 자동으로 `리디바탕`으로 매핑됩니다.
   - 스튜디오 내보내기(`EPUB3`, `Ren'Py`, `Ink`, `CharX`, `Chara PNG`)는 `ExportSheetContent` 하단의 독립 접힘 섹션(`전자책 · 엔진 · 캐릭터 카드`)으로 추가되어 기존 PDF/CSV/엔진 JSON/`.civilight` 경로 및 테스트를 전혀 건드리지 않습니다.
   - 숨김 처리된 씬(`unit.hidden`)과 인물(`character.hidden`)은 스튜디오 내보내기에서도 자동으로 제외됩니다.
3. **창작 피로도 최소화 원칙 (사용자 합의 사항)**
   - 수동 기록·장부 관리형 기능(호감도/수치 트래커, 수동 플래그 표 등)은 의도적으로 제외했습니다.
   - 퀄리티 최우선 원칙에 따라 경량 근사치 대신 실제 출판 서체, 실제 신경망 음성/인식 모델, 실제 사전 DB, 공식 Google ML Kit SDK를 번들합니다(GitHub Releases 2 GiB 단일 파일 한도 내).

---

## 3. 반드시 지켜야 할 저장소 가드레일 (Lint & Test Rules)

새 코드를 추가할 때 아래 4가지 테스트 규칙을 위반하면 `./gradlew testDebugUnitTest`가 실패합니다:

1. **`CopyLint` (`LibraryCopyLintTest`, `ScriptCopyLintTest`, `RecorderCopyLintTest` 등)**
   - 한국어 존댓말 종결어미(`~요`, `~요.`) 금지 → 명사형/평서 간결체 사용
   - Em-dash(`—`) 금지 → 가운뎃점(` · `) 또는 콜론(`:`) 사용
   - 금지 어휘(VOCAB): `복원` → `되돌리기`/`기본값으로`, `장면` → `씬`, `삭제` → `지우기`, `사용자` → `직접`/`내`, 기술 약어 `API` 등 노출 금지
2. **`MotionLint`**
   - `CivilightMotion.kt` 외부에서 리터럴 `tween(ms)` 또는 `durationMillis = N` 직접 작성 금지 → `CivilightMotion` / `CivilightSprings` 토큰 사용
3. **`IconButtonLint`**
   - 모든 `CivilightIconButton`은 비어 있지 않은 접근성 설명 문자열(`contentDescription`) 필수
4. **`Modifier.unhide(Unhide)` 시그니처 유지**
   - `CastListScreen.kt` 등 비-`@Composable` 헬퍼에서 호출되므로 `Modifier.unhide`는 절대 `@Composable`로 바꾸지 말 것
