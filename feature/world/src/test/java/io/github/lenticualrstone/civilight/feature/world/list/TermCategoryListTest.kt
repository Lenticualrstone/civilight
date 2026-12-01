package io.github.lenticualrstone.civilight.feature.world.list

import io.github.lenticualrstone.civilight.designsystem.text.CopyLint
import io.github.lenticualrstone.civilight.domain.world.common.EditContext
import io.github.lenticualrstone.civilight.domain.world.term.CategoryCreate
import io.github.lenticualrstone.civilight.domain.world.term.TermCategories
import io.github.lenticualrstone.civilight.domain.world.term.TermCategoryCopy
import io.github.lenticualrstone.civilight.feature.world.WorldTestFixture
import io.github.lenticualrstone.civilight.feature.world.WorldTestFixture.K
import io.github.lenticualrstone.civilight.feature.world.WorldTestFixture.T1
import io.github.lenticualrstone.civilight.model.doc.ProjectDoc
import io.github.lenticualrstone.civilight.model.project.TermCategory
import io.github.lenticualrstone.civilight.navigation.WorldTab
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** (0.9.3) 설정집 카테고리 on the 설정집 list: `카테고리별` sections, `미분류`, and the one-chip filter. */
class TermCategoryListTest {
    private var n = 0
    private val ctx = EditContext(newKey = { "CAT-${++n}" }, now = { 1L }, device = "d")

    /** State A + `지명` (on 오리지늄 등불 and 대정전) and `기술` (on 오리지늄 등불). */
    private fun doc(): Pair<ProjectDoc, List<TermCategory>> {
        val a = TermCategories.create(WorldTestFixture.stateA(), "지명", ctx) as CategoryCreate.Created
        val b = TermCategories.create(a.doc, "기술", ctx) as CategoryCreate.Created
        var d = TermCategories.set(b.doc, T1, listOf(a.category.key, b.category.key), ctx)
        d = TermCategories.set(d, K.TERM_BLACKOUT, listOf(a.category.key), ctx)
        return d to listOf(a.category, b.category)
    }

    private fun build(d: ProjectDoc, view: TermView) = WorldListState.build(d, WorldTab.TERMS, WorldTestFixture.index(d), false, view)

    private fun groups(ui: WorldListUi): Map<String, List<String>> {
        val out = LinkedHashMap<String, MutableList<String>>()
        var cur: String? = null
        for (item in ui.items) {
            when (item) {
                is WorldListItem.Section -> cur = item.title.also { out[it] = ArrayList() }
                is WorldListItem.Row -> out.getValue(cur!!) += item.title
                else -> Unit
            }
        }
        return out
    }

    @Test
    fun `grouped view has one section per category, a term in each it holds, then 미분류`() {
        val (d, _) = doc()
        val g = groups(build(d, TermView(grouped = true)))
        assertEquals(listOf("지명", "기술", "미분류"), g.keys.toList().filter { !it.startsWith("용어 후보") })
        assertEquals(setOf("오리지늄 등불", "대정전"), g.getValue("지명").toSet())
        assertEquals(listOf("오리지늄 등불"), g.getValue("기술"))
        assertTrue("오리지늄 등불" !in g.getValue("미분류") && "등불 결사" in g.getValue("미분류"))
        // The plain list keeps its reveal sections.
        assertEquals("공개됨 · 최신 · 1-7", groups(build(d, TermView())).keys.first())
    }

    @Test
    fun `a chip keeps only its terms in either view`() {
        val (d, cats) = doc()
        val list = groups(build(d, TermView(categoryKey = cats[1].key)))
        assertEquals(listOf("오리지늄 등불"), list.filterKeys { !it.startsWith("용어 후보") }.values.flatten())
        val grouped = groups(build(d, TermView(grouped = true, categoryKey = cats[0].key)))
        assertEquals(listOf("지명"), grouped.keys.filter { !it.startsWith("용어 후보") })
        // A chip whose category is gone reads as 전체.
        val gone = TermCategories.delete(d, cats[1].key, ctx)
        assertEquals(groups(build(gone, TermView())), groups(build(gone, TermView(categoryKey = cats[1].key))))
    }

    @Test
    fun `without categories the grouped switch changes nothing`() {
        val d = WorldTestFixture.stateA()
        assertEquals(build(d, TermView()), build(d, TermView(grouped = true)))
    }

    @Test
    fun `category copy passes the copy lint`() {
        val values = TermCategoryCopy::class.java.declaredFields
            .filter { java.lang.reflect.Modifier.isStatic(it.modifiers) && it.type == String::class.java }
            .map { it.isAccessible = true; it.get(null) as String } +
            listOf(TermCategoryCopy.taken("지명"), TermCategoryCopy.deleted("지명"), TermCategoryCopy.count(3))
        assertEquals(emptyList<String>(), values.mapNotNull { v -> CopyLint.lint(v).takeIf { it.isNotEmpty() }?.let { "$v: $it" } })
    }
}
