export interface VpnProfile {
  name: string;
  active: boolean;
}

export interface VpnListResponse {
  profiles: VpnProfile[];
  active: string | null;
}

export interface VpnStatusResponse {
  nmcli_available: boolean;
  openvpn_plugin_available: boolean;
  ready: boolean;
  has_profiles: boolean;
  active: string | null;
}

export interface VpnGateServer {
  hostname: string;
  profile_name: string;
  ip: string;
  port: number;
  country_short: string;
  country_long: string;
  speed_mbps: number;
  ping_ms: number;
  score: number;
  sessions: number;
}

export interface VpnGateListResponse {
  servers: VpnGateServer[];
  checked_count: number;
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

export function getVpnStatus(host: string): Promise<VpnStatusResponse> {
  return apiRequest<VpnStatusResponse>(host, "/api/vpn/status");
}

export function listVpnGateServers(
  host: string,
  force = false,
): Promise<VpnGateListResponse> {
  const qs = force ? "?force=true" : "";
  return apiRequest<VpnGateListResponse>(host, `/api/vpn/vpngate${qs}`);
}

export function connectVpnGate(
  host: string,
  hostname?: string,
  cleanupStale = true,
): Promise<VpnListResponse> {
  return apiRequest<VpnListResponse>(host, "/api/vpn/vpngate/connect", {
    method: "POST",
    body: JSON.stringify({
      hostname: hostname ?? null,
      cleanup_stale: cleanupStale,
    }),
  });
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

export interface AppImageEntry {
  filename: string;
  path: string;
  size_bytes: number;
  executable: boolean;
  in_steam: boolean;
}

export interface AppImageListResponse {
  apps: AppImageEntry[];
  applications_dir: string;
}

export interface AppImageInstallResponse {
  app_name: string;
  filename: string;
  path: string;
  size_bytes: number;
  steam_users_updated: number;
  backup_paths: string[];
}

export function listAppImages(host: string): Promise<AppImageListResponse> {
  return apiRequest<AppImageListResponse>(host, "/api/appimage/list");
}

export function deleteAppImage(
  host: string,
  filename: string,
): Promise<AppImageListResponse> {
  return apiRequest<AppImageListResponse>(
    host,
    `/api/appimage/${encodeURIComponent(filename)}`,
    { method: "DELETE" },
  );
}

export interface NonSteamShortcutEntry {
  app_id: string;
  app_name: string;
  exe: string;
  start_dir: string;
  launch_options: string;
  exe_exists: boolean;
}

export interface ShortcutsListResponse {
  shortcuts: NonSteamShortcutEntry[];
}

export interface ShortcutMutationResponse {
  ok: boolean;
  app_id: string;
  users_updated: number;
  backup_paths: string[];
  shortcuts: NonSteamShortcutEntry[];
}

export function listNonSteamShortcuts(
  host: string,
): Promise<ShortcutsListResponse> {
  return apiRequest<ShortcutsListResponse>(host, "/api/shortcuts");
}

export function createNonSteamShortcut(
  host: string,
  payload: {
    app_name: string;
    exe: string;
    start_dir: string;
    launch_options: string;
  },
): Promise<ShortcutMutationResponse> {
  return apiRequest<ShortcutMutationResponse>(host, "/api/shortcuts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export function updateNonSteamShortcut(
  host: string,
  appId: string,
  payload: {
    app_name: string;
    exe: string;
    start_dir: string;
    launch_options: string;
  },
): Promise<ShortcutMutationResponse> {
  return apiRequest<ShortcutMutationResponse>(
    host,
    `/api/shortcuts/${encodeURIComponent(appId)}`,
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    },
  );
}

export function deleteNonSteamShortcut(
  host: string,
  appId: string,
): Promise<ShortcutMutationResponse> {
  return apiRequest<ShortcutMutationResponse>(
    host,
    `/api/shortcuts/${encodeURIComponent(appId)}`,
    { method: "DELETE" },
  );
}

export function installAppImage(
  host: string,
  file: File,
  options: {
    appName?: string;
    launchOptions?: string;
    addToSteam: boolean;
    onProgress?: (percent: number) => void;
  },
): Promise<AppImageInstallResponse> {
  const token = getSavedToken();
  if (!token) {
    return Promise.reject(
      new Error("Pair or connect to the Steam Deck first."),
    );
  }

  return new Promise((resolve, reject) => {
    const form = new FormData();
    if (options.appName?.trim()) {
      form.append("app_name", options.appName.trim());
    }
    if (options.launchOptions?.trim()) {
      form.append("launch_options", options.launchOptions.trim());
    }
    form.append("add_to_steam", options.addToSteam ? "true" : "false");
    form.append("file", file, file.name);

    const xhr = new XMLHttpRequest();
    xhr.open("POST", `http://${host}/api/appimage/install`);
    xhr.setRequestHeader("Authorization", `Bearer ${token}`);

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && options.onProgress) {
        options.onProgress(Math.round((evt.loaded / evt.total) * 100));
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          resolve(JSON.parse(xhr.responseText) as AppImageInstallResponse);
        } catch {
          reject(new Error("Invalid JSON response from deck-agent"));
        }
        return;
      }

      let msg = `HTTP ${xhr.status}`;
      try {
        const errBody = JSON.parse(xhr.responseText) as HttpErrorPayload;
        if (errBody.message) {
          msg = errBody.code
            ? `${errBody.code}: ${errBody.message}`
            : errBody.message;
        }
      } catch {
        // ignore non-JSON body
      }
      reject(new Error(msg));
    };

    xhr.onerror = () => {
      reject(new Error("Network error while uploading AppImage"));
    };

    xhr.send(form);
  });
}

// --- Steam Games & Launch Options (Phase 3) ---

export interface SteamLibrary {
  path: string;
  label: string;
  is_sd_card: boolean;
}

export interface SteamGame {
  app_id: string;
  name: string;
  library_path: string;
  install_dir: string;
  compatdata_dir: string;
  compatdata_pfx_dir: string;
  has_compatdata: boolean;
  size_on_disk: number;
  last_updated: number;
  playtime_forever_mins?: number;
  playtime_2wks_mins?: number;
  last_played?: number;
  launch_options: string;
  is_sd_card: boolean;
  is_tool: boolean;
  is_non_steam: boolean;
  exe_path: string | null;
}

export interface GamesListResponse {
  games: SteamGame[];
  libraries: SteamLibrary[];
}

export interface SetLaunchOptionsResponse {
  app_id: string;
  launch_options: string;
  users_updated: number;
  backup_paths: string[];
}

export function listSteamGames(host: string): Promise<GamesListResponse> {
  return apiRequest<GamesListResponse>(host, "/api/games");
}

export function setGameLaunchOptions(
  host: string,
  appId: string,
  launchOptions: string,
): Promise<SetLaunchOptionsResponse> {
  return apiRequest<SetLaunchOptionsResponse>(
    host,
    `/api/games/${encodeURIComponent(appId)}/launch-options`,
    {
      method: "PUT",
      body: JSON.stringify({ launch_options: launchOptions }),
    },
  );
}

// --- Safe Mod & Localization Deployment (Phase 3 Unit 3.2) ---

export type ModTargetRoot = "game" | "compatdata_pfx";

export interface ModDeployResponse {
  app_id: string;
  backup_id: string;
  target_dir: string;
  files_deployed: number;
  files_overwritten: number;
  files_added: number;
  backup_path: string;
  auto_enabled_dlls?: string[];
}

export interface ModBackupManifest {
  backup_id: string;
  app_id: string;
  game_name: string;
  source_filename: string;
  target_root: ModTargetRoot;
  target_dir: string;
  created_at: number;
  backed_up_files: string[];
  added_files: string[];
}

export interface ModBackupsListResponse {
  app_id: string;
  backups: ModBackupManifest[];
}

export interface ModRestoreResponse {
  app_id: string;
  backup_id: string;
  files_restored: number;
  files_removed: number;
}

export interface ModBackupDeleteResponse {
  app_id: string;
  deleted_count: number;
}

export interface DetectedModItem {
  name: string;
  kind: "loader" | "mod_folder" | string;
  rel_path: string;
  children: string[];
}

export interface DetectedModsResponse {
  app_id: string;
  scanned_dir: string;
  items: DetectedModItem[];
}

export interface DeployModOptions {
  target: ModTargetRoot;
  subpath?: string;
  extractZip?: boolean;
  stripTopDir?: boolean;
  onProgress?: (percent: number) => void;
}

export function deployGameMod(
  host: string,
  appId: string,
  file: File,
  options: DeployModOptions,
): Promise<ModDeployResponse> {
  const token = getSavedToken();
  if (!token) {
    return Promise.reject(
      new Error("Pair or connect to the Steam Deck first."),
    );
  }

  return new Promise((resolve, reject) => {
    const form = new FormData();
    form.append("target", options.target);
    if (options.subpath?.trim()) {
      form.append("subpath", options.subpath.trim());
    }
    form.append("extract_zip", (options.extractZip ?? true) ? "true" : "false");
    form.append(
      "strip_top_dir",
      (options.stripTopDir ?? false) ? "true" : "false",
    );
    form.append("file", file, file.name);

    const xhr = new XMLHttpRequest();
    xhr.open(
      "POST",
      `http://${host}/api/games/${encodeURIComponent(appId)}/mods/deploy`,
    );
    xhr.setRequestHeader("Authorization", `Bearer ${token}`);

    xhr.upload.onprogress = (evt) => {
      if (evt.lengthComputable && options.onProgress) {
        options.onProgress(Math.round((evt.loaded / evt.total) * 100));
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          resolve(JSON.parse(xhr.responseText) as ModDeployResponse);
        } catch {
          reject(new Error("Invalid JSON response from deck-agent"));
        }
        return;
      }

      let msg = `HTTP ${xhr.status}`;
      try {
        const errBody = JSON.parse(xhr.responseText) as HttpErrorPayload;
        if (errBody.message) {
          msg = errBody.code
            ? `${errBody.code}: ${errBody.message}`
            : errBody.message;
        }
      } catch {
        // ignore non-JSON body
      }
      reject(new Error(msg));
    };

    xhr.onerror = () => {
      reject(new Error("Network error while deploying mod/patch"));
    };

    xhr.send(form);
  });
}

export function listGameModBackups(
  host: string,
  appId: string,
): Promise<ModBackupsListResponse> {
  return apiRequest<ModBackupsListResponse>(
    host,
    `/api/games/${encodeURIComponent(appId)}/backups`,
  );
}

export function detectInstalledMods(
  host: string,
  appId: string,
): Promise<DetectedModsResponse> {
  return apiRequest<DetectedModsResponse>(
    host,
    `/api/games/${encodeURIComponent(appId)}/mods/detected`,
  );
}

export function restoreGameModBackup(
  host: string,
  appId: string,
  backupId: string,
): Promise<ModRestoreResponse> {
  return apiRequest<ModRestoreResponse>(
    host,
    `/api/games/${encodeURIComponent(appId)}/backups/${encodeURIComponent(backupId)}/restore`,
    {
      method: "POST",
    },
  );
}

export function deleteGameModBackup(
  host: string,
  appId: string,
  backupId: string,
): Promise<ModBackupDeleteResponse> {
  return apiRequest<ModBackupDeleteResponse>(
    host,
    `/api/games/${encodeURIComponent(appId)}/backups/${encodeURIComponent(backupId)}`,
    {
      method: "DELETE",
    },
  );
}

export function clearGameModBackups(
  host: string,
  appId: string,
): Promise<ModBackupDeleteResponse> {
  return apiRequest<ModBackupDeleteResponse>(
    host,
    `/api/games/${encodeURIComponent(appId)}/backups`,
    {
      method: "DELETE",
    },
  );
}

// --- Storage Breakdown & Orphaned Data Cleaner (Phase 3 Unit 3.3) ---

export interface StorageVolume {
  label: string;
  mount_point: string;
  is_sd_card: boolean;
  total_bytes: number;
  used_bytes: number;
  available_bytes: number;
}

export interface StorageBreakdownItem {
  category: string;
  path: string;
  bytes: number;
  is_sd_card: boolean;
}

export interface StorageOverviewResponse {
  volumes: StorageVolume[];
  breakdown: StorageBreakdownItem[];
}

export type OrphanKind = "compatdata" | "shadercache";

export interface OrphanEntry {
  app_id: string;
  kind: OrphanKind;
  path: string;
  size_bytes: number;
  is_sd_card: boolean;
}

export interface OrphansScanResponse {
  orphans: OrphanEntry[];
  total_reclaimable_bytes: number;
  installed_app_count: number;
  protected_non_steam_count: number;
}

export interface CleanOrphansResponse {
  deleted_count: number;
  freed_bytes: number;
  errors: string[];
}

export function getStorageOverview(
  host: string,
): Promise<StorageOverviewResponse> {
  return apiRequest<StorageOverviewResponse>(host, "/api/maintenance/storage");
}

export function scanOrphanedData(host: string): Promise<OrphansScanResponse> {
  return apiRequest<OrphansScanResponse>(host, "/api/maintenance/orphans");
}

export function cleanOrphanedData(
  host: string,
  paths: string[],
): Promise<CleanOrphansResponse> {
  return apiRequest<CleanOrphansResponse>(
    host,
    "/api/maintenance/orphans/clean",
    {
      method: "POST",
      body: JSON.stringify({ paths }),
    },
  );
}

// --- System Telemetry (Phase 3 Unit 3.4) ---

export interface TelemetryResponse {
  battery_percent: number | null;
  battery_status: string | null;
  cpu_temp_c: number | null;
  gpu_temp_c: number | null;
  ram_used_mb: number;
  ram_total_mb: number;
  load_1m: number;
  uptime_secs: number;
}

export function getSystemTelemetry(host: string): Promise<TelemetryResponse> {
  return apiRequest<TelemetryResponse>(host, "/api/telemetry");
}

// --- Interactive Mod Manager & Config Editor (Phase 3) ---

export interface ModEngineEntry {
  index: number;
  name: string;
  path: string;
  enabled: boolean;
}

export interface ModEngineConfigSummary {
  rel_path: string;
  mods: ModEngineEntry[];
}

export interface DllModEntry {
  name: string;
  display_name?: string;
  rel_path: string;
  enabled: boolean;
  config_rel_path?: string | null;
  modengine_config_rel_path?: string | null;
}

export interface QuickSetting {
  line: number;
  section: string;
  key: string;
  value: string;
  kind: "bool" | "number" | "string" | string;
  description?: string;
}

export interface ModConfigFileSummary {
  name: string;
  rel_path: string;
  size_bytes: number;
  settings_count: number;
  config_kind?: "mod" | "loader" | "template" | string;
}

export interface WorkshopModEntry {
  workshop_id: string;
  name: string;
  author: string | null;
  version: string | null;
  size_bytes: number;
  updated_at: number;
  path: string;
}

export interface ModManageOverviewResponse {
  app_id: string;
  base_dir: string;
  modengine_configs: ModEngineConfigSummary[];
  dll_mods: DllModEntry[];
  config_files: ModConfigFileSummary[];
  workshop_mods?: WorkshopModEntry[];
}

export type ToggleModPayload =
  | {
      kind: "modengine_mod";
      config_rel_path: string;
      mod_index: number;
      enabled: boolean;
    }
  | {
      kind: "modengine_external_dll";
      config_rel_path: string;
      dll_rel_path: string;
      enabled: boolean;
    }
  | {
      kind: "dll_file";
      rel_path: string;
      enabled: boolean;
    };

export interface ToggleModResponse {
  ok: boolean;
  new_rel_path: string | null;
  backup_path: string | null;
  message: string;
}

export interface ModConfigFileDetailResponse {
  rel_path: string;
  name: string;
  content: string;
  settings: QuickSetting[];
}

export interface SaveModConfigResponse {
  rel_path: string;
  backup_path: string;
  content: string;
  settings: QuickSetting[];
}

export function getModManageOverview(
  host: string,
  appId: string,
): Promise<ModManageOverviewResponse> {
  return apiRequest<ModManageOverviewResponse>(
    host,
    `/api/games/${encodeURIComponent(appId)}/mods/manage`,
  );
}

export function toggleGameMod(
  host: string,
  appId: string,
  payload: ToggleModPayload,
): Promise<ToggleModResponse> {
  return apiRequest<ToggleModResponse>(
    host,
    `/api/games/${encodeURIComponent(appId)}/mods/toggle`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
}

export function readGameModConfig(
  host: string,
  appId: string,
  relPath: string,
): Promise<ModConfigFileDetailResponse> {
  return apiRequest<ModConfigFileDetailResponse>(
    host,
    `/api/games/${encodeURIComponent(appId)}/mods/config?rel_path=${encodeURIComponent(relPath)}`,
  );
}

export function saveGameModConfig(
  host: string,
  appId: string,
  payload: {
    rel_path: string;
    content?: string;
    updates?: { line: number; value: string }[];
  },
): Promise<SaveModConfigResponse> {
  return apiRequest<SaveModConfigResponse>(
    host,
    `/api/games/${encodeURIComponent(appId)}/mods/config`,
    {
      method: "PUT",
      body: JSON.stringify(payload),
    },
  );
}

// --- Extended Deck Diagnostics, Playtime & Notable Logs (Phase 4 Unit 4.2) ---

export interface DeviceInfo {
  device_name: string;
  hostname: string;
  model: string;
  os_name: string;
  steamos_version: string | null;
  kernel_version: string;
  agent_version: string;
  uptime_secs: number;
  wifi_ssid: string | null;
  wifi_signal_pct: number | null;
  active_vpn: string | null;
}

export interface BatteryDiagnostics {
  percent: number | null;
  status: string | null;
  health_percent: number | null;
  cycle_count: number | null;
  power_watts: number | null;
  voltage_volts: number | null;
  temp_c: number | null;
  energy_full_wh: number | null;
  energy_design_wh: number | null;
}

export interface ThermalSensorReading {
  name: string;
  label: string;
  temp_c: number;
}

export interface ThermalDiagnostics {
  cpu_temp_c: number | null;
  gpu_temp_c: number | null;
  nvme_temp_c: number | null;
  battery_temp_c: number | null;
  fan_rpm: number | null;
  sensors: ThermalSensorReading[];
}

export interface MemoryDiagnostics {
  ram_used_mb: number;
  ram_total_mb: number;
  swap_used_mb: number;
  swap_total_mb: number;
  load_1m: number;
  load_5m: number;
  load_15m: number;
}

export interface GamePlaySummary {
  app_id: string;
  name: string;
  playtime_forever_mins: number;
  playtime_2wks_mins: number;
  last_played: number;
  size_on_disk: number;
  is_sd_card: boolean;
  is_non_steam: boolean;
}

export interface NotableLogEntry {
  category: string;
  severity: "error" | "warning" | "info" | string;
  unit: string;
  message: string;
  count: number;
  first_seen_ts: number;
  last_seen_ts: number;
}

export interface NotableLogsResponse {
  entries: NotableLogEntry[];
  total_scanned: number;
  source: string;
}

export interface DeckOverviewResponse {
  collected_at_ts: number;
  device: DeviceInfo;
  battery: BatteryDiagnostics;
  thermals: ThermalDiagnostics;
  memory: MemoryDiagnostics;
  storage_volumes: StorageVolume[];
  installed_game_count: number;
  top_games: GamePlaySummary[];
  recent_games: GamePlaySummary[];
  notable_logs: NotableLogsResponse;
}

export function getDeckOverview(host: string): Promise<DeckOverviewResponse> {
  return apiRequest<DeckOverviewResponse>(host, "/api/overview");
}

export function getNotableLogs(host: string): Promise<NotableLogsResponse> {
  return apiRequest<NotableLogsResponse>(host, "/api/logs/notable");
}

export interface PairedClientEntry {
  id: string;
  name: string;
  paired_at: number;
  last_seen_at: number;
  last_ip: string | null;
  is_current: boolean;
}

export interface PairedClientsResponse {
  clients: PairedClientEntry[];
  pairing_locked?: boolean;
}

export interface RevokeClientResponse {
  revoked: boolean;
  client_id: string;
}

export interface RevokeOthersResponse {
  revoked_count: number;
}

export interface PairingLockResponse {
  pairing_locked: boolean;
}

export interface AuditEventEntry {
  id: number;
  timestamp: number;
  severity: "info" | "warning" | "critical" | string;
  category: string;
  action: string;
  actor_ip?: string | null;
  detail: string;
}

export interface AuditLogResponse {
  entries: AuditEventEntry[];
  max_entries: number;
}

export interface ListeningPortEntry {
  protocol: string;
  address: string;
  port: number;
  process: string | null;
  lan_exposed: boolean;
}

export interface DeckExposureResponse {
  sshd_active: boolean;
  sshd_status: string;
  steamos_readonly: "enabled" | "disabled" | "unknown" | string;
  pairing_locked: boolean;
  paired_client_count: number;
  listening_ports: ListeningPortEntry[];
}

export interface RotatePinResponse {
  pairing_pin: string;
}

export function listPairedClients(
  host: string,
): Promise<PairedClientsResponse> {
  return apiRequest<PairedClientsResponse>(host, "/api/security/clients");
}

export function revokePairedClient(
  host: string,
  clientId: string,
): Promise<RevokeClientResponse> {
  return apiRequest<RevokeClientResponse>(
    host,
    `/api/security/clients/${encodeURIComponent(clientId)}`,
    { method: "DELETE" },
  );
}

export function rotatePairingPin(
  host: string,
  currentPin: string,
): Promise<RotatePinResponse> {
  return apiRequest<RotatePinResponse>(host, "/api/security/pin/rotate", {
    method: "POST",
    body: JSON.stringify({ current_pin: currentPin }),
  });
}

export function setCustomPairingPin(
  host: string,
  currentPin: string,
  newPin: string,
): Promise<RotatePinResponse> {
  return apiRequest<RotatePinResponse>(host, "/api/security/pin", {
    method: "PUT",
    body: JSON.stringify({ current_pin: currentPin, new_pin: newPin }),
  });
}

export function setPairingLock(
  host: string,
  locked: boolean,
): Promise<PairingLockResponse> {
  return apiRequest<PairingLockResponse>(host, "/api/security/pairing-lock", {
    method: "PUT",
    body: JSON.stringify({ locked }),
  });
}

export function revokeOtherClients(
  host: string,
): Promise<RevokeOthersResponse> {
  return apiRequest<RevokeOthersResponse>(
    host,
    "/api/security/clients/revoke-others",
    { method: "POST" },
  );
}

export function getSecurityAuditLog(host: string): Promise<AuditLogResponse> {
  return apiRequest<AuditLogResponse>(host, "/api/security/audit");
}

export function getDeckExposure(host: string): Promise<DeckExposureResponse> {
  return apiRequest<DeckExposureResponse>(host, "/api/security/exposure");
}

export interface ScannerConfigResponse {
  virustotal_configured: boolean;
  clamscan_available: boolean;
}

export interface VirusTotalVerdict {
  status: "clean" | "suspicious" | "malicious" | "not_found" | "error" | string;
  malicious: number;
  suspicious: number;
  harmless: number;
  undetected: number;
  total_engines: number;
  permalink: string;
  message?: string | null;
}

export interface ScannedFileEntry {
  name: string;
  relative_path: string;
  size_bytes: number;
  sha256: string;
  kind: "file" | "archive_member" | string;
  virustotal?: VirusTotalVerdict | null;
  clamscan?: string | null;
}

export interface ScanReportResponse {
  target: string;
  scanned_count: number;
  truncated: boolean;
  virustotal_configured: boolean;
  clamscan_available: boolean;
  entries: ScannedFileEntry[];
}

export function getScannerConfig(host: string): Promise<ScannerConfigResponse> {
  return apiRequest<ScannerConfigResponse>(
    host,
    "/api/security/scanner/config",
  );
}

export function setVirusTotalApiKey(
  host: string,
  apiKey: string | null,
): Promise<ScannerConfigResponse> {
  return apiRequest<ScannerConfigResponse>(
    host,
    "/api/security/scanner/virustotal",
    {
      method: "PUT",
      body: JSON.stringify({ api_key: apiKey }),
    },
  );
}

export function lookupVirusTotalHash(
  host: string,
  sha256: string,
): Promise<VirusTotalVerdict> {
  return apiRequest<VirusTotalVerdict>(host, "/api/security/scan/hash", {
    method: "POST",
    body: JSON.stringify({ sha256 }),
  });
}

export function scanDeckPath(
  host: string,
  path: string,
  options?: { checkVirustotal?: boolean; useClamscan?: boolean },
): Promise<ScanReportResponse> {
  return apiRequest<ScanReportResponse>(host, "/api/security/scan/path", {
    method: "POST",
    body: JSON.stringify({
      path,
      check_virustotal: Boolean(options?.checkVirustotal),
      use_clamscan: Boolean(options?.useClamscan),
    }),
  });
}

export async function scanUploadedFile(
  host: string,
  file: File,
  options?: { checkVirustotal?: boolean; useClamscan?: boolean },
): Promise<ScanReportResponse> {
  const token = getSavedToken();
  const params = new URLSearchParams();
  if (options?.checkVirustotal) params.set("check_virustotal", "true");
  if (options?.useClamscan) params.set("use_clamscan", "true");
  const qs = params.toString();
  const form = new FormData();
  form.append("file", file, file.name);
  const res = await fetch(
    `http://${host}/api/security/scan/upload${qs ? `?${qs}` : ""}`,
    {
      method: "POST",
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      body: form,
    },
  );
  if (!res.ok) {
    let msg = `HTTP ${res.status}`;
    try {
      const err = (await res.json()) as { message?: string };
      if (err.message) msg = err.message;
    } catch {
      // ignore
    }
    throw new Error(msg);
  }
  return (await res.json()) as ScanReportResponse;
}

export interface InstalledProtonTool {
  name: string;
  path: string;
  size_bytes: number;
  modified_at: number;
  is_ge_proton: boolean;
}

export interface ProtonInstalledResponse {
  compat_dir: string;
  tools: InstalledProtonTool[];
}

export interface ProtonReleaseItem {
  tag_name: string;
  published_at: string;
  download_url: string;
  size_bytes: number;
  installed: boolean;
}

export interface ProtonReleasesResponse {
  releases: ProtonReleaseItem[];
}

export interface ProtonTaskStartedResponse {
  task_id: string;
  tag_name: string;
}

export function listInstalledProton(
  host: string,
): Promise<ProtonInstalledResponse> {
  return apiRequest<ProtonInstalledResponse>(host, "/api/proton/installed");
}

export function listGeProtonReleases(
  host: string,
): Promise<ProtonReleasesResponse> {
  return apiRequest<ProtonReleasesResponse>(host, "/api/proton/releases");
}

export function installGeProton(
  host: string,
  tagName: string,
  downloadUrl: string,
): Promise<ProtonTaskStartedResponse> {
  return apiRequest<ProtonTaskStartedResponse>(host, "/api/proton/install", {
    method: "POST",
    body: JSON.stringify({ tag_name: tagName, download_url: downloadUrl }),
  });
}

export function deleteProtonTool(
  host: string,
  name: string,
): Promise<{ removed: boolean; name: string }> {
  return apiRequest<{ removed: boolean; name: string }>(
    host,
    `/api/proton/${encodeURIComponent(name)}`,
    { method: "DELETE" },
  );
}

export interface SaveLocationInfo {
  label: string;
  relative_path: string;
  file_count: number;
  size_bytes: number;
}

export interface SaveBackupEntry {
  filename: string;
  created_at: number;
  size_bytes: number;
}

export interface GameSavesOverviewResponse {
  app_id: string;
  prefix_found: boolean;
  prefix_user_dir: string | null;
  locations: SaveLocationInfo[];
  total_save_bytes: number;
  backups: SaveBackupEntry[];
}

export function getGameSaves(
  host: string,
  appId: string,
): Promise<GameSavesOverviewResponse> {
  return apiRequest<GameSavesOverviewResponse>(
    host,
    `/api/games/${encodeURIComponent(appId)}/saves`,
  );
}

export function createGameSaveBackup(
  host: string,
  appId: string,
): Promise<{ backup: SaveBackupEntry; file_count: number }> {
  return apiRequest<{ backup: SaveBackupEntry; file_count: number }>(
    host,
    `/api/games/${encodeURIComponent(appId)}/saves/backup`,
    { method: "POST" },
  );
}

export function restoreGameSaveBackup(
  host: string,
  appId: string,
  filename: string,
): Promise<{ restored_files: number; filename: string }> {
  return apiRequest<{ restored_files: number; filename: string }>(
    host,
    `/api/games/${encodeURIComponent(appId)}/saves/backups/${encodeURIComponent(filename)}/restore`,
    { method: "POST" },
  );
}

export function deleteGameSaveBackup(
  host: string,
  appId: string,
  filename: string,
): Promise<{ deleted: boolean; filename: string }> {
  return apiRequest<{ deleted: boolean; filename: string }>(
    host,
    `/api/games/${encodeURIComponent(appId)}/saves/backups/${encodeURIComponent(filename)}`,
    { method: "DELETE" },
  );
}

export async function downloadGameSaveBackup(
  host: string,
  appId: string,
  filename: string,
): Promise<void> {
  const token = getSavedToken();
  const res = await fetch(
    `http://${host}/api/games/${encodeURIComponent(appId)}/saves/backups/${encodeURIComponent(filename)}/download`,
    {
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    },
  );
  if (!res.ok) {
    throw new Error(`Download failed (HTTP ${res.status})`);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export interface SteamRecordingItem {
  id: string;
  app_id: string;
  game_name: string;
  kind: "clip" | "background" | string;
  created_at: number;
  duration_secs: number | null;
  size_bytes: number;
  has_thumbnail: boolean;
}

export interface ExportedClipItem {
  filename: string;
  size_bytes: number;
  created_at: number;
}

export interface RecordingsListResponse {
  ffmpeg_available: boolean;
  clips: SteamRecordingItem[];
  exports: ExportedClipItem[];
}

export function listRecordings(host: string): Promise<RecordingsListResponse> {
  return apiRequest<RecordingsListResponse>(host, "/api/recordings");
}

export function triggerRecordingHotkey(
  host: string,
  action: "toggle_record" | "save_clip",
): Promise<{ triggered: boolean; action: string; shortcut: string }> {
  return apiRequest<{ triggered: boolean; action: string; shortcut: string }>(
    host,
    "/api/recordings/trigger",
    {
      method: "POST",
      body: JSON.stringify({ action }),
    },
  );
}

export function exportRecordingMp4(
  host: string,
  id: string,
  options?: {
    startSecs?: number;
    endSecs?: number;
    editorCompatible?: boolean;
  },
): Promise<{ export: ExportedClipItem; editor_compatible: boolean }> {
  return apiRequest<{ export: ExportedClipItem; editor_compatible: boolean }>(
    host,
    `/api/recordings/${encodeURIComponent(id)}/export`,
    {
      method: "POST",
      body: JSON.stringify({
        start_secs: options?.startSecs ?? null,
        end_secs: options?.endSecs ?? null,
        editor_compatible: options?.editorCompatible ?? true,
      }),
    },
  );
}

export function deleteExportedMp4(
  host: string,
  filename: string,
): Promise<{ deleted: boolean; filename: string }> {
  return apiRequest<{ deleted: boolean; filename: string }>(
    host,
    `/api/recordings/exports/${encodeURIComponent(filename)}`,
    { method: "DELETE" },
  );
}

export function getRecordingThumbnailUrl(host: string, id: string): string {
  const token = getSavedToken();
  const qs = token ? `?token=${encodeURIComponent(token)}` : "";
  return `http://${host}/api/recordings/${encodeURIComponent(id)}/thumbnail${qs}`;
}

export function getExportedMp4Url(host: string, filename: string): string {
  const token = getSavedToken();
  const qs = token ? `?token=${encodeURIComponent(token)}` : "";
  return `http://${host}/api/recordings/exports/${encodeURIComponent(filename)}${qs}`;
}

export async function downloadExportedMp4(
  host: string,
  filename: string,
): Promise<void> {
  const token = getSavedToken();
  const res = await fetch(
    `http://${host}/api/recordings/exports/${encodeURIComponent(filename)}`,
    {
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    },
  );
  if (!res.ok) {
    throw new Error(`Download failed (HTTP ${res.status})`);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export interface RestartSteamResponse {
  ok: boolean;
  message: string;
}

export async function restartSteam(
  host: string,
): Promise<RestartSteamResponse> {
  return apiRequest<RestartSteamResponse>(host, "/api/steam/restart", {
    method: "POST",
  });
}
