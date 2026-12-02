import { Module } from '@nestjs/common'
import { AdminModule } from '@/modules/admin/admin.module'
import { ServersModule } from '@/modules/servers/servers.module'
import { PagesController } from './pages.controller'
import { PagesService } from './pages.service'

/** The data behind each page of the Vue app, at /api/pages/:page. */
@Module({
  imports: [ServersModule, AdminModule],
  controllers: [PagesController],
  providers: [PagesService],
  exports: [PagesService],
})
export class PagesModule {}
