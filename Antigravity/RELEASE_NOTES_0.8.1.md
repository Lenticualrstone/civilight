# Civilight `0.8.1 (Antigravity)` — Studio Offline Edition

> **Tag**: `v0.8.1` (`versionCode = 25`, `versionName = "0.8.1(Antigravity)"`)  
> **Release Type**: Pre-release (`v0.8.0` 보존)  
> **Signed APK**: `Civilight-0.8.1-Antigravity.apk` (`497.9 MiB` / `522,074,650` bytes)  
> **SHA-256**: `79170eaaf55c1fab018ec79dde31030f15304f41f092734592b989e55dfc1db1`

---

## 주요 변경 내역 (퀄리티 최우선 · 오프라인 스튜디오 업그레이드)

### 1. 출판급 한국어 문학 서체 팩 (12종 내장 · 34 MB)
- `리디바탕` · `마루부리` · `고운바탕` · `Pretendard` + `JetBrains Mono` 실파일 번들
- `설정 › 화면 · 보기` 및 `설정 › 실험실 › 미학 · 셰이더`에서 실시간 문장 미리 보기와 함께 5종 프리셋 즉시 전환
- 기존 `labSerifTypography` 설정과 100% 하위 호환(`기본` 선택 시 기존 명조 토글을 자동 존중)

### 2. 오프라인 국어 · 유의어 사전 (365,013항목 · 82.6 MB)
- 표준 국어 표제어·품사·한자·뜻풀이·유의어 SQLite DB(`korean_dict.db`) 내장
- OEM별 FTS5 미지원 이슈를 피하기 위해 순수 B-Tree 인덱스(`idx_entries_word`)로 구성, 검색 지연 `< 1 ms`
- 스크립트 `참고` 패널 하단에서 원고 작성 흐름을 끊지 않고 표제어·유의어 꼬리물기 탐색 지원

### 3. Sherpa-ONNX v2.0.3 오프라인 신경망 한국어 TTS · ASR (네이티브 번들)
- **한국어 VITS 신경망 TTS (`vits-mimic3-ko_KO-kss_low`, 60 MB)**: 인라인 리허설 음성 재생 시 자연스러운 오프라인 신경망 음성 합성 우선 적용(미지원 환경 시 Android TTS 자동 폴백)
- **한국어 Zipformer ASR (`sherpa-onnx-zipformer-korean-2024-06-24` Full FP32, 277 MB)**: 라이프 레코더 기록 화면에서 녹음 파일(M4A/AAC/WAV 등)을 오프라인 한국어 텍스트로 즉시 받아쓰기(`음성 받아쓰기`)

### 4. 공식 Google ML Kit GenAI (Gemini Nano) & 피사체 누끼
- **ML Kit GenAI Summarization / Rewriting (`1.0.0-beta1`, 한국어 공식 지원)**: `온디바이스 원고 요약` 카드에서 AICore(Gemini Nano) 연동 줄거리 요약 실행(미지원 기기는 로컬 핵심 발췌 자동 폴백)
- **ML Kit Subject Segmentation (`16.0.0-beta1`)**: 갤러리 뷰어 하단 `배경 제거` 원탭 버튼으로 원본 이미지를 보존한 채 투명 배경 PNG 누끼 이미지를 갤러리에 추가

### 5. 4채널 스테레오 44.1 kHz 앰비언트 믹서
- 빗소리 · 모닥불 · 밤바람 · 카페 소음을 독립 볼륨 슬라이더로 동시 레이어링
- 좌우 비상관 스테레오 합성 + `tanh` 소프트 리미터 적용, 실험실 토글 해제 시 즉시 자동 정지

### 6. 스튜디오 내보내기 확장 (`EPUB3` · `Ren'Py` · `Ink` · `CharX` · `Chara PNG`)
- 기존 PDF · 대사 CSV · 엔진 JSON · `.civilight` 내보내기 흐름은 100% 그대로 보존
- 내보내기 시트 하단 `전자책 · 엔진 · 캐릭터 카드` 접힘 섹션에서 출판 표준 EPUB3(`.epub`), Ren'Py(`.rpy`), Ink(`.ink`), SillyTavern/RisuAI 호환 캐릭터 카드 V3(`.charx`) 및 V2 PNG(`.png`) 출력 지원
- 숨김 씬 및 숨김 인물 자동 제외

---

## 충돌 감사 및 안정화 검증 결과

1. **R8 Full Mode `MlKitInitProvider` 크래시 수정 및 실기동 검증 완료**: AGP 9.4 R8 Full Mode에서 `CommonComponentRegistrar` / `VisionCommonRegistrar` 기본 생성자 제거로 발생하던 부팅 크래시를 `ComponentRegistrar` + `com.google.mlkit.**` + `com.google.firebase.components.**` 보존 규칙으로 근본 해결. Android API 37 에뮬레이터 콜드 부팅·포그라운드 유지(`topResumedActivity = MainActivity`, 크래시 0건) 직접 검증 완료 (`versionCode = 25`로 기존 `versionCode = 24` 위에 삭제 없이 바로 덮어쓰기 가능)
2. **AndroidManifest 사전 다운로드 메타데이터 추가**: `com.google.mlkit.vision.DEPENDENCIES = subject_segment` 선언으로 첫 누끼 실행 지연 최소화
3. **사운드스케이프 생명주기 가드 추가**: `labSoundscape` 설정 OFF 전환 시 재생 중인 스테레오 믹서 즉시 정리
4. **전 모듈 테스트·린트 통과**: `./gradlew test testDebugUnitTest --max-workers=4` + `./gradlew :app:assembleRelease --max-workers=4` (`CopyLint`, `MotionLint`, `IconButtonLint`, `StudioExportersTest`, `lintVitalRelease` 전부 통과)

---

## 다른 에이전트 / 개발자를 위한 재현 안내

- 상세 인수인계 문서: `Antigravity/README.md`, `Antigravity/STUDIO_ASSETS_AND_BUILD.md`, `Antigravity/FEATURE_UX_CATALOG.md`
- 50 MB 이상 대용량 오프라인 바이너리는 `.gitignore` 처리되어 있으며, 새 클론 후 아래 명령 1줄로 동일하게 재현됩니다:
  ```bash
  bash Antigravity/scripts/fetch_studio_assets.sh
  ```
