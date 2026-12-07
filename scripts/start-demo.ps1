# =====================================================================
#  Attendify - one-click live demo
#  Starts the local database, backend and frontend, then opens a free
#  public HTTPS link (Cloudflare quick tunnel) that anyone can visit.
#
#  Usage:  double-click START-DEMO.cmd   (or: powershell -File scripts\start-demo.ps1)
#          add -ResetData to reload fresh demo data first
#  Stop:   close this window, or double-click STOP-DEMO.cmd
# =====================================================================
param([switch]$ResetData)

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
$Tools = Join-Path $Root "tools"
$Logs = Join-Path $Tools "logs"
$PidFile = Join-Path $Tools "demo-pids.txt"
$Cloudflared = Join-Path $Tools "cloudflared.exe"
New-Item -ItemType Directory -Force -Path $Logs | Out-Null

function Write-Step($msg) { Write-Host "`n>> $msg" -ForegroundColor Cyan }
function Test-Port($port) {
  try { $c = New-Object Net.Sockets.TcpClient; $c.Connect("127.0.0.1", $port); $c.Close(); return $true } catch { return $false }
}
function Wait-Port($port, $name, $seconds) {
  for ($i = 0; $i -lt $seconds; $i++) {
    if (Test-Port $port) { Write-Host "   $name is ready" -ForegroundColor Green; return }
    Start-Sleep -Seconds 1
  }
  throw "$name did not start on port $port. See logs in $Logs"
}
function Start-Hidden($name, $file, $arguments, $workDir) {
  $out = Join-Path $Logs "$name.log"; $err = Join-Path $Logs "$name.err.log"
  $p = Start-Process -FilePath $file -ArgumentList $arguments -WorkingDirectory $workDir `
    -RedirectStandardOutput $out -RedirectStandardError $err -WindowStyle Hidden -PassThru
  Add-Content -Path $PidFile -Value $p.Id
  return $p
}

Write-Host "=============================================" -ForegroundColor Cyan
Write-Host "   Attendify live demo" -ForegroundColor Cyan
Write-Host "=============================================" -ForegroundColor Cyan

# Stop anything left over from a previous run
if (Test-Path $PidFile) { & (Join-Path $PSScriptRoot "stop-demo.ps1") -Quiet }

# 0. Prerequisites
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw "Node.js is not installed. Install it from https://nodejs.org and try again." }
if (-not (Test-Path (Join-Path $Root "backend\node_modules"))) { Write-Step "Installing backend packages (first run only)"; npm --prefix "$Root\backend" install --no-audit --no-fund | Out-Null }
if (-not (Test-Path (Join-Path $Root "frontend\node_modules"))) { Write-Step "Installing frontend packages (first run only)"; npm --prefix "$Root\frontend" install --no-audit --no-fund | Out-Null }
if (-not (Test-Path (Join-Path $Root "backend\.env"))) { throw "backend\.env is missing. Copy backend\.env.example to backend\.env (see README)." }
if (-not (Test-Path $Cloudflared)) {
  Write-Step "Downloading Cloudflare tunnel tool (first run only, ~55 MB)"
  Invoke-WebRequest -UseBasicParsing -OutFile $Cloudflared `
    -Uri "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe"
}
$Npm = (Get-Command npm.cmd).Source

# 1. Database
Write-Step "Starting database"
if (-not (Test-Port 27017)) { Start-Hidden "database" $Npm "run db" "$Root\backend" | Out-Null }
Wait-Port 27017 "Database" 180
Start-Sleep -Seconds 3   # let the replica set elect a primary

if ($ResetData) {
  Write-Step "Loading fresh demo data"
  & $Npm --prefix "$Root\backend" run seed:demo | Select-String -Pattern "Demo data ready" | ForEach-Object { Write-Host "   $_" -ForegroundColor Green }
}

# 2. Backend API
Write-Step "Starting backend"
if (Test-Port 5000) { throw "Port 5000 is already in use. Close the program using it (or run STOP-DEMO.cmd) and try again." }
Start-Hidden "backend" "node" "server.js" "$Root\backend" | Out-Null
Wait-Port 5000 "Backend" 60

# 3. Frontend (production build, served with /api forwarded to the backend)
Write-Step "Building and starting frontend"
& $Npm --prefix "$Root\frontend" run build:demo | Out-Null
if ($LASTEXITCODE -ne 0) { throw "Frontend build failed. Run: npm --prefix frontend run build:demo" }
if (Test-Port 4173) { throw "Port 4173 is already in use. Run STOP-DEMO.cmd and try again." }
Start-Hidden "frontend" $Npm "exec vite preview" "$Root\frontend" | Out-Null
Wait-Port 4173 "Frontend" 60

# 4. Public link
Write-Step "Opening public link (Cloudflare tunnel)"
$tunnelName = "tunnel-" + (Get-Date -Format "yyyyMMdd-HHmmss")
$tunnelLog = Join-Path $Logs "$tunnelName.err.log"
Start-Hidden $tunnelName $Cloudflared "tunnel --no-autoupdate --url http://127.0.0.1:4173" $Tools | Out-Null
$url = $null
for ($i = 0; $i -lt 60 -and -not $url; $i++) {
  Start-Sleep -Seconds 1
  if (Test-Path $tunnelLog) {
    $m = Select-String -Path $tunnelLog -Pattern "https://[a-z0-9-]+\.trycloudflare\.com" -AllMatches | Select-Object -First 1
    if ($m) { $url = $m.Matches[0].Value }
  }
}
if (-not $url) { throw "Could not get a public link. Check your internet connection and $tunnelLog" }

# Wait until the link actually serves the app (DNS for new tunnels takes a few seconds)
for ($i = 0; $i -lt 40; $i++) {
  try { $r = Invoke-WebRequest -UseBasicParsing -Uri "$url/" -TimeoutSec 5; if ($r.StatusCode -eq 200) { break } } catch { Start-Sleep -Seconds 2 }
}

Set-Clipboard -Value $url
Write-Host ""
Write-Host "=============================================" -ForegroundColor Green
Write-Host "  LIVE LINK (copied to clipboard):" -ForegroundColor Green
Write-Host ""
Write-Host "     $url" -ForegroundColor Yellow
Write-Host ""
Write-Host "  On this laptop: http://localhost:4173" -ForegroundColor Green
Write-Host "=============================================" -ForegroundColor Green
Write-Host "  Logins:  admin@demo.com / Admin@123"
Write-Host "           neha@demo.com / Teacher@123"
Write-Host "           student1@demo.com / Student@123"
Write-Host "           parent1@demo.com / Parent@123"
Write-Host ""
Write-Host "  Keep this window open during the demo." -ForegroundColor Cyan
Write-Host "  Press Ctrl+C or close the window to stop everything." -ForegroundColor Cyan
Start-Process $url

try {
  while ($true) { Start-Sleep -Seconds 5 }
} finally {
  & (Join-Path $PSScriptRoot "stop-demo.ps1") -Quiet
}
