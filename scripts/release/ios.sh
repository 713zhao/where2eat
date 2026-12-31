#!/usr/bin/env bash
# iPhone app in the simulator: builds the app with the web build in dist/, installs it and runs the UI tests.
set -uo pipefail
cd "$(dirname "$0")/../.."
OUT="$PWD/.release"; DD="$OUT/dd"; NAME="NomSpin Smoke"
mkdir -p "$OUT/shots"; rm -f "$OUT/ios.json"
fail() { printf '[{"part":"ios","state":"FAIL","name":"%s","detail":"%s"}]' "$1" "$2" > "$OUT/ios.json"; echo "FAIL ios: $1 → $2"; exit 1; }
npx cap sync ios > "$OUT/ios-build.log" 2>&1 || fail "cap sync" "see .release/ios-build.log"
git diff --quiet -- ios || echo "WARN ios: cap sync changed files under ios/ (git diff -- ios)"
# Its own simulators, so a run never disturbs one that is used for something else: one for the app, one for the app without Google.
sim() { xcrun simctl list devices available | grep -F "$1 (" | grep -oE '[0-9A-F-]{36}' | head -1; }
UDID=$(sim "$NAME"); [ -n "$UDID" ] || { xcrun simctl create "$NAME" "iPhone 17 Pro" > /dev/null 2>&1; UDID=$(sim "$NAME"); }
UDID2=$(sim "$NAME 2"); [ -n "$UDID2" ] || { xcrun simctl create "$NAME 2" "iPhone 17 Pro" > /dev/null 2>&1; UDID2=$(sim "$NAME 2"); }
[ -n "$UDID" ] && [ -n "$UDID2" ] || fail "simulator" "no iPhone simulator: Xcode > Settings > Components (or: xcrun simctl runtime scan-and-mount)"
xcrun simctl boot "$UDID" 2>/dev/null; xcrun simctl boot "$UDID2" 2>/dev/null
trap 'xcrun simctl shutdown "$UDID" 2>/dev/null; xcrun simctl shutdown "$UDID2" 2>/dev/null' EXIT
xcodebuild -project ios/App/App.xcodeproj -scheme App -configuration Debug -destination "id=$UDID" -derivedDataPath "$DD" build COMPILER_INDEX_STORE_ENABLE=NO >> "$OUT/ios-build.log" 2>&1 || fail "app builds for the simulator" "see .release/ios-build.log"
xcodebuild build-for-testing -project scripts/release/ios/P.xcodeproj -scheme Host -destination "id=$UDID" -derivedDataPath "$OUT/dd-tests" >> "$OUT/ios-build.log" 2>&1 || fail "UI tests build" "see .release/ios-build.log"
RUN=$(ls -t "$OUT"/dd-tests/Build/Products/*.xctestrun | head -1)
APP="$DD/Build/Products/Debug-iphonesimulator/App.app"; ID=com.where2eat.roulette
for U in "$UDID" "$UDID2"; do
  xcrun simctl bootstatus "$U" > /dev/null
  # A fresh install, like a new customer's (this only removes the app from the simulator).
  xcrun simctl uninstall "$U" $ID 2>/dev/null
  xcrun simctl install "$U" "$APP" || fail "app installs" "simctl install"
  # Marina Bay, Singapore: always plenty of restaurants.
  xcrun simctl location "$U" set 1.2834,103.8607
done
# The copy in the second simulator gets a page that refuses Google's search and map. The real app has no such switch.
xcrun simctl privacy "$UDID2" grant location $ID
python3 - "$(xcrun simctl get_app_container "$UDID2" $ID app)/public/index.html" <<'PY'
import sys
p = sys.argv[1]; s = open(p).read(); assert "<head>" in s
open(p, "w").write(s.replace("<head>", """<head><meta http-equiv="Content-Security-Policy" content="script-src capacitor: 'unsafe-inline'"><script>
{const real = Capacitor.nativePromise; Capacitor.nativePromise = (plugin, method, o) => String(o?.url).endsWith('/api/places') ? Promise.reject(new Error('Google is down (test)')) : real.call(Capacitor, plugin, method, o)}
</script>""", 1))
PY
ui() { TEST_RUNNER_SHOTS="$OUT/shots" xcodebuild test-without-building -xctestrun "$RUN" -destination "id=$1" -resultBundlePath "$OUT/$2.xcresult" "$3" > "$OUT/$2.log" 2>&1; }
rm -rf "$OUT/ios-main.xcresult" "$OUT/ios-apple.xcresult"
ui "$UDID2" ios-apple -only-testing:UITests/T/testDGoogleDown & APPLE=$!
ui "$UDID" ios-main -skip-testing:UITests/T/testDGoogleDown; CODE=$?
wait $APPLE || CODE=1
cat "$OUT/ios-main.log" "$OUT/ios-apple.log" > "$OUT/ios-test.log"
python3 - "$OUT" "$CODE" <<'PY'
import json, re, sys
out, code = sys.argv[1], int(sys.argv[2])
rows = [{"part": "ios", "state": s, "name": n} for s, n in re.findall(r"^SMOKE (PASS|FAIL) (.+)$", open(out + "/ios-test.log", errors="replace").read(), re.M)]
if code and not any(r["state"] == "FAIL" for r in rows) or len(rows) < 50:
    rows.append({"part": "ios", "state": "FAIL", "name": "UI tests ran to the end", "detail": f"exit {code}, {len(rows)} checks: see .release/ios-test.log"})
json.dump(rows, open(out + "/ios.json", "w"), indent=1)
for r in rows: print(r["state"], "ios:", r["name"], r.get("detail", ""))
bad = sum(r["state"] == "FAIL" for r in rows)
print(f"ios: {len(rows) - bad} passed, {bad} failed")
sys.exit(1 if bad else 0)
PY
