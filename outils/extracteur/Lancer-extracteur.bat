@echo off
chcp 65001 >nul
title Extracteur de chapitres
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js est introuvable. Installe la version LTS depuis https://nodejs.org puis relance ce fichier.
  pause
  exit /b 1
)
if not exist "node_modules\cheerio\package.json" (
  echo Premiere ouverture : installation en cours...
  call npm ci --no-audit --no-fund
  if errorlevel 1 (
    echo.
    echo L installation a echoue. Verifie ta connexion puis relance ce fichier.
    pause
    exit /b 1
  )
)
node serveur.js
if errorlevel 1 pause
