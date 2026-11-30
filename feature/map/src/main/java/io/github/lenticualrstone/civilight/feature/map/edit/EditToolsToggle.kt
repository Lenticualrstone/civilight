package io.github.lenticualrstone.civilight.feature.map.edit

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import io.github.lenticualrstone.civilight.designsystem.component.CivilightText
import io.github.lenticualrstone.civilight.designsystem.foundation.PressAction
import io.github.lenticualrstone.civilight.designsystem.foundation.insetOutline
import io.github.lenticualrstone.civilight.designsystem.foundation.pressable
import io.github.lenticualrstone.civilight.designsystem.glass.GlassBackground
import io.github.lenticualrstone.civilight.designsystem.glass.GlassSurface
import io.github.lenticualrstone.civilight.designsystem.icon.CivilightIcon
import io.github.lenticualrstone.civilight.designsystem.icon.IconId
import io.github.lenticualrstone.civilight.designsystem.theme.CivilightTheme
import io.github.lenticualrstone.civilight.feature.map.MapCopy

private val Micro500 = TextStyle(fontSize = 11.sp, lineHeight = 14.sp, fontWeight = FontWeight.Medium)

/**
 * The visible `도구` / `접기` toggle beside the map tool bar ([EditToolSplit]): one glass cell the size of a tool
 * cell (52 × 50 inside the bar's 4 dp padding), icon and label, a switch for accessibility.
 */
@Composable
fun EditToolsToggle(open: Boolean, onToggle: (Boolean) -> Unit, modifier: Modifier = Modifier) {
    val colors = CivilightTheme.colors
    val shape = RoundedCornerShape(18.dp)
    val cellShape = RoundedCornerShape(14.dp)
    Box(modifier) {
        GlassBackground(GlassSurface.CHIP, Modifier.matchParentSize(), shape = shape)
        Box(Modifier.insetOutline(colors.line, 1.dp, shape).padding(4.dp)) {
            Column(
                Modifier
                    .pressable(PressAction.Toggle(open, onToggle), role = Role.Switch, shape = cellShape)
                    .size(52.dp, 50.dp)
                    .clip(cellShape),
                verticalArrangement = Arrangement.spacedBy(2.dp, Alignment.CenterVertically),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                CivilightIcon(IconId.Sliders, contentDescription = null, size = 18.dp, tint = colors.ink2)
                CivilightText(if (open) MapCopy.TOOLS_CLOSE else MapCopy.TOOLS_OPEN, CivilightTheme.type.micro.merge(Micro500), color = colors.ink2, maxLines = 1)
            }
        }
    }
}
