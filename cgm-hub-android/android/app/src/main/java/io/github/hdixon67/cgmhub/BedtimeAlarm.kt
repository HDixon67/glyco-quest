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

/**
 * The bedtime reminder on nights you drank: alcohol can drop glucose hours later, often overnight.
 * The page works out when (alcohol.js bedtimeAt) and the words, and schedules it with
 * Capacitor.Plugins.Recheck.bedtime({ at, title, text }). Logging another drink replaces it;
 * "Got it" in the app cancels it. Tapping it opens the app.
 */
object BedtimeAlarm {
    const val CHANNEL = "gq-bedtime"
    const val NOTE_ID = 4117
    const val FIRE = "io.github.hdixon67.glycoquest.BEDTIME_FIRE"

    private fun pending(ctx: Context): PendingIntent =
        PendingIntent.getBroadcast(ctx, 47, Intent(ctx, BedtimeReceiver::class.java).setAction(FIRE),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)

    fun schedule(ctx: Context, at: Long, title: String, text: String) {
        val now = System.currentTimeMillis()
        val time = at.coerceIn(now + 60_000L, now + 24 * 3600_000L)
        WidgetRender.prefs(ctx).edit().putLong("bedtimeAt", time).putString("bedtimeTitle", title).putString("bedtimeText", text).apply()
        val am = ctx.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val exact = Build.VERSION.SDK_INT < Build.VERSION_CODES.S || am.canScheduleExactAlarms()
        if (exact) am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, time, pending(ctx))
        else am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, time, pending(ctx))
    }

    fun cancel(ctx: Context) {
        (ctx.getSystemService(Context.ALARM_SERVICE) as AlarmManager).cancel(pending(ctx))
        WidgetRender.prefs(ctx).edit().remove("bedtimeAt").remove("bedtimeTitle").remove("bedtimeText").apply()
        NotificationManagerCompat.from(ctx).cancel(NOTE_ID)
    }

    fun channel(ctx: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val nm = ctx.getSystemService(NotificationManager::class.java)
        if (nm.getNotificationChannel(CHANNEL) != null) return
        val ch = NotificationChannel(CHANNEL, "Bedtime after drinks", NotificationManager.IMPORTANCE_HIGH)
        ch.description = "On nights you log alcohol: a reminder before bed that it can lower glucose overnight."
        ch.enableVibration(true)
        nm.createNotificationChannel(ch)
    }

    fun fire(ctx: Context) {
        val p = WidgetRender.prefs(ctx)
        val title = p.getString("bedtimeTitle", null) ?: "🍷 Before bed"
        val text = p.getString("bedtimeText", null) ?: "Alcohol can drop you hours later. Have a snack with some carbs and keep your low alarm on."
        p.edit().remove("bedtimeAt").apply()
        channel(ctx)
        val b = NotificationCompat.Builder(ctx, CHANNEL)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle(title)
            .setContentText(text)
            .setStyle(NotificationCompat.BigTextStyle().bigText(text))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setDefaults(NotificationCompat.DEFAULT_SOUND or NotificationCompat.DEFAULT_VIBRATE)
            .setAutoCancel(true)
            .setContentIntent(RecheckAlarm.openApp(ctx, "alcohol", 48))
        try { NotificationManagerCompat.from(ctx).notify(NOTE_ID, b.build()) } catch (e: SecurityException) { /* notifications turned off */ }
    }
}

class BedtimeReceiver : BroadcastReceiver() {
    override fun onReceive(ctx: Context, intent: Intent) {
        if (intent.action == BedtimeAlarm.FIRE) BedtimeAlarm.fire(ctx.applicationContext)
    }
}
