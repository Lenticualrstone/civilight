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
import kotlin.math.tanh
import kotlin.random.Random

/**
 * (0.8.1, Labs · Sound/Focus) High-fidelity 4-channel Stereo 44.1 kHz Ambient Soundscape Mixer.
 * Supports simultaneous layering of Rain, Fireplace, Night Wind, and Cafe Ambience with independent
 * per-track levels, stereo decorrelation, resonant crackle/droplet synthesis, and soft master limiter.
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
    var volume by mutableFloatStateOf(0.55f)
        private set

    // Independent 4-channel multi-track layer gains (0f..1f)
    var rainLevel by mutableFloatStateOf(0f)
        private set
    var fireLevel by mutableFloatStateOf(0f)
        private set
    var windLevel by mutableFloatStateOf(0f)
        private set
    var cafeLevel by mutableFloatStateOf(0f)
        private set

    val anyActive: Boolean
        get() = rainLevel > 0.01f || fireLevel > 0.01f || windLevel > 0.01f || cafeLevel > 0.01f

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var playJob: Job? = null

    /** Quick single-preset selection (backward-compatible with 0.8.0 controls). */
    fun select(next: SoundscapePreset) {
        preset = next
        when (next) {
            SoundscapePreset.OFF -> {
                rainLevel = 0f
                fireLevel = 0f
                windLevel = 0f
                cafeLevel = 0f
            }
            SoundscapePreset.RAIN -> {
                rainLevel = 0.72f; fireLevel = 0f; windLevel = 0.18f; cafeLevel = 0f
            }
            SoundscapePreset.FIREPLACE -> {
                rainLevel = 0f; fireLevel = 0.78f; windLevel = 0.12f; cafeLevel = 0f
            }
            SoundscapePreset.NIGHT_WIND -> {
                rainLevel = 0f; fireLevel = 0f; windLevel = 0.75f; cafeLevel = 0f
            }
            SoundscapePreset.CAFE -> {
                rainLevel = 0.14f; fireLevel = 0f; windLevel = 0f; cafeLevel = 0.72f
            }
        }
        syncPlayback()
    }

    /** Adjusts an individual channel layer (enables simultaneous 4-channel mixing!). */
    fun setTrackLevel(track: SoundscapePreset, level: Float) {
        val v = level.coerceIn(0f, 1f)
        when (track) {
            SoundscapePreset.RAIN -> rainLevel = v
            SoundscapePreset.FIREPLACE -> fireLevel = v
            SoundscapePreset.NIGHT_WIND -> windLevel = v
            SoundscapePreset.CAFE -> cafeLevel = v
            SoundscapePreset.OFF -> {
                stop()
                return
            }
        }
        preset = when {
            !anyActive -> SoundscapePreset.OFF
            rainLevel >= fireLevel && rainLevel >= windLevel && rainLevel >= cafeLevel -> SoundscapePreset.RAIN
            fireLevel >= windLevel && fireLevel >= cafeLevel -> SoundscapePreset.FIREPLACE
            windLevel >= cafeLevel -> SoundscapePreset.NIGHT_WIND
            else -> SoundscapePreset.CAFE
        }
        syncPlayback()
    }

    fun setLevel(level: Float) {
        volume = level.coerceIn(0.05f, 1f)
    }

    fun stop() {
        preset = SoundscapePreset.OFF
        rainLevel = 0f
        fireLevel = 0f
        windLevel = 0f
        cafeLevel = 0f
        playJob?.cancel()
        playJob = null
    }

    fun dispose() {
        stop()
        scope.cancel()
    }

    private fun syncPlayback() {
        if (!anyActive) {
            playJob?.cancel()
            playJob = null
            return
        }
        if (playJob?.isActive == true) return
        playJob = scope.launch {
            runStereoMixer()
        }
    }

    private fun runStereoMixer() {
        val sampleRate = 44_100
        val minBuf = AudioTrack.getMinBufferSize(
            sampleRate,
            AudioFormat.CHANNEL_OUT_STEREO,
            AudioFormat.ENCODING_PCM_16BIT,
        ).coerceAtLeast(4096)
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
                        .setChannelMask(AudioFormat.CHANNEL_OUT_STEREO)
                        .build(),
                )
                .setBufferSizeInBytes(minBuf * 2)
                .setTransferMode(AudioTrack.MODE_STREAM)
                .build()
        }.getOrNull() ?: return

        val frames = (minBuf / 4).coerceAtLeast(1024)
        val pcm = ShortArray(frames * 2)
        val rngL = Random(System.nanoTime())
        val rngR = Random(System.nanoTime() xor 0x5DEECE66DL)

        // Stereo decorrelated Paul Kellet pink + leaky brown noise integrators
        var b0L = 0f; var b1L = 0f; var b2L = 0f; var brL = 0f
        var b0R = 0f; var b1R = 0f; var b2R = 0f; var brR = 0f
        var crackleL = 0f; var crackleR = 0f
        var dropEnvL = 0f; var dropEnvR = 0f
        var windPhase = 0.0
        var cafePhase = 0.0
        var gRain = 0f; var gFire = 0f; var gWind = 0f; var gCafe = 0f

        try {
            track.play()
            while (scope.isActive && anyActive) {
                val master = volume * 0.42f
                val tRain = rainLevel
                val tFire = fireLevel
                val tWind = windLevel
                val tCafe = cafeLevel

                for (f in 0 until frames) {
                    // Smooth per-sample gain interpolation (zero zipper noise)
                    gRain += (tRain - gRain) * 0.0004f
                    gFire += (tFire - gFire) * 0.0004f
                    gWind += (tWind - gWind) * 0.0004f
                    gCafe += (tCafe - gCafe) * 0.0004f

                    val wL = rngL.nextFloat() * 2f - 1f
                    val wR = rngR.nextFloat() * 2f - 1f

                    b0L = 0.99765f * b0L + wL * 0.0990460f
                    b1L = 0.96300f * b1L + wL * 0.2965164f
                    b2L = 0.57000f * b2L + wL * 1.0526913f
                    val pinkL = (b0L + b1L + b2L + wL * 0.1848f) * 0.17f
                    brL = (brL + wL * 0.028f) * 0.994f

                    b0R = 0.99765f * b0R + wR * 0.0990460f
                    b1R = 0.96300f * b1R + wR * 0.2965164f
                    b2R = 0.57000f * b2R + wR * 1.0526913f
                    val pinkR = (b0R + b1R + b2R + wR * 0.1848f) * 0.17f
                    brR = (brR + wR * 0.028f) * 0.994f

                    var mixL = 0f
                    var mixR = 0f

                    // 1. Stereo Rain (soft pink sheet + wide stereo droplet patter)
                    if (gRain > 0.001f) {
                        if (rngL.nextFloat() < 0.0007f) dropEnvL = rngL.nextFloat() * 0.38f
                        if (rngR.nextFloat() < 0.0007f) dropEnvR = rngR.nextFloat() * 0.38f
                        dropEnvL *= 0.92f
                        dropEnvR *= 0.92f
                        mixL += (pinkL * 0.78f + brL * 0.36f + dropEnvL * wL) * gRain
                        mixR += (pinkR * 0.78f + brR * 0.36f + dropEnvR * wR) * gRain
                    }

                    // 2. Warm Fireplace (deep stereo hearth rumble + independent log crackles)
                    if (gFire > 0.001f) {
                        if (rngL.nextFloat() < 0.00028f) crackleL = (rngL.nextFloat() * 1.1f - 0.4f)
                        if (rngR.nextFloat() < 0.00028f) crackleR = (rngR.nextFloat() * 1.1f - 0.4f)
                        crackleL *= 0.91f
                        crackleR *= 0.91f
                        mixL += (brL * 1.18f + pinkL * 0.18f + crackleL * 0.58f) * gFire
                        mixR += (brR * 1.18f + pinkR * 0.18f + crackleR * 0.58f) * gFire
                    }

                    // 3. Night Wind (slow drifting stereo LFO swell across left/right field)
                    if (gWind > 0.001f) {
                        windPhase += 0.000095
                        val swellL = 0.52f + 0.48f * sin(windPhase * 2.0 * PI).toFloat()
                        val swellR = 0.52f + 0.48f * sin(windPhase * 2.0 * PI + 0.85).toFloat()
                        mixL += (brL * 1.05f * swellL + pinkL * 0.14f * swellL) * gWind
                        mixR += (brR * 1.05f * swellR + pinkR * 0.14f * swellR) * gWind
                    }

                    // 4. Cafe Ambience (warm mid-band murmur with subtle acoustic room modulation)
                    if (gCafe > 0.001f) {
                        cafePhase += 0.00023
                        val murmurL = 0.74f + 0.26f * sin(cafePhase * 2.0 * PI).toFloat()
                        val murmurR = 0.74f + 0.26f * sin(cafePhase * 2.0 * PI + 1.4).toFloat()
                        mixL += (pinkL * 0.52f * murmurL + brL * 0.58f) * gCafe
                        mixR += (pinkR * 0.52f * murmurR + brR * 0.58f) * gCafe
                    }

                    // Soft analog-style tanh limiter so layered channels never clip
                    val outL = tanh((mixL * master).toDouble()).toFloat()
                    val outR = tanh((mixR * master).toDouble()).toFloat()
                    pcm[f * 2] = (outL * 32767f).toInt().coerceIn(-32767, 32767).toShort()
                    pcm[f * 2 + 1] = (outR * 32767f).toInt().coerceIn(-32767, 32767).toShort()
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
