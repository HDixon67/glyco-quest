# 🅿️ Parking lot

Ideas and to-dos for Glyco Quest (was CGM Hub) / Nightscout, saved for later.
Add with "park this: …". Ask "what's in the parking lot?" anytime.

## Parked

- [ ] **App Store / public release readiness** (parked Dec 26, 2026; separate from feature work): Health Canada / FDA rules for diabetes apps (anything near dosing), app store medical-app policies, each user needs their own Nightscout (or another data source), Claude API keys can't live in the app (needs a small server), privacy policy + data handling, onboarding for strangers.
- [ ] **AI label reader backup** (fits under Plate photo below) — use the Claude API (Haiku) when the on-device photo reading struggles. Needs an Anthropic API key (Claude Console, prepaid). About $0.0003 per scan.
- [ ] **Explore: 3.6 vs 2.9** — headline and table show different numbers. Pick one: lowest point (recommended), end value, or show both.
- [ ] **Relabel the top strip "by 1h…"** — wording is unclear.
- [ ] **"I've already eaten this" option for bolusing** — log food after the fact: set the time you ate, and choose insulin time as "now" or adjust it too. Should then calculate the bolus with that in mind (food already absorbing).
- [ ] **xDrip+ reads the G7 directly** — instead of copying the Dexcom app's notification (which adds stale extra readings). Check it works alongside the Dexcom app first. CGM Hub already smooths the arrows either way.

### Claude API features (picked Dec 2026)
One Anthropic API key covers all of these. Haiku keeps it about $2/month or less. Rule: Claude never gives insulin doses; the bolus calculator always does, and Heidi likes watching it fill in.

- [x] **Coach chat** (built Dec 2026, with 🧭 What now?, 📷 food photo and snack-idea buttons) — ask questions, get suggestions on eating and management, using your own data. Food photos and "what now" can live inside it.
- [x] **Plate photo → nutrition** — estimate carbs/macros from a photo of food (no label needed); you confirm, then it fills the bolus calculator. *(Done Dec 2026: one tap adds the foods to Food & Bolus, matching your saved foods/brands first.)*
- [x] **"What now?" button** — tap Spike / Dip on Home: tips as a mini-quest checklist, knows about a recent correction or treat, chat prompts.
- [ ] **Living morning brief** — the brief/story becomes a 3-line recap that updates through the day as new insights come in.
- [ ] **Forgot-to-log catcher** — notices a rise with no meal logged and asks "Did you eat?"; quick reply logs it.
- Skipped for now: one-sentence logging (prefers the calculator flow).

### Glyco Quest (rebrand, Dec 2026)
- [x] New name, white look, Lumi as the coach, Spike & Dip talking on Home (PR #67)
- [x] **Lumi sees ALL your data** — looks up nutrients (lowest vs targets), meals, glucose by time of day, lows, sleep/steps, mood, meds, cycle, settings history and visits, up to 90 days.
- [x] Calendar events: ✓ done / ✕ ignore.
- [x] **Changes tied to results:** each change on its own (per time block / setting), aimed at Dip or Spike, measured on its own meals / corrections / nights. Insights → Changes + visit review.
- [ ] **New visit report** (page 1 snapshot + page 2 "what we changed, what happened") — Heidi is designing it; the per-change numbers are ready.
- [ ] **Revamp the Quests tab** with Lumi as the buddy (replace the pet). Needs new art.
- [ ] Use the spare art: full-body Spike & Dip (e.g. Journey / Quests), and the trio on a welcome screen.
- [ ] Android app: install the new build so the name and Lumi icon show on your phone.

## Watch

- Libre 3 Plus via LibreLinkUp is the uploader (Northflank `librelinkup` service, turned back on Dec 2026). If readings stop, check that service and the LibreLinkUp app first. Keep low alarms on in the Libre app.

## Done

- ✅ 🍷 Alcohol: log drinks, 24 h chart after, bedtime card on nights you drank (Dec 2026)
- ✅ Dexcom → Nightscout via xDrip+ (Dec 2026)
- ✅ Nightscout read-only token for Claude (saved in the cloud environment, never in chat)
- ✅ Steadier trend arrows: worked out from the readings, ignoring xDrip+'s re-saved copies
- ✅ Old Dexcom `connect` settings removed; `librelinkup` paused
- ✅ 🧾 Nutrition label photo reading (PR #62)
- ✅ Food search backups when USDA / Open Food Facts are slow (PR #62)

## Own repo move (Dec 13)
- [x] App moved to HDixon67/glyco-quest with its history (cgm-hub, cgm-hub-android, app tests, notes)
- [x] Brand-new Android app (io.github.hdixon67.glycoquest) pointing at hdixon67.github.io/glyco-quest, own signing key (encrypted in the repo, unlocked by the ANDROID_KEY_PASSWORD secret)
- [ ] Install the new app, restore the backup, then uninstall the old app
- [ ] Then remove the app files and its workflows from the cgm-remote-monitor fork (it stays only for the Nightscout server)
