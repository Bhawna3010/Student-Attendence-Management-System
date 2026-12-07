# Stops everything START-DEMO started (tracked in tools\demo-pids.txt).
param([switch]$Quiet)

$Root = Split-Path -Parent $PSScriptRoot
$PidFile = Join-Path $Root "tools\demo-pids.txt"

if (Test-Path $PidFile) {
  foreach ($procId in Get-Content $PidFile) {
    if ($procId -match '^\d+$') {
      # /T also stops child processes (npm -> node, mongod)
      & taskkill.exe /PID $procId /T /F 2>$null | Out-Null
    }
  }
  Remove-Item $PidFile -Force
}
if (-not $Quiet) { Write-Host "Attendify demo stopped." -ForegroundColor Green }
