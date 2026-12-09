import {
  BadRequestException,
  createParamDecorator,
  type ExecutionContext,
  Injectable,
  type PipeTransform,
} from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import type { Role } from '@remote-bites/contracts';

/** Validates a request body against a shared zod schema from @remote-bites/contracts. */
@Injectable()
export class ZodPipe<T extends z.ZodType> implements PipeTransform<unknown, z.infer<T>> {
  constructor(private readonly schema: T) {}

  transform(value: unknown): z.infer<T> {
    const parsed = this.schema.safeParse(value ?? {});
    if (!parsed.success) {
      throw new BadRequestException({
        error: 'validation_failed',
        message: 'Some fields need another look.',
        issues: parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      });
    }
    return parsed.data;
  }
}

export const body = <T extends z.ZodType>(schema: T) => new ZodPipe(schema);

export interface AuthUser {
  id: string;
  role: Role;
  venueId: string;
  outletId: string | null;
}

export interface AuthedRequest extends Request {
  user?: AuthUser;
  rawBody?: Buffer;
}

export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthUser => {
  const req = ctx.switchToHttp().getRequest<AuthedRequest>();
  return req.user!;
});

/** Problem-style error bodies the apps can show as-is. */
export function problem(error: string, message: string, extra: Record<string, unknown> = {}) {
  return { error, message, ...extra };
}
