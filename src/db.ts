import { SQL } from "bun";
import { config } from "./config";

if (!config.databaseUrl) {
  console.error(
    "DATABASE_URL is not set. Point it at your Postgres database, for example\n" +
      "  DATABASE_URL=postgres://dashboard_app:secret@192.168.1.10:5432/game-dashboard",
  );
  process.exit(1);
}

/** host:port/db without the password, safe to print in logs. */
export function describeDatabase(url: string): string {
  try {
    const u = new URL(url);
    return `${u.hostname}:${u.port || 5432}${u.pathname}`;
  } catch {
    return "(unparseable DATABASE_URL)";
  }
}

// A small pool is plenty for this app, and leaves room under the database
// user's CONNECTION LIMIT (10) while an old and a new container overlap.
export const sql = new SQL({ url: config.databaseUrl, max: 4 });

export type Server = {
  id: number;
  name: string;
  game: string;
  container_name: string | null;
  port: number | null;
  protocol: string;
  password: string;
  show_password: boolean;
  details: string;
  todo: string;
  env_keys: string;
  banner_image_id: number | null;
  visible: boolean;
  sort: number;
};

export type ShareLink = {
  id: number;
  key: string;
  label: string;
  created_at: Date;
  expires_at: Date | null;
  revoked_at: Date | null;
  last_used_at: Date | null;
};

export type ImageMeta = { id: number; name: string; mime: string; size: number };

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
`;

export async function migrate() {
  // The database may be rebooting at the same time as the box, so retry for
  // about a minute before giving up (Docker's restart policy then retries again).
  const target = describeDatabase(config.databaseUrl);
  for (let attempt = 1; ; attempt++) {
    try {
      await sql.unsafe(SCHEMA);
      console.log(`database ready at ${target}`);
      return;
    } catch (err) {
      if (attempt >= 30) throw err;
      console.log(`waiting for database at ${target} (${(err as Error).message})`);
      await Bun.sleep(2000);
    }
  }
}

export async function getSetting(key: string): Promise<string | null> {
  const rows = await sql`SELECT value FROM settings WHERE key = ${key}`;
  return rows[0]?.value ?? null;
}

export async function setSetting(key: string, value: string) {
  if (value === "") {
    await sql`DELETE FROM settings WHERE key = ${key}`;
  } else {
    await sql`INSERT INTO settings (key, value) VALUES (${key}, ${value})
              ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`;
  }
}

export async function listServers(onlyVisible = false): Promise<Server[]> {
  return onlyVisible
    ? await sql`SELECT * FROM servers WHERE visible ORDER BY sort, name`
    : await sql`SELECT * FROM servers ORDER BY sort, name`;
}

export async function getServer(id: number): Promise<Server | null> {
  const rows = await sql`SELECT * FROM servers WHERE id = ${id}`;
  return rows[0] ?? null;
}

export async function listImages(): Promise<ImageMeta[]> {
  return await sql`SELECT id, name, mime, octet_length(data) AS size FROM images ORDER BY id DESC`;
}

export async function getImage(id: number): Promise<{ mime: string; data: Uint8Array } | null> {
  const rows = await sql`SELECT mime, data FROM images WHERE id = ${id}`;
  return rows[0] ?? null;
}

export async function saveImage(name: string, mime: string, data: Uint8Array): Promise<number> {
  const rows = await sql`INSERT INTO images (name, mime, data) VALUES (${name}, ${mime}, ${data}) RETURNING id`;
  return rows[0].id;
}

/** Returns the link if the key is valid right now, and records that it was used. */
export async function findActiveLink(key: string): Promise<ShareLink | null> {
  if (!key || key.length > 200) return null;
  const rows = await sql`
    UPDATE share_links SET last_used_at = now()
    WHERE key = ${key} AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > now())
    RETURNING *`;
  return rows[0] ?? null;
}
