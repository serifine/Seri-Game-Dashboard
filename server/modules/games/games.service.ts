// Applies game profiles (see game-profiles.ts) to servers: reads the profile,
// AMP's settings and the server's mods, and works out what its card shows.
import { Injectable } from '@nestjs/common'
import type { Badge, Card, Mod, ModList, ModStatus } from '@shared/types'
import {
  AmpApiService,
  AmpHttpError,
  type AmpSetting,
} from '@/providers/amp-api-service'
import { DatabaseService } from '@/providers/database-service'
import { SteamApiService } from '@/providers/steam-api-service'
import {
  defaultProfileText,
  parseProfile,
  passwordFrom,
  profileSettingKey,
  resolveRef,
  SettingIndex,
  type ModSource,
  type Profile,
} from './game-profiles'

/** Everything a game profile adds to one card. */
export type ProfileExtras = {
  /** Problems worth telling the admin about. */
  notes: string[]
  badges: Badge[]
  settings: Card['settings']
  mods: ModList | null
  password: string | null
  ampSettings: AmpSetting[] | null
}

const modsBadge = (modList: ModList): Badge => ({
  kind: 'mods',
  text: `${modList.count} mod${modList.count === 1 ? '' : 's'}`,
})

const noMods = (error: string): ModList => ({
  mods: [],
  count: 0,
  error,
  source: null,
})

@Injectable()
export class GamesService {
  private readonly resolvedFolders = new Map<
    string,
    { at: number; path: string | null }
  >()

  constructor(
    private readonly db: DatabaseService,
    private readonly amp: AmpApiService,
    private readonly steam: SteamApiService,
  ) {}

  // ---- profiles ----------------------------------------------------------------

  /** Your saved profile for a game, or the built-in one, or null when there's neither. */
  async profileText(
    slug: string,
  ): Promise<{ text: string | null; saved: boolean }> {
    const saved = await this.db.getSetting(profileSettingKey(slug))
    return saved
      ? { text: saved, saved: true }
      : { text: defaultProfileText(slug), saved: false }
  }

  async loadProfiles(slugs: string[]): Promise<Map<string, Profile | null>> {
    const unique = [...new Set(slugs)]
    const texts = await Promise.all(unique.map(slug => this.profileText(slug)))
    return new Map(
      unique.map((slug, index) => [
        slug,
        texts[index].text ? parseProfile(texts[index].text!).profile : null,
      ]),
    )
  }

  /** Saves a profile, or deletes yours (back to the built-in one) when text is empty. */
  async saveProfileText(slug: string, text: string) {
    await this.db.setSetting(profileSettingKey(slug), text)
  }

  /** Everything a game profile adds to one card: badges, settings, mods and the password. */
  async applyProfile(
    shardId: string,
    profile: Profile | null,
  ): Promise<ProfileExtras> {
    const out: ProfileExtras = {
      notes: [],
      badges: [],
      settings: [],
      mods: null,
      password: null,
      ampSettings: null,
    }
    if (!profile) return out

    let settingIndex: SettingIndex | null = null
    try {
      out.ampSettings = await this.amp.shardSettings(shardId)
      settingIndex = new SettingIndex(out.ampSettings)
    } catch (err) {
      out.notes.push(
        `Can't read its AMP settings (${(err as Error).message}). Give the AMP account settings.read.`,
      )
    }
    if (profile.mods) {
      out.mods = await this.modsFor(shardId, profile.mods, settingIndex)
      if (out.mods.error) out.notes.push(out.mods.error)
    }
    const mods = out.mods
    if (settingIndex) {
      const password = passwordFrom(profile, settingIndex)
      out.password = password.value
      if (password.masked)
        out.notes.push(
          `AMP hides the "${profile.password}" setting, so type the password in its Edit page instead.`,
        )
      else if (profile.password && !password.found)
        out.notes.push(
          `It has no "${profile.password}" setting to read the password from.`,
        )
      for (const badge of profile.badges) {
        if (badge.kind === 'mods') {
          if (mods && mods.count > 0) out.badges.push(modsBadge(mods))
        } else {
          const shown = resolveRef(badge.ref, settingIndex)
          if (shown)
            out.badges.push({
              kind: 'setting',
              text: shown.value,
              title: shown.label,
            })
        }
      }
      out.settings = profile.settings.flatMap(ref => resolveRef(ref, settingIndex!) ?? [])
    } else if (
      mods &&
      mods.count > 0 &&
      profile.badges.some(badge => badge.kind === 'mods')
    ) {
      out.badges.push(modsBadge(mods))
    }
    return out
  }

  // ---- mods ----------------------------------------------------------------------

  async modsFor(
    shardId: string,
    source: ModSource,
    settingIndex: SettingIndex | null,
  ): Promise<ModList> {
    let list: ModList
    if (source.kind === 'folder') list = await this.folderMods(shardId, source)
    else if (!settingIndex)
      list = noMods(
        "Can't read this server's settings, so its workshop mods are unknown.",
      )
    else list = await this.workshopMods(source, settingIndex)
    const order: Record<ModStatus, number> = {
      loaded: 0,
      installed: 0,
      unknown: 1,
      'not-loaded': 2,
    }
    list.mods.sort(
      (first, second) =>
        order[first.status] - order[second.status] ||
        first.name.localeCompare(second.name, undefined, {
          sensitivity: 'base',
        }),
    )
    return list
  }

  /**
   * Finds a mods folder. AMP keeps each game under its own subfolders (often
   * the game's name and Steam app ID), so if the path isn't at the top level we
   * look for it up to two folders down. The answer is remembered for an hour.
   */
  private async findFolder(
    shardId: string,
    path: string,
  ): Promise<string | null> {
    const key = `${shardId}\u0000${path}`
    const hit = this.resolvedFolders.get(key)
    if (hit && Date.now() - hit.at < 3_600_000) return hit.path
    const exists = async (folder: string) => {
      try {
        await this.amp.shardFiles(shardId, folder)
        return true
      } catch (err) {
        if (err instanceof AmpHttpError && err.status === 403) throw err
        return false
      }
    }
    const subfolders = async (folder: string) => {
      try {
        return (await this.amp.shardFiles(shardId, folder)).filter(
          file =>
            file.isDirectory && !file.isLink && !file.name.startsWith('.'),
        )
      } catch {
        return []
      }
    }
    let found: string | null = null
    if (await exists(path)) found = path
    else {
      search: for (const top of (await subfolders('')).slice(0, 15)) {
        if (await exists(`${top.name}/${path}`)) {
          found = `${top.name}/${path}`
          break
        }
        for (const inner of (await subfolders(top.name)).slice(0, 15)) {
          if (await exists(`${top.name}/${inner.name}/${path}`)) {
            found = `${top.name}/${inner.name}/${path}`
            break search
          }
        }
      }
    }
    this.resolvedFolders.set(key, { at: Date.now(), path: found })
    return found
  }

  private async folderMods(
    shardId: string,
    source: { path: string; extensions: string[] },
  ): Promise<ModList> {
    try {
      const path = await this.findFolder(shardId, source.path)
      if (!path)
        return noMods(`Couldn't find a "${source.path}" folder on this server.`)
      const entries = await this.amp.shardFiles(shardId, path)
      const mods = entries
        .filter(file => !file.name.startsWith('.'))
        .filter(
          file =>
            file.isDirectory ||
            !source.extensions.length ||
            source.extensions.some(extension =>
              file.name.toLowerCase().endsWith(extension),
            ),
        )
        .map(
          (file): Mod => ({
            name: file.isDirectory
              ? file.name
              : file.name.replace(/\.[^.]+$/, ''),
            url: null,
            status: 'installed',
          }),
        )
      return { mods, count: mods.length, error: null, source: path }
    } catch (err) {
      if (err instanceof AmpHttpError && err.status === 403)
        return noMods(
          `The AMP account can't read this server's files. Give it files.read on the ${source.path} folder.`,
        )
      return noMods((err as Error).message)
    }
  }

  private async workshopMods(
    source: { setting: string; loaded: string | null },
    settingIndex: SettingIndex,
  ): Promise<ModList> {
    const itemsSetting = settingIndex.find(source.setting)
    if (!itemsSetting) return noMods(`This server has no "${source.setting}" setting.`)
    const ids = [
      ...new Set(
        itemsSetting.value.split(/[^0-9]+/).filter(id => id.length >= 3),
      ),
    ]
    const loadedSetting = source.loaded ? settingIndex.find(source.loaded) : undefined
    // Zomboid writes Build 42 mod IDs with a leading backslash.
    const loaded = loadedSetting
      ? new Set(
          loadedSetting.value
            .split(/[;,]/)
            .map(modId => modId.trim().replace(/^\\+/, '').toLowerCase())
            .filter(Boolean),
        )
      : null
    const items = await this.steam.workshopItems(ids)
    const matched = new Set<string>()
    const mods = ids.map((id): Mod => {
      const item = items.get(id)!
      let status: ModStatus = 'installed'
      if (loaded) {
        const hits = item.modIds.filter(modId => loaded.has(modId))
        hits.forEach(modId => matched.add(modId))
        status = hits.length
          ? 'loaded'
          : item.modIds.length
            ? 'not-loaded'
            : 'unknown'
      }
      return {
        name: item.title ?? `Workshop item ${id}`,
        url: `https://steamcommunity.com/sharedfiles/filedetails/?id=${id}`,
        status,
      }
    })
    // Mods switched on that no workshop item claims (local mods, or a page
    // that doesn't list its mod IDs).
    for (const modId of loaded ?? [])
      if (!matched.has(modId))
        mods.push({ name: modId, url: null, status: 'loaded' })
    // One workshop item can hold several mods, so count what Load Mods switches on.
    return {
      mods,
      count: loaded ? loaded.size : ids.length,
      error: null,
      source: null,
    }
  }
}
