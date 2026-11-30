package io.github.lenticualrstone.civilight.feature.story.home

import io.github.lenticualrstone.civilight.model.Key
import io.github.lenticualrstone.civilight.model.doc.ProjectDoc

/**
 * The `바로 쓰기` target on home. (2026-11-30) The `시작해 볼 것` checklist (LIB-13) is gone from home: it was a
 * learn-the-app task list. `바로 쓰기` stays while there is nothing to resume ([HomeModel.quickWrite]); the
 * stored `startChecklist.dismissed` flag is kept in the app state so older files still decode.
 */
object HomeStartModel {
    /** The first scene down the first live unit of every level (the `바로 쓰기` target). */
    fun firstScene(doc: ProjectDoc): Key? {
        var parent: Key? = null
        var last: Key? = null
        while (true) {
            val next = doc.index.children(parent).filter { doc.liveness.isLive(it) }.minByOrNull { it.order } ?: break
            last = next.key.takeIf { next.level == doc.project.structure.sceneLevel }
            parent = next.key
        }
        return last
    }
}
