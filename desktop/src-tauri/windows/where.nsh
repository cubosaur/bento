; "Where is your data?", the page before the folder: on this PC, or on a server of the person.
; The answer goes into first.txt next to the settings of Bento, and the first start of the app
; takes it from there (src/config.rs); without one the app asks itself. A PC whose Bento knows
; already (an update, an install over an old one) does not see the page.
;
; Tauri's script makes its pages itself. The page of the folder is a macro of the Modern UI: here
; it gets ours in front of it. What is in the macro is compiled where Tauri uses it, so BUNDLEID,
; $PassiveMode and $UpdateMode are known there.

Var bento.Where        ; "pc", "server", or "" (not asked)
Var bento.Address
Var bento.w.Pc         ; the two choices, their lines and the field
Var bento.w.PcText
Var bento.w.Server
Var bento.w.ServerText
Var bento.w.Address

!macroundef MUI_PAGE_DIRECTORY
!macro MUI_PAGE_DIRECTORY
  Page custom BentoWhere BentoWhereLeave
  !insertmacro BENTO_WHERE_FUNCTIONS
  !insertmacro BENTO_EARLIER_FUNCTIONS
  !insertmacro MUI_PAGE_INIT
  !insertmacro MUI_PAGEDECLARATION_DIRECTORY
!macroend

!macro BENTO_WHERE_FUNCTIONS

Function BentoWhere
  !ifndef BENTO_LOOK_TEST
    ${If} $PassiveMode = 1
    ${OrIf} $UpdateMode = 1
    ${OrIf} ${FileExists} "$APPDATA\${BUNDLEID}\config.json"
      Abort
    ${EndIf}
  !endif
  ${If} $bento.Where == ""
    StrCpy $bento.Where "pc"
    StrCpy $bento.Address "https://"
  ${EndIf}
  !insertmacro MUI_HEADER_TEXT "Where is your data?" " "
  nsDialogs::Create 1018
  Pop $R4
  ${NSD_CreateRadioButton} 0 0 100% 10u "On this PC"
  Pop $bento.w.Pc
  ${NSD_CreateLabel} 13u 11u -13u 10u "Works without an account and without internet."
  Pop $bento.w.PcText
  ${NSD_CreateRadioButton} 0 30u 100% 10u "On my own server"
  Pop $bento.w.Server
  ${NSD_CreateLabel} 13u 41u -13u 10u "Another PC with Bento, or a server you set up."
  Pop $bento.w.ServerText
  ${NSD_CreateText} 13u 57u 200u 13u $bento.Address
  Pop $bento.w.Address
  ${NSD_OnClick} $bento.w.Pc BentoWherePick
  ${NSD_OnClick} $bento.w.Server BentoWherePick
  ${NSD_OnChange} $bento.w.Address BentoWherePick
  ${If} $bento.Where == "server"
    ${NSD_Check} $bento.w.Server
  ${Else}
    ${NSD_Check} $bento.w.Pc
  ${EndIf}
  ${NSD_SetFocus} $bento.w.Pc
  ${If} $bento.On = 1
    !insertmacro BentoColor $bento.w.PcText Dim Bg
    !insertmacro BentoColor $bento.w.ServerText Dim Bg
  ${EndIf}
  Call BentoWhereState
  nsDialogs::Show
FunctionEnd

Function BentoWherePick
  Pop $R0
  Call BentoWhereState
FunctionEnd

; The field shows for a server only, and Next waits for an address.
Function BentoWhereState
  ${NSD_GetState} $bento.w.Server $R0
  ${NSD_GetText} $bento.w.Address $bento.Address
  ${If} $R0 = ${BST_CHECKED}
    StrCpy $bento.Where "server"
    ShowWindow $bento.w.Address ${SW_SHOW}
  ${Else}
    StrCpy $bento.Where "pc"
    ShowWindow $bento.w.Address ${SW_HIDE}
  ${EndIf}
  StrCpy $R1 1
  ${If} $bento.Where == "server"
    ${If} $bento.Address == ""
    ${OrIf} $bento.Address == "https://"
      StrCpy $R1 0
    ${EndIf}
  ${EndIf}
  EnableWindow $mui.Button.Next $R1
FunctionEnd

Function BentoWhereLeave
  Call BentoWhereState
FunctionEnd

!macroend

; Once Bento is installed.
!macro BentoWhereKeep
  ${If} $bento.Where != ""
    CreateDirectory "$APPDATA\${BUNDLEID}"
    ClearErrors
    FileOpen $R0 "$APPDATA\${BUNDLEID}\first.txt" w
    ${IfNot} ${Errors}
      ${If} $bento.Where == "server"
        FileWrite $R0 $bento.Address
      ${Else}
        FileWrite $R0 "pc"
      ${EndIf}
      FileClose $R0
    ${EndIf}
  ${EndIf}
!macroend
