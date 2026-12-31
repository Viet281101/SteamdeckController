import { memo, useEffect, useState } from "react";
import { Gamepad2 } from "lucide-react";
import { getSavedToken } from "@/lib/api";

interface GameThumbnailProps {
  host: string;
  appId: string;
  name: string;
  isTool?: boolean;
  isNonSteam?: boolean;
  size?: "sm" | "md";
}

const artworkCache = new Map<string, string | null>();
const inFlightRequests = new Map<string, Promise<string | null>>();
const MAX_CONCURRENT_ARTWORK = 4;
let activeArtworkFetches = 0;
const pendingArtworkQueue: (() => void)[] = [];

function acquireArtworkSlot(): Promise<void> {
  if (activeArtworkFetches < MAX_CONCURRENT_ARTWORK) {
    activeArtworkFetches += 1;
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    pendingArtworkQueue.push(() => {
      activeArtworkFetches += 1;
      resolve();
    });
  });
}

function releaseArtworkSlot(): void {
  activeArtworkFetches = Math.max(0, activeArtworkFetches - 1);
  const next = pendingArtworkQueue.shift();
  if (next) next();
}

function steamCdnUrls(appId: string, size: "sm" | "md"): string[] {
  const base = `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${encodeURIComponent(appId)}`;
  return size === "md"
    ? [`${base}/header.jpg`, `${base}/capsule_231x87.jpg`]
    : [`${base}/capsule_231x87.jpg`, `${base}/header.jpg`];
}

async function fetchDeckArtwork(
  host: string,
  appId: string,
): Promise<string | null> {
  const key = `${host}:${appId}`;
  if (artworkCache.has(key)) {
    return artworkCache.get(key) ?? null;
  }

  const existing = inFlightRequests.get(key);
  if (existing) {
    return existing;
  }

  const req = (async () => {
    const token = getSavedToken();
    if (!token) return null;
    await acquireArtworkSlot();
    try {
      const res = await fetch(
        `http://${host}/api/games/${encodeURIComponent(appId)}/artwork`,
        {
          headers: { Authorization: `Bearer ${token}` },
        },
      );
      if (res.status === 204 || !res.ok) {
        artworkCache.set(key, null);
        return null;
      }
      const blob = await res.blob();
      const objectUrl = URL.createObjectURL(blob);
      artworkCache.set(key, objectUrl);
      return objectUrl;
    } catch {
      artworkCache.set(key, null);
      return null;
    } finally {
      releaseArtworkSlot();
      inFlightRequests.delete(key);
    }
  })();

  inFlightRequests.set(key, req);
  return req;
}

export const GameThumbnail = memo(function GameThumbnail({
  host,
  appId,
  name,
  isTool = false,
  isNonSteam = false,
  size = "sm",
}: GameThumbnailProps) {
  const cacheKey = `${host}:${appId}`;
  const cachedLocal = artworkCache.get(cacheKey);
  const [src, setSrc] = useState<string | null>(() => {
    if (isTool) return null;
    if (cachedLocal) return cachedLocal;
    return null;
  });
  const [cdnIndex, setCdnIndex] = useState<number>(-1);
  const [failedAll, setFailedAll] = useState<boolean>(isTool);

  useEffect(() => {
    if (isTool) {
      setSrc(null);
      setCdnIndex(-1);
      setFailedAll(true);
      return;
    }

    let cancelled = false;
    setFailedAll(false);

    const resolve = async () => {
      const localUrl = await fetchDeckArtwork(host, appId);
      if (cancelled) return;
      if (localUrl) {
        setSrc(localUrl);
        setCdnIndex(-1);
      } else if (isNonSteam) {
        setSrc(null);
        setFailedAll(true);
      } else {
        const urls = steamCdnUrls(appId, size);
        setCdnIndex(0);
        setSrc(urls[0] ?? null);
      }
    };

    void resolve();
    return () => {
      cancelled = true;
    };
  }, [host, appId, isTool, isNonSteam, size]);

  const dimensions =
    size === "md" ? "h-14 w-[120px] rounded-md" : "h-10 w-[72px] rounded-md";

  if (failedAll || !src) {
    return (
      <div
        className={`${dimensions} flex shrink-0 items-center justify-center border border-[var(--border-default)] bg-[var(--bg-elevated)] text-[var(--text-muted)]`}
        aria-hidden="true"
      >
        <Gamepad2 className={size === "md" ? "h-5 w-5" : "h-4 w-4"} />
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={name}
      loading="lazy"
      decoding="async"
      onError={() => {
        const urls = steamCdnUrls(appId, size);
        const nextIdx = cdnIndex + 1;
        if (nextIdx < urls.length) {
          setCdnIndex(nextIdx);
          setSrc(urls[nextIdx]);
        } else {
          setFailedAll(true);
        }
      }}
      className={`${dimensions} shrink-0 border border-[var(--border-default)] bg-[var(--bg-elevated)] object-cover`}
    />
  );
});
