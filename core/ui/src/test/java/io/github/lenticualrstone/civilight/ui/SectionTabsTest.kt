package io.github.lenticualrstone.civilight.ui

import androidx.navigation3.runtime.NavKey
import io.github.lenticualrstone.civilight.model.app.MiniRailProjectItem
import io.github.lenticualrstone.civilight.model.app.PaneSplit
import io.github.lenticualrstone.civilight.navigation.BackStackNavigator
import io.github.lenticualrstone.civilight.navigation.CastList
import io.github.lenticualrstone.civilight.navigation.MapList
import io.github.lenticualrstone.civilight.navigation.PlaceCard
import io.github.lenticualrstone.civilight.navigation.PlaceList
import io.github.lenticualrstone.civilight.navigation.ProjectHome
import io.github.lenticualrstone.civilight.navigation.TermCard
import io.github.lenticualrstone.civilight.navigation.Timeline
import io.github.lenticualrstone.civilight.navigation.World
import io.github.lenticualrstone.civilight.navigation.WorldTab
import io.github.lenticualrstone.civilight.ui.nav.ListDetailPairs
import io.github.lenticualrstone.civilight.ui.nav.MapTab
import io.github.lenticualrstone.civilight.ui.nav.SectionTabs
import io.github.lenticualrstone.civilight.ui.nav.WorldviewTab
import io.github.lenticualrstone.civilight.ui.nav.isMapSectionRoute
import io.github.lenticualrstone.civilight.ui.nav.isWorldviewRoute
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** (0.9.3) The 세계관 and 지도 tab rows: labels, order and how a tab moves on the back stack. */
class SectionTabsTest {
    private val p = "P"

    @Test
    fun `tab labels and order are fixed`() {
        assertEquals(listOf("설정집", "국가", "세력", "인물", "연표"), WorldviewTab.labels)
        assertEquals(listOf("지도", "장소"), MapTab.labels)
    }

    @Test
    fun `a tab replaces the list instead of stacking it`() {
        val stack = mutableListOf<NavKey>(ProjectHome(p), World(p))
        val nav = BackStackNavigator(stack)
        var from: io.github.lenticualrstone.civilight.navigation.Route = World(p)
        for (tab in listOf(WorldviewTab.CAST, WorldviewTab.TIMELINE, WorldviewTab.LORE, WorldviewTab.FACTIONS, WorldviewTab.CAST)) {
            val to = SectionTabs.route(tab, p)
            SectionTabs.go(nav, from, to)
            assertEquals(2, stack.size)
            assertEquals(to, stack.last())
            from = to
        }
    }

    @Test
    fun `a tab closes an open detail first and replaces only the list`() {
        val stack = mutableListOf<NavKey>(ProjectHome(p), World(p), TermCard(p, "T"))
        SectionTabs.go(BackStackNavigator(stack), World(p), SectionTabs.route(WorldviewTab.CAST, p))
        assertEquals(listOf<NavKey>(ProjectHome(p), CastList(p)), stack)

        val places = mutableListOf<NavKey>(ProjectHome(p), PlaceList(p), PlaceCard(p, "K"))
        SectionTabs.go(BackStackNavigator(places), PlaceList(p), SectionTabs.route(MapTab.MAPS, p))
        assertEquals(listOf<NavKey>(ProjectHome(p), MapList(p)), places)
    }

    @Test
    fun `the drawer 세계관 and 지도 items return to the tab already open`() {
        val stack = mutableListOf<NavKey>(ProjectHome(p), World(p, WorldTab.NATIONS, tabExplicit = true), TermCard(p, "T"))
        val nav = BackStackNavigator(stack)
        SectionTabs.openWorldview(nav, p)
        assertEquals(listOf<NavKey>(ProjectHome(p), World(p, WorldTab.NATIONS, tabExplicit = true)), stack)
        stack[1] = Timeline(p)
        SectionTabs.openWorldview(nav, p)
        assertEquals(2, stack.size)
        SectionTabs.openMapSection(nav, p)
        assertEquals(listOf<NavKey>(ProjectHome(p), Timeline(p), MapList(p)), stack)
        stack[2] = PlaceList(p)
        SectionTabs.openMapSection(nav, p)
        assertEquals(PlaceList(p), stack.last())
        assertEquals(3, stack.size)
    }

    @Test
    fun `cast to lore opens lore whatever tab was remembered`() {
        val to = SectionTabs.route(WorldviewTab.LORE, p)
        assertEquals(World(p, WorldTab.TERMS, tabExplicit = true), to)
        assertEquals(World(p, WorldTab.NATIONS, tabExplicit = true), SectionTabs.route(WorldviewTab.NATIONS, p))
        assertEquals(Timeline(p), SectionTabs.route(WorldviewTab.TIMELINE, p))
        assertEquals(PlaceList(p), SectionTabs.route(MapTab.PLACES, p))
    }

    @Test
    fun `retired world tabs draw as lore`() {
        assertEquals(WorldviewTab.LORE, WorldviewTab.of(WorldTab.PLACES))
        assertEquals(WorldviewTab.LORE, WorldviewTab.of(WorldTab.EVENTS))
        assertEquals(WorldviewTab.FACTIONS, WorldviewTab.of(WorldTab.FACTIONS))
    }

    @Test
    fun `section membership and the place list pairs`() {
        assertTrue(isWorldviewRoute(World(p)) && isWorldviewRoute(CastList(p)) && isWorldviewRoute(Timeline(p)))
        assertFalse(isWorldviewRoute(PlaceList(p)))
        assertTrue(isMapSectionRoute(MapList(p)) && isMapSectionRoute(PlaceList(p)))
        assertTrue(ListDetailPairs.isPair(PlaceList(p), PlaceCard(p, "K")))
        assertFalse(ListDetailPairs.isPair(PlaceList("Q"), PlaceCard(p, "K")))
        assertTrue(ListDetailPairs.isList(PlaceList(p)))
        assertEquals(PaneSplit.Modules.PLACES, ListDetailPairs.moduleOf(PlaceList(p)))
    }

    @Test
    fun `the drawer, rail and picker leave out 인물 · 연표 · 점검 but stored lists keep them`() {
        val stored = MiniRailProjectItem.DEFAULT
        assertEquals(listOf(MiniRailProjectItem.SCRIPT, MiniRailProjectItem.WORLD, MiniRailProjectItem.MAP), MiniRailProjectItem.shown(stored))
        assertTrue(MiniRailProjectItem.CAST in stored && MiniRailProjectItem.TIMELINE in stored)
    }
}
