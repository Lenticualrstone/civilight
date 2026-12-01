package io.github.lenticualrstone.civilight.navigation

import io.github.lenticualrstone.civilight.model.Key
import kotlinx.serialization.Serializable

/**
 * 세계관: 설정집 (용어) · 국가 · 세력 lists (WLD-01 … WLD-05) on [tab]; 인물 and 연표 are their own routes behind
 * the same tab row (0.9.3). [createTerm] = open the create card of [tab]
 * on arrival (LIB-13 `세계 용어 하나 적기`; 2026-11-30 home 빠른 추가 for places and nations too; the field keeps
 * its name so stored routes still decode). The world screen consumes it once with an entry-scoped
 * `rememberSaveable` "handled" flag (do not replace the route: another route value is another entry,
 * which would reset the screen's view model, saved state and sheets).
 */
@Serializable
data class World(
    override val projectKey: Key,
    val tab: WorldTab = WorldTab.TERMS,
    val createTerm: Boolean = false,
    /**
     * (0.9.3) [tab] was picked on the 세계관 tab row: it opens as is, never the tab remembered for the project
     * (the default route `TERMS` otherwise opens the remembered tab). Default false, so stored routes decode.
     */
    val tabExplicit: Boolean = false,
) : WorldRoute, ProjectRoute, LensScreen, ListPaneRoute

/**
 * The 세계관 list tabs. (0.9.3) [PLACES] and [EVENTS] are retired: places moved to [PlaceList] (지도 · 장소) and
 * events to [Timeline]. Both stay so stored back stacks and `_app/view.json › worldTab` still decode; a
 * `World` route naming them is sent on to the new screen.
 */
@Serializable
enum class WorldTab { TERMS, NATIONS, FACTIONS, PLACES, EVENTS }

/**
 * (0.9.3) 지도 › 장소: the place list (was the 세계 `장소` tab). [createPlace] opens the place create card once on
 * arrival (home 빠른 추가 `장소`). Owned by the world area, which draws the place cards.
 */
@Serializable
data class PlaceList(
    override val projectKey: Key,
    val createPlace: Boolean = false,
) : WorldRoute, ProjectRoute, LensScreen, ListPaneRoute

/** 용어 카드 (WLD-08, WLD-16, WLD-19 … WLD-25). */
@Serializable
data class TermCard(override val projectKey: Key, val termKey: Key) : WorldRoute, ProjectRoute, LensScreen, DetailPaneRoute

/** 장소 카드 with tabs `개요 · 이곳의 시간 · 지도` (WLD-09, WLD-63). */
@Serializable
data class PlaceCard(
    override val projectKey: Key,
    val placeKey: Key,
    val tab: PlaceTab = PlaceTab.OVERVIEW,
) : WorldRoute, ProjectRoute, LensScreen, DetailPaneRoute

@Serializable
enum class PlaceTab { OVERVIEW, TIME_HERE, MAP }

/** 세력 카드 (WLD-10). */
@Serializable
data class FactionCard(override val projectKey: Key, val factionKey: Key) : WorldRoute, ProjectRoute, LensScreen, DetailPaneRoute

/** 연표 (WLD-31, WLD-34, WLD-35). */
@Serializable
data class Timeline(override val projectKey: Key) : WorldRoute, ProjectRoute, LensScreen, ListPaneRoute

/** 사건 상세 (WLD-33). */
@Serializable
data class EventDetail(override val projectKey: Key, val eventKey: Key) : WorldRoute, ProjectRoute, LensScreen, DetailPaneRoute

/** 연표 + 지도 (WLD-64, WLD-65). */
@Serializable
data class TimelineMap(override val projectKey: Key) : WorldRoute, ProjectRoute, LensScreen

/** 프로젝트 설정 › 세계 시간 and the world-calendar editor (WLD-29, LIB-11). */
@Serializable
data class WorldCalendar(override val projectKey: Key) : WorldRoute, ProjectRoute

/** 프로젝트 설정 › 이동 수단 (WLD-30, STO-28). */
@Serializable
data class TravelModes(override val projectKey: Key) : WorldRoute, ProjectRoute

/** (2026-11-26) 프로젝트 설정 › 묶음 기준 (board `ImmPlaceRules`): the character fields read as 소속 · 거주 · 국적. */
@Serializable
data class AffiliationBasisSettings(override val projectKey: Key) : WorldRoute, ProjectRoute

/**
 * (0.9.3) 태그 모아보기: the items carrying [tagKey] across 설정집 · 국가 · 세력 · 인물 · 연표 · 장소, from the 세계관
 * tag row or a `#` search row. A full screen of its own (no list | detail pair); not lens-dependent.
 */
@Serializable
data class TagItems(override val projectKey: Key, val tagKey: Key) : WorldRoute, ProjectRoute

/** (0.9.3) 프로젝트 설정 › 설정집 카테고리: make, rename, order and delete the term categories. */
@Serializable
data class TermCategorySettings(override val projectKey: Key) : WorldRoute, ProjectRoute
