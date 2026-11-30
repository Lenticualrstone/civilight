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
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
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
import io.github.lenticualrstone.civilight.model.app.MiniRailProjectItem
import io.github.lenticualrstone.civilight.navigation.CanvasBoard
import io.github.lenticualrstone.civilight.navigation.CastList
import io.github.lenticualrstone.civilight.navigation.CheckCenter
import io.github.lenticualrstone.civilight.navigation.ExampleTour
import io.github.lenticualrstone.civilight.navigation.Gallery
import io.github.lenticualrstone.civilight.navigation.HiddenProjectLock
import io.github.lenticualrstone.civilight.navigation.HoloExperiment
import io.github.lenticualrstone.civilight.navigation.ImageCrop
import io.github.lenticualrstone.civilight.navigation.Library
import io.github.lenticualrstone.civilight.navigation.MapList
import io.github.lenticualrstone.civilight.navigation.MapRoute
import io.github.lenticualrstone.civilight.navigation.NewProject
import io.github.lenticualrstone.civilight.navigation.Onboarding
import io.github.lenticualrstone.civilight.navigation.OpenFile
import io.github.lenticualrstone.civilight.navigation.OverlayRoute
import io.github.lenticualrstone.civilight.navigation.ProjectHome
import io.github.lenticualrstone.civilight.navigation.ProjectRoute
import io.github.lenticualrstone.civilight.navigation.ProjectSettings
import io.github.lenticualrstone.civilight.navigation.RecorderInbox
import io.github.lenticualrstone.civilight.navigation.Recording
import io.github.lenticualrstone.civilight.navigation.RelationMap
import io.github.lenticualrstone.civilight.navigation.RestoreBackup
import io.github.lenticualrstone.civilight.navigation.Restoring
import io.github.lenticualrstone.civilight.navigation.Route
import io.github.lenticualrstone.civilight.navigation.Script
import io.github.lenticualrstone.civilight.navigation.Settings
import io.github.lenticualrstone.civilight.navigation.SettingsBackup
import io.github.lenticualrstone.civilight.navigation.SettingsHiddenProjects
import io.github.lenticualrstone.civilight.navigation.StoryStructure
import io.github.lenticualrstone.civilight.navigation.TemplateList
import io.github.lenticualrstone.civilight.navigation.Timeline
import io.github.lenticualrstone.civilight.navigation.TimelineMap
import io.github.lenticualrstone.civilight.navigation.Trash
import io.github.lenticualrstone.civilight.navigation.Walkthrough
import io.github.lenticualrstone.civilight.navigation.World
import io.github.lenticualrstone.civilight.navigation.popTo
import io.github.lenticualrstone.civilight.navigation.resetTo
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

/**
 * (0.9.1 / 0.9.2) Unified side navigation drawer for both:
 * 1) **Home (`서재`) mode** (`activeProjectKey == null`): 1-tap navigation to `서재`, `새 프로젝트`, `가린 항목`,
 *    `인물 · 속성 템플릿`, `빠른 메모`, `라이프 레코더`, `백업 · 복원`, `휴지통`, and `앱 설정`.
 * 2) **Project Workspace mode** (`activeProjectKey != null`): project workspace tools (`작품 홈 · 원고 · 인물 · 세계 · 지도 · 연표 · 점검 · 갤러리 · 프로젝트 설정`)
 *    plus 1-tap `서재로 이동`, `가린 항목`, `다시 잠그기`, and `앱 설정`.
 *
 * When Labs `swipePushDrawer` is ON (default in 0.9.2), swiping left-to-right anywhere on eligible screens
 * (including inside project sub-screens and character detail) pushes the main content aside X-style to reveal
 * the drawer; when OFF, falls back to the classic frosted-glass overlay drawer.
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
    val pushSwipeMode = labs.swipePushDrawer
    val glassMode = LocalGlassMode.current
    val haptics = rememberHaptics()
    val colors = CivilightTheme.colors
    val scope = rememberCoroutineScope()
    val density = LocalDensity.current

    val drawerWidth = 272.dp
    val drawerWidthPx = with(density) { drawerWidth.toPx() }
    val flingThresholdPx = with(density) { 420.dp.toPx() }

    val topRoute = deps?.navigator?.backStack?.lastOrNull() as? Route
    val activeProjectKey = deps?.navigator?.backStack
        ?.filterIsInstance<ProjectRoute>()
        ?.lastOrNull()?.projectKey

    // Close automatically whenever the top route changes while open.
    var lastObservedRoute by remember { mutableStateOf(topRoute) }
    LaunchedEffect(topRoute) {
        if (topRoute != lastObservedRoute) {
            lastObservedRoute = topRoute
            if (drawerState.isOpen) {
                drawerState.close()
            }
        }
    }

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
    val latestPushSwipeMode by rememberUpdatedState(pushSwipeMode)
    val latestDrawerWidthPx by rememberUpdatedState(drawerWidthPx)
    val latestFlingThresholdPx by rememberUpdatedState(flingThresholdPx)

    val glassSource = rememberGlassSource()
    val recordBackdrop = !pushSwipeMode && composed && (glassMode == GlassMode.BLUR || glassMode == GlassMode.BLUR_COSTLY)

    val gestureModifier = if (pushSwipeMode && deps != null) {
        Modifier.pointerInput(drawerState) {
            val touchSlop = viewConfiguration.touchSlop
            awaitEachGesture {
                val down = awaitFirstDown(requireUnconsumed = false, pass = PointerEventPass.Main)
                val pointerId = down.id
                val wasOpen = drawerState.isOpen || progress.value > 0.5f
                val otherLayersOpen = latestOpenLayerCount() > (if (drawerState.isOpen) 1 else 0)
                val canSwipeOpen = latestPushSwipeMode &&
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

    CompositionLocalProvider(LocalWorkspaceDrawer provides drawerState) {
        Box(modifier.fillMaxSize().then(gestureModifier)) {
            // Main content: pushed right 1:1 in X-style push mode; static underneath in classic overlay mode.
            Box(
                Modifier
                    .fillMaxSize()
                    .graphicsLayer {
                        if (pushSwipeMode && !motion.reduced) {
                            translationX = progress.value * drawerWidth.toPx()
                        }
                    }
                    .glassSource(glassSource, enabled = recordBackdrop),
            ) {
                content()
            }

            if (composed && deps != null) {
                val settings by deps.settings.collectAsState()
                val unlock by deps.unlock.state.collectAsState()
                val statusTop = WindowInsets.statusBars.asPaddingValues().calculateTopPadding()
                val navBottom = WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding()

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
                        if (pushSwipeMode) {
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
                                            .semantics { contentDescription = PanelCopy.CLOSE },
                                        contentAlignment = Alignment.Center,
                                    ) {
                                        CivilightIcon(IconId.X, contentDescription = null, size = 18.dp, tint = colors.ink2)
                                    }
                                }

                                Spacer(Modifier.height(8.dp))
                                Box(Modifier.fillMaxWidth().padding(horizontal = 6.dp).height(1.dp).background(colors.line))
                                Spacer(Modifier.height(10.dp))

                                fun navigate(route: Route) {
                                    drawerState.close()
                                    if (topRoute == route) return
                                    when (route) {
                                        is Library -> {
                                            if (!deps.navigator.popTo(Library)) deps.navigator.resetTo(Library)
                                        }
                                        is ProjectHome -> {
                                            if (!deps.navigator.popTo { it == route }) deps.navigator.push(route)
                                        }
                                        else -> deps.navigator.push(route)
                                    }
                                }

                                if (activeProjectKey != null) {
                                    // Project Workspace Mode
                                    Column(
                                        Modifier
                                            .weight(1f)
                                            .verticalScroll(rememberScrollState()),
                                        verticalArrangement = Arrangement.spacedBy(4.dp),
                                    ) {
                                        DrawerNavItem(
                                            icon = IconId.Folder,
                                            label = "서재로 이동",
                                            active = false,
                                            onClick = { navigate(Library) },
                                        )
                                        DrawerNavItem(
                                            icon = IconId.Book,
                                            label = "작품 홈",
                                            active = topRoute is ProjectHome,
                                            onClick = { navigate(ProjectHome(activeProjectKey)) },
                                        )
                                        val configured = settings.miniRailProject
                                        val items = if (MiniRailProjectItem.SETTINGS in configured) {
                                            configured
                                        } else {
                                            configured + MiniRailProjectItem.SETTINGS
                                        }
                                        items.forEach { item ->
                                            when (item) {
                                                MiniRailProjectItem.SCRIPT -> DrawerNavItem(
                                                    icon = IconId.Edit,
                                                    label = "원고",
                                                    active = topRoute is StoryStructure || topRoute?.let { it::class.simpleName == "Script" } == true,
                                                    onClick = { navigate(StoryStructure(activeProjectKey)) },
                                                )
                                                MiniRailProjectItem.CAST -> DrawerNavItem(
                                                    icon = IconId.User,
                                                    label = "인물",
                                                    active = topRoute is CastList,
                                                    onClick = { navigate(CastList(activeProjectKey)) },
                                                )
                                                MiniRailProjectItem.WORLD -> DrawerNavItem(
                                                    icon = IconId.Book,
                                                    label = "세계",
                                                    active = topRoute is World,
                                                    onClick = { navigate(World(activeProjectKey)) },
                                                )
                                                MiniRailProjectItem.MAP -> DrawerNavItem(
                                                    icon = IconId.Map,
                                                    label = "지도",
                                                    active = topRoute is MapList,
                                                    onClick = { navigate(MapList(activeProjectKey)) },
                                                )
                                                MiniRailProjectItem.TIMELINE -> DrawerNavItem(
                                                    icon = IconId.Clock,
                                                    label = "연표",
                                                    active = topRoute is Timeline,
                                                    onClick = { navigate(Timeline(activeProjectKey)) },
                                                )
                                                MiniRailProjectItem.CHECKS -> DrawerNavItem(
                                                    icon = IconId.Check,
                                                    label = "점검",
                                                    active = topRoute is CheckCenter,
                                                    onClick = { navigate(CheckCenter(activeProjectKey)) },
                                                )
                                                MiniRailProjectItem.GALLERY -> DrawerNavItem(
                                                    icon = IconId.Image,
                                                    label = "갤러리",
                                                    active = topRoute is Gallery,
                                                    onClick = { navigate(Gallery.ofProject(activeProjectKey)) },
                                                )
                                                MiniRailProjectItem.SETTINGS -> {
                                                    Spacer(Modifier.height(6.dp))
                                                    Box(Modifier.fillMaxWidth().padding(horizontal = 6.dp).height(1.dp).background(colors.line))
                                                    Spacer(Modifier.height(6.dp))
                                                    DrawerNavItem(
                                                        icon = IconId.Sliders,
                                                        label = "프로젝트 설정",
                                                        active = topRoute is ProjectSettings,
                                                        onClick = { navigate(ProjectSettings(activeProjectKey)) },
                                                    )
                                                }
                                            }
                                        }
                                        DrawerNavItem(
                                            icon = IconId.Text,
                                            label = "빠른 메모",
                                            active = false,
                                            onClick = { navigate(Recording(surface = "commandBar", projectKey = activeProjectKey, startTyped = true)) },
                                        )
                                    }
                                } else {
                                    // Home (`서재`) Global Navigation Mode
                                    Column(
                                        Modifier
                                            .weight(1f)
                                            .verticalScroll(rememberScrollState()),
                                        verticalArrangement = Arrangement.spacedBy(4.dp),
                                    ) {
                                        DrawerNavItem(
                                            icon = IconId.Book,
                                            label = "서재",
                                            active = topRoute is Library,
                                            onClick = { navigate(Library) },
                                        )
                                        DrawerNavItem(
                                            icon = IconId.Plus,
                                            label = "새 프로젝트",
                                            active = topRoute is NewProject,
                                            onClick = { navigate(NewProject()) },
                                        )
                                        DrawerNavItem(
                                            icon = if (unlock.hiddenGroupOpen) IconId.Unlock else IconId.EyeOff,
                                            label = if (unlock.hiddenGroupOpen) "가린 항목 · 열림" else "가린 항목",
                                            active = topRoute is SettingsHiddenProjects,
                                            onClick = { navigate(SettingsHiddenProjects) },
                                        )

                                        Spacer(Modifier.height(6.dp))
                                        Box(Modifier.fillMaxWidth().padding(horizontal = 6.dp).height(1.dp).background(colors.line))
                                        Spacer(Modifier.height(6.dp))

                                        DrawerNavItem(
                                            icon = IconId.User,
                                            label = "인물 · 속성 템플릿",
                                            active = topRoute is TemplateList,
                                            onClick = { navigate(TemplateList()) },
                                        )
                                        DrawerNavItem(
                                            icon = IconId.Text,
                                            label = "빠른 메모",
                                            active = false,
                                            onClick = { navigate(Recording(surface = "inbox", startTyped = true)) },
                                        )
                                        DrawerNavItem(
                                            icon = IconId.Mic,
                                            label = "라이프 레코더",
                                            active = topRoute is RecorderInbox,
                                            onClick = { navigate(RecorderInbox()) },
                                        )

                                        Spacer(Modifier.height(6.dp))
                                        Box(Modifier.fillMaxWidth().padding(horizontal = 6.dp).height(1.dp).background(colors.line))
                                        Spacer(Modifier.height(6.dp))

                                        DrawerNavItem(
                                            icon = IconId.Download,
                                            label = "백업 · 복원",
                                            active = topRoute is SettingsBackup,
                                            onClick = { navigate(SettingsBackup) },
                                        )
                                        DrawerNavItem(
                                            icon = IconId.Trash,
                                            label = "휴지통",
                                            active = topRoute is Trash,
                                            onClick = { navigate(Trash()) },
                                        )
                                    }
                                }

                                // Pinned bottom footer: always-accessible Hidden Vault (in project mode), Relock, and App Settings.
                                Spacer(Modifier.height(8.dp))
                                Box(Modifier.fillMaxWidth().padding(horizontal = 6.dp).height(1.dp).background(colors.line))
                                Spacer(Modifier.height(8.dp))
                                if (activeProjectKey != null) {
                                    DrawerNavItem(
                                        icon = if (unlock.hiddenGroupOpen) IconId.Unlock else IconId.EyeOff,
                                        label = if (unlock.hiddenGroupOpen) "가린 항목 · 열림" else "가린 항목",
                                        active = topRoute is SettingsHiddenProjects,
                                        onClick = { navigate(SettingsHiddenProjects) },
                                    )
                                }
                                if (unlock.anythingOpen) {
                                    DrawerNavItem(
                                        icon = IconId.Lock,
                                        label = "다시 잠그기",
                                        active = false,
                                        onClick = {
                                            drawerState.close()
                                            deps.unlock.relockNow()
                                        },
                                    )
                                }
                                DrawerNavItem(
                                    icon = IconId.Settings,
                                    label = "설정",
                                    active = topRoute is Settings,
                                    onClick = { navigate(Settings) },
                                )
                            }
                        }
                    }
                }
            }
        }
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
