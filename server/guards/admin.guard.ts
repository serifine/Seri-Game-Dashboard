import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common'
import type { FastifyRequest } from 'fastify'
import { config } from '@/config'
import { fail } from '@/helpers/http'

/**
 * Admin routes don't exist as far as anyone else can tell: a 404 for friends,
 * and for everyone when ENABLE_ADMIN is off. Use it through @AdminOnly().
 */
@Injectable()
export class AdminGuard implements CanActivate {
  canActivate(ctx: ExecutionContext): boolean {
    const req = ctx.switchToHttp().getRequest<FastifyRequest>()
    if (!config.enableAdmin || req.access?.role !== 'admin')
      fail(404, 'Not found')
    return true
  }
}
