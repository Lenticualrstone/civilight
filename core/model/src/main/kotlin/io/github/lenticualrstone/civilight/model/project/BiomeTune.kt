package io.github.lenticualrstone.civilight.model.project

import io.github.lenticualrstone.civilight.model.HasExt
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject

/**
 * (0.10.1) The `고급` options of one picked 3D block (`docs/spec/biome-tune.md`), stored on the image choice
 * ([io.github.lenticualrstone.civilight.model.asset.ImageUse.tune]) so the same biome can look different in two places.
 *
 * Only what the user changed is kept: [params] holds changed keys only (booleans as 0 / 1), and a null colour means
 * the scene's own. An empty tune is the prototype look and is never stored (the field is left out).
 */
@Serializable
data class BiomeTune(
    val params: Map<String, Double> = emptyMap(),
    /** `#RRGGBB` (sRGB) water body tint, or null. */
    val water: String? = null,
    /** `#RRGGBB` light filter (white = unchanged), or null. */
    val light: String? = null,
    /** `#RRGGBB` sky colour, or null. */
    val sky: String? = null,
    override val ext: JsonObject? = null,
) : HasExt {
    /** Nothing changed (and nothing a newer version wrote is carried in [ext]). */
    val isEmpty: Boolean get() = params.isEmpty() && water == null && light == null && sky == null && ext == null

    /** This tune, or null when it changes nothing (what is stored and sent). */
    fun orNull(): BiomeTune? = takeUnless { isEmpty }
}
