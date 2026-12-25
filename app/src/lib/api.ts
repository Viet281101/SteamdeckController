export interface VpnProfile {
  name: string;
  active: boolean;
}

export interface VpnListResponse {
  profiles: VpnProfile[];
  active: string | null;
}

interface HttpErrorPayload {
  code?: string;
  message?: string;
}

export function getSavedToken(): string | null {
  return localStorage.getItem("deckcontrol.token");
}

async function apiRequest<T>(
  host: string,
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const token = getSavedToken();
  if (!token) {
    throw new Error("Pair or connect to the Steam Deck first.");
  }

  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${token}`);
  if (init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const res = await fetch(`http://${host}${path}`, {
    ...init,
    headers,
  });

  if (!res.ok) {
    let msg = `HTTP ${res.status}`;
    try {
      const errBody = (await res.json()) as HttpErrorPayload;
      if (errBody.message) {
        msg = errBody.code
          ? `${errBody.code}: ${errBody.message}`
          : errBody.message;
      }
    } catch {
      // ignore non-JSON error bodies
    }
    throw new Error(msg);
  }

  return (await res.json()) as T;
}

export function listVpnProfiles(host: string): Promise<VpnListResponse> {
  return apiRequest<VpnListResponse>(host, "/api/vpn/profiles");
}

export function importVpnProfile(
  host: string,
  name: string,
  content: string,
): Promise<VpnListResponse> {
  return apiRequest<VpnListResponse>(host, "/api/vpn/profiles", {
    method: "POST",
    body: JSON.stringify({ name, content }),
  });
}

export function connectVpnProfile(
  host: string,
  name: string,
): Promise<VpnListResponse> {
  return apiRequest<VpnListResponse>(host, "/api/vpn/connect", {
    method: "POST",
    body: JSON.stringify({ name }),
  });
}

export function disconnectVpn(host: string): Promise<VpnListResponse> {
  return apiRequest<VpnListResponse>(host, "/api/vpn/disconnect", {
    method: "POST",
  });
}

export function deleteVpnProfile(
  host: string,
  name: string,
): Promise<VpnListResponse> {
  return apiRequest<VpnListResponse>(
    host,
    `/api/vpn/profiles/${encodeURIComponent(name)}`,
    { method: "DELETE" },
  );
}

export interface FlatpakApp {
  app_id: string;
  name: string;
  version: string;
  branch: string;
  installation: string;
  has_update: boolean;
}

export interface FlatpakSearchResult {
  app_id: string;
  name: string;
  description: string;
  version: string;
  branch: string;
}

export interface FlatpakInstalledResponse {
  apps: FlatpakApp[];
}

export interface FlatpakSearchResponse {
  results: FlatpakSearchResult[];
}

export interface FlatpakTaskStarted {
  task_id: string;
  action: string;
  target: string;
  status: string;
}

export function listFlatpaks(host: string): Promise<FlatpakInstalledResponse> {
  return apiRequest<FlatpakInstalledResponse>(host, "/api/flatpak/installed");
}

export function searchFlatpaks(
  host: string,
  query: string,
): Promise<FlatpakSearchResponse> {
  return apiRequest<FlatpakSearchResponse>(
    host,
    `/api/flatpak/search?q=${encodeURIComponent(query)}`,
  );
}

export function installFlatpak(
  host: string,
  appId: string,
): Promise<FlatpakTaskStarted> {
  return apiRequest<FlatpakTaskStarted>(host, "/api/flatpak/install", {
    method: "POST",
    body: JSON.stringify({ app_id: appId }),
  });
}

export function updateFlatpak(
  host: string,
  appId?: string,
): Promise<FlatpakTaskStarted> {
  return apiRequest<FlatpakTaskStarted>(host, "/api/flatpak/update", {
    method: "POST",
    body: JSON.stringify({ app_id: appId ?? null }),
  });
}

export function uninstallFlatpak(
  host: string,
  appId: string,
): Promise<FlatpakTaskStarted> {
  return apiRequest<FlatpakTaskStarted>(host, "/api/flatpak/uninstall", {
    method: "POST",
    body: JSON.stringify({ app_id: appId }),
  });
}
