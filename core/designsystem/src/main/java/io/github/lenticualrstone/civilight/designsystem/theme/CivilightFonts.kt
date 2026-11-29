package io.github.lenticualrstone.civilight.designsystem.theme

import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import io.github.lenticualrstone.civilight.designsystem.R

/**
 * (0.8.1) Design-system mirror of `ManuscriptFont` (keeps `core:designsystem` independent of `core:model`).
 */
enum class ManuscriptFontStyle(val label: String) {
    SYSTEM("시스템 기본"),
    RIDI_BATANG("리디바탕"),
    MARU_BURI("마루부리"),
    GOWUN_BATANG("고운바탕"),
    PRETENDARD("Pretendard"),
}

/**
 * (0.8.1) Publication-grade bundled Korean literary & monospace font families (34 MB offline pack).
 * Lazily constructed so pure JVM unit tests that never render Android font resources stay unaffected.
 */
object CivilightFonts {
    val ridiBatang: FontFamily by lazy {
        FontFamily(
            Font(R.font.ridi_batang, FontWeight.Normal),
            Font(R.font.ridi_batang, FontWeight.Medium),
            Font(R.font.ridi_batang, FontWeight.SemiBold),
            Font(R.font.ridi_batang, FontWeight.Bold),
        )
    }

    val maruBuri: FontFamily by lazy {
        FontFamily(
            Font(R.font.maruburi_regular, FontWeight.Normal),
            Font(R.font.maruburi_regular, FontWeight.Medium),
            Font(R.font.maruburi_semibold, FontWeight.SemiBold),
            Font(R.font.maruburi_bold, FontWeight.Bold),
        )
    }

    val gowunBatang: FontFamily by lazy {
        FontFamily(
            Font(R.font.gowun_batang_regular, FontWeight.Normal),
            Font(R.font.gowun_batang_regular, FontWeight.Medium),
            Font(R.font.gowun_batang_bold, FontWeight.SemiBold),
            Font(R.font.gowun_batang_bold, FontWeight.Bold),
        )
    }

    val pretendard: FontFamily by lazy {
        FontFamily(
            Font(R.font.pretendard_regular, FontWeight.Normal),
            Font(R.font.pretendard_medium, FontWeight.Medium),
            Font(R.font.pretendard_semibold, FontWeight.SemiBold),
            Font(R.font.pretendard_bold, FontWeight.Bold),
        )
    }

    val jetBrainsMono: FontFamily by lazy {
        FontFamily(
            Font(R.font.jetbrains_mono_regular, FontWeight.Normal),
            Font(R.font.jetbrains_mono_medium, FontWeight.Medium),
            Font(R.font.jetbrains_mono_medium, FontWeight.SemiBold),
            Font(R.font.jetbrains_mono_medium, FontWeight.Bold),
        )
    }

    /** Resolves the manuscript [FontFamily] for [style], honoring legacy [serifFallback] when `SYSTEM`. */
    fun resolveManuscript(style: ManuscriptFontStyle, serifFallback: Boolean): FontFamily? = when (style) {
        ManuscriptFontStyle.SYSTEM -> if (serifFallback) ridiBatang else null
        ManuscriptFontStyle.RIDI_BATANG -> ridiBatang
        ManuscriptFontStyle.MARU_BURI -> maruBuri
        ManuscriptFontStyle.GOWUN_BATANG -> gowunBatang
        ManuscriptFontStyle.PRETENDARD -> pretendard
    }

    /** Resolves literary serif family for stage directions / narration (prefers chosen serif, else Ridi Batang). */
    fun resolveNarration(style: ManuscriptFontStyle): FontFamily = when (style) {
        ManuscriptFontStyle.MARU_BURI -> maruBuri
        ManuscriptFontStyle.GOWUN_BATANG -> gowunBatang
        ManuscriptFontStyle.PRETENDARD -> pretendard
        ManuscriptFontStyle.RIDI_BATANG, ManuscriptFontStyle.SYSTEM -> ridiBatang
    }
}
