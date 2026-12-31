import { useMemo, useState } from "react";
import {
  ArrowRight,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  ExternalLink,
  Film,
  Gamepad2,
  HardDrive,
  HelpCircle,
  KeyRound,
  LifeBuoy,
  Lock,
  MessageSquarePlus,
  Package,
  Puzzle,
  Search,
  Settings,
  ShieldCheck,
  Smartphone,
  Terminal,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { NavTab } from "@/lib/activeTabStore";
import {
  getGamerMissions,
  getHelpFaqs,
  GITHUB_ISSUES_URL,
  QUICK_COMMANDS,
  type GamerMission,
} from "@/lib/helpContent";
import { copyTextToClipboard } from "@/lib/platform";
import { useI18n } from "@/lib/i18n";

interface HelpViewProps {
  host: string;
  onNavigate: (tab: NavTab) => void;
}

type HelpSection = "missions" | "faq" | "setup";

const MISSION_ICONS: Record<string, React.ElementType> = {
  "remote-type": Gamepad2,
  "install-mods": Puzzle,
  "gameplay-clips": Film,
  "scan-protect": ShieldCheck,
  "use-phone": Smartphone,
  "free-space": HardDrive,
  "apps-vpn": Package,
  "customize-app": Settings,
  "pin-devices": Lock,
};

export function HelpView({ host, onNavigate }: HelpViewProps) {
  const { lang, t } = useI18n();
  const missions = useMemo(() => getGamerMissions(lang), [lang]);
  const faqs = useMemo(() => getHelpFaqs(lang), [lang]);
  const [section, setSection] = useState<HelpSection>("missions");
  const [query, setQuery] = useState("");
  const [openFaqId, setOpenFaqId] = useState<string | null>(
    faqs[0]?.id ?? null,
  );
  const [showAdvancedCmds, setShowAdvancedCmds] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const webUiUrl = host ? `http://${host}/` : "http://steamdeck.local:39420/";
  const normalizedQuery = query.trim().toLowerCase();

  const filteredMissions = useMemo(() => {
    if (!normalizedQuery) return missions;
    return missions.filter(
      (m) =>
        m.title.toLowerCase().includes(normalizedQuery) ||
        m.subtitle.toLowerCase().includes(normalizedQuery) ||
        m.badge.toLowerCase().includes(normalizedQuery),
    );
  }, [missions, normalizedQuery]);

  const filteredFaqs = useMemo(() => {
    if (!normalizedQuery) return faqs;
    return faqs.filter(
      (f) =>
        f.question.toLowerCase().includes(normalizedQuery) ||
        f.answer.toLowerCase().includes(normalizedQuery) ||
        f.tag.toLowerCase().includes(normalizedQuery),
    );
  }, [faqs, normalizedQuery]);

  const handleCopy = async (id: string, text: string) => {
    const ok = await copyTextToClipboard(text);
    if (ok) {
      setCopiedId(id);
      window.setTimeout(() => {
        setCopiedId((prev) => (prev === id ? null : prev));
      }, 2000);
    }
  };

  const handleMissionClick = (mission: GamerMission) => {
    if (mission.actionKind === "copy_web_url") {
      void handleCopy(mission.id, webUiUrl);
      return;
    }
    if (mission.tab) {
      onNavigate(mission.tab);
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-5 pb-8">
      {/* Gamer-Friendly Support Hero */}
      <div className="rounded-xl border border-[var(--border-default)] bg-gradient-to-br from-[var(--accent-primary)]/12 via-[var(--bg-surface)] to-[var(--bg-surface)] p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--accent-primary)]/15 text-[var(--accent-primary)]">
                <LifeBuoy className="h-4 w-4" />
              </div>
              <h2 className="text-lg font-semibold tracking-tight text-[var(--text-primary)]">
                {t("help.title")}
              </h2>
            </div>
            <p className="text-xs text-[var(--text-muted)]">
              {t("help.subtitle")}
            </p>
          </div>

          <a
            href={GITHUB_ISSUES_URL}
            target="_blank"
            rel="noreferrer"
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--border-default)] bg-[var(--bg-base)]/80 px-3 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--accent-primary)]/60 hover:text-[var(--accent-primary)]"
          >
            <MessageSquarePlus className="h-3.5 w-3.5" />
            Send Feedback
            <ExternalLink className="h-3 w-3 opacity-60" />
          </a>
        </div>

        {/* Instant Search */}
        <div className="relative mt-4">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder='Search anything: "PIN", "mod", "phone", "mouse", "storage"...'
            className="h-10 bg-[var(--bg-base)]/90 pl-9 text-xs"
          />
        </div>
      </div>

      {/* Clean Segmented Tabs (hidden while searching so all matches show at once) */}
      {!normalizedQuery && (
        <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] p-1">
          <button
            type="button"
            onClick={() => setSection("missions")}
            className={`flex flex-1 items-center justify-center gap-1.5 rounded-md px-3 py-2 text-xs font-medium transition-colors cursor-pointer ${
              section === "missions"
                ? "bg-[var(--accent-primary)] text-[var(--bg-base)]"
                : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            }`}
          >
            <Gamepad2 className="h-3.5 w-3.5" />
            Quick Start
          </button>
          <button
            type="button"
            onClick={() => setSection("faq")}
            className={`flex flex-1 items-center justify-center gap-1.5 rounded-md px-3 py-2 text-xs font-medium transition-colors cursor-pointer ${
              section === "faq"
                ? "bg-[var(--accent-primary)] text-[var(--bg-base)]"
                : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            }`}
          >
            <HelpCircle className="h-3.5 w-3.5" />
            Quick Fixes ({faqs.length})
          </button>
          <button
            type="button"
            onClick={() => setSection("setup")}
            className={`flex flex-1 items-center justify-center gap-1.5 rounded-md px-3 py-2 text-xs font-medium transition-colors cursor-pointer ${
              section === "setup"
                ? "bg-[var(--accent-primary)] text-[var(--bg-base)]"
                : "text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            }`}
          >
            <Smartphone className="h-3.5 w-3.5" />
            Phone & Setup
          </button>
        </div>
      )}

      {/* Section 1: Task-Based Quick Start Missions */}
      {(normalizedQuery || section === "missions") && (
        <div className="space-y-3">
          {normalizedQuery && filteredMissions.length > 0 && (
            <p className="text-xs font-medium text-[var(--text-muted)]">
              Quick Actions
            </p>
          )}
          {filteredMissions.length > 0 && (
            <div className="grid gap-3 sm:grid-cols-2">
              {filteredMissions.map((mission) => {
                const Icon = MISSION_ICONS[mission.id] ?? Gamepad2;
                const isCopied = copiedId === mission.id;
                return (
                  <button
                    key={mission.id}
                    type="button"
                    onClick={() => handleMissionClick(mission)}
                    className="group flex flex-col justify-between gap-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4 text-left transition-all hover:border-[var(--accent-primary)]/60 hover:bg-[var(--bg-elevated)]/70 cursor-pointer"
                  >
                    <div className="flex items-start gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[var(--accent-primary)]/12 text-[var(--accent-primary)] transition-colors group-hover:bg-[var(--accent-primary)]/20">
                        <Icon className="h-5 w-5" />
                      </div>
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-semibold text-[var(--text-primary)]">
                            {mission.title}
                          </span>
                        </div>
                        <p className="text-xs leading-relaxed text-[var(--text-muted)]">
                          {mission.subtitle}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center justify-between border-t border-[var(--border-default)]/70 pt-2.5">
                      <Badge variant="default" className="text-[10px]">
                        {mission.badge}
                      </Badge>
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent-primary)]">
                        {isCopied ? (
                          <>
                            <Check className="h-3.5 w-3.5 text-[var(--state-success)]" />
                            <span className="text-[var(--state-success)]">
                              Link Copied!
                            </span>
                          </>
                        ) : (
                          <>
                            {mission.actionLabel}
                            <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                          </>
                        )}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Section 2: Quick Fixes (FAQ) */}
      {(normalizedQuery || section === "faq") && (
        <div className="space-y-2">
          {normalizedQuery && filteredFaqs.length > 0 && (
            <p className="text-xs font-medium text-[var(--text-muted)]">
              Quick Fixes
            </p>
          )}
          {filteredFaqs.map((faq) => {
            const isOpen = Boolean(normalizedQuery) || openFaqId === faq.id;
            return (
              <div
                key={faq.id}
                className="overflow-hidden rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)]"
              >
                <button
                  type="button"
                  onClick={() => setOpenFaqId(isOpen ? null : faq.id)}
                  className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-[var(--bg-elevated)]/60 cursor-pointer"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Badge variant="default" className="shrink-0 text-[10px]">
                      {faq.tag}
                    </Badge>
                    <span className="text-xs font-semibold text-[var(--text-primary)]">
                      {faq.question}
                    </span>
                  </div>
                  {isOpen ? (
                    <ChevronDown className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
                  ) : (
                    <ChevronRight className="h-4 w-4 shrink-0 text-[var(--text-muted)]" />
                  )}
                </button>
                {isOpen && (
                  <div className="flex flex-col gap-2.5 border-t border-[var(--border-default)] bg-[var(--bg-base)]/60 px-4 py-3">
                    <p className="text-xs leading-relaxed text-[var(--text-muted)]">
                      {faq.answer}
                    </p>
                    {faq.actionTab && faq.actionLabel && (
                      <div>
                        <Button
                          size="sm"
                          variant="secondary"
                          className="h-7 text-xs"
                          onClick={() => onNavigate(faq.actionTab!)}
                        >
                          {faq.actionLabel}
                          <ArrowRight className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Empty search state */}
      {normalizedQuery &&
        filteredMissions.length === 0 &&
        filteredFaqs.length === 0 && (
          <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 text-center">
            <p className="text-sm font-medium text-[var(--text-primary)]">
              No guide matched &ldquo;{query}&rdquo;
            </p>
            <p className="mt-1 text-xs text-[var(--text-muted)]">
              Try searching for &ldquo;PIN&rdquo;, &ldquo;mod&rdquo;,
              &ldquo;phone&rdquo;, or &ldquo;storage&rdquo;.
            </p>
          </div>
        )}

      {/* Section 3: Phone Access & Setup */}
      {!normalizedQuery && section === "setup" && (
        <div className="flex flex-col gap-4">
          {/* Phone / Tablet Web UI Card */}
          <div className="rounded-xl border border-[var(--accent-primary)]/35 bg-[var(--accent-primary)]/8 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[var(--accent-primary)]/15 text-[var(--accent-primary)]">
                  <Smartphone className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                    Open on Your Phone or Tablet (Zero Install)
                  </h3>
                  <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                    Connect to the same Wi-Fi, open this address in your
                    browser, and enter your 6-digit PIN:
                  </p>
                </div>
              </div>
              <Button
                size="sm"
                onClick={() => void handleCopy("setup-webui", webUiUrl)}
              >
                {copiedId === "setup-webui" ? (
                  <>
                    <Check className="h-3.5 w-3.5" />
                    Copied!
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    Copy Link
                  </>
                )}
              </Button>
            </div>
            <div className="mt-3 rounded-lg border border-[var(--border-default)] bg-[var(--bg-base)] px-3 py-2 font-mono text-xs text-[var(--text-primary)]">
              {webUiUrl}
            </div>
          </div>

          {/* Forgot PIN Reminder */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-4">
            <div className="flex items-start gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--bg-elevated)] text-[var(--accent-primary)]">
                <KeyRound className="h-4 w-4" />
              </div>
              <div>
                <h3 className="text-xs font-semibold text-[var(--text-primary)]">
                  Need your PIN inside Gaming Mode?
                </h3>
                <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                  Launch <strong>DeckController Info</strong> from your Steam
                  Library anytime — no Desktop Mode needed.
                </p>
              </div>
            </div>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => onNavigate("security")}
            >
              Manage PIN
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </div>

          {/* Collapsible Advanced Commands (hidden by default so casual gamers aren't overwhelmed) */}
          <div className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)]">
            <button
              type="button"
              onClick={() => setShowAdvancedCmds((prev) => !prev)}
              className="flex w-full items-center justify-between px-4 py-3 text-left text-xs font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <span className="flex items-center gap-2">
                <Terminal className="h-3.5 w-3.5" />
                Advanced Steam Deck Commands (Update / Uninstall)
              </span>
              {showAdvancedCmds ? (
                <ChevronDown className="h-4 w-4" />
              ) : (
                <ChevronRight className="h-4 w-4" />
              )}
            </button>

            {showAdvancedCmds && (
              <div className="flex flex-col gap-2.5 border-t border-[var(--border-default)] p-4">
                {QUICK_COMMANDS.map((cmd) => (
                  <div
                    key={cmd.id}
                    className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-base)] p-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-medium text-[var(--text-primary)]">
                          {cmd.label}
                        </p>
                        <p className="text-[11px] text-[var(--text-muted)]">
                          {cmd.description}
                        </p>
                      </div>
                      <Button
                        size="sm"
                        variant="secondary"
                        className="h-7 px-2.5 text-[11px]"
                        onClick={() => void handleCopy(cmd.id, cmd.command)}
                      >
                        {copiedId === cmd.id ? (
                          <>
                            <Check className="h-3 w-3 text-[var(--state-success)]" />
                            Copied
                          </>
                        ) : (
                          <>
                            <Copy className="h-3 w-3" />
                            Copy
                          </>
                        )}
                      </Button>
                    </div>
                    <pre className="mt-2 overflow-x-auto rounded border border-[var(--border-default)] bg-[var(--bg-surface)] px-2.5 py-1.5 font-mono text-[11px] text-[var(--text-primary)]">
                      {cmd.command}
                    </pre>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
