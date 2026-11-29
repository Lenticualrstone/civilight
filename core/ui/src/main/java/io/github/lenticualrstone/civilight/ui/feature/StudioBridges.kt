package io.github.lenticualrstone.civilight.ui.feature

import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import java.io.File

/**
 * (0.8.1) Rewriting styles for on-device ML Kit GenAI Rewriting (Gemini Nano).
 */
enum class PolishMode(val label: String) {
    REPHRASE("자연스럽게 다듬기"),
    ELABORATE("묘사 풍부하게"),
    SHORTEN("간결하게 압축"),
}

/**
 * (0.8.1) Result of an on-device AI summary or polish operation.
 */
data class AiTextResult(
    val text: String,
    val engineLabel: String,
    val usedOnDeviceModel: Boolean,
)

/**
 * (0.8.1) On-device AI bridge implemented in `:app` using official Google ML Kit GenAI
 * (Gemini Nano Summarization + Rewriting) and ML Kit Subject Segmentation (character cutout).
 * Default [NoOp] keeps pure JVM unit tests completely isolated from native / Play Services bindings.
 */
interface StudioAiBridge {
    /** Whether Android AICore / ML Kit GenAI on-device model is available or downloadable on this device. */
    suspend fun isGenAiReady(): Boolean = false

    /** Summarizes a scene/episode manuscript using ML Kit GenAI Summarization (with safe local extractive fallback). */
    suspend fun summarizeScene(title: String, plainScript: String): AiTextResult

    /** Polishes a dialogue or narration passage using ML Kit GenAI Rewriting (with safe null fallback if unavailable). */
    suspend fun polishPassage(text: String, mode: PolishMode = PolishMode.REPHRASE): AiTextResult?

    /** Removes image background using ML Kit Subject Segmentation and returns a transparent PNG byte array. */
    suspend fun cutoutSubject(imageBytes: ByteArray): ByteArray?

    companion object {
        val NoOp: StudioAiBridge = object : StudioAiBridge {
            override suspend fun summarizeScene(title: String, plainScript: String): AiTextResult {
                val lines = plainScript.lineSequence().map { it.trim() }.filter { it.isNotEmpty() }.take(3).joinToString("\n")
                return AiTextResult(
                    text = lines.ifBlank { "요약할 본문이 아직 없음" },
                    engineLabel = "로컬 요약",
                    usedOnDeviceModel = false,
                )
            }

            override suspend fun polishPassage(text: String, mode: PolishMode): AiTextResult? = null
            override suspend fun cutoutSubject(imageBytes: ByteArray): ByteArray? = null
        }
    }
}

/**
 * (0.8.1) Synthesized mono float PCM audio returned by Sherpa-ONNX offline neural Korean TTS.
 */
class SynthesizedAudio(
    val samples: FloatArray,
    val sampleRate: Int,
)

/**
 * (0.8.4) Available TTS engines / downloadable offline neural voice packs.
 */
enum class TtsModelId {
    SYSTEM,
    SUPERTONIC_3,
    SUPERTONIC_2,
    MIMIC3_KSS,
}

/**
 * (0.8.4) Metadata and user-facing pros/highlights for one TTS engine in the TTS Model Manager.
 */
data class TtsModelInfo(
    val id: TtsModelId,
    val name: String,
    val subtitle: String,
    val highlights: List<String>,
    val downloadSizeMb: Int,
    val speakerCount: Int,
    val speakerSummary: String,
    val recommended: Boolean = false,
)

/** (0.8.4) Live download / extraction state for the TTS Model Manager. */
sealed interface TtsDownloadState {
    data object Idle : TtsDownloadState
    data class Active(
        val modelId: TtsModelId,
        val downloadedBytes: Long,
        val totalBytes: Long,
        val extracting: Boolean = false,
    ) : TtsDownloadState {
        val progress: Float
            get() = if (extracting) 1f else if (totalBytes > 0L) (downloadedBytes.toFloat() / totalBytes.toFloat()).coerceIn(0f, 1f) else 0f
    }

    data class Error(val modelId: TtsModelId, val message: String) : TtsDownloadState
}

/** (0.8.4) Snapshot of downloadable/installed TTS models and the currently selected engine. */
data class TtsCatalogState(
    val models: List<TtsModelInfo> = DefaultTtsCatalog.models,
    val installedIds: Set<TtsModelId> = setOf(TtsModelId.SYSTEM),
    val installedSizeBytes: Map<TtsModelId, Long> = emptyMap(),
    val activeModelId: TtsModelId = TtsModelId.SYSTEM,
    val download: TtsDownloadState = TtsDownloadState.Idle,
) {
    val activeModel: TtsModelInfo
        get() = models.firstOrNull { it.id == activeModelId } ?: models.first()

    val totalInstalledBytes: Long
        get() = installedSizeBytes.values.sum()
}

/** Default model catalog shared by UI & NoOp bridge. */
object DefaultTtsCatalog {
    val models: List<TtsModelInfo> = listOf(
        TtsModelInfo(
            id = TtsModelId.SYSTEM,
            name = "기기 기본 TTS",
            subtitle = "안드로이드 내장 음성 엔진 · 설치 즉시 사용",
            highlights = listOf(
                "추가 다운로드 없이 0 MB로 즉시 동작",
                "가장 빠른 반응 속도 · 배터리 소모 최소",
                "기계적인 톤이라 몰입형 대사 리허설에는 제한적",
            ),
            downloadSizeMb = 0,
            speakerCount = 1,
            speakerSummary = "기기 기본 1화자",
        ),
        TtsModelInfo(
            id = TtsModelId.SUPERTONIC_3,
            name = "Supertonic 3 다화자",
            subtitle = "44.1 kHz 고음질 · 한국어 포함 31개국어 온디바이스 모델",
            highlights = listOf(
                "여성 5종 · 남성 5종(총 10화자)으로 캐릭터별 목소리 자동 분리",
                "44.1 kHz 고음질 · 자연스러운 한국어 억양과 호흡 처리",
                "일본어 · 영어 등 외래어 대사 혼용에도 안정적인 발음",
            ),
            downloadSizeMb = 122,
            speakerCount = 10,
            speakerSummary = "10화자 · 남 5 / 여 5",
            recommended = true,
        ),
        TtsModelInfo(
            id = TtsModelId.SUPERTONIC_2,
            name = "Supertonic 2 경량 다화자",
            subtitle = "44.1 kHz 한국어 중심 5개국어 경량 다화자 모델",
            highlights = listOf(
                "80 MB 가벼운 용량으로 남 5 / 여 5 총 10화자 지원",
                "한국어 · 영어 중심 대사를 빠르게 생성하는 경량 모델",
                "저장 공간이 빠듯할 때 추천하는 다화자 대안",
            ),
            downloadSizeMb = 80,
            speakerCount = 10,
            speakerSummary = "10화자 · 남 5 / 여 5",
        ),
        TtsModelInfo(
            id = TtsModelId.MIMIC3_KSS,
            name = "Mimic3 KSS 낭독체",
            subtitle = "단일 여성 화자 · 차분한 오프라인 한국어 VITS",
            highlights = listOf(
                "63 MB로 신경망 모델 중 가장 가벼운 용량",
                "차분하고 일정한 여성 낭독 톤 · 지문 및 나레이션 검수에 적합",
                "단일 화자 모델이라 남녀 대화 구분에는 제한적",
            ),
            downloadSizeMb = 63,
            speakerCount = 1,
            speakerSummary = "단일 여성 화자",
        ),
    )
}

/**
 * (0.8.4) On-device voice bridge implemented in `:app`:
 * - On-demand downloadable Sherpa-ONNX v2.0.3 offline neural Korean TTS (`Supertonic 3`, `Supertonic 2`, `Mimic3 KSS`)
 * - Native Android on-device `SpeechRecognizer` STT (zero bundled ASR weight)
 */
interface StudioVoiceBridge {
    val neuralTtsReady: Boolean get() = false
    val offlineAsrReady: Boolean get() = false
    val activeSpeakerCount: Int get() = 1
    val ttsCatalog: StateFlow<TtsCatalogState> get() = NOOP_CATALOG

    /** Synthesizes natural Korean speech offline via the active neural TTS model. Returns null to fall back to Android TTS. */
    suspend fun synthesizeKorean(text: String, speed: Float = 1.0f, speakerId: Int = 0): SynthesizedAudio? = null

    /** Synthesizes a short preview line using a specific installed model without changing playback settings. */
    suspend fun previewTtsModel(id: TtsModelId, speakerId: Int = 0): SynthesizedAudio? = null

    /** Selects an already-installed TTS model (or [TtsModelId.SYSTEM]). */
    fun selectTtsModel(id: TtsModelId) = Unit

    /** Downloads and installs a neural TTS model pack on demand. */
    fun downloadTtsModel(id: TtsModelId) = Unit

    /** Cancels an active TTS download if one is running. */
    fun cancelTtsDownload() = Unit

    /** Deletes an installed neural TTS model pack from internal storage to free space. */
    fun deleteTtsModel(id: TtsModelId) = Unit

    /** Transcribes a local recorded audio file into Korean text using Android on-device speech recognition (API 33+). */
    suspend fun transcribeAudio(file: File): String? = null

    companion object {
        private val NOOP_CATALOG = MutableStateFlow(TtsCatalogState())
        val NoOp: StudioVoiceBridge = object : StudioVoiceBridge {}
    }
}

/**
 * (0.8.1) One entry from the bundled 365,013-entry offline Korean dictionary & synonym SQLite DB.
 */
data class KoreanDictEntry(
    val word: String,
    val pos: String,
    val hanja: String,
    val definition: String,
    val gloss: String,
    val synonyms: List<String>,
)

/**
 * (0.8.1) Offline Korean literary dictionary & synonym lookup bridge (`app/src/main/assets/korean_dict.db`).
 */
interface StudioDictionaryBridge {
    val available: Boolean get() = false

    /** Searches headwords (exact + prefix + synonym match) off the main thread in < 5 ms. */
    suspend fun lookup(query: String, limit: Int = 24): List<KoreanDictEntry> = emptyList()

    companion object {
        val NoOp: StudioDictionaryBridge = object : StudioDictionaryBridge {}
    }
}
