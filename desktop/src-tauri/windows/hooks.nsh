; Bento installer hooks (tauri.conf.json: bundle.windows.nsis.installerHooks).

; The look of the installer and its words (1.65): look.nsh.
!include "${__FILEDIR__}\look.nsh"
; An earlier Bento of another publisher: its folder.
!include "${__FILEDIR__}\earlier.nsh"
; The page "Where is your data?".
!include "${__FILEDIR__}\where.nsh"
; "Add Bento to the taskbar" on the last page.
!include "${__FILEDIR__}\taskbar.nsh"

!macro NSIS_HOOK_POSTINSTALL
  !insertmacro BentoWhereKeep
  ${If} $UpdateMode <> 1
    !insertmacro BentoShortcutId "$SMPROGRAMS\${PRODUCTNAME}.lnk"
    !insertmacro BentoShortcutId "$DESKTOP\${PRODUCTNAME}.lnk"
  ${EndIf}
  ; All is installed: on to the last page, without the page that only says so (1.65). An install
  ; that stops shows why and stays. (Next was hidden while the files were copied: look.nsh.)
  ShowWindow $mui.Button.Next ${SW_SHOW}
  SetAutoClose true
!macroend

; Remove closes by itself when all is gone (1.65).
!macro NSIS_HOOK_POSTUNINSTALL
  ShowWindow $mui.Button.Next ${SW_SHOW}
  SetAutoClose true
!macroend
