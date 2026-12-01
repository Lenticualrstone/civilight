# Civilight 3D 시안 (작업 묶음)

다른 채팅에서 이어 보거나 쓸 수 있게 정리한 폴더예요. 2026-12-01 기준이고, 아직 진행 중인 작업이 있어요(아래 "진행 상태").

## 여는 법

WebGPU는 `localhost`(보안 컨텍스트)에서만 켜져요. `file://`로 열면 안 돼요.

```bash
cd "/Users/stelladust/Project Civiligt/design/3d-prototype" && ./serve.sh
```

그다음 브라우저에서 `http://localhost:8765/index.html`.
Claude Code 앱에서는 프로젝트 루트의 `.claude/launch.json`에 `proto3d` 설정이 있어서 미리보기로 바로 열 수 있어요.

## 무엇이 있나

| 파일 | 내용 |
|---|---|
| `index.html` | 보드 4개: 서재 · 작품 상세 · 인물 카드 · 장소 카드. 상단 탭, 펼침/접힘(704×933 / 475×751) 전환 |
| `engine.js` | 공용 WebGPU 엔진 (HDR, 4× MSAA, 그림자, 톤 매핑, 블룸, 점광·선광, 투과·굴절, 형상 도우미, 카메라) |
| `ENGINE_API.md` | 엔진 API 문서 (끝에 `Glow (v2)` 절) |
| `scenes/<풍경>.js` | 풍경 블록(카드용 미니어처) |
| `scenes/<풍경>-env.js` | 상세 화면용 전체화면 환경 (작성 중) |
| `test-<이름>.html` | 장면 하나씩 띄워 보는 시험 페이지 |
| `engine-test.html`, `test-glow.html`, `probe.html` | 엔진·발광·WebGPU 확인용 |
| `DECISIONS.md` | 3D 관련 사용자 결정 모음 (규칙) |

### 풍경 (13)
해안 `coast` · 크리스탈 동굴 `crystal-cave` · 섬 `island` · 산맥 `mountains` · 강 `river` · 휴양지 `resort` · 빙하 `glacier` · 빙원 `snowfield` · 아쿠아리움 `aquarium` · 심해 `deep-sea` · 황금사막 `desert-gold` · 검은사막 `desert-black` · 주상절리 절벽 `basalt-cliffs`(작성 중)

### 쓰지 않는 것 (남겨만 둠)
- 인물 소품: `tophat`, `staff`, `pistol`, `sword`, `turntable`, `halo` — 인물 카드는 초상 이미지만 쓰기로 되돌림.
- `coverplate`(표지 이미지 판) — 사용자가 뺌.

## 진행 상태 (2026-12-01 오후)

- 끝남: 엔진 + 발광, 풍경 12개 블록(브라우저 확인), 보드 연결(풍경 칩, 인물 카드 초상 복원), 서재 배치(전역 배경 + 모델이 곧 카드 + 프로스트 블러 요소, 표지 카드 섞임), 크리스탈 동굴 재작업(정육면체·사방 개방·기둥).
- 진행 중:
  - 아쿠아리움·심해를 '물이 정육면체를 가득 채움'으로 수정, 주상절리 절벽 새로 만들기(브라우저 확인 포함).
  - 상세 화면용 전체화면 환경 13개 코드 작성(`scenes/*-env.js`). 브라우저 확인은 아직.
- 앱(네이티브) 이식: 0.9.3 릴리즈에서는 **빠짐**. 엔진·풍경 이식은 브랜치 `dev/0.9.3-c`(작업 복사본 `/Users/stelladust/Project Civiligt/wt/093-c`, 모듈 `core/scene3d`, 이식 규칙 `core/scene3d/PORTING.md`)에서 계속 진행 중.

## 알려진 약점
- 서재에 장면 여러 개가 동시에 살아 있을 때의 성능은 재지 않음(폴드 실기기 미확인).
- 장면 교체 시 GPU 정리를 `index.html`이 엔진 내부(`_upload`, `_renderViewport`)를 감싸서 함 → 엔진에 정식 해제 API가 필요.
- 로컬 빛(점광·선광)은 그림자를 만들지 않음.
- 크리스탈 동굴: 기본 각도에서 천장 밑면이 덜 보임, 기둥이 어두워 겹쳐 보임.
- 빙원 눈보라가 블록 밖으로 퍼짐, 휴양지 야자수 그림자가 잘림.

## 다른 채팅에서 이어 갈 때
1. 이 README와 `DECISIONS.md`, `ENGINE_API.md`를 먼저 읽게 하세요.
2. 원래 기획 기록: `/Users/stelladust/Project Civiligt/planning/unfolded-nav-and-3d-2026-12-01.md`.
3. 장면 규칙: 받침 없음, 얕은 둥근 정사각 블록(아쿠아리움·심해·크리스탈 동굴은 정육면체), 맑은 물, 지층 없음, 인터랙션 전부 유지.
