import { randomInt } from 'node:crypto';
import {
  ForbiddenException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { OAuth2Client } from 'google-auth-library';
import type { Redis } from 'ioredis';
import nodemailer from 'nodemailer';
import type { Role, UserProfile } from '@remote-bites/contracts';
import { CONFIG, type Config } from '../../config.js';
import { DB, type Db } from '../../infra/db.js';
import { REDIS } from '../../infra/infra.module.js';
import { sha256, TokenService, type TokenPair } from './tokens.js';

interface UserRow {
  id: string;
  venue_id: string;
  email: string;
  name: string;
  role: Role;
  home_node_id: string | null;
  outlet_id: string | null;
  disabled_at?: Date | null;
  [key: string]: unknown;
}

const OTP_TTL_SECONDS = 10 * 60;
const MAX_OTP_SENDS = 5;
const MAX_OTP_ATTEMPTS = 5;

export function toProfile(u: UserRow): UserProfile {
  return {
    id: u.id,
    email: u.email,
    name: u.name,
    role: u.role,
    venueId: u.venue_id,
    homeNodeId: u.home_node_id,
    outletId: u.outlet_id,
  };
}

/**
 * Sign-in by membership.
 *
 * A venue (a campus, later an office or an airport) lists email domains and the
 * role each grants. Signing in proves you own an inbox on one of them:
 *   @vitstudent.ac.in -> student, @vit.ac.in -> faculty, an alumni domain -> alumni.
 * Anyone else needs an invite code. Pre-provisioned accounts (merchants) keep
 * the role they were given.
 */
@Injectable()
export class AuthService {
  private readonly log = new Logger('Auth');
  private readonly mailer;
  private readonly googleClient: OAuth2Client;

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(CONFIG) private readonly config: Config,
    private readonly tokens: TokenService,
  ) {
    this.mailer = nodemailer.createTransport({ host: config.SMTP_HOST, port: config.SMTP_PORT, secure: false });
    this.googleClient = new OAuth2Client();
  }

  private async venueBySlug(slug: string) {
    const venue = await this.db.one<{ id: string; name: string }>('select id, name from venues where slug = $1', [slug]);
    if (!venue) throw new NotFoundException({ error: 'unknown_venue', message: 'That campus is not on Remote Bites yet.' });
    return venue;
  }

  /** Work out what role an email would get at a venue, or why it can't sign in. */
  async resolveRole(venueId: string, email: string, inviteCode?: string): Promise<Role> {
    const existing = await this.db.one<UserRow>('select * from users where email = $1', [email]);
    if (existing) {
      if (existing.venue_id !== venueId) {
        throw new ForbiddenException({ error: 'other_venue', message: 'This email belongs to another campus.' });
      }
      if (existing.disabled_at) {
        throw new ForbiddenException({ error: 'account_disabled', message: 'This account no longer has access. Ask your campus admin.' });
      }
      return existing.role;
    }
    const domain = email.split('@')[1] ?? '';
    const rule = await this.db.one<{ role: Role }>(
      'select role from venue_domain_rules where venue_id = $1 and domain = $2',
      [venueId, domain],
    );
    if (rule) return rule.role;
    if (inviteCode) {
      const invite = await this.db.one<{ role: Role }>(
        `update invite_codes set uses_left = uses_left - 1
          where code = $1 and venue_id = $2 and uses_left > 0 returning role`,
        [inviteCode.toUpperCase(), venueId],
      );
      if (invite) {
        await this.redis.set(`invite-ok:${email}`, invite.role, 'EX', OTP_TTL_SECONDS);
        return invite.role;
      }
    }
    const invited = await this.redis.get(`invite-ok:${email}`);
    if (invited) return invited as Role;
    throw new ForbiddenException({
      error: 'domain_not_allowed',
      message: 'Use your college email, or ask for a guest invite code.',
    });
  }

  async requestOtp(email: string, venueSlug: string, inviteCode?: string): Promise<{ sent: true; role: Role; devCode?: string }> {
    const venue = await this.venueBySlug(venueSlug);
    const role = await this.resolveRole(venue.id, email, inviteCode);

    const sends = await this.redis.incr(`otp-sends:${email}`);
    if (sends === 1) await this.redis.expire(`otp-sends:${email}`, 15 * 60);
    if (sends > MAX_OTP_SENDS) {
      throw new HttpException({ error: 'slow_down', message: 'Too many codes. Try again in 15 minutes.' }, HttpStatus.TOO_MANY_REQUESTS);
    }

    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    await this.redis.set(`otp:${email}`, sha256(`${email}:${code}`), 'EX', OTP_TTL_SECONDS);
    await this.redis.del(`otp-tries:${email}`);

    try {
      await this.mailer.sendMail({
        from: this.config.MAIL_FROM,
        to: email,
        subject: `${code} is your Remote Bites code`,
        text: `Your Remote Bites sign-in code is ${code}. It expires in 10 minutes.`,
        html: `<div style="font-family:system-ui;background:#0A0B10;color:#F2F4FA;padding:32px;border-radius:24px">
          <p style="color:#9097AD;margin:0 0 8px">Your sign-in code for ${venue.name}</p>
          <p style="font-size:40px;letter-spacing:10px;font-weight:800;color:#FFC20E;margin:0">${code}</p>
          <p style="color:#9097AD">It expires in 10 minutes. If you didn't ask for it, ignore this email.</p></div>`,
      });
    } catch (err) {
      this.log.warn(`Mail not sent to ${email} (${(err as Error).message}). Code: ${code}`);
    }

    return { sent: true, role, ...(this.config.DEV_EXPOSE_OTP ? { devCode: code } : {}) };
  }

  async verifyOtp(email: string, code: string, venueSlug: string, name?: string): Promise<{ user: UserProfile; tokens: TokenPair }> {
    const tries = await this.redis.incr(`otp-tries:${email}`);
    if (tries === 1) await this.redis.expire(`otp-tries:${email}`, OTP_TTL_SECONDS);
    if (tries > MAX_OTP_ATTEMPTS) {
      throw new HttpException({ error: 'slow_down', message: 'Too many attempts. Request a new code.' }, HttpStatus.TOO_MANY_REQUESTS);
    }
    const stored = await this.redis.get(`otp:${email}`);
    if (!stored || stored !== sha256(`${email}:${code}`)) {
      throw new UnauthorizedException({ error: 'bad_code', message: "That code didn't match. Check the latest email." });
    }
    await this.redis.del(`otp:${email}`, `otp-tries:${email}`);

    const venue = await this.venueBySlug(venueSlug);
    const user = await this.upsertUser(venue.id, email, name);
    return { user: toProfile(user), tokens: await this.issue(user) };
  }

  async google(idToken: string, venueSlug: string): Promise<{ user: UserProfile; tokens: TokenPair }> {
    const audiences = this.config.GOOGLE_CLIENT_IDS.split(',').map((s) => s.trim()).filter(Boolean);
    if (audiences.length === 0) {
      throw new ForbiddenException({ error: 'google_disabled', message: 'Google sign-in is not configured.' });
    }
    const ticket = await this.googleClient.verifyIdToken({ idToken, audience: audiences });
    const payload = ticket.getPayload();
    if (!payload?.email || !payload.email_verified) {
      throw new UnauthorizedException({ error: 'google_unverified', message: 'Google did not confirm that email.' });
    }
    const venue = await this.venueBySlug(venueSlug);
    const user = await this.upsertUser(venue.id, payload.email.toLowerCase(), payload.name);
    return { user: toProfile(user), tokens: await this.issue(user) };
  }

  private async upsertUser(venueId: string, email: string, name?: string): Promise<UserRow> {
    const role = await this.resolveRole(venueId, email);
    const fallbackName = email.split('@')[0]!.replace(/[._\d]+/g, ' ').trim().replace(/\b\w/g, (c) => c.toUpperCase());
    const user = await this.db.one<UserRow>(
      `insert into users (venue_id, email, name, role) values ($1, $2, $3, $4)
       on conflict (email) do update set name = case when users.name = '' then excluded.name else users.name end
       returning *`,
      [venueId, email, name?.trim() || fallbackName, role],
    );
    await this.redis.del(`invite-ok:${email}`);
    return user!;
  }

  private async issue(user: UserRow): Promise<TokenPair> {
    const authUser = { id: user.id, role: user.role, venueId: user.venue_id, outletId: user.outlet_id };
    const access = await this.tokens.signAccess(authUser);
    const refresh = this.tokens.newRefreshToken();
    await this.db.query(
      `insert into sessions (user_id, refresh_hash, expires_at) values ($1, $2, now() + make_interval(days => $3))`,
      [user.id, refresh.hash, this.config.REFRESH_TTL_DAYS],
    );
    return { accessToken: access.token, refreshToken: refresh.token, accessExpiresAt: access.expiresAt.toISOString() };
  }

  /** Rotate: the old refresh token is revoked the moment it is used. Reuse of a revoked token kills every session. */
  async refresh(refreshToken: string): Promise<{ user: UserProfile; tokens: TokenPair }> {
    const hash = sha256(refreshToken);
    const session = await this.db.one<{ id: string; user_id: string; revoked_at: string | null; expires_at: Date }>(
      'select id, user_id, revoked_at, expires_at from sessions where refresh_hash = $1',
      [hash],
    );
    if (!session || new Date(session.expires_at) < new Date()) {
      throw new UnauthorizedException({ error: 'session_expired', message: 'Please sign in again.' });
    }
    if (session.revoked_at) {
      await this.db.query('update sessions set revoked_at = now() where user_id = $1 and revoked_at is null', [session.user_id]);
      throw new UnauthorizedException({ error: 'session_reused', message: 'Please sign in again.' });
    }
    await this.db.query('update sessions set revoked_at = now() where id = $1', [session.id]);
    const user = await this.db.one<UserRow>('select * from users where id = $1', [session.user_id]);
    if (!user || user.disabled_at) throw new UnauthorizedException({ error: 'session_expired', message: 'Please sign in again.' });
    return { user: toProfile(user), tokens: await this.issue(user) };
  }

  async signOut(refreshToken: string): Promise<void> {
    await this.db.query('update sessions set revoked_at = now() where refresh_hash = $1', [sha256(refreshToken)]);
  }

  async me(userId: string): Promise<UserProfile> {
    const user = await this.db.one<UserRow>('select * from users where id = $1', [userId]);
    if (!user) throw new NotFoundException();
    return toProfile(user);
  }

  async updateProfile(userId: string, patch: { name?: string; homeNodeId?: string | null }): Promise<UserProfile> {
    const user = await this.db.one<UserRow>(
      `update users set
         name = coalesce($2, name),
         home_node_id = case when $3::boolean then $4 else home_node_id end
       where id = $1 returning *`,
      [userId, patch.name ?? null, patch.homeNodeId !== undefined, patch.homeNodeId ?? null],
    );
    return toProfile(user!);
  }
}
