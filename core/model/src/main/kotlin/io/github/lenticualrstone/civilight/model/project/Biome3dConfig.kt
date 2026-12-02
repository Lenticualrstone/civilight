@file:OptIn(ExperimentalSerializationApi::class)

package io.github.lenticualrstone.civilight.model.project

import io.github.lenticualrstone.civilight.model.HasExt
import kotlinx.serialization.ExperimentalSerializationApi
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject

/**
 * (0.10.0) Optional 3D landscape block configuration attached to a [Project] or
 * [io.github.lenticualrstone.civilight.model.world.Place].
 *
 * Omitted from JSON when null (no `@EncodeDefault`), preserving byte-identical round-trip
 * compatibility with format 1.0 / 1.1 readers (`minReaderVersion = "1.0"`).
 */
@Serializable
data class Biome3dConfig(
    /** Biome id from the 32-biome catalog (e.g. `"coast"`, `"cave"`, `"basalt"`). */
    val biomeKey: String,
    /** Optional placement seed override (null = derived deterministically from entity key). */
    val seed: Int? = null,
    /** Optional palette hex overrides keyed by biome palette slot. */
    val palette: Map<String, String> = emptyMap(),
    /** Optional time-of-day preset (`"dawn"`, `"day"`, `"dusk"`, `"night"`). */
    val timeOfDay: String? = null,
    override val ext: JsonObject? = null,
) : HasExt
