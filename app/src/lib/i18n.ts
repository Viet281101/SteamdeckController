import { useCallback } from "react";
import { en, type TranslationKey } from "@/locales/en";
import { vi } from "@/locales/vi";
import { useSettings, type Language } from "@/lib/settingsStore";

const DICTIONARIES: Record<Language, Record<TranslationKey, string>> = {
  en,
  vi,
};

export interface LanguageOption {
  id: Language;
  code: string;
  nativeLabel: string;
  englishLabel: string;
}

export const SUPPORTED_LANGUAGES: readonly LanguageOption[] = [
  {
    id: "en",
    code: "EN",
    nativeLabel: "English",
    englishLabel: "English",
  },
  {
    id: "vi",
    code: "VI",
    nativeLabel: "Tiếng Việt",
    englishLabel: "Vietnamese",
  },
] as const;

export type TranslateFn = (
  key: TranslationKey,
  params?: Record<string, string | number>,
) => string;

export function translate(
  lang: Language,
  key: TranslationKey,
  params?: Record<string, string | number>,
): string {
  const dict = DICTIONARIES[lang] ?? en;
  let text = dict[key] ?? en[key] ?? key;
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      text = text.replaceAll(`{${k}}`, String(v));
    }
  }
  return text;
}

export function useI18n(): {
  lang: Language;
  setLang: (lang: Language) => void;
  t: TranslateFn;
} {
  const { settings, updateSettings } = useSettings();

  const setLang = useCallback(
    (lang: Language) => {
      updateSettings({ language: lang });
    },
    [updateSettings],
  );

  const t = useCallback<TranslateFn>(
    (key, params) => translate(settings.language, key, params),
    [settings.language],
  );

  return { lang: settings.language, setLang, t };
}
