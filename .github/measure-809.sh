#!/usr/bin/env bash
# Throwaway for #809. Never merged.
# Opens AgentEd on an empty document, types a line and makes an empty one,
# then: Cmd+Shift+F at the empty caret; Escape; Cmd+F, a word typed in the
# search field, Cmd+Shift+F there; and the Edit section of the menu. After
# each, a screenshot and the accessibility tree of the window, with a count of
# the toolbar controls in it (the bar hidden is display none, and is absent).
set -u
APP="$1"
OUT="$PWD/measure-809"; mkdir -p "$OUT"
S="$OUT/summary.txt"
{ sw_vers; uname -m; } > "$S"

shot() { screencapture -x "$OUT/$1.png"; echo "   capture $1.png exit $?" >> "$S"; }
wake() { osascript -e 'tell application "System Events" to tell process "agented" to get entire contents of window 1' > /dev/null 2>&1; sleep 3; }
roles() {
  osascript > "$OUT/$1-roles.txt" 2>&1 <<'EOF2'
tell application "System Events" to tell process "agented"
  set frontmost to true
  set els to entire contents of window 1
  set out to ""
  repeat with i from 1 to count of els
    set e to item i of els
    set r to "?"
    set d to ""
    set v to ""
    set h to ""
    try
      set r to role of e
    end try
    try
      set d to description of e
    end try
    try
      set v to (value of e) as text
    end try
    try
      set h to help of e
    end try
    set out to out & r & " | " & d & " | " & v & " | " & h & linefeed
  end repeat
  return out
end tell
EOF2
  local bar
  bar=$(grep -c -E "Bold \(|Italic \(|Heading level|Bullet list" "$OUT/$1-roles.txt")
  echo "   $1: toolbar controls in the tree: $bar; lines $(wc -l < "$OUT/$1-roles.txt")" >> "$S"
}
key() { osascript -e "tell application \"System Events\" to tell process \"agented\" to $1" > /dev/null 2>&1; sleep 1; }

osascript -e 'quit app "AgentEd"' > /dev/null 2>&1
open -a "$APP"; echo "open exit $?" >> "$S"
sleep 12
wake
# Click into the document, below the header, at the middle of the window.
osascript > "$OUT/click.txt" 2>&1 <<'EOF2'
tell application "System Events" to tell process "agented"
  set frontmost to true
  set {px, py} to position of window 1
  set {sx, sy} to size of window 1
  click at {px + sx div 2, py + 160}
  return "clicked at " & (px + sx div 2) & "," & (py + 160)
end tell
EOF2
echo "click: $(cat "$OUT/click.txt")" >> "$S"
sleep 1
key 'keystroke "alpha"'
key 'key code 36'
echo "== A: an empty line, nothing pressed" >> "$S"; shot A-bare; roles A-bare
echo "== B: Cmd+Shift+F at the empty caret" >> "$S"
key 'keystroke "f" using {command down, shift down}'
shot B-chord; roles B-chord
echo "== C: Escape" >> "$S"
key 'key code 53'
shot C-escape; roles C-escape
echo "== D: Cmd+F, al typed in the search field, Cmd+Shift+F there" >> "$S"
key 'keystroke "f" using {command down}'
key 'keystroke "al"'
key 'keystroke "f" using {command down, shift down}'
shot D-search-chord; roles D-search-chord
echo "== E: Ctrl+Shift+F at an empty caret, left to macOS (#627)" >> "$S"
key 'key code 53'
osascript -e 'tell application "System Events" to tell process "agented" to click at {0, 0}' > /dev/null 2>&1
osascript > /dev/null 2>&1 <<'EOF2'
tell application "System Events" to tell process "agented"
  set {px, py} to position of window 1
  set {sx, sy} to size of window 1
  click at {px + sx div 2, py + 160}
end tell
EOF2
sleep 1
key 'key code 124 using {command down}'
key 'key code 36'
key 'keystroke "f" using {control down, shift down}'
shot E-ctrl-chord; roles E-ctrl-chord
echo "== F: the menu, Edit open" >> "$S"
key 'key code 53'
osascript > "$OUT/F-menu.txt" 2>&1 <<'EOF2'
tell application "System Events" to tell process "agented"
  set frontmost to true
  set els to entire contents of window 1
  repeat with i from 1 to count of els
    set e to item i of els
    try
      if role of e is "AXButton" and description of e is "Menu" then
        click e
        exit repeat
      end if
    end try
  end repeat
  delay 1
  set els to entire contents of window 1
  repeat with i from 1 to count of els
    set e to item i of els
    try
      if role of e is "AXButton" then
        set words_in to ""
        repeat with k in (entire contents of e)
          try
            set words_in to words_in & ((value of k) as text)
          end try
        end repeat
        if words_in is "Edit" then
          set {px, py} to position of e
          set {sx, sy} to size of e
          click at {px + sx div 2, py + sy div 2}
          return "clicked Edit"
        end if
      end if
    end try
  end repeat
  return "no Edit"
end tell
EOF2
echo "menu: $(cat "$OUT/F-menu.txt")" >> "$S"
sleep 1; shot F-menu-edit; roles F-menu-edit
grep -n "Formatting toolbar\|Cmd+Shift+F\|Meta+Shift" "$OUT/F-menu-edit-roles.txt" >> "$S" 2>&1
osascript -e 'quit app "AgentEd"' > /dev/null 2>&1
cat "$S"
