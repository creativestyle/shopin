/**
 * Integration boundaries for the whole monorepo, in one run: `npm run lint:boundaries` (also part of `npm run lint`).
 *
 * - shopin/integration-boundaries: a package in integrations/<vendor>/<category> imports no other integration
 *   (except its vendor's integrations/<vendor>/core), no apps/demo/test code and no relative path outside its folder.
 * - shopin/no-integration-imports: code outside integrations/ imports no integration package and no vendor SDK,
 *   except the shop's config files (CONFIG, by design: each only the integration entries listed for it). There are
 *   no other exceptions.
 * - shopin/no-relative-integration-path: no relative import path goes through an integrations/ folder (config files
 *   excepted).
 * - shopin/integration-env: an integration's src/ reads no environment variable (process.env, import.meta.env); its
 *   options, filled by the BFF from the descriptor's env, are the only source.
 * - shopin/no-vendor-name: apps/, core/ and config/constants name no vendor, comments and strings included.
 *   The vendors are the folders under integrations/ (the mock is no vendor), so a vendor added there is checked.
 * - no-restricted-syntax: an integration's src/ keeps no state at module level (a `let`/`var`, or an empty
 *   Map/Set filled at run time): it would be shared by every shopper.
 *
 * Inline `eslint-disable` comments have no effect here.
 */
import fs from "node:fs";
import typescriptEslint from "typescript-eslint";
import { shopinPlugin } from "@core/eslint-config/boundaries";

/**
 * The vendors: every folder under integrations/ that holds an integration package (`<vendor>/<part>/package.json`),
 * except the mock, which is SHOPin's own sample data. Read from the folders, so no list is kept by hand.
 */
const INTEGRATIONS = new URL("./integrations/", import.meta.url);
const VENDORS = fs
  .readdirSync(INTEGRATIONS, { withFileTypes: true })
  .filter((vendor) => vendor.isDirectory() && vendor.name !== "mock")
  .filter((vendor) =>
    fs
      .readdirSync(new URL(`${vendor.name}/`, INTEGRATIONS), {
        withFileTypes: true,
      })
      .some(
        (part) =>
          part.isDirectory() &&
          fs.existsSync(
            new URL(`${vendor.name}/${part.name}/package.json`, INTEGRATIONS),
          ),
      ),
  )
  .map((vendor) => vendor.name)
  .sort();

/**
 * The shop's config files, by their path from the repository root: they name the configured integrations by design
 * (`npm run use` and `npm run setup` write them), so each may import exactly the integration entries listed here
 * (`@integrations/<any>/shopin`, the descriptor; `/page`, a storefront page slot; `/preview`, a CMS's preview request
 * reader), never an integration's root or a deeper
 * path, never a vendor SDK. The hand-written storefront.mts files import no integration. The apps reach integrations
 * only through the ports and these files.
 */
const CONFIG = {
  "config/shop/shopin.config.ts": ["shopin"],
  "config/storefront/wired.mts": ["page", "preview"],
  "demo/shop/config/shopin.config.ts": ["shopin"],
};

export default [
  {
    ignores: [
      "**/node_modules/**",
      "**/dist/**",
      "**/.next/**",
      "**/.turbo/**",
      "**/storybook-static/**",
      "**/coverage/**",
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
      "shopin/no-integration-imports": [
        "error",
        { config: CONFIG, vendors: VENDORS },
      ],
      "shopin/no-relative-integration-path": "error",
      "shopin/integration-env": "error",
    },
  },
  {
    // framework code names no vendor: the apps, the core packages and the shared constants
    files: [
      "apps/**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}",
      "core/**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}",
      "config/constants/**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}",
    ],
    rules: {
      "shopin/no-vendor-name": ["error", { vendors: VENDORS }],
    },
  },
  {
    // shopper isolation: the BFF builds an integration's ports per request, so state lives as long as the
    // request; state at module level would outlive it and be shared by every shopper. A cache that is the same for
    // everyone belongs in the port's `shared` providers.
    files: VENDORS.map(
      (vendor) => `integrations/${vendor}/*/src/**/*.{ts,mts}`,
    ),
    ignores: ["**/*.{spec,test}.{ts,mts}"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector:
            ":matches(Program, Program > ExportNamedDeclaration) > VariableDeclaration[kind!='const']",
          message:
            "No module-level let/var in an integration: it is shared by every request and every shopper.",
        },
        {
          selector:
            ":matches(Program, Program > ExportNamedDeclaration) > VariableDeclaration > VariableDeclarator > NewExpression[arguments.length=0][callee.name=/^(Map|Set|WeakMap|WeakSet)$/]",
          message:
            "No module-level table filled at run time in an integration: it is shared by every request and every shopper.",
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
