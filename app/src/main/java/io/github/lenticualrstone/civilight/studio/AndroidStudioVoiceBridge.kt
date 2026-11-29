package io.github.lenticualrstone.civilight.studio

import android.content.Context
import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import com.k2fsa.sherpa.onnx.OfflineModelConfig
import com.k2fsa.sherpa.onnx.OfflineRecognizer
import com.k2fsa.sherpa.onnx.OfflineRecognizerConfig
import com.k2fsa.sherpa.onnx.OfflineTransducerModelConfig
import com.k2fsa.sherpa.onnx.OfflineTts
import com.k2fsa.sherpa.onnx.OfflineTtsConfig
import com.k2fsa.sherpa.onnx.OfflineTtsModelConfig
import com.k2fsa.sherpa.onnx.OfflineTtsVitsModelConfig
import io.github.lenticualrstone.civilight.ui.feature.StudioVoiceBridge
import io.github.lenticualrstone.civilight.ui.feature.SynthesizedAudio
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import java.io.File
import java.nio.ByteOrder

/**
 * (0.8.1) Native Sherpa-ONNX v2.0.3 offline voice engine:
 * - Neural Korean TTS (`vits-mimic3-ko_KO-kss_low`) for studio rehearsal voice playback
 * - Full-precision Korean Zipformer ASR (`sherpa-onnx-zipformer-korean-2024-06-24`) for Life Recorder transcription
 */
class AndroidStudioVoiceBridge(
    private val context: Context,
) : StudioVoiceBridge {
    private val ttsMutex = Mutex()
    private val asrMutex = Mutex()
    @Volatile
    private var tts: OfflineTts? = null
    @Volatile
    private var asr: OfflineRecognizer? = null

    override val neuralTtsReady: Boolean by lazy {
        runCatching { context.assets.open(TTS_MODEL).use { true } }.getOrDefault(false)
    }

    override val offlineAsrReady: Boolean by lazy {
        runCatching { context.assets.open(ASR_ENCODER).use { true } }.getOrDefault(false)
    }

    override suspend fun synthesizeKorean(text: String, speed: Float): SynthesizedAudio? = withContext(Dispatchers.Default) {
        val clean = text.trim()
        if (clean.isEmpty() || !neuralTtsReady) return@withContext null
        ttsMutex.withLock {
            val engine = ensureTtsLocked() ?: return@withLock null
            runCatching {
                val out = engine.generate(text = clean, sid = 0, speed = speed.coerceIn(0.6f, 1.8f))
                if (out.samples.isEmpty()) null else SynthesizedAudio(out.samples, out.sampleRate)
            }.getOrNull()
        }
    }

    override suspend fun transcribeAudio(file: File): String? = withContext(Dispatchers.Default) {
        if (!file.exists() || !offlineAsrReady) return@withContext null
        val samples = decodeAudioTo16kMonoFloat(file) ?: return@withContext null
        if (samples.isEmpty()) return@withContext null
        asrMutex.withLock {
            val recognizer = ensureAsrLocked() ?: return@withLock null
            runCatching {
                val stream = recognizer.createStream()
                try {
                    stream.acceptWaveform(samples, TARGET_ASR_SAMPLE_RATE)
                    recognizer.decode(stream)
                    recognizer.getResult(stream).text.trim().ifEmpty { null }
                } finally {
                    stream.release()
                }
            }.getOrNull()
        }
    }

    private fun ensureTtsLocked(): OfflineTts? {
        tts?.let { return it }
        return runCatching {
            val espeakDir = ensureAssetDirCopied(TTS_ESPEAK_ASSET_DIR, "sherpa-tts-espeak-v1")
            val config = OfflineTtsConfig(
                model = OfflineTtsModelConfig(
                    vits = OfflineTtsVitsModelConfig(
                        model = TTS_MODEL,
                        tokens = TTS_TOKENS,
                        dataDir = espeakDir.absolutePath,
                    ),
                    numThreads = 2,
                    debug = false,
                    provider = "cpu",
                ),
            )
            OfflineTts(assetManager = context.assets, config = config).also { tts = it }
        }.getOrNull()
    }

    private fun ensureAsrLocked(): OfflineRecognizer? {
        asr?.let { return it }
        return runCatching {
            val config = OfflineRecognizerConfig(
                modelConfig = OfflineModelConfig(
                    transducer = OfflineTransducerModelConfig(
                        encoder = ASR_ENCODER,
                        decoder = ASR_DECODER,
                        joiner = ASR_JOINER,
                    ),
                    tokens = ASR_TOKENS,
                    numThreads = 2,
                    debug = false,
                    provider = "cpu",
                ),
                decodingMethod = "greedy_search",
            )
            OfflineRecognizer(assetManager = context.assets, config = config).also { asr = it }
        }.getOrNull()
    }

    private fun ensureAssetDirCopied(assetPath: String, targetName: String): File {
        val targetDir = File(context.filesDir, targetName)
        val marker = File(targetDir, ".ready")
        if (marker.exists()) return targetDir
        targetDir.mkdirs()
        copyAssetTree(assetPath, targetDir)
        marker.writeText("ok")
        return targetDir
    }

    private fun copyAssetTree(assetPath: String, destDir: File) {
        val children = context.assets.list(assetPath) ?: return
        if (children.isEmpty()) {
            destDir.parentFile?.mkdirs()
            context.assets.open(assetPath).use { input ->
                destDir.outputStream().use { output -> input.copyTo(output, bufferSize = 32_768) }
            }
        } else {
            destDir.mkdirs()
            for (child in children) {
                copyAssetTree("$assetPath/$child", File(destDir, child))
            }
        }
    }

    /**
     * Decodes any Android-supported audio container (M4A/AAC, OGG, MP3, WAV) to 16 kHz mono float PCM
     * suitable for Sherpa-ONNX Zipformer Korean ASR.
     */
    private fun decodeAudioTo16kMonoFloat(file: File): FloatArray? = runCatching {
        val extractor = MediaExtractor()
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
        if (audioTrack < 0 || format == null) {
            extractor.release()
            return null
        }
        extractor.selectTrack(audioTrack)
        val mime = format.getString(MediaFormat.KEY_MIME)!!
        var sampleRate = if (format.containsKey(MediaFormat.KEY_SAMPLE_RATE)) format.getInteger(MediaFormat.KEY_SAMPLE_RATE) else TARGET_ASR_SAMPLE_RATE
        var channels = if (format.containsKey(MediaFormat.KEY_CHANNEL_COUNT)) format.getInteger(MediaFormat.KEY_CHANNEL_COUNT) else 1

        val codec = MediaCodec.createDecoderByType(mime)
        codec.configure(format, null, null, 0)
        codec.start()

        val pcmChunks = ArrayList<ShortArray>()
        var totalFrames = 0
        val info = MediaCodec.BufferInfo()
        var sawInputEos = false
        var sawOutputEos = false

        try {
            while (!sawOutputEos) {
                if (!sawInputEos) {
                    val inIdx = codec.dequeueInputBuffer(10_000L)
                    if (inIdx >= 0) {
                        val buf = codec.getInputBuffer(inIdx)!!
                        val read = extractor.readSampleData(buf, 0)
                        if (read < 0) {
                            codec.queueInputBuffer(inIdx, 0, 0, 0L, MediaCodec.BUFFER_FLAG_END_OF_STREAM)
                            sawInputEos = true
                        } else {
                            codec.queueInputBuffer(inIdx, 0, read, extractor.sampleTime, 0)
                            extractor.advance()
                        }
                    }
                }
                val outIdx = codec.dequeueOutputBuffer(info, 10_000L)
                when {
                    outIdx == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED -> {
                        val outFmt = codec.outputFormat
                        if (outFmt.containsKey(MediaFormat.KEY_SAMPLE_RATE)) sampleRate = outFmt.getInteger(MediaFormat.KEY_SAMPLE_RATE)
                        if (outFmt.containsKey(MediaFormat.KEY_CHANNEL_COUNT)) channels = outFmt.getInteger(MediaFormat.KEY_CHANNEL_COUNT)
                    }
                    outIdx >= 0 -> {
                        val outBuf = codec.getOutputBuffer(outIdx)
                        if (outBuf != null && info.size > 0) {
                            outBuf.position(info.offset)
                            outBuf.limit(info.offset + info.size)
                            val shortBuf = outBuf.slice().order(ByteOrder.LITTLE_ENDIAN).asShortBuffer()
                            val shorts = ShortArray(shortBuf.remaining())
                            shortBuf.get(shorts)
                            pcmChunks += shorts
                            totalFrames += shorts.size / channels.coerceAtLeast(1)
                        }
                        codec.releaseOutputBuffer(outIdx, false)
                        if ((info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0) sawOutputEos = true
                    }
                }
            }
        } finally {
            runCatching { codec.stop() }
            runCatching { codec.release() }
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
        if (sampleRate == TARGET_ASR_SAMPLE_RATE) mono else resampleLinear(mono, sampleRate, TARGET_ASR_SAMPLE_RATE)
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

    companion object {
        private const val TARGET_ASR_SAMPLE_RATE = 16_000
        private const val TTS_MODEL = "sherpa-tts/ko_KO-kss_low.onnx"
        private const val TTS_TOKENS = "sherpa-tts/tokens.txt"
        private const val TTS_ESPEAK_ASSET_DIR = "sherpa-tts/espeak-ng-data"
        private const val ASR_ENCODER = "sherpa-asr/encoder-epoch-99-avg-1.onnx"
        private const val ASR_DECODER = "sherpa-asr/decoder-epoch-99-avg-1.onnx"
        private const val ASR_JOINER = "sherpa-asr/joiner-epoch-99-avg-1.onnx"
        private const val ASR_TOKENS = "sherpa-asr/tokens.txt"
    }
}
