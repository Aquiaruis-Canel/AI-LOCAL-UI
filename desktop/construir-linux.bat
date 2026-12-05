@echo off
chcp 65001 >nul
title Local AI UI - construir la version para Linux (con Docker)
cd /d "%~dp0"
rem Construye la version de Linux desde Windows dentro de un contenedor de Docker (hace falta Docker Desktop abierto).
rem node_modules va en un volumen aparte para no pisar el Electron de Windows que usa probar.bat.
where docker >nul 2>nul
if errorlevel 1 (
  echo Falta Docker Desktop: https://www.docker.com/products/docker-desktop/
  pause & exit /b 1
)
docker run --rm -t -v "%~dp0..:/project" -v local-ai-ui-linux-modules:/project/desktop/node_modules -w /project/desktop electronuserland/builder:20 bash construir.sh || goto :error
echo.
echo Listo. Los archivos de Linux estan en la carpeta "dist".
start "" "%~dp0dist"
pause
exit /b 0

:error
echo.
echo Algo fallo. Revisa los mensajes de arriba.
pause
exit /b 1
