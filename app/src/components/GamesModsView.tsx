import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Check,
  Copy,
  FolderOpen,
  Gamepad2,
  HardDrive,
  RefreshCw,
  Save,
  Search,
  Sparkles,
  Trash2,
  Wrench,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { GameThumbnail } from "@/components/GameThumbnail";
import { ModDeployPanel } from "@/components/ModDeployPanel";
import { ModManagerPanel } from "@/components/ModManagerPanel";
import { RestartSteamButton } from "@/components/RestartSteamButton";
import { SaveBackupPanel } from "@/components/SaveBackupPanel";
import { useI18n } from "@/lib/i18n";
import { copyTextToClipboard } from "@/lib/platform";
import {
  listSteamGames,
  setGameLaunchOptions,
  type SteamGame,
  type SteamLibrary,
} from "@/lib/api";

interface GamesModsViewProps {
  host: string;
  connected: boolean;
  initialSelectedAppId?: string | null;
}

type StorageFilter = "all" | "ssd" | "sd" | "non_steam";

const LAUNCH_OPTION_PRESETS: { label: string; value: string }[] = [
  {
    label: "DLL Override (dinput8)",
    value: 'WINEDLLOVERRIDES="dinput8=n,b" %command%',
  },
  {
    label: "DLL Override (version)",
    value: 'WINEDLLOVERRIDES="version=n,b" %command%',
  },
  {
    label: "GameMode",
    value: "gamemoderun %command%",
  },
  {
    label: "MangoHud",
    value: "MANGOHUD=1 %command%",
  },
];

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

export function GamesModsView({
  host,
  connected,
  initialSelectedAppId = null,
}: GamesModsViewProps) {
  const { t } = useI18n();
  const [games, setGames] = useState<SteamGame[]>([]);
  const [libraries, setLibraries] = useState<SteamLibrary[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [storageFilter, setStorageFilter] = useState<StorageFilter>("all");
  const [showTools, setShowTools] = useState(false);
  const [selectedAppId, setSelectedAppId] = useState<string | null>(null);

  const [launchDraft, setLaunchDraft] = useState("");
  const [savingLaunch, setSavingLaunch] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [modRefreshNonce, setModRefreshNonce] = useState(0);

  const fetchGames = useCallback(async () => {
    if (!connected) return;
    setLoading(true);
    setError(null);
    try {
      const data = await listSteamGames(host);
      setGames(data.games);
      setLibraries(data.libraries);
      setSelectedAppId((prev) => {
        if (prev && data.games.some((g) => g.app_id === prev)) {
          return prev;
        }
        const firstGame =
          data.games.find((g) => !g.is_tool) ?? data.games[0] ?? null;
        return firstGame ? firstGame.app_id : null;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load games.");
    } finally {
      setLoading(false);
    }
  }, [connected, host]);

  useEffect(() => {
    if (connected) {
      void fetchGames();
    } else {
      setGames([]);
      setLibraries([]);
      setSelectedAppId(null);
    }
  }, [connected, fetchGames]);

  useEffect(() => {
    if (!initialSelectedAppId) return;
    if (games.some((g) => g.app_id === initialSelectedAppId)) {
      setSelectedAppId(initialSelectedAppId);
    }
  }, [initialSelectedAppId, games]);

  const filteredGames = useMemo(() => {
    const q = search.trim().toLowerCase();
    return games.filter((g) => {
      if (!showTools && g.is_tool) return false;
      if (storageFilter === "ssd" && g.is_sd_card) {
        return false;
      }
      if (storageFilter === "sd" && !g.is_sd_card) {
        return false;
      }
      if (storageFilter === "non_steam" && !g.is_non_steam) return false;
      if (q) {
        return (
          g.name.toLowerCase().includes(q) || g.app_id.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [games, search, storageFilter, showTools]);

  const selectedGame = useMemo(
    () => games.find((g) => g.app_id === selectedAppId) ?? null,
    [games, selectedAppId],
  );

  const relatedNonSteam = useMemo(() => {
    if (!selectedGame || selectedGame.is_non_steam) return [];
    const baseName = selectedGame.name.toLowerCase().trim();
    if (baseName.length < 3) return [];
    return games.filter(
      (g) =>
        g.is_non_steam &&
        (g.name.toLowerCase().includes(baseName) ||
          baseName.includes(g.name.toLowerCase())),
    );
  }, [games, selectedGame]);

  useEffect(() => {
    setLaunchDraft(selectedGame?.launch_options ?? "");
    setNotice(null);
  }, [selectedGame?.app_id, selectedGame?.launch_options]);

  const handleCopy = async (key: string, text: string) => {
    const ok = await copyTextToClipboard(text);
    if (ok) {
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 1500);
    } else {
      setError("Could not copy path to clipboard.");
    }
  };

  const handleSaveLaunchOptions = async (nextValue?: string) => {
    if (!selectedGame || !connected) return;
    const valueToSave = nextValue ?? launchDraft;
    setSavingLaunch(true);
    setError(null);
    setNotice(null);
    try {
      const res = await setGameLaunchOptions(
        host,
        selectedGame.app_id,
        valueToSave,
      );
      setGames((prev) =>
        prev.map((g) =>
          g.app_id === res.app_id
            ? { ...g, launch_options: res.launch_options }
            : g,
        ),
      );
      setLaunchDraft(res.launch_options);
      const backupNote =
        res.backup_paths.length > 0
          ? ` Backup saved (${res.users_updated} Steam profile${res.users_updated === 1 ? "" : "s"} updated).`
          : "";
      setNotice(
        res.launch_options
          ? `Launch options saved for ${selectedGame.name}.${backupNote} Restart Steam if it is currently running.`
          : `Launch options cleared for ${selectedGame.name}.${backupNote}`,
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to update launch options.",
      );
    } finally {
      setSavingLaunch(false);
    }
  };

  if (!connected) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Wrench className="h-4 w-4 text-[var(--accent-primary)]" />
            Games & Mods
          </CardTitle>
        </CardHeader>
        <CardContent className="text-sm text-[var(--text-muted)]">
          Connect to your Steam Deck to browse installed Steam games and edit
          launch options.
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="flex flex-col gap-3 lg:h-[calc(100vh-84px)] lg:overflow-hidden">
      {/* Top Toolbar (always pinned on desktop) */}
      <Card className="shrink-0">
        <CardContent className="flex flex-wrap items-center justify-between gap-2.5 py-3">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
            <div className="relative min-w-[200px] flex-1 sm:max-w-sm">
              <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-[var(--text-muted)]" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t("games.searchPlaceholder")}
                className="pl-8"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1 rounded-md border border-[var(--border-default)] bg-[var(--bg-base)] p-0.5">
              {(
                [
                  { id: "all", label: t("games.filterAll") },
                  { id: "ssd", label: t("games.filterSsd") },
                  { id: "sd", label: t("games.filterSd") },
                  { id: "non_steam", label: t("games.filterNonSteam") },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStorageFilter(tab.id)}
                  className={`rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                    storageFilter === tab.id
                      ? "bg-[var(--accent-primary)]/20 text-[var(--accent-primary)]"
                      : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="flex cursor-pointer items-center gap-2 text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors select-none">
              <Checkbox checked={showTools} onCheckedChange={setShowTools} />
              {t("games.showTools")}
            </label>

            <Badge variant="default">
              {t("games.itemsSummary", {
                shown: filteredGames.length,
                total: games.length,
                libs: libraries.length,
              })}
            </Badge>

            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                void fetchGames();
                setModRefreshNonce((n) => n + 1);
              }}
              disabled={loading}
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
              />
              {t("common.refresh")}
            </Button>
          </div>
        </CardContent>
      </Card>

      {error && (
        <div className="shrink-0 rounded-md border border-[var(--state-error)]/40 bg-[var(--state-error)]/10 px-3 py-2 text-xs text-[var(--state-error)]">
          {error}
        </div>
      )}

      {notice && (
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-md border border-[var(--state-success)]/40 bg-[var(--state-success)]/10 px-3 py-2 text-xs text-[var(--state-success)]">
          <span>{notice}</span>
          <RestartSteamButton host={host} connected={connected} />
        </div>
      )}

      {/* Master-Detail Workspace (independent left/right scroll panes, no outer scroll conflict) */}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 lg:grid-cols-12 lg:overflow-hidden">
        {/* Game List */}
        <Card className="flex max-h-[38vh] min-h-0 flex-col overflow-hidden lg:col-span-5 lg:max-h-none">
          <CardHeader className="shrink-0 pb-2">
            <CardTitle className="flex items-center gap-2 text-sm">
              <Gamepad2 className="h-4 w-4 text-[var(--accent-primary)]" />
              {t("games.installedTitle")}
            </CardTitle>
          </CardHeader>
          <CardContent className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto overscroll-contain pr-1">
            {loading && games.length === 0 ? (
              <div className="py-8 text-center text-xs text-[var(--text-muted)]">
                {t("games.scanning")}
              </div>
            ) : filteredGames.length === 0 ? (
              <div className="py-8 text-center text-xs text-[var(--text-muted)]">
                {t("games.noMatches")}
              </div>
            ) : (
              filteredGames.map((game) => {
                const isSelected = game.app_id === selectedAppId;
                return (
                  <button
                    key={game.app_id}
                    type="button"
                    onClick={() => setSelectedAppId(game.app_id)}
                    className={`flex w-full items-center gap-2.5 rounded-md border px-2.5 py-2 text-left transition-colors ${
                      isSelected
                        ? "border-[var(--accent-primary)] bg-[var(--accent-primary)]/10"
                        : "border-[var(--border-default)] bg-[var(--bg-base)] hover:bg-[var(--bg-elevated)]"
                    }`}
                  >
                    <GameThumbnail
                      host={host}
                      appId={game.app_id}
                      name={game.name}
                      isTool={game.is_tool}
                      isNonSteam={game.is_non_steam}
                      size="sm"
                    />
                    <div className="flex min-w-0 flex-1 flex-col gap-1">
                      <div className="flex items-start justify-between gap-2">
                        <span className="truncate text-sm font-medium text-[var(--text-primary)]">
                          {game.name}
                        </span>
                        {!game.is_non_steam && (
                          <span className="shrink-0 font-mono text-[11px] text-[var(--text-muted)]">
                            {formatBytes(game.size_on_disk)}
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-[11px] text-[var(--text-muted)]">
                          AppID {game.app_id}
                        </span>
                        <Badge
                          variant="default"
                          className="px-1.5 py-0 text-[10px]"
                        >
                          <HardDrive className="mr-1 h-2.5 w-2.5" />
                          {game.is_sd_card ? "microSD" : "SSD"}
                        </Badge>
                        {game.is_non_steam && (
                          <Badge
                            variant="warning"
                            className="px-1.5 py-0 text-[10px]"
                          >
                            Non-Steam
                          </Badge>
                        )}
                        {game.has_compatdata && (
                          <Badge
                            variant="default"
                            className="px-1.5 py-0 text-[10px]"
                          >
                            Proton pfx
                          </Badge>
                        )}
                        {game.launch_options && (
                          <Badge
                            variant="success"
                            className="px-1.5 py-0 text-[10px]"
                          >
                            Launch Opts
                          </Badge>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </CardContent>
        </Card>

        {/* Game Details & Launch Options */}
        <div className="flex min-h-0 flex-col gap-4 lg:col-span-7 lg:overflow-y-auto lg:overscroll-contain lg:pr-1">
          {selectedGame ? (
            <>
              <Card>
                <CardHeader className="pb-2">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <GameThumbnail
                        host={host}
                        appId={selectedGame.app_id}
                        name={selectedGame.name}
                        isTool={selectedGame.is_tool}
                        isNonSteam={selectedGame.is_non_steam}
                        size="md"
                      />
                      <div className="min-w-0">
                        <CardTitle className="truncate text-base">
                          {selectedGame.name}
                        </CardTitle>
                        <p className="mt-0.5 font-mono text-xs text-[var(--text-muted)]">
                          AppID: {selectedGame.app_id}
                          {!selectedGame.is_non_steam
                            ? ` · ${formatBytes(selectedGame.size_on_disk)}`
                            : ""}
                          {" · "}
                          {selectedGame.is_sd_card ? "microSD" : "Internal SSD"}
                        </p>
                      </div>
                    </div>
                    {selectedGame.is_non_steam && (
                      <Badge variant="warning">Non-Steam</Badge>
                    )}
                    {selectedGame.is_tool && (
                      <Badge variant="warning">Runtime / Tool</Badge>
                    )}
                  </div>
                </CardHeader>
                <CardContent className="flex flex-col gap-3">
                  {relatedNonSteam.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2 rounded-md border border-[var(--accent-primary)]/40 bg-[var(--accent-primary)]/10 px-3 py-2 text-xs">
                      <span className="text-[var(--text-primary)]">
                        Related Non-Steam shortcut:
                      </span>
                      {relatedNonSteam.map((sc) => (
                        <button
                          key={sc.app_id}
                          type="button"
                          onClick={() => setSelectedAppId(sc.app_id)}
                          className="rounded border border-[var(--accent-primary)]/60 bg-[var(--bg-surface)] px-2 py-0.5 font-medium text-[var(--accent-primary)] hover:bg-[var(--accent-primary)]/20"
                        >
                          {sc.name} →
                        </button>
                      ))}
                    </div>
                  )}

                  {selectedGame.exe_path && (
                    <div className="flex flex-col gap-1">
                      <span className="text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                        Shortcut Executable
                      </span>
                      <div className="flex items-center gap-2 rounded-md border border-[var(--border-default)] bg-[var(--bg-base)] px-2.5 py-1.5">
                        <code className="flex-1 truncate font-mono text-xs text-[var(--text-primary)]">
                          {selectedGame.exe_path}
                        </code>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-6 px-2"
                          onClick={() =>
                            void handleCopy("exe", selectedGame.exe_path ?? "")
                          }
                        >
                          {copiedKey === "exe" ? (
                            <Check className="h-3.5 w-3.5 text-[var(--state-success)]" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                        </Button>
                      </div>
                    </div>
                  )}

                  {/* Install Dir */}
                  <div className="flex flex-col gap-1">
                    <span className="text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                      {t("games.installDir")}
                    </span>
                    <div className="flex items-center gap-2 rounded-md border border-[var(--border-default)] bg-[var(--bg-base)] px-2.5 py-1.5">
                      <FolderOpen className="h-3.5 w-3.5 shrink-0 text-[var(--accent-primary)]" />
                      <code className="flex-1 truncate font-mono text-xs text-[var(--text-primary)]">
                        {selectedGame.install_dir}
                      </code>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-6 px-2"
                        onClick={() =>
                          void handleCopy("install", selectedGame.install_dir)
                        }
                      >
                        {copiedKey === "install" ? (
                          <Check className="h-3.5 w-3.5 text-[var(--state-success)]" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                      </Button>
                    </div>
                  </div>

                  {/* Proton Prefix */}
                  <div className="flex flex-col gap-1">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                        {t("games.protonPrefix")}
                      </span>
                      <Badge
                        variant={
                          selectedGame.has_compatdata ? "success" : "default"
                        }
                        className="text-[10px]"
                      >
                        {selectedGame.has_compatdata
                          ? t("games.detected")
                          : t("games.notCreated")}
                      </Badge>
                    </div>
                    <div className="flex items-center gap-2 rounded-md border border-[var(--border-default)] bg-[var(--bg-base)] px-2.5 py-1.5">
                      <FolderOpen className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                      <code className="flex-1 truncate font-mono text-xs text-[var(--text-muted)]">
                        {selectedGame.compatdata_pfx_dir}
                      </code>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-6 px-2"
                        onClick={() =>
                          void handleCopy(
                            "pfx",
                            selectedGame.compatdata_pfx_dir,
                          )
                        }
                      >
                        {copiedKey === "pfx" ? (
                          <Check className="h-3.5 w-3.5 text-[var(--state-success)]" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                      </Button>
                    </div>
                  </div>
                </CardContent>
              </Card>

              {/* Launch Options Editor */}
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="flex items-center gap-2 text-sm">
                    <Sparkles className="h-4 w-4 text-[var(--accent-primary)]" />
                    {t("games.launchOptionsTitle")}
                  </CardTitle>
                </CardHeader>
                <CardContent className="flex flex-col gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <Input
                      value={launchDraft}
                      onChange={(e) => setLaunchDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          void handleSaveLaunchOptions();
                        }
                      }}
                      placeholder='e.g. WINEDLLOVERRIDES="dinput8=n,b" %command%'
                      className="font-mono text-xs"
                    />
                    <Button
                      size="sm"
                      onClick={() => void handleSaveLaunchOptions()}
                      disabled={
                        savingLaunch ||
                        launchDraft.trim() === selectedGame.launch_options
                      }
                    >
                      <Save className="h-3.5 w-3.5" />
                      {t("common.save")}
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => void handleSaveLaunchOptions("")}
                      disabled={
                        savingLaunch ||
                        (!selectedGame.launch_options && !launchDraft)
                      }
                      title="Clear launch options"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>

                  {/* Quick Presets */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] text-[var(--text-muted)]">
                      {t("games.presetsLabel")}
                    </span>
                    {LAUNCH_OPTION_PRESETS.map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => setLaunchDraft(preset.value)}
                        className="rounded-md border border-[var(--border-default)] bg-[var(--bg-base)] px-2 py-0.5 text-[11px] text-[var(--text-muted)] transition-colors hover:border-[var(--accent-primary)]/60 hover:text-[var(--text-primary)]"
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>

                  <p className="text-[11px] text-[var(--text-muted)]">
                    {selectedGame.is_non_steam
                      ? t("games.nonSteamHint")
                      : t("games.launchOptionsHint")}
                  </p>
                </CardContent>
              </Card>

              {/* Gamer-friendly 1-Click Mod Switches & Quick Config Editor */}
              <ModManagerPanel
                host={host}
                connected={connected}
                game={selectedGame}
                refreshNonce={modRefreshNonce}
              />

              {/* Safe Mod & Localization Deployment + Rollback (Unit 3.2) */}
              <ModDeployPanel
                host={host}
                connected={connected}
                game={selectedGame}
                onModsChanged={() => setModRefreshNonce((n) => n + 1)}
              />

              {/* Non-Steam & Proton Save Game Backup / Restore (Unit 6.3b) */}
              <SaveBackupPanel
                host={host}
                connected={connected}
                appId={selectedGame.app_id}
                gameName={selectedGame.name}
              />
            </>
          ) : (
            <Card>
              <CardContent className="py-12 text-center text-sm text-[var(--text-muted)]">
                Select a game from the list to inspect its paths and edit Steam
                Launch Options.
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
