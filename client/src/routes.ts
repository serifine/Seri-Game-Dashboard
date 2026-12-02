import type { RouteLocationNormalizedLoaded, RouteRecordRaw } from 'vue-router'
import type { PageName, Pages } from '@shared/types'
import Admin from './pages/admin/admin.vue'
import Dashboard from './pages/dashboard/dashboard.vue'
import GameEditor from './pages/game-editor/game-editor.vue'
import NotFound from './pages/not-found/not-found.vue'
import ServerEdit from './pages/server-edit/server-edit.vue'
import ServerPage from './pages/server-page/server-page.vue'

declare module 'vue-router' {
  interface RouteMeta {
    /** Which page's data to load: /api/pages/:page. */
    page?: PageName
  }
}

export const routes: RouteRecordRaw[] = [
  { path: '/', component: Dashboard, meta: { page: 'dashboard' } },
  { path: '/server/:id', component: ServerPage, meta: { page: 'server' } },
  { path: '/admin', component: Admin, meta: { page: 'admin' } },
  { path: '/admin/games/:slug', component: GameEditor, meta: { page: 'game' } },
  // :id is a number, or "new" (optionally with ?shard=).
  {
    path: '/admin/servers/:id',
    component: ServerEdit,
    meta: { page: 'serverForm' },
  },
  { path: '/:rest(.*)*', component: NotFound },
]

/** Route params and query as one flat set of strings, for /api/pages/:page. */
export function pageParams(
  route: RouteLocationNormalizedLoaded,
): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [key, value] of Object.entries({ ...route.query, ...route.params })) {
    const first = Array.isArray(value) ? value[0] : value
    if (typeof first === 'string') out[key] = first
  }
  return out
}

export function titleFor(
  page: PageName | null,
  data: unknown,
  notFound: boolean,
): string {
  const site = 'Seri Games'
  if (notFound || !data) return `Not found · ${site}`
  switch (page) {
    case 'server':
      return `${(data as Pages['server']).card.name} · ${site}`
    case 'admin':
      return `Admin · ${site}`
    case 'game':
      return `${(data as Pages['game']).name} · Admin · ${site}`
    case 'serverForm':
      return `Edit server · Admin · ${site}`
    default:
      return site
  }
}
