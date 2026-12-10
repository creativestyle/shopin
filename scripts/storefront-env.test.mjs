// The storefront reads no integration's own variables: credentials stay in the BFF. Setup's generated files are left
// out (setup hands the CMS preview its names by design; its tests own them), and so are names several apps share
// (FRONTEND_URL): an integration's own names carry its vendor's prefix, as setup's own rule has it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import {
  DEMO_GENERATED,
  IMAGES_GENERATED,
  STOREFRONT_GENERATED,
  findIntegrations,
  loadConfig,
} from "./setup.mjs";
import { REPO } from "./test-shop.mjs";

const STOREFRONT = "apps/presentation";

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

  const found = readdirSync(join(REPO, STOREFRONT), { recursive: true })
    .filter(
      (path) =>
        /\.(ts|tsx|js|mjs)$/.test(path) &&
        !/(^|\/)(node_modules|\.next)\//.test(path) &&
        ![STOREFRONT_GENERATED, IMAGES_GENERATED, DEMO_GENERATED].includes(
          `${STOREFRONT}/${path}`,
        ),
    )
    .flatMap((path) => {
      const text = readFileSync(join(REPO, STOREFRONT, path), "utf8");
      return (
        [...declared]
          // a name at the end of any identifier: NEXT_PUBLIC_<name> would put it in the browser bundle
          .filter((name) => new RegExp(`${name}(?![A-Za-z0-9_])`).test(text))
          .map((name) => `${STOREFRONT}/${path}: ${name}`)
      );
    });
  assert.deepEqual(found, []);
});
