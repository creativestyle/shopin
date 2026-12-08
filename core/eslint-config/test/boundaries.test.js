import { after, describe, it } from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { RuleTester } from "eslint";
import typescriptEslint from "typescript-eslint";
import {
  integrationBoundaries,
  integrationPackageLayout,
  noIntegrationImports,
  noRelativeIntegrationPath,
  noVendorName,
} from "../rules/boundaries.js";

RuleTester.describe = describe;
RuleTester.it = it;
RuleTester.itOnly = it.only;

const repo = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "fixtures/repo",
);
const commerce = (file) => path.join(repo, "integrations/acme/commerce", file);
const acmeCore = (file) => path.join(repo, "integrations/acme/core", file);
const integration = (file) => path.join(repo, "integrations", file);
const app = (file) => path.join(repo, "apps/web", file);
const core = (file) => path.join(repo, "core/thing", file);

/** Writes a small throwaway repo under the system temp folder: { "<relative path>": package name | null (symlink) }. */
function tempRepo(prefix, packages, links = {}) {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
  for (const [dir, content] of Object.entries(packages)) {
    fs.mkdirSync(path.join(base, dir), { recursive: true });
    fs.writeFileSync(
      path.join(base, dir, "package.json"),
      JSON.stringify(content),
    );
  }
  for (const [link, target] of Object.entries(links)) {
    fs.mkdirSync(path.dirname(path.join(base, link)), { recursive: true });
    fs.symlinkSync(path.join(base, target), path.join(base, link), "dir");
  }
  return base;
}

// a repo whose node_modules links the workspace packages, as npm does
const linked = tempRepo(
  "boundaries-linked-",
  {
    ".": { name: "shop", workspaces: ["apps/*", "integrations/*/*"] },
    "apps/web": { name: "@apps/web" },
    "integrations/acme/commerce": { name: "@integrations/acme-commerce" },
  },
  { "node_modules/@integrations/acme-commerce": "integrations/acme/commerce" },
);
// a repo checked out below a folder that happens to look like integrations/<vendor>/<category>
const nested = tempRepo("boundaries-nested-", {
  "integrations/x/shop": {
    name: "shop",
    workspaces: ["apps/*", "integrations/*/*"],
  },
  "integrations/x/shop/apps/web": { name: "@apps/web" },
});

after(() => {
  for (const dir of [linked, nested])
    fs.rmSync(dir, { recursive: true, force: true });
});

const ruleTester = new RuleTester({
  languageOptions: {
    parser: typescriptEslint.parser,
    ecmaVersion: "latest",
    sourceType: "module",
  },
});

ruleTester.run("integration-boundaries", integrationBoundaries, {
  valid: [
    // its own files, relative, from any depth
    {
      filename: commerce("src/services/cart.ts"),
      code: "import { client } from '../client'",
    },
    {
      filename: commerce("src/index.ts"),
      code: "export * from './services/cart'",
    },
    {
      filename: commerce("src/__tests__/cart.spec.ts"),
      code: "import { CartService } from '..'",
    },
    // its own package by name
    {
      filename: commerce("src/x.ts"),
      code: "import { a } from '@integrations/acme-commerce'",
    },
    // its vendor's core
    {
      filename: commerce("src/x.ts"),
      code: "import { ServerClientService } from '@integrations/acme-core'",
    },
    // shared code and vendor SDKs
    {
      filename: commerce("src/x.ts"),
      code: "import type { Cart } from '@core/contracts/cart/cart'",
    },
    {
      filename: commerce("src/x.ts"),
      code: "import { createClient } from '@acme/sdk'",
    },
    {
      filename: commerce("src/x.ts"),
      code: "import { Injectable } from '@nestjs/common'",
    },
    { filename: commerce("src/x.ts"), code: "import path from 'node:path'" },
    // a dynamic import inside the package
    {
      filename: commerce("src/x.ts"),
      code: "const m = await import(`./locales/${locale}.json`)",
    },
    // the kit's author API, the shared packages, tooling configs and Node builtins
    {
      filename: commerce("src/x.ts"),
      code: "import { defineIntegration } from '@core/integration-kit'",
    },
    {
      filename: commerce("src/x.spec.ts"),
      code: "import { commerceSuite } from '@core/integration-kit/testing'",
    },
    {
      filename: commerce("src/x.ts"),
      code: "import { LOCALES } from '@config/constants'\nimport { t } from '@core/i18n/server'",
    },
    {
      filename: commerce("eslint.config.mjs"),
      code: "import config from '@core/eslint-config/nest'",
    },
    { filename: commerce("src/x.ts"), code: "import fs from 'fs'" },
    // any package it declares, a @core one too, and a type-only import of a package whose @types it declares
    {
      filename: commerce("src/x.ts"),
      code: "import { logger } from '@core/logger-config'",
    },
    {
      filename: commerce("src/x.ts"),
      code: "import type { Request } from 'express'",
    },
    // a dynamic import with no static start is not checked (like import(name))
    {
      filename: commerce("src/x.ts"),
      code: "const m = await import(`${base}/x`)",
    },
    // process: a local of that name, the package's scripts/ folder, and a tooling package (no descriptor)
    // a test reads its credentials from the environment (a contract test against a real platform)
    {
      filename: commerce("src/__tests__/x.contract.ts"),
      code: "const config = new ConfigService(process.env)",
    },
    {
      filename: commerce("src/x.ts"),
      code: "const process = (x: number) => x\nprocess(1)",
    },
    {
      filename: commerce("scripts/sync.ts"),
      code: "const key = process.env.SYNC_KEY",
    },
    {
      filename: commerce("scripts/sync.ts"),
      code: "import { key } from './env'",
    },
    {
      filename: integration("acme/migration/migrations/client.ts"),
      code: "const space = process.env.SPACE",
    },
    // outside integration packages the rule does nothing
    {
      filename: app("src/x.ts"),
      code: "import { CartService } from '@integrations/acme-commerce'",
    },
    {
      filename: app("src/x.ts"),
      code: "import { a } from '../../../core/thing/src/a'",
    },
    {
      filename: core("src/x.ts"),
      code: "import { CartService } from '@integrations/acme-commerce'",
    },
  ],
  invalid: [
    // another integration, in every import form
    {
      filename: commerce("src/x.ts"),
      code: "import { LoginService } from '@integrations/acme-auth'",
      errors: [{ messageId: "otherIntegration" }],
    },
    {
      filename: commerce("src/x.ts"),
      code: "import type { LoginService } from '@integrations/acme-auth/dist/login'",
      errors: [{ messageId: "otherIntegration" }],
    },
    {
      filename: commerce("src/x.ts"),
      code: "export * from '@integrations/acme-auth'",
      errors: [{ messageId: "otherIntegration" }],
    },
    {
      filename: commerce("src/x.ts"),
      code: "export { LoginService } from '@integrations/acme-auth'",
      errors: [{ messageId: "otherIntegration" }],
    },
    {
      filename: commerce("src/x.ts"),
      code: "const auth = await import('@integrations/acme-auth')",
      errors: [{ messageId: "otherIntegration" }],
    },
    {
      filename: commerce("src/x.ts"),
      code: "const auth = require('@integrations/acme-auth')",
      errors: [{ messageId: "otherIntegration" }],
    },
    {
      filename: commerce("src/x.ts"),
      code: "import auth = require('@integrations/acme-auth')",
      errors: [{ messageId: "otherIntegration" }],
    },
    {
      filename: commerce("src/x.ts"),
      code: "type Login = import('@integrations/acme-auth').LoginService",
      errors: [{ messageId: "otherIntegration" }],
    },
    {
      filename: commerce("src/x.ts"),
      code: "const auth = await import(`@integrations/acme-auth`)",
      errors: [{ messageId: "otherIntegration" }],
    },
    {
      filename: commerce("src/x.ts"),
      code: "const auth = await import(`@integrations/${name}`)",
      errors: [{ messageId: "otherIntegration" }],
    },
    // a nested package.json inside the integration does not exempt the files below it
    {
      filename: commerce("src/nested/x.ts"),
      code: "import { LoginService } from '@integrations/acme-auth'",
      errors: [{ messageId: "otherIntegration" }],
    },
    {
      filename: commerce("src/nested/x.ts"),
      code: "import { LoginService } from '../../../auth/src/login'",
      errors: [{ messageId: "relativeEscape" }],
    },
    // a part reaches its vendor's core by package name only, never by a relative path
    {
      filename: commerce("src/x.ts"),
      code: "import { client } from '../../core/src/client'",
      errors: [{ messageId: "relativeEscape" }],
    },
    // another vendor's core
    {
      filename: commerce("src/x.ts"),
      code: "import { client } from '@integrations/other-core'",
      errors: [{ messageId: "otherIntegration" }],
    },
    // a core never imports a part of its vendor
    {
      filename: acmeCore("src/x.ts"),
      code: "import { CartService } from '@integrations/acme-commerce'",
      errors: [{ messageId: "otherIntegration" }],
    },
    {
      filename: acmeCore("src/x.ts"),
      code: "import { CartService } from '../../commerce/src/cart'",
      errors: [{ messageId: "relativeEscape" }],
    },
    // app, demo and test code
    {
      filename: commerce("src/x.ts"),
      code: "import type { LanguageProvider } from '@apps/bff/src/common/language/language.provider'",
      errors: [{ messageId: "notAllowed" }],
    },
    {
      filename: commerce("src/x.ts"),
      code: "import { DataSourceSelector } from '@demo/data-source-selector'",
      errors: [{ messageId: "notAllowed" }],
    },
    {
      filename: commerce("src/x.ts"),
      code: "import { fixture } from '@test/e2e/fixtures'",
      errors: [{ messageId: "notAllowed" }],
    },
    // the shop config imports every integration: declared or not
    {
      filename: commerce("src/x.ts"),
      code: "import { shop } from '@config/shop'",
      errors: [{ messageId: "notAllowed" }],
    },
    // the kit's core is not for integrations
    {
      filename: commerce("src/x.ts"),
      code: "import { resolveShop } from '@core/integration-kit/core'",
      errors: [{ messageId: "kitCore" }],
    },
    {
      filename: commerce("src/x.ts"),
      code: "export * from '@core/integration-kit/core'",
      errors: [{ messageId: "kitCore" }],
    },
    // a workspace package beyond the shared ones, and a package the integration does not declare
    {
      filename: commerce("src/x.ts"),
      code: "import { sign } from '@core/draft-token'",
      errors: [{ messageId: "notAllowed" }],
    },
    {
      filename: commerce("src/x.ts"),
      code: "import express from 'express'",
      errors: [{ messageId: "notAllowed" }],
    },
    {
      filename: acmeCore("src/x.ts"),
      code: "import { createClient } from '@acme/sdk'",
      errors: [{ messageId: "notAllowed" }],
    },
    // process, in its source: the environment comes through the integration's options
    {
      filename: commerce("src/config/stores.ts"),
      code: "const keys = process.env.STORE_KEYS",
      errors: [{ messageId: "process" }],
    },
    {
      filename: commerce("src/x.ts"),
      code: "import process from 'node:process'",
      errors: [{ messageId: "process" }],
    },
    {
      filename: commerce("src/x.ts"),
      code: "const key = globalThis.process.env.KEY",
      errors: [{ messageId: "process" }],
    },
    // also when a config declares process as a global
    {
      filename: commerce("src/x.ts"),
      code: "const key = process.env.KEY",
      languageOptions: { globals: { process: "readonly" } },
      errors: [{ messageId: "process" }],
    },
    // a vendor's core is runtime code too (no descriptor, but not a tool)
    {
      filename: acmeCore("src/client.ts"),
      code: "const secret = process.env.ACME_SECRET",
      errors: [{ messageId: "process" }],
    },
    // runtime code reaches process through the package's scripts/ no more than directly
    {
      filename: commerce("src/x.ts"),
      code: "import { key } from '../scripts/env'",
      errors: [{ messageId: "scriptsImport" }],
    },
    {
      filename: commerce("src/x.ts"),
      code: "import { key } from '../scripts'",
      errors: [{ messageId: "scriptsImport" }],
    },
    // relative paths that leave the package
    {
      filename: commerce("src/x.ts"),
      code: "import { LoginService } from '../../auth/src/login'",
      errors: [{ messageId: "relativeEscape" }],
    },
    {
      filename: commerce("src/services/cart.ts"),
      code: "import { LanguageProvider } from '../../../../../apps/web/src/language'",
      errors: [{ messageId: "relativeEscape" }],
    },
    {
      filename: commerce("src/x.ts"),
      code: "import pkg from '../../package.json'",
      errors: [{ messageId: "relativeEscape" }],
    },
    {
      filename: commerce("src/x.ts"),
      code: "export * from '../../mock/src'",
      errors: [{ messageId: "relativeEscape" }],
    },
    // several problems in one file are each reported
    {
      filename: commerce("src/x.ts"),
      code: [
        "import { LoginService } from '@integrations/acme-auth'",
        "import type { LanguageProvider } from '@apps/bff/src/language'",
        "import { other } from '../../auth/src/other'",
      ].join("\n"),
      errors: [
        { messageId: "otherIntegration" },
        { messageId: "notAllowed" },
        { messageId: "relativeEscape" },
      ],
    },
  ],
});

// the composition roots: per package, per file, the package entries (export keys) it may import
const wiring = {
  wiring: {
    "@apps/web": { "src/integrations.generated.ts": ["."] },
    "@core/thing": {
      "src/images.generated.ts": ["./images", "./page"],
    },
  },
};

const sdk = { vendorSdk: "^(@acme/|acme-)" };
// the demo's composition root: per package, the files that may import demo packages
const demo = { demo: { "@apps/web": ["src/demo.generated.ts"] } };

ruleTester.run("no-integration-imports", noIntegrationImports, {
  valid: [
    // shared packages and the app's own files
    {
      filename: app("src/x.ts"),
      code: "import { a } from '@core/contracts/cart/cart'",
    },
    { filename: app("src/x.ts"), code: "import { a } from './local'" },
    {
      filename: app("src/x.ts"),
      code: "import { Injectable } from '@nestjs/common'",
    },
    // a wiring file imports any integration, through exactly the entries it lists
    {
      filename: app("src/integrations.generated.ts"),
      code: "import { integration } from '@integrations/acme-commerce'\nimport { integration as b } from '@integrations/other-cms'",
      options: [wiring],
    },
    {
      filename: core("src/images.generated.ts"),
      code: "import { images } from '@integrations/acme-commerce/images'\nexport { PaymentPage } from '@integrations/acme-psp/page'",
      options: [wiring],
    },
    // the demo's composition root imports demo packages
    {
      filename: app("src/demo.generated.ts"),
      code: "import { IntegrationSelector } from '@demo/data-source-selector'",
      options: [demo],
    },
    // the rule leaves integration packages to integration-boundaries
    {
      filename: commerce("src/x.ts"),
      code: "import { createClient } from '@acme/sdk'",
    },
    // also below a nested package.json inside the integration
    {
      filename: commerce("src/nested/x.ts"),
      code: "import { createClient } from '@acme/sdk'",
    },
  ],
  invalid: [
    // an integration package, in every import form
    {
      filename: app("src/x.ts"),
      code: "import { CartService } from '@integrations/acme-commerce'",
      errors: [{ messageId: "integration" }],
    },
    {
      filename: app("src/x.ts"),
      code: "import type { CartService } from '@integrations/acme-commerce'",
      errors: [{ messageId: "integration" }],
    },
    {
      filename: app("src/x.ts"),
      code: "export * from '@integrations/acme-commerce'",
      errors: [{ messageId: "integration" }],
    },
    {
      filename: app("src/x.ts"),
      code: "const m = await import('@integrations/acme-commerce')",
      errors: [{ messageId: "integration" }],
    },
    {
      filename: app("src/x.ts"),
      code: "const m = require('@integrations/acme-commerce')",
      errors: [{ messageId: "integration" }],
    },
    {
      filename: app("src/x.ts"),
      code: "type C = import('@integrations/acme-commerce').CartService",
      errors: [{ messageId: "integration" }],
    },
    {
      filename: core("src/x.ts"),
      code: "import { CartService } from '@integrations/acme-commerce'",
      errors: [{ messageId: "integration" }],
    },
    // a wiring file: no entry it does not list, no file inside a package; other files of its package nothing
    {
      filename: app("src/integrations.generated.ts"),
      code: "import { images } from '@integrations/acme-commerce/images'",
      options: [wiring],
      errors: [{ messageId: "integration" }],
    },
    {
      filename: core("src/images.generated.ts"),
      code: "import { integration } from '@integrations/acme-commerce'",
      options: [wiring],
      errors: [{ messageId: "integration" }],
    },
    {
      filename: core("src/images.generated.ts"),
      code: "import { x } from '@integrations/acme-commerce/dist/images'",
      options: [wiring],
      errors: [{ messageId: "integration" }],
    },
    {
      filename: core("src/other.ts"),
      code: "import { images } from '@integrations/acme-commerce/images'",
      options: [wiring],
      errors: [{ messageId: "integration" }],
    },
    // vendor SDKs (the vendorSdk option): never, not even in a wiring file
    {
      filename: app("src/x.ts"),
      code: "import { createClient } from '@acme/sdk'",
      options: [sdk],
      errors: [{ messageId: "vendor" }],
    },
    {
      filename: app("src/x.ts"),
      code: "import { search } from 'acme-search'",
      options: [sdk],
      errors: [{ messageId: "vendor" }],
    },
    {
      filename: app("src/x.ts"),
      code: "import { BLOCKS } from '@acme/rich-text'",
      options: [sdk],
      errors: [{ messageId: "vendor" }],
    },
    {
      filename: app("src/x.ts"),
      code: "import { createClient } from 'acme-management'",
      options: [sdk],
      errors: [{ messageId: "vendor" }],
    },
    {
      filename: core("src/x.ts"),
      code: "import { GraphQLClient } from 'acme-graphql'",
      options: [sdk],
      errors: [{ messageId: "vendor" }],
    },
    {
      filename: app("src/integrations.generated.ts"),
      code: "import { ClientBuilder } from '@acme/client'",
      options: [{ ...wiring, ...sdk }],
      errors: [{ messageId: "vendor" }],
    },
    // a demo package, from apps/ and core/ (only the listed composition root may)
    {
      filename: app("src/x.ts"),
      code: "import { IntegrationSelector } from '@demo/data-source-selector'",
      options: [demo],
      errors: [{ messageId: "demo" }],
    },
    {
      filename: core("src/x.ts"),
      code: "const { readSelection } = await import('@demo/data-source-header-reader')",
      errors: [{ messageId: "demo" }],
    },
    // a relative path into an integration package
    {
      filename: app("src/x.ts"),
      code: "import { CartService } from '../../../integrations/acme/commerce/src/cart'",
      errors: [{ messageId: "intoIntegration" }],
    },
    // or through the workspace link in node_modules
    {
      filename: path.join(linked, "apps/web/src/x.ts"),
      code: "import { CartService } from '../../../node_modules/@integrations/acme-commerce'",
      errors: [{ messageId: "intoIntegration" }],
    },
    // a checkout below a folder named like integrations/<vendor>/<category> is still checked
    {
      filename: path.join(nested, "integrations/x/shop/apps/web/src/x.ts"),
      code: "import { CartService } from '@integrations/acme-commerce'",
      errors: [{ messageId: "integration" }],
    },
    // or to the package's root folder
    {
      filename: app("src/x.ts"),
      code: "import { CartService } from '../../../integrations/acme/commerce'",
      errors: [{ messageId: "intoIntegration" }],
    },
    // a template literal, with or without expressions
    {
      filename: app("src/x.ts"),
      code: "const m = await import(`@integrations/acme-commerce`)",
      errors: [{ messageId: "integration" }],
    },
    {
      filename: app("src/x.ts"),
      code: "const m = await import(`@integrations/${name}`)",
      errors: [{ messageId: "integration" }],
    },
  ],
});

ruleTester.run("no-relative-integration-path", noRelativeIntegrationPath, {
  valid: [
    { filename: app("src/x.ts"), code: "import { a } from './cart'" },
    {
      filename: app("src/x.ts"),
      code: "import { a } from '../../core/thing/src/a'",
    },
    // a package name is not a relative path
    {
      filename: app("src/x.ts"),
      code: "import { a } from '@integrations/acme-commerce'",
    },
    {
      filename: commerce("src/x.ts"),
      code: "import { client } from './client/client.module'",
    },
    // a file named after its job is not an integrations/ folder
    {
      filename: app("src/x.ts"),
      code: "const a = await import('./integration-loader')",
    },
    {
      filename: core("src/x.ts"),
      code: "import { defineIntegration } from './define-integration'",
    },
    // (a relative escape between integration packages is integration-boundaries' job)
    {
      filename: commerce("src/x.ts"),
      code: "import { a } from '../../auth/src/integration'",
    },
  ],
  invalid: [
    {
      filename: app("src/x.ts"),
      code: "import { a } from '../../../integrations/acme/commerce/src/cart'",
      errors: [{ messageId: "relativeIntegration" }],
    },
    {
      filename: core("src/x.ts"),
      code: "export * from '../../integrations/other/search'",
      errors: [{ messageId: "relativeIntegration" }],
    },
    {
      filename: commerce("src/x.ts"),
      code: "const a = require('../../Integrations/x')",
      errors: [{ messageId: "relativeIntegration" }],
    },
    {
      filename: app("src/x.ts"),
      code: "import { a } from '../../../integrations'",
      errors: [{ messageId: "relativeIntegration" }],
    },
    {
      filename: app("src/x.ts"),
      code: "import { a } from '../../../node_modules/@integrations/acme-commerce'",
      errors: [{ messageId: "relativeIntegration" }],
    },
  ],
});

ruleTester.run("integration-package-layout", integrationPackageLayout, {
  valid: [
    { filename: commerce("src/x.ts"), code: "export {}" },
    { filename: acmeCore("src/x.ts"), code: "export {}" },
    // a nested package.json inside an integration is part of it
    { filename: commerce("src/nested/x.ts"), code: "export {}" },
    // a vendor's tooling, two folders deep and named after them
    {
      filename: integration("acme/migration/scripts/run.ts"),
      code: "export {}",
    },
    { filename: app("src/x.ts"), code: "export {}" },
  ],
  invalid: [
    // three folders deep, and one
    {
      filename: integration("acme/extra/tool/src/x.ts"),
      code: "export {}",
      errors: [{ messageId: "misplaced" }],
    },
    {
      filename: integration("stray/src/x.ts"),
      code: "export {}",
      errors: [{ messageId: "misplaced" }],
    },
    // a file in no package under integrations/
    {
      filename: integration("acme/x.ts"),
      code: "export {}",
      errors: [{ messageId: "misplaced" }],
    },
    // not named @integrations/<vendor>-<folder>
    {
      filename: integration("acme/cms/src/x.ts"),
      code: "export {}",
      errors: [{ messageId: "name" }],
    },
  ],
});

// vendors: the fixture's integration folders (acme, other, stray) except mock; provider ids: all of them
ruleTester.run("no-vendor-name", noVendorName, {
  valid: [
    { filename: app("src/x.ts"), code: "// a mocked call\nconst x = 1" },
    // a provider id as data, and compared in a test
    { filename: app("src/x.ts"), code: "const fallback = 'mock'" },
    {
      filename: app("src/__tests__/x.test.ts"),
      code: "if (id === 'mock') {}",
    },
    // a vendor's name run on into a longer lowercase word is not that name
    { filename: app("src/x.ts"), code: "const isAcmeanything = 1" },
    // nor is a vendor's name inside a longer word
    { filename: app("src/x.ts"), code: "const anotherThing = 1" },
    // a composition root setup writes imports the configured integrations by name
    {
      filename: app("src/integrations.generated.ts"),
      code: "export { preview } from '@integrations/acme-cms/preview'",
      options: [{ roots: { "@apps/web": ["src/integrations.generated.ts"] } }],
    },
    // integrations name their vendor
    {
      filename: commerce("src/x.ts"),
      code: "// the Acme client\nconst acmeClient = 1",
    },
    // only a const names a literal: a let, or a parameter shadowing the const, is not followed
    {
      filename: app("src/x.ts"),
      code: "let P = 'mock'\nif (id !== P) {}",
    },
    {
      filename: app("src/x.ts"),
      code: "const P = 'mock'\nfunction f(P: string) { if (id !== P) {} }",
    },
  ],
  invalid: [
    {
      filename: app("src/x.ts"),
      code: "// talks to Acme\nconst x = 1",
      errors: [{ messageId: "vendorName" }],
    },
    {
      filename: core("src/x.ts"),
      code: "const url = 'https://api.acme.io'",
      errors: [{ messageId: "vendorName" }],
    },
    {
      filename: app("src/x.ts"),
      code: "const url = `https://${host}.acme.io`",
      errors: [{ messageId: "vendorName" }],
    },
    {
      filename: app("src/x.ts"),
      code: "const acmeClient = 1",
      errors: [{ messageId: "vendorName" }],
    },
    // only the listed root
    {
      filename: app("src/other.generated.ts"),
      code: "export { preview } from '@integrations/acme-cms/preview'",
      options: [{ roots: { "@apps/web": ["src/integrations.generated.ts"] } }],
      errors: [{ messageId: "vendorName" }],
    },
    {
      filename: app("src/x.tsx"),
      code: "const a = <p>Powered by Acme</p>",
      languageOptions: { parserOptions: { ecmaFeatures: { jsx: true } } },
      errors: [{ messageId: "vendorName" }],
    },
    {
      filename: app("src/x.tsx"),
      code: "const a = <p acmeId={1} />",
      languageOptions: { parserOptions: { ecmaFeatures: { jsx: true } } },
      errors: [{ messageId: "vendorName" }],
    },
    {
      filename: app("src/x.ts"),
      code: "class C { #acmeKey = 1 }",
      errors: [{ messageId: "vendorName" }],
    },
    {
      filename: app("src/x.ts"),
      code: "const host = /api\\.acme\\.io/",
      errors: [{ messageId: "vendorName" }],
    },
    // a name after a lowercase one: camelCase
    {
      filename: app("src/x.ts"),
      code: "const isAcme = 1",
      errors: [{ messageId: "vendorName" }],
    },
    // a capitalised name after a capital: a prefix or an acronym
    {
      filename: app("src/x.ts"),
      code: "interface IAcmeClient {}",
      errors: [{ messageId: "vendorName" }],
    },
    // a provider-id branch
    {
      filename: app("src/x.ts"),
      code: "if (provider === 'mock') {}",
      errors: [{ messageId: "providerBranch" }],
    },
    {
      filename: core("src/x.ts"),
      code: "switch (provider) { case 'mock': break }",
      errors: [{ messageId: "providerBranch" }],
    },
    // through a const
    {
      filename: app("src/x.ts"),
      code: "const P = 'mock'\nif (id !== P) {}",
      errors: [{ messageId: "providerBranch" }],
    },
    {
      filename: core("src/x.ts"),
      code: "const P = 'mock'\nfunction f() { switch (provider) { case P: break } }",
      errors: [{ messageId: "providerBranch" }],
    },
    // as TypeScript writes it: as const, a template, a type of the same name
    {
      filename: app("src/x.ts"),
      code: "const P = 'mock' as const\nif (id !== P) {}",
      errors: [{ messageId: "providerBranch" }],
    },
    {
      filename: app("src/x.ts"),
      code: "if (id !== `mock`) {}",
      errors: [{ messageId: "providerBranch" }],
    },
    {
      filename: app("src/x.ts"),
      code: "type P = 'x'\nconst P = 'mock'\nif (id === P) {}",
      errors: [{ messageId: "providerBranch" }],
    },
    // a list of ids
    {
      filename: app("src/x.ts"),
      code: "if (['mock', 'x'].includes(id)) {}",
      errors: [{ messageId: "providerBranch" }],
    },
    {
      filename: core("src/x.ts"),
      code: "const P = 'mock'\nif ([P].indexOf(id) >= 0) {}",
      errors: [{ messageId: "providerBranch" }],
    },
  ],
});
