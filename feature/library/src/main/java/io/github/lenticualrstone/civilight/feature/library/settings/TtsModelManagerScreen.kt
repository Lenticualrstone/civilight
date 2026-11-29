package io.github.lenticualrstone.civilight.feature.library.settings

import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import android.os.Bundle
import android.speech.tts.TextToSpeech
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import io.github.lenticualrstone.civilight.designsystem.component.ButtonVariant
import io.github.lenticualrstone.civilight.designsystem.component.CivilightButton
import io.github.lenticualrstone.civilight.designsystem.component.CivilightText
import io.github.lenticualrstone.civilight.designsystem.component.TextAction
import io.github.lenticualrstone.civilight.designsystem.icon.CivilightIcon
import io.github.lenticualrstone.civilight.designsystem.icon.IconId
import io.github.lenticualrstone.civilight.designsystem.theme.CivilightTheme
import io.github.lenticualrstone.civilight.feature.library.LibraryServices
import io.github.lenticualrstone.civilight.ui.feature.AnalysisDownloadState
import io.github.lenticualrstone.civilight.ui.feature.AnalysisModelInfo
import io.github.lenticualrstone.civilight.ui.feature.SynthesizedAudio
import io.github.lenticualrstone.civilight.ui.feature.TtsDownloadState
import io.github.lenticualrstone.civilight.ui.feature.TtsModelId
import io.github.lenticualrstone.civilight.ui.feature.TtsModelInfo
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.util.Locale
import kotlin.math.roundToInt

/**
 * (0.8.4) Unified on-demand AI & Voice Model Manager (`설정 › AI · 음성 모델 관리`):
 * - Section 1: Offline Korean neural TTS packs (`Supertonic 3`, `Supertonic 2`, `Mimic3 KSS`, `기기 기본 TTS`)
 * - Section 2: Uncensored on-device analytical AI packs (`원고 의미 · 텐션 분석`, `일러스트 외형 · 체형 분석`)
 * Every model pack can be downloaded on demand and deleted anytime to reclaim device storage.
 */
@Composable
internal fun TtsModelManagerScreen(services: LibraryServices) {
    val deps = services.deps
    val voiceBridge = deps.studioVoice
    val analysisBridge = deps.studioAnalysis
    val ttsCatalog by voiceBridge.ttsCatalog.collectAsState()
    val analysisCatalog by analysisBridge.analysisCatalog.collectAsState()
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val colors = CivilightTheme.colors
    val type = CivilightTheme.type

    var previewingModel by remember { mutableStateOf<TtsModelId?>(null) }
    var previewSpeakerCursor by remember { mutableIntStateOf(0) }
    var previewJob by remember { mutableStateOf<Job?>(null) }
    var systemTts by remember { mutableStateOf<TextToSpeech?>(null) }

    DisposableEffect(context) {
        var engine: TextToSpeech? = null
        engine = TextToSpeech(context) { status ->
            if (status == TextToSpeech.SUCCESS) {
                engine?.language = Locale.KOREAN
                systemTts = engine
            }
        }
        onDispose {
            previewJob?.cancel()
            engine?.stop()
            engine?.shutdown()
            systemTts = null
        }
    }

    fun playPreview(info: TtsModelInfo) {
        previewJob?.cancel()
        systemTts?.stop()
        if (previewingModel == info.id) {
            previewingModel = null
            return
        }
        if (info.id == TtsModelId.SYSTEM) {
            val engine = systemTts ?: return
            previewingModel = info.id
            engine.speak(
                "안녕, 기기 기본 음성으로 대사 리허설을 들려주고 있어.",
                TextToSpeech.QUEUE_FLUSH,
                Bundle(),
                "tts-preview-system",
            )
            previewJob = scope.launch {
                kotlinx.coroutines.delay(2_800L)
                if (previewingModel == info.id) previewingModel = null
            }
            return
        }
        val sid = if (info.speakerCount > 1) {
            val next = previewSpeakerCursor % info.speakerCount
            previewSpeakerCursor++
            next
        } else 0
        previewingModel = info.id
        previewJob = scope.launch {
            try {
                val audio = voiceBridge.previewTtsModel(info.id, speakerId = sid)
                if (audio != null && isActive) {
                    playPreviewPcm(audio)
                }
            } finally {
                if (previewingModel == info.id) previewingModel = null
            }
        }
    }

    SettingsFrame(
        title = "AI · 음성 모델 관리",
        smallLine = "온디바이스 선택 다운로드",
        onBack = { deps.navigator.pop() },
    ) {
        val totalInstalledBytes = ttsCatalog.totalInstalledBytes + analysisCatalog.totalInstalledBytes
        val totalInstalledMb = (totalInstalledBytes / (1024.0 * 1024.0)).roundToInt()

        SettingsGroupCard {
            Column(
                Modifier
                    .fillMaxWidth()
                    .padding(vertical = 12.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                Row(
                    Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Row(
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        CivilightIcon(IconId.Spark, contentDescription = null, size = 18.dp, tint = colors.acc)
                        CivilightText("설치된 온디바이스 팩", type.itemTitleCompact, color = colors.ink)
                    }
                    CivilightText(
                        if (totalInstalledMb > 0) "${totalInstalledMb} MB" else "0 MB",
                        type.small,
                        color = colors.ink2,
                    )
                }
                CivilightText(
                    "현재 음성 · ${ttsCatalog.activeModel.name} · 분석 팩 ${analysisCatalog.installedIds.size}/${analysisCatalog.models.size}개 설치됨",
                    type.small,
                    color = colors.ink2,
                )
                CivilightText(
                    "모든 모델은 기기 안에서만 오프라인으로 실행되며(외부 전송 · 검열 없음), 필요 없을 때 바로 삭제해 저장 공간을 비울 수 있음.",
                    type.small,
                    color = colors.ink3,
                )
            }
        }

        // Section 1: Offline TTS packs
        SettingsSection("오프라인 음성 TTS 팩")
        val activeTtsDownload = ttsCatalog.download as? TtsDownloadState.Active
        val errorTtsDownload = ttsCatalog.download as? TtsDownloadState.Error

        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            ttsCatalog.models.forEach { info ->
                val installed = info.id in ttsCatalog.installedIds
                val selected = ttsCatalog.activeModelId == info.id
                val downloadingThis = activeTtsDownload?.modelId == info.id
                val errorThis = errorTtsDownload?.takeIf { it.modelId == info.id }
                val storedMb = ttsCatalog.installedSizeBytes[info.id]?.let { (it / (1024.0 * 1024.0)).roundToInt() }

                TtsModelCard(
                    info = info,
                    installed = installed,
                    selected = selected,
                    storedMb = storedMb,
                    downloading = activeTtsDownload?.takeIf { downloadingThis },
                    anotherDownloading = activeTtsDownload != null && !downloadingThis,
                    errorMessage = errorThis?.message,
                    previewing = previewingModel == info.id,
                    onSelect = { voiceBridge.selectTtsModel(info.id) },
                    onDownload = { voiceBridge.downloadTtsModel(info.id) },
                    onCancelDownload = { voiceBridge.cancelTtsDownload() },
                    onPreview = { playPreview(info) },
                    onDelete = {
                        if (previewingModel == info.id) {
                            previewJob?.cancel()
                            previewingModel = null
                        }
                        voiceBridge.deleteTtsModel(info.id)
                    },
                )
            }
        }

        // Section 2: Uncensored on-device analytical AI packs
        SettingsSection("무검열 온디바이스 분석 AI 팩")
        val activeAnalysisDownload = analysisCatalog.download as? AnalysisDownloadState.Active
        val errorAnalysisDownload = analysisCatalog.download as? AnalysisDownloadState.Error

        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
            analysisCatalog.models.forEach { info ->
                val installed = info.id in analysisCatalog.installedIds
                val downloadingThis = activeAnalysisDownload?.modelId == info.id
                val errorThis = errorAnalysisDownload?.takeIf { it.modelId == info.id }
                val storedMb = analysisCatalog.installedSizeBytes[info.id]?.let { (it / (1024.0 * 1024.0)).roundToInt() }

                AnalysisModelCard(
                    info = info,
                    installed = installed,
                    storedMb = storedMb,
                    downloading = activeAnalysisDownload?.takeIf { downloadingThis },
                    anotherDownloading = activeAnalysisDownload != null && !downloadingThis,
                    errorMessage = errorThis?.message,
                    onDownload = { analysisBridge.downloadAnalysisModel(info.id) },
                    onCancelDownload = { analysisBridge.cancelAnalysisDownload() },
                    onDelete = { analysisBridge.deleteAnalysisModel(info.id) },
                )
            }
        }
        Spacer(Modifier.height(14.dp))
    }
}

@Composable
private fun AnalysisModelCard(
    info: AnalysisModelInfo,
    installed: Boolean,
    storedMb: Int?,
    downloading: AnalysisDownloadState.Active?,
    anotherDownloading: Boolean,
    errorMessage: String?,
    onDownload: () -> Unit,
    onCancelDownload: () -> Unit,
    onDelete: () -> Unit,
) {
    val colors = CivilightTheme.colors
    val type = CivilightTheme.type

    SettingsGroupCard {
        Column(
            Modifier
                .fillMaxWidth()
                .padding(vertical = 12.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Row(
                Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Row(
                    Modifier.weight(1f),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    CivilightText(
                        info.name,
                        type.itemTitleCompact.copy(fontWeight = FontWeight.SemiBold),
                        color = if (installed) colors.acc else colors.ink,
                        maxLines = 1,
                    )
                    if (installed) {
                        Box(
                            Modifier
                                .clip(CircleShape)
                                .background(colors.hl)
                                .padding(horizontal = 8.dp, vertical = 2.dp),
                        ) {
                            CivilightText("설치됨", type.small, color = colors.acc, maxLines = 1)
                        }
                    }
                }
                val sizeText = if (storedMb != null && storedMb > 0) "${storedMb} MB" else "약 ${info.downloadSizeMb} MB"
                CivilightText(sizeText, type.small, color = colors.ink2, maxLines = 1)
            }

            CivilightText("${info.speedSummary} · ${info.subtitle}", type.small, color = colors.ink2)

            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                info.highlights.forEach { point ->
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.Top) {
                        CivilightText("·", type.small, color = colors.ink3)
                        CivilightText(point, type.small, color = colors.ink3)
                    }
                }
            }

            if (downloading != null) {
                val pct = (downloading.progress * 100f).roundToInt().coerceIn(0, 100)
                val dlMb = (downloading.downloadedBytes / (1024.0 * 1024.0)).roundToInt()
                val totMb = (downloading.totalBytes / (1024.0 * 1024.0)).roundToInt().coerceAtLeast(1)
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Box(
                        Modifier
                            .fillMaxWidth()
                            .height(5.dp)
                            .clip(RoundedCornerShape(3.dp))
                            .background(colors.line),
                    ) {
                        Box(
                            Modifier
                                .fillMaxWidth(downloading.progress.coerceIn(0.02f, 1f))
                                .height(5.dp)
                                .clip(RoundedCornerShape(3.dp))
                                .background(colors.acc),
                        )
                    }
                    Row(
                        Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        CivilightText(
                            "다운로드 중 · ${pct}% (${dlMb} / ${totMb} MB)",
                            type.small,
                            color = colors.ink2,
                        )
                        TextAction("취소", onCancelDownload, color = colors.warn)
                    }
                }
            }

            if (errorMessage != null) {
                CivilightText(errorMessage, type.small, color = colors.warn)
            }

            if (downloading == null) {
                Row(
                    Modifier
                        .fillMaxWidth()
                        .padding(top = 2.dp),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    if (!installed) {
                        CivilightButton(
                            text = if (errorMessage != null) "다시 받기" else "다운로드",
                            onClick = onDownload,
                            variant = ButtonVariant.PRIMARY,
                            enabled = !anotherDownloading,
                        )
                    } else {
                        CivilightText("원고 분석 · 인물 프로필에서 바로 사용 가능", type.small, color = colors.ink2)
                        Spacer(Modifier.weight(1f))
                        TextAction("삭제", onDelete, color = colors.warn)
                    }
                }
            }
        }
    }
}

@Composable
private fun TtsModelCard(
    info: TtsModelInfo,
    installed: Boolean,
    selected: Boolean,
    storedMb: Int?,
    downloading: TtsDownloadState.Active?,
    anotherDownloading: Boolean,
    errorMessage: String?,
    previewing: Boolean,
    onSelect: () -> Unit,
    onDownload: () -> Unit,
    onCancelDownload: () -> Unit,
    onPreview: () -> Unit,
    onDelete: () -> Unit,
) {
    val colors = CivilightTheme.colors
    val type = CivilightTheme.type

    SettingsGroupCard {
        Column(
            Modifier
                .fillMaxWidth()
                .padding(vertical = 12.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Row(
                Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Row(
                    Modifier.weight(1f),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    CivilightText(
                        info.name,
                        type.itemTitleCompact.copy(fontWeight = FontWeight.SemiBold),
                        color = if (selected) colors.acc else colors.ink,
                        maxLines = 1,
                    )
                    val badge = when {
                        selected -> "사용 중" to true
                        info.recommended -> "추천" to true
                        installed && info.id != TtsModelId.SYSTEM -> "설치됨" to false
                        else -> null
                    }
                    if (badge != null) {
                        Box(
                            Modifier
                                .clip(CircleShape)
                                .background(if (badge.second) colors.hl else colors.tint)
                                .padding(horizontal = 8.dp, vertical = 2.dp),
                        ) {
                            CivilightText(
                                badge.first,
                                type.small,
                                color = if (badge.second) colors.acc else colors.ink2,
                                maxLines = 1,
                            )
                        }
                    }
                }
                val sizeText = when {
                    info.id == TtsModelId.SYSTEM -> "0 MB"
                    storedMb != null && storedMb > 0 -> "${storedMb} MB"
                    else -> "약 ${info.downloadSizeMb} MB"
                }
                CivilightText(sizeText, type.small, color = colors.ink2, maxLines = 1)
            }

            CivilightText("${info.speakerSummary} · ${info.subtitle}", type.small, color = colors.ink2)

            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                info.highlights.forEach { point ->
                    Row(
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                        verticalAlignment = Alignment.Top,
                    ) {
                        CivilightText("·", type.small, color = colors.ink3)
                        CivilightText(point, type.small, color = colors.ink3)
                    }
                }
            }

            if (downloading != null) {
                val pct = (downloading.progress * 100f).roundToInt().coerceIn(0, 100)
                val dlMb = (downloading.downloadedBytes / (1024.0 * 1024.0)).roundToInt()
                val totMb = (downloading.totalBytes / (1024.0 * 1024.0)).roundToInt().coerceAtLeast(1)
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Box(
                        Modifier
                            .fillMaxWidth()
                            .height(5.dp)
                            .clip(RoundedCornerShape(3.dp))
                            .background(colors.line),
                    ) {
                        Box(
                            Modifier
                                .fillMaxWidth(downloading.progress.coerceIn(0.02f, 1f))
                                .height(5.dp)
                                .clip(RoundedCornerShape(3.dp))
                                .background(colors.acc),
                        )
                    }
                    Row(
                        Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        CivilightText(
                            if (downloading.extracting) "압축 푸는 중..." else "다운로드 중 · ${pct}% (${dlMb} / ${totMb} MB)",
                            type.small,
                            color = colors.ink2,
                        )
                        TextAction("취소", onCancelDownload, color = colors.warn)
                    }
                }
            }

            if (errorMessage != null) {
                CivilightText(errorMessage, type.small, color = colors.warn)
            }

            if (downloading == null) {
                Row(
                    Modifier
                        .fillMaxWidth()
                        .padding(top = 2.dp),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    if (!installed) {
                        CivilightButton(
                            text = if (errorMessage != null) "다시 받기" else "다운로드",
                            onClick = onDownload,
                            variant = if (info.recommended) ButtonVariant.PRIMARY else ButtonVariant.GHOST,
                            enabled = !anotherDownloading,
                        )
                    } else {
                        if (!selected) {
                            CivilightButton(
                                text = "사용하기",
                                onClick = onSelect,
                                variant = ButtonVariant.PRIMARY,
                            )
                        }
                        CivilightButton(
                            text = if (previewing) "재생 중..." else if (info.speakerCount > 1) "목소리 미리듣기" else "미리듣기",
                            onClick = onPreview,
                            variant = ButtonVariant.COMPACT_GHOST,
                            icon = IconId.Volume,
                        )
                        if (info.id != TtsModelId.SYSTEM) {
                            Spacer(Modifier.weight(1f))
                            TextAction("삭제", onDelete, color = colors.warn)
                        }
                    }
                }
            }
        }
    }
}

private suspend fun playPreviewPcm(audio: SynthesizedAudio) = withContext(Dispatchers.IO) {
    if (audio.samples.isEmpty()) return@withContext
    val pcm16 = ShortArray(audio.samples.size) { i ->
        (audio.samples[i].coerceIn(-1f, 1f) * 32767f).toInt().toShort()
    }
    val minBuf = AudioTrack.getMinBufferSize(
        audio.sampleRate,
        AudioFormat.CHANNEL_OUT_MONO,
        AudioFormat.ENCODING_PCM_16BIT,
    ).coerceAtLeast(4096)
    val track = AudioTrack.Builder()
        .setAudioAttributes(
            AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_MEDIA)
                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                .build(),
        )
        .setAudioFormat(
            AudioFormat.Builder()
                .setSampleRate(audio.sampleRate)
                .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                .build(),
        )
        .setBufferSizeInBytes(minBuf)
        .setTransferMode(AudioTrack.MODE_STREAM)
        .build()
    try {
        track.play()
        var offset = 0
        while (offset < pcm16.size && isActive) {
            val chunk = minOf(2048, pcm16.size - offset)
            val written = track.write(pcm16, offset, chunk)
            if (written <= 0) break
            offset += written
        }
        if (isActive) track.stop()
    } finally {
        runCatching { track.release() }
    }
}
