package io.github.lenticualrstone.civilight.designsystem.theme

import androidx.compose.runtime.Composable
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontSynthesis
import androidx.compose.ui.text.font.FontWeight
import io.github.lenticualrstone.civilight.designsystem.R

/**
 * The manuscript family the user picked (`원고 글꼴`, plus the Labs serif switch when `기본`), or null for the
 * theme's own family. Read live from [LocalLabsConfig], so a change in settings redraws at once.
 */
@Composable
@ReadOnlyComposable
fun manuscriptFontFamily(): FontFamily? {
    val labs = LocalLabsConfig.current
    return CivilightFonts.resolveManuscript(labs.manuscriptFont, labs.serifTypography)
}

/** This style in the user's manuscript family (`원고 글꼴`); unchanged when the choice is `기본`. */
@Composable
@ReadOnlyComposable
fun TextStyle.inManuscriptFont(): TextStyle =
    manuscriptFontFamily()?.let { copy(fontFamily = it, fontSynthesis = FontSynthesis.All) } ?: this

/**
 * (0.8.1) Design-system mirror of `ManuscriptFont` (keeps `core:designsystem` independent of `core:model`).
 */
enum class ManuscriptFontStyle(val label: String) {
    SYSTEM("기본"),
    RIDI_BATANG("리디바탕"),
    MARU_BURI("마루부리"),
    GOWUN_BATANG("고운바탕"),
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
    }

    /**
     * Narration (`지문`) family: the picked font when one is chosen; `기본` keeps the default literary look
     * (Ridi Batang), so `기본` and `리디바탕` match here by design. Memo / system rows stay JetBrains Mono.
     */
    fun resolveNarration(style: ManuscriptFontStyle): FontFamily = when (style) {
        ManuscriptFontStyle.MARU_BURI -> maruBuri
        ManuscriptFontStyle.GOWUN_BATANG -> gowunBatang
        ManuscriptFontStyle.RIDI_BATANG, ManuscriptFontStyle.SYSTEM -> ridiBatang
    }
}
