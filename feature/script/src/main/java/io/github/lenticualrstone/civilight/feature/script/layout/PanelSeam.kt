package io.github.lenticualrstone.civilight.feature.script.layout

import androidx.compose.animation.EnterTransition
import androidx.compose.animation.ExitTransition
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInHorizontally
import androidx.compose.animation.slideOutHorizontally
import io.github.lenticualrstone.civilight.designsystem.theme.CivilightMotion
import io.github.lenticualrstone.civilight.designsystem.theme.Motion

/**
 * (0.8.0) Edge-aware script panel toggle transitions (fallback for callers outside continuous
 * `PanelCollapseState.open` layout): slides from the panel's own edge (`-it` on start/left, `+it` on end/right).
 */
fun Motion.panelToggleEnter(fromStartEdge: Boolean = false): EnterTransition {
    val fade = fadeIn(spec<Float>(CivilightMotion.panelSlide))
    if (reduced) return fade
    return slideInHorizontally(move(CivilightMotion.panelSlide)) { if (fromStartEdge) -it else it } + fade
}

fun Motion.panelToggleExit(toStartEdge: Boolean = false): ExitTransition {
    val fade = fadeOut(spec<Float>(CivilightMotion.panelSlide))
    if (reduced) return fade
    return slideOutHorizontally(move(CivilightMotion.panelSlide)) { if (toStartEdge) -it else it } + fade
}
