package io.github.lenticualrstone.civilight.designsystem.component

import androidx.compose.animation.core.Animatable
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import io.github.lenticualrstone.civilight.designsystem.foundation.pressable
import io.github.lenticualrstone.civilight.designsystem.foundation.topHairline
import io.github.lenticualrstone.civilight.designsystem.icon.CivilightIcon
import io.github.lenticualrstone.civilight.designsystem.icon.IconId
import io.github.lenticualrstone.civilight.designsystem.theme.CivilightMotion
import io.github.lenticualrstone.civilight.designsystem.theme.CivilightTheme
import io.github.lenticualrstone.civilight.designsystem.theme.HapticToken
import io.github.lenticualrstone.civilight.designsystem.theme.LocalLabsConfig
import io.github.lenticualrstone.civilight.designsystem.theme.LocalMotion
import io.github.lenticualrstone.civilight.designsystem.theme.rememberHaptics
import kotlinx.coroutines.launch

/**
 * The `⋯` menu's `지우기` row (0.5 interface review; look of `RSHeadMenu`'s `씬 지우기`): always the last row,
 * under its own divider (a 12 dp gap closed by a `line`), trash icon and label in `warn`, min 52, label
 * 15 / 21 medium, optional `small` sub-line. A null [onClick] (read-only) dims the row to 38 %.
 * When Labs `holdToConfirmDelete` is ON, requires a press-and-hold with a circular radial confirmation ring.
 */
@Composable
fun MenuDeleteRow(
    label: String,
    onClick: (() -> Unit)?,
    modifier: Modifier = Modifier,
    subtitle: String? = null,
    enabled: Boolean = onClick != null,
) {
    val colors = CivilightTheme.colors
    val type = CivilightTheme.type
    val holdMode = LocalLabsConfig.current.holdToConfirmDelete && onClick != null && enabled
    val motion = LocalMotion.current
    val haptics = rememberHaptics()
    val holdProgress = remember { Animatable(0f) }
    val scope = rememberCoroutineScope()

    val interactionMod = when {
        holdMode && onClick != null -> Modifier
            .semantics {
                role = Role.Button
                contentDescription = "$label · 길게 눌러 실행"
            }
            .pointerInput(onClick) {
                detectTapGestures(
                    onPress = {
                        val job = scope.launch {
                            holdProgress.snapTo(0f)
                            holdProgress.animateTo(1f, motion.spec(CivilightMotion.mapGenerate))
                            haptics.perform(HapticToken.CONFIRM)
                            onClick()
                            holdProgress.snapTo(0f)
                        }
                        tryAwaitRelease()
                        if (job.isActive) {
                            job.cancel()
                            scope.launch { holdProgress.animateTo(0f, motion.spec(CivilightMotion.exit)) }
                        }
                    },
                )
            }
        onClick != null -> Modifier.pressable(onClick = onClick, enabled = enabled, scaleOnPress = false)
        else -> Modifier
    }

    Spacer(Modifier.fillMaxWidth().height(MENU_DELETE_GAP).topHairline(colors.line))
    Row(
        modifier = modifier
            .fillMaxWidth()
            .topHairline(colors.line)
            .then(interactionMod)
            .alpha(if (enabled) 1f else MENU_DISABLED_ALPHA)
            .heightIn(min = 52.dp)
            .padding(vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Box(Modifier.size(28.dp), contentAlignment = Alignment.Center) {
            if (holdMode) {
                Canvas(Modifier.size(28.dp)) {
                    val stroke = Stroke(width = 2.dp.toPx(), cap = StrokeCap.Round)
                    drawArc(
                        color = colors.warn.copy(alpha = 0.22f),
                        startAngle = -90f,
                        sweepAngle = 360f,
                        useCenter = false,
                        style = stroke,
                    )
                    if (holdProgress.value > 0f) {
                        drawArc(
                            color = colors.warn,
                            startAngle = -90f,
                            sweepAngle = 360f * holdProgress.value,
                            useCenter = false,
                            style = stroke,
                        )
                    }
                }
            }
            CivilightIcon(IconId.Trash, contentDescription = null, size = if (holdMode) 16.dp else 20.dp, tint = colors.warn)
        }
        Column(horizontalAlignment = Alignment.Start, verticalArrangement = Arrangement.Center) {
            CivilightText(
                label,
                type.itemTitleCompact.merge(TextStyle(fontWeight = FontWeight.Medium)),
                color = colors.warn,
                maxLines = 1,
            )
            val resolvedSub = subtitle ?: if (holdMode) "길게 눌러 실행" else null
            resolvedSub?.let { CivilightText(it, type.small, color = colors.ink3, maxLines = 1) }
        }
    }
}

/**
 * A count row of the shared `지우기 · 영향` sheet (`RCDeleteImpact`): `line` top, min 44, label in `command`
 * with an optional `small` sub-line, the count right-aligned in `number` 15 sp. Cast and world sheets share it.
 */
@Composable
fun ImpactCountRow(label: String, count: String, modifier: Modifier = Modifier, sub: String? = null) {
    val colors = CivilightTheme.colors
    val type = CivilightTheme.type
    val countNum = count.toIntOrNull()
    val numStyle = type.number.merge(TextStyle(fontSize = 15.sp))
    Row(
        modifier.fillMaxWidth().topHairline(colors.line).heightIn(min = 44.dp).padding(vertical = 9.dp),
        horizontalArrangement = Arrangement.spacedBy(10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f)) {
            CivilightText(label, type.command, color = colors.ink)
            sub?.let { CivilightText(it, type.small, color = colors.ink3) }
        }
        if (countNum != null) {
            RollingCounterText(count = countNum, style = numStyle, color = colors.ink)
        } else {
            CivilightText(count, numStyle, color = colors.ink)
        }
    }
}

private const val MENU_DISABLED_ALPHA = 0.38f
private val MENU_DELETE_GAP = 12.dp
