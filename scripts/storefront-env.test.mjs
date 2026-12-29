// The storefront reads no integration's own variables: credentials stay in the BFF. Setup's generated files are left
// out (setup hands the CMS preview its names by design; its tests own them), and so are names several apps share
// (FRONTEND_URL): an integration's own names carry its vendor's prefix, as setup's own rule has it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, globSync, readFileSync, readdirSync } from "node:fs";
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

/** Next puts every NEXT_PUBLIC_ variable into the browser bundle: each one, and why everyone may read it. */
const PUBLIC = {
  NEXT_PUBLIC_BFF_EXTERNAL_URL: "the address the browser calls the BFF at",
  NEXT_PUBLIC_IMAGE_CDN_URL: "the pattern of the image addresses on a page",
  NEXT_PUBLIC_IMAGE_CDN_HOSTS: "host names of images the shop shows",
};
const publicNames = (text) => text.match(/\bNEXT_PUBLIC_\w*[A-Za-z0-9]/g) ?? [];
// The options of next.config.ts that write a value of any name into the bundle
const inlinesValues = (config) =>
  /(?<![.\w])(env|define|publicRuntimeConfig)['"]?\s*[:,}]|\bDefinePlugin\b/.test(
    config,
  );

test("only the listed variables reach the browser", () => {
  const sources = globSync("{apps,config,core,demo,integrations}/**/*", {
    cwd: REPO,
    exclude: (path) =>
      /(^|\/)(node_modules|\.next|\.turbo|dist|docs|storybook-static|coverage)$/.test(
        path,
      ),
  }).filter((path) => /\.([cm]?[jt]sx?|json)$/.test(path));
  assert.ok(sources.includes("apps/presentation/lib/image-loader.ts"));
  const found = new Set(
    [".env.example", ...sources].flatMap((path) =>
      publicNames(readFileSync(join(REPO, path), "utf8")),
    ),
  );
  assert.deepEqual(
    [...found].sort(),
    Object.keys(PUBLIC).sort(),
    "every visitor can read a NEXT_PUBLIC_ variable: list a new one with its reason, never a secret, and drop an unused one",
  );
  assert.ok(
    !inlinesValues(
      readFileSync(join(REPO, "apps/presentation/next.config.ts"), "utf8"),
    ),
    "next.config.ts puts a variable into the browser bundle: use a listed NEXT_PUBLIC_ one",
  );
});

test("the check for public variables sees each way to publish one", () => {
  assert.deepEqual(publicNames("process.env.NEXT_PUBLIC_API_KEY"), [
    "NEXT_PUBLIC_API_KEY",
  ]);
  assert.deepEqual(
    publicNames("every NEXT_PUBLIC_ variable, MY_NEXT_PUBLIC_X"),
    [],
  );
  assert.ok(inlinesValues("{ env: { KEY: process.env.KEY } }"));
  assert.ok(inlinesValues("{ compiler: { define: { KEY: key } } }"));
  assert.ok(inlinesValues("{ env }"));
  assert.ok(inlinesValues("{ compiler: { define } }"));
  assert.ok(inlinesValues("new webpack.DefinePlugin({ KEY: key })"));
  assert.ok(!inlinesValues("load(process.env, x)"));
});
