package io.github.lenticualrstone.civilight.feature.world.common

import io.github.lenticualrstone.civilight.domain.world.term.DescribedKind
import io.github.lenticualrstone.civilight.domain.world.term.OutsideSpot
import io.github.lenticualrstone.civilight.feature.world.WorldTestFixture
import io.github.lenticualrstone.civilight.feature.world.WorldTestFixture.K
import io.github.lenticualrstone.civilight.model.cast.EntityKind
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Rule 19 §6: an event on a hidden scene keeps its description and field text (`비밀 내막` too) out while locked. */
class WorldTargetsLockTest {
    private val doc = WorldTestFixture.stateA()

    @Test
    fun `an event's text is locked with its hidden scene`() {
        val event = doc.index.event(K.EVENT_JOINS_SOCIETY)!!
        assertNotNull(event.sceneKey)
        val description = OutsideSpot.Description(DescribedKind.EVENT, event.key, "p1")
        val field = OutsideSpot.FieldText(EntityKind.EVENT, event.key, "event-secret", "p1")

        // Scene shown: nothing to lock.
        assertFalse(WorldTargets.isLocked(doc, description, hiddenOpen = false))
        assertFalse(WorldTargets.isLocked(doc, field, hiddenOpen = false))

        val hidden = doc.copy(story = doc.story.copy(units = doc.story.units.map { if (it.key == event.sceneKey) it.copy(hidden = true) else it }))
        assertTrue(WorldTargets.isLocked(hidden, description, hiddenOpen = false))
        assertTrue(WorldTargets.isLocked(hidden, field, hiddenOpen = false))
        // Unlocked hidden items show it again.
        assertFalse(WorldTargets.isLocked(hidden, description, hiddenOpen = true))
        assertFalse(WorldTargets.isLocked(hidden, field, hiddenOpen = true))
    }

    @Test
    fun `an event without a scene or a missing event is never locked`() {
        val free = doc.world.events.first { it.sceneKey == null }
        val allHidden = doc.copy(story = doc.story.copy(units = doc.story.units.map { it.copy(hidden = true) }))
        assertFalse(WorldTargets.isLocked(allHidden, OutsideSpot.Description(DescribedKind.EVENT, free.key, "p1"), hiddenOpen = false))
        assertFalse(WorldTargets.isLocked(allHidden, OutsideSpot.FieldText(EntityKind.EVENT, "missing", "d", "p1"), hiddenOpen = false))
    }
}
