package io.github.lenticualrstone.civilight.store.io

import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Test

@OptIn(ExperimentalCoroutinesApi::class)
class DebouncedSaverTest {
    private class Recorder {
        var saves = 0
        var gate: CompletableDeferred<Unit>? = null
        var failNext = 0

        suspend fun save() {
            gate?.await()
            if (failNext > 0) {
                failNext--
                throw java.io.IOException("disk full")
            }
            saves++
        }
    }

    private fun TestScope.saver(rec: Recorder) = DebouncedSaver(backgroundScope, 600, 3_000) { rec.save() }

    @Test
    fun aCancelledFlushDoesNotDropThePendingSave() = runTest {
        val rec = Recorder()
        val saver = saver(rec)
        // A save is running (held by the gate).
        rec.gate = CompletableDeferred()
        val first = launch { saver.flush() }
        runCurrent()
        // New edit: its timer is pending.
        saver.markDirty()
        // A flush takes the timer over, then is cancelled while it waits for the running save.
        val second = launch { saver.flush() }
        runCurrent()
        second.cancel()
        runCurrent()
        rec.gate!!.complete(Unit)
        runCurrent()
        first.join()
        assertEquals(1, rec.saves)
        // The dropped flush re-armed a timer, so the edit is still saved.
        advanceTimeBy(700)
        runCurrent()
        assertEquals(2, rec.saves)
    }

    @Test
    fun aReplacedTimerLeavesTheNewTimerRunning() = runTest {
        val rec = Recorder()
        val saver = saver(rec)
        saver.markDirty()
        advanceTimeBy(500)
        saver.markDirty()
        advanceTimeBy(500)
        runCurrent()
        assertEquals(0, rec.saves)
        advanceTimeBy(101)
        runCurrent()
        assertEquals(1, rec.saves)
        // Nothing else fires later (max timer was taken by the save).
        advanceTimeBy(10_000)
        runCurrent()
        assertEquals(1, rec.saves)
    }

    @Test
    fun aFailedTimerSaveIsRetriedWithBackOff() = runTest {
        val rec = Recorder()
        val saver = saver(rec)
        rec.failNext = 2
        saver.markDirty()
        advanceTimeBy(601)
        runCurrent()
        assertEquals(0, rec.saves)
        // First retry after 3 s fails too; the next waits 6 s.
        advanceTimeBy(3_000)
        runCurrent()
        assertEquals(0, rec.saves)
        advanceTimeBy(5_900)
        runCurrent()
        assertEquals(0, rec.saves)
        advanceTimeBy(200)
        runCurrent()
        assertEquals(1, rec.saves)
    }

    @Test
    fun retryAfterFailureSchedulesASaveAndCancelDropsIt() = runTest {
        val rec = Recorder()
        val saver = saver(rec)
        saver.retryAfterFailure()
        advanceTimeBy(3_001)
        runCurrent()
        assertEquals(1, rec.saves)

        saver.retryAfterFailure()
        saver.cancel()
        advanceTimeBy(120_000)
        runCurrent()
        assertEquals(1, rec.saves)
    }
}
