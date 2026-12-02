import { Module } from '@nestjs/common'
import { APP_FILTER, APP_GUARD } from '@nestjs/core'
import { RedirectFilter } from '@/filters/redirect.filter'
import { AccessGuard } from '@/guards/access.guard'
import { SameOriginGuard } from '@/guards/same-origin.guard'
import { ProvidersModule } from '@/providers/providers.module'
import { AdminModule } from '@/modules/admin/admin.module'
import { HealthModule } from '@/modules/health/health.module'
import { MediaModule } from '@/modules/media/media.module'
import { PagesModule } from '@/modules/pages/pages.module'
import { ServersModule } from '@/modules/servers/servers.module'
import { SsrModule } from '@/modules/ssr/ssr.module'

const modules = [
  ProvidersModule,
  HealthModule,
  ServersModule,
  AdminModule,
  PagesModule,
  MediaModule,
  // Last: its catch-all GET renders the Vue app for every path the others don't handle.
  SsrModule,
]

@Module({
  imports: [...modules],
  providers: [
    // Global guards run in this order: who is asking, then where from.
    // Admin routes add AdminGuard with @AdminOnly().
    { provide: APP_GUARD, useClass: AccessGuard },
    { provide: APP_GUARD, useClass: SameOriginGuard },
    { provide: APP_FILTER, useClass: RedirectFilter },
  ],
})
export class AppModule {}
