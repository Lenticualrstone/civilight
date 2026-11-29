package io.github.lenticualrstone.civilight.ui.feature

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
 * (0.8.1) Offline neural voice bridge implemented in `:app` via Sherpa-ONNX v2.0.3 native engine:
 * - Korean VITS Neural TTS (`vits-mimic3-ko_KO-kss_low`)
 * - Korean Zipformer Offline ASR (`sherpa-onnx-zipformer-korean-2024-06-24`)
 */
interface StudioVoiceBridge {
    val neuralTtsReady: Boolean get() = false
    val offlineAsrReady: Boolean get() = false

    /** Synthesizes natural Korean speech offline via Sherpa-ONNX VITS. Returns null to fall back to Android TTS. */
    suspend fun synthesizeKorean(text: String, speed: Float = 1.0f): SynthesizedAudio? = null

    /** Transcribes a local recorded audio file (M4A/AAC/WAV/OGG) into Korean text offline via Sherpa-ONNX Zipformer. */
    suspend fun transcribeAudio(file: File): String? = null

    companion object {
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
