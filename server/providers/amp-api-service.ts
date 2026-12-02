// Read-only client for the AMP 3 panel API. It signs in as one low-privilege
// account, keeps that session alive, and caches what it reads, so several
// friends loading the page don't turn into a burst of panel requests.
// Friends never talk to AMP: everything here runs on the dashboard's server.
import { Injectable, Logger } from '@nestjs/common'
import type { Players, Status } from '@shared/types'
import { config } from '@/config'
import { mask, redact, withDetail } from '@/helpers/redact'

export type AmpShard = {
  id: string
  displayName: string
  description: string
  templateSlug: string
  displayImageSource: string // "steam:<appid>", "url:…" or "internal:…"
  suspended: boolean
  deleted: boolean
}

export type EndpointAddress = {
  reach: string // "Public" or "Local"
  host: string
  port: number
  showPort: boolean
  display: string // what AMP thinks people should type, e.g. "1.2.3.4:25565"
}

type ShardEndpoint = { isPrimary: boolean; addresses: EndpointAddress[] }

type ShardState = {
  /** AMP's ApplicationState number; see AMP_STATES. */
  status?: number
  isRunning?: boolean
  isBusy?: boolean
  acceptsTraffic?: boolean
}

type MetricsSample = { activeUsers: number; maxUsers: number }

export type ShardInfo = {
  shard: AmpShard
  status: Status
  /** Null when the server is off or AMP can't count its players. */
  players: Players | null
  publicAddress: EndpointAddress | null
  localAddress: EndpointAddress | null
}

export type AmpSnapshot =
  | { ok: true; shards: ShardInfo[] }
  | { ok: false; error: string }

/** An AMP request that got an error status back. */
export class AmpHttpError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

export type StartResult =
  | { ok: true }
  | {
      ok: false
      reason: 'not-allowed' | 'refused' | 'unreachable' | 'failed'
      detail: string
    }

type EffectiveSetting = {
  spec: {
    fieldName: string
    displayName?: string
    category?: string
    inputType?: string
    isSecret?: boolean
    enumValues?: Record<string, string> | null
  }
  value: string
}

/** One of a server's settings, as AMP describes it. */
export type AmpSetting = {
  fieldName: string
  displayName: string
  category: string
  inputType: string
  /** Stored value → label, for pick-list settings (e.g. "hard" → "Hard"). */
  enumValues: Record<string, string>
  value: string
  /** Passwords and other secrets. AMP replaces their value with asterisks. */
  secret: boolean
}

export type AmpFile = {
  name: string
  path: string
  isDirectory: boolean
  isLink: boolean
  size: number
}

type LiveStatus = { status: Status; players: Players | null }

/**
 * AMP 3's ApplicationState numbers (from its web app; the API spec only says
 * "integer"). Note that 20, running but not ready yet, still has isRunning
 * set, so the flags alone would call a loading server "online".
 */
const AMP_STATES: Record<number, Status> = {
  0: 'offline', // Stopped
  3: 'starting', // LaunchingAgent
  5: 'starting', // PreStart
  10: 'starting', // Configuring
  15: 'starting', // Starting
  20: 'starting', // RunningNotReady: up, but not accepting players yet
  25: 'online', // RunningReady
  30: 'stopping', // Stopping
  50: 'stopping', // PreparingSleep
  55: 'sleeping', // Sleeping
  100: 'updating', // InstallingUpdating
  110: 'attention', // AwaitingUserAction: e.g. a licence to accept in AMP
  200: 'failed', // FailedInstall
  300: 'failed', // FailedStartup
}

function statusOf(shard: AmpShard, state: ShardState | null): Status {
  if (shard.suspended) return 'suspended'
  if (!state) return 'unknown'
  const known =
    state.status === undefined ? undefined : AMP_STATES[state.status]
  if (known) return known
  // A state number this version doesn't know: fall back to AMP's flags.
  if (state.isBusy) return 'starting'
  if (state.isRunning) return 'online'
  // A sleeping server isn't running, but AMP holds its port and starts it
  // again as soon as someone tries to join.
  if (state.acceptsTraffic) return 'sleeping'
  return 'offline'
}

function pickAddresses(endpoints: ShardEndpoint[] | undefined) {
  const endpoint =
    endpoints?.find(candidate => candidate.isPrimary) ?? endpoints?.[0]
  return {
    publicAddress:
      endpoint?.addresses.find(address => address.reach === 'Public') ?? null,
    localAddress:
      endpoint?.addresses.find(address => address.reach === 'Local') ?? null,
  }
}

function tokenFrom(
  body: Record<string, unknown>,
): { token: string; expires: number } | null {
  if (typeof body.token !== 'string') return null
  const expires = Date.parse(String(body.expiration))
  return {
    token: body.token,
    expires: Number.isNaN(expires) ? Date.now() + 10 * 60_000 : expires,
  }
}

/** The Steam app ID behind a shard's artwork, if AMP gives one. */
export function steamAppId(shard: AmpShard): string | null {
  const match = /^steam:(\d{1,10})$/.exec(shard.displayImageSource ?? '')
  return match ? match[1] : null
}

@Injectable()
export class AmpApiService {
  private readonly logger = new Logger(AmpApiService.name)
  private readonly base = config.ampUrl
  private requestCount = 0

  private session: { token: string; expires: number } | null = null
  // AMP blocks an address after too many failed sign-ins, so after a failure we
  // wait a minute before trying again instead of retrying on every page load.
  private loginBlockedUntil = 0
  private lastLoginError = ''

  private cache: { at: number; snapshot: AmpSnapshot } | null = null
  private inflight: Promise<AmpSnapshot> | null = null
  private readonly liveInflight = new Map<string, Promise<LiveStatus>>()
  private readonly settingsCache = new Map<string, { at: number; list: AmpSetting[] }>()
  private readonly filesCache = new Map<string, { at: number; result: AmpFile[] | Error }>()

  // ---- talking to AMP --------------------------------------------------------

  /**
   * fetch() against the panel, with logging. At debug level every request and
   * reply is printed in full, with passwords, tokens and the bearer header masked.
   */
  private async ampFetch(
    path: string,
    init: RequestInit & { timeoutMs: number },
  ): Promise<Response> {
    const requestNumber = ++this.requestCount
    const method = init.method ?? 'GET'
    const headers = new Headers(init.headers)
    const debug = Logger.isLevelEnabled('debug')
    if (debug) {
      const shown: Record<string, string> = {}
      headers.forEach(
        (value, name) =>
          (shown[name] =
            name === 'authorization'
              ? `Bearer ${mask(value.replace(/^Bearer /, ''))}`
              : value),
      )
      let body: unknown = undefined
      if (typeof init.body === 'string') {
        try {
          body = redact(JSON.parse(init.body))
        } catch {
          body = `<${init.body.length} chars of non-JSON>`
        }
      }
      this.logger.debug(
        withDetail(`#${requestNumber} -> ${method} ${this.base}${path}`, {
          headers: shown,
          ...(body === undefined ? {} : { body }),
        }),
      )
    }
    const started = performance.now()
    let res: Response
    try {
      res = await fetch(this.base + path, {
        ...init,
        headers,
        signal: AbortSignal.timeout(init.timeoutMs),
      })
    } catch (err) {
      const ms = Math.round(performance.now() - started)
      this.logger.error(
        `#${requestNumber} ${method} ${path} failed after ${ms}ms: ${(err as Error).message}`,
      )
      throw err
    }
    const ms = Math.round(performance.now() - started)
    if (debug) {
      const text = await res.clone().text()
      let body: unknown = text
      try {
        body = redact(JSON.parse(text))
      } catch {
        /* not JSON: show the text */
      }
      if (typeof body === 'string' && body.length > 2000)
        body = body.slice(0, 2000) + ` … (${text.length} chars)`
      this.logger.debug(
        withDetail(
          `#${requestNumber} <- ${res.status} ${res.statusText} in ${ms}ms (${method} ${path})`,
          body === '' ? undefined : body,
        ),
      )
    } else if (!res.ok) {
      this.logger.warn(`${method} ${path} -> HTTP ${res.status} in ${ms}ms`)
    }
    return res
  }

  // ---- signing in ------------------------------------------------------------

  private async login(): Promise<string> {
    if (Date.now() < this.loginBlockedUntil) {
      this.logger.debug(
        `Not signing in again for ${Math.ceil((this.loginBlockedUntil - Date.now()) / 1000)}s after the last failure`,
      )
      throw new Error(this.lastLoginError)
    }
    // JSON.stringify shows stray spaces, quotes or invisible characters in the name.
    this.logger.log(
      `Signing in to ${this.base} as ${JSON.stringify(config.ampUsername)} (password ${mask(config.ampPassword)})`,
    )
    try {
      const res = await this.ampFetch('/api/Auth/login', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json',
        },
        body: JSON.stringify({
          username: config.ampUsername,
          password: config.ampPassword,
        }),
        timeoutMs: 8000,
      })
      if (res.status === 401) {
        const said = await res.text().catch(() => '')
        this.logger.warn(`AMP refused the sign-in: ${said || '(no reason given)'}`)
        throw new Error(
          'AMP rejected the username or password (or the account is suspended)',
        )
      }
      if (res.status === 429)
        throw new Error('AMP is temporarily blocking sign-ins from this address')
      if (!res.ok) throw new Error(`AMP sign-in returned HTTP ${res.status}`)
      const body = (await res.json()) as Record<string, unknown>
      const session = tokenFrom(body)
      if (!session) {
        const said = JSON.stringify(body).toLowerCase()
        if (said.includes('passkey'))
          throw new Error(
            'AMP wants a passkey for this account. Use an account without one.',
          )
        if (said.includes('password'))
          throw new Error(
            "AMP wants this account's password changed. Sign in to the panel as it once and set a new one.",
          )
        throw new Error("AMP sign-in didn't return a session token")
      }
      this.session = session
      this.logger.log(
        `Signed in; session valid until ${new Date(session.expires).toISOString()}`,
      )
      return session.token
    } catch (err) {
      this.lastLoginError = (err as Error).message
      this.logger.error(`Sign-in failed: ${this.lastLoginError} (next try in 60s)`)
      this.loginBlockedUntil = Date.now() + 60_000
      throw err
    }
  }

  private async renew(old: string): Promise<string> {
    try {
      const res = await this.ampFetch('/api/Auth/renew', {
        method: 'POST',
        headers: { authorization: `Bearer ${old}` },
        timeoutMs: 5000,
      })
      const session = res.ok
        ? tokenFrom((await res.json()) as Record<string, unknown>)
        : null
      if (session) {
        this.session = session
        return session.token
      }
      this.logger.log(
        `Renewing the session failed (HTTP ${res.status}); signing in again`,
      )
    } catch (err) {
      this.logger.log(
        `Renewing the session failed (${(err as Error).message}); signing in again`,
      )
    }
    return this.login()
  }

  private async token(): Promise<string> {
    const session = this.session
    if (session && session.expires - Date.now() > 5 * 60_000)
      return session.token
    if (session && session.expires > Date.now())
      return this.renew(session.token)
    return this.login()
  }

  private async get<T>(path: string, retried = false): Promise<T> {
    const res = await this.ampFetch(path, {
      headers: {
        authorization: `Bearer ${await this.token()}`,
        accept: 'application/json',
      },
      timeoutMs: 5000,
    })
    if (res.status === 401 && !retried) {
      this.logger.log(`${path} said the session is no longer valid; signing in again`)
      this.session = null // revoked or expired early; sign in again once
      return this.get<T>(path, true)
    }
    if (res.status === 403)
      throw new AmpHttpError(403, `The AMP account isn't allowed to read ${path}`)
    if (!res.ok)
      throw new AmpHttpError(res.status, `AMP ${path} returned HTTP ${res.status}`)
    return (await res.json()) as T
  }

  // ---- starting servers ------------------------------------------------------

  /**
   * Asks AMP to start a stopped server. Needs power.start on the shard. AMP
   * answers straight away; the server then takes a while to come up.
   */
  async startShard(shardId: string, retried = false): Promise<StartResult> {
    let res: Response
    try {
      res = await this.ampFetch(`/api/Shards/${shardId}/start`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${await this.token()}`,
          accept: 'application/json',
        },
        timeoutMs: 10_000,
      })
    } catch (err) {
      return { ok: false, reason: 'unreachable', detail: (err as Error).message }
    }
    if (res.status === 401 && !retried) {
      this.session = null
      return this.startShard(shardId, true)
    }
    if (res.ok) {
      this.logger.log(`Asked AMP to start shard ${shardId}`)
      return { ok: true }
    }
    const detail = (await res.text().catch(() => '')).slice(0, 300)
    this.logger.warn(
      `AMP refused to start shard ${shardId}: HTTP ${res.status} ${detail}`,
    )
    if (res.status === 403) return { ok: false, reason: 'not-allowed', detail }
    if (res.status === 409) return { ok: false, reason: 'refused', detail }
    if (res.status === 503) return { ok: false, reason: 'unreachable', detail }
    return { ok: false, reason: 'failed', detail: `HTTP ${res.status}` }
  }

  // ---- reading servers -------------------------------------------------------

  /** One server's status and player count, asked of AMP now. */
  private async readStatus(shard: AmpShard): Promise<LiveStatus> {
    const state = await this.get<ShardState>(`/api/Shards/${shard.id}/state`).catch(
      () => null,
    )
    const status = statusOf(shard, state)
    let players: Players | null = null
    if (status === 'online') {
      const samples = await this.get<MetricsSample[]>(
        `/api/Shards/${shard.id}/metrics?minutes=1`,
      ).catch(() => [])
      const last = samples.at(-1)
      if (last && last.activeUsers >= 0)
        players = { online: last.activeUsers, max: last.maxUsers }
    }
    return { status, players }
  }

  private async load(): Promise<AmpSnapshot> {
    if (!this.base || !config.ampUsername || !config.ampPassword) {
      return {
        ok: false,
        error: "AMP_URL, AMP_USERNAME and AMP_PASSWORD aren't all set",
      }
    }
    try {
      const shards = (await this.get<AmpShard[]>('/api/Shards')).filter(
        shard => !shard.deleted,
      )
      // Addresses are a nice-to-have: if this one call fails, still show status.
      const endpoints = await this.get<Record<string, ShardEndpoint[]>>(
        '/api/Shards/endpoints',
      ).catch(() => ({}) as Record<string, ShardEndpoint[]>)
      const infos = await Promise.all(
        shards.map(
          async (shard): Promise<ShardInfo> => ({
            shard,
            ...(await this.readStatus(shard)),
            ...pickAddresses(endpoints[shard.id]),
          }),
        ),
      )
      return { ok: true, shards: infos }
    } catch (err) {
      this.logger.error(`Couldn't load servers: ${(err as Error).message}`)
      return { ok: false, error: (err as Error).message }
    }
  }

  /** Drop the cached snapshot, so the next page load asks AMP again (e.g. right after a start). */
  forgetSnapshot() {
    this.cache = null
  }

  /** Every shard with its status, players and addresses. Cached for 15 seconds. */
  snapshot(): Promise<AmpSnapshot> {
    if (this.cache && Date.now() - this.cache.at < 15_000)
      return Promise.resolve(this.cache.snapshot)
    this.inflight ??= this.load()
      .then(snapshot => {
        this.cache = { at: Date.now(), snapshot }
        return snapshot
      })
      .finally(() => {
        this.inflight = null
      })
    return this.inflight
  }

  /**
   * One server's status straight from AMP, bypassing the 15-second snapshot.
   * For watching a server while it starts. Requests that arrive while one is
   * already in flight share its answer (nothing is kept afterwards), so many
   * people watching the same server still cost AMP one request at a time.
   * The answer is also written into the snapshot, so the next page load agrees.
   */
  liveStatus(shard: AmpShard): Promise<LiveStatus> {
    let pending = this.liveInflight.get(shard.id)
    if (!pending) {
      pending = this.readStatus(shard)
        .then(live => {
          const snapshot = this.cache?.snapshot
          const info = snapshot?.ok
            ? snapshot.shards.find(info => info.shard.id === shard.id)
            : undefined
          if (info) Object.assign(info, live)
          return live
        })
        .finally(() => this.liveInflight.delete(shard.id))
      this.liveInflight.set(shard.id, pending)
    }
    return pending
  }

  /**
   * Every setting AMP shows for a server, secrets included but still masked the
   * way AMP masks them. Needs the account to hold settings.read on the shard.
   * Cached for 60 seconds.
   */
  async shardSettings(shardId: string): Promise<AmpSetting[]> {
    const hit = this.settingsCache.get(shardId)
    if (hit && Date.now() - hit.at < 60_000) return hit.list
    const raw = await this.get<EffectiveSetting[]>(`/api/Shards/${shardId}/settings`)
    const list = raw.map(
      (setting): AmpSetting => ({
        fieldName: setting.spec.fieldName,
        displayName: setting.spec.displayName || setting.spec.fieldName,
        category: setting.spec.category ?? '',
        inputType: (setting.spec.inputType ?? '').toLowerCase(),
        enumValues: setting.spec.enumValues ?? {},
        value: setting.value ?? '',
        secret:
          Boolean(setting.spec.isSecret) ||
          (setting.spec.inputType ?? '').toLowerCase() === 'password',
      }),
    )
    this.settingsCache.set(shardId, { at: Date.now(), list })
    return list
  }

  /**
   * One folder of a server's files, relative to its working directory. Needs
   * files.read on that folder (AMP can grant it on a single folder). Cached for
   * five minutes, failures included, so a missing folder isn't asked for on
   * every page load.
   */
  async shardFiles(shardId: string, path: string): Promise<AmpFile[]> {
    const key = `${shardId}\0${path}`
    const hit = this.filesCache.get(key)
    if (hit && Date.now() - hit.at < 300_000) {
      if (hit.result instanceof Error) throw hit.result
      return hit.result
    }
    try {
      const list = await this.get<AmpFile[]>(
        `/api/shards/${shardId}/files?path=${encodeURIComponent(path)}`,
      )
      this.filesCache.set(key, { at: Date.now(), result: list })
      return list
    } catch (err) {
      this.filesCache.set(key, { at: Date.now(), result: err as Error })
      throw err
    }
  }
}
