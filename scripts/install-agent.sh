#!/usr/bin/env bash
set -euo pipefail

export PATH="$HOME/.cargo/bin:$PATH"

DECK_HOST="${1:-deck@steamdeck.local}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
TARGET="x86_64-unknown-linux-musl"
BINARY_PATH="$ROOT_DIR/agent/target/$TARGET/release/deck-agent"

echo "==> Building frontend bundle for embedded LAN Web UI..."
(cd "$ROOT_DIR/app" && npm run build)

echo "==> Building deck-agent (static release + embedded Web UI for SteamOS)..."
cargo build --release --target "$TARGET" --features embed-web --manifest-path "$ROOT_DIR/agent/Cargo.toml"

if [[ ! -f "$BINARY_PATH" ]]; then
  echo "Error: Binary not found at $BINARY_PATH" >&2
  exit 1
fi

echo "==> Preparing directories on $DECK_HOST..."
ssh "$DECK_HOST" "mkdir -p ~/.local/bin ~/.config/systemd/user ~/.config/deck-agent"

echo "==> Uploading deck-agent binary..."
scp "$BINARY_PATH" "$DECK_HOST:~/.local/bin/deck-agent.new"
ssh "$DECK_HOST" "chmod +x ~/.local/bin/deck-agent.new && mv -f ~/.local/bin/deck-agent.new ~/.local/bin/deck-agent"

echo "==> Installing systemd --user service..."
ssh "$DECK_HOST" "cat > ~/.config/systemd/user/deck-agent.service <<'EOF'
[Unit]
Description=SteamDeck Controller Agent
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
ExecStart=%h/.local/bin/deck-agent
Restart=on-failure
RestartSec=3

[Install]
WantedBy=default.target
EOF"

echo "==> Checking /dev/uinput udev rule..."
if ssh "$DECK_HOST" 'test -f /etc/udev/rules.d/99-uinput-deck.rules && id -nG "$USER" | tr " " "\n" | grep -qx input'; then
  echo "==> /dev/uinput udev rule & input group already configured (skipping sudo)."
else
  echo "==> Configuring /dev/uinput udev rule (may prompt for Steam Deck sudo password)..."
  ssh -t "$DECK_HOST" "echo 'KERNEL==\"uinput\", MODE=\"0660\", GROUP=\"input\", TAG+=\"uaccess\", OPTIONS+=\"static_node=uinput\"' | sudo tee /etc/udev/rules.d/99-uinput-deck.rules >/dev/null && sudo usermod -aG input deck && sudo udevadm control --reload-rules && sudo udevadm trigger /dev/uinput"
fi

echo "==> Enabling and restarting deck-agent.service..."
ssh "$DECK_HOST" "systemctl --user daemon-reload && systemctl --user enable --now deck-agent.service && systemctl --user restart deck-agent.service"

sleep 1
echo "==> Done! Embedded Web UI is available on LAN at: http://steamdeck.local:39420/ (or http://<deck-ip>:39420/)"
echo "==> Current config & pairing PIN on $DECK_HOST:"
ssh "$DECK_HOST" "cat ~/.config/deck-agent/config.toml || true"
