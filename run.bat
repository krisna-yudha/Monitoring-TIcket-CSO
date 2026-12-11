@echo off
setlocal EnableExtensions EnableDelayedExpansion

set "SCRIPT_DIR=%~dp0"
set "SERVER_DIR=%SCRIPT_DIR%server"
set "MODE=%~1"
if "%MODE%"=="" set "MODE=dev"

if "%PORT%"=="" set "PORT=5173"
if "%PREVIEW_PORT%"=="" set "PREVIEW_PORT=4173"
if "%API_PORT%"=="" set "API_PORT=3001"

set "PID_FILE=%SCRIPT_DIR%.sheetsync.pid"
set "API_PID_FILE=%SCRIPT_DIR%.sheetsync.server.pid"

if /I "%MODE%"=="stop" (
  if not defined SHEETSYNC_CMD_POPUP if not defined NO_POPUP (
    set "SHEETSYNC_CMD_POPUP=1"
    start "SheetSync - Stop" cmd.exe /c ""%SCRIPT_DIR%stop.bat""
    exit /b 0
  )
  call "%SCRIPT_DIR%stop.bat"
  exit /b %ERRORLEVEL%
)

if not defined SHEETSYNC_CMD_POPUP if not defined NO_POPUP (
  set "SHEETSYNC_CMD_POPUP=1"
  start "SheetSync - %MODE%" cmd.exe /c ""%~f0" %*"
  exit /b 0
)

pushd "%SCRIPT_DIR%" >nul
title SheetSync - %MODE%

if /I "%MODE%"=="help" goto :usage
if /I "%MODE%"=="-h" goto :usage
if /I "%MODE%"=="--help" goto :usage
if /I "%MODE%"=="/?" goto :usage

if /I "%MODE%"=="status" (
  call :check_status
  set "RC=!ERRORLEVEL!"
  call :maybe_pause
  popd >nul
  exit /b !RC!
)

where node.exe >nul 2>&1
if errorlevel 1 (
  echo [ERROR] Node.js tidak ditemukan di PATH.
  call :maybe_pause
  popd >nul
  exit /b 1
)

call :resolve_npm_runner
if errorlevel 1 (
  call :maybe_pause
  popd >nul
  exit /b 1
)

for /f "delims=" %%v in ('node -v') do set "NODE_VER=%%v"
echo [SheetSync] Node: %NODE_VER% ^| Runner: %NPM_LABEL%

call :ensure_dependencies
if errorlevel 1 (
  call :maybe_pause
  popd >nul
  exit /b 1
)

if /I "%MODE%"=="backend-dev" goto :mode_backend_dev
if /I "%MODE%"=="backend-preview" goto :mode_backend_preview
if /I "%MODE%"=="dev" goto :mode_dev
if /I "%MODE%"=="start" goto :mode_dev
if /I "%MODE%"=="preview" goto :mode_preview
if /I "%MODE%"=="start-preview" goto :mode_preview
if /I "%MODE%"=="build" goto :mode_build
if /I "%MODE%"=="test" goto :mode_test

echo [ERROR] Mode tidak dikenal: "%MODE%"
echo.
call :print_usage
call :maybe_pause
popd >nul
exit /b 1

:mode_backend_dev
call :ensure_server_env
call :check_mariadb_hint
title SheetSync - Backend API Dev (http://localhost:%API_PORT%)
call :record_pid "%API_PID_FILE%" %API_PORT% backend-dev
echo [SheetSync Backend] Menjalankan Express + TypeScript API di http://localhost:%API_PORT% ...
pushd "%SERVER_DIR%" >nul
set "PORT=%API_PORT%"
call %NPM_EXEC% run dev
set "RC=%ERRORLEVEL%"
popd >nul
call :clear_pid "%API_PID_FILE%"
if not "%RC%"=="0" (
  echo.
  echo [ERROR] Backend API berhenti dengan kode error %RC%.
  call :maybe_pause
)
popd >nul
exit /b %RC%

:mode_backend_preview
call :ensure_server_env
call :check_mariadb_hint
title SheetSync - Backend API Preview (http://localhost:%API_PORT%)
call :record_pid "%API_PID_FILE%" %API_PORT% backend-preview
echo [SheetSync Backend] Menjalankan Express API produksi di http://localhost:%API_PORT% ...
pushd "%SERVER_DIR%" >nul
set "PORT=%API_PORT%"
if not exist "%SERVER_DIR%\dist\index.js" (
  echo [SheetSync Backend] Kompilasi TypeScript server...
  call %NPM_EXEC% run build
  if errorlevel 1 (
    popd >nul
    call :clear_pid "%API_PID_FILE%"
    call :maybe_pause
    popd >nul
    exit /b 1
  )
)
node dist\index.js
set "RC=%ERRORLEVEL%"
popd >nul
call :clear_pid "%API_PID_FILE%"
if not "%RC%"=="0" (
  echo.
  echo [ERROR] Backend API berhenti dengan kode error %RC%.
  call :maybe_pause
)
popd >nul
exit /b %RC%

:launch_backend_if_needed
set "BACKEND_SUBMODE=%~1"
call :is_port_listening %API_PORT%
if not errorlevel 1 (
  echo [SheetSync Backend] Backend API sudah berjalan di port %API_PORT%.
  exit /b 0
)
echo [SheetSync Backend] Membuka service Backend API pada port %API_PORT% ...
if defined NO_POPUP (
  start /b "" cmd.exe /c ""%~f0" %BACKEND_SUBMODE%"
) else (
  start "SheetSync - Backend API (http://localhost:%API_PORT%)" cmd.exe /c ""%~f0" %BACKEND_SUBMODE%"
)
powershell -NoProfile -Command "Start-Sleep -Seconds 2"
exit /b 0

:mode_dev
call :ensure_server_env
call :check_mariadb_hint
call :launch_backend_if_needed backend-dev

call :is_port_listening %PORT%
if not errorlevel 1 (
  echo [SheetSync] Frontend sudah berjalan di port %PORT%. Jalankan stop.bat terlebih dahulu jika ingin restart.
  call :maybe_pause
  popd >nul
  exit /b 0
)
title SheetSync - Frontend Dev (http://localhost:%PORT%)
call :record_pid "%PID_FILE%" %PORT% dev
echo [SheetSync] Frontend: http://localhost:%PORT%
echo [SheetSync] Backend : http://localhost:%API_PORT%
echo [SheetSync] Akun default - Admin: admin/admin123 ^| CSO: cso/cso123
echo [SheetSync] Jalankan stop.bat untuk menghentikan Frontend + Backend.
echo.
call %NPM_EXEC% run dev -- --port %PORT%
set "RC=%ERRORLEVEL%"
call :clear_pid "%PID_FILE%"
if not "%RC%"=="0" (
  echo.
  echo [ERROR] Server frontend berhenti dengan kode error %RC%.
  call :maybe_pause
)
popd >nul
exit /b %RC%

:mode_preview
call :ensure_server_env
call :check_mariadb_hint
call :is_port_listening %PREVIEW_PORT%
if not errorlevel 1 (
  echo [SheetSync] Preview server sudah berjalan di port %PREVIEW_PORT%. Jalankan stop.bat terlebih dahulu jika ingin restart.
  call :maybe_pause
  popd >nul
  exit /b 0
)
echo [SheetSync] Membangun backend API (TypeScript)...
pushd "%SERVER_DIR%" >nul
call %NPM_EXEC% run build
set "SRV_RC=%ERRORLEVEL%"
popd >nul
if not "%SRV_RC%"=="0" (
  call :maybe_pause
  popd >nul
  exit /b 1
)
echo [SheetSync] Membangun frontend produksi...
call %NPM_EXEC% run build
if errorlevel 1 (
  call :maybe_pause
  popd >nul
  exit /b 1
)
call :launch_backend_if_needed backend-preview
title SheetSync - Preview Server (http://localhost:%PREVIEW_PORT%)
call :record_pid "%PID_FILE%" %PREVIEW_PORT% preview
echo [SheetSync] Frontend Preview: http://localhost:%PREVIEW_PORT%
echo [SheetSync] Backend API     : http://localhost:%API_PORT%
echo [SheetSync] Jalankan stop.bat untuk menghentikan Frontend + Backend.
echo.
call %NPM_EXEC% run preview -- --port %PREVIEW_PORT% --strictPort
set "RC=%ERRORLEVEL%"
call :clear_pid "%PID_FILE%"
if not "%RC%"=="0" (
  echo.
  echo [ERROR] Preview server berhenti dengan kode error %RC%.
  call :maybe_pause
)
popd >nul
exit /b %RC%

:mode_build
echo [SheetSync] Menjalankan typecheck dan production build (Frontend + Backend)...
call %NPM_EXEC% run build
set "FE_RC=%ERRORLEVEL%"
if not "%FE_RC%"=="0" (
  call :maybe_pause
  popd >nul
  exit /b %FE_RC%
)
pushd "%SERVER_DIR%" >nul
call %NPM_EXEC% run build
set "BE_RC=%ERRORLEVEL%"
popd >nul
echo.
call :maybe_pause
popd >nul
exit /b %BE_RC%

:mode_test
echo [SheetSync] Menjalankan Vitest test suite (Frontend + Backend)...
call %NPM_EXEC% test
set "FE_RC=%ERRORLEVEL%"
if not "%FE_RC%"=="0" (
  call :maybe_pause
  popd >nul
  exit /b %FE_RC%
)
pushd "%SERVER_DIR%" >nul
call %NPM_EXEC% test
set "BE_RC=%ERRORLEVEL%"
popd >nul
echo.
call :maybe_pause
popd >nul
exit /b %BE_RC%

:resolve_npm_runner
set "NPM_EXEC="
set "NPM_LABEL="

where npm.cmd >nul 2>&1
if not errorlevel 1 (
  pushd "%TEMP%" >nul
  call npm.cmd ls --depth=0 >nul 2>&1
  set "NPM_OK=!ERRORLEVEL!"
  popd >nul
  if "!NPM_OK!"=="0" (
    set "NPM_EXEC=npm.cmd"
    set "NPM_LABEL=npm.cmd"
    exit /b 0
  )
)

where corepack.cmd >nul 2>&1
if not errorlevel 1 (
  call corepack.cmd npm --version >nul 2>&1
  if not errorlevel 1 (
    set "NPM_EXEC=corepack.cmd npm"
    set "NPM_LABEL=corepack.cmd npm"
    exit /b 0
  )
)

echo [ERROR] Tidak menemukan npm.cmd maupun corepack.cmd npm yang sehat di PATH.
exit /b 1

:ensure_dependencies
if not exist "%SCRIPT_DIR%node_modules" (
  echo [SheetSync] Folder node_modules frontend belum ditemukan. Menginstal dependencies...
  call %NPM_EXEC% install
  if errorlevel 1 exit /b 1
)
if exist "%SERVER_DIR%\package.json" (
  if not exist "%SERVER_DIR%\node_modules" (
    echo [SheetSync] Folder node_modules backend belum ditemukan. Menginstal dependencies server...
    pushd "%SERVER_DIR%" >nul
    call %NPM_EXEC% install
    set "SRV_INST_RC=!ERRORLEVEL!"
    popd >nul
    if not "!SRV_INST_RC!"=="0" exit /b 1
  )
)
exit /b 0

:ensure_server_env
if exist "%SERVER_DIR%\.env.example" (
  if not exist "%SERVER_DIR%\.env" (
    echo [SheetSync Backend] Membuat server\.env dari server\.env.example...
    copy /Y "%SERVER_DIR%\.env.example" "%SERVER_DIR%\.env" >nul
  )
)
exit /b 0

:check_mariadb_hint
powershell -NoProfile -Command "if (Get-NetTCPConnection -LocalPort 3306 -State Listen -ErrorAction SilentlyContinue) { exit 0 } else { exit 1 }"
if errorlevel 1 (
  echo [PERINGATAN] Layanan MariaDB/MySQL port 3306 belum terdeteksi aktif.
  echo              Jika memakai XAMPP, pastikan modul MySQL sudah dijalankan.
)
exit /b 0

:record_pid
set "TARGET_PID_FILE=%~1"
set "REC_PORT=%~2"
set "REC_MODE=%~3"
powershell -NoProfile -Command "$ppid = (Get-CimInstance Win32_Process -Filter ('ProcessId=' + $PID)).ParentProcessId; if ($ppid) { Set-Content -Path '%TARGET_PID_FILE%' -Value ($ppid.ToString() + '|%REC_PORT%|%REC_MODE%') -Encoding Ascii }"
exit /b 0

:clear_pid
set "TARGET_PID_FILE=%~1"
if exist "%TARGET_PID_FILE%" del /f /q "%TARGET_PID_FILE%" >nul 2>&1
exit /b 0

:is_port_listening
powershell -NoProfile -Command "if (Get-NetTCPConnection -LocalPort %~1 -State Listen -ErrorAction SilentlyContinue) { exit 0 } else { exit 1 }"
exit /b %ERRORLEVEL%

:check_status
powershell -NoProfile -Command ^
  "$ports = @(%API_PORT%, %PORT%, %PREVIEW_PORT%);" ^
  "$found = $false;" ^
  "foreach ($pt in $ports) {" ^
  "  $conns = Get-NetTCPConnection -LocalPort $pt -State Listen -ErrorAction SilentlyContinue;" ^
  "  foreach ($c in $conns) {" ^
  "    $proc = Get-Process -Id $c.OwningProcess -ErrorAction SilentlyContinue;" ^
  "    $role = if ($pt -eq %API_PORT%) { 'Backend API' } else { 'Frontend' };" ^
  "    Write-Host ('[SheetSync] ' + $role + ' AKTIF di port ' + $pt + ' (PID: ' + $c.OwningProcess + ', Process: ' + $proc.ProcessName + ')');" ^
  "    $found = $true;" ^
  "  }" ^
  "}" ^
  "if (-not $found) { Write-Host '[SheetSync] Tidak ada server yang sedang berjalan di port %API_PORT%, %PORT%, atau %PREVIEW_PORT%.' }"
exit /b 0

:maybe_pause
if defined NO_PAUSE exit /b 0
pause
exit /b 0

:usage
call :print_usage
call :maybe_pause
popd >nul 2>&1
exit /b 0

:print_usage
echo Penggunaan: run.bat [mode]
echo.
echo Mode yang tersedia:
echo   dev       Menjalankan Backend API (%API_PORT%) + Frontend Dev (%PORT%) di jendela CMD baru
echo   preview   Build Backend + Frontend lalu menjalankan Preview (%PREVIEW_PORT%) + API (%API_PORT%)
echo   build     Menjalankan typecheck TypeScript dan build produksi (Frontend + Backend)
echo   test      Menjalankan Vitest test suite (Frontend + Backend)
echo   status    Memeriksa status server Backend dan Frontend yang sedang berjalan
echo   stop      Menghentikan Backend API dan Frontend (sama dengan stop.bat)
echo   help      Menampilkan bantuan ini
echo.
echo Variabel lingkungan opsional:
echo   set API_PORT=3001
echo   set PORT=5173
echo   set PREVIEW_PORT=4173
goto :eof
