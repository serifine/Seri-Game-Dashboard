import { HttpException } from '@nestjs/common'
import type { FastifyRequest } from 'fastify'

/** Ends the request with `{ error }`, the shape the Vue app expects. */
export function fail(
  status: number,
  error: string,
  extra: Record<string, unknown> = {},
): never {
  throw new HttpException({ error, ...extra }, status)
}

export const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** The site's own origin, for building share links. */
export function originOf(req: FastifyRequest): string {
  return `${req.protocol}://${req.headers.host ?? 'localhost'}`
}
