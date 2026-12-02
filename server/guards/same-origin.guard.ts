import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common'
import type { FastifyRequest } from 'fastify'
import { fail } from '@/helpers/http'

/**
 * Admin rights come from ENABLE_ADMIN, not a login, so a page you visit
 * elsewhere could try to send requests to your admin copy. Anything that
 * changes something must come from our own pages.
 */
@Injectable()
export class SameOriginGuard implements CanActivate {
  canActivate(ctx: ExecutionContext): boolean {
    const req = ctx.switchToHttp().getRequest<FastifyRequest>()
    if (req.method === 'GET' || req.method === 'HEAD') return true
    if (!isSameOrigin(req)) fail(403, 'Cross-site request blocked')
    return true
  }
}

/**
 * True when a request came from one of our own pages. Origin is checked
 * first; some browsers send "Origin: null" (privacy settings, extensions), so
 * we then fall back to Sec-Fetch-Site, which pages can't forge.
 */
function isSameOrigin(req: FastifyRequest): boolean {
  const origin = req.headers.origin
  if (origin && origin !== 'null') {
    try {
      return new URL(origin).host === req.headers.host
    } catch {
      return false
    }
  }
  return req.headers['sec-fetch-site'] === 'same-origin'
}
