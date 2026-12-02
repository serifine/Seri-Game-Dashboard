import { Controller, Get, Param, Query, Req } from '@nestjs/common'
import type { FastifyRequest } from 'fastify'
import type { PageName } from '@shared/types'
import { Acc } from '@/decorators/access.decorator'
import { fail, originOf } from '@/helpers/http'
import type { Access } from '@/types/access'
import { PagesService, type PageParams } from './pages.service'

@Controller('api/pages')
export class PagesController {
  constructor(private readonly pages: PagesService) {}

  /** A page's data as JSON. Route parameters (id, slug) and query arrive as query parameters. */
  @Get(':page')
  async page(
    @Acc() access: Access,
    @Param('page') page: string,
    @Query() query: PageParams,
    @Req() req: FastifyRequest,
  ) {
    const data = await this.pages.load(
      page as PageName,
      query ?? {},
      access,
      originOf(req),
    )
    return data ?? fail(404, 'Not found')
  }
}
