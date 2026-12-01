package io.github.lenticualrstone.civilight.feature.world.list

import io.github.lenticualrstone.civilight.domain.world.common.Copy
import io.github.lenticualrstone.civilight.domain.world.item.WorldCards
import io.github.lenticualrstone.civilight.domain.world.item.WorldKind
import io.github.lenticualrstone.civilight.domain.world.item.WorldList
import io.github.lenticualrstone.civilight.domain.world.term.CandidateIndex
import io.github.lenticualrstone.civilight.domain.world.term.TermAccess
import io.github.lenticualrstone.civilight.domain.world.term.TermCategories
import io.github.lenticualrstone.civilight.domain.world.term.TermCategoryCopy
import io.github.lenticualrstone.civilight.domain.world.term.TermListRow
import io.github.lenticualrstone.civilight.domain.world.term.TermQueries
import io.github.lenticualrstone.civilight.domain.world.time.EventMasks
import io.github.lenticualrstone.civilight.domain.world.time.WorldClock
import io.github.lenticualrstone.civilight.feature.world.WorldCopy
import io.github.lenticualrstone.civilight.model.Key
import io.github.lenticualrstone.civilight.model.doc.ProjectDoc
import io.github.lenticualrstone.civilight.model.position.LensPoint
import io.github.lenticualrstone.civilight.model.text.docText
import io.github.lenticualrstone.civilight.model.world.EventKind
import io.github.lenticualrstone.civilight.model.world.TimelineEvent
import io.github.lenticualrstone.civilight.navigation.WorldTab
import io.github.lenticualrstone.civilight.ui.labels.UnitLabels
import io.github.lenticualrstone.civilight.ui.lens.LensRules

/**
 * The 세계관 tabs the `World` screen shows itself: `설정집 · 국가 · 세력` (0.9.3). 인물 and 연표 are other routes
 * behind the same tab row; 장소 moved to 지도 › 장소 and 사건 into 연표.
 */
enum class WorldSegment(val tab: WorldTab) {
    TERMS(WorldTab.TERMS),
    NATIONS(WorldTab.NATIONS),
    FACTIONS(WorldTab.FACTIONS),
    ;

    companion object {
        /** The segment of [tab]; the retired `PLACES` / `EVENTS` read as `TERMS`. */
        fun of(tab: WorldTab): WorldSegment = entries.firstOrNull { it.tab == tab } ?: TERMS
    }
}

/** Which tab opens (WLD-01: remembered per project `[PROPOSED]`, in `_app/view.json › worldTab`). */
object WorldTabs {
    /** The tabs the `World` screen shows (and remembers). */
    val shown: Set<WorldTab> = WorldSegment.entries.mapTo(LinkedHashSet()) { it.tab }

    /**
     * A route naming another tab than the default wins (a link into `국가`), and so does a tab picked on the tab
     * row ([explicit]); the default route opens the tab remembered for the project, else `설정집`. (0.9.3) The
     * retired `PLACES` / `EVENTS`, remembered or routed, read as `TERMS`.
     */
    fun initial(routeTab: WorldTab, remembered: String?, explicit: Boolean = false): WorldTab {
        if (explicit || routeTab != WorldTab.TERMS) return routeTab.takeIf { it in shown } ?: WorldTab.TERMS
        return WorldTab.entries.firstOrNull { it.name == remembered }?.takeIf { it in shown } ?: WorldTab.TERMS
    }

    fun kindOf(tab: WorldTab): WorldKind = when (tab) {
        WorldTab.TERMS -> WorldKind.TERM
        WorldTab.PLACES -> WorldKind.PLACE
        WorldTab.NATIONS, WorldTab.FACTIONS -> WorldKind.FACTION
        WorldTab.EVENTS -> WorldKind.TERM
    }
}

/** One line of a world list, in order. */
sealed interface WorldListItem {
    val id: String

    /** `.sec` header: `공개됨 · 최신 · 1-7`, `아직 공개 전`, a place's `지역`. */
    data class Section(val title: String) : WorldListItem {
        override val id: String get() = "sec:$title"
    }

    /**
     * A row (`.li`): name, first line of the description, right column. Terms split the right column
     * into [right] (`첫 공개 1-7`), [candidates] (`◇ 후보 1`, `ink3`) and [warning]
     * (`▲ 앞에서 1회 사용`, `warn`).
     */
    data class Row(
        val kind: WorldKind,
        val key: Key,
        val title: String,
        val fragment: String,
        val right: String,
        val candidates: String? = null,
        val warning: String? = null,
    ) : WorldListItem {
        override val id: String get() = "row:$key"
    }

    /** `숨긴 용어 N` with `지문으로 보기` (rule 19). */
    data class Lock(val text: String) : WorldListItem {
        override val id: String get() = "lock"
    }

    /**
     * No items yet: `용어 없음`. (0.2.0, WLD-02) The primary [button] is superseded by the list's create row
     * and is no longer drawn; the line stays under the create row.
     */
    data class Empty(val line: String, val button: String) : WorldListItem {
        override val id: String get() = "empty"
    }

    /**
     * (0.2.0, WLD-73) A row of the `용어 후보 · N` section: term name, `후보 3`, and `◇ 공개 전 후보 1` when
     * some candidates come before the reveal. A tap opens the term card.
     */
    data class CandidateRow(val key: Key, val title: String, val fragment: String, val right: String?) : WorldListItem {
        override val id: String get() = "cand:$key"
    }

    /** (0.7.4) An event row (0.9.3: of the 연표 `목록` view): world/historical or story event opening `EventDetail`. */
    data class EventRow(val key: Key, val title: String, val fragment: String, val right: String) : WorldListItem {
        override val id: String get() = "event:$key"
    }
}

/** Everything the 세계 list screen draws. */
data class WorldListUi(
    val projectName: String,
    val tab: WorldTab,
    val items: List<WorldListItem>,
    /** The candidate scan is still running (`◇ 후보` numbers are not final). */
    val candidatesPending: Boolean,
)

/**
 * (0.9.3) How the 설정집 list shows its terms: `목록` (reveal sections) or `카테고리별` ([grouped]: one section per
 * category, then `미분류`), and the one category chip picked ([categoryKey], null = `전체`). Kept on screen only.
 */
data class TermView(val grouped: Boolean = false, val categoryKey: Key? = null)

/** Builds the 세계 list for one tab (WLD-02, WLD-03, WLD-04; 0.7.4 adds 국가 & 사건) at the lens. */
object WorldListState {
    fun build(doc: ProjectDoc, tab: WorldTab, index: CandidateIndex, hiddenOpen: Boolean, termView: TermView = TermView()): WorldListUi {
        val lens = LensRules.effective(doc, doc.app.view.lens.point)
        val items = when (tab) {
            WorldTab.TERMS -> termItems(doc, lens, index, hiddenOpen, termView)
            WorldTab.NATIONS -> worldItems(WorldKind.FACTION, WorldCards(doc, hiddenOpen).nationList())
            WorldTab.FACTIONS -> worldItems(WorldKind.FACTION, WorldCards(doc, hiddenOpen).factionList())
            WorldTab.PLACES -> worldItems(WorldKind.PLACE, WorldCards(doc, hiddenOpen).placeList())
            WorldTab.EVENTS -> events(doc, hiddenOpen)
        }
        return WorldListUi(doc.project.name, tab, items, candidatesPending = tab == WorldTab.TERMS && doc.project.termCandidates && !index.complete)
    }

    /**
     * The events as a list (0.9.3: the 연표 `목록` view, was the 세계 `사건` tab): `세계 사건` then `이야기 사건`, with
     * the `숨긴 씬` lock row. It does not depend on the world-time mode, so a `시간 없이` project lists its events.
     */
    fun events(doc: ProjectDoc, hiddenOpen: Boolean): List<WorldListItem> {
        val live = doc.world.events
            .filter { it.deletedAt == null }
            .sortedWith(compareBy<TimelineEvent>({ it.worldDate?.year ?: Int.MAX_VALUE }, { it.order }, { it.key }))
        if (live.isEmpty()) return listOf(WorldListItem.Empty(WorldCopy.NO_EVENTS, WorldCopy.CREATE_EVENT))
        val locked = live.filter { !hiddenOpen && EventMasks.sceneHidden(doc, it) }
        val visible = live - locked.toSet()
        val clock = WorldClock(doc.project.worldTime)
        val labels = UnitLabels(doc)
        fun row(e: TimelineEvent): WorldListItem.EventRow {
            val right = when (e.kind.known) {
                EventKind.STORY -> e.sceneKey?.let { doc.index.unit(it) }?.let { labels.code(it.key) }.orEmpty()
                else -> e.worldDate?.let { d ->
                    buildString {
                        append("${d.year}년")
                        d.month?.let { m ->
                            val mName = clock.calendar?.months?.getOrNull(m - 1)?.name ?: "${m}월"
                            append(" $mName")
                            d.day?.let { day -> append(" ${day}일") }
                        }
                    }
                }.orEmpty()
            }
            val fragment = e.description.docText.lineSequence().firstOrNull().orEmpty()
            return WorldListItem.EventRow(e.key, e.title, fragment, right)
        }
        val (storyEvents, worldEvents) = visible.partition { it.kind.known == EventKind.STORY }
        val out = ArrayList<WorldListItem>()
        if (locked.isNotEmpty()) out += WorldListItem.Lock("${WorldCopy.HIDDEN_SCENE} ${locked.size}")
        if (worldEvents.isNotEmpty()) {
            out += WorldListItem.Section(WorldCopy.EVENT_WORLD)
            worldEvents.mapTo(out, ::row)
        }
        if (storyEvents.isNotEmpty()) {
            out += WorldListItem.Section(WorldCopy.EVENT_STORY)
            storyEvents.mapTo(out, ::row)
        }
        return out
    }

    private fun termItems(doc: ProjectDoc, lens: LensPoint, index: CandidateIndex, hiddenOpen: Boolean, view: TermView): List<WorldListItem> {
        val queries = TermQueries(doc, index, TermAccess(hiddenOpen))
        val list = queries.list(lens)
        val out = ArrayList<WorldListItem>()
        list.lockRow?.let { out += WorldListItem.Lock(it) }
        if (list.emptyLine != null) {
            out += WorldListItem.Empty(list.emptyLine!!, WorldCopy.CREATE_TERM)
            return out
        }
        // (0.9.3) 설정집 카테고리: a picked chip keeps only its terms; `카테고리별` groups by category.
        val categories = TermCategories.all(doc)
        val filter = view.categoryKey?.takeIf { k -> categories.any { it.key == k } }
        fun held(row: TermListRow): List<Key> = doc.index.term(row.termKey)?.categoryKeys.orEmpty()
        val revealed = if (filter == null) list.revealed else list.revealed.filter { filter in held(it) }
        val pending = if (filter == null) list.pending else list.pending.filter { filter in held(it) }
        if (view.grouped && categories.isNotEmpty()) {
            val rows = revealed + pending
            for (category in categories) {
                if (filter != null && category.key != filter) continue
                val inCategory = rows.filter { category.key in held(it) }
                if (inCategory.isEmpty()) continue
                out += WorldListItem.Section(category.name)
                inCategory.mapTo(out, ::termRow)
            }
            val known = categories.mapTo(HashSet()) { it.key }
            val loose = if (filter != null) emptyList() else rows.filter { r -> held(r).none { it in known } }
            if (loose.isNotEmpty()) {
                out += WorldListItem.Section(TermCategoryCopy.UNCATEGORIZED)
                loose.mapTo(out, ::termRow)
            }
        } else {
            if (revealed.isNotEmpty()) {
                out += WorldListItem.Section(list.revealedTitle)
                revealed.mapTo(out, ::termRow)
            }
            if (pending.isNotEmpty()) {
                out += WorldListItem.Section(list.pendingTitle)
                pending.mapTo(out, ::termRow)
            }
        }
        // (0.2.0, WLD-73) The candidate list is the last section while the project's `용어 후보` is on.
        queries.candidateSection(lens)?.let { section ->
            out += WorldListItem.Section(section.title)
            section.rows.mapTo(out) { WorldListItem.CandidateRow(it.termKey, it.name, it.fragment, it.right) }
        }
        return out
    }

    /** Splits `첫 공개 1-7 · ◇ 후보 1` into the label and the `◇` part (drawn in `ink3`). */
    fun termRow(row: TermListRow): WorldListItem.Row {
        val cut = row.line1.indexOf("${Copy.SEP}◇")
        val right = if (cut < 0) row.line1 else row.line1.substring(0, cut)
        val candidates = if (cut < 0) null else row.line1.substring(cut + Copy.SEP.length)
        return WorldListItem.Row(WorldKind.TERM, row.termKey, row.name, row.fragment, right, candidates, row.line2)
    }

    private fun worldItems(kind: WorldKind, list: WorldList): List<WorldListItem> {
        val out = ArrayList<WorldListItem>()
        list.lockRow?.let { out += WorldListItem.Lock(it) }
        if (list.emptyLine != null) {
            out += WorldListItem.Empty(list.emptyLine!!, WorldCopy.createLabel(kind))
            return out
        }
        for (section in list.sections) {
            section.title?.let { out += WorldListItem.Section(it) }
            section.rows.mapTo(out) { WorldListItem.Row(kind, it.key, it.name, it.fragment, it.right) }
        }
        return out
    }
}
