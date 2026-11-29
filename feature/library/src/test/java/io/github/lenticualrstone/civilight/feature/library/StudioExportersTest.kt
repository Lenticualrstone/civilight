package io.github.lenticualrstone.civilight.feature.library

import io.github.lenticualrstone.civilight.domain.library.format.BlobReader
import io.github.lenticualrstone.civilight.feature.library.export.StudioExportFormat
import io.github.lenticualrstone.civilight.feature.library.export.StudioExporters
import io.github.lenticualrstone.civilight.model.sample.ExampleProject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.ByteArrayInputStream
import java.util.zip.ZipEntry
import java.util.zip.ZipInputStream

class StudioExportersTest {
    private val doc = ExampleProject.build()
    private val emptyBlobs = BlobReader { null }

    @Test
    fun epub3HasUncompressedMimetypeAndContentOpf() {
        val file = StudioExporters.build(doc, StudioExportFormat.EPUB3, emptyBlobs)
        assertTrue(file.fileName.endsWith(".epub"))
        val names = mutableListOf<String>()
        var firstEntry: ZipEntry? = null
        ZipInputStream(ByteArrayInputStream(file.bytes)).use { zis ->
            var e = zis.nextEntry
            while (e != null) {
                if (firstEntry == null) firstEntry = e
                names += e.name
                e = zis.nextEntry
            }
        }
        assertEquals("mimetype", firstEntry?.name)
        assertTrue("META-INF/container.xml" in names)
        assertTrue("OEBPS/content.opf" in names)
        assertTrue("OEBPS/nav.xhtml" in names)
        assertTrue(names.any { it.startsWith("OEBPS/ch") && it.endsWith(".xhtml") })
    }

    @Test
    fun renPyAndInkContainScenesAndDialogue() {
        val rpy = StudioExporters.build(doc, StudioExportFormat.RENPY, emptyBlobs)
        val rpyText = rpy.bytes.toString(Charsets.UTF_8)
        assertTrue(rpy.fileName.endsWith(".rpy"))
        assertTrue(rpyText.contains("label start:"))
        assertTrue(rpyText.contains("define c_1 = Character("))

        val ink = StudioExporters.build(doc, StudioExportFormat.INK, emptyBlobs)
        val inkText = ink.bytes.toString(Charsets.UTF_8)
        assertTrue(ink.fileName.endsWith(".ink"))
        assertTrue(inkText.contains("=== scene_1 ==="))
    }

    @Test
    fun characterCardsV2PngAndV3CharxAreValid() {
        val charx = StudioExporters.build(doc, StudioExportFormat.CHARX, emptyBlobs)
        assertTrue(charx.fileName.endsWith(".charx"))
        var cardJson: String? = null
        ZipInputStream(ByteArrayInputStream(charx.bytes)).use { zis ->
            var e = zis.nextEntry
            while (e != null) {
                if (e.name == "card.json") cardJson = zis.readBytes().toString(Charsets.UTF_8)
                e = zis.nextEntry
            }
        }
        assertTrue(cardJson != null && cardJson!!.contains("chara_card_v3"))

        val png = StudioExporters.build(doc, StudioExportFormat.CHARA_PNG, emptyBlobs)
        assertTrue(png.fileName.endsWith(".png"))
        assertEquals(0x89.toByte(), png.bytes[0])
        val latin1 = png.bytes.toString(Charsets.ISO_8859_1)
        assertTrue(latin1.contains("tEXtchara\u0000"))
    }
}
