package io.github.lenticualrstone.civilight.feature.script.panel

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import io.github.lenticualrstone.civilight.designsystem.component.Avatar
import io.github.lenticualrstone.civilight.designsystem.component.AvatarSize
import io.github.lenticualrstone.civilight.designsystem.component.CivilightText
import io.github.lenticualrstone.civilight.designsystem.component.EmptyBlock
import io.github.lenticualrstone.civilight.designsystem.component.ListRow
import io.github.lenticualrstone.civilight.designsystem.component.SectionLabel
import io.github.lenticualrstone.civilight.designsystem.icon.IconId
import io.github.lenticualrstone.civilight.designsystem.theme.CivilightTheme
import io.github.lenticualrstone.civilight.feature.script.ScriptCopy
import io.github.lenticualrstone.civilight.feature.script.synergy.SpeakerShare
import io.github.lenticualrstone.civilight.model.Key
import io.github.lenticualrstone.civilight.model.doc.ProjectDoc

/**
 * `화자 포커스` panel tab (0.9.3, moved from its sheet): each speaker's share of this episode's dialogue.
 * Tapping a row makes that character the input bar's speaker, as the sheet did. The host column scrolls.
 */
@Composable
internal fun SpeakerFocusTab(
    doc: ProjectDoc,
    /** Built off the main thread with the panel (`PanelBuild`). */
    stats: List<SpeakerShare>,
    onSelectSpeaker: (Key) -> Unit,
) {
    val colors = CivilightTheme.colors
    val type = CivilightTheme.type
    Column(Modifier.fillMaxWidth()) {
        if (stats.isEmpty()) {
            EmptyBlock(title = ScriptCopy.NO_DIALOGUE, icon = IconId.User)
            return@Column
        }
        SectionLabel(ScriptCopy.SPEAKER_SHARE_SECTION)
        Spacer(Modifier.height(6.dp))
        stats.forEach { share ->
            val ch = share.character
            ListRow(
                title = ch.name,
                subtitle = buildString {
                    append(ScriptCopy.speakerShare(share.lines, share.percent))
                    ch.speechSummary?.takeIf { it.isNotBlank() }?.let { append(" · $it") }
                },
                leading = {
                    Avatar(
                        name = ch.name,
                        size = AvatarSize.List,
                        image = io.github.lenticualrstone.civilight.ui.image.rememberCharacterAvatarPainter(doc, ch.key),
                    )
                },
                trailing = { CivilightText("${share.percent}%", type.small, color = colors.ink3) },
                onClick = { onSelectSpeaker(ch.key) },
            )
        }
    }
}
