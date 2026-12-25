import { useCallback, useEffect, useRef, useState } from "react";
import {
  FileUp,
  Power,
  PowerOff,
  RefreshCw,
  Shield,
  Trash2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { FlatpakPanel } from "@/components/FlatpakPanel";
import {
  connectVpnProfile,
  deleteVpnProfile,
  disconnectVpn,
  importVpnProfile,
  listVpnProfiles,
  VpnProfile,
} from "@/lib/api";
import { TaskProgressMessage } from "@/lib/protocol";

interface AppsVpnViewProps {
  host: string;
  connected: boolean;
  lastTaskEvent: TaskProgressMessage | null;
}

export function AppsVpnView({
  host,
  connected,
  lastTaskEvent,
}: AppsVpnViewProps) {
  const [profiles, setProfiles] = useState<VpnProfile[]>([]);
  const [activeVpn, setActiveVpn] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [busyName, setBusyName] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const refresh = useCallback(async () => {
    if (!connected) return;
    setLoading(true);
    setError(null);
    try {
      const data = await listVpnProfiles(host);
      setProfiles(data.profiles);
      setActiveVpn(data.active);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load VPNs");
    } finally {
      setLoading(false);
    }
  }, [connected, host]);

  useEffect(() => {
    if (connected) {
      void refresh();
    }
  }, [connected, refresh]);

  const handleOvpnFiles = async (files: FileList | null) => {
    if (!files || files.length === 0 || !connected) return;
    setError(null);
    setLoading(true);
    try {
      for (const file of Array.from(files)) {
        const content = await file.text();
        const data = await importVpnProfile(host, file.name, content);
        setProfiles(data.profiles);
        setActiveVpn(data.active);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to import .ovpn");
    } finally {
      setLoading(false);
    }
  };

  const handleConnect = async (name: string) => {
    setBusyName(name);
    setError(null);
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

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0">
          <div className="flex items-center gap-2">
            <Shield className="h-4 w-4 text-[var(--accent-primary)]" />
            <CardTitle>OpenVPN & VPN Gate Switcher</CardTitle>
            {activeVpn ? (
              <Badge variant="success">Active: {activeVpn}</Badge>
            ) : (
              <Badge variant="default">VPN Off</Badge>
            )}
          </div>
          <div className="flex items-center gap-2">
            {activeVpn && (
              <Button
                size="sm"
                variant="secondary"
                disabled={!connected || busyName !== null}
                onClick={() => void handleDisconnect()}
              >
                <PowerOff className="h-3.5 w-3.5" />
                Disconnect
              </Button>
            )}
            <Button
              size="sm"
              variant="ghost"
              disabled={!connected || loading}
              onClick={() => void refresh()}
              title="Refresh VPN profiles"
            >
              <RefreshCw
                className={`h-4 w-4 ${loading ? "animate-spin" : ""}`}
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
            className={`flex cursor-pointer flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed p-5 text-center transition-colors ${
              dragOver
                ? "border-[var(--accent-primary)] bg-[var(--bg-elevated)]"
                : "border-[var(--border-default)] bg-[var(--bg-base)] hover:border-[var(--accent-primary)]/60"
            } ${!connected ? "pointer-events-none opacity-50" : ""}`}
          >
            <FileUp className="h-5 w-5 text-[var(--accent-primary)]" />
            <p className="text-sm font-medium">
              Drop <span className="font-mono">.ovpn</span> files here or click
              to import
            </p>
            <p className="text-xs text-[var(--text-muted)]">
              Supports VPN Gate & OpenVPN configs — switch profiles without
              leaving Gaming Mode
            </p>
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

          {!connected ? (
            <p className="text-xs text-[var(--text-muted)]">
              Connect to your Steam Deck to manage OpenVPN profiles.
            </p>
          ) : profiles.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)]">
              No OpenVPN profiles found on Steam Deck yet. Drop a{" "}
              <span className="font-mono">.ovpn</span> file above to add one.
            </p>
          ) : (
            <div className="divide-y divide-[var(--border-default)] rounded-md border border-[var(--border-default)] bg-[var(--bg-base)]">
              {profiles.map((profile) => (
                <div
                  key={profile.name}
                  className="flex items-center justify-between gap-3 px-3 py-2.5"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="truncate font-mono text-sm">
                      {profile.name}
                    </span>
                    {profile.active && <Badge variant="success">Connected</Badge>}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {profile.active ? (
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={busyName !== null}
                        onClick={() => void handleDisconnect()}
                      >
                        <PowerOff className="h-3.5 w-3.5" />
                        Disconnect
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        disabled={busyName !== null}
                        onClick={() => void handleConnect(profile.name)}
                      >
                        <Power className="h-3.5 w-3.5" />
                        {busyName === profile.name ? "Connecting..." : "Connect"}
                      </Button>
                    )}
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
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <FlatpakPanel
        host={host}
        connected={connected}
        lastTaskEvent={lastTaskEvent}
      />

      <Card>
        <CardHeader>
          <CardTitle>AppImage & Non-Steam Shortcuts</CardTitle>
        </CardHeader>
        <CardContent className="text-sm text-[var(--text-muted)]">
          Coming next in Phase 2 (Unit 2.3: Streaming File Transfer & AppImage{" "}
          <span className="font-mono">shortcuts.vdf</span> installer).
        </CardContent>
      </Card>
    </div>
  );
}
