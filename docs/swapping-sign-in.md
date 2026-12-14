# Swapping the sign-in

Sign-in is the `auth` category: an integration that signs shoppers up, in and out, and resets passwords. It answers
with an `Identity` (`core/contracts/src/auth/identity.ts`): the provider, the person's stable id there, the e-mail and
whether that e-mail is verified. Which commerce customer that person is, the BFF decides.

## Two kinds of sign-in

- **A platform's own sign-in** (commercetools auth, mock auth) keeps its accounts in the commerce platform. Its
  descriptor `requires` that commerce, so setup refuses it with any other one, and at sign-in it may hand the
  platform's customer over (`handover` in `SignInResult`), the guest's cart taken along.
- **Any other sign-in** is linked by its identity, in `apps/bff/src/features/auth/customer-link.service.ts`: the
  customer with external id `<provider>|<subject>`, else the customer with that verified e-mail (the external id is
  attached), else a new customer. An unverified e-mail is refused. The guest's cart then becomes the customer's
  (`adoptGuest`). From then on commerce acts for that customer through the commerce session (`COMMERCE_SESSION_TOKEN`).
  The commerce integration does the finding and creating in its `CustomerLinkService`.

A handover from a sign-in that does not require the configured commerce is ignored and logged.

## The guest's cart

- **At sign-up**, a platform's own sign-up takes the guest's session over: commercetools signs up with the guest's
  token (`me().signup()`), the mock hands the guest's carts and orders over as at sign-in. The account's first
  sign-in, on any device, finds that cart. The sign-up says so (`guestTakenOver` in `RegisterResult`), and only then
  does the BFF drop the guest's session and cart cookies, the shopper going on as a new guest. A sign-up that took
  nothing over (commercetools without a live guest token, any other sign-in) keeps the guest: its cart is merged or
  adopted at the first sign-in on that device.
- **At every sign-in**, the guest's lines join the account's active cart of the same currency by the one rule
  `mergeGuestCart` in `@core/integration-kit`: a line both carts hold keeps the higher of its two quantities, never
  their sum. commercetools' own sign-in asks for the same rule (`MergeWithExistingCustomerCart`); `adoptGuest`
  and the mock apply the function. The commerce contract (`@core/integration-kit/testing`) checks it.

## Switching

```bash
npm run use auth <integration>
```

Leaving the `auth` line out of the shop config runs the shop without sign-in. A sign-in SHOPin has no package for
is a new package `integrations/<vendor>/auth`: its port (`Port<'auth'>`, `getAuthServices()`) serves the services
in `AllAuthServices` (`core/contracts/src/core/data-source-interfaces.ts`). `integrations/mock/auth` is the smallest
one to start from, but it is the mock's own sign-in. In a copy for an outside sign-in:

- drop `requires` from the descriptor: without it, the sign-in is linked as above and works with any commerce whose
  `CustomerLinkService` finds and creates customers;
- drop `@integrations/mock-core` (another vendor's core, which the boundary lint refuses) and its module: accounts
  live at your provider;
- send no `handover`: the BFF ignores it from a sign-in that does not require the configured commerce;
- report `emailVerified` as your provider knows it: the BFF links by e-mail only when it is verified.
