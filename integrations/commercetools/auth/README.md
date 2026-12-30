# @integrations/commercetools-auth

NestJS module that handles customer authentication and registration via [Commercetools](https://commercetools.com/) for the SHOPin storefront accelerator. Provides login, registration, password reset, email verification, and anonymous sessions.

## Overview

This module implements the auth service interfaces consumed by the BFF. It uses the Commercetools Auth API through the shared server client of `@integrations/commercetools-core` (one client and token with the commerce package) and does not depend on the commerce package; the BFF uses it when the data source is `commercetools-set`.

## Dependencies

This module depends on:

- `@integrations/commercetools-core` - The shared server-side client and the token client (`src/client/` wraps it)
- `@commercetools/platform-sdk` - Request types
- `@core/contracts` - For request/response schemas and types

## Service Provider

The module includes `CommercetoolsAuthServiceProvider` that provides access to all Commercetools auth services through a unified interface.

## Usage

This module is used by the BFF (Backend for Frontend) when the shop config (`config/shop/shopin.config.ts`) chooses it: `npm run setup` wires its `integration` export into `config/shop/src/integrations.generated.ts`.

### Using the Service Provider

```typescript
import type { CommercetoolsAuthServiceProvider } from '@integrations/commercetools-auth'

@Injectable()
export class YourService {
  constructor(
    @Inject('COMMERCETOOLS_AUTH_SERVICE_PROVIDER')
    private readonly authServiceProvider: CommercetoolsAuthServiceProvider
  ) {}

  async login(loginRequest: LoginRequest) {
    const { loginService } = this.authServiceProvider.getAuthServices()
    return loginService.login(loginRequest)
  }
}
```

### Using Individual Services

You can also inject individual services directly:

```typescript
import {
  CommercetoolsLoginService,
  CommercetoolsRegisterService,
} from '@integrations/commercetools-auth'

@Injectable()
export class YourService {
  constructor(
    private readonly loginService: CommercetoolsLoginService,
    private readonly registerService: CommercetoolsRegisterService
  ) {}
}
```

## Services

### CommercetoolsLoginService

- `login(loginRequest: LoginRequest): Promise<LoginResponse>` - Authenticates a user

### CommercetoolsRegisterService

- `register(registerRequest: RegisterRequest): Promise<RegisterResponse>` - Registers a new user

## Error Handling

The services throw appropriate NestJS exceptions:

- `UnauthorizedException` - When login credentials are invalid (thrown by `CommercetoolsLoginService`), and when a refresh is refused (`invalid_grant`: the token expired or was revoked, or the customer was deleted), so the session ends signed out (thrown by `CommercetoolsRefreshTokenService`)
- `ConflictException` - When attempting to register with an existing email (thrown by `CommercetoolsRegisterService`)

## Ending a customer's sign-in

When the commerce platform reports the customer gone, the BFF calls `endSignIn` with the session's own tokens: `CommercetoolsEndSignInService` revokes them, as sign-out does, and the BFF revokes the new access token its refresh check got through sign-out too. commercetools has no call that ends a customer's other tokens. The BFF ends those sessions at their next read of the customer or their next refresh: commercetools refuses a deleted customer's tokens itself, and a blocked customer (the custom field `blocked`, see the [commerce README](../commerce/README.md)) is found gone when the BFF reads them.

## Integration

The shop config (`config/shop/shopin.config.ts`) chooses it for its category; `npm run setup` then wires its `integration` export into the BFF's wiring (`config/shop/src/integrations.generated.ts`). Its descriptor requires the commercetools commerce: setup refuses any other pairing.

## License

OSL-3.0 — see [root LICENSE](../../../LICENSE).
