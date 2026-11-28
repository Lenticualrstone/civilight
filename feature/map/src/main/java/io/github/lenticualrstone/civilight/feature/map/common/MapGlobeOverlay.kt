package io.github.lenticualrstone.civilight.feature.map.common

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.unit.dp
import io.github.lenticualrstone.civilight.designsystem.component.CivilightIconButton
import io.github.lenticualrstone.civilight.designsystem.component.CivilightText
import io.github.lenticualrstone.civilight.designsystem.foundation.insetOutline
import io.github.lenticualrstone.civilight.designsystem.icon.IconId
import io.github.lenticualrstone.civilight.designsystem.theme.CivilightTheme
import io.github.lenticualrstone.civilight.designsystem.theme.LocalBackHandler
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.min
import kotlin.math.sin

data class GlobeMarker(
    val id: String,
    val label: String,
    val latDeg: Float,
    val lonDeg: Float,
)

/**
 * (0.8.0, Labs · World/Spatial) Interactive touch-rotatable 2.5D orthographic globe projection
 * showing world latitude/longitude graticules, atmospheric limb halo, and projected place markers.
 */
@Composable
fun MapGlobeOverlay(
    title: String,
    markers: List<GlobeMarker>,
    onDismiss: () -> Unit,
) {
    LocalBackHandler.current(true, onDismiss)
    val colors = CivilightTheme.colors
    val type = CivilightTheme.type
    var yawDeg by remember { mutableFloatStateOf(0f) }
    var pitchDeg by remember { mutableFloatStateOf(16f) }

    Box(
        Modifier
            .fillMaxSize()
            .background(if (colors.isDark) Color(0xFF070B14) else Color(0xFFEEF2F8)),
    ) {
        Canvas(
            Modifier
                .fillMaxSize()
                .pointerInput(Unit) {
                    detectDragGestures { change, dragAmount ->
                        change.consume()
                        yawDeg = (yawDeg + dragAmount.x * 0.28f) % 360f
                        pitchDeg = (pitchDeg - dragAmount.y * 0.22f).coerceIn(-75f, 75f)
                    }
                },
        ) {
            val cx = size.width * 0.5f
            val cy = size.height * 0.52f
            val radius = min(size.width, size.height) * 0.36f
            val center = Offset(cx, cy)

            // Outer atmospheric limb halo
            drawCircle(
                brush = Brush.radialGradient(
                    listOf(colors.acc.copy(alpha = 0.26f), Color.Transparent),
                    center = center,
                    radius = radius * 1.28f,
                ),
                radius = radius * 1.28f,
                center = center,
            )

            // Illuminated sphere body
            val sphereLight = if (colors.isDark) Color(0xFF1F3356) else Color(0xFF5D89C7)
            val sphereDeep = if (colors.isDark) Color(0xFF0A1324) else Color(0xFF1D365C)
            drawCircle(
                brush = Brush.radialGradient(
                    listOf(sphereLight, sphereDeep),
                    center = Offset(cx - radius * 0.32f, cy - radius * 0.32f),
                    radius = radius * 1.45f,
                ),
                radius = radius,
                center = center,
            )

            val yaw = Math.toRadians(yawDeg.toDouble())
            val pitch = Math.toRadians(pitchDeg.toDouble())
            val cosP = cos(pitch)
            val sinP = sin(pitch)

            fun project(latRad: Double, lonRad: Double): Triple<Float, Float, Double> {
                val dLon = lonRad + yaw
                val x = cos(latRad) * sin(dLon)
                val y = sin(latRad) * cosP - cos(latRad) * cos(dLon) * sinP
                val z = sin(latRad) * sinP + cos(latRad) * cos(dLon) * cosP
                return Triple((cx + x * radius).toFloat(), (cy - y * radius).toFloat(), z)
            }

            val gridColor = Color.White.copy(alpha = if (colors.isDark) 0.16f else 0.22f)
            // Latitude lines
            for (lat in -60..60 step 30) {
                val latRad = Math.toRadians(lat.toDouble())
                var prev: Triple<Float, Float, Double>? = null
                for (lon in -180..180 step 10) {
                    val cur = project(latRad, Math.toRadians(lon.toDouble()))
                    if (prev != null && prev.third > 0.0 && cur.third > 0.0) {
                        drawLine(gridColor, Offset(prev.first, prev.second), Offset(cur.first, cur.second), strokeWidth = 1.dp.toPx())
                    }
                    prev = cur
                }
            }
            // Longitude meridians
            for (lon in -180 until 180 step 30) {
                val lonRad = Math.toRadians(lon.toDouble())
                var prev: Triple<Float, Float, Double>? = null
                for (lat in -90..90 step 8) {
                    val cur = project(Math.toRadians(lat.toDouble()), lonRad)
                    if (prev != null && prev.third > 0.0 && cur.third > 0.0) {
                        drawLine(gridColor, Offset(prev.first, prev.second), Offset(cur.first, cur.second), strokeWidth = 1.dp.toPx())
                    }
                    prev = cur
                }
            }

            // Projected markers on the front hemisphere
            markers.forEach { m ->
                val p = project(Math.toRadians(m.latDeg.toDouble()), Math.toRadians(m.lonDeg.toDouble()))
                if (p.third > 0.04) {
                    val pos = Offset(p.first, p.second)
                    val dotAlpha = p.third.toFloat().coerceIn(0.35f, 1f)
                    drawCircle(
                        brush = Brush.radialGradient(
                            listOf(colors.acc.copy(alpha = 0.55f * dotAlpha), Color.Transparent),
                            center = pos,
                            radius = 16.dp.toPx(),
                        ),
                        radius = 16.dp.toPx(),
                        center = pos,
                    )
                    drawCircle(Color.White.copy(alpha = dotAlpha), radius = 4.5.dp.toPx(), center = pos)
                }
            }
        }

        val barShape = RoundedCornerShape(18.dp)
        Row(
            Modifier
                .align(Alignment.TopCenter)
                .statusBarsPadding()
                .padding(horizontal = 16.dp, vertical = 12.dp)
                .fillMaxWidth()
                .clip(barShape)
                .background(colors.glass.copy(alpha = 0.82f))
                .insetOutline(colors.line, 1.dp, barShape)
                .padding(horizontal = 14.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Column(Modifier.weight(1f)) {
                CivilightText("$title · 지구본 투영", type.itemTitleCompact, color = colors.ink)
                CivilightText("드래그해 구체 회전 · 핀 ${markers.size}", type.small, color = colors.ink3)
            }
            CivilightIconButton(IconId.X, "지구본 닫기", onDismiss, tint = colors.ink)
        }
    }
}

/** Deterministic spherical coordinates for world places when no explicit lat/lon is stored. */
fun globeMarkerFromSeed(id: String, label: String): GlobeMarker {
    val h = abs(id.hashCode())
    val lat = ((h % 120) - 60).toFloat()
    val lon = (((h / 127) % 360) - 180).toFloat()
    return GlobeMarker(id = id, label = label, latDeg = lat, lonDeg = lon)
}
