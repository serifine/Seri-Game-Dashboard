import type { FastifyRequest } from 'fastify'

const CLOUDFLARE_HEADERS = [
  'cf-connecting-ip',
  'cf-ray',
  'cf-ipcountry',
  'cf-visitor',
  'cdn-loop',
]

/** True for requests that came through the Cloudflare tunnel. Those are never admin. */
export function cameThroughCloudflare(req: FastifyRequest): boolean {
  return CLOUDFLARE_HEADERS.some(header => header in req.headers)
}

/** The visitor's IP: Cloudflare's header when tunnelled, else the socket's. */
export function clientIp(req: FastifyRequest): string {
  return (
    (cameThroughCloudflare(req) &&
      String(req.headers['cf-connecting-ip'] ?? '')) ||
    req.ip ||
    'unknown'
  )
}
