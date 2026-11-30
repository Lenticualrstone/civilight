package io.github.lenticualrstone.civilight.feature.story

import io.github.lenticualrstone.civilight.feature.story.Fx.node
import io.github.lenticualrstone.civilight.feature.story.common.StoryActions
import io.github.lenticualrstone.civilight.feature.story.Fx.withUnit
import io.github.lenticualrstone.civilight.feature.story.home.HomeModel
import io.github.lenticualrstone.civilight.feature.story.home.HomeStartModel
import io.github.lenticualrstone.civilight.feature.story.home.HomeShortcut
import io.github.lenticualrstone.civilight.model.app.LensState
import io.github.lenticualrstone.civilight.model.position.LensPoint
import io.github.lenticualrstone.civilight.navigation.CanvasBoard
import io.github.lenticualrstone.civilight.navigation.CastList
import io.github.lenticualrstone.civilight.navigation.CheckCenter
import io.github.lenticualrstone.civilight.navigation.Gallery
import io.github.lenticualrstone.civilight.navigation.PageList
import io.github.lenticualrstone.civilight.model.project.WorldTimeMode
import io.github.lenticualrstone.civilight.model.open
import io.github.lenticualrstone.civilight.navigation.ProjectSettings
import io.github.lenticualrstone.civilight.navigation.StoryStructure
import io.github.lenticualrstone.civilight.navigation.Timeline
import io.github.lenticualrstone.civilight.navigation.World
import io.github.lenticualrstone.civilight.model.sample.ExampleKeys as K
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** 프로젝트 홈 (STO-01, STO-06, STO-13 chip; 20-story-time §4.14 STR-05). */
class HomeModelTest {
    private val doc = Fx.doc()
    private fun home(d: io.github.lenticualrstone.civilight.model.doc.ProjectDoc = doc, locked: Boolean = true, readOnly: Boolean = true) =
        HomeModel.build(d, readOnly, locked, Fx.today, Fx.zone)

    /** U-06: the head names the project; S-1 / S-4: home has no lens chip and no rating badge to build. */
    @Test
    fun headAndStatsOfTheExample() {
        val ui = home()
        assertEquals("잿빛 새벽의 등불", ui.name)
        assertEquals(listOf("7/10" to "1장 에피소드", "0" to "오늘 쓴 글자", "11" to "인물"), ui.stats.map { it.value to it.label })
        assertEquals("명령 또는 검색 · 인물 · 용어 · 대사", ui.commandHint)
        assertTrue(ui.readOnly)
    }

    /** S-1: a stored past lens changes nothing on home (no chip; the store opens a project at 최신, D9). */
    @Test
    fun aStoredPastLensLeavesHomeAsIs() {
        val d = doc.copy(app = doc.app.copy(view = doc.app.view.copy(lens = LensState(point = LensPoint.UnitEnd(K.EPISODE_1_5)))))
        assertEquals(home(), home(d))
    }

    @Test
    fun resumeOpensTheBlockItNames() {
        val resume = home().resume!!
        assertEquals("1-7 씬 3 · 꺼진 등불", resume.where)
        assertEquals("“바람이 잿더미를 쓸고 지나갔다. 꺼진 줄 알았던 오리지늄 등불이 한 번 깜박였다.”", resume.quote)
        assertEquals(K.BLOCK_044, resume.blockKey)
    }

    @Test
    fun resumeSkipsALockedHiddenSceneAndComesBackWhenUnlocked() {
        val hidden = doc.withUnit(K.SCENE_1_7_3) { it.copy(hidden = true) }
        assertFalse(home(hidden, locked = true).resume!!.where.startsWith("1-7 씬 3"))
        assertEquals(K.BLOCK_044, home(hidden, locked = false).resume!!.blockKey)
    }

    /** Rule 19: `바로 쓰기` never names a locked hidden first scene (or one under a hidden unit) by its title. */
    @Test
    fun quickWriteMasksALockedHiddenFirstScene() {
        val first = HomeStartModel.firstScene(doc)!!
        val titled = doc.withUnit(first) { it.copy(title = "비밀의 방") }
        assertTrue(HomeModel.quickWrite(titled, locked = true)!!.line.endsWith("비밀의 방"))
        val hidden = titled.withUnit(first) { it.copy(hidden = true) }
        val locked = HomeModel.quickWrite(hidden, locked = true)!!
        assertFalse(locked.line.contains("비밀의 방"))
        assertTrue(locked.line.endsWith("숨긴 씬"))
        assertTrue(HomeModel.quickWrite(hidden, locked = false)!!.line.endsWith("비밀의 방"))
        val parent = titled.index.unit(first)!!.parentKey!!
        val underHidden = titled.withUnit(parent) { it.copy(hidden = true) }
        assertFalse(HomeModel.quickWrite(underHidden, locked = true)!!.line.contains("비밀의 방"))
    }

    @Test
    fun emptyProjectHasNoResume() {
        val empty = doc.copy(episodes = doc.episodes.mapValues { (_, f) -> f.copy(blocks = emptyList()) })
        assertNull(home(empty).resume)
    }

    @Test
    fun str05_currentChapterRows() {
        val ui = home()
        assertEquals("Ⅰ 1장 · 등불지기", ui.listHeader)
        val lines = ui.rows.associate { it.code to "${it.code} | ${it.title} | ${it.status}" }
        assertEquals("1-7 | 잿빛 새벽의 등불 | 쓰는 중 · 씬 3", lines["1-7"])
        assertEquals("1-8 | — | 미정", lines["1-8"])
        assertEquals("1-5 | 갈림길 | 완료", lines["1-5"])
        assertEquals(10, ui.rows.size)
        val current = ui.rows.single { it.current }
        assertEquals(K.EPISODE_1_7, current.key)
        assertTrue(current.writing)
        assertFalse(ui.rows.single { it.code == "1-5" }.writing)
    }

    @Test
    fun shortcutsInBoardOrderAndTheirRoutes() {
        val ui = home()
        assertEquals(listOf("인물", "세계", "연표", "지도", "캔버스", "갤러리", "페이지", "점검 센터", "설정"), ui.shortcuts.map { it.label })
        assertTrue(HomeShortcut.SETTINGS.dim)
        val p = K.PROJECT
        assertEquals(
            listOf(
                StoryStructure(p), io.github.lenticualrstone.civilight.navigation.MarksList(p), CastList(p), World(p),
                io.github.lenticualrstone.civilight.navigation.MapList(p), Timeline(p), CanvasBoard(p),
                Gallery.ofProject(p), PageList(p), CheckCenter(p), ProjectSettings(p),
            ),
            HomeShortcut.entries.map { it.route(p) },
        )
    }

    @Test
    fun settingsKeepsItsOwnLastRow_GAL03() {
        val rows = HomeModel.shortcutRows(HomeModel.shortcuts(doc))
        assertEquals(listOf(3, 3, 2, 1), rows.map { it.size })
        assertEquals(listOf(HomeShortcut.SETTINGS), rows.last())
        assertTrue(rows.dropLast(1).all { HomeShortcut.SETTINGS !in it })
        val none = doc.copy(project = doc.project.copy(worldTime = doc.project.worldTime.copy(mode = WorldTimeMode.NONE.open())))
        val noTime = HomeModel.shortcutRows(HomeModel.shortcuts(none))
        assertEquals(listOf(3, 3, 1, 1), noTime.map { it.size })
        assertEquals(listOf(HomeShortcut.SETTINGS), noTime.last())
    }

    @Test
    fun twoLevelProjectListsEveryEpisodeWithoutHeader() {
        val d = Fx.mini(
            listOf("막", "장면"),
            node("A1", "첫 막", null, node("S1", "들판", "바람이 불었다."), node("S2")),
            node("A2", null, null, node("S3")),
        )
        val ui = home(d)
        assertNull(ui.listHeader)
        assertEquals(listOf("1막", "2막"), ui.rows.map { it.code })
        assertEquals("—", ui.rows[1].title)
        assertEquals("1/2" to "막", ui.stats.first().let { it.value to it.label })
        assertEquals("1막 장면 1 · 들판", ui.resume!!.where)
        // The empty `2막` marked `완료` counts and reads `완료` (STO-06 `ED`, emulator round 2).
        val marked = home(StoryActions.setDone(d, "A2", true, Fx.ctx()))
        assertEquals("2/2", marked.stats.first().value)
        assertEquals("완료", marked.rows[1].status)
    }

    @Test
    fun oneLevelProjectListsItsScenes() {
        val d = Fx.mini(listOf("씬"), node("S1", "첫 장", "바람이 불었다."), node("S2"))
        val ui = home(d)
        assertNull(ui.listHeader)
        assertEquals(listOf("씬 1" to "첫 장", "씬 2" to "—"), ui.rows.map { it.code to it.title })
        assertEquals(listOf("쓰는 중", "미정"), ui.rows.map { it.status })
        assertEquals("1/2" to "씬", ui.stats.first().let { it.value to it.label })
    }

    /** Rule 19: a locked hidden scene row is masked (its ⋯ asks to unlock); unlocked it is not. */
    @Test
    fun oneLevelLockedHiddenSceneRowIsMasked() {
        val d = Fx.mini(listOf("씬"), node("S1", "첫 장", "바람이 불었다."), node("S2", "비밀 회동", "글")).withUnit("S2") { it.copy(hidden = true) }
        assertEquals(listOf(false, true), home(d, locked = true).rows.map { it.masked })
        assertEquals(listOf(false, false), home(d, locked = false).rows.map { it.masked })
    }

    @Test
    fun fourLevelProjectUsesTheTopLevelAsChapter() {
        val d = Fx.mini(
            listOf("부", "장", "화", "씬"),
            node("P1", "첫 부", null, node("C1", "첫 장", null, node("E1", "첫 화", null, node("S1", null, "글")), node("E2"))),
        )
        val ui = home(d)
        assertEquals("Ⅰ 1부 · 첫 부", ui.listHeader)
        assertEquals(listOf("1-1-1", "1-1-2"), ui.rows.map { it.code })
        assertEquals("1/2" to "1부 화", ui.stats.first().let { it.value to it.label })
        assertEquals("화 2개 · 최신 1-1-1 씬 1", ui.meta)
    }

    /** Immersive head subtitle: episode count · latest scene; no rating badge (S-4). */
    @Test
    fun metaLineUnderTheImmersiveTitle() {
        val meta = home().meta
        assertTrue(meta, Regex("""에피소드 \d+개 · 최신 1-7 씬 3""").matches(meta))
        assertFalse(meta, meta.contains("R-"))

        val two = Fx.mini(listOf("막", "장면"), node("A1", "첫 막", null, node("S1", "들판", "바람이 불었다.")), node("A2", null, null, node("S3")))
        assertEquals("막 2개 · 최신 1막 장면 1", home(two).meta)
        val one = Fx.mini(listOf("씬"), node("S1", "첫 장", "바람이 불었다."), node("S2"))
        assertEquals("씬 2개 · 최신 씬 1", home(one).meta)
    }

    /** A locked hidden scene never reaches the subtitle (최신 = the 집필 선 scene, STO-01). */
    @Test
    fun metaLineSkipsALockedHiddenScene() {
        val hidden = doc.withUnit(K.SCENE_1_7_3) { it.copy(hidden = true) }
        assertFalse(home(hidden, locked = true).meta.endsWith("1-7 씬 3"))
        assertTrue(home(hidden, locked = false).meta.endsWith("최신 1-7 씬 3"))
    }
}

/** (0.2.0, N-41) The `할 일 · 복선` route's filter. */
class MarksListRouteTest {
    @org.junit.Test
    fun `the route filter is a mark state name, 열림 otherwise`() {
        val p = io.github.lenticualrstone.civilight.model.sample.ExampleKeys.PROJECT
        org.junit.Assert.assertEquals(
            io.github.lenticualrstone.civilight.model.marks.MarkState.OPEN,
            io.github.lenticualrstone.civilight.feature.story.home.MarksListRoute.filterOf(io.github.lenticualrstone.civilight.navigation.MarksList(p)),
        )
        val done = io.github.lenticualrstone.civilight.model.marks.MarkState.entries.last()
        org.junit.Assert.assertEquals(done, io.github.lenticualrstone.civilight.feature.story.home.MarksListRoute.filterOf(io.github.lenticualrstone.civilight.navigation.MarksList(p, done.name)))
        org.junit.Assert.assertEquals(
            io.github.lenticualrstone.civilight.model.marks.MarkState.OPEN,
            io.github.lenticualrstone.civilight.feature.story.home.MarksListRoute.filterOf(io.github.lenticualrstone.civilight.navigation.MarksList(p, "NOPE")),
        )
    }
}

/** (0.2.0, N-29) The story episode ⋯ and the script open `EpisodeVersionsSheet` with the same key. */
class EpisodeVersionKeyTest {
    @org.junit.Test
    fun `the episode row's key is the script's numbering unit of its scenes`() {
        val doc = io.github.lenticualrstone.civilight.model.sample.ExampleProject.build()
        val k = io.github.lenticualrstone.civilight.model.sample.ExampleKeys
        org.junit.Assert.assertEquals(k.EPISODE_1_7, doc.index.numberingUnitKeyOfScene(k.SCENE_1_7_3))
        val ctx = io.github.lenticualrstone.civilight.domain.actions.ActionContext(io.github.lenticualrstone.civilight.model.sample.ExampleClock.NOW)
        val kept = io.github.lenticualrstone.civilight.domain.actions.VersionActions.capture(
            doc, k.EPISODE_1_7, "11월 23일 · 초고", io.github.lenticualrstone.civilight.model.version.VersionOrigin.MANUAL, ctx,
        ).first
        val scriptKey = kept.index.numberingUnitKeyOfScene(k.SCENE_1_7_3)!!
        org.junit.Assert.assertEquals(
            listOf("11월 23일 · 초고"),
            io.github.lenticualrstone.civilight.domain.actions.VersionActions.versionsOf(kept, scriptKey).map { it.name }.takeLast(1),
        )
    }
}
