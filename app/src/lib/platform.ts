/**
 * Runtime environment helpers for dual Tauri Desktop + Embedded LAN Web UI support.
 */

const STORAGE_HOST_KEY = "deckcontrol.host";

export function isTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

/**
 * Returns true when running inside the embedded Web UI served directly by `deck-agent`
 * (i.e. browser mode, not Tauri desktop and not local Vite dev server on port 1420).
 */
export function isEmbeddedWebUi(): boolean {
  if (isTauri() || typeof window === "undefined") return false;
  const { host, port } = window.location;
  return Boolean(host) && port !== "1420";
}

export function getDefaultDeckHost(): string {
  if (isEmbeddedWebUi()) {
    return window.location.host;
  }
  return localStorage.getItem(STORAGE_HOST_KEY) ?? "steamdeck.local:39420";
}

export function getDefaultClientName(): string {
  const mode = isTauri() ? "Desktop" : "Web";
  if (typeof navigator === "undefined") {
    return `${mode}-Client`;
  }
  const ua = navigator.userAgent || "";
  let device = "Device";
  if (/iPhone/i.test(ua)) device = "iPhone";
  else if (/iPad/i.test(ua)) device = "iPad";
  else if (/Android/i.test(ua)) device = "Android";
  else if (/Macintosh|Mac OS X/i.test(ua)) device = "macOS";
  else if (/Windows/i.test(ua)) device = "Windows";
  else if (/Linux/i.test(ua)) device = "Linux";
  return `${device} (${mode})`;
}

/**
 * Copies text to the system clipboard with an HTTP-safe fallback for non-HTTPS LAN origins
 * where `navigator.clipboard` is unavailable due to browser Secure Context restrictions.
 */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall back to execCommand below
    }
  }
  try {
    const el = document.createElement("textarea");
    el.value = text;
    el.style.position = "fixed";
    el.style.opacity = "0";
    document.body.appendChild(el);
    el.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(el);
    return ok;
  } catch {
    return false;
  }
}

export type ClipboardReadResult =
  | { ok: true; text: string }
  | { ok: false; reason: "insecure_context" | "blocked" };

export async function readTextFromClipboard(): Promise<ClipboardReadResult> {
  if (!navigator.clipboard?.readText || !window.isSecureContext) {
    return { ok: false, reason: "insecure_context" };
  }
  try {
    const text = await navigator.clipboard.readText();
    return { ok: true, text };
  } catch {
    return { ok: false, reason: "blocked" };
  }
}
