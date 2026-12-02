@file:OptIn(ExperimentalSerializationApi::class)

package io.github.lenticualrstone.civilight.model.project

import io.github.lenticualrstone.civilight.model.Entity
import io.github.lenticualrstone.civilight.model.Key
import io.github.lenticualrstone.civilight.model.OpenEnum
import io.github.lenticualrstone.civilight.model.Timestamp
import io.github.lenticualrstone.civilight.model.cast.FieldDef
import io.github.lenticualrstone.civilight.model.cast.RelationKind
import io.github.lenticualrstone.civilight.model.cast.Tag
import io.github.lenticualrstone.civilight.model.open
import kotlinx.serialization.EncodeDefault
import kotlinx.serialization.ExperimentalSerializationApi
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject

/**
 * The project record and its settings groups: `project.json` (§2.1, §7.4). Field definitions, tags and
 * relation kinds are stored in the same file. (2026-11-30) The former `format` (연재 장편 · 단편 · 설정만) is
 * gone: every project is just a project. An older file's `format` key is kept verbatim in `ext._unknown`
 * like any other unknown property, so it still decodes and round-trips. The app-only columns (`isExample`, `readOnly`, trash
 * marks, last opened) live in the library index ([io.github.lenticualrstone.civilight.model.app.LibraryEntry]).
 */
@Serializable
data class Project(
    /** Portable project identity; same key = same project on open/restore (LIB-52). */
    override val key: Key,
    val name: String,
    val oneLiner: String? = null,
    @EncodeDefault val rating: OpenEnum<Rating> = Rating.ALL.open(),
    @EncodeDefault val protections: Protections = Protections(),
    @EncodeDefault val structure: StoryStructure = StoryStructure(),
    @EncodeDefault val worldTime: WorldTime = WorldTime(),
    @EncodeDefault val sceneTime: SceneTimeSettings = SceneTimeSettings(),
    @EncodeDefault val script: ScriptSettings = ScriptSettings(),
    @EncodeDefault val cast: CastSettings = CastSettings(),
    @EncodeDefault val travelModes: List<TravelMode> = emptyList(),
    /** Project default travel mode; null = 도보 (the first default mode). */
    val defaultTravelModeKey: Key? = null,
    @EncodeDefault val termMatching: TermMatching = TermMatching(),
    @EncodeDefault val fieldBundleAtCreation: OpenEnum<FieldBundle> = FieldBundle.BASIC.open(),
    @EncodeDefault val counters: ProjectCounters = ProjectCounters(),
    @EncodeDefault val fieldDefs: List<FieldDef> = emptyList(),
    @EncodeDefault val tags: List<Tag> = emptyList(),
    @EncodeDefault val relationKinds: List<RelationKind> = emptyList(),
    @EncodeDefault val createdAt: Timestamp = 0L,
    @EncodeDefault override val updatedAt: Timestamp = 0L,
    @EncodeDefault override val updatedBy: String = "",
    /**
     * (0.2.0, G-1, 00 §13.2) `게임 제작 도구`. **Absent and `false` differ**: null = written by 0.1.0 and
     * not decided yet; the load step ([io.github.lenticualrstone.civilight.model.game.GameToolsUpgrade])
     * resolves it once. A 0.2.0 writer always writes `true` or `false`. UI reads [io.github.lenticualrstone.civilight.model.game.GameTools.on].
     */
    val gameTools: Boolean? = null,
    /** (0.2.0, WLD-73, S-5) Project setting `용어 후보`; default on, not written while on. */
    val termCandidates: Boolean = true,
    /**
     * (0.9.3, format 1.1) 설정집 카테고리: user-made groups of terms (`Term.categoryKeys`), in [TermCategory.order].
     * Written only when not empty, so older files stay byte-identical. Not trashed: a delete removes the row
     * (undo restores it).
     */
    val termCategories: List<TermCategory> = emptyList(),
    /** (0.10.0) Optional Unity URP 3D landscape block cover; null = use standard 2D cover. */
    val biome3d: Biome3dConfig? = null,
    override val ext: JsonObject? = null,
) : Entity

/** (0.9.3) One 설정집 카테고리. Names are unique among the categories (NFC, trimmed). */
@Serializable
data class TermCategory(
    override val key: Key,
    val name: String,
    override val order: io.github.lenticualrstone.civilight.model.OrderKey,
    @EncodeDefault override val updatedAt: Timestamp = 0L,
    @EncodeDefault override val updatedBy: String = "",
    override val ext: JsonObject? = null,
) : Entity, io.github.lenticualrstone.civilight.model.Ordered

/** 수위 등급. Display words (`R-15`) are never stored. */
enum class Rating { ALL, R15, R18 }

/**
 * Starting field bundle chosen in the new-project wizard (informational, LIB-12). [TEMPLATE] = a
 * user-made 인물 템플릿 (CST-61); stored as an open enum, so an older reader keeps the value.
 */
enum class FieldBundle { BASIC, GAME_PROFILE, EMPTY, FROM_PROJECT, TEMPLATE }

/** Rule 19 per-project protection values (LIB-23). */
@Serializable
data class Protections(
    @EncodeDefault val hidden: Boolean = false,
    @EncodeDefault val captureBlock: Boolean = false,
    @EncodeDefault val nameMask: Boolean = false,
    @EncodeDefault val recorderLinkMask: Boolean = false,
    override val ext: JsonObject? = null,
) : io.github.lenticualrstone.civilight.model.HasExt

/** Issue-only counters (`ED`): record numbers and, for 1-level structures, block numbers are never reused. */
@Serializable
data class ProjectCounters(
    @EncodeDefault val nextCharacterRecordNo: Int = 1,
    /** Only for 1-level structures, where the project is the numbering unit (§4.1). */
    val nextBlockNumber: Int? = null,
    override val ext: JsonObject? = null,
) : io.github.lenticualrstone.civilight.model.HasExt
