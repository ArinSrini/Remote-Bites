import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { CheckoutBody, DINER_ROLES } from '@remote-bites/contracts';
import { type AuthUser, body, CurrentUser } from '../../common/http.js';
import { Roles } from '../auth/auth.guard.js';
import { OrdersService } from './orders.service.js';

@Controller('orders')
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}

  @Roles(...DINER_ROLES)
  @Post('checkout')
  @HttpCode(200)
  checkout(@CurrentUser() user: AuthUser, @Body(body(CheckoutBody)) b: CheckoutBody) {
    return this.orders.checkout(user, b);
  }

  @Roles(...DINER_ROLES)
  @Get()
  mine(@CurrentUser() user: AuthUser) {
    return this.orders.listForUser(user.id);
  }

  @Get(':id')
  one(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.orders.getForUser(id, user);
  }

  /** Diner closed the payment sheet: the order is dropped, the cart comes back. */
  @Roles(...DINER_ROLES)
  @Post(':id/abandon')
  @HttpCode(200)
  abandon(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.orders.abandonPayment(id, user);
  }

  /** Diner cancels before the kitchen accepts. Refunded in full. */
  @Roles(...DINER_ROLES)
  @Post(':id/cancel')
  @HttpCode(200)
  cancel(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.orders.transition(id, 'CANCELLED', 'diner', user, 'Cancelled by diner');
  }
}
