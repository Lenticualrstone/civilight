package io.github.lenticualrstone.civilight.ui.theme

import io.github.lenticualrstone.civilight.designsystem.theme.CivilightFonts
import io.github.lenticualrstone.civilight.designsystem.theme.LabsConfig
import io.github.lenticualrstone.civilight.designsystem.theme.ManuscriptFontStyle
import io.github.lenticualrstone.civilight.model.app.AppSettings
import io.github.lenticualrstone.civilight.model.app.ManuscriptFont
import io.github.lenticualrstone.civilight.store.settings.AppSettingsCodec
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test

/** `원고 글꼴`: settings value → stored text → design-system preset → bundled family. */
class ManuscriptFontBridgeTest {

    @Test
    fun everyStoredChoiceMapsToItsOwnPreset() {
        ManuscriptFont.entries.forEach { font ->
            assertEquals(font.name, ThemeBridge.manuscriptFont(font).name)
        }
        assertEquals(ManuscriptFont.entries.size, ManuscriptFont.entries.map { ThemeBridge.manuscriptFont(it) }.toSet().size)
        assertEquals(ManuscriptFontStyle.entries.size, ManuscriptFont.entries.size)
    }

    @Test
    fun everyChoiceSurvivesTheSettingsStore() {
        ManuscriptFont.entries.forEach { font ->
            val decoded = AppSettingsCodec.decode(AppSettingsCodec.encode(AppSettings(manuscriptFont = font)))
            assertEquals(font, decoded.manuscriptFont)
        }
        // Settings written before the field existed read as `기본`.
        assertEquals(ManuscriptFont.SYSTEM, AppSettingsCodec.decode("{}").manuscriptFont)
    }

    @Test
    fun droppedPretendardAndUnknownValuesReadAsDefault() {
        val written = AppSettingsCodec.encode(AppSettings(manuscriptFont = ManuscriptFont.MARU_BURI))
        assertTrue(written, written.contains("\"maruBuri\""))
        // 0.9.2 dropped the `Pretendard` chip (same as the theme base); a saved choice reads as `기본`.
        val legacy = written.replace("\"maruBuri\"", "\"pretendard\"")
        assertEquals(ManuscriptFont.SYSTEM, AppSettingsCodec.decode(legacy).manuscriptFont)
        val unknown = written.replace("\"maruBuri\"", "\"someFutureFont\"")
        assertEquals(ManuscriptFont.SYSTEM, AppSettingsCodec.decode(unknown).manuscriptFont)
    }

    @Test
    fun eachPickedFontResolvesToItsBundledFamily() {
        fun family(font: ManuscriptFont, serif: Boolean = false) =
            LabsConfig(manuscriptFont = ThemeBridge.manuscriptFont(font), serifTypography = serif)
                .let { CivilightFonts.resolveManuscript(it.manuscriptFont, it.serifTypography) }

        assertSame(CivilightFonts.ridiBatang, family(ManuscriptFont.RIDI_BATANG))
        assertSame(CivilightFonts.maruBuri, family(ManuscriptFont.MARU_BURI))
        assertSame(CivilightFonts.gowunBatang, family(ManuscriptFont.GOWUN_BATANG))
        // `기본` keeps the theme's family, unless the Labs serif switch is on.
        assertNull(family(ManuscriptFont.SYSTEM))
        assertNotNull(family(ManuscriptFont.SYSTEM, serif = true))
        // A picked font wins over the Labs switch.
        assertSame(CivilightFonts.maruBuri, family(ManuscriptFont.MARU_BURI, serif = true))
    }
}
