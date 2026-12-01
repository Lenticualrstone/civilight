@file:JvmName("WorldEntries")

package io.github.lenticualrstone.civilight.feature.world

import androidx.navigation3.runtime.EntryProviderScope
import androidx.navigation3.runtime.NavKey
import io.github.lenticualrstone.civilight.feature.world.faction.FactionCardScreen
import io.github.lenticualrstone.civilight.feature.world.list.PlaceListScreen
import io.github.lenticualrstone.civilight.feature.world.list.WorldScreen
import io.github.lenticualrstone.civilight.feature.world.place.PlaceCardScreen
import io.github.lenticualrstone.civilight.feature.world.term.LinkCandidatesSheetContent
import io.github.lenticualrstone.civilight.feature.world.term.TermCardScreen
import io.github.lenticualrstone.civilight.feature.world.term.registerRevealSheets
import io.github.lenticualrstone.civilight.feature.world.time.EventCreateSheetContent
import io.github.lenticualrstone.civilight.feature.world.time.EventDetailScreen
import io.github.lenticualrstone.civilight.feature.world.time.TimelineMapScreen
import io.github.lenticualrstone.civilight.feature.world.travel.TravelModesScreen
import io.github.lenticualrstone.civilight.feature.world.time.TimelineScreen
import io.github.lenticualrstone.civilight.feature.world.time.WorldTimeScreen
import io.github.lenticualrstone.civilight.navigation.EventCreateSheet
import io.github.lenticualrstone.civilight.navigation.EventDetail
import io.github.lenticualrstone.civilight.navigation.LinkCandidatesSheet
import io.github.lenticualrstone.civilight.navigation.Timeline
import io.github.lenticualrstone.civilight.navigation.TimelineMap
import io.github.lenticualrstone.civilight.navigation.TravelModes
import io.github.lenticualrstone.civilight.navigation.WorldCalendar
import io.github.lenticualrstone.civilight.navigation.FactionCard
import io.github.lenticualrstone.civilight.navigation.PlaceCard
import io.github.lenticualrstone.civilight.navigation.PlaceList
import io.github.lenticualrstone.civilight.navigation.TermCard
import io.github.lenticualrstone.civilight.navigation.World
import io.github.lenticualrstone.civilight.ui.feature.FeatureDeps

/**
 * The world area's entries (shell.md §1). Every world route is registered: `World` (WLD-01 … 05),
 * `TermCard` (WLD-08), `PlaceCard` (WLD-09, 63), `FactionCard` (WLD-10), `Timeline` (WLD-31, 34),
 * `EventDetail` (WLD-32/33), `WorldCalendar` (WLD-29/30), `TimelineMap` (WLD-64/65) and
 * `TravelModes` (WLD-47); the WORLD shared sheets `EventCreateSheet` (WLD-32) and
 * `LinkCandidatesSheet` (WLD-23); and the reveal sheets (WLD-18/28).
 */
fun EntryProviderScope<NavKey>.worldEntries(deps: FeatureDeps) {
    entry<World> { route -> WorldScreen(route, deps) }
    // (0.9.3) 지도 › 장소 (was the 세계 `장소` tab).
    entry<PlaceList> { route -> PlaceListScreen(route, deps) }
    // (0.9.3) 태그 모아보기: from the 세계관 tag row and `#` search rows.
    entry<io.github.lenticualrstone.civilight.navigation.TagItems> { route ->
        io.github.lenticualrstone.civilight.feature.world.tag.TagItemsScreen(route, deps)
    }
    entry<TermCard> { route -> TermCardScreen(route, deps) }
    entry<PlaceCard> { route -> PlaceCardScreen(route, deps) }
    entry<FactionCard> { route -> FactionCardScreen(route, deps) }
    entry<Timeline> { route -> TimelineScreen(route, deps) }
    entry<EventDetail> { route -> EventDetailScreen(route, deps) }
    entry<WorldCalendar> { route -> WorldTimeScreen(route, deps) }
    entry<TimelineMap> { route -> TimelineMapScreen(route, deps) }
    // (0.3.0, WLD-47, WLD-75) `이동 수단` is back with the distances; its entry is `프로젝트 설정 › 이동 수단`.
    entry<TravelModes> { route -> TravelModesScreen(route, deps) }
    // (2026-11-26) `묶음 기준` (board `ImmPlaceRules`): from `프로젝트 설정` and the place card's `소속 기준 고르기`.
    entry<io.github.lenticualrstone.civilight.navigation.AffiliationBasisSettings> { route ->
        io.github.lenticualrstone.civilight.feature.world.place.BasisSettingsScreen(route, deps)
    }
    // (0.9.3) 프로젝트 설정 › 설정집 카테고리.
    entry<io.github.lenticualrstone.civilight.navigation.TermCategorySettings> { route ->
        io.github.lenticualrstone.civilight.feature.world.term.TermCategorySettingsScreen(route, deps)
    }
    deps.sheets.register<EventCreateSheet> { sheet -> EventCreateSheetContent(sheet) }
    deps.sheets.register<LinkCandidatesSheet> { sheet -> LinkCandidatesSheetContent(sheet) }
    // `공개 시점 옮기기` and its steps read the open project, so they also show over other areas'
    // screens once those can name the sheet (WLD-28; see Requests: a shared key in core:navigation).
    registerRevealSheets(deps)
}
