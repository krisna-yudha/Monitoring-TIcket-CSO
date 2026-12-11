@echo off
setlocal EnableExtensions EnableDelayedExpansion

set "SCRIPT_DIR=%~dp0"
if "%PORT%"=="" set "PORT=5173"
if "%PREVIEW_PORT%"=="" set "PREVIEW_PORT=4173"
if "%API_PORT%"=="" set "API_PORT=3001"

set "PID_FILE=%SCRIPT_DIR%.sheetsync.pid"
set "API_PID_FILE=%SCRIPT_DIR%.sheetsync.server.pid"

if not defined SHEETSYNC_CMD_POPUP if not defined NO_POPUP (
  set "SHEETSYNC_CMD_POPUP=1"
  start "SheetSync - Stop" cmd.exe /c ""%~f0" %*"
  exit /b 0
)

title SheetSync - Stop Server

powershell -NoProfile -Command ^
  "$pidFiles = @('%PID_FILE%', '%API_PID_FILE%');" ^
  "$ports = New-Object System.Collections.Generic.HashSet[int];" ^
  "[void]$ports.Add([int]'%API_PORT%');" ^
  "[void]$ports.Add([int]'%PORT%');" ^
  "[void]$ports.Add([int]'%PREVIEW_PORT%');" ^
  "$pidsToStop = New-Object System.Collections.Generic.HashSet[int];" ^
  "foreach ($pf in $pidFiles) {" ^
  "  if (Test-Path $pf) {" ^
  "    $raw = (Get-Content -Path $pf -ErrorAction SilentlyContinue | Select-Object -First 1);" ^
  "    if ($raw) {" ^
  "      $parts = $raw.Split('|');" ^
  "      if ($parts.Length -ge 1 -and ($parts[0] -as [int])) { [void]$pidsToStop.Add([int]$parts[0]) };" ^
  "      if ($parts.Length -ge 2 -and ($parts[1] -as [int])) { [void]$ports.Add([int]$parts[1]) };" ^
  "    }" ^
  "  }" ^
  "}" ^
  "foreach ($pt in $ports) {" ^
  "  $conns = Get-NetTCPConnection -LocalPort $pt -State Listen -ErrorAction SilentlyContinue;" ^
  "  foreach ($c in $conns) {" ^
  "    $proc = Get-Process -Id $c.OwningProcess -ErrorAction SilentlyContinue;" ^
  "    if ($proc -and $proc.ProcessName -match '^(node|cmd|corepack|tsx)$') {" ^
  "      [void]$pidsToStop.Add([int]$c.OwningProcess);" ^
  "      $cur = [int]$c.OwningProcess;" ^
  "      for ($d = 0; $d -lt 4; $d++) {" ^
  "        $wmi = Get-CimInstance Win32_Process -Filter ('ProcessId=' + $cur) -ErrorAction SilentlyContinue;" ^
  "        if (-not $wmi -or -not $wmi.ParentProcessId) { break };" ^
  "        $par = Get-CimInstance Win32_Process -Filter ('ProcessId=' + $wmi.ParentProcessId) -ErrorAction SilentlyContinue;" ^
  "        if ($par -and $par.Name -match '^(cmd|node)\.exe$' -and $par.CommandLine -match '(eskal|run\.bat|vite|tsx|corepack)') {" ^
  "          [void]$pidsToStop.Add([int]$par.ProcessId);" ^
  "          $cur = [int]$par.ProcessId;" ^
  "        } else { break }" ^
  "      }" ^
  "    }" ^
  "  }" ^
  "}" ^
  "$stoppedAny = $false;" ^
  "foreach ($targetPid in $pidsToStop) {" ^
  "  if (Get-Process -Id $targetPid -ErrorAction SilentlyContinue) {" ^
  "    & taskkill.exe /F /T /PID $targetPid >$null 2>&1;" ^
  "    if ($LASTEXITCODE -eq 0) {" ^
  "      Write-Host ('[SheetSync] Proses dihentikan (PID: ' + $targetPid + ').');" ^
  "      $stoppedAny = $true;" ^
  "    }" ^
  "  }" ^
  "}" ^
  "foreach ($pf in $pidFiles) { if (Test-Path $pf) { Remove-Item -Force $pf -ErrorAction SilentlyContinue } };" ^
  "if (-not $stoppedAny) {" ^
  "  Write-Host '[SheetSync] Tidak ada server Backend/Frontend SheetSync yang sedang berjalan.';" ^
  "} else {" ^
  "  Write-Host '[SheetSync] Backend API dan Frontend beserta jendela CMD berhasil dihentikan.';" ^
  "}"

echo.
if not defined NO_PAUSE pause
exit /b 0
