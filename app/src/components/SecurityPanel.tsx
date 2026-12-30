import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  Check,
  Copy,
  KeyRound,
  Laptop,
  Loader2,
  Pencil,
  RefreshCw,
  Shield,
  UserX,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { copyTextToClipboard } from "@/lib/platform";
import {
  listPairedClients,
  revokePairedClient,
  rotatePairingPin,
  setCustomPairingPin,
  type PairedClientEntry,
} from "@/lib/api";

interface SecurityPanelProps {
  host: string;
  connected: boolean;
}

function formatRelativeTime(unixSecs: number): string {
  if (!unixSecs) return "Unknown";
  const diff = Math.max(0, Math.floor(Date.now() / 1000) - unixSecs);
  if (diff < 60) return "Just now";
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86400)}d ago`;
}

export function SecurityPanel({ host, connected }: SecurityPanelProps) {
  const [clients, setClients] = useState<PairedClientEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [rotatingPin, setRotatingPin] = useState(false);
  const [editingPin, setEditingPin] = useState(false);
  const [customPin, setCustomPin] = useState("");
  const [savingPin, setSavingPin] = useState(false);
  const [newPin, setNewPin] = useState<string | null>(null);
  const [copiedPin, setCopiedPin] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [confirmTarget, setConfirmTarget] = useState<PairedClientEntry | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadClients = useCallback(async () => {
    if (!connected) return;
    setLoading(true);
    setError(null);
    try {
      const res = await listPairedClients(host);
      setClients(res.clients);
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

  const handleRotatePin = async () => {
    setRotatingPin(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await rotatePairingPin(host);
      setNewPin(res.pairing_pin);
      setCopiedPin(false);
      setEditingPin(false);
      setFeedback(
        "Generated a new 6-digit pairing PIN. Existing paired devices remain connected.",
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to rotate pairing PIN",
      );
    } finally {
      setRotatingPin(false);
    }
  };

  const handleSaveCustomPin = async () => {
    const cleaned = customPin.trim();
    if (!/^\d{6}$/.test(cleaned)) {
      setError("Pairing PIN must be exactly 6 numeric digits.");
      return;
    }
    setSavingPin(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await setCustomPairingPin(host, cleaned);
      setNewPin(res.pairing_pin);
      setCopiedPin(false);
      setEditingPin(false);
      setCustomPin("");
      setFeedback(
        "Saved custom 6-digit pairing PIN. Existing paired devices remain connected.",
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to save custom PIN",
      );
    } finally {
      setSavingPin(false);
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
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to revoke paired device",
      );
    } finally {
      setRevokingId(null);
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
              variant="secondary"
              disabled={!connected || savingPin || rotatingPin}
              onClick={() => {
                setError(null);
                setEditingPin((prev) => !prev);
              }}
            >
              <Pencil className="h-3.5 w-3.5" />
              Set PIN
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={!connected || rotatingPin || savingPin}
              onClick={() => void handleRotatePin()}
            >
              {rotatingPin ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <KeyRound className="h-3.5 w-3.5" />
              )}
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

          {editingPin && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-[var(--border-default)] bg-[var(--bg-base)] px-3.5 py-2.5">
              <div className="min-w-0">
                <p className="text-xs font-medium text-[var(--text-primary)]">
                  Set Custom 6-Digit PIN
                </p>
                <p className="text-[11px] text-[var(--text-muted)]">
                  Persists in <code className="font-mono">config.toml</code>{" "}
                  across reboots.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Input
                  value={customPin}
                  onChange={(e) =>
                    setCustomPin(e.target.value.replace(/\D/g, "").slice(0, 6))
                  }
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && customPin.length === 6) {
                      void handleSaveCustomPin();
                    }
                  }}
                  inputMode="numeric"
                  placeholder="000000"
                  maxLength={6}
                  className="h-8 w-28 text-center font-mono text-sm tracking-[0.25em]"
                  autoFocus
                />
                <Button
                  size="sm"
                  disabled={savingPin || customPin.length !== 6}
                  onClick={() => void handleSaveCustomPin()}
                >
                  {savingPin ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Check className="h-3.5 w-3.5" />
                  )}
                  Save
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={savingPin}
                  onClick={() => {
                    setEditingPin(false);
                    setCustomPin("");
                  }}
                >
                  Cancel
                </Button>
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
