import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckSquare,
  FolderX,
  HardDrive,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Square,
  Trash2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { SecurityPanel } from "@/components/SecurityPanel";
import {
  cleanOrphanedData,
  getStorageOverview,
  scanOrphanedData,
  type OrphanEntry,
  type OrphansScanResponse,
  type StorageOverviewResponse,
} from "@/lib/api";

interface MaintenanceViewProps {
  host: string;
  connected: boolean;
}

function formatBytes(bytes: number): string {
  if (bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  return `${value.toFixed(unitIndex >= 2 ? 1 : 0)} ${units[unitIndex]}`;
}

interface MaintenanceCacheEntry {
  storage: StorageOverviewResponse | null;
  orphansData: OrphansScanResponse | null;
}

const maintenanceCache = new Map<string, MaintenanceCacheEntry>();

export function MaintenanceView({ host, connected }: MaintenanceViewProps) {
  const cached = maintenanceCache.get(host);
  const [storage, setStorage] = useState<StorageOverviewResponse | null>(
    () => cached?.storage ?? null,
  );
  const [orphansData, setOrphansData] = useState<OrphansScanResponse | null>(
    () => cached?.orphansData ?? null,
  );
  const [loadingStorage, setLoadingStorage] = useState(false);
  const [loadingOrphans, setLoadingOrphans] = useState(false);
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(new Set());
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [cleaning, setCleaning] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loading = loadingStorage || loadingOrphans;

  const refreshAll = useCallback(async () => {
    if (!connected) return;
    setError(null);
    setLoadingStorage(true);
    setLoadingOrphans(true);

    const storagePromise = getStorageOverview(host)
      .then((res) => {
        setStorage(res);
        const prev = maintenanceCache.get(host) ?? {
          storage: null,
          orphansData: null,
        };
        maintenanceCache.set(host, { ...prev, storage: res });
      })
      .catch((err) => {
        setError(
          err instanceof Error
            ? err.message
            : "Failed to scan storage volumes.",
        );
      })
      .finally(() => setLoadingStorage(false));

    const orphansPromise = scanOrphanedData(host)
      .then((res) => {
        setOrphansData(res);
        setSelectedPaths(new Set());
        const prev = maintenanceCache.get(host) ?? {
          storage: null,
          orphansData: null,
        };
        maintenanceCache.set(host, { ...prev, orphansData: res });
      })
      .catch((err) => {
        setError(
          err instanceof Error ? err.message : "Failed to scan orphaned data.",
        );
      })
      .finally(() => setLoadingOrphans(false));

    await Promise.all([storagePromise, orphansPromise]);
  }, [connected, host]);

  useEffect(() => {
    if (connected) {
      const entry = maintenanceCache.get(host);
      if (entry?.storage && entry?.orphansData) {
        setStorage(entry.storage);
        setOrphansData(entry.orphansData);
      } else {
        void refreshAll();
      }
    } else {
      setStorage(null);
      setOrphansData(null);
      setSelectedPaths(new Set());
      setConfirmOpen(false);
    }
  }, [connected, host, refreshAll]);

  const orphans: OrphanEntry[] = useMemo(
    () => orphansData?.orphans ?? [],
    [orphansData],
  );

  const selectedBytes = useMemo(() => {
    let total = 0;
    for (const o of orphans) {
      if (selectedPaths.has(o.path)) {
        total += o.size_bytes;
      }
    }
    return total;
  }, [orphans, selectedPaths]);

  const maxBreakdownBytes = useMemo(() => {
    if (!storage || storage.breakdown.length === 0) return 1;
    return Math.max(1, ...storage.breakdown.map((b) => b.bytes));
  }, [storage]);

  const togglePath = (path: string) => {
    setSelectedPaths((prev) => {
      const next = new Set(prev);
      if (next.has(path)) {
        next.delete(path);
      } else {
        next.add(path);
      }
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (selectedPaths.size === orphans.length) {
      setSelectedPaths(new Set());
    } else {
      setSelectedPaths(new Set(orphans.map((o) => o.path)));
    }
  };

  const handleConfirmClean = async () => {
    if (!connected || selectedPaths.size === 0) return;
    setCleaning(true);
    setError(null);
    setNotice(null);
    try {
      const paths = Array.from(selectedPaths);
      const res = await cleanOrphanedData(host, paths);
      setConfirmOpen(false);
      if (res.errors.length > 0) {
        setError(res.errors.join(" · "));
      }
      setNotice(
        `Cleaned ${res.deleted_count} orphaned folder${res.deleted_count === 1 ? "" : "s"}, freeing ${formatBytes(res.freed_bytes)}.`,
      );
      await refreshAll();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to clean orphaned data.",
      );
    } finally {
      setCleaning(false);
    }
  };

  if (!connected) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <HardDrive className="h-4 w-4 text-[var(--accent-primary)]" />
            Maintenance & Storage
          </CardTitle>
        </CardHeader>
        <CardContent className="text-sm text-[var(--text-muted)]">
          Connect to your Steam Deck to inspect SSD / microSD storage and clean
          orphaned compatdata or shader caches.
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {/* Header Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            Storage & Orphaned Data Maintenance
          </h2>
          {orphansData && (
            <Badge variant="default" className="text-[11px]">
              <ShieldCheck className="mr-1 h-3 w-3 text-[var(--state-success)]" />
              {orphansData.installed_app_count} installed ·{" "}
              {orphansData.protected_non_steam_count} Non-Steam protected
            </Badge>
          )}
        </div>
        <Button
          size="sm"
          variant="secondary"
          onClick={() => void refreshAll()}
          disabled={loading}
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
          />
          {loading ? "Scanning..." : "Rescan Storage"}
        </Button>
      </div>

      {error && (
        <div className="rounded-md border border-[var(--state-error)]/40 bg-[var(--state-error)]/10 px-3 py-2 text-xs text-[var(--state-error)]">
          {error}
        </div>
      )}

      {notice && (
        <div className="rounded-md border border-[var(--state-success)]/40 bg-[var(--state-success)]/10 px-3 py-2 text-xs text-[var(--state-success)]">
          {notice}
        </div>
      )}

      {/* Storage Volumes (SSD + microSD) */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {loadingStorage && !storage ? (
          <>
            {[0, 1].map((idx) => (
              <Card key={idx}>
                <CardHeader className="pb-2">
                  <div className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--accent-primary)]" />
                    Scanning storage volume...
                  </div>
                </CardHeader>
                <CardContent className="flex flex-col gap-2.5">
                  <div className="h-2 w-full animate-pulse rounded-full bg-[var(--bg-elevated)]" />
                  <div className="h-3 w-1/2 animate-pulse rounded bg-[var(--bg-elevated)]" />
                </CardContent>
              </Card>
            ))}
          </>
        ) : storage && storage.volumes.length > 0 ? (
          storage.volumes.map((vol) => {
            const pct =
              vol.total_bytes > 0
                ? Math.min(
                    100,
                    Math.round((vol.used_bytes / vol.total_bytes) * 100),
                  )
                : 0;
            const barColor =
              pct >= 90
                ? "bg-[var(--state-error)]"
                : pct >= 75
                  ? "bg-[var(--state-warning)]"
                  : "bg-[var(--accent-primary)]";
            return (
              <Card key={vol.mount_point}>
                <CardHeader className="pb-2">
                  <div className="flex items-center justify-between gap-2">
                    <CardTitle className="flex items-center gap-2 text-sm">
                      <HardDrive className="h-4 w-4 text-[var(--accent-primary)]" />
                      {vol.label}
                    </CardTitle>
                    <Badge
                      variant={
                        pct >= 90 ? "error" : pct >= 75 ? "warning" : "default"
                      }
                      className="font-mono text-[11px]"
                    >
                      {pct}% used
                    </Badge>
                  </div>
                </CardHeader>
                <CardContent className="flex flex-col gap-2">
                  <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]">
                    <div
                      className={`h-full transition-all ${barColor}`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between font-mono text-xs text-[var(--text-muted)]">
                    <span>
                      {formatBytes(vol.used_bytes)} /{" "}
                      {formatBytes(vol.total_bytes)}
                    </span>
                    <span className="text-[var(--text-primary)]">
                      {formatBytes(vol.available_bytes)} free
                    </span>
                  </div>
                  <div className="truncate font-mono text-[11px] text-[var(--text-muted)]">
                    {vol.mount_point}
                  </div>
                </CardContent>
              </Card>
            );
          })
        ) : (
          <Card className="md:col-span-2">
            <CardContent className="py-6 text-center text-xs text-[var(--text-muted)]">
              No storage volumes reported.
            </CardContent>
          </Card>
        )}
      </div>

      {/* Category Breakdown */}
      {storage && storage.breakdown.length > 0 && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Storage Breakdown</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-2.5">
            {storage.breakdown.map((item) => {
              const widthPct = Math.max(
                2,
                Math.round((item.bytes / maxBreakdownBytes) * 100),
              );
              return (
                <div key={item.path} className="flex flex-col gap-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="font-medium text-[var(--text-primary)]">
                        {item.category}
                      </span>
                      <code className="hidden truncate font-mono text-[11px] text-[var(--text-muted)] sm:inline">
                        {item.path}
                      </code>
                    </div>
                    <span className="shrink-0 font-mono text-xs text-[var(--text-primary)]">
                      {formatBytes(item.bytes)}
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]">
                    <div
                      className="h-full bg-[var(--accent-primary)]/80"
                      style={{ width: `${widthPct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </CardContent>
        </Card>
      )}

      {/* Orphaned compatdata / shadercache Cleaner */}
      <Card>
        <CardHeader className="pb-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CardTitle className="flex items-center gap-2 text-sm">
                <FolderX className="h-4 w-4 text-[var(--state-warning)]" />
                Orphaned compatdata & shadercache
              </CardTitle>
              {orphansData && (
                <Badge
                  variant={orphans.length > 0 ? "warning" : "success"}
                  className="font-mono text-[11px]"
                >
                  {orphans.length} found ·{" "}
                  {formatBytes(orphansData.total_reclaimable_bytes)} reclaimable
                </Badge>
              )}
            </div>

            {orphans.length > 0 && (
              <div className="flex items-center gap-2">
                <Button size="sm" variant="ghost" onClick={toggleSelectAll}>
                  {selectedPaths.size === orphans.length ? (
                    <CheckSquare className="h-3.5 w-3.5" />
                  ) : (
                    <Square className="h-3.5 w-3.5" />
                  )}
                  {selectedPaths.size === orphans.length
                    ? "Deselect All"
                    : "Select All"}
                </Button>
                <Button
                  size="sm"
                  variant="destructive"
                  disabled={selectedPaths.size === 0}
                  onClick={() => setConfirmOpen(true)}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Clean Selected ({selectedPaths.size} ·{" "}
                  {formatBytes(selectedBytes)})
                </Button>
              </div>
            )}
          </div>
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          {loadingOrphans && !orphansData ? (
            <div className="flex items-center justify-center gap-2 py-6 text-xs text-[var(--text-muted)]">
              <Loader2 className="h-4 w-4 animate-spin text-[var(--accent-primary)]" />
              Scanning Steam libraries for leftover compatdata and shader
              caches...
            </div>
          ) : orphans.length === 0 ? (
            <p className="py-4 text-center text-xs text-[var(--text-muted)]">
              No orphaned compatdata or shadercache folders detected. Your Deck
              storage is clean!
            </p>
          ) : (
            <div className="flex max-h-[320px] flex-col gap-1.5 overflow-y-auto pr-1">
              {orphans.map((entry) => {
                const checked = selectedPaths.has(entry.path);
                return (
                  <button
                    key={entry.path}
                    type="button"
                    onClick={() => togglePath(entry.path)}
                    className={`flex w-full items-center justify-between gap-3 rounded-md border px-3 py-2 text-left transition-colors ${
                      checked
                        ? "border-[var(--state-warning)]/60 bg-[var(--state-warning)]/10"
                        : "border-[var(--border-default)] bg-[var(--bg-base)] hover:bg-[var(--bg-elevated)]"
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      {checked ? (
                        <CheckSquare className="h-4 w-4 shrink-0 text-[var(--state-warning)]" />
                      ) : (
                        <Square className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
                      )}
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-xs font-medium text-[var(--text-primary)]">
                            AppID {entry.app_id}
                          </span>
                          <Badge
                            variant="default"
                            className="px-1.5 py-0 text-[10px]"
                          >
                            {entry.kind}
                          </Badge>
                          <Badge
                            variant="default"
                            className="px-1.5 py-0 text-[10px]"
                          >
                            {entry.is_sd_card ? "microSD" : "SSD"}
                          </Badge>
                        </div>
                        <p className="truncate font-mono text-[11px] text-[var(--text-muted)]">
                          {entry.path}
                        </p>
                      </div>
                    </div>
                    <span className="shrink-0 font-mono text-xs font-medium text-[var(--text-primary)]">
                      {formatBytes(entry.size_bytes)}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
          <p className="text-[11px] text-[var(--text-muted)]">
            Non-Steam shortcut prefixes (AppIDs ≥ 2147483648 or registered in{" "}
            <code className="font-mono">shortcuts.vdf</code>) and global{" "}
            <code className="font-mono">AppID 0</code> are automatically
            protected and excluded.
          </p>
        </CardContent>
      </Card>

      {/* Security & Paired Devices */}
      <SecurityPanel host={host} connected={connected} />

      {/* Destructive Action Confirmation Modal (backdrop blur per ui-context.md) */}
      {confirmOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 shadow-2xl">
            <div className="flex items-start gap-3">
              <div className="rounded-lg bg-[var(--state-error)]/15 p-2 text-[var(--state-error)]">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div className="flex-1">
                <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                  Delete {selectedPaths.size} orphaned folder
                  {selectedPaths.size === 1 ? "" : "s"}?
                </h3>
                <p className="mt-1 text-xs text-[var(--text-muted)]">
                  This will permanently remove{" "}
                  <span className="font-mono font-medium text-[var(--text-primary)]">
                    {formatBytes(selectedBytes)}
                  </span>{" "}
                  of leftover <code className="font-mono">compatdata</code> /{" "}
                  <code className="font-mono">shadercache</code> belonging to
                  uninstalled Steam games. Local save files inside deleted
                  Proton prefixes (if not synced to Steam Cloud) cannot be
                  recovered.
                </p>
              </div>
            </div>

            <div className="mt-4 flex items-center justify-end gap-2">
              <Button
                size="sm"
                variant="secondary"
                disabled={cleaning}
                onClick={() => setConfirmOpen(false)}
              >
                Cancel
              </Button>
              <Button
                size="sm"
                variant="destructive"
                disabled={cleaning}
                onClick={() => void handleConfirmClean()}
              >
                <Trash2 className="h-3.5 w-3.5" />
                {cleaning ? "Deleting..." : "Confirm Delete"}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
