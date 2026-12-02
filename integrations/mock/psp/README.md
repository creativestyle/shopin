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

## Removal

See [demo/README.md](../../../demo/README.md) for removal steps.

## License

OSL-3.0 — see [root LICENSE](../../../LICENSE).
