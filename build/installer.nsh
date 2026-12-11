; Nimbus's own steps in the Windows installer (electron-builder includes this file by itself).
;
; Nimbus is often still running when an update goes in: besides the window there are helpers that
; Antigravity and the scheduled runner start from the same folder. electron-builder's check misses them
; when there is exactly one (PowerShell 5.1 gives a single result no Count), the old uninstaller then
; finds files in use, and setup stops with "Failed to uninstall old application files: 2".
;
; So setup closes everything that runs from Nimbus's folder, moves Nimbus.exe aside so nothing can start
; it again meanwhile, and puts the new files over the old ones without the old version's uninstaller.

; $R8 = 10: something runs from Nimbus's folder; 11: nothing does; else: could not tell.
!macro nimbusLook CLOSE
  System::Call 'kernel32::SetEnvironmentVariable(t "NIMBUS_DIR", t "$INSTDIR")i'
  System::Call 'kernel32::SetEnvironmentVariable(t "NIMBUS_CLOSE", t "${CLOSE}")i'
  nsExec::Exec `"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -Command "$$d = $$env:NIMBUS_DIR + [char]92; $$p = @(Get-CimInstance Win32_Process | Where-Object { $$_.ExecutablePath -and $$_.ExecutablePath.StartsWith($$d, 'OrdinalIgnoreCase') -and $$_.Name -notlike '*ninstall*' }); if ($$env:NIMBUS_CLOSE -eq '1') { $$p | ForEach-Object { Stop-Process -Id $$_.ProcessId -Force -ErrorAction SilentlyContinue } }; if ($$p.Count) { exit 10 } else { exit 11 }"`
  Pop $R8
!macroend

!macro nimbusCloseAll
  StrCpy $R9 0
  ${Do}
    !insertmacro nimbusLook 1
    ${If} $R8 != 10
    ${AndIf} $R8 != 11
      ; No PowerShell here: by name instead
      nsExec::Exec `"$SYSDIR\taskkill.exe" /F /IM "${APP_EXECUTABLE_FILENAME}"`
      Pop $R8
    ${EndIf}
    ${If} $R8 == 11
    ${OrIf} $R8 == 128
      ${ExitDo}
    ${EndIf}
    Sleep 500
    IntOp $R9 $R9 + 1
  ${LoopUntil} $R9 >= 15
!macroend

; With Nimbus.exe out of the way nothing can start Nimbus until the new one is in place.
!macro nimbusMakeWay
  !insertmacro nimbusCloseAll
  ${If} ${FileExists} "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
    Delete "$INSTDIR\${APP_EXECUTABLE_FILENAME}.old"
    Rename "$INSTDIR\${APP_EXECUTABLE_FILENAME}" "$INSTDIR\${APP_EXECUTABLE_FILENAME}.old"
    !insertmacro nimbusCloseAll
    Delete "$INSTDIR\${APP_EXECUTABLE_FILENAME}.old"
    ; Files the new version no longer has
    RMDir /r "$INSTDIR\resources\app"
  ${EndIf}
  ClearErrors
!macroend

!macro customCheckAppRunning
  !ifdef BUILD_UNINSTALLER
    !insertmacro nimbusCloseAll
  !else
    !insertmacro nimbusLook 0
    ${If} $R8 == 10
      ${If} ${Silent}
        ; An update started by Nimbus itself, which is on its way out
        StrCpy $R9 0
        ${DoWhile} $R8 == 10
          ${If} $R9 >= 8
            ${ExitDo}
          ${EndIf}
          Sleep 500
          !insertmacro nimbusLook 0
          IntOp $R9 $R9 + 1
        ${Loop}
      ${ElseIf} ${Cmd} `MessageBox MB_OKCANCEL|MB_ICONEXCLAMATION "$(appRunning)" /SD IDOK IDCANCEL`
        Quit
      ${EndIf}
    ${EndIf}
    ReadRegStr $R7 SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" InstallLocation
    ${If} $R7 == $INSTDIR
      !insertmacro nimbusMakeWay
      ; Same folder: no need for the old uninstaller. Setup writes this again at the end
      DeleteRegValue SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" UninstallString
      !ifdef UNINSTALL_REGISTRY_KEY_2
        DeleteRegValue SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY_2}" UninstallString
      !endif
    ${Else}
      !insertmacro nimbusCloseAll
    ${EndIf}
    ClearErrors
  !endif
!macroend

; The old uninstaller ran after all and could not finish: go on and put the new files over the old ones.
!macro customUnInstallCheck
  ${If} ${Errors}
  ${OrIf} $R0 != 0
    !insertmacro nimbusMakeWay
  ${EndIf}
  ClearErrors
!macroend
!macro customUnInstallCheckCurrentUser
  ClearErrors
!macroend
