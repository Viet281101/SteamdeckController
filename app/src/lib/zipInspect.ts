/**
 * Lightweight, zero-dependency ZIP Central Directory reader.
 * Reads only the tail of a `.zip` File (up to 64 KB for EOCD + Central Directory)
 * to detect whether all archive entries are wrapped in a single top-level directory.
 */

export interface ZipInspectResult {
  singleRootDir: string | null;
  fileCount: number;
}

const EOCD_SIGNATURE = 0x06054b50;
const CD_HEADER_SIGNATURE = 0x02014b50;

export async function inspectZipTopDir(
  file: File,
): Promise<ZipInspectResult | null> {
  if (!file.name.toLowerCase().endsWith(".zip") || file.size < 22) {
    return null;
  }

  try {
    // End of Central Directory is at most 65535 + 22 bytes from EOF
    const tailLen = Math.min(file.size, 65557);
    const tailOffset = file.size - tailLen;
    const tailBuf = await file.slice(tailOffset, file.size).arrayBuffer();
    const tailView = new DataView(tailBuf);

    let eocdPos = -1;
    for (let i = tailBuf.byteLength - 22; i >= 0; i -= 1) {
      if (tailView.getUint32(i, true) === EOCD_SIGNATURE) {
        eocdPos = i;
        break;
      }
    }
    if (eocdPos < 0) return null;

    const totalEntries = tailView.getUint16(eocdPos + 10, true);
    const cdSize = tailView.getUint32(eocdPos + 12, true);
    const cdOffset = tailView.getUint32(eocdPos + 16, true);

    // Bail out on ZIP64 or unexpectedly huge central directories (> 4 MB)
    if (
      totalEntries === 0xffff ||
      cdOffset === 0xffffffff ||
      cdSize === 0 ||
      cdSize > 4 * 1024 * 1024 ||
      cdOffset + cdSize > file.size
    ) {
      return null;
    }

    const cdBuf = await file.slice(cdOffset, cdOffset + cdSize).arrayBuffer();
    const cdView = new DataView(cdBuf);
    const decoder = new TextDecoder("utf-8", { fatal: false });

    const topDirs = new Set<string>();
    let hasRootLevelFile = false;
    let fileCount = 0;

    let pos = 0;
    while (pos + 46 <= cdBuf.byteLength) {
      if (cdView.getUint32(pos, true) !== CD_HEADER_SIGNATURE) break;
      const nameLen = cdView.getUint16(pos + 28, true);
      const extraLen = cdView.getUint16(pos + 30, true);
      const commentLen = cdView.getUint16(pos + 32, true);
      const nameStart = pos + 46;
      if (nameStart + nameLen > cdBuf.byteLength) break;

      const rawName = decoder.decode(new Uint8Array(cdBuf, nameStart, nameLen));
      pos = nameStart + nameLen + extraLen + commentLen;

      const normalized = rawName.replace(/\\/g, "/").replace(/^\/+/, "");
      if (
        !normalized ||
        normalized.startsWith("__MACOSX/") ||
        normalized.endsWith("/.DS_Store") ||
        normalized === ".DS_Store"
      ) {
        continue;
      }

      const isDir = normalized.endsWith("/");
      const parts = normalized.split("/").filter(Boolean);
      if (parts.length === 0) continue;

      if (!isDir) {
        fileCount += 1;
        if (parts.length === 1) {
          hasRootLevelFile = true;
        } else {
          topDirs.add(parts[0]);
        }
      } else {
        topDirs.add(parts[0]);
      }
    }

    const singleRootDir =
      !hasRootLevelFile && topDirs.size === 1 && fileCount > 0
        ? Array.from(topDirs)[0]
        : null;

    return { singleRootDir, fileCount };
  } catch {
    return null;
  }
}
