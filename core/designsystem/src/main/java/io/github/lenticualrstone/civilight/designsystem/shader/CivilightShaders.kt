package io.github.lenticualrstone.civilight.designsystem.shader

import android.graphics.RuntimeShader
import android.os.Build
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ShaderBrush
import androidx.compose.ui.semantics.clearAndSetSemantics
import io.github.lenticualrstone.civilight.designsystem.theme.CivilightTheme
import kotlin.math.sin

/**
 * (0.8.0, Labs · Aesthetics) Procedural Korean hanji / fine literary paper fiber grain & soft radial vignette.
 * Uses hardware-accelerated AGSL `RuntimeShader` on Android 13+ (API 33+) with zero bitmap memory bloat,
 * and falls back to a lightweight procedural Canvas warm-vignette + micro-fiber layer on older APIs.
 */
@Composable
fun PaperGrainOverlay(modifier: Modifier = Modifier) {
    val colors = CivilightTheme.colors
    val isDark = colors.isDark
    if (Build.VERSION.SDK_INT >= 33) {
        val shader = remember { RuntimeShader(PAPER_GRAIN_AGSL) }
        Canvas(modifier.fillMaxSize().clearAndSetSemantics { }) {
            if (size.width <= 0f || size.height <= 0f) return@Canvas
            shader.setFloatUniform("u_resolution", size.width, size.height)
            shader.setFloatUniform("u_dark", if (isDark) 1f else 0f)
            drawRect(brush = ShaderBrush(shader))
        }
    } else {
        Canvas(modifier.fillMaxSize().clearAndSetSemantics { }) {
            if (size.width <= 0f || size.height <= 0f) return@Canvas
            val edgeColor = if (isDark) Color(0x22000000) else Color(0x165A4A35)
            drawRect(
                brush = Brush.radialGradient(
                    colors = listOf(Color.Transparent, edgeColor),
                    center = Offset(size.width * 0.5f, size.height * 0.48f),
                    radius = maxOf(size.width, size.height) * 0.72f,
                ),
            )
            // Deterministic micro-grain specks (no random allocation per frame).
            val dotColor = if (isDark) Color(0x0AFFFFFF) else Color(0x0B3D3020)
            val cols = 28
            val rows = 44
            val dx = size.width / cols
            val dy = size.height / rows
            for (r in 0 until rows) {
                for (c in 0 until cols) {
                    val h = sin(c * 12.9898f + r * 78.233f) * 43758.5453f
                    val frac = h - h.toInt()
                    val x = c * dx + frac * dx
                    val y = r * dy + ((frac * 17f) % 1f) * dy
                    drawCircle(dotColor, radius = 0.9f + (frac * 0.7f), center = Offset(x, y))
                }
            }
        }
    }
}

/**
 * (0.8.0, Labs · Aesthetics) Subtle prismatic chromatic rim refraction overlay for glass bars and sheets
 * on Android 13+ (AGSL), falling back to a soft specular rim gradient on older APIs.
 */
@Composable
fun LiquidGlassSheen(modifier: Modifier = Modifier) {
    val isDark = CivilightTheme.colors.isDark
    if (Build.VERSION.SDK_INT >= 33) {
        val shader = remember { RuntimeShader(LIQUID_GLASS_RIM_AGSL) }
        Canvas(modifier.fillMaxSize().clearAndSetSemantics { }) {
            if (size.width <= 0f || size.height <= 0f) return@Canvas
            shader.setFloatUniform("u_resolution", size.width, size.height)
            shader.setFloatUniform("u_dark", if (isDark) 1f else 0f)
            drawRect(brush = ShaderBrush(shader))
        }
    } else {
        Canvas(modifier.fillMaxSize().clearAndSetSemantics { }) {
            if (size.width <= 0f || size.height <= 0f) return@Canvas
            val topTint = if (isDark) Color(0x18D4E6FF) else Color(0x28FFFFFF)
            val botTint = if (isDark) Color(0x10B5C7FF) else Color(0x149EB8FF)
            drawRect(
                brush = Brush.linearGradient(
                    colors = listOf(topTint, Color.Transparent, botTint),
                    start = Offset.Zero,
                    end = Offset(size.width, size.height),
                ),
            )
        }
    }
}

private const val PAPER_GRAIN_AGSL = """
    uniform float2 u_resolution;
    uniform float u_dark;

    float hash21(float2 p) {
        p = fract(p * float2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
    }

    half4 main(float2 fragCoord) {
        float2 uv = fragCoord / max(u_resolution, float2(1.0));
        // Fine tactile paper grain + subtle horizontal fiber streaks.
        float grain = hash21(floor(fragCoord * 0.75));
        float fiber = hash21(float2(floor(fragCoord.x * 0.12), floor(fragCoord.y * 0.95)));
        float n = (grain * 0.65 + fiber * 0.35) - 0.5;

        // Soft reading vignette around outer margins.
        float2 d = uv - float2(0.5, 0.48);
        float vig = smoothstep(0.28, 0.92, length(d) * 1.15);

        if (u_dark > 0.5) {
            float gAlpha = clamp(abs(n) * 0.055, 0.0, 0.045);
            float3 col = n > 0.0 ? float3(0.95, 0.93, 0.88) : float3(0.02, 0.02, 0.03);
            float vAlpha = vig * 0.14;
            return half4(half3(col * gAlpha), half(gAlpha + vAlpha));
        } else {
            float gAlpha = clamp(abs(n) * 0.065, 0.0, 0.055);
            float3 warm = n > 0.0 ? float3(1.0, 0.99, 0.96) : float3(0.36, 0.29, 0.21);
            float vAlpha = vig * 0.085;
            return half4(half3(warm * (gAlpha + vAlpha)), half(gAlpha + vAlpha));
        }
    }
"""

private const val LIQUID_GLASS_RIM_AGSL = """
    uniform float2 u_resolution;
    uniform float u_dark;

    half4 main(float2 fragCoord) {
        float2 uv = fragCoord / max(u_resolution, float2(1.0));
        float edgeTop = exp(-fragCoord.y / 6.0);
        float edgeBot = exp(-(u_resolution.y - fragCoord.y) / 6.0);
        float edge = max(edgeTop, edgeBot);

        // Subtle chromatic dispersion along the top/bottom specular bevel.
        float r = 0.86 + 0.14 * sin(uv.x * 6.2831 + 0.4);
        float g = 0.90 + 0.10 * sin(uv.x * 6.2831 + 2.1);
        float b = 0.96 + 0.04 * sin(uv.x * 6.2831 + 4.0);
        float strength = (u_dark > 0.5 ? 0.16 : 0.24) * edge;
        return half4(half3(r, g, b) * half(strength), half(strength));
    }
"""
