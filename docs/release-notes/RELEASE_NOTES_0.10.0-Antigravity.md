# Civilight 0.10.0(Antigravity) (Pre-release)

versionCode 33. 기준: `v0.9.3-claude` (`a417079`) 위. 방향: **Unity as a Library (URP)** 결합 아키텍처 기반 구축, `dev/3d` 32종 풍경 블록 자동 추출 파이프라인, 3단계 렌더링 모드(`Hero` / `Grid` / `List`), 하위 호환 `Biome3dConfig` 모델 확장.

## 새 구조 및 기능

- **Unity as a Library (URP) 기반 프로젝트 (`civilight-unity/`)**:
  - Unity 6 LTS (`6000.0.32f1`) + URP 17 + `glTFast` + `Cinemachine` + `Addressables` 코드 중심 구성
  - URP 마스터 셰이더 4종: `Civilight/BlockOpaque` (버텍스 컬러 PBR + 미세 질감), `Civilight/StylizedWater` (깊이 흡수 · 코스틱 · 터치 파문), `Civilight/CrystalGlass` (프레넬 · 투과 · 발광), `Civilight/ShadowCatcher` (보이지 않는 바닥 위 부드러운 접지 그림자)
  - 3단계 렌더링 모드 오케스트레이터 (`CivilightDirector.cs`):
    - **Hero** (홈 초점 카드 · 작품/장소 상세): 60fps 풀 퀄리티 + 회전·관성·줌·물결/장면 인터랙션
    - **Grid** (서재 · 장소 카드 그리드): 단일 `UnityPlayer` 투명 레이어 위 보이는 슬롯 멀티 카메라 30fps 라이브 렌더 (인터랙션 OFF, 화면 밖 즉시 컬링)
    - **List** (리스트형 보기): 오프스크린 `RenderTexture` 투명 PNG 스냅샷 캐시 (GPU 부하 0)
  - 헤드리스 CLI Exporter (`CivilightAndroidExporter.cs`) 및 GitHub Actions 자동 Export 워크플로 템플릿 (`tools/ci/unity-export-aar.yml`)
- **웹 시안(`dev/3d`) → `.glb` + `scene.json` 자동 추출기 (`tools/scene-extractor/extract-biomes.mjs`)**:
  - 외부 npm 의존성 없이 순수 Node.js로 32종 풍경 블록(`coast`, `cave`, `basalt`, `ruins` 3종, `alien-ocean` 3종 등)의 정적 메시·환경·카메라 메타데이터 자동 추출
- **Android `:core:unity` 모듈 & Compose 3모드 통합**:
  - 32종 풍경 블록 카탈로그 (`BiomeCatalog`), Kotlin ↔ Unity JSON 브리지 (`UnityBridgeProtocol`, `UnityBridgeCallback` + R8 keep)
  - `UnityRuntimeHost`: `core/unity/libs/unityLibrary-release.aar` 링크 시 라이브 URP 자동 구동, 미탑재/GPU 실패 시 2D 폴백 무중단 전환
  - `MainActivity` 생명주기(`onResume`/`onPause`/`onWindowFocusChanged`/폴더블 `onConfigurationChanged`/`onDestroy`) 및 `CivilightRoot` 단일 투명 `UnityViewportOverlay` 마운트
  - Compose 컴포넌트: `UnityHeroBlock`, `UnityGridBlockSlot`, `UnityListBlockThumbnail`, `BiomePickerContent`
- **서재 가로 스와이프 단일화 & 전환 연출 (`feature/library`)**:
  - 서재 보기 목록을 **'가로 스와이프'** 단일 보기로 통합 (기존 저장된 다른 보기 스타일도 크래시 없이 가로 스와이프로 자동 라우팅)
  - 양옆 스와이프 시 인접 블록의 대표 분위기에 맞춰 **주변 배경 색상이 부드럽게 크로스페이드(lerp)**
  - 옆으로 밀려나는 블록이 **작아지고 흐려지며(`scale 1.0 → 0.78`, `alpha 1.0 → 0.52`), 가운데로 올수록 커지고 또렷해지는** 연출 (Unity `CivilightDirector`의 `GridSlotDto` 스케일/알파와 1:1 동기화)
  - 프로젝트 설정 › 기본 정보에 **`3D 풍경 블록`** 행 및 32종 카테고리 필터 피커 시트(`BiomePickerContent`) 연결 (실행 취소 지원, 기존 표지와 작품별 혼용 가능)
- **공용 표지/이미지 선택기 `3D 블록` 탭 (`feature/canvas`)**:
  - 작품 표지, 장소, 국가, 세력, 용어, 페이지 등 인물 초상을 제외한 모든 이미지 선택 시트(`ImagePickSheetContent`)에 **`3D 블록 32`** 탭 추가 (인물 초상은 기존 2탭 유지)
  - 선택 시 `ImageUse.source = "biome3d:<id>"`로 저장되며, 작품(`Project`)·장소(`Place`)의 `biome3d` 설정과 자동 동기화 (실행 취소 지원, 2D 이미지/표지 빼기 시 자동 해제)
- **데이터 모델 확장 (`:core:model`)**:
  - `Project` 및 `Place`에 optional `biome3d: Biome3dConfig? = null` 추가 (`minReaderVersion = "1.0"` 유지, 미지정 시 기존 파일과 바이트 호환)

## Unity 6 URP 런타임 탑재 완료

- GitHub Actions(Unity 6 Docker `6000.0.32f1`)에서 빌드한 **`unityLibrary-release.aar`** (`libunity.so` + `libil2cpp.so` + URP 마스터 셰이더 4종 + 32종 풍경 `.glb` / `scene.json`)가 이 APK에 직접 포함되어 있습니다.
- `UnityRuntimeHost`가 Unity 6 `UnityPlayerForActivityOrService` + `getView()`로 라이브 구동되며, `UnityPlayerGameActivity`는 제거되어 `MainActivity` 단일 진입점을 유지합니다.

## 확인

- 32종 풍경 추출 및 APK 탑재 확인: `GLB_COUNT=32`, `libunity.so` · `libil2cpp.so` (`arm64-v8a`) 포함
- 단위 테스트: `:core:unity:testDebugUnitTest`, `:core:model:test`, `:feature:library:testDebugUnitTest` (229개), `:feature:canvas:testDebugUnitTest` (245개) 통과
- 릴리스 빌드: `:app:assembleRelease` + `lintVitalRelease` 성공, 서명 인증서 = 릴리스 키 일치 (`CN=Civilight, O=Civilight`, SHA-256 `9fa77f5fad67016b17b555f50b0ed7c9ff94e2b9bec6e0491e9cdca726a74535`)
- APK 크기: 440 MB (32종 무압축 `.glb` 397 MB 포함 — 후속 버전에서 온디맨드/압축으로 경량화 예정)
- APK SHA-256: `c7547e6ef0bc5b102cefe2cf3fa649123f99c7d33a243e7fd7b0bfc509406ed0`
- 에뮬레이터 실행 없음
