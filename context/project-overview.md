# SteamDeck Controller

## Overview

**SteamDeck Controller** is a lightweight desktop companion application and SteamOS background agent that lets you control, configure, and maintain a Steam Deck from a nearby laptop over your local network—without ever switching the Steam Deck out of Gaming Mode. It replaces repetitive manual SSH sessions and cumbersome on-screen keyboard typing with a clean, responsive UI for virtual input, one-click app/VPN management, game mod & localization deployment, and storage cleanup.

## Goals

1. **Zero Mode Switching:** Perform all daily setup, app installation, modding, and maintenance tasks while the Steam Deck stays in Gaming Mode (`gamescope`).
2. **Low-Latency Control:** Provide near-instant virtual keyboard, mouse/touchpad, and Steam Deck button input from a laptop.
3. **Streamlined Setup & Modding:** Turn multi-step SSH workflows (installing Flatpaks like Vesktop, deploying AppImages/localized launchers, managing VPNs, copying game mods) into 1-click or drag-and-drop actions.
4. **Lightweight & Update-Safe:** Keep the desktop app minimal (~10–20 MB) and run the Deck agent entirely under `/home/deck/` so it survives SteamOS immutable rootfs updates.

## Core User Flow

1. **One-Time Bootstrap:** Run a single setup script on the Steam Deck to install `deck-agent` in `/home/deck/.local/bin/` and enable its `systemd --user` service.
2. **Auto-Connect:** Open **SteamDeck Controller** on the laptop; it discovers the Deck automatically via mDNS (`_deckcontrol._tcp.local`) or connects via a saved IP/hostname and pairing token.
3. **Control & Setup:** Switch between focused workspace tabs (Remote Input, Apps & VPN, Games & Mods, Maintenance, Terminal) to type, transfer files, install apps, or clean up storage while watching the Deck right next to you.

## Features

### 1. Remote Input
- **Live Keyboard & Mouse Control:** Type directly from the laptop keyboard, send key combinations, or toggle **Mouse Control** (Pointer Lock) to forward laptop mouse movement, clicks, and scroll directly to the Deck (press `Esc` to release).
- **Paste & Send:** Instantly paste passwords, URLs, or commands from the laptop clipboard to the Deck.
- **Virtual Deck Controls:** Trigger `Steam`, `Quick Access (...)`, `D-Pad`, and `A/B/X/Y` buttons from the desktop UI.

### 2. Apps, Launchers & VPN Manager
- **Flatpak Manager:** Search, install, update, and remove Flathub apps (e.g., Vesktop, ProtonUp-Qt, Heroic) with live progress.
- **AppImage & Localized Launcher Installer:** Drag and drop `.AppImage` files or launcher archives to `/home/deck/Applications`, auto-apply `chmod +x`, and register them as Non-Steam Games in `shortcuts.vdf` with Proton options.
- **VPN Switch:** Toggle OpenVPN connections, import/switch `.ovpn` profiles (e.g., VPN Gate, custom OpenVPN servers), and view connection status at a glance without leaving Gaming Mode.

### 3. Games, Mods & Localization
- **Human-Readable Game Library:** Parse Steam's `libraryfolders.vdf` and `appmanifest_*.acf` to list installed games by name rather than raw `AppID`.
- **Safe Mod & Patch Deployment:** Drag and drop mods or Vietnamese localization patches directly into the game directory or `compatdata/<AppID>/pfx`, with automatic backup of overwritten files.
- **Launch Options Editor:** Edit Steam launch options (e.g., `WINEDLLOVERRIDES`) cleanly from the laptop.

### 4. Maintenance & Diagnostics
- **Storage Breakdown:** Visualize internal SSD and microSD usage across Games, `compatdata`, `shadercache`, and user directories.
- **Orphaned Data Cleaner:** Detect and remove leftover `compatdata` and `shadercache` folders belonging to uninstalled games.
- **System Telemetry & Mini Terminal:** Monitor battery, CPU/GPU temperature, and RAM, plus an embedded PTY terminal for ad-hoc commands.

## Scope

### In Scope
- Lightweight cross-platform desktop client (Tauri v2 + React/TypeScript).
- Single-binary Rust background agent (`deck-agent`) for SteamOS.
- Virtual input injection via Linux `/dev/uinput`.
- LAN auto-discovery (mDNS), paired authentication, file transfer, Flatpak/VPN/VDF/cleanup automation, and embedded terminal.

### Out of Scope
- Low-latency video/audio game streaming (use Steam Link or Sunshine/Moonlight for screen mirroring).
- Cloud relay or remote control over the public internet (LAN / local VPN only).
- Modifying or bypassing SteamOS root filesystem protections.

## Success Criteria

1. A user can type, paste text, and navigate SteamOS Gaming Mode from their laptop with no perceptible lag.
2. Installing a Flatpak app (e.g., Vesktop), toggling a VPN, or adding an AppImage to Steam completes in a single workflow without opening Desktop Mode.
3. Orphaned `compatdata`/`shadercache` cleanup accurately identifies uninstalled games and frees space safely with confirmation.
4. `deck-agent` starts automatically on boot and persists across SteamOS updates.
