package io.github.lenticualrstone.civilight.feature.library.settings

/**
 * Copy of 설정 (LIB-63, board `Settings`), 설정 · 숨기기 (LIB-64, board `HideSettings`) and
 * 화면 · 글자 크기 (LIB-65, boards `Settings`, `OnbLook`).
 */
object SettingsCopy {
    const val SMALL = "Civilight"
    const val TITLE = "설정"

    // 화면
    const val SECTION_SCREEN = "화면"
    const val THEME_SYSTEM = "기기 설정"
    const val THEME_LIGHT = "라이트"
    const val THEME_DARK = "다크"
    const val TEXT_SIZE = "글자 크기"
    const val TEXT_SIZE_DEFAULT = "보통"
    const val LINE_HEIGHT = "행간 1.7"
    const val BODY = "본문"
    const val MOTION = "움직임 · 투명도"
    const val MOTION_SUB = "애니메이션 줄이기 · 투명도 줄이기"
    const val MOTION_FOLLOW = "기기 설정"
    const val MOTION_ALWAYS = "항상 줄이기"
    const val MOTION_NEVER = "줄이지 않음"
    const val MORE = "지도 · 이미지 · 연표"
    const val MORE_SUB = "색면 · 홀로 · 생성 방식 · 이동 거리"

    // (0.2.0, LIB-94, U-16) 서재 보기 · 카드 보기 · tilt switch.
    const val LIBRARY_VIEW = "서재 보기"
    const val CARD_VIEW = "카드 보기"

    /**
     * LIB-94 tilt switch row: copy id `TODO_COPY_LIB_VIEW_TILT` (to confirm), interim from the U-16 decision row
     * `기기를 기울이면 살짝 따라온다` (spec 60 §8.9).
     */
    const val VIEW_TILT = "기울이면 따라옴"

    // 서재 보기 values in settings order (00 §13.4).
    const val LIB_BOOKSHELF = "3D 책장"
    const val LIB_COVER_SPIN = "표지 회전"
    const val LIB_MANUSCRIPT_STACK = "원고 더미"
    const val LIB_ARCHIVE_HALL = "서고 회랑"
    const val LIB_INDEX_DRAWER = "색인 카드 서랍"
    const val LIB_CONSTELLATION = "별자리"
    const val VIEW_LIST = "목록"

    // 카드 보기 values in settings order (00 §13.4).
    const val CARD_FAN_DECK = "부채꼴 덱"
    const val CARD_CAROUSEL = "회전 목마"
    const val CARD_STACK = "겹친 더미"
    const val CARD_TAROT = "타로 펼침"
    const val CARD_TILTED_WALL = "기울어진 벽"
    const val CARD_ROLODEX = "롤로덱스"

    // 보관
    const val SECTION_KEEP = "보관"
    const val DRIVE = "Google Drive 자동 백업"
    const val LAST_BACKUP = "마지막 백업"
    const val RECOVERY = "복구 암호"
    const val RECOVERY_PURPOSE = "숨긴 프로젝트 백업용"
    const val RECOVERY_SET = "정해 둠"
    const val RECOVERY_CHANGE = "바꾸기"
    const val RECOVERY_DEFINE = "정하기"

    // 보안
    const val SECTION_SECURITY = "보안"
    const val APP_LOCK = "앱 잠금"
    const val APP_LOCK_SUB = "지문으로 열기"
    const val HIDING = "숨기기"
    const val HIDDEN_PROJECTS = "숨긴 프로젝트"
    const val HIDDEN_VIEW_TITLE = "숨긴 항목 보기"
    const val HIDDEN_VIEW_SUB = "인증 후 숨긴 프로젝트 확인"
    const val HIDDEN_VIEW_LOCKED = "잠김"
    const val HIDDEN_VIEW_LOCKED_SUB = "인증하면 숨긴 프로젝트 표시"
    const val HIDDEN_VIEW_UNLOCK = "지문으로 보기"
    const val HIDDEN_VIEW_EMPTY = "숨긴 프로젝트 없음"
    const val RELOCK_WHEN = "다시 잠그는 때"

    // 인물 (CST-58): the app-level 인물 템플릿 list.
    const val SECTION_CAST = "인물"
    const val TEMPLATES_TITLE = "인물 템플릿"
    const val TEMPLATES_NONE = "없음"

    /** `템플릿 3` (visible live templates only, CST-62), `없음` when none. */
    fun templatesSub(n: Int): String = if (n == 0) TEMPLATES_NONE else "템플릿 $n"

    // Rows the board does not draw (§6 Q27 `ED`): those screens' own titles.
    const val TRASH = "휴지통"
    const val RECORDER = "라이프 레코더"
    const val HELP = "도움말 · 안내 다시 보기"
    const val APP_VERSION = "앱 버전"

    // 설정 · 숨기기 (LIB-64)
    const val HIDING_INTRO = "프로젝트 단위 기본 · 앱 잠금과 별도"
    const val RELOCK_ON_LEAVE = "앱을 떠날 때"
    const val RELOCK_ON_LEAVE_SUB = "다른 앱 · 화면 꺼짐"
    const val RELOCK_SCREEN_OFF = "화면이 꺼질 때만"
    const val RELOCK_SCREEN_OFF_SUB = "다른 앱 다녀와도 유지"
    const val RELOCK_FIVE_MINUTES = "연 지 5분 뒤"
    const val SECTION_MASKED = "가리는 곳"
    const val MASK_SEARCH = "검색 · 명령 결과"
    const val MASK_SEARCH_SUB = "열려 있을 때만 결과에 포함"
    const val MASK_WIDGETS = "위젯 · 최근 항목 · 알림"
    const val MASK_WIDGETS_SUB = "위젯 · 최근 항목 · 검색에서 빠짐 · 알림은 ‘숨긴 프로젝트’"
    const val SECTION_AUTH = "인증"
    const val AUTH_BIOMETRIC = "지문"
    const val AUTH_BIOMETRIC_SUB = "실패하면 기기 PIN"
    const val AUTH_IN_USE = "사용 중"
    const val BACKUP_HIDDEN = "숨긴 것도 백업"
    const val BACKUP_HIDDEN_SUB = "Google Drive · 복구 암호로 잠금"
    /** (0.2.0, LIB-92) Not drawn: the row left 설정 · 숨기기. */
    const val RATING_RULES = "수위 등급별 동작"
    const val RATING_RULES_SUB = "R-18 · 숨기기 · 캡처 가림 · 이름 가림"

    // 화면 · 글자 크기 (LIB-65)
    const val TEXT_SIZE_SMALL = "설정 › 화면"
    const val SIZE_GLYPH = "가"

    /** The live preview line under the slider (board `OnbLook`). */
    const val PREVIEW_LINE = "“멈추지 마. 저건 등불이 아니야.”"

    /** Toast when 앱 잠금 is turned on without a device lock (§6 Q19; copy not in sources). */
    const val NO_DEVICE_LOCK = "기기 잠금 필요"

    // (0.4.0) Grouped settings sections & new tactile/script/rail options (CopyLint-verified)
    const val SECTION_DISPLAY = "화면 · 보기"
    const val SECTION_FEEL = "움직임 · 손맛"
    const val SECTION_WORK = "작업 기본값"
    const val SECTION_KEEP_SECURITY = "보관 · 보안"
    const val SECTION_EXPERIMENTAL = "실험 기능"
    const val SECTION_SUPPORT = "관리 · 지원"

    const val DRAG_RESISTANCE = "스크롤 저항감"
    const val DRAG_RESISTANCE_SUB = "서재 넘김 걸림 강도"
    const val RESISTANCE_SOFT = "부드럽게"
    const val RESISTANCE_NORMAL = "보통"
    const val RESISTANCE_FIRM = "단단하게"
    const val RESISTANCE_HEAVY = "묵직하게"

    const val PROFILE_SHAPE = "프로필 모양"
    const val SHAPE_SQUARE = "사각형"
    const val SHAPE_CIRCLE = "원형"

    const val BLOCK_SPACING = "블록 호흡 여백"
    const val SPACING_COMPACT = "좁음"
    const val SPACING_NORMAL = "중간"
    const val SPACING_RELAXED = "넓음"

    const val LONG_PRESS_WIGGLE = "길게 누르기 떨림"
    const val LONG_PRESS_WIGGLE_SUB = "윤곽선 강조 · 공중 미세 떨림"

    const val TYPEWRITER_SCROLL = "타자기 스크롤"
    const val TYPEWRITER_SCROLL_SUB = "입력 중인 블록을 화면 가운데 유지"

    const val SMART_PUNCTUATION = "문장부호 보정"
    const val SMART_PUNCTUATION_SUB = "-- → ── · ... → …"

    const val MINI_RAIL = "미니 아이콘 레일"
    const val MINI_RAIL_SUB = "펼친 화면 패널 접힘 시 아이콘 구성 · 미리 보기"
    const val MINI_RAIL_SCRIPT = "스크립트"
    const val MINI_RAIL_PROJECT = "작품 작업"
    const val MINI_RAIL_PREVIEW = "펼친 화면 미리 보기"

    const val SMART_SPEAKER_SWAP = "화자 자동 교대"
    const val SMART_SPEAKER_SWAP_SUB = "다음 대사 입력 시 직전 상대 화자 제안"

    const val LIFE_RECORDER_EXP = "라이프 레코더 표시"
    const val LIFE_RECORDER_EXP_SUB = "서재 · 홈에 음성 메모 진입점 표시"

    // (0.5.0) Android-style 2-level category hub, Labs, portrait ambient blur, rail side & profile tab presets
    const val CAT_DISPLAY_SUB = "테마 · 글자 크기 · 서재/카드 보기 · 블러 · 프로필 모양"
    const val CAT_WRITING = "집필 · 스크립트"
    const val CAT_WRITING_SUB = "블록 여백 · 문장부호 · 떨림 · 인물 탭 구성 · 템플릿"
    const val CAT_FOLDABLE = "폴더블 · 조작"
    const val CAT_FOLDABLE_SUB = "미니 아이콘 레일 · 스크롤 저항감 · 기울임 반응"
    const val CAT_SECURITY_SUB = "Drive 백업 · 복구 암호 · 앱 잠금 · 숨기기"
    const val CAT_LABS = "실험실"
    const val CAT_LABS_SUB = "미학 · 모션 · 사운드 · 세계관 · AI 실험 기능"
    const val SCRIPT_AMBIENT_GLOW = "원고 일렁이는 빛 배경"
    const val SCRIPT_AMBIENT_GLOW_SUB = "스크립트 뒤에 은은한 빛을 깔아 유리 블러 강조"

    // (0.8.0) Multi-tab Labs copy (CopyLint-verified)
    const val LAB_BANNER_TITLE = "실험 기능 격리 구역"
    const val LAB_BANNER_SUB = "화면 밀도나 성능에 영향을 줄 수 있는 기능을 탭별로 켜고 끔"
    const val LAB_RESET = "기본값으로"
    const val LAB_TAB_AESTHETICS = "미학 · 셰이더"
    const val LAB_TAB_MOTION = "모션 · UX"
    const val LAB_TAB_SOUND = "사운드 · 집중"
    const val LAB_TAB_WORLD = "세계관 · 공간"
    const val LAB_TAB_AI = "AI · 음성"

    const val LAB_PAPER_GRAIN = "한지 · 종이결 질감 셰이더"
    const val LAB_PAPER_GRAIN_SUB = "원고 배경에 미세한 아날로그 종이 섬유와 비네팅 합성"
    const val LAB_LIQUID_GLASS = "리퀴드 글래스 굴절 광택"
    const val LAB_LIQUID_GLASS_SUB = "유리 바 · 시트 가장자리에 미세한 프리즘 반사광 추가"
    const val LAB_INK_REVEAL = "잉크 번짐 공개 효과"
    const val LAB_INK_REVEAL_SUB = "숨긴 내용 · 씬 구분선 공개 시 먹물 번짐 연출"
    const val LAB_SERIF_TYPO = "문학 명조 원고 서체"
    const val LAB_SERIF_TYPO_SUB = "스크립트 대사 · 본문에 출판 단행본 느낌의 명조체 적용"
    const val MANUSCRIPT_FONT = "원고 글꼴"
    const val MANUSCRIPT_FONT_SUB = "내장 출판 서체 · 리디바탕 · 마루부리 · 고운바탕 · Pretendard"
    const val FONT_SYSTEM = "기본"
    const val FONT_RIDI = "리디바탕"
    const val FONT_MARU = "마루부리"
    const val FONT_GOWUN = "고운바탕"
    const val FONT_PRETENDARD = "Pretendard"
    const val FONT_PREVIEW = "밤바람이 창틀을 스치며 오래된 잉크 냄새를 실어 날랐다."

    const val LAB_FLUID_SPRINGS = "탄성 물리 스프링"
    const val LAB_FLUID_SPRINGS_SUB = "패널 · 미니레일 · 시트 전환에 중단 가능한 스프링 물리 적용"
    const val LAB_SCROLL_FEATHER = "스크롤 가장자리 페더링"
    const val LAB_SCROLL_FEATHER_SUB = "원고 상 · 하단 끝을 부드럽게 투명 처리해 유리 바와 자연 연결"
    const val LAB_ROLLING_COUNTERS = "숫자 롤링 카운터"
    const val LAB_ROLLING_COUNTERS_SUB = "항목 · 글자 수 변화 시 자리별 수직 롤링 전환"
    const val LAB_FOCUS_DIM = "문장 집중 스포트라이트"
    const val LAB_FOCUS_DIM_SUB = "고치는 블록만 선명히 남기고 주변 블록을 은은하게 낮춤"
    const val LAB_SPRINT_BAR = "무음 스프린트 라이트 바"
    const val LAB_SPRINT_BAR_SUB = "스크립트 상단 바 끝에 얇은 집필 진행 빛줄기 표시"
    const val LAB_HOLD_DELETE = "길게 눌러 지우기 확인"
    const val LAB_HOLD_DELETE_SUB = "위험 동작을 원형 진행 링으로 길게 눌러 실수 방지"
    const val LAB_SWIPE_PUSH_DRAWER = "화면 밀어 사이드 패널 열기"
    const val LAB_SWIPE_PUSH_DRAWER_SUB = "어느 화면에서나 오른쪽으로 쓸어 본문을 밀어내며 사이드 패널 열람"

    const val LAB_SOUNDSCAPE = "앰비언트 백색소음 믹서"
    const val LAB_SOUNDSCAPE_SUB = "스크립트 상단에서 빗소리 · 모닥불 · 밤바람 · 카페 소음 실시간 합성"
    const val LAB_TYPING_HAPTICS = "타이핑 미세 햅틱"
    const val LAB_TYPING_HAPTICS_SUB = "블록 전송 · 씬 나누기 시 절제된 진동 피드백"

    const val LAB_CONSTELLATION = "성좌 지식 그래프"
    const val LAB_CONSTELLATION_SUB = "세계 탭의 국가 · 세력 · 장소 · 용어 · 사건을 별자리 연결망으로 탐색"
    const val LAB_HERALDRY = "국가 · 세력 문장 생성"
    const val LAB_HERALDRY_SUB = "국가와 세력 카드에 고유 기하학 방패 문장(紋章) 자동 생성"
    const val LAB_GLOBE = "지도 2.5D 지구본 투영"
    const val LAB_GLOBE_SUB = "지도 화면에서 손가락으로 회전하는 구체 투영 미리 보기 지원"
    const val LAB_TWO_PAGE = "폴더블 양면 펼침 읽기"
    const val LAB_TWO_PAGE_SUB = "책 펼침 자세에서 원고를 양면 단행본처럼 감상"

    const val LAB_GEMINI_NANO = "Gemini Nano 온디바이스 보조"
    const val LAB_GEMINI_NANO_READY = "Android AICore 감지됨 · 오프라인 단발 요약 · 다듬기 연동"
    const val LAB_GEMINI_NANO_UNAVAILABLE = "이 기기에서 Android AICore 미감지 · 지원 기기에서 자동 활성"
    const val LAB_OFFLINE_TTS = "오프라인 리허설 보이스 프리셋"
    const val LAB_OFFLINE_TTS_SUB = "대사 리허설에 화자별 음정 · 속도 프로필 적용"
    const val LAB_BYOK_AI = "외부 모델 연결 (BYOK)"
    const val LAB_BYOK_AI_SUB = "장편 일관성 점검용 개인 열쇠 직접 연결"
    const val CAT_SUPPORT_SUB = "휴지통 · 도움말 · 안내 다시 보기"

    const val PORTRAIT_AMBIENT_BLUR = "초상 앰비언트 블러"
    const val PORTRAIT_AMBIENT_BLUR_SUB = "인물 카드 초상 뒤 은은한 배경 흐림 효과"
    const val MINI_RAIL_SIDE = "레일 · 패널 위치"
    const val SIDE_LEFT = "좌측"
    const val SIDE_RIGHT = "우측"
    const val PROFILE_TABS = "인물 카드 탭 구성"
    const val PROFILE_TABS_SUB = "기본 탭 프리셋 · 모듈형 탭 추가 및 순서"
    const val PRESET_STANDARD = "표준 창작"
    const val PRESET_MODERN = "현대극 · 드라마"
    const val PRESET_GAME_VN = "게임 · VN"
    const val PRESET_MINIMAL = "미니멀"
}
