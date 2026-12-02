package io.github.lenticualrstone.civilight.unity

import android.app.Activity
import android.graphics.BitmapFactory
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.detectTransformGestures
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
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.boundsInRoot
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView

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
            factory = { playerView },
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
) {
    val availability by UnityRuntimeHost.availability.collectAsState()
    val spec = remember(biomeId) { BiomeCatalog.find(biomeId) }

    DisposableEffect(biomeId) {
        UnityRuntimeHost.showHero(biomeId)
        onDispose { UnityRuntimeHost.clear() }
    }

    Box(
        modifier = modifier
            .pointerInput(biomeId) {
                detectTransformGestures { _, pan, zoom, _ ->
                    val w = size.width.coerceAtLeast(1).toFloat()
                    val h = size.height.coerceAtLeast(1).toFloat()
                    if (pan.x != 0f || pan.y != 0f) {
                        UnityRuntimeHost.sendPointerDrag(pan.x / w, pan.y / h)
                    }
                    if (zoom != 1f) {
                        UnityRuntimeHost.sendPointerPinch(zoom)
                    }
                }
            }
            .pointerInput(biomeId) {
                detectTapGestures { offset ->
                    val w = size.width.coerceAtLeast(1).toFloat()
                    val h = size.height.coerceAtLeast(1).toFloat()
                    UnityRuntimeHost.sendPointerTap(offset.x / w, offset.y / h)
                }
            },
    ) {
        if (availability == UnityAvailability.FALLBACK) {
            BiomeFallbackCard(spec = spec, showHint = true, modifier = Modifier.fillMaxSize())
        }
    }
}

/**
 * Mode 2 (Grid): Live non-interactive multi-viewport slot for Library & Place card grids.
 * Reports its on-screen bounds to UnityRuntimeHost; falls back cleanly if AAR is absent.
 */
@Composable
fun UnityGridBlockSlot(
    slotId: String,
    biomeId: String,
    scale: Float = 1f,
    alpha: Float = 1f,
    modifier: Modifier = Modifier,
) {
    val availability by UnityRuntimeHost.availability.collectAsState()
    val spec = remember(biomeId) { BiomeCatalog.find(biomeId) }
    val rootView = LocalView.current

    DisposableEffect(slotId) {
        onDispose { UnityRuntimeHost.removeGridSlot(slotId) }
    }

    Box(
        modifier = modifier.onGloballyPositioned { coords ->
            if (availability == UnityAvailability.LIVE) {
                val rect = coords.boundsInRoot()
                val dto = UnityBridgeProtocol.toUnityViewportRect(
                    leftPx = rect.left,
                    topPx = rect.top,
                    widthPx = rect.width,
                    heightPx = rect.height,
                    rootWidthPx = rootView.width.toFloat(),
                    rootHeightPx = rootView.height.toFloat(),
                    slotId = slotId,
                    biomeId = biomeId,
                    scale = scale,
                    alpha = alpha,
                )
                if (dto != null) UnityRuntimeHost.upsertGridSlot(dto)
            }
        },
    ) {
        if (availability == UnityAvailability.FALLBACK) {
            BiomeFallbackCard(spec = spec, showHint = false, modifier = Modifier.fillMaxSize())
        }
    }
}

/**
 * Mode 3 (List): Offscreen-rendered PNG thumbnail for compact List view rows (zero live GPU cost).
 */
@Composable
fun UnityListBlockThumbnail(
    biomeId: String,
    size: Dp = 44.dp,
    modifier: Modifier = Modifier,
) {
    val context = LocalContext.current
    val spec = remember(biomeId) { BiomeCatalog.find(biomeId) }
    var bitmap by remember(biomeId) { mutableStateOf<android.graphics.Bitmap?>(null) }

    LaunchedEffect(biomeId) {
        val file = UnityRuntimeHost.requestSnapshotIfMissing(context, biomeId)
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
    modifier: Modifier = Modifier,
) {
    val accent = Color(spec?.accentHex ?: 0xFF2E86AB)
    val horizon = Color(spec?.horizonHex ?: 0xFF0E1B2A)

    Box(
        modifier = modifier.background(
            Brush.verticalGradient(listOf(horizon, accent.copy(alpha = 0.85f), horizon)),
        ),
    ) {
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
            }
        }
    }
}
