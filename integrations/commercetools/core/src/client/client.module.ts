import type { Provider } from '@nestjs/common'
import type { ByProjectKeyRequestBuilder } from '@commercetools/platform-sdk'
import { ServerClientService } from '../server-client.service'
import { UserClientService } from './user-client.service'

export type { ByProjectKeyRequestBuilder as Client } from '@commercetools/platform-sdk'

export const COMMERCETOOLS_CLIENT = 'COMMERCETOOLS_CLIENT'

/**
 * The API client with the part's own credentials (client credentials flow), built once per process: a port lists
 * these under `shared`, so its token cache and connections serve every request. It acts for no shopper.
 */
export const sharedClientProviders: Provider[] = [
  ServerClientService,
  {
    provide: COMMERCETOOLS_CLIENT,
    inject: [ServerClientService],
    useFactory: (s: ServerClientService): ByProjectKeyRequestBuilder =>
      s.getClient(),
  },
]

/**
 * The shopper's client (their token from the part's vault entry), built per request: a port lists these under
 * `providers`.
 */
export const clientProviders: Provider[] = [UserClientService]
