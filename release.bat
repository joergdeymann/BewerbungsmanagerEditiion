@echo off
setlocal
rem Von einer Kopie im Temp-Ordner laufen, weil der Zweigwechsel die Datei hier ändern oder entfernen kann
if /i not "%~1"=="--temp" (
    copy /y "%~f0" "%TEMP%\bm-release.bat" >nul
    "%TEMP%\bm-release.bat" --temp
)

git switch develop || exit /b 1
git pull || exit /b 1
git switch main || exit /b 1
git pull || exit /b 1
git merge --no-ff develop -m "Release" || exit /b 1
git push || exit /b 1
git switch develop
echo Ausgeliefert.