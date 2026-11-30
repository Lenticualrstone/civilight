package io.github.lenticualrstone.civilight.domain.cast

import io.github.lenticualrstone.civilight.model.Key
import io.github.lenticualrstone.civilight.model.cast.ColorSwatch
import io.github.lenticualrstone.civilight.model.doc.ProjectDoc
import io.github.lenticualrstone.civilight.model.nfc

/**
 * The `컬러 팔레트` of a character's `외형` tab (2026-11-30): an ordered list of swatches, each a part, a color
 * name and a hex. Edits go through [CharacterEdits.update] (one undo step each).
 */
object CharacterPalette {
    /** The part chips of the swatch sheet, in order; `+ 직접` types any other word. */
    val PARTS: List<String> = listOf("머리카락", "눈", "피부", "대표색", "옷", "포인트")

    /** `#A9B4C2`: `#` and six upper-case hex digits, or null when [text] is not a 3- or 6-digit hex. */
    fun normalizeHex(text: String): String? {
        val raw = text.trim().removePrefix("#")
        if (raw.isEmpty() || raw.any { it !in HEX }) return null
        val six = when (raw.length) {
            3 -> raw.map { "$it$it" }.joinToString("")
            6 -> raw
            else -> return null
        }
        return "#" + six.uppercase()
    }

    /** The swatches of [characterKey] (empty for none or an unknown key). */
    fun of(doc: ProjectDoc, characterKey: Key): List<ColorSwatch> = doc.index.character(characterKey)?.palette.orEmpty()

    /** A swatch cleaned for storing: trimmed NFC part and name, a normalized hex (black when unreadable). */
    fun clean(swatch: ColorSwatch): ColorSwatch = swatch.copy(
        part = swatch.part.trim().nfc(),
        name = swatch.name.trim().nfc(),
        hex = normalizeHex(swatch.hex) ?: DEFAULT_HEX,
    )

    /** Replaces the swatch at [index], or adds [swatch] at the end when [index] is null or out of range. */
    fun put(doc: ProjectDoc, characterKey: Key, index: Int?, swatch: ColorSwatch, ctx: EditContext): ProjectDoc =
        CharacterEdits.update(doc, characterKey, ctx) { c ->
            val clean = clean(swatch)
            val list = c.palette
            c.copy(palette = if (index != null && index in list.indices) list.mapIndexed { i, s -> if (i == index) clean else s } else list + clean)
        }

    /** `지우기`: removes the swatch at [index] (nothing for an index out of range). */
    fun remove(doc: ProjectDoc, characterKey: Key, index: Int, ctx: EditContext): ProjectDoc {
        if (index !in of(doc, characterKey).indices) return doc
        return CharacterEdits.update(doc, characterKey, ctx) { c -> c.copy(palette = c.palette.filterIndexed { i, _ -> i != index }) }
    }

    /** `머리카락 ㆍ #A9B4C2`: the swatch's second line (the part left out while empty). */
    fun detail(swatch: ColorSwatch): String = listOf(swatch.part.trim(), swatch.hex).filter { it.isNotEmpty() }.joinToString(SEP)

    /** `컬러 팔레트 · 3`. */
    fun header(count: Int): String = "$TITLE · $count"

    const val TITLE = "컬러 팔레트"

    /** The 아래아 separator of a swatch's second line. */
    const val SEP = " ㆍ "
    const val DEFAULT_HEX = "#000000"
    private const val HEX = "0123456789abcdefABCDEF"
}
