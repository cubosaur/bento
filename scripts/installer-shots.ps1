# Walks through the pages of the test installer (scripts/installer-look.mjs) and saves a picture
# of each page, for one look. Nothing is installed: the test installer does nothing.
#
#   pwsh scripts/installer-shots.ps1 -Look dark -Out <folder>
#   pwsh scripts/installer-shots.ps1 -Look light -Out <folder>

param([ValidateSet('dark', 'light')][string]$Look = 'dark', [Parameter(Mandatory)][string]$Out)

$root = Split-Path -Parent $PSScriptRoot
$dir = Join-Path $root 'desktop\src-tauri\target\look-test'
$setup = Join-Path $dir 'BentoLookTest.exe'
$remove = Join-Path $dir 'BentoLookTest-remove.exe'
if (-not (Test-Path $setup)) { throw "no ${setup}: run node scripts/installer-look.mjs first" }
New-Item -ItemType Directory -Force $Out | Out-Null

Add-Type -AssemblyName System.Drawing
Add-Type @'
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class Shot {
  [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr v);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr h, IntPtr dc, uint flags);
  [DllImport("user32.dll")] public static extern IntPtr GetDlgItem(IntPtr h, int id);
  [DllImport("user32.dll")] public static extern IntPtr SendMessage(IntPtr h, uint msg, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint msg, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] public static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string cls, string title);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int how);
  [DllImport("user32.dll")] public static extern bool RedrawWindow(IntPtr h, IntPtr rect, IntPtr rgn, uint flags);
  [DllImport("user32.dll")] public static extern bool IsWindowEnabled(IntPtr h);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc f, IntPtr l);
  delegate bool EnumProc(IntPtr h, IntPtr l);
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }

  // The window of the installer of this process: a dialog that shows.
  public static IntPtr Window(uint pid) {
    IntPtr found = IntPtr.Zero;
    EnumWindows((h, l) => {
      uint p; GetWindowThreadProcessId(h, out p);
      if (p != pid || !IsWindowVisible(h)) return true;
      var c = new StringBuilder(64); GetClassName(h, c, 64);
      if (c.ToString() != "#32770") return true;
      found = h; return false;
    }, IntPtr.Zero);
    return found;
  }
  public static string Text(IntPtr h) { var s = new StringBuilder(512); GetWindowText(h, s, 512); return s.ToString(); }
}
'@ -ErrorAction Stop

# A picture of the window as it is drawn (2: with what Windows draws around it).
function Save-Window($h, [string]$file) {
  $r = [Shot+RECT]::new()
  [void][Shot]::GetWindowRect($h, [ref]$r)
  $bmp = [System.Drawing.Bitmap]::new($r.R - $r.L, $r.B - $r.T)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $dc = $g.GetHdc()
  [void][Shot]::PrintWindow($h, $dc, 2)
  $g.ReleaseHdc($dc)
  $g.Dispose()
  $bmp.Save($file, [System.Drawing.Imaging.ImageFormat]::Png)
  $bmp.Dispose()
}
[void][Shot]::SetProcessDpiAwarenessContext([IntPtr]-4)

function Wait-Window($proc) {
  for ($i = 0; $i -lt 100; $i++) {
    $h = [Shot]::Window([uint32]$proc.Id)
    if ($h -ne [IntPtr]::Zero) { return $h }
    Start-Sleep -Milliseconds 100
  }
  throw 'the window did not show'
}
function Save-Page($h, [string]$name) {
  Start-Sleep -Milliseconds 500
  # (A window that was made small, by "Show desktop" for one: back, without taking the focus.)
  if ([Shot]::IsIconic($h)) { [void][Shot]::ShowWindow($h, 4); Start-Sleep -Milliseconds 400 }
  # (A window behind others may not have drawn all of a new page yet: draw it now.)
  [void][Shot]::RedrawWindow($h, [IntPtr]::Zero, [IntPtr]::Zero, 0x181)
  Start-Sleep -Milliseconds 250
  Save-Window $h (Join-Path $Out "$Look-$name.png")
  $next = [Shot]::GetDlgItem($h, 1)
  "{0}-{1}: next='{2}'" -f $Look, $name, [Shot]::Text($next)
}
# A click on a button of the window: 1 Next, 2 Cancel, 3 Back.
function Click($h, [int]$id) { [void][Shot]::PostMessage([Shot]::GetDlgItem($h, $id), 0x00F5, [IntPtr]::Zero, [IntPtr]::Zero) }
# The page inside the window, and a control on it.
# (The page before it can still be there, hidden.)
function Inner($h) {
  $i = [IntPtr]::Zero
  do { $i = [Shot]::FindWindowEx($h, $i, '#32770', $null) } while ($i -ne [IntPtr]::Zero -and -not [Shot]::IsWindowVisible($i))
  $i
}

$p = Start-Process $setup -ArgumentList "/LOOK=$Look" -PassThru
$h = Wait-Window $p
Save-Page $h '1-welcome'
Click $h 1
Save-Page $h '2-already'
Click $h 1
Save-Page $h '3-data'
# The second choice: the field for the address comes.
$i = Inner $h
$b = [Shot]::FindWindowEx($i, [Shot]::FindWindowEx($i, [IntPtr]::Zero, 'Button', [NullString]::Value), 'Button', [NullString]::Value)
[void][Shot]::PostMessage($b, 0x00F5, [IntPtr]::Zero, [IntPtr]::Zero)
Save-Page $h '3-data-server'
[void][Shot]::PostMessage([Shot]::FindWindowEx($i, [IntPtr]::Zero, 'Button', [NullString]::Value), 0x00F5, [IntPtr]::Zero, [IntPtr]::Zero)
Start-Sleep -Milliseconds 200
Click $h 1
Save-Page $h '3-where'
Click $h 1
Start-Sleep -Milliseconds 1200
Save-Page $h '4-installing'
# "Details": the list of what is done
[void][Shot]::PostMessage([Shot]::GetDlgItem((Inner $h), 1027), 0x00F5, [IntPtr]::Zero, [IntPtr]::Zero)
Save-Page $h '5-details'
for ($i = 0; $i -lt 100 -and -not [Shot]::IsWindowEnabled([Shot]::GetDlgItem($h, 1)); $i++) { Start-Sleep -Milliseconds 100 }
Start-Sleep -Milliseconds 1500
Save-Page $h '6-finish'
Click $h 1
$p.WaitForExit(5000) | Out-Null

if (Test-Path $remove) {
  # "_?=": the uninstaller runs in place (else it starts a copy of itself and this one ends).
  $p = Start-Process $remove -ArgumentList "/LOOK=$Look", "_?=$dir" -PassThru
  $h = Wait-Window $p
  Save-Page $h '7-remove'
  Click $h 1
  Start-Sleep -Milliseconds 1200
  Save-Page $h '8-removing'
  $p.WaitForExit(15000) | Out-Null
  "remove ended: $($p.HasExited)"
}
