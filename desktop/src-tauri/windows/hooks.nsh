; Bento installer hooks (tauri.conf.json: bundle.windows.nsis.installerHooks).

; The look of the installer and its words (1.65): look.nsh.
!include "${__FILEDIR__}\look.nsh"
; The page "Where is your data?".
!include "${__FILEDIR__}\where.nsh"

!macro NSIS_HOOK_POSTINSTALL
  !insertmacro BentoWhereKeep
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
