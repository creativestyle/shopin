import type { ShopConfig } from "@core/integration-kit";

/**
 * The shop's integrations: one line per category, naming a folder under integrations/<integration>/<category>.
 * Switch one by changing its line, or with `npm run use <category> <integration>`; then `npm run setup` installs
 * exactly these. `commerce` is required; leave out a line to go without that category.
 */
export default {
  demo: false,
  commerce: "mock",
  cms: "mock",
  psp: "mock",
  auth: "mock",
} satisfies ShopConfig;
