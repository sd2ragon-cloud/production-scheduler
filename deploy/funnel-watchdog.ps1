# [Run on laptop] Watchdog, every 5 minutes via the Scheduled Task "ps-funnel-watchdog"
# (self-registered on first run). Each run:
#   1) self-register the 5-min Scheduled Task (idempotent),
#   2) log a WARN line if the app server is not listening on port 3000,
#   3) restart the GitHub auto-update watcher if it is not running.
#
# External access: since 2026-11-23 the app itself (src/lib/cf-tunnel.ts) runs a Cloudflare
# tunnel and keeps https://scheduler.miraen-ls.workers.dev pointed at it. The company firewall
# started intercepting Tailscale, so the old Tailscale/Funnel steps were removed from here.
#
# ASCII ONLY: PowerShell 5.1 on this laptop mangles non-ASCII source files.

$ErrorActionPreference = "Continue"
$proj      = "C:\production-scheduler"
$urlFile   = Join-Path $proj "tunnel-url.txt"
$logFile   = Join-Path $proj "funnel-watchdog.log"
$deployDir = $PSScriptRoot
$taskName  = "ps-funnel-watchdog"
$selfPath  = Join-Path $deployDir "funnel-watchdog.ps1"

function Log($msg) {
  $line = "[" + (Get-Date -Format "yyyy-MM-dd HH:mm:ss") + "] " + $msg
  try { Add-Content -Path $logFile -Value $line -Encoding ascii } catch {}
}

# Keep the log small (truncate past ~200 KB).
try {
  if ((Test-Path $logFile) -and ((Get-Item $logFile).Length -gt 200000)) {
    Set-Content -Path $logFile -Value "" -Encoding ascii
  }
} catch {}

# 1) Self-register the scheduled task (every 5 min) if it is missing.
try {
  # Register only when the task is missing. An earlier version also re-registered whenever the
  # task was not RunLevel Highest, on the theory that `tailscale status --json` needed elevation.
  # That diagnosis was wrong -- the real cause was console-codepage decoding of tailscale's UTF-8
  # output (see TsJson) -- and the requested elevation never stuck, so the task was being
  # re-registered every 5 minutes forever. Reverted.
  $existing = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
  if (-not $existing) {
    $action  = New-ScheduledTaskAction -Execute "powershell.exe" `
                 -Argument ("-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"" + $selfPath + "`"")
    $trigger = New-ScheduledTaskTrigger -Once -At (Get-Date) `
                 -RepetitionInterval (New-TimeSpan -Minutes 5) `
                 -RepetitionDuration (New-TimeSpan -Days 3650)
    $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable
    Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Settings $settings `
      -Description "production-scheduler watchdog (server check + auto-update keepalive)" -Force | Out-Null
    Log "registered scheduled task '$taskName' (every 5 min)"
  }
} catch { Log ("task register error: " + $_.Exception.Message) }

# 5) Record (do not restart) if the app server is not listening on port 3000.
$serverUp = $true
try {
  $listening = Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue
  if (-not $listening) { $serverUp = $false; Log "WARN: no server listening on port 3000" }
} catch {}

# 6) Keep the GitHub auto-update watcher alive.
# It runs from the HKCU Run key in a console window. If that window is closed -- or the script
# exits and cmd parks on its `pause` -- deploys stop silently: commits pile up on GitHub while
# the laptop keeps serving old code, and nothing on screen says so. That is exactly what
# happened on 2026-09-08 (two commits never reached the server). Launch the ps1 directly rather
# than auto-update.bat, so a failing run cannot leave a cmd window stuck on `pause`.
$autoUp = $true
try {
  $running = Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" -ErrorAction SilentlyContinue |
             Where-Object { $_.CommandLine -and $_.CommandLine -match 'auto-update\.ps1' }
  if (-not $running) {
    $autoUp = $false
    $ps1 = Join-Path $deployDir "auto-update.ps1"
    if (Test-Path $ps1) {
      Log "auto-update watcher is NOT running -> restarting it (deploys were stalled)"
      Start-Process -FilePath "powershell.exe" `
        -ArgumentList @("-NoProfile", "-ExecutionPolicy", "Bypass", "-File", $ps1) `
        -WorkingDirectory $proj -WindowStyle Minimized
    } else {
      Log ("WARN: auto-update watcher not running and " + $ps1 + " is missing")
    }
  }
} catch { Log ("auto-update check error: " + $_.Exception.Message) }

Log ("ok serverUp=" + $serverUp + " autoUpdate=" + $autoUp)
