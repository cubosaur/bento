; An earlier Bento of another publisher.
;
; Tauri's script keeps the folder of Bento under the name of the publisher (MANUPRODUCTKEY), and
; "Remove it first" gives that folder to the old uninstaller. The name was another one before 2.0,
; so nothing was found, the uninstaller got no folder and stopped ("Bento could not be removed").
; What Windows lists among the installed apps (UNINSTKEY) has no publisher in its name and knows
; the folder too: it is taken from there before the first page. It is also the folder the new
; Bento goes into, when nobody asked for another one.
;
; UNINSTKEY and MANUPRODUCTKEY are not known yet where Tauri includes hooks.nsh, so the function
; is a macro that the page of the folder puts in (where.nsh). look.nsh calls it.

!macro BENTO_EARLIER_FUNCTIONS

; Once, when the window is made.
Function BentoStart
  !ifndef BENTO_LOOK_TEST
    Call BentoEarlier
  !endif
  Call BentoLook
FunctionEnd

Function BentoEarlier
  Push $0
  Push $1
  ReadRegStr $0 SHCTX "${UNINSTKEY}" "InstallLocation"
  ; (it is kept in quotes)
  StrCpy $1 $0 1
  ${If} $1 == '"'
    StrCpy $0 $0 -1 1
  ${EndIf}
  ${If} $0 != ""
  ${AndIf} ${FileExists} "$0\uninstall.exe"
    ReadRegStr $1 SHCTX "${MANUPRODUCTKEY}" ""
    ${If} $0 != $1
      WriteRegStr SHCTX "${MANUPRODUCTKEY}" "" $0
      ${If} $INSTDIR == $1
      ${OrIf} $INSTDIR == "$LOCALAPPDATA\${PRODUCTNAME}"
        StrCpy $INSTDIR $0
      ${EndIf}
    ${EndIf}
  ${EndIf}
  Pop $1
  Pop $0
FunctionEnd

!macroend
