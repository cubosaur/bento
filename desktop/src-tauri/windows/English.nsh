; The words of the installer that are not those of the Modern UI (those are in look.nsh):
; Tauri's own texts (all of them: this file stands in for Tauri's English.nsh,
; tauri.conf.json: bundle.windows.nsis.customLanguageFiles) and the texts of NSIS itself.
; Short and plain, as in Bento. Only ASCII in this file.

; ---- Tauri: the page "already installed" ----
LangString alreadyInstalled ${LANG_ENGLISH} "Bento is already installed"
LangString alreadyInstalledLong ${LANG_ENGLISH} "This version of Bento is on this PC already."
LangString olderOrUnknownVersionInstalled ${LANG_ENGLISH} "An earlier version of Bento is on this PC."
LangString newerVersionInstalled ${LANG_ENGLISH} "A newer version of Bento is on this PC. This installer puts an older one in its place."
LangString chooseMaintenanceOption ${LANG_ENGLISH} " "
LangString chooseHowToInstall ${LANG_ENGLISH} " "
LangString addOrReinstall ${LANG_ENGLISH} "Install it again"
LangString uninstallApp ${LANG_ENGLISH} "Remove Bento"
LangString uninstallBeforeInstalling ${LANG_ENGLISH} "Remove it first, then install"
LangString dontUninstall ${LANG_ENGLISH} "Install over it"
LangString dontUninstallDowngrade ${LANG_ENGLISH} "Install over it (not possible with this installer)"
LangString older ${LANG_ENGLISH} "older"
LangString unknown ${LANG_ENGLISH} "unknown"
LangString unableToUninstall ${LANG_ENGLISH} "Bento could not be removed."
LangString silentDowngrades ${LANG_ENGLISH} "This installer cannot put an older version of Bento in place without its window. Start it with its window.$\n"

; ---- Tauri: Bento is open ----
LangString appRunning ${LANG_ENGLISH} "Bento is open. Close it, then try again."
LangString appRunningOkKill ${LANG_ENGLISH} "Bento is open.$\nOK closes it."
LangString noPermissionToCloseApp ${LANG_ENGLISH} "Bento could not be closed from here. Close it, then try again."
LangString failedToKillApp ${LANG_ENGLISH} "Bento could not be closed. Close it, then try again."

; ---- Tauri: the last page, and Remove ----
LangString createDesktop ${LANG_ENGLISH} "Add a shortcut to the desktop"
LangString deleteAppData ${LANG_ENGLISH} "Also delete the settings of Bento on this PC"
; Under that box (look.nsh): what the data is.
LangString bentoDataHint ${LANG_ENGLISH} "And its sign-in. Your data stays where it is."

; ---- Tauri: WebView2 (what shows the page) ----
LangString installingWebview2 ${LANG_ENGLISH} "Installing WebView2..."
LangString webview2Downloading ${LANG_ENGLISH} "Getting WebView2..."
LangString webview2DownloadSuccess ${LANG_ENGLISH} "WebView2 is here"
LangString webview2DownloadError ${LANG_ENGLISH} "WebView2 could not be fetched: $0"
LangString webview2InstallSuccess ${LANG_ENGLISH} "WebView2 is installed"
LangString webview2InstallError ${LANG_ENGLISH} "WebView2 could not be installed (code $1)"
LangString webview2AbortError ${LANG_ENGLISH} "WebView2 could not be installed, and Bento cannot run without it. Start the installer again."

; ---- NSIS: buttons, the title of Remove, the small words ----
LangString ^BackBtn ${LANG_ENGLISH} "&Back"
LangString ^NextBtn ${LANG_ENGLISH} "&Next"
LangString ^UninstallBtn ${LANG_ENGLISH} "&Remove"
LangString ^BrowseBtn ${LANG_ENGLISH} "B&rowse..."
LangString ^ShowDetailsBtn ${LANG_ENGLISH} "&Details"
LangString ^UninstallCaption ${LANG_ENGLISH} "Remove $(^Name)"
LangString ^SpaceRequired ${LANG_ENGLISH} "Needs: "
LangString ^SpaceAvailable ${LANG_ENGLISH} "Free: "
LangString ^Completed ${LANG_ENGLISH} "Done"
