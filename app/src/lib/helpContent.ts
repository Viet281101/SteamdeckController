import type { NavTab } from "@/lib/activeTabStore";

export interface GamerMission {
  id: string;
  title: string;
  subtitle: string;
  badge: string;
  actionLabel: string;
  tab?: NavTab;
  actionKind?: "copy_web_url";
}

export interface HelpFaqItem {
  id: string;
  tag: "PIN" | "Mods" | "Phone" | "Controls" | "Steam";
  question: string;
  answer: string;
  actionTab?: NavTab;
  actionLabel?: string;
}

export interface QuickCommandItem {
  id: string;
  label: string;
  description: string;
  command: string;
}

export const GITHUB_ISSUES_URL =
  "https://github.com/Viet281101/SteamdeckController/issues";

/**
 * Task-oriented "Quick Missions" for gamers.
 * Add new entries here whenever major features are added in future phases.
 */
export const GAMER_MISSIONS: GamerMission[] = [
  {
    id: "remote-type",
    title: "Type Passwords & Use Mouse in Game",
    subtitle:
      "Paste long logins, type with your laptop keyboard, or press Steam / (...) buttons without leaving Gaming Mode.",
    badge: "Controls",
    actionLabel: "Open Remote",
    tab: "remote",
  },
  {
    id: "install-mods",
    title: "Install Mods or Localization Patches",
    subtitle:
      "Drag & drop .zip mods onto any Steam or Non-Steam game. Original files are backed up automatically for 1-click undo.",
    badge: "Mods",
    actionLabel: "Open Games & Mods",
    tab: "games",
  },
  {
    id: "use-phone",
    title: "Control Your Deck From a Phone",
    subtitle:
      "Zero app install required. Open your Deck's LAN link in Safari or Chrome on any phone or tablet on the same Wi-Fi.",
    badge: "Zero Install",
    actionLabel: "Copy Phone Link",
    actionKind: "copy_web_url",
  },
  {
    id: "free-space",
    title: "Free Up SSD / microSD Space",
    subtitle:
      "See what's filling your storage and safely wipe leftover files from uninstalled games without touching Non-Steam saves.",
    badge: "Storage",
    actionLabel: "Open Maintenance",
    tab: "maintenance",
  },
  {
    id: "apps-vpn",
    title: "Install Apps or Toggle VPN",
    subtitle:
      "1-click install Vesktop, ProtonUp-Qt, Heroic, or switch VPN Gate servers right from your couch.",
    badge: "Apps & VPN",
    actionLabel: "Open Apps",
    tab: "apps",
  },
  {
    id: "pin-devices",
    title: "Change PIN or Kick a Device",
    subtitle:
      "Set a memorable 6-digit PIN or instantly disconnect a borrowed phone or laptop from your Steam Deck.",
    badge: "Security",
    actionLabel: "Open Security",
    tab: "security",
  },
];

export const HELP_FAQS: HelpFaqItem[] = [
  {
    id: "forgot-pin",
    tag: "PIN",
    question: "I forgot my 6-digit PIN — where do I find it?",
    answer:
      "Open 'DeckController Info' right inside Steam Gaming Mode (added automatically during setup) to pop up your PIN and LAN address on screen. You can also change your PIN anytime in the Security tab.",
    actionTab: "security",
    actionLabel: "Go to Security",
  },
  {
    id: "mod-broke-game",
    tag: "Mods",
    question: "A mod or patch broke my game — how do I undo it?",
    answer:
      "Open Games & Mods, pick your game, scroll to Mod Deployment Backups, and click Restore. It restores your original files and removes the mod files automatically.",
    actionTab: "games",
    actionLabel: "Go to Games & Mods",
  },
  {
    id: "pointer-lock-esc",
    tag: "Controls",
    question: "My mouse cursor is trapped in the Remote tab — how do I exit?",
    answer:
      "Just press the Esc key once to release your mouse cursor. Held keys and buttons are also released automatically if you switch windows.",
  },
  {
    id: "steam-vdf-restart",
    tag: "Steam",
    question: "I added an AppImage or Launch Options, why isn't it in Steam?",
    answer:
      "Steam only reloads added shortcuts and launch options when it restarts. Go to Power → Restart Steam on your Deck and it will appear immediately.",
  },
  {
    id: "phone-local-hostname",
    tag: "Phone",
    question: "steamdeck.local:39420 won't open on my phone?",
    answer:
      "Some Android browsers don't support '.local' links. Use the direct IP link shown in the Phone & Setup tab (for example http://192.168.1.95:39420/) instead.",
  },
  {
    id: "steamos-updates",
    tag: "Steam",
    question: "Will a SteamOS update erase this app or my mod backups?",
    answer:
      "No! Everything stays safely inside your Deck's home folder and survives SteamOS system updates automatically.",
  },
  {
    id: "desktop-vs-web",
    tag: "Phone",
    question: "Should I use the Desktop App or the Phone/Browser Web UI?",
    answer:
      "Use the Web UI when you want quick access on a phone, tablet, or friend's laptop with zero install. Use the Desktop App when you want automatic Deck discovery and full keyboard/mouse control without browser shortcuts getting in the way.",
  },
];

export const QUICK_COMMANDS: QuickCommandItem[] = [
  {
    id: "update-agent",
    label: "Install or Update on Steam Deck",
    description:
      "Run in Steam Deck Konsole to install or update (keeps your PIN & paired devices).",
    command:
      "curl -fsSL https://raw.githubusercontent.com/Viet281101/SteamdeckController/main/scripts/install-on-deck.sh | bash",
  },
  {
    id: "show-info",
    label: "Show PIN & LAN Address",
    description: "Prints your 6-digit PIN and browser links.",
    command: "~/.local/bin/deck-agent info",
  },
  {
    id: "uninstall-agent",
    label: "Uninstall deck-agent",
    description:
      "Removes the background service while keeping your mod backups safe.",
    command:
      "curl -fsSL https://raw.githubusercontent.com/Viet281101/SteamdeckController/main/scripts/install-on-deck.sh | bash -s -- --uninstall",
  },
];
