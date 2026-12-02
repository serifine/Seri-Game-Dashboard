import { Module } from '@nestjs/common'
import { MediaController } from './media.controller'

/** Banner images and Steam artwork. */
@Module({
  controllers: [MediaController],
})
export class MediaModule {}
