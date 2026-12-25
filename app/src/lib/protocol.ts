export type MouseButton = "left" | "right" | "middle";

export type GamepadButton =
  | "STEAM"
  | "QAM"
  | "DPAD_UP"
  | "DPAD_DOWN"
  | "DPAD_LEFT"
  | "DPAD_RIGHT"
  | "A"
  | "B"
  | "X"
  | "Y"
  | "LB"
  | "RB"
  | "LT"
  | "RT"
  | "START"
  | "SELECT";

export type ClientMessage =
  | { type: "ping"; ts: number }
  | { type: "pair"; pin: string; client_name: string }
  | { type: "auth"; token: string }
  | { type: "key_event"; key: string; pressed: boolean }
  | { type: "text_paste"; text: string }
  | { type: "mouse_move"; dx: number; dy: number }
  | { type: "mouse_button"; button: MouseButton; pressed: boolean }
  | { type: "mouse_scroll"; dy: number }
  | { type: "gamepad_button"; button: GamepadButton; pressed: boolean }
  | { type: "release_all" };

export interface TaskProgressMessage {
  type: "task_progress";
  task_id: string;
  kind: string;
  action: string;
  target: string;
  status: "running" | "done" | "error";
  message: string;
}

export type ServerMessage =
  | { type: "pong"; ts: number }
  | { type: "pair_ok"; token: string; device_name: string }
  | { type: "auth_ok"; device_name: string }
  | TaskProgressMessage
  | { type: "error"; code: string; message: string; details?: unknown };

export function parseServerMessage(raw: string): ServerMessage | null {
  try {
    const data: unknown = JSON.parse(raw);
    if (!data || typeof data !== "object" || !("type" in data)) {
      return null;
    }
    const record = data as Record<string, unknown>;
    switch (record.type) {
      case "pong":
        if (typeof record.ts === "number") {
          return { type: "pong", ts: record.ts };
        }
        return null;
      case "pair_ok":
        if (
          typeof record.token === "string" &&
          typeof record.device_name === "string"
        ) {
          return {
            type: "pair_ok",
            token: record.token,
            device_name: record.device_name,
          };
        }
        return null;
      case "auth_ok":
        if (typeof record.device_name === "string") {
          return { type: "auth_ok", device_name: record.device_name };
        }
        return null;
      case "task_progress":
        if (
          typeof record.task_id === "string" &&
          typeof record.kind === "string" &&
          typeof record.action === "string" &&
          typeof record.target === "string" &&
          (record.status === "running" ||
            record.status === "done" ||
            record.status === "error") &&
          typeof record.message === "string"
        ) {
          return {
            type: "task_progress",
            task_id: record.task_id,
            kind: record.kind,
            action: record.action,
            target: record.target,
            status: record.status,
            message: record.message,
          };
        }
        return null;
      case "error":
        if (
          typeof record.code === "string" &&
          typeof record.message === "string"
        ) {
          return {
            type: "error",
            code: record.code,
            message: record.message,
            details: record.details,
          };
        }
        return null;
      default:
        return null;
    }
  } catch {
    return null;
  }
}
