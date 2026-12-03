package io.github.lenticualrstone.civilight.unity

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.int
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

class UnityHeroPointerTest {
    private val sent = mutableListOf<String>()
    private lateinit var s: HeroPointerStreamer

    @Before
    fun setUp() {
        sent.clear()
        s = HeroPointerStreamer { sent += it }
        s.setBox(1000f, 1600f, 2f)
    }

    private fun kinds() = sent.map { Json.parseToJsonElement(it).jsonObject["pointerKind"]!!.jsonPrimitive.content }
    private fun ids() = sent.map { Json.parseToJsonElement(it).jsonObject["pointerId"]!!.jsonPrimitive.int }

    @Test
    fun oneFingerStreamsDownMovesUp() {
        s.down(1, 10f, 10f, 100)
        s.move(1, 12f, 10f, 116)
        s.move(1, 12f, 10f, 132) // same spot: not sent
        s.move(1, 20f, 30f, 148)
        s.up(1, 20f, 30f, 164)
        assertEquals(listOf("down", "move", "move", "up"), kinds())
        assertEquals(0, s.activeCount)
    }

    @Test
    fun twoFingersKeepTheirOwnIds() {
        s.down(5, 10f, 10f, 100)
        s.down(9, 200f, 200f, 105)
        s.move(9, 210f, 200f, 120)
        s.up(5, 10f, 10f, 130)
        s.up(9, 210f, 200f, 135)
        assertEquals(listOf(5, 9, 9, 5, 9), ids())
    }

    @Test
    fun strayMoveAndUpAreDropped() {
        s.move(3, 1f, 1f, 10)
        s.up(3, 1f, 1f, 20)
        assertTrue(sent.isEmpty())
    }

    @Test
    fun cancelAllReleasesEveryFingerAtItsLastPosition() {
        s.down(1, 10f, 10f, 100)
        s.down(2, 50f, 60f, 101)
        s.move(2, 55f, 65f, 110)
        s.cancelAll(200)
        assertEquals(listOf("down", "down", "move", "cancel", "cancel"), kinds())
        val last = Json.parseToJsonElement(sent.last()).jsonObject
        assertEquals(55f, last["x"]!!.jsonPrimitive.content.toFloat(), 0.001f)
        s.cancelAll(300)
        assertEquals(5, sent.size)
    }

    @Test
    fun boxSizeAndDensityTravelWithEachEvent() {
        s.setBox(1848f, 2448f, 2.625f)
        s.down(1, 1f, 2f, 7)
        val o = Json.parseToJsonElement(sent.single()).jsonObject
        assertEquals(1848f, o["boxW"]!!.jsonPrimitive.content.toFloat(), 0.001f)
        assertEquals(2.625f, o["density"]!!.jsonPrimitive.content.toFloat(), 0.001f)
    }
}
