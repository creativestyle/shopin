# @integrations/mock-psp

⚠️ **DEMO ONLY** — For demonstration only; not for production.

A pretend payment provider: no account, no money. Checkout hands the shopper to its page, where they choose how the
payment ends, and the provider returns them to the shop's one return route.

## What's included

- `@integrations/mock-psp` — the psp port the BFF serves (`src/port`, built to CommonJS for the BFF): the mock payment
  methods, `createPayment` (a payment for the cart's total and the link to the pretend page) and `getPaymentResult`.
  Payments live in BFF memory.
- `@integrations/mock-psp/page` — the pretend provider page (a Server Component, default export). `npm run setup`
  routes it at `/demo/payment/<payment id>` through a generated, git-ignored route file.

## How a payment ends

The page links back to `/<locale>/checkout/payment/return?paymentId=…&result=…`. The first return fixes the result;
later returns and notifications cannot change it:

| Choice                  | Result    | The shop                                                                                                                                                                 |
| ----------------------- | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Pay now                 | paid      | creates the order, shows the confirmation                                                                                                                                |
| Pay, confirmed later    | pending   | shows "being processed"; 3 s later the mock confirms in the BFF's process and the order is created, as a real provider's notification (`POST /bff/payment/notify`) would |
| Simulate failed payment | failed    | creates nothing, back to the payment step with a message                                                                                                                 |
| Cancel payment          | cancelled | creates nothing, back to the payment step with a message                                                                                                                 |

The page imitates a foreign site, so its copy is not translated.

## Removal

See [demo/README.md](../../../demo/README.md) for removal steps.

## License

OSL-3.0 — see [root LICENSE](../../../LICENSE).
