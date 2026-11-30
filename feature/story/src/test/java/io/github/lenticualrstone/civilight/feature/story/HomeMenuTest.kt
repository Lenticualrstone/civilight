package io.github.lenticualrstone.civilight.feature.story

import io.github.lenticualrstone.civilight.feature.story.home.HomeMenuAction
import io.github.lenticualrstone.civilight.feature.story.home.HomeMenuAction.BACKUP
import io.github.lenticualrstone.civilight.feature.story.home.HomeMenuAction.EXPORT
import io.github.lenticualrstone.civilight.feature.story.home.HomeMenuAction.HIDE
import io.github.lenticualrstone.civilight.feature.story.home.HomeMenuAction.SETTINGS
import io.github.lenticualrstone.civilight.feature.story.home.HomeMenuAction.TRASH
import io.github.lenticualrstone.civilight.feature.story.home.HomeMenuAction.UNHIDE
import io.github.lenticualrstone.civilight.feature.story.home.HomeModel
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Home head `⋯` (dashboard decision 3, 2026-11-30): `프로젝트 숨기기` / `숨김 풀기` beside 내보내기 · 백업. */
class HomeMenuTest {
    @Test
    fun `an editable visible project offers every row, 숨기기 first`() {
        assertEquals(listOf(HIDE, EXPORT, BACKUP, TRASH, SETTINGS), HomeMenuAction.shown(readOnly = false, hidden = false))
        assertEquals("프로젝트 숨기기", HIDE.label)
    }

    @Test
    fun `a read-only project has no 숨기기, 내보내기 or 백업`() {
        assertEquals(listOf(TRASH, SETTINGS), HomeMenuAction.shown(readOnly = true, hidden = false))
    }

    @Test
    fun `a hidden project offers 숨김 풀기 in place of 숨기기`() {
        assertEquals(listOf(UNHIDE, EXPORT, BACKUP, TRASH, SETTINGS), HomeMenuAction.shown(readOnly = false, hidden = true))
        assertEquals("숨김 풀기", UNHIDE.label)
    }

    @Test
    fun `a read-only project never offers 숨김 풀기`() {
        assertEquals(listOf(TRASH, SETTINGS), HomeMenuAction.shown(readOnly = true, hidden = true))
    }

    @Test
    fun `home knows whether the project is hidden`() {
        val doc = Fx.doc()
        fun home(hidden: Boolean) = HomeModel.build(
            doc.copy(project = doc.project.copy(protections = doc.project.protections.copy(hidden = hidden))),
            readOnly = false, locked = true, today = Fx.today, zone = Fx.zone, fileExists = { true },
        )
        assertFalse(home(false).hidden)
        assertTrue(home(true).hidden)
    }
}
