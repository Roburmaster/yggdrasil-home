package no.yggdrasil.wallpanel.system

import android.util.Log
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/** A short local log for the diagnostics page. Never holds sessions, codes or page contents. */
object PanelLog {
    private const val MAX_LINES = 300
    private const val MAX_FILE = 128 * 1024L
    private val lines = ArrayDeque<String>()
    private var file: File? = null

    @Synchronized
    fun open(directory: File) {
        val log = File(directory, "panel.log")
        file = log
        runCatching {
            if (log.length() > MAX_FILE) log.writeText(log.readLines().takeLast(MAX_LINES).joinToString("\n", postfix = "\n"))
            if (log.exists()) lines.addAll(log.readLines().takeLast(MAX_LINES))
        }
    }

    @Synchronized
    fun add(message: String) {
        Log.i("WallPanel", message)
        val line = SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.ROOT).format(Date()) + "  " + message
        lines.addLast(line)
        if (lines.size > MAX_LINES) lines.removeFirst()
        runCatching {
            val log = file ?: return
            if (log.length() > MAX_FILE) log.writeText(lines.joinToString("\n", postfix = "\n")) else log.appendText(line + "\n")
        }
    }

    @Synchronized
    fun recent(count: Int = 80): List<String> = lines.takeLast(count)
}
