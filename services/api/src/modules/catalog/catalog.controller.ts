import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { type AuthUser, CurrentUser } from '../../common/http.js';
import { Public } from '../auth/auth.guard.js';
import { CatalogService } from './catalog.service.js';

@Controller()
export class CatalogController {
  constructor(private readonly catalog: CatalogService) {}

  /** Brand families, so apps can show names and wordmarks for brands added after they shipped. */
  @Public()
  @Get('brands')
  brands() {
    return this.catalog.brands();
  }

  @Public()
  @Get('venues/:slug')
  venue(@Param('slug') slug: string) {
    return this.catalog.venue(slug);
  }

  @Get('home')
  home(@CurrentUser() user: AuthUser, @Query('from') from?: string) {
    return this.catalog.home(user.venueId, from || null);
  }

  @Get('outlets/:id')
  outlet(@Param('id', ParseUUIDPipe) id: string, @Query('from') from?: string) {
    return this.catalog.outletDetail(id, from || null);
  }

  /** Several dishes by id (a diner's favourites), in the order asked for. Gone or archived ones are skipped. */
  @Get('items')
  many(@CurrentUser() user: AuthUser, @Query('ids') ids = '') {
    const list = [...new Set(ids.split(',').map((s) => s.trim()))].filter((s) => /^[0-9a-f-]{36}$/i.test(s)).slice(0, 40);
    return list.length ? this.catalog.many(user.venueId, list) : [];
  }

  @Get('items/:id')
  item(@Param('id', ParseUUIDPipe) id: string) {
    return this.catalog.item(id);
  }

  @Get('search')
  search(@CurrentUser() user: AuthUser, @Query('q') q = '') {
    return q.trim().length < 2 ? [] : this.catalog.search(user.venueId, q);
  }
}
