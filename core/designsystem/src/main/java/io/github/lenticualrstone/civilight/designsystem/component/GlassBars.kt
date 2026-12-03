package io.github.lenticualrstone.civilight.designsystem.component

import androidx.compose.runtime.getValue
import androidx.compose.animation.core.animateDpAsState
import io.github.lenticualrstone.civilight.designsystem.theme.rememberLastNonNull
import io.github.lenticualrstone.civilight.designsystem.theme.FoldReveal
import io.github.lenticualrstone.civilight.designsystem.theme.CivilightMotion
import io.github.lenticualrstone.civilight.designsystem.theme.LocalMotion
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import io.github.lenticualrstone.civilight.designsystem.foundation.pressable
import io.github.lenticualrstone.civilight.designsystem.icon.CivilightIcon
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.exclude
import androidx.compose.foundation.layout.ime
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.widthIn
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.remember
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.layout.onPlaced
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.layout.SubcomposeLayout
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import io.github.lenticualrstone.civilight.designsystem.glass.GlassBackground
import io.github.lenticualrstone.civilight.designsystem.glass.GlassSurface
import io.github.lenticualrstone.civilight.designsystem.glass.LocalGlassSource
import io.github.lenticualrstone.civilight.designsystem.glass.OnGlass
import io.github.lenticualrstone.civilight.designsystem.glass.glassSource
import io.github.lenticualrstone.civilight.designsystem.glass.rememberGlassSource
import io.github.lenticualrstone.civilight.designsystem.icon.IconId
import io.github.lenticualrstone.civilight.designsystem.theme.CivilightTheme
import io.github.lenticualrstone.civilight.designsystem.theme.LayoutMetrics

/**
 * Extra start padding reserved in [TopGlassBar] for a pinned outer chrome control (e.g. the unified
 * top-left panel toggle button when a collapsible list pane is open).
 */
val LocalTopBarStartInset = staticCompositionLocalOf { 0.dp }

/**
 * DS-21 top glass bar: full width from the window top (behind the status bar) to [barHeight] below the
 * status-bar inset; glass with the 72 % edge mask. Contents 16 dp (cover) / 18 dp ([wide]) below the inset:
 * optional back button (`Back`, 44, shifted −12 dp onto the 20 dp gutter), a column with the small line
 * (`number` 11 / 15 `ink3`) and the title (`headerTitle`, 21 / 28 when [wide]), then [actions]
 * (lens chip, `Layers`, ViewToggle, `⋯`). [back] carries the back button's accessibility label (owner copy).
 * In a narrow pane the actions move to a second row under the title ([TopBarFit]); the bar grows to fit.
 */
@Composable
fun TopGlassBar(
    title: String,
    modifier: Modifier = Modifier,
    smallLine: String? = null,
    back: IconAction? = null,
    wide: Boolean = false,
    barHeight: Dp = LayoutMetrics.topBarCover,
    actions: @Composable RowScope.() -> Unit = {},
) {
    val colors = CivilightTheme.colors
    val type = CivilightTheme.type
    val inset = WindowInsets.statusBars.asPaddingValues().calculateTopPadding()
    val start = if (wide) LayoutMetrics.topBarStartInner else LayoutMetrics.topBarStartCover
    val extraStart = LocalTopBarStartInset.current
    val top = if (wide) LayoutMetrics.topBarContentTopInner else LayoutMetrics.topBarContentTopCover
    val motion = LocalMotion.current
    // S18a: the back button folds in from the start edge and the row's start padding follows on `standard`.
    val baseStart = if (extraStart > 0.dp) extraStart else start
    val startPadding by animateDpAsState(if (back != null) (baseStart - 12.dp).coerceAtLeast(extraStart) else baseStart, motion.move(CivilightMotion.standard), label = "barStart")
    val lastBack = rememberLastNonNull(back)
    Box(modifier.fillMaxWidth().heightIn(min = barHeight + inset)) {
        GlassBackground(GlassSurface.TOP_BAR, Modifier.matchParentSize())
        OnGlass {
            TopBarRow(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(top = inset + top, start = startPadding, end = 12.dp),
                back = {
                    FoldReveal(back != null, horizontal = true, label = "barBack") {
                        if (lastBack != null) CivilightIconButton(lastBack.icon, lastBack.label, lastBack.onClick, tint = colors.ink)
                    }
                },
                title = {
                    Column(Modifier.padding(top = if (back != null) 2.dp else 0.dp)) {
                        if (smallLine != null) CivilightText(smallLine, type.numberHeader, color = colors.ink3, maxLines = 1)
                        CivilightText(title, if (wide) type.headerTitleInner else type.headerTitle, color = colors.ink, maxLines = 1)
                    }
                },
                actions = {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp), content = actions)
                },
            )
        }
    }
}

/**
 * Where the top bar's actions go (펼친 화면 비율, CNV-47): beside the title while the title keeps
 * `min(its own width, MIN_TITLE_DP)`; in a narrower bar (a 280 dp list pane at 1:2, where the actions left
 * the title 0 to 24 dp) they move to their own row under the title, end-aligned and [ROW_GAP_DP] below it.
 * A short title (`인물`) that already fits beside the actions at cover width keeps the one-row bar.
 */
object TopBarFit {
    /** The narrowest title the actions may leave beside them (a longer title may be ellipsised to it). */
    const val MIN_TITLE_DP: Float = 64f

    /** Gap between the title row and the wrapped actions row. */
    const val ROW_GAP_DP: Float = 8f

    /**
     * True when [actions] (wide) next to [leading] (the back button) would leave the title less than
     * `min(titleNatural, minTitle)` of [width].
     */
    fun wraps(width: Int, leading: Int, actions: Int, minTitle: Int, titleNatural: Int = Int.MAX_VALUE): Boolean =
        actions > 0 && width - leading - actions < minOf(minTitle, titleNatural)

    /** The title's width: everything after [leading], less [actions] unless they [wrap]. */
    fun titleWidth(width: Int, leading: Int, actions: Int, wrap: Boolean): Int =
        (width - leading - if (wrap) 0 else actions).coerceAtLeast(0)

    /**
     * Start of the actions: end-aligned; when they are wider than the bar (wrapped row) they start at 0 and
     * run into the bar's end padding instead of squeezing the last action.
     */
    fun actionsX(width: Int, actions: Int): Int = (width - actions).coerceAtLeast(0)
}

/** back · title (fills) · actions, with the actions on a second row when [TopBarFit.wraps]. */
@Composable
private fun TopBarRow(
    modifier: Modifier,
    back: @Composable () -> Unit,
    title: @Composable () -> Unit,
    actions: @Composable () -> Unit,
) {
    Layout(contents = listOf(back, title, actions), modifier = modifier) { (backM, titleM, actionsM), constraints ->
        val loose = constraints.copy(minWidth = 0, minHeight = 0)
        val backP = backM.map { it.measure(loose) }
        // Actions keep their natural width (never squeezed); the decision below gives them room.
        val actionsP = actionsM.map { it.measure(loose.copy(maxWidth = Constraints.Infinity)) }
        val leading = backP.maxOfOrNull { it.width } ?: 0
        val actionsW = actionsP.maxOfOrNull { it.width } ?: 0
        val minTitle = TopBarFit.MIN_TITLE_DP.dp.roundToPx()
        val titleNatural = titleM.maxOfOrNull { it.maxIntrinsicWidth(Constraints.Infinity) } ?: 0
        val width = if (constraints.hasBoundedWidth) constraints.maxWidth else leading + actionsW + minTitle
        val wrap = TopBarFit.wraps(width, leading, actionsW, minTitle, titleNatural)
        val titleW = TopBarFit.titleWidth(width, leading, actionsW, wrap)
        val titleP = titleM.map { it.measure(loose.copy(minWidth = titleW, maxWidth = titleW)) }
        val topH = maxOf(backP.maxOfOrNull { it.height } ?: 0, titleP.maxOfOrNull { it.height } ?: 0)
        val actionsH = actionsP.maxOfOrNull { it.height } ?: 0
        val actionsY = if (wrap) topH + TopBarFit.ROW_GAP_DP.dp.roundToPx() else 0
        val height = if (wrap) actionsY + actionsH else maxOf(topH, actionsH)
        layout(width, height.coerceIn(constraints.minHeight, constraints.maxHeight)) {
            backP.forEach { it.placeRelative(0, 0) }
            titleP.forEach { it.placeRelative(leading, 0) }
            actionsP.forEach { it.placeRelative(TopBarFit.actionsX(width, it.width), actionsY) }
        }
    }
}

/**
 * DS-21 bottom glass bar: full width at the window bottom (behind the navigation bar), at least
 * [barHeight] (82; 138 with [extraRow]; 120 on onboarding) above the navigation inset, glass with the 70 %
 * edge mask. Contents: a column 8 dp apart, 12 dp from the top and the sides, 18 dp above the navigation inset: the optional
 * row (speaker pill · `Layers` · spacer · `줄바꿈`), then [commandBar].
 *
 * The bar rides above the keyboard: it is lifted by the IME inset minus the navigation inset (its own
 * padding already covers the navigation bar), with the consumption-aware `windowInsetsPadding`, so a
 * caller that already lifts it the same way (the script) is not lifted twice. [aboveKeyboard] = false
 * keeps it at the window bottom (a screen that hides the bar while typing).
 *
 * [inner] (DS-65, inner screen): the bar spans the frame; the **command row** ([leading] + [commandBar]) is
 * centred, 24 dp from the sides, at most 720 dp wide, 20 dp above the navigation inset. [leading] (the scope
 * switch of `목록 + 상세`) sits 8 dp before the command field. [paneRows] is drawn full width above the command
 * row with no side padding, for rows confined to their pane's column (the frame places them itself).
 *
 * [trailing] (cover and inner): content drawn **beside** the command field on its right, never inside it,
 * [CommandTrailingGap] (10 dp) after the field, vertically centred on the field's row.
 * With [trailing] the command field shrinks to the width left over (the row's padding and inner 720 dp cap
 * still apply to the whole row: leading + field + trailing). Meant for [CommandAddButton], e.g.
 * `BottomGlassBar(trailing = { CommandAddButton(onClick = ::add) }) { CommandBar(...) }`; through
 * `CivilightScreen(commandTrailing = …)` it also reaches the frame bar of `목록 + 상세`.
 */
@Composable
fun BottomGlassBar(
    modifier: Modifier = Modifier,
    barHeight: Dp? = null,
    extraRow: (@Composable RowScope.() -> Unit)? = null,
    aboveKeyboard: Boolean = true,
    inner: Boolean = false,
    leading: (@Composable () -> Unit)? = null,
    paneRows: (@Composable () -> Unit)? = null,
    trailing: (@Composable () -> Unit)? = null,
    commandBar: @Composable () -> Unit,
) {
    val inset = WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding()
    val height = barHeight ?: if (extraRow != null || paneRows != null) LayoutMetrics.bottomBarWithRow else LayoutMetrics.bottomBar
    val side = if (inner) LayoutMetrics.commandBarSideInner else LayoutMetrics.commandBarSide
    val bottom = if (inner) LayoutMetrics.commandBarBottomInner else LayoutMetrics.commandBarBottom
    Box(
        modifier
            .then(if (aboveKeyboard) Modifier.windowInsetsPadding(KeyboardLift) else Modifier)
            .fillMaxWidth()
            .heightIn(min = height + inset),
        contentAlignment = Alignment.BottomCenter,
    ) {
        GlassBackground(GlassSurface.BOTTOM_BAR, Modifier.matchParentSize())
        OnGlass {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(bottom = bottom + inset, top = BAR_TOP),
                verticalArrangement = Arrangement.spacedBy(8.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                if (extraRow != null) {
                    Row(
                        Modifier.fillMaxWidth().padding(horizontal = side),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        content = extraRow,
                    )
                }
                if (paneRows != null) Box(Modifier.fillMaxWidth()) { paneRows() }
                val row = Modifier
                    .padding(horizontal = side)
                    .then(if (inner) Modifier.widthIn(max = LayoutMetrics.commandRowMaxInner) else Modifier)
                    .fillMaxWidth()
                if (leading == null && trailing == null) {
                    // A column, as before, so a caller that draws more than one child keeps them stacked 8 dp apart.
                    Column(row, verticalArrangement = Arrangement.spacedBy(8.dp)) { commandBar() }
                } else {
                    Row(row, verticalAlignment = Alignment.CenterVertically) {
                        if (leading != null) {
                            leading()
                            Spacer(Modifier.width(8.dp))
                        }
                        Box(Modifier.weight(1f)) { commandBar() }
                        if (trailing != null) {
                            Spacer(Modifier.width(CommandTrailingGap))
                            trailing()
                        }
                    }
                }
            }
        }
    }
}

/** Space above the bar's first row (2026-11-30 §1-5: the bar is as tall as its content, no empty band). */
private val BAR_TOP: Dp = 12.dp

/** Gap between the command field and the [BottomGlassBar] `trailing` content. */
val CommandTrailingGap: Dp = 10.dp

/** Size of [CommandAddButton]: the command field's height, so both sit on one line. */
val CommandAddButtonSize: Dp = 52.dp

/** Copy of [CommandAddButton]. */
object CommandAddCopy {
    /** Accessibility name of the round add button. */
    const val ADD: String = "추가"

    val all: List<String> = listOf(ADD)
}

/**
 * The round add button for the [BottomGlassBar] `trailing` slot: [CommandAddButtonSize] (52 dp) circle filled
 * with `pri`, a `Plus` icon in `onpri`, icon only. [contentDescription] defaults to `추가` and must stay non-blank.
 * It sits to the right of a shortened command field, never inside it:
 *
 * ```
 * CivilightScreen(
 *     title = …,
 *     commandBar = { CommandBar(…) },
 *     commandTrailing = { CommandAddButton(onClick = onAdd) },
 * ) { … }
 * ```
 */
@Composable
fun CommandAddButton(
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    contentDescription: String = CommandAddCopy.ADD,
    enabled: Boolean = true,
) {
    val colors = CivilightTheme.colors
    Box(
        modifier = modifier
            .alpha(if (enabled) 1f else DISABLED_ALPHA)
            .pressable(onClick = onClick, enabled = enabled, shape = CircleShape)
            .size(CommandAddButtonSize)
            .clip(CircleShape)
            .background(colors.pri)
            .semantics { this.contentDescription = contentDescription },
        contentAlignment = Alignment.Center,
    ) {
        CivilightIcon(IconId.Plus, contentDescription = null, size = 22.dp, tint = colors.onpri)
    }
}

/**
 * Screen frame with glass bars: [content] is drawn on `bg` and recorded as the glass source; the bars are
 * drawn over it (siblings, never descendants) and blur it. [content] receives the bar heights as padding
 * so it can scroll under both bars. [overlay] (toasts, popover hosts) receives the same padding; a toast
 * sits 6 dp above the bottom bar.
 */
@Composable
fun GlassScaffold(
    modifier: Modifier = Modifier,
    topBar: @Composable () -> Unit = {},
    bottomBar: @Composable () -> Unit = {},
    overlay: @Composable BoxScope.(PaddingValues) -> Unit = {},
    // 0.10.1: the content's own background; `bg` unless set. `Color.Transparent` lets a 3D layer drawn behind
    // the window (the Unity SurfaceView) show through the body.
    contentBackground: androidx.compose.ui.graphics.Color = androidx.compose.ui.graphics.Color.Unspecified,
    content: @Composable (PaddingValues) -> Unit,
) {
    val source = rememberGlassSource()
    val bg = if (contentBackground != androidx.compose.ui.graphics.Color.Unspecified) contentBackground else CivilightTheme.colors.bg
    val glassMode = io.github.lenticualrstone.civilight.designsystem.theme.LocalGlassMode.current
    val recordBackdrop = glassMode == io.github.lenticualrstone.civilight.designsystem.glass.GlassMode.BLUR ||
        glassMode == io.github.lenticualrstone.civilight.designsystem.glass.GlassMode.BLUR_COSTLY
    // U-02: fields in the content keep their caret line clear of the bars (and the keyboard) while typing.
    val caretFrame = remember { CaretFrame() }
    SubcomposeLayout(modifier.fillMaxSize().onPlaced { caretFrame.coords = it }) { constraints ->
        val loose = constraints.copy(minWidth = 0, minHeight = 0)
        val top = subcompose(Slot.Top) { CompositionLocalProvider(LocalGlassSource provides source) { topBar() } }.map { it.measure(loose) }
        val bottom = subcompose(Slot.Bottom) { CompositionLocalProvider(LocalGlassSource provides source) { bottomBar() } }.map { it.measure(loose) }
        val topH = top.maxOfOrNull { it.height } ?: 0
        val bottomH = bottom.maxOfOrNull { it.height } ?: 0
        val padding = PaddingValues(top = topH.toDp(), bottom = bottomH.toDp())
        caretFrame.topBar = topH
        caretFrame.bottomBar = bottomH
        val body = subcompose(Slot.Content) {
            CompositionLocalProvider(LocalCaretFrame provides caretFrame) {
                Box(Modifier.glassSource(source, enabled = recordBackdrop).background(bg)) { content(padding) }
            }
        }.map {
            // Fill the frame; in an unbounded parent (e.g. a scrolling preview) take the content's own height.
            it.measure(
                if (constraints.hasBoundedHeight) Constraints.fixed(constraints.maxWidth, constraints.maxHeight)
                else Constraints(minWidth = constraints.maxWidth, maxWidth = constraints.maxWidth),
            )
        }
        val height = if (constraints.hasBoundedHeight) constraints.maxHeight else maxOf(body.maxOfOrNull { it.height } ?: 0, topH + bottomH)
        val over = subcompose(Slot.Overlay) {
            CompositionLocalProvider(LocalGlassSource provides source) {
                Box(Modifier.fillMaxSize()) { overlay(padding) }
            }
        }.map { it.measure(Constraints.fixed(constraints.maxWidth, height)) }
        layout(constraints.maxWidth, height) {
            body.forEach { it.place(0, 0) }
            top.forEach { it.place(0, 0) }
            bottom.forEach { it.place(0, height - it.height) }
            over.forEach { it.place(0, 0) }
        }
    }
}

private enum class Slot { Top, Bottom, Content, Overlay }

/**
 * The keyboard height above the navigation bar: what a bar or sheet that already pads for the
 * navigation bar must add to sit on the keyboard. Apply it with `Modifier.windowInsetsPadding`, which
 * consumes it, so nested users (a bar inside a lifted box) add nothing.
 */
val KeyboardLift: WindowInsets
    @Composable get() = WindowInsets.ime.exclude(WindowInsets.navigationBars)
