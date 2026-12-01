package io.github.lenticualrstone.civilight.scene3d.scene

import io.github.lenticualrstone.civilight.scene3d.camera.CameraMatrices
import io.github.lenticualrstone.civilight.scene3d.math.Mat4

/** One pointer event on a 3D view, in view pixels (y down) with the view size. Delivered on the render thread. */
data class PointerSample(
    val id: Int,
    val action: Action,
    val x: Double,
    val y: Double,
    val width: Double,
    val height: Double,
    val timeMs: Long,
) {
    enum class Action { DOWN, MOVE, UP, CANCEL }

    val ndcX: Double get() = (x / width) * 2 - 1
    val ndcY: Double get() = 1 - (y / height) * 2

    /** World-space ray (origin, end at the far plane) under the pointer — the web `transformPoint(invViewProj, [x, y, 0|1])`. */
    fun ray(camera: CameraMatrices): Pair<DoubleArray, DoubleArray> =
        Mat4.transformPoint(camera.invViewProj, doubleArrayOf(ndcX, ndcY, 0.0)) to
            Mat4.transformPoint(camera.invViewProj, doubleArrayOf(ndcX, ndcY, 1.0))
}
