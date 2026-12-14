// The repository's boundary rules, with its real config: integrations reach the BFF only through the wiring file
// setup writes in @config/shop.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  globSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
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

test("an inline eslint-disable comment does not turn a boundary rule off", async () => {
  assert.deepEqual(
    await errors(
      "apps/bff/src/data-source/x.ts",
      `// eslint-disable-next-line shopin/no-integration-imports\n${IMPORT}`,
    ),
    ["shopin/no-integration-imports"],
  );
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

test("the wiring file in @config/shop may not import a psp's page", async () => {
  assert.deepEqual(
    await errors(
      "config/shop/src/integrations.generated.ts",
      "import { PaymentPage } from '@integrations/mock-psp/page'\n",
    ),
    ["shopin/no-integration-imports"],
  );
});

test("the storefront's server wiring may not import an integration's root", async () => {
  assert.deepEqual(
    await errors("apps/presentation/lib/integrations.generated.ts", IMPORT),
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
    // and outside the composition roots it names a vendor
    ["shopin/no-integration-imports", "shopin/no-vendor-name"],
  );
});

test("a vendor's tooling package passes: two folders deep, named after them, process in its scripts", async () => {
  assert.deepEqual(
    await errors(
      "integrations/contentful/migration/scripts/lib/x.ts",
      "export const space = process.env.SPACE\n",
    ),
    [],
  );
});

test("an integration importing the kit's core, or reaching process, fails", async () => {
  assert.deepEqual(
    await errors(
      "integrations/mock/commerce/src/x.ts",
      "import { resolveShop } from '@core/integration-kit/core'\nexport const key = process.env.KEY\n",
    ),
    ["shopin/integration-boundaries", "shopin/integration-boundaries"],
  );
});

test("apps, core and config/constants import no demo package; the demo wiring setup writes may", async () => {
  const DEMO = "import { DemoDisclaimer } from '@demo/demo-disclaimer'\n";
  for (const path of [
    "apps/presentation/lib/x.ts",
    "core/contracts/src/x.ts",
    "config/constants/src/x.ts",
  ]) {
    assert.deepEqual(await errors(path, DEMO), [
      "shopin/no-integration-imports",
    ]);
  }
  assert.deepEqual(
    await errors("apps/presentation/lib/demo.generated.ts", DEMO),
    [],
  );
});

test("a vendor SDK fails outside integrations/, also where no vendor name rule applies", async () => {
  for (const [path, code] of [
    ["config/shop/src/x.ts", "import { createClient } from 'contentful'\n"],
    [
      "test/e2e/helpers/x.ts",
      "import { x } from '@commercetools/platform-sdk'\n",
    ],
    ["apps/bff/src/x.ts", "import { GraphQLClient } from 'graphql-request'\n"],
  ]) {
    assert.deepEqual(await errors(path, code), [
      "shopin/no-integration-imports",
    ]);
  }
});

test("BFF code that branches on a provider id fails", async () => {
  assert.deepEqual(
    await errors("apps/bff/src/data-source/x.ts", "if (id === 'mock') {}\n"),
    ["shopin/no-vendor-name"],
  );
});

/**
 * What the root `lines` (`[where, line]`) must not hold, as `<where>: <hit>`: a vendor's name, or an integration
 * reached by its package name or its folder instead of its descriptor. Substring, not \b: `_` is a word character,
 * so `COMMERCETOOLS_STORE_KEYS` must match too.
 */
function vendorHits(vendors, lines) {
  return lines.flatMap(([where, line]) =>
    [
      ...vendors.filter((vendor) => line.toLowerCase().includes(vendor)),
      ...Array.from(
        line.matchAll(/@integrations\/[\w-]+|integrations\/[\w-]+\/[\w-]+/g),
        ([hit]) => hit,
      ),
    ].map((hit) => `${where}: ${hit}`),
  );
}

test("the root-file check reports a vendor's name and an integration reached directly, not the mock's name", () => {
  assert.deepEqual(
    vendorHits(
      ["acme"],
      [
        [
          ".github/workflows/ci.yml:1",
          "  ACME_STORE_KEYS: ${{ secrets.ACME_STORE_KEYS }}",
        ],
        [
          ".github/workflows/ci.yml:2",
          "    working-directory: integrations/mock/commerce",
        ],
        ["scripts/x.mjs:1", "const vendor = 'acme';"],
        ["scripts/x.mjs:2", "// integrations/mock and mock-commerce stay"],
        ["package.json scripts.a", "npm run x -w @integrations/acme-commerce"],
        ["package.json scripts.b", "npm run x -w @integrations/mock-commerce"],
        [
          "package.json scripts.test",
          "turbo run test --filter='!./integrations/*/*'",
        ],
      ],
    ),
    [
      ".github/workflows/ci.yml:1: acme",
      ".github/workflows/ci.yml:2: integrations/mock/commerce",
      "scripts/x.mjs:1: acme",
      "package.json scripts.a: acme",
      "package.json scripts.a: @integrations/acme-commerce",
      "package.json scripts.b: @integrations/mock-commerce",
    ],
  );
});

/** The vendors in `root`'s integrations/ but the mock: folders that hold a package (a leftover with only `.turbo` is none). */
function vendors(root) {
  return [
    ...new Set(
      globSync("integrations/*/*/package.json", { cwd: root }).map(
        (path) => path.split("/")[1],
      ),
    ),
  ].filter((vendor) => vendor !== "mock");
}

test("a vendor folder with no package is not a vendor", () => {
  const root = mkdtempSync(join(tmpdir(), "vendors-"));
  try {
    for (const path of [
      "integrations/acme/.turbo/x.log",
      "integrations/beta/commerce/package.json",
      "integrations/mock/commerce/package.json",
    ]) {
      mkdirSync(join(root, dirname(path)), { recursive: true });
      writeFileSync(join(root, path), "{}");
    }
    assert.deepEqual(vendors(root), ["beta"]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

// The root files name no vendor but the mock every install starts from: CI, tasks, scripts, git hooks and lint-staged
// reach an integration through its descriptor.
test("CI, tasks, scripts, git hooks and lint-staged name no vendor but the mock", () => {
  const read = (path) => readFileSync(join(REPO, path), "utf8");
  const { scripts, "lint-staged": lintStaged } = JSON.parse(
    read("package.json"),
  );
  const files = [
    ...globSync(".github/workflows/*.{yml,yaml}", { cwd: REPO }),
    "turbo.json",
    ...globSync("scripts/**/*.{mjs,cjs,js,ts,sh}", { cwd: REPO }).filter(
      (path) => !/\.test\.[cm]?[jt]s$/.test(path),
    ),
    ...readdirSync(join(REPO, ".husky"), { withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => `.husky/${entry.name}`),
    ...globSync("{.lintstagedrc*,lint-staged.config.*}", { cwd: REPO }),
  ];
  for (const path of [
    ".github/workflows/ci.yml",
    "turbo.json",
    "scripts/setup.mjs",
    ".husky/pre-commit",
    ".husky/commit-msg.js",
    ".lintstagedrc",
  ]) {
    assert.ok(files.includes(path), `${path} is checked`);
  }
  assert.ok(lintStaged, "package.json lint-staged is checked");
  const lines = [
    ...Object.entries(scripts).map(([name, line]) => [
      `package.json scripts.${name}`,
      line,
    ]),
    ...Object.entries(lintStaged).flatMap(([glob, commands]) =>
      [commands]
        .flat()
        .map((line) => [`package.json lint-staged.${glob}`, line]),
    ),
    ...files.flatMap((path) =>
      read(path)
        .split("\n")
        .map((line, i) => [`${path}:${i + 1}`, line]),
    ),
  ];
  assert.deepEqual(vendorHits(vendors(REPO), lines), []);
});
