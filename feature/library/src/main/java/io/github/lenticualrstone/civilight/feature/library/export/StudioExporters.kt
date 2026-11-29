package io.github.lenticualrstone.civilight.feature.library.export

import io.github.lenticualrstone.civilight.domain.library.format.BlobReader
import io.github.lenticualrstone.civilight.domain.script.Runs
import io.github.lenticualrstone.civilight.model.asset.ImageSlot
import io.github.lenticualrstone.civilight.model.cast.Character
import io.github.lenticualrstone.civilight.model.doc.ProjectDoc
import io.github.lenticualrstone.civilight.model.script.BlockKind
import io.github.lenticualrstone.civilight.model.text.docText
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import java.io.ByteArrayOutputStream
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.Base64
import java.util.zip.CRC32
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream

/**
 * (0.8.1) Additional studio-grade publishing & visual-novel / character-card exporters:
 * - EPUB3 (`.epub`)
 * - Ren'Py (`.rpy`)
 * - Ink (`.ink`)
 * - Character Card V3 (`.charx`)
 * - Character Card V2 PNG (`.png` with `tEXt` `chara` chunk)
 */
internal enum class StudioExportFormat(
    val title: String,
    val subtitle: String,
    val ext: String,
    val mimeType: String,
) {
    EPUB3("EPUB3 전자책 (.epub)", "출판 표준 리플로우 전자책 패키지", "epub", "application/epub+zip"),
    RENPY("Ren'Py 대본 (.rpy)", "화자 define · 씬 label · 선택지 menu 포함", "rpy", "text/plain"),
    INK("Ink 인터랙티브 (.ink)", "Inkle 노드 · 분기 선택지 스크립트", "ink", "text/plain"),
    CHARX("캐릭터 카드 V3 (.charx)", "SillyTavern · RisuAI 호환 인물 패키지 (ZIP)", "charx", "application/zip"),
    CHARA_PNG("캐릭터 카드 V2 (.png)", "메타데이터 청크(chara) 내장 PNG 카드", "png", "image/png"),
}

internal data class StudioExportFile(
    val fileName: String,
    val mimeType: String,
    val bytes: ByteArray,
)

internal object StudioExporters {
    fun build(
        doc: ProjectDoc,
        format: StudioExportFormat,
        blobs: BlobReader,
    ): StudioExportFile {
        val base = sanitizeFileName(doc.project.name.ifBlank { "civilight" })
        val bytes = when (format) {
            StudioExportFormat.EPUB3 -> buildEpub3(doc)
            StudioExportFormat.RENPY -> buildRenPy(doc).toByteArray(Charsets.UTF_8)
            StudioExportFormat.INK -> buildInk(doc).toByteArray(Charsets.UTF_8)
            StudioExportFormat.CHARX -> buildCharx(doc, blobs)
            StudioExportFormat.CHARA_PNG -> buildCharacterCardV2Png(doc, blobs)
        }
        return StudioExportFile(
            fileName = "$base.${format.ext}",
            mimeType = format.mimeType,
            bytes = bytes,
        )
    }

    /** Generates a spec-compliant EPUB 3.0 package (uncompressed `mimetype` first). */
    fun buildEpub3(doc: ProjectDoc): ByteArray {
        val title = xmlEscape(doc.project.name.ifBlank { "무제" })
        val uuid = "urn:uuid:${doc.project.key}"
        val episodes = liveEpisodesAndScenes(doc)
        val out = ByteArrayOutputStream()
        ZipOutputStream(out).use { zip ->
            val mimeBytes = "application/epub+zip".toByteArray(Charsets.US_ASCII)
            val mimeEntry = ZipEntry("mimetype").apply {
                method = ZipEntry.STORED
                size = mimeBytes.size.toLong()
                compressedSize = mimeBytes.size.toLong()
                crc = CRC32().apply { update(mimeBytes) }.value
            }
            zip.putNextEntry(mimeEntry)
            zip.write(mimeBytes)
            zip.closeEntry()

            writeZipText(
                zip,
                "META-INF/container.xml",
                """<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>""",
            )

            writeZipText(
                zip,
                "OEBPS/style.css",
                """body { font-family: serif; line-height: 1.75; margin: 1.4em; color: #1c1b18; }
h1 { font-size: 1.4em; margin: 1.2em 0 0.8em; border-bottom: 1px solid #d5d0c8; padding-bottom: 0.3em; }
h2 { font-size: 1.1em; color: #555; margin: 1.4em 0 0.5em; }
p.dialogue { margin: 0.5em 0; }
span.speaker { font-weight: 700; margin-right: 0.45em; color: #2b4c7e; }
p.narration { margin: 0.7em 0; font-style: italic; color: #3a3935; }
p.system { margin: 0.6em 0; font-family: monospace; font-size: 0.9em; text-align: center; color: #666; }""",
            )

            val manifestItems = StringBuilder()
            val spineItems = StringBuilder()
            val navItems = StringBuilder()

            episodes.forEachIndexed { idx, ep ->
                val chId = "ch${idx + 1}"
                val chFile = "$chId.xhtml"
                val epTitle = xmlEscape(ep.title.ifBlank { "${idx + 1}화" })
                manifestItems.append("    <item id=\"$chId\" href=\"$chFile\" media-type=\"application/xhtml+xml\"/>\n")
                spineItems.append("    <itemref idref=\"$chId\"/>\n")
                navItems.append("      <li><a href=\"$chFile\">$epTitle</a></li>\n")

                val body = StringBuilder()
                body.append("<h1>$epTitle</h1>\n")
                ep.scenes.forEach { sc ->
                    if (sc.title.isNotBlank()) body.append("<h2>${xmlEscape(sc.title)}</h2>\n")
                    sc.blocks.forEach { b ->
                        val text = xmlEscape(b.text)
                        if (text.isNotEmpty()) {
                            when (b.kind) {
                                BlockKind.DIALOGUE -> {
                                    val sp = b.speakerName?.takeIf { it.isNotBlank() }?.let { "<span class=\"speaker\">${xmlEscape(it)}</span>" }.orEmpty()
                                    body.append("<p class=\"dialogue\">$sp$text</p>\n")
                                }
                                BlockKind.NARRATION -> body.append("<p class=\"narration\">$text</p>\n")
                                BlockKind.SYSTEM -> body.append("<p class=\"system\">$text</p>\n")
                                else -> body.append("<p>$text</p>\n")
                            }
                        }
                    }
                }
                writeZipText(
                    zip,
                    "OEBPS/$chFile",
                    """<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="ko">
<head><meta charset="utf-8"/><title>$epTitle</title><link rel="stylesheet" type="text/css" href="style.css"/></head>
<body>
$body</body>
</html>""",
                )
            }

            writeZipText(
                zip,
                "OEBPS/nav.xhtml",
                """<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="ko">
<head><meta charset="utf-8"/><title>목차</title></head>
<body>
  <nav epub:type="toc" id="toc">
    <h1>$title</h1>
    <ol>
$navItems    </ol>
  </nav>
</body>
</html>""",
            )

            writeZipText(
                zip,
                "OEBPS/content.opf",
                """<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="pub-id" xml:lang="ko">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="pub-id">$uuid</dc:identifier>
    <dc:title>$title</dc:title>
    <dc:language>ko</dc:language>
    <meta property="dcterms:modified">2026-11-29T00:00:00Z</meta>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="css" href="style.css" media-type="text/css"/>
$manifestItems  </manifest>
  <spine>
$spineItems  </spine>
</package>""",
            )
        }
        return out.toByteArray()
    }

    /** Generates a clean playable Ren'Py `.rpy` script. */
    fun buildRenPy(doc: ProjectDoc): String {
        val sb = StringBuilder()
        sb.append("# Exported from Civilight: ${doc.project.name}\n\n")
        val palette = listOf("#8fb8e6", "#8fb3a2", "#e09878", "#d4a854", "#c29cd6", "#7ec8cf")
        val speakerIds = LinkedHashMap<String, String>()
        doc.cast.characters.filter { !it.hidden && it.deletedAt == null }.forEachIndexed { idx, ch ->
            val id = "c_${idx + 1}"
            speakerIds[ch.key] = id
            val color = palette[idx % palette.size]
            sb.append("define $id = Character(\"${escapeQuoted(ch.name)}\", color=\"$color\")\n")
        }
        sb.append("\nlabel start:\n")
        val episodes = liveEpisodesAndScenes(doc)
        var sceneNum = 0
        episodes.forEach { ep ->
            sb.append("\n    # === ${ep.title} ===\n")
            ep.scenes.forEach { _ ->
                sceneNum++
                sb.append("    jump scene_$sceneNum\n")
            }
        }
        sb.append("    return\n")
        sceneNum = 0
        episodes.forEach { ep ->
            ep.scenes.forEach { sc ->
                sceneNum++
                sb.append("\nlabel scene_$sceneNum:\n")
                if (sc.title.isNotBlank()) sb.append("    # ${sc.title}\n")
                sc.blocks.forEach { b ->
                    when (b.kind) {
                        BlockKind.DIALOGUE -> {
                            val spId = b.speakerKey?.let(speakerIds::get)
                            val line = escapeQuoted(b.text)
                            if (spId != null) sb.append("    $spId \"$line\"\n")
                            else if (!b.speakerName.isNullOrBlank()) sb.append("    \"${escapeQuoted(b.speakerName)}\" \"$line\"\n")
                            else sb.append("    \"$line\"\n")
                        }
                        BlockKind.NARRATION, BlockKind.SYSTEM -> {
                            if (b.text.isNotBlank()) sb.append("    \"${escapeQuoted(b.text)}\"\n")
                        }
                        BlockKind.CHOICE -> {
                            if (b.options.isNotEmpty()) {
                                sb.append("    menu:\n")
                                b.options.forEach { opt ->
                                    sb.append("        \"${escapeQuoted(opt)}\":\n")
                                    sb.append("            pass\n")
                                }
                            }
                        }
                        else -> Unit
                    }
                }
                sb.append("    return\n")
            }
        }
        return sb.toString()
    }

    /** Generates a clean Inkle Ink `.ink` script. */
    fun buildInk(doc: ProjectDoc): String {
        val sb = StringBuilder()
        sb.append("// Exported from Civilight: ${doc.project.name}\n\n")
        val episodes = liveEpisodesAndScenes(doc)
        if (episodes.any { it.scenes.isNotEmpty() }) {
            sb.append("-> scene_1\n\n")
        }
        var sceneNum = 0
        val totalScenes = episodes.sumOf { it.scenes.size }
        episodes.forEach { ep ->
            sb.append("// === ${ep.title} ===\n")
            ep.scenes.forEach { sc ->
                sceneNum++
                sb.append("=== scene_$sceneNum ===\n")
                if (sc.title.isNotBlank()) sb.append("// ${sc.title}\n")
                sc.blocks.forEach { b ->
                    when (b.kind) {
                        BlockKind.DIALOGUE -> {
                            val prefix = b.speakerName?.takeIf { it.isNotBlank() }?.let { "$it: " }.orEmpty()
                            if (b.text.isNotBlank()) sb.append("$prefix${b.text}\n")
                        }
                        BlockKind.NARRATION -> if (b.text.isNotBlank()) sb.append("${b.text}\n")
                        BlockKind.CHOICE -> {
                            b.options.forEach { opt ->
                                sb.append("* [$opt]\n")
                                sb.append("    $opt\n")
                            }
                        }
                        else -> Unit
                    }
                }
                if (sceneNum < totalScenes) sb.append("-> scene_${sceneNum + 1}\n\n")
                else sb.append("-> END\n\n")
            }
        }
        return sb.toString()
    }

    /** Generates a SillyTavern / RisuAI compatible Character Card V3 `.charx` ZIP package. */
    fun buildCharx(doc: ProjectDoc, blobs: BlobReader): ByteArray {
        val primary = pickPrimaryCharacter(doc)
        val cardJson = buildCharacterCardJson(doc, primary, spec = "chara_card_v3", specVersion = "3.0")
        val out = ByteArrayOutputStream()
        ZipOutputStream(out).use { zip ->
            writeZipText(zip, "card.json", cardJson)
            val portraitBytes = primary?.let { readPortraitBytes(doc, it, blobs) }
            if (portraitBytes != null && portraitBytes.isNotEmpty()) {
                zip.putNextEntry(ZipEntry("assets/icon/images/main.png"))
                zip.write(portraitBytes)
                zip.closeEntry()
            }
        }
        return out.toByteArray()
    }

    /** Generates a Character Card V2 `.png` with a spec-compliant PNG `tEXt` chunk (`chara\0<base64 json>`). */
    fun buildCharacterCardV2Png(doc: ProjectDoc, blobs: BlobReader): ByteArray {
        val primary = pickPrimaryCharacter(doc)
        val cardJson = buildCharacterCardJson(doc, primary, spec = "chara_card_v2", specVersion = "2.0")
        val b64 = Base64.getEncoder().encodeToString(cardJson.toByteArray(Charsets.UTF_8))
        val portraitBytes = primary?.let { readPortraitBytes(doc, it, blobs) }
        val basePng = if (portraitBytes != null && isPng(portraitBytes)) portraitBytes else minimalPngBytes()
        return injectPngTextChunk(basePng, "chara", b64)
    }

    private fun readPortraitBytes(doc: ProjectDoc, character: Character, blobs: BlobReader): ByteArray? {
        val use = doc.assets.imageUses.firstOrNull {
            it.ownerKey == character.key && it.slot.known == ImageSlot.CHARACTER_PORTRAIT
        } ?: return null
        val blob = doc.assets.blobs.firstOrNull { it.hash == use.source } ?: return null
        return blobs.read(blob)
    }

    private fun pickPrimaryCharacter(doc: ProjectDoc): Character? =
        doc.cast.characters.firstOrNull { !it.hidden && it.deletedAt == null }

    private fun buildCharacterCardJson(
        doc: ProjectDoc,
        character: Character?,
        spec: String,
        specVersion: String,
    ): String {
        val name = character?.name ?: doc.project.name.ifBlank { "Character" }
        val desc = buildString {
            character?.oneLiner?.trim()?.takeIf { it.isNotEmpty() }?.let { appendLine(it) }
            character?.speechBody?.docText?.trim()?.takeIf { it.isNotEmpty() }?.let {
                if (isNotEmpty()) appendLine()
                appendLine("[Speech Style]")
                appendLine(it)
            }
        }.trim()
        val firstLine = doc.manuscript.liveBlocks
            .firstOrNull { it.kind.known == BlockKind.DIALOGUE && (character == null || it.speakerKey == character.key) }
            ?.let { Runs.exportText(it.runs, includeParens = false).trim() }
            .orEmpty()

        val root = buildJsonObject {
            put("spec", spec)
            put("spec_version", specVersion)
            put("data", buildJsonObject {
                put("name", name)
                put("description", desc)
                put("personality", character?.speechBody?.docText?.trim().orEmpty().take(400))
                put("scenario", doc.project.oneLiner.orEmpty())
                put("first_mes", firstLine)
                put("mes_example", "")
                put("creator_notes", "Exported from Civilight")
                put("system_prompt", "")
                put("post_history_instructions", "")
                put("alternate_greetings", buildJsonArray { })
                put("tags", buildJsonArray {
                    character?.tagKeys?.mapNotNull { doc.index.tag(it)?.name }?.forEach { add(JsonPrimitive(it)) }
                })
                put("creator", "Civilight")
                put("character_version", "1.0")
            })
        }
        return root.toString()
    }

    private data class ExportBlock(val kind: BlockKind, val speakerKey: String?, val speakerName: String?, val text: String, val options: List<String>)
    private data class ExportScene(val title: String, val blocks: List<ExportBlock>)
    private data class ExportEpisode(val title: String, val scenes: List<ExportScene>)

    private fun liveEpisodesAndScenes(doc: ProjectDoc): List<ExportEpisode> {
        val sceneLevel = doc.project.structure.levels.lastIndex.coerceAtLeast(0)
        val units = doc.story.units.filter { it.deletedAt == null && !it.hidden }
        val sceneUnits = units.filter { it.level == sceneLevel }
        val scenesByParent = sceneUnits.groupBy { it.parentKey }
        val blocksByScene = doc.manuscript.liveBlocks.groupBy { it.sceneKey }
        val episodeUnits = if (sceneLevel > 0) units.filter { it.level == sceneLevel - 1 } else emptyList()
        val result = ArrayList<ExportEpisode>()

        fun mapScene(sceneKey: String, title: String?): ExportScene {
            val blocks = blocksByScene[sceneKey].orEmpty().mapNotNull { b ->
                val kind = b.kind.known ?: return@mapNotNull null
                if (kind == BlockKind.MEMO) return@mapNotNull null
                val spName = b.speakerKey?.let { doc.index.character(it)?.takeIf { c -> !c.hidden }?.name }
                val text = Runs.exportText(b.runs, includeParens = false).trim()
                val opts = b.options.map { Runs.exportText(it.runs, includeParens = false).trim() }.filter { it.isNotEmpty() }
                ExportBlock(kind, b.speakerKey, spName, text, opts)
            }
            return ExportScene(title.orEmpty(), blocks)
        }

        if (episodeUnits.isEmpty()) {
            val looseScenes = sceneUnits.map { mapScene(it.key, it.title) }
            if (looseScenes.isNotEmpty()) result += ExportEpisode(doc.project.name, looseScenes)
        } else {
            for (ep in episodeUnits) {
                val scenes = scenesByParent[ep.key].orEmpty().map { mapScene(it.key, it.title) }
                if (scenes.isNotEmpty()) result += ExportEpisode(ep.title.orEmpty(), scenes)
            }
        }
        return result
    }

    private fun writeZipText(zip: ZipOutputStream, path: String, content: String) {
        zip.putNextEntry(ZipEntry(path))
        zip.write(content.toByteArray(Charsets.UTF_8))
        zip.closeEntry()
    }

    private fun xmlEscape(s: String): String = s
        .replace("&", "&amp;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
        .replace("\"", "&quot;")
        .replace("'", "&apos;")

    private fun escapeQuoted(s: String): String = s
        .replace("\\", "\\\\")
        .replace("\"", "\\\"")
        .replace("\n", "\\n")

    private fun sanitizeFileName(raw: String): String =
        raw.replace(Regex("[\\\\/:*?\"<>|]"), "_").trim().ifEmpty { "civilight" }

    private fun isPng(bytes: ByteArray): Boolean =
        bytes.size > 24 &&
            bytes[0] == 0x89.toByte() &&
            bytes[1] == 0x50.toByte() &&
            bytes[2] == 0x4E.toByte() &&
            bytes[3] == 0x47.toByte()

    private fun injectPngTextChunk(png: ByteArray, keyword: String, value: String): ByteArray {
        val payload = ByteArrayOutputStream().apply {
            write(keyword.toByteArray(Charsets.ISO_8859_1))
            write(0)
            write(value.toByteArray(Charsets.ISO_8859_1))
        }.toByteArray()
        val typeBytes = "tEXt".toByteArray(Charsets.US_ASCII)
        val crc = CRC32().apply {
            update(typeBytes)
            update(payload)
        }.value.toInt()
        val chunk = ByteBuffer.allocate(12 + payload.size).order(ByteOrder.BIG_ENDIAN).apply {
            putInt(payload.size)
            put(typeBytes)
            put(payload)
            putInt(crc)
        }.array()

        val iendOffset = (png.size - 12).coerceAtLeast(8)
        val out = ByteArrayOutputStream(png.size + chunk.size)
        out.write(png, 0, iendOffset)
        out.write(chunk)
        out.write(png, iendOffset, png.size - iendOffset)
        return out.toByteArray()
    }

    private fun minimalPngBytes(): ByteArray = Base64.getDecoder().decode(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
    )
}
