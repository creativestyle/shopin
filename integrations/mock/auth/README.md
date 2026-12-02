# @integrations/mock-auth

Mock sign-in for the SHOPin storefront accelerator: sign-up, email confirmation, sign-in, refresh, sign-out and
password reset, with accounts and sessions kept in BFF memory (`@integrations/mock-core`). No account needed.

It is the mock's own sign-in, so it requires the mock commerce (`requires: { commerce: 'mock' }` in
`src/descriptor.ts`): at sign-in it hands what the guest owns over to the customer through `signedIn()` from
`@integrations/mock-core`.
