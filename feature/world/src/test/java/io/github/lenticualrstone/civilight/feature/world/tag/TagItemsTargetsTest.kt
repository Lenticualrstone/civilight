package io.github.lenticualrstone.civilight.feature.world.tag

import io.github.lenticualrstone.civilight.domain.world.item.TagGroupKind
import io.github.lenticualrstone.civilight.domain.world.item.TagOverviewItem
import io.github.lenticualrstone.civilight.navigation.CharacterProfile
import io.github.lenticualrstone.civilight.navigation.EventDetail
import io.github.lenticualrstone.civilight.navigation.FactionCard
import io.github.lenticualrstone.civilight.navigation.PlaceCard
import io.github.lenticualrstone.civilight.navigation.TermCard
import org.junit.Assert.assertEquals
import org.junit.Test

/** (0.9.3) 태그 모아보기 rows open each item's own card. */
class TagItemsTargetsTest {
    private fun at(kind: TagGroupKind) = TagItemsTargets.of("P", TagOverviewItem(kind, "K", "이름"))

    @Test
    fun `every kind opens its own card`() {
        assertEquals(TermCard("P", "K"), at(TagGroupKind.TERM))
        assertEquals(FactionCard("P", "K"), at(TagGroupKind.NATION))
        assertEquals(FactionCard("P", "K"), at(TagGroupKind.FACTION))
        assertEquals(CharacterProfile("P", "K"), at(TagGroupKind.CHARACTER))
        assertEquals(EventDetail("P", "K"), at(TagGroupKind.EVENT))
        assertEquals(PlaceCard("P", "K"), at(TagGroupKind.PLACE))
    }
}
