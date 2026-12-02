// Takes over the HTML the server rendered, using the data embedded with it.
import { createApp } from './app'
import type { PageState } from './composables/use-page-data'

const embedded = document.getElementById('app-state')?.textContent
const { app, router } = createApp(
  embedded ? (JSON.parse(embedded) as PageState) : undefined,
)
router.isReady().then(() => app.mount('#app'))
