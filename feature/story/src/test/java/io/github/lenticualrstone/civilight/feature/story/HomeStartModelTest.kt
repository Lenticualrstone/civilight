package io.github.lenticualrstone.civilight.feature.story

import io.github.lenticualrstone.civilight.feature.story.Fx.node
import io.github.lenticualrstone.civilight.feature.story.Fx.withUnit
import io.github.lenticualrstone.civilight.feature.story.home.HomeFactId
import io.github.lenticualrstone.civilight.feature.story.home.HomeModel
import io.github.lenticualrstone.civilight.feature.story.home.HomeNewScene
import io.github.lenticualrstone.civilight.feature.story.home.HomeRecentKind
import io.github.lenticualrstone.civilight.feature.story.home.HomeShortcut
import io.github.lenticualrstone.civilight.feature.story.home.HomeStartModel
import io.github.lenticualrstone.civilight.model.doc.ProjectDoc
import io.github.lenticualrstone.civilight.model.open
import io.github.lenticualrstone.civilight.model.project.WorldTimeMode
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** 프로젝트 홈 as a dashboard (2026-11-30): facts, `바로 쓰기`, `+ 씬` · `+ 화`, marks, recent edits, shortcuts. */
class HomeStartModelTest {
    private val fresh = Fx.mini(listOf("장", "에피소드", "씬"), node("C1", null, null, node("E1", null, null, node("S1"), node("S2"))))

    private fun ui(doc: ProjectDoc, locked: Boolean = false, readOnly: Boolean = false) =
        HomeModel.build(doc, readOnly = readOnly, locked = locked, today = Fx.today, zone = Fx.zone)

    @Test
    fun firstSceneFollowsTheFirstUnitOfEveryLevel() {
        assertEquals("S1", HomeStartModel.firstScene(fresh))
        assertNull(HomeStartModel.firstScene(Fx.mini(listOf("장", "에피소드", "씬"), node("C1"))))
        assertEquals("A1", HomeStartModel.firstScene(Fx.mini(listOf("씬"), node("A1"), node("A2"))))
    }

    @Test
    fun quickWriteOnlyWhileThereIsNothingToResume() {
        val new = ui(fresh)
        assertNull(new.resume)
        assertEquals("1장 · 에피소드 1-1 · 씬 1", new.quickWrite!!.line)
        assertEquals("S1", new.quickWrite!!.sceneKey)
        val written = ui(Fx.doc())
        assertNotNull(written.resume)
        assertNull(written.quickWrite)
    }

    @Test
    fun factsRowsInOrder() {
        val facts = ui(Fx.doc()).facts
        assertEquals(listOf(HomeFactId.RATING, HomeFactId.STRUCTURE, HomeFactId.TIME, HomeFactId.TODAY, HomeFactId.CAST), facts.map { it.id })
        assertEquals(listOf("등급", "구조", "시간", "오늘 쓴 글자", "인물"), facts.map { it.label })
        assertEquals("장 › 에피소드 › 씬", facts[1].value)
        assertEquals("연도만 · 1200년", facts[2].value)
        val none = Fx.doc().let { it.copy(project = it.project.copy(worldTime = it.project.worldTime.copy(mode = WorldTimeMode.NONE.open()))) }
        assertEquals("시간 없이", ui(none).facts[2].value)
    }

    @Test
    fun newSceneGoesAfterTheLastSceneOfTheEpisodeBeingWritten() {
        assertEquals(HomeNewScene("E1", "S2"), ui(fresh).newScene)
        val one = Fx.mini(listOf("씬"), node("A1"), node("A2"))
        assertEquals(HomeNewScene(null, "A2"), ui(one).newScene)
        assertFalse(ui(one).canAddEpisode)
        assertTrue(ui(fresh).canAddEpisode)
        assertEquals("E1", ui(fresh).newEpisodeAfter)
    }

    @Test
    fun shortcutsAreTheDashboardRows() {
        assertEquals(
            listOf(HomeShortcut.CAST, HomeShortcut.WORLD, HomeShortcut.TIMELINE, HomeShortcut.MAP, HomeShortcut.CANVAS, HomeShortcut.GALLERY, HomeShortcut.PAGES, HomeShortcut.CHECKS, HomeShortcut.SETTINGS),
            ui(Fx.doc()).shortcuts,
        )
    }

    @Test
    fun recentEditsNewestFirstWithoutLockedHiddenOnes() {
        val doc = Fx.doc()
        val recent = ui(doc, locked = false).recent
        assertTrue(recent.size <= HomeModel.LIST_MAX)
        assertTrue(recent.all { it.kind in HomeRecentKind.entries })
        val newest = doc.cast.characters.filter { it.deletedAt == null }.maxByOrNull { it.updatedAt }!!
        val hidden = doc.copy(cast = doc.cast.copy(characters = doc.cast.characters.map { if (it.key == newest.key) it.copy(hidden = true, updatedAt = Long.MAX_VALUE) else it }))
        assertEquals(newest.key, ui(hidden, locked = false).recent.first().key)
        assertTrue(ui(hidden, locked = true).recent.none { it.key == newest.key })
    }

    @Test
    fun theStoryLabelNamesTheCurrentChapter() {
        val u = ui(Fx.doc())
        assertTrue(u.storyLabel, u.storyLabel.startsWith("스토리 · "))
        assertEquals("스토리", ui(Fx.mini(listOf("씬"), node("A1"))).storyLabel)
    }

    @Test
    fun openMarksLeaveOutLockedHiddenScenes() {
        val u = ui(Fx.doc(), locked = true)
        assertTrue(u.marks.size <= HomeModel.LIST_MAX)
        assertTrue(u.openMarks >= u.marks.size)
        val hiddenAll = Fx.doc().let { d -> d.story.units.fold(d) { acc, unit -> acc.withUnit(unit.key) { it.copy(hidden = true) } } }
        assertEquals(0, ui(hiddenAll, locked = true).openMarks)
    }
}
