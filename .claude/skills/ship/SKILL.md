---
name: ship
description: The Glyco Quest change-to-PR routine. Use whenever a change to this repo is ready to go to the user: branch, run tests, phone-check, commit, open the PR in the standard layout, watch CI, report, and (for Android changes) watch the APK build and send the download link.
---

# Ship a change

The user has ADHD: keep every message short, give a link, and one clear next step. Never use em dashes.

## 1. Branch (before editing)

```sh
git fetch origin master && git checkout -B claude/<short-topic> origin/master
git branch --show-current   # must print the new branch, not master
```

Stop if the second line prints `master`: an earlier command failed.

## 2. Check

- `npm test` (or `npx -y mocha@10.8.2 --timeout 120000 'tests/cgmhub.*.test.js'`): all passing.
- New pure logic goes in its own UMD module with a `tests/cgmhub.<name>.test.js`.
- Run the **phone-check** skill for anything in `cgm-hub/`.
- Optional, for bigger changes: `/code-review`.

## 3. Commit

- Commit as the repo's usual author: `git -c user.name="$(git log -1 --format=%an)" -c user.email="$(git log -1 --format=%ae)" commit`.
- Message: short title, a plain paragraph on why, then the attribution lines the session asks for.
- Never put a model name in commits or PRs.
- Push: `git -c push.negotiate=true push -u origin <branch>` ("push negotiation failed" warnings are harmless).

## 4. Open the PR

Write the body to a scratchpad file, then:

```sh
gh api repos/HDixon67/glyco-quest/pulls -f title="<plain title>" -f head=<branch> -f base=master -F body=@<file> --jq .html_url
```

Body layout (short bullets, plain words):

```
## What changed
## What did NOT change
## Checks
## Known issues        (only if any)
## Decisions needed    (only if any)
```

End with the PR footer lines the session asks for.

## 5. Watch CI

- Subscribe to the PR's activity, and set a 50-minute check-in as a safety net.
- On CI done: check the check-runs (`test`, plus `build` when `cgm-hub-android/` changed) and `mergeable_state`.
- Green and `clean`: delete the check-in, tell the user "ready to merge" with the link.
- Red: find the cause, fix, push. Never skip or disable a test.
- The user merges. Never merge for them.

## 6. After merge

- Website changes go live on GitHub Pages in a few minutes: tell the user to refresh the app.
- If `cgm-hub-android/` changed, watch the **Build Glyco Quest Android app** run for the merge commit.
  When it's done, check the `android-latest` release asset updated, then send:
  "Download glyco-quest.apk from https://github.com/HDixon67/glyco-quest/releases/tag/android-latest and install it over the current app (your data stays)."
- Move the item to Done in `PARKING_LOT.md` if it came from there.

## Rules that always apply

- Safety first: never invent dose numbers (e.g. a max single dose); pin a KNOWN ISSUE instead of a silent fix.
- One PR per change or phase.
- Never print or ask for credentials. Cloud changes (Northflank) need the user's OK with the cost first.
