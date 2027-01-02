# SteamDeck Controller

[![CI](https://img.shields.io/github/actions/workflow/status/Viet281101/SteamdeckController/ci.yml?branch=main&label=CI)](https://github.com/Viet281101/SteamdeckController/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/Viet281101/SteamdeckController?include_prereleases)](https://github.com/Viet281101/SteamdeckController/releases)
[![License](https://img.shields.io/github/license/Viet281101/SteamdeckController)](LICENSE)
![Code Size](https://img.shields.io/github/languages/code-size/Viet281101/SteamdeckController)
![Languages](https://img.shields.io/github/languages/count/Viet281101/SteamdeckController)
![Created At](https://img.shields.io/github/created-at/Viet281101/SteamdeckController)

Control, mod, and maintain your Steam Deck from any laptop, phone, or tablet on your LAN — **without ever leaving Gaming Mode**.

![SteamDeck Controller — Home Dashboard](screenshot/screenshot_1_home.png)

## Highlights

- **Remote Input in Gaming Mode:** Type, paste, use mouse Pointer Lock, and press Steam / `...` buttons via `/dev/uinput`.
- **Games, Mods & Localization:** Drag-and-drop mod/patch `.zip`s with automatic backups, 1-click rollback, ModEngine2/DLL auto-enable & toggles, quick config editing, and Launch Options.
- **Apps, Shortcuts & VPN:** 1-click Flathub installs, `.AppImage` deployment, Steam Non-Steam Shortcuts (`shortcuts.vdf`) manager, and OpenVPN / VPN Gate switching.
- **Deck Health & Maintenance:** Live battery/thermal diagnostics, orphaned `compatdata` / `shadercache` cleanup, and an embedded mini terminal.
- **Desktop App + Zero-Install Web UI:** Lightweight Tauri v2 desktop app or open `http://steamdeck.local:39420/` directly from any browser on LAN.

## Screenshots

| Games, Mods & Config Editor | Remote Input (Gaming Mode) |
| :---: | :---: |
| ![Games & Mods](screenshot/screenshot_3_mods.png) | ![Remote Input](screenshot/screenshot_6_remote.png) |
| **Storage & Orphan Cleaner** | **OpenVPN & VPN Gate** |
| ![Maintenance](screenshot/screenshot_4_maintenance.png) | ![VPN](screenshot/screenshot_2_vpn.png) |

<details>
<summary><b>Embedded Konsole (PTY Terminal)</b></summary>
<br />

![Embedded Terminal](screenshot/screenshot_5_konsole.png)

</details>

## Quick Install

Run once in Steam Deck **Konsole** (survives SteamOS updates):

```bash
curl -fsSL https://raw.githubusercontent.com/Viet281101/SteamdeckController/main/scripts/install-on-deck.sh | bash
```

Then open **`http://steamdeck.local:39420/`** on your phone/browser or download the Desktop App from [Releases](https://github.com/Viet281101/SteamdeckController/releases).

---

**More Docs:** [Setup & User Guide](docs/GUIDE.md) · [Protocol Spec](protocol/protocol.md) · [Roadmap](context/progress-tracker.md) · [MIT License](LICENSE)
