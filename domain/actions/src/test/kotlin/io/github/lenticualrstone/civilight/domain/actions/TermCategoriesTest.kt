package io.github.lenticualrstone.civilight.domain.actions

import io.github.lenticualrstone.civilight.domain.trash.ItemKind
import io.github.lenticualrstone.civilight.domain.trash.MergeOps
import io.github.lenticualrstone.civilight.domain.trash.TrashOps
import io.github.lenticualrstone.civilight.domain.trash.ItemId
import io.github.lenticualrstone.civilight.domain.world.common.EditContext
import io.github.lenticualrstone.civilight.domain.world.term.CategoryCreate
import io.github.lenticualrstone.civilight.domain.world.term.TermCategories
import io.github.lenticualrstone.civilight.model.doc.ProjectDoc
import io.github.lenticualrstone.civilight.model.project.TermCategory
import io.github.lenticualrstone.civilight.model.sample.ExampleProject
import io.github.lenticualrstone.civilight.model.sample.ExampleKeys as K
import org.junit.Assert.assertEquals
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test

/** (0.9.3) 설정집 카테고리: names, many per term, order, delete without trash (one undo step), merge union. */
class TermCategoriesTest {
    private val ctx = Fx.ctx()
    private val wctx = EditContext(newKey = ctx.newKey, now = { ctx.now }, device = ctx.device)
    private val t1 = K.TERM_ORIGINIUM_LANTERN
    private val t2 = K.TERM_BLACKOUT

    private fun created(r: CategoryCreate): Pair<ProjectDoc, TermCategory> = (r as CategoryCreate.Created).let { it.doc to it.category }

    /** The example + `지명`, `기술`, `역사` in that order. */
    private fun withThree(): Pair<ProjectDoc, List<TermCategory>> {
        val (a, place) = created(TermCategories.create(ExampleProject.build(), "지명", wctx))
        val (b, tech) = created(TermCategories.create(a, "기술", wctx))
        val (c, history) = created(TermCategories.create(b, "역사", wctx))
        return c to listOf(place, tech, history)
    }

    @Test
    fun `names are unique, trimmed and NFC`() {
        val (doc, cats) = withThree()
        assertEquals(listOf("지명", "기술", "역사"), TermCategories.all(doc).map { it.name })
        assertEquals(CategoryCreate.NameTaken(cats[0]), TermCategories.create(doc, " 지명 ", wctx))
        val decomposed = java.text.Normalizer.normalize("기술", java.text.Normalizer.Form.NFD)
        assertEquals(CategoryCreate.NameTaken(cats[1]), TermCategories.create(doc, decomposed, wctx))
        assertEquals(CategoryCreate.Blank, TermCategories.create(doc, "  ", wctx))
        // Rename refuses a taken name and keeps its own.
        assertSame(doc, TermCategories.rename(doc, cats[2].key, "지명", wctx))
        assertTrue(TermCategories.canName(doc, "역사", except = cats[2].key))
        val renamed = TermCategories.rename(doc, cats[2].key, " 연대 ", wctx)
        assertEquals("연대", renamed.project.termCategories.single { it.key == cats[2].key }.name)
    }

    @Test
    fun `a term holds many categories in category order and keeps keys without a row`() {
        val (doc, cats) = withThree()
        val tapped = listOf(cats[2], cats[0]).fold(doc) { d, c -> TermCategories.toggle(d, t1, c.key, wctx) }
        assertEquals(listOf(cats[0].key, cats[2].key), tapped.index.term(t1)!!.categoryKeys)
        assertEquals(listOf("지명", "역사"), TermCategories.of(tapped, tapped.index.term(t1)!!).map { it.name })
        val off = TermCategories.toggle(tapped, t1, cats[0].key, wctx)
        assertEquals(listOf(cats[2].key), off.index.term(t1)!!.categoryKeys)
        // A key from a newer file: never shown, kept when the term's categories change.
        val foreign = off.copy(world = off.world.copy(terms = off.world.terms.map { if (it.key == t1) it.copy(categoryKeys = it.categoryKeys + "FOREIGN") else it }))
        assertEquals(listOf("역사"), TermCategories.of(foreign, foreign.index.term(t1)!!).map { it.name })
        val set = TermCategories.set(foreign, t1, listOf(cats[1].key), wctx)
        assertEquals(listOf(cats[1].key, "FOREIGN"), set.index.term(t1)!!.categoryKeys)
        // Unknown category keys are not added.
        assertSame(set, TermCategories.toggle(set, t1, "NOPE", wctx))
    }

    @Test
    fun `move reorders categories and the keys terms hold`() {
        val (doc, cats) = withThree()
        val held = TermCategories.set(doc, t1, cats.map { it.key }, wctx)
        val moved = TermCategories.move(held, cats[2].key, 0, wctx)
        assertEquals(listOf("역사", "지명", "기술"), TermCategories.all(moved).map { it.name })
        assertEquals(listOf(cats[2].key, cats[0].key, cats[1].key), moved.index.term(t1)!!.categoryKeys)
        val last = TermCategories.move(moved, cats[2].key, 2, wctx)
        assertEquals(listOf("지명", "기술", "역사"), TermCategories.all(last).map { it.name })
        assertSame(last, TermCategories.move(last, cats[2].key, 2, wctx))
    }

    @Test
    fun `delete takes the key off every term, trashed ones too, and the earlier document brings both back`() {
        val (doc, cats) = withThree()
        var d = TermCategories.set(doc, t1, listOf(cats[0].key, cats[1].key), wctx)
        d = TermCategories.set(d, t2, listOf(cats[0].key), wctx)
        d = TrashOps.delete(d, ItemId(ItemKind.TERM, t2), ctx.trash).doc
        assertTrue(d.index.term(t2)!!.deletedAt != null)
        val before = d
        val after = TermCategories.delete(before, cats[0].key, wctx)
        assertEquals(listOf("기술", "역사"), TermCategories.all(after).map { it.name })
        assertEquals(listOf(cats[1].key), after.index.term(t1)!!.categoryKeys)
        assertEquals(emptyList<String>(), after.index.term(t2)!!.categoryKeys)
        // One edit: undo restores the previous document, which still has the row and both terms' keys.
        assertEquals(listOf(cats[0].key, cats[1].key), before.index.term(t1)!!.categoryKeys)
        assertEquals(listOf(cats[0].key), before.index.term(t2)!!.categoryKeys)
        assertEquals(3, before.project.termCategories.size)
        assertSame(after, TermCategories.delete(after, cats[0].key, wctx))
    }

    @Test
    fun `creating from a term card puts the new category on the term`() {
        val (doc, cats) = withThree()
        val (made, cat) = created(TermCategories.createOn(doc, t1, "인물 관련", wctx))
        assertEquals(listOf(cat.key), made.index.term(t1)!!.categoryKeys)
        assertEquals(CategoryCreate.NameTaken(cats[0]), TermCategories.createOn(doc, t1, "지명", wctx))
    }

    @Test
    fun `merging terms keeps the union of their categories`() {
        val (doc, cats) = withThree()
        var d = TermCategories.set(doc, t1, listOf(cats[2].key), wctx)
        d = TermCategories.set(d, t2, listOf(cats[0].key, cats[2].key), wctx)
        d = d.copy(world = d.world.copy(terms = d.world.terms.map { if (it.key == t2) it.copy(categoryKeys = it.categoryKeys + "FOREIGN") else it }))
        val merged = MergeOps.merge(d, ItemKind.TERM, t2, t1, ctx.trash).doc
        assertEquals(listOf(cats[0].key, cats[2].key, "FOREIGN"), merged.index.term(t1)!!.categoryKeys)
    }
}
