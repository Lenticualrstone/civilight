package io.github.lenticualrstone.civilight.unity

/**
 * Authoritative catalog of the 32 Unity URP landscape blocks extracted from `dev/3d`.
 *
 * The three colours are the web prototype's backdrop, copied from
 * `civilight-unity/Assets/Resources/Biomes/<id>/scene.json` → `environment.skyTop / skyHorizon / ground`
 * (written by `tools/scene-extractor/extract-biomes.mjs`). Keep them in sync when the extractor changes them.
 */
data class BiomeSpec(
    val id: String,
    val label: String,
    val category: String,
    val cube: Boolean,
    /** Prototype sky colours (ARGB): `environment.skyTop`, `skyHorizon`, `ground`. */
    val skyTopHex: Long,
    val skyHorizonHex: Long,
    val groundHex: Long,
    val hint: String = "끌기 · 돌리기 / 두 손가락 · 확대",
)

object BiomeCatalog {
    val all: List<BiomeSpec> = listOf(
        BiomeSpec("coast", "해안", "자연", false, 0xFF06182C, 0xFF2C4762, 0xFF08131F),
        BiomeSpec("cave", "크리스탈 동굴", "지하", true, 0xFF08101C, 0xFF1E2636, 0xFF06080C, "짧게 누르기 · 수정 울림·물결 / 끌기 · 돌리기"),
        BiomeSpec("island", "섬", "자연", false, 0xFF06182C, 0xFF2C4762, 0xFF08131F),
        BiomeSpec("mountains", "산맥", "자연", false, 0xFF0A1A2C, 0xFF3A4E64, 0xFF09121B),
        BiomeSpec("river", "강", "자연", false, 0xFF06182C, 0xFF2C4762, 0xFF08131F),
        BiomeSpec("resort", "휴양지", "인공", false, 0xFF16263F, 0xFF5D5866, 0xFF10131B),
        BiomeSpec("glacier", "빙하", "자연", false, 0xFF1E3F66, 0xFF86A7C8, 0xFF0C1A2A),
        BiomeSpec("snowfield", "빙원", "자연", false, 0xFF3A4654, 0xFF56626F, 0xFF4E5965),
        BiomeSpec("aquarium", "아쿠아리움", "수중", true, 0xFF06182C, 0xFF2C4762, 0xFF08131F),
        BiomeSpec("deep", "심해", "수중", true, 0xFF050C17, 0xFF0F2034, 0xFF04080E),
        BiomeSpec("gold", "황금사막", "자연", false, 0xFF16223C, 0xFF4A3236, 0xFF120D0B),
        BiomeSpec("black", "검은사막", "자연", false, 0xFF8D9AAD, 0xFFCDD4DC, 0xFF7B828B),
        BiomeSpec("basalt", "주상절리 절벽", "자연", false, 0xFF1C2833, 0xFF56636F, 0xFF141A20),
        BiomeSpec("cforest", "크리스탈 숲", "환상", false, 0xFF0A1230, 0xFF46557F, 0xFF081020, "짧게 누르기 · 수정 울림 / 끌기 · 돌리기"),
        BiomeSpec("coral", "산호초 지대", "수중", true, 0xFF06182C, 0xFF2C4762, 0xFF08131F, "누르기 · 물고기 흩어짐·거품 / 끌기 · 돌리기"),
        BiomeSpec("ruinsO", "폐허 · 자연잠식", "인공", false, 0xFF1E3A56, 0xFF93A196, 0xFF161A13, "누르기 · 바람 / 끌기 · 돌리기"),
        BiomeSpec("ruinsF", "폐허 · 침수", "인공", false, 0xFF24323E, 0xFF8E9EA6, 0xFF141A20),
        BiomeSpec("ruinsS", "폐허 · 초자연", "인공", false, 0xFF2C3640, 0xFF64707A, 0xFF161A1E, "누르기 · 시간 흔들림 / 끌기 · 돌리기"),
        BiomeSpec("rainforest", "열대우림", "자연", false, 0xFF16302C, 0xFF7A9682, 0xFF141C10, "누르기 · 돌풍과 새 / 물 누르기 · 물결"),
        BiomeSpec("forest", "우거진 숲", "자연", false, 0xFF141C28, 0xFF4E5048, 0xFF12110C, "누르기 · 돌풍 / 끌기 · 돌리기"),
        BiomeSpec("lab", "연구소", "인공", false, 0xFF2B3B4B, 0xFFA6B2BB, 0xFF17191B, "누르기 · 실험 서지 / 끌기 · 돌리기"),
        BiomeSpec("uwcave", "수중동굴", "수중", true, 0xFF0B1822, 0xFF3A4852, 0xFF0A0D11, "누르기 · 거품 / 바닥 누르기 · 실트"),
        BiomeSpec("cavelake", "동굴 속 깊은 호수", "지하", true, 0xFF081420, 0xFF25313C, 0xFF080B0F, "물 누르기 · 물결 / 끌기 · 돌리기"),
        BiomeSpec("cyber", "사이버펑크 도시", "인공", false, 0xFF0C1F45, 0xFF5872AA, 0xFF0B1019, "누르기 · 신호 파동·경적 / 끌기 · 돌리기"),
        BiomeSpec("alienS", "외계 바다 · 저층", "외계", true, 0xFF0A2E40, 0xFF3B7C90, 0xFF0A1C26, "누르기 · 물고기 흩어짐·거품"),
        BiomeSpec("alienM", "외계 바다 · 중층", "외계", true, 0xFF05161E, 0xFF17414A, 0xFF040C10, "누르기 · 빛 파동 / 끌기 · 돌리기"),
        BiomeSpec("alienD", "외계 바다 · 심층", "외계", true, 0xFF03070C, 0xFF060D14, 0xFF010203, "누르기 · 빛 파동 (무언가 다가옴)"),
        BiomeSpec("mine", "버려진 광산", "지하", true, 0xFF070A10, 0xFF262C37, 0xFF06070A, "누르기 · 먼지·랜턴 흔들림"),
        BiomeSpec("lava", "용암지대", "자연", false, 0xFF1A1530, 0xFF5A3432, 0xFF120A08, "누르기 · 용암 튀김 / 끌기 · 돌리기"),
        BiomeSpec("mesa", "메사 협곡", "자연", false, 0xFF26375E, 0xFF7E5A4C, 0xFF1A120E, "짧게 누르기 · 강은 물결, 바위는 낙석"),
        BiomeSpec("trav", "트래버틴 테라스", "자연", false, 0xFF0F2C4A, 0xFF557595, 0xFF0B1520, "웅덩이 누르기 · 물결 / 끌기 · 돌리기"),
        BiomeSpec("station", "우주정거장", "외계", true, 0xFF000000, 0xFF04070C, 0xFF2C5179, "누르기 · 자세 제어 분사 / 끌기 · 돌리기"),
    )

    val byId: Map<String, BiomeSpec> = all.associateBy { it.id }

    val categories: List<String> = listOf("전체", "자연", "수중", "지하", "인공", "환상", "외계")

    fun find(id: String?): BiomeSpec? = if (id == null) null else byId[id]
}
