package io.github.lenticualrstone.civilight.unity

/**
 * Authoritative catalog of the 32 Unity URP landscape blocks extracted from `dev/3d`.
 */
data class BiomeSpec(
    val id: String,
    val label: String,
    val category: String,
    val cube: Boolean,
    val accentHex: Long,
    val horizonHex: Long,
    val hint: String = "끌기 · 돌리기 / 두 손가락 · 확대",
)

object BiomeCatalog {
    val all: List<BiomeSpec> = listOf(
        BiomeSpec("coast", "해안", "자연", false, 0xFF1A8AB8, 0xFF06182C),
        BiomeSpec("cave", "크리스탈 동굴", "지하", true, 0xFF4CD4E8, 0xFF0B1424, "짧게 누르기 · 수정 울림·물결 / 끌기 · 돌리기"),
        BiomeSpec("island", "섬", "자연", false, 0xFF18B4A6, 0xFF0A2438),
        BiomeSpec("mountains", "산맥", "자연", false, 0xFF7B93AA, 0xFF162436),
        BiomeSpec("river", "강", "자연", false, 0xFF2E968C, 0xFF142A32),
        BiomeSpec("resort", "휴양지", "인공", false, 0xFF28B8C8, 0xFF16384E),
        BiomeSpec("glacier", "빙하", "자연", false, 0xFF78C0E0, 0xFF0D2034),
        BiomeSpec("snowfield", "빙원", "자연", false, 0xFFAEC8DC, 0xFF1C2C3C),
        BiomeSpec("aquarium", "아쿠아리움", "수중", true, 0xFF1E9EC0, 0xFF062030),
        BiomeSpec("deep", "심해", "수중", true, 0xFF184A7A, 0xFF030C18),
        BiomeSpec("gold", "황금사막", "자연", false, 0xFFD8A85A, 0xFF3E2A18),
        BiomeSpec("black", "검은사막", "자연", false, 0xFF5A5268, 0xFF14121A),
        BiomeSpec("basalt", "주상절리 절벽", "자연", false, 0xFF2EC4B6, 0xFF101C26),
        BiomeSpec("cforest", "크리스탈 숲", "환상", false, 0xFF9C7AE8, 0xFF1A1632, "짧게 누르기 · 수정 울림 / 끌기 · 돌리기"),
        BiomeSpec("coral", "산호초 지대", "수중", true, 0xFFE87461, 0xFF0C3048, "누르기 · 물고기 흩어짐·거품 / 끌기 · 돌리기"),
        BiomeSpec("ruinsO", "폐허 · 자연잠식", "인공", false, 0xFF5C8A52, 0xFF1A261E, "누르기 · 바람 / 끌기 · 돌리기"),
        BiomeSpec("ruinsF", "폐허 · 침수", "인공", false, 0xFF3A7B8E, 0xFF102430),
        BiomeSpec("ruinsS", "폐허 · 초자연", "인공", false, 0xFF8C5AD8, 0xFF161028, "누르기 · 시간 흔들림 / 끌기 · 돌리기"),
        BiomeSpec("rainforest", "열대우림", "자연", false, 0xFF388E4A, 0xFF0E2418, "누르기 · 돌풍과 새 / 물 누르기 · 물결"),
        BiomeSpec("forest", "우거진 숲", "자연", false, 0xFF4E7E42, 0xFF162418, "누르기 · 돌풍 / 끌기 · 돌리기"),
        BiomeSpec("lab", "연구소", "인공", false, 0xFF48A8C0, 0xFF121C24, "누르기 · 실험 서지 / 끌기 · 돌리기"),
        BiomeSpec("uwcave", "수중동굴", "수중", true, 0xFF28A4B8, 0xFF061E2A, "누르기 · 거품 / 바닥 누르기 · 실트"),
        BiomeSpec("cavelake", "동굴 속 깊은 호수", "지하", true, 0xFF2496A4, 0xFF07161E, "물 누르기 · 물결 / 끌기 · 돌리기"),
        BiomeSpec("cyber", "사이버펑크 도시", "인공", false, 0xFFE0489A, 0xFF18102C, "누르기 · 신호 파동·경적 / 끌기 · 돌리기"),
        BiomeSpec("alienS", "외계 바다 · 저층", "외계", true, 0xFF3AD8C4, 0xFF082230, "누르기 · 물고기 흩어짐·거품"),
        BiomeSpec("alienM", "외계 바다 · 중층", "외계", true, 0xFF7A68E8, 0xFF0B1432, "누르기 · 빛 파동 / 끌기 · 돌리기"),
        BiomeSpec("alienD", "외계 바다 · 심층", "외계", true, 0xFF3A5298, 0xFF030714, "누르기 · 빛 파동 (무언가 다가옴)"),
        BiomeSpec("mine", "버려진 광산", "지하", true, 0xFFD49A3A, 0xFF1C140C, "누르기 · 먼지·랜턴 흔들림"),
        BiomeSpec("lava", "용암지대", "자연", false, 0xFFE85A24, 0xFF240E08, "누르기 · 용암 튀김 / 끌기 · 돌리기"),
        BiomeSpec("mesa", "메사 협곡", "자연", false, 0xFFC86C44, 0xFF361C14, "짧게 누르기 · 강은 물결, 바위는 낙석"),
        BiomeSpec("trav", "트래버틴 테라스", "자연", false, 0xFF4EC2C8, 0xFF1E323A, "웅덩이 누르기 · 물결 / 끌기 · 돌리기"),
        BiomeSpec("station", "우주정거장", "외계", true, 0xFF5A98E0, 0xFF050A16, "누르기 · 자세 제어 분사 / 끌기 · 돌리기"),
    )

    val byId: Map<String, BiomeSpec> = all.associateBy { it.id }

    val categories: List<String> = listOf("전체", "자연", "수중", "지하", "인공", "환상", "외계")

    fun find(id: String?): BiomeSpec? = if (id == null) null else byId[id]
}
