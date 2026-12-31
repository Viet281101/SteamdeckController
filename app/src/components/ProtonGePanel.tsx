import { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  Download,
  Flame,
  Loader2,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { RestartSteamButton } from "@/components/RestartSteamButton";
import {
  deleteProtonTool,
  installGeProton,
  listGeProtonReleases,
  listInstalledProton,
  type InstalledProtonTool,
  type ProtonReleaseItem,
} from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { shortenHomePath } from "@/lib/utils";
import type { TaskProgressMessage } from "@/lib/protocol";

interface ProtonGePanelProps {
  host: string;
  connected: boolean;
  lastTaskEvent: TaskProgressMessage | null;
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

export function ProtonGePanel({
  host,
  connected,
  lastTaskEvent,
}: ProtonGePanelProps) {
  const { t } = useI18n();
  const [installed, setInstalled] = useState<InstalledProtonTool[]>([]);
  const [compatDir, setCompatDir] = useState("");
  const [releases, setReleases] = useState<ProtonReleaseItem[]>([]);
  const [activeTab, setActiveTab] = useState<"installed" | "available">(
    "installed",
  );
  const [loadingInstalled, setLoadingInstalled] = useState(false);
  const [loadingReleases, setLoadingReleases] = useState(false);
  const [installingTag, setInstallingTag] = useState<string | null>(null);
  const [deletingName, setDeletingName] = useState<string | null>(null);
  const [taskMessage, setTaskMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refreshInstalled = useCallback(async () => {
    if (!connected) return;
    setLoadingInstalled(true);
    try {
      const res = await listInstalledProton(host);
      setInstalled(res.tools);
      setCompatDir(res.compat_dir);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to list GE-Proton tools",
      );
    } finally {
      setLoadingInstalled(false);
    }
  }, [connected, host]);

  const fetchReleases = useCallback(async () => {
    if (!connected) return;
    setLoadingReleases(true);
    setError(null);
    try {
      const res = await listGeProtonReleases(host);
      setReleases(res.releases);
      setActiveTab("available");
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Failed to fetch GE-Proton releases from GitHub",
      );
    } finally {
      setLoadingReleases(false);
    }
  }, [connected, host]);

  useEffect(() => {
    if (connected) {
      void refreshInstalled();
    }
  }, [connected, refreshInstalled]);

  // React to WebSocket task progress for proton-install-*
  useEffect(() => {
    if (
      !lastTaskEvent ||
      !lastTaskEvent.task_id.startsWith("proton-install-")
    ) {
      return;
    }
    setTaskMessage(lastTaskEvent.message);
    if (lastTaskEvent.status === "done") {
      setInstallingTag(null);
      void refreshInstalled();
      setReleases((prev) =>
        prev.map((r) =>
          lastTaskEvent.task_id === `proton-install-${r.tag_name}`
            ? { ...r, installed: true }
            : r,
        ),
      );
    } else if (lastTaskEvent.status === "error") {
      setInstallingTag(null);
      setError(lastTaskEvent.message);
    }
  }, [lastTaskEvent, refreshInstalled]);

  const handleInstall = async (rel: ProtonReleaseItem) => {
    if (!connected) return;
    setInstallingTag(rel.tag_name);
    setError(null);
    setTaskMessage(`Starting download for ${rel.tag_name}...`);
    try {
      await installGeProton(host, rel.tag_name, rel.download_url);
    } catch (err) {
      setInstallingTag(null);
      setError(
        err instanceof Error
          ? err.message
          : "Failed to start GE-Proton install",
      );
    }
  };

  const handleDelete = async (name: string) => {
    if (!connected) return;
    setDeletingName(name);
    setError(null);
    try {
      await deleteProtonTool(host, name);
      setInstalled((prev) => prev.filter((item) => item.name !== name));
      setReleases((prev) =>
        prev.map((r) => (r.tag_name === name ? { ...r, installed: false } : r)),
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to remove Proton tool",
      );
    } finally {
      setDeletingName(null);
    }
  };

  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle className="flex items-center gap-2 text-sm">
              <Flame className="h-4 w-4 text-[var(--accent-primary)]" />
              {t("proton.title")}
            </CardTitle>
            <Badge variant="default" className="font-mono text-[10px]">
              {t("proton.installedCount", { count: installed.length })}
            </Badge>
          </div>

          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="secondary"
              disabled={!connected || loadingReleases}
              onClick={() => void fetchReleases()}
            >
              {loadingReleases ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Download className="h-3.5 w-3.5" />
              )}
              {t("proton.fetchReleases")}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={!connected || loadingInstalled}
              onClick={() => void refreshInstalled()}
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loadingInstalled ? "animate-spin" : ""}`}
              />
            </Button>
          </div>
        </div>
        <p className="text-xs text-[var(--text-muted)]">
          {t("proton.subtitle")}
        </p>
      </CardHeader>

      <CardContent className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex rounded-lg border border-[var(--border-default)] bg-[var(--bg-base)] p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setActiveTab("installed")}
              className={`rounded-md px-3 py-1 font-medium transition-colors cursor-pointer ${
                activeTab === "installed"
                  ? "bg-[var(--bg-elevated)] text-[var(--accent-primary)]"
                  : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              }`}
            >
              {t("proton.installedTab")} ({installed.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab("available");
                if (releases.length === 0 && !loadingReleases) {
                  void fetchReleases();
                }
              }}
              className={`rounded-md px-3 py-1 font-medium transition-colors cursor-pointer ${
                activeTab === "available"
                  ? "bg-[var(--bg-elevated)] text-[var(--accent-primary)]"
                  : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              }`}
            >
              {t("proton.availableTab")}
              {releases.length > 0 ? ` (${releases.length})` : ""}
            </button>
          </div>

          {compatDir && (
            <span
              title={compatDir}
              className="truncate font-mono text-[10px] text-[var(--text-muted)]"
            >
              {shortenHomePath(compatDir)}
            </span>
          )}
        </div>

        {taskMessage && (
          <div className="flex items-center gap-2 rounded-md border border-[var(--accent-primary)]/40 bg-[var(--accent-primary)]/10 px-3 py-2 text-xs text-[var(--text-primary)]">
            {installingTag ? (
              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[var(--accent-primary)]" />
            ) : (
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[var(--state-success)]" />
            )}
            <span>{taskMessage}</span>
          </div>
        )}

        {error && (
          <div className="rounded-md border border-[var(--state-error)]/40 bg-[var(--state-error)]/10 px-3 py-2 text-xs text-[var(--state-error)]">
            {error}
          </div>
        )}

        {activeTab === "installed" ? (
          installed.length === 0 ? (
            <p className="py-3 text-center text-xs text-[var(--text-muted)]">
              {t("proton.noInstalled")}
            </p>
          ) : (
            <div className="space-y-1.5">
              {installed.map((tool) => (
                <div
                  key={tool.name}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[var(--border-default)] bg-[var(--bg-base)] px-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="truncate font-mono font-medium text-[var(--text-primary)]">
                        {tool.name}
                      </span>
                      {tool.is_ge_proton && (
                        <Badge
                          variant="success"
                          className="px-1.5 py-0 text-[10px]"
                        >
                          GE-Proton
                        </Badge>
                      )}
                    </div>
                    <span className="font-mono text-[10px] text-[var(--text-muted)]">
                      {formatBytes(tool.size_bytes)}
                    </span>
                  </div>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={!connected || deletingName === tool.name}
                    onClick={() => void handleDelete(tool.name)}
                    className="text-[var(--text-muted)] hover:text-[var(--state-error)]"
                  >
                    {deletingName === tool.name ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Trash2 className="h-3.5 w-3.5" />
                    )}
                    {t("common.delete")}
                  </Button>
                </div>
              ))}
            </div>
          )
        ) : loadingReleases && releases.length === 0 ? (
          <div className="flex items-center justify-center gap-2 py-4 text-xs text-[var(--text-muted)]">
            <Loader2 className="h-4 w-4 animate-spin text-[var(--accent-primary)]" />
            {t("common.loading")}
          </div>
        ) : releases.length === 0 ? (
          <p className="py-3 text-center text-xs text-[var(--text-muted)]">
            {t("proton.loadReleasesHint")}
          </p>
        ) : (
          <div className="max-h-72 space-y-1.5 overflow-y-auto pr-1">
            {releases.map((rel) => (
              <div
                key={rel.tag_name}
                className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[var(--border-default)] bg-[var(--bg-base)] px-3 py-2 text-xs"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-medium text-[var(--text-primary)]">
                      {rel.tag_name}
                    </span>
                    {rel.installed && (
                      <Badge
                        variant="success"
                        className="px-1.5 py-0 text-[10px]"
                      >
                        {t("proton.installedBadge")}
                      </Badge>
                    )}
                  </div>
                  <div className="font-mono text-[10px] text-[var(--text-muted)]">
                    {formatBytes(rel.size_bytes)}
                    {rel.published_at
                      ? ` · ${rel.published_at.slice(0, 10)}`
                      : ""}
                  </div>
                </div>
                <Button
                  size="sm"
                  variant={rel.installed ? "ghost" : "secondary"}
                  disabled={
                    !connected || rel.installed || installingTag !== null
                  }
                  onClick={() => void handleInstall(rel)}
                >
                  {installingTag === rel.tag_name ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Download className="h-3.5 w-3.5" />
                  )}
                  {rel.installed
                    ? t("proton.installedBadge")
                    : t("common.install")}
                </Button>
              </div>
            ))}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <p className="text-[11px] text-[var(--text-muted)]">
            {t("proton.restartHint")}
          </p>
          <RestartSteamButton host={host} connected={connected} />
        </div>
      </CardContent>
    </Card>
  );
}
