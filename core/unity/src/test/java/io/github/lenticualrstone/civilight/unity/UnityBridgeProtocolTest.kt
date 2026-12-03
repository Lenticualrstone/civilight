package io.github.lenticualrstone.civilight.unity

import io.github.lenticualrstone.civilight.model.project.Biome3dConfig
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class UnityBridgeProtocolTest {

    @Test
    fun catalogHasAll32UniqueBiomes() {
        assertEquals(32, BiomeCatalog.all.size)
        assertEquals(32, BiomeCatalog.byId.size)
        assertNotNull(BiomeCatalog.find("coast"))
        assertNotNull(BiomeCatalog.find("cave"))
        assertNotNull(BiomeCatalog.find("basalt"))
        assertNotNull(BiomeCatalog.find("station"))
        assertNull(BiomeCatalog.find("nonexistent"))
    }

    @Test
    fun heroAndGridCommandsSerializeMatchingUnityDto() {
        val hero = UnityBridgeProtocol.setHero("coast")
        assertTrue(hero.contains("\"type\":\"setHero\""))
        assertTrue(hero.contains("\"biomeId\":\"coast\""))

        val slot = UnityBridgeProtocol.toUnityViewportRect(
            leftPx = 100f,
            topPx = 200f,
            widthPx = 300f,
            heightPx = 400f,
            rootWidthPx = 1000f,
            rootHeightPx = 2000f,
            slotId = "card-1",
            biomeId = "basalt",
        )
        assertNotNull(slot)
        assertEquals(0.1f, slot!!.x, 0.001f)
        // Android top=200, h=400 -> bottom=600 -> Unity bottom-left y = 1 - 600/2000 = 0.7
        assertEquals(0.7f, slot.y, 0.001f)
        assertEquals(0.3f, slot.w, 0.001f)
        assertEquals(0.2f, slot.h, 0.001f)

        val gridJson = UnityBridgeProtocol.setGridSlots(listOf(slot))
        assertTrue(gridJson.contains("\"type\":\"setGridSlots\""))
        assertTrue(gridJson.contains("\"slotId\":\"card-1\""))
    }

    @Test
    fun viewportRectIsNotClippedAndDropsOffscreenCards() {
        // A card peeking 100 px past the left edge keeps its full width; Unity crops it.
        val edge = UnityBridgeProtocol.toUnityViewportRect(-100f, 0f, 400f, 400f, 1000f, 1000f, "s", "coast")
        assertNotNull(edge)
        assertEquals(-0.1f, edge!!.x, 0.001f)
        assertEquals(0.4f, edge.w, 0.001f)
        assertNull(UnityBridgeProtocol.toUnityViewportRect(-500f, 0f, 400f, 400f, 1000f, 1000f, "s", "coast"))
        assertNull(UnityBridgeProtocol.toUnityViewportRect(1000f, 0f, 400f, 400f, 1000f, 1000f, "s", "coast"))
    }

    @Test
    fun setBackgroundCarriesBothSkiesAndBlend() {
        val bg = UnityBridgeProtocol.backgroundBetween(BiomeCatalog.find("coast"), BiomeCatalog.find("lava"), 0.25f, 0xFF000000)
        assertEquals("#06182C", bg.topHex)
        assertEquals("#2C4762", bg.horizonHex)
        assertEquals("#08131F", bg.groundHex)
        assertEquals("#1A1530", bg.toTopHex)
        val json = UnityBridgeProtocol.setBackground(bg)
        assertTrue(json.contains("\"type\":\"setBackground\""))
        assertTrue(json.contains("\"toHorizonHex\":\"#5A3432\""))
        assertTrue(json.contains("\"t\":0.25"))
        // Commands that do not use the backdrop fields leave them out.
        assertTrue(!UnityBridgeProtocol.setHero("coast").contains("topHex"))
        // A card without a biome falls back to the given colour for all three.
        val none = UnityBridgeProtocol.backgroundBetween(null, null, 0f, 0xFF112233)
        assertEquals("#112233", none.topHex)
        assertEquals("#112233", none.toGroundHex)
    }

    @Test
    fun catalogSkyColoursMatchPrototype() {
        val cave = BiomeCatalog.find("cave")!!
        assertEquals(0xFF08101CL, cave.skyTopHex)
        assertEquals(0xFF1E2636L, cave.skyHorizonHex)
        assertEquals(0xFF06080CL, cave.groundHex)
    }

    @Test
    fun unityCallbackEventsParseCorrectly() {
        val ready = UnityBridgeCallback.parseEvent("OnReady", """{"version":"0.10.0"}""")
        assertEquals(UnityEvent.Ready("0.10.0"), ready)

        val snap = UnityBridgeCallback.parseEvent("OnSnapshotSaved", """{"biomeId":"coast","path":"/tmp/coast.png"}""")
        assertEquals(UnityEvent.SnapshotSaved("coast", "/tmp/coast.png"), snap)

        val err = UnityBridgeCallback.parseEvent("OnError", """{"message":"gpu lost"}""")
        assertEquals(UnityEvent.Error("gpu lost"), err)

        val hit = UnityBridgeCallback.parseEvent("OnPointerResult", """{"pointerId":4,"consumed":true}""")
        assertEquals(UnityEvent.PointerResult(4, true), hit)
    }

    @Test
    fun pointerCommandCarriesIdPixelsBoxAndTime() {
        val json = UnityBridgeProtocol.pointer(PointerPhase.MOVE, 7, 12.5f, 30f, 1248f, 1972f, 3f, 123456L)
        assertTrue(json.contains("\"type\":\"pointer\""))
        assertTrue(json.contains("\"pointerKind\":\"move\""))
        assertTrue(json.contains("\"pointerId\":7"))
        assertTrue(json.contains("\"x\":12.5"))
        assertTrue(json.contains("\"boxW\":1248.0"))
        assertTrue(json.contains("\"boxH\":1972.0"))
        assertTrue(json.contains("\"density\":3.0"))
        assertTrue(json.contains("\"tMs\":123456"))
        assertEquals(listOf("down", "move", "up", "cancel"), PointerPhase.entries.map { it.wire })
    }

    @Test
    fun deviceTiltCommandAndSensorMapping() {
        val json = UnityBridgeProtocol.deviceTilt(4.5f, -2f)
        assertTrue(json.contains("\"type\":\"deviceTilt\""))
        assertTrue(json.contains("\"x\":4.5"))
        // Upright phone: Android pitch = -90 deg -> beta +90; roll maps straight to gamma.
        val (gamma, beta) = UnityDeviceTilt.toGammaBeta(-(Math.PI / 2).toFloat(), (Math.PI / 6).toFloat())
        assertEquals(30f, gamma, 0.01f)
        assertEquals(90f, beta, 0.01f)
    }

    @Test
    fun biome3dConfigRoundTripsCleanly() {
        val json = Json { ignoreUnknownKeys = true }
        val cfg = Biome3dConfig(biomeKey = "cforest", seed = 7, timeOfDay = "dusk")
        val encoded = json.encodeToString(cfg)
        val decoded = json.decodeFromString<Biome3dConfig>(encoded)
        assertEquals(cfg, decoded)
    }
}
