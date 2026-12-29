import { Module } from '@nestjs/common'
import { StoreConfigController } from './store-config.controller'
import { StoreConfigService } from './store-config.service'
import { returnsSettingsProvider } from '../../shop/returns-settings'
import { signInProvider } from '../../shop/sign-in'

@Module({
  controllers: [StoreConfigController],
  providers: [StoreConfigService, returnsSettingsProvider, signInProvider],
  exports: [StoreConfigService],
})
export class StoreConfigModule {}
