package io.github.lenticualrstone.civilight.scene3d.shader

import org.junit.Assume.assumeTrue
import org.junit.Assert.fail
import org.junit.Test
import java.io.File
import java.util.concurrent.TimeUnit

/**
 * Compiles and links every program of [ShaderCatalog] with glslangValidator (GLSL ES 3.00 rules). Skipped, with a
 * warning, when the binary is not installed. Set `GLSLANG` to point at another binary.
 */
class GlslCompileTest {
    private fun validator(): File? {
        val env = System.getenv("GLSLANG")?.let(::File)
        return listOfNotNull(env, File("/opt/homebrew/bin/glslangValidator"), File("/usr/local/bin/glslangValidator"), File("/usr/bin/glslangValidator"))
            .firstOrNull { it.canExecute() }
    }

    @Test
    fun allProgramsCompileAndLink() {
        val bin = validator()
        if (bin == null) System.err.println("WARNING: glslangValidator not found — shaders were NOT compiled")
        assumeTrue("glslangValidator not installed", bin != null)
        val dir = kotlin.io.path.createTempDirectory("glsl").toFile()
        val failures = StringBuilder()
        for (p in ShaderCatalog.all) {
            val name = p.key.replace(Regex("[^A-Za-z0-9_]"), "_")
            val v = File(dir, "$name.vert").apply { writeText(p.vertex) }
            val f = File(dir, "$name.frag").apply { writeText(p.fragment) }
            // compile each stage, then link both (checks varyings and uniform block agreement)
            for (args in listOf(listOf(v.path), listOf(f.path), listOf("-l", v.path, f.path))) {
                val proc = ProcessBuilder(listOf(bin!!.path) + args).redirectErrorStream(true).start()
                val out = proc.inputStream.bufferedReader().readText()
                proc.waitFor(60, TimeUnit.SECONDS)
                if (proc.exitValue() != 0) failures.append("── ${p.key} ${args.joinToString(" ") { File(it).name }}\n$out\n")
            }
        }
        dir.deleteRecursively()
        if (failures.isNotEmpty()) fail("GLSL errors:\n$failures")
    }
}
