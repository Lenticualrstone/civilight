package io.github.lenticualrstone.civilight.ui.feature

import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlin.math.roundToInt

/**
 * (0.8.4) Downloadable uncensored on-device analytical AI packs (ONNX Runtime).
 */
enum class AnalysisModelId {
    MANUSCRIPT_EMBEDDER,
    ILLUSTRATION_TAGGER,
}

/** Metadata and user-facing highlights for one analytical AI pack. */
data class AnalysisModelInfo(
    val id: AnalysisModelId,
    val name: String,
    val subtitle: String,
    val highlights: List<String>,
    val downloadSizeMb: Int,
    val speedSummary: String,
)

/** Live download state for analytical AI packs. */
sealed interface AnalysisDownloadState {
    data object Idle : AnalysisDownloadState
    data class Active(
        val modelId: AnalysisModelId,
        val downloadedBytes: Long,
        val totalBytes: Long,
        val stepLabel: String = "",
    ) : AnalysisDownloadState {
        val progress: Float
            get() = if (totalBytes > 0L) (downloadedBytes.toFloat() / totalBytes.toFloat()).coerceIn(0f, 1f) else 0f
    }

    data class Error(val modelId: AnalysisModelId, val message: String) : AnalysisDownloadState
}

/** Snapshot of downloadable/installed analytical AI packs. */
data class AnalysisCatalogState(
    val models: List<AnalysisModelInfo> = DefaultAnalysisCatalog.models,
    val installedIds: Set<AnalysisModelId> = emptySet(),
    val installedSizeBytes: Map<AnalysisModelId, Long> = emptyMap(),
    val download: AnalysisDownloadState = AnalysisDownloadState.Idle,
) {
    val totalInstalledBytes: Long get() = installedSizeBytes.values.sum()
}

object DefaultAnalysisCatalog {
    val models: List<AnalysisModelInfo> = listOf(
        AnalysisModelInfo(
            id = AnalysisModelId.MANUSCRIPT_EMBEDDER,
            name = "원고 의미 · 텐션 분석",
            subtitle = "multilingual-e5-small (INT8 ONNX) · 100% 무검열 한국어 의미 분석",
            highlights = listOf(
                "씬별 감정 · 긴장도(고요 · 일상 · 친밀 · 긴장 · 갈등 · 절정) 텐션 곡선 시각화",
                "키워드가 달라도 비슷한 과거 씬 · 복선을 의미 기반으로 즉시 검색",
                "외부 전송 · 검열 필터 없이 기기 안에서 0.05~0.2초 만에 분석",
            ),
            downloadSizeMb = 129,
            speedSummary = "씬당 ~0.1초",
        ),
        AnalysisModelInfo(
            id = AnalysisModelId.ILLUSTRATION_TAGGER,
            name = "일러스트 외형 · 체형 분석",
            subtitle = "WD Tagger v3 (ONNX) · 서브컬처 일러스트 전용 외형/신체 추정",
            highlights = listOf(
                "캐릭터 일러스트에서 머리색 · 눈색 · 인상 · 체형 태그 자동 추출",
                "키(cm)와 결합해 추정 쓰리사이즈(B/W/H) · 컵 사이즈 초안 산출",
                "잘리거나 의상에 가려진 부위는 억지 추정 없이 자동으로 '측정 불가' 표시",
            ),
            downloadSizeMb = 361,
            speedSummary = "이미지당 ~0.3초",
        ),
    )
}

/**
 * One estimated body measurement. When cropped out, occluded, or not applicable,
 * [value] is null and [displayText] renders `측정 불가` with the reason.
 */
data class MeasuredValue(
    val value: String?,
    val unavailableReason: String? = null,
) {
    val isMeasured: Boolean get() = value != null
    val displayText: String
        get() = value ?: if (unavailableReason.isNullOrBlank()) "측정 불가" else "측정 불가 ($unavailableReason)"
}

/** Full output of on-device character illustration analysis. */
data class IllustrationAnalysisResult(
    val framingLabel: String,
    val heightUsedCm: Int,
    val heightWasEstimated: Boolean,
    val bust: MeasuredValue,
    val cup: MeasuredValue,
    val waist: MeasuredValue,
    val hips: MeasuredValue,
    val hairTags: List<String>,
    val eyeTags: List<String>,
    val bodyTags: List<String>,
    val moodTags: List<String>,
    val summaryLine: String,
    val rawTopTags: List<Pair<String, Float>>,
)

/** One passage/scene's analyzed emotion & tension point. */
data class SceneEmotionPoint(
    val index: Int,
    val label: String,
    val excerpt: String,
    val dominantEmotion: String,
    val tensionScore: Float,
)

/** One semantic search match across scenes/passages. */
data class SemanticMatch(
    val id: String,
    val title: String,
    val excerpt: String,
    val score: Float,
)

/** Zero-MB rule & lexicon style report (always available offline). */
data class ManuscriptStyleReport(
    val dialogueCount: Int,
    val narrationCount: Int,
    val dialogueRatioPercent: Int,
    val speakerShares: List<Pair<String, Int>>,
    val repeatedEndings: List<Pair<String, Int>>,
    val repeatedWords: List<Pair<String, Int>>,
    val avgDialogueLength: Int,
)

/**
 * (0.8.4) On-device analytical AI bridge implemented in `:app` using ONNX Runtime.
 */
interface StudioAnalysisBridge {
    val analysisCatalog: StateFlow<AnalysisCatalogState> get() = NOOP_CATALOG

    val manuscriptAnalysisReady: Boolean
        get() = AnalysisModelId.MANUSCRIPT_EMBEDDER in analysisCatalog.value.installedIds

    val illustrationAnalysisReady: Boolean
        get() = AnalysisModelId.ILLUSTRATION_TAGGER in analysisCatalog.value.installedIds

    fun downloadAnalysisModel(id: AnalysisModelId) = Unit
    fun cancelAnalysisDownload() = Unit
    fun deleteAnalysisModel(id: AnalysisModelId) = Unit

    /** Analyzes a character illustration and returns partial/full body estimates + appearance tags. */
    suspend fun analyzeIllustration(imageBytes: ByteArray, heightCm: Int? = null): IllustrationAnalysisResult? = null

    /** Computes emotion/tension scores for ordered passages (`id` to `text`). */
    suspend fun analyzeManuscriptEmotions(passages: List<Pair<String, String>>): List<SceneEmotionPoint> = emptyList()

    /** Semantic similarity search across passages (`Triple(id, title, text)`). */
    suspend fun searchSemantically(
        query: String,
        passages: List<Triple<String, String, String>>,
        topK: Int = 6,
    ): List<SemanticMatch> = emptyList()

    companion object {
        private val NOOP_CATALOG = MutableStateFlow(AnalysisCatalogState())
        val NoOp: StudioAnalysisBridge = object : StudioAnalysisBridge {}
    }
}

/**
 * Pure JVM body-measurement and appearance estimator driven by WD Tagger v3 probabilities.
 * Explicitly excludes cropped, occluded, or uncertain regions as `측정 불가` instead of guessing.
 */
object IllustrationBodyEstimator {
    fun estimate(tagScores: Map<String, Float>, heightCm: Int?): IllustrationAnalysisResult {
        fun s(tag: String): Float = tagScores[tag] ?: 0f

        val isMaleFocus = s("male_focus") >= 0.50f || (s("1boy") >= 0.55f && s("1girl") < 0.35f)
        val fullBody = s("full_body")
        val cowboyShot = s("cowboy_shot")
        val upperBody = s("upper_body")
        val portrait = maxOf(s("portrait"), s("close-up"))

        val bustScores = listOf(
            "flat_chest" to s("flat_chest"),
            "small_breasts" to s("small_breasts"),
            "medium_breasts" to s("medium_breasts"),
            "large_breasts" to s("large_breasts"),
            "huge_breasts" to s("huge_breasts"),
            "gigantic_breasts" to s("gigantic_breasts"),
        )
        val maxBustTier = bustScores.maxOf { it.second }
        val breastsGeneral = s("breasts")
        val hasChestEvidence = maxBustTier >= 0.22f || breastsGeneral >= 0.35f
        val hasLowerEvidence = fullBody >= 0.30f || cowboyShot >= 0.30f || s("wide_hips") >= 0.30f || s("thick_thighs") >= 0.30f
        val hasTorsoEvidence = fullBody >= 0.25f || cowboyShot >= 0.25f || upperBody >= 0.35f || s("narrow_waist") >= 0.25f || hasChestEvidence

        val heavyOcclusion = maxOf(s("cloak"), s("blanket"), s("robe"), s("oversized_clothes")) >= 0.48f
        val coatOcclusion = maxOf(s("coat"), s("cape"), s("towel")) >= 0.55f

        val isFaceOnlyCut = portrait >= 0.45f && !hasTorsoEvidence && !hasLowerEvidence
        val framingLabel = when {
            fullBody >= 0.40f -> "전신"
            cowboyShot >= 0.35f -> "반신 · 무릎 위"
            upperBody >= 0.35f -> "상반신"
            isFaceOnlyCut -> "얼굴 중심"
            hasTorsoEvidence -> "상반신 추정"
            else -> "구도 불분명"
        }

        val resolvedHeight = (heightCm?.coerceIn(120, 220)) ?: when {
            isMaleFocus -> if (s("muscular") >= 0.40f) 182 else 176
            s("petite") >= 0.35f -> 153
            s("curvy") >= 0.40f || s("large_breasts") >= 0.50f -> 165
            else -> 162
        }
        val heightWasEstimated = heightCm == null

        // Build factor (-1 = petite/slender, +1 = plump/muscular)
        val buildOffset = (s("plump") * 1.4f + s("curvy") * 0.6f + s("muscular") * 0.8f) -
            (s("petite") * 1.0f + s("narrow_waist") * 0.6f)

        // 1. Bust & Cup
        val bust: MeasuredValue
        val cup: MeasuredValue
        when {
            isFaceOnlyCut -> {
                bust = MeasuredValue(null, "얼굴 중심 컷")
                cup = MeasuredValue(null, "얼굴 중심 컷")
            }
            isMaleFocus -> {
                cup = MeasuredValue(null, "남성 캐릭터")
                bust = if (!hasTorsoEvidence) {
                    MeasuredValue(null, "상반신 미노출")
                } else if (heavyOcclusion) {
                    MeasuredValue(null, "의상 가림")
                } else {
                    val chest = (resolvedHeight * (0.535f + buildOffset * 0.025f)).roundToInt().coerceIn(76, 128)
                    MeasuredValue("약 ${chest} cm")
                }
            }
            !hasChestEvidence && (heavyOcclusion || coatOcclusion) -> {
                bust = MeasuredValue(null, "의상 가림")
                cup = MeasuredValue(null, "의상 가림")
            }
            !hasChestEvidence -> {
                bust = MeasuredValue(null, "윤곽 불분명")
                cup = MeasuredValue(null, "윤곽 불분명")
            }
            else -> {
                // Weighted cup differential (cm above underbust) across the 6 Danbooru bust tiers.
                val tierDiffs = listOf(
                    "flat_chest" to 8.0f,
                    "small_breasts" to 11.5f,
                    "medium_breasts" to 16.0f,
                    "large_breasts" to 21.0f,
                    "huge_breasts" to 26.5f,
                    "gigantic_breasts" to 31.5f,
                )
                var wSum = 0f
                var diffAcc = 0f
                for ((tag, diff) in tierDiffs) {
                    val w = s(tag).takeIf { it >= 0.12f } ?: 0f
                    wSum += w
                    diffAcc += w * diff
                }
                val cupDiff = if (wSum > 0f) diffAcc / wSum else 15.5f
                val underbust = (resolvedHeight * (0.432f + buildOffset * 0.014f)).coerceIn(62f, 92f)
                val bustCm = (underbust + cupDiff).roundToInt().coerceIn(70, 128)
                val cupLetter = cupLetterFromDiff(cupDiff)
                bust = MeasuredValue("약 ${bustCm} cm")
                cup = MeasuredValue("약 ${cupLetter}컵")
            }
        }

        // 2. Waist
        val waistVisible = !isFaceOnlyCut && (fullBody >= 0.28f || cowboyShot >= 0.28f || s("narrow_waist") >= 0.28f || (upperBody >= 0.45f && !coatOcclusion))
        val waist: MeasuredValue = when {
            isFaceOnlyCut -> MeasuredValue(null, "상반신 미노출")
            heavyOcclusion || coatOcclusion -> MeasuredValue(null, "의상 가림")
            !waistVisible -> MeasuredValue(null, "프레임 밖")
            else -> {
                val baseRatio = if (isMaleFocus) 0.435f else 0.365f
                val waistCm = (resolvedHeight * (baseRatio + buildOffset * 0.022f - s("narrow_waist") * 0.018f))
                    .roundToInt()
                    .coerceIn(48, 108)
                MeasuredValue("약 ${waistCm} cm")
            }
        }

        // 3. Hips
        val hips: MeasuredValue = when {
            isFaceOnlyCut -> MeasuredValue(null, "하반신 미노출")
            !hasLowerEvidence -> MeasuredValue(null, "하반신 미노출")
            heavyOcclusion && s("wide_hips") < 0.30f && s("thick_thighs") < 0.30f -> MeasuredValue(null, "의상 가림")
            else -> {
                val baseRatio = if (isMaleFocus) 0.515f else 0.535f
                val hipBoost = s("wide_hips") * 0.032f + s("thick_thighs") * 0.020f + s("curvy") * 0.018f
                val hipsCm = (resolvedHeight * (baseRatio + buildOffset * 0.016f + hipBoost))
                    .roundToInt()
                    .coerceIn(74, 124)
                MeasuredValue("약 ${hipsCm} cm")
            }
        }

        val hairTags = mapKoreanTags(tagScores, HAIR_TAG_MAP)
        val eyeTags = mapKoreanTags(tagScores, EYE_TAG_MAP)
        val bodyTags = mapKoreanTags(tagScores, BODY_TAG_MAP)
        val moodTags = mapKoreanTags(tagScores, MOOD_TAG_MAP)

        val parts = buildList {
            if (bust.isMeasured) add("B ${bust.value!!.removePrefix("약 ").removeSuffix(" cm")}")
            if (waist.isMeasured) add("W ${waist.value!!.removePrefix("약 ").removeSuffix(" cm")}")
            if (hips.isMeasured) add("H ${hips.value!!.removePrefix("약 ").removeSuffix(" cm")}")
        }
        val summaryLine = when {
            parts.isEmpty() -> "신체 치수 측정 불가 ($framingLabel)"
            cup.isMeasured -> "${parts.joinToString(" · ")} (${cup.value})"
            else -> parts.joinToString(" · ")
        }

        val rawTop = tagScores.entries
            .filter { it.value >= 0.35f }
            .sortedByDescending { it.value }
            .take(12)
            .map { it.key to it.value }

        return IllustrationAnalysisResult(
            framingLabel = framingLabel,
            heightUsedCm = resolvedHeight,
            heightWasEstimated = heightWasEstimated,
            bust = bust,
            cup = cup,
            waist = waist,
            hips = hips,
            hairTags = hairTags,
            eyeTags = eyeTags,
            bodyTags = bodyTags,
            moodTags = moodTags,
            summaryLine = summaryLine,
            rawTopTags = rawTop,
        )
    }

    private fun cupLetterFromDiff(diffCm: Float): String = when {
        diffCm < 9.0f -> "AA"
        diffCm < 11.5f -> "A"
        diffCm < 14.0f -> "B"
        diffCm < 16.5f -> "C"
        diffCm < 19.0f -> "D"
        diffCm < 21.5f -> "E"
        diffCm < 24.0f -> "F"
        diffCm < 26.5f -> "G"
        diffCm < 29.0f -> "H"
        else -> "I+"
    }

    private fun mapKoreanTags(scores: Map<String, Float>, mapping: List<Pair<String, String>>): List<String> =
        mapping.mapNotNull { (tag, ko) ->
            val p = scores[tag] ?: 0f
            if (p >= 0.38f) ko to p else null
        }.sortedByDescending { it.second }.map { it.first }.distinct().take(5)

    private val HAIR_TAG_MAP = listOf(
        "black_hair" to "흑발", "white_hair" to "백발", "silver_hair" to "은발", "grey_hair" to "회발",
        "blonde_hair" to "금발", "brown_hair" to "갈발", "red_hair" to "적발", "pink_hair" to "분홍 머리",
        "blue_hair" to "청발", "purple_hair" to "보라 머리", "green_hair" to "녹발", "orange_hair" to "주황 머리",
        "long_hair" to "장발", "short_hair" to "단발", "medium_hair" to "중단발", "very_long_hair" to "초장발",
        "twintails" to "트윈테일", "ponytail" to "포니테일", "braid" to "땋은 머리", "bob_cut" to "보브컷",
    )

    private val EYE_TAG_MAP = listOf(
        "red_eyes" to "적안", "blue_eyes" to "청안", "green_eyes" to "녹안", "yellow_eyes" to "금안",
        "purple_eyes" to "자안", "brown_eyes" to "갈안", "black_eyes" to "흑안", "grey_eyes" to "회안",
        "pink_eyes" to "분홍 눈", "orange_eyes" to "호박색 눈", "heterochromia" to "오드아이",
        "tsurime" to "날카로운 눈매", "tareme" to "처진 눈매",
    )

    private val BODY_TAG_MAP = listOf(
        "petite" to "아담한 체형", "narrow_waist" to "잘록한 허리", "curvy" to "글래머러스",
        "wide_hips" to "넓은 골반", "thick_thighs" to "탄탄한 허벅지", "plump" to "통통한 체형",
        "muscular" to "근육질", "tall" to "장신 인상",
    )

    private val MOOD_TAG_MAP = listOf(
        "smile" to "미소", "blush" to "홍조", "serious" to "진지함", "expressionless" to "무표정",
        "smirk" to "비웃음 · 여유", "sad" to "우울 · 애수", "angry" to "분노", "shy" to "수줍음",
        "glasses" to "안경", "school_uniform" to "교복", "dress" to "드레스", "suit" to "정장",
    )
}

/**
 * Pure 0-MB Korean manuscript style & dialogue analyzer (always available offline without model downloads).
 */
object ManuscriptStyleAnalyzer {
    fun analyze(dialogues: List<Pair<String, String>>, narrations: List<String>): ManuscriptStyleReport {
        val total = (dialogues.size + narrations.size).coerceAtLeast(1)
        val dialogueRatio = ((dialogues.size * 100f) / total).roundToInt()

        val speakerCounts = mutableMapOf<String, Int>()
        var dialogueChars = 0
        for ((speaker, text) in dialogues) {
            val name = speaker.trim().ifEmpty { "화자 미지정" }
            speakerCounts[name] = (speakerCounts[name] ?: 0) + 1
            dialogueChars += text.trim().length
        }
        val speakerShares = speakerCounts.entries
            .sortedByDescending { it.value }
            .take(6)
            .map { it.key to it.value }

        val endingCounts = mutableMapOf<String, Int>()
        for (line in narrations) {
            for (sentence in line.split('.', '!', '?', '\n')) {
                val trimmed = sentence.trim()
                if (trimmed.length >= 4) {
                    val tail = trimmed.takeLast(2)
                    if (tail.all { it in '\uAC00'..'\uD7A3' }) {
                        endingCounts[tail] = (endingCounts[tail] ?: 0) + 1
                    }
                }
            }
        }
        val repeatedEndings = endingCounts.entries
            .filter { it.value >= 3 }
            .sortedByDescending { it.value }
            .take(5)
            .map { "~${it.key}" to it.value }

        val wordCounts = mutableMapOf<String, Int>()
        val tokenRegex = Regex("""[\uAC00-\uD7A3]{2,}""")
        val allText = dialogues.map { it.second } + narrations
        for (line in allText) {
            for (m in tokenRegex.findAll(line)) {
                val w = m.value
                if (w !in STOPWORDS) {
                    wordCounts[w] = (wordCounts[w] ?: 0) + 1
                }
            }
        }
        val repeatedWords = wordCounts.entries
            .filter { it.value >= 4 }
            .sortedByDescending { it.value }
            .take(6)
            .map { it.key to it.value }

        val avgDialogue = if (dialogues.isEmpty()) 0 else (dialogueChars / dialogues.size)
        return ManuscriptStyleReport(
            dialogueCount = dialogues.size,
            narrationCount = narrations.size,
            dialogueRatioPercent = dialogueRatio,
            speakerShares = speakerShares,
            repeatedEndings = repeatedEndings,
            repeatedWords = repeatedWords,
            avgDialogueLength = avgDialogue,
        )
    }

    private val STOPWORDS = setOf(
        "그녀는", "그는", "나는", "내가", "그가", "그녀가", "그리고", "하지만", "그러나", "그래서",
        "있었다", "없었다", "것이다", "했다", "말했다", "되었다", "그렇게", "조금", "다시", "지금",
    )
}
