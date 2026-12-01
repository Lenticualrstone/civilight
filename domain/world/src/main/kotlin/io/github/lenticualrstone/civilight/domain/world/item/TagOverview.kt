package io.github.lenticualrstone.civilight.domain.world.item

import io.github.lenticualrstone.civilight.domain.world.time.EventMasks
import io.github.lenticualrstone.civilight.model.Key
import io.github.lenticualrstone.civilight.model.cast.Tag
import io.github.lenticualrstone.civilight.model.cast.TagScope
import io.github.lenticualrstone.civilight.model.cast.TagScopes
import io.github.lenticualrstone.civilight.model.cast.fits
import io.github.lenticualrstone.civilight.model.doc.ProjectDoc
import io.github.lenticualrstone.civilight.model.world.FactionKind

/** (0.9.3) The kinds a tag overview groups, in drawing order: 설정집 · 국가 · 세력 · 인물 · 연표 · 장소. */
enum class TagGroupKind(val label: String) {
    TERM("설정집"),
    NATION("국가"),
    FACTION("세력"),
    CHARACTER("인물"),
    EVENT("연표"),
    PLACE("장소"),
}

/** One item carrying the tag: its [kind], [key] and name (an event's title). */
data class TagOverviewItem(val kind: TagGroupKind, val key: Key, val name: String)

/** The items of one kind, in that kind's own order; never empty. */
data class TagGroup(val kind: TagGroupKind, val items: List<TagOverviewItem>) {
    /** `인물`, `인물 · 3` (count when more than one, as the search sections). */
    val header: String get() = if (items.size > 1) "${kind.label} · ${items.size}" else kind.label
}

/**
 * (0.9.3, 태그 모아보기) Items carrying one tag across 설정집 · 국가 · 세력 · 인물 · 연표 · 장소. Pure.
 *
 * An item is listed when it holds the tag and the tag fits the item's kind (the tags the item's own card shows):
 * a trashed tag, or one whose scope comes from a newer file, lists nothing. Trashed items are left out; hidden
 * items (and events on a hidden scene) only while [hiddenOpen]. Gallery images are not part of it.
 */
object TagOverview {
    /** The tags the 세계관 tag row and `#` search offer: live tags of a known scope, in tag order. */
    fun tags(doc: ProjectDoc): List<Tag> = TagScopes.live(doc).filter { it.scope.known != null }

    fun of(doc: ProjectDoc, tagKey: Key, hiddenOpen: Boolean): List<TagGroup> {
        val tag = doc.index.tag(tagKey)?.takeIf { it.isLive && it.scope.known != null } ?: return emptyList()
        fun ok(kind: TagScope, keys: List<Key>, deleted: Boolean, hidden: Boolean): Boolean =
            !deleted && tagKey in keys && tag.fits(kind) && (hiddenOpen || !hidden)

        val terms = doc.world.terms
            .filter { ok(TagScope.TERM, it.tagKeys, it.deletedAt != null, it.hidden) }
            .sortedWith(compareBy({ it.order }, { it.key }))
            .map { TagOverviewItem(TagGroupKind.TERM, it.key, it.name) }
        val factions = doc.world.factions
            .filter { f ->
                val scope = if (f.kind.known == FactionKind.NATION) TagScope.NATION else TagScope.FACTION
                ok(scope, f.tagKeys, f.deletedAt != null, f.hidden)
            }
            .sortedWith(compareBy({ it.order }, { it.key }))
        val nations = factions.filter { it.kind.known == FactionKind.NATION }
            .map { TagOverviewItem(TagGroupKind.NATION, it.key, it.name) }
        val others = factions.filter { it.kind.known != FactionKind.NATION }
            .map { TagOverviewItem(TagGroupKind.FACTION, it.key, it.name) }
        val characters = doc.cast.characters
            .filter { ok(TagScope.CHARACTER, it.tagKeys, it.deletedAt != null, it.hidden) }
            .sortedWith(compareBy({ it.order }, { it.key }))
            .map { TagOverviewItem(TagGroupKind.CHARACTER, it.key, it.name) }
        val events = doc.world.events
            .filter { ok(TagScope.EVENT, it.tagKeys, it.deletedAt != null, EventMasks.sceneHidden(doc, it)) }
            .sortedWith(compareBy({ it.order }, { it.key }))
            .map { TagOverviewItem(TagGroupKind.EVENT, it.key, it.title) }
        val places = doc.world.places
            .filter { ok(TagScope.PLACE, it.tagKeys, it.deletedAt != null, it.hidden) }
            .sortedWith(compareBy({ it.order }, { it.key }))
            .map { TagOverviewItem(TagGroupKind.PLACE, it.key, it.name) }

        return listOf(terms, nations, others, characters, events, places)
            .filter { it.isNotEmpty() }
            .map { TagGroup(it.first().kind, it) }
    }

    /** How many items [of] lists (the `#` search row count). */
    fun count(doc: ProjectDoc, tagKey: Key, hiddenOpen: Boolean): Int = of(doc, tagKey, hiddenOpen).sumOf { it.items.size }
}
