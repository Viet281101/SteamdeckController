# Progress Tracker

Update this file after every meaningful implementation change.

## Current Phase

- **Phase 3: Games, Mods & Maintenance** (In Progress — Units 3.1, 3.2 & 3.3 complete)

## Current Goal

- Units 3.1, 3.2 & 3.3 complete. Next: Unit 3.4 (System Telemetry & Mini PTY Terminal).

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

## In Progress

- **Phase 3 (Games, Mods & Maintenance)** on branch `feat/phase-3-games-maintenance`.

## Next Up

1. **Unit 3.4 (System Telemetry & Mini PTY Terminal):** battery, CPU/GPU temperature, RAM bar, and embedded PTY terminal over WebSocket.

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

- Phase 2 PR merged to `main`. Started Phase 3 on `feat/phase-3-games-maintenance`; Unit 3.1 (Steam Library & Launch Options Editor) implemented and verified with `make format-check && make lint && make test && make check`.
