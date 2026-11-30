package io.github.lenticualrstone.civilight.ui.image

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.BitmapRegionDecoder
import android.graphics.Matrix
import android.graphics.Rect
import android.media.ExifInterface
import android.os.Build
import android.util.LruCache
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import io.github.lenticualrstone.civilight.model.asset.Crop
import java.io.File

/**
 * Shared in-memory LRU cache for decoded UI images (covers, character slots, thumbnails).
 * Sized to 1/8 of the app's max heap so scrolling lists never re-decode bitmaps from disk
 * on every re-entry while staying safely below OOM limits.
 */
object ImageCache {
    private val maxKb: Int = ((Runtime.getRuntime().maxMemory() / 1024L) / 8L)
        .toInt()
        .coerceIn(8 * 1024, 64 * 1024)

    private val cache = object : LruCache<String, ImageBitmap>(maxKb) {
        override fun sizeOf(key: String, value: ImageBitmap): Int {
            // 4 bytes per ARGB_8888 pixel -> KB.
            val kb = (value.width.toLong() * value.height.toLong() * 4L / 1024L).toInt()
            return kb.coerceAtLeast(1)
        }
    }

    fun key(hash: String, crop: Crop?, maxSidePx: Int): String =
        if (crop == null) "$hash@$maxSidePx" else "$hash@${crop.x},${crop.y},${crop.w},${crop.h},${crop.rotation},${crop.flipH}@$maxSidePx"

    fun get(key: String): ImageBitmap? = cache.get(key)

    fun put(key: String, bitmap: ImageBitmap) {
        cache.put(key, bitmap)
    }

    fun clear() {
        cache.evictAll()
    }
}

/**
 * Shared EXIF-aware bitmap decoder with safe sampling (guards against zero target size)
 * and deterministic recycling of intermediate bitmaps.
 */
object ImageBitmaps {
    fun decodeUprightSampled(file: File, crop: Crop?, targetSidePx: Int): Bitmap? {
        val safeTarget = targetSidePx.coerceAtLeast(1)
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeFile(file.path, bounds)
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null

        val refWidth = if (crop != null && crop.w > 0) crop.w else maxOf(bounds.outWidth, bounds.outHeight)
        var sample = 1
        while (refWidth / (sample * 2) >= safeTarget && sample < (1 shl 20)) sample *= 2

        // A crop decodes only its own region (a face cut from a 48 MP photo never decodes the whole
        // photo); formats the region decoder cannot read fall back to the full decode below.
        if (crop != null) decodeCropRegion(file, bounds.outWidth, bounds.outHeight, crop, sample)?.let { return it }

        val raw = BitmapFactory.decodeFile(file.path, BitmapFactory.Options().apply { inSampleSize = sample }) ?: return null
        val upright = applyExifOrientation(file, raw)
        if (upright !== raw) raw.recycle()

        if (crop == null) return upright

        val matrix = Matrix().apply {
            if (crop.rotation % 360 != 0) postRotate(crop.rotation.toFloat())
            if (crop.flipH) postScale(-1f, 1f)
        }
        val turned = if (matrix.isIdentity) {
            upright
        } else {
            Bitmap.createBitmap(upright, 0, 0, upright.width, upright.height, matrix, true).also {
                if (it !== upright) upright.recycle()
            }
        }
        val x = (crop.x / sample).coerceIn(0, (turned.width - 1).coerceAtLeast(0))
        val y = (crop.y / sample).coerceIn(0, (turned.height - 1).coerceAtLeast(0))
        val w = (crop.w / sample).coerceIn(1, (turned.width - x).coerceAtLeast(1))
        val h = (crop.h / sample).coerceIn(1, (turned.height - y).coerceAtLeast(1))
        val cropped = Bitmap.createBitmap(turned, x, y, w, h)
        if (cropped !== turned) turned.recycle()
        return cropped
    }

    /**
     * [crop] of [file] decoded from its stored-pixel region ([CropRegion]) at [sample], then turned
     * upright (EXIF) and by the crop's own turn. Null when the region decoder cannot read the file.
     */
    private fun decodeCropRegion(file: File, storedW: Int, storedH: Int, crop: Crop, sample: Int): Bitmap? {
        val exif = ExifOrientation.transform(exifOrientation(file))
        val user = CropRegion.turnOf(crop)
        val rect = CropRegion.sourceRect(storedW, storedH, exif, crop) ?: return null
        val region = runCatching {
            val decoder = if (Build.VERSION.SDK_INT >= 31) {
                BitmapRegionDecoder.newInstance(file.path)
            } else {
                @Suppress("DEPRECATION")
                BitmapRegionDecoder.newInstance(file.path, false)
            }
            try {
                decoder.decodeRegion(
                    Rect(rect.left, rect.top, rect.right, rect.bottom),
                    BitmapFactory.Options().apply { inSampleSize = sample },
                )
            } finally {
                decoder.recycle()
            }
        }.getOrNull() ?: return null
        val matrix = Matrix().apply {
            if (exif.rotation != 0) postRotate(exif.rotation.toFloat())
            if (exif.mirror) postScale(-1f, 1f)
            if (user.rotation != 0) postRotate(user.rotation.toFloat())
            if (user.mirror) postScale(-1f, 1f)
        }
        if (matrix.isIdentity) return region
        val turned = runCatching { Bitmap.createBitmap(region, 0, 0, region.width, region.height, matrix, true) }.getOrNull()
        if (turned == null) {
            region.recycle()
            return null
        }
        if (turned !== region) region.recycle()
        return turned
    }

    fun getOrDecode(hash: String, file: File, crop: Crop?, targetSidePx: Int): ImageBitmap? {
        val cacheKey = ImageCache.key(hash, crop, targetSidePx)
        ImageCache.get(cacheKey)?.let { return it }
        val decoded = decodeUprightSampled(file, crop, targetSidePx)?.asImageBitmap() ?: return null
        ImageCache.put(cacheKey, decoded)
        return decoded
    }

    /** The file's EXIF orientation (1–8); [ExifOrientation.NORMAL] when unreadable or absent. */
    fun exifOrientation(file: File): Int = runCatching {
        ExifInterface(file.path).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)
    }.getOrDefault(ExifOrientation.NORMAL)

    /**
     * Size of the original as every decoder here draws it (EXIF orientation applied): the pixel space crop
     * rectangles refer to. Null when the header cannot be read.
     */
    fun uprightSize(file: File): Pair<Int, Int>? {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeFile(file.path, bounds)
        if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null
        return ExifOrientation.uprightSize(bounds.outWidth, bounds.outHeight, exifOrientation(file))
    }

    private fun applyExifOrientation(file: File, bitmap: Bitmap): Bitmap {
        val turn = ExifOrientation.transform(exifOrientation(file))
        if (turn.isIdentity) return bitmap
        val matrix = Matrix().apply {
            if (turn.rotation != 0) postRotate(turn.rotation.toFloat())
            if (turn.mirror) postScale(-1f, 1f)
        }
        return runCatching { Bitmap.createBitmap(bitmap, 0, 0, bitmap.width, bitmap.height, matrix, true) }
            .getOrDefault(bitmap)
    }
}

/** Turn that makes stored pixels upright: rotate clockwise by [rotation], then mirror left–right when [mirror]. */
data class UprightTurn(val rotation: Int, val mirror: Boolean) {
    val isIdentity: Boolean get() = rotation == 0 && !mirror
    val swapsSides: Boolean get() = rotation % 180 == 90
}

/** EXIF orientation tag (TIFF 274, values 1–8) as an [UprightTurn]; pure, so it is unit-tested on the JVM. */
object ExifOrientation {
    const val NORMAL = 1
    const val FLIP_HORIZONTAL = 2
    const val ROTATE_180 = 3
    const val FLIP_VERTICAL = 4
    const val TRANSPOSE = 5
    const val ROTATE_90 = 6
    const val TRANSVERSE = 7
    const val ROTATE_270 = 8

    fun transform(orientation: Int): UprightTurn = when (orientation) {
        FLIP_HORIZONTAL -> UprightTurn(0, mirror = true)
        ROTATE_180 -> UprightTurn(180, mirror = false)
        // A vertical flip is a half turn followed by a left–right mirror.
        FLIP_VERTICAL -> UprightTurn(180, mirror = true)
        TRANSPOSE -> UprightTurn(90, mirror = true)
        ROTATE_90 -> UprightTurn(90, mirror = false)
        TRANSVERSE -> UprightTurn(270, mirror = true)
        ROTATE_270 -> UprightTurn(270, mirror = false)
        else -> UprightTurn(0, mirror = false)
    }

    /** Stored [width]×[height] as drawn upright. */
    fun uprightSize(width: Int, height: Int, orientation: Int): Pair<Int, Int> =
        if (transform(orientation).swapsSides) height to width else width to height
}
