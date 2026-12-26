import { type DeckOverviewResponse } from "@/lib/api";

export type InsightSeverity = "critical" | "warning" | "info" | "healthy";

export type InsightCategory =
  "storage" | "battery" | "thermal" | "memory" | "gpu" | "system";

export type InsightTargetTab =
  "home" | "remote" | "apps" | "vpn" | "games" | "maintenance" | "terminal";

export interface HealthInsight {
  id: string;
  severity: InsightSeverity;
  category: InsightCategory;
  title: string;
  summary: string;
  recommended_action: string;
  target_tab?: InsightTargetTab;
  action_label?: string;
}

const SEVERITY_ORDER: Record<InsightSeverity, number> = {
  critical: 0,
  warning: 1,
  info: 2,
  healthy: 3,
};

function formatGb(bytes: number): string {
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

/**
 * Evaluates a normalized DeckOverviewResponse into structured local health insights.
 * Designed as the deterministic foundation for a future AI Maintenance Advisor.
 */
export function evaluateDeckHealth(
  overview: DeckOverviewResponse,
): HealthInsight[] {
  const insights: HealthInsight[] = [];

  // 1. Storage volume checks
  for (const vol of overview.storage_volumes) {
    if (vol.total_bytes <= 0) continue;
    const freePct = (vol.available_bytes / vol.total_bytes) * 100;
    const freeGb = vol.available_bytes / (1024 * 1024 * 1024);

    if (freePct < 10 || freeGb < 8) {
      insights.push({
        id: `storage-critical-${vol.mount_point}`,
        severity: "critical",
        category: "storage",
        title: `Critically low space on ${vol.label}`,
        summary: `Only ${formatGb(vol.available_bytes)} (${freePct.toFixed(0)}%) remaining on ${vol.label}. SteamOS and shader caches may fail to update.`,
        recommended_action:
          "Clean orphaned compatdata/shadercache or uninstall unused games.",
        target_tab: "maintenance",
        action_label: "Open Maintenance",
      });
    } else if (freePct < 18) {
      insights.push({
        id: `storage-warn-${vol.mount_point}`,
        severity: "warning",
        category: "storage",
        title: `${vol.label} is filling up`,
        summary: `${formatGb(vol.available_bytes)} (${freePct.toFixed(0)}%) free out of ${formatGb(vol.total_bytes)}.`,
        recommended_action:
          "Review storage breakdown and reclaim orphaned Proton prefixes.",
        target_tab: "maintenance",
        action_label: "Inspect Storage",
      });
    }
  }

  // 2. Battery health & charging temperature checks
  const { battery } = overview;
  if (battery.health_percent !== null && battery.health_percent < 80) {
    insights.push({
      id: "battery-health-wear",
      severity: battery.health_percent < 70 ? "critical" : "warning",
      category: "battery",
      title: `Battery wear detected (${battery.health_percent.toFixed(1)}% health)`,
      summary:
        battery.energy_full_wh !== null && battery.energy_design_wh !== null
          ? `Full charge capacity is ${battery.energy_full_wh} Wh vs ${battery.energy_design_wh} Wh design capacity.`
          : "Full charge capacity has dropped below 80% of original design capacity.",
      recommended_action:
        "Avoid keeping the Deck at 100% under high heat, or consider battery recalibration if readings jump.",
    });
  }

  const statusLower = (battery.status ?? "").trim().toLowerCase();
  const isActivelyCharging = statusLower === "charging";
  const isPluggedIn =
    statusLower === "charging" ||
    statusLower === "not charging" ||
    statusLower === "full";
  if (battery.temp_c !== null && battery.temp_c >= 42) {
    insights.push({
      id: "battery-temp-warm",
      severity: "warning",
      category: "battery",
      title: `Battery running warm (${battery.temp_c.toFixed(1)}°C)`,
      summary: isActivelyCharging
        ? "Elevated battery temperature while charging accelerates long-term cell wear."
        : "Battery temperature is higher than typical operating range.",
      recommended_action:
        "Ensure rear intake vents are unobstructed and avoid resting the Deck on soft surfaces.",
    });
  }

  if (battery.percent !== null && battery.percent <= 15 && !isPluggedIn) {
    insights.push({
      id: "battery-low",
      severity: "warning",
      category: "battery",
      title: `Low battery (${battery.percent}%)`,
      summary: "Steam Deck is running low on charge while unplugged.",
      recommended_action:
        "Connect a USB-C PD charger before running large Flatpak updates or mod deployments.",
    });
  }

  // 3. Thermal checks (CPU / GPU / NVMe)
  const { thermals } = overview;
  const maxApuTemp = Math.max(
    thermals.cpu_temp_c ?? 0,
    thermals.gpu_temp_c ?? 0,
  );
  if (maxApuTemp >= 90) {
    insights.push({
      id: "thermal-apu-critical",
      severity: "critical",
      category: "thermal",
      title: `High APU temperature (${Math.round(maxApuTemp)}°C)`,
      summary: `CPU ${thermals.cpu_temp_c ?? "--"}°C / GPU ${thermals.gpu_temp_c ?? "--"}°C${thermals.fan_rpm !== null ? ` · Fan ${thermals.fan_rpm} RPM` : ""}.`,
      recommended_action:
        "Check exhaust vents for dust buildup or lower TDP limit in SteamOS Quick Access.",
      target_tab: "terminal",
      action_label: "Open Terminal",
    });
  } else if (maxApuTemp >= 82) {
    insights.push({
      id: "thermal-apu-warn",
      severity: "warning",
      category: "thermal",
      title: `Elevated APU temperature (${Math.round(maxApuTemp)}°C)`,
      summary: `CPU ${thermals.cpu_temp_c ?? "--"}°C / GPU ${thermals.gpu_temp_c ?? "--"}°C under current load.`,
      recommended_action:
        "Monitor fan RPM and verify airflow if temperatures keep climbing.",
    });
  }

  if (thermals.nvme_temp_c !== null && thermals.nvme_temp_c >= 70) {
    insights.push({
      id: "thermal-nvme-warn",
      severity: "warning",
      category: "thermal",
      title: `NVMe SSD running hot (${Math.round(thermals.nvme_temp_c)}°C)`,
      summary:
        "Internal SSD temperature is approaching thermal throttle range.",
      recommended_action:
        "Allow the Deck to cool after sustained large downloads or file transfers.",
    });
  }

  // 4. Memory pressure check
  const { memory } = overview;
  if (memory.ram_total_mb > 0) {
    const ramPct = (memory.ram_used_mb / memory.ram_total_mb) * 100;
    if (ramPct >= 90) {
      insights.push({
        id: "memory-high",
        severity: "warning",
        category: "memory",
        title: `High RAM usage (${Math.round(ramPct)}%)`,
        summary: `${(memory.ram_used_mb / 1024).toFixed(1)} GB used out of ${(memory.ram_total_mb / 1024).toFixed(1)} GB.`,
        recommended_action:
          "Close background apps or browser tabs to prevent out-of-memory game crashes.",
      });
    }
  }

  // 5. Notable journald log checks
  const logs = overview.notable_logs.entries;
  const gpuErrors = logs.filter(
    (l) => l.category === "gpu" && l.severity === "error",
  );
  if (gpuErrors.length > 0) {
    const totalCount = gpuErrors.reduce((sum, l) => sum + l.count, 0);
    insights.push({
      id: "logs-gpu-errors",
      severity: totalCount >= 3 ? "critical" : "warning",
      category: "gpu",
      title: `GPU driver errors in recent logs (${totalCount}×)`,
      summary: gpuErrors[0].message,
      recommended_action:
        "Check if a specific game or Proton version triggers amdgpu resets; inspect full journal in Terminal.",
      target_tab: "terminal",
      action_label: "Inspect in Terminal",
    });
  }

  const storageErrors = logs.filter(
    (l) => l.category === "storage" && l.severity === "error",
  );
  if (storageErrors.length > 0) {
    const totalCount = storageErrors.reduce((sum, l) => sum + l.count, 0);
    insights.push({
      id: "logs-storage-errors",
      severity: "critical",
      category: "storage",
      title: `Storage / microSD I/O errors detected (${totalCount}×)`,
      summary: storageErrors[0].message,
      recommended_action:
        "Back up important saves and check microSD card health or filesystem integrity.",
      target_tab: "maintenance",
      action_label: "Check Storage",
    });
  }

  const oomEvents = logs.filter((l) => l.category === "memory");
  if (oomEvents.length > 0) {
    const totalCount = oomEvents.reduce((sum, l) => sum + l.count, 0);
    insights.push({
      id: "logs-oom-events",
      severity: "warning",
      category: "memory",
      title: `Out-of-memory kills recorded (${totalCount}×)`,
      summary: oomEvents[0].message,
      recommended_action:
        "Reduce in-game texture quality or verify swap space is enabled on SteamOS.",
      target_tab: "terminal",
      action_label: "Open Terminal",
    });
  }

  const thermalLogs = logs.filter((l) => l.category === "thermal");
  if (thermalLogs.length > 0) {
    insights.push({
      id: "logs-thermal-events",
      severity: "warning",
      category: "thermal",
      title: `Thermal warnings logged (${thermalLogs.reduce((s, l) => s + l.count, 0)}×)`,
      summary: thermalLogs[0].message,
      recommended_action:
        "Verify fan curve and clean intake vents if throttling occurs frequently.",
    });
  }

  insights.sort(
    (a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity],
  );

  if (insights.length === 0) {
    insights.push({
      id: "deck-healthy",
      severity: "healthy",
      category: "system",
      title: "Steam Deck looks healthy",
      summary:
        "Storage headroom, battery health, temperatures, and recent system logs are all within normal ranges.",
      recommended_action:
        "Export a Diagnostics Snapshot anytime to save a baseline or feed into future AI advisor tools.",
    });
  }

  return insights;
}

/**
 * Downloads the normalized diagnostics snapshot + evaluated insights as JSON.
 */
export function downloadDiagnosticsSnapshot(
  overview: DeckOverviewResponse,
  insights: HealthInsight[],
): void {
  const payload = {
    schema_version: 1,
    exported_at: new Date().toISOString(),
    diagnostics: overview,
    health_insights: insights,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const ts = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const a = document.createElement("a");
  a.href = url;
  a.download = `steamdeck-diagnostics-${ts}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
