package io.github.lenticualrstone.civilight.feature.cast.profile

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import io.github.lenticualrstone.civilight.designsystem.component.ButtonVariant
import io.github.lenticualrstone.civilight.designsystem.component.CivilightButton
import io.github.lenticualrstone.civilight.designsystem.component.CivilightText
import io.github.lenticualrstone.civilight.designsystem.component.CivilightTextField
import io.github.lenticualrstone.civilight.designsystem.component.SheetHeader
import io.github.lenticualrstone.civilight.designsystem.component.SheetScrollBody
import io.github.lenticualrstone.civilight.designsystem.foundation.insetOutline
import io.github.lenticualrstone.civilight.designsystem.foundation.pressable
import io.github.lenticualrstone.civilight.designsystem.icon.CivilightIcon
import io.github.lenticualrstone.civilight.designsystem.icon.IconId
import io.github.lenticualrstone.civilight.designsystem.theme.CivilightTheme
import io.github.lenticualrstone.civilight.domain.cast.Appearances
import io.github.lenticualrstone.civilight.domain.cast.EditContext
import io.github.lenticualrstone.civilight.domain.cast.StoryLabels
import io.github.lenticualrstone.civilight.domain.cast.field.FieldDefinitions
import io.github.lenticualrstone.civilight.domain.cast.field.FieldValueEdits
import io.github.lenticualrstone.civilight.domain.cast.field.NewField
import io.github.lenticualrstone.civilight.domain.story.units.UnitCodes
import io.github.lenticualrstone.civilight.model.Key
import io.github.lenticualrstone.civilight.model.OrderKeys
import io.github.lenticualrstone.civilight.model.cast.EntityKind
import io.github.lenticualrstone.civilight.model.cast.EntityRef
import io.github.lenticualrstone.civilight.model.cast.FieldPayload
import io.github.lenticualrstone.civilight.model.cast.FieldType
import io.github.lenticualrstone.civilight.model.cast.FieldValue
import io.github.lenticualrstone.civilight.model.cast.RelationEndKind
import io.github.lenticualrstone.civilight.model.doc.ProjectDoc
import io.github.lenticualrstone.civilight.model.script.BlockKind
import io.github.lenticualrstone.civilight.model.text.DocBlock
import io.github.lenticualrstone.civilight.model.text.TextRun
import io.github.lenticualrstone.civilight.model.text.docText
import io.github.lenticualrstone.civilight.navigation.Script
import io.github.lenticualrstone.civilight.navigation.SettingsTtsModels
import io.github.lenticualrstone.civilight.navigation.SheetKey
import io.github.lenticualrstone.civilight.ui.feature.AiTextResult
import io.github.lenticualrstone.civilight.ui.feature.AnalysisModelId
import io.github.lenticualrstone.civilight.ui.feature.FeatureDeps
import io.github.lenticualrstone.civilight.ui.feature.IllustrationAnalysisResult
import io.github.lenticualrstone.civilight.ui.feature.MeasuredValue
import io.github.lenticualrstone.civilight.ui.feature.SemanticMatch
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable

/**
 * Local sheet key for the 2-tab Character AI Intelligence sheet:
 * - Tab 0: Instant 0-MB manuscript/profile character analytics + Gemini Nano briefing + semantic dialogue search
 * - Tab 1: On-device WD Tagger v3 character illustration appearance & height-linked body/3-size estimation
 */
@Serializable
internal data class IllustrationAnalysisSheet(
    val projectKey: Key,
    val characterKey: Key,
    val imageHash: String? = null,
    val initialHeightCm: Int? = null,
) : SheetKey

private data class CharacterDialogueLine(
    val sceneKey: Key,
    val sceneTitle: String,
    val text: String,
)

private data class CharacterLocalInsights(
    val characterName: String,
    val oneLiner: String,
    val speechSummary: String,
    val dialogueCount: Int,
    val avgDialogueChars: Int,
    val totalSpokenChars: Int,
    val appearingSceneCount: Int,
    val totalSceneCount: Int,
    val lastEpisodeLabel: String?,
    val speechStyleLabel: String,
    val punctuationSummary: String,
    val topEndings: List<Pair<String, Int>>,
    val relationCount: Int,
    val relationPreview: List<String>,
    val emptyFieldNames: List<String>,
    val filledFieldSummary: List<String>,
    val spokenLines: List<CharacterDialogueLine>,
)

private fun buildCharacterInsights(
    doc: ProjectDoc,
    characterKey: Key,
    hiddenUnlocked: Boolean,
): CharacterLocalInsights {
    val character = doc.index.character(characterKey)
    val charName = character?.name?.ifBlank { "이름 없음" } ?: "인물"
    val liveScenes = doc.manuscript.liveScenes.filter {
        hiddenUnlocked || !(it.hidden || doc.index.ancestors(it).any { a -> a.hidden })
    }
    val codes = UnitCodes(doc)
    val spokenLines = ArrayList<CharacterDialogueLine>()

    for (scene in liveScenes) {
        val epPrefix = codes.episodeOf(scene)?.let(codes::episodeCode)
            ?: StoryLabels.episodeCodeOf(doc, scene.key)
        val sceneLabel = buildString {
            if (!epPrefix.isNullOrBlank()) {
                append(epPrefix)
                append(" · ")
            }
            append((scene.title ?: "").ifBlank { "무제 씬" })
        }
        for (block in doc.manuscript.liveBlocksOf(scene.key)) {
            if (block.kind.known == BlockKind.DIALOGUE && block.speakerKey == characterKey) {
                val txt = block.runs.joinToString("") { it.shownText }.trim()
                if (txt.isNotEmpty()) {
                    spokenLines += CharacterDialogueLine(scene.key, sceneLabel, txt)
                }
            }
            for (opt in block.options) {
                if (opt.speakerKey == characterKey) {
                    val txt = opt.runs.joinToString("") { it.shownText }.trim()
                    if (txt.isNotEmpty()) {
                        spokenLines += CharacterDialogueLine(scene.key, sceneLabel, txt)
                    }
                }
            }
        }
    }

    val bars = Appearances.of(doc, characterKey, hiddenUnlocked)
    val appearingScenes = Appearances.scenesByCharacter(doc, hiddenUnlocked)[characterKey]?.size ?: 0
    val totalChars = spokenLines.sumOf { it.text.length }
    val avgChars = if (spokenLines.isNotEmpty()) totalChars / spokenLines.size else 0

    var politeCount = 0
    var casualCount = 0
    var formalPlainCount = 0
    var questionCount = 0
    var exclaimCount = 0
    val endingFreq = HashMap<String, Int>()

    for (line in spokenLines) {
        val trimmed = line.text.trim()
        if ('?' in trimmed) questionCount++
        if ('!' in trimmed) exclaimCount++
        val clean = trimmed.trimEnd('.', '!', '?', '~', '…', '"', '\'', '”', '’', ' ')
        if (clean.isEmpty()) continue
        when {
            clean.endsWith("습니다") || clean.endsWith("ㅂ니다") || clean.endsWith("시오") ||
                clean.endsWith("세요") || clean.endsWith("해요") || clean.endsWith("예요") ||
                clean.endsWith("이에요") || clean.endsWith("군요") || clean.endsWith("네요") ||
                clean.endsWith("까요") || clean.endsWith("지요") || clean.endsWith("죠") ||
                clean.endsWith("어요") || clean.endsWith("아요") -> politeCount++
            clean.endsWith("다") || clean.endsWith("군") || clean.endsWith("네") || clean.endsWith("라") -> formalPlainCount++
            else -> casualCount++
        }
        val tail = clean.takeLast(minOf(2, clean.length))
        if (tail.isNotBlank()) {
            endingFreq[tail] = (endingFreq[tail] ?: 0) + 1
        }
    }

    val speechStyleLabel = if (spokenLines.isEmpty()) {
        "대사 기록 없음"
    } else {
        val total = spokenLines.size.coerceAtLeast(1)
        val pPct = politeCount * 100 / total
        val cPct = casualCount * 100 / total
        val fPct = (100 - pPct - cPct).coerceAtLeast(0)
        when {
            pPct >= 55 -> "존댓말 중심 ($pPct%)"
            cPct >= 55 -> "반말 · 구어 중심 ($cPct%)"
            fPct >= 50 -> "평서 · 하오/해라체 ($fPct%)"
            else -> "혼용 말투 (존댓말 $pPct% · 반말 $cPct%)"
        }
    }

    val punctuationSummary = if (spokenLines.isEmpty()) {
        "집계 전"
    } else {
        val qPct = questionCount * 100 / spokenLines.size
        val ePct = exclaimCount * 100 / spokenLines.size
        "의문문 $qPct% · 감탄 $ePct%"
    }

    val topEndings = endingFreq.entries
        .sortedByDescending { it.value }
        .take(4)
        .map { "-${it.key}" to it.value }

    val selfRef = EntityRef(RelationEndKind.CHARACTER, characterKey)
    val partnerCharacters = doc.cast.relations.mapNotNull { rel ->
        val otherRef = rel.otherEnd(selfRef) ?: return@mapNotNull null
        if (otherRef.kind.known != RelationEndKind.CHARACTER) return@mapNotNull null
        val other = doc.index.character(otherRef.key) ?: return@mapNotNull null
        if (other.deletedAt != null) return@mapNotNull null
        if (!hiddenUnlocked && other.hidden) return@mapNotNull null
        other
    }
    val relationPreview = partnerCharacters.take(5).map { it.name.ifBlank { "이름 없음" } }.distinct()

    val charDefs = doc.project.fieldDefs.filter { def ->
        def.deletedAt == null &&
            !def.definitionHidden &&
            def.entityKind.known == EntityKind.CHARACTER &&
            (def.scopeCharacterKey == null || def.scopeCharacterKey == characterKey) &&
            (hiddenUnlocked || !def.isSecret)
    }.sortedBy { it.order }

    val emptyFieldNames = ArrayList<String>()
    val filledFieldSummary = ArrayList<String>()
    val fieldMap = character?.fields.orEmpty()
    for (def in charDefs) {
        if (def.type.known == FieldType.CALC) continue
        val v = fieldMap[def.key]
        if (v == null) {
            emptyFieldNames += def.name
        } else {
            val preview = when (val p = v.payload) {
                is FieldPayload.Texts -> p.values.filter { it.isNotBlank() }.joinToString(", ")
                is FieldPayload.Number -> if (def.unit.isNullOrBlank()) p.value else "${p.value} ${def.unit}"
                is FieldPayload.Rich -> p.doc.docText.trim()
                else -> ""
            }
            if (preview.isNotBlank() && filledFieldSummary.size < 6) {
                filledFieldSummary += "${def.name}: $preview"
            }
        }
    }

    return CharacterLocalInsights(
        characterName = charName,
        oneLiner = character?.oneLiner.orEmpty(),
        speechSummary = character?.speechSummary.orEmpty(),
        dialogueCount = spokenLines.size,
        avgDialogueChars = avgChars,
        totalSpokenChars = totalChars,
        appearingSceneCount = appearingScenes,
        totalSceneCount = liveScenes.size,
        lastEpisodeLabel = bars.last?.episodeLabel?.takeIf { it.isNotBlank() },
        speechStyleLabel = speechStyleLabel,
        punctuationSummary = punctuationSummary,
        topEndings = topEndings,
        relationCount = partnerCharacters.size,
        relationPreview = relationPreview,
        emptyFieldNames = emptyFieldNames,
        filledFieldSummary = filledFieldSummary,
        spokenLines = spokenLines,
    )
}

internal fun applyIllustrationResultToCharacter(
    doc: ProjectDoc,
    characterKey: Key,
    result: IllustrationAnalysisResult,
    ctx: EditContext,
): ProjectDoc {
    var cur = doc
    val charDefs = {
        cur.project.fieldDefs.filter {
            it.deletedAt == null &&
                it.entityKind.known == EntityKind.CHARACTER &&
                (it.scopeCharacterKey == null || it.scopeCharacterKey == characterKey)
        }
    }

    fun writeTextOrNumber(targetNames: List<String>, fallbackName: String, textValue: String, numberValue: String? = null, unit: String? = null) {
        if (textValue.isBlank()) return
        val existing = charDefs().firstOrNull { def -> targetNames.any { def.name.equals(it, ignoreCase = true) } }
        val def = if (existing != null) {
            existing
        } else {
            val fieldType = if (numberValue != null) FieldType.NUMBER else FieldType.SHORT_TEXT
            val (nextDoc, created) = FieldDefinitions.add(
                cur,
                NewField(
                    name = fallbackName,
                    type = fieldType,
                    entityKind = EntityKind.CHARACTER,
                    unit = unit,
                ),
                ctx,
            )
            cur = nextDoc
            created
        }
        val payload: FieldPayload? = when (def.type.known) {
            FieldType.NUMBER -> numberValue?.let { FieldPayload.Number(it) }
            FieldType.SHORT_TEXT -> FieldPayload.Texts(listOf(textValue))
            FieldType.LONG_TEXT -> FieldPayload.Rich(listOf(DocBlock(key = io.github.lenticualrstone.civilight.model.Keys.newKey(), order = io.github.lenticualrstone.civilight.model.OrderKeys.between(null, null), runs = listOf(TextRun.Plain(textValue)))))
            else -> null
        }
        if (payload != null) {
            cur = FieldValueEdits.setBase(cur, EntityKind.CHARACTER, characterKey, def.key, FieldValue.of(payload), ctx)
        }
    }

    // 1) Height
    writeTextOrNumber(
        targetNames = listOf("키", "신장"),
        fallbackName = "신장",
        textValue = "${result.heightUsedCm} cm",
        numberValue = result.heightUsedCm.toString(),
        unit = "cm",
    )

    // 2) 3-size (only when at least one dimension is actually measured)
    if (result.bust.isMeasured || result.waist.isMeasured || result.hips.isMeasured) {
        writeTextOrNumber(
            targetNames = listOf("쓰리사이즈", "신체 사이즈", "신체 치수", "체형"),
            fallbackName = "쓰리사이즈",
            textValue = result.summaryLine,
        )
    }

    // 3) Appearance tags
    val appearance = (result.hairTags + result.eyeTags + result.bodyTags)
        .distinct()
        .take(8)
        .joinToString(", ")
    if (appearance.isNotBlank()) {
        writeTextOrNumber(
            targetNames = listOf("외형", "외모", "인상"),
            fallbackName = "외형",
            textValue = appearance,
        )
    }
    return cur
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun androidx.compose.foundation.layout.ColumnScope.IllustrationAnalysisContent(
    sheet: IllustrationAnalysisSheet,
    doc: ProjectDoc,
    hiddenUnlocked: Boolean,
    editable: Boolean,
    deps: FeatureDeps,
    onPickPortrait: (() -> Unit)? = null,
    onApplyResult: ((IllustrationAnalysisResult) -> Unit)? = null,
    onClose: () -> Unit,
) {
    val colors = CivilightTheme.colors
    val type = CivilightTheme.type
    val analysisBridge = deps.studioAnalysis
    val catalog by analysisBridge.analysisCatalog.collectAsState()
    val illustrationModelInstalled = AnalysisModelId.ILLUSTRATION_TAGGER in catalog.installedIds
    val manuscriptModelInstalled = AnalysisModelId.MANUSCRIPT_EMBEDDER in catalog.installedIds
    val scope = rememberCoroutineScope()

    var selectedTab by rememberSaveable(sheet.characterKey, sheet.imageHash) {
        mutableIntStateOf(if (sheet.imageHash != null) 1 else 0)
    }

    val insights = remember(doc, sheet.characterKey, hiddenUnlocked) {
        buildCharacterInsights(doc, sheet.characterKey, hiddenUnlocked)
    }

    // Tab 0 state (Gemini Nano briefing + semantic character dialogue search)
    var briefingBusy by remember { mutableStateOf(false) }
    var briefingResult by remember(sheet.characterKey) { mutableStateOf<AiTextResult?>(null) }
    var semanticQuery by rememberSaveable(sheet.characterKey) { mutableStateOf("") }
    var semanticBusy by remember { mutableStateOf(false) }
    var semanticMatches by remember(sheet.characterKey) { mutableStateOf<List<SemanticMatch>>(emptyList()) }

    // Tab 1 state (WD Tagger v3 + body dimension estimator)
    var heightText by rememberSaveable(sheet.characterKey) {
        mutableStateOf(sheet.initialHeightCm?.toString().orEmpty())
    }
    var busy by remember { mutableStateOf(false) }
    var result by remember(sheet.characterKey, sheet.imageHash) { mutableStateOf<IllustrationAnalysisResult?>(null) }
    var errorText by remember { mutableStateOf<String?>(null) }
    var appliedToast by remember { mutableStateOf(false) }

    fun runIllustrationAnalysis() {
        val hash = sheet.imageHash ?: return
        if (busy || !illustrationModelInstalled) return
        val file = deps.stores.blobs.fileOf(hash)
        if (file == null || !file.exists()) {
            errorText = "분석할 이미지 파일을 찾을 수 없음"
            return
        }
        val parsedHeight = heightText.filter { it.isDigit() }.toIntOrNull()?.coerceIn(120, 220)
        busy = true
        errorText = null
        appliedToast = false
        scope.launch {
            val out = withContext(Dispatchers.IO) {
                runCatching { analysisBridge.analyzeIllustration(file.readBytes(), parsedHeight) }.getOrNull()
            }
            if (out == null) {
                errorText = "이미지를 분석하지 못함 · 모델 상태 확인 필요"
            } else {
                result = out
            }
            busy = false
        }
    }

    fun runCharacterBriefing() {
        if (briefingBusy) return
        briefingBusy = true
        scope.launch {
            val dossier = buildString {
                appendLine("인물: ${insights.characterName}")
                if (insights.oneLiner.isNotBlank()) appendLine("한 줄 소개: ${insights.oneLiner}")
                if (insights.speechSummary.isNotBlank()) appendLine("말투 메모: ${insights.speechSummary}")
                if (insights.filledFieldSummary.isNotEmpty()) {
                    appendLine("주요 프로필: ${insights.filledFieldSummary.joinToString(" / ")}")
                }
                if (insights.relationPreview.isNotEmpty()) {
                    appendLine("관계 인물: ${insights.relationPreview.joinToString(", ")}")
                }
                appendLine("원고 등장: ${insights.appearingSceneCount}씬, 대사 ${insights.dialogueCount}줄 (${insights.speechStyleLabel})")
                if (insights.spokenLines.isNotEmpty()) {
                    appendLine("대표 대사:")
                    insights.spokenLines.take(8).forEach { line ->
                        appendLine("- [${line.sceneTitle}] ${line.text}")
                    }
                }
            }
            val summary = runCatching {
                deps.studioAi.summarizeScene("${insights.characterName} 인물 분석", dossier)
            }.getOrNull() ?: AiTextResult(
                text = "${insights.characterName}: ${insights.appearingSceneCount}개 씬 등장, 대사 ${insights.dialogueCount}줄 (${insights.speechStyleLabel})",
                engineLabel = "로컬 요약",
                usedOnDeviceModel = false,
            )
            briefingResult = summary
            briefingBusy = false
        }
    }

    fun runCharacterSemanticSearch() {
        val q = semanticQuery.trim()
        if (q.isEmpty() || semanticBusy || !manuscriptModelInstalled || insights.spokenLines.isEmpty()) return
        semanticBusy = true
        scope.launch {
            val passages = insights.spokenLines.mapIndexed { idx, line ->
                Triple("${line.sceneKey}#$idx", line.sceneTitle, line.text)
            }
            val hits = withContext(Dispatchers.Default) {
                runCatching { analysisBridge.searchSemantically(q, passages, topK = 5) }.getOrDefault(emptyList())
            }
            semanticMatches = hits
            semanticBusy = false
        }
    }

    LaunchedEffect(illustrationModelInstalled, sheet.imageHash, selectedTab) {
        if (selectedTab == 1 && sheet.imageHash != null && illustrationModelInstalled && result == null && !busy) {
            runIllustrationAnalysis()
        }
    }

    SheetHeader(title = "캐릭터 AI 인텔리전스", closeLabel = "닫기", onClose = onClose)
    SheetScrollBody {
        // 2-Tab Segmented Switcher
        val switchShape = RoundedCornerShape(14.dp)
        Row(
            Modifier
                .fillMaxWidth()
                .clip(switchShape)
                .background(colors.raise)
                .insetOutline(colors.line, 1.dp, switchShape)
                .padding(4.dp),
            horizontalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            IntelligenceTabPill(
                label = "인물 종합 분석",
                selected = selectedTab == 0,
                onClick = { selectedTab = 0 },
                modifier = Modifier.weight(1f),
            )
            IntelligenceTabPill(
                label = "일러스트 외형 · 체형",
                selected = selectedTab == 1,
                onClick = { selectedTab = 1 },
                modifier = Modifier.weight(1f),
            )
        }

        Spacer(Modifier.height(14.dp))

        if (selectedTab == 0) {
            val cardShape = RoundedCornerShape(20.dp)
            // Card 1: Instant 0-MB Manuscript & Setting Metrics
            Column(
                Modifier
                    .fillMaxWidth()
                    .clip(cardShape)
                    .background(colors.raise)
                    .insetOutline(colors.line, 1.dp, cardShape)
                    .padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Row(
                    Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    CivilightText(
                        "${insights.characterName} 원고 · 설정 진단",
                        type.itemTitleCompact.copy(fontWeight = FontWeight.SemiBold),
                        color = colors.ink,
                    )
                    CivilightText("즉시 로컬 분석", type.small, color = colors.acc)
                }

                StatLine(
                    "원고 대사량",
                    if (insights.dialogueCount > 0) {
                        "${insights.dialogueCount}줄 · 평균 ${insights.avgDialogueChars}자 (총 ${insights.totalSpokenChars}자)"
                    } else {
                        "발화 대사 없음"
                    },
                )
                StatLine(
                    "등장 비중",
                    buildString {
                        append("${insights.appearingSceneCount} / ${insights.totalSceneCount}씬")
                        insights.lastEpisodeLabel?.let { append(" · 마지막 $it") }
                    },
                )
                StatLine("말투 경향", insights.speechStyleLabel)
                StatLine("문장 부호", insights.punctuationSummary)
                StatLine(
                    "인물 관계",
                    if (insights.relationCount == 0) {
                        "연결된 관계 없음"
                    } else {
                        "${insights.relationCount}건 (${insights.relationPreview.joinToString(", ")})"
                    },
                )

                if (insights.topEndings.isNotEmpty()) {
                    FlowRow(
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                        verticalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        insights.topEndings.forEach { (ending, count) ->
                            Box(
                                Modifier
                                    .clip(CircleShape)
                                    .background(colors.tint)
                                    .padding(horizontal = 10.dp, vertical = 4.dp),
                            ) {
                                CivilightText("어미 $ending · ${count}회", type.small, color = colors.ink)
                            }
                        }
                    }
                }

                if (insights.emptyFieldNames.isNotEmpty()) {
                    val preview = insights.emptyFieldNames.take(5).joinToString(", ")
                    val more = (insights.emptyFieldNames.size - 5).takeIf { it > 0 }?.let { " 외 ${it}개" }.orEmpty()
                    Box(
                        Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(12.dp))
                            .background(colors.bg)
                            .padding(horizontal = 12.dp, vertical = 8.dp),
                    ) {
                        CivilightText(
                            "비어 있는 항목: $preview$more",
                            type.small,
                            color = colors.ink2,
                        )
                    }
                }
            }

            Spacer(Modifier.height(12.dp))

            // Card 2: On-device AI Character Briefing
            Column(
                Modifier
                    .fillMaxWidth()
                    .clip(cardShape)
                    .background(colors.raise)
                    .insetOutline(colors.line, 1.dp, cardShape)
                    .padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Row(
                    Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                        CivilightIcon(IconId.Spark, contentDescription = null, size = 16.dp, tint = colors.acc)
                        CivilightText(
                            "온디바이스 캐릭터 브리핑",
                            type.itemTitleCompact.copy(fontWeight = FontWeight.SemiBold),
                            color = colors.ink,
                        )
                    }
                    briefingResult?.let {
                        CivilightText(it.engineLabel, type.small, color = colors.ink3)
                    }
                }
                CivilightText(
                    briefingResult?.text
                        ?: "프로필 항목, 관계, 실제 원고 대사를 종합해 기기 안에서 인물 성향과 화법 요약을 생성함.",
                    type.small,
                    color = if (briefingResult != null) colors.ink else colors.ink3,
                )
                CivilightButton(
                    text = if (briefingBusy) "브리핑 생성 중..." else if (briefingResult == null) "인물 브리핑 생성" else "다시 생성",
                    onClick = { runCharacterBriefing() },
                    variant = ButtonVariant.GHOST,
                    enabled = !briefingBusy,
                )
            }

            Spacer(Modifier.height(12.dp))

            // Card 3: Character Semantic Dialogue Search
            Column(
                Modifier
                    .fillMaxWidth()
                    .clip(cardShape)
                    .background(colors.raise)
                    .insetOutline(colors.line, 1.dp, cardShape)
                    .padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                CivilightText(
                    "인물 대사 의미 검색",
                    type.itemTitleCompact.copy(fontWeight = FontWeight.SemiBold),
                    color = colors.ink,
                )
                if (!manuscriptModelInstalled) {
                    CivilightText(
                        "원고 의미 · 텐션 분석 팩(129 MB)을 설치하면 단어가 달라도 감정 · 맥락으로 이 인물의 과거 대사를 바로 찾을 수 있음.",
                        type.small,
                        color = colors.ink3,
                    )
                    CivilightButton(
                        text = "AI · 음성 모델 관리 열기",
                        onClick = {
                            onClose()
                            deps.navigator.push(SettingsTtsModels)
                        },
                        variant = ButtonVariant.GHOST,
                    )
                } else if (insights.spokenLines.isEmpty()) {
                    CivilightText("아직 원고에 이 인물의 대사가 없어 검색할 항목이 없음.", type.small, color = colors.ink3)
                } else {
                    Row(
                        Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalAlignment = Alignment.Bottom,
                    ) {
                        CivilightTextField(
                            value = semanticQuery,
                            onValueChange = { semanticQuery = it },
                            label = "감정 · 상황으로 대사 찾기",
                            placeholder = "예: 속마음을 감추는 대사, 다짐하는 장면",
                            modifier = Modifier.weight(1f),
                        )
                        CivilightButton(
                            text = if (semanticBusy) "검색 중" else "찾기",
                            onClick = { runCharacterSemanticSearch() },
                            variant = ButtonVariant.PRIMARY,
                            enabled = !semanticBusy && semanticQuery.isNotBlank(),
                        )
                    }
                    semanticMatches.forEach { hit ->
                        val sceneKeyVal = hit.id.substringBefore('#')
                        val rowShape = RoundedCornerShape(12.dp)
                        Column(
                            Modifier
                                .fillMaxWidth()
                                .clip(rowShape)
                                .background(colors.bg)
                                .pressable(onClick = {
                                    onClose()
                                    deps.navigator.push(Script(sheet.projectKey, sceneKey = sceneKeyVal))
                                }, onClickLabel = "${hit.title} 열기")
                                .padding(horizontal = 12.dp, vertical = 10.dp),
                            verticalArrangement = Arrangement.spacedBy(4.dp),
                        ) {
                            Row(
                                Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                            ) {
                                CivilightText(hit.title, type.small.copy(fontWeight = FontWeight.SemiBold), color = colors.acc)
                                CivilightText("유사도 ${(hit.score * 100).toInt()}%", type.small, color = colors.ink3)
                            }
                            CivilightText(hit.excerpt, type.small, color = colors.ink, maxLines = 2, overflow = TextOverflow.Ellipsis)
                        }
                    }
                }
            }
            Spacer(Modifier.height(12.dp))
            return@SheetScrollBody
        }

        // TAB 1: Illustration Appearance & Body Estimation
        if (sheet.imageHash == null) {
            val cardShape = RoundedCornerShape(20.dp)
            Column(
                Modifier
                    .fillMaxWidth()
                    .clip(cardShape)
                    .background(colors.raise)
                    .insetOutline(colors.line, 1.dp, cardShape)
                    .padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    CivilightIcon(IconId.Image, contentDescription = null, size = 18.dp, tint = colors.acc)
                    CivilightText("등록된 캐릭터 일러스트 없음", type.itemTitleCompact, color = colors.ink)
                }
                CivilightText(
                    "카드 초상화나 배경 일러스트를 등록하면 외형 태그 추출과 신장 연동 신체 치수(가슴 · 컵 · 허리 · 엉덩이) 추정을 사용할 수 있음.",
                    type.small,
                    color = colors.ink3,
                )
                if (editable && onPickPortrait != null) {
                    CivilightButton(
                        text = "초상화 이미지 고르기",
                        onClick = onPickPortrait,
                        variant = ButtonVariant.PRIMARY,
                    )
                }
            }
            Spacer(Modifier.height(12.dp))
            return@SheetScrollBody
        }

        if (!illustrationModelInstalled) {
            val cardShape = RoundedCornerShape(18.dp)
            Column(
                Modifier
                    .fillMaxWidth()
                    .clip(cardShape)
                    .background(colors.raise)
                    .insetOutline(colors.line, 1.dp, cardShape)
                    .padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    CivilightIcon(IconId.Spark, contentDescription = null, size = 18.dp, tint = colors.acc)
                    CivilightText("온디바이스 일러스트 분석 팩 필요", type.itemTitleCompact, color = colors.ink)
                }
                CivilightText(
                    "WD Tagger v3 (ONNX · 약 361 MB)를 내려받으면 100% 무검열 오프라인으로 외형 태그와 신장 연동 체형/쓰리사이즈를 추정할 수 있음. 잘리거나 가려진 부위는 자동으로 '측정 불가'로 제외됨.",
                    type.small,
                    color = colors.ink3,
                )
                CivilightButton(
                    text = "AI · 음성 모델 관리 열기",
                    onClick = {
                        onClose()
                        deps.navigator.push(SettingsTtsModels)
                    },
                    variant = ButtonVariant.PRIMARY,
                )
            }
            return@SheetScrollBody
        }

        // Optional height input for realistic proportional scaling
        Row(
            Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(10.dp),
            verticalAlignment = Alignment.Bottom,
        ) {
            CivilightTextField(
                value = heightText,
                onValueChange = { next -> heightText = next.filter { it.isDigit() }.take(3) },
                label = "기준 키 (cm · 선택)",
                placeholder = "예: 164 (비워두면 체형 기준 추정)",
                modifier = Modifier.weight(1f),
            )
            CivilightButton(
                text = if (busy) "분석 중..." else "다시 분석",
                onClick = { runIllustrationAnalysis() },
                variant = ButtonVariant.PRIMARY,
                enabled = !busy,
            )
        }

        Spacer(Modifier.height(14.dp))

        if (errorText != null) {
            CivilightText(errorText!!, type.small, color = colors.warn)
        }

        result?.let { r ->
            val cardShape = RoundedCornerShape(20.dp)
            Column(
                Modifier
                    .fillMaxWidth()
                    .clip(cardShape)
                    .background(colors.raise)
                    .insetOutline(colors.line, 1.dp, cardShape)
                    .padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Row(
                    Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    CivilightText("신체 치수 추정", type.itemTitleCompact.copy(fontWeight = FontWeight.SemiBold), color = colors.ink)
                    CivilightText(
                        "${r.framingLabel} · ${if (r.heightWasEstimated) "추정 " else ""}${r.heightUsedCm} cm",
                        type.small,
                        color = colors.ink2,
                    )
                }

                Box(
                    Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(12.dp))
                        .background(colors.tint)
                        .padding(horizontal = 12.dp, vertical = 10.dp),
                ) {
                    CivilightText(
                        r.summaryLine,
                        type.itemTitleCompact.copy(fontWeight = FontWeight.SemiBold),
                        color = if (r.bust.isMeasured || r.waist.isMeasured || r.hips.isMeasured) colors.acc else colors.ink2,
                    )
                }

                MeasurementRow("가슴 둘레", r.bust)
                MeasurementRow("컵 사이즈", r.cup)
                MeasurementRow("허리 둘레", r.waist)
                MeasurementRow("엉덩이 둘레", r.hips)

                CivilightText(
                    "2D 일러스트 비율 기반 참고 추정치 · 프레임 밖이거나 의상에 가린 부위는 '측정 불가'로 제외됨",
                    type.small,
                    color = colors.ink3,
                )

                if (editable && onApplyResult != null) {
                    CivilightButton(
                        text = if (appliedToast) "프로필 항목에 반영됨" else "추정치 · 외형을 프로필 항목에 반영",
                        onClick = {
                            onApplyResult(r)
                            appliedToast = true
                        },
                        variant = if (appliedToast) ButtonVariant.GHOST else ButtonVariant.PRIMARY,
                        enabled = !appliedToast,
                    )
                }
            }

            Spacer(Modifier.height(12.dp))

            val hasAnyTags = r.hairTags.isNotEmpty() || r.eyeTags.isNotEmpty() || r.bodyTags.isNotEmpty() || r.moodTags.isNotEmpty()
            if (hasAnyTags) {
                Column(
                    Modifier
                        .fillMaxWidth()
                        .clip(cardShape)
                        .background(colors.raise)
                        .insetOutline(colors.line, 1.dp, cardShape)
                        .padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    CivilightText("외형 · 인상 태그", type.itemTitleCompact.copy(fontWeight = FontWeight.SemiBold), color = colors.ink)
                    TagGroupRow("머리", r.hairTags)
                    TagGroupRow("눈", r.eyeTags)
                    TagGroupRow("체형", r.bodyTags)
                    TagGroupRow("인상 · 의상", r.moodTags)
                }
            }
        }
        Spacer(Modifier.height(12.dp))
    }
}

@Composable
private fun IntelligenceTabPill(
    label: String,
    selected: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val colors = CivilightTheme.colors
    val type = CivilightTheme.type
    val shape = RoundedCornerShape(10.dp)
    Box(
        modifier
            .clip(shape)
            .background(if (selected) colors.tint else colors.raise)
            .pressable(onClick = onClick, onClickLabel = label)
            .padding(vertical = 8.dp, horizontal = 10.dp),
        contentAlignment = Alignment.Center,
    ) {
        CivilightText(
            label,
            type.small.copy(fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Medium),
            color = if (selected) colors.acc else colors.ink2,
        )
    }
}

@Composable
private fun StatLine(label: String, value: String) {
    val colors = CivilightTheme.colors
    val type = CivilightTheme.type
    Row(
        Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        CivilightText(label, type.small, color = colors.ink3)
        CivilightText(value, type.small.copy(fontWeight = FontWeight.Medium), color = colors.ink)
    }
}

@Composable
private fun MeasurementRow(label: String, value: MeasuredValue) {
    val colors = CivilightTheme.colors
    val type = CivilightTheme.type
    Row(
        Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        CivilightText(label, type.small, color = colors.ink2)
        CivilightText(
            value.displayText,
            type.itemTitleCompact.copy(fontWeight = if (value.isMeasured) FontWeight.SemiBold else FontWeight.Normal),
            color = if (value.isMeasured) colors.ink else colors.ink3,
        )
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun TagGroupRow(label: String, tags: List<String>) {
    if (tags.isEmpty()) return
    val colors = CivilightTheme.colors
    val type = CivilightTheme.type
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        CivilightText(label, type.small, color = colors.ink3)
        FlowRow(
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            tags.forEach { tag ->
                Box(
                    Modifier
                        .clip(CircleShape)
                        .background(colors.tint)
                        .padding(horizontal = 10.dp, vertical = 4.dp),
                ) {
                    CivilightText(tag, type.small, color = colors.ink)
                }
            }
        }
    }
}
