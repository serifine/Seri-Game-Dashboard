// Works out who each request comes from, for every route unless it's @Public():
//   admin  - only on a copy started with ENABLE_ADMIN=true, and never for
//            requests that came through Cloudflare
//   friend - has a valid share key (in ?key= or the cookie it sets)
//   anyone else gets a plain 404, as if nothing were here.
import {
  type CanActivate,
  type ExecutionContext,
  Injectable,
  Logger,
} from '@nestjs/common'
import { Reflector } from '@nestjs/core'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { config } from '@/config'
import { IS_PUBLIC } from '@/decorators/public.decorator'
import { RedirectException } from '@/filters/redirect.filter'
import { cameThroughCloudflare, clientIp } from '@/helpers/cloudflare'
import { fail } from '@/helpers/http'
import { DatabaseService } from '@/providers/database-service'
import type { Access } from '@/types/access'

export const COOKIE = 'seri_key'

@Injectable()
export class AccessGuard implements CanActivate {
  private readonly logger = new Logger(AccessGuard.name)

  constructor(
    private readonly reflector: Reflector,
    private readonly db: DatabaseService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    if (
      this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [
        ctx.getHandler(),
        ctx.getClass(),
      ])
    )
      return true

    const http = ctx.switchToHttp()
    const req = http.getRequest<FastifyRequest>()
    const reply = http.getResponse<FastifyReply>()

    const access = await this.resolve(req)
    if (!access) {
      // One line per refused request, so you can see in `docker compose logs` why.
      this.logger.log(
        `Refused ${req.method} ${req.url.split('?')[0]} from ${clientIp(req)}${cameThroughCloudflare(req) ? ' (via Cloudflare)' : ''}`,
      )
      fail(404, 'Not found')
    }
    req.access = access

    // A friend arrived via ?key=: remember the key in a cookie, then drop it
    // from the address bar so it isn't copied around by accident.
    const fromQuery = this.queryKey(req)
    if (access.role === 'friend' && fromQuery && req.method === 'GET') {
      const url = new URL(req.url, 'http://x')
      url.searchParams.delete('key')
      reply.setCookie(COOKIE, access.key, {
        path: '/',
        httpOnly: true,
        sameSite: 'lax',
        maxAge: 60 * 60 * 24 * 90,
        // Through Cloudflare the browser is on https, even though cloudflared talks to us over http.
        secure: cameThroughCloudflare(req) || req.protocol === 'https',
      })
      throw new RedirectException(url.pathname + url.search)
    }
    return true
  }

  private queryKey(req: FastifyRequest): string | null {
    const key = (req.query as Record<string, unknown> | undefined)?.key
    return typeof key === 'string' ? key : null
  }

  private async resolve(req: FastifyRequest): Promise<Access | null> {
    // A copy run with ENABLE_ADMIN is yours. The Cloudflare check is a safety
    // net in case a tunnel is ever pointed at it by mistake.
    if (config.enableAdmin && !cameThroughCloudflare(req))
      return { role: 'admin' }
    const key = this.queryKey(req) ?? req.cookies[COOKIE]
    if (key && (await this.db.findActiveLink(key)))
      return { role: 'friend', key }
    return null
  }
}
