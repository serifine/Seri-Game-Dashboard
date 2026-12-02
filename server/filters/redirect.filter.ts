import { type ArgumentsHost, Catch, type ExceptionFilter } from '@nestjs/common'
import type { FastifyReply } from 'fastify'

/** Thrown to end a request with a redirect, e.g. from a guard. */
export class RedirectException extends Error {
  constructor(
    public readonly location: string,
    public readonly status: 301 | 302 | 303 | 307 | 308 = 303,
  ) {
    super(`Redirect to ${location}`)
  }
}

@Catch(RedirectException)
export class RedirectFilter implements ExceptionFilter {
  catch(err: RedirectException, host: ArgumentsHost) {
    host
      .switchToHttp()
      .getResponse<FastifyReply>()
      .redirect(err.location, err.status)
  }
}
