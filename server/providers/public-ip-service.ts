import { Injectable } from '@nestjs/common'
import { config } from '@/config'
import { DatabaseService } from './database-service'

@Injectable()
export class PublicIpService {
  private cached: { at: number; ip: string } | null = null

  constructor(private readonly db: DatabaseService) {}

  /**
   * The address friends should connect to. A manual override (for example a
   * DDNS hostname) wins; otherwise we ask an IP-check service every 5 minutes.
   */
  async publicAddress(): Promise<{ address: string | null; source: string }> {
    const override = await this.db.getSetting('address_override')
    if (override) return { address: override, source: 'manual' }
    const cached = this.cached
    if (cached && Date.now() - cached.at < 5 * 60_000)
      return { address: cached.ip, source: 'lookup' }
    try {
      const res = await fetch(config.ipLookupUrl, {
        signal: AbortSignal.timeout(4000),
      })
      const ip = (await res.text()).trim()
      if (!res.ok || !/^[0-9a-f.:]{3,45}$/i.test(ip))
        throw new Error('bad response')
      this.cached = { at: Date.now(), ip }
      return { address: ip, source: 'lookup' }
    } catch {
      // Keep showing the last known IP if the lookup service hiccups.
      return {
        address: cached?.ip ?? null,
        source: cached ? 'lookup (stale)' : 'unavailable',
      }
    }
  }
}
