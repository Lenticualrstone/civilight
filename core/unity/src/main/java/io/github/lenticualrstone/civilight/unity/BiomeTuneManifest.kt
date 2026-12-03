package io.github.lenticualrstone.civilight.unity

import android.content.Context
import io.github.lenticualrstone.civilight.model.project.BiomeTune
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import java.math.BigDecimal
import java.math.RoundingMode
import java.security.MessageDigest
import kotlin.math.roundToInt

/** One numeric (or on / off) option of a biome, as `app/src/main/assets/biome-tune.json` lists it. */
@Serializable
data class BiomeTuneParam(
    val key: String,
    val label: String = "",
    val isBool: Boolean = false,
    val min: Double = 0.0,
    val max: Double = 1.0,
    val step: Double = 0.01,
    val defaultValue: Double = 0.0,
)

/** The `고급` options one biome offers; [water] false = no water colour control. */
@Serializable
data class BiomeTuneSpec(
    val label: String = "",
    val water: Boolean = false,
    val light: Boolean = true,
    val sky: Boolean = true,
    val params: List<BiomeTuneParam> = emptyList(),
)

@Serializable
private data class BiomeTuneManifestFile(
    val version: Int = 1,
    val biomes: Map<String, BiomeTuneSpec> = emptyMap(),
)

/**
 * The read-only tune manifest (`docs/spec/biome-tune.md`). A biome that is not in it has no `고급` section.
 */
object BiomeTuneManifest {
    const val ASSET = "biome-tune.json"

    private val json = Json { ignoreUnknownKeys = true }

    @Volatile private var cached: Map<String, BiomeTuneSpec>? = null

    /** Biome id → options; empty for unreadable text. */
    fun parse(text: String): Map<String, BiomeTuneSpec> =
        runCatching { json.decodeFromString(BiomeTuneManifestFile.serializer(), text).biomes }.getOrDefault(emptyMap())

    /** The manifest shipped in the app's assets, read once. */
    fun load(context: Context): Map<String, BiomeTuneSpec> = cached ?: runCatching {
        context.applicationContext.assets.open(ASSET).bufferedReader().use { parse(it.readText()) }
    }.getOrDefault(emptyMap()).also { cached = it }
}

/** Pure tune arithmetic: slider steps, "only what changed" writes, and the snapshot hash. */
object BiomeTunes {
    /** Number of slider positions of [p] (`min … max` in `step`s), at least 1. */
    fun stepCount(p: BiomeTuneParam): Int {
        if (p.step <= 0.0 || p.max <= p.min) return 1
        return ((p.max - p.min) / p.step).roundToInt() + 1
    }

    /** The slider position nearest to [value]. */
    fun indexOf(p: BiomeTuneParam, value: Double): Int {
        if (p.step <= 0.0) return 0
        return ((value - p.min) / p.step).roundToInt().coerceIn(0, stepCount(p) - 1)
    }

    /** The value of slider position [index], rounded to the step's decimals (no 0.30000000000000004). */
    fun valueAt(p: BiomeTuneParam, index: Int): Double {
        val i = index.coerceIn(0, stepCount(p) - 1)
        val scale = maxOf(BigDecimal.valueOf(p.step).scale(), BigDecimal.valueOf(p.min).scale(), 0)
        return BigDecimal.valueOf(p.min + i * p.step).setScale(scale, RoundingMode.HALF_UP).toDouble().coerceIn(p.min, p.max)
    }

    /** The value [tune] gives [p]: the changed one, else the scene default. */
    fun value(tune: BiomeTune, p: BiomeTuneParam): Double = tune.params[p.key] ?: p.defaultValue

    /** [tune] with [p] at slider position [index]; a value back at the default is dropped again. */
    fun withIndex(tune: BiomeTune, p: BiomeTuneParam, index: Int): BiomeTune =
        if (index == indexOf(p, p.defaultValue)) tune.copy(params = tune.params - p.key)
        else tune.copy(params = tune.params + (p.key to valueAt(p, index)))

    /** [tune] with the on / off option [p] set; the default state is dropped again. */
    fun withBool(tune: BiomeTune, p: BiomeTuneParam, on: Boolean): BiomeTune {
        val v = if (on) 1.0 else 0.0
        return if (on == (p.defaultValue >= 0.5)) tune.copy(params = tune.params - p.key) else tune.copy(params = tune.params + (p.key to v))
    }

    /** [tune] limited to what [spec] offers (unknown keys and a water colour without water go). */
    fun fit(tune: BiomeTune, spec: BiomeTuneSpec?): BiomeTune {
        if (spec == null) return BiomeTune()
        val keys = spec.params.mapTo(HashSet()) { it.key }
        return tune.copy(
            params = tune.params.filterKeys { it in keys },
            water = tune.water.takeIf { spec.water },
            light = tune.light.takeIf { spec.light },
            sky = tune.sky.takeIf { spec.sky },
        )
    }

    /** Stable text of a tune: sorted keys, plain numbers, upper-case colours. */
    fun canonical(tune: BiomeTune): String = buildString {
        tune.params.toSortedMap().forEach { (k, v) ->
            append(k).append('=').append(BigDecimal.valueOf(v).stripTrailingZeros().toPlainString()).append(';')
        }
        append("|w:").append(tune.water?.uppercase().orEmpty())
        append("|l:").append(tune.light?.uppercase().orEmpty())
        append("|s:").append(tune.sky?.uppercase().orEmpty())
    }

    /** Short hash for the snapshot file name (8 hex of SHA-256); null for an empty tune. */
    fun hash(tune: BiomeTune?): String? {
        if (tune == null || tune.isEmpty) return null
        val digest = MessageDigest.getInstance("SHA-256").digest(canonical(tune).toByteArray(Charsets.UTF_8))
        return digest.take(4).joinToString("") { "%02x".format(it) }
    }

    /** Snapshot cache file name: `<biomeId>.png`, or `<biomeId>-<hash>.png` for a tuned image. */
    fun snapshotName(biomeId: String, tune: BiomeTune?): String = hash(tune)?.let { "$biomeId-$it.png" } ?: "$biomeId.png"
}

/** Bridge targets of `setTune`. */
object UnityTargets {
    const val HERO = "hero"

    /** The library shelf's grid slot of a project. */
    fun shelf(projectKey: Any): String = "shelf_$projectKey"
}
