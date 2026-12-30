import type { NavTab } from "@/lib/activeTabStore";

export interface QuickStartStep {
  step: string;
  title: string;
  summary: string;
}

export interface FeatureGuideItem {
  tab: NavTab;
  title: string;
  summary: string;
  tip: string;
}

export interface HelpFaqItem {
  id: string;
  question: string;
  answer: string;
}

export interface QuickCommandItem {
  id: string;
  label: string;
  description: string;
  command: string;
}

export const GITHUB_ISSUES_URL =
  "https://github.com/Viet281101/SteamdeckController/issues";

export const QUICK_START_STEPS: QuickStartStep[] = [
  {
    step: "1",
    title: "Install once on your Deck",
    summary:
      "Run the 1-line installer in Konsole (Desktop Mode) and pick a 6-digit PIN you'll remember. It survives SteamOS updates automatically.",
  },
  {
    step: "2",
    title: "Stay in Gaming Mode",
    summary:
      "Switch back to Gaming Mode and forget Desktop Mode. deck-agent starts automatically in the background every time you boot.",
  },
  {
    step: "3",
    title: "Control from any device",
    summary:
      "Use this Desktop App for full keyboard/mouse shortcuts, or open http://steamdeck.local:39420/ on your phone/tablet browser with zero install.",
  },
];

/**
 * Add new entries here whenever new feature tabs are introduced in future phases.
 */
export const FEATURE_GUIDES: FeatureGuideItem[] = [
  {
    tab: "home",
    title: "Home Dashboard",
    summary:
      "Check battery health, CPU/GPU temps, fan speed, storage free space, recent games, and automated health warnings at a glance.",
    tip: "Click any Health Insight card to jump straight to the fix.",
  },
  {
    tab: "remote",
    title: "Remote Input",
    summary:
      "Type long passwords, paste links, use your laptop mouse (Pointer Lock), or press Steam / QAM (...) buttons right inside Gaming Mode.",
    tip: "Press Esc anytime to exit mouse Pointer Lock.",
  },
  {
    tab: "apps",
    title: "Apps & AppImages",
    summary:
      "Install or update Flathub apps (Vesktop, ProtonUp-Qt, Heroic...) in 1 click, or drag-and-drop .AppImage files straight into Steam.",
    tip: "Restart Steam after adding a new AppImage so it appears in your Library.",
  },
  {
    tab: "vpn",
    title: "VPN Switcher",
    summary:
      "Connect to live VPN Gate servers or drag-and-drop your own .ovpn profiles and toggle VPN on/off without leaving your game.",
    tip: "Great for region-locked games or bypassing slow ISP routing.",
  },
  {
    tab: "games",
    title: "Games, Mods & Localization",
    summary:
      "Drag-and-drop mod .zip files or localization patches onto any Steam / Non-Steam game with automatic backups and 1-click rollback.",
    tip: "You can toggle ModEngine2 / DLL mods and edit Launch Options right here.",
  },
  {
    tab: "maintenance",
    title: "Storage & Maintenance",
    summary:
      "See what is eating your SSD/microSD space and safely clean leftover compatdata & shader caches from uninstalled Steam games.",
    tip: "Non-Steam shortcuts and AppID 0 are automatically protected from cleanup.",
  },
  {
    tab: "security",
    title: "Security & Access Control",
    summary:
      "View every paired laptop or phone, revoke lost/borrowed devices instantly, and set your own custom 6-digit PIN.",
    tip: "Changing or rotating the PIN requires your current PIN and never disconnects already-paired devices.",
  },
  {
    tab: "terminal",
    title: "Mini Terminal",
    summary:
      "Full interactive Steam Deck shell right inside the app whenever you need to run a quick Linux command.",
    tip: "No separate SSH client needed — just open the tab and type.",
  },
];

export const HELP_FAQS: HelpFaqItem[] = [
  {
    id: "forgot-pin",
    question: "I forgot my 6-digit Pairing PIN — how do I check it?",
    answer:
      "Open the 'DeckController Info' shortcut right inside Steam Gaming Mode (added during setup) to pop up your PIN and LAN address. You can also run '~/.local/bin/deck-agent info' in Konsole or the Terminal tab.",
  },
  {
    id: "steam-vdf-restart",
    question:
      "I added an AppImage or edited Launch Options, why isn't it showing in Steam yet?",
    answer:
      "Steam keeps shortcuts.vdf and localconfig.vdf cached in RAM while running. Restart Steam (Power → Restart Steam) so Steam reloads the updated files from disk.",
  },
  {
    id: "pointer-lock-esc",
    question: "How do I release my mouse cursor in the Remote tab?",
    answer:
      "Press the Esc key once to release Pointer Lock. All held virtual keys and gamepad buttons are also released automatically if you switch windows or disconnect.",
  },
  {
    id: "phone-local-hostname",
    question:
      "http://steamdeck.local:39420/ won't open on my phone or Windows PC?",
    answer:
      "Some Android browsers and older Windows setups don't resolve '.local' addresses. Use your Deck's direct LAN IP instead (shown in the top-right bar here, or inside 'DeckController Info' on your Deck), e.g. http://192.168.1.95:39420/.",
  },
  {
    id: "steamos-updates",
    question: "Will a SteamOS update wipe deck-agent or my mod backups?",
    answer:
      "No. Everything (binary, systemd user service, config, and mod backups) lives strictly inside /home/deck/ and never modifies SteamOS's read-only system partition.",
  },
  {
    id: "desktop-vs-web",
    question: "What is the difference between the Desktop App and the Web UI?",
    answer:
      "Both share the exact same interface. The Web UI requires zero installation (great for phones, tablets, or quick access). The Tauri Desktop App adds automatic LAN discovery (mDNS), keeps browser-reserved shortcuts (Ctrl+W, F11) working in Remote Input, and allows direct clipboard paste.",
  },
  {
    id: "mod-broke-game",
    question: "A mod or localization patch broke my game — how do I undo it?",
    answer:
      "Go to Games & Mods → select the game → scroll to Mod Deployment Backups → click Restore on the backup created right before you deployed. Original files are restored and newly added mod files are cleaned up automatically.",
  },
];

export const QUICK_COMMANDS: QuickCommandItem[] = [
  {
    id: "update-agent",
    label: "Install or Update deck-agent (on Steam Deck)",
    description:
      "Run in Steam Deck Konsole to download the latest release (keeps your PIN & paired devices).",
    command:
      "curl -fsSL https://raw.githubusercontent.com/Viet281101/SteamdeckController/main/scripts/install-on-deck.sh | bash",
  },
  {
    id: "show-info",
    label: "Show Pairing PIN & LAN URLs",
    description:
      "Prints your current 6-digit PIN, .local link, and direct LAN IP.",
    command: "~/.local/bin/deck-agent info",
  },
  {
    id: "uninstall-agent",
    label: "Uninstall deck-agent",
    description:
      "Stops and removes the agent & service while preserving your config and mod backups.",
    command:
      "curl -fsSL https://raw.githubusercontent.com/Viet281101/SteamdeckController/main/scripts/install-on-deck.sh | bash -s -- --uninstall",
  },
];
