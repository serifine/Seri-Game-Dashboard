// Renders the Vue app to HTML on the server, with each page's data embedded
// so the browser can take over (hydrate) without fetching it again.
//   production:  dist/client/index.html + dist/ssr/entry-server.js (built by Vite)
//   development: client/index.html + Vite's dev server, which compiles on the fly
import { Injectable } from '@nestjs/common'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { EnvironmentModuleNode, ViteDevServer } from 'vite'
import type { PageName } from '@shared/types'
import { config } from '@/config'
import type { Access } from '@/types/access'
import { PagesService, type PageParams } from '@/modules/pages/pages.service'

/** What client/src/entry-server.ts exports. */
type RenderFn = (
  url: string,
  load: (page: PageName, params: PageParams) => Promise<unknown | null>,
) => Promise<{ html: string; status: number; title: string; state: unknown }>

const SERVER_ENTRY = '/src/entry-server.ts'

/** Plain .css files and the <style> blocks of .vue files. */
const STYLE_MODULE = /\.css($|\?)|[?&]type=style\b/

const escapeHtml = (text: string) =>
  text.replace(/[&<>"']/g, character => `&#${character.charCodeAt(0)};`)

/** JSON that can't close the <script> it sits in. */
const safeJson = (value: unknown) =>
  JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029')

@Injectable()
export class SsrService {
  private built: Promise<{ template: string; render: RenderFn }> | null = null
  private vite: ViteDevServer | null = null

  constructor(private readonly pages: PagesService) {}

  /** Development only: main.ts hands over Vite's dev server, which compiles the app on the fly. */
  useViteDev(server: ViteDevServer) {
    this.vite = server
  }

  private async parts(
    url: string,
  ): Promise<{ template: string; render: RenderFn }> {
    const vite = this.vite
    if (vite) {
      const raw = await readFile(join(config.root, 'client/index.html'), 'utf8')
      const transformed = await vite.transformIndexHtml(url, raw)
      const entry = (await vite.ssrLoadModule(SERVER_ENTRY)) as {
        render: RenderFn
      }
      // Vite's dev server normally adds CSS with JavaScript, after the page
      // has already been shown. Inline it so the first paint is styled.
      const template = transformed.replace(
        '</head>',
        `${await this.devStyles(vite)}</head>`,
      )
      return { template, render: entry.render }
    }
    // Built once, then reused for every request.
    this.built ??= (async () => {
      const template = await readFile(
        join(config.root, 'dist/client/index.html'),
        'utf8',
      )
      const mod = (await import(
        join(config.root, 'dist/ssr/entry-server.js')
      )) as { render: RenderFn }
      return { template, render: mod.render }
    })()
    return this.built
  }

  /**
   * Every stylesheet the app imports (main.css and each component's <style>
   * block), as <style> tags. Vite's client script takes over tags marked with
   * data-vite-dev-id, so hot reload keeps working.
   */
  private async devStyles(vite: ViteDevServer): Promise<string> {
    const graph = vite.environments.ssr.moduleGraph
    const start = await graph.getModuleByUrl(SERVER_ENTRY)
    if (!start) return ''
    const seen = new Set<EnvironmentModuleNode>()
    const pending = [start]
    const styles: EnvironmentModuleNode[] = []
    while (pending.length) {
      const module = pending.pop()!
      if (seen.has(module)) continue
      seen.add(module)
      if (module.id && STYLE_MODULE.test(module.id)) styles.push(module)
      pending.push(...module.importedModules)
    }
    // Site-wide stylesheets first, then components' own, as in the built CSS.
    const isComponentStyle = (module: EnvironmentModuleNode) =>
      module.id!.includes('type=style')
    styles.sort(
      (first, second) =>
        Number(isComponentStyle(first)) - Number(isComponentStyle(second)),
    )
    const tags = await Promise.all(
      styles.map(async module => {
        const separator = module.url.includes('?') ? '&' : '?'
        const result = await vite.transformRequest(
          `${module.url}${separator}direct`,
        )
        return result
          ? `<style data-vite-dev-id="${escapeHtml(module.id!)}">${result.code}</style>`
          : ''
      }),
    )
    return tags.join('\n')
  }

  async render(
    url: string,
    access: Access,
    origin: string,
  ): Promise<{ status: number; html: string }> {
    const { template, render } = await this.parts(url)
    const out = await render(url, (page, params) =>
      this.pages.load(page, params, access, origin),
    )
    const html = template
      .replace('<!--app-title-->', escapeHtml(out.title))
      .replace('<!--app-html-->', out.html)
      .replace(
        '<!--app-state-->',
        `<script id="app-state" type="application/json">${safeJson(out.state)}</script>`,
      )
    return { status: out.status, html }
  }
}
