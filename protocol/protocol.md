# SteamDeck Controller Protocol (v1)

Transport:
- **Discovery:** mDNS service `_deckcontrol._tcp.local` (TXT records: `version=1`, `hostname`, `device_id`).
- **Control & Input:** WebSocket at `ws://<host>:<port>/ws` (JSON text frames).
- **File Transfer (Phase 2+):** HTTP Multipart at `http://<host>:<port>/api/...` with `Authorization: Bearer <token>`.

## Error Shape

All structured errors returned over HTTP or WebSocket follow:

```json
{
  "type": "error",
  "code": "UNAUTHORIZED",
  "message": "Invalid or missing bearer token",
  "details": null
}
```

## Authentication & Pairing

1. Client connects to `/ws` and sends either:
   - `{"type":"pair","pin":"123456","client_name":"Ubuntu-Laptop"}` -> receives `{"type":"pair_ok","token":"...","device_name":"steamdeck"}`
   - `{"type":"auth","token":"..."}` -> receives `{"type":"auth_ok","device_name":"steamdeck"}`
2. Unauthenticated connections cannot send input events.

## WebSocket Messages (Client -> Agent)

- `{"type":"ping","ts":1700000000}`
- `{"type":"pair","pin":"123456","client_name":"..."}`
- `{"type":"auth","token":"..."}`
- `{"type":"key_event","key":"KEY_A","pressed":true}`
- `{"type":"text_paste","text":"hello world"}`
- `{"type":"mouse_move","dx":12,"dy":-4}`
- `{"type":"mouse_button","button":"left","pressed":true}`
- `{"type":"mouse_scroll","dy":-1}`
- `{"type":"gamepad_button","button":"STEAM","pressed":true}`
  - Supported `button` values: `STEAM`, `QAM`, `DPAD_UP`, `DPAD_DOWN`, `DPAD_LEFT`, `DPAD_RIGHT`, `A`, `B`, `X`, `Y`, `LB`, `RB`, `LT`, `RT`, `START`, `SELECT`.
- `{"type":"release_all"}` (releases all currently held virtual keys, mouse buttons, and gamepad buttons).

## WebSocket Messages (Agent -> Client)

- `{"type":"pong","ts":1700000000}`
- `{"type":"pair_ok","token":"...","device_name":"..."}`
- `{"type":"auth_ok","device_name":"..."}`
- `{"type":"task_progress","task_id":"flatpak-1","kind":"flatpak","action":"install","target":"dev.vencord.Vesktop","status":"running|done|error","message":"..."}`
- `{"type":"error","code":"...","message":"...","details":null}`

## HTTP API (Phase 2+)

All `/api/*` endpoints require `Authorization: Bearer <token>`.

### OpenVPN / VPN Gate (`/api/vpn`)

- `GET /api/vpn/status` -> `{"nmcli_available":true,"openvpn_plugin_available":true,"ready":true,"has_profiles":false,"active":null}`
- `GET /api/vpn/vpngate` -> fetches live VPN Gate servers, probes TCP reachability from the Deck, and returns reachable servers sorted strongest-first: `{"servers":[{"hostname","profile_name","ip","port","country_short","country_long","speed_mbps","ping_ms","score","sessions"}],"checked_count":24}`
- `POST /api/vpn/vpngate/connect` (`{"hostname":"vpn123"|null,"cleanup_stale":true}`) -> patches OpenVPN 2.6 cipher compatibility, imports & activates the chosen (or #1 fastest) VPN Gate server, and cleans up stale `vpngate-*` profiles.
- `GET /api/vpn/profiles` -> `{"profiles":[{"name":"vpngate-jp","active":false}],"active":null}`
- `POST /api/vpn/profiles` (JSON `{"name":"vpngate-jp","content":"..."}` or multipart `.ovpn` file) -> imports `.ovpn` into NetworkManager (`nmcli`).
- `POST /api/vpn/connect` (`{"name":"vpngate-jp"}`) -> disconnects any active VPN and activates the selected profile.
- `POST /api/vpn/disconnect` -> disconnects the active VPN profile.
- `DELETE /api/vpn/profiles/{name}` -> deletes the saved `.ovpn` profile and NetworkManager connection.

### Flatpak Manager (`/api/flatpak`)

- `GET /api/flatpak/installed` -> `{"apps":[{"app_id":"...","name":"...","version":"...","branch":"...","installation":"user","has_update":false}]}`
- `GET /api/flatpak/search?q=<query>` -> `{"results":[{"app_id":"...","name":"...","description":"...","version":"...","branch":"..."}]}`
- `POST /api/flatpak/install` (`{"app_id":"dev.vencord.Vesktop"}`) -> `202 Accepted` with `{"task_id","action","target","status":"started"}`; streams `task_progress` over WebSocket.
- `POST /api/flatpak/update` (`{"app_id":null}`) -> `202 Accepted`; updates a specific app or all apps and streams `task_progress`.
- `POST /api/flatpak/uninstall` (`{"app_id":"..."}`) -> `202 Accepted`; uninstalls app and streams `task_progress`.

### File Transfer & AppImage Installer (`/api/files`, `/api/appimage`)

- `POST /api/files/upload` (multipart: optional `dir`, required `file`) -> streams chunks directly to disk inside `/home/deck` or `/run/media`; returns `{"path","size_bytes"}`.
- `GET /api/files/download?path=<abs_path>` -> streams file bytes from an allowed path.
- `GET /api/appimage/list` -> `{"apps":[{"filename","path","size_bytes","executable","in_steam"}],"applications_dir":"..."}`
- `POST /api/appimage/install` (multipart: `file`, optional `app_name`, `launch_options`, `add_to_steam`) -> streams `.AppImage` to `/home/deck/Applications/`, applies `chmod 0755`, backs up `shortcuts.vdf`, and registers Non-Steam shortcut.
- `DELETE /api/appimage/{filename}` -> removes `.AppImage` from `/home/deck/Applications/`.

### Steam Games & Launch Options (Phase 3 — `/api/games`)

- `GET /api/games` -> parses Steam `libraryfolders.vdf`, `steamapps/appmanifest_*.acf`, `userdata/<id>/config/localconfig.vdf`, and Non-Steam shortcuts from `userdata/<id>/config/shortcuts.vdf`; returns `{"games":[{"app_id","name","library_path","install_dir","compatdata_dir","compatdata_pfx_dir","has_compatdata","size_on_disk","last_updated","launch_options","is_sd_card","is_tool","is_non_steam","exe_path"}],"libraries":[{"path","label","is_sd_card"}]}`.
- `GET /api/games/{app_id}/artwork` -> serves cached Steam artwork (`image/jpeg` or `image/png`) from `userdata/<id>/config/grid/` (Non-Steam custom art) or `~/.local/share/Steam/appcache/librarycache/`; returns `404` if not cached locally.
- `PUT /api/games/{app_id}/launch-options` (`{"launch_options":"..."}`) -> backs up and atomically updates `LaunchOptions` in `shortcuts.vdf` (for Non-Steam shortcuts) or `localconfig.vdf` (for Steam games); returns `{"app_id","launch_options","users_updated","backup_paths"}`.
- `GET /api/games/{app_id}/mods/detected` -> scans the game/shortcut directory (and common subdirs like `Game/`, `bin/`, `Content/Paks/`) for ModEngine2, Seamless Co-op, DLL injectors (`dinput8.dll`, etc.), BepInEx, and mod folders (`mod/`, `mods/`, `~mods/`, etc.) along with a preview of their contents.
- `GET /api/games/{app_id}/mods/manage` -> discovers ModEngine2 `config_*.toml` mod entries, toggleable `.dll`/`.dll.disabled` mods, and editable `.ini`/`.toml`/`.cfg`/`.json` mod config files.
- `POST /api/games/{app_id}/mods/toggle` -> toggles a ModEngine2 mod entry (`enabled = true/false`, backed up first) or renames a `.dll` mod (`.dll` ↔ `.dll.disabled`).
- `GET /api/games/{app_id}/mods/config?rel_path=...` & `PUT /api/games/{app_id}/mods/config` -> reads and atomically saves mod config files (either line-targeted quick setting updates or raw text) with timestamped backups under `~/.local/share/deck-agent/backups/mod-configs/`.
- `POST /api/games/{app_id}/mods/deploy` (multipart: `file`, optional `target`=`game|compatdata_pfx`, `subpath`, `extract_zip`, `strip_top_dir`) -> streams upload to staging file, validates paths against Zip Slip / symlinks / traversal, backs up overwritten files to `~/.local/share/deck-agent/backups/mods/{app_id}/{backup_id}/` with `manifest.json`, and deploys files; returns `{"app_id","backup_id","target_dir","files_deployed","files_overwritten","files_added","backup_path"}`.
- `GET /api/games/{app_id}/backups` -> lists recorded mod/patch deployment backups for `app_id` (newest first).
- `POST /api/games/{app_id}/backups/{backup_id}/restore` -> restores backed-up original files and removes files added by that deployment; returns `{"app_id","backup_id","files_restored","files_removed"}`.

### Maintenance & Storage (Phase 3 — `/api/maintenance`)

- `GET /api/maintenance/storage` -> returns Internal SSD & mounted microSD volumes (`df -B1`) plus category breakdown (`Steam Games`, `Proton compatdata`, `Shader Cache`, `Applications`, `Deck Agent Backups`): `{"volumes":[{"label","mount_point","is_sd_card","total_bytes","used_bytes","available_bytes"}],"breakdown":[{"category","path","bytes","is_sd_card"}]}`.
- `GET /api/maintenance/orphans` -> scans `compatdata` and `shadercache` across all Steam libraries for uninstalled AppIDs while protecting `0` and Non-Steam shortcut AppIDs (`>= 0x80000000` or in `shortcuts.vdf`): `{"orphans":[{"app_id","kind","path","size_bytes","is_sd_card"}],"total_reclaimable_bytes":0,"installed_app_count":0,"protected_non_steam_count":0}`.
- `POST /api/maintenance/orphans/clean` (`{"paths":["..."]}`) -> re-verifies each canonical path against the live orphan scan (refusing symlinks, installed games, or arbitrary paths) and removes verified orphans: `{"deleted_count":0,"freed_bytes":0,"errors":[]}`.

### System Telemetry & Embedded PTY Terminal (Phase 3 — `/api/telemetry`, `/ws/terminal`)

- `GET /api/telemetry` -> reads Linux `/sys/class/power_supply/BAT*`, `/sys/class/hwmon/*`, `/proc/meminfo`, `/proc/loadavg`, `/proc/uptime`; returns `{"battery_percent":85,"battery_status":"Discharging","cpu_temp_c":58.5,"gpu_temp_c":55.0,"ram_used_mb":5120,"ram_total_mb":16000,"load_1m":0.85,"uptime_secs":3600}`.
- `GET /ws/terminal` (WebSocket PTY) -> first frame must be `{"type":"auth","token":"...","cols":100,"rows":28}`; spawns `$SHELL` inside a real Linux PTY (`portable-pty`) and streams `{"type":"ready","shell":"/bin/bash"}`, `{"type":"output","data":"..."}`, and `{"type":"exit","code":0}`. Client sends `{"type":"input","data":"..."}` and `{"type":"resize","cols":120,"rows":32}`. Child shell is killed on disconnect.

### Security & Paired Devices (Phase 5 — `/api/security`)

- **PIN Rate Limiting:** 5 consecutive failed `pair` attempts from the same IP trigger a temporary lockout (`60s` → `180s` → `300s`), returning WebSocket error `{"type":"error","code":"RATE_LIMITED","message":"...","details":{"retry_after_secs":60}}`.
- **Origin & CORS Policy:** HTTP CORS and WebSocket `Origin` checks permit only Tauri origins, local Vite dev origins, and LAN HTTP origins targeting the agent port.
- `GET /api/security/clients` -> lists paired clients without exposing raw bearer tokens: `{"clients":[{"id","name","paired_at","last_seen_at","last_ip","is_current"}]}`.
- `DELETE /api/security/clients/{client_id}` -> revokes a paired client token in `config.toml` and immediately disconnects its active `/ws` and `/ws/terminal` sessions (releasing held virtual inputs): `{"revoked":true,"client_id":"..."}`.
- `PUT /api/security/pin` (`{"current_pin":"273696","new_pin":"123456"}`) -> verifies `current_pin` (rate-limited via `PairingGuard`), then sets and persists a custom 6-digit numeric pairing PIN in `config.toml` without disconnecting existing paired clients: `{"pairing_pin":"123456"}`.
- `POST /api/security/pin/rotate` (`{"current_pin":"273696"}`) -> verifies `current_pin` (rate-limited via `PairingGuard`), then generates and persists a fresh 6-digit pairing PIN without disconnecting existing paired clients: `{"pairing_pin":"123456"}`.
