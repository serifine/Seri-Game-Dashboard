import { createParamDecorator, type ExecutionContext } from '@nestjs/common'
import type { FastifyRequest } from 'fastify'
import type { Access } from '@/types/access'

/** The person making the request, worked out by AccessGuard. */
export const Acc = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): Access =>
    ctx.switchToHttp().getRequest<FastifyRequest>().access,
)
