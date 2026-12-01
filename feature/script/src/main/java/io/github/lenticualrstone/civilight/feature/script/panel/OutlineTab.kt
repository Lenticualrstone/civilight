package io.github.lenticualrstone.civilight.feature.script.panel

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.unit.dp
import io.github.lenticualrstone.civilight.designsystem.component.CivilightIconButton
import io.github.lenticualrstone.civilight.designsystem.component.CivilightText
import io.github.lenticualrstone.civilight.designsystem.component.EmptyBlock
import io.github.lenticualrstone.civilight.designsystem.component.ListRow
import io.github.lenticualrstone.civilight.designsystem.foundation.insetOutline
import io.github.lenticualrstone.civilight.designsystem.foundation.pressable
import io.github.lenticualrstone.civilight.designsystem.icon.CivilightIcon
import io.github.lenticualrstone.civilight.designsystem.icon.IconId
import io.github.lenticualrstone.civilight.designsystem.theme.CivilightTheme
import io.github.lenticualrstone.civilight.feature.script.ScriptCopy
import io.github.lenticualrstone.civilight.feature.script.synergy.OutlineRow
import io.github.lenticualrstone.civilight.model.Key

/**
 * `씬 목차` panel tab (0.9.3, moved from its sheet): `렌즈를 이 씬으로 맞추기` for the scene in view (opens the
 * position sheet), then one row per scene of the episode. Tap a row → scroll to its head in this screen;
 * `⋯` → the scene menu (`지우기` …). The host column scrolls, so this draws no scroller of its own.
 */
@Composable
internal fun OutlineTab(
    /** Built off the main thread with the panel (`PanelBuild`). */
    rows: List<OutlineRow>,
    /** The scene in view, for the lens row; null hides the row. */
    lensScene: Key?,
    onSetLens: (sceneKey: Key) -> Unit,
    onJumpScene: (OutlineRow) -> Unit,
    onSceneMenu: (Key) -> Unit,
) {
    val colors = CivilightTheme.colors
    val type = CivilightTheme.type
    val lensRow = lensScene?.let { k -> rows.firstOrNull { it.sceneKey == k } }
    Column(Modifier.fillMaxWidth()) {
        if (lensRow != null) {
            ListRow(
                title = ScriptCopy.SET_LENS_TO_SCENE,
                subtitle = lensRow.label,
                compact = true,
                leading = { CivilightIcon(IconId.Clock, contentDescription = null, size = 18.dp, tint = colors.acc) },
                onClick = { onSetLens(lensRow.sceneKey) },
            )
            Spacer(Modifier.height(6.dp))
        }
        if (rows.isEmpty()) {
            EmptyBlock(title = ScriptCopy.NO_SCENES, icon = IconId.Outline)
        } else {
            rows.forEach { row ->
                val shape = RoundedCornerShape(14.dp)
                Row(
                    Modifier
                        .fillMaxWidth()
                        .padding(vertical = 4.dp)
                        .clip(shape)
                        .background(colors.tint.copy(alpha = 0.55f))
                        .insetOutline(colors.line, 1.dp, shape)
                        .pressable(onClick = { onJumpScene(row) }, scaleOnPress = false, shape = shape)
                        .padding(start = 14.dp, end = 4.dp, top = 8.dp, bottom = 8.dp),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        CivilightText("${row.label} · ${row.title}", type.itemTitleCompact, color = colors.ink, maxLines = 1)
                        CivilightText(ScriptCopy.outlineStats(row.blocks, row.chars, row.playTime), type.small, color = colors.ink3, maxLines = 1)
                    }
                    CivilightIconButton(
                        IconId.More,
                        ScriptCopy.sceneMenuLabel(row.ordinal),
                        { onSceneMenu(row.sceneKey) },
                        tint = colors.ink2,
                    )
                }
            }
        }
    }
}
