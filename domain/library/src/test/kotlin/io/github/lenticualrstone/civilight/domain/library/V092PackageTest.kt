package io.github.lenticualrstone.civilight.domain.library

import io.github.lenticualrstone.civilight.domain.library.format.BlobReader
import io.github.lenticualrstone.civilight.domain.library.format.ProjectFileOptions
import io.github.lenticualrstone.civilight.domain.library.format.ProjectPackageWriter
import io.github.lenticualrstone.civilight.domain.library.format.ZipCodec
import io.github.lenticualrstone.civilight.model.file.PackagePaths
import io.github.lenticualrstone.civilight.model.recorder.RecorderLibrary
import io.github.lenticualrstone.civilight.model.world.EventKind
import kotlinx.serialization.json.Json
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * 0.9.3 stage 0: a `.civilight` written by the **v0.9.2-claude** code (`src/test/resources/v092/rich.civilight`,
 * with the trash) keeps its 복선, block 할 일, 점검 확인, events and tags through read, write and read again,
 * so later stages that remove screens never lose data.
 */
class V092PackageTest {
    private fun v092(): ByteArray =
        requireNotNull(javaClass.classLoader!!.getResource("v092/rich.civilight")) { "fixture" }.readBytes()

    @Test
    fun `the fixture holds the marks, todos, acks, events and tags it was made for`() {
        val doc = Fixtures.open(v092()).doc
        val marks = doc.story.foreshadows
        assertEquals(2, marks.count { it.deletedAt == null })
        assertEquals(1, marks.count { it.deletedAt != null })
        assertEquals(1, marks.count { it.deletedAt == null && it.payoff != null })
        val todos = doc.allBlocks.mapNotNull { it.todo }
        assertEquals(listOf(false, true), todos.map { it.done }.sorted())
        assertEquals(2, doc.checks.acknowledgements.size)
        assertEquals(setOf(EventKind.WORLD, EventKind.STORY), doc.world.events.mapNotNull { it.kind.known }.toSet())
        assertTrue(doc.world.places.any { it.tagKeys.isNotEmpty() })
        assertTrue(doc.world.factions.any { it.tagKeys.isNotEmpty() })
    }

    @Test
    fun `a 0_9_2 file reads and writes back unchanged`() {
        val bytes = v092()
        val pkg = Fixtures.open(bytes)
        assertEquals(emptyList<Any>(), pkg.failed)
        assertEquals(emptyList<String>(), pkg.skippedOptionalFeatures)
        val again = ZipCodec.read(
            ProjectPackageWriter.write(
                pkg.doc, pkg.recorder?.toLibrary(pkg.doc.key) ?: RecorderLibrary(), BlobReader.of(pkg.blobs),
                ProjectFileOptions(includeTrash = true), writtenBy = "Civilight test", writtenAt = pkg.manifest.writtenAt,
            ),
        )
        val stored = ZipCodec.read(bytes)
        assertEquals(stored.paths.toSet(), again.paths.toSet())
        for (path in stored.paths.filter { it != PackagePaths.MANIFEST }) {
            if (path.endsWith(".json")) {
                assertEquals(path, Json.parseToJsonElement(stored[path]!!.toString(Charsets.UTF_8)), Json.parseToJsonElement(again[path]!!.toString(Charsets.UTF_8)))
            } else {
                assertArrayEquals(path, stored[path], again[path])
            }
        }
        val reread = Fixtures.open(Fixtures.export(pkg.doc, options = ProjectFileOptions(includeTrash = true))).doc
        assertEquals(pkg.doc.story.foreshadows, reread.story.foreshadows)
        assertEquals(pkg.doc.checks, reread.checks)
        assertEquals(pkg.doc.allBlocks.map { it.todo }, reread.allBlocks.map { it.todo })
    }
}
