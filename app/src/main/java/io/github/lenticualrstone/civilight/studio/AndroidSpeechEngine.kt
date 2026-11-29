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
 * (0.8.4) Native Android on-device SpeechRecognizer implementing [SpeechEngine] for Life Recorder.
 * Uses `createOnDeviceSpeechRecognizer` on API 31+ when available (zero bundled ASR model size)
 * with automatic fallback to the platform recognizer, and segments across silences until [stop].
 */
class AndroidSpeechEngine(
    private val context: Context,
    private val preferOffline: Boolean = true,
) : SpeechEngine {
    private val main = Handler(Looper.getMainLooper())
    private var recognizer: SpeechRecognizer? = null
    private var listener: SpeechListener? = null
    private var listening = false
    private var paused = false
    private var lastPartial = ""

    override val available: Boolean
        get() = (Build.VERSION.SDK_INT >= 31 && SpeechRecognizer.isOnDeviceRecognitionAvailable(context)) ||
            SpeechRecognizer.isRecognitionAvailable(context)

    override fun start(listener: SpeechListener) {
        main.post {
            this.listener = listener
            this.listening = true
            this.paused = false
            this.lastPartial = ""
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
        val useOnDevice = Build.VERSION.SDK_INT >= 31 && SpeechRecognizer.isOnDeviceRecognitionAvailable(context)
        val rec = runCatching {
            if (useOnDevice) {
                SpeechRecognizer.createOnDeviceSpeechRecognizer(context)
            } else {
                SpeechRecognizer.createSpeechRecognizer(context)
            }
        }.getOrNull() ?: return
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
                    lastPartial = text
                    listener?.onPartial(text)
                }
            }

            override fun onResults(results: Bundle?) {
                if (!listening) return
                val text = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()?.trim().orEmpty()
                val committed = text.ifEmpty { lastPartial.trim() }
                lastPartial = ""
                if (committed.isNotEmpty()) listener?.onFinal(committed)
                if (!paused) scheduleRestart()
            }

            override fun onError(error: Int) {
                if (!listening || paused) return
                flushPartialAsFinal()
                val fatal = error == SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS ||
                    error == SpeechRecognizer.ERROR_CLIENT
                if (!fatal) scheduleRestart(delayMs = 300L)
            }
        })

        val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
            putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            putExtra(RecognizerIntent.EXTRA_LANGUAGE, Locale.KOREAN.toLanguageTag())
            putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
            if (preferOffline) {
                putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true)
            }
        }
        runCatching { rec.startListening(intent) }
    }

    private fun scheduleRestart(delayMs: Long = 120L) {
        main.postDelayed({
            if (listening && !paused) startSessionOnMain()
        }, delayMs)
    }

    private fun destroyRecognizerOnMain() {
        recognizer?.let { rec ->
            runCatching { rec.cancel() }
            runCatching { rec.destroy() }
        }
        recognizer = null
    }
}
