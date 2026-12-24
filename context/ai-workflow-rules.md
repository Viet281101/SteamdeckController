# AI Workflow Rules

## Approach

Build this project incrementally using a spec-driven workflow. The `context/` files define what to build, how to build it, and the current state of progress. Always implement against these specs—do not infer or invent behavior from scratch.

## Scoping Rules

- Work on one feature unit or phase at a time.
- Prefer small, verifiable increments (e.g., WebSocket ping/pong -> `/dev/uinput` key injection -> Flatpak list/install) over large speculative changes.
- Keep `agent/` (SteamOS daemon) and `app/` (Tauri UI) changes cleanly scoped unless verifying an end-to-end vertical slice.

## When to Split Work

Split an implementation step if it combines:

- Multiple unrelated agent subsystems (e.g., `/dev/uinput` injection and Steam VDF parsing in the same step).
- Both new protocol endpoints and complex multi-view UI changes at once.
- Behavior not clearly defined in the `context/` files.

If a change cannot be verified end to end quickly, the scope is too broad—split it.

## Handling Missing Requirements

- Do not invent product behavior not defined in the context files.
- If a requirement is ambiguous, resolve it in the relevant context file before implementing.
- If a requirement is missing, add it as an open question in `context/progress-tracker.md` before continuing.

## Protected Files

Do not modify the following unless explicitly instructed:

- `app/src/components/ui/*` — generated `shadcn/ui` primitive components.
- Third-party library internals and generated lockfiles (except via package managers).

## Keeping Docs in Sync

Update the relevant context file whenever implementation changes:

- System architecture or boundaries (`context/architecture.md`)
- Storage model or security decisions (`context/architecture.md`)
- Code conventions or standards (`context/code-standards.md`)
- Feature scope (`context/project-overview.md`)

## Before Moving to the Next Unit

1. The current unit works end to end within its defined scope.
2. No invariant defined in `context/architecture.md` was violated.
3. `context/progress-tracker.md` reflects the completed work.
4. `cargo check` (for `agent/` and `app/src-tauri/`) and `npm run build` (for `app/`) pass cleanly.
