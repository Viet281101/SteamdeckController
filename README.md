# SteamDeck Controller

A lightweight desktop companion app and SteamOS background agent to control, configure, mod, and maintain your Steam Deck from a nearby laptop—without ever leaving **Gaming Mode**.

<!-- TODO: Replace placeholder with actual demo screenshot or GIF once MVP is built -->
<!-- ![SteamDeck Controller Demo](docs/assets/demo.png) -->
> *Demo screenshots coming soon.*

## Features

- **Remote Input in Gaming Mode:** Low-latency virtual keyboard, touchpad, clipboard paste-and-send, and Steam Deck buttons (`Steam`, `...`, `D-Pad`, `A/B/X/Y`) powered by Linux `/dev/uinput`.
- **Apps & VPN Management:** One-click Flathub app install/update (e.g., Vesktop, ProtonUp-Qt), drag-and-drop `.AppImage` / custom launcher deployment directly into Steam (`shortcuts.vdf`), and quick VPN toggling.
- **Game Mods & Localization:** Automatically maps Steam `AppID`s to human-readable game titles for drag-and-drop mod/patch installation with automatic file backups and Launch Options editing.
- **Deck Maintenance & Diagnostics:** Storage breakdown across internal SSD and microSD, orphaned `compatdata` / `shadercache` cleanup, live system telemetry, and an embedded mini terminal.

## How It Works

```text
┌──────────────────────────┐        mDNS + WebSocket / HTTP        ┌──────────────────────────┐
│   Laptop Desktop App     │ ◄───────────────────────────────────► │  Steam Deck (Gaming Mode)│
│  (Tauri v2 + React UI)   │         Local Network (LAN)           │  deck-agent (Rust)       │
└──────────────────────────┘                                       │  /dev/uinput · VDF · CLI │
                                                                   └──────────────────────────┘
```

- **Desktop Client (`app/`):** Built with **Tauri v2**, **React**, **TypeScript**, and **Tailwind CSS** for a fast, minimal footprint.
- **Deck Agent (`agent/`):** A single static **Rust** binary running as a `systemd --user` service under `/home/deck/`—no runtime dependencies, and survives SteamOS updates.

## Project Status

**Phase 1 (MVP — Remote Control)**, **Phase 2 (Apps, VPN & File Transfer)**, **Phase 3 (Games, Mods & Maintenance)**, and **Phase 4 (Onboarding Flow, Home Dashboard & Deck Health Foundation)** are complete. See [`context/progress-tracker.md`](context/progress-tracker.md) for the roadmap and current milestones.

## License

[MIT](LICENSE)
