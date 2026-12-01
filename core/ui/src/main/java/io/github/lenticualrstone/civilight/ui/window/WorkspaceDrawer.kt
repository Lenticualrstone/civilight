package io.github.lenticualrstone.civilight.ui.window

import androidx.compose.animation.core.Animatable
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.util.VelocityTracker
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import io.github.lenticualrstone.civilight.designsystem.component.CivilightText
import io.github.lenticualrstone.civilight.designsystem.foundation.HitTarget
import io.github.lenticualrstone.civilight.designsystem.foundation.PressAction
import io.github.lenticualrstone.civilight.designsystem.foundation.endHairline
import io.github.lenticualrstone.civilight.designsystem.foundation.pressable
import io.github.lenticualrstone.civilight.designsystem.glass.GlassBackground
import io.github.lenticualrstone.civilight.designsystem.glass.GlassMode
import io.github.lenticualrstone.civilight.designsystem.glass.GlassSurface
import io.github.lenticualrstone.civilight.designsystem.glass.LocalGlassSource
import io.github.lenticualrstone.civilight.designsystem.glass.OnGlass
import io.github.lenticualrstone.civilight.designsystem.glass.glassSource
import io.github.lenticualrstone.civilight.designsystem.glass.rememberGlassSource
import io.github.lenticualrstone.civilight.designsystem.icon.CivilightIcon
import io.github.lenticualrstone.civilight.designsystem.icon.IconId
import io.github.lenticualrstone.civilight.designsystem.theme.CivilightMotion
import io.github.lenticualrstone.civilight.designsystem.theme.CivilightTheme
import io.github.lenticualrstone.civilight.designsystem.theme.HapticToken
import io.github.lenticualrstone.civilight.designsystem.theme.LocalBackHandler
import io.github.lenticualrstone.civilight.designsystem.theme.LocalGlassMode
import io.github.lenticualrstone.civilight.designsystem.theme.LocalLabsConfig
import io.github.lenticualrstone.civilight.designsystem.theme.LocalMotion
import io.github.lenticualrstone.civilight.designsystem.theme.rememberHaptics
import io.github.lenticualrstone.civilight.navigation.CanvasBoard
import io.github.lenticualrstone.civilight.navigation.ExampleTour
import io.github.lenticualrstone.civilight.navigation.HiddenProjectLock
import io.github.lenticualrstone.civilight.navigation.HoloExperiment
import io.github.lenticualrstone.civilight.navigation.ImageCrop
import io.github.lenticualrstone.civilight.navigation.MapList
import io.github.lenticualrstone.civilight.navigation.MapRoute
import io.github.lenticualrstone.civilight.navigation.NewProject
import io.github.lenticualrstone.civilight.navigation.Onboarding
import io.github.lenticualrstone.civilight.navigation.OpenFile
import io.github.lenticualrstone.civilight.navigation.OverlayRoute
import io.github.lenticualrstone.civilight.navigation.ProjectRoute
import io.github.lenticualrstone.civilight.navigation.RelationMap
import io.github.lenticualrstone.civilight.navigation.RestoreBackup
import io.github.lenticualrstone.civilight.navigation.Restoring
import io.github.lenticualrstone.civilight.navigation.Route
import io.github.lenticualrstone.civilight.navigation.Script
import io.github.lenticualrstone.civilight.navigation.TimelineMap
import io.github.lenticualrstone.civilight.navigation.Walkthrough
import io.github.lenticualrstone.civilight.ui.feature.LocalFeatureDeps
import kotlin.math.abs
import kotlinx.coroutines.launch

/** Controller for the frosted side navigation drawer (both on Home `서재` and inside active project workspaces). */
@Stable
class WorkspaceDrawerState {
    var isOpen by mutableStateOf(false)
        private set

    fun open() {
        isOpen = true
    }

    fun close() {
        isOpen = false
    }

    fun toggle() {
        isOpen = !isOpen
    }
}

val LocalWorkspaceDrawer = staticCompositionLocalOf<WorkspaceDrawerState?> { null }

/**
 * (0.9.2) Pure gesture eligibility and settle rules for the X-style full-screen push drawer,
 * separated from Compose so unit tests can verify route exclusions and fling/threshold decisions.
 */
object WorkspaceDrawerGesturePolicy {
    const val HORIZONTAL_BIAS_RATIO: Float = 1.35f
    const val OPEN_PROGRESS_THRESHOLD: Float = 0.35f
    const val CLOSE_PROGRESS_THRESHOLD: Float = 0.65f

    /**
     * Returns true when a full-screen left-to-right swipe may open the side drawer on [topRoute].
     * Disabled when another back-closing layer (sheet, panel, edit mode) is open; on routes whose
     * primary interaction is free-form 2D panning/dragging (maps, timeline map, canvas, image crop,
     * overlays); on the hidden-project lock; on the manuscript editor (its blocks swipe for buttons);
     * and on one-way flows that must finish first (onboarding, tours, new project, file open, restore).
     * The app lock is drawn above the navigation, never on the back stack, so it needs no check here.
     */
    fun allowSwipeOpen(topRoute: Route?, otherLayersOpen: Boolean): Boolean {
        if (otherLayersOpen || topRoute == null) return false
        if (topRoute is OverlayRoute) return false
        if (topRoute is HiddenProjectLock) return false
        if (topRoute is MapRoute && topRoute !is MapList) return false
        if (topRoute is CanvasBoard || topRoute is ImageCrop || topRoute is HoloExperiment || topRoute is RelationMap) return false
        if (topRoute is TimelineMap || topRoute is Script) return false
        if (topRoute is Onboarding || topRoute is Walkthrough || topRoute is ExampleTour || topRoute is NewProject) return false
        if (topRoute is OpenFile || topRoute is RestoreBackup || topRoute is Restoring) return false
        return true
    }

    /** True when the accumulated drag clearly favours horizontal motion past [touchSlop]. */
    fun isHorizontalGesture(totalDx: Float, totalDy: Float, touchSlop: Float): Boolean =
        abs(totalDx) >= touchSlop && abs(totalDx) > abs(totalDy) * HORIZONTAL_BIAS_RATIO

    /** Decides whether releasing a drag at [progress] with horizontal [velocityPxPerSec] settles open. */
    fun shouldSettleOpen(
        progress: Float,
        velocityPxPerSec: Float,
        flingThresholdPxPerSec: Float,
        wasOpen: Boolean,
    ): Boolean {
        if (velocityPxPerSec >= flingThresholdPxPerSec) return true
        if (velocityPxPerSec <= -flingThresholdPxPerSec) return false
        return if (wasOpen) progress >= CLOSE_PROGRESS_THRESHOLD else progress >= OPEN_PROGRESS_THRESHOLD
    }
}

/** (0.9.3) True while the unfolded screen shows the workspace rail: screens then draw no `메뉴 열기` button of their own. */
val LocalWorkspaceRailShown = compositionLocalOf { false }

/**
 * (0.9.1 … 0.9.3) The side navigation drawer, and on the unfolded screen the rail: the drawer collapsed to its icons.
 * Both draw [WorkspaceNav.items]: 서재 mode with no project on the stack, 작품 mode inside one.
 *
 * - Cover: no rail. Swiping left-to-right on eligible screens pushes the content aside X-style (Labs
 *   `swipePushDrawer`, on by default) or opens the frosted overlay drawer; the screens' `메뉴 열기` opens it too.
 * - Unfolded: a 56 dp rail is always at the start (not on the one-way flows, [WorkspaceNav.showsRail]); the content
 *   starts right of it. Its `메뉴 열기` button, or a swipe, widens it into the labelled drawer over the content.
 */
@Composable
fun ProjectWorkspaceDrawerHost(
    modifier: Modifier = Modifier,
    openLayerCount: () -> Int = { 0 },
    content: @Composable () -> Unit,
) {
    val drawerState = remember { WorkspaceDrawerState() }
    val deps = LocalFeatureDeps.current
    val motion = LocalMotion.current
    val labs = LocalLabsConfig.current
    val fluidSprings = labs.fluidSprings
    val inner = LocalWindowLayout.current.isInner
    // Unfolded, the drawer widens over the content from the rail; it never pushes the content.
    val pushSwipeMode = labs.swipePushDrawer && !inner
    val swipeEnabled = labs.swipePushDrawer || inner
    val glassMode = LocalGlassMode.current
    val haptics = rememberHaptics()
    val colors = CivilightTheme.colors
    val scope = rememberCoroutineScope()
    val density = LocalDensity.current

    val drawerWidth = 272.dp
    val drawerWidthPx = with(density) { drawerWidth.toPx() }
    val flingThresholdPx = with(density) { 420.dp.toPx() }

    val backStack = deps?.navigator?.backStack
    val topRoute = backStack?.lastOrNull() as? Route
    val baseRoute = backStack?.let { WorkspaceNav.baseRoute(it) }
    val activeProjectKey = backStack
        ?.filterIsInstance<ProjectRoute>()
        ?.lastOrNull()?.projectKey
    val showRail = inner && deps != null && WorkspaceNav.showsRail(baseRoute)

    // Close automatically whenever the top route changes while open, and on fold / unfold.
    var lastObservedRoute by remember { mutableStateOf(topRoute) }
    LaunchedEffect(topRoute) {
        if (topRoute != lastObservedRoute) {
            lastObservedRoute = topRoute
            if (drawerState.isOpen) {
                drawerState.close()
            }
        }
    }
    LaunchedEffect(inner) { if (drawerState.isOpen) drawerState.close() }

    val progress = remember { Animatable(0f) }
    var composed by remember { mutableStateOf(false) }
    var isDragging by remember { mutableStateOf(false) }
    var settleTrigger by remember { mutableIntStateOf(0) }
    var pendingVelocity by remember { mutableFloatStateOf(0f) }

    LaunchedEffect(drawerState.isOpen, settleTrigger) {
        if (isDragging) return@LaunchedEffect
        val velocity = pendingVelocity
        pendingVelocity = 0f
        if (drawerState.isOpen) {
            composed = true
            if (progress.value < 0.05f) haptics.perform(HapticToken.TICK)
            val spec = if (fluidSprings && !motion.reduced) motion.panelSpring() else motion.spec<Float>(CivilightMotion.panelSlide)
            progress.animateTo(1f, spec, initialVelocity = velocity)
        } else {
            val spec = if (fluidSprings && !motion.reduced && velocity != 0f) motion.panelSpring() else motion.spec<Float>(CivilightMotion.exit)
            progress.animateTo(0f, spec, initialVelocity = velocity)
            if (!isDragging && !drawerState.isOpen) {
                composed = false
            }
        }
    }

    LocalBackHandler.current(drawerState.isOpen) { drawerState.close() }

    val latestTopRoute by rememberUpdatedState(topRoute)
    val latestOpenLayerCount by rememberUpdatedState(openLayerCount)
    val latestSwipeEnabled by rememberUpdatedState(swipeEnabled)
    val latestDrawerWidthPx by rememberUpdatedState(drawerWidthPx)
    val latestFlingThresholdPx by rememberUpdatedState(flingThresholdPx)

    val glassSource = rememberGlassSource()
    val recordBackdrop = !pushSwipeMode && !inner && composed && (glassMode == GlassMode.BLUR || glassMode == GlassMode.BLUR_COSTLY)

    fun go(item: NavItemId) {
        val d = deps ?: return
        drawerState.close()
        WorkspaceNav.open(item, d.navigator, activeProjectKey, topRoute, relock = { d.unlock.relockNow() })
    }

    val gestureModifier = if (swipeEnabled && deps != null) {
        Modifier.pointerInput(drawerState) {
            val touchSlop = viewConfiguration.touchSlop
            awaitEachGesture {
                val down = awaitFirstDown(requireUnconsumed = false, pass = PointerEventPass.Main)
                val pointerId = down.id
                val wasOpen = drawerState.isOpen || progress.value > 0.5f
                val otherLayersOpen = latestOpenLayerCount() > (if (drawerState.isOpen) 1 else 0)
                val canSwipeOpen = latestSwipeEnabled &&
                    WorkspaceDrawerGesturePolicy.allowSwipeOpen(latestTopRoute, otherLayersOpen)

                if (!wasOpen && !canSwipeOpen) return@awaitEachGesture

                var totalDx = 0f
                var totalDy = 0f
                var dragLocked = false
                var currentProgress = progress.value
                val velocityTracker = VelocityTracker()
                velocityTracker.addPosition(down.uptimeMillis, down.position)

                try {
                    while (true) {
                        val event = awaitPointerEvent(PointerEventPass.Main)
                        val change = event.changes.firstOrNull { it.id == pointerId } ?: break
                        if (!change.pressed) break

                        val dx = change.position.x - change.previousPosition.x
                        val dy = change.position.y - change.previousPosition.y

                        if (!dragLocked) {
                            if (change.isConsumed) break
                            totalDx += dx
                            totalDy += dy

                            if (abs(totalDy) >= touchSlop && abs(totalDy) > abs(totalDx)) {
                                break
                            }
                            if (WorkspaceDrawerGesturePolicy.isHorizontalGesture(totalDx, totalDy, touchSlop)) {
                                val opening = totalDx > 0f && !wasOpen && canSwipeOpen
                                val closing = totalDx < 0f && (wasOpen || progress.value > 0.01f)
                                if (!opening && !closing) break

                                dragLocked = true
                                isDragging = true
                                composed = true
                                if (opening) haptics.perform(HapticToken.TICK)
                                change.consume()
                                velocityTracker.addPosition(change.uptimeMillis, change.position)
                                val widthPx = latestDrawerWidthPx.coerceAtLeast(1f)
                                currentProgress = (progress.value + totalDx / widthPx).coerceIn(0f, 1f)
                                val snapTarget = currentProgress
                                scope.launch { progress.snapTo(snapTarget) }
                            }
                        } else {
                            change.consume()
                            velocityTracker.addPosition(change.uptimeMillis, change.position)
                            val widthPx = latestDrawerWidthPx.coerceAtLeast(1f)
                            currentProgress = (currentProgress + dx / widthPx).coerceIn(0f, 1f)
                            val snapTarget = currentProgress
                            scope.launch { progress.snapTo(snapTarget) }
                        }
                    }
                } finally {
                    if (dragLocked) {
                        val widthPx = latestDrawerWidthPx.coerceAtLeast(1f)
                        val velocityX = velocityTracker.calculateVelocity().x
                        val targetOpen = WorkspaceDrawerGesturePolicy.shouldSettleOpen(
                            progress = currentProgress,
                            velocityPxPerSec = velocityX,
                            flingThresholdPxPerSec = latestFlingThresholdPx,
                            wasOpen = wasOpen,
                        )
                        pendingVelocity = (velocityX / widthPx).coerceIn(-6f, 6f)
                        isDragging = false
                        if (targetOpen != drawerState.isOpen) {
                            if (targetOpen) drawerState.open() else drawerState.close()
                        } else {
                            settleTrigger += 1
                        }
                    }
                }
            }
        }
    } else {
        Modifier
    }

    CompositionLocalProvider(LocalWorkspaceDrawer provides drawerState, LocalWorkspaceRailShown provides showRail) {
        Box(modifier.fillMaxSize().then(gestureModifier)) {
            Row(Modifier.fillMaxSize()) {
                if (showRail && deps != null) {
                    val unlock by deps.unlock.state.collectAsState()
                    // Sheets and overlays are drawn inside the content and do not cover the rail: it waits for them.
                    val railFree = { latestOpenLayerCount() == 0 && latestTopRoute !is OverlayRoute }
                    WorkspaceRail(
                        sections = WorkspaceNav.items(activeProjectKey, unlock.hiddenGroupOpen, unlock.anythingOpen),
                        activeRoute = baseRoute,
                        onMenu = { if (railFree()) drawerState.open() },
                        onItem = { if (railFree()) go(it) },
                    )
                }
                // Main content: pushed right 1:1 in X-style push mode; static underneath otherwise.
                Box(
                    Modifier
                        .weight(1f)
                        .fillMaxHeight()
                        // Scene transitions slide inside the content and never over the rail.
                        .then(if (showRail) Modifier.clipToBounds() else Modifier)
                        .graphicsLayer {
                            if (pushSwipeMode && !motion.reduced) {
                                translationX = progress.value * drawerWidth.toPx()
                            }
                        }
                        .glassSource(glassSource, enabled = recordBackdrop),
                ) {
                    content()
                }
            }

            if (composed && deps != null) {
                val unlock by deps.unlock.state.collectAsState()
                val statusTop = WindowInsets.statusBars.asPaddingValues().calculateTopPadding()
                val navBottom = WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding()
                val sections = WorkspaceNav.items(activeProjectKey, unlock.hiddenGroupOpen, unlock.anythingOpen)

                // Shade scrim: moves with the pushed content in push mode, covers full screen in overlay mode.
                Box(
                    Modifier
                        .fillMaxSize()
                        .graphicsLayer {
                            val p = progress.value
                            if (pushSwipeMode && !motion.reduced) {
                                translationX = p * drawerWidth.toPx()
                                alpha = p * 0.45f
                            } else {
                                alpha = p
                            }
                        }
                        .background(colors.shade)
                        .clearAndSetSemantics { }
                        .clickable(
                            interactionSource = remember { MutableInteractionSource() },
                            indication = null,
                            onClick = drawerState::close,
                        ),
                )

                // Side navigation drawer (elevated solid surface in push mode; frosted glass in overlay mode).
                CompositionLocalProvider(LocalGlassSource provides glassSource) {
                    Box(
                        Modifier
                            .align(Alignment.TopStart)
                            .width(drawerWidth)
                            .fillMaxHeight()
                            .graphicsLayer {
                                val p = progress.value
                                translationX = if (motion.reduced) 0f else -(1f - p) * drawerWidth.toPx()
                                alpha = if (motion.reduced) p else 1f
                            },
                    ) {
                        if (pushSwipeMode || inner) {
                            Box(Modifier.matchParentSize().background(colors.raise))
                        } else {
                            GlassBackground(GlassSurface.PANEL, Modifier.matchParentSize())
                        }
                        OnGlass {
                            Column(
                                Modifier
                                    .fillMaxSize()
                                    .endHairline(colors.line)
                                    .padding(
                                        top = statusTop + 16.dp,
                                        bottom = navBottom + 16.dp,
                                        start = 14.dp,
                                        end = 14.dp,
                                    ),
                            ) {
                                // Header
                                Row(
                                    Modifier
                                        .fillMaxWidth()
                                        .padding(horizontal = 6.dp, vertical = 4.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                ) {
                                    CivilightText(
                                        if (activeProjectKey != null) "워크스페이스" else "Civilight",
                                        CivilightTheme.type.sec,
                                        color = colors.ink3,
                                        maxLines = 1,
                                    )
                                    Box(
                                        Modifier
                                            .size(36.dp)
                                            .clip(RoundedCornerShape(10.dp))
                                            .pressable(PressAction.Click(drawerState::close), role = Role.Button, hitTarget = HitTarget.SMALL)
                                            .semantics { contentDescription = WorkspaceNav.MENU_CLOSE },
                                        contentAlignment = Alignment.Center,
                                    ) {
                                        CivilightIcon(IconId.X, contentDescription = null, size = 18.dp, tint = colors.ink2)
                                    }
                                }

                                Spacer(Modifier.height(8.dp))
                                DrawerDivider()
                                Spacer(Modifier.height(10.dp))

                                Column(
                                    Modifier
                                        .weight(1f)
                                        .verticalScroll(rememberScrollState()),
                                    verticalArrangement = Arrangement.spacedBy(4.dp),
                                ) {
                                    sections.main.forEachIndexed { index, group ->
                                        if (index > 0) {
                                            Spacer(Modifier.height(6.dp))
                                            DrawerDivider()
                                            Spacer(Modifier.height(6.dp))
                                        }
                                        group.forEach { item ->
                                            DrawerNavItem(item.icon, item.label, WorkspaceNav.isActive(item.id, baseRoute)) { go(item.id) }
                                        }
                                    }
                                }

                                // Pinned bottom group.
                                Spacer(Modifier.height(8.dp))
                                DrawerDivider()
                                Spacer(Modifier.height(8.dp))
                                sections.footer.forEach { item ->
                                    DrawerNavItem(item.icon, item.label, WorkspaceNav.isActive(item.id, baseRoute)) { go(item.id) }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun DrawerDivider() {
    Box(Modifier.fillMaxWidth().padding(horizontal = 6.dp).height(1.dp).background(CivilightTheme.colors.line))
}

/**
 * (0.9.3) The drawer collapsed: 56 dp of the same items as icons, with `메뉴 열기` on top (it widens into the
 * drawer) and the bottom group pinned to the bottom. A hairline on its end edge, as the r3 `.rail`.
 */
@Composable
private fun WorkspaceRail(
    sections: NavSections,
    activeRoute: Route?,
    onMenu: () -> Unit,
    onItem: (NavItemId) -> Unit,
) {
    val colors = CivilightTheme.colors
    val statusTop = WindowInsets.statusBars.asPaddingValues().calculateTopPadding()
    val navBottom = WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding()
    Box(
        Modifier
            .fillMaxHeight()
            .width(PanelRules.RAIL_SPACE.dp)
            .endHairline(colors.line),
    ) {
        GlassBackground(GlassSurface.PANEL, Modifier.matchParentSize())
        OnGlass {
            Column(
                Modifier
                    .fillMaxHeight()
                    .width(PanelRules.RAIL.dp)
                    .padding(top = statusTop + 16.dp, bottom = navBottom + 16.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                RailButton(IconId.Menu, WorkspaceNav.MENU_OPEN, active = false, size = PanelRules.REOPEN_SIZE.dp, onClick = onMenu)
                Column(
                    Modifier
                        .weight(1f)
                        .verticalScroll(rememberScrollState()),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    sections.main.forEach { group ->
                        Spacer(Modifier.height(2.dp))
                        Box(Modifier.width(24.dp).height(1.dp).background(colors.line))
                        Spacer(Modifier.height(2.dp))
                        group.forEach { item ->
                            RailButton(item.icon, item.label, WorkspaceNav.isActive(item.id, activeRoute)) { onItem(item.id) }
                        }
                    }
                }
                Spacer(Modifier.height(6.dp))
                Box(Modifier.width(24.dp).height(1.dp).background(colors.line))
                Spacer(Modifier.height(8.dp))
                Column(
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    sections.footer.forEach { item ->
                        RailButton(item.icon, item.label, WorkspaceNav.isActive(item.id, activeRoute)) { onItem(item.id) }
                    }
                }
            }
        }
    }
}

@Composable
private fun RailButton(
    icon: IconId,
    label: String,
    active: Boolean,
    size: androidx.compose.ui.unit.Dp = 40.dp,
    onClick: () -> Unit,
) {
    val colors = CivilightTheme.colors
    val shape = RoundedCornerShape(12.dp)
    Box(
        Modifier
            .pressable(onClick = onClick, scaleOnPress = true, shape = shape, hitTarget = HitTarget.ICON_BUTTON)
            .size(size)
            .background(if (active) colors.sel else androidx.compose.ui.graphics.Color.Transparent, shape)
            .semantics {
                contentDescription = label
                selected = active
            },
        contentAlignment = Alignment.Center,
    ) {
        CivilightIcon(icon, contentDescription = null, size = 19.dp, tint = if (active) colors.acc else colors.ink2)
    }
}

@Composable
private fun DrawerNavItem(
    icon: IconId,
    label: String,
    active: Boolean,
    onClick: () -> Unit,
) {
    val colors = CivilightTheme.colors
    val shape = RoundedCornerShape(14.dp)
    Row(
        Modifier
            .fillMaxWidth()
            .clip(shape)
            .then(if (active) Modifier.background(colors.sel) else Modifier)
            .pressable(PressAction.Click(onClick), role = Role.Button, shape = shape, scaleOnPress = false)
            .semantics { selected = active }
            .heightIn(min = 46.dp)
            .padding(horizontal = 12.dp, vertical = 10.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        CivilightIcon(
            icon,
            contentDescription = null,
            size = 19.dp,
            tint = if (active) colors.acc else colors.ink2,
        )
        CivilightText(
            label,
            CivilightTheme.type.itemTitleCompact.copy(fontWeight = if (active) FontWeight.SemiBold else FontWeight.Medium),
            color = if (active) colors.acc else colors.ink,
            maxLines = 1,
        )
    }
}
