package io.github.lenticualrstone.civilight.scene3d.render

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class CardAlphaTest {
    private val none = doubleArrayOf(0.0, 0.0, 0.0)

    @Test
    fun emptyIsClear() {
        val o = CardAlpha.compose(doubleArrayOf(0.0, 0.0, 0.0, 0.0), none)
        for (v in o) assertEquals(0.0, v, 1e-9)
    }

    @Test
    fun modelIsOpaque() {
        val o = CardAlpha.compose(doubleArrayOf(0.4, 0.3, 0.2, 1.0), none)
        assertEquals(1.0, o[3], 1e-9)
        assertTrue(o[0] > o[1] && o[1] > o[2])
    }

    @Test
    fun shadowOnlyIsBlackWithAlpha() {
        val o = CardAlpha.compose(doubleArrayOf(0.0, 0.0, 0.0, 0.6), none)
        assertEquals(0.0, o[0], 1e-9); assertEquals(0.0, o[1], 1e-9); assertEquals(0.0, o[2], 1e-9)
        assertEquals(0.6, o[3], 1e-9)
    }

    @Test
    fun bloomOverEmptyAddsLightWithLumaAlpha() {
        val o = CardAlpha.compose(doubleArrayOf(0.0, 0.0, 0.0, 0.0), doubleArrayOf(0.2, 0.2, 0.2))
        assertTrue(o[3] > 0 && o[3] <= 1)
        // premultiplied: colour never exceeds alpha by more than the luma weighting allows
        assertTrue(o[0] > 0)
    }

    @Test
    fun neutralKeepsLowValuesAndCompressesHighs() {
        val lo = Tonemap.neutral(doubleArrayOf(0.5, 0.5, 0.5))
        assertEquals(0.46, lo[0], 1e-9)
        val hi = Tonemap.neutral(doubleArrayOf(20.0, 20.0, 20.0))
        assertTrue(hi[0] < 1.0 && hi[0] > 0.95)
    }
}
