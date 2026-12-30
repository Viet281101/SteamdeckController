import { Lock, ShieldCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { SecurityPanel } from "@/components/SecurityPanel";

interface SecurityViewProps {
  host: string;
  connected: boolean;
}

export function SecurityView({ host, connected }: SecurityViewProps) {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 text-base font-semibold text-[var(--text-primary)]">
            <Lock className="h-4 w-4 text-[var(--accent-primary)]" />
            Security & Access Control
          </h2>
          <p className="text-xs text-[var(--text-muted)]">
            Manage paired devices, pairing PIN authorization, and LAN security
            protections on your Steam Deck.
          </p>
        </div>
      </div>

      {/* Paired Devices & PIN Management */}
      <SecurityPanel host={host} connected={connected} />

      {/* Active Runtime Protections */}
      <Card>
        <CardHeader className="pb-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-[var(--state-success)]" />
            <CardTitle className="text-sm">Active Agent Protections</CardTitle>
          </div>
        </CardHeader>
        <CardContent className="grid gap-2.5 sm:grid-cols-3">
          <div className="rounded-md border border-[var(--border-default)] bg-[var(--bg-base)] p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[var(--text-primary)]">
                PIN Brute-Force Guard
              </span>
              <Badge variant="success" className="px-1.5 py-0 text-[10px]">
                Active
              </Badge>
            </div>
            <p className="mt-1 text-[11px] text-[var(--text-muted)]">
              5 failed pairing or PIN-change attempts from an IP trigger
              progressive lockout (60s → 180s → 300s).
            </p>
          </div>

          <div className="rounded-md border border-[var(--border-default)] bg-[var(--bg-base)] p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[var(--text-primary)]">
                Instant Session Revoke
              </span>
              <Badge variant="success" className="px-1.5 py-0 text-[10px]">
                Active
              </Badge>
            </div>
            <p className="mt-1 text-[11px] text-[var(--text-muted)]">
              Revoking a device immediately terminates active Remote Input
              (releasing held keys) and PTY Terminal sessions.
            </p>
          </div>

          <div className="rounded-md border border-[var(--border-default)] bg-[var(--bg-base)] p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[var(--text-primary)]">
                LAN Origin Allowlist
              </span>
              <Badge variant="success" className="px-1.5 py-0 text-[10px]">
                Active
              </Badge>
            </div>
            <p className="mt-1 text-[11px] text-[var(--text-muted)]">
              HTTP CORS and WebSocket upgrades reject public web origins to
              prevent cross-site hijacking on shared Wi-Fi.
            </p>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
