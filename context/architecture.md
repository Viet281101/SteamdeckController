# Architecture Context

## Stack

| Layer            | Technology                            | Role                                                        |
| ---------------- | ------------------------------------- | ----------------------------------------------------------- |
| Desktop Host     | Tauri v2 (Rust)                       | Lightweight native window, file system access, mDNS client  |
| Desktop UI       | React + TypeScript + Vite             | Interactive control panels and state management             |
| Styling          | Tailwind CSS + shadcn/ui + Lucide     | Dark-first UI components and icons                          |
| Deck Agent       | Rust (`deck-agent` single binary)     | SteamOS daemon for input, files, Steam VDF, and maintenance |
| Input Injection  | Linux `/dev/uinput` (`evdev`)         | Virtual keyboard, mouse, and gamepad inside `gamescope`     |
| Transport        | WebSocket + HTTP Multipart            | Real-time input/telemetry/PTY and high-speed file transfer  |
| Discovery        | mDNS (`_deckcontrol._tcp.local`)      | Zero-config LAN discovery of the Steam Deck                 |

## System Boundaries

- `app/` — Tauri v2 desktop client (`src/` React frontend, `src-tauri/` Rust host bridge & mDNS discovery).
- `agent/` — Standalone Rust daemon (`deck-agent`) compiled for `x86_64-unknown-linux-gnu` / `musl` to run on SteamOS, organized by domain layer under `agent/src/`:
  - `core/` — `config`, `http_auth`, `mdns`, `protocol`, `ws`, `web_ui` (`embed-web`)
  - `input/` — `uinput` (`/dev/uinput`), `terminal` (PTY WebSocket shell)
  - `security/` — `access` (rate-limit guard, CORS, Pairing Lock, Audit Log, Exposure Check), `scanner` (SHA-256, VirusTotal, ClamAV)
  - `steam/` — `games`, `steam_vdf`, `shortcuts`, `mods`, `mod_config`, `proton` (GE-Proton), `saves`, `recordings`
  - `apps/` — `flatpak`, `files` (streaming transfer & AppImage), `vpn` (OpenVPN / VPN Gate)
  - `system/` — `telemetry`, `overview`, `logs` (`journalctl`), `maintenance` (storage & orphan cleaner)
- `protocol/` — Shared message schemas/contracts (WebSocket JSON events, REST/upload endpoints, error shapes).
- `scripts/` — One-time Steam Deck bootstrap and `systemd --user` installation scripts.
- `context/` — Product specs, architecture decisions, UI conventions, and progress tracking.

## Storage Model

- **Laptop (Desktop App):** Local JSON/store configuration in the OS app config directory (`tauri-plugin-store`) for saved Deck hosts, pairing tokens, and UI preferences.
- **Steam Deck (`deck-agent`):**
  - Binary: `/home/deck/.local/bin/deck-agent`
  - Service: `/home/deck/.config/systemd/user/deck-agent.service`
  - Config & Pairing State: `/home/deck/.config/deck-agent/config.toml`
  - Mod/Patch Backups: `/home/deck/.local/share/deck-agent/backups/`
  - AppImages & Custom Launchers: `/home/deck/Applications/`
- **Steam Metadata (Read/Write with Backup):**
  - `libraryfolders.vdf`, `appmanifest_*.acf`, and `userdata/<id>/config/shortcuts.vdf`.

## Auth and Access Model

- **LAN-Scoped:** The agent binds to local network interfaces only (no public cloud exposure).
- **Pairing:** Initial connection uses a one-time 6-digit PIN displayed/configured on the Deck (or generated during bootstrap) to exchange a persistent bearer token stored on both devices.
- **Privilege Boundaries:** `deck-agent` runs unprivileged as user `deck`. Access to `/dev/uinput` is granted via a one-time `udev` rule during bootstrap; system-level actions (e.g., certain VPN daemons) only execute via explicit user-approved `sudo` prompts or scoped `sudoers` rules.

## Invariants

1. **Immutable RootFS Respect:** All agent binaries, configs, and backups must live under `/home/deck/`. Never rely on mutable `/usr` modifications that break on SteamOS updates.
2. **Clean Input Release:** Virtual `/dev/uinput` keys/buttons must always emit release events (`value = 0` + `SYN_REPORT`) on disconnect or timeout so keys never get stuck.
3. **Safe File Mutations:** Modifying `shortcuts.vdf` or overwriting game files during mod/patch deployment must create a timestamped backup first.
4. **Non-Blocking Real-Time Path:** Long-running tasks (Flatpak installs, large file uploads, disk scans) must run asynchronously and stream progress over WebSocket without blocking virtual input events.
5. **Path Validation:** All file APIs must canonicalize and validate target paths before reading, writing, or deleting.
