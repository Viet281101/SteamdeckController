import { useCallback, useEffect, useState } from "react";
import {
  Archive,
  Download,
  Loader2,
  RefreshCw,
  RotateCcw,
  Save,
  Trash2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  createGameSaveBackup,
  deleteGameSaveBackup,
  downloadGameSaveBackup,
  getGameSaves,
  restoreGameSaveBackup,
  type GameSavesOverviewResponse,
} from "@/lib/api";
import { useI18n } from "@/lib/i18n";

interface SaveBackupPanelProps {
  host: string;
  connected: boolean;
  appId: string;
  gameName: string;
}

function formatBytes(bytes: number): string {
  if (bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  let val = bytes;
  let idx = 0;
  while (val >= 1024 && idx < units.length - 1) {
    val /= 1024;
    idx += 1;
  }
  return `${val.toFixed(idx >= 2 ? 1 : 0)} ${units[idx]}`;
}

export function SaveBackupPanel({
  host,
  connected,
  appId,
  gameName,
}: SaveBackupPanelProps) {
  const { t } = useI18n();
  const [data, setData] = useState<GameSavesOverviewResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [backingUp, setBackingUp] = useState(false);
  const [busyFile, setBusyFile] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!connected || !appId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await getGameSaves(host, appId);
      setData(res);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to inspect save prefix",
      );
    } finally {
      setLoading(false);
    }
  }, [appId, connected, host]);

  useEffect(() => {
    setNotice(null);
    setError(null);
    void refresh();
  }, [refresh]);

  const handleBackup = async () => {
    if (!connected) return;
    setBackingUp(true);
    setError(null);
    setNotice(null);
    try {
      const res = await createGameSaveBackup(host, appId);
      setNotice(
        `Saved ${res.file_count} file(s) for ${gameName} → ${res.backup.filename} (${formatBytes(res.backup.size_bytes)}).`,
      );
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save backup failed");
    } finally {
      setBackingUp(false);
    }
  };

  const handleRestore = async (filename: string) => {
    if (!connected) return;
    setBusyFile(filename);
    setError(null);
    setNotice(null);
    try {
      const res = await restoreGameSaveBackup(host, appId, filename);
      setNotice(`Restored ${res.restored_files} file(s) from ${res.filename}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Restore failed");
    } finally {
      setBusyFile(null);
    }
  };

  const handleDownload = async (filename: string) => {
    setBusyFile(filename);
    setError(null);
    try {
      await downloadGameSaveBackup(host, appId, filename);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Download failed");
    } finally {
      setBusyFile(null);
    }
  };

  const handleDelete = async (filename: string) => {
    setBusyFile(filename);
    setError(null);
    try {
      await deleteGameSaveBackup(host, appId, filename);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Delete failed");
    } finally {
      setBusyFile(null);
    }
  };

  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CardTitle className="flex items-center gap-2 text-sm">
              <Save className="h-4 w-4 text-[var(--accent-primary)]" />
              {t("saves.title")}
            </CardTitle>
            {data && data.total_save_bytes > 0 && (
              <Badge variant="default" className="font-mono text-[10px]">
                {formatBytes(data.total_save_bytes)}
              </Badge>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            <Button
              size="sm"
              variant="secondary"
              disabled={
                !connected ||
                backingUp ||
                !data?.prefix_found ||
                data.locations.length === 0
              }
              onClick={() => void handleBackup()}
            >
              {backingUp ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Archive className="h-3.5 w-3.5" />
              )}
              {t("saves.backupNow")}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={!connected || loading}
              onClick={() => void refresh()}
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
              />
            </Button>
          </div>
        </div>
        <p className="text-xs text-[var(--text-muted)]">
          {t("saves.subtitle")}
        </p>
      </CardHeader>

      <CardContent className="space-y-3">
        {notice && (
          <div className="rounded-md border border-[var(--state-success)]/40 bg-[var(--state-success)]/10 px-3 py-2 text-xs text-[var(--state-success)]">
            {notice}
          </div>
        )}
        {error && (
          <div className="rounded-md border border-[var(--state-error)]/40 bg-[var(--state-error)]/10 px-3 py-2 text-xs text-[var(--state-error)]">
            {error}
          </div>
        )}

        {data && !data.prefix_found ? (
          <p className="text-xs text-[var(--text-muted)]">
            {t("saves.noPrefix")}
          </p>
        ) : (
          data &&
          data.locations.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {data.locations.map((loc) => (
                <Badge
                  key={loc.relative_path}
                  variant="default"
                  className="font-mono text-[10px]"
                >
                  {loc.label}: {loc.file_count}f · {formatBytes(loc.size_bytes)}
                </Badge>
              ))}
            </div>
          )
        )}

        {data && data.backups.length === 0 ? (
          <p className="text-xs text-[var(--text-muted)]">
            {t("saves.noBackups")}
          </p>
        ) : (
          data && (
            <div className="space-y-1.5">
              {data.backups.map((b) => (
                <div
                  key={b.filename}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[var(--border-default)] bg-[var(--bg-base)] px-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="truncate font-mono font-medium text-[var(--text-primary)]">
                      {b.filename}
                    </div>
                    <div className="font-mono text-[10px] text-[var(--text-muted)]">
                      {formatBytes(b.size_bytes)} ·{" "}
                      {new Date(b.created_at * 1000).toLocaleString()}
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-7 px-2 text-xs"
                      disabled={busyFile === b.filename}
                      onClick={() => void handleDownload(b.filename)}
                    >
                      <Download className="h-3.5 w-3.5" />
                      {t("saves.download")}
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      className="h-7 px-2 text-xs"
                      disabled={busyFile === b.filename || !data.prefix_found}
                      onClick={() => void handleRestore(b.filename)}
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      {t("saves.restore")}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-7 px-2 text-xs text-[var(--text-muted)] hover:text-[var(--state-error)]"
                      disabled={busyFile === b.filename}
                      onClick={() => void handleDelete(b.filename)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )
        )}
      </CardContent>
    </Card>
  );
}
