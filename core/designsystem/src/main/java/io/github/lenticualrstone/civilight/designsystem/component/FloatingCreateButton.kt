package io.github.lenticualrstone.civilight.designsystem.component

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import io.github.lenticualrstone.civilight.designsystem.foundation.PressAction
import io.github.lenticualrstone.civilight.designsystem.foundation.insetOutline
import io.github.lenticualrstone.civilight.designsystem.foundation.pressable
import io.github.lenticualrstone.civilight.designsystem.foundation.tokenShadow
import io.github.lenticualrstone.civilight.designsystem.icon.CivilightIcon
import io.github.lenticualrstone.civilight.designsystem.icon.IconId
import io.github.lenticualrstone.civilight.designsystem.theme.CivilightTheme

/**
 * (0.7.4) SNS-style bottom-right floating `+` action button shared across list hubs (`세계`, `인물`).
 * Uses Civilight's editorial primary/accent surface with tactile press feedback and soft token shadow.
 */
@Composable
fun FloatingCreateButton(
    contentDescription: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val colors = CivilightTheme.colors
    val shape = CircleShape
    Box(
        modifier = modifier
            .size(56.dp)
            .tokenShadow(shape, CivilightTheme.elevation.popover(colors))
            .clip(shape)
            .background(colors.pri)
            .insetOutline(colors.edge, 1.dp, shape)
            .pressable(PressAction.Click(onClick), role = Role.Button, shape = shape)
            .semantics { this.contentDescription = contentDescription },
        contentAlignment = Alignment.Center,
    ) {
        CivilightIcon(
            id = IconId.Plus,
            contentDescription = null,
            size = 24.dp,
            tint = colors.onpri,
        )
    }
}
