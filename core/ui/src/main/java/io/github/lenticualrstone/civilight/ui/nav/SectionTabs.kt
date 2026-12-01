package io.github.lenticualrstone.civilight.ui.nav

import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import io.github.lenticualrstone.civilight.designsystem.component.SegmentedControl
import io.github.lenticualrstone.civilight.model.Key
import io.github.lenticualrstone.civilight.navigation.CastList
import io.github.lenticualrstone.civilight.navigation.MapList
import io.github.lenticualrstone.civilight.navigation.Navigator
import io.github.lenticualrstone.civilight.navigation.PlaceList
import io.github.lenticualrstone.civilight.navigation.ProjectRoute
import io.github.lenticualrstone.civilight.navigation.Route
import io.github.lenticualrstone.civilight.navigation.Timeline
import io.github.lenticualrstone.civilight.navigation.World
import io.github.lenticualrstone.civilight.navigation.WorldTab
import io.github.lenticualrstone.civilight.navigation.popTo
import io.github.lenticualrstone.civilight.ui.feature.LocalFeatureDeps

/** (0.9.3) The tabs of 세계관, in their fixed order. `설정집` is the 용어 list. */
enum class WorldviewTab(val label: String) {
    LORE("설정집"),
    NATIONS("국가"),
    FACTIONS("세력"),
    CAST("인물"),
    TIMELINE("연표"),
    ;

    companion object {
        val labels: List<String> = entries.map { it.label }

        /** The tab drawn for a 세계관 list tab; the retired `PLACES` / `EVENTS` read as `설정집`. */
        fun of(tab: WorldTab): WorldviewTab = when (tab) {
            WorldTab.NATIONS -> NATIONS
            WorldTab.FACTIONS -> FACTIONS
            WorldTab.TERMS, WorldTab.PLACES, WorldTab.EVENTS -> LORE
        }
    }
}

/** (0.9.3) The tabs of the top-level 지도. */
enum class MapTab(val label: String) {
    MAPS("지도"),
    PLACES("장소"),
    ;

    companion object {
        val labels: List<String> = entries.map { it.label }
    }
}

/**
 * (0.9.3) Moving between the tabs of 세계관 (`설정집 · 국가 · 세력 · 인물 · 연표`) and 지도 (`지도 · 장소`). A tab
 * replaces the screen instead of stacking it, so moving between tabs grows the back stack by nothing.
 */
object SectionTabs {
    /** The head title of every 세계관 tab. */
    const val WORLDVIEW_TITLE = "세계관"

    /** Where [tab] goes. A `World` tab is explicit, so it never opens the tab remembered for the project. */
    fun route(tab: WorldviewTab, projectKey: Key): Route = when (tab) {
        WorldviewTab.LORE -> World(projectKey, WorldTab.TERMS, tabExplicit = true)
        WorldviewTab.NATIONS -> World(projectKey, WorldTab.NATIONS, tabExplicit = true)
        WorldviewTab.FACTIONS -> World(projectKey, WorldTab.FACTIONS, tabExplicit = true)
        WorldviewTab.CAST -> CastList(projectKey)
        WorldviewTab.TIMELINE -> Timeline(projectKey)
    }

    fun route(tab: MapTab, projectKey: Key): Route = when (tab) {
        MapTab.MAPS -> MapList(projectKey)
        MapTab.PLACES -> PlaceList(projectKey)
    }

    /**
     * Opens 세계관 from the drawer or rail: back to the 세계관 tab already in the stack (whichever tab), else
     * `World`. A tab route is never equal to `World(projectKey)`, so a plain push would stack a second one.
     */
    fun openWorldview(navigator: Navigator, projectKey: Key) {
        if (!navigator.popTo { isWorldviewRoute(it) && (it as? ProjectRoute)?.projectKey == projectKey }) navigator.push(World(projectKey))
    }

    /** Opens 지도 from the drawer or rail: back to `지도` or `장소` already in the stack, else `MapList`. */
    fun openMapSection(navigator: Navigator, projectKey: Key) {
        if (!navigator.popTo { isMapSectionRoute(it) && (it as? ProjectRoute)?.projectKey == projectKey }) navigator.push(MapList(projectKey))
    }

    /**
     * Leaves the list [from] for [to]. On the inner screen a detail may be open beside the list (the top of the
     * stack is then the detail, not the list): it is closed first, so the list itself is the one replaced.
     */
    fun go(navigator: Navigator, from: Route, to: Route) {
        if (from == to) return
        navigator.popTo(from)
        navigator.replace(to)
    }
}

/**
 * (0.9.3) The 세계관 tab row on the screen [from] (its own route), showing [current]. [onLocal] handles a tab the
 * screen shows by itself (the `World` screen's 설정집 · 국가 · 세력) and returns true; any other tab moves with
 * [SectionTabs.go].
 */
@Composable
fun WorldviewTabs(
    current: WorldviewTab,
    from: Route,
    projectKey: Key,
    modifier: Modifier = Modifier,
    onLocal: (WorldviewTab) -> Boolean = { false },
) {
    val navigator = LocalFeatureDeps.current.navigator
    SegmentedControl(
        options = WorldviewTab.labels,
        selectedIndex = current.ordinal,
        onSelect = { i ->
            val tab = WorldviewTab.entries[i]
            if (tab != current && !onLocal(tab)) SectionTabs.go(navigator, from, SectionTabs.route(tab, projectKey))
        },
        modifier = modifier,
    )
}

/** (0.9.3) The 지도 tab row (`지도 · 장소`) on the screen [from], showing [current]. */
@Composable
fun MapTabs(current: MapTab, from: Route, projectKey: Key, modifier: Modifier = Modifier) {
    val navigator = LocalFeatureDeps.current.navigator
    SegmentedControl(
        options = MapTab.labels,
        selectedIndex = current.ordinal,
        onSelect = { i ->
            val tab = MapTab.entries[i]
            if (tab != current) SectionTabs.go(navigator, from, SectionTabs.route(tab, projectKey))
        },
        modifier = modifier,
    )
}

/** The 세계관 routes (for the drawer and rail to light one entry for all five tabs). */
fun isWorldviewRoute(route: Any?): Boolean = route is World || route is CastList || route is Timeline

/** The 지도 routes: the map list and the place list. */
fun isMapSectionRoute(route: Any?): Boolean = route is MapList || route is PlaceList
