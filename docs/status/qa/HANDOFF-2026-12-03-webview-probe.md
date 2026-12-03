# 인계: 0.11.0 — 3D를 WebView로 (2026-12-03)

## 무엇이 바뀌었나
- 3D를 Unity 대신 **시안 엔진(`engine.js`, WebGPU)을 WebView로** 그림. 명세: `docs/spec/webview-3d.md`.
- 브랜치 `dev/0.11.0-webview` (기반: `dev/0.10.1-port` = v0.10.3). 버전 **0.11.0 (versionCode 37)**.
- 앱은 Unity AAR을 더 이상 링크하지 않음. **`core/unity/libs/`에 unityLibrary AAR을 넣지 말 것** (넣어도 쓰지 않고 APK만 커짐).
- Unity 소스(`civilight-unity/`)와 CI(`tools/ci/unity-export-aar.yml`)는 기기에서 WebView 방식이 확인될 때까지 남겨 둠.

## 빌드 (안티그래비티)
```bash
./gradlew :app:assembleRelease
```
- 서명은 지금까지와 같은 release 키.
- 프리릴리즈 이름은 `0.11.0`.
- 따로 확인용 앱도 있음(선택): `./gradlew -p tools/webgpu-probe assembleDebug`. WebView 안 WebGPU 정보와 시안 페이지별 fps를 보여 줌.

## Claude가 확인한 것
- `:core:unity` 단위 테스트, `:app:assembleDebug` 통과.
- 데스크톱 브라우저에서 host 페이지로 32종 전부 만들어짐(오류 0). 그 밖에 아래를 확인함:
  - 배경 위 블록
  - 빛·물 색 조정
  - 켜고 끄는 옵션 재생성
  - 같은 풍경 두 칸
  - 히어로 끌기 회전
- 에뮬레이터: 앱이 WebView를 만들고 자산·모듈·브리지가 동작함.
  - 에뮬레이터 GPU에는 WebGPU가 없어서 "WebGPU 없음" → 2D 카드로 돌아감(앱 죽지 않음).
- **확인 못 한 것:** 실제 Fold 8에서 앱 안 WebView의 WebGPU 동작과 fps.

## 기기에서 볼 것
- 서재(3D 프로젝트가 있는 보기)에서 블록이 시안처럼 배경 위에 서는지, 넘길 때 배경색이 바뀌는지.
- 카드에 2D 하늘 그림만 남고 아래 글이 보이면 3D가 꺼진 것. 글 뜻:
  - "3D 준비 중": 페이지가 아직 안 뜸(오래 남으면 문제).
  - "WebGPU 없음" / "3D 시작 실패: …" / "GPU 멈춤" / "3D 렌더러 종료": 그 이유로 2D로 돌아감.
- 원인은 `adb logcat -s Civilight3D chromium`으로 볼 수 있음.
