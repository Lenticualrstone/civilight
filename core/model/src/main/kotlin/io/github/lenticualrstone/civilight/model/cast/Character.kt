@file:OptIn(ExperimentalSerializationApi::class)

package io.github.lenticualrstone.civilight.model.cast

import io.github.lenticualrstone.civilight.model.Entity
import io.github.lenticualrstone.civilight.model.Key
import io.github.lenticualrstone.civilight.model.OpenEnum
import io.github.lenticualrstone.civilight.model.OrderKey
import io.github.lenticualrstone.civilight.model.Ordered
import io.github.lenticualrstone.civilight.model.Timestamp
import io.github.lenticualrstone.civilight.model.Trashable
import io.github.lenticualrstone.civilight.model.position.PointRef
import io.github.lenticualrstone.civilight.model.text.RichDoc
import kotlinx.serialization.EncodeDefault
import kotlinx.serialization.ExperimentalSerializationApi
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject

/**
 * A character (§2.5, `cast.json › characters`). Portrait and background are `ImageUse` rows; age,
 * `첫 등장`, `보이스 진행` and display-name ranges are derived.
 */
@Serializable
data class Character(
    override val key: Key,
    /** `인물 기록 007`; from `Project.counters.nextCharacterRecordNo`, never reused. */
    val recordNo: Int,
    /** `이름`, non-empty. */
    val name: String,
    /** `표시 이름` before any record; null = show [name]. */
    val displayNameBase: String? = null,
    val oneLiner: String? = null,
    @EncodeDefault val tagKeys: List<Key> = emptyList(),
    @EncodeDefault val speechBody: RichDoc = emptyList(),
    @EncodeDefault val secretBody: RichDoc = emptyList(),
    /** Speaker part of voice IDs (`HRT`). */
    val voiceCode: String? = null,
    @EncodeDefault val hidden: Boolean = false,
    override val order: OrderKey,
    /** Base values (before any record), by field definition key. */
    @EncodeDefault val fields: Map<Key, FieldValue> = emptyMap(),
    override val deletedAt: Timestamp? = null,
    override val trashEntryKey: Key? = null,
    @EncodeDefault override val updatedAt: Timestamp = 0L,
    @EncodeDefault override val updatedBy: String = "",
    /** (0.2.0, CST-72) `말투 · 한 줄 요약`: one line, NFC, trimmed; blank is stored as null. */
    val speechSummary: String? = null,
    /** (0.2.0, CST-73) `이 탭 잠그기`: the 비밀 tab asks for the device lock on every opening. */
    val secretTabLocked: Boolean = false,
    /** (2026-11-30) `컬러 팔레트` of the `외형` tab, in order; absent in older files. */
    val palette: List<ColorSwatch> = emptyList(),
    override val ext: JsonObject? = null,
) : Entity, Ordered, Trashable

/**
 * One swatch of a character's `컬러 팔레트` (2026-11-30): [part] (`머리카락`, `눈`, or the writer's own word),
 * [name] (`잿빛 은발`) and [hex] (`#A9B4C2`, upper case, six digits).
 */
@Serializable
data class ColorSwatch(
    val part: String = "",
    val name: String = "",
    val hex: String = "#000000",
    override val ext: JsonObject? = null,
) : io.github.lenticualrstone.civilight.model.HasExt

/** Kinds of items that carry custom fields (and change-record `field` targets). */
enum class EntityKind { CHARACTER, PLACE, TERM, FACTION, EVENT }

/**
 * A tag (`project.json › tags`); names are unique among **live** tags (CST-75). (0.2.0, N-44) A
 * trashed tag stays in `project.json` with [deletedAt]: characters and gallery images keep its key
 * and show it again on restore.
 */
@Serializable
data class Tag(
    override val key: Key,
    val name: String,
    override val order: OrderKey,
    @EncodeDefault override val updatedAt: Timestamp = 0L,
    @EncodeDefault override val updatedBy: String = "",
    /** (0.2.0, CST-75) Tag palette token name; null = no colour. */
    val color: String? = null,
    /** (0.2.0, N-44) Set while the tag is in the trash. */
    val deletedAt: Timestamp? = null,
    /** (0.2.0, N-44) The trash row of this tag while trashed. */
    val trashEntryKey: Key? = null,
    /**
     * (2026-11-26) Which kind of item may carry this tag. Absent = [TagScope.CHARACTER], so every
     * older tag keeps its meaning; written only when not the default.
     *
     * Rules: the scope is fixed when the tag is made and may only **widen** (a kind's own scope →
     * [TagScope.ALL]), never narrow, so no item is ever left holding a tag it may not carry. Tag
     * names stay unique among all **live** tags regardless of scope. Gallery images take tags of
     * scope [TagScope.CHARACTER] or [TagScope.ALL] (the character tag picker). A scope from a newer
     * file (unknown) fits no kind: such a tag is never newly attached, and keys already held stay.
     */
    val scope: OpenEnum<TagScope> = OpenEnum.of(TagScope.CHARACTER),
    override val ext: JsonObject? = null,
) : Entity, Ordered {
    /** Not in the trash. */
    val isLive: Boolean get() = deletedAt == null
}

/**
 * `용어 전용 · 모든 항목` and the other own-kind scopes of a [Tag]. Stored as an open enum: a value
 * from a newer file is kept and written back unchanged.
 */
enum class TagScope { CHARACTER, TERM, PLACE, FACTION, NATION, EVENT, ALL }

/** An in-game voice line of a character (`cast.json › voiceLines`); `비어 있음` is derived. */
@Serializable
data class VoiceLine(
    override val key: Key,
    val characterKey: Key,
    override val order: OrderKey,
    val title: String,
    @EncodeDefault val text: RichDoc = emptyList(),
    @EncodeDefault val status: OpenEnum<VoiceLineStatus> = OpenEnum.of(VoiceLineStatus.WRITING),
    @EncodeDefault override val updatedAt: Timestamp = 0L,
    @EncodeDefault override val updatedBy: String = "",
    override val ext: JsonObject? = null,
) : Entity, Ordered

enum class VoiceLineStatus { WRITING, DONE }

/** An archive document of a character (`cast.json › archiveDocs`); `1-7 이후 열림` = `unitEnd(1-7)`. */
@Serializable
data class ArchiveDoc(
    override val key: Key,
    val characterKey: Key,
    override val order: OrderKey,
    val title: String,
    @EncodeDefault val body: RichDoc = emptyList(),
    val unlockPoint: PointRef? = null,
    @EncodeDefault override val updatedAt: Timestamp = 0L,
    @EncodeDefault override val updatedBy: String = "",
    override val ext: JsonObject? = null,
) : Entity, Ordered
