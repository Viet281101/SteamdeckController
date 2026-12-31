import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import {
  FileUp,
  Globe,
  Info,
  RefreshCw,
  Shield,
  Sparkles,
  Trash2,
  Unplug,
  Zap,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { getCurrentActiveTab } from "@/lib/activeTabStore";
import { useI18n } from "@/lib/i18n";
import { isTauri } from "@/lib/platform";
import {
  connectVpnGate,
  connectVpnProfile,
  deleteVpnProfile,
  disconnectVpn,
  getVpnStatus,
  importVpnProfile,
  listVpnGateServers,
  listVpnProfiles,
  VpnGateServer,
  VpnProfile,
  VpnStatusResponse,
} from "@/lib/api";

interface VpnViewProps {
  host: string;
  connected: boolean;
}

export function VpnView({ host, connected }: VpnViewProps) {
  const { t } = useI18n();
  const [vpnStatus, setVpnStatus] = useState<VpnStatusResponse | null>(null);
  const [profiles, setProfiles] = useState<VpnProfile[]>([]);
  const [activeVpn, setActiveVpn] = useState<string | null>(null);
  const [gateServers, setGateServers] = useState<VpnGateServer[]>([]);
  const [checkedCount, setCheckedCount] = useState<number>(0);
  const [loadingProfiles, setLoadingProfiles] = useState(false);
  const [loadingGate, setLoadingGate] = useState(false);
  const [busyName, setBusyName] = useState<string | null>(null);
  const [showSetupCard, setShowSetupCard] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const refreshProfiles = useCallback(async () => {
    if (!connected) return;
    setLoadingProfiles(true);
    setError(null);
    try {
      const [statusData, listData] = await Promise.all([
        getVpnStatus(host),
        listVpnProfiles(host),
      ]);
      setVpnStatus(statusData);
      setProfiles(listData.profiles);
      setActiveVpn(listData.active);
      if (statusData.ready && !statusData.has_profiles) {
        setShowSetupCard(true);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load VPNs");
    } finally {
      setLoadingProfiles(false);
    }
  }, [connected, host]);

  const refreshVpnGate = useCallback(
    async (force = false) => {
      if (!connected) return;
      setLoadingGate(true);
      setError(null);
      try {
        const data = await listVpnGateServers(host, force);
        setGateServers(data.servers);
        setCheckedCount(data.checked_count);
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : "Failed to fetch live VPN Gate servers",
        );
      } finally {
        setLoadingGate(false);
      }
    },
    [connected, host],
  );

  useEffect(() => {
    if (connected) {
      void refreshProfiles();
      void refreshVpnGate(false);
    }
  }, [connected, refreshProfiles, refreshVpnGate]);

  useEffect(() => {
    if (!connected || !isTauri()) return;
    let unlisten: (() => void) | null = null;
    let cancelled = false;

    const bindNativeOvpnDrop = async () => {
      try {
        const stop = await getCurrentWebview().onDragDropEvent(
          async (event) => {
            if (getCurrentActiveTab() !== "vpn") return;
            if (event.payload.type === "enter") {
              const hasOvpn = event.payload.paths.some((p) =>
                p.toLowerCase().endsWith(".ovpn"),
              );
              if (hasOvpn) setDragOver(true);
            } else if (event.payload.type === "leave") {
              setDragOver(false);
            } else if (event.payload.type === "drop") {
              setDragOver(false);
              const ovpnPaths = event.payload.paths.filter((p) =>
                p.toLowerCase().endsWith(".ovpn"),
              );
              if (ovpnPaths.length === 0) return;
              setError(null);
              setNotice(null);
              setLoadingProfiles(true);
              try {
                for (const p of ovpnPaths) {
                  const bytes = await invoke<ArrayBuffer>("read_local_file", {
                    path: p,
                  });
                  const content = new TextDecoder().decode(bytes);
                  const filename = p.split(/[/\\]/).pop() ?? "profile.ovpn";
                  const data = await importVpnProfile(host, filename, content);
                  setProfiles(data.profiles);
                  setActiveVpn(data.active);
                }
                setShowSetupCard(false);
              } catch (err) {
                setError(
                  err instanceof Error
                    ? err.message
                    : "Failed to import dropped .ovpn",
                );
              } finally {
                setLoadingProfiles(false);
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
        // Plain browser fallback
      }
    };

    void bindNativeOvpnDrop();
    return () => {
      cancelled = true;
      if (unlisten) unlisten();
    };
  }, [connected, host]);

  const handleRefreshAll = () => {
    setNotice(null);
    void refreshProfiles();
    void refreshVpnGate(true);
  };

  const handleConnectVpnGate = async (hostname?: string) => {
    const key = hostname ?? "__best__";
    setBusyName(key);
    setError(null);
    setNotice(null);
    try {
      const data = await connectVpnGate(host, hostname, true);
      setProfiles(data.profiles);
      setActiveVpn(data.active);
      setShowSetupCard(false);
      if (data.active) {
        setNotice(
          `Connected to ${data.active} (OpenVPN 2.6 compatibility applied).`,
        );
      }
      const statusData = await getVpnStatus(host);
      setVpnStatus(statusData);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Failed to connect VPN Gate server",
      );
    } finally {
      setBusyName(null);
    }
  };

  const handleOvpnFiles = async (files: FileList | null) => {
    if (!files || files.length === 0 || !connected) return;
    setError(null);
    setNotice(null);
    setLoadingProfiles(true);
    try {
      for (const file of Array.from(files)) {
        const content = await file.text();
        const data = await importVpnProfile(host, file.name, content);
        setProfiles(data.profiles);
        setActiveVpn(data.active);
      }
      setShowSetupCard(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to import .ovpn");
    } finally {
      setLoadingProfiles(false);
    }
  };

  const handleConnect = async (name: string) => {
    setBusyName(name);
    setError(null);
    setNotice(null);
    try {
      const data = await connectVpnProfile(host, name);
      setProfiles(data.profiles);
      setActiveVpn(data.active);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to connect VPN");
    } finally {
      setBusyName(null);
    }
  };

  const handleDisconnect = async () => {
    setBusyName("__disconnect__");
    setError(null);
    setNotice(null);
    try {
      const data = await disconnectVpn(host);
      setProfiles(data.profiles);
      setActiveVpn(data.active);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to disconnect VPN");
    } finally {
      setBusyName(null);
    }
  };

  const handleDelete = async (name: string) => {
    setBusyName(name);
    setError(null);
    try {
      const data = await deleteVpnProfile(host, name);
      setProfiles(data.profiles);
      setActiveVpn(data.active);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete profile");
    } finally {
      setBusyName(null);
    }
  };

  const isRefreshing = loadingProfiles || loadingGate;

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <Shield className="h-4 w-4 shrink-0 text-[var(--accent-primary)]" />
            <CardTitle className="truncate">{t("vpn.title")}</CardTitle>
            {activeVpn ? (
              <Badge variant="success">
                {t("vpn.activeBadge", { name: activeVpn })}
              </Badge>
            ) : (
              <Badge variant="default">{t("vpn.offBadge")}</Badge>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {connected && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setShowSetupCard((v) => !v)}
                title={t("vpn.setupBtn")}
              >
                <Info className="h-3.5 w-3.5" />
                {t("vpn.setupBtn")}
              </Button>
            )}
            <Button
              size="sm"
              disabled={
                !connected ||
                busyName !== null ||
                (vpnStatus !== null && !vpnStatus.ready)
              }
              onClick={() => void handleConnectVpnGate()}
              title={t("vpn.connectBest")}
            >
              <Zap className="h-3.5 w-3.5" />
              {busyName === "__best__"
                ? t("vpn.connectingBest")
                : t("vpn.connectBest")}
            </Button>
            {activeVpn && (
              <Button
                size="sm"
                variant="secondary"
                disabled={!connected || busyName !== null}
                onClick={() => void handleDisconnect()}
              >
                <Unplug className="h-3.5 w-3.5" />
                {t("common.disconnect")}
              </Button>
            )}
            <Button
              size="sm"
              variant="ghost"
              disabled={!connected || isRefreshing}
              onClick={handleRefreshAll}
              title="Refresh live VPN Gate servers & saved profiles"
            >
              <RefreshCw
                className={`h-4 w-4 ${isRefreshing ? "animate-spin" : ""}`}
              />
            </Button>
          </div>
        </CardHeader>

        <CardContent className="space-y-4">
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

          {/* Missing plugin diagnostic */}
          {connected && vpnStatus && !vpnStatus.ready && (
            <div className="rounded-md border border-[var(--state-warning)]/40 bg-[var(--state-warning)]/10 p-3 text-xs text-[var(--state-warning)] space-y-1">
              <p className="font-medium">
                Steam Deck OpenVPN backend is not ready yet
              </p>
              <p className="text-[var(--text-muted)]">
                Detected:{" "}
                <span className="font-mono">
                  nmcli={String(vpnStatus.nmcli_available)}
                </span>
                ,{" "}
                <span className="font-mono">
                  nm-openvpn={String(vpnStatus.openvpn_plugin_available)}
                </span>
                . SteamOS 3.5+ includes both by default; please ensure SteamOS
                is up to date.
              </p>
            </div>
          )}

          {/* First-time / Guided 1-Click Setup Card */}
          {connected && showSetupCard && vpnStatus?.ready && (
            <div className="rounded-lg border border-[var(--accent-primary)]/40 bg-[var(--bg-elevated)] p-4 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-[var(--accent-primary)]" />
                  <h3 className="text-sm font-semibold">
                    1-Click VPN Gate Setup for Steam Deck
                  </h3>
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setShowSetupCard(false)}
                >
                  Dismiss
                </Button>
              </div>
              <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                Your Steam Deck already has{" "}
                <span className="font-mono text-[var(--text-primary)]">
                  NetworkManager + OpenVPN
                </span>{" "}
                built in. Clicking confirm below will automatically set up VPN
                Gate without touching SteamOS system files or requiring{" "}
                <span className="font-mono">sudo</span>:
              </p>
              <ul className="list-disc pl-5 text-xs text-[var(--text-muted)] space-y-1">
                <li>
                  Fetches live public OpenVPN relays from{" "}
                  <span className="font-mono text-[var(--text-primary)]">
                    vpngate.net
                  </span>{" "}
                  and tests TCP reachability directly from your Steam Deck.
                </li>
                <li>
                  Patches OpenVPN 2.6 cipher settings (
                  <span className="font-mono">data-ciphers</span>) so legacy VPN
                  Gate profiles connect reliably on SteamOS.
                </li>
                <li>
                  Imports the strongest reachable server under{" "}
                  <span className="font-mono">
                    ~/.local/share/deck-agent/vpn/
                  </span>{" "}
                  and activates it immediately so you can open Steam Store
                  without leaving Gaming Mode.
                </li>
              </ul>
              <div className="flex items-center gap-2 pt-1">
                <Button
                  size="sm"
                  disabled={busyName !== null}
                  onClick={() => void handleConnectVpnGate()}
                >
                  <Zap className="h-3.5 w-3.5" />
                  {busyName === "__best__"
                    ? "Setting up & Connecting..."
                    : "Confirm & Setup VPN Gate Now"}
                </Button>
              </div>
            </div>
          )}

          {/* Live Reachable VPN Gate Servers */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <Globe className="h-3.5 w-3.5 text-[var(--accent-primary)]" />
                <p className="text-xs font-medium text-[var(--text-primary)]">
                  {t("vpn.liveServersTitle")}
                </p>
                {checkedCount > 0 && (
                  <span className="font-mono text-[11px] text-[var(--text-muted)]">
                    {t("vpn.reachableStats", {
                      reachable: gateServers.length,
                      tested: checkedCount,
                    })}
                  </span>
                )}
              </div>
              <Button
                size="sm"
                variant="ghost"
                disabled={!connected || loadingGate}
                onClick={() => void refreshVpnGate(true)}
                className="h-7 px-2 text-xs"
              >
                <RefreshCw
                  className={`h-3 w-3 ${loadingGate ? "animate-spin" : ""}`}
                />
                {loadingGate ? t("common.loading") : t("vpn.refreshLive")}
              </Button>
            </div>

            {!connected ? (
              <p className="text-xs text-[var(--text-muted)]">
                Connect to your Steam Deck to probe live VPN Gate relays.
              </p>
            ) : loadingGate && gateServers.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">
                Fetching VPN Gate servers and testing reachability from your
                Steam Deck...
              </p>
            ) : gateServers.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">
                No reachable VPN Gate servers found right now. Click{" "}
                <span className="font-medium text-[var(--text-primary)]">
                  Refresh Live List
                </span>{" "}
                to try again.
              </p>
            ) : (
              <div className="max-h-64 overflow-y-auto divide-y divide-[var(--border-default)] rounded-md border border-[var(--border-default)] bg-[var(--bg-base)]">
                {gateServers.map((srv, idx) => {
                  const isActive = activeVpn === srv.profile_name;
                  const isConnecting = busyName === srv.hostname;
                  return (
                    <div
                      key={`${srv.hostname}-${srv.ip}-${srv.port}`}
                      className="flex items-center justify-between gap-3 px-3 py-2"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <Badge variant={idx === 0 ? "success" : "default"}>
                            {srv.country_short || "??"}
                          </Badge>
                          <span className="truncate font-mono text-sm">
                            {srv.hostname}
                          </span>
                          {idx === 0 && (
                            <Badge variant="success">
                              {t("vpn.fastestBadge")}
                            </Badge>
                          )}
                        </div>
                        <p className="truncate font-mono text-[11px] text-[var(--text-muted)]">
                          {srv.country_long} · {srv.speed_mbps.toFixed(1)} Mbps
                          · {srv.ping_ms}ms from Deck · {srv.ip}:{srv.port}
                        </p>
                      </div>
                      <div className="flex items-center gap-2.5 shrink-0">
                        <span
                          className={`min-w-[72px] text-right text-[11px] font-medium ${
                            isConnecting
                              ? "text-[var(--state-warning)]"
                              : isActive
                                ? "text-[var(--state-success)]"
                                : "text-[var(--text-muted)]"
                          }`}
                        >
                          {isConnecting
                            ? t("vpn.connectingBest")
                            : isActive
                              ? t("vpn.onLabel")
                              : t("vpn.offLabel")}
                        </span>
                        <Switch
                          checked={isActive}
                          disabled={busyName !== null}
                          aria-label={`Toggle VPN ${srv.hostname}`}
                          onCheckedChange={(next) => {
                            if (next) {
                              void handleConnectVpnGate(srv.hostname);
                            } else {
                              void handleDisconnect();
                            }
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Saved Profiles & Manual .ovpn Import */}
          <div className="space-y-3 border-t border-[var(--border-default)] pt-3">
            <p className="text-xs font-medium text-[var(--text-muted)]">
              {t("vpn.savedProfilesTitle")}
            </p>

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                void handleOvpnFiles(e.dataTransfer.files);
              }}
              onClick={() => fileInputRef.current?.click()}
              className={`flex cursor-pointer flex-col items-center justify-center gap-1 rounded-lg border border-dashed p-3.5 text-center transition-colors ${
                dragOver
                  ? "border-[var(--accent-primary)] bg-[var(--bg-elevated)]"
                  : "border-[var(--border-default)] bg-[var(--bg-base)] hover:border-[var(--accent-primary)]/60"
              } ${!connected ? "pointer-events-none opacity-50" : ""}`}
            >
              <FileUp className="h-4 w-4 text-[var(--accent-primary)]" />
              <p className="text-xs font-medium">{t("vpn.dropOvpn")}</p>
              <input
                ref={fileInputRef}
                type="file"
                accept=".ovpn"
                multiple
                className="hidden"
                onChange={(e) => {
                  void handleOvpnFiles(e.target.files);
                  e.target.value = "";
                }}
              />
            </div>

            {connected && profiles.length > 0 && (
              <div className="max-h-48 overflow-y-auto divide-y divide-[var(--border-default)] rounded-md border border-[var(--border-default)] bg-[var(--bg-base)]">
                {profiles.map((profile) => {
                  const isConnecting = busyName === profile.name;
                  return (
                    <div
                      key={profile.name}
                      className="flex items-center justify-between gap-3 px-3 py-2"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="truncate font-mono text-sm">
                          {profile.name}
                        </span>
                      </div>
                      <div className="flex items-center gap-2.5 shrink-0">
                        <span
                          className={`min-w-[72px] text-right text-[11px] font-medium ${
                            isConnecting
                              ? "text-[var(--state-warning)]"
                              : profile.active
                                ? "text-[var(--state-success)]"
                                : "text-[var(--text-muted)]"
                          }`}
                        >
                          {isConnecting
                            ? "Connecting..."
                            : profile.active
                              ? "Connected"
                              : "Off"}
                        </span>
                        <Switch
                          checked={profile.active}
                          disabled={busyName !== null}
                          aria-label={`Toggle VPN profile ${profile.name}`}
                          onCheckedChange={(next) => {
                            if (next) {
                              void handleConnect(profile.name);
                            } else {
                              void handleDisconnect();
                            }
                          }}
                        />
                        <Button
                          size="icon"
                          variant="ghost"
                          disabled={busyName !== null}
                          onClick={() => void handleDelete(profile.name)}
                          title={`Delete ${profile.name}`}
                        >
                          <Trash2 className="h-4 w-4 text-[var(--text-muted)] hover:text-[var(--state-error)]" />
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
