package io.github.lenticualrstone.civilight.unity

/**
 * Turns the hero box's raw pointer samples into bridge messages. Unity decides everything (the biome gets the press first,
 * the camera orbits and pinches with what the biome did not take, taps are timed there), so this only streams.
 *
 * Move and up of a pointer that never had a down (or was already released) are dropped; a move that did not change the
 * position is not sent. [cancelAll] releases whatever is still down (the hero left the screen or the gesture was taken).
 */
internal class HeroPointerStreamer(private val send: (String) -> Unit) {
    private class Active(var x: Float, var y: Float)

    private val active = LinkedHashMap<Int, Active>()
    private var boxW = 1f
    private var boxH = 1f
    private var density = 1f

    /** Hero box size in px and px per dp, refreshed with every event batch. */
    fun setBox(widthPx: Float, heightPx: Float, density: Float) {
        boxW = widthPx.coerceAtLeast(1f)
        boxH = heightPx.coerceAtLeast(1f)
        this.density = density.coerceAtLeast(0.1f)
    }

    val activeCount: Int get() = active.size

    fun down(id: Int, x: Float, y: Float, uptimeMs: Long) {
        active[id] = Active(x, y)
        emit(PointerPhase.DOWN, id, x, y, uptimeMs)
    }

    fun move(id: Int, x: Float, y: Float, uptimeMs: Long) {
        val a = active[id] ?: return
        if (a.x == x && a.y == y) return
        a.x = x
        a.y = y
        emit(PointerPhase.MOVE, id, x, y, uptimeMs)
    }

    fun up(id: Int, x: Float, y: Float, uptimeMs: Long) {
        if (active.remove(id) == null) return
        emit(PointerPhase.UP, id, x, y, uptimeMs)
    }

    fun cancelAll(uptimeMs: Long) {
        val ids = active.keys.toList()
        for (id in ids) {
            val a = active.remove(id) ?: continue
            emit(PointerPhase.CANCEL, id, a.x, a.y, uptimeMs)
        }
    }

    private fun emit(phase: PointerPhase, id: Int, x: Float, y: Float, uptimeMs: Long) {
        send(UnityBridgeProtocol.pointer(phase, id, x, y, boxW, boxH, density, uptimeMs))
    }
}
