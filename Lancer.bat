@echo off
chcp 65001 >nul
title Pousse-murs
cd /d "%~dp0"
where python >nul 2>nul && (python serveur.py & goto fin)
where py >nul 2>nul && (py -3 serveur.py & goto fin)
echo.
echo   Il manque Python. Installe-le depuis python.org, puis relance ce fichier.
pause
exit /b 1
:fin
if errorlevel 1 pause
