package io.github.lenticualrstone.civilight.feature.world.list

import io.github.lenticualrstone.civilight.designsystem.component.CreateCard
import io.github.lenticualrstone.civilight.domain.world.item.NewWorldItem
import io.github.lenticualrstone.civilight.domain.world.item.WorldCreate
import io.github.lenticualrstone.civilight.feature.world.common.WorldCreateCards
import androidx.lifecycle.viewModelScope
import io.github.lenticualrstone.civilight.domain.actions.TagActions
import io.github.lenticualrstone.civilight.domain.actions.TagCreate
import io.github.lenticualrstone.civilight.domain.world.item.CreateResult
import io.github.lenticualrstone.civilight.domain.world.item.WorldItems
import io.github.lenticualrstone.civilight.domain.world.item.WorldKind
import io.github.lenticualrstone.civilight.domain.world.term.TermAccess
import io.github.lenticualrstone.civilight.feature.world.WorldCopy
import io.github.lenticualrstone.civilight.feature.world.common.TermIndexes
import io.github.lenticualrstone.civilight.feature.world.common.WorldEnv
import io.github.lenticualrstone.civilight.feature.world.common.WorldViewModel
import io.github.lenticualrstone.civilight.feature.world.time.EventDraft
import io.github.lenticualrstone.civilight.feature.world.time.EventForms
import io.github.lenticualrstone.civilight.feature.world.time.EventSave
import io.github.lenticualrstone.civilight.model.Key
import io.github.lenticualrstone.civilight.model.cast.TagScope
import io.github.lenticualrstone.civilight.navigation.WorldTab
import io.github.lenticualrstone.civilight.ui.project.EditResult
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.flowOn
import kotlinx.coroutines.flow.mapLatest
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch

/**
 * The 세계관 list (WLD-01 … WLD-04, WLD-11 create) and (0.9.3) the 지도 › 장소 list. [placesOnly]: the place list,
 * always on `PLACES` and never reading or writing the remembered 세계관 tab. [explicit]: [routeTab] was picked on
 * the tab row and wins over the remembered tab.
 */
@OptIn(ExperimentalCoroutinesApi::class)
class WorldListViewModel(
    projectKey: Key,
    private val routeTab: WorldTab,
    env: WorldEnv,
    private val explicit: Boolean = false,
    private val placesOnly: Boolean = false,
) : WorldViewModel(projectKey, env) {
    private val indexHandle = TermIndexes.acquire(projectKey, env.appScope)

    /** The shown tab; null until the project's remembered tab is known. */
    private val tabState = MutableStateFlow<WorldTab?>(null)

    /** (0.9.3) 설정집 `목록 · 카테고리별` and the category chip; on screen only (not remembered). */
    private val termViewState = MutableStateFlow(TermView())
    val termView: StateFlow<TermView> = termViewState

    val ui: StateFlow<WorldListUi?> = combine(doc.filterNotNull(), tabState.filterNotNull(), indexHandle.index, hiddenOpen, termViewState) { d, t, i, h, v ->
        Inputs(d, t, i, h, v)
    }
        .mapLatest { WorldListState.build(it.doc, it.tab, it.index, it.hiddenOpen, it.termView) }
        .flowOn(Dispatchers.Default)
        .stateIn(viewModelScope, SharingStarted.Eagerly, null)

    private data class Inputs(
        val doc: io.github.lenticualrstone.civilight.model.doc.ProjectDoc,
        val tab: WorldTab,
        val index: io.github.lenticualrstone.civilight.domain.world.term.CandidateIndex,
        val hiddenOpen: Boolean,
        val termView: TermView,
    )

    init {
        viewModelScope.launch {
            val first = doc.filterNotNull().first()
            tabState.value = if (placesOnly) WorldTab.PLACES else WorldTabs.initial(routeTab, first.app.view.worldTab, explicit)
        }
        viewModelScope.launch {
            combine(doc.filterNotNull(), hiddenOpen) { d, h -> d to h }.collect { (d, h) -> indexHandle.submit(d, TermAccess(h)) }
        }
    }

    /** Shows [tab] and remembers it for the project (`_app/`, also in the read-only example). */
    fun selectTab(tab: WorldTab) {
        // (0.9.3) The place list stays on its one tab; only 세계관's own tabs are shown and remembered.
        if (placesOnly || tab !in WorldTabs.shown) return
        tabState.value = tab
        viewModelScope.launch {
            updateApp { app -> if (app.view.worldTab == tab.name) app else app.copy(view = app.view.copy(worldTab = tab.name)) }
        }
    }

    /** (0.9.3) `목록 · 카테고리별` on 설정집. */
    fun setGrouped(grouped: Boolean) {
        termViewState.value = termViewState.value.copy(grouped = grouped)
    }

    /** (0.9.3) The category chip: one at a time, null = `전체`. */
    fun setCategoryFilter(categoryKey: Key?) {
        termViewState.value = termViewState.value.copy(categoryKey = categoryKey)
    }

    /**
     * `만들기` (WLD-11): a new term, place or faction with [name] and optional [description]; returns
     * its key, or null when nothing was made (empty name, read-only project).
     */
    suspend fun create(kind: WorldKind, name: String, description: String): Key? {
        var created: Key? = null
        val ctx = editContext()
        val result = apply(WorldCopy.createLabel(kind)) { d ->
            val r = when (kind) {
                WorldKind.TERM -> WorldItems.createTerm(d, name, ctx, description)
                WorldKind.PLACE -> WorldItems.createPlace(d, name, ctx, description)
                WorldKind.FACTION -> WorldItems.createFaction(d, name, ctx, description)
            }
            when (r) {
                is CreateResult.Created -> r.doc.also { created = r.key }
                CreateResult.EmptyName -> d
            }
        }
        return if (result == EditResult.APPLIED) created else null
    }

    /**
     * (0.2.0, U-15, WLD-70; extended 0.7.4) `만들기` / `만들고 열기` of the create card: one edit and one undo
     * step through `domain:world` [WorldCreate]; returns the new key, or null when nothing was made.
     */
    suspend fun createInPlace(kind: WorldKind, item: NewWorldItem): Key? {
        var created: Key? = null
        val ctx = editContext()
        val label = if (kind == WorldKind.FACTION && item.factionKind == io.github.lenticualrstone.civilight.model.world.FactionKind.NATION) {
            WorldCopy.CREATE_NATION
        } else {
            CreateCard.title(WorldCreateCards.createKind(kind))
        }
        val result = apply(label) { d ->
            when (val r = WorldCreate.create(d, kind, item, ctx)) {
                is CreateResult.Created -> r.doc.also { created = r.key }
                CreateResult.EmptyName -> d
            }
        }
        return if (result == EditResult.APPLIED) created else null
    }

    /** (0.7.4) Creates a timeline event directly from the unified world creation sheet. */
    suspend fun createEvent(draft: EventDraft): Key? {
        var created: Key? = null
        val ctx = editContext()
        val result = apply(WorldCopy.CREATE_EVENT) { d ->
            when (val r = EventForms.save(d, draft, eventKey = null, ctx)) {
                is EventSave.Saved -> r.doc.also { created = r.eventKey }
                EventSave.Invalid -> d
            }
        }
        return if (result == EditResult.APPLIED) created else null
    }

    /** (0.7.4) Inline `+ 새 태그` inside the world creation sheet. */
    suspend fun createTag(name: String, scope: TagScope, everywhere: Boolean = false): TagCreate {
        var outcome: TagCreate = TagCreate.Blank
        val actx = actionContext()
        apply(WorldCopy.NEW_TAG) { d ->
            when (val r = TagActions.createFor(d, name, null, scope, actx, everywhere)) {
                is TagCreate.Created -> r.doc.also { outcome = r }
                else -> d.also { outcome = r }
            }
        }
        return outcome
    }

    override fun onCleared() {
        indexHandle.release()
        super.onCleared()
    }
}
