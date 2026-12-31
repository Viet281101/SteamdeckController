import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  ArrowUpRight,
  Battery,
  BatteryCharging,
  CheckCircle2,
  Clock,
  Cpu,
  Download,
  Fan,
  FileWarning,
  Gamepad2,
  HardDrive,
  HeartPulse,
  RefreshCw,
  Shield,
  Sparkles,
  Terminal,
  Thermometer,
  Wifi,
  Zap,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { AiAdvisorPanel } from "@/components/AiAdvisorPanel";
import { GameThumbnail } from "@/components/GameThumbnail";
import { getCurrentActiveTab } from "@/lib/activeTabStore";
import {
  getDeckOverview,
  type DeckOverviewResponse,
  type GamePlaySummary,
} from "@/lib/api";
import {
  downloadDiagnosticsSnapshot,
  evaluateDeckHealth,
  type HealthInsight,
  type InsightTargetTab,
} from "@/lib/healthInsights";
import { useI18n, type TranslateFn } from "@/lib/i18n";
import { formatTemperature, useSettings } from "@/lib/settingsStore";

interface HomeViewProps {
  host: string;
  connected: boolean;
  onNavigate: (tab: InsightTargetTab, options?: { gameAppId?: string }) => void;
}

const overviewCache = new Map<string, DeckOverviewResponse>();

function formatUptime(secs: number): string {
  if (secs <= 0) return "--";
  const days = Math.floor(secs / 86400);
  const hours = Math.floor((secs % 86400) / 3600);
  const mins = Math.floor((secs % 3600) / 60);
  if (days > 0) return `${days}d ${hours}h ${mins}m`;
  if (hours > 0) return `${hours}h ${mins}m`;
  return `${mins}m`;
}

function formatBytes(bytes: number): string {
  if (bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  return `${value.toFixed(idx >= 2 ? 1 : 0)} ${units[idx]}`;
}

function formatPlaytime(mins: number): string {
  if (mins <= 0) return "No playtime recorded";
  if (mins < 60) return `${mins}m played`;
  const hrs = mins / 60;
  return `${hrs >= 100 ? Math.round(hrs) : hrs.toFixed(1)} hrs`;
}

function formatRelativeTs(tsSecs: number): string {
  if (!tsSecs) return "";
  const nowSecs = Math.floor(Date.now() / 1000);
  const diff = Math.max(0, nowSecs - tsSecs);
  if (diff < 60) return "just now";
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  const days = Math.floor(diff / 86400);
  if (days < 30) return `${days}d ago`;
  return new Date(tsSecs * 1000).toLocaleDateString();
}

function formatBatteryStatus(
  status: string | null,
  t: TranslateFn,
): {
  label: string;
  pluggedIn: boolean;
} {
  const lower = (status ?? "").trim().toLowerCase();
  if (lower === "not charging") {
    return { label: t("home.batteryStatusLimit"), pluggedIn: true };
  }
  if (lower === "full") {
    return { label: t("home.batteryStatusFull"), pluggedIn: true };
  }
  if (lower === "charging") {
    return { label: t("home.batteryStatusCharging"), pluggedIn: true };
  }
  if (lower === "discharging") {
    return { label: t("home.batteryStatusDischarging"), pluggedIn: false };
  }
  return { label: status ?? t("home.batteryStatusUnknown"), pluggedIn: false };
}

function tempTone(temp: number | null, warn = 80, crit = 90): string {
  if (temp === null) return "text-[var(--text-muted)]";
  if (temp >= crit) return "text-[var(--state-error)]";
  if (temp >= warn) return "text-[var(--state-warning)]";
  return "text-[var(--text-primary)]";
}

function healthBadgeVariant(
  healthPct: number | null,
): "success" | "warning" | "error" | "default" {
  if (healthPct === null) return "default";
  if (healthPct >= 85) return "success";
  if (healthPct >= 75) return "warning";
  return "error";
}

function insightAccentClasses(severity: HealthInsight["severity"]): string {
  switch (severity) {
    case "critical":
      return "border-[var(--state-error)]/40 bg-[var(--state-error)]/10";
    case "warning":
      return "border-[var(--state-warning)]/40 bg-[var(--state-warning)]/10";
    case "healthy":
      return "border-[var(--state-success)]/35 bg-[var(--state-success)]/8";
    default:
      return "border-[var(--border-default)] bg-[var(--bg-elevated)]";
  }
}

export function HomeView({ host, connected, onNavigate }: HomeViewProps) {
  const { settings } = useSettings();
  const { lang, t } = useI18n();
  const [overview, setOverview] = useState<DeckOverviewResponse | null>(
    () => overviewCache.get(host) ?? null,
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [gamesMode, setGamesMode] = useState<"top" | "recent">("top");
  const [showAllSensors, setShowAllSensors] = useState(false);

  const refresh = useCallback(async () => {
    if (!connected) return;
    setLoading(true);
    setError(null);
    try {
      const data = await getDeckOverview(host);
      overviewCache.set(host, data);
      setOverview(data);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to load Deck overview.",
      );
    } finally {
      setLoading(false);
    }
  }, [connected, host]);

  useEffect(() => {
    if (!connected) return;
    const cached = overviewCache.get(host);
    if (cached) {
      setOverview(cached);
    }
    void refresh();
  }, [connected, host, refresh]);

  // Gentle 15s background refresh while Home tab is visible
  useEffect(() => {
    if (!connected) return;
    const timer = window.setInterval(() => {
      if (getCurrentActiveTab() === "home") {
        void refresh();
      }
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [connected, refresh]);

  const insights = useMemo(
    () =>
      overview
        ? evaluateDeckHealth(overview, { lang, tempUnit: settings.tempUnit })
        : [],
    [lang, overview, settings.tempUnit],
  );

  const displayedGames: GamePlaySummary[] = useMemo(() => {
    if (!overview) return [];
    if (gamesMode === "recent" && overview.recent_games.length > 0) {
      return overview.recent_games;
    }
    return overview.top_games;
  }, [gamesMode, overview]);

  const isAgentOutdated = Boolean(error && error.includes("404"));

  if (!overview && loading) {
    return (
      <div className="flex h-64 flex-col items-center justify-center gap-3 text-sm text-[var(--text-muted)]">
        <RefreshCw className="h-5 w-5 animate-spin text-[var(--accent-primary)]" />
        <span>{t("home.loadingDiagnostics")}</span>
      </div>
    );
  }

  if (!overview && error) {
    return (
      <Card className="border-[var(--state-warning)]/40">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-sm">
            <AlertTriangle className="h-4 w-4 text-[var(--state-warning)]" />
            {isAgentOutdated
              ? t("home.updateRequired")
              : t("home.unableToLoad")}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-xs text-[var(--text-muted)]">
          <p>{error}</p>
          {isAgentOutdated && (
            <div className="rounded-md border border-[var(--border-default)] bg-[var(--bg-base)] p-3 space-y-1.5">
              <p className="text-[var(--text-primary)] font-medium">
                Update deck-agent on your Steam Deck to enable{" "}
                <code>/api/overview</code>:
              </p>
              <pre className="font-mono text-[11px] text-[var(--accent-primary)]">
                make install-agent
              </pre>
            </div>
          )}
          <div className="flex gap-2">
            <Button size="sm" onClick={() => void refresh()} disabled={loading}>
              <RefreshCw
                className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
              />
              {t("header.retry")}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => onNavigate("remote")}
            >
              {t("home.goToRemote")}
            </Button>
          </div>
        </CardContent>
      </Card>
    );
  }

  if (!overview) return null;

  const { device, battery, thermals, memory, storage_volumes, notable_logs } =
    overview;
  const batteryDisplay = formatBatteryStatus(battery.status, t);
  const isCharging = batteryDisplay.pluggedIn;
  const ramPct =
    memory.ram_total_mb > 0
      ? Math.min(100, (memory.ram_used_mb / memory.ram_total_mb) * 100)
      : 0;

  return (
    <div className="space-y-4 pb-4">
      {/* 1. Hero Device Card */}
      <Card className="border-[var(--border-default)] bg-[var(--bg-surface)]">
        <CardContent className="p-5">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex items-start gap-4 min-w-0">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-[var(--accent-primary)]/30 bg-[var(--accent-primary)]/10 text-[var(--accent-primary)]">
                <Gamepad2 className="h-6 w-6" />
              </div>
              <div className="min-w-0 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-lg font-semibold tracking-tight">
                    {device.model}
                  </h1>
                  <Badge variant="success" className="font-mono text-[11px]">
                    {device.device_name}
                  </Badge>
                  <Badge variant="default" className="font-mono text-[11px]">
                    agent v{device.agent_version}
                  </Badge>
                </div>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--text-muted)]">
                  <span>{device.os_name}</span>
                  <span className="font-mono text-[11px]">
                    Kernel {device.kernel_version}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Clock className="h-3.5 w-3.5" />
                    Up {formatUptime(device.uptime_secs)}
                  </span>
                  {device.wifi_ssid && (
                    <span className="inline-flex items-center gap-1">
                      <Wifi className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                      {device.wifi_ssid}
                      {device.wifi_signal_pct !== null
                        ? ` (${device.wifi_signal_pct}%)`
                        : ""}
                    </span>
                  )}
                  {device.active_vpn ? (
                    <button
                      type="button"
                      onClick={() => onNavigate("vpn")}
                      className="inline-flex items-center gap-1 text-[var(--state-success)] hover:underline cursor-pointer"
                    >
                      <Shield className="h-3.5 w-3.5" />
                      VPN: {device.active_vpn}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onNavigate("vpn")}
                      className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      <Shield className="h-3.5 w-3.5" />
                      {t("home.vpnOff")}
                    </button>
                  )}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <Button
                size="sm"
                variant="secondary"
                onClick={() => onNavigate("remote")}
              >
                <Gamepad2 className="h-3.5 w-3.5" />
                {t("nav.remote")}
              </Button>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => onNavigate("maintenance")}
              >
                <HardDrive className="h-3.5 w-3.5" />
                {t("home.storageBtn")}
              </Button>
              {settings.advancedMode && (
                <>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => onNavigate("terminal")}
                  >
                    <Terminal className="h-3.5 w-3.5" />
                    {t("nav.terminal")}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      downloadDiagnosticsSnapshot(overview, insights)
                    }
                    title={t("home.exportTooltip")}
                  >
                    <Download className="h-3.5 w-3.5" />
                    {t("home.exportSnapshot")}
                  </Button>
                </>
              )}
              <Button
                size="sm"
                variant="ghost"
                onClick={() => void refresh()}
                disabled={loading}
                title={t("home.refreshTooltip")}
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
                />
              </Button>
            </div>
          </div>

          {error && (
            <div className="mt-3 flex items-center gap-2 rounded-md border border-[var(--state-error)]/40 bg-[var(--state-error)]/10 px-3 py-1.5 text-xs text-[var(--state-error)]">
              <AlertCircle className="h-3.5 w-3.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}
        </CardContent>
      </Card>

      {/* 2. Health Insights (Unit 4.4 — Maintenance Advisor Foundation) */}
      <Card>
        <CardHeader className="pb-2">
          <div className="flex items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2 text-sm">
              <Sparkles className="h-4 w-4 text-[var(--accent-primary)]" />
              {t("home.healthInsights")}
            </CardTitle>
            <Badge variant="default" className="text-[10px]">
              {t("home.localDiagnosticsBadge")}
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
            {insights.map((item) => (
              <div
                key={item.id}
                className={`flex flex-col justify-between gap-2 rounded-lg border p-3 ${insightAccentClasses(item.severity)}`}
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    {item.severity === "critical" ? (
                      <AlertCircle className="h-4 w-4 shrink-0 text-[var(--state-error)]" />
                    ) : item.severity === "warning" ? (
                      <AlertTriangle className="h-4 w-4 shrink-0 text-[var(--state-warning)]" />
                    ) : (
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--state-success)]" />
                    )}
                    <span className="text-xs font-semibold text-[var(--text-primary)]">
                      {item.title}
                    </span>
                  </div>
                  <p className="text-xs text-[var(--text-muted)]">
                    {item.summary}
                  </p>
                  <p className="text-[11px] text-[var(--text-primary)]/85">
                    <span className="text-[var(--text-muted)]">
                      {t("home.tipPrefix")}
                    </span>
                    {item.recommended_action}
                  </p>
                </div>
                {item.target_tab &&
                  (item.target_tab !== "terminal" || settings.advancedMode) && (
                    <div className="flex justify-end">
                      <Button
                        size="sm"
                        variant="secondary"
                        className="h-7 text-[11px]"
                        onClick={() => onNavigate(item.target_tab!)}
                      >
                        {item.action_label ?? t("home.inspect")}
                        <ArrowUpRight className="h-3 w-3" />
                      </Button>
                    </div>
                  )}
              </div>
            ))}
          </div>

          {settings.advancedMode && (
            <AiAdvisorPanel overview={overview} insights={insights} />
          )}
        </CardContent>
      </Card>

      {/* 3. System Health Grid (Battery, Thermals, Memory & Storage) */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {/* Battery & Power Card */}
        <Card>
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2 text-sm">
                {isCharging ? (
                  <BatteryCharging className="h-4 w-4 text-[var(--state-success)]" />
                ) : (
                  <Battery className="h-4 w-4 text-[var(--accent-primary)]" />
                )}
                {t("home.batteryPower")}
              </CardTitle>
              <Badge variant={healthBadgeVariant(battery.health_percent)}>
                <HeartPulse className="h-3 w-3" />
                {battery.health_percent !== null
                  ? t("home.healthPct", {
                      pct: battery.health_percent.toFixed(1),
                    })
                  : t("home.healthNa")}
              </Badge>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex items-baseline justify-between">
              <span className="font-mono text-2xl font-semibold">
                {battery.percent !== null ? `${battery.percent}%` : "--"}
              </span>
              <span className="text-xs text-[var(--text-muted)]">
                {batteryDisplay.label}
              </span>
            </div>

            <div className="h-2 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]">
              <div
                className={`h-full rounded-full transition-all ${
                  battery.percent !== null && battery.percent <= 15
                    ? "bg-[var(--state-error)]"
                    : isCharging
                      ? "bg-[var(--state-success)]"
                      : "bg-[var(--accent-primary)]"
                }`}
                style={{ width: `${Math.min(100, battery.percent ?? 0)}%` }}
              />
            </div>

            <div className="grid grid-cols-2 gap-2 pt-1 text-xs">
              <div className="rounded-md border border-[var(--border-default)] bg-[var(--bg-base)] px-2.5 py-1.5">
                <div className="text-[10px] text-[var(--text-muted)]">
                  {t("home.powerDraw")}
                </div>
                <div className="flex items-center gap-1 font-mono font-medium">
                  <Zap className="h-3 w-3 text-[var(--accent-primary)]" />
                  {battery.power_watts !== null
                    ? `${battery.power_watts.toFixed(1)} W`
                    : "--"}
                </div>
              </div>
              <div className="rounded-md border border-[var(--border-default)] bg-[var(--bg-base)] px-2.5 py-1.5">
                <div className="text-[10px] text-[var(--text-muted)]">
                  {t("home.cycleCount")}
                </div>
                <div className="font-mono font-medium">
                  {battery.cycle_count !== null ? battery.cycle_count : "--"}
                </div>
              </div>
              <div className="rounded-md border border-[var(--border-default)] bg-[var(--bg-base)] px-2.5 py-1.5">
                <div className="text-[10px] text-[var(--text-muted)]">
                  {t("home.capacity")}
                </div>
                <div className="font-mono font-medium">
                  {battery.energy_full_wh !== null &&
                  battery.energy_design_wh !== null
                    ? `${battery.energy_full_wh}/${battery.energy_design_wh} Wh`
                    : "--"}
                </div>
              </div>
              <div className="rounded-md border border-[var(--border-default)] bg-[var(--bg-base)] px-2.5 py-1.5">
                <div className="text-[10px] text-[var(--text-muted)]">
                  {t("home.batteryTemp")}
                </div>
                <div
                  className={`font-mono font-medium ${tempTone(battery.temp_c, 40, 45)}`}
                >
                  {formatTemperature(battery.temp_c, settings.tempUnit, 1)}
                </div>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Thermals & Cooling Card */}
        <Card>
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2 text-sm">
                <Thermometer className="h-4 w-4 text-[var(--accent-primary)]" />
                {t("home.thermalsFan")}
              </CardTitle>
              <Badge variant="default" className="font-mono text-[11px]">
                <Fan className="h-3 w-3" />
                {thermals.fan_rpm !== null ? `${thermals.fan_rpm} RPM` : "--"}
              </Badge>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-md border border-[var(--border-default)] bg-[var(--bg-base)] p-2.5">
                <div className="text-[10px] text-[var(--text-muted)]">
                  CPU / APU
                </div>
                <div
                  className={`font-mono text-lg font-semibold ${tempTone(thermals.cpu_temp_c)}`}
                >
                  {formatTemperature(thermals.cpu_temp_c, settings.tempUnit, 1)}
                </div>
              </div>
              <div className="rounded-md border border-[var(--border-default)] bg-[var(--bg-base)] p-2.5">
                <div className="text-[10px] text-[var(--text-muted)]">GPU</div>
                <div
                  className={`font-mono text-lg font-semibold ${tempTone(thermals.gpu_temp_c)}`}
                >
                  {formatTemperature(thermals.gpu_temp_c, settings.tempUnit, 1)}
                </div>
              </div>
              <div className="rounded-md border border-[var(--border-default)] bg-[var(--bg-base)] p-2.5">
                <div className="text-[10px] text-[var(--text-muted)]">
                  NVMe SSD
                </div>
                <div
                  className={`font-mono text-sm font-semibold ${tempTone(thermals.nvme_temp_c, 65, 75)}`}
                >
                  {formatTemperature(
                    thermals.nvme_temp_c,
                    settings.tempUnit,
                    1,
                  )}
                </div>
              </div>
              <div className="rounded-md border border-[var(--border-default)] bg-[var(--bg-base)] p-2.5">
                <div className="text-[10px] text-[var(--text-muted)]">
                  {t("home.loadAvg")}
                </div>
                <div className="font-mono text-sm font-semibold">
                  {memory.load_1m.toFixed(2)}
                </div>
              </div>
            </div>

            {thermals.sensors.length > 0 && (
              <div className="space-y-1.5">
                <button
                  type="button"
                  onClick={() => setShowAllSensors((prev) => !prev)}
                  className="text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  {showAllSensors
                    ? t("home.hideSensors")
                    : t("home.showSensors", { count: thermals.sensors.length })}
                </button>
                {showAllSensors && (
                  <div className="flex flex-wrap gap-1.5">
                    {thermals.sensors.map((s, idx) => (
                      <span
                        key={`${s.name}-${s.label}-${idx}`}
                        className="rounded border border-[var(--border-default)] bg-[var(--bg-base)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-muted)]"
                      >
                        {s.name}/{s.label}:{" "}
                        <span className="text-[var(--text-primary)]">
                          {formatTemperature(s.temp_c, settings.tempUnit)}
                        </span>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Memory & Storage Card */}
        <Card>
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2 text-sm">
                <Cpu className="h-4 w-4 text-[var(--accent-primary)]" />
                {t("home.memoryStorage")}
              </CardTitle>
              <button
                type="button"
                onClick={() => onNavigate("maintenance")}
                className="inline-flex items-center gap-1 text-[11px] text-[var(--accent-primary)] hover:underline cursor-pointer"
              >
                {t("home.cleanup")}
                <ArrowUpRight className="h-3 w-3" />
              </button>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            {/* RAM */}
            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[var(--text-muted)]">RAM</span>
                <span className="font-mono">
                  {(memory.ram_used_mb / 1024).toFixed(1)} /{" "}
                  {(memory.ram_total_mb / 1024).toFixed(1)} GB
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]">
                <div
                  className={`h-full rounded-full ${
                    ramPct >= 90
                      ? "bg-[var(--state-warning)]"
                      : "bg-[var(--accent-primary)]"
                  }`}
                  style={{ width: `${ramPct}%` }}
                />
              </div>
              {memory.swap_total_mb > 0 && (
                <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)]">
                  <span>Swap</span>
                  <span className="font-mono">
                    {(memory.swap_used_mb / 1024).toFixed(1)} /{" "}
                    {(memory.swap_total_mb / 1024).toFixed(1)} GB
                  </span>
                </div>
              )}
            </div>

            {/* Storage Volumes */}
            <div className="space-y-2 border-t border-[var(--border-default)] pt-2.5">
              {storage_volumes.map((vol) => {
                const usedPct =
                  vol.total_bytes > 0
                    ? Math.min(100, (vol.used_bytes / vol.total_bytes) * 100)
                    : 0;
                const freePct = 100 - usedPct;
                return (
                  <div key={vol.mount_point} className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="truncate font-medium">{vol.label}</span>
                      <span className="shrink-0 font-mono text-[11px] text-[var(--text-muted)]">
                        {t("home.freeSpace", {
                          size: formatBytes(vol.available_bytes),
                        })}
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-elevated)]">
                      <div
                        className={`h-full rounded-full ${
                          freePct < 10
                            ? "bg-[var(--state-error)]"
                            : freePct < 18
                              ? "bg-[var(--state-warning)]"
                              : "bg-[var(--accent-primary)]"
                        }`}
                        style={{ width: `${usedPct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* 4. Most Played & Recently Played Games */}
      <Card>
        <CardHeader className="pb-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2 text-sm">
              <Activity className="h-4 w-4 text-[var(--accent-primary)]" />
              {t("home.gamesHighlights")}
              <Badge variant="default" className="text-[10px]">
                {t("home.installedCount", {
                  count: overview.installed_game_count,
                })}
              </Badge>
            </CardTitle>
            <div className="flex items-center gap-2">
              <div className="flex rounded-md border border-[var(--border-default)] bg-[var(--bg-base)] p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setGamesMode("top")}
                  className={`rounded px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                    gamesMode === "top"
                      ? "bg-[var(--bg-elevated)] text-[var(--accent-primary)]"
                      : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {t("home.mostPlayed")}
                </button>
                <button
                  type="button"
                  onClick={() => setGamesMode("recent")}
                  disabled={overview.recent_games.length === 0}
                  className={`rounded px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer disabled:opacity-40 ${
                    gamesMode === "recent"
                      ? "bg-[var(--bg-elevated)] text-[var(--accent-primary)]"
                      : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {t("home.recentGames")}
                </button>
              </div>
              <Button
                size="sm"
                variant="ghost"
                className="h-7 text-xs"
                onClick={() => onNavigate("games")}
              >
                {t("home.allGames")}
                <ArrowUpRight className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {displayedGames.length === 0 ? (
            <p className="py-4 text-center text-xs text-[var(--text-muted)]">
              {t("home.noGamesFound")}
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {displayedGames.map((game) => (
                <button
                  key={game.app_id}
                  type="button"
                  onClick={() =>
                    onNavigate("games", { gameAppId: game.app_id })
                  }
                  className="flex items-center gap-3 rounded-lg border border-[var(--border-default)] bg-[var(--bg-base)] p-2.5 text-left transition-colors hover:border-[var(--accent-primary)]/60 hover:bg-[var(--bg-elevated)]/60 cursor-pointer"
                >
                  <GameThumbnail
                    host={host}
                    appId={game.app_id}
                    name={game.name}
                    isNonSteam={game.is_non_steam}
                    size="sm"
                  />
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="truncate text-xs font-semibold text-[var(--text-primary)]">
                      {game.name}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--text-muted)]">
                      <span className="font-mono">
                        {formatPlaytime(game.playtime_forever_mins)}
                      </span>
                      {game.playtime_2wks_mins > 0 && (
                        <Badge variant="default" className="text-[10px]">
                          +{(game.playtime_2wks_mins / 60).toFixed(1)}h / 2w
                        </Badge>
                      )}
                    </div>
                    <div className="flex items-center gap-2 text-[10px] text-[var(--text-muted)]">
                      <span>{game.is_sd_card ? "microSD" : "SSD"}</span>
                      {game.last_played > 0 && (
                        <span>· {formatRelativeTs(game.last_played)}</span>
                      )}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* 5. Notable System Logs (7-day journalctl digest — Power User Mode only) */}
      {settings.advancedMode && (
        <Card>
          <CardHeader className="pb-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2 text-sm">
                <FileWarning className="h-4 w-4 text-[var(--accent-primary)]" />
                {t("home.notableLogs")}
              </CardTitle>
              <div className="flex items-center gap-2">
                <Badge variant="default" className="font-mono text-[10px]">
                  {t("home.logsScannedBadge", {
                    notable: notable_logs.entries.length,
                    scanned: notable_logs.total_scanned,
                    source: notable_logs.source,
                  })}
                </Badge>
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-7 text-xs"
                  onClick={() => onNavigate("terminal")}
                >
                  {t("insights.openTerminal")}
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            {notable_logs.entries.length === 0 ? (
              <div className="flex items-center gap-2 rounded-lg border border-[var(--state-success)]/30 bg-[var(--state-success)]/8 px-3.5 py-3 text-xs text-[var(--text-muted)]">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--state-success)]" />
                <span>{t("home.noNotableLogs")}</span>
              </div>
            ) : (
              <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
                {notable_logs.entries.map((entry, idx) => (
                  <div
                    key={`${entry.category}-${entry.unit}-${entry.last_seen_ts}-${idx}`}
                    className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-base)] px-3 py-2 text-xs space-y-1"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <Badge
                          variant={
                            entry.severity === "error" ? "error" : "warning"
                          }
                          className="text-[10px] uppercase"
                        >
                          {entry.severity}
                        </Badge>
                        <Badge
                          variant="default"
                          className="font-mono text-[10px]"
                        >
                          {entry.category}
                        </Badge>
                        <span className="font-mono text-[11px] text-[var(--text-muted)]">
                          {entry.unit}
                        </span>
                        {entry.count > 1 && (
                          <Badge
                            variant="default"
                            className="font-mono text-[10px]"
                          >
                            ×{entry.count}
                          </Badge>
                        )}
                      </div>
                      {entry.last_seen_ts > 0 && (
                        <span className="font-mono text-[10px] text-[var(--text-muted)]">
                          {formatRelativeTs(entry.last_seen_ts)}
                        </span>
                      )}
                    </div>
                    <p className="break-words font-mono text-[11px] text-[var(--text-primary)]/90">
                      {entry.message}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
