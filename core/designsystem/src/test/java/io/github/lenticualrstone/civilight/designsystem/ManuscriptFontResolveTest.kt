package io.github.lenticualrstone.civilight.designsystem

import io.github.lenticualrstone.civilight.designsystem.theme.CivilightFonts
import io.github.lenticualrstone.civilight.designsystem.theme.ManuscriptFontStyle
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test

/** `원고 글꼴` → family for manuscript text ([CivilightFonts.resolveManuscript]) and narration ([CivilightFonts.resolveNarration]). */
class ManuscriptFontResolveTest {

    @Test
    fun manuscriptUsesThePickedFontWhateverTheSerifSwitch() {
        listOf(false, true).forEach { serif ->
            assertSame(CivilightFonts.ridiBatang, CivilightFonts.resolveManuscript(ManuscriptFontStyle.RIDI_BATANG, serif))
            assertSame(CivilightFonts.maruBuri, CivilightFonts.resolveManuscript(ManuscriptFontStyle.MARU_BURI, serif))
            assertSame(CivilightFonts.gowunBatang, CivilightFonts.resolveManuscript(ManuscriptFontStyle.GOWUN_BATANG, serif))
        }
    }

    @Test
    fun manuscriptDefaultKeepsThemeFamilyUnlessSerifSwitchIsOn() {
        assertNull(CivilightFonts.resolveManuscript(ManuscriptFontStyle.SYSTEM, serifFallback = false))
        assertSame(CivilightFonts.ridiBatang, CivilightFonts.resolveManuscript(ManuscriptFontStyle.SYSTEM, serifFallback = true))
    }

    @Test
    fun narrationFollowsThePickedFont() {
        assertSame(CivilightFonts.ridiBatang, CivilightFonts.resolveNarration(ManuscriptFontStyle.RIDI_BATANG))
        assertSame(CivilightFonts.maruBuri, CivilightFonts.resolveNarration(ManuscriptFontStyle.MARU_BURI))
        assertSame(CivilightFonts.gowunBatang, CivilightFonts.resolveNarration(ManuscriptFontStyle.GOWUN_BATANG))
    }

    @Test
    fun narrationDefaultKeepsTheLiteraryLook() {
        assertSame(CivilightFonts.ridiBatang, CivilightFonts.resolveNarration(ManuscriptFontStyle.SYSTEM))
    }

    @Test
    fun everyPresetHasADistinctPickedFamily() {
        val picked = ManuscriptFontStyle.entries.filter { it != ManuscriptFontStyle.SYSTEM }
        val families = picked.map { CivilightFonts.resolveManuscript(it, serifFallback = false) }
        assertTrue(families.toSet().size == picked.size)
        assertFalse(CivilightFonts.pretendard in families)
    }
}
