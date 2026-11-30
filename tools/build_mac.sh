#!/bin/bash
# Builds Terjiman.app and the .dmg on a Mac, with Python 3.11 from python.org (it runs on macOS 10.9+).
#   bash tools/build_mac.sh arm64    -> dist-arm64/Terjiman-mac-AppleSilicon.dmg   (macOS 11 and newer)
#   bash tools/build_mac.sh x86_64   -> dist-x86_64/Terjiman-mac-Intel.dmg         (macOS 10.15 and newer)
# On an Apple Silicon Mac the Intel build runs under Rosetta. GitHub runs this for every release.
set -euo pipefail
cd "$(dirname "$0")/.."
ARCH="${1:-$(uname -m)}"
PYTHON="${PYTHON:-/Library/Frameworks/Python.framework/Versions/3.11/bin/python3.11}"
case "$ARCH" in
  arm64)  NAME=AppleSilicon; MINOS=11.0 ;;
  x86_64) NAME=Intel;        MINOS=10.15 ;;
  *) echo "Give arm64 or x86_64"; exit 1 ;;
esac
run() { arch -"$ARCH" "$@"; }

VENV="venv-$ARCH"
rm -rf "$VENV" "build-$ARCH" "dist-$ARCH"
run "$PYTHON" -m venv "$VENV"
run "$VENV/bin/python" -m pip install --quiet --upgrade pip
run "$VENV/bin/python" -m pip install --quiet -r requirements-mac.txt

echo "== checks"
run "$VENV/bin/python" tools/check_engine.py --offline
run "$VENV/bin/python" tools/check_mac.py

echo "== build"
export MACOSX_DEPLOYMENT_TARGET="$MINOS"
run "$VENV/bin/python" -m PyInstaller terjiman.spec --noconfirm --distpath "dist-$ARCH" --workpath "build-$ARCH"
codesign --force --deep --sign - "dist-$ARCH/Terjiman.app"      # ad-hoc: Apple Silicon only runs signed code
run "$VENV/bin/python" tools/mac_min_version.py "dist-$ARCH/Terjiman.app" "$ARCH" "$MINOS"

echo "== the built app draws its windows (demo answers, no network)"
# Each try ends after 3 minutes at the latest. On GitHub's Intel Mac (macos-26-intel) the app started from this script
# hung while drawing on the screen (Apple Silicon: seconds). Then 'sample' shows where the app's main thread waits,
# a start through LaunchServices (like a double-click in Finder) is tried, and last Qt's offscreen mode, which needs
# no window server and still renders every window with the app's own Qt, fonts and texts.
APP="dist-$ARCH/Terjiman.app"
SHOTS="$PWD/dist-$ARCH/screenshots"
OWN_HOME="$PWD/build-$ARCH/home"
FINDER_HOME="$HOME/Library/Application Support/Terjiman"     # a built app started by LaunchServices keeps its log here

wait_app() {   # wait_app LABEL PID: waits up to 3 minutes for PID to end; on a hang shows where the app waits
  local label="$1" pid="$2" waited=0 target
  while kill -0 "$pid" 2>/dev/null; do
    if [ "$waited" -ge 180 ]; then
      target=$(pgrep -n -f "$APP/Contents/MacOS/Terjiman" || echo "$pid")
      echo "Still running after 3 minutes ($label). Where its main thread waits (macOS 'sample'):"
      sudo sample "$target" 3 -file "build-$ARCH/hang-$label.txt" >/dev/null 2>&1 || echo "(sample failed)"
      awk '/^Call graph:/ {on=1; next} on && /^ +[0-9]+ Thread_/ {n++; if (n == 2) exit} on {print}' \
        "build-$ARCH/hang-$label.txt" 2>/dev/null | cut -c1-260 | head -220 || true
      kill -9 "$target" "$pid" 2>/dev/null || true
      wait "$pid" 2>/dev/null || true
      return 1
    fi
    sleep 2
    waited=$((waited + 2))
  done
  wait "$pid"
}

PICTURES=$(( $(ls locales/*.json | wc -l) * 5 ))     # per language: 4 pictures of the box and 1 of Settings
try_shots() {   # try_shots LABEL COMMAND...: true when the app made every picture and quit within 3 minutes
  local label="$1"; shift
  rm -rf "$SHOTS"
  "$@" &
  wait_app "$label" $! && [ "$(ls "$SHOTS" 2>/dev/null | grep -c '\.png$')" -eq "$PICTURES" ]
}

if try_shots direct env TERJIMAN_HOME="$OWN_HOME" arch -"$ARCH" "$APP/Contents/MacOS/Terjiman" --screenshot "$SHOTS"; then
  echo "(pictures drawn on the screen)"
else
  echo "The log so far:"; cat "$OWN_HOME/terjiman.log" || true
  echo "Starting it like a double-click in Finder (LaunchServices):"
  if try_shots finder open -W -n "$PWD/$APP" --args --screenshot "$SHOTS"; then
    echo "(pictures drawn on the screen, started through LaunchServices)"
  else
    echo "Its log:"; cat "$FINDER_HOME/terjiman.log" || true
    if ! try_shots offscreen env TERJIMAN_HOME="$OWN_HOME" QT_QPA_PLATFORM=offscreen \
        arch -"$ARCH" "$APP/Contents/MacOS/Terjiman" --screenshot "$SHOTS"; then
      echo "SCREENSHOTS FAILED"; cat "$OWN_HOME/terjiman.log" || true; exit 1
    fi
    echo "(the pictures were made with Qt's offscreen mode)"
  fi
fi
ls "$SHOTS"

echo "== the .dmg: the app and a link to Applications, to drag it there"
STAGE="build-$ARCH/dmg"
rm -rf "$STAGE" && mkdir -p "$STAGE"
cp -R "dist-$ARCH/Terjiman.app" "$STAGE/"
ln -s /Applications "$STAGE/Applications"
for attempt in 1 2 3; do       # hdiutil sometimes reports "Resource busy" on build machines
  if hdiutil create -volname "Terjiman" -srcfolder "$STAGE" -ov -format UDZO "dist-$ARCH/Terjiman-mac-$NAME.dmg"; then
    break
  fi
  [ "$attempt" = 3 ] && exit 1
  sleep 10
done
echo "Built dist-$ARCH/Terjiman-mac-$NAME.dmg"
