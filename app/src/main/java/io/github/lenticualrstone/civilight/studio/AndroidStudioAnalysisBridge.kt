package io.github.lenticualrstone.civilight.studio

import ai.onnxruntime.OnnxTensor
import ai.onnxruntime.OrtEnvironment
import ai.onnxruntime.OrtSession
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Rect
import android.util.JsonReader
import android.util.JsonToken
import java.io.BufferedReader
import java.io.FileReader
import io.github.lenticualrstone.civilight.ui.feature.AnalysisCatalogState
import io.github.lenticualrstone.civilight.ui.feature.AnalysisDownloadState
import io.github.lenticualrstone.civilight.ui.feature.AnalysisModelId
import io.github.lenticualrstone.civilight.ui.feature.DefaultAnalysisCatalog
import io.github.lenticualrstone.civilight.ui.feature.IllustrationAnalysisResult
import io.github.lenticualrstone.civilight.ui.feature.IllustrationBodyEstimator
import io.github.lenticualrstone.civilight.ui.feature.SceneEmotionPoint
import io.github.lenticualrstone.civilight.ui.feature.SemanticMatch
import io.github.lenticualrstone.civilight.ui.feature.StudioAnalysisBridge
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
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.nio.FloatBuffer
import java.nio.LongBuffer
import kotlin.math.sqrt

/**
 * (0.8.4) On-demand uncensored analytical AI bridge running via ONNX Runtime:
 * - `multilingual-e5-small` (INT8 ONNX, ~129 MB): Korean semantic search & scene emotion/tension curve
 * - `SmilingWolf/wd-vit-tagger-v3` (ONNX, ~361 MB): anime/subculture illustration appearance & body estimation
 *   with strict `측정 불가` exclusion for cropped/occluded regions.
 */
class AndroidStudioAnalysisBridge(
    private val context: Context,
) : StudioAnalysisBridge {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val modelsRoot = File(context.filesDir, "analysis-models").apply { mkdirs() }

    private val embedderMutex = Mutex()
    @Volatile private var embedderSession: OrtSession? = null
    @Volatile private var embedderTokenizer: SentencePieceJsonTokenizer? = null
    @Volatile private var anchorEmbeddings: List<Pair<EmotionAnchor, FloatArray>>? = null

    private val taggerMutex = Mutex()
    @Volatile private var taggerSession: OrtSession? = null
    @Volatile private var taggerLabels: List<String>? = null

    private var downloadJob: Job? = null

    private val _catalog = MutableStateFlow(buildCatalogState())
    override val analysisCatalog: StateFlow<AnalysisCatalogState> = _catalog.asStateFlow()

    override fun downloadAnalysisModel(id: AnalysisModelId) {
        val spec = DOWNLOAD_SPECS[id] ?: return
        if (downloadJob?.isActive == true) return
        val totalEst = spec.files.sumOf { it.estimatedBytes }
        _catalog.update {
            it.copy(download = AnalysisDownloadState.Active(id, 0L, totalEst, stepLabel = "준비 중"))
        }
        downloadJob = scope.launch {
            val tempDir = File(modelsRoot, "${spec.dirName}.tmp")
            val finalDir = modelDir(id)
            try {
                tempDir.deleteRecursively()
                tempDir.mkdirs()
                var baseBytes = 0L
                for ((idx, fileSpec) in spec.files.withIndex()) {
                    val dest = File(tempDir, fileSpec.localName)
                    val step = "${idx + 1}/${spec.files.size} · ${fileSpec.localName}"
                    downloadSingleFile(fileSpec.url, dest, baseBytes, totalEst, id, step)
                    baseBytes += dest.length()
                }
                when (id) {
                    AnalysisModelId.MANUSCRIPT_EMBEDDER -> embedderMutex.withLock { releaseEmbedderLocked() }
                    AnalysisModelId.ILLUSTRATION_TAGGER -> taggerMutex.withLock { releaseTaggerLocked() }
                }
                finalDir.deleteRecursively()
                if (!tempDir.renameTo(finalDir)) {
                    tempDir.copyRecursively(finalDir, overwrite = true)
                    tempDir.deleteRecursively()
                }
                File(finalDir, READY_MARKER).writeText("ok")
                _catalog.value = buildCatalogState(download = AnalysisDownloadState.Idle)
            } catch (e: CancellationException) {
                tempDir.deleteRecursively()
                _catalog.update { it.copy(download = AnalysisDownloadState.Idle) }
                throw e
            } catch (t: Throwable) {
                tempDir.deleteRecursively()
                val msg = t.message?.take(80)?.ifBlank { null } ?: "다운로드 실패 · 네트워크 상태 확인 필요"
                _catalog.update { it.copy(download = AnalysisDownloadState.Error(id, msg)) }
            }
        }
    }

    override fun cancelAnalysisDownload() {
        downloadJob?.cancel()
        downloadJob = null
        _catalog.update { it.copy(download = AnalysisDownloadState.Idle) }
    }

    override fun deleteAnalysisModel(id: AnalysisModelId) {
        if ((_catalog.value.download as? AnalysisDownloadState.Active)?.modelId == id) {
            cancelAnalysisDownload()
        }
        scope.launch {
            when (id) {
                AnalysisModelId.MANUSCRIPT_EMBEDDER -> embedderMutex.withLock {
                    releaseEmbedderLocked()
                    modelDir(id).deleteRecursively()
                }
                AnalysisModelId.ILLUSTRATION_TAGGER -> taggerMutex.withLock {
                    releaseTaggerLocked()
                    modelDir(id).deleteRecursively()
                }
            }
            _catalog.value = buildCatalogState(download = _catalog.value.download)
        }
    }

    override suspend fun analyzeIllustration(imageBytes: ByteArray, heightCm: Int?): IllustrationAnalysisResult? =
        withContext(Dispatchers.Default) {
            if (!isInstalled(AnalysisModelId.ILLUSTRATION_TAGGER) || imageBytes.isEmpty()) return@withContext null
            val bitmap = decodeBoundedBitmap(imageBytes, maxSidePx = 1024) ?: return@withContext null
            try {
                val inputFloats = preprocessWdTagger448Bgr(bitmap)
                taggerMutex.withLock {
                    val (session, labels) = ensureTaggerLocked() ?: return@withLock null
                    val env = OrtEnvironment.getEnvironment()
                    val inputName = session.inputNames.firstOrNull() ?: return@withLock null
                    val shape = longArrayOf(1L, WD_SIZE.toLong(), WD_SIZE.toLong(), 3L)
                    OnnxTensor.createTensor(env, FloatBuffer.wrap(inputFloats), shape).use { tensor ->
                        session.run(mapOf(inputName to tensor)).use { result ->
                            val raw = result[0].value
                            val probs: FloatArray = when (raw) {
                                is Array<*> -> (raw.firstOrNull() as? FloatArray) ?: return@withLock null
                                is FloatArray -> raw
                                else -> return@withLock null
                            }
                            val scores = HashMap<String, Float>(probs.size)
                            val count = minOf(probs.size, labels.size)
                            for (i in 0 until count) {
                                val p = probs[i]
                                if (p >= 0.10f) scores[labels[i]] = p
                            }
                            IllustrationBodyEstimator.estimate(scores, heightCm)
                        }
                    }
                }
            } catch (_: Throwable) {
                null
            } finally {
                bitmap.recycle()
            }
        }

    override suspend fun analyzeManuscriptEmotions(passages: List<Pair<String, String>>): List<SceneEmotionPoint> =
        withContext(Dispatchers.Default) {
            if (!isInstalled(AnalysisModelId.MANUSCRIPT_EMBEDDER) || passages.isEmpty()) return@withContext emptyList()
            embedderMutex.withLock {
                val (session, tokenizer) = ensureEmbedderLocked() ?: return@withLock emptyList()
                val anchors = ensureAnchorsLocked(session, tokenizer) ?: return@withLock emptyList()
                passages.mapIndexedNotNull { idx, (label, rawText) ->
                    val clean = rawText.trim()
                    if (clean.isEmpty()) return@mapIndexedNotNull null
                    val vec = encodeTextLocked(session, tokenizer, "passage: ${clean.take(420)}") ?: return@mapIndexedNotNull null
                    var bestAnchor = anchors.first().first
                    var bestSim = -1f
                    var weightedTension = 0f
                    var weightSum = 0f
                    for ((anchor, aVec) in anchors) {
                        val sim = dot(vec, aVec)
                        if (sim > bestSim) {
                            bestSim = sim
                            bestAnchor = anchor
                        }
                        val w = (sim - 0.65f).coerceAtLeast(0.01f)
                        weightedTension += w * anchor.baseTension
                        weightSum += w
                    }
                    val tension = if (weightSum > 0f) (weightedTension / weightSum).coerceIn(0.05f, 1f) else bestAnchor.baseTension
                    SceneEmotionPoint(
                        index = idx,
                        label = label,
                        excerpt = clean.lineSequence().firstOrNull()?.take(48).orEmpty(),
                        dominantEmotion = bestAnchor.label,
                        tensionScore = tension,
                    )
                }
            }
        }

    override suspend fun searchSemantically(
        query: String,
        passages: List<Triple<String, String, String>>,
        topK: Int,
    ): List<SemanticMatch> = withContext(Dispatchers.Default) {
        val cleanQuery = query.trim()
        if (!isInstalled(AnalysisModelId.MANUSCRIPT_EMBEDDER) || cleanQuery.isEmpty() || passages.isEmpty()) {
            return@withContext emptyList()
        }
        embedderMutex.withLock {
            val (session, tokenizer) = ensureEmbedderLocked() ?: return@withLock emptyList()
            val qVec = encodeTextLocked(session, tokenizer, "query: $cleanQuery") ?: return@withLock emptyList()
            passages.mapNotNull { (id, title, text) ->
                val clean = text.trim()
                if (clean.isEmpty()) return@mapNotNull null
                val pVec = encodeTextLocked(session, tokenizer, "passage: ${clean.take(420)}") ?: return@mapNotNull null
                val sim = dot(qVec, pVec)
                SemanticMatch(
                    id = id,
                    title = title,
                    excerpt = clean.take(90),
                    score = sim,
                )
            }.sortedByDescending { it.score }.take(topK)
        }
    }

    private fun ensureTaggerLocked(): Pair<OrtSession, List<String>>? {
        val s = taggerSession
        val l = taggerLabels
        if (s != null && l != null) return s to l
        val dir = modelDir(AnalysisModelId.ILLUSTRATION_TAGGER)
        val modelFile = File(dir, "model.onnx")
        val tagsFile = File(dir, "selected_tags.csv")
        if (!modelFile.exists() || !tagsFile.exists()) return null
        return runCatching {
            val labels = tagsFile.readLines()
                .drop(1) // header: tag_id,name,category,count
                .mapNotNull { line ->
                    val parts = line.split(',')
                    if (parts.size >= 2) parts[1].trim() else null
                }
            val env = OrtEnvironment.getEnvironment()
            val session = OrtSession.SessionOptions().use { opts ->
                opts.setIntraOpNumThreads(2)
                env.createSession(modelFile.absolutePath, opts)
            }
            taggerSession = session
            taggerLabels = labels
            session to labels
        }.getOrNull()
    }

    private fun releaseTaggerLocked() {
        runCatching { taggerSession?.close() }
        taggerSession = null
        taggerLabels = null
    }

    private fun ensureEmbedderLocked(): Pair<OrtSession, SentencePieceJsonTokenizer>? {
        val s = embedderSession
        val t = embedderTokenizer
        if (s != null && t != null) return s to t
        val dir = modelDir(AnalysisModelId.MANUSCRIPT_EMBEDDER)
        val modelFile = File(dir, "model_int8.onnx")
        val tokFile = File(dir, "tokenizer.json")
        if (!modelFile.exists() || !tokFile.exists()) return null
        return runCatching {
            val tokenizer = SentencePieceJsonTokenizer.load(tokFile)
            val env = OrtEnvironment.getEnvironment()
            val session = OrtSession.SessionOptions().use { opts ->
                opts.setIntraOpNumThreads(2)
                env.createSession(modelFile.absolutePath, opts)
            }
            embedderSession = session
            embedderTokenizer = tokenizer
            anchorEmbeddings = null
            session to tokenizer
        }.getOrNull()
    }

    private fun ensureAnchorsLocked(
        session: OrtSession,
        tokenizer: SentencePieceJsonTokenizer,
    ): List<Pair<EmotionAnchor, FloatArray>>? {
        anchorEmbeddings?.let { return it }
        val built = EMOTION_ANCHORS.mapNotNull { anchor ->
            val vec = encodeTextLocked(session, tokenizer, "query: ${anchor.prompt}") ?: return@mapNotNull null
            anchor to vec
        }
        if (built.isEmpty()) return null
        anchorEmbeddings = built
        return built
    }

    private fun releaseEmbedderLocked() {
        runCatching { embedderSession?.close() }
        embedderSession = null
        embedderTokenizer = null
        anchorEmbeddings = null
    }

    private fun encodeTextLocked(
        session: OrtSession,
        tokenizer: SentencePieceJsonTokenizer,
        text: String,
    ): FloatArray? = runCatching {
        val ids = tokenizer.encode(text, maxTokens = 256)
        val seqLen = ids.size
        val mask = LongArray(seqLen) { 1L }
        val tokenTypes = LongArray(seqLen) { 0L }
        val env = OrtEnvironment.getEnvironment()
        val shape = longArrayOf(1L, seqLen.toLong())
        val inputs = mutableMapOf<String, OnnxTensor>()
        val created = mutableListOf<OnnxTensor>()
        try {
            val idTensor = OnnxTensor.createTensor(env, LongBuffer.wrap(ids), shape).also { created += it }
            val maskTensor = OnnxTensor.createTensor(env, LongBuffer.wrap(mask), shape).also { created += it }
            inputs["input_ids"] = idTensor
            inputs["attention_mask"] = maskTensor
            if ("token_type_ids" in session.inputNames) {
                inputs["token_type_ids"] = OnnxTensor.createTensor(env, LongBuffer.wrap(tokenTypes), shape).also { created += it }
            }
            session.run(inputs).use { res ->
                @Suppress("UNCHECKED_CAST")
                val hidden = res[0].value as Array<Array<FloatArray>>
                val seq = hidden[0]
                if (seq.isEmpty()) return null
                val dim = seq[0].size
                val pooled = FloatArray(dim)
                for (t in seq.indices) {
                    val row = seq[t]
                    for (d in 0 until dim) pooled[d] += row[d]
                }
                val invLen = 1f / seq.size.toFloat()
                var normSq = 0f
                for (d in 0 until dim) {
                    val v = pooled[d] * invLen
                    pooled[d] = v
                    normSq += v * v
                }
                val norm = sqrt(normSq).coerceAtLeast(1e-6f)
                for (d in 0 until dim) pooled[d] /= norm
                pooled
            }
        } finally {
            created.forEach { runCatching { it.close() } }
        }
    }.getOrNull()

    /** Two-pass bounded bitmap decode so 4K/8K illustrations never trigger OOM before 448×448 resize. */
    private fun decodeBoundedBitmap(bytes: ByteArray, maxSidePx: Int): Bitmap? {
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
        val rawMax = maxOf(bounds.outWidth, bounds.outHeight)
        var sample = 1
        if (rawMax > maxSidePx) {
            while (rawMax / (sample * 2) >= maxSidePx) sample *= 2
        }
        val opts = BitmapFactory.Options().apply {
            inSampleSize = sample
            inPreferredConfig = Bitmap.Config.ARGB_8888
        }
        return runCatching { BitmapFactory.decodeByteArray(bytes, 0, bytes.size, opts) }.getOrNull()
    }

    /** Pads [src] onto a white square, resizes to 448×448, and extracts NHWC BGR float32 (0..255). */
    private fun preprocessWdTagger448Bgr(src: Bitmap): FloatArray {
        val maxSide = maxOf(src.width, src.height).coerceAtLeast(1)
        val square = Bitmap.createBitmap(WD_SIZE, WD_SIZE, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(square)
        canvas.drawColor(Color.WHITE)
        val scale = WD_SIZE.toFloat() / maxSide.toFloat()
        val dstW = (src.width * scale).toInt().coerceAtLeast(1)
        val dstH = (src.height * scale).toInt().coerceAtLeast(1)
        val left = (WD_SIZE - dstW) / 2
        val top = (WD_SIZE - dstH) / 2
        val paint = Paint(Paint.FILTER_BITMAP_FLAG)
        canvas.drawBitmap(src, null, Rect(left, top, left + dstW, top + dstH), paint)

        val pixels = IntArray(WD_SIZE * WD_SIZE)
        square.getPixels(pixels, 0, WD_SIZE, 0, 0, WD_SIZE, WD_SIZE)
        square.recycle()

        val out = FloatArray(WD_SIZE * WD_SIZE * 3)
        var j = 0
        for (px in pixels) {
            // WD Tagger expects BGR in 0..255 float range
            out[j++] = (px and 0xFF).toFloat()
            out[j++] = ((px shr 8) and 0xFF).toFloat()
            out[j++] = ((px shr 16) and 0xFF).toFloat()
        }
        return out
    }

    private fun downloadSingleFile(
        urlString: String,
        dest: File,
        baseBytes: Long,
        totalBytes: Long,
        modelId: AnalysisModelId,
        stepLabel: String,
    ) {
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
                            _catalog.update {
                                it.copy(
                                    download = AnalysisDownloadState.Active(
                                        modelId = modelId,
                                        downloadedBytes = baseBytes + downloaded,
                                        totalBytes = maxOf(totalBytes, baseBytes + downloaded),
                                        stepLabel = stepLabel,
                                    ),
                                )
                            }
                        }
                    }
                }
            }
        } finally {
            conn.disconnect()
        }
    }

    private fun dot(a: FloatArray, b: FloatArray): Float {
        var acc = 0f
        val n = minOf(a.size, b.size)
        for (i in 0 until n) acc += a[i] * b[i]
        return acc
    }

    private fun modelDir(id: AnalysisModelId): File {
        val name = DOWNLOAD_SPECS[id]?.dirName ?: id.name.lowercase()
        return File(modelsRoot, name)
    }

    private fun isInstalled(id: AnalysisModelId): Boolean = File(modelDir(id), READY_MARKER).exists()

    private fun dirSizeBytes(dir: File): Long =
        if (!dir.exists()) 0L else dir.walkTopDown().filter { it.isFile }.sumOf { it.length() }

    private fun buildCatalogState(download: AnalysisDownloadState = AnalysisDownloadState.Idle): AnalysisCatalogState {
        val installed = mutableSetOf<AnalysisModelId>()
        val sizes = mutableMapOf<AnalysisModelId, Long>()
        for (id in DOWNLOAD_SPECS.keys) {
            if (isInstalled(id)) {
                installed += id
                sizes[id] = dirSizeBytes(modelDir(id))
            }
        }
        return AnalysisCatalogState(
            models = DefaultAnalysisCatalog.models,
            installedIds = installed,
            installedSizeBytes = sizes,
            download = download,
        )
    }

    private data class FileDownloadSpec(val localName: String, val url: String, val estimatedBytes: Long)
    private data class AnalysisDownloadSpec(val dirName: String, val files: List<FileDownloadSpec>)
    private data class EmotionAnchor(val label: String, val baseTension: Float, val prompt: String)

    companion object {
        private const val WD_SIZE = 448
        private const val READY_MARKER = ".ready"

        private val EMOTION_ANCHORS = listOf(
            EmotionAnchor("고요", 0.20f, "고요하고 잔잔한 풍경 묘사, 평온하고 차분한 침묵"),
            EmotionAnchor("일상", 0.35f, "가벼운 일상 대화, 농담, 편안하고 평범한 하루"),
            EmotionAnchor("친밀", 0.62f, "가까워지는 거리, 두근거림, 애정과 속삭임, 로맨틱하고 은밀한 감정"),
            EmotionAnchor("긴장", 0.74f, "불안감, 경계, 숨겨진 비밀, 의심과 팽팽한 긴장감"),
            EmotionAnchor("갈등", 0.86f, "다툼, 분노, 배신, 날 선 대립과 감정 폭발"),
            EmotionAnchor("절정", 0.96f, "위기, 격렬한 사건, 결정적인 고백이나 충격적인 반전"),
        )

        private val DOWNLOAD_SPECS: Map<AnalysisModelId, AnalysisDownloadSpec> = mapOf(
            AnalysisModelId.MANUSCRIPT_EMBEDDER to AnalysisDownloadSpec(
                dirName = "multilingual-e5-small-int8",
                files = listOf(
                    FileDownloadSpec(
                        localName = "model_int8.onnx",
                        url = "https://huggingface.co/Xenova/multilingual-e5-small/resolve/main/onnx/model_int8.onnx",
                        estimatedBytes = 118_054_593L,
                    ),
                    FileDownloadSpec(
                        localName = "tokenizer.json",
                        url = "https://huggingface.co/Xenova/multilingual-e5-small/resolve/main/tokenizer.json",
                        estimatedBytes = 17_082_730L,
                    ),
                ),
            ),
            AnalysisModelId.ILLUSTRATION_TAGGER to AnalysisDownloadSpec(
                dirName = "wd-vit-tagger-v3",
                files = listOf(
                    FileDownloadSpec(
                        localName = "model.onnx",
                        url = "https://huggingface.co/SmilingWolf/wd-vit-tagger-v3/resolve/main/model.onnx",
                        estimatedBytes = 378_536_310L,
                    ),
                    FileDownloadSpec(
                        localName = "selected_tags.csv",
                        url = "https://huggingface.co/SmilingWolf/wd-vit-tagger-v3/resolve/main/selected_tags.csv",
                        estimatedBytes = 308_468L,
                    ),
                ),
            ),
        )
    }
}

/**
 * Lightweight SentencePiece Unigram tokenizer reading Hugging Face `tokenizer.json` directly on Android
 * with zero native Rust/C++ tokenizer library overhead.
 */
internal class SentencePieceJsonTokenizer(
    private val pieceToId: Map<String, Int>,
    private val pieceScore: Map<String, Float>,
    private val maxPieceLen: Int,
) {
    fun encode(text: String, maxTokens: Int = 256): LongArray {
        val normalized = "▁" + text.trim().replace(Regex("\\s+"), "▁")
        val n = normalized.length
        val bestScore = FloatArray(n + 1) { Float.NEGATIVE_INFINITY }
        val bestPrev = IntArray(n + 1) { -1 }
        val bestId = IntArray(n + 1) { UNK_ID }
        bestScore[0] = 0f

        for (i in 0 until n) {
            if (bestScore[i] == Float.NEGATIVE_INFINITY) continue
            val limit = minOf(n, i + maxPieceLen)
            var matched = false
            for (j in (i + 1)..limit) {
                val sub = normalized.substring(i, j)
                val id = pieceToId[sub] ?: continue
                matched = true
                val sc = bestScore[i] + (pieceScore[sub] ?: -10f)
                if (sc > bestScore[j]) {
                    bestScore[j] = sc
                    bestPrev[j] = i
                    bestId[j] = id
                }
            }
            if (!matched) {
                val sc = bestScore[i] - 20f
                if (sc > bestScore[i + 1]) {
                    bestScore[i + 1] = sc
                    bestPrev[i + 1] = i
                    bestId[i + 1] = UNK_ID
                }
            }
        }

        val rev = ArrayList<Int>(minOf(n, maxTokens))
        var cur = n
        while (cur > 0) {
            val prev = bestPrev[cur]
            if (prev < 0) break
            rev += bestId[cur]
            cur = prev
        }
        rev.reverse()
        val bodyLimit = (maxTokens - 2).coerceAtLeast(1)
        val out = LongArray(minOf(rev.size, bodyLimit) + 2)
        out[0] = BOS_ID.toLong()
        val count = minOf(rev.size, bodyLimit)
        for (i in 0 until count) out[i + 1] = rev[i].toLong()
        out[count + 1] = EOS_ID.toLong()
        return out
    }

    companion object {
        private const val BOS_ID = 0
        private const val EOS_ID = 2
        private const val UNK_ID = 3

        /**
         * Streaming parser via Android's built-in [JsonReader] so loading the 17 MB `tokenizer.json`
         * (250k Unigram vocab) avoids allocating a giant DOM tree on mobile devices.
         */
        fun load(file: File): SentencePieceJsonTokenizer {
            val p2id = HashMap<String, Int>(300_000)
            val p2sc = HashMap<String, Float>(300_000)
            var maxLen = 1
            JsonReader(BufferedReader(FileReader(file), 64 * 1024)).use { reader ->
                reader.beginObject()
                while (reader.hasNext()) {
                    if (reader.nextName() == "model") {
                        reader.beginObject()
                        while (reader.hasNext()) {
                            if (reader.nextName() == "vocab") {
                                reader.beginArray()
                                var idx = 0
                                while (reader.hasNext()) {
                                    reader.beginArray()
                                    val piece = reader.nextString()
                                    val score = if (reader.peek() == JsonToken.NUMBER) reader.nextDouble().toFloat() else -10f
                                    while (reader.hasNext()) reader.skipValue()
                                    reader.endArray()
                                    p2id[piece] = idx
                                    p2sc[piece] = score
                                    if (piece.length > maxLen && piece.length <= 24) maxLen = piece.length
                                    idx++
                                }
                                reader.endArray()
                            } else {
                                reader.skipValue()
                            }
                        }
                        reader.endObject()
                    } else {
                        reader.skipValue()
                    }
                }
                reader.endObject()
            }
            return SentencePieceJsonTokenizer(p2id, p2sc, maxLen)
        }
    }
}
