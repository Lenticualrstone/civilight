package io.github.lenticualrstone.civilight.feature.library.settings

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.viewModelScope
import io.github.lenticualrstone.civilight.designsystem.component.CheckboxRow
import io.github.lenticualrstone.civilight.designsystem.component.CivilightText
import io.github.lenticualrstone.civilight.designsystem.component.GlassScaffold
import io.github.lenticualrstone.civilight.designsystem.component.IconAction
import io.github.lenticualrstone.civilight.designsystem.component.KeyboardLift
import io.github.lenticualrstone.civilight.designsystem.component.RadioRow
import io.github.lenticualrstone.civilight.designsystem.component.RowDivider
import io.github.lenticualrstone.civilight.designsystem.component.SegmentedControl
import io.github.lenticualrstone.civilight.designsystem.component.SettingsRow
import io.github.lenticualrstone.civilight.designsystem.component.SheetHeader
import io.github.lenticualrstone.civilight.designsystem.component.SheetScrollBody
import io.github.lenticualrstone.civilight.designsystem.component.SwitchRow
import io.github.lenticualrstone.civilight.designsystem.component.TopGlassBar
import io.github.lenticualrstone.civilight.designsystem.foundation.HitTarget
import io.github.lenticualrstone.civilight.designsystem.foundation.PressAction
import io.github.lenticualrstone.civilight.designsystem.foundation.insetOutline
import io.github.lenticualrstone.civilight.designsystem.foundation.pressable
import io.github.lenticualrstone.civilight.designsystem.foundation.readingMeasure
import io.github.lenticualrstone.civilight.designsystem.foundation.tokenShadow
import io.github.lenticualrstone.civilight.designsystem.foundation.topHairline
import io.github.lenticualrstone.civilight.designsystem.glass.GlassBackground
import io.github.lenticualrstone.civilight.designsystem.glass.GlassSurface
import io.github.lenticualrstone.civilight.designsystem.glass.OnGlass
import io.github.lenticualrstone.civilight.designsystem.icon.CivilightIcon
import io.github.lenticualrstone.civilight.designsystem.icon.IconId
import io.github.lenticualrstone.civilight.designsystem.theme.CivilightTheme
import io.github.lenticualrstone.civilight.designsystem.theme.ContentSwap
import io.github.lenticualrstone.civilight.designsystem.theme.LocalBackHandler
import io.github.lenticualrstone.civilight.feature.library.LibraryServices
import io.github.lenticualrstone.civilight.feature.library.common.sheetBody
import io.github.lenticualrstone.civilight.model.app.AppSettings
import io.github.lenticualrstone.civilight.model.app.BlockSpacing
import io.github.lenticualrstone.civilight.model.app.DragResistance
import io.github.lenticualrstone.civilight.model.app.MiniRailProjectItem
import io.github.lenticualrstone.civilight.model.app.MiniRailScriptItem
import io.github.lenticualrstone.civilight.model.app.MiniRailSide
import io.github.lenticualrstone.civilight.model.app.ProfileShape
import io.github.lenticualrstone.civilight.model.app.ProfileTabPreset
import io.github.lenticualrstone.civilight.ui.profile.ProfileTabSetupContent
import io.github.lenticualrstone.civilight.ui.profile.ProfileTabSetupCopy
import io.github.lenticualrstone.civilight.navigation.SheetKey
import io.github.lenticualrstone.civilight.ui.feature.entryViewModel
import io.github.lenticualrstone.civilight.ui.scaffold.BACK_LABEL
import io.github.lenticualrstone.civilight.ui.scaffold.SheetHostLayout
import io.github.lenticualrstone.civilight.ui.scaffold.rememberSheetHost
import io.github.lenticualrstone.civilight.ui.window.LocalWindowLayout
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.stateIn
import kotlinx.serialization.Serializable

@Serializable
internal data object MiniRailSheet : SheetKey

@Serializable
internal data object ProfileTabsSheet : SheetKey

private enum class SettingsCategory(
    val title: String,
    val subtitle: String,
    val icon: IconId,
) {
    DISPLAY(SettingsCopy.SECTION_DISPLAY, SettingsCopy.CAT_DISPLAY_SUB, IconId.Grid),
    WRITING(SettingsCopy.CAT_WRITING, SettingsCopy.CAT_WRITING_SUB, IconId.Edit),
    FOLDABLE(SettingsCopy.CAT_FOLDABLE, SettingsCopy.CAT_FOLDABLE_SUB, IconId.Panel),
    SECURITY(SettingsCopy.SECTION_KEEP_SECURITY, SettingsCopy.CAT_SECURITY_SUB, IconId.Shield),
    LABS(SettingsCopy.CAT_LABS, SettingsCopy.CAT_LABS_SUB, IconId.Spark),
    SUPPORT(SettingsCopy.SECTION_SUPPORT, SettingsCopy.CAT_SUPPORT_SUB, IconId.Book),
}

private data class SettingsSearchHit(
    val title: String,
    val subtitle: String?,
    val category: SettingsCategory,
    val keywords: String,
    val onOpen: () -> Unit,
)

/**
 * 설정 (0.8.2): One UI / Miuix inspired 26 dp grouped rounded cards, unfolded 2-pane master-detail
 * with circular icon badges harmonized to Civilight's native palette, and a unified real-time frosted
 * blur floating search pill.
 */
@Composable
internal fun SettingsScreen(services: LibraryServices) {
    val navigator = services.deps.navigator
    val vm = entryViewModel { SettingsViewModel(services) }
    val ui by vm.root.collectAsState()
    val settings by vm.settings.collectAsState()
    val sheets = rememberSheetHost()
    val open: (SettingsRootRow) -> Unit = { row -> navigator.push(SettingsRoutes.routeOf(row)) }
    val context = LocalContext.current
    val appVersion = remember(context) {
        runCatching {
            @Suppress("DEPRECATION")
            context.packageManager.getPackageInfo(context.packageName, 0)?.versionName
        }.getOrNull().orEmpty()
    }
    val inner = LocalWindowLayout.current.isInner
    var activeCategoryName by rememberSaveable { mutableStateOf<String?>(null) }
    var searchQuery by rememberSaveable { mutableStateOf("") }
    val activeCategory = activeCategoryName?.let { name -> SettingsCategory.entries.firstOrNull { it.name == name } }
    val detailCategory = activeCategory ?: SettingsCategory.DISPLAY

    val searching = searchQuery.isNotBlank()
    val handleBack: () -> Unit = {
        when {
            searching -> searchQuery = ""
            !inner && activeCategory != null -> activeCategoryName = null
            else -> navigator.pop()
        }
    }
    LocalBackHandler.current(searching || (!inner && activeCategory != null), handleBack)

    val jumpToCategory: (SettingsCategory) -> Unit = { cat ->
        searchQuery = ""
        activeCategoryName = cat.name
    }

    val searchIndex = remember(ui, settings) {
        listOf(
            SettingsSearchHit(SettingsCopy.SECTION_DISPLAY, SettingsCopy.CAT_DISPLAY_SUB, SettingsCategory.DISPLAY, "테마 다크 라이트 기기 설정", { jumpToCategory(SettingsCategory.DISPLAY) }),
            SettingsSearchHit(SettingsCopy.TEXT_SIZE, ui.textSize.value, SettingsCategory.DISPLAY, "글자 크기 본문 행간", { searchQuery = ""; open(SettingsRootRow.TEXT_SIZE) }),
            SettingsSearchHit(SettingsCopy.MANUSCRIPT_FONT, SettingsCopy.MANUSCRIPT_FONT_SUB, SettingsCategory.DISPLAY, "원고 글꼴 폰트 서체 리디바탕 마루부리 고운바탕 프리텐다드", { jumpToCategory(SettingsCategory.DISPLAY) }),
            SettingsSearchHit(SettingsCopy.LIBRARY_VIEW, ui.libraryView?.value, SettingsCategory.DISPLAY, "서재 보기 책장 목록 별자리", { searchQuery = ""; navigator.push(ViewKind.LIBRARY.route) }),
            SettingsSearchHit(SettingsCopy.CARD_VIEW, ui.cardView?.value, SettingsCategory.DISPLAY, "카드 보기 덱 회전 타로", { searchQuery = ""; navigator.push(ViewKind.CARD.route) }),
            SettingsSearchHit(SettingsCopy.PROFILE_SHAPE, "${SettingsCopy.SHAPE_SQUARE} · ${SettingsCopy.SHAPE_CIRCLE}", SettingsCategory.DISPLAY, "프로필 모양 초상 원형 사각형", { jumpToCategory(SettingsCategory.DISPLAY) }),
            SettingsSearchHit(SettingsCopy.PORTRAIT_AMBIENT_BLUR, SettingsCopy.PORTRAIT_AMBIENT_BLUR_SUB, SettingsCategory.DISPLAY, "블러 초상 앰비언트 흐림", { jumpToCategory(SettingsCategory.DISPLAY) }),
            SettingsSearchHit(SettingsCopy.MOTION, SettingsCopy.MOTION_SUB, SettingsCategory.DISPLAY, "움직임 투명도 애니메이션 줄이기 모션 블러", { searchQuery = ""; open(SettingsRootRow.MOTION) }),
            SettingsSearchHit(SettingsCopy.BLOCK_SPACING, "${SettingsCopy.SPACING_COMPACT} · ${SettingsCopy.SPACING_NORMAL} · ${SettingsCopy.SPACING_RELAXED}", SettingsCategory.WRITING, "블록 호흡 여백 간격 줄간격", { jumpToCategory(SettingsCategory.WRITING) }),
            SettingsSearchHit(SettingsCopy.SMART_PUNCTUATION, SettingsCopy.SMART_PUNCTUATION_SUB, SettingsCategory.WRITING, "문장부호 보정 따옴표 말줄임", { jumpToCategory(SettingsCategory.WRITING) }),
            SettingsSearchHit(SettingsCopy.LONG_PRESS_WIGGLE, SettingsCopy.LONG_PRESS_WIGGLE_SUB, SettingsCategory.WRITING, "길게 누르기 떨림 메뉴", { jumpToCategory(SettingsCategory.WRITING) }),
            SettingsSearchHit(ProfileTabSetupCopy.TITLE, ProfileTabSetupCopy.SUB, SettingsCategory.WRITING, "인물 카드 탭 구성 프리셋", { searchQuery = ""; sheets.open(ProfileTabsSheet) }),
            SettingsSearchHit(SettingsCopy.MORE, SettingsCopy.MORE_SUB, SettingsCategory.WRITING, "지도 이미지 연표 홀로", { searchQuery = ""; open(SettingsRootRow.MORE) }),
            SettingsSearchHit(SettingsCopy.TEMPLATES_TITLE, ui.templates.value, SettingsCategory.WRITING, "인물 템플릿 항목", { searchQuery = ""; open(SettingsRootRow.TEMPLATES) }),
            SettingsSearchHit(SettingsCopy.MINI_RAIL, SettingsCopy.MINI_RAIL_SUB, SettingsCategory.FOLDABLE, "미니 아이콘 레일 좌측 우측 폴드", { searchQuery = ""; sheets.open(MiniRailSheet) }),
            SettingsSearchHit(SettingsCopy.DRAG_RESISTANCE, SettingsCopy.DRAG_RESISTANCE_SUB, SettingsCategory.FOLDABLE, "스크롤 저항감 서재 넘김", { jumpToCategory(SettingsCategory.FOLDABLE) }),
            SettingsSearchHit(SettingsCopy.VIEW_TILT, null, SettingsCategory.FOLDABLE, "기울이면 따라옴 자이로 센서", { jumpToCategory(SettingsCategory.FOLDABLE) }),
            SettingsSearchHit(SettingsCopy.DRIVE, ui.drive.sub, SettingsCategory.SECURITY, "구글 드라이브 백업 자동 동기화", { searchQuery = ""; open(SettingsRootRow.DRIVE) }),
            SettingsSearchHit(SettingsCopy.RECOVERY, ui.recovery.value, SettingsCategory.SECURITY, "복구 암호 비밀번호", { searchQuery = ""; open(SettingsRootRow.RECOVERY) }),
            SettingsSearchHit(SettingsCopy.APP_LOCK, SettingsCopy.APP_LOCK_SUB, SettingsCategory.SECURITY, "앱 잠금 지문 보안", { jumpToCategory(SettingsCategory.SECURITY) }),
            SettingsSearchHit(SettingsCopy.HIDING, ui.hiding.sub, SettingsCategory.SECURITY, "숨기기 잠금 마스킹", { searchQuery = ""; open(SettingsRootRow.HIDING) }),
            SettingsSearchHit(SettingsCopy.HIDDEN_VIEW_TITLE, SettingsCopy.HIDDEN_VIEW_SUB, SettingsCategory.SECURITY, "숨긴 항목 보기 숨긴 프로젝트", { searchQuery = ""; navigator.push(io.github.lenticualrstone.civilight.navigation.SettingsHiddenProjects) }),
            SettingsSearchHit("수위 등급 기본 규칙", "전체 · 15세 · R-18 기본 보호 및 내보내기 표시", SettingsCategory.SECURITY, "수위 등급 보호 R-18 15세", { searchQuery = ""; navigator.push(io.github.lenticualrstone.civilight.navigation.SettingsRating) }),
            SettingsSearchHit(SettingsCopy.CAT_LABS, SettingsCopy.CAT_LABS_SUB, SettingsCategory.LABS, "실험실 셰이더 사운드 백색소음 한지 종이결 스프링 타자기 화자 교대 레코더 AI", { jumpToCategory(SettingsCategory.LABS) }),
            SettingsSearchHit(SettingsCopy.LAB_SOUNDSCAPE, SettingsCopy.LAB_SOUNDSCAPE_SUB, SettingsCategory.LABS, "사운드 백색소음 빗소리 모닥불 카페", { jumpToCategory(SettingsCategory.LABS) }),
            SettingsSearchHit(SettingsCopy.TYPEWRITER_SCROLL, SettingsCopy.TYPEWRITER_SCROLL_SUB, SettingsCategory.LABS, "타자기 스크롤 가운데 유지", { jumpToCategory(SettingsCategory.LABS) }),
            SettingsSearchHit(SettingsCopy.LAB_PAPER_GRAIN, SettingsCopy.LAB_PAPER_GRAIN_SUB, SettingsCategory.LABS, "한지 종이결 질감 셰이더", { jumpToCategory(SettingsCategory.LABS) }),
            SettingsSearchHit(SettingsCopy.LAB_GEMINI_NANO, SettingsCopy.LAB_TAB_AI, SettingsCategory.LABS, "Gemini Nano AI 온디바이스 음성 TTS", { jumpToCategory(SettingsCategory.LABS) }),
            SettingsSearchHit("AI · 음성 모델 관리", "Supertonic 다화자 TTS · 무검열 원고/일러스트 분석 팩", SettingsCategory.WRITING, "TTS 모델 음성 Supertonic 다운로드 삭제 원고 분석 일러스트 체형 쓰리사이즈", { searchQuery = ""; navigator.push(io.github.lenticualrstone.civilight.navigation.SettingsTtsModels) }),
            SettingsSearchHit(SettingsCopy.TRASH, null, SettingsCategory.SUPPORT, "휴지통 삭제 복원", { searchQuery = ""; open(SettingsRootRow.TRASH) }),
            SettingsSearchHit(SettingsCopy.HELP, null, SettingsCategory.SUPPORT, "도움말 안내 다시 보기", { searchQuery = ""; open(SettingsRootRow.HELP) }),
        )
    }

    val searchHits = remember(searchQuery, searchIndex) {
        val q = searchQuery.trim().lowercase()
        if (q.isEmpty()) emptyList()
        else searchIndex.filter { hit ->
            hit.title.lowercase().contains(q) ||
                hit.subtitle?.lowercase()?.contains(q) == true ||
                hit.category.title.lowercase().contains(q) ||
                hit.keywords.lowercase().contains(q)
        }
    }

    val categoryBody: @Composable (SettingsCategory) -> Unit = { cat ->
        CategoryDetailBody(
            category = cat,
            ui = ui,
            settings = settings,
            vm = vm,
            appVersion = appVersion,
            open = open,
            openViewKind = { kind -> navigator.push(kind.route) },
            openHiddenProjects = { navigator.push(io.github.lenticualrstone.civilight.navigation.SettingsHiddenProjects) },
            openRatingRules = { navigator.push(io.github.lenticualrstone.civilight.navigation.SettingsRating) },
            openMiniRail = { sheets.open(MiniRailSheet) },
            openProfileTabs = { sheets.open(ProfileTabsSheet) },
            openTtsModels = { navigator.push(io.github.lenticualrstone.civilight.navigation.SettingsTtsModels) },
        )
    }

    SheetHostLayout(
        host = sheets,
        localSheets = { key ->
            when (key) {
                MiniRailSheet -> sheetBody {
                    MiniRailCustomizeContent(
                        settings = settings,
                        onSideChange = vm::setMiniRailSide,
                        onToggleScript = vm::toggleMiniRailScript,
                        onToggleProject = vm::toggleMiniRailProject,
                        onClose = { close() },
                    )
                }
                // One tab setup sheet, shared with the character record's tab bar.
                ProfileTabsSheet -> sheetBody {
                    ProfileTabSetupContent(
                        settings = settings,
                        onSelectPreset = vm::setProfileTabPreset,
                        onUpdateTabs = vm::setCustomProfileTabs,
                        onClose = { close() },
                    )
                }
                else -> null
            }
        },
    ) {
        val colors = CivilightTheme.colors
        val navBottom = WindowInsets.navigationBars.asPaddingValues().calculateBottomPadding()
        val showSearchPill = inner || activeCategory == null || searching

        GlassScaffold(
            topBar = {
                TopGlassBar(
                    title = if (!inner && activeCategory != null && !searching) activeCategory.title else SettingsCopy.TITLE,
                    smallLine = if (!inner && activeCategory != null && !searching) SettingsCopy.TITLE else SettingsCopy.SMALL,
                    back = IconAction(BACK_LABEL, handleBack),
                    wide = inner,
                )
            },
            overlay = { _ ->
                if (showSearchPill) {
                    val pillAlign = if (inner) Alignment.BottomStart else Alignment.BottomCenter
                    Box(
                        Modifier
                            .fillMaxSize()
                            .windowInsetsPadding(KeyboardLift)
                            .padding(
                                start = if (inner) 20.dp else 20.dp,
                                end = 20.dp,
                                bottom = navBottom + 16.dp,
                            ),
                        contentAlignment = pillAlign,
                    ) {
                        SettingsFrostedSearchPill(
                            query = searchQuery,
                            onQueryChange = { searchQuery = it },
                            modifier = if (inner) Modifier.width(260.dp) else Modifier.widthIn(max = 360.dp).fillMaxWidth(),
                        )
                    }
                }
            },
        ) { padding ->
            val bottomScrollClearance = padding.calculateBottomPadding() + navBottom + if (showSearchPill) 92.dp else 28.dp
            if (inner) {
                Row(Modifier.fillMaxSize()) {
                    // Left master column (300 dp) with grouped category cards
                    Column(
                        Modifier
                            .width(300.dp)
                            .fillMaxHeight()
                            .verticalScroll(rememberScrollState())
                            .padding(
                                start = 16.dp,
                                end = 16.dp,
                                top = padding.calculateTopPadding() + 10.dp,
                                bottom = bottomScrollClearance,
                            ),
                        verticalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        CategoryHubCards(
                            selectedCategory = if (searching) null else detailCategory,
                            showSubtitle = false,
                            showChevron = false,
                            appVersion = appVersion,
                            onSelect = { cat ->
                                searchQuery = ""
                                activeCategoryName = cat.name
                            },
                        )
                    }

                    Box(Modifier.width(1.dp).fillMaxHeight().background(colors.line))

                    // Right detail column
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
                                .padding(
                                    start = 28.dp,
                                    end = 28.dp,
                                    top = padding.calculateTopPadding() + 14.dp,
                                    bottom = padding.calculateBottomPadding() + navBottom + 32.dp,
                                ),
                            verticalArrangement = Arrangement.spacedBy(14.dp),
                        ) {
                            if (searching) {
                                CivilightText("검색 결과", CivilightTheme.type.headerTitleInner, color = colors.ink)
                                SettingsSearchResultsCard(searchHits)
                            } else {
                                ContentSwap(detailCategory, label = "settingsDetailPane") { cat ->
                                    Column(
                                        Modifier.fillMaxWidth(),
                                        verticalArrangement = Arrangement.spacedBy(14.dp),
                                    ) {
                                        CivilightText(cat.title, CivilightTheme.type.headerTitleInner, color = colors.ink)
                                        categoryBody(cat)
                                    }
                                }
                            }
                        }
                    }
                }
            } else {
                // Folded / Cover 1-column layout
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
                                bottom = bottomScrollClearance,
                            ),
                        verticalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        when {
                            searching -> SettingsSearchResultsCard(searchHits)
                            activeCategory == null -> CategoryHubCards(
                                selectedCategory = null,
                                showSubtitle = true,
                                showChevron = true,
                                appVersion = appVersion,
                                onSelect = { cat -> activeCategoryName = cat.name },
                            )
                            else -> categoryBody(activeCategory)
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun CategoryHubCards(
    selectedCategory: SettingsCategory?,
    showSubtitle: Boolean,
    showChevron: Boolean,
    appVersion: String,
    onSelect: (SettingsCategory) -> Unit,
) {
    val primaryGroup = listOf(SettingsCategory.DISPLAY, SettingsCategory.WRITING, SettingsCategory.FOLDABLE)
    val secondaryGroup = listOf(SettingsCategory.SECURITY, SettingsCategory.LABS, SettingsCategory.SUPPORT)

    SettingsGroupCard(horizontalPadding = 8.dp) {
        primaryGroup.forEachIndexed { idx, cat ->
            CategoryHubRow(
                category = cat,
                selected = selectedCategory == cat,
                showDivider = idx > 0,
                showSubtitle = showSubtitle,
                showChevron = showChevron,
                onClick = { onSelect(cat) },
            )
        }
    }
    SettingsGroupCard(horizontalPadding = 8.dp) {
        secondaryGroup.forEachIndexed { idx, cat ->
            CategoryHubRow(
                category = cat,
                selected = selectedCategory == cat,
                showDivider = idx > 0,
                showSubtitle = showSubtitle,
                showChevron = showChevron,
                onClick = { onSelect(cat) },
            )
        }
    }
    if (appVersion.isNotEmpty()) {
        Row(
            Modifier
                .fillMaxWidth()
                .padding(top = 8.dp, bottom = 4.dp),
            horizontalArrangement = Arrangement.Center,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            CivilightText(
                "${SettingsCopy.SMALL} $appVersion",
                CivilightTheme.type.small,
                color = CivilightTheme.colors.ink3,
                maxLines = 1,
            )
        }
    }
}

@Composable
private fun CategoryHubRow(
    category: SettingsCategory,
    selected: Boolean,
    showDivider: Boolean,
    showSubtitle: Boolean,
    showChevron: Boolean,
    onClick: () -> Unit,
) {
    val colors = CivilightTheme.colors
    val type = CivilightTheme.type
    val rowShape = RoundedCornerShape(18.dp)
    Column(Modifier.fillMaxWidth()) {
        if (showDivider && !selected) {
            Box(
                Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 10.dp)
                    .height(1.dp)
                    .background(colors.line),
            )
        }
        Row(
            Modifier
                .fillMaxWidth()
                .padding(vertical = 2.dp)
                .clip(rowShape)
                .then(if (selected) Modifier.background(colors.sel) else Modifier)
                .pressable(PressAction.Click(onClick), role = Role.Button, shape = rowShape, scaleOnPress = false)
                .semantics { this.selected = selected }
                .heightIn(min = 50.dp)
                .padding(horizontal = 10.dp, vertical = 10.dp),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            // Circular icon badge harmonized strictly to Civilight's calm palette (no foreign neon accents).
            Box(
                Modifier
                    .size(32.dp)
                    .clip(CircleShape)
                    .background(if (selected) colors.hl else colors.tint),
                contentAlignment = Alignment.Center,
            ) {
                CivilightIcon(
                    category.icon,
                    contentDescription = null,
                    size = 17.dp,
                    tint = if (selected) colors.acc else colors.ink,
                )
            }
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                CivilightText(
                    category.title,
                    type.itemTitleCompact.copy(fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Medium),
                    color = if (selected) colors.acc else colors.ink,
                    maxLines = 1,
                )
                if (showSubtitle) {
                    CivilightText(category.subtitle, type.small, color = colors.ink3, maxLines = 1)
                }
            }
            if (showChevron) {
                CivilightIcon(IconId.Next, contentDescription = null, size = 14.dp, tint = colors.ink3)
            }
        }
    }
}

@Composable
private fun CategoryDetailBody(
    category: SettingsCategory,
    ui: SettingsUi,
    settings: AppSettings,
    vm: SettingsViewModel,
    appVersion: String,
    open: (SettingsRootRow) -> Unit,
    openViewKind: (ViewKind) -> Unit,
    openHiddenProjects: () -> Unit,
    openRatingRules: () -> Unit,
    openMiniRail: () -> Unit,
    openProfileTabs: () -> Unit,
    openTtsModels: () -> Unit,
) {
    when (category) {
        SettingsCategory.DISPLAY -> {
            SettingsGroupCard {
                ThemeSegmented(ui.themeIndex, vm::setTheme, Modifier.padding(top = 12.dp, bottom = 10.dp))
                LinkRow(ui.textSize, leadingIcon = IconId.Text) { open(SettingsRootRow.TEXT_SIZE) }
                ManuscriptFontPickerBlock(
                    current = settings.manuscriptFont,
                    serifFallback = settings.labSerifTypography,
                    onSelect = vm::setManuscriptFont,
                )
            }
            SettingsGroupCard {
                var first = true
                ui.libraryView?.let { row ->
                    LinkRow(row, leadingIcon = IconId.Grid, divider = if (first) RowDivider.NONE else RowDivider.SOLID) { openViewKind(ViewKind.LIBRARY) }
                    first = false
                }
                ui.cardView?.let { row ->
                    LinkRow(row, leadingIcon = IconId.Layers, divider = if (first) RowDivider.NONE else RowDivider.SOLID) { openViewKind(ViewKind.CARD) }
                    first = false
                }
                SettingsSegmentedBlock(
                    title = SettingsCopy.PROFILE_SHAPE,
                    icon = IconId.User,
                    options = listOf(SettingsCopy.SHAPE_SQUARE, SettingsCopy.SHAPE_CIRCLE),
                    selectedIndex = ProfileShape.entries.indexOf(settings.profileShape).coerceAtLeast(0),
                    onSelect = { idx -> ProfileShape.entries.getOrNull(idx)?.let(vm::setProfileShape) },
                    divider = !first,
                )
                SwitchRow(
                    title = SettingsCopy.PORTRAIT_AMBIENT_BLUR,
                    subtitle = SettingsCopy.PORTRAIT_AMBIENT_BLUR_SUB,
                    checked = settings.portraitAmbientBlur,
                    onCheckedChange = vm::setPortraitAmbientBlur,
                    leadingIcon = IconId.Image,
                    verticalDivider = true,
                )
                LinkRow(ui.motion, leadingIcon = IconId.Wave) { open(SettingsRootRow.MOTION) }
            }
        }
        SettingsCategory.WRITING -> {
            SettingsGroupCard {
                SettingsSegmentedBlock(
                    title = SettingsCopy.BLOCK_SPACING,
                    icon = IconId.List,
                    options = listOf(SettingsCopy.SPACING_COMPACT, SettingsCopy.SPACING_NORMAL, SettingsCopy.SPACING_RELAXED),
                    selectedIndex = BlockSpacing.entries.indexOf(settings.blockSpacing).coerceAtLeast(0),
                    onSelect = { idx -> BlockSpacing.entries.getOrNull(idx)?.let(vm::setBlockSpacing) },
                    divider = false,
                )
                SwitchRow(
                    title = SettingsCopy.SMART_PUNCTUATION,
                    subtitle = SettingsCopy.SMART_PUNCTUATION_SUB,
                    checked = settings.smartPunctuation,
                    onCheckedChange = vm::setSmartPunctuation,
                    leadingIcon = IconId.Edit,
                    verticalDivider = true,
                )
                SwitchRow(
                    title = SettingsCopy.LONG_PRESS_WIGGLE,
                    subtitle = SettingsCopy.LONG_PRESS_WIGGLE_SUB,
                    checked = settings.longPressWiggle,
                    onCheckedChange = vm::setLongPressWiggle,
                    leadingIcon = IconId.Spark,
                    verticalDivider = true,
                )
            }
            SettingsGroupCard {
                SettingsValueRow(
                    title = ProfileTabSetupCopy.TITLE,
                    subtitle = ProfileTabSetupCopy.SUB,
                    value = profilePresetLabel(settings.profileTabPreset),
                    leadingIcon = IconId.User,
                    divider = RowDivider.NONE,
                    onClick = openProfileTabs,
                )
                LinkRow(ui.more, leadingIcon = IconId.Map) { open(SettingsRootRow.MORE) }
                LinkRow(ui.templates, leadingIcon = IconId.File) { open(SettingsRootRow.TEMPLATES) }
                SettingsRow(
                    title = "AI · 음성 모델 관리",
                    subtitle = "다화자 TTS · 무검열 원고/일러스트 분석 팩 다운로드 및 삭제",
                    leadingIcon = IconId.Volume,
                    onClick = openTtsModels,
                )
            }
        }
        SettingsCategory.FOLDABLE -> {
            SettingsGroupCard {
                SettingsValueRow(
                    title = SettingsCopy.MINI_RAIL,
                    subtitle = SettingsCopy.MINI_RAIL_SUB,
                    value = "${if (settings.miniRailSide == MiniRailSide.LEFT) SettingsCopy.SIDE_LEFT else SettingsCopy.SIDE_RIGHT} · ${settings.miniRailScript.size}/${settings.miniRailProject.size}",
                    leadingIcon = IconId.Panel,
                    divider = RowDivider.NONE,
                    onClick = openMiniRail,
                )
                SettingsSegmentedBlock(
                    title = SettingsCopy.DRAG_RESISTANCE,
                    subtitle = SettingsCopy.DRAG_RESISTANCE_SUB,
                    icon = IconId.Sliders,
                    options = listOf(
                        SettingsCopy.RESISTANCE_SOFT,
                        SettingsCopy.RESISTANCE_NORMAL,
                        SettingsCopy.RESISTANCE_FIRM,
                        SettingsCopy.RESISTANCE_HEAVY,
                    ),
                    selectedIndex = DragResistance.entries.indexOf(settings.dragResistance).coerceAtLeast(0),
                    onSelect = { idx -> DragResistance.entries.getOrNull(idx)?.let(vm::setDragResistance) },
                    divider = true,
                )
                ViewStyles.tiltShown(ui.tilt, CivilightTheme.motion.reduced)?.let { row ->
                    SwitchSettingRow(row, leadingIcon = IconId.Rotate, verticalDivider = true, onChange = vm::setViewTilt)
                }
            }
        }
        SettingsCategory.SECURITY -> {
            val securityDeps = io.github.lenticualrstone.civilight.ui.feature.LocalFeatureDeps.current
            val unlockState = securityDeps?.unlock?.state?.collectAsState()?.value
            SettingsGroupCard {
                SwitchLinkRow(ui.drive, leadingIcon = IconId.Drive, divider = RowDivider.NONE, verticalDivider = true) { open(SettingsRootRow.DRIVE) }
                LinkRow(ui.recovery, leadingIcon = IconId.Shield) { open(SettingsRootRow.RECOVERY) }
            }
            SettingsGroupCard {
                SwitchSettingRow(ui.appLock, leadingIcon = IconId.Lock, divider = false, verticalDivider = true, onChange = vm::setAppLock)
                LinkRow(ui.hiding, leadingIcon = IconId.EyeOff) { open(SettingsRootRow.HIDING) }
                SettingsValueRow(
                    title = SettingsCopy.HIDDEN_VIEW_TITLE,
                    subtitle = SettingsCopy.HIDDEN_VIEW_SUB,
                    value = if (unlockState?.hiddenGroupOpen == true) "열림" else null,
                    leadingIcon = IconId.Lock,
                    onClick = openHiddenProjects,
                )
                if (unlockState?.anythingOpen == true && securityDeps != null) {
                    SettingsRow(
                        title = "다시 잠그기",
                        subtitle = "열려 있는 숨김 항목을 즉시 잠금",
                        leadingIcon = IconId.EyeOff,
                        onClick = { securityDeps.unlock.relockNow() },
                    )
                }
                SettingsRow(
                    title = "수위 등급 기본 규칙",
                    subtitle = "전체 · 15세 · R-18 기본 보호 및 내보내기 표시",
                    leadingIcon = IconId.Shield,
                    onClick = openRatingRules,
                )
            }
        }
        SettingsCategory.LABS -> {
            LabsSettingsSection(
                settings = settings,
                vm = vm,
                onOpenRecorder = { open(SettingsRootRow.RECORDER) },
                onOpenTtsModels = openTtsModels,
            )
        }
        SettingsCategory.SUPPORT -> {
            SettingsGroupCard {
                SettingsRow(title = SettingsCopy.TRASH, leadingIcon = IconId.Trash, divider = RowDivider.NONE, onClick = { open(SettingsRootRow.TRASH) })
                SettingsRow(title = SettingsCopy.HELP, leadingIcon = IconId.Book, onClick = { open(SettingsRootRow.HELP) })
                if (appVersion.isNotEmpty()) {
                    SettingsRow(
                        title = SettingsCopy.APP_VERSION,
                        subtitle = appVersion,
                        leadingIcon = IconId.File,
                        onClick = {},
                    )
                }
            }
        }
    }
}

@Composable
private fun SettingsSearchResultsCard(hits: List<SettingsSearchHit>) {
    val colors = CivilightTheme.colors
    SettingsGroupCard {
        if (hits.isEmpty()) {
            Box(
                Modifier
                    .fillMaxWidth()
                    .padding(vertical = 24.dp),
                contentAlignment = Alignment.Center,
            ) {
                CivilightText("일치하는 설정 없음", CivilightTheme.type.small, color = colors.ink3)
            }
        } else {
            hits.forEachIndexed { idx, hit ->
                SettingsRow(
                    title = hit.title,
                    subtitle = hit.subtitle?.let { "${hit.category.title} · $it" } ?: hit.category.title,
                    leadingIcon = hit.category.icon,
                    divider = if (idx == 0) RowDivider.NONE else RowDivider.SOLID,
                    onClick = hit.onOpen,
                )
            }
        }
    }
}

/**
 * (0.8.2) Floating bottom settings search pill backed by the unified real-time frosted blur system
 * (`GlassBackground(GlassSurface.POPOVER)` sampling the live scrolling settings body).
 */
@Composable
private fun SettingsFrostedSearchPill(
    query: String,
    onQueryChange: (String) -> Unit,
    modifier: Modifier = Modifier,
) {
    val colors = CivilightTheme.colors
    val type = CivilightTheme.type
    val shape = CircleShape
    Box(
        modifier
            .height(48.dp)
            .tokenShadow(shape, CivilightTheme.elevation.popover(colors))
            .clip(shape),
    ) {
        GlassBackground(
            surface = GlassSurface.POPOVER,
            modifier = Modifier.matchParentSize(),
            shape = shape,
        )
        OnGlass {
            Row(
                Modifier
                    .fillMaxSize()
                    .insetOutline(colors.line, 1.dp, shape)
                    .padding(start = 16.dp, end = if (query.isNotEmpty()) 8.dp else 16.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                CivilightIcon(IconId.Search, contentDescription = null, size = 17.dp, tint = colors.ink2)
                Box(Modifier.weight(1f), contentAlignment = Alignment.CenterStart) {
                    if (query.isEmpty()) {
                        CivilightText("설정 검색", type.command.merge(TextStyle(fontSize = 14.sp)), color = colors.ink3, maxLines = 1)
                    }
                    BasicTextField(
                        value = query,
                        onValueChange = onQueryChange,
                        singleLine = true,
                        textStyle = type.command.merge(TextStyle(color = colors.ink, fontSize = 14.sp)),
                        cursorBrush = SolidColor(colors.acc),
                        keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                        modifier = Modifier.fillMaxWidth(),
                    )
                }
                if (query.isNotEmpty()) {
                    Box(
                        Modifier
                            .size(32.dp)
                            .clip(CircleShape)
                            .pressable(PressAction.Click({ onQueryChange("") }), role = Role.Button, hitTarget = HitTarget.SMALL, shape = CircleShape)
                            .semantics { contentDescription = "검색 지우기" },
                        contentAlignment = Alignment.Center,
                    ) {
                        CivilightIcon(IconId.X, contentDescription = null, size = 15.dp, tint = colors.ink2)
                    }
                }
            }
        }
    }
}

@Composable
private fun SettingsSegmentedBlock(
    title: String,
    icon: IconId,
    options: List<String>,
    selectedIndex: Int,
    onSelect: (Int) -> Unit,
    subtitle: String? = null,
    divider: Boolean = true,
) {
    val colors = CivilightTheme.colors
    Column(
        Modifier
            .fillMaxWidth()
            .then(if (divider) Modifier.topHairline(colors.line) else Modifier)
            .padding(vertical = 12.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Row(
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            CivilightIcon(icon, contentDescription = null, size = 18.dp, tint = colors.ink2)
            Column(Modifier.weight(1f)) {
                CivilightText(title, CivilightTheme.type.itemTitleCompact, color = colors.ink)
                if (subtitle != null) CivilightText(subtitle, CivilightTheme.type.small, color = colors.ink3)
            }
        }
        SegmentedControl(options = options, selectedIndex = selectedIndex, onSelect = onSelect)
    }
}

@Composable
private fun androidx.compose.foundation.layout.ColumnScope.MiniRailCustomizeContent(
    settings: AppSettings,
    onSideChange: (MiniRailSide) -> Unit,
    onToggleScript: (MiniRailScriptItem) -> Unit,
    onToggleProject: (MiniRailProjectItem) -> Unit,
    onClose: () -> Unit,
) {
    val colors = CivilightTheme.colors
    var tab by remember { mutableIntStateOf(0) }
    val previewIcons: List<IconId> = if (tab == 0) {
        settings.miniRailScript.map(::scriptRailIcon)
    } else {
        settings.miniRailProject.map(::projectRailIcon)
    }
    val railOnLeft = if (tab == 0) settings.miniRailSide == MiniRailSide.LEFT else true

    SheetHeader(title = SettingsCopy.MINI_RAIL, closeLabel = "닫기", onClose = onClose)
    SheetScrollBody {
        SegmentedControl(
            options = listOf(SettingsCopy.MINI_RAIL_SCRIPT, SettingsCopy.MINI_RAIL_PROJECT),
            selectedIndex = tab,
            onSelect = { tab = it },
            modifier = Modifier.padding(bottom = 12.dp),
        )
        if (tab == 0) {
            CivilightText(SettingsCopy.MINI_RAIL_SIDE, CivilightTheme.type.sec, color = colors.ink3, modifier = Modifier.padding(bottom = 6.dp))
            SegmentedControl(
                options = listOf(SettingsCopy.SIDE_LEFT, SettingsCopy.SIDE_RIGHT),
                selectedIndex = if (settings.miniRailSide == MiniRailSide.LEFT) 0 else 1,
                onSelect = { idx -> onSideChange(if (idx == 0) MiniRailSide.LEFT else MiniRailSide.RIGHT) },
                modifier = Modifier.padding(bottom = 12.dp),
            )
        }

        // Live Z Fold unfolded mini-rail preview
        CivilightText(SettingsCopy.MINI_RAIL_PREVIEW, CivilightTheme.type.sec, color = colors.ink3, modifier = Modifier.padding(bottom = 6.dp))
        val frameShape = RoundedCornerShape(16.dp)
        Row(
            Modifier
                .fillMaxWidth()
                .height(148.dp)
                .clip(frameShape)
                .background(colors.bg)
                .insetOutline(colors.line, 1.dp, frameShape),
        ) {
            if (railOnLeft) {
                MiniRailPreviewStrip(previewIcons, colors)
                Box(Modifier.width(1.dp).fillMaxHeight().background(colors.line))
            }
            // Mock unfolded canvas area
            Column(
                Modifier
                    .weight(1f)
                    .fillMaxHeight()
                    .padding(14.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Box(Modifier.fillMaxWidth(0.45f).height(10.dp).clip(RoundedCornerShape(5.dp)).background(colors.ink3.copy(alpha = 0.25f)))
                Box(Modifier.fillMaxWidth(0.85f).height(8.dp).clip(RoundedCornerShape(4.dp)).background(colors.ink3.copy(alpha = 0.14f)))
                Box(Modifier.fillMaxWidth(0.70f).height(8.dp).clip(RoundedCornerShape(4.dp)).background(colors.ink3.copy(alpha = 0.14f)))
                Spacer(Modifier.height(4.dp))
                Box(Modifier.fillMaxWidth(0.62f).height(8.dp).clip(RoundedCornerShape(4.dp)).background(colors.acc.copy(alpha = 0.18f)))
            }
            if (!railOnLeft) {
                Box(Modifier.width(1.dp).fillMaxHeight().background(colors.line))
                MiniRailPreviewStrip(previewIcons, colors)
            }
        }

        Spacer(Modifier.height(14.dp))

        if (tab == 0) {
            MiniRailScriptItem.entries.forEach { item ->
                CheckboxRow(
                    label = scriptRailLabel(item),
                    checked = item in settings.miniRailScript,
                    onCheckedChange = { onToggleScript(item) },
                )
            }
        } else {
            MiniRailProjectItem.entries.forEach { item ->
                CheckboxRow(
                    label = projectRailLabel(item),
                    checked = item in settings.miniRailProject,
                    onCheckedChange = { onToggleProject(item) },
                )
            }
        }
    }
}

@Composable
private fun MiniRailPreviewStrip(
    icons: List<IconId>,
    colors: io.github.lenticualrstone.civilight.designsystem.theme.CivilightColors,
) {
    Column(
        Modifier
            .width(42.dp)
            .fillMaxHeight()
            .background(colors.tint.copy(alpha = 0.55f))
            .padding(vertical = 8.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(7.dp),
    ) {
        CivilightIcon(IconId.Panel, contentDescription = null, size = 14.dp, tint = colors.acc)
        Box(Modifier.width(18.dp).height(1.dp).background(colors.line))
        icons.take(6).forEach { icon ->
            CivilightIcon(icon, contentDescription = null, size = 13.dp, tint = colors.ink2)
        }
    }
}

private fun scriptRailIcon(item: MiniRailScriptItem): IconId = when (item) {
    MiniRailScriptItem.TIME -> IconId.Clock
    MiniRailScriptItem.REF -> IconId.Book
    MiniRailScriptItem.PROPS -> IconId.Sliders
    MiniRailScriptItem.MODS -> IconId.Grid
    MiniRailScriptItem.OUTLINE -> IconId.Outline
    MiniRailScriptItem.SPEAKER_FOCUS -> IconId.User
}

private fun scriptRailLabel(item: MiniRailScriptItem): String = when (item) {
    MiniRailScriptItem.TIME -> "시간"
    MiniRailScriptItem.REF -> "참고"
    MiniRailScriptItem.PROPS -> "속성"
    MiniRailScriptItem.MODS -> "모듈"
    MiniRailScriptItem.OUTLINE -> "씬 목차"
    MiniRailScriptItem.SPEAKER_FOCUS -> "화자 포커스"
}

private fun projectRailIcon(item: MiniRailProjectItem): IconId = when (item) {
    MiniRailProjectItem.SCRIPT -> IconId.Edit
    MiniRailProjectItem.CAST -> IconId.User
    MiniRailProjectItem.WORLD -> IconId.Book
    MiniRailProjectItem.MAP -> IconId.Map
    MiniRailProjectItem.TIMELINE -> IconId.Clock
    MiniRailProjectItem.CHECKS -> IconId.Check
    MiniRailProjectItem.GALLERY -> IconId.Image
    MiniRailProjectItem.SETTINGS -> IconId.Sliders
}

private fun projectRailLabel(item: MiniRailProjectItem): String = when (item) {
    MiniRailProjectItem.SCRIPT -> "원고"
    MiniRailProjectItem.CAST -> "인물"
    MiniRailProjectItem.WORLD -> "세계"
    MiniRailProjectItem.MAP -> "지도"
    MiniRailProjectItem.TIMELINE -> "연표"
    MiniRailProjectItem.CHECKS -> "점검"
    MiniRailProjectItem.GALLERY -> "갤러리"
    MiniRailProjectItem.SETTINGS -> "프로젝트 설정"
}

private fun profilePresetLabel(preset: ProfileTabPreset): String = ProfileTabSetupCopy.presetLabel(preset)

/**
 * (0.2.0, LIB-94) 설정 › 서재 보기 / 카드 보기 (routes `SettingsLibraryView`, `SettingsCardView`): head `설정` /
 * the list's name; one radio per value that can take effect; a pick applies at once and goes back.
 */
@Composable
internal fun ViewStyleScreen(kind: ViewKind, services: LibraryServices) {
    val navigator = services.deps.navigator
    val vm = entryViewModel { SettingsViewModel(services) }
    val settings by services.deps.settings.collectAsState()
    if (kind == ViewKind.LIBRARY) {
        LibraryViewPickScreen(services, io.github.lenticualrstone.civilight.model.app.ShownView.library(settings), onApply = { style ->
            vm.chooseView(kind, style.name)
            navigator.pop()
        }, onCancel = { navigator.pop() })
        return
    }
    val options = remember(settings, kind) { ViewStyles.options(kind, settings) }
    SettingsFrame(
        title = ViewStyles.title(kind),
        smallLine = SettingsCopy.TITLE,
        onBack = { navigator.pop() },
    ) {
        options.forEach { option ->
            RadioRow(
                title = option.title,
                selected = option.selected,
                onClick = {
                    vm.chooseView(kind, option.id)
                    navigator.pop()
                },
            )
        }
    }
}

/** The picker's own masked 서재 (no recents recording, no onboarding clean-up: see [shelfUiFlow]). */
internal class ViewPickViewModel(services: LibraryServices) : androidx.lifecycle.ViewModel() {
    private val docs = io.github.lenticualrstone.civilight.feature.library.common.LibraryDocs(services.deps.stores.library, viewModelScope)
    val state: kotlinx.coroutines.flow.StateFlow<io.github.lenticualrstone.civilight.feature.library.shelf.ShelfUi> =
        io.github.lenticualrstone.civilight.feature.library.shelf.shelfUiFlow(services, docs)
            .stateIn(viewModelScope, SharingStarted.Eagerly, io.github.lenticualrstone.civilight.feature.library.shelf.ShelfUi())
}

@Composable
private fun LibraryViewPickScreen(
    services: LibraryServices,
    stored: io.github.lenticualrstone.civilight.model.app.LibraryStyle,
    onApply: (io.github.lenticualrstone.civilight.model.app.LibraryStyle) -> Unit,
    onCancel: () -> Unit,
) {
    val pvm = entryViewModel { ViewPickViewModel(services) }
    val ui by pvm.state.collectAsState()
    val shown = remember(stored) {
        val entries = io.github.lenticualrstone.civilight.feature.library.shelf.flat.ViewPick.entries()
        entries[io.github.lenticualrstone.civilight.feature.library.shelf.flat.ViewPick.currentIndex(entries, stored)].style
    }
    Box(Modifier.fillMaxSize().background(CivilightTheme.colors.bg)) {
        androidx.compose.foundation.layout.BoxWithConstraints(Modifier.fillMaxSize().systemBarsPadding()) {
            io.github.lenticualrstone.civilight.feature.library.shelf.flat.StylePreview(shown, ui, maxWidth, maxHeight)
        }
        if (ui.loaded) io.github.lenticualrstone.civilight.feature.library.shelf.flat.LibraryViewPicker(ui, stored, onApply, onCancel)
    }
}
