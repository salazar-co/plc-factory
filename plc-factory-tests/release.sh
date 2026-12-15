#!/usr/bin/env bash
# Puts the Android app on GitHub as a release: tag vN (N = versionCode in plc-factory-android/app/build.gradle)
# on the commit the clone is at, with plc-factory-android/dist/PLC-Factory.apk attached. Run it after backup.sh
# has pushed that version. The start page of the GitHub Pages site links to the latest release's APK.
#   release.sh "what is new in this version"
# SRC and CLONE work as in backup.sh. Running it again for the same version only adds a missing APK.
set -euo pipefail
SRC=${SRC:-/mnt/project-files}
CLONE=${CLONE:-}
if [ -z "$CLONE" ]; then for c in /home/user/plc-factory "$HOME/plc-factory"; do if [ -d "$c/.git" ]; then CLONE=$c; break; fi; done; fi
CLONE=${CLONE:-/home/user/plc-factory}
NEW=${1:?usage: release.sh "what is new in this version"}
APK="$SRC/plc-factory-android/dist/PLC-Factory.apk"
V=$(grep -o 'versionCode [0-9]*' "$SRC/plc-factory-android/app/build.gradle" | grep -o '[0-9]*$')
[ -f "$APK" ] || { echo "No APK at $APK. Build it first."; exit 1; }
AAPT=$(ls -d /opt/android/build-tools/*/aapt 2>/dev/null | tail -1 || true)
if [ -n "$AAPT" ]; then
  AV=$("$AAPT" dump badging "$APK" | grep -o "versionCode='[0-9]*'" | grep -o '[0-9]*')
  [ "$AV" = "$V" ] || { echo "The APK is version $AV but build.gradle says $V. Build the APK again."; exit 1; }
fi
cd "$CLONE"
REPO=$(git remote get-url origin | sed -E 's#^.*github\.com[/:]##; s#\.git$##')
SHA=$(git rev-parse HEAD)
[ "$(git ls-remote origin HEAD | cut -f1)" = "$SHA" ] || { echo "The clone's HEAD is not what GitHub has. Run backup.sh (and push) first."; exit 1; }

if ID=$(gh api "repos/$REPO/releases/tags/v$V" --jq .id 2>/dev/null); then
  if [ "$(gh api "repos/$REPO/releases/$ID/assets" --jq '[.[] | select(.name == "PLC-Factory.apk")] | length')" != 0 ]; then
    echo "Release v$V already has its APK."; exit 0
  fi
  echo "Release v$V is there without its APK; adding it."
else
  BODY="$NEW

**Install on Android:** download PLC-Factory.apk below on your phone and open it. If Android asks, allow installing apps from your browser. It installs over the old app and keeps your saves.

**Play in a browser:** open the website link on the repository's main page."
  ID=$(gh api -X POST "repos/$REPO/releases" -f tag_name="v$V" -f target_commitish="$SHA" -f name="PLC Factory v$V" -f body="$BODY" --jq .id)
fi
SIZE=$(gh api -X POST "https://uploads.github.com/repos/$REPO/releases/$ID/assets?name=PLC-Factory.apk" \
  -H 'Content-Type: application/vnd.android.package-archive' --input "$APK" --jq .size)
[ "$SIZE" = "$(stat -c %s "$APK")" ] || { echo "Uploaded $SIZE bytes but the APK has $(stat -c %s "$APK")."; exit 1; }
echo "Release v$V is on GitHub with PLC-Factory.apk ($SIZE bytes)."
