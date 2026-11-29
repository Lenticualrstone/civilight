package io.github.lenticualrstone.civilight.ui.window

import androidx.compose.animation.core.Animatable
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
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
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.graphicsLayer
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
import io.github.lenticualrstone.civilight.navigation.CastList
import io.github.lenticualrstone.civilight.navigation.CheckCenter
import io.github.lenticualrstone.civilight.navigation.Gallery
import io.github.lenticualrstone.civilight.navigation.MapList
import io.github.lenticualrstone.civilight.navigation.ProjectHome
import io.github.lenticualrstone.civilight.navigation.ProjectRoute
import io.github.lenticualrstone.civilight.navigation.ProjectSettings
import io.github.lenticualrstone.civilight.navigation.Route
import io.github.lenticualrstone.civilight.navigation.Settings
import io.github.lenticualrstone.civilight.navigation.StoryStructure
import io.github.lenticualrstone.civilight.navigation.Timeline
import io.github.lenticualrstone.civilight.navigation.World
import io.github.lenticualrstone.civilight.ui.feature.LocalFeatureDeps

/** Controller for the expanded Mini Icon Rail workspace drawer (primarily for Cover & standalone project screens). */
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
 * (0.8.2) Root host providing the expanded Mini Icon Rail side drawer over active project routes:
 * - Uses the unified real-time frosted blur (`GlassBackground(GlassSurface.PANEL)` + `GlassSource`).
 * - Clearly separates project workspace tools (`원고 · 인물 · 세계 · 지도 · 연표 · 점검 · 갤러리 · 프로젝트 설정`)
 *   from bottom-pinned global `앱 설정`, eliminating App Settings clutter from individual screen headers.
 */
@Composable
fun ProjectWorkspaceDrawerHost(
    modifier: Modifier = Modifier,
    content: @Composable () -> Unit,
) {
    val drawerState = remember { WorkspaceDrawerState() }
    val deps = LocalFeatureDeps.current
    val motion = LocalMotion.current
    val fluidSprings = LocalLabsConfig.current.fluidSprings
    val glassMode = LocalGlassMode.current
    val haptics = rememberHaptics()
    val colors = CivilightTheme.colors

    val topRoute = deps?.navigator?.backStack?.lastOrNull() as? Route
    val activeProjectKey = deps?.navigator?.backStack
        ?.filterIsInstance<ProjectRoute>()
        ?.lastOrNull()?.projectKey

    // Close automatically whenever leaving project routes or navigating to a different screen.
    LaunchedEffect(topRoute) {
        if (drawerState.isOpen && (topRoute !is ProjectRoute || activeProjectKey == null)) {
            drawerState.close()
        }
    }

    val progress = remember { Animatable(0f) }
    var composed by remember { mutableStateOf(false) }
    LaunchedEffect(drawerState.isOpen) {
        if (drawerState.isOpen) {
            composed = true
            haptics.perform(HapticToken.TICK)
            val spec = if (fluidSprings && !motion.reduced) motion.panelSpring() else motion.spec<Float>(CivilightMotion.panelSlide)
            progress.animateTo(1f, spec)
        } else {
            progress.animateTo(0f, motion.spec(CivilightMotion.exit))
            composed = false
        }
    }

    LocalBackHandler.current(drawerState.isOpen) { drawerState.close() }

    val glassSource = rememberGlassSource()
    val recordBackdrop = composed && (glassMode == GlassMode.BLUR || glassMode == GlassMode.BLUR_COSTLY)

    CompositionLocalProvider(LocalWorkspaceDrawer provides drawerState) {
        Box(modifier.fillMaxSize()) {
            Box(Modifier.fillMaxSize().glassSource(glassSource, enabled = recordBackdrop)) {
                content()
            }

            if (composed && deps != null && activeProjectKey != null) {
                val settings by deps.settings.collectAsState()
                val unlock by deps.unlock.state.collectAsState()
                val statusTop = WindowInsets.statusBars.asPaddingValues().calculateTopPadding()
                val navBottom = WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding()
                val drawerWidth = 264.dp

                // Shade scrim
                Box(
                    Modifier
                        .fillMaxSize()
                        .graphicsLayer { alpha = progress.value }
                        .background(colors.shade)
                        .clearAndSetSemantics { }
                        .clickable(
                            interactionSource = remember { MutableInteractionSource() },
                            indication = null,
                            onClick = drawerState::close,
                        ),
                )

                // Expanded frosted Mini Icon Rail drawer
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
                        GlassBackground(GlassSurface.PANEL, Modifier.matchParentSize())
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
                                        "워크스페이스",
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
                                    if (route is ProjectHome) {
                                        if (!deps.navigator.popTo { it == route }) deps.navigator.push(route)
                                    } else {
                                        deps.navigator.push(route)
                                    }
                                }

                                // Scrollable workspace navigation list (expanded mini rail)
                                Column(
                                    Modifier
                                        .weight(1f)
                                        .verticalScroll(rememberScrollState()),
                                    verticalArrangement = Arrangement.spacedBy(4.dp),
                                ) {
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
                                }

                                // Pinned bottom footer: quick privacy actions (only while unlocked) + Global App Settings.
                                Spacer(Modifier.height(8.dp))
                                Box(Modifier.fillMaxWidth().padding(horizontal = 6.dp).height(1.dp).background(colors.line))
                                Spacer(Modifier.height(8.dp))
                                if (unlock.hiddenGroupOpen) {
                                    DrawerNavItem(
                                        icon = IconId.EyeOff,
                                        label = "숨긴 항목 보기",
                                        active = false,
                                        onClick = { navigate(io.github.lenticualrstone.civilight.navigation.SettingsHiddenProjects) },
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
                                    label = "앱 설정",
                                    active = false,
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
