// The app's own Postgres database: your additions to AMP's servers, share
// links, uploaded images and a few settings.
import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common'
import { SQL } from 'bun'
import { config } from '@/config'

/**
 * Your additions to one AMP server: things AMP doesn't know (the join
 * password, notes, a banner) or that you want to override (name, port).
 * Servers without a row still show up, using what AMP reports.
 */
export type Server = {
  id: number
  amp_shard_id: string | null
  /** Empty means use AMP's name. */
  name: string
  game: string
  /** Overrides the port AMP reports. */
  port: number | null
  password: string
  show_password: boolean
  details: string
  todo: string
  /** AMP setting field names to show, like "World=LevelName, Seed". */
  amp_settings: string
  banner_image_id: number | null
  visible: boolean
  sort: number
}

/** The columns the admin page edits. */
export type ServerFields = Pick<
  Server,
  | 'amp_shard_id'
  | 'name'
  | 'game'
  | 'port'
  | 'password'
  | 'show_password'
  | 'details'
  | 'todo'
  | 'banner_image_id'
  | 'visible'
>

export type ShareLink = {
  id: number
  key: string
  label: string
  created_at: Date
  expires_at: Date | null
  revoked_at: Date | null
  last_used_at: Date | null
}

export type ImageMeta = { id: number; name: string; mime: string; size: number }

const SCHEMA = `
CREATE TABLE IF NOT EXISTS settings (
  key   text PRIMARY KEY,
  value text NOT NULL
);
CREATE TABLE IF NOT EXISTS images (
  id         serial PRIMARY KEY,
  name       text NOT NULL,
  mime       text NOT NULL,
  data       bytea NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS servers (
  id              serial PRIMARY KEY,
  name            text NOT NULL,
  game            text NOT NULL DEFAULT '',
  container_name  text,
  port            integer,
  protocol        text NOT NULL DEFAULT '',
  password        text NOT NULL DEFAULT '',
  show_password   boolean NOT NULL DEFAULT true,
  details         text NOT NULL DEFAULT '',
  todo            text NOT NULL DEFAULT '',
  env_keys        text NOT NULL DEFAULT '',
  banner_image_id integer REFERENCES images(id) ON DELETE SET NULL,
  visible         boolean NOT NULL DEFAULT true,
  sort            integer NOT NULL DEFAULT 0,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS share_links (
  id           serial PRIMARY KEY,
  key          text NOT NULL UNIQUE,
  label        text NOT NULL DEFAULT '',
  created_at   timestamptz NOT NULL DEFAULT now(),
  expires_at   timestamptz,
  revoked_at   timestamptz,
  last_used_at timestamptz
);
-- AMP version. container_name and env_keys are left over from the Docker
-- version and no longer read.
ALTER TABLE servers ADD COLUMN IF NOT EXISTS amp_shard_id text;
ALTER TABLE servers ADD COLUMN IF NOT EXISTS amp_settings text NOT NULL DEFAULT '';
CREATE UNIQUE INDEX IF NOT EXISTS servers_amp_shard_id ON servers (amp_shard_id);
`

/** host:port/db without the password, safe to print in logs. */
export function describeDatabase(url: string): string {
  try {
    const parsed = new URL(url)
    return `${parsed.hostname}:${parsed.port || 5432}${parsed.pathname}`
  } catch {
    return '(unparseable DATABASE_URL)'
  }
}

@Injectable()
export class DatabaseService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(DatabaseService.name)

  // A small pool is plenty for this app, and leaves room under the database
  // user's CONNECTION LIMIT (10) while an old and a new container overlap.
  private readonly sql = new SQL({ url: config.databaseUrl, max: 4 })

  /** Creates or updates the tables before the app starts taking requests. */
  async onModuleInit() {
    // The database may be rebooting at the same time as the box, so retry for
    // about a minute before giving up (Docker's restart policy then retries again).
    const target = describeDatabase(config.databaseUrl)
    for (let attempt = 1; ; attempt++) {
      try {
        await this.sql.unsafe(SCHEMA)
        this.logger.log(`Database ready at ${target}`)
        return
      } catch (err) {
        if (attempt >= 30) throw err
        this.logger.warn(
          `Waiting for database at ${target} (${(err as Error).message})`,
        )
        await Bun.sleep(2000)
      }
    }
  }

  async onModuleDestroy() {
    await this.sql.close()
  }

  // ---- settings --------------------------------------------------------------

  async getSetting(key: string): Promise<string | null> {
    const rows = await this.sql`SELECT value FROM settings WHERE key = ${key}`
    return rows[0]?.value ?? null
  }

  /** An empty value deletes the setting. */
  async setSetting(key: string, value: string) {
    if (value === '') {
      await this.sql`DELETE FROM settings WHERE key = ${key}`
    } else {
      await this.sql`INSERT INTO settings (key, value) VALUES (${key}, ${value})
                     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`
    }
  }

  // ---- servers ---------------------------------------------------------------

  async listServers(): Promise<Server[]> {
    return await this.sql`SELECT * FROM servers ORDER BY sort, name`
  }

  async getServer(id: number): Promise<Server | null> {
    const rows = await this.sql`SELECT * FROM servers WHERE id = ${id}`
    return rows[0] ?? null
  }

  /** True when another entry (not `exceptId`) is already linked to this AMP server. */
  async shardTaken(shardId: string, exceptId: number | null): Promise<boolean> {
    const rows = await this
      .sql`SELECT id FROM servers WHERE amp_shard_id = ${shardId} AND id <> ${exceptId ?? 0}`
    return rows.length > 0
  }

  async insertServer(data: ServerFields): Promise<number> {
    const [row] = await this
      .sql`INSERT INTO servers ${this.sql(data)} RETURNING id`
    return row.id
  }

  /** False when there's no such entry. */
  async updateServer(id: number, data: ServerFields): Promise<boolean> {
    const rows = await this
      .sql`UPDATE servers SET ${this.sql(data)} WHERE id = ${id} RETURNING id`
    return rows.length > 0
  }

  async deleteServer(id: number) {
    await this.sql`DELETE FROM servers WHERE id = ${id}`
  }

  // ---- images ----------------------------------------------------------------

  async listImages(): Promise<ImageMeta[]> {
    return await this
      .sql`SELECT id, name, mime, octet_length(data) AS size FROM images ORDER BY id DESC`
  }

  async getImage(
    id: number,
  ): Promise<{ mime: string; data: Uint8Array } | null> {
    const rows = await this.sql`SELECT mime, data FROM images WHERE id = ${id}`
    return rows[0] ?? null
  }

  async saveImage(name: string, mime: string, data: Uint8Array): Promise<number> {
    const rows = await this
      .sql`INSERT INTO images (name, mime, data) VALUES (${name}, ${mime}, ${data}) RETURNING id`
    return rows[0].id
  }

  async deleteImage(id: number) {
    await this.sql`DELETE FROM images WHERE id = ${id}`
  }

  // ---- share links -----------------------------------------------------------

  /** Active links first, newest first. */
  async listLinks(): Promise<ShareLink[]> {
    return await this
      .sql`SELECT * FROM share_links ORDER BY (revoked_at IS NULL) DESC, created_at DESC`
  }

  async createLink(key: string, label: string, expires: Date | null) {
    await this
      .sql`INSERT INTO share_links (key, label, expires_at) VALUES (${key}, ${label}, ${expires})`
  }

  async revokeLink(id: number) {
    await this
      .sql`UPDATE share_links SET revoked_at = now() WHERE id = ${id} AND revoked_at IS NULL`
  }

  async linkLabel(key: string): Promise<string | null> {
    const [row] = await this
      .sql`SELECT label FROM share_links WHERE key = ${key}`
    return row?.label ?? null
  }

  /** Returns the link if the key is valid right now, and records that it was used. */
  async findActiveLink(key: string): Promise<ShareLink | null> {
    if (!key || key.length > 200) return null
    const rows = await this.sql`
      UPDATE share_links SET last_used_at = now()
      WHERE key = ${key} AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > now())
      RETURNING *`
    return rows[0] ?? null
  }
}
