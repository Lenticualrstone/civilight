package io.github.lenticualrstone.civilight.domain.library

import io.github.lenticualrstone.civilight.domain.library.format.FeatureNames
import io.github.lenticualrstone.civilight.domain.library.format.FormatVersion
import io.github.lenticualrstone.civilight.domain.library.format.NewerFileCheck
import io.github.lenticualrstone.civilight.domain.library.format.PackageOpen
import io.github.lenticualrstone.civilight.domain.library.format.PackageWriter
import io.github.lenticualrstone.civilight.domain.library.format.ProjectPackageReader
import io.github.lenticualrstone.civilight.domain.library.format.ProjectPackageWriter
import io.github.lenticualrstone.civilight.domain.library.format.RecorderPackage
import io.github.lenticualrstone.civilight.domain.library.format.UpgradeChain
import io.github.lenticualrstone.civilight.domain.library.format.ZipCodec
import io.github.lenticualrstone.civilight.domain.library.importing.ProjectRekey
import io.github.lenticualrstone.civilight.model.OrderKeys
import io.github.lenticualrstone.civilight.model.doc.ProjectDoc
import io.github.lenticualrstone.civilight.model.file.Features
import io.github.lenticualrstone.civilight.model.file.FileManifest
import io.github.lenticualrstone.civilight.model.file.ManifestFeatures
import io.github.lenticualrstone.civilight.model.file.PackagePaths
import io.github.lenticualrstone.civilight.model.json.CivilightJson
import io.github.lenticualrstone.civilight.model.project.Project
import io.github.lenticualrstone.civilight.model.project.TermCategory
import io.github.lenticualrstone.civilight.model.sample.ExampleKeys as K
import io.github.lenticualrstone.civilight.model.world.Term
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * (0.9.3, format 1.1) 설정집 카테고리 in the file: absent when empty, `terms.categories` optional feature,
 * `minReaderVersion 1.0` so 0.9.2 opens the file, and 0.9.2's unknown-property fold keeps the categories through
 * its own save.
 */
class TermCategoryFormatTest {
    private val c1 = TermCategory("CAT-1", "지명", OrderKeys.evenlySpaced(2)[0], 1L, "d")
    private val c2 = TermCategory("CAT-2", "기술", OrderKeys.evenlySpaced(2)[1], 1L, "d")

    private fun withCategories(doc: ProjectDoc = Fixtures.example()): ProjectDoc = doc.copy(
        project = doc.project.copy(termCategories = listOf(c1, c2)),
        world = doc.world.copy(terms = doc.world.terms.map { if (it.key == K.TERM_ORIGINIUM_LANTERN) it.copy(categoryKeys = listOf("CAT-1", "CAT-2")) else it }),
    )

    private fun json(bytes: ByteArray, path: String): JsonObject =
        Json.parseToJsonElement(ZipCodec.read(bytes)[path]!!.toString(Charsets.UTF_8)).jsonObject

    @Test
    fun `no categories, nothing written`() {
        val bytes = Fixtures.export(Fixtures.example())
        assertFalse("termCategories" in json(bytes, PackagePaths.PROJECT))
        val terms = json(bytes, PackagePaths.WORLD)["terms"].toString()
        assertFalse("categoryKeys" in terms)
        val manifest = Fixtures.open(bytes).manifest
        assertFalse(Features.TERM_CATEGORIES in manifest.features.optional)
        assertEquals("1.1", manifest.formatVersion)
        assertEquals("1.0", manifest.minReaderVersion)
    }

    @Test
    fun `categories round-trip and name the optional feature`() {
        val doc = withCategories()
        val pkg = Fixtures.open(Fixtures.export(doc))
        assertEquals(listOf(c1, c2), pkg.doc.project.termCategories)
        assertEquals(listOf("CAT-1", "CAT-2"), pkg.doc.index.term(K.TERM_ORIGINIUM_LANTERN)!!.categoryKeys)
        assertTrue(Features.TERM_CATEGORIES in pkg.manifest.features.optional)
        assertEquals("1.0", pkg.manifest.minReaderVersion)
        assertEquals("설정집 카테고리", FeatureNames.korean(Features.TERM_CATEGORIES))
        // Rekey (a copy as a new project) keeps item keys: categories and the terms' keys are unchanged.
        val rekeyed = ProjectRekey.rekey(pkg.doc, "01JZ000000PRJT0000000000ZZ")
        assertEquals(pkg.doc.project.termCategories, rekeyed.project.termCategories)
        assertEquals(listOf("CAT-1", "CAT-2"), rekeyed.index.term(K.TERM_ORIGINIUM_LANTERN)!!.categoryKeys)
    }

    @Test
    fun `a 0_9_2 file opens with no categories`() {
        val doc = Fixtures.open(requireNotNull(javaClass.classLoader!!.getResource("v092/rich.civilight")).readBytes()).doc
        assertEquals(emptyList<TermCategory>(), doc.project.termCategories)
        assertTrue(doc.world.terms.all { it.categoryKeys.isEmpty() })
    }

    @Test
    fun `a 1_0 manifest written by 0_9_2 still reads the categories it kept`() {
        val content = ProjectPackageWriter.content(withCategories(), writtenBy = "Civilight 0.9.2", writtenAt = Fixtures.NOW)
        val old = content.manifest.copy(
            formatVersion = "1.0",
            features = ManifestFeatures(required = Features.ALWAYS_REQUIRED, optional = content.manifest.features.optional - Features.TERM_CATEGORIES),
        )
        val read = ProjectPackageReader.open(PackageWriter.zip(PackagePaths.MIME_PROJECT, old, content.files))
        assertTrue(read is PackageOpen.Ready)
        val doc = (read as PackageOpen.Ready).pkg.doc
        assertEquals(listOf(c1, c2), doc.project.termCategories)
        assertEquals(emptyList<String>(), read.pkg.appliedUpgrades)
    }

    /** What 0.9.2's decoder does with a property it does not declare: moves it into `ext._unknown` (UnknownProps.fold). */
    private fun foldAs092(obj: JsonObject, vararg unknown: String): JsonObject {
        val moved = obj.filterKeys { it in unknown }
        if (moved.isEmpty()) return obj
        val ext = obj["ext"] as? JsonObject ?: JsonObject(emptyMap())
        val prev = ext["_unknown"] as? JsonObject ?: JsonObject(emptyMap())
        return JsonObject(obj - unknown.toSet() + ("ext" to JsonObject(ext + ("_unknown" to JsonObject(prev + moved)))))
    }

    @Test
    fun `0_9_2 opens and saves a 1_1 file without losing the categories`() {
        val bytes = Fixtures.export(withCategories())
        // 0.9.2 opens it: minReaderVersion 1.0 ≤ its 1.0, and the new feature is optional (0.9.2's KNOWN set).
        val manifest = CivilightJson.decode(FileManifest.serializer(), ZipCodec.read(bytes)[PackagePaths.MANIFEST]!!.toString(Charsets.UTF_8))
        val known092 = setOf(
            "story.blocks", "changes", "time.base-interval", "fields.custom", "maps.gen", "checks.ack", "tombstones",
            "deletions", "trash", "recorder", "recorder.audio", "gallery", "versions",
        )
        val check = NewerFileCheck.of(manifest, appMax = FormatVersion(1, 0), knownFeatures = known092)
        assertFalse(check.refused)
        assertEquals(listOf(Features.TERM_CATEGORIES), check.unknownOptional)
        // 0.9.2's chain (latest 1.0, no steps) returns a 1.1 file unchanged.
        val files: Map<String, JsonElement> = mapOf(PackagePaths.PROJECT to json(bytes, PackagePaths.PROJECT))
        assertEquals(files, UpgradeChain(FormatVersion(1, 0), emptyList()).upgrade(FormatVersion(1, 1), files).files)

        // 0.9.2 decodes: the new properties land in `ext._unknown`; its save hoists them back.
        val project092 = CivilightJson.decodeElement(Project.serializer(), foldAs092(json(bytes, PackagePaths.PROJECT), "termCategories"))
        assertEquals(emptyList<TermCategory>(), project092.termCategories)
        assertNotNull(project092.ext?.get("_unknown")?.jsonObject?.get("termCategories"))
        val savedProject = CivilightJson.encodeElement(Project.serializer(), project092)
        assertEquals(listOf(c1, c2), CivilightJson.decodeElement(Project.serializer(), savedProject).termCategories)

        val termJson = json(bytes, PackagePaths.WORLD)["terms"]!!.let { it as kotlinx.serialization.json.JsonArray }
            .map { it.jsonObject }.single { it["key"].toString().contains(K.TERM_ORIGINIUM_LANTERN) }
        val term092 = CivilightJson.decodeElement(Term.serializer(), foldAs092(termJson, "categoryKeys"))
        assertEquals(emptyList<String>(), term092.categoryKeys)
        val savedTerm = CivilightJson.encodeElement(Term.serializer(), term092)
        assertEquals(listOf("CAT-1", "CAT-2"), CivilightJson.decodeElement(Term.serializer(), savedTerm).categoryKeys)
        assertEquals(termJson, savedTerm)
    }

    @Test
    fun `the current chain reads a 1_0 file without a step`() {
        val files: Map<String, JsonElement> = mapOf(PackagePaths.PROJECT to json(Fixtures.export(Fixtures.example()), PackagePaths.PROJECT))
        val up = UpgradeChain.CURRENT.upgrade(FormatVersion(1, 0), files)
        assertEquals(files, up.files)
        assertEquals(emptyList<Any>(), up.applied)
        assertEquals(FormatVersion(1, 1), FormatVersion.CURRENT)
    }

    @Test
    fun `the recorder file says 1_1 and stays readable by 1_0`() {
        val bytes = RecorderPackage.write(Fixtures.recorder(), includeHidden = false, includeAudio = false, audio = { null }, writtenBy = "t", writtenAt = Fixtures.NOW)
        val manifest = CivilightJson.decode(FileManifest.serializer(), ZipCodec.read(bytes)[PackagePaths.MANIFEST]!!.toString(Charsets.UTF_8))
        assertEquals("1.1", manifest.formatVersion)
        assertEquals("1.0", manifest.minReaderVersion)
        assertFalse(NewerFileCheck.of(manifest, appMax = FormatVersion(1, 0)).refused)
    }
}
