#!/usr/bin/env bash
set -euo pipefail

# One-liner installer / updater for SteamDeck Controller (`deck-agent`) on SteamOS.
# Usage (on Steam Deck Konsole or SSH):
#   curl -fsSL https://raw.githubusercontent.com/Viet281101/SteamdeckController/main/scripts/install-on-deck.sh | bash
#   curl -fsSL ... | DECK_AGENT_VERSION=v0.1.0 bash
#   ./scripts/install-on-deck.sh --uninstall

REPO="${DECK_AGENT_REPO:-Viet281101/SteamdeckController}"
VERSION="${DECK_AGENT_VERSION:-latest}"
ASSET_NAME="deck-agent-linux-x86_64-musl"
BIN_DIR="${HOME}/.local/bin"
BIN_PATH="${BIN_DIR}/deck-agent"
INFO_UI_PATH="${BIN_DIR}/deck-agent-info-ui"
SERVICE_DIR="${HOME}/.config/systemd/user"
SERVICE_PATH="${SERVICE_DIR}/deck-agent.service"
CONFIG_DIR="${HOME}/.config/deck-agent"
CONFIG_PATH="${CONFIG_DIR}/config.toml"
UDEV_RULE_PATH="/etc/udev/rules.d/99-uinput-deck.rules"

if [[ "${1:-}" == "--uninstall" ]]; then
  echo "==> Stopping and removing deck-agent..."
  systemctl --user disable --now deck-agent.service 2>/dev/null || true
  rm -f "$SERVICE_PATH" "$BIN_PATH" "$INFO_UI_PATH"
  systemctl --user daemon-reload 2>/dev/null || true
  echo "==> Removed binary and systemd user service."
  echo "    Config & mod backups were preserved under:"
  echo "      - $CONFIG_DIR"
  echo "      - ${HOME}/.local/share/deck-agent"
  exit 0
fi

if [[ -n "${1:-}" ]]; then
  VERSION="$1"
fi

ARCH="$(uname -m)"
if [[ "$ARCH" != "x86_64" ]]; then
  echo "Error: Unsupported architecture '$ARCH' (expected x86_64)." >&2
  exit 1
fi

for cmd in curl sha256sum systemctl; do
  if ! command -v "$cmd" >/dev/null 2>&1; then
    echo "Error: Required command '$cmd' not found." >&2
    exit 1
  fi
done

if [[ "$VERSION" == "latest" ]]; then
  BASE_URL="https://github.com/${REPO}/releases/latest/download"
else
  BASE_URL="https://github.com/${REPO}/releases/download/${VERSION}"
fi

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

echo "==> Downloading ${ASSET_NAME} (${VERSION}) from ${REPO}..."
curl -fL --progress-bar "${BASE_URL}/${ASSET_NAME}" -o "${TMP_DIR}/${ASSET_NAME}"
curl -fsSL "${BASE_URL}/${ASSET_NAME}.sha256" -o "${TMP_DIR}/${ASSET_NAME}.sha256"

echo "==> Verifying SHA-256 checksum..."
(cd "$TMP_DIR" && sha256sum -c "${ASSET_NAME}.sha256")

echo "==> Installing binary to ${BIN_PATH}..."
mkdir -p "$BIN_DIR" "$SERVICE_DIR" "$CONFIG_DIR"
install -m 0755 "${TMP_DIR}/${ASSET_NAME}" "${BIN_PATH}.new"
mv -f "${BIN_PATH}.new" "$BIN_PATH"

# Install Gaming Mode friendly PIN/URL viewer shortcut script
cat > "$INFO_UI_PATH" <<'EOF'
#!/usr/bin/env bash
INFO="$("$HOME/.local/bin/deck-agent" info 2>&1)"
if command -v kdialog >/dev/null 2>&1; then
  kdialog --title "DeckController — Pairing Info" --msgbox "$INFO"
elif command -v zenity >/dev/null 2>&1; then
  zenity --info --title="DeckController — Pairing Info" --no-markup --text="$INFO"
else
  printf '%s\n\nPress Enter to close...' "$INFO"
  read -r _
fi
EOF
chmod 0755 "$INFO_UI_PATH"

# First-time setup: let the user pick a memorable 6-digit PIN (works even over `curl | bash`)
if [[ ! -f "$CONFIG_PATH" ]]; then
  CHOSEN_PIN="${DECK_AGENT_PIN:-}"
  if [[ -z "$CHOSEN_PIN" && -r /dev/tty ]]; then
    echo ""
    echo "==> First-time Pairing PIN setup"
    for _ in 1 2 3; do
      printf "    Choose a 6-digit Pairing PIN (or press Enter for random): " > /dev/tty
      IFS= read -r CHOSEN_PIN < /dev/tty || CHOSEN_PIN=""
      if [[ -z "$CHOSEN_PIN" ]]; then
        break
      fi
      if [[ "$CHOSEN_PIN" =~ ^[0-9]{6}$ ]]; then
        break
      fi
      echo "    PIN must be exactly 6 digits (e.g. 123456). Please try again." > /dev/tty
      CHOSEN_PIN=""
    done
  fi
  if [[ -n "$CHOSEN_PIN" && "$CHOSEN_PIN" =~ ^[0-9]{6}$ ]]; then
    "$BIN_PATH" set-pin "$CHOSEN_PIN" >/dev/null
  fi
fi

# Register "DeckController Info" Non-Steam shortcut so gamers can view PIN inside Gaming Mode
"$BIN_PATH" register-info-shortcut "$INFO_UI_PATH" >/dev/null 2>&1 || true

echo "==> Writing systemd --user service (${SERVICE_PATH})..."
cat > "$SERVICE_PATH" <<'EOF'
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
EOF

# Only touch udev rule / input group if not already configured (avoids sudo prompt on updates)
NEED_UDEV=0
if [[ ! -f "$UDEV_RULE_PATH" ]]; then
  NEED_UDEV=1
fi
if ! id -nG "$USER" | tr ' ' '\n' | grep -qx "input"; then
  NEED_UDEV=1
fi

if [[ "$NEED_UDEV" -eq 1 ]]; then
  PASSWD_STATUS="$(passwd -S "$USER" 2>/dev/null | awk '{print $2}' || true)"
  if [[ "$PASSWD_STATUS" == "NP" || "$PASSWD_STATUS" == "L" ]]; then
    echo ""
    echo "============================================================"
    echo " One-time password needed on your Steam Deck!"
    echo "============================================================"
    echo " SteamOS does not set a sudo password by default."
    echo " Remote Input (/dev/uinput) needs a one-time sudo permission."
    if [[ -r /dev/tty ]]; then
      echo ""
      echo "==> Let's set your Steam Deck password right now (type it twice):"
      if passwd < /dev/tty; then
        PASSWD_STATUS="$(passwd -S "$USER" 2>/dev/null | awk '{print $2}' || true)"
      fi
    fi
    if [[ "$PASSWD_STATUS" == "NP" || "$PASSWD_STATUS" == "L" ]]; then
      echo ""
      echo " To allow Remote Input (/dev/uinput), please run:"
      echo "   passwd"
      echo " in Konsole to create a password, then re-run this installer."
      echo "============================================================"
      exit 1
    fi
  fi
  echo "==> Configuring /dev/uinput udev rule (may prompt for your Steam Deck sudo password)..."
  echo 'KERNEL=="uinput", MODE="0660", GROUP="input", TAG+="uaccess", OPTIONS+="static_node=uinput"' \
    | sudo tee "$UDEV_RULE_PATH" >/dev/null
  sudo usermod -aG input "$USER"
  sudo udevadm control --reload-rules
  sudo udevadm trigger /dev/uinput || true
else
  echo "==> /dev/uinput udev rule & input group already configured."
fi

echo "==> Enabling and restarting deck-agent.service..."
systemctl --user daemon-reload
systemctl --user enable --now deck-agent.service
systemctl --user restart deck-agent.service

sleep 1

echo ""
"$BIN_PATH" info
echo ""
echo "Tip: Open 'DeckController Info' in Steam Gaming Mode (after restarting Steam)"
echo "     or run '~/.local/bin/deck-agent info' anytime if you forget your PIN."

LAN_IP="$(hostname -I 2>/dev/null | awk '{print $1}' || true)"
PORT="$(grep -E '^port\s*=' "$CONFIG_PATH" 2>/dev/null | awk -F= '{gsub(/[[:space:]]/, "", $2); print $2}' || true)"
PORT="${PORT:-39420}"
if [[ -n "$LAN_IP" ]] && command -v qrencode >/dev/null 2>&1; then
  echo ""
  echo "Scan with your phone to open the Web UI:"
  qrencode -t ANSIUTF8 "http://${LAN_IP}:${PORT}/" || true
fi
