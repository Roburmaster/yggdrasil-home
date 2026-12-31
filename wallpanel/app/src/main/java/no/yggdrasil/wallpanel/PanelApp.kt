package no.yggdrasil.wallpanel

import android.annotation.SuppressLint
import android.app.Application
import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.os.LocaleList
import android.os.Process
import no.yggdrasil.wallpanel.core.RestartBudget
import no.yggdrasil.wallpanel.core.ServerAddress
import no.yggdrasil.wallpanel.core.UpdateException
import no.yggdrasil.wallpanel.core.UpdateFault
import no.yggdrasil.wallpanel.data.SessionStore
import no.yggdrasil.wallpanel.data.Settings
import no.yggdrasil.wallpanel.net.AppDownload
import no.yggdrasil.wallpanel.net.ServerProbe
import no.yggdrasil.wallpanel.system.PanelLog
import no.yggdrasil.wallpanel.system.PanelRuntime
import no.yggdrasil.wallpanel.system.Updater
import java.util.Locale

class PanelApp : Application() {
    lateinit var settings: Settings
        private set
    lateinit var session: SessionStore
        private set
    lateinit var updater: Updater
        private set
    val runtime by lazy { PanelRuntime(this, settings).also { it.onTick = updater::tick } }

    override fun onCreate() {
        super.onCreate()
        PanelLog.open(filesDir)
        settings = Settings(this)
        session = SessionStore(this, settings).also { it.load() }
        updater = Updater(
            this, settings,
            offer = { runtime.lastProbe?.release },
            canRestart = { runtime.kiosk.canReopen },
            quiet = { runtime.isQuiet(it) },
            fetch = { release, file ->
                val address = settings.address ?: throw UpdateException(UpdateFault.NETWORK, "No address")
                AppDownload().run(address, settings.authority, session.current, release, file)
            },
        )
        restartAfterCrash()
        PanelLog.add("Started version ${BuildConfig.VERSION_NAME}")
    }

    /** Asks the server for its status. Blocks, so never call it on the main thread. */
    fun probe(address: ServerAddress, session: String?) =
        ServerProbe().run(address, settings.authority, session, updater.report(), runtime.reading.report())

    @SuppressLint("ApplySharedPref") // The process ends on the next line.
    private fun restartAfterCrash() {
        val next = Thread.getDefaultUncaughtExceptionHandler()
        Thread.setDefaultUncaughtExceptionHandler { thread, error ->
            var restarting = false
            try {
                PanelLog.add("Crash in ${thread.name}: " + error.stackTraceToString().lines().take(12).joinToString(" | "))
                val history = settings.prefs.getString("crashes", "").orEmpty().split(",").mapNotNull { it.toLongOrNull() }
                val budget = RestartBudget(3, 10 * 60_000L, history)
                if (settings.restartAfterCrash && budget.allow(System.currentTimeMillis())) {
                    settings.prefs.edit().putString("crashes", budget.history.joinToString(",")).commit()
                    startActivity(
                        Intent(this, MainActivity::class.java)
                            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK),
                    )
                    restarting = true
                }
            } catch (_: Throwable) {
                // Leave it to Android below.
            }
            if (restarting) Process.killProcess(Process.myPid()) else next?.uncaughtException(thread, error)
        }
    }

    companion object {
        /** Applies the app's own language choice, independent of the tablet's. */
        fun localized(base: Context): Context {
            val language = Settings(base).language
            if (language.isEmpty()) return base
            val locale = Locale.forLanguageTag(language)
            return base.createConfigurationContext(Configuration(base.resources.configuration).apply { setLocales(LocaleList(locale)) })
        }
    }
}

val Context.panel get() = applicationContext as PanelApp
