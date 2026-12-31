---
name: release-nomspin
description: Release checklist for the NomSpin iPhone app and website (where2eat repo). Use EVERY time before a NomSpin release - submitting to App Store review, uploading a TestFlight build, or publishing the website - and when asked for a smoke test or "is it ready to release / submit".
---

# Release NomSpin

Run from the repo root. Never release on an old, partial or failed test, and never weaken or repeat a check until it happens to pass. If the check is wrong rather than the app, fix the check and say so. Report in plain words; the owner is not a developer.

| Request | Steps |
| --- | --- |
| Smoke test only | 1 |
| Website update | 1, 3 |
| TestFlight build | 1, 2 (3 as well if `src/`, `public/` or `functions/` changed) |
| Submit for review | 1 to 5 |

**No need to ask (owner, 2026-12-31):** publishing the website and uploading to TestFlight, once the tests pass (before publishing, only `live: website is this version` may fail). Report it afterwards.

**Ask the owner first, each time:** submitting for review, releasing, and changing prices or store text.

## 1. Smoke test

Commit first: a result counts only for a clean commit.

```bash
npm run smoke                # everything, parts side by side
npm run smoke -- web ios     # only some parts; does not count for a release
```

- `api` the two server functions with a pretend Google: errors, limits, and that the paid field list has not grown
- `web` every feature clicked through in Chrome with pretend map services: wheel, number of places, winner window, saved lists (200 m, 30 days, refresh), settings that filter without searching again (closed now, hotels and malls, recent winners), group veto, sharing the favorites list by QR code or link, favorites (the settings and the place you are count for them too), adding a place, sharing and its QR code, Chinese, and Google, OpenStreetMap or location not working
- `live` the real website: same version as this commit, Google search with real opening hours, closed places and hotels left out, a shared list link, OpenStreetMap backup, map
- `ios` fresh install in the simulator with real taps: location refused and allowed, map, favorites, adding, share sheet, restart, moving to another place, Chinese; and in a second simulator the app without Google (Apple Maps search and map)

If the website is behind this commit, only `live: website is this version` fails: do step 3, then run the full test again. A WARN that Google search is not working means the Google Cloud trial ended or a limit was reached: the app still works on Apple Maps (the website on OpenStreetMap), but tell the owner.

A new place in a busy city takes 6 Google searches, so a full run makes about 25 to 35 (1,000 a month are free). Look at `.release/shots/` even when all passes: layout problems do not fail a check. In the simulator emoji and Chinese show as "?" boxes; that is a simulator fault.

New feature or fixed bug since the last release? Add a check for it in `scripts/release/` first.

## 2. TestFlight build

Raise `CURRENT_PROJECT_VERSION` (both places in `ios/App/App.xcodeproj/project.pbxproj`; also `MARKETING_VERSION` once that version is on sale), commit, run step 1, then:

```bash
npm run release:ios -- --upload    # build, sign, check inside the app, upload, wait for Apple
```

It refuses to upload without a passed smoke test of the same commit. It needs `.release.local` (ASC_KEY_ID, ASC_ISSUER_ID) and `.env.local` (map key), which are not in git because the repo is public.

## 3. Website

`git push origin HEAD:claude/restaurant-roulette-app-4ydckv`, wait about a minute for Cloudflare, then `node scripts/release/live.mjs`.

## 4. On a real iPhone (ask the owner; the simulator cannot do these)

Give this list with the TestFlight build number and wait for the answers:
1. Spin near where you are: are the places right, and does the map show?
2. Open the winner in Google Maps.
3. Share the picture to WhatsApp and to WeChat; scan its QR code with another phone.
4. Share as text to WhatsApp; both links open.
5. Add a place, close the app fully, open it again: still in Favorites.
6. Favorites, "Share this list": a colleague scans the QR code, sees the list, and on an iPhone with this build "Open in the NomSpin app" works.
7. Settings, leave out places closed now: are the places left really open?
8. Group veto with the phone passed around, then spin.

## 5. Submit for review

Look at `store/screenshots/` and `store/creative/` (header and search results pictures): do they still look like the app? Then choose the new build and update the store page with `set -a; . ./.release.local; node store/fill-appstore.mjs`, then:

```bash
npm run release:check   # smoke result for this commit + App Store Connect
```

Every line must be PASS; tell the owner what each WARN means. Then ask for a clear yes, stating version, build and that they press Release themselves after approval. After submitting, read the state back from App Store Connect and report it.
