# Throwaway for #910. usage: powershell -STA win.ps1 <agented.exe> <docs>
param($Exe, $Docs)
Add-Type -AssemblyName System.Windows.Forms, System.Drawing, UIAutomationClient, UIAutomationTypes
Add-Type @'
using System; using System.Runtime.InteropServices;
public class U {
 [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
 [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
 [DllImport("user32.dll")] public static extern void mouse_event(uint f, uint x, uint y, uint d, IntPtr e);
 [DllImport("user32.dll")] public static extern void keybd_event(byte k, byte s, uint f, IntPtr e);
 [DllImport("user32.dll")] public static extern uint MapVirtualKey(uint c, uint t);
 [DllImport("user32.dll")] public static extern IntPtr LoadKeyboardLayout(string id, uint f);
 [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
 [DllImport("user32.dll")] public static extern bool MoveWindow(IntPtr h, int x, int y, int w, int t, bool r);
 [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
}
'@
[U]::SetProcessDPIAware() | Out-Null
$out = "$PWD/measure-910"; New-Item -Force -ItemType Directory $out | Out-Null
function Key($vk, $up) { $f = 0; if ($up) { $f = 2 }; if ($vk -eq 0xA5) { $f = $f -bor 1 }; [U]::keybd_event($vk, [byte][U]::MapVirtualKey($vk, 0), $f, [IntPtr]::Zero); Start-Sleep -m 40 }
function Chord([int[]]$k) { foreach ($x in $k) { Key $x $false }; [array]::Reverse($k); foreach ($x in $k) { Key $x $true }; Start-Sleep -m 900 }
function Click($x, $y) { [U]::SetCursorPos($x, $y) | Out-Null; Start-Sleep -m 120; [U]::mouse_event(2,0,0,0,[IntPtr]::Zero); Start-Sleep -m 50; [U]::mouse_event(4,0,0,0,[IntPtr]::Zero); Start-Sleep -m 600 }
function Shot($n) { $b = New-Object Drawing.Bitmap 1024, 768; $g = [Drawing.Graphics]::FromImage($b); $g.CopyFromScreen(0,0,0,0,$b.Size); $b.Save("$out/$n.png") }
function Find($name) {
  $c = New-Object Windows.Automation.PropertyCondition([Windows.Automation.AutomationElement]::NameProperty, $name)
  $root = [Windows.Automation.AutomationElement]::FromHandle($script:h)
  foreach ($i in 1..10) { foreach ($e in $root.FindAll('Descendants', $c)) { if ($e.Current.ControlType.ProgrammaticName -eq 'ControlType.Button' -and $e.Current.BoundingRectangle.Width -gt 0) { return $e } }; Start-Sleep -m 300 }
  return $null
}
function Press($name) { $e = Find $name; if (!$e) { "  no button $name"; return }; $r = $e.Current.BoundingRectangle; if (!$e.Current.IsEnabled) { "  $name is greyed" }; Click ([int]($r.X + 40)) ([int]($r.Y + $r.Height / 2)) }
function Menu($name) { $m = Find 'Menu'; $r = $m.Current.BoundingRectangle; Click ([int]($r.X + $r.Width/2)) ([int]($r.Y + $r.Height/2)); Press 'Edit'; Press $name }
function Reset { foreach ($i in 1..5) { try { [Windows.Forms.Clipboard]::SetText('SENTINEL'); break } catch { Start-Sleep -m 200 } } }
function Clip($label) {
  $o = [Windows.Forms.Clipboard]::GetDataObject(); $t = [Windows.Forms.Clipboard]::GetText('UnicodeText'); $h = [Windows.Forms.Clipboard]::GetText('Html')
  $crlf = ([regex]::Matches($t, "`r`n")).Count; $lf = ([regex]::Matches($t, "`n")).Count
  "$label`n  formats: $($o.GetFormats($false) -join ', ')`n  text: $($t.Substring(0, [Math]::Min(150, $t.Length)).Replace("`r",'\r').Replace("`n",'\n'))`n  length $($t.Length), line endings $lf, of them CRLF $crlf; html $($h.Length), token $($h.Contains('data-agented-copy')); first char $([int]$t[0])"
}
function Start-App($doc, $wait) {
  if ($script:p) { Stop-Process -Id $script:p.Id -Force; Start-Sleep 2 }
  $script:p = Start-Process $Exe -ArgumentList "`"$doc`"" -PassThru; Start-Sleep $wait; $script:p.Refresh(); $script:h = $script:p.MainWindowHandle
  [U]::MoveWindow($script:h, 0, 0, 1024, 720, $true) | Out-Null; [U]::SetForegroundWindow($script:h) | Out-Null; Start-Sleep 1; Find 'Menu' | Out-Null
}
$CTRL = 0x11; $SHIFT = 0x10; $ALT = 0x12; $RALT = 0xA5; $C = 0x43; $A = 0x41
Start-App "$Docs/a.md" 8; "window $($script:p.MainWindowTitle) $h"
Click 500 300; Chord $CTRL,$A; Reset; Chord $CTRL,$C; Clip 'select all, Ctrl+C'
Reset; Menu 'Copy'; Clip 'select all, menu Copy'; Shot 'copy'
Reset; Menu 'Copy as Markdown'; Clip 'select all, menu Copy as Markdown'
Reset; Chord $CTRL,$SHIFT,$C; Clip 'select all, chord'; Shot 'chord'
Click 500 650; Reset; Chord $CTRL,$SHIFT,$C; Clip 'nothing selected, chord'
Reset; Menu 'Copy as Markdown'; Clip 'nothing selected, menu Copy as Markdown'
Reset; Chord $CTRL,$SHIFT,$ALT,$C; Clip 'nothing selected, Ctrl+Alt+Shift+C'
Reset; Chord 0x14; Chord $CTRL,$SHIFT,$C; Chord 0x14; Clip 'Caps Lock on, chord'
"windows of the process with a devtools title: " + @(Get-Process | Where-Object { $_.MainWindowTitle -match 'DevTools' }).Count
$ro = [U]::LoadKeyboardLayout('00010418', 1); [U]::PostMessage($h, 0x50, [IntPtr]::Zero, $ro) | Out-Null; Start-Sleep 1
Click 500 650; Reset; Chord $CTRL,$SHIFT,$C; Clip 'Romanian layout, chord'
Reset; Chord $RALT,$SHIFT,$C; Clip 'Romanian layout, AltGr+Shift+C'; Chord $RALT,$C; Shot 'romanian'
Chord $CTRL,$SHIFT,$C; Clip 'Romanian layout, after AltGr+C typed its character'
Start-App "$Docs/crlf.md" 8; Click 500 650; Reset; Chord $CTRL,$SHIFT,$C; Clip 'a CRLF file with a mark, nothing selected'
Start-App "$Docs/big.md" 40; Click 500 400; Reset; $t0 = Get-Date; Key $CTRL $false; Key $SHIFT $false; Key $C $false; Key $C $true; Key $SHIFT $true; Key $CTRL $true
foreach ($i in 1..60) { Start-Sleep 1; try { if ([Windows.Forms.Clipboard]::GetText('UnicodeText') -ne 'SENTINEL') { break } } catch {} }
"big: $([int]((Get-Date) - $t0).TotalMilliseconds) ms, polled each second"; Clip 'big, chord'; Shot 'big'
Stop-Process -Id $p.Id -Force
