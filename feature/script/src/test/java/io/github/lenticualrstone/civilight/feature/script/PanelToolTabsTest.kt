package io.github.lenticualrstone.civilight.feature.script

import io.github.lenticualrstone.civilight.domain.script.StoryTimes
import io.github.lenticualrstone.civilight.feature.script.panel.PanelBuild
import io.github.lenticualrstone.civilight.feature.script.panel.PanelTab
import io.github.lenticualrstone.civilight.feature.script.synergy.ScriptOutline
import io.github.lenticualrstone.civilight.feature.script.synergy.SpeakerFocus
import io.github.lenticualrstone.civilight.model.script.ScriptLayers
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.LocalDate
import io.github.lenticualrstone.civilight.model.sample.ExampleKeys as K

/** 0.9.3 stage 3: `씬 목차` and `화자 포커스` are panel tabs, built with the panel (off the main thread) over the episode. */
class PanelToolTabsTest {
    private val doc = Fx.example
    private val today = LocalDate.of(2026, 12, 1)
    private val unit = doc.index.numberingUnitKeyOfScene(K.SCENE_1_7_3) ?: doc.project.key

    private fun build(tab: PanelTab, header: String? = K.SCENE_1_7_3, unitKey: String? = unit) =
        PanelBuild.of(doc, tab, null, header, StoryTimes.source(doc), ScriptLayers(), true, false, Fx.zone, today, unitKey = unitKey)

    @Test
    fun `outline tab holds the episode's scene rows and the scene in view`() {
        val c = build(PanelTab.OUTLINE)
        val rows = ScriptOutline.rows(doc, unit, true)
        assertTrue(rows.isNotEmpty())
        assertEquals(rows, c.outline)
        // The lens row follows the scene under the header, so it moves as the writer scrolls.
        assertEquals(K.SCENE_1_7_3, c.lensScene)
        assertEquals(K.SCENE_1_7_1, build(PanelTab.OUTLINE, header = K.SCENE_1_7_1).lensScene)
    }

    @Test
    fun `speaker focus tab holds the episode's dialogue shares`() {
        assertEquals(SpeakerFocus.stats(doc, unit, true), build(PanelTab.SPEAKER_FOCUS).speakers)
    }

    @Test
    fun `without an episode both tabs are empty, not missing`() {
        assertEquals(emptyList<Any>(), build(PanelTab.OUTLINE, unitKey = null).outline)
        assertEquals(emptyList<Any>(), build(PanelTab.SPEAKER_FOCUS, unitKey = null).speakers)
    }
}
