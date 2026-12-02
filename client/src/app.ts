// Site-wide styles, before any component's own. Imported here rather than in
// entry-client.ts so server rendering sees them too.
import './assets/styles/main.css'
// Creates the Vue app. The same code runs on the server (to render HTML) and
// in the browser (to take that HTML over and handle navigation).
import { createSSRApp, reactive } from 'vue'
import {
  createMemoryHistory,
  createRouter,
  createWebHistory,
  type RouteLocationNormalizedLoaded,
} from 'vue-router'
import App from './app.vue'
import { emptyPage, PAGE, RELOAD, type PageState } from './composables/use-page-data'
import { pageParams, routes } from './routes'

export function createApp(initial?: PageState) {
  const app = createSSRApp(App)
  const router = createRouter({
    history: import.meta.env.SSR ? createMemoryHistory() : createWebHistory(),
    routes,
    scrollBehavior: (_to, _from, saved) => saved ?? { top: 0 },
  })
  const page = reactive<PageState>(initial ?? emptyPage())

  type Loaded = Pick<PageState, 'key' | 'page' | 'data' | 'notFound'>

  /** Fetches a page's data. On the server, entry-server.ts loads it instead. */
  async function fetchPage(
    route: RouteLocationNormalizedLoaded,
  ): Promise<Loaded> {
    const name = route.meta.page
    if (!name)
      return { key: route.fullPath, page: null, data: null, notFound: true }
    const res = await fetch(
      `/api/pages/${name}?${new URLSearchParams(pageParams(route))}`,
      {
        headers: { accept: 'application/json' },
        credentials: 'same-origin',
      },
    )
    if (res.status === 404)
      return { key: route.fullPath, page: name, data: null, notFound: true }
    if (!res.ok)
      throw new Error(`Couldn't load this page (HTTP ${res.status}).`)
    return {
      key: route.fullPath,
      page: name,
      data: await res.json(),
      notFound: false,
    }
  }

  /**
   * Refetches the current page. Pages hold on to the data object they were
   * given, so when it's the same page the new data is copied into that object
   * rather than replacing it.
   */
  async function reload() {
    const next = await fetchPage(router.currentRoute.value)
    page.error = null
    const old = page.data
    if (
      next.key === page.key &&
      next.page === page.page &&
      old &&
      typeof old === 'object' &&
      next.data &&
      typeof next.data === 'object'
    ) {
      for (const key of Object.keys(old))
        if (!(key in next.data)) delete (old as any)[key]
      Object.assign(old, next.data)
      page.notFound = next.notFound
    } else {
      Object.assign(page, next)
    }
  }

  if (!import.meta.env.SSR) {
    // Fetch before navigating (so errors can cancel it), but only swap the data
    // in once the route has changed. Swapping it earlier re-renders the page
    // you're leaving with the next page's data.
    let pending: Loaded | null = null
    router.beforeResolve(async to => {
      pending = null
      if (page.key === to.fullPath) return // already here (e.g. just rendered by the server)
      try {
        pending = await fetchPage(to)
      } catch (err) {
        page.error = (err as Error).message
        return false // stay where we are
      }
    })
    router.afterEach((to, _from, failure) => {
      if (!failure && pending && pending.key === to.fullPath)
        Object.assign(page, pending, { error: null })
      pending = null
    })
  }

  app.provide(PAGE, page)
  app.provide(RELOAD, reload)
  app.use(router)
  return { app, router, page }
}
