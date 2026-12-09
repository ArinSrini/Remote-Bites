import { Body, Controller, Delete, Get, HttpCode, Param, ParseIntPipe, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import {
  CategoryBody,
  ClosureBody,
  HoursBody,
  ItemBody,
  ModifierGroupBody,
  OutletSettingsBody,
  PublishBody,
  ReorderBody,
  StaffInviteBody,
} from '@remote-bites/contracts';
import { z } from 'zod';
import { type AuthUser, body, CurrentUser } from '../../common/http.js';
import { Roles } from '../auth/auth.guard.js';
import { AuditService } from './audit.service.js';
import { MenuService } from './menu.service.js';
import { OutletService } from './outlet.service.js';
import { OutletScope } from './scope.js';

const ItemReorderBody = ReorderBody.extend({ categoryId: z.string().uuid().nullable() });
const OpenBody = z.object({ open: z.boolean() });

/**
 * The kitchen's back office: menu studio, outlet settings, staff and numbers.
 * Staff manage their own counter. Admins can open any counter with ?outlet=<id>.
 */
@Roles('merchant', 'admin')
@Controller('studio')
export class StudioController {
  constructor(
    private readonly scope: OutletScope,
    private readonly menu: MenuService,
    private readonly outlets: OutletService,
    private readonly audit: AuditService,
  ) {}

  // ── Menu ──────────────────────────────────────────────────────────────────

  @Get('menu')
  async draft(@CurrentUser() u: AuthUser, @Query('outlet') outlet?: string) {
    return this.menu.view(await this.scope.resolve(u, outlet));
  }

  @Post('menu/categories')
  async addCategory(@CurrentUser() u: AuthUser, @Body(body(CategoryBody)) b: CategoryBody, @Query('outlet') outlet?: string) {
    return this.menu.addCategory(u, await this.scope.resolve(u, outlet), b);
  }

  @Put('menu/categories/:id')
  async updateCategory(
    @CurrentUser() u: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(body(CategoryBody)) b: CategoryBody,
    @Query('outlet') outlet?: string,
  ) {
    return this.menu.updateCategory(u, await this.scope.resolve(u, outlet), id, b);
  }

  @Delete('menu/categories/:id')
  async removeCategory(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Query('outlet') outlet?: string) {
    return this.menu.removeCategory(u, await this.scope.resolve(u, outlet), id);
  }

  @Post('menu/categories/reorder')
  @HttpCode(200)
  async reorderCategories(@CurrentUser() u: AuthUser, @Body(body(ReorderBody)) b: ReorderBody, @Query('outlet') outlet?: string) {
    return this.menu.reorderCategories(u, await this.scope.resolve(u, outlet), b.ids);
  }

  @Post('menu/items')
  async addItem(@CurrentUser() u: AuthUser, @Body(body(ItemBody)) b: ItemBody, @Query('outlet') outlet?: string) {
    return this.menu.addItem(u, await this.scope.resolve(u, outlet), b);
  }

  @Put('menu/items/:id')
  async updateItem(
    @CurrentUser() u: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(body(ItemBody)) b: ItemBody,
    @Query('outlet') outlet?: string,
  ) {
    return this.menu.updateItem(u, await this.scope.resolve(u, outlet), id, b);
  }

  @Delete('menu/items/:id')
  async removeItem(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Query('outlet') outlet?: string) {
    return this.menu.removeItem(u, await this.scope.resolve(u, outlet), id);
  }

  @Post('menu/items/reorder')
  @HttpCode(200)
  async reorderItems(
    @CurrentUser() u: AuthUser,
    @Body(body(ItemReorderBody)) b: z.infer<typeof ItemReorderBody>,
    @Query('outlet') outlet?: string,
  ) {
    return this.menu.reorderItems(u, await this.scope.resolve(u, outlet), b.categoryId, b.ids);
  }

  @Post('menu/groups')
  async addGroup(@CurrentUser() u: AuthUser, @Body(body(ModifierGroupBody)) b: ModifierGroupBody, @Query('outlet') outlet?: string) {
    return this.menu.addGroup(u, await this.scope.resolve(u, outlet), b);
  }

  @Put('menu/groups/:id')
  async updateGroup(
    @CurrentUser() u: AuthUser,
    @Param('id') id: string,
    @Body(body(ModifierGroupBody)) b: ModifierGroupBody,
    @Query('outlet') outlet?: string,
  ) {
    return this.menu.updateGroup(u, await this.scope.resolve(u, outlet), id, b);
  }

  @Delete('menu/groups/:id')
  async removeGroup(@CurrentUser() u: AuthUser, @Param('id') id: string, @Query('outlet') outlet?: string) {
    return this.menu.removeGroup(u, await this.scope.resolve(u, outlet), id);
  }

  @Delete('menu/draft')
  async discard(@CurrentUser() u: AuthUser, @Query('outlet') outlet?: string) {
    return this.menu.discard(u, await this.scope.resolve(u, outlet));
  }

  @Post('menu/publish')
  @HttpCode(200)
  async publish(@CurrentUser() u: AuthUser, @Body(body(PublishBody)) b: PublishBody, @Query('outlet') outlet?: string) {
    return this.menu.publish(u, await this.scope.resolve(u, outlet), b.note);
  }

  @Get('menu/versions')
  async versions(@CurrentUser() u: AuthUser, @Query('outlet') outlet?: string) {
    return this.menu.history(await this.scope.resolve(u, outlet));
  }

  @Get('menu/versions/:number')
  async version(@CurrentUser() u: AuthUser, @Param('number', ParseIntPipe) n: number, @Query('outlet') outlet?: string) {
    return this.menu.version(await this.scope.resolve(u, outlet), n);
  }

  @Post('menu/versions/:number/rollback')
  @HttpCode(200)
  async rollback(@CurrentUser() u: AuthUser, @Param('number', ParseIntPipe) n: number, @Query('outlet') outlet?: string) {
    return this.menu.rollback(u, await this.scope.resolve(u, outlet), n);
  }

  // ── Outlet ────────────────────────────────────────────────────────────────

  @Get('outlet')
  async outlet(@CurrentUser() u: AuthUser, @Query('outlet') outlet?: string) {
    return this.outlets.detail(await this.scope.resolve(u, outlet));
  }

  @Patch('outlet')
  async updateOutlet(@CurrentUser() u: AuthUser, @Body(body(OutletSettingsBody)) b: OutletSettingsBody, @Query('outlet') outlet?: string) {
    return this.outlets.update(u, await this.scope.resolve(u, outlet), b);
  }

  @Post('outlet/open')
  @HttpCode(200)
  async setOpen(@CurrentUser() u: AuthUser, @Body(body(OpenBody)) b: z.infer<typeof OpenBody>, @Query('outlet') outlet?: string) {
    return this.outlets.setOpen(u, await this.scope.resolve(u, outlet), b.open);
  }

  @Put('outlet/hours')
  async hours(@CurrentUser() u: AuthUser, @Body(body(HoursBody)) b: HoursBody, @Query('outlet') outlet?: string) {
    return this.outlets.setHours(u, await this.scope.resolve(u, outlet), b);
  }

  @Post('outlet/closures')
  async addClosure(@CurrentUser() u: AuthUser, @Body(body(ClosureBody)) b: ClosureBody, @Query('outlet') outlet?: string) {
    return this.outlets.addClosure(u, await this.scope.resolve(u, outlet), b);
  }

  @Delete('outlet/closures/:id')
  async removeClosure(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Query('outlet') outlet?: string) {
    return this.outlets.removeClosure(u, await this.scope.resolve(u, outlet), id);
  }

  @Get('staff')
  async staff(@CurrentUser() u: AuthUser, @Query('outlet') outlet?: string) {
    return this.outlets.staff(await this.scope.resolve(u, outlet));
  }

  @Post('staff')
  async invite(@CurrentUser() u: AuthUser, @Body(body(StaffInviteBody)) b: StaffInviteBody, @Query('outlet') outlet?: string) {
    return this.outlets.invite(u, await this.scope.resolve(u, outlet), b);
  }

  @Delete('staff/:id')
  async removeStaff(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Query('outlet') outlet?: string) {
    return this.outlets.removeStaff(u, await this.scope.resolve(u, outlet), id);
  }

  @Get('insights')
  async insights(@CurrentUser() u: AuthUser, @Query('range') range = 'today', @Query('outlet') outlet?: string) {
    return this.outlets.insights(await this.scope.resolve(u, outlet), range === '7d' ? '7d' : 'today');
  }

  @Get('activity')
  async activity(@CurrentUser() u: AuthUser, @Query('outlet') outlet?: string) {
    return this.audit.list(u.venueId, await this.scope.resolve(u, outlet), 50);
  }
}
