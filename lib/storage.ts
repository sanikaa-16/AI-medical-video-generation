import "server-only";
import { randomUUID } from "node:crypto";
import { copyFile, mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { getConfig, isSupabaseConfigured } from "./config";
import { getSupabaseAdmin } from "./supabase";

export interface MediaStorage {
  readonly kind: "supabase" | "local";
  put(key: string, bytes: Buffer, contentType: string): Promise<void>;
  get(key: string): Promise<Buffer>;
  size(key: string): Promise<number | null>;
  /** Short-lived URL for private cloud objects; null when files are served locally. */
  signedUrl(key: string, ttlSeconds: number, downloadName?: string): Promise<string | null>;
  localPath(key: string): string | null;
}

/** Keys are built from job UUIDs only, so no patient data appears in a path. */
export function jobKey(jobId: string, file: "narration.mp3" | "doctor.mp4" | "final.mp4"): string {
  return `jobs/${jobId}/${file}`;
}

function assertSafeKey(key: string): void {
  if (!/^[A-Za-z0-9._/-]+$/.test(key) || key.includes("..") || key.startsWith("/")) {
    throw new Error("Invalid storage key.");
  }
}

class LocalStorage implements MediaStorage {
  readonly kind = "local" as const;
  constructor(private readonly root: string) {}

  localPath(key: string): string {
    assertSafeKey(key);
    return path.join(/* turbopackIgnore: true */ this.root, key);
  }

  async put(key: string, bytes: Buffer) {
    const target = this.localPath(key);
    await mkdir(/* turbopackIgnore: true */ path.dirname(target), { recursive: true });
    const temp = `${target}.${randomUUID()}.tmp`;
    await writeFile(temp, bytes, { mode: 0o600 });
    await rename(temp, target);
  }

  get(key: string) {
    return readFile(/* turbopackIgnore: true */ this.localPath(key));
  }

  async size(key: string) {
    try {
      return (await stat(/* turbopackIgnore: true */ this.localPath(key))).size;
    } catch {
      return null;
    }
  }

  async signedUrl() {
    return null;
  }
}

class SupabaseStorage implements MediaStorage {
  readonly kind = "supabase" as const;
  constructor(private readonly bucket: string) {}

  private api() {
    return getSupabaseAdmin().storage.from(this.bucket);
  }

  localPath() {
    return null;
  }

  async put(key: string, bytes: Buffer, contentType: string) {
    assertSafeKey(key);
    // upsert makes a retried stage safe to run again.
    const { error } = await this.api().upload(key, bytes, { contentType, upsert: true });
    if (error) throw new Error(`Supabase upload failed: ${error.message}`);
  }

  async get(key: string) {
    assertSafeKey(key);
    const { data, error } = await this.api().download(key);
    if (error) throw new Error(`Supabase download failed: ${error.message}`);
    return Buffer.from(await data.arrayBuffer());
  }

  async size(key: string) {
    assertSafeKey(key);
    const { data, error } = await this.api().list(path.posix.dirname(key), {
      search: path.posix.basename(key),
    });
    if (error) throw new Error(`Supabase list failed: ${error.message}`);
    const match = data.find((f) => f.name === path.posix.basename(key));
    return match ? Number(match.metadata?.size ?? 0) : null;
  }

  async signedUrl(key: string, ttlSeconds: number, downloadName?: string) {
    assertSafeKey(key);
    const { data, error } = await this.api().createSignedUrl(
      key,
      ttlSeconds,
      downloadName ? { download: downloadName } : undefined,
    );
    if (error) throw new Error(`Supabase signed URL failed: ${error.message}`);
    return data.signedUrl;
  }
}

export function getStorage(): MediaStorage {
  const config = getConfig();
  return isSupabaseConfigured(config)
    ? new SupabaseStorage(config.supabase.bucket)
    : new LocalStorage(path.join(config.dataDir, "media"));
}

export async function copyOut(storage: MediaStorage, key: string, destination: string): Promise<void> {
  const local = storage.localPath(key);
  if (local) await copyFile(/* turbopackIgnore: true */ local, destination);
  else await writeFile(destination, await storage.get(key));
}
