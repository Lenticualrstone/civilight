package io.github.lenticualrstone.civilight.shell

import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * Guards every `Route` / `SheetKey` / `NavKey` declaration across all modules against:
 * 1) Missing `@Serializable` (which causes `SheetHostLayout` / `RouteCodec.encode` to crash immediately on open)
 * 2) `private` visibility (which breaks reflective lookup and R8 keep rules on `$Companion.serializer()`).
 */
class SheetKeySerializationLintTest {
    @Test
    fun allNavKeysAndSheetKeysAreSerializableAndNonPrivate() {
        val repoRoot = generateSequence(File(System.getProperty("user.dir") ?: ".")) { it.parentFile }
            .firstOrNull { File(it, "settings.gradle.kts").exists() }
            ?: error("Could not locate repository root")

        val declPattern = Regex(
            """(@(?:kotlinx\.serialization\.)?Serializable\s+)?((?:public|internal|private)\s+)?(?:data\s+)?(?:class|object)\s+([A-Za-z0-9_]+)(?:\s*\([^)]*\))?\s*:\s*([A-Za-z0-9_.,\s]+)""",
            setOf(RegexOption.DOT_MATCHES_ALL),
        )
        val navSupertypes = setOf(
            "SheetKey",
            "Route",
            "NavKey",
            "ProjectRoute",
            "io.github.lenticualrstone.civilight.navigation.SheetKey",
            "io.github.lenticualrstone.civilight.navigation.Route",
            "androidx.navigation3.runtime.NavKey",
        )

        val violations = mutableListOf<String>()
        var checkedCount = 0

        repoRoot.walkTopDown()
            .onEnter { dir -> dir.name != "build" && dir.name != ".gradle" && dir.name != ".git" }
            .filter { it.isFile && it.extension == "kt" && "/src/main/" in it.invariantSeparatorsPath }
            .forEach { file ->
                if (file.name == "SceneCreate.kt") return@forEach // domain sealed result named ReadOnly, not NavKey
                val text = file.readText()
                for (match in declPattern.findAll(text)) {
                    val ser = match.groupValues[1]
                    val vis = match.groupValues[2].trim().ifEmpty { "public" }
                    val name = match.groupValues[3]
                    val supers = match.groupValues[4].split(",").map { it.trim() }
                    if (supers.any { it in navSupertypes }) {
                        checkedCount++
                        val relPath = file.relativeTo(repoRoot).invariantSeparatorsPath
                        val lineNo = text.take(match.range.first).count { it == '\n' } + 1
                        if (ser.isBlank()) {
                            violations += "$relPath:$lineNo ($name) missing @Serializable"
                        }
                        if (vis == "private") {
                            violations += "$relPath:$lineNo ($name) must be internal or public, not private"
                        }
                    }
                }
            }

        assertTrue("Expected at least 150 NavKey/SheetKey declarations, found $checkedCount", checkedCount >= 150)
        assertTrue(
            "Found NavKey/SheetKey serialization or visibility violations:\n" + violations.joinToString("\n"),
            violations.isEmpty(),
        )
    }
}
