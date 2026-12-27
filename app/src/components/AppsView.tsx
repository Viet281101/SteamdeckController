import { AppImagePanel } from "@/components/AppImagePanel";
import { FlatpakPanel } from "@/components/FlatpakPanel";
import { TaskProgressMessage } from "@/lib/protocol";

interface AppsViewProps {
  host: string;
  connected: boolean;
  lastTaskEvent: TaskProgressMessage | null;
}

export function AppsView({ host, connected, lastTaskEvent }: AppsViewProps) {
  return (
    <div className="flex flex-col gap-4">
      <FlatpakPanel
        host={host}
        connected={connected}
        lastTaskEvent={lastTaskEvent}
      />
      <AppImagePanel host={host} connected={connected} />
    </div>
  );
}
