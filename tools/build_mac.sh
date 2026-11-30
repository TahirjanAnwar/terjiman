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
# When a window first becomes active, Qt asks macOS's icon service for an icon ([NSWorkspace iconForFileType:]).
# On GitHub's Intel Mac (macos-26-intel) that service never answers, so any Qt app waits there forever ('sample'
# showed it on 2026-11-30; GitHub's Apple Silicon Mac answers at once, like every real Mac, where Finder and the Dock
# use the service all the time). So first a 30-second check that the service answers: then the app must make all its
# pictures on the screen within 3 minutes, or the build fails. Without the service the pictures are made with Qt's
# offscreen mode, which needs no window server and still renders every window with the app's own Qt, fonts and texts.
APP="dist-$ARCH/Terjiman.app"
SHOTS="$PWD/dist-$ARCH/screenshots"
export TERJIMAN_HOME="$PWD/build-$ARCH/home"
PICTURES=$(( $(ls locales/*.json | wc -l) * 5 ))     # per language: 4 pictures of the box and 1 of Settings

finished() {   # finished SECONDS PID [quiet]: the exit code of PID, or 124 if it still ran after SECONDS (then ended)
  local limit="$1" pid="$2" waited=0
  while kill -0 "$pid" 2>/dev/null; do
    if [ "$waited" -ge "$limit" ]; then
      if [ "${3:-}" != quiet ]; then
        echo "Still running after $limit seconds. Where its main thread waits (macOS 'sample'):"
        sample "$pid" 3 -file "build-$ARCH/hang.txt" >/dev/null 2>&1 ||
          sudo -n sample "$pid" 3 -file "build-$ARCH/hang.txt" >/dev/null 2>&1 || echo "(sample failed)"
        awk '/^Call graph:/ {on=1; next} on && /^ +[0-9]+ Thread_/ {n++; if (n == 2) exit} on {print}' \
          "build-$ARCH/hang.txt" 2>/dev/null | cut -c1-260 | head -220 || true
      fi
      kill -9 "$pid" 2>/dev/null || true
      wait "$pid" 2>/dev/null || true
      return 124
    fi
    sleep 1
    waited=$((waited + 1))
  done
  wait "$pid"
}

shots() {   # shots PLATFORM: true when the app made every picture and quit within 3 minutes
  rm -rf "$SHOTS"
  QT_QPA_PLATFORM="$1" arch -"$ARCH" "$APP/Contents/MacOS/Terjiman" --screenshot "$SHOTS" &
  finished 180 $! && [ "$(ls "$SHOTS" 2>/dev/null | grep -c '\.png$')" -eq "$PICTURES" ]
}

ICONS=0
arch -"$ARCH" "$VENV/bin/python" -c 'import AppKit; AppKit.NSWorkspace.sharedWorkspace().iconForFileType_("txt")' &
finished 30 $! quiet || ICONS=$?
case "$ICONS" in
  0)   PLATFORM=cocoa ;;
  124) echo "macOS's icon service doesn't answer on this Mac, so the pictures are made with Qt's offscreen mode."
       PLATFORM=offscreen ;;
  *)   echo "ICON SERVICE CHECK FAILED (exit code $ICONS)"; exit 1 ;;
esac
if ! shots "$PLATFORM"; then
  echo "SCREENSHOTS FAILED ($PLATFORM)"; cat "$TERJIMAN_HOME/terjiman.log" || true; exit 1
fi
echo "All $PICTURES pictures made ($PLATFORM):"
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
