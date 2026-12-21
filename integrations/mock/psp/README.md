# @integrations/mock-psp

⚠️ **DEMO ONLY** — For demonstration only; not for production.

A pretend payment provider: no account, no money. Checkout hands the shopper to its page, where they choose how the
payment ends, and the provider returns them to the shop's one return route.

## What's included

- `@integrations/mock-psp` — the psp port the BFF serves (`src/port`, built to CommonJS for the BFF): the mock payment
  methods (see below), `createPayment` (a payment for the cart's total and the link to the pretend page),
  `getPaymentResult`, `cancelPayment` and `cancelOrRefundPayment` (a paid payment refunded once, however often it is
  asked). Payments and refunds live in BFF memory.
- `@integrations/mock-psp/page` — `PaymentPage`, the pretend provider page (a Server Component, `PaymentPageProps`).
  `npm run setup` re-exports it in the storefront's `lib/integrations.generated.ts`, and the storefront's route
  `/demo/payment/<payment id>` renders it.

## Which methods it offers

`getPaymentMethods` answers by the cart's billing country, currency and total, as a real provider does, in this order:

| Method            | Type          | Offered                                                                        |
| ----------------- | ------------- | ------------------------------------------------------------------------------ |
| Invoice (default) | invoice       | billing country DE, AT, CH or US (any while the cart has none); up to 5,000.00 |
| Prepayment        | bank-transfer | always                                                                         |
| SEPA Direct Debit | direct-debit  | in EUR                                                                         |

It serves billing countries in Europe and the US (`SERVED_COUNTRIES`), not Canada: a cart billed to Canada, which the
mock commerce's en-US store offers, is offered no method. Billing country `XX` (`OUTAGE_COUNTRY`) fails like a provider
outage, to show the storefront's load error; the shopper sees a generic error, never the provider's text.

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

A paid payment the shop does not order (the cart changed after payment started, or the commerce integration refused
the order) is refunded: the mock records one refund per payment and still reads it as paid. With
`MOCK_PSP_TEST_HOOKS=true`, `GET /bff/mock-psp/payments/<payment id>/refunds` lists the payment's refund (none or one),
for tests; anyone could read it there, so set it on test stacks only.

## Replacing it with a real provider

The shop orders a cart only when the payment integration's `getPaymentResult` says the payment is paid or authorized
for the cart's current total. A real provider implements the same psp port. The commerce integrations replace a
payment whose amount no longer matches the cart (or whose method the shopper changes) only for the demo provider; for
any other provider with a successful transaction they refuse with 409. A payment the shop does not order is given
back through `cancelOrRefundPayment` (void an authorization, refund a charge), which the BFF may ask more than once:
the provider gives it back once. `paymentContract` from `@core/integration-kit/testing` checks the port, the methods
offered for the queries its test names included, as `src/__tests__/contract.spec.ts` does for the mock.

## License

OSL-3.0 — see [root LICENSE](../../../LICENSE).
