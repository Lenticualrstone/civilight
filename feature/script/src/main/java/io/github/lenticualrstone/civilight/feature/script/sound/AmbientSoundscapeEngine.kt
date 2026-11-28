package io.github.lenticualrstone.civilight.feature.script.sound

import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlin.math.PI
import kotlin.math.sin
import kotlin.random.Random

/**
 * (0.8.0, Labs · Sound/Focus) Real-time synthesized ambient soundscape presets (0 KB bundled assets).
 * Uses lightweight low-pass / pink-brown noise + stochastic crackle synthesis on a background PCM stream.
 */
enum class SoundscapePreset(val label: String) {
    OFF("꺼짐"),
    RAIN("빗소리"),
    FIREPLACE("모닥불"),
    NIGHT_WIND("밤바람"),
    CAFE("카페 소음"),
}

@Stable
class AmbientSoundscapeController {
    var preset by mutableStateOf(SoundscapePreset.OFF)
        private set
    var volume by mutableFloatStateOf(0.45f)
        private set

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var playJob: Job? = null

    fun select(next: SoundscapePreset) {
        if (preset == next) return
        preset = next
        restart()
    }

    fun setLevel(level: Float) {
        volume = level.coerceIn(0.05f, 1f)
    }

    fun stop() {
        preset = SoundscapePreset.OFF
        playJob?.cancel()
        playJob = null
    }

    fun dispose() {
        stop()
        scope.cancel()
    }

    private fun restart() {
        playJob?.cancel()
        val active = preset
        if (active == SoundscapePreset.OFF) {
            playJob = null
            return
        }
        playJob = scope.launch {
            runSynthesizer(active)
        }
    }

    private fun runSynthesizer(mode: SoundscapePreset) {
        val sampleRate = 22_050
        val minBuf = AudioTrack.getMinBufferSize(
            sampleRate,
            AudioFormat.CHANNEL_OUT_MONO,
            AudioFormat.ENCODING_PCM_16BIT,
        ).coerceAtLeast(2048)
        val track = runCatching {
            AudioTrack.Builder()
                .setAudioAttributes(
                    AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_MEDIA)
                        .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                        .build(),
                )
                .setAudioFormat(
                    AudioFormat.Builder()
                        .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                        .setSampleRate(sampleRate)
                        .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                        .build(),
                )
                .setBufferSizeInBytes(minBuf * 2)
                .setTransferMode(AudioTrack.MODE_STREAM)
                .build()
        }.getOrNull() ?: return

        val pcm = ShortArray(minBuf / 2)
        val rng = Random(System.nanoTime())
        var b0 = 0f
        var b1 = 0f
        var b2 = 0f
        var brown = 0f
        var crackle = 0f
        var phase = 0.0
        var fadeGain = 0f

        try {
            track.play()
            while (scope.isActive && preset == mode) {
                val targetVol = volume * 0.34f
                for (i in pcm.indices) {
                    fadeGain += (targetVol - fadeGain) * 0.0008f
                    val white = rng.nextFloat() * 2f - 1f
                    // Paul Kellet pink filter approximation.
                    b0 = 0.99765f * b0 + white * 0.0990460f
                    b1 = 0.96300f * b1 + white * 0.2965164f
                    b2 = 0.57000f * b2 + white * 1.0526913f
                    val pink = (b0 + b1 + b2 + white * 0.1848f) * 0.18f
                    // Integrated brown noise with leak.
                    brown = (brown + white * 0.035f) * 0.992f

                    val sample = when (mode) {
                        SoundscapePreset.RAIN -> {
                            val pattering = if (rng.nextFloat() < 0.0012f) (rng.nextFloat() * 0.32f) else 0f
                            (pink * 0.72f + brown * 0.45f + pattering)
                        }
                        SoundscapePreset.FIREPLACE -> {
                            if (rng.nextFloat() < 0.00045f) crackle = (rng.nextFloat() * 0.9f - 0.35f)
                            crackle *= 0.93f
                            (brown * 1.15f + pink * 0.22f + crackle * 0.55f)
                        }
                        SoundscapePreset.NIGHT_WIND -> {
                            phase += 0.00018
                            val swell = (0.55f + 0.45f * sin(phase * 2.0 * PI).toFloat())
                            (brown * 1.1f * swell + pink * 0.16f * swell)
                        }
                        SoundscapePreset.CAFE -> {
                            phase += 0.00042
                            val murmur = 0.75f + 0.25f * sin(phase * 2.0 * PI).toFloat()
                            (pink * 0.48f * murmur + brown * 0.65f)
                        }
                        SoundscapePreset.OFF -> 0f
                    }
                    val scaled = (sample * fadeGain * 32767f).toInt().coerceIn(-32767, 32767)
                    pcm[i] = scaled.toShort()
                }
                track.write(pcm, 0, pcm.size)
            }
        } catch (_: Throwable) {
            // AudioTrack released or interrupted.
        } finally {
            runCatching {
                track.pause()
                track.flush()
                track.release()
            }
        }
    }
}

@Composable
internal fun rememberAmbientSoundscape(): AmbientSoundscapeController {
    val controller = remember { AmbientSoundscapeController() }
    DisposableEffect(controller) {
        onDispose { controller.dispose() }
    }
    return controller
}
