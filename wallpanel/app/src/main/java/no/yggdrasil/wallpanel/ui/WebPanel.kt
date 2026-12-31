package no.yggdrasil.wallpanel.ui

import android.annotation.SuppressLint
import android.graphics.Bitmap
import android.net.ConnectivityManager
import android.net.Network
import android.net.http.SslError
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.View
import android.view.ViewGroup
import android.webkit.JsResult
import android.webkit.RenderProcessGoneDetail
import android.webkit.SslErrorHandler
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebStorage
import android.webkit.WebView
import android.webkit.WebViewClient
import android.webkit.WebViewRenderProcess
import android.webkit.WebViewRenderProcessClient
import android.widget.FrameLayout
import androidx.webkit.ScriptHandler
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import no.yggdrasil.wallpanel.core.ProbeResult
import no.yggdrasil.wallpanel.core.RecoveryPolicy
import no.yggdrasil.wallpanel.core.RestartBudget
import no.yggdrasil.wallpanel.core.ServerAddress
import no.yggdrasil.wallpanel.data.SessionStore
import no.yggdrasil.wallpanel.net.ProbeReport
import no.yggdrasil.wallpanel.panel
import no.yggdrasil.wallpanel.system.PanelLog
import java.util.concurrent.Executors

enum class PanelProblem { SETUP, OFFLINE, SERVER, CERTIFICATE, CLOCK, BROWSER }

/** Shows Yggdrasil Home and brings it back when the network, the server or the browser fails. */
class WebPanel(
    private val container: FrameLayout,
    private val onProblem: (PanelProblem?) -> Unit,
    private val probe: (ServerAddress, String?) -> ProbeReport = { address, session ->
        container.context.panel.probe(address, session)
    },
) {
    private val context = container.context
    private val settings = context.panel.settings
    private val session = context.panel.session
    private val runtime = context.panel.runtime
    private val handler = Handler(Looper.getMainLooper())
    private val worker = Executors.newSingleThreadExecutor()
    private val connectivity = context.getSystemService(ConnectivityManager::class.java)
    private val recovery = RecoveryPolicy()
    private val rendererBudget = RestartBudget(3, 10 * 60_000L)
    private var web: WebView? = null
    private var sessionScript: ScriptHandler? = null
    private var address: ServerAddress? = null
    private var shown: String? = null
    private var dark = false
    private var closed = false
    private var probing = false
    private var loadStarted = 0L
    private var certificateProblem = false

    private val probeSoon = Runnable { runProbe() }
    private val network = object : ConnectivityManager.NetworkCallback() {
        override fun onAvailable(network: Network) = scheduleProbe(500)
    }

    init {
        connectivity.registerDefaultNetworkCallback(network)
    }

    /** Loads the page if the address, the certificate or the test mode changed since last time. */
    fun refresh() {
        val target = if (runtime.testPage) TEST_PAGE else settings.address?.url
        val key = target + "|" + settings.authority?.fingerprint
        if (key == shown && !session.clearPage) return
        shown = key
        address = if (runtime.testPage) null else settings.address
        load()
    }

    fun reload(reason: String) {
        PanelLog.add("Reloading: $reason")
        load()
    }

    fun setDark(value: Boolean) {
        if (dark == value) return
        dark = value
        applyDark()
        // Contact may have been lost unnoticed, so check as soon as someone is there.
        if (!value) scheduleProbe(0)
    }

    /** Stops drawing but keeps the page and its live connection, so it is there at once on waking. */
    private fun applyDark() {
        val view = web ?: return
        view.visibility = if (dark) View.INVISIBLE else View.VISIBLE
        if (dark) view.onPause() else view.onResume()
    }

    fun close() {
        closed = true
        connectivity.unregisterNetworkCallback(network)
        handler.removeCallbacksAndMessages(null)
        worker.shutdownNow()
        discardWebView()
    }

    private fun load() {
        handler.removeCallbacks(probeSoon)
        certificateProblem = false
        recovery.pageStarted()
        loadStarted = SystemClock.elapsedRealtime()
        if (session.clearPage) {
            // Also covers earlier addresses. The script in offerSession makes sure of the current one.
            discardWebView()
            WebStorage.getInstance().deleteAllData()
        }
        if (runtime.testPage) {
            onProblem(null)
            browser()?.loadUrl(TEST_PAGE)
            return
        }
        val target = address
        if (target == null) {
            discardWebView()
            onProblem(PanelProblem.SETUP)
            return
        }
        val view = browser() ?: return
        view.clearSslPreferences()
        offerSession(view, target)
        view.loadUrl(target.url)
        scheduleProbe(4000)
    }

    /** Puts the remembered pairing back, or removes a forgotten one, before the dashboard's own code looks for it. */
    private fun offerSession(view: WebView, target: ServerAddress) {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) return
        removeStartScript()
        val script = startScript() ?: return
        sessionScript = WebViewCompat.addDocumentStartJavaScript(view, script, setOf(target.origin))
    }

    private fun removeStartScript() {
        if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) sessionScript?.remove()
        sessionScript = null
    }

    private fun startScript() = if (session.clearPage) FORGET_SCRIPT else session.current?.let(::sessionScript)

    private fun browser(): WebView? {
        web?.let { return it }
        return try {
            createWebView().also {
                web = it
                container.addView(it, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
                applyDark()
            }
        } catch (e: Exception) {
            // Happens while Android is replacing its WebView package.
            PanelLog.add("WebView unavailable: $e")
            recovery.pageFailed()
            onProblem(PanelProblem.BROWSER)
            handler.postDelayed({ if (!closed) load() }, 30_000)
            null
        }
    }

    @SuppressLint("SetJavaScriptEnabled") // Yggdrasil Home is a JavaScript application.
    private fun createWebView() = WebView(context).apply {
        setBackgroundColor(Palette.BACKGROUND)
        overScrollMode = View.OVER_SCROLL_NEVER
        isLongClickable = false
        setOnLongClickListener { true }
        this.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            useWideViewPort = true
            allowFileAccess = false
            allowContentAccess = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            textZoom = 100
            setSupportZoom(false)
            setSupportMultipleWindows(false)
            setGeolocationEnabled(false)
        }
        // The page stays invisible for hours. Do not let Android throw it away first.
        setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false)
        webViewRenderProcessClient = HangWatcher()
        webChromeClient = Chrome()
        webViewClient = Client()
    }

    private fun discardWebView() {
        val view = web ?: return
        web = null
        sessionScript = null
        container.removeView(view)
        view.destroy()
    }

    private fun scheduleProbe(delay: Long) {
        handler.removeCallbacks(probeSoon)
        if (!closed) handler.postDelayed(probeSoon, delay)
    }

    private fun runProbe() {
        val target = address ?: return
        if (probing) return
        probing = true
        val used = session.current
        worker.execute {
            val report = probe(target, used)
            handler.post {
                probing = false
                if (!closed && target == address) probed(report, used)
            }
        }
    }

    private fun probed(report: ProbeReport, used: String?) {
        val before = runtime.lastProbe?.result
        runtime.lastProbe = report
        if (report.result != before) PanelLog.add("Server: ${report.result} ${report.detail.orEmpty()}")

        if (recovery.page == RecoveryPolicy.PageState.LOADING && SystemClock.elapsedRealtime() - loadStarted > LOAD_TIMEOUT) {
            web?.stopLoading()
            recovery.pageFailed()
        }
        val restored = recovery.probed(report.result)
        val expired = report.result == ProbeResult.UNPAIRED && used != null && used == session.current
        // The server may have been updated while it was away. An old pairing page can lack the lasting choice.
        val stalePairing = report.result == ProbeResult.UNPAIRED && before?.answered == false &&
            recovery.page == RecoveryPolicy.PageState.LOADED
        if (expired) session.reject()
        when {
            expired -> reload("the pairing has ended")
            restored -> reload("contact restored")
            stalePairing -> reload("the pairing page may be old")
            else -> {
                if (recovery.page == RecoveryPolicy.PageState.FAILED) onProblem(problem(report.result))
                scheduleProbe(recovery.nextProbe(dark))
            }
        }
    }

    private fun problem(result: ProbeResult) = when {
        result == ProbeResult.CLOCK -> PanelProblem.CLOCK
        certificateProblem || result == ProbeResult.UNTRUSTED -> PanelProblem.CERTIFICATE
        result == ProbeResult.SERVER_ERROR -> PanelProblem.SERVER
        else -> PanelProblem.OFFLINE
    }

    private fun pageFailed(problem: PanelProblem) {
        recovery.pageFailed()
        onProblem(problem)
        scheduleProbe(recovery.nextProbe(dark))
    }

    private inner class Client : WebViewClient() {
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            // The panel shows Yggdrasil Home and nothing else.
            val allowed = if (runtime.testPage) request.url.toString() == TEST_PAGE else address?.owns(request.url.toString()) == true
            if (!allowed) PanelLog.add("Blocked a link to ${request.url.host}")
            return !allowed
        }

        override fun onPageStarted(view: WebView, url: String, favicon: Bitmap?) {
            // After a failure only our own load() may start over. Android's error page also arrives here.
            if (recovery.page != RecoveryPolicy.PageState.FAILED) {
                recovery.pageStarted()
                loadStarted = SystemClock.elapsedRealtime()
                val target = address
                if (!WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT) && target?.owns(url) == true) {
                    startScript()?.let { view.evaluateJavascript(it, null) }
                }
            }
        }

        override fun onPageFinished(view: WebView, url: String) {
            recovery.pageFinished()
            if (recovery.page != RecoveryPolicy.PageState.LOADED) return
            onProblem(null)
            if (address?.owns(url) != true) return
            if (session.clearPage) {
                // Once only, or it would also remove the next pairing.
                removeStartScript()
                session.pageCleared()
                PanelLog.add("The pairing is forgotten")
            }
            view.evaluateJavascript("sessionStorage.getItem('${SessionStore.PAGE_KEY}')") { session.remember(it?.trim('"')) }
            scheduleProbe(1500)
        }

        override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
            if (request.isForMainFrame) {
                PanelLog.add("Page failed: ${error.errorCode} ${error.description}")
                pageFailed(if (certificateProblem) PanelProblem.CERTIFICATE else PanelProblem.OFFLINE)
            }
        }

        override fun onReceivedHttpError(view: WebView, request: WebResourceRequest, response: WebResourceResponse) {
            if (request.isForMainFrame) pageFailed(PanelProblem.SERVER)
        }

        /**
         * Android does not know the household's own authority, so it asks here. The certificate is
         * checked in full against the authority the user imported. Everything else is refused.
         */
        @SuppressLint("WebViewClientOnReceivedSslError") // Proceeds only after a complete check.
        override fun onReceivedSslError(view: WebView, handler: SslErrorHandler, error: SslError) {
            val target = address
            val leaf = error.certificate.x509Certificate
            val refusal = when {
                target == null || !target.owns(error.url) -> "unexpected address"
                leaf == null -> "no certificate"
                else -> settings.authority.let { authority ->
                    if (authority == null) "no household certificate imported"
                    else runCatching { authority.verify(leaf, target.host) }.exceptionOrNull()?.toString()
                }
            }
            if (refusal == null) return handler.proceed()
            handler.cancel()
            PanelLog.add("Certificate refused: $refusal")
            if (target?.owns(error.url) != true) return
            certificateProblem = true
            pageFailed(PanelProblem.CERTIFICATE)
        }

        override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
            runtime.rendererCrashes++
            PanelLog.add(if (detail.didCrash()) "The browser crashed" else "Android stopped the browser to free memory")
            if (view !== web) return true
            discardWebView()
            if (rendererBudget.allow(SystemClock.elapsedRealtime())) {
                handler.postDelayed({ if (!closed) load() }, 1000)
            } else {
                recovery.pageFailed()
                onProblem(PanelProblem.BROWSER)
                handler.postDelayed({ if (!closed) load() }, 60_000)
            }
            return true
        }
    }

    private class Chrome : WebChromeClient() {
        // The dashboard asks before leaving with unsaved edits. Nobody is there to answer.
        override fun onJsBeforeUnload(view: WebView, url: String, message: String, result: JsResult): Boolean {
            result.confirm()
            return true
        }
    }

    /** Ends a browser that has not answered for half a minute. onRenderProcessGone then rebuilds it. */
    private class HangWatcher : WebViewRenderProcessClient() {
        private var since = 0L

        override fun onRenderProcessUnresponsive(view: WebView, renderer: WebViewRenderProcess?) {
            val now = SystemClock.elapsedRealtime()
            if (since == 0L) since = now
            if (now - since > 30_000) {
                PanelLog.add("The browser stopped responding")
                since = 0
                renderer?.terminate()
            }
        }

        override fun onRenderProcessResponsive(view: WebView, renderer: WebViewRenderProcess?) {
            since = 0
        }
    }

    companion object {
        const val TEST_PAGE = "file:///android_asset/test/index.html"
        private const val LOAD_TIMEOUT = 60_000L
        const val FORGET_SCRIPT = "try{localStorage.removeItem('${SessionStore.PAGE_KEY}');sessionStorage.removeItem('${SessionStore.PAGE_KEY}')}catch(e){}"

        fun sessionScript(value: String): String {
            require(SessionStore.valid(value))
            val key = SessionStore.PAGE_KEY
            return "try{if(!sessionStorage.getItem('$key'))sessionStorage.setItem('$key','$value')}catch(e){}"
        }
    }
}
