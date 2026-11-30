package io.github.lenticualrstone.civilight.model

import io.github.lenticualrstone.civilight.model.app.ProfileTabKind
import io.github.lenticualrstone.civilight.model.app.ProfileTabPreset
import io.github.lenticualrstone.civilight.model.cast.Character
import io.github.lenticualrstone.civilight.model.cast.ColorSwatch
import io.github.lenticualrstone.civilight.model.cast.EntityKind
import io.github.lenticualrstone.civilight.model.cast.FieldDef
import io.github.lenticualrstone.civilight.model.cast.FieldType
import io.github.lenticualrstone.civilight.model.json.CivilightJson
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** (2026-11-30) Character card: `palette`, `FieldDef.profileTab` and the new default tabs. */
class CharacterCardJsonTest {
    private val character = Character(key = "C1", recordNo = 1, name = "리엔", order = "V")
    private val def = FieldDef(key = "F1", entityKind = EntityKind.CHARACTER.open(), name = "코드네임", type = FieldType.SHORT_TEXT.open(), order = "V")

    @Test
    fun anOlderCharacterReadsWithAnEmptyPaletteAndIsWrittenUnchanged() {
        val text = CivilightJson.encode(Character.serializer(), character)
        assertFalse(text.contains("palette"))
        val read = CivilightJson.decode(Character.serializer(), text)
        assertTrue(read.palette.isEmpty())
        assertEquals(text, CivilightJson.encode(Character.serializer(), read))
    }

    @Test
    fun aPaletteRoundTrips() {
        val with = character.copy(palette = listOf(ColorSwatch("머리카락", "잿빛 은발", "#A9B4C2"), ColorSwatch("눈", "호박", "#C8862A")))
        val read = CivilightJson.decode(Character.serializer(), CivilightJson.encode(Character.serializer(), with))
        assertEquals(with.palette, read.palette)
    }

    @Test
    fun anOlderFieldHasNoTabAndATabRoundTrips() {
        val text = CivilightJson.encode(FieldDef.serializer(), def)
        assertFalse(text.contains("profileTab"))
        assertNull(CivilightJson.decode(FieldDef.serializer(), text).profileTab)
        val tabbed = def.copy(profileTab = "looks")
        assertEquals("looks", CivilightJson.decode(FieldDef.serializer(), CivilightJson.encode(FieldDef.serializer(), tabbed)).profileTab)
    }

    @Test
    fun theDefaultTabsAreTheSixAndSpeechAndSecretAreOff() {
        val tabs = ProfileTabPreset.STANDARD.defaultTabs()
        assertEquals(listOf("개요", "외형", "장비 및 능력", "작중 행적", "여담", "기획 의도"), tabs.filter { it.enabled }.map { it.label })
        assertEquals(setOf(ProfileTabKind.SPEECH, ProfileTabKind.SECRET), tabs.filter { !it.enabled }.map { it.kind }.toSet())
        assertEquals(tabs.size, tabs.map { it.id }.toSet().size)
    }

    @Test
    fun aSavedCopyOfTheOldDefaultMigratesAndOtherListsStay() {
        assertTrue(ProfileTabPreset.migrateCustom(ProfileTabPreset.LEGACY_STANDARD).isEmpty())
        val custom = ProfileTabPreset.LEGACY_STANDARD.map { if (it.id == "past") it.copy(enabled = false) else it }
        assertEquals(custom, ProfileTabPreset.migrateCustom(custom))
        assertTrue(ProfileTabPreset.migrateCustom(emptyList()).isEmpty())
    }
}
