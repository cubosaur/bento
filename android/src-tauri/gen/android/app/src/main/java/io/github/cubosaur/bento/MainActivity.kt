package io.github.cubosaur.bento

import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.Color
import android.os.Bundle
import android.provider.MediaStore
import android.view.View
import android.view.ViewTreeObserver
import android.view.inputmethod.InputMethodManager
import android.webkit.CookieManager
import android.webkit.URLUtil
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Toast
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import androidx.activity.OnBackPressedCallback
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import java.io.IOException
import java.lang.ref.WeakReference
import java.net.HttpURLConnection
import java.net.URL

/**
 * Bento for Android (docs/build.md). The window around the page; Rust (src-tauri/src/lib.rs)
 * decides where it may go and starts it. Here: the room for the bars of the phone and the
 * keyboard, the back button, leaving the app, and "Export everything".
 */
class MainActivity : TauriActivity() {
  companion object {
    /** The window of the app while it is alive: its page tells the widgets (WidgetSync.kt). */
    @Volatile var live: WeakReference<MainActivity>? = null

    /** A widget opened the app (Widgets.kt): the page shows what it asked for (src/App.tsx). */
    private const val OPEN_PAGE = "(function(w){var f=window.__bentoOpen;return typeof f==='function'&&f(w)?'yes':'no'})"

    /** The title bar and the tab bar of the page (--bar in src/styles/app.css), dark and light. */
    val BAR = Color.rgb(0x1b, 0x1b, 0x1b)
    val BAR_LIGHT = Color.rgb(0xf3, 0xf1, 0xea)
    /** The loading screen (#1d1d1d, light #fdfcfa): shown before the first page has drawn. */
    val PAGE = Color.rgb(0x1d, 0x1d, 0x1d)
    val PAGE_LIGHT = Color.rgb(0xfd, 0xfc, 0xfa)

    /**
     * The back button asks the page first (src/lib/android.ts): "done" it closed something or went
     * to Notes, "leave" nothing is open on Notes, "none" no page of Bento (a sign-in page, the
     * local page, or Bento still loading).
     */
    const val ASK_PAGE = "(function(){var f=window.__bentoBack;return typeof f==='function'?(f()?'done':'leave'):'none'})()"
  }

  var web: WebView? = null
    private set

  /** What a widget asked for ("add", "note", "calendar", "week"), until the page is there to show it. */
  private var open: String? = null
  private var openTries = 0

  private fun openFrom(intent: Intent?) {
    // A debug build, for tests from the PC (adb: am start ... --es bento.pin today): the launcher
    // offers to put that widget on the home screen.
    if (BuildConfig.DEBUG) intent?.getStringExtra("bento.pin")?.let { kind ->
      intent.removeExtra("bento.pin")
      val widget = mapOf("today" to TodayWidget::class.java, "tasks" to TasksWidget::class.java, "next" to NextWidget::class.java, "meetings" to MeetingsWidget::class.java, "note" to NoteButtonWidget::class.java, "notebar" to NoteBarWidget::class.java)[kind]
      if (widget != null) AppWidgetManager.getInstance(this).requestPinAppWidget(ComponentName(this, widget), null, null)
    }
    val what = intent?.getStringExtra(Widgets.EXTRA_OPEN) ?: return
    intent.removeExtra(Widgets.EXTRA_OPEN)
    if (what !in setOf("add", "note", "calendar", "week")) return
    open = what
    openTries = 0
    tryOpen()
  }

  /** Ask the page; a page that still loads is asked again for a while. */
  private fun tryOpen() {
    val what = open ?: return
    val view = web
    val again = { if (openTries++ < 40) findViewById<View>(android.R.id.content)?.postDelayed({ tryOpen() }, 300) else open = null }
    if (view == null) {
      again()
      return
    }
    view.evaluateJavascript("$OPEN_PAGE('$what')") { answer ->
      if (answer?.trim('"') != "yes") again()
      else if (open == what) {
        open = null
        // The + of a widget: the keyboard comes for the Add line of today; a note widget (1.84):
        // for the title of the new note.
        if (what == "add" || what == "note") view.postDelayed({
          view.requestFocus()
          (getSystemService(Context.INPUT_METHOD_SERVICE) as? InputMethodManager)?.showSoftInput(view, 0)
        }, 350)
      }
    }
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    openFrom(intent)
  }

  override fun onDestroy() {
    if (live?.get() === this) live = null
    super.onDestroy()
  }

  /**
   * The splash of Android (the tick) stays until there is a page to show (1.47): on a phone the
   * WebView needs about a second for its first page, and that second was an empty dark screen.
   * `shown` ends it: a page of Bento or of the sign-in has loaded, the local page has waited a
   * little (it then shows its ring and bar: Bento is slow to reach), or three seconds are over.
   */
  private var shown = false
  private fun show() {
    if (shown) return
    shown = true
    findViewById<View>(android.R.id.content)?.invalidate()
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    // The page goes to the edges of the screen, under bars that are clear, with icons for the
    // look of the phone (the page then sets them for its own look: bars in BentoPlugin.kt); the
    // padding below keeps it out from under them.
    enableEdgeToEdge(SystemBarStyle.auto(Color.TRANSPARENT, Color.TRANSPARENT), SystemBarStyle.auto(Color.TRANSPARENT, Color.TRANSPARENT))
    super.onCreate(savedInstanceState)
    live = WeakReference(this)
    window.isNavigationBarContrastEnforced = false
    openFrom(intent)

    // The page never lies under the status bar, the navigation bar or a cutout of the screen (in
    // both directions of the phone), and never under the keyboard: it gets the room that is
    // left, so the field that is typed in stays in view. The room around it has the colour of
    // the bars of the page.
    val content = findViewById<View>(android.R.id.content)
    // Nothing is drawn (so the splash stays) until `shown`.
    content.viewTreeObserver.addOnPreDrawListener(object : ViewTreeObserver.OnPreDrawListener {
      override fun onPreDraw(): Boolean {
        if (!shown) return false
        content.viewTreeObserver.removeOnPreDrawListener(this)
        return true
      }
    })
    content.postDelayed({ show() }, 3000)
    // Until the page says its look (bars in BentoPlugin.kt): the look of the phone (1.58).
    content.setBackgroundColor(if (night()) BAR else BAR_LIGHT)
    ViewCompat.setOnApplyWindowInsetsListener(content) { view, insets ->
      val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout())
      val keyboard = insets.getInsets(WindowInsetsCompat.Type.ime())
      view.setPadding(bars.left, bars.top, bars.right, maxOf(bars.bottom, keyboard.bottom))
      WindowInsetsCompat.CONSUMED
    }
  }

  /** The phone is in its dark look. */
  private fun night(): Boolean = (resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES

  override fun onWebViewCreate(webView: WebView) {
    web = webView
    webView.setBackgroundColor(if (night()) PAGE else PAGE_LIGHT)
    // No zoom of the whole page (pinch, double tap): the canvas of the weekly notes zooms itself.
    webView.settings.setSupportZoom(false)
    webView.settings.builtInZoomControls = false
    webView.settings.displayZoomControls = false
    // No glow or stretch at the ends of the page, and no pull to reload.
    webView.overScrollMode = View.OVER_SCROLL_NEVER
    // "Export everything" (Settings, Data): the file goes to Downloads.
    webView.setDownloadListener { url, userAgent, disposition, mime, _ -> download(url, userAgent, disposition, mime) }
    // Added now, after Tauri's own (AppPlugin): the last one added is asked first.
    onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
      override fun handleOnBackPressed() = back(webView)
    })
  }

  /**
   * The back button: closes what is open on the page, one thing for each press (a menu, a
   * dialog, a panel or a text field), then goes to Notes; on Notes the app goes to the background
   * (it is not closed: the page lives on). On a sign-in page it goes one page back.
   */
  private fun back(webView: WebView) {
    webView.evaluateJavascript(ASK_PAGE) { answer ->
      when (answer?.trim('"')) {
        "done" -> {}
        "leave" -> moveTaskToBack(true)
        else -> {
          val list = webView.copyBackForwardList()
          val before = if (list.currentIndex > 0) list.getItemAtIndex(list.currentIndex - 1)?.url else null
          // A sign-in page: one page back, but not to the local page (it would only go to Bento
          // again). The local page itself, or Bento still loading: the app goes to the background.
          if (!isLocal(webView.url) && before != null && !isLocal(before)) webView.goBack() else moveTaskToBack(true)
        }
      }
    }
  }

  private fun isLocal(url: String?): Boolean = url?.contains("://tauri.localhost") == true

  /** Main-frame loads that failed one after the other (reset when a page loads). */
  private var failures = 0

  override fun setContentView(view: View?) {
    super.setContentView(view)
    // Wry puts the WebView here once its client is set: watch its loads.
    if (view is WebView) watchLoads(view)
  }

  /**
   * "Cannot connect" also when Bento could be reached but its page did not load (the connection
   * broke, or only half of the network is there): not the error page of the WebView, but the
   * local page, which tries again by itself. The client of Wry stays in charge of everything else.
   */
  private fun watchLoads(webView: WebView) {
    if (!WebViewFeature.isFeatureSupported(WebViewFeature.GET_WEB_VIEW_CLIENT)) return
    val wry = WebViewCompat.getWebViewClient(webView)
    var failed = false
    webView.webViewClient = object : WebViewClient() {
      override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? = wry.shouldInterceptRequest(view, request)
      override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean = wry.shouldOverrideUrlLoading(view, request)
      override fun doUpdateVisitedHistory(view: WebView, url: String, isReload: Boolean) = wry.doUpdateVisitedHistory(view, url, isReload)
      override fun onPageStarted(view: WebView, url: String, favicon: Bitmap?) {
        failed = false
        wry.onPageStarted(view, url, favicon)
      }
      override fun onPageFinished(view: WebView, url: String) {
        if (!failed && !isLocal(url)) failures = 0
        // A page of Bento (or the sign-in) is there: show it. The local page: a little later, when
        // Bento did not come at once.
        if (isLocal(url)) view.postDelayed({ show() }, 900) else show()
        // What was shared to the tray while the sign-in was over (ShareToTray.kt).
        if (WidgetStore.fromBento(this@MainActivity, url)) TraySend.now(applicationContext)
        wry.onPageFinished(view, url)
      }
      override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
        wry.onReceivedError(view, request, error)
        if (!request.isForMainFrame || isLocal(request.url.toString()) || failed) return
        failed = true
        show()
        view.stopLoading()
        view.loadUrl("http://tauri.localhost/index.html#offline=${failures++}")
      }
    }
  }

  override fun onStop() {
    super.onStop()
    // The app goes to the background (another app, the home screen, the screen off): the page
    // saves at once what waited for a pause (src/lib/android.ts).
    web?.evaluateJavascript("window.dispatchEvent(new Event('bento-leave'))", null)
  }

  /**
   * A download of the page ("Export everything"): fetched again with the sign-in of the page (its
   * cookies) and kept in Downloads. A short message says where it is, or that it failed.
   */
  private fun download(url: String, userAgent: String?, disposition: String?, mime: String?) {
    if (!WidgetStore.fromBento(this, url)) return
    val cookies = CookieManager.getInstance().getCookie(url)
    Thread {
      var name = URLUtil.guessFileName(url, disposition, mime)
      val saved = try {
        val conn = URL(url).openConnection() as HttpURLConnection
        if (cookies != null) conn.setRequestProperty("Cookie", cookies)
        if (userAgent != null) conn.setRequestProperty("User-Agent", userAgent)
        try {
          if (conn.responseCode != 200) throw IOException("HTTP ${conn.responseCode}")
          val type = conn.contentType?.substringBefore(';') ?: mime ?: "application/octet-stream"
          name = URLUtil.guessFileName(url, conn.getHeaderField("Content-Disposition") ?: disposition, type)
          val values = ContentValues().apply {
            put(MediaStore.Downloads.DISPLAY_NAME, name)
            put(MediaStore.Downloads.MIME_TYPE, type)
            put(MediaStore.Downloads.IS_PENDING, 1)
          }
          val item = contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values) ?: throw IOException("no place in Downloads")
          try {
            (contentResolver.openOutputStream(item) ?: throw IOException("Downloads cannot be written")).use { out -> conn.inputStream.use { it.copyTo(out) } }
            contentResolver.update(item, ContentValues().apply { put(MediaStore.Downloads.IS_PENDING, 0) }, null, null)
          } catch (e: Exception) {
            contentResolver.delete(item, null, null)
            throw e
          }
        } finally {
          conn.disconnect()
        }
        true
      } catch (e: Exception) {
        false
      }
      runOnUiThread {
        Toast.makeText(this, if (saved) "$name is in Downloads" else "$name could not be saved", Toast.LENGTH_LONG).show()
      }
    }.start()
  }
}
