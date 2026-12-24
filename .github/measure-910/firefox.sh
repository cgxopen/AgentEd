#!/usr/bin/env bash
# Throwaway for #910: a browser tab with its developer tools, real keys.
set -u; export DISPLAY=:9; OUT="$PWD/measure-910"; mkdir -p "$OUT"
Xvfb :9 -screen 0 1280x900x24 > /dev/null 2>&1 & sleep 1; openbox > /dev/null 2>&1 & 
npx vite preview --port 4911 > /dev/null 2>&1 & sleep 3
mkdir -p "$HOME/ff"; firefox --version; firefox --profile "$HOME/ff" --no-remote http://localhost:4911/ > /dev/null 2>&1 & sleep 15
xdotool mousemove 640 450 click 1; sleep 1; xdotool type 'hello words'; sleep 1
printf SENTINEL | timeout 1 xclip -selection clipboard -i > /dev/null 2>&1; xdotool key ctrl+shift+c; sleep 4
echo "types: $(timeout 3 xclip -selection clipboard -o -t TARGETS | tr '\n' ' ')"; echo "text: $(timeout 3 xclip -selection clipboard -o -t UTF8_STRING)"
import -window root "$OUT/firefox.png"
