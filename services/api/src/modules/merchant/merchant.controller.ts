import { Body, Controller, ForbiddenException, Get, HttpCode, Inject, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { AdvanceOrderBody, RestockBody, SetStockBody, VerifyPickupBody } from '@remote-bites/contracts';
import { z } from 'zod';
import { type AuthUser, body, CurrentUser } from '../../common/http.js';
import { DB, type Db } from '../../infra/db.js';
import { Roles } from '../auth/auth.guard.js';
import { CatalogService, toItem, toOutlet } from '../catalog/catalog.service.js';
import { InventoryService } from '../inventory/inventory.service.js';
import { OrdersService } from '../orders/orders.service.js';

const PauseBody = z.object({ minutes: z.number().int().min(0).max(240) });
const AvailabilityBody = z.object({ isAvailable: z.boolean() });

/** Everything the kitchen tablet needs. Scoped to the merchant's own outlet. */
@Roles('merchant')
@Controller('merchant')
export class MerchantController {
  constructor(
    private readonly orders: OrdersService,
    private readonly catalog: CatalogService,
    private readonly inventory: InventoryService,
    @Inject(DB) private readonly db: Db,
  ) {}

  private outletId(user: AuthUser): string {
    if (!user.outletId) throw new ForbiddenException({ error: 'no_outlet', message: 'This account is not linked to a counter.' });
    return user.outletId;
  }

  private async ownItem(user: AuthUser, itemId: string) {
    const item = await this.db.one<{ outlet_id: string }>('select outlet_id from menu_items where id = $1 and archived_at is null', [itemId]);
    if (!item || item.outlet_id !== this.outletId(user)) throw new ForbiddenException();
  }

  @Get('board')
  async board(@CurrentUser() user: AuthUser) {
    const outletId = this.outletId(user);
    const outlet = await this.catalog.outletRow(outletId);
    const items = await this.catalog.items(outletId);
    const [orders, stock, slots] = await Promise.all([
      this.orders.activeForOutlet(outletId),
      this.catalog.stockFor(items),
      this.catalog.slots(outlet, 6),
    ]);
    return { outlet: toOutlet(outlet), orders, items: items.map((i) => toItem(i)), stock, slots, serverTime: new Date().toISOString() };
  }

  @Post('orders/:id/advance')
  @HttpCode(200)
  advance(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(body(AdvanceOrderBody)) b: AdvanceOrderBody) {
    return this.orders.transition(id, b.to, 'merchant', user, b.note);
  }

  @Post('pickup/verify')
  @HttpCode(200)
  verify(@CurrentUser() user: AuthUser, @Body(body(VerifyPickupBody)) b: VerifyPickupBody) {
    this.outletId(user);
    return this.orders.verifyPickup(user, b);
  }

  @Post('stock/restock')
  @HttpCode(200)
  async restock(@CurrentUser() user: AuthUser, @Body(body(RestockBody)) b: RestockBody) {
    await this.ownItem(user, b.itemId);
    return this.inventory.restock(b.itemId, b.add, `by ${user.id}`);
  }

  @Post('stock/set-free')
  @HttpCode(200)
  async setFree(@CurrentUser() user: AuthUser, @Body(body(SetStockBody)) b: SetStockBody) {
    await this.ownItem(user, b.itemId);
    return this.inventory.setFree(b.itemId, b.total);
  }

  @Patch('items/:id')
  async availability(
    @CurrentUser() user: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(body(AvailabilityBody)) b: z.infer<typeof AvailabilityBody>,
  ) {
    await this.ownItem(user, id);
    await this.db.query('update menu_items set is_available = $2 where id = $1', [id, b.isAvailable]);
    return { ok: true };
  }

  /** "Pause 10 min": stop new orders during a rush without closing. 0 resumes. */
  @Post('pause')
  @HttpCode(200)
  async pause(@CurrentUser() user: AuthUser, @Body(body(PauseBody)) b: z.infer<typeof PauseBody>) {
    const outletId = this.outletId(user);
    await this.db.query(
      `update outlets set paused_until = case when $2::int = 0 then null else now() + make_interval(mins => $2::int) end where id = $1`,
      [outletId, b.minutes],
    );
    return toOutlet(await this.catalog.outletRow(outletId));
  }
}
