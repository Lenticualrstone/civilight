package io.github.lenticualrstone.civilight.domain.cast

import io.github.lenticualrstone.civilight.model.cast.ColorSwatch
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test
import io.github.lenticualrstone.civilight.model.sample.ExampleKeys as K

/** (2026-11-30) `컬러 팔레트` of the `외형` tab. */
class CharacterPaletteTest {
    @Test
    fun `hex is normalized to six upper-case digits`() {
        assertEquals("#A9B4C2", CharacterPalette.normalizeHex("a9b4c2"))
        assertEquals("#AABBCC", CharacterPalette.normalizeHex(" #abc "))
        assertNull(CharacterPalette.normalizeHex("#12345"))
        assertNull(CharacterPalette.normalizeHex("zzzzzz"))
        assertNull(CharacterPalette.normalizeHex(""))
    }

    @Test
    fun `put adds, replaces and remove drops, one character only`() {
        val ctx = Fx.ctx()
        var d = Fx.doc()
        d = CharacterPalette.put(d, K.RIEN, null, ColorSwatch(" 머리카락 ", "잿빛 은발", "a9b4c2"), ctx)
        d = CharacterPalette.put(d, K.RIEN, null, ColorSwatch("눈", "호박", "#C8862A"), ctx)
        assertEquals(listOf("#A9B4C2", "#C8862A"), CharacterPalette.of(d, K.RIEN).map { it.hex })
        assertEquals("머리카락", CharacterPalette.of(d, K.RIEN).first().part)
        d = CharacterPalette.put(d, K.RIEN, 1, ColorSwatch("눈", "황금", "#D4A017"), ctx)
        assertEquals("황금", CharacterPalette.of(d, K.RIEN)[1].name)
        d = CharacterPalette.remove(d, K.RIEN, 0, ctx)
        assertEquals(listOf("황금"), CharacterPalette.of(d, K.RIEN).map { it.name })
        assertTrue(CharacterPalette.of(d, K.OWEN).isEmpty())
        assertSame(d, CharacterPalette.remove(d, K.RIEN, 5, ctx))
    }

    @Test
    fun `labels read as the board`() {
        assertEquals("머리카락 ㆍ #A9B4C2", CharacterPalette.detail(ColorSwatch("머리카락", "잿빛 은발", "#A9B4C2")))
        assertEquals("#A9B4C2", CharacterPalette.detail(ColorSwatch("", "", "#A9B4C2")))
        assertEquals("컬러 팔레트 · 2", CharacterPalette.header(2))
        assertEquals(listOf("머리카락", "눈", "피부", "대표색", "옷", "포인트"), CharacterPalette.PARTS)
    }
}
