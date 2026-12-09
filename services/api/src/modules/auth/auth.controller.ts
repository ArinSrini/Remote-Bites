import { Body, Controller, Get, HttpCode, Patch, Post } from '@nestjs/common';
import {
  GoogleSignInBody,
  RefreshBody,
  RequestOtpBody,
  UpdateProfileBody,
  VerifyOtpBody,
} from '@remote-bites/contracts';
import { type AuthUser, body, CurrentUser } from '../../common/http.js';
import { Public } from './auth.guard.js';
import { AuthService } from './auth.service.js';

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Post('otp/request')
  @HttpCode(200)
  request(@Body(body(RequestOtpBody)) b: RequestOtpBody) {
    return this.auth.requestOtp(b.email, b.venueSlug, b.inviteCode);
  }

  @Public()
  @Post('otp/verify')
  @HttpCode(200)
  verify(@Body(body(VerifyOtpBody)) b: VerifyOtpBody) {
    return this.auth.verifyOtp(b.email, b.code, b.venueSlug, b.name);
  }

  @Public()
  @Post('google')
  @HttpCode(200)
  google(@Body(body(GoogleSignInBody)) b: GoogleSignInBody) {
    return this.auth.google(b.idToken, b.venueSlug);
  }

  @Public()
  @Post('refresh')
  @HttpCode(200)
  refresh(@Body(body(RefreshBody)) b: RefreshBody) {
    return this.auth.refresh(b.refreshToken);
  }

  @Public()
  @Post('sign-out')
  @HttpCode(204)
  async signOut(@Body(body(RefreshBody)) b: RefreshBody) {
    await this.auth.signOut(b.refreshToken);
  }

  @Get('me')
  me(@CurrentUser() user: AuthUser) {
    return this.auth.me(user.id);
  }

  @Patch('me')
  update(@CurrentUser() user: AuthUser, @Body(body(UpdateProfileBody)) b: UpdateProfileBody) {
    return this.auth.updateProfile(user.id, b);
  }
}
