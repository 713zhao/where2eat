#!/usr/bin/env bash
# App Store build on this Mac: archive, sign, check the finished app, upload to TestFlight.
#   npm run release:ios             build and check only
#   npm run release:ios -- --upload also upload and wait until Apple has processed it
# Needs: "Apple Distribution" certificate in the keychain, the App Store profile named below, and the API key file in
# ~/.appstoreconnect/private_keys (App Manager role), with its IDs in .release.local. Raise CURRENT_PROJECT_VERSION in the Xcode project first.
set -euo pipefail
cd "$(dirname "$0")/../.."
TEAM=5M344R5SNM; BUNDLE=com.where2eat.roulette; PROFILE="${PROFILE:-Where2Eat Mac}"
set -a; . ./.release.local; set +a # ASC_KEY_ID and ASC_ISSUER_ID
PBX=ios/App/App.xcodeproj/project.pbxproj; OUT="$PWD/.release/ipa"
VERSION=$(sed -n 's/.*MARKETING_VERSION = \(.*\);/\1/p' $PBX | head -1); BUILD=$(sed -n 's/.*CURRENT_PROJECT_VERSION = \(.*\);/\1/p' $PBX | head -1)
die() { echo "FAIL build: $1"; exit 1; }
[ -z "$(git status --porcelain)" ] || die "uncommitted changes: commit first"
[ "${1:-}" != --upload ] || node -e "const r=JSON.parse(require('fs').readFileSync('.release/smoke.json'));const bad=r.checks.filter(c=>c.state==='FAIL'&&!c.name.startsWith('website is this version'));if(r.commit!=='$(git rev-parse HEAD)'||r.dirty||!r.complete||bad.length)process.exit(1)" 2>/dev/null || die "no passed smoke test of this commit: npm run smoke"

USED=$(node -e "import('./scripts/release/lib.mjs').then(async l=>console.log(Math.max(0,...(await l.asc('/v1/builds?filter[app]='+l.APP_ID+'&sort=-uploadedDate&limit=200&fields[builds]=version')).data.map(b=>+b.attributes.version))))")
[ "$BUILD" -gt "$USED" ] || die "build number $BUILD is not above $USED, the highest at Apple"
echo "NomSpin $VERSION ($BUILD)"

npm run build > .release/build.log 2>&1 && npx cap sync ios >> .release/build.log 2>&1 || die "web build: see .release/build.log"
AR="$HOME/Library/Developer/Xcode/Archives/NomSpin/NomSpin-$VERSION-$BUILD.xcarchive"
xcodebuild -project ios/App/App.xcodeproj -scheme App -configuration Release -destination 'generic/platform=iOS' -archivePath "$AR" archive \
  DEVELOPMENT_TEAM=$TEAM CODE_SIGNING_ALLOWED=NO COMPILER_INDEX_STORE_ENABLE=NO >> .release/build.log 2>&1 || die "archive: see .release/build.log"

# The archive is unsigned: give the app its entitlements, then the export signs it with the distribution certificate.
rm -rf "$OUT"; mkdir -p "$OUT/x"
plutil -create xml1 "$OUT/ent.plist"
/usr/libexec/PlistBuddy -c "Add :application-identifier string $TEAM.$BUNDLE" -c "Add :com.apple.developer.team-identifier string $TEAM" "$OUT/ent.plist"
codesign -f -s - --entitlements "$OUT/ent.plist" --generate-entitlement-der "$AR/Products/Applications/App.app" 2>> .release/build.log
E="$OUT/export.plist"; plutil -create xml1 "$E"
/usr/libexec/PlistBuddy -c "Add :method string app-store-connect" -c "Add :destination string export" -c "Add :teamID string $TEAM" -c "Add :signingStyle string manual" \
  -c "Add :signingCertificate string Apple Distribution" -c "Add :manageAppVersionAndBuildNumber bool false" -c "Add :provisioningProfiles dict" -c "Add :provisioningProfiles:$BUNDLE string $PROFILE" "$E"
xcodebuild -exportArchive -archivePath "$AR" -exportOptionsPlist "$E" -exportPath "$OUT" >> .release/build.log 2>&1 || die "signing: $(grep '^error' .release/build.log | tail -1)"

# Look inside the finished app: things that went missing before stay checked here.
unzip -qo "$OUT/App.ipa" -d "$OUT/x"; P="$OUT/x/Payload/App.app"; I="$P/Info.plist"
codesign --verify --strict --deep "$P" || die "signature"
[ "$(plutil -extract CFBundleShortVersionString raw "$I") $(plutil -extract CFBundleVersion raw "$I")" = "$VERSION $BUILD" ] || die "version in the app"
codesign -d --entitlements - --xml "$P" 2>/dev/null | grep -q "$TEAM.$BUNDLE" || die "app ID in the signature"
KEY=$(sed -n 's/^VITE_GOOGLE_MAPS_API_KEY=//p' .env.local | tr -d '"')
[ -n "$KEY" ] && grep -rqs -- "$KEY" "$P/public/assets" || die "the Google map key is not in the app (.env.local)"
for K in NSLocationWhenInUseUsageDescription NSLocationAlwaysAndWhenInUseUsageDescription NSPhotoLibraryAddUsageDescription; do [ -n "$(plutil -extract $K raw "$I" 2>/dev/null)" ] || die "$K is missing"; done
[ "$(plutil -extract CFBundleURLTypes.0.CFBundleURLSchemes.0 raw "$I")" = nomspin ] || die "links to shared lists (nomspin://)"
[ -f "$P/PrivacyInfo.xcprivacy" ] || die "privacy manifest"
cmp -s dist/index.html "$P/public/index.html" || die "the app does not contain this web build"
echo "PASS build: signed, version, map key, permission texts, privacy manifest, this web build"

[ "${1:-}" = --upload ] || { echo "Not uploaded: $OUT/App.ipa"; exit 0; }
xcrun altool --upload-app -f "$OUT/App.ipa" -t ios --apiKey "$ASC_KEY_ID" --apiIssuer "$ASC_ISSUER_ID" > .release/upload.log 2>&1 || true
grep -q "UPLOAD SUCCEEDED" .release/upload.log || die "upload: see .release/upload.log"
echo "Uploaded. Waiting for Apple…"
for _ in $(seq 1 40); do
  S=$(node -e "import('./scripts/release/lib.mjs').then(async l=>console.log((await l.asc('/v1/builds?filter[app]='+l.APP_ID+'&filter[version]=$BUILD')).data[0]?.attributes.processingState??''))")
  case "$S" in VALID) echo "PASS build: $BUILD is in TestFlight"; exit 0 ;; INVALID | FAILED) die "Apple rejected the build: $S" ;; esac
  sleep 20
done
die "still processing after 13 minutes: check App Store Connect"
