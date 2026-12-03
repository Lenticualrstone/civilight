package io.github.lenticualrstone.civilight.feature.cast.profile

import androidx.compose.foundation.background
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
import androidx.compose.ui.unit.dp
import io.github.lenticualrstone.civilight.designsystem.component.AddChip
import io.github.lenticualrstone.civilight.designsystem.component.ButtonVariant
import io.github.lenticualrstone.civilight.designsystem.component.ChipFlow
import io.github.lenticualrstone.civilight.designsystem.component.CivilightButton
import io.github.lenticualrstone.civilight.designsystem.component.CivilightText
import io.github.lenticualrstone.civilight.designsystem.component.CivilightTextField
import io.github.lenticualrstone.civilight.designsystem.component.FilterChip
import io.github.lenticualrstone.civilight.designsystem.component.HsvHex
import io.github.lenticualrstone.civilight.designsystem.component.HueSaturationPicker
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
    fun hsv(hex: String): FloatArray = HsvHex.hsv(CharacterPalette.normalizeHex(hex) ?: CharacterPalette.DEFAULT_HEX)

    /** `#RRGGBB` of a hue (0‥360), saturation and value (0‥1). */
    fun hex(h: Float, s: Float, v: Float): String = HsvHex.hex(h, s, v)

    /** The picker point (x = hue, y = saturation from the top) to a hex, keeping [value]. */
    fun fromPoint(x: Float, y: Float, width: Float, height: Float, value: Float): String = HsvHex.fromPoint(x, y, width, height, value)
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
        // The shared picker (also the image picker's `고급` colours).
        HueSaturationPicker(
            CharacterPalette.normalizeHex(shown) ?: CharacterPalette.DEFAULT_HEX,
            Modifier.padding(top = 12.dp),
            contentDescription = CastUiCopy.PALETTE_PICKER,
        ) { hexText = it }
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
