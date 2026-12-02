// Per-game display rules ("game profiles"): which AMP setting holds the join
// password, which badges a card shows, which settings the details window
// lists, and where to find the server's mods.
//
// A profile is a few lines of text, edited on the admin page:
//
//   password  Server Password
//   badge     mods
//   badge     World Preset
//   setting   Crossplay = Enable Crossplay
//   setting   Safehouse claim after = Game Days For Safehouse | suffix days | if Allow Safehouse Respawn
//   mods      folder BepInEx/plugins | only .dll
//   mods      workshop Install Workshop Items | loaded Load Mods
//
// Settings are named the way AMP shows them, or by their field name, without
// regard to case. "Name (Category)" also works when two settings share a name.

import type { AmpSetting } from '@/providers/amp-api-service'

// ---- the profile format -------------------------------------------------------

export type SettingRef = {
  /** What to call it on the page. Defaults to AMP's name for the setting. */
  label: string | null
  name: string
  /** Appended to the value, e.g. "days". */
  suffix: string
  /** Only show it when this other setting is switched on (or off, with "if not"). */
  condition: { name: string; negate: boolean } | null
}

export type ModSource =
  | { kind: 'folder'; path: string; extensions: string[] }
  | { kind: 'workshop'; setting: string; loaded: string | null }

export type Profile = {
  password: string | null
  badges: ({ kind: 'mods' } | { kind: 'setting'; ref: SettingRef })[]
  settings: SettingRef[]
  mods: ModSource | null
}

export type ParseResult = { profile: Profile; errors: string[] }

function parseRef(
  main: string,
  options: string[],
  errors: string[],
  line: number,
): SettingRef | null {
  const equals = main.indexOf('=')
  const label = equals > 0 ? main.slice(0, equals).trim() : null
  const name = (equals > 0 ? main.slice(equals + 1) : main).trim()
  if (!name) {
    errors.push(`Line ${line}: name a setting.`)
    return null
  }
  const ref: SettingRef = {
    label: label || null,
    name,
    suffix: '',
    condition: null,
  }
  for (const option of options) {
    let match: RegExpExecArray | null
    if ((match = /^suffix\s+(.+)$/i.exec(option))) ref.suffix = match[1].trim()
    else if ((match = /^if\s+not\s+(.+)$/i.exec(option)))
      ref.condition = { name: match[1].trim(), negate: true }
    else if ((match = /^if\s+(.+)$/i.exec(option)))
      ref.condition = { name: match[1].trim(), negate: false }
    else
      errors.push(
        `Line ${line}: "${option}" isn't an option. Use "suffix …", "if …" or "if not …".`,
      )
  }
  return ref
}

export function parseProfile(text: string): ParseResult {
  const profile: Profile = {
    password: null,
    badges: [],
    settings: [],
    mods: null,
  }
  const errors: string[] = []
  text.split(/\r?\n/).forEach((rawLine, lineIndex) => {
    const line = lineIndex + 1
    const trimmed = rawLine.trim()
    if (!trimmed || trimmed.startsWith('#')) return
    const parts = /^(\w+)\s*(.*)$/.exec(trimmed)
    const keyword = parts?.[1].toLowerCase() ?? ''
    const [main, ...options] = (parts?.[2] ?? '')
      .split('|')
      .map(part => part.trim())
    switch (keyword) {
      case 'password':
        if (!main)
          errors.push(`Line ${line}: name the setting that holds the password.`)
        else profile.password = main
        break
      case 'badge':
        if (main.toLowerCase() === 'mods' && !options.length)
          profile.badges.push({ kind: 'mods' })
        else {
          const ref = parseRef(main, options, errors, line)
          if (ref) profile.badges.push({ kind: 'setting', ref })
        }
        break
      case 'setting': {
        const ref = parseRef(main, options, errors, line)
        if (ref) profile.settings.push(ref)
        break
      }
      case 'mods': {
        const source = /^(folder|workshop)\s+(.+)$/i.exec(main)
        if (!source) {
          errors.push(
            `Line ${line}: use "mods folder <path>" or "mods workshop <setting>".`,
          )
          break
        }
        if (source[1].toLowerCase() === 'folder') {
          const extensions: string[] = []
          for (const option of options) {
            const only = /^only\s+(.+)$/i.exec(option)
            if (only)
              extensions.push(
                ...only[1]
                  .split(/[\s,]+/)
                  .filter(Boolean)
                  .map(extension =>
                    (extension.startsWith('.')
                      ? extension
                      : `.${extension}`
                    ).toLowerCase(),
                  ),
              )
            else
              errors.push(
                `Line ${line}: "${option}" isn't an option for a mods folder. Use "only .dll".`,
              )
          }
          const path = source[2].trim().replace(/^\/+|\/+$/g, '')
          if (path.split('/').includes('..'))
            errors.push(`Line ${line}: the mods folder can't contain "..".`)
          else profile.mods = { kind: 'folder', path, extensions }
        } else {
          let loaded: string | null = null
          for (const option of options) {
            const loadedSetting = /^loaded\s+(.+)$/i.exec(option)
            if (loadedSetting) loaded = loadedSetting[1].trim()
            else
              errors.push(
                `Line ${line}: "${option}" isn't an option for workshop mods. Use "loaded <setting>".`,
              )
          }
          profile.mods = { kind: 'workshop', setting: source[2].trim(), loaded }
        }
        break
      }
      default:
        errors.push(
          `Line ${line}: start the line with password, badge, setting or mods.`,
        )
    }
  })
  return { profile, errors }
}

// ---- built-in profiles ----------------------------------------------------------

/** Used for a game until you save your own profile for it on the admin page. */
const DEFAULTS: { match: RegExp; text: string }[] = [
  {
    match: /valheim/i,
    text: `# Valheim
password  ServerName
badge     mods
badge     World Preset
setting   World Preset
setting   Crossplay Enabled = Enable Crossplay
setting   Server Name
setting   World Name
mods      folder BepInEx/plugins | only .dll
`,
  },
  {
    match: /zomboid/i,
    text: `# Project Zomboid
password  PublicName
badge     mods
setting   Maps
setting   Nighttime Length (Sandbox)
setting   Announce Player Death
setting   Allow Player Safehouses
setting   Allow Safehouse Respawn
setting   Can Claim Safehouse After = Game Days For Safehouse | suffix days | if Allow Safehouse Respawn
setting   Require Sleep | if Allow Sleep
setting   Enable Beta Branch
mods      workshop WorkshopItems | loaded Mods
`,
  },
]

export function defaultProfileText(slug: string): string | null {
  return DEFAULTS.find(entry => entry.match.test(slug))?.text ?? null
}

export function profileSettingKey(slug: string): string {
  return `game_profile:${slug}`
}

export function validSlug(slug: string): boolean {
  return /^[a-z0-9][a-z0-9._-]{0,63}$/i.test(slug)
}

// ---- reading settings -------------------------------------------------------------

const normalize = (name: string) =>
  name.toLowerCase().replace(/\s+/g, ' ').trim()

export class SettingIndex {
  private byName = new Map<string, AmpSetting>()
  constructor(public readonly all: AmpSetting[]) {
    // Later names don't replace earlier ones, so field names (unique) win.
    const add = (name: string, setting: AmpSetting) => {
      if (name && !this.byName.has(normalize(name)))
        this.byName.set(normalize(name), setting)
    }
    for (const setting of all) add(setting.fieldName, setting)
    for (const setting of all) add(setting.displayName, setting)
    for (const setting of all)
      if (setting.category)
        add(`${setting.displayName} (${setting.category})`, setting)
  }
  find(name: string): AmpSetting | undefined {
    return this.byName.get(normalize(name))
  }
}

const truthy = (value: string) =>
  /^(true|1|yes|on|enabled)$/i.test(value.trim())

function isCheckbox(setting: AmpSetting): boolean {
  return (
    setting.inputType === 'checkbox' ||
    setting.inputType === 'bool' ||
    setting.inputType === 'boolean'
  )
}

/** A setting's value as people should see it, or null to leave it out. Never reveals secrets. */
export function displayValue(setting: AmpSetting): string | null {
  if (setting.secret) return null
  const value = setting.value.trim()
  if (isCheckbox(setting)) return truthy(value) ? 'Yes' : 'No'
  if (!value) return null
  return setting.enumValues[value] || value
}

export type ShownSetting = { label: string; value: string }

/** Resolves one setting reference, or null when it's missing, empty, secret or its condition is off. */
export function resolveRef(
  ref: SettingRef,
  settings: SettingIndex,
): ShownSetting | null {
  if (ref.condition) {
    const condition = settings.find(ref.condition.name)
    const on = condition ? truthy(condition.value) : false
    if (on === ref.condition.negate) return null
  }
  const setting = settings.find(ref.name)
  if (!setting) return null
  const value = displayValue(setting)
  if (value === null) return null
  return {
    label: ref.label ?? setting.displayName,
    value: ref.suffix ? `${value} ${ref.suffix}` : value,
  }
}

/** AMP masks passwords with asterisks; only a real value counts. */
export function passwordFrom(
  profile: Profile,
  settings: SettingIndex,
): { value: string | null; masked: boolean; found: boolean } {
  if (!profile.password) return { value: null, masked: false, found: false }
  const setting = settings.find(profile.password)
  if (!setting) return { value: null, masked: false, found: false }
  const value = setting.value.trim()
  if (!value) return { value: null, masked: false, found: true }
  if (/^\*+$/.test(value)) return { value: null, masked: true, found: true }
  return { value, masked: false, found: true }
}

/** "minecraft-java" → "Minecraft Java", for servers you haven't named a game for. */
export function prettySlug(slug: string): string {
  return slug
    .replace(/[-_]+/g, ' ')
    .replace(/\b\w/g, letter => letter.toUpperCase())
    .trim()
}
