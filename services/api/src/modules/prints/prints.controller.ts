import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  ConflictException,
  BadRequestException,
  Body,
  Controller,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { CheckoutBody, DINER_ROLES, PrintJobBody } from '@remote-bites/contracts';
import { PDFDocument } from 'pdf-lib';
import { z } from 'zod';
import { type AuthUser, body, CurrentUser } from '../../common/http.js';
import { CONFIG, type Config } from '../../config.js';
import { DB, type Db } from '../../infra/db.js';
import { Roles } from '../auth/auth.guard.js';
import { OUTLET_SELECT, toOutlet, type OutletRow } from '../catalog/catalog.service.js';
import { OrdersService } from '../orders/orders.service.js';

/** Paise per printed side. */
const PRICE = { bw: 200, bwDuplex: 150, color: 1000 };
/** Printer throughput used for the ETA: seconds per printed side. */
const SECONDS_PER_SIDE = 3;

export function quotePrint(pages: number, copies: number, color: boolean, duplex: boolean) {
  const sides = pages * copies;
  const perSide = color ? PRICE.color : duplex ? PRICE.bwDuplex : PRICE.bw;
  return { sides, perSidePaise: perSide, totalPaise: sides * perSide, prepSeconds: Math.max(60, sides * SECONDS_PER_SIDE) };
}

const JobSettings = PrintJobBody.omit({ fileName: true, pages: true });

/** Remote Prints: upload a PDF, pay, collect it printed. Same order pipeline as food. */
@Roles(...DINER_ROLES)
@Controller('prints')
export class PrintsController {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CONFIG) private readonly config: Config,
    private readonly orders: OrdersService,
  ) {}

  @Post('quote')
  @HttpCode(200)
  quote(@Body(body(PrintJobBody)) b: PrintJobBody) {
    return quotePrint(b.pages, b.copies, b.color, b.duplex);
  }

  @Post('upload')
  @HttpCode(200)
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 25 * 1024 * 1024 } }))
  async upload(@CurrentUser() user: AuthUser, @UploadedFile() file?: { buffer: Buffer; originalname: string; mimetype: string }) {
    if (!file) throw new BadRequestException({ error: 'no_file', message: 'Attach a PDF to print.' });
    let pages: number;
    try {
      pages = (await PDFDocument.load(file.buffer, { ignoreEncryption: true })).getPageCount();
    } catch {
      throw new BadRequestException({ error: 'not_pdf', message: "That file isn't a readable PDF." });
    }
    const key = `${randomUUID()}.pdf`;
    await mkdir(this.config.UPLOAD_DIR, { recursive: true });
    await writeFile(join(this.config.UPLOAD_DIR, key), file.buffer);
    const job = await this.db.one<{ id: string }>(
      `insert into print_jobs (user_id, file_key, file_name, pages) values ($1, $2, $3, $4) returning id`,
      [user.id, key, file.originalname.slice(0, 120), pages],
    );
    return { jobId: job!.id, fileName: file.originalname, pages, ...quotePrint(pages, 1, false, true) };
  }

  @Post('jobs/:id/checkout')
  @HttpCode(200)
  async checkout(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(body(JobSettings.extend({ pickupSlot: CheckoutBody.shape.pickupSlot, fromNodeId: CheckoutBody.shape.fromNodeId })))
    b: z.infer<typeof JobSettings> & { pickupSlot: string | null; fromNodeId: string | null },
  ) {
    const job = await this.db.one<{ id: string; user_id: string; file_name: string; pages: number }>(
      'select id, user_id, file_name, pages from print_jobs where id = $1',
      [id],
    );
    if (!job || job.user_id !== user.id) throw new NotFoundException();
    const outlet = await this.db.one<OutletRow>(`${OUTLET_SELECT} where o.venue_id = $1 and o.brand = 'prints' order by o.sort limit 1`, [
      user.venueId,
    ]);
    if (!outlet) throw new NotFoundException({ error: 'no_print_shop', message: 'No print shop on this campus yet.' });
    // Don't take money for a print nobody can make tonight.
    const status = toOutlet(outlet);
    if (!status.isOpen) {
      const why = status.statusNote ? ` (${status.statusNote})` : '';
      throw new ConflictException({ error: 'outlet_closed', message: `${outlet.name} isn't printing right now${why}.` });
    }

    const q = quotePrint(job.pages, b.copies, b.color, b.duplex);
    await this.db.query('update print_jobs set copies = $2, color = $3, duplex = $4 where id = $1', [id, b.copies, b.color, b.duplex]);
    const label = `${job.pages} pages × ${b.copies} · ${b.color ? 'colour' : 'B/W'}${b.duplex && !b.color ? ', double-sided' : ''}`;
    const result = await this.orders.createPending(
      user,
      outlet,
      [
        {
          itemId: null,
          name: `Print · ${job.file_name}`,
          qty: 1,
          unitPricePaise: q.totalPaise,
          optionsLabel: label,
          optionIds: [],
          imageKey: 'print',
          stockMode: 'made_to_order',
          prepSeconds: q.prepSeconds,
          station: 'printer',
        },
      ],
      [],
      { pickupSlot: b.pickupSlot, fromNodeId: b.fromNodeId },
    );
    await this.db.query('update print_jobs set order_id = $2 where id = $1', [id, result.order.id]);
    return result;
  }
}
