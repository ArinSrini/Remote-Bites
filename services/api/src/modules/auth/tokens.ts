import { createHash, randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { jwtVerify, SignJWT } from 'jose';
import type { Role } from '@remote-bites/contracts';
import { CONFIG, type Config } from '../../config.js';
import type { AuthUser } from '../../common/http.js';

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  accessExpiresAt: string;
}

export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

/** Short-lived JWT access tokens; refresh tokens are random, stored hashed, and rotated on use. */
@Injectable()
export class TokenService {
  private readonly key: Uint8Array;

  constructor(@Inject(CONFIG) private readonly config: Config) {
    this.key = new TextEncoder().encode(config.JWT_SECRET);
  }

  async signAccess(user: AuthUser): Promise<{ token: string; expiresAt: Date }> {
    const expiresAt = new Date(Date.now() + this.config.ACCESS_TTL_SECONDS * 1000);
    const token = await new SignJWT({ role: user.role, venue: user.venueId, outlet: user.outletId })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(user.id)
      .setIssuedAt()
      .setIssuer('remote-bites')
      .setExpirationTime(Math.floor(expiresAt.getTime() / 1000))
      .sign(this.key);
    return { token, expiresAt };
  }

  async verifyAccess(token: string): Promise<AuthUser | null> {
    try {
      const { payload } = await jwtVerify(token, this.key, { issuer: 'remote-bites' });
      if (!payload.sub) return null;
      return {
        id: payload.sub,
        role: payload.role as Role,
        venueId: String(payload.venue),
        outletId: (payload.outlet as string | null) ?? null,
      };
    } catch {
      return null;
    }
  }

  newRefreshToken(): { token: string; hash: string } {
    const token = randomBytes(48).toString('base64url');
    return { token, hash: sha256(token) };
  }
}
