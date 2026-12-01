package io.github.lenticualrstone.civilight.scene3d

internal object Fixtures {
    fun lines(name: String): List<String> {
        val s = Fixtures::class.java.getResourceAsStream("/parity/$name") ?: error("missing fixture $name")
        return s.bufferedReader().readLines().filter { it.isNotBlank() }
    }
}
