# Studio Offline Assets & Build Specification (`0.8.1(Antigravity)`)

이 문서는 Civilight `0.8.1(Antigravity)` 릴리즈 APK(`~497 MiB`)에 포함되는 모든 오프라인 에셋·네이티브 엔진·공식 SDK의 출처, 버전, 경로, 패키징 옵션을 기록합니다.

---

## 1. 번들 에셋 및 라이브러리 명세

### A. 출판급 한국어 문학 서체 팩 (Git 커밋 포함 · 총 34 MB)
경로: `core/designsystem/src/main/res/font/`

| 파일명 | 패밀리 | 용량 | 용도 |
|---|---|---:|---|
| `ridi_batang.otf` | 리디바탕 (RIDIBatang) | 1.4 MB | 단행본 문학 명조 / 기본 지문 서체 |
| `maruburi_regular.ttf` / `semibold.ttf` / `bold.ttf` | 마루부리 (MaruBuri) | 9.4 MB | 현대 서정 명조 프리셋 |
| `gowun_batang_regular.ttf` / `bold.ttf` | 고운바탕 (Gowun Batang) | 15.8 MB | 부드러운 감성 명조 프리셋 |
| `pretendard_regular.otf` / `medium` / `semibold` / `bold.otf` | Pretendard | 6.0 MB | 깔끔한 현대 산세리프 프리셋 |
| `jetbrains_mono_regular.ttf` / `medium.ttf` | JetBrains Mono | 528 KB | 씬 배지 · 플롯 칩 · `//` 메모 |

### B. 네이티브 오프라인 음성/인식 엔진 (`.gitignore` · `fetch_studio_assets.sh`로 자동 확보)

| 구성요소 | 버전 / 출처 | 로컬 경로 | 용량 | 비고 |
|---|---|---|---:|---|
| **Sherpa-ONNX Android AAR** | `k2-fsa/sherpa-onnx` `v2.0.3` | `app/libs/sherpa-onnx-2.0.3.aar` | 50 MB | `libonnxruntime.so`, `libsherpa-onnx-{jni,c-api,cxx-api}.so` (`arm64-v8a`, `armeabi-v7a` 필터링) |
| **한국어 VITS 신경망 TTS** | `vits-mimic3-ko_KO-kss_low.tar.bz2` | `app/src/main/assets/sherpa-tts/` | 79 MB | `ko_KO-kss_low.onnx`(60 MB) + `tokens.txt` + `espeak-ng-data`(최초 실행 시 `filesDir` 1회 복사) |
| **한국어 Zipformer ASR (Full FP32)** | `sherpa-onnx-zipformer-korean-2024-06-24.tar.bz2` | `app/src/main/assets/sherpa-asr/` | 277 MB | `encoder`(249 MB) + `decoder`(11 MB) + `joiner`(9.8 MB) + `tokens.txt` (`AssetManager` 직접 로드, 중복 int8 제거) |

### C. 오프라인 국어 · 유의어 사전 DB (`.gitignore` · `fetch_studio_assets.sh`로 자동 빌드)

| 구성요소 | 출처 | 로컬 경로 | 규모 / 용량 | 기술 세부 |
|---|---|---|---:|---|
| **표준 국어 · 유의어 SQLite DB** | `acidsound/korean_wordlist` (`korean_dictionary1/2.json`) + `garfieldnate/kengdic` (`kengdic.tsv`) | `app/src/main/assets/korean_dict.db` | **365,013 항목 · 82.6 MB** | 순수 B-Tree 인덱스(`idx_entries_word`) 사용 — OEM별 SQLite FTS5 미지원 크래시 원천 차단. 최초 조회 시 `filesDir/korean_dict_v1.db`로 1회 추출, 조회 지연 `< 1 ms` |

### D. 공식 Google ML Kit SDK (Gradle Google Maven 자동 해석)

| 의존성 (`gradle/libs.versions.toml`) | 버전 | 역할 |
|---|---|---|
| `com.google.mlkit:genai-summarization` | `1.0.0-beta1` | Android AICore(Gemini Nano) 한국어 원고 3줄 요약 (`Language.KOREAN`) |
| `com.google.mlkit:genai-rewriting` | `1.0.0-beta1` | Android AICore(Gemini Nano) 한국어 문장 다듬기/묘사 확장/압축 |
| `com.google.android.gms:play-services-mlkit-subject-segmentation` | `16.0.0-beta1` | 갤러리 뷰어 1-탭 피사체 분리(투명 PNG 누끼 생성) |
| `org.jetbrains.kotlinx:kotlinx-coroutines-guava` / `play-services` | `1.11.0` | `ListenableFuture` / GMS `Task` 코루틴 `await()` 브릿지 |

---

## 2. APK 패키징 · Manifest · ProGuard 핵심 설정

1. **`app/build.gradle.kts`**
   - `ndk { abiFilters += listOf("arm64-v8a", "armeabi-v7a") }`: 실기기 아키텍처만 포함해 불필요한 x86 바이너리 제거
   - `androidResources { noCompress += listOf("onnx", "db", "bin", "txt", "model", "json") }`: 대용량 ONNX 가중치와 SQLite DB를 비압축 저장해 `AssetManager` 메모리 매핑 로드 속도 극대화
2. **`app/src/main/AndroidManifest.xml`**
   - `<meta-data android:name="com.google.mlkit.vision.DEPENDENCIES" android:value="subject_segment" />` 선언으로 설치 시 Google Play Services가 누끼 모델을 자동 사전 준비
3. **`app/proguard-rules.pro`**
   - `-keep class com.k2fsa.sherpa.onnx.** { *; }` (JNI 콜백 보존)
   - `-keep class * implements com.google.firebase.components.ComponentRegistrar { public <init>(); public java.util.List getComponents(); }` (AGP 9.4 R8 Full Mode가 `MlKitInitProvider` 초기화용 `CommonComponentRegistrar` / `VisionCommonRegistrar` 기본 생성자를 제거하는 런타임 크래시 원천 차단)
   - `-keep class com.google.mlkit.** { *; }`, `-keep class com.google.firebase.components.** { *; }`, `-keep class com.google.android.datatransport.** { *; }`
