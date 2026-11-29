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
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import io.github.lenticualrstone.civilight.designsystem.component.ButtonVariant
import io.github.lenticualrstone.civilight.designsystem.component.CivilightButton
import io.github.lenticualrstone.civilight.designsystem.component.CivilightText
import io.github.lenticualrstone.civilight.designsystem.component.CivilightTextField
import io.github.lenticualrstone.civilight.designsystem.component.SheetHeader
import io.github.lenticualrstone.civilight.designsystem.component.SheetScrollBody
import io.github.lenticualrstone.civilight.designsystem.foundation.insetOutline
import io.github.lenticualrstone.civilight.designsystem.icon.CivilightIcon
import io.github.lenticualrstone.civilight.designsystem.icon.IconId
import io.github.lenticualrstone.civilight.designsystem.theme.CivilightTheme
import io.github.lenticualrstone.civilight.model.Key
import io.github.lenticualrstone.civilight.navigation.SettingsTtsModels
import io.github.lenticualrstone.civilight.navigation.SheetKey
import io.github.lenticualrstone.civilight.ui.feature.AnalysisModelId
import io.github.lenticualrstone.civilight.ui.feature.FeatureDeps
import io.github.lenticualrstone.civilight.ui.feature.IllustrationAnalysisResult
import io.github.lenticualrstone.civilight.ui.feature.MeasuredValue
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** Local sheet key for on-device character illustration appearance & body estimation. */
internal data class IllustrationAnalysisSheet(
    val projectKey: Key,
    val characterKey: Key,
    val imageHash: String,
    val initialHeightCm: Int?,
) : SheetKey

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun androidx.compose.foundation.layout.ColumnScope.IllustrationAnalysisContent(
    sheet: IllustrationAnalysisSheet,
    deps: FeatureDeps,
    onClose: () -> Unit,
) {
    val colors = CivilightTheme.colors
    val type = CivilightTheme.type
    val analysisBridge = deps.studioAnalysis
    val catalog by analysisBridge.analysisCatalog.collectAsState()
    val modelInstalled = AnalysisModelId.ILLUSTRATION_TAGGER in catalog.installedIds
    val scope = rememberCoroutineScope()

    var heightText by rememberSaveable(sheet.characterKey) {
        mutableStateOf(sheet.initialHeightCm?.toString().orEmpty())
    }
    var busy by remember { mutableStateOf(false) }
    var result by remember { mutableStateOf<IllustrationAnalysisResult?>(null) }
    var errorText by remember { mutableStateOf<String?>(null) }

    fun runAnalysis() {
        if (busy || !modelInstalled) return
        val file = deps.stores.blobs.fileOf(sheet.imageHash)
        if (file == null || !file.exists()) {
            errorText = "분석할 이미지 파일을 찾을 수 없음"
            return
        }
        val parsedHeight = heightText.filter { it.isDigit() }.toIntOrNull()?.coerceIn(120, 220)
        busy = true
        errorText = null
        scope.launch {
            val out = withContext(Dispatchers.IO) {
                runCatching { analysisBridge.analyzeIllustration(file.readBytes(), parsedHeight) }.getOrNull()
            }
            if (out == null) {
                errorText = "이미지를 분석하지 못함 · 모델 상태를 확인해 주세요"
            } else {
                result = out
            }
            busy = false
        }
    }

    LaunchedEffect(modelInstalled, sheet.imageHash) {
        if (modelInstalled && result == null && !busy) {
            runAnalysis()
        }
    }

    SheetHeader(title = "일러스트 외형 · 체형 분석", closeLabel = "닫기", onClose = onClose)
    SheetScrollBody {
        if (!modelInstalled) {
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
                onClick = { runAnalysis() },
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
            // Body dimensions card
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
            }

            Spacer(Modifier.height(12.dp))

            // Extracted appearance tags card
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
