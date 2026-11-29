package io.github.lenticualrstone.civilight.studio

import android.content.Context
import android.content.Intent
import android.media.AudioFormat
import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.ParcelFileDescriptor
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import com.k2fsa.sherpa.onnx.GenerationConfig
import com.k2fsa.sherpa.onnx.OfflineTts
import com.k2fsa.sherpa.onnx.OfflineTtsConfig
import com.k2fsa.sherpa.onnx.OfflineTtsModelConfig
import com.k2fsa.sherpa.onnx.OfflineTtsSupertonicModelConfig
import com.k2fsa.sherpa.onnx.OfflineTtsVitsModelConfig
import io.github.lenticualrstone.civilight.ui.feature.DefaultTtsCatalog
import io.github.lenticualrstone.civilight.ui.feature.StudioVoiceBridge
import io.github.lenticualrstone.civilight.ui.feature.SynthesizedAudio
import io.github.lenticualrstone.civilight.ui.feature.TtsCatalogState
import io.github.lenticualrstone.civilight.ui.feature.TtsDownloadState
import io.github.lenticualrstone.civilight.ui.feature.TtsModelId
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import org.apache.commons.compress.archivers.tar.TarArchiveInputStream
import org.apache.commons.compress.compressors.bzip2.BZip2CompressorInputStream
import java.io.BufferedInputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.nio.ByteOrder
import java.util.Locale
import kotlin.coroutines.resume

/**
 * (0.8.4) On-demand Sherpa-ONNX v2.0.3 offline neural Korean TTS model manager + native Android STT bridge:
 * - Zero voice models baked into the APK; users download / switch / delete packs in `TTS 모델 관리`.
 * - Supports Supertonic 3 (10 speakers, 31 langs, int8 ~122 MB), Supertonic 2 (10 speakers, 5 langs, int8 ~80 MB),
 *   and Mimic3 KSS (1 speaker, ~63 MB), plus instant zero-size Android system TTS fallback.
 * - Uses native Android `SpeechRecognizer` (`EXTRA_AUDIO_SOURCE` on API 33+) for audio-file transcription.
 */
class AndroidStudioVoiceBridge(
    private val context: Context,
) : StudioVoiceBridge {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
    private val modelsRoot = File(context.filesDir, "tts-models").apply { mkdirs() }

    private val ttsMutex = Mutex()
    @Volatile
    private var loadedModelId: TtsModelId? = null
    @Volatile
    private var tts: OfflineTts? = null

    private var downloadJob: Job? = null

    private val _ttsCatalog = MutableStateFlow(buildCatalogState())
    override val ttsCatalog: StateFlow<TtsCatalogState> = _ttsCatalog.asStateFlow()

    override val neuralTtsReady: Boolean
        get() {
            val s = _ttsCatalog.value
            return s.activeModelId != TtsModelId.SYSTEM && s.activeModelId in s.installedIds
        }

    override val activeSpeakerCount: Int
        get() = _ttsCatalog.value.activeModel.speakerCount

    override val offlineAsrReady: Boolean
        get() = Build.VERSION.SDK_INT >= 33 &&
            (SpeechRecognizer.isOnDeviceRecognitionAvailable(context) || SpeechRecognizer.isRecognitionAvailable(context))

    override fun selectTtsModel(id: TtsModelId) {
        val s = _ttsCatalog.value
        if (id != TtsModelId.SYSTEM && id !in s.installedIds) return
        prefs.edit().putString(KEY_ACTIVE_MODEL, id.name).apply()
        _ttsCatalog.update { it.copy(activeModelId = id) }
        if (loadedModelId != null && loadedModelId != id) {
            scope.launch {
                ttsMutex.withLock {
                    if (loadedModelId != id) releaseTtsLocked()
                }
            }
        }
    }

    override fun downloadTtsModel(id: TtsModelId) {
        val spec = DOWNLOAD_SPECS[id] ?: return
        if (downloadJob?.isActive == true) return
        _ttsCatalog.update {
            it.copy(download = TtsDownloadState.Active(id, 0L, spec.estimatedBytes, extracting = false))
        }
        downloadJob = scope.launch {
            val archiveFile = File(modelsRoot, "${spec.dirName}.tar.bz2.part")
            val tempDir = File(modelsRoot, "${spec.dirName}.tmp")
            val finalDir = modelDir(id)
            try {
                downloadArchive(spec.url, archiveFile, spec.estimatedBytes, id)
                _ttsCatalog.update {
                    it.copy(download = TtsDownloadState.Active(id, spec.estimatedBytes, spec.estimatedBytes, extracting = true))
                }
                tempDir.deleteRecursively()
                tempDir.mkdirs()
                extractTarBz2(archiveFile, tempDir)
                archiveFile.delete()
                // Unwrap single top-level directory if archive wraps files inside one folder.
                val payloadRoot = unwrapSingleChildDir(tempDir)
                ttsMutex.withLock {
                    if (loadedModelId == id) releaseTtsLocked()
                    finalDir.deleteRecursively()
                    if (!payloadRoot.renameTo(finalDir)) {
                        payloadRoot.copyRecursively(finalDir, overwrite = true)
                    }
                    File(finalDir, READY_MARKER).writeText("ok")
                    tempDir.deleteRecursively()
                }
                prefs.edit().putString(KEY_ACTIVE_MODEL, id.name).apply()
                _ttsCatalog.value = buildCatalogState(activeOverride = id, download = TtsDownloadState.Idle)
            } catch (e: CancellationException) {
                archiveFile.delete()
                tempDir.deleteRecursively()
                _ttsCatalog.update { it.copy(download = TtsDownloadState.Idle) }
                throw e
            } catch (t: Throwable) {
                archiveFile.delete()
                tempDir.deleteRecursively()
                val msg = t.message?.take(80)?.ifBlank { null } ?: "다운로드 실패 · 네트워크 상태 확인 필요"
                _ttsCatalog.update { it.copy(download = TtsDownloadState.Error(id, msg)) }
            }
        }
    }

    override fun cancelTtsDownload() {
        downloadJob?.cancel()
        downloadJob = null
        _ttsCatalog.update { it.copy(download = TtsDownloadState.Idle) }
    }

    override fun deleteTtsModel(id: TtsModelId) {
        if (id == TtsModelId.SYSTEM) return
        if ((_ttsCatalog.value.download as? TtsDownloadState.Active)?.modelId == id) {
            cancelTtsDownload()
        }
        scope.launch {
            ttsMutex.withLock {
                if (loadedModelId == id) releaseTtsLocked()
                modelDir(id).deleteRecursively()
            }
            val nextActive = if (_ttsCatalog.value.activeModelId == id) TtsModelId.SYSTEM else _ttsCatalog.value.activeModelId
            prefs.edit().putString(KEY_ACTIVE_MODEL, nextActive.name).apply()
            _ttsCatalog.value = buildCatalogState(activeOverride = nextActive, download = _ttsCatalog.value.download)
        }
    }

    override suspend fun synthesizeKorean(text: String, speed: Float, speakerId: Int): SynthesizedAudio? {
        val active = _ttsCatalog.value.activeModelId
        if (active == TtsModelId.SYSTEM) return null
        return synthesizeWithModel(active, text, speed, speakerId)
    }

    override suspend fun previewTtsModel(id: TtsModelId, speakerId: Int): SynthesizedAudio? {
        if (id == TtsModelId.SYSTEM) return null
        return synthesizeWithModel(
            modelId = id,
            text = "안녕, 지금 목소리로 대사 리허설을 들려주고 있어.",
            speed = 1.0f,
            speakerId = speakerId,
        )
    }

    private suspend fun synthesizeWithModel(
        modelId: TtsModelId,
        text: String,
        speed: Float,
        speakerId: Int,
    ): SynthesizedAudio? = withContext(Dispatchers.Default) {
        val clean = text.trim()
        if (clean.isEmpty() || !isInstalled(modelId)) return@withContext null
        ttsMutex.withLock {
            val engine = ensureTtsLocked(modelId) ?: return@withLock null
            val clampedSpeed = speed.coerceIn(0.6f, 1.8f)
            val safeSid = if (engine.numSpeakers() > 0) Math.floorMod(speakerId, engine.numSpeakers()) else 0
            runCatching {
                val out = when (modelId) {
                    TtsModelId.SUPERTONIC_3, TtsModelId.SUPERTONIC_2 -> {
                        val genConfig = GenerationConfig(
                            speed = clampedSpeed,
                            sid = safeSid,
                            numSteps = 5,
                            extra = mapOf("lang" to "ko"),
                        )
                        engine.generateWithConfig(text = clean, config = genConfig)
                    }
                    TtsModelId.MIMIC3_KSS -> {
                        engine.generate(text = clean, sid = 0, speed = clampedSpeed)
                    }
                    TtsModelId.SYSTEM -> return@runCatching null
                }
                if (out.samples.isEmpty()) null else SynthesizedAudio(out.samples, out.sampleRate)
            }.getOrNull()
        }
    }

    private fun ensureTtsLocked(modelId: TtsModelId): OfflineTts? {
        if (loadedModelId == modelId && tts != null) return tts
        releaseTtsLocked()
        val dir = modelDir(modelId)
        if (!isInstalled(modelId)) return null
        val config = buildOfflineTtsConfig(modelId, dir) ?: return null
        return runCatching {
            OfflineTts(assetManager = null, config = config).also {
                tts = it
                loadedModelId = modelId
            }
        }.getOrNull()
    }

    private fun releaseTtsLocked() {
        runCatching { tts?.release() }
        tts = null
        loadedModelId = null
    }

    private fun buildOfflineTtsConfig(modelId: TtsModelId, dir: File): OfflineTtsConfig? {
        val allFiles = dir.walkTopDown().filter { it.isFile }.toList()
        return when (modelId) {
            TtsModelId.SUPERTONIC_3, TtsModelId.SUPERTONIC_2 -> {
                val duration = allFiles.firstOrNull { it.name.startsWith("duration_predictor") && it.name.endsWith(".onnx") } ?: return null
                val textEnc = allFiles.firstOrNull { it.name.startsWith("text_encoder") && it.name.endsWith(".onnx") } ?: return null
                val vecEst = allFiles.firstOrNull { it.name.startsWith("vector_estimator") && it.name.endsWith(".onnx") } ?: return null
                val vocoder = allFiles.firstOrNull { it.name.startsWith("vocoder") && it.name.endsWith(".onnx") } ?: return null
                val ttsJson = allFiles.firstOrNull { it.name == "tts.json" } ?: return null
                val unicodeIdx = allFiles.firstOrNull { it.name == "unicode_indexer.bin" } ?: return null
                val voiceStyle = allFiles.firstOrNull { it.name == "voice.bin" } ?: return null
                OfflineTtsConfig(
                    model = OfflineTtsModelConfig(
                        supertonic = OfflineTtsSupertonicModelConfig(
                            durationPredictor = duration.absolutePath,
                            textEncoder = textEnc.absolutePath,
                            vectorEstimator = vecEst.absolutePath,
                            vocoder = vocoder.absolutePath,
                            ttsJson = ttsJson.absolutePath,
                            unicodeIndexer = unicodeIdx.absolutePath,
                            voiceStyle = voiceStyle.absolutePath,
                        ),
                        numThreads = 2,
                        debug = false,
                        provider = "cpu",
                    ),
                )
            }
            TtsModelId.MIMIC3_KSS -> {
                val modelOnnx = allFiles.firstOrNull { it.name.endsWith(".onnx") } ?: return null
                val tokens = allFiles.firstOrNull { it.name == "tokens.txt" } ?: return null
                val espeakDir = dir.walkTopDown().firstOrNull { it.isDirectory && it.name == "espeak-ng-data" }
                OfflineTtsConfig(
                    model = OfflineTtsModelConfig(
                        vits = OfflineTtsVitsModelConfig(
                            model = modelOnnx.absolutePath,
                            tokens = tokens.absolutePath,
                            dataDir = espeakDir?.absolutePath.orEmpty(),
                        ),
                        numThreads = 2,
                        debug = false,
                        provider = "cpu",
                    ),
                )
            }
            TtsModelId.SYSTEM -> null
        }
    }

    private fun downloadArchive(urlString: String, dest: File, estimatedBytes: Long, modelId: TtsModelId) {
        var currentUrl = urlString
        var redirects = 0
        var conn: HttpURLConnection
        while (true) {
            conn = (URL(currentUrl).openConnection() as HttpURLConnection).apply {
                connectTimeout = 20_000
                readTimeout = 30_000
                instanceFollowRedirects = true
                setRequestProperty("User-Agent", "Civilight-Android/0.9.0")
            }
            val code = conn.responseCode
            if (code in 300..399) {
                val next = conn.getHeaderField("Location") ?: error("리다이렉트 위치 없음")
                conn.disconnect()
                if (++redirects > 8) error("리다이렉트 횟수 초과")
                currentUrl = next
                continue
            }
            if (code !in 200..299) {
                conn.disconnect()
                error("서버 응답 오류 ($code)")
            }
            break
        }
        try {
            val contentLength = conn.contentLengthLong.takeIf { it > 0L } ?: estimatedBytes
            var downloaded = 0L
            var lastEmit = 0L
            conn.inputStream.use { input ->
                FileOutputStream(dest).use { output ->
                    val buf = ByteArray(64 * 1024)
                    while (true) {
                        if (Thread.currentThread().isInterrupted) throw CancellationException()
                        val read = input.read(buf)
                        if (read < 0) break
                        output.write(buf, 0, read)
                        downloaded += read
                        val now = System.currentTimeMillis()
                        if (now - lastEmit >= 120L) {
                            lastEmit = now
                            _ttsCatalog.update {
                                it.copy(download = TtsDownloadState.Active(modelId, downloaded, contentLength, extracting = false))
                            }
                        }
                    }
                }
            }
        } finally {
            conn.disconnect()
        }
    }

    private fun extractTarBz2(archive: File, targetDir: File) {
        val canonicalRoot = targetDir.canonicalPath + File.separator
        BufferedInputStream(FileInputStream(archive), 64 * 1024).use { fin ->
            BZip2CompressorInputStream(fin).use { bzIn ->
                TarArchiveInputStream(bzIn).use { tarIn ->
                    val buf = ByteArray(64 * 1024)
                    while (true) {
                        val entry = tarIn.nextEntry ?: break
                        val outFile = File(targetDir, entry.name)
                        val canonicalOut = outFile.canonicalPath
                        if (!canonicalOut.startsWith(canonicalRoot) && canonicalOut != targetDir.canonicalPath) {
                            continue
                        }
                        if (entry.isDirectory) {
                            outFile.mkdirs()
                        } else {
                            outFile.parentFile?.mkdirs()
                            FileOutputStream(outFile).use { fos ->
                                while (true) {
                                    val n = tarIn.read(buf)
                                    if (n < 0) break
                                    fos.write(buf, 0, n)
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    private fun unwrapSingleChildDir(dir: File): File {
        val children = dir.listFiles()?.filter { !it.name.startsWith(".") }.orEmpty()
        return if (children.size == 1 && children[0].isDirectory) children[0] else dir
    }

    private fun modelDir(id: TtsModelId): File {
        val name = DOWNLOAD_SPECS[id]?.dirName ?: id.name.lowercase(Locale.ROOT)
        return File(modelsRoot, name)
    }

    private fun isInstalled(id: TtsModelId): Boolean =
        id == TtsModelId.SYSTEM || File(modelDir(id), READY_MARKER).exists()

    private fun dirSizeBytes(dir: File): Long {
        if (!dir.exists()) return 0L
        return dir.walkTopDown().filter { it.isFile }.sumOf { it.length() }
    }

    private fun buildCatalogState(
        activeOverride: TtsModelId? = null,
        download: TtsDownloadState = TtsDownloadState.Idle,
    ): TtsCatalogState {
        val installed = mutableSetOf(TtsModelId.SYSTEM)
        val sizes = mutableMapOf<TtsModelId, Long>()
        for (id in DOWNLOAD_SPECS.keys) {
            if (isInstalled(id)) {
                installed += id
                sizes[id] = dirSizeBytes(modelDir(id))
            }
        }
        val stored = activeOverride ?: prefs.getString(KEY_ACTIVE_MODEL, null)?.let { raw ->
            TtsModelId.entries.firstOrNull { it.name == raw }
        }
        val active = if (stored != null && stored in installed) stored else TtsModelId.SYSTEM
        return TtsCatalogState(
            models = DefaultTtsCatalog.models,
            installedIds = installed,
            installedSizeBytes = sizes,
            activeModelId = active,
            download = download,
        )
    }

    /**
     * (0.8.4) Transcribes a local audio file on-device via Android 13+ (API 33+) `SpeechRecognizer`
     * with `EXTRA_AUDIO_SOURCE` pipe — zero bundled ASR model weight.
     */
    override suspend fun transcribeAudio(file: File): String? = withContext(Dispatchers.Default) {
        if (Build.VERSION.SDK_INT < 33 || !file.exists() || !offlineAsrReady) return@withContext null
        val pcm16 = decodeAudioTo16kMonoPcm16(file) ?: return@withContext null
        if (pcm16.isEmpty()) return@withContext null
        val pipe = runCatching { ParcelFileDescriptor.createPipe() }.getOrNull() ?: return@withContext null
        val readEnd = pipe[0]
        val writeEnd = pipe[1]
        val writerJob = launch(Dispatchers.IO) {
            runCatching {
                ParcelFileDescriptor.AutoCloseOutputStream(writeEnd).use { out ->
                    out.write(pcm16)
                    out.flush()
                }
            }
        }
        try {
            withTimeoutOrNull(60_000L) {
                recognizeFromDescriptor(readEnd)
            }
        } finally {
            writerJob.cancel()
            runCatching { readEnd.close() }
        }
    }

    private suspend fun recognizeFromDescriptor(readEnd: ParcelFileDescriptor): String? =
        suspendCancellableCoroutine { cont ->
            val main = Handler(Looper.getMainLooper())
            main.post {
                val useOnDevice = Build.VERSION.SDK_INT >= 31 && SpeechRecognizer.isOnDeviceRecognitionAvailable(context)
                val rec = runCatching {
                    if (useOnDevice) SpeechRecognizer.createOnDeviceSpeechRecognizer(context)
                    else SpeechRecognizer.createSpeechRecognizer(context)
                }.getOrNull()
                if (rec == null) {
                    if (cont.isActive) cont.resume(null)
                    return@post
                }
                val collected = StringBuilder()
                fun finish(result: String?) {
                    runCatching { rec.destroy() }
                    if (cont.isActive) cont.resume(result?.trim()?.ifEmpty { null })
                }
                rec.setRecognitionListener(object : RecognitionListener {
                    override fun onReadyForSpeech(params: Bundle?) = Unit
                    override fun onBeginningOfSpeech() = Unit
                    override fun onRmsChanged(rmsdB: Float) = Unit
                    override fun onBufferReceived(buffer: ByteArray?) = Unit
                    override fun onEndOfSpeech() = Unit
                    override fun onPartialResults(partialResults: Bundle?) = Unit
                    override fun onEvent(eventType: Int, params: Bundle?) = Unit
                    override fun onResults(results: Bundle?) {
                        val text = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()?.trim().orEmpty()
                        if (text.isNotEmpty()) {
                            if (collected.isNotEmpty()) collected.append(' ')
                            collected.append(text)
                        }
                        finish(collected.toString())
                    }
                    override fun onError(error: Int) = finish(collected.toString())
                })
                val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                    putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                    putExtra(RecognizerIntent.EXTRA_LANGUAGE, Locale.KOREAN.toLanguageTag())
                    putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true)
                    if (Build.VERSION.SDK_INT >= 33) {
                        putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE, readEnd)
                        putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE_CHANNEL_COUNT, 1)
                        putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE_ENCODING, AudioFormat.ENCODING_PCM_16BIT)
                        putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE_SAMPLING_RATE, TARGET_ASR_SAMPLE_RATE)
                    }
                }
                cont.invokeOnCancellation { main.post { runCatching { rec.cancel(); rec.destroy() } } }
                runCatching { rec.startListening(intent) }.onFailure { finish(null) }
            }
        }

    private fun decodeAudioTo16kMonoPcm16(file: File): ByteArray? = runCatching {
        val extractor = MediaExtractor()
        var codec: MediaCodec? = null
        val pcmChunks = ArrayList<ShortArray>()
        var totalFrames = 0
        var sampleRate = TARGET_ASR_SAMPLE_RATE
        var channels = 1
        try {
            extractor.setDataSource(file.absolutePath)
            var audioTrack = -1
            var format: MediaFormat? = null
            for (i in 0 until extractor.trackCount) {
                val f = extractor.getTrackFormat(i)
                val mime = f.getString(MediaFormat.KEY_MIME).orEmpty()
                if (mime.startsWith("audio/")) {
                    audioTrack = i
                    format = f
                    break
                }
            }
            if (audioTrack < 0 || format == null) return@runCatching null
            extractor.selectTrack(audioTrack)
            val mime = format.getString(MediaFormat.KEY_MIME) ?: return@runCatching null
            if (format.containsKey(MediaFormat.KEY_SAMPLE_RATE)) sampleRate = format.getInteger(MediaFormat.KEY_SAMPLE_RATE)
            if (format.containsKey(MediaFormat.KEY_CHANNEL_COUNT)) channels = format.getInteger(MediaFormat.KEY_CHANNEL_COUNT)

            val dec = MediaCodec.createDecoderByType(mime).also { codec = it }
            dec.configure(format, null, null, 0)
            dec.start()

            val info = MediaCodec.BufferInfo()
            var sawInputEos = false
            var sawOutputEos = false
            while (!sawOutputEos) {
                if (!sawInputEos) {
                    val inIdx = dec.dequeueInputBuffer(10_000L)
                    if (inIdx >= 0) {
                        val buf = dec.getInputBuffer(inIdx)
                        if (buf == null) {
                            dec.queueInputBuffer(inIdx, 0, 0, 0L, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
                            sawInputEos = true
                        } else {
                            val read = extractor.readSampleData(buf, 0)
                            if (read < 0) {
                                dec.queueInputBuffer(inIdx, 0, 0, 0L, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
                                sawInputEos = true
                            } else {
                                dec.queueInputBuffer(inIdx, 0, read, extractor.sampleTime, 0)
                                extractor.advance()
                            }
                        }
                    }
                }
                val outIdx = dec.dequeueOutputBuffer(info, 10_000L)
                when {
                    outIdx == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED -> {
                        val outFmt = dec.outputFormat
                        if (outFmt.containsKey(MediaFormat.KEY_SAMPLE_RATE)) sampleRate = outFmt.getInteger(MediaFormat.KEY_SAMPLE_RATE)
                        if (outFmt.containsKey(MediaFormat.KEY_CHANNEL_COUNT)) channels = outFmt.getInteger(MediaFormat.KEY_CHANNEL_COUNT)
                    }
                    outIdx >= 0 -> {
                        val outBuf = dec.getOutputBuffer(outIdx)
                        if (outBuf != null && info.size > 0) {
                            outBuf.position(info.offset)
                            outBuf.limit(info.offset + info.size)
                            val shortBuf = outBuf.slice().order(ByteOrder.LITTLE_ENDIAN).asShortBuffer()
                            val shorts = ShortArray(shortBuf.remaining())
                            shortBuf.get(shorts)
                            pcmChunks += shorts
                            totalFrames += shorts.size / channels.coerceAtLeast(1)
                        }
                        dec.releaseOutputBuffer(outIdx, false)
                        if ((info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0) sawOutputEos = true
                    }
                }
            }
        } finally {
            runCatching { codec?.stop() }
            runCatching { codec?.release() }
            runCatching { extractor.release() }
        }

        if (totalFrames == 0) return null
        val ch = channels.coerceAtLeast(1)
        val mono = FloatArray(totalFrames)
        var cursor = 0
        for (chunk in pcmChunks) {
            val frames = chunk.size / ch
            for (f in 0 until frames) {
                var sum = 0f
                val base = f * ch
                for (c in 0 until ch) sum += chunk[base + c] / 32768f
                if (cursor < mono.size) mono[cursor++] = sum / ch
            }
        }
        val resampled = if (sampleRate == TARGET_ASR_SAMPLE_RATE) mono else resampleLinear(mono, sampleRate, TARGET_ASR_SAMPLE_RATE)
        val out = ByteArray(resampled.size * 2)
        for (i in resampled.indices) {
            val s = (resampled[i].coerceIn(-1f, 1f) * 32767f).toInt()
            out[i * 2] = (s and 0xFF).toByte()
            out[i * 2 + 1] = ((s shr 8) and 0xFF).toByte()
        }
        out
    }.getOrNull()

    private fun resampleLinear(src: FloatArray, srcRate: Int, dstRate: Int): FloatArray {
        if (src.isEmpty() || srcRate <= 0) return src
        val ratio = srcRate.toDouble() / dstRate.toDouble()
        val dstLen = (src.size / ratio).toInt().coerceAtLeast(1)
        val dst = FloatArray(dstLen)
        for (i in 0 until dstLen) {
            val pos = i * ratio
            val idx = pos.toInt()
            val frac = (pos - idx).toFloat()
            val s0 = src[idx.coerceIn(0, src.lastIndex)]
            val s1 = src[(idx + 1).coerceIn(0, src.lastIndex)]
            dst[i] = s0 + (s1 - s0) * frac
        }
        return dst
    }

    private data class ModelDownloadSpec(
        val dirName: String,
        val url: String,
        val estimatedBytes: Long,
    )

    companion object {
        private const val TARGET_ASR_SAMPLE_RATE = 16_000
        private const val PREFS_NAME = "civilight_tts_models"
        private const val KEY_ACTIVE_MODEL = "active_model_id"
        private const val READY_MARKER = ".ready"

        private val DOWNLOAD_SPECS: Map<TtsModelId, ModelDownloadSpec> = mapOf(
            TtsModelId.SUPERTONIC_3 to ModelDownloadSpec(
                dirName = "supertonic-3-int8",
                url = "https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/sherpa-onnx-supertonic-3-tts-int8-2026-05-11.tar.bz2",
                estimatedBytes = 122L * 1024L * 1024L,
            ),
            TtsModelId.SUPERTONIC_2 to ModelDownloadSpec(
                dirName = "supertonic-2-int8",
                url = "https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/sherpa-onnx-supertonic-tts-int8-2026-03-06.tar.bz2",
                estimatedBytes = 80L * 1024L * 1024L,
            ),
            TtsModelId.MIMIC3_KSS to ModelDownloadSpec(
                dirName = "mimic3-kss-low",
                url = "https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/vits-mimic3-ko_KO-kss_low.tar.bz2",
                estimatedBytes = 63L * 1024L * 1024L,
            ),
        )
    }
}
