import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import {
  AlertTriangle,
  Archive,
  FileUp,
  FolderSearch,
  History,
  Layers,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { getCurrentActiveTab } from "@/lib/activeTabStore";
import { useI18n } from "@/lib/i18n";
import { isTauri } from "@/lib/platform";
import { inspectZipTopDir } from "@/lib/zipInspect";
import {
  clearGameModBackups,
  deleteGameModBackup,
  deployGameMod,
  detectInstalledMods,
  listGameModBackups,
  restoreGameModBackup,
  type DetectedModItem,
  type ModBackupManifest,
  type ModTargetRoot,
  type SteamGame,
} from "@/lib/api";

interface ModDeployPanelProps {
  host: string;
  connected: boolean;
  game: SteamGame;
  onModsChanged?: () => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function formatTimestamp(unixSecs: number): string {
  if (!unixSecs) return "Unknown";
  return new Date(unixSecs * 1000).toLocaleString();
}

export function ModDeployPanel({
  host,
  connected,
  game,
  onModsChanged,
}: ModDeployPanelProps) {
  const { t } = useI18n();
  const [target, setTarget] = useState<ModTargetRoot>("game");
  const [subpath, setSubpath] = useState("");
  const [extractZip, setExtractZip] = useState(true);
  const [stripTopDir, setStripTopDir] = useState(false);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [detectedZipRoot, setDetectedZipRoot] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);

  const [backups, setBackups] = useState<ModBackupManifest[]>([]);
  const [loadingBackups, setLoadingBackups] = useState(false);
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [clearingBackups, setClearingBackups] = useState(false);

  const [detectedMods, setDetectedMods] = useState<DetectedModItem[]>([]);
  const [loadingDetected, setLoadingDetected] = useState(false);

  const [notice, setNotice] = useState<string | null>(null);
  const [zeroOverwriteWarning, setZeroOverwriteWarning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const uploadingRef = useRef(false);
  uploadingRef.current = uploading;
  const activeAppIdRef = useRef(game.app_id);
  activeAppIdRef.current = game.app_id;

  const refreshBackups = useCallback(async () => {
    if (!connected) return;
    const targetAppId = game.app_id;
    setLoadingBackups(true);
    try {
      const data = await listGameModBackups(host, targetAppId);
      if (activeAppIdRef.current !== targetAppId) return;
      setBackups(data.backups);
    } catch {
      // Non-fatal: keep existing list
    } finally {
      if (activeAppIdRef.current === targetAppId) {
        setLoadingBackups(false);
      }
    }
  }, [connected, host, game.app_id]);

  const refreshDetectedMods = useCallback(async () => {
    if (!connected) return;
    const targetAppId = game.app_id;
    setLoadingDetected(true);
    try {
      const data = await detectInstalledMods(host, targetAppId);
      if (activeAppIdRef.current !== targetAppId) return;
      setDetectedMods(data.items);
    } catch {
      if (activeAppIdRef.current === targetAppId) {
        setDetectedMods([]);
      }
    } finally {
      if (activeAppIdRef.current === targetAppId) {
        setLoadingDetected(false);
      }
    }
  }, [connected, host, game.app_id]);

  // Reset per-game state when switching games
  useEffect(() => {
    setTarget("game");
    setSubpath("");
    setSelectedFile(null);
    setDetectedZipRoot(null);
    setProgress(0);
    setNotice(null);
    setZeroOverwriteWarning(false);
    setError(null);
    void refreshBackups();
    void refreshDetectedMods();
  }, [game.app_id, refreshBackups, refreshDetectedMods]);

  // Smart .zip inspection: auto-detect single wrapping root folder
  useEffect(() => {
    if (!selectedFile || !selectedFile.name.toLowerCase().endsWith(".zip")) {
      setDetectedZipRoot(null);
      return;
    }
    let cancelled = false;
    void inspectZipTopDir(selectedFile).then((info) => {
      if (cancelled) return;
      if (info?.singleRootDir) {
        setDetectedZipRoot(info.singleRootDir);
        setStripTopDir(true);
      } else {
        setDetectedZipRoot(null);
        setStripTopDir(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [selectedFile]);

  // Tauri native drag-and-drop (reliable on Linux WebKit)
  useEffect(() => {
    if (!connected || !isTauri()) return;
    let unlisten: (() => void) | null = null;
    let cancelled = false;

    const bindNativeDrop = async () => {
      try {
        const stop = await getCurrentWebview().onDragDropEvent(
          async (event) => {
            if (getCurrentActiveTab() !== "games" || uploadingRef.current)
              return;
            if (event.payload.type === "enter") {
              if (event.payload.paths.length > 0) setDragOver(true);
            } else if (event.payload.type === "leave") {
              setDragOver(false);
            } else if (event.payload.type === "drop") {
              setDragOver(false);
              const firstPath = event.payload.paths[0];
              if (!firstPath) return;
              try {
                const bytes = await invoke<ArrayBuffer>("read_local_file", {
                  path: firstPath,
                });
                const filename = firstPath.split(/[/\\]/).pop() ?? "mod.zip";
                const file = new File([bytes], filename);
                setError(null);
                setNotice(null);
                setSelectedFile(file);
              } catch (err) {
                setError(
                  typeof err === "string"
                    ? err
                    : err instanceof Error
                      ? err.message
                      : "Failed to read dropped file.",
                );
              }
            }
          },
        );
        if (cancelled) {
          stop();
        } else {
          unlisten = stop;
        }
      } catch {
        // Fallback to HTML5 drop outside Tauri
      }
    };

    void bindNativeDrop();
    return () => {
      cancelled = true;
      if (unlisten) unlisten();
    };
  }, [connected]);

  const isZipSelected = Boolean(
    selectedFile?.name.toLowerCase().endsWith(".zip"),
  );

  const handleDeploy = async () => {
    if (!selectedFile || !connected) return;
    setUploading(true);
    setProgress(0);
    setError(null);
    setNotice(null);
    setZeroOverwriteWarning(false);
    try {
      const res = await deployGameMod(host, game.app_id, selectedFile, {
        target,
        subpath,
        extractZip,
        stripTopDir,
        onProgress: setProgress,
      });
      const autoEnabled = res.auto_enabled_dlls ?? [];
      const autoEnabledSuffix =
        autoEnabled.length > 0
          ? ` Auto-enabled in ModEngine2: ${autoEnabled.join(", ")}.`
          : "";
      setNotice(
        `Deployed ${res.files_deployed} file${res.files_deployed === 1 ? "" : "s"} (${res.files_overwritten} backed up & overwritten, ${res.files_added} added).${autoEnabledSuffix} Backup ID: ${res.backup_id}`,
      );
      setZeroOverwriteWarning(
        res.files_overwritten === 0 &&
          res.files_added > 0 &&
          autoEnabled.length === 0,
      );
      setSelectedFile(null);
      setDetectedZipRoot(null);
      setProgress(0);
      await Promise.all([refreshBackups(), refreshDetectedMods()]);
      onModsChanged?.();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to deploy mod/patch.",
      );
    } finally {
      setUploading(false);
    }
  };

  const handleRestore = async (backup: ModBackupManifest) => {
    if (!connected) return;
    setRestoringId(backup.backup_id);
    setError(null);
    setNotice(null);
    setZeroOverwriteWarning(false);
    try {
      const res = await restoreGameModBackup(
        host,
        game.app_id,
        backup.backup_id,
      );
      setNotice(
        `Restored backup ${res.backup_id}: ${res.files_restored} original file${res.files_restored === 1 ? "" : "s"} restored, ${res.files_removed} added file${res.files_removed === 1 ? "" : "s"} removed.`,
      );
      await refreshDetectedMods();
      onModsChanged?.();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to restore backup.",
      );
    } finally {
      setRestoringId(null);
    }
  };

  const handleDeleteBackup = async (backup: ModBackupManifest) => {
    if (!connected) return;
    setDeletingId(backup.backup_id);
    setError(null);
    setNotice(null);
    setZeroOverwriteWarning(false);
    try {
      await deleteGameModBackup(host, game.app_id, backup.backup_id);
      setNotice(`Removed backup ${backup.backup_id} from history.`);
      await refreshBackups();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete backup.");
    } finally {
      setDeletingId(null);
    }
  };

  const handleClearBackups = async () => {
    if (!connected || backups.length === 0) return;
    setClearingBackups(true);
    setError(null);
    setNotice(null);
    setZeroOverwriteWarning(false);
    try {
      const res = await clearGameModBackups(host, game.app_id);
      setNotice(
        `Cleared ${res.deleted_count} saved backup${res.deleted_count === 1 ? "" : "s"}.`,
      );
      await refreshBackups();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to clear backups.");
    } finally {
      setClearingBackups(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardHeader className="pb-2">
          <div className="flex items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2 text-sm">
              <ShieldCheck className="h-4 w-4 text-[var(--accent-primary)]" />
              {t("mods.deployTitle")}
            </CardTitle>
            <Badge variant="default" className="text-[10px]">
              {t("mods.autoBackupBadge")}
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {error && (
            <div className="rounded-md border border-[var(--state-error)]/40 bg-[var(--state-error)]/10 px-3 py-2 text-xs text-[var(--state-error)]">
              {error}
            </div>
          )}

          {notice && (
            <div className="space-y-1.5">
              <div className="rounded-md border border-[var(--state-success)]/40 bg-[var(--state-success)]/10 px-3 py-2 text-xs text-[var(--state-success)]">
                {notice}
              </div>
              {zeroOverwriteWarning && (
                <div className="flex items-start gap-2 rounded-md border border-[var(--state-warning)]/40 bg-[var(--state-warning)]/10 px-3 py-2 text-xs text-[var(--state-warning)]">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>{t("mods.zeroOverwriteHint")}</span>
                </div>
              )}
            </div>
          )}

          {/* Target Directory & Optional Subpath */}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div className="flex flex-col gap-1">
              <span className="text-[11px] font-medium text-[var(--text-muted)]">
                Destination Root
              </span>
              <div className="flex items-center gap-1 rounded-md border border-[var(--border-default)] bg-[var(--bg-base)] p-0.5">
                <button
                  type="button"
                  onClick={() => setTarget("game")}
                  className={`flex-1 rounded px-2 py-1 text-xs font-medium transition-colors ${
                    target === "game"
                      ? "bg-[var(--accent-primary)]/20 text-[var(--accent-primary)]"
                      : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {t("mods.gameDir")}
                </button>
                <button
                  type="button"
                  disabled={!game.has_compatdata}
                  onClick={() => setTarget("compatdata_pfx")}
                  className={`flex-1 rounded px-2 py-1 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                    target === "compatdata_pfx"
                      ? "bg-[var(--accent-primary)]/20 text-[var(--accent-primary)]"
                      : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  }`}
                  title={
                    game.has_compatdata
                      ? "Deploy into Proton compatdata/pfx"
                      : "Launch the game once to initialize Proton compatdata"
                  }
                >
                  Proton pfx
                </button>
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <span className="text-[11px] font-medium text-[var(--text-muted)]">
                Optional Subpath (relative)
              </span>
              <Input
                value={subpath}
                onChange={(e) => setSubpath(e.target.value)}
                placeholder={
                  target === "game"
                    ? "e.g. Game or Content/Paks/~mods"
                    : "e.g. drive_c/users/steamuser/Documents"
                }
                className="h-8 font-mono text-xs"
              />
            </div>
          </div>

          {/* Drag & Drop Zone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              const f = e.dataTransfer.files?.[0];
              if (f) {
                setSelectedFile(f);
                setError(null);
                setNotice(null);
              }
            }}
            onClick={() => fileInputRef.current?.click()}
            className={`flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-lg border-2 border-dashed px-4 py-5 text-center transition-colors ${
              dragOver
                ? "border-[var(--accent-primary)] bg-[var(--accent-primary)]/10"
                : "border-[var(--border-default)] bg-[var(--bg-base)] hover:border-[var(--accent-primary)]/50"
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) {
                  setSelectedFile(f);
                  setError(null);
                  setNotice(null);
                }
                e.target.value = "";
              }}
            />
            {selectedFile ? (
              <>
                {isZipSelected ? (
                  <Archive className="h-6 w-6 text-[var(--accent-primary)]" />
                ) : (
                  <FileUp className="h-6 w-6 text-[var(--accent-primary)]" />
                )}
                <div className="text-xs font-medium text-[var(--text-primary)]">
                  {selectedFile.name}{" "}
                  <span className="font-mono text-[var(--text-muted)]">
                    ({formatBytes(selectedFile.size)})
                  </span>
                </div>
                <span className="text-[11px] text-[var(--text-muted)]">
                  {t("mods.replaceSelection")}
                </span>
              </>
            ) : (
              <>
                <Upload className="h-6 w-6 text-[var(--text-muted)]" />
                <div className="text-xs font-medium text-[var(--text-primary)]">
                  {t("mods.dropPrompt")}
                </div>
                <span className="text-[11px] text-[var(--text-muted)]">
                  {t("mods.dropHint")}
                </span>
              </>
            )}
          </div>

          {/* Zip Options & Deploy Action */}
          {isZipSelected && extractZip && detectedZipRoot && (
            <div className="flex items-start gap-2 rounded-md border border-[var(--accent-primary)]/40 bg-[var(--accent-primary)]/10 px-3 py-2 text-xs text-[var(--text-primary)]">
              <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--accent-primary)]" />
              <span>
                {t("mods.detectedRootHint", { dir: detectedZipRoot })}
              </span>
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-3">
              {isZipSelected && (
                <>
                  <label className="flex cursor-pointer items-center gap-2 text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors select-none">
                    <Checkbox
                      checked={extractZip}
                      onCheckedChange={setExtractZip}
                    />
                    {t("mods.extractZip")}
                  </label>
                  {extractZip && (
                    <label className="flex cursor-pointer items-center gap-2 text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors select-none">
                      <Checkbox
                        checked={stripTopDir}
                        onCheckedChange={setStripTopDir}
                      />
                      {t("mods.stripTopDir")}
                    </label>
                  )}
                </>
              )}
            </div>

            <Button
              size="sm"
              onClick={() => void handleDeploy()}
              disabled={!selectedFile || uploading}
            >
              <Upload className="h-3.5 w-3.5" />
              {uploading
                ? t("mods.deployingPct", { pct: progress })
                : t("mods.deployBtn", {
                    target:
                      target === "game"
                        ? t("mods.gameDir")
                        : t("mods.protonPfx"),
                  })}
            </Button>
          </div>

          {uploading && (
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]">
              <div
                className="h-full bg-[var(--accent-primary)] transition-all"
                style={{ width: `${progress}%` }}
              />
            </div>
          )}
        </CardContent>
      </Card>

      {/* Detected Mods & Loaders on Disk */}
      <Card>
        <CardHeader className="pb-2">
          <div className="flex items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2 text-sm">
              <FolderSearch className="h-4 w-4 text-[var(--accent-primary)]" />
              {t("mods.detectedTitle")}
            </CardTitle>
            <Badge
              variant={detectedMods.length > 0 ? "success" : "default"}
              className="text-[10px]"
            >
              {detectedMods.length} detected
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          {loadingDetected && detectedMods.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)]">
              Scanning game directory for ModEngine2, DLL loaders, and mod
              folders...
            </p>
          ) : detectedMods.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)]">
              No ModEngine2, DLL loaders, or mod folders detected inside this
              directory. If you run mods via a separate Non-Steam launcher,
              select it under the{" "}
              <span className="font-medium text-[var(--text-primary)]">
                Non-Steam
              </span>{" "}
              filter.
            </p>
          ) : (
            detectedMods.map((item) => (
              <div
                key={item.rel_path}
                className="flex flex-col gap-1.5 rounded-md border border-[var(--border-default)] bg-[var(--bg-base)] px-3 py-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <Layers className="h-3.5 w-3.5 shrink-0 text-[var(--accent-primary)]" />
                    <span className="truncate text-xs font-medium text-[var(--text-primary)]">
                      {item.name}
                    </span>
                    <Badge
                      variant={
                        item.kind === "loader"
                          ? "warning"
                          : item.kind === "localization"
                            ? "success"
                            : "default"
                      }
                      className="px-1.5 py-0 text-[10px]"
                    >
                      {item.kind === "loader"
                        ? "Loader"
                        : item.kind === "localization"
                          ? "Việt hóa / Patch"
                          : "Mod Folder"}
                    </Badge>
                  </div>
                  {item.kind === "mod_folder" && (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-6 px-2 text-[11px]"
                      onClick={() => {
                        setTarget("game");
                        setSubpath(item.rel_path);
                      }}
                    >
                      Use as Subpath
                    </Button>
                  )}
                </div>
                <code className="truncate font-mono text-[11px] text-[var(--text-muted)]">
                  {item.rel_path}
                </code>
                {item.children.length > 0 && (
                  <div className="flex flex-wrap gap-1 pt-0.5">
                    {item.children.map((child) => (
                      <span
                        key={child}
                        className="rounded border border-[var(--border-default)] bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-muted)]"
                      >
                        {child}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))
          )}
        </CardContent>
      </Card>

      {/* Deployment History & Rollback */}
      <Card>
        <CardHeader className="pb-2">
          <div className="flex items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2 text-sm">
              <History className="h-4 w-4 text-[var(--accent-primary)]" />
              Mod Backups & Rollback
            </CardTitle>
            <div className="flex items-center gap-2">
              <Badge variant="default" className="text-[10px]">
                {backups.length} saved
              </Badge>
              {backups.length > 0 && (
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-6 gap-1 px-2 text-[11px] text-[var(--text-muted)] hover:text-[var(--state-error)]"
                  disabled={
                    clearingBackups ||
                    restoringId !== null ||
                    deletingId !== null
                  }
                  onClick={() => void handleClearBackups()}
                  title="Delete all saved mod backups for this game (does not affect installed game files)"
                >
                  <Trash2 className="h-3 w-3" />
                  {clearingBackups ? "Clearing..." : "Clear All"}
                </Button>
              )}
            </div>
          </div>
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          {loadingBackups && backups.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)]">
              Loading backups...
            </p>
          ) : backups.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)]">
              No mod/patch deployments recorded for {game.name} yet.
            </p>
          ) : (
            backups.map((b) => (
              <div
                key={b.backup_id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[var(--border-default)] bg-[var(--bg-base)] px-3 py-2"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-xs font-medium text-[var(--text-primary)]">
                      {b.source_filename}
                    </span>
                    <Badge
                      variant="default"
                      className="px-1.5 py-0 text-[10px]"
                    >
                      {b.target_root === "game" ? "Game Dir" : "Proton pfx"}
                    </Badge>
                  </div>
                  <p className="mt-0.5 font-mono text-[11px] text-[var(--text-muted)]">
                    {formatTimestamp(b.created_at)} · {b.backed_up_files.length}{" "}
                    overwritten, {b.added_files.length} added
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={
                      restoringId !== null ||
                      deletingId !== null ||
                      clearingBackups
                    }
                    onClick={() => void handleRestore(b)}
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    {restoringId === b.backup_id ? "Restoring..." : "Restore"}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-8 px-2 text-[var(--text-muted)] hover:text-[var(--state-error)]"
                    disabled={
                      restoringId !== null ||
                      deletingId !== null ||
                      clearingBackups
                    }
                    onClick={() => void handleDeleteBackup(b)}
                    title={`Delete backup ${b.backup_id}`}
                    aria-label={`Delete backup ${b.backup_id}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  );
}
