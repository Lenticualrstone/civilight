package io.github.lenticualrstone.civilight.studio

import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import io.github.lenticualrstone.civilight.feature.recorder.speech.SpeechEngine
import io.github.lenticualrstone.civilight.feature.recorder.speech.SpeechListener
import java.util.Locale

/**
 * Native Android SpeechRecognizer implementing [SpeechEngine] for the Life Recorder; segments
 * across silences until [stop].
 *
 * - [onDeviceOnly] (the `기기` mode): only `createOnDeviceSpeechRecognizer` (API 31+). When the
 *   device has no on-device recognizer the engine reports itself unavailable, so the take shows
 *   `받아쓰기 쓸 수 없음`; it never falls back to the network recognizer.
 * - Errors restart the session with a growing delay, at most [MAX_ERROR_RESTARTS] times in a row;
 *   then (or at once on a fatal error) the engine stops listening and calls
 *   [SpeechListener.onStopped] instead of looking like it still listens.
 */
class AndroidSpeechEngine(
    private val context: Context,
    private val onDeviceOnly: Boolean = true,
) : SpeechEngine {
    private val main = Handler(Looper.getMainLooper())
    private var recognizer: SpeechRecognizer? = null
    private var listener: SpeechListener? = null
    private var listening = false
    private var paused = false
    private var lastPartial = ""
    private var errorRestarts = 0

    private val onDeviceAvailable: Boolean
        get() = Build.VERSION.SDK_INT >= 31 && SpeechRecognizer.isOnDeviceRecognitionAvailable(context)

    override val available: Boolean
        get() = if (onDeviceOnly) onDeviceAvailable else onDeviceAvailable || SpeechRecognizer.isRecognitionAvailable(context)

    override fun start(listener: SpeechListener) {
        main.post {
            this.listener = listener
            this.listening = true
            this.paused = false
            this.lastPartial = ""
            this.errorRestarts = 0
            startSessionOnMain()
        }
    }

    override fun pause() {
        main.post {
            paused = true
            flushPartialAsFinal()
            destroyRecognizerOnMain()
        }
    }

    override fun resume() {
        main.post {
            if (!listening || !paused) return@post
            paused = false
            errorRestarts = 0
            startSessionOnMain()
        }
    }

    override fun stop() {
        main.post {
            val l = listener
            listening = false
            paused = false
            flushPartialAsFinal()
            destroyRecognizerOnMain()
            listener = null
            l?.onFinished()
        }
    }

    private fun flushPartialAsFinal() {
        val tail = lastPartial.trim()
        if (tail.isNotEmpty()) {
            listener?.onFinal(tail)
            lastPartial = ""
        }
    }

    private fun startSessionOnMain() {
        if (!listening || paused) return
        destroyRecognizerOnMain()
        val useOnDevice = onDeviceAvailable
        val rec = runCatching {
            when {
                useOnDevice -> SpeechRecognizer.createOnDeviceSpeechRecognizer(context)
                onDeviceOnly -> null
                else -> SpeechRecognizer.createSpeechRecognizer(context)
            }
        }.getOrNull()
        if (rec == null) {
            giveUpOnMain()
            return
        }
        recognizer = rec
        rec.setRecognitionListener(object : RecognitionListener {
            override fun onReadyForSpeech(params: Bundle?) = Unit
            override fun onBeginningOfSpeech() = Unit
            override fun onBufferReceived(buffer: ByteArray?) = Unit
            override fun onEndOfSpeech() = Unit
            override fun onEvent(eventType: Int, params: Bundle?) = Unit

            override fun onRmsChanged(rmsdB: Float) {
                if (!listening || paused) return
                val level = ((rmsdB + 2f) / 12f).coerceIn(0f, 1f)
                listener?.onLevel(level)
            }

            override fun onPartialResults(partialResults: Bundle?) {
                if (!listening || paused) return
                val text = partialResults?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()?.trim().orEmpty()
                if (text.isNotEmpty()) {
                    errorRestarts = 0
                    lastPartial = text
                    listener?.onPartial(text)
                }
            }

            override fun onResults(results: Bundle?) {
                if (!listening) return
                val text = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()?.trim().orEmpty()
                val committed = text.ifEmpty { lastPartial.trim() }
                lastPartial = ""
                errorRestarts = 0
                if (committed.isNotEmpty()) listener?.onFinal(committed)
                if (!paused) scheduleRestart()
            }

            override fun onError(error: Int) {
                if (!listening || paused) return
                flushPartialAsFinal()
                when {
                    error in FATAL_ERRORS -> giveUpOnMain()
                    // Silence: keep listening through it (LRC-08); not a failure.
                    error == SpeechRecognizer.ERROR_NO_MATCH || error == SpeechRecognizer.ERROR_SPEECH_TIMEOUT ->
                        scheduleRestart(delayMs = 300L)
                    errorRestarts >= MAX_ERROR_RESTARTS -> giveUpOnMain()
                    else -> {
                        val delayMs = (BASE_RETRY_MS shl errorRestarts).coerceAtMost(MAX_RETRY_MS)
                        errorRestarts++
                        scheduleRestart(delayMs = delayMs)
                    }
                }
            }
        })

        val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
            putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            putExtra(RecognizerIntent.EXTRA_LANGUAGE, Locale.KOREAN.toLanguageTag())
            putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
            if (onDeviceOnly) {
                putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true)
            }
        }
        runCatching { rec.startListening(intent) }.onFailure { giveUpOnMain() }
    }

    /** Stops listening for good (the audio take itself goes on) and tells the screen. */
    private fun giveUpOnMain() {
        if (!listening) return
        flushPartialAsFinal()
        destroyRecognizerOnMain()
        listening = false
        listener?.onStopped()
    }

    private fun scheduleRestart(delayMs: Long = 120L) {
        main.postDelayed({
            if (listening && !paused) startSessionOnMain()
        }, delayMs)
    }

    private companion object {
        const val MAX_ERROR_RESTARTS = 5
        const val BASE_RETRY_MS = 300L
        const val MAX_RETRY_MS = 5_000L

        /** Errors a restart cannot fix: no permission, Korean not supported or not installed. */
        val FATAL_ERRORS = setOf(
            SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS,
            SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED,
            SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE,
        )
    }

    private fun destroyRecognizerOnMain() {
        recognizer?.let { rec ->
            runCatching { rec.cancel() }
            runCatching { rec.destroy() }
        }
        recognizer = null
    }
}
