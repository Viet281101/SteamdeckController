import { useCallback, useEffect, useState } from "react";
import {
  BookmarkPlus,
  Clapperboard,
  Download,
  Film,
  Loader2,
  Play,
  Radio,
  RefreshCw,
  Scissors,
  Trash2,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  deleteExportedMp4,
  downloadExportedMp4,
  exportRecordingMp4,
  getExportedMp4Url,
  getRecordingThumbnailUrl,
  listRecordings,
  triggerRecordingHotkey,
  type ExportedClipItem,
  type SteamRecordingItem,
} from "@/lib/api";
import { useI18n } from "@/lib/i18n";

interface RecordingsViewProps {
  host: string;
  connected: boolean;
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

function formatDuration(secs: number | null): string {
  if (secs === null || secs <= 0) return "--";
  const total = Math.round(secs);
  const mins = Math.floor(total / 60);
  const rem = total % 60;
  return `${mins}:${String(rem).padStart(2, "0")}`;
}

export function RecordingsView({ host, connected }: RecordingsViewProps) {
  const { t } = useI18n();
  const [clips, setClips] = useState<SteamRecordingItem[]>([]);
  const [exportsList, setExportsList] = useState<ExportedClipItem[]>([]);
  const [ffmpegAvailable, setFfmpegAvailable] = useState(true);
  const [loading, setLoading] = useState(false);
  const [triggering, setTriggering] = useState<string | null>(null);
  const [selectedClip, setSelectedClip] = useState<SteamRecordingItem | null>(
    null,
  );
  const [startSecs, setStartSecs] = useState("");
  const [endSecs, setEndSecs] = useState("");
  const [editorCompatible, setEditorCompatible] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [previewFile, setPreviewFile] = useState<string | null>(null);
  const [busyExport, setBusyExport] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!connected) return;
    setLoading(true);
    setError(null);
    try {
      const res = await listRecordings(host);
      setFfmpegAvailable(res.ffmpeg_available);
      setClips(res.clips);
      setExportsList(res.exports);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to list Steam recordings",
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

  const handleTrigger = async (action: "toggle_record" | "save_clip") => {
    if (!connected) return;
    setTriggering(action);
    setError(null);
    setNotice(null);
    try {
      const res = await triggerRecordingHotkey(host, action);
      setNotice(`Sent Steam Game Recording hotkey (${res.shortcut}).`);
      window.setTimeout(() => void refresh(), 2500);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to trigger hotkey");
    } finally {
      setTriggering(null);
    }
  };

  const openExportPanel = (clip: SteamRecordingItem) => {
    setSelectedClip(clip);
    setStartSecs("");
    setEndSecs(
      clip.duration_secs ? String(Math.round(clip.duration_secs)) : "",
    );
    setError(null);
  };

  const handleExport = async () => {
    if (!connected || !selectedClip) return;
    setExporting(true);
    setError(null);
    setNotice(null);
    try {
      const startNum = startSecs.trim() ? Number(startSecs.trim()) : undefined;
      const endNum = endSecs.trim() ? Number(endSecs.trim()) : undefined;
      const res = await exportRecordingMp4(host, selectedClip.id, {
        startSecs: Number.isFinite(startNum) ? startNum : undefined,
        endSecs: Number.isFinite(endNum) ? endNum : undefined,
        editorCompatible,
      });
      setNotice(
        `Exported ${res.export.filename} (${formatBytes(res.export.size_bytes)}).`,
      );
      setPreviewFile(res.export.filename);
      setSelectedClip(null);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Export failed");
    } finally {
      setExporting(false);
    }
  };

  const handleDownload = async (filename: string) => {
    setBusyExport(filename);
    setError(null);
    try {
      await downloadExportedMp4(host, filename);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Download failed");
    } finally {
      setBusyExport(null);
    }
  };

  const handleDeleteExport = async (filename: string) => {
    setBusyExport(filename);
    setError(null);
    try {
      await deleteExportedMp4(host, filename);
      if (previewFile === filename) setPreviewFile(null);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Delete failed");
    } finally {
      setBusyExport(null);
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-4 pb-8">
      {/* Header & Remote Hotkey Controls */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-lg font-semibold tracking-tight text-[var(--text-primary)]">
            <Film className="h-5 w-5 text-[var(--accent-primary)]" />
            {t("rec.title")}
          </h1>
          <p className="mt-0.5 text-xs text-[var(--text-muted)]">
            {t("rec.subtitle")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge
            variant={ffmpegAvailable ? "success" : "warning"}
            className="text-[10px]"
          >
            {ffmpegAvailable ? t("rec.ffmpegReady") : t("rec.ffmpegMissing")}
          </Badge>
          <Button
            size="sm"
            variant="secondary"
            disabled={!connected || triggering !== null}
            onClick={() => void handleTrigger("toggle_record")}
          >
            {triggering === "toggle_record" ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Radio className="h-3.5 w-3.5 text-[var(--state-error)]" />
            )}
            {t("rec.toggleRecord")}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            disabled={!connected || triggering !== null}
            onClick={() => void handleTrigger("save_clip")}
          >
            {triggering === "save_clip" ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <BookmarkPlus className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
            )}
            {t("rec.saveClip")}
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
      {!loading && !ffmpegAvailable && (
        <div className="rounded-md border border-[var(--state-warning)]/40 bg-[var(--state-warning)]/10 px-3 py-2 text-xs text-[var(--state-warning)]">
          {t("rec.ffmpegMissingHint")}
        </div>
      )}

      {/* Built-in HTTP Range Video Preview Player */}
      {previewFile && (
        <Card className="border-[var(--accent-primary)]/40">
          <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
            <CardTitle className="flex items-center gap-2 truncate text-sm font-mono">
              <Play className="h-4 w-4 shrink-0 text-[var(--accent-primary)]" />
              <span className="truncate">{previewFile}</span>
            </CardTitle>
            <div className="flex items-center gap-1.5">
              <Button
                size="sm"
                variant="secondary"
                onClick={() => void handleDownload(previewFile)}
              >
                <Download className="h-3.5 w-3.5" />
                {t("rec.downloadMp4")}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setPreviewFile(null)}
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
          </CardHeader>
          <CardContent>
            <video
              key={previewFile}
              src={getExportedMp4Url(host, previewFile)}
              controls
              className="max-h-96 w-full rounded-lg border border-[var(--border-default)] bg-black"
            />
          </CardContent>
        </Card>
      )}

      {/* Quick Trim & Export Drawer */}
      {selectedClip && (
        <Card className="border-[var(--accent-primary)]/40">
          <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
            <CardTitle className="flex items-center gap-2 text-sm">
              <Scissors className="h-4 w-4 text-[var(--accent-primary)]" />
              {selectedClip.game_name} — {t("rec.trimExportBtn")}
            </CardTitle>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setSelectedClip(null)}
            >
              <X className="h-4 w-4" />
            </Button>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="flex flex-col gap-1 text-xs text-[var(--text-muted)]">
                <span>{t("rec.startSecs")}</span>
                <Input
                  type="number"
                  min={0}
                  step="0.5"
                  value={startSecs}
                  onChange={(e) => setStartSecs(e.target.value)}
                  placeholder="0"
                  className="h-8 font-mono text-xs"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs text-[var(--text-muted)]">
                <span>{t("rec.endSecs")}</span>
                <Input
                  type="number"
                  min={0}
                  step="0.5"
                  value={endSecs}
                  onChange={(e) => setEndSecs(e.target.value)}
                  placeholder={
                    selectedClip.duration_secs
                      ? String(Math.round(selectedClip.duration_secs))
                      : "60"
                  }
                  className="h-8 font-mono text-xs"
                />
              </label>
            </div>

            <label className="flex items-center gap-2 text-xs text-[var(--text-primary)] cursor-pointer">
              <input
                type="checkbox"
                checked={editorCompatible}
                onChange={(e) => setEditorCompatible(e.target.checked)}
                className="accent-[var(--accent-primary)]"
              />
              {t("rec.editorCompatible")}
            </label>

            <div className="flex justify-end gap-2">
              <Button
                size="sm"
                variant="ghost"
                disabled={exporting}
                onClick={() => setSelectedClip(null)}
              >
                {t("common.cancel")}
              </Button>
              <Button
                size="sm"
                disabled={exporting || !ffmpegAvailable}
                onClick={() => void handleExport()}
              >
                {exporting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Scissors className="h-3.5 w-3.5" />
                )}
                {exporting ? t("rec.exporting") : t("rec.exportNow")}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Steam Native Game Recordings */}
      <Card>
        <CardHeader className="pb-2">
          <div className="flex items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2 text-sm">
              <Clapperboard className="h-4 w-4 text-[var(--accent-primary)]" />
              {t("rec.steamClipsTitle")}
            </CardTitle>
            <Badge variant="default" className="font-mono text-[10px]">
              {clips.length}
            </Badge>
          </div>
        </CardHeader>
        <CardContent>
          {clips.length === 0 ? (
            <p className="py-4 text-center text-xs text-[var(--text-muted)]">
              {t("rec.noClips")}
            </p>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {clips.map((clip) => (
                <div
                  key={clip.id}
                  className="flex flex-col overflow-hidden rounded-lg border border-[var(--border-default)] bg-[var(--bg-base)]"
                >
                  <div className="relative flex h-28 items-center justify-center bg-[var(--bg-elevated)]">
                    {clip.has_thumbnail ? (
                      <img
                        src={getRecordingThumbnailUrl(host, clip.id)}
                        alt={clip.game_name}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <Film className="h-8 w-8 text-[var(--text-muted)]" />
                    )}
                    <Badge
                      variant="default"
                      className="absolute right-2 top-2 bg-black/70 font-mono text-[10px] text-white"
                    >
                      {formatDuration(clip.duration_secs)}
                    </Badge>
                  </div>
                  <div className="flex flex-1 flex-col justify-between gap-2 p-3 text-xs">
                    <div>
                      <div className="truncate font-semibold text-[var(--text-primary)]">
                        {clip.game_name}
                      </div>
                      <div className="font-mono text-[10px] text-[var(--text-muted)]">
                        {clip.kind} · {formatBytes(clip.size_bytes)} ·{" "}
                        {clip.created_at
                          ? new Date(
                              clip.created_at * 1000,
                            ).toLocaleDateString()
                          : "--"}
                      </div>
                    </div>
                    <Button
                      size="sm"
                      variant="secondary"
                      className="w-full"
                      disabled={!ffmpegAvailable}
                      onClick={() => openExportPanel(clip)}
                    >
                      <Scissors className="h-3.5 w-3.5" />
                      {t("rec.trimExportBtn")}
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Exported .mp4 Clips */}
      <Card>
        <CardHeader className="pb-2">
          <div className="flex items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2 text-sm">
              <Download className="h-4 w-4 text-[var(--accent-primary)]" />
              {t("rec.exportsTitle")}
            </CardTitle>
            <Badge variant="default" className="font-mono text-[10px]">
              {exportsList.length}
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-2">
          {exportsList.length === 0 ? (
            <p className="py-3 text-center text-xs text-[var(--text-muted)]">
              {t("rec.noExports")}
            </p>
          ) : (
            <div className="space-y-1.5">
              {exportsList.map((exp) => (
                <div
                  key={exp.filename}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[var(--border-default)] bg-[var(--bg-base)] px-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="truncate font-mono font-medium text-[var(--text-primary)]">
                      {exp.filename}
                    </div>
                    <div className="font-mono text-[10px] text-[var(--text-muted)]">
                      {formatBytes(exp.size_bytes)} ·{" "}
                      {new Date(exp.created_at * 1000).toLocaleString()}
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <Button
                      size="sm"
                      variant="secondary"
                      className="h-7 px-2 text-xs"
                      onClick={() => setPreviewFile(exp.filename)}
                    >
                      <Play className="h-3.5 w-3.5" />
                      {t("rec.preview")}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-7 px-2 text-xs"
                      disabled={busyExport === exp.filename}
                      onClick={() => void handleDownload(exp.filename)}
                    >
                      <Download className="h-3.5 w-3.5" />
                      {t("rec.downloadMp4")}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-7 px-2 text-xs text-[var(--text-muted)] hover:text-[var(--state-error)]"
                      disabled={busyExport === exp.filename}
                      onClick={() => void handleDeleteExport(exp.filename)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}

          <p className="pt-1 text-[11px] text-[var(--text-muted)]">
            {t("rec.approachNote")}
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
