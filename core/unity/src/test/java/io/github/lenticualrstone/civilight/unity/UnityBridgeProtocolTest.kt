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
    fun unityCallbackEventsParseCorrectly() {
        val ready = UnityBridgeCallback.parseEvent("OnReady", """{"version":"0.10.0"}""")
        assertEquals(UnityEvent.Ready("0.10.0"), ready)

        val snap = UnityBridgeCallback.parseEvent("OnSnapshotSaved", """{"biomeId":"coast","path":"/tmp/coast.png"}""")
        assertEquals(UnityEvent.SnapshotSaved("coast", "/tmp/coast.png"), snap)

        val err = UnityBridgeCallback.parseEvent("OnError", """{"message":"gpu lost"}""")
        assertEquals(UnityEvent.Error("gpu lost"), err)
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
