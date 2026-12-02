// Keeps secrets out of the logs.

const SECRET_KEYS =
  /^(password|token|sessionid|remembermetoken|authorization|secret|apikey|key)$/i

/** Mask a secret but keep enough to tell values apart: its length. */
export function mask(value: unknown): string {
  return typeof value === 'string'
    ? `<hidden, ${value.length} chars>`
    : '<hidden>'
}

/** Deep copy of a JSON value with anything secret-looking masked. */
export function redact(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redact)
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [
        key,
        SECRET_KEYS.test(key) ? mask(entry) : redact(entry),
      ]),
    )
  }
  return value
}

/** A URL path with secret query parameters (e.g. ?key=) masked. */
export function safePath(url: URL): string {
  if (!url.search) return url.pathname
  const query = new URLSearchParams(url.search)
  for (const key of [...query.keys()])
    if (SECRET_KEYS.test(key)) query.set(key, '***')
  return `${url.pathname}?${query}`
}

/** A message followed by a pretty-printed value, for debug logs. */
export function withDetail(msg: string, detail: unknown): string {
  if (detail === undefined) return msg
  return `${msg}\n${typeof detail === 'string' ? detail : JSON.stringify(detail, null, 2)}`
}
