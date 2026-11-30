package io.github.lenticualrstone.civilight.feature.story.home

import androidx.lifecycle.viewModelScope
import io.github.lenticualrstone.civilight.domain.library.newproject.FirstScene
import io.github.lenticualrstone.civilight.feature.story.common.StoryServices
import io.github.lenticualrstone.civilight.feature.story.common.StoryViewModel
import io.github.lenticualrstone.civilight.model.Key
import io.github.lenticualrstone.civilight.model.nfc
import io.github.lenticualrstone.civilight.ui.project.ProjectLoad
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.filterIsInstance
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.flowOn
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch

/**
 * 프로젝트 홈 (STO-01; 2026-11-30 dashboard): the derived [HomeUi], rebuilt when the project or the
 * hidden-item lock changes.
 *
 * On the first load a project made with the former format `설정만` (no unit, no episode file) gets its first
 * chain down to one scene ([FirstScene]), with no undo step, so `+ 씬` and `바로 쓰기` work. A read-only
 * project is left as it is.
 */
class HomeViewModel(projectKey: Key, services: StoryServices) : StoryViewModel(projectKey, services) {
    init {
        viewModelScope.launch {
            val ready = state.filterIsInstance<ProjectLoad.Ready>().first()
            if (!ready.readOnly && FirstScene.needed(ready.doc)) {
                val ctx = services.actionContext()
                updateWithoutUndo { FirstScene.ensure(it, ctx.now, ctx.device, ctx.newKey) }
            }
        }
    }

    val ui: StateFlow<HomeUi?> = combine(state, services.unlock) { load, unlock ->
        (load as? ProjectLoad.Ready)?.let {
            HomeModel.build(it.doc, it.readOnly, itemsLocked(unlock), services.clock.today(), services.clock.zone, services.blobExists)
        }
    }
        .flowOn(Dispatchers.Default)
        .stateIn(viewModelScope, SharingStarted.Eagerly, null)

    /**
     * `한 줄 소개` edited in place: one undo step; blank clears it. Runs on the app scope with its own session (as
     * the delete undo does), so a draft saved while the screen closes (back, fold) is still written.
     */
    fun setOneLiner(raw: String): Job {
        val clean = raw.trim().nfc().ifEmpty { null }
        val ctx = services.actionContext()
        val sessions = services.projects
        val key = projectKey
        return services.appScope.launch(Dispatchers.Default) {
            val store = sessions.acquire(key)
            try {
                if (!store.readOnly) {
                    store.update(HomeCopy.ONE_LINER) { doc ->
                        if (doc.project.oneLiner == clean) doc
                        else doc.copy(project = doc.project.copy(oneLiner = clean, updatedAt = ctx.now, updatedBy = ctx.device))
                    }
                }
            } finally {
                sessions.release(key)
            }
        }
    }
}
