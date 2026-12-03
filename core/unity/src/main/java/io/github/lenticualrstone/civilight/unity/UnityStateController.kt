package io.github.lenticualrstone.civilight.unity

import io.github.lenticualrstone.civilight.model.project.BiomeTune

/**
 * The 3D state Kotlin wants Unity to show (hero biome, grid slots, backdrop), kept on the Kotlin side so nothing
 * is lost before Unity's `CivilightHost` exists: until Unity reports `OnReady` commands are only remembered, and on
 * ready (or a player restart) the latest state is sent again. Redundant sends are skipped (grid rects within a
 * tolerance, identical backdrops), which keeps `onGloballyPositioned` from flooding the bridge while swiping.
 *
 * Tunes (`docs/spec/biome-tune.md`): the hero and each grid slot carry the stored tune of the image they show. While
 * the picker's `고급` sliders move, [previewTune] lays a live tune over a target; it wins over the stored one (so a
 * layout pass that re-reports the slot does not undo it) until [endPreview] puts the stored tune back.
 *
 * Plain Kotlin with an injected [send] so it is unit-tested without Android. Thread-safe: Unity's `OnReady`
 * arrives on Unity's thread, everything else on the main thread.
 */
class UnityStateController(private val send: (String) -> Unit) {
    private val lock = Any()

    private var ready = false
    private var hero: String? = null
    private var heroTune: BiomeTune? = null
    private val grid = LinkedHashMap<String, GridSlotDto>()

    /** Live tunes by target (`"hero"` or a slot id); an empty tune here means "preview the prototype look". */
    private val previews = HashMap<String, BiomeTune>()
    private var background: BackgroundDto? = null
    private val pendingSnapshots = LinkedHashMap<String, String>()
    private var paused = false

    val isReady: Boolean get() = synchronized(lock) { ready }

    /** Hero, grid slots or a backdrop is wanted (Unity is, or will be once ready, drawing something). */
    val hasContent: Boolean
        get() = synchronized(lock) { hero != null || grid.isNotEmpty() || background != null }

    val mode: UnityRenderMode
        get() = synchronized(lock) {
            when {
                hero != null -> UnityRenderMode.HERO
                grid.isNotEmpty() -> UnityRenderMode.GRID
                else -> UnityRenderMode.IDLE
            }
        }

    /** Unity's `CivilightHost` started: replay everything. */
    fun onReady(): Unit = synchronized(lock) {
        ready = true
        replayLocked()
    }

    /** The player is gone (destroyed); commands are remembered again until the next `OnReady`. */
    fun onPlayerGone(): Unit = synchronized(lock) { ready = false }

    fun showHero(biomeId: String, tune: BiomeTune? = null): Unit = synchronized(lock) {
        val stored = tune?.orNull()
        if (hero == biomeId && grid.isEmpty()) {
            // Same scene: a changed tune is applied live, never by reloading the hero.
            if (heroTune == stored) return@synchronized
            heroTune = stored
            if (ready && UnityTargets.HERO !in previews) send(UnityBridgeProtocol.setTune(UnityTargets.HERO, stored))
            return@synchronized
        }
        hero = biomeId
        heroTune = stored
        grid.clear()
        if (ready) send(UnityBridgeProtocol.setHero(biomeId, shownHeroTune()))
    }

    /** Only the hero goes; grid slots and the backdrop stay. */
    fun clearHero(biomeId: String? = null): Unit = synchronized(lock) {
        if (hero == null || (biomeId != null && hero != biomeId)) return@synchronized
        hero = null
        heroTune = null
        if (ready) send(UnityBridgeProtocol.clearHero())
    }

    /**
     * Adds or moves a grid slot. Skipped when the slot is already there within [tolerance] (a viewport fraction,
     * e.g. 0.5 px / root size), so a layout pass that changed nothing sends nothing.
     */
    fun upsertGridSlot(slot: GridSlotDto, tolerance: Float = 0f): Unit = synchronized(lock) {
        val old = grid[slot.slotId]
        if (slot.sameAs(old, tolerance) && hero == null) return@synchronized
        hero = null
        heroTune = null
        grid[slot.slotId] = slot
        if (!ready) return@synchronized
        send(UnityBridgeProtocol.setGridSlots(shownSlots()))
        // A slot that keeps its scene but changes its stored tune also gets an explicit setTune: a tune that went
        // back to empty is left out of the slot JSON, and must still reset the scene.
        if (old != null && old.biomeId == slot.biomeId && old.tune != slot.tune && slot.slotId !in previews) {
            send(UnityBridgeProtocol.setTune(slot.slotId, slot.tune))
        }
    }

    fun removeGridSlot(slotId: String): Unit = synchronized(lock) {
        if (grid.remove(slotId) == null) return@synchronized
        if (ready) send(UnityBridgeProtocol.setGridSlots(shownSlots()))
    }

    /**
     * Lays the live [tune] over [target] (`"hero"` or a slot id) and sends `setTune`; nothing is reloaded. Kept until
     * [endPreview], also for a target that is not on screen yet. The same tune twice sends nothing.
     */
    fun previewTune(target: String, tune: BiomeTune): Unit = synchronized(lock) {
        if (previews[target] == tune) return@synchronized
        previews[target] = tune
        if (ready && hasTarget(target)) send(UnityBridgeProtocol.setTune(target, tune))
    }

    /** Ends the live tune of [target]: what it shows goes back to its stored tune. */
    fun endPreview(target: String): Unit = synchronized(lock) {
        val shown = previews.remove(target) ?: return@synchronized
        val stored = storedTune(target)
        if (ready && hasTarget(target) && shown.orNull() != stored) send(UnityBridgeProtocol.setTune(target, stored))
    }

    fun setBackground(bg: BackgroundDto): Unit = synchronized(lock) {
        if (bg.sameAs(background)) return@synchronized
        background = bg
        if (ready) send(UnityBridgeProtocol.setBackground(bg))
    }

    fun clearBackground(): Unit = synchronized(lock) {
        if (background == null) return@synchronized
        background = null
        if (ready) send(UnityBridgeProtocol.clearBackground())
    }

    /** Everything off: Unity stops rendering. */
    fun clearAll(): Unit = synchronized(lock) {
        val had = hero != null || grid.isNotEmpty() || background != null
        hero = null
        heroTune = null
        grid.clear()
        background = null
        if (ready && had) send(UnityBridgeProtocol.clear())
    }

    fun setPaused(value: Boolean): Unit = synchronized(lock) {
        paused = value
        if (ready) send(UnityBridgeProtocol.setPaused(value))
    }

    fun requestSnapshot(biomeId: String, outputPath: String, size: Int, tune: BiomeTune? = null): Unit = synchronized(lock) {
        val payload = UnityBridgeProtocol.requestSnapshot(biomeId, outputPath, size, tune)
        if (ready) {
            send(payload)
        } else {
            pendingSnapshots[outputPath] = payload
        }
    }

    /** Pointer input only makes sense for what is on screen now; it is never queued. */
    fun sendTransient(payload: String): Unit = synchronized(lock) {
        if (ready) send(payload)
    }

    private fun hasTarget(target: String): Boolean =
        if (target == UnityTargets.HERO) hero != null else grid.containsKey(target)

    private fun storedTune(target: String): BiomeTune? =
        if (target == UnityTargets.HERO) heroTune else grid[target]?.tune

    private fun shownHeroTune(): BiomeTune? {
        val live = previews[UnityTargets.HERO]
        return if (live == null) heroTune else live.orNull()
    }

    /** The slots as Unity should draw them: a live tune replaces the stored one. */
    private fun shownSlots(): List<GridSlotDto> = grid.values.map { slot ->
        val live = previews[slot.slotId]
        if (live == null) slot else slot.copy(tune = live.orNull())
    }

    private fun replayLocked() {
        send(UnityBridgeProtocol.clear())
        send(UnityBridgeProtocol.setPaused(paused))
        background?.let { send(UnityBridgeProtocol.setBackground(it)) }
        val h = hero
        if (h != null) {
            send(UnityBridgeProtocol.setHero(h, shownHeroTune()))
        } else if (grid.isNotEmpty()) {
            send(UnityBridgeProtocol.setGridSlots(shownSlots()))
        }
        pendingSnapshots.values.forEach(send)
        pendingSnapshots.clear()
    }
}
