; "Add Bento to the taskbar" on the last page. Windows lets no installer do that: only the app
; itself may ask, while its window is in front, and Windows then asks the person. So a tick leaves
; a note next to the settings of Bento (taskbar.txt), and Bento asks at its next start
; (src/taskbar.rs). The box is there only where Windows takes that question from any app: from
; Windows 11 24H2 on, unless it still wants a token of Microsoft for it (the key below).
;
; The last page is a macro of the Modern UI: here it gets a box of ours under its two. What is in
; the macro is compiled where Tauri uses it, so BUNDLEID is known there.

!include WinVer.nsh

Var bento.w.Taskbar    ; the box, or "" where it cannot be offered

!define BENTO_TASKBAR_KEY "SOFTWARE\Microsoft\Windows\CurrentVersion\AppModel\LimitedAccessFeatures\com.microsoft.windows.taskbar.pin"
!define BENTO_TASKBAR_VALUE "4096B239A7295B635C090E647E867B5707DA6AB6CB78340B01FE4E0C8F4953D4"

!macroundef MUI_PAGE_FINISH
!macro MUI_PAGE_FINISH
  !define MUI_PAGE_CUSTOMFUNCTION_SHOW BentoTaskbarShow
  !define MUI_PAGE_CUSTOMFUNCTION_LEAVE BentoTaskbarLeave
  !insertmacro BENTO_TASKBAR_FUNCTIONS
  !insertmacro MUI_PAGE_INIT
  !insertmacro MUI_PAGEDECLARATION_FINISH
!macroend

!macro BENTO_TASKBAR_FUNCTIONS

Function BentoTaskbarShow
  StrCpy $bento.w.Taskbar ""
  !ifndef BENTO_LOOK_TEST
    ${IfNot} ${AtLeastBuild} 26100
      Return
    ${EndIf}
    ClearErrors
    ReadRegDWORD $R0 HKLM "${BENTO_TASKBAR_KEY}" "${BENTO_TASKBAR_VALUE}"
    ${IfNot} ${Errors}
    ${AndIf} $R0 <> 0
      Return
    ${EndIf}
  !endif
  ${NSD_CreateCheckbox} 120u 130u 195u 10u "Add Bento to the taskbar"
  Pop $bento.w.Taskbar
FunctionEnd

; (Before the last page starts Bento.)
Function BentoTaskbarLeave
  !ifndef BENTO_LOOK_TEST
    Delete "$APPDATA\${BUNDLEID}\taskbar.txt"
    ${If} $bento.w.Taskbar != ""
      ${NSD_GetState} $bento.w.Taskbar $R0
      ${If} $R0 = ${BST_CHECKED}
        CreateDirectory "$APPDATA\${BUNDLEID}"
        ClearErrors
        FileOpen $R0 "$APPDATA\${BUNDLEID}\taskbar.txt" w
        ${IfNot} ${Errors}
          FileWrite $R0 "ask"
          FileClose $R0
        ${EndIf}
      ${EndIf}
    ${EndIf}
  !endif
FunctionEnd

!macroend

; A shortcut that was there before keeps the id of the Bento that made it, and Windows would take
; this one for another app: no place on the taskbar and no notifications. It gets the id of this one.
!macro BentoShortcutId file
  ${If} ${FileExists} "${file}"
    !insertmacro IsShortcutTarget "${file}" "$INSTDIR\${MAINBINARYNAME}.exe"
    Pop $0
    ${If} $0 = 1
      !insertmacro SetLnkAppUserModelId "${file}"
    ${EndIf}
  ${EndIf}
!macroend
