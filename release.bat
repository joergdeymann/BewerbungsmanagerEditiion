@echo off
setlocal
git switch develop || exit /b 1
git pull || exit /b 1
git switch main || exit /b 1
git pull || exit /b 1
git merge --no-ff develop -m "Release" || exit /b 1
git push || exit /b 1
git switch develop
echo Ausgeliefert.