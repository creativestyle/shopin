// The storefront reads no integration's own variables: credentials stay in the BFF. Setup's generated files are left
// out (setup hands the CMS preview its names by design; its tests own them), and so are names several apps share
// (FRONTEND_URL): an integration's own names carry its vendor's prefix, as setup's own rule has it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import {
  DEMO_DEPENDENCIES,
  DEMO_GENERATED,
  IMAGES_GENERATED,
  STOREFRONT_GENERATED,
  findIntegrations,
  loadConfig,
} from "./setup.mjs";
import { REPO } from "./test-shop.mjs";

// The storefront and the demo packages setup puts into it (DEMO_DEPENDENCIES), found by package name; a shop may
// delete demo/
const demoPackage = (root) => {
  const file = join(REPO, root, "package.json");
  return existsSync(file) && JSON.parse(readFileSync(file, "utf8")).name;
};
const STOREFRONT_ROOTS = [
  "apps/presentation",
  ...(existsSync(join(REPO, "demo")) ? readdirSync(join(REPO, "demo")) : [])
    .map((dir) => `demo/${dir}`)
    .filter((root) =>
      DEMO_DEPENDENCIES.presentation.includes(demoPackage(root)),
    ),
];

test("the storefront names no variable an integration declares under its vendor's prefix", async () => {
  const { available } = await findIntegrations(REPO, await loadConfig(REPO));
  const declared = new Set(
    available.flatMap(({ id, descriptor }) =>
      [
        ...descriptor.env,
        ...(descriptor.optionalEnv ?? []),
        ...Object.values(descriptor.options ?? {}).map((option) => option.env),
      ].filter((name) =>
        name?.startsWith(`${id.toUpperCase().replaceAll("-", "_")}_`),
      ),
    ),
  );
  assert.ok(declared.size, "the integrations declare variables");

  const found = STOREFRONT_ROOTS.filter((root) =>
    existsSync(join(REPO, root)),
  ).flatMap((root) =>
    readdirSync(join(REPO, root), { recursive: true })
      .filter(
        (path) =>
          /\.(ts|tsx|js|mjs)$/.test(path) &&
          !/(^|\/)(node_modules|\.next|dist)\//.test(path) &&
          ![STOREFRONT_GENERATED, IMAGES_GENERATED, DEMO_GENERATED].includes(
            `${root}/${path}`,
          ),
      )
      .flatMap((path) => {
        const text = readFileSync(join(REPO, root, path), "utf8");
        return (
          [...declared]
            // a name at the end of any identifier: NEXT_PUBLIC_<name> would put it in the browser bundle
            .filter((name) => new RegExp(`${name}(?![A-Za-z0-9_])`).test(text))
            .map((name) => `${root}/${path}: ${name}`)
        );
      }),
  );
  assert.deepEqual(found, []);
});
