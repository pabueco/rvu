#!/bin/sh
# Drives a debug build for testing. Build it under its own identifier, so its webview
# storage (pane sizes, collapsed groups) and data folder are separate from the real app's:
#   pnpm tauri build --debug --config '{"identifier":"dev.pabueco.codecomms.drive"}'
#   scripts/drive.sh start            launch it with the driver on
#   scripts/drive.sh eval '<js>'      run JS in the page and print the result
#   scripts/drive.sh panel '<js>'     the same, in the menu bar's panel
#   scripts/drive.sh shot <file.png>  capture the window
#   scripts/drive.sh stop
# Set CODECOMMS_DATA_DIR to run on a copy of the data instead of the real one.
DIR="${CODECOMMS_DRIVE_DIR:-${TMPDIR:-/tmp}/codecomms-drive}"
APP="$(cd "$(dirname "$0")/.." && pwd)/src-tauri/target/debug/bundle/macos/CodeComms.app/Contents/MacOS/codecomms"

case "$1" in
  start)
    mkdir -p "$DIR"; rm -f "$DIR/in.js" "$DIR/out.json"
    CODECOMMS_DRIVE_DIR="$DIR" "$APP" >"$DIR/app.log" 2>&1 &
    echo $! >"$DIR/app.pid"
    ;;
  eval|panel)
    [ "$1" = panel ] && IN=in.panel.js || IN=in.js
    rm -f "$DIR/out.json"
    printf '%s' "$2" >"$DIR/$IN.tmp" && mv "$DIR/$IN.tmp" "$DIR/$IN"
    i=0
    while [ ! -f "$DIR/out.json" ]; do
      i=$((i + 1))
      [ "$i" -gt 300 ] && { echo '{"ok":false,"error":"timed out"}'; exit 1; }
      perl -e 'select(undef,undef,undef,0.1)'
    done
    cat "$DIR/out.json"; echo
    ;;
  shot)
    screencapture -x -o -l "$("$(dirname "$0")/window-id.swift" codecomms)" "$2"
    ;;
  stop)
    # Only the instance this script started, not every debug build that's running.
    kill "$(cat "$DIR/app.pid")" && rm "$DIR/app.pid" ;;
esac
