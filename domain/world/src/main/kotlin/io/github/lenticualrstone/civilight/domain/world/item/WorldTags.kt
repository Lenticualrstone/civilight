package io.github.lenticualrstone.civilight.domain.world.item

import io.github.lenticualrstone.civilight.domain.world.common.EditContext
import io.github.lenticualrstone.civilight.model.Key
import io.github.lenticualrstone.civilight.model.cast.Tag
import io.github.lenticualrstone.civilight.model.cast.TagScope
import io.github.lenticualrstone.civilight.model.cast.TagScopes
import io.github.lenticualrstone.civilight.model.doc.ProjectDoc
import io.github.lenticualrstone.civilight.model.world.FactionKind

/**
 * (0.7.4) Tags on places, factions, nations and timeline events (`tagKeys`), matching `TermTags` semantics:
 * only live tags of the item's scope or `TagScope.ALL` are shown or attached, stored in tag order.
 */
object WorldTags {
    fun scopeForFaction(doc: ProjectDoc, factionKey: Key): TagScope =
        if (doc.index.faction(factionKey)?.kind?.known == FactionKind.NATION) TagScope.NATION else TagScope.FACTION

    fun placeTags(doc: ProjectDoc, placeKey: Key): List<Tag> {
        val held = doc.index.place(placeKey)?.tagKeys?.toSet() ?: return emptyList()
        return TagScopes.tagsFor(doc, TagScope.PLACE).filter { it.key in held }
    }

    fun factionTags(doc: ProjectDoc, factionKey: Key): List<Tag> {
        val held = doc.index.faction(factionKey)?.tagKeys?.toSet() ?: return emptyList()
        return TagScopes.tagsFor(doc, scopeForFaction(doc, factionKey)).filter { it.key in held }
    }

    fun eventTags(doc: ProjectDoc, eventKey: Key): List<Tag> {
        val held = doc.index.event(eventKey)?.tagKeys?.toSet() ?: return emptyList()
        return TagScopes.tagsFor(doc, TagScope.EVENT).filter { it.key in held }
    }

    fun setPlaceTags(doc: ProjectDoc, placeKey: Key, tagKeys: List<Key>, ctx: EditContext): ProjectDoc {
        val place = doc.index.place(placeKey) ?: return doc
        val next = TagScopes.settle(doc, TagScope.PLACE, tagKeys, place.tagKeys)
        if (next == place.tagKeys) return doc
        return doc.copy(world = doc.world.copy(places = doc.world.places.map {
            if (it.key == placeKey) it.copy(tagKeys = next, updatedAt = ctx.now(), updatedBy = ctx.device) else it
        }))
    }

    fun togglePlaceTag(doc: ProjectDoc, placeKey: Key, tagKey: Key, ctx: EditContext): ProjectDoc {
        val place = doc.index.place(placeKey) ?: return doc
        return if (tagKey in place.tagKeys) {
            doc.copy(world = doc.world.copy(places = doc.world.places.map {
                if (it.key == placeKey) it.copy(tagKeys = it.tagKeys - tagKey, updatedAt = ctx.now(), updatedBy = ctx.device) else it
            }))
        } else {
            if (TagScopes.liveFor(doc, tagKey, TagScope.PLACE) == null) return doc
            setPlaceTags(doc, placeKey, place.tagKeys + tagKey, ctx)
        }
    }

    fun attachPlaceTag(doc: ProjectDoc, placeKey: Key, tagKey: Key, ctx: EditContext): ProjectDoc {
        val place = doc.index.place(placeKey) ?: return doc
        if (TagScopes.liveFor(doc, tagKey, TagScope.PLACE) == null || tagKey in place.tagKeys) return doc
        return setPlaceTags(doc, placeKey, place.tagKeys + tagKey, ctx)
    }

    fun setFactionTags(doc: ProjectDoc, factionKey: Key, tagKeys: List<Key>, ctx: EditContext): ProjectDoc {
        val faction = doc.index.faction(factionKey) ?: return doc
        val scope = scopeForFaction(doc, factionKey)
        val next = TagScopes.settle(doc, scope, tagKeys, faction.tagKeys)
        if (next == faction.tagKeys) return doc
        return doc.copy(world = doc.world.copy(factions = doc.world.factions.map {
            if (it.key == factionKey) it.copy(tagKeys = next, updatedAt = ctx.now(), updatedBy = ctx.device) else it
        }))
    }

    fun toggleFactionTag(doc: ProjectDoc, factionKey: Key, tagKey: Key, ctx: EditContext): ProjectDoc {
        val faction = doc.index.faction(factionKey) ?: return doc
        val scope = scopeForFaction(doc, factionKey)
        return if (tagKey in faction.tagKeys) {
            doc.copy(world = doc.world.copy(factions = doc.world.factions.map {
                if (it.key == factionKey) it.copy(tagKeys = it.tagKeys - tagKey, updatedAt = ctx.now(), updatedBy = ctx.device) else it
            }))
        } else {
            if (TagScopes.liveFor(doc, tagKey, scope) == null) return doc
            setFactionTags(doc, factionKey, faction.tagKeys + tagKey, ctx)
        }
    }

    fun attachFactionTag(doc: ProjectDoc, factionKey: Key, tagKey: Key, ctx: EditContext): ProjectDoc {
        val faction = doc.index.faction(factionKey) ?: return doc
        val scope = scopeForFaction(doc, factionKey)
        if (TagScopes.liveFor(doc, tagKey, scope) == null || tagKey in faction.tagKeys) return doc
        return setFactionTags(doc, factionKey, faction.tagKeys + tagKey, ctx)
    }

    fun setEventTags(doc: ProjectDoc, eventKey: Key, tagKeys: List<Key>, ctx: EditContext): ProjectDoc {
        val event = doc.index.event(eventKey) ?: return doc
        val next = TagScopes.settle(doc, TagScope.EVENT, tagKeys, event.tagKeys)
        if (next == event.tagKeys) return doc
        return doc.copy(world = doc.world.copy(events = doc.world.events.map {
            if (it.key == eventKey) it.copy(tagKeys = next, updatedAt = ctx.now(), updatedBy = ctx.device) else it
        }))
    }

    fun toggleEventTag(doc: ProjectDoc, eventKey: Key, tagKey: Key, ctx: EditContext): ProjectDoc {
        val event = doc.index.event(eventKey) ?: return doc
        return if (tagKey in event.tagKeys) {
            doc.copy(world = doc.world.copy(events = doc.world.events.map {
                if (it.key == eventKey) it.copy(tagKeys = it.tagKeys - tagKey, updatedAt = ctx.now(), updatedBy = ctx.device) else it
            }))
        } else {
            if (TagScopes.liveFor(doc, tagKey, TagScope.EVENT) == null) return doc
            setEventTags(doc, eventKey, event.tagKeys + tagKey, ctx)
        }
    }

    fun attachEventTag(doc: ProjectDoc, eventKey: Key, tagKey: Key, ctx: EditContext): ProjectDoc {
        val event = doc.index.event(eventKey) ?: return doc
        if (TagScopes.liveFor(doc, tagKey, TagScope.EVENT) == null || tagKey in event.tagKeys) return doc
        return setEventTags(doc, eventKey, event.tagKeys + tagKey, ctx)
    }
}
