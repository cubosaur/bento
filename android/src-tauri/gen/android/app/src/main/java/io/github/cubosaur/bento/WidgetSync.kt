package io.github.cubosaur.bento

import android.annotation.SuppressLint
import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import android.graphics.Bitmap
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient

/**
 * Bento is asked how things are, for the widgets (Widgets.kt): every half hour while a widget is
 * on the home screen, and at once after a tick in a widget. The one who answers is the page of
 * Bento itself (src/lib/widget.ts): it reads the week, the events and the calendars again, does
 * the ticks that wait, and says what the widgets show. So nothing of Bento is written twice.
 *
 * The page in the window of the app does it when the app is alive. Else the page is loaded here
 * for a moment, in a WebView without a window: with the sign-in of the app (its cookies) and its
 * copy of the data. That WebView goes nowhere but to Bento: the sign-in page of Cloudflare means
 * the sign-in is over, and the widgets then say "Open Bento to sign in". What the page may call
 * here (`bentoWidget.call`) is taken only from a page of Bento.
 */
class WidgetSync : JobService() {
  companion object {
    private const val JOB_NOW = 4901
    private const val JOB_EVERY = 4902
    private const val EVERY_MS = 30 * 60_000L
    /** A page gets this long to answer. */
    private const val PATIENCE_MS = 45_000L
    private const val ASK_PAGE = "(function(){var f=window.__bentoWidgetSync;return typeof f==='function'?(f(),'yes'):'no'})()"

    private val main = Handler(Looper.getMainLooper())
    @Volatile private var running: WidgetSync? = null

    private fun job(c: Context, id: Int) = JobInfo.Builder(id, ComponentName(c, WidgetSync::class.java)).setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)

    /** Ask now (a tick in a widget, the first widget). */
    fun now(c: Context) {
      val jobs = c.getSystemService(JobScheduler::class.java) ?: return
      if (Build.VERSION.SDK_INT >= 31 && jobs.schedule(job(c, JOB_NOW).setExpedited(true).build()) == JobScheduler.RESULT_SUCCESS) return
      jobs.schedule(job(c, JOB_NOW).setMinimumLatency(0).setOverrideDeadline(15_000).build())
    }

    /** Ask every half hour, while there is a widget. */
    fun every(c: Context) {
      val jobs = c.getSystemService(JobScheduler::class.java) ?: return
      if (jobs.getPendingJob(JOB_EVERY) == null) jobs.schedule(job(c, JOB_EVERY).setPeriodic(EVERY_MS).build())
    }

    fun stop(c: Context) {
      c.getSystemService(JobScheduler::class.java)?.let {
        it.cancel(JOB_EVERY)
        it.cancel(JOB_NOW)
      }
    }

    /** The page is through (src/lib/widget.ts: "synced"). */
    fun finished(ok: Boolean) {
      main.post { running?.end(ok) }
    }
  }

  private var params: JobParameters? = null
  private var web: WebView? = null
  /** True while the WebView without a window shows a page of Bento: only then may it call here. */
  @Volatile private var bento = false
  private val late = Runnable { end(false) }

  override fun onStartJob(p: JobParameters): Boolean {
    if (!Widgets.any(this)) return false
    // One at a time: a second one waits for its turn.
    if (running != null) {
      jobFinished(p, true)
      return false
    }
    params = p
    running = this
    main.postDelayed(late, PATIENCE_MS)
    val shown = MainActivity.live?.get()?.web
    if (shown != null) {
      // The app is alive: its page does it. A sign-in page or a page that still loads has no
      // such function; the page of Bento then does it by itself when it is there.
      shown.evaluateJavascript(ASK_PAGE) { answer -> if (answer?.trim('"') != "yes") end(true) }
    } else without()
    return true
  }

  override fun onStopJob(p: JobParameters): Boolean {
    close()
    return true
  }

  private fun end(ok: Boolean) {
    val p = params ?: return
    close()
    jobFinished(p, !ok)
  }

  private fun close() {
    main.removeCallbacks(late)
    if (running === this) running = null
    params = null
    bento = false
    web?.let {
      it.stopLoading()
      it.removeJavascriptInterface("bentoWidget")
      it.destroy()
    }
    web = null
  }

  private fun isBento(url: Uri?, home: Uri): Boolean = url != null && url.scheme == home.scheme && url.host == home.host && url.port == home.port

  /** The page of Bento in a WebView without a window. */
  @SuppressLint("SetJavaScriptEnabled")
  private fun without() {
    // No server was chosen yet: nobody to ask.
    val home = Uri.parse(WidgetStore.home(this).ifEmpty { return end(true) })
    val view = try {
      WebView(applicationContext)
    } catch (e: Exception) {
      // No WebView on the phone right now (it updates itself): the next time.
      return end(false)
    }
    web = view
    CookieManager.getInstance().setAcceptCookie(true)
    view.settings.javaScriptEnabled = true
    view.settings.domStorageEnabled = true
    view.addJavascriptInterface(object {
      @JavascriptInterface
      fun call(op: String, data: String): String = if (bento) WidgetStore.call(applicationContext, op, data) else ""
    }, "bentoWidget")
    view.webViewClient = object : WebViewClient() {
      /** The sign-in page of Cloudflare (or any other place): the sign-in is over. */
      private fun elsewhere() {
        bento = false
        WidgetStore.setSignedOut(applicationContext)
        end(true)
      }
      override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
        if (!request.isForMainFrame || isBento(request.url, home)) return false
        elsewhere()
        return true
      }
      override fun onPageStarted(view: WebView, url: String, favicon: Bitmap?) {
        bento = isBento(Uri.parse(url), home)
        if (!bento) elsewhere()
      }
      override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
        if (request.isForMainFrame) end(false)
      }
    }
    view.loadUrl(home.toString())
  }
}
