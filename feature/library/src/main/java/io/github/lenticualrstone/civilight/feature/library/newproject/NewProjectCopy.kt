package io.github.lenticualrstone.civilight.feature.library.newproject

/** Copy of 새 프로젝트 1/3 … 3/3 (2026-11-30: 이름 › 틀 › 시작 재료; LIB-09 … LIB-12, LIB-14). */
object NewProjectCopy {
    const val SMALL = "새 프로젝트"

    const val TITLE_NAME = "이름"
    const val TITLE_STRUCTURE = "틀"
    /** The time section label on step 2 `틀`. */
    const val TITLE_TIME = "시간"
    const val TITLE_START = "시작 재료"

    const val CANCEL = "취소"
    const val NEXT = "다음"
    const val PREVIOUS = "이전"
    const val CREATE = "만들기"
    /** Step 1: create at once with every later value at its default; off until a name is typed. */
    const val CREATE_WITH_DEFAULTS = "기본값으로 만들기"

    // 1/3
    const val NAME = "이름"
    const val ONE_LINER = "한 줄 소개 (선택)"
    const val ONE_LINER_PLACEHOLDER = "—"
    const val RATING = "수위 등급"
    const val RATING_NOTE = "나중에 바꾸기 가능"

    // 2/3
    const val STRUCTURE_DESC = "단계 이름은 나중에 바꾸기 가능"
    const val STRUCTURE_HOW = "나누는 방법"
    const val PRESET_CHAPTER = "장 › 에피소드 › 씬"
    const val PRESET_CHAPTER_SUB = "길게 이어지는 이야기"
    const val PRESET_ACT = "막 › 씬"
    const val PRESET_ACT_SUB = "짧게 끝나는 이야기"
    const val PRESET_CUSTOM = "직접 정하기"
    const val PRESET_CUSTOM_SUB = "단계 수와 이름을 직접 (최대 4단계)"
    const val PRESET_CUSTOM_SUB_WIDE = "최대 4단계"
    const val PREVIEW = "미리 보기"
    const val PREVIEW_LIVE = "실시간 미리 보기"

    /** The `직접 정하기` editor's add and remove buttons (LIB-10: layout `ED`, copy not in sources). */
    /** While `만들기` runs (DS-47 `DelayedProgress`: shown only after a second). */
    const val WORKING = "만드는 중"

    const val ADD_LEVEL = "단계 추가"
    const val REMOVE_LEVEL = "단계 빼기"

    // 2/3 time
    const val TIME_YEAR = "연도만"
    const val TIME_YEAR_SUB = "예: 1200년"
    const val TIME_CALENDAR = "세계 달력 만들기"
    const val TIME_CALENDAR_SUB = "달 이름 · 한 달의 날 수 · 요일을 직접"
    const val TIME_NONE = "시간 없이"
    const val TIME_NONE_SUB = "연표 끔"
    const val START_YEAR = "이야기가 시작되는 해"
    const val START_YEAR_PLACEHOLDER = "1200"
    const val START_YEAR_HINT = "생일이 있으면 나이 자동 계산"

    // 3/3
    const val PROTAGONIST = "주인공 (선택)"
    const val FIRST_SCENE = "첫 씬 제목 (선택)"
    const val FIRST_SCENE_PLACEHOLDER = "비워 두면 ‘씬 1’"
    const val HIDE = "이 프로젝트 숨기기"
    const val HIDE_SUB = "지문 · PIN으로 열림"
    const val CLOSE = "닫기"

    // 인물 템플릿 at step 3 (CST-61).
    const val TEMPLATE_SECTION = "템플릿"
    const val TEMPLATE_GONE = "◇ 템플릿 없음 · 기본으로"

    /** `템플릿 · 3`. */
    fun templateSection(n: Int): String = "$TEMPLATE_SECTION · $n"
}
