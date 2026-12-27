import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  Code2,
  FileSliders,
  Package,
  Power,
  RefreshCw,
  Save,
  Settings2,
  SlidersHorizontal,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  getModManageOverview,
  readGameModConfig,
  saveGameModConfig,
  toggleGameMod,
  type ModConfigFileDetailResponse,
  type ModManageOverviewResponse,
  type QuickSetting,
  type SteamGame,
} from "@/lib/api";

interface ModManagerPanelProps {
  host: string;
  connected: boolean;
  game: SteamGame;
}

function prettifyKey(key: string): string {
  return key
    .replace(/[_-]+/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function formatModBytes(bytes: number): string {
  if (bytes <= 0) return "";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function ModManagerPanel({
  host,
  connected,
  game,
}: ModManagerPanelProps) {
  const [overview, setOverview] = useState<ModManageOverviewResponse | null>(
    null,
  );
  const [loading, setLoading] = useState(false);
  const [busyToggle, setBusyToggle] = useState<string | null>(null);

  const [selectedConfigPath, setSelectedConfigPath] = useState<string | null>(
    null,
  );
  const [configDetail, setConfigDetail] =
    useState<ModConfigFileDetailResponse | null>(null);
  const [loadingConfig, setLoadingConfig] = useState(false);
  const [rawMode, setRawMode] = useState(false);
  const [rawDraft, setRawDraft] = useState("");
  const [draftValues, setDraftValues] = useState<Record<number, string>>({});
  const [savingConfig, setSavingConfig] = useState(false);
  const [showLoaderConfigs, setShowLoaderConfigs] = useState(false);

  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const activeAppIdRef = useRef(game.app_id);
  activeAppIdRef.current = game.app_id;
  const activeConfigRef = useRef(selectedConfigPath);
  activeConfigRef.current = selectedConfigPath;

  const loadOverview = useCallback(async () => {
    if (!connected) return;
    const targetAppId = game.app_id;
    setLoading(true);
    setError(null);
    try {
      const data = await getModManageOverview(host, targetAppId);
      if (activeAppIdRef.current !== targetAppId) return;
      setOverview(data);
      setSelectedConfigPath((prev) => {
        if (prev && data.config_files.some((c) => c.rel_path === prev)) {
          return prev;
        }
        const preferred =
          data.config_files.find(
            (c) => (c.config_kind ?? "mod") === "mod" && c.settings_count > 0,
          ) ??
          data.config_files.find((c) => (c.config_kind ?? "mod") === "mod") ??
          data.config_files.find(
            (c) => c.config_kind !== "template" && c.settings_count > 0,
          ) ??
          data.config_files.find((c) => c.config_kind !== "template") ??
          data.config_files[0] ??
          null;
        return preferred ? preferred.rel_path : null;
      });
    } catch {
      if (activeAppIdRef.current === targetAppId) {
        setOverview(null);
      }
    } finally {
      if (activeAppIdRef.current === targetAppId) {
        setLoading(false);
      }
    }
  }, [connected, host, game.app_id]);

  useEffect(() => {
    setOverview(null);
    setSelectedConfigPath(null);
    setConfigDetail(null);
    setDraftValues({});
    setRawDraft("");
    setRawMode(false);
    setNotice(null);
    setError(null);
    void loadOverview();
  }, [game.app_id, loadOverview]);

  const loadConfigDetail = useCallback(
    async (relPath: string) => {
      if (!connected) return;
      const targetAppId = game.app_id;
      setLoadingConfig(true);
      setError(null);
      try {
        const detail = await readGameModConfig(host, targetAppId, relPath);
        if (
          activeAppIdRef.current !== targetAppId ||
          activeConfigRef.current !== relPath
        ) {
          return;
        }
        setConfigDetail(detail);
        setRawDraft(detail.content);
        const initial: Record<number, string> = {};
        for (const s of detail.settings) {
          initial[s.line] = s.value;
        }
        setDraftValues(initial);
        setRawMode(detail.settings.length === 0);
      } catch (err) {
        if (
          activeAppIdRef.current === targetAppId &&
          activeConfigRef.current === relPath
        ) {
          setError(
            err instanceof Error ? err.message : "Failed to open config file.",
          );
        }
      } finally {
        if (
          activeAppIdRef.current === targetAppId &&
          activeConfigRef.current === relPath
        ) {
          setLoadingConfig(false);
        }
      }
    },
    [connected, host, game.app_id],
  );

  useEffect(() => {
    if (selectedConfigPath) {
      void loadConfigDetail(selectedConfigPath);
    } else {
      setConfigDetail(null);
    }
  }, [selectedConfigPath, loadConfigDetail]);

  const dirtySettings = useMemo(() => {
    if (!configDetail) return [];
    return configDetail.settings.filter(
      (s) =>
        draftValues[s.line] !== undefined && draftValues[s.line] !== s.value,
    );
  }, [configDetail, draftValues]);

  const groupedSettings = useMemo(() => {
    if (!configDetail) return [];
    const groups = new Map<string, QuickSetting[]>();
    for (const s of configDetail.settings) {
      const sec = s.section || "General";
      const list = groups.get(sec) ?? [];
      list.push(s);
      groups.set(sec, list);
    }
    return Array.from(groups.entries());
  }, [configDetail]);

  const handleToggleModEngine = async (
    configRelPath: string,
    modIndex: number,
    nextEnabled: boolean,
  ) => {
    const key = `me:${configRelPath}:${modIndex}`;
    setBusyToggle(key);
    setError(null);
    setNotice(null);
    try {
      const res = await toggleGameMod(host, game.app_id, {
        kind: "modengine_mod",
        config_rel_path: configRelPath,
        mod_index: modIndex,
        enabled: nextEnabled,
      });
      setNotice(`${res.message} (backup saved).`);
      await loadOverview();
      if (selectedConfigPath === configRelPath) {
        await loadConfigDetail(configRelPath);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to toggle mod.");
    } finally {
      setBusyToggle(null);
    }
  };

  const handleToggleDll = async (
    relPath: string,
    nextEnabled: boolean,
    modengineConfigRelPath?: string | null,
  ) => {
    const key = `dll:${relPath}`;
    setBusyToggle(key);
    setError(null);
    setNotice(null);
    try {
      const res = modengineConfigRelPath
        ? await toggleGameMod(host, game.app_id, {
            kind: "modengine_external_dll",
            config_rel_path: modengineConfigRelPath,
            dll_rel_path: relPath,
            enabled: nextEnabled,
          })
        : await toggleGameMod(host, game.app_id, {
            kind: "dll_file",
            rel_path: relPath,
            enabled: nextEnabled,
          });
      setNotice(
        modengineConfigRelPath ? `${res.message} (backup saved).` : res.message,
      );
      await loadOverview();
      if (
        modengineConfigRelPath &&
        selectedConfigPath === modengineConfigRelPath
      ) {
        await loadConfigDetail(modengineConfigRelPath);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to toggle DLL mod.",
      );
    } finally {
      setBusyToggle(null);
    }
  };

  const handleSaveConfig = async () => {
    if (!configDetail) return;
    setSavingConfig(true);
    setError(null);
    setNotice(null);
    try {
      const res = rawMode
        ? await saveGameModConfig(host, game.app_id, {
            rel_path: configDetail.rel_path,
            content: rawDraft,
          })
        : await saveGameModConfig(host, game.app_id, {
            rel_path: configDetail.rel_path,
            updates: dirtySettings.map((s) => ({
              line: s.line,
              value: draftValues[s.line] ?? s.value,
            })),
          });

      setConfigDetail({
        ...configDetail,
        content: res.content,
        settings: res.settings,
      });
      setRawDraft(res.content);
      const nextDrafts: Record<number, string> = {};
      for (const s of res.settings) {
        nextDrafts[s.line] = s.value;
      }
      setDraftValues(nextDrafts);
      setNotice(`Saved ${configDetail.name} (auto-backup created).`);
      await loadOverview();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to save mod settings.",
      );
    } finally {
      setSavingConfig(false);
    }
  };

  const totalSwitches =
    (overview?.modengine_configs.reduce((acc, c) => acc + c.mods.length, 0) ??
      0) + (overview?.dll_mods.length ?? 0);
  const workshopMods = overview?.workshop_mods ?? [];
  const modConfigs = useMemo(
    () =>
      (overview?.config_files ?? []).filter(
        (c) => (c.config_kind ?? "mod") === "mod",
      ),
    [overview?.config_files],
  );
  const loaderConfigs = useMemo(
    () =>
      (overview?.config_files ?? []).filter(
        (c) => c.config_kind === "loader" || c.config_kind === "template",
      ),
    [overview?.config_files],
  );
  const totalConfigs = modConfigs.length + loaderConfigs.length;

  // Hide panel completely if nothing manageable was found and not loading
  if (
    !loading &&
    overview &&
    totalSwitches === 0 &&
    totalConfigs === 0 &&
    workshopMods.length === 0
  ) {
    return null;
  }

  return (
    <Card>
      <CardHeader className="pb-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2 text-sm">
            <SlidersHorizontal className="h-4 w-4 text-[var(--accent-primary)]" />
            Mod Controls & Quick Settings
          </CardTitle>
          <div className="flex items-center gap-1.5">
            {totalSwitches > 0 && (
              <Badge variant="success" className="text-[10px]">
                {totalSwitches} toggle{totalSwitches === 1 ? "" : "s"}
              </Badge>
            )}
            {workshopMods.length > 0 && (
              <Badge variant="success" className="text-[10px]">
                {workshopMods.length} workshop
              </Badge>
            )}
            {modConfigs.length > 0 && (
              <Badge variant="default" className="text-[10px]">
                {modConfigs.length} mod config
                {modConfigs.length === 1 ? "" : "s"}
              </Badge>
            )}
            <Button
              size="sm"
              variant="ghost"
              className="h-7 px-2"
              onClick={() => void loadOverview()}
              disabled={loading}
              title="Rescan mod switches, Workshop mods, and configs"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
              />
            </Button>
          </div>
        </div>
      </CardHeader>

      <CardContent className="flex flex-col gap-4">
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

        {/* 1-Click Mod Switches (ModEngine2 + DLL mods) */}
        {totalSwitches > 0 && overview && (
          <div className="flex flex-col gap-2">
            <span className="text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
              1-Click Mod Switches
            </span>

            {overview.modengine_configs.map((cfg) =>
              cfg.mods.map((modEntry) => {
                const key = `me:${cfg.rel_path}:${modEntry.index}`;
                return (
                  <div
                    key={key}
                    className="flex items-center justify-between gap-3 rounded-md border border-[var(--border-default)] bg-[var(--bg-base)] px-3 py-2"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`truncate text-xs font-medium ${
                            modEntry.enabled
                              ? "text-[var(--text-primary)]"
                              : "text-[var(--text-muted)]"
                          }`}
                        >
                          {modEntry.name}
                        </span>
                        <Badge
                          variant={modEntry.enabled ? "success" : "default"}
                          className="px-1.5 py-0 text-[10px]"
                        >
                          {modEntry.enabled ? "Enabled" : "Disabled"}
                        </Badge>
                        <Badge
                          variant="default"
                          className="px-1.5 py-0 text-[10px]"
                        >
                          ModEngine2
                        </Badge>
                      </div>
                      <p className="truncate font-mono text-[11px] text-[var(--text-muted)]">
                        {cfg.rel_path} → {modEntry.path}
                      </p>
                    </div>
                    <Button
                      size="sm"
                      variant={modEntry.enabled ? "secondary" : "default"}
                      disabled={busyToggle !== null}
                      onClick={() =>
                        void handleToggleModEngine(
                          cfg.rel_path,
                          modEntry.index,
                          !modEntry.enabled,
                        )
                      }
                      className="h-7 min-w-[84px] text-xs"
                      title={
                        modEntry.enabled
                          ? "Click to disable this mod"
                          : "Click to enable this mod"
                      }
                    >
                      <Power className="h-3 w-3" />
                      {modEntry.enabled ? "Disable" : "Enable"}
                    </Button>
                  </div>
                );
              }),
            )}

            {overview.dll_mods.map((dll) => {
              const key = `dll:${dll.rel_path}`;
              return (
                <div
                  key={key}
                  className="flex items-center justify-between gap-3 rounded-md border border-[var(--border-default)] bg-[var(--bg-base)] px-3 py-2"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`truncate text-xs font-medium ${
                          dll.enabled
                            ? "text-[var(--text-primary)]"
                            : "text-[var(--text-muted)]"
                        }`}
                      >
                        {dll.display_name || dll.name}
                      </span>
                      <Badge
                        variant={dll.enabled ? "success" : "default"}
                        className="px-1.5 py-0 text-[10px]"
                      >
                        {dll.enabled ? "Enabled" : "Disabled"}
                      </Badge>
                      <Badge
                        variant="default"
                        className="px-1.5 py-0 text-[10px]"
                      >
                        {dll.modengine_config_rel_path
                          ? "ModEngine2 DLL"
                          : "DLL Mod"}
                      </Badge>
                    </div>
                    <p className="truncate font-mono text-[11px] text-[var(--text-muted)]">
                      {dll.rel_path}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {dll.config_rel_path && (
                      <Button
                        size="sm"
                        variant={
                          selectedConfigPath === dll.config_rel_path
                            ? "secondary"
                            : "ghost"
                        }
                        className="h-7 px-2 text-xs"
                        onClick={() =>
                          setSelectedConfigPath(dll.config_rel_path!)
                        }
                        title={`Edit ${dll.config_rel_path}`}
                      >
                        <Settings2 className="h-3 w-3" />
                        Config
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant={dll.enabled ? "secondary" : "default"}
                      disabled={busyToggle !== null}
                      onClick={() =>
                        void handleToggleDll(
                          dll.rel_path,
                          !dll.enabled,
                          dll.modengine_config_rel_path,
                        )
                      }
                      className="h-7 min-w-[84px] text-xs"
                      title={
                        dll.enabled
                          ? "Click to disable this mod"
                          : "Click to enable this mod"
                      }
                    >
                      <Power className="h-3 w-3" />
                      {dll.enabled ? "Disable" : "Enable"}
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Steam Workshop Mods (DST, L4D2, Darkest Dungeon, etc.) */}
        {workshopMods.length > 0 && (
          <div className="flex flex-col gap-2">
            <span className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
              <Package className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
              Steam Workshop Mods ({workshopMods.length})
            </span>
            <div className="grid max-h-60 grid-cols-1 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-2">
              {workshopMods.map((wm) => (
                <div
                  key={wm.workshop_id}
                  className="flex flex-col justify-between gap-1 rounded-md border border-[var(--border-default)] bg-[var(--bg-base)] px-3 py-2"
                  title={wm.path}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-xs font-medium text-[var(--text-primary)]">
                      {wm.name}
                    </span>
                    {wm.version && (
                      <Badge
                        variant="default"
                        className="shrink-0 font-mono text-[10px]"
                      >
                        v{wm.version}
                      </Badge>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] text-[var(--text-muted)]">
                    <span>ID {wm.workshop_id}</span>
                    {wm.author && <span>· {wm.author}</span>}
                    {wm.size_bytes > 0 && (
                      <span>· {formatModBytes(wm.size_bytes)}</span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Quick Mod Settings / Config Tweaker */}
        {totalConfigs > 0 && overview && (
          <div className="flex flex-col gap-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                <FileSliders className="h-3.5 w-3.5" />
                Mod Config Files
              </span>

              {configDetail && configDetail.settings.length > 0 && (
                <div className="flex items-center gap-1 rounded-md border border-[var(--border-default)] bg-[var(--bg-base)] p-0.5">
                  <button
                    type="button"
                    onClick={() => setRawMode(false)}
                    className={`rounded px-2 py-0.5 text-[11px] font-medium transition-colors ${
                      !rawMode
                        ? "bg-[var(--accent-primary)]/20 text-[var(--accent-primary)]"
                        : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    Simple Mode
                  </button>
                  <button
                    type="button"
                    onClick={() => setRawMode(true)}
                    className={`flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium transition-colors ${
                      rawMode
                        ? "bg-[var(--accent-primary)]/20 text-[var(--accent-primary)]"
                        : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    <Code2 className="h-3 w-3" />
                    Raw Text
                  </button>
                </div>
              )}
            </div>

            {/* Mod Config file selector pills */}
            {modConfigs.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {modConfigs.map((cfg) => {
                  const active = cfg.rel_path === selectedConfigPath;
                  return (
                    <button
                      key={cfg.rel_path}
                      type="button"
                      onClick={() => setSelectedConfigPath(cfg.rel_path)}
                      className={`rounded-md border px-2.5 py-1 font-mono text-[11px] transition-colors cursor-pointer ${
                        active
                          ? "border-[var(--accent-primary)] bg-[var(--accent-primary)]/15 text-[var(--accent-primary)]"
                          : "border-[var(--border-default)] bg-[var(--bg-base)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                      }`}
                      title={cfg.rel_path}
                    >
                      {cfg.name}
                      {cfg.settings_count > 0 ? ` (${cfg.settings_count})` : ""}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Collapsible Loader & Advanced Configs (e.g. config_eldenring.toml, scylla_hide.ini) */}
            {loaderConfigs.length > 0 && (
              <div className="space-y-1.5">
                <button
                  type="button"
                  onClick={() => setShowLoaderConfigs((prev) => !prev)}
                  className="flex items-center gap-1 text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                >
                  {showLoaderConfigs ? (
                    <ChevronDown className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5" />
                  )}
                  Loader & Advanced Configs ({loaderConfigs.length})
                </button>
                {showLoaderConfigs && (
                  <div className="flex flex-wrap gap-1.5">
                    {loaderConfigs.map((cfg) => {
                      const active = cfg.rel_path === selectedConfigPath;
                      return (
                        <button
                          key={cfg.rel_path}
                          type="button"
                          onClick={() => setSelectedConfigPath(cfg.rel_path)}
                          className={`rounded-md border px-2.5 py-1 font-mono text-[11px] transition-colors cursor-pointer ${
                            active
                              ? "border-[var(--accent-primary)] bg-[var(--accent-primary)]/15 text-[var(--accent-primary)]"
                              : "border-[var(--border-default)] bg-[var(--bg-base)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                          }`}
                          title={cfg.rel_path}
                        >
                          {cfg.name}
                          {cfg.settings_count > 0
                            ? ` (${cfg.settings_count})`
                            : ""}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {loadingConfig ? (
              <p className="py-4 text-center text-xs text-[var(--text-muted)]">
                Loading config file...
              </p>
            ) : configDetail ? (
              <div className="flex flex-col gap-3 rounded-lg border border-[var(--border-default)] bg-[var(--bg-base)] p-3">
                <div className="flex items-center justify-between gap-2">
                  <code className="truncate font-mono text-[11px] text-[var(--text-muted)]">
                    {configDetail.rel_path}
                  </code>
                  <Button
                    size="sm"
                    disabled={
                      savingConfig ||
                      (rawMode
                        ? rawDraft === configDetail.content
                        : dirtySettings.length === 0)
                    }
                    onClick={() => void handleSaveConfig()}
                    className="h-7 text-xs"
                  >
                    <Save className="h-3.5 w-3.5" />
                    {savingConfig ? "Saving..." : "Save Changes"}
                  </Button>
                </div>

                {rawMode ? (
                  <textarea
                    value={rawDraft}
                    onChange={(e) => setRawDraft(e.target.value)}
                    rows={10}
                    spellCheck={false}
                    className="w-full rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] p-2.5 font-mono text-xs text-[var(--text-primary)] focus:border-[var(--accent-primary)] focus:outline-none"
                  />
                ) : (
                  <div className="flex max-h-[300px] flex-col gap-3 overflow-y-auto pr-1">
                    {groupedSettings.map(([section, items]) => (
                      <div key={section} className="flex flex-col gap-1.5">
                        <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--accent-primary)]">
                          {section}
                        </span>
                        {items.map((setting) => {
                          const currentVal =
                            draftValues[setting.line] ?? setting.value;
                          return (
                            <div
                              key={setting.line}
                              className="flex items-center justify-between gap-3 rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-1.5"
                            >
                              <div className="min-w-0">
                                <div className="truncate text-xs font-medium text-[var(--text-primary)]">
                                  {prettifyKey(setting.key)}
                                </div>
                                <div className="truncate font-mono text-[10px] text-[var(--text-muted)]">
                                  {setting.key}
                                </div>
                              </div>

                              {setting.kind === "bool" ? (
                                <Button
                                  size="sm"
                                  variant={
                                    currentVal === "true"
                                      ? "default"
                                      : "secondary"
                                  }
                                  onClick={() =>
                                    setDraftValues((prev) => ({
                                      ...prev,
                                      [setting.line]:
                                        currentVal === "true"
                                          ? "false"
                                          : "true",
                                    }))
                                  }
                                  className="h-7 min-w-[68px] text-xs"
                                >
                                  {currentVal === "true" ? "ON" : "OFF"}
                                </Button>
                              ) : (
                                <Input
                                  type={
                                    setting.kind === "number"
                                      ? "number"
                                      : "text"
                                  }
                                  step="any"
                                  value={currentVal}
                                  onChange={(e) =>
                                    setDraftValues((prev) => ({
                                      ...prev,
                                      [setting.line]: e.target.value,
                                    }))
                                  }
                                  className="h-7 w-36 font-mono text-xs"
                                />
                              )}
                            </div>
                          );
                        })}
                      </div>
                    ))}
                  </div>
                )}

                <p className="text-[11px] text-[var(--text-muted)]">
                  Auto-backup is saved before every edit. Note: binary{" "}
                  <code className="font-mono">regulation.bin</code> mods (like
                  packed Rune multipliers) can be swapped via the drag-and-drop
                  deployer below with 1-click Rollback.
                </p>
              </div>
            ) : null}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
