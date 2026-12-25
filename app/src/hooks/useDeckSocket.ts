import { useCallback, useEffect, useRef, useState } from "react";
import {
  ClientMessage,
  parseServerMessage,
  TaskProgressMessage,
} from "@/lib/protocol";

export type ConnectionState =
  | "disconnected"
  | "connecting"
  | "pairing_required"
  | "connected";

const STORAGE_HOST_KEY = "deckcontrol.host";
const STORAGE_TOKEN_KEY = "deckcontrol.token";

export function useDeckSocket() {
  const [host, setHost] = useState<string>(
    () => localStorage.getItem(STORAGE_HOST_KEY) ?? "steamdeck.local:39420",
  );
  const [status, setStatus] = useState<ConnectionState>("disconnected");
  const [deviceName, setDeviceName] = useState<string | null>(null);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lastTaskEvent, setLastTaskEvent] =
    useState<TaskProgressMessage | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const pingIntervalRef = useRef<number | null>(null);

  const send = useCallback((msg: ClientMessage) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }, []);

  const disconnect = useCallback(() => {
    if (pingIntervalRef.current !== null) {
      window.clearInterval(pingIntervalRef.current);
      pingIntervalRef.current = null;
    }
    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }
    setStatus("disconnected");
    setLatencyMs(null);
  }, []);

  const connect = useCallback(
    (targetHost?: string) => {
      const resolvedHost = (targetHost ?? host).trim();
      if (!resolvedHost) return;

      disconnect();
      setHost(resolvedHost);
      localStorage.setItem(STORAGE_HOST_KEY, resolvedHost);
      setStatus("connecting");
      setError(null);

      const ws = new WebSocket(`ws://${resolvedHost}/ws`);
      wsRef.current = ws;

      ws.onopen = () => {
        if (wsRef.current !== ws) return;
        const savedToken = localStorage.getItem(STORAGE_TOKEN_KEY);
        if (savedToken) {
          ws.send(JSON.stringify({ type: "auth", token: savedToken }));
        } else {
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
            localStorage.setItem(STORAGE_TOKEN_KEY, msg.token);
            setDeviceName(msg.device_name);
            setStatus("connected");
            setError(null);
            break;
          case "auth_ok":
            setDeviceName(msg.device_name);
            setStatus("connected");
            setError(null);
            break;
          case "task_progress":
            setLastTaskEvent(msg);
            break;
          case "error":
            setError(`${msg.code}: ${msg.message}`);
            if (msg.code === "UNAUTHORIZED") {
              localStorage.removeItem(STORAGE_TOKEN_KEY);
              setStatus("pairing_required");
            }
            break;
        }
      };

      ws.onerror = () => {
        if (wsRef.current !== ws) return;
        setError("Unable to connect to deck-agent");
      };

      ws.onclose = () => {
        if (wsRef.current !== ws) return;
        if (pingIntervalRef.current !== null) {
          window.clearInterval(pingIntervalRef.current);
          pingIntervalRef.current = null;
        }
        wsRef.current = null;
        setStatus("disconnected");
        setLatencyMs(null);
      };
    },
    [disconnect, host],
  );

  const pair = useCallback(
    (pin: string) => {
      send({
        type: "pair",
        pin: pin.trim(),
        client_name: "Desktop-Client",
      });
    },
    [send],
  );

  useEffect(() => {
    return () => {
      disconnect();
    };
  }, [disconnect]);

  return {
    host,
    setHost,
    status,
    deviceName,
    latencyMs,
    error,
    lastTaskEvent,
    connect,
    disconnect,
    pair,
    send,
  };
}
