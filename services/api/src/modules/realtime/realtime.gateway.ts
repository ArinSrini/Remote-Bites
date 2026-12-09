import { Inject, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  type OnGatewayConnection,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import type { Server, Socket } from 'socket.io';
import { type RealtimeEvent, room, SOCKET_EVENT } from '@remote-bites/contracts';
import type { AuthUser } from '../../common/http.js';
import { DB, type Db } from '../../infra/db.js';
import { EVENTS, type EventBus } from '../../infra/events.js';
import { TokenService } from '../auth/tokens.js';

type AuthedSocket = Socket & { data: { user?: AuthUser } };

/**
 * Live updates. Each realtime process tails the event stream itself and emits
 * to its own sockets, so processes scale out without a socket.io adapter and a
 * client never gets the same event twice.
 */
@WebSocketGateway({ path: '/realtime', cors: { origin: true, credentials: true } })
export class RealtimeGateway implements OnGatewayConnection, OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('Realtime');
  private off: (() => void) | null = null;

  @WebSocketServer() server!: Server;

  constructor(
    private readonly tokens: TokenService,
    @Inject(EVENTS) private readonly events: EventBus,
    @Inject(DB) private readonly db: Db,
  ) {}

  onModuleInit(): void {
    this.events.startTailing();
    this.off = this.events.on((e) => this.route(e));
  }

  onModuleDestroy(): void {
    this.off?.();
  }

  async handleConnection(client: AuthedSocket): Promise<void> {
    const token = (client.handshake.auth?.token as string | undefined) ?? '';
    const user = await this.tokens.verifyAccess(token);
    if (!user) {
      client.emit('rb:error', { error: 'unauthenticated' });
      client.disconnect(true);
      return;
    }
    client.data.user = user;
    await client.join(room.user(user.id));
    if (user.role === 'merchant' && user.outletId) await client.join(room.outlet(user.outletId));
  }

  /** Menus subscribe to an outlet's stock; a diner subscribes to their own order. */
  @SubscribeMessage('subscribe')
  async subscribe(@ConnectedSocket() client: AuthedSocket, @MessageBody() msg: { outletId?: string; orderId?: string }) {
    const user = client.data.user;
    if (!user) return { ok: false };
    if (msg.outletId) {
      const ok = await this.db.one('select 1 from outlets where id = $1 and venue_id = $2', [msg.outletId, user.venueId]);
      if (ok) await client.join(room.outlet(msg.outletId));
    }
    if (msg.orderId) {
      const order = await this.db.one<{ user_id: string; outlet_id: string }>('select user_id, outlet_id from orders where id = $1', [
        msg.orderId,
      ]);
      if (order && (order.user_id === user.id || order.outlet_id === user.outletId)) await client.join(room.order(msg.orderId));
    }
    return { ok: true };
  }

  @SubscribeMessage('unsubscribe')
  async unsubscribe(@ConnectedSocket() client: AuthedSocket, @MessageBody() msg: { outletId?: string; orderId?: string }) {
    if (msg.outletId && client.data.user?.outletId !== msg.outletId) await client.leave(room.outlet(msg.outletId));
    if (msg.orderId) await client.leave(room.order(msg.orderId));
    return { ok: true };
  }

  private route(e: RealtimeEvent): void {
    if (!this.server) return;
    const emit = (rooms: string[]) => this.server.to(rooms).emit(SOCKET_EVENT, e);
    switch (e.type) {
      case 'stock.changed':
      case 'slot.changed':
      case 'menu.published':
        return void emit([room.outlet(e.outletId)]);
      case 'order.updated':
        return void emit([room.order(e.order.id), room.outlet(e.order.outletId), room.user(e.order.userId)]);
      case 'order.eta':
        return void emit([room.order(e.orderId)]);
      case 'waitlist.freed':
      case 'payment.refunded':
        return void emit([room.user(e.userId)]);
    }
  }
}
