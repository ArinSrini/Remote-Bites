import { createWriteStream } from 'node:fs';
import { mkdir, rename, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { Inject, Injectable, Logger } from '@nestjs/common';
import type { InferenceSession } from 'onnxruntime-node';
import { CONFIG, type Config } from '../../config.js';

/**
 * Background removal for dish photos, on the API box, no third-party service.
 *
 * Runs a salient-object segmentation model (ISNet, or the lighter Silueta) with
 * onnxruntime. The model is downloaded once into MODEL_DIR on first use. If it
 * can't be loaded, or it can't confidently find the food, the photo is kept as
 * uploaded and the apps show it on a card instead of floating it.
 */
const MODELS = {
  // Input size, normalisation and file for each model (as used by rembg, MIT).
  isnet: { file: 'isnet-general-use.onnx', size: 1024, mean: [0.5, 0.5, 0.5], std: [1, 1, 1] },
  silueta: { file: 'silueta.onnx', size: 320, mean: [0.485, 0.456, 0.406], std: [0.229, 0.224, 0.225] },
} as const;

export interface Mask {
  /** One byte per pixel, size x size. */
  data: Uint8Array;
  size: number;
  model: string;
  /** Share of the frame the kept subject covers, 0..1. */
  coverage: number;
}

@Injectable()
export class CutoutService {
  private readonly log = new Logger('Cutout');
  private session: Promise<InferenceSession | null> | null = null;

  constructor(@Inject(CONFIG) private readonly config: Config) {}

  get enabled() {
    return this.config.CUTOUT_MODEL !== 'off';
  }

  private spec() {
    return MODELS[this.config.CUTOUT_MODEL as keyof typeof MODELS];
  }

  /** Make sure the model file is on disk, downloading it the first time. */
  async ensureModel(): Promise<string | null> {
    if (!this.enabled) return null;
    const dir = resolve(this.config.MODEL_DIR);
    const path = join(dir, this.spec().file);
    try {
      if ((await stat(path)).size > 1_000_000) return path;
    } catch {
      // not downloaded yet
    }
    const url = `${this.config.MODEL_BASE_URL}/${this.spec().file}`;
    this.log.log(`Downloading ${this.spec().file} (one time) from ${url}`);
    try {
      await mkdir(dir, { recursive: true });
      const res = await fetch(url, { redirect: 'follow' });
      if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
      const tmp = `${path}.part`;
      await pipeline(Readable.fromWeb(res.body as never), createWriteStream(tmp));
      await rename(tmp, path);
      return path;
    } catch (err) {
      this.log.warn(`Could not fetch the cut-out model (${(err as Error).message}). Photos will be kept as uploaded.`);
      return null;
    }
  }

  private load(): Promise<InferenceSession | null> {
    this.session ??= (async () => {
      const path = await this.ensureModel();
      if (!path) return null;
      try {
        const ort = await import('onnxruntime-node');
        return await ort.InferenceSession.create(path, { graphOptimizationLevel: 'all' });
      } catch (err) {
        this.log.warn(`Cut-out model failed to load: ${(err as Error).message}`);
        return null;
      }
    })();
    return this.session.then((s) => {
      if (!s) this.session = null; // try again next time, the network may be back
      return s;
    });
  }

  /** Warm the model in the background so the first upload isn't slow. */
  warm(): void {
    if (this.enabled) void this.load();
  }

  /**
   * Segment the main subject. `rgb` is the photo already resized to size x size,
   * 3 channels. Returns null when the model is unavailable or unsure.
   */
  async mask(rgb: Buffer): Promise<Mask | null> {
    const session = await this.load();
    if (!session) return null;
    const { size: S, mean, std } = this.spec();
    const ort = await import('onnxruntime-node');

    let max = 1;
    for (const v of rgb) if (v > max) max = v;
    const input = new Float32Array(3 * S * S);
    for (let i = 0; i < S * S; i++) {
      for (let c = 0; c < 3; c++) input[c * S * S + i] = (rgb[i * 3 + c]! / max - mean[c]!) / std[c]!;
    }
    const out = await session.run({ [session.inputNames[0]!]: new ort.Tensor('float32', input, [1, 3, S, S]) });
    const pred = out[session.outputNames[0]!]!.data as Float32Array;

    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 0; i < S * S; i++) {
      lo = Math.min(lo, pred[i]!);
      hi = Math.max(hi, pred[i]!);
    }
    if (hi - lo < 1e-6) return null;
    const data = new Uint8Array(S * S);
    for (let i = 0; i < S * S; i++) {
      // Normalise, then harden: soft but decisive edges, no haze in the background.
      const v = (pred[i]! - lo) / (hi - lo);
      data[i] = Math.round(Math.min(1, Math.max(0, (v - 0.25) / 0.5)) * 255);
    }
    const coverage = keepSubject(data, S);
    return { data, size: S, model: this.config.CUTOUT_MODEL, coverage };
  }
}

/**
 * Keep the dish, drop stray blobs (a glass edge, a reflection). Keeps the largest
 * connected region plus any sizeable one beside it that isn't cut off by the frame, then
 * zeroes everything that isn't near a kept region. Returns the kept coverage.
 */
export function keepSubject(mask: Uint8Array, S: number): number {
  const seen = new Uint8Array(S * S);
  const comps: { px: number[]; edge: boolean; box: [number, number, number, number] }[] = [];
  const stack: number[] = [];
  for (let start = 0; start < S * S; start++) {
    if (mask[start]! < 128 || seen[start]) continue;
    const px: number[] = [];
    let edge = false;
    const box: [number, number, number, number] = [S, S, 0, 0];
    seen[start] = 1;
    stack.push(start);
    while (stack.length) {
      const p = stack.pop()!;
      px.push(p);
      const x = p % S;
      const y = (p / S) | 0;
      if (x === 0 || y === 0 || x === S - 1 || y === S - 1) edge = true;
      if (x < box[0]) box[0] = x;
      if (y < box[1]) box[1] = y;
      if (x > box[2]) box[2] = x;
      if (y > box[3]) box[3] = y;
      if (x > 0 && !seen[p - 1] && mask[p - 1]! >= 128) (seen[p - 1] = 1), stack.push(p - 1);
      if (x < S - 1 && !seen[p + 1] && mask[p + 1]! >= 128) (seen[p + 1] = 1), stack.push(p + 1);
      if (y > 0 && !seen[p - S] && mask[p - S]! >= 128) (seen[p - S] = 1), stack.push(p - S);
      if (y < S - 1 && !seen[p + S] && mask[p + S]! >= 128) (seen[p + S] = 1), stack.push(p + S);
    }
    comps.push({ px, edge, box });
  }
  if (comps.length === 0) {
    mask.fill(0);
    return 0;
  }
  comps.sort((a, b) => b.px.length - a.px.length);
  const main = comps[0]!;
  const largest = main.px.length;
  // Gap between two bounding boxes, in pixels (0 when they overlap).
  const gap = (a: number[], b: number[]) =>
    Math.hypot(Math.max(0, a[0]! - b[2]!, b[0]! - a[2]!), Math.max(0, a[1]! - b[3]!, b[1]! - a[3]!));
  const keep = new Uint8Array(S * S);
  let kept = 0;
  for (const [i, c] of comps.entries()) {
    // Sides and garnish sit next to the dish; a blob across the frame is background.
    if (i === 0 || (c.px.length >= largest * 0.15 && !c.edge && gap(c.box, main.box) <= S * 0.06)) {
      for (const p of c.px) keep[p] = 1;
      kept += c.px.length;
    }
  }
  // Grow the kept area a little so feathered edges survive.
  const R = Math.max(1, Math.round(S / 100));
  const near = new Uint8Array(S * S);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      if (!keep[y * S + x]) continue;
      for (let dy = -R; dy <= R; dy += R) {
        for (let dx = -R; dx <= R; dx += R) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx >= 0 && ny >= 0 && nx < S && ny < S) near[ny * S + nx] = 1;
        }
      }
    }
  }
  for (let i = 0; i < S * S; i++) if (!near[i]) mask[i] = 0;
  return kept / (S * S);
}

export const CUTOUT_INPUT_SIZE = (model: Config['CUTOUT_MODEL']) => (model === 'off' ? 0 : MODELS[model].size);
