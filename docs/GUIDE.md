# SteamDeck Controller — Setup & User Guide

Complete installation, connection, and troubleshooting guide for **SteamDeck Controller**.

---

## 1. Install `deck-agent` on Your Steam Deck

Open **Konsole** on your Steam Deck (Desktop Mode) or connect over SSH, then run:

```bash
curl -fsSL https://raw.githubusercontent.com/Viet281101/SteamdeckController/main/scripts/install-on-deck.sh | bash
```

What the installer does:
- Downloads the prebuilt static `deck-agent` binary from GitHub Releases and verifies its SHA-256 checksum.
- Prompts you to **choose your own 6-digit Pairing PIN** on first install (or press Enter for a random PIN).
- Installs everything under `/home/deck/` (`~/.local/bin/deck-agent` + `systemd --user` service) so **SteamOS updates never wipe it**.
- Configures `/dev/uinput` permissions for Gaming Mode input injection.
- Registers a **DeckController Info** shortcut inside Steam Gaming Mode so you can view your PIN & LAN IP anytime without switching back to Desktop Mode.

### Update or Uninstall

- **Update** (preserves your PIN, paired devices, and mod backups): re-run the same 1-line install command above.
- **Uninstall** (preserves config and mod backups):
  ```bash
  curl -fsSL https://raw.githubusercontent.com/Viet281101/SteamdeckController/main/scripts/install-on-deck.sh | bash -s -- --uninstall
  ```

---

## 2. Connect From Any Device

### Option A — Embedded LAN Web UI (Zero Client Install)
Open your browser on any phone, tablet, or laptop on the same Wi-Fi:
- `http://steamdeck.local:39420/`
- Or use your Deck's direct LAN IP (e.g. `http://192.168.1.95:39420/`) if Android/Windows doesn't resolve `.local`.

### Option B — Desktop App (Recommended for Full Remote Control)
Download the latest installer (`.AppImage` / `.deb`, `.msi` / `.exe`, `.dmg`) from [GitHub Releases](https://github.com/Viet281101/SteamdeckController/releases).

The Desktop App adds:
- Automatic LAN discovery (mDNS)
- Full keyboard shortcuts in Remote Input (not intercepted by a browser)
- Direct clipboard read/paste

---

## 3. Useful Commands & Troubleshooting

| Need | How |
| :--- | :--- |
| **Forgot your PIN?** | Open **DeckController Info** in Steam Gaming Mode, or run `~/.local/bin/deck-agent info` |
| **Change PIN via CLI** | `~/.local/bin/deck-agent set-pin 123456` (or change it in the **Security** tab) |
| **AppImage / Launch Options not showing in Steam?** | Restart Steam (`Power → Restart Steam`) so Steam reloads `shortcuts.vdf` / `localconfig.vdf` |
| **Exit mouse Pointer Lock** | Press `Esc` |
| **Undo a mod/patch that broke a game** | Go to **Games & Mods → Mod Deployment Backups → Restore** |

---

## 4. Architecture Overview

```text
┌──────────────────────────┐        mDNS + WebSocket / HTTP        ┌──────────────────────────┐
│  Desktop App (Tauri v2)  │ ◄───────────────────────────────────► │  Steam Deck (Gaming Mode)│
│  or LAN Browser Web UI   │         Local Network (LAN)           │  deck-agent (Rust)       │
└──────────────────────────┘                                       │  /dev/uinput · VDF · CLI │
                                                                   └──────────────────────────┘
```

- **Client (`app/`):** Tauri v2 + React + TypeScript + Tailwind CSS — builds both as a native desktop app and as the embedded LAN Web UI inside `deck-agent`.
- **Deck Agent (`agent/`):** Single static Rust binary (`x86_64-unknown-linux-musl`) running unprivileged under `/home/deck/`.

---

## 5. Developer Setup (Build From Source)

```bash
# Build frontend + static deck-agent (with embedded Web UI) and push over SSH
make install-agent

# Run Tauri desktop app in dev mode
make dev

# Run format check, build check, lint, and unit tests
make format-check && make check && make lint && make test
```
