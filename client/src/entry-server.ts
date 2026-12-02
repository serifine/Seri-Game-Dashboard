// Used by the NestJS server (server/ssr) to render a page to HTML.
import { toRaw } from 'vue'
import { renderToString } from 'vue/server-renderer'
import type { PageName } from '@shared/types'
import { createApp } from './app'
import { pageParams, titleFor } from './routes'

export async function render(
  url: string,
  load: (
    page: PageName,
    params: Record<string, string>,
  ) => Promise<unknown | null>,
): Promise<{ html: string; status: number; title: string; state: unknown }> {
  const { app, router, page } = createApp()
  await router.push(url)
  await router.isReady()
  const route = router.currentRoute.value

  const name = route.meta.page ?? null
  const data = name ? await load(name, pageParams(route)) : null
  Object.assign(page, {
    key: route.fullPath,
    page: name,
    data,
    notFound: data === null,
    error: null,
  })

  const html = await renderToString(app)
  return {
    html,
    status: page.notFound ? 404 : 200,
    title: titleFor(name, data, page.notFound),
    state: toRaw(page),
  }
}
