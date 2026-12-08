import { Module } from '@nestjs/common'
import { ConfigModule } from '@nestjs/config'
import { ServerClientService } from './server-client.service'
import { CommercetoolsClientToken } from './client-token'

/**
 * What the commercetools parts share: one server-side client (client-credentials flow). Every part imports this
 * module, so they all get the same ServerClientService instance and one token, and one answer to the start-up check.
 */
@Module({
  imports: [ConfigModule],
  providers: [ServerClientService, CommercetoolsClientToken],
  exports: [ServerClientService, CommercetoolsClientToken],
})
export class CommercetoolsCoreModule {}
