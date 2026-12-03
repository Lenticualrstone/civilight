package io.github.lenticualrstone.civilight.unity

import io.github.lenticualrstone.civilight.model.project.BiomeTune
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** `docs/spec/biome-tune.md`: the manifest, "only what changed" writes, the wire shapes and the snapshot name. */
class BiomeTuneTest {
    private val sent = mutableListOf<String>()
    private val c = UnityStateController { sent += it }

    private fun types() = sent.map { Regex("\"type\":\"(\\w+)\"").find(it)!!.groupValues[1] }

    private fun slot(id: String, tune: BiomeTune? = null, x: Float = 0.1f) =
        GridSlotDto(slotId = id, biomeId = "coast", x = x, y = 0.2f, w = 0.5f, h = 0.4f, tune = tune)

    private val manifest = BiomeTuneManifest.parse(File("../../app/src/main/assets/biome-tune.json").readText())
    private val coast = manifest.getValue("coast")
    private val swell = coast.params.single { it.key == "swell" }
    private val pier = coast.params.single { it.key == "pier" }

    @Test
    fun theShippedManifestListsThe13PortedBiomes() {
        assertEquals(13, manifest.size)
        assertTrue(coast.water)
        assertFalse(manifest.getValue("mountains").water)
        assertEquals(13, manifest.getValue("cave").params.size)
        assertTrue(pier.isBool)
        assertNull(manifest["lava"])
        // Every biome id is a catalog biome, every option has a usable range.
        manifest.forEach { (id, spec) ->
            assertTrue(id, BiomeCatalog.find(id) != null)
            spec.params.forEach { p -> assertTrue("$id.${p.key}", BiomeTunes.stepCount(p) >= 2 && p.defaultValue in p.min..p.max) }
        }
        assertTrue(BiomeTuneManifest.parse("not json").isEmpty())
    }

    @Test
    fun onlyChangedValuesAreKeptAndTheyAreCleanNumbers() {
        assertEquals(141, BiomeTunes.stepCount(swell))
        val at = BiomeTunes.indexOf(swell, swell.defaultValue)
        assertEquals(35, at)
        val changed = BiomeTunes.withIndex(BiomeTune(), swell, 3)
        assertEquals(mapOf("swell" to 0.0003), changed.params)
        assertEquals(3, BiomeTunes.indexOf(swell, BiomeTunes.value(changed, swell)))
        // Back at the scene default: the key goes, and the tune is empty again.
        assertTrue(BiomeTunes.withIndex(changed, swell, at).isEmpty)
        assertEquals(mapOf("pier" to 0.0), BiomeTunes.withBool(BiomeTune(), pier, false).params)
        assertTrue(BiomeTunes.withBool(BiomeTune(params = mapOf("pier" to 0.0)), pier, true).isEmpty)
        assertNull(BiomeTune().orNull())
    }

    @Test
    fun fitKeepsOnlyWhatTheBiomeOffers() {
        val tune = BiomeTune(params = mapOf("swell" to 0.01, "mist" to 2.0), water = "#102030", sky = "#000000")
        assertEquals(BiomeTune(params = mapOf("swell" to 0.01), water = "#102030", sky = "#000000"), BiomeTunes.fit(tune, coast))
        val mountains = BiomeTunes.fit(tune, manifest.getValue("mountains"))
        assertNull(mountains.water)
        assertEquals(mapOf("mist" to 2.0), mountains.params)
        assertTrue(BiomeTunes.fit(tune, null).isEmpty)
    }

    @Test
    fun wireShapesFollowTheContract() {
        val tune = BiomeTune(params = mapOf("swell" to 0.01, "pier" to 0.0), sky = "#112233")
        assertEquals(
            """{"type":"setTune","size":256,"paused":false,"target":"hero","tune":{"params":{"swell":0.01,"pier":0.0},"sky":"#112233"}}""",
            UnityBridgeProtocol.setTune(UnityTargets.HERO, tune),
        )
        // Clearing is explicit: an empty tune object, never a missing field.
        assertEquals(
            """{"type":"setTune","size":256,"paused":false,"target":"shelf_P1","tune":{"params":{}}}""",
            UnityBridgeProtocol.setTune(UnityTargets.shelf("P1"), null),
        )
        assertTrue(UnityBridgeProtocol.setHero("coast", tune).contains("\"tune\":{\"params\":{\"swell\":0.01,\"pier\":0.0},\"sky\":\"#112233\"}"))
        // Untuned: exactly the old payloads.
        assertFalse(UnityBridgeProtocol.setHero("coast").contains("tune"))
        assertFalse(UnityBridgeProtocol.setHero("coast", BiomeTune()).contains("tune"))
        assertFalse(UnityBridgeProtocol.setGridSlots(listOf(slot("a"))).contains("tune"))
        assertTrue(UnityBridgeProtocol.setGridSlots(listOf(slot("a", tune))).contains("\"sky\":\"#112233\""))
        assertTrue(UnityBridgeProtocol.requestSnapshot("coast", "/x/coast-1.png", 256, tune).contains("\"tune\":{"))
    }

    @Test
    fun aTunedSkyIsTheBackdropTopColour() {
        val coastSpec = BiomeCatalog.find("coast")
        val caveSpec = BiomeCatalog.find("cave")
        val plain = UnityBridgeProtocol.backgroundBetween(coastSpec, caveSpec, 0.5f, 0xFF000000)
        val tuned = UnityBridgeProtocol.backgroundBetween(coastSpec, caveSpec, 0.5f, 0xFF000000, fromSky = "#aa0000", toSky = null)
        assertEquals(plain.copy(topHex = "#AA0000"), tuned)
        // One side without a biome borrows the other side's colours, tuned sky included.
        val alone = UnityBridgeProtocol.backgroundBetween(null, caveSpec, 0f, 0xFF000000, fromSky = null, toSky = "#00BB00")
        assertEquals("#00BB00", alone.topHex)
        assertEquals("#00BB00", alone.toTopHex)
    }

    @Test
    fun aTunedImageHasItsOwnSnapshotFile() {
        assertEquals("coast.png", BiomeTunes.snapshotName("coast", null))
        assertEquals("coast.png", BiomeTunes.snapshotName("coast", BiomeTune()))
        val a = BiomeTune(params = mapOf("swell" to 0.01, "pier" to 0.0), sky = "#aabbcc")
        val sameOtherOrder = BiomeTune(params = mapOf("pier" to 0.0, "swell" to 0.010), sky = "#AABBCC")
        val name = BiomeTunes.snapshotName("coast", a)
        assertTrue(name, Regex("coast-[0-9a-f]{8}\\.png").matches(name))
        assertEquals(name, BiomeTunes.snapshotName("coast", sameOtherOrder))
        assertNotEquals(name, BiomeTunes.snapshotName("coast", a.copy(sky = "#AABBCD")))
    }

    @Test
    fun aTuneOnlyChangeIsAppliedLiveNotByReloading() {
        c.onReady()
        c.showHero("coast")
        sent.clear()
        val tune = BiomeTune(sky = "#112233")
        c.showHero("coast", tune)
        c.showHero("coast", tune)
        assertEquals(listOf("setTune"), types())
        assertTrue(sent.single().contains("\"target\":\"hero\""))

        c.upsertGridSlot(slot("a"))
        sent.clear()
        c.upsertGridSlot(slot("a", tune))
        assertEquals(listOf("setGridSlots", "setTune"), types())
        sent.clear()
        // Back to no tune: the slot JSON leaves the field out, so the reset is sent explicitly.
        c.upsertGridSlot(slot("a"))
        assertEquals(listOf("setGridSlots", "setTune"), types())
        assertTrue(sent.last().endsWith("\"target\":\"a\",\"tune\":{\"params\":{}}}"))
    }

    @Test
    fun aLiveTuneWinsOverTheStoredOneUntilItEnds() {
        val stored = BiomeTune(sky = "#000001")
        val live = BiomeTune(sky = "#000002")
        c.onReady()
        c.upsertGridSlot(slot("a", stored))
        sent.clear()

        c.previewTune("a", live)
        c.previewTune("a", live)
        assertEquals(listOf("setTune"), types())
        // A layout pass re-reports the slot with its stored tune: the live one is what goes out.
        c.upsertGridSlot(slot("a", stored, x = 0.3f))
        assertTrue(sent.last().contains("#000002"))
        assertFalse(sent.last().contains("#000001"))
        // A target that is not on screen gets nothing.
        sent.clear()
        c.previewTune("nowhere", live)
        assertTrue(sent.isEmpty())

        c.endPreview("a")
        assertEquals(listOf("setTune"), types())
        assertTrue(sent.single().contains("#000001"))
        sent.clear()
        c.endPreview("a")
        assertTrue(sent.isEmpty())
    }

    @Test
    fun tunesAreReplayedOnReady() {
        c.showHero("coast", BiomeTune(light = "#FFEEDD"))
        c.onReady()
        assertTrue(sent.last().contains("\"type\":\"setHero\""))
        assertTrue(sent.last().contains("\"light\":\"#FFEEDD\""))
    }

    @Test
    fun theThrottleSendsTheFirstValueAtOnceAndNeverLosesTheLast() {
        var now = 0L
        val scheduled = mutableListOf<Pair<Long, Runnable>>()
        val out = mutableListOf<Pair<String, BiomeTune>>()
        val throttle = TuneThrottle(33L, { now }, { delay, run -> scheduled += delay to run }, { target, tune -> out += target to tune })
        fun sky(n: Int) = BiomeTune(sky = "#00000$n")

        throttle.offer("a", sky(1))
        assertEquals(listOf("a" to sky(1)), out)
        now = 5
        throttle.offer("a", sky(2))
        now = 10
        throttle.offer("a", sky(3))
        assertEquals(1, out.size)
        assertEquals(1, scheduled.size)
        assertEquals(28L, scheduled.single().first)
        now = 33
        scheduled.single().second.run()
        assertEquals(listOf("a" to sky(1), "a" to sky(3)), out)

        // A dropped value is not delivered later.
        now = 40
        throttle.offer("a", sky(4))
        throttle.drop("a")
        scheduled.last().second.run()
        assertEquals(2, out.size)
    }
}
