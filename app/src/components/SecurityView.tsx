import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  History,
  Lock,
  Network,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { MalwareScannerPanel } from "@/components/MalwareScannerPanel";
import { SecurityPanel } from "@/components/SecurityPanel";
import {
  getDeckExposure,
  getSecurityAuditLog,
  type AuditEventEntry,
  type DeckExposureResponse,
} from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useSettings } from "@/lib/settingsStore";

interface SecurityViewProps {
  host: string;
  connected: boolean;
}

function formatAuditTime(unixSecs: number): string {
  if (!unixSecs) return "--";
  try {
    return new Date(unixSecs * 1000).toLocaleString();
  } catch {
    return String(unixSecs);
  }
}

export function SecurityView({ host, connected }: SecurityViewProps) {
  const { t } = useI18n();
  const { settings } = useSettings();
  const [exposure, setExposure] = useState<DeckExposureResponse | null>(null);
  const [auditEntries, setAuditEntries] = useState<AuditEventEntry[]>([]);
  const [auditMax, setAuditMax] = useState<number>(200);
  const [loadingPosture, setLoadingPosture] = useState(false);

  const refreshPosture = useCallback(async () => {
    if (!connected) return;
    setLoadingPosture(true);
    try {
      const [expRes, auditRes] = await Promise.allSettled([
        getDeckExposure(host),
        getSecurityAuditLog(host),
      ]);
      if (expRes.status === "fulfilled") {
        setExposure(expRes.value);
      }
      if (auditRes.status === "fulfilled") {
        setAuditEntries(auditRes.value.entries);
        setAuditMax(auditRes.value.max_entries);
      }
    } finally {
      setLoadingPosture(false);
    }
  }, [connected, host]);

  useEffect(() => {
    if (connected) {
      void refreshPosture();
    }
  }, [connected, refreshPosture]);

  return (
    <div className="flex flex-col gap-4 pb-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 text-base font-semibold text-[var(--text-primary)]">
            <Lock className="h-4 w-4 text-[var(--accent-primary)]" />
            {t("security.title")}
          </h2>
          <p className="text-xs text-[var(--text-muted)]">
            {t("security.subtitle")}
          </p>
        </div>
        <Button
          size="sm"
          variant="ghost"
          disabled={!connected || loadingPosture}
          onClick={() => void refreshPosture()}
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${loadingPosture ? "animate-spin" : ""}`}
          />
          {t("common.refresh")}
        </Button>
      </div>

      {/* Paired Devices, Pairing Lock & PIN Management */}
      <SecurityPanel
        host={host}
        connected={connected}
        onSecurityChanged={() => void refreshPosture()}
      />

      {/* Mod / .exe / .dll Malware & Integrity Scanner (Unit 6.1) */}
      <MalwareScannerPanel
        host={host}
        connected={connected}
        onScanComplete={() => void refreshPosture()}
      />

      {/* Deck Exposure Check (Power User / Advanced Mode) */}
      {settings.advancedMode && (
        <Card>
          <CardHeader className="pb-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2 text-sm">
                <Network className="h-4 w-4 text-[var(--accent-primary)]" />
                {t("security.exposureTitle")}
              </CardTitle>
              {exposure && (
                <Badge variant="default" className="font-mono text-[10px]">
                  {t("security.listeningPorts", {
                    count: exposure.listening_ports.length,
                  })}
                </Badge>
              )}
            </div>
            <p className="text-xs text-[var(--text-muted)]">
              {t("security.exposureDesc")}
            </p>
          </CardHeader>
          <CardContent className="space-y-3">
            {exposure && (
              <>
                <div className="grid gap-2.5 sm:grid-cols-2">
                  <div className="flex items-center justify-between rounded-md border border-[var(--border-default)] bg-[var(--bg-base)] px-3 py-2.5">
                    <span className="text-xs font-medium text-[var(--text-primary)]">
                      {t("security.sshdStatus")}
                    </span>
                    <Badge
                      variant={exposure.sshd_active ? "warning" : "success"}
                      className="text-[10px]"
                    >
                      {exposure.sshd_active
                        ? t("security.sshdActive")
                        : t("security.sshdInactive")}
                    </Badge>
                  </div>

                  <div className="flex items-center justify-between rounded-md border border-[var(--border-default)] bg-[var(--bg-base)] px-3 py-2.5">
                    <span className="text-xs font-medium text-[var(--text-primary)]">
                      {t("security.steamosReadonly")}
                    </span>
                    <Badge
                      variant={
                        exposure.steamos_readonly === "enabled"
                          ? "success"
                          : exposure.steamos_readonly === "disabled"
                            ? "warning"
                            : "default"
                      }
                      className="text-[10px]"
                    >
                      {exposure.steamos_readonly === "enabled"
                        ? t("security.readonlyEnabled")
                        : exposure.steamos_readonly === "disabled"
                          ? t("security.readonlyDisabled")
                          : t("security.readonlyUnknown")}
                    </Badge>
                  </div>
                </div>

                {exposure.listening_ports.length > 0 && (
                  <div className="max-h-48 overflow-y-auto rounded-md border border-[var(--border-default)] bg-[var(--bg-base)] divide-y divide-[var(--border-default)]">
                    {exposure.listening_ports.map((p, idx) => (
                      <div
                        key={`${p.protocol}-${p.address}-${p.port}-${idx}`}
                        className="flex items-center justify-between gap-2 px-3 py-1.5 text-xs"
                      >
                        <div className="flex min-w-0 items-center gap-2 font-mono">
                          <span className="uppercase text-[10px] text-[var(--text-muted)]">
                            {p.protocol}
                          </span>
                          <span className="truncate text-[var(--text-primary)]">
                            {p.address}:{p.port}
                          </span>
                          {p.process && (
                            <span className="truncate text-[11px] text-[var(--text-muted)]">
                              ({p.process})
                            </span>
                          )}
                        </div>
                        <Badge
                          variant={p.lan_exposed ? "warning" : "default"}
                          className="shrink-0 px-1.5 py-0 text-[10px]"
                        >
                          {p.lan_exposed
                            ? t("security.lanExposed")
                            : t("security.localOnly")}
                        </Badge>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </CardContent>
        </Card>
      )}

      {/* Bounded Agent Audit Log */}
      <Card>
        <CardHeader className="pb-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2 text-sm">
              <History className="h-4 w-4 text-[var(--accent-primary)]" />
              {t("security.auditTitle")}
            </CardTitle>
            <Badge variant="default" className="font-mono text-[10px]">
              {t("security.auditCount", {
                count: auditEntries.length,
                max: auditMax,
              })}
            </Badge>
          </div>
          <p className="text-xs text-[var(--text-muted)]">
            {t("security.auditDesc")}
          </p>
        </CardHeader>
        <CardContent>
          {auditEntries.length === 0 ? (
            <div className="flex items-center gap-2 rounded-md border border-[var(--border-default)] bg-[var(--bg-base)] px-3 py-3 text-xs text-[var(--text-muted)]">
              <Activity className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
              <span>{t("security.auditEmpty")}</span>
            </div>
          ) : (
            <div className="max-h-72 space-y-1.5 overflow-y-auto pr-1">
              {auditEntries.map((ev) => (
                <div
                  key={ev.id}
                  className="rounded-md border border-[var(--border-default)] bg-[var(--bg-base)] px-3 py-2 text-xs space-y-1"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge
                        variant={
                          ev.severity === "critical"
                            ? "error"
                            : ev.severity === "warning"
                              ? "warning"
                              : "default"
                        }
                        className="px-1.5 py-0 text-[10px] uppercase"
                      >
                        {ev.severity}
                      </Badge>
                      <Badge
                        variant="default"
                        className="px-1.5 py-0 font-mono text-[10px]"
                      >
                        {ev.category}
                      </Badge>
                      <span className="font-mono text-[11px] font-medium text-[var(--text-primary)]">
                        {ev.action}
                      </span>
                      {ev.actor_ip && (
                        <span className="font-mono text-[10px] text-[var(--text-muted)]">
                          · {ev.actor_ip}
                        </span>
                      )}
                    </div>
                    <span className="font-mono text-[10px] text-[var(--text-muted)]">
                      {formatAuditTime(ev.timestamp)}
                    </span>
                  </div>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    {ev.detail}
                  </p>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Active Runtime Protections */}
      <Card>
        <CardHeader className="pb-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-[var(--state-success)]" />
            <CardTitle className="text-sm">Active Agent Protections</CardTitle>
          </div>
        </CardHeader>
        <CardContent className="grid gap-2.5 sm:grid-cols-3">
          <div className="rounded-md border border-[var(--border-default)] bg-[var(--bg-base)] p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[var(--text-primary)]">
                PIN Brute-Force Guard
              </span>
              <Badge variant="success" className="px-1.5 py-0 text-[10px]">
                Active
              </Badge>
            </div>
            <p className="mt-1 text-[11px] text-[var(--text-muted)]">
              5 failed pairing or PIN-change attempts from an IP trigger
              progressive lockout (60s → 180s → 300s).
            </p>
          </div>

          <div className="rounded-md border border-[var(--border-default)] bg-[var(--bg-base)] p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[var(--text-primary)]">
                Instant Session Revoke
              </span>
              <Badge variant="success" className="px-1.5 py-0 text-[10px]">
                Active
              </Badge>
            </div>
            <p className="mt-1 text-[11px] text-[var(--text-muted)]">
              Revoking a device immediately terminates active Remote Input
              (releasing held keys) and PTY Terminal sessions.
            </p>
          </div>

          <div className="rounded-md border border-[var(--border-default)] bg-[var(--bg-base)] p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1 text-xs font-medium text-[var(--text-primary)]">
                <ShieldAlert className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                LAN Origin Allowlist
              </span>
              <Badge variant="success" className="px-1.5 py-0 text-[10px]">
                Active
              </Badge>
            </div>
            <p className="mt-1 text-[11px] text-[var(--text-muted)]">
              HTTP CORS and WebSocket upgrades reject public web origins to
              prevent cross-site hijacking on shared Wi-Fi.
            </p>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
