package io.github.lenticualrstone.civilight.feature.library.newproject

import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.zIndex
import io.github.lenticualrstone.civilight.designsystem.component.ButtonRow
import io.github.lenticualrstone.civilight.designsystem.component.ButtonVariant
import io.github.lenticualrstone.civilight.designsystem.component.CivilightButton
import io.github.lenticualrstone.civilight.designsystem.component.CivilightIconButton
import io.github.lenticualrstone.civilight.designsystem.component.CivilightText
import io.github.lenticualrstone.civilight.designsystem.component.CivilightTextField
import io.github.lenticualrstone.civilight.designsystem.component.FilterChip
import io.github.lenticualrstone.civilight.designsystem.component.SectionLabel
import io.github.lenticualrstone.civilight.designsystem.component.SheetHeader
import io.github.lenticualrstone.civilight.designsystem.component.SheetScrollBody
import io.github.lenticualrstone.civilight.designsystem.component.TextAction
import io.github.lenticualrstone.civilight.designsystem.foundation.PressAction
import io.github.lenticualrstone.civilight.designsystem.foundation.insetOutline
import io.github.lenticualrstone.civilight.designsystem.foundation.pressable
import io.github.lenticualrstone.civilight.designsystem.icon.CivilightIcon
import io.github.lenticualrstone.civilight.designsystem.icon.IconId
import io.github.lenticualrstone.civilight.designsystem.theme.CivilightTheme
import io.github.lenticualrstone.civilight.designsystem.theme.HapticToken
import io.github.lenticualrstone.civilight.designsystem.theme.rememberHaptics
import io.github.lenticualrstone.civilight.model.cast.DatePrecision
import io.github.lenticualrstone.civilight.model.cast.FieldLinkTargetKind
import io.github.lenticualrstone.civilight.model.cast.FieldType
import io.github.lenticualrstone.civilight.model.project.FieldBundle
import io.github.lenticualrstone.civilight.navigation.SheetKey
import io.github.lenticualrstone.civilight.ui.feature.SheetScope
import kotlinx.serialization.Serializable

/** (0.9.0) Separate popup modal sheet for customizing character, nation/faction, and event attributes before project creation. */
@Serializable
data object CustomFieldsEditorSheet : SheetKey

private enum class CustomFieldsTab(val label: String) {
    CHARACTER("인물"),
    FACTION("국가 · 세력"),
    EVENT("사건"),
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun SheetScope.CustomFieldsEditorContent(
    initialCharacterFields: List<CustomFieldDraft>,
    initialFactionFields: List<CustomFieldDraft>,
    initialEventFields: List<CustomFieldDraft>,
    onApply: (List<CustomFieldDraft>, List<CustomFieldDraft>, List<CustomFieldDraft>) -> Unit,
) {
    val scope = this
    val colors = CivilightTheme.colors
    val type = CivilightTheme.type
    val haptics = rememberHaptics()

    var activeTab by remember { mutableStateOf(CustomFieldsTab.CHARACTER) }
    var charFields by remember(initialCharacterFields) { mutableStateOf(initialCharacterFields) }
    var factionFields by remember(initialFactionFields) { mutableStateOf(initialFactionFields) }
    var eventFields by remember(initialEventFields) { mutableStateOf(initialEventFields) }
    var nextIdSeq by remember {
        mutableIntStateOf(initialCharacterFields.size + initialFactionFields.size + initialEventFields.size + 1)
    }

    val fields: List<CustomFieldDraft> = when (activeTab) {
        CustomFieldsTab.CHARACTER -> charFields
        CustomFieldsTab.FACTION -> factionFields
        CustomFieldsTab.EVENT -> eventFields
    }

    fun setFields(next: List<CustomFieldDraft>) {
        when (activeTab) {
            CustomFieldsTab.CHARACTER -> charFields = next
            CustomFieldsTab.FACTION -> factionFields = next
            CustomFieldsTab.EVENT -> eventFields = next
        }
    }

    // Inline add / edit composer state
    var composerOpen by remember { mutableStateOf(false) }
    var editingIndex by remember { mutableStateOf<Int?>(null) }
    var editName by remember { mutableStateOf("") }
    var editType by remember { mutableStateOf(FieldType.SHORT_TEXT) }
    var editUnit by remember { mutableStateOf("") }
    var editOptionsText by remember { mutableStateOf("") }
    var editAllowFreeText by remember { mutableStateOf(true) }
    var editDatePrecision by remember { mutableStateOf(DatePrecision.YEAR) }
    var editLinkTarget by remember { mutableStateOf(FieldLinkTargetKind.FACTION) }
    var editInHeader by remember { mutableStateOf(false) }
    var editInList by remember { mutableStateOf(false) }
    var editInFilter by remember { mutableStateOf(false) }
    var editIsSecret by remember { mutableStateOf(false) }

    // Drag-and-drop state
    var draggingId by remember { mutableStateOf<String?>(null) }
    var dragOffsetY by remember { mutableFloatStateOf(0f) }
    var rowHeightPx by remember { mutableFloatStateOf(160f) }

    fun switchTab(tab: CustomFieldsTab) {
        if (activeTab == tab) return
        activeTab = tab
        composerOpen = false
        editingIndex = null
        draggingId = null
        dragOffsetY = 0f
    }

    fun openAddComposer() {
        editingIndex = null
        editName = ""
        editType = FieldType.SHORT_TEXT
        editUnit = ""
        editOptionsText = ""
        editAllowFreeText = true
        editDatePrecision = DatePrecision.YEAR
        editLinkTarget = if (activeTab == CustomFieldsTab.FACTION) FieldLinkTargetKind.PLACE else FieldLinkTargetKind.FACTION
        editInHeader = false
        editInList = false
        editInFilter = false
        editIsSecret = false
        composerOpen = true
    }

    fun openEditComposer(index: Int) {
        val f = fields.getOrNull(index) ?: return
        editingIndex = index
        editName = f.name
        editType = if (f.type == FieldType.CALC) FieldType.NUMBER else f.type
        editUnit = f.unit
        editOptionsText = f.options.joinToString(", ")
        editAllowFreeText = f.allowFreeText
        editDatePrecision = f.datePrecision
        editLinkTarget = f.linkTargetKind
        editInHeader = f.inHeader
        editInList = f.inList
        editInFilter = f.inFilter
        editIsSecret = f.isSecret
        composerOpen = true
    }

    fun commitComposer() {
        val cleanName = editName.trim()
        if (cleanName.isEmpty()) return
        val parsedOptions = editOptionsText.split(',', '·', '\n').map { it.trim() }.filter { it.isNotEmpty() }.distinct()
        val idx = editingIndex
        if (idx != null && idx in fields.indices) {
            val prev = fields[idx]
            val updated = prev.copy(
                name = cleanName,
                type = editType,
                unit = editUnit.trim(),
                options = parsedOptions,
                allowFreeText = editAllowFreeText,
                datePrecision = editDatePrecision,
                linkTargetKind = editLinkTarget,
                inHeader = editInHeader,
                inList = editInList,
                inFilter = editInFilter,
                isSecret = editIsSecret,
                calcSourceOrigin = if (editType == FieldType.CALC) prev.calcSourceOrigin else null,
            )
            setFields(fields.toMutableList().apply { set(idx, updated) })
        } else {
            val id = "u-${nextIdSeq++}"
            setFields(
                fields + CustomFieldDraft(
                    id = id,
                    name = cleanName,
                    type = editType,
                    unit = editUnit.trim(),
                    options = parsedOptions,
                    allowFreeText = editAllowFreeText,
                    datePrecision = editDatePrecision,
                    linkTargetKind = editLinkTarget,
                    inHeader = editInHeader,
                    inList = editInList,
                    inFilter = editInFilter,
                    isSecret = editIsSecret,
                ),
            )
        }
        haptics.perform(HapticToken.TICK)
        composerOpen = false
    }

    SheetHeader(
        title = "인물 · 국가 · 사건 속성 구성",
        onClose = scope::close,
        closeLabel = NewProjectCopy.CLOSE,
    )
    SheetScrollBody(Modifier.padding(top = 8.dp)) {
        // 3-kind tab bar (인물 / 국가 · 세력 / 사건)
        Row(
            Modifier
                .fillMaxWidth()
                .horizontalScroll(rememberScrollState()),
            horizontalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            val counts = mapOf(
                CustomFieldsTab.CHARACTER to charFields.size,
                CustomFieldsTab.FACTION to factionFields.size,
                CustomFieldsTab.EVENT to eventFields.size,
            )
            CustomFieldsTab.entries.forEach { tab ->
                FilterChip(
                    label = "${tab.label} (${counts.getValue(tab)})",
                    selected = activeTab == tab,
                    onClick = { switchTab(tab) },
                )
            }
        }

        Spacer(Modifier.height(10.dp))

        // Quick preset seeds per tab
        val tabHint = when (activeTab) {
            CustomFieldsTab.CHARACTER -> "프리셋에서 시작하거나 드래그로 순서 변경 · 속성 추가"
            CustomFieldsTab.FACTION -> "공통 목록을 구성해 두면 국가 · 기업 · 무장단체 각 페이지에서 필요한 속성만 토글 가능"
            CustomFieldsTab.EVENT -> "공통 목록을 구성해 두면 전쟁 · 조약 · 재해 등 사건 페이지마다 필요한 속성만 토글 가능"
        }
        CivilightText(tabHint, type.small, color = colors.ink3)
        Spacer(Modifier.height(8.dp))
        Row(
            Modifier
                .fillMaxWidth()
                .horizontalScroll(rememberScrollState()),
            horizontalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            when (activeTab) {
                CustomFieldsTab.CHARACTER -> {
                    FilterChip(label = "기본", selected = false, onClick = { setFields(CustomFieldSeeds.fromBundle(FieldBundle.BASIC)) })
                    FilterChip(label = "게임 프로필", selected = false, onClick = { setFields(CustomFieldSeeds.fromBundle(FieldBundle.GAME_PROFILE)) })
                    FilterChip(label = "서브컬처 프로필", selected = false, onClick = { setFields(CustomFieldSeeds.subculturePreset()) })
                    FilterChip(label = "비우기", selected = false, onClick = { setFields(emptyList()) })
                }
                CustomFieldsTab.FACTION -> {
                    FilterChip(label = "통합 (전체)", selected = false, onClick = { setFields(CustomFieldSeeds.factionAllPreset()) })
                    FilterChip(label = "국가", selected = false, onClick = { setFields(CustomFieldSeeds.nationPreset()) })
                    FilterChip(label = "일반 세력", selected = false, onClick = { setFields(CustomFieldSeeds.factionPreset()) })
                    FilterChip(label = "기업", selected = false, onClick = { setFields(CustomFieldSeeds.corpPreset()) })
                    FilterChip(label = "무장단체", selected = false, onClick = { setFields(CustomFieldSeeds.armedPreset()) })
                    FilterChip(label = "비우기", selected = false, onClick = { setFields(emptyList()) })
                }
                CustomFieldsTab.EVENT -> {
                    FilterChip(label = "통합 (전체)", selected = false, onClick = { setFields(CustomFieldSeeds.eventAllPreset()) })
                    FilterChip(label = "사건 공통", selected = false, onClick = { setFields(CustomFieldSeeds.eventCommonPreset()) })
                    FilterChip(label = "전쟁 · 전투", selected = false, onClick = { setFields(CustomFieldSeeds.eventWarPreset()) })
                    FilterChip(label = "정치 · 조약", selected = false, onClick = { setFields(CustomFieldSeeds.eventPoliticsPreset()) })
                    FilterChip(label = "재해 · 사고", selected = false, onClick = { setFields(CustomFieldSeeds.eventDisasterPreset()) })
                    FilterChip(label = "비우기", selected = false, onClick = { setFields(emptyList()) })
                }
            }
        }

        Spacer(Modifier.height(14.dp))

        // Add / edit inline composer card
        if (composerOpen) {
            val composerShape = RoundedCornerShape(18.dp)
            Column(
                Modifier
                    .fillMaxWidth()
                    .clip(composerShape)
                    .background(colors.raise)
                    .insetOutline(colors.acc.copy(alpha = 0.55f), 1.dp, composerShape)
                    .padding(14.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Row(
                    Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    CivilightText(
                        if (editingIndex != null) "속성 수정" else "새 속성 추가",
                        type.itemTitleCompact.copy(fontWeight = FontWeight.SemiBold),
                        color = colors.ink,
                    )
                    TextAction("닫기", { composerOpen = false }, color = colors.ink3)
                }

                CivilightTextField(
                    value = editName,
                    onValueChange = { editName = it },
                    label = "속성 이름",
                    placeholder = "예: 신장, 쓰리사이즈, 혈액형, 무기, 말투",
                )

                CivilightText("유형", type.small, color = colors.ink3)
                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    EDITABLE_FIELD_TYPES.forEach { (ft, label) ->
                        FilterChip(
                            label = label,
                            selected = editType == ft,
                            onClick = { editType = ft },
                        )
                    }
                }

                when (editType) {
                    FieldType.NUMBER -> {
                        CivilightTextField(
                            value = editUnit,
                            onValueChange = { editUnit = it },
                            label = "단위 (선택)",
                            placeholder = "예: cm, kg, 세",
                        )
                    }
                    FieldType.CHOICE, FieldType.MULTI_CHOICE -> {
                        CivilightTextField(
                            value = editOptionsText,
                            onValueChange = { editOptionsText = it },
                            label = "선택지 (쉼표로 구분)",
                            placeholder = "예: 여, 남, 기타",
                        )
                        FilterChip(
                            label = if (editAllowFreeText) "직접 입력 허용 · 켜짐" else "직접 입력 허용 · 꺼짐",
                            selected = editAllowFreeText,
                            onClick = { editAllowFreeText = !editAllowFreeText },
                        )
                    }
                    FieldType.DATE -> {
                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            FilterChip("연도만", selected = editDatePrecision == DatePrecision.YEAR, onClick = { editDatePrecision = DatePrecision.YEAR })
                            FilterChip("연 · 월 · 일", selected = editDatePrecision == DatePrecision.YMD, onClick = { editDatePrecision = DatePrecision.YMD })
                        }
                    }
                    FieldType.LINK -> {
                        CivilightText("연결 대상", type.small, color = colors.ink3)
                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            FilterChip("세력", selected = editLinkTarget == FieldLinkTargetKind.FACTION, onClick = { editLinkTarget = FieldLinkTargetKind.FACTION })
                            FilterChip("장소", selected = editLinkTarget == FieldLinkTargetKind.PLACE, onClick = { editLinkTarget = FieldLinkTargetKind.PLACE })
                            FilterChip("용어", selected = editLinkTarget == FieldLinkTargetKind.TERM, onClick = { editLinkTarget = FieldLinkTargetKind.TERM })
                        }
                    }
                    else -> Unit
                }

                CivilightText("표시 위치 · 옵션", type.small, color = colors.ink3)
                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    FilterChip("상단 요약", selected = editInHeader, onClick = { editInHeader = !editInHeader })
                    FilterChip("목록 표시", selected = editInList, onClick = { editInList = !editInList })
                    FilterChip("필터", selected = editInFilter, onClick = { editInFilter = !editInFilter })
                    FilterChip("비밀 탭", selected = editIsSecret, onClick = { editIsSecret = !editIsSecret })
                }

                ButtonRow(Modifier.fillMaxWidth()) {
                    CivilightButton("취소", { composerOpen = false }, Modifier.weight(1f), variant = ButtonVariant.GHOST)
                    CivilightButton(
                        text = if (editingIndex != null) "수정 완료" else "속성 추가",
                        onClick = ::commitComposer,
                        modifier = Modifier.weight(1f),
                        variant = ButtonVariant.PRIMARY,
                        enabled = editName.isNotBlank(),
                    )
                }
            }
            Spacer(Modifier.height(14.dp))
        }

        // Section header + "+ 속성 추가" button
        Row(
            Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            SectionLabel("배치된 속성 · ${fields.size}")
            if (!composerOpen) {
                CivilightButton(
                    text = "속성 추가",
                    onClick = ::openAddComposer,
                    variant = ButtonVariant.COMPACT_PRIMARY,
                    icon = IconId.Plus,
                )
            }
        }
        Spacer(Modifier.height(8.dp))

        if (fields.isEmpty()) {
            Box(
                Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(16.dp))
                    .background(colors.tint)
                    .padding(horizontal = 16.dp, vertical = 20.dp),
                contentAlignment = Alignment.Center,
            ) {
                CivilightText("배치된 속성 없음 · 위 버튼으로 추가하거나 프리셋 선택", type.small, color = colors.ink3)
            }
        } else {
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                fields.forEachIndexed { index, item ->
                    val isDragging = draggingId == item.id
                    val cardShape = RoundedCornerShape(14.dp)
                    Row(
                        Modifier
                            .fillMaxWidth()
                            .zIndex(if (isDragging) 2f else 0f)
                            .graphicsLayer {
                                if (isDragging) {
                                    translationY = dragOffsetY
                                    scaleX = 1.015f
                                    scaleY = 1.015f
                                }
                            }
                            .onGloballyPositioned { coords ->
                                if (coords.size.height > 0) rowHeightPx = coords.size.height.toFloat() + 18f
                            }
                            .clip(cardShape)
                            .background(if (isDragging) colors.sel else colors.raise)
                            .insetOutline(if (isDragging) colors.acc else colors.line, 1.dp, cardShape)
                            .heightIn(min = 52.dp)
                            .padding(horizontal = 10.dp, vertical = 8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        // Tactile drag-and-drop handle (IconId.Grip)
                        Box(
                            Modifier
                                .size(34.dp)
                                .clip(RoundedCornerShape(8.dp))
                                .pointerInput(activeTab, item.id, fields.size) {
                                    detectDragGestures(
                                        onDragStart = {
                                            draggingId = item.id
                                            dragOffsetY = 0f
                                            haptics.perform(HapticToken.TICK)
                                        },
                                        onDrag = { change, dragAmount ->
                                            change.consume()
                                            dragOffsetY += dragAmount.y
                                            val curList = when (activeTab) {
                                                CustomFieldsTab.CHARACTER -> charFields
                                                CustomFieldsTab.FACTION -> factionFields
                                                CustomFieldsTab.EVENT -> eventFields
                                            }
                                            val curIdx = curList.indexOfFirst { it.id == item.id }
                                            if (curIdx < 0) return@detectDragGestures
                                            val threshold = (rowHeightPx * 0.6f).coerceAtLeast(48f)
                                            if (dragOffsetY > threshold && curIdx < curList.lastIndex) {
                                                setFields(CustomFieldSeeds.move(curList, curIdx, curIdx + 1))
                                                dragOffsetY -= rowHeightPx
                                                haptics.perform(HapticToken.TICK)
                                            } else if (dragOffsetY < -threshold && curIdx > 0) {
                                                setFields(CustomFieldSeeds.move(curList, curIdx, curIdx - 1))
                                                dragOffsetY += rowHeightPx
                                                haptics.perform(HapticToken.TICK)
                                            }
                                        },
                                        onDragEnd = {
                                            draggingId = null
                                            dragOffsetY = 0f
                                        },
                                        onDragCancel = {
                                            draggingId = null
                                            dragOffsetY = 0f
                                        },
                                    )
                                },
                            contentAlignment = Alignment.Center,
                        ) {
                            CivilightIcon(
                                IconId.Grip,
                                contentDescription = "드래그해 순서 변경",
                                size = 18.dp,
                                tint = if (isDragging) colors.acc else colors.ink3,
                            )
                        }

                        // Tappable body to edit this attribute
                        Column(
                            Modifier
                                .weight(1f)
                                .pressable(PressAction.Click(onClick = { openEditComposer(index) }), role = Role.Button, scaleOnPress = false),
                            verticalArrangement = Arrangement.spacedBy(3.dp),
                        ) {
                            Row(
                                horizontalArrangement = Arrangement.spacedBy(6.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                CivilightText(
                                    item.name,
                                    type.itemTitleCompact.copy(fontWeight = FontWeight.Medium),
                                    color = colors.ink,
                                    maxLines = 1,
                                )
                                Box(
                                    Modifier
                                        .clip(CircleShape)
                                        .background(colors.tint)
                                        .padding(horizontal = 7.dp, vertical = 1.dp),
                                ) {
                                    CivilightText(fieldTypeSummary(item), type.small, color = colors.ink2, maxLines = 1)
                                }
                            }
                            val badges = buildList {
                                if (item.inHeader) add("상단")
                                if (item.inList) add("목록")
                                if (item.inFilter) add("필터")
                                if (item.isSecret) add("비밀")
                            }
                            if (badges.isNotEmpty()) {
                                CivilightText(badges.joinToString(" · "), type.small, color = colors.ink3, maxLines = 1)
                            }
                        }

                        // Quick 1-tap reorder fallback + delete
                        if (index > 0) {
                            TextAction("↑", {
                                setFields(CustomFieldSeeds.move(fields, index, index - 1))
                                haptics.perform(HapticToken.TICK)
                            }, color = colors.ink2)
                        }
                        if (index < fields.lastIndex) {
                            TextAction("↓", {
                                setFields(CustomFieldSeeds.move(fields, index, index + 1))
                                haptics.perform(HapticToken.TICK)
                            }, color = colors.ink2)
                        }
                        CivilightIconButton(
                            IconId.X,
                            "속성 삭제",
                            onClick = {
                                setFields(fields.filterIndexed { i, _ -> i != index })
                                if (editingIndex == index) composerOpen = false
                            },
                            tint = colors.ink3,
                        )
                    }
                }
            }
        }

        Spacer(Modifier.height(18.dp))
        val applyLabel = if (factionFields.isEmpty() && eventFields.isEmpty()) {
            "적용 (${charFields.size}개)"
        } else {
            val summary = buildList {
                add("인물 ${charFields.size}")
                if (factionFields.isNotEmpty()) add("국가 ${factionFields.size}")
                if (eventFields.isNotEmpty()) add("사건 ${eventFields.size}")
            }.joinToString(" · ")
            "적용 ($summary)"
        }
        ButtonRow(Modifier.fillMaxWidth()) {
            CivilightButton("취소", scope::close, Modifier.weight(1f), variant = ButtonVariant.GHOST)
            CivilightButton(
                text = applyLabel,
                onClick = {
                    onApply(charFields, factionFields, eventFields)
                    scope.close()
                },
                modifier = Modifier.weight(1f),
                variant = ButtonVariant.PRIMARY,
            )
        }
        Spacer(Modifier.height(8.dp))
    }
}

private val EDITABLE_FIELD_TYPES: List<Pair<FieldType, String>> = listOf(
    FieldType.SHORT_TEXT to "짧은 글",
    FieldType.LONG_TEXT to "긴 글",
    FieldType.NUMBER to "숫자",
    FieldType.CHOICE to "단일 선택",
    FieldType.MULTI_CHOICE to "다중 선택",
    FieldType.DATE to "날짜",
    FieldType.ANNIVERSARY to "기념일",
    FieldType.LINK to "연결",
)

private fun fieldTypeSummary(item: CustomFieldDraft): String = when (item.type) {
    FieldType.SHORT_TEXT -> "짧은 글"
    FieldType.LONG_TEXT -> "긴 글"
    FieldType.NUMBER -> if (item.unit.isNotBlank()) "숫자 · ${item.unit}" else "숫자"
    FieldType.CHOICE -> if (item.options.isNotEmpty()) "선택 (${item.options.size})" else "단일 선택"
    FieldType.MULTI_CHOICE -> if (item.options.isNotEmpty()) "다중 선택 (${item.options.size})" else "다중 선택"
    FieldType.DATE -> if (item.datePrecision == DatePrecision.YMD) "날짜 · 연월일" else "날짜 · 연도"
    FieldType.ANNIVERSARY -> "기념일"
    FieldType.LINK -> when (item.linkTargetKind) {
        FieldLinkTargetKind.FACTION -> "연결 · 세력"
        FieldLinkTargetKind.PLACE -> "연결 · 장소"
        FieldLinkTargetKind.TERM -> "연결 · 용어"
    }
    FieldType.CALC -> "계산"
}
