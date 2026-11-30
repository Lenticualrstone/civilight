package io.github.lenticualrstone.civilight.feature.world.common

import androidx.compose.animation.AnimatedContent
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import io.github.lenticualrstone.civilight.designsystem.component.CivilightText
import io.github.lenticualrstone.civilight.designsystem.foundation.pressable
import io.github.lenticualrstone.civilight.designsystem.foundation.topHairline
import io.github.lenticualrstone.civilight.designsystem.text.DecoratedText
import io.github.lenticualrstone.civilight.designsystem.text.MarkerKind
import io.github.lenticualrstone.civilight.designsystem.theme.CivilightTheme
import io.github.lenticualrstone.civilight.designsystem.theme.ValueSwap
import io.github.lenticualrstone.civilight.domain.cast.StoryLabels
import io.github.lenticualrstone.civilight.feature.world.WorldCopy
import io.github.lenticualrstone.civilight.model.doc.ProjectDoc
import io.github.lenticualrstone.civilight.ui.lens.LensRules

/**
 * (2026-11-30) The overview skeleton every world card shares with the character card (인물 카드 개요 구현 사양):
 * [CardMetaLine], the description as a [CardQuote] (tap to edit), every field row from the start ([CardRow],
 * empty = `비어 있음` in `ink3`), the tags row last, `+ 항목`, then the sections (`쓰인 곳 · N`, `연결`, …).
 */
object CardOverview {
    /** `용어 · 최신 전체`: the card's own kind words (its eyebrow) and the lens section, as the character's meta line. */
    fun meta(doc: ProjectDoc, kindWords: String): String {
        val lens = LensRules.effective(doc, doc.app.view.lens.point)
        return listOf(kindWords, StoryLabels.lensSection(doc, lens)).filter { it.isNotBlank() }.joinToString(WorldCopy.SEP)
    }

    /** A fixed-row value that reads as empty (`—` from the card states, or blank). */
    fun isEmptyValue(value: String?): Boolean = value.isNullOrBlank() || value == WorldCopy.EMPTY_VALUE
}

/** The meta line: 13 sp, tracking 0.06 em, `ink2`. */
@Composable
fun CardMetaLine(text: String, modifier: Modifier = Modifier) {
    val style = CivilightTheme.type.small.merge(TextStyle(fontSize = 13.sp, letterSpacing = 0.06.em))
    ValueSwap(text, style, modifier.fillMaxWidth(), color = CivilightTheme.colors.ink2)
}

/**
 * The description as the quote block under the meta line: a 3 dp `ink` bar, 16 dp to the text, 17 / 27 sp `ink`,
 * 28 dp below. Link decorations stay. Empty: [placeholder] in `ink3` beside the same bar. [onClick] edits in place
 * (null = read-only or locked).
 */
@Composable
fun CardQuote(paragraphs: List<ParagraphUi>, placeholder: String, onClick: (() -> Unit)?, modifier: Modifier = Modifier) {
    val colors = CivilightTheme.colors
    val motion = CivilightTheme.motion
    val style = CivilightTheme.type.body.merge(TextStyle(fontSize = 17.sp, lineHeight = 27.sp))
    val bar = colors.ink
    Column(
        modifier
            .fillMaxWidth()
            .padding(top = 12.dp, bottom = 28.dp)
            .then(if (onClick != null) Modifier.pressable(onClick = onClick, role = Role.Button, scaleOnPress = false, onClickLabel = placeholder) else Modifier)
            .drawBehind { drawRect(bar, size = Size(3.dp.toPx(), size.height)) }
            .padding(start = 19.dp),
    ) {
        AnimatedContent(paragraphs, Modifier.fillMaxWidth(), transitionSpec = { motion.valueSwap() }, label = "cardQuote") { shown ->
            Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                if (shown.isEmpty()) {
                    CivilightText(placeholder, style, color = colors.ink3)
                } else {
                    shown.forEach { p -> DecoratedText(AnnotatedString(p.text), style, color = colors.ink, decorations = p.decorations) }
                }
            }
        }
    }
}

/**
 * A row of the card's field list, as the character card draws it: label `ink3` | value `ink`; an empty value
 * reads `비어 있음` in `ink3`; [note] after the value in `ink3`; `◆` in `acc` when the value has history.
 * [value] may be built by [content] instead (a dotted deleted reference).
 */
@Composable
fun CardRow(
    label: String,
    value: String?,
    onClick: (() -> Unit)?,
    modifier: Modifier = Modifier,
    note: String? = null,
    changed: Boolean = false,
    divider: Boolean = true,
    content: (@Composable () -> Unit)? = null,
) {
    val colors = CivilightTheme.colors
    val type = CivilightTheme.type
    Row(
        modifier
            .fillMaxWidth()
            .then(if (divider) Modifier.topHairline(colors.line) else Modifier)
            .then(if (onClick != null) Modifier.pressable(onClick = onClick, scaleOnPress = false, onClickLabel = label) else Modifier)
            .heightIn(min = 44.dp)
            .padding(vertical = 11.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        CivilightText(label, type.command, color = colors.ink3, maxLines = 1)
        Row(Modifier.weight(1f), horizontalArrangement = Arrangement.spacedBy(6.dp, Alignment.End), verticalAlignment = Alignment.CenterVertically) {
            when {
                content != null -> content()
                CardOverview.isEmptyValue(value) -> CivilightText(WorldCopy.EMPTY_FIELD, type.command, color = colors.ink3, maxLines = 1)
                else -> ValueSwap(value.orEmpty(), type.command, Modifier.weight(1f, fill = false), color = colors.ink, maxLines = Int.MAX_VALUE, contentAlignment = Alignment.CenterEnd)
            }
            if (note != null) CivilightText(note, type.small, color = colors.ink3, maxLines = 1)
            if (changed) CivilightText(MarkerKind.CHANGE.symbol.toString(), type.command, Modifier.widthIn(min = 12.dp), color = colors.acc, maxLines = 1)
        }
    }
}

/** A fixed row (`첫 공개`, `별칭`, `지역`) in the card's row style; editable rows open their editor. */
@Composable
fun CardFixedRow(row: FixedRowUi, onEdit: () -> Unit) {
    CardRow(row.label, row.value, onClick = if (row.editable) onEdit else null, note = row.note)
}
