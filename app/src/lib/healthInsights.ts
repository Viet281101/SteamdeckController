import { type DeckOverviewResponse } from "@/lib/api";
import { translate } from "@/lib/i18n";
import {
  formatTemperature,
  type Language,
  type TempUnit,
} from "@/lib/settingsStore";

export interface EvaluateHealthOptions {
  lang?: Language;
  tempUnit?: TempUnit;
}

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
  options: EvaluateHealthOptions = {},
): HealthInsight[] {
  const lang: Language = options.lang ?? "en";
  const tempUnit: TempUnit = options.tempUnit ?? "c";
  const t = (
    key: Parameters<typeof translate>[1],
    params?: Record<string, string | number>,
  ) => translate(lang, key, params);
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
        title: t("insights.storageCriticalTitle", { label: vol.label }),
        summary: t("insights.storageCriticalSummary", {
          free: formatGb(vol.available_bytes),
          pct: freePct.toFixed(0),
          label: vol.label,
        }),
        recommended_action: t("insights.storageCriticalAction"),
        target_tab: "maintenance",
        action_label: t("insights.openMaintenance"),
      });
    } else if (freePct < 18) {
      insights.push({
        id: `storage-warn-${vol.mount_point}`,
        severity: "warning",
        category: "storage",
        title: t("insights.storageWarnTitle", { label: vol.label }),
        summary: t("insights.storageWarnSummary", {
          free: formatGb(vol.available_bytes),
          pct: freePct.toFixed(0),
          total: formatGb(vol.total_bytes),
        }),
        recommended_action: t("insights.storageWarnAction"),
        target_tab: "maintenance",
        action_label: t("insights.inspectStorage"),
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
      title: t("insights.batteryWearTitle", {
        pct: battery.health_percent.toFixed(1),
      }),
      summary:
        battery.energy_full_wh !== null && battery.energy_design_wh !== null
          ? t("insights.batteryWearSummaryExact", {
              full: battery.energy_full_wh,
              design: battery.energy_design_wh,
            })
          : t("insights.batteryWearSummaryFallback"),
      recommended_action: t("insights.batteryWearAction"),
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
      title: t("insights.batteryWarmTitle", {
        temp: formatTemperature(battery.temp_c, tempUnit, 1),
      }),
      summary: isActivelyCharging
        ? t("insights.batteryWarmCharging")
        : t("insights.batteryWarmIdle"),
      recommended_action: t("insights.batteryWarmAction"),
    });
  }

  if (battery.percent !== null && battery.percent <= 15 && !isPluggedIn) {
    insights.push({
      id: "battery-low",
      severity: "warning",
      category: "battery",
      title: t("insights.batteryLowTitle", { pct: battery.percent }),
      summary: t("insights.batteryLowSummary"),
      recommended_action: t("insights.batteryLowAction"),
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
      title: t("insights.thermalCriticalTitle", {
        temp: formatTemperature(maxApuTemp, tempUnit),
      }),
      summary: t("insights.thermalCriticalSummary", {
        cpu: formatTemperature(thermals.cpu_temp_c, tempUnit),
        gpu: formatTemperature(thermals.gpu_temp_c, tempUnit),
        fan: thermals.fan_rpm !== null ? ` · Fan ${thermals.fan_rpm} RPM` : "",
      }),
      recommended_action: t("insights.thermalCriticalAction"),
      target_tab: "terminal",
      action_label: t("insights.openTerminal"),
    });
  } else if (maxApuTemp >= 82) {
    insights.push({
      id: "thermal-apu-warn",
      severity: "warning",
      category: "thermal",
      title: t("insights.thermalWarnTitle", {
        temp: formatTemperature(maxApuTemp, tempUnit),
      }),
      summary: t("insights.thermalWarnSummary", {
        cpu: formatTemperature(thermals.cpu_temp_c, tempUnit),
        gpu: formatTemperature(thermals.gpu_temp_c, tempUnit),
      }),
      recommended_action: t("insights.thermalWarnAction"),
    });
  }

  if (thermals.nvme_temp_c !== null && thermals.nvme_temp_c >= 70) {
    insights.push({
      id: "thermal-nvme-warn",
      severity: "warning",
      category: "thermal",
      title: t("insights.nvmeHotTitle", {
        temp: formatTemperature(thermals.nvme_temp_c, tempUnit),
      }),
      summary: t("insights.nvmeHotSummary"),
      recommended_action: t("insights.nvmeHotAction"),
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
        title: t("insights.ramHighTitle", { pct: Math.round(ramPct) }),
        summary: t("insights.ramHighSummary", {
          used: (memory.ram_used_mb / 1024).toFixed(1),
          total: (memory.ram_total_mb / 1024).toFixed(1),
        }),
        recommended_action: t("insights.ramHighAction"),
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
      title: t("insights.gpuErrorsTitle", { count: totalCount }),
      summary: gpuErrors[0].message,
      recommended_action: t("insights.gpuErrorsAction"),
      target_tab: "terminal",
      action_label: t("insights.inspectTerminal"),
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
      title: t("insights.storageErrorsTitle", { count: totalCount }),
      summary: storageErrors[0].message,
      recommended_action: t("insights.storageErrorsAction"),
      target_tab: "maintenance",
      action_label: t("insights.checkStorage"),
    });
  }

  const oomEvents = logs.filter((l) => l.category === "memory");
  if (oomEvents.length > 0) {
    const totalCount = oomEvents.reduce((sum, l) => sum + l.count, 0);
    insights.push({
      id: "logs-oom-events",
      severity: "warning",
      category: "memory",
      title: t("insights.oomEventsTitle", { count: totalCount }),
      summary: oomEvents[0].message,
      recommended_action: t("insights.oomEventsAction"),
      target_tab: "terminal",
      action_label: t("insights.openTerminal"),
    });
  }

  const thermalLogs = logs.filter((l) => l.category === "thermal");
  if (thermalLogs.length > 0) {
    insights.push({
      id: "logs-thermal-events",
      severity: "warning",
      category: "thermal",
      title: t("insights.thermalLogsTitle", {
        count: thermalLogs.reduce((s, l) => s + l.count, 0),
      }),
      summary: thermalLogs[0].message,
      recommended_action: t("insights.thermalLogsAction"),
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
      title: t("insights.healthyTitle"),
      summary: t("insights.healthySummary"),
      recommended_action: t("insights.healthyAction"),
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
