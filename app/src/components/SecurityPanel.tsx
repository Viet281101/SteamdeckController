import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  Check,
  Copy,
  KeyRound,
  Laptop,
  Loader2,
  Lock,
  Pencil,
  RefreshCw,
  Shield,
  Unlock,
  UserX,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { useI18n } from "@/lib/i18n";
import { copyTextToClipboard } from "@/lib/platform";
import {
  listPairedClients,
  revokeOtherClients,
  revokePairedClient,
  rotatePairingPin,
  setCustomPairingPin,
  setPairingLock,
  type PairedClientEntry,
} from "@/lib/api";

interface SecurityPanelProps {
  host: string;
  connected: boolean;
  onSecurityChanged?: () => void;
}

function formatRelativeTime(unixSecs: number): string {
  if (!unixSecs) return "Unknown";
  const diff = Math.max(0, Math.floor(Date.now() / 1000) - unixSecs);
  if (diff < 60) return "Just now";
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86400)}d ago`;
}

export function SecurityPanel({
  host,
  connected,
  onSecurityChanged,
}: SecurityPanelProps) {
  const { t } = useI18n();
  const [clients, setClients] = useState<PairedClientEntry[]>([]);
  const [pairingLocked, setPairingLocked] = useState(false);
  const [togglingLock, setTogglingLock] = useState(false);
  const [loading, setLoading] = useState(false);
  const [pinMode, setPinMode] = useState<"none" | "set" | "rotate">("none");
  const [currentPinInput, setCurrentPinInput] = useState("");
  const [customPin, setCustomPin] = useState("");
  const [submittingPin, setSubmittingPin] = useState(false);
  const [newPin, setNewPin] = useState<string | null>(null);
  const [copiedPin, setCopiedPin] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [revokingOthers, setRevokingOthers] = useState(false);
  const [confirmRevokeOthers, setConfirmRevokeOthers] = useState(false);
  const [confirmTarget, setConfirmTarget] = useState<PairedClientEntry | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const otherClientsCount = clients.filter((c) => !c.is_current).length;

  const loadClients = useCallback(async () => {
    if (!connected) return;
    setLoading(true);
    setError(null);
    try {
      const res = await listPairedClients(host);
      setClients(res.clients);
      if (typeof res.pairing_locked === "boolean") {
        setPairingLocked(res.pairing_locked);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load paired devices",
      );
    } finally {
      setLoading(false);
    }
  }, [connected, host]);

  useEffect(() => {
    if (connected) {
      void loadClients();
    }
  }, [connected, loadClients]);

  const closePinForm = () => {
    setPinMode("none");
    setCurrentPinInput("");
    setCustomPin("");
  };

  const handleRotatePin = async () => {
    const cur = currentPinInput.trim();
    if (!/^\d{6}$/.test(cur)) {
      setError("Enter the current 6-digit PIN first.");
      return;
    }
    setSubmittingPin(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await rotatePairingPin(host, cur);
      setNewPin(res.pairing_pin);
      setCopiedPin(false);
      closePinForm();
      setFeedback(
        "Generated a new 6-digit pairing PIN. Existing paired devices remain connected.",
      );
      onSecurityChanged?.();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to rotate pairing PIN",
      );
    } finally {
      setSubmittingPin(false);
    }
  };

  const handleSaveCustomPin = async () => {
    const cur = currentPinInput.trim();
    const cleaned = customPin.trim();
    if (!/^\d{6}$/.test(cur)) {
      setError("Enter the current 6-digit PIN first.");
      return;
    }
    if (!/^\d{6}$/.test(cleaned)) {
      setError("New pairing PIN must be exactly 6 numeric digits.");
      return;
    }
    if (cleaned === cur) {
      setError("New pairing PIN must be different from the current PIN.");
      return;
    }
    setSubmittingPin(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await setCustomPairingPin(host, cur, cleaned);
      setNewPin(res.pairing_pin);
      setCopiedPin(false);
      closePinForm();
      setFeedback(
        "Saved custom 6-digit pairing PIN. Existing paired devices remain connected.",
      );
      onSecurityChanged?.();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to save custom PIN",
      );
    } finally {
      setSubmittingPin(false);
    }
  };

  const handleCopyPin = async () => {
    if (!newPin) return;
    const ok = await copyTextToClipboard(newPin);
    if (ok) {
      setCopiedPin(true);
      window.setTimeout(() => setCopiedPin(false), 2000);
    }
  };

  const executeRevoke = async (client: PairedClientEntry) => {
    setRevokingId(client.id);
    setError(null);
    setFeedback(null);
    try {
      await revokePairedClient(host, client.id);
      setConfirmTarget(null);
      setClients((prev) => prev.filter((c) => c.id !== client.id));
      setFeedback(`Revoked access for "${client.name}".`);
      onSecurityChanged?.();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to revoke paired device",
      );
    } finally {
      setRevokingId(null);
    }
  };

  const handleTogglePairingLock = async (locked: boolean) => {
    setTogglingLock(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await setPairingLock(host, locked);
      setPairingLocked(res.pairing_locked);
      onSecurityChanged?.();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to update Pairing Lock",
      );
    } finally {
      setTogglingLock(false);
    }
  };

  const executeRevokeOthers = async () => {
    setRevokingOthers(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await revokeOtherClients(host);
      setConfirmRevokeOthers(false);
      setClients((prev) => prev.filter((c) => c.is_current));
      setFeedback(
        t("security.revokeOthersSuccess", { count: res.revoked_count }),
      );
      onSecurityChanged?.();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Failed to revoke other paired devices",
      );
    } finally {
      setRevokingOthers(false);
    }
  };

  return (
    <>
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 pb-3">
          <div className="flex items-center gap-2">
            <Shield className="h-4 w-4 text-[var(--accent-primary)]" />
            <CardTitle className="text-sm">Security & Paired Devices</CardTitle>
            <Badge variant="default" className="font-mono text-[10px]">
              {clients.length} paired
            </Badge>
          </div>
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant={pinMode === "set" ? "default" : "secondary"}
              disabled={!connected || submittingPin}
              onClick={() => {
                setError(null);
                setPinMode((prev) => (prev === "set" ? "none" : "set"));
              }}
            >
              <Pencil className="h-3.5 w-3.5" />
              Set PIN
            </Button>
            <Button
              size="sm"
              variant={pinMode === "rotate" ? "default" : "secondary"}
              disabled={!connected || submittingPin}
              onClick={() => {
                setError(null);
                setPinMode((prev) => (prev === "rotate" ? "none" : "rotate"));
              }}
            >
              <KeyRound className="h-3.5 w-3.5" />
              Rotate PIN
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={!connected || loading}
              onClick={() => void loadClients()}
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
              />
              Refresh
            </Button>
          </div>
        </CardHeader>

        <CardContent className="flex flex-col gap-3">
          {/* Pairing Lock Toggle (Public Wi-Fi Mode) */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--border-default)] bg-[var(--bg-base)] px-3.5 py-2.5">
            <div className="flex min-w-0 flex-1 items-start gap-2.5">
              {pairingLocked ? (
                <Lock className="mt-0.5 h-4 w-4 shrink-0 text-[var(--state-warning)]" />
              ) : (
                <Unlock className="mt-0.5 h-4 w-4 shrink-0 text-[var(--text-muted)]" />
              )}
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold text-[var(--text-primary)]">
                    {t("security.pairingLockTitle")}
                  </span>
                  <Badge
                    variant={pairingLocked ? "warning" : "default"}
                    className="px-1.5 py-0 text-[10px]"
                  >
                    {pairingLocked
                      ? t("security.pairingLockedBadge")
                      : t("security.pairingOpenBadge")}
                  </Badge>
                </div>
                <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                  {t("security.pairingLockDesc")}
                </p>
              </div>
            </div>
            <Switch
              checked={pairingLocked}
              disabled={!connected || togglingLock}
              onCheckedChange={(checked) =>
                void handleTogglePairingLock(checked)
              }
              aria-label={t("security.pairingLockTitle")}
            />
          </div>

          {error && (
            <div className="rounded-md border border-[var(--state-error)]/40 bg-[var(--state-error)]/10 px-3 py-2 text-xs text-[var(--state-error)]">
              {error}
            </div>
          )}

          {feedback && (
            <div className="rounded-md border border-[var(--state-success)]/40 bg-[var(--state-success)]/10 px-3 py-2 text-xs text-[var(--state-success)]">
              {feedback}
            </div>
          )}

          {pinMode !== "none" && (
            <div className="flex flex-col gap-3 rounded-lg border border-[var(--border-default)] bg-[var(--bg-base)] p-3.5">
              <div>
                <p className="text-xs font-semibold text-[var(--text-primary)]">
                  {pinMode === "set"
                    ? "Set Custom 6-Digit PIN"
                    : "Confirm PIN Rotation"}
                </p>
                <p className="text-[11px] text-[var(--text-muted)]">
                  Enter your current 6-digit PIN to authorize this change.
                </p>
              </div>
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div className="flex flex-wrap items-end gap-3">
                  <label className="flex flex-col gap-1">
                    <span className="text-[11px] font-medium text-[var(--text-muted)]">
                      Current PIN
                    </span>
                    <Input
                      type="password"
                      value={currentPinInput}
                      onChange={(e) =>
                        setCurrentPinInput(
                          e.target.value.replace(/\D/g, "").slice(0, 6),
                        )
                      }
                      onKeyDown={(e) => {
                        if (
                          e.key === "Enter" &&
                          pinMode === "rotate" &&
                          currentPinInput.length === 6
                        ) {
                          void handleRotatePin();
                        }
                      }}
                      inputMode="numeric"
                      placeholder="••••••"
                      maxLength={6}
                      className="h-9 w-36 text-center font-mono text-sm tracking-[0.3em] placeholder:tracking-[0.25em]"
                      autoFocus
                    />
                  </label>
                  {pinMode === "set" && (
                    <label className="flex flex-col gap-1">
                      <span className="text-[11px] font-medium text-[var(--text-muted)]">
                        New PIN
                      </span>
                      <Input
                        value={customPin}
                        onChange={(e) =>
                          setCustomPin(
                            e.target.value.replace(/\D/g, "").slice(0, 6),
                          )
                        }
                        onKeyDown={(e) => {
                          if (
                            e.key === "Enter" &&
                            currentPinInput.length === 6 &&
                            customPin.length === 6
                          ) {
                            void handleSaveCustomPin();
                          }
                        }}
                        inputMode="numeric"
                        placeholder="000000"
                        maxLength={6}
                        className="h-9 w-36 text-center font-mono text-sm tracking-[0.3em] placeholder:tracking-[0.3em]"
                      />
                    </label>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={submittingPin}
                    onClick={closePinForm}
                  >
                    Cancel
                  </Button>
                  <Button
                    size="sm"
                    disabled={
                      submittingPin ||
                      currentPinInput.length !== 6 ||
                      (pinMode === "set" && customPin.length !== 6)
                    }
                    onClick={() =>
                      void (pinMode === "set"
                        ? handleSaveCustomPin()
                        : handleRotatePin())
                    }
                  >
                    {submittingPin ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Check className="h-3.5 w-3.5" />
                    )}
                    {pinMode === "set" ? "Save PIN" : "Confirm Rotate"}
                  </Button>
                </div>
              </div>
            </div>
          )}

          {newPin && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-[var(--accent-primary)]/40 bg-[var(--accent-primary)]/10 px-3.5 py-2.5">
              <div className="flex items-center gap-2.5">
                <KeyRound className="h-4 w-4 shrink-0 text-[var(--accent-primary)]" />
                <div>
                  <p className="text-xs font-medium text-[var(--text-primary)]">
                    New Pairing PIN
                  </p>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    Use this PIN on another device to pair without SSH.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <span className="rounded bg-[var(--bg-base)] px-2.5 py-1 font-mono text-base font-semibold tracking-[0.25em] text-[var(--text-primary)]">
                  {newPin}
                </span>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => void handleCopyPin()}
                >
                  {copiedPin ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-[var(--state-success)]" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      Copy
                    </>
                  )}
                </Button>
              </div>
            </div>
          )}

          {loading && clients.length === 0 ? (
            <div className="flex items-center justify-center gap-2 py-4 text-xs text-[var(--text-muted)]">
              <Loader2 className="h-4 w-4 animate-spin text-[var(--accent-primary)]" />
              Loading paired devices...
            </div>
          ) : clients.length === 0 ? (
            <p className="py-3 text-center text-xs text-[var(--text-muted)]">
              No paired devices found.
            </p>
          ) : (
            <div className="flex flex-col gap-1.5">
              {otherClientsCount > 0 && (
                <div className="flex justify-end pb-1">
                  <Button
                    size="sm"
                    variant="destructive"
                    disabled={!connected || revokingOthers}
                    onClick={() => setConfirmRevokeOthers(true)}
                  >
                    <UserX className="h-3.5 w-3.5" />
                    {t("security.revokeOthersBtn")} ({otherClientsCount})
                  </Button>
                </div>
              )}
              {clients.map((client) => (
                <div
                  key={client.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-[var(--border-default)] bg-[var(--bg-base)] px-3 py-2"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <Laptop className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate text-xs font-medium text-[var(--text-primary)]">
                          {client.name}
                        </span>
                        {client.is_current && (
                          <Badge
                            variant="success"
                            className="px-1.5 py-0 text-[10px]"
                          >
                            This device
                          </Badge>
                        )}
                      </div>
                      <p className="font-mono text-[11px] text-[var(--text-muted)]">
                        ID {client.id}
                        {client.last_ip ? ` · ${client.last_ip}` : ""} · Last
                        seen {formatRelativeTime(client.last_seen_at)}
                      </p>
                    </div>
                  </div>

                  <Button
                    size="sm"
                    variant={client.is_current ? "destructive" : "secondary"}
                    disabled={revokingId === client.id}
                    onClick={() => {
                      if (client.is_current) {
                        setConfirmTarget(client);
                      } else {
                        void executeRevoke(client);
                      }
                    }}
                  >
                    {revokingId === client.id ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <UserX className="h-3.5 w-3.5" />
                    )}
                    Revoke
                  </Button>
                </div>
              ))}
            </div>
          )}

          <p className="text-[11px] text-[var(--text-muted)]">
            Pairing PIN attempts are rate-limited per IP (5 failed attempts
            trigger a temporary lockout). Revoking a device immediately closes
            its active Remote & Terminal sessions.
          </p>
        </CardContent>
      </Card>

      {confirmRevokeOthers && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 shadow-2xl">
            <div className="flex items-start gap-3">
              <div className="rounded-lg bg-[var(--state-error)]/15 p-2 text-[var(--state-error)]">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div className="flex-1">
                <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                  {t("security.revokeOthersConfirmTitle")}
                </h3>
                <p className="mt-1 text-xs text-[var(--text-muted)]">
                  {t("security.revokeOthersConfirmDesc", {
                    count: otherClientsCount,
                  })}
                </p>
              </div>
            </div>

            <div className="mt-4 flex items-center justify-end gap-2">
              <Button
                size="sm"
                variant="secondary"
                disabled={revokingOthers}
                onClick={() => setConfirmRevokeOthers(false)}
              >
                {t("common.cancel")}
              </Button>
              <Button
                size="sm"
                variant="destructive"
                disabled={revokingOthers}
                onClick={() => void executeRevokeOthers()}
              >
                {revokingOthers ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <UserX className="h-3.5 w-3.5" />
                )}
                {t("security.revokeOthersBtn")}
              </Button>
            </div>
          </div>
        </div>
      )}

      {confirmTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 shadow-2xl">
            <div className="flex items-start gap-3">
              <div className="rounded-lg bg-[var(--state-error)]/15 p-2 text-[var(--state-error)]">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div className="flex-1">
                <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                  Revoke this device?
                </h3>
                <p className="mt-1 text-xs text-[var(--text-muted)]">
                  You are about to revoke{" "}
                  <span className="font-medium text-[var(--text-primary)]">
                    {confirmTarget.name}
                  </span>{" "}
                  (your current session). You will be disconnected immediately
                  and will need the 6-digit pairing PIN to reconnect.
                </p>
              </div>
            </div>

            <div className="mt-4 flex items-center justify-end gap-2">
              <Button
                size="sm"
                variant="secondary"
                disabled={revokingId !== null}
                onClick={() => setConfirmTarget(null)}
              >
                Cancel
              </Button>
              <Button
                size="sm"
                variant="destructive"
                disabled={revokingId !== null}
                onClick={() => void executeRevoke(confirmTarget)}
              >
                <UserX className="h-3.5 w-3.5" />
                {revokingId ? "Revoking..." : "Confirm Revoke"}
              </Button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
