// Fastify hooks for every response, including ones Nest never sees (Vite's
// dev server and the built /assets files): security headers and a log line.
// Who may make a request is decided by the guards in guards/.
import { Logger } from '@nestjs/common'
import type { FastifyInstance } from 'fastify'
import { config } from '@/config'
import { clientIp } from '@/helpers/cloudflare'
import { safePath } from '@/helpers/redact'

const logger = new Logger('HTTP')

const CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self'",
  "connect-src 'self'", // the page's JSON requests
  "form-action 'self'",
  "frame-ancestors 'none'",
  "base-uri 'none'",
].join('; ')

export function installResponseHooks(app: FastifyInstance) {
  // Set by AccessGuard. Declared up front so Fastify keeps every request the same shape.
  app.decorateRequest('access', null as never)

  app.addHook('onSend', async (req, reply, payload) => {
    if (config.production) reply.header('content-security-policy', CSP)
    // Never send our URLs (which can hold share keys) to other sites. Not
    // "no-referrer": that makes browsers send "Origin: null" on our own requests.
    reply.header('referrer-policy', 'same-origin')
    reply.header('x-content-type-options', 'nosniff')
    reply.header('x-frame-options', 'DENY')
    if (!reply.hasHeader('cache-control'))
      reply.header('cache-control', 'no-store')
    return payload
  })

  app.addHook('onResponse', async (req, reply) => {
    const path = req.url.split('?')[0]
    // Health checks every 30s, and browsers' and bots' automatic /.well-known/
    // probes, would drown everything else out.
    if (path === '/healthz' || path.startsWith('/.well-known/')) return
    if (isClientFile(path)) {
      clientFiles.add(clientIp(req), reply.elapsedTime, reply.statusCode)
      return
    }
    const line = `${req.method} ${safePath(new URL(req.url, 'http://x'))} -> ${reply.statusCode} in ${reply.elapsedTime.toFixed(2)}ms (${req.access?.role ?? 'no access'})`
    if (reply.statusCode >= 500) logger.error(line)
    else logger.log(line)
  })
}

/**
 * The Vue app's own files: the built /assets/ in production, and the modules
 * Vite's dev server hands out one by one in development.
 */
function isClientFile(path: string): boolean {
  return (
    path.startsWith('/assets/') ||
    path.startsWith('/@') || // /@vite/client, /@id/…, /@fs/…
    path.startsWith('/src/') ||
    path.startsWith('/node_modules/')
  )
}

/**
 * Groups each client's file downloads into one log line. A page load fetches
 * them in a quick burst; once a client has gone quiet for a moment, we log
 * how long the burst took from the first request to the last response.
 */
class ClientFileLog {
  private static readonly QUIET_MS = 750
  private readonly bursts = new Map<
    string,
    {
      start: number
      end: number
      files: number
      failed: number
      timer: ReturnType<typeof setTimeout>
    }
  >()

  add(client: string, elapsedMs: number, status: number) {
    const end = performance.now()
    const start = end - elapsedMs
    const failed = status >= 400 ? 1 : 0
    const burst = this.bursts.get(client)
    if (burst) {
      clearTimeout(burst.timer)
      burst.start = Math.min(burst.start, start)
      burst.end = Math.max(burst.end, end)
      burst.files++
      burst.failed += failed
      burst.timer = this.schedule(client)
    } else {
      this.bursts.set(client, {
        start,
        end,
        files: 1,
        failed,
        timer: this.schedule(client),
      })
    }
  }

  private schedule(client: string) {
    return setTimeout(() => this.flush(client), ClientFileLog.QUIET_MS).unref()
  }

  private flush(client: string) {
    const burst = this.bursts.get(client)
    if (!burst) return
    this.bursts.delete(client)
    const line = `Client files downloaded in ${(burst.end - burst.start).toFixed(2)}ms (${burst.files} file${burst.files === 1 ? '' : 's'}${burst.failed ? `, ${burst.failed} failed` : ''}, ${client})`
    if (burst.failed) logger.warn(line)
    else logger.log(line)
  }
}

const clientFiles = new ClientFileLog()
