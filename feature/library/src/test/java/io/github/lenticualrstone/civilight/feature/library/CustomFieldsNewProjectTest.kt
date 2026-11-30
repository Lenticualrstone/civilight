package io.github.lenticualrstone.civilight.feature.library

import io.github.lenticualrstone.civilight.feature.library.newproject.CustomFieldDraft
import io.github.lenticualrstone.civilight.feature.library.newproject.CustomFieldSeeds
import io.github.lenticualrstone.civilight.feature.library.newproject.NewProjectForm
import io.github.lenticualrstone.civilight.feature.library.newproject.NewProjectRules
import io.github.lenticualrstone.civilight.feature.library.newproject.ProjectCreator
import io.github.lenticualrstone.civilight.model.app.RatingDefaults
import io.github.lenticualrstone.civilight.model.cast.EntityKind
import io.github.lenticualrstone.civilight.model.cast.FieldLinkTargetKind
import io.github.lenticualrstone.civilight.model.cast.FieldType
import io.github.lenticualrstone.civilight.model.project.FieldBundle
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class CustomFieldsNewProjectTest {

    @Test
    fun `custom reordered fields with types, units, options, links, and secret flag are created in exact order`() {
        val base = CustomFieldSeeds.subculturePreset()
        val reordered = CustomFieldSeeds.move(base, 0, 2) + CustomFieldDraft(
            id = "u-custom-1",
            name = "호감도",
            type = FieldType.NUMBER,
            unit = "pt",
            inHeader = true,
            isSecret = true,
        )
        val form = NewProjectForm(
            name = "테스트 작품",
            customFields = reordered,
        )

        val row = NewProjectRules.bundleRow(form, emptyList(), hiddenUnlocked = false)
        assertEquals("인물 항목", row.first)
        assertEquals("사용자 지정 (${reordered.size}) ›", row.third)

        val created = ProjectCreator.build(
            form = form,
            defaults = RatingDefaults(),
            ctx = LibFx.ctx(),
            bundleSource = null,
        )
        val defs = created.doc.index.fieldDefs(EntityKind.CHARACTER)
        assertEquals(reordered.map { it.name }, defs.map { it.name })
        assertEquals("사용자 지정", created.doc.project.cast.bundleName.character)

        val affinity = defs.last()
        assertEquals("호감도", affinity.name)
        assertEquals(FieldType.NUMBER, affinity.type.known)
        assertEquals("pt", affinity.unit)
        assertTrue(affinity.inHeader)
        assertTrue(affinity.isSecret)

        val affiliation = defs.first { it.name == "소속" }
        assertEquals(FieldType.LINK, affiliation.type.known)
        assertEquals(FieldLinkTargetKind.FACTION, affiliation.linkTargetKind?.known)
    }

    @Test
    fun `seeding from another project copies definitions for editing before creation`() {
        val sourceDoc = LibFx.ashen()
        val seeded = CustomFieldSeeds.fromProject(sourceDoc)
        assertTrue(seeded.isNotEmpty())
        val trimmed = seeded.take(2) + CustomFieldDraft("u-new", "무기", FieldType.SHORT_TEXT, inList = true)
        val form = NewProjectForm(
            name = "파생 작품",
            bundle = FieldBundle.FROM_PROJECT,
            bundleSourceKey = sourceDoc.key,
            customFields = trimmed,
        )
        val created = ProjectCreator.build(
            form = form,
            defaults = RatingDefaults(),
            ctx = LibFx.ctx(),
            bundleSource = sourceDoc,
        )
        val defs = created.doc.index.fieldDefs(EntityKind.CHARACTER)
        assertEquals(trimmed.map { it.name }, defs.map { it.name })
    }

    @Test
    fun `a computed field seeded from another project keeps its custom source in the new project`() {
        val source = ProjectCreator.build(
            form = NewProjectForm(
                name = "원본",
                customFields = listOf(
                    CustomFieldDraft(id = "u-birth", name = "태어난 날", type = FieldType.DATE),
                    CustomFieldDraft(id = "u-age", name = "나이", type = FieldType.CALC, calcSourceOrigin = "custom:u-birth"),
                ),
            ),
            defaults = RatingDefaults(),
            ctx = LibFx.ctx(),
            bundleSource = null,
        ).doc
        // A project whose own fields carry no bundle origin (fields added by hand).
        val sourceDoc = source.copy(project = source.project.copy(fieldDefs = source.project.fieldDefs.map { it.copy(bundleOrigin = null) }))
        val sourceDefs = sourceDoc.index.fieldDefs(EntityKind.CHARACTER)
        val sourceBirth = sourceDefs.first { it.name == "태어난 날" }
        assertEquals(sourceBirth.key, sourceDefs.first { it.name == "나이" }.calc?.sourceFieldDefKey)

        val seeded = CustomFieldSeeds.fromProject(sourceDoc)
        val seededAge = seeded.first { it.name == "나이" }
        assertEquals(seeded.first { it.name == "태어난 날" }.origin, seededAge.calcSourceOrigin)

        val created = ProjectCreator.build(
            form = NewProjectForm(name = "파생 작품", bundle = FieldBundle.FROM_PROJECT, bundleSourceKey = sourceDoc.key, customFields = seeded),
            defaults = RatingDefaults(),
            ctx = LibFx.ctx(),
            bundleSource = sourceDoc,
        )
        val defs = created.doc.index.fieldDefs(EntityKind.CHARACTER)
        val birth = defs.first { it.name == "태어난 날" }
        val age = defs.first { it.name == "나이" }
        assertEquals(birth.key, age.calc?.sourceFieldDefKey)
    }

    @Test
    fun `custom nation-faction and event fields are created in exact order alongside character fields`() {
        val facFields = CustomFieldSeeds.move(CustomFieldSeeds.nationPreset(), 0, 2) + CustomFieldDraft(
            id = "u-fac-1",
            name = "수도 방어력",
            type = FieldType.NUMBER,
            unit = "등급",
        )
        val evtFields = CustomFieldSeeds.eventWarPreset() + CustomFieldDraft(
            id = "u-evt-1",
            name = "핵심 유물",
            type = FieldType.LINK,
            linkTargetKind = FieldLinkTargetKind.TERM,
        )
        val form = NewProjectForm(
            name = "세계관 테스트",
            customFields = CustomFieldSeeds.fromBundle(FieldBundle.BASIC),
            customFactionFields = facFields,
            customEventFields = evtFields,
        )

        val row = NewProjectRules.bundleRow(form, emptyList(), hiddenUnlocked = false)
        assertTrue(row.third.contains("국가 ${facFields.size}"))
        assertTrue(row.third.contains("사건 ${evtFields.size}"))

        val created = ProjectCreator.build(
            form = form,
            defaults = RatingDefaults(),
            ctx = LibFx.ctx(),
            bundleSource = null,
        )
        assertEquals(facFields.map { it.name }, created.doc.index.fieldDefs(EntityKind.FACTION).map { it.name })
        assertEquals(evtFields.map { it.name }, created.doc.index.fieldDefs(EntityKind.EVENT).map { it.name })
        assertEquals("사용자 지정", created.doc.project.cast.bundleName.faction)
        assertEquals("사용자 지정", created.doc.project.cast.bundleName.event)

        // Copying from that project carries Character, Faction, and Event definitions together
        val copied = ProjectCreator.build(
            form = NewProjectForm(name = "후속작", bundle = FieldBundle.FROM_PROJECT, bundleSourceKey = created.doc.key),
            defaults = RatingDefaults(),
            ctx = LibFx.ctx(),
            bundleSource = created.doc,
        )
        assertEquals(facFields.map { it.name }, copied.doc.index.fieldDefs(EntityKind.FACTION).map { it.name })
        assertEquals(evtFields.map { it.name }, copied.doc.index.fieldDefs(EntityKind.EVENT).map { it.name })
    }
}
