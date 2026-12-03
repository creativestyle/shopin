/**
 * Integration boundaries for the whole monorepo, in one run: `npm run lint:boundaries` (also part of `npm run lint`).
 *
 * - shopin/integration-boundaries: a package in integrations/<vendor>/<category> imports no other integration
 *   (except its vendor's integrations/<vendor>/core), no apps/demo/test code and no relative path outside its folder.
 * - shopin/no-integration-imports: code outside integrations/ imports no integration package and no vendor SDK,
 *   except the files listed in ALLOW below.
 * - shopin/integration-import-exception: lists each allowed import as a warning on every run, so the exceptions
 *   stay visible. The number of ALLOW entries is fixed below (ALLOW_ENTRIES), so the list can only shrink.
 * - shopin/no-relative-integration-path: no relative import path goes through an integrations/ folder (config files
 *   excepted).
 *
 * Inline `eslint-disable` comments have no effect here: the only way to allow an import is an ALLOW entry.
 */
import typescriptEslint from "typescript-eslint";
import { shopinPlugin } from "@core/eslint-config/boundaries";

/**
 * The composition root: the one file `npm run setup` writes from the shop config, which imports the configured
 * integration packages (their `integration` export, by package name only) for the BFF.
 */
const WIRING = {
  "@config/shop": "src/integrations.generated.ts",
};

/**
 * Every place outside integrations/ that may import an integration package: per package, per file, which ones.
 * - The storefront entry (the psp's payment page, wired by setup) goes when checkout hands the shopper to the payment integration's
 *   own page and the shop hosts no payment page.
 */
const ALLOW = {
  "@apps/presentation": {
    "lib/integrations.generated.ts": ["@integrations/mock-psp"],
  },
};

/**
 * How many entries (package, file, integration) ALLOW holds today. Loading this config fails when the count
 * differs: lower it in the same change that removes an entry; never raise it to make room for a new one.
 */
const ALLOW_ENTRIES = 1;
const allowEntries = Object.values(ALLOW)
  .flatMap((files) => Object.values(files))
  .reduce((count, integrations) => count + integrations.length, 0);
if (allowEntries !== ALLOW_ENTRIES) {
  throw new Error(
    `eslint.boundaries.config.mjs: ALLOW holds ${allowEntries} entries, ALLOW_ENTRIES says ${ALLOW_ENTRIES}. ` +
      "Removing an entry: lower ALLOW_ENTRIES with it. Adding one is not allowed: import through a port instead.",
  );
}

export default [
  {
    ignores: [
      "**/node_modules/**",
      "**/dist/**",
      "**/.next/**",
      "**/.turbo/**",
      "**/storybook-static/**",
      "**/coverage/**",
      "**/.test/**",
      "**/test-results/**",
      "**/playwright-report/**",
      ".claude/**",
      "apps/typedoc/docs/**",
      "core/eslint-config/test/fixtures/**",
    ],
  },
  {
    files: ["**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}"],
    languageOptions: {
      parser: typescriptEslint.parser,
      ecmaVersion: "latest",
      sourceType: "module",
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
    linterOptions: {
      reportUnusedDisableDirectives: "off",
    },
    plugins: { shopin: shopinPlugin },
    rules: {
      "shopin/integration-boundaries": "error",
      "shopin/no-integration-imports": ["error", { allow: ALLOW, wiring: WIRING }],
      // lists every allowed import on each run; ALLOW_ENTRIES above keeps the list from growing
      "shopin/integration-import-exception": ["warn", { allow: ALLOW }],
      "shopin/no-relative-integration-path": "error",
    },
  },
  {
    // core/contracts/src/testing holds test helpers (node:test): only tests import them
    files: ["**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}"],
    ignores: ["**/__tests__/**", "**/*.{test,spec}.*", "**/test/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@core/contracts/testing/*"],
              message: "Test helpers: import them from tests only.",
            },
          ],
        },
      ],
    },
  },
  {
    // config files may point at integration folders by path (tsconfig references, watch lists, …)
    files: ["**/*.config.{ts,mts,cts,js,mjs,cjs}", "**/eslint.config.*"],
    rules: {
      "shopin/no-relative-integration-path": "off",
    },
  },
];
