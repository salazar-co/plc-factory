#!/usr/bin/env bash
# Saves the current game to GitHub: copies plc-factory, plc-factory-android and plc-factory-tests from the
# project folder into the git clone, then commits and pushes. The keystore and signing.properties stay out
# (see .gitignore in the clone).
#   backup.sh "what changed"
# SRC (default /mnt/project-files) and CLONE (default /home/user/plc-factory, else ~/plc-factory) can be overridden. NOPUSH=1 commits without pushing.
set -euo pipefail
SRC=${SRC:-/mnt/project-files}
CLONE=${CLONE:-}
if [ -z "$CLONE" ]; then for c in /home/user/plc-factory "$HOME/plc-factory"; do if [ -d "$c/.git" ]; then CLONE=$c; break; fi; done; fi
CLONE=${CLONE:-/home/user/plc-factory}
MSG=${1:?usage: backup.sh "what changed"}
if [ ! -d "$CLONE/.git" ]; then echo "No git clone at $CLONE. Clone the plc-factory repository there first."; exit 1; fi
cd "$CLONE"
for d in plc-factory plc-factory-android plc-factory-tests; do rm -rf "$d"; cp -r "$SRC/$d" "$d"; done
git add -A
# never let the signing key or its passwords into a commit
if git ls-files | grep -Eiq '(\.keystore|\.jks|signing\.properties)$'; then git rm -r -q --cached . || true; echo "STOP: a signing file would be committed. Fix .gitignore first."; exit 1; fi
if git diff --cached --quiet; then echo "Nothing changed since the last backup."; exit 0; fi
git commit -q -m "$MSG"
if [ -n "${NOPUSH:-}" ]; then echo "Committed, not pushed (NOPUSH)."; else git push -q origin HEAD; fi
git log --oneline -1
