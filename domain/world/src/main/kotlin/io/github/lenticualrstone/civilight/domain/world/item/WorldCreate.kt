package io.github.lenticualrstone.civilight.domain.world.item

import io.github.lenticualrstone.civilight.domain.world.common.EditContext
import io.github.lenticualrstone.civilight.domain.world.term.AliasEdit
import io.github.lenticualrstone.civilight.domain.world.term.TermEdits
import io.github.lenticualrstone.civilight.domain.world.term.TermText
import io.github.lenticualrstone.civilight.model.Key
import io.github.lenticualrstone.civilight.model.doc.ProjectDoc
import io.github.lenticualrstone.civilight.model.story.PlaceRef
import io.github.lenticualrstone.civilight.model.story.PlaceRefKind
import io.github.lenticualrstone.civilight.model.world.FactionKind

/**
 * (0.2.0, U-15, WLD-70; extended 0.7.4) What the create card/sheet of a place, term, faction or nation holds.
 * Only [name] is required. [alias] keeps single-alias compatibility (`World020Test`), while [extraAliases]
 * lets the rich creation sheet attach multiple aliases cleanly.
 */
data class NewWorldItem(
    val name: String,
    val description: String = "",
    val alias: String = "",
    val parentPlaceKey: Key? = null,
    val nationKey: Key? = null,
    val baseKey: Key? = null,
    val factionKind: FactionKind = FactionKind.FACTION,
    val tagKeys: List<Key> = emptyList(),
    val extraAliases: List<String> = emptyList(),
    val textSearch: Boolean = true,
)

/** (0.2.0, U-15) Creating a world item in place: one edit, one undo step (WLD-70). */
object WorldCreate {
    /** `만들기` and `만들고 열기` are on only while the name is non-blank after trim and NFC. */
    fun canCreate(name: String): Boolean = TermText.clean(name).isNotEmpty()

    /**
     * Creates a [kind] item from [item]. A term's [NewWorldItem.alias] is validated as in WLD-16; an alias
     * equal to the name (or blank) adds nothing. A parent that is not a live place of the project is
     * ignored. Same names are allowed (WLD-11).
     */
    fun create(doc: ProjectDoc, kind: WorldKind, item: NewWorldItem, ctx: EditContext): CreateResult {
        val parent = item.parentPlaceKey?.takeIf { key -> doc.index.place(key)?.deletedAt == null && doc.index.place(key) != null }
        val allAliases = buildList {
            if (item.alias.isNotBlank()) add(item.alias)
            addAll(item.extraAliases.filter { it.isNotBlank() })
        }
        val made = when (kind) {
            WorldKind.TERM -> WorldItems.createTerm(doc, item.name, ctx, item.description, item.tagKeys, item.textSearch)
            WorldKind.PLACE -> WorldItems.createPlace(doc, item.name, ctx, item.description, parent, item.nationKey, allAliases, item.tagKeys)
            WorldKind.FACTION -> WorldItems.createFaction(doc, item.name, ctx, item.description, item.factionKind, item.baseKey, item.tagKeys)
        }
        if (made !is CreateResult.Created || kind != WorldKind.TERM || allAliases.isEmpty()) return made
        return when (val aliased = TermEdits.setAliases(made.doc, made.key, allAliases, ctx)) {
            is AliasEdit.Applied -> CreateResult.Created(aliased.doc, made.key)
            is AliasEdit.Invalid -> made
        }
    }

    /**
     * U-15.3, WLD-52: a place made from a picker's create row and returned as the pick. Null when the name
     * is blank.
     */
    fun createPlaceAndPick(doc: ProjectDoc, item: NewWorldItem, ctx: EditContext): Pair<ProjectDoc, PlaceRef>? =
        when (val r = create(doc, WorldKind.PLACE, item, ctx)) {
            is CreateResult.Created -> r.doc to PlaceRef(PlaceRefKind.PLACE, r.key)
            CreateResult.EmptyName -> null
        }

    /**
     * The picker create row's state (U-15.3): [query] fills the name; [matched] false (nothing matches the
     * query) turns the row into `‘<query>’ 새 <kind>`.
     */
    fun placePickerMatched(doc: ProjectDoc, query: String, hiddenUnlocked: Boolean = false): Boolean {
        val q = TermText.clean(query)
        if (q.isEmpty()) return true
        return PlacePicker(doc, hiddenUnlocked).rows(q, regions = false).isNotEmpty()
    }
}
