// All configuration comes from environment variables so the same image works
// for local development and on the HexOS box.
import type { LogLevel } from '@nestjs/common'

const env = process.env

function bool(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined || value === '') return fallback
  return ['1', 'true', 'yes', 'on'].includes(value.toLowerCase())
}

/**
 * LOG_LEVEL=debug shows every AMP request and reply in full (secrets masked);
 * the default, info, shows one line per request and anything that went wrong.
 */
function logLevels(level: string): LogLevel[] {
  const all: LogLevel[] = ['fatal', 'error', 'warn', 'log', 'debug', 'verbose']
  const upTo: Record<string, LogLevel> = {
    error: 'error',
    warn: 'warn',
    info: 'log',
    log: 'log',
    debug: 'debug',
    verbose: 'verbose',
  }
  return all.slice(0, all.indexOf(upTo[level] ?? 'log') + 1)
}

export const config = {
  /** The one port the dashboard listens on; cloudflared points here. */
  port: Number(env.PORT ?? 9550),
  /**
   * Turns on the admin pages, and makes every visitor an admin. Only for a
   * copy you run yourself (pointed at the same database), never the one
   * Cloudflare serves. Requests that came through Cloudflare are never
   * treated as admin, even with this on.
   */
  enableAdmin: bool(env.ENABLE_ADMIN, false),
  /** Your own Postgres, e.g. postgres://dashboard_app:secret@192.168.1.10:5432/game-dashboard. Required. */
  databaseUrl: env.DATABASE_URL ?? '',
  /** Your AMP 3 panel, e.g. http://10.50.20.10:8443 */
  ampUrl: (env.AMP_URL ?? '').replace(/\/$/, ''),
  /** A dedicated AMP account that can only view servers (see README). */
  ampUsername: env.AMP_USERNAME ?? '',
  ampPassword: env.AMP_PASSWORD ?? '',
  /** Service that returns your public IP as plain text. */
  ipLookupUrl: env.IP_LOOKUP_URL ?? 'https://api.ipify.org',
  maxUploadBytes: Number(env.MAX_UPLOAD_MB ?? 5) * 1024 * 1024,
  /** Production serves the built files in dist/; anything else runs Vite's dev server. */
  production: env.NODE_ENV === 'production',
  /** Where dist/ (production) or client/ (development) is found. */
  root: process.cwd(),
  logLevel: (env.LOG_LEVEL ?? 'info').toLowerCase(),
  logLevels: logLevels((env.LOG_LEVEL ?? 'info').toLowerCase()),
}

/** Problems that stop the app starting at all. AMP settings are checked later, so the admin page can explain them. */
export function validateEnvironmentConfig(): string[] {
  const errors: string[] = []
  if (!config.databaseUrl)
    errors.push(
      'DATABASE_URL: point it at your Postgres database, e.g. postgres://dashboard_app:secret@192.168.1.10:5432/game-dashboard',
    )
  return errors
}
