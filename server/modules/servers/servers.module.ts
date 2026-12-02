import { Module } from '@nestjs/common'
import { GamesModule } from '@/modules/games/games.module'
import { ServersController } from './servers.controller'
import { ServersService } from './servers.service'

@Module({
  imports: [GamesModule],
  controllers: [ServersController],
  providers: [ServersService],
  exports: [ServersService],
})
export class ServersModule {}
