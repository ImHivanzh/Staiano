@echo off
setlocal
cd /d "%~dp0"
echo Staiano HVAC - demo per chiavetta USB
echo.
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "deploy\build-demo.ps1" %*
set "code=%ERRORLEVEL%"
echo.
if not "%code%"=="0" (
  echo Demo non creata. Il messaggio di errore e sopra.
) else (
  echo Operazione completata.
)
pause
exit /b %code%
