import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowUpCircle,
  Check,
  Download,
  Package,
  RefreshCw,
  Search,
  Trash2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  FlatpakApp,
  FlatpakSearchResult,
  installFlatpak,
  listFlatpaks,
  searchFlatpaks,
  uninstallFlatpak,
  updateFlatpak,
} from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { TaskProgressMessage } from "@/lib/protocol";

interface FlatpakPanelProps {
  host: string;
  connected: boolean;
  lastTaskEvent: TaskProgressMessage | null;
}

const DECK_PRESETS: { appId: string; name: string; note: string }[] = [
  {
    appId: "dev.vencord.Vesktop",
    name: "Vesktop",
    note: "Discord + Vencord",
  },
  {
    appId: "net.davidotek.pupgui2",
    name: "ProtonUp-Qt",
    note: "GE-Proton manager",
  },
  {
    appId: "com.heroicgameslauncher.hgl",
    name: "Heroic",
    note: "Epic / GOG / Amazon",
  },
  {
    appId: "com.github.tchx84.Flatseal",
    name: "Flatseal",
    note: "Flatpak permissions",
  },
  {
    appId: "com.moonlight_stream.Moonlight",
    name: "Moonlight",
    note: "Game streaming client",
  },
];

export function FlatpakPanel({
  host,
  connected,
  lastTaskEvent,
}: FlatpakPanelProps) {
  const { t } = useI18n();
  const [apps, setApps] = useState<FlatpakApp[]>([]);
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<
    FlatpakSearchResult[] | null
  >(null);
  const [activeTask, setActiveTask] = useState<TaskProgressMessage | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);

  const installedIds = useMemo(
    () => new Set(apps.map((a) => a.app_id)),
    [apps],
  );
  const updatesCount = useMemo(
    () => apps.filter((a) => a.has_update).length,
    [apps],
  );

  const refresh = useCallback(async () => {
    if (!connected) return;
    setLoading(true);
    setError(null);
    try {
      const data = await listFlatpaks(host);
      setApps(data.apps);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load Flatpak apps",
      );
    } finally {
      setLoading(false);
    }
  }, [connected, host]);

  useEffect(() => {
    if (connected) {
      void refresh();
    }
  }, [connected, refresh]);

  useEffect(() => {
    if (!lastTaskEvent || lastTaskEvent.kind !== "flatpak") return;
    setActiveTask(lastTaskEvent);
    if (lastTaskEvent.status === "done") {
      void refresh();
    } else if (lastTaskEvent.status === "error") {
      setError(lastTaskEvent.message);
    }
  }, [lastTaskEvent, refresh]);

  const isTaskRunning = activeTask?.status === "running";

  const handleSearch = async () => {
    const trimmed = query.trim();
    if (!trimmed || !connected) return;
    setSearching(true);
    setError(null);
    try {
      const data = await searchFlatpaks(host, trimmed);
      setSearchResults(data.results);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Flatpak search failed");
    } finally {
      setSearching(false);
    }
  };

  const handleInstall = async (appId: string) => {
    setError(null);
    try {
      const started = await installFlatpak(host, appId);
      setActiveTask({
        type: "task_progress",
        task_id: started.task_id,
        kind: "flatpak",
        action: started.action,
        target: started.target,
        status: "running",
        message: `Queued install for ${appId}...`,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to start install");
    }
  };

  const handleUpdate = async (appId?: string) => {
    setError(null);
    try {
      const started = await updateFlatpak(host, appId);
      setActiveTask({
        type: "task_progress",
        task_id: started.task_id,
        kind: "flatpak",
        action: started.action,
        target: started.target,
        status: "running",
        message: `Queued update for ${appId ?? "all apps"}...`,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to start update");
    }
  };

  const handleUninstall = async (appId: string) => {
    setError(null);
    try {
      const started = await uninstallFlatpak(host, appId);
      setActiveTask({
        type: "task_progress",
        task_id: started.task_id,
        kind: "flatpak",
        action: started.action,
        target: started.target,
        status: "running",
        message: `Queued uninstall for ${appId}...`,
      });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to start uninstall",
      );
    }
  };

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0">
        <div className="flex items-center gap-2">
          <Package className="h-4 w-4 text-[var(--accent-primary)]" />
          <CardTitle>{t("flatpak.title")}</CardTitle>
          <Badge variant="default">
            {t("flatpak.installedCount", { count: apps.length })}
          </Badge>
        </div>
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant={updatesCount > 0 ? "default" : "secondary"}
            disabled={!connected || isTaskRunning || updatesCount === 0}
            onClick={() => void handleUpdate()}
            title={
              updatesCount > 0
                ? t("flatpak.updateAll", { count: updatesCount })
                : t("flatpak.upToDate")
            }
          >
            <ArrowUpCircle className="h-3.5 w-3.5" />
            {updatesCount > 0
              ? t("flatpak.updateAll", { count: updatesCount })
              : t("flatpak.upToDate")}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={!connected || loading}
            onClick={() => void refresh()}
            title="Check for updates & refresh installed Flatpaks"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          </Button>
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        {error && (
          <div className="rounded-md border border-[var(--state-error)]/40 bg-[var(--state-error)]/10 px-3 py-2 text-xs text-[var(--state-error)]">
            {error}
          </div>
        )}

        {activeTask && (
          <div
            className={`flex items-center justify-between gap-3 rounded-md border px-3 py-2 text-xs ${
              activeTask.status === "done"
                ? "border-[var(--state-success)]/40 bg-[var(--state-success)]/10 text-[var(--state-success)]"
                : activeTask.status === "error"
                  ? "border-[var(--state-error)]/40 bg-[var(--state-error)]/10 text-[var(--state-error)]"
                  : "border-[var(--accent-primary)]/40 bg-[var(--bg-elevated)] text-[var(--text-primary)]"
            }`}
          >
            <span className="truncate font-mono">
              [{activeTask.action} · {activeTask.target}] {activeTask.message}
            </span>
            {activeTask.status === "running" && (
              <RefreshCw className="h-3.5 w-3.5 shrink-0 animate-spin text-[var(--accent-primary)]" />
            )}
          </div>
        )}

        {/* Quick Install Presets */}
        <div className="space-y-2">
          <p className="text-xs font-medium text-[var(--text-muted)]">
            {t("flatpak.presetsLabel")}
          </p>
          <div className="flex flex-wrap gap-2">
            {DECK_PRESETS.map((preset) => {
              const installed = installedIds.has(preset.appId);
              return (
                <Button
                  key={preset.appId}
                  size="sm"
                  variant={installed ? "secondary" : "ghost"}
                  disabled={!connected || installed || isTaskRunning}
                  onClick={() => void handleInstall(preset.appId)}
                  className="border border-[var(--border-default)]"
                  title={`${preset.name} — ${preset.note} (${preset.appId})`}
                >
                  {installed ? (
                    <Check className="h-3.5 w-3.5 text-[var(--state-success)]" />
                  ) : (
                    <Download className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                  )}
                  {preset.name}
                </Button>
              );
            })}
          </div>
        </div>

        {/* Flathub Search */}
        <div className="flex gap-2">
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void handleSearch();
            }}
            placeholder={t("flatpak.searchPlaceholder")}
            disabled={!connected || searching}
          />
          <Button
            type="button"
            variant="secondary"
            disabled={!connected || !query.trim() || searching}
            onClick={() => void handleSearch()}
          >
            <Search className="h-4 w-4" />
            {searching ? t("flatpak.searching") : t("flatpak.searchBtn")}
          </Button>
          {searchResults !== null && (
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setSearchResults(null);
                setQuery("");
              }}
            >
              {t("flatpak.clearBtn")}
            </Button>
          )}
        </div>

        {searchResults !== null && (
          <div className="space-y-2">
            <p className="text-xs font-medium text-[var(--text-muted)]">
              {t("flatpak.resultsTitle", { count: searchResults.length })}
            </p>
            {searchResults.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">
                {t("flatpak.noResults")}
              </p>
            ) : (
              <div className="max-h-60 overflow-y-auto divide-y divide-[var(--border-default)] rounded-md border border-[var(--border-default)] bg-[var(--bg-base)]">
                {searchResults.map((item) => {
                  const installed = installedIds.has(item.app_id);
                  return (
                    <div
                      key={item.app_id}
                      className="flex items-center justify-between gap-3 px-3 py-2"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="truncate text-sm font-medium">
                            {item.name}
                          </span>
                          <span className="truncate font-mono text-[11px] text-[var(--text-muted)]">
                            {item.app_id}
                          </span>
                        </div>
                        {item.description && (
                          <p className="truncate text-xs text-[var(--text-muted)]">
                            {item.description}
                          </p>
                        )}
                      </div>
                      <div className="shrink-0">
                        {installed ? (
                          <Badge variant="success">
                            {t("flatpak.installedBadge")}
                          </Badge>
                        ) : (
                          <Button
                            size="sm"
                            disabled={isTaskRunning}
                            onClick={() => void handleInstall(item.app_id)}
                          >
                            <Download className="h-3.5 w-3.5" />
                            {t("common.install")}
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Installed Apps List */}
        {!connected ? (
          <p className="text-xs text-[var(--text-muted)]">
            {t("flatpak.connectPrompt")}
          </p>
        ) : apps.length === 0 ? (
          <p className="text-xs text-[var(--text-muted)]">
            {t("flatpak.empty")}
          </p>
        ) : (
          <div className="max-h-72 overflow-y-auto divide-y divide-[var(--border-default)] rounded-md border border-[var(--border-default)] bg-[var(--bg-base)]">
            {apps.map((app) => (
              <div
                key={app.app_id}
                className="flex items-center justify-between gap-3 px-3 py-2"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-sm font-medium">
                      {app.name}
                    </span>
                    {app.version && (
                      <span className="font-mono text-[11px] text-[var(--text-muted)]">
                        {app.version}
                      </span>
                    )}
                  </div>
                  <p className="truncate font-mono text-[11px] text-[var(--text-muted)]">
                    {app.app_id}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {app.has_update ? (
                    <Button
                      size="sm"
                      disabled={isTaskRunning}
                      onClick={() => void handleUpdate(app.app_id)}
                    >
                      <ArrowUpCircle className="h-3.5 w-3.5" />
                      {t("flatpak.updateBtn")}
                    </Button>
                  ) : (
                    <Badge variant="success">
                      <Check className="h-3 w-3" />
                      {t("flatpak.upToDate")}
                    </Badge>
                  )}
                  <Button
                    size="icon"
                    variant="ghost"
                    disabled={isTaskRunning}
                    onClick={() => void handleUninstall(app.app_id)}
                    title={`Uninstall ${app.name}`}
                  >
                    <Trash2 className="h-4 w-4 text-[var(--text-muted)] hover:text-[var(--state-error)]" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
