@echo off
chcp 65001 >nul
title Local AI UI - limpiar antes de subir a GitHub
cd /d "%~dp0"
rem Borra lo que se genera o descarga al construir y los datos locales. Todo se recrea solo:
rem   desktop\node_modules, desktop\php y desktop\php-linux -> los descargan construir.bat / construir.sh / probar
rem   desktop\dist -> lo crea construir.bat
rem   data y galeria -> se crean solas al usar la app con XAMPP (aqui estarian tus chats)
echo Se van a borrar: desktop\node_modules, desktop\dist, desktop\php, desktop\php-linux, data, galeria
echo (data y galeria guardan los chats e imagenes de la version con XAMPP)
choice /c SN /m "Continuar"
if errorlevel 2 exit /b 0
for %%D in ("desktop\node_modules" "desktop\dist" "desktop\php" "desktop\php-linux" "data" "galeria") do if exist "%%~D" (rmdir /s /q "%%~D" && echo Borrado %%~D)
echo.
echo Listo. Ya puedes subir la carpeta a GitHub (el .gitignore evita que esas carpetas se suban).
pause
