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
import android.os.SystemClock
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import io.github.lenticualrstone.civilight.ui.feature.StudioVoiceBridge
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File
import java.nio.ByteOrder
import java.util.Locale
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicLong

/**
 * Platform speech bridge: transcribes a saved recorder audio file with the Android on-device
 * `SpeechRecognizer` (API 33+, `EXTRA_AUDIO_SOURCE`). Never falls back to the network recognizer.
 * Read-aloud uses the device TTS directly; the downloadable voice packs (Supertonic, Mimic3 KSS)
 * and the analysis packs were removed on 2026-11-30, see [purgeRemovedModelFiles].
 */
class AndroidStudioVoiceBridge(
    private val context: Context,
) : StudioVoiceBridge {

    private val writerScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    override val offlineAsrReady: Boolean
        get() = Build.VERSION.SDK_INT >= 33 && SpeechRecognizer.isOnDeviceRecognitionAvailable(context)

    /**
     * (0.8.4) Transcribes a local audio file on-device via Android 13+ (API 33+) `SpeechRecognizer`
     * with an `EXTRA_AUDIO_SOURCE` pipe; on-device recognizer only.
     *
     * The file is decoded, down-mixed and resampled chunk by chunk straight into the pipe, so a long
     * recording is never held whole. Recognition runs as a segmented session until the pipe ends
     * (results of every segment are joined); a recognizer that ignores segmented sessions is started
     * again after each result until the file is used up. There is no fixed time cap: it stops only
     * when nothing (no audio read, no result) has happened for [STALL_TIMEOUT_MS] ([FED_STALL_TIMEOUT_MS]
     * once the whole file is in the pipe).
     */
    override suspend fun transcribeAudio(file: File): String? = withContext(Dispatchers.Default) {
        if (Build.VERSION.SDK_INT < 33 || !file.exists() || !offlineAsrReady) return@withContext null
        val pipe = runCatching { ParcelFileDescriptor.createPipe() }.getOrNull() ?: return@withContext null
        val readEnd = pipe[0]
        val writeEnd = pipe[1]
        val activity = AtomicLong(SystemClock.elapsedRealtime())
        val fed = AtomicBoolean(false)
        val wroteAny = AtomicBoolean(false)
        // Not a child of this call: a write blocked on a pipe the recognizer no longer reads must not
        // hold the result back (it ends with a broken pipe once the recognizer lets the read end go).
        val writerJob = writerScope.launch {
            try {
                ParcelFileDescriptor.AutoCloseOutputStream(writeEnd).use { out ->
                    streamAudioAs16kMonoPcm16(file) { block, length ->
                        // The transcription is over (finished, stalled or left): stop decoding.
                        ensureActive()
                        out.write(block, 0, length)
                        wroteAny.set(true)
                        activity.set(SystemClock.elapsedRealtime())
                    }
                    out.flush()
                }
            } catch (e: Exception) {
                if (e is CancellationException) throw e
                // The recognizer stopped reading (or the file could not be decoded): nothing more to feed.
            } finally {
                fed.set(true)
                activity.set(SystemClock.elapsedRealtime())
            }
        }
        val main = Handler(Looper.getMainLooper())
        val session = FileRecognition(readEnd, fed, activity)
        main.post { session.start() }
        val watchdog = launch {
            while (!session.result.isCompleted) {
                delay(WATCHDOG_TICK_MS)
                // Once the whole file is in the pipe only the last results are awaited: a shorter wait.
                val limit = if (fed.get()) FED_STALL_TIMEOUT_MS else STALL_TIMEOUT_MS
                if (SystemClock.elapsedRealtime() - activity.get() > limit) {
                    main.post { session.finish() }
                    break
                }
            }
        }
        try {
            session.result.await()?.takeIf { wroteAny.get() }
        } finally {
            watchdog.cancel()
            writerJob.cancel()
            main.post { session.cancel() }
            runCatching { readEnd.close() }
        }
    }

    /**
     * One file transcription on the main thread. Results of every segment (or of every restarted
     * session) are joined with spaces into [result].
     */
    private inner class FileRecognition(
        private val readEnd: ParcelFileDescriptor,
        private val fed: AtomicBoolean,
        private val activity: AtomicLong,
    ) {
        val result = CompletableDeferred<String?>()
        private val collected = StringBuilder()
        private var rec: SpeechRecognizer? = null
        private var restarts = 0

        private val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
            putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            putExtra(RecognizerIntent.EXTRA_LANGUAGE, Locale.KOREAN.toLanguageTag())
            putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true)
            if (Build.VERSION.SDK_INT >= 33) {
                putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE, readEnd)
                putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE_CHANNEL_COUNT, 1)
                putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE_ENCODING, AudioFormat.ENCODING_PCM_16BIT)
                putExtra(RecognizerIntent.EXTRA_AUDIO_SOURCE_SAMPLING_RATE, TARGET_ASR_SAMPLE_RATE)
                // One session for the whole pipe: segment results until the audio source ends.
                putExtra(RecognizerIntent.EXTRA_SEGMENTED_SESSION, RecognizerIntent.EXTRA_AUDIO_SOURCE)
            }
        }

        fun start() {
            if (result.isCompleted) return
            // On-device only: a saved recording is never sent to the network recognizer.
            val created = runCatching {
                if (Build.VERSION.SDK_INT >= 31 && SpeechRecognizer.isOnDeviceRecognitionAvailable(context)) {
                    SpeechRecognizer.createOnDeviceSpeechRecognizer(context)
                } else {
                    null
                }
            }.getOrNull()
            if (created == null) {
                result.complete(null)
                return
            }
            rec = created
            created.setRecognitionListener(listener)
            runCatching { created.startListening(intent) }.onFailure { finish() }
        }

        /** Ends with what was recognized so far. */
        fun finish() {
            if (result.isCompleted) return
            runCatching { rec?.destroy() }
            rec = null
            result.complete(collected.toString().trim().ifEmpty { null })
        }

        fun cancel() {
            rec?.let { runCatching { it.cancel(); it.destroy() } }
            rec = null
            if (!result.isCompleted) result.complete(null)
        }

        private fun append(results: Bundle?): Boolean {
            activity.set(SystemClock.elapsedRealtime())
            val text = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()?.trim().orEmpty()
            if (text.isEmpty()) return false
            if (collected.isNotEmpty()) collected.append(' ')
            collected.append(text)
            return true
        }

        /** Listens again on the same pipe (a recognizer that ends its session after one result). */
        private fun restart() {
            val r = rec
            if (r == null || result.isCompleted || restarts >= MAX_RESTARTS) return finish()
            restarts++
            runCatching { r.startListening(intent) }.onFailure { finish() }
        }

        private val listener = object : RecognitionListener {
            override fun onReadyForSpeech(params: Bundle?) = Unit
            override fun onBeginningOfSpeech() = Unit
            override fun onRmsChanged(rmsdB: Float) = Unit
            override fun onBufferReceived(buffer: ByteArray?) = Unit
            override fun onEndOfSpeech() = Unit
            override fun onPartialResults(partialResults: Bundle?) {
                activity.set(SystemClock.elapsedRealtime())
            }
            override fun onEvent(eventType: Int, params: Bundle?) = Unit

            override fun onSegmentResults(segmentResults: Bundle) {
                append(segmentResults)
            }

            override fun onEndOfSegmentedSession() = finish()

            override fun onResults(results: Bundle?) {
                val got = append(results)
                // Not segmented: go on while the file still feeds the pipe (or the last result had text).
                if (!fed.get() || got) restart() else finish()
            }

            override fun onError(error: Int) {
                activity.set(SystemClock.elapsedRealtime())
                val quiet = error == SpeechRecognizer.ERROR_NO_MATCH || error == SpeechRecognizer.ERROR_SPEECH_TIMEOUT
                if (quiet && !fed.get()) restart() else finish()
            }
        }
    }

    /**
     * Decodes [file]'s first audio track and hands it to [sink] as 16 kHz mono 16-bit PCM in blocks,
     * as it is decoded (nothing is kept beyond one block).
     */
    private fun streamAudioAs16kMonoPcm16(file: File, sink: (ByteArray, Int) -> Unit) {
        val extractor = MediaExtractor()
        var codec: MediaCodec? = null
        var sampleRate = TARGET_ASR_SAMPLE_RATE
        var channels = 1
        var resampler: PcmResampler? = null
        var shorts = ShortArray(0)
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
            if (audioTrack < 0 || format == null) return
            extractor.selectTrack(audioTrack)
            val mime = format.getString(MediaFormat.KEY_MIME) ?: return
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
                            val count = shortBuf.remaining()
                            if (shorts.size < count) shorts = ShortArray(count)
                            shortBuf.get(shorts, 0, count)
                            // The output format is final by the first output buffer.
                            val r = resampler ?: PcmResampler(sampleRate, channels, TARGET_ASR_SAMPLE_RATE, sink = sink).also { resampler = it }
                            r.push(shorts, count)
                        }
                        dec.releaseOutputBuffer(outIdx, false)
                        if ((info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0) sawOutputEos = true
                    }
                }
            }
            resampler?.finish()
        } finally {
            runCatching { codec?.stop() }
            runCatching { codec?.release() }
            runCatching { extractor.release() }
        }
    }

    companion object {
        private const val TARGET_ASR_SAMPLE_RATE = 16_000

        /** A transcription with no audio read and no result for this long is ended with what it has. */
        private const val STALL_TIMEOUT_MS = 45_000L

        /** The same once the file has been fed whole (the recognizer only has its last results to give). */
        private const val FED_STALL_TIMEOUT_MS = 10_000L
        private const val WATCHDOG_TICK_MS = 1_000L

        /** Guard for recognizers that end each session after one result. */
        private const val MAX_RESTARTS = 2_000

        /** Folders and prefs of the removed downloadable models (voice packs, manuscript/illustration packs). */
        private val REMOVED_MODEL_DIRS = listOf("tts-models", "analysis-models")
        private val REMOVED_PREFS = listOf("civilight_tts_models")

        /**
         * Deletes what the removed model downloads left in app storage: installed packs and any
         * `.part`/`.tmp` leftovers of a cut-off download. Cheap when nothing is there, so the shell
         * calls it on every start; after the first run it finds nothing. Runs off the main thread.
         */
        fun purgeRemovedModelFiles(context: Context) {
            for (name in REMOVED_MODEL_DIRS) {
                val dir = File(context.filesDir, name)
                if (dir.exists()) runCatching { dir.deleteRecursively() }
            }
            for (name in REMOVED_PREFS) {
                runCatching {
                    context.getSharedPreferences(name, Context.MODE_PRIVATE).edit().clear().commit()
                    context.deleteSharedPreferences(name)
                }
            }
        }
    }
}
