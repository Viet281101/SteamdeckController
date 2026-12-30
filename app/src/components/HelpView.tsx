import { useState } from "react";
import {
  ArrowRight,
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  ExternalLink,
  Gamepad2,
  HardDrive,
  HelpCircle,
  Home,
  Lock,
  MessageSquarePlus,
  Package,
  Shield,
  Sparkles,
  Terminal,
  Wrench,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { NavTab } from "@/lib/activeTabStore";
import {
  FEATURE_GUIDES,
  GITHUB_ISSUES_URL,
  HELP_FAQS,
  QUICK_COMMANDS,
  QUICK_START_STEPS,
} from "@/lib/helpContent";
import { copyTextToClipboard } from "@/lib/platform";

interface HelpViewProps {
  host: string;
  onNavigate: (tab: NavTab) => void;
}

const TAB_ICONS: Record<NavTab, React.ElementType> = {
  home: Home,
  remote: Gamepad2,
  apps: Package,
  vpn: Shield,
  games: Wrench,
  maintenance: HardDrive,
  security: Lock,
  terminal: Terminal,
  help: HelpCircle,
};

export function HelpView({ host, onNavigate }: HelpViewProps) {
  const [openFaqId, setOpenFaqId] = useState<string | null>(
    HELP_FAQS[0]?.id ?? null,
  );
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const webUiUrl = host ? `http://${host}/` : "http://steamdeck.local:39420/";

  const handleCopy = async (id: string, text: string) => {
    const ok = await copyTextToClipboard(text);
    if (ok) {
      setCopiedId(id);
      window.setTimeout(() => {
        setCopiedId((prev) => (prev === id ? null : prev));
      }, 2000);
    }
  };

  return (
    <div className="flex flex-col gap-4 pb-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-base font-semibold text-[var(--text-primary)]">
            <BookOpen className="h-4 w-4 text-[var(--accent-primary)]" />
            Help & Quick Guide
          </h2>
          <p className="text-xs text-[var(--text-muted)]">
            Everything you need to get the most out of SteamDeck Controller — no
            Linux expertise required.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="secondary"
            onClick={() => void handleCopy("webui-url", webUiUrl)}
          >
            {copiedId === "webui-url" ? (
              <>
                <Check className="h-3.5 w-3.5 text-[var(--state-success)]" />
                Copied Web UI Link
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" />
                Copy Phone Web UI Link
              </>
            )}
          </Button>
          <a
            href={GITHUB_ISSUES_URL}
            target="_blank"
            rel="noreferrer"
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--border-default)] bg-[var(--bg-elevated)] px-3 text-xs font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--accent-primary)]/50 hover:text-[var(--accent-primary)]"
          >
            <MessageSquarePlus className="h-3.5 w-3.5" />
            Report Bug / Feedback
            <ExternalLink className="h-3 w-3 opacity-70" />
          </a>
        </div>
      </div>

      {/* 3-Step Pick-Up-and-Play Overview */}
      <Card>
        <CardHeader className="pb-2">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-[var(--accent-primary)]" />
            <CardTitle className="text-sm">How It Works (3 Steps)</CardTitle>
          </div>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-3">
          {QUICK_START_STEPS.map((item) => (
            <div
              key={item.step}
              className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-base)] p-3"
            >
              <div className="flex items-center gap-2">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--accent-primary)]/15 font-mono text-[11px] font-semibold text-[var(--accent-primary)]">
                  {item.step}
                </span>
                <span className="text-xs font-semibold text-[var(--text-primary)]">
                  {item.title}
                </span>
              </div>
              <p className="mt-1.5 text-[11px] leading-relaxed text-[var(--text-muted)]">
                {item.summary}
              </p>
            </div>
          ))}
        </CardContent>
      </Card>

      {/* Interactive Feature Guide */}
      <Card>
        <CardHeader className="pb-2">
          <div className="flex items-center justify-between gap-2">
            <CardTitle className="text-sm">Feature Tour</CardTitle>
            <Badge variant="default" className="text-[10px]">
              Click any card to jump right in
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="grid gap-2.5 sm:grid-cols-2">
          {FEATURE_GUIDES.map((item) => {
            const Icon = TAB_ICONS[item.tab];
            return (
              <div
                key={item.tab}
                className="flex flex-col justify-between gap-2.5 rounded-lg border border-[var(--border-default)] bg-[var(--bg-base)] p-3"
              >
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Icon className="h-4 w-4 shrink-0 text-[var(--accent-primary)]" />
                      <span className="text-xs font-semibold text-[var(--text-primary)]">
                        {item.title}
                      </span>
                    </div>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-6 px-2 text-[11px]"
                      onClick={() => onNavigate(item.tab)}
                    >
                      Open
                      <ArrowRight className="h-3 w-3" />
                    </Button>
                  </div>
                  <p className="text-[11px] leading-relaxed text-[var(--text-muted)]">
                    {item.summary}
                  </p>
                </div>
                <p className="rounded bg-[var(--bg-surface)] px-2 py-1 text-[11px] text-[var(--text-primary)]/85">
                  <span className="font-medium text-[var(--accent-primary)]">
                    Tip:
                  </span>{" "}
                  {item.tip}
                </p>
              </div>
            );
          })}
        </CardContent>
      </Card>

      {/* Collapsible FAQ & Troubleshooting */}
      <Card>
        <CardHeader className="pb-2">
          <div className="flex items-center gap-2">
            <HelpCircle className="h-4 w-4 text-[var(--accent-primary)]" />
            <CardTitle className="text-sm">
              Common Questions & Troubleshooting
            </CardTitle>
          </div>
        </CardHeader>
        <CardContent className="flex flex-col gap-1.5">
          {HELP_FAQS.map((faq) => {
            const isOpen = openFaqId === faq.id;
            return (
              <div
                key={faq.id}
                className="rounded-md border border-[var(--border-default)] bg-[var(--bg-base)]"
              >
                <button
                  type="button"
                  onClick={() => setOpenFaqId(isOpen ? null : faq.id)}
                  className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-elevated)]/60 cursor-pointer"
                >
                  <span>{faq.question}</span>
                  {isOpen ? (
                    <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[var(--text-muted)]" />
                  )}
                </button>
                {isOpen && (
                  <div className="border-t border-[var(--border-default)] px-3 py-2.5 text-xs leading-relaxed text-[var(--text-muted)]">
                    {faq.answer}
                  </div>
                )}
              </div>
            );
          })}
        </CardContent>
      </Card>

      {/* Handy Deck Commands */}
      <Card>
        <CardHeader className="pb-2">
          <div className="flex items-center gap-2">
            <Terminal className="h-4 w-4 text-[var(--accent-primary)]" />
            <CardTitle className="text-sm">Handy Steam Deck Commands</CardTitle>
          </div>
        </CardHeader>
        <CardContent className="flex flex-col gap-2.5">
          {QUICK_COMMANDS.map((cmd) => (
            <div
              key={cmd.id}
              className="rounded-md border border-[var(--border-default)] bg-[var(--bg-base)] p-3"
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
        </CardContent>
      </Card>
    </div>
  );
}
