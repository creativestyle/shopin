# @integrations/mock-psp

⚠️ **DEMO ONLY** — For demonstration only; not for production.

React components that simulate payment flows in the storefront (e.g. success/failure buttons). Used by the demo payment step in the presentation app.

## What’s included

- `@integrations/mock-psp` — the psp port the BFF serves: the mock payment methods and the payment link to the demo
  payment page (`src/port`, built to CommonJS for the BFF).
- `@integrations/mock-psp/page` — `PaymentDemo`, the demo payment page component with two buttons that simulate
  payment options. Pay Now calls the `onPayNow` the storefront passes (`PaymentPageProps`), which records the payment
  authorization an order needs.

## Usage

The component is automatically included in the presentation app for demo purposes. It is used in the payment demo page at `/demo/mocked-payment-step/[paymentId]`.

## Replacing it with a real provider

`POST /order` answers 402 unless the cart's payment holds a successful authorization (or charge) that covers the cart
total in the cart's currency. Each commerce integration checks this on its own platform's payment, since the cart's
neutral `paymentInfo.status` stays `pending` until money is charged. The demo records that authorization when the shopper clicks Pay Now; a real provider must record it itself once it has authorized the payment,
for example from its webhook through the commerce integration's `CartPaymentService.recordPaymentAuthorization`.

The commerce integrations replace an authorized payment whose amount no longer matches the cart (or whose method the
shopper changes) only for the demo provider. For any other provider they refuse with 409 until the provider can release
its own authorization.

The route is open only while the chosen psp's descriptor sets `demoAuthorization`, as this one does. Switching the
shop's psp (`npm run use psp <integration>`) turns the demo authorization off: `POST
/payment/demo/authorize` then answers 404. To remove it altogether, delete:

- BFF: the `demo/authorize` route in `apps/bff/src/features/payment/payment.controller.ts`,
  `PaymentService.authorizeDemoPayment` and `DataSourceFactory.pspAuthorizesDemoPayment` with their tests.
- Kit: `demoAuthorization` in `IntegrationDescriptor` (`core/integration-kit/src/index.ts`), which this package's
  descriptor sets.
- Storefront: `payment-step.tsx` under `apps/presentation/app/[variant]/[locale]/demo/mocked-payment-step/[paymentId]/`
  (render the provider's page without `onPayNow`), `checkout-use-authorize-demo-payment.ts`, `authorizeDemoPayment` in
  `checkout-bff-service.ts` and its key in `checkout-keys.ts` (all in `apps/presentation/features/checkout/`).
- Contracts: `AuthorizeDemoPaymentRequestSchema` and, once nothing uses them, `DEMO_PAYMENT_PROVIDER` and
  `PaymentPageProps` in `@core/contracts/cart/payment-method`.

## License

OSL-3.0 — see [root LICENSE](../../../LICENSE).
