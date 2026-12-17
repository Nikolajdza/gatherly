import { Injectable, Logger, ServiceUnavailableException } from "@nestjs/common";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export type SignedUpload = { path: string; token: string; signedUrl: string };

/** Thin wrapper over Supabase Storage using the service role (API-only access). */
@Injectable()
export class StorageService {
  private readonly logger = new Logger(StorageService.name);
  private client: SupabaseClient | null = null;
  private readonly ensuredBuckets = new Map<string, Promise<void>>();

  get configured() {
    return Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
  }

  supabase(): SupabaseClient {
    if (this.client) return this.client;
    const url = process.env.SUPABASE_URL;
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !serviceKey) {
      throw new ServiceUnavailableException({ code: "STORAGE_NOT_CONFIGURED", message: "File storage is not configured." });
    }
    this.client = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    return this.client;
  }

  /** Creates a private bucket once per process if it does not exist yet. */
  ensurePrivateBucket(bucket: string, options: { fileSizeLimit: number; allowedMimeTypes: readonly string[] }) {
    let pending = this.ensuredBuckets.get(bucket);
    if (!pending) {
      pending = (async () => {
        const storage = this.supabase().storage;
        const existing = await storage.getBucket(bucket);
        if (existing.data) return;
        const created = await storage.createBucket(bucket, {
          public: false,
          fileSizeLimit: options.fileSizeLimit,
          allowedMimeTypes: [...options.allowedMimeTypes],
        });
        if (created.error && !/already exists/i.test(created.error.message)) throw created.error;
      })().catch((error: unknown) => {
        this.ensuredBuckets.delete(bucket);
        this.logger.warn(`Could not ensure bucket ${bucket}: ${error instanceof Error ? error.message : String(error)}`);
      });
      this.ensuredBuckets.set(bucket, pending);
    }
    return pending;
  }

  async signUpload(bucket: string, path: string): Promise<SignedUpload> {
    const signed = await this.supabase().storage.from(bucket).createSignedUploadUrl(path);
    if (signed.error || !signed.data) {
      throw new ServiceUnavailableException({ code: "UPLOAD_FAILED", message: "Could not prepare the upload." });
    }
    return { path, token: signed.data.token, signedUrl: signed.data.signedUrl };
  }

  publicUrl(bucket: string, path: string) {
    return this.supabase().storage.from(bucket).getPublicUrl(path).data.publicUrl;
  }

  /** Signed read URLs keyed by path. Missing or failing entries are simply absent. */
  async signedReadUrls(bucket: string, paths: string[], expiresInSeconds: number): Promise<Map<string, string>> {
    const result = new Map<string, string>();
    if (paths.length === 0 || !this.configured) return result;
    try {
      const signed = await this.supabase().storage.from(bucket).createSignedUrls(paths, expiresInSeconds);
      for (const entry of signed.data ?? []) {
        if (entry.path && entry.signedUrl && !entry.error) result.set(entry.path, entry.signedUrl);
      }
    } catch (error) {
      this.logger.warn(`Signing read URLs failed: ${error instanceof Error ? error.message : String(error)}`);
    }
    return result;
  }

  /** Best-effort removal; storage hiccups must never block deleting database rows. */
  async remove(bucket: string, paths: string[]) {
    if (paths.length === 0 || !this.configured) return;
    try {
      for (let index = 0; index < paths.length; index += 100) {
        const { error } = await this.supabase().storage.from(bucket).remove(paths.slice(index, index + 100));
        if (error) this.logger.warn(`Removing files from ${bucket} failed: ${error.message}`);
      }
    } catch (error) {
      this.logger.warn(`Removing files from ${bucket} failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}
