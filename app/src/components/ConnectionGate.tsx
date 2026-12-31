import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  AlertCircle,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  HelpCircle,
  KeyRound,
  Loader2,
  Plug,
  Radar,
  Terminal,
  Wifi,
} from "lucide-react";
import { LanguageSelector } from "@/components/LanguageSelector";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/lib/i18n";
import { copyTextToClipboard, isEmbeddedWebUi, isTauri } from "@/lib/platform";
import {
  type ConnectionState,
  type ConnectOptions,
} from "@/hooks/useDeckSocket";

export interface DiscoveredDeck {
  name: string;
  host: string;
  port: number;
}

interface ConnectionGateProps {
  host: string;
  setHost: (host: string) => void;
  status: ConnectionState;
  hasSavedSession: boolean;
  error: string | null;
  rateLimitUntil: number | null;
  clearError: () => void;
  onConnect: (targetHost?: string, options?: ConnectOptions) => void;
  onDisconnect: () => void;
  onPair: (pin: string) => void;
}

export function ConnectionGate({
  host,
  setHost,
  status,
  hasSavedSession,
  error,
  rateLimitUntil,
  clearError,
  onConnect,
  onDisconnect,
  onPair,
}: ConnectionGateProps) {
  const { t } = useI18n();
  const tauriRuntime = isTauri();
  const embeddedWeb = isEmbeddedWebUi();
  const [scanning, setScanning] = useState(false);
  const [discovered, setDiscovered] = useState<DiscoveredDeck[]>([]);
  const [scanNote, setScanNote] = useState<string | null>(null);
  const [pinInput, setPinInput] = useState("");
  const [showManual, setShowManual] = useState(!tauriRuntime && !embeddedWeb);
  const [showSetupHelp, setShowSetupHelp] = useState(false);
  const [copiedCmd, setCopiedCmd] = useState(false);
  const [lockoutSecs, setLockoutSecs] = useState(0);
  const initialScanRanRef = useRef(false);
  const pinInputRef = useRef<HTMLInputElement | null>(null);

  const installCmd =
    "curl -fsSL https://raw.githubusercontent.com/Viet281101/SteamdeckController/main/scripts/install-on-deck.sh | bash";

  useEffect(() => {
    if (!rateLimitUntil) {
      setLockoutSecs(0);
      return;
    }
    const update = () => {
      const remaining = Math.ceil((rateLimitUntil - Date.now()) / 1000);
      if (remaining <= 0) {
        setLockoutSecs(0);
        return false;
      }
      setLockoutSecs(remaining);
      return true;
    };
    if (!update()) return;
    const timer = window.setInterval(() => {
      if (!update()) {
        window.clearInterval(timer);
      }
    }, 500);
    return () => window.clearInterval(timer);
  }, [rateLimitUntil]);

  const scanDecks = useCallback(
    async (autoConnectSingle: boolean) => {
      setScanning(true);
      setScanNote(null);
      clearError();
      try {
        const decks = await invoke<DiscoveredDeck[]>("discover_decks", {
          timeoutMs: 1500,
        });
        setDiscovered(decks);
        if (decks.length === 1) {
          const target = `${decks[0].host}:${decks[0].port}`;
          setHost(target);
          if (autoConnectSingle) {
            onConnect(target);
          } else {
            setScanNote(t("gate.foundNamedOnLan", { name: decks[0].name }));
          }
        } else if (decks.length === 0) {
          setScanNote(t("gate.noDecksFound"));
          if (autoConnectSingle) {
            setShowManual(true);
          }
        }
      } catch {
        setScanNote(t("gate.autoDiscoverNeedsDesktop"));
        setShowManual(true);
      } finally {
        setScanning(false);
      }
    },
    [clearError, onConnect, setHost, t],
  );

  // Passive background mDNS scan on first mount (Tauri desktop only)
  useEffect(() => {
    if (!tauriRuntime || initialScanRanRef.current) return;
    if (status === "disconnected" && !hasSavedSession) {
      initialScanRanRef.current = true;
      void scanDecks(false);
    }
  }, [hasSavedSession, scanDecks, status, tauriRuntime]);

  useEffect(() => {
    if (status === "pairing_required") {
      setPinInput("");
    }
  }, [status]);

  // Auto-focus and select PIN text when a pairing attempt fails so user can retype immediately
  useEffect(() => {
    if (status === "pairing_required" && error && pinInputRef.current) {
      pinInputRef.current.focus();
      pinInputRef.current.select();
    }
  }, [error, status]);

  const friendlyError = (() => {
    if (!error) return null;
    if (error.startsWith("INVALID_PIN:")) return t("gate.errInvalidPin");
    if (error.startsWith("PAIRING_LOCKED:")) return t("gate.errPairingLocked");
    if (error.startsWith("RATE_LIMITED:")) return t("gate.errRateLimited");
    if (error.startsWith("UNAUTHORIZED:")) return t("gate.errSessionExpired");
    return error;
  })();

  const handleSubmitPin = () => {
    if (lockoutSecs > 0 || pinInput.trim().length < 4) return;
    onPair(pinInput);
  };

  return (
    <div className="relative flex h-screen w-screen flex-col items-center justify-center bg-[var(--bg-base)] p-6 text-[var(--text-primary)]">
      {/* Top-right Language Selector */}
      <div className="absolute right-4 top-4">
        <LanguageSelector variant="compact" align="right" />
      </div>

      <div className="w-full max-w-md space-y-6">
        {/* Brand Hero */}
        <div className="flex flex-col items-center text-center space-y-3">
          <div className="flex h-14 w-14 items-center justify-center rounded-xl border border-[var(--accent-primary)]/30 bg-[var(--accent-primary)]/10 text-[var(--accent-primary)] shadow-lg shadow-[var(--accent-primary)]/5">
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="h-7 w-7"
              aria-hidden="true"
            >
              <rect x="2" y="6.5" width="20" height="11" rx="3.5" />
              <rect
                x="7"
                y="9"
                width="10"
                height="6"
                rx="1"
                strokeWidth="1.5"
              />
              <circle
                cx="4.6"
                cy="10.2"
                r="0.6"
                fill="currentColor"
                stroke="none"
              />
              <circle
                cx="19.4"
                cy="10.2"
                r="0.6"
                fill="currentColor"
                stroke="none"
              />
              <circle
                cx="4.6"
                cy="13.4"
                r="0.5"
                fill="currentColor"
                stroke="none"
              />
              <circle
                cx="19.4"
                cy="13.4"
                r="0.5"
                fill="currentColor"
                stroke="none"
              />
            </svg>
          </div>
          <div className="space-y-1">
            <h1 className="text-xl font-semibold tracking-tight">
              DeckController
            </h1>
            <p className="text-sm text-[var(--text-muted)]">
              {t("gate.subtitle")}
            </p>
          </div>
        </div>

        {/* Main Centered Connection Card */}
        <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 space-y-5">
          {status === "connecting" ? (
            <div className="flex flex-col items-center py-4 text-center space-y-4">
              <div className="flex h-12 w-12 items-center justify-center rounded-full border border-[var(--accent-primary)]/30 bg-[var(--accent-primary)]/10">
                <Loader2 className="h-6 w-6 animate-spin text-[var(--accent-primary)]" />
              </div>
              <div className="space-y-1">
                <p className="text-sm font-medium">
                  {t("gate.connectingToDeck")}
                </p>
                <p className="font-mono text-xs text-[var(--text-muted)]">
                  {host}
                </p>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={onDisconnect}
              >
                {t("common.cancel")}
              </Button>
            </div>
          ) : status === "pairing_required" ? (
            <div className="space-y-4">
              <div className="flex items-start gap-3">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--accent-primary)]/30 bg-[var(--accent-primary)]/10 text-[var(--accent-primary)]">
                  <KeyRound className="h-4 w-4" />
                </div>
                <div className="min-w-0 space-y-0.5">
                  <h2 className="text-sm font-semibold">
                    {t("gate.pairTitle")}
                  </h2>
                  <p className="text-xs text-[var(--text-muted)]">
                    {t("gate.pairHint")}
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-between rounded-md border border-[var(--border-default)] bg-[var(--bg-base)] px-3 py-1.5 text-xs">
                <span className="text-[var(--text-muted)]">
                  {t("gate.target")}
                </span>
                <span className="font-mono text-[var(--text-primary)]">
                  {host}
                </span>
              </div>

              <Input
                ref={pinInputRef}
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                autoComplete="one-time-code"
                value={pinInput}
                onChange={(e) => {
                  const digits = e.target.value.replace(/\D/g, "").slice(0, 6);
                  setPinInput(digits);
                  if (error) clearError();
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") handleSubmitPin();
                }}
                placeholder="000000"
                className="h-11 text-center font-mono text-lg tracking-[0.35em]"
                maxLength={6}
                autoFocus
              />

              {friendlyError && (
                <div className="flex items-start gap-2 rounded-md border border-[var(--state-error)]/40 bg-[var(--state-error)]/10 px-3 py-2 text-xs text-[var(--state-error)]">
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>{friendlyError}</span>
                </div>
              )}

              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  className="flex-1"
                  onClick={onDisconnect}
                >
                  {t("common.back")}
                </Button>
                <Button
                  type="button"
                  className="flex-[2]"
                  onClick={handleSubmitPin}
                  disabled={lockoutSecs > 0 || pinInput.trim().length < 4}
                >
                  {lockoutSecs > 0 ? (
                    t("gate.lockedOut", { seconds: lockoutSecs })
                  ) : (
                    <>
                      {t("gate.pairBtn")}
                      <ArrowRight className="h-4 w-4" />
                    </>
                  )}
                </Button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Primary Single Big CTA */}
              {tauriRuntime ? (
                <Button
                  type="button"
                  size="lg"
                  className="h-12 w-full text-sm font-semibold"
                  onClick={() => void scanDecks(true)}
                  disabled={scanning}
                >
                  <Radar
                    className={`h-5 w-5 ${scanning ? "animate-spin" : ""}`}
                  />
                  {scanning ? t("gate.scanning") : t("gate.connectBtn")}
                </Button>
              ) : (
                <Button
                  type="button"
                  size="lg"
                  className="h-12 w-full text-sm font-semibold"
                  onClick={() => onConnect(host)}
                  disabled={!host.trim()}
                >
                  <Plug className="h-5 w-5" />
                  {embeddedWeb
                    ? t("gate.connectToHost", { host })
                    : t("gate.connectBtn")}
                </Button>
              )}

              {/* Quick reconnect to last saved host if available */}
              {hasSavedSession && host && discovered.length === 0 && (
                <Button
                  type="button"
                  variant="secondary"
                  className="w-full justify-between"
                  onClick={() => onConnect(host)}
                  disabled={scanning}
                >
                  <span className="flex items-center gap-2 truncate">
                    <Plug className="h-4 w-4 shrink-0 text-[var(--accent-primary)]" />
                    <span className="truncate font-mono text-xs">{host}</span>
                  </span>
                  <Badge variant="default" className="text-[10px]">
                    {t("gate.lastConnected")}
                  </Badge>
                </Button>
              )}

              {/* Discovered Steam Decks on LAN */}
              {discovered.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-medium text-[var(--text-muted)]">
                    {t("gate.foundOnLan")}
                  </p>
                  <div className="space-y-1.5">
                    {discovered.map((d) => {
                      const target = `${d.host}:${d.port}`;
                      return (
                        <button
                          key={target}
                          type="button"
                          onClick={() => {
                            setHost(target);
                            onConnect(target);
                          }}
                          className="flex w-full items-center justify-between rounded-lg border border-[var(--border-default)] bg-[var(--bg-elevated)] px-3 py-2.5 text-left transition-colors hover:border-[var(--accent-primary)]/60 cursor-pointer"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <Wifi className="h-4 w-4 shrink-0 text-[var(--state-success)]" />
                            <div className="min-w-0">
                              <div className="truncate text-sm font-medium">
                                {d.name}
                              </div>
                              <div className="truncate font-mono text-xs text-[var(--text-muted)]">
                                {target}
                              </div>
                            </div>
                          </div>
                          <ArrowRight className="h-4 w-4 shrink-0 text-[var(--accent-primary)]" />
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Error or Scan Note */}
              {friendlyError && (
                <div className="flex items-start gap-2 rounded-md border border-[var(--state-error)]/40 bg-[var(--state-error)]/10 px-3 py-2 text-xs text-[var(--state-error)]">
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>{friendlyError}</span>
                </div>
              )}
              {!friendlyError && scanNote && (
                <p className="text-center text-xs text-[var(--text-muted)]">
                  {scanNote}
                </p>
              )}

              {/* Secondary Collapsible Controls */}
              <div className="border-t border-[var(--border-default)] pt-3 space-y-2.5">
                <div className="flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => setShowManual((prev) => !prev)}
                    className="flex items-center gap-1 text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                  >
                    {showManual ? (
                      <ChevronDown className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5" />
                    )}
                    {t("gate.manualToggle")}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowSetupHelp((prev) => !prev)}
                    className="flex items-center gap-1 text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                  >
                    <HelpCircle className="h-3.5 w-3.5" />
                    {t("gate.setupToggle")}
                  </button>
                </div>

                {showManual && (
                  <div className="flex gap-2">
                    <Input
                      value={host}
                      onChange={(e) => {
                        setHost(e.target.value);
                        if (error) clearError();
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && host.trim()) {
                          onConnect(host);
                        }
                      }}
                      placeholder="steamdeck.local:39420"
                      className="h-9 font-mono text-xs"
                    />
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      className="h-9 shrink-0"
                      onClick={() => onConnect(host)}
                      disabled={!host.trim()}
                    >
                      <Plug className="h-3.5 w-3.5" />
                      {t("common.connect")}
                    </Button>
                  </div>
                )}

                {showSetupHelp && (
                  <div className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-base)] p-3 text-xs text-[var(--text-muted)] space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 font-medium text-[var(--text-primary)]">
                        <Terminal className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                        {t("gate.setupTitle")}
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="h-6 px-2 text-[11px]"
                        onClick={async () => {
                          const ok = await copyTextToClipboard(installCmd);
                          if (ok) {
                            setCopiedCmd(true);
                            window.setTimeout(() => setCopiedCmd(false), 2000);
                          }
                        }}
                      >
                        {copiedCmd ? (
                          <>
                            <Check className="h-3 w-3 text-[var(--state-success)]" />
                            {t("gate.copied")}
                          </>
                        ) : (
                          <>
                            <Copy className="h-3 w-3" />
                            {t("gate.copy")}
                          </>
                        )}
                      </Button>
                    </div>
                    <p>{t("gate.setupHint")}</p>
                    <pre className="overflow-x-auto rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-1.5 font-mono text-[11px] text-[var(--text-primary)]">
                      {installCmd}
                    </pre>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
