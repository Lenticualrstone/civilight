@file:OptIn(androidx.compose.material3.ExperimentalMaterial3Api::class)

package io.github.lenticualrstone.civilight.feature.library.projectsettings

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import io.github.lenticualrstone.civilight.designsystem.component.ButtonVariant
import io.github.lenticualrstone.civilight.designsystem.component.CivilightButton
import io.github.lenticualrstone.civilight.designsystem.component.CivilightIconButton
import io.github.lenticualrstone.civilight.designsystem.component.CivilightSwitch
import io.github.lenticualrstone.civilight.designsystem.component.CivilightText
import io.github.lenticualrstone.civilight.designsystem.component.CivilightTextField
import io.github.lenticualrstone.civilight.designsystem.component.DISABLED_ALPHA
import io.github.lenticualrstone.civilight.designsystem.component.IconAction
import io.github.lenticualrstone.civilight.designsystem.component.RatingBadge
import io.github.lenticualrstone.civilight.designsystem.component.SectionLabel
import io.github.lenticualrstone.civilight.designsystem.component.SheetActions
import io.github.lenticualrstone.civilight.designsystem.component.SheetHeader
import io.github.lenticualrstone.civilight.designsystem.component.SwitchRow
import io.github.lenticualrstone.civilight.designsystem.foundation.PressAction
import io.github.lenticualrstone.civilight.designsystem.foundation.endHairline
import io.github.lenticualrstone.civilight.designsystem.foundation.insetOutline
import io.github.lenticualrstone.civilight.designsystem.foundation.pressable
import io.github.lenticualrstone.civilight.designsystem.foundation.readingMeasure
import io.github.lenticualrstone.civilight.designsystem.foundation.topHairline
import io.github.lenticualrstone.civilight.designsystem.icon.CivilightIcon
import io.github.lenticualrstone.civilight.designsystem.icon.IconId
import io.github.lenticualrstone.civilight.designsystem.text.DecoratedText
import io.github.lenticualrstone.civilight.designsystem.theme.CivilightTheme
import io.github.lenticualrstone.civilight.designsystem.theme.ContentSwap
import io.github.lenticualrstone.civilight.domain.library.rating.Protection
import io.github.lenticualrstone.civilight.domain.library.rating.ProtectionSettingRow
import io.github.lenticualrstone.civilight.domain.library.rating.RatingLabels
import io.github.lenticualrstone.civilight.feature.library.LibraryServices
import io.github.lenticualrstone.civilight.feature.library.common.sheetBody
import io.github.lenticualrstone.civilight.feature.library.newproject.NewProjectCopy
import io.github.lenticualrstone.civilight.feature.library.rating.RatingPickContent
import io.github.lenticualrstone.civilight.feature.library.rating.RatingPickSheet
import io.github.lenticualrstone.civilight.feature.library.settings.SettingsValueRow
import io.github.lenticualrstone.civilight.feature.library.shelf.RenameContent
import io.github.lenticualrstone.civilight.feature.library.shelf.RenameSheet
import io.github.lenticualrstone.civilight.feature.library.shelf.ShelfCopy
import io.github.lenticualrstone.civilight.model.Key
import io.github.lenticualrstone.civilight.model.asset.ImageOwnerKind
import io.github.lenticualrstone.civilight.model.asset.ImageSlot
import io.github.lenticualrstone.civilight.model.cast.EntityKind
import io.github.lenticualrstone.civilight.navigation.AffiliationBasisSettings
import io.github.lenticualrstone.civilight.navigation.DayBandSettings
import io.github.lenticualrstone.civilight.navigation.ExportSheet
import io.github.lenticualrstone.civilight.navigation.FieldSettings as FieldSettingsRoute
import io.github.lenticualrstone.civilight.navigation.ImagePickSheet
import io.github.lenticualrstone.civilight.navigation.ProjectSettings
import io.github.lenticualrstone.civilight.navigation.RelationKindSettings
import io.github.lenticualrstone.civilight.navigation.Route
import io.github.lenticualrstone.civilight.navigation.SceneNotationSettings
import io.github.lenticualrstone.civilight.navigation.ScriptFieldSettings
import io.github.lenticualrstone.civilight.navigation.SheetKey
import io.github.lenticualrstone.civilight.navigation.StructureLevels
import io.github.lenticualrstone.civilight.navigation.TagSettings
import io.github.lenticualrstone.civilight.navigation.TransitionTextSettings
import io.github.lenticualrstone.civilight.navigation.Trash
import io.github.lenticualrstone.civilight.navigation.TravelModes
import io.github.lenticualrstone.civilight.navigation.WorldCalendar
import io.github.lenticualrstone.civilight.ui.feature.SheetScope
import io.github.lenticualrstone.civilight.ui.feature.entryViewModel
import io.github.lenticualrstone.civilight.ui.scaffold.BACK_LABEL
import io.github.lenticualrstone.civilight.ui.scaffold.CivilightScreen
import io.github.lenticualrstone.civilight.ui.scaffold.rememberSheetHost
import io.github.lenticualrstone.civilight.ui.theme.ThemeBridge
import io.github.lenticualrstone.civilight.ui.window.LocalWindowLayout
import kotlinx.serialization.Serializable

@Serializable
internal data class ProjectOneLinerSheet(val projectKey: Key) : SheetKey

private enum class ProjectSettingsCategory(
    val title: String,
    val subtitle: String,
    val icon: IconId,
) {
    OVERVIEW("작품 · 표지 · 등급", "이름 · 한 줄 소개 · 표지 · 수위 등급", IconId.Book),
    STRUCTURE("구조 · 세계 시간", "단계 이름 · 달력 · 때 표기 · 이동 수단", IconId.Clock),
    ATTRIBUTES("속성 · 인물 · 세계", "인물 · 장소 · 용어 · 국가/세력 · 사건 항목", IconId.Sliders),
    SCRIPT_AI("원고 · 게임", "게임 도구 · 보이스 ID · 전환 문구", IconId.Spark),
    SECURITY("보안 · 백업 · 관리", "숨기기 · 캡처 보호 · 내보내기 · 휴지통", IconId.Shield),
}

/**
 * (0.9.1) Overhauled Project Settings (`프로젝트 설정`):
 * - Harmonized `26 dp` grouped-card layout on Cover + 2-pane category master-detail on Unfolded / Wide screens.
 * - Full control over Project Name, One-Liner, Cover Image, Content Rating (`전체 · 15세 · R-18`),
 *   5-kind Custom Attributes (`인물 · 장소 · 용어 · 국가/세력 · 사건`), Structure/Time, Script/Game/AI tools,
 *   and Privacy/Backup/Trash management.
 */
@Composable
internal fun ProjectSettingsScreen(route: ProjectSettings, services: LibraryServices) {
    val deps = services.deps
    val vm = entryViewModel { ProjectSettingsViewModel(route.projectKey, services) }
    val ui by vm.ui.collectAsState()
    val sheets = rememberSheetHost()
    val inner = LocalWindowLayout.current.isInner
    var selectedCategory by rememberSaveable { mutableStateOf(ProjectSettingsCategory.OVERVIEW) }
    val current = ui

    CivilightScreen(
        title = ProjectSettingsCopy.TITLE,
        smallLine = current?.projectName,
        back = IconAction(BACK_LABEL) { deps.navigator.pop() },
        sheets = sheets,
        localSheets = { key ->
            val snapshot = current ?: return@CivilightScreen null
            when (key) {
                is RenameSheet -> sheetBody {
                    RenameContent(snapshot.projectName) { vm.renameProject(it) }
                }
                is ProjectOneLinerSheet -> sheetBody {
                    OneLinerProjectContent(snapshot.oneLiner) { vm.updateOneLiner(it) }
                }
                is RatingPickSheet -> sheetBody {
                    RatingPickContent(route.projectKey, snapshot.protection.rating)
                }
                else -> null
            }
        },
    ) { padding ->
        ContentSwap(current != null, Modifier.fillMaxSize(), label = "projectSettings") { ready ->
            val shown = current
            if (!ready || shown == null) return@ContentSwap

            val enabled = !shown.readOnly
            val openTarget: (ProjectSettingsTarget) -> Unit = { target ->
                deps.navigator.push(routeOf(target, route.projectKey))
            }
            val openFieldKind: (EntityKind) -> Unit = { kind ->
                deps.navigator.push(FieldSettingsRoute(route.projectKey, kind))
            }
            val openRename = {
                if (enabled) sheets.open(RenameSheet(route.projectKey))
            }
            val openOneLiner = {
                if (enabled) sheets.open(ProjectOneLinerSheet(route.projectKey))
            }
            var showBiomePicker by androidx.compose.runtime.remember { mutableStateOf(false) }
            val openCover = {
                if (enabled) {
                    sheets.open(ImagePickSheet(route.projectKey, ImageOwnerKind.PROJECT, route.projectKey, ImageSlot.PROJECT_COVER))
                }
            }
            val openBiome3d = {
                if (enabled) showBiomePicker = true
            }
            if (showBiomePicker) {
                androidx.compose.material3.ModalBottomSheet(
                    onDismissRequest = { showBiomePicker = false },
                ) {
                    io.github.lenticualrstone.civilight.unity.BiomePickerContent(
                        selectedBiomeId = shown.biome3dKey,
                        onSelect = { key ->
                            vm.updateBiome3d(key)
                            showBiomePicker = false
                        },
                        modifier = Modifier.fillMaxHeight(0.72f),
                    )
                }
            }
            val openRating = {
                if (enabled) sheets.open(RatingPickSheet(route.projectKey))
            }
            val openExport = {
                if (enabled) sheets.open(ExportSheet(route.projectKey))
            }

            if (inner) {
                // Unfolded 2-Pane Master-Detail Layout
                Row(
                    Modifier
                        .fillMaxSize()
                        .padding(
                            top = padding.calculateTopPadding(),
                            bottom = padding.calculateBottomPadding(),
                        ),
                ) {
                    Column(
                        Modifier
                            .width(268.dp)
                            .fillMaxHeight()
                            .endHairline(CivilightTheme.colors.line)
                            .verticalScroll(rememberScrollState())
                            .padding(horizontal = 16.dp, vertical = 14.dp),
                        verticalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        ProjectSummaryCard(
                            ui = shown,
                            enabled = enabled,
                            onRename = openRename,
                            onOneLiner = openOneLiner,
                            onRating = openRating,
                        )
                        Spacer(Modifier.height(4.dp))
                        ProjectSettingsCategory.entries.forEach { cat ->
                            CategoryRailRow(
                                category = cat,
                                selected = selectedCategory == cat,
                                onClick = { selectedCategory = cat },
                            )
                        }
                    }

                    Box(
                        Modifier
                            .weight(1f)
                            .fillMaxHeight(),
                        contentAlignment = Alignment.TopCenter,
                    ) {
                        Column(
                            Modifier
                                .readingMeasure()
                                .fillMaxWidth()
                                .verticalScroll(rememberScrollState())
                                .padding(horizontal = 24.dp, vertical = 16.dp),
                            verticalArrangement = Arrangement.spacedBy(16.dp),
                        ) {
                            when (selectedCategory) {
                                ProjectSettingsCategory.OVERVIEW -> OverviewCategoryCards(
                                    ui = shown,
                                    enabled = enabled,
                                    onRename = openRename,
                                    onOneLiner = openOneLiner,
                                    onCover = openCover,
                                    onBiome3d = openBiome3d,
                                    onRating = openRating,
                                )
                                ProjectSettingsCategory.STRUCTURE -> StructureCategoryCards(
                                    ui = shown,
                                    enabled = enabled,
                                    onOpen = openTarget,
                                )
                                ProjectSettingsCategory.ATTRIBUTES -> AttributesCategoryCards(
                                    ui = shown,
                                    enabled = enabled,
                                    onOpen = openTarget,
                                    onOpenFieldKind = openFieldKind,
                                    onSwitch = vm::scriptSwitch,
                                )
                                ProjectSettingsCategory.SCRIPT_AI -> ScriptAiCategoryCards(
                                    ui = shown,
                                    enabled = enabled,
                                    onSwitch = vm::scriptSwitch,
                                    onOpen = openTarget,
                                )
                                ProjectSettingsCategory.SECURITY -> SecurityCategoryCards(
                                    ui = shown,
                                    enabled = enabled,
                                    onProtectionSwitch = vm::switch,
                                    onExport = openExport,
                                    onOpenTrash = { deps.navigator.push(Trash()) },
                                )
                            }
                        }
                    }
                }
            } else {
                // Cover / Compact Grouped Card Scroll Layout
                Box(Modifier.fillMaxSize(), contentAlignment = Alignment.TopCenter) {
                    Column(
                        Modifier
                            .readingMeasure()
                            .fillMaxWidth()
                            .verticalScroll(rememberScrollState())
                            .padding(
                                start = 18.dp,
                                end = 18.dp,
                                top = padding.calculateTopPadding() + 10.dp,
                                bottom = padding.calculateBottomPadding() + 28.dp,
                            ),
                        verticalArrangement = Arrangement.spacedBy(18.dp),
                    ) {
                        ProjectSummaryCard(
                            ui = shown,
                            enabled = enabled,
                            onRename = openRename,
                            onOneLiner = openOneLiner,
                            onRating = openRating,
                        )
                        OverviewCategoryCards(
                            ui = shown,
                            enabled = enabled,
                            onRename = openRename,
                            onOneLiner = openOneLiner,
                            onCover = openCover,
                            onBiome3d = openBiome3d,
                            onRating = openRating,
                        )
                        StructureCategoryCards(
                            ui = shown,
                            enabled = enabled,
                            onOpen = openTarget,
                        )
                        AttributesCategoryCards(
                            ui = shown,
                            enabled = enabled,
                            onOpen = openTarget,
                            onOpenFieldKind = openFieldKind,
                            onSwitch = vm::scriptSwitch,
                        )
                        ScriptAiCategoryCards(
                            ui = shown,
                            enabled = enabled,
                            onSwitch = vm::scriptSwitch,
                            onOpen = openTarget,
                        )
                        SecurityCategoryCards(
                            ui = shown,
                            enabled = enabled,
                            onProtectionSwitch = vm::switch,
                            onExport = openExport,
                            onOpenTrash = { deps.navigator.push(Trash()) },
                        )
                    }
                }
            }
        }
    }
}

/** The route each `… ›` row opens (the owners' screens). */
internal fun routeOf(target: ProjectSettingsTarget, projectKey: Key): Route = when (target) {
    ProjectSettingsTarget.LEVELS -> StructureLevels(projectKey)
    ProjectSettingsTarget.WORLD_TIME -> WorldCalendar(projectKey)
    ProjectSettingsTarget.NOTATION -> SceneNotationSettings(projectKey)
    ProjectSettingsTarget.TRAVEL -> TravelModes(projectKey)
    ProjectSettingsTarget.DAY_BANDS -> DayBandSettings(projectKey)
    ProjectSettingsTarget.FIELDS -> FieldSettingsRoute(projectKey)
    ProjectSettingsTarget.RELATION_KINDS -> RelationKindSettings(projectKey)
    ProjectSettingsTarget.VOICE_FORMAT -> ScriptFieldSettings(projectKey)
    ProjectSettingsTarget.TRANSITION -> TransitionTextSettings(projectKey)
    ProjectSettingsTarget.TAGS -> TagSettings(projectKey)
    ProjectSettingsTarget.AFFILIATION_BASIS -> AffiliationBasisSettings(projectKey)
    ProjectSettingsTarget.TERM_CATEGORIES -> io.github.lenticualrstone.civilight.navigation.TermCategorySettings(projectKey)
}

@Composable
private fun ProjectSummaryCard(
    ui: ProjectSettingsUi,
    enabled: Boolean,
    onRename: () -> Unit,
    onOneLiner: () -> Unit,
    onRating: () -> Unit,
) {
    val colors = CivilightTheme.colors
    val type = CivilightTheme.type
    val shape = RoundedCornerShape(24.dp)
    Column(
        Modifier
            .fillMaxWidth()
            .clip(shape)
            .background(colors.raise)
            .insetOutline(colors.line, 1.dp, shape)
            .padding(18.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Row(
            Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            CivilightText(
                ui.projectName,
                type.title,
                Modifier.weight(1f),
                color = colors.ink,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            if (enabled) {
                CivilightIconButton(
                    icon = IconId.Pencil,
                    contentDescription = ShelfCopy.RENAME_TITLE,
                    onClick = onRename,
                    tint = colors.ink2,
                )
            }
        }

        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Box(
                if (enabled) {
                    Modifier.pressable(onClick = onRating, role = Role.Button, onClickLabel = "수위 등급")
                } else {
                    Modifier
                },
            ) {
                RatingBadge(ThemeBridge.rating(ui.protection.rating))
            }
            val meta = listOf(ui.countsSummary).filter { it.isNotBlank() }.joinToString(" · ")
            if (meta.isNotEmpty()) {
                CivilightText(meta, type.small, color = colors.ink3, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        }

        Box(
            Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(12.dp))
                .background(colors.bg)
                .then(
                    if (enabled) {
                        Modifier.pressable(onClick = onOneLiner, role = Role.Button, onClickLabel = NewProjectCopy.ONE_LINER)
                    } else {
                        Modifier
                    },
                )
                .padding(horizontal = 12.dp, vertical = 9.dp),
        ) {
            CivilightText(
                ui.oneLiner.ifBlank { if (enabled) "한 줄 소개 추가..." else "한 줄 소개 없음" },
                type.small,
                color = if (ui.oneLiner.isBlank()) colors.ink3 else colors.ink2,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

@Composable
private fun CategoryRailRow(
    category: ProjectSettingsCategory,
    selected: Boolean,
    onClick: () -> Unit,
) {
    val colors = CivilightTheme.colors
    val type = CivilightTheme.type
    val shape = RoundedCornerShape(16.dp)
    Row(
        Modifier
            .fillMaxWidth()
            .clip(shape)
            .background(if (selected) colors.sel else colors.bg)
            .pressable(PressAction.Click(onClick), role = Role.Tab, shape = shape, scaleOnPress = false)
            .padding(horizontal = 12.dp, vertical = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        CivilightIcon(
            category.icon,
            contentDescription = null,
            size = 18.dp,
            tint = if (selected) colors.acc else colors.ink2,
        )
        Column(Modifier.weight(1f)) {
            CivilightText(
                category.title,
                type.itemTitleCompact.copy(fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Medium),
                color = if (selected) colors.acc else colors.ink,
                maxLines = 1,
            )
            CivilightText(
                category.subtitle,
                type.micro,
                color = colors.ink3,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

@Composable
private fun SettingsGroupCard(
    title: String,
    icon: IconId? = null,
    content: @Composable ColumnScope.() -> Unit,
) {
    val colors = CivilightTheme.colors
    val shape = RoundedCornerShape(26.dp)
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Row(
            Modifier.padding(horizontal = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            if (icon != null) {
                CivilightIcon(icon, contentDescription = null, size = 15.dp, tint = colors.ink3)
            }
            SectionLabel(title)
        }
        Column(
            Modifier
                .fillMaxWidth()
                .clip(shape)
                .background(colors.raise)
                .insetOutline(colors.line, 1.dp, shape)
                .padding(horizontal = 18.dp, vertical = 4.dp),
            content = content,
        )
    }
}

@Composable
private fun OverviewCategoryCards(
    ui: ProjectSettingsUi,
    enabled: Boolean,
    onRename: () -> Unit,
    onOneLiner: () -> Unit,
    onCover: () -> Unit,
    onBiome3d: () -> Unit,
    onRating: () -> Unit,
) {
    SettingsGroupCard(title = "작품 기본 정보 · 표지 · 등급", icon = IconId.Book) {
        Box(Modifier.alpha(if (enabled) 1f else DISABLED_ALPHA)) {
            SettingsValueRow(
                title = "프로젝트 이름",
                onClick = onRename,
                value = ProjectSettingsCopy.CHANGE,
                subtitle = ui.projectName,
            )
        }
        Box(Modifier.alpha(if (enabled) 1f else DISABLED_ALPHA)) {
            SettingsValueRow(
                title = "한 줄 소개",
                onClick = onOneLiner,
                value = ProjectSettingsCopy.CHANGE,
                subtitle = ui.oneLiner.ifBlank { "없음" },
            )
        }
        Box(Modifier.alpha(if (enabled) 1f else DISABLED_ALPHA)) {
            SettingsValueRow(
                title = ui.cover.title,
                onClick = onCover,
                value = ui.cover.value,
                subtitle = ui.cover.sub,
            )
        }
        Box(Modifier.alpha(if (enabled) 1f else DISABLED_ALPHA)) {
            val biomeLabel = io.github.lenticualrstone.civilight.unity.BiomeCatalog.find(ui.biome3dKey)?.label
            SettingsValueRow(
                title = "3D 풍경 블록",
                onClick = onBiome3d,
                value = biomeLabel ?: "사용 안 함",
                subtitle = if (biomeLabel != null) "서재 가로 스와이프에 3D 블록 표시" else "32종 Unity URP 풍경 블록 중 선택",
            )
        }
        Box(Modifier.alpha(if (enabled) 1f else DISABLED_ALPHA)) {
            SettingsValueRow(
                title = "수위 등급",
                onClick = onRating,
                value = RatingLabels.badge(ui.protection.rating),
                subtitle = RatingLabels.menuSub(ui.protection.rating),
            )
        }
    }
}

@Composable
private fun StructureCategoryCards(
    ui: ProjectSettingsUi,
    enabled: Boolean,
    onOpen: (ProjectSettingsTarget) -> Unit,
) {
    SettingsGroupCard(title = ProjectSettingsCopy.SECTION_STRUCTURE, icon = IconId.Clock) {
        ui.structure.forEach { row -> LinkRow(row, enabled, onOpen) }
    }
}

@Composable
private fun AttributesCategoryCards(
    ui: ProjectSettingsUi,
    enabled: Boolean,
    onOpen: (ProjectSettingsTarget) -> Unit,
    onOpenFieldKind: (EntityKind) -> Unit,
    onSwitch: (ScriptSwitch, Boolean) -> Unit,
) {
    SettingsGroupCard(title = "사용자 지정 속성 · 항목 구성", icon = IconId.Sliders) {
        ui.cast.firstOrNull { it.target == ProjectSettingsTarget.FIELDS }?.let { fieldsRow ->
            LinkRow(fieldsRow, enabled, onOpen)
        }
        KindFieldRow(
            title = "장소 항목",
            subtitle = "장소 카드 사용자 지정 속성 · ${ui.kindFieldCounts[EntityKind.PLACE] ?: 0}개",
            enabled = enabled,
            onClick = { onOpenFieldKind(EntityKind.PLACE) },
        )
        KindFieldRow(
            title = "용어 항목",
            subtitle = "용어 카드 사용자 지정 속성 · ${ui.kindFieldCounts[EntityKind.TERM] ?: 0}개",
            enabled = enabled,
            onClick = { onOpenFieldKind(EntityKind.TERM) },
        )
        KindFieldRow(
            title = "국가 · 세력 항목",
            subtitle = "공통 속성 풀 ${ui.kindFieldCounts[EntityKind.FACTION] ?: 0}개 · 페이지별 토글 지원",
            enabled = enabled,
            onClick = { onOpenFieldKind(EntityKind.FACTION) },
        )
        KindFieldRow(
            title = "사건 항목",
            subtitle = "공통 속성 풀 ${ui.kindFieldCounts[EntityKind.EVENT] ?: 0}개 · 페이지별 토글 지원",
            enabled = enabled,
            onClick = { onOpenFieldKind(EntityKind.EVENT) },
        )
    }

    SettingsGroupCard(title = "${ProjectSettingsCopy.SECTION_CAST} · ${ProjectSettingsCopy.SECTION_WORLD}", icon = IconId.User) {
        ui.cast.filter { it.target != ProjectSettingsTarget.FIELDS }.forEach { row ->
            LinkRow(row, enabled, onOpen)
        }
        ui.world.forEach { row -> ProjectSwitch(row, enabled, onSwitch) }
    }
}

@Composable
private fun KindFieldRow(
    title: String,
    subtitle: String,
    enabled: Boolean,
    onClick: () -> Unit,
) {
    Box(Modifier.alpha(if (enabled) 1f else DISABLED_ALPHA)) {
        SettingsValueRow(
            title = title,
            onClick = { if (enabled) onClick() },
            value = "구성",
            subtitle = subtitle,
        )
    }
}

@Composable
private fun ScriptAiCategoryCards(
    ui: ProjectSettingsUi,
    enabled: Boolean,
    onSwitch: (ScriptSwitch, Boolean) -> Unit,
    onOpen: (ProjectSettingsTarget) -> Unit,
) {
    SettingsGroupCard(title = ProjectSettingsCopy.SECTION_SCRIPT, icon = IconId.Edit) {
        ui.script.switches.forEach { row -> ProjectSwitch(row, enabled, onSwitch) }
        ui.script.links.forEach { row -> LinkRow(row, enabled, onOpen) }
    }
}

@Composable
private fun SecurityCategoryCards(
    ui: ProjectSettingsUi,
    enabled: Boolean,
    onProtectionSwitch: (Protection, Boolean) -> Unit,
    onExport: () -> Unit,
    onOpenTrash: () -> Unit,
) {
    SettingsGroupCard(title = ProjectSettingsCopy.SECTION_PROTECTION, icon = IconId.Shield) {
        ui.protection.rows.forEach { row ->
            ProtectionSwitchRow(row, enabled) { on -> onProtectionSwitch(row.protection, on) }
        }
    }
    SettingsGroupCard(title = "백업 · 내보내기 · 복원", icon = IconId.Download) {
        Box(Modifier.alpha(if (enabled) 1f else DISABLED_ALPHA)) {
            SettingsValueRow(
                title = "백업 · 내보내기",
                onClick = onExport,
                value = "열기",
                subtitle = "Google Drive · 프로젝트 패키지 · 원고 파일 내보내기",
            )
        }
        SettingsValueRow(
            title = "휴지통",
            onClick = onOpenTrash,
            value = "열기",
            subtitle = "지운 씬 · 인물 · 세계 항목 확인 및 되살리기",
        )
    }
}

@Composable
private fun LinkRow(row: ProjectLinkRow, enabled: Boolean, onOpen: (ProjectSettingsTarget) -> Unit) {
    Box(Modifier.alpha(if (enabled) 1f else DISABLED_ALPHA)) {
        SettingsValueRow(title = row.title, onClick = { if (enabled) onOpen(row.target) }, value = row.value, subtitle = row.sub)
    }
}

@Composable
private fun ProjectSwitch(row: ProjectSwitchRow, enabled: Boolean, onSwitch: (ScriptSwitch, Boolean) -> Unit) {
    SwitchRow(title = row.title, checked = row.on, onCheckedChange = { on -> onSwitch(row.switch, on) }, subtitle = row.sub, enabled = enabled)
}

@Composable
private fun ProtectionSwitchRow(row: ProtectionSettingRow, enabled: Boolean, onChange: (Boolean) -> Unit) {
    val colors = CivilightTheme.colors
    val type = CivilightTheme.type
    Row(
        Modifier
            .fillMaxWidth()
            .alpha(if (enabled) 1f else DISABLED_ALPHA)
            .topHairline(colors.line)
            .pressable(PressAction.Toggle(row.on, onChange), enabled = enabled, role = Role.Switch, scaleOnPress = false)
            .heightIn(min = 44.dp)
            .padding(vertical = 12.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(Modifier.weight(1f)) {
            CivilightText(row.title, type.itemTitleCompact, color = colors.ink)
            val sub = buildAnnotatedString {
                append(row.sub)
                row.differsMarker?.let { marker ->
                    append(" · ")
                    withStyle(SpanStyle(color = colors.acc)) { append(marker) }
                }
            }
            DecoratedText(sub, type.small, color = colors.ink3)
        }
        CivilightSwitch(row.on, onCheckedChange = null)
    }
}

@Composable
private fun SheetScope.OneLinerProjectContent(currentText: String, onSave: (String) -> Unit) {
    val scope = this
    var text by rememberSaveable { mutableStateOf(currentText) }
    SheetHeader(title = "한 줄 소개", onClose = scope::close, closeLabel = ShelfCopy.CLOSE)
    CivilightTextField(
        value = text,
        onValueChange = { text = it },
        label = NewProjectCopy.ONE_LINER,
        placeholder = NewProjectCopy.ONE_LINER_PLACEHOLDER,
        modifier = Modifier.padding(top = 12.dp),
    )
    SheetActions {
        CivilightButton(ShelfCopy.CANCEL, scope::close, Modifier.weight(1f), variant = ButtonVariant.GHOST)
        CivilightButton(
            text = "저장",
            onClick = {
                onSave(text)
                scope.close()
            },
            modifier = Modifier.weight(1f),
            variant = ButtonVariant.PRIMARY,
        )
    }
}
