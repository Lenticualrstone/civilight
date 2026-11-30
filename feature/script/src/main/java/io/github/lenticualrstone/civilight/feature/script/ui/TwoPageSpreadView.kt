package io.github.lenticualrstone.civilight.feature.script.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import io.github.lenticualrstone.civilight.designsystem.component.CivilightIconButton
import io.github.lenticualrstone.civilight.designsystem.component.CivilightText
import io.github.lenticualrstone.civilight.designsystem.component.RollingCounterText
import io.github.lenticualrstone.civilight.designsystem.foundation.insetOutline
import io.github.lenticualrstone.civilight.designsystem.icon.IconId
import io.github.lenticualrstone.civilight.designsystem.theme.CivilightTheme
import io.github.lenticualrstone.civilight.designsystem.theme.LocalLabsConfig
import io.github.lenticualrstone.civilight.feature.script.state.BlockRow
import io.github.lenticualrstone.civilight.feature.script.state.HeadRow
import io.github.lenticualrstone.civilight.feature.script.state.ScriptRow
import io.github.lenticualrstone.civilight.model.script.BlockKind
import io.github.lenticualrstone.civilight.model.text.plainText

/**
 * (0.8.0, Labs · World/Spatial) Foldable two-page book spread reader for Zen reading mode on wide screens.
 * Paginates manuscript rows into balanced left/right pages with a subtle center spine shadow and page turns.
 */
@Composable
internal fun TwoPageSpreadView(
    rows: List<ScriptRow>,
    padding: PaddingValues,
    modifier: Modifier = Modifier,
) {
    val colors = CivilightTheme.colors
    val type = CivilightTheme.type
    val serif = LocalLabsConfig.current.serifTypography
    val visibleRows = remember(rows) {
        rows.filter { r ->
            when (r) {
                is HeadRow -> r.ordinal > 1 || r.title.isNotBlank() || r.hiddenTag
                is BlockRow -> true
                else -> false
            }
        }
    }
    val pages = remember(visibleRows) { paginateRows(visibleRows, maxCharsPerPage = 520) }
    val spreadCount = ((pages.size + 1) / 2).coerceAtLeast(1)
    var spreadIndex by remember(spreadCount) { mutableIntStateOf(0) }
    val clamped = spreadIndex.coerceIn(0, spreadCount - 1)
    val leftPage = pages.getOrNull(clamped * 2).orEmpty()
    val rightPage = pages.getOrNull(clamped * 2 + 1).orEmpty()

    Column(
        modifier
            .fillMaxSize()
            .padding(
                top = padding.calculateTopPadding() + 12.dp,
                bottom = padding.calculateBottomPadding() + 68.dp,
                start = 24.dp,
                end = 24.dp,
            ),
    ) {
        val bookShape = RoundedCornerShape(20.dp)
        Row(
            Modifier
                .weight(1f)
                .fillMaxWidth()
                .clip(bookShape)
                .background(colors.bg)
                .insetOutline(colors.line, 1.dp, bookShape),
        ) {
            SpreadPageColumn(
                rows = leftPage,
                pageNumber = clamped * 2 + 1,
                serif = serif,
                modifier = Modifier.weight(1f).fillMaxHeight(),
            )
            // Center book-spine gutter shadow
            Box(
                Modifier
                    .width(22.dp)
                    .fillMaxHeight()
                    .background(
                        Brush.horizontalGradient(
                            0f to Color.Transparent,
                            0.48f to colors.ink.copy(alpha = if (colors.isDark) 0.24f else 0.09f),
                            0.52f to colors.ink.copy(alpha = if (colors.isDark) 0.14f else 0.05f),
                            1f to Color.Transparent,
                        ),
                    ),
            )
            SpreadPageColumn(
                rows = rightPage,
                pageNumber = if (rightPage.isNotEmpty()) clamped * 2 + 2 else null,
                serif = serif,
                modifier = Modifier.weight(1f).fillMaxHeight(),
            )
        }
        Row(
            Modifier.fillMaxWidth().padding(top = 10.dp),
            horizontalArrangement = Arrangement.Center,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            CivilightIconButton(
                IconId.Prev,
                "이전 쪽",
                onClick = { if (clamped > 0) spreadIndex = clamped - 1 },
                enabled = clamped > 0,
            )
            RollingCounterText(
                count = clamped + 1,
                suffix = " / $spreadCount",
                style = type.small,
                color = colors.ink2,
                modifier = Modifier.padding(horizontal = 12.dp),
            )
            CivilightIconButton(
                IconId.Next,
                "다음 쪽",
                onClick = { if (clamped < spreadCount - 1) spreadIndex = clamped + 1 },
                enabled = clamped < spreadCount - 1,
            )
        }
    }
}

@Composable
private fun SpreadPageColumn(
    rows: List<ScriptRow>,
    pageNumber: Int?,
    serif: Boolean,
    modifier: Modifier = Modifier,
) {
    val colors = CivilightTheme.colors
    val type = CivilightTheme.type
    val labs = LocalLabsConfig.current
    val fontFamily = io.github.lenticualrstone.civilight.designsystem.theme.CivilightFonts.resolveManuscript(
        labs.manuscriptFont,
        serif,
    ) ?: type.body.fontFamily
    Column(
        modifier.padding(horizontal = 24.dp, vertical = 20.dp),
        verticalArrangement = Arrangement.SpaceBetween,
    ) {
        Column(
            Modifier.weight(1f).verticalScroll(rememberScrollState()),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            rows.forEach { row ->
                when (row) {
                    is HeadRow -> {
                        CivilightText(
                            row.title.ifBlank { "씬 ${row.ordinal}" },
                            type.small.copy(fontWeight = FontWeight.SemiBold, fontFamily = fontFamily),
                            color = colors.acc,
                        )
                    }
                    is BlockRow -> {
                        val plain = row.runs.plainText.trim()
                        if (plain.isNotEmpty()) {
                            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                if (row.kind == BlockKind.DIALOGUE && !row.speaker?.text.isNullOrBlank()) {
                                    CivilightText(
                                        row.speaker!!.text,
                                        type.small.copy(fontWeight = FontWeight.SemiBold),
                                        color = colors.ink2,
                                    )
                                }
                                CivilightText(
                                    plain,
                                    type.body.copy(
                                        fontFamily = fontFamily,
                                        fontStyle = if (row.kind == BlockKind.NARRATION) FontStyle.Italic else FontStyle.Normal,
                                    ),
                                    color = if (row.kind == BlockKind.DIALOGUE) colors.ink else colors.ink2,
                                )
                            }
                        }
                    }
                    else -> Unit
                }
            }
        }
        if (pageNumber != null) {
            Box(Modifier.fillMaxWidth().padding(top = 8.dp), contentAlignment = Alignment.Center) {
                CivilightText("$pageNumber", type.small, color = colors.ink3)
            }
        }
    }
}

private fun paginateRows(rows: List<ScriptRow>, maxCharsPerPage: Int): List<List<ScriptRow>> {
    if (rows.isEmpty()) return listOf(emptyList())
    val pages = mutableListOf<List<ScriptRow>>()
    var current = mutableListOf<ScriptRow>()
    var chars = 0
    for (row in rows) {
        val len = when (row) {
            is BlockRow -> row.runs.plainText.length.coerceAtLeast(36)
            is HeadRow -> 48
            else -> 24
        }
        if (current.isNotEmpty() && chars + len > maxCharsPerPage) {
            pages += current
            current = mutableListOf()
            chars = 0
        }
        current += row
        chars += len
    }
    if (current.isNotEmpty()) pages += current
    return pages
}
