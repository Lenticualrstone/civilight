package io.github.lenticualrstone.civilight.domain.world.term

import io.github.lenticualrstone.civilight.domain.world.common.EditContext
import io.github.lenticualrstone.civilight.model.Key
import io.github.lenticualrstone.civilight.model.OrderKeys
import io.github.lenticualrstone.civilight.model.doc.ProjectDoc
import io.github.lenticualrstone.civilight.model.nfc
import io.github.lenticualrstone.civilight.model.project.TermCategory
import io.github.lenticualrstone.civilight.model.world.Term

/** Labels of 설정집 카테고리 (terse fragments). */
object TermCategoryCopy {
    const val ROW = "카테고리"
    const val SETTINGS = "설정집 카테고리"
    const val NEW = "＋ 새 카테고리"
    const val NAME = "이름"
    const val NONE = "카테고리 없음"
    const val ALL = "전체"
    const val UNCATEGORIZED = "미분류"
    const val VIEW_LIST = "목록"
    const val VIEW_GROUPED = "카테고리별"
    const val CANCEL = "취소"
    const val CREATE = "만들기"
    const val SAVE = "저장"
    const val DELETE = "지우기"
    const val READ_ONLY = "읽기 전용"
    const val REORDER = "순서 바꾸기"
    const val REORDER_DONE = "완료"
    const val MOVE_UP = "위로 옮기기"
    const val MOVE_DOWN = "아래로 옮기기"
    const val GRIP = "끌어서 옮기기"

    // Undo step labels.
    const val UNDO_CREATE = "카테고리 만듦"
    const val UNDO_RENAME = "카테고리 이름 바꿈"
    const val UNDO_ORDER = "카테고리 순서 바꿈"
    const val UNDO_DELETE = "카테고리 지움"
    const val UNDO_ASSIGN = "카테고리 바꿈"

    /** `이미 있음 · 지명`. */
    fun taken(name: String): String = "이미 있음 · $name"

    /** Toast after a delete: `‘지명’ 지움`. */
    fun deleted(name: String): String = "‘$name’ 지움"

    /** `용어 3`: how many live terms hold the category. */
    fun count(n: Int): String = "용어 $n"
}

/** Result of [TermCategories.create]. */
sealed interface CategoryCreate {
    data class Created(val doc: ProjectDoc, val category: TermCategory) : CategoryCreate

    /** A category already has the name; nothing written. */
    data class NameTaken(val existing: TermCategory) : CategoryCreate

    data object Blank : CategoryCreate
}

/**
 * (0.9.3) 설정집 카테고리: user-made groups of terms, many per term, separate from tags. Rows live in
 * `project.termCategories`; a term holds keys in `Term.categoryKeys`, in category order.
 *
 * - Names are unique among the categories (NFC, trimmed).
 * - Delete has no trash: the row goes and, in the same edit, its key leaves every term (trashed terms too), so one
 *   undo brings both back.
 * - A key with no category row (written by a newer app or left by a merge) is never shown and is kept on writes;
 *   only [delete] strips a key.
 *
 * Every function is one edit (one undo step through the caller's edit pipeline); unchanged input returns [doc].
 */
object TermCategories {
    /** The categories in order. */
    fun all(doc: ProjectDoc): List<TermCategory> = doc.project.termCategories.sortedWith(compareBy({ it.order }, { it.key }))

    /** The categories [term] holds, in category order (keys without a row are left out). */
    fun of(doc: ProjectDoc, term: Term): List<TermCategory> {
        if (term.categoryKeys.isEmpty()) return emptyList()
        val held = term.categoryKeys.toSet()
        return all(doc).filter { it.key in held }
    }

    /** True when [name] is not blank and no category other than [except] has it. */
    fun canName(doc: ProjectDoc, name: String, except: Key? = null): Boolean {
        val n = name.trim().nfc()
        return n.isNotEmpty() && named(doc, n, except) == null
    }

    /** The category called [name] (NFC, trimmed), other than [except]. */
    fun named(doc: ProjectDoc, name: String, except: Key? = null): TermCategory? {
        val n = name.trim().nfc()
        return doc.project.termCategories.firstOrNull { it.key != except && it.name.trim().nfc() == n }
    }

    /** `만들기`: a new category last in order. */
    fun create(doc: ProjectDoc, name: String, ctx: EditContext): CategoryCreate {
        val n = name.trim().nfc()
        if (n.isEmpty()) return CategoryCreate.Blank
        named(doc, n)?.let { return CategoryCreate.NameTaken(it) }
        val category = TermCategory(
            key = ctx.newKey(),
            name = n,
            order = OrderKeys.after(doc.project.termCategories.maxOfOrNull { it.order }),
            updatedAt = ctx.now(),
            updatedBy = ctx.device,
        )
        return CategoryCreate.Created(doc.copy(project = doc.project.copy(termCategories = doc.project.termCategories + category)), category)
    }

    /** Renames a category; unchanged when the name is blank, taken, the same, or the category is gone. */
    fun rename(doc: ProjectDoc, key: Key, name: String, ctx: EditContext): ProjectDoc {
        val current = doc.project.termCategories.firstOrNull { it.key == key } ?: return doc
        val n = name.trim().nfc()
        if (n.isEmpty() || n == current.name || named(doc, n, except = key) != null) return doc
        return update(doc, key) { it.copy(name = n, updatedAt = ctx.now(), updatedBy = ctx.device) }
    }

    /** Moves a category to [toIndex] of [all]; terms' stored keys follow the new order. */
    fun move(doc: ProjectDoc, key: Key, toIndex: Int, ctx: EditContext): ProjectDoc {
        val list = all(doc)
        val from = list.indexOfFirst { it.key == key }
        if (from < 0) return doc
        val to = toIndex.coerceIn(0, list.lastIndex)
        if (to == from) return doc
        val rest = list.filterIndexed { i, _ -> i != from }
        val order = OrderKeys.between(rest.getOrNull(to - 1)?.order, rest.getOrNull(to)?.order)
        val moved = update(doc, key) { it.copy(order = order, updatedAt = ctx.now(), updatedBy = ctx.device) }
        return moved.copy(world = moved.world.copy(terms = moved.world.terms.map { t ->
            if (t.categoryKeys.size < 2) return@map t
            val next = inOrder(moved, t.categoryKeys)
            if (next == t.categoryKeys) t else t.copy(categoryKeys = next)
        }))
    }

    /**
     * `지우기` (no trash): removes the category and strips its key from every term, live or trashed, in one edit.
     * Terms that change get a new `updatedAt`.
     */
    fun delete(doc: ProjectDoc, key: Key, ctx: EditContext): ProjectDoc {
        if (doc.project.termCategories.none { it.key == key }) return doc
        val now = ctx.now()
        return doc.copy(
            project = doc.project.copy(termCategories = doc.project.termCategories.filterNot { it.key == key }),
            world = doc.world.copy(terms = doc.world.terms.map { t ->
                if (key !in t.categoryKeys) t else t.copy(categoryKeys = t.categoryKeys - key, updatedAt = now, updatedBy = ctx.device)
            }),
        )
    }

    /**
     * Sets the term's categories to [keys] (of existing categories); keys the term already held without a category
     * row stay. Stored in category order. Unchanged when nothing changes.
     */
    fun set(doc: ProjectDoc, termKey: Key, keys: List<Key>, ctx: EditContext): ProjectDoc {
        val term = doc.index.term(termKey) ?: return doc
        val known = doc.project.termCategories.mapTo(HashSet()) { it.key }
        val dangling = term.categoryKeys.filter { it !in known }
        val next = inOrder(doc, keys.filter { it in known } + dangling)
        if (next == term.categoryKeys) return doc
        return touch(doc, termKey, ctx) { it.copy(categoryKeys = next) }
    }

    /** Puts the category on the term when off, takes it off when on (a checkbox tick). */
    fun toggle(doc: ProjectDoc, termKey: Key, categoryKey: Key, ctx: EditContext): ProjectDoc {
        val term = doc.index.term(termKey) ?: return doc
        if (doc.project.termCategories.none { it.key == categoryKey }) return doc
        val next = if (categoryKey in term.categoryKeys) term.categoryKeys - categoryKey else term.categoryKeys + categoryKey
        return set(doc, termKey, next, ctx)
    }

    /** `만들기` from the term card's sheet: a new category put on the term in the same edit. */
    fun createOn(doc: ProjectDoc, termKey: Key, name: String, ctx: EditContext): CategoryCreate =
        when (val r = create(doc, name, ctx)) {
            is CategoryCreate.Created -> {
                val term = r.doc.index.term(termKey)
                if (term == null) r else r.copy(doc = set(r.doc, termKey, term.categoryKeys + r.category.key, ctx))
            }
            else -> r
        }

    /** [keys] without repeats: those with a category row in category order, then the others as they came. */
    fun inOrder(doc: ProjectDoc, keys: List<Key>): List<Key> {
        val distinct = keys.distinct()
        val rank = all(doc).withIndex().associate { (i, c) -> c.key to i }
        val (known, unknown) = distinct.partition { it in rank }
        return known.sortedBy { rank.getValue(it) } + unknown
    }

    private fun update(doc: ProjectDoc, key: Key, f: (TermCategory) -> TermCategory): ProjectDoc =
        doc.copy(project = doc.project.copy(termCategories = doc.project.termCategories.map { if (it.key == key) f(it) else it }))

    private fun touch(doc: ProjectDoc, termKey: Key, ctx: EditContext, f: (Term) -> Term): ProjectDoc =
        doc.copy(world = doc.world.copy(terms = doc.world.terms.map {
            if (it.key == termKey) f(it).copy(updatedAt = ctx.now(), updatedBy = ctx.device) else it
        }))
}
