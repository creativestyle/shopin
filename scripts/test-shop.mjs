// Temp shops for the script tests: a copy of the repository's package files and descriptors with a given config.
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { CONFIG_FILE } from "./setup.mjs";

export const REPO = join(dirname(fileURLToPath(import.meta.url)), "..");

/** Pass as the config body to start from the committed config/shop/shopin.config.ts itself, as written. */
export const COMMITTED = Symbol("the committed shop config");

/** A shop with the repository's real descriptors and package files, and the given config text. */
function tempShop(configBody, { env } = {}) {
  const root = mkdtempSync(join(tmpdir(), "shopin-setup-"));
  const copy = (path) => {
    if (existsSync(join(REPO, path))) {
      cpSync(join(REPO, path), join(root, path), { recursive: true });
    }
  };
  copy("package.json");
  copy(".env.example");
  copy("config/shop/package.json");
  copy("config/locales.json");
  for (const app of readdirSync(join(REPO, "apps"))) {
    copy(`apps/${app}/package.json`);
  }
  const subdirs = (path) =>
    readdirSync(join(REPO, path), { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name);
  for (const id of subdirs("integrations")) {
    for (const folder of subdirs(`integrations/${id}`)) {
      copy(`integrations/${id}/${folder}/package.json`);
      copy(`integrations/${id}/${folder}/src/descriptor.ts`);
    }
  }
  mkdirSync(join(root, dirname(CONFIG_FILE)), { recursive: true });
  if (configBody === COMMITTED) {
    copy(CONFIG_FILE);
  } else {
    writeConfig(root, configBody);
  }
  if (env !== undefined) {
    writeFileSync(join(root, ".env"), env);
  }
  // Descriptors import the kit from node_modules
  symlinkSync(join(REPO, "node_modules"), join(root, "node_modules"));
  return root;
}

export function writeConfig(root, body) {
  writeFileSync(
    join(root, CONFIG_FILE),
    `import type { ShopConfig } from '@core/integration-kit'\n\nexport default {\n${body}\n} satisfies ShopConfig\n`,
  );
}

/** Every file in the temp shop (outside node_modules) with its content. */
export function snapshot(root) {
  const files = {};
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.name === "node_modules") {
        continue;
      }
      if (entry.isDirectory()) {
        walk(path);
      } else {
        files[relative(root, path)] = readFileSync(path, "utf8");
      }
    }
  };
  walk(root);
  return files;
}

export const changed = (before, after) =>
  [...new Set([...Object.keys(before), ...Object.keys(after)])]
    .filter((f) => before[f] !== after[f])
    .sort();

export const readJson = (root, path) =>
  JSON.parse(readFileSync(join(root, path), "utf8"));

export const integrationWorkspaces = (root) =>
  readJson(root, "package.json").workspaces.filter((w) =>
    w.startsWith("integrations/"),
  );

/** The integration packages a package.json depends on: an app's (`bff`), or the wiring's (`config/shop`). */
export const integrationDeps = (root, app) =>
  Object.keys(
    readJson(root, `${app.includes("/") ? app : `apps/${app}`}/package.json`)
      .dependencies ?? {},
  )
    .filter((d) => d.startsWith("@integrations/"))
    .sort();

export const withShop = (configBody, options, fn) => async () => {
  const root = tempShop(configBody, options);
  try {
    await fn(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
};
