// Small JSON helpers for the dashboard's own API.

export class ApiFailure extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly body: Record<string, unknown>,
  ) {
    super(message)
  }
}

async function request<T>(
  method: string,
  url: string,
  body?: unknown,
): Promise<T> {
  const init: RequestInit = {
    method,
    credentials: 'same-origin',
    headers: { accept: 'application/json' },
  }
  if (body instanceof FormData) init.body = body
  else if (body !== undefined) {
    init.body = JSON.stringify(body)
    ;(init.headers as Record<string, string>)['content-type'] =
      'application/json'
  }
  const res = await fetch(url, init)
  if (res.status === 204) return undefined as T
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>
  if (!res.ok) {
    const message =
      typeof data.error === 'string'
        ? data.error
        : `Something went wrong (HTTP ${res.status}).`
    throw new ApiFailure(message, res.status, data)
  }
  return data as T
}

export const api = {
  get: <T>(url: string) => request<T>('GET', url),
  post: <T = void>(url: string, body?: unknown) =>
    request<T>('POST', url, body ?? {}),
  put: <T = void>(url: string, body?: unknown) =>
    request<T>('PUT', url, body ?? {}),
  delete: <T = void>(url: string) => request<T>('DELETE', url),
}

/** What went wrong, for showing to people. */
export function errorText(err: unknown): string {
  return err instanceof Error ? err.message : 'Something went wrong.'
}
