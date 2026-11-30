package io.github.lenticualrstone.civilight.ui.feature

import java.io.File

/**
 * Image helpers implemented in `:app`: ML Kit Subject Segmentation (gallery cutout). The on-device
 * AI summary and rewrite (Gemini Nano) were removed on 2026-11-30.
 * Default [NoOp] keeps pure JVM unit tests isolated from Play Services bindings.
 */
interface StudioAiBridge {
    /** Removes image background using ML Kit Subject Segmentation and returns a transparent PNG byte array. */
    suspend fun cutoutSubject(imageBytes: ByteArray): ByteArray? = null

    companion object {
        val NoOp: StudioAiBridge = object : StudioAiBridge {}
    }
}

/**
 * Speech helpers implemented in `:app`. Read-aloud uses the device (Android) TTS directly; the
 * downloadable voice packs were removed on 2026-11-30.
 */
interface StudioVoiceBridge {
    /** True when the platform on-device recognizer can transcribe a saved audio file (API 33+). */
    val offlineAsrReady: Boolean get() = false

    /** Transcribes a local recorded audio file into Korean text using Android on-device speech recognition (API 33+). */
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
