import { useCallback, useEffect, useRef, useState } from "react";
import { getDefaultClientName, getDefaultDeckHost } from "@/lib/platform";
import {
  ClientMessage,
  parseServerMessage,
  TaskProgressMessage,
} from "@/lib/protocol";

export type ConnectionState =
  "disconnected" | "connecting" | "pairing_required" | "connected";

const STORAGE_HOST_KEY = "deckcontrol.host";
const STORAGE_TOKEN_KEY = "deckcontrol.token";
const CONNECT_TIMEOUT_MS = 4500;
const RECONNECT_DELAY_MS = 3000;

export interface ConnectOptions {
  silentTimeout?: boolean;
}

export function useDeckSocket() {
  const [host, setHost] = useState<string>(() => getDefaultDeckHost());
  const [status, setStatus] = useState<ConnectionState>("disconnected");
  const [reconnecting, setReconnecting] = useState(false);
  const [hasSavedSession, setHasSavedSession] = useState<boolean>(() =>
    Boolean(localStorage.getItem(STORAGE_TOKEN_KEY)),
  );
  const [deviceName, setDeviceName] = useState<string | null>(null);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [rateLimitUntil, setRateLimitUntil] = useState<number | null>(null);
  const [lastTaskEvent, setLastTaskEvent] =
    useState<TaskProgressMessage | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const pingIntervalRef = useRef<number | null>(null);
  const connectTimeoutRef = useRef<number | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const manualDisconnectRef = useRef(false);
  const wasConnectedRef = useRef(false);
  const hostRef = useRef(host);
  hostRef.current = host;

  const clearTimers = useCallback(() => {
    if (pingIntervalRef.current !== null) {
      window.clearInterval(pingIntervalRef.current);
      pingIntervalRef.current = null;
    }
    if (connectTimeoutRef.current !== null) {
      window.clearTimeout(connectTimeoutRef.current);
      connectTimeoutRef.current = null;
    }
    if (reconnectTimerRef.current !== null) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
  }, []);

  const clearError = useCallback(() => {
    setError(null);
  }, []);

  const send = useCallback((msg: ClientMessage) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }, []);

  const closeSocketOnly = useCallback(() => {
    clearTimers();
    if (wsRef.current) {
      wsRef.current.onopen = null;
      wsRef.current.onmessage = null;
      wsRef.current.onerror = null;
      wsRef.current.onclose = null;
      wsRef.current.close();
      wsRef.current = null;
    }
  }, [clearTimers]);

  const disconnect = useCallback(() => {
    manualDisconnectRef.current = true;
    wasConnectedRef.current = false;
    closeSocketOnly();
    setReconnecting(false);
    setStatus("disconnected");
    setLatencyMs(null);
    setError(null);
    setRateLimitUntil(null);
  }, [closeSocketOnly]);

  const connect = useCallback(
    (targetHost?: string, options?: ConnectOptions) => {
      const resolvedHost = (targetHost ?? hostRef.current).trim();
      if (!resolvedHost) return;

      manualDisconnectRef.current = false;
      closeSocketOnly();
      setHost(resolvedHost);
      hostRef.current = resolvedHost;
      localStorage.setItem(STORAGE_HOST_KEY, resolvedHost);
      setStatus("connecting");
      setError(null);

      let ws: WebSocket;
      try {
        ws = new WebSocket(`ws://${resolvedHost}/ws`);
      } catch {
        setStatus("disconnected");
        setError("Invalid host address format");
        return;
      }
      wsRef.current = ws;

      connectTimeoutRef.current = window.setTimeout(() => {
        if (wsRef.current !== ws) return;
        ws.onopen = null;
        ws.onmessage = null;
        ws.onerror = null;
        ws.onclose = null;
        ws.close();
        wsRef.current = null;
        setStatus("disconnected");
        setLatencyMs(null);

        if (wasConnectedRef.current && !manualDisconnectRef.current) {
          setReconnecting(true);
          reconnectTimerRef.current = window.setTimeout(() => {
            if (!manualDisconnectRef.current && wasConnectedRef.current) {
              connect(hostRef.current, { silentTimeout: true });
            }
          }, RECONNECT_DELAY_MS);
        } else if (!options?.silentTimeout) {
          setError(
            "Connection timed out — ensure your Steam Deck is awake on the same LAN",
          );
        }
      }, CONNECT_TIMEOUT_MS);

      ws.onopen = () => {
        if (wsRef.current !== ws) return;
        const savedToken = localStorage.getItem(STORAGE_TOKEN_KEY);
        if (savedToken) {
          ws.send(JSON.stringify({ type: "auth", token: savedToken }));
        } else {
          if (connectTimeoutRef.current !== null) {
            window.clearTimeout(connectTimeoutRef.current);
            connectTimeoutRef.current = null;
          }
          setReconnecting(false);
          setStatus("pairing_required");
        }
        pingIntervalRef.current = window.setInterval(() => {
          if (wsRef.current === ws && ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: "ping", ts: Date.now() }));
          }
        }, 3000);
      };

      ws.onmessage = (event) => {
        if (wsRef.current !== ws) return;
        if (typeof event.data !== "string") return;
        const msg = parseServerMessage(event.data);
        if (!msg) return;

        switch (msg.type) {
          case "pong":
            setLatencyMs(Math.max(1, Date.now() - msg.ts));
            break;
          case "pair_ok":
            if (connectTimeoutRef.current !== null) {
              window.clearTimeout(connectTimeoutRef.current);
              connectTimeoutRef.current = null;
            }
            localStorage.setItem(STORAGE_TOKEN_KEY, msg.token);
            setHasSavedSession(true);
            wasConnectedRef.current = true;
            setReconnecting(false);
            setDeviceName(msg.device_name);
            setStatus("connected");
            setError(null);
            setRateLimitUntil(null);
            break;
          case "auth_ok":
            if (connectTimeoutRef.current !== null) {
              window.clearTimeout(connectTimeoutRef.current);
              connectTimeoutRef.current = null;
            }
            wasConnectedRef.current = true;
            setReconnecting(false);
            setDeviceName(msg.device_name);
            setStatus("connected");
            setError(null);
            setRateLimitUntil(null);
            break;
          case "task_progress":
            setLastTaskEvent(msg);
            break;
          case "error":
            if (connectTimeoutRef.current !== null) {
              window.clearTimeout(connectTimeoutRef.current);
              connectTimeoutRef.current = null;
            }
            setError(`${msg.code}: ${msg.message}`);
            if (msg.code === "RATE_LIMITED") {
              const details = msg.details as
                { retry_after_secs?: unknown } | undefined;
              const secs =
                typeof details?.retry_after_secs === "number" &&
                details.retry_after_secs > 0
                  ? details.retry_after_secs
                  : 60;
              setRateLimitUntil(Date.now() + secs * 1000);
            }
            if (msg.code === "UNAUTHORIZED") {
              localStorage.removeItem(STORAGE_TOKEN_KEY);
              setHasSavedSession(false);
              wasConnectedRef.current = false;
              setReconnecting(false);
              setStatus("pairing_required");
            }
            break;
        }
      };

      ws.onerror = () => {
        if (wsRef.current !== ws) return;
        if (!options?.silentTimeout && !wasConnectedRef.current) {
          setError("Unable to connect to deck-agent");
        }
      };

      ws.onclose = () => {
        if (wsRef.current !== ws) return;
        clearTimers();
        wsRef.current = null;
        setStatus("disconnected");
        setLatencyMs(null);

        if (wasConnectedRef.current && !manualDisconnectRef.current) {
          setReconnecting(true);
          reconnectTimerRef.current = window.setTimeout(() => {
            if (!manualDisconnectRef.current && wasConnectedRef.current) {
              connect(hostRef.current, { silentTimeout: true });
            }
          }, RECONNECT_DELAY_MS);
        }
      };
    },
    [clearTimers, closeSocketOnly],
  );

  const pair = useCallback(
    (pin: string) => {
      send({
        type: "pair",
        pin: pin.trim(),
        client_name: getDefaultClientName(),
      });
    },
    [send],
  );

  useEffect(() => {
    return () => {
      manualDisconnectRef.current = true;
      closeSocketOnly();
      setStatus("disconnected");
    };
  }, [closeSocketOnly]);

  return {
    host,
    setHost,
    status,
    reconnecting,
    hasSavedSession,
    deviceName,
    latencyMs,
    error,
    rateLimitUntil,
    clearError,
    lastTaskEvent,
    connect,
    disconnect,
    pair,
    send,
  };
}
