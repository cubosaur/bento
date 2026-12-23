package io.github.cubosaur.bento

import android.app.Activity
import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.ColorSpace
import android.graphics.ImageDecoder
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.webkit.CookieManager
import android.webkit.WebSettings
import android.widget.Toast
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.util.UUID

/**
 * "Add to Bento Tray" in the share sheet of the phone: pictures, texts and web addresses go into
 * the tray of the plugin Canvas (src/plugins/canvas), to be placed later, on the phone or a PC.
 *
 * The person stays in the app they share from: this activity has no window. It copies what was
 * shared into a queue on the phone and says "Added to Bento Tray"; TraySend sends the queue as
 * soon as there is a network, also when Bento is closed.
 */
class ShareActivity : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    val shared = intent
    // (Turned while it copied: the first one goes on.)
    if (savedInstanceState != null || shared == null) return finish()
    // Off the main thread: a picture may come from the cloud. The right to read it lasts as long
    // as this activity.
    Thread {
      val said = try { TrayQueue.take(applicationContext, shared) } catch (e: Exception) { "This could not be added to Bento" }
      TraySend.now(applicationContext)
      runOnUiThread {
        Toast.makeText(applicationContext, said, Toast.LENGTH_SHORT).show()
        finish()
      }
    }.start()
  }

  companion object {
    /** The plugin Canvas is on or off (src/plugins/canvas/index.tsx): with it goes the choice in
     *  the share sheet. */
    fun show(c: Context, on: Boolean) {
      val state = if (on) PackageManager.COMPONENT_ENABLED_STATE_DEFAULT else PackageManager.COMPONENT_ENABLED_STATE_DISABLED
      val me = ComponentName(c, ShareActivity::class.java)
      if (c.packageManager.getComponentEnabledSetting(me) != state) c.packageManager.setComponentEnabledSetting(me, state, PackageManager.DONT_KILL_APP)
    }
  }
}

/** What was shared and is not at Bento yet: for each thing `<time>.json`, and for a picture the
 *  file as it came, `<time>.img`. */
object TrayQueue {
  private const val MOST = 30
  private const val MAX_BYTES = 80L * 1024 * 1024
  private val address = Regex("""https?://\S+""", RegexOption.IGNORE_CASE)

  private fun folder(c: Context) = File(c.noBackupFilesDir, "tray").apply { mkdirs() }

  /** The oldest first. */
  fun waiting(c: Context): List<File> = folder(c).listFiles { f -> f.name.endsWith(".json") }?.sortedBy { it.name } ?: emptyList()

  fun picture(json: File) = File(json.path.removeSuffix(".json") + ".img")

  fun done(json: File) {
    json.delete()
    picture(json).delete()
  }

  private fun put(c: Context, n: Int, what: JSONObject, copy: ((File) -> Unit)? = null) {
    val json = File(folder(c), "${System.currentTimeMillis()}-${n.toString().padStart(2, '0')}.json")
    try {
      copy?.invoke(picture(json))
      // Its line comes last, and whole: a thing without one is not sent.
      val half = File(json.path + ".new")
      half.writeText(what.put("id", UUID.randomUUID().toString()).put("device", "share").toString())
      if (!half.renameTo(json)) throw IOException("the queue cannot be written")
    } catch (e: Exception) {
      done(json)
      throw e
    }
  }

  /** Keep what was shared; the answer is what the person is told. */
  fun take(c: Context, shared: Intent): String {
    val pictures = pictures(shared)
    if (pictures.isNotEmpty()) {
      var kept = 0
      var gif = false
      for ((n, uri) in pictures.take(MOST).withIndex()) {
        try {
          put(c, n, JSONObject().put("kind", "image").put("asset", UUID.randomUUID().toString())) { to ->
            (c.contentResolver.openInputStream(uri) ?: throw IOException("nothing to read")).use { from ->
              to.outputStream().use { out ->
                val part = ByteArray(64 * 1024)
                var all = 0L
                while (true) {
                  val some = from.read(part)
                  if (some < 0) break
                  if (all == 0L && some >= 4 && String(part, 0, 4, Charsets.ISO_8859_1) == "GIF8") {
                    gif = true
                    throw IOException("a GIF")
                  }
                  all += some
                  if (all > MAX_BYTES) throw IOException("too large")
                  out.write(part, 0, some)
                }
                if (all == 0L) throw IOException("empty")
              }
            }
          }
          kept++
        } catch (e: Exception) {
          // The others still go.
        }
      }
      return when {
        kept == 0 && gif -> "GIFs cannot be added to Bento yet"
        kept == 0 -> "The picture could not be read"
        kept < pictures.size -> "$kept of ${pictures.size} added to Bento Tray"
        else -> "Added to Bento Tray"
      }
    }
    val text = shared.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString()?.trim().orEmpty()
    if (text.isEmpty()) return "There is nothing here for the tray"
    val subject = shared.getStringExtra(Intent.EXTRA_SUBJECT)?.trim().orEmpty()
    // A web address alone, or with a short name before it (how many apps share a page), is a
    // link; any other text stays a text.
    val found = address.findAll(text).toList()
    val rest = if (found.size == 1) text.replace(found[0].value, "").trim().trim('-', '|', ':', '\n', ' ') else ""
    if (found.size == 1 && found[0].value.length <= 2000 && rest.length <= 120 && '\n' !in rest) {
      put(c, 0, JSONObject().put("kind", "link").put("url", found[0].value).put("title", subject.ifEmpty { rest }.take(300)))
    } else put(c, 0, JSONObject().put("kind", "text").put("text", text.take(5000)))
    return "Added to Bento Tray"
  }

  /** Only what another app gives through its provider: never a path (it could name a file of
   *  Bento itself), and nothing of our own provider. */
  @Suppress("DEPRECATION")
  private fun pictures(shared: Intent): List<Uri> {
    if (shared.type?.startsWith("image/") != true) return emptyList()
    val all: List<Uri?> = when (shared.action) {
      Intent.ACTION_SEND -> listOf(shared.getParcelableExtra(Intent.EXTRA_STREAM) as? Uri)
      Intent.ACTION_SEND_MULTIPLE -> shared.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM) ?: emptyList()
      else -> emptyList()
    }
    return all.filterNotNull().filter { it.scheme == "content" && it.authority?.substringAfterLast('@')?.startsWith(BuildConfig.APPLICATION_ID) != true }
  }
}

/**
 * Sends the queue to Bento with the sign-in of the app (its cookies): when something was shared,
 * when the network comes back, and when Bento is opened (MainActivity.kt: after a new sign-in).
 * A picture is stored as the page does it (src/plugins/canvas/imageWorker.ts): at most 4096 px,
 * turned the right way, without what a photo says about its place and camera, and two smaller
 * copies.
 */
class TraySend : JobService() {
  /** The sign-in is over: the queue waits for the next one. */
  private class SignedOut : Exception()
  /** Bento does not take this one, or the picture cannot be read: it goes. */
  private class Refused(val said: String) : Exception()

  companion object {
    private const val JOB = 4911
    private const val MAX_SIDE = 4096
    /** The server takes 10 MB. */
    private const val MAX_BYTES = 10 * 1024 * 1024
    private val main = Handler(Looper.getMainLooper())
    /** One queue, one sender. */
    private val turn = Any()

    fun now(c: Context) {
      if (TrayQueue.waiting(c).isEmpty()) return
      val jobs = c.getSystemService(JobScheduler::class.java) ?: return
      val job = JobInfo.Builder(JOB, ComponentName(c, TraySend::class.java)).setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
      if (Build.VERSION.SDK_INT >= 31 && jobs.schedule(job.setExpedited(true).build()) == JobScheduler.RESULT_SUCCESS) return
      if (Build.VERSION.SDK_INT >= 31) job.setExpedited(false)
      jobs.schedule(job.setMinimumLatency(0).build())
    }
  }

  /** The job that runs (a new share stops it and starts the next one). */
  @Volatile private var run: Any? = null

  override fun onStartJob(p: JobParameters): Boolean {
    val mine = Any()
    run = mine
    Thread {
      val again = synchronized(turn) { send(mine) }
      if (run === mine) jobFinished(p, again)
    }.start()
    return true
  }

  override fun onStopJob(p: JobParameters): Boolean {
    run = null
    return true
  }

  /** True: something is left that can go later by itself. */
  private fun send(mine: Any): Boolean {
    for (json in TrayQueue.waiting(this)) {
      if (run !== mine) return true
      try {
        sendOne(json)
        TrayQueue.done(json)
      } catch (e: SignedOut) {
        say("Open Bento to sign in. The tray gets it then.")
        return false
      } catch (e: Refused) {
        TrayQueue.done(json)
        say(e.said)
      } catch (e: OutOfMemoryError) {
        TrayQueue.done(json)
        say("The picture is too large")
      } catch (e: Exception) {
        // No connection, or Bento does not answer: the system asks again a little later.
        return true
      }
    }
    return false
  }

  private fun say(text: String) {
    main.post { Toast.makeText(applicationContext, text, Toast.LENGTH_LONG).show() }
  }

  private fun sendOne(json: File) {
    val what = try { JSONObject(json.readText()) } catch (e: Exception) { throw Refused("This could not be added to Bento") }
    val id = what.getString("id")
    if (what.getString("kind") == "image") {
      val asset = what.getString("asset")
      val picture = read(TrayQueue.picture(json))
      try {
        put("api/media/$asset-s", "image/webp", copy(picture, 240))
        put("api/media/$asset-m", "image/webp", copy(picture, 1024))
        val clear = hasClearPixels(picture)
        put("api/media/$asset", if (clear) "image/webp" else "image/jpeg", if (clear) webp(picture, 90) else fit { q -> pack(picture, Bitmap.CompressFormat.JPEG, q) })
        what.put("w", picture.width).put("h", picture.height)
      } finally {
        picture.recycle()
      }
    }
    what.remove("id")
    put("api/canvas/tray/$id", "application/json", what.toString().toByteArray())
  }

  // ---------- the picture ----------

  private fun read(file: File): Bitmap = try {
    ImageDecoder.decodeBitmap(ImageDecoder.createSource(file)) { decoder, info, _ ->
      val scale = minOf(1f, MAX_SIDE.toFloat() / maxOf(info.size.width, info.size.height))
      if (scale < 1f) decoder.setTargetSize(maxOf(1, Math.round(info.size.width * scale)), maxOf(1, Math.round(info.size.height * scale)))
      // (Its pixels are read below, and one kind of colour is right on every screen.)
      decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
      decoder.setTargetColorSpace(ColorSpace.get(ColorSpace.Named.SRGB))
    }
  } catch (e: Exception) {
    throw Refused("The picture could not be read")
  }

  private fun hasClearPixels(b: Bitmap): Boolean {
    if (!b.hasAlpha()) return false
    val row = IntArray(b.width)
    for (y in 0 until b.height) {
      b.getPixels(row, 0, b.width, 0, y, b.width, 1)
      if (row.any { it ushr 24 != 0xff }) return true
    }
    return false
  }

  /** A smaller copy with this longest side: in steps of two for a sharp result, then the rest. */
  private fun copy(b: Bitmap, side: Int): ByteArray {
    val scale = minOf(1f, side.toFloat() / maxOf(b.width, b.height))
    val w = maxOf(1, Math.round(b.width * scale))
    val h = maxOf(1, Math.round(b.height * scale))
    var cur = b
    while (cur.width / 2 > w && cur.height / 2 > h) cur = step(cur, cur.width / 2, cur.height / 2, b)
    if (cur.width != w || cur.height != h) cur = step(cur, w, h, b)
    try {
      return webp(cur, 82)
    } finally {
      if (cur !== b) cur.recycle()
    }
  }

  private fun step(from: Bitmap, w: Int, h: Int, keep: Bitmap): Bitmap {
    val to = Bitmap.createScaledBitmap(from, w, h, true)
    if (from !== keep && from !== to) from.recycle()
    return to
  }

  @Suppress("DEPRECATION")
  private fun webp(b: Bitmap, quality: Int): ByteArray = fit(quality) { q -> pack(b, if (Build.VERSION.SDK_INT >= 30) Bitmap.CompressFormat.WEBP_LOSSY else Bitmap.CompressFormat.WEBP, q) }

  private fun pack(b: Bitmap, format: Bitmap.CompressFormat, quality: Int): ByteArray = ByteArrayOutputStream().also { b.compress(format, quality, it) }.toByteArray()

  /** Smaller until the server takes it. */
  private fun fit(quality: Int = 90, pack: (Int) -> ByteArray): ByteArray {
    var q = quality
    while (true) {
      val bytes = pack(q)
      if (bytes.size <= MAX_BYTES) return bytes
      if (q <= 50) throw Refused("The picture is too large")
      q -= 20
    }
  }

  // ---------- Bento ----------

  private fun put(path: String, type: String, body: ByteArray) {
    // No server was chosen yet: it waits for one, as for the sign-in.
    if (WidgetStore.home(this).isEmpty()) throw SignedOut()
    val url = WidgetStore.home(this).substringBefore('?').substringBefore('#').trimEnd('/') + "/" + path
    val conn = URL(url).openConnection() as HttpURLConnection
    try {
      conn.requestMethod = "PUT"
      // The page of the sign-in is no answer: a way to elsewhere means the sign-in is over.
      conn.instanceFollowRedirects = false
      conn.connectTimeout = 20_000
      conn.readTimeout = 60_000
      conn.doOutput = true
      conn.setFixedLengthStreamingMode(body.size)
      conn.setRequestProperty("Content-Type", type)
      conn.setRequestProperty("User-Agent", WebSettings.getDefaultUserAgent(this))
      CookieManager.getInstance().getCookie(url)?.let { conn.setRequestProperty("Cookie", it) }
      conn.outputStream.use { it.write(body) }
      val code = conn.responseCode
      when {
        code in 200..299 -> {}
        code in 300..399 || code == 401 || code == 403 -> throw SignedOut()
        code == 408 || code == 429 || code >= 500 -> throw IOException("HTTP $code")
        else -> throw Refused("Bento could not take this one")
      }
    } finally {
      conn.disconnect()
    }
  }
}
