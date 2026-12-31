import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  Check,
  ChevronDown,
  ExternalLink,
  Globe,
  Info,
  Lock,
  Palette,
  RotateCcw,
  Settings,
  Thermometer,
  Wifi,
} from "lucide-react";
import { LanguageSelector } from "@/components/LanguageSelector";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import type { NavTab } from "@/lib/activeTabStore";
import { SUPPORTED_LANGUAGES, useI18n } from "@/lib/i18n";
import { isEmbeddedWebUi } from "@/lib/platform";
import {
  DEFAULT_FONT_SCALE,
  DEFAULT_SETTINGS,
  MAX_FONT_SCALE,
  MIN_FONT_SCALE,
  useSettings,
  type AccentId,
  type AppSettings,
  type TelemetryIntervalMs,
  type TempUnit,
  type ThemeId,
} from "@/lib/settingsStore";
import type { TranslationKey } from "@/locales/en";

interface SettingsViewProps {
  host: string;
  onNavigate: (tab: NavTab) => void;
}

type SettingsSection =
  "general" | "appearance" | "display" | "connection" | "about";

const SECTIONS: {
  id: SettingsSection;
  labelKey: TranslationKey;
  icon: React.ElementType;
}[] = [
  { id: "general", labelKey: "settings.catGeneral", icon: Globe },
  { id: "appearance", labelKey: "settings.catAppearance", icon: Palette },
  { id: "display", labelKey: "settings.catDisplay", icon: Thermometer },
  { id: "connection", labelKey: "settings.catConnection", icon: Wifi },
  { id: "about", labelKey: "settings.catAbout", icon: Info },
];

const INTERVAL_OPTIONS: TelemetryIntervalMs[] = [3000, 5000, 10000, 30000];

const THEME_OPTIONS: {
  id: ThemeId;
  labelKey: TranslationKey;
  bgSwatch: string;
  accentSwatch: string;
}[] = [
  {
    id: "steam-dark",
    labelKey: "settings.themeSteamDark",
    bgSwatch: "#0b0e14",
    accentSwatch: "#1a9fff",
  },
  {
    id: "oled-black",
    labelKey: "settings.themeOledBlack",
    bgSwatch: "#000000",
    accentSwatch: "#38bdf8",
  },
  {
    id: "deck-amber",
    labelKey: "settings.themeDeckAmber",
    bgSwatch: "#0e0d0c",
    accentSwatch: "#f97316",
  },
  {
    id: "nord-frost",
    labelKey: "settings.themeNordFrost",
    bgSwatch: "#1b1f27",
    accentSwatch: "#88c0d0",
  },
  {
    id: "clean-light",
    labelKey: "settings.themeCleanLight",
    bgSwatch: "#f3f6fa",
    accentSwatch: "#0284c7",
  },
];

const ACCENT_OPTIONS: { id: AccentId; color?: string; label: string }[] = [
  { id: "auto", label: "Auto" },
  { id: "blue", color: "#1a9fff", label: "Blue" },
  { id: "orange", color: "#f97316", label: "Orange" },
  { id: "emerald", color: "#10b981", label: "Emerald" },
  { id: "violet", color: "#8b5cf6", label: "Violet" },
  { id: "rose", color: "#f43f5e", label: "Rose" },
];

export function SettingsView({ host, onNavigate }: SettingsViewProps) {
  const { settings, updateSettings } = useSettings();
  const { t } = useI18n();
  const embedded = isEmbeddedWebUi();
  const [activeSection, setActiveSection] =
    useState<SettingsSection>("general");
  const [draft, setDraft] = useState<AppSettings>(settings);
  const [themeOpen, setThemeOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const themeMenuRef = useRef<HTMLDivElement | null>(null);

  // Sync draft when persisted settings change externally
  useEffect(() => {
    setDraft(settings);
  }, [settings]);

  const currentTheme =
    THEME_OPTIONS.find((item) => item.id === draft.theme) ?? THEME_OPTIONS[0];

  const updateDraft = (patch: Partial<AppSettings>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
  };

  const pendingChanges = useMemo(() => {
    const items: { label: string; from: string; to: string }[] = [];
    const langLabel = (id: string) =>
      SUPPORTED_LANGUAGES.find((l) => l.id === id)?.nativeLabel ?? id;
    const themeLabel = (id: ThemeId) => {
      const opt = THEME_OPTIONS.find((item) => item.id === id);
      return opt ? t(opt.labelKey) : id;
    };
    const accentLabel = (id: AccentId) =>
      id === "auto"
        ? t("settings.accentAuto")
        : (ACCENT_OPTIONS.find((a) => a.id === id)?.label ?? id);

    if (draft.language !== settings.language) {
      items.push({
        label: t("settings.interfaceLanguage"),
        from: langLabel(settings.language),
        to: langLabel(draft.language),
      });
    }
    if (draft.theme !== settings.theme) {
      items.push({
        label: t("settings.themeLabel"),
        from: themeLabel(settings.theme),
        to: themeLabel(draft.theme),
      });
    }
    if (draft.accent !== settings.accent) {
      items.push({
        label: t("settings.accentLabel"),
        from: accentLabel(settings.accent),
        to: accentLabel(draft.accent),
      });
    }
    if (draft.fontScale !== settings.fontScale) {
      items.push({
        label: t("settings.fontScaleLabel"),
        from: `${settings.fontScale}%`,
        to: `${draft.fontScale}%`,
      });
    }
    if (draft.tempUnit !== settings.tempUnit) {
      items.push({
        label: t("settings.tempUnitLabel"),
        from:
          settings.tempUnit === "c"
            ? t("settings.celsius")
            : t("settings.fahrenheit"),
        to:
          draft.tempUnit === "c"
            ? t("settings.celsius")
            : t("settings.fahrenheit"),
      });
    }
    if (draft.telemetryIntervalMs !== settings.telemetryIntervalMs) {
      items.push({
        label: t("settings.pollIntervalLabel"),
        from: t("settings.seconds", { n: settings.telemetryIntervalMs / 1000 }),
        to: t("settings.seconds", { n: draft.telemetryIntervalMs / 1000 }),
      });
    }
    if (draft.autoConnect !== settings.autoConnect) {
      items.push({
        label: t("settings.autoConnectLabel"),
        from: settings.autoConnect ? t("common.enabled") : t("common.disabled"),
        to: draft.autoConnect ? t("common.enabled") : t("common.disabled"),
      });
    }
    if (draft.advancedMode !== settings.advancedMode) {
      items.push({
        label: t("settings.advancedModeLabel"),
        from: settings.advancedMode
          ? t("common.enabled")
          : t("common.disabled"),
        to: draft.advancedMode ? t("common.enabled") : t("common.disabled"),
      });
    }
    return items;
  }, [draft, settings, t]);

  const hasChanges = pendingChanges.length > 0;

  useEffect(() => {
    if (!themeOpen) return;
    const onDown = (e: MouseEvent) => {
      if (
        themeMenuRef.current &&
        !themeMenuRef.current.contains(e.target as Node)
      ) {
        setThemeOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setThemeOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [themeOpen]);

  const handleConfirmApply = () => {
    updateSettings(draft);
    setConfirmOpen(false);
  };

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-4 pb-8">
      {/* Compact Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-lg font-semibold tracking-tight text-[var(--text-primary)]">
            <Settings className="h-5 w-5 text-[var(--accent-primary)]" />
            {t("settings.title")}
          </h1>
          <p className="mt-0.5 text-xs text-[var(--text-muted)]">
            {t("settings.subtitle")}
          </p>
        </div>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => setDraft(DEFAULT_SETTINGS)}
          className="text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)]"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          {t("settings.resetDefaults")}
        </Button>
      </div>

      {/* 2-Pane Settings Layout */}
      <div className="flex flex-col gap-4 md:flex-row md:items-start">
        {/* Category Selector */}
        <nav
          aria-label={t("settings.title")}
          className="flex gap-1 overflow-x-auto rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-1.5 md:w-56 md:shrink-0 md:flex-col md:overflow-visible"
        >
          {SECTIONS.map(({ id, labelKey, icon: Icon }) => {
            const active = activeSection === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setActiveSection(id);
                  setThemeOpen(false);
                }}
                className={`flex shrink-0 items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium transition-colors cursor-pointer md:w-full ${
                  active
                    ? "bg-[var(--bg-elevated)] text-[var(--accent-primary)]"
                    : "text-[var(--text-muted)] hover:bg-[var(--bg-elevated)]/60 hover:text-[var(--text-primary)]"
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{t(labelKey)}</span>
              </button>
            );
          })}
        </nav>

        {/* Active Category Detail Panel + Unified Apply Bar */}
        <div className="flex min-w-0 flex-1 flex-col gap-3">
          {activeSection === "general" && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-sm">
                  <Globe className="h-4 w-4 text-[var(--accent-primary)]" />
                  {t("settings.langSectionTitle")}
                </CardTitle>
                <p className="text-xs text-[var(--text-muted)]">
                  {t("settings.langSectionDesc")}
                </p>
              </CardHeader>
              <CardContent className="divide-y divide-[var(--border-default)]">
                <div className="flex flex-wrap items-center justify-between gap-3 pb-4">
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium text-[var(--text-primary)]">
                      {t("settings.interfaceLanguage")}
                    </div>
                    <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                      {t("settings.langNote")}
                    </p>
                  </div>
                  <LanguageSelector
                    variant="default"
                    align="right"
                    value={draft.language}
                    onChange={(language) => updateDraft({ language })}
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-4">
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium text-[var(--text-primary)]">
                      {t("settings.advancedModeLabel")}
                    </div>
                    <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                      {t("settings.advancedModeDesc")}
                    </p>
                  </div>
                  <Switch
                    checked={draft.advancedMode}
                    onCheckedChange={(advancedMode) =>
                      updateDraft({ advancedMode })
                    }
                    aria-label={t("settings.advancedModeLabel")}
                  />
                </div>
              </CardContent>
            </Card>
          )}

          {activeSection === "appearance" && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-sm">
                  <Palette className="h-4 w-4 text-[var(--accent-primary)]" />
                  {t("settings.appearanceSectionTitle")}
                </CardTitle>
                <p className="text-xs text-[var(--text-muted)]">
                  {t("settings.appearanceSectionDesc")}
                </p>
              </CardHeader>
              <CardContent className="divide-y divide-[var(--border-default)]">
                {/* Theme Dropdown */}
                <div className="flex flex-wrap items-center justify-between gap-3 pb-4">
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium text-[var(--text-primary)]">
                      {t("settings.themeLabel")}
                    </div>
                    <div className="text-xs text-[var(--text-muted)]">
                      {t("settings.themeDesc")}
                    </div>
                  </div>

                  <div ref={themeMenuRef} className="relative inline-block">
                    <button
                      type="button"
                      aria-haspopup="listbox"
                      aria-expanded={themeOpen}
                      onClick={() => setThemeOpen((prev) => !prev)}
                      className="inline-flex min-w-48 items-center justify-between gap-2.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-base)] px-3 py-2 text-xs text-[var(--text-primary)] transition-colors hover:border-[var(--accent-primary)]/50 hover:bg-[var(--bg-elevated)] cursor-pointer"
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <span
                          className="inline-flex h-4 w-4 shrink-0 overflow-hidden rounded-full border border-[var(--border-default)]"
                          aria-hidden="true"
                        >
                          <span
                            className="h-full w-1/2"
                            style={{ backgroundColor: currentTheme.bgSwatch }}
                          />
                          <span
                            className="h-full w-1/2"
                            style={{
                              backgroundColor: currentTheme.accentSwatch,
                            }}
                          />
                        </span>
                        <span className="truncate font-medium">
                          {t(currentTheme.labelKey)}
                        </span>
                      </span>
                      <ChevronDown
                        className={`h-3.5 w-3.5 shrink-0 text-[var(--text-muted)] transition-transform ${
                          themeOpen ? "rotate-180" : ""
                        }`}
                      />
                    </button>

                    {themeOpen && (
                      <div
                        role="listbox"
                        aria-label={t("settings.themeLabel")}
                        className="absolute right-0 z-50 mt-1.5 w-56 max-h-64 overflow-y-auto rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] p-1 shadow-xl"
                      >
                        {THEME_OPTIONS.map((opt) => {
                          const selected = opt.id === draft.theme;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              role="option"
                              aria-selected={selected}
                              onClick={() => {
                                updateDraft({ theme: opt.id });
                                setThemeOpen(false);
                              }}
                              className={`flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left text-xs transition-colors cursor-pointer ${
                                selected
                                  ? "bg-[var(--accent-primary)]/12 text-[var(--text-primary)]"
                                  : "text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                              }`}
                            >
                              <span className="flex items-center gap-2.5 min-w-0">
                                <span
                                  className="inline-flex h-4 w-4 shrink-0 overflow-hidden rounded-full border border-[var(--border-default)]"
                                  aria-hidden="true"
                                >
                                  <span
                                    className="h-full w-1/2"
                                    style={{ backgroundColor: opt.bgSwatch }}
                                  />
                                  <span
                                    className="h-full w-1/2"
                                    style={{
                                      backgroundColor: opt.accentSwatch,
                                    }}
                                  />
                                </span>
                                <span className="truncate font-medium text-[var(--text-primary)]">
                                  {t(opt.labelKey)}
                                </span>
                              </span>
                              {selected && (
                                <Check className="h-3.5 w-3.5 shrink-0 text-[var(--accent-primary)]" />
                              )}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>

                {/* Accent Color Swatches */}
                <div className="flex flex-wrap items-center justify-between gap-3 py-4">
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium text-[var(--text-primary)]">
                      {t("settings.accentLabel")}
                    </div>
                    <div className="text-xs text-[var(--text-muted)]">
                      {t("settings.accentDesc")}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {ACCENT_OPTIONS.map((opt) => {
                      const selected = draft.accent === opt.id;
                      if (opt.id === "auto") {
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => updateDraft({ accent: "auto" })}
                            className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                              selected
                                ? "border-[var(--accent-primary)] bg-[var(--accent-primary)]/12 text-[var(--accent-primary)]"
                                : "border-[var(--border-default)] bg-[var(--bg-base)] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                            }`}
                          >
                            {t("settings.accentAuto")}
                          </button>
                        );
                      }
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          title={opt.label}
                          aria-label={opt.label}
                          onClick={() => updateDraft({ accent: opt.id })}
                          className={`flex h-7 w-7 items-center justify-center rounded-full border transition-transform cursor-pointer ${
                            selected
                              ? "scale-110 border-[var(--text-primary)] ring-2 ring-[var(--accent-primary)]/40"
                              : "border-[var(--border-default)] hover:scale-105"
                          }`}
                          style={{ backgroundColor: opt.color }}
                        >
                          {selected && (
                            <Check className="h-3.5 w-3.5 text-white drop-shadow" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Font Size / UI Scale Slider (staged in draft — no jitter while sliding) */}
                <div className="flex flex-wrap items-center justify-between gap-4 pt-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium text-[var(--text-primary)]">
                        {t("settings.fontScaleLabel")}
                      </span>
                      <Badge
                        variant={
                          draft.fontScale !== settings.fontScale
                            ? "warning"
                            : "default"
                        }
                        className="font-mono text-[10px]"
                      >
                        {draft.fontScale}%
                      </Badge>
                      {draft.fontScale !== DEFAULT_FONT_SCALE && (
                        <button
                          type="button"
                          onClick={() =>
                            updateDraft({ fontScale: DEFAULT_FONT_SCALE })
                          }
                          className="text-[11px] text-[var(--accent-primary)] hover:underline cursor-pointer"
                        >
                          100%
                        </button>
                      )}
                    </div>
                    <div className="text-xs text-[var(--text-muted)]">
                      {t("settings.fontScaleDesc")}
                    </div>
                  </div>
                  <div className="flex w-full items-center gap-2.5 sm:w-56">
                    <span className="font-mono text-[10px] text-[var(--text-muted)]">
                      {MIN_FONT_SCALE}%
                    </span>
                    <input
                      type="range"
                      min={MIN_FONT_SCALE}
                      max={MAX_FONT_SCALE}
                      step={5}
                      value={draft.fontScale}
                      aria-label={t("settings.fontScaleLabel")}
                      onChange={(e) =>
                        updateDraft({ fontScale: Number(e.target.value) })
                      }
                      className="deck-slider flex-1"
                      style={
                        {
                          "--slider-pct": `${((draft.fontScale - MIN_FONT_SCALE) / (MAX_FONT_SCALE - MIN_FONT_SCALE)) * 100}%`,
                        } as React.CSSProperties
                      }
                    />
                    <span className="font-mono text-[10px] text-[var(--text-muted)]">
                      {MAX_FONT_SCALE}%
                    </span>
                  </div>
                </div>
              </CardContent>
            </Card>
          )}

          {activeSection === "display" && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-sm">
                  <Thermometer className="h-4 w-4 text-[var(--accent-primary)]" />
                  {t("settings.displaySectionTitle")}
                </CardTitle>
                <p className="text-xs text-[var(--text-muted)]">
                  {t("settings.displaySectionDesc")}
                </p>
              </CardHeader>
              <CardContent className="divide-y divide-[var(--border-default)]">
                {/* Temperature Unit */}
                <div className="flex flex-wrap items-center justify-between gap-3 pb-4">
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium text-[var(--text-primary)]">
                      {t("settings.tempUnitLabel")}
                    </div>
                    <div className="text-xs text-[var(--text-muted)]">
                      {t("settings.tempUnitDesc")}
                    </div>
                  </div>
                  <div className="inline-flex rounded-lg border border-[var(--border-default)] bg-[var(--bg-base)] p-0.5">
                    {(
                      [
                        { id: "c", label: t("settings.celsius") },
                        { id: "f", label: t("settings.fahrenheit") },
                      ] as { id: TempUnit; label: string }[]
                    ).map((unit) => (
                      <button
                        key={unit.id}
                        type="button"
                        onClick={() => updateDraft({ tempUnit: unit.id })}
                        className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                          draft.tempUnit === unit.id
                            ? "bg-[var(--bg-elevated)] text-[var(--accent-primary)]"
                            : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                        }`}
                      >
                        {unit.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Telemetry Refresh Interval */}
                <div className="flex flex-wrap items-center justify-between gap-3 pt-4">
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium text-[var(--text-primary)]">
                      {t("settings.pollIntervalLabel")}
                    </div>
                    <div className="text-xs text-[var(--text-muted)]">
                      {t("settings.pollIntervalDesc")}
                    </div>
                  </div>
                  <div className="inline-flex rounded-lg border border-[var(--border-default)] bg-[var(--bg-base)] p-0.5">
                    {INTERVAL_OPTIONS.map((ms) => (
                      <button
                        key={ms}
                        type="button"
                        onClick={() => updateDraft({ telemetryIntervalMs: ms })}
                        className={`rounded-md px-2.5 py-1.5 font-mono text-xs transition-colors cursor-pointer ${
                          draft.telemetryIntervalMs === ms
                            ? "bg-[var(--bg-elevated)] text-[var(--accent-primary)] font-medium"
                            : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                        }`}
                      >
                        {t("settings.seconds", { n: ms / 1000 })}
                      </button>
                    ))}
                  </div>
                </div>
              </CardContent>
            </Card>
          )}

          {activeSection === "connection" && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-sm">
                  <Wifi className="h-4 w-4 text-[var(--accent-primary)]" />
                  {t("settings.connectionSectionTitle")}
                </CardTitle>
                <p className="text-xs text-[var(--text-muted)]">
                  {t("settings.connectionSectionDesc")}
                </p>
              </CardHeader>
              <CardContent className="divide-y divide-[var(--border-default)]">
                <div className="flex items-center justify-between gap-4 pb-4">
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium text-[var(--text-primary)]">
                      {t("settings.autoConnectLabel")}
                    </div>
                    <div className="text-xs text-[var(--text-muted)]">
                      {t("settings.autoConnectDesc")}
                    </div>
                  </div>
                  <Switch
                    checked={draft.autoConnect}
                    onCheckedChange={(checked) =>
                      updateDraft({ autoConnect: checked })
                    }
                    aria-label={t("settings.autoConnectLabel")}
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-4">
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium text-[var(--text-primary)]">
                      {t("settings.manageSecurityLabel")}
                    </div>
                    <div className="text-xs text-[var(--text-muted)]">
                      {t("settings.manageSecurityDesc")}
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => onNavigate("security")}
                  >
                    <Lock className="h-3.5 w-3.5" />
                    {t("settings.openSecurityBtn")}
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}

          {activeSection === "about" && (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-sm">
                  <Info className="h-4 w-4 text-[var(--accent-primary)]" />
                  {t("settings.aboutSectionTitle")}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[var(--text-muted)]">
                    {t("settings.appVersion")}
                  </span>
                  <Badge variant="default" className="font-mono">
                    v0.1.0
                  </Badge>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[var(--text-muted)]">
                    {t("settings.runtimeMode")}
                  </span>
                  <span className="font-medium text-[var(--text-primary)]">
                    {embedded
                      ? t("settings.runtimeWeb")
                      : t("settings.runtimeTauri")}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[var(--text-muted)]">
                    {t("settings.connectedHost")}
                  </span>
                  <span className="font-mono text-[var(--text-primary)]">
                    {host || "--"}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 pt-1">
                  <span className="text-[var(--text-muted)]">
                    {t("settings.repository")}
                  </span>
                  <a
                    href="https://github.com/Viet281101/SteamdeckController"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-mono text-[var(--accent-primary)] hover:underline"
                  >
                    Viet281101/SteamdeckController
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
                <p className="border-t border-[var(--border-default)] pt-2.5 text-[11px] text-[var(--text-muted)]">
                  {t("settings.savedNotice")}
                </p>
              </CardContent>
            </Card>
          )}

          {/* Unified Bottom Apply / Discard Bar (applies to all Settings categories) */}
          <div
            className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs transition-colors ${
              hasChanges
                ? "border-[var(--accent-primary)]/45 bg-[var(--accent-primary)]/8"
                : "border-[var(--border-default)] bg-[var(--bg-surface)]"
            }`}
          >
            <div className="flex items-center gap-2">
              {hasChanges ? (
                <Badge variant="warning" className="text-[10px]">
                  {t("settings.unsavedCount", { count: pendingChanges.length })}
                </Badge>
              ) : (
                <span className="text-[var(--text-muted)]">
                  {t("settings.noChanges")}
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="ghost"
                disabled={!hasChanges}
                onClick={() => setDraft(settings)}
              >
                {t("settings.discardBtn")}
              </Button>
              <Button
                size="sm"
                disabled={!hasChanges}
                onClick={() => setConfirmOpen(true)}
              >
                <Check className="h-3.5 w-3.5" />
                {t("settings.applyBtn")}
              </Button>
            </div>
          </div>
        </div>
      </div>

      {/* Confirmation Modal summarizing all pending changes */}
      {confirmOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
          onClick={() => setConfirmOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
              <Settings className="h-4 w-4 text-[var(--accent-primary)]" />
              {t("settings.confirmTitle")}
            </h3>
            <p className="mt-1 text-xs text-[var(--text-muted)]">
              {t("settings.confirmDesc")}
            </p>

            <div className="mt-3 max-h-56 space-y-1.5 overflow-y-auto rounded-lg border border-[var(--border-default)] bg-[var(--bg-base)] p-2.5 text-xs">
              {pendingChanges.map((item) => (
                <div
                  key={item.label}
                  className="flex flex-wrap items-center justify-between gap-2 rounded px-1.5 py-1"
                >
                  <span className="font-medium text-[var(--text-primary)]">
                    {item.label}
                  </span>
                  <span className="flex items-center gap-1.5 font-mono text-[11px]">
                    <span className="text-[var(--text-muted)]">
                      {item.from}
                    </span>
                    <ArrowRight className="h-3 w-3 text-[var(--accent-primary)]" />
                    <span className="font-semibold text-[var(--accent-primary)]">
                      {item.to}
                    </span>
                  </span>
                </div>
              ))}
            </div>

            <div className="mt-4 flex items-center justify-end gap-2">
              <Button
                size="sm"
                variant="secondary"
                onClick={() => setConfirmOpen(false)}
              >
                {t("common.cancel")}
              </Button>
              <Button size="sm" onClick={handleConfirmApply}>
                <Check className="h-3.5 w-3.5" />
                {t("settings.confirmApplyBtn")}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
