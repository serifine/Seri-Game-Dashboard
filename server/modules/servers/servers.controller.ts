import { Controller, Get, HttpCode, Param, Post } from '@nestjs/common'
import type { ServerStatus } from '@shared/types'
import { Acc } from '@/decorators/access.decorator'
import { fail, UUID } from '@/helpers/http'
import type { Access } from '@/types/access'
import { ServersService, type StartReply } from './servers.service'

@Controller('api')
export class ServersController {
  constructor(private readonly servers: ServersService) {}

  /** Every visible server's status, from AMP's snapshot (at most 15 seconds old). For polling the whole page. */
  @Get('status')
  async statuses(@Acc() access: Access): Promise<{ servers: ServerStatus[] }> {
    return { servers: await this.servers.statuses(access) }
  }

  /**
   * One server's status, asked of AMP on every request and never cached
   * (not here, not in the browser). For watching a server while it starts.
   */
  @Get('servers/:id/status')
  async live(
    @Acc() access: Access,
    @Param('id') id: string,
  ): Promise<ServerStatus> {
    if (!UUID.test(id)) fail(404, 'Not found')
    return (await this.servers.live(access, id)) ?? fail(404, 'Not found')
  }

  /** Anyone who can see a stopped server can ask AMP to start it. */
  @Post('servers/:id/start')
  @HttpCode(200)
  async start(
    @Acc() access: Access,
    @Param('id') id: string,
  ): Promise<StartReply> {
    if (!UUID.test(id)) fail(404, 'Not found')
    return (await this.servers.start(access, id)) ?? fail(404, 'Not found')
  }
}
