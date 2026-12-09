import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import type { Config } from '../../config.js';

/**
 * Where media bytes live. Keys are content-addressed-ish paths
 * (`dish/<uuid>/cutout.webp`) and never reused, so everything is cacheable forever.
 */
export interface MediaStorage {
  put(key: string, body: Buffer, contentType: string): Promise<void>;
  get(key: string): Promise<Buffer>;
  /** URL the apps load. Relative (/media/...) unless MEDIA_PUBLIC_URL is set. */
  url(key: string): string;
}

export const MEDIA_STORAGE = Symbol('MEDIA_STORAGE');

/** Local disk, served by the API at /media. Fine for one box and for development. */
export class LocalStorage implements MediaStorage {
  readonly root: string;
  constructor(private readonly config: Config) {
    this.root = resolve(config.UPLOAD_DIR, 'media');
  }

  private path(key: string) {
    const p = resolve(this.root, key);
    if (!p.startsWith(this.root)) throw new Error('Bad media key');
    return p;
  }

  async put(key: string, body: Buffer): Promise<void> {
    const p = this.path(key);
    await mkdir(dirname(p), { recursive: true });
    await writeFile(p, body);
  }

  get(key: string): Promise<Buffer> {
    return readFile(this.path(key));
  }

  url(key: string): string {
    return `${this.config.MEDIA_PUBLIC_URL || ''}/media/${key}`;
  }
}

/** Any S3-compatible bucket (AWS S3, Cloudflare R2, MinIO). Put a CDN in front via MEDIA_PUBLIC_URL. */
export class S3Storage implements MediaStorage {
  private readonly s3: S3Client;
  constructor(private readonly config: Config) {
    this.s3 = new S3Client({
      region: config.S3_REGION,
      endpoint: config.S3_ENDPOINT || undefined,
      forcePathStyle: config.S3_FORCE_PATH_STYLE,
      credentials: config.S3_ACCESS_KEY_ID
        ? { accessKeyId: config.S3_ACCESS_KEY_ID, secretAccessKey: config.S3_SECRET_ACCESS_KEY }
        : undefined,
    });
  }

  async put(key: string, body: Buffer, contentType: string): Promise<void> {
    await this.s3.send(
      new PutObjectCommand({
        Bucket: this.config.S3_BUCKET,
        Key: key,
        Body: body,
        ContentType: contentType,
        CacheControl: 'public, max-age=31536000, immutable',
      }),
    );
  }

  async get(key: string): Promise<Buffer> {
    const res = await this.s3.send(new GetObjectCommand({ Bucket: this.config.S3_BUCKET, Key: key }));
    return Buffer.from(await res.Body!.transformToByteArray());
  }

  url(key: string): string {
    if (this.config.MEDIA_PUBLIC_URL) return `${this.config.MEDIA_PUBLIC_URL}/${key}`;
    const base = this.config.S3_ENDPOINT || `https://${this.config.S3_BUCKET}.s3.${this.config.S3_REGION}.amazonaws.com`;
    return this.config.S3_ENDPOINT ? `${base}/${this.config.S3_BUCKET}/${key}` : `${base}/${key}`;
  }
}

export function createStorage(config: Config): MediaStorage {
  return config.MEDIA_DRIVER === 's3' ? new S3Storage(config) : new LocalStorage(config);
}

export const localMediaRoot = (config: Config) => join(resolve(config.UPLOAD_DIR), 'media');
