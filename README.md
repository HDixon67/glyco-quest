# Glyco Quest

A type 1 diabetes companion app: glucose, doses, food, insights and a bolus calculator, with Lumi, Spike and Dip.

- `cgm-hub/`: the web app (plain HTML, CSS and JavaScript, no build step). Published with GitHub Pages.
- `cgm-hub-android/`: the Android app (a Capacitor wrapper that opens the web app and adds Health Connect).
- `tests/`: offline tests. Run `npm install` then `npm test`.

See `cgm-hub/README.md` for what the app does and how to set it up.

Today the app reads and saves data through your own Nightscout site. Nightscout itself lives in a separate repository.

> ⚠️ Personal tool, not a medical device. Dose suggestions must be checked by you and your care team.

Copyright © 2026. All rights reserved. No license is granted yet.
