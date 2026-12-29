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
; When CLOSE=1, kills matching processes (including external node.exe MCP helpers running scripts from $INSTDIR)
; and waits briefly in the same PowerShell run so we never cold-start a second powershell.exe.
!macro nimbusLook CLOSE
  System::Call 'kernel32::SetEnvironmentVariable(t "NIMBUS_DIR", t "$INSTDIR")i'
  System::Call 'kernel32::SetEnvironmentVariable(t "NIMBUS_CLOSE", t "${CLOSE}")i'
  nsExec::Exec `"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy Bypass -Command "$$d = $$env:NIMBUS_DIR + [char]92; $$q = { @(Get-CimInstance Win32_Process | Where-Object { $$_.Name -notlike '*ninstall*' -and $$_.Name -notlike 'Nimbus-win-*' -and (($$_.ExecutablePath -and $$_.ExecutablePath.StartsWith($$d, 'OrdinalIgnoreCase')) -or ($$_.Name -eq 'node.exe' -and $$_.CommandLine -and $$_.CommandLine.IndexOf($$d, [System.StringComparison]::OrdinalIgnoreCase) -ge 0)) }) }; $$p = & $$q; if ($$env:NIMBUS_CLOSE -eq '1' -and $$p.Count) { $$p | ForEach-Object { Stop-Process -Id $$_.ProcessId -Force -ErrorAction SilentlyContinue }; for ($$i = 0; $$i -lt 10; $$i++) { Start-Sleep -Milliseconds 150; $$p = & $$q; if (-not $$p.Count) { break } } }; if ($$p.Count) { exit 10 } else { exit 11 }"`
  Pop $R8
!macroend

!macro nimbusCloseAll
  ; Fast native kill first (~150 ms): closes Nimbus.exe and ELECTRON_RUN_AS_NODE helpers.
  ; NEVER pass /T: the installer and the PowerShell relaunch watchdog are child processes of the
  ; quitting Nimbus.exe, so /T would kill the relauncher (and can kill the installer itself).
  nsExec::Exec `"$SYSDIR\taskkill.exe" /F /IM "${APP_EXECUTABLE_FILENAME}"`
  Pop $R8
  ; Catch any other executable or node.exe MCP helper still running from $INSTDIR.
  StrCpy $R9 0
  ${Do}
    !insertmacro nimbusLook 1
    ${If} $R8 != 10
    ${AndIf} $R8 != 11
      nsExec::Exec `"$SYSDIR\taskkill.exe" /F /IM "${APP_EXECUTABLE_FILENAME}"`
      Pop $R8
    ${EndIf}
    ${If} $R8 == 11
    ${OrIf} $R8 == 128
      ${ExitDo}
    ${EndIf}
    Sleep 300
    IntOp $R9 $R9 + 1
  ${LoopUntil} $R9 >= 8
!macroend

!macro nimbusMarkUpdating
  CreateDirectory "$INSTDIR"
  FileOpen $R6 "$INSTDIR\.updating" w
  ${If} $R6 != ""
    FileWrite $R6 "updating"
    FileClose $R6
  ${EndIf}
!macroend

; With Nimbus.exe out of the way nothing can start Nimbus until the new one is in place.
; Fast path: native taskkill (no /T) + immediate Rename/Delete skips PowerShell WMI cold-start (~0.5-5s saved)
; whenever no other executable is holding a lock.
!macro nimbusMakeWay
  !insertmacro nimbusMarkUpdating
  nsExec::Exec `"$SYSDIR\taskkill.exe" /F /IM "${APP_EXECUTABLE_FILENAME}"`
  Pop $R8
  ${If} ${FileExists} "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
    Delete "$INSTDIR\${APP_EXECUTABLE_FILENAME}.old"
    ClearErrors
    Rename "$INSTDIR\${APP_EXECUTABLE_FILENAME}" "$INSTDIR\${APP_EXECUTABLE_FILENAME}.old"
    ${If} ${Errors}
      ; Something still held Nimbus.exe: fall back to full PowerShell WMI sweep.
      !insertmacro nimbusCloseAll
      ClearErrors
      Rename "$INSTDIR\${APP_EXECUTABLE_FILENAME}" "$INSTDIR\${APP_EXECUTABLE_FILENAME}.old"
    ${EndIf}
    ClearErrors
    Delete "$INSTDIR\${APP_EXECUTABLE_FILENAME}.old"
    ${If} ${Errors}
      !insertmacro nimbusCloseAll
      Delete "$INSTDIR\${APP_EXECUTABLE_FILENAME}.old"
    ${EndIf}
    ; Remove old app files; if a helper (e.g. node.exe MCP server) held a lock, sweep once and retry.
    ClearErrors
    RMDir /r "$INSTDIR\resources\app"
    ${If} ${FileExists} "$INSTDIR\resources\app\package.json"
      !insertmacro nimbusCloseAll
      RMDir /r "$INSTDIR\resources\app"
    ${EndIf}
  ${EndIf}
  ClearErrors
!macroend

!macro customCheckAppRunning
  !ifdef BUILD_UNINSTALLER
    !insertmacro nimbusCloseAll
  !else
    ${If} ${Silent}
      ; An update started by Nimbus itself: it already saved and called app.exit(0).
      ; Give the exiting process a brief beat, then close anything left directly without an extra PowerShell probe.
      Sleep 350
    ${Else}
      !insertmacro nimbusLook 0
      ${If} $R8 == 10
        ${If} ${Cmd} `MessageBox MB_OKCANCEL|MB_ICONEXCLAMATION "$(appRunning)" /SD IDOK IDCANCEL`
          Quit
        ${EndIf}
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

; Clear the update-lock sentinel only after all application files (including node_modules) are in place.
!macro customInstall
  Delete "$INSTDIR\.updating"
  ClearErrors
!macroend
!macro customUnInstallCheckCurrentUser
  ClearErrors
!macroend
