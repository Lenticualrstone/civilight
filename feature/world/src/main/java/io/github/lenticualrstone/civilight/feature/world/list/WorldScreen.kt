package io.github.lenticualrstone.civilight.feature.world.list

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.updateTransition
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import io.github.lenticualrstone.civilight.designsystem.card.CardViewMotion
import io.github.lenticualrstone.civilight.designsystem.component.CheckboxRow
import io.github.lenticualrstone.civilight.designsystem.component.CivilightText
import io.github.lenticualrstone.civilight.designsystem.component.EmptyBlock
import io.github.lenticualrstone.civilight.designsystem.component.FloatingCreateButton
import io.github.lenticualrstone.civilight.designsystem.component.ListRow
import io.github.lenticualrstone.civilight.designsystem.component.LockRow
import io.github.lenticualrstone.civilight.designsystem.component.SectionLabel
import io.github.lenticualrstone.civilight.designsystem.component.SegmentedControl
import io.github.lenticualrstone.civilight.designsystem.component.SheetHeader
import io.github.lenticualrstone.civilight.designsystem.component.SheetScrollBody
import io.github.lenticualrstone.civilight.designsystem.component.TextAction
import io.github.lenticualrstone.civilight.designsystem.component.ViewToggle
import io.github.lenticualrstone.civilight.designsystem.component.createdHighlight
import io.github.lenticualrstone.civilight.designsystem.theme.CivilightMotion
import io.github.lenticualrstone.civilight.designsystem.theme.CivilightTheme
import io.github.lenticualrstone.civilight.designsystem.theme.FoldReveal
import io.github.lenticualrstone.civilight.designsystem.theme.civilightItem
import io.github.lenticualrstone.civilight.domain.story.checks.CheckFilter
import io.github.lenticualrstone.civilight.domain.world.item.WorldKind
import io.github.lenticualrstone.civilight.feature.world.WorldCopy
import io.github.lenticualrstone.civilight.feature.world.common.WorldCommandBar
import io.github.lenticualrstone.civilight.feature.world.common.WorldCreateCard
import io.github.lenticualrstone.civilight.feature.world.common.WorldCreateCards
import io.github.lenticualrstone.civilight.feature.world.common.WorldCreateDraft
import io.github.lenticualrstone.civilight.feature.world.common.WorldEnv
import io.github.lenticualrstone.civilight.feature.world.common.WorldTargets
import io.github.lenticualrstone.civilight.feature.world.common.selectedCardKey
import io.github.lenticualrstone.civilight.feature.world.common.worldBack
import io.github.lenticualrstone.civilight.feature.world.term.RevealOptions
import io.github.lenticualrstone.civilight.feature.world.time.PeopleTicks
import io.github.lenticualrstone.civilight.model.story.PlaceRef
import io.github.lenticualrstone.civilight.model.story.PlaceRefKind
import io.github.lenticualrstone.civilight.model.world.FactionKind
import io.github.lenticualrstone.civilight.navigation.CheckCenter
import io.github.lenticualrstone.civilight.navigation.EventDetail
import io.github.lenticualrstone.civilight.navigation.LensSheet
import io.github.lenticualrstone.civilight.navigation.SheetKey
import io.github.lenticualrstone.civilight.navigation.Timeline
import io.github.lenticualrstone.civilight.navigation.World
import io.github.lenticualrstone.civilight.navigation.WorldTab
import io.github.lenticualrstone.civilight.ui.feature.FeatureDeps
import io.github.lenticualrstone.civilight.ui.feature.entryViewModel
import io.github.lenticualrstone.civilight.ui.lens.lensChipLabel
import io.github.lenticualrstone.civilight.ui.nav.LocalPaneRole
import io.github.lenticualrstone.civilight.ui.nav.PaneRole
import io.github.lenticualrstone.civilight.ui.nav.openDetail
import io.github.lenticualrstone.civilight.ui.picker.PickerCopy
import io.github.lenticualrstone.civilight.ui.picker.PlacePickerSheet
import io.github.lenticualrstone.civilight.ui.picker.UnitPickerSheet
import io.github.lenticualrstone.civilight.ui.picker.rememberHiddenGate
import io.github.lenticualrstone.civilight.ui.scaffold.CivilightScreen
import io.github.lenticualrstone.civilight.ui.scaffold.rememberSheetHost
import io.github.lenticualrstone.civilight.ui.tour.TourHold
import io.github.lenticualrstone.civilight.ui.tour.tourTarget
import io.github.lenticualrstone.civilight.ui.window.CenterColumn
import io.github.lenticualrstone.civilight.ui.window.LocalWindowLayout
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.serialization.Serializable

/**
 * 세계 (WLD-01 … WLD-04; redesigned 0.7.4):
 * - Five segments: `용어 · 국가 · 세력 · 장소 · 사건` (`지도` lives at top-level Home and inside Nation/Place cards).
 * - SNS-style bottom-right floating `+` button opens the unified rich creation overlay with kind switcher,
 *   multi-line description, inline tag picker/`+ 새 태그`, and kind-specific properties.
 */
@Composable
fun WorldScreen(route: World, deps: FeatureDeps) {
    val vm = entryViewModel { WorldListViewModel(route.projectKey, route.tab, WorldEnv.of(deps)) }
    val ui by vm.ui.collectAsState()
    val doc by vm.doc.collectAsState()
    val readOnly by vm.readOnly.collectAsState()
    val sheets = rememberSheetHost()
    val gate = rememberHiddenGate(route.projectKey)
    val selected = if (LocalPaneRole.current == PaneRole.LIST) selectedCardKey(deps) else null
    val tab = ui?.tab ?: route.tab
    val settings by deps.settings.collectAsState()
    val showCards = tab != WorldTab.EVENTS && WorldCardRows.showCards(settings.viewByScreen, tab)
    val scope = rememberCoroutineScope()
    val cardRows = remember(doc, ui) { val d = doc; val u = ui; if (d != null && u != null) WorldCardRows.build(d, u.items) else emptyList() }
    if (ui == null) TourHold()

    var createText by rememberSaveable { mutableStateOf<String?>(null) }
    val draft = WorldCreateDraft.decode(createText)
    var highlightKey by remember { mutableStateOf<String?>(null) }
    val hiddenOpen = gate.open

    var createHandled by rememberSaveable { mutableStateOf(false) }
    LaunchedEffect(route.createTerm, readOnly) {
        if (route.createTerm && !createHandled && !readOnly) {
            createHandled = true
            vm.selectTab(WorldTab.TERMS)
            createText = WorldCreateDraft.forTab(WorldTab.TERMS).encode()
        }
    }

    fun create(open: Boolean) {
        val d = draft ?: return
        scope.launch {
            if (d.isEvent) {
                val newKey = vm.createEvent(WorldCreateCards.eventDraft(d)) ?: return@launch
                createText = null
                vm.selectTab(WorldTab.EVENTS)
                if (open) deps.navigator.openDetail(EventDetail(route.projectKey, newKey)) else highlightKey = newKey
                return@launch
            }
            val k = d.worldKind ?: return@launch
            val newKey = vm.createInPlace(k, WorldCreateCards.item(d)) ?: return@launch
            createText = null
            vm.selectTab(d.targetTab)
            if (open) deps.navigator.openDetail(WorldTargets.card(route.projectKey, k, newKey)) else highlightKey = newKey
        }
    }

    val pickerSheetOpen = sheets.top is CreateParentPickSheet ||
        sheets.top is CreateNationPickSheet ||
        sheets.top is CreateBasePickSheet ||
        sheets.top is CreateEventSceneSheet ||
        sheets.top is CreateEventPlaceSheet ||
        sheets.top is CreateEventPeopleSheet ||
        sheets.top is CreateEventTermsSheet
    var constellationOpen by remember { mutableStateOf(false) }

    Box(Modifier.fillMaxSize()) {
    CivilightScreen(
        title = WorldCopy.WORLD_TITLE,
        smallLine = doc?.project?.name,
        back = worldBack(route, deps),
        lens = doc?.let(::lensChipLabel),
        onLens = { sheets.open(LensSheet(route.projectKey)) },
        actions = {
            if (settings.labConstellationGraph && doc != null) {
                io.github.lenticualrstone.civilight.designsystem.component.CivilightIconButton(
                    io.github.lenticualrstone.civilight.designsystem.icon.IconId.Graph,
                    "성좌 그래프",
                    onClick = { constellationOpen = true },
                    tint = CivilightTheme.colors.ink2,
                )
            }
        },
        commandBar = { WorldCommandBar(deps, route.projectKey, WorldCopy.SEARCH_WORLD) },
        sheets = sheets,
        localSheets = { key ->
            when (key) {
                is CreateParentPickSheet -> doc?.let { d ->
                    {
                        PlacePickerSheet(
                            doc = d,
                            gate = gate,
                            title = WorldCopy.ROW_PARENT,
                            onPick = { ref ->
                                WorldCreateDraft.decode(createText)?.let { createText = it.copy(parentKey = ref.key).encode() }
                                close()
                            },
                            onClose = ::close,
                            selected = draft?.parentKey?.let { PlaceRef(PlaceRefKind.PLACE, it) },
                            includeRegions = false,
                        )
                    }
                }
                is CreateBasePickSheet -> doc?.let { d ->
                    {
                        PlacePickerSheet(
                            doc = d,
                            gate = gate,
                            title = if (draft?.isNation == true) WorldCopy.ROW_CAPITAL else io.github.lenticualrstone.civilight.feature.world.place.PlaceCopy.BASE,
                            onPick = { ref ->
                                WorldCreateDraft.decode(createText)?.let { createText = it.copy(baseKey = ref.key).encode() }
                                close()
                            },
                            onClose = ::close,
                            selected = draft?.baseKey?.let { PlaceRef(PlaceRefKind.PLACE, it) },
                            includeRegions = false,
                        )
                    }
                }
                is CreateNationPickSheet -> doc?.let { d ->
                    {
                        val sheet = this
                        val nations = remember(d, gate.open) {
                            d.world.factions
                                .filter { it.deletedAt == null && it.kind.known == FactionKind.NATION && (gate.open || !it.hidden) }
                                .sortedWith(compareBy({ it.order }, { it.key }))
                        }
                        SheetHeader(title = WorldCopy.ROW_NATION, onClose = sheet::close)
                        SheetScrollBody {
                            if (nations.isEmpty()) {
                                CivilightText(WorldCopy.EMPTY_VALUE, CivilightTheme.type.small, Modifier.padding(vertical = 12.dp), color = CivilightTheme.colors.ink3)
                            } else {
                                nations.forEach { nation ->
                                    ListRow(
                                        title = nation.name,
                                        selected = nation.key == draft?.nationKey,
                                        compact = true,
                                        onClick = {
                                            WorldCreateDraft.decode(createText)?.let { createText = it.copy(nationKey = nation.key).encode() }
                                            sheet.close()
                                        },
                                    )
                                }
                            }
                        }
                    }
                }
                is CreateEventSceneSheet -> doc?.let { d ->
                    {
                        UnitPickerSheet(
                            doc = d,
                            gate = gate,
                            title = WorldCopy.PICK_SCENE,
                            onPick = { sceneKey ->
                                WorldCreateDraft.decode(createText)?.let { createText = WorldCreateCards.withScene(it, sceneKey).encode() }
                                close()
                            },
                            onClose = ::close,
                            selectedKey = draft?.sceneKey,
                            levels = RevealOptions.sceneLevels(d),
                        )
                    }
                }
                is CreateEventPlaceSheet -> doc?.let { d ->
                    {
                        PlacePickerSheet(
                            doc = d,
                            gate = gate,
                            title = WorldCopy.PICK_PLACE,
                            onPick = { ref ->
                                WorldCreateDraft.decode(createText)?.let { createText = it.withEventPlace(ref).encode() }
                                close()
                            },
                            onClose = ::close,
                            selected = draft?.eventPlace,
                        )
                    }
                }
                is CreateEventPeopleSheet -> doc?.let { d ->
                    {
                        val current = WorldCreateDraft.decode(createText)
                        PeopleTicks(
                            doc = d,
                            selected = current?.characterKeys.orEmpty(),
                            gate = gate,
                            onToggle = { cKey ->
                                WorldCreateDraft.decode(createText)?.let {
                                    val next = if (cKey in it.characterKeys) it.characterKeys - cKey else it.characterKeys + cKey
                                    createText = it.copy(characterKeys = next).encode()
                                }
                            },
                            onClose = ::close,
                        )
                    }
                }
                is CreateEventTermsSheet -> doc?.let { d ->
                    {
                        val terms = remember(d) { d.world.terms.filter { it.deletedAt == null }.sortedWith(compareBy({ it.order }, { it.key })) }
                        val visible = terms.filter { gate.open || !it.hidden }
                        val hiddenCount = terms.size - visible.size
                        val selectedTerms = WorldCreateDraft.decode(createText)?.eventTermKeys.orEmpty()
                        SheetHeader(title = WorldCopy.EVENT_TERMS, onClose = ::close)
                        LazyColumn(Modifier.weight(1f, fill = false).padding(top = 8.dp)) {
                            items(visible, key = { it.key }) { term ->
                                CheckboxRow(
                                    label = term.name,
                                    checked = term.key in selectedTerms,
                                    onCheckedChange = {
                                        WorldCreateDraft.decode(createText)?.let { createText = it.toggleEventTerm(term.key).encode() }
                                    },
                                )
                            }
                            if (hiddenCount > 0) {
                                item(key = "hidden") {
                                    LockRow(title = PickerCopy.hiddenRow(PickerCopy.KIND_ITEM, hiddenCount), actionLabel = WorldCopy.UNLOCK, onAction = gate.unlock)
                                }
                            }
                        }
                    }
                }
                is CreateItemSheet -> {
                    {
                        val sheetKind = WorldTabs.kindOf(key.tab)
                        CreateItemSheetContent(
                            kind = sheetKind,
                            readOnly = readOnly,
                            create = { name, description -> vm.create(sheetKind, name, description) },
                            onCreated = { newKey -> deps.navigator.openDetail(WorldTargets.card(route.projectKey, sheetKind, newKey)) },
                        )
                    }
                }
                else -> null
            }
        },
    ) { padding ->
        Box(Modifier.fillMaxSize()) {
            CenterColumn {
                WorldList(
                    ui = ui,
                    tab = tab,
                    padding = padding,
                    selectedKey = selected,
                    readOnly = readOnly,
                    showCards = showCards,
                    cardRows = cardRows,
                    onView = { cards ->
                        scope.launch { deps.stores.settings.update { it.copy(viewByScreen = WorldCardRows.withView(it.viewByScreen, tab, cards)) } }
                    },
                    onCard = { card -> deps.navigator.openDetail(WorldTargets.card(route.projectKey, card.kind, card.key)) },
                    onSegment = { segment -> vm.selectTab(segment.tab) },
                    onHint = { deps.navigator.push(CheckCenter(route.projectKey, CheckFilter.TERM.name)) },
                    onTimelineHint = { deps.navigator.push(Timeline(route.projectKey)) },
                    onRow = { row -> deps.navigator.openDetail(WorldTargets.card(route.projectKey, row.kind, row.key)) },
                    onEventRow = { row -> deps.navigator.openDetail(EventDetail(route.projectKey, row.key)) },
                    onUnlock = gate.unlock,
                    onCandidate = { row ->
                        io.github.lenticualrstone.civilight.feature.world.term.TermCardScroll.request(route.projectKey, row.key)
                        deps.navigator.openDetail(WorldTargets.card(route.projectKey, WorldKind.TERM, row.key))
                    },
                    highlightKey = highlightKey,
                    onHighlightDone = { highlightKey = null },
                )
            }
            // (0.7.4) SNS-style bottom-right floating `+` button always within thumb reach (no scrolling back to top).
            if (!readOnly) {
                FloatingCreateButton(
                    contentDescription = WorldCopy.FAB_CREATE_WORLD,
                    onClick = { createText = WorldCreateDraft.forTab(tab).encode() },
                    modifier = Modifier
                        .align(Alignment.BottomEnd)
                        .padding(end = 20.dp, bottom = padding.calculateBottomPadding() + 16.dp),
                )
            }
        }

        if (draft != null && !readOnly && !pickerSheetOpen) {
            WorldCreateCard(
                draft = draft,
                doc = doc,
                hiddenOpen = hiddenOpen,
                onChange = { createText = it.encode() },
                onCancel = { createText = null },
                onCreate = { create(open = false) },
                onCreateAndOpen = { create(open = true) },
                onPickParent = { sheets.open(CreateParentPickSheet) },
                onPickNation = { sheets.open(CreateNationPickSheet) },
                onPickBase = { sheets.open(CreateBasePickSheet) },
                onPickScene = { sheets.open(CreateEventSceneSheet) },
                onPickEventPlace = { sheets.open(CreateEventPlaceSheet) },
                onPickPeople = { sheets.open(CreateEventPeopleSheet) },
                onPickTerms = { sheets.open(CreateEventTermsSheet) },
                showKindSwitcher = true,
                onCreateTag = { name, tagScope -> vm.createTag(name, tagScope) },
            )
        }
    }
    if (constellationOpen && settings.labConstellationGraph) {
        doc?.let { currentDoc ->
            io.github.lenticualrstone.civilight.feature.world.common.WorldConstellationOverlay(
                doc = currentDoc,
                onOpenWorldItem = { k, itemKey -> deps.navigator.openDetail(WorldTargets.card(route.projectKey, k, itemKey)) },
                onOpenEvent = { eventKey -> deps.navigator.openDetail(EventDetail(route.projectKey, eventKey)) },
                onDismiss = { constellationOpen = false },
            )
        }
    }
    }
}

@Serializable
data object CreateParentPickSheet : SheetKey

@Serializable
data object CreateNationPickSheet : SheetKey

@Serializable
data object CreateBasePickSheet : SheetKey

@Serializable
data object CreateEventSceneSheet : SheetKey

@Serializable
data object CreateEventPlaceSheet : SheetKey

@Serializable
data object CreateEventPeopleSheet : SheetKey

@Serializable
data object CreateEventTermsSheet : SheetKey

/** One body of the list: the data of a [WorldView], kept per view so a leaving body keeps drawing its own tab. */
private data class WorldBody(val view: WorldView, val items: List<WorldListItem>, val cardRows: List<WorldCardRowUi>, val pending: Boolean)

@Composable
private fun WorldList(
    ui: WorldListUi?,
    tab: WorldTab,
    padding: PaddingValues,
    selectedKey: String?,
    readOnly: Boolean,
    showCards: Boolean,
    cardRows: List<WorldCardRowUi>,
    onView: (Boolean) -> Unit,
    onCard: (WorldCardUi) -> Unit,
    onSegment: (WorldSegment) -> Unit,
    onHint: () -> Unit,
    onTimelineHint: () -> Unit,
    onRow: (WorldListItem.Row) -> Unit,
    onEventRow: (WorldListItem.EventRow) -> Unit,
    onUnlock: () -> Unit,
    onCandidate: (WorldListItem.CandidateRow) -> Unit,
    highlightKey: String?,
    onHighlightDone: () -> Unit,
) {
    val colors = CivilightTheme.colors
    val type = CivilightTheme.type
    val motion = CivilightTheme.motion
    val inner = LocalWindowLayout.current.isInner
    val view = WorldView(tab, showCards)
    val body = remember(ui, cardRows, view) {
        val all = ui?.items.orEmpty()
        WorldBody(view, if (showCards) WorldCardRows.cardViewLines(all) else all, cardRows, ui?.candidatesPending == true)
    }
    Column(Modifier.fillMaxSize()) {
        Column(Modifier.fillMaxWidth().padding(start = 24.dp, end = 24.dp, top = padding.calculateTopPadding())) {
            SegmentedControl(
                options = WorldSegment.labels,
                selectedIndex = WorldSegment.of(tab).ordinal,
                onSelect = { onSegment(WorldSegment.entries[it]) },
                modifier = WorldTourSteps.TABS_FALLBACK.fold(Modifier.fillMaxWidth()) { m, step -> m.tourTarget(step, fallback = true) },
            )
            Row(Modifier.fillMaxWidth().padding(top = 4.dp), verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.weight(1f)) {
                    FoldReveal(visible = tab == WorldTab.TERMS) {
                        TextAction(
                            text = WorldCopy.TERM_HINT,
                            onClick = onHint,
                            modifier = Modifier.tourTarget(WorldTourSteps.REVEAL),
                            color = colors.ink3,
                            style = type.small,
                        )
                    }
                    FoldReveal(visible = tab == WorldTab.EVENTS) {
                        TextAction(
                            text = WorldCopy.EVENT_HINT,
                            onClick = onTimelineHint,
                            color = colors.ink3,
                            style = type.small,
                        )
                    }
                }
                if (tab != WorldTab.EVENTS) {
                    ViewToggle(
                        showCards = showCards,
                        onChange = onView,
                        groupLabel = WorldCopy.VIEW_GROUP,
                        listLabel = WorldCopy.VIEW_LIST,
                        cardLabel = WorldCopy.VIEW_CARDS,
                    )
                }
            }
        }
        val bodyTransition = updateTransition(body, label = "worldBody")
        bodyTransition.AnimatedContent(
            modifier = Modifier.weight(1f).fillMaxWidth(),
            transitionSpec = { WorldViewSwitch.transition(initialState.view, targetState.view, motion) },
            contentKey = { it.view },
        ) { shown ->
            val growStart = remember { WorldViewSwitch.growsIn(bodyTransition.currentState.view, bodyTransition.targetState.view, motion.reduced) }
            var grows by remember { mutableStateOf(growStart) }
            LaunchedEffect(Unit) {
                if (growStart) {
                    snapshotFlow { bodyTransition.currentState.view == shown.view }.first { it }
                    grows = false
                }
            }
            val bottom = padding.calculateBottomPadding() + 88.dp
            val lines = ListLines(selectedKey, readOnly, onUnlock, onCandidate, onEventRow, highlightKey, onHighlightDone, shown.view.tab)
            if (shown.view.cards) {
                CardRowsBody(shown, grows, bottom, inner, onCard, lines)
            } else {
                RowsBody(shown, bottom, onRow, lines)
            }
        }
    }
}

private data class ListLines(
    val selectedKey: String?,
    val readOnly: Boolean,
    val onUnlock: () -> Unit,
    val onCandidate: (WorldListItem.CandidateRow) -> Unit,
    val onEventRow: (WorldListItem.EventRow) -> Unit,
    val highlightKey: String?,
    val onHighlightDone: () -> Unit,
    val tab: WorldTab,
)

@Composable
private fun RowsBody(
    body: WorldBody,
    bottom: androidx.compose.ui.unit.Dp,
    onRow: (WorldListItem.Row) -> Unit,
    lines: ListLines,
) {
    val keys = remember(body.items) { WorldViewSwitch.uniqueKeys(body.items.map { it.id }) }
    val linkKey = remember(body.items) { WorldTourSteps.linkRowKey(body.items) }
    val listState = rememberLazyListState()
    LaunchedEffect(lines.highlightKey, body.items) {
        val i = body.items.indexOfFirst {
            (it as? WorldListItem.Row)?.key == lines.highlightKey || (it as? WorldListItem.EventRow)?.key == lines.highlightKey
        }
        if (lines.highlightKey != null && i >= 0 && listState.layoutInfo.visibleItemsInfo.none { it.index == i }) {
            listState.animateScrollToItem(i)
        }
    }
    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        state = listState,
        contentPadding = PaddingValues(start = 24.dp, end = 24.dp, bottom = bottom),
    ) {
        itemsIndexed(body.items, key = { i, _ -> keys[i] }) { _, item ->
            Box(civilightItem()) {
                ListItemView(item, lines, body.pending, onRow, tourLink = linkKey != null && (item as? WorldListItem.Row)?.key == linkKey)
            }
        }
    }
}

@Composable
private fun CardRowsBody(
    body: WorldBody,
    grows: Boolean,
    bottom: androidx.compose.ui.unit.Dp,
    inner: Boolean,
    onCard: (WorldCardUi) -> Unit,
    lines: ListLines,
) {
    val selectedKey = lines.selectedKey
    val keys = remember(body.items) { WorldViewSwitch.uniqueKeys(body.items.map { it.id }) }
    LaunchedEffect(lines.highlightKey, body.items) {
        if (lines.highlightKey != null && body.items.none { (it as? WorldListItem.Row)?.key == lines.highlightKey }) lines.onHighlightDone()
    }
    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(bottom = bottom),
    ) {
        items(body.cardRows, key = { it.id }) { row ->
            Box(civilightItem()) {
                Box(Modifier.growIn(grows)) { WorldCardRow(row, selectedKey, inner, onCard) }
            }
        }
        itemsIndexed(body.items, key = { i, _ -> keys[i] }) { _, item ->
            Box(civilightItem().padding(horizontal = 24.dp)) {
                ListItemView(item, lines, body.pending, onRow = {})
            }
        }
    }
}

@Composable
private fun ListItemView(
    item: WorldListItem,
    lines: ListLines,
    pending: Boolean,
    onRow: (WorldListItem.Row) -> Unit,
    tourLink: Boolean = false,
) {
    val selectedKey = lines.selectedKey
    val onUnlock = lines.onUnlock
    when (item) {
        is WorldListItem.Section -> SectionLabel(item.title, Modifier.padding(top = 18.dp, bottom = 6.dp))
        is WorldListItem.Lock -> LockRow(
            title = item.text,
            actionLabel = WorldCopy.UNLOCK,
            onAction = onUnlock,
            modifier = Modifier.padding(top = 12.dp),
        )
        is WorldListItem.Empty -> EmptyBlock(
            title = item.line,
            modifier = Modifier.padding(top = 48.dp),
        )
        is WorldListItem.CandidateRow -> ListRow(
            title = item.title,
            subtitle = item.fragment,
            onClick = { lines.onCandidate(item) },
            trailing = item.right?.let { right ->
                { CivilightText(right, CivilightTheme.type.small, color = CivilightTheme.colors.ink3, textAlign = TextAlign.End) }
            },
        )
        is WorldListItem.EventRow -> ListRow(
            title = item.title,
            subtitle = item.fragment.ifBlank { null },
            onClick = { lines.onEventRow(item) },
            selected = item.key == selectedKey,
            modifier = Modifier.createdHighlight(item.key == lines.highlightKey, lines.onHighlightDone),
            trailing = item.right.takeIf { it.isNotEmpty() }?.let { right ->
                { CivilightText(right, CivilightTheme.type.small, color = CivilightTheme.colors.ink3, textAlign = TextAlign.End) }
            },
        )
        is WorldListItem.Row -> ListRow(
            title = item.title,
            subtitle = item.fragment.ifBlank { null },
            onClick = { onRow(item) },
            selected = item.key == selectedKey,
            modifier = Modifier.createdHighlight(item.key == lines.highlightKey, lines.onHighlightDone),
            trailing = { RightColumn(item, pending = pending, modifier = if (tourLink) Modifier.tourTarget(WorldTourSteps.LINK) else Modifier) },
        )
    }
}

@Composable
private fun Modifier.growIn(grows: Boolean): Modifier {
    val motion = CivilightTheme.motion
    val scale = remember { Animatable(if (grows) WorldViewSwitch.GROW_FROM else 1f) }
    LaunchedEffect(Unit) {
        if (grows) scale.animateTo(1f, motion.move(CivilightMotion.enterLong, delayMs = CardViewMotion.plan(motion.reduced).textInDelayMs))
    }
    return graphicsLayer {
        scaleX = scale.value
        scaleY = scale.value
        transformOrigin = TransformOrigin(0f, 0f)
    }
}

@Composable
private fun RightColumn(row: WorldListItem.Row, pending: Boolean, modifier: Modifier = Modifier) {
    val colors = CivilightTheme.colors
    val type = CivilightTheme.type
    val firstColor = if (row.warning != null) colors.warn else colors.ink3
    Column(
        modifier = modifier.widthIn(max = 168.dp),
        horizontalAlignment = Alignment.End,
        verticalArrangement = Arrangement.spacedBy(0.dp),
    ) {
        val line = buildAnnotatedString {
            withStyle(SpanStyle(color = firstColor)) { append(row.right) }
            if (row.candidates != null) {
                withStyle(SpanStyle(color = firstColor)) { append(WorldCopy.SEP) }
                withStyle(SpanStyle(color = colors.ink3.copy(alpha = if (pending) 0.5f else 1f))) { append(row.candidates) }
            }
        }
        BasicText(line, style = type.small.merge(textAlign = TextAlign.End))
        if (row.warning != null) CivilightText(row.warning, type.small, color = colors.warn, textAlign = TextAlign.End)
    }
}
