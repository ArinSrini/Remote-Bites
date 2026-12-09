import { Body, Controller, Delete, Get, HttpCode, Post, Query } from '@nestjs/common';
import { AddToCartBody, DINER_ROLES, RemoveFromCartBody, WaitlistBody } from '@remote-bites/contracts';
import { type AuthUser, body, CurrentUser } from '../../common/http.js';
import { Roles } from '../auth/auth.guard.js';
import { InventoryService } from '../inventory/inventory.service.js';
import { CartService } from './cart.service.js';

@Controller()
@Roles(...DINER_ROLES)
export class CartController {
  constructor(
    private readonly cart: CartService,
    private readonly inventory: InventoryService,
  ) {}

  @Get('cart')
  async get(@CurrentUser() user: AuthUser) {
    return { cart: await this.cart.view(user.id) };
  }

  @Post('cart/items')
  @HttpCode(200)
  add(@CurrentUser() user: AuthUser, @Body(body(AddToCartBody)) b: AddToCartBody) {
    return this.cart.add(user, b);
  }

  @Post('cart/items/remove')
  @HttpCode(200)
  remove(@CurrentUser() user: AuthUser, @Body(body(RemoveFromCartBody)) b: RemoveFromCartBody) {
    return this.cart.remove(user, b);
  }

  @Delete('cart')
  clear(@CurrentUser() user: AuthUser) {
    return this.cart.clear(user);
  }

  @Post('cart/heartbeat')
  @HttpCode(200)
  heartbeat(@CurrentUser() user: AuthUser) {
    return this.cart.heartbeat(user);
  }

  @Get('cart/quote')
  quote(@CurrentUser() user: AuthUser, @Query('from') from?: string, @Query('slot') slot?: string) {
    return this.cart.quote(user, from || null, slot || null);
  }

  @Post('waitlist')
  @HttpCode(200)
  async join(@CurrentUser() user: AuthUser, @Body(body(WaitlistBody)) b: WaitlistBody) {
    return { position: await this.inventory.joinWaitlist(b.itemId, user.id) };
  }

  @Post('waitlist/leave')
  @HttpCode(204)
  async leave(@CurrentUser() user: AuthUser, @Body(body(WaitlistBody)) b: WaitlistBody) {
    await this.inventory.leaveWaitlist(b.itemId, user.id);
  }
}
