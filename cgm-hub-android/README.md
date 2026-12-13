# Glyco Quest for Android

A small Android app that opens Glyco Quest (the web app on GitHub Pages) and adds what a web page can't do:
reading **Health Connect** (steps, heart rate, resting heart rate, sleep, workouts, active calories from
Samsung Health / Galaxy Watch / other apps). The screens still load from the website, so normal Glyco Quest
updates arrive automatically. A new APK is only needed when the Android part changes.

## Install (no Play Store needed, free)
1. On your phone, open https://github.com/HDixon67/glyco-quest/releases/tag/android-latest
2. Download **glyco-quest.apk** and open it. Allow your browser to install apps if Android asks (once).
3. Open Glyco Quest → Settings → ❤️ Health Connect → **Connect**.

Updates: download the APK from the same link again; it installs over the old one (your settings stay).

## How it's built
`.github/workflows/cgm-hub-android.yml` builds with Capacitor + Gradle on GitHub Actions:
- pull requests: debug build only (checks it compiles)
- `master` / manual run: signed release build, published to the `android-latest` release

Signing: the first signed build makes a key and saves it in the repo **encrypted**
(`signing/release.keystore.enc`, alias `cgmhub`). Only the `ANDROID_KEY_PASSWORD` repository secret unlocks it.
That password is something you make up (long, like 5+ random words). Keep a copy of it in your password manager:
with the same password, every build signs with the same key, so updates install over the app.

Health data is read on the phone and saved to your own Nightscout as one `Health Summary` treatment per day.

## Home-screen widget
Long-press the home screen → Widgets → Glyco Quest. It shows glucose, arrow, change, time, insulin on board and the top side quest or next med, coloured low / in range / high (grey when the reading is over 15 minutes old).
- While the app is open, the web app sends updates through the `Widget` plugin (`WidgetPlugin.kt`).
- In the background, `WidgetWorker` fetches the latest reading from Nightscout every ~15 minutes (Android's minimum) using the address and token the app handed over (kept in the app's private storage).

## Food from Cronometer
Cronometer can share food to Health Connect (Cronometer → Settings → Health Connect → nutrition). The `HealthConnect` plugin reads Nutrition records, and `health.js` groups foods eaten together (same meal, within 45 min) into one CGM Hub meal ("Carb Correction", entered by "Cronometer (Health Connect)"). Meals already logged in CGM Hub within 45 minutes are skipped. The Food sheet lists today's imported meals with a 💉 Dose for it button; the Rapid sheet then doses for that meal's carbs.
