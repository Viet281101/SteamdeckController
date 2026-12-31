import { useEffect, useState } from "react";
import { Check, Loader2, RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { restartSteam } from "@/lib/api";
import { useI18n } from "@/lib/i18n";

interface RestartSteamButtonProps {
  host: string;
  connected: boolean;
  className?: string;
}

export function RestartSteamButton({
  host,
  connected,
  className = "",
}: RestartSteamButtonProps) {
  const { t } = useI18n();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!confirming) return;
    const timer = window.setTimeout(() => setConfirming(false), 5000);
    return () => window.clearTimeout(timer);
  }, [confirming]);

  useEffect(() => {
    if (!done) return;
    const timer = window.setTimeout(() => setDone(false), 4000);
    return () => window.clearTimeout(timer);
  }, [done]);

  const handleClick = async () => {
    if (!connected || busy) return;
    if (!confirming) {
      setErrMsg(null);
      setConfirming(true);
      return;
    }
    setConfirming(false);
    setBusy(true);
    setErrMsg(null);
    try {
      await restartSteam(host);
      setDone(true);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : "Failed to restart Steam");
    } finally {
      setBusy(false);
    }
  };

  return (
    <span className={`inline-flex items-center gap-2 ${className}`}>
      <Button
        type="button"
        size="sm"
        variant={confirming ? "destructive" : "secondary"}
        disabled={!connected || busy}
        onClick={() => void handleClick()}
        className="h-7 px-2.5 text-xs shrink-0"
      >
        {busy ? (
          <Loader2 className="h-3 w-3 animate-spin" />
        ) : done ? (
          <Check className="h-3 w-3 text-[var(--state-success)]" />
        ) : (
          <RotateCw className="h-3 w-3" />
        )}
        {busy
          ? t("common.restartingSteam")
          : done
            ? t("common.steamRestarted")
            : confirming
              ? t("common.confirmRestartSteam")
              : t("common.restartSteam")}
      </Button>
      {errMsg && (
        <span className="text-[11px] text-[var(--state-error)]">{errMsg}</span>
      )}
    </span>
  );
}
