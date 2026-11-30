package io.github.lenticualrstone.civilight.feature.cast.profile

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import io.github.lenticualrstone.civilight.designsystem.component.AddChip
import io.github.lenticualrstone.civilight.designsystem.component.ButtonVariant
import io.github.lenticualrstone.civilight.designsystem.component.ChipFlow
import io.github.lenticualrstone.civilight.designsystem.component.CivilightButton
import io.github.lenticualrstone.civilight.designsystem.component.CivilightText
import io.github.lenticualrstone.civilight.designsystem.component.CivilightTextField
import io.github.lenticualrstone.civilight.designsystem.component.FilterChip
import io.github.lenticualrstone.civilight.designsystem.component.SheetActions
import io.github.lenticualrstone.civilight.designsystem.component.SheetHeader
import io.github.lenticualrstone.civilight.designsystem.component.SheetScrollBody
import io.github.lenticualrstone.civilight.designsystem.theme.CivilightTheme
import io.github.lenticualrstone.civilight.domain.cast.CharacterPalette
import io.github.lenticualrstone.civilight.feature.cast.CastUiCopy
import io.github.lenticualrstone.civilight.feature.cast.field.rememberCastEditor
import io.github.lenticualrstone.civilight.model.Key
import io.github.lenticualrstone.civilight.model.cast.ColorSwatch
import io.github.lenticualrstone.civilight.navigation.SheetKey
import io.github.lenticualrstone.civilight.ui.feature.SheetScope
import io.github.lenticualrstone.civilight.ui.project.currentProjectStore
import kotlinx.serialization.Serializable

/** One swatch of `컬러 팔레트` (2026-11-30); [index] null = a new swatch (`+ 넣기`). */
@Serializable
data class PaletteSwatchSheet(val projectKey: Key, val characterKey: Key, val index: Int? = null) : SheetKey

/** Pure helpers of the swatch sheet: hex ↔ HSV and the hue / saturation picker's mapping. */
object SwatchColor {
    /** A new swatch starts mid grey-blue so the hue / saturation picker has visible brightness. */
    const val NEW_HEX = "#7F8FA6"

    /** `[hue 0‥360, saturation 0‥1, value 0‥1]` of a hex (black for an unreadable one). */
    fun hsv(hex: String): FloatArray {
        val v = (CharacterPalette.normalizeHex(hex) ?: CharacterPalette.DEFAULT_HEX).removePrefix("#").toInt(16)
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
 * The swatch sheet: a big preview, the hue / saturation picker, `부위` chips (`머리카락 · 눈 · 피부 · 대표색 · 옷 ·
 * 포인트` and `+ 직접`), `색 이름` and `HEX`, then `지우기` (an existing swatch) and `완료`.
 */
@Composable
fun SheetScope.PaletteSwatchContent(sheet: PaletteSwatchSheet) {
    val host = this
    val store = currentProjectStore
    val doc by store.doc.collectAsState()
    val editor = rememberCastEditor(sheet.projectKey)
    val character = doc.index.character(sheet.characterKey)
    if (character == null || store.readOnly) {
        LaunchedEffect(Unit) { close() }
        return
    }
    val existing = sheet.index?.let { character.palette.getOrNull(it) }
    var part by rememberSaveable { mutableStateOf(existing?.part.orEmpty()) }
    var custom by rememberSaveable { mutableStateOf(existing != null && existing.part.isNotBlank() && existing.part !in CharacterPalette.PARTS) }
    var name by rememberSaveable { mutableStateOf(existing?.name.orEmpty()) }
    var hexText by rememberSaveable { mutableStateOf(existing?.hex ?: SwatchColor.NEW_HEX) }
    val hex = CharacterPalette.normalizeHex(hexText)
    val shown = hex ?: existing?.hex ?: SwatchColor.NEW_HEX
    SheetHeader(CharacterPalette.TITLE, onClose = ::close, subtitle = character.name, closeLabel = CastUiCopy.BTN_CLOSE)
    SheetScrollBody(Modifier.padding(top = 14.dp)) {
        Box(Modifier.fillMaxWidth().height(96.dp).clip(RoundedCornerShape(4.dp)).background(swatchColor(shown)))
        HueSaturationPicker(shown, Modifier.padding(top = 12.dp)) { hexText = it }
        PaletteLabel(CastUiCopy.PALETTE_PART)
        ChipFlow {
            for (p in CharacterPalette.PARTS) {
                FilterChip(p, !custom && part == p, {
                    custom = false
                    part = p
                })
            }
            if (custom) {
                FilterChip(CastUiCopy.PALETTE_CUSTOM, true, {})
            } else {
                AddChip(CastUiCopy.PALETTE_CUSTOM, {
                    custom = true
                    part = ""
                })
            }
        }
        if (custom) {
            CivilightTextField(part, { part = it }, Modifier.fillMaxWidth().padding(top = 8.dp), label = CastUiCopy.PALETTE_PART)
        }
        CivilightTextField(name, { name = it }, Modifier.fillMaxWidth().padding(top = 12.dp), label = CastUiCopy.PALETTE_NAME)
        CivilightTextField(
            hexText,
            { hexText = it },
            Modifier.fillMaxWidth().padding(top = 10.dp),
            label = CastUiCopy.PALETTE_HEX,
            error = if (hex == null) CastUiCopy.PALETTE_HEX_BAD else null,
        )
    }
    SheetActions {
        if (sheet.index != null && existing != null) {
            CivilightButton(CastUiCopy.BTN_DELETE, {
                val index = sheet.index
                editor.act(CastUiCopy.BTN_DELETE) { d, ctx -> CharacterPalette.remove(d, sheet.characterKey, index, ctx) }
                host.close()
            }, Modifier.weight(1f), variant = ButtonVariant.GHOST)
        }
        CivilightButton(CastUiCopy.BTN_DONE, {
            val swatch = ColorSwatch(part = part, name = name, hex = hex ?: shown)
            editor.act(CastUiCopy.BTN_DONE) { d, ctx -> CharacterPalette.put(d, sheet.characterKey, sheet.index, swatch, ctx) }
            host.close()
        }, Modifier.weight(1f), enabled = hex != null)
    }
}

@Composable
private fun PaletteLabel(text: String) {
    CivilightText(text, CivilightTheme.type.label, Modifier.padding(top = 16.dp, bottom = 6.dp), color = CivilightTheme.colors.ink2)
}

/**
 * The hue / saturation picker: hue left to right, saturation full at the top and none at the bottom; the
 * brightness of [hex] is kept. Tap or drag picks; a ring marks the current color.
 */
@Composable
private fun HueSaturationPicker(hex: String, modifier: Modifier = Modifier, onPick: (String) -> Unit) {
    val colors = CivilightTheme.colors
    val hsv = SwatchColor.hsv(hex)
    val value = hsv[2]
    val hues = Brush.horizontalGradient((0..6).map { SwatchColorStops.hue(it * 60f, value) })
    val shape = RoundedCornerShape(4.dp)
    Canvas(
        modifier
            .fillMaxWidth()
            .height(160.dp)
            .clip(shape)
            .semantics { contentDescription = CastUiCopy.PALETTE_PICKER }
            .pointerInput(value) {
                detectTapGestures { p -> onPick(SwatchColor.fromPoint(p.x, p.y, size.width.toFloat(), size.height.toFloat(), value)) }
            }
            .pointerInput(value) {
                detectDragGestures { change, _ ->
                    val p = change.position
                    onPick(SwatchColor.fromPoint(p.x, p.y, size.width.toFloat(), size.height.toFloat(), value))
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

/** Fully saturated hue stops at a brightness, for the picker's gradient. */
private object SwatchColorStops {
    fun hue(h: Float, value: Float): Color = swatchColor(SwatchColor.hex(h.coerceAtMost(359.9f), 1f, value))
}
