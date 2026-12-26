# Progress Tracker

Update this file after every meaningful implementation change.

## Current Phase

- **Phase 4: Onboarding Flow, Home Dashboard & Deck Health Foundation** (Complete — All Units 4.1–4.4 implemented)

## Current Goal

- Phase 4 complete (Units 4.1, 4.2, 4.3, 4.4). Ready for `make install-agent` + end-to-end hardware verification on Steam Deck.

## Completed

- Defined product vision, goals, and 4 core feature modules in `context/project-overview.md`.
- Designed system architecture, SteamOS persistence model, pairing auth, and invariants in `context/architecture.md`.
- Defined dark-first UI tokens, typography, and layout patterns in `context/ui-context.md`.
- Established Rust/TypeScript coding standards and workflow rules.
- Created open-source `README.md` with demo media placeholder.
- Defined v1 WebSocket/discovery contract in `protocol/protocol.md`.
- Scaffolded `agent/` (`deck-agent` Rust crate: `config.rs`, `mdns.rs`, `protocol.rs`, `uinput.rs`, `ws.rs`, `main.rs`).
- Created SSH bootstrap script `scripts/install-agent.sh`.
- Scaffolded `app/` (Tauri v2 + React + TypeScript + Tailwind CSS v4 + `shadcn/ui` primitives + `RemoteInputView` + `discover_decks` mDNS command) and verified `npm run build` passes cleanly.
- Verified `cargo check` passes cleanly on both `agent/` and `app/src-tauri/`.
- Implemented **Unit 2.1 (OpenVPN & VPN Gate Switcher):** added Bearer auth ([`http_auth.rs`](agent/src/http_auth.rs)), `nmcli` OpenVPN profile manager ([`vpn.rs`](agent/src/vpn.rs)), `/api/vpn/*` routes in [`main.rs`](agent/src/main.rs), HTTP client ([`api.ts`](app/src/lib/api.ts)), and [`AppsVpnView.tsx`](app/src/components/AppsVpnView.tsx) with `.ovpn` drag-and-drop import, 1-click connect/disconnect, and delete. Verified `make check` passes cleanly.
- Hardened **Phase 1** before continuing Phase 2: expanded browser keycode parsing (`KeyA–Z`, `Digit0–9`, `F1–F12`, modifiers, navigation/punctuation), added `release_all` on blur/disconnect (authenticated only), fixed `QAM` button release ordering, fixed WebSocket reconnect race condition in `useDeckSocket`, made `discover_decks` async with IPv4 preference + deduplication and wired mDNS **Scan** button into `App.tsx`, extracted `DeckButton` component, set `0600` permissions on `config.toml`, added unit tests (`make test`), and added `.gitignore`.
- Implemented **Unit 2.2 (Flatpak Manager):** added WebSocket `task_progress` broadcast channel in [`protocol.rs`](agent/src/protocol.rs) & [`ws.rs`](agent/src/ws.rs), async `flatpak` manager in [`flatpak.rs`](agent/src/flatpak.rs) (`/api/flatpak/installed`, `/search`, `/install`, `/update`, `/uninstall` with live progress streaming, parallel `has_update` detection, and unit tests), Flatpak client in [`api.ts`](app/src/lib/api.ts), and [`FlatpakPanel.tsx`](app/src/components/FlatpakPanel.tsx) (1-click presets, Flathub search, installed list with `Up to date` / `Update` states, `Update All`, live task banner).
- Implemented **Unit 2.3 (Streaming File Transfer & AppImage -> `shortcuts.vdf`):** added lossless binary VDF parser/writer with timestamped backups & atomic writes in [`shortcuts.rs`](agent/src/shortcuts.rs), streaming multipart upload/download + AppImage installer with path canonicalization/root checks in [`files.rs`](agent/src/files.rs), XHR upload-progress client in [`api.ts`](app/src/lib/api.ts), and [`AppImagePanel.tsx`](app/src/components/AppImagePanel.tsx) in [`AppsVpnView.tsx`](app/src/components/AppsVpnView.tsx).
- Implemented **Unit 3.1 (Steam Library & Launch Options Editor):** added lossless Valve text VDF/ACF parser & atomic `localconfig.vdf` writer with timestamped backups in [`steam_vdf.rs`](agent/src/steam_vdf.rs), Steam library/manifest scanner and `/api/games` + `/api/games/{app_id}/launch-options` routes in [`games.rs`](agent/src/games.rs) & [`main.rs`](agent/src/main.rs), frontend client in [`api.ts`](app/src/lib/api.ts), and [`GamesModsView.tsx`](app/src/components/GamesModsView.tsx) wired into [`App.tsx`](app/src/App.tsx).
- Implemented **Unit 3.2 (Safe Mod & Localization Deployment with Backups):** added streaming multipart staging, `.zip` extraction (Zip Slip / symlink / traversal guards + optional `strip_top_dir`), automatic pre-overwrite backups with `manifest.json`, and 1-click rollback restore in [`mods.rs`](agent/src/mods.rs) (`/api/games/{app_id}/mods/deploy`, `/backups`, `/backups/{backup_id}/restore`), XHR upload-progress client in [`api.ts`](app/src/lib/api.ts), and [`ModDeployPanel.tsx`](app/src/components/ModDeployPanel.tsx) with Tauri native drag-and-drop inside [`GamesModsView.tsx`](app/src/components/GamesModsView.tsx).
- Implemented **Unit 3.3 (Storage Breakdown & Orphaned Data Cleaner):** added symlink-safe storage breakdown (`df -B1` + category sizing across SSD/microSD) and orphan scanner/cleaner protecting `AppID 0` and Non-Steam shortcuts (`shortcuts.vdf` / `>= 0x80000000`) in [`maintenance.rs`](agent/src/maintenance.rs) & [`shortcuts.rs`](agent/src/shortcuts.rs), API client in [`api.ts`](app/src/lib/api.ts), and [`MaintenanceView.tsx`](app/src/components/MaintenanceView.tsx) with backdrop-blur confirmation modal wired into [`App.tsx`](app/src/App.tsx).
- Implemented **Unit 3.4 (System Telemetry & Embedded Mini PTY Terminal):** added Linux `/sys` & `/proc` telemetry collector (`/api/telemetry`) in [`telemetry.rs`](agent/src/telemetry.rs), authenticated `portable-pty` WebSocket shell (`/ws/terminal`) with resize & disconnect cleanup in [`terminal.rs`](agent/src/terminal.rs), live telemetry pills in the top status bar of [`App.tsx`](app/src/App.tsx), and `@xterm/xterm` interactive [`TerminalView.tsx`](app/src/components/TerminalView.tsx).
- Polished **Phase 3 UX & Real-World Mod Support:** added hybrid local `librarycache`/grid + Steam CDN game thumbnails ([`GameThumbnail.tsx`](app/src/components/GameThumbnail.tsx)), Non-Steam shortcuts (`shortcuts.vdf`) integration, ModEngine2/DLL 1-click toggles & Simple Mode config editor ([`mod_config.rs`](agent/src/mod_config.rs), [`ModManagerPanel.tsx`](app/src/components/ModManagerPanel.tsx)), Vietnamese patch detection, split `Apps` and `VPN` sidebar tabs, split-pane independent scrolling in `Games & Mods`, instant `SizeOnDisk`-based storage scan + tab caching, and lazy keep-alive tab switching.
- Fixed **Tab-Switching Lag & Re-render Churn:** removed `WEBKIT_DISABLE_COMPOSITING_MODE=1` from `make dev` (added `make dev-sw` fallback), removed `startTransition` deferral on tab clicks, wrapped all tab views in `React.memo` with `[contain:layout_style]`, isolated `TelemetryPills` polling in [`App.tsx`](app/src/App.tsx), and stabilized Tauri `onDragDropEvent` listeners via `activeRef` in [`AppImagePanel.tsx`](app/src/components/AppImagePanel.tsx), [`VpnView.tsx`](app/src/components/VpnView.tsx), and [`ModDeployPanel.tsx`](app/src/components/ModDeployPanel.tsx).
- Implemented **Unit 4.1 (Connection Gate & Smart Auto-Connect Flow):** created centered [`ConnectionGate.tsx`](app/src/components/ConnectionGate.tsx) landing screen (big **Connect to Steam Deck** mDNS scan CTA, discovered Deck cards, inline 6-digit PIN pairing, collapsible manual `host:port` & setup guide), upgraded [`useDeckSocket.ts`](app/src/hooks/useDeckSocket.ts) with 4.5s connect timeout & automatic background reconnect on mid-session drops, simplified the connected top status bar + non-intrusive reconnecting banner in [`App.tsx`](app/src/App.tsx), fixed Linux window close delay in [`lib.rs`](app/src-tauri/src/lib.rs), fixed disabled primary button contrast in [`button.tsx`](app/src/components/ui/button.tsx), and enabled arbitrary mod file drag-and-drop in [`lib.rs`](app/src-tauri/src/lib.rs).
- Implemented **Unit 4.2 (Extended Diagnostics, Playtime & Notable Logs API):** added normalized Diagnostics Snapshot endpoint `GET /api/overview` in [`overview.rs`](agent/src/overview.rs) (device/SteamOS/kernel/Wi-Fi/VPN info, Battery Health % / cycle count / power draw / temp, multi-sensor `hwmon` CPU/GPU/NVMe temps & fan RPM, RAM/Swap/Loadavg, storage volume summary, top/recent games), added bounded/classified `journalctl` endpoint `GET /api/logs/notable` in [`logs.rs`](agent/src/logs.rs), extended [`games.rs`](agent/src/games.rs) with `playtime_forever_mins`, `playtime_2wks_mins`, and `last_played` from `localconfig.vdf`, added unit tests, and added TypeScript API types/clients in [`api.ts`](app/src/lib/api.ts).
- Implemented **Unit 4.3 (Home / Overview Hero Tab) & Unit 4.4 (Rule-Based Health Insights):** created local rule-based health evaluator & JSON snapshot exporter in [`healthInsights.ts`](app/src/lib/healthInsights.ts), built [`HomeView.tsx`](app/src/components/HomeView.tsx) (Hero Device Card, Deck Health Insights with 1-click tab jumps, Battery & Power with Charge Limit/Passthrough labels, Thermals & Fan, Memory & Storage, Most Played / Recently Played games strip with click-through to `Games & Mods`, and Notable System Logs feed), wired **Home** as the default landing tab in [`App.tsx`](app/src/App.tsx) & [`GamesModsView.tsx`](app/src/components/GamesModsView.tsx), and upgraded tab switching to zero-reflow stacked visibility layers (`activeTabStore.ts`).
- Implemented **Games & Mods Clarity + Steam Workshop Support:** filtered unrelated ModEngine2 template configs (`config_armoredcore6.toml`, `config_darksouls3.toml`, etc.) by selected game, parsed `external_dlls` & `dll/`/`dlls/` folders with humanized display names and auto-paired `.toml`/`.ini` config buttons, separated Mod Configs from collapsible Loader & Advanced Configs, and added Steam Workshop mod scanning (`appworkshop_<AppID>.acf` + `content/<AppID>` + `modinfo.lua` / `descriptor.mod` / JSON / XML metadata) in [`mod_config.rs`](agent/src/mod_config.rs) & [`ModManagerPanel.tsx`](app/src/components/ModManagerPanel.tsx).

## In Progress

- None — Phase 4 (Units 4.1–4.4) complete on branch `feat/phase-4-onboarding-home-health`; ready for Steam Deck hardware test (`make install-agent` + `make dev`).

## Next Up

### Phase 4: Onboarding Flow, Home Dashboard & Deck Health Foundation

1. **Unit 4.1 — Connection Gate & Smart Auto-Connect Flow (`app/`):**
   - Add centered `ConnectionGate` landing screen on startup (auto-scan mDNS, prominent **Scan & Connect** CTA, discovered Deck cards, inline 6-digit PIN pairing, collapsible manual `host:port` input & quick setup hint).
   - Add smart auto-connect in `useDeckSocket` when saved `host` + `token` exist; distinguish initial connection (Connection Gate) from mid-session disconnects (non-intrusive reconnecting banner preserving tab state).
   - Simplify connected top status bar in `App.tsx` (status badge, telemetry pills, Disconnect button).
2. **Unit 4.2 — Extended Diagnostics, Playtime & Notable Logs API (`agent/`):**
   - Extend telemetry / add `GET /api/overview` returning a normalized **Diagnostics Snapshot** (device/OS/kernel/Wi-Fi/VPN info, Battery Health % via `energy_full`/`energy_full_design`, `cycle_count`, power draw `W`, battery temp, multi-sensor `hwmon` CPU/GPU/NVMe temps + fan RPM, SSD/microSD free-space summary).
   - Extend `games.rs` to parse `playtime_forever_mins`, `playtime_2wks_mins`, and `last_played` from `localconfig.vdf` for Top/Recently Played games.
   - Add `logs.rs` (`GET /api/logs/notable`) reading filtered `journalctl` warnings/errors (last 7 days, bounded & timed out), categorized into `gpu`, `storage`, `thermal`, `memory`, `steam`, `agent` with severity & repeat counts.
   - Add unit tests for all new parsers and classifiers.
3. **Unit 4.3 — Home / Overview Hero Tab (`app/`):**
   - Add **Home** as the first sidebar tab and default landing view after connecting (`HomeView.tsx`).
   - Include Hero Device Card (model, SteamOS/kernel, uptime, latency, Wi-Fi/VPN, quick actions), System Health Grid (Battery & Power, Thermals & Fan, Memory & Storage), Most Played & Recent Games strip (click-through to `Games & Mods`), and Notable Logs feed.
4. **Unit 4.4 — Rule-Based Health Insights (Maintenance Advisor Foundation):**
   - Define structured `HealthInsight` schema (`id`, `severity`, `category`, `title`, `summary`, `recommended_action`, `target_tab`) evaluated locally against the Diagnostics Snapshot (low storage < 15%, battery health < 80% or hot charging, high CPU/GPU temps or thermal throttling, repeated `amdgpu`/OOM/SD I/O errors).
   - Add **Export Diagnostics Snapshot (JSON)** action on Home to support debugging and future Phase 5 AI Maintenance Advisor integration.

### Post-Phase 4 / Backlog

- End-to-end hardware verification on Steam Deck (`make install-agent` + `make dev`).
- Release packaging & CI/CD (`.github/workflows`, cross-platform Tauri builds, demo screenshots/GIF in `README.md`).

## Open Questions

- None. All initial planning questions are resolved.

## Confirmed Decisions

- **Primary Laptop OS:** **Ubuntu (Linux)** first for development & daily use, while keeping `app/` (Tauri v2) cross-platform compatible for **Windows** and **macOS** in the future.
- **VPN Stack on Deck:** **OpenVPN** (including **VPN Gate** `.ovpn` profiles). The VPN Switch module should support importing/uploading `.ovpn` profiles, switching between saved profiles, and toggling OpenVPN connections without leaving Gaming Mode.
- **Bootstrap Preference:** **SSH push from laptop** via `scripts/install-agent.sh` (build/upload binary, install `systemd --user` service, and configure `/dev/uinput` `udev` rule).

## Architecture Decisions

- **Tauri v2 + Rust Agent:** Chosen over Electron + Python to keep the desktop installer lightweight (~10–20 MB) and compile `deck-agent` into a single static binary that requires zero runtime dependencies on SteamOS.
- **`/dev/uinput` Input Injection:** Chosen over X11/Wayland GUI automation so keyboard, mouse, and gamepad inputs work reliably inside SteamOS Gaming Mode (`gamescope`).
- **`/home/deck/` Persistence:** All agent binaries, configs, and `systemd --user` units live under `/home/deck/` so SteamOS immutable rootfs updates do not wipe them.

## Session Notes

- Phase 3 (Units 3.1–3.4: Steam Library & Launch Options, Safe Mod/Patch Deployment & Rollback, Storage Breakdown & Orphan Cleaner, Live Telemetry & PTY Terminal) completed on `feat/phase-3-games-maintenance` and verified with `make format-check && make lint && make test && make check`.
