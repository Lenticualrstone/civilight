package io.github.lenticualrstone.civilight.feature.cast.profile

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.RectangleShape
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import io.github.lenticualrstone.civilight.designsystem.component.CivilightText
import io.github.lenticualrstone.civilight.designsystem.component.SectionLabel
import io.github.lenticualrstone.civilight.designsystem.component.TextAction
import io.github.lenticualrstone.civilight.designsystem.foundation.HitTarget
import io.github.lenticualrstone.civilight.designsystem.foundation.insetOutline
import io.github.lenticualrstone.civilight.designsystem.foundation.pressable
import io.github.lenticualrstone.civilight.designsystem.glass.GlassBackground
import io.github.lenticualrstone.civilight.designsystem.glass.GlassSurface
import io.github.lenticualrstone.civilight.designsystem.icon.CivilightIcon
import io.github.lenticualrstone.civilight.designsystem.icon.IconId
import io.github.lenticualrstone.civilight.designsystem.theme.CivilightTheme
import io.github.lenticualrstone.civilight.domain.cast.CharacterPalette
import io.github.lenticualrstone.civilight.feature.cast.CastUiCopy
import io.github.lenticualrstone.civilight.model.cast.ColorSwatch

/**
 * The record's quote block (2026-11-30 사양 `한 줄 소개`): a 3 dp `ink` bar on the left, 16 dp gap, the text at
 * 17 / 27 sp, 28 dp below. Tapping it edits the text in place (Done or leaving the field saves); empty, it reads
 * a dim `한 줄 소개` beside the same bar. Plain parameters, so other cards can draw the same block; key it by the
 * record it edits (`key(recordKey) { OneLinerQuote(...) }`) where one screen swaps records.
 */
@Composable
fun OneLinerQuote(text: String, editable: Boolean, onCommit: (String) -> Unit, modifier: Modifier = Modifier, placeholder: String = CastUiCopy.ONE_LINER) {
    val colors = CivilightTheme.colors
    val style = CivilightTheme.type.body.merge(TextStyle(fontSize = 17.sp, lineHeight = 27.sp))
    var editing by remember { mutableStateOf(false) }
    var draft by remember(text) { mutableStateOf(TextFieldValue(text, TextRange(text.length))) }
    val focus = remember { FocusRequester() }
    var focused by remember { mutableStateOf(false) }
    val commit = {
        if (editing) {
            editing = false
            if (draft.text.trim() != text.trim()) onCommit(draft.text)
        }
    }
    // Leaving the block while typing (another record in the pane, the screen popped) keeps the typed text: it is
    // written through the callback this block was drawn with. Callers key the block by its record.
    val pending by rememberUpdatedState(if (editing && draft.text.trim() != text.trim()) draft.text else null)
    val save by rememberUpdatedState(onCommit)
    DisposableEffect(Unit) { onDispose { pending?.let(save) } }
    Row(modifier.fillMaxWidth().height(IntrinsicSize.Min).padding(bottom = 28.dp)) {
        Box(Modifier.width(3.dp).fillMaxHeight().background(colors.ink))
        Spacer(Modifier.width(16.dp))
        if (editing) {
            BasicTextField(
                value = draft,
                onValueChange = { draft = it },
                modifier = Modifier
                    .weight(1f)
                    .heightIn(min = 27.dp)
                    .focusRequester(focus)
                    .onFocusChanged { state ->
                        if (focused && !state.isFocused) commit()
                        focused = state.isFocused
                    },
                textStyle = style.copy(color = colors.ink),
                cursorBrush = SolidColor(colors.acc),
                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done),
                keyboardActions = KeyboardActions(onDone = { commit() }),
            )
            LaunchedEffect(Unit) { focus.requestFocus() }
        } else {
            val empty = text.isBlank()
            CivilightText(
                if (empty) placeholder else text,
                style,
                Modifier
                    .weight(1f)
                    .then(if (editable) Modifier.pressable(onClick = { editing = true }, scaleOnPress = false, onClickLabel = placeholder) else Modifier),
                color = if (empty) colors.ink3 else colors.ink,
            )
        }
    }
}

/**
 * A record section head (`관계 · 3`, `갤러리 · 8`, `컬러 팔레트 · 4`): the small label, then `+ 넣기` (when [onAdd]
 * is set) and an optional text link (`관계도 ›`, `전체 보기 ›`) on the right. Plain parameters, for any card.
 */
@Composable
fun RecordSectionHead(
    title: String,
    onAdd: (() -> Unit)?,
    modifier: Modifier = Modifier,
    link: String? = null,
    onLink: () -> Unit = {},
    addLabel: String = CastUiCopy.BTN_INSERT,
) {
    val colors = CivilightTheme.colors
    val type = CivilightTheme.type
    Row(modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        SectionLabel(title, Modifier.weight(1f))
        if (onAdd != null) {
            Row(
                Modifier.pressable(onClick = onAdd, scaleOnPress = false, hitTarget = HitTarget.BUTTON, onClickLabel = addLabel).heightIn(min = 44.dp).padding(horizontal = 6.dp),
                horizontalArrangement = Arrangement.spacedBy(4.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                CivilightIcon(IconId.Plus, contentDescription = null, size = 16.dp, tint = colors.ink2)
                CivilightText(addLabel, type.label, color = colors.ink2, maxLines = 1)
            }
        }
        if (link != null) TextAction(link, onLink, color = colors.acc, style = type.label)
    }
}

/**
 * `컬러 팔레트 · N` of the `외형` tab (2026-11-30): the head with `+ 넣기`, then the swatch labels, one per line on
 * the cover and two columns when [wide]. Tapping a label opens its sheet.
 */
@Composable
internal fun PaletteSection(swatches: List<ColorSwatch>, wide: Boolean, editable: Boolean, onSwatch: (Int?) -> Unit) {
    Column(Modifier.fillMaxWidth().padding(top = 18.dp)) {
        RecordSectionHead(CharacterPalette.header(swatches.size), onAdd = if (editable) ({ onSwatch(null) }) else null)
        val columns = if (wide) 2 else 1
        Column(Modifier.fillMaxWidth().padding(top = 6.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            swatches.withIndex().chunked(columns).forEach { line ->
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    for ((index, swatch) in line) {
                        SwatchLabel(swatch, Modifier.weight(1f), onClick = if (editable) ({ onSwatch(index) }) else null)
                    }
                    if (line.size < columns) Spacer(Modifier.weight(1f))
                }
            }
        }
    }
}

/** A swatch's color, black when its hex cannot be read. */
internal fun swatchColor(hex: String): Color {
    val clean = CharacterPalette.normalizeHex(hex) ?: CharacterPalette.DEFAULT_HEX
    return Color(0xFF000000 or clean.removePrefix("#").toLong(16))
}

/** Tabular figures for the hex line. */
private val TabularHex = TextStyle(fontFeatureSettings = "tnum", letterSpacing = 0.02.sp)

/**
 * One swatch label: a sharp 4 dp rounded label on frosted glass paper (translucent white in light, black in dark,
 * over a backdrop blur; the one place a second blur is allowed). The blur needs a [GlassBackground] source: inside
 * the record panel (`OnGlass`, no source) the paper is the translucent fill alone. Inside left a square chip (sharp corners) with
 * the same margin top, bottom and left; on its right the color name (bold 15 sp) over `part ㆍ HEX`.
 */
@Composable
fun SwatchLabel(swatch: ColorSwatch, modifier: Modifier = Modifier, onClick: (() -> Unit)? = null) {
    val colors = CivilightTheme.colors
    val type = CivilightTheme.type
    val shape = RoundedCornerShape(4.dp)
    val paper = if (colors.isDark) Color.Black.copy(alpha = 0.38f) else Color.White.copy(alpha = 0.55f)
    val margin = 6.dp
    val title = swatch.name.ifBlank { swatch.hex }
    Box(
        modifier
            .clip(shape)
            .then(if (onClick != null) Modifier.pressable(onClick = onClick, scaleOnPress = false, shape = shape, onClickLabel = title) else Modifier),
    ) {
        GlassBackground(GlassSurface.CHIP, Modifier.matchParentSize(), shape = shape, fill = paper)
        Row(
            Modifier.insetOutline(colors.line, 1.dp, shape).padding(start = margin, top = margin, bottom = margin, end = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(Modifier.size(44.dp).clip(RectangleShape).background(swatchColor(swatch.hex)))
            Column(Modifier.padding(start = 12.dp).weight(1f, fill = false), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                CivilightText(title, type.body.merge(TextStyle(fontSize = 15.sp, lineHeight = 20.sp, fontWeight = FontWeight.Bold)), color = colors.ink, maxLines = 1)
                CivilightText(CharacterPalette.detail(swatch), type.small.merge(TabularHex), color = colors.ink2, maxLines = 1)
            }
        }
    }
}
