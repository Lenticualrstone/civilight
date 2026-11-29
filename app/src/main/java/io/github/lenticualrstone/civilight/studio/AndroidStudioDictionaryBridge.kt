package io.github.lenticualrstone.civilight.studio

import android.content.Context
import android.database.sqlite.SQLiteDatabase
import io.github.lenticualrstone.civilight.ui.feature.KoreanDictEntry
import io.github.lenticualrstone.civilight.ui.feature.StudioDictionaryBridge
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import java.io.File

/**
 * (0.8.1) Offline 365,013-entry Korean dictionary & synonym engine backed by `assets/korean_dict.db`.
 * Lazily extracts the indexed SQLite DB once into `filesDir` and serves prefix + exact + synonym lookups in < 2 ms.
 */
class AndroidStudioDictionaryBridge(
    private val context: Context,
) : StudioDictionaryBridge {
    private val initMutex = Mutex()
    @Volatile
    private var db: SQLiteDatabase? = null

    override val available: Boolean by lazy {
        runCatching { context.assets.open(ASSET_NAME).use { true } }.getOrDefault(false)
    }

    override suspend fun lookup(query: String, limit: Int): List<KoreanDictEntry> = withContext(Dispatchers.IO) {
        val q = query.trim()
        if (q.isEmpty()) return@withContext emptyList()
        val database = ensureOpen() ?: return@withContext emptyList()
        val cap = limit.coerceIn(1, 50)
        val results = ArrayList<KoreanDictEntry>(cap)
        val seen = HashSet<String>(cap)

        // 1. Fast B-tree index prefix scan (exact matches appear first)
        runCatching {
            database.rawQuery(
                "SELECT word, pos, hanja, definition, gloss, synonyms FROM entries " +
                    "WHERE word >= ? AND word < ? ORDER BY CASE WHEN word = ? THEN 0 ELSE 1 END, length(word), id LIMIT ?",
                arrayOf(q, q + "\uFFFF", q, cap.toString()),
            ).use { cursor ->
                while (cursor.moveToNext()) {
                    val word = cursor.getString(0)
                    val pos = cursor.getString(1)
                    val hanja = cursor.getString(2)
                    val def = cursor.getString(3)
                    val gloss = cursor.getString(4)
                    val synsRaw = cursor.getString(5)
                    val key = "$word|$pos|${def.take(24)}"
                    if (seen.add(key)) {
                        results += KoreanDictEntry(
                            word = word,
                            pos = pos,
                            hanja = hanja,
                            definition = def,
                            gloss = gloss,
                            synonyms = synsRaw.split(',').map { it.trim() }.filter { it.isNotEmpty() },
                        )
                    }
                }
            }
        }

        // 2. If few headword matches, also search synonym/gloss mentions for literary phrasing inspiration
        if (results.size < cap && q.length >= 2) {
            val remaining = cap - results.size
            runCatching {
                database.rawQuery(
                    "SELECT word, pos, hanja, definition, gloss, synonyms FROM entries " +
                        "WHERE synonyms LIKE ? LIMIT ?",
                    arrayOf("%$q%", remaining.toString()),
                ).use { cursor ->
                    while (cursor.moveToNext()) {
                        val word = cursor.getString(0)
                        val pos = cursor.getString(1)
                        val hanja = cursor.getString(2)
                        val def = cursor.getString(3)
                        val gloss = cursor.getString(4)
                        val synsRaw = cursor.getString(5)
                        val key = "$word|$pos|${def.take(24)}"
                        if (seen.add(key)) {
                            results += KoreanDictEntry(
                                word = word,
                                pos = pos,
                                hanja = hanja,
                                definition = def,
                                gloss = gloss,
                                synonyms = synsRaw.split(',').map { it.trim() }.filter { it.isNotEmpty() },
                            )
                        }
                    }
                }
            }
        }
        results
    }

    private suspend fun ensureOpen(): SQLiteDatabase? {
        db?.takeIf { it.isOpen }?.let { return it }
        return initMutex.withLock {
            db?.takeIf { it.isOpen }?.let { return@withLock it }
            runCatching {
                val target = File(context.filesDir, DB_FILE_NAME)
                val marker = File(context.filesDir, "$DB_FILE_NAME.ready")
                if (!target.exists() || !marker.exists() || target.length() < 1024L) {
                    val tmp = File(context.filesDir, "$DB_FILE_NAME.tmp")
                    context.assets.open(ASSET_NAME).use { input ->
                        tmp.outputStream().use { output -> input.copyTo(output, bufferSize = 65_536) }
                    }
                    if (target.exists()) target.delete()
                    tmp.renameTo(target)
                    marker.writeText("v1")
                }
                SQLiteDatabase.openDatabase(target.absolutePath, null, SQLiteDatabase.OPEN_READONLY).also {
                    db = it
                }
            }.getOrNull()
        }
    }

    companion object {
        private const val ASSET_NAME = "korean_dict.db"
        private const val DB_FILE_NAME = "korean_dict_v1.db"
    }
}
