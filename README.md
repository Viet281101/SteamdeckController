# SteamDeck Controller

[![CI](https://img.shields.io/github/actions/workflow/status/Viet281101/SteamdeckController/ci.yml?branch=main&label=CI)](https://github.com/Viet281101/SteamdeckController/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/Viet281101/SteamdeckController?include_prereleases)](https://github.com/Viet281101/SteamdeckController/releases)
[![License](https://img.shields.io/github/license/Viet281101/SteamdeckController)](LICENSE)
![Code Size](https://img.shields.io/github/languages/code-size/Viet281101/SteamdeckController)
![Languages](https://img.shields.io/github/languages/count/Viet281101/SteamdeckController)
![Created At](https://img.shields.io/github/created-at/Viet281101/SteamdeckController)

Control, mod, and maintain your Steam Deck from any laptop, phone, or tablet on your LAN — **without ever leaving Gaming Mode**.

<!-- Demo Showcase: Drop your GIF, video link, or screenshots below -->
<!-- ![SteamDeck Controller Demo](docs/assets/demo.gif) -->
> *Demo video & screenshots coming soon.*

## Highlights

- **Remote Input in Gaming Mode:** Type, paste, use mouse Pointer Lock, and press Steam / `...` buttons via `/dev/uinput`.
- **Games, Mods & Localization:** Drag-and-drop mod/patch `.zip`s with automatic backups, 1-click rollback, ModEngine2/DLL toggles, and Launch Options editing.
- **Apps & VPN:** 1-click Flathub installs, `.AppImage` → Steam shortcut deployment, and OpenVPN / VPN Gate switching.
- **Deck Health & Maintenance:** Live battery/thermal diagnostics, orphaned `compatdata` / `shadercache` cleanup, and an embedded mini terminal.
- **Desktop App + Zero-Install Web UI:** Lightweight Tauri v2 desktop app or open `http://steamdeck.local:39420/` directly from any browser on LAN.

## Quick Install

Run once in Steam Deck **Konsole** (survives SteamOS updates):

```bash
curl -fsSL https://raw.githubusercontent.com/Viet281101/SteamdeckController/main/scripts/install-on-deck.sh | bash
```

Then open **`http://steamdeck.local:39420/`** on your phone/browser or download the Desktop App from [Releases](https://github.com/Viet281101/SteamdeckController/releases).

---

**More Docs:** [Setup & User Guide](docs/GUIDE.md) · [Protocol Spec](protocol/protocol.md) · [Roadmap](context/progress-tracker.md) · [MIT License](LICENSE)
