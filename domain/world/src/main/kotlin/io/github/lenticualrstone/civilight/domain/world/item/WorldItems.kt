package io.github.lenticualrstone.civilight.domain.world.item

import io.github.lenticualrstone.civilight.domain.world.common.EditContext
import io.github.lenticualrstone.civilight.domain.world.term.TermText
import io.github.lenticualrstone.civilight.model.Key
import io.github.lenticualrstone.civilight.model.OrderKeys
import io.github.lenticualrstone.civilight.model.cast.TagScope
import io.github.lenticualrstone.civilight.model.cast.TagScopes
import io.github.lenticualrstone.civilight.model.doc.ProjectDoc
import io.github.lenticualrstone.civilight.model.open
import io.github.lenticualrstone.civilight.model.text.DocBlock
import io.github.lenticualrstone.civilight.model.text.RichDoc
import io.github.lenticualrstone.civilight.model.text.TextRun
import io.github.lenticualrstone.civilight.model.world.Faction
import io.github.lenticualrstone.civilight.model.world.FactionKind
import io.github.lenticualrstone.civilight.model.world.Place
import io.github.lenticualrstone.civilight.model.world.Term

/** Kinds of world items (tabs `장소 · 용어 · 세력`). */
enum class WorldKind(val label: String) { PLACE("장소"), TERM("용어"), FACTION("세력") }

/** Result of creating a world item. */
sealed interface CreateResult {
    data class Created(val doc: ProjectDoc, val key: Key) : CreateResult

    /** The name is empty after trimming. */
    data object EmptyName : CreateResult
}

/**
 * Creating, renaming and hiding terms, places, factions and nations (WLD-11, WLD-13). Names are NFC and
 * trimmed; equal names are allowed (the merge rule shows `◇ 같은 이름 2`).
 */
object WorldItems {
    private fun description(ctx: EditContext, text: String): RichDoc {
        val lines = text.replace("\r\n", "\n").split('\n').map { TermText.clean(it) }.filter { it.isNotEmpty() }
        if (lines.isEmpty()) return emptyList()
        var order = OrderKeys.FIRST
        return lines.mapIndexed { idx, line ->
            if (idx > 0) order = OrderKeys.after(order)
            DocBlock(ctx.newKey(), order, runs = listOf(TextRun.Plain(line)))
        }
    }

    fun createTerm(
        doc: ProjectDoc,
        name: String,
        ctx: EditContext,
        descriptionText: String = "",
        tagKeys: List<Key> = emptyList(),
        textSearch: Boolean = true,
    ): CreateResult {
        val clean = TermText.clean(name)
        if (clean.isEmpty()) return CreateResult.EmptyName
        val settledTags = if (tagKeys.isEmpty()) emptyList() else TagScopes.settle(doc, TagScope.TERM, tagKeys, emptyList())
        val term = Term(
            key = ctx.newKey(),
            order = OrderKeys.after(doc.world.terms.maxOfOrNull { it.order }),
            name = clean,
            description = description(ctx, descriptionText),
            textSearch = textSearch,
            tagKeys = settledTags,
            updatedAt = ctx.now(),
            updatedBy = ctx.device,
        )
        return CreateResult.Created(doc.copy(world = doc.world.copy(terms = doc.world.terms + term)), term.key)
    }

    fun createPlace(
        doc: ProjectDoc,
        name: String,
        ctx: EditContext,
        descriptionText: String = "",
        parentPlaceKey: Key? = null,
        nationKey: Key? = null,
        aliases: List<String> = emptyList(),
        tagKeys: List<Key> = emptyList(),
    ): CreateResult {
        val clean = TermText.clean(name)
        if (clean.isEmpty()) return CreateResult.EmptyName
        val cleanNation = nationKey?.takeIf { k -> doc.index.faction(k)?.let { it.deletedAt == null } == true }
        val cleanAliases = aliases.map { TermText.clean(it) }.filter { it.isNotEmpty() && it != clean }.distinct()
        val settledTags = if (tagKeys.isEmpty()) emptyList() else TagScopes.settle(doc, TagScope.PLACE, tagKeys, emptyList())
        val place = Place(
            key = ctx.newKey(),
            order = OrderKeys.after(doc.world.places.maxOfOrNull { it.order }),
            name = clean,
            aliases = cleanAliases,
            description = description(ctx, descriptionText),
            parentPlaceKey = parentPlaceKey,
            nationKey = cleanNation,
            tagKeys = settledTags,
            updatedAt = ctx.now(),
            updatedBy = ctx.device,
        )
        return CreateResult.Created(doc.copy(world = doc.world.copy(places = doc.world.places + place)), place.key)
    }

    fun createFaction(
        doc: ProjectDoc,
        name: String,
        ctx: EditContext,
        descriptionText: String = "",
        kind: FactionKind = FactionKind.FACTION,
        baseKey: Key? = null,
        tagKeys: List<Key> = emptyList(),
    ): CreateResult {
        val clean = TermText.clean(name)
        if (clean.isEmpty()) return CreateResult.EmptyName
        val cleanBase = baseKey?.takeIf { k -> doc.index.place(k)?.let { it.deletedAt == null } == true }
        val scope = if (kind == FactionKind.NATION) TagScope.NATION else TagScope.FACTION
        val settledTags = if (tagKeys.isEmpty()) emptyList() else TagScopes.settle(doc, scope, tagKeys, emptyList())
        val faction = Faction(
            key = ctx.newKey(),
            order = OrderKeys.after(doc.world.factions.maxOfOrNull { it.order }),
            name = clean,
            description = description(ctx, descriptionText),
            baseKey = cleanBase,
            kind = kind.open(),
            tagKeys = settledTags,
            updatedAt = ctx.now(),
            updatedBy = ctx.device,
        )
        return CreateResult.Created(doc.copy(world = doc.world.copy(factions = doc.world.factions + faction)), faction.key)
    }

    fun create(doc: ProjectDoc, kind: WorldKind, name: String, ctx: EditContext): CreateResult = when (kind) {
        WorldKind.PLACE -> createPlace(doc, name, ctx)
        WorldKind.TERM -> createTerm(doc, name, ctx)
        WorldKind.FACTION -> createFaction(doc, name, ctx)
    }

    /** Renames a place or faction (terms: [io.github.lenticualrstone.civilight.domain.world.term.TermEdits.rename]). */
    fun rename(doc: ProjectDoc, kind: WorldKind, key: Key, name: String, ctx: EditContext): ProjectDoc? {
        val clean = TermText.clean(name)
        if (clean.isEmpty()) return null
        val now = ctx.now()
        return when (kind) {
            WorldKind.PLACE -> doc.copy(world = doc.world.copy(places = doc.world.places.map {
                if (it.key == key) it.copy(name = clean, updatedAt = now, updatedBy = ctx.device) else it
            }))
            WorldKind.FACTION -> doc.copy(world = doc.world.copy(factions = doc.world.factions.map {
                if (it.key == key) it.copy(name = clean, updatedAt = now, updatedBy = ctx.device) else it
            }))
            WorldKind.TERM -> doc.copy(world = doc.world.copy(terms = doc.world.terms.map {
                if (it.key == key) it.copy(name = clean, updatedAt = now, updatedBy = ctx.device) else it
            }))
        }
    }

    /** Item hiding (rule 19, WLD-13). */
    fun setHidden(doc: ProjectDoc, kind: WorldKind, key: Key, hidden: Boolean, ctx: EditContext): ProjectDoc {
        val now = ctx.now()
        return when (kind) {
            WorldKind.PLACE -> doc.copy(world = doc.world.copy(places = doc.world.places.map {
                if (it.key == key) it.copy(hidden = hidden, updatedAt = now, updatedBy = ctx.device) else it
            }))
            WorldKind.TERM -> doc.copy(world = doc.world.copy(terms = doc.world.terms.map {
                if (it.key == key) it.copy(hidden = hidden, updatedAt = now, updatedBy = ctx.device) else it
            }))
            WorldKind.FACTION -> doc.copy(world = doc.world.copy(factions = doc.world.factions.map {
                if (it.key == key) it.copy(hidden = hidden, updatedAt = now, updatedBy = ctx.device) else it
            }))
        }
    }

    /** Sets a place's `지역` (parent place); refuses cycles. */
    fun setParentPlace(doc: ProjectDoc, placeKey: Key, parentKey: Key?, ctx: EditContext): ProjectDoc? {
        var current = parentKey
        val seen = HashSet<Key>()
        while (current != null) {
            if (current == placeKey || !seen.add(current)) return null
            current = doc.index.place(current)?.parentPlaceKey
        }
        return doc.copy(world = doc.world.copy(places = doc.world.places.map {
            if (it.key == placeKey) it.copy(parentPlaceKey = parentKey, updatedAt = ctx.now(), updatedBy = ctx.device) else it
        }))
    }

    /** (0.7.4) Sets a place's owning `국가` (null clears). */
    fun setPlaceNation(doc: ProjectDoc, placeKey: Key, nationKey: Key?, ctx: EditContext): ProjectDoc {
        val valid = nationKey?.takeIf { k -> doc.index.faction(k)?.let { it.deletedAt == null } == true }
        return doc.copy(world = doc.world.copy(places = doc.world.places.map {
            if (it.key == placeKey) it.copy(nationKey = valid, updatedAt = ctx.now(), updatedBy = ctx.device) else it
        }))
    }
}
