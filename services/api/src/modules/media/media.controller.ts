import {
  BadRequestException,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { type AuthUser, CurrentUser } from '../../common/http.js';
import { Roles } from '../auth/auth.guard.js';
import { OutletScope } from '../studio/scope.js';
import { MediaService, type MediaPurpose } from './media.service.js';

const PURPOSES: MediaPurpose[] = ['dish', 'outlet', 'brand'];

/** Photo uploads from the kitchen app. Dish photos get their background removed. */
@Roles('merchant', 'admin')
@Controller('media')
export class MediaController {
  constructor(
    private readonly media: MediaService,
    private readonly scope: OutletScope,
  ) {}

  @Post()
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 15 * 1024 * 1024, files: 1 } }))
  async upload(
    @CurrentUser() user: AuthUser,
    @UploadedFile() file: { buffer: Buffer; originalname: string; mimetype: string } | undefined,
    @Query('purpose') purpose = 'dish',
    @Query('cutout') cutout = 'true',
    @Query('outlet') outlet?: string,
  ) {
    if (!file) throw new BadRequestException({ error: 'no_file', message: 'Choose a photo to upload.' });
    if (!PURPOSES.includes(purpose as MediaPurpose)) throw new BadRequestException({ error: 'bad_purpose', message: 'Unknown photo type.' });
    if (purpose === 'brand' && user.role !== 'admin') throw new BadRequestException({ error: 'forbidden', message: 'Only admins manage brands.' });
    const outletId = purpose === 'brand' ? null : await this.scope.resolve(user, outlet);
    return this.media.upload({
      buffer: file.buffer,
      purpose: purpose as MediaPurpose,
      cutout: cutout !== 'false' && purpose === 'dish',
      user,
      outletId,
    });
  }

  @Get(':id')
  get(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.media.get(id, user.venueId);
  }
}
