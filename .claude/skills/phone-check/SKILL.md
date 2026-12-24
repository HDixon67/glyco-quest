---
name: phone-check
description: Check a Glyco Quest change in a real browser at phone size against a fake Nightscout (low, normal, high, rising, falling, Nightscout down, no data), with an optional pretend Android app. Use after any change to cgm-hub/ before committing, to confirm a screen or sheet works and has no page errors, and to take a screenshot of it.
---

# Phone check

Runs the app from `cgm-hub/` in Chromium at 390×844 with every Nightscout call answered by
`tools/phone-check.js`. No real data is read or written.

## Run it

```sh
node tools/phone-check.js --scenario <low|normal|high|rising|falling|down|empty> --out <scratchpad>/shot.png
```

Useful options (see the header of `tools/phone-check.js` for all):

- `--eval "<js>"`: open the thing you changed, e.g. `window.CGMHubLowTreat.recheckSheet()`,
  `window.CGMHubCoach.open()`, `(window.CGMHubCore.go('log'), window.CGMHubLogHub.openSheet('meds'))`.
- `--show "<css>"`: print that element's text, e.g. `.hs-card`, `.lc-wrap`, `#nl-basal`.
- `--treatments file.json` / `--settings file.json`: logs and settings to start with (write them to the scratchpad).
- `--native Recheck,Timer,Widget`: pretend to be the Android app. Plugin calls are logged in `nativeCalls`, not run.

Exit code 1 means the page threw errors (listed in `errors`).

## What to check

1. Run at least the scenario the change is about, plus `down` if it touches loading or saving.
2. `errors` is empty.
3. `show` / `bgNow` / `nativeCalls` / `posted` say what you expect.
4. Look at the screenshot (Read the PNG). Check the layout at phone width: nothing cut off or overlapping.
5. Put the results in the PR's **Checks** section, in plain words.

## Limits

- It can't show real Android behaviour: notifications, alarms, keyboard insets, Health Connect.
  Say so in the PR and ask the user to check on the phone after installing the new APK.
- It needs Playwright and a Chromium it can launch (`require('playwright')`).
- If a proxy refuses `fake-ns.example`, that's harmless: requests to it are answered inside the browser.
