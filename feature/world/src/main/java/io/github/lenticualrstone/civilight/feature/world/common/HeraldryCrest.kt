package io.github.lenticualrstone.civilight.feature.world.common

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.clipPath
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import io.github.lenticualrstone.civilight.designsystem.theme.CivilightTheme
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.sin

/**
 * (0.8.0, Labs · World/Spatial) Deterministic procedural heraldic shield coat-of-arms generated from
 * each Nation or Faction's key and name (Armoria-inspired, 0 KB assets).
 */
@Composable
fun HeraldryCrest(
    seed: String,
    isNation: Boolean,
    modifier: Modifier = Modifier,
    size: Dp = 44.dp,
) {
    val isDark = CivilightTheme.colors.isDark
    val spec = remember(seed, isNation, isDark) { computeHeraldry(seed, isNation, isDark) }
    Canvas(modifier.size(size).clearAndSetSemantics { }) {
        val w = this.size.width
        val h = this.size.height
        val shield = Path().apply {
            moveTo(w * 0.14f, h * 0.08f)
            lineTo(w * 0.86f, h * 0.08f)
            lineTo(w * 0.86f, h * 0.48f)
            cubicTo(w * 0.86f, h * 0.74f, w * 0.65f, h * 0.88f, w * 0.50f, h * 0.95f)
            cubicTo(w * 0.35f, h * 0.88f, w * 0.14f, h * 0.74f, w * 0.14f, h * 0.48f)
            close()
        }
        clipPath(shield) {
            // Base tincture
            drawRect(spec.primary)
            // Field division
            when (spec.division) {
                0 -> drawRect(spec.secondary, topLeft = Offset(w * 0.5f, 0f)) // Per pale
                1 -> drawRect(spec.secondary, topLeft = Offset(0f, h * 0.48f)) // Per fess
                2 -> { // Chevron
                    val chev = Path().apply {
                        moveTo(0f, h * 0.72f)
                        lineTo(w * 0.5f, h * 0.36f)
                        lineTo(w, h * 0.72f)
                        lineTo(w, h * 0.90f)
                        lineTo(w * 0.5f, h * 0.54f)
                        lineTo(0f, h * 0.90f)
                        close()
                    }
                    drawPath(chev, spec.secondary)
                }
                3 -> { // Quarterly
                    drawRect(spec.secondary, topLeft = Offset(w * 0.5f, 0f), size = this.size.copy(width = w * 0.5f, height = h * 0.48f))
                    drawRect(spec.secondary, topLeft = Offset(0f, h * 0.48f), size = this.size.copy(width = w * 0.5f, height = h * 0.52f))
                }
                else -> { // Saltire / Cross
                    val stroke = w * 0.16f
                    drawLine(spec.secondary, Offset(0f, 0f), Offset(w, h), strokeWidth = stroke)
                    drawLine(spec.secondary, Offset(w, 0f), Offset(0f, h), strokeWidth = stroke)
                }
            }
            // Central charge
            val cx = w * 0.5f
            val cy = h * 0.46f
            val r = w * 0.18f
            when (spec.charge) {
                0 -> { // 8-point star
                    val star = Path().apply {
                        for (i in 0 until 16) {
                            val ang = (i * PI / 8.0 - PI / 2.0)
                            val rad = if (i % 2 == 0) r else r * 0.44f
                            val px = cx + (cos(ang) * rad).toFloat()
                            val py = cy + (sin(ang) * rad).toFloat()
                            if (i == 0) moveTo(px, py) else lineTo(px, py)
                        }
                        close()
                    }
                    drawPath(star, spec.metal)
                }
                1 -> { // Crown
                    val crown = Path().apply {
                        moveTo(cx - r, cy + r * 0.55f)
                        lineTo(cx - r * 1.1f, cy - r * 0.45f)
                        lineTo(cx - r * 0.45f, cy + r * 0.05f)
                        lineTo(cx, cy - r * 0.72f)
                        lineTo(cx + r * 0.45f, cy + r * 0.05f)
                        lineTo(cx + r * 1.1f, cy - r * 0.45f)
                        lineTo(cx + r, cy + r * 0.55f)
                        close()
                    }
                    drawPath(crown, spec.metal)
                }
                2 -> { // Lozenge / Diamond
                    val diamond = Path().apply {
                        moveTo(cx, cy - r * 1.15f)
                        lineTo(cx + r * 0.85f, cy)
                        lineTo(cx, cy + r * 1.15f)
                        lineTo(cx - r * 0.85f, cy)
                        close()
                    }
                    drawPath(diamond, spec.metal)
                }
                3 -> { // Sun / Orb
                    drawCircle(spec.metal, radius = r * 0.62f, center = Offset(cx, cy))
                    for (i in 0 until 8) {
                        val ang = i * PI / 4.0
                        drawLine(
                            spec.metal,
                            Offset(cx + (cos(ang) * r * 0.82f).toFloat(), cy + (sin(ang) * r * 0.82f).toFloat()),
                            Offset(cx + (cos(ang) * r * 1.22f).toFloat(), cy + (sin(ang) * r * 1.22f).toFloat()),
                            strokeWidth = w * 0.045f,
                            cap = StrokeCap.Round,
                        )
                    }
                }
                else -> { // Sword / Tower emblem
                    drawLine(spec.metal, Offset(cx, cy - r * 1.15f), Offset(cx, cy + r * 1.05f), strokeWidth = w * 0.075f, cap = StrokeCap.Round)
                    drawLine(spec.metal, Offset(cx - r * 0.65f, cy + r * 0.35f), Offset(cx + r * 0.65f, cy + r * 0.35f), strokeWidth = w * 0.075f, cap = StrokeCap.Round)
                }
            }
        }
        drawPath(
            shield,
            color = spec.metal.copy(alpha = 0.88f),
            style = Stroke(width = (w * 0.055f).coerceAtLeast(1.4f), join = StrokeJoin.Round),
        )
    }
}

private data class HeraldrySpec(
    val primary: Color,
    val secondary: Color,
    val metal: Color,
    val division: Int,
    val charge: Int,
)

private fun computeHeraldry(seed: String, isNation: Boolean, isDark: Boolean): HeraldrySpec {
    val h = abs(seed.hashCode())
    val primaries = listOf(
        Color(0xFF7B2430), // Gules (Crimson)
        Color(0xFF213C66), // Azure (Royal Blue)
        Color(0xFF214D3A), // Vert (Forest)
        Color(0xFF3E2A5C), // Purpure (Imperial Violet)
        Color(0xFF2C313A), // Sable (Obsidian)
        Color(0xFF6B4226), // Tenné (Bronze)
    )
    val secondaries = listOf(
        Color(0xFF1A2230),
        Color(0xFF4A1922),
        Color(0xFF17362A),
        Color(0xFF3A3022),
        Color(0xFF273447),
    )
    val metals = if (isDark) {
        listOf(Color(0xFFE6C574), Color(0xFFDDE3EC))
    } else {
        listOf(Color(0xFFD8AF4E), Color(0xFFF3F5F8))
    }
    val p = primaries[h % primaries.size]
    val s = secondaries[(h / 7) % secondaries.size]
    val m = metals[if (isNation) 0 else (h / 13) % metals.size]
    val div = (h / 19) % 5
    val charge = if (isNation && (h % 3 == 0)) 1 else (h / 31) % 5
    return HeraldrySpec(p, s, m, div, charge)
}
