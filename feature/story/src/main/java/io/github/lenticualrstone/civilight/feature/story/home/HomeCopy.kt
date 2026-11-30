package io.github.lenticualrstone.civilight.feature.story.home

/** Copy of 프로젝트 홈 (STO-01, board `Home`). */
object HomeCopy {
    /** The head names the project only (QA U-06); the back button is icon only (DS-70 A13, `서재로`). */

    /** Accessibility name of the head's back button (DS-70 A13: back leads to the 서재). */
    const val BACK_TO_LIBRARY = "서재로"

    const val STAT_TODAY = "오늘 쓴 글자"
    const val STAT_CAST = "인물"

    const val RESUME = "이어 쓰기"
    const val WORK = "작업"

    const val SHORTCUT_STORY = "스토리"
    const val SHORTCUT_MARKS = "할 일 · 복선"
    const val SHORTCUT_CAST = "인물"
    const val SHORTCUT_WORLD = "세계"
    const val SHORTCUT_MAP = "지도"
    const val SHORTCUT_TIMELINE = "연표"
    const val SHORTCUT_CANVAS = "캔버스"
    const val SHORTCUT_GALLERY = "갤러리"
    const val SHORTCUT_PAGES = "페이지"
    const val SHORTCUT_CHECKS = "점검 센터"
    const val SHORTCUT_SETTINGS = "설정"

    /** 만든 직후 (board `NewReady`, LIB-13 block): `바로 쓰기` + `쓰기`, `목록 닫기`; the head keeps the name (QA U-06). */
    const val QUICK_WRITE = "바로 쓰기"
    const val WRITE = "쓰기"
    const val DISMISS = "목록 닫기"

    /** The head cover's accessibility name (U-08 LIB-83, `[PROPOSED]`): a cover shown, or the initial-letter card. */
    const val COVER_CHANGE = "표지 이미지 · 바꾸기"
    const val COVER_PICK = "표지 이미지 · 고르기"

    /** The immersive head's meta line: `연재 장편 · 에피소드 10개 · 최신 1-7 씬 3`. */
    const val META_SEPARATOR = " · "
    const val META_LATEST = "최신"
    fun metaCount(levelName: String, n: Int): String = "$levelName ${n}개"
    fun metaLatest(sceneRef: String): String = "$META_LATEST $sceneRef"

    // (2026-11-30) Dashboard.
    const val ONE_LINER = "한 줄 소개"
    const val FACT_RATING = "등급"
    const val FACT_STRUCTURE = "구조"
    const val FACT_TIME = "시간"
    const val TIME_YEAR = "연도만"
    const val TIME_CALENDAR = "세계 달력"
    const val TIME_NONE = "시간 없이"
    const val STORY = "스토리"
    const val ADD_SCENE = "+ 씬"
    const val ADD_EPISODE = "+ 화"
    const val WHOLE_STRUCTURE = "전체 구조"
    const val EPISODE_MENU = "메뉴"
    const val MARKS_ALL = "전체"
    const val RECENT = "최근 고친 항목"
    const val RECENT_CHARACTER = "인물"
    const val RECENT_TERM = "용어"
    const val RECENT_PLACE = "장소"
    const val SHORTCUTS = "바로 가기"
    const val NAME = "이름"
    const val SAVE = "저장"

    /** Head `⋯`. */
    const val MENU = "메뉴"
    const val MENU_HIDE = "프로젝트 숨기기"

    /** A hidden project's head `⋯`: as the 숨긴 프로젝트 group's row says it (LIB-31 `숨김 풀기`). */
    const val MENU_UNHIDE = "숨김 풀기"
    const val MENU_EXPORT = "내보내기"
    const val MENU_BACKUP = "백업"
    const val MENU_TRASH = "휴지통"
    const val MENU_SETTINGS = "프로젝트 설정 전체"

    /** `프로젝트 숨기기` refused: the device has no secure lock screen (as the 서재 says it, LIB-31). */
    const val HIDE_NO_DEVICE_LOCK = "기기 잠금 필요"

    /** Command bar `+` (빠른 추가). */
    const val ADD = "추가"
    const val ADD_TITLE = "빠른 추가"
    const val ADD_SCENE_TILE = "씬"
    const val ADD_CHARACTER = "인물"
    const val ADD_TERM = "용어"
    const val ADD_MEMO = "메모"
    const val ADD_PLACE = "장소"
    const val ADD_FACTION = "국가 · 세력"
    const val ADD_EVENT = "사건"

    /** Untitled episode in compact rows (STO-03). */
    const val NO_TITLE = "—"

    /** (0.2.0, N-41) The `할 일 · 복선` sheet: title, the three filters, the row kinds, `거둘 곳 · 2-5`. */
    const val MARKS_TITLE = "할 일 · 복선"
    const val MARK_OPEN = "열림"
    const val MARK_PAID_OFF = "거둠"
    const val MARK_DONE = "끝냄"
    const val MARK_PLANT = "복선"
    const val MARK_TODO = "할 일"
    const val MARK_PAYOFF_AT = "거둘 곳"
}
