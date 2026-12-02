import { Controller, Get, Param, Res } from '@nestjs/common'
import type { FastifyReply } from 'fastify'
import { AmpApiService, steamAppId } from '@/providers/amp-api-service'
import { DatabaseService } from '@/providers/database-service'
import { SteamApiService } from '@/providers/steam-api-service'

@Controller()
export class MediaController {
  constructor(
    private readonly db: DatabaseService,
    private readonly amp: AmpApiService,
    private readonly steam: SteamApiService,
  ) {}

  /**
   * Steam artwork for AMP servers, fetched server-side so friends' IPs aren't
   * sent to Steam. Only for apps one of your servers uses, so this can't be
   * used as a general proxy.
   */
  @Get('art/:appId')
  async art(@Param('appId') appId: string, @Res() reply: FastifyReply) {
    const snapshot = await this.amp.snapshot()
    const known =
      /^\d{1,10}$/.test(appId) &&
      snapshot.ok &&
      snapshot.shards.some(info => steamAppId(info.shard) === appId)
    const image = known ? await this.steam.headerArt(appId) : null
    if (!image) return reply.code(404).send({ error: 'Not found' })
    return reply
      .type(image.mime)
      .header('cache-control', 'private, max-age=86400')
      .send(Buffer.from(image.data))
  }

  /** Banner images you uploaded. */
  @Get('img/:id')
  async image(@Param('id') id: string, @Res() reply: FastifyReply) {
    const image = /^\d{1,9}$/.test(id) ? await this.db.getImage(Number(id)) : null
    if (!image) return reply.code(404).send({ error: 'Not found' })
    return reply
      .type(image.mime)
      .header('cache-control', 'private, max-age=86400')
      .send(Buffer.from(image.data))
  }
}
