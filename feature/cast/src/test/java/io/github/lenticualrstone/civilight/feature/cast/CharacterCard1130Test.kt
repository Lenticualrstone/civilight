package io.github.lenticualrstone.civilight.feature.cast

import io.github.lenticualrstone.civilight.feature.cast.profile.ProfileTabSet
import io.github.lenticualrstone.civilight.feature.cast.profile.SwatchColor
import io.github.lenticualrstone.civilight.feature.cast.settings.AddFieldDraft
import io.github.lenticualrstone.civilight.feature.cast.settings.AddFieldModel
import io.github.lenticualrstone.civilight.model.app.ProfileTabPreset
import io.github.lenticualrstone.civilight.model.cast.EntityKind
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import io.github.lenticualrstone.civilight.model.sample.ExampleKeys as K

/** (2026-11-30) Character card: tab-owned fields, `+ 항목` per tab and the swatch picker's color math. */
class CharacterCard1130Test {
    @Test
    fun `the default section tabs own their fields, 개요 and 작중 행적 do not`() {
        val shown = ProfileTabSet.visible(ProfileTabPreset.STANDARD.defaultTabs(), gameTools = false)
        assertEquals(setOf("looks", "equipment", "trivia", "intent"), ProfileTabSet.fieldTabIds(shown))
    }

    @Test
    fun `+ 항목 on a tab makes a field of that tab, on 개요 a field without one`() {
        val doc = CastFx.doc()
        val ctx = CastFx.ctx()
        val inTab = AddFieldModel.add(doc, AddFieldDraft(name = "머리 길이"), EntityKind.CHARACTER, K.RIEN, ctx, profileTab = "looks")
        assertEquals("looks", inTab.project.fieldDefs.single { it.name == "머리 길이" }.profileTab)
        val plain = AddFieldModel.add(doc, AddFieldDraft(name = "머리 길이"), EntityKind.CHARACTER, K.RIEN, ctx)
        assertNull(plain.project.fieldDefs.single { it.name == "머리 길이" }.profileTab)
        // World cards never carry a character tab.
        val term = AddFieldModel.add(doc, AddFieldDraft(name = "어원"), EntityKind.TERM, null, ctx, profileTab = "looks")
        assertNull(term.project.fieldDefs.single { it.name == "어원" }.profileTab)
    }

    @Test
    fun `a saved copy of the old default tabs reads as the new default, a custom list stays`() {
        val legacy = io.github.lenticualrstone.civilight.model.app.AppSettings(customProfileTabs = ProfileTabPreset.LEGACY_STANDARD)
        assertEquals(ProfileTabPreset.STANDARD.defaultTabs(), io.github.lenticualrstone.civilight.ui.profile.ProfileTabSetup.active(legacy))
        assertTrue(io.github.lenticualrstone.civilight.ui.profile.ProfileTabSetup.presetSelected(legacy, ProfileTabPreset.STANDARD))
        val custom = ProfileTabPreset.LEGACY_STANDARD.dropLast(1)
        val mine = io.github.lenticualrstone.civilight.model.app.AppSettings(customProfileTabs = custom)
        assertEquals(custom, io.github.lenticualrstone.civilight.ui.profile.ProfileTabSetup.active(mine))
    }

    @Test
    fun `hex and hsv round trip`() {
        for (hex in listOf("#A9B4C2", "#C8862A", "#000000", "#FFFFFF", "#FF0000", "#123456")) {
            val (h, s, v) = SwatchColor.hsv(hex).toList()
            assertEquals(hex, SwatchColor.hex(h, s, v))
        }
    }

    @Test
    fun `the picker maps x to hue and y to saturation, keeping brightness`() {
        val red = SwatchColor.fromPoint(0f, 0f, 360f, 100f, 1f)
        assertEquals("#FF0000", red)
        val white = SwatchColor.fromPoint(120f, 100f, 360f, 100f, 1f)
        assertEquals("#FFFFFF", white)
        val hsv = SwatchColor.hsv(SwatchColor.fromPoint(180f, 50f, 360f, 100f, 0.5f))
        assertTrue(hsv[0] in 175f..185f)
        assertTrue(hsv[2] in 0.48f..0.52f)
    }
}
