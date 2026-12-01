package io.github.lenticualrstone.civilight.domain.world

import io.github.lenticualrstone.civilight.domain.world.item.TagGroupKind
import io.github.lenticualrstone.civilight.domain.world.item.TagOverview
import io.github.lenticualrstone.civilight.model.OpenEnum
import io.github.lenticualrstone.civilight.model.OrderKeys
import io.github.lenticualrstone.civilight.model.cast.Character
import io.github.lenticualrstone.civilight.model.cast.Tag
import io.github.lenticualrstone.civilight.model.cast.TagScope
import io.github.lenticualrstone.civilight.model.doc.ProjectDoc
import io.github.lenticualrstone.civilight.model.open
import io.github.lenticualrstone.civilight.model.world.EventKind
import io.github.lenticualrstone.civilight.model.world.Faction
import io.github.lenticualrstone.civilight.model.world.FactionKind
import io.github.lenticualrstone.civilight.model.world.Place
import io.github.lenticualrstone.civilight.model.world.Term
import io.github.lenticualrstone.civilight.model.world.TimelineEvent
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** (0.9.3) 태그 모아보기: items per tag across 설정집 · 국가 · 세력 · 인물 · 연표 · 장소. */
class TagOverviewTest {
    private val all = "TAGALL"
    private val own = "TAGTERM"
    private val odd = "TAGNEW"

    private fun base(): ProjectDoc {
        val doc = WorldFixture.stateB()
        val tags = listOf(
            Tag(all, "공통", OrderKeys.after(null), scope = TagScope.ALL.open()),
            Tag(own, "용어만", OrderKeys.after(OrderKeys.after(null)), scope = TagScope.TERM.open()),
            Tag(odd, "미래", OrderKeys.after(OrderKeys.after(OrderKeys.after(null))), scope = OpenEnum.unknown("someday")),
        )
        val o = "zz"
        val both = listOf(all, own, odd)
        return doc.copy(
            project = doc.project.copy(tags = doc.project.tags + tags),
            world = doc.world.copy(
                terms = doc.world.terms + listOf(
                    Term(key = "T-A", order = o + "1", name = "등불", tagKeys = both),
                    Term(key = "T-H", order = o + "2", name = "숨은 용어", hidden = true, tagKeys = listOf(all)),
                    Term(key = "T-D", order = o + "3", name = "지운 용어", deletedAt = 1L, tagKeys = listOf(all)),
                ),
                factions = doc.world.factions + listOf(
                    Faction(key = "F-N", order = o + "1", name = "제국", kind = FactionKind.NATION.open(), tagKeys = both),
                    Faction(key = "F-F", order = o + "2", name = "길드", tagKeys = listOf(all)),
                ),
                events = doc.world.events + TimelineEvent(key = "E-1", order = o + "1", kind = EventKind.WORLD.open(), title = "건국", tagKeys = listOf(all)),
                places = doc.world.places + Place(key = "P-1", order = o + "1", name = "항구", tagKeys = listOf(all, own)),
            ),
            cast = doc.cast.copy(
                characters = doc.cast.characters + Character(key = "C-1", recordNo = 999, name = "세라", order = o + "1", tagKeys = listOf(all)),
            ),
        )
    }

    @Test
    fun `an ALL tag groups every kind in fixed order`() {
        val groups = TagOverview.of(base(), all, hiddenOpen = false)
        assertEquals(TagGroupKind.entries.toList(), groups.map { it.kind })
        assertEquals(listOf("설정집", "국가", "세력", "인물", "연표", "장소"), groups.map { it.header })
        assertEquals(listOf("T-A"), groups[0].items.map { it.key })
        assertEquals(listOf("F-N"), groups[1].items.map { it.key })
        assertEquals(listOf("F-F"), groups[2].items.map { it.key })
        assertEquals("건국", groups[4].items.single().name)
        assertEquals(6, TagOverview.count(base(), all, hiddenOpen = false))
    }

    @Test
    fun `a kind's own tag lists only that kind`() {
        val groups = TagOverview.of(base(), own, hiddenOpen = true)
        assertEquals(listOf(TagGroupKind.TERM), groups.map { it.kind })
        assertEquals(listOf("T-A"), groups.single().items.map { it.key })
    }

    @Test
    fun `hidden items only while open, trashed items never`() {
        val open = TagOverview.of(base(), all, hiddenOpen = true).first { it.kind == TagGroupKind.TERM }
        assertEquals(listOf("T-A", "T-H"), open.items.map { it.key })
        assertEquals("설정집 · 2", open.header)
        assertTrue(TagOverview.of(base(), all, hiddenOpen = true).flatMap { it.items }.none { it.key == "T-D" })
    }

    @Test
    fun `a trashed tag or an unknown scope lists nothing and is not offered`() {
        assertTrue(TagOverview.of(base(), odd, hiddenOpen = true).isEmpty())
        val doc = base().let { d -> d.copy(project = d.project.copy(tags = d.project.tags.map { if (it.key == all) it.copy(deletedAt = 1L) else it })) }
        assertTrue(TagOverview.of(doc, all, hiddenOpen = true).isEmpty())
        assertEquals(0, TagOverview.count(doc, "missing", hiddenOpen = true))
        val offered = TagOverview.tags(doc).map { it.key }
        assertTrue(own in offered)
        assertTrue(all !in offered && odd !in offered)
    }
}
