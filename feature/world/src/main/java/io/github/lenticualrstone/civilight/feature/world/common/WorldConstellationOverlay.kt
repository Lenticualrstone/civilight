package io.github.lenticualrstone.civilight.feature.world.common

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.detectTransformGestures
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
import androidx.compose.runtime.mutableStateOf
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
import io.github.lenticualrstone.civilight.designsystem.component.TextAction
import io.github.lenticualrstone.civilight.designsystem.foundation.insetOutline
import io.github.lenticualrstone.civilight.designsystem.glass.GlassBackground
import io.github.lenticualrstone.civilight.designsystem.glass.GlassSurface
import io.github.lenticualrstone.civilight.designsystem.glass.OnGlass
import io.github.lenticualrstone.civilight.designsystem.icon.IconId
import io.github.lenticualrstone.civilight.designsystem.theme.CivilightTheme
import io.github.lenticualrstone.civilight.designsystem.theme.LocalBackHandler
import io.github.lenticualrstone.civilight.domain.world.item.WorldKind
import io.github.lenticualrstone.civilight.model.Key
import io.github.lenticualrstone.civilight.model.doc.ProjectDoc
import io.github.lenticualrstone.civilight.model.world.FactionKind
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.hypot
import kotlin.math.sin

private data class StarNode(
    val key: Key,
    val name: String,
    val category: String,
    val kind: StarKind,
    val x: Float,
    val y: Float,
    val color: Color,
)

private enum class StarKind { NATION, FACTION, PLACE, TERM, EVENT }

/**
 * (0.8.0, Labs · World/Spatial) Interactive zoomable/pannable constellation knowledge graph connecting
 * Nations, Factions, Places, Terms, and Events across the project.
 */
@Composable
internal fun WorldConstellationOverlay(
    doc: ProjectDoc,
    onOpenWorldItem: (WorldKind, Key) -> Unit,
    onOpenEvent: (Key) -> Unit,
    onDismiss: () -> Unit,
) {
    LocalBackHandler.current(true, onDismiss)
    val colors = CivilightTheme.colors
    val type = CivilightTheme.type

    val (nodes, edges) = remember(doc, colors.isDark) { buildConstellation(doc, colors.acc) }
    var pan by remember { mutableStateOf(Offset.Zero) }
    var zoom by remember { mutableFloatStateOf(1f) }
    var selected by remember { mutableStateOf<StarNode?>(null) }

    Box(
        Modifier
            .fillMaxSize()
            .background(if (colors.isDark) Color(0xFF0A0D16) else Color(0xFFF3F5FA)),
    ) {
        Canvas(
            Modifier
                .fillMaxSize()
                .pointerInput(Unit) {
                    detectTransformGestures { _, gesturePan, gestureZoom, _ ->
                        zoom = (zoom * gestureZoom).coerceIn(0.45f, 3.2f)
                        pan += gesturePan
                    }
                }
                .pointerInput(nodes, pan, zoom) {
                    detectTapGestures { tap ->
                        val cx = size.width * 0.5f + pan.x
                        val cy = size.height * 0.5f + pan.y
                        val hit = nodes.minByOrNull { n ->
                            val sx = cx + n.x * zoom
                            val sy = cy + n.y * zoom
                            hypot(tap.x - sx, tap.y - sy)
                        }
                        if (hit != null) {
                            val sx = cx + hit.x * zoom
                            val sy = cy + hit.y * zoom
                            selected = if (hypot(tap.x - sx, tap.y - sy) <= 44.dp.toPx()) hit else null
                        } else {
                            selected = null
                        }
                    }
                },
        ) {
            val cx = size.width * 0.5f + pan.x
            val cy = size.height * 0.5f + pan.y
            val byKey = nodes.associateBy { it.key }
            val edgeColor = if (colors.isDark) Color(0x44A8C3FF) else Color(0x443B5998)
            edges.forEach { (from, to) ->
                val a = byKey[from] ?: return@forEach
                val b = byKey[to] ?: return@forEach
                val active = selected?.key == from || selected?.key == to
                drawLine(
                    color = if (active) colors.acc.copy(alpha = 0.85f) else edgeColor,
                    start = Offset(cx + a.x * zoom, cy + a.y * zoom),
                    end = Offset(cx + b.x * zoom, cy + b.y * zoom),
                    strokeWidth = if (active) 2.2.dp.toPx() else 1.dp.toPx(),
                )
            }
            nodes.forEach { node ->
                val p = Offset(cx + node.x * zoom, cy + node.y * zoom)
                val isSel = selected?.key == node.key
                val radius = (if (isSel) 10.dp else 6.5.dp).toPx() * zoom.coerceIn(0.75f, 1.5f)
                // Soft celestial glow
                drawCircle(
                    brush = Brush.radialGradient(
                        listOf(node.color.copy(alpha = if (isSel) 0.52f else 0.28f), Color.Transparent),
                        center = p,
                        radius = radius * 3.2f,
                    ),
                    radius = radius * 3.2f,
                    center = p,
                )
                drawCircle(node.color, radius = radius, center = p)
            }
        }

        // Top glass header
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
                CivilightText("성좌 지식 그래프", type.itemTitleCompact, color = colors.ink)
                CivilightText("노드 ${nodes.size} · 연결 ${edges.size}", type.small, color = colors.ink3)
            }
            CivilightIconButton(IconId.X, "성좌 그래프 닫기", onDismiss, tint = colors.ink)
        }

        // Bottom inspector card for selected star
        selected?.let { node ->
            val cardShape = RoundedCornerShape(20.dp)
            Box(
                Modifier
                    .align(Alignment.BottomCenter)
                    .padding(horizontal = 20.dp, vertical = 28.dp)
                    .fillMaxWidth(),
            ) {
                GlassBackground(GlassSurface.POPOVER, Modifier.matchParentSize(), shape = cardShape)
                OnGlass {
                    Row(
                        Modifier
                            .fillMaxWidth()
                            .insetOutline(colors.line, 1.dp, cardShape)
                            .padding(horizontal = 16.dp, vertical = 14.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                            CivilightText(node.category, type.small, color = node.color)
                            CivilightText(node.name, type.itemTitle, color = colors.ink, maxLines = 1)
                        }
                        TextAction("열기", onClick = {
                            onDismiss()
                            when (node.kind) {
                                StarKind.NATION, StarKind.FACTION -> onOpenWorldItem(WorldKind.FACTION, node.key)
                                StarKind.PLACE -> onOpenWorldItem(WorldKind.PLACE, node.key)
                                StarKind.TERM -> onOpenWorldItem(WorldKind.TERM, node.key)
                                StarKind.EVENT -> onOpenEvent(node.key)
                            }
                        })
                    }
                }
            }
        }
    }
}

private fun buildConstellation(doc: ProjectDoc, accent: Color): Pair<List<StarNode>, List<Pair<Key, Key>>> {
    val nations = doc.world.factions.filter { it.deletedAt == null && it.kind.known == FactionKind.NATION }
    val factions = doc.world.factions.filter { it.deletedAt == null && it.kind.known != FactionKind.NATION }
    val places = doc.world.places.filter { it.deletedAt == null }
    val terms = doc.world.terms.filter { it.deletedAt == null }
    val events = doc.world.events.filter { it.deletedAt == null }

    val nodes = mutableListOf<StarNode>()
    fun addRing(items: List<Pair<Key, String>>, ringRadius: Float, category: String, kind: StarKind, color: Color, phase: Float) {
        if (items.isEmpty()) return
        val step = (2.0 * PI) / items.size
        items.forEachIndexed { i, (key, name) ->
            val a = phase + i * step
            nodes += StarNode(
                key = key,
                name = name.ifBlank { "이름 없음" },
                category = category,
                kind = kind,
                x = (cos(a) * ringRadius).toFloat(),
                y = (sin(a) * ringRadius).toFloat(),
                color = color,
            )
        }
    }
    addRing(nations.map { it.key to it.name }, 95f, "국가", StarKind.NATION, Color(0xFFE5B567), 0.1f)
    addRing(factions.map { it.key to it.name }, 175f, "세력", StarKind.FACTION, Color(0xFFD67C8C), 0.5f)
    addRing(places.map { it.key to it.name }, 255f, "장소", StarKind.PLACE, Color(0xFF77BFA3), 0.9f)
    addRing(terms.map { it.key to it.name }, 335f, "용어", StarKind.TERM, accent, 1.4f)
    addRing(events.map { it.key to it.title }, 410f, "사건", StarKind.EVENT, Color(0xFFA799E8), 2.0f)

    val validKeys = nodes.mapTo(HashSet()) { it.key }
    val edges = mutableListOf<Pair<Key, Key>>()
    (nations + factions).forEach { f ->
        f.baseKey?.takeIf { it in validKeys }?.let { edges += f.key to it }
    }
    places.forEach { p ->
        p.nationKey?.takeIf { it in validKeys }?.let { edges += p.key to it }
        p.parentPlaceKey?.takeIf { it in validKeys }?.let { edges += p.key to it }
    }
    events.forEach { e ->
        e.place?.key?.takeIf { it in validKeys }?.let { edges += e.key to it }
        e.relatedTermKeys.filter { it in validKeys }.forEach { edges += e.key to it }
    }
    return nodes to edges
}
