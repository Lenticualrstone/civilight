package io.github.lenticualrstone.civilight.store.io

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

/**
 * Debounced saving (§8.2): [markDirty] (re)starts a [debounceMs] timer, and a [maxDelayMs] timer
 * started by the first unsaved change makes sure continuous editing still saves. [flush] saves at
 * once. Saves never overlap; [save] itself decides whether anything is left to write.
 *
 * A timer only saves while it is still the current one (a replaced timer never clears a newer one).
 * A save that throws, or a [flush] cancelled before its save finished, schedules a retry; [save]
 * implementations that keep their own error state call [retryAfterFailure] instead of throwing.
 * Retries back off from [maxDelayMs] up to [MAX_RETRY_DELAY_MS]. [cancel] drops every pending timer,
 * retries included.
 */
class DebouncedSaver(
    private val scope: CoroutineScope,
    private val debounceMs: Long,
    private val maxDelayMs: Long,
    private val save: suspend () -> Unit,
) {
    private val lock = Any()
    private val saving = Mutex()
    private var debounceJob: Job? = null
    private var maxJob: Job? = null
    private var retryJob: Job? = null

    /** Bumped by [cancel]; a save that started before it does not re-arm afterwards. */
    private var generation = 0L

    /** Consecutive failed saves (for the retry back-off). */
    private var failures = 0

    /** Schedules a save. Safe from any thread; never suspends. */
    fun markDirty() {
        synchronized(lock) {
            debounceJob?.cancel()
            val next = timer(debounceMs)
            debounceJob = next
            next.start()
            if (maxJob == null) {
                val max = timer(maxDelayMs)
                maxJob = max
                max.start()
            }
        }
    }

    /** Saves now and waits for it (and for a save already running). */
    suspend fun flush() = runSave(timer = null)

    /** Drops pending timers (and retries) without saving. */
    fun cancel() {
        synchronized(lock) {
            generation++
            debounceJob?.cancel()
            maxJob?.cancel()
            retryJob?.cancel()
            debounceJob = null
            maxJob = null
            retryJob = null
        }
    }

    /**
     * Tells the saver that the save that is running failed and its changes are still unsaved:
     * a retry is scheduled with back-off. Safe from any thread.
     */
    fun retryAfterFailure() {
        synchronized(lock) {
            failures++
            scheduleRetryLocked(retryDelay(failures))
        }
    }

    /** Call with [lock] held. Keeps an earlier pending retry (it fires sooner). */
    private fun scheduleRetryLocked(delayMs: Long) {
        if (retryJob?.isActive == true) return
        val retry = timer(delayMs)
        retryJob = retry
        retry.start()
    }

    private fun retryDelay(failures: Int): Long {
        val shift = (failures - 1).coerceIn(0, 16)
        return (maxDelayMs.coerceAtLeast(1) shl shift).coerceAtMost(MAX_RETRY_DELAY_MS)
    }

    /**
     * A not yet started timer job that saves after [delayMs]. The caller stores it in its slot (with
     * [lock] held) before starting it, so even a zero delay finds itself current.
     */
    private fun timer(delayMs: Long): Job {
        lateinit var self: Job
        self = scope.launch(start = CoroutineStart.LAZY) {
            delay(delayMs)
            runSave(timer = self)
        }
        return self
    }

    private suspend fun runSave(timer: Job?) {
        val startedIn: Long
        val failuresBefore: Int
        synchronized(lock) {
            // A timer replaced by a newer one (or dropped by cancel) leaves the newer timers alone.
            if (timer != null && timer !== debounceJob && timer !== maxJob && timer !== retryJob) return
            for (job in listOf(debounceJob, maxJob, retryJob)) if (job != null && job !== timer) job.cancel()
            debounceJob = null
            maxJob = null
            retryJob = null
            startedIn = generation
            failuresBefore = failures
        }
        var done = false
        try {
            saving.withLock { save() }
            done = true
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            synchronized(lock) {
                if (generation == startedIn) {
                    failures++
                    scheduleRetryLocked(retryDelay(failures))
                }
            }
            done = true
            // A flush reports the failure to its caller; a timer leaves it to the retry.
            if (timer == null) throw e
        } finally {
            synchronized(lock) {
                if (!done) {
                    // Cancelled before the save finished: the timers were already cleared, so re-arm.
                    if (generation == startedIn) scheduleRetryLocked(debounceMs)
                } else if (failures == failuresBefore) {
                    failures = 0
                }
            }
        }
    }

    companion object {
        /** Longest wait between two retries of a failing save. */
        const val MAX_RETRY_DELAY_MS: Long = 60_000
    }
}
