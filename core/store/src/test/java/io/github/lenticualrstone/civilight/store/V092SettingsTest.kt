package io.github.lenticualrstone.civilight.store

import io.github.lenticualrstone.civilight.model.app.AppSettings
import io.github.lenticualrstone.civilight.model.app.MiniRailProjectItem
import io.github.lenticualrstone.civilight.model.app.MiniRailScriptItem
import io.github.lenticualrstone.civilight.model.app.MiniRailSide
import io.github.lenticualrstone.civilight.model.app.PaneSplit
import io.github.lenticualrstone.civilight.model.json.CivilightJson
import io.github.lenticualrstone.civilight.store.settings.AppSettingsCodec
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Test

/** 0.9.3 stage 0: a 0.9.2 `settings.json` with the rail, closed panel and pane ratio values keeps them. */
class V092SettingsTest {
    private val text = requireNotNull(javaClass.classLoader!!.getResource("v092/settings.json")) { "fixture" }.readText()

    @Test
    fun `0_9_2 settings do not fall back to the defaults`() {
        val s = AppSettingsCodec.decode(text)
        assertNotEquals(AppSettings(), s)
        assertEquals(
            listOf(
                MiniRailProjectItem.SCRIPT, MiniRailProjectItem.CAST, MiniRailProjectItem.WORLD, MiniRailProjectItem.MAP,
                MiniRailProjectItem.TIMELINE, MiniRailProjectItem.CHECKS, MiniRailProjectItem.GALLERY, MiniRailProjectItem.SETTINGS,
            ),
            s.miniRailProject,
        )
        assertEquals(MiniRailScriptItem.SPEAKER_FOCUS, s.miniRailScript.first())
        assertEquals(MiniRailSide.RIGHT, s.miniRailSide)
        assertEquals(mapOf("checks" to true, "world" to true), s.panelClosed)
        assertEquals(PaneSplit.ONE_TWO, s.paneSplitOf("checks"))
    }

    @Test
    fun `a rail list with removed or unknown items still decodes and keeps the rest`() {
        val s = AppSettingsCodec.decode(
            """{"miniRailProject":["checks","cast","timeline","someRemovedItem"],"panelClosed":{"world":true}}""",
        )
        assertEquals(4, s.miniRailProject.size)
        assertEquals(mapOf("world" to true), s.panelClosed)
    }

    @Test
    fun `0_9_2 settings are written back unchanged`() {
        val s = AppSettingsCodec.decode(text)
        assertEquals(
            CivilightJson.json.parseToJsonElement(text),
            CivilightJson.json.parseToJsonElement(AppSettingsCodec.encode(s)),
        )
    }
}
