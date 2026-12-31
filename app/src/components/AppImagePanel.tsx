import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import {
  Check,
  FileUp,
  Gamepad2,
  HardDriveUpload,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { RestartSteamButton } from "@/components/RestartSteamButton";
import { getCurrentActiveTab } from "@/lib/activeTabStore";
import { isTauri } from "@/lib/platform";
import { shortenHomePath } from "@/lib/utils";
import {
  AppImageEntry,
  deleteAppImage,
  installAppImage,
  listAppImages,
} from "@/lib/api";

interface AppImagePanelProps {
  host: string;
  connected: boolean;
}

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

export function AppImagePanel({ host, connected }: AppImagePanelProps) {
  const [apps, setApps] = useState<AppImageEntry[]>([]);
  const [appsDir, setAppsDir] = useState<string>("/home/deck/Applications");
  const [loading, setLoading] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [appName, setAppName] = useState("");
  const [launchOptions, setLaunchOptions] = useState("");
  const [addToSteam, setAddToSteam] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState<number>(0);
  const [busyDelete, setBusyDelete] = useState<string | null>(null);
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
      const data = await listAppImages(host);
      setApps(data.apps);
      setAppsDir(data.applications_dir);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load AppImages");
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
              if (hasAppImage) setDragOver(true);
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

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0">
        <div className="flex items-center gap-2">
          <HardDriveUpload className="h-4 w-4 text-[var(--accent-primary)]" />
          <CardTitle>AppImage & Non-Steam Shortcuts</CardTitle>
          <Badge variant="default">{apps.length} saved</Badge>
        </div>
        <Button
          size="sm"
          variant="ghost"
          disabled={!connected || loading}
          onClick={() => void refresh()}
          title="Refresh AppImages"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
        </Button>
      </CardHeader>

      <CardContent className="space-y-4">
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
          } ${!connected || uploading ? "pointer-events-none opacity-50" : ""}`}
        >
          <FileUp className="h-5 w-5 text-[var(--accent-primary)]" />
          <p className="text-sm font-medium">
            {selectedFile
              ? `${selectedFile.name} (${formatBytes(selectedFile.size)})`
              : "Drop a .AppImage file here or click to choose"}
          </p>
          <p className="text-xs text-[var(--text-muted)]">
            Streams directly to{" "}
            <span className="font-mono" title={appsDir}>
              {shortenHomePath(appsDir)}
            </span>
            , applies <span className="font-mono">chmod +x</span>, and registers
            in Steam <span className="font-mono">shortcuts.vdf</span>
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

        {!connected ? (
          <p className="text-xs text-[var(--text-muted)]">
            Connect to your Steam Deck to deploy AppImages.
          </p>
        ) : apps.length === 0 ? (
          <p className="text-xs text-[var(--text-muted)]">
            No <span className="font-mono">.AppImage</span> files found in{" "}
            <span className="font-mono" title={appsDir}>
              {shortenHomePath(appsDir)}
            </span>{" "}
            yet.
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
                    {app.path}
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
      </CardContent>
    </Card>
  );
}
