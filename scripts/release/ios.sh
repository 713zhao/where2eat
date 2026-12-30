#!/usr/bin/env bash
# iPhone app in the simulator: builds the app with the web build in dist/, installs it and runs the UI tests.
set -uo pipefail
cd "$(dirname "$0")/../.."
OUT="$PWD/.release"; DD="$OUT/dd"; NAME="NomSpin Smoke"
mkdir -p "$OUT/shots"; rm -f "$OUT/ios.json"
fail() { printf '[{"part":"ios","state":"FAIL","name":"%s","detail":"%s"}]' "$1" "$2" > "$OUT/ios.json"; echo "FAIL ios: $1 → $2"; exit 1; }
npx cap sync ios > "$OUT/ios-build.log" 2>&1 || fail "cap sync" "see .release/ios-build.log"
git diff --quiet -- ios || echo "WARN ios: cap sync changed files under ios/ (git diff -- ios)"
# Its own simulator, so a run never disturbs one that is used for something else.
sim() { xcrun simctl list devices available | grep -F "$NAME (" | grep -oE '[0-9A-F-]{36}' | head -1; }
UDID=$(sim); [ -n "$UDID" ] || { xcrun simctl create "$NAME" "iPhone 17 Pro" > /dev/null 2>&1; UDID=$(sim); }
[ -n "$UDID" ] || fail "simulator" "no iPhone simulator: Xcode > Settings > Components (or: xcrun simctl runtime scan-and-mount)"
xcrun simctl boot "$UDID" 2>/dev/null
trap 'xcrun simctl shutdown "$UDID" 2>/dev/null' EXIT
xcodebuild -project ios/App/App.xcodeproj -scheme App -configuration Debug -destination "id=$UDID" -derivedDataPath "$DD" build COMPILER_INDEX_STORE_ENABLE=NO >> "$OUT/ios-build.log" 2>&1 || fail "app builds for the simulator" "see .release/ios-build.log"
xcrun simctl bootstatus "$UDID" > /dev/null
# A fresh install, like a new customer's (this only removes the app from the simulator).
xcrun simctl uninstall "$UDID" com.where2eat.roulette 2>/dev/null
xcrun simctl install "$UDID" "$DD/Build/Products/Debug-iphonesimulator/App.app" || fail "app installs" "simctl install"
# Marina Bay, Singapore: always plenty of restaurants.
xcrun simctl location "$UDID" set 1.2834,103.8607
TEST_RUNNER_SHOTS="$OUT/shots" xcodebuild test -project scripts/release/ios/P.xcodeproj -scheme Host -destination "id=$UDID" -derivedDataPath "$OUT/dd-tests" > "$OUT/ios-test.log" 2>&1
CODE=$?
python3 - "$OUT" "$CODE" <<'PY'
import json, re, sys
out, code = sys.argv[1], int(sys.argv[2])
rows = [{"part": "ios", "state": s, "name": n} for s, n in re.findall(r"^SMOKE (PASS|FAIL) (.+)$", open(out + "/ios-test.log", errors="replace").read(), re.M)]
if code and not any(r["state"] == "FAIL" for r in rows) or len(rows) < 36:
    rows.append({"part": "ios", "state": "FAIL", "name": "UI tests ran to the end", "detail": f"exit {code}, {len(rows)} checks: see .release/ios-test.log"})
json.dump(rows, open(out + "/ios.json", "w"), indent=1)
for r in rows: print(r["state"], "ios:", r["name"], r.get("detail", ""))
bad = sum(r["state"] == "FAIL" for r in rows)
print(f"ios: {len(rows) - bad} passed, {bad} failed")
sys.exit(1 if bad else 0)
PY
