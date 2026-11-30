# @integrations/commercetools-core

What the commercetools parts ([commerce](../commerce/README.md), [auth](../auth/README.md)) share. It has no category and no port of its own, and it imports none of the parts.

- `clientProviders`: the server-side commercetools client (`ServerClientService`, client-credentials flow, injected as
  `COMMERCETOOLS_CLIENT`) and `UserClientService` (a client acting with the shopper's or a given access token). Each
  part lists these providers in its own module, so its client is built from that part's options and token vault.
- `OAuthTokenService`, `createAnonymousSessionScope`, `createCustomerScope`, `checkGrantedScopes`: the token endpoint,
  the scopes and the start-up scope check.
- `CommercetoolsGuestSessionService`: the anonymous session commercetools' "me" API needs for guest carts.
- `commercetoolsErrorMeaning`: what a commercetools API error means for the shopper (the ports' `errors`).
- `isDuplicateEmailError`: tells a commercetools "email already taken" error (`DuplicateField` on `email`) from other errors.
- `quoted`: a string literal for a query predicate. `Client`: the commercetools API builder type.

## Environment Variables

The package reads no variable itself: `src/env.ts` (`./env`) declares them, the BFF reads them from the **repo root
`.env`** (`npm run setup` adds them there) and hands each part its options: `COMMERCETOOLS_CLIENT_ID`,
`COMMERCETOOLS_CLIENT_SECRET`, `COMMERCETOOLS_PROJECT_KEY`, `COMMERCETOOLS_API_URL`, `COMMERCETOOLS_AUTH_URL` and the
optional `COMMERCETOOLS_STORE_KEYS`.

## License

OSL-3.0 — see [root LICENSE](../../../LICENSE).
