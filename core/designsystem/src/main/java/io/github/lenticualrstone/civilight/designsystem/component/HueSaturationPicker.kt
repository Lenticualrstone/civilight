package io.github.lenticualrstone.civilight.designsystem.component

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import io.github.lenticualrstone.civilight.designsystem.theme.CivilightTheme

/** Pure hex ↔ HSV helpers of the app's colour picker ([HueSaturationPicker]). Hexes are `#RRGGBB`. */
object HsvHex {
    /** `0xRRGGBB` of a `#RRGGBB` hex; black for an unreadable one. */
    fun rgb(hex: String): Int = hex.trim().removePrefix("#").takeIf { it.length == 6 }?.toIntOrNull(16) ?: 0

    /** The opaque colour of a `#RRGGBB` hex (black when it cannot be read). */
    fun color(hex: String): Color = Color(0xFF000000 or rgb(hex).toLong())

    /** `[hue 0‥360, saturation 0‥1, value 0‥1]` of a hex (black for an unreadable one). */
    fun hsv(hex: String): FloatArray {
        val v = rgb(hex)
        val r = ((v shr 16) and 0xFF) / 255f
        val g = ((v shr 8) and 0xFF) / 255f
        val b = (v and 0xFF) / 255f
        val max = maxOf(r, g, b)
        val min = minOf(r, g, b)
        val d = max - min
        val h = when {
            d == 0f -> 0f
            max == r -> 60f * (((g - b) / d) % 6f)
            max == g -> 60f * (((b - r) / d) + 2f)
            else -> 60f * (((r - g) / d) + 4f)
        }.let { if (it < 0f) it + 360f else it }
        val s = if (max == 0f) 0f else d / max
        return floatArrayOf(h, s, max)
    }

    /** `#RRGGBB` of a hue (0‥360), saturation and value (0‥1). */
    fun hex(h: Float, s: Float, v: Float): String {
        val hh = ((h % 360f) + 360f) % 360f
        val c = v.coerceIn(0f, 1f) * s.coerceIn(0f, 1f)
        val x = c * (1f - kotlin.math.abs((hh / 60f) % 2f - 1f))
        val m = v.coerceIn(0f, 1f) - c
        val (r, g, b) = when ((hh / 60f).toInt()) {
            0 -> Triple(c, x, 0f)
            1 -> Triple(x, c, 0f)
            2 -> Triple(0f, c, x)
            3 -> Triple(0f, x, c)
            4 -> Triple(x, 0f, c)
            else -> Triple(c, 0f, x)
        }
        fun byte(f: Float) = ((f + m) * 255f).let { kotlin.math.round(it) }.toInt().coerceIn(0, 255)
        return "#%02X%02X%02X".format(byte(r), byte(g), byte(b))
    }

    /** The picker point (x = hue, y = saturation from the top) to a hex, keeping [value]. */
    fun fromPoint(x: Float, y: Float, width: Float, height: Float, value: Float): String {
        val h = (x / width.coerceAtLeast(1f)).coerceIn(0f, 1f) * 360f
        val s = 1f - (y / height.coerceAtLeast(1f)).coerceIn(0f, 1f)
        return hex(h.coerceAtMost(359.9f), s, value)
    }
}

/**
 * The hue / saturation picker: hue left to right, saturation full at the top and none at the bottom; the
 * brightness of [hex] is kept. Tap or drag picks; a ring marks the current color.
 */
@Composable
fun HueSaturationPicker(
    hex: String,
    modifier: Modifier = Modifier,
    contentDescription: String? = null,
    height: Dp = 160.dp,
    onPick: (String) -> Unit,
) {
    val colors = CivilightTheme.colors
    val hsv = HsvHex.hsv(hex)
    val value = hsv[2]
    val hues = Brush.horizontalGradient((0..6).map { HsvHex.color(HsvHex.hex((it * 60f).coerceAtMost(359.9f), 1f, value)) })
    val shape = RoundedCornerShape(4.dp)
    // The gesture blocks restart only when the brightness changes, so they must call the latest [onPick].
    val pick by rememberUpdatedState(onPick)
    Canvas(
        modifier
            .fillMaxWidth()
            .height(height)
            .clip(shape)
            .semantics { if (contentDescription != null) this.contentDescription = contentDescription }
            .pointerInput(value) {
                detectTapGestures { p -> pick(HsvHex.fromPoint(p.x, p.y, size.width.toFloat(), size.height.toFloat(), value)) }
            }
            .pointerInput(value) {
                detectDragGestures { change, _ ->
                    val p = change.position
                    pick(HsvHex.fromPoint(p.x, p.y, size.width.toFloat(), size.height.toFloat(), value))
                }
            },
    ) {
        drawRect(hues)
        val grey = Color(value, value, value)
        drawRect(Brush.verticalGradient(listOf(grey.copy(alpha = 0f), grey)))
        val center = Offset(hsv[0] / 360f * size.width, (1f - hsv[1]) * size.height)
        drawCircle(Color.White, radius = 9.dp.toPx(), center = center, style = Stroke(width = 2.5.dp.toPx()))
        drawCircle(colors.ink.copy(alpha = 0.5f), radius = 11.dp.toPx(), center = center, style = Stroke(width = 1.dp.toPx()))
    }
}
