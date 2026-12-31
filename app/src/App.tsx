import { lazy, memo, Suspense, useCallback, useEffect, useState } from "react";
import {
  Battery,
  BatteryCharging,
  Cpu,
  Film,
  Gamepad2,
  HardDrive,
  HelpCircle,
  Home,
  Loader2,
  Lock,
  Menu,
  Package,
  RefreshCw,
  Settings,
  Shield,
  Terminal,
  Thermometer,
  Unplug,
  Wifi,
  WifiOff,
  Wrench,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConnectionGate } from "@/components/ConnectionGate";
import { useDeckSocket } from "@/hooks/useDeckSocket";
import { setCurrentActiveTab, type NavTab } from "@/lib/activeTabStore";
import { getSystemTelemetry, type TelemetryResponse } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { isEmbeddedWebUi } from "@/lib/platform";
import { formatTemperature, useSettings } from "@/lib/settingsStore";
import type { TranslationKey } from "@/locales/en";

const NAV_ITEMS: {
  id: NavTab;
  labelKey: TranslationKey;
  icon: React.ElementType;
}[] = [
  { id: "home", labelKey: "nav.home", icon: Home },
  { id: "remote", labelKey: "nav.remote", icon: Gamepad2 },
  { id: "apps", labelKey: "nav.apps", icon: Package },
  { id: "vpn", labelKey: "nav.vpn", icon: Shield },
  { id: "games", labelKey: "nav.games", icon: Wrench },
  { id: "recordings", labelKey: "nav.recordings", icon: Film },
  { id: "maintenance", labelKey: "nav.maintenance", icon: HardDrive },
  { id: "security", labelKey: "nav.security", icon: Lock },
  { id: "terminal", labelKey: "nav.terminal", icon: Terminal },
];

const MemoHomeView = memo(
  lazy(() =>
    import("@/components/HomeView").then((m) => ({ default: m.HomeView })),
  ),
);
const MemoRemoteInputView = memo(
  lazy(() =>
    import("@/components/RemoteInputView").then((m) => ({
      default: m.RemoteInputView,
    })),
  ),
);
const MemoAppsView = memo(
  lazy(() =>
    import("@/components/AppsView").then((m) => ({ default: m.AppsView })),
  ),
);
const MemoVpnView = memo(
  lazy(() =>
    import("@/components/VpnView").then((m) => ({ default: m.VpnView })),
  ),
);
const MemoGamesModsView = memo(
  lazy(() =>
    import("@/components/GamesModsView").then((m) => ({
      default: m.GamesModsView,
    })),
  ),
);
const MemoRecordingsView = memo(
  lazy(() =>
    import("@/components/RecordingsView").then((m) => ({
      default: m.RecordingsView,
    })),
  ),
);
const MemoMaintenanceView = memo(
  lazy(() =>
    import("@/components/MaintenanceView").then((m) => ({
      default: m.MaintenanceView,
    })),
  ),
);
const MemoSecurityView = memo(
  lazy(() =>
    import("@/components/SecurityView").then((m) => ({
      default: m.SecurityView,
    })),
  ),
);
const MemoTerminalView = memo(
  lazy(() =>
    import("@/components/TerminalView").then((m) => ({
      default: m.TerminalView,
    })),
  ),
);
const MemoSettingsView = memo(
  lazy(() =>
    import("@/components/SettingsView").then((m) => ({
      default: m.SettingsView,
    })),
  ),
);
const MemoHelpView = memo(
  lazy(() =>
    import("@/components/HelpView").then((m) => ({
      default: m.HelpView,
    })),
  ),
);

function TabLoadingFallback() {
  const { t } = useI18n();
  return (
    <div className="flex h-full items-center justify-center gap-2 text-xs text-[var(--text-muted)]">
      <Loader2 className="h-4 w-4 animate-spin text-[var(--accent-primary)]" />
      {t("nav.loadingView")}
    </div>
  );
}

const TelemetryPills = memo(function TelemetryPills({
  host,
  connected,
}: {
  host: string;
  connected: boolean;
}) {
  const { settings } = useSettings();
  const { t } = useI18n();
  const [telemetry, setTelemetry] = useState<TelemetryResponse | null>(null);

  useEffect(() => {
    if (!connected) {
      setTelemetry(null);
      return;
    }

    let cancelled = false;
    const poll = async () => {
      try {
        const data = await getSystemTelemetry(host);
        if (!cancelled) setTelemetry(data);
      } catch {
        // Non-fatal: keep last telemetry sample
      }
    };

    void poll();
    const timer = window.setInterval(() => {
      void poll();
    }, settings.telemetryIntervalMs);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [connected, host, settings.telemetryIntervalMs]);

  if (!telemetry) return null;

  return (
    <div className="hidden items-center gap-1.5 xl:flex">
      {telemetry.battery_percent !== null && (
        <Badge
          variant={telemetry.battery_percent <= 15 ? "error" : "default"}
          className="font-mono text-[11px]"
          title={
            telemetry.battery_status?.toLowerCase() === "not charging"
              ? t("header.batteryChargeLimit")
              : (telemetry.battery_status ?? t("header.battery"))
          }
        >
          {["charging", "not charging", "full"].includes(
            (telemetry.battery_status ?? "").trim().toLowerCase(),
          ) ? (
            <BatteryCharging className="h-3 w-3 text-[var(--state-success)]" />
          ) : (
            <Battery className="h-3 w-3" />
          )}
          {telemetry.battery_percent}%
        </Badge>
      )}
      {(telemetry.cpu_temp_c !== null || telemetry.gpu_temp_c !== null) && (
        <Badge
          variant={
            Math.max(telemetry.cpu_temp_c ?? 0, telemetry.gpu_temp_c ?? 0) >= 90
              ? "error"
              : Math.max(
                    telemetry.cpu_temp_c ?? 0,
                    telemetry.gpu_temp_c ?? 0,
                  ) >= 80
                ? "warning"
                : "default"
          }
          className="font-mono text-[11px]"
          title={t("header.cpuGpuTemp")}
        >
          <Thermometer className="h-3 w-3" />
          {formatTemperature(telemetry.cpu_temp_c, settings.tempUnit)}
          {telemetry.gpu_temp_c !== null
            ? ` / ${formatTemperature(telemetry.gpu_temp_c, settings.tempUnit)}`
            : ""}
        </Badge>
      )}
      {telemetry.ram_total_mb > 0 && (
        <Badge
          variant="default"
          className="font-mono text-[11px]"
          title={t("header.ramUsage")}
        >
          <Cpu className="h-3 w-3" />
          {(telemetry.ram_used_mb / 1024).toFixed(1)}/
          {(telemetry.ram_total_mb / 1024).toFixed(0)}G
        </Badge>
      )}
    </div>
  );
});

export function App() {
  const { settings } = useSettings();
  const { t } = useI18n();
  const [enteredWorkspace, setEnteredWorkspace] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<NavTab>("home");
  const [visitedTabs, setVisitedTabs] = useState<Set<NavTab>>(
    () => new Set<NavTab>(["home"]),
  );
  const [selectedGameAppId, setSelectedGameAppId] = useState<string | null>(
    null,
  );
  const deck = useDeckSocket();
  const isConnected = deck.status === "connected";

  const visibleNavItems = NAV_ITEMS.filter(
    (item) => settings.advancedMode || item.id !== "terminal",
  );

  useEffect(() => {
    if (!settings.advancedMode && activeTab === "terminal") {
      setActiveTab("home");
    }
  }, [activeTab, settings.advancedMode]);

  const navigateToTab = useCallback(
    (tab: NavTab, options?: { gameAppId?: string }) => {
      setCurrentActiveTab(tab);
      if (options?.gameAppId) {
        setSelectedGameAppId(options.gameAppId);
      }
      setActiveTab(tab);
      setMobileNavOpen(false);
      setVisitedTabs((prev) => {
        if (prev.has(tab)) return prev;
        const next = new Set(prev);
        next.add(tab);
        return next;
      });
    },
    [],
  );

  // Smart auto-connect on startup when autoConnect is enabled and a paired
  // session exists, OR when served directly by deck-agent (embedded Web UI).
  useEffect(() => {
    if (
      ((settings.autoConnect && deck.hasSavedSession) || isEmbeddedWebUi()) &&
      deck.host.trim()
    ) {
      deck.connect(deck.host, { silentTimeout: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Enter workspace once connected; return to gate if re-pairing is required or session revoked
  useEffect(() => {
    if (deck.status === "connected") {
      setEnteredWorkspace(true);
    } else if (
      deck.status === "pairing_required" ||
      (deck.status === "disconnected" &&
        !deck.hasSavedSession &&
        !deck.reconnecting)
    ) {
      setEnteredWorkspace(false);
    }
  }, [deck.hasSavedSession, deck.reconnecting, deck.status]);

  const handleDisconnect = () => {
    deck.disconnect();
    setEnteredWorkspace(false);
  };

  if (!enteredWorkspace) {
    return (
      <ConnectionGate
        host={deck.host}
        setHost={deck.setHost}
        status={deck.status}
        hasSavedSession={deck.hasSavedSession}
        error={deck.error}
        rateLimitUntil={deck.rateLimitUntil}
        clearError={deck.clearError}
        onConnect={deck.connect}
        onDisconnect={deck.disconnect}
        onPair={deck.pair}
      />
    );
  }

  const statusBadge = (() => {
    if (deck.status === "connected") {
      return (
        <Badge variant="success">
          <Wifi className="h-3 w-3" />
          {deck.deviceName ?? t("header.connected")}
          {deck.latencyMs !== null ? ` · ${deck.latencyMs}ms` : ""}
        </Badge>
      );
    }
    if (deck.status === "connecting" || deck.reconnecting) {
      return (
        <Badge variant="warning">
          <RefreshCw className="h-3 w-3 animate-spin" />
          {t("header.reconnecting")}
        </Badge>
      );
    }
    return (
      <Badge variant="error">
        <WifiOff className="h-3 w-3" />
        {t("header.disconnected")}
      </Badge>
    );
  })();

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-[var(--bg-base)] text-[var(--text-primary)]">
      {/* Desktop Left Navigation Sidebar */}
      <aside className="hidden md:flex w-52 shrink-0 flex-col border-r border-[var(--border-default)] bg-[var(--bg-surface)] p-3">
        <div className="mb-4 flex items-center gap-2.5 px-2 py-1">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[var(--accent-primary)]/20 bg-[var(--accent-primary)]/10 text-[var(--accent-primary)]">
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="h-4 w-4"
              aria-hidden="true"
            >
              <rect x="2" y="6.5" width="20" height="11" rx="3.5" />
              <rect
                x="7"
                y="9"
                width="10"
                height="6"
                rx="1"
                strokeWidth="1.5"
              />
              <circle
                cx="4.6"
                cy="10.2"
                r="0.6"
                fill="currentColor"
                stroke="none"
              />
              <circle
                cx="19.4"
                cy="10.2"
                r="0.6"
                fill="currentColor"
                stroke="none"
              />
              <circle
                cx="4.6"
                cy="13.4"
                r="0.5"
                fill="currentColor"
                stroke="none"
              />
              <circle
                cx="19.4"
                cy="13.4"
                r="0.5"
                fill="currentColor"
                stroke="none"
              />
            </svg>
          </div>
          <span className="text-sm font-semibold tracking-tight">
            DeckController
          </span>
        </div>

        <nav className="flex flex-1 flex-col gap-1 overflow-y-auto">
          {visibleNavItems.map(({ id, labelKey, icon: Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => navigateToTab(id)}
                className={`flex items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-sm transition-colors cursor-pointer ${
                  active
                    ? "bg-[var(--bg-elevated)] text-[var(--accent-primary)] font-medium"
                    : "text-[var(--text-muted)] hover:bg-[var(--bg-elevated)]/60 hover:text-[var(--text-primary)]"
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{t(labelKey)}</span>
              </button>
            );
          })}
        </nav>

        <div className="mt-2 flex flex-col gap-1 border-t border-[var(--border-default)] pt-2">
          <button
            type="button"
            onClick={() => navigateToTab("settings")}
            className={`flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-sm transition-colors cursor-pointer ${
              activeTab === "settings"
                ? "bg-[var(--bg-elevated)] text-[var(--accent-primary)] font-medium"
                : "text-[var(--text-muted)] hover:bg-[var(--bg-elevated)]/60 hover:text-[var(--text-primary)]"
            }`}
          >
            <Settings className="h-4 w-4 shrink-0" />
            <span className="truncate">{t("nav.settings")}</span>
          </button>
          <button
            type="button"
            onClick={() => navigateToTab("help")}
            className={`flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-sm transition-colors cursor-pointer ${
              activeTab === "help"
                ? "bg-[var(--bg-elevated)] text-[var(--accent-primary)] font-medium"
                : "text-[var(--text-muted)] hover:bg-[var(--bg-elevated)]/60 hover:text-[var(--text-primary)]"
            }`}
          >
            <HelpCircle className="h-4 w-4 shrink-0" />
            <span className="truncate">{t("nav.help")}</span>
          </button>
        </div>
      </aside>

      {/* Mobile Slide-Over Navigation Drawer */}
      {mobileNavOpen && (
        <div
          className="fixed inset-0 z-50 flex md:hidden bg-black/60 backdrop-blur-xs"
          onClick={() => setMobileNavOpen(false)}
        >
          <aside
            className="flex h-full w-64 max-w-[80vw] flex-col border-r border-[var(--border-default)] bg-[var(--bg-surface)] p-3 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-4 flex items-center justify-between px-2 py-1">
              <span className="text-sm font-semibold tracking-tight">
                DeckController
              </span>
              <button
                type="button"
                aria-label={t("nav.closeMenu")}
                onClick={() => setMobileNavOpen(false)}
                className="rounded-md p-1 text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <nav className="flex flex-1 flex-col gap-1 overflow-y-auto">
              {visibleNavItems.map(({ id, labelKey, icon: Icon }) => {
                const active = activeTab === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => navigateToTab(id)}
                    className={`flex items-center gap-2.5 rounded-md px-2.5 py-2.5 text-left text-sm transition-colors cursor-pointer ${
                      active
                        ? "bg-[var(--bg-elevated)] text-[var(--accent-primary)] font-medium"
                        : "text-[var(--text-muted)] hover:bg-[var(--bg-elevated)]/60 hover:text-[var(--text-primary)]"
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span className="truncate">{t(labelKey)}</span>
                  </button>
                );
              })}
            </nav>
            <div className="mt-2 flex flex-col gap-1 border-t border-[var(--border-default)] pt-2">
              <button
                type="button"
                onClick={() => navigateToTab("settings")}
                className={`flex w-full items-center gap-2.5 rounded-md px-2.5 py-2.5 text-left text-sm transition-colors cursor-pointer ${
                  activeTab === "settings"
                    ? "bg-[var(--bg-elevated)] text-[var(--accent-primary)] font-medium"
                    : "text-[var(--text-muted)] hover:bg-[var(--bg-elevated)]/60 hover:text-[var(--text-primary)]"
                }`}
              >
                <Settings className="h-4 w-4 shrink-0" />
                <span className="truncate">{t("nav.settings")}</span>
              </button>
              <button
                type="button"
                onClick={() => navigateToTab("help")}
                className={`flex w-full items-center gap-2.5 rounded-md px-2.5 py-2.5 text-left text-sm transition-colors cursor-pointer ${
                  activeTab === "help"
                    ? "bg-[var(--bg-elevated)] text-[var(--accent-primary)] font-medium"
                    : "text-[var(--text-muted)] hover:bg-[var(--bg-elevated)]/60 hover:text-[var(--text-primary)]"
                }`}
              >
                <HelpCircle className="h-4 w-4 shrink-0" />
                <span className="truncate">{t("nav.help")}</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Area */}
      <div className="flex flex-1 flex-col overflow-hidden">
        {/* Top Status Bar */}
        <header className="flex h-13 shrink-0 items-center justify-between gap-2 sm:gap-3 border-b border-[var(--border-default)] bg-[var(--bg-surface)] px-3 sm:px-4">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              aria-label={t("nav.openMenu")}
              onClick={() => setMobileNavOpen(true)}
              className="flex md:hidden h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[var(--border-default)] bg-[var(--bg-base)] text-[var(--text-primary)] hover:bg-[var(--bg-elevated)] cursor-pointer"
            >
              <Menu className="h-4 w-4" />
            </button>
            {statusBadge}
            <div className="hidden lg:flex items-center gap-1.5">
              <TelemetryPills host={deck.host} connected={isConnected} />
            </div>
            {deck.error && (
              <span className="truncate text-xs text-[var(--state-error)]">
                {deck.error}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="hidden font-mono text-xs text-[var(--text-muted)] md:inline">
              {deck.host}
            </span>
            {!isConnected && (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => deck.connect(deck.host)}
                disabled={deck.status === "connecting"}
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${
                    deck.status === "connecting" ? "animate-spin" : ""
                  }`}
                />
                {t("header.retry")}
              </Button>
            )}
            <Button size="sm" variant="ghost" onClick={handleDisconnect}>
              <Unplug className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{t("header.disconnect")}</span>
            </Button>
          </div>
        </header>

        {!isConnected && (
          <div className="mx-4 mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--state-warning)]/40 bg-[var(--state-warning)]/10 px-4 py-2.5 text-xs shrink-0">
            <div className="flex items-center gap-2 text-[var(--state-warning)]">
              <RefreshCw className="h-3.5 w-3.5 animate-spin shrink-0" />
              <span>{t("header.reconnectBanner", { host: deck.host })}</span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <Button
                size="sm"
                variant="secondary"
                className="h-7 text-xs"
                onClick={() => deck.connect(deck.host)}
                disabled={deck.status === "connecting"}
              >
                {t("header.retryNow")}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="h-7 text-xs"
                onClick={handleDisconnect}
              >
                {t("header.switchDeck")}
              </Button>
            </div>
          </div>
        )}

        {/* Workspace Content: stacked visibility-hidden layers preserve layout & scroll with zero reflow */}
        <main className="relative flex-1 overflow-hidden">
          {visitedTabs.has("home") && (
            <div
              aria-hidden={activeTab !== "home"}
              className={`absolute inset-0 overflow-y-auto p-4 [contain:strict] ${
                activeTab === "home"
                  ? "visible z-10"
                  : "invisible pointer-events-none z-0"
              }`}
            >
              <Suspense fallback={<TabLoadingFallback />}>
                <MemoHomeView
                  host={deck.host}
                  connected={isConnected}
                  onNavigate={navigateToTab}
                />
              </Suspense>
            </div>
          )}

          {visitedTabs.has("remote") && (
            <div
              aria-hidden={activeTab !== "remote"}
              className={`absolute inset-0 overflow-y-auto p-4 [contain:strict] ${
                activeTab === "remote"
                  ? "visible z-10"
                  : "invisible pointer-events-none z-0"
              }`}
            >
              <Suspense fallback={<TabLoadingFallback />}>
                <MemoRemoteInputView connected={isConnected} send={deck.send} />
              </Suspense>
            </div>
          )}

          {visitedTabs.has("apps") && (
            <div
              aria-hidden={activeTab !== "apps"}
              className={`absolute inset-0 overflow-y-auto p-4 [contain:strict] ${
                activeTab === "apps"
                  ? "visible z-10"
                  : "invisible pointer-events-none z-0"
              }`}
            >
              <Suspense fallback={<TabLoadingFallback />}>
                <MemoAppsView
                  host={deck.host}
                  connected={isConnected}
                  lastTaskEvent={deck.lastTaskEvent}
                />
              </Suspense>
            </div>
          )}

          {visitedTabs.has("vpn") && (
            <div
              aria-hidden={activeTab !== "vpn"}
              className={`absolute inset-0 overflow-y-auto p-4 [contain:strict] ${
                activeTab === "vpn"
                  ? "visible z-10"
                  : "invisible pointer-events-none z-0"
              }`}
            >
              <Suspense fallback={<TabLoadingFallback />}>
                <MemoVpnView host={deck.host} connected={isConnected} />
              </Suspense>
            </div>
          )}

          {visitedTabs.has("games") && (
            <div
              aria-hidden={activeTab !== "games"}
              className={`absolute inset-0 overflow-y-auto p-4 [contain:strict] ${
                activeTab === "games"
                  ? "visible z-10"
                  : "invisible pointer-events-none z-0"
              }`}
            >
              <Suspense fallback={<TabLoadingFallback />}>
                <MemoGamesModsView
                  host={deck.host}
                  connected={isConnected}
                  initialSelectedAppId={selectedGameAppId}
                />
              </Suspense>
            </div>
          )}

          {visitedTabs.has("recordings") && (
            <div
              aria-hidden={activeTab !== "recordings"}
              className={`absolute inset-0 overflow-y-auto p-4 [contain:strict] ${
                activeTab === "recordings"
                  ? "visible z-10"
                  : "invisible pointer-events-none z-0"
              }`}
            >
              <Suspense fallback={<TabLoadingFallback />}>
                <MemoRecordingsView host={deck.host} connected={isConnected} />
              </Suspense>
            </div>
          )}

          {visitedTabs.has("maintenance") && (
            <div
              aria-hidden={activeTab !== "maintenance"}
              className={`absolute inset-0 overflow-y-auto p-4 [contain:strict] ${
                activeTab === "maintenance"
                  ? "visible z-10"
                  : "invisible pointer-events-none z-0"
              }`}
            >
              <Suspense fallback={<TabLoadingFallback />}>
                <MemoMaintenanceView host={deck.host} connected={isConnected} />
              </Suspense>
            </div>
          )}

          {visitedTabs.has("security") && (
            <div
              aria-hidden={activeTab !== "security"}
              className={`absolute inset-0 overflow-y-auto p-4 [contain:strict] ${
                activeTab === "security"
                  ? "visible z-10"
                  : "invisible pointer-events-none z-0"
              }`}
            >
              <Suspense fallback={<TabLoadingFallback />}>
                <MemoSecurityView host={deck.host} connected={isConnected} />
              </Suspense>
            </div>
          )}

          {visitedTabs.has("terminal") && (
            <div
              aria-hidden={activeTab !== "terminal"}
              className={`absolute inset-0 overflow-y-auto p-4 [contain:strict] ${
                activeTab === "terminal"
                  ? "visible z-10"
                  : "invisible pointer-events-none z-0"
              }`}
            >
              <Suspense fallback={<TabLoadingFallback />}>
                <MemoTerminalView
                  host={deck.host}
                  connected={isConnected}
                  active={activeTab === "terminal"}
                />
              </Suspense>
            </div>
          )}

          {visitedTabs.has("settings") && (
            <div
              aria-hidden={activeTab !== "settings"}
              className={`absolute inset-0 overflow-y-auto p-4 [contain:strict] ${
                activeTab === "settings"
                  ? "visible z-10"
                  : "invisible pointer-events-none z-0"
              }`}
            >
              <Suspense fallback={<TabLoadingFallback />}>
                <MemoSettingsView host={deck.host} onNavigate={navigateToTab} />
              </Suspense>
            </div>
          )}

          {visitedTabs.has("help") && (
            <div
              aria-hidden={activeTab !== "help"}
              className={`absolute inset-0 overflow-y-auto p-4 [contain:strict] ${
                activeTab === "help"
                  ? "visible z-10"
                  : "invisible pointer-events-none z-0"
              }`}
            >
              <Suspense fallback={<TabLoadingFallback />}>
                <MemoHelpView host={deck.host} onNavigate={navigateToTab} />
              </Suspense>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}

export default App;
