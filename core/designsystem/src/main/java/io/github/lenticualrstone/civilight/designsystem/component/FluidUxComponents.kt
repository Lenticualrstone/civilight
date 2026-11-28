package io.github.lenticualrstone.civilight.designsystem.component

import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.ContentTransform
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.BlendMode
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import io.github.lenticualrstone.civilight.designsystem.theme.CivilightMotion
import io.github.lenticualrstone.civilight.designsystem.theme.CivilightTheme
import io.github.lenticualrstone.civilight.designsystem.theme.HapticToken
import io.github.lenticualrstone.civilight.designsystem.theme.LocalLabsConfig
import io.github.lenticualrstone.civilight.designsystem.theme.LocalMotion
import io.github.lenticualrstone.civilight.designsystem.theme.rememberHaptics
import kotlinx.coroutines.launch

/**
 * (0.8.0, Labs · Motion/UX) Soft vertical edge alpha feathering for scrollable manuscripts and lists.
 * Uses `CompositingStrategy.Offscreen` + `BlendMode.DstIn` so content gracefully melts beneath glass headers
 * and bottom docks without hard clipping lines. No-op when `enabled` is false.
 */
fun Modifier.verticalScrollFeather(
    enabled: Boolean,
    topFade: Dp = 18.dp,
    bottomFade: Dp = 20.dp,
): Modifier = if (!enabled) {
    this
} else {
    this
        .graphicsLayer { compositingStrategy = CompositingStrategy.Offscreen }
        .drawWithContent {
            drawContent()
            val topPx = topFade.toPx().coerceAtMost(size.height * 0.25f)
            val botPx = bottomFade.toPx().coerceAtMost(size.height * 0.25f)
            if (topPx > 0f) {
                drawRect(
                    brush = Brush.verticalGradient(
                        0f to Color.Transparent,
                        1f to Color.Black,
                        startY = 0f,
                        endY = topPx,
                    ),
                    topLeft = Offset.Zero,
                    size = Size(size.width, topPx),
                    blendMode = BlendMode.DstIn,
                )
            }
            if (botPx > 0f) {
                drawRect(
                    brush = Brush.verticalGradient(
                        0f to Color.Black,
                        1f to Color.Transparent,
                        startY = size.height - botPx,
                        endY = size.height,
                    ),
                    topLeft = Offset(0f, size.height - botPx),
                    size = Size(size.width, botPx),
                    blendMode = BlendMode.DstIn,
                )
            }
        }
}

/**
 * (0.8.0, Labs · Motion/UX) Slot-machine rolling tabular numeric counter (`fontFeatureSettings = "tnum"`).
 * Only digits that actually change roll vertically, eliminating horizontal jitter while numbers increment
 * during writing, counting scenes, or browsing world items.
 */
@Composable
fun RollingCounterText(
    count: Int,
    style: TextStyle,
    modifier: Modifier = Modifier,
    prefix: String = "",
    suffix: String = "",
    color: Color = CivilightTheme.colors.ink2,
) {
    val labs = LocalLabsConfig.current
    val motion = LocalMotion.current
    val tabularStyle = remember(style) { style.copy(fontFeatureSettings = "tnum") }
    if (!labs.rollingCounters || motion.reduced) {
        CivilightText("$prefix$count$suffix", tabularStyle, modifier = modifier, color = color, maxLines = 1)
        return
    }
    val digits = count.toString()
    Row(modifier = modifier, verticalAlignment = Alignment.CenterVertically) {
        if (prefix.isNotEmpty()) {
            CivilightText(prefix, tabularStyle, color = color, maxLines = 1)
        }
        digits.forEachIndexed { index, ch ->
            // Key from the right (units, tens, hundreds) so adding a new digit smoothly appears on the left.
            val place = digits.length - 1 - index
            AnimatedContent(
                targetState = ch,
                contentKey = { "$place:$it" },
                transitionSpec = {
                    val up = targetState >= initialState
                    val enterSpec = motion.move<androidx.compose.ui.unit.IntOffset>(CivilightMotion.standard)
                    val fadeSpec = motion.spec<Float>(CivilightMotion.standard)
                    val exitFade = motion.spec<Float>(CivilightMotion.exit)
                    ContentTransform(
                        targetContentEnter = slideInVertically(enterSpec) { h -> if (up) h / 2 else -h / 2 } + fadeIn(fadeSpec),
                        initialContentExit = slideOutVertically(enterSpec) { h -> if (up) -h / 2 else h / 2 } + fadeOut(exitFade),
                        sizeTransform = null,
                    )
                },
                label = "rollingDigit",
            ) { digitChar ->
                CivilightText(digitChar.toString(), tabularStyle, color = color, maxLines = 1)
            }
        }
        if (suffix.isNotEmpty()) {
            CivilightText(suffix, tabularStyle, color = color, maxLines = 1)
        }
    }
}

/**
 * (0.8.0, Labs · Motion/UX) Press-and-hold destructive confirmation control with a smooth radial progress ring.
 * When `LocalLabsConfig.current.holdToConfirmDelete` is OFF, behaves as a normal immediate click action.
 */
@Composable
fun HoldConfirmAction(
    label: String,
    onConfirmed: () -> Unit,
    modifier: Modifier = Modifier,
    color: Color = CivilightTheme.colors.warn,
) {
    val labs = LocalLabsConfig.current
    val motion = LocalMotion.current
    val haptics = rememberHaptics()
    if (!labs.holdToConfirmDelete) {
        TextAction(label, onConfirmed, modifier = modifier, color = color)
        return
    }
    val progress = remember { Animatable(0f) }
    val scope = rememberCoroutineScope()
    val shape = RoundedCornerShape(12.dp)
    Row(
        modifier
            .clip(shape)
            .semantics {
                role = Role.Button
                contentDescription = "$label · 길게 눌러 실행"
            }
            .pointerInput(onConfirmed) {
                detectTapGestures(
                    onPress = {
                        val job = scope.launch {
                            progress.snapTo(0f)
                            progress.animateTo(1f, motion.spec(CivilightMotion.mapGenerate))
                            haptics.perform(HapticToken.CONFIRM)
                            onConfirmed()
                            progress.snapTo(0f)
                        }
                        tryAwaitRelease()
                        if (job.isActive) {
                            job.cancel()
                            scope.launch { progress.animateTo(0f, motion.spec(CivilightMotion.exit)) }
                        }
                    },
                )
            }
            .padding(horizontal = 10.dp, vertical = 8.dp),
        horizontalArrangement = Arrangement.spacedBy(6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.size(16.dp), contentAlignment = Alignment.Center) {
            Canvas(Modifier.size(16.dp)) {
                val stroke = Stroke(width = 2.dp.toPx(), cap = StrokeCap.Round)
                drawArc(
                    color = color.copy(alpha = 0.22f),
                    startAngle = -90f,
                    sweepAngle = 360f,
                    useCenter = false,
                    style = stroke,
                )
                if (progress.value > 0f) {
                    drawArc(
                        color = color,
                        startAngle = -90f,
                        sweepAngle = 360f * progress.value,
                        useCenter = false,
                        style = stroke,
                    )
                }
            }
        }
        CivilightText(label, CivilightTheme.type.button, color = color, maxLines = 1)
    }
}
