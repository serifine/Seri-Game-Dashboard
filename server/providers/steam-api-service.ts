// Steam lookups: header artwork and workshop item titles. Done by the
// dashboard rather than the browser, so friends' IPs never go to Steam and the
// page's strict CSP holds.
import { Injectable, Logger } from '@nestjs/common'

export type WorkshopItem = { title: string | null; modIds: string[] }
export type Image = { mime: string; data: Uint8Array }

@Injectable()
export class SteamApiService {
  private readonly logger = new Logger(SteamApiService.name)
  private readonly art = new Map<string, { at: number; image: Image | null }>()
  private readonly workshop = new Map<
    string,
    { at: number; ok: boolean; item: WorkshopItem }
  >()

  /** Steam's header image for an app. Cached for a day (an hour when Steam had nothing). */
  async headerArt(appId: string): Promise<Image | null> {
    const hit = this.art.get(appId)
    if (hit && Date.now() - hit.at < (hit.image ? 86_400_000 : 3_600_000))
      return hit.image
    let image: Image | null = null
    try {
      const res = await fetch(
        `https://cdn.cloudflare.steamstatic.com/steam/apps/${appId}/header.jpg`,
        { signal: AbortSignal.timeout(5000) },
      )
      const mime = res.headers.get('content-type') ?? ''
      if (res.ok && mime.startsWith('image/'))
        image = { mime, data: new Uint8Array(await res.arrayBuffer()) }
    } catch {
      /* no artwork is fine */
    }
    this.art.set(appId, { at: Date.now(), image })
    return image
  }

  /** Workshop titles and the mod IDs each item lists. Kept for a day (an hour when Steam didn't answer). */
  async workshopItems(ids: string[]): Promise<Map<string, WorkshopItem>> {
    const fresh = (id: string) => {
      const hit = this.workshop.get(id)
      return hit && Date.now() - hit.at < (hit.ok ? 86_400_000 : 3_600_000)
    }
    const missing = ids.filter(id => !fresh(id))
    for (let start = 0; start < missing.length; start += 100) {
      const batch = missing.slice(start, start + 100)
      const body = new URLSearchParams({ itemcount: String(batch.length) })
      batch.forEach((id, index) => body.set(`publishedfileids[${index}]`, id))
      try {
        const res = await fetch(
          'https://api.steampowered.com/ISteamRemoteStorage/GetPublishedFileDetails/v1/',
          { method: 'POST', body, signal: AbortSignal.timeout(8000) },
        )
        if (!res.ok) throw new Error(`Steam returned HTTP ${res.status}`)
        const data = (await res.json()) as {
          response?: {
            publishedfiledetails?: {
              publishedfileid: string
              result: number
              title?: string
              description?: string
            }[]
          }
        }
        for (const details of data.response?.publishedfiledetails ?? []) {
          const ok = details.result === 1
          // Zomboid workshop pages list their mod IDs as "Mod ID: something".
          const modIds = [
            ...(details.description ?? '').matchAll(/Mod ?ID:\s*([^\r\n[\]]+)/gi),
          ].map(match => match[1].trim().toLowerCase())
          this.workshop.set(String(details.publishedfileid), {
            at: Date.now(),
            ok,
            item: { title: ok ? (details.title ?? null) : null, modIds },
          })
        }
      } catch (err) {
        this.logger.warn(
          `Couldn't look up workshop items on Steam: ${(err as Error).message}`,
        )
        for (const id of batch) {
          if (!this.workshop.has(id))
            this.workshop.set(id, {
              at: Date.now(),
              ok: false,
              item: { title: null, modIds: [] },
            })
        }
      }
    }
    return new Map(
      ids.map(id => [
        id,
        this.workshop.get(id)?.item ?? { title: null, modIds: [] },
      ]),
    )
  }
}
