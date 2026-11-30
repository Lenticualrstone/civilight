package io.github.lenticualrstone.civilight.studio

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.segmentation.subject.SubjectSegmentation
import com.google.mlkit.vision.segmentation.subject.SubjectSegmenterOptions
import io.github.lenticualrstone.civilight.ui.feature.StudioAiBridge
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.tasks.await
import kotlinx.coroutines.withContext
import java.io.ByteArrayOutputStream

/**
 * ML Kit Subject Segmentation for the gallery's 1-tap cutout. The Gemini Nano summary and rewrite
 * paths were removed (2026-11-30, AI 기능 전부 지움); only the cutout stays.
 */
class AndroidStudioAiBridge(
    @Suppress("unused") private val context: Context,
) : StudioAiBridge {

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
