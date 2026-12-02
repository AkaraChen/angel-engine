import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { extname, join } from "node:path";

const MEDIA_TYPES: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
};

/** The image type of `bytes` by its magic number, else by the file's extension. */
function sniffExtension(bytes: Uint8Array, path: string): string {
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "png";
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpg";
  if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) return "gif";
  if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 && bytes[8] === 0x57 && bytes[9] === 0x45)
    return "webp";
  const ext = extname(path).slice(1).toLowerCase();
  return ext.length > 0 && ext.length <= 8 && /^[a-z0-9]+$/.test(ext) ? ext : "bin";
}

export interface StoredAttachment {
  readonly path: string;
  readonly sha256: string;
  readonly mediaType?: string;
}

/**
 * `attachments/<sha256>.<ext>`: an image the user dropped or pasted is copied
 * here first, by its content, and this path is what oar's `images` gets. The
 * history keeps showing it after the original moved, and equal images are kept once.
 */
export class AttachmentStore {
  constructor(readonly dir: string) {}

  import(source: string): StoredAttachment {
    const bytes = readFileSync(source);
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    const ext = sniffExtension(bytes, source);
    const target = join(this.dir, `${sha256}.${ext}`);
    if (!existsSync(target)) {
      mkdirSync(this.dir, { recursive: true });
      copyFileSync(source, target);
    }
    const mediaType = MEDIA_TYPES[ext];
    return mediaType ? { path: target, sha256, mediaType } : { path: target, sha256 };
  }
}
