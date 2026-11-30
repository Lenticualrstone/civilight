package io.github.lenticualrstone.civilight.feature.story.home

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.movableContentOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import io.github.lenticualrstone.civilight.designsystem.component.CivilightButton
import io.github.lenticualrstone.civilight.designsystem.component.CivilightIconButton
import io.github.lenticualrstone.civilight.designsystem.component.CivilightText
import io.github.lenticualrstone.civilight.designsystem.component.CommandAddButton
import io.github.lenticualrstone.civilight.designsystem.component.CommandBar
import io.github.lenticualrstone.civilight.designsystem.component.CommandTrailingGap
import io.github.lenticualrstone.civilight.designsystem.component.ImmersiveDetailScaffold
import io.github.lenticualrstone.civilight.designsystem.component.ImmersiveHeaderButton
import io.github.lenticualrstone.civilight.designsystem.component.ImmersiveMath
import io.github.lenticualrstone.civilight.designsystem.component.ListRow
import io.github.lenticualrstone.civilight.designsystem.component.ReportBottomChrome
import io.github.lenticualrstone.civilight.designsystem.component.SectionLabel
import io.github.lenticualrstone.civilight.designsystem.component.SettingsRow
import io.github.lenticualrstone.civilight.designsystem.component.TextAction
import io.github.lenticualrstone.civilight.designsystem.component.selectedRowBackground
import io.github.lenticualrstone.civilight.designsystem.foundation.pressable
import io.github.lenticualrstone.civilight.designsystem.foundation.topHairline
import io.github.lenticualrstone.civilight.designsystem.icon.CivilightIcon
import io.github.lenticualrstone.civilight.designsystem.icon.IconId
import io.github.lenticualrstone.civilight.designsystem.theme.CivilightTheme
import io.github.lenticualrstone.civilight.designsystem.theme.ContentSwap
import io.github.lenticualrstone.civilight.designsystem.theme.ValueSwap
import io.github.lenticualrstone.civilight.feature.story.common.ChapterHeaderText
import io.github.lenticualrstone.civilight.feature.story.common.StoryCopy
import io.github.lenticualrstone.civilight.feature.story.common.storyServices
import io.github.lenticualrstone.civilight.model.asset.ImageOwnerKind
import io.github.lenticualrstone.civilight.model.asset.ImageSlot
import io.github.lenticualrstone.civilight.navigation.CastList
import io.github.lenticualrstone.civilight.navigation.EventCreateSheet
import io.github.lenticualrstone.civilight.navigation.ExportSheet
import io.github.lenticualrstone.civilight.navigation.ImagePickSheet
import io.github.lenticualrstone.civilight.navigation.Library
import io.github.lenticualrstone.civilight.navigation.MarksList
import io.github.lenticualrstone.civilight.navigation.NewUnitSheet
import io.github.lenticualrstone.civilight.navigation.ProjectHome
import io.github.lenticualrstone.civilight.navigation.ProjectSearch
import io.github.lenticualrstone.civilight.navigation.ProjectSettings
import io.github.lenticualrstone.civilight.navigation.RatingChangeSheet
import io.github.lenticualrstone.civilight.navigation.Recording
import io.github.lenticualrstone.civilight.navigation.Script
import io.github.lenticualrstone.civilight.navigation.SettingsBackup
import io.github.lenticualrstone.civilight.navigation.StoryStructure
import io.github.lenticualrstone.civilight.navigation.StructureLevels
import io.github.lenticualrstone.civilight.navigation.TextMemoSheet
import io.github.lenticualrstone.civilight.navigation.Trash
import io.github.lenticualrstone.civilight.navigation.UnitMenuSheet
import io.github.lenticualrstone.civilight.navigation.World
import io.github.lenticualrstone.civilight.navigation.WorldCalendar
import io.github.lenticualrstone.civilight.navigation.WorldTab
import io.github.lenticualrstone.civilight.navigation.popTo
import io.github.lenticualrstone.civilight.navigation.resetTo
import io.github.lenticualrstone.civilight.ui.feature.FeatureDeps
import io.github.lenticualrstone.civilight.ui.feature.entryViewModel
import io.github.lenticualrstone.civilight.ui.nav.LocalPaneRole
import io.github.lenticualrstone.civilight.ui.picker.rememberHiddenGate
import io.github.lenticualrstone.civilight.ui.nav.PaneRole
import io.github.lenticualrstone.civilight.ui.nav.openDetail
import io.github.lenticualrstone.civilight.ui.scaffold.CivilightScreen
import io.github.lenticualrstone.civilight.ui.scaffold.CommandScope
import io.github.lenticualrstone.civilight.ui.scaffold.LocalCommandBarHost
import io.github.lenticualrstone.civilight.ui.scaffold.rememberSheetHost
import io.github.lenticualrstone.civilight.ui.window.CenterColumn
import io.github.lenticualrstone.civilight.model.Key
import io.github.lenticualrstone.civilight.store.ReadOnlyProjectException
import io.github.lenticualrstone.civilight.ui.security.AuthAvailability
import io.github.lenticualrstone.civilight.ui.security.AuthCopy
import io.github.lenticualrstone.civilight.ui.security.AuthRequest
import io.github.lenticualrstone.civilight.ui.security.AuthResult
import kotlinx.coroutines.launch

/**
 * 프로젝트 홈 (STO-01; 2026-11-30 dashboard) on the immersive detail frame (`Immersive.dc.html` kind `project`):
 * the cover fills the screen (LIB-83), the name is the title that docks into the head (tap: rename), the meta
 * line the subtitle, and the dashboard sits on the glass panel in the app's row style: the one-liner as a quote
 * block (tap to edit), `등급 · 구조 · 시간 · 오늘 쓴 글자 · 인물` rows, `이어 쓰기` / `바로 쓰기`, `스토리 · <장>`
 * with `+ 씬` · `+ 화` and episode `⋯`, `할 일 · 복선`, `최근 고친 항목`, `바로 가기`. Folded and unfolded share
 * this one skeleton; a wide window lays the same sections in two columns.
 *
 * Command bar (DS-65) with the round `+` beside it (빠른 추가): alone in the window it is the immersive bottom bar;
 * in a `목록 + 상세` pane it goes to the frame's one bar (`commandTrailing`).
 */
@Composable
fun HomeScreen(route: ProjectHome, deps: FeatureDeps) {
    val vm = entryViewModel { HomeViewModel(route.projectKey, deps.storyServices()) }
    val ui by vm.ui.collectAsState()
    val settings by deps.settings.collectAsState()
    val sheets = rememberSheetHost()
    val navigator = deps.navigator
    val p = route.projectKey
    val gate = rememberHiddenGate(p)
    // DS-65: a pane of `목록 + 상세` hands its command bar to the frame host (as `CivilightScreen` decides).
    val inPane = LocalCommandBarHost.current != null && CommandScope.of(LocalPaneRole.current) != null
    val inDetailPane = inPane && LocalPaneRole.current == PaneRole.DETAIL
    val editable = ui?.readOnly == false
    val commandBar: @Composable () -> Unit = {
        CommandBar(
            hint = ui?.commandHint.orEmpty(),
            onClick = { navigator.push(ProjectSearch(p)) },
            // S-8 + 0.5.0 Labs gate: recorder opens from home only when Life Recorder is enabled in Labs.
            onMic = if (settings.lifeRecorderEnabled) ({ navigator.push(Recording(projectKey = p)) }) else null,
        )
    }
    val addButton: (@Composable () -> Unit)? = if (editable) ({ CommandAddButton(onClick = { sheets.open(HomeAddSheet(p)) }) }) else null
    val goBack: () -> Unit = {
        if (!navigator.pop()) {
            if (!navigator.popTo(Library)) navigator.resetTo(Library)
        }
    }
    val workspaceDrawer = io.github.lenticualrstone.civilight.ui.window.LocalWorkspaceDrawer.current
    val openCoverPicker: (HomeUi) -> Unit = { u ->
        sheets.open(ImagePickSheet(u.projectKey, ImageOwnerKind.PROJECT, u.projectKey, ImageSlot.PROJECT_COVER))
    }
    val actions = HomeActions(
        onResume = { navigator.push(Script(p, blockKey = it.blockKey, caretAtEnd = true)) },
        onQuickWrite = { navigator.push(Script(p, sceneKey = it.sceneKey)) },
        onFact = { id ->
            when (id) {
                HomeFactId.RATING -> if (editable) sheets.open(HomeRatingSheet(p))
                HomeFactId.STRUCTURE -> if (editable) navigator.push(StructureLevels(p))
                HomeFactId.TIME -> if (editable) navigator.push(WorldCalendar(p))
                HomeFactId.CAST -> navigator.push(CastList(p))
                HomeFactId.TODAY -> Unit
            }
        },
        onOneLiner = { vm.setOneLiner(it) },
        onAddScene = { u -> u.newScene?.let { sheets.open(NewUnitSheet(p, parentKey = it.parentKey, afterKey = it.afterKey)) } },
        onAddEpisode = { u -> addEpisode(vm, u) },
        onEpisode = { navigator.openDetail(StoryStructure(p, focusUnitKey = it.key)) },
        // Rule 19: a locked hidden scene's ⋯ asks to unlock first; its menu would name its place and time.
        onEpisodeMenu = { if (it.masked) gate.unlock() else sheets.open(UnitMenuSheet(p, it.key)) },
        onWholeStructure = { navigator.openDetail(StoryStructure(p)) },
        onMark = { row -> row.blockKey?.let { navigator.push(Script(p, blockKey = it)) } },
        onAllMarks = { navigator.push(MarksList(p)) },
        onRecent = { navigator.push(it.route(p)) },
        onShortcut = { shortcut ->
            when (val target = shortcut.route(p)) {
                null -> Unit
                is StoryStructure -> navigator.openDetail(target)
                else -> navigator.push(target)
            }
        },
    )
    val onAdd: (HomeAddAction) -> Unit = { action ->
        when (action) {
            HomeAddAction.SCENE -> ui?.let { actions.onAddScene(it) }
            HomeAddAction.CHARACTER -> navigator.push(CastList(p, create = true))
            HomeAddAction.TERM -> navigator.push(World(p, WorldTab.TERMS, createTerm = true))
            HomeAddAction.MEMO -> sheets.open(TextMemoSheet(projectKey = p))
            HomeAddAction.PLACE -> navigator.push(World(p, WorldTab.PLACES, createTerm = true))
            HomeAddAction.FACTION -> navigator.push(World(p, WorldTab.NATIONS, createTerm = true))
            HomeAddAction.EVENT -> sheets.open(EventCreateSheet(p))
        }
    }
    val onMenu: (HomeMenuAction) -> Unit = { action ->
        when (action) {
            HomeMenuAction.HIDE -> hideProject(deps, p)
            HomeMenuAction.UNHIDE -> unhideProject(deps, p)
            HomeMenuAction.EXPORT -> sheets.open(ExportSheet(p))
            HomeMenuAction.BACKUP -> navigator.push(SettingsBackup)
            HomeMenuAction.TRASH -> navigator.push(Trash())
            HomeMenuAction.SETTINGS -> navigator.push(ProjectSettings(p))
        }
    }
    BoxWithConstraints(Modifier.fillMaxSize()) {
        val wide = maxWidth >= 600.dp && !inPane
        CenterColumn {
            CivilightScreen(
                // The head always names the project (QA U-06), also right after the wizard; empty only while loading.
                title = ui?.name.orEmpty(),
                // The immersive frame draws its own header and bottom bar; only a pane hands its bar to the host.
                topBar = {},
                commandBar = if (inPane) commandBar else null,
                commandTrailing = addButton,
                sheets = sheets,
                localSheets = { key ->
                    val u = ui
                    when {
                        u == null -> null
                        key is HomeMenuSheet -> { { HomeMenuContent(u.name, u.readOnly, u.hidden, onMenu) } }
                        key is HomeAddSheet -> { { HomeAddContent(hasScene = u.newScene != null, memo = settings.lifeRecorderEnabled, onAction = onAdd) } }
                        key is HomeRatingSheet -> {
                            {
                                HomeRatingContent(u.rating) { to -> open(RatingChangeSheet(p, to)) }
                            }
                        }
                        key is HomeRenameSheet -> {
                            {
                                HomeRenameContent(u.name) { name ->
                                    deps.appScope.launch { runCatching { deps.stores.library.rename(p, name) } }
                                }
                            }
                        }
                        else -> null
                    }
                },
            ) { padding ->
                // Loading -> content swaps on the kind (loaded or not), never on the data, so an edit does
                // not cross-fade the whole screen (motion audit, feature:story 7).
                ContentSwap(ui != null, Modifier.fillMaxSize()) { loaded ->
                    val u = ui
                    if (!loaded || u == null) {
                        Box(Modifier.fillMaxSize().background(CivilightTheme.colors.bg))
                    } else {
                        if (!inPane) ReportBottomChrome(ImmersiveMath.BAR_ROW_DP.dp)
                        val hasArt = u.cover.hash != null || u.cover.presetId != null
                        ImmersiveDetailScaffold(
                            // Masked as before: home is reachable only while a hidden project is open (STO-01, LIB-89).
                            title = u.name,
                            subtitle = u.meta.ifEmpty { null },
                            // DS-70 A13: back returns to previous screen (숨긴 항목 보기 or 서재); detail pane has no back.
                            onBack = if (inDetailPane) null else goBack,
                            backLabel = HomeCopy.BACK_TO_LIBRARY,
                            // Full-bleed behind the frame bar when in a pane; bottomInset lifts resting title & scroll end cleanly.
                            bottomInset = if (inPane) padding.calculateBottomPadding() else null,
                            hasHeroArt = hasArt,
                            hero = { HomeHero(u.cover) },
                            onTitleClick = if (!u.readOnly) ({ sheets.open(HomeRenameSheet(p)) }) else null,
                            titleClickLabel = HomeCopy.NAME,
                            onMore = { sheets.open(HomeMenuSheet(p)) },
                            actions = {
                                // U-08 LIB-83: the visible way to the cover picker (never on the read-only example).
                                if (u.coverEditable) {
                                    ImmersiveHeaderButton(IconId.Pencil, u.coverLabel, { openCoverPicker(u) })
                                }
                                if (!inPane && workspaceDrawer != null) {
                                    ImmersiveHeaderButton(IconId.Panel, io.github.lenticualrstone.civilight.ui.window.PanelCopy.OPEN, { workspaceDrawer.open() })
                                }
                            },
                            bottomBar = if (inPane) null else ({ HomeBottomBar(commandBar, addButton) }),
                        ) {
                            HomeDashboard(
                                ui = u,
                                wide = wide,
                                actions = actions,
                                selectedKey = HomeModel.selectedKey(navigator.backStack, p),
                            )
                        }
                    }
                }
            }
        }
    }
}

/** `+ 화`: a new episode after the last one listed, else (no episode yet) a new top-level unit. */
private fun addEpisode(vm: HomeViewModel, ui: HomeUi) {
    if (!ui.canAddEpisode || ui.readOnly) return
    val after = ui.newEpisodeAfter
    if (after != null) vm.newUnitAfter(after, StoryCopy.NEW_EPISODE) else vm.newTopUnit(StoryCopy.NEW_EPISODE)
}

/** The standalone bottom bar: the command field, then the round `+` beside it (never inside it). */
@Composable
private fun HomeBottomBar(commandBar: @Composable () -> Unit, add: (@Composable () -> Unit)?) {
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.weight(1f)) { commandBar() }
        if (add != null) {
            Spacer(Modifier.width(CommandTrailingGap))
            add()
        }
    }
}

/** Every tap the dashboard hands back to the screen. */
private class HomeActions(
    val onResume: (HomeResume) -> Unit,
    val onQuickWrite: (HomeQuickWrite) -> Unit,
    val onFact: (HomeFactId) -> Unit,
    val onOneLiner: (String) -> Unit,
    val onAddScene: (HomeUi) -> Unit,
    val onAddEpisode: (HomeUi) -> Unit,
    val onEpisode: (HomeRow) -> Unit,
    val onEpisodeMenu: (HomeRow) -> Unit,
    val onWholeStructure: () -> Unit,
    val onMark: (MarkRow) -> Unit,
    val onAllMarks: () -> Unit,
    val onRecent: (HomeRecent) -> Unit,
    val onShortcut: (HomeShortcut) -> Unit,
)

/** The dashboard on the panel: one column, or the same sections in two columns on a wide window. */
@Composable
private fun HomeDashboard(ui: HomeUi, wide: Boolean, actions: HomeActions, selectedKey: String?) {
    // The one-liner moves between the one-column and two-column layouts (fold / unfold) with its edit state.
    val quote = remember {
        movableContentOf { oneLiner: String?, editable: Boolean, onSave: (String) -> Unit ->
            OneLinerQuote(oneLiner, editable, onSave)
        }
    }
    val oneLiner: @Composable () -> Unit = { quote(ui.oneLiner, !ui.readOnly, actions.onOneLiner) }
    if (wide) {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(32.dp), verticalAlignment = Alignment.Top) {
            Column(Modifier.weight(1f)) { WritingSections(ui, actions, selectedKey, oneLiner) }
            Column(Modifier.weight(1f)) { ProjectSections(ui, actions, first = true) }
        }
    } else {
        Column(Modifier.fillMaxWidth()) {
            WritingSections(ui, actions, selectedKey, oneLiner)
            ProjectSections(ui, actions, first = false)
        }
    }
}

/** One-liner, facts, `이어 쓰기` / `바로 쓰기`, `스토리`. */
@Composable
private fun WritingSections(ui: HomeUi, actions: HomeActions, selectedKey: String?, oneLiner: @Composable () -> Unit) {
    val colors = CivilightTheme.colors
    Spacer(Modifier.height(14.dp))
    oneLiner()
    Column(Modifier.fillMaxWidth()) {
        ui.facts.forEach { fact ->
            val tappable = fact.id != HomeFactId.TODAY && (!ui.readOnly || fact.id == HomeFactId.CAST)
            FactRow(
                label = fact.label,
                value = fact.value,
                numeric = fact.id == HomeFactId.TODAY || fact.id == HomeFactId.CAST,
                onClick = if (tappable) ({ actions.onFact(fact.id) }) else null,
            )
        }
    }
    val resume = ui.resume
    val quick = ui.quickWrite
    when {
        resume != null -> WriteRow(HomeCopy.RESUME, resume.where, resume.quote) { actions.onResume(resume) }
        quick != null -> WriteRow(HomeCopy.QUICK_WRITE, quick.line, null) { actions.onQuickWrite(quick) }
    }
    Row(Modifier.fillMaxWidth().padding(top = SECTION_TOP, bottom = 6.dp), verticalAlignment = Alignment.CenterVertically) {
        ChapterHeaderText(ui.storyLabel, CivilightTheme.type.sec, Modifier.weight(1f), color = colors.ink3)
        if (!ui.readOnly) {
            if (ui.newScene != null) TextAction(HomeCopy.ADD_SCENE, { actions.onAddScene(ui) }, color = colors.acc, style = CivilightTheme.type.small)
            if (ui.canAddEpisode) TextAction(HomeCopy.ADD_EPISODE, { actions.onAddEpisode(ui) }, color = colors.acc, style = CivilightTheme.type.small)
        }
    }
    ui.rows.forEach { row ->
        EpisodeLine(row, actions.onEpisode, onMenu = if (ui.readOnly) null else actions.onEpisodeMenu, selected = row.key == selectedKey)
    }
    SettingsRow(title = HomeCopy.WHOLE_STRUCTURE, onClick = actions.onWholeStructure)
}

/** `할 일 · 복선`, `최근 고친 항목`, `바로 가기`. */
@Composable
private fun ProjectSections(ui: HomeUi, actions: HomeActions, first: Boolean) {
    val colors = CivilightTheme.colors
    val type = CivilightTheme.type
    SectionLabel(
        "${HomeCopy.MARKS_TITLE} · ${ui.openMarks}",
        Modifier.padding(top = if (first) 0.dp else SECTION_TOP, bottom = 6.dp),
        trailing = HomeCopy.MARKS_ALL,
        onTrailing = actions.onAllMarks,
    )
    ui.marks.forEach { row ->
        ListRow(
            title = row.title,
            subtitle = listOf(row.kind, row.sub).filter { it.isNotEmpty() }.joinToString(HomeCopy.META_SEPARATOR),
            compact = true,
            onClick = if (row.blockKey != null) ({ actions.onMark(row) }) else null,
        )
    }
    if (ui.recent.isNotEmpty()) {
        SectionLabel(HomeCopy.RECENT, Modifier.padding(top = SECTION_TOP, bottom = 6.dp))
        ui.recent.forEach { item ->
            ListRow(
                title = item.title,
                compact = true,
                onClick = { actions.onRecent(item) },
                trailing = { CivilightText(item.kind.word, type.small, color = colors.ink3, maxLines = 1) },
            )
        }
    }
    SectionLabel(HomeCopy.SHORTCUTS, Modifier.padding(top = SECTION_TOP, bottom = 6.dp))
    ShortcutList(ui.shortcuts, actions.onShortcut)
    Spacer(Modifier.height(8.dp))
}

/**
 * A label-left / value-right row as the character card draws it (2026-11-30 사양, `RecordFieldRow` in feature:cast):
 * `line` on top, the name `ink2`, the value `ink`, min 44. Tap opens the row's picker or screen.
 */
@Composable
private fun FactRow(label: String, value: String, numeric: Boolean, onClick: (() -> Unit)?) {
    val colors = CivilightTheme.colors
    val type = CivilightTheme.type
    val valueStyle = if (numeric) type.number.merge(TextStyle(fontSize = 14.sp, lineHeight = 20.sp)) else type.command
    Row(
        Modifier
            .fillMaxWidth()
            .topHairline(colors.line)
            .then(if (onClick != null) Modifier.pressable(onClick = onClick, scaleOnPress = false, onClickLabel = label) else Modifier)
            .heightIn(min = 44.dp)
            .padding(vertical = 11.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        CivilightText(label, type.command, color = colors.ink2, maxLines = 1)
        Box(Modifier.weight(1f), contentAlignment = Alignment.CenterEnd) {
            ValueSwap(value, valueStyle, color = colors.ink, maxLines = 2, contentAlignment = Alignment.CenterEnd)
        }
    }
}

/** Space above a section label (one value for every section of the dashboard). */
private val SECTION_TOP = 28.dp

/**
 * The one-liner as a quote block (character card spec): a 3 dp `ink` bar, 16 dp to the text, 17 / 27 `ink`, 28 dp
 * below. Tap edits it in place; leaving the field (or `완료`) saves. Empty: the same bar beside `한 줄 소개` in `ink3`.
 * Leaving the block while typing (back, the screen closing) saves the draft too, as the character card's block does.
 */
@Composable
private fun OneLinerQuote(oneLiner: String?, editable: Boolean, onSave: (String) -> Unit) {
    val colors = CivilightTheme.colors
    // Same numbers as the character card's quote block (feature:cast `OneLinerQuote`, not reachable from here).
    val style = CivilightTheme.type.body.merge(TextStyle(fontSize = 17.sp, lineHeight = 27.sp))
    var editing by rememberSaveable { mutableStateOf(false) }
    var text by rememberSaveable(oneLiner, editing) { mutableStateOf(oneLiner.orEmpty()) }
    val focus = remember { FocusRequester() }
    val focusManager = LocalFocusManager.current
    var hadFocus by remember { mutableStateOf(false) }
    // The unsaved draft, outside the snapshot so a save and a dispose in the same frame never write it twice.
    val draft = remember { DraftRef() }
    val save by rememberUpdatedState(onSave)
    val commit: () -> Unit = {
        val pending = draft.text
        draft.text = null
        editing = false
        if (pending != null && pending.trim() != oneLiner.orEmpty()) save(pending)
    }
    DisposableEffect(Unit) {
        onDispose {
            val pending = draft.text
            draft.text = null
            if (pending != null) save(pending)
        }
    }
    Row(
        Modifier
            .fillMaxWidth()
            .padding(bottom = 28.dp)
            .height(IntrinsicSize.Min)
            .then(if (editable && !editing) Modifier.pressable(onClick = { editing = true }, scaleOnPress = false, onClickLabel = HomeCopy.ONE_LINER) else Modifier),
    ) {
        Box(Modifier.width(3.dp).fillMaxHeight().background(colors.ink))
        Spacer(Modifier.width(16.dp))
        if (editing) {
            BasicTextField(
                value = text,
                onValueChange = {
                    text = it
                    draft.text = it.takeIf { v -> v.trim() != oneLiner.orEmpty() }
                },
                modifier = Modifier
                    .weight(1f)
                    .focusRequester(focus)
                    .onFocusChanged { state ->
                        if (state.isFocused) hadFocus = true
                        else if (hadFocus) {
                            hadFocus = false
                            commit()
                        }
                    },
                textStyle = style.merge(TextStyle(color = colors.ink)),
                cursorBrush = SolidColor(colors.acc),
                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done),
                keyboardActions = KeyboardActions(onDone = { focusManager.clearFocus() }),
                singleLine = false,
            )
            LaunchedEffect(Unit) {
                // A draft restored after the activity was recreated is still unsaved.
                if (text.trim() != oneLiner.orEmpty()) draft.text = text
                focus.requestFocus()
            }
        } else {
            val line = oneLiner?.takeIf { it.isNotBlank() }
            CivilightText(line ?: HomeCopy.ONE_LINER, style, Modifier.weight(1f), color = if (line != null) colors.ink else colors.ink3)
        }
    }
}

/** The one-liner's unsaved text (null when nothing is pending). */
private class DraftRef(var text: String? = null)

/** `이어 쓰기` / `바로 쓰기`: label, where, the quoted line, and `쓰기`. */
@Composable
private fun WriteRow(label: String, where: String, quote: String?, onWrite: () -> Unit) {
    val colors = CivilightTheme.colors
    val type = CivilightTheme.type
    Row(
        Modifier
            .padding(top = 8.dp)
            .fillMaxWidth()
            .topHairline(colors.line)
            .pressable(onClick = onWrite, scaleOnPress = false, onClickLabel = label)
            .padding(vertical = 14.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Column(Modifier.weight(1f)) {
            CivilightText(label, type.micro, color = colors.acc, maxLines = 1)
            ValueSwap(where, type.heading, Modifier.padding(top = 3.dp), color = colors.ink)
            if (!quote.isNullOrEmpty()) ValueSwap(quote, type.command, Modifier.padding(top = 2.dp), color = colors.ink2)
        }
        CivilightButton(HomeCopy.WRITE, onWrite)
    }
}

@Composable
private fun EpisodeLine(row: HomeRow, onEpisode: (HomeRow) -> Unit, onMenu: ((HomeRow) -> Unit)?, selected: Boolean = false) {
    val colors = CivilightTheme.colors
    val type = CivilightTheme.type
    val titleStyle = type.itemTitle.merge(TextStyle(fontWeight = if (row.current) FontWeight.Bold else FontWeight.Normal))
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .topHairline(colors.line)
            .selectedRowBackground(selected, colors.sel, colors.acc)
            .pressable(onClick = { onEpisode(row) }, scaleOnPress = false)
            .heightIn(min = 44.dp)
            .padding(vertical = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        CivilightText(row.code, type.number, color = colors.ink3, maxLines = 1)
        CivilightText(row.title, titleStyle, Modifier.weight(1f, fill = !row.hiddenTag).padding(start = 16.dp, end = 12.dp), color = if (row.current) colors.ink else colors.ink2, maxLines = 1)
        if (row.hiddenTag) {
            CivilightText(StoryCopy.HIDDEN_TAG, type.small, Modifier.weight(1f).padding(end = 12.dp), color = colors.ink3, maxLines = 1)
        }
        ValueSwap(row.status, type.small, color = if (row.writing) colors.acc else colors.ink3)
        if (onMenu != null) CivilightIconButton(IconId.More, HomeCopy.EPISODE_MENU, { onMenu(row) }, tint = colors.ink3)
    }
}

/** The `바로 가기` rows: one DS list row each with an icon and the trailing `›`; `설정` stays the last row. */
@Composable
private fun ShortcutList(shortcuts: List<HomeShortcut>, onShortcut: (HomeShortcut) -> Unit, modifier: Modifier = Modifier) {
    val colors = CivilightTheme.colors
    Column(modifier) {
        shortcuts.forEach { shortcut ->
            val icon = when (shortcut) {
                HomeShortcut.CAST -> IconId.User
                HomeShortcut.WORLD -> IconId.Book
                HomeShortcut.MAP -> IconId.Map
                HomeShortcut.CANVAS -> IconId.Layers
                HomeShortcut.GALLERY -> IconId.Image
                HomeShortcut.PAGES -> IconId.File
                HomeShortcut.TIMELINE -> IconId.Clock
                HomeShortcut.CHECKS -> IconId.Check
                HomeShortcut.SETTINGS -> IconId.Sliders
                else -> IconId.Folder
            }
            ListRow(
                title = shortcut.label,
                leading = { CivilightIcon(icon, contentDescription = null, size = 18.dp, tint = colors.ink2) },
                onClick = { onShortcut(shortcut) },
                compact = true,
                trailing = { CivilightIcon(IconId.Next, contentDescription = null, tint = colors.ink3) },
            )
        }
    }
}

/**
 * Head `⋯` `프로젝트 숨기기`, as the 서재's ⋯ does it (LIB-31, `ProtectionActions.hide` in feature:library): at once,
 * no prompt; refused with `기기 잠금 필요` on a device without a secure lock screen (§6 Q19). One undo step on
 * `project.json`; then the project stays open until the next re-lock (R19 §2) and leaves 최근 연 파일 (LIB-05).
 * Runs on the app scope so closing the screen cannot stop it between the write and `keepOpen`.
 */
private fun hideProject(deps: FeatureDeps, key: Key) {
    if (deps.biometric.availability() == AuthAvailability.NONE) {
        deps.toasts.show(HomeCopy.HIDE_NO_DEVICE_LOCK, actionLabel = null)
        return
    }
    deps.appScope.launch {
        val sessions = deps.projects
        val store = sessions.acquire(key)
        val applied = try {
            if (store.readOnly) {
                false
            } else {
                val stamp = store.stamp()
                store.update(HomeCopy.MENU_HIDE) { doc ->
                    val project = doc.project
                    if (project.protections.hidden) doc
                    else doc.copy(project = project.copy(protections = project.protections.copy(hidden = true), updatedAt = stamp.at, updatedBy = stamp.by))
                }
                true
            }
        } catch (e: ReadOnlyProjectException) {
            false
        } finally {
            sessions.release(key)
        }
        if (applied) {
            deps.unlock.keepOpen(key)
            deps.stores.appState.ensureLoaded()
            deps.stores.appState.removeRecentsOf(key)
        }
    }
}

/**
 * Head `⋯` `숨김 풀기` on a hidden project, as 프로젝트 설정's `이 프로젝트 숨기기` switch turns it off
 * (`ProtectionActions.switch` in feature:library): the LIB-32 prompt first; cancelled or failed, nothing changes
 * and nothing is said (LIB-37). One undo step on `project.json`. On the app scope, as [hideProject].
 */
private fun unhideProject(deps: FeatureDeps, key: Key) {
    deps.appScope.launch {
        if (deps.biometric.authenticate(AuthRequest(AuthCopy.HIDDEN_PROJECTS)) != AuthResult.SUCCESS) return@launch
        val sessions = deps.projects
        val store = sessions.acquire(key)
        try {
            if (!store.readOnly) {
                val stamp = store.stamp()
                store.update(HomeCopy.MENU_UNHIDE) { doc ->
                    val project = doc.project
                    if (!project.protections.hidden) doc
                    else doc.copy(project = project.copy(protections = project.protections.copy(hidden = false), updatedAt = stamp.at, updatedBy = stamp.by))
                }
            }
        } catch (_: ReadOnlyProjectException) {
            // The example: nothing to change.
        } finally {
            sessions.release(key)
        }
    }
}
