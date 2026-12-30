# SteamDeck Controller

[![CI](https://img.shields.io/github/actions/workflow/status/Viet281101/SteamdeckController/ci.yml?branch=main&label=CI)](https://github.com/Viet281101/SteamdeckController/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/Viet281101/SteamdeckController?include_prereleases)](https://github.com/Viet281101/SteamdeckController/releases)
[![License](https://img.shields.io/github/license/Viet281101/SteamdeckController)](LICENSE)
![Code Size](https://img.shields.io/github/languages/code-size/Viet281101/SteamdeckController)
![Languages](https://img.shields.io/github/languages/count/Viet281101/SteamdeckController)
![Created At](https://img.shields.io/github/created-at/Viet281101/SteamdeckController)

A lightweight companion app and SteamOS background agent to control, configure, mod, and maintain your Steam Deck from any laptop, phone, or tablet on your local network—without ever leaving **Gaming Mode**.

<!-- TODO: Replace placeholder with actual demo screenshot or GIF once captured on Steam Deck -->
<!-- ![SteamDeck Controller Demo](docs/assets/demo.png) -->
> *Demo screenshots coming soon.*

## Features

- **Remote Input in Gaming Mode:** Low-latency virtual keyboard, touchpad (Pointer Lock), clipboard paste-and-send, and Steam Deck buttons (`Steam`, `...`, `D-Pad`, `A/B/X/Y`) powered by Linux `/dev/uinput`.
- **Apps & VPN Management:** One-click Flathub app install/update (e.g., Vesktop, ProtonUp-Qt), drag-and-drop `.AppImage` / custom launcher deployment directly into Steam (`shortcuts.vdf`), and quick OpenVPN / VPN Gate switching.
- **Game Mods & Localization:** Automatically maps Steam `AppID`s and Non-Steam shortcuts to human-readable game titles for drag-and-drop mod/patch installation with automatic file backups, 1-click rollback, ModEngine2/DLL toggles, Steam Workshop inspection, and Launch Options editing.
- **Home Diagnostics & Deck Maintenance:** Battery health, multi-sensor thermals & fan RPM, notable `journalctl` logs, rule-based health insights, storage breakdown across internal SSD and microSD, orphaned `compatdata` / `shadercache` cleanup, live system telemetry, and an embedded mini PTY terminal.
- **Embedded LAN Web UI & Desktop App:** Use the zero-install Web UI served directly by `deck-agent` at `http://steamdeck.local:39420/` from any browser/device, or install the lightweight **Tauri v2** desktop app for full Remote Control shortcuts and mDNS auto-discovery.
- **LAN Security Hardening:** Per-IP PIN brute-force rate limiting, constant-time auth checks, paired device listing & immediate session revocation, pairing PIN rotation, and allowlisted CORS + WebSocket `Origin` validation.

## Quick Start

### 1. Install `deck-agent` on your Steam Deck (1-liner)

Open **Konsole** on your Steam Deck (or SSH into it) and run:

```bash
curl -fsSL https://raw.githubusercontent.com/Viet281101/SteamdeckController/main/scripts/install-on-deck.sh | bash
```

The installer downloads the prebuilt static binary from GitHub Releases, verifies its SHA-256 checksum, lets you **choose your own 6-digit Pairing PIN** during first-time setup, sets up `/dev/uinput` permissions and the `systemd --user` service under `/home/deck/` (survives SteamOS updates), adds a **DeckController Info** shortcut inside Steam Gaming Mode so you can view your PIN & LAN URL anytime without switching to Desktop Mode, and prints your connection info (plus a QR code if `qrencode` is available).

Forgot your PIN later? Open **DeckController Info** in Gaming Mode, or run `~/.local/bin/deck-agent info` in Konsole.

To uninstall later (preserving config and mod backups):

```bash
curl -fsSL https://raw.githubusercontent.com/Viet281101/SteamdeckController/main/scripts/install-on-deck.sh | bash -s -- --uninstall
```

### 2. Connect from Any Device

- **Zero-install Web UI (Windows / macOS / Linux / Phone / Tablet):** Open `http://steamdeck.local:39420/` (or `http://<deck-ip>:39420/`) in your browser and enter the 6-digit PIN.
- **Desktop App (Recommended for full Remote Input & mDNS scan):** Download the latest `.AppImage`/`.deb`, `.msi`/`.exe`, or `.dmg` from **GitHub Releases**.

### Developer Setup (Build from Source)

```bash
# Build frontend + static deck-agent (with embedded Web UI) and push over SSH
make install-agent

# Run Tauri desktop app in dev mode
make dev

# Run format check, lint, unit tests, and build verification
make format-check && make check && make lint && make test
```

## How It Works

```text
┌──────────────────────────┐        mDNS + WebSocket / HTTP        ┌──────────────────────────┐
│  Desktop App (Tauri v2)  │ ◄───────────────────────────────────► │  Steam Deck (Gaming Mode)│
│  or LAN Browser Web UI   │         Local Network (LAN)           │  deck-agent (Rust)       │
└──────────────────────────┘                                       │  /dev/uinput · VDF · CLI │
                                                                   └──────────────────────────┘
```

- **Client (`app/`):** Built with **Tauri v2**, **React**, **TypeScript**, and **Tailwind CSS** — compiles both as a native desktop app (~10–20 MB) and as the embedded LAN Web UI inside `deck-agent`.
- **Deck Agent (`agent/`):** A single static **Rust** binary (`x86_64-unknown-linux-musl`) running as a `systemd --user` service under `/home/deck/`—no runtime dependencies, and survives SteamOS updates.

## Project Status

**Phase 1 (Remote Control)**, **Phase 2 (Apps, VPN & File Transfer)**, **Phase 3 (Games, Mods & Maintenance)**, **Phase 4 (Onboarding, Home Dashboard & Deck Health)**, and **Phase 5 (Security Hardening, Embedded LAN Web UI & CI/CD Distribution)** are complete. See [`context/progress-tracker.md`](context/progress-tracker.md) for details and upcoming backlog items.

## License

[MIT](LICENSE)
