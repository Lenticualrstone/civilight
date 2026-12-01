package io.github.lenticualrstone.civilight.model

import io.github.lenticualrstone.civilight.model.json.CivilightJson
import io.github.lenticualrstone.civilight.model.script.ScriptPanelState
import io.github.lenticualrstone.civilight.model.script.ScriptPanelTab
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Test

/** 0.9.3 stage 3: `씬 목차` and `화자 포커스` are panel tabs; the remembered tab round-trips, unknown reads `시간`. */
class ScriptPanelTabJsonTest {
    @Test
    fun `every tab round-trips in lowerCamelCase`() {
        val names = mapOf(
            ScriptPanelTab.TIME to "time",
            ScriptPanelTab.REF to "ref",
            ScriptPanelTab.PROPS to "props",
            ScriptPanelTab.MODULES to "modules",
            ScriptPanelTab.OUTLINE to "outline",
            ScriptPanelTab.SPEAKER_FOCUS to "speakerFocus",
        )
        assertEquals(ScriptPanelTab.entries.toSet(), names.keys)
        names.forEach { (tab, name) ->
            val state = ScriptPanelState(open = true, tab = tab)
            val json = CivilightJson.encodeElement(ScriptPanelState.serializer(), state).jsonObject
            // The default tab is not written (encodeDefaults = false).
            assertEquals(if (tab == ScriptPanelTab.TIME) null else JsonPrimitive(name), json["tab"])
            assertEquals(state, CivilightJson.decodeElement(ScriptPanelState.serializer(), json))
        }
    }

    @Test
    fun `the older four keep their order and an unknown tab reads as TIME`() {
        assertEquals(
            listOf(ScriptPanelTab.TIME, ScriptPanelTab.REF, ScriptPanelTab.PROPS, ScriptPanelTab.MODULES),
            ScriptPanelTab.entries.take(4),
        )
        val json = buildJsonObject { put("tab", JsonPrimitive("someLaterTab")) }
        assertEquals(ScriptPanelTab.TIME, CivilightJson.decodeElement(ScriptPanelState.serializer(), json).tab)
    }
}
