package io.github.lenticualrstone.civilight.studio

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.ByteArrayOutputStream
import kotlin.math.abs
import kotlin.math.sin

/** The chunked resampler gives the same PCM as resampling the whole recording at once. */
class PcmResamplerTest {
    /** The one-shot path the bridge used before (whole file in memory). */
    private fun oneShot(pcm: ShortArray, srcRate: Int, channels: Int, dstRate: Int): ByteArray {
        val frames = pcm.size / channels
        val mono = FloatArray(frames)
        for (f in 0 until frames) {
            var sum = 0f
            for (c in 0 until channels) sum += pcm[f * channels + c] / 32768f
            mono[f] = sum / channels
        }
        val ratio = srcRate.toDouble() / dstRate
        val dstLen = (mono.size / ratio).toInt().coerceAtLeast(1)
        val out = ByteArray(dstLen * 2)
        for (i in 0 until dstLen) {
            val pos = i * ratio
            val idx = pos.toInt()
            val frac = (pos - idx).toFloat()
            val s0 = mono[idx.coerceIn(0, mono.lastIndex)]
            val s1 = mono[(idx + 1).coerceIn(0, mono.lastIndex)]
            val s = ((s0 + (s1 - s0) * frac).coerceIn(-1f, 1f) * 32767f).toInt()
            out[i * 2] = (s and 0xFF).toByte()
            out[i * 2 + 1] = ((s shr 8) and 0xFF).toByte()
        }
        return out
    }

    private fun streamed(pcm: ShortArray, srcRate: Int, channels: Int, dstRate: Int, chunkFrames: Int): ByteArray {
        val out = ByteArrayOutputStream()
        val r = PcmResampler(srcRate, channels, dstRate, blockBytes = 1000) { b, n -> out.write(b, 0, n) }
        var at = 0
        while (at < pcm.size) {
            val n = minOf(chunkFrames * channels, pcm.size - at)
            r.push(pcm.copyOfRange(at, at + n))
            at += n
        }
        r.finish()
        return out.toByteArray()
    }

    private fun tone(frames: Int, channels: Int): ShortArray =
        ShortArray(frames * channels) { i -> (sin(i / channels * 0.05 + (i % channels)) * 20_000).toInt().toShort() }

    @Test
    fun `chunked output matches the whole-file resample`() {
        for ((rate, channels) in listOf(44_100 to 2, 48_000 to 1, 16_000 to 1, 8_000 to 1, 22_050 to 2)) {
            val pcm = tone(10_007, channels)
            val whole = oneShot(pcm, rate, channels, 16_000)
            for (chunk in listOf(1, 37, 1024, 20_000)) {
                val got = streamed(pcm, rate, channels, 16_000, chunk)
                // The stream may hold one extra sample at the very end (the file length is unknown while streaming).
                assertTrue("rate=$rate chunk=$chunk ${got.size} vs ${whole.size}", abs(got.size - whole.size) <= 2)
                val n = minOf(got.size, whole.size)
                assertArrayEquals("rate=$rate chunk=$chunk", whole.copyOf(n), got.copyOf(n))
            }
        }
    }
}
