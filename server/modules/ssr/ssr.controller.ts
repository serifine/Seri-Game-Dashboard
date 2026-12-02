import { Controller, Get, Req, Res } from '@nestjs/common'
import type { FastifyReply, FastifyRequest } from 'fastify'
import { originOf } from '@/helpers/http'
import { SsrService } from './ssr.service'

/** Every other GET is a page of the Vue app, rendered on the server. */
@Controller()
export class SsrController {
  constructor(private readonly ssr: SsrService) {}

  @Get(['/', '*'])
  async page(@Req() req: FastifyRequest, @Res() reply: FastifyReply) {
    const path = req.url.split('?')[0]
    if (path.startsWith('/api/') || path.startsWith('/assets/'))
      return reply.code(404).send({ error: 'Not found' })
    const { status, html } = await this.ssr.render(
      req.url,
      req.access,
      originOf(req),
    )
    return reply.code(status).type('text/html; charset=utf-8').send(html)
  }
}
