import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Globe } from "lucide-react";
import { SUPPORTED_LANGUAGES, useI18n } from "@/lib/i18n";
import type { Language } from "@/lib/settingsStore";

interface LanguageSelectorProps {
  variant?: "default" | "compact";
  align?: "left" | "right";
  value?: Language;
  onChange?: (lang: Language) => void;
}

export function LanguageSelector({
  variant = "default",
  align = "right",
  value,
  onChange,
}: LanguageSelectorProps) {
  const { lang, setLang } = useI18n();
  const activeLang = value ?? lang;
  const selectLang = onChange ?? setLang;
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  const current =
    SUPPORTED_LANGUAGES.find((item) => item.id === activeLang) ??
    SUPPORTED_LANGUAGES[0];

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
      }
    };

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative inline-block">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className={
          variant === "compact"
            ? "inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] transition-colors hover:border-[var(--accent-primary)]/50 hover:bg-[var(--bg-elevated)] cursor-pointer"
            : "inline-flex min-w-44 items-center justify-between gap-2.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-base)] px-3 py-2 text-xs text-[var(--text-primary)] transition-colors hover:border-[var(--accent-primary)]/50 hover:bg-[var(--bg-elevated)] cursor-pointer"
        }
      >
        <span className="flex items-center gap-2 min-w-0">
          <Globe className="h-3.5 w-3.5 shrink-0 text-[var(--accent-primary)]" />
          <span className="font-mono text-[11px] font-semibold text-[var(--text-muted)]">
            {current.code}
          </span>
          {variant === "default" && (
            <span className="truncate font-medium text-[var(--text-primary)]">
              {current.nativeLabel}
            </span>
          )}
        </span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-[var(--text-muted)] transition-transform ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label="Language"
          className={`absolute z-50 mt-1.5 w-52 max-h-64 overflow-y-auto rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] p-1 shadow-xl ${
            align === "right" ? "right-0" : "left-0"
          }`}
        >
          {SUPPORTED_LANGUAGES.map((opt) => {
            const selected = opt.id === activeLang;
            return (
              <button
                key={opt.id}
                type="button"
                role="option"
                aria-selected={selected}
                onClick={() => {
                  selectLang(opt.id);
                  setOpen(false);
                }}
                className={`flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left text-xs transition-colors cursor-pointer ${
                  selected
                    ? "bg-[var(--accent-primary)]/12 text-[var(--text-primary)]"
                    : "text-[var(--text-muted)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className={`inline-flex h-5 w-7 shrink-0 items-center justify-center rounded font-mono text-[10px] font-semibold ${
                      selected
                        ? "bg-[var(--accent-primary)] text-[var(--bg-base)]"
                        : "bg-[var(--bg-elevated)] text-[var(--text-muted)]"
                    }`}
                  >
                    {opt.code}
                  </span>
                  <div className="min-w-0">
                    <div className="truncate font-medium text-[var(--text-primary)]">
                      {opt.nativeLabel}
                    </div>
                    {opt.englishLabel !== opt.nativeLabel && (
                      <div className="truncate text-[10px] text-[var(--text-muted)]">
                        {opt.englishLabel}
                      </div>
                    )}
                  </div>
                </div>
                {selected && (
                  <Check className="h-3.5 w-3.5 shrink-0 text-[var(--accent-primary)]" />
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
