# Civilight 0.9.2 (Antigravity) Release Notes

- **Version**: `0.9.2(Antigravity)` (`versionCode = 30`)
- **Tag**: `v0.9.2` (Pre-release; `v0.8.0`–`v0.9.1` preserved untouched)
- **APK**: `Civilight-0.9.2-Antigravity.apk` (`138 MiB`, `arm64-v8a` 64-bit only, APK Signature Scheme v2)
- **SHA-256**: `beb7dcc582402acf66f43f6ddd4f8737ac42dc8d7928a43860c6c6d8510b820e`

---

## 주요 변경 사항 (Highlights)

### 1. X 스타일 전체 화면 스와이프 밀어내기(Push) 사이드 패널
- **어느 화면에서나 사이드 패널 열람 가능**: 이제 서재뿐만 아니라 **프로젝트 내부 화면(작품 홈 · 원고 · 인물 목록 · 인물 상세 · 세계 · 연표 · 점검 · 갤러리 · 설정 등)** 어디서나 화면 본문을 왼쪽 → 오른쪽으로 쓸어 당기면 사이드 패널이 화면 밖에서 밀려 나옵니다.
- **본문 밀어내기(Push) 물리 연출**: 손가락 이동량에 맞춰 사이드 패널(`-272dp → 0`)과 메인 화면 본문(`0 → +272dp`)이 1:1로 함께 이동하며, 손을 떼면 플링 속도와 임계치(열기 35% / 닫기 65%)에 따라 탄성 스프링(`fluidSprings`)으로 자연스럽게 안착합니다.
- **자연스러운 닫기 & 제스처 충돌 방지**:
  - 밀려난 본문 영역을 탭하거나 화면 어디서든 오른쪽 → 왼쪽으로 쓸면 부드럽게 닫힙니다.
  - 가로 스크롤 영역(탭 바 · 타임라인 스트립 · 칩 리스트)은 자식이 먼저 이벤트를 소비하도록 처리해 스크롤 간섭을 방지합니다.
  - 지도 캔버스/편집기(`MapView` · `MapEdit` · `HexPaint` 등), 캔버스 보드, 관계도 그래프(`RelationMap`), 이미지 자르기(`ImageCrop`), 바텀시트/오버레이/잠금 화면에서는 자동으로 스와이프 열기를 비활성화합니다.

### 2. 실험실(`실험실 › 모션`) 토글 지원
- **설정 › 실험실 › 모션** 탭에 **`화면 밀어 사이드 패널 열기`** 스위치를 추가했습니다 (기본값: 켜짐).
- 스위치를 끄면 기존 0.9.1의 클래식 블러 오버레이 사이드 패널(상단 버튼 전용) 방식으로 즉시 전환할 수 있으며, `실험실 초기화` 시 기본값으로 복원됩니다.

---

## 검증 요약 (Verification)
- 전 모듈 단위 테스트 및 린트 (`./gradlew test testDebugUnitTest --max-workers=4`, `WorkspaceDrawerGesturePolicyTest` 포함): **100% PASS**
- 서명된 64비트 릴리즈 APK (`./gradlew :app:assembleRelease --max-workers=4`): **PASS** (`arm64-v8a` 단일 ABI, APK Signature Scheme v2 검증 완료)
