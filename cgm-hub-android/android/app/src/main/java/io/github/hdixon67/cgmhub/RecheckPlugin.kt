package io.github.hdixon67.cgmhub

import android.Manifest
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

/**
 * JS: Capacitor.Plugins.Recheck.schedule({ seconds: 900 }) · .cancel() · .takePending() → { action }
 * takePending returns what a notification tap asked for ("recheck", "treat" or "alcohol") and clears it.
 * Bedtime reminder after drinks: .bedtime({ at: ms, title, text }) · .cancelBedtime() (BedtimeAlarm).
 */
@CapacitorPlugin(name = "Recheck")
class RecheckPlugin : Plugin() {

    @PluginMethod
    fun schedule(call: PluginCall) {
        val seconds = call.getInt("seconds") ?: return call.reject("seconds is required")
        if (Build.VERSION.SDK_INT >= 33 &&
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            ActivityCompat.requestPermissions(activity, arrayOf(Manifest.permission.POST_NOTIFICATIONS), 4116)
        }
        RecheckAlarm.channel(context)
        RecheckAlarm.schedule(context, seconds)
        call.resolve(JSObject().put("scheduled", true).put("at", WidgetRender.prefs(context).getLong("recheckAt", 0L)))
    }

    @PluginMethod
    fun cancel(call: PluginCall) { RecheckAlarm.cancel(context); call.resolve() }

    @PluginMethod
    fun bedtime(call: PluginCall) {
        val at = call.getLong("at") ?: return call.reject("at is required")
        if (Build.VERSION.SDK_INT >= 33 &&
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            ActivityCompat.requestPermissions(activity, arrayOf(Manifest.permission.POST_NOTIFICATIONS), 4116)
        }
        BedtimeAlarm.channel(context)
        BedtimeAlarm.schedule(context, at, call.getString("title") ?: "🍷 Before bed", call.getString("text") ?: "")
        call.resolve(JSObject().put("scheduled", true).put("at", WidgetRender.prefs(context).getLong("bedtimeAt", 0L)))
    }

    @PluginMethod
    fun cancelBedtime(call: PluginCall) { BedtimeAlarm.cancel(context); call.resolve() }

    @PluginMethod
    fun takePending(call: PluginCall) {
        val p = WidgetRender.prefs(context)
        val a = p.getString("pendingAction", null)
        p.edit().remove("pendingAction").apply()
        call.resolve(JSObject().put("action", a ?: "").put("at", p.getLong("recheckAt", 0L)))
    }
}
