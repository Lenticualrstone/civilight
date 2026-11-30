package io.github.lenticualrstone.civilight.designsystem.theme

import androidx.compose.runtime.Immutable
import androidx.compose.runtime.staticCompositionLocalOf

/**
 * (0.8.0) Design-system mirror of the user's Labs toggles, provided at the shell root (`CivilightRoot`)
 * so `core:designsystem` and `core:ui` can read experimental visual/motion switches without depending
 * on `core:model`.
 */
@Immutable
data class LabsConfig(
    val paperGrain: Boolean = false,
    val liquidGlass: Boolean = false,
    val inkReveal: Boolean = false,
    val serifTypography: Boolean = false,
    val manuscriptFont: ManuscriptFontStyle = ManuscriptFontStyle.SYSTEM,
    val fluidSprings: Boolean = true,
    val scrollFeather: Boolean = false,
    val rollingCounters: Boolean = true,
    val sentenceFocusDim: Boolean = false,
    val sprintLightBar: Boolean = false,
    val holdToConfirmDelete: Boolean = false,
    val swipePushDrawer: Boolean = true,
)

val LocalLabsConfig = staticCompositionLocalOf { LabsConfig() }
