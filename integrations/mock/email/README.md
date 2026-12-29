# @integrations/mock-email

Mock email for the SHOPin storefront accelerator: it sends nothing and keeps every message and list subscription in BFF
memory. No account, no environment variables. Not for production.

`npm run use email mock` installs it. The shop config leaves email out by default, since no feature sends mail yet.

- A message sent again with the same `id` is kept once, and so is a repeated subscription. Of messages and of
  subscriptions it keeps the latest 10,000 each.
- An invalid message or subscription is refused with a 400 that names the field, never its value. Nothing is logged.
- **For tests:** `sentTo(address)` and `subscriptionsOf(address)` read what was kept, in the process that sent it. There is
  no HTTP route: a message holds an address and can hold a token.

A real provider implements the same port (`EmailService` in `@core/contracts/email/email`) in
`integrations/<vendor>/email`. `emailContract` from `@core/integration-kit/testing` checks it, as
`src/__tests__/contract.spec.ts` does for the mock.
