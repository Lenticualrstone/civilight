package io.github.lenticualrstone.civilight.studio

/**
 * Streaming down-mix and linear resample of interleaved 16-bit PCM to mono 16-bit little-endian PCM
 * at [dstRate], for feeding a recognizer chunk by chunk (a long recording is never held whole).
 * [push] the decoder's chunks in order, then [finish]; output goes to [sink] in blocks of at most
 * [blockBytes]. Same samples as a one-shot linear resample of the whole file. Pure, so it is
 * unit-tested on the JVM.
 */
internal class PcmResampler(
    srcRate: Int,
    channels: Int,
    private val dstRate: Int,
    blockBytes: Int = 16 * 1024,
    private val sink: (ByteArray, Int) -> Unit,
) {
    private val channels = channels.coerceAtLeast(1)
    private val srcRate = if (srcRate > 0) srcRate else dstRate
    private val ratio = this.srcRate.toDouble() / dstRate.toDouble()
    private val block = ByteArray((blockBytes / 2 * 2).coerceAtLeast(2))
    private var filled = 0

    /** Mono source samples seen so far; the newest two are kept for interpolation. */
    private var seen = 0L
    private var prev = 0f
    private var last = 0f

    /** Index of the next output sample. */
    private var next = 0L

    /** Adds [count] interleaved samples of [pcm]. */
    fun push(pcm: ShortArray, count: Int = pcm.size) {
        val frames = count / channels
        for (f in 0 until frames) {
            var sum = 0f
            val base = f * channels
            for (c in 0 until channels) sum += pcm[base + c] / 32768f
            add(sum / channels)
        }
    }

    private fun add(sample: Float) {
        prev = last
        last = sample
        seen++
        // Output i needs source samples floor(i·ratio) and the one after it.
        while (true) {
            val pos = next * ratio
            val idx = pos.toLong()
            if (idx + 1 > seen - 1) break
            // Every earlier pair was used when it arrived, so idx is seen − 2 here.
            emit(prev + (last - prev) * (pos - idx).toFloat())
            next++
        }
    }

    /** Emits the tail (the last sample is held, as a one-shot resample clamps it) and flushes. */
    fun finish() {
        if (seen > 0) {
            val total = (seen / ratio).toLong().coerceAtLeast(1)
            // What is left starts at or past the last sample, which a one-shot resample clamps to.
            while (next < total) {
                emit(last)
                next++
            }
        }
        if (filled > 0) sink(block, filled)
        filled = 0
    }

    private fun emit(value: Float) {
        val s = (value.coerceIn(-1f, 1f) * 32767f).toInt()
        block[filled++] = (s and 0xFF).toByte()
        block[filled++] = ((s shr 8) and 0xFF).toByte()
        if (filled == block.size) {
            sink(block, filled)
            filled = 0
        }
    }
}
