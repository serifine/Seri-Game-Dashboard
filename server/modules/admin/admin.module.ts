import { Module } from '@nestjs/common'
import { GamesModule } from '@/modules/games/games.module'
import { ServersModule } from '@/modules/servers/servers.module'
import { AdminController } from './admin.controller'
import { AdminService } from './admin.service'

/** Admin only: AdminGuard (@AdminOnly) answers 404 to anyone else. */
@Module({
  imports: [GamesModule, ServersModule],
  controllers: [AdminController],
  providers: [AdminService],
  exports: [AdminService],
})
export class AdminModule {}
