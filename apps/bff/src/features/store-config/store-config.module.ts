import { Module } from '@nestjs/common'
import { StoreConfigController } from './store-config.controller'
import { StoreConfigService } from './store-config.service'
import { returnsSettingsProvider } from '../../shop/returns-settings'

@Module({
  controllers: [StoreConfigController],
  providers: [StoreConfigService, returnsSettingsProvider],
  exports: [StoreConfigService],
})
export class StoreConfigModule {}
