import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

export type Language = "en" | "vi";
export type TempUnit = "c" | "f";
export type TelemetryIntervalMs = 3000 | 5000 | 10000 | 30000;
export type ThemeId =
  "steam-dark" | "oled-black" | "deck-amber" | "nord-frost" | "clean-light";
export type AccentId =
  "auto" | "blue" | "orange" | "emerald" | "violet" | "rose";
export type FontScaleId = "sm" | "md" | "lg" | "xl";

const FONT_SCALE_PCT: Record<FontScaleId, string> = {
  sm: "90%",
  md: "100%",
  lg: "110%",
  xl: "120%",
};

export interface AppSettings {
  language: Language;
  theme: ThemeId;
  accent: AccentId;
  fontScale: FontScaleId;
  tempUnit: TempUnit;
  telemetryIntervalMs: TelemetryIntervalMs;
  autoConnect: boolean;
}

const STORAGE_SETTINGS_KEY = "deckcontrol.settings.v1";

export const DEFAULT_SETTINGS: AppSettings = {
  language: "en",
  theme: "steam-dark",
  accent: "auto",
  fontScale: "md",
  tempUnit: "c",
  telemetryIntervalMs: 5000,
  autoConnect: true,
};

function isValidLanguage(v: unknown): v is Language {
  return v === "en" || v === "vi";
}

function isValidTheme(v: unknown): v is ThemeId {
  return (
    v === "steam-dark" ||
    v === "oled-black" ||
    v === "deck-amber" ||
    v === "nord-frost" ||
    v === "clean-light"
  );
}

function isValidAccent(v: unknown): v is AccentId {
  return (
    v === "auto" ||
    v === "blue" ||
    v === "orange" ||
    v === "emerald" ||
    v === "violet" ||
    v === "rose"
  );
}

function isValidFontScale(v: unknown): v is FontScaleId {
  return v === "sm" || v === "md" || v === "lg" || v === "xl";
}

function isValidTempUnit(v: unknown): v is TempUnit {
  return v === "c" || v === "f";
}

function isValidInterval(v: unknown): v is TelemetryIntervalMs {
  return v === 3000 || v === 5000 || v === 10000 || v === 30000;
}

export function loadStoredSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(STORAGE_SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    return {
      language: isValidLanguage(parsed.language)
        ? parsed.language
        : DEFAULT_SETTINGS.language,
      theme: isValidTheme(parsed.theme) ? parsed.theme : DEFAULT_SETTINGS.theme,
      accent: isValidAccent(parsed.accent)
        ? parsed.accent
        : DEFAULT_SETTINGS.accent,
      fontScale: isValidFontScale(parsed.fontScale)
        ? parsed.fontScale
        : DEFAULT_SETTINGS.fontScale,
      tempUnit: isValidTempUnit(parsed.tempUnit)
        ? parsed.tempUnit
        : DEFAULT_SETTINGS.tempUnit,
      telemetryIntervalMs: isValidInterval(parsed.telemetryIntervalMs)
        ? parsed.telemetryIntervalMs
        : DEFAULT_SETTINGS.telemetryIntervalMs,
      autoConnect:
        typeof parsed.autoConnect === "boolean"
          ? parsed.autoConnect
          : DEFAULT_SETTINGS.autoConnect,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function applyThemeToDocument(
  theme: ThemeId,
  accent: AccentId,
  fontScale: FontScaleId = "md",
): void {
  const root = document.documentElement;
  root.dataset.theme = theme;
  if (accent === "auto") {
    delete root.dataset.accent;
  } else {
    root.dataset.accent = accent;
  }
  root.style.fontSize = FONT_SCALE_PCT[fontScale] ?? "100%";
}

export function formatTemperature(
  tempC: number | null | undefined,
  unit: TempUnit,
  decimals = 0,
): string {
  if (tempC === null || tempC === undefined || Number.isNaN(tempC)) {
    return "--";
  }
  const value = unit === "f" ? (tempC * 9) / 5 + 32 : tempC;
  const suffix = unit === "f" ? "°F" : "°C";
  return `${decimals > 0 ? value.toFixed(decimals) : Math.round(value)}${suffix}`;
}

interface SettingsContextValue {
  settings: AppSettings;
  updateSettings: (patch: Partial<AppSettings>) => void;
  resetSettings: () => void;
}

const SettingsContext = createContext<SettingsContextValue | null>(null);

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<AppSettings>(() =>
    loadStoredSettings(),
  );

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      // Ignore storage quota / private mode failures
    }
    document.documentElement.lang = settings.language;
    applyThemeToDocument(settings.theme, settings.accent, settings.fontScale);
  }, [settings]);

  const updateSettings = useCallback((patch: Partial<AppSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
  }, []);

  const resetSettings = useCallback(() => {
    setSettings(DEFAULT_SETTINGS);
  }, []);

  const value = useMemo(
    () => ({ settings, updateSettings, resetSettings }),
    [settings, updateSettings, resetSettings],
  );

  return (
    <SettingsContext.Provider value={value}>
      {children}
    </SettingsContext.Provider>
  );
}

export function useSettings(): SettingsContextValue {
  const ctx = useContext(SettingsContext);
  if (!ctx) {
    throw new Error("useSettings must be used inside SettingsProvider");
  }
  return ctx;
}
