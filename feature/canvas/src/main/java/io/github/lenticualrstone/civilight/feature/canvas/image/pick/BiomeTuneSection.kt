package io.github.lenticualrstone.civilight.feature.canvas.image.pick

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.Saver
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.unit.dp
import io.github.lenticualrstone.civilight.designsystem.component.CivilightText
import io.github.lenticualrstone.civilight.designsystem.component.HsvHex
import io.github.lenticualrstone.civilight.designsystem.component.HueSaturationPicker
import io.github.lenticualrstone.civilight.designsystem.component.StepSlider
import io.github.lenticualrstone.civilight.designsystem.component.SwitchRow
import io.github.lenticualrstone.civilight.designsystem.component.TextAction
import io.github.lenticualrstone.civilight.designsystem.foundation.pressable
import io.github.lenticualrstone.civilight.designsystem.foundation.topHairline
import io.github.lenticualrstone.civilight.designsystem.icon.CivilightIcon
import io.github.lenticualrstone.civilight.designsystem.icon.IconId
import io.github.lenticualrstone.civilight.designsystem.theme.CivilightTheme
import io.github.lenticualrstone.civilight.designsystem.theme.FoldReveal
import io.github.lenticualrstone.civilight.feature.canvas.image.ImageCopy
import io.github.lenticualrstone.civilight.model.project.BiomeTune
import io.github.lenticualrstone.civilight.unity.BiomeTuneParam
import io.github.lenticualrstone.civilight.unity.BiomeTuneSpec
import io.github.lenticualrstone.civilight.unity.BiomeTunes
import kotlinx.serialization.builtins.MapSerializer
import kotlinx.serialization.builtins.serializer
import kotlinx.serialization.json.Json
import kotlin.math.roundToInt

/** Keeps the sheet's edited tunes (tile source → tune) across a configuration change. */
internal val TuneEditsSaver: Saver<Map<String, BiomeTune>, String> = run {
    val serializer = MapSerializer(String.serializer(), BiomeTune.serializer())
    Saver(
        save = { Json.encodeToString(serializer, it) },
        restore = { text -> runCatching { Json.decodeFromString(serializer, text) }.getOrDefault(emptyMap()) },
    )
}

/** The three colours of a tune, in the order they are drawn. */
private enum class TuneColor { WATER, LIGHT, SKY }

/** Brightness slider positions (0 … 100 %). */
private const val BRIGHTNESS_STEPS = 101

/** Where the picker starts for a colour the scene default of which the app does not know (water). */
private const val NEUTRAL_HEX = "#7F8FA6"

/**
 * `고급` of the picker's `3D 블록` tab (`docs/spec/biome-tune.md`): one row, closed until tapped. Open, it lists only what
 * the manifest gives the selected biome: `물 색` (water biomes), `빛 색`, `하늘 색`, then every numeric option as a slider
 * and every on / off option as a switch, with the manifest's labels. `기본값` puts the scene's own look back.
 *
 * Nothing is written here: [onChange] hands the tune to the sheet, which stores it with `고르기`.
 */
@Composable
internal fun BiomeTuneSection(
    spec: BiomeTuneSpec,
    tune: BiomeTune,
    open: Boolean,
    onToggle: () -> Unit,
    onChange: (BiomeTune) -> Unit,
    /** The scene's own sky (`#RRGGBB`), where the sky picker starts. */
    skyDefaultHex: String?,
    modifier: Modifier = Modifier,
) {
    val colors = CivilightTheme.colors
    val type = CivilightTheme.type
    var openColor by rememberSaveable { mutableStateOf<String?>(null) }
    Column(modifier.fillMaxWidth()) {
        Row(
            Modifier
                .fillMaxWidth()
                .topHairline(colors.line)
                .pressable(onClick = onToggle, scaleOnPress = false)
                .heightIn(min = 46.dp),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            CivilightText(ImageCopy.TUNE, type.itemTitleCompact, Modifier.weight(1f), color = colors.ink, maxLines = 1)
            if (open && !tune.isEmpty) TextAction(ImageCopy.TUNE_RESET, { onChange(BiomeTune()) })
            CivilightIcon(if (open) IconId.Up else IconId.Down, contentDescription = null, size = 18.dp, tint = colors.ink2)
        }
        FoldReveal(open, label = "biomeTune") {
            // Bounded and scrolling on its own: the section sits above the buttons like the holo row, and a biome
            // can list up to 13 options.
            Column(Modifier.fillMaxWidth().heightIn(max = 300.dp).verticalScroll(rememberScrollState())) {
                val shownColors = buildList {
                    if (spec.water) add(TuneColor.WATER)
                    if (spec.light) add(TuneColor.LIGHT)
                    if (spec.sky) add(TuneColor.SKY)
                }
                shownColors.forEach { which ->
                    val hex = when (which) {
                        TuneColor.WATER -> tune.water
                        TuneColor.LIGHT -> tune.light
                        TuneColor.SKY -> tune.sky
                    }
                    TuneColorRow(
                        label = when (which) {
                            TuneColor.WATER -> ImageCopy.TUNE_WATER
                            TuneColor.LIGHT -> ImageCopy.TUNE_LIGHT
                            TuneColor.SKY -> ImageCopy.TUNE_SKY
                        },
                        hex = hex,
                        startHex = when (which) {
                            TuneColor.WATER -> NEUTRAL_HEX
                            // The light colour is a filter: white changes nothing.
                            TuneColor.LIGHT -> "#FFFFFF"
                            TuneColor.SKY -> skyDefaultHex ?: NEUTRAL_HEX
                        },
                        expanded = openColor == which.name,
                        onToggle = { openColor = if (openColor == which.name) null else which.name },
                        onPick = { picked ->
                            onChange(
                                when (which) {
                                    TuneColor.WATER -> tune.copy(water = picked)
                                    TuneColor.LIGHT -> tune.copy(light = picked)
                                    TuneColor.SKY -> tune.copy(sky = picked)
                                },
                            )
                        },
                    )
                }
                spec.params.forEach { p ->
                    if (p.isBool) {
                        SwitchRow(
                            title = p.label,
                            checked = BiomeTunes.value(tune, p) >= 0.5,
                            onCheckedChange = { onChange(BiomeTunes.withBool(tune, p, it)) },
                            divider = false,
                        )
                    } else {
                        TuneSliderRow(p, tune, onChange)
                    }
                }
            }
        }
    }
}

/** One numeric option: the manifest label, then the slider (`min … max` in `step`s). */
@Composable
private fun TuneSliderRow(p: BiomeTuneParam, tune: BiomeTune, onChange: (BiomeTune) -> Unit) {
    Column(Modifier.fillMaxWidth().padding(top = 10.dp)) {
        CivilightText(p.label, CivilightTheme.type.itemTitleCompact, color = CivilightTheme.colors.ink, maxLines = 1)
        StepSlider(
            value = BiomeTunes.indexOf(p, BiomeTunes.value(tune, p)),
            stepCount = BiomeTunes.stepCount(p),
            onValueChange = { onChange(BiomeTunes.withIndex(tune, p, it)) },
            smallLabel = "",
            largeLabel = "",
            contentDescription = p.label,
        )
    }
}

/**
 * One colour: the label and its swatch (`기본` while the scene's own colour is kept); a tap opens the app's hue /
 * saturation picker with a `밝기` slider under it.
 */
@Composable
private fun TuneColorRow(
    label: String,
    hex: String?,
    startHex: String,
    expanded: Boolean,
    onToggle: () -> Unit,
    onPick: (String) -> Unit,
) {
    val colors = CivilightTheme.colors
    val type = CivilightTheme.type
    val shown = hex ?: startHex
    val hsv = HsvHex.hsv(shown)
    // Hue and saturation survive a trip through black or grey on the brightness slider.
    var hueSat by remember(hex == null) { mutableStateOf(hsv[0] to hsv[1]) }
    Column(Modifier.fillMaxWidth()) {
        Row(
            Modifier.fillMaxWidth().pressable(onClick = onToggle, scaleOnPress = false).heightIn(min = 46.dp),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            CivilightText(label, type.itemTitleCompact, Modifier.weight(1f), color = colors.ink, maxLines = 1)
            if (hex == null) {
                CivilightText(ImageCopy.TUNE_DEFAULT, type.small, color = colors.ink3, maxLines = 1)
            } else {
                val shape = RoundedCornerShape(4.dp)
                Box(Modifier.size(28.dp).clip(shape).background(HsvHex.color(hex)).border(1.dp, colors.edge, shape))
            }
        }
        FoldReveal(expanded, label = "biomeTuneColor") {
            Column(Modifier.fillMaxWidth().padding(bottom = 8.dp)) {
                HueSaturationPicker(shown, contentDescription = label, height = 120.dp) { picked ->
                    val p = HsvHex.hsv(picked)
                    hueSat = p[0] to p[1]
                    onPick(picked)
                }
                StepSlider(
                    value = (hsv[2] * (BRIGHTNESS_STEPS - 1)).roundToInt(),
                    stepCount = BRIGHTNESS_STEPS,
                    onValueChange = { onPick(HsvHex.hex(hueSat.first, hueSat.second, it / (BRIGHTNESS_STEPS - 1f))) },
                    smallLabel = ImageCopy.TUNE_BRIGHTNESS,
                    largeLabel = "",
                    contentDescription = label + " " + ImageCopy.TUNE_BRIGHTNESS,
                )
            }
        }
    }
}
