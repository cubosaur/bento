; Bento's look for the installer and for Remove (1.65:
; dark as the app, light as the light look, as Windows is set).
;
; hooks.nsh includes this file, and Tauri includes hooks.nsh before it sets up the pages of the
; Modern UI of NSIS. So all of it is done from here, without a copy of Tauri's installer script:
;   - the words: a define with the name of a text of the Modern UI replaces that text
;     (LangFile.nsh), and windows/English.nsh has Tauri's own texts and those of NSIS;
;   - the look: the Modern UI calls BentoLook once when the window is made, and BentoShow each
;     time a page shows (its macro MUI_PAGE_FUNCTION_CUSTOM is replaced below, and so is
;     NSD_SetFocus, which Tauri's own page "already installed" calls before it shows).
; Colours cannot be set from a variable in NSIS (SetCtlColors takes them when the script is
; compiled), so every colour is written twice: BentoColor picks the one of the look.
;
; What Windows still draws: the buttons and the boxes to tick (in its dark style when dark), with
; its accent colour. A tick or a round choice cannot have light text, so in the dark look its
; text is a label of its own on top of it (BentoCheck); a click on the label goes through to it.
;
; When Tauri or NSIS changes its script: build, and look at every page in both looks
; (scripts/installer-look.mjs builds a test installer that installs nothing).

!ifndef BENTO_LOOK
!define BENTO_LOOK

!define BENTO_ART "${__FILEDIR__}\art"

SetFont "Segoe UI" 9
; A plain bar that can take a colour (the bar of the loading screen).
InstProgressFlags smooth

; ---------- the pictures (the Modern UI wants them when it compiles; BentoLook sets ours) ----------
!define MUI_HEADERIMAGE
!define MUI_HEADERIMAGE_RIGHT
!define MUI_HEADERIMAGE_BITMAP "${BENTO_ART}\head-dark.bmp"
!define MUI_WELCOMEFINISHPAGE_BITMAP "${BENTO_ART}\side-dark.bmp"
; Remove has Bento's icon too (until 1.65 the one of NSIS).
!define MUI_UNICON "${__FILEDIR__}\..\icons\icon.ico"
; The size of the pictures as they are drawn (art/make.ps1: three times 164 x 364 and 150 x 57).
!define BENTO_SIDE_W 492
!define BENTO_SIDE_H 1092
!define BENTO_HEAD_W 450
!define BENTO_HEAD_H 171

; ---------- the words of the pages (short, no text that explains) ----------
!define MUI_TEXT_WELCOME_INFO_TITLE "Welcome to Bento"
!define MUI_TEXT_WELCOME_INFO_TEXT "Bento will be installed on this PC."
!define MUI_TEXT_DIRECTORY_TITLE "Where to install Bento"
!define MUI_TEXT_DIRECTORY_SUBTITLE " "
!define MUI_TEXT_INSTALLING_TITLE "Installing Bento"
!define MUI_TEXT_INSTALLING_SUBTITLE " "
!define MUI_TEXT_FINISH_TITLE "Bento is installed"
!define MUI_TEXT_FINISH_SUBTITLE " "
!define MUI_TEXT_ABORT_TITLE "Bento was not installed"
!define MUI_TEXT_ABORT_SUBTITLE " "
!define MUI_TEXT_FINISH_INFO_TITLE "Bento is ready"
!define MUI_TEXT_FINISH_INFO_TEXT " "
!define MUI_TEXT_FINISH_RUN "&Launch Bento"
!define MUI_UNTEXT_CONFIRM_TITLE "Remove Bento"
!define MUI_UNTEXT_CONFIRM_SUBTITLE " "
!define MUI_UNTEXT_UNINSTALLING_TITLE "Removing Bento"
!define MUI_UNTEXT_UNINSTALLING_SUBTITLE " "
!define MUI_UNTEXT_FINISH_TITLE "Bento is removed"
!define MUI_UNTEXT_FINISH_SUBTITLE " "
!define MUI_UNTEXT_ABORT_TITLE "Bento was not removed"
!define MUI_UNTEXT_ABORT_SUBTITLE " "
!define MUI_DIRECTORYPAGE_TEXT_TOP "Folder"
!define MUI_UNCONFIRMPAGE_TEXT_TOP " "
!define MUI_UNCONFIRMPAGE_TEXT_LOCATION "From"

; ---------- the colours of the two looks (src/styles/app.css) ----------
!define BENTO_D_ ""
!define BENTO_D_Bg 1c1c1c
!define BENTO_D_Head 222222
!define BENTO_D_Low 1b1b1b
!define BENTO_D_Fg dedede
!define BENTO_D_Dim 969696
!define BENTO_D_Field 262626
!define BENTO_D_Line 2f2f2f
!define BENTO_L_ ""
!define BENTO_L_Bg faf9f5
!define BENTO_L_Head ffffff
!define BENTO_L_Low f3f1ea
!define BENTO_L_Fg 141413
!define BENTO_L_Dim 73726c
!define BENTO_L_Field ffffff
!define BENTO_L_Line e0ded6

Var bento.On          ; 1: the look is set (not in the high contrast of Windows)
Var bento.Dark        ; 1: the apps of Windows are dark
Var bento.c.Bg        ; colours as numbers (0x00bbggrr), for the controls that take a message
Var bento.c.Fg
Var bento.c.Track
Var bento.Title.Font  ; the title of the first and the last page
Var bento.Head.Font   ; the title in the head of the other pages
Var bento.Head.Y      ; where that title stands when a line is under it

; The text and the ground of a control. FG, BG: Fg, Dim, Bg, Head, Low, Field, Line, or "" (as it is).
!macro BentoColor HWND FG BG
  ${If} $bento.Dark = 1
    SetCtlColors ${HWND} "${BENTO_D_${FG}}" "${BENTO_D_${BG}}"
  ${Else}
    SetCtlColors ${HWND} "${BENTO_L_${FG}}" "${BENTO_L_${BG}}"
  ${EndIf}
!macroend

; A line of the window: a plain strip in the colour of the lines, not the etched line of Windows.
!macro BentoLine HWND
  System::Call 'user32::GetWindowLong(p ${HWND}, i -16) i .r0'
  IntOp $0 $0 & 0xFFFFFFE0
  System::Call 'user32::SetWindowLong(p ${HWND}, i -16, i r0)'
  ; (no edge of Windows around it: WS_EX_STATICEDGE, WS_EX_CLIENTEDGE)
  System::Call 'user32::GetWindowLong(p ${HWND}, i -20) i .r0'
  IntOp $0 $0 & 0xFFFDFDFF
  System::Call 'user32::SetWindowLong(p ${HWND}, i -20, i r0)'
  System::Call 'user32::SetWindowPos(p ${HWND}, p 0, i 0, i 0, i 0, i 0, i 0x37)'
  !insertmacro BentoColor ${HWND} "" Line
!macroend

; The dark style of Windows for a button, a box to tick, a list (Windows 10 of October 2018 and later).
!macro BentoDark HWND
  ${If} $bento.Dark = 1
    System::Call 'uxtheme::SetWindowTheme(p ${HWND}, w "DarkMode_Explorer", p 0)'
  ${EndIf}
!macroend

!macro BentoSave
  Push $0
  Push $1
  Push $2
  Push $3
  Push $4
  Push $5
  Push $6
  Push $7
  Push $8
  Push $9
  Push $R0
  Push $R1
  Push $R2
  Push $R3
  Push $R4
  Push $R5
  Push $R6
  Push $R7
  Push $R8
  Push $R9
!macroend
!macro BentoRestore
  Pop $R9
  Pop $R8
  Pop $R7
  Pop $R6
  Pop $R5
  Pop $R4
  Pop $R3
  Pop $R2
  Pop $R1
  Pop $R0
  Pop $9
  Pop $8
  Pop $7
  Pop $6
  Pop $5
  Pop $4
  Pop $3
  Pop $2
  Pop $1
  Pop $0
!macroend

!macro BentoCallShow
  !ifdef __UNINSTALL__
    Call un.BentoShow
  !else
    Call BentoShow
  !endif
!macroend

; ---------- where the look gets in ----------
; (BentoStart, in earlier.nsh, looks for an earlier Bento and calls BentoLook.)
!define MUI_CUSTOMFUNCTION_GUIINIT BentoStart
!define MUI_CUSTOMFUNCTION_UNGUIINIT un.BentoLook

; Each page of the Modern UI calls this with SHOW when its controls are there: our look follows.
!macroundef MUI_PAGE_FUNCTION_CUSTOM
!macro MUI_PAGE_FUNCTION_CUSTOM TYPE
  !ifdef MUI_PAGE_CUSTOMFUNCTION_${TYPE}
    Call "${MUI_PAGE_CUSTOMFUNCTION_${TYPE}}"
    !undef MUI_PAGE_CUSTOMFUNCTION_${TYPE}
  !endif
  !if "${TYPE}" == "SHOW"
    !insertmacro BentoCallShow
  !endif
!macroend

; Tauri's page "already installed" is not one of the Modern UI: the last thing it does before it
; shows is to set the focus.
!undef NSD_SetFocus
!define NSD_SetFocus `!insertmacro BentoSetFocus `
!macro BentoSetFocus HWND
  System::Call "user32::SetFocus(p${HWND})"
  !insertmacro BentoCallShow
!macroend

!macro BENTO_FUNCTIONS un

; A picture for a control, made as wide as the control with a soft resize (the pictures are
; drawn three times as large as at 100%). The shape of a control is not the same at each scaling
; of Windows, and the picture keeps its own: it stands in the middle of the height, what is too
; high is cut off at the top and the bottom, and what is left free gets the colour of its corner.
; $R1 the control, $R2 the file, $R3 x $R4 its size.
Function ${un}BentoPicture
  !insertmacro BentoSave
  System::Call '*(i, i, i, i) p .r5'
  System::Call 'user32::GetClientRect(p $R1, p r5)'
  System::Call '*$5(i, i, i .r6, i .r7)'
  System::Free $5
  ${If} $6 > 0
  ${AndIf} $7 > 0
    System::Call 'user32::LoadImage(p 0, t "$R2", i 0, i 0, i 0, i 0x10) p .r2'
    ${If} $2 <> 0
      System::Call 'user32::GetDC(p $R1) p .r3'
      System::Call 'gdi32::CreateCompatibleDC(p r3) p .r4'
      System::Call 'gdi32::CreateCompatibleDC(p r3) p .r5'
      System::Call 'gdi32::CreateCompatibleBitmap(p r3, i r6, i r7) p .r8'
      System::Call 'gdi32::SelectObject(p r4, p r2) p .r9'
      System::Call 'gdi32::SelectObject(p r5, p r8) p .r0'
      System::Call 'gdi32::StretchBlt(p r5, i 0, i 0, i r6, i r7, p r4, i 0, i 0, i 1, i 1, i 0x00CC0020)'
      ; $R5: the height of the picture, $R6: where it starts
      IntOp $R5 $6 * $R4
      IntOp $R5 $R5 / $R3
      IntOp $R6 $7 - $R5
      IntOp $R6 $R6 / 2
      ; HALFTONE: the soft resize
      System::Call 'gdi32::SetStretchBltMode(p r5, i 4)'
      System::Call 'gdi32::SetBrushOrgEx(p r5, i 0, i 0, p 0)'
      System::Call 'gdi32::StretchBlt(p r5, i 0, i $R6, i r6, i $R5, p r4, i 0, i 0, i $R3, i $R4, i 0x00CC0020)'
      System::Call 'gdi32::SelectObject(p r4, p r9)'
      System::Call 'gdi32::SelectObject(p r5, p r0)'
      System::Call 'gdi32::DeleteDC(p r4)'
      System::Call 'gdi32::DeleteDC(p r5)'
      System::Call 'user32::ReleaseDC(p $R1, p r3)'
      System::Call 'gdi32::DeleteObject(p r2)'
      ; STM_SETIMAGE, IMAGE_BITMAP
      SendMessage $R1 0x0172 0 $8
    ${EndIf}
  ${EndIf}
  !insertmacro BentoRestore
FunctionEnd

; Move a control up or down. $R1 the control, $R2 its parent, $R3 by how many pixels.
Function ${un}BentoShift
  !insertmacro BentoSave
  ${If} $R1 <> 0
    System::Call '*(i, i, i, i) p .r5'
    System::Call 'user32::GetWindowRect(p $R1, p r5)'
    System::Call 'user32::MapWindowPoints(p 0, p $R2, p r5, i 2)'
    System::Call '*$5(i .r6, i .r7, i, i)'
    System::Free $5
    IntOp $7 $7 + $R3
    System::Call 'user32::SetWindowPos(p $R1, p 0, i r6, i r7, i 0, i 0, i 0x15)'
  ${EndIf}
  !insertmacro BentoRestore
FunctionEnd

; A box to tick or a round choice in the dark look: Windows draws its text dark whatever colour
; is set. So its text becomes a label on top of it, in our colour. The label lets a click
; through (a text of Windows without "notify" does), so a click on the words still ticks the box.
; $R1 the box, $R2 its parent.
Function ${un}BentoCheck
  !insertmacro BentoSave
  System::Call 'user32::GetProp(p $R1, t "bento") p .r0'
  ${If} $0 = 0
    System::Call 'user32::SetProp(p $R1, t "bento", p 1)'
    System::Call 'user32::GetWindowText(p $R1, t .r4, i 1024)'
    ${If} $4 != ""
      System::Call '*(i, i, i, i) p .r5'
      System::Call 'user32::GetWindowRect(p $R1, p r5)'
      System::Call 'user32::MapWindowPoints(p 0, p $R2, p r5, i 2)'
      System::Call '*$5(i .r6, i .r7, i .r8, i .r9)'
      System::Free $5
      ; the width of the box and the room after it: 20 pixels at 100%
      System::Call 'user32::GetDpiForWindow(p $R1) i .r5'
      ${If} $5 < 96
        StrCpy $5 96
      ${EndIf}
      IntOp $5 $5 * 20
      IntOp $5 $5 / 96
      SendMessage $R1 ${WM_SETTEXT} 0 "STR:"
      ; (WS_CLIPSIBLINGS: the box never paints over its label)
      System::Call 'user32::GetWindowLong(p $R1, i -16) i .r3'
      IntOp $3 $3 | 0x04000000
      System::Call 'user32::SetWindowLong(p $R1, i -16, i r3)'
      IntOp $6 $6 + $5
      IntOp $8 $8 - $6
      IntOp $9 $9 - $7
      ; WS_CHILD | WS_VISIBLE | SS_CENTERIMAGE (one line, in the middle of its height)
      System::Call 'user32::CreateWindowEx(i 0, w "STATIC", w "$4", i 0x50000200, i r6, i r7, i r8, i r9, p $R2, p 0, p 0, p 0) p .r5'
      System::Call 'user32::SetProp(p r5, t "bento", p 2)'
      SendMessage $R1 ${WM_GETFONT} 0 0 $3
      SendMessage $5 ${WM_SETFONT} $3 1
      !insertmacro BentoColor $5 Fg Bg
      ; on top of the box (SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE)
      System::Call 'user32::SetWindowPos(p r5, p 0, i 0, i 0, i 0, i 0, i 0x13)'
    ${EndIf}
    System::Call 'uxtheme::SetWindowTheme(p $R1, w "DarkMode_Explorer", p 0)'
  ${EndIf}
  !insertmacro BentoRestore
FunctionEnd

; The title in the head of a page: in the middle of the head when no line stands under it.
Function ${un}BentoHead
  !insertmacro BentoSave
  ; (A page without a line under its title has " " there: an empty text is "not set" for NSIS.)
  System::Call 'user32::GetWindowText(p $mui.Header.SubText, t .r0, i 256)'
  ${If} $0 == " "
    StrCpy $0 ""
  ${EndIf}
  System::Call '*(i, i, i, i) p .r5'
  System::Call 'user32::GetClientRect(p $mui.Header.Background, p r5)'
  System::Call '*$5(i, i, i, i .r1)'
  System::Call 'user32::GetWindowRect(p $mui.Header.Text, p r5)'
  System::Call 'user32::MapWindowPoints(p 0, p $HWNDPARENT, p r5, i 2)'
  System::Call '*$5(i .r6, i .r7, i, i .r9)'
  System::Free $5
  ${If} $bento.Head.Y == ""
    StrCpy $bento.Head.Y $7
  ${EndIf}
  IntOp $9 $9 - $7
  ${If} $0 == ""
    IntOp $7 $1 - $9
    IntOp $7 $7 / 2
    ShowWindow $mui.Header.SubText ${SW_HIDE}
  ${Else}
    StrCpy $7 $bento.Head.Y
    ShowWindow $mui.Header.SubText ${SW_SHOW}
  ${EndIf}
  System::Call 'user32::SetWindowPos(p $mui.Header.Text, p 0, i r6, i r7, i 0, i 0, i 0x15)'
  !insertmacro BentoRestore
FunctionEnd

; Once, when the window is made: which look, the title bar, the window around the pages.
Function ${un}BentoLook
  StrCpy $bento.On 0
  ; The high contrast of Windows keeps its own colours.
  ${If} ${IsHighContrastModeActive}
    Return
  ${EndIf}
  !insertmacro BentoSave
  StrCpy $bento.On 1

  ; Dark or light as the apps of Windows (the loading screen of the app does the same).
  StrCpy $bento.Dark 0
  ClearErrors
  ReadRegDWORD $0 HKCU "Software\Microsoft\Windows\CurrentVersion\Themes\Personalize" "AppsUseLightTheme"
  ${IfNot} ${Errors}
  ${AndIf} $0 = 0
    StrCpy $bento.Dark 1
  ${EndIf}
  ; For a test: /LOOK=dark or /LOOK=light.
  ClearErrors
  ${GetOptions} $CMDLINE "/LOOK=" $0
  ${IfNot} ${Errors}
    ${If} $0 == "dark"
      StrCpy $bento.Dark 1
    ${ElseIf} $0 == "light"
      StrCpy $bento.Dark 0
    ${EndIf}
  ${EndIf}

  ${If} $bento.Dark = 1
    StrCpy $bento.c.Bg 0x001c1c1c
    StrCpy $bento.c.Fg 0x00dedede
    StrCpy $bento.c.Track 0x002e2e2e
    StrCpy $1 0x001b1b1b
  ${Else}
    StrCpy $bento.c.Bg 0x00f5f9fa
    StrCpy $bento.c.Fg 0x00131414
    StrCpy $bento.c.Track 0x00dce6e8
    StrCpy $1 0x00eaf1f3
  ${EndIf}

  ; The title bar: dark or light (20), and on Windows 11 in the colour of Bento's own bar (35).
  System::Call 'dwmapi::DwmSetWindowAttribute(p $HWNDPARENT, i 20, *i $bento.Dark, i 4)'
  System::Call 'dwmapi::DwmSetWindowAttribute(p $HWNDPARENT, i 35, *i r1, i 4)'

  ; The window around the pages (the ground of the page, so a page does not stand in it as a
  ; box), the head, the lines.
  !insertmacro BentoColor $HWNDPARENT "" Bg
  !insertmacro BentoColor $mui.Header.Background "" Head
  !insertmacro BentoColor $mui.Header.Text Fg Head
  !insertmacro BentoColor $mui.Header.SubText Dim Head
  CreateFont $bento.Head.Font "Segoe UI Semibold" 10 600
  SendMessage $mui.Header.Text ${WM_SETFONT} $bento.Head.Font 0
  CreateFont $bento.Title.Font "Segoe UI Semibold" 15 600
  ; (The name of the maker over the buttons is not shown.)
  !insertmacro BentoLine $mui.Line.Standard
  !insertmacro BentoLine $mui.Line.FullWindow
  ; (1036: the line under the head; the Modern UI has no name for it)
  GetDlgItem $2 $HWNDPARENT 1036
  !insertmacro BentoLine $2
  ShowWindow $mui.Branding.Background ${SW_HIDE}
  ShowWindow $mui.Branding.Text ${SW_HIDE}
  !insertmacro BentoDark $mui.Button.Next
  !insertmacro BentoDark $mui.Button.Back
  !insertmacro BentoDark $mui.Button.Cancel

  ; The pictures of this look.
  InitPluginsDir
  ${If} $bento.Dark = 1
    File "/oname=$PLUGINSDIR\bento-head.bmp" "${BENTO_ART}\head-dark.bmp"
  ${Else}
    File "/oname=$PLUGINSDIR\bento-head.bmp" "${BENTO_ART}\head-light.bmp"
  ${EndIf}
  !if "${un}" == ""
    ${If} $bento.Dark = 1
      File "/oname=$PLUGINSDIR\bento-side.bmp" "${BENTO_ART}\side-dark.bmp"
    ${Else}
      File "/oname=$PLUGINSDIR\bento-side.bmp" "${BENTO_ART}\side-light.bmp"
    ${EndIf}
  !endif
  StrCpy $R1 $mui.Header.Image
  StrCpy $R2 "$PLUGINSDIR\bento-head.bmp"
  StrCpy $R3 ${BENTO_HEAD_W}
  StrCpy $R4 ${BENTO_HEAD_H}
  Call ${un}BentoPicture
  !insertmacro BentoRestore
FunctionEnd

; Each time a page shows: the page and all that is on it.
Function ${un}BentoShow
  ${If} $bento.On != 1
    Return
  ${EndIf}
  !insertmacro BentoSave
  ; (The Modern UI shows the name of the maker again after the first and the last page.)
  ShowWindow $mui.Branding.Background ${SW_HIDE}
  ShowWindow $mui.Branding.Text ${SW_HIDE}
  ShowWindow $mui.Button.Next ${SW_SHOW}
  Call ${un}BentoHead

  ; $R9: the page. The page before it can still be there (a page made with nsDialogs is put in
  ; its place only when it shows): the new one is the one that does not show yet.
  StrCpy $R9 0
  StrCpy $1 0
  ${Do}
    System::Call 'user32::FindWindowEx(p $HWNDPARENT, p r1, w "#32770", p 0) p .r1'
    ${If} $1 = 0
      ${ExitDo}
    ${EndIf}
    ${If} $R9 = 0
      StrCpy $R9 $1
    ${EndIf}
    System::Call 'user32::IsWindowVisible(p r1) i .r0'
    ${If} $0 = 0
      StrCpy $R9 $1
      ${ExitDo}
    ${EndIf}
  ${Loop}
  ${If} $R9 <> 0
    !insertmacro BentoColor $R9 "" Bg
    ; No frame of the focus until the keyboard is used: in the dark look a box to tick has no
    ; text of its own to put it around (WM_CHANGEUISTATE: UIS_SET, UISF_HIDEFOCUS).
    SendMessage $R9 0x0127 0x10001 0
    ; $R8: 1 on a page with the picture at its left, 2 after its title, 3 after its text
    StrCpy $R8 0
    StrCpy $1 0
    ${Do}
      System::Call 'user32::FindWindowEx(p $R9, p r1, p 0, p 0) p .r1'
      ${If} $1 = 0
        ${ExitDo}
      ${EndIf}
      System::Call 'user32::GetClassName(p r1, t .r2, i 64)'
      System::Call 'user32::GetWindowLong(p r1, i -16) i .r3'
      System::Call 'user32::GetProp(p r1, t "bento") p .r4'

      ${If} $2 == "Static"
        IntOp $3 $3 & 0x1F
        ${If} $3 = 0x0E
          ; a picture: ours, in the size of its place
          StrCpy $R8 1
          !if "${un}" == ""
            ${If} $4 = 0
              System::Call 'user32::SetProp(p r1, t "bento", p 1)'
              StrCpy $R1 $1
              StrCpy $R2 "$PLUGINSDIR\bento-side.bmp"
              StrCpy $R3 ${BENTO_SIDE_W}
              StrCpy $R4 ${BENTO_SIDE_H}
              Call ${un}BentoPicture
            ${EndIf}
          !endif
        ${ElseIf} $4 = 2
          ; the label of a box (BentoCheck)
          !insertmacro BentoColor $1 Fg Bg
        ${ElseIf} $R8 = 1
          StrCpy $R8 2
          !insertmacro BentoColor $1 Fg Bg
          SendMessage $1 ${WM_SETFONT} $bento.Title.Font 0
        ${ElseIf} $R8 = 2
          StrCpy $R8 3
          !insertmacro BentoColor $1 Dim Bg
        ${Else}
          !insertmacro BentoColor $1 Fg Bg
        ${EndIf}

      ${ElseIf} $2 == "Button"
        IntOp $3 $3 & 0x0F
        ${If} $3 = 7
          ; a frame with a name: the page says it in its head
          ShowWindow $1 ${SW_HIDE}
        ${ElseIf} $3 < 2
          !insertmacro BentoDark $1
        ${Else}
          ; a box to tick, a round choice
          !insertmacro BentoColor $1 Fg Bg
          ${If} $bento.Dark = 1
            StrCpy $R1 $1
            StrCpy $R2 $R9
            Call ${un}BentoCheck
          ${EndIf}
        ${EndIf}

      ${ElseIf} $2 == "Edit"
        !insertmacro BentoColor $1 Fg Field
        ${If} $bento.Dark = 1
          System::Call 'uxtheme::SetWindowTheme(p r1, w "DarkMode_CFD", p 0)'
        ${EndIf}

      ${ElseIf} $2 == "msctls_progress32"
        ${If} $4 = 0
          System::Call 'user32::SetProp(p r1, t "bento", p 1)'
          ; The bar of the loading screen: flat, green, six pixels high at 100%.
          System::Call 'uxtheme::SetWindowTheme(p r1, w "", w "")'
          System::Call 'user32::GetWindowLong(p r1, i -16) i .r3'
          IntOp $3 $3 & 0xFF7FFFFF
          System::Call 'user32::SetWindowLong(p r1, i -16, i r3)'
          System::Call 'user32::GetWindowLong(p r1, i -20) i .r3'
          IntOp $3 $3 & 0xFFFDFDFF
          System::Call 'user32::SetWindowLong(p r1, i -20, i r3)'
          System::Call '*(i, i, i, i) p .r5'
          System::Call 'user32::GetWindowRect(p r1, p r5)'
          System::Call 'user32::MapWindowPoints(p 0, p $R9, p r5, i 2)'
          System::Call '*$5(i .r6, i .r7, i .r8, i .r9)'
          System::Free $5
          System::Call 'user32::GetDpiForWindow(p r1) i .r5'
          ${If} $5 < 96
            StrCpy $5 96
          ${EndIf}
          IntOp $5 $5 * 6
          IntOp $5 $5 / 96
          IntOp $8 $8 - $6
          IntOp $9 $9 - $7
          IntOp $9 $9 - $5
          IntOp $9 $9 / 2
          IntOp $7 $7 + $9
          ; SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED
          System::Call 'user32::SetWindowPos(p r1, p 0, i r6, i r7, i r8, i r5, i 0x34)'
          ; PBM_SETBARCOLOR (Bento's green, 4cc38a), PBM_SETBKCOLOR
          SendMessage $1 0x0409 0 0x008ac34c
          SendMessage $1 0x2001 0 $bento.c.Track
        ${EndIf}

      ${ElseIf} $2 == "SysListView32"
        ; the list behind "Details": LVM_SETBKCOLOR, LVM_SETTEXTBKCOLOR, LVM_SETTEXTCOLOR
        SendMessage $1 0x1001 0 $bento.c.Bg
        SendMessage $1 0x1026 0 $bento.c.Bg
        SendMessage $1 0x1024 0 $bento.c.Fg
        !insertmacro BentoDark $1
      ${EndIf}
    ${Loop}

    ; Quiet words: the label of a field, the line under a bar, how much room there is.
    GetDlgItem $1 $R9 1006
    ${If} $1 <> 0
      !insertmacro BentoColor $1 Dim Bg
    ${EndIf}
    GetDlgItem $1 $R9 1029
    ${If} $1 <> 0
      !insertmacro BentoColor $1 Dim Bg
    ${EndIf}
    GetDlgItem $1 $R9 1023
    ${If} $1 <> 0
      !insertmacro BentoColor $1 Dim Bg
    ${EndIf}
    GetDlgItem $1 $R9 1024
    ${If} $1 <> 0
      !insertmacro BentoColor $1 Dim Bg
    ${EndIf}

    ; Where to install: "Folder" right over its field, and the field at the top of the page
    ; (its frame is gone, and with it the room the frame took).
    GetDlgItem $1 $R9 1019
    System::Call 'user32::GetProp(p $R9, t "bento") p .r4'
    ${If} $1 <> 0
    ${AndIf} $4 = 0
      System::Call 'user32::SetProp(p $R9, t "bento", p 1)'
      System::Call '*(i, i, i, i) p .r5'
      System::Call 'user32::GetWindowRect(p r1, p r5)'
      System::Call 'user32::MapWindowPoints(p 0, p $R9, p r5, i 2)'
      System::Call '*$5(i .r6, i .r7, i .r8, i .r9)'
      System::Free $5
      ; the label: one line high (the height of the field), at the top left
      IntOp $9 $9 - $7
      GetDlgItem $2 $R9 1006
      System::Call 'user32::SetWindowPos(p r2, p 0, i 0, i 0, i r8, i r9, i 0x14)'
      ; all under it: up, so the field stands a little under the label, from the left edge
      IntOp $R3 $9 + 2
      IntOp $R3 $R3 - $7
      IntOp $7 $9 + 2
      System::Call 'user32::SetWindowPos(p r1, p 0, i 0, i r7, i r8, i r9, i 0x14)'
      StrCpy $R2 $R9
      GetDlgItem $R1 $R9 1001
      Call ${un}BentoShift
      GetDlgItem $R1 $R9 1023
      Call ${un}BentoShift
      GetDlgItem $R1 $R9 1024
      Call ${un}BentoShift
    ${EndIf}
    ${If} $1 <> 0
      ; (NSIS says "Install" only on the page right before the bar; a page of Tauri that never
      ; shows stands between.)
      SendMessage $mui.Button.Next ${WM_SETTEXT} 0 "STR:$(^InstallBtn)"
    ${EndIf}

    !if "${un}" == "un."
      ; Remove: under "Also delete the settings" what they are.
      GetDlgItem $1 $R9 1000
      System::Call 'user32::GetProp(p $R9, t "bento") p .r4'
      ${If} $1 <> 0
      ${AndIf} $4 = 0
        System::Call 'user32::SetProp(p $R9, t "bento", p 1)'
        ; "From" over its field, at the top of the page, the field as wide as the page
        System::Call '*(i, i, i, i) p .r5'
        System::Call 'user32::GetWindowRect(p r1, p r5)'
        System::Call '*$5(i, i .r7, i, i .r9)'
        System::Call 'user32::GetClientRect(p $R9, p r5)'
        System::Call '*$5(i, i, i .r8, i)'
        System::Free $5
        IntOp $9 $9 - $7
        IntOp $7 $9 + 2
        GetDlgItem $2 $R9 1029
        System::Call 'user32::SetWindowPos(p r2, p 0, i 0, i 0, i r8, i r9, i 0x14)'
        System::Call 'user32::SetWindowPos(p r1, p 0, i 0, i r7, i r8, i r9, i 0x14)'
        ; (the text over them is empty, and would lie over them)
        GetDlgItem $2 $R9 1006
        ShowWindow $2 ${SW_HIDE}
        System::Call 'user32::GetDpiForWindow(p $R9) i .r5'
        ${If} $5 < 96
          StrCpy $5 96
        ${EndIf}
        IntOp $6 20 * $5
        IntOp $6 $6 / 96
        IntOp $7 126 * $5
        IntOp $7 $7 / 96
        IntOp $8 420 * $5
        IntOp $8 $8 / 96
        IntOp $9 36 * $5
        IntOp $9 $9 / 96
        System::Call 'user32::CreateWindowEx(i 0, w "STATIC", w "$(bentoDataHint)", i 0x50000000, i r6, i r7, i r8, i r9, p $R9, p 0, p 0, p 0) p .r2'
        System::Call 'user32::SetProp(p r2, t "bento", p 3)'
        SendMessage $HWNDPARENT ${WM_GETFONT} 0 0 $3
        SendMessage $2 ${WM_SETFONT} $3 1
        !insertmacro BentoColor $2 Dim Bg
      ${EndIf}
    !endif

    ; The buttons that cannot be used are not there: on the first and the last page, and while
    ; the files are copied (Back and Next; Next comes back for the page after it, above).
    ${If} $R8 > 0
      System::Call 'user32::IsWindowEnabled(p $mui.Button.Back) i .r0'
      ${If} $0 = 0
        ShowWindow $mui.Button.Back ${SW_HIDE}
      ${EndIf}
      System::Call 'user32::IsWindowEnabled(p $mui.Button.Cancel) i .r0'
      ${If} $0 = 0
        ; the last page: only Finish, where Cancel stood
        ShowWindow $mui.Button.Cancel ${SW_HIDE}
        System::Call '*(i, i, i, i) p .r5'
        System::Call 'user32::GetWindowRect(p $mui.Button.Cancel, p r5)'
        System::Call 'user32::MapWindowPoints(p 0, p $HWNDPARENT, p r5, i 2)'
        System::Call '*$5(i .r6, i .r7, i, i)'
        System::Free $5
        System::Call 'user32::SetWindowPos(p $mui.Button.Next, p 0, i r6, i r7, i 0, i 0, i 0x15)'
      ${EndIf}
    ${EndIf}
    GetDlgItem $1 $R9 1004
    ${If} $1 <> 0
      ShowWindow $mui.Button.Back ${SW_HIDE}
      ShowWindow $mui.Button.Next ${SW_HIDE}
    ${EndIf}
  ${EndIf}
  !insertmacro BentoRestore
FunctionEnd

!macroend

!insertmacro BENTO_FUNCTIONS ""
!insertmacro BENTO_FUNCTIONS "un."

!endif
