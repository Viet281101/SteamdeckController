import { useState } from "react";
import { Bot, Loader2, Settings2, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { DeckOverviewResponse } from "@/lib/api";
import type { HealthInsight } from "@/lib/healthInsights";
import { useI18n } from "@/lib/i18n";

interface AiAdvisorConfig {
  endpoint: string;
  model: string;
  apiKey: string;
}

const STORAGE_AI_KEY = "deckcontrol.ai_advisor.v1";

const DEFAULT_AI_CONFIG: AiAdvisorConfig = {
  endpoint: "http://localhost:11434/v1/chat/completions",
  model: "llama3.2",
  apiKey: "",
};

function loadAiConfig(): AiAdvisorConfig {
  try {
    const raw = localStorage.getItem(STORAGE_AI_KEY);
    if (!raw) return DEFAULT_AI_CONFIG;
    const parsed = JSON.parse(raw) as Partial<AiAdvisorConfig>;
    return {
      endpoint: parsed.endpoint || DEFAULT_AI_CONFIG.endpoint,
      model: parsed.model || DEFAULT_AI_CONFIG.model,
      apiKey: parsed.apiKey ?? "",
    };
  } catch {
    return DEFAULT_AI_CONFIG;
  }
}

interface AiAdvisorPanelProps {
  overview: DeckOverviewResponse;
  insights: HealthInsight[];
}

export function AiAdvisorPanel({ overview, insights }: AiAdvisorPanelProps) {
  const { lang, t } = useI18n();
  const [config, setConfig] = useState<AiAdvisorConfig>(() => loadAiConfig());
  const [showConfig, setShowConfig] = useState(false);
  const [loading, setLoading] = useState(false);
  const [response, setResponse] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const saveConfig = (next: AiAdvisorConfig) => {
    setConfig(next);
    try {
      localStorage.setItem(STORAGE_AI_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  };

  const handleAnalyze = async () => {
    if (!config.endpoint.trim() || !config.model.trim()) {
      setShowConfig(true);
      return;
    }
    setLoading(true);
    setError(null);
    setResponse(null);
    try {
      const compactSnapshot = {
        device: overview.device,
        battery: overview.battery,
        thermals: {
          cpu_temp_c: overview.thermals.cpu_temp_c,
          gpu_temp_c: overview.thermals.gpu_temp_c,
          nvme_temp_c: overview.thermals.nvme_temp_c,
          fan_rpm: overview.thermals.fan_rpm,
        },
        memory: overview.memory,
        storage_volumes: overview.storage_volumes,
        rule_insights: insights,
        notable_logs: overview.notable_logs.entries.slice(0, 12),
      };

      const systemPrompt =
        lang === "vi"
          ? "Bạn là chuyên gia kỹ thuật SteamOS / Steam Deck. Hãy phân tích JSON chẩn đoán ngắn gọn, chỉ rõ các rủi ro thực sự (pin, nhiệt độ, bộ nhớ, lỗi GPU/storage trong log) và đưa ra 3-5 hành động cụ thể bằng tiếng Việt."
          : "You are a SteamOS / Steam Deck hardware and software diagnostics expert. Analyze the JSON snapshot concisely, highlight real issues (battery, thermals, storage, GPU/storage journal errors), and give 3-5 concrete, prioritized recommendations.";

      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (config.apiKey.trim()) {
        headers.Authorization = `Bearer ${config.apiKey.trim()}`;
      }

      const res = await fetch(config.endpoint.trim(), {
        method: "POST",
        headers,
        body: JSON.stringify({
          model: config.model.trim(),
          messages: [
            { role: "system", content: systemPrompt },
            {
              role: "user",
              content: JSON.stringify(compactSnapshot),
            },
          ],
          temperature: 0.2,
        }),
      });

      if (!res.ok) {
        const txt = await res.text().catch(() => "");
        throw new Error(
          `LLM API HTTP ${res.status}${txt ? `: ${txt.slice(0, 160)}` : ""}`,
        );
      }

      const json = (await res.json()) as {
        choices?: { message?: { content?: string } }[];
      };
      const content = json.choices?.[0]?.message?.content?.trim();
      if (!content) {
        throw new Error("Empty response from LLM endpoint");
      }
      setResponse(content);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "AI Advisor request failed",
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mt-3 rounded-lg border border-[var(--border-default)] bg-[var(--bg-base)] p-3 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs">
          <Bot className="h-4 w-4 text-[var(--accent-primary)]" />
          <span className="font-semibold text-[var(--text-primary)]">
            {t("advisor.title")}
          </span>
          <span className="hidden text-[11px] text-[var(--text-muted)] sm:inline">
            — {t("advisor.subtitle")}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <Button
            size="sm"
            variant="ghost"
            className="h-7 text-xs"
            onClick={() => setShowConfig((prev) => !prev)}
          >
            <Settings2 className="h-3.5 w-3.5" />
            {t("advisor.configure")}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            className="h-7 text-xs"
            disabled={loading}
            onClick={() => void handleAnalyze()}
          >
            {loading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" />
            )}
            {loading ? t("advisor.analyzing") : t("advisor.analyzeBtn")}
          </Button>
        </div>
      </div>

      {showConfig && (
        <div className="grid gap-2 rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] p-3 sm:grid-cols-3">
          <label className="flex flex-col gap-1 text-[11px] text-[var(--text-muted)]">
            <span>{t("advisor.endpointLabel")}</span>
            <Input
              value={config.endpoint}
              onChange={(e) =>
                saveConfig({ ...config, endpoint: e.target.value })
              }
              placeholder="http://localhost:11434/v1/chat/completions"
              className="h-8 font-mono text-xs"
            />
          </label>
          <label className="flex flex-col gap-1 text-[11px] text-[var(--text-muted)]">
            <span>{t("advisor.modelLabel")}</span>
            <Input
              value={config.model}
              onChange={(e) => saveConfig({ ...config, model: e.target.value })}
              placeholder="llama3.2 / gpt-4o-mini"
              className="h-8 font-mono text-xs"
            />
          </label>
          <label className="flex flex-col gap-1 text-[11px] text-[var(--text-muted)]">
            <span>{t("advisor.apiKeyLabel")}</span>
            <Input
              type="password"
              value={config.apiKey}
              onChange={(e) =>
                saveConfig({ ...config, apiKey: e.target.value })
              }
              placeholder="sk-... (optional)"
              className="h-8 font-mono text-xs"
            />
          </label>
          <p className="sm:col-span-3 text-[10px] text-[var(--text-muted)]">
            {t("advisor.localHint")}
          </p>
        </div>
      )}

      {error && (
        <div className="rounded-md border border-[var(--state-error)]/40 bg-[var(--state-error)]/10 px-3 py-2 text-xs text-[var(--state-error)]">
          {error}
        </div>
      )}

      {response && (
        <div className="max-h-72 overflow-y-auto whitespace-pre-wrap rounded-md border border-[var(--accent-primary)]/30 bg-[var(--bg-surface)] p-3 text-xs leading-relaxed text-[var(--text-primary)]">
          {response}
        </div>
      )}
    </div>
  );
}
