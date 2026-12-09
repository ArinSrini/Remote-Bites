import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import { BrandBody, CreateOutletBody, DomainRuleBody, PlaceBody, UpdateOutletBody } from '@remote-bites/contracts';
import { z } from 'zod';
import { type AuthUser, body, CurrentUser } from '../../common/http.js';
import { Roles } from '../auth/auth.guard.js';
import { AuditService } from '../studio/audit.service.js';
import { AdminService } from './admin.service.js';

const PlacePatch = PlaceBody.pick({ label: true, kind: true, x: true, y: true }).partial();
const LinkBody = z.object({ a: z.string().min(1), b: z.string().min(1), walkSeconds: z.number().int().min(10).max(3600).optional() });
const BrandPatch = BrandBody.omit({ slug: true });

/** Campus admin. Restaurants, the campus map, brands, sign-in rules, activity. */
@Roles('admin')
@Controller('admin')
export class AdminController {
  constructor(
    private readonly admin: AdminService,
    private readonly audit: AuditService,
  ) {}

  @Get('overview')
  overview(@CurrentUser() u: AuthUser) {
    return this.admin.overview(u);
  }

  @Post('outlets')
  createOutlet(@CurrentUser() u: AuthUser, @Body(body(CreateOutletBody)) b: CreateOutletBody) {
    return this.admin.createOutlet(u, b);
  }

  @Patch('outlets/:id')
  updateOutlet(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body(body(UpdateOutletBody)) b: UpdateOutletBody) {
    return this.admin.updateOutlet(u, id, b);
  }

  @Get('places')
  places(@CurrentUser() u: AuthUser) {
    return this.admin.places(u);
  }

  @Get('places/suggest')
  suggest(@CurrentUser() u: AuthUser) {
    return this.admin.suggest(u);
  }

  @Post('places')
  addPlace(@CurrentUser() u: AuthUser, @Body(body(PlaceBody)) b: PlaceBody) {
    return this.admin.addPlace(u, b);
  }

  @Patch('places/:id')
  updatePlace(@CurrentUser() u: AuthUser, @Param('id') id: string, @Body(body(PlacePatch)) b: z.infer<typeof PlacePatch>) {
    return this.admin.updatePlace(u, id, b);
  }

  @Delete('places/:id')
  removePlace(@CurrentUser() u: AuthUser, @Param('id') id: string) {
    return this.admin.removePlace(u, id);
  }

  @Put('paths')
  link(@CurrentUser() u: AuthUser, @Body(body(LinkBody)) b: z.infer<typeof LinkBody>) {
    return this.admin.link(u, b.a, b.b, b.walkSeconds);
  }

  @Delete('paths')
  unlink(@CurrentUser() u: AuthUser, @Query('a') a: string, @Query('b') b: string) {
    return this.admin.unlink(u, a, b);
  }

  @Get('brands')
  brands() {
    return this.admin.brands();
  }

  @Post('brands')
  addBrand(@CurrentUser() u: AuthUser, @Body(body(BrandBody)) b: BrandBody) {
    return this.admin.addBrand(u, b);
  }

  @Put('brands/:slug')
  updateBrand(@CurrentUser() u: AuthUser, @Param('slug') slug: string, @Body(body(BrandPatch)) b: z.infer<typeof BrandPatch>) {
    return this.admin.updateBrand(u, slug, b);
  }

  @Get('rules')
  rules(@CurrentUser() u: AuthUser) {
    return this.admin.rules(u);
  }

  @Post('rules')
  addRule(@CurrentUser() u: AuthUser, @Body(body(DomainRuleBody)) b: DomainRuleBody) {
    return this.admin.addRule(u, b);
  }

  @Delete('rules/:id')
  removeRule(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.admin.removeRule(u, id);
  }

  @Get('activity')
  activity(@CurrentUser() u: AuthUser, @Query('limit') limit = '60') {
    return this.audit.list(u.venueId, null, Number(limit) || 60);
  }
}
