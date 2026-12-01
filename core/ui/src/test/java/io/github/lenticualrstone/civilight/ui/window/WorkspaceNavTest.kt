package io.github.lenticualrstone.civilight.ui.window

import io.github.lenticualrstone.civilight.designsystem.icon.IconId
import io.github.lenticualrstone.civilight.model.Key
import io.github.lenticualrstone.civilight.navigation.CastList
import io.github.lenticualrstone.civilight.navigation.CharacterProfile
import io.github.lenticualrstone.civilight.navigation.EventDetail
import io.github.lenticualrstone.civilight.navigation.ExampleTour
import io.github.lenticualrstone.civilight.navigation.FactionCard
import io.github.lenticualrstone.civilight.navigation.Gallery
import io.github.lenticualrstone.civilight.navigation.HiddenProjectLock
import io.github.lenticualrstone.civilight.navigation.HoloExperiment
import io.github.lenticualrstone.civilight.navigation.Library
import io.github.lenticualrstone.civilight.navigation.MapEdit
import io.github.lenticualrstone.civilight.navigation.MapList
import io.github.lenticualrstone.civilight.navigation.MapView
import io.github.lenticualrstone.civilight.navigation.NewProject
import io.github.lenticualrstone.civilight.navigation.Onboarding
import io.github.lenticualrstone.civilight.navigation.OpenFile
import io.github.lenticualrstone.civilight.navigation.PlaceCard
import io.github.lenticualrstone.civilight.navigation.PlaceList
import io.github.lenticualrstone.civilight.navigation.ProjectHome
import io.github.lenticualrstone.civilight.navigation.ProjectSearch
import io.github.lenticualrstone.civilight.navigation.ProjectSettings
import io.github.lenticualrstone.civilight.navigation.RelationMap
import io.github.lenticualrstone.civilight.navigation.RestoreBackup
import io.github.lenticualrstone.civilight.navigation.Restoring
import io.github.lenticualrstone.civilight.navigation.Script
import io.github.lenticualrstone.civilight.navigation.Settings
import io.github.lenticualrstone.civilight.navigation.StoryStructure
import io.github.lenticualrstone.civilight.navigation.TermCard
import io.github.lenticualrstone.civilight.navigation.Timeline
import io.github.lenticualrstone.civilight.navigation.TimelineMap
import io.github.lenticualrstone.civilight.navigation.Walkthrough
import io.github.lenticualrstone.civilight.navigation.World
import io.github.lenticualrstone.civilight.navigation.WorldTab
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class WorkspaceNavTest {
    private val p: Key = "proj_1"
    private val k: Key = "item_1"

    @Test
    fun projectMode_mainItemsInOrderWithTwoDividers() {
        val s = WorkspaceNav.items(p)
        assertEquals(
            listOf(listOf("작품 홈", "원고", "세계관", "지도"), listOf("갤러리"), listOf("프로젝트 설정")),
            s.main.map { g -> g.map { it.label } },
        )
        assertEquals(
            listOf(IconId.Book, IconId.Edit, IconId.Globe, IconId.Map, IconId.Image, IconId.Sliders),
            s.main.flatten().map { it.icon },
        )
        assertEquals(listOf("서재로 이동", "빠른 메모", "가린 항목", "앱 설정"), s.footer.map { it.label })
    }

    @Test
    fun projectMode_relockAndOpenHiddenGroup() {
        val s = WorkspaceNav.items(p, hiddenGroupOpen = true, anythingOpen = true)
        assertEquals(listOf("서재로 이동", "빠른 메모", "가린 항목 · 열림", "다시 잠그기", "앱 설정"), s.footer.map { it.label })
        assertEquals(IconId.Unlock, s.footer.first { it.id == NavItemId.HIDDEN }.icon)
    }

    @Test
    fun libraryMode_items() {
        val s = WorkspaceNav.items(null)
        assertEquals(
            listOf(
                listOf("서재", "새 프로젝트", "가린 항목"),
                listOf("인물 템플릿", "빠른 메모", "라이프 레코더"),
                listOf("백업 · 복원", "휴지통"),
            ),
            s.main.map { g -> g.map { it.label } },
        )
        assertEquals(listOf("앱 설정"), s.footer.map { it.label })
    }

    @Test
    fun noRetiredItemsOrOldLabels() {
        val labels = (WorkspaceNav.items(p, anythingOpen = true).all + WorkspaceNav.items(null, anythingOpen = true).all).map { it.label }
        for (gone in listOf("인물", "연표", "점검", "세계", "설정", "인물 · 속성 템플릿")) assertFalse(gone, gone in labels)
        // 서재 mode keeps its 0.9.2 labels (`백업 · 복원` included); the 작품 mode labels are new copy.
        for (label in WorkspaceNav.items(p, hiddenGroupOpen = true, anythingOpen = true).all.map { it.label }) assertTrue("$label: ${io.github.lenticualrstone.civilight.designsystem.text.CopyLint.lint(label)}", io.github.lenticualrstone.civilight.designsystem.text.CopyLint.lint(label).isEmpty())
    }

    @Test
    fun isActive_table() {
        fun active(r: Any) = NavItemId.entries.filter { WorkspaceNav.isActive(it, r as io.github.lenticualrstone.civilight.navigation.Route) }
        assertEquals(listOf(NavItemId.PROJECT_HOME), active(ProjectHome(p)))
        assertEquals(listOf(NavItemId.SCRIPT), active(StoryStructure(p)))
        assertEquals(listOf(NavItemId.SCRIPT), active(Script(p)))
        for (r in listOf(
            World(p), World(p, WorldTab.FACTIONS), CastList(p), Timeline(p), TermCard(p, k), FactionCard(p, k),
            CharacterProfile(p, k), EventDetail(p, k), TimelineMap(p), RelationMap(p),
        )) assertEquals("$r", listOf(NavItemId.WORLDVIEW), active(r))
        for (r in listOf(MapList(p), MapView(p, k), MapEdit(p, k), PlaceList(p), PlaceCard(p, k))) {
            assertEquals("$r", listOf(NavItemId.MAP), active(r))
        }
        assertEquals(listOf(NavItemId.GALLERY), active(Gallery.ofProject(p)))
        assertEquals(listOf(NavItemId.PROJECT_SETTINGS), active(ProjectSettings(p)))
        assertEquals(listOf(NavItemId.LIBRARY), active(Library))
        assertEquals(listOf(NavItemId.APP_SETTINGS), active(Settings))
        assertFalse(NavItemId.entries.any { WorkspaceNav.isActive(it, null) })
    }

    @Test
    fun routes_ofPlainItems() {
        assertEquals(ProjectHome(p), WorkspaceNav.route(NavItemId.PROJECT_HOME, p))
        assertEquals(StoryStructure(p), WorkspaceNav.route(NavItemId.SCRIPT, p))
        assertEquals(Gallery.ofProject(p), WorkspaceNav.route(NavItemId.GALLERY, p))
        assertEquals(ProjectSettings(p), WorkspaceNav.route(NavItemId.PROJECT_SETTINGS, p))
        assertEquals(Library, WorkspaceNav.route(NavItemId.TO_LIBRARY, p))
        assertEquals(Settings, WorkspaceNav.route(NavItemId.APP_SETTINGS, null))
        assertNull(WorkspaceNav.route(NavItemId.WORLDVIEW, p))
        assertNull(WorkspaceNav.route(NavItemId.MAP, p))
    }

    @Test
    fun showsRail_notOnLockOrOneWayFlows() {
        for (r in listOf(Library, ProjectHome(p), StoryStructure(p), Script(p), World(p), MapList(p), MapView(p, k), Settings)) {
            assertTrue("$r", WorkspaceNav.showsRail(r))
        }
        for (r in listOf(
            null, HiddenProjectLock(p), Onboarding(), Walkthrough(), ExampleTour(p), NewProject(), OpenFile("content://x"),
            RestoreBackup, Restoring, HoloExperiment,
        )) assertFalse("$r", WorkspaceNav.showsRail(r))
    }

    @Test
    fun baseRoute_skipsOverlays() {
        assertEquals(World(p), WorkspaceNav.baseRoute(listOf(Library, ProjectHome(p), World(p), ProjectSearch(p))))
        assertEquals(ProjectHome(p), WorkspaceNav.baseRoute(listOf(Library, ProjectHome(p))))
        assertNull(WorkspaceNav.baseRoute(emptyList()))
    }
}
