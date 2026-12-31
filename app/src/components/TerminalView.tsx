import { useCallback, useEffect, useRef, useState } from "react";
import { Terminal as XTerm } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import "@xterm/xterm/css/xterm.css";
import { Eraser, RefreshCw, Terminal as TerminalIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { getSavedToken } from "@/lib/api";
import { useI18n } from "@/lib/i18n";

interface TerminalViewProps {
  host: string;
  connected: boolean;
  active?: boolean;
}

type PtyStatus = "disconnected" | "connecting" | "ready" | "exited";

interface TermServerPayload {
  type: "ready" | "output" | "exit" | "error";
  shell?: string;
  data?: string;
  code?: number | string | null;
  message?: string;
}

const QUICK_COMMANDS: { label: string; cmd: string }[] = [
  { label: "Disk Usage", cmd: "df -h /home /run/media/* 2>/dev/null\n" },
  {
    label: "Agent Status",
    cmd: "systemctl --user status deck-agent.service --no-pager\n",
  },
  { label: "Flatpak List", cmd: "flatpak list --app\n" },
  { label: "System Info", cmd: "uname -a && free -h\n" },
];

function readCssToken(name: string, fallback: string): string {
  const value = getComputedStyle(document.documentElement)
    .getPropertyValue(name)
    .trim();
  return value || fallback;
}

export function TerminalView({
  host,
  connected,
  active = true,
}: TerminalViewProps) {
  const { t } = useI18n();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const termRef = useRef<XTerm | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const wsRef = useRef<WebSocket | null>(null);

  const [ptyStatus, setPtyStatus] = useState<PtyStatus>("disconnected");
  const [shellName, setShellName] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sessionEpoch, setSessionEpoch] = useState(0);

  const sendInput = useCallback((data: string) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: "input", data }));
    }
  }, []);

  useEffect(() => {
    if (!active || !connected || !termRef.current) return;
    const raf = window.requestAnimationFrame(() => {
      try {
        termRef.current?.focus();
      } catch {
        // ignore focus errors
      }
    });
    return () => window.cancelAnimationFrame(raf);
  }, [active, connected]);

  useEffect(() => {
    if (!connected || !containerRef.current) {
      setPtyStatus("disconnected");
      setShellName(null);
      return;
    }

    const token = getSavedToken();
    if (!token) {
      setError("Pair or connect to the Steam Deck first.");
      return;
    }

    const bgBase = readCssToken("--bg-base", "rgb(11, 14, 20)");
    const textPrimary = readCssToken("--text-primary", "rgb(241, 245, 249)");
    const accent = readCssToken("--accent-primary", "rgb(26, 159, 255)");
    const stateSuccess = readCssToken("--state-success", "rgb(34, 197, 94)");
    const stateWarning = readCssToken("--state-warning", "rgb(245, 158, 11)");
    const stateError = readCssToken("--state-error", "rgb(239, 68, 68)");
    const textMuted = readCssToken("--text-muted", "rgb(148, 163, 184)");

    const term = new XTerm({
      cursorBlink: true,
      fontFamily: "var(--font-mono), monospace",
      fontSize: 13,
      lineHeight: 1.25,
      theme: {
        background: bgBase,
        foreground: textPrimary,
        cursor: accent,
        selectionBackground: accent,
        red: stateError,
        green: stateSuccess,
        yellow: stateWarning,
        blue: accent,
        cyan: accent,
        brightBlack: textMuted,
      },
    });
    const fitAddon = new FitAddon();
    term.loadAddon(fitAddon);
    term.open(containerRef.current);
    fitAddon.fit();
    term.focus();

    termRef.current = term;
    fitRef.current = fitAddon;

    let disposed = false;
    let lastCols = term.cols;
    let lastRows = term.rows;
    let resizeRaf: number | null = null;

    setPtyStatus("connecting");
    setError(null);
    setShellName(null);

    const ws = new WebSocket(`ws://${host}/ws/terminal`);
    wsRef.current = ws;

    ws.onopen = () => {
      if (disposed || wsRef.current !== ws) return;
      fitAddon.fit();
      lastCols = term.cols;
      lastRows = term.rows;
      ws.send(
        JSON.stringify({
          type: "auth",
          token,
          cols: term.cols,
          rows: term.rows,
        }),
      );
    };

    ws.onmessage = (event) => {
      if (disposed || wsRef.current !== ws) return;
      if (typeof event.data !== "string") return;
      try {
        const msg = JSON.parse(event.data) as TermServerPayload;
        if (msg.type === "ready") {
          setError(null);
          setPtyStatus("ready");
          setShellName(msg.shell ?? null);
          term.focus();
        } else if (msg.type === "output" && typeof msg.data === "string") {
          term.write(msg.data);
        } else if (msg.type === "exit") {
          setPtyStatus("exited");
          term.writeln(
            `\r\n\x1b[33m[Shell exited with code ${msg.code ?? "unknown"}]\x1b[0m`,
          );
        } else if (msg.type === "error") {
          setError(msg.message ?? "Terminal session error");
          setPtyStatus("disconnected");
        }
      } catch {
        // ignore malformed frames
      }
    };

    ws.onerror = () => {
      if (disposed || wsRef.current !== ws) return;
      setError("WebSocket connection error on /ws/terminal");
    };

    ws.onclose = () => {
      if (disposed || wsRef.current !== ws) return;
      setPtyStatus((prev) => (prev === "exited" ? "exited" : "disconnected"));
    };

    const dataDisposable = term.onData((data) => {
      if (!disposed && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: "input", data }));
      }
    });

    const resizeObserver = new ResizeObserver(() => {
      if (disposed) return;
      if (resizeRaf !== null) {
        window.cancelAnimationFrame(resizeRaf);
      }
      resizeRaf = window.requestAnimationFrame(() => {
        resizeRaf = null;
        if (disposed) return;
        try {
          fitAddon.fit();
          if (
            ws.readyState === WebSocket.OPEN &&
            (term.cols !== lastCols || term.rows !== lastRows)
          ) {
            lastCols = term.cols;
            lastRows = term.rows;
            ws.send(
              JSON.stringify({
                type: "resize",
                cols: term.cols,
                rows: term.rows,
              }),
            );
          }
        } catch {
          // ignore resize errors during unmount
        }
      });
    });
    resizeObserver.observe(containerRef.current);

    return () => {
      disposed = true;
      if (resizeRaf !== null) {
        window.cancelAnimationFrame(resizeRaf);
      }
      resizeObserver.disconnect();
      dataDisposable.dispose();
      ws.onopen = null;
      ws.onmessage = null;
      ws.onerror = null;
      ws.onclose = null;
      if (
        ws.readyState === WebSocket.OPEN ||
        ws.readyState === WebSocket.CONNECTING
      ) {
        ws.close();
      }
      if (wsRef.current === ws) {
        wsRef.current = null;
      }
      term.dispose();
      termRef.current = null;
      fitRef.current = null;
    };
  }, [connected, host, sessionEpoch]);

  if (!connected) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <TerminalIcon className="h-4 w-4 text-[var(--accent-primary)]" />
            {t("terminal.title")}
          </CardTitle>
        </CardHeader>
        <CardContent className="text-sm text-[var(--text-muted)]">
          {t("terminal.subtitle")}
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="flex h-[calc(100vh-88px)] flex-col overflow-hidden">
      <CardHeader className="shrink-0 pb-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CardTitle className="flex items-center gap-2 text-sm">
              <TerminalIcon className="h-4 w-4 text-[var(--accent-primary)]" />
              {t("terminal.title")}
            </CardTitle>
            <Badge
              variant={
                ptyStatus === "ready"
                  ? "success"
                  : ptyStatus === "connecting"
                    ? "warning"
                    : "default"
              }
              className="text-[11px]"
            >
              {ptyStatus === "ready"
                ? (shellName ?? "Connected")
                : ptyStatus === "connecting"
                  ? "Starting shell..."
                  : ptyStatus === "exited"
                    ? "Session exited"
                    : "Disconnected"}
            </Badge>
          </div>

          <div className="flex items-center gap-1.5">
            <Button
              size="sm"
              variant="ghost"
              onClick={() => termRef.current?.clear()}
              title="Clear terminal screen"
            >
              <Eraser className="h-3.5 w-3.5" />
              Clear
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setSessionEpoch((e) => e + 1)}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Restart Shell
            </Button>
          </div>
        </div>

        {/* Quick Command Chips */}
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] text-[var(--text-muted)]">Quick:</span>
          {QUICK_COMMANDS.map((item) => (
            <button
              key={item.label}
              type="button"
              disabled={ptyStatus !== "ready"}
              onClick={() => {
                sendInput(item.cmd);
                termRef.current?.focus();
              }}
              className="rounded-md border border-[var(--border-default)] bg-[var(--bg-base)] px-2 py-0.5 text-[11px] text-[var(--text-muted)] transition-colors hover:border-[var(--accent-primary)]/60 hover:text-[var(--text-primary)] disabled:opacity-40"
            >
              {item.label}
            </button>
          ))}
        </div>
      </CardHeader>

      <CardContent className="flex min-h-0 flex-1 flex-col gap-2 overflow-hidden">
        {error && (
          <div className="shrink-0 rounded-md border border-[var(--state-error)]/40 bg-[var(--state-error)]/10 px-3 py-2 text-xs text-[var(--state-error)]">
            {error}
          </div>
        )}
        <div
          onClick={() => termRef.current?.focus()}
          className="relative min-h-0 flex-1 overflow-hidden rounded-md border border-[var(--border-default)] bg-[var(--bg-base)]"
        >
          <div
            ref={containerRef}
            className="absolute inset-2 overflow-hidden"
          />
        </div>
      </CardContent>
    </Card>
  );
}
