package io.github.cubosaur.bento

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.ComponentName
import android.content.Intent
import android.net.Uri
import android.view.HapticFeedbackConstants
import android.view.View
import androidx.core.view.WindowCompat
import androidx.fragment.app.FragmentActivity
import app.tauri.annotation.Command
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.codescanner.GmsBarcodeScannerOptions
import com.google.mlkit.vision.codescanner.GmsBarcodeScanning
import java.io.FileNotFoundException
import java.net.HttpURLConnection
import java.net.URL
import org.json.JSONException
import org.json.JSONObject

/** What Rust asks of Android (src-tauri/src/lib.rs: `native`). */
@TauriPlugin
class BentoPlugin(private val activity: Activity) : Plugin(activity) {
  /** The server the person chose, at each start: for the widgets, the tray and Downloads. */
  @Command
  fun home(invoke: Invoke) {
    WidgetStore.setHome(activity.applicationContext, invoke.getArgs().getString("home", "") ?: "")
    invoke.resolve()
  }

  /** Is there a Bento at this address (lib.rs: server_use)? It says so itself (version.json), or it
   *  stands behind the sign-in of Cloudflare Access, which answers in its place: "ok". Else "none",
   *  or "unreachable". */
  @Command
  fun look(invoke: Invoke) {
    val home = invoke.getArgs().getString("home", "") ?: ""
    Thread {
      val said = try {
        val conn = URL(home + "version.json").openConnection() as HttpURLConnection
        try {
          conn.instanceFollowRedirects = false
          conn.connectTimeout = 10_000
          conn.readTimeout = 10_000
          if (conn.responseCode in 300..399) {
            val to = Uri.parse(conn.getHeaderField("Location") ?: "")
            if (to.scheme == "https" && to.host?.endsWith(".cloudflareaccess.com") == true) "ok" else "none"
          } else {
            // A few bytes: whatever else is at that address is not read to its end.
            val text = conn.inputStream.bufferedReader().use { r -> CharArray(4096).let { String(it, 0, maxOf(0, r.read(it))) } }
            if (try { JSONObject(text).optString("app") == "bento" } catch (e: JSONException) { false }) "ok" else "none"
          }
        } finally {
          conn.disconnect()
        }
      } catch (e: FileNotFoundException) {
        "none"
      } catch (e: Exception) {
        "unreachable"
      }
      invoke.resolve(JSObject().put("value", said))
    }.start()
  }

  /** The app starts again, with the server that was chosen. */
  @Command
  fun restart(invoke: Invoke) {
    invoke.resolve()
    activity.runOnUiThread {
      activity.startActivity(Intent.makeRestartActivityTask(ComponentName(activity, MainActivity::class.java)))
      Runtime.getRuntime().exit(0)
    }
  }

  /** The app goes to the background; it is not closed (bentoAndroid.exit). */
  @Command
  fun background(invoke: Invoke) {
    activity.moveTaskToBack(true)
    invoke.resolve()
  }

  /** A short buzz, as for a long press (bentoAndroid.buzz): a held finger opened a menu. */
  @Command
  fun buzz(invoke: Invoke) {
    activity.runOnUiThread { activity.window.decorView.performHapticFeedback(HapticFeedbackConstants.LONG_PRESS) }
    invoke.resolve()
  }

  /** The bars of the phone follow the look of the page (bentoAndroid.bars, 1.58): their icons (the
   *  clock, the battery, the buttons) dark on the light look, light on the dark one, and the room
   *  around the page (under the bars) in the colour of its bars. */
  @Command
  fun bars(invoke: Invoke) {
    val light = invoke.getArgs().getBoolean("light", false) ?: false
    activity.runOnUiThread {
      val bars = WindowCompat.getInsetsController(activity.window, activity.window.decorView)
      bars.isAppearanceLightStatusBars = light
      bars.isAppearanceLightNavigationBars = light
      activity.findViewById<View>(android.R.id.content)?.setBackgroundColor(if (light) MainActivity.BAR_LIGHT else MainActivity.BAR)
    }
    invoke.resolve()
  }

  /** The page tells the widgets on the home screen, or asks what was ticked there (bentoAndroid.widget). */
  @Command
  fun widget(invoke: Invoke) {
    val args = invoke.getArgs()
    val out = WidgetStore.call(activity.applicationContext, args.getString("op", "") ?: "", args.getString("data", "") ?: "")
    invoke.resolve(JSObject().put("value", out))
  }

  /** The fingerprint of the phone as a way into the journal (bentoAndroid.finger; Fingerprint.kt).
   *  The answer comes when the person gave the fingerprint, or did not. */
  @Command
  fun finger(invoke: Invoke) {
    val args = invoke.getArgs()
    val op = args.getString("op", "") ?: ""
    val data = args.getString("data", "") ?: ""
    val answer = { value: String -> invoke.resolve(JSObject().put("value", value)) }
    val host = activity as? FragmentActivity
    when {
      op == "can" -> answer(Fingerprint.can(activity))
      op == "forget" -> {
        Fingerprint.forget(activity)
        answer("ok")
      }
      host == null -> answer("")
      op == "keep" && data.isNotEmpty() -> Fingerprint.keep(host, data, answer)
      op == "ask" -> Fingerprint.open(host, answer)
      else -> answer("")
    }
  }

  /** The code that a PC with Bento shows (Settings, Hosting): the local page asks for it instead of
   *  a typed address. Android's own scanner reads it, so Bento never sees the camera and asks for
   *  no permission. "": nothing was read. */
  @Command
  fun scan(invoke: Invoke) {
    val answer = { value: String -> invoke.resolve(JSObject().put("value", value)) }
    val options = GmsBarcodeScannerOptions.Builder().setBarcodeFormats(Barcode.FORMAT_QR_CODE).enableAutoZoom().build()
    GmsBarcodeScanning.getClient(activity, options).startScan()
      .addOnSuccessListener { code -> answer(code.rawValue ?: "") }
      .addOnCanceledListener { answer("") }
      .addOnFailureListener { answer("none") }
  }

  /** A link to another site opens in the browser of the phone (or the app that takes it). */
  @Command
  fun open(invoke: Invoke) {
    val url = invoke.getArgs().getString("url", "") ?: ""
    if (url.startsWith("https://") || url.startsWith("http://") || url.startsWith("mailto:") || url.startsWith("tel:")) {
      try {
        activity.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
      } catch (e: ActivityNotFoundException) {
        // No app on the phone takes it.
      }
    }
    invoke.resolve()
  }
}
