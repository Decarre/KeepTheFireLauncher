; KeepTheFireLauncher installer: no updater cache in LocalAppData.
Unicode true
; Easy++ can launch the game elevated in another desktop session.
RequestExecutionLevel highest
Name "KeepTheFireLauncher"
InstallDir "$EXEDIR\KeepTheFireLauncher"
InstallDirRegKey HKCU "Software\KeepTheFireLauncher" "InstallLocation"
!include "MUI2.nsh"
!include "LogicLib.nsh"
!include "x64.nsh"
!include "FileFunc.nsh"
!include "${BUILD_RESOURCES_DIR}\messages.nsh"
!define MUI_ABORTWARNING
!define MUI_FINISHPAGE_RUN "$INSTDIR\KeepTheFireLauncher.exe"
!insertmacro MUI_PAGE_WELCOME
!define MUI_PAGE_CUSTOMFUNCTION_LEAVE NormalizeInstallDirectory
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "SimpChinese"
!insertmacro MUI_LANGUAGE "English"

Function .onInit
  ${IfNot} ${RunningX64}
    MessageBox MB_OK|MB_ICONSTOP "KeepTheFireLauncher requires Windows x64."
    Abort
  ${EndIf}
FunctionEnd

Function NormalizeInstallDirectory
  trim_separator:
  StrCpy $1 "$INSTDIR" 1 -1
  StrLen $2 "$INSTDIR"
  ${If} $1 == "\"
  ${AndIf} $2 > 3
    StrCpy $INSTDIR "$INSTDIR" -1
    Goto trim_separator
  ${EndIf}
  ${GetFileName} "$INSTDIR" $0
  ${If} $0 != "KeepTheFireLauncher"
    StrCpy $INSTDIR "$INSTDIR\KeepTheFireLauncher"
  ${EndIf}
FunctionEnd

Section "KeepTheFireLauncher"
  ; Also normalize silent /D installs and previously remembered locations.
  Call NormalizeInstallDirectory
  CreateDirectory "$INSTDIR\data"
  ClearErrors
  FileOpen $0 "$INSTDIR\data\.install-write-test" w
  ${If} ${Errors}
    MessageBox MB_OK|MB_ICONSTOP "${EASY_WRITE_ERROR}$\r$\n$INSTDIR"
    Abort
  ${EndIf}
  FileClose $0
  Delete "$INSTDIR\data\.install-write-test"
  InitPluginsDir
  File /oname=$PLUGINSDIR\install-process.ps1 "${BUILD_RESOURCES_DIR}\install-process.ps1"
  File /oname=$PLUGINSDIR\install-files.txt "${PROJECT_DIR}\.cache\installer-manifests\${VERSION}.txt"
  DetailPrint "${EASY_CLOSE_STATUS}"
  nsExec::ExecToStack /TIMEOUT=45000 '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$PLUGINSDIR\install-process.ps1" -InstallDirectory "$INSTDIR" -Manifest "$PLUGINSDIR\install-files.txt" -Mode Close'
  Pop $0
  Pop $1
  ${If} $0 != "0"
    MessageBox MB_OK|MB_ICONSTOP "${EASY_CLOSE_ERROR}$\r$\n$1"
    SetErrorLevel 1
    Abort
  ${EndIf}
  SetOutPath "$INSTDIR"
  SetCompress off
  File /oname=$PLUGINSDIR\KeepTheFireLauncher.7z "${APP_64}"
  Nsis7z::Extract "$PLUGINSDIR\KeepTheFireLauncher.7z"
  Delete "$PLUGINSDIR\KeepTheFireLauncher.7z"
  DetailPrint "${EASY_VERIFY_STATUS}"
  nsExec::ExecToStack /TIMEOUT=60000 '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$PLUGINSDIR\install-process.ps1" -InstallDirectory "$INSTDIR" -Manifest "$PLUGINSDIR\install-files.txt" -Mode Verify'
  Pop $0
  Pop $1
  ${If} $0 != "0"
    MessageBox MB_OK|MB_ICONSTOP "${EASY_VERIFY_ERROR}$\r$\n$1"
    SetErrorLevel 1
    Abort
  ${EndIf}
  WriteUninstaller "$INSTDIR\Uninstall KeepTheFireLauncher.exe"
  WriteRegStr HKCU "Software\KeepTheFireLauncher" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\KeepTheFireLauncher" "DisplayName" "KeepTheFireLauncher"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\KeepTheFireLauncher" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\KeepTheFireLauncher" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\KeepTheFireLauncher" "DisplayIcon" "$INSTDIR\KeepTheFireLauncher.exe"
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\KeepTheFireLauncher" "UninstallString" '"$INSTDIR\Uninstall KeepTheFireLauncher.exe"'
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\KeepTheFireLauncher" "NoModify" 1
  WriteRegDWORD HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\KeepTheFireLauncher" "NoRepair" 1
  CreateShortcut "$DESKTOP\KeepTheFireLauncher.lnk" "$INSTDIR\KeepTheFireLauncher.exe" "" "$INSTDIR\resources\icons\KeepTheFireLauncher-app.ico" 0
  CreateShortcut "$SMPROGRAMS\KeepTheFireLauncher.lnk" "$INSTDIR\KeepTheFireLauncher.exe" "" "$INSTDIR\resources\icons\KeepTheFireLauncher-app.ico" 0
SectionEnd

Section "Uninstall"
  ; Only remove the known runtime files. data is never included in these patterns.
  Delete "$INSTDIR\KeepTheFireLauncher.exe"
  Delete "$INSTDIR\Uninstall KeepTheFireLauncher.exe"
  Delete "$INSTDIR\*.dll"
  Delete "$INSTDIR\*.pak"
  Delete "$INSTDIR\*.bin"
  Delete "$INSTDIR\*.dat"
  Delete "$INSTDIR\*.json"
  Delete "$INSTDIR\LICENSE*"
  Delete "$INSTDIR\version"
  RMDir /r "$INSTDIR\locales"
  RMDir /r "$INSTDIR\resources"
  RMDir /r "$INSTDIR\swiftshader"
  IfSilent keep_data
  MessageBox MB_YESNO|MB_DEFBUTTON2|MB_ICONQUESTION "${EASY_DELETE_DATA}" IDNO keep_data
  RMDir /r "$INSTDIR\data"
  keep_data:
  Delete "$DESKTOP\KeepTheFireLauncher.lnk"
  Delete "$SMPROGRAMS\KeepTheFireLauncher.lnk"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\KeepTheFireLauncher"
  DeleteRegKey HKCU "Software\KeepTheFireLauncher"
  RMDir "$INSTDIR"
SectionEnd
