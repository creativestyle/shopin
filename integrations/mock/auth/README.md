# @integrations/mock-auth

Mock sign-in for the SHOPin storefront accelerator: sign-up, email confirmation, sign-in, refresh, sign-out and
password reset, with accounts and sessions kept in BFF memory (`@integrations/mock-core`). No account needed.

It is the mock's own sign-in, so it requires the mock commerce (`requires: { commerce: 'mock' }` in
`src/descriptor.ts`): at sign-in it hands what the guest owns over to the customer through `signedIn()` from
`@integrations/mock-core`.

It sends no e-mail. With `MOCK_AUTH_TEST_INBOX=true` it serves the reset token it would have mailed at
`GET /bff/mock-auth/inbox/password-reset?email=<address>`, for E2E tests (the journey stack sets it). Anyone could read
reset tokens there, so leave it off on any other BFF, a public demo above all. The route is always mounted (and listed in
Swagger) and answers 404 unless the variable is `true`.

## The test provider

With `MOCK_AUTH_TEST_PROVIDER=true` it offers one social provider, Test Provider (`test-provider`), for E2E tests (the
journey stack sets it); otherwise it declares none, and sign-in shows no social button. Its consent page,
`GET /bff/mock-auth/social/consent`, asks for an e-mail address, a name and whether the provider verified the address,
and sends the shopper back to the storefront with a one-time code for that choice, or with `error=access_denied` when
they cancel. The person's subject at the provider is a hash of the address, so the same address is the same person,
verified or not. Anyone could sign in as any address there, so leave it off on any other BFF, a public demo above all.
Like the inbox, its routes are always mounted and answer 404 unless the variable is `true`.

The shop decides which customer the identity is (the `link` it gets, see
[Swapping the sign-in](../../../docs/swapping-sign-in.md#social-sign-in)); the mock then signs that customer in and
hands the guest's session over, as at its own sign-in. `socialSignInContract` checks it in
`src/__tests__/social-sign-in.spec.ts`.
