@echo off
setlocal
set "SCRIPT_DIR=%~dp0"
set "APP_EXE=%SCRIPT_DIR%..\..\EasyWrite.exe"
if exist "%APP_EXE%" (
  set "ELECTRON_RUN_AS_NODE=1"
  "%APP_EXE%" "%SCRIPT_DIR%easywrite.cjs" %*
  exit /b %ERRORLEVEL%
)
node "%SCRIPT_DIR%easywrite.cjs" %*
