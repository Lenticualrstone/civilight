package io.github.lenticualrstone.civilight.shell

import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/**
 * Guards every `Route` / `SheetKey` / `NavKey` declaration across all modules against:
 * 1) Missing `@Serializable` (which causes `SheetHostLayout` / `RouteCodec.encode` to crash immediately on open)
 * 2) `private` visibility (which breaks reflective lookup and R8 keep rules on `$Companion.serializer()`).
 *
 * The declaration head is matched first, then the constructor is skipped with balanced parentheses (default
 * values may hold calls) and the supertype list is read up to `{` or the end of the line. The list may only
 * continue on the next line after a comma, so it never swallows the next declaration (0.9: the old pattern
 * let `\s` cross newlines and skipped keys such as `ProfileTabsSheet` and `EventChangeSheet`). Sub-interfaces
 * of the nav types (`StoryRoute`, `CastRoute` …) are found the same way and count as nav supertypes.
 */
class SheetKeySerializationLintTest {
    @Test
    fun allNavKeysAndSheetKeysAreSerializableAndNonPrivate() {
        val repoRoot = generateSequence(File(System.getProperty("user.dir") ?: ".")) { it.parentFile }
            .firstOrNull { File(it, "settings.gradle.kts").exists() }
            ?: error("Could not locate repository root")

        val sources = repoRoot.walkTopDown()
            .onEnter { dir -> dir.name != "build" && dir.name != ".gradle" && dir.name != ".git" }
            .filter { it.isFile && it.extension == "kt" && "/src/main/" in it.invariantSeparatorsPath }
            // SceneCreate.kt: a domain sealed result named ReadOnly, not a NavKey.
            .filter { it.name != "SceneCreate.kt" }
            .map { it to it.readText() }
            .toList()

        val navSupertypes = mutableSetOf("SheetKey", "Route", "NavKey")
        // Interfaces extending a nav type (transitively) are nav types too.
        do {
            val before = navSupertypes.size
            sources.forEach { (_, text) ->
                Decls.find(text, interfaces = true).forEach { d -> if (d.supers.any { it in navSupertypes }) navSupertypes += d.name }
            }
        } while (navSupertypes.size != before)

        val violations = mutableListOf<String>()
        val checked = mutableSetOf<String>()
        var checkedCount = 0

        sources.forEach { (file, text) ->
            for (d in Decls.find(text, interfaces = false)) {
                if (d.supers.none { it in navSupertypes }) continue
                checked += d.name
                checkedCount++
                val relPath = file.relativeTo(repoRoot).invariantSeparatorsPath
                val lineNo = text.take(d.start).count { it == '\n' } + 1
                if (!d.serializable) violations += "$relPath:$lineNo (${d.name}) missing @Serializable"
                if (d.visibility == "private") violations += "$relPath:$lineNo (${d.name}) must be internal or public, not private"
            }
        }

        // Keys the old pattern skipped; each must be checked now.
        val formerlySkipped = listOf(
            "ProfileTabsSheet", "ProjectOneLinerSheet", "RenameSheet", "KindEditSheet", "CustomFieldsEditorSheet",
            "CondPositionSheet", "BasisPickSheet", "EventChangeSheet", "SpeakerFocusSheetKey", "LibrarySearch",
        )
        val missed = formerlySkipped.filter { it !in checked }
        assertTrue("Declarations not checked: $missed", missed.isEmpty())
        assertTrue("Expected at least 150 NavKey/SheetKey declarations, found $checkedCount", checkedCount >= 150)
        assertTrue(
            "Found NavKey/SheetKey serialization or visibility violations:\n" + violations.joinToString("\n"),
            violations.isEmpty(),
        )
    }

    private data class Decl(val name: String, val start: Int, val serializable: Boolean, val visibility: String, val supers: List<String>)

    private object Decls {
        private val head = Regex(
            """((?:@[A-Za-z0-9_.]+(?:\([^()\n]*\))?[ \t]*\r?\n?[ \t]*)*)""" +
                """\b((?:public|internal|private|protected)[ \t]+)?""" +
                """((?:(?:data|sealed|abstract|open|inner|value|enum|annotation|fun)[ \t]+)*)""" +
                """(class|object|interface)[ \t]+([A-Za-z0-9_]+)""",
        )
        private val serializable = Regex("""@(?:kotlinx\.serialization\.)?Serializable\b""")

        fun find(text: String, interfaces: Boolean): List<Decl> = head.findAll(text).mapNotNull { m ->
            val kind = m.groupValues[4]
            if ((kind == "interface") != interfaces) return@mapNotNull null
            Decl(
                name = m.groupValues[5],
                start = m.range.first,
                serializable = serializable.containsMatchIn(m.groupValues[1]),
                visibility = m.groupValues[2].trim().ifEmpty { "public" },
                supers = supertypes(text, m.range.last + 1),
            )
        }.toList()

        /** The supertype names after a declaration head ending at [from]; empty when there is no `:`. */
        private fun supertypes(text: String, from: Int): List<String> {
            var i = from
            fun skipBlank() { while (i < text.length && text[i].isWhitespace()) i++ }
            fun skipBalanced(open: Char, close: Char) {
                var depth = 0
                var quote: Char? = null
                while (i < text.length) {
                    val c = text[i]
                    when {
                        quote != null -> if (c == '\\') i++ else if (c == quote) quote = null
                        c == '"' || c == '\'' -> quote = c
                        c == open -> depth++
                        c == close -> { depth--; if (depth == 0) { i++; return } }
                    }
                    i++
                }
            }
            skipBlank()
            if (i < text.length && text[i] == '<') skipBalanced('<', '>')
            skipBlank()
            Regex("""^(?:(?:public|internal|private|protected)\s+)?constructor\b""").find(text.substring(i, minOf(text.length, i + 40)))
                ?.let { i += it.range.last + 1; skipBlank() }
            if (i < text.length && text[i] == '(') skipBalanced('(', ')')
            while (i < text.length && (text[i] == ' ' || text[i] == '\t')) i++
            if (i >= text.length || text[i] != ':') return emptyList()
            i++
            val list = StringBuilder()
            var depth = 0
            while (i < text.length) {
                val c = text[i]
                if (c == '<' || c == '(') depth++
                if (c == '>' || c == ')') depth--
                if (depth == 0 && (c == '{' || c == '=')) break
                if (depth == 0 && c == '\n' && !list.trimEnd().endsWith(",")) break
                list.append(c)
                i++
            }
            return list.toString()
                .replace(Regex("""<[^<>]*>"""), "")
                .replace(Regex("""\([^()]*\)"""), "")
                .split(",")
                .map { it.trim().removePrefix("io.github.lenticualrstone.civilight.navigation.").removePrefix("androidx.navigation3.runtime.") }
                .map { it.substringBefore(" by ").trim() }
                .filter { it.isNotEmpty() }
        }
    }
}
