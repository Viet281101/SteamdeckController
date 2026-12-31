export const en = {
  // Navigation & Shell
  "nav.home": "Home",
  "nav.remote": "Remote",
  "nav.apps": "Apps",
  "nav.vpn": "VPN",
  "nav.games": "Games & Mods",
  "nav.recordings": "Clips",
  "nav.maintenance": "Maintenance",
  "nav.security": "Security",
  "nav.terminal": "Terminal",
  "nav.settings": "Settings",
  "nav.help": "Help & Guide",
  "nav.openMenu": "Open navigation menu",
  "nav.closeMenu": "Close navigation menu",
  "nav.loadingView": "Loading view...",

  // Header & Connection Status
  "header.connected": "Connected",
  "header.reconnecting": "Reconnecting...",
  "header.disconnected": "Disconnected",
  "header.retry": "Retry",
  "header.retryNow": "Retry Now",
  "header.disconnect": "Disconnect",
  "header.switchDeck": "Switch Deck",
  "header.reconnectBanner":
    "Connection to {host} lost. Attempting to reconnect automatically while preserving your workspace...",
  "header.batteryChargeLimit": "Plugged in (Charge Limit)",
  "header.battery": "Battery",
  "header.cpuGpuTemp": "CPU / GPU Temperature",
  "header.ramUsage": "RAM Usage",

  // Common actions
  "common.refresh": "Refresh",
  "common.cancel": "Cancel",
  "common.save": "Save",
  "common.delete": "Delete",
  "common.install": "Install",
  "common.uninstall": "Uninstall",
  "common.update": "Update",
  "common.connect": "Connect",
  "common.disconnect": "Disconnect",
  "common.close": "Close",
  "common.loading": "Loading...",
  "common.enabled": "Enabled",
  "common.disabled": "Disabled",
  "common.open": "Open",
  "common.back": "Back",
  "common.restartSteam": "Restart Steam",
  "common.confirmRestartSteam": "Confirm Restart Steam?",
  "common.restartingSteam": "Restarting Steam...",
  "common.steamRestarted": "Steam restarting",
  "common.reset": "Reset",

  // Connection Gate
  "gate.subtitle":
    "Control, mod, and maintain your Steam Deck over LAN without leaving Gaming Mode.",
  "gate.embeddedBadge": "Embedded LAN Web UI",
  "gate.connectBtn": "Connect to Steam Deck",
  "gate.scanning": "Scanning LAN for Steam Deck...",
  "gate.connecting": "Connecting...",
  "gate.reconnectSaved": "Reconnect to {host}",
  "gate.discoveredTitle": "Discovered Steam Decks",
  "gate.noDecksFound":
    "No Steam Deck found automatically on your LAN. Make sure deck-agent is running or enter the address manually below.",
  "gate.manualToggle": "Manual host & port",
  "gate.hostLabel": "Deck Address (host:port)",
  "gate.hostPlaceholder": "steamdeck.local:39420 or 192.168.1.50:39420",
  "gate.pairTitle": "Pair with Steam Deck",
  "gate.pairDesc":
    "Enter the 6-digit PIN configured on {host} to authorize this device.",
  "gate.pinPlaceholder": "6-digit PIN",
  "gate.pairBtn": "Pair & Connect",
  "gate.pairing": "Pairing...",
  "gate.rateLimited": "Too many failed attempts. Try again in {seconds}s.",
  "gate.setupToggle": "Setup guide",
  "gate.setupTitle": "First-time Steam Deck setup",
  "gate.setupHint":
    "Open Konsole on your Steam Deck (Desktop Mode) and run this 1-line installer. You can pick your own 6-digit PIN during setup:",
  "gate.copy": "Copy",
  "gate.copied": "Copied",
  "gate.target": "Target",
  "gate.lockedOut": "Locked out ({seconds}s)",
  "gate.lastConnected": "Last connected",
  "gate.foundOnLan": "Found on LAN",
  "gate.foundNamedOnLan": "Found {name} on LAN",
  "gate.connectToHost": "Connect to {host}",
  "gate.connectingToDeck": "Connecting to Steam Deck...",
  "gate.autoDiscoverNeedsDesktop":
    "Auto-discovery requires the Tauri desktop app. Enter your Deck address below.",
  "gate.pairHint":
    "Enter the 6-digit PIN from Deck setup. Forgot it? Open DeckController Info in Gaming Mode or run `deck-agent info` on your Deck.",
  "gate.errInvalidPin":
    "Incorrect PIN — open DeckController Info in Gaming Mode to check your 6-digit PIN and try again.",
  "gate.errPairingLocked":
    "Pairing is locked on this Steam Deck (Public Wi-Fi Mode). Unlock it from an already-paired device.",
  "gate.errRateLimited":
    "Too many incorrect PIN attempts. Please wait until the lockout timer finishes.",
  "gate.errSessionExpired":
    "This device's session expired or was revoked. Enter the 6-digit PIN to pair again.",

  // Settings View
  "settings.title": "Settings",
  "settings.subtitle":
    "Customize language, theme, telemetry, and connection preferences.",
  "settings.catGeneral": "General & Language",
  "settings.catAppearance": "Appearance",
  "settings.catDisplay": "Telemetry & Display",
  "settings.catConnection": "Connection",
  "settings.catAbout": "About",
  "settings.langSectionTitle": "Language & Localization",
  "settings.langSectionDesc":
    "Choose your preferred interface language and click Apply Changes to switch without interrupting your session.",
  "settings.interfaceLanguage": "Interface Language",
  "settings.langNote":
    "System logs (journalctl), terminal output, and raw OS error messages remain in their original language for accurate debugging.",
  "settings.advancedModeLabel": "Power User / Advanced Mode",
  "settings.advancedModeDesc":
    "Show sysadmin tools (Mini Terminal, AI Maintenance Advisor, Deck Exposure ports, and Diagnostics JSON export). Keep off for a cleaner gamer-focused layout.",
  "settings.appearanceSectionTitle": "Appearance & Theme",
  "settings.appearanceSectionDesc":
    "Pick a color theme and optional accent highlight for the interface.",
  "settings.themeLabel": "Color Theme",
  "settings.themeDesc":
    "Changes background, surfaces, and contrast across the entire app immediately.",
  "settings.themeSteamDark": "Steam Dark (Default)",
  "settings.themeOledBlack": "OLED Black",
  "settings.themeDeckAmber": "Deck OLED Orange",
  "settings.themeNordFrost": "Nord Frost",
  "settings.themeCleanLight": "Clean Light",
  "settings.accentLabel": "Accent Color",
  "settings.accentDesc":
    "Use the theme's built-in accent or override with your preferred highlight color.",
  "settings.accentAuto": "Theme Default",
  "settings.fontScaleLabel": "Font Size & UI Scale",
  "settings.fontScaleDesc":
    "Adjust text and spacing scale to match your monitor, HiDPI laptop, or phone screen.",
  "settings.fontScaleSm": "Small (90%)",
  "settings.fontScaleMd": "Default (100%)",
  "settings.fontScaleLg": "Large (110%)",
  "settings.fontScaleXl": "XL (120%)",
  "settings.displaySectionTitle": "Display & Telemetry",
  "settings.displaySectionDesc":
    "Configure how temperatures and live hardware metrics are polled and displayed.",
  "settings.tempUnitLabel": "Temperature Unit",
  "settings.tempUnitDesc":
    "Applies to top status pills, Home thermals, and health alerts.",
  "settings.celsius": "Celsius (°C)",
  "settings.fahrenheit": "Fahrenheit (°F)",
  "settings.pollIntervalLabel": "Telemetry Refresh Interval",
  "settings.pollIntervalDesc":
    "How often the top bar polls battery, CPU/GPU temperature, and RAM usage.",
  "settings.seconds": "{n}s",
  "settings.connectionSectionTitle": "Connection & Security",
  "settings.connectionSectionDesc":
    "Control startup behavior and manage paired devices on your Steam Deck.",
  "settings.autoConnectLabel": "Auto-connect on startup",
  "settings.autoConnectDesc":
    "Automatically reconnect to your last paired Steam Deck when opening the app.",
  "settings.manageSecurityLabel": "Paired Devices & PIN Security",
  "settings.manageSecurityDesc":
    "Rotate pairing PIN, inspect connected clients, or revoke device tokens.",
  "settings.openSecurityBtn": "Open Security",
  "settings.aboutSectionTitle": "About SteamDeck Controller",
  "settings.appVersion": "App Version",
  "settings.runtimeMode": "Runtime Mode",
  "settings.runtimeTauri": "Tauri Desktop App",
  "settings.runtimeWeb": "Embedded LAN Web UI",
  "settings.connectedHost": "Connected Host",
  "settings.repository": "GitHub Repository",
  "settings.resetDefaults": "Reset to Defaults",
  "settings.savedNotice": "Preferences are saved automatically on this device.",
  "settings.unsavedCount": "{count} unsaved change(s)",
  "settings.noChanges": "All changes applied",
  "settings.discardBtn": "Discard",
  "settings.applyBtn": "Apply Changes",
  "settings.confirmTitle": "Apply Settings Changes?",
  "settings.confirmDesc":
    "Review the changes below before applying them to the app:",
  "settings.confirmApplyBtn": "Confirm & Apply",

  // Health Insights
  "insights.storageCriticalTitle": "Critically low space on {label}",
  "insights.storageCriticalSummary":
    "Only {free} ({pct}%) remaining on {label}. SteamOS and shader caches may fail to update.",
  "insights.storageCriticalAction":
    "Clean orphaned compatdata/shadercache or uninstall unused games.",
  "insights.openMaintenance": "Open Maintenance",
  "insights.storageWarnTitle": "{label} is filling up",
  "insights.storageWarnSummary": "{free} ({pct}%) free out of {total}.",
  "insights.storageWarnAction":
    "Review storage breakdown and reclaim orphaned Proton prefixes.",
  "insights.inspectStorage": "Inspect Storage",
  "insights.batteryWearTitle": "Battery wear detected ({pct}% health)",
  "insights.batteryWearSummaryExact":
    "Full charge capacity is {full} Wh vs {design} Wh design capacity.",
  "insights.batteryWearSummaryFallback":
    "Full charge capacity has dropped below 80% of original design capacity.",
  "insights.batteryWearAction":
    "Avoid keeping the Deck at 100% under high heat, or consider battery recalibration if readings jump.",
  "insights.batteryWarmTitle": "Battery running warm ({temp})",
  "insights.batteryWarmCharging":
    "Elevated battery temperature while charging accelerates long-term cell wear.",
  "insights.batteryWarmIdle":
    "Battery temperature is higher than typical operating range.",
  "insights.batteryWarmAction":
    "Ensure rear intake vents are unobstructed and avoid resting the Deck on soft surfaces.",
  "insights.batteryLowTitle": "Low battery ({pct}%)",
  "insights.batteryLowSummary":
    "Steam Deck is running low on charge while unplugged.",
  "insights.batteryLowAction":
    "Connect a USB-C PD charger before running large Flatpak updates or mod deployments.",
  "insights.thermalCriticalTitle": "High APU temperature ({temp})",
  "insights.thermalCriticalSummary": "CPU {cpu} / GPU {gpu}{fan}.",
  "insights.thermalCriticalAction":
    "Check exhaust vents for dust buildup or lower TDP limit in SteamOS Quick Access.",
  "insights.openTerminal": "Open Terminal",
  "insights.thermalWarnTitle": "Elevated APU temperature ({temp})",
  "insights.thermalWarnSummary": "CPU {cpu} / GPU {gpu} under current load.",
  "insights.thermalWarnAction":
    "Monitor fan RPM and verify airflow if temperatures keep climbing.",
  "insights.nvmeHotTitle": "NVMe SSD running hot ({temp})",
  "insights.nvmeHotSummary":
    "Internal SSD temperature is approaching thermal throttle range.",
  "insights.nvmeHotAction":
    "Allow the Deck to cool after sustained large downloads or file transfers.",
  "insights.ramHighTitle": "High RAM usage ({pct}%)",
  "insights.ramHighSummary": "{used} GB used out of {total} GB.",
  "insights.ramHighAction":
    "Close background apps or browser tabs to prevent out-of-memory game crashes.",
  "insights.gpuErrorsTitle": "GPU driver errors in recent logs ({count}×)",
  "insights.gpuErrorsAction":
    "Check if a specific game or Proton version triggers amdgpu resets; inspect full journal in Terminal.",
  "insights.inspectTerminal": "Inspect in Terminal",
  "insights.storageErrorsTitle":
    "Storage / microSD I/O errors detected ({count}×)",
  "insights.storageErrorsAction":
    "Back up important saves and check microSD card health or filesystem integrity.",
  "insights.checkStorage": "Check Storage",
  "insights.oomEventsTitle": "Out-of-memory kills recorded ({count}×)",
  "insights.oomEventsAction":
    "Reduce in-game texture quality or verify swap space is enabled on SteamOS.",
  "insights.thermalLogsTitle": "Thermal warnings logged ({count}×)",
  "insights.thermalLogsAction":
    "Verify fan curve and clean intake vents if throttling occurs frequently.",
  "insights.healthyTitle": "Steam Deck looks healthy",
  "insights.healthySummary":
    "Storage headroom, battery health, temperatures, and recent system logs are all within normal ranges.",
  "insights.healthyAction":
    "Export a Diagnostics Snapshot anytime to save a baseline or feed into future AI advisor tools.",

  // Home View
  "home.title": "Home Overview",
  "home.loadingDiagnostics": "Loading Steam Deck diagnostics...",
  "home.updateRequired": "deck-agent Update Required for Home Dashboard",
  "home.unableToLoad": "Unable to Load Deck Overview",
  "home.goToRemote": "Go to Remote Input",
  "home.exportSnapshot": "Export JSON",
  "home.exportTooltip":
    "Export Diagnostics Snapshot (JSON) for debugging or AI Advisor",
  "home.refreshTooltip": "Refresh diagnostics",
  "home.vpnOff": "VPN Off",
  "home.storageBtn": "Storage",
  "home.healthInsights": "Deck Health Insights",
  "home.localDiagnosticsBadge": "Local Diagnostics · Advisor Ready",
  "home.tipPrefix": "Tip: ",
  "home.inspect": "Inspect",
  "home.batteryPower": "Battery & Power",
  "home.healthPct": "{pct}% Health",
  "home.healthNa": "Health N/A",
  "home.powerDraw": "Power Draw",
  "home.cycleCount": "Cycle Count",
  "home.capacity": "Capacity",
  "home.batteryTemp": "Battery Temp",
  "home.batteryStatusLimit": "Plugged in (Charge Limit)",
  "home.batteryStatusFull": "Plugged in (Full)",
  "home.batteryStatusCharging": "Charging",
  "home.batteryStatusDischarging": "On Battery",
  "home.batteryStatusUnknown": "Unknown",
  "home.thermalsFan": "Thermals & Fan",
  "home.loadAvg": "Load Avg",
  "home.hideSensors": "Hide hwmon sensors",
  "home.showSensors": "Show all hwmon sensors ({count})",
  "home.memoryStorage": "Memory & Storage",
  "home.cleanup": "Cleanup",
  "home.freeSpace": "{size} free",
  "home.gamesHighlights": "Games Library Highlights",
  "home.installedCount": "{count} installed",
  "home.recentGames": "Recently Played",
  "home.mostPlayed": "Most Played",
  "home.allGames": "All Games",
  "home.noGamesFound": "No installed Steam games found.",
  "home.noPlaytime": "No playtime recorded",
  "home.notableLogs": "Notable System Logs (Last 7 Days)",
  "home.logsScannedBadge": "{notable} notable · {scanned} scanned ({source})",
  "home.noNotableLogs":
    "No notable system errors or hardware warnings recorded in the last 7 days.",
  "home.disconnected": "Connect to your Steam Deck to view live diagnostics.",

  // Remote Input View
  "remote.title": "Remote Input",
  "remote.subtitle":
    "Type directly, paste clipboard text, or control mouse & Deck buttons inside Gaming Mode.",
  "remote.mouseControl": "Mouse Control",
  "remote.pasteSend": "Paste & Send",
  "remote.deckControls": "Virtual Deck Controls",

  // Apps View
  "apps.title": "Apps & Launchers",
  "apps.subtitle":
    "Install Flathub apps or deploy AppImages as Non-Steam shortcuts without leaving Gaming Mode.",
  "proton.title": "GE-Proton Manager",
  "proton.subtitle":
    "Download and manage GloriousEggroll Proton-GE releases directly in compatibilitytools.d without opening ProtonUp-Qt.",
  "proton.installedCount": "{count} installed",
  "proton.fetchReleases": "Check Releases",
  "proton.installedTab": "Installed",
  "proton.availableTab": "Available Releases",
  "proton.noInstalled":
    "No custom compatibility tools installed in compatibilitytools.d yet.",
  "proton.loadReleasesHint":
    "Click 'Check Releases' to fetch the latest GE-Proton builds from GitHub.",
  "proton.installedBadge": "Installed",
  "proton.restartHint":
    "Restart Steam after installing a new GE-Proton build so it appears in game Compatibility settings.",

  // VPN View
  "vpn.title": "OpenVPN & VPN Gate",
  "vpn.subtitle":
    "Import .ovpn profiles and toggle VPN connections without leaving Gaming Mode.",

  // Games & Mods View
  "games.title": "Games & Mods",
  "games.subtitle":
    "Manage Steam & Non-Steam games, launch options, mod configs, and localization patches with automatic backups.",
  "saves.title": "Save Game Backup & Restore",
  "saves.subtitle":
    "Back up Proton prefix save folders (Documents, Saved Games, AppData) as .zip archives — ideal for Non-Steam or patched games without Steam Cloud.",
  "saves.backupNow": "Backup Saves",
  "saves.noPrefix":
    "No Proton prefix (compatdata) found for this game yet. Launch the game at least once.",
  "saves.noBackups": "No save backups created for this game yet.",
  "saves.restore": "Restore",
  "saves.download": "Download .zip",
  "advisor.title": "AI Maintenance Advisor",
  "advisor.subtitle":
    "Analyze your live Diagnostics Snapshot and notable logs with any OpenAI-compatible API or local Ollama.",
  "advisor.configure": "Configure LLM",
  "advisor.analyzeBtn": "Analyze Deck Health",
  "advisor.analyzing": "Analyzing diagnostics...",
  "advisor.endpointLabel": "API Endpoint (OpenAI-compatible / Ollama)",
  "advisor.modelLabel": "Model",
  "advisor.apiKeyLabel": "API Key (optional for local Ollama)",
  "advisor.localHint":
    "Runs directly from your client — zero Steam Deck RAM overhead. Credentials stay in localStorage on this device.",

  // Maintenance View
  "maintenance.title": "Storage & Maintenance",
  "maintenance.subtitle":
    "Inspect SSD/microSD usage and safely clean orphaned compatdata and shadercache folders.",

  // Security View
  "security.title": "Security & Access Control",
  "security.subtitle":
    "Manage pairing PIN, review authorized devices, inspect SteamOS exposure, and review the agent audit log.",
  "security.pairingLockTitle": "Pairing Lock (Public Wi-Fi Mode)",
  "security.pairingLockDesc":
    "Temporarily block all new PIN pairing attempts while keeping already-paired devices connected.",
  "security.pairingLockedBadge": "Locked",
  "security.pairingOpenBadge": "Open",
  "security.revokeOthersBtn": "Revoke All Other Devices",
  "security.revokeOthersConfirmTitle": "Revoke all other paired devices?",
  "security.revokeOthersConfirmDesc":
    "This will immediately disconnect {count} other paired device(s) and invalidate their tokens. Your current session will remain connected.",
  "security.revokeOthersSuccess": "Revoked {count} other paired device(s).",
  "security.exposureTitle": "Deck Exposure Check",
  "security.exposureDesc":
    "Live security posture snapshot of SSH, SteamOS rootfs protection, and listening ports.",
  "security.sshdStatus": "SSH Daemon (sshd)",
  "security.sshdActive": "Running (Active)",
  "security.sshdInactive": "Stopped",
  "security.steamosReadonly": "SteamOS Read-Only RootFS",
  "security.readonlyEnabled": "Protected (Read-Only)",
  "security.readonlyDisabled": "Writable (Unlocked)",
  "security.readonlyUnknown": "Unknown",
  "security.listeningPorts": "Listening Ports ({count})",
  "security.lanExposed": "LAN",
  "security.localOnly": "Local",
  "security.auditTitle": "Agent Audit Log",
  "security.auditDesc":
    "Bounded local log of pairing attempts, PIN changes, revocations, terminal opens, and cleanups.",
  "security.auditEmpty":
    "No security or maintenance audit events recorded yet.",
  "security.auditCount": "{count} / {max} events",
  "security.scannerTitle": "Mod & File Integrity Scanner",
  "security.scannerDesc":
    "Compute SHA-256 hashes (including .exe/.dll inside .zip mods) and optionally check VirusTotal by hash only — zero Deck RAM overhead.",
  "security.vtConfigured": "VirusTotal Ready",
  "security.vtNotConfigured": "VirusTotal Off",
  "security.clamReady": "ClamAV Ready",
  "security.vtConfigBtn": "VirusTotal Key",
  "security.vtKeyPlaceholder": "Paste VirusTotal v3 API key (hash lookup only)",
  "security.vtKeyHint":
    "Only SHA-256 hashes are sent to VirusTotal — your files are never uploaded. Stored with 0600 permissions in deck-agent config.",
  "security.clearKey": "Clear Key",
  "security.dropZoneTitle": "Drop a mod .zip, .exe, .dll, or .AppImage to scan",
  "security.dropZoneBtn": "Choose File",
  "security.scanPathPlaceholder": "~/Downloads or ~/Applications",
  "security.scanPathBtn": "Scan Path",
  "security.autoVtCheck": "Auto-check VirusTotal",
  "security.useClamscan": "Run offline clamscan",
  "security.checkVtBtn": "Check VT",
  "security.vtClean": "Clean (0/{total})",
  "security.vtMalicious": "Malicious ({mal}/{total})",
  "security.vtSuspicious": "Suspicious ({sus}/{total})",
  "security.vtNotFound": "Unknown Hash",
  "security.noExecutablesFound":
    "No executable or archive files found in the scanned path.",

  // Terminal View
  "terminal.title": "Mini PTY Terminal",
  "terminal.subtitle":
    "Interactive shell on your Steam Deck over authenticated WebSocket.",

  // Help View
  "help.title": "Help & Quick Guide",
  "help.subtitle":
    "Everything you need to connect, control, mod, and maintain your Steam Deck.",

  // Recordings View (Approach A: Steam Native Recording Companion)
  "rec.title": "Gameplay Clips & Exporter",
  "rec.subtitle":
    "Trigger Steam Native Game Recording remotely, quick-trim highlights on your Deck, and export editor-ready .mp4 clips (Adobe Premiere, Kdenlive, CapCut).",
  "rec.toggleRecord": "Start / Stop Record (Ctrl+F11)",
  "rec.saveClip": "Save Clip (Ctrl+F12)",
  "rec.ffmpegReady": "ffmpeg Ready",
  "rec.ffmpegMissing": "ffmpeg Not Found",
  "rec.steamClipsTitle": "Steam Game Recordings",
  "rec.noClips":
    "No Steam Game Recordings found yet. Enable Game Recording in SteamOS Settings and press Start / Stop Record or Save Clip.",
  "rec.exportsTitle": "Exported .mp4 Clips (Ready to Edit)",
  "rec.noExports":
    "No exported .mp4 clips yet. Select a Steam recording above to trim and export.",
  "rec.trimExportBtn": "Trim & Export .mp4",
  "rec.startSecs": "Start (sec)",
  "rec.endSecs": "End (sec)",
  "rec.editorCompatible":
    "Editor-Ready CFR .mp4 (H.264 yuv420p + AAC — Premiere / Kdenlive / CapCut)",
  "rec.exportNow": "Export .mp4",
  "rec.exporting": "Exporting...",
  "rec.preview": "Preview",
  "rec.downloadMp4": "Download .mp4",
  "rec.approachNote":
    "Uses SteamOS built-in hardware Game Recording (zero extra performance overhead).",
  "rec.ffmpegMissingHint":
    "ffmpeg was not found on your Deck — exporting .mp4 clips requires ffmpeg (included by default in SteamOS 3.6+, or install via Konsole/Flatpak).",

  // Remote Input View
  "remote.keyboardTitle": "Live Keyboard & Paste",
  "remote.mobileTypePlaceholder": "Tap here to type live on Steam Deck...",
  "remote.mobileTypeHint":
    "Characters, Backspace, and Enter are sent immediately as you type.",
  "remote.keyboardActive":
    "Keyboard capture active — type directly to send to Steam Deck",
  "remote.keyboardClick": "Click here to capture laptop keyboard input",
  "remote.pastePlaceholder": "Type or paste URL, password, or command...",
  "remote.send": "Send",
  "remote.pasteClipboardTitle": "Paste from clipboard and send immediately",
  "remote.clipboardEmpty": "Clipboard is empty.",
  "remote.clipboardInsecure":
    "Direct clipboard read requires the Tauri desktop app or HTTPS — paste into the text box below and press Send.",
  "remote.clipboardBlocked":
    "Clipboard access blocked — paste into the box instead.",
  "remote.mouseTitle": "Mouse Control",
  "remote.touchpadTab": "Touchpad",
  "remote.pointerLockTab": "Pointer Lock",
  "remote.activeEsc": "Active · Esc to exit",
  "remote.standby": "Standby",
  "remote.touchpadArea": "Touchpad Area",
  "remote.touchpadHint":
    "1-finger drag to move · Tap = Left Click · 2-finger tap = Right Click · 2-finger drag = Scroll",
  "remote.leftClick": "Left Click",
  "remote.rightClick": "Right Click",
  "remote.mouseControlling": "Controlling Steam Deck Mouse",
  "remote.mouseActiveHint":
    "Move, click (Left / Right / Middle), or scroll freely. Press Esc to return mouse to your laptop.",
  "remote.mouseStandbyHint":
    "Locks laptop mouse to control Steam Deck directly. Press Esc anytime to exit.",
  "remote.sensitivity": "Sensitivity:",
  "remote.virtualDeckTitle": "Virtual Deck Controls",
  "remote.oskTitle": "Toggle Steam On-Screen Keyboard (STEAM + X)",

  // Games & Mods View
  "games.connectPrompt":
    "Connect to your Steam Deck to browse installed Steam games and edit Launch Options.",
  "games.searchPlaceholder": "Search by game title or AppID...",
  "games.filterAll": "All",
  "games.filterSsd": "Internal SSD",
  "games.filterSd": "microSD",
  "games.filterNonSteam": "Non-Steam",
  "games.showTools": "Show Proton / Runtimes",
  "games.itemsSummary": "{shown} / {total} items · {libs} lib",
  "games.installedTitle": "Installed Steam Games",
  "games.scanning": "Scanning Steam libraries...",
  "games.noMatches": "No matching Steam games found.",
  "games.selectPrompt":
    "Select a game from the list to inspect paths, launch options, mods, and saves.",
  "games.installDir": "Game Install Directory",
  "games.protonPrefix": "Proton Prefix (compatdata)",
  "games.detected": "Detected",
  "games.notCreated": "Not created yet",
  "games.launchOptionsTitle": "Steam Launch Options",
  "games.presetsLabel": "Presets:",
  "games.launchOptionsHint":
    "A timestamped backup of localconfig.vdf is saved under ~/.local/share/deck-agent/backups/ before every write.",
  "games.nonSteamHint":
    "Launch options for Non-Steam games are stored in shortcuts.vdf (auto-backed up before every write).",

  // Mod Deploy & Mod Manager Panels
  "mods.deployTitle": "Safe Mod & Localization Deployment",
  "mods.autoBackupBadge": "Auto-Backup Enabled",
  "mods.destRoot": "Destination Root",
  "mods.gameDir": "Game Directory",
  "mods.protonPfx": "Proton pfx",
  "mods.optionalSubpath": "Optional Subpath (relative)",
  "mods.dropPrompt": "Drop a .zip mod/Vietnamese patch or single file here",
  "mods.dropHint":
    "Any overwritten files are automatically backed up before writing",
  "mods.replaceSelection": "Click or drop another file to replace selection",
  "mods.extractZip": "Extract .zip archive",
  "mods.stripTopDir": "Strip single top-level folder",
  "mods.detectedRootHint":
    'Detected wrapping folder {dir}/ — auto-enabled "Strip single top-level folder" so files extract directly into the target directory.',
  "mods.zeroOverwriteHint":
    '0 existing game files were overwritten. If this patch or localization does not appear in-game, restore the backup below and verify the subpath or "Strip single top-level folder" option.',
  "mods.deployBtn": "Deploy to {target}",
  "mods.deployingPct": "Deploying ({pct}%)...",
  "mods.detectedTitle": "Detected Mods & Loaders",
  "mods.backupsTitle": "Mod Deployment Backups",
  "mods.noBackups": "No mod backups recorded for this game yet.",
  "mods.restoreBtn": "Restore",
  "mods.restoringBtn": "Restoring...",
  "mods.controlsTitle": "Mod Controls & Quick Settings",
  "mods.switchesSection": "1-Click Mod Switches",
  "mods.workshopSection": "Steam Workshop Mods",
  "mods.configsSection": "Mod Config Files",
  "mods.configBtn": "Config",

  // Flatpak Panel
  "flatpak.title": "Flatpak Manager (Flathub)",
  "flatpak.installedCount": "{count} installed",
  "flatpak.updateAll": "Update All ({count})",
  "flatpak.upToDate": "Up to date",
  "flatpak.presetsLabel": "Popular Steam Deck Apps (1-click install)",
  "flatpak.searchPlaceholder":
    "Search Flathub (e.g. vesktop, protonup, firefox)...",
  "flatpak.searching": "Searching...",
  "flatpak.searchBtn": "Search",
  "flatpak.clearBtn": "Clear",
  "flatpak.resultsTitle": "Flathub Results ({count})",
  "flatpak.noResults": "No matching Flatpak apps found.",
  "flatpak.connectPrompt": "Connect to your Steam Deck to manage Flatpak apps.",
  "flatpak.empty": "No user/system Flatpak apps reported yet.",
  "flatpak.updateBtn": "Update",
  "flatpak.installedBadge": "Installed",

  // AppImage Panel
  "appimage.title": "AppImage & Non-Steam Shortcuts",
  "appimage.savedCount": "{count} saved",
  "appimage.dropPrompt": "Drop a .AppImage file here or click to choose",
  "appimage.dropDesc":
    "Streams directly to {dir}, applies chmod +x, and registers in Steam shortcuts.vdf",
  "appimage.shortcutName": "Steam Shortcut Name (optional)",
  "appimage.registerCheckbox": "Register as Non-Steam Game in Gaming Mode",
  "appimage.uploadBtn": "Upload & Install",
  "appimage.uploadingPct": "Uploading ({pct}%)...",
  "appimage.empty": "No .AppImage files found in {dir} yet.",

  // VPN View
  "vpn.activeBadge": "Active: {name}",
  "vpn.offBadge": "VPN Off",
  "vpn.setupBtn": "Setup",
  "vpn.connectBest": "Connect Best",
  "vpn.connectingBest": "Connecting Best...",
  "vpn.liveServersTitle":
    "Live VPN Gate Servers (Verified Reachable from Deck)",
  "vpn.reachableStats": "{reachable} reachable / {tested} tested",
  "vpn.refreshLive": "Refresh Live List",
  "vpn.fastestBadge": "#1 Fastest",
  "vpn.savedProfilesTitle": "Saved OpenVPN Profiles & Custom .ovpn Import",
  "vpn.dropOvpn": "Drop custom .ovpn files here or click to import",
  "vpn.noSavedProfiles": "No saved OpenVPN profiles yet.",
  "vpn.onLabel": "On",
  "vpn.offLabel": "Off",
} as const;

export type TranslationKey = keyof typeof en;
