// Keeps cards' status and player counts current without reloading.
//   every 20 s:  all servers, from /api/status (AMP's snapshot, at most 15 s old)
//   every 2 s:   servers that are starting, stopping or updating, or that someone
//                just asked to start, from /api/servers/:id/status (asked of AMP
//                each time, no cache), until they settle
import {
  inject,
  onBeforeUnmount,
  onMounted,
  provide,
  type InjectionKey,
} from 'vue'
import {
  isChanging,
  isUp,
  type Card,
  type ServerStatus,
} from '@shared/types'

const LIVE: InjectionKey<{ watch(id: string): void }> = Symbol('live')

/** How long to keep checking after a start request, even if AMP still says "stopped". */
const WATCH_MS = 5 * 60_000

export function provideLiveStatus(cards: () => Card[]) {
  const watching = new Map<string, number>()
  let busy = false

  function apply(serverStatus: ServerStatus) {
    const card = cards().find(
      candidate => candidate.id.toLowerCase() === serverStatus.id.toLowerCase(),
    )
    if (!card) return
    card.status = serverStatus.status
    card.players = serverStatus.players
    const settled =
      isUp(serverStatus.status) ||
      serverStatus.status === 'failed' ||
      serverStatus.status === 'attention' ||
      serverStatus.status === 'suspended'
    if (settled) watching.delete(card.id)
  }

  async function all() {
    if (document.hidden) return
    try {
      const res = await fetch('/api/status', { credentials: 'same-origin' })
      if (res.ok)
        for (const serverStatus of ((await res.json()) as { servers: ServerStatus[] })
          .servers)
          apply(serverStatus)
    } catch {
      /* offline, or the dashboard is restarting: try again next time */
    }
  }

  async function changing() {
    if (document.hidden || busy) return
    const now = Date.now()
    for (const [id, until] of watching) if (until < now) watching.delete(id)
    const ids = cards()
      .filter(card => isChanging(card.status) || watching.has(card.id))
      .map(card => card.id)
    if (!ids.length) return
    busy = true
    try {
      await Promise.all(
        ids.map(async id => {
          const res = await fetch(`/api/servers/${id}/status`, {
            credentials: 'same-origin',
            cache: 'no-store',
          })
          if (res.ok) apply((await res.json()) as ServerStatus)
        }),
      )
    } catch {
      /* try again next tick */
    } finally {
      busy = false
    }
  }

  const timers: ReturnType<typeof setInterval>[] = []
  const onVisible = () => {
    if (!document.hidden) void all()
  }
  onMounted(() => {
    timers.push(setInterval(all, 20_000), setInterval(changing, 2_000))
    document.addEventListener('visibilitychange', onVisible)
  })
  onBeforeUnmount(() => {
    timers.forEach(clearInterval)
    document.removeEventListener('visibilitychange', onVisible)
  })

  provide(LIVE, {
    watch(id: string) {
      watching.set(id, Date.now() + WATCH_MS)
      void changing()
    },
  })
}

/** Lets a component ask for a server to be watched closely (after a start request). */
export function useLiveStatus() {
  return inject(LIVE, { watch: () => {} })
}
