// The data behind each page of the Vue app. Used twice: server-side rendering
// embeds it in the first HTML response, and the app fetches it as JSON from
// /api/pages/:page when you navigate.
import { Injectable } from '@nestjs/common'
import type { PageName, Pages } from '@shared/types'
import { UUID } from '@/helpers/http'
import type { Access } from '@/types/access'
import { AdminService } from '@/modules/admin/admin.service'
import { validSlug } from '@/modules/games/game-profiles'
import { ServersService } from '@/modules/servers/servers.service'

export type PageParams = Record<string, string | undefined>

@Injectable()
export class PagesService {
  constructor(
    private readonly servers: ServersService,
    private readonly admin: AdminService,
  ) {}

  /** Null means "not found", which is also what friends get for admin pages. */
  async load<P extends PageName>(
    page: P,
    params: PageParams,
    access: Access,
    origin: string,
  ): Promise<Pages[P] | null>
  async load(
    page: PageName,
    params: PageParams,
    access: Access,
    origin: string,
  ): Promise<Pages[PageName] | null> {
    const isAdmin = access.role === 'admin'
    switch (page) {
      case 'dashboard':
        return this.servers.dashboard(access)
      case 'server':
        return params.id && UUID.test(params.id)
          ? this.servers.server(access, params.id)
          : null
      case 'admin':
        return isAdmin ? this.admin.page(origin) : null
      case 'game':
        return isAdmin && params.slug && validSlug(params.slug)
          ? this.admin.game(params.slug)
          : null
      case 'serverForm': {
        if (!isAdmin) return null
        if (params.id === 'new')
          return this.admin.serverForm(
            null,
            params.shard && UUID.test(params.shard) ? params.shard : null,
          )
        const id = Number(params.id)
        return Number.isInteger(id) && id > 0
          ? this.admin.serverForm(id, null)
          : null
      }
      default:
        return null
    }
  }
}
