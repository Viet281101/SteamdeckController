import { startTransition, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  Battery,
  BatteryCharging,
  Cpu,
  Gamepad2,
  HardDrive,
  Package,
  Plug,
  Radar,
  Shield,
  Terminal,
  Thermometer,
  Wifi,
  Wrench,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { RemoteInputView } from "@/components/RemoteInputView";
import { AppsView } from "@/components/AppsView";
import { VpnView } from "@/components/VpnView";
import { GamesModsView } from "@/components/GamesModsView";
import { MaintenanceView } from "@/components/MaintenanceView";
import { TerminalView } from "@/components/TerminalView";
import { useDeckSocket } from "@/hooks/useDeckSocket";
import { getSystemTelemetry, type TelemetryResponse } from "@/lib/api";

type NavTab = "remote" | "apps" | "vpn" | "games" | "maintenance" | "terminal";

interface DiscoveredDeck {
  name: string;
  host: string;
  port: number;
}

const NAV_ITEMS: { id: NavTab; label: string; icon: React.ElementType }[] = [
  { id: "remote", label: "Remote", icon: Gamepad2 },
  { id: "apps", label: "Apps", icon: Package },
  { id: "vpn", label: "VPN", icon: Shield },
  { id: "games", label: "Games & Mods", icon: Wrench },
  { id: "maintenance", label: "Maintenance", icon: HardDrive },
  { id: "terminal", label: "Terminal", icon: Terminal },
];

export function App() {
  const [activeTab, setActiveTab] = useState<NavTab>("remote");
  const [visitedTabs, setVisitedTabs] = useState<Set<NavTab>>(
    () => new Set<NavTab>(["remote"]),
  );
  const [pinInput, setPinInput] = useState("");
  const [scanning, setScanning] = useState(false);
  const [discovered, setDiscovered] = useState<DiscoveredDeck[]>([]);
  const [scanNote, setScanNote] = useState<string | null>(null);
  const [telemetry, setTelemetry] = useState<TelemetryResponse | null>(null);
  const deck = useDeckSocket();

  useEffect(() => {
    if (deck.status === "connected") {
      setPinInput("");
      setDiscovered([]);
      setScanNote(null);
    }
  }, [deck.status]);

  useEffect(() => {
    if (deck.status !== "connected") {
      setTelemetry(null);
      return;
    }

    let cancelled = false;
    const poll = async () => {
      try {
        const data = await getSystemTelemetry(deck.host);
        if (!cancelled) setTelemetry(data);
      } catch {
        // Non-fatal: keep last telemetry sample
      }
    };

    void poll();
    const timer = window.setInterval(() => {
      void poll();
    }, 5000);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [deck.status, deck.host]);

  const handleScanDecks = async () => {
    setScanning(true);
    setScanNote(null);
    try {
      const decks = await invoke<DiscoveredDeck[]>("discover_decks", {
        timeoutMs: 1500,
      });
      setDiscovered(decks);
      if (decks.length === 1) {
        const target = `${decks[0].host}:${decks[0].port}`;
        deck.setHost(target);
        setScanNote(`Found ${decks[0].name} (${target})`);
      } else if (decks.length === 0) {
        setScanNote("No Steam Deck found on LAN");
      }
    } catch {
      setScanNote("mDNS scan requires the Tauri desktop app");
    } finally {
      setScanning(false);
    }
  };

  const handleSubmitPin = () => {
    if (pinInput.trim().length < 4) return;
    deck.pair(pinInput);
  };

  const statusBadge = (() => {
    switch (deck.status) {
      case "connected":
        return (
          <Badge variant="success">
            <Wifi className="h-3 w-3" />
            {deck.deviceName ?? "Connected"}
            {deck.latencyMs !== null ? ` · ${deck.latencyMs}ms` : ""}
          </Badge>
        );
      case "connecting":
        return <Badge variant="warning">Connecting...</Badge>;
      case "pairing_required":
        return <Badge variant="warning">PIN Required</Badge>;
      case "disconnected":
        return <Badge variant="default">Disconnected</Badge>;
    }
  })();

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-[var(--bg-base)] text-[var(--text-primary)]">
      {/* Left Navigation Sidebar */}
      <aside className="flex w-52 shrink-0 flex-col border-r border-[var(--border-default)] bg-[var(--bg-surface)] p-3">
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

        <nav className="flex flex-1 flex-col gap-1">
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  startTransition(() => {
                    setActiveTab(id);
                    setVisitedTabs((prev) => {
                      if (prev.has(id)) return prev;
                      const next = new Set(prev);
                      next.add(id);
                      return next;
                    });
                  });
                }}
                className={`flex items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-sm transition-colors cursor-pointer ${
                  active
                    ? "bg-[var(--bg-elevated)] text-[var(--accent-primary)] font-medium"
                    : "text-[var(--text-muted)] hover:bg-[var(--bg-elevated)]/60 hover:text-[var(--text-primary)]"
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                {label}
              </button>
            );
          })}
        </nav>
      </aside>

      {/* Main Area */}
      <div className="flex flex-1 flex-col overflow-hidden">
        {/* Top Status Bar */}
        <header className="flex h-13 shrink-0 items-center justify-between gap-3 border-b border-[var(--border-default)] bg-[var(--bg-surface)] px-4">
          <div className="flex items-center gap-2 min-w-0">
            {statusBadge}
            {telemetry && (
              <div className="hidden items-center gap-1.5 xl:flex">
                {telemetry.battery_percent !== null && (
                  <Badge
                    variant={
                      telemetry.battery_percent <= 15 ? "error" : "default"
                    }
                    className="font-mono text-[11px]"
                    title={telemetry.battery_status ?? "Battery"}
                  >
                    {telemetry.battery_status
                      ?.toLowerCase()
                      .includes("charging") &&
                    !telemetry.battery_status
                      ?.toLowerCase()
                      .includes("discharging") ? (
                      <BatteryCharging className="h-3 w-3 text-[var(--state-success)]" />
                    ) : (
                      <Battery className="h-3 w-3" />
                    )}
                    {telemetry.battery_percent}%
                  </Badge>
                )}
                {(telemetry.cpu_temp_c !== null ||
                  telemetry.gpu_temp_c !== null) && (
                  <Badge
                    variant={
                      Math.max(
                        telemetry.cpu_temp_c ?? 0,
                        telemetry.gpu_temp_c ?? 0,
                      ) >= 90
                        ? "error"
                        : Math.max(
                              telemetry.cpu_temp_c ?? 0,
                              telemetry.gpu_temp_c ?? 0,
                            ) >= 80
                          ? "warning"
                          : "default"
                    }
                    className="font-mono text-[11px]"
                    title="CPU / GPU Temperature"
                  >
                    <Thermometer className="h-3 w-3" />
                    {telemetry.cpu_temp_c !== null
                      ? `${Math.round(telemetry.cpu_temp_c)}°C`
                      : "--"}
                    {telemetry.gpu_temp_c !== null
                      ? ` / ${Math.round(telemetry.gpu_temp_c)}°C`
                      : ""}
                  </Badge>
                )}
                {telemetry.ram_total_mb > 0 && (
                  <Badge
                    variant="default"
                    className="font-mono text-[11px]"
                    title="RAM Usage"
                  >
                    <Cpu className="h-3 w-3" />
                    {(telemetry.ram_used_mb / 1024).toFixed(1)}/
                    {(telemetry.ram_total_mb / 1024).toFixed(0)}G
                  </Badge>
                )}
              </div>
            )}
            {deck.error && (
              <span className="truncate text-xs text-[var(--state-error)]">
                {deck.error}
              </span>
            )}
            {!deck.error && scanNote && (
              <span className="truncate text-xs text-[var(--text-muted)]">
                {scanNote}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <Button
              size="sm"
              variant="ghost"
              onClick={() => void handleScanDecks()}
              disabled={scanning || deck.status === "connected"}
              title="Scan LAN for Steam Deck (mDNS)"
            >
              <Radar
                className={`h-3.5 w-3.5 ${scanning ? "animate-spin" : ""}`}
              />
              {scanning ? "Scanning..." : "Scan"}
            </Button>
            <Input
              value={deck.host}
              onChange={(e) => deck.setHost(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && deck.status === "disconnected") {
                  deck.connect();
                }
              }}
              placeholder="steamdeck.local:39420"
              className="h-8 w-52 font-mono text-xs"
              disabled={deck.status === "connected"}
            />
            {deck.status === "disconnected" ? (
              <Button size="sm" onClick={() => deck.connect()}>
                <Plug className="h-3.5 w-3.5" />
                Connect
              </Button>
            ) : (
              <Button size="sm" variant="secondary" onClick={deck.disconnect}>
                Disconnect
              </Button>
            )}
          </div>
        </header>

        {/* Workspace Content */}
        <main className="flex-1 overflow-y-auto p-4 space-y-4">
          {discovered.length > 1 && deck.status === "disconnected" && (
            <Card className="border-[var(--accent-primary)]/40">
              <CardHeader>
                <CardTitle>Discovered Steam Decks</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-wrap gap-2">
                {discovered.map((d) => {
                  const target = `${d.host}:${d.port}`;
                  return (
                    <Button
                      key={target}
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        deck.setHost(target);
                        deck.connect(target);
                        setDiscovered([]);
                      }}
                    >
                      <Wifi className="h-3.5 w-3.5" />
                      {d.name} ({target})
                    </Button>
                  );
                })}
              </CardContent>
            </Card>
          )}

          {deck.status === "pairing_required" && (
            <Card className="border-[var(--accent-primary)]/50">
              <CardHeader>
                <CardTitle>Pair with Steam Deck</CardTitle>
              </CardHeader>
              <CardContent className="flex items-center gap-2">
                <Input
                  value={pinInput}
                  onChange={(e) => setPinInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") handleSubmitPin();
                  }}
                  placeholder="Enter 6-digit PIN from config.toml"
                  className="max-w-xs font-mono"
                  maxLength={6}
                />
                <Button
                  onClick={handleSubmitPin}
                  disabled={pinInput.trim().length < 4}
                >
                  Pair Device
                </Button>
              </CardContent>
            </Card>
          )}

          {visitedTabs.has("remote") && (
            <div className={activeTab === "remote" ? "block" : "hidden"}>
              <RemoteInputView
                connected={deck.status === "connected"}
                send={deck.send}
              />
            </div>
          )}

          {visitedTabs.has("apps") && (
            <div className={activeTab === "apps" ? "block" : "hidden"}>
              <AppsView
                host={deck.host}
                connected={deck.status === "connected"}
                active={activeTab === "apps"}
                lastTaskEvent={deck.lastTaskEvent}
              />
            </div>
          )}

          {visitedTabs.has("vpn") && (
            <div className={activeTab === "vpn" ? "block" : "hidden"}>
              <VpnView
                host={deck.host}
                connected={deck.status === "connected"}
                active={activeTab === "vpn"}
              />
            </div>
          )}

          {visitedTabs.has("games") && (
            <div className={activeTab === "games" ? "block" : "hidden"}>
              <GamesModsView
                host={deck.host}
                connected={deck.status === "connected"}
                active={activeTab === "games"}
              />
            </div>
          )}

          {visitedTabs.has("maintenance") && (
            <div className={activeTab === "maintenance" ? "block" : "hidden"}>
              <MaintenanceView
                host={deck.host}
                connected={deck.status === "connected"}
              />
            </div>
          )}

          {visitedTabs.has("terminal") && (
            <div className={activeTab === "terminal" ? "block" : "hidden"}>
              <TerminalView
                host={deck.host}
                connected={deck.status === "connected"}
                active={activeTab === "terminal"}
              />
            </div>
          )}
        </main>
      </div>
    </div>
  );
}

export default App;
