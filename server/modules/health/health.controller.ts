import { Controller, Get, Header } from '@nestjs/common'
import { Public } from '@/decorators/public.decorator'

/** Public, so Docker's health check works without a share key. */
@Public()
@Controller('healthz')
export class HealthController {
  /** For Docker's health check. */
  @Get()
  @Header('content-type', 'text/plain; charset=utf-8')
  health() {
    return 'ok\n'
  }
}
