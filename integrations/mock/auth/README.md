# @integrations/mock-auth

Mock sign-in for the SHOPin storefront accelerator: sign-up, email confirmation, sign-in, refresh, sign-out and
password reset, with accounts and sessions kept in BFF memory (`@integrations/mock-core`). No account needed. Ending a
customer's sign-in (`endSignIn`, when the commerce customer is gone) ends every session of that customer.

It is the mock's own sign-in, so it requires the mock commerce (`requires: { commerce: 'mock' }` in
`src/descriptor.ts`): at sign-in it hands what the guest owns over to the customer through `signedIn()` from
`@integrations/mock-core`.

It sends no e-mail. With `MOCK_AUTH_TEST_INBOX=true` it serves the reset token it would have mailed at
`GET /bff/mock-auth/inbox/password-reset?email=<address>`, for E2E tests (the journey stack sets it). Anyone could read
reset tokens there, so leave it off on any other BFF, a public demo above all. The route is always mounted (and listed in
Swagger) and answers 404 unless the variable is `true`.
