import '@fastify/multipart'
import {
  Body,
  Controller,
  Delete,
  HttpCode,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Req,
} from '@nestjs/common'
import type { FastifyRequest } from 'fastify'
import { config } from '@/config'
import { AdminOnly } from '@/decorators/admin-only.decorator'
import { fail } from '@/helpers/http'
import { validSlug } from '@/modules/games/game-profiles'
import { AdminService } from './admin.service'

type Json = Record<string, unknown>

function slugOf(raw: string): string {
  if (!validSlug(raw)) fail(404, 'Not found')
  return raw
}

/** Admin only: anyone else gets a 404. */
@AdminOnly()
@Controller('api/admin')
export class AdminController {
  constructor(private readonly admin: AdminService) {}

  @Post('servers')
  createServer(@Body() body: Json) {
    return this.admin.saveServer(null, body ?? {})
  }

  @Put('servers/:id')
  updateServer(@Param('id', ParseIntPipe) id: number, @Body() body: Json) {
    return this.admin.saveServer(id, body ?? {})
  }

  @Delete('servers/:id')
  @HttpCode(204)
  async deleteServer(@Param('id', ParseIntPipe) id: number) {
    await this.admin.deleteServer(id)
  }

  @Post('links')
  @HttpCode(204)
  async createLink(@Body() body: Json) {
    await this.admin.createLink(
      String(body?.label ?? ''),
      Number(body?.days ?? 0),
    )
  }

  @Post('links/:id/revoke')
  @HttpCode(204)
  async revokeLink(@Param('id', ParseIntPipe) id: number) {
    await this.admin.revokeLink(id)
  }

  /** A banner image, sent as multipart form data in a field called "file". */
  @Post('images')
  async uploadImage(@Req() req: FastifyRequest) {
    let file
    try {
      file = await req.file()
    } catch {
      fail(400, 'Send the image as form data.')
    }
    if (!file) fail(400, 'Choose an image to upload.')
    const data = await file.toBuffer().catch(() => null)
    if (!data || file.file.truncated)
      fail(
        413,
        `That image is too big (limit ${config.maxUploadBytes / 1048576} MB).`,
      )
    return this.admin.saveImage(
      file.filename,
      file.mimetype,
      new Uint8Array(data),
    )
  }

  @Delete('images/:id')
  @HttpCode(204)
  async deleteImage(@Param('id', ParseIntPipe) id: number) {
    await this.admin.deleteImage(id)
  }

  @Put('settings')
  @HttpCode(204)
  async saveSettings(@Body() body: Json) {
    await this.admin.saveSettings(body ?? {})
  }

  @Put('games/:slug')
  @HttpCode(204)
  async saveGame(@Param('slug') slug: string, @Body() body: Json) {
    await this.admin.saveGame(slugOf(slug), String(body?.text ?? ''))
  }

  @Delete('games/:slug')
  @HttpCode(204)
  async resetGame(@Param('slug') slug: string) {
    await this.admin.resetGame(slugOf(slug))
  }
}
