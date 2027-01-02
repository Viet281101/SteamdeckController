import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import {
  AlertTriangle,
  Check,
  FileUp,
  Gamepad2,
  HardDriveUpload,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  Trash2,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { RestartSteamButton } from "@/components/RestartSteamButton";
import { getCurrentActiveTab } from "@/lib/activeTabStore";
import { useI18n } from "@/lib/i18n";
import { isTauri } from "@/lib/platform";
import { shortenHomePath } from "@/lib/utils";
import {
  AppImageEntry,
  NonSteamShortcutEntry,
  createNonSteamShortcut,
  deleteAppImage,
  deleteNonSteamShortcut,
  installAppImage,
  listAppImages,
  listNonSteamShortcuts,
  updateNonSteamShortcut,
} from "@/lib/api";

interface AppImagePanelProps {
  host: string;
  connected: boolean;
}

type PanelTab = "shortcuts" | "appimages";

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function defaultAppName(filename: string): string {
  return filename.replace(/\.appimage$/i, "");
}

function isFlatpakShortcut(exe: string): boolean {
  return exe.trim().endsWith("/flatpak") || exe.trim() === "flatpak";
}

export function AppImagePanel({ host, connected }: AppImagePanelProps) {
  const { t } = useI18n();
  const [activeTab, setActiveTab] = useState<PanelTab>("shortcuts");
  const [apps, setApps] = useState<AppImageEntry[]>([]);
  const [shortcuts, setShortcuts] = useState<NonSteamShortcutEntry[]>([]);
  const [appsDir, setAppsDir] = useState<string>("/home/deck/Applications");
  const [loading, setLoading] = useState(false);

  // AppImage upload state
  const [dragOver, setDragOver] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [appName, setAppName] = useState("");
  const [launchOptions, setLaunchOptions] = useState("");
  const [addToSteam, setAddToSteam] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState<number>(0);
  const [busyDelete, setBusyDelete] = useState<string | null>(null);

  // Add Non-Steam Shortcut state
  const [showAddForm, setShowAddForm] = useState(false);
  const [newName, setNewName] = useState("");
  const [newExe, setNewExe] = useState("");
  const [newStartDir, setNewStartDir] = useState("");
  const [newLaunchOpts, setNewLaunchOpts] = useState("");
  const [creatingShortcut, setCreatingShortcut] = useState(false);

  // Edit / Delete Non-Steam Shortcut state
  const [editingShortcutId, setEditingShortcutId] = useState<string | null>(
    null,
  );
  const [editName, setEditName] = useState("");
  const [editExe, setEditExe] = useState("");
  const [editStartDir, setEditStartDir] = useState("");
  const [editLaunchOpts, setEditLaunchOpts] = useState("");
  const [savingShortcut, setSavingShortcut] = useState(false);
  const [deletingShortcutId, setDeletingShortcutId] = useState<string | null>(
    null,
  );

  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const uploadingRef = useRef(false);
  uploadingRef.current = uploading;

  const refresh = useCallback(async () => {
    if (!connected) return;
    setLoading(true);
    setError(null);
    try {
      const [appImgRes, shortcutsRes] = await Promise.allSettled([
        listAppImages(host),
        listNonSteamShortcuts(host),
      ]);
      if (appImgRes.status === "fulfilled") {
        setApps(appImgRes.value.apps);
        setAppsDir(appImgRes.value.applications_dir);
      } else {
        setError(
          appImgRes.reason instanceof Error
            ? appImgRes.reason.message
            : "Failed to load AppImages",
        );
      }
      if (shortcutsRes.status === "fulfilled") {
        setShortcuts(shortcutsRes.value.shortcuts);
      }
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
    if (!connected || !isTauri()) return;
    let unlisten: (() => void) | null = null;
    let cancelled = false;

    const bindNativeDrop = async () => {
      try {
        const stop = await getCurrentWebview().onDragDropEvent(
          async (event) => {
            if (getCurrentActiveTab() !== "apps" || uploadingRef.current)
              return;
            if (event.payload.type === "enter") {
              const hasAppImage = event.payload.paths.some((p) =>
                p.toLowerCase().endsWith(".appimage"),
              );
              if (hasAppImage) {
                setActiveTab("appimages");
                setDragOver(true);
              }
            } else if (event.payload.type === "leave") {
              setDragOver(false);
            } else if (event.payload.type === "drop") {
              setDragOver(false);
              const match = event.payload.paths.find((p) =>
                p.toLowerCase().endsWith(".appimage"),
              );
              if (!match) return;
              try {
                const bytes = await invoke<ArrayBuffer>("read_local_file", {
                  path: match,
                });
                const filename = match.split(/[/\\]/).pop() ?? "app.AppImage";
                const file = new File([bytes], filename);
                setActiveTab("appimages");
                setError(null);
                setNotice(null);
                setSelectedFile(file);
                setAppName(defaultAppName(filename));
              } catch (err) {
                setError(
                  err instanceof Error
                    ? err.message
                    : "Failed to read dropped AppImage",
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
        // Not running in Tauri desktop host; HTML5 drop fallback remains active.
      }
    };

    void bindNativeDrop();
    return () => {
      cancelled = true;
      if (unlisten) unlisten();
    };
  }, [connected]);

  const handleSelectFile = (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const file = files[0];
    if (!file.name.toLowerCase().endsWith(".appimage")) {
      setError("Please select a .AppImage file.");
      return;
    }
    setError(null);
    setNotice(null);
    setSelectedFile(file);
    setAppName(defaultAppName(file.name));
  };

  const handleInstall = async () => {
    if (!selectedFile || !connected) return;
    setUploading(true);
    setProgress(0);
    setError(null);
    setNotice(null);
    try {
      const res = await installAppImage(host, selectedFile, {
        appName,
        launchOptions,
        addToSteam,
        onProgress: setProgress,
      });
      const steamMsg =
        res.steam_users_updated > 0
          ? ` Registered in Steam shortcuts.vdf (${res.backup_paths.length} backup saved). Restart Steam if it doesn't appear immediately.`
          : addToSteam
            ? " Saved to Applications (no Steam userdata directory found)."
            : "";
      setNotice(
        `Installed ${res.app_name} (${formatBytes(res.size_bytes)}) to ${res.path}.${steamMsg}`,
      );
      setSelectedFile(null);
      setAppName("");
      setLaunchOptions("");
      setProgress(0);
      await refresh();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to upload AppImage",
      );
    } finally {
      setUploading(false);
    }
  };

  const handleDelete = async (filename: string) => {
    setBusyDelete(filename);
    setError(null);
    try {
      const data = await deleteAppImage(host, filename);
      setApps(data.apps);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to delete AppImage",
      );
    } finally {
      setBusyDelete(null);
    }
  };

  const handleCreateShortcut = async () => {
    if (!connected || !newName.trim() || !newExe.trim()) return;
    setCreatingShortcut(true);
    setError(null);
    setNotice(null);
    try {
      const res = await createNonSteamShortcut(host, {
        app_name: newName.trim(),
        exe: newExe.trim(),
        start_dir: newStartDir.trim(),
        launch_options: newLaunchOpts.trim(),
      });
      setShortcuts(res.shortcuts);
      setNotice(
        `Added "${newName.trim()}" to Steam shortcuts.vdf (${res.backup_paths.length} backup saved). Restart Steam to see it in your library.`,
      );
      setShowAddForm(false);
      setNewName("");
      setNewExe("");
      setNewStartDir("");
      setNewLaunchOpts("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to add shortcut");
    } finally {
      setCreatingShortcut(false);
    }
  };

  const startEditShortcut = (s: NonSteamShortcutEntry) => {
    setShowAddForm(false);
    setEditingShortcutId(s.app_id);
    setEditName(s.app_name);
    setEditExe(s.exe);
    setEditStartDir(s.start_dir);
    setEditLaunchOpts(s.launch_options);
    setError(null);
  };

  const cancelEditShortcut = () => {
    setEditingShortcutId(null);
    setEditName("");
    setEditExe("");
    setEditStartDir("");
    setEditLaunchOpts("");
  };

  const handleSaveShortcut = async (appId: string) => {
    if (!connected || !editName.trim() || !editExe.trim()) return;
    setSavingShortcut(true);
    setError(null);
    setNotice(null);
    try {
      const res = await updateNonSteamShortcut(host, appId, {
        app_name: editName.trim(),
        exe: editExe.trim(),
        start_dir: editStartDir.trim(),
        launch_options: editLaunchOpts.trim(),
      });
      setShortcuts(res.shortcuts);
      cancelEditShortcut();
      setNotice(
        `Updated Non-Steam shortcut (${res.backup_paths.length} backup saved). Restart Steam to apply changes.`,
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to update shortcut",
      );
    } finally {
      setSavingShortcut(false);
    }
  };

  const handleDeleteShortcut = async (s: NonSteamShortcutEntry) => {
    if (!connected) return;
    setDeletingShortcutId(s.app_id);
    setError(null);
    setNotice(null);
    try {
      const res = await deleteNonSteamShortcut(host, s.app_id);
      setShortcuts(res.shortcuts);
      if (editingShortcutId === s.app_id) {
        cancelEditShortcut();
      }
      setNotice(
        `Removed "${s.app_name}" from Steam shortcuts.vdf (${res.backup_paths.length} backup saved; files on disk were kept). Restart Steam to apply.`,
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to delete shortcut",
      );
    } finally {
      setDeletingShortcutId(null);
    }
  };

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-3">
        <div className="flex items-center gap-2">
          <Gamepad2 className="h-4 w-4 text-[var(--accent-primary)]" />
          <CardTitle>{t("appimage.title")}</CardTitle>
        </div>
        <div className="flex items-center gap-1.5">
          <Button
            size="sm"
            variant={showAddForm ? "default" : "secondary"}
            disabled={!connected}
            onClick={() => {
              setActiveTab("shortcuts");
              setEditingShortcutId(null);
              setShowAddForm((prev) => !prev);
            }}
            className="h-7 gap-1 px-2.5 text-xs"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Shortcut
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={!connected || loading}
            onClick={() => void refresh()}
            title="Refresh shortcuts and AppImages"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          </Button>
        </div>
      </CardHeader>

      <CardContent className="space-y-3">
        {/* Segmented tabs matching GE-Proton Manager */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex rounded-md border border-[var(--border-default)] bg-[var(--bg-base)] p-0.5">
            <button
              type="button"
              onClick={() => setActiveTab("shortcuts")}
              className={`rounded px-3 py-1 text-xs font-medium transition-colors cursor-pointer ${
                activeTab === "shortcuts"
                  ? "bg-[var(--bg-elevated)] text-[var(--accent-primary)]"
                  : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              }`}
            >
              Steam Shortcuts ({shortcuts.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("appimages")}
              className={`rounded px-3 py-1 text-xs font-medium transition-colors cursor-pointer ${
                activeTab === "appimages"
                  ? "bg-[var(--bg-elevated)] text-[var(--accent-primary)]"
                  : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              }`}
            >
              AppImages ({apps.length})
            </button>
          </div>
          <span className="font-mono text-[11px] text-[var(--text-muted)]">
            {activeTab === "shortcuts"
              ? "shortcuts.vdf"
              : shortenHomePath(appsDir)}
          </span>
        </div>

        {error && (
          <div className="rounded-md border border-[var(--state-error)]/40 bg-[var(--state-error)]/10 px-3 py-2 text-xs text-[var(--state-error)]">
            {error}
          </div>
        )}

        {notice && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[var(--state-success)]/40 bg-[var(--state-success)]/10 px-3 py-2 text-xs text-[var(--state-success)]">
            <span>{notice}</span>
            <RestartSteamButton host={host} connected={connected} />
          </div>
        )}

        {!connected ? (
          <p className="text-xs text-[var(--text-muted)]">
            Connect to your Steam Deck to manage Non-Steam shortcuts and
            AppImages.
          </p>
        ) : activeTab === "shortcuts" ? (
          <div className="space-y-3">
            {/* Inline Add Non-Steam Shortcut Form */}
            {showAddForm && (
              <div className="space-y-3 rounded-md border border-[var(--accent-primary)]/40 bg-[var(--bg-base)] p-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-[var(--text-primary)]">
                    Add Existing App / Script to Steam
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowAddForm(false)}
                    className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div className="space-y-1">
                    <label className="text-[11px] text-[var(--text-muted)]">
                      Display Name *
                    </label>
                    <Input
                      value={newName}
                      onChange={(e) => setNewName(e.target.value)}
                      placeholder="e.g. Canh Cut Team Launcher"
                      disabled={creatingShortcut}
                      className="h-8 text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] text-[var(--text-muted)]">
                      Executable Path on Deck *
                    </label>
                    <Input
                      value={newExe}
                      onChange={(e) => setNewExe(e.target.value)}
                      placeholder="e.g. /home/deck/Apps/run-app.sh or .exe"
                      disabled={creatingShortcut}
                      className="h-8 font-mono text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] text-[var(--text-muted)]">
                      Start Directory (optional — auto-detected)
                    </label>
                    <Input
                      value={newStartDir}
                      onChange={(e) => setNewStartDir(e.target.value)}
                      placeholder="Leave blank to use executable's folder"
                      disabled={creatingShortcut}
                      className="h-8 font-mono text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] text-[var(--text-muted)]">
                      Launch Options (optional)
                    </label>
                    <Input
                      value={newLaunchOpts}
                      onChange={(e) => setNewLaunchOpts(e.target.value)}
                      placeholder="e.g. %command% or flatpak args"
                      disabled={creatingShortcut}
                      className="h-8 font-mono text-xs"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2">
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={creatingShortcut}
                    onClick={() => setShowAddForm(false)}
                    className="h-7 text-xs"
                  >
                    Cancel
                  </Button>
                  <Button
                    size="sm"
                    disabled={
                      creatingShortcut || !newName.trim() || !newExe.trim()
                    }
                    onClick={() => void handleCreateShortcut()}
                    className="h-7 text-xs"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    {creatingShortcut ? "Adding..." : "Add to Steam"}
                  </Button>
                </div>
              </div>
            )}

            {shortcuts.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">
                No Non-Steam shortcuts found in Steam shortcuts.vdf. Click{" "}
                <strong>Add Shortcut</strong> above to register any app or
                script on your Steam Deck.
              </p>
            ) : (
              <div className="divide-y divide-[var(--border-default)] rounded-md border border-[var(--border-default)] bg-[var(--bg-base)]">
                {shortcuts.map((s) => {
                  const isEditing = editingShortcutId === s.app_id;
                  const busy = savingShortcut || deletingShortcutId !== null;
                  const isFlatpak = isFlatpakShortcut(s.exe);
                  return (
                    <div key={s.app_id} className="px-3 py-2.5">
                      <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="truncate text-sm font-medium text-[var(--text-primary)]">
                              {s.app_name}
                            </span>
                            <Badge
                              variant={s.exe_exists ? "default" : "warning"}
                              className="px-1.5 py-0 text-[10px]"
                            >
                              {!s.exe_exists && (
                                <AlertTriangle className="h-2.5 w-2.5" />
                              )}
                              {!s.exe_exists
                                ? "Missing Exe"
                                : isFlatpak
                                  ? "Flatpak"
                                  : "Non-Steam"}
                            </Badge>
                            {s.launch_options && (
                              <Badge
                                variant="success"
                                className="px-1.5 py-0 text-[10px]"
                                title={`Launch Options: ${s.launch_options}`}
                              >
                                Launch Opts
                              </Badge>
                            )}
                          </div>
                          <p
                            className="mt-0.5 truncate font-mono text-[11px] text-[var(--text-muted)]"
                            title={`${s.exe} (AppID ${s.app_id})`}
                          >
                            {shortenHomePath(s.exe)}
                          </p>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <Button
                            size="icon"
                            variant={isEditing ? "secondary" : "ghost"}
                            disabled={busy}
                            onClick={() =>
                              isEditing
                                ? cancelEditShortcut()
                                : startEditShortcut(s)
                            }
                            title={`Edit ${s.app_name}`}
                            aria-label={`Edit ${s.app_name}`}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            disabled={busy}
                            onClick={() => void handleDeleteShortcut(s)}
                            title={`Remove ${s.app_name} from Steam shortcuts.vdf`}
                            aria-label={`Remove ${s.app_name}`}
                          >
                            <Trash2 className="h-4 w-4 text-[var(--text-muted)] hover:text-[var(--state-error)]" />
                          </Button>
                        </div>
                      </div>

                      {isEditing && (
                        <div className="mt-3 space-y-2.5 rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] p-3">
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                            <div className="space-y-1">
                              <label className="text-[11px] text-[var(--text-muted)]">
                                Display Name
                              </label>
                              <Input
                                value={editName}
                                onChange={(e) => setEditName(e.target.value)}
                                disabled={savingShortcut}
                                className="h-8 text-xs"
                              />
                            </div>
                            <div className="space-y-1">
                              <label className="text-[11px] text-[var(--text-muted)]">
                                Launch Options
                              </label>
                              <Input
                                value={editLaunchOpts}
                                onChange={(e) =>
                                  setEditLaunchOpts(e.target.value)
                                }
                                disabled={savingShortcut}
                                placeholder="e.g. WINEDLLOVERRIDES=dinput8=n,b %command%"
                                className="h-8 font-mono text-xs"
                              />
                            </div>
                            <div className="space-y-1">
                              <label className="text-[11px] text-[var(--text-muted)]">
                                Executable Path (Exe)
                              </label>
                              <Input
                                value={editExe}
                                onChange={(e) => setEditExe(e.target.value)}
                                disabled={savingShortcut}
                                className="h-8 font-mono text-xs"
                              />
                            </div>
                            <div className="space-y-1">
                              <label className="text-[11px] text-[var(--text-muted)]">
                                Start Directory (StartDir)
                              </label>
                              <Input
                                value={editStartDir}
                                onChange={(e) =>
                                  setEditStartDir(e.target.value)
                                }
                                disabled={savingShortcut}
                                className="h-8 font-mono text-xs"
                              />
                            </div>
                          </div>

                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-[10px] text-[var(--text-muted)]">
                              AppID {s.app_id}
                            </span>
                            <div className="flex items-center gap-2">
                              <Button
                                size="sm"
                                variant="ghost"
                                disabled={savingShortcut}
                                onClick={cancelEditShortcut}
                                className="h-7 text-xs"
                              >
                                <X className="h-3.5 w-3.5" />
                                Cancel
                              </Button>
                              <Button
                                size="sm"
                                disabled={
                                  savingShortcut ||
                                  !editName.trim() ||
                                  !editExe.trim()
                                }
                                onClick={() =>
                                  void handleSaveShortcut(s.app_id)
                                }
                                className="h-7 text-xs"
                              >
                                <Save className="h-3.5 w-3.5" />
                                {savingShortcut ? "Saving..." : "Save Shortcut"}
                              </Button>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                handleSelectFile(e.dataTransfer.files);
              }}
              onClick={() => fileInputRef.current?.click()}
              className={`flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed p-5 text-center transition-colors ${
                dragOver
                  ? "border-[var(--accent-primary)] bg-[var(--bg-elevated)]"
                  : "border-[var(--border-default)] bg-[var(--bg-base)] hover:border-[var(--accent-primary)]/60"
              } ${uploading ? "pointer-events-none opacity-50" : ""}`}
            >
              <FileUp className="h-5 w-5 text-[var(--accent-primary)]" />
              <p className="text-sm font-medium">
                {selectedFile
                  ? `${selectedFile.name} (${formatBytes(selectedFile.size)})`
                  : t("appimage.dropPrompt")}
              </p>
              <p className="text-xs text-[var(--text-muted)]" title={appsDir}>
                {t("appimage.dropDesc", { dir: shortenHomePath(appsDir) })}
              </p>
              <input
                ref={fileInputRef}
                type="file"
                accept=".AppImage,.appimage"
                className="hidden"
                onChange={(e) => {
                  handleSelectFile(e.target.files);
                  e.target.value = "";
                }}
              />
            </div>

            {selectedFile && (
              <div className="space-y-3 rounded-md border border-[var(--border-default)] bg-[var(--bg-base)] p-3">
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div className="space-y-1">
                    <label className="text-xs text-[var(--text-muted)]">
                      Display Name in Steam
                    </label>
                    <Input
                      value={appName}
                      onChange={(e) => setAppName(e.target.value)}
                      placeholder="App name"
                      disabled={uploading}
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs text-[var(--text-muted)]">
                      Launch Options (optional)
                    </label>
                    <Input
                      value={launchOptions}
                      onChange={(e) => setLaunchOptions(e.target.value)}
                      placeholder="e.g. --ozone-platform=wayland"
                      className="font-mono text-xs"
                      disabled={uploading}
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <label className="flex items-center gap-2 text-xs text-[var(--text-primary)] cursor-pointer select-none">
                    <Checkbox
                      checked={addToSteam}
                      onCheckedChange={setAddToSteam}
                      disabled={uploading}
                    />
                    Add as Non-Steam Game (
                    <span className="font-mono">shortcuts.vdf</span>)
                  </label>

                  <div className="flex items-center gap-2">
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={uploading}
                      onClick={() => {
                        setSelectedFile(null);
                        setAppName("");
                        setLaunchOptions("");
                      }}
                    >
                      Cancel
                    </Button>
                    <Button
                      size="sm"
                      disabled={uploading || !appName.trim()}
                      onClick={() => void handleInstall()}
                    >
                      <HardDriveUpload className="h-3.5 w-3.5" />
                      {uploading ? `Uploading ${progress}%` : "Deploy to Deck"}
                    </Button>
                  </div>
                </div>

                {uploading && (
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]">
                    <div
                      className="h-full bg-[var(--accent-primary)] transition-all duration-150"
                      style={{ width: `${progress}%` }}
                    />
                  </div>
                )}
              </div>
            )}

            {apps.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]" title={appsDir}>
                {t("appimage.empty", { dir: shortenHomePath(appsDir) })}
              </p>
            ) : (
              <div className="divide-y divide-[var(--border-default)] rounded-md border border-[var(--border-default)] bg-[var(--bg-base)]">
                {apps.map((app) => (
                  <div
                    key={app.filename}
                    className="flex items-center justify-between gap-3 px-3 py-2"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="truncate font-mono text-sm">
                          {app.filename}
                        </span>
                        <span className="shrink-0 font-mono text-[11px] text-[var(--text-muted)]">
                          {formatBytes(app.size_bytes)}
                        </span>
                      </div>
                      <p className="truncate font-mono text-[11px] text-[var(--text-muted)]">
                        {shortenHomePath(app.path)}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {app.in_steam && (
                        <Badge variant="success">
                          <Gamepad2 className="h-3 w-3" />
                          In Steam
                        </Badge>
                      )}
                      {app.executable && !app.in_steam && (
                        <Badge variant="default">
                          <Check className="h-3 w-3" />
                          Executable
                        </Badge>
                      )}
                      <Button
                        size="icon"
                        variant="ghost"
                        disabled={busyDelete !== null}
                        onClick={() => void handleDelete(app.filename)}
                        title={`Delete ${app.filename}`}
                      >
                        <Trash2 className="h-4 w-4 text-[var(--text-muted)] hover:text-[var(--state-error)]" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
