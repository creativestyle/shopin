import { Module, Global } from '@nestjs/common'
import { CartIdService } from './cart-id.service'
import { CartKeyService } from './cart-key.service'
import { CartVersionService } from './cart-version.service'
import { LanguageModule } from '../../common/language/language.module'
import { StorageModule } from '../../common/storage/storage.module'

@Global()
@Module({
  imports: [LanguageModule, StorageModule],
  providers: [CartKeyService, CartIdService, CartVersionService],
  exports: [CartKeyService, CartIdService, CartVersionService],
})
export class CartIdModule {}
