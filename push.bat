@echo off
setlocal
if "%~1"=="" (
    echo Fehlender Commit-Text. Aufruf: save "Mein Text"
    exit /b 1
)
git switch develop || exit /b 1
git pull || exit /b 1
git add . || exit /b 1
git commit -m "%~1" || exit /b 1
git push || exit /b 1
echo Gesichert auf develop.