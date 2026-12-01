package io.github.lenticualrstone.civilight.scene3d.render

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class RenderBudgetTest {
    private val hdr4 = RenderTier(true, true, 4)

    @Test
    fun fold8InnerHeroUsesAtMostDensity2() {
        // Fold 8 inner 1848×2448 px; density 2.625 (420 dpi) → dp × 2
        val (w, h) = RenderBudget.internalSize(1848, 2448, 2.625f)
        assertEquals(1408, w); assertEquals(1865, h)
        assertEquals(1848 to 2448, RenderBudget.internalSize(1848, 2448, 2f))
        assertEquals(100 to 50, RenderBudget.internalSize(100, 50, 1f))
    }

    @Test
    fun heroMsaaStepsDownWithHeatAndMemory() {
        assertEquals(4, RenderBudget.msaa(SurfaceKind.HERO, hdr4, Thermal.NORMAL, false))
        assertEquals(2, RenderBudget.msaa(SurfaceKind.HERO, hdr4, Thermal.NORMAL, true))
        assertEquals(2, RenderBudget.msaa(SurfaceKind.HERO, hdr4, Thermal.MODERATE, false))
        assertEquals(0, RenderBudget.msaa(SurfaceKind.HERO, hdr4, Thermal.SEVERE, false))
        assertEquals(4, RenderBudget.msaa(SurfaceKind.CARD, hdr4, Thermal.NORMAL, true))
        assertEquals(0, RenderBudget.msaa(SurfaceKind.BACKDROP, hdr4, Thermal.NORMAL, false))
        assertEquals(2, RenderBudget.msaa(SurfaceKind.HERO, RenderTier(true, true, 2), Thermal.NORMAL, false))
        assertEquals(0, RenderBudget.msaa(SurfaceKind.HERO, RenderTier(true, false, 0), Thermal.NORMAL, false))
    }

    @Test
    fun fpsAndShadowSizes() {
        assertEquals(60, RenderBudget.liveFps(Thermal.NORMAL))
        assertEquals(30, RenderBudget.liveFps(Thermal.MODERATE))
        assertEquals(0, RenderBudget.liveFps(Thermal.SEVERE))
        assertEquals(Thermal.MODERATE, Thermal.of(2)); assertEquals(Thermal.SEVERE, Thermal.of(4)); assertEquals(Thermal.NORMAL, Thermal.of(1))
        assertEquals(2048, RenderBudget.shadowSize(SurfaceKind.HERO))
        assertEquals(1024, RenderBudget.shadowSize(SurfaceKind.CARD))
    }

    @Test
    fun tierChoice() {
        assertFalse(RenderTier.choose(GlFeatures.NONE).ok)
        val ldr = RenderTier.choose(GlFeatures(es3 = true, maxSamples = 4))
        assertTrue(ldr.ok); assertFalse(ldr.hdr); assertEquals(4, ldr.maxMsaa)
        val hdr = RenderTier.choose(GlFeatures(es3 = true, extensions = setOf("GL_EXT_color_buffer_half_float"), maxSamples = 8, rgba16fSamples = intArrayOf(8, 4, 2)))
        assertTrue(hdr.hdr); assertEquals(4, hdr.maxMsaa)
        val noMsaa16 = RenderTier.choose(GlFeatures(es3 = true, extensions = setOf("GL_EXT_color_buffer_float"), maxSamples = 4))
        assertTrue(noMsaa16.hdr); assertEquals(0, noMsaa16.maxMsaa)
    }

    @Test
    fun bloomChainAndScratch() {
        val lv = RenderBudget.bloomLevels(1408, 1865)
        assertEquals(704 to 932, lv[0])
        assertTrue(lv.size <= 6)
        assertEquals(6, lv.size)
        val small = RenderBudget.bloomLevels(40, 30)
        assertEquals(listOf(20 to 15, 10 to 7), small)
        assertEquals(128, RenderBudget.scratchSize(0, 100))
        assertEquals(128, RenderBudget.scratchSize(128, 90))
        assertEquals(192, RenderBudget.scratchSize(128, 130))
    }

    @Test
    fun renderOnlyOnChange() {
        val idle = FrameNeeds(false, false, false, false, false, false)
        assertFalse(idle.shouldRender(scrolling = false, liveAllowed = true))
        assertTrue(idle.copy(firstFrame = true).shouldRender(scrolling = true, liveAllowed = false))
        assertTrue(idle.copy(sceneChanged = true).shouldRender(false, true))
        assertFalse(idle.copy(sceneChanged = true).shouldRender(scrolling = true, liveAllowed = true))
        assertTrue(idle.copy(live = true).shouldRender(scrolling = true, liveAllowed = true))
        assertFalse(idle.copy(live = true).shouldRender(scrolling = false, liveAllowed = false))
        assertTrue(idle.copy(cameraMoving = true).shouldRender(false, false))
    }
}
