// The current page's data. Filled on the server before rendering, carried to
// the browser inside the HTML, then fetched from /api/pages/:page on each
// navigation (see app.ts).
import { inject, type InjectionKey } from 'vue'
import type { PageName, Pages } from '@shared/types'

export type PageState = {
  /** The route (path and query) the data belongs to. */
  key: string | null
  page: PageName | null
  data: unknown
  notFound: boolean
  error: string | null
}

export const PAGE: InjectionKey<PageState> = Symbol('page')
export const RELOAD: InjectionKey<() => Promise<void>> = Symbol('reload')

export function emptyPage(): PageState {
  return { key: null, page: null, data: null, notFound: false, error: null }
}

/** This page's data, typed by page name. Always present: app.vue only renders pages once it has arrived. */
export function usePageData<P extends PageName>(
  _page: P,
): { data: Pages[P]; reload: () => Promise<void> } {
  const state = inject(PAGE)!
  return { data: state.data as Pages[P], reload: inject(RELOAD)! }
}
