#!/bin/bash
# Release check for the Apple-signed macOS build: every app must be Developer ID signed, notarized and
# accepted by Gatekeeper, and every disk image is notarized and stapled. Any failure stops the release.
# Needs APPLE_ID, APPLE_APP_SPECIFIC_PASSWORD and APPLE_TEAM_ID. Run from the repository root.
set -euo pipefail
shopt -s nullglob

fail() { echo "::error::$1"; exit 1; }

apps=(release/mac*/Nimbus.app)
dmgs=(release/*.dmg)
[ "${#apps[@]}" -eq 2 ] || fail "Expected an Apple Silicon and an Intel app, found ${#apps[@]}."
[ "${#dmgs[@]}" -eq 2 ] || fail "Expected two disk images, found ${#dmgs[@]}."

for app in "${apps[@]}"; do
  echo "Checking $app"
  codesign --verify --deep --strict "$app"
  info="$(codesign -dvv "$app" 2>&1)"
  grep -q '^Authority=Developer ID Application:' <<<"$info" || fail "$app is not signed with a Developer ID Application certificate."
  grep -qx "TeamIdentifier=$APPLE_TEAM_ID" <<<"$info" || fail "$app was not signed by the team in APPLE_TEAM_ID."
  grep -q 'flags=.*runtime' <<<"$info" || fail "$app does not use the hardened runtime."
  rights="$(codesign -d --entitlements - --xml "$app" 2>/dev/null)"
  for right in automation.apple-events device.audio-input cs.allow-jit; do
    grep -q "com.apple.security.$right" <<<"$rights" || fail "$app is missing the $right entitlement."
  done
  xcrun stapler validate "$app"
  spctl --assess --type execute --verbose "$app"
done

for dmg in "${dmgs[@]}"; do
  echo "Notarizing $dmg"
  xcrun notarytool submit "$dmg" --wait --timeout 20m \
    --apple-id "$APPLE_ID" --password "$APPLE_APP_SPECIFIC_PASSWORD" --team-id "$APPLE_TEAM_ID"
  # Fails when Apple refused the image: it has no ticket to staple
  xcrun stapler staple "$dmg"
  spctl --assess --type open --context context:primary-signature --verbose "$dmg"
done
echo "PASS: Apple-signed and notarized"
