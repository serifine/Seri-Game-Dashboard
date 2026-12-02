// Combines AMP's live view of each server with what you've added in the
// database and the game's profile, into the cards people see.
import { Injectable, Logger } from '@nestjs/common'
import {
  canRequestStart,
  type Card,
  type DashboardPage,
  type ServerPage,
  type ServerStatus,
  type TodoItem,
} from '@shared/types'
import type { Access } from '@/types/access'
import {
  AmpApiService,
  steamAppId,
  type AmpSetting,
  type ShardInfo,
} from '@/providers/amp-api-service'
import { DatabaseService, type Server } from '@/providers/database-service'
import { PublicIpService } from '@/providers/public-ip-service'
import { prettySlug } from '@/modules/games/game-profiles'
import { GamesService } from '@/modules/games/games.service'

function hostPort(host: string, port: number): string {
  return host.includes(':') && !host.startsWith('[')
    ? `[${host}]:${port}`
    : `${host}:${port}`
}

/**
 * What friends type to join. Your address override (a DDNS name) wins for the
 * host, your port override wins for the port; otherwise AMP's public address,
 * and as a last resort your looked-up public IP with AMP's port.
 */
function connectFor(
  row: Server | undefined,
  info: ShardInfo,
  override: string | null,
  lookupIp: string | null,
) {
  const publicAddress = info.publicAddress
  if (publicAddress && !override && !row?.port) return publicAddress.display
  const port = row?.port ?? publicAddress?.port ?? info.localAddress?.port ?? null
  const host = override || publicAddress?.host || lookupIp
  if (!host) return null
  if (!row?.port && publicAddress && !publicAddress.showPort) return host // AMP says the port isn't typed (SRV record, proxy)
  return port ? hostPort(host, port) : null
}

/** "Mods: none\nVersion: 1.2" → label/value pairs; a line without a colon is a "Note". */
function parseDetails(text: string): { label: string; value: string }[] {
  return text
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean)
    .map(line => {
      const colon = line.indexOf(':')
      return colon > 0
        ? { label: line.slice(0, colon).trim(), value: line.slice(colon + 1).trim() }
        : { label: 'Note', value: line }
    })
}

export type CardDetail = {
  card: Card
  slug: string
  ampSettings: AmpSetting[] | null
}

/** What a start request did, with what to tell the person. */
export type StartReply = { result: string; message: string; ok: boolean }

const START_MESSAGES: Record<string, (name: string) => string> = {
  started: name => `Asked ${name} to start. It can take a few minutes.`,
  wait: name => `${name} was asked to start a moment ago. Give it a few minutes.`,
  running: name => `${name} isn't stopped, so there's nothing to start.`,
  'not-allowed': name => `${name} can't be started from here. Ask Seri to start it.`,
  refused: name =>
    `AMP wouldn't start ${name} right now. It may need attention from Seri.`,
  unreachable: name => `Couldn't reach the machine ${name} runs on. Try again later.`,
  failed: name => `Something went wrong asking ${name} to start. Try again later.`,
}

/** Stops a crowd of friends (or one impatient one) starting the same server over and over. */
const START_COOLDOWN_MS = 2 * 60_000

@Injectable()
export class ServersService {
  private readonly logger = new Logger(ServersService.name)
  private readonly lastStart = new Map<string, number>()

  constructor(
    private readonly db: DatabaseService,
    private readonly amp: AmpApiService,
    private readonly games: GamesService,
    private readonly publicIp: PublicIpService,
  ) {}

  /** Every server this person may see, as cards, sorted by name. */
  async cards(
    admin: boolean,
  ): Promise<{
    details: CardDetail[]
    ampError: string | null
    rows: Server[]
  }> {
    const [snapshot, rows, address] = await Promise.all([
      this.amp.snapshot(),
      this.db.listServers(),
      this.publicIp.publicAddress(),
    ])
    const override = address.source === 'manual' ? address.address : null
    const lookupIp = address.source === 'manual' ? null : address.address
    const byShard = new Map(
      rows.filter(row => row.amp_shard_id).map(row => [row.amp_shard_id!, row]),
    )

    // One card per AMP server. When AMP can't be reached there are no cards.
    const entries = snapshot.ok
      ? snapshot.shards.map(info => ({ info, row: byShard.get(info.shard.id) }))
      : []
    const shown = entries.filter(entry => admin || entry.row?.visible !== false)
    const profiles = await this.games.loadProfiles(
      shown.map(entry => entry.info.shard.templateSlug),
    )

    const details = await Promise.all(
      shown.map(async ({ info, row }): Promise<CardDetail> => {
        const shard = info.shard
        const extra = await this.games.applyProfile(
          shard.id,
          profiles.get(shard.templateSlug) ?? null,
        )
        const appId = steamAppId(shard)
        const game = row?.game || prettySlug(shard.templateSlug)
        // The AMP setting wins when AMP will tell us; otherwise what you typed.
        const password = extra.password ?? row?.password ?? ''
        const card: Card = {
          id: shard.id,
          name: row?.name || shard.displayName || 'Server',
          game,
          badges: [{ kind: 'game', text: game }, ...extra.badges],
          status: info.status,
          players: info.players,
          connect: connectFor(row, info, override, lookupIp),
          localConnect: admin ? (info.localAddress?.display ?? null) : null,
          banner: row?.banner_image_id
            ? `/img/${row.banner_image_id}`
            : appId
              ? `/art/${appId}`
              : null,
          password: admin || (row?.show_password ?? true) ? password : '',
          details: parseDetails(row?.details ?? ''),
          settings: extra.settings,
          mods: extra.mods,
          notes: admin ? extra.notes : [],
          todo: admin ? (row?.todo ?? '') : '',
          editHref: admin
            ? row
              ? `/admin/servers/${row.id}`
              : `/admin/servers/new?shard=${encodeURIComponent(shard.id)}`
            : null,
        }
        return {
          card,
          slug: shard.templateSlug,
          ampSettings: admin ? extra.ampSettings : null,
        }
      }),
    )
    details.sort((first, second) =>
      first.card.name.localeCompare(second.card.name, undefined, {
        sensitivity: 'base',
        numeric: true,
      }),
    )
    return { details, ampError: snapshot.ok ? null : snapshot.error, rows }
  }

  async dashboard(access: Access): Promise<DashboardPage> {
    const admin = access.role === 'admin'
    const { details, ampError } = await this.cards(admin)
    const cards = details.map(detail => detail.card)
    const todos: TodoItem[] = []
    if (admin) {
      for (const card of cards) {
        const href = card.editHref ?? undefined
        if (!card.connect)
          todos.push({
            text: `${card.name}: AMP didn't report an address. Set a port or the address override.`,
            href,
          })
        if (card.todo) todos.push({ text: `${card.name}: ${card.todo}`, href })
        for (const note of card.notes)
          todos.push({ text: `${card.name}: ${note}`, href })
      }
    }
    return {
      admin,
      cards,
      todos,
      ampError: admin ? ampError : ampError ? 'unavailable' : null,
    }
  }

  async server(access: Access, id: string): Promise<ServerPage | null> {
    const admin = access.role === 'admin'
    const { details } = await this.cards(admin)
    const card = details.find(
      detail => detail.card.id.toLowerCase() === id.toLowerCase(),
    )?.card
    return card ? { admin, card } : null
  }

  /** The servers this person may see, from AMP's snapshot (at most 15 seconds old). */
  async statuses(access: Access): Promise<ServerStatus[]> {
    const visible = await this.visibleShards(access)
    return visible.map(info => ({
      id: info.shard.id,
      status: info.status,
      players: info.players,
    }))
  }

  /** One server's status asked of AMP right now: no cache, for watching a server start. */
  async live(access: Access, id: string): Promise<ServerStatus | null> {
    const info = (await this.visibleShards(access)).find(
      shardInfo => shardInfo.shard.id.toLowerCase() === id.toLowerCase(),
    )
    if (!info) return null
    const live = await this.amp.liveStatus(info.shard)
    return { id: info.shard.id, ...live }
  }

  async start(access: Access, id: string): Promise<StartReply | null> {
    const info = (await this.visibleShards(access)).find(
      shardInfo => shardInfo.shard.id.toLowerCase() === id.toLowerCase(),
    )
    if (!info) return null // hidden from this person, or gone
    const rows = await this.db.listServers()
    const name =
      rows.find(row => row.amp_shard_id === info.shard.id)?.name ||
      info.shard.displayName
    const reply = (result: string, ok = false): StartReply => ({
      result,
      ok,
      message: START_MESSAGES[result](name),
    })

    // Check AMP's current answer, not the cached one: it may have just started.
    const now = await this.amp.liveStatus(info.shard)
    if (!canRequestStart(now.status)) return reply('running')
    const key = info.shard.id
    if (Date.now() - (this.lastStart.get(key) ?? 0) < START_COOLDOWN_MS)
      return reply('wait')

    this.lastStart.set(key, Date.now())
    this.logger.log(`Start of "${name}" requested by ${await this.who(access)}`)
    const result = await this.amp.startShard(info.shard.id)
    this.amp.forgetSnapshot()
    if (!result.ok) {
      this.lastStart.delete(key) // let them try again after a failure
      return reply(result.reason)
    }
    return reply('started', true)
  }

  private async visibleShards(access: Access): Promise<ShardInfo[]> {
    const [snapshot, rows] = await Promise.all([
      this.amp.snapshot(),
      this.db.listServers(),
    ])
    if (!snapshot.ok) return []
    if (access.role === 'admin') return snapshot.shards
    const hidden = new Set(
      rows
        .filter(row => !row.visible && row.amp_shard_id)
        .map(row => row.amp_shard_id),
    )
    return snapshot.shards.filter(info => !hidden.has(info.shard.id))
  }

  private async who(access: Access): Promise<string> {
    if (access.role === 'admin') return 'admin (LAN)'
    const label = await this.db.linkLabel(access.key)
    return `share link "${label ?? '?'}"`
  }
}
