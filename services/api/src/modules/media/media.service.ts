import { randomUUID } from 'node:crypto';
import { BadRequestException, Inject, Injectable, Logger, NotFoundException, type OnModuleInit } from '@nestjs/common';
import sharp from 'sharp';
import type { AuthUser } from '../../common/http.js';
import { CONFIG, type Config } from '../../config.js';
import { DB, type Db } from '../../infra/db.js';
import { CUTOUT_INPUT_SIZE, CutoutService } from './cutout.js';
import { MEDIA_STORAGE, type MediaStorage } from './storage.js';

export type MediaPurpose = 'dish' | 'outlet' | 'brand';

export interface MediaDto {
  id: string;
  purpose: MediaPurpose;
  /** `cutout`: background removed, float it. `plain`: show it on a card. */
  status: 'cutout' | 'plain';
  url: string;
  originalUrl: string;
  thumbUrl: string;
  width: number;
  height: number;
  model: string | null;
}

type MediaRow = {
  id: string;
  purpose: MediaPurpose;
  status: 'cutout' | 'plain';
  original_key: string;
  cutout_key: string | null;
  thumb_key: string;
  width: number;
  height: number;
  model: string | null;
  venue_id: string;
  outlet_id: string | null;
};

const ACCEPTED = new Set(['jpeg', 'png', 'webp', 'heif', 'avif', 'tiff', 'gif']);
const MAX_SIDE = 1600;

/** Resolves stored media keys to URLs anywhere in the API (set once at boot). */
let urlFor: (key: string) => string = (key) => `/media/${key}`;
export const mediaUrl = (key: string | null | undefined): string | null => (key ? urlFor(key) : null);

@Injectable()
export class MediaService implements OnModuleInit {
  private readonly log = new Logger('Media');

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CONFIG) private readonly config: Config,
    @Inject(MEDIA_STORAGE) private readonly storage: MediaStorage,
    private readonly cutout: CutoutService,
  ) {
    urlFor = (key) => this.storage.url(key);
  }

  onModuleInit() {
    if (this.config.NODE_ENV !== 'test') this.cutout.warm();
  }

  toDto(r: MediaRow): MediaDto {
    return {
      id: r.id,
      purpose: r.purpose,
      status: r.status,
      url: this.storage.url(r.cutout_key ?? r.original_key),
      originalUrl: this.storage.url(r.original_key),
      thumbUrl: this.storage.url(r.thumb_key),
      width: r.width,
      height: r.height,
      model: r.model,
    };
  }

  async get(id: string, venueId: string): Promise<MediaDto> {
    const row = await this.db.one<MediaRow>('select * from media where id = $1 and venue_id = $2', [id, venueId]);
    if (!row) throw new NotFoundException({ error: 'unknown_media', message: 'That photo is gone.' });
    return this.toDto(row);
  }

  /** Media must belong to the caller's venue (and outlet, for staff) before it can be attached. */
  async assertUsable(id: string, user: AuthUser, outletId: string | null): Promise<void> {
    const row = await this.db.one<MediaRow>('select * from media where id = $1', [id]);
    const ok = row && row.venue_id === user.venueId && (user.role === 'admin' || !row.outlet_id || row.outlet_id === outletId);
    if (!ok) throw new BadRequestException({ error: 'unknown_media', message: 'Upload the photo again.' });
  }

  /**
   * Store a photo: normalised original, a background-removed cut-out when the
   * model is confident, and a thumbnail. Never fails because cut-out failed.
   */
  async upload(input: { buffer: Buffer; purpose: MediaPurpose; cutout: boolean; user: AuthUser; outletId: string | null }): Promise<MediaDto> {
    const started = performance.now();
    let meta: Awaited<ReturnType<ReturnType<typeof sharp>['metadata']>>;
    try {
      meta = await sharp(input.buffer).metadata();
    } catch {
      throw new BadRequestException({ error: 'not_an_image', message: 'That file isn’t a photo we can read.' });
    }
    if (!meta.format || !ACCEPTED.has(meta.format) || !meta.width || !meta.height) {
      throw new BadRequestException({ error: 'not_an_image', message: 'Use a JPG, PNG, HEIC or WebP photo.' });
    }
    if (Math.min(meta.width, meta.height) < 200) {
      throw new BadRequestException({ error: 'too_small', message: 'That photo is too small. Use one at least 200 px across.' });
    }

    const id = randomUUID();
    const base = `${input.purpose}/${id}`;
    const oriented = sharp(input.buffer, { failOn: 'none' })
      .rotate()
      .resize({ width: MAX_SIDE, height: MAX_SIDE, fit: 'inside', withoutEnlargement: true });

    // A photo that already has a transparent background (a PNG cut-out, a logo) is kept as is.
    const alreadyCut = meta.hasAlpha ? (await sharp(input.buffer).extractChannel('alpha').stats()).channels[0]!.min < 250 : false;

    let cutoutKey: string | null = null;
    let model: string | null = null;
    let width: number;
    let height: number;
    let originalKey: string;

    if (alreadyCut) {
      const rgba = await oriented.ensureAlpha().trim({ threshold: 1 }).webp({ quality: 90, alphaQuality: 100 }).toBuffer({ resolveWithObject: true });
      ({ width, height } = rgba.info);
      originalKey = `${base}/original.webp`;
      cutoutKey = `${base}/cutout.webp`;
      await this.storage.put(originalKey, rgba.data, 'image/webp');
      await this.storage.put(cutoutKey, rgba.data, 'image/webp');
      model = 'uploaded';
    } else {
      const { data: rgb, info } = await oriented.removeAlpha().raw().toBuffer({ resolveWithObject: true });
      ({ width, height } = info);
      const raw = { raw: { width, height, channels: 3 as const } };
      originalKey = `${base}/original.webp`;
      await this.storage.put(originalKey, await sharp(rgb, raw).webp({ quality: 85 }).toBuffer(), 'image/webp');

      if (input.cutout && this.cutout.enabled) {
        const S = CUTOUT_INPUT_SIZE(this.config.CUTOUT_MODEL);
        const small = await sharp(rgb, raw).resize(S, S, { fit: 'fill' }).raw().toBuffer();
        const mask = await this.cutout.mask(small).catch((err: Error) => {
          this.log.warn(`Cut-out failed: ${err.message}`);
          return null;
        });
        // Too little: it didn't find the food. Too much: it kept the table too.
        if (mask && mask.coverage > 0.02 && mask.coverage < 0.92) {
          const alpha = await sharp(Buffer.from(mask.data), { raw: { width: mask.size, height: mask.size, channels: 1 } })
            .resize(width, height, { fit: 'fill' })
            .extractChannel(0)
            .raw()
            .toBuffer();
          const rgba = Buffer.alloc(width * height * 4);
          for (let i = 0; i < width * height; i++) {
            rgba[i * 4] = rgb[i * 3]!;
            rgba[i * 4 + 1] = rgb[i * 3 + 1]!;
            rgba[i * 4 + 2] = rgb[i * 3 + 2]!;
            rgba[i * 4 + 3] = alpha[i]!;
          }
          const trimmed = await sharp(rgba, { raw: { width, height, channels: 4 } }).trim({ threshold: 10 }).png().toBuffer();
          cutoutKey = `${base}/cutout.webp`;
          await this.storage.put(cutoutKey, await sharp(trimmed).webp({ quality: 88, alphaQuality: 100 }).toBuffer(), 'image/webp');
          model = mask.model;
        } else if (mask) {
          this.log.log(`Kept ${id} as a plain photo (subject covered ${(mask.coverage * 100).toFixed(0)}%)`);
        }
      }
    }

    const thumbSource = await this.storage.get(cutoutKey ?? originalKey);
    const thumbKey = `${base}/thumb.webp`;
    await this.storage.put(
      thumbKey,
      await sharp(thumbSource).resize({ width: 400, height: 400, fit: 'inside' }).webp({ quality: 80, alphaQuality: 90 }).toBuffer(),
      'image/webp',
    );

    const row = await this.db.one<MediaRow>(
      `insert into media (id, venue_id, outlet_id, purpose, status, original_key, cutout_key, thumb_key, width, height, bytes, model, created_by)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) returning *`,
      [
        id,
        input.user.venueId,
        input.outletId,
        input.purpose,
        cutoutKey ? 'cutout' : 'plain',
        originalKey,
        cutoutKey,
        thumbKey,
        width,
        height,
        input.buffer.length,
        model,
        input.user.id,
      ],
    );
    this.log.log(`Stored ${input.purpose} photo ${id} (${cutoutKey ? `cut out by ${model}` : 'plain'}) in ${(performance.now() - started).toFixed(0)} ms`);
    return this.toDto(row!);
  }
}
