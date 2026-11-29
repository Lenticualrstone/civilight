package io.github.lenticualrstone.civilight.feature.library.settings

import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import io.github.lenticualrstone.civilight.designsystem.component.CivilightText
import io.github.lenticualrstone.civilight.designsystem.component.ListRow
import io.github.lenticualrstone.civilight.designsystem.component.RadioRow
import io.github.lenticualrstone.civilight.designsystem.component.RowDivider
import io.github.lenticualrstone.civilight.designsystem.component.SettingsRow
import io.github.lenticualrstone.civilight.designsystem.icon.IconId
import io.github.lenticualrstone.civilight.designsystem.theme.CivilightTheme
import io.github.lenticualrstone.civilight.feature.library.LibraryServices
import io.github.lenticualrstone.civilight.navigation.SettingsHiddenProjects
import io.github.lenticualrstone.civilight.ui.feature.entryViewModel

/**
 * 설정 · 숨기기 (LIB-64, board `HideSettings`; head `설정` / `숨기기`): intro, `다시 잠그는 때`
 * radios, `가리는 곳` switches (the second on and disabled, §6 Q28), `인증` (지문 status, `숨긴 것도
 * 백업`).
 */
@Composable
internal fun HidingSettingsScreen(services: LibraryServices) {
    val deps = services.deps
    val navigator = deps.navigator
    val vm = entryViewModel { SettingsViewModel(services) }
    val ui by vm.hiding.collectAsState()
    val unlock by deps.unlock.state.collectAsState()
    val colors = CivilightTheme.colors
    val type = CivilightTheme.type
    SettingsFrame(title = SettingsCopy.HIDING, smallLine = SettingsCopy.TITLE, onBack = { navigator.pop() }) {
        CivilightText(SettingsCopy.HIDING_INTRO, type.small, color = colors.ink3, modifier = Modifier.padding(bottom = 12.dp))

        SettingsGroupCard {
            SettingsValueRow(
                title = SettingsCopy.HIDDEN_VIEW_TITLE,
                subtitle = SettingsCopy.HIDDEN_VIEW_SUB,
                value = if (unlock.hiddenGroupOpen) "열림" else null,
                leadingIcon = IconId.Lock,
                divider = RowDivider.NONE,
                onClick = { navigator.push(SettingsHiddenProjects) },
            )
            if (unlock.anythingOpen) {
                SettingsRow(
                    title = "다시 잠그기",
                    subtitle = "열려 있는 숨김 항목을 즉시 잠금",
                    leadingIcon = IconId.EyeOff,
                    onClick = { deps.unlock.relockNow() },
                )
            }
        }

        SettingsSection(SettingsCopy.RELOCK_WHEN)
        SettingsGroupCard {
            ui.relock.forEachIndexed { idx, option ->
                RadioRow(
                    title = option.title,
                    selected = option.selected,
                    onClick = { vm.setRelock(option.policy) },
                    subtitle = option.sub,
                    divider = idx > 0,
                )
            }
        }

        SettingsSection(SettingsCopy.SECTION_MASKED)
        SettingsGroupCard {
            SwitchSettingRow(ui.searchResults, leadingIcon = IconId.Search, divider = false, verticalDivider = true, onChange = vm::setSearchResults)
            SwitchSettingRow(ui.widgets, leadingIcon = IconId.Shield, divider = true, verticalDivider = true, onChange = {})
        }

        SettingsSection(SettingsCopy.SECTION_AUTH)
        SettingsGroupCard {
            ListRow(
                title = SettingsCopy.AUTH_BIOMETRIC,
                subtitle = SettingsCopy.AUTH_BIOMETRIC_SUB,
                compact = true,
                divider = RowDivider.NONE,
                trailing = ui.biometricStatus?.let { status -> { CivilightText(status, type.small, color = colors.ink2, maxLines = 1) } },
            )
            SwitchSettingRow(ui.backupHidden, leadingIcon = IconId.Drive, divider = true, verticalDivider = true, onChange = vm::setBackupHidden)
        }
        Spacer(Modifier.height(8.dp))
    }
}
