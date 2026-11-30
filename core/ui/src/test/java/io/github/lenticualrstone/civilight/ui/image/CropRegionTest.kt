package io.github.lenticualrstone.civilight.ui.image

import io.github.lenticualrstone.civilight.model.asset.Crop
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/**
 * The region decode of a crop reads exactly the stored pixels the full decode (EXIF turn, crop turn,
 * cut) would keep. Checked against a pixel-by-pixel simulation of the full decode.
 */
class CropRegionTest {
    /** Pixels as stored-pixel ids, `grid[y][x]`. */
    private fun grid(w: Int, h: Int): Array<IntArray> = Array(h) { y -> IntArray(w) { x -> y * w + x } }

    /** Clockwise (on screen) quarter turn, as `Bitmap.createBitmap` with `postRotate(90)` draws it. */
    private fun rot90(a: Array<IntArray>): Array<IntArray> {
        val h = a.size
        val w = a[0].size
        return Array(w) { y -> IntArray(h) { x -> a[h - 1 - x][y] } }
    }

    private fun mirror(a: Array<IntArray>): Array<IntArray> = Array(a.size) { y -> IntArray(a[0].size) { x -> a[y][a[0].size - 1 - x] } }

    private fun turn(a: Array<IntArray>, t: UprightTurn): Array<IntArray> {
        var out = a
        repeat(t.rotation / 90) { out = rot90(out) }
        return if (t.mirror) mirror(out) else out
    }

    @Test
    fun `every EXIF value and crop turn reads exactly the cut pixels`() {
        val w = 7
        val h = 4
        val stored = grid(w, h)
        for (orientation in 1..8) {
            val exif = ExifOrientation.transform(orientation)
            for (rotation in listOf(0, 90, 180, 270)) for (flip in listOf(false, true)) {
                val shown = turn(turn(stored, exif), UprightTurn(rotation, flip))
                val fh = shown.size
                val fw = shown[0].size
                val crop = Crop(x = 1, y = 1, w = (fw - 2).coerceAtLeast(1), h = (fh - 3).coerceAtLeast(1), rotation = rotation, flipH = flip)
                val kept = HashSet<Int>()
                for (y in crop.y until crop.y + crop.h) for (x in crop.x until crop.x + crop.w) kept += shown[y][x]
                val rect = CropRegion.sourceRect(w, h, exif, crop)!!
                val read = HashSet<Int>()
                for (y in rect.top until rect.bottom) for (x in rect.left until rect.right) read += stored[y][x]
                assertEquals("orientation=$orientation rotation=$rotation flip=$flip", kept, read)
            }
        }
    }

    @Test
    fun `a crop past the edge is clamped and one fully outside reads nothing`() {
        val exif = ExifOrientation.transform(ExifOrientation.ROTATE_90)
        // Stored 4000×3000, upright 3000×4000.
        assertEquals(PixelRect(0, 2900, 200, 3000), CropRegion.sourceRect(4000, 3000, exif, Crop(0, 0, 100, 200)))
        assertEquals(PixelRect(3800, 0, 4000, 3000), CropRegion.sourceRect(4000, 3000, exif, Crop(0, 3800, 9000, 9000)))
        assertNull(CropRegion.sourceRect(4000, 3000, exif, Crop(5000, 0, 100, 100)))
    }
}
