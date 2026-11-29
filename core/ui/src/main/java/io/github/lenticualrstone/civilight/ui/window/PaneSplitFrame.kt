package io.github.lenticualrstone.civilight.ui.window

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.AnimationVector1D
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.Orientation
import androidx.compose.foundation.gestures.draggable
import androidx.compose.foundation.gestures.rememberDraggableState
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.statusBars
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.semantics.CustomAccessibilityAction
import io.github.lenticualrstone.civilight.designsystem.foundation.horizontalSwipe
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.draw.drawBehind
import io.github.lenticualrstone.civilight.designsystem.component.LocalTopBarStartInset
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.layout.layout
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import io.github.lenticualrstone.civilight.designsystem.component.FilterChip
import io.github.lenticualrstone.civilight.designsystem.component.Popover
import io.github.lenticualrstone.civilight.designsystem.component.PopoverCard
import io.github.lenticualrstone.civilight.designsystem.foundation.pressable
import io.github.lenticualrstone.civilight.designsystem.glass.LocalGlassSource
import io.github.lenticualrstone.civilight.designsystem.glass.glassSource
import io.github.lenticualrstone.civilight.designsystem.glass.rememberGlassSource
import io.github.lenticualrstone.civilight.designsystem.theme.CivilightHaptics
import io.github.lenticualrstone.civilight.designsystem.theme.CivilightMotion
import io.github.lenticualrstone.civilight.designsystem.theme.CivilightTheme
import io.github.lenticualrstone.civilight.designsystem.theme.HapticToken
import io.github.lenticualrstone.civilight.designsystem.theme.LocalMotion
import io.github.lenticualrstone.civilight.designsystem.theme.Motion
import io.github.lenticualrstone.civilight.designsystem.theme.animatedColor
import io.github.lenticualrstone.civilight.designsystem.theme.rememberHaptics
import io.github.lenticualrstone.civilight.model.app.AppSettings
import io.github.lenticualrstone.civilight.model.app.PaneSplit
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.launch
import kotlin.math.roundToInt

/**
 * Where the CNV-47 ratios and the r3 panel state come from and go to: [settings] (`AppSettings.paneSplit`,
 * `AppSettings.panelClosed`) and the writers, which the shell sends to the settings store (DECISIONS §1).
 * Provided by the shell as [LocalPaneSplits].
 */
class PaneSplitSource(
    val settings: StateFlow<AppSettings>,
    private val write: (module: String, split: PaneSplit) -> Unit,
    private val writeClosed: (module: String, closed: Boolean) -> Unit = { _, _ -> },
) {
    fun set(module: String, split: PaneSplit) = write(module, split)

    /** (0.2.3, r3) Whether [module]'s side panel is closed (with the `가운데 한 칸` migration, `AppSettings.panelClosedOf`). */
    fun panelClosed(module: String): Boolean = settings.value.panelClosedOf(module)

    /** (0.2.3, r3) The writer's own choice for [module], or null when it never toggled the panel. */
    fun storedPanelClosed(module: String): Boolean? = settings.value.panelClosed[module]

    /** (0.2.3, r3) Remembers [module]'s side panel as [closed] (per screen, `AppSettings.panelClosed`). */
    fun setPanelClosed(module: String, closed: Boolean) = writeClosed(module, closed)

    companion object {
        /** In memory only: previews and tests outside the shell. */
        fun inMemory(): PaneSplitSource {
            val flow = MutableStateFlow(AppSettings())
            return PaneSplitSource(
                flow,
                { m, s -> flow.value = flow.value.withPaneSplit(m, s) },
                { m, c -> flow.value = flow.value.withPanelClosed(m, c) },
            )
        }
    }
}

/** The pane-split source of the app (CNV-47); the shell provides the stored one. */
val LocalPaneSplits = staticCompositionLocalOf { PaneSplitSource.inMemory() }

/**
 * The live split of one two-pane frame (CNV-47). [leftDp] is the left pane's width as drawn: it follows the
 * finger while dragging and settles (motion `standard`, a snap when motion is reduced) to the stored ratio.
 * Make it with [rememberPaneSplitState]; draw the handle with [PaneSplitHandle]. `feature:script` uses the
 * pair for its side panel; [SplitPanes] is the whole frame for list + detail.
 */
@Stable
class PaneSplitState internal constructor(
    val module: String,
    private val scope: CoroutineScope,
    private val source: PaneSplitSource,
) {
    private val anim: Animatable<Float, AnimationVector1D> = Animatable(0f)
    private var initialized by mutableStateOf(false)
    internal var totalDp by mutableFloatStateOf(0f)
    internal var defaultLeftDp by mutableFloatStateOf(0f)
    internal var inner by mutableStateOf(false)
    internal var stored by mutableStateOf(PaneSplit.DEFAULT)
    private var pending by mutableStateOf<PaneSplit?>(null)
    private var settleNext = false
    internal var motion: Motion = Motion(reduced = false)
    internal var haptics: CivilightHaptics? = null

    /** True while the handle is being dragged. */
    var dragging by mutableStateOf(false)
        private set

    /** The chosen ratio (the one just picked, until the store has it). */
    val split: PaneSplit get() = pending ?: stored

    /** Whether the handle shows: an inner screen where both panes keep their minimum. */
    val resizable: Boolean get() = PaneSplitRules.canResize(totalDp, inner)

    /** Where the left pane settles for [split] in this window. */
    val targetLeftDp: Float get() = PaneSplitRules.leftWidth(totalDp, split, defaultLeftDp, inner)

    /** The left pane's width as drawn now. */
    val leftDp: Float get() = if (initialized && resizable) anim.value else targetLeftDp

    internal fun onStored(value: PaneSplit) {
        stored = value
        if (pending == value) pending = null
    }

    internal suspend fun follow() {
        snapshotFlow { targetLeftDp to dragging }
            .distinctUntilChanged()
            .collectLatest { (target, drag) ->
                if (drag) return@collectLatest
                if (settleNext && initialized) {
                    settleNext = false
                    anim.animateTo(target, motion.move(CivilightMotion.standard))
                    // The settle tick (CNV-47, as the snapping card row); it stays when motion is reduced.
                    haptics?.perform(HapticToken.TICK)
                } else {
                    anim.snapTo(target)
                    initialized = true
                }
            }
    }

    internal fun startDrag() {
        if (!resizable) return
        scope.launch { anim.snapTo(leftDp) }
        initialized = true
        dragging = true
    }

    internal fun dragBy(deltaDp: Float) {
        if (!dragging) return
        scope.launch { anim.snapTo(PaneSplitRules.clampLeft(anim.value + deltaDp, totalDp)) }
    }

    internal fun endDrag() {
        if (!dragging) return
        choose(PaneSplitRules.settle(anim.value, totalDp, PaneSplitRules.clampLeft(defaultLeftDp, totalDp)))
    }

    /** Applies [value] at once (popover button or released drag) with the settle motion, and stores it. */
    fun choose(value: PaneSplit) {
        settleNext = true
        pending = value
        dragging = false
        source.set(module, value)
    }
}

/**
 * The split state of the frame [totalDp] wide for [module] (`PaneSplit.Modules`). [defaultLeftDp] is the
 * module's own left width for that total (`기본`; CNV-33 390 | rest, script its own).
 */
@Composable
fun rememberPaneSplitState(module: String, totalDp: Float, defaultLeftDp: Float): PaneSplitState {
    val source = LocalPaneSplits.current
    val scope = rememberCoroutineScope()
    val state = remember(module, source) { PaneSplitState(module, scope, source) }
    val settings by source.settings.collectAsState()
    state.onStored(settings.paneSplitOf(module))
    state.totalDp = totalDp
    state.defaultLeftDp = defaultLeftDp
    state.inner = LocalWindowLayout.current.isInner
    state.motion = LocalMotion.current
    state.haptics = rememberHaptics()
    LaunchedEffect(state) { state.follow() }
    return state
}

/**
 * The CNV-47 handle: a 4 × 32 grip in `ink3` (`acc` while pressed, dragged or open) in a 44 dp hit target,
 * to be centred on the 1 dp divider. Dragging resizes the panes; a tap opens a popover with the real buttons
 * `1:2 · 1:1 · 2:1 · 기본`. Nothing is drawn when the frame cannot be resized (cover, narrow window).
 */
@Composable
fun PaneSplitHandle(state: PaneSplitState, modifier: Modifier = Modifier) {
    if (!state.resizable) return
    val colors = CivilightTheme.colors
    val density = LocalDensity.current.density
    var open by remember { mutableStateOf(false) }
    val press = remember { MutableInteractionSource() }
    val pressed by press.collectIsPressedAsState()
    val grip by animatedColor(if (pressed || state.dragging || open) colors.acc else colors.ink3, label = "paneGrip")
    val label = PaneSplitRules.label(state.split)
    Box(
        modifier
            .size(HANDLE_HIT)
            .draggable(
                state = rememberDraggableState { px -> state.dragBy(px / density) },
                orientation = Orientation.Horizontal,
                onDragStarted = { state.startDrag() },
                onDragStopped = { state.endDrag() },
            )
            .pressable(onClick = { open = true }, scaleOnPress = false, pressOverlay = false, interactionSource = press)
            .semantics {
                contentDescription = PaneSplitCopy.HANDLE
                stateDescription = label
            },
        contentAlignment = Alignment.Center,
    ) {
        Box(Modifier.size(GRIP_WIDTH, GRIP_HEIGHT).clip(RoundedCornerShape(2.dp)).drawBehind { drawRect(grip) })
        if (open) {
            Popover(onDismissRequest = { open = false }) {
                PopoverCard(title = PaneSplitCopy.HANDLE) {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        for (choice in PaneSplitRules.CHOICES) {
                            FilterChip(PaneSplitRules.label(choice), selected = choice == state.split, onClick = {
                                state.choose(choice)
                                open = false
                            })
                        }
                    }
                }
            }
        }
    }
}

/**
 * A two-pane frame: [left] | 1 dp `line` | [right]. The split comes from [module]'s stored ratio (CNV-47);
 * [defaultLeft] gives the module's own left width for a total width (`기본`; null = r3 list 300 upright, 320 on
 * its side). On the inner screen the left pane closes and reopens by the seam button (0.2.3, r3 `Two*` / `L*`):
 * closed, it slides out, a 56 dp rail keeps `패널 열기`, and [right] widens; the choice is remembered per
 * [module]. Dragging the seam button sideways still resizes the open panes and settles to `1:2 · 1:1 · 2:1`
 * (CNV-47; a drag ending nearest the module's own width settles to `기본`), and the ratios are also the button's
 * accessibility actions. With no [hasDetail] the list stays open (the choice is kept). [railTop] is where the rail's
 * `패널 열기` row starts (null = under the status bar; a screen with its own top bar over the frame passes that bar's
 * height). On the cover screen, or when two 280 dp panes
 * do not fit, the frame keeps [defaultLeft] and cannot be resized. [bottomBar] (DS-65) is drawn once at the
 * bottom over both panes, with the left pane's live width (the rail's while closed).
 */
@Composable
fun SplitPanes(
    module: String,
    left: @Composable () -> Unit,
    right: @Composable () -> Unit,
    modifier: Modifier = Modifier,
    defaultLeft: ((totalDp: Float) -> Float)? = null,
    bottomBar: (@Composable (leftDp: () -> Float) -> Unit)? = null,
    onPanelClosedChange: ((closed: Boolean) -> Unit)? = null,
    hasDetail: Boolean = true,
    railTop: Dp? = null,
) {
    val colors = CivilightTheme.colors
    val window = LocalWindowLayout.current
    BoxWithConstraints(modifier.fillMaxSize().background(colors.bg)) {
        val total = maxWidth.value
        val fallback = defaultLeft?.invoke(total) ?: PaneSplitRules.listDetailDefaultLeft(total, window.isLandscape)
        val state = rememberPaneSplitState(module, total, fallback)
        val panel = rememberPanelCollapseState(module)
        val collapsible = PanelRules.canCollapse(window.isInner)
        // A closed list only makes sense beside something: with nothing selected the list stays (the choice is kept
        // and applies again with the next detail), so a screen never opens on a rail and an empty pane.
        panel.available = collapsible && hasDetail
        val open = { if (collapsible) panel.open else 1f }
        val closed = panel.closed
        val notify by rememberUpdatedState(onPanelClosedChange)
        LaunchedEffect(closed) { notify?.invoke(closed) }
        val railTopInset = railTop ?: WindowInsets.statusBars.asPaddingValues().calculateTopPadding()
        // Reserve top-left slot in the open list pane's header for the unified anchored IconId.Panel toggle.
        val leftStartInset = if (collapsible && hasDetail) PanelRules.RAIL.dp else 0.dp
        // DS-65: the frame's one bottom bar spans both panes and blurs both, so the panes are its glass source.
        val source = rememberGlassSource()
        Box(Modifier.fillMaxSize().then(if (bottomBar != null) Modifier.glassSource(source) else Modifier)) {
            SplitLayout(
                leftDp = { state.leftDp },
                open = open,
                panelIn = { if (collapsible) panel.panelIn else 1f },
                leftAlpha = { if (collapsible) panel.panelAlpha else 1f },
                leftGone = { collapsible && panel.gone },
                left = {
                    CompositionLocalProvider(LocalTopBarStartInset provides leftStartInset) {
                        Box(Modifier.collapsedPanel(closed)) { left() }
                    }
                },
                right = right,
                divider = { Box(Modifier.fillMaxSize().background(colors.line)) },
            )
            // Under the frame's bottom bar (which blurs it), above the panes.
            if (collapsible) {
                val (railActions, footerActions) = rememberProjectMiniRailActions(module, panel)
                PanelRail(
                    state = panel,
                    side = PanelSide.START,
                    modifier = Modifier.align(Alignment.TopStart),
                    topInset = railTopInset,
                    actions = railActions,
                    footerActions = footerActions,
                )
            }
        }
        if (bottomBar != null) {
            Box(Modifier.align(Alignment.BottomCenter)) {
                CompositionLocalProvider(LocalGlassSource provides source) {
                    bottomBar { PanelRules.mainInset(state.leftDp, open()) - PaneSplitRules.DIVIDER_DP }
                }
            }
        }
        if (collapsible && hasDetail) {
            val density = LocalDensity.current.density
            val ratios = PaneSplitRules.CHOICES.map { choice ->
                CustomAccessibilityAction("${PaneSplitCopy.HANDLE} ${PaneSplitRules.label(choice)}") {
                    state.choose(choice)
                    true
                }
            }
            PanelSeamButton(
                panel,
                PanelSide.START,
                panelDp = { state.leftDp },
                modifier = Modifier.align(Alignment.TopStart).fillMaxSize(),
                topInset = railTopInset,
                extraActions = if (!panel.closed && state.resizable) ratios else emptyList(),
                dragModifier = Modifier.horizontalSwipe(
                    enabled = !panel.closed && state.resizable,
                    onStart = { state.startDrag() },
                    onDelta = { px -> state.dragBy(px / density) },
                    onStop = { state.endDrag() },
                ),
            )
        } else {
            PaneSplitHandle(
                state,
                Modifier
                    .align(Alignment.CenterStart)
                    .layoutOffset { (state.leftDp + PaneSplitRules.DIVIDER_DP / 2f - HANDLE_HIT.value / 2f) },
            )
        }
    }
}

/** Places the node [x] dp from the start, read in the layout phase (no recomposition while dragging). */
private fun Modifier.layoutOffset(x: () -> Float): Modifier = layout { measurable, constraints ->
    val p = measurable.measure(constraints)
    layout(p.width, p.height) { p.place(IntOffset((x() * density).roundToInt(), 0)) }
}

/**
 * (0.8.0) Builds the unified project workspace icons + persistent bottom-pinned global Settings footer
 * for [PanelRail] inside [SplitPanes]. Navigating to another module from the collapsed mini-rail preserves
 * the collapsed state on the destination module so the panel never slams open unexpectedly.
 */
@Composable
private fun rememberProjectMiniRailActions(
    module: String,
    panel: PanelCollapseState,
): Pair<List<MiniRailAction>, List<MiniRailAction>> {
    val deps = io.github.lenticualrstone.civilight.ui.feature.LocalFeatureDeps.current
        ?: return emptyList<MiniRailAction>() to emptyList()
    val paneSplits = LocalPaneSplits.current
    val settings by deps.settings.collectAsState()
    val unlock by deps.unlock.state.collectAsState()
    val projectKey = deps.navigator.backStack
        .filterIsInstance<io.github.lenticualrstone.civilight.navigation.ProjectRoute>()
        .lastOrNull()?.projectKey
    val globalSettingsFooter = buildList {
        add(
            MiniRailAction(
                icon = if (unlock.hiddenGroupOpen) io.github.lenticualrstone.civilight.designsystem.icon.IconId.Unlock else io.github.lenticualrstone.civilight.designsystem.icon.IconId.EyeOff,
                label = "가린 항목",
                onClick = { deps.navigator.push(io.github.lenticualrstone.civilight.navigation.SettingsHiddenProjects) },
            ),
        )
        if (unlock.anythingOpen) {
            add(
                MiniRailAction(
                    icon = io.github.lenticualrstone.civilight.designsystem.icon.IconId.Lock,
                    label = "다시 잠그기",
                    onClick = { deps.unlock.relockNow() },
                ),
            )
        }
        add(
            MiniRailAction(
                icon = io.github.lenticualrstone.civilight.designsystem.icon.IconId.Settings,
                label = "앱 설정",
                onClick = { deps.navigator.push(io.github.lenticualrstone.civilight.navigation.Settings) },
            ),
        )
    }
    if (projectKey == null) {
        val homeActions = listOf(
            MiniRailAction(
                icon = io.github.lenticualrstone.civilight.designsystem.icon.IconId.Plus,
                label = "새 프로젝트",
                onClick = { deps.navigator.push(io.github.lenticualrstone.civilight.navigation.NewProject()) },
            ),
            MiniRailAction(
                icon = io.github.lenticualrstone.civilight.designsystem.icon.IconId.User,
                label = "인물 템플릿",
                onClick = { deps.navigator.push(io.github.lenticualrstone.civilight.navigation.TemplateList()) },
            ),
            MiniRailAction(
                icon = io.github.lenticualrstone.civilight.designsystem.icon.IconId.Text,
                label = "빠른 메모",
                onClick = { deps.navigator.push(io.github.lenticualrstone.civilight.navigation.Recording(surface = "inbox", startTyped = true)) },
            ),
            MiniRailAction(
                icon = io.github.lenticualrstone.civilight.designsystem.icon.IconId.Mic,
                label = "라이프 레코더",
                onClick = { deps.navigator.push(io.github.lenticualrstone.civilight.navigation.RecorderInbox()) },
            ),
            MiniRailAction(
                icon = io.github.lenticualrstone.civilight.designsystem.icon.IconId.Spark,
                label = "AI · 음성 모델",
                onClick = { deps.navigator.push(io.github.lenticualrstone.civilight.navigation.SettingsTtsModels) },
            ),
            MiniRailAction(
                icon = io.github.lenticualrstone.civilight.designsystem.icon.IconId.Trash,
                label = "휴지통",
                onClick = { deps.navigator.push(io.github.lenticualrstone.civilight.navigation.Trash()) },
            ),
        )
        return homeActions to globalSettingsFooter
    }
    fun navigateKeepingCollapsed(destModule: String?, route: io.github.lenticualrstone.civilight.navigation.Route) {
        if (destModule != null && panel.closed) {
            paneSplits.setPanelClosed(destModule, true)
        }
        deps.navigator.push(route)
    }
    val mainActions = settings.miniRailProject.mapNotNull { item ->
        when (item) {
            io.github.lenticualrstone.civilight.model.app.MiniRailProjectItem.SCRIPT -> MiniRailAction(
                icon = io.github.lenticualrstone.civilight.designsystem.icon.IconId.Edit,
                label = "원고",
                active = module == PaneSplit.Modules.HOME,
                onClick = { navigateKeepingCollapsed(PaneSplit.Modules.HOME, io.github.lenticualrstone.civilight.navigation.StoryStructure(projectKey)) },
            )
            io.github.lenticualrstone.civilight.model.app.MiniRailProjectItem.CAST -> MiniRailAction(
                icon = io.github.lenticualrstone.civilight.designsystem.icon.IconId.User,
                label = "인물",
                active = module == PaneSplit.Modules.CAST,
                onClick = { navigateKeepingCollapsed(PaneSplit.Modules.CAST, io.github.lenticualrstone.civilight.navigation.CastList(projectKey)) },
            )
            io.github.lenticualrstone.civilight.model.app.MiniRailProjectItem.WORLD -> MiniRailAction(
                icon = io.github.lenticualrstone.civilight.designsystem.icon.IconId.Book,
                label = "세계",
                active = module == PaneSplit.Modules.WORLD,
                onClick = { navigateKeepingCollapsed(PaneSplit.Modules.WORLD, io.github.lenticualrstone.civilight.navigation.World(projectKey)) },
            )
            io.github.lenticualrstone.civilight.model.app.MiniRailProjectItem.MAP -> MiniRailAction(
                icon = io.github.lenticualrstone.civilight.designsystem.icon.IconId.Map,
                label = "지도",
                onClick = { deps.navigator.push(io.github.lenticualrstone.civilight.navigation.MapList(projectKey)) },
            )
            io.github.lenticualrstone.civilight.model.app.MiniRailProjectItem.TIMELINE -> MiniRailAction(
                icon = io.github.lenticualrstone.civilight.designsystem.icon.IconId.Clock,
                label = "연표",
                active = module == PaneSplit.Modules.TIMELINE,
                onClick = { navigateKeepingCollapsed(PaneSplit.Modules.TIMELINE, io.github.lenticualrstone.civilight.navigation.Timeline(projectKey)) },
            )
            io.github.lenticualrstone.civilight.model.app.MiniRailProjectItem.CHECKS -> MiniRailAction(
                icon = io.github.lenticualrstone.civilight.designsystem.icon.IconId.Check,
                label = "점검",
                active = module == PaneSplit.Modules.CHECKS,
                onClick = { navigateKeepingCollapsed(PaneSplit.Modules.CHECKS, io.github.lenticualrstone.civilight.navigation.CheckCenter(projectKey)) },
            )
            io.github.lenticualrstone.civilight.model.app.MiniRailProjectItem.GALLERY -> MiniRailAction(
                icon = io.github.lenticualrstone.civilight.designsystem.icon.IconId.Image,
                label = "갤러리",
                active = module == PaneSplit.Modules.GALLERY,
                onClick = { navigateKeepingCollapsed(PaneSplit.Modules.GALLERY, io.github.lenticualrstone.civilight.navigation.Gallery.ofProject(projectKey)) },
            )
            // Global Settings is always pinned in the footer; keep ProjectSettings accessible if explicitly toggled.
            io.github.lenticualrstone.civilight.model.app.MiniRailProjectItem.SETTINGS -> MiniRailAction(
                icon = io.github.lenticualrstone.civilight.designsystem.icon.IconId.Sliders,
                label = "프로젝트 설정",
                onClick = { deps.navigator.push(io.github.lenticualrstone.civilight.navigation.ProjectSettings(projectKey)) },
            )
        }
    }
    return mainActions to globalSettingsFooter
}

/**
 * left | divider | right, with the left width and the open amount read in the layout phase. While the left pane
 * closes it slides out past the start edge by [panelIn] (keeping its width, so it does not re-flow; with reduced
 * motion it stays and fades) and the right pane starts at [PanelRules.mainInset] for [open]; once [leftGone] the
 * left pane is not placed at all (no touches, no drawing). Draws a soft dynamic seam shadow while in motion.
 */
@Composable
private fun SplitLayout(
    leftDp: () -> Float,
    open: () -> Float,
    panelIn: () -> Float,
    leftAlpha: () -> Float,
    leftGone: () -> Boolean,
    left: @Composable () -> Unit,
    right: @Composable () -> Unit,
    divider: @Composable () -> Unit,
) {
    val seamShadowColor = CivilightTheme.colors.ink.copy(alpha = if (CivilightTheme.colors.isDark) 0.28f else 0.12f)
    Layout(
        contents = listOf(
            { Box(Modifier.clipToBounds().graphicsLayer { alpha = leftAlpha(); clip = true }) { left() } },
            divider,
            { Box(Modifier.clipToBounds()) { right() } },
            {
                Box(
                    Modifier
                        .fillMaxSize()
                        .drawBehind {
                            val o = open().coerceIn(0f, 1f)
                            val transit = kotlin.math.sin(o * kotlin.math.PI).toFloat().coerceIn(0f, 1f)
                            if (transit > 0.01f) {
                                drawRect(
                                    brush = androidx.compose.ui.graphics.Brush.horizontalGradient(
                                        0f to seamShadowColor.copy(alpha = seamShadowColor.alpha * transit),
                                        1f to androidx.compose.ui.graphics.Color.Transparent,
                                    ),
                                )
                            }
                        },
                )
            },
        ),
        modifier = Modifier.fillMaxSize(),
    ) { (l, d, r, s), constraints ->
        val total = constraints.maxWidth
        val height = constraints.maxHeight
        val dividerPx = (PaneSplitRules.DIVIDER_DP * density).roundToInt().coerceAtLeast(1)
        val shadowPx = (16f * density).roundToInt().coerceAtLeast(1)
        val leftPx = (leftDp() * density).roundToInt().coerceIn(0, (total - dividerPx).coerceAtLeast(0))
        val o = open()
        val shiftPx = (PanelRules.panelShift(leftDp(), panelIn()) * density).roundToInt().coerceIn(0, leftPx)
        val mainStart = (PanelRules.mainInset(leftDp(), o) * density).roundToInt().coerceIn(0, total)
        val rightPx = (total - mainStart).coerceAtLeast(0)
        val lp = l.first().measure(Constraints.fixed(leftPx, height))
        val dp = d.first().measure(Constraints.fixed(dividerPx, height))
        val rp = r.first().measure(Constraints.fixed(rightPx, height))
        val sp = s.first().measure(Constraints.fixed(shadowPx, height))
        val gone = leftGone()
        layout(total, height) {
            rp.place(mainStart, 0)
            if (!gone) {
                lp.place(-shiftPx, 0, zIndex = 1f)
                dp.place(leftPx - shiftPx, 0, zIndex = 1f)
                sp.place(leftPx - shiftPx + dividerPx, 0, zIndex = 1.5f)
            }
        }
    }
}

private val HANDLE_HIT = 44.dp
private val GRIP_WIDTH = 4.dp
private val GRIP_HEIGHT = 32.dp
