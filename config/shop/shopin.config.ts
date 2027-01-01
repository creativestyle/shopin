import type { ShopConfig } from "@core/integration-kit";

/**
 * The shop's integrations, one line per category naming a folder under integrations/<integration>/<category>, and
 * its shop-wide settings; docs/shop-config.md lists every key and option. No secrets here: this file is committed, they
 * go in .env or the environment. Switch an integration by changing its line, or with
 * `npm run use <category> <integration>`; then `npm run setup` installs exactly these. `commerce` is required; leave
 * out a line (or `npm run use <category> none`) to go without that category. A shop's own kinds of category:
 * `categories: ["reviews"]`, a `reviews` line, `satisfies ShopConfig<"reviews">`.
 */
export default {
  demo: false,
  commerce: "mock",
  cms: "mock",
  psp: "mock",
  auth: "mock",
  "bot-protection": "mock",
  // Returns: the window in days after a delivery, the cost per currency in minor units (0 = free)
  returns: { enabled: true, windowDays: 14, cost: { USD: 0, EUR: 0 } },
} satisfies ShopConfig;
