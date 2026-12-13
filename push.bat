@echo off
setlocal
if "%~1"=="" (
    echo Fehlender Commit-Text. Aufruf: push "Mein Text"
    exit /b 1
)

git switch claude/URL-Importer || exit /b 1
git pull || exit /b 1
git add . || exit /b 1
git commit -m "%~1" || exit /b 1
git push || exit /b 1

git switch main || exit /b 1
git pull origin main || exit /b 1
git merge claude/URL-Importer || exit /b 1
git push || exit /b 1

git switch claude/URL-Importer
echo Fertig.