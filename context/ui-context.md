# UI Context

## Theme

Dark-only technical utility workspace inspired by SteamOS Gaming Mode. Near-black layered surfaces, crisp 1px borders, high-contrast typography, and Steam-inspired cyan/blue accents for active states and primary actions.

## Colors

Define all color tokens as CSS custom properties. Components must reference tokens rather than hardcoded hex values.

| Role              | CSS Variable       | Value     |
| ----------------- | ------------------ | --------- |
| Page background   | `--bg-base`        | `#0b0e14` |
| Surface           | `--bg-surface`     | `#131822` |
| Elevated surface  | `--bg-elevated`    | `#1b2230` |
| Primary text      | `--text-primary`   | `#f1f5f9` |
| Muted text        | `--text-muted`     | `#94a3b8` |
| Primary accent    | `--accent-primary` | `#1a9fff` |
| Border            | `--border-default` | `#232c3d` |
| Error             | `--state-error`    | `#ef4444` |
| Success           | `--state-success`  | `#22c55e` |
| Warning           | `--state-warning`  | `#f59e0b` |

## Typography

| Role      | Font                        | Variable      |
| --------- | --------------------------- | ------------- |
| UI text   | `Inter`, system sans-serif  | `--font-sans` |
| Code/mono | `JetBrains Mono`, monospace | `--font-mono` |

## Border Radius

| Context           | Class        |
| ----------------- | ------------ |
| Inline / small UI | `rounded-md` |
| Cards / panels    | `rounded-lg` |
| Modals / overlays | `rounded-xl` |

## Component Library

`shadcn/ui` built on top of Tailwind CSS. Primitive components live in `app/src/components/ui/`. Prefer adding and composing primitives rather than writing custom low-level controls from scratch.

## Layout Patterns

- **App Shell:** Centered `ConnectionGate` onboarding screen on startup; once connected, a compact desktop window with a fixed left navigation sidebar (Home, Remote, Apps, VPN, Games & Mods, Maintenance, Terminal) and a simplified top status bar.
- **Top Status Bar:** Shows active Deck connection badge, latency/IP, battery %, temperature, and quick VPN toggle.
- **Drop Zones:** Clear dashed-border drag-and-drop surfaces for AppImages, mods, and localization patches.
- **Modals & Confirmations:** Centered overlay with backdrop blur for destructive actions (e.g., deleting orphaned `compatdata`).

## Icons

`Lucide React` stroke-based icons only. Sizes: `h-4 w-4` for inline/nav items, `h-5 w-5` for primary action buttons.
