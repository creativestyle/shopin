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

const TEST_HELPER =
  "import { calledWith } from '@core/contracts/testing/mock-calls'\n";

test("the shared test helpers are imported by tests only, never by code that ships", async () => {
  for (const path of [
    "apps/bff/src/features/cart/x.ts",
    "apps/presentation/features/cart/x.tsx",
    "integrations/mock/commerce/src/services/x.ts",
  ]) {
    assert.deepEqual(
      await errors(path, TEST_HELPER),
      ["no-restricted-imports"],
      path,
    );
  }
  for (const path of [
    "integrations/mock/commerce/src/__tests__/x.spec.ts",
    "integrations/mock/commerce/src/__tests__/x.test.ts",
    "apps/bff/test/x.test.mjs",
  ]) {
    assert.deepEqual(await errors(path, TEST_HELPER), [], path);
  }
});

test("the storefront's wiring files import integrations only through their own entries", async () => {
  const server = "apps/presentation/lib/integrations.generated.ts";
  const images = "apps/presentation/lib/images.generated.ts";
  assert.deepEqual(
    await errors(
      server,
      "export { preview } from '@integrations/contentful-cms/preview'\nexport { PaymentPage } from '@integrations/mock-psp/page'\n",
    ),
    [],
  );
  assert.deepEqual(
    await errors(
      images,
      "import { images } from '@integrations/contentful-cms/images'\n",
    ),
    [],
  );
  // the client-read image file takes no server entry, the server wiring no image entry
  assert.deepEqual(
    await errors(
      images,
      "export { preview } from '@integrations/contentful-cms/preview'\n",
    ),
    ["shopin/no-integration-imports"],
  );
  assert.deepEqual(
    await errors(
      server,
      "import { images } from '@integrations/contentful-cms/images'\n",
    ),
    ["shopin/no-integration-imports"],
  );
  assert.deepEqual(await errors(server, IMPORT), [
    "shopin/no-integration-imports",
  ]);
  assert.deepEqual(
    await errors(
      "apps/presentation/lib/image-loader.ts",
      "import { images } from '@integrations/contentful-cms/images'\n",
    ),
    ["shopin/no-integration-imports"],
  );
});
