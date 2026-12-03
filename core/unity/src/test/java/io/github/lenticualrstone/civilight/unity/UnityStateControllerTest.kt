package io.github.lenticualrstone.civilight.unity

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class UnityStateControllerTest {
    private val sent = mutableListOf<String>()
    private val c = UnityStateController { sent += it }

    private fun types() = sent.map { Regex("\"type\":\"(\\w+)\"").find(it)!!.groupValues[1] }

    private fun slot(id: String, x: Float, alpha: Float = 1f) =
        GridSlotDto(slotId = id, biomeId = "coast", x = x, y = 0.2f, w = 0.5f, h = 0.4f, alpha = alpha)

    private val bg = UnityBridgeProtocol.backgroundBetween(BiomeCatalog.find("coast"), BiomeCatalog.find("cave"), 0f, 0xFF000000)

    @Test
    fun nothingIsSentBeforeReadyAndTheLatestStateIsReplayedOnReady() {
        c.showHero("cave")
        c.setBackground(bg)
        c.upsertGridSlot(slot("a", 0.1f))
        c.upsertGridSlot(slot("a", 0.2f))
        assertTrue(sent.isEmpty())

        c.onReady()
        assertEquals(listOf("clear", "setPaused", "setBackground", "setGridSlots"), types())
        // The grid replaced the hero, and only the latest rect of slot a is there.
        assertTrue(sent.last().contains("\"x\":0.2"))
        assertTrue(!sent.last().contains("\"x\":0.1"))
    }

    @Test
    fun heroIsReplayedWhenItIsTheLatestState() {
        c.upsertGridSlot(slot("a", 0.1f))
        c.showHero("cave")
        c.onReady()
        assertEquals(listOf("clear", "setPaused", "setHero"), types())
        assertTrue(sent.last().contains("\"biomeId\":\"cave\""))
    }

    @Test
    fun gridRectsWithinToleranceAreNotResent() {
        c.onReady()
        sent.clear()
        c.upsertGridSlot(slot("a", 0.1f), tolerance = 0.001f)
        c.upsertGridSlot(slot("a", 0.1004f), tolerance = 0.001f)
        assertEquals(1, sent.size)
        c.upsertGridSlot(slot("a", 0.103f), tolerance = 0.001f)
        assertEquals(2, sent.size)
        // An alpha change alone is sent.
        c.upsertGridSlot(slot("a", 0.103f, alpha = 0.5f), tolerance = 0.001f)
        assertEquals(3, sent.size)
    }

    @Test
    fun identicalBackgroundsAreNotResent() {
        c.onReady()
        sent.clear()
        c.setBackground(bg)
        c.setBackground(bg.copy())
        assertEquals(1, sent.size)
        c.setBackground(bg.copy(t = 0.5f))
        assertEquals(2, sent.size)
        c.clearBackground()
        assertEquals("clearBackground", types().last())
    }

    @Test
    fun clearingTheHeroKeepsTheGrid() {
        c.onReady()
        c.showHero("cave")
        c.clearHero("cave")
        assertEquals("clearHero", types().last())
        c.upsertGridSlot(slot("a", 0.1f))
        c.clearHero("cave") // no hero any more: nothing sent, grid untouched
        assertEquals("setGridSlots", types().last())
        assertEquals(UnityRenderMode.GRID, c.mode)
    }

    @Test
    fun clearHeroForAnotherBiomeDoesNothing() {
        c.onReady()
        c.showHero("lava")
        sent.clear()
        c.clearHero("cave")
        assertTrue(sent.isEmpty())
        assertEquals(UnityRenderMode.HERO, c.mode)
    }

    @Test
    fun pointerInputIsNeverQueued() {
        c.sendTransient(UnityBridgeProtocol.pointer(PointerPhase.DOWN, 3, 10f, 20f, 800f, 1200f, 2.5f, 1000L))
        c.onReady()
        assertTrue(types().none { it == "pointer" })
    }

    @Test
    fun snapshotRequestsWaitForReady() {
        c.requestSnapshot("coast", "/tmp/coast.png", 256)
        assertTrue(sent.isEmpty())
        c.onReady()
        assertEquals("requestSnapshot", types().last())
    }

    @Test
    fun playerRestartReplaysAgain() {
        c.onReady()
        c.showHero("cave")
        c.onPlayerGone()
        sent.clear()
        c.showHero("lava")
        assertTrue(sent.isEmpty())
        c.onReady()
        assertTrue(sent.last().contains("\"biomeId\":\"lava\""))
    }
}
