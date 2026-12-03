import { test } from "node:test";
import assert from "node:assert/strict";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CONFIG_FILE } from "./setup.mjs";
import { notInstalled } from "./integrations-check.mjs";

const REPO = join(import.meta.dirname, "..");

/** The repository's integration descriptors, a config, and the given workspaces. */
function shop(config, workspaces) {
  const root = mkdtempSync(join(tmpdir(), "shopin-check-"));
  const dirs = (path) =>
    readdirSync(join(REPO, path), { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name);
  for (const id of dirs("integrations")) {
    for (const folder of dirs(`integrations/${id}`)) {
      for (const file of ["package.json", "src/descriptor.ts"]) {
        const path = join("integrations", id, folder, file);
        if (existsSync(join(REPO, path))) {
          cpSync(join(REPO, path), join(root, path), { recursive: true });
        }
      }
    }
  }
  mkdirSync(join(root, "config/shop"), { recursive: true });
  writeFileSync(
    join(root, CONFIG_FILE),
    `export default ${JSON.stringify(config)}`,
  );
  writeFileSync(join(root, "package.json"), JSON.stringify({ workspaces }));
  symlinkSync(join(REPO, "node_modules"), join(root, "node_modules"));
  return root;
}

test("names every integration that is not installed, with a line that setup accepts: its partner, and a default the switch breaks", async () => {
  const root = shop(
    {
      demo: true,
      commerce: ["mock", "commercetools"],
      cms: "mock",
      auth: ["mock", "commercetools"],
    },
    [
      "integrations/mock/commerce",
      "integrations/commercetools/commerce",
      "integrations/mock/cms",
    ],
  );

  const missing = await notInstalled(root);

  const line = (path) => missing.find((m) => m.path === path)?.install;
  assert.equal(
    line("integrations/algolia/search"),
    "npm run use search algolia commerce commercetools auth commercetools",
  );
  assert.equal(
    line("integrations/contentful/cms"),
    "npm run use cms contentful",
  );
  assert.equal(line("integrations/mock/commerce"), undefined);
  assert.equal(line("integrations/commercetools/commerce"), undefined);
});

test("leaves out a partner the config already has as its default", async () => {
  const root = shop({ demo: false, commerce: "commercetools" }, [
    "integrations/commercetools/commerce",
  ]);

  const missing = await notInstalled(root);

  assert.equal(
    missing.find((m) => m.path === "integrations/algolia/search")?.install,
    "npm run use search algolia",
  );
});

test("says to edit the config by hand when no command can make the switch", async () => {
  const root = shop(
    {
      demo: false,
      commerce: "commercetools",
      search: "algolia",
      auth: "commercetools",
    },
    [
      "integrations/commercetools/commerce",
      "integrations/algolia/search",
      "integrations/commercetools/auth",
    ],
  );

  const missing = await notInstalled(root);

  assert.equal(
    missing.find((m) => m.path === "integrations/mock/commerce")?.install,
    'leave out search "algolia" (it requires commerce "commercetools") in config/shop/shopin.config.ts, then npm run use commerce mock auth mock',
  );
});
