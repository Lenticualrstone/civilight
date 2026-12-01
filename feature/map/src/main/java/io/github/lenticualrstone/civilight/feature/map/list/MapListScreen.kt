package io.github.lenticualrstone.civilight.feature.map.list

import androidx.compose.foundation.layout.fillMaxWidth
import io.github.lenticualrstone.civilight.ui.nav.MapTab
import io.github.lenticualrstone.civilight.ui.nav.MapTabs
import io.github.lenticualrstone.civilight.designsystem.component.CommandAddButton
import io.github.lenticualrstone.civilight.designsystem.component.CommandBar
import io.github.lenticualrstone.civilight.navigation.ProjectSearch
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import io.github.lenticualrstone.civilight.designsystem.component.CivilightIconButton
import io.github.lenticualrstone.civilight.designsystem.component.CivilightText
import io.github.lenticualrstone.civilight.designsystem.component.EmptyBlock
import io.github.lenticualrstone.civilight.designsystem.card.CardKind
import io.github.lenticualrstone.civilight.designsystem.card.SnapCardRow
import io.github.lenticualrstone.civilight.designsystem.theme.ContentSwap
import io.github.lenticualrstone.civilight.ui.window.LocalWindowLayout
import io.github.lenticualrstone.civilight.designsystem.foundation.pressable
import io.github.lenticualrstone.civilight.designsystem.icon.IconId
import io.github.lenticualrstone.civilight.designsystem.theme.CivilightTheme
import io.github.lenticualrstone.civilight.feature.map.MapCopy
import io.github.lenticualrstone.civilight.feature.map.canvas.MapCanvas
import io.github.lenticualrstone.civilight.feature.map.canvas.Viewport
import io.github.lenticualrstone.civilight.feature.map.common.MapEnv
import io.github.lenticualrstone.civilight.feature.map.common.MapNav
import io.github.lenticualrstone.civilight.feature.map.common.mapBack
import io.github.lenticualrstone.civilight.navigation.MapList
import io.github.lenticualrstone.civilight.navigation.MapView as MapViewRoute
import io.github.lenticualrstone.civilight.designsystem.component.ListRow
import io.github.lenticualrstone.civilight.designsystem.component.SectionLabel
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import io.github.lenticualrstone.civilight.ui.feature.FeatureDeps
import io.github.lenticualrstone.civilight.ui.feature.entryViewModel
import io.github.lenticualrstone.civilight.ui.scaffold.CivilightScreen
import io.github.lenticualrstone.civilight.ui.scaffold.rememberSheetHost

/**
 * 세계 › 지도 (WLD-36, board `MapNew`): header `<project> · 세계` / `지도`, the command bar with the round `+`
 * right of it (2026-11-30), section `지도 · N`,
 * a row of map cards (200 × 150 thumbnail, name, small line), and the `새 지도` sheet
 * ([rememberNewMapFlow]: system pickers and camera, WLD-38, WLD-39; `펴기` is `SketchStraighten`).
 */
@Composable
fun MapListScreen(route: MapList, deps: FeatureDeps) {
    val vm = entryViewModel { MapListViewModel(route.projectKey, MapEnv.of(deps)) }
    val ui by vm.ui.collectAsState()
    val doc by vm.doc.collectAsState()
    val readOnly by vm.readOnly.collectAsState()
    val sheets = rememberSheetHost()
    val newMap = rememberNewMapFlow(route.projectKey, deps, vm, sheets)
    val settings by deps.settings.collectAsState()
    var globeOpen by androidx.compose.runtime.remember { androidx.compose.runtime.mutableStateOf(false) }

    Box(Modifier.fillMaxSize()) {
    CivilightScreen(
        title = MapCopy.LIST_TITLE,
        smallLine = ui?.small,
        back = mapBack(deps),
        actions = {
            if (settings.labGlobeProjection) {
                CivilightIconButton(
                    IconId.Rotate,
                    "지구본 보기",
                    onClick = { globeOpen = true },
                    tint = CivilightTheme.colors.ink2,
                )
            }
        },
        commandBar = { CommandBar(hint = MapCopy.LIST_SEARCH, onClick = { deps.navigator.push(ProjectSearch(route.projectKey)) }) },
        // (2026-11-30) `새 지도` is the round add button right of the command bar, as on the world, cast and
        // timeline lists (no first-row `＋ 새 지도`). Not drawn in a read-only project (U-15.10).
        commandTrailing = if (readOnly) null else ({
            CommandAddButton(onClick = { newMap.open() }, contentDescription = MapCopy.NEW_MAP)
        }),
        sheets = sheets,
        localSheets = { key ->
            when (key) {
                is NewMapSheet -> { { newMap.content(this, key) } }
                else -> null
            }
        },
    ) { padding ->
        val inner = LocalWindowLayout.current.isInner
        Column(Modifier.fillMaxSize().padding(top = padding.calculateTopPadding(), bottom = padding.calculateBottomPadding())) {
            // (0.9.3) The 지도 tab row `지도 · 장소`.
            MapTabs(MapTab.MAPS, from = route, projectKey = route.projectKey, modifier = Modifier.fillMaxWidth().padding(start = 24.dp, end = 24.dp, bottom = 14.dp))
            // Loading, empty and filled swap with a crossfade; only a change of kind animates, so adding a map does not.
            ContentSwap(ui, contentKey = { list -> if (list == null) "loading" else if (list.cards.isEmpty()) "empty" else "cards" }) { list ->
                when {
                    list == null -> Unit
                    list.cards.isEmpty() -> EmptyBlock(
                        // The block shows the heading (`지도 · 0`) once; a second section label above it repeated it (QA 8).
                        title = list.section,
                        modifier = Modifier.padding(start = 24.dp, end = 24.dp, top = 48.dp),
                        // (2026-11-30) The empty state offers the same add as the command bar's `+`.
                        primaryLabel = MapCopy.NEW_MAP.takeUnless { readOnly },
                        onPrimary = { newMap.open() }.takeUnless { readOnly },
                    )
                    else -> Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState())) {
                        SnapCardRow(
                            items = list.cards,
                            key = { it.key },
                            kind = CardKind.RECENT,
                            inner = inner,
                            title = list.section,
                            showPager = false,
                            modifier = Modifier.padding(top = 4.dp),
                        ) { card, imageModifier ->
                            MapCard(card, imageModifier) { MapNav.open(deps.navigator, doc, route.projectKey, card.key) }
                        }
                        RecentEdits(list.recent, Modifier.padding(horizontal = if (inner) 24.dp else 28.dp)) { row ->
                            val target = MapNav.routeOf(doc, route.projectKey, row.mapKey)
                            deps.navigator.push(if (target is MapViewRoute && row.pinKey != null) target.copy(focusPinKey = row.pinKey) else target)
                        }
                    }
                }
            }
        }
    }
    if (globeOpen && settings.labGlobeProjection) {
        val currentDoc = doc
        val markers = androidx.compose.runtime.remember(currentDoc) {
            val places = currentDoc?.world?.places?.filter { it.deletedAt == null }.orEmpty()
            places.map { io.github.lenticualrstone.civilight.feature.map.common.globeMarkerFromSeed(it.key, it.name) }
        }
        io.github.lenticualrstone.civilight.feature.map.common.MapGlobeOverlay(
            title = currentDoc?.project?.name ?: MapCopy.LIST_TITLE,
            markers = markers,
            onDismiss = { globeOpen = false },
        )
    }
    }
}

/** `최근 고친 곳` (board `MapNew`): section label and one row per recent edit; nothing when there is none. */
@Composable
private fun RecentEdits(rows: List<RecentEditUi>, modifier: Modifier, onOpen: (RecentEditUi) -> Unit) {
    if (rows.isEmpty()) return
    Column(modifier.padding(top = 22.dp, bottom = 24.dp)) {
        SectionLabel(MapCopy.RECENT_EDITS, Modifier.padding(bottom = 6.dp))
        rows.forEach { row -> ListRow(row.title, subtitle = row.sub, onClick = { onOpen(row) }) }
    }
}

@Composable
private fun MapCard(card: MapCardUi, imageModifier: Modifier, onOpen: () -> Unit) {
    val type = CivilightTheme.type
    Column(Modifier.width(200.dp).pressable(onClick = onOpen, role = Role.Button)) {
        Box(Modifier.size(200.dp, 150.dp).clip(RoundedCornerShape(16.dp))) {
            MapCanvas(base = card.base, scene = card.scene, viewport = Viewport(), onViewportChange = {}, modifier = imageModifier, interactive = false, showRouteChips = false)
        }
        CivilightText(card.name, type.itemTitle, Modifier.padding(top = 8.dp), maxLines = 1)
        CivilightText(card.line, type.small, color = CivilightTheme.colors.ink3, maxLines = 1)
    }
}
