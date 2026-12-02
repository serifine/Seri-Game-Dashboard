// Everything on the admin pages. Only reachable by admins: AdminGuard turns
// /api/admin/* into a 404 for everyone else.
import { Injectable } from '@nestjs/common'
import type {
  AdminPage,
  GamePage,
  GameSummary,
  LinkView,
  ServerForm,
  ServerFormPage,
  SettingView,
} from '@shared/types'
import { config } from '@/config'
import { fail } from '@/helpers/http'
import { AmpApiService } from '@/providers/amp-api-service'
import {
  DatabaseService,
  type ServerFields,
} from '@/providers/database-service'
import {
  defaultProfileText,
  displayValue,
  parseProfile,
  prettySlug,
} from '@/modules/games/game-profiles'
import { GamesService } from '@/modules/games/games.service'
import { ServersService } from '@/modules/servers/servers.service'

export const IMAGE_TYPES = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]

const isoDate = (date: Date | null) =>
  date ? new Date(date).toISOString() : null

@Injectable()
export class AdminService {
  constructor(
    private readonly db: DatabaseService,
    private readonly amp: AmpApiService,
    private readonly games: GamesService,
    private readonly servers: ServersService,
  ) {}

  async page(requestOrigin: string): Promise<AdminPage> {
    const [rows, snapshot, links, images, addressOverride, publicUrl] =
      await Promise.all([
        this.db.listServers(),
        this.amp.snapshot(),
        this.db.listLinks(),
        this.db.listImages(),
        this.db.getSetting('address_override'),
        this.db.getSetting('public_url'),
      ])
    const baseUrl = (publicUrl || requestOrigin).replace(/\/$/, '')
    const shards = snapshot.ok ? snapshot.shards : []
    const byShard = new Map(
      rows.filter(row => row.amp_shard_id).map(row => [row.amp_shard_id, row]),
    )
    const known = new Set(shards.map(info => info.shard.id))

    const slugs = [...new Set(shards.map(info => info.shard.templateSlug))]
    const games: GameSummary[] = await Promise.all(
      slugs.map(async slug => {
        const profile = await this.games.profileText(slug)
        return {
          slug,
          name: prettySlug(slug),
          servers: shards.filter(info => info.shard.templateSlug === slug)
            .length,
          profile: profile.saved
            ? 'custom'
            : profile.text
              ? 'built-in'
              : 'none',
        } satisfies GameSummary
      }),
    )
    games.sort((first, second) => first.name.localeCompare(second.name))

    const now = Date.now()
    return {
      admin: true,
      ampError: snapshot.ok ? null : snapshot.error,
      ampUrl: config.ampUrl,
      ampUser: config.ampUsername,
      shards: shards.map(info => {
        const row = byShard.get(info.shard.id)
        return {
          id: info.shard.id,
          name: row?.name || info.shard.displayName,
          game: row?.game || info.shard.templateSlug,
          status: info.status,
          rowId: row?.id ?? null,
          visible: row?.visible ?? true,
        }
      }),
      // Rows from the Docker version, or for servers deleted in AMP.
      orphans: snapshot.ok
        ? rows
            .filter(row => !row.amp_shard_id || !known.has(row.amp_shard_id))
            .map(row => ({ id: row.id, name: row.name, game: row.game }))
        : [],
      games,
      links: links.map((link): LinkView => {
        const state = link.revoked_at
          ? 'revoked'
          : link.expires_at && new Date(link.expires_at).getTime() < now
            ? 'expired'
            : 'active'
        return {
          id: link.id,
          label: link.label,
          url: state === 'active' ? `${baseUrl}/?key=${link.key}` : null,
          state,
          expiresAt: isoDate(link.expires_at),
          lastUsedAt: isoDate(link.last_used_at),
        }
      }),
      images: images.map(image => ({
        id: image.id,
        name: image.name,
        size: Number(image.size),
      })),
      addressOverride: addressOverride ?? '',
      publicUrl: publicUrl ?? '',
    }
  }

  // ---- servers -------------------------------------------------------------

  async serverForm(
    id: number | null,
    shard: string | null,
  ): Promise<ServerFormPage | null> {
    const [snapshot, images] = await Promise.all([
      this.amp.snapshot(),
      this.db.listImages(),
    ])
    let server: ServerForm = {
      id: null,
      amp_shard_id: shard,
      name: '',
      game: '',
      port: null,
      password: '',
      show_password: true,
      details: '',
      todo: '',
      banner_image_id: null,
      visible: true,
    }
    if (id !== null) {
      const row = await this.db.getServer(id)
      if (!row) return null
      server = {
        id: row.id,
        amp_shard_id: row.amp_shard_id,
        name: row.name,
        game: row.game,
        port: row.port,
        password: row.password,
        show_password: row.show_password,
        details: row.details,
        todo: row.todo,
        banner_image_id: row.banner_image_id,
        visible: row.visible,
      }
    }
    return {
      admin: true,
      server,
      shards: snapshot.ok
        ? snapshot.shards.map(info => ({
            id: info.shard.id,
            name: info.shard.displayName,
            status: info.status,
          }))
        : [],
      images: images.map(image => ({
        id: image.id,
        name: image.name,
        size: Number(image.size),
      })),
      hint: snapshot.ok
        ? null
        : `AMP isn't reachable right now (${snapshot.error}), so the server list is empty.`,
    }
  }

  async saveServer(
    id: number | null,
    body: Record<string, unknown>,
  ): Promise<{ id: number }> {
    const trimmedText = (field: string, max: number) =>
      String(body[field] ?? '')
        .trim()
        .slice(0, max)
    const port =
      body.port === null || body.port === '' || body.port === undefined
        ? null
        : Number(body.port)
    const banner =
      body.banner_image_id === null ||
      body.banner_image_id === '' ||
      body.banner_image_id === undefined
        ? null
        : Number(body.banner_image_id)
    const data: ServerFields = {
      amp_shard_id: trimmedText('amp_shard_id', 64) || null,
      name: trimmedText('name', 80),
      game: trimmedText('game', 80),
      port:
        port !== null && Number.isInteger(port) && port > 0 && port < 65536
          ? port
          : null,
      password: trimmedText('password', 200),
      show_password: body.show_password !== false,
      details: trimmedText('details', 2000),
      todo: trimmedText('todo', 1000),
      banner_image_id:
        banner !== null && Number.isInteger(banner) ? banner : null,
      visible: body.visible !== false,
    }
    if (!data.amp_shard_id)
      fail(400, 'Please choose which AMP server this is for.')
    if (await this.db.shardTaken(data.amp_shard_id, id))
      fail(
        409,
        'That AMP server is already customised. Edit that entry instead.',
      )
    if (id === null) return { id: await this.db.insertServer(data) }
    if (!(await this.db.updateServer(id, data)))
      fail(404, 'That entry no longer exists.')
    return { id }
  }

  async deleteServer(id: number) {
    await this.db.deleteServer(id)
  }

  // ---- share links, images, settings -------------------------------------

  async createLink(label: string, days: number) {
    const key = Buffer.from(
      crypto.getRandomValues(new Uint8Array(24)),
    ).toString('base64url')
    const expires = days > 0 ? new Date(Date.now() + days * 86_400_000) : null
    await this.db.createLink(key, label.trim().slice(0, 80) || 'Friend', expires)
  }

  async revokeLink(id: number) {
    await this.db.revokeLink(id)
  }

  async saveImage(
    name: string,
    mime: string,
    data: Uint8Array,
  ): Promise<{ id: number }> {
    if (!IMAGE_TYPES.includes(mime))
      fail(400, 'Please upload a PNG, JPEG, WebP or GIF image.')
    return {
      id: await this.db.saveImage(name.slice(0, 120) || 'banner', mime, data),
    }
  }

  async deleteImage(id: number) {
    await this.db.deleteImage(id)
  }

  async saveSettings(body: Record<string, unknown>) {
    const override = String(body.addressOverride ?? '')
      .trim()
      .slice(0, 253)
    const publicUrl = String(body.publicUrl ?? '')
      .trim()
      .slice(0, 200)
    if (override && !/^[a-z0-9.:\-\[\]]+$/i.test(override))
      fail(400, 'The address override should be an IP or hostname only.')
    if (publicUrl && !/^https?:\/\/[^\s/]+\/?$/i.test(publicUrl))
      fail(400, 'The public URL should look like https://games.example.com')
    await this.db.setSetting('address_override', override)
    await this.db.setSetting('public_url', publicUrl)
  }

  // ---- game profiles ---------------------------------------------------------

  async game(slug: string): Promise<GamePage | null> {
    const [snapshot, current] = await Promise.all([
      this.amp.snapshot(),
      this.games.profileText(slug),
    ])
    const hasServers =
      snapshot.ok && snapshot.shards.some(info => info.shard.templateSlug === slug)
    if (!hasServers && !current.saved) return null
    // Preview with the first server of this game, so you can see what the profile does.
    const { details } = await this.servers.cards(true)
    const sample = details.find(detail => detail.slug === slug) ?? null
    const settings: SettingView[] | null =
      sample?.ampSettings?.map(setting => ({
        fieldName: setting.fieldName,
        displayName: setting.displayName,
        category: setting.category,
        value: setting.secret ? null : displayValue(setting),
        secret: setting.secret,
      })) ?? null
    return {
      admin: true,
      slug,
      name: prettySlug(slug),
      text: current.text ?? '',
      saved: current.saved,
      hasDefault: defaultProfileText(slug) !== null,
      sample: sample ? { card: sample.card, settings } : null,
    }
  }

  async saveGame(slug: string, text: string) {
    const clean = text.replace(/\r\n/g, '\n').slice(0, 5000)
    const { errors } = parseProfile(clean)
    if (errors.length) fail(400, 'Not saved.', { errors })
    // Saving an empty profile still counts as yours: it turns the built-in one off.
    await this.games.saveProfileText(slug, clean.trim() || '# nothing shown')
  }

  async resetGame(slug: string) {
    await this.games.saveProfileText(slug, '')
  }
}
