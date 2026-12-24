# Code Standards

## General

- Keep modules small, focused, and single-purpose.
- Fix root causes rather than layering workarounds.
- Keep desktop UI logic (`app/`) cleanly separated from SteamOS system operations (`agent/`).

## TypeScript (`app/src/`)

- Strict mode (`"strict": true`) is required throughout the project.
- Avoid `any`; define explicit interfaces for all protocol payloads, Deck telemetry, and Steam library items.
- Validate external responses and WebSocket messages at system boundaries before updating UI state.

## Rust (`agent/` & `app/src-tauri/`)

- Handle errors explicitly using `Result<T, E>` (`anyhow` for binaries, `thiserror` for typed protocol/domain errors). Never use `.unwrap()` or `.expect()` in production request/input paths.
- Use `tokio` async tasks cleanly; never block the WebSocket/input loop with synchronous I/O or subprocess waits.
- Ensure all subprocess invocations (e.g., `flatpak`, `systemctl`, `df`) pass explicit argument arrays rather than shell-interpolated strings to prevent command injection.

## Styling

- Use CSS custom property tokens defined in `context/ui-context.md` — no hardcoded hex values in components.
- Follow the border radius scale and compact spacing conventions.

## Protocol & File Operations

- Canonicalize and validate all file paths on the agent before reading, writing, or deleting.
- Stream large file transfers (AppImages, mod packs) rather than buffering entire files in memory.
- Always return consistent, structured JSON error responses (`{ code, message, details? }`).

## File Organization

- `app/` — Tauri v2 desktop client (`src/` frontend + `src-tauri/` Rust host)
- `agent/` — Rust `deck-agent` daemon for SteamOS
- `protocol/` — Shared protocol documentation / schemas
- `scripts/` — Bootstrap and deployment scripts for Steam Deck
- `context/` — Project specifications and progress tracking
