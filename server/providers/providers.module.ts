import { Global, Module } from '@nestjs/common'
import { AmpApiService } from './amp-api-service'
import { DatabaseService } from './database-service'
import { PublicIpService } from './public-ip-service'
import { SteamApiService } from './steam-api-service'

const providers = [DatabaseService, AmpApiService, SteamApiService, PublicIpService]

/** Clients for the outside world (Postgres, AMP, Steam), shared by every module. */
@Global()
@Module({
  providers,
  exports: providers,
})
export class ProvidersModule {}
