/**
 * Integration boundaries for the whole monorepo, in one run: `npm run lint:boundaries` (also part of `npm run lint`).
 *
 * - shopin/integration-boundaries: a package in integrations/<vendor>/<folder> imports only its own files, its
 *   vendor's integrations/<vendor>/core, the kit's author API (@core/integration-kit, /testing), the shared packages
 *   and its declared dependencies, and never reaches `process`.
 * - shopin/integration-package-layout: a package under integrations/ sits at integrations/<vendor>/<folder> and is
 *   named @integrations/<vendor>-<folder>.
 * - shopin/no-integration-imports: code outside integrations/ imports no integration package and no vendor SDK, except
 *   the composition roots setup writes (WIRING); apps/, core/ and config/constants import no demo package (DEMO).
 * - shopin/no-relative-integration-path: no relative import path goes through an integrations/ folder (config files
 *   excepted).
 * - shopin/no-vendor-name: apps/ and core/ name no vendor in code or comments and branch on no provider id.
 *
 * There is no list of exceptions, and inline `eslint-disable` comments have no effect here (noInlineConfig).
 */
import typescriptEslint from "typescript-eslint";
import { shopinPlugin } from "@core/eslint-config/boundaries";

/**
 * The composition roots: the files `npm run setup` writes from the shop config, which import the configured
 * integrations, per file through the package entries listed (export keys): the BFF's wiring their `integration`
 * export ("."), the storefront's server wiring a CMS's preview ("./preview") and the psp's payment page ("./page"), its
 * image file their image hosts ("./images", read by client components).
 */
const WIRING = {
  "@config/shop": { "src/integrations.generated.ts": ["."] },
  "@apps/presentation": {
    "lib/integrations.generated.ts": ["./preview", "./page"],
    "lib/images.generated.ts": ["./images"],
  },
};

/** The demo's composition root: the file setup writes with the demo's components (null with the demo off). */
const DEMO = { "@apps/presentation": ["lib/demo.generated.ts"] };

/** Vendor SDKs: they belong inside an integration package, never in framework code. */
const VENDOR_SDK =
  "^(@commercetools/|algoliasearch$|@algolia/|contentful($|-)|@contentful/|graphql-request$)";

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
      noInlineConfig: true,
      reportUnusedDisableDirectives: "off",
    },
    plugins: { shopin: shopinPlugin },
    rules: {
      "shopin/integration-boundaries": "error",
      "shopin/integration-package-layout": "error",
      "shopin/no-integration-imports": [
        "error",
        { wiring: WIRING, demo: DEMO, vendorSdk: VENDOR_SDK },
      ],
      "shopin/no-relative-integration-path": "error",
      // the composition roots in apps/ and core/ import the configured integrations by name
      "shopin/no-vendor-name": [
        "error",
        {
          roots: Object.fromEntries(
            Object.keys({ ...WIRING, ...DEMO }).map((pkg) => [
              pkg,
              [...Object.keys(WIRING[pkg] ?? {}), ...(DEMO[pkg] ?? [])],
            ]),
          ),
        },
      ],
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
