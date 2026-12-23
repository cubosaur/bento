package io.github.cubosaur.bento

import android.app.AlarmManager
import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.text.SpannableString
import android.text.Spanned
import android.text.style.StyleSpan
import android.util.TypedValue
import android.view.View
import android.widget.RemoteViews
import android.widget.RemoteViewsService
import java.time.LocalDate
import java.time.LocalTime
import java.time.format.TextStyle
import java.util.Locale
import java.util.concurrent.Executors
import org.json.JSONArray
import org.json.JSONObject

/*
 * The widgets on the home screen (version 1.49). Four of them: Today
 * (the meetings and the tasks of today), Tasks (the open tasks, to tick), Next meeting, and
 * Meetings (the meetings of today).
 *
 * What they show comes from the page of Bento (src/lib/widget.ts): one text with the tasks and
 * the meetings of today and the six days after it, kept here (WidgetStore). Android draws a
 * widget from that text while Bento is closed. A tick in a widget shows at once, waits here, and
 * is done by a page of Bento (WidgetSync.kt), which then says how things are.
 *
 * Since 1.84 two more, which show nothing of Bento: a small button and a bar that add a note to
 * the weekly notes (NoteWidget, at the end).
 */

// ------------------------------------------------------------------ what is kept

class Task(val id: String, val text: String, val done: Boolean, val color: Int)
class Meet(val title: String, val start: Int?, val end: Int?, val color: Int, val role: String?)
class Day(val tasks: List<Task>, val meet: List<Meet>)

object WidgetStore {
  private const val NO_COLOR = 0xFF8A8A8A.toInt()

  private fun prefs(c: Context) = c.getSharedPreferences("bento.widgets", Context.MODE_PRIVATE)

  /** The page of Bento: the server the person chose (lib.rs says it at each start). Empty: none yet. */
  fun home(c: Context): String = prefs(c).getString("home", "") ?: ""

  fun setHome(c: Context, home: String) {
    if (home != home(c)) prefs(c).edit().putString("home", home).apply()
  }

  /** A page or a file of Bento itself, by its address. */
  fun fromBento(c: Context, url: String): Boolean = home(c).let { it.isNotEmpty() && url.startsWith(it) }

  /** The sign-in is over: only the person can sign in again, in the app. */
  fun signedOut(c: Context): Boolean = prefs(c).getString("state", "") == "signin"

  fun setSignedOut(c: Context) {
    prefs(c).edit().putString("state", "signin").apply()
    Widgets.updateAll(c)
  }

  /**
   * What a page of Bento says or asks (src/lib/widget.ts): "put" what the widgets show, "ticks"
   * what was ticked in a widget and is not done yet, "done" the ticks it did (by their time),
   * "synced" it is through.
   */
  fun call(c: Context, op: String, data: String): String {
    val p = prefs(c)
    when (op) {
      "put" -> {
        p.edit().putString("snapshot", data).putString("state", "ok").apply()
        Widgets.updateAll(c)
      }
      "ticks" -> return p.getString("ticks", "[]") ?: "[]"
      "done" -> synchronized(this) {
        val done = try { JSONArray(data) } catch (e: Exception) { JSONArray() }
        val times = (0 until done.length()).map { done.optLong(it) }.toSet()
        val left = JSONArray()
        val ticks = ticks(c)
        for (i in 0 until ticks.length()) ticks.optJSONObject(i)?.let { if (it.optLong("t") !in times) left.put(it) }
        p.edit().putString("ticks", left.toString()).apply()
      }
      "synced" -> WidgetSync.finished(data == "ok")
      // Not of the widgets: "Add to Bento Tray" is in the share sheet while Canvas is on
      // (src/plugins/canvas/index.tsx; ShareToTray.kt).
      "tray" -> ShareActivity.show(c, data == "on")
    }
    return ""
  }

  private fun ticks(c: Context): JSONArray = try { JSONArray(prefs(c).getString("ticks", "[]")) } catch (e: Exception) { JSONArray() }

  /** A task was ticked (or opened again) in a widget: it waits here for a page of Bento. */
  @Synchronized
  fun tick(c: Context, id: String, done: Boolean) {
    val left = JSONArray()
    val ticks = ticks(c)
    // (A second tick of the same task takes the place of the first.)
    for (i in 0 until ticks.length()) ticks.optJSONObject(i)?.let { if (it.optString("id") != id) left.put(it) }
    left.put(JSONObject().put("id", id).put("done", done).put("t", System.currentTimeMillis()))
    prefs(c).edit().putString("ticks", left.toString()).apply()
  }

  private fun color(text: String?): Int = try { Color.parseColor(text) } catch (e: Exception) { NO_COLOR }

  /** Today as the page last said it, with the ticks that wait laid over it; null: not said.
   *  (No lock: the lists of a widget read this from other threads while a widget is drawn.) */
  fun today(c: Context): Day? {
    val text = prefs(c).getString("snapshot", null) ?: return null
    try {
      val days = JSONObject(text).getJSONArray("days")
      val today = LocalDate.now().toString()
      val ticks = ticks(c)
      val ticked = (0 until ticks.length()).mapNotNull { ticks.optJSONObject(it) }.associate { it.optString("id") to it.optBoolean("done") }
      for (i in 0 until days.length()) {
        val d = days.getJSONObject(i)
        if (d.optString("day") != today) continue
        val tasks = d.getJSONArray("tasks")
        val meet = d.getJSONArray("meet")
        return Day(
          (0 until tasks.length()).map { tasks.getJSONObject(it) }.map { Task(it.getString("id"), it.optString("text"), ticked[it.getString("id")] ?: it.optBoolean("done"), color(it.optString("color"))) },
          (0 until meet.length()).map { meet.getJSONObject(it) }.map {
            Meet(it.optString("title"), if (it.isNull("start")) null else it.optInt("start"), if (it.isNull("end")) null else it.optInt("end"), color(it.optString("color")), if (it.isNull("role")) null else it.optString("role"))
          },
        )
      }
    } catch (e: Exception) {
      // A text that cannot be read: as if nothing was said.
    }
    return null
  }
}

// ------------------------------------------------------------------ the look (src/styles/app.css)

private object Look {
  const val PANEL = 0xFF1C1C1C.toInt()
  const val PANEL_2 = 0xFF222222.toInt()
  const val TEXT = 0xFFDEDEDE.toInt()
  const val DIM = 0xFF969696.toInt()
  const val BRAND = 0xFF4CC38A.toInt()
  const val WHITE = 0xFFFFFFFF.toInt()

  /** `share` of a colour on a ground (color-mix in the page). */
  fun mix(c: Int, ground: Int, share: Float): Int {
    val f = { a: Int, b: Int -> (a * share + b * (1 - share)).toInt().coerceIn(0, 255) }
    return Color.rgb(f(Color.red(c), Color.red(ground)), f(Color.green(c), Color.green(ground)), f(Color.blue(c), Color.blue(ground)))
  }

  /** How much of the colour of its tag a meeting has: the more it needs the person (--k). */
  fun share(role: String?): Float = when (role) {
    "host" -> 0.70f
    "active" -> 0.42f
    "passive" -> 0.12f
    "ignore" -> 0.05f
    else -> 0.08f
  }

  /** "09:05". */
  fun time(min: Int): String = String.format(Locale.ROOT, "%02d:%02d", (min / 60) % 24, min % 60)

  fun bold(text: String): CharSequence = SpannableString(text).apply { setSpan(StyleSpan(Typeface.BOLD), 0, length, Spanned.SPAN_INCLUSIVE_EXCLUSIVE) }
}

private fun minuteNow(): Int = LocalTime.now().let { it.hour * 60 + it.minute }

// ------------------------------------------------------------------ the rows of a list

private sealed class Row
private class MeetRow(val m: Meet, val over: Boolean, val extra: String? = null) : Row()
private object NowRow : Row()
private class TaskRow(val t: Task, val big: Boolean) : Row()
private class TextRow(val text: String, val inset: Boolean = false) : Row()

/** The meeting the Next meeting widget shows: the one that runs, else the next one; and the one after it. */
private class Next(val main: Meet?, val running: Boolean, val then: List<Meet>)

private fun nextOf(day: Day, now: Int): Next {
  // A meeting the person need not be at (Ignore) is no next meeting; an all-day event neither.
  val timed = day.meet.filter { it.start != null && it.role != "ignore" }
  val running = timed.firstOrNull { it.start!! <= now && (it.end ?: (it.start + 30)) > now }
  val main = running ?: timed.firstOrNull { it.start!! > now }
  return Next(main, running != null, if (main == null) emptyList() else timed.filter { it.start!! > now && it !== main })
}

private fun rows(c: Context, kind: String): List<Row> {
  // Nothing to show: one line says why (in the Today widget only in its first list).
  val why = if (WidgetStore.signedOut(c)) "Open Bento to sign in" else if (WidgetStore.today(c) == null) "Open Bento to see today" else null
  if (why != null) return if (kind == "tasks" || kind == "later") emptyList() else listOf(TextRow(why))
  val day = WidgetStore.today(c) ?: return emptyList()
  val now = minuteNow()
  // The meetings as next to a day in Bento: a line for the time now before the first one that
  // has not started (all-day events stay above it); what is over is fainter.
  val meetings = {
    val out = ArrayList<Row>()
    val next = day.meet.indexOfFirst { it.start != null && it.start > now }
    val at = if (day.meet.none { it.start != null }) -1 else if (next < 0) day.meet.size else next
    day.meet.forEachIndexed { i, m ->
      if (i == at) out.add(NowRow)
      out.add(MeetRow(m, m.start != null && (m.end ?: m.start) <= now))
    }
    if (at == day.meet.size) out.add(NowRow)
    out
  }
  return when (kind) {
    "meet" -> meetings().ifEmpty { listOf(TextRow("No meetings today")) }
    "tasks" -> day.tasks.map { TaskRow(it, false) }.ifEmpty { listOf(TextRow("No tasks today")) }
    "open" -> {
      val open = day.tasks.filter { !it.done }
      val done = day.tasks.size - open.size
      val out = ArrayList<Row>(open.map { TaskRow(it, true) })
      if (day.tasks.isEmpty()) out.add(TextRow("No tasks today")) else if (open.isEmpty()) out.add(TextRow("All $done done")) else if (done > 0) out.add(TextRow("$done done", true))
      out
    }
    "day" -> (meetings() + day.tasks.map { TaskRow(it, false) }).ifEmpty { listOf(TextRow("Nothing today")) }
    "later" -> nextOf(day, now).then.map { MeetRow(it, false) }
    else -> emptyList()
  }
}

class WidgetLists : RemoteViewsService() {
  override fun onGetViewFactory(intent: Intent): RemoteViewsFactory {
    // bento://list/<kind>/<widget id>
    val kind = intent.data?.pathSegments?.getOrNull(0) ?: ""
    val c = applicationContext
    return object : RemoteViewsFactory {
      private var list: List<Row> = emptyList()
      override fun onCreate() {}
      override fun onDestroy() {}
      override fun onDataSetChanged() { list = rows(c, kind) }
      override fun getCount(): Int = list.size
      override fun getItemId(position: Int): Long = position.toLong()
      override fun hasStableIds(): Boolean = false
      override fun getViewTypeCount(): Int = ROW_KINDS
      override fun getLoadingView(): RemoteViews? = null
      override fun getViewAt(position: Int): RemoteViews = rowView(c, list.getOrNull(position))
    }
  }
}

/** The five kinds of rows a list can have (their layouts). */
private const val ROW_KINDS = 5

private fun rowView(c: Context, row: Row?): RemoteViews = when (row) {
  is MeetRow -> meetRow(c, row)
  is NowRow -> RemoteViews(c.packageName, R.layout.widget_row_now)
  is TaskRow -> taskRow(c, row)
  is TextRow -> RemoteViews(c.packageName, R.layout.widget_row_text).apply {
    setTextViewText(R.id.row_text, row.text)
    val px = (c.resources.displayMetrics.density * (if (row.inset) 29 else 0)).toInt()
    setViewPadding(R.id.row_text, px, 0, 0, 0)
  }
  null -> RemoteViews(c.packageName, R.layout.widget_row_text)
}

private fun meetRow(c: Context, row: MeetRow): RemoteViews {
  val m = row.m
  val rv = RemoteViews(c.packageName, R.layout.widget_row_meet)
  // What is over stands back: all its colours go half the way to the ground.
  val back = { color: Int -> if (row.over) Look.mix(color, Look.PANEL, 0.55f) else color }
  val strong = m.role == "host" || m.role == "active"
  val ground = Look.mix(m.color, Look.PANEL_2, Look.share(m.role))
  rv.setInt(R.id.meet_bg, "setColorFilter", back(ground))
  // The mark of the meeting (1.83): a short round bar inside the row, as in Bento. Hosting and
  // Active: in the colour of the text, the ground is the colour.
  rv.setInt(R.id.meet_stripe, "setColorFilter", back(if (strong) Look.mix(Look.WHITE, m.color, 0.78f) else m.color))
  rv.setInt(R.id.meet_dash, "setColorFilter", back(m.color))
  // Ignore: three dots, as in Bento.
  rv.setViewVisibility(R.id.meet_stripe, if (m.role == "ignore") View.GONE else View.VISIBLE)
  rv.setViewVisibility(R.id.meet_dash, if (m.role == "ignore") View.VISIBLE else View.GONE)
  rv.setTextViewText(R.id.meet_time, if (m.start == null) "All day" else Look.time(m.start))
  rv.setTextColor(R.id.meet_time, back(if (strong) Look.mix(Look.WHITE, ground, 0.78f) else Look.DIM))
  rv.setTextViewText(R.id.meet_title, if (m.role == "host") Look.bold(m.title) else m.title)
  rv.setTextColor(R.id.meet_title, back(if (strong) Look.WHITE else if (m.role == "ignore") Look.DIM else Look.TEXT))
  rv.setViewVisibility(R.id.meet_extra, if (row.extra == null) View.GONE else View.VISIBLE)
  if (row.extra != null) {
    rv.setTextViewText(R.id.meet_extra, row.extra)
    rv.setTextColor(R.id.meet_extra, if (strong) Look.WHITE else Look.DIM)
  }
  return rv
}

private fun taskRow(c: Context, row: TaskRow): RemoteViews {
  val t = row.t
  val rv = RemoteViews(c.packageName, if (row.big) R.layout.widget_row_task_big else R.layout.widget_row_task)
  val color = if (t.done) Look.mix(t.color, Look.PANEL, 0.75f) else t.color
  rv.setInt(R.id.task_ring, "setColorFilter", color)
  rv.setInt(R.id.task_disc, "setColorFilter", color)
  rv.setViewVisibility(R.id.task_ring, if (t.done) View.GONE else View.VISIBLE)
  rv.setViewVisibility(R.id.task_disc, if (t.done) View.VISIBLE else View.GONE)
  rv.setViewVisibility(R.id.task_check, if (t.done) View.VISIBLE else View.GONE)
  rv.setTextViewText(R.id.task_text, t.text)
  rv.setTextColor(R.id.task_text, if (t.done) Look.DIM else Look.TEXT)
  // A touch on the circle ticks the task, or opens it again (WidgetActions).
  rv.setOnClickFillInIntent(R.id.task_tick, Intent().putExtra(Widgets.EXTRA_ID, t.id).putExtra(Widgets.EXTRA_DONE, !t.done))
  return rv
}

// ------------------------------------------------------------------ the widgets

object Widgets {
  const val ACTION_TICK = "io.github.cubosaur.bento.widget.TICK"
  const val ACTION_MINUTE = "io.github.cubosaur.bento.widget.MINUTE"
  const val EXTRA_ID = "id"
  const val EXTRA_DONE = "done"
  /** What a touch on a widget opens in Bento (MainActivity.kt). */
  const val EXTRA_OPEN = "bento.open"

  private val KINDS: Map<String, Class<out AppWidgetProvider>> = mapOf("today" to TodayWidget::class.java, "tasks" to TasksWidget::class.java, "next" to NextWidget::class.java, "meetings" to MeetingsWidget::class.java)

  private fun ids(c: Context, kind: String): IntArray = AppWidgetManager.getInstance(c).getAppWidgetIds(ComponentName(c, KINDS.getValue(kind)))

  /** Is there a widget on the home screen at all? */
  fun any(c: Context): Boolean = KINDS.keys.any { ids(c, it).isNotEmpty() }

  /**
   * The widgets are drawn on a thread of their own, never on the main one: while a widget with a
   * list is updated, Android asks WidgetLists for its rows and waits for them, and that asking
   * needs the main thread. (Drawn on the main thread, each update hung for twenty seconds and the
   * lists stayed empty.)
   */
  private val worker = Executors.newSingleThreadExecutor()

  fun later(job: () -> Unit, then: (() -> Unit)? = null) {
    worker.execute {
      try {
        job()
      } catch (e: Exception) {
        // A widget that cannot be drawn now is drawn at the next minute.
      } finally {
        then?.invoke()
      }
    }
  }

  /** Draw every widget again: the page said something new, a task was ticked, or a minute is over. */
  fun updateAll(c: Context, then: (() -> Unit)? = null) = later({
    val m = AppWidgetManager.getInstance(c)
    for (kind in KINDS.keys) for (id in ids(c, kind)) draw(c, m, id, kind)
  }, then)

  fun open(c: Context, what: String): PendingIntent =
    PendingIntent.getActivity(c, what.hashCode(), Intent(c, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK).putExtra(EXTRA_OPEN, what), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)

  private fun actions(c: Context, action: String, mutable: Boolean): PendingIntent =
    PendingIntent.getBroadcast(c, 0, Intent(c, WidgetActions::class.java).setAction(action), PendingIntent.FLAG_UPDATE_CURRENT or (if (mutable) PendingIntent.FLAG_MUTABLE else PendingIntent.FLAG_IMMUTABLE))

  /** Android 12 and later: the rows of a list go with the widget itself. */
  private val WITH_ROWS = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S

  /**
   * The rows of a list, by kind. They are part of what the widget is drawn from, so the head and
   * the rows always change together. (Until 1.51 every list asked WidgetLists for its rows, and
   * the widget was told that they had changed: on Android 17 that drew the widget again from what
   * it was before, with the new rows, so "2 of 7" and "in 54 min" stood still. Before Android 12
   * there is no other way: there the list still asks WidgetLists.)
   */
  private fun list(c: Context, rv: RemoteViews, view: Int, kind: String, id: Int) {
    if (WITH_ROWS) {
      val items = RemoteViews.RemoteCollectionItems.Builder().setViewTypeCount(ROW_KINDS).setHasStableIds(false)
      rows(c, kind).forEachIndexed { i, row -> items.addItem(i.toLong(), rowView(c, row)) }
      rv.setRemoteAdapter(view, items.build())
    } else {
      @Suppress("DEPRECATION")
      rv.setRemoteAdapter(view, Intent(c, WidgetLists::class.java).setData(Uri.parse("bento://list/$kind/$id")))
    }
    rv.setPendingIntentTemplate(view, actions(c, ACTION_TICK, true))
  }

  /** The head of a widget: the tick, the day in green capitals, how much is done, and +. */
  private fun head(c: Context, rv: RemoteViews, wide: Int, count: Boolean) {
    val date = LocalDate.now()
    val name = date.dayOfWeek.getDisplayName(if (wide >= 190) TextStyle.FULL else TextStyle.SHORT, Locale.ENGLISH)
    rv.setTextViewText(R.id.head_day, "$name ${date.dayOfMonth}")
    val day = if (count && wide >= 230 && !WidgetStore.signedOut(c)) WidgetStore.today(c) else null
    rv.setViewVisibility(R.id.head_count, if (day != null && day.tasks.isNotEmpty()) View.VISIBLE else View.GONE)
    if (day != null) rv.setTextViewText(R.id.head_count, "${day.tasks.count { it.done }} of ${day.tasks.size}")
    rv.setOnClickPendingIntent(R.id.head, open(c, "week"))
    rv.setOnClickPendingIntent(R.id.head_add, open(c, "add"))
  }

  /** A low widget (one row of the home screen) has less room around its content. */
  private fun room(c: Context, rv: RemoteViews, high: Int) {
    val d = c.resources.displayMetrics.density
    val side = (14 * d).toInt()
    val top = ((if (high < 130) 7 else 12) * d).toInt()
    rv.setViewPadding(android.R.id.background, side, top, side, top)
  }

  fun draw(c: Context, m: AppWidgetManager, id: Int, kind: String) {
    val o: Bundle = m.getAppWidgetOptions(id)
    // The size on an upright phone, in dp (0: the launcher did not say; then the size it starts with).
    val wide = o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH).let { if (it > 0) it else if (kind == "meetings") 210 else 340 }
    val high = o.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT).let { if (it > 0) it else if (kind == "next") 90 else 200 }
    val rv: RemoteViews
    when (kind) {
      "today" -> {
        // Wide: the meetings at the left and the tasks at the right, as a day in Bento on a PC.
        // Narrow: one list, the meetings over the tasks, as a day on the phone.
        val two = wide >= 270
        rv = RemoteViews(c.packageName, if (two) R.layout.widget_two else R.layout.widget_one)
        head(c, rv, wide, true)
        room(c, rv, high)
        if (two) {
          list(c, rv, R.id.list, "meet", id)
          list(c, rv, R.id.list2, "tasks", id)
        } else list(c, rv, R.id.list, "day", id)
      }
      "tasks" -> {
        rv = RemoteViews(c.packageName, R.layout.widget_one)
        head(c, rv, wide, false)
        room(c, rv, high)
        list(c, rv, R.id.list, "open", id)
      }
      "meetings" -> {
        rv = RemoteViews(c.packageName, R.layout.widget_one)
        head(c, rv, wide, false)
        rv.setViewVisibility(R.id.head_add, View.GONE)
        room(c, rv, high)
        list(c, rv, R.id.list, "meet", id)
      }
      else -> rv = next(c, id, wide, high)
    }
    m.updateAppWidget(id, rv)
    if (WITH_ROWS) return
    @Suppress("DEPRECATION")
    m.notifyAppWidgetViewDataChanged(id, R.id.list)
    @Suppress("DEPRECATION")
    m.notifyAppWidgetViewDataChanged(id, R.id.list2)
  }

  /** Next meeting: the one that runs or comes next, in the colour of its tag; a high one lists the ones after it. */
  private fun next(c: Context, id: Int, wide: Int, high: Int): RemoteViews {
    val day = if (WidgetStore.signedOut(c)) null else WidgetStore.today(c)
    val now = minuteNow()
    val n = if (day != null) nextOf(day, now) else Next(null, false, emptyList())
    val tall = high >= 150 && n.then.isNotEmpty()
    val rv = RemoteViews(c.packageName, if (tall) R.layout.widget_next_tall else R.layout.widget_next)
    val main = n.main
    val color = main?.color ?: Look.DIM
    rv.setInt(R.id.next_bg, "setColorFilter", if (main == null) Look.PANEL else Look.mix(color, Look.PANEL, 0.20f))
    rv.setInt(R.id.next_stripe, "setColorFilter", if (main == null) 0xFF3A3A3A.toInt() else color)
    val soft = Look.mix(Look.TEXT, Look.PANEL, 0.7f)
    if (main == null) {
      rv.setTextViewText(R.id.next_label, "Today")
      rv.setTextColor(R.id.next_label, Look.DIM)
      rv.setTextViewText(R.id.next_title, if (WidgetStore.signedOut(c)) "Open Bento to sign in" else if (day == null) "Open Bento to see today" else "No more meetings")
      rv.setViewVisibility(R.id.next_time, View.GONE)
    } else {
      val start = main.start!!
      val wait = start - now
      val label = if (n.running) "Now" + (main.end?.let { " · until ${Look.time(it)}" } ?: "")
      else "Next · in " + (if (wait < 60) "$wait min" else "${wait / 60} h" + (if (wait % 60 > 0) " ${wait % 60} min" else ""))
      rv.setTextViewText(R.id.next_label, label)
      rv.setTextColor(R.id.next_label, Look.mix(color, Look.WHITE, 0.8f))
      rv.setTextViewText(R.id.next_title, main.title)
      rv.setViewVisibility(R.id.next_time, View.VISIBLE)
      rv.setTextViewText(R.id.next_time, if (main.end != null && main.end > start) "${Look.time(start)} to ${Look.time(main.end)}" else Look.time(start))
      rv.setTextColor(R.id.next_time, soft)
    }
    rv.setTextViewTextSize(R.id.next_title, TypedValue.COMPLEX_UNIT_SP, if (wide < 200) 15f else 19f)
    // The one after it at the right, where there is room and no list of them.
    val then = n.then.firstOrNull()
    val beside = then != null && !tall && wide >= 270
    rv.setViewVisibility(R.id.next_then, if (beside) View.VISIBLE else View.GONE)
    if (beside) {
      rv.setTextViewText(R.id.next_then_text, "${Look.time(then!!.start!!)} ${then.title}")
      rv.setTextColor(R.id.next_then_text, soft)
      rv.setTextColor(R.id.next_then_label, soft)
    }
    if (tall) list(c, rv, R.id.list, "later", id)
    rv.setOnClickPendingIntent(android.R.id.background, open(c, "calendar"))
    return rv
  }

  // ---- the minute, and the look for news

  /**
   * The widgets are drawn again at each minute while the phone is awake ("in 54 min", the line of
   * the time now), and Bento is asked for news every half hour (WidgetSync). Android lets only an
   * exact alarm come at the minute; without leave for one, the widgets follow a little late.
   */
  fun arm(c: Context) {
    val am = c.getSystemService(AlarmManager::class.java) ?: return
    val at = (System.currentTimeMillis() / 60_000 + 1) * 60_000 + 300
    val pi = actions(c, ACTION_MINUTE, false)
    try {
      if (Build.VERSION.SDK_INT < 31 || am.canScheduleExactAlarms()) am.setExact(AlarmManager.RTC, at, pi) else am.set(AlarmManager.RTC, at, pi)
    } catch (e: SecurityException) {
      am.set(AlarmManager.RTC, at, pi)
    }
    WidgetSync.every(c)
  }

  fun disarm(c: Context) {
    if (any(c)) return
    c.getSystemService(AlarmManager::class.java)?.cancel(actions(c, ACTION_MINUTE, false))
    WidgetSync.stop(c)
  }
}

abstract class BentoWidget(private val kind: String) : AppWidgetProvider() {
  override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
    val c = context.applicationContext
    val wait = goAsync()
    Widgets.later({ for (id in ids) Widgets.draw(c, manager, id, kind) }) { wait.finish() }
    Widgets.arm(c)
  }

  /** The widget got another size. */
  override fun onAppWidgetOptionsChanged(context: Context, manager: AppWidgetManager, id: Int, options: Bundle) {
    val c = context.applicationContext
    val wait = goAsync()
    Widgets.later({ Widgets.draw(c, manager, id, kind) }) { wait.finish() }
  }

  /** The first widget of its kind: ask Bento how things are. */
  override fun onEnabled(context: Context) {
    Widgets.arm(context)
    WidgetSync.now(context)
  }

  override fun onDisabled(context: Context) = Widgets.disarm(context)
}

class TodayWidget : BentoWidget("today")
class TasksWidget : BentoWidget("tasks")
class NextWidget : BentoWidget("next")
class MeetingsWidget : BentoWidget("meetings")

/**
 * The two widgets for a new weekly note (1.84):
 * a small round button (the Notes icon of Bento with a green +) and
 * a bar ("Add a note to this week"). They show nothing of Bento, so they need no text from the
 * page, no minute and no look for news (they are not in Widgets.KINDS): a touch opens Bento at the
 * weekly notes of this week with a new note at the top (MainActivity.kt: "note").
 */
abstract class NoteWidget(private val layout: Int) : AppWidgetProvider() {
  override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
    val c = context.applicationContext
    val wait = goAsync()
    Widgets.later({
      val rv = RemoteViews(c.packageName, layout)
      rv.setOnClickPendingIntent(R.id.note_root, Widgets.open(c, "note"))
      for (id in ids) manager.updateAppWidget(id, rv)
    }) { wait.finish() }
  }
}

class NoteButtonWidget : NoteWidget(R.layout.widget_note)
class NoteBarWidget : NoteWidget(R.layout.widget_note_bar)

/** A tick in a widget, and the minute. */
class WidgetActions : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val c = context.applicationContext
    when (intent.action) {
      Widgets.ACTION_TICK -> {
        val id = intent.getStringExtra(Widgets.EXTRA_ID) ?: return
        WidgetStore.tick(c, id, intent.getBooleanExtra(Widgets.EXTRA_DONE, true))
        val wait = goAsync()
        Widgets.updateAll(c) { wait.finish() }
        WidgetSync.now(c)
      }
      Widgets.ACTION_MINUTE -> {
        if (!Widgets.any(c)) return
        val wait = goAsync()
        Widgets.updateAll(c) { wait.finish() }
        Widgets.arm(c)
      }
    }
  }
}
