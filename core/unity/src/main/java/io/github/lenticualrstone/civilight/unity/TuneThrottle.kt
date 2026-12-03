package io.github.lenticualrstone.civilight.unity

import io.github.lenticualrstone.civilight.model.project.BiomeTune

/**
 * Latest-wins rate limit for live tunes: the first value of a quiet target goes to [sink] at once, later ones within
 * [intervalMs] replace each other and the last is delivered when the interval is over, so the final slider position
 * is never lost. Plain Kotlin ([now] and [schedule] are injected) so it is unit-tested without Android.
 */
internal class TuneThrottle(
    private val intervalMs: Long,
    private val now: () -> Long,
    private val schedule: (delayMs: Long, run: Runnable) -> Unit,
    private val sink: (target: String, tune: BiomeTune) -> Unit,
) {
    private val lock = Any()
    private val pending = LinkedHashMap<String, BiomeTune>()
    private val lastSent = HashMap<String, Long>()
    private var scheduled = false

    fun offer(target: String, tune: BiomeTune) {
        val sendNow = synchronized(lock) {
            val t = now()
            val last = lastSent[target]
            if (target !in pending && (last == null || t - last >= intervalMs)) {
                lastSent[target] = t
                true
            } else {
                pending[target] = tune
                if (!scheduled) {
                    scheduled = true
                    val wait = if (last == null) intervalMs else (intervalMs - (t - last)).coerceIn(1L, intervalMs)
                    schedule(wait, Runnable { flush() })
                }
                false
            }
        }
        if (sendNow) sink(target, tune)
    }

    /** Forgets a value of [target] that was not delivered yet. */
    fun drop(target: String) = synchronized(lock) {
        pending.remove(target)
        lastSent.remove(target)
        Unit
    }

    private fun flush() {
        val out = synchronized(lock) {
            scheduled = false
            val t = now()
            val copy = pending.toList()
            pending.clear()
            copy.forEach { lastSent[it.first] = t }
            copy
        }
        out.forEach { (target, tune) -> sink(target, tune) }
    }
}
