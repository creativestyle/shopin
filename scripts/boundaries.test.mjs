// The repository's boundary rules, with its real config: integrations reach the BFF only through the wiring file
// setup writes in @config/shop.
import { test } from "node:test";
import assert from "node:assert/strict";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ESLint } from "eslint";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "..");
const eslint = new ESLint({
  cwd: REPO,
  overrideConfigFile: join(REPO, "eslint.boundaries.config.mjs"),
});

/** The boundary errors for `code` as if it were the file at `path`. */
async function errors(path, code) {
  const [result] = await eslint.lintText(code, { filePath: join(REPO, path) });
  return result.messages.filter((m) => m.severity === 2).map((m) => m.ruleId);
}

const IMPORT = "import { integration } from '@integrations/mock-commerce'\n";

test("an integration import in the BFF fails", async () => {
  assert.deepEqual(await errors("apps/bff/src/data-source/x.ts", IMPORT), [
    "shopin/no-integration-imports",
  ]);
});

test("the wiring file in @config/shop may import integration packages by name", async () => {
  assert.deepEqual(
    await errors("config/shop/src/integrations.generated.ts", IMPORT),
    [],
  );
});

test("the storefront's generated payment route may import the psp's page; no file the shop keeps may", async () => {
  const PAGE = "import PaymentPage from '@integrations/mock-psp/page'\n";
  assert.deepEqual(
    await errors(
      "apps/presentation/app/[variant]/[locale]/demo/payment/[paymentId]/page.tsx",
      PAGE,
    ),
    [],
  );
  assert.deepEqual(
    await errors("apps/presentation/app/[variant]/[locale]/checkout/page.tsx", PAGE),
    ["shopin/no-integration-imports"],
  );
});

test("the wiring file in @config/shop may not import a psp's page", async () => {
  assert.deepEqual(
    await errors(
      "config/shop/src/integrations.generated.ts",
      "import PaymentPage from '@integrations/mock-psp/page'\n",
    ),
    ["shopin/no-integration-imports"],
  );
});

test("the storefront's generated payment route may not import an integration's root", async () => {
  assert.deepEqual(
    await errors(
      "apps/presentation/app/[variant]/[locale]/demo/payment/[paymentId]/page.tsx",
      IMPORT,
    ),
    ["shopin/no-integration-imports"],
  );
});

test("no other file of @config/shop may, and the wiring file may not reach into a package", async () => {
  assert.deepEqual(await errors("config/shop/src/other.ts", IMPORT), [
    "shopin/no-integration-imports",
  ]);
  assert.deepEqual(
    await errors(
      "config/shop/src/integrations.generated.ts",
      "import { x } from '@integrations/mock-commerce/dist/services'\n",
    ),
    ["shopin/no-integration-imports"],
  );
});
