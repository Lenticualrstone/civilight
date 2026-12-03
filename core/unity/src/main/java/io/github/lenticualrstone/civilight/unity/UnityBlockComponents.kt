package io.github.lenticualrstone.civilight.unity

import android.app.Activity
import android.graphics.BitmapFactory
import android.os.SystemClock
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.input.pointer.changedToDownIgnoreConsumed
import androidx.compose.ui.input.pointer.changedToUpIgnoreConsumed
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.positionChangedIgnoreConsumed
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import io.github.lenticualrstone.civilight.model.project.BiomeTune
import kotlin.math.abs

/**
 * Single full-screen transparent Unity URP viewport layer.
 * Mount once behind/within the root shell; Hero and Grid slots project into this layer.
 */
@Composable
fun UnityViewportOverlay(
    activity: Activity,
    modifier: Modifier = Modifier,
) {
    val availability by UnityRuntimeHost.availability.collectAsState()
    val playerView = remember(activity) { UnityRuntimeHost.obtainPlayerView(activity) }
    if (availability == UnityAvailability.LIVE && playerView != null) {
        AndroidView(
            factory = {
                (playerView.parent as? android.view.ViewGroup)?.removeView(playerView)
                playerView.post { UnityRuntimeHost.onViewAttached() }
                playerView
            },
            modifier = modifier.fillMaxSize(),
        )
    }
}

/**
 * Mode 1 (Hero): Full-quality interactive 3D landscape block for Home focus / Story & Place detail.
 */
@Composable
fun UnityHeroBlock(
    biomeId: String,
    modifier: Modifier = Modifier,
    /** The stored `고급` options of the image shown (`docs/spec/biome-tune.md`). */
    tune: BiomeTune? = null,
) {
    val availability by UnityRuntimeHost.availability.collectAsState()
    val unityReady by UnityRuntimeHost.ready.collectAsState()
    val spec = remember(biomeId) { BiomeCatalog.find(biomeId) }

    DisposableEffect(biomeId) {
        UnityRuntimeHost.showHero(biomeId, tune)
        // Only the hero goes: a library grid composed meanwhile (navigation transition) keeps its slots.
        onDispose { UnityRuntimeHost.clearHero(biomeId) }
    }
    // A tune saved while the hero is up is applied live (same scene, no reload).
    LaunchedEffect(biomeId, tune) { UnityRuntimeHost.showHero(biomeId, tune) }

    // Device tilt is registered only while a hero is shown (and only if the hero uses it, see UnityDeviceTilt).
    val context = LocalContext.current
    DisposableEffect(biomeId) {
        val tilt = if (UnityDeviceTilt.FORWARD_IN_HERO) {
            DeviceTiltForwarder(context) { gamma, beta -> UnityRuntimeHost.sendDeviceTilt(gamma, beta) }.also { it.start() }
        } else {
            null
        }
        onDispose { tilt?.stop() }
    }

    Box(
        modifier = modifier.pointerInput(biomeId) {
            // Raw pointers go to Unity untouched (every finger, with its id); the biome gets the press first and the camera
            // orbits / pinches with what the biome leaves, exactly like the web viewer. The box consumes what it streams
            // (the web's touch-action: none), so a pager or scroll parent does not also move.
            val streamer = HeroPointerStreamer { UnityRuntimeHost.sendPointer(it) }
            try {
                awaitPointerEventScope {
                    while (true) {
                        val event = awaitPointerEvent()
                        streamer.setBox(size.width.toFloat(), size.height.toFloat(), density)
                        for (change in event.changes) {
                            val id = change.id.value.toInt()
                            val x = change.position.x
                            val y = change.position.y
                            val t = change.uptimeMillis
                            when {
                                change.changedToDownIgnoreConsumed() -> {
                                    streamer.down(id, x, y, t)
                                    change.consume()
                                }
                                change.changedToUpIgnoreConsumed() -> {
                                    streamer.up(id, x, y, t)
                                    change.consume()
                                }
                                change.pressed && change.positionChangedIgnoreConsumed() -> {
                                    streamer.move(id, x, y, t)
                                    change.consume()
                                }
                            }
                        }
                    }
                }
            } finally {
                // The hero left, or the gesture was taken from us: release every finger on the Unity side.
                streamer.cancelAll(SystemClock.uptimeMillis())
            }
        },
    ) {
        // Until Unity reports ready (boot, or a player that never starts) the 2D card stands in.
        if (availability == UnityAvailability.FALLBACK || !unityReady) {
            val diagnostic by UnityRuntimeHost.diagnostic.collectAsState()
            BiomeFallbackCard(spec = spec, showHint = true, statusNote = diagnostic, modifier = Modifier.fillMaxSize())
        }
    }
}

/**
 * Mode 2 (Grid): Live non-interactive slot for Library & Place card grids.
 *
 * Reports the card's on-screen rect to [UnityRuntimeHost]. The rect is measured through the parents' layer
 * transforms (so a card's graphicsLayer scale is already in it; Unity does not scale again) and is not clipped
 * by the pager, so a card at the screen edge is cropped in Unity instead of squeezed. Only changes of at least
 * half a pixel (or of [alpha]) are sent. Falls back to a 2D card when the AAR is absent.
 */
@Composable
fun UnityGridBlockSlot(
    slotId: String,
    biomeId: String,
    alpha: Float = 1f,
    modifier: Modifier = Modifier,
    /** The stored `고급` options of the image shown (`docs/spec/biome-tune.md`). */
    tune: BiomeTune? = null,
) {
    val availability by UnityRuntimeHost.availability.collectAsState()
    val unityReady by UnityRuntimeHost.ready.collectAsState()
    val spec = remember(biomeId) { BiomeCatalog.find(biomeId) }
    val rootView = LocalView.current
    val lastCoords = remember { arrayOfNulls<LayoutCoordinates>(1) }
    val live = availability == UnityAvailability.LIVE

    fun report(coords: LayoutCoordinates?) {
        if (!live || coords == null || !coords.isAttached) return
        val rootW = rootView.width.toFloat()
        val rootH = rootView.height.toFloat()
        val dto = UnityGridGeometry.slotFor(coords, rootW, rootH, slotId, biomeId, alpha, tune)
        if (dto == null) {
            UnityRuntimeHost.removeGridSlot(slotId)
        } else {
            UnityRuntimeHost.upsertGridSlot(dto, tolerance = 0.5f / minOf(rootW, rootH).coerceAtLeast(1f))
        }
    }

    DisposableEffect(slotId) {
        onDispose { UnityRuntimeHost.removeGridSlot(slotId) }
    }
    // alpha (and biome or tune) changes do not move the layout, so onGloballyPositioned would not report them.
    SideEffect { report(lastCoords[0]) }

    Box(
        modifier = modifier.onGloballyPositioned { coords ->
            lastCoords[0] = coords
            report(coords)
        },
    ) {
        // Until Unity reports ready (boot, or a player that never starts) the 2D card stands in.
        if (availability == UnityAvailability.FALLBACK || !unityReady) {
            val diagnostic by UnityRuntimeHost.diagnostic.collectAsState()
            BiomeFallbackCard(spec = spec, showHint = false, statusNote = diagnostic, modifier = Modifier.fillMaxSize())
        }
    }
}

/** Card geometry for the grid bridge, kept apart from Compose state so it reads in one place. */
internal object UnityGridGeometry {
    fun slotFor(
        coords: LayoutCoordinates,
        rootWidthPx: Float,
        rootHeightPx: Float,
        slotId: String,
        biomeId: String,
        alpha: Float,
        tune: BiomeTune? = null,
    ): GridSlotDto? {
        val w = coords.size.width.toFloat()
        val h = coords.size.height.toFloat()
        // localToRoot applies every ancestor's layer transform (scale, translation) but no clipping.
        val a = coords.localToRoot(Offset.Zero)
        val b = coords.localToRoot(Offset(w, h))
        return UnityBridgeProtocol.toUnityViewportRect(
            leftPx = minOf(a.x, b.x),
            topPx = minOf(a.y, b.y),
            widthPx = abs(b.x - a.x),
            heightPx = abs(b.y - a.y),
            rootWidthPx = rootWidthPx,
            rootHeightPx = rootHeightPx,
            slotId = slotId,
            biomeId = biomeId,
            alpha = alpha,
            tune = tune,
        )
    }
}

/** The 2D stand-in for a biome block (the prototype sky): previews, pickers and the no-AAR fallback. */
@Composable
fun BiomeStillCard(
    biomeId: String?,
    modifier: Modifier = Modifier,
    showLabel: Boolean = true,
) {
    val spec = remember(biomeId) { BiomeCatalog.find(biomeId) }
    BiomeFallbackCard(spec = spec, showHint = false, compact = !showLabel, modifier = modifier)
}

/** Vertical prototype sky (skyTop → skyHorizon → ground), the same stops Unity's backdrop uses. */
fun biomeSkyBrush(spec: BiomeSpec?, fallbackArgb: Long = 0xFF0E1B2A): Brush {
    val top = Color(spec?.skyTopHex ?: fallbackArgb)
    val horizon = Color(spec?.skyHorizonHex ?: fallbackArgb)
    val ground = Color(spec?.groundHex ?: fallbackArgb)
    return Brush.verticalGradient(0f to top, 0.45f to horizon, 0.58f to horizon, 1f to ground)
}

/**
 * Mode 3 (List): Offscreen-rendered PNG thumbnail for compact List view rows (zero live GPU cost).
 */
@Composable
fun UnityListBlockThumbnail(
    biomeId: String,
    size: Dp = 44.dp,
    modifier: Modifier = Modifier,
    /** The stored `고급` options of the image shown; a tuned image has its own snapshot file. */
    tune: BiomeTune? = null,
) {
    val context = LocalContext.current
    val spec = remember(biomeId) { BiomeCatalog.find(biomeId) }
    var bitmap by remember(biomeId, tune) { mutableStateOf<android.graphics.Bitmap?>(null) }

    LaunchedEffect(biomeId, tune) {
        val file = UnityRuntimeHost.requestSnapshotIfMissing(context, biomeId, tune = tune)
        if (file.exists()) {
            bitmap = BitmapFactory.decodeFile(file.absolutePath)
        }
    }

    val shape = RoundedCornerShape(10.dp)
    Box(
        modifier = modifier
            .size(size)
            .clip(shape),
        contentAlignment = Alignment.Center,
    ) {
        val bmp = bitmap
        if (bmp != null) {
            Image(
                bitmap = bmp.asImageBitmap(),
                contentDescription = spec?.label ?: biomeId,
                contentScale = ContentScale.Crop,
                modifier = Modifier.fillMaxSize(),
            )
        } else {
            BiomeFallbackCard(spec = spec, showHint = false, compact = true, modifier = Modifier.fillMaxSize())
        }
    }
}

/**
 * 32-biome landscape block picker sheet for Project settings & Place cards.
 */
@Composable
fun BiomePickerContent(
    selectedBiomeId: String?,
    onSelect: (String?) -> Unit,
    modifier: Modifier = Modifier,
) {
    var category by remember { mutableStateOf("전체") }
    val filtered = remember(category) {
        if (category == "전체") BiomeCatalog.all else BiomeCatalog.all.filter { it.category == category }
    }

    Column(modifier = modifier.fillMaxWidth()) {
        LazyRow(
            contentPadding = PaddingValues(horizontal = 16.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            items(BiomeCatalog.categories) { cat ->
                FilterChip(
                    selected = category == cat,
                    onClick = { category = cat },
                    label = { Text(cat) },
                )
            }
        }
        Spacer(Modifier.height(10.dp))
        LazyVerticalGrid(
            columns = GridCells.Adaptive(minSize = 112.dp),
            contentPadding = PaddingValues(16.dp),
            horizontalArrangement = Arrangement.spacedBy(10.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
            modifier = Modifier.fillMaxWidth(),
        ) {
            item(key = "none") {
                val isSelected = selectedBiomeId == null
                Surface(
                    shape = RoundedCornerShape(14.dp),
                    tonalElevation = if (isSelected) 4.dp else 1.dp,
                    modifier = Modifier
                        .aspectRatio(1f)
                        .border(
                            width = if (isSelected) 2.dp else 1.dp,
                            color = if (isSelected) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outlineVariant,
                            shape = RoundedCornerShape(14.dp),
                        )
                        .clickable { onSelect(null) },
                ) {
                    Box(contentAlignment = Alignment.Center, modifier = Modifier.padding(8.dp)) {
                        Text(
                            text = "기존 표지 사용",
                            style = MaterialTheme.typography.labelMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }
            }
            items(filtered, key = { it.id }) { spec ->
                val isSelected = selectedBiomeId == spec.id
                Box(
                    modifier = Modifier
                        .aspectRatio(1f)
                        .clip(RoundedCornerShape(14.dp))
                        .border(
                            width = if (isSelected) 2.dp else 0.dp,
                            color = if (isSelected) MaterialTheme.colorScheme.primary else Color.Transparent,
                            shape = RoundedCornerShape(14.dp),
                        )
                        .clickable { onSelect(spec.id) },
                ) {
                    BiomeFallbackCard(spec = spec, showHint = false, modifier = Modifier.fillMaxSize())
                }
            }
        }
    }
}

@Composable
private fun BiomeFallbackCard(
    spec: BiomeSpec?,
    showHint: Boolean,
    compact: Boolean = false,
    statusNote: String? = null,
    modifier: Modifier = Modifier,
) {
    Box(modifier = modifier.background(biomeSkyBrush(spec))) {
        if (!compact) {
            Column(
                modifier = Modifier
                    .align(Alignment.BottomStart)
                    .padding(10.dp),
            ) {
                Text(
                    text = spec?.label ?: "3D 풍경 블록",
                    style = MaterialTheme.typography.labelMedium.copy(fontWeight = FontWeight.SemiBold),
                    color = Color.White,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                if (showHint && spec != null) {
                    Text(
                        text = spec.hint,
                        style = MaterialTheme.typography.labelSmall,
                        color = Color.White.copy(alpha = 0.78f),
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
                if (!statusNote.isNullOrBlank()) {
                    Text(
                        text = statusNote,
                        style = MaterialTheme.typography.labelSmall,
                        color = Color.White.copy(alpha = 0.65f),
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
        }
    }
}
