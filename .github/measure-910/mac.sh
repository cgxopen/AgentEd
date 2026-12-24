#!/usr/bin/env bash
# Throwaway for #910. usage: mac.sh <binary> <docs>
set -u
BIN="$1"; DOCS="$2"; OUT="$PWD/measure-910"; mkdir -p "$OUT"
swiftc -O .github/measure-910/mouse.swift -o "$RUNNER_TEMP/mouse"; swiftc -O .github/measure-910/pb.swift -o "$RUNNER_TEMP/pb"
M="$RUNNER_TEMP/mouse"; PB="$RUNNER_TEMP/pb"; sw_vers
key() { osascript -e "tell application \"System Events\" to tell process \"agented\" to $1" 2>&1; sleep 1; }
centre() { osascript <<EOF2 2>&1
tell application "System Events" to tell process "agented"
  set els to entire contents of window 1
  repeat with e in els
    try
      set r to role of e
      if r is "AXButton" or r is "AXStaticText" then
        set n to ""
        set d to ""
        set v to ""
        try
          set n to (title of e) as text
        end try
        try
          set d to (description of e) as text
        end try
        try
          set v to (value of e) as text
        end try
        if n is "$1" or d is "$1" or v is "$1" then
          set {px, py} to position of e
          set {sx, sy} to size of e
          if sx > 0 then return (((px + sx / 2) as integer) as text) & " " & (((py + sy / 2) as integer) as text)
        end if
      end if
    end try
  end repeat
  return "none"
end tell
EOF2
}
press() { read -r x y <<< "$(centre "$1")"; if [ "$x" = none ]; then echo "  no $1"; else "$M" click "$x" "$y" > /dev/null; fi; sleep 1; }
menu() { press Menu; press Edit; press "$1"; }
clip() { echo "$1"; "$PB"; }
reset() { "$PB" set; }
start() { [ -n "${P:-}" ] && kill "$P"; sleep 1; "$BIN" "$DOCS/$1" > /dev/null 2>&1 & P=$!; sleep "$2"; key 'set frontmost to true' > /dev/null; key 'set position of window 1 to {0, 31}' > /dev/null; key 'set size of window 1 to {1024, 677}' > /dev/null; centre Menu > /dev/null; }
start a.md 8; echo "menu at $(centre Menu)"
"$M" click 500 600 > /dev/null; key 'keystroke "a" using command down' > /dev/null
reset; key 'keystroke "c" using command down' > /dev/null; clip 'select all, Cmd+C'
reset; menu Copy; clip 'select all, menu Copy'; screencapture -x "$OUT/copy.png"
reset; menu 'Copy as Markdown'; clip 'select all, menu Copy as Markdown'
reset; key 'keystroke "c" using {command down, shift down}' > /dev/null; clip 'select all, chord'
"$M" click 500 600 > /dev/null; sleep 1; reset; key 'keystroke "c" using {command down, shift down}' > /dev/null; clip 'nothing selected, chord'
reset; key 'keystroke "c" using {command down, shift down, option down}' > /dev/null; clip 'nothing selected, chord with Option'
reset; key 'keystroke "c" using {control down, shift down}' > /dev/null; clip 'nothing selected, Ctrl+Shift+C'
screencapture -x "$OUT/end.png"
start crlf.md 8; "$M" click 500 600 > /dev/null; reset; key 'keystroke "c" using {command down, shift down}' > /dev/null; clip 'a CRLF file with a mark'
start big.md 45; "$M" click 500 400 > /dev/null; reset; t=$(date +%s); osascript -e 'tell application "System Events" to keystroke "c" using {command down, shift down}'
for i in $(seq 1 60); do sleep 1; [ "$(pbpaste | head -c 8)" != SENTINEL ] && break; done; echo "big: about $(( $(date +%s) - t )) s"; clip 'big, chord'; screencapture -x "$OUT/big.png"; kill "$P"
