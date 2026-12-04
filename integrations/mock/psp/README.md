# @integrations/mock-psp

⚠️ **DEMO ONLY** — For demonstration only; not for production.

A pretend payment provider: no account, no money. Checkout hands the shopper to its page, where they choose how the
payment ends, and the provider returns them to the shop's one return route.

## What's included

- `@integrations/mock-psp` — the psp port the BFF serves (`src/port`, built to CommonJS for the BFF): the mock payment
  methods, `createPayment` (a payment for the cart's total and the link to the pretend page) and `getPaymentResult`.
  Payments live in BFF memory.
- `@integrations/mock-psp/page` — `PaymentPage`, the pretend provider page (a Server Component, `PaymentPageProps`).
  `npm run setup` re-exports it in the storefront's `lib/integrations.generated.ts`, and the storefront's route
  `/demo/payment/<payment id>` renders it.

## How a payment ends

The page links back to `/<locale>/checkout/payment/return?paymentId=…&result=…`. The first return fixes the result;
later returns and notifications cannot change it:

| Choice                  | Result    | The shop                                                                                           |
| ----------------------- | --------- | -------------------------------------------------------------------------------------------------- |
| Pay now                 | paid      | creates the order, shows the confirmation                                                          |
| Pay, confirmed later    | pending   | shows "being processed"; 3 s later the mock confirms in the BFF's process and the order is created |
| Simulate failed payment | failed    | creates nothing, back to the payment step with a message                                           |
| Cancel payment          | cancelled | creates nothing, back to the payment step with a message                                           |

The page imitates a foreign site, so its copy is not translated.

`POST /bff/payment/notify` takes only `{ paymentId }` and asks the mock for the payment's state again. It does not
read a real provider's notification (the provider's own body and signature); that comes with the first real provider.

**Known limit:** an order does not record the payment that paid it, so a second paid payment for the same cart goes
unnoticed. Recording it, locking the cart while paying and refunding a mismatch come with the first real provider.

## Replacing it with a real provider

The shop orders a cart only when the payment integration's `getPaymentResult` says the payment is paid or authorized
for the cart's current total. A real provider implements the same psp port. The commerce integrations replace a
payment whose amount no longer matches the cart (or whose method the shopper changes) only for the demo provider; for
any other provider with a successful transaction they refuse with 409.

## License

OSL-3.0 — see [root LICENSE](../../../LICENSE).
