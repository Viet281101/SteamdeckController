export PATH := $(HOME)/.cargo/bin:$(PATH)
DECK_HOST ?= deck@steamdeck.local
AGENT_TARGET ?= x86_64-unknown-linux-musl

.PHONY: help dev dev-sw dev-web build check test lint format format-check install-agent agent-status agent-logs agent-restart clean

help: ## Show available make commands
	@grep -E '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {printf "  \033[36m%-16s\033[0m %s\n", $$1, $$2}'

dev: ## Run Tauri desktop app in dev mode (Linux WebKit GPU-composited)
	cd app && WEBKIT_DISABLE_DMABUF_RENDERER=1 npm run tauri dev

dev-sw: ## Run Tauri desktop app in software-rendering fallback mode
	cd app && WEBKIT_DISABLE_DMABUF_RENDERER=1 WEBKIT_DISABLE_COMPOSITING_MODE=1 npm run tauri dev

dev-web: ## Run React/Vite frontend only
	cd app && npm run dev

build: ## Build release binaries (static deck-agent with embedded Web UI + Tauri desktop app)
	cd app && npm run build
	cargo build --release --target $(AGENT_TARGET) --features embed-web --manifest-path agent/Cargo.toml
	cd app && npm run tauri build

check: ## Run cargo check (agent & Tauri, including embed-web) and frontend TypeScript/Vite build
	cd app && npm run build
	cargo check --manifest-path agent/Cargo.toml
	cargo check --features embed-web --manifest-path agent/Cargo.toml
	cargo check --manifest-path app/src-tauri/Cargo.toml

test: ## Run Rust unit tests (including embed-web)
	cargo test --features embed-web --manifest-path agent/Cargo.toml
	cargo test --manifest-path app/src-tauri/Cargo.toml

lint: ## Run cargo clippy (-D warnings) and TypeScript typecheck
	cargo clippy --manifest-path agent/Cargo.toml --all-targets -- -D warnings
	cargo clippy --features embed-web --manifest-path agent/Cargo.toml --all-targets -- -D warnings
	cargo clippy --manifest-path app/src-tauri/Cargo.toml --all-targets -- -D warnings
	cd app && npx tsc --noEmit

format: ## Format all Rust (rustfmt) and frontend (Prettier) source files
	cargo fmt --manifest-path agent/Cargo.toml
	cargo fmt --manifest-path app/src-tauri/Cargo.toml
	cd app && npm run format

format-check: ## Check Rust and frontend code formatting without modifying files
	cargo fmt --manifest-path agent/Cargo.toml -- --check
	cargo fmt --manifest-path app/src-tauri/Cargo.toml -- --check
	cd app && npm run format:check

install-agent: ## Build and install deck-agent to Steam Deck via SSH (DECK_HOST=deck@steamdeck.local)
	./scripts/install-agent.sh $(DECK_HOST)

agent-status: ## Check deck-agent service status and pairing PIN on Steam Deck
	ssh $(DECK_HOST) "systemctl --user status deck-agent.service --no-pager; echo '--- config.toml ---'; cat ~/.config/deck-agent/config.toml"

agent-logs: ## Stream live deck-agent logs from Steam Deck
	ssh $(DECK_HOST) "journalctl --user -u deck-agent.service -f"

agent-restart: ## Restart deck-agent service on Steam Deck
	ssh $(DECK_HOST) "systemctl --user restart deck-agent.service"

clean: ## Clean build artifacts
	cargo clean --manifest-path agent/Cargo.toml
	cargo clean --manifest-path app/src-tauri/Cargo.toml
	rm -rf app/dist
