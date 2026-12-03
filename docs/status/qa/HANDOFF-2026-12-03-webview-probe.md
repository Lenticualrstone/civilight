# 인계: WebView 3D 확인용 앱 (2026-12-03)

## 배경
0.10.3까지 Unity 통합이 기기에서 제대로 나오지 않아, 3D를 **시안 엔진(`engine.js`, WebGPU)을 WebView로 띄우는 방식**으로 바꾸기로 함.
사용자 확인: 시안 아티팩트는 Fold에서 문제없이 실행됨. 이 앱은 그게 **앱 안의 Android System WebView**에서도 같은지 숫자로 보는 용도(선택).

## 무엇
- 위치: `tools/webgpu-probe/` (브랜치 `dev/0.11.0-webview`). 본 앱 빌드와 분리된 독립 Gradle 프로젝트.
- applicationId `io.github.lenticualrstone.civilight.probe` → Civilight 옆에 따로 설치됨. 디버그 서명이면 충분(배포용 아님).
- 시안 폴더(`dev/3d:design/3d-prototype`)를 assets/proto에 복사. `https://appassets.androidplatform.net/` 출처로 직접 서빙(WebGPU는 보안 컨텍스트 필요, file:// 불가).
- 첫 화면: 기기·WebView 버전, WebGPU 어댑터/GPU 정보, 열어 볼 페이지 목록. 모든 시안 페이지에 fps 표시(오른쪽 위, 누르면 숨김).

## 빌드 (안티그래비티)
```bash
./gradlew -p tools/webgpu-probe assembleDebug
```
결과: `tools/webgpu-probe/build/outputs/apk/debug/webgpu-probe-debug.apk` (약 3.7 MB). Claude가 로컬에서 컴파일만 확인함.
`local.properties`(sdk.dir)는 루트 것을 `tools/webgpu-probe/`에 복사해야 할 수 있음.

## 사용자가 볼 것
첫 화면의 WebGPU 줄이 초록인지, 1~6번(특히 6번 시안 보드: 여러 풍경 동시)의 fps와 "10초 최저".

## 다음
WebView 모듈을 `core/unity`와 같은 메시지 계약(showHero · setTune · endTune · upsertGridSlot · setBackground · sendPointer · sendDeviceTilt)으로 넣고, 서재 카드 전부를 WebView 하나가 그림(엔진의 addViewport가 캔버스 하나에 여러 뷰포트를 지원). Unity 코드와 CI는 WebView 경로가 기기에서 확인될 때까지 유지.
