package io.github.hdixon67.cgmhub

import android.app.AlarmManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import org.json.JSONArray
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import kotlin.concurrent.thread

/**
 * The low-treatment re-check. 15 min after a low treat (or 5 more when you tap Wait) this alarm fires,
 * fetches your latest reading from Nightscout and shows a notification:
 *  - still low  → "Log another treat" or "Wait 5 min"
 *  - back up    → "No need to treat again" (and "Check again in 5 min")
 *  - no reading → asks, with both buttons
 * Uses the Nightscout address/token/range the widget already keeps (WidgetRender.prefs).
 */
object RecheckAlarm {
    const val CHANNEL = "gq-recheck"
    const val NOTE_ID = 4115
    const val FIRE = "io.github.hdixon67.glycoquest.RECHECK_FIRE"
    const val WAIT = "io.github.hdixon67.glycoquest.RECHECK_WAIT"

    private fun firePending(ctx: Context): PendingIntent =
        PendingIntent.getBroadcast(ctx, 41, Intent(ctx, RecheckReceiver::class.java).setAction(FIRE),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)

    fun schedule(ctx: Context, seconds: Int) {
        val am = ctx.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val at = System.currentTimeMillis() + seconds.coerceIn(60, 6 * 3600) * 1000L
        val pi = firePending(ctx)
        val exact = Build.VERSION.SDK_INT < Build.VERSION_CODES.S || am.canScheduleExactAlarms()
        if (exact) am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi)
        else am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi)
        WidgetRender.prefs(ctx).edit().putLong("recheckAt", at).apply()
    }

    fun cancel(ctx: Context) {
        (ctx.getSystemService(Context.ALARM_SERVICE) as AlarmManager).cancel(firePending(ctx))
        WidgetRender.prefs(ctx).edit().remove("recheckAt").apply()
        NotificationManagerCompat.from(ctx).cancel(NOTE_ID)
    }

    fun channel(ctx: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val nm = ctx.getSystemService(NotificationManager::class.java)
        if (nm.getNotificationChannel(CHANNEL) != null) return
        val ch = NotificationChannel(CHANNEL, "Low re-check", NotificationManager.IMPORTANCE_HIGH)
        ch.description = "After a low treatment: are you back up, or still low?"
        ch.enableVibration(true)
        ch.vibrationPattern = longArrayOf(0, 400, 200, 400)
        nm.createNotificationChannel(ch)
    }

    /** Opens the app on a given action: "recheck" (the re-check sheet) or "treat" (log another low treat). */
    fun openApp(ctx: Context, action: String, code: Int): PendingIntent {
        val i = Intent(ctx, MainActivity::class.java).apply {
            putExtra("gqAction", action)
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        return PendingIntent.getActivity(ctx, code, i, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }

    private val ARROWS = mapOf("DoubleUp" to "⇈", "SingleUp" to "↑", "FortyFiveUp" to "↗", "Flat" to "→",
        "FortyFiveDown" to "↘", "SingleDown" to "↓", "DoubleDown" to "⇊")

    /** Runs off the main thread: fetch the latest reading and post the notification. */
    fun fire(ctx: Context) {
        val p = WidgetRender.prefs(ctx)
        p.edit().remove("recheckAt").apply()
        var sgv = -1; var date = 0L; var dir = ""
        val base = p.getString("url", null); val token = p.getString("token", null)
        if (!base.isNullOrEmpty() && !token.isNullOrEmpty()) {
            try {
                val c = URL(base + "/api/v1/entries/sgv.json?count=1&token=" + URLEncoder.encode(token, "UTF-8")).openConnection() as HttpURLConnection
                c.connectTimeout = 10_000; c.readTimeout = 10_000
                c.setRequestProperty("Accept", "application/json")
                try {
                    if (c.responseCode == 200) {
                        val arr = JSONArray(c.inputStream.bufferedReader().readText())
                        if (arr.length() > 0) { val a = arr.getJSONObject(0); sgv = a.optInt("sgv", -1); date = a.optLong("date", 0L); dir = a.optString("direction", "") }
                    }
                } finally { c.disconnect() }
            } catch (e: Exception) { /* offline: ask instead */ }
        }
        if (sgv <= 0) { sgv = p.getInt("sgv", -1); date = p.getLong("date", 0L); dir = p.getString("direction", "") ?: "" }
        val fresh = sgv > 0 && System.currentTimeMillis() - date < 12 * 60_000L
        val low = p.getFloat("low", 70f)
        val mmol = p.getString("units", "mmol") == "mmol"
        val shown = if (mmol) String.format(java.util.Locale.getDefault(), "%.1f", sgv / 18.0) else sgv.toString()
        val arrow = ARROWS[dir] ?: ""

        val title: String; val text: String; val stillLow: Boolean
        when {
            fresh && sgv < low -> { title = "🩸 Still low: $shown $arrow".trim(); text = "Treat again, or wait 5 more minutes to see if it comes up?"; stillLow = true }
            fresh -> { title = "✅ Back up: $shown $arrow".trim(); text = "No need to treat again. Nice work."; stillLow = false }
            else -> { title = "🩸 Time to re-check your glucose"; text = "No new reading yet. Still low? Treat again or wait 5 min."; stillLow = true }
        }
        channel(ctx)
        val wait = PendingIntent.getBroadcast(ctx, 42, Intent(ctx, RecheckReceiver::class.java).setAction(WAIT),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val b = NotificationCompat.Builder(ctx, CHANNEL)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle(title)
            .setContentText(text)
            .setStyle(NotificationCompat.BigTextStyle().bigText(text))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setDefaults(NotificationCompat.DEFAULT_SOUND)
            .setVibrate(longArrayOf(0, 400, 200, 400))
            .setAutoCancel(true)
            .setContentIntent(openApp(ctx, "recheck", 43))
        if (stillLow) b.addAction(0, "🍬 Log another treat", openApp(ctx, "treat", 44))
        b.addAction(0, if (stillLow) "⏳ Wait 5 min" else "⏳ Check again in 5 min", wait)
        try { NotificationManagerCompat.from(ctx).notify(NOTE_ID, b.build()) } catch (e: SecurityException) { /* notifications turned off */ }
    }
}

class RecheckReceiver : BroadcastReceiver() {
    override fun onReceive(ctx: Context, intent: Intent) {
        when (intent.action) {
            RecheckAlarm.FIRE -> {
                val done = goAsync()
                thread { try { RecheckAlarm.fire(ctx.applicationContext) } finally { done.finish() } }
            }
            RecheckAlarm.WAIT -> {
                NotificationManagerCompat.from(ctx).cancel(RecheckAlarm.NOTE_ID)
                RecheckAlarm.schedule(ctx, 5 * 60)
            }
        }
    }
}
