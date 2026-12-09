import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import type { AddToCartBody, Cart, CartLine, RemoveFromCartBody } from '@remote-bites/contracts';
import type { AuthUser } from '../../common/http.js';
import { DB, type Db } from '../../infra/db.js';
import { ITEM_SELECT, OUTLET_SELECT, toItem, toOutlet, type ItemRow, type OutletRow } from '../catalog/catalog.service.js';
import { mediaUrl } from '../media/media.service.js';
import { EtaService } from '../eta/eta.service.js';
import { InventoryService, type HoldRecord } from '../inventory/inventory.service.js';

/**
 * The cart is not a separate store: it is the set of live holds the diner owns.
 * So "in my cart" and "reserved for me" can never disagree.
 */
@Injectable()
export class CartService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly inventory: InventoryService,
    private readonly eta: EtaService,
  ) {}

  private optionsFor(item: ItemRow, optionIds: string[]) {
    const chosen = item.options.flatMap((g) => g.choices.filter((c) => optionIds.includes(c.id)));
    for (const group of item.options) {
      const picked = group.choices.filter((c) => optionIds.includes(c.id)).length;
      if (picked < group.min || picked > group.max) {
        throw new ConflictException({ error: 'options_invalid', message: `Choose ${group.label.toLowerCase()}.` });
      }
    }
    return {
      extraPaise: chosen.reduce((s, c) => s + c.pricePaise, 0),
      label: chosen.map((c) => c.label).join(', '),
    };
  }

  async view(userId: string, holds?: HoldRecord[]): Promise<Cart> {
    const list = holds ?? (await this.inventory.holdsFor(userId));
    if (list.length === 0) return { outletId: null, lines: [], subtotalPaise: 0, expiresAt: null };
    const items = await this.db.query<ItemRow>(`${ITEM_SELECT} where m.id = any($1::uuid[])`, [[...new Set(list.map((h) => h.itemId))]]);
    const byId = new Map(items.map((i) => [i.id, i]));
    const lines: CartLine[] = list.flatMap((h) => {
      const item = byId.get(h.itemId);
      if (!item) return [];
      let optionsLabel = '';
      try {
        optionsLabel = this.optionsFor(item, h.optionIds).label;
      } catch {
        optionsLabel = '';
      }
      return [
        {
          holdId: h.id,
          itemId: h.itemId,
          name: item.name,
          qty: h.qty,
          unitPricePaise: h.unitPricePaise,
          optionIds: h.optionIds,
          optionsLabel,
          imageKey: item.image_key,
          imageUrl: mediaUrl(item.media_key),
          expiresAt: h.stockless ? null : new Date(h.expAt).toISOString(),
        },
      ];
    });
    const batchExpiries = list.filter((h) => !h.stockless).map((h) => h.expAt);
    return {
      outletId: list[0]!.outletId,
      lines,
      subtotalPaise: lines.reduce((s, l) => s + l.qty * l.unitPricePaise, 0),
      expiresAt: batchExpiries.length ? new Date(Math.min(...batchExpiries)).toISOString() : null,
    };
  }

  async add(user: AuthUser, body: AddToCartBody) {
    const item = await this.db.one<ItemRow>(`${ITEM_SELECT} where m.id = $1 and m.archived_at is null`, [body.itemId]);
    if (!item) throw new NotFoundException({ error: 'unknown_item', message: 'That item is no longer on the menu.' });
    const outlet = await this.db.one<OutletRow>(`${OUTLET_SELECT} where o.id = $1`, [item.outlet_id]);
    const status = outlet ? toOutlet(outlet) : null;
    if (!status?.isOpen) {
      const why = status?.statusNote ? ` (${status.statusNote})` : '';
      throw new ConflictException({ error: 'outlet_closed', message: `${outlet?.name ?? 'This counter'} isn't taking orders right now${why}.` });
    }
    if (!item.is_available) {
      throw new ConflictException({ error: 'unavailable', message: `${item.name} is off the menu for now.` });
    }
    const dto = toItem(item);
    if (!dto.availableNow) {
      throw new ConflictException({ error: 'not_now', message: `${item.name}: ${dto.windowNote ?? 'not served right now'}.` });
    }

    const current = await this.inventory.holdsFor(user.id);
    const other = current.find((h) => h.outletId !== item.outlet_id);
    if (other) {
      throw new ConflictException({
        error: 'cart_other_outlet',
        message: 'Your cart has food from another counter. Clear it to order from here.',
      });
    }
    if (current.some((h) => h.state === 'paying')) {
      throw new ConflictException({ error: 'checkout_in_progress', message: 'Finish or cancel your payment first.' });
    }

    const opts = this.optionsFor(item, body.optionIds);
    if (item.stock_mode === 'batch') await this.inventory.ensureStocked([item.id]);
    const res = await this.inventory.acquire({
      userId: user.id,
      itemId: item.id,
      outletId: item.outlet_id,
      qty: body.qty,
      optionIds: body.optionIds,
      unitPricePaise: item.price_paise + opts.extraPaise,
      stockless: item.stock_mode === 'made_to_order',
    });

    if (!res.ok) {
      const stock = await this.inventory.snapshot(item.id);
      throw new ConflictException({
        error: 'sold_out',
        message:
          stock.held > 0
            ? `All ${item.name} are sold or in someone's cart. Holds expire, so one may free up.`
            : `${item.name} is sold out for this batch.`,
        stock,
      });
    }
    const stock = item.stock_mode === 'batch' ? await this.inventory.snapshot(item.id) : null;
    return { cart: await this.view(user.id), stock, holdId: res.holdId };
  }

  async remove(user: AuthUser, body: RemoveFromCartBody) {
    const holds = (await this.inventory.holdsFor(user.id)).filter(
      (h) => h.itemId === body.itemId && h.state === 'cart' && (!body.holdId || h.id === body.holdId),
    );
    let left = body.qty;
    for (const h of holds.reverse()) {
      if (left <= 0) break;
      const { released } = await this.inventory.release(h.id, Math.min(left, h.qty));
      left -= released;
    }
    return { cart: await this.view(user.id) };
  }

  async clear(user: AuthUser) {
    for (const h of await this.inventory.holdsFor(user.id)) {
      if (h.state === 'cart') await this.inventory.release(h.id);
    }
    return { cart: await this.view(user.id) };
  }

  /** Called every minute while the cart screen is open; keeps holds alive up to the cap. */
  async heartbeat(user: AuthUser) {
    const holds = await this.inventory.holdsFor(user.id);
    await this.inventory.touch(holds.filter((h) => h.state === 'cart' && !h.stockless).map((h) => h.id));
    return { cart: await this.view(user.id) };
  }

  /** Cart screen ETA: when this exact cart would be ready, and when to leave. */
  async quote(user: AuthUser, fromNode: string | null, pickupSlot: string | null) {
    const holds = await this.inventory.holdsFor(user.id);
    if (holds.length === 0) return { eta: null };
    const items = await this.db.query<ItemRow>('select * from menu_items where id = any($1::uuid[])', [holds.map((h) => h.itemId)]);
    const byId = new Map(items.map((i) => [i.id, i]));
    const tasks = holds.flatMap((h) => {
      const it = byId.get(h.itemId);
      return it ? Array.from({ length: h.qty }, () => ({ station: it.station, seconds: it.prep_seconds })) : [];
    });
    const eta = await this.eta.quote(holds[0]!.outletId, tasks, fromNode, pickupSlot ? new Date(pickupSlot).getTime() : null);
    return { eta };
  }
}
