@echo off
chcp 65001 >nul
setlocal
set "HERE=%~dp0"

rem 脚本既可以在仓库根目录，也可以在包含 just-text 子目录的上级目录
if exist "%HERE%manifest.json" (
  set "DIR=%HERE%"
) else (
  set "DIR=%HERE%just-text\"
)

set "CRX="
if exist "%HERE%just-text.crx" set "CRX=%HERE%just-text.crx"
if not defined CRX if exist "%HERE%..\just-text.crx" set "CRX=%HERE%..\just-text.crx"

set "SOGOU=C:\Program Files\Sogou\SogouExplorer\SogouExplorer.exe"
set "EDGE86=C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
set "EDGE64=C:\Program Files\Microsoft\Edge\Application\msedge.exe"
set "CHROME=C:\Program Files\Google\Chrome\Application\chrome.exe"

set "BROWSER="
set "EXTURL=chrome://extensions"
if exist "%SOGOU%" (
  set "BROWSER=%SOGOU%"
  set "EXTURL=sogou://extensions"
) else if exist "%EDGE86%" (
  set "BROWSER=%EDGE86%"
  set "EXTURL=edge://extensions"
) else if exist "%EDGE64%" (
  set "BROWSER=%EDGE64%"
  set "EXTURL=edge://extensions"
) else if exist "%CHROME%" (
  set "BROWSER=%CHROME%"
)

if not exist "%DIR%manifest.json" goto MISSING

powershell -NoProfile -Command "Set-Clipboard -Value '%DIR%'"
if defined BROWSER start "" "%BROWSER%" "%EXTURL%"
if defined CRX explorer /select,"%CRX%"

echo.
echo  ============================================================
echo   Just Text / 只要文字 - 安装助手
echo  ============================================================
echo   扩展目录："%DIR%"
echo   该路径已复制到剪贴板，可直接 Ctrl+V 粘贴。
echo.
echo   1. 在刚打开的扩展页，打开右上角「开发者模式」
echo   2. 点「加载已解压的扩展程序」
echo      在文件夹输入框按 Ctrl+V，回车，点「选择文件夹」
echo   3. 若已选中 just-text.crx，也可以直接拖进扩展页安装
echo   4. 点右上角拼图图标，把「只要文字」固定到工具栏
echo.
echo   搜狗浏览器：必须处于「高速模式」；若扩展变灰，
echo   到 选项 - 安全设置 里临时关闭「扩展防护」。
echo  ============================================================
echo.
pause
exit /b 0

:MISSING
echo.
echo  [错误] 没找到扩展目录：%DIR%
echo  请确认 install.bat 与 manifest.json 在同一个文件夹，
echo  或 install.bat 的旁边有 just-text 文件夹。
echo.
pause
exit /b 1
