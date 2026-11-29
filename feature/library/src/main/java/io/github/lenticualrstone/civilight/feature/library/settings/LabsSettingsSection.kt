package io.github.lenticualrstone.civilight.feature.library.settings

import android.content.Context
import android.content.pm.PackageManager
import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import io.github.lenticualrstone.civilight.designsystem.component.CivilightText
import io.github.lenticualrstone.civilight.designsystem.component.FilterChip
import io.github.lenticualrstone.civilight.designsystem.component.SettingsRow
import io.github.lenticualrstone.civilight.designsystem.component.SwitchRow
import io.github.lenticualrstone.civilight.designsystem.component.TextAction
import io.github.lenticualrstone.civilight.designsystem.foundation.insetOutline
import io.github.lenticualrstone.civilight.designsystem.icon.CivilightIcon
import io.github.lenticualrstone.civilight.designsystem.icon.IconId
import io.github.lenticualrstone.civilight.designsystem.theme.CivilightTheme
import io.github.lenticualrstone.civilight.designsystem.theme.ContentSwap
import io.github.lenticualrstone.civilight.model.app.AppSettings

private enum class LabsTab(val label: String) {
    AESTHETICS(SettingsCopy.LAB_TAB_AESTHETICS),
    MOTION(SettingsCopy.LAB_TAB_MOTION),
    SOUND(SettingsCopy.LAB_TAB_SOUND),
    WORLD(SettingsCopy.LAB_TAB_WORLD),
    AI(SettingsCopy.LAB_TAB_AI),
}

/**
 * (0.8.0) Multi-tab `실험실` hub isolating experimental aesthetics, fluid motion, soundscapes,
 * spatial world tools, and on-device AI/voice options so everyday writing stays calm and uncluttered.
 */
@Composable
internal fun LabsSettingsSection(
    settings: AppSettings,
    vm: SettingsViewModel,
    onOpenRecorder: () -> Unit,
    onOpenTtsModels: () -> Unit = {},
) {
    val colors = CivilightTheme.colors
    val context = LocalContext.current
    val aiCoreReady = remember(context) { isAiCoreInstalled(context) }
    var tabIndex by rememberSaveable { mutableIntStateOf(0) }
    val activeTab = LabsTab.entries.getOrElse(tabIndex) { LabsTab.AESTHETICS }

    val bannerShape = RoundedCornerShape(22.dp)
    Row(
        Modifier
            .fillMaxWidth()
            .padding(top = 4.dp, bottom = 10.dp)
            .clip(bannerShape)
            .background(colors.raise)
            .insetOutline(colors.line, 1.dp, bannerShape)
            .padding(horizontal = 16.dp, vertical = 14.dp),
        horizontalArrangement = Arrangement.spacedBy(10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        CivilightIcon(IconId.Spark, contentDescription = null, size = 18.dp, tint = colors.acc)
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            CivilightText(SettingsCopy.LAB_BANNER_TITLE, CivilightTheme.type.itemTitleCompact, color = colors.ink)
            CivilightText(SettingsCopy.LAB_BANNER_SUB, CivilightTheme.type.small, color = colors.ink3)
        }
        TextAction(SettingsCopy.LAB_RESET, onClick = vm::resetLabs)
    }

    Row(
        Modifier
            .fillMaxWidth()
            .horizontalScroll(rememberScrollState())
            .padding(bottom = 12.dp),
        horizontalArrangement = Arrangement.spacedBy(6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        LabsTab.entries.forEachIndexed { idx, tab ->
            FilterChip(
                label = tab.label,
                selected = idx == tabIndex,
                onClick = { tabIndex = idx },
            )
        }
    }

    ContentSwap(activeTab, label = "labsTab") { tab ->
        Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            when (tab) {
                LabsTab.AESTHETICS -> {
                    SettingsGroupCard {
                        SwitchRow(
                            title = SettingsCopy.SCRIPT_AMBIENT_GLOW,
                            subtitle = SettingsCopy.SCRIPT_AMBIENT_GLOW_SUB,
                            checked = settings.scriptAmbientGlow,
                            onCheckedChange = vm::setScriptAmbientGlow,
                            leadingIcon = IconId.Wave,
                            divider = false,
                            verticalDivider = true,
                        )
                        SwitchRow(
                            title = SettingsCopy.LAB_PAPER_GRAIN,
                            subtitle = SettingsCopy.LAB_PAPER_GRAIN_SUB,
                            checked = settings.labPaperGrain,
                            onCheckedChange = vm::setLabPaperGrain,
                            leadingIcon = IconId.Paper,
                            verticalDivider = true,
                        )
                        SwitchRow(
                            title = SettingsCopy.LAB_LIQUID_GLASS,
                            subtitle = SettingsCopy.LAB_LIQUID_GLASS_SUB,
                            checked = settings.labLiquidGlass,
                            onCheckedChange = vm::setLabLiquidGlass,
                            leadingIcon = IconId.Layers,
                            verticalDivider = true,
                        )
                        SwitchRow(
                            title = SettingsCopy.LAB_INK_REVEAL,
                            subtitle = SettingsCopy.LAB_INK_REVEAL_SUB,
                            checked = settings.labInkReveal,
                            onCheckedChange = vm::setLabInkReveal,
                            leadingIcon = IconId.Brush,
                            verticalDivider = true,
                        )
                        SwitchRow(
                            title = SettingsCopy.LAB_SERIF_TYPO,
                            subtitle = SettingsCopy.LAB_SERIF_TYPO_SUB,
                            checked = settings.labSerifTypography,
                            onCheckedChange = vm::setLabSerifTypography,
                            leadingIcon = IconId.Text,
                            verticalDivider = true,
                        )
                    }
                    SettingsGroupCard {
                        ManuscriptFontPickerBlock(
                            current = settings.manuscriptFont,
                            serifFallback = settings.labSerifTypography,
                            onSelect = vm::setManuscriptFont,
                        )
                    }
                }
                LabsTab.MOTION -> {
                    SettingsGroupCard {
                        SwitchRow(
                            title = SettingsCopy.LAB_FLUID_SPRINGS,
                            subtitle = SettingsCopy.LAB_FLUID_SPRINGS_SUB,
                            checked = settings.labFluidSprings,
                            onCheckedChange = vm::setLabFluidSprings,
                            leadingIcon = IconId.Panel,
                            divider = false,
                            verticalDivider = true,
                        )
                        SwitchRow(
                            title = SettingsCopy.LAB_SCROLL_FEATHER,
                            subtitle = SettingsCopy.LAB_SCROLL_FEATHER_SUB,
                            checked = settings.labScrollFeather,
                            onCheckedChange = vm::setLabScrollFeather,
                            leadingIcon = IconId.Layers,
                            verticalDivider = true,
                        )
                        SwitchRow(
                            title = SettingsCopy.LAB_ROLLING_COUNTERS,
                            subtitle = SettingsCopy.LAB_ROLLING_COUNTERS_SUB,
                            checked = settings.labRollingCounters,
                            onCheckedChange = vm::setLabRollingCounters,
                            leadingIcon = IconId.Sliders,
                            verticalDivider = true,
                        )
                        SwitchRow(
                            title = SettingsCopy.LAB_FOCUS_DIM,
                            subtitle = SettingsCopy.LAB_FOCUS_DIM_SUB,
                            checked = settings.labSentenceFocusDim,
                            onCheckedChange = vm::setLabSentenceFocusDim,
                            leadingIcon = IconId.Eye,
                            verticalDivider = true,
                        )
                        SwitchRow(
                            title = SettingsCopy.LAB_SPRINT_BAR,
                            subtitle = SettingsCopy.LAB_SPRINT_BAR_SUB,
                            checked = settings.labSprintLightBar,
                            onCheckedChange = vm::setLabSprintLightBar,
                            leadingIcon = IconId.Line,
                            verticalDivider = true,
                        )
                        SwitchRow(
                            title = SettingsCopy.LAB_HOLD_DELETE,
                            subtitle = SettingsCopy.LAB_HOLD_DELETE_SUB,
                            checked = settings.labHoldToConfirmDelete,
                            onCheckedChange = vm::setLabHoldToConfirmDelete,
                            leadingIcon = IconId.Trash,
                            verticalDivider = true,
                        )
                        SwitchRow(
                            title = SettingsCopy.LAB_SWIPE_PUSH_DRAWER,
                            subtitle = SettingsCopy.LAB_SWIPE_PUSH_DRAWER_SUB,
                            checked = settings.labSwipePushDrawer,
                            onCheckedChange = vm::setLabSwipePushDrawer,
                            leadingIcon = IconId.Panel,
                            verticalDivider = true,
                        )
                    }
                }
                LabsTab.SOUND -> {
                    SettingsGroupCard {
                        SwitchRow(
                            title = SettingsCopy.LAB_SOUNDSCAPE,
                            subtitle = SettingsCopy.LAB_SOUNDSCAPE_SUB,
                            checked = settings.labSoundscape,
                            onCheckedChange = vm::setLabSoundscape,
                            leadingIcon = IconId.Volume,
                            divider = false,
                            verticalDivider = true,
                        )
                        SwitchRow(
                            title = SettingsCopy.LAB_TYPING_HAPTICS,
                            subtitle = SettingsCopy.LAB_TYPING_HAPTICS_SUB,
                            checked = settings.labTypingHaptics,
                            onCheckedChange = vm::setLabTypingHaptics,
                            leadingIcon = IconId.Spark,
                            verticalDivider = true,
                        )
                        SwitchRow(
                            title = SettingsCopy.TYPEWRITER_SCROLL,
                            subtitle = SettingsCopy.TYPEWRITER_SCROLL_SUB,
                            checked = settings.typewriterScroll,
                            onCheckedChange = vm::setTypewriterScroll,
                            leadingIcon = IconId.Outline,
                            verticalDivider = true,
                        )
                        SwitchRow(
                            title = SettingsCopy.SMART_SPEAKER_SWAP,
                            subtitle = SettingsCopy.SMART_SPEAKER_SWAP_SUB,
                            checked = settings.smartSpeakerSwap,
                            onCheckedChange = vm::setSmartSpeakerSwap,
                            leadingIcon = IconId.User,
                            verticalDivider = true,
                        )
                        SwitchRow(
                            title = SettingsCopy.LIFE_RECORDER_EXP,
                            subtitle = SettingsCopy.LIFE_RECORDER_EXP_SUB,
                            checked = settings.lifeRecorderEnabled,
                            onCheckedChange = vm::setLifeRecorderEnabled,
                            leadingIcon = IconId.Mic,
                            verticalDivider = true,
                        )
                        if (settings.lifeRecorderEnabled) {
                            SettingsRow(title = SettingsCopy.RECORDER, leadingIcon = IconId.Mic, onClick = onOpenRecorder)
                        }
                    }
                }
                LabsTab.WORLD -> {
                    SettingsGroupCard {
                        SwitchRow(
                            title = SettingsCopy.LAB_CONSTELLATION,
                            subtitle = SettingsCopy.LAB_CONSTELLATION_SUB,
                            checked = settings.labConstellationGraph,
                            onCheckedChange = vm::setLabConstellationGraph,
                            leadingIcon = IconId.Graph,
                            divider = false,
                            verticalDivider = true,
                        )
                        SwitchRow(
                            title = SettingsCopy.LAB_HERALDRY,
                            subtitle = SettingsCopy.LAB_HERALDRY_SUB,
                            checked = settings.labProceduralHeraldry,
                            onCheckedChange = vm::setLabProceduralHeraldry,
                            leadingIcon = IconId.Shield,
                            verticalDivider = true,
                        )
                        SwitchRow(
                            title = SettingsCopy.LAB_GLOBE,
                            subtitle = SettingsCopy.LAB_GLOBE_SUB,
                            checked = settings.labGlobeProjection,
                            onCheckedChange = vm::setLabGlobeProjection,
                            leadingIcon = IconId.Map,
                            verticalDivider = true,
                        )
                        SwitchRow(
                            title = SettingsCopy.LAB_TWO_PAGE,
                            subtitle = SettingsCopy.LAB_TWO_PAGE_SUB,
                            checked = settings.labTwoPageSpread,
                            onCheckedChange = vm::setLabTwoPageSpread,
                            leadingIcon = IconId.Book,
                            verticalDivider = true,
                        )
                    }
                }
                LabsTab.AI -> {
                    SettingsGroupCard {
                        SwitchRow(
                            title = SettingsCopy.LAB_GEMINI_NANO,
                            subtitle = if (aiCoreReady) SettingsCopy.LAB_GEMINI_NANO_READY else SettingsCopy.LAB_GEMINI_NANO_UNAVAILABLE,
                            checked = settings.labGeminiNanoAssist,
                            onCheckedChange = vm::setLabGeminiNanoAssist,
                            leadingIcon = IconId.Spark,
                            divider = false,
                            verticalDivider = true,
                        )
                        SwitchRow(
                            title = SettingsCopy.LAB_OFFLINE_TTS,
                            subtitle = SettingsCopy.LAB_OFFLINE_TTS_SUB,
                            checked = settings.labOfflineVoiceTts,
                            onCheckedChange = vm::setLabOfflineVoiceTts,
                            leadingIcon = IconId.Volume,
                            verticalDivider = true,
                        )
                        SettingsRow(
                            title = "AI · 음성 모델 관리",
                            subtitle = "Supertonic 다화자 TTS · 무검열 원고/일러스트 분석 팩 다운로드 및 삭제",
                            leadingIcon = IconId.Sliders,
                            onClick = onOpenTtsModels,
                        )
                    }
                }
            }
            Spacer(Modifier.height(4.dp))
        }
    }
}

private fun isAiCoreInstalled(context: Context): Boolean = runCatching {
    @Suppress("DEPRECATION")
    context.packageManager.getPackageInfo("com.google.android.aicore", PackageManager.GET_META_DATA)
    true
}.getOrDefault(false)

/** (0.8.1) 5-preset bundled Korean literary font selector with live specimen preview. */
@Composable
internal fun ManuscriptFontPickerBlock(
    current: io.github.lenticualrstone.civilight.model.app.ManuscriptFont,
    serifFallback: Boolean,
    onSelect: (io.github.lenticualrstone.civilight.model.app.ManuscriptFont) -> Unit,
) {
    val colors = CivilightTheme.colors
    val type = CivilightTheme.type
    val fonts = listOf(
        io.github.lenticualrstone.civilight.model.app.ManuscriptFont.SYSTEM to SettingsCopy.FONT_SYSTEM,
        io.github.lenticualrstone.civilight.model.app.ManuscriptFont.RIDI_BATANG to SettingsCopy.FONT_RIDI,
        io.github.lenticualrstone.civilight.model.app.ManuscriptFont.MARU_BURI to SettingsCopy.FONT_MARU,
        io.github.lenticualrstone.civilight.model.app.ManuscriptFont.GOWUN_BATANG to SettingsCopy.FONT_GOWUN,
        io.github.lenticualrstone.civilight.model.app.ManuscriptFont.PRETENDARD to SettingsCopy.FONT_PRETENDARD,
    )
    val previewStyle = when (current) {
        io.github.lenticualrstone.civilight.model.app.ManuscriptFont.SYSTEM ->
            io.github.lenticualrstone.civilight.designsystem.theme.ManuscriptFontStyle.SYSTEM
        io.github.lenticualrstone.civilight.model.app.ManuscriptFont.RIDI_BATANG ->
            io.github.lenticualrstone.civilight.designsystem.theme.ManuscriptFontStyle.RIDI_BATANG
        io.github.lenticualrstone.civilight.model.app.ManuscriptFont.MARU_BURI ->
            io.github.lenticualrstone.civilight.designsystem.theme.ManuscriptFontStyle.MARU_BURI
        io.github.lenticualrstone.civilight.model.app.ManuscriptFont.GOWUN_BATANG ->
            io.github.lenticualrstone.civilight.designsystem.theme.ManuscriptFontStyle.GOWUN_BATANG
        io.github.lenticualrstone.civilight.model.app.ManuscriptFont.PRETENDARD ->
            io.github.lenticualrstone.civilight.designsystem.theme.ManuscriptFontStyle.PRETENDARD
    }
    val resolvedFamily = io.github.lenticualrstone.civilight.designsystem.theme.CivilightFonts.resolveManuscript(previewStyle, serifFallback)

    Column(
        Modifier
            .fillMaxWidth()
            .padding(vertical = 10.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
            CivilightIcon(IconId.Text, contentDescription = null, size = 18.dp, tint = colors.ink2)
            Column(Modifier.weight(1f)) {
                CivilightText(SettingsCopy.MANUSCRIPT_FONT, type.itemTitleCompact, color = colors.ink)
                CivilightText(SettingsCopy.MANUSCRIPT_FONT_SUB, type.small, color = colors.ink3)
            }
        }
        Row(
            Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
            horizontalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            fonts.forEach { (preset, label) ->
                FilterChip(
                    label = label,
                    selected = current == preset,
                    onClick = { onSelect(preset) },
                )
            }
        }
        val previewShape = RoundedCornerShape(12.dp)
        Box(
            Modifier
                .fillMaxWidth()
                .clip(previewShape)
                .background(colors.tint)
                .insetOutline(colors.line, 1.dp, previewShape)
                .padding(horizontal = 14.dp, vertical = 12.dp),
        ) {
            CivilightText(
                SettingsCopy.FONT_PREVIEW,
                type.body.copy(fontFamily = resolvedFamily ?: type.body.fontFamily),
                color = colors.ink,
            )
        }
    }
}
