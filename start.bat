@echo off
chcp 65001 >nul
setlocal EnableDelayedExpansion

cd /d "%~dp0"
set PORT=8765
set LOCAL_IP=

for /f "tokens=2 delims=:" %%a in ('ipconfig ^| findstr /R /C:"IPv4"') do (
  for /f "tokens=* delims= " %%b in ("%%a") do (
    if not defined LOCAL_IP (
      echo %%b | findstr /B "169.254." >nul
      if errorlevel 1 set LOCAL_IP=%%b
    )
  )
)

echo.
echo   Petla Entropii - lokalny serwer HTTP (port %PORT%)
echo   PC:      http://localhost:%PORT%
if defined LOCAL_IP (
  echo   Telefon: http://%LOCAL_IP%:%PORT%  ^(ta sama siec Wi-Fi^)
) else (
  echo   Telefon: sprawdz swoj adres IPv4 w ipconfig i otworz http://^<IP^>:%PORT%
)
echo.
echo   Aby zatrzymac serwer, zamknij to okno lub nacisnij Ctrl+C.
echo.

start "" "http://localhost:%PORT%"

where py >nul 2>nul
if %errorlevel%==0 (
  py -m http.server %PORT% --bind 0.0.0.0
  goto :end
)

where python >nul 2>nul
if %errorlevel%==0 (
  python -m http.server %PORT% --bind 0.0.0.0
  goto :end
)

where npx >nul 2>nul
if %errorlevel%==0 (
  npx --yes serve -l %PORT% .
  goto :end
)

echo Nie znaleziono Pythona ani Node.js. Zainstaluj Python 3 lub Node.js.
pause

:end
endlocal
