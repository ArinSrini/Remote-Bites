import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Role } from '@remote-bites/contracts';
import type { AuthedRequest } from '../../common/http.js';
import { TokenService } from './tokens.js';

export const ROLES_KEY = 'rb:roles';
export const PUBLIC_KEY = 'rb:public';

/** Restrict a route to some roles. */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);
/** Mark a route as reachable without signing in. */
export const Public = () => SetMetadata(PUBLIC_KEY, true);

/** Global guard: every route needs a valid access token unless marked @Public(). */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly tokens: TokenService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    if (ctx.getType() !== 'http') return true;
    const targets = [ctx.getHandler(), ctx.getClass()];
    const isPublic = this.reflector.getAllAndOverride<boolean>(PUBLIC_KEY, targets);
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();

    const header = req.headers.authorization ?? '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    const user = token ? await this.tokens.verifyAccess(token) : null;
    if (user) req.user = user;

    if (isPublic) return true;
    if (!user) throw new UnauthorizedException({ error: 'unauthenticated', message: 'Please sign in again.' });

    const roles = this.reflector.getAllAndOverride<Role[] | undefined>(ROLES_KEY, targets);
    if (roles && !roles.includes(user.role)) {
      throw new ForbiddenException({ error: 'forbidden', message: 'This account cannot do that.' });
    }
    return true;
  }
}
