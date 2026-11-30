package io.github.lenticualrstone.civilight.feature.story.home

import io.github.lenticualrstone.civilight.domain.library.newproject.StartBlock
import io.github.lenticualrstone.civilight.domain.library.rating.RatingLabels
import io.github.lenticualrstone.civilight.domain.story.search.CommandBar
import io.github.lenticualrstone.civilight.domain.story.search.CommandScreen
import io.github.lenticualrstone.civilight.domain.story.structure.SceneStatus
import io.github.lenticualrstone.civilight.domain.story.structure.StoryOverview
import io.github.lenticualrstone.civilight.domain.story.structure.StructureEdit
import io.github.lenticualrstone.civilight.domain.story.structure.resumeTarget
import io.github.lenticualrstone.civilight.feature.story.common.StoryCopy
import io.github.lenticualrstone.civilight.model.Key
import io.github.lenticualrstone.civilight.model.doc.ProjectDoc
import io.github.lenticualrstone.civilight.model.marks.MarkState
import io.github.lenticualrstone.civilight.model.project.WorldTimeMode
import io.github.lenticualrstone.civilight.model.story.StoryUnit
import io.github.lenticualrstone.civilight.navigation.CanvasBoard
import io.github.lenticualrstone.civilight.navigation.CastList
import io.github.lenticualrstone.civilight.navigation.CharacterProfile
import io.github.lenticualrstone.civilight.navigation.CheckCenter
import io.github.lenticualrstone.civilight.navigation.Gallery
import io.github.lenticualrstone.civilight.navigation.MapList
import io.github.lenticualrstone.civilight.navigation.PageList
import io.github.lenticualrstone.civilight.navigation.PlaceCard
import io.github.lenticualrstone.civilight.navigation.ProjectSettings
import io.github.lenticualrstone.civilight.navigation.Route
import io.github.lenticualrstone.civilight.navigation.StoryStructure
import io.github.lenticualrstone.civilight.navigation.TermCard
import io.github.lenticualrstone.civilight.navigation.Timeline
import io.github.lenticualrstone.civilight.navigation.World
import io.github.lenticualrstone.civilight.ui.image.CoverUi
import io.github.lenticualrstone.civilight.ui.image.ProjectCovers
import java.time.LocalDate
import java.time.ZoneId
import java.util.Locale

/** One stat of the home head: mono number over a small label (`7/10` · `1장 에피소드`). */
data class HomeStat(val value: String, val label: String)

/** `이어 쓰기`: `1-7 씬 3 · 꺼진 등불`, the quoted first line, and the block it opens with the caret at its end. */
data class HomeResume(val where: String, val quote: String, val blockKey: Key)

/** `바로 쓰기` while nothing is written yet: `1장 · 에피소드 1-1 · 씬 1` and the scene it opens. */
data class HomeQuickWrite(val line: String, val sceneKey: Key)

/** The dashboard's label-left / value-right rows; [id] says which ones open a picker. */
enum class HomeFactId { RATING, STRUCTURE, TIME, TODAY, CAST }

data class HomeFact(val id: HomeFactId, val label: String, val value: String)

/** `+ 씬`: the new scene goes under [parentKey] (null = top level in a 1-level structure), after [afterKey]. */
data class HomeNewScene(val parentKey: Key?, val afterKey: Key?)

/** One row of `최근 고친 항목`: a character, term or place by its last edit, newest first. */
enum class HomeRecentKind(val word: String) { CHARACTER(HomeCopy.RECENT_CHARACTER), TERM(HomeCopy.RECENT_TERM), PLACE(HomeCopy.RECENT_PLACE) }

data class HomeRecent(val kind: HomeRecentKind, val key: Key, val title: String) {
    fun route(projectKey: Key): Route = when (kind) {
        HomeRecentKind.CHARACTER -> CharacterProfile(projectKey, key)
        HomeRecentKind.TERM -> TermCard(projectKey, key)
        HomeRecentKind.PLACE -> PlaceCard(projectKey, key)
    }
}

/**
 * A row of the current chapter list: `1-7 | 잿빛 새벽의 등불 | 쓰는 중 · 씬 3`. [current] = the
 * episode of the last edit (bold title); [writing] = status `쓰는 중 …` (`acc`).
 */
data class HomeRow(
    val key: Key,
    val code: String,
    val title: String,
    val status: String,
    val current: Boolean,
    val writing: Boolean,
    /** An unlocked hidden scene (1-level rows): small `숨김` tag (STO-11). A locked one reads `숨긴 씬`. */
    val hiddenTag: Boolean = false,
    /** A locked hidden scene (`숨긴 씬`): its ⋯ asks to unlock first (rule 19). */
    val masked: Boolean = false,
)

/**
 * The `작업` shortcuts (STO-01, GAL-03): `스토리 · 인물 · 세계 · 연표 · 캔버스 · 갤러리 · 페이지 · 점검 센터 · 설정`;
 * `설정` keeps the last place. Home draws them as DS list rows with `›` (QA U-07); [dim] and
 * [HomeModel.shortcutRows] describe the former text grid and are no longer drawn. `페이지` (CNV-14) and
 * `점검 센터` (CNV-17) are the entry points QA 2026-11-23 found missing.
 */
enum class HomeShortcut(val label: String, val dim: Boolean = false) {
    STORY(HomeCopy.SHORTCUT_STORY),

    /** (0.2.0, N-41) `할 일 · 복선`: the `MarksList` route. */
    MARKS(HomeCopy.SHORTCUT_MARKS),
    CAST(HomeCopy.SHORTCUT_CAST),
    WORLD(HomeCopy.SHORTCUT_WORLD),
    MAP(HomeCopy.SHORTCUT_MAP),
    TIMELINE(HomeCopy.SHORTCUT_TIMELINE),
    CANVAS(HomeCopy.SHORTCUT_CANVAS),
    GALLERY(HomeCopy.SHORTCUT_GALLERY),
    PAGES(HomeCopy.SHORTCUT_PAGES),
    CHECKS(HomeCopy.SHORTCUT_CHECKS),
    SETTINGS(HomeCopy.SHORTCUT_SETTINGS, dim = true),
    ;

    /** Where the shortcut goes; `설정` is the 프로젝트 설정 container (LIB-69). Null: `할 일 · 복선` opens a sheet. */
    fun route(projectKey: Key): Route? = when (this) {
        STORY -> StoryStructure(projectKey)
        MARKS -> io.github.lenticualrstone.civilight.navigation.MarksList(projectKey)
        CAST -> CastList(projectKey)
        WORLD -> World(projectKey)
        MAP -> MapList(projectKey)
        TIMELINE -> Timeline(projectKey)
        CANVAS -> CanvasBoard(projectKey)
        GALLERY -> Gallery.ofProject(projectKey)
        PAGES -> PageList(projectKey)
        CHECKS -> CheckCenter(projectKey)
        SETTINGS -> ProjectSettings(projectKey)
    }
}

/**
 * Everything 프로젝트 홈 draws (STO-01; 2026-11-30 dashboard): the one-liner, [facts] rows, `이어 쓰기` or
 * `바로 쓰기`, the story section with `+ 씬` · `+ 화`, open [marks], [recent] edits and the `바로 가기` rows.
 */
data class HomeUi(
    val projectKey: Key,
    val name: String,
    val oneLiner: String?,
    val stats: List<HomeStat>,
    val resume: HomeResume?,
    /** `Ⅰ 1장 · 등불지기`; null when the structure has no level above the episodes. */
    val listHeader: String?,
    val rows: List<HomeRow>,
    val shortcuts: List<HomeShortcut>,
    val commandHint: String,
    val readOnly: Boolean,
    /** `등급 · 구조 · 시간 · 오늘 쓴 글자 · 인물`. */
    val facts: List<HomeFact> = emptyList(),
    /** The project's rating (null for a value this version does not know), the `등급` picker's current choice. */
    val rating: io.github.lenticualrstone.civilight.model.project.Rating? = null,
    /** `바로 쓰기` when there is no `이어 쓰기` target. */
    val quickWrite: HomeQuickWrite? = null,
    /** `+ 씬` target; null when no episode can take a scene yet. */
    val newScene: HomeNewScene? = null,
    /** `+ 화`: a new episode after this one (the last of the list), or at the top level when null and [canAddEpisode]. */
    val newEpisodeAfter: Key? = null,
    val canAddEpisode: Boolean = false,
    /** Open `할 일 · 복선` (at most [HomeModel.LIST_MAX]) and how many are open in all. */
    val marks: List<MarkRow> = emptyList(),
    val openMarks: Int = 0,
    val recent: List<HomeRecent> = emptyList(),
    /** The project cover (U-08 LIB-83): the immersive hero, 3:4 crop or a preset; none = a plain colour field. */
    val cover: CoverUi = CoverUi(null, null, null, "", holo = false),
    /** The head's pencil button opens the cover picker; never for the read-only example. */
    val coverEditable: Boolean = false,
    /**
     * The line under the name on the immersive head: `에피소드 10개 · 최신 1-7 씬 3` (count of the episode level,
     * the scene of the 집필 선; no format word since 2026-11-30). No rating badge (S-4). A locked hidden scene
     * never shows.
     */
    val meta: String = "",
    /** The project is hidden already (`프로젝트 숨기기` of the head `⋯` is not offered then). */
    val hidden: Boolean = false,
) {
    /** `표지 이미지 · 바꾸기` while a cover is drawn, `표지 이미지 · 고르기` on the initial-letter card. */
    val coverLabel: String get() = if (cover.hash != null || cover.presetId != null) HomeCopy.COVER_CHANGE else HomeCopy.COVER_PICK

    /** `스토리 · Ⅰ 1장 · 등불지기`, or `스토리` without a level above the episodes. */
    val storyLabel: String get() = listHeader?.let { "${HomeCopy.STORY} · $it" } ?: HomeCopy.STORY
}

/**
 * Builds [HomeUi] from the project (STO-01, STO-06). Labels and counts come from `domain:story`
 * [StoryOverview]; this adds the hierarchy generalisation (`ED`, STO-02):
 * - 3+ levels: the current chapter (top-level unit of the last edit, else the first) and its episodes;
 * - 2 levels (`막 › 장면`): every top-level unit is an episode, no header;
 * - 1 level: the scenes themselves, no header.
 */
object HomeModel {
    /** Rows shown in `할 일 · 복선` and `최근 고친 항목`. */
    const val LIST_MAX = 5

    /**
     * The episode the right pane shows (`TwoHome`, STO-43): the `StoryStructure` right above this home on
     * the back stack (its focus unit), or null when no structure is beside home.
     */
    fun selectedKey(backStack: List<androidx.navigation3.runtime.NavKey>, projectKey: Key): Key? {
        val top = backStack.lastOrNull() as? StoryStructure ?: return null
        val below = backStack.getOrNull(backStack.lastIndex - 1) as? io.github.lenticualrstone.civilight.navigation.ProjectHome ?: return null
        return top.focusUnitKey.takeIf { below.projectKey == projectKey && top.projectKey == projectKey }
    }

    /** [fileExists]: whether a cover original is on this device; a missing one draws the initial-letter card (LIB-88). */
    fun build(
        doc: ProjectDoc,
        readOnly: Boolean,
        locked: Boolean,
        today: LocalDate,
        zone: ZoneId,
        fileExists: (String) -> Boolean = { true },
    ): HomeUi {
        val view = StoryOverview(doc, locked = locked)
        val levels = doc.project.structure.levels.size
        val target = view.resumeTarget()
        val resume = target?.let { HomeResume(it.where, it.quote, it.blockKey) }
        val (header, rows) = when {
            levels >= 3 -> {
                val chapter = view.currentChapter
                chapter?.let(view.codes::chapterHeader) to chapter?.let(view::episodesOf).orEmpty().map { episodeRow(view, it) }
            }
            levels == 2 -> null to view.chapters.map { episodeRow(view, it) }
            else -> null to view.chapters.map { sceneRow(view, it) }
        }
        val progress = progressStat(view, levels)
        val stats = listOfNotNull(
            progress,
            HomeStat(number(StructureEdit.todayChars(doc, today, zone)), HomeCopy.STAT_TODAY),
            HomeStat(number(view.characterCount), HomeCopy.STAT_CAST),
        )
        val marks = HomeMarks.build(doc, MarkState.OPEN, locked)
        return HomeUi(
            projectKey = doc.project.key,
            name = doc.project.name,
            oneLiner = doc.project.oneLiner,
            stats = stats,
            resume = resume,
            listHeader = header,
            rows = rows,
            shortcuts = shortcuts(doc),
            commandHint = CommandBar.placeholder(CommandScreen.HOME),
            readOnly = readOnly,
            facts = facts(doc, today, zone, view),
            rating = doc.project.rating.known,
            quickWrite = if (resume == null) quickWrite(doc, locked) else null,
            newScene = newScene(view, rows),
            newEpisodeAfter = rows.lastOrNull()?.key?.takeIf { levels >= 2 },
            canAddEpisode = levels >= 2,
            marks = marks.rows.take(LIST_MAX),
            openMarks = marks.chips.firstOrNull { it.state == MarkState.OPEN }?.count ?: 0,
            recent = recent(doc, locked),
            cover = ProjectCovers.cover(doc, doc.project.name, fileExists),
            coverEditable = !readOnly,
            meta = meta(view, levels, latestScene(doc, locked)?.let(view.codes::sceneRef)),
            hidden = doc.project.protections.hidden,
        )
    }

    /**
     * The 최신 scene (written so far = the 집필 선, memory rules-time 1; as the 서재 row `RowMeta.position`), or
     * null without one, or while it or a unit above it is a locked hidden unit (never leaks, STO-01).
     */
    private fun latestScene(doc: ProjectDoc, locked: Boolean): StoryUnit? {
        val scene = doc.manuscript.writingLineSceneKey?.let(doc.index::unit) ?: return null
        val hidden = scene.hidden || doc.index.ancestors(scene).any { it.hidden }
        return scene.takeUnless { hidden && locked }
    }

    /**
     * `<episode level> <n>개 · 최신 <scene ref>`; parts without a value drop out (no format word, 2026-11-30). Episodes counted: 3+ levels every episode of every chapter, else the
     * top-level units (2 levels: episodes; 1 level: scenes).
     */
    private fun meta(view: StoryOverview, levels: Int, latest: String?): String {
        val names = view.doc.project.structure.levels
        val units = if (levels >= 3) view.chapters.flatMap(view::episodesOf) else view.chapters
        val levelName = if (levels >= 2) names[levels - 2] else names.firstOrNull()
        return listOfNotNull(
            levelName?.takeIf { units.isNotEmpty() }?.let { HomeCopy.metaCount(it, units.size) },
            latest?.let(HomeCopy::metaLatest),
        ).joinToString(HomeCopy.META_SEPARATOR)
    }

    /**
     * The `바로 가기` rows (2026-11-30): 인물 · 세계 · 연표 · 지도 · 캔버스 · 갤러리 · 페이지 · 점검 센터 · 설정.
     * `스토리` and `할 일 · 복선` have their own sections; `연표` is left out in `시간 없이` (WLD-29). `페이지` is not in
     * the 11-30 list but stays: home is the only way into the page list (CNV-14).
     */
    fun shortcuts(doc: ProjectDoc): List<HomeShortcut> =
        DASHBOARD_SHORTCUTS.filterNot { it == HomeShortcut.TIMELINE && doc.project.worldTime.mode.known == WorldTimeMode.NONE }

    private val DASHBOARD_SHORTCUTS = listOf(
        HomeShortcut.CAST, HomeShortcut.WORLD, HomeShortcut.TIMELINE, HomeShortcut.MAP,
        HomeShortcut.CANVAS, HomeShortcut.GALLERY, HomeShortcut.PAGES, HomeShortcut.CHECKS, HomeShortcut.SETTINGS,
    )

    /** `등급 · 구조 · 시간 · 오늘 쓴 글자 · 인물`. */
    fun facts(doc: ProjectDoc, today: LocalDate, zone: ZoneId, view: StoryOverview = StoryOverview(doc)): List<HomeFact> {
        val p = doc.project
        return listOf(
            HomeFact(HomeFactId.RATING, HomeCopy.FACT_RATING, RatingLabels.badge(p.rating)),
            HomeFact(HomeFactId.STRUCTURE, HomeCopy.FACT_STRUCTURE, p.structure.levels.joinToString(" › ")),
            HomeFact(HomeFactId.TIME, HomeCopy.FACT_TIME, timeLine(doc)),
            HomeFact(HomeFactId.TODAY, HomeCopy.STAT_TODAY, number(StructureEdit.todayChars(doc, today, zone))),
            HomeFact(HomeFactId.CAST, HomeCopy.STAT_CAST, number(view.characterCount)),
        )
    }

    /** `연도만 · 1200년`, `세계 달력`, `시간 없이`. */
    fun timeLine(doc: ProjectDoc): String {
        val time = doc.project.worldTime
        return when (time.mode.known) {
            WorldTimeMode.NONE -> HomeCopy.TIME_NONE
            WorldTimeMode.CALENDAR -> HomeCopy.TIME_CALENDAR
            else -> listOfNotNull(HomeCopy.TIME_YEAR, time.storyStartYear?.let { "${it}년" }).joinToString(HomeCopy.META_SEPARATOR)
        }
    }

    /**
     * `바로 쓰기`: the first scene down the first unit of every level, or null without a scene. While hidden items
     * are [locked], a hidden scene (or one under a hidden unit) is named `숨긴 씬`, never by its title (rule 19).
     */
    fun quickWrite(doc: ProjectDoc, locked: Boolean = false): HomeQuickWrite? {
        val scene = HomeStartModel.firstScene(doc) ?: return null
        val line = StartBlock.quickWriteLine(doc, locked) ?: return null
        return HomeQuickWrite(line, scene)
    }

    /**
     * `+ 씬` (STO-05 insertion point, as `새 씬` on 스토리): after the last scene of the episode being written,
     * else of the last episode listed; in a 1-level structure at the top level after the last scene.
     */
    fun newScene(view: StoryOverview, rows: List<HomeRow>): HomeNewScene? {
        val doc = view.doc
        val episodeLevel = doc.project.structure.episodeLevel
            ?: return HomeNewScene(null, doc.index.children(null).lastOrNull { doc.liveness.isUnitLive(it.key) }?.key)
        val episode = view.currentSceneKey?.let { view.codes.episodeOf(it) }
            ?: rows.lastOrNull()?.key?.let(doc.index::unit)?.takeIf { it.level == episodeLevel }
            ?: return null
        return HomeNewScene(episode.key, view.scenesOf(episode).lastOrNull()?.key)
    }

    /**
     * `최근 고친 항목`: live characters, terms and places by their last edit (the item's own `updatedAt` or its
     * newest field change record), newest first, at most [LIST_MAX].
     * Hidden ones are left out while hidden items are locked (rule 19).
     */
    fun recent(doc: ProjectDoc, locked: Boolean): List<HomeRecent> {
        // A field value is written as a change record, not on the item: its last edit is the newer of the two.
        val lastFieldEdit = HashMap<Key, Long>()
        doc.changes.records.forEach { r ->
            val target = r.target as? io.github.lenticualrstone.civilight.model.change.ChangeTarget.Field ?: return@forEach
            if (r.deletedAt == null) lastFieldEdit.merge(target.entityKey, r.updatedAt, ::maxOf)
        }
        fun at(key: Key, own: Long) = maxOf(own, lastFieldEdit[key] ?: 0L)
        fun shown(hidden: Boolean, deleted: Long?, at: Long) = deleted == null && at > 0L && !(hidden && locked)
        val all = buildList {
            doc.cast.characters.filter { shown(it.hidden, it.deletedAt, at(it.key, it.updatedAt)) }
                .forEach { add(at(it.key, it.updatedAt) to HomeRecent(HomeRecentKind.CHARACTER, it.key, it.name)) }
            doc.world.terms.filter { shown(it.hidden, it.deletedAt, at(it.key, it.updatedAt)) }
                .forEach { add(at(it.key, it.updatedAt) to HomeRecent(HomeRecentKind.TERM, it.key, it.name)) }
            doc.world.places.filter { shown(it.hidden, it.deletedAt, at(it.key, it.updatedAt)) }
                .forEach { add(at(it.key, it.updatedAt) to HomeRecent(HomeRecentKind.PLACE, it.key, it.name)) }
        }
        return all.sortedByDescending { it.first }.take(LIST_MAX).map { it.second }
    }

    /** The grid lines: three to a line, `설정` alone on the last one (GAL-03 "`설정` keeps its own row"). */
    fun shortcutRows(shortcuts: List<HomeShortcut>): List<List<HomeShortcut>> {
        val (last, rest) = shortcuts.partition { it == HomeShortcut.SETTINGS }
        return rest.chunked(3) + listOfNotNull(last.firstOrNull()?.let { listOf(it) })
    }

    /** `7/10` · `1장 에피소드` (3+ levels); `k/n` · `<episode level name>` (2) or `<scene level name>` (1), `ED`. */
    private fun progressStat(view: StoryOverview, levels: Int): HomeStat? {
        if (levels >= 3) return view.chapterStat()?.let { (value, label) -> HomeStat(value, label) }
        val names = view.doc.project.structure.levels
        val units = view.chapters
        if (units.isEmpty()) return null
        // An episode or scene marked `완료` counts even before it has content (as chapter progress does, STO-06 `ED`).
        val written = units.count(view::countsAsWritten)
        return HomeStat("$written/${units.size}", names.first())
    }

    private fun episodeRow(view: StoryOverview, episode: StoryUnit): HomeRow {
        val row = view.homeRow(episode)
        val current = view.currentSceneKey?.let { view.doc.index.unit(it) }?.let(view.codes::episodeOf)?.key == episode.key
        return HomeRow(row.key, row.code, row.title, row.status, current, row.status.startsWith(SceneStatus.WRITING.word))
    }

    /** A 1-level project lists its scenes: `씬 3 | 꺼진 등불 | 쓰는 중`; a locked hidden scene reads `숨긴 씬`. */
    private fun sceneRow(view: StoryOverview, scene: StoryUnit): HomeRow {
        val row = view.sceneRow(scene)
        val code = view.codes.sceneLabel(scene)
        val title = row.label.removePrefix("$code · ").let { if (it == StoryCopy.UNTITLED && scene.title == null) HomeCopy.NO_TITLE else it }
        return HomeRow(scene.key, code, title, row.status.word, row.current, row.status == SceneStatus.WRITING, hiddenTag = row.hiddenTag, masked = view.locked && scene.hidden)
    }

    /** `1,240`. */
    fun number(n: Int): String = String.format(Locale.ROOT, "%,d", n)
}
