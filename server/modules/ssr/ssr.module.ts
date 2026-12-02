import { Module } from '@nestjs/common'
import { PagesModule } from '@/modules/pages/pages.module'
import { SsrController } from './ssr.controller'
import { SsrService } from './ssr.service'

/** Renders the Vue app on the server. Import it last: its controller answers every GET the others don't. */
@Module({
  imports: [PagesModule],
  controllers: [SsrController],
  providers: [SsrService],
  exports: [SsrService],
})
export class SsrModule {}
