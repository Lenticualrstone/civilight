package io.github.lenticualrstone.civilight.ui.image

import io.github.lenticualrstone.civilight.model.asset.Crop

/** An axis-aligned pixel rectangle, `[left, right) × [top, bottom)`. */
data class PixelRect(val left: Int, val top: Int, val right: Int, val bottom: Int) {
    val width: Int get() = right - left
    val height: Int get() = bottom - top
    val isEmpty: Boolean get() = width <= 0 || height <= 0
}

/**
 * Maps a [Crop] back to the stored (undecoded) pixels of the original, so only that region is
 * decoded. Every decoder here draws the original as: stored pixels → EXIF turn → the crop's own
 * turn ([Crop.rotation], then [Crop.flipH]) → cut at the crop rectangle. All of these are quarter
 * turns and left–right mirrors, so the crop is an axis-aligned rectangle in the stored pixels too.
 * Pure, so it is unit-tested on the JVM.
 */
object CropRegion {
    /** The crop's own turn as an [UprightTurn]. */
    fun turnOf(crop: Crop): UprightTurn = UprightTurn(((crop.rotation % 360) + 360) % 360, crop.flipH)

    /** Size of a [width]×[height] image after [turn]. */
    fun turnedSize(width: Int, height: Int, turn: UprightTurn): Pair<Int, Int> =
        if (turn.swapsSides) height to width else width to height

    /**
     * The stored-pixel rectangle of [crop] in a [storedWidth]×[storedHeight] original with EXIF
     * [exif]. The crop is first clamped to the turned image (as the full decode clamps it). Null
     * when nothing of it lies inside the image.
     */
    fun sourceRect(storedWidth: Int, storedHeight: Int, exif: UprightTurn, crop: Crop): PixelRect? {
        val user = turnOf(crop)
        val (uprightW, uprightH) = turnedSize(storedWidth, storedHeight, exif)
        val (finalW, finalH) = turnedSize(uprightW, uprightH, user)
        val clamped = PixelRect(
            crop.x.coerceIn(0, finalW),
            crop.y.coerceIn(0, finalH),
            (crop.x.toLong() + crop.w).coerceIn(0L, finalW.toLong()).toInt(),
            (crop.y.toLong() + crop.h).coerceIn(0L, finalH.toLong()).toInt(),
        )
        if (clamped.isEmpty) return null
        val upright = undo(clamped, finalW, finalH, user)
        return undo(upright, uprightW, uprightH, exif)
    }

    /** [rect] in the frame before [turn], given the frame after it is [w]×[h]. */
    fun undo(rect: PixelRect, w: Int, h: Int, turn: UprightTurn): PixelRect {
        // The turn rotates first and mirrors second, so undo the mirror first.
        val unmirrored = if (turn.mirror) mirror(rect, w) else rect
        val back = (360 - turn.rotation) % 360
        return rotate(unmirrored, w, h, back)
    }

    /** Left–right mirror inside a frame [w] wide. */
    private fun mirror(r: PixelRect, w: Int) = PixelRect(w - r.right, r.top, w - r.left, r.bottom)

    /** Clockwise (on screen, y down) quarter-turn rotation of [r] inside a [w]×[h] frame. */
    private fun rotate(r: PixelRect, w: Int, h: Int, degrees: Int): PixelRect = when (degrees) {
        // (x, y) → (h − y, x)
        90 -> PixelRect(h - r.bottom, r.left, h - r.top, r.right)
        // (x, y) → (w − x, h − y)
        180 -> PixelRect(w - r.right, h - r.bottom, w - r.left, h - r.top)
        // (x, y) → (y, w − x)
        270 -> PixelRect(r.top, w - r.right, r.bottom, w - r.left)
        else -> r
    }
}
