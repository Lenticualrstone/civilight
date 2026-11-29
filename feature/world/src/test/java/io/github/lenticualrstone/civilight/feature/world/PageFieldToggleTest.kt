package io.github.lenticualrstone.civilight.feature.world

import io.github.lenticualrstone.civilight.domain.cast.EditContext
import io.github.lenticualrstone.civilight.domain.cast.field.FieldBundles
import io.github.lenticualrstone.civilight.domain.cast.field.FieldDefinitions
import io.github.lenticualrstone.civilight.domain.cast.field.FieldValueEdits
import io.github.lenticualrstone.civilight.domain.cast.field.NewField
import io.github.lenticualrstone.civilight.feature.world.common.FieldRows
import io.github.lenticualrstone.civilight.feature.world.common.PageFieldToggleRules
import io.github.lenticualrstone.civilight.model.cast.EntityKind
import io.github.lenticualrstone.civilight.model.cast.FieldPayload
import io.github.lenticualrstone.civilight.model.cast.FieldType
import io.github.lenticualrstone.civilight.model.cast.FieldValue
import io.github.lenticualrstone.civilight.model.doc.ProjectDoc
import io.github.lenticualrstone.civilight.model.open
import io.github.lenticualrstone.civilight.model.position.LensPoint
import io.github.lenticualrstone.civilight.model.project.Project
import io.github.lenticualrstone.civilight.model.file.WorldFile
import io.github.lenticualrstone.civilight.model.world.EventKind
import io.github.lenticualrstone.civilight.model.world.Faction
import io.github.lenticualrstone.civilight.model.world.FactionKind
import io.github.lenticualrstone.civilight.model.world.TimelineEvent
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.ZoneId

class PageFieldToggleTest {
    private var seq = 1
    private fun ctx() = EditContext(
        now = 1_000L,
        device = "test",
        zone = ZoneId.of("Asia/Seoul"),
        newKey = { "k-${seq++}" },
    )

    private fun baseDoc(): ProjectDoc = ProjectDoc(
        project = Project(key = "p1", name = "세계관"),
        world = WorldFile(
            factions = listOf(
                Faction(key = "f-nation", order = "a", name = "에덴 제국", kind = FactionKind.NATION.open()),
                Faction(key = "f-corp", order = "b", name = "헬리오스 중공업", kind = FactionKind.FACTION.open()),
            ),
            events = listOf(
                TimelineEvent(key = "e-war", order = "a", kind = EventKind.WORLD.open(), title = "제1차 공성전"),
                TimelineEvent(key = "e-treaty", order = "b", kind = EventKind.WORLD.open(), title = "휴전 협정"),
            ),
        ),
    )

    @Test
    fun `faction pages share one custom pool and toggle visibility independently per category`() {
        val c = ctx()
        var doc = baseDoc()
        doc = FieldBundles.addFields(doc, FieldBundles.FACTION_ALL_PRESET, EntityKind.FACTION, c).doc
        val (docWithCustom, customDef) = FieldDefinitions.add(doc, NewField("독자 코드", FieldType.SHORT_TEXT, EntityKind.FACTION), c)
        doc = docWithCustom

        // Nation page applies "국가", Corp page applies "기업"
        val nationPreset = PageFieldToggleRules.FACTION_PRESETS.first { it.id == "nation" }
        val corpPreset = PageFieldToggleRules.FACTION_PRESETS.first { it.id == "corp" }
        doc = PageFieldToggleRules.applyCategoryPreset(doc, EntityKind.FACTION, "f-nation", nationPreset, c)
        doc = PageFieldToggleRules.applyCategoryPreset(doc, EntityKind.FACTION, "f-corp", corpPreset, c)

        val nationFaction = doc.index.faction("f-nation")!!
        val corpFaction = doc.index.faction("f-corp")!!
        val nationRows = FieldRows.build(doc, EntityKind.FACTION, "f-nation", nationFaction.fields, LensPoint.Latest, nationFaction.hiddenFieldKeys.toSet())
        val corpRows = FieldRows.build(doc, EntityKind.FACTION, "f-corp", corpFaction.fields, LensPoint.Latest, corpFaction.hiddenFieldKeys.toSet())

        val nationNames = (nationRows.filled + nationRows.empty).map { it.label }.toSet()
        val corpNames = (corpRows.filled + corpRows.empty).map { it.label }.toSet()

        assertTrue("정체" in nationNames)
        assertFalse("업종 · 산업" in nationNames)
        assertTrue("독자 코드" in nationNames) // user custom field preserved

        assertTrue("업종 · 산업" in corpNames)
        assertTrue("대표자" in corpNames)
        assertFalse("정체" in corpNames)
        assertTrue("독자 코드" in corpNames)

        // Manually toggling off a field preserves its value when toggled back on
        doc = FieldValueEdits.setBase(doc, EntityKind.FACTION, "f-corp", customDef.key, FieldValue.of(FieldPayload.Texts(listOf("H-01"))), c)
        doc = PageFieldToggleRules.setFieldVisible(doc, EntityKind.FACTION, "f-corp", customDef.key, visible = false, now = 2_000L, device = "test")
        val afterHide = doc.index.faction("f-corp")!!
        val hiddenView = FieldRows.build(doc, EntityKind.FACTION, "f-corp", afterHide.fields, LensPoint.Latest, afterHide.hiddenFieldKeys.toSet())
        assertFalse((hiddenView.filled + hiddenView.empty).any { it.fieldDefKey == customDef.key })

        doc = PageFieldToggleRules.setFieldVisible(doc, EntityKind.FACTION, "f-corp", customDef.key, visible = true, now = 3_000L, device = "test")
        val afterShow = doc.index.faction("f-corp")!!
        val restoredView = FieldRows.build(doc, EntityKind.FACTION, "f-corp", afterShow.fields, LensPoint.Latest, afterShow.hiddenFieldKeys.toSet())
        assertEquals("H-01", restoredView.filled.first { it.fieldDefKey == customDef.key }.value)
    }

    @Test
    fun `event pages share one custom pool and toggle war vs politics categories per event`() {
        val c = ctx()
        var doc = baseDoc()
        val warPreset = PageFieldToggleRules.EVENT_PRESETS.first { it.id == "war" }
        val politicsPreset = PageFieldToggleRules.EVENT_PRESETS.first { it.id == "politics" }

        doc = PageFieldToggleRules.applyCategoryPreset(doc, EntityKind.EVENT, "e-war", warPreset, c)
        doc = PageFieldToggleRules.applyCategoryPreset(doc, EntityKind.EVENT, "e-treaty", politicsPreset, c)

        val warEvent = doc.index.event("e-war")!!
        val treatyEvent = doc.index.event("e-treaty")!!

        val warRows = FieldRows.build(doc, EntityKind.EVENT, "e-war", warEvent.fields, LensPoint.Latest, warEvent.hiddenFieldKeys.toSet())
        val treatyRows = FieldRows.build(doc, EntityKind.EVENT, "e-treaty", treatyEvent.fields, LensPoint.Latest, treatyEvent.hiddenFieldKeys.toSet())

        val warNames = (warRows.filled + warRows.empty).map { it.label }.toSet()
        val treatyNames = (treatyRows.filled + treatyRows.empty).map { it.label }.toSet()

        assertTrue("교전 세력" in warNames)
        assertTrue("사상자 · 피해" in warNames)
        assertTrue("사건 유형" in warNames)

        assertTrue("체결 당사국 · 세력" in treatyNames)
        assertTrue("조약 · 핵심 내용" in treatyNames)
        assertFalse("교전 세력" in treatyNames)
        assertTrue("사건 유형" in treatyNames)
    }
}
