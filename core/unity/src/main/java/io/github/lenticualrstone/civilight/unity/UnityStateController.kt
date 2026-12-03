package io.github.lenticualrstone.civilight.unity

/**
 * The 3D state Kotlin wants Unity to show (hero biome, grid slots, backdrop), kept on the Kotlin side so nothing
 * is lost before Unity's `CivilightHost` exists: until Unity reports `OnReady` commands are only remembered, and on
 * ready (or a player restart) the latest state is sent again. Redundant sends are skipped (grid rects within a
 * tolerance, identical backdrops), which keeps `onGloballyPositioned` from flooding the bridge while swiping.
 *
 * Plain Kotlin with an injected [send] so it is unit-tested without Android. Thread-safe: Unity's `OnReady`
 * arrives on Unity's thread, everything else on the main thread.
 */
class UnityStateController(private val send: (String) -> Unit) {
    private val lock = Any()

    private var ready = false
    private var hero: String? = null
    private val grid = LinkedHashMap<String, GridSlotDto>()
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

    fun showHero(biomeId: String): Unit = synchronized(lock) {
        if (hero == biomeId && grid.isEmpty()) return@synchronized
        hero = biomeId
        grid.clear()
        if (ready) send(UnityBridgeProtocol.setHero(biomeId))
    }

    /** Only the hero goes; grid slots and the backdrop stay. */
    fun clearHero(biomeId: String? = null): Unit = synchronized(lock) {
        if (hero == null || (biomeId != null && hero != biomeId)) return@synchronized
        hero = null
        if (ready) send(UnityBridgeProtocol.clearHero())
    }

    /**
     * Adds or moves a grid slot. Skipped when the slot is already there within [tolerance] (a viewport fraction,
     * e.g. 0.5 px / root size), so a layout pass that changed nothing sends nothing.
     */
    fun upsertGridSlot(slot: GridSlotDto, tolerance: Float = 0f): Unit = synchronized(lock) {
        if (slot.sameAs(grid[slot.slotId], tolerance) && hero == null) return@synchronized
        hero = null
        grid[slot.slotId] = slot
        if (ready) send(UnityBridgeProtocol.setGridSlots(grid.values.toList()))
    }

    fun removeGridSlot(slotId: String): Unit = synchronized(lock) {
        if (grid.remove(slotId) == null) return@synchronized
        if (ready) send(UnityBridgeProtocol.setGridSlots(grid.values.toList()))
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
        grid.clear()
        background = null
        if (ready && had) send(UnityBridgeProtocol.clear())
    }

    fun setPaused(value: Boolean): Unit = synchronized(lock) {
        paused = value
        if (ready) send(UnityBridgeProtocol.setPaused(value))
    }

    fun requestSnapshot(biomeId: String, outputPath: String, size: Int): Unit = synchronized(lock) {
        val payload = UnityBridgeProtocol.requestSnapshot(biomeId, outputPath, size)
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

    private fun replayLocked() {
        send(UnityBridgeProtocol.clear())
        send(UnityBridgeProtocol.setPaused(paused))
        background?.let { send(UnityBridgeProtocol.setBackground(it)) }
        val h = hero
        if (h != null) {
            send(UnityBridgeProtocol.setHero(h))
        } else if (grid.isNotEmpty()) {
            send(UnityBridgeProtocol.setGridSlots(grid.values.toList()))
        }
        pendingSnapshots.values.forEach(send)
        pendingSnapshots.clear()
    }
}
