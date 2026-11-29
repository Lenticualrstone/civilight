package io.github.lenticualrstone.civilight.studio

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import com.google.mlkit.genai.common.FeatureStatus
import com.google.mlkit.genai.rewriting.RewriterOptions
import com.google.mlkit.genai.rewriting.Rewriting
import com.google.mlkit.genai.rewriting.RewritingRequest
import com.google.mlkit.genai.summarization.Summarization
import com.google.mlkit.genai.summarization.SummarizationRequest
import com.google.mlkit.genai.summarization.SummarizerOptions
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.segmentation.subject.SubjectSegmentation
import com.google.mlkit.vision.segmentation.subject.SubjectSegmenterOptions
import io.github.lenticualrstone.civilight.ui.feature.AiTextResult
import io.github.lenticualrstone.civilight.ui.feature.PolishMode
import io.github.lenticualrstone.civilight.ui.feature.StudioAiBridge
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.guava.await
import kotlinx.coroutines.tasks.await
import kotlinx.coroutines.withContext
import java.io.ByteArrayOutputStream

/**
 * (0.8.1) Official Google ML Kit GenAI (Gemini Nano via Android AICore) & ML Kit Subject Segmentation bridge.
 * - Korean manuscript summarization (`SummarizerOptions.Language.KOREAN`)
 * - Korean literary passage rewriting (`RewriterOptions.Language.KOREAN`)
 * - 1-tap transparent PNG character cutout (`SubjectSegmentation`)
 */
class AndroidStudioAiBridge(
    private val context: Context,
) : StudioAiBridge {

    override suspend fun isGenAiReady(): Boolean = withContext(Dispatchers.Default) {
        runCatching {
            val options = SummarizerOptions.builder(context)
                .setInputType(SummarizerOptions.InputType.CONVERSATION)
                .setOutputType(SummarizerOptions.OutputType.THREE_BULLETS)
                .setLanguage(SummarizerOptions.Language.KOREAN)
                .build()
            val client = Summarization.getClient(options)
            try {
                val status = client.checkFeatureStatus().await()
                status == FeatureStatus.AVAILABLE || status == FeatureStatus.DOWNLOADABLE
            } finally {
                client.close()
            }
        }.getOrDefault(false)
    }

    override suspend fun summarizeScene(title: String, plainScript: String): AiTextResult = withContext(Dispatchers.Default) {
        val trimmed = plainScript.trim()
        if (trimmed.isEmpty()) {
            return@withContext AiTextResult(
                text = "요약할 본문이 아직 없음",
                engineLabel = "로컬 분석",
                usedOnDeviceModel = false,
            )
        }
        // Try official ML Kit GenAI Summarization (Gemini Nano) first
        val mlKitResult = runCatching {
            val options = SummarizerOptions.builder(context)
                .setInputType(SummarizerOptions.InputType.CONVERSATION)
                .setOutputType(SummarizerOptions.OutputType.THREE_BULLETS)
                .setLanguage(SummarizerOptions.Language.KOREAN)
                .setLongInputAutoTruncationEnabled(true)
                .build()
            val client = Summarization.getClient(options)
            try {
                val status = client.checkFeatureStatus().await()
                if (status == FeatureStatus.AVAILABLE) {
                    val req = SummarizationRequest.builder(trimmed).build()
                    val summary = client.runInference(req).await().summary.trim()
                    if (summary.isNotEmpty()) {
                        AiTextResult(
                            text = summary,
                            engineLabel = "Gemini Nano (ML Kit GenAI)",
                            usedOnDeviceModel = true,
                        )
                    } else null
                } else null
            } finally {
                client.close()
            }
        }.getOrNull()

        if (mlKitResult != null) return@withContext mlKitResult

        // Graceful extractive fallback when device lacks AICore / Gemini Nano weights
        val lines = trimmed.lineSequence().map { it.trim() }.filter { it.length >= 4 }.toList()
        val picked = when {
            lines.size <= 3 -> lines
            else -> listOf(lines.first(), lines[lines.size / 2], lines.last()).distinct()
        }
        AiTextResult(
            text = picked.joinToString("\n") { "• ${it.take(90)}" },
            engineLabel = "로컬 핵심 발췌",
            usedOnDeviceModel = false,
        )
    }

    override suspend fun polishPassage(text: String, mode: PolishMode): AiTextResult? = withContext(Dispatchers.Default) {
        val trimmed = text.trim()
        if (trimmed.isEmpty()) return@withContext null
        runCatching {
            val outType = when (mode) {
                PolishMode.REPHRASE -> RewriterOptions.OutputType.REPHRASE
                PolishMode.ELABORATE -> RewriterOptions.OutputType.ELABORATE
                PolishMode.SHORTEN -> RewriterOptions.OutputType.SHORTEN
            }
            val options = RewriterOptions.builder(context)
                .setOutputType(outType)
                .setLanguage(RewriterOptions.Language.KOREAN)
                .build()
            val client = Rewriting.getClient(options)
            try {
                if (client.checkFeatureStatus().await() != FeatureStatus.AVAILABLE) return@runCatching null
                val req = RewritingRequest.builder(trimmed).build()
                val suggestion = client.runInference(req).await().results.firstOrNull()?.text?.trim()
                if (!suggestion.isNullOrEmpty()) {
                    AiTextResult(
                        text = suggestion,
                        engineLabel = "Gemini Nano 다듬기",
                        usedOnDeviceModel = true,
                    )
                } else null
            } finally {
                client.close()
            }
        }.getOrNull()
    }

    override suspend fun cutoutSubject(imageBytes: ByteArray): ByteArray? = withContext(Dispatchers.Default) {
        if (imageBytes.isEmpty()) return@withContext null
        runCatching {
            val src = BitmapFactory.decodeByteArray(imageBytes, 0, imageBytes.size) ?: return@runCatching null
            val options = SubjectSegmenterOptions.Builder()
                .enableForegroundBitmap()
                .build()
            val segmenter = SubjectSegmentation.getClient(options)
            try {
                val result = segmenter.process(InputImage.fromBitmap(src, 0)).await()
                val fg = result.foregroundBitmap ?: return@runCatching null
                val out = ByteArrayOutputStream()
                fg.compress(Bitmap.CompressFormat.PNG, 100, out)
                if (fg !== src) fg.recycle()
                out.toByteArray()
            } finally {
                segmenter.close()
                src.recycle()
            }
        }.getOrNull()
    }
}
